//! The sculpted body as tissue-typed voxels, divided among the 16 parts.
//!
//! Body-space grid cell `c` is the `VOXEL_MM` cube centred at
//! `(c.x × V, c.y × V + GRID_Y0, c.z × V)` mm (V = `VOXEL_MM`; floor y = 0,
//! so the lowest row rests on it). Every part pivot is a cell centre, so a
//! voxel's coordinates in its part's frame are integers, and the client
//! draws it as a cube centred at those × `VOXEL_MM` from the pivot.
//!
//! Generation: sample the skin of [`sculpt`] at cell centres; lay
//! face-connected chains of Bone along each limb and of Nerve from the brain
//! down the cord and limbs, only through cells that can be buried by making
//! cells within half a voxel of the skin solid, and make them so; shield the
//! cord with Bone behind it; measure depth in body space; give each cell to
//! a part by region ([`part_at`]) and a tissue ([`tissue_at`]). Left and
//! right are mirrored throughout.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};
use std::sync::OnceLock;

use crate::anatomy::{self, body_pivot};
use crate::schema::{PartIx, Tissue};
use crate::sculpt::{self, Point};

pub const VOXEL_MM: i32 = 20;

pub const TISSUES: [Tissue; 19] = [
    Tissue::Skin,
    Tissue::Fat,
    Tissue::Muscle,
    Tissue::Bone,
    Tissue::Nerve,
    Tissue::Brain,
    Tissue::Heart,
    Tissue::Lung,
    Tissue::Gut,
    Tissue::Armor,
    Tissue::EyeLeft,
    Tissue::EyeRight,
    Tissue::Artery,
    Tissue::Stomach,
    Tissue::Intestine,
    Tissue::Liver,
    Tissue::Spleen,
    Tissue::Tendon,
    Tissue::Sense,
];

/// The lowercase name used as a paperdoll element's `type` and `id`.
pub fn tissue_name(tissue: Tissue) -> &'static str {
    match tissue {
        Tissue::Skin => "skin",
        Tissue::Fat => "fat",
        Tissue::Muscle => "muscle",
        Tissue::Bone => "bone",
        Tissue::Nerve => "nerve",
        Tissue::Brain => "brain",
        Tissue::Heart => "heart",
        Tissue::Lung => "lung",
        Tissue::Gut => "gut",
        Tissue::Armor => "armor",
        Tissue::EyeLeft => "eye-left",
        Tissue::EyeRight => "eye-right",
        Tissue::Artery => "artery",
        Tissue::Stomach => "stomach",
        Tissue::Intestine => "intestine",
        Tissue::Liver => "liver",
        Tissue::Spleen => "spleen",
        Tissue::Tendon => "tendon",
        Tissue::Sense => "sense",
    }
}

pub fn tissue_named(name: &str) -> Option<Tissue> {
    TISSUES.into_iter().find(|&t| tissue_name(t) == name)
}

/// The left eye's cells in the head's frame: 2 wide (x 1..2, the body's
/// left) by 1 tall (y 6, 1690 mm), each the front-most cell of its column
/// (z 5), where the face's skin would be. One row, not two: a 2 x 2 pair
/// read as sunglasses, and of the two rows this one's orbit leaves the
/// front of the skull the more bone to hang on.
const LEFT_EYE: [(i8, i8, i8); 2] = [(1, 6, 5), (2, 6, 5)];
/// The right eye: the left one mirrored across x = 0.
const RIGHT_EYE: [(i8, i8, i8); 2] = [(-1, 6, 5), (-2, 6, 5)];

/// The head-part cells of eye `eye` (0 the left, 1 the right; see
/// [`crate::schema::eye_of`]).
pub fn eye_cells(eye: u8) -> &'static [(i8, i8, i8)] {
    match eye {
        0 => &LEFT_EYE,
        1 => &RIGHT_EYE,
        _ => panic!("there is no eye {eye}"),
    }
}

/// Puts the eyes in the head's fill in place of the skin there, and opens
/// the orbit behind each: the Bone straight behind an eye cell (along -z,
/// up to whatever is not Bone, the brain) becomes Fat.
fn set_eyes(head: &mut Fill) {
    let at = |head: &Fill, c: (i16, i16, i16)| head.binary_search_by(|(k, _)| k.cmp(&c)).ok();
    for (eye, tissue) in [(0, Tissue::EyeLeft), (1, Tissue::EyeRight)] {
        for &(x, y, z) in eye_cells(eye) {
            let c = (i16::from(x), i16::from(y), i16::from(z));
            let i = at(head, c).expect("an eye cell is in the head");
            assert_eq!(head[i].1, Tissue::Skin, "eye cell {c:?} is skin");
            assert!(
                at(head, (c.0, c.1, c.2 + 1)).is_none(),
                "eye cell {c:?} faces out"
            );
            head[i].1 = tissue;
            let mut z = c.2 - 1;
            while let Some(j) = at(head, (c.0, c.1, z)).filter(|&j| head[j].1 == Tissue::Bone) {
                head[j].1 = Tissue::Fat;
                z -= 1;
            }
        }
    }
}

/// One part's voxels in its own frame with their tissues, sorted by
/// coordinate.
pub type Fill = Vec<((i16, i16, i16), Tissue)>;

/// The tissues in a part's fill, outermost first (`Tissue` order).
pub fn tissues_in(fill: &Fill) -> Vec<Tissue> {
    let mut present: Vec<Tissue> = fill.iter().map(|(_, t)| *t).collect();
    present.sort();
    present.dedup();
    present
}

/// Every part's voxels, in `PARTS` order. Generated once (deterministic).
/// The default body's (stats and builds: [`fills_for`] any other's).
pub fn fills() -> &'static [Fill; 16] {
    static FILLS: OnceLock<[Fill; 16]> = OnceLock::new();
    FILLS.get_or_init(|| generate(&sculpt::Shape::DEFAULT))
}

/// Every part's voxels for a body of `build`'s shape (its frame, muscle
/// and fat), in `PARTS` order: the default body's own [`fills`] for the
/// default shape, else generated once per shape and kept (a body is
/// re-made at every respawn; a shape is a few figures).
pub fn fills_for(build: &crate::build::Build) -> std::sync::Arc<[Fill]> {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};
    static MADE: OnceLock<Mutex<HashMap<[i32; 5], Arc<[Fill]>>>> = OnceLock::new();
    let key = build.shape_key();
    let made = MADE.get_or_init(Default::default);
    if let Some(f) = made.lock().expect("the shapes' lock").get(&key) {
        return f.clone();
    }
    let f: Arc<[Fill]> = if let Some(plan) = crate::plan::of_kind(key[0] as u8) {
        // (a creature made from a file: its parts by their own numbers)
        plan.fills.clone().into()
    } else if build.is_default_shape() {
        Arc::new(fills().clone())
    } else if key[0] == i32::from(crate::creature::SKELETON) {
        // (creatures, slice 3: the skeleton's own step)
        Arc::new(skeleton(&build.shape()))
    } else if key[0] == i32::from(crate::creature::AUTOMATON) {
        // (creatures, slice 4: the automaton's own step)
        Arc::new(automaton(&build.shape()))
    } else if key[0] == i32::from(crate::creature::DOG) {
        // (beasts, slice 1: the dog's own sculpt, one shape for every dog)
        Arc::new(crate::dog::fill())
    } else if key[0] == i32::from(crate::creature::DEER) {
        // (beasts, slice 5: the deer's, the dog's way)
        Arc::new(crate::dog::fill_of(crate::creature::DEER))
    } else {
        Arc::new(generate(&build.shape()))
    };
    let mut made = made.lock().expect("the shapes' lock");
    // (a handful of shapes are kept; past that the oldest are not worth
    // ordering: start again)
    if made.len() >= 64 {
        made.clear();
    }
    made.entry(key).or_insert(f).clone()
}

/// The y of the centre of the lowest row of cells: half a voxel (rounded
/// down to whole mm), so the soles rest on the floor. Cell `c` is centred
/// at `(c.x × V, c.y × V + GRID_Y0, c.z × V)` mm, V = `VOXEL_MM`.
pub const GRID_Y0: i32 = VOXEL_MM / 2;

/// The grid cell centred at a body-space point that is on the grid.
pub fn cell_of(mm: [i32; 3]) -> [i32; 3] {
    let c = [mm[0], mm[1] - GRID_Y0, mm[2]];
    debug_assert!(
        c.iter().all(|v| v % VOXEL_MM == 0),
        "{mm:?} is off the grid"
    );
    c.map(|v| v.div_euclid(VOXEL_MM))
}

/// Every voxel as (part, body-space grid cell, tissue), read back from
/// [`fills`] through the pivots, for tests that look at the whole body.
#[cfg(test)]
pub(crate) fn placed() -> Vec<(PartIx, [i32; 3], Tissue)> {
    let mut out = Vec::new();
    for (ix, f) in fills().iter().enumerate() {
        let ix = ix as PartIx;
        let o = cell_of(body_pivot(ix));
        for &((x, y, z), t) in f {
            let c = [
                o[0] + i32::from(x),
                o[1] + i32::from(y),
                o[2] + i32::from(z),
            ];
            out.push((ix, c, t));
        }
    }
    out
}

type Cell = [i32; 3];

/// A dense box of body-space cells around [`sculpt::BOUNDS_MM`], one cell
/// of margin on every side.
struct Grid {
    lo: Cell,
    dims: [usize; 3],
}

impl Grid {
    fn new() -> Grid {
        let mut lo = [0; 3];
        let mut dims = [0; 3];
        for (a, [min, max]) in sculpt::BOUNDS_MM.into_iter().enumerate() {
            lo[a] = min.div_euclid(VOXEL_MM) - 1;
            dims[a] = (max.div_euclid(VOXEL_MM) + 2 - lo[a] + 1) as usize;
        }
        Grid { lo, dims }
    }

    fn len(&self) -> usize {
        self.dims.iter().product()
    }

    fn index(&self, c: Cell) -> Option<usize> {
        let mut i = 0;
        for ((v, lo), dim) in c.into_iter().zip(self.lo).zip(self.dims) {
            let k = usize::try_from(v - lo).ok().filter(|&k| k < dim)?;
            i = i * dim + k;
        }
        Some(i)
    }

    fn cell(&self, mut i: usize) -> Cell {
        let mut c = [0; 3];
        for a in (0..3).rev() {
            c[a] = self.lo[a] + (i % self.dims[a]) as i32;
            i /= self.dims[a];
        }
        c
    }
}

/// The cell whose centre is nearest a point in mm.
fn nearest(mm: [i32; 3]) -> Cell {
    let at = |v: i32| (f64::from(v) / f64::from(VOXEL_MM)).round() as i32;
    [at(mm[0]), at(mm[1] - GRID_Y0), at(mm[2])]
}

/// A cell's centre in mm.
fn centre_mm(c: Cell) -> [i32; 3] {
    [c[0] * VOXEL_MM, c[1] * VOXEL_MM + GRID_Y0, c[2] * VOXEL_MM]
}

fn centre(c: Cell) -> Point {
    centre_mm(c).map(f64::from)
}

fn around([x, y, z]: Cell) -> [Cell; 6] {
    [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y + 1, z],
        [x, y - 1, z],
        [x, y, z + 1],
        [x, y, z - 1],
    ]
}

fn mirror([x, y, z]: Cell) -> Cell {
    [-x, y, z]
}

/// Distance in mm from `p` to the polyline through `line`.
fn to_line(p: Point, line: &[[i32; 3]]) -> f64 {
    line.windows(2)
        .map(|w| {
            let (a, b) = (sculpt::at(w[0]), sculpt::at(w[1]));
            let ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
            let dot = |u: Point, v: Point| u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
            let t = (dot(pa, ba) / dot(ba, ba)).clamp(0.0, 1.0);
            let d = [pa[0] - ba[0] * t, pa[1] - ba[1] * t, pa[2] - ba[2] * t];
            dot(d, d).sqrt()
        })
        .fold(f64::INFINITY, f64::min)
}

/// A face-connected chain of cells along `line`: the cheapest path from
/// any of `from` to the allowed cell nearest the line's end, through cells
/// near the line (cost grows with the square of the distance from it),
/// never through cells `allowed` rejects.
fn chain(
    grid: &Grid,
    line: &[[i32; 3]],
    from: &[Cell],
    allowed: impl Fn(Cell) -> bool,
) -> Vec<Cell> {
    path(grid, line, from, allowed, |_| 0).unwrap_or_else(|e| panic!("{e}"))
}

