//! What a cut has freed: which voxels of a body are still attached to it.
//!
//! Pure: it reads a list of cells and returns index groups. It knows nothing
//! of the database or of strikes.

use std::sync::OnceLock;

use crate::anatomy::parent_of;
use crate::schema::{PartIx, Tissue, VoxelKey, VoxelRow, VoxelState};
use crate::voxels;

// Spawn rows occupy short, contiguous y ranges. Give each part its own
// slice of a single counter array, so each hit can count surviving voxels
// without a tree lookup per voxel. A hole in the spawn range has count 0.
struct SpawnRows {
    parts: Vec<(i16, std::ops::Range<usize>)>,
    counts: Vec<usize>,
}

impl SpawnRows {
    fn new(fills: &[voxels::Fill]) -> Self {
        let mut counts = Vec::new();
        let parts = fills.iter().map(|fill| {
            let lo = fill.iter().map(|&((_, y, _), _)| y).min().unwrap_or(0);
            let start = counts.len();
            for &((_, y, _), _) in fill {
                let index = start + (i32::from(y) - i32::from(lo)) as usize;
                if index >= counts.len() {
                    counts.resize(index + 1, 0);
                }
                counts[index] += 1;
            }
            (lo, start..counts.len())
        }).collect();
        Self { parts, counts }
    }

    fn count(&self, cells: &[Cell]) -> Vec<usize> {
        let mut have = vec![0usize; self.counts.len()];
        for c in cells {
            // Ignore coordinates that have no corresponding spawn row.
            let Some((lo, range)) = self.parts.get(c.key.part as usize) else { continue };
            let offset = (i32::from(c.key.y) - i32::from(*lo)) as usize;
            if let Some(n) = have[range.clone()].get_mut(offset) {
                *n += 1;
            }
        }
        have
    }

    fn whole(&self, cells: &[Cell]) -> crate::fxhash::FxSet<(PartIx, i16)> {
        let have = self.count(cells);
        let mut whole = crate::fxhash::FxSet::default();
        for (part, (lo, range)) in self.parts.iter().enumerate() {
            for (offset, index) in range.clone().enumerate() {
                if have[index] != 0 && have[index] == self.counts[index] {
                    whole.insert((part as PartIx, (i32::from(*lo) + offset as i32) as i16));
                }
            }
        }
        whole
    }
}

/// The rows (part, part-local y) of `cells`, one body's voxels, that still
/// have every voxel the body had there at spawn: nothing cut, burst,
/// punctured or moved away (crushed voxels are still there).
pub fn whole_rows(cells: &[Cell]) -> crate::fxhash::FxSet<(PartIx, i16)> {
    default_rows().whole(cells)
}

fn default_rows() -> &'static SpawnRows {
    static ROWS: OnceLock<SpawnRows> = OnceLock::new();
    ROWS.get_or_init(|| SpawnRows::new(voxels::fills()))
}

/// [`whole_rows`] for a body of `build` (stats and builds): against its
/// own shape's rows at spawn. Exactly [`whole_rows`] for the default.
pub fn whole_rows_for(cells: &[Cell], build: &crate::build::Build) -> crate::fxhash::FxSet<(PartIx, i16)> {
    if build.is_default_shape() {
        return whole_rows(cells);
    }
    SpawnRows::new(&voxels::fills_for(build)).whole(cells)
}

/// Compare the same counters as whole_rows_for, without constructing
/// and probing a set of (part, row) keys for every fragment.
pub(crate) fn split_for(
    cells: &[Cell],
    anchor: Anchor,
    bridge_min: u32,
    crumb_max: u32,
    build: &crate::build::Build,
) -> Split {
    let custom;
    let rows = if build.is_default_shape() {
        default_rows()
    } else {
        custom = SpawnRows::new(&voxels::fills_for(build));
        &custom
    };
    let have = rows.count(cells);
    let mut out = split_with(cells, anchor, bridge_min, crumb_max, &|c| {
        let Some((lo, range)) = rows.parts.get(usize::from(c.key.part)) else { return false };
        let offset = (i32::from(c.key.y) - i32::from(*lo)) as usize;
        // This cell is counted, so a matching in-range row is nonempty.
        offset < range.len() && have[range.start + offset] == rows.counts[range.start + offset]
    });
    weld(cells, &mut out, crate::dog::welds(build.kind));
    out
}

