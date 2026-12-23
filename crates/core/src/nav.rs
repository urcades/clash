//! The clone's map of the place and its ways over it (`game/client/nav.js`):
//! where a body can stand (columns of `CELL`, up to `LEVELS` places one
//! over another), how places join (a walk, a jump up, a drop), the way from
//! one to another, the best place by a score, and whether a body walks
//! straight from one point to another.
//!
//! Its route (the goal a walker heads for this frame) and the walker's step
//! stay in nav.js for now; they ask this for the way and the straight walk.

use crate::js::hypot;
use crate::place::Place;

pub const CELL: f64 = 0.5;
/// (ten: the wheel's keep has nine floors, ledges and roofs in a column, and
/// the map takes the highest first: at six its lower storeys were not on it)
pub const LEVELS: usize = 10;
const DIRS: [[i32; 2]; 8] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const JUMP_COST: f64 = 1.5;
const DROP_COST: f64 = 0.5;
const COVER: f64 = 0.3;
const SUPPORT: f64 = 0.25;
const FOOT_TOL: f64 = 0.75;
const LINE_STEP: f64 = 0.1;
/// The hull a straight walk is tried with by default (Nav's LINE_HULL).
pub const LINE_HULL: f64 = 0.2;

/// The body the map is made for (m: Move's).
#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub hull: f64,
    pub height: f64,
    pub step: f64,
    pub jump: f64,
}

#[derive(Clone)]
pub struct Nav {
    pub o: Body,
    pub x0: f64,
    pub z0: f64,
    pub w: usize,
    pub d: usize,
    /// Each column's places' heights (NaN for none), LEVELS a column.
    pub y: Vec<f32>,
    pub count: Vec<u8>,
    /// Each place's links, 8 a place: the level reached + 1 (0 none), | 16 a jump, | 32 a drop.
    pub links: Vec<u8>,
    dirty: Vec<u8>,
    cursor: usize,
    phase: u8,
    pub done: bool,
}

/// What a kind of link is called (`via`): 0 a walk, 1 a jump, 2 a drop.
pub const WALK: u8 = 0;

impl Nav {
    /// The map of `p`, empty (`Nav.create`).
    pub fn new(p: &Place, o: Body) -> Nav {
        let f = p.field;
        let (x0, z0) = (f[0], f[2]);
        let w = ((f[3] - f[0]) / CELL).floor().max(0.0) as usize;
        let d = ((f[5] - f[2]) / CELL).floor().max(0.0) as usize;
        let n = w * d;
        Nav { o, x0, z0, w, d, y: vec![f32::NAN; n * LEVELS], count: vec![0; n], links: vec![0; n * LEVELS * 8], dirty: vec![2; n], cursor: 0, phase: 1, done: false }
    }

    #[inline]
    fn cx(&self, i: usize) -> f64 {
        self.x0 + (i as f64 + 0.5) * CELL
    }
    #[inline]
    fn cz(&self, j: usize) -> f64 {
        self.z0 + (j as f64 + 0.5) * CELL
    }
    #[inline]
    fn ny(&self, node: usize) -> f64 {
        f64::from(self.y[node])
    }

    /// The map's digest (FNV-1a over its heights, counts and links): two
    /// maps alike digest alike.
    pub fn digest(&self) -> u32 {
        let mut h: u32 = 2_166_136_261;
        let mut eat = |b: u8| h = (h ^ u32::from(b)).wrapping_mul(16_777_619);
        self.y.iter().flat_map(|y| y.to_bits().to_le_bytes()).for_each(&mut eat);
        self.count.iter().copied().for_each(&mut eat);
        self.links.iter().copied().for_each(&mut eat);
        h
    }

    /// Every place on the map.
    pub fn nodes(&self) -> usize {
        self.count.iter().map(|&c| usize::from(c)).sum()
    }

