//! Items as matter, slice 3a-1: armour, worn and drawn (design section 16;
//! the mock-up in `docs/superpowers/mockups/2026-11-25-armour/`).
//!
//! Five suits: none, padded cloth, mail, light plate, heavy plate; sixteen
//! pieces by body part. Each piece worn is an item in `Place::Armour`, its
//! voxels built per body from that body's own voxels (its fills for its
//! build), each part in its own frame, joined through the parts' rest-pose
//! origins as the browser's `Voxels.origins` joins them:
//! - cloth and mail lie in place of the skin (the body's surface voxels of a
//!   covered part); plate is a shell outside it, one layer (light) or two
//!   (heavy), built torso first;
//! - plate leaves gaps at the armpits, the inner elbows (front) and the
//!   backs of the knees; its breastplate has a ridge, its helmet a brow
//!   ridge, its knees and elbows raised cops, in brighter steel; light
//!   plate's helmet is open-faced, heavy plate's closed save a dark eye
//!   slit;
//! - where two pieces meet the voxels on the join are a dark seam, where a
//!   piece ends over bare skin a rim in a trim colour, judged on the skin
//!   under each armour voxel; mail and cloth carry their weave's alternate
//!   colour.
//!
//! The builder follows the mock-up's throwaway code (its fractions as
//! there, computed in f64, nothing stored as a float). In this slice armour
//! has no effect on a blow: no strike reads it.

use std::collections::{HashMap, HashSet};

use crate::anatomy;
use crate::schema::PartIx;
use crate::voxels::Fill;

/// The suits, by index: what a `suits` row holds for each piece.
pub const NONE: u8 = 0;
pub const CLOTH: u8 = 1;
pub const MAIL: u8 = 2;
pub const LIGHT_PLATE: u8 = 3;
pub const HEAVY_PLATE: u8 = 4;
/// (Creatures, slice 4, design 8.4) the automaton's own plates: light
/// plate's one-layer shell, of iron, dark with brass rims, made from its
/// own fills and bolted on. Never on a stand of a body of another kind,
/// never in a clone's roll.
pub const WORKS: u8 = 5;
/// (Shellshock, the guns-only mode) power armour: a two-layer shell, its
/// outer layer a black ceramic strike face that stops a round once and
/// shatters round where it was hit, its inner layer aramid (woven
/// para-aramid fibre, gold) that catches what gets through; a closed
/// helmet with a red visor. Made from the cosmetics' "powered-heavy" suit
/// (black, yellow trim). Never on a stand, never in a clone's roll: only
/// the guns-only kits wear it.
pub const POWER: u8 = 6;
/// The suits' names, by index (an armour item's weapon name; the wire's).
pub const SUITS: [&str; 7] = ["none", "cloth", "mail", "light-plate", "heavy-plate", "works-plate", "power-armour"];

/// The sixteen pieces, by index.
pub const HELMET: u8 = 0;
pub const GORGET: u8 = 1;
pub const CUIRASS: u8 = 2;
pub const FAULD: u8 = 3;
pub const UPPER_LEFT: u8 = 4;
pub const UPPER_RIGHT: u8 = 5;
pub const FORE_LEFT: u8 = 6;
pub const FORE_RIGHT: u8 = 7;
pub const GAUNTLET_LEFT: u8 = 8;
pub const GAUNTLET_RIGHT: u8 = 9;
pub const THIGH_LEFT: u8 = 10;
pub const THIGH_RIGHT: u8 = 11;
pub const SHIN_LEFT: u8 = 12;
pub const SHIN_RIGHT: u8 = 13;
pub const BOOT_LEFT: u8 = 14;
pub const BOOT_RIGHT: u8 = 15;
pub const PIECES: usize = 16;
/// The pieces' names, by index.
pub const PIECE_NAMES: [&str; PIECES] = [
    "helmet", "gorget", "cuirass", "fauld", "upper-left", "upper-right", "fore-left", "fore-right",
    "gauntlet-left", "gauntlet-right", "thigh-left", "thigh-right", "shin-left", "shin-right",
    "boot-left", "boot-right",
];

/// What a piece is made of.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Stuff {
    Plate,
    Mail,
    Cloth,
    /// (creatures, slice 4) the works plate's iron
    Iron,
    /// (Shellshock) power armour's ceramic strike face (its inner layer
    /// is aramid: [`Cell::under`])
    Ceramic,
}

impl Stuff {
    /// The item material its voxels are (`items::MATERIALS`).
    pub fn material(self) -> &'static str {
        match self {
            Stuff::Plate => "steel",
            Stuff::Mail => "mail",
            Stuff::Cloth => "cloth",
            Stuff::Iron => "iron",
            Stuff::Ceramic => "ceramic",
        }
    }
    /// The item material a voxel of its inner layer is ([`Cell::under`]):
    /// power armour's aramid backing; the rest are one stuff through.
    pub fn under_material(self) -> &'static str {
        match self {
            Stuff::Ceramic => "aramid",
            _ => self.material(),
        }
    }
    /// Whether it is a shell outside the skin (plate, steel or iron, or
    /// power armour's ceramic).
    pub fn plate(self) -> bool {
        matches!(self, Stuff::Plate | Stuff::Iron | Stuff::Ceramic)
    }
    /// The colour of its shaped details (ridge, brow, cops): brighter
    /// steel; brass on the works plate.
    fn hi(self) -> [u8; 3] {
        match self {
            Stuff::Iron => [196, 156, 82],
            // (power armour: its ridges and cops a lighter black)
            Stuff::Ceramic => [64, 68, 76],
            _ => HI,
        }
    }
    /// (base, seam, rim, alternate) colours, as the mock-up's.
    fn colours(self) -> ([u8; 3], [u8; 3], [u8; 3], Option<[u8; 3]>) {
        match self {
            Stuff::Plate => ([190, 196, 206], [62, 64, 72], [176, 141, 72], None),
            Stuff::Mail => ([138, 142, 150], [58, 44, 34], [96, 72, 50], Some([112, 116, 124])),
            Stuff::Cloth => ([204, 194, 168], [120, 108, 86], [150, 58, 46], Some([184, 174, 148])),
            // (creatures 6: one smooth pale metal, its seams and edges a
            // dark groove; design 8.2's dark iron with brass rims read as
            // a man in armour)
            Stuff::Iron => ([150, 154, 162], [52, 54, 62], [52, 54, 62], None),
            // (power armour: near black, seams blacker, its edges the
            // heavy suit's yellow trim; every third row a shade lighter)
            Stuff::Ceramic => ([34, 36, 41], [14, 14, 17], [214, 178, 40], Some([40, 42, 48])),
        }
    }
}

/// The brighter steel of the shaped details.
const HI: [u8; 3] = [224, 230, 238];
/// The closed helmet's eye slit.
const SLIT: [u8; 3] = [16, 16, 20];
/// (Shellshock) power armour's visor, across its eye line.
const VISOR: [u8; 3] = [214, 44, 40];
/// (Shellshock) power armour's aramid backing (seen once the shell over
/// it is gone), and its weave's other colour.
const ARAMID: [u8; 3] = [196, 158, 58];
const ARAMID_ALT: [u8; 3] = [168, 132, 44];

/// Piece `piece` of suit `suit`: what it is made of and how many layers
/// outside the skin (0: in place of the skin), or `None` when the suit has
/// no such piece.
pub fn spec(suit: u8, piece: u8) -> Option<(Stuff, u8)> {
    let arm_or_body = piece <= FORE_RIGHT;
    let leg = (THIGH_LEFT..=SHIN_RIGHT).contains(&piece);
    match suit {
        LIGHT_PLATE => Some((Stuff::Plate, 1)),
        WORKS => Some((Stuff::Iron, 1)),
        HEAVY_PLATE => Some((Stuff::Plate, 2)),
        POWER => Some((Stuff::Ceramic, 2)),
        MAIL if arm_or_body => Some((Stuff::Mail, 0)),
        MAIL | CLOTH if leg => Some((Stuff::Cloth, 0)),
        CLOTH if arm_or_body => Some((Stuff::Cloth, 0)),
        _ => None,
    }
}

/// The piece a voxel of part `part` at part-local row `y` belongs to; a
/// leg's knee (`knee2`: its lowest and highest rows summed) splits thigh
/// from shin.
pub fn piece_of(part: PartIx, y: i16, knee2: [i32; 2]) -> u8 {
    match part {
        anatomy::HEAD => HELMET,
        anatomy::NECK => GORGET,
        anatomy::TORSO => CUIRASS,
        anatomy::HIPS => FAULD,
        anatomy::UPPER_LEFT_ARM => UPPER_LEFT,
        anatomy::UPPER_RIGHT_ARM => UPPER_RIGHT,
        anatomy::LOWER_LEFT_ARM => FORE_LEFT,
        anatomy::LOWER_RIGHT_ARM => FORE_RIGHT,
        anatomy::LEFT_HAND | anatomy::LEFT_FINGERS => GAUNTLET_LEFT,
        anatomy::RIGHT_HAND | anatomy::RIGHT_FINGERS => GAUNTLET_RIGHT,
        anatomy::LEFT_LEG => {
            if 2 * i32::from(y) > knee2[0] { THIGH_LEFT } else { SHIN_LEFT }
        }
        anatomy::RIGHT_LEG => {
            if 2 * i32::from(y) > knee2[1] { THIGH_RIGHT } else { SHIN_RIGHT }
        }
        anatomy::LEFT_FOOT => BOOT_LEFT,
        _ => BOOT_RIGHT,
    }
}

