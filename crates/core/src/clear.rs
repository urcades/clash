//! Arms and what they hold kept out of the body. The keyed strokes, guards
//! and carries say where a palm goes and which way its weapon points; none
//! of them know how thick the body is, so an arm drawn back for a thrust
//! could stand in the chest and a low cut run through a thigh. After an arm
//! is posed it comes here: its six joints are moved, within their limits,
//! by as little as takes the arm and the weapon out of the trunk, the head
//! and the legs, the palm and the weapon's line kept as near as they can be
//! to what was asked.
//!
//! The body is a few round shapes in its bones' frames (the trunk's
//! ellipses, balls and rods for the head, thighs and shins), the arm and
//! weapon a string of balls. A damped least squares of fixed length from the
//! asked pose: the answer moves smoothly with the pose, so no frame jumps.
//!
//! One code for all: the page's bodies call it through the core
//! (`Core.clearArm`, from attack.js), the bots natively (attack.rs, hold.rs).

use crate::attack_data::{EDGE, GRIP, PALM};
use crate::ik::{apply, axis_turn, cross, dot, mul, tapply, M3, V3};
use crate::js;
use crate::rig::{Angles, Rig, Root};

const DEG: f64 = std::f64::consts::PI / 180.0;
const STEPS: usize = 40;
/// A step turns no joint further than this, radians.
const MOST: f64 = 0.35;

/// How hard each thing is held: metres of the palm's miss, of the weapon's
/// (or the hand's) turn at `LEVER` along it, of the edge's at `EDGE_LEVER`,
/// of a ball's depth in the body, and of a joint's turn from what was asked.
struct Hold {
    palm: f64,
    line: f64,
    edge: f64,
    joint: f64,
}
const OUT: f64 = 6.0;
const LEVER: f64 = 0.3;
const EDGE_LEVER: f64 = 0.08;
const WEAPON_HAND: Hold = Hold { palm: 1.0, line: 1.0, edge: 0.5, joint: 0.02 };
/// The second hand (its palm alone is held `firm`: it may turn on the grip).
const SECOND_HAND: Hold = Hold { palm: 1.0, line: 0.6, edge: 0.0, joint: 0.02 };

/// The trunk by height: y, half across, middle fore and aft, half fore and
/// aft (metres), in the torso's frame and in the hips'.
const TORSO: [[f64; 4]; 5] = [[0.0, 0.13, 0.01, 0.10], [0.14, 0.155, 0.01, 0.11], [0.26, 0.15, 0.01, 0.12], [0.36, 0.14, 0.01, 0.09], [0.43, 0.09, -0.02, 0.05]];
const HIPS: [[f64; 4]; 3] = [[-0.08, 0.13, 0.0, 0.11], [0.04, 0.15, 0.0, 0.11], [0.12, 0.13, 0.01, 0.10]];
/// The head's ball in its frame, a thigh's and a shin's rod: from, to, radii.
const HEAD: (V3, f64) = ([0.0, 0.1, 0.02], 0.1);
const THIGH: (V3, V3, f64, f64) = ([0.0, 0.0, -0.01], [0.0, -0.40, 0.0], 0.085, 0.055);
const SHIN: (V3, V3, f64, f64) = ([0.0, -0.44, -0.01], [0.0, -0.80, -0.02], 0.06, 0.04);
/// The arm's balls: how far along the upper arm, the forearm and the hand
/// (toward the fingers' knuckles), and their radii.
const UPPER: [(f64, f64); 3] = [(0.5, 0.03), (0.75, 0.045), (1.0, 0.045)];
const FORE: [(f64, f64); 3] = [(0.33, 0.045), (0.66, 0.04), (1.0, 0.035)];
const HAND: [(f64, f64); 2] = [(0.4, 0.035), (0.85, 0.035)];
/// A ball each this far along the weapon, and its radius (its shape's own
/// thickness is slight against the body's).
const ALONG: f64 = 0.07;
const WEAPON_R: f64 = 0.015;