    /// Builds what is to be built while `more()` says so (asked every 32
    /// steps): every dirty column's places, then their links. Whether done.
    pub fn grow(&mut self, p: &Place, mut more: impl FnMut() -> bool) -> bool {
        if self.done {
            return true;
        }
        let n = self.w * self.d;
        let batch = self.regular_grid(p);
        let mut steps: u32 = 0;
        while self.phase <= 2 {
            while self.cursor < n {
                let k = self.cursor;
                if self.phase == 1 && self.dirty[k] == 2 {
                    self.surfaces(p, k);
                    self.dirty[k] = 1;
                } else if self.phase == 2 && self.dirty[k] == 1 {
                    self.links_of(p, k, batch);
                    self.dirty[k] = 0;
                } else {
                    self.cursor += 1;
                    continue;
                }
                steps += 1;
                if steps & 31 == 0 && !more() {
                    self.cursor += 1;
                    return false;
                }
                self.cursor += 1;
            }
            self.phase += 1;
            self.cursor = 0;
        }
        self.done = true;
        true
    }

    /// A box (m) to build again (`Nav.touch`).
    pub fn touch(&mut self, x0: f64, z0: f64, x1: f64, z1: f64) {
        let (w, d) = (self.w as i64, self.d as i64);
        let i0 = 0.max(((x0 - self.x0) / CELL).floor() as i64 - 1);
        let i1 = (w - 1).min(((x1 - self.x0) / CELL).floor() as i64 + 1);
        let j0 = 0.max(((z0 - self.z0) / CELL).floor() as i64 - 1);
        let j1 = (d - 1).min(((z1 - self.z0) / CELL).floor() as i64 + 1);
        for j in j0..=j1 {
            for i in i0..=i1 {
                let k = (j * w + i) as usize;
                let inner = i > i0 && i < i1 && j > j0 && j < j1;
                self.dirty[k] = if inner { 2 } else { self.dirty[k].max(1) };
            }
        }
        self.done = false;
        self.phase = 1;
        self.cursor = 0;
    }

    fn fits(p: &Place, x: f64, y: f64, z: f64, o: &Body, up: f64, r: f64) -> bool {
        !p.hits([x, y + up, z], o.height - up, r)
    }

    /// The tops (m) of the blocks under a hull at (x, z), r each side, that
    /// cover COVER of its square, highest first; none over `below`.
    fn tops_under(p: &Place, x: f64, z: f64, r: f64, below: f64, out: &mut Vec<f64>) {
        let mut area: Vec<(i32, f64)> = Vec::new();
        let (x0, x1, z0, z1) = (x - r, x + r, z - r, z + r);
        let mut test = |id: usize| {
            let b = &p.blocks[7 * id..7 * id + 7];
            let (bx0, bx1, bz0, bz1) = (f64::from(b[0]) / 1000.0, f64::from(b[3]) / 1000.0, f64::from(b[2]) / 1000.0, f64::from(b[5]) / 1000.0);
            if x1 > bx0 && x0 < bx1 && z1 > bz0 && z0 < bz1 {
                let t = b[4];
                if f64::from(t) / 1000.0 <= below + 1e-6 {
                    let a = (x1.min(bx1) - x0.max(bx0)) * (z1.min(bz1) - z0.max(bz0));
                    match area.iter_mut().find(|e| e.0 == t) {
                        Some(e) => e.1 += a,
                        None => area.push((t, 0.0 + a)),
                    }
                }
            }
            false
        };
        p.near_ground(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test);
        p.near(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test);
        let need = COVER * 4.0 * r * r;
        out.clear();
        out.extend(area.iter().filter(|e| e.1 >= need - 1e-9).map(|e| f64::from(e.0) / 1000.0));
        out.sort_by(|a, c| c.total_cmp(a));
    }

    // On the shipped maps cell boundaries and walk samples are exact
    // multiples of 1/16 m. The 0.39 m corner offsets stay strictly away
    // from these boundaries. On a custom grid the rounding in ground_at's
    // index calculation can matter, so retain its individual point queries.
    fn regular_grid(&self, p: &Place) -> bool {
        let g = &p.ground;
        self.o.hull == 0.4
            && self.x0 * 4.0 == (self.x0 * 4.0).round()
            && self.z0 * 4.0 == (self.z0 * 4.0).round()
            && g.x0 % 250.0 == 0.0 && g.z0 % 250.0 == 0.0
            && g.cell % 250.0 == 0.0 && ((g.cell / 250.0) as u32).is_power_of_two()
    }