/// (Creature lab, slice 2) The lumps of `s` that a beast's `welds`
/// (`dog::welds`) hold to one another put together again: those with at
/// least `dog::WELD_MIN` pairs left between them, both cells still able to
/// hold (there and intact, or crushed flesh).
pub fn weld(cells: &[Cell], s: &mut Split, welds: &[(crate::dog::Spot, crate::dog::Spot)]) {
    if welds.is_empty() || s.free.is_empty() {
        return;
    }
    // the lump each cell is in: 0 the kept, then the free ones
    let mut lump = crate::fxhash::FxMap::default();
    for (g, list) in std::iter::once(&s.kept).chain(&s.free).enumerate() {
        for &i in list {
            let c = &cells[i];
            let holds = match c.row.state {
                VoxelState::Intact => true,
                VoxelState::Crushed | VoxelState::Charred => matches!(c.row.tissue, Tissue::Muscle | Tissue::Artery | Tissue::Tendon | Tissue::Sense),
            };
            if holds {
                lump.insert((c.key.part, (c.key.x, c.key.y, c.key.z)), g);
            }
        }
    }
    let mut count = std::collections::BTreeMap::new();
    for (a, b) in welds {
        if let (Some(&a), Some(&b)) = (lump.get(a), lump.get(b)) {
            if a != b {
                *count.entry((a.min(b), a.max(b))).or_insert(0usize) += 1;
            }
        }
    }
    let mut into: Vec<usize> = (0..=s.free.len()).collect();
    for ((a, b), n) in count {
        if n >= crate::dog::WELD_MIN {
            let (a, b) = (into[a], into[b]);
            let (lo, hi) = (a.min(b), a.max(b));
            for g in into.iter_mut().filter(|g| **g == hi) {
                *g = lo;
            }
        }
    }
    let mut lumps: Vec<Vec<usize>> = std::iter::once(std::mem::take(&mut s.kept)).chain(std::mem::take(&mut s.free)).collect();
    for g in 1..lumps.len() {
        if into[g] != g {
            let more = std::mem::take(&mut lumps[g]);
            lumps[into[g]].extend(more);
        }
    }
    let mut lumps = lumps.into_iter();
    s.kept = lumps.next().unwrap_or_default();
    s.kept.sort_unstable();
    s.free = lumps.filter(|g| !g.is_empty()).map(|mut g| { g.sort_unstable(); g }).collect();
}

/// Each part's two rows nearest its proximal end: the end of its spawn
/// rows nearer its pivot (the joint with its rig parent), and the next
/// row in.
fn joint_rows(part: PartIx) -> [i16; 2] {
    static ROWS: OnceLock<Vec<[i16; 2]>> = OnceLock::new();
    ROWS.get_or_init(|| {
        let plans = (voxels::fills().len()..crate::plan::PART_IDS).map(|i| crate::plan::of_part(i as PartIx).map_or(&[][..], |p| &p.fills[i]));
        voxels::fills()
            .iter()
            .map(|f| &f[..])
            .chain(plans)
            .map(|fill| {
                let lo = fill.iter().map(|&((_, y, _), _)| y).min().unwrap_or(0);
                let hi = fill.iter().map(|&((_, y, _), _)| y).max().unwrap_or(0);
                if hi.abs() <= lo.abs() {
                    [hi, hi - 1]
                } else {
                    [lo, lo + 1]
                }
            })
            .collect()
    })[part as usize]
}

fn skin_like(c: &Cell) -> bool {
    matches!(c.row.tissue, Tissue::Skin | Tissue::Fat)
}

/// Whether two face- or corner-adjacent cells may hold each other: always
/// within a part, or when neither is skin or fat; across parts with skin
/// or fat on either side, only at a joint (rig parent and child, the
/// child's cell in its two rows nearest the joint).
fn may_hold(a: &Cell, b: &Cell) -> bool {
    if a.key.part == b.key.part || !(skin_like(a) || skin_like(b)) {
        return true;
    }
    let child = if parent_of(b.key.part) == Some(a.key.part) {
        b
    } else if parent_of(a.key.part) == Some(b.key.part) {
        a
    } else {
        return false;
    };
    joint_rows(child.key.part).contains(&child.key.y)
}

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
/// `bridge_min` and `crumb_max` are whole units (neighbours, voxels). The
/// tuning knobs `sever.bridge_min` and `sever.crumb_max` are in thousandths,
/// so callers divide them by 1000.
///
/// Structural voxels are every tissue but Skin, Fat and the eyes, Intact, and
/// crushed Muscle (crushed flesh still holds a part on; crushed bone does
/// not); see [`split_with`] for skin in a whole row. One
/// conducts when at least `bridge_min` of its 26 neighbours are structural.
/// Groups are face-connected sets of conducting voxels. For `Anchor::Part`
/// the kept group is the one holding the most voxels of that part; every
/// other voxel joins the group it reaches first by face steps (breadth-first
/// from all groups at once). Voxels that reach no group form face-connected
/// groups of their own (a skin-only finger piece); if nothing conducts at
/// all, the best of those is kept. A free group of fewer than `crumb_max`
/// voxels is crumbs.
pub fn split(cells: &[Cell], anchor: Anchor, bridge_min: u32, crumb_max: u32) -> Split {
    split_with(cells, anchor, bridge_min, crumb_max, &|_| false)
}