/// Each part's rest-pose origin in whole voxels, relative to the hips'.
pub fn origins() -> [[i32; 3]; 16] {
    let hips = anatomy::body_pivot(anatomy::HIPS);
    std::array::from_fn(|p| {
        let at = anatomy::body_pivot(p as PartIx);
        [0, 1, 2].map(|i| (at[i] - hips[i]) / crate::voxels::VOXEL_MM)
    })
}

/// One armour voxel: its part, its cell in that part's frame, its colour.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cell {
    pub part: PartIx,
    pub at: [i16; 3],
    pub rgb: [u8; 3],
    /// (Shellshock) of a two-layer shell's inner layer: its stuff's
    /// [`Stuff::under_material`] (power armour's aramid).
    pub under: bool,
}

/// A dense grid of world cells over a box (a cell outside it is empty).
struct Grid {
    lo: [i32; 3],
    dim: [i32; 3],
    cells: Vec<u32>,
}

impl Grid {
    /// A grid over the box of `cells`, two cells wider each way (the shells
    /// lie outside the body).
    fn new(cells: impl Iterator<Item = [i32; 3]>) -> Grid {
        let (mut lo, mut hi) = ([i32::MAX; 3], [i32::MIN; 3]);
        for c in cells {
            for i in 0..3 {
                lo[i] = lo[i].min(c[i]);
                hi[i] = hi[i].max(c[i]);
            }
        }
        if lo[0] > hi[0] {
            return Grid { lo: [0; 3], dim: [0; 3], cells: Vec::new() };
        }
        let lo = lo.map(|v| v - 3);
        let dim = [0, 1, 2].map(|i| hi[i] + 3 - lo[i] + 1);
        Grid { lo, dim, cells: vec![0; (dim[0] * dim[1] * dim[2]) as usize] }
    }
    fn at(&self, w: [i32; 3]) -> Option<usize> {
        let r = [0, 1, 2].map(|i| w[i] - self.lo[i]);
        (0..3).all(|i| r[i] >= 0 && r[i] < self.dim[i]).then(|| ((r[0] * self.dim[1] + r[1]) * self.dim[2] + r[2]) as usize)
    }
    fn insert(&mut self, w: [i32; 3], i: usize) {
        if let Some(k) = self.at(w) {
            self.cells[k] = i as u32 + 1;
        }
    }
    fn get(&self, w: [i32; 3]) -> Option<usize> {
        self.at(w).and_then(|k| self.cells[k].checked_sub(1)).map(|i| i as usize)
    }
}

/// The body's cells by world cell: its part and part-local cell.
struct BodyAt<'a> {
    grid: Grid,
    all: &'a [(PartIx, [i32; 3])],
}

impl BodyAt<'_> {
    fn get(&self, w: &[i32; 3]) -> Option<&(PartIx, [i32; 3])> {
        self.grid.get(*w).map(|i| &self.all[i])
    }
    fn contains_key(&self, w: &[i32; 3]) -> bool {
        self.grid.get(*w).is_some()
    }
}