    /// The highest top under a hull at (x, z) at or under `below` (its
    /// middle and its corners).
    fn ground_under(p: &Place, x: f64, z: f64, below: f64, hull: f64, batch: bool) -> Option<f64> {
        if !batch {
            let r = hull - 0.01;
            return [(x, z), (x - r, z - r), (x + r, z - r), (x - r, z + r), (x + r, z + r)]
                .into_iter()
                .filter_map(|(u, v)| p.ground_at(u, v, below, 0.0))
                .max_by(f64::total_cmp);
        }

        // A single broad-phase lookup for all five samples. The four
        // corners are the Cartesian product of the two ranges' endpoints.
        let r = (hull - 0.01).abs();
        let (x0, x1, z0, z1) = (x - r, x + r, z - r, z + r);
        let mut best = None;
        let mut test = |id: usize| {
            let t = p.hi(id, 1);
            if t <= below + 1e-9 && best.is_none_or(|b| t > b) {
                let x_in = |v| v >= p.lo(id, 0) && v < p.hi(id, 0);
                let z_in = |v| v >= p.lo(id, 2) && v < p.hi(id, 2);
                if (x_in(x) && z_in(z))
                    || ((x_in(x0) || x_in(x1)) && (z_in(z0) || z_in(z1)))
                {
                    best = Some(t);
                }
            }
            false
        };
        p.near_ground(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test);
        p.near(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test);
        best
    }

    fn surfaces(&mut self, p: &Place, k: usize) {
        let (i, j) = (k % self.w, k / self.w);
        let (x, z) = (self.cx(i), self.cz(j));
        let mut tops = Vec::new();
        Self::tops_under(p, x, z, SUPPORT, f64::INFINITY, &mut tops);
        let mut n = 0;
        for &t in &tops {
            if n >= LEVELS {
                break;
            }
            if !Self::fits(p, x, t, z, &self.o, self.o.step, self.o.hull) {
                continue;
            }
            self.y[k * LEVELS + n] = t as f32;
            n += 1;
        }
        for q in n..LEVELS {
            self.y[k * LEVELS + q] = f32::NAN;
        }
        self.count[k] = n as u8;
    }

    fn link(&self, p: &Place, k: usize, l: usize, k2: usize, dx: i32, dz: i32, batch: bool) -> u8 {
        let o = &self.o;
        let y = self.ny(k * LEVELS + l);
        let (i, j) = (k % self.w, k / self.w);
        let (dxf, dzf) = (f64::from(dx), f64::from(dz));
        let mx = self.cx(i) + (dxf * CELL) / 2.0;
        let mz = self.cz(j) + (dzf * CELL) / 2.0;
        let (mut walk, mut jump, mut drop) = (-1i32, -1i32, -1i32);
        for q in 0..usize::from(self.count[k2]) {
            let y2 = self.ny(k2 * LEVELS + q);
            let dh = y2 - y;
            if dh.abs() <= 2.0 * o.step + 1e-6 {
                if walk >= 0 {
                    continue;
                }
                let mut prev = Self::ground_under(p, self.cx(i), self.cz(j), y + o.step, o.hull, batch).unwrap_or(y);
                let mut ok = true;
                let mut t = 1;
                while t <= 8 && ok {
                    let x = self.cx(i) + (dxf * CELL * f64::from(t)) / 8.0;
                    let z = self.cz(j) + (dzf * CELL * f64::from(t)) / 8.0;
                    if !Self::fits(p, x, prev, z, o, o.step, o.hull) {
                        ok = false;
                        break;
                    }
                    let Some(g) = Self::ground_under(p, x, z, prev + o.step, o.hull, batch) else {
                        ok = false;
                        break;
                    };
                    if g < prev - o.step - 1e-6 {
                        ok = false;
                        break;
                    }
                    prev = g;
                    t += 1;
                }
                if ok && (prev - y2).abs() <= o.step + 1e-6 {
                    walk = q as i32;
                    continue;
                }
            }
            if dh.abs() <= o.step + 1e-6 {
                continue;
            } else if dh > 0.0 && dh <= o.jump {
                if jump < 0
                    && Self::fits(p, mx, y2, mz, o, 0.0, o.hull)
                    && Self::fits(p, self.cx(i), y, self.cz(j), o, 0.0, o.hull * 0.9)
                    && !p.hits([self.cx(i), y, self.cz(j)], o.height + dh, o.hull * 0.9)
                {
                    jump = q as i32;
                }
            } else if dh < 0.0 && drop < 0 && Self::fits(p, mx, y, mz, o, 0.0, o.hull) {
                drop = q as i32;
            }
        }
        if walk >= 0 {
            (walk + 1) as u8
        } else if jump >= 0 {
            ((jump + 1) | 16) as u8
        } else if drop >= 0 {
            ((drop + 1) | 32) as u8
        } else {
            0
        }
    }

