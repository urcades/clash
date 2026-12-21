//! Broken bones, per limb segment. A segment is a stretch of limb that
//! breaks as one: each upper arm, forearm and hand is one (segment 0); each
//! leg part is two, the thigh (segment 0, rows at or above the knee) and
//! the shin (segment 1, rows below it). Feet, fingers, neck and hips have
//! none.
//!
//! (Fix-ups, call 5) The ribs and the skull break too, but do not hang and
//! never stop their part ([`stops_part`]). Each rib is a row of the
//! torso's banded rib cage on one side (`sculpt::rib`), its `breaks` row
//! (body, torso, [`rib_segment`]) at level [`FULLY`] once any of its bone
//! is crushed or gone (a rib is one voxel thick: any crush goes through
//! it). The skull is the head's bone round the brain (`sculpt::skull`),
//! its row (body, head, 0) cracked ([`PARTLY`]) at `break.skull_crack_pm`
//! of it crushed or gone, crushed ([`FULLY`]) at `break.skull_crush_pm`.
//! What they do is the strike's: a later blow at a broken rib drives it
//! into the lung, a crushing blow on a crushed skull into the brain, a
//! cracked skull is knocked out more easily; and the browser's wind
//! returns slower by how many ribs are broken.
//!
//! A segment's state is derived from its voxels on one body, row by row
//! (a row is one part-local y level), against how much bone each row had
//! at spawn (from the anatomy's fill, not a stored table). Only broken
//! segments have a `breaks` row. Loose pieces never get new rows: a row
//! moves with a part that goes whole to a piece, and is otherwise dropped
//! (`strike::apply`).

use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::{Arc, Mutex, OnceLock};

use crate::anatomy::{
    HEAD, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, RIGHT_HAND, RIGHT_LEG, TORSO,
    UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::schema::{ArenaWrite, BodyId, Break, PartIx, Tissue, VoxelKey, VoxelRow, VoxelState};
use crate::{rig, tuning, voxels};

/// Partly broken.
pub const PARTLY: u8 = 1;
/// Fully broken: the part stops working (`schema`'s `part_works`).
pub const FULLY: u8 = 2;
/// (Creatures, slice 4, design 8.5) Jammed: a joint of a machine's frame
/// crushed by a blunt blow; the segment that joint turns stops as a fully
/// broken one does (the gate is `level < 2`), and the page locks it where
/// it was instead of letting it hang. Not derived from the voxels: a jam
/// is written by the strike that made it ([`jams`]) and kept by
/// [`recompute_from`] until the bone breaks through (then it hangs).
pub const JAMMED: u8 = 3;

/// The joints a jam is judged at (design 8.5): each segment and the
/// body-space point (mm) of the joint that turns it: the shoulders, the
/// elbows, the wrists, the hips and the knees, from the sculpt's joints
/// (the parts' pivots; the knee is the leg's own bone chain's).
pub fn joints() -> [(PartIx, u8, [i32; 3]); 10] {
    let p = crate::anatomy::body_pivot;
    let knee = |leg: PartIx| {
        let k = crate::sculpt::KNEE;
        [k[0] * p(leg)[0].signum(), k[1], k[2]]
    };
    [
        (UPPER_LEFT_ARM, 0, p(UPPER_LEFT_ARM)),
        (UPPER_RIGHT_ARM, 0, p(UPPER_RIGHT_ARM)),
        (LOWER_LEFT_ARM, 0, p(LOWER_LEFT_ARM)),
        (LOWER_RIGHT_ARM, 0, p(LOWER_RIGHT_ARM)),
        (LEFT_HAND, 0, p(LEFT_HAND)),
        (RIGHT_HAND, 0, p(RIGHT_HAND)),
        (LEFT_LEG, 0, p(LEFT_LEG)),
        (RIGHT_LEG, 0, p(RIGHT_LEG)),
        (LEFT_LEG, 1, knee(LEFT_LEG)),
        (RIGHT_LEG, 1, knee(RIGHT_LEG)),
    ]
}

/// The segments a blow jams (design 8.5, pure): those whose joint lies
/// within `jam_mm` of a frame voxel it crushed (`crushed`: part and
/// part-local cell; any part, so crushed bone either side of an elbow
/// jams the forearm), each once, in [`joints`] order.
pub fn jams(crushed: &[(PartIx, [i16; 3])], jam_mm: i64) -> Vec<(PartIx, u8)> {
    let mut out = Vec::new();
    for (part, segment, at) in joints() {
        let near = crushed.iter().any(|&(q, c)| {
            let o = voxels::cell_of(crate::anatomy::body_pivot(q));
            let v = voxels::VOXEL_MM;
            let mm = [
                (o[0] + i32::from(c[0])) * v,
                (o[1] + i32::from(c[1])) * v + voxels::GRID_Y0,
                (o[2] + i32::from(c[2])) * v,
            ];
            let d2: i64 = (0..3).map(|i| i64::from(mm[i] - at[i]).pow(2)).sum();
            d2 <= jam_mm * jam_mm
        });
        if near && !out.contains(&(part, segment)) {
            out.push((part, segment));
        }
    }
    out
}

/// The segments `part` has: none, `[0]`, or `[0, 1]` for a leg.
pub fn segments(part: PartIx) -> &'static [u8] {
    match part {
        UPPER_LEFT_ARM | LOWER_LEFT_ARM | LEFT_HAND | UPPER_RIGHT_ARM | LOWER_RIGHT_ARM
        | RIGHT_HAND => &[0],
        LEFT_LEG | RIGHT_LEG => &[0, 1],
        _ => &[],
    }
}

