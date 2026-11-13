//! What a cut has freed: which voxels of a body are still attached to it.
//!
//! Pure: it reads a list of cells and returns index groups. It knows nothing
//! of the database or of strikes.

use crate::schema::{PartIx, Tissue, VoxelKey, VoxelRow, VoxelState};

/// One voxel as the walk sees it: its identity, its contents, and its cell
/// in the body grid at rest (shared by every part of a body).
#[derive(Clone, Debug)]
pub struct Cell {
    pub key: VoxelKey,
    pub row: VoxelRow,
    pub at: [i32; 3],
}

/// Which group stays with the body.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Anchor {
    /// The largest group containing a voxel of this part (the torso for a
    /// body); the largest of all when the part holds none.
    Part(PartIx),
    /// The largest group (a loose piece).
    Largest,
}

/// The walk's answer, as indices into the input. Every input index appears
/// in exactly one place. Each list is ascending and the free groups are
/// ordered by their smallest index.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Split {
    pub kept: Vec<usize>,
    pub free: Vec<Vec<usize>>,
    pub crumbs: Vec<usize>,
    /// Reserved for ties that stretch without breaking; always empty today.
    pub torn: Vec<usize>,
}

const NONE: u32 = u32::MAX;

/// Find what is still attached.
///
/// Structural voxels are every tissue but Skin and Fat, Intact. One
/// conducts when at least `bridge_min` of its 26 neighbours are structural.
/// Groups are face-connected sets of conducting voxels. The anchor picks the
/// kept group; every other voxel joins the group it reaches first by face
/// steps (breadth-first from all groups at once) and the unreached are
/// crumbs, as is any free group of fewer than `crumb_max` voxels.
pub fn split(cells: &[Cell], anchor: Anchor, bridge_min: u32, crumb_max: u32) -> Split {
    let n = cells.len();
    let mut out = Split::default();
    if n == 0 {
        return out;
    }

    // A dense grid over the bounding box, holding the index at each cell.
    // (Two cells at one place cannot both be found by a face step; the later
    // one is left out of the grid and ends as a crumb.)
    let mut lo = [i32::MAX; 3];
    let mut hi = [i32::MIN; 3];
    for c in cells {
        for a in 0..3 {
            lo[a] = lo[a].min(c.at[a]);
            hi[a] = hi[a].max(c.at[a]);
        }
    }
    let dim = [
        (hi[0] - lo[0] + 3) as usize,
        (hi[1] - lo[1] + 3) as usize,
        (hi[2] - lo[2] + 3) as usize,
    ];
    let at = |c: &Cell| -> usize {
        (c.at[0] - lo[0] + 1) as usize
            + dim[0] * ((c.at[1] - lo[1] + 1) as usize + dim[1] * (c.at[2] - lo[2] + 1) as usize)
    };
    let mut grid = vec![NONE; dim[0] * dim[1] * dim[2]];
    let slot: Vec<usize> = cells.iter().map(&at).collect();
    for (i, &s) in slot.iter().enumerate() {
        if grid[s] == NONE {
            grid[s] = i as u32;
        }
    }
    let owns = |i: usize| grid[slot[i]] == i as u32;
    // Offsets of the 6 face and the 26 all neighbours in the grid.
    let (sx, sy, sz) = (1isize, dim[0] as isize, (dim[0] * dim[1]) as isize);
    let faces = [sx, -sx, sy, -sy, sz, -sz];
    let mut around = Vec::with_capacity(26);
    for dz in -1..=1isize {
        for dy in -1..=1isize {
            for dx in -1..=1isize {
                if (dx, dy, dz) != (0, 0, 0) {
                    around.push(dx * sx + dy * sy + dz * sz);
                }
            }
        }
    }

    let structural: Vec<bool> = (0..n)
        .map(|i| {
            let r = &cells[i].row;
            owns(i)
                && r.state == VoxelState::Intact
                && !matches!(r.tissue, Tissue::Skin | Tissue::Fat)
        })
        .collect();
    let is_structural = |s: isize| {
        let g = grid[s as usize];
        g != NONE && structural[g as usize]
    };
    let conducts: Vec<bool> = (0..n)
        .map(|i| {
            structural[i] && {
                let s = slot[i] as isize;
                around.iter().filter(|&&d| is_structural(s + d)).count() as u32 >= bridge_min
            }
        })
        .collect();

    // Label each conducting group, numbering by smallest member index.
    let mut label = vec![NONE; n];
    let mut sizes: Vec<usize> = Vec::new();
    let mut queue: Vec<u32> = Vec::new();
    for i in 0..n {
        if !conducts[i] || label[i] != NONE {
            continue;
        }
        let id = sizes.len() as u32;
        label[i] = id;
        queue.clear();
        queue.push(i as u32);
        let mut size = 0;
        while let Some(v) = queue.pop() {
            size += 1;
            let s = slot[v as usize] as isize;
            for d in faces {
                let g = grid[(s + d) as usize];
                if g != NONE && conducts[g as usize] && label[g as usize] == NONE {
                    label[g as usize] = id;
                    queue.push(g);
                }
            }
        }
        sizes.push(size);
    }
    if sizes.is_empty() {
        out.crumbs = (0..n).collect();
        return out;
    }

    // The kept group: largest (the first of equals) among those holding the
    // anchor part, else largest overall.
    let largest = |only: &dyn Fn(u32) -> bool| {
        (0..sizes.len() as u32)
            .filter(|&g| only(g))
            .fold(None::<u32>, |best, g| match best {
                Some(b) if sizes[b as usize] >= sizes[g as usize] => Some(b),
                _ => Some(g),
            })
    };
    let kept_id = match anchor {
        Anchor::Largest => largest(&|_| true),
        Anchor::Part(p) => {
            let mut holds = vec![false; sizes.len()];
            for i in 0..n {
                if label[i] != NONE && cells[i].key.part == p {
                    holds[label[i] as usize] = true;
                }
            }
            largest(&|g| holds[g as usize]).or_else(|| largest(&|_| true))
        }
    }
    .expect("there is at least one group");

    // Everything else joins the group it reaches first, level by level from
    // all groups at once; ties go to the earlier voxel in the queue.
    let mut frontier: Vec<u32> = (0..n as u32)
        .filter(|&i| label[i as usize] != NONE)
        .collect();
    let mut next: Vec<u32> = Vec::new();
    while !frontier.is_empty() {
        next.clear();
        for &v in &frontier {
            let s = slot[v as usize] as isize;
            for d in faces {
                let g = grid[(s + d) as usize];
                if g != NONE && label[g as usize] == NONE {
                    label[g as usize] = label[v as usize];
                    next.push(g);
                }
            }
        }
        std::mem::swap(&mut frontier, &mut next);
    }

    // Collect (members are ascending because we scan by index).
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); sizes.len()];
    for i in 0..n {
        if label[i] == NONE {
            out.crumbs.push(i);
        } else {
            members[label[i] as usize].push(i);
        }
    }
    let mut free: Vec<Vec<usize>> = Vec::new();
    for (g, m) in members.into_iter().enumerate() {
        if g as u32 == kept_id {
            out.kept = m;
        } else if (m.len() as u64) < u64::from(crumb_max) {
            out.crumbs.extend(m);
        } else if !m.is_empty() {
            free.push(m);
        }
    }
    out.crumbs.sort_unstable();
    free.sort_by_key(|m| m[0]);
    out.free = free;
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{bodies, schema, strike};

    fn cell(at: [i32; 3], tissue: Tissue, state: VoxelState, part: PartIx) -> Cell {
        Cell {
            key: VoxelKey {
                body: 1,
                part,
                x: at[0] as i16,
                y: at[1] as i16,
                z: at[2] as i16,
            },
            row: VoxelRow { tissue, state },
            at,
        }
    }

    fn solid(at: [i32; 3], tissue: Tissue, part: PartIx) -> Cell {
        cell(at, tissue, VoxelState::Intact, part)
    }

    /// A box of one tissue from `lo` to `hi` inclusive.
    fn block(
        lo: [i32; 3],
        hi: [i32; 3],
        tissue: Tissue,
        state: VoxelState,
        part: PartIx,
    ) -> Vec<Cell> {
        let mut v = Vec::new();
        for z in lo[2]..=hi[2] {
            for y in lo[1]..=hi[1] {
                for x in lo[0]..=hi[0] {
                    v.push(cell([x, y, z], tissue, state, part));
                }
            }
        }
        v
    }

    fn muscle(lo: [i32; 3], hi: [i32; 3], part: PartIx) -> Vec<Cell> {
        block(lo, hi, Tissue::Muscle, VoxelState::Intact, part)
    }

    const TORSO: PartIx = 2;

    fn clone_cells() -> Vec<Cell> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        db.read(|r| {
            Ok::<_, fold3::Error>(
                strike::body_cells(&r, bodies::CLONE)?
                    .into_iter()
                    .map(|(key, row, at)| Cell { key, row, at })
                    .collect(),
            )
        })
        .unwrap()
    }

    fn everyone_once(s: &Split, n: usize) {
        let mut all: Vec<usize> = s.kept.clone();
        all.extend(s.free.iter().flatten());
        all.extend(&s.crumbs);
        all.extend(&s.torn);
        all.sort_unstable();
        assert_eq!(all, (0..n).collect::<Vec<_>>());
    }

    #[test]
    fn an_uncut_body_is_all_kept() {
        let cells = clone_cells();
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        assert!(s.free.is_empty() && s.crumbs.is_empty() && s.torn.is_empty());
        assert_eq!(s.kept.len(), 8614);
        assert_eq!(s.kept, (0..8614).collect::<Vec<_>>());
    }

    /// The clone with one full cross-section row of the left forearm cut
    /// (every voxel at that rest height removed from part 5, or only the
    /// non-skin ones). Returns the cells, the indices beyond the row (the
    /// forearm below it, hand and fingers) and the row's own indices.
    fn forearm_cut(keep_skin: bool) -> (Vec<Cell>, Vec<usize>, Vec<usize>) {
        let cells = clone_cells();
        let mut ys: Vec<i32> = cells
            .iter()
            .filter(|c| c.key.part == 5)
            .map(|c| c.at[1])
            .collect();
        ys.sort_unstable();
        let cut_y = ys[ys.len() / 2];
        let hand_y = {
            let h: Vec<i32> = cells
                .iter()
                .filter(|c| c.key.part == 6)
                .map(|c| c.at[1])
                .collect();
            h.iter().sum::<i32>() / h.len() as i32
        };
        let down = hand_y < cut_y; // the hand lies on the low-y side
        let beyond = |c: &Cell| {
            matches!(c.key.part, 6 | 7)
                || (c.key.part == 5
                    && if down {
                        c.at[1] < cut_y
                    } else {
                        c.at[1] > cut_y
                    })
        };
        let in_row = |c: &Cell| c.key.part == 5 && c.at[1] == cut_y;
        let removed = |c: &Cell| in_row(c) && !(keep_skin && c.row.tissue == Tissue::Skin);
        let row: Vec<usize> = (0..cells.len()).filter(|&i| in_row(&cells[i])).collect();
        let kept: Vec<Cell> = cells.iter().filter(|c| !removed(c)).cloned().collect();
        let beyond: Vec<usize> = (0..kept.len()).filter(|&i| beyond(&kept[i])).collect();
        (kept, beyond, row)
    }

    #[test]
    fn a_forearm_cut_through_is_free() {
        let (cells, beyond, _) = forearm_cut(false);
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        everyone_once(&s, cells.len());
        assert_eq!(s.free.len(), 1, "one free group");
        assert!(s.crumbs.is_empty());
        let free: std::collections::BTreeSet<usize> = s.free[0].iter().copied().collect();
        for i in &beyond {
            assert!(free.contains(i), "voxel {i} beyond the cut stays free");
        }
        assert!(s.kept.iter().all(|&i| !matches!(cells[i].key.part, 6 | 7)));
    }

    #[test]
    fn skin_alone_does_not_hold() {
        let (cells, beyond, _) = forearm_cut(true);
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        everyone_once(&s, cells.len());
        assert_eq!(s.free.len(), 1);
        let free: std::collections::BTreeSet<usize> = s.free[0].iter().copied().collect();
        assert!(beyond.iter().all(|i| free.contains(i)));
        assert!(s.kept.iter().all(|&i| !matches!(cells[i].key.part, 6 | 7)));
    }

    /// Two 5x5x5 blocks, `gap` voxels apart along x, joined by `link`.
    fn two_blocks(link: Vec<Cell>) -> Vec<Cell> {
        let mut v = muscle([0, 0, 0], [4, 4, 4], TORSO);
        v.extend(muscle([10, 0, 0], [14, 4, 4], 5));
        v.extend(link);
        v
    }

    #[test]
    fn a_single_muscle_thread_does_not_hold() {
        let thread = muscle([5, 2, 2], [9, 2, 2], 4);
        let cells = two_blocks(thread);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        everyone_once(&s, cells.len());
        assert_eq!(s.free.len(), 1);
        assert!(
            s.free[0].iter().all(|&i| cells[i].at[0] >= 5),
            "the thread goes with a side"
        );
        assert!(s.free[0].contains(&125));
        assert_eq!(s.kept.len() + s.free[0].len(), cells.len());
    }

    #[test]
    fn a_three_by_three_muscle_bridge_holds() {
        let bridge = muscle([5, 1, 1], [9, 3, 3], 4);
        let cells = two_blocks(bridge);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert!(s.free.is_empty() && s.crumbs.is_empty());
        assert_eq!(s.kept.len(), cells.len());
    }

    #[test]
    fn crushed_bone_does_not_hold() {
        let bridge = block([5, 1, 1], [9, 3, 3], Tissue::Bone, VoxelState::Crushed, 4);
        let cells = two_blocks(bridge);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert_eq!(s.free.len(), 1);
        // intact bone of the same shape would hold
        let bridge = block([5, 1, 1], [9, 3, 3], Tissue::Bone, VoxelState::Intact, 4);
        let cells = two_blocks(bridge);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert!(s.free.is_empty());
    }

    #[test]
    fn a_tiny_island_is_crumbs() {
        let mut cells = muscle([0, 0, 0], [4, 4, 4], TORSO);
        cells.extend(muscle([20, 0, 0], [21, 1, 1], 5));
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        everyone_once(&s, cells.len());
        assert_eq!(s.kept.len(), 125);
        assert!(s.free.is_empty());
        assert_eq!(s.crumbs, (125..133).collect::<Vec<_>>());
    }

    #[test]
    fn a_piece_splits_from_its_largest_group() {
        // the larger group has no voxel of part 0; Largest ignores parts
        let mut cells = muscle([0, 0, 0], [3, 3, 3], 0);
        cells.extend(muscle([10, 0, 0], [14, 4, 4], 5));
        cells.extend(muscle([30, 0, 0], [33, 3, 3], 7));
        let s = split(&cells, Anchor::Largest, 3, 20);
        everyone_once(&s, cells.len());
        assert_eq!(s.kept, (64..189).collect::<Vec<_>>());
        assert_eq!(
            s.free,
            vec![(0..64).collect::<Vec<_>>(), (189..253).collect::<Vec<_>>()]
        );
        // an anchor part picks its own group even if smaller
        let s = split(&cells, Anchor::Part(0), 3, 20);
        assert_eq!(s.kept, (0..64).collect::<Vec<_>>());
    }

    #[test]
    fn skin_and_crumbs_follow_the_nearest_group() {
        let mut cells = muscle([0, 0, 0], [4, 4, 4], TORSO);
        cells.push(solid([5, 2, 2], Tissue::Skin, 2)); // touches the block
        cells.push(solid([50, 50, 50], Tissue::Skin, 2)); // touches nothing
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert_eq!(s.kept.len(), 126);
        assert_eq!(s.crumbs, vec![126]);
    }

    #[test]
    fn the_walk_is_deterministic() {
        let (cells, _, _) = forearm_cut(false);
        let a = split(&cells, Anchor::Part(TORSO), 3, 6);
        assert_eq!(a, split(&cells, Anchor::Part(TORSO), 3, 6));
    }

    #[test]
    fn nothing_is_nothing() {
        assert_eq!(split(&[], Anchor::Largest, 3, 6), Split::default());
    }

    /// Cost of the walk on the real clone. Run in release:
    /// `cargo test --release -p duel sever::tests::cost -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn cost() {
        let cells = clone_cells();
        let mut best = std::time::Duration::MAX;
        for _ in 0..20 {
            let t = std::time::Instant::now();
            let s = split(&cells, Anchor::Part(TORSO), 3, 6);
            best = best.min(t.elapsed());
            assert_eq!(s.kept.len(), 8614);
        }
        println!("sever::split on the clone: best of 20 = {best:?}");
        assert!(best.as_millis() < 20);
    }
}