    /// Fast path for a level floor. All nine points on every walk have a
    /// centre in [x-CELL, x+CELL] × [z-CELL, z+CELL]. Prove support for
    /// the entire square, plus its far edges (block tops are half-open),
    /// and clearance for the whole swept hull. Any uncertainty falls back
    /// to the individual five-point probes in link.
    fn flat(&self, p: &Place, x: f64, y: f64, z: f64) -> bool {
        let o = &self.o;
        if !(o.hull >= 0.01 && o.step >= 0.0 && o.height >= o.step) {
            return false;
        }
        let (x0, x1) = (x - CELL - o.hull, x + CELL + o.hull);
        let (z0, z1) = (z - CELL - o.hull, z + CELL + o.hull);
        if x0 < p.field[0] || x1 > p.field[3] || z0 < p.field[2] || z1 > p.field[5] {
            return false;
        }
        let head = y + o.step + (o.height - o.step);
        // Five quarter-metre strips per axis, testing whole strips only.
        let strips = |c: f64, lo: f64, hi: f64| {
            let mut bits = 0u32;
            for i in 0..5 {
                let a = c - CELL + f64::from(i) * (CELL / 2.0);
                if a >= lo && a + CELL / 2.0 <= hi {
                    bits |= 1 << i;
                }
            }
            bits
        };
        let mut floor = 0u32;
        let mut test = |id: usize| {
            let top = p.hi(id, 1);
            if top < y {
                return false;
            }
            if top > y {
                // A low lip could change the height under a corner even
                // when the hull fits above it.
                return (top <= y + o.step + 1e-9 || p.lo(id, 1) < head)
                    && p.lo(id, 0) < x1 && p.hi(id, 0) > x0
                    && p.lo(id, 2) < z1 && p.hi(id, 2) > z0;
            }
            let xs = strips(x, p.lo(id, 0), p.hi(id, 0));
            let zs = strips(z, p.lo(id, 2), p.hi(id, 2));
            for j in 0..5 {
                if zs & (1 << j) != 0 {
                    floor |= xs << (j * 5);
                }
            }
            false
        };
        !p.near_ground(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test)
            && !p.near(x0, z0, x1, z1, f64::NEG_INFINITY, &mut test)
            && floor == (1 << 25) - 1
    }

    fn links_of(&mut self, p: &Place, k: usize, batch: bool) {
        let (i, j) = ((k % self.w) as i32, (k / self.w) as i32);
        for l in 0..LEVELS {
            let y = self.ny(k * LEVELS + l);
            let flat = batch && l < usize::from(self.count[k]) && self.flat(p, self.cx(i as usize), y, self.cz(j as usize));
            for (d, dir) in DIRS.iter().enumerate() {
                let (i2, j2) = (i + dir[0], j + dir[1]);
                let mut v = 0;
                if l < usize::from(self.count[k]) && i2 >= 0 && j2 >= 0 && (i2 as usize) < self.w && (j2 as usize) < self.d {
                    let k2 = j2 as usize * self.w + i2 as usize;
                    // With every sample supported at y, link chooses the
                    // first walk ending within one step, ahead of jumps
                    // and drops. Keep their full checks if none qualifies.
                    if flat && let Some(q) = (0..usize::from(self.count[k2])).find(|&q| {
                        (self.ny(k2 * LEVELS + q) - y).abs() <= self.o.step + 1e-6
                    }) {
                        v = (q + 1) as u8;
                    } else {
                        v = self.link(p, k, l, k2, dir[0], dir[1], batch);
                    }
                }
                self.links[(k * LEVELS + l) * 8 + d] = v;
            }
        }
    }