/// The segment holding row `y` of `part`: a leg's shin (1) below the knee,
/// else 0.
pub fn segment_of(part: PartIx, y: i16) -> u8 {
    match part {
        LEFT_LEG | RIGHT_LEG if rig::bone_of(part, y) != part as usize => 1,
        _ => 0,
    }
}

/// How many Bone voxels each row of each part had at spawn.
fn spawn_bone(part: PartIx) -> &'static BTreeMap<i16, u32> {
    static ROWS: OnceLock<Vec<BTreeMap<i16, u32>>> = OnceLock::new();
    &ROWS.get_or_init(|| {
        voxels::fills()
            .iter()
            .map(|fill| {
                let mut rows = BTreeMap::new();
                for &((_, y, _), t) in fill {
                    if t == Tissue::Bone {
                        *rows.entry(y).or_insert(0) += 1;
                    }
                }
                rows
            })
            .collect()
    })[part as usize]
}

/// [`spawn_rows`] for a body of `build` (stats and builds: its own
/// shape's bones at spawn). Exactly [`spawn_rows`] for the default.
pub fn spawn_rows_for(part: PartIx, segment: u8, build: &crate::build::Build) -> BTreeMap<i16, u32> {
    if build.is_default_shape() {
        return spawn_rows(part, segment);
    }
    let mut rows = BTreeMap::new();
    for &((_, y, _), t) in &crate::voxels::fills_for(build)[part as usize] {
        if t == Tissue::Bone && segment_of(part, y) == segment {
            *rows.entry(y).or_insert(0) += 1;
        }
    }
    rows
}

/// The spawn bone count of each row of `part`'s `segment`.
pub fn spawn_rows(part: PartIx, segment: u8) -> BTreeMap<i16, u32> {
    spawn_bone(part)
        .iter()
        .filter(|&(&y, _)| segment_of(part, y) == segment)
        .map(|(&y, &n)| (y, n))
        .collect()
}

/// The state of one segment from its voxels on one body (`cells`: part-
/// local cells and rows, all of this segment) and its rows' spawn bone
/// counts (`spawn`). Rows run from the end nearest the body (the smallest
/// |y|) outward; only bone voxels still on this body, Intact or Crushed,
/// count.
///
/// - Fully broken (2): starting from the Intact bone of the nearest row
///   that still has bone, a flood through Intact bone (any of the 26
///   neighbours, so a diagonal join holds) does
///   not reach every row that still has bone: `y` is the first row beyond
///   the farthest one it reached (or the nearest row itself, when its bone
///   is all crushed). So a bone crushed through anywhere, even in a
///   staggered pattern, with bone beyond, is broken; a stump (no bone
///   beyond the cut) is not; a hole that leaves a path round it is not.
/// - Partly broken (1): not fully, and some row keeps at most `partly_pm /
///   1000` of its spawn bone Intact. The outermost row of a stump (a
///   segment whose farthest bone is gone) is not counted: the cut thins
///   it. `y` is the weakest counted row (ties: the nearest the body).
/// - Whole otherwise, with `y` 0.
pub fn of(cells: &[([i16; 3], VoxelRow)], spawn: &BTreeMap<i16, u32>, partly_pm: i64) -> Break {
    let whole = Break { level: 0, y: 0 };
    let bone: Vec<([i16; 3], bool)> = cells
        .iter()
        .filter(|(_, r)| r.tissue == Tissue::Bone)
        .map(|(c, r)| (*c, r.state == VoxelState::Intact))
        .collect();
    // the rows that still have bone, nearest the body first
    let mut rows: Vec<i16> = bone.iter().map(|(c, _)| c[1]).collect();
    rows.sort_by_key(|y| (y.abs(), *y));
    rows.dedup();
    let Some(&first) = rows.first() else {
        return whole;
    };
    let last = *rows.last().expect("a first row");
    if let Some(masks) = bone_masks(&bone, first, last) {
        let end = usize::from(last.abs_diff(first));
        let Some(far) = farthest_row(&masks[..=end]) else {
            return Break { level: FULLY, y: first };
        };
        if let Some(&y) = rows.iter().find(|y| usize::from(y.abs_diff(first)) > far) {
            return Break { level: FULLY, y };
        }
        return weakest_row(&rows, spawn, partly_pm, |y| {
            i64::from(masks[usize::from(y.abs_diff(first))].count_ones())
        });
    }
    let intact: crate::fxhash::FxSet<[i16; 3]> = bone.iter().filter(|(_, ok)| *ok).map(|(c, _)| *c).collect();
    let start: Vec<[i16; 3]> = intact.iter().filter(|c| c[1] == first).copied().collect();
    if start.is_empty() {
        return Break {
            level: FULLY,
            y: first,
        };
    }
    let reached = flood(&intact, start);
    let far = reached
        .iter()
        .map(|c| c[1].abs())
        .max()
        .expect("the start is reached");
    if let Some(&y) = rows.iter().find(|y| y.abs() > far) {
        return Break { level: FULLY, y };
    }
    weakest_row(&rows, spawn, partly_pm, |y| intact.iter().filter(|c| c[1] == y).count() as i64)
}

