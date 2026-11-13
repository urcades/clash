//! Blood paint that is kept: a strength 1..=3 per body voxel
//! (`paint_body`) and per 20 mm cell of the arena's floor and walls
//! (`paint_arena`). The browser decides where drops land and sends the
//! spots in batches; the server checks them loosely, keeps the strongest
//! strength sent for each spot, and sends everything on connect.

use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

use fold3::schema::Db;

use crate::schema::{Arena, ArenaWrite, BodyId, PartIx, VoxelKey};
use crate::tuning;

/// The most entries one `paint` message carries.
pub const MAX_ENTRIES: usize = 256;
/// The most `paint` messages one connection may send in a second.
pub const MAX_PER_SECOND: u32 = 20;
/// The strongest paint.
pub const MAX_STRENGTH: u8 = 3;
/// Floor cells and wall cells along a wall lie in `-ARENA_CELLS..ARENA_CELLS`.
pub const ARENA_CELLS: i16 = 600;
/// Wall cells lie `0..WALL_CELLS` up.
pub const WALL_CELLS: i16 = 200;

/// The floor; walls are 1 (+x), 2 (−x), 3 (+z), 4 (−z).
pub const FLOOR: u8 = 0;
pub const LAST_WALL: u8 = 4;

/// A cell of the arena: (surface, u, v). The floor's (u, v) is
/// (floor(x / 20 mm), floor(z / 20 mm)); a wall's is (along, up).
pub type ArenaCell = (u8, i16, i16);

/// One painted spot, as sent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Entry {
    /// A body voxel and the strength sent.
    Body(VoxelKey, u8),
    /// An arena cell and the strength sent.
    Arena(ArenaCell, u8),
}

/// Is `cell` on the floor or a wall of the arena?
pub fn inside((surface, u, v): ArenaCell) -> bool {
    let along = (-ARENA_CELLS..ARENA_CELLS).contains(&u);
    match surface {
        FLOOR => along && (-ARENA_CELLS..ARENA_CELLS).contains(&v),
        1..=LAST_WALL => along && (0..WALL_CELLS).contains(&v),
        _ => false,
    }
}

/// Store a batch of paint in one transaction and return how many rows it
/// wrote (new spots, and spots made stronger). A body entry is kept only
/// if that voxel exists (on any body); an arena entry only if the cell is
/// [`inside`]. The strength kept is `max(old, min(s, 3))`; a strength of 0
/// is skipped. Once the arena holds `blood.max_cells` cells, new arena
/// cells are skipped (cells it already holds can still grow stronger).
/// Entries that do not qualify are skipped, not refused. `now_ms` is not
/// stored yet.
///
/// The cell limit is counted from the `paint_cells` view (the number of
/// `paint_arena` rows as committed) plus the new cells of this batch, so
/// a message costs its own entries, not the size of the table.
pub fn apply(db: &Db<Arena>, entries: &[Entry], now_ms: u64) -> Result<u32, String> {
    let _ = now_ms;
    db.write(|tx| {
        let r = tx.read();
        let max_cells = usize::try_from(tuning::value_in(&r, "blood.max_cells")?.max(0) / 1000)
            .unwrap_or(usize::MAX);
        let mut cells =
            usize::try_from(r.paint_cells.get(&0)?.unwrap_or(0).max(0)).unwrap_or(usize::MAX);
        // spot -> (stored strength, strength to store)
        let mut body: BTreeMap<VoxelKey, (u8, u8)> = BTreeMap::new();
        let mut arena: BTreeMap<ArenaCell, (u8, u8)> = BTreeMap::new();
        for entry in entries {
            match entry {
                Entry::Body(key, s) => {
                    let s = (*s).min(MAX_STRENGTH);
                    if s == 0 {
                        continue;
                    }
                    let spot = match body.get_mut(key) {
                        Some(spot) => spot,
                        None => {
                            if !r.voxels.contains(key)? {
                                continue;
                            }
                            let old = r.paint_body.get(key)?.unwrap_or(0);
                            body.entry(key.clone()).or_insert((old, old))
                        }
                    };
                    spot.1 = spot.1.max(s);
                }
                Entry::Arena(cell, s) => {
                    let s = (*s).min(MAX_STRENGTH);
                    if s == 0 || !inside(*cell) {
                        continue;
                    }
                    let spot = match arena.get_mut(cell) {
                        Some(spot) => spot,
                        None => {
                            let old = r.paint_arena.get(cell)?.unwrap_or(0);
                            if old == 0 {
                                if cells >= max_cells {
                                    continue;
                                }
                                cells += 1;
                            }
                            arena.entry(*cell).or_insert((old, old))
                        }
                    };
                    spot.1 = spot.1.max(s);
                }
            }
        }
        let mut stored = 0u32;
        for (key, (old, new)) in body {
            if new > old {
                tx.paint_body.upsert(key, new)?;
                stored += 1;
            }
        }
        for (cell, (old, new)) in arena {
            if new > old {
                tx.paint_arena.upsert(cell, new)?;
                stored += 1;
            }
        }
        Ok(stored)
    })
    .map_err(|e| format!("could not store the paint: {e}"))
}