    /// The place a body with its feet at p stands on, or −1 (`Nav.nodeAt`).
    pub fn node_at(&self, p: [f64; 3]) -> i64 {
        let mut best: i64 = -1;
        let mut bd = f64::INFINITY;
        let i0 = ((p[0] - self.x0) / CELL).floor() as i64;
        let j0 = ((p[2] - self.z0) / CELL).floor() as i64;
        let step = self.o.step;
        let off = |best: i64| {
            let y = self.ny(best as usize);
            y < p[1] - step - 0.05 || y > p[1] + step + 0.05
        };
        let mut r = 0;
        while r <= 3 && (best < 0 || off(best)) {
            for j in j0 - r..=j0 + r {
                for i in i0 - r..=i0 + r {
                    if (i - i0).abs().max((j - j0).abs()) != r || i < 0 || j < 0 || i >= self.w as i64 || j >= self.d as i64 {
                        continue;
                    }
                    let k = (j * self.w as i64 + i) as usize;
                    for l in 0..usize::from(self.count[k]) {
                        let y = self.ny(k * LEVELS + l);
                        let above = y <= p[1] + step + 0.05;
                        let dist = hypot(self.cx(i as usize) - p[0], self.cz(j as usize) - p[2]) + (if above { p[1] - y } else { 10.0 + y - p[1] }) * 0.5;
                        if dist < bd {
                            bd = dist;
                            best = (k * LEVELS + l) as i64;
                        }
                    }
                }
            }
            r += 1;
        }
        best
    }

    /// A place's middle (m).
    pub fn node_xyz(&self, node: usize) -> [f64; 3] {
        let k = node / LEVELS;
        [self.cx(k % self.w), self.ny(node), self.cz(k / self.w)]
    }
}

/// Expanding a node reads adjacent scores and stamps together. Keep
/// parent links separate, as most neighbours already have a better path.
#[derive(Clone, Copy, Default)]
struct SearchNode {
    shut: u32,
    seen: u32,
    g: f32,
    danger_stamp: u32,
    danger: f32,
}

/// A search's scratch, kept between searches.
#[derive(Default)]
pub struct Scratch {
    nodes: Vec<SearchNode>,
    from: Vec<i32>,
    via: Vec<u8>,
    // Heap entries are (priority, node). Reuse the high-water capacity
    // across searches instead of reserving two entries per map slot.
    heap: Vec<(f32, i32)>,
    stamp: u32,
}

impl Scratch {
    fn fit(&mut self, n: usize) {
        if self.nodes.len() < n {
            self.nodes = vec![SearchNode::default(); n];
            self.from = vec![0; n];
            self.via = vec![0; n];
        }
        self.heap.clear();
    }

    fn push(&mut self, f: f64, v: i32) {
        let mut i = self.heap.len();
        self.heap.push((f as f32, v));
        while i > 0 {
            let p = (i - 1) >> 1;
            // Compare against the unrounded cost before storing it as f32.
            if f64::from(self.heap[p].0) <= f {
                break;
            }
            self.heap[i] = self.heap[p];
            i = p;
        }
        self.heap[i] = (f as f32, v);
    }

    fn pop(&mut self) -> i32 {
        let top = self.heap[0].1;
        let last = self.heap.pop().unwrap();
        if self.heap.is_empty() {
            return top;
        }
        let mut i = 0;
        loop {
            let mut c = 2 * i + 1;
            if c >= self.heap.len() {
                break;
            }
            if c + 1 < self.heap.len() && self.heap[c + 1].0 < self.heap[c].0 {
                c += 1;
            }
            if self.heap[c].0 >= last.0 {
                break;
            }
            self.heap[i] = self.heap[c];
            i = c;
        }
        self.heap[i] = last;
        top
    }
}

/// A waypoint of a way: where, and how it is reached (0 walk, 1 jump, 2 drop).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Waypoint {
    pub at: [f64; 3],
    pub kind: u8,
    pub node: usize,
}

impl Nav {
    #[allow(clippy::too_many_arguments)]
    fn cost(&self, node: &mut SearchNode, stamp: u32, a: usize, b: usize, d: usize, kind: u8, max_drop: f64, danger: &mut Option<&mut dyn FnMut(f64, f64, f64) -> f64>) -> f64 {
        let len = if d < 4 { CELL } else { CELL * std::f64::consts::SQRT_2 };
        let risk = match danger {
            Some(f) => {
                if node.danger_stamp != stamp {
                    let k = b / LEVELS;
                    let v = f(self.cx(k % self.w), self.ny(b), self.cz(k / self.w));
                    node.danger_stamp = stamp;
                    node.danger = (if v > 0.0 { v } else { 0.0 }) as f32;
                }
                len * f64::from(node.danger)
            }
            None => 0.0,
        };
        if kind == 1 {
            return len + JUMP_COST + risk;
        }
        if kind == 2 {
            let dh = self.ny(b) - self.ny(a);
            return if -dh > max_drop { f64::INFINITY } else { len + DROP_COST * (1.0 - dh) + risk };
        }
        len + risk
    }