/// [`chain`]'s search, with `extra(c)` added to the cost of stepping into
/// `c` (so a path can prefer some cells), and an error in place of the
/// panic when no path reaches the line's end.
fn path(
    grid: &Grid,
    line: &[[i32; 3]],
    from: &[Cell],
    allowed: impl Fn(Cell) -> bool,
    extra: impl Fn(Cell) -> u32,
) -> Result<Vec<Cell>, String> {
    let v = f64::from(VOXEL_MM);
    let reach = (2.5 * v).max(40.0);
    let near = |c: Cell| to_line(centre(c), line);
    let free = |c: Cell| grid.index(c).is_some() && allowed(c) && near(c) <= reach;
    let end = sculpt::at(line[line.len() - 1]);
    let target = nearest(line[line.len() - 1]);
    let span = (reach / v).ceil() as i32 + 1;
    let mut best: Option<(i64, Cell)> = None;
    for dx in -span..=span {
        for dy in -span..=span {
            for dz in -span..=span {
                let c = [target[0] + dx, target[1] + dy, target[2] + dz];
                if free(c) {
                    let p = centre(c);
                    let d2 = (0..3)
                        .map(|a| (p[a] - end[a]) * (p[a] - end[a]))
                        .sum::<f64>() as i64;
                    if best.is_none_or(|b| (d2, c) < b) {
                        best = Some((d2, c));
                    }
                }
            }
        }
    }
    let target = best.ok_or_else(|| format!("no free cell near the end of {line:?}"))?.1;

    let mut cost = vec![u32::MAX; grid.len()];
    let mut came = vec![usize::MAX; grid.len()];
    let mut heap = BinaryHeap::new();
    for &c in from {
        let i = grid.index(c).expect("chain sources are on the grid");
        cost[i] = 0;
        heap.push(Reverse((0, i)));
    }
    while let Some(Reverse((k, i))) = heap.pop() {
        if k > cost[i] {
            continue;
        }
        let c = grid.cell(i);
        if c == target {
            let mut out = vec![c];
            let mut j = i;
            while came[j] != usize::MAX {
                j = came[j];
                out.push(grid.cell(j));
            }
            out.reverse();
            return Ok(out);
        }
        for n in around(c) {
            if !free(n) {
                continue;
            }
            let j = grid.index(n).expect("free cells are on the grid");
            let off = near(n) / v;
            let step = 16 + (16.0 * off * off) as u32 + extra(n);
            if k + step < cost[j] {
                cost[j] = k + step;
                came[j] = i;
                heap.push(Reverse((k + step, j)));
            }
        }
    }
    let reached = (0..grid.len())
        .filter(|&i| cost[i] != u32::MAX)
        .map(|i| centre_mm(grid.cell(i)))
        .min_by_key(|c| {
            let e = centre_mm(target);
            (0..3).map(|a| (c[a] - e[a]) * (c[a] - e[a])).sum::<i32>()
        });
    Err(format!(
        "no chain along {line:?}: got as far as {reached:?}, not {:?}",
        centre_mm(target)
    ))
}

/// Marks `cells` and their mirror images.
fn mark_mirrored(grid: &Grid, set: &mut [bool], cells: &[Cell]) {
    for &c in cells {
        for c in [c, mirror(c)] {
            set[grid.index(c).expect("chains stay on the grid")] = true;
        }
    }
}

fn generate(shape: &sculpt::Shape) -> [Fill; 16] {
    let mut fills = sculpted(shape);
    set_eyes(&mut fills[crate::anatomy::HEAD as usize]);
    fills
}

/// (creatures, slice 3) The skeleton's fill (design 7.2): the human body
/// of `shape` passed through the skeleton's step. It keeps the bone (every
/// cell the sculpt's bone holds, `sculpt::bone_of`, at any depth, and the
/// bone chains) and the eyes, the lights in its sockets (the orbit behind
/// each stays bone, so each touches its skull); it drops the skin, fat,
/// muscle, nerve, organs and arteries, so the skull is empty; it lays the
/// core (`sculpt::core`, the Brain slot) behind the ribs, touching the
/// spine; and it bridges every gap the human's bones leave at a joint with
/// a line of bone one voxel thick through where the body's flesh was, the
/// shortest, mirrored, until every bone is face-joined to the core.
fn skeleton(shape: &sculpt::Shape) -> [Fill; 16] {
    use std::collections::{BTreeMap, BTreeSet};
    let human = generate(shape);
    // the human body, by body-space cell
    let mut flesh: BTreeMap<Cell, PartIx> = BTreeMap::new();
    let mut kept: BTreeMap<Cell, (PartIx, Tissue)> = BTreeMap::new();
    for (ix, fill) in human.iter().enumerate() {
        let part = ix as PartIx;
        let o = cell_of(body_pivot(part));
        for &((x, y, z), t) in fill {
            let c = [o[0] + i32::from(x), o[1] + i32::from(y), o[2] + i32::from(z)];
            flesh.insert(c, part);
            let p = centre(c);
            if matches!(t, Tissue::EyeLeft | Tissue::EyeRight) {
                kept.insert(c, (part, t));
            } else if t == Tissue::Bone || sculpt::bone_of(p, shape) <= 0.0 {
                kept.insert(c, (part, Tissue::Bone));
            } else if sculpt::core(p) {
                kept.insert(c, (part, Tissue::Brain));
            }
        }
    }
    // the bridges: while some bone is not joined to the core, the shortest
    // line through the flesh from the first such piece to what is joined,
    // and its mirror
    let conducts = |kept: &BTreeMap<Cell, (PartIx, Tissue)>, c: &Cell| {
        kept.get(c).is_some_and(|(_, t)| matches!(t, Tissue::Bone | Tissue::Brain))
    };
    loop {
        // what the core reaches
        let mut joined: BTreeSet<Cell> = BTreeSet::new();
        let mut queue: VecDeque<Cell> =
            kept.iter().filter(|(_, (_, t))| *t == Tissue::Brain).map(|(c, _)| *c).collect();
        joined.extend(queue.iter().copied());
        while let Some(c) = queue.pop_front() {
            for n in around(c) {
                if conducts(&kept, &n) && joined.insert(n) {
                    queue.push_back(n);
                }
            }
        }
        if !kept.iter().any(|(c, (_, t))| *t == Tissue::Bone && !joined.contains(c)) {
            break;
        }
        // breadth first from what is joined, through the flesh, to the
        // nearest bone that is not (so the narrowest gap is bridged first:
        // a joint's, never a long way round)
        let mut from: BTreeMap<Cell, Cell> = BTreeMap::new();
        let mut queue: VecDeque<Cell> = joined.iter().copied().collect();
        let mut end = None;
        'search: while let Some(c) = queue.pop_front() {
            for n in around(c) {
                // (never through an eye: a light stays a light)
                let eye = kept.get(&n).is_some_and(|(_, t)| matches!(t, Tissue::EyeLeft | Tissue::EyeRight));
                if joined.contains(&n) || from.contains_key(&n) || !flesh.contains_key(&n) || eye {
                    continue;
                }
                from.insert(n, c);
                if conducts(&kept, &n) {
                    end = Some(n);
                    break 'search;
                }
                queue.push_back(n);
            }
        }
        let end = end.expect("every bone can be joined to the core through the body");
        let mut c = from[&end];
        while !joined.contains(&c) {
            for m in [c, mirror(c)] {
                if !conducts(&kept, &m) {
                    let part = flesh.get(&m).copied().unwrap_or_else(|| part_at(m));
                    kept.insert(m, (part, Tissue::Bone));
                }
            }
            c = from[&c];
        }
    }
    let mut fills: [Fill; 16] = Default::default();
    for (c, (part, t)) in kept {
        let o = cell_of(body_pivot(part));
        fills[part as usize].push((((c[0] - o[0]) as i16, (c[1] - o[1]) as i16, (c[2] - o[2]) as i16), t));
    }
    for f in &mut fills {
        f.sort();
    }
    fills
}

/// (creatures, slice 4) The automaton's fill (design 8.2, 3.4): the human
/// body of `shape` passed through the automaton's step. Its skin and fat
/// go; the gut's organs are relabelled back to Gut (its gear train has no
/// organs); the fat laid behind each eye (where its orbit was) becomes
/// works (Muscle), so each lens stays seated in the head. The slots keep
/// their places: the frame is the bone, the works the muscle, the linkage
/// the nerve, the core the brain (in its head), the pump the heart, the
/// tank the lungs, the lines the arteries.
///
/// (creatures 6) `shape` is the doll's (`sculpt::DOLL`); its ball joints
/// (`sculpt::DOLL_BALLS`) are frame to their surface, skin and all, and
/// so is the skin over a line or the linkage where it leaves a ball.
fn automaton(shape: &sculpt::Shape) -> [Fill; 16] {
    let mut fills = generate(shape);
    let head = crate::anatomy::HEAD as usize;
    let eyes: Vec<(i16, i16, i16)> = fills[head]
        .iter()
        .filter(|(_, t)| matches!(t, Tissue::EyeLeft | Tissue::EyeRight))
        .map(|(c, _)| *c)
        .collect();
    let by_eye = |c: &(i16, i16, i16)| eyes.iter().any(|e| (e.0 - c.0).abs() + (e.1 - c.1).abs() + (e.2 - c.2).abs() <= 1);
    // (creatures 6: the skin over a ball's lines and linkage, where they
    // pass through it to the limb, is kept as frame, so none is bare)
    let body_cell = |ix: usize, c: &(i16, i16, i16)| {
        let o = cell_of(body_pivot(ix as PartIx));
        [o[0] + i32::from(c.0), o[1] + i32::from(c.1), o[2] + i32::from(c.2)]
    };
    let mut lines: std::collections::HashSet<Cell> = std::collections::HashSet::new();
    for (ix, f) in fills.iter().enumerate() {
        for (c, t) in f {
            if matches!(t, Tissue::Nerve | Tissue::Artery) && doll_ball_at(ix as PartIx, [c.0, c.1, c.2].map(i32::from)) {
                lines.insert(body_cell(ix, c));
            }
        }
    }
    let collar = |ix: usize, c: &(i16, i16, i16)| around(body_cell(ix, c)).iter().any(|n| lines.contains(n));
    for (ix, f) in fills.iter_mut().enumerate() {
        // (a part that is only skin and fat, the fingers: all of it frame)
        if f.iter().all(|(_, t)| matches!(t, Tissue::Skin | Tissue::Fat)) {
            for (_, t) in f.iter_mut() {
                *t = Tissue::Bone;
            }
            continue;
        }
        // (creatures 6: its ball joints are frame to their surface, skin
        // and all, so each stands bare and whole between two plates)
        let ball = |c: &(i16, i16, i16)| doll_ball_at(ix as PartIx, [c.0, c.1, c.2].map(i32::from));
        f.retain_mut(|(c, t)| match *t {
            Tissue::Skin | Tissue::Fat | Tissue::Muscle if ball(c) || collar(ix, c) => {
                *t = Tissue::Bone;
                true
            }
            Tissue::Skin => false,
            Tissue::Fat if ix == head && by_eye(c) => {
                *t = Tissue::Muscle;
                true
            }
            Tissue::Fat => false,
            Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen => {
                *t = Tissue::Gut;
                true
            }
            _ => true,
        });
    }
    fills
}

/// (creatures 6) Whether part `part`'s cell `c` (its own frame) lies in
/// one of the automaton's ball joints (`sculpt::DOLL_BALLS`).
pub fn doll_ball_at(part: PartIx, c: [i32; 3]) -> bool {
    let o = cell_of(body_pivot(part));
    sculpt::doll_ball(centre([o[0] + c[0], o[1] + c[1], o[2] + c[2]]))
}

/// (creatures 6) Whether part `part`'s cell `c` (its own frame) lies
/// inside the automaton's doll (`sculpt::DOLL`'s skin).
pub fn doll_inside(part: PartIx, c: [i32; 3]) -> bool {
    let o = cell_of(body_pivot(part));
    let shape = sculpt::Shape { form: sculpt::DOLL, ..sculpt::Shape::DEFAULT };
    sculpt::skin_of(centre([o[0] + c[0], o[1] + c[1], o[2] + c[2]]), &shape) <= 0.0
}

/// The body as sculpted, with its arteries, before the eyes are set in the
/// face.
fn sculpted(shape: &sculpt::Shape) -> [Fill; 16] {
    sculpted_with(shape, true)
}

/// The organ a gut cell centred at `p` (body space, mm) is (blood, slice
/// 4): the liver the upper belly on the body's right (x < 0), the spleen a
/// small piece at the upper left and back, the stomach the rest of the
/// upper belly, the intestines everything below (the lower belly and the
/// bowl of the pelvis). One-sided: the liver and the spleen are not
/// mirrored. Creature hook: a creature's organs would be laid here.
pub fn organ_at(p: Point) -> Tissue {
    let [x, y, z] = p;
    if y >= 1100.0 && x < -10.0 {
        Tissue::Liver
    } else if y >= 1060.0 && x > 40.0 && z <= 0.0 {
        Tissue::Spleen
    } else if y >= 1080.0 {
        Tissue::Stomach
    } else {
        Tissue::Intestine
    }
}

/// The extra cost of a run's step into a cell that is not Muscle (the
/// chains' step is 16 plus 16 per square voxel off the line): a run keeps
/// to the muscle when there is muscle near its line.
const ARTERY_OFF_MUSCLE: u32 = 40;

