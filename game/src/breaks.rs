//! Broken bones, per limb segment. A segment is a stretch of limb that
//! breaks as one: each upper arm, forearm and hand is one (segment 0); each
//! leg part is two, the thigh (segment 0, rows at or above the knee) and
//! the shin (segment 1, rows below it). Feet, fingers, head, neck, torso
//! and hips have none: ribs and skull do not hang.
//!
//! A segment's state is derived from its voxels on one body, row by row
//! (a row is one part-local y level), against how much bone each row had
//! at spawn (from the anatomy's fill, not a stored table). Only broken
//! segments have a `breaks` row. Loose pieces never get new rows: a row
//! moves with a part that goes whole to a piece, and is otherwise dropped
//! (`strike::apply`).

use std::collections::{BTreeMap, BTreeSet, HashSet, VecDeque};
use std::sync::OnceLock;

use crate::anatomy::{
    LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, RIGHT_HAND, RIGHT_LEG, UPPER_LEFT_ARM,
    UPPER_RIGHT_ARM,
};
use crate::schema::{ArenaWrite, BodyId, Break, PartIx, Tissue, VoxelKey, VoxelRow, VoxelState};
use crate::{rig, tuning, voxels};

/// Partly broken.
pub const PARTLY: u8 = 1;
/// Fully broken: the part stops working (`schema`'s `part_works`).
pub const FULLY: u8 = 2;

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
/// counts (`spawn`). Only rows that had bone at spawn and still have a
/// voxel on this body count (where the limb was cut off, it just ends).
///
/// - Fully broken (2): some counted row has no Intact bone left, and no
///   face-connected path of Intact bone joins the counted rows at the two
///   ends of the segment.
/// - Partly broken (1): not fully, and some counted row keeps less than
///   `partly_pm / 1000` of its spawn bone Intact.
/// - `y`: the counted row keeping the least of its spawn bone (ties: the
///   one nearest the body, the smallest |y|); 0 with no counted row.
pub fn of(cells: &[([i16; 3], VoxelRow)], spawn: &BTreeMap<i16, u32>, partly_pm: i64) -> Break {
    let present: BTreeSet<i16> = cells.iter().map(|(c, _)| c[1]).collect();
    let rows: Vec<(i16, u32)> = spawn
        .iter()
        .filter(|&(y, &n)| n > 0 && present.contains(y))
        .map(|(&y, &n)| (y, n))
        .collect();
    let (Some(&(lo, _)), Some(&(hi, _))) = (rows.first(), rows.last()) else {
        return Break { level: 0, y: 0 };
    };
    let bone: HashSet<[i16; 3]> = cells
        .iter()
        .filter(|(_, r)| r.tissue == Tissue::Bone && r.state == VoxelState::Intact)
        .map(|(c, _)| *c)
        .collect();
    let intact = |y: i16| bone.iter().filter(|c| c[1] == y).count() as i64;
    // the weakest row: least intact / spawn, then nearest the body
    let (y, _, _) = rows
        .iter()
        .map(|&(y, n)| (y, intact(y), i64::from(n)))
        .min_by(|a, b| {
            (a.1 * b.2)
                .cmp(&(b.1 * a.2))
                .then(a.0.abs().cmp(&b.0.abs()))
        })
        .expect("rows is not empty");
    let emptied = rows.iter().any(|&(y, _)| intact(y) == 0);
    let fully = emptied && !joined(&bone, lo, hi);
    let level = if fully {
        FULLY
    } else if rows
        .iter()
        .any(|&(y, n)| intact(y) * 1000 < partly_pm * i64::from(n))
    {
        PARTLY
    } else {
        0
    };
    Break { level, y }
}

/// Whether a face-connected path of `bone` cells joins row `lo` to row `hi`.
fn joined(bone: &HashSet<[i16; 3]>, lo: i16, hi: i16) -> bool {
    let mut seen: HashSet<[i16; 3]> = bone.iter().filter(|c| c[1] == lo).copied().collect();
    let mut queue: VecDeque<[i16; 3]> = seen.iter().copied().collect();
    while let Some(c) = queue.pop_front() {
        if c[1] == hi {
            return true;
        }
        for d in [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
        ] {
            let n = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
            if bone.contains(&n) && seen.insert(n) {
                queue.push_back(n);
            }
        }
    }
    false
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
    let parts: BTreeSet<PartIx> = parts.into_iter().collect();
    for part in parts {
        for &segment in segments(part) {
            let mine: Vec<([i16; 3], VoxelRow)> = cells
                .iter()
                .filter(|(k, _)| k.part == part && segment_of(part, k.y) == segment)
                .map(|(k, r)| ([k.x, k.y, k.z], r.clone()))
                .collect();
            let b = of(&mine, &spawn_rows(part, segment), partly_pm);
            let key = (body, part, segment);
            let had = tx.breaks.get(&key)?;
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
pub fn partly_pm(values: &[(String, i64)]) -> i64 {
    values
        .iter()
        .find(|(k, _)| k == "break.partly")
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
    let partly = partly_pm(&tuning::effective_in(&r)?);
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

    #[test]
    fn half_a_row_is_partly_broken_and_three_quarters_is_whole_at_half() {
        let (cells, spawn) = rod(|c| c[1] == -4 && c[0] == 0);
        assert_eq!(of(&cells, &spawn, 500), Break { level: 0, y: -4 });
        assert_eq!(
            of(&cells, &spawn, 600),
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

    /// A hole drilled through the middle (three of a row's four bone
    /// voxels crushed, one left at the side) leaves the rod joined end to
    /// end around it: partly broken, not fully. Crushing the last one too
    /// cuts the path, and that is fully broken.
    #[test]
    fn a_hole_with_bone_around_it_is_not_fully_broken() {
        let drilled = |c: [i16; 3]| c[1] == -4 && c != [1, -4, 1];
        let (cells, spawn) = rod(drilled);
        let bone: HashSet<[i16; 3]> = cells
            .iter()
            .filter(|(_, r)| r.state == VoxelState::Intact)
            .map(|(c, _)| *c)
            .collect();
        assert!(joined(&bone, -9, 0));
        assert_eq!(of(&cells, &spawn, 500).level, PARTLY);
        let (cells, spawn) = rod(|c| c[1] == -4);
        assert_eq!(of(&cells, &spawn, 500).level, FULLY);
    }

    /// The weakest row wins; between equals, the one nearest the body.
    #[test]
    fn the_break_row_is_the_weakest() {
        let (cells, spawn) = rod(|c| (c[1] == -7 && c[0] == 0) || (c[1] == -2 && c[0] == 0));
        assert_eq!(of(&cells, &spawn, 600).y, -2, "a tie: nearer the body");
        let (cells, spawn) = rod(|c| (c[1] == -7) || (c[1] == -2 && c[0] == 0));
        assert_eq!(of(&cells, &spawn, 600).y, -7);
    }

    /// Where the limb was cut off it simply ends: rows with no voxel left
    /// do not count, so a stump is whole.
    #[test]
    fn a_stump_is_not_broken() {
        let (cells, spawn) = rod(|_| false);
        let stump: Vec<_> = cells.into_iter().filter(|(c, _)| c[1] >= -4).collect();
        assert_eq!(of(&stump, &spawn, 500).level, 0);
        assert_eq!(of(&[], &spawn, 500), Break { level: 0, y: 0 });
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
}