    /// Dijkstra/A* from node `st`; `goal` a node (A*) or −1 (all within
    /// `max_cost`); `visit(node, g)` for each node settled. The goal, else
    /// the node nearest it.
    #[allow(clippy::too_many_arguments)]
    pub fn search(
        &self,
        s: &mut Scratch,
        st: usize,
        goal: i64,
        max_drop: f64,
        budget: f64,
        max_cost: f64,
        mut danger: Option<&mut dyn FnMut(f64, f64, f64) -> f64>,
        mut visit: Option<&mut dyn FnMut(usize, f64)>,
    ) -> usize {
        s.fit(self.y.len());
        s.stamp = s.stamp.wrapping_add(1);
        let stamp = s.stamp;
        let g_at = if goal >= 0 { Some(self.node_xyz(goal as usize)) } else { None };
        // The least way there on a grid of eight directions: as far along its
        // axes and diagonals as open ground would take. Nearer the truth than
        // the straight line, so fewer places are looked at. Taken a hair short,
        // so that costs rounded to f32 never fall under it.
        let h = |v: usize| match g_at {
            None => 0.0,
            Some(gp) => {
                let p = self.node_xyz(v);
                let (dx, dz) = ((p[0] - gp[0]).abs(), (p[2] - gp[2]).abs());
                0.99999 * (dx.max(dz) + (std::f64::consts::SQRT_2 - 1.0) * dx.min(dz))
            }
        };
        // How near a place is to the goal, for a search that never gets there.
        let off = |v: usize| match g_at {
            None => 0.0,
            Some(gp) => {
                let p = self.node_xyz(v);
                hypot(p[0] - gp[0], p[2] - gp[2])
            }
        };
        // A link encodes a level in the adjacent column. Compute each
        // column stride once instead of decoding x and z at every edge.
        let strides = DIRS.map(|[dx, dz]| (i64::from(dz) * self.w as i64 + i64::from(dx)) * LEVELS as i64);
        s.nodes[st].g = 0.0;
        s.from[st] = -1;
        s.nodes[st].seen = stamp;
        s.push(h(st), st as i32);
        let mut looked = 0.0;
        let mut best = st;
        let mut bh = off(st);
        while !s.heap.is_empty() && looked < budget {
            let v = s.pop() as usize;
            if s.nodes[v].shut == stamp {
                continue;
            }
            s.nodes[v].shut = stamp;
            let at = f64::from(s.nodes[v].g);
            looked += 1.0;
            if let Some(f) = visit.as_mut() {
                f(v, at);
            }
            let hv = off(v);
            if hv < bh {
                bh = hv;
                best = v;
            }
            if v as i64 == goal {
                return v;
            }
            let base = (v / LEVELS * LEVELS) as i64;
            for (d, &link) in self.links[v * 8..v * 8 + 8].iter().enumerate() {
                if link == 0 {
                    continue;
                }
                let Ok(u) = usize::try_from(base + strides[d] + i64::from(link & 15) - 1) else { continue };
                let node = &mut s.nodes[u];
                if node.shut == stamp {
                    continue;
                }
                let kind = link >> 4;
                let g = at + self.cost(node, stamp, v, u, d, kind, max_drop, &mut danger);
                if !(g <= max_cost) {
                    continue;
                }
                if node.seen != stamp || g < f64::from(node.g) {
                    node.seen = stamp;
                    node.g = g as f32;
                    s.from[u] = v as i32;
                    s.via[u] = kind;
                    s.push(g + h(u), u as i32);
                }
            }
        }
        best
    }