/// Lays the arteries ([`sculpt::TRUNK_ARTERY`] and the rest) into the
/// tissues of a sculpted body: each run is the cheapest face-connected path
/// along its line through the body's inner cells (not skin, brain, eyes or
/// the head), a Muscle cell cheapest; the Muscle cells on it become Artery,
/// and a thick run also takes one Muscle neighbour of each. Nothing else
/// changes: no cell is made solid and no other tissue is relabelled, so a
/// blow carves the body exactly as before (an artery is Muscle's material
/// and density). Left and right are mirrored; the trunk's run keeps to the
/// midline. A run with no path (a body shaped far from the default) is
/// left out. Returns the runs laid, for the tests.
fn lay_arteries(grid: &Grid, tissue: &mut [Option<Tissue>]) -> Vec<(&'static str, Vec<Cell>)> {
    use crate::anatomy::HEAD;
    let n = grid.len();
    let at = |tissue: &[Option<Tissue>], c: Cell| grid.index(c).and_then(|i| tissue[i]);
    let mut artery = vec![false; n];
    let mut laid = Vec::new();
    // (name, line, thick, starts from the end of run k)
    let runs: [(&str, &[[i32; 3]], bool, Option<usize>); 6] = [
        ("trunk", &sculpt::TRUNK_ARTERY, false, None),
        ("neck", &sculpt::NECK_ARTERY, true, None),
        ("thigh", &sculpt::THIGH_ARTERY, true, Some(0)),
        ("shin", &sculpt::SHIN_ARTERY, false, Some(2)),
        ("upper-arm", &sculpt::UPPER_ARM_ARTERY, true, None),
        ("forearm", &sculpt::FOREARM_ARTERY, false, Some(4)),
    ];
    let mut paths: Vec<Option<Vec<Cell>>> = Vec::new();
    for (name, line, thick, after) in runs {
        let midline = name == "trunk";
        let inner = |c: Cell| {
            (if midline { c[0] == 0 } else { c[0] > 0 })
                && part_at(c) != HEAD
                && at(tissue, c).is_some_and(|t| {
                    !matches!(
                        t,
                        Tissue::Skin | Tissue::Brain | Tissue::EyeLeft | Tissue::EyeRight | Tissue::Armor
                    )
                })
        };
        let muscle = |c: Cell| at(tissue, c) == Some(Tissue::Muscle);
        let from = match after.and_then(|k| paths[k].as_ref()) {
            Some(p) => vec![*p.last().expect("a laid run has cells")],
            None => vec![nearest(line[0])],
        };
        let found = path(grid, line, &from, inner, |c| if muscle(c) { 0 } else { ARTERY_OFF_MUSCLE }).ok();
        if let Some(p) = &found {
            let mut mine: Vec<Cell> = p.iter().copied().filter(|&c| muscle(c)).collect();
            if thick {
                let near = |c: Cell| to_line(centre(c), line);
                let mut more = Vec::new();
                for &c in &mine {
                    let side = around(c)
                        .into_iter()
                        .filter(|&m| inner(m) && muscle(m) && !mine.contains(&m) && !more.contains(&m))
                        .min_by(|a, b| near(*a).total_cmp(&near(*b)).then(a.cmp(b)));
                    more.extend(side);
                }
                mine.extend(more);
            }
            mark_mirrored(grid, &mut artery, &mine);
            laid.push((name, mine));
        }
        paths.push(found);
    }
    for i in 0..n {
        if artery[i] {
            debug_assert_eq!(tissue[i], Some(Tissue::Muscle), "an artery relabels muscle");
            tissue[i] = Some(Tissue::Artery);
        }
    }
    laid
}

/// The tendons (cords), left side: (name, part, lowest and highest cell
/// centre y in mm, behind the bone only). Each takes every Muscle
/// cell of its part in that band: the wrist's flexors in the lower
/// forearm, the hamstring behind the knee, the heel cord (Achilles) in the
/// back of the heel. At 20 mm a joint has no soft cell beside its bone,
/// so the ligaments are these same cords: one per part, so a part's
/// `tendon_ok` is one cord's.
pub const TENDONS: [(&str, PartIx, i32, i32, bool); 3] = [
    ("wrist", crate::anatomy::LOWER_LEFT_ARM, 0, 1040, false),
    ("hamstring", crate::anatomy::LEFT_LEG, 440, 620, true),
    ("heel", crate::anatomy::LEFT_FOOT, 0, 110, true),
];

/// Lays the cords into a sculpted body's tissues (cords): each tendon
/// ([`TENDONS`]) takes the Muscle cells of its band, and the
/// feeling nerve (Sense) runs beside each limb's nerve, one Muscle
/// neighbour of each limb Nerve cell. Like the arteries they only relabel
/// Muscle: nothing is made solid and each weighs as the muscle it was, so
/// the body's shape and weight are as before (only how hard it cuts and
/// what a cut does differ). Left and right are mirrored. Returns the cells laid by name, for the tests.
fn lay_cords(grid: &Grid, tissue: &mut [Option<Tissue>]) -> Vec<(&'static str, Vec<Cell>)> {
    use crate::anatomy::{HEAD, HIPS, NECK, TORSO};
    let n = grid.len();
    let at = |tissue: &[Option<Tissue>], c: Cell| grid.index(c).and_then(|i| tissue[i]);
    let soft = |t: Option<Tissue>| t == Some(Tissue::Muscle);
    let mut laid = Vec::new();
    let mut tendon = vec![false; n];
    for (name, part, lo, hi, behind) in TENDONS {
        let mine: Vec<Cell> = (0..n)
            .map(|i| grid.cell(i))
            .filter(|&c| {
                let y = centre_mm(c)[1];
                c[0] > 0 && part_at(c) == part && (lo..=hi).contains(&y) && (!behind || c[2] < 0) && soft(at(tissue, c))
            })
            .collect();
        mark_mirrored(grid, &mut tendon, &mine);
        laid.push((name, mine));
    }
    for i in 0..n {
        if tendon[i] {
            tissue[i] = Some(Tissue::Tendon);
        }
    }
    let mut sense = vec![false; n];
    let mut mine = Vec::new();
    for i in 0..n {
        let c = grid.cell(i);
        if c[0] <= 0 || tissue[i] != Some(Tissue::Nerve) || matches!(part_at(c), HEAD | NECK | TORSO | HIPS) {
            continue;
        }
        // the first soft neighbour, outward (+x) first, then behind, in
        // front, below and above
        let order = [[1, 0, 0], [0, 0, -1], [0, 0, 1], [0, -1, 0], [0, 1, 0], [-1, 0, 0]];
        if let Some(m) = order
            .iter()
            .map(|d| [c[0] + d[0], c[1] + d[1], c[2] + d[2]])
            .find(|&m| part_at(m) == part_at(c) && soft(at(tissue, m)) && !mine.contains(&m))
        {
            mine.push(m);
        }
    }
    mark_mirrored(grid, &mut sense, &mine);
    for i in 0..n {
        if sense[i] {
            tissue[i] = Some(Tissue::Sense);
        }
    }
    laid.push(("sense", mine));
    laid
}

/// The body as sculpted, before the eyes are set in the face; with its
/// arteries when `arteries`.
fn sculpted_with(shape: &sculpt::Shape, arteries: bool) -> [Fill; 16] {
    use crate::anatomy::HEAD;
    let grid = Grid::new();
    let n = grid.len();
    let sdf: Vec<f64> = (0..n).map(|i| sculpt::skin_of(centre(grid.cell(i)), shape)).collect();
    let mut solid: Vec<bool> = sdf.iter().map(|&d| d <= 0.0).collect();

    // a cell may be forced solid only within half a voxel of the skin; a
    // chain may only pass where it and all six neighbours could be solid,
    // so it is always buried without bulging the surface
    let half = f64::from(VOXEL_MM) / 2.0;
    let forcible = |c: Cell| c[1] >= 0 && grid.index(c).is_some_and(|i| sdf[i] <= half);
    let buriable = |c: Cell| forcible(c) && around(c).into_iter().all(forcible);
    let behind = |c: Cell| [c[0], c[1], c[2] - 1];

    // nerves first; the bone chains then go round them, so both stay
    // whole through the narrow wrist
    let mut nerve = vec![false; n];
    // the cord, with room behind every cell for a shield of bone
    let cord = chain(&grid, &sculpt::CORD, &[nearest(sculpt::CORD[0])], |c| {
        c[0] == 0 && buriable(c) && buriable(behind(c))
    });
    mark_mirrored(&grid, &mut nerve, &cord);
    for line in [&sculpt::ARM_NERVE[..], &sculpt::LEG_NERVE[..]] {
        let branch = chain(&grid, line, &cord, buriable);
        mark_mirrored(&grid, &mut nerve, &branch);
    }
    let mut bone = vec![false; n];
    for line in [&sculpt::ARM_BONE[..], &sculpt::LEG_BONE[..]] {
        let start = [nearest(line[0])];
        let path = chain(&grid, line, &start, |c| {
            buriable(c) && !grid.index(c).is_some_and(|i| nerve[i])
        });
        mark_mirrored(&grid, &mut bone, &path);
    }
    // the spine shields the cord: bone right behind every midline nerve
    // cell below the skull, so no graze across the back reaches the cord
    for i in 0..n {
        let c = grid.cell(i);
        if nerve[i] && c[0] == 0 && part_at(c) != HEAD {
            let b = grid
                .index(behind(c))
                .expect("the cord stays inside the grid");
            if !nerve[b] {
                bone[b] = true;
            }
        }
    }

    // every chain cell gets all six neighbours, so it is never on the skin
    for i in 0..n {
        if bone[i] || nerve[i] {
            let c = grid.cell(i);
            for m in std::iter::once(c).chain(around(c)) {
                if forcible(m) {
                    solid[grid.index(m).expect("forcible cells are on the grid")] = true;
                }
            }
        }
    }
    fill_pits(&grid, &mut solid);
    let depth = depths(&grid, &solid);

    let mut tissue: Vec<Option<Tissue>> = vec![None; n];
    for i in (0..n).filter(|&i| solid[i]) {
        let c = grid.cell(i);
        let d = depth[i];
        tissue[i] = Some(if nerve[i] && d > 0 {
            Tissue::Nerve
        } else {
            tissue_at(part_at(c), d, centre(c), bone[i], shape)
        });
    }
    if arteries {
        lay_arteries(&grid, &mut tissue);
        // (slice 4: and the gut's organs, laid with them)
        for i in 0..n {
            if tissue[i] == Some(Tissue::Gut) {
                tissue[i] = Some(organ_at(centre(grid.cell(i))));
            }
        }
        // (cords: the tendons and the feeling nerve, laid with them)
        lay_cords(&grid, &mut tissue);
    }

    let mut fills: [Fill; 16] = Default::default();
    for i in (0..n).filter(|&i| solid[i]) {
        let c = grid.cell(i);
        let part = part_at(c);
        let tissue = tissue[i].expect("a solid cell has a tissue");
        let o = cell_of(body_pivot(part));
        let local = [0, 1, 2].map(|a| {
            let v = c[a] - o[a];
            assert!(
                i8::try_from(v).is_ok(),
                "{} voxel coordinate {v} does not fit the wire's i8",
                anatomy::PARTS[part as usize].id
            );
            v as i16
        });
        fills[part as usize].push(((local[0], local[1], local[2]), tissue));
    }
    for f in &mut fills {
        f.sort();
    }
    fills
}

/// Fills every one-voxel pit (an empty cell walled on five or six sides,
/// such as a crease in the armpit), until none is left.
fn fill_pits(grid: &Grid, solid: &mut [bool]) {
    let walled = |solid: &[bool], c: Cell| {
        around(c)
            .into_iter()
            .filter(|&m| grid.index(m).is_some_and(|j| solid[j]))
            .count()
    };
    loop {
        let pits: Vec<usize> = (0..solid.len())
            .filter(|&i| !solid[i] && grid.cell(i)[1] >= 0 && walled(solid, grid.cell(i)) >= 5)
            .collect();
        if pits.is_empty() {
            return;
        }
        for i in pits {
            solid[i] = true;
        }
    }
}

/// Steps from each solid cell to the outside, minus one: 0 for a cell with
/// a missing face-neighbour. Measured in body space, across parts.
fn depths(grid: &Grid, solid: &[bool]) -> Vec<u32> {
    let mut depth = vec![u32::MAX; solid.len()];
    let mut queue: VecDeque<usize> = (0..solid.len()).filter(|&i| !solid[i]).collect();
    for &i in &queue {
        depth[i] = 0;
    }
    while let Some(i) = queue.pop_front() {
        for m in around(grid.cell(i)) {
            if let Some(j) = grid.index(m)
                && solid[j]
                && depth[j] == u32::MAX
            {
                depth[j] = if solid[i] { depth[i] + 1 } else { 0 };
                queue.push_back(j);
            }
        }
    }
    depth
}

// Region sizes for the part division, in mm.
/// The ball of voxels around a shoulder pivot that moves with the arm.
const SHOULDER_BALL: i32 = 62;
/// Above the shoulder pivot, everything at least this far out is arm (the
/// deltoid's cap, outside the trapezius).
const TRAPEZIUS_X: i32 = 150;
/// The ball around a hip pivot that moves with the leg; below the hip
/// pivot by more than a quarter of it, everything off the midline is leg,
/// and so is everything outside the hip pivot up to the ball's top.
const HIP_BALL: i32 = 72;
/// The armpit: below the shoulder pivot, cells at least this far out
/// (|x|, by height y) belong to the arm. Linear between the points. The
/// arm hangs against the lats just under the armpit; the line runs
/// between them.
const ARMPIT: [(i32, i32); 5] = [
    (1390, 150),
    (1310, 154),
    (1250, 176),
    (1150, 180),
    (1000, 196),
];
/// The neck is a column of this radius about this z; outside it, above
/// the neck pivot, is the torso (the trapezius).
const NECK_RADIUS: i32 = 80;
const NECK_Z: i32 = -4;
/// The skull-base cut leans: forward of the head pivot it drops by this
/// many mm per mm of z, so the jaw is head and the throat is neck.
const JAW_SLOPE: f64 = 0.5;

