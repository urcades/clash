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

// An intervening burst may publish dozens of commits. Let the worker
// absorb that backlog instead of making a firing player wait for it.
const SHOT_COMMITS: usize = 8;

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

    fn drain(&mut self, limit: usize) -> Option<()> {
        for _ in 0..limit {
            let Some(commit) = self.updates.try_recv().ok()? else {
                return Some(());
            };
            self.through = commit.epoch;
            let mut previous = None;
            for ((id, _), _) in commit.changes {
                if previous != Some(id) {
                    self.by_item.remove(&id);
                    previous = Some(id);
                }
            }
        }
        // A partial drain never certifies a hit, even if the last
        // message happened to end exactly on the limit.
        None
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
                if state.drain(usize::MAX).is_none() {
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
        state.drain(SHOT_COMMITS)?;
        Some(state)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::CLONE;
    use crate::pose::Pose;
    use crate::strike::{Anchor, Origin, STILL, place_armour, target_items};
    use crate::{anatomy, armour, arms, bodies, items, pose, rig, schema};

    fn suited() -> Arc<Db<Arena>> {
        let db = Arc::new(schema::memory());
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db.write(|tx| armour::set_suit(tx, CLONE, armour::whole(armour::POWER)))
            .unwrap();
        db
    }

    #[test]
    fn cached_pieces_match_fresh_scans_after_moving_damage_rejection_and_redress() {
        let db = suited();
        let rows = Arc::new(Mutex::new(Pieces::listen(&db)));
        let (requests, _receiver) = mpsc::sync_channel(1);
        let ready = ReadyArmour {
            db: Arc::downgrade(&db),
            rows: rows.clone(),
            requests,
        };
        Pieces::warm(&rows, &db, CLONE).unwrap();
        let mut ids: Vec<_> = rows.lock().unwrap().by_item.keys().copied().collect();
        ids.sort();
        assert!(ids.len() > 4);
        let middle = ids[ids.len() / 2];
        let compare = |yaw, missing: &[ItemId]| {
            let pose = Pose::rest([yaw, 500, 19], yaw);
            db.write(|tx| {
                let r = tx.read();
                let bones = rig::matrices(&pose);
                let target = [(
                    CLONE,
                    pose::place(&r, CLONE, &pose)?,
                    bones,
                    Origin {
                        frozen: pose.ints(),
                        at: STILL,
                        anchor: Anchor::Part(anatomy::TORSO),
                    },
                )];
                let inventories = target_items(&r, &target)?;
                let live = ready.current(&db).unwrap();
                for id in &ids {
                    assert_eq!(live.get(*id).is_none(), missing.contains(id));
                }
                let (want, w) = place_armour(&r, &target, &inventories, None, None)?;
                let snap = db.snapshot();
                let (got, g) =
                    place_armour(&db.at(&snap), &target, &inventories, None, Some(&live))?;
                assert_eq!(got, want);
                let (w, g) = (w.unwrap(), g.unwrap());
                assert_eq!(w.cells, g.cells);
                assert_eq!(w.start, g.start);
                Ok(())
            })
            .unwrap();
        };
        compare(0, &[]);
        compare(1234, &[]);
        // Queue unrelated entries ahead of an edit to the cached item.
        // The writer must fall back rather than use the full but old suit.
        let extra = (u32::MAX, 0);
        let key = (middle, 0);
        let v = db.read(|r| r.item_voxels.get(&key)).unwrap().unwrap();
        for mark in 0..SHOT_COMMITS {
            let mut row = v.clone();
            row.mark = mark as u8;
            db.write(|tx| tx.item_voxels.upsert(extra, row.clone()))
                .unwrap();
        }
        db.write(|tx| tx.item_voxels.remove(&key)).unwrap();
        db.write(|_| {
            assert!(ready.current(&db).is_none());
            Ok(())
        })
        .unwrap();
        compare(401, &[middle]);
        db.write(|tx| {
            tx.item_voxels.remove(&extra)?;
            tx.item_voxels.upsert(key, v.clone())
        })
        .unwrap();
        rows.lock().unwrap().drain(usize::MAX).unwrap();
        Pieces::warm(&rows, &db, CLONE).unwrap();
        let saved = db.read(|r| r.item_voxels.get(&key)).unwrap().unwrap();
        let result = db.write(|tx| {
            tx.item_voxels.remove(&key)?;
            // This is the same committed version as tx.read(), even with
            // a pending mutation in the current writer.
            let snap = db.snapshot();
            assert_eq!(
                tx.read().item_voxels.get(&key)?,
                db.at(&snap).item_voxels.get(&key)?
            );
            assert!(tx.item_voxels.get(&key)?.is_none());
            Err::<(), _>(fold3::Error::reject(std::io::Error::other("rejected shot")))
        });
        assert!(result.is_err());
        compare(347, &[]);
        db.write(|tx| {
            let mut changed = saved.clone();
            changed.x += 1;
            changed.state = items::PUSHED;
            changed.mark = 2;
            tx.item_voxels.upsert(key, changed)?;
            tx.item_voxels.remove(&(ids[0], 0))?;
            Ok(())
        })
        .unwrap();
        compare(-507, &[ids[0], middle]);
        db.write(|tx| tx.item_voxels.upsert(key, saved.clone()))
            .unwrap();
        compare(58, &[ids[0], middle]);
        db.write(|tx| armour::set_suit(tx, CLONE, armour::whole(armour::MAIL)))
            .unwrap();
        Pieces::warm(&rows, &db, CLONE).unwrap();
        // Eviction of changes predating the new snapshot is conservative.
        rows.lock().unwrap().drain(usize::MAX).unwrap();
        Pieces::warm(&rows, &db, CLONE).unwrap();
        let absent: Vec<_> = {
            let live = ready.current(&db).unwrap();
            ids.iter()
                .copied()
                .filter(|id| live.get(*id).is_none())
                .collect()
        };
        compare(-1130, &absent);
        let other = schema::memory();
        assert!(ready.current(&other).is_none());
        let _busy = rows.lock().unwrap();
        assert!(ready.current(&db).is_none());
    }

    #[test]
    fn live_worker_warms_a_fighter_and_does_not_reuse_a_removed_voxel() {
        let db = suited();
        let ready = ReadyArmour::start(&db);
        ready.request(CLONE);
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        let (item, index) = loop {
            if let Some((k, v)) = ready.rows.lock().unwrap().by_item.iter().next() {
                break (*k, v.1[0].index);
            }
            assert!(std::time::Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(5));
        };
        db.write(|tx| tx.item_voxels.remove(&(item, index)))
            .unwrap();
        db.write(|_| {
            if let Some(live) = ready.current(&db) {
                assert!(live.get(item).is_none());
            }
            Ok(())
        })
        .unwrap();
        assert!(ready.rows.lock().unwrap().drain(usize::MAX).is_some());
        assert!(!ready.rows.lock().unwrap().by_item.contains_key(&item));
    }
}