    /// The way from `a` to `c` (`Nav.find`): waypoints, the first where it
    /// stands; None when either stands nowhere on the map.
    pub fn find(&self, s: &mut Scratch, a: [f64; 3], c: [f64; 3], max_drop: f64, budget: f64, danger: Option<&mut dyn FnMut(f64, f64, f64) -> f64>, out: &mut Vec<Waypoint>) -> bool {
        out.clear();
        if !self.done {
            return false;
        }
        let (st, g) = (self.node_at(a), self.node_at(c));
        if st < 0 || g < 0 {
            return false;
        }
        let end = self.search(s, st as usize, g, max_drop, budget, f64::INFINITY, danger, None);
        let mut v = end as i64;
        while v >= 0 {
            out.push(Waypoint { at: self.node_xyz(v as usize), kind: s.via[v as usize], node: v as usize });
            v = i64::from(s.from[v as usize]);
        }
        out.reverse();
        if let Some(w) = out.first_mut() {
            w.kind = WALK;
        }
        true
    }

    /// Every place reachable within `max_cost` m of way from `a`, in the
    /// order a search settles them, with its cost (`Nav.spot` scores them).
    #[allow(clippy::too_many_arguments)]
    pub fn reachable(&self, s: &mut Scratch, a: [f64; 3], max_cost: f64, max_drop: f64, budget: f64, danger: Option<&mut dyn FnMut(f64, f64, f64) -> f64>, out: &mut Vec<(usize, f64)>) -> bool {
        out.clear();
        if !self.done {
            return false;
        }
        let st = self.node_at(a);
        if st < 0 {
            return false;
        }
        let mut visit = |v: usize, g: f64| out.push((v, g));
        self.search(s, st as usize, -1, max_drop, budget, max_cost, danger, Some(&mut visit));
        true
    }
}

/// Whether a body walks straight from `a` to `c` on one level (`Nav.clear`):
/// no wall, no step up or down past a step; with `danger`, no further into
/// it than where it starts; with `footing`, onto none FOOT_TOL worse.
#[allow(clippy::too_many_arguments)]
pub fn clear(
    p: &Place,
    a: [f64; 3],
    c: [f64; 3],
    step: f64,
    height: f64,
    hull: f64,
    mut danger: Option<&mut dyn FnMut(f64, f64, f64) -> f64>,
    mut footing: Option<&mut dyn FnMut(f64, f64, f64) -> f64>,
) -> bool {
    let (dx, dz) = (c[0] - a[0], c[2] - a[2]);
    let len = hypot(dx, dz);
    let n = (len / LINE_STEP).ceil().max(1.0);
    let r0 = match danger.as_mut() {
        Some(f) => f(a[0], a[1], a[2]) + 1e-6,
        None => 0.0,
    };
    let f0 = match footing.as_mut() {
        Some(f) => f(a[0], a[1], a[2]) + FOOT_TOL,
        None => 0.0,
    };
    let mut y = a[1];
    let mut q = 1.0;
    while q <= n {
        let x = a[0] + (dx * q) / n;
        let z = a[2] + (dz * q) / n;
        let Some(g) = p.ground_at(x, z, y, step) else { return false };
        if g < y - step - 1e-6 {
            return false;
        }
        if p.hits([x, g + step, z], height - step, hull) {
            return false;
        }
        if let Some(f) = danger.as_mut() {
            if f(x, g, z) > r0 {
                return false;
            }
        }
        if let Some(f) = footing.as_mut() {
            if f(x, g, z) > f0 {
                return false;
            }
        }
        y = g;
        q += 1.0;
    }
    (y - if c[1].is_finite() { c[1] } else { y }).abs() <= step + 0.05 || !c[1].is_finite()
}

#[cfg(test)]
mod link_tests {
    use super::*;

