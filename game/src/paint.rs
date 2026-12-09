//! Blood paint that is kept: a strength 1..=3 per body voxel
//! (`paint_body`), per 20 mm cell of a block's face (`paint_place`: the
//! readout and bodies, slice 3, blood kept by face) and per 20 mm cell of
//! the field's four walls (`paint_arena`). The browser decides where drops
//! land and sends the spots in batches; the server checks them loosely,
//! keeps the strongest strength sent for each spot, and sends everything
//! on connect. (Weather, slice 7: and in the rain, on a top open to the
//! sky.) (Slice 3) Water washes paint off: a lowering is taken only
//! where a basin's water is over the spot.

use std::collections::{BTreeMap, HashMap};

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, ArenaWrite, BlockState, BodyId, PartIx, VoxelKey};
use crate::tuning;

/// The most entries one `paint` message carries.
pub const MAX_ENTRIES: usize = 256;
/// The most `paint` messages one connection may send in a second.
pub const MAX_PER_SECOND: u32 = 20;
/// The strongest paint.
pub const MAX_STRENGTH: u8 = 3;
/// Wall cells along a wall lie in `-ARENA_CELLS..ARENA_CELLS` (the arena,
/// slice 1: the 64 m field).
pub const ARENA_CELLS: i16 = 1600;
/// Wall cells lie `0..WALL_CELLS` up (the field's 6 m walls).
pub const WALL_CELLS: i16 = 300;
/// A face cell's side (mm).
pub const CELL_MM: i32 = 20;
/// (Slice 3) How far above the water's level a washed spot may be (mm): the
/// page's water and the server's differ a little in time.
pub const WASH_SLACK_MM: i32 = 50;

/// The old floor (surface 0): no longer kept (bodies, slice 3: the tops
/// are block faces); walls are the field's four, 1 (+x), 2 (−x), 3 (+z),
/// 4 (−z).
pub const FLOOR: u8 = 0;
pub const LAST_WALL: u8 = 4;

/// A cell of the field's walls: (surface, u, v), (along, up).
pub type ArenaCell = (u8, i16, i16);
/// (Slice 3) A cell of a block's face: (block, face, u, v); faces 0..=5
/// are +x −x +y −y +z −z, u and v in 20 mm cells from the face's low
/// corner along (z, y) on the x faces, (x, z) on the y faces, (x, y) on
/// the z faces (place.js's and paint.js's).
pub type FaceCell = (u32, u8, i16, i16);

/// One painted spot, as sent.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Entry {
    /// A body voxel and the strength sent.
    Body(VoxelKey, u8),
    /// A wall cell and the strength sent.
    Arena(ArenaCell, u8),
    /// (Slice 3) A face cell and the strength sent.
    Face(FaceCell, u8),
    /// (Slice 3) A body voxel washed down to the strength sent, at its
    /// world place (mm).
    WashBody(VoxelKey, u8, [i32; 3]),
    /// (Slice 3) A face cell washed down to the strength sent.
    WashFace(FaceCell, u8),
}

/// Is `cell` on one of the field's walls?
pub fn inside((surface, u, v): ArenaCell) -> bool {
    let along = (-ARENA_CELLS..ARENA_CELLS).contains(&u);
    match surface {
        1..=LAST_WALL => along && (0..WALL_CELLS).contains(&v),
        _ => false,
    }
}

/// (Slice 3) The middle of face cell `cell` (mm) on block box `k` (x0 y0
/// z0 x1 y1 z1), or None when the cell is off the face.
pub fn face_centre(k: &[i32; 6], (_, face, u, v): FaceCell) -> Option<[i32; 3]> {
    if face > 5 || u < 0 || v < 0 {
        return None;
    }
    let axis = usize::from(face / 2);
    let (ua, va) = match axis {
        0 => (2, 1),
        1 => (0, 2),
        _ => (0, 1),
    };
    let cells = |a: usize| (k[3 + a] - k[a] + CELL_MM - 1) / CELL_MM;
    if i32::from(u) >= cells(ua) || i32::from(v) >= cells(va) {
        return None;
    }
    let mut p = [0; 3];
    p[axis] = if face % 2 == 0 { k[3 + axis] } else { k[axis] };
    p[ua] = (k[ua] + i32::from(u) * CELL_MM + CELL_MM / 2).min(k[3 + ua]);
    p[va] = (k[va] + i32::from(v) * CELL_MM + CELL_MM / 2).min(k[3 + va]);
    Some(p)
}

