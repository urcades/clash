//! What a strike does to a body: the nerve signal that still reaches each
//! part from the brain.

use std::collections::HashMap;

use crate::anatomy::{PARTS, body_pivot};
use crate::schema::{
    ArenaRead, ArenaWrite, BodyId, PartIx, Tissue, VoxelKey, VoxelRow, VoxelState,
};
use crate::voxels::cell_of;

/// Every voxel of `body` with its body grid cell at rest, in `VoxelKey`
/// order.
pub fn body_cells(
    r: &ArenaRead<'_>,
    body: BodyId,
) -> fold3::Result<Vec<(VoxelKey, VoxelRow, [i32; 3])>> {
    let origins: [[i32; 3]; 16] = std::array::from_fn(|ix| cell_of(body_pivot(ix as PartIx)));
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
    r.voxels
        .range(lo..=hi)
        .map(|row| {
            let (key, row) = row?;
            let o = origins[key.part as usize];
            let cell = [
                o[0] + i32::from(key.x),
                o[1] + i32::from(key.y),
                o[2] + i32::from(key.z),
            ];
            Ok((key, row, cell))
        })
        .collect()
}

/// Which parts still have signal, in `PARTS` order.
///
/// The signal floods from every intact Brain voxel through face-adjacent
/// intact Nerve and Brain voxels, across part boundaries. A part that holds
/// nerve (`Part::nerve`) has signal when one of its Nerve voxels was
/// reached; a part without nerve takes its rig parent's signal.
pub fn signal_of(cells: &[(VoxelKey, VoxelRow, [i32; 3])]) -> [bool; 16] {
    let conducts = |v: &VoxelRow| {
        v.state == VoxelState::Intact && matches!(v.tissue, Tissue::Nerve | Tissue::Brain)
    };
    // conducting cell -> index into `cells`
    let at: HashMap<[i32; 3], usize> = cells
        .iter()
        .enumerate()
        .filter(|(_, (_, v, _))| conducts(v))
        .map(|(i, (_, _, c))| (*c, i))
        .collect();
    let mut reached = vec![false; cells.len()];
    let mut queue: Vec<usize> = Vec::new();
    for (i, (_, v, _)) in cells.iter().enumerate() {
        if v.tissue == Tissue::Brain && v.state == VoxelState::Intact {
            reached[i] = true;
            queue.push(i);
        }
    }
    while let Some(i) = queue.pop() {
        let c = cells[i].2;
        for d in [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
        ] {
            let n = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
            if let Some(&j) = at.get(&n) {
                if !reached[j] {
                    reached[j] = true;
                    queue.push(j);
                }
            }
        }
    }

    let mut own = [false; 16];
    for (i, (k, v, _)) in cells.iter().enumerate() {
        if reached[i] && v.tissue == Tissue::Nerve {
            if let Some(s) = own.get_mut(k.part as usize) {
                *s = true;
            }
        }
    }
    std::array::from_fn(|ix| {
        let mut p = ix;
        while !PARTS[p].nerve {
            p = PARTS[p].rig_parent.expect("the rig root holds nerve") as usize;
        }
        own[p]
    })
}