// Most limb bones fit an 8 × 8 cross-section, up to 64 rows extending
// in one direction from the joint. One bit per intact (x,z) gives both
// connectivity and the distinct intact count. Keep the general flood
// for shapes outside these bounds or crossing the joint.
fn bone_masks(bone: &[([i16; 3], bool)], first: i16, last: i16) -> Option<[u64; 64]> {
    let end = usize::from(last.abs_diff(first));
    if end >= 64 {
        return None;
    }
    let (left, back) = bone.iter().fold((i16::MAX, i16::MAX), |(x, z), (c, _)| {
        (x.min(c[0]), z.min(c[2]))
    });
    let mut rows = [0u64; 64];
    for &([x, y, z], intact) in bone {
        let i = usize::from(y.abs_diff(first));
        if i > end || (y != 0 && y.signum() != last.signum()) {
            return None;
        }
        if intact {
            let x = x.abs_diff(left);
            let z = z.abs_diff(back);
            if x >= 8 || z >= 8 {
                return None;
            }
            rows[i] |= 1u64 << (8 * z + x);
        }
    }
    Some(rows)
}

// Expand every reachable (x,z) to its 3 × 3 neighbourhood on this row
// and on both adjacent rows. Include the current cell (already reached)
// to visit exactly the 26 neighbours. Requeue a row whenever it gains a
// cell so paths that run sideways or back towards the joint work too.
fn farthest_row(rows: &[u64]) -> Option<usize> {
    if rows[0] == 0 {
        return None;
    }
    let mut seen = [0u64; 64];
    seen[0] = rows[0];
    let mut pending = 1u64;
    let mut far = 0;
    while pending != 0 && far + 1 < rows.len() {
        let i = pending.trailing_zeros() as usize;
        pending &= pending - 1;
        let r = seen[i];
        // Prevent wrapping from one z lane into the next.
        let wide = r | ((r & 0x7f7f_7f7f_7f7f_7f7f) << 1) | ((r & 0xfefe_fefe_fefe_fefe) >> 1);
        let adjacent = wide | (wide << 8) | (wide >> 8);
        for j in i.saturating_sub(1)..=(i + 1).min(rows.len() - 1) {
            let found = adjacent & rows[j] & !seen[j];
            if found != 0 {
                seen[j] |= found;
                pending |= 1 << j;
                far = far.max(j);
            }
        }
    }
    Some(far)
}

fn weakest_row(rows: &[i16], spawn: &BTreeMap<i16, u32>, partly_pm: i64, count: impl Fn(i16) -> i64) -> Break {
    // a stump: its farthest row of bone is nearer than the segment's end
    let end = spawn
        .iter()
        .filter(|&(_, &n)| n > 0)
        .map(|(y, _)| y.abs())
        .max()
        .unwrap_or(0);
    let last = *rows.last().expect("rows is not empty");
    let stump = last.abs() < end;
    let weakest = rows
        .iter()
        .filter(|&&y| !(stump && y == last))
        .filter_map(|&y| {
            spawn
                .get(&y)
                .filter(|&&n| n > 0)
                .map(|&n| (y, count(y), i64::from(n)))
        })
        .filter(|&(_, k, n)| k * 1000 <= partly_pm * n)
        .min_by(|a, b| {
            (a.1 * b.2)
                .cmp(&(b.1 * a.2))
                .then(a.0.abs().cmp(&b.0.abs()))
        });
    match weakest {
        Some((y, _, _)) => Break { level: PARTLY, y },
        None => Break { level: 0, y: 0 },
    }
}

/// Every cell of `cells` reached from `start` through any of the 26
/// neighbours in `cells` (bone joined only diagonally, as a slanted cut
/// can leave it, is still joined).
fn flood(cells: &crate::fxhash::FxSet<[i16; 3]>, start: Vec<[i16; 3]>) -> crate::fxhash::FxSet<[i16; 3]> {
    let mut seen: crate::fxhash::FxSet<[i16; 3]> = start.iter().copied().collect();
    let mut queue: VecDeque<[i16; 3]> = start.into();
    while let Some(c) = queue.pop_front() {
        for dz in -1..=1 {
            for dy in -1..=1 {
                for dx in -1..=1 {
                    let n = [c[0] + dx, c[1] + dy, c[2] + dz];
                    if n != c && cells.contains(&n) && seen.insert(n) {
                        queue.push_back(n);
                    }
                }
            }
        }
    }
    seen
}

/// (Fix-ups, call 5) The right side's ribs are numbered from here (the
/// left side's from 0), top down.
pub const RIGHT_RIBS: u8 = 16;

/// The fewest bone cells a row of the rib cage's side needs to be a rib.
const MIN_RIB: usize = 3;

/// Whether a broken row of `part` stops the part (`schema`'s
/// `part_works`) and hangs it (the page's): a limb's; never the ribs' or
/// the skull's.
pub fn stops_part(part: PartIx) -> bool {
    part != HEAD && part != TORSO
}

/// One rib at spawn: its `breaks` segment, its part-local row and its bone
/// cells (torso-local).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rib {
    pub segment: u8,
    pub y: i16,
    pub cells: Vec<[i16; 3]>,
}

/// The ribs and the skull of one shape at spawn ([`cage_for`]).
#[derive(Clone, Debug, Default)]
pub struct Cage {
    /// Top down, the left side's first.
    pub ribs: Vec<Rib>,
    /// The skull's bone cells (head-local).
    pub skull: Vec<[i16; 3]>,
}

/// The body-space centre (mm) of `part`'s local cell `c`.
pub fn centre_of(part: PartIx, c: [i16; 3]) -> [f64; 3] {
    let o = voxels::cell_of(crate::anatomy::body_pivot(part));
    let v = voxels::VOXEL_MM;
    [
        f64::from((o[0] + i32::from(c[0])) * v),
        f64::from((o[1] + i32::from(c[1])) * v + voxels::GRID_Y0),
        f64::from((o[2] + i32::from(c[2])) * v),
    ]
}