/// (Slice 3) Where face cell `cell` is now (mm), None when its block is gone
/// or the cell is off its face.
fn face_now(r: &ArenaRead<'_>, cell: FaceCell) -> fold3::Result<Option<[i32; 3]>> {
    let Some(k) = crate::place::get().block(cell.0) else { return Ok(None) };
    let s = r.place_changes.get(&cell.0)?.unwrap_or_default();
    if s.level >= BlockState::GONE {
        return Ok(None);
    }
    let bx = [k[0], k[1] - s.drop_mm, k[2], k[3], k[4] - s.drop_mm, k[5]];
    Ok(face_centre(&bx, cell))
}

/// (Slice 3) Whether a basin's water is over `p` (mm), give or take
/// [`WASH_SLACK_MM`].
fn under_water(r: &ArenaRead<'_>, p: [i32; 3], now_ms: u64) -> fold3::Result<bool> {
    Ok(crate::water::level_at(r, p[0], p[2], now_ms)?.is_some_and(|level| p[1] < level + WASH_SLACK_MM))
}

/// Store a batch of paint in one transaction and return how many rows it
/// wrote (new spots, spots made stronger, and spots washed). A body entry
/// is kept only if that voxel exists (on any body); a wall entry only if
/// the cell is [`inside`]; a face entry only if its block is there and the
/// cell on its face. The strength kept is `max(old, min(s, 3))`; a
/// strength of 0 is skipped. Once the walls and faces hold `blood.max_cells`
/// cells, new cells are skipped (cells already held can still grow
/// stronger). (Slice 3) A wash entry lowers a spot to its strength (0
/// removes it) only where water is over it at `now_ms` (a body voxel's
/// place as sent, a face cell's where its block is now); a raise and a
/// wash of one spot in a batch: the wash is taken after. Entries that do
/// not qualify are skipped, not refused.
///
/// The cell limit is counted from the `paint_cells` and `paint_faces` views
/// (the rows as committed) plus the new cells of this batch, so a message
/// costs its own entries, not the size of the tables.
pub fn apply(db: &Db<Arena>, entries: &[Entry], now_ms: u64) -> Result<u32, String> {
    db.write(|tx| {
        let r = tx.read();
        let max_cells = usize::try_from(tuning::value_in(&r, "blood.max_cells")?.max(0) / 1000)
            .unwrap_or(usize::MAX);
        let mut cells = usize::try_from(
            (r.paint_cells.get(&0)?.unwrap_or(0) + r.paint_faces.get(&0)?.unwrap_or(0)).max(0),
        )
        .unwrap_or(usize::MAX);
        // spot -> (stored strength, strength to store)
        let mut body: BTreeMap<VoxelKey, (u8, u8)> = BTreeMap::new();
        let mut arena: BTreeMap<ArenaCell, (u8, u8)> = BTreeMap::new();
        let mut faces: BTreeMap<FaceCell, (u8, u8)> = BTreeMap::new();
        // (slice 3) spot -> the strength washed down to (the least sent)
        let mut washed_body: BTreeMap<VoxelKey, u8> = BTreeMap::new();
        let mut washed_face: BTreeMap<FaceCell, u8> = BTreeMap::new();
        // (weather, slice 7) in the rain a top open to the sky is washed too
        let rain = crate::grid::rain_in(&r)? > 0;
        let ch = if rain { Some(crate::matter::read(&r)?) } else { None };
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
                Entry::Face(cell, s) => {
                    let s = (*s).min(MAX_STRENGTH);
                    if s == 0 {
                        continue;
                    }
                    let spot = match faces.get_mut(cell) {
                        Some(spot) => spot,
                        None => {
                            if face_now(&r, *cell)?.is_none() {
                                continue;
                            }
                            let old = r.paint_place.get(cell)?.unwrap_or(0);
                            if old == 0 {
                                if cells >= max_cells {
                                    continue;
                                }
                                cells += 1;
                            }
                            faces.entry(*cell).or_insert((old, old))
                        }
                    };
                    spot.1 = spot.1.max(s);
                }
                Entry::WashBody(key, s, at) => {
                    if !r.voxels.contains(key)? || !under_water(&r, *at, now_ms)? {
                        continue;
                    }
                    let w = washed_body.entry(key.clone()).or_insert(MAX_STRENGTH);
                    *w = (*w).min(*s);
                }
                Entry::WashFace(cell, s) => {
                    let Some(p) = face_now(&r, *cell)? else { continue };
                    let rained = cell.1 == 2 && ch.as_ref().is_some_and(|ch| crate::fire::open_sky(crate::place::get(), ch, [p[0], p[1] + 5, p[2]]));
                    if !rained && !under_water(&r, p, now_ms)? {
                        continue;
                    }
                    let w = washed_face.entry(*cell).or_insert(MAX_STRENGTH);
                    *w = (*w).min(*s);
                }
            }
        }
        let mut stored = 0u32;
        for (key, s) in washed_body {
            let spot = match body.get_mut(&key) {
                Some(spot) => spot,
                None => {
                    let old = r.paint_body.get(&key)?.unwrap_or(0);
                    body.entry(key).or_insert((old, old))
                }
            };
            spot.1 = spot.1.min(s);
        }
        for (cell, s) in washed_face {
            let spot = match faces.get_mut(&cell) {
                Some(spot) => spot,
                None => {
                    let old = r.paint_place.get(&cell)?.unwrap_or(0);
                    faces.entry(cell).or_insert((old, old))
                }
            };
            spot.1 = spot.1.min(s);
        }
        for (key, (old, new)) in body {
            if new == old {
                continue;
            }
            if new == 0 {
                tx.paint_body.remove(&key)?;
            } else {
                tx.paint_body.upsert(key, new)?;
            }
            stored += 1;
        }
        for (cell, (old, new)) in arena {
            if new > old {
                tx.paint_arena.upsert(cell, new)?;
                stored += 1;
            }
        }
        for (cell, (old, new)) in faces {
            if new == old {
                continue;
            }
            if new == 0 {
                tx.paint_place.remove(&cell)?;
            } else {
                tx.paint_place.upsert(cell, new)?;
            }
            stored += 1;
        }
        Ok(stored)
    })
    .map_err(|e| format!("could not store the paint: {e}"))
}