/// A body's armour for `suit` (the suit of each of its sixteen pieces), from
/// its `fills`: per piece worn, what it is made of and its voxels, in a
/// fixed order. A piece with no voxels is left out.
pub fn build(fills: &[Fill; 16], suit: &[u8; PIECES]) -> Vec<(u8, Stuff, Vec<Cell>)> {
    let og = origins();
    type W = [i32; 3];
    let world = |p: PartIx, c: [i32; 3]| -> W { [0, 1, 2].map(|i| og[p as usize][i] + c[i]) };
    let local = |p: PartIx, w: W| -> [i32; 3] { [0, 1, 2].map(|i| w[i] - og[p as usize][i]) };
    // the body: world cell → (part, local)
    let mut all: Vec<(PartIx, [i32; 3])> = Vec::new();
    for (p, fill) in fills.iter().enumerate() {
        for &((x, y, z), _) in fill {
            all.push((p as PartIx, [i32::from(x), i32::from(y), i32::from(z)]));
        }
    }
    // (a dense grid over the body's box: the builder asks it often)
    let mut body = Grid::new(all.iter().map(|&(p, c)| world(p, c)));
    for (i, &(p, c)) in all.iter().enumerate() {
        body.insert(world(p, c), i);
    }
    let body = BodyAt { grid: body, all: &all };
    let span = |p: PartIx, axis: usize| -> (i32, i32) {
        let vs = fills[p as usize].iter().map(|&((x, y, z), _)| [i32::from(x), i32::from(y), i32::from(z)][axis]);
        let (mut lo, mut hi) = (i32::MAX, i32::MIN);
        for v in vs {
            lo = lo.min(v);
            hi = hi.max(v);
        }
        (lo, hi)
    };
    let knee_span = [span(anatomy::LEFT_LEG, 1), span(anatomy::RIGHT_LEG, 1)];
    let knee2 = [knee_span[0].0 + knee_span[0].1, knee_span[1].0 + knee_span[1].1];
    let piece_at = |p: PartIx, c: [i32; 3]| piece_of(p, c[1] as i16, knee2);
    let closed = matches!(suit[HELMET as usize], HEAVY_PLATE | POWER);
    // (creatures 6: the works plate is the doll's own shell: its helmet
    // covers the face but its lenses, it leaves the ball joints bare, and
    // it has no gaps or raised details of a man's plate)
    let shell_face = suit[HELMET as usize] == WORKS;
    let mut eyes: HashSet<W> = HashSet::new();
    for (p, fill) in fills.iter().enumerate() {
        for &((x, y, z), t) in fill {
            if matches!(t, crate::schema::Tissue::EyeLeft | crate::schema::Tissue::EyeRight) {
                eyes.insert(world(p as PartIx, [i32::from(x), i32::from(y), i32::from(z)]));
            }
        }
    }
    let ball = |p: PartIx, c: [i32; 3]| crate::voxels::doll_ball_at(p, c);
    // the head's box (part-local)
    let (hx0, hx1) = span(anatomy::HEAD, 0);
    let (hy0, hy1) = span(anatomy::HEAD, 1);
    let (hz0, hz1) = span(anatomy::HEAD, 2);
    let (hh, hw) = (f64::from(hy1 - hy0), f64::from(hx1 - hx0) / 2.0);
    let (hx, hz) = (f64::from(hx0 + hx1) / 2.0, f64::from(hz0 + hz1) / 2.0);
    let face = |p: PartIx, c: [i32; 3]| {
        !closed
            && !shell_face
            && p == anatomy::HEAD
            && f64::from(c[2]) > hz
            && f64::from(c[1]) >= f64::from(hy0) + 0.12 * hh
            && f64::from(c[1]) <= f64::from(hy0) + 0.68 * hh
            && (f64::from(c[0]) - hx).abs() <= 0.62 * hw
    };
    let spec_at = |p: PartIx, c: [i32; 3]| -> Option<(Stuff, u8)> {
        if face(p, c) {
            return None;
        }
        let piece = piece_at(p, c);
        spec(suit[piece as usize], piece)
    };
    const N: [[i32; 3]; 6] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    let add = |a: W, n: [i32; 3]| -> W { [a[0] + n[0], a[1] + n[1], a[2] + n[2]] };
    let surface = |w: W| N.iter().any(|n| !body.contains_key(&add(w, *n)));

    #[derive(Clone)]
    struct Cover {
        piece: u8,
        stuff: Stuff,
        part: PartIx,
        at: [i32; 3],
        flush: bool,
        layer: u8,
        src: W,
        hi: bool,
    }
    let mut cover: HashMap<W, Cover> = HashMap::new();
    let mut order_in: Vec<W> = Vec::new(); // (insertion order: deterministic output)
    // in place of the skin
    for &(p, c) in &all {
        let w = world(p, c);
        if let Some((stuff, 0)) = spec_at(p, c)
            && surface(w)
        {
            cover.insert(w, Cover { piece: piece_at(p, c), stuff, part: p, at: c, flush: true, layer: 0, src: w, hi: false });
            order_in.push(w);
        }
    }
    // shells outside, by layers, torso first
    const ORDER: [PartIx; 16] = [2, 3, 1, 0, 4, 8, 5, 9, 12, 14, 6, 7, 10, 11, 13, 15];
    let rank = |p: PartIx| ORDER.iter().position(|&q| q == p).unwrap_or(16);
    for layer in 1..=2u8 {
        // (part, local cell, piece, stuff, src)
        let mut from: Vec<(PartIx, [i32; 3], u8, Stuff, W)> = if layer == 1 {
            all.iter()
                .filter_map(|&(p, c)| match spec_at(p, c) {
                    Some((stuff, l)) if l >= 1 => Some((p, c, piece_at(p, c), stuff, world(p, c))),
                    _ => None,
                })
                .collect()
        } else {
            order_in
                .iter()
                .filter_map(|w| cover.get(w))
                .filter(|c| !c.flush && c.layer == 1 && spec(suit[c.piece as usize], c.piece).is_some_and(|(_, l)| l >= 2))
                .map(|c| (c.part, c.at, c.piece, c.stuff, c.src))
                .collect()
        };
        from.sort_by_key(|f| rank(f.0));
        for (p, c, piece, stuff, src) in from {
            if stuff == Stuff::Iron && eyes.contains(&src) {
                continue;
            }
            for n in N {
                let at = add(c, n);
                let w = world(p, at);
                if body.contains_key(&w) || cover.contains_key(&w) || face(p, at) {
                    continue;
                }
                // (a ball stands bare: no plate over it, and from it only
                // into the doll's own skin beside it, where the plate meets it)
                if stuff == Stuff::Iron && (ball(p, at) || (ball(p, c) && !crate::voxels::doll_inside(p, at))) {
                    continue;
                }
                if p == anatomy::HEAD && face(anatomy::HEAD, c) {
                    continue;
                }
                cover.insert(w, Cover { piece, stuff, part: p, at, flush: false, layer, src, hi: false });
                order_in.push(w);
            }
        }
    }
    let plate = |c: &Cover| c.stuff.plate();
    let o = |p: PartIx| og[p as usize];
    // the plate gaps: the armpits, the inner elbows (front), the backs of the knees
    let mid = |p: PartIx, axis: usize| -> f64 {
        let (lo, hi) = span(p, axis);
        f64::from(o(p)[axis]) + f64::from(lo + hi) / 2.0
    };
    let knee_w = |p: PartIx| f64::from(o(p)[1]) + f64::from(if p == anatomy::LEFT_LEG { knee2[0] } else { knee2[1] }) / 2.0;
    let mut gap: Vec<W> = Vec::new();
    for w in &order_in {
        let Some(c) = cover.get(w) else { continue };
        if !plate(c) || c.stuff == Stuff::Iron {
            continue;
        }
        let [x, y, z] = *w;
        for (up, fore) in [(anatomy::UPPER_LEFT_ARM, anatomy::LOWER_LEFT_ARM), (anatomy::UPPER_RIGHT_ARM, anatomy::LOWER_RIGHT_ARM)] {
            let (s0, e) = (o(up), o(fore));
            let side = if s0[0] < 0 { -1 } else { 1 };
            if c.part == anatomy::TORSO
                && y <= s0[1] - 2
                && y >= s0[1] - 5
                && (x - s0[0]) * side <= 0
                && (x - s0[0]) * side >= -2
                && (z - o(anatomy::TORSO)[2]).abs() <= 2
            {
                gap.push(*w);
            }
            if (c.part == up || c.part == fore) && (y - e[1]).abs() <= 1 && f64::from(z) > mid(fore, 2) {
                gap.push(*w);
            }
        }
        for p in [anatomy::LEFT_LEG, anatomy::RIGHT_LEG] {
            if c.part == p && (f64::from(y) - knee_w(p)).abs() <= 1.0 && f64::from(z) < mid(p, 2) {
                gap.push(*w);
            }
        }
    }
    let mut gap_src: HashSet<W> = HashSet::new();
    for w in &gap {
        if let Some(c) = cover.remove(w) {
            gap_src.insert(c.src);
        }
    }
    // shaped details: extra voxels in brighter steel
    let mut extra: Vec<(W, PartIx)> = Vec::new();
    let mut extra_at: HashSet<W> = HashSet::new();
    let free = |w: &W, cover: &HashMap<W, Cover>, extra_at: &HashSet<W>| !body.contains_key(w) && !cover.contains_key(w) && !extra_at.contains(w);
    // the breastplate's ridge, down the middle of its front
    let torso_x = o(anatomy::TORSO)[0];
    let mut front: HashMap<(i32, i32), i32> = HashMap::new();
    let mut cu_y: Vec<i32> = Vec::new();
    for w in &order_in {
        if let Some(c) = cover.get(w)
            && plate(c)
            && c.stuff != Stuff::Iron
            && c.piece == CUIRASS
        {
            let e = front.entry((w[0], w[1])).or_insert(w[2]);
            *e = (*e).max(w[2]);
            cu_y.push(w[1]);
        }
    }
    if let (Some(&y0), Some(&y1)) = (cu_y.iter().min(), cu_y.iter().max()) {
        let mut keys: Vec<(i32, i32)> = front.keys().copied().collect();
        keys.sort_unstable();
        for (x, y) in keys {
            let z = front[&(x, y)];
            if x == torso_x && f64::from(y) > f64::from(y0) + 0.25 * f64::from(y1 - y0) && y < y1 - 1 {
                let b = [x, y, z + 1];
                if free(&b, &cover, &extra_at) {
                    extra.push((b, anatomy::TORSO));
                    extra_at.insert(b);
                }
                if let Some(c) = cover.get_mut(&[x, y, z]) {
                    c.hi = true;
                }
            }
        }
    }
    // the helmet's brow ridge, a ring one voxel out at the top of the face
    let brow = o(anatomy::HEAD)[1] + (f64::from(hy0) + 0.68 * hh).round() as i32 + 1;
    for w in order_in.clone() {
        let Some(c) = cover.get(&w) else { continue };
        if !plate(c) || c.stuff == Stuff::Iron || c.piece != HELMET || w[1] != brow {
            continue;
        }
        for n in [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] {
            let b = add(w, n);
            if free(&b, &cover, &extra_at) {
                extra.push((b, anatomy::HEAD));
                extra_at.insert(b);
            }
        }
    }
    // knee cops at the front, elbow cops at the back
    for p in [anatomy::LEFT_LEG, anatomy::RIGHT_LEG] {
        let pts: Vec<W> = order_in
            .iter()
            .filter(|w| cover.get(*w).is_some_and(|c| plate(c) && c.stuff != Stuff::Iron && c.part == p) && (f64::from(w[1]) - knee_w(p)).abs() <= 1.0)
            .copied()
            .collect();
        if let Some(zf) = pts.iter().map(|w| w[2]).max() {
            for w in pts.iter().filter(|w| w[2] == zf) {
                let b = [w[0], w[1], w[2] + 1];
                if free(&b, &cover, &extra_at) {
                    extra.push((b, p));
                    extra_at.insert(b);
                }
                if let Some(c) = cover.get_mut(w) {
                    c.hi = true;
                }
            }
        }
    }
    for (up, fore) in [(anatomy::UPPER_LEFT_ARM, anatomy::LOWER_LEFT_ARM), (anatomy::UPPER_RIGHT_ARM, anatomy::LOWER_RIGHT_ARM)] {
        let e = o(fore);
        let pts: Vec<W> = order_in
            .iter()
            .filter(|w| cover.get(*w).is_some_and(|c| plate(c) && c.stuff != Stuff::Iron && (c.part == up || c.part == fore)) && (w[1] - e[1]).abs() <= 1)
            .copied()
            .collect();
        if let Some(zb) = pts.iter().map(|w| w[2]).min() {
            for w in pts.iter().filter(|w| w[2] == zb) {
                let b = [w[0], w[1], w[2] - 1];
                if free(&b, &cover, &extra_at) {
                    extra.push((b, fore));
                    extra_at.insert(b);
                }
                if let Some(c) = cover.get_mut(w) {
                    c.hi = true;
                }
            }
        }
    }
    // seams and rims, judged on the body under each armour voxel
    let piece_of_body = |w: &W| -> Option<u8> {
        let &(p, c) = body.get(w)?;
        spec_at(p, c).map(|_| piece_at(p, c))
    };
    let eye_y = o(anatomy::HEAD)[1] + (f64::from(hy0) + 0.55 * hh).round() as i32;
    let head_o = o(anatomy::HEAD);
    let mut out: HashMap<u8, (Stuff, Vec<Cell>)> = HashMap::new();
    let cell = |p: PartIx, at: [i32; 3], rgb: [u8; 3]| Cell { part: p, at: at.map(|v| v as i16), rgb, under: false };
    for w in &order_in {
        let Some(c) = cover.get(w) else { continue };
        let (base, seam_rgb, rim_rgb, alt) = c.stuff.colours();
        let (mut seam, mut rim) = (false, false);
        for n in N {
            let nb = add(c.src, n);
            let Some(&(np, nc)) = body.get(&nb) else { continue };
            if !surface(world(np, nc)) {
                continue;
            }
            // (creatures 6: the works plate's edge at a ball joint is a seam)
            if c.stuff == Stuff::Iron && ball(np, nc) {
                seam = true;
            }
            match piece_of_body(&nb) {
                None => rim = true,
                Some(_) if gap_src.contains(&nb) => rim = true,
                Some(piece) if piece != c.piece => seam = true,
                _ => {}
            }
        }
        let [x, y, z] = *w;
        let weave = match c.stuff {
            Stuff::Mail => (x + y + z) & 1 != 0,
            _ => y.rem_euclid(3) == 0,
        };
        let mut rgb = match alt {
            Some(a) if weave => a,
            _ => base,
        };
        if c.hi {
            rgb = c.stuff.hi();
        }
        if rim {
            rgb = rim_rgb;
        }
        if seam {
            rgb = seam_rgb;
        }
        if closed
            && c.piece == HELMET
            && y == eye_y
            && f64::from(z) > f64::from(head_o[2]) + hz
            && (f64::from(x) - (f64::from(head_o[0]) + hx)).abs() <= 0.6 * hw
        {
            rgb = if c.stuff == Stuff::Ceramic { VISOR } else { SLIT };
        }
        // (power armour's inner layer: aramid, gold, under the shell)
        let under = c.stuff == Stuff::Ceramic && !c.flush && c.layer == 1;
        if under {
            rgb = if weave { ARAMID_ALT } else { ARAMID };
        }
        out.entry(c.piece).or_insert((c.stuff, Vec::new())).1.push(Cell { under, ..cell(c.part, c.at, rgb) });
    }
    for (w, p) in extra {
        let at = local(p, w);
        let piece = piece_at(p, at);
        if let Some(e) = out.get_mut(&piece) {
            let hi = e.0.hi();
            e.1.push(cell(p, at, hi));
        }
    }
    let mut pieces: Vec<(u8, Stuff, Vec<Cell>)> = out.into_iter().map(|(p, (s, v))| (p, s, v)).filter(|(_, _, v)| !v.is_empty()).collect();
    pieces.sort_by_key(|(p, ..)| *p);
    pieces
}