/// Store a body's signal, one row per part.
pub fn write_signal(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    signal: [bool; 16],
) -> fold3::Result<()> {
    for (ix, s) in signal.into_iter().enumerate() {
        tx.signal.upsert((body, ix as PartIx), s)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{
        HEAD, HIPS, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, NECK, RIGHT_LEG,
        TORSO, UPPER_LEFT_ARM,
    };
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::{self, PartIx, Tissue, VoxelState};

    type Cells = Vec<(VoxelKey, VoxelRow, [i32; 3])>;

    fn fresh() -> Cells {
        let db = schema::memory();
        bodies::spawn(&db, PLAYER, "player").unwrap();
        db.read(|r| body_cells(r, PLAYER)).unwrap()
    }

    /// The body rows (cell y) holding `part`'s Nerve voxels, low to high.
    fn nerve_rows(cells: &Cells, part: PartIx) -> Vec<i32> {
        let mut rows: Vec<i32> = cells
            .iter()
            .filter(|(k, v, _)| k.part == part && v.tissue == Tissue::Nerve)
            .map(|(_, _, c)| c[1])
            .collect();
        rows.sort();
        rows.dedup();
        rows
    }

    /// Remove every Nerve voxel of `part` in body row `y`.
    fn cut(cells: &mut Cells, part: PartIx, y: i32) -> usize {
        let before = cells.len();
        cells.retain(|(k, v, c)| !(k.part == part && v.tissue == Tissue::Nerve && c[1] == y));
        before - cells.len()
    }

    fn middle(rows: &[i32]) -> i32 {
        assert!(rows.len() >= 3, "too few nerve rows: {rows:?}");
        rows[rows.len() / 2]
    }

    #[test]
    fn body_cells_are_the_rest_pose_grid() {
        let cells = fresh();
        let mut want: Vec<(PartIx, [i32; 3], Tissue)> = crate::voxels::placed();
        want.sort_by_key(|(p, c, _)| (*p, *c));
        let mut have: Vec<(PartIx, [i32; 3], Tissue)> = cells
            .iter()
            .map(|(k, v, c)| (k.part, *c, v.tissue))
            .collect();
        have.sort_by_key(|(p, c, _)| (*p, *c));
        assert_eq!(have, want);
        assert!(cells.windows(2).all(|w| w[0].0 < w[1].0), "VoxelKey order");
    }

    #[test]
    fn fresh_body_has_signal_everywhere() {
        assert_eq!(signal_of(&fresh()), [true; 16]);
    }

    /// Rule: the forearm keeps signal while one of its own nerve voxels is
    /// reached. Cutting a middle row leaves the rows above it joined to the
    /// upper arm, so the forearm stays true; the hand's nerve is below the
    /// cut, so it is false, and the fingers (no nerve) follow the hand.
    #[test]
    fn cutting_the_arm_nerve_kills_signal_below() {
        let mut cells = fresh();
        let rows = nerve_rows(&cells, LOWER_LEFT_ARM);
        let y = middle(&rows);
        assert!(cut(&mut cells, LOWER_LEFT_ARM, y) > 0);
        assert!(rows.iter().any(|&r| r > y), "nerve above the cut remains");
        let s = signal_of(&cells);
        assert!(
            s[LOWER_LEFT_ARM as usize],
            "nerve above the cut still reached"
        );
        assert!(!s[LEFT_HAND as usize]);
        assert!(!s[LEFT_FINGERS as usize]);
        assert!(s[UPPER_LEFT_ARM as usize]);
        for part in [8, 9, 10, 11, 14, 15, HEAD, NECK, TORSO, HIPS, 12, 13] {
            assert!(s[part as usize], "part {part}");
        }
    }

    /// Rule: cutting a middle row of the neck's cord leaves the neck's upper
    /// nerve joined to the brain (neck true, head true); nothing below it
    /// can be reached.
    #[test]
    fn cutting_the_cord_in_the_neck_kills_everything_below() {
        let mut cells = fresh();
        let y = middle(&nerve_rows(&cells, NECK));
        assert!(cut(&mut cells, NECK, y) > 0);
        let s = signal_of(&cells);
        assert!(s[HEAD as usize]);
        assert!(s[NECK as usize], "the neck's nerve above the cut");
        for part in 2..16 {
            assert!(!s[part], "part {part}");
        }
    }

    /// Rule: crushed nerve does not conduct. Crushing the left leg's
    /// highest nerve row leaves no leg nerve reached, so the leg is false
    /// and the foot (no nerve) follows it. Crushing a lower row leaves the
    /// leg's upper nerve reached: the leg is true and the foot follows it.
    #[test]
    fn crushed_nerve_does_not_conduct() {
        let crush = |y: i32| {
            let mut cells = fresh();
            let mut n = 0;
            for (k, v, c) in &mut cells {
                if k.part == LEFT_LEG && v.tissue == Tissue::Nerve && c[1] == y {
                    v.state = VoxelState::Crushed;
                    n += 1;
                }
            }
            assert!(n > 0);
            signal_of(&cells)
        };
        let rows = nerve_rows(&fresh(), LEFT_LEG);
        let s = crush(*rows.last().unwrap());
        assert!(!s[LEFT_LEG as usize]);
        assert!(!s[LEFT_FOOT as usize]);
        assert!(s[RIGHT_LEG as usize]);
        assert!(s[HIPS as usize]);

        let s = crush(middle(&rows));
        assert!(s[LEFT_LEG as usize], "the leg's nerve above the crush");
        assert!(s[LEFT_FOOT as usize], "the foot follows the leg");
        assert!(s[RIGHT_LEG as usize]);
    }

    #[test]
    fn destroying_the_brain_kills_all_signal() {
        let mut cells = fresh();
        cells.retain(|(_, v, _)| v.tissue != Tissue::Brain);
        assert_eq!(signal_of(&cells), [false; 16]);
    }

    #[test]
    fn crushed_brain_sends_nothing() {
        let mut cells = fresh();
        for (_, v, _) in &mut cells {
            if v.tissue == Tissue::Brain {
                v.state = VoxelState::Crushed;
            }
        }
        assert_eq!(signal_of(&cells), [false; 16]);
    }

    fn signal_rows(db: &fold3::schema::Db<schema::Arena>, body: BodyId) -> Vec<bool> {
        db.read(|r| {
            r.signal
                .range((body, 0)..=(body, PartIx::MAX))
                .map(|row| row.map(|(_, s)| s))
                .collect::<fold3::Result<Vec<_>>>()
        })
        .unwrap()
    }

    #[test]
    fn spawn_writes_signal_rows() {
        let db = schema::memory();
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);
        assert!(signal_rows(&db, CLONE).is_empty());

        // a respawn restores lost signal
        db.write(|tx| write_signal(tx, PLAYER, [false; 16]))
            .unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![false; 16]);
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);

        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);
        assert_eq!(signal_rows(&db, CLONE), vec![true; 16]);
    }
}