fn armpit_x(y: i32) -> i32 {
    let (top, bottom) = (ARMPIT[0], ARMPIT[ARMPIT.len() - 1]);
    if y >= top.0 {
        return top.1;
    }
    if y <= bottom.0 {
        return bottom.1;
    }
    let w = ARMPIT
        .windows(2)
        .find(|w| (w[1].0..=w[0].0).contains(&y))
        .expect("y is within the armpit's range");
    let ((y0, x0), (y1, x1)) = (w[0], w[1]);
    x0 + (x1 - x0) * (y0 - y) / (y0 - y1)
}

/// The part a body-space cell belongs to: by side and joint planes.
/// Arms first (a ball around the shoulder pivot; out past the trapezius
/// above it; out past the armpit below it), then legs (a ball around the
/// hip pivot; outside the hip pivot up to the ball's top; off the midline
/// below it), then head, neck, torso and hips by height. Along a limb the
/// cut is the horizontal plane through each joint pivot; the pivot's own
/// row goes to the lower part. Each part comes out as one piece
/// (`every_part_is_one_piece`).
fn part_at(c: Cell) -> PartIx {
    use crate::anatomy::{
        HEAD, HIPS, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM,
        NECK, RIGHT_FINGERS, RIGHT_FOOT, RIGHT_HAND, RIGHT_LEG, TORSO, UPPER_LEFT_ARM,
        UPPER_RIGHT_ARM,
    };
    let [x, y, z] = centre_mm(c);
    let q = [x.abs(), y, z];
    let side = |l: PartIx, r: PartIx| if x > 0 { l } else { r };
    let below = |ix: PartIx| y <= body_pivot(ix)[1];
    let within = |ix: PartIx, r: i32| {
        let p = body_pivot(ix);
        (0..3).map(|a| (q[a] - p[a]).pow(2)).sum::<i32>() <= r * r
    };
    if x != 0 {
        let shoulder = body_pivot(UPPER_LEFT_ARM);
        let arm = if y < shoulder[1] {
            q[0] >= armpit_x(y)
        } else {
            q[0] >= TRAPEZIUS_X
        };
        if arm || within(UPPER_LEFT_ARM, SHOULDER_BALL) {
            return if below(LEFT_FINGERS) {
                side(LEFT_FINGERS, RIGHT_FINGERS)
            } else if below(LEFT_HAND) {
                side(LEFT_HAND, RIGHT_HAND)
            } else if below(LOWER_LEFT_ARM) {
                side(LOWER_LEFT_ARM, LOWER_RIGHT_ARM)
            } else {
                side(UPPER_LEFT_ARM, UPPER_RIGHT_ARM)
            };
        }
        let hip = body_pivot(LEFT_LEG);
        let outside = q[0] >= hip[0] && y <= hip[1] + HIP_BALL;
        if outside || within(LEFT_LEG, HIP_BALL) || y <= hip[1] - HIP_BALL / 4 {
            return if below(LEFT_FOOT) {
                side(LEFT_FOOT, RIGHT_FOOT)
            } else {
                side(LEFT_LEG, RIGHT_LEG)
            };
        }
    }
    let head = body_pivot(HEAD);
    if f64::from(y - head[1]) >= -JAW_SLOPE * f64::from(z - head[2]) {
        HEAD
    } else if y >= body_pivot(NECK)[1] && x * x + (z - NECK_Z).pow(2) <= NECK_RADIUS.pow(2) {
        NECK
    } else if y >= body_pivot(TORSO)[1] {
        TORSO
    } else {
        HIPS
    }
}

/// The tissue of a cell that is not on a nerve chain, from its part, its
/// depth (0 = skin) and its centre; `on_bone_chain` for bone chain cells.
/// Skin outside; the bone chains (limb bones and the cord's shield); one
/// layer of Fat under the skin in the torso and hips (the default body's:
/// [`fat_layers`] for others); then Bone, organs (each only in its own
/// part) and Muscle.
fn tissue_at(part: PartIx, depth: u32, p: Point, on_bone_chain: bool, shape: &sculpt::Shape) -> Tissue {
    use crate::anatomy::{
        HEAD, HIPS, LEFT_LEG, RIGHT_LEG, TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
    };
    let trunk = part == TORSO || part == HIPS;
    let limb = matches!(part, LEFT_LEG | RIGHT_LEG | UPPER_LEFT_ARM | UPPER_RIGHT_ARM);
    let (in_trunk, in_limbs) = fat_layers(shape);
    if depth == 0 {
        Tissue::Skin
    } else if on_bone_chain {
        Tissue::Bone
    } else if (trunk && depth <= in_trunk) || (limb && depth <= in_limbs) {
        Tissue::Fat
    } else if sculpt::bone_of(p, shape) <= 0.0 {
        Tissue::Bone
    } else if part == HEAD && sculpt::brain(p) {
        Tissue::Brain
    } else if part == TORSO && sculpt::heart(p) {
        Tissue::Heart
    } else if part == TORSO && sculpt::lung(p) {
        Tissue::Lung
    } else if trunk && sculpt::gut(p) {
        Tissue::Gut
    } else if part == TORSO && sculpt::breast(p, shape) {
        // (creatures 1a: a woman's breast is fat under the skin)
        Tissue::Fat
    } else {
        Tissue::Muscle
    }
}