/// A clone's suit rolled piece kind by piece kind from `seed` (its spawn
/// draw with a constant of its own, as its body's): each kind none or one of
/// the four suits' (left and right alike); a suit with no such piece gives
/// none.
pub fn roll(seed: u64) -> [u8; PIECES] {
    let mut s = seed ^ 0x4152_4d4f_5552_0003;
    let mut next = || {
        // splitmix64
        s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = s;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    };
    let mut out = [NONE; PIECES];
    // (the kinds: each a list of pieces rolled together)
    for kind in KINDS {
        let suit = (next() % 5) as u8;
        for &piece in kind {
            out[piece as usize] = if spec(suit, piece).is_some() { suit } else { NONE };
        }
    }
    out
}

/// The suit a new clone spawns in (the session's spawn, from its draw
/// `seed`): with `clone.stand` on (above 0, the armour stand's slice 2) none,
/// as it dresses at its own stand; at 0 its roll ([`roll`]), as before 6d.
pub fn spawn_suit(r: &crate::schema::ArenaRead<'_>, seed: u64) -> fold3::Result<[u8; PIECES]> {
    Ok(if crate::tuning::value_in(r, "clone.stand")? > 0 { [NONE; PIECES] } else { roll(seed) })
}

/// A whole suit: every piece of suit `suit` (those it has).
pub fn whole(suit: u8) -> [u8; PIECES] {
    std::array::from_fn(|p| if spec(suit, p as u8).is_some() { suit } else { NONE })
}

// ---- worn on a body (the server's items) ----

use crate::schema::{ArenaWrite, BodyId, Holder, ItemId, ItemRow, ItemVoxel, Place, Suit};

/// The armour items `body` wears, read with this transaction's writes:
/// (item, piece).
pub fn worn(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<(ItemId, u8)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items on it, not every item)
    for (id, row) in crate::items::held_now(tx, Holder::Body(body))? {
        if let Place::Armour { body: b, piece } = row.at
            && b == body
        {
            out.push((id, piece));
        }
    }
    Ok(out)
}

/// Take off everything `body` wears: its armour items and their voxels go.
pub fn undress(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    for (id, _) in worn(tx, body)? {
        tx.items.remove(&id)?;
        crate::items::forget(tx, id)?;
    }
    Ok(())
}

// ---- the armour stand (6d, slice 1) ----

/// The first item id a piece on a stand takes: the stands' pieces take ids
/// from here up, so no other item's id moves for them
/// ([`crate::items::top_id`] looks below it).
pub const STAND_FIRST: ItemId = 1 << 20;

/// The piece kinds, each the pieces taken together (left and right alike),
/// head to feet; the clone's roll draws by them.
pub const KINDS: [&[u8]; 10] = [
    &[HELMET],
    &[GORGET],
    &[CUIRASS],
    &[FAULD],
    &[UPPER_LEFT, UPPER_RIGHT],
    &[FORE_LEFT, FORE_RIGHT],
    &[GAUNTLET_LEFT, GAUNTLET_RIGHT],
    &[THIGH_LEFT, THIGH_RIGHT],
    &[SHIN_LEFT, SHIN_RIGHT],
    &[BOOT_LEFT, BOOT_RIGHT],
];

/// The kind piece `piece` is of: it and its other side, if it has one.
pub fn kind_of(piece: u8) -> &'static [u8] {
    KINDS.iter().find(|k| k.contains(&piece)).copied().unwrap_or(&[])
}

/// Suit `suit` built whole for a body of `build`'s shape ([`build`] with
/// [`whole`]), made once per shape and suit.
fn whole_built(build: &crate::build::Build, suit: u8) -> std::sync::Arc<Vec<(u8, Stuff, Vec<Cell>)>> {
    use std::sync::{Arc, Mutex, OnceLock};
    type Made = HashMap<([i32; 5], u8), Arc<Vec<(u8, Stuff, Vec<Cell>)>>>;
    static MADE: OnceLock<Mutex<Made>> = OnceLock::new();
    let key = (build.shape_key(), suit);
    let made = MADE.get_or_init(Default::default);
    if let Some(m) = made.lock().expect("the suits' lock").get(&key) {
        return m.clone();
    }
    let m = Arc::new(self::build(&crate::voxels::fills_for(build), &whole(suit)));
    made.lock().expect("the suits' lock").insert(key, m.clone());
    m
}

/// The voxels of piece `piece` of suit `suit` made new for a body of
/// `build`'s shape: as it hangs on the stand before it is ever worn.
pub fn fresh(build: &crate::build::Build, suit: u8, piece: u8) -> Vec<ItemVoxel> {
    let built = whole_built(build, suit);
    let Some((_, stuff, cells)) = built.iter().find(|(p, ..)| *p == piece) else {
        return Vec::new();
    };
    let index = |name: &str| crate::items::MATERIALS.iter().position(|m| *m == name).unwrap_or(0) as u8;
    let (material, under) = (index(stuff.material()), index(stuff.under_material()));
    cells
        .iter()
        .map(|c| ItemVoxel {
            x: c.at[0],
            y: c.at[1],
            z: c.at[2],
            material: if c.under { under } else { material },
            purpose: crate::items::PLAIN,
            zone: crate::items::NO_ZONE,
            state: crate::items::WHOLE,
            mark: 0,
            rgb: c.rgb,
            matter: Vec::new(),
            part: c.part,
        })
        .collect()
}

/// What the browser is sent for item `item`, a piece on a stand never
/// worn (it has no stored voxels): its voxels made new for its body's
/// shape. `None` for any other item.
pub fn fresh_of(r: &crate::schema::ArenaRead<'_>, item: ItemId) -> fold3::Result<Option<Vec<ItemVoxel>>> {
    let Some(ItemRow { at: Place::Stand { body, suit, piece }, .. }) = r.items.get(&item)? else {
        return Ok(None);
    };
    if r.item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_some() {
        return Ok(None);
    }
    Ok(Some(fresh(&crate::growth::formed(r, body)?, suit, piece)))
}

/// Every piece on `body`'s stand, read with this transaction's writes
/// (of the items there before it): (item, suit, piece).
fn stand_of(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<(ItemId, u8, u8)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items on it, not every item)
    for (id, row) in crate::items::held_now(tx, Holder::Body(body))? {
        if id >= STAND_FIRST
            && let Place::Stand { body: b, suit, piece } = row.at
            && b == body
        {
            out.push((id, suit, piece));
        }
    }
    Ok(out)
}