/// The [`Cage`] of a body of `build`'s shape, from its own spawn fill
/// (kind and shape: the skeleton's and the automaton's bone too), made
/// once per shape and kept.
pub fn cage_for(build: &crate::build::Build) -> Arc<Cage> {
    static MADE: OnceLock<Mutex<HashMap<[i32; 5], Arc<Cage>>>> = OnceLock::new();
    let key = build.shape_key();
    let made = MADE.get_or_init(Default::default);
    if let Some(c) = made.lock().expect("the cages' lock").get(&key) {
        return c.clone();
    }
    let fills = voxels::fills_for(build);
    let mut sides: [BTreeMap<i16, Vec<[i16; 3]>>; 2] = Default::default();
    for &((x, y, z), t) in &fills[TORSO as usize] {
        let c = [x, y, z];
        let p = centre_of(TORSO, c);
        if t == Tissue::Bone && crate::sculpt::rib(p) {
            sides[usize::from(p[0] < 0.0)].entry(y).or_default().push(c);
        }
    }
    let mut ribs = Vec::new();
    for (side, rows) in sides.into_iter().enumerate() {
        // (a row of the shell's cap with a cell or two is not a rib)
        let rows = rows.into_iter().rev().filter(|(_, cells)| cells.len() >= MIN_RIB);
        for (i, (y, cells)) in rows.enumerate() {
            let base = if side == 0 { 0 } else { RIGHT_RIBS };
            ribs.push(Rib { segment: base + u8::try_from(i.min(15)).expect("under 16"), y, cells });
        }
    }
    let skull = fills[HEAD as usize]
        .iter()
        .filter(|&&((x, y, z), t)| t == Tissue::Bone && crate::sculpt::skull(centre_of(HEAD, [x, y, z])))
        .map(|&((x, y, z), _)| [x, y, z])
        .collect();
    let cage = Arc::new(Cage { ribs, skull });
    let mut made = made.lock().expect("the cages' lock");
    if made.len() >= 64 {
        made.clear();
    }
    made.entry(key).or_insert(cage).clone()
}

/// Whether bone cell `c` is whole in `cells` (by cell): there and not
/// crushed.
fn whole(cells: &crate::fxhash::FxMap<[i16; 3], &VoxelRow>, c: &[i16; 3]) -> bool {
    cells.get(c).is_some_and(|r| r.tissue == Tissue::Bone && r.state != VoxelState::Crushed)
}

/// The broken ribs (segment and row) of a torso whose voxels are `cells`
/// (torso-local): each rib with any of its spawn bone crushed or gone.
pub fn ribs_of(cells: &[([i16; 3], VoxelRow)], cage: &Cage) -> Vec<(u8, Break)> {
    if cells.is_empty() {
        return Vec::new();
    }
    let at: crate::fxhash::FxMap<[i16; 3], &VoxelRow> = cells.iter().map(|(c, r)| (*c, r)).collect();
    cage.ribs
        .iter()
        .filter(|rib| rib.cells.iter().any(|c| !whole(&at, c)))
        .map(|rib| (rib.segment, Break { level: FULLY, y: rib.y }))
        .collect()
}

/// The skull of a head whose voxels are `cells` (head-local): cracked at
/// `crack_pm` of its spawn bone crushed or gone, crushed at `crush_pm`;
/// whole otherwise, or with no head. `y` the lowest row hurt.
pub fn skull_of(cells: &[([i16; 3], VoxelRow)], cage: &Cage, crack_pm: i64, crush_pm: i64) -> Break {
    let none = Break { level: 0, y: 0 };
    if cells.is_empty() || cage.skull.is_empty() {
        return none;
    }
    let at: crate::fxhash::FxMap<[i16; 3], &VoxelRow> = cells.iter().map(|(c, r)| (*c, r)).collect();
    let lost: Vec<&[i16; 3]> = cage.skull.iter().filter(|c| !whole(&at, c)).collect();
    let n = lost.len() as i64 * 1000;
    let all = cage.skull.len() as i64;
    let y = lost.iter().map(|c| c[1]).min().unwrap_or(0);
    if n >= crush_pm.max(1) * all {
        Break { level: FULLY, y }
    } else if n >= crack_pm.max(1) * all {
        Break { level: PARTLY, y }
    } else {
        none
    }
}

/// `break.skull_crack_pm` and `break.skull_crush_pm`, as `values` has
/// them (thousandths of a thousandth).
pub fn skull_pm(values: &[(impl AsRef<str>, i64)]) -> (i64, i64) {
    let v = |key: &str, or: i64| values.iter().find(|(k, _)| k.as_ref() == key).map_or(or, |(_, v)| *v / 1000);
    (v("break.skull_crack_pm", 40), v("break.skull_crush_pm", 300))
}