    #[test]
    fn flat_ground_and_batched_probes_match_individual_walk_samples() {
        // A tiled floor with a movable lip, then a gap, an overhang and a step.
        const N: usize = 16;
        const LIP: usize = N * N;
        let mut p = Place::new(LIP + 1, N as i32, N as i32, 4, 4, 16);
        p.field = [0., -1., 0., 4., 4., 4.];
        p.ground.cell = 250.;
        for k in 0..LIP {
            let x = (k % N) as i32 * 250;
            let z = (k / N) as i32 * 250;
            p.ground.index[k] = k as i32;
            p.ground.top[k] = 0.;
            p.blocks[7 * k..7 * k + 7].copy_from_slice(&[x, -500, z, x + 250, 0, z + 250, 0]);
        }
        p.cols.start = (0..=16).collect();
        p.cols.ids.fill(LIP as i32);
        p.cols.top.fill(4.);
        let body = Body { hull: 0.4, height: 1.8, step: 0.3, jump: 0.9 };
        let mut nav = Nav::new(&p, body);
        assert!(nav.regular_grid(&p));
        for (i, (base, top)) in [(0, 110), (0, 110), (1600, 2050), (0, 620)].into_iter().enumerate() {
            p.blocks[7 * LIP..].copy_from_slice(&[2000, base, 2000, 2500, top, 2500, 0]);
            p.off[LIP] = u8::from(i == 0);
            p.level[6 * N + 7] = if i == 2 { crate::place::GONE } else { 0 };
            assert_eq!(nav.flat(&p, 1.75, 0., 1.75), i == 0);
            nav.touch(1., 1., 3., 3.);
            while !nav.grow(&p, || false) {}
            let links = nav.links.clone();
            for k in 0..nav.w * nav.d {
                nav.links_of(&p, k, false);
            }
            assert_eq!(links, nav.links, "layout {i}");
        }
        p.ground.cell = 300.;
        assert!(!nav.regular_grid(&p));
    }
}

#[cfg(test)]
mod search_tests {
    use super::*;

    #[test]
    fn equal_routes_cost_limits_and_a_change_of_level() {
        let mut place = Place::default();
        place.field = [0., 0., 0., 1.5, 10., 1.5];
        let mut nav = Nav::new(&place, Body { hull: 0.4, height: 1.8, step: 0.3, jump: 0.6 });
        // Nine columns. Both diagonals around the expensive centre lead
        // to the east, which also has a second floor reached by a jump.
        nav.done = true;
        nav.count.fill(1);
        nav.y.fill(0.);
        for k in 0..9 {
            for (d, &[dx, dz]) in DIRS.iter().enumerate() {
                let (x, z) = ((k % 3) as i32 + dx, (k / 3) as i32 + dz);
                if (0..3).contains(&x) && (0..3).contains(&z) {
                    nav.links[k * LEVELS * 8 + d] = 1;
                }
            }
        }
        let west = 3 * LEVELS;
        let centre = 4 * LEVELS;
        let east = 5 * LEVELS;
        let upper = east + 1;
        nav.count[5] = 2;
        nav.y[upper] = 1.0;
        nav.links[centre * 8] = 2 | 16;
        nav.links[upper * 8 + 1] = 1 | 32;
        let mut scratch = Scratch::default();
        let mut route = Vec::new();
        let mut danger_at = Vec::new();
        let mut danger = |x: f64, y: f64, z: f64| {
            danger_at.push(nav.node_at([x, y, z]));
            if x == 0.75 && z == 0.75 { 2. } else { 0. }
        };
        let mut find = |a, b, cost: bool| {
            assert!(nav.find(&mut scratch, nav.node_xyz(a), nav.node_xyz(b), 1.5, 100.,
                if cost { Some(&mut danger) } else { None }, &mut route));
            route.iter().map(|w| (w.node, w.kind)).collect::<Vec<_>>()
        };
        // Which of two ways alike in length is taken, and the callback order.
        assert_eq!(find(west, east, true), [(west, WALK), (LEVELS, WALK), (east, WALK)]);
        assert_eq!(find(west, upper, false), [(west, WALK), (centre, WALK), (upper, 1)]);
        assert_eq!(find(upper, west, false), [(upper, WALK), (centre, 2), (west, WALK)]);
        assert_eq!(danger_at, [4, 6, 0, 7, 1, 2, 5, 8].map(|k| k * LEVELS as i64));

        let mut near = Vec::new();
        assert!(nav.reachable(&mut scratch, nav.node_xyz(upper), 100., 0.5, 100., None, &mut near));
        assert_eq!(near, [(upper, 0.)]);
        assert!(nav.reachable(&mut scratch, nav.node_xyz(west), 1.1, 1.5, 100., None, &mut near));
        let diag = f64::from((CELL * std::f64::consts::SQRT_2) as f32);
        assert_eq!(near, [(west, 0.), (centre, CELL), (6 * LEVELS, CELL), (0, CELL), (7 * LEVELS, diag), (LEVELS, diag)]);
    }
}