/// Fill `body`'s stand anew: every piece of every suit it wore goes, and
/// so does every piece on its stand that was ever worn (its voxels too);
/// every piece of the four suits then hangs new, its voxels unmade
/// ([`fresh`]): a piece still new stays as it is (a refill of a full,
/// unworn stand writes nothing). Returns each piece's item by (suit,
/// piece).
pub fn refill(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<HashMap<(u8, u8), ItemId>> {
    undress(tx, body)?;
    // (creatures, slice 4: a kind with a suit of its own, the automaton's
    // works plate, has it hung too, to be worn at once; no other body's
    // stand holds it)
    let own = crate::creature::row_in(tx, body)?.suit;
    // (shellshock: power armour is hung only to be worn at once, by a body
    // whose suit names it: no stand keeps it)
    // (the gun range: its stands hang power armour for anyone to take)
    let power = crate::place::is_range() || tx.suits.get(&body)?.is_some_and(|s| s.pieces.contains(&POWER));
    let mut hung = HashMap::new();
    for (id, suit, piece) in stand_of(tx, body)? {
        let worn = tx.read().item_voxels.range((id, 0)..=(id, u16::MAX)).next().is_some();
        let foreign = (suit == WORKS && own != Some(WORKS)) || (suit == POWER && !power);
        if worn || foreign || hung.contains_key(&(suit, piece)) || spec(suit, piece).is_none() {
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        } else {
            hung.insert((suit, piece), id);
        }
    }
    let mut next = STAND_FIRST;
    for suit in [CLOTH, MAIL, LIGHT_PLATE, HEAVY_PLATE].into_iter().chain(own).chain(power.then_some(POWER)) {
        for piece in 0..PIECES as u8 {
            if spec(suit, piece).is_none() || hung.contains_key(&(suit, piece)) {
                continue;
            }
            while tx.items.get(&next)?.is_some() {
                next = next.saturating_add(1);
            }
            tx.items.upsert(
                next,
                ItemRow { weapon: SUITS[suit as usize].to_string(), home: -1, at: Place::Stand { body, suit, piece } },
            )?;
            hung.insert((suit, piece), next);
        }
    }
    Ok(hung)
}

/// Item `item` (piece `piece`) worn by `body`, its voxels made new for
/// `build` (suit `suit`) when `make`.
fn put_on(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    item: ItemId,
    suit: u8,
    piece: u8,
    build: &crate::build::Build,
    make: bool,
) -> fold3::Result<()> {
    if make {
        crate::items::forget(tx, item)?;
        for (i, v) in fresh(build, suit, piece).into_iter().enumerate() {
            let Ok(i) = u16::try_from(i) else { break };
            tx.item_voxels.upsert((item, i), v)?;
        }
    }
    tx.items.upsert(item, ItemRow { weapon: SUITS[suit as usize].to_string(), home: -1, at: Place::Armour { body, piece } })
}

/// `body`'s armour made anew for its suit (its `suits` row; none without
/// one) from the fills of `build` (what its voxels are): its stand is
/// filled anew ([`refill`]: what it wore goes) and each piece its suit
/// names is taken from it, its voxels whole.
pub fn dress(tx: &mut ArenaWrite<'_>, body: BodyId, build: &crate::build::Build) -> fold3::Result<()> {
    let hung = refill(tx, body)?;
    let Some(suit) = tx.suits.get(&body)? else {
        return Ok(());
    };
    for piece in 0..PIECES as u8 {
        let s = suit.pieces[piece as usize];
        if let Some(&item) = hung.get(&(s, piece)) {
            put_on(tx, body, item, s, piece, build, true)?;
        }
    }
    Ok(())
}

/// A take at the stand refused, with its reason.
#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

/// `body` (1 the player, 2 the clone) takes the kind of piece `piece` of
/// suit `suit` from its own stand, in one transaction (a `don` line; the
/// one take for both bodies):
/// - what of that kind hangs there (both sides of a pair) is worn at
///   once, its voxels as they hang (made new if it was never worn), and
///   any piece of that kind it wore goes back to its own place on its
///   stand, damage and all (a piece with no voxels left is gone);
/// - with none of it hanging, a piece of that kind and suit it wears goes
///   back (taking off).
///
/// Its `suits` row follows what it wears. Refused, with nothing written,
/// when: `body` is neither; there is no such suit or piece; the suit has
/// no such piece; `body` is dead or unconscious; nothing of that kind
/// hangs and it wears none of it from that suit. A body takes only from
/// its own stand: there is no line for the other's.
pub fn don(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, suit: u8, piece: u8) -> Result<(), String> {
    don_from(db, body, body, suit, piece, 0)
}

/// [`don`] at stand `from`'s stand (armour, finished: either body may take
/// from the other's, to deny it). At its own stand, as [`don`]. At the
/// other's: only a take (nothing is put back there); what it wore of
/// that kind is laid at its feet as loose armour (TAB can wear it again);
/// a piece worn before must [`crate::strap::fits`] it, one never worn is
/// made for it. `now_ms` stamps the laid pieces.
pub fn don_from(
    db: &fold3::schema::Db<crate::schema::Arena>,
    body: BodyId,
    from: BodyId,
    suit: u8,
    piece: u8,
    now_ms: u64,
) -> Result<(), String> {
    use crate::bodies::{CLONE, PLAYER};
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter takes from a stand, not body {body}"));
    }
    if from != PLAYER && from != CLONE {
        return Err(format!("there is no stand of body {from}"));
    }
    if suit == NONE || usize::from(suit) >= SUITS.len() {
        return Err(format!("there is no suit {suit} on a stand"));
    }
    if usize::from(piece) >= PIECES {
        return Err(format!("there is no piece {piece}"));
    }
    if spec(suit, piece).is_none() {
        return Err(format!("{} has no {}", SUITS[suit as usize], PIECE_NAMES[piece as usize]));
    }
    db.write(|tx| {
        let r = tx.read();
        // (creatures, slice 4: an automaton's plates are bolted on, and
        // its own are on no stand)
        if suit == WORKS || crate::creature::row_of(&r, body)?.bolted {
            return refuse("Its plates are bolted on.".to_string());
        }
        let (_, alive) = crate::caps::read(&r, body)?;
        if alive & (1 << crate::caps::ALIVE) == 0 {
            return refuse(format!("body {body} is dead"));
        }
        if alive & (1 << crate::caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} is unconscious"));
        }
        let build = crate::growth::formed(&r, body)?;
        let kind = kind_of(piece);
        if from != body {
            return take_other(tx, body, from, suit, kind, &build, now_ms);
        }
        let stand = stand_of(tx, body)?;
        let worn = worn(tx, body)?;
        // (each with whether it was never worn: its voxels are made as it is put on)
        let mut hanging: Vec<(ItemId, u8, bool)> = Vec::new();
        for &(id, s, p) in &stand {
            if s == suit && kind.contains(&p) {
                hanging.push((id, p, r.item_voxels.range((id, 0)..=(id, u16::MAX)).next().is_none()));
            }
        }
        let wearing: Vec<(ItemId, u8)> = worn.iter().filter(|(_, p)| kind.contains(p)).copied().collect();
        let mut back = Vec::new();
        for &(id, p) in &wearing {
            back.push((id, p, suit_of(tx, id)?));
        }
        if hanging.is_empty() {
            back.retain(|&(_, _, s)| s == suit);
            if back.is_empty() {
                return refuse(format!(
                    "body {body}'s stand has no {} {}",
                    SUITS[suit as usize],
                    PIECE_NAMES[piece as usize]
                ));
            }
        }
        for (id, p, s) in back {
            hang_back(tx, body, id, s, p)?;
        }
        for (id, p, unmade) in hanging {
            put_on(tx, body, id, suit, p, &build, unmade)?;
        }
        // (its suits row: what it wears now)
        let mut pieces = tx.suits.get(&body)?.map_or([NONE; PIECES], |s| s.pieces);
        for &p in kind {
            pieces[p as usize] = NONE;
        }
        for (id, p) in worn_now(tx, body, kind, &stand, &worn)? {
            pieces[p as usize] = suit_of(tx, id)?;
        }
        if pieces.iter().all(|&s| s == NONE) {
            tx.suits.remove(&body)?;
        } else {
            tx.suits.upsert(body, Suit { pieces })?;
        }
        Ok(())
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not take from the stand: {e}"),
    })
}

/// [`don_from`] at the other body's stand: what hangs there of `kind` in
/// `suit` is worn by `body`; what `body` wore of that kind lies at its feet.
fn take_other(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    from: BodyId,
    suit: u8,
    kind: &[u8],
    build: &crate::build::Build,
    now_ms: u64,
) -> fold3::Result<()> {
    let r = tx.read();
    let mut hanging: Vec<(ItemId, u8, bool)> = Vec::new();
    for (id, s, p) in stand_of(tx, from)? {
        if s == suit && kind.contains(&p) {
            hanging.push((id, p, r.item_voxels.range((id, 0)..=(id, u16::MAX)).next().is_none()));
        }
    }
    if hanging.is_empty() {
        return refuse("Nothing of that hangs there.".to_string());
    }
    for &(id, _, unmade) in &hanging {
        if !unmade && !crate::strap::fits(&r, body, id)? {
            return refuse("It doesn't fit.".to_string());
        }
    }
    for (id, p) in worn(tx, body)?.into_iter().filter(|(_, p)| kind.contains(p)) {
        crate::bodies::put_on_floor(tx, id, body, now_ms, [0; 6])?;
        tx.shed.upsert(id, p)?;
        crate::strap::set_piece(tx, body, p, NONE)?;
    }
    for (id, p, unmade) in hanging {
        put_on(tx, body, id, suit, p, build, unmade)?;
        crate::strap::set_piece(tx, body, p, suit)?;
    }
    Ok(())
}

/// Armour, finished: each body's stand hangs a new piece at a place left
/// empty for `armour.refill_ms` while that body does not wear that piece
/// of that suit (taken by the other, destroyed, or left lying). The time
/// each place has stood empty is kept in memory (a restart starts it
/// again). Writes only when a piece is hung. `now_ms` the server's clock.
pub fn restock(db: &fold3::schema::Db<crate::schema::Arena>, now_ms: u64) -> fold3::Result<()> {
    use std::sync::{Mutex, OnceLock};
    static EMPTY: OnceLock<Mutex<HashMap<(BodyId, u8, u8), u64>>> = OnceLock::new();
    let empty = EMPTY.get_or_init(Default::default);
    let wait = db.read(|r| crate::tuning::value_in(r, "armour.refill_ms"))? / 1000;
    if wait <= 0 {
        return Ok(());
    }
    let due: Vec<(BodyId, u8, u8)> = db.read(|r| {
        let mut have: std::collections::HashSet<(BodyId, u8, u8)> = Default::default();
        let mut bodies_seen: std::collections::HashSet<BodyId> = Default::default();
        // (performance pass, slice 4: what is on the two bodies with
        // stands to refill, not every item)
        for body in [crate::bodies::PLAYER, crate::bodies::CLONE] {
            for (id, item) in crate::items::held(r, Holder::Body(body))? {
                match item.at {
                    Place::Stand { body, suit, piece } if id >= STAND_FIRST => {
                        have.insert((body, suit, piece));
                        bodies_seen.insert(body);
                    }
                    Place::Armour { body, piece } => {
                        if let Some(suit) = SUITS.iter().position(|s| *s == item.weapon) {
                            have.insert((body, suit as u8, piece));
                        }
                    }
                    _ => {}
                }
            }
        }
        let mut gone = Vec::new();
        let mut held = empty.lock().expect("the stands' lock");
        for body in [crate::bodies::PLAYER, crate::bodies::CLONE] {
            // (a body with no stand at all, before its first refill: left be)
            if !bodies_seen.contains(&body) {
                continue;
            }
            // (the gun range: its stands' power armour refills too)
            for suit in [CLOTH, MAIL, LIGHT_PLATE, HEAVY_PLATE].into_iter().chain(crate::place::is_range().then_some(POWER)) {
                for piece in 0..PIECES as u8 {
                    if spec(suit, piece).is_none() {
                        continue;
                    }
                    let key = (body, suit, piece);
                    if have.contains(&key) {
                        held.remove(&key);
                        continue;
                    }
                    let since = *held.entry(key).or_insert(now_ms);
                    if now_ms.saturating_sub(since) >= wait as u64 {
                        gone.push(key);
                    }
                }
            }
        }
        Ok::<_, fold3::Error>(gone)
    })?;
    if due.is_empty() {
        return Ok(());
    }
    db.write(|tx| {
        let mut next = STAND_FIRST;
        for &(body, suit, piece) in &due {
            if stand_of(tx, body)?.iter().any(|&(_, s, p)| s == suit && p == piece) {
                continue;
            }
            while tx.items.get(&next)?.is_some() {
                next = next.saturating_add(1);
            }
            tx.items.upsert(next, ItemRow { weapon: SUITS[suit as usize].to_string(), home: -1, at: Place::Stand { body, suit, piece } })?;
        }
        Ok(())
    })?;
    let mut held = empty.lock().expect("the stands' lock");
    for key in due {
        held.remove(&key);
    }
    Ok(())
}