/// How many layers of Fat lie under the skin, in the trunk and in the
/// thighs and upper arms, for `shape`: the default body's one and none;
/// the trunk's the fat figure rounded (none on a gaunt body, two on a
/// soft one), the limbs' one for each half unit of fat past the default.
pub fn fat_layers(shape: &sculpt::Shape) -> (u32, u32) {
    let trunk = shape.fat.max(0.0).round() as u32;
    let limbs = ((shape.fat - 1.0) * 2.0).max(0.0).floor() as u32;
    (trunk, limbs)
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet, VecDeque};

    use super::*;
    use crate::anatomy::{PARTS, part_ix};
    use crate::schema::PartIx;

    type Cell = [i32; 3];

    /// The body keyed by body-space cell (the last part wins on overlap;
    /// `parts_tile_the_body` checks there is none).
    fn body() -> BTreeMap<Cell, (PartIx, Tissue)> {
        placed().into_iter().map(|(p, c, t)| (c, (p, t))).collect()
    }

    fn around([x, y, z]: Cell) -> [Cell; 6] {
        [
            [x + 1, y, z],
            [x - 1, y, z],
            [x, y + 1, z],
            [x, y - 1, z],
            [x, y, z + 1],
            [x, y, z - 1],
        ]
    }

    fn ix(id: &str) -> PartIx {
        part_ix(id).unwrap()
    }

    fn has(part: &str, tissue: Tissue) -> bool {
        fills()[ix(part) as usize].iter().any(|(_, t)| *t == tissue)
    }

    fn count(tissue: Tissue) -> usize {
        placed().iter().filter(|(_, _, t)| *t == tissue).count()
    }

    #[test]
    fn fills_are_deterministic_and_sorted() {
        let first = fills();
        assert_eq!(first, fills());
        for (p, f) in PARTS.iter().zip(first) {
            let mut sorted = f.clone();
            sorted.sort();
            sorted.dedup_by_key(|(c, _)| *c);
            assert_eq!(f, &sorted, "{} is sorted with unique coordinates", p.id);
        }
    }

    #[test]
    fn parts_tile_the_body() {
        let mut owner: BTreeMap<Cell, PartIx> = BTreeMap::new();
        for (p, c, _) in placed() {
            if let Some(q) = owner.insert(c, p) {
                panic!(
                    "cell {c:?} is in both {} and {}",
                    PARTS[q as usize].id, PARTS[p as usize].id
                );
            }
        }
        for (i, p) in PARTS.iter().enumerate() {
            assert!(
                owner.values().any(|&q| q as usize == i),
                "{} has no voxels",
                p.id
            );
        }
    }

    #[test]
    fn body_is_one_piece() {
        let body = body();
        let start = *body.keys().next().unwrap();
        let mut seen = BTreeSet::from([start]);
        let mut queue = VecDeque::from([start]);
        while let Some(c) = queue.pop_front() {
            for n in around(c) {
                if body.contains_key(&n) && seen.insert(n) {
                    queue.push_back(n);
                }
            }
        }
        assert_eq!(seen.len(), body.len(), "face-connected component sizes");
    }

    #[test]
    fn surface_is_skin_except_the_eyes() {
        let body = body();
        let mut skin = 0;
        let mut eyes = 0;
        for (&c, &(p, t)) in &body {
            let surface = around(c).iter().any(|n| !body.contains_key(n));
            let eye = crate::schema::eye_of(t).is_some();
            assert_eq!(
                surface,
                t == Tissue::Skin || eye,
                "{} cell {c:?} is {t:?}, surface: {surface}",
                PARTS[p as usize].id
            );
            skin += usize::from(surface && !eye);
            eyes += usize::from(eye);
        }
        assert!(skin > 0 && skin < body.len());
        assert_eq!(eyes, 4);
    }

    #[test]
    fn every_part_is_one_piece() {
        let body = body();
        for (i, p) in PARTS.iter().enumerate() {
            let mine: BTreeSet<Cell> = body
                .iter()
                .filter(|(_, (q, _))| *q as usize == i)
                .map(|(c, _)| *c)
                .collect();
            let mut sizes = Vec::new();
            let mut seen: BTreeSet<Cell> = BTreeSet::new();
            for &start in &mine {
                if !seen.insert(start) {
                    continue;
                }
                let mut queue = VecDeque::from([start]);
                let mut size = 0;
                while let Some(c) = queue.pop_front() {
                    size += 1;
                    for n in around(c) {
                        if mine.contains(&n) && seen.insert(n) {
                            queue.push_back(n);
                        }
                    }
                }
                sizes.push((size, start));
            }
            sizes.sort_unstable_by(|a, b| b.cmp(a));
            assert_eq!(
                sizes.len(),
                1,
                "{} has components (size, a cell) {sizes:?}",
                p.id
            );
        }
    }

    #[test]
    fn cord_is_shielded_by_bone() {
        let body = body();
        let trunk = [ix("neck"), ix("torso"), ix("hips")];
        let mut checked = 0;
        for (&[x, y, z], &(p, t)) in &body {
            if x != 0 || t != Tissue::Nerve || !trunk.contains(&p) {
                continue;
            }
            checked += 1;
            let shielded = (1..)
                .map(|k| body.get(&[x, y, z - k]))
                .take_while(Option::is_some)
                .any(|v| v.is_some_and(|(_, t)| *t == Tissue::Bone));
            assert!(
                shielded,
                "{} cord at {:?} has no bone behind it",
                PARTS[p as usize].id,
                [x, y, z]
            );
        }
        assert!(checked > 0, "there is a cord");
    }

    /// The part on the other side: left <-> right, central parts unchanged.
    fn mirror_part(p: PartIx) -> PartIx {
        let id = PARTS[p as usize].id;
        let other = if id.contains("left") {
            id.replace("left", "right")
        } else {
            id.replace("right", "left")
        };
        ix(&other)
    }

    /// The tissue on the other side: the left eye <-> the right eye; the
    /// gut's organs (slice 4: the liver and spleen one-sided) as the gut
    /// they were carved from.
    fn mirror_tissue(t: Tissue) -> Tissue {
        match t {
            Tissue::EyeLeft => Tissue::EyeRight,
            Tissue::EyeRight => Tissue::EyeLeft,
            t => as_gut(t),
        }
    }

    /// A gut organ (slice 4) read as the gut cell it was carved from.
    fn as_gut(t: Tissue) -> Tissue {
        match t {
            Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen => Tissue::Gut,
            t => t,
        }
    }

    #[test]
    fn mirror_symmetry() {
        let body = body();
        for (&[x, y, z], &(p, t)) in &body {
            let other = body.get(&[-x, y, z]);
            assert_eq!(
                other.map(|(q, u)| (*q, as_gut(*u))).as_ref(),
                Some(&(mirror_part(p), mirror_tissue(t))),
                "{} {t:?} at {:?} has no mirror image",
                PARTS[p as usize].id,
                [x, y, z]
            );
        }
    }

    #[test]
    fn nerve_reaches_the_brain() {
        let body = body();
        let conducts = |c: &Cell| {
            body.get(c)
                .is_some_and(|(_, t)| matches!(t, Tissue::Nerve | Tissue::Brain))
        };
        let mut reached: BTreeSet<Cell> = body
            .iter()
            .filter(|(_, (_, t))| *t == Tissue::Brain)
            .map(|(c, _)| *c)
            .collect();
        assert!(!reached.is_empty(), "there is a brain");
        let mut queue: VecDeque<Cell> = reached.iter().copied().collect();
        while let Some(c) = queue.pop_front() {
            for n in around(c) {
                if conducts(&n) && reached.insert(n) {
                    queue.push_back(n);
                }
            }
        }
        for part in [
            "lower-left-arm",
            "left-hand",
            "left-leg",
            "lower-right-arm",
            "right-hand",
            "right-leg",
        ] {
            assert!(
                body.iter().any(|(c, (p, t))| *p == ix(part)
                    && *t == Tissue::Nerve
                    && reached.contains(c)),
                "no nerve in {part} reaches the brain"
            );
        }
        for (c, (p, t)) in &body {
            if *t == Tissue::Nerve {
                assert!(
                    reached.contains(c),
                    "{} nerve at {c:?} is cut off from the brain",
                    PARTS[*p as usize].id
                );
            }
        }
    }

    #[test]
    fn nerve_presence_follows_flag() {
        for p in &PARTS {
            assert_eq!(has(p.id, Tissue::Nerve), p.nerve, "{}", p.id);
        }
        assert!(!PARTS[ix("left-fingers") as usize].nerve);
        assert!(!PARTS[ix("left-foot") as usize].nerve);
    }

    /// Each limb's bone is one face-connected run through its parts:
    /// shoulder to hand bones, hip to foot bones.
    #[test]
    fn bones_cross_joints() {
        let body = body();
        let limbs: [&[&str]; 4] = [
            &["upper-left-arm", "lower-left-arm", "left-hand"],
            &["upper-right-arm", "lower-right-arm", "right-hand"],
            &["left-leg", "left-foot"],
            &["right-leg", "right-foot"],
        ];
        for parts in limbs {
            let mine: Vec<PartIx> = parts.iter().map(|id| ix(id)).collect();
            let bone = |c: &Cell| {
                body.get(c)
                    .is_some_and(|(p, t)| *t == Tissue::Bone && mine.contains(p))
            };
            // some component of the limb's bone reaches every part of it
            let mut seen: BTreeSet<Cell> = BTreeSet::new();
            let mut whole = false;
            for &start in body.keys().filter(|c| body[*c] == (mine[0], Tissue::Bone)) {
                if !seen.insert(start) {
                    continue;
                }
                let mut run = BTreeSet::from([start]);
                let mut queue = VecDeque::from([start]);
                while let Some(c) = queue.pop_front() {
                    for n in around(c) {
                        if bone(&n) && seen.insert(n) {
                            run.insert(n);
                            queue.push_back(n);
                        }
                    }
                }
                whole |= mine.iter().all(|&p| run.iter().any(|c| body[c].0 == p));
            }
            assert!(whole, "no bone runs unbroken through {parts:?}");
        }
    }

    #[test]
    fn no_single_voxel_pits() {
        let body = body();
        let mut empty: BTreeSet<Cell> = BTreeSet::new();
        for &c in body.keys() {
            empty.extend(around(c).into_iter().filter(|n| !body.contains_key(n)));
        }
        for c in empty {
            let walls = around(c).iter().filter(|n| body.contains_key(*n)).count();
            assert!(walls < 5, "a one-voxel pit at {c:?}");
        }
    }

    /// No one-voxel wedge of hips between the legs, which would show when
    /// they swing: midline hips cells never have leg on both sides.
    #[test]
    fn no_hips_wedge_between_the_legs() {
        let body = body();
        let legs = [ix("left-leg"), ix("right-leg")];
        for (&[x, y, z], &(p, _)) in &body {
            if x == 0 && p == ix("hips") {
                let side = |dx: i32| body.get(&[dx, y, z]).is_some_and(|(q, _)| legs.contains(q));
                assert!(!(side(1) && side(-1)), "hips wedge at {:?}", [x, y, z]);
            }
        }
    }

    #[test]
    fn every_part_has_skin_and_most_have_bone() {
        for p in &PARTS {
            assert!(has(p.id, Tissue::Skin), "{} has skin", p.id);
            if !p.id.ends_with("fingers") {
                assert!(has(p.id, Tissue::Bone), "{} has bone", p.id);
            }
        }
    }

    #[test]
    fn organs_are_where_expected() {
        let body = body();
        let only = |tissue: Tissue, parts: &[&str]| {
            for (c, (p, t)) in &body {
                if *t == tissue {
                    assert!(
                        parts.contains(&PARTS[*p as usize].id),
                        "{tissue:?} at {c:?} in {}",
                        PARTS[*p as usize].id
                    );
                }
            }
        };
        only(Tissue::Brain, &["head"]);
        only(Tissue::Heart, &["torso"]);
        only(Tissue::Lung, &["torso"]);
        // (slice 4: every gut cell is one of the gut's organs)
        assert_eq!(count(Tissue::Gut), 0);
        for organ in [Tissue::Stomach, Tissue::Intestine, Tissue::Liver, Tissue::Spleen] {
            only(organ, &["torso", "hips"]);
            assert!(count(organ) > 0, "{organ:?}");
        }
        for organ in [Tissue::Heart, Tissue::Lung, Tissue::Stomach, Tissue::Liver] {
            assert!(has("torso", organ), "torso has {organ:?}");
        }
        // the liver on the body's right, the spleen on its left
        for (c, (_, t)) in &body {
            if *t == Tissue::Liver {
                assert!(c[0] < 0, "liver at {c:?}");
            }
            if *t == Tissue::Spleen {
                assert!(c[0] > 0, "spleen at {c:?}");
            }
        }
        eprintln!(
            "gut organs: stomach {} intestine {} liver {} spleen {}",
            count(Tissue::Stomach),
            count(Tissue::Intestine),
            count(Tissue::Liver),
            count(Tissue::Spleen)
        );
        let brain = count(Tissue::Brain) as f64;
        let least = 50.0 * (25.0 / f64::from(VOXEL_MM)).powi(3) / 2.0;
        assert!(brain >= least, "{brain} brain voxels, want {least}");
    }

    #[test]
    fn ribcage_guards_the_heart() {
        let body = body();
        let cells = |keep: &dyn Fn(PartIx, Tissue) -> bool| -> Vec<Cell> {
            body.iter()
                .filter(|(_, (p, t))| keep(*p, *t))
                .map(|(c, _)| *c)
                .collect()
        };
        let torso = ix("torso");
        let bone = cells(&|p, t| p == torso && t == Tissue::Bone);
        let skin = cells(&|_, t| t == Tissue::Skin);
        let nearest = |c: &Cell, set: &[Cell]| {
            set.iter()
                .map(|s| (0..3).map(|a| i64::from(s[a] - c[a]).pow(2)).sum::<i64>())
                .min()
                .unwrap()
        };
        let heart = cells(&|_, t| t == Tissue::Heart);
        assert!(!heart.is_empty());
        for c in &heart {
            assert!(
                nearest(c, &bone) < nearest(c, &skin),
                "heart at {c:?} is nearer the surface than the ribcage"
            );
        }
    }

    #[test]
    fn fat_only_in_trunk_and_orbits_and_limbs_have_muscle() {
        for p in &PARTS {
            let trunk = p.id == "torso" || p.id == "hips";
            assert_eq!(
                has(p.id, Tissue::Fat),
                trunk || p.id == "head",
                "{} fat",
                p.id
            );
        }
        // the head's fat is only the orbits, straight behind the eyes
        let behind_eye = |&((x, y, _), _): &((i16, i16, i16), Tissue)| {
            (0..2).any(|e| {
                eye_cells(e)
                    .iter()
                    .any(|&(ex, ey, _)| (i16::from(ex), i16::from(ey)) == (x, y))
            })
        };
        let head = &fills()[ix("head") as usize];
        assert!(
            head.iter()
                .filter(|(_, t)| *t == Tissue::Fat)
                .all(behind_eye)
        );
        for id in [
            "upper-left-arm",
            "lower-left-arm",
            "left-leg",
            "upper-right-arm",
            "lower-right-arm",
            "right-leg",
        ] {
            assert!(has(id, Tissue::Muscle), "{id} has muscle");
        }
        let muscle = count(Tissue::Muscle);
        assert!(muscle >= 800, "{muscle} muscle voxels");
    }

    #[test]
    fn body_size_is_in_range() {
        // 8,000 to 22,000 voxels at 20 mm, scaled with the voxel volume
        let scale = (20.0 / f64::from(VOXEL_MM)).powi(3);
        let total = placed().len() as f64;
        assert!(
            (8000.0 * scale..=22000.0 * scale).contains(&total),
            "{total} voxels at {VOXEL_MM} mm"
        );
    }

    /// The head's fill keyed by cell.
    fn head() -> BTreeMap<(i16, i16, i16), Tissue> {
        fills()[ix("head") as usize].iter().copied().collect()
    }

    fn wide((x, y, z): (i8, i8, i8)) -> (i16, i16, i16) {
        (i16::from(x), i16::from(y), i16::from(z))
    }

    /// The front-most cell of the head's column at (x, y).
    fn front(head: &BTreeMap<(i16, i16, i16), Tissue>, x: i16, y: i16) -> (i16, i16, i16) {
        head.keys()
            .filter(|&&(cx, cy, _)| (cx, cy) == (x, y))
            .max_by_key(|&&(_, _, z)| z)
            .copied()
            .unwrap_or_else(|| panic!("the head has a column at ({x}, {y})"))
    }

    /// The tissues met walking -z from `c`, not counting `c`, to the back of
    /// the head.
    fn behind(head: &BTreeMap<(i16, i16, i16), Tissue>, (x, y, z): (i16, i16, i16)) -> Vec<Tissue> {
        (1..)
            .map(|k| head.get(&(x, y, z - k)))
            .take_while(Option::is_some)
            .map(|t| *t.unwrap())
            .collect()
    }

    #[test]
    fn each_body_has_two_eyes_on_the_face() {
        let body = body();
        let head = head();
        let o = cell_of(body_pivot(ix("head")));
        let mut rows = Vec::new();
        for (eye, tissue) in [(0u8, Tissue::EyeLeft), (1, Tissue::EyeRight)] {
            assert_eq!(crate::schema::eye_of(tissue), Some(eye));
            let mine: BTreeSet<(i16, i16, i16)> = head
                .iter()
                .filter(|(_, t)| **t == tissue)
                .map(|(c, _)| *c)
                .collect();
            let want: BTreeSet<(i16, i16, i16)> = eye_cells(eye).iter().map(|&c| wide(c)).collect();
            assert_eq!(mine, want, "{tissue:?} cells");
            assert_eq!(mine.len(), 2);
            for &(x, y, z) in &mine {
                // the body's own left eye is on +x, the right on -x
                assert_eq!(x > 0, eye == 0, "{tissue:?} at {:?}", (x, y, z));
                // an open front face, and the front of its column
                let c = [
                    o[0] + i32::from(x),
                    o[1] + i32::from(y),
                    o[2] + i32::from(z),
                ];
                assert!(
                    !body.contains_key(&[c[0], c[1], c[2] + 1]),
                    "{tissue:?} at {c:?} faces out"
                );
                assert_eq!(front(&head, x, y), (x, y, z));
                // skin above and below the eye
                for dy in [1, -1] {
                    let n = front(&head, x, y + dy);
                    if head[&n] != tissue {
                        assert_eq!(head[&n], Tissue::Skin, "next to {tissue:?} at {n:?}");
                    }
                }
            }
            let mut ys: Vec<i16> = mine.iter().map(|c| c.1).collect();
            ys.sort();
            ys.dedup();
            rows.push(ys);
        }
        assert_eq!(rows[0], rows[1], "both eyes on the same rows");
        // mirror images of each other
        for &(x, y, z) in eye_cells(0) {
            assert!(eye_cells(1).contains(&(-x, y, z)));
        }
        // skin between them, on every eye row
        for &y in &rows[0] {
            assert_eq!(
                head[&front(&head, 0, y)],
                Tissue::Skin,
                "between the eyes at y {y}"
            );
        }
        // every placed body (the player's and the clone's) is this fill
        let eyes = placed()
            .into_iter()
            .filter(|(_, _, t)| crate::schema::eye_of(*t).is_some())
            .count();
        assert_eq!(eyes, 4);
    }

    #[test]
    fn the_skull_is_open_behind_each_eye() {
        let head = head();
        let mut eye_columns = BTreeSet::new();
        for eye in 0..2 {
            for &c in eye_cells(eye) {
                let c = wide(c);
                eye_columns.insert((c.0, c.1));
                let met = behind(&head, c);
                let to_brain: Vec<Tissue> = met
                    .iter()
                    .copied()
                    .take_while(|t| *t != Tissue::Brain)
                    .collect();
                assert!(
                    met.len() > to_brain.len(),
                    "eye cell {c:?} reaches the brain: {met:?}"
                );
                assert!(!to_brain.is_empty(), "eye cell {c:?} has an orbit");
                assert!(
                    to_brain.iter().all(|t| *t == Tissue::Fat),
                    "behind eye cell {c:?}: {met:?}"
                );
            }
        }
        // one column outside the eye (above, below, beside away from the
        // midline) the skull is still closed
        let mut outside = BTreeSet::new();
        for &(x, y) in &eye_columns {
            for (dx, dy) in [(0, 1), (0, -1), (x.signum(), 0)] {
                let n = (x + dx, y + dy);
                if !eye_columns.contains(&n) {
                    outside.insert(n);
                }
            }
        }
        assert_eq!(outside.len(), 10);
        for (x, y) in outside {
            let c = front(&head, x, y);
            let met = behind(&head, c);
            let first_hard = met
                .iter()
                .find(|t| matches!(t, Tissue::Bone | Tissue::Brain));
            assert_eq!(
                first_hard,
                Some(&Tissue::Bone),
                "beside the eye at {c:?}: {met:?}"
            );
        }
    }

    /// (part, tissue) -> voxel count.
    fn tally(fills: &[Fill; 16]) -> BTreeMap<(usize, Tissue), usize> {
        let mut out = BTreeMap::new();
        for (p, f) in fills.iter().enumerate() {
            for (_, t) in f {
                *out.entry((p, *t)).or_default() += 1;
            }
        }
        out
    }

    #[test]
    fn eyes_are_the_only_change_to_the_head() {
        let plain = sculpted(&sculpt::Shape::DEFAULT);
        let eyed = fills();
        let head = ix("head") as usize;
        // the head before and after, by tissue
        let of = |fills: &[Fill; 16]| -> Vec<(Tissue, usize)> {
            let t = tally(fills);
            TISSUES
                .iter()
                .filter_map(|&k| t.get(&(head, k)).map(|&n| (k, n)))
                .collect()
        };
        use Tissue::*;
        assert_eq!(
            of(&plain),
            vec![
                (Skin, 221),
                (Muscle, 41),
                (Bone, 130),
                (Nerve, 5),
                (Brain, 105)
            ]
        );
        let n = 6; // the orbits: 3 bone voxels behind each eye
        assert_eq!(
            of(eyed),
            vec![
                (Skin, 221 - 4),
                (Fat, n),
                (Muscle, 41),
                (Bone, 130 - n),
                (Nerve, 5),
                (Brain, 105),
                (EyeLeft, 2),
                (EyeRight, 2),
            ]
        );
        // every other part exactly as before, and the head changed only in
        // tissue, only Skin -> eye and Bone -> Fat
        for (p, (a, b)) in plain.iter().zip(eyed).enumerate() {
            if p != head {
                assert_eq!(a, b, "{}", PARTS[p].id);
                continue;
            }
            assert_eq!(a.len(), b.len());
            for ((ca, ta), (cb, tb)) in a.iter().zip(b) {
                assert_eq!(ca, cb);
                assert!(
                    ta == tb
                        || (*ta == Skin && crate::schema::eye_of(*tb).is_some())
                        || (*ta == Bone && *tb == Fat),
                    "head cell {ca:?}: {ta:?} -> {tb:?}"
                );
            }
        }
    }

    /// The arteries (blood, slice 1) change nothing but tissue labels, and
    /// only Muscle -> Artery: every cell is where it was, and every other
    /// tissue is as it was.
    #[test]
    fn arteries_only_relabel_muscle() {
        let plain = sculpted_with(&sculpt::Shape::DEFAULT, false);
        let laid = sculpted(&sculpt::Shape::DEFAULT);
        let mut relabelled = 0;
        for (p, (a, b)) in plain.iter().zip(&laid).enumerate() {
            assert_eq!(a.len(), b.len(), "{}", PARTS[p].id);
            for ((ca, ta), (cb, tb)) in a.iter().zip(b) {
                assert_eq!(ca, cb, "{}", PARTS[p].id);
                if ta != tb {
                    // (slice 4: and a gut cell to one of the gut's organs)
                    if *ta == Tissue::Gut {
                        assert_eq!(as_gut(*tb), Tissue::Gut, "{} {ca:?}", PARTS[p].id);
                        continue;
                    }
                    // (cords: and a muscle cell to a tendon or the
                    // feeling nerve)
                    if matches!(*tb, Tissue::Tendon | Tissue::Sense) {
                        assert_eq!(*ta, Tissue::Muscle, "{} {ca:?}", PARTS[p].id);
                        continue;
                    }
                    assert_eq!((*ta, *tb), (Tissue::Muscle, Tissue::Artery), "{} {ca:?}", PARTS[p].id);
                    relabelled += 1;
                }
            }
        }
        assert_eq!(relabelled, count(Tissue::Artery));
    }

    /// Artery voxels per part on the default body (the layout in
    /// `sculpt::TRUNK_ARTERY` and the rest). The forearm is mostly bone and
    /// nerve, so its run has gaps; the knee has one row without.
    #[test]
    fn arteries_follow_the_layout() {
        let by_part: BTreeMap<&str, usize> = PARTS
            .iter()
            .enumerate()
            .map(|(i, p)| (p.id, fills()[i].iter().filter(|(_, t)| *t == Tissue::Artery).count()))
            .collect();
        eprintln!("artery voxels by part: {by_part:?}");
        for id in ["head", "hips", "left-fingers", "right-fingers"] {
            assert_eq!(by_part[id], 0, "{id}");
        }
        for id in [
            "neck", "torso", "upper-left-arm", "lower-left-arm", "left-hand", "left-leg", "left-foot",
        ] {
            assert!(by_part[id] > 0, "{id} has an artery");
            assert_eq!(by_part[id], by_part[PARTS[mirror_part(ix(id)) as usize].id], "{id} mirrored");
        }
        // the upper runs are two cells thick, the lower thin
        let rows = |id: &str| -> BTreeMap<i16, usize> {
            let mut m = BTreeMap::new();
            for ((_, y, _), t) in &fills()[ix(id) as usize] {
                if *t == Tissue::Artery {
                    *m.entry(*y).or_default() += 1;
                }
            }
            m
        };
        let thick = |id: &str| {
            let r = rows(id);
            r.values().filter(|&&n| n >= 2).count() * 10 >= r.len() * 8
        };
        assert!(thick("neck") && thick("upper-left-arm"));
        assert!(rows("lower-left-arm").values().all(|&n| n == 1));
        // the leg: thick above the knee, thin below it, to the ankle
        let knee = nearest([0, 502, 0])[1] - cell_of(body_pivot(ix("left-leg")))[1];
        let leg = rows("left-leg");
        let above: Vec<usize> = leg.range(knee as i16 + 2..).map(|(_, &n)| n).collect();
        let below: Vec<usize> = leg.range(..knee as i16 - 2).map(|(_, &n)| n).collect();
        assert!(above.iter().filter(|&&n| n >= 2).count() * 10 >= above.len() * 8, "{leg:?}");
        assert!(below.iter().all(|&n| n <= 2), "{leg:?}");
        let ankle = nearest(sculpt::ANKLE)[1] - cell_of(body_pivot(ix("left-leg")))[1];
        assert!(*leg.keys().next().unwrap() <= ankle as i16 + 2, "the shin's run reaches the ankle: {leg:?}");
        assert_eq!(
            by_part.values().sum::<usize>(),
            count(Tissue::Artery),
        );
    }

    /// `cargo test -p duel print_arteries -- --ignored --nocapture`: every
    /// artery voxel of the body's left side and midline, by part and row.
    #[test]
    #[ignore]
    fn print_arteries() {
        for (i, p) in PARTS.iter().enumerate() {
            let mut rows: BTreeMap<i32, Vec<[i32; 2]>> = BTreeMap::new();
            for (q, c, t) in placed() {
                if q as usize == i && t == Tissue::Artery && c[0] >= 0 {
                    rows.entry(c[1] * VOXEL_MM + GRID_Y0)
                        .or_default()
                        .push([c[0] * VOXEL_MM, c[2] * VOXEL_MM]);
                }
            }
            let n: usize = fills()[i].iter().filter(|(_, t)| *t == Tissue::Artery).count();
            println!("{} ({n} artery voxels, both sides):", p.id);
            for (y, xz) in rows.iter().rev() {
                println!("  y {y}: (x, z) mm {xz:?}");
            }
        }
    }

    #[test]
    fn tissue_names_round_trip() {
        let names: BTreeSet<&str> = TISSUES.iter().map(|&t| tissue_name(t)).collect();
        assert_eq!(names.len(), TISSUES.len());
        for t in TISSUES {
            assert_eq!(tissue_named(tissue_name(t)), Some(t));
        }
        assert_eq!(tissue_named("plasma"), None);
    }

    #[test]
    fn the_last_tissue_is_last() {
        // `Tissue::LAST` bounds the ranges over every tissue of a body
        assert_eq!(TISSUES.iter().max(), Some(&Tissue::LAST));
        assert_eq!(TISSUES.last(), Some(&Tissue::LAST));
        assert_eq!(Tissue::LAST as usize, TISSUES.len() - 1);
    }
}