/// What the arm holds: how far it reaches behind and ahead of the palm,
/// metres along the grip (0, 0: an empty hand).
#[derive(Clone, Copy, Debug, Default)]
pub struct Held {
    pub back: f64,
    pub ahead: f64,
    /// How much harder than usual its line is kept (0, 1: as usual): a
    /// thrust's point runs true and only the elbow swings clear.
    pub firm: f64,
}

#[derive(Clone, Copy)]
struct Rod {
    a: V3,
    b: V3,
    ra: f64,
    rb: f64,
}

/// The body round one arm, in its torso's frame.
struct Around {
    hips_r: M3,
    hips_o: V3,
    head: Option<V3>,
    rods: Vec<Rod>,
    /// + the body's left
    side: f64,
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn scale(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn len(a: V3) -> f64 {
    js::hypot3(a[0], a[1], a[2])
}
fn clamp01(x: f64) -> f64 {
    js::max(0.0, js::min(1.0, x))
}

/// How deep a ball of radius `r` at `p` is in a trunk by height `rows`, and
/// the way out; the top is a way out too, the open lower end none.
fn in_trunk(rows: &[[f64; 4]], p: V3, r: f64, side: f64, top: bool) -> Option<(f64, V3)> {
    let (lo, hi) = (rows[0][0], rows[rows.len() - 1][0]);
    if p[1] <= lo - r || p[1] >= hi + r {
        return None;
    }
    let y = js::max(lo, js::min(hi, p[1]));
    let mut i = 0;
    while i + 2 < rows.len() && y > rows[i + 1][0] {
        i += 1;
    }
    let (a, b) = (&rows[i], &rows[i + 1]);
    let u = (y - a[0]) / (b[0] - a[0]);
    let at = |k: usize| a[k] + (b[k] - a[k]) * u;
    let (ha, zc, hb) = (at(1) + r, at(2), at(3) + r);
    let (x, z) = (p[0], p[2] - zc);
    let rho = js::hypot(x / ha, z / hb);
    if rho >= 1.0 {
        return None;
    }
    // the way out: square to the ellipse, and the deeper the more to the
    // front and the arm's own side, where an arm belongs
    let deep = 1.0 - rho;
    let (gx, gz) = (x / (ha * ha), z / (hb * hb));
    let g = js::max(js::hypot(gx, gz) / js::max(rho, 1e-6), 1e-6);
    let (nx, nz) = (gx / js::max(rho, 1e-6) / g + side * 0.6 * deep, gz / js::max(rho, 1e-6) / g + 1.5 * deep);
    let l = js::max(js::hypot(nx, nz), 1e-6);
    let mut pen = deep / g;
    // (past an end: less of it)
    let past = js::max(lo - p[1], p[1] - hi);
    if past > 0.0 {
        pen = js::min(pen, r - past);
    }
    let up = hi + r - p[1];
    if top && up < pen {
        return Some((up, [0.0, 1.0, 0.0]));
    }
    Some((pen, [nx / l, 0.0, nz / l]))
}

fn in_ball(c: V3, big: f64, p: V3) -> Option<(f64, V3)> {
    let d = sub(p, c);
    let l = len(d);
    (l < big).then(|| (big - l, if l > 1e-6 { scale(d, 1.0 / l) } else { [0.0, 0.0, 1.0] }))
}

impl Around {
    /// Every shape a ball of radius `r` at `p` is in, told to `f`.
    fn each(&self, p: V3, r: f64, weapon: bool, mut f: impl FnMut(f64, V3)) {
        if let Some((d, n)) = in_trunk(&TORSO, p, r, self.side, true) {
            f(d, n);
        }
        if let Some((d, n)) = in_trunk(&HIPS, tapply(&self.hips_r, sub(p, self.hips_o)), r, self.side, false) {
            f(d, apply(&self.hips_r, n));
        }
        if let Some((d, n)) = self.head.and_then(|c| in_ball(c, HEAD.1 + r, p)) {
            f(d, n);
        }
        for k in self.rods.iter().filter(|_| !weapon) {
            let ab = sub(k.b, k.a);
            let u = clamp01(dot(sub(p, k.a), ab) / js::max(dot(ab, ab), 1e-9));
            if let Some((d, n)) = in_ball(add(k.a, scale(ab, u)), k.ra + (k.rb - k.ra) * u + r, p) {
                f(d, n);
            }
        }
    }
}

/// The arm as posed: the turns' axes and pivots (one a dof), its joints and
/// the hand's frame.
struct Arm {
    axes: [(V3, V3); 6],
    shoulder: V3,
    elbow: V3,
    wrist: V3,
    hand: M3,
}

/// One arm's joints, their parts and pivots.
struct Limb {
    j: [usize; 3],
    pivot: [V3; 3],
}

impl Limb {
    fn of(rig: &Rig, left: bool) -> Option<Limb> {
        let s = &rig.side[usize::from(!left)];
        let j = [s.arm?, s.forearm?, s.hand?];
        let at = |j: usize| rig.joint_part[j].map(|p| rig.parts[p].pivot);
        Some(Limb { j, pivot: [at(j[0])?, at(j[1])?, at(j[2])?] })
    }
    fn posed(&self, rig: &Rig, q: &[f64; 6]) -> Arm {
        let mut m: M3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        let (mut o, mut n) = ([0.0; 3], 0);
        let mut axes = [([0.0; 3], [0.0; 3]); 6];
        let mut at = [[0.0; 3]; 3];
        for i in 0..3 {
            o = add(o, apply(&m, self.pivot[i]));
            at[i] = o;
            for d in &rig.joints[self.j[i]].dofs {
                let k = 3 * d.axis;
                axes[n] = (scale([m[k], m[k + 1], m[k + 2]], d.sign), o);
                m = mul(&m, &axis_turn(d.axis, d.sign * q[n] * DEG));
                n += 1;
            }
        }
        Arm { axes, shoulder: at[0], elbow: at[1], wrist: at[2], hand: m }
    }
}

/// The normal equations being summed.
struct Sum {
    a: [f64; 36],
    b: [f64; 6],
}
impl Sum {
    fn row(&mut self, j: &[f64; 6], r: f64, w: f64) {
        for i in 0..6 {
            self.b[i] -= w * j[i] * r;
            for k in 0..6 {
                self.a[6 * i + k] += w * j[i] * j[k];
            }
        }
    }
    /// The three rows of a miss `e` of a point `p` moved by the first `n`
    /// turns (`free`: a direction, turned but not carried).
    fn point(&mut self, arm: &Arm, p: V3, n: usize, free: bool, e: V3, w: f64) {
        let mut rows = [[0.0; 6]; 3];
        for (k, (axis, o)) in arm.axes.iter().enumerate().take(n) {
            let d = cross(*axis, if free { p } else { sub(p, *o) });
            for i in 0..3 {
                rows[i][k] = d[i];
            }
        }
        for i in 0..3 {
            self.row(&rows[i], e[i], w);
        }
    }
    fn solve(mut self) -> [f64; 6] {
        // (Cholesky's order without its roots: the matrix is positive)
        for i in 0..6 {
            let p = self.a[7 * i];
            for r in i + 1..6 {
                let f = self.a[6 * r + i] / p;
                for c in i..6 {
                    self.a[6 * r + c] -= f * self.a[6 * i + c];
                }
                self.b[r] -= f * self.b[i];
            }
        }
        for i in (0..6).rev() {
            for c in i + 1..6 {
                self.b[i] -= self.a[6 * i + c] * self.b[c];
            }
            self.b[i] /= self.a[7 * i];
        }
        self.b
    }
}

/// The balls of an arm holding `held`: a place, how many of the turns move
/// it, its radius.
fn balls(arm: &Arm, palm: V3, grip: V3, held: &Held, knuckles: V3, second: bool, out: &mut Vec<(V3, usize, f64)>) {
    out.clear();
    for (u, r) in UPPER {
        out.push((add(arm.shoulder, scale(sub(arm.elbow, arm.shoulder), u)), 3, r));
    }
    for (u, r) in FORE {
        out.push((add(arm.elbow, scale(sub(arm.wrist, arm.elbow), u)), 4, r));
    }
    for (u, r) in HAND {
        out.push((add(arm.wrist, scale(knuckles, u)), 6, r));
    }
    if !second && held.ahead > 0.0 {
        let n = ((held.ahead + held.back) / ALONG).ceil();
        for i in 0..=n as usize {
            out.push((add(palm, scale(grip, -held.back + (held.ahead + held.back) * i as f64 / n)), 6, WEAPON_R));
        }
    }
}

/// The arm of `left` or right in `a` moved, in place, out of the body, with
/// what it holds. `second`: the hand that follows on a weapon the other arm
/// carries (its palm hardly gives). Clear already, not a bit changes.
pub fn arm(rig: &Rig, a: &mut Angles, left: bool, held: Held, second: bool) {
    solve(rig, a, left, held, second, STEPS);
}

/// How much of that arm, and of what it holds, is in the body as posed: the
/// sum of its balls' squared depths (metres²; what a search of keys keeps
/// down: tools/swing-keys.mjs).
pub fn depth(rig: &Rig, a: &Angles, left: bool, held: Held, second: bool) -> f64 {
    solve(rig, &mut a.clone(), left, held, second, 0)
}

fn solve(rig: &Rig, a: &mut Angles, left: bool, held: Held, second: bool, steps: usize) -> f64 {
    let Some(limb) = Limb::of(rig, left) else { return 0.0 };
    let Some(torso) = rig.torso.and_then(|j| rig.joint_part[j]) else { return 0.0 };
    let mut bones = Vec::new();
    rig.matrices(&Root::default(), a, &mut bones);
    let rot = |b: usize| -> M3 {
        let f = |k: usize| f64::from(bones[16 * b + k]);
        [f(0), f(1), f(2), f(4), f(5), f(6), f(8), f(9), f(10)]
    };
    let pos = |b: usize| -> V3 { [f64::from(bones[16 * b + 12]), f64::from(bones[16 * b + 13]), f64::from(bones[16 * b + 14])] };
    let (rt, ot) = (rot(torso), pos(torso));
    let into = |b: usize, p: V3| tapply(&rt, sub(add(apply(&rot(b), p), pos(b)), ot));
    let hips = rig.parts[torso].parent.unwrap_or(torso);
    let rh = rot(hips);
    let mut hips_r = [0.0; 9];
    for c in 0..3 {
        let v = tapply(&rt, [rh[3 * c], rh[3 * c + 1], rh[3 * c + 2]]);
        hips_r[3 * c..3 * c + 3].copy_from_slice(&v);
    }
    let mut rods = Vec::with_capacity(4);
    for s in &rig.side {
        for (b, k) in [(s.leg_part, &THIGH), (s.shin_bone, &SHIN)] {
            if let Some(b) = b {
                rods.push(Rod { a: into(b, k.0), b: into(b, k.1), ra: k.2, rb: k.3 });
            }
        }
    }
    let around = Around { hips_r, hips_o: into(hips, [0.0; 3]), head: rig.head_part.map(|b| into(b, HEAD.0)), rods, side: if left { 1.0 } else { -1.0 } };

    let flip = if left { -1.0 } else { 1.0 };
    let palm_at = [flip * PALM[0], PALM[1], PALM[2]];
    let knuckles_at = [flip * -0.02, -0.1, 0.0];
    let [j0, j1, j2] = limb.j;
    let mut q = [a.v[j0][0], a.v[j0][1], a.v[j0][2], a.v[j1][0], a.v[j2][0], a.v[j2][1]];
    let asked = q;
    let mut lim = [(0.0, 0.0); 6];
    let mut n = 0;
    for j in limb.j {
        for d in &rig.joints[j].dofs {
            lim[n] = (d.lo, d.hi);
            n += 1;
        }
    }
    let base = if second { &SECOND_HAND } else { &WEAPON_HAND };
    let firm = js::max(1.0, held.firm);
    let hold = Hold { palm: base.palm * firm, line: if second { base.line } else { base.line * firm }, edge: base.edge * firm, joint: base.joint };
    let mut list = Vec::with_capacity(40);
    let first = limb.posed(rig, &q);
    let (palm0, grip0, edge0) = (add(first.wrist, apply(&first.hand, palm_at)), apply(&first.hand, GRIP), apply(&first.hand, EDGE));
    // the misses of pose `q`: their sum of squares, and (`sum`) their
    // normal equations; whether any of it is in the body
    let mut miss = |q: &[f64; 6], mut sum: Option<&mut Sum>| -> (f64, bool) {
        let arm = limb.posed(rig, q);
        let (palm, grip, edge) = (add(arm.wrist, apply(&arm.hand, palm_at)), apply(&arm.hand, GRIP), apply(&arm.hand, EDGE));
        balls(&arm, palm, grip, &held, apply(&arm.hand, knuckles_at), second, &mut list);
        let (mut cost, mut touched) = (0.0, false);
        for &(p, turns, r) in &list {
            around.each(p, r, r == WEAPON_R, |deep, way| {
                touched = true;
                cost += OUT * deep * deep;
                if let Some(s) = sum.as_deref_mut() {
                    let mut j = [0.0; 6];
                    for (k, (axis, o)) in arm.axes.iter().enumerate().take(turns) {
                        j[k] = -dot(cross(*axis, sub(p, *o)), way);
                    }
                    s.row(&j, deep, OUT);
                }
            });
        }
        for (p, free, e, w) in [
            (palm, false, sub(palm, palm0), hold.palm),
            (grip, true, sub(grip, grip0), hold.line * LEVER * LEVER),
            (edge, true, sub(edge, edge0), hold.edge * EDGE_LEVER * EDGE_LEVER),
        ] {
            cost += w * dot(e, e);
            if let Some(s) = sum.as_deref_mut() {
                s.point(&arm, p, 6, free, e, w);
            }
        }
        for k in 0..6 {
            let (e, w) = ((q[k] - asked[k]) * DEG, hold.joint * hold.joint);
            cost += w * e * e;
            if let Some(s) = sum.as_deref_mut() {
                s.a[7 * k] += w;
                s.b[k] -= w * e;
            }
        }
        (cost, touched)
    };
    let asked_miss = miss(&q, None);
    if steps == 0 || !asked_miss.1 {
        return asked_miss.0 / OUT; // (as asked, no other miss)
    }
    let (mut cost, mut damp) = (f64::INFINITY, 1e-3);
    for _ in 0..steps {
        let mut s = Sum { a: [0.0; 36], b: [0.0; 6] };
        let c = miss(&q, Some(&mut s)).0;
        cost = js::min(cost, c);
        for k in 0..6 {
            s.a[7 * k] += damp;
            // (at a limit and pushed past it: held there, the others do the work)
            if (q[k] <= lim[k].0 && s.b[k] < 0.0) || (q[k] >= lim[k].1 && s.b[k] > 0.0) {
                for i in 0..6 {
                    s.a[6 * k + i] = 0.0;
                    s.a[6 * i + k] = 0.0;
                }
                s.a[7 * k] = 1.0;
                s.b[k] = 0.0;
            }
        }
        let d = s.solve();
        let big = d.iter().fold(0.0, |m: f64, v| js::max(m, v.abs()));
        if big < 1e-4 {
            break;
        }
        let k = if big > MOST { MOST / big } else { 1.0 };
        let to: [f64; 6] = std::array::from_fn(|i| js::max(lim[i].0, js::min(lim[i].1, q[i] + k * d[i] / DEG)));
        let c = miss(&to, None).0;
        if c < cost {
            (q, cost) = (to, c);
            damp = js::max(damp * 0.3, 1e-6);
        } else {
            damp *= 6.0;
        }
    }
    a.v[j0] = [q[0], q[1], q[2]];
    a.v[j1][0] = q[3];
    a.v[j2][0] = q[4];
    a.v[j2][1] = q[5];
    cost / OUT
}