/// The suit armour item `id` is of (its weapon name), 0 for none.
pub(crate) fn suit_of(tx: &ArenaWrite<'_>, id: ItemId) -> fold3::Result<u8> {
    Ok(tx.items.get(&id)?.and_then(|row| SUITS.iter().position(|s| *s == row.weapon)).unwrap_or(0) as u8)
}

/// The pieces of `kind` `body` wears, read with this transaction's writes
/// (of the items it wore or that hung on its stand before it).
fn worn_now(
    tx: &ArenaWrite<'_>,
    body: BodyId,
    kind: &[u8],
    stand: &[(ItemId, u8, u8)],
    worn: &[(ItemId, u8)],
) -> fold3::Result<Vec<(ItemId, u8)>> {
    let mut out = Vec::new();
    for id in stand.iter().map(|s| s.0).chain(worn.iter().map(|w| w.0)) {
        if let Some(ItemRow { at: Place::Armour { body: b, piece }, .. }) = tx.items.get(&id)?
            && b == body
            && kind.contains(&piece)
        {
            out.push((id, piece));
        }
    }
    Ok(out)
}

/// Item `item`, piece `piece` of suit `suit` that `body` wore, back on its
/// own place on its stand with its voxels as they are; gone when none are
/// left (destroyed).
fn hang_back(tx: &mut ArenaWrite<'_>, body: BodyId, item: ItemId, suit: u8, piece: u8) -> fold3::Result<()> {
    let left = tx.read().item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_some();
    if !left || suit == NONE || spec(suit, piece).is_none() {
        tx.items.remove(&item)?;
        return crate::items::forget(tx, item);
    }
    tx.items.upsert(item, ItemRow { weapon: SUITS[suit as usize].to_string(), home: -1, at: Place::Stand { body, suit, piece } })
}

/// `body`'s suit set to `pieces` and its armour made anew for its current
/// build (the ` menu, the chooser's suit).
pub fn set_suit(tx: &mut ArenaWrite<'_>, body: BodyId, pieces: [u8; PIECES]) -> fold3::Result<()> {
    if pieces.iter().all(|&s| s == NONE) {
        tx.suits.remove(&body)?;
    } else {
        tx.suits.upsert(body, Suit { pieces })?;
    }
    let build = crate::build::of(&tx.read(), body)?;
    dress(tx, body, &build)
}

/// [`set_suit`] for a body just written as `build` in this transaction.
pub fn set_suit_built(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    pieces: [u8; PIECES],
    build: &crate::build::Build,
) -> fold3::Result<()> {
    if pieces.iter().all(|&s| s == NONE) {
        tx.suits.remove(&body)?;
    } else {
        tx.suits.upsert(body, Suit { pieces })?;
    }
    dress(tx, body, build)
}

/// What `body` (1 the player, 2 the clone) is given by a `suit` line: the
/// whole of suit `suit` (0..=4), in one transaction.
pub fn choose(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, suit: u8) -> Result<(), String> {
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter wears a suit, not body {body}"));
    }
    if usize::from(suit) >= SUITS.len() {
        return Err(format!("there is no suit {suit}"));
    }
    // (creatures, slice 4: the works plate is an automaton's own, bolted on)
    if suit == WORKS {
        return Err("Its plates are bolted on.".into());
    }
    db.write(|tx| set_suit(tx, body, whole(suit))).map_err(|e| e.to_string())
}