#[cfg(test)]
mod builds {
    use super::*;
    use crate::build::{self, Build, NAMED};

    /// An FNV-1a digest of every voxel (part, x, y, z, tissue) of `fills`.
    fn digest(fills: &[Fill]) -> (u64, usize) {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut n = 0usize;
        for (ix, f) in fills.iter().enumerate() {
            for &((x, y, z), t) in f {
                for b in [ix as i64, x as i64, y as i64, z as i64, t as i64] {
                    for byte in b.to_le_bytes() {
                        h ^= u64::from(byte);
                        h = h.wrapping_mul(0x0100_0000_01b3);
                    }
                }
                n += 1;
            }
        }
        (h, n)
    }

    /// The default body is today's body voxel for voxel: the digest was
    /// recorded by this same function over `fills()` at 5d8218c, before
    /// the sculpt took a shape (8614 voxels). Re-recorded 2026-11-21 for
    /// the arteries (owner's word): tissue labels only, the count unchanged
    /// (was 0xca57_a57a_4a44_e2f2; see
    /// `without_its_arteries_the_default_body_is_todays`). Re-recorded
    /// again 2026-11-23 for the gut's organs (blood slice 4), labels only:
    /// was 0xaafd_b2dc_7738_b782. Re-recorded 2026-12-17 for the cords
    /// (tendons and the feeling nerve, Ed's ask), labels only: was
    /// 0x176b_70af_5477_c089.
    #[test]
    fn the_default_build_is_todays_body() {
        const NOW: (u64, usize) = (0x2042_8f7c_4ab1_a129, 8614);
        assert_eq!(digest(fills()), NOW);
        assert_eq!(digest(&generate(&sculpt::Shape::DEFAULT)), NOW);
        assert_eq!(digest(&fills_for(&build::DEFAULT)), NOW);
    }

    /// The arteries and (slice 4) the gut's organs are only labels: read as
    /// Muscle and Gut again, the default body is the body pinned at
    /// 5d8218c, voxel for voxel.
    #[test]
    fn without_its_arteries_the_default_body_is_todays() {
        const AT_5D8218C: (u64, usize) = (0xca57_a57a_4a44_e2f2, 8614);
        let mut f = fills().clone();
        for part in &mut f {
            for (_, t) in part.iter_mut() {
                // (cords: and the tendons and the feeling nerve)
                if matches!(*t, Tissue::Artery | Tissue::Tendon | Tissue::Sense) {
                    *t = Tissue::Muscle;
                }
                // (slice 4: and the gut's organs back to the gut)
                if matches!(*t, Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen) {
                    *t = Tissue::Gut;
                }
            }
        }
        assert_eq!(digest(&f), AT_5D8218C);
    }

    fn counts(b: &Build) -> BTreeMap<Tissue, usize> {
        let mut m = BTreeMap::new();
        for (_, t) in fills_for(b).iter().flatten() {
            *m.entry(*t).or_insert(0) += 1;
        }
        m
    }

    use std::collections::BTreeMap;

    /// Each named body: a sane voxel count, every part present and in one
    /// piece with the eyes in place (it generated), and the weights and
    /// the muscle in the order the design reads them.
    #[test]
    fn the_named_bodies_are_ordered_by_weight_and_muscle() {
        let mut w = BTreeMap::new();
        let mut muscle = BTreeMap::new();
        for (name, b) in NAMED {
            let f = fills_for(&b);
            let n: usize = f.iter().map(Vec::len).sum();
            assert!((5000..18000).contains(&n), "{name}: {n} voxels");
            for (i, part) in f.iter().enumerate() {
                assert!(!part.is_empty(), "{name}: part {i} is empty");
            }
            let c = counts(&b);
            w.insert(name, build::build_weight_g(&b));
            muscle.insert(name, c.get(&Tissue::Muscle).copied().unwrap_or(0));
            eprintln!("{name}: {n} voxels {c:?} {} g", w[name]);
        }
        assert!(w["emaciated"] < w["default"] && w["slight"] < w["default"], "{w:?}");
        assert!(w["default"] < w["muscled"] && w["muscled"] < w["herculean"], "{w:?}");
        assert!(w["pudgy"] > w["muscled"], "{w:?}");
        assert!(muscle["emaciated"] < muscle["default"], "{muscle:?}");
        assert!(muscle["default"] < muscle["muscled"] && muscle["muscled"] < muscle["herculean"], "{muscle:?}");
        // the gaunt body has no fat under its skin; the soft one twice
        let fat = |name: &str| counts(&build::named(name).unwrap()).get(&Tissue::Fat).copied().unwrap_or(0);
        assert!(fat("emaciated") < fat("default") / 4, "{} {}", fat("emaciated"), fat("default"));
        assert!(fat("pudgy") > 2 * fat("default"), "{} {}", fat("pudgy"), fat("default"));
    }

