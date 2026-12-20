//! Warm the compact, bone-local shape of worn pieces at spawn. The first
//! contact should not pay for decoding thousands of cold item rows.
//! Ownership, pose, tuning and material properties still come from the
//! strike. A single change evicts the whole piece, even if only paint changed.
use crate::bodies::MAX_FIGHTERS;
use crate::fxhash::FxMap;
use crate::schema::{Arena, BodyId, Holder, ItemId, ItemVoxel, Place};
use fold3::schema::{Change, Db, Subscription};
use std::sync::{Arc, Mutex, MutexGuard, Weak, mpsc};
use std::time::Duration;

#[derive(Clone, Copy)]
pub(super) struct Cell {
    pub index: u16,
    pub x: i16,
    pub y: i16,
    pub z: i16,
    pub part: u8,
    pub state: u8,
    pub mark: u8,
    pub material: u8,
}

impl Cell {
    pub(super) fn read(index: u16, v: &ItemVoxel) -> Self {
        Self {
            index,
            x: v.x,
            y: v.y,
            z: v.z,
            part: v.part,
            state: v.state,
            mark: v.mark,
            material: v.material,
        }
    }
}

pub(crate) struct ReadyArmour {
    db: Weak<Db<Arena>>,
    rows: Arc<Mutex<Pieces>>,
    requests: mpsc::SyncSender<BodyId>,
}

pub(super) struct Pieces {
    updates: Subscription<((ItemId, u16), Change<ItemVoxel>)>,
    through: u64,
    by_item: FxMap<ItemId, (BodyId, Vec<Cell>)>,
}

impl Pieces {
    fn listen(db: &Db<Arena>) -> Self {
        // Subscribe BEFORE taking any snapshot that can seed the cache.
        // A change in the gap can cause a miss, never a stale hit.
        Self {
            updates: db.read(|r| r.item_voxels.subscribe()),
            through: 0,
            by_item: FxMap::default(),
        }
    }

    fn drain(&mut self) -> Option<()> {
        while let Some(commit) = self.updates.try_recv().ok()? {
            self.through = commit.epoch;
            let mut previous = None;
            for ((id, _), _) in commit.changes {
                if previous != Some(id) {
                    self.by_item.remove(&id);
                    previous = Some(id);
                }
            }
        }
        Some(())
    }

    pub(super) fn get(&self, item: ItemId) -> Option<&[Cell]> {
        self.by_item.get(&item).map(|(_, cells)| cells.as_slice())
    }

    fn warm(rows: &Mutex<Self>, db: &Db<Arena>, body: BodyId) -> fold3::Result<()> {
        // Bound memory even for unusual saves. Oversized suits use the
        // database path. No locks held while reading a fighter's equipment.
        const LIMIT: usize = 32_768;
        let snap = db.snapshot();
        let r = db.at(&snap);
        let mut loaded = Vec::new();
        let mut remaining = LIMIT;
        for (id, row) in crate::items::held(&r, Holder::Body(body))? {
            if !matches!(row.at, Place::Armour { body: owner, .. } if owner == body) {
                continue;
            }
            let mut cells = Vec::new();
            for row in r.item_voxels.range((id, 0)..=(id, u16::MAX)) {
                if remaining == 0 {
                    return Ok(());
                }
                let ((_, index), v) = row?;
                cells.push(Cell::read(index, &v));
                remaining -= 1;
            }
            if !cells.is_empty() {
                loaded.push((id, (body, cells)));
            }
        }
        // A concurrent strike may already have consumed a newer change
        // during our scan. Never reinstall the old data in that case.
        if let Ok(mut state) = rows.lock()
            && state.through <= snap.epoch()
        {
            state.by_item.retain(|_, (owner, _)| *owner != body);
            state.by_item.extend(loaded);
        }
        Ok(())
    }
}

impl ReadyArmour {
    pub(crate) fn start(db: &Arc<Db<Arena>>) -> Self {
        let (requests, pending) = mpsc::sync_channel(MAX_FIGHTERS as usize);
        let rows = Arc::new(Mutex::new(Pieces::listen(db)));
        let ready = Self {
            db: Arc::downgrade(db),
            requests,
            rows: rows.clone(),
        };
        let weak = ready.db.clone();
        // Never put a cold scan on the match's pose clock. Drain even in
        // a quiet match so the subscription cannot retain old commits.
        crate::place::spawn_named("armour-warm", move || {
            loop {
                let request = pending.recv_timeout(Duration::from_millis(250));
                let Some(db) = weak.upgrade() else { break };
                let Ok(mut state) = rows.lock() else { break };
                if state.drain().is_none() {
                    break;
                }
                drop(state);
                match request {
                    Ok(body) => {
                        let _ = Pieces::warm(&rows, &db, body);
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        });
        ready
    }

    pub(crate) fn request(&self, body: BodyId) {
        if (1..=MAX_FIGHTERS).contains(&body) {
            let _ = self.requests.try_send(body);
        }
    }

    // Only inside db.write. Fold3 publishes commits in order before the
    // next writer enters. Never wait for the worker while holding the writer.
    pub(super) fn current(&self, db: &Db<Arena>) -> Option<MutexGuard<'_, Pieces>> {
        if !std::ptr::eq(self.db.as_ptr(), db) {
            return None;
        }
        let mut state = self.rows.try_lock().ok()?;
        state.drain()?;
        Some(state)
    }
}