/// Write the rib and skull rows of `body` (as [`recompute_from_as`]).
fn recompute_cage(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    part: PartIx,
    cells: &[(VoxelKey, VoxelRow)],
    add: bool,
    build: &crate::build::Build,
) -> fold3::Result<()> {
    let cage = cage_for(build);
    let mine: Vec<([i16; 3], VoxelRow)> = cells
        .iter()
        .filter(|(k, _)| k.part == part)
        .map(|(k, r)| ([k.x, k.y, k.z], r.clone()))
        .collect();
    let now: Vec<(u8, Break)> = if part == TORSO {
        ribs_of(&mine, &cage)
    } else {
        let r = tx.read();
        let crack = tuning::value_in(&r, "break.skull_crack_pm")? / 1000;
        let crush = tuning::value_in(&r, "break.skull_crush_pm")? / 1000;
        let b = skull_of(&mine, &cage, crack, crush);
        if b.level > 0 { vec![(0, b)] } else { Vec::new() }
    };
    let had = cage_rows_in(tx, body, part)?;
    for (key, _) in &had {
        if !now.iter().any(|(s, _)| *s == key.2) {
            tx.breaks.remove(key)?;
        }
    }
    for (segment, b) in now {
        let old = had.iter().find(|(k, _)| k.2 == segment).map(|(_, b)| b);
        if old != Some(&b) && (add || old.is_some()) {
            tx.breaks.upsert((body, part, segment), b)?;
        }
    }
    Ok(())
}

/// `body`'s rows of `part` (the torso's ribs, or the head's skull), with
/// this transaction's writes.
fn cage_rows_in(tx: &ArenaWrite<'_>, body: BodyId, part: PartIx) -> fold3::Result<Vec<(BreakKey, Break)>> {
    let mut out = Vec::new();
    let segments = if part == TORSO { 0..2 * RIGHT_RIBS } else { 0..1 };
    for segment in segments {
        if let Some(b) = tx.breaks.get(&(body, part, segment))? {
            out.push(((body, part, segment), b));
        }
    }
    Ok(out)
}