    /// The extremes of the roll still make a whole body.
    #[test]
    fn the_extremes_of_every_range_make_a_body() {
        for frame in [build::FRAME.0, build::FRAME.1] {
            for muscle in [build::MUSCLE.0, build::MUSCLE.1] {
                for fat in [build::FAT.0, build::FAT.1] {
                    let b = Build { frame, muscle, fat, ..build::DEFAULT };
                    let n: usize = fills_for(&b).iter().map(Vec::len).sum();
                    assert!(n > 4000, "{b:?}: {n}");
                }
            }
        }
    }
}


/// Creatures, slice 1a: the woman. What holds for the default body holds
/// for her in every named build: one piece, each part one piece, skin
/// outside, the nerve reaching the brain from every limb, each limb's
/// bone unbroken across its joints, the organs in their parts, the heart
/// behind the ribs, her hands clear of her hips and her thighs apart.
#[cfg(test)]
mod women {
    use std::collections::{BTreeMap, BTreeSet, VecDeque};

    use super::*;
    use crate::anatomy::{PARTS, part_ix};
    use crate::build::{self, Build, NAMED};
    use crate::schema::PartIx;

    type Cell = [i32; 3];
    type Body = BTreeMap<Cell, (PartIx, Tissue)>;

    fn ix(id: &str) -> PartIx {
        part_ix(id).unwrap()
    }

    fn body_of(b: &Build) -> Body {
        let mut out = Body::new();
        for (p, f) in fills_for(b).iter().enumerate() {
            let o = cell_of(body_pivot(p as PartIx));
            for &((x, y, z), t) in f {
                let c = [o[0] + i32::from(x), o[1] + i32::from(y), o[2] + i32::from(z)];
                assert!(out.insert(c, (p as PartIx, t)).is_none(), "{b:?}: {c:?} in two parts");
            }
        }
        out
    }

    fn around([x, y, z]: Cell) -> [Cell; 6] {
        [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]]
    }

    /// The face-connected components of `cells`, largest first.
    fn components(cells: &BTreeSet<Cell>) -> Vec<usize> {
        let mut seen = BTreeSet::new();
        let mut sizes = Vec::new();
        for &start in cells {
            if !seen.insert(start) {
                continue;
            }
            let mut q = VecDeque::from([start]);
            let mut n = 0;
            while let Some(c) = q.pop_front() {
                n += 1;
                for m in around(c) {
                    if cells.contains(&m) && seen.insert(m) {
                        q.push_back(m);
                    }
                }
            }
            sizes.push(n);
        }
        sizes.sort_unstable_by(|a, b| b.cmp(a));
        sizes
    }

    fn women() -> Vec<(&'static str, Build)> {
        NAMED.iter().map(|(n, b)| (*n, b.in_form(sculpt::FEMALE))).collect()
    }

    #[test]
    fn every_woman_is_a_whole_body() {
        for (name, b) in women() {
            let body = body_of(&b);
            // (the man of her build: a part in more than one piece is one
            // of his too, the herculean calf's outside that the arm's
            // column takes, so she is held to his count)
            let man = body_of(&Build { form: sculpt::MALE, ..b });
            let all: BTreeSet<Cell> = body.keys().copied().collect();
            assert_eq!(components(&all).len(), 1, "{name}: one piece");
            for (i, p) in PARTS.iter().enumerate() {
                let mine: BTreeSet<Cell> = body.iter().filter(|(_, (q, _))| *q as usize == i).map(|(c, _)| *c).collect();
                let his: BTreeSet<Cell> = man.iter().filter(|(_, (q, _))| *q as usize == i).map(|(c, _)| *c).collect();
                assert!(components(&mine).len() <= components(&his).len().max(1), "{name}: {} in {:?} pieces", p.id, components(&mine));
                let has = |t: Tissue| body.values().any(|(q, u)| *q as usize == i && *u == t);
                assert!(has(Tissue::Skin), "{name}: {} has skin", p.id);
                if !p.id.ends_with("fingers") {
                    assert!(has(Tissue::Bone), "{name}: {} has bone", p.id);
                }
                assert_eq!(has(Tissue::Nerve), p.nerve, "{name}: {} nerve", p.id);
            }
            // the surface is skin, but for the eyes
            for (&c, &(_, t)) in &body {
                let surface = around(c).iter().any(|n| !body.contains_key(n));
                assert_eq!(surface, t == Tissue::Skin || crate::schema::eye_of(t).is_some(), "{name}: {c:?} {t:?}");
            }
            // mirrored
            for &[x, y, z] in body.keys() {
                assert!(body.contains_key(&[-x, y, z]), "{name}: no mirror of {:?}", [x, y, z]);
            }
            // no one-voxel pits
            let mut empty = BTreeSet::new();
            for &c in body.keys() {
                empty.extend(around(c).into_iter().filter(|n| !body.contains_key(n)));
            }
            for c in empty {
                assert!(around(c).iter().filter(|n| body.contains_key(*n)).count() < 5, "{name}: a pit at {c:?}");
            }
        }
    }

    #[test]
    fn every_womans_nerve_bone_and_organs_are_whole() {
        for (name, b) in women() {
            let body = body_of(&b);
            // the nerve reaches the brain from every limb, and none is cut off
            let mut reached: BTreeSet<Cell> = body.iter().filter(|(_, (_, t))| *t == Tissue::Brain).map(|(c, _)| *c).collect();
            let mut q: VecDeque<Cell> = reached.iter().copied().collect();
            while let Some(c) = q.pop_front() {
                for n in around(c) {
                    if body.get(&n).is_some_and(|(_, t)| matches!(t, Tissue::Nerve | Tissue::Brain)) && reached.insert(n) {
                        q.push_back(n);
                    }
                }
            }
            for (c, (p, t)) in &body {
                if *t == Tissue::Nerve {
                    assert!(reached.contains(c), "{name}: {} nerve at {c:?} cut off", PARTS[*p as usize].id);
                }
            }
            for part in ["lower-left-arm", "left-hand", "left-leg", "lower-right-arm", "right-hand", "right-leg"] {
                assert!(body.iter().any(|(c, (p, t))| *p == ix(part) && *t == Tissue::Nerve && reached.contains(c)), "{name}: {part}");
            }
            // each limb's bone runs unbroken through its parts
            let limbs: [&[&str]; 4] = [
                &["upper-left-arm", "lower-left-arm", "left-hand"],
                &["upper-right-arm", "lower-right-arm", "right-hand"],
                &["left-leg", "left-foot"],
                &["right-leg", "right-foot"],
            ];
            for parts in limbs {
                let mine: Vec<PartIx> = parts.iter().map(|id| ix(id)).collect();
                let bone: BTreeSet<Cell> = body.iter().filter(|(_, (p, t))| *t == Tissue::Bone && mine.contains(p)).map(|(c, _)| *c).collect();
                let mut whole = false;
                let mut seen = BTreeSet::new();
                for &start in &bone {
                    if !seen.insert(start) {
                        continue;
                    }
                    let mut run = BTreeSet::from([start]);
                    let mut q = VecDeque::from([start]);
                    while let Some(c) = q.pop_front() {
                        for n in around(c) {
                            if bone.contains(&n) && seen.insert(n) {
                                run.insert(n);
                                q.push_back(n);
                            }
                        }
                    }
                    whole |= mine.iter().all(|&p| run.iter().any(|c| body[c].0 == p));
                }
                assert!(whole, "{name}: no bone runs unbroken through {parts:?}");
            }
            // the organs in their parts, each there
            for (c, (p, t)) in &body {
                let id = PARTS[*p as usize].id;
                match t {
                    Tissue::Brain => assert_eq!(id, "head", "{name}: brain at {c:?}"),
                    Tissue::Heart | Tissue::Lung => assert_eq!(id, "torso", "{name}: {t:?} at {c:?}"),
                    Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen => {
                        assert!(id == "torso" || id == "hips", "{name}: {t:?} at {c:?}")
                    }
                    _ => {}
                }
            }
            for t in [Tissue::Brain, Tissue::Heart, Tissue::Lung, Tissue::Stomach, Tissue::Intestine, Tissue::Liver, Tissue::Spleen, Tissue::Artery] {
                assert!(body.values().any(|(_, u)| *u == t), "{name}: no {t:?}");
            }
            // the heart behind the ribs
            let torso = ix("torso");
            let near = |c: &Cell, keep: &dyn Fn(PartIx, Tissue) -> bool| {
                body.iter().filter(|(_, (p, t))| keep(*p, *t)).map(|(s, _)| (0..3).map(|a| i64::from(s[a] - c[a]).pow(2)).sum::<i64>()).min().unwrap()
            };
            for (c, (_, t)) in &body {
                if *t == Tissue::Heart {
                    assert!(near(c, &|p, t| p == torso && t == Tissue::Bone) < near(c, &|_, t| t == Tissue::Skin), "{name}: heart at {c:?}");
                }
            }
        }
    }

    /// Her hands hang as clear of her hips in the rest pose as the man's of
    /// her build (no more of her hand's cells touch her hips or legs: in
    /// the bigger builds the flesh outside the hips that the arm's column
    /// takes touches in both), the default woman's by a voxel; her thighs
    /// stand apart below the crotch.
    #[test]
    fn every_womans_hands_are_clear_and_thighs_apart() {
        let touching = |b: &Build| {
            let body = body_of(b);
            let hand = [ix("left-hand"), ix("left-fingers"), ix("right-hand"), ix("right-fingers")];
            let low = [ix("hips"), ix("left-leg"), ix("right-leg")];
            body.iter()
                .filter(|(c, (p, _))| {
                    hand.contains(p)
                        && (-1..=1).any(|dx| (-1..=1).any(|dz| body.get(&[c[0] + dx, c[1], c[2] + dz]).is_some_and(|(q, _)| low.contains(q))))
                })
                .count()
        };
        assert_eq!(touching(&build::DEFAULT.in_form(sculpt::FEMALE)), 0);
        for (name, b) in women() {
            let (his, hers) = (touching(&Build { form: sculpt::MALE, ..b }), touching(&b));
            assert!(hers <= his, "{name}: {hers} hand cells touch, his {his}");
            let body = body_of(&b);
            let crotch = cell_of([0, 850, 0])[1];
            for (&[x, y, _], _) in &body {
                assert!(!(x == 0 && y < crotch), "{name}: midline cell at height {y}");
            }
        }
    }

    /// Her breast is fat, in front; the default woman's voxels, weight and
    /// width by row against the man's (printed).
    #[test]
    fn the_woman_differs_from_the_man_in_the_flesh() {
        let man = body_of(&build::DEFAULT);
        let woman = body_of(&build::DEFAULT.in_form(sculpt::FEMALE));
        let wm = build::build_weight_g(&build::DEFAULT);
        let ww = build::build_weight_g(&build::DEFAULT.in_form(sculpt::FEMALE));
        eprintln!("man {} voxels {wm} g; woman {} voxels {ww} g", man.len(), woman.len());
        let trunk = [ix("neck"), ix("torso"), ix("hips"), ix("left-leg"), ix("right-leg")];
        let width = |b: &Body, y: i32| b.iter().filter(|(c, (p, _))| c[1] == y && trunk.contains(p)).map(|(c, _)| c[0]).max().unwrap_or(0);
        let depth = |b: &Body, y: i32| b.iter().filter(|(c, (p, _))| c[1] == y && trunk.contains(p) && c[0].abs() <= 6 && c[0].abs() >= 2).map(|(c, _)| c[2]).max().unwrap_or(0);
        let back = |b: &Body, y: i32| b.iter().filter(|(c, (p, _))| c[1] == y && trunk.contains(p)).map(|(c, _)| c[2]).min().unwrap_or(0);
        for y in (20..80).rev() {
            eprintln!("row {y:3}: half-width man {:3} woman {:3}   front man {:3} woman {:3}   back man {:3} woman {:3}", width(&man, y), width(&woman, y), depth(&man, y), depth(&woman, y), back(&man, y), back(&woman, y));
        }
        // the breast: fat in the torso's front, past the man's chest
        let fat_front = woman.iter().filter(|(c, (p, t))| *p == ix("torso") && *t == Tissue::Fat && c[2] * VOXEL_MM > 100 && c[0] != 0).count();
        assert!(fat_front > 20, "{fat_front} breast fat voxels");
        // (heavier at the default figures: her hips and breasts outweigh
        // her narrower shoulders, waist, neck and arms)
        assert!(ww != wm, "{ww} {wm}");
        // (the same joints: the parts' pivots are the anatomy's constants,
        // so her rig is his)
    }
}

/// Creatures, slice 3 (design 7.2): the skeleton's fill.
#[cfg(test)]
mod skeletons {
    use super::*;
    use crate::build::{self, Build, NAMED};
    use crate::creature::{held, SKELETON};
    use std::collections::{BTreeMap, BTreeSet};

    /// A skeleton of `b`'s figures, as a drawn one is held.
    fn of(b: &Build) -> Build {
        held(Build { kind: SKELETON, form: crate::sculpt::MALE, ..*b })
    }

    /// Every voxel by body-space cell.
    fn placed(fills: &[Fill]) -> BTreeMap<Cell, (PartIx, Tissue)> {
        let mut out = BTreeMap::new();
        for (ix, f) in fills.iter().enumerate() {
            let o = cell_of(body_pivot(ix as PartIx));
            for &((x, y, z), t) in f {
                out.insert([o[0] + i32::from(x), o[1] + i32::from(y), o[2] + i32::from(z)], (ix as PartIx, t));
            }
        }
        out
    }