/// (Slice 3) Block `id` knocked out or burnt through: its faces' paint goes.
pub fn block_gone(tx: &mut ArenaWrite<'_>, id: u32) -> fold3::Result<()> {
    let cells: Vec<FaceCell> = tx
        .read()
        .paint_place
        .range((id, 0, i16::MIN, i16::MIN)..=(id, 5, i16::MAX, i16::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for cell in cells {
        tx.paint_place.remove(&cell)?;
    }
    Ok(())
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
    // every remove before any insert: alternating them in one fold3
    // transaction costs time that grows with the square of the rows
    let moved: Vec<(&VoxelKey, BodyId, u8)> = moved
        .into_iter()
        .filter_map(|(key, to)| painted.get(key).map(|&s| (key, to, s)))
        .collect();
    for (key, _, _) in &moved {
        tx.paint_body.remove(key)?;
    }
    for (key, to, s) in moved {
        tx.paint_body.upsert(
            VoxelKey {
                body: to,
                ..key.clone()
            },
            s,
        )?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::memory;

    fn arena() -> Db<Arena> {
        let db = memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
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
                Entry::Arena((1, -3, 4), 2),
                Entry::Arena((3, 10, 0), 1),
            ],
            5,
        )
        .unwrap();
        assert_eq!(stored, 4);
        // spray can land on the player too; strength is held to 3
        assert_eq!(body_paint(&db), vec![(p.clone(), 3), (v.clone(), 1)]);
        assert_eq!(arena_paint(&db), vec![((1, -3, 4), 2), ((3, 10, 0), 1)]);
        // weaker paint changes nothing and writes nothing
        let sub = db.read(|r| r.paint_body.subscribe());
        let asub = db.read(|r| r.paint_arena.subscribe());
        let stored = apply(
            &db,
            &[
                Entry::Body(p.clone(), 1),
                Entry::Arena((1, -3, 4), 1),
                Entry::Arena((1, -3, 4), 2),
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
                Entry::Arena((1, -3, 4), 3),
            ],
            7,
        )
        .unwrap();
        assert_eq!(stored, 2);
        assert_eq!(body_paint(&db), vec![(p, 3), (v, 3)]);
        assert_eq!(arena_paint(&db), vec![((1, -3, 4), 3), ((3, 10, 0), 1)]);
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
            (0, 0, 0), // the old floor (bodies, slice 3: the tops are faces)
            (1, 1600, 0),
            (1, -1601, 0),
            (3, 0, 300),
            (4, 0, -1),
            (1, 0, -1),
            (2, 0, 300),
            (4, 1600, 5),
            (3, -1601, 5),
            (5, 0, 0),
            (255, 0, 0),
        ];
        let entries: Vec<Entry> = outside.iter().map(|&c| Entry::Arena(c, 3)).collect();
        assert_eq!(apply(&db, &entries, 1).unwrap(), 0);
        assert!(arena_paint(&db).is_empty());
        let edges = [
            (3, -1600, 0),
            (4, 1599, 299),
            (1, -1600, 0),
            (2, 1599, 299),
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
            (0..n).map(|u| Entry::Arena((1, u, v), s)).collect()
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
                Entry::Arena((1, 0, 7), 3),
                Entry::Arena((1, 0, 0), 3),
                Entry::Body(v, 1),
            ],
            3,
        )
        .unwrap();
        assert_eq!(stored, 2);
        assert_eq!(arena_paint(&db).len(), 5);
        assert!(arena_paint(&db).contains(&((1, 0, 0), 3)));
        // a limit of 0 keeps none
        let db = arena();
        tuning::set(&db, "blood.max_cells", 0).unwrap();
        assert_eq!(apply(&db, &row(0, 4, 1), 1).unwrap(), 0);
        assert!(arena_paint(&db).is_empty());
    }

    fn face_paint(db: &Db<Arena>) -> Vec<(FaceCell, u8)> {
        db.read(|r| r.paint_place.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    /// (Bodies, slice 3) A block's top cell under water at `now` (block, its
    /// top's cell, the point) and one far from any water.
    fn wet_and_dry_tops(db: &Db<Arena>, now: u64) -> (FaceCell, [i32; 3], FaceCell) {
        let b = crate::place::get();
        let mut wet = None;
        let mut dry = None;
        for (id, k) in b.blocks.iter().enumerate() {
            let (x, z) = ((k[0] + k[3]) / 2, (k[2] + k[5]) / 2);
            let cell = (id as u32, 2u8, ((x - k[0]) / CELL_MM) as i16, ((z - k[2]) / CELL_MM) as i16);
            let level = db.read(|r| crate::water::level_at(r, x, z, now)).unwrap();
            match level {
                Some(l) if wet.is_none() && k[4] < l - 200 && crate::water::basin_at(b, k[0], k[2]).is_some() && crate::water::basin_at(b, k[3] - 1, k[5] - 1).is_some() => {
                    wet = Some((cell, face_centre(&[k[0], k[1], k[2], k[3], k[4], k[5]], cell).unwrap()));
                }
                None if dry.is_none() && crate::water::basin_at(b, x, z).is_none() => dry = Some(cell),
                _ => {}
            }
        }
        let (wet, p) = wet.expect("a top under water");
        (wet, p, dry.expect("a dry top"))
    }

    #[test]
    fn face_cells_are_kept_by_block_and_face() {
        let db = arena();
        let b = crate::place::get();
        let k = b.block(0).unwrap();
        let (w, h) = ((k[3] - k[0] + CELL_MM - 1) / CELL_MM, (k[5] - k[2] + CELL_MM - 1) / CELL_MM);
        let (u1, v1) = ((w - 1) as i16, (h - 1) as i16);
        let stored = apply(
            &db,
            &[
                Entry::Face((0, 2, 0, 0), 2),
                Entry::Face((0, 2, u1, v1), 9),
                Entry::Face((0, 2, u1 + 1, 0), 1),       // off the top
                Entry::Face((0, 2, -1, 0), 1),           // off the top
                Entry::Face((0, 6, 0, 0), 1),            // no such face
                Entry::Face((b.blocks.len() as u32, 2, 0, 0), 1), // no such block
                Entry::Face((0, 2, 0, 0), 0),            // nothing
            ],
            1,
        )
        .unwrap();
        assert_eq!(stored, 2);
        assert_eq!(face_paint(&db), vec![((0, 2, 0, 0), 2), ((0, 2, u1, v1), 3)]);
        // only grows
        assert_eq!(apply(&db, &[Entry::Face((0, 2, 0, 0), 1)], 2).unwrap(), 0);
        db.read(|r| assert_eq!(r.paint_faces.get(&0).unwrap(), Some(2)));
        // faces and walls share the limit
        tuning::set(&db, "blood.max_cells", 3000).unwrap();
        let stored = apply(&db, &[Entry::Arena((1, 0, 0), 1), Entry::Face((0, 0, 0, 0), 1), Entry::Arena((1, 1, 0), 1)], 3).unwrap();
        assert_eq!(stored, 1);
        // a block knocked out loses its faces' paint
        db.write(|tx| block_gone(tx, 0)).unwrap();
        assert!(face_paint(&db).is_empty());
        db.read(|r| assert_eq!(r.paint_faces.get(&0).unwrap(), None));
        // and paint on a gone block is skipped
        db.write(|tx| tx.place_changes.upsert(0, BlockState { level: BlockState::GONE, ..Default::default() })).unwrap();
        assert_eq!(apply(&db, &[Entry::Face((0, 2, 0, 0), 2)], 4).unwrap(), 0);
    }

    #[test]
    fn face_centre_follows_the_face_axes() {
        let k = [1000, 0, -500, 1100, 250, -300];
        // +x: u along z, v along y, on the high x plane
        assert_eq!(face_centre(&k, (0, 0, 2, 3)), Some([1100, 70, -450]));
        // −y: u along x, v along z, on the low y plane
        assert_eq!(face_centre(&k, (0, 3, 4, 9)), Some([1090, 0, -310]));
        // −z: u along x, v along y
        assert_eq!(face_centre(&k, (0, 5, 0, 12)), Some([1010, 250, -500]));
        assert_eq!(face_centre(&k, (0, 5, 5, 0)), None);
        assert_eq!(face_centre(&k, (0, 0, 10, 0)), None);
    }

    #[test]
    fn water_washes_paint_off_only_where_it_is() {
        let db = arena();
        let now = 1_000;
        let (wet, p, dry) = wet_and_dry_tops(&db, now);
        let v = a_voxel(&db, CLONE);
        apply(&db, &[Entry::Face(wet, 3), Entry::Face(dry, 3), Entry::Body(v.clone(), 3)], now).unwrap();
        // under water: down to what was sent (0 removes it); dry: kept
        let stored = apply(
            &db,
            &[
                Entry::WashFace(wet, 1),
                Entry::WashFace(dry, 0),
                Entry::WashBody(v.clone(), 2, [p[0], p[1] + 100, p[2]]),
            ],
            now,
        )
        .unwrap();
        assert_eq!(stored, 2);
        let faces = face_paint(&db);
        assert!(faces.contains(&(wet, 1)) && faces.contains(&(dry, 3)), "{faces:?}");
        assert_eq!(body_paint(&db), vec![(v.clone(), 2)]);
        // a body said to be far from water is not washed; a wash never raises
        let far = crate::place::get().block(dry.0).unwrap();
        let stored = apply(&db, &[Entry::WashBody(v.clone(), 0, [far[0], far[4] + 100, far[2]]), Entry::WashFace(wet, 3)], now).unwrap();
        assert_eq!(stored, 0);
        assert_eq!(apply(&db, &[Entry::WashFace(wet, 0), Entry::WashBody(v.clone(), 0, p)], now).unwrap(), 2);
        assert!(!face_paint(&db).iter().any(|(c, _)| *c == wet));
        assert!(body_paint(&db).is_empty());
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
                Entry::Arena((1, 1, 1), 2),
                Entry::Arena((2, 1, 1), 2),
                Entry::Face((0, 2, 0, 0), 2),
            ],
            1,
        )
        .unwrap();
        bodies::reset(&db).unwrap();
        assert!(body_paint(&db).is_empty());
        assert!(arena_paint(&db).is_empty());
        assert!(face_paint(&db).is_empty());
        db.read(|r| assert_eq!(r.paint_cells.get(&0).unwrap(), None));
        // the count starts again from nothing
        tuning::set(&db, "blood.max_cells", 2000).unwrap();
        let entries: Vec<Entry> = (0..3).map(|u| Entry::Arena((1, u, 0), 1)).collect();
        assert_eq!(apply(&db, &entries, 2).unwrap(), 2);
    }
}