/// How many of `body`'s ribs are broken, with this transaction's writes.
pub fn ribs_broken_in(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<usize> {
    Ok(cage_rows_in(tx, body, TORSO)?.iter().filter(|(_, b)| b.level >= FULLY).count())
}

/// How many of `body`'s ribs are broken, as `r` holds it.
pub fn ribs_broken(r: &crate::schema::ArenaRead<'_>, body: BodyId) -> fold3::Result<usize> {
    let mut n = 0;
    for row in r.breaks.range((body, TORSO, 0)..=(body, TORSO, u8::MAX)) {
        if row?.1.level >= FULLY {
            n += 1;
        }
    }
    Ok(n)
}

/// Write `body`'s `breaks` rows for `parts` from `cells`, the voxels the
/// body holds (any parts; others are ignored): a broken segment's row is
/// written when it changed, a whole segment's row removed. With `add`
/// false (a loose piece) a row is only updated or removed, never added.
pub fn recompute_from(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    parts: impl IntoIterator<Item = PartIx>,
    cells: &[(VoxelKey, VoxelRow)],
    partly_pm: i64,
    add: bool,
) -> fold3::Result<()> {
    // (against the shape the body was made in: stats and builds, slice 3)
    let build = crate::growth::formed(&tx.read(), body)?;
    recompute_from_as(tx, body, parts, cells, partly_pm, add, &build)
}

/// [`recompute_from`] against the spawn bones of a body of `build`'s
/// shape (slice 3: a re-form, in the transaction that changes the shape).
pub fn recompute_from_as(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    parts: impl IntoIterator<Item = PartIx>,
    cells: &[(VoxelKey, VoxelRow)],
    partly_pm: i64,
    add: bool,
    build: &crate::build::Build,
) -> fold3::Result<()> {
    let parts: BTreeSet<PartIx> = parts.into_iter().collect();
    let build = *build;
    for part in parts {
        if part == TORSO || part == HEAD {
            recompute_cage(tx, body, part, cells, add, &build)?;
            continue;
        }
        for &segment in segments(part) {
            let mine: Vec<([i16; 3], VoxelRow)> = cells
                .iter()
                .filter(|(k, _)| k.part == part && segment_of(part, k.y) == segment)
                .map(|(k, r)| ([k.x, k.y, k.z], r.clone()))
                .collect();
            let b = of(&mine, &spawn_rows_for(part, segment, &build), partly_pm);
            let key = (body, part, segment);
            let had = tx.breaks.get(&key)?;
            // (creatures, slice 4) a jam stays until the bone breaks through
            if had.as_ref().is_some_and(|h| h.level == JAMMED) && b.level < FULLY {
                continue;
            }
            if b.level > 0 {
                if had.as_ref() != Some(&b) && (add || had.is_some()) {
                    tx.breaks.upsert(key, b)?;
                }
            } else if had.is_some() {
                tx.breaks.remove(&key)?;
            }
        }
    }
    Ok(())
}

/// `break.partly`, as `values` (the effective knobs) has it.
pub fn partly_pm(values: &[(impl AsRef<str>, i64)]) -> i64 {
    values
        .iter()
        .find(|(k, _)| k.as_ref() == "break.partly")
        .map_or(500, |(_, v)| *v)
}

/// [`recompute_from`] over `body`'s voxels as committed when the
/// transaction began, with the stored `break.partly`.
pub fn recompute(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    parts: impl IntoIterator<Item = PartIx>,
) -> fold3::Result<()> {
    let r = tx.read();
    let cells: Vec<(VoxelKey, VoxelRow)> = crate::strike::body_cells(&r, body)?
        .into_iter()
        .map(|(k, row, _)| (k, row))
        .collect();
    let partly = tuning::value_in(&r, "break.partly")?;
    recompute_from(tx, body, parts, &cells, partly, true)
}

/// A `breaks` key: (body, part, segment).
pub type BreakKey = (BodyId, PartIx, u8);

/// Every (part, segment) that has breaks rows of `body`, as committed.
pub fn rows_of(
    r: &crate::schema::ArenaRead<'_>,
    body: BodyId,
) -> fold3::Result<Vec<(BreakKey, Break)>> {
    r.breaks
        .range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(t: Tissue, intact: bool) -> VoxelRow {
        VoxelRow {
            tissue: t,
            state: if intact {
                VoxelState::Intact
            } else {
                VoxelState::Crushed
            },
            mark: 0,
        }
    }

    /// A rod of bone 2 × 2 thick, rows 0 down to −9 (row 0 the nearest
    /// the body), each row 4 bone voxels at spawn; `crushed(cell)` says
    /// which voxels are crushed.
    type Cells = Vec<([i16; 3], VoxelRow)>;

    fn rod(crushed: impl Fn([i16; 3]) -> bool) -> (Cells, BTreeMap<i16, u32>) {
        let mut cells = Vec::new();
        let mut spawn = BTreeMap::new();
        for y in -9..=0i16 {
            spawn.insert(y, 4);
            for x in 0..2 {
                for z in 0..2 {
                    let c = [x, y, z];
                    cells.push((c, row(Tissue::Bone, !crushed(c))));
                }
            }
        }
        (cells, spawn)
    }

    #[test]
    fn packed_flood_matches_diagonal_flood_with_gaps_and_sideways_paths() {
        // Three x positions on each of four rows, with alternating z.
        // Check every subset against the unrestricted neighbour walk.
        for mask in 0..1u32 << 12 {
            let mut bone = Vec::new();
            for i in 0i16..12 {
                let y = -(i / 3);
                bone.push(([-3 + i % 3, y, y % 2], mask & (1 << i) != 0));
            }
            let rows = bone_masks(&bone, 0, -3).unwrap();
            let intact = bone.into_iter().filter_map(|(c, ok)| ok.then_some(c)).collect::<crate::fxhash::FxSet<_>>();
            let start = intact.iter().filter(|c| c[1] == 0).copied().collect();
            let expected = flood(&intact, start).iter().map(|c| c[1].abs() as usize).max();
            assert_eq!(farthest_row(&rows[..4]), expected, "subset {mask}");
        }
    }

    #[test]
    fn packed_flood_respects_row_boundaries_and_falls_back_on_wide_bones() {
        assert_eq!(farthest_row(&[1 << 7, 1 << 8]), Some(0));
        assert_eq!(farthest_row(&[1 << 8, 1 << 7]), Some(0));
        assert_eq!(farthest_row(&[1 << 63; 64]), Some(63));
        assert_eq!(farthest_row(&[1, 0, 1]), Some(0));
        let mut bone = vec![([0, 0, 0], true), ([8, 1, 0], true)];
        assert!(bone_masks(&bone, 0, 1).is_none());
        bone[1].0 = [0, 64, 0];
        assert!(bone_masks(&bone, 0, 64).is_none());
        bone[1].0 = [0, -1, 0];
        bone.push(([0, 2, 0], true));
        assert!(bone_masks(&bone, 0, 2).is_none());
    }

    #[test]
    fn a_whole_rod_is_whole() {
        let (cells, spawn) = rod(|_| false);
        assert_eq!(of(&cells, &spawn, 500).level, 0);
    }

    #[test]
    fn a_rod_crushed_across_one_row_is_fully_broken_there() {
        let (cells, spawn) = rod(|c| c[1] == -4);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: FULLY,
                y: -4
            }
        );
    }

    /// Ruling: at most half a row intact is a crack.
    #[test]
    fn at_most_half_a_row_is_partly_broken() {
        let (cells, spawn) = rod(|c| c[1] == -4 && c[0] == 0);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -4
            }
        );
        let (cells, spawn) = rod(|c| c == [0, -4, 0]);
        assert_eq!(of(&cells, &spawn, 500).level, 0, "three quarters is whole");
        assert_eq!(
            of(&cells, &spawn, 750),
            Break {
                level: PARTLY,
                y: -4
            }
        );
        let (cells, spawn) = rod(|c| c[1] == -4 && c != [1, -4, 1]);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -4
            }
        );
    }

    /// Half of a two-voxel row is a crack; a one-voxel row can only be
    /// whole or fully broken.
    #[test]
    fn half_of_a_two_voxel_row_is_a_crack() {
        let cells: Cells = (-4..=0)
            .flat_map(|y| (0..2).map(move |x| ([x, y, 0], row(Tissue::Bone, !(y == -2 && x == 0)))))
            .collect();
        let spawn: BTreeMap<i16, u32> = (-4..=0).map(|y| (y, 2)).collect();
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -2
            }
        );
    }

    /// A hole through the middle that leaves bone round it, joined end to
    /// end, is not a full break (three of four crushed: a crack); the last
    /// one crushed too cuts the bone through.
    #[test]
    fn a_hole_with_bone_around_it_is_not_fully_broken() {
        let (cells, spawn) = rod(|c| c[1] == -4 && c != [1, -4, 1]);
        assert_eq!(of(&cells, &spawn, 500).level, PARTLY);
        let (cells, spawn) = rod(|c| c[1] == -4);
        assert_eq!(of(&cells, &spawn, 500).level, FULLY);
    }

    /// Ruling: crushing staggered so no path of intact bone runs end to
    /// end breaks the bone though no row is emptied: fully, at the first
    /// row the path does not reach. In a rod 3 wide (x 0..=2), row −4
    /// keeps only x = 0 and row −5 only x = 2: not even a corner joins
    /// them.
    #[test]
    fn staggered_crushing_is_a_full_break() {
        let mut cells = Vec::new();
        let mut spawn = BTreeMap::new();
        for y in -9..=0i16 {
            spawn.insert(y, 6);
            for x in 0..3 {
                for z in 0..2 {
                    let c = [x, y, z];
                    let crushed = (y == -4 && x != 0) || (y == -5 && x != 2);
                    cells.push((c, row(Tissue::Bone, !crushed)));
                }
            }
        }
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: FULLY,
                y: -5
            }
        );
    }

    /// Ruling Q28: bone joined only at an edge or a corner is still
    /// joined. The 2 × 2 rod with row −4 keeping only x = 0 and row −5
    /// only x = 1 is held together diagonally: not fully broken, only
    /// cracked (each of those rows keeps half), at the nearer row.
    #[test]
    fn staggered_crushing_joined_diagonally_is_only_a_crack() {
        let (cells, spawn) = rod(|c| (c[1] == -4 && c[0] == 1) || (c[1] == -5 && c[0] == 0));
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -4
            }
        );
    }

    /// The weakest row wins; between equals, the one nearest the body.
    #[test]
    fn the_break_row_is_the_weakest() {
        let (cells, spawn) = rod(|c| (c[1] == -7 && c[0] == 0) || (c[1] == -2 && c[0] == 0));
        assert_eq!(of(&cells, &spawn, 600).y, -2, "a tie: nearer the body");
        let (cells, spawn) = rod(|c| (c[1] == -7 && c != [1, -7, 1]) || (c[1] == -2 && c[0] == 0));
        assert_eq!(of(&cells, &spawn, 600).y, -7);
    }

    /// Where the limb was cut off it simply ends: no bone beyond the cut is
    /// not a break, and the last row of the stump, thinned by the cut, is
    /// not counted for a crack either (here it keeps one of four, no skin
    /// voxel counted, only bone). A whole rod keeping a little bone in its
    /// last row is still cracked there, because it is not a stump.
    #[test]
    fn a_stump_is_not_broken() {
        let (cells, spawn) = rod(|c| c[1] == -4 && c != [0, -4, 0]);
        let stump: Cells = cells.into_iter().filter(|(c, _)| c[1] >= -4).collect();
        assert_eq!(of(&stump, &spawn, 500).level, 0);
        assert_eq!(of(&[], &spawn, 500), Break { level: 0, y: 0 });
        let (cells, spawn) = rod(|c| c[1] == -9 && c != [0, -9, 0]);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -9
            }
        );
    }

    /// The nearest row with bone, all crushed: broken there.
    #[test]
    fn a_crushed_first_row_is_a_full_break() {
        let (cells, spawn) = rod(|c| c[1] == 0);
        assert_eq!(of(&cells, &spawn, 500), Break { level: FULLY, y: 0 });
    }

    /// Bone crushed from the middle to the far end: broken at the first
    /// crushed row.
    #[test]
    fn crushed_to_the_end_is_broken_where_it_starts() {
        let (cells, spawn) = rod(|c| c[1] <= -5);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: FULLY,
                y: -5
            }
        );
    }

    /// A thick row (eight bone voxels, as at the hip): a hole of three is
    /// whole, of four a crack (at most half intact), and the bone still
    /// joins round either.
    #[test]
    fn a_hole_in_a_thick_row() {
        let thick = |holes: usize| -> (Cells, BTreeMap<i16, u32>) {
            let mut cells = Vec::new();
            let mut spawn = BTreeMap::new();
            for y in -4..=0i16 {
                spawn.insert(y, 8);
                for (k, (x, z)) in [
                    (0, 0),
                    (1, 0),
                    (2, 0),
                    (3, 0),
                    (0, 1),
                    (1, 1),
                    (2, 1),
                    (3, 1),
                ]
                .into_iter()
                .enumerate()
                {
                    cells.push(([x, y, z], row(Tissue::Bone, !(y == -2 && k < holes))));
                }
            }
            (cells, spawn)
        };
        let (cells, spawn) = thick(3);
        assert_eq!(of(&cells, &spawn, 500).level, 0);
        let (cells, spawn) = thick(4);
        assert_eq!(
            of(&cells, &spawn, 500),
            Break {
                level: PARTLY,
                y: -2
            }
        );
    }

    #[test]
    fn segments_of_parts() {
        assert_eq!(segments(LOWER_LEFT_ARM), &[0]);
        assert_eq!(segments(LEFT_LEG), &[0, 1]);
        assert!(segments(crate::anatomy::TORSO).is_empty());
        assert!(segments(crate::anatomy::LEFT_FOOT).is_empty());
        // the leg's rows split at the knee, and both halves had bone
        let thigh = spawn_rows(LEFT_LEG, 0);
        let shin = spawn_rows(LEFT_LEG, 1);
        assert!(!thigh.is_empty() && !shin.is_empty());
        assert!(thigh.keys().min() > shin.keys().max());
        assert!(!spawn_rows(LOWER_LEFT_ARM, 0).is_empty());
    }

    /// Creatures, slice 4 (design 8.5): crushed frame near a joint jams
    /// the segment that joint turns, each once; crushed frame far from
    /// every joint jams nothing; a jam sits above a whole break's level.
    #[test]
    fn crushed_frame_at_a_joint_jams_that_segment() {
        assert!(JAMMED > FULLY && FULLY > PARTLY);
        let v = voxels::VOXEL_MM;
        let at = |part: PartIx, mm: [i32; 3]| -> (PartIx, [i16; 3]) {
            let o = voxels::cell_of(crate::anatomy::body_pivot(part));
            let c = [
                mm[0].div_euclid(v) - o[0],
                (mm[1] - voxels::GRID_Y0).div_euclid(v) - o[1],
                mm[2].div_euclid(v) - o[2],
            ];
            (part, c.map(|x| x as i16))
        };
        for (part, segment, mm) in joints() {
            let hit = jams(&[at(part, mm)], 50);
            assert!(hit.contains(&(part, segment)), "{part} {segment}: {hit:?}");
            assert!(hit.len() <= 2, "{part} {segment}: {hit:?}");
            assert!(jams(&[at(part, mm)], 0).is_empty() || jams(&[at(part, mm)], 0) == vec![(part, segment)]);
        }
        let (k_part, k_seg, knee) = joints()[8];
        assert_eq!((k_part, k_seg), (LEFT_LEG, 1));
        let twice = jams(&[at(LEFT_LEG, knee), at(LEFT_LEG, knee)], 50);
        assert_eq!(twice, vec![(LEFT_LEG, 1)], "once");
        // the crown of the head is far from every joint
        let crown = at(crate::anatomy::HEAD, [0, 1700, 0]);
        assert!(jams(&[crown], 50).is_empty());
        assert!(jams(&[], 50).is_empty());
    }

    /// Fix-ups, call 5: the default body has six ribs a side, numbered top
    /// down (the right from `RIGHT_RIBS`), each a row of seven to ten bone
    /// cells off the midline; and a skull of 107 cells round the brain.
    #[test]
    fn the_cage_has_six_ribs_a_side_and_a_skull() {
        let cage = cage_for(&crate::build::DEFAULT);
        let left: Vec<u8> = cage.ribs.iter().filter(|r| r.segment < RIGHT_RIBS).map(|r| r.segment).collect();
        let right: Vec<u8> = cage.ribs.iter().filter(|r| r.segment >= RIGHT_RIBS).map(|r| r.segment).collect();
        assert_eq!(left, (0..6).collect::<Vec<u8>>());
        assert_eq!(right, (RIGHT_RIBS..RIGHT_RIBS + 6).collect::<Vec<u8>>());
        for r in &cage.ribs {
            assert!((7..=10).contains(&r.cells.len()), "{r:?}");
            assert!(r.cells.iter().all(|c| c[1] == r.y));
        }
        assert!(cage.ribs.windows(2).filter(|w| w[0].segment + 1 == w[1].segment).all(|w| w[0].y > w[1].y), "top down");
        assert_eq!(cage.skull.len(), 107);
        assert!(!stops_part(crate::anatomy::TORSO) && !stops_part(crate::anatomy::HEAD));
        assert!(stops_part(LOWER_LEFT_ARM) && stops_part(LEFT_LEG));
    }

    /// A rib with one bone cell crushed or gone is broken (it is one voxel
    /// thick); the skull cracks at `crack` of it crushed or gone, and is
    /// crushed at `crush`; a body with no torso or head breaks nothing.
    #[test]
    fn a_rib_breaks_at_one_crushed_cell_and_the_skull_by_its_share() {
        let cage = cage_for(&crate::build::DEFAULT);
        let bone = |state| VoxelRow { tissue: Tissue::Bone, state, mark: 0 };
        let torso: Vec<([i16; 3], VoxelRow)> = cage.ribs.iter().flat_map(|r| r.cells.iter().map(|c| (*c, bone(VoxelState::Intact)))).collect();
        assert!(ribs_of(&torso, &cage).is_empty());
        assert!(ribs_of(&[], &cage).is_empty());
        let rib = &cage.ribs[2];
        let one = rib.cells[0];
        let crushed: Vec<_> = torso.iter().map(|(c, r)| (*c, if *c == one { bone(VoxelState::Crushed) } else { r.clone() })).collect();
        assert_eq!(ribs_of(&crushed, &cage), vec![(rib.segment, Break { level: FULLY, y: rib.y })]);
        let gone: Vec<_> = torso.iter().filter(|(c, _)| *c != one).cloned().collect();
        assert_eq!(ribs_of(&gone, &cage), vec![(rib.segment, Break { level: FULLY, y: rib.y })]);
        // charred bone is not broken
        let charred: Vec<_> = torso.iter().map(|(c, r)| (*c, if *c == one { bone(VoxelState::Charred) } else { r.clone() })).collect();
        assert!(ribs_of(&charred, &cage).is_empty());

        let n = cage.skull.len();
        let head = |lost: usize| -> Vec<([i16; 3], VoxelRow)> {
            cage.skull.iter().enumerate().map(|(i, c)| (*c, bone(if i < lost { VoxelState::Crushed } else { VoxelState::Intact }))).collect()
        };
        let (crack, crush) = (40, 300);
        let at = |pm: i64| (pm as usize * n).div_ceil(1000);
        assert_eq!(skull_of(&head(at(crack) - 1), &cage, crack, crush).level, 0);
        assert_eq!(skull_of(&head(at(crack)), &cage, crack, crush).level, PARTLY);
        assert_eq!(skull_of(&head(at(crush) - 1), &cage, crack, crush).level, PARTLY);
        assert_eq!(skull_of(&head(at(crush)), &cage, crack, crush).level, FULLY);
        assert_eq!(skull_of(&[], &cage, crack, crush).level, 0);
    }
}