/// [`split`], where Intact Skin and Fat in a whole row hold too:
/// `whole(cell)` says whether the cell's row still has every voxel the
/// body had there at spawn ([`whole_rows`]). Such skin holds to any
/// structural neighbour in its own part, and to one in another part only
/// at a joint (rig parent and child, the child's voxel in its two rows
/// nearest the joint), so skin lying against another part (an arm against
/// the flank at rest) holds nothing across. In a row that has lost any
/// voxel skin and fat hold nothing, and crushed skin and fat never do.
/// Skin and fat extend or bridge a group but never make one: a conducting
/// group holding no other structural voxel is dissolved, and its voxels
/// join the group they reach first as any non-structural voxel does (so
/// the whole-row skin beyond a partial cut in a finger stays on).
pub fn split_with(
    cells: &[Cell],
    anchor: Anchor,
    bridge_min: u32,
    crumb_max: u32,
    whole: &dyn Fn(&Cell) -> bool,
) -> Split {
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
    // Only a threshold matters (usually three). Visit face neighbours
    // first, so solid interiors rarely need the edge and corner checks.
    let mut around = [0; 26];
    around[..6].copy_from_slice(&faces);
    let mut next_offset = 6;

    for dz in -1..=1isize {
        for dy in -1..=1isize {
            for dx in -1..=1isize {
                if dx.abs() + dy.abs() + dz.abs() >= 2 {
                    around[next_offset] = dx * sx + dy * sy + dz * sz;
                    next_offset += 1;
                }
            }
        }
    }

    let structural: Vec<bool> = (0..n)
        .map(|i| {
            let r = &cells[i].row;
            owns(i)
                && match (r.state, r.tissue) {
                    // skin holds where nothing has been taken away
                    (VoxelState::Intact, Tissue::Skin | Tissue::Fat) => whole(&cells[i]),
                    (_, Tissue::Skin | Tissue::Fat) => false,
                    // an eye is a soft inlay in the face: it holds nothing,
                    // and stays with whatever it touches
                    (_, Tissue::EyeLeft | Tissue::EyeRight) => false,
                    (VoxelState::Intact, _) => true,
                    // crushed muscle (an artery is muscle; cords: so are a
                    // tendon and the feeling nerve) still holds a part on;
                    // crushed bone and anything else crushed does not
                    (VoxelState::Crushed, Tissue::Muscle | Tissue::Artery | Tissue::Tendon | Tissue::Sense) => true,
                    (VoxelState::Crushed, _) => false,
                    // (hazards, slice 3) charred muscle still holds, as
                    // crushed does; nothing else charred
                    (VoxelState::Charred, Tissue::Muscle | Tissue::Artery | Tissue::Tendon | Tissue::Sense) => true,
                    (VoxelState::Charred, _) => false,
                }
        })
        .collect();
    // a structural neighbour at grid slot `s` that cell `i` may hold to (a
    // skin cell counts only those; others count every structural one)
    let holds_to = |i: usize, s: isize| {
        let g = grid[s as usize];
        g != NONE
            && structural[g as usize]
            && (!skin_like(&cells[i]) || may_hold(&cells[i], &cells[g as usize]))
    };
    // Skin and fat may extend or bridge a group, never seed one: a group
    // is real only when it holds a voxel that is not skin or fat and
    // conducts by its other such neighbours alone (as if no skin held);
    // any other group is dissolved, and its voxels join a real group
    // below like any non-structural voxel.
    let seeds = |i: usize| {
        !skin_like(&cells[i]) && {
            let s = slot[i] as isize;
            bridge_min == 0 || around
                .iter()
                .filter(|&&d| {
                    let g = grid[(s + d) as usize];
                    g != NONE && structural[g as usize] && !skin_like(&cells[g as usize])
                })
                .nth(bridge_min as usize - 1)
                .is_some()
        }
    };

    // The label doubles as the work list marker. Only a conducting,
    // unvisited voxel can be reached in the first walk.
    const READY: u32 = NONE - 1;
    let mut label: Vec<u32> = (0..n).map(|i| {
        let s = slot[i] as isize;
        if structural[i] && (bridge_min == 0 || around.iter()
            .filter(|&&d| holds_to(i, s + d))
            .nth(bridge_min as usize - 1)
            .is_some()) {
            READY
        } else {
            NONE
        }
    }).collect();
    let mut sizes = Vec::new();
    let mut core = Vec::new();
    let mut queue = Vec::new();
    let mut labelled = 0;
    for i in 0..n {
        if label[i] != READY {
            continue;
        }
        let id = sizes.len() as u32;
        label[i] = id;
        queue.push(i as u32);
        let mut size = 0;
        let mut seeded = false;
        while let Some(v) = queue.pop() {
            size += 1;
            seeded = seeded || seeds(v as usize);
            let s = slot[v as usize] as isize;
            for d in faces {
                let g = grid[(s + d) as usize];
                if g != NONE && label[g as usize] == READY
                    && may_hold(&cells[v as usize], &cells[g as usize])
                {
                    label[g as usize] = id;
                    queue.push(g);
                }
            }
        }
        if seeded {
            labelled += size;
        }
        core.push(seeded);
        sizes.push(size);
    }
    if core.iter().any(|c| !c) {
        let mut renumber = vec![NONE; sizes.len()];
        let mut kept_sizes = Vec::new();
        for (g, &size) in sizes.iter().enumerate() {
            if core[g] {
                renumber[g] = kept_sizes.len() as u32;
                kept_sizes.push(size);
            }
        }
        for l in label.iter_mut() {
            if *l != NONE {
                *l = renumber[*l as usize];
            }
        }
        sizes = kept_sizes;
    }
    let conducting_groups = sizes.len();

    // The kept group among the conducting ones: for a part, the group with
    // the most voxels of that part (ties: the larger group, then the smaller
    // index); otherwise, or when no group holds the part, the largest.
    let pick = |score: &dyn Fn(u32) -> usize, sizes: &[usize], count: usize| {
        (0..count as u32)
            .filter(|&g| score(g) > 0)
            .fold(None::<u32>, |best, g| match best {
                Some(b) if (score(b), sizes[b as usize]) >= (score(g), sizes[g as usize]) => {
                    Some(b)
                }
                _ => Some(g),
            })
    };
    let anchored = |label: &[u32], count: usize| -> Vec<usize> {
        let mut held = vec![0usize; count];
        if let Anchor::Part(p) = anchor {
            for i in 0..n {
                if label[i] != NONE && cells[i].key.part == p {
                    held[label[i] as usize] += 1;
                }
            }
        }
        held
    };
    let mut kept_id = None;
    if conducting_groups == 1 {
        kept_id = Some(0);
    } else if conducting_groups > 1 {
        let held = anchored(&label, conducting_groups);
        kept_id = pick(&|g| held[g as usize], &sizes, conducting_groups)
            .or_else(|| pick(&|_| 1, &sizes, conducting_groups));
    }

    // A single FIFO queue gives the same level order as alternating
    // frontiers. Stop as soon as every cell belongs to a group.
    if labelled > 0 && labelled < n {
        queue.extend((0..n as u32).filter(|&i| label[i as usize] != NONE));
        let mut head = 0;
        while head < queue.len() && queue.len() < n {
            let v = queue[head] as usize;
            head += 1;
            let s = slot[v] as isize;
            for d in faces {
                let g = grid[(s + d) as usize];
                if g != NONE && label[g as usize] == NONE {
                    label[g as usize] = label[v];
                    queue.push(g);
                }
            }
        }
        labelled = queue.len();
        queue.clear();
    }
    if labelled == n && conducting_groups == 1 {
        out.kept = (0..n).collect();
        return out;
    }

    // Voxels that reached no group (skin and fat with nothing structural
    // under them, like fingers) form face-connected groups of their own.
    for i in 0..n {
        if label[i] != NONE || !owns(i) {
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
                if g != NONE && label[g as usize] == NONE {
                    label[g as usize] = id;
                    queue.push(g);
                }
            }
        }
        sizes.push(size);
    }
    if kept_id.is_none() {
        // nothing conducts: the body, or piece, is the best of those groups
        let held = anchored(&label, sizes.len());
        kept_id = pick(&|g| held[g as usize], &sizes, sizes.len())
            .or_else(|| pick(&|_| 1, &sizes, sizes.len()));
    }
    let kept_id = kept_id.expect("a nonempty input has a group");

    // Collect (members are ascending because we scan by index). A free
    // group of fewer than `crumb_max` voxels is crumbs.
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
            row: VoxelRow {
                tissue,
                state,
                mark: 0,
            },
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
        bodies::ensure_spawned_without_shield(&db).unwrap();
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
        let beyond: std::collections::BTreeSet<usize> = beyond.into_iter().collect();
        assert_eq!(free, beyond, "free is exactly what lies beyond the cut");
        assert_eq!(s.kept.len() + free.len(), cells.len());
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

    /// Whether `c` is a voxel of eye `eye`'s cells in the head.
    fn in_eye(c: &Cell, eye: u8) -> bool {
        c.key.part == crate::anatomy::HEAD
            && voxels::eye_cells(eye)
                .iter()
                .any(|&(x, y, z)| (c.key.x, c.key.y, c.key.z) == (x.into(), y.into(), z.into()))
    }

    /// The eyes hold nothing, but an uncut body sheds no eye: both eyes
    /// are kept, whether skin in whole rows holds or not.
    #[test]
    fn an_uncut_body_sheds_no_eye() {
        let cells = clone_cells();
        let rows = whole_rows(&cells);
        let whole = |c: &Cell| rows.contains(&(c.key.part, c.key.y));
        for s in [
            split(&cells, Anchor::Part(TORSO), 3, 6),
            split_with(&cells, Anchor::Part(TORSO), 3, 6, &whole),
        ] {
            assert!(s.free.is_empty() && s.crumbs.is_empty());
            let eyes = s
                .kept
                .iter()
                .filter(|&&i| in_eye(&cells[i], 0) || in_eye(&cells[i], 1))
                .count();
            assert_eq!(eyes, 4);
        }
    }

    /// With the skin round the left eye cut away it stays on, held by the
    /// orbit behind it; with its orbit gone too it touches nothing and,
    /// two voxels being fewer than `crumb_max`, falls as crumbs.
    #[test]
    fn an_eye_stays_on_by_its_orbit_and_crumbles_without_it() {
        let all = clone_cells();
        let at = |c: &Cell| (c.key.part, c.key.x, c.key.y, c.key.z);
        let eye: Vec<(PartIx, i16, i16, i16)> =
            all.iter().filter(|c| in_eye(c, 0)).map(at).collect();
        assert_eq!(eye.len(), 2);
        let touching = |c: &Cell, tissue: Tissue| {
            c.row.tissue == tissue
                && eye.iter().any(|&(p, x, y, z)| {
                    p == c.key.part
                        && (c.key.x - x).abs() + (c.key.y - y).abs() + (c.key.z - z).abs() == 1
                })
        };
        let skin = all.iter().filter(|c| touching(c, Tissue::Skin)).count();
        let orbit = all.iter().filter(|c| touching(c, Tissue::Fat)).count();
        assert_eq!((skin, orbit), (3, 2));

        let without = |gone: &dyn Fn(&Cell) -> bool| -> (Vec<Cell>, Split) {
            let cells: Vec<Cell> = all.iter().filter(|c| !gone(c)).cloned().collect();
            let rows = whole_rows(&cells);
            let whole = |c: &Cell| rows.contains(&(c.key.part, c.key.y));
            let s = split_with(&cells, Anchor::Part(TORSO), 3, 6, &whole);
            everyone_once(&s, cells.len());
            (cells, s)
        };
        let (cells, s) = without(&|c| touching(c, Tissue::Skin));
        assert!(
            s.free.is_empty() && s.crumbs.is_empty(),
            "{:?} {:?}",
            s.free,
            s.crumbs
        );
        assert_eq!(s.kept.iter().filter(|&&i| in_eye(&cells[i], 0)).count(), 2);

        let (cells, s) = without(&|c| touching(c, Tissue::Skin) || touching(c, Tissue::Fat));
        assert!(s.free.is_empty());
        let crumbs: Vec<usize> = s
            .crumbs
            .iter()
            .copied()
            .filter(|&i| in_eye(&cells[i], 0))
            .collect();
        assert_eq!(crumbs.len(), 2, "the eye falls as crumbs");
        assert_eq!(s.crumbs.len(), 2, "and nothing else does");
        assert_eq!(s.kept.iter().filter(|&&i| in_eye(&cells[i], 1)).count(), 2);
    }

    /// Two 5x5x5 blocks, `gap` voxels apart along x, joined by `link`.
    fn two_blocks(link: Vec<Cell>) -> Vec<Cell> {
        let mut v = muscle([0, 0, 0], [4, 4, 4], TORSO);
        v.extend(muscle([10, 0, 0], [14, 4, 4], 5));
        v.extend(link);
        v
    }

    #[test]
    fn thresholds_include_all_neighbours_and_keep_the_face_tie_order() {
        let skin = block([5, 2, 2], [9, 2, 2], Tissue::Skin, VoxelState::Intact, 4);
        let cells = two_blocks(skin);
        // Both blocks have a conducting core up to 26. The skin thread
        // joins its nearest core, its midpoint going to the first block.
        for threshold in 0..=26 {
            let split = split(&cells, Anchor::Part(TORSO), threshold, 6);
            assert_eq!(split.kept, (0..125).chain(250..253).collect::<Vec<_>>());
            assert_eq!(split.free, vec![(125..250).chain(253..255).collect::<Vec<_>>()]);
        }
        // No core at all: all face-connected cells form a single piece.
        for threshold in [27, u32::MAX] {
            assert_eq!(split(&cells, Anchor::Largest, threshold, 6).kept.len(), cells.len());
        }
    }

    #[test]
    fn whole_rows_match_spawn_counts_for_damaged_and_nondefault_shapes() {
        use std::collections::BTreeMap;

        for build in [crate::build::DEFAULT, crate::build::NAMED[1].1] {
            let mut cells = Vec::new();
            let mut spawn = BTreeMap::new();
            for (part, fill) in voxels::fills_for(&build).iter().enumerate() {
                for &((x, y, z), tissue) in fill {
                    let part = part as PartIx;
                    *spawn.entry((part, y)).or_insert(0usize) += 1;
                    if x != 1 || z != 0 {
                        cells.push(solid([x.into(), y.into(), z.into()], tissue, part));
                    }
                }
            }
            cells.reverse();
            cells.push(cells[0].clone());
            cells.push(solid([0, i16::MIN.into(), 0], Tissue::Bone, TORSO));
            cells.push(solid([0, i16::MAX.into(), 0], Tissue::Bone, TORSO));
            let mut have = BTreeMap::new();
            for c in &cells {
                *have.entry((c.key.part, c.key.y)).or_insert(0usize) += 1;
            }
            let expected = have.into_iter()
                .filter_map(|(row, n)| (spawn.get(&row) == Some(&n)).then_some(row))
                .collect();
            assert_eq!(whole_rows_for(&cells, &build), expected);
        }
    }

    #[test]
    fn strike_split_matches_whole_row_membership_after_damage() {
        use crate::anatomy::{HIPS, body_pivot};
        for build in [crate::build::DEFAULT, crate::build::NAMED[1].1] {
            let mut cells = Vec::new();
            for (part, fill) in voxels::fills_for(&build).iter().enumerate() {
                let part = part as PartIx;
                let pivot = voxels::cell_of(body_pivot(part));
                for &((x, y, z), tissue) in fill {
                    let mut c = solid([x.into(), y.into(), z.into()], tissue, part);
                    c.at = std::array::from_fn(|i| c.at[i] + pivot[i]);
                    cells.push(c);
                }
            }
            for damage in 0..3 {
                if damage == 1 {
                    cells.retain(|c| c.key.x != 1 || c.key.z != 0);
                    for c in cells.iter_mut().step_by(13) {
                        c.row.state = VoxelState::Crushed;
                    }
                } else if damage == 2 {
                    cells.reverse();
                    cells.push(cells[0].clone());
                    cells.retain(|c| c.at[1] != 50);
                }
                let whole = whole_rows_for(&cells, &build);
                for min in [0, 3, 27] {
                    let anchor = Anchor::Part(HIPS);
                    assert_eq!(
                        split_for(&cells, anchor, min, 6, &build),
                        split_with(&cells, anchor, min, 6, &|c| whole.contains(&(c.key.part, c.key.y))),
                    );
                }
            }
        }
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

    /// Crushed muscle still holds a part on: the same 3 × 3 bridge,
    /// crushed, keeps both blocks together (crushed bone of that shape
    /// does not, above).
    #[test]
    fn crushed_muscle_holds() {
        let bridge = block([5, 1, 1], [9, 3, 3], Tissue::Muscle, VoxelState::Crushed, 4);
        let cells = two_blocks(bridge);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert!(s.free.is_empty() && s.crumbs.is_empty(), "{s:?}");
        // crushed fat or skin of that shape does not
        for t in [Tissue::Fat, Tissue::Skin] {
            let bridge = block([5, 1, 1], [9, 3, 3], t, VoxelState::Crushed, 4);
            let s = split(&two_blocks(bridge), Anchor::Part(TORSO), 3, 20);
            assert_eq!(s.free.len(), 1, "{t:?}");
        }
    }

    /// What frees a part under blunt blows is burst muscle: the crushed
    /// bridge with one layer burst (removed) right across lets go.
    #[test]
    fn burst_muscle_frees() {
        let bridge: Vec<Cell> = block([5, 1, 1], [9, 3, 3], Tissue::Muscle, VoxelState::Crushed, 4)
            .into_iter()
            .filter(|c| c.at[0] != 7)
            .collect();
        let cells = two_blocks(bridge);
        let s = split(&cells, Anchor::Part(TORSO), 3, 20);
        assert_eq!(s.free.len(), 1, "{s:?}");
        assert!(s.free[0].iter().all(|&i| cells[i].at[0] >= 8));
    }

    /// Ruling Q15a: intact skin in a whole row holds. A 3 × 3 bridge of
    /// skin between a torso block and a block of upper arm: it holds the
    /// arm when its rows are whole and the bridge is the arm's own skin at
    /// the joint (its rows nearest the shoulder); it holds nothing in a row
    /// that has lost a voxel, nor as the arm's skin away from the joint
    /// (lying against the torso), nor crushed. All skin of one part holds
    /// within it.
    #[test]
    fn skin_holds_where_nothing_has_been_taken_away() {
        const ARM: PartIx = 4; // upper-left-arm, a child of the torso
        let blocks = |bridge_part: PartIx, key_y: i16, state: VoxelState, far: PartIx| {
            let mut v = muscle([0, 0, 0], [4, 4, 4], TORSO);
            v.extend(muscle([10, 0, 0], [14, 4, 4], far));
            v.extend(
                block([5, 1, 1], [9, 3, 3], Tissue::Skin, state, bridge_part)
                    .into_iter()
                    .map(|mut c| {
                        c.key.y = key_y;
                        c
                    }),
            );
            v
        };
        let free = |cells: &[Cell], whole: bool| {
            split_with(cells, Anchor::Part(TORSO), 3, 20, &|_| whole)
                .free
                .len()
        };
        let joint = super::joint_rows(ARM)[0];
        // at the joint, whole: held
        assert_eq!(free(&blocks(ARM, joint, VoxelState::Intact, ARM), true), 0);
        // the same row not whole: skin holds nothing
        assert_eq!(free(&blocks(ARM, joint, VoxelState::Intact, ARM), false), 1);
        // the arm's skin away from the joint, against the torso: nothing
        assert_eq!(
            free(&blocks(ARM, joint - 6, VoxelState::Intact, ARM), true),
            1
        );
        // crushed skin: nothing
        assert_eq!(free(&blocks(ARM, joint, VoxelState::Crushed, ARM), true), 1);
        // within one part whole skin holds wherever it is
        assert_eq!(free(&blocks(TORSO, -9, VoxelState::Intact, TORSO), true), 0);
        // the old rule (`split`) never lets skin hold
        assert_eq!(
            split(
                &blocks(TORSO, -9, VoxelState::Intact, TORSO),
                Anchor::Part(TORSO),
                3,
                20
            )
            .free
            .len(),
            1
        );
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

    fn without(cells: &[Cell], gone: impl Fn(&Cell) -> bool) -> Vec<Cell> {
        cells.iter().filter(|c| !gone(c)).cloned().collect()
    }

    fn part_ix(cells: &[Cell], part: PartIx) -> Vec<usize> {
        (0..cells.len())
            .filter(|&i| cells[i].key.part == part)
            .collect()
    }

    fn face_touch(a: [i32; 3], b: [i32; 3]) -> bool {
        (0..3).map(|k| (a[k] - b[k]).abs()).sum::<i32>() == 1
    }

    #[test]
    fn severed_fingers_fall_as_a_piece() {
        let all = clone_cells();
        let fingers: Vec<[i32; 3]> = part_ix(&all, 7).iter().map(|&i| all[i].at).collect();
        assert_eq!(fingers.len(), 19);
        let cells = without(&all, |c| {
            c.key.part == 6 && fingers.iter().any(|&f| face_touch(f, c.at))
        });
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        everyone_once(&s, cells.len());
        assert!(s.crumbs.is_empty());
        assert_eq!(s.free.len(), 1);
        assert_eq!(s.free[0], part_ix(&cells, 7));
        println!(
            "fingers: free {:?} voxels, kept {}",
            s.free[0].len(),
            s.kept.len()
        );
    }

    #[test]
    fn a_skin_only_piece_is_kept_whole() {
        let all = clone_cells();
        let cells = without(&all, |c| c.key.part != 7);
        let s = split(&cells, Anchor::Largest, 3, 6);
        assert_eq!(s.kept, (0..19).collect::<Vec<_>>());
        assert!(s.free.is_empty() && s.crumbs.is_empty());
        let s = split(&cells, Anchor::Part(7), 3, 6);
        assert_eq!(s.kept.len(), 19);
    }

    #[test]
    fn a_skin_flap_cut_loose_is_free_or_crumbs_by_size() {
        let mut cells = muscle([0, 0, 0], [4, 4, 4], TORSO);
        cells.push(solid([5, 2, 2], Tissue::Skin, TORSO)); // still on the block
        cells.extend(block(
            [20, 0, 0],
            [22, 2, 0],
            Tissue::Skin,
            VoxelState::Intact,
            5,
        )); // 9 loose
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        everyone_once(&s, cells.len());
        assert_eq!(s.kept.len(), 126);
        assert_eq!(s.free, vec![(126..135).collect::<Vec<_>>()]);
        assert!(s.crumbs.is_empty());
        let s = split(&cells, Anchor::Part(TORSO), 3, 10);
        assert_eq!(s.kept.len(), 126);
        assert!(s.free.is_empty());
        assert_eq!(s.crumbs, (126..135).collect::<Vec<_>>());
    }

    #[test]
    fn a_cut_low_through_the_torso_keeps_the_upper_body() {
        let all = clone_cells();
        let mut ys: Vec<i32> = part_ix(&all, TORSO).iter().map(|&i| all[i].at[1]).collect();
        ys.sort_unstable();
        ys.dedup();
        let cut_y = ys[1]; // leaves the lowest torso row on the hips
        let cells = without(&all, |c| c.key.part == TORSO && c.at[1] == cut_y);
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        everyone_once(&s, cells.len());
        let kept_has = |p: PartIx| s.kept.iter().any(|&i| cells[i].key.part == p);
        assert!(
            [0, 4, 5, 8, 9].iter().all(|&p| kept_has(p)),
            "head and arms stay"
        );
        assert!(!kept_has(3) && !kept_has(12) && !kept_has(14));
        assert_eq!(s.free.len(), 1);
        let free_has = |p: PartIx| s.free[0].iter().any(|&i| cells[i].key.part == p);
        assert!(free_has(3) && free_has(12) && free_has(14));
        println!(
            "low torso cut: kept {}, free {}",
            s.kept.len(),
            s.free[0].len()
        );
        assert!(
            s.free[0].len() > s.kept.len(),
            "the lower group is the larger one"
        );
    }

    #[test]
    fn neighbours_are_counted_among_all_26_not_the_six_faces() {
        // a ribbon two wide and one thick: each of its voxels has 3 face
        // neighbours but 5 among the 26
        let ribbon = muscle([5, 2, 2], [9, 3, 2], 4);
        let cells = two_blocks(ribbon);
        let s = split(&cells, Anchor::Part(TORSO), 4, 20);
        assert!(s.free.is_empty() && s.crumbs.is_empty(), "holds at 4");
        let s = split(&cells, Anchor::Part(TORSO), 6, 20);
        assert_eq!(s.free.len(), 1, "gives at 6");
    }

    #[test]
    fn a_partial_cut_through_the_thigh_frees_nothing() {
        let all = clone_cells();
        let mut ys: Vec<i32> = part_ix(&all, 12).iter().map(|&i| all[i].at[1]).collect();
        ys.sort_unstable();
        let cut_y = ys[ys.len() / 2];
        let mut xs: Vec<i32> = all
            .iter()
            .filter(|c| c.key.part == 12 && c.at[1] == cut_y)
            .map(|c| c.at[0])
            .collect();
        xs.sort_unstable();
        let mid = xs[xs.len() / 2];
        let cells = without(&all, |c| {
            c.key.part == 12 && c.at[1] == cut_y && c.at[0] <= mid
        });
        let s = split(&cells, Anchor::Part(TORSO), 3, 6);
        assert!(s.free.is_empty() && s.crumbs.is_empty());
        assert_eq!(s.kept.len(), cells.len());
        println!(
            "thigh half cut: removed {}, all kept",
            all.len() - cells.len()
        );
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