/// Body paint follows the voxels a strike took from `body`: the paint of
/// each voxel in `gone` is removed, and that of each voxel in `moved` is
/// re-keyed to the body it moved to (same part and cell). Reads `body`'s
/// paint as committed, so call it at most once per body per transaction.
pub fn follow<'k>(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    gone: impl IntoIterator<Item = &'k VoxelKey>,
    moved: impl IntoIterator<Item = (&'k VoxelKey, BodyId)>,
) -> fold3::Result<()> {
    let painted = of(tx, body)?;
    if painted.is_empty() {
        return Ok(());
    }
    for key in gone {
        if painted.contains_key(key) {
            tx.paint_body.remove(key)?;
        }
    }
    for (key, to) in moved {
        if let Some(&s) = painted.get(key) {
            tx.paint_body.remove(key)?;
            tx.paint_body.upsert(
                VoxelKey {
                    body: to,
                    ..key.clone()
                },
                s,
            )?;
        }
    }
    Ok(())
}

/// Remove every paint row of `body`'s voxels, as committed.
pub fn remove_all(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    for key in of(tx, body)?.into_keys() {
        tx.paint_body.remove(&key)?;
    }
    Ok(())
}

/// `body`'s painted voxels as committed.
fn of(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<HashMap<VoxelKey, u8>> {
    let lo = VoxelKey {
        body,
        part: 0,
        x: i16::MIN,
        y: i16::MIN,
        z: i16::MIN,
    };
    let hi = VoxelKey {
        body,
        part: PartIx::MAX,
        x: i16::MAX,
        y: i16::MAX,
        z: i16::MAX,
    };
    tx.read().paint_body.range(lo..=hi).collect()
}

/// A connection's allowance of one kind of message: at most `max` in each
/// one-second window, the window starting at the first message after the
/// last one ended. `Rate::new()` is the allowance for `paint`.
#[derive(Debug)]
pub struct Rate {
    max: u32,
    since: Option<Instant>,
    used: u32,
}

impl Default for Rate {
    fn default() -> Rate {
        Rate::per_second(MAX_PER_SECOND)
    }
}

impl Rate {
    /// `MAX_PER_SECOND` `paint` messages a second.
    pub fn new() -> Rate {
        Rate::default()
    }

    /// `max` messages a second.
    pub fn per_second(max: u32) -> Rate {
        Rate {
            max,
            since: None,
            used: 0,
        }
    }

    /// May a message sent at `now` go through? Counts it if so.
    pub fn allow(&mut self, now: Instant) -> bool {
        match self.since {
            Some(since) if now.saturating_duration_since(since) < Duration::from_secs(1) => {}
            _ => {
                self.since = Some(now);
                self.used = 0;
            }
        }
        if self.used >= self.max {
            return false;
        }
        self.used += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::memory;

    fn arena() -> Db<Arena> {
        let db = memory();
        bodies::ensure_spawned(&db).unwrap();
        db
    }

    /// A voxel the clone has.
    fn a_voxel(db: &Db<Arena>, body: BodyId) -> VoxelKey {
        db.read(|r| {
            r.voxels
                .iter()
                .map(|row| row.unwrap().0)
                .find(|k| k.body == body)
                .unwrap()
        })
    }

    fn body_paint(db: &Db<Arena>) -> Vec<(VoxelKey, u8)> {
        db.read(|r| r.paint_body.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    fn arena_paint(db: &Db<Arena>) -> Vec<(ArenaCell, u8)> {
        db.read(|r| r.paint_arena.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    #[test]
    fn paint_is_stored_and_only_grows() {
        let db = arena();
        let v = a_voxel(&db, CLONE);
        let p = a_voxel(&db, PLAYER);
        let stored = apply(
            &db,
            &[
                Entry::Body(v.clone(), 1),
                Entry::Body(p.clone(), 9),
                Entry::Arena((0, -3, 4), 2),
                Entry::Arena((3, 10, 0), 1),
            ],
            5,
        )
        .unwrap();
        assert_eq!(stored, 4);
        // spray can land on the player too; strength is held to 3
        assert_eq!(body_paint(&db), vec![(p.clone(), 3), (v.clone(), 1)]);
        assert_eq!(arena_paint(&db), vec![((0, -3, 4), 2), ((3, 10, 0), 1)]);
        // weaker paint changes nothing and writes nothing
        let sub = db.read(|r| r.paint_body.subscribe());
        let asub = db.read(|r| r.paint_arena.subscribe());
        let stored = apply(
            &db,
            &[
                Entry::Body(p.clone(), 1),
                Entry::Arena((0, -3, 4), 1),
                Entry::Arena((0, -3, 4), 2),
            ],
            6,
        )
        .unwrap();
        assert_eq!(stored, 0);
        assert!(sub.try_recv().unwrap().is_none());
        assert!(asub.try_recv().unwrap().is_none());
        // stronger paint raises it; repeats in one batch count once
        let stored = apply(
            &db,
            &[
                Entry::Body(v.clone(), 2),
                Entry::Body(v.clone(), 3),
                Entry::Body(v.clone(), 1),
                Entry::Arena((0, -3, 4), 3),
            ],
            7,
        )
        .unwrap();
        assert_eq!(stored, 2);
        assert_eq!(body_paint(&db), vec![(p, 3), (v, 3)]);
        assert_eq!(arena_paint(&db), vec![((0, -3, 4), 3), ((3, 10, 0), 1)]);
    }

    #[test]
    fn paint_on_a_missing_voxel_is_skipped() {
        let db = arena();
        let v = a_voxel(&db, CLONE);
        let missing = [
            VoxelKey {
                body: 77,
                ..v.clone()
            },
            VoxelKey {
                x: 100,
                ..v.clone()
            },
            VoxelKey {
                part: 200,
                ..v.clone()
            },
        ];
        let mut entries: Vec<Entry> = missing.iter().map(|k| Entry::Body(k.clone(), 2)).collect();
        entries.push(Entry::Body(v.clone(), 0));
        assert_eq!(apply(&db, &entries, 1).unwrap(), 0);
        assert!(body_paint(&db).is_empty());
        entries.push(Entry::Body(v.clone(), 2));
        assert_eq!(apply(&db, &entries, 1).unwrap(), 1);
        assert_eq!(body_paint(&db), vec![(v, 2)]);
    }

    #[test]
    fn arena_cells_outside_the_arena_are_skipped() {
        let db = arena();
        let outside = [
            (0, 600, 0),
            (0, -601, 0),
            (0, 0, 600),
            (0, 0, -601),
            (1, 0, -1),
            (2, 0, 200),
            (4, 600, 5),
            (3, -601, 5),
            (5, 0, 0),
            (255, 0, 0),
        ];
        let entries: Vec<Entry> = outside.iter().map(|&c| Entry::Arena(c, 3)).collect();
        assert_eq!(apply(&db, &entries, 1).unwrap(), 0);
        assert!(arena_paint(&db).is_empty());
        let edges = [
            (0, -600, -600),
            (0, 599, 599),
            (1, -600, 0),
            (2, 599, 199),
            (4, 0, 0),
        ];
        let entries: Vec<Entry> = edges.iter().map(|&c| Entry::Arena(c, 1)).collect();
        assert_eq!(apply(&db, &entries, 1).unwrap(), 5);
        assert_eq!(arena_paint(&db).len(), 5);
    }

    #[test]
    fn the_cell_limit_holds() {
        let db = arena();
        tuning::set(&db, "blood.max_cells", 5000).unwrap();
        let row = |v: i16, n: i16, s: u8| -> Vec<Entry> {
            (0..n).map(|u| Entry::Arena((0, u, v), s)).collect()
        };
        // a repeat in one batch is one cell
        let mut first = row(0, 3, 1);
        first.extend(row(0, 3, 2));
        assert_eq!(apply(&db, &first, 1).unwrap(), 3);
        // eight more: two fit
        assert_eq!(apply(&db, &row(1, 8, 1), 2).unwrap(), 2);
        assert_eq!(arena_paint(&db).len(), 5);
        db.read(|r| assert_eq!(r.paint_cells.get(&0).unwrap(), Some(5)));
        // full: a new cell is skipped, a held one still grows, body paint
        // is not limited
        let v = a_voxel(&db, CLONE);
        let stored = apply(
            &db,
            &[
                Entry::Arena((0, 0, 7), 3),
                Entry::Arena((0, 0, 0), 3),
                Entry::Body(v, 1),
            ],
            3,
        )
        .unwrap();
        assert_eq!(stored, 2);
        assert_eq!(arena_paint(&db).len(), 5);
        assert!(arena_paint(&db).contains(&((0, 0, 0), 3)));
        // a limit of 0 keeps none
        let db = arena();
        tuning::set(&db, "blood.max_cells", 0).unwrap();
        assert_eq!(apply(&db, &row(0, 4, 1), 1).unwrap(), 0);
        assert!(arena_paint(&db).is_empty());
    }

    #[test]
    fn too_many_messages_are_refused() {
        let t0 = Instant::now();
        let mut rate = Rate::new();
        for i in 0..MAX_PER_SECOND {
            assert!(
                rate.allow(t0 + Duration::from_millis(u64::from(i) * 10)),
                "{i}"
            );
        }
        assert!(!rate.allow(t0 + Duration::from_millis(500)));
        assert!(!rate.allow(t0 + Duration::from_millis(999)));
        // a new second, a new allowance
        let t1 = t0 + Duration::from_secs(1);
        for i in 0..MAX_PER_SECOND {
            assert!(rate.allow(t1 + Duration::from_millis(u64::from(i))), "{i}");
        }
        assert!(!rate.allow(t1 + Duration::from_millis(900)));
    }

    #[test]
    fn reset_clears_paint() {
        let db = arena();
        let v = a_voxel(&db, CLONE);
        let p = a_voxel(&db, PLAYER);
        apply(
            &db,
            &[
                Entry::Body(v, 2),
                Entry::Body(p, 2),
                Entry::Arena((0, 1, 1), 2),
                Entry::Arena((2, 1, 1), 2),
            ],
            1,
        )
        .unwrap();
        bodies::reset(&db).unwrap();
        assert!(body_paint(&db).is_empty());
        assert!(arena_paint(&db).is_empty());
        db.read(|r| assert_eq!(r.paint_cells.get(&0).unwrap(), None));
        // the count starts again from nothing
        tuning::set(&db, "blood.max_cells", 2000).unwrap();
        let entries: Vec<Entry> = (0..3).map(|u| Entry::Arena((0, u, 0), 1)).collect();
        assert_eq!(apply(&db, &entries, 2).unwrap(), 2);
    }
}