    /// The skeletons the tests look at: one per named build's frame, and
    /// the frame's two ends.
    fn skeletons() -> Vec<(String, Build)> {
        let mut out: Vec<(String, Build)> = NAMED.iter().map(|(n, b)| (n.to_string(), of(b))).collect();
        for frame in [build::FRAME.0, build::FRAME.1] {
            out.push((format!("frame {frame}"), of(&Build { frame, ..build::DEFAULT })));
        }
        out
    }

    /// Bone, the core and the eyes only; the core in the chest and nothing
    /// in the skull; every part holds bone; mirrored; every bone joined to
    /// the core face to face (the joint bridges); each eye touches bone of
    /// its head; the muscle and fat it is held to do not change it.
    #[test]
    fn a_skeleton_is_bone_a_core_and_two_lights_all_joined() {
        for (name, b) in skeletons() {
            let fills = fills_for(&b);
            assert_eq!(b.shape_key()[0], i32::from(SKELETON));
            let all = placed(&fills);
            for (c, (part, t)) in &all {
                assert!(matches!(t, Tissue::Bone | Tissue::Brain | Tissue::EyeLeft | Tissue::EyeRight), "{name}: {t:?} at {c:?}");
                if *t == Tissue::Brain {
                    assert_eq!(*part, crate::anatomy::TORSO, "{name}: the core is in the chest");
                }
                let (mp, mt) = all.get(&mirror(*c)).copied().unwrap_or_else(|| panic!("{name}: {c:?} unmirrored"));
                let swap = |t: Tissue| match t {
                    Tissue::EyeLeft => Tissue::EyeRight,
                    Tissue::EyeRight => Tissue::EyeLeft,
                    t => t,
                };
                assert_eq!(mt, swap(*t), "{name}: {c:?}");
                let _ = mp;
            }
            for (ix, f) in fills.iter().enumerate() {
                assert!(f.iter().any(|(_, t)| *t == Tissue::Bone), "{name}: part {ix} holds bone");
            }
            let core = all.values().filter(|(_, t)| *t == Tissue::Brain).count();
            assert!(core > 30, "{name}: core {core}");
            // joined: a flood from the core through bone reaches every bone
            let mut seen: BTreeSet<Cell> = all.iter().filter(|(_, (_, t))| *t == Tissue::Brain).map(|(c, _)| *c).collect();
            let mut queue: VecDeque<Cell> = seen.iter().copied().collect();
            while let Some(c) = queue.pop_front() {
                for n in around(c) {
                    if all.get(&n).is_some_and(|(_, t)| matches!(t, Tissue::Bone | Tissue::Brain)) && seen.insert(n) {
                        queue.push_back(n);
                    }
                }
            }
            let loose: Vec<_> = all.iter().filter(|(c, (_, t))| *t == Tissue::Bone && !seen.contains(*c)).collect();
            assert!(loose.is_empty(), "{name}: {} bone not joined, e.g. {:?}", loose.len(), loose.first());
            for eye in [Tissue::EyeLeft, Tissue::EyeRight] {
                let cells: Vec<_> = all.iter().filter(|(_, (_, t))| *t == eye).map(|(c, (p, _))| (*c, *p)).collect();
                assert_eq!(cells.len(), 2, "{name}: {eye:?}");
                for (c, p) in cells {
                    assert_eq!(p, crate::anatomy::HEAD);
                    assert!(
                        around(c).iter().any(|n| all.get(n) == Some(&(crate::anatomy::HEAD, Tissue::Bone))),
                        "{name}: {eye:?} at {c:?} touches its skull"
                    );
                }
            }
            assert!(!fills[crate::anatomy::HEAD as usize].iter().any(|(_, t)| *t == Tissue::Brain), "{name}: an empty skull");
        }
        // its muscle and fat are held, so a rolled one is no other shape
        let a = of(&Build { muscle: 3000, fat: 1800, ..build::DEFAULT });
        assert_eq!(a.shape_key(), of(&build::DEFAULT).shape_key());
    }

    /// Light: its bone alone, at bone's weight, under a quarter of a man
    /// (design guess 10 to 14 kg; built: the default about 16 kg, its
    /// skull, ribs and pelvis at bone's 1850 kg/m³); the frame's two ends
    /// bracket the default. The man's own body and weight are untouched.
    #[test]
    fn a_skeleton_weighs_a_sixth_of_a_man() {
        let w = |b: &Build| build::build_weight_g(b);
        let d = w(&of(&build::DEFAULT));
        let (lo, hi) = (w(&of(&Build { frame: build::FRAME.0, ..build::DEFAULT })), w(&of(&Build { frame: build::FRAME.1, ..build::DEFAULT })));
        eprintln!("skeleton: default {d} g ({} voxels), frame lo {lo} g, hi {hi} g; man {} g", fills_for(&of(&build::DEFAULT)).iter().map(Vec::len).sum::<usize>(), w(&build::DEFAULT));
        assert!((12_000..20_000).contains(&d) && d * 4 < w(&build::DEFAULT), "{d}");
        assert!(lo < d && d < hi, "{lo} {d} {hi}");
        assert_eq!(w(&build::DEFAULT), 76705);
        assert_eq!(fills_for(&build::DEFAULT).iter().map(Vec::len).sum::<usize>(), 8614);
    }
}

/// Creatures, slice 4 (design 8.2): the automaton's fill.
#[cfg(test)]
mod automatons {
    use super::*;
    use crate::build::{self, Build};
    use crate::creature::{held, AUTOMATON};

    /// An automaton as a drawn one is held (its frame, muscle, fat and
    /// speed are its kind's).
    fn of(b: &Build) -> Build {
        held(Build { kind: AUTOMATON, form: crate::sculpt::MALE, ..*b })
    }

    /// No skin, no fat, no organs of the gut (its gear train is Gut); a
    /// man's slots else, the core in its head; every part holds frame and
    /// works; each lens seated against something of its head; every
    /// automaton is the same shape whatever was rolled; it is about twice
    /// a man's weight with its plates (design guess 150 kg).
    #[test]
    fn an_automaton_is_a_frame_and_works_without_skin() {
        let b = of(&build::DEFAULT);
        assert_eq!(b.shape_key()[0], i32::from(AUTOMATON));
        assert_eq!(of(&Build { frame: 800, muscle: 3000, fat: 1800, ..build::DEFAULT }).shape_key(), b.shape_key());
        let fills = fills_for(&b);
        for (ix, f) in fills.iter().enumerate() {
            assert!(!f.is_empty(), "part {ix}");
            for (c, t) in f {
                assert!(
                    !matches!(t, Tissue::Skin | Tissue::Fat | Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen),
                    "part {ix}: {t:?} at {c:?}"
                );
            }
            assert!(f.iter().any(|(_, t)| *t == Tissue::Bone), "part {ix} has frame");
        }
        let head = &fills[crate::anatomy::HEAD as usize];
        assert!(head.iter().any(|(_, t)| *t == Tissue::Brain), "the core in its head");
        assert!(fills[crate::anatomy::TORSO as usize].iter().any(|(_, t)| *t == Tissue::Gut));
        for eye in [Tissue::EyeLeft, Tissue::EyeRight] {
            let cells: Vec<_> = head.iter().filter(|(_, t)| *t == eye).map(|(c, _)| *c).collect();
            assert!(!cells.is_empty(), "{eye:?}");
            for c in cells {
                let touches = head.iter().any(|(d, t)| {
                    !matches!(t, Tissue::EyeLeft | Tissue::EyeRight) && (d.0 - c.0).abs() + (d.1 - c.1).abs() + (d.2 - c.2).abs() == 1
                });
                assert!(touches, "{eye:?} at {c:?} is seated");
            }
        }
        let n: usize = fills.iter().map(Vec::len).sum();
        let bare = build::build_weight_g(&b);
        let plates = crate::armour::build(&fills, &crate::armour::whole(crate::armour::WORKS));
        let plate_voxels: usize = plates.iter().map(|(_, _, v)| v.len()).sum();
        // (a plate voxel weighs `armour.plate_g`'s default, 4600 mg)
        let with = bare + plate_voxels as i64 * 4600 / 1000;
        eprintln!("automaton: {n} voxels, {bare} g bare, {plate_voxels} plate voxels, about {with} g plated; man {} g", build::build_weight_g(&build::DEFAULT));
        assert!(bare > build::build_weight_g(&build::DEFAULT), "{bare}");
        assert!((100_000..260_000).contains(&with), "{with}");
        // (the man is untouched)
        assert_eq!(fills_for(&build::DEFAULT).iter().map(Vec::len).sum::<usize>(), 8614);
        assert_eq!(build::build_weight_g(&build::DEFAULT), 76705);
    }

    /// Creatures 6 (the owner, after slice 5): a smooth doll in its own
    /// shell. Its works plate lies flush, one layer, over all of it but its
    /// lenses and its ball joints: no part of it is bare but those; every
    /// plate voxel touches the body (no raised ridge, brow or cop); each
    /// ball is frame where it shows; the plate's edge at a ball is a seam.
    #[test]
    fn the_automaton_is_a_doll_in_a_flush_shell_with_bare_ball_joints() {
        use std::collections::{HashMap, HashSet};
        let b = of(&build::DEFAULT);
        let fills = fills_for(&b);
        let plates = crate::armour::build(&fills, &crate::armour::whole(crate::armour::WORKS));
        assert_eq!(plates.len(), crate::armour::PIECES, "every piece has voxels");
        let og = crate::armour::origins();
        let w = |p: usize, c: [i32; 3]| [0, 1, 2].map(|i| og[p][i] + c[i]);
        let mut body: HashMap<[i32; 3], (usize, [i32; 3], Tissue)> = HashMap::new();
        for (p, f) in fills.iter().enumerate() {
            for &((x, y, z), t) in f {
                let c = [x, y, z].map(i32::from);
                body.insert(w(p, c), (p, c, t));
            }
        }
        let mut plate: HashSet<[i32; 3]> = HashSet::new();
        let mut seam_by_ball = 0;
        for (_, _, v) in plates.iter() {
            for c in v {
                let at = w(c.part as usize, c.at.map(i32::from));
                assert!(!body.contains_key(&at), "a plate voxel lies on the body at {at:?}");
                plate.insert(at);
            }
        }
        const N: [[i32; 3]; 6] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
        let add = |a: [i32; 3], n: [i32; 3]| [a[0] + n[0], a[1] + n[1], a[2] + n[2]];
        for (_, _, v) in plates.iter() {
            for c in v {
                let at = w(c.part as usize, c.at.map(i32::from));
                assert!(N.iter().any(|n| body.contains_key(&add(at, *n))), "plate at {at:?} stands off the body");
                let by_ball = N.iter().any(|n| body.get(&add(at, *n)).is_some_and(|&(p, l, _)| doll_ball_at(p as PartIx, l)));
                if by_ball && c.rgb == [52, 54, 62] {
                    seam_by_ball += 1;
                }
            }
        }
        let (mut bare_ball, mut bare_eye) = (0, 0);
        for (at, &(p, l, t)) in &body {
            let open = N.iter().any(|n| {
                let m = add(*at, *n);
                !body.contains_key(&m) && !plate.contains(&m)
            });
            if !open {
                continue;
            }
            if matches!(t, Tissue::EyeLeft | Tissue::EyeRight) {
                bare_eye += 1;
            } else {
                assert!(doll_ball_at(p as PartIx, l), "{t:?} of part {p} at {l:?} is bare");
                assert_eq!(t, Tissue::Bone, "a ball shows frame");
                bare_ball += 1;
            }
        }
        eprintln!("doll: {} plate voxels, {bare_ball} ball and {bare_eye} lens voxels bare, {seam_by_ball} seam voxels at the balls", plate.len());
        assert_eq!(bare_eye, 4, "both lenses look out");
        assert!(bare_ball > 300, "{bare_ball}");
        assert!(seam_by_ball > 100, "{seam_by_ball}");
    }
}

#[cfg(test)]
mod cord_tests {
    use super::*;
    use crate::anatomy::PARTS;

    /// Every limb has its cords: the wrist's tendons in an arm or hand,
    /// the knee's and heel's in a leg or foot, the feeling nerve in each
    /// limb part.
    #[test]
    fn the_cords_are_laid() {
        let f = fills();
        let mut by = Vec::new();
        for (ix, fill) in f.iter().enumerate() {
            let t = fill.iter().filter(|(_, t)| *t == Tissue::Tendon).count();
            let s = fill.iter().filter(|(_, t)| *t == Tissue::Sense).count();
            let n = fill.iter().filter(|(_, t)| *t == Tissue::Nerve).count();
            by.push((PARTS[ix].id, t, s, n));
        }
        let has = |id: &str, tendon: bool| by.iter().any(|(p, t, s, _)| *p == id && if tendon { *t > 0 } else { *s > 0 });
        assert!(has("lower-left-arm", true) || has("left-hand", true));
        assert!(has("left-leg", true));
        assert!(has("upper-left-arm", false) && has("left-leg", false));
    }
}