/// The dead clone's armour stays on its corpse, body `corpse`.
pub fn to_corpse(tx: &mut ArenaWrite<'_>, from: BodyId, corpse: BodyId) -> fold3::Result<()> {
    for (id, piece) in worn(tx, from)? {
        if let Some(row) = tx.items.get(&id)? {
            tx.items.upsert(id, ItemRow { at: Place::Armour { body: corpse, piece }, ..row })?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema;

    fn arena() -> fold3::schema::Db<schema::Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn wearing(db: &fold3::schema::Db<schema::Arena>, body: BodyId) -> Vec<(u8, String, usize)> {
        db.read(|r| -> fold3::Result<_> {
            let mut out = Vec::new();
            for row in r.items.iter() {
                let (id, i) = row?;
                if let Place::Armour { body: b, piece } = i.at
                    && b == body
                {
                    out.push((piece, i.weapon, crate::items::voxels_of(r, id)?.len()));
                }
            }
            out.sort();
            Ok(out)
        })
        .unwrap()
    }

    /// A suit put on either body: one item per piece, worn, with its
    /// voxels each on its part; R keeps the player's (made fresh) and the
    /// clone's goes; none takes it all off.
    #[test]
    fn a_suit_is_worn_kept_through_r_and_taken_off() {
        let db = arena();
        choose(&db, PLAYER, LIGHT_PLATE).unwrap();
        choose(&db, CLONE, MAIL).unwrap();
        let p = wearing(&db, PLAYER);
        assert_eq!(p.len(), PIECES);
        assert!(p.iter().all(|(_, w, n)| w == "light-plate" && *n > 0));
        let c = wearing(&db, CLONE);
        assert_eq!(c.iter().map(|(p, ..)| *p).collect::<Vec<_>>(), (0..PIECES as u8).filter(|&p| spec(MAIL, p).is_some()).collect::<Vec<_>>());
        bodies::each_item_in_one_place(&db);
        // each voxel's part is its piece's
        db.read(|r| -> fold3::Result<()> {
            for row in r.items.iter() {
                let (id, i) = row?;
                if let Place::Armour { piece, .. } = i.at {
                    for v in crate::items::voxels_of(r, id)? {
                        match piece {
                            HELMET => assert_eq!(v.part, anatomy::HEAD),
                            CUIRASS => assert_eq!(v.part, anatomy::TORSO),
                            BOOT_LEFT => assert_eq!(v.part, anatomy::LEFT_FOOT),
                            _ => {}
                        }
                    }
                }
            }
            Ok(())
        })
        .unwrap();
        bodies::reset(&db).unwrap();
        assert_eq!(wearing(&db, PLAYER), p);
        assert!(wearing(&db, CLONE).is_empty());
        bodies::each_item_in_one_place(&db);
        choose(&db, PLAYER, NONE).unwrap();
        assert!(wearing(&db, PLAYER).is_empty());
        assert!(choose(&db, PLAYER, 5).is_err());
        assert!(choose(&db, 17, 1).is_err());
    }

    /// A body chosen in the chooser wears its suit made for its own shape.
    #[test]
    fn a_chosen_body_wears_its_suit_made_for_it() {
        let db = arena();
        choose(&db, PLAYER, HEAVY_PLATE).unwrap();
        let default = wearing(&db, PLAYER);
        crate::build::choose(&db, "herculean", 0).unwrap();
        let big = wearing(&db, PLAYER);
        assert_eq!(big.len(), default.len());
        let n = |w: &[(u8, String, usize)]| w.iter().map(|x| x.2).sum::<usize>();
        assert!(n(&big) > n(&default), "{} {}", n(&big), n(&default));
    }

    /// The clone's respawn: the dead one's armour stays on its corpse, the
    /// new one wears the suit it was given (a roll), and a spawn with none
    /// wears nothing.
    #[test]
    fn a_corpse_keeps_its_armour_and_the_new_clone_wears_its_roll() {
        use crate::respawn::{Spawn, spawn_suited, random_loadout};
        let db = arena();
        choose(&db, CLONE, LIGHT_PLATE).unwrap();
        let had = wearing(&db, CLONE);
        db.write(|tx| {
            tx.deaths.upsert(
                CLONE,
                schema::Death {
                    attacker: PLAYER,
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "stab".into(),
                    cause: schema::Cause::Heart,
                    contact: schema::Contact::Edged,
                    eye: false,
                    at_ms: 0,
                    part: schema::NO_PART,
                    inner: false,
                    how: 0,
                },
            )
        })
        .unwrap();
        let loadout = db.read(|r| random_loadout(r, 5)).unwrap();
        let s = Spawn { at_mm: [0, 4000], yaw_mrad: 0, corpse: crate::pose::Pose::rest([1500, 200, 2500], 700) };
        let suit = roll(11);
        spawn_suited(&db, &s, &loadout, &crate::build::DEFAULT, &suit, 1_000_000).unwrap();
        let corpse = db
            .read(|r| -> fold3::Result<BodyId> {
                for row in r.pieces.iter() {
                    let (id, p) = row?;
                    if p.kind == schema::Kind::Body {
                        return Ok(id);
                    }
                }
                panic!("no corpse")
            })
            .unwrap();
        assert_eq!(wearing(&db, corpse), had);
        let want: Vec<u8> = (0..PIECES as u8).filter(|&p| suit[p as usize] != NONE).collect();
        assert_eq!(wearing(&db, CLONE).iter().map(|(p, ..)| *p).collect::<Vec<_>>(), want);
        // (the armour stand, 6d: its pieces from its own stand, filled anew)
        assert_eq!(hanging(&db, CLONE).len() + want.len(), STAND_PIECES);
        bodies::each_item_in_one_place(&db);
    }

    /// The armour stand (6d), slice 2: with `clone.stand` on (its default)
    /// a new clone spawns bare and its stand stays full; at 0 its respawn
    /// rolls its suit exactly as before.
    #[test]
    fn a_new_clone_spawns_bare_by_its_full_stand_unless_clone_stand_is_off() {
        use crate::respawn::{Spawn, spawn_suited, random_loadout};
        let db = arena();
        assert_eq!(db.read(|r| spawn_suit(r, 11)).unwrap(), [NONE; PIECES]);
        crate::tuning::set(&db, "clone.stand", 0).unwrap();
        for seed in [1, 11, 12345] {
            assert_eq!(db.read(|r| spawn_suit(r, seed)).unwrap(), roll(seed));
        }
        crate::tuning::set(&db, "clone.stand", 1000).unwrap();
        choose(&db, CLONE, LIGHT_PLATE).unwrap();
        let had = wearing(&db, CLONE);
        db.write(|tx| {
            tx.deaths.upsert(
                CLONE,
                schema::Death {
                    attacker: PLAYER,
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "stab".into(),
                    cause: schema::Cause::Heart,
                    contact: schema::Contact::Edged,
                    eye: false,
                    at_ms: 0,
                    part: schema::NO_PART,
                    inner: false,
                    how: 0,
                },
            )
        })
        .unwrap();
        let loadout = db.read(|r| random_loadout(r, 5)).unwrap();
        let s = Spawn { at_mm: [0, 4000], yaw_mrad: 0, corpse: crate::pose::Pose::rest([1500, 200, 2500], 700) };
        let suit = db.read(|r| spawn_suit(r, 11)).unwrap();
        spawn_suited(&db, &s, &loadout, &crate::build::DEFAULT, &suit, 1_000_000).unwrap();
        assert!(wearing(&db, CLONE).is_empty());
        assert_eq!(suit_row(&db, CLONE), [NONE; PIECES]);
        // (its stand full and every piece on it new: the dead one's went
        // with its corpse)
        let h = hanging(&db, CLONE);
        assert_eq!(h.len(), STAND_PIECES);
        assert!(h.values().all(|&(_, n)| n == 0));
        assert_eq!(had.len(), 16);
        bodies::each_item_in_one_place(&db);
        // (and it takes from it as the player does)
        don(&db, CLONE, MAIL, CUIRASS).unwrap();
        assert_eq!(wearing(&db, CLONE).iter().map(|(p, ..)| *p).collect::<Vec<_>>(), vec![CUIRASS]);
    }

    /// The armour stand (6d): what hangs on `body`'s stand, by (suit,
    /// piece): (item, stored voxels).
    fn hanging(db: &fold3::schema::Db<schema::Arena>, body: BodyId) -> std::collections::BTreeMap<(u8, u8), (ItemId, usize)> {
        db.read(|r| -> fold3::Result<_> {
            let mut out = std::collections::BTreeMap::new();
            for row in r.items.iter() {
                let (id, i) = row?;
                if let Place::Stand { body: b, suit, piece } = i.at
                    && b == body
                {
                    out.insert((suit, piece), (id, crate::items::voxels_of(r, id)?.len()));
                }
            }
            Ok(out)
        })
        .unwrap()
    }

    fn suit_row(db: &fold3::schema::Db<schema::Arena>, body: BodyId) -> [u8; PIECES] {
        db.read(|r| r.suits.get(&body)).unwrap().map_or([NONE; PIECES], |s| s.pieces)
    }

    /// The stand's 36 kinds per body, as items: plate's sixteen pieces,
    /// mail's and cloth's twelve.
    const STAND_PIECES: usize = 56;

    /// A fresh arena: each body's stand holds every piece of the four
    /// suits, none yet made (no stored voxels), with ids from
    /// `STAND_FIRST` up; nothing is worn.
    #[test]
    fn a_fresh_arena_fills_both_stands() {
        let db = arena();
        for body in [PLAYER, CLONE] {
            let h = hanging(&db, body);
            assert_eq!(h.len(), STAND_PIECES);
            for suit in [CLOTH, MAIL, LIGHT_PLATE, HEAVY_PLATE] {
                for piece in 0..PIECES as u8 {
                    assert_eq!(h.contains_key(&(suit, piece)), spec(suit, piece).is_some(), "{suit} {piece}");
                }
            }
            assert!(h.values().all(|&(id, n)| id >= STAND_FIRST && n == 0));
            assert!(wearing(&db, body).is_empty());
        }
        bodies::each_item_in_one_place(&db);
        crate::items::each_item_whole(&db);
    }

    /// A take puts the piece on at once, both sides of a pair, made for the
    /// body as its suit is built whole; its place on the stand is bare;
    /// the suits row follows.
    #[test]
    fn a_take_puts_the_piece_on_at_once() {
        let db = arena();
        don(&db, PLAYER, LIGHT_PLATE, HELMET).unwrap();
        don(&db, PLAYER, MAIL, FORE_RIGHT).unwrap();
        let w = wearing(&db, PLAYER);
        assert_eq!(w.iter().map(|(p, s, _)| (*p, s.as_str())).collect::<Vec<_>>(), vec![(HELMET, "light-plate"), (FORE_LEFT, "mail"), (FORE_RIGHT, "mail")]);
        let whole = build(crate::voxels::fills(), &whole(LIGHT_PLATE));
        assert_eq!(w[0].2, whole.iter().find(|(p, ..)| *p == HELMET).unwrap().2.len());
        let h = hanging(&db, PLAYER);
        assert_eq!(h.len(), STAND_PIECES - 3);
        assert!(!h.contains_key(&(LIGHT_PLATE, HELMET)) && !h.contains_key(&(MAIL, FORE_LEFT)));
        let mut want = [NONE; PIECES];
        want[HELMET as usize] = LIGHT_PLATE;
        want[FORE_LEFT as usize] = MAIL;
        want[FORE_RIGHT as usize] = MAIL;
        assert_eq!(suit_row(&db, PLAYER), want);
        // (the clone's stand is untouched)
        assert_eq!(hanging(&db, CLONE).len(), STAND_PIECES);
        bodies::each_item_in_one_place(&db);
        // (no such piece; not a fighter; a suit with no such piece)
        assert!(don(&db, PLAYER, 0, HELMET).is_err());
        assert!(don(&db, 7, MAIL, HELMET).is_err());
        assert!(don(&db, PLAYER, MAIL, BOOT_LEFT).is_err());
    }

    /// A piece of that kind already worn goes back to its own place on the
    /// stand with its damage, and comes back on as it was.
    #[test]
    fn a_swap_puts_the_worn_piece_back_with_its_damage() {
        let db = arena();
        don(&db, PLAYER, MAIL, CUIRASS).unwrap();
        let (mail, _) = db
            .read(|r| -> fold3::Result<_> {
                for row in r.items.iter() {
                    let (id, i) = row?;
                    if i.at == (Place::Armour { body: PLAYER, piece: CUIRASS }) {
                        return Ok((id, crate::items::voxels_of(r, id)?.len()));
                    }
                }
                panic!("no cuirass")
            })
            .unwrap();
        // (damage: ten voxels gone, one marked)
        db.write(|tx| {
            for i in 0..10u16 {
                tx.item_voxels.remove(&(mail, i))?;
            }
            let mut v = tx.item_voxels.get(&(mail, 10))?.unwrap();
            v.mark = 3;
            tx.item_voxels.upsert((mail, 10), v)
        })
        .unwrap();
        let left = db.read(|r| crate::items::voxels_of(r, mail)).unwrap();
        don(&db, PLAYER, LIGHT_PLATE, CUIRASS).unwrap();
        assert_eq!(wearing(&db, PLAYER).iter().map(|(p, s, _)| (*p, s.clone())).collect::<Vec<_>>(), vec![(CUIRASS, "light-plate".to_string())]);
        assert_eq!(hanging(&db, PLAYER)[&(MAIL, CUIRASS)], (mail, left.len()));
        assert_eq!(suit_row(&db, PLAYER)[CUIRASS as usize], LIGHT_PLATE);
        don(&db, PLAYER, MAIL, CUIRASS).unwrap();
        assert_eq!(db.read(|r| crate::items::voxels_of(r, mail)).unwrap(), left);
        assert_eq!(suit_row(&db, PLAYER)[CUIRASS as usize], MAIL);
        assert_eq!(hanging(&db, PLAYER).len(), STAND_PIECES - 1);
        bodies::each_item_in_one_place(&db);
    }

    /// At the bare place of a piece it wears, a take puts it back; a piece
    /// with no voxels left is gone, and its place stays bare.
    #[test]
    fn a_take_at_a_bare_place_takes_off_and_a_destroyed_piece_is_gone() {
        let db = arena();
        don(&db, PLAYER, HEAVY_PLATE, BOOT_RIGHT).unwrap();
        don(&db, PLAYER, HEAVY_PLATE, BOOT_LEFT).unwrap();
        assert!(wearing(&db, PLAYER).is_empty());
        assert_eq!(suit_row(&db, PLAYER), [NONE; PIECES]);
        let h = hanging(&db, PLAYER);
        assert_eq!(h.len(), STAND_PIECES);
        assert!(h[&(HEAVY_PLATE, BOOT_LEFT)].1 > 0, "made when worn, kept");
        // (destroyed: its voxels all gone)
        don(&db, PLAYER, LIGHT_PLATE, HELMET).unwrap();
        let helmet = h.get(&(LIGHT_PLATE, HELMET)).unwrap().0;
        db.write(|tx| crate::items::forget(tx, helmet)).unwrap();
        don(&db, PLAYER, CLOTH, HELMET).unwrap();
        assert!(db.read(|r| r.items.get(&helmet)).unwrap().is_none());
        assert!(!hanging(&db, PLAYER).contains_key(&(LIGHT_PLATE, HELMET)));
        assert_eq!(suit_row(&db, PLAYER)[HELMET as usize], CLOTH);
        assert!(don(&db, PLAYER, LIGHT_PLATE, HELMET).is_err());
        bodies::each_item_in_one_place(&db);
    }

    /// Each body takes from its own stand only: the clone's take leaves
    /// the player's stand as it was, and what the player took is not on
    /// the clone's.
    #[test]
    fn a_body_takes_only_from_its_own_stand() {
        let db = arena();
        let before = hanging(&db, PLAYER);
        don(&db, CLONE, LIGHT_PLATE, CUIRASS).unwrap();
        assert_eq!(hanging(&db, PLAYER), before);
        assert_eq!(hanging(&db, CLONE).len(), STAND_PIECES - 1);
        assert_eq!(wearing(&db, CLONE).len(), 1);
        don(&db, PLAYER, LIGHT_PLATE, CUIRASS).unwrap();
        assert_eq!(wearing(&db, CLONE).len(), 1);
        assert_eq!(hanging(&db, CLONE).len(), STAND_PIECES - 1);
        // (the clone's cuirass is its own stand's piece, not the player's)
        let c = hanging(&db, CLONE);
        assert!(c.values().all(|(id, _)| !before.values().any(|(p, _)| p == id)));
    }

    /// Armour, finished: the player takes the clone's helmet from the
    /// clone's stand; the one it wore lies at its feet; nothing is put
    /// back on the clone's stand. A place left empty refills after
    /// `armour.refill_ms`, not before; a piece its body wears is not
    /// refilled.
    #[test]
    fn a_body_takes_from_the_others_stand_and_a_stand_refills() {
        let db = arena();
        don(&db, PLAYER, MAIL, HELMET).unwrap();
        don_from(&db, PLAYER, CLONE, LIGHT_PLATE, HELMET, 1000).unwrap();
        assert_eq!(wearing(&db, PLAYER).iter().map(|(p, s, _)| (*p, s.clone())).collect::<Vec<_>>(), vec![(HELMET, "light-plate".to_string())]);
        assert!(!hanging(&db, CLONE).contains_key(&(LIGHT_PLATE, HELMET)));
        assert_eq!(db.read(|r| Ok::<_, fold3::Error>(r.shed.iter().count())).unwrap(), 1, "the mail coif lies at its feet");
        assert!(don_from(&db, PLAYER, CLONE, LIGHT_PLATE, HELMET, 1000).is_err(), "nothing put back at the other's");
        bodies::each_item_in_one_place(&db);
        // the refill: the clone's helmet place and the player's mail coif
        // place are empty and refill in time
        let wait = db.read(|r| crate::tuning::value_in(r, "armour.refill_ms")).unwrap() as u64 / 1000;
        restock(&db, 10_000).unwrap();
        restock(&db, 10_000 + wait - 1).unwrap();
        assert!(!hanging(&db, CLONE).contains_key(&(LIGHT_PLATE, HELMET)), "not before its time");
        restock(&db, 10_000 + wait).unwrap();
        assert!(hanging(&db, CLONE).contains_key(&(LIGHT_PLATE, HELMET)));
        assert!(hanging(&db, PLAYER).contains_key(&(MAIL, HELMET)));
        assert_eq!(hanging(&db, PLAYER).len(), STAND_PIECES, "its own light plate helmet never left");
        bodies::each_item_in_one_place(&db);
    }

    /// The menu's suit (and the chooser's) refills the stand and takes the
    /// suit's pieces from it: worn and hanging make the whole stand, what
    /// was damaged is new again; R does the same with the player's suit.
    #[test]
    fn the_menu_dresses_from_a_refilled_stand() {
        let db = arena();
        don(&db, PLAYER, HEAVY_PLATE, HELMET).unwrap();
        choose(&db, PLAYER, MAIL).unwrap();
        let w = wearing(&db, PLAYER);
        assert_eq!(w.len(), 12);
        assert!(w.iter().all(|(_, s, n)| s == "mail" && *n > 0));
        let h = hanging(&db, PLAYER);
        assert_eq!(h.len() + w.len(), STAND_PIECES);
        assert!(h.keys().all(|(s, _)| *s != MAIL));
        assert!(h.values().all(|&(_, n)| n == 0), "all new again");
        assert_eq!(suit_row(&db, PLAYER), whole(MAIL));
        bodies::reset(&db).unwrap();
        assert_eq!(wearing(&db, PLAYER).len(), 12);
        assert_eq!(hanging(&db, PLAYER).len(), STAND_PIECES - 12);
        assert_eq!(hanging(&db, CLONE).len(), STAND_PIECES);
        bodies::each_item_in_one_place(&db);
    }

    fn count(pieces: &[(u8, Stuff, Vec<Cell>)]) -> usize {
        pieces.iter().map(|(_, _, v)| v.len()).sum()
    }

    #[test]
    fn no_suit_builds_nothing() {
        assert!(build(crate::voxels::fills(), &whole(NONE)).is_empty());
    }

    #[test]
    fn every_suit_builds_its_pieces_on_every_named_body() {
        for (_, b) in crate::build::NAMED.iter() {
            let fills = crate::voxels::fills_for(b);
            for suit in [CLOTH, MAIL, LIGHT_PLATE, HEAVY_PLATE] {
                let pieces = build(&fills, &whole(suit));
                let want: Vec<u8> = (0..PIECES as u8).filter(|&p| spec(suit, p).is_some()).collect();
                let got: Vec<u8> = pieces.iter().map(|(p, ..)| *p).collect();
                assert_eq!(got, want, "suit {suit}");
            }
        }
    }

    /// Cloth and mail lie in place of the skin (every voxel is a body
    /// cell); plate outside it (none is), heavy plate with more voxels
    /// than light (two layers).
    #[test]
    fn cloth_and_mail_lie_on_the_skin_and_plate_outside() {
        let fills = crate::voxels::fills();
        let has = |p: PartIx, at: [i16; 3]| fills[p as usize].iter().any(|((x, y, z), _)| [*x, *y, *z] == at);
        for suit in [CLOTH, MAIL] {
            for (_, _, cells) in build(fills, &whole(suit)) {
                assert!(cells.iter().all(|c| has(c.part, c.at)), "suit {suit}");
            }
        }
        let light = build(fills, &whole(LIGHT_PLATE));
        for (_, _, cells) in &light {
            assert!(cells.iter().all(|c| !has(c.part, c.at)));
        }
        let heavy = build(fills, &whole(HEAVY_PLATE));
        assert!(count(&heavy) > count(&light) * 3 / 2, "{} {}", count(&heavy), count(&light));
    }

    /// Plate's seams, rims and details are there; heavy plate's helmet has
    /// its eye slit, light plate's none.
    #[test]
    fn plate_has_seams_rims_details_and_a_slit() {
        let fills = crate::voxels::fills();
        let colours = |suit: u8| -> HashSet<[u8; 3]> {
            build(fills, &whole(suit)).into_iter().flat_map(|(_, _, v)| v.into_iter().map(|c| c.rgb)).collect()
        };
        let light = colours(LIGHT_PLATE);
        let (base, seam, rim, _) = Stuff::Plate.colours();
        for c in [base, seam, rim, HI] {
            assert!(light.contains(&c), "{c:?}");
        }
        assert!(!light.contains(&SLIT));
        assert!(colours(HEAVY_PLATE).contains(&SLIT));
        let mail = colours(MAIL);
        assert!(mail.contains(&Stuff::Mail.colours().1) && mail.contains(&Stuff::Mail.colours().3.unwrap()));
    }

    /// The roll is the draw's: the same seed, the same suit; another seed
    /// most often another; left and right alike; mail's gauntlets none.
    #[test]
    fn the_clones_roll_is_its_draws() {
        assert_eq!(roll(7), roll(7));
        let rolls: Vec<_> = (0..40u64).map(roll).collect();
        assert!(rolls.iter().collect::<HashSet<_>>().len() > 30);
        for r in &rolls {
            for (l, rt) in [(UPPER_LEFT, UPPER_RIGHT), (FORE_LEFT, FORE_RIGHT), (BOOT_LEFT, BOOT_RIGHT)] {
                assert_eq!(r[l as usize], r[rt as usize]);
            }
            assert!(r[GAUNTLET_LEFT as usize] != MAIL && r[GAUNTLET_LEFT as usize] != CLOTH);
        }
        // every suit turns up somewhere
        for s in [NONE, CLOTH, MAIL, LIGHT_PLATE, HEAVY_PLATE] {
            assert!(rolls.iter().any(|r| r.contains(&s)), "{s}");
        }
    }
}

#[cfg(test)]
mod timing {
    /// How long a suit takes to build on the default body
    /// (`cargo test -p duel armour_build_time -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn armour_build_time() {
        let fills = crate::voxels::fills();
        for suit in [super::CLOTH, super::MAIL, super::LIGHT_PLATE, super::HEAVY_PLATE] {
            let t = std::time::Instant::now();
            let n = super::build(fills, &super::whole(suit)).len();
            let cells: usize = super::build(fills, &super::whole(suit)).iter().map(|(_, _, c)| c.len()).sum();
            println!("suit {suit}: {n} pieces, {cells} voxels, in {:?}", t.elapsed());
        }
    }
}
