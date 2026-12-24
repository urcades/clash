//! A bot's arms and look as the page poses them after Motion.angles
//! (main.js npcPose: lookAt; Clone.finish's carry; gunPose with gun.js's
//! pose and bow.js's armsOf/armOnto). Line for line where it is cheap;
//! close elsewhere: no swing, guard, flinch, give, live weapon lag or
//! cower (6e: melee), no bow or crossbow, standing postures only.

use super::rig::Rig;
use super::world::World;
use clash_core::ik::{self, M3, V3};
use clash_core::js::{self, JsF64};
use clash_core::rig::{Angles, Root};
use clash_core::vmath;

const ARMS: [[&str; 4]; 2] = [["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"], ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"]];
const PALM: [V3; 2] = [[0.02, -0.045, -0.01], [-0.02, -0.045, -0.01]];
const DOWN_HAND: V3 = [0.0, -1.0, 0.0];
const ELBOW_W: f64 = 0.15;
const DIFF: f64 = 0.5;
const START: [[f64; 6]; 2] = [[80.0, 10.0, 0.0, 5.0, 0.0, 0.0], [80.0, 60.0, 0.0, 120.0, 0.0, 0.0]];
// gun.js
const ONE_OUT: f64 = 0.13;
const PAIR_OUT: f64 = 0.06;
const ONE_BELOW: f64 = 0.19;
const AIM_BELOW: f64 = 0.1;
const REACH: f64 = 0.62;
const AIM_REACH: f64 = 0.93;
const POCKET: V3 = [0.05, 0.03, 0.07];
const AIM_UP: f64 = 0.08;
const AIM_IN: f64 = 0.02;
const LOW: V3 = [-0.09, 0.25, 0.3];
const LOW_TURN: f64 = -32.0;
const LOW_RISE: V3 = [0.2, 0.18, 0.05];
const LOW_AIM: f64 = 0.09;
const LONG_TWIST: f64 = -35.0;
const PAIR_TWIST: f64 = -10.0;
const GUN_CURL: f64 = 85.0;
const WORK_CURL: f64 = 2.5;
const WORK_MOST: f64 = 1.5;
const GUN_EASE_MS: f64 = 140.0;
const FORE_LEAST: f64 = 0.13;
const PLACE: V3 = [0.03, -0.33, 0.29];
const STUB: f64 = 30.0;

/// Gun.HOLDS: a gun's grip, butt and fore-end (cells of its model: down,
/// along the bore), the grip's half depth and the fore-end's half width
/// (mm), and whether it is held low (1 shouldered to aim, 2 never).
struct Hold {
    grip: [f64; 2],
    deep: f64,
    butt: [f64; 2],
    fore: [f64; 2],
    half: f64,
    low: u8,
}
fn hold_of(weapon: &str, kind: Kind) -> Hold {
    let one = |grip, deep| Hold { grip, deep, butt: [0.0; 2], fore: [0.0; 2], half: 0.0, low: 0 };
    let long = |grip, butt, fore, half, low| Hold { grip, deep: STUB, butt, fore, half, low };
    match weapon {
        "pistol" => one([1.0, -1.0], 30.0),
        "revolver" => one([1.0, -2.0], 36.0),
        "hand-cannon" | "smg" | "charge-pistol" => one([1.0, -2.5], 38.0),
        "rifle" | "shotgun" | "slug-gun" => long([3.0, -2.5], [0.5, -16.0], [0.5, 11.0], 12.0, 0),
        "carbine" | "burst-rifle" => long([3.0, -2.5], [0.5, -14.0], [0.5, 10.0], 12.0, 0),
        "beam" => long([2.5, -2.5], [0.5, -14.0], [0.5, 11.0], 12.0, 0),
        "grenade-launcher" => long([3.0, -2.5], [0.5, -14.0], [0.5, 12.0], 12.0, 0),
        "lmg" => long([3.0, -3.0], [0.5, -16.0], [-0.5, 11.0], 12.0, 1),
        "sniper" => long([3.0, -2.5], [0.5, -18.0], [0.5, 6.5], 30.0, 1),
        "gatling" => long([3.3, -6.0], [0.5, -10.0], [0.5, 9.0], 30.0, 2),
        "flamethrower" => long([3.0, -3.5], [0.5, -14.0], [4.5, 8.0], 50.0, 2),
        _ if kind == Kind::Long => long([3.0, -2.5], [0.5, -16.0], [0.5, 11.0], 12.0, 0),
        _ => one([1.0, -1.0], 30.0),
    }
}
/// The elbow's way and the solving's start of the trigger arm (`second`
/// false) or the other's, for a right hand's gun (Gun.ELBOW, Gun.START).
fn arm_way(kind: Kind, low: bool, second: bool, side: usize) -> (V3, [f64; 6]) {
    let (e, q) = match (kind, low, second) {
        (Kind::One, _, false) => ([-0.25, -0.59, 0.77], [30.0, -5.0, -40.0, 100.0, -40.0, 5.0]),
        (Kind::One, _, true) => ([0.0, -1.0, 0.0], [60.0, -25.0, 0.0, 50.0, -40.0, -20.0]),
        (Kind::Pair, _, false) => ([-0.43, -0.85, 0.31], [30.0, -5.0, -45.0, 97.0, -45.0, 10.0]),
        (Kind::Pair, _, true) => ([0.31, 0.14, 0.94], [40.0, -5.0, -60.0, 95.0, -45.0, 10.0]),
        (Kind::Long, false, false) => ([-0.25, -0.59, 0.77], [15.0, 0.0, -60.0, 105.0, -45.0, 8.0]),
        (Kind::Long, false, true) => ([0.97, -0.24, 0.0], [60.0, -25.0, 0.0, 50.0, -40.0, -20.0]),
        (Kind::Long, true, false) => ([-0.43, -0.85, -0.31], [0.0, 5.0, -30.0, 90.0, -20.0, 0.0]),
        (Kind::Long, true, true) => ([0.31, 0.14, 0.94], [60.0, -30.0, 30.0, 15.0, -30.0, -20.0]),
    };
    let flip = (side == 0) != second;
    (unit(if flip { [-e[0], e[1], e[2]] } else { e }, [0.0, 1.0, 0.0]), q)
}
/// Gun.topOf: the top of a gun whose bore lies along `y`, turned `cant` about it.
fn top_of(y: V3, cant: f64) -> V3 {
    let u = unit([-y[0] * y[1], 1.0 - y[1] * y[1], -y[2] * y[1]], [0.0, 0.0, 1.0]);
    if cant != 0.0 { add(u.map(|c| c * js::cos(cant)), cross(y, u), js::sin(cant)) } else { u }
}
/// Gun.inGun
fn in_gun(p: V3, y: V3, u: V3) -> V3 {
    add(add(u.map(|c| -c * p[0]), y, p[1]), cross(y, u), p[2])
}
fn curl_of(v: f64) -> f64 {
    GUN_CURL + WORK_CURL * js::max(-1.0, js::min(1.0, v / WORK_MOST))
}

/// What a gun's handling makes of its pose (Gun.pose's `work`;
/// Handling.reload): `feed` is where the other hand goes: (the gun's port,
/// cells; how far away from it to the belt; how far from its place).
#[derive(Debug, Clone, Copy, Default)]
pub struct Work {
    pub tip: f64,
    pub cant: f64,
    pub drop: f64,
    pub back: f64,
    pub feed: Option<(V3, f64, f64)>,
}
fn keyed(keys: &[(f64, f64)], u: f64) -> f64 {
    if u <= keys[0].0 {
        return keys[0].1;
    }
    for k in keys.windows(2) {
        if u <= k[1].0 {
            return k[0].1 + (k[1].1 - k[0].1) * smooth((u - k[0].0) / (k[1].0 - k[0].0));
        }
    }
    keys[keys.len() - 1].1
}
/// Handling.reload
pub fn reload_work(weapon: &str, u: f64, rounds: f64, side: usize, free: bool) -> Work {
    const ONE: [f64; 4] = [0.45, 0.5, 0.0, 0.08];
    const LONG: [f64; 4] = [0.4, 0.6, -0.02, 0.0];
    const LOWER: [f64; 4] = [0.2, 0.4, -0.04, 0.0];
    let (at, h): (V3, [f64; 4]) = match weapon {
        "smg" => ([7.0, -5.0, 1.0], ONE),
        "charge-pistol" => ([5.5, -4.0, 1.0], ONE),
        "revolver" => ([1.0, 0.0, 3.0], [0.7, 0.5, 0.0, 0.08]),
        "hand-cannon" => ([1.5, 0.0, 3.0], [0.7, 0.5, 0.0, 0.08]),
        "rifle" => ([8.0, 0.0, 1.0], LONG),
        "carbine" => ([9.0, 0.0, 1.0], LONG),
        "burst-rifle" => ([9.0, -5.0, 3.0], LONG),
        "beam" => ([5.0, 0.0, 2.0], LONG),
        "shotgun" | "slug-gun" => ([4.0, 1.0, 2.0], LONG),
        "grenade-launcher" => ([6.0, 2.0, 3.0], LONG),
        "sniper" => ([6.0, -1.0, 2.0], LOWER),
        "lmg" => ([8.0, 2.0, 5.0], LOWER),
        "gatling" => ([8.0, 1.0, 4.0], LOWER),
        "flamethrower" => ([6.0, 2.0, 4.0], LOWER),
        _ => ([5.0, -3.0, 1.0], ONE),
    };
    let sign = if side == 0 { -1.0 } else { 1.0 };
    let n = js::max(0.0, js::round(rounds));
    let edge = if n > 0.0 { js::min(0.2, 0.3 / n) } else { 0.12 };
    let k = js::min(smooth(u / edge), smooth((1.0 - u) / edge));
    if !free {
        return Work { tip: 0.5 * k, cant: 0.4 * sign * k, drop: 0.16 * k, back: 0.12 * k, feed: None };
    }
    let c = if n > 0.0 { (u * n) % 1.0 } else { 0.0 };
    let away = if n > 0.0 {
        keyed(&[(0.0, 1.0), (0.08, 1.0), (0.55, 0.0), (0.7, 0.0), (1.0, 1.0)], if u >= 1.0 { 1.0 } else { c })
    } else {
        keyed(&[(0.12, 0.0), (0.2, 0.0), (0.42, 1.0), (0.52, 1.0), (0.76, 0.0), (0.86, 0.0)], u)
    };
    let push = if n > 0.0 { js::max(0.0, 1.0 - (c - 0.62).abs() / 0.08) } else { js::max(0.0, 1.0 - (u - 0.79).abs() / 0.04) };
    Work { tip: h[0] * k + 0.05 * push, cant: h[1] * sign * k, drop: h[2] * k - 0.01 * push, back: h[3] * k, feed: Some(([at[0], at[1], -sign * at[2]], away, k)) }
}

fn grip_dir() -> V3 {
    let a = 15.0 * std::f64::consts::PI / 180.0;
    [0.0, js::sin(a), js::cos(a)]
}
fn grips_of(weapon: &str) -> V3 {
    match weapon {
        "revolver" | "hand-cannon" => [1.0, -3.0, 0.0],
        "rifle" | "shotgun" | "carbine" | "sniper" | "gatling" | "burst-rifle" | "lmg" | "slug-gun" | "beam" | "grenade-launcher" | "flamethrower" => [0.5, -3.0, 0.0],
        _ => [0.5, -1.0, 0.0],
    }
}
fn butt_of(weapon: &str) -> V3 {
    match weapon {
        "carbine" | "burst-rifle" | "beam" => [0.5, -14.0, 0.0],
        "sniper" => [0.5, -18.0, 0.0],
        "gatling" => [0.5, -10.0, 0.0],
        "grenade-launcher" | "flamethrower" => [0.5, -12.0, 0.0],
        _ => [0.5, -16.0, 0.0],
    }
}

fn add(a: V3, b: V3, k: f64) -> V3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn unit(v: V3, or: V3) -> V3 {
    let l = js::hypot3(v[0], v[1], v[2]);
    if l > 1e-9 { [v[0] / l, v[1] / l, v[2] / l] } else { or }
}
fn rot3(m: &[f32], b: usize) -> M3 {
    let o = 16 * b;
    [0, 1, 2, 4, 5, 6, 8, 9, 10].map(|i| f64::from(m[o + i]))
}
fn pos3(m: &[f32], b: usize) -> V3 {
    let o = 16 * b;
    [f64::from(m[o + 12]), f64::from(m[o + 13]), f64::from(m[o + 14])]
}

/// One side's arm (Bow.armsOf).
#[derive(Debug, Clone)]
pub struct Side {
    pub arm: usize,
    pub fore: usize,
    pub hand: usize,
    pub parent: usize,
    pub c1: V3,
    pub c2: V3,
    pub l: f64,
    /// the joints (angle set indices) of upper arm, forearm, hand, fingers
    pub j: [Option<usize>; 4],
}
/// Bow.armsOf(rig): by side (0 left, 1 right), and the torso and head.
#[derive(Debug, Clone)]
pub struct ArmsOf {
    pub side: [Side; 2],
    pub torso: usize,
    pub head: usize,
    pub jt: [Option<usize>; 3],
}

pub fn arms_of(rig: &Rig) -> Option<ArmsOf> {
    let index = |id: &str| rig.parts.iter().position(|p| p.id == id);
    let torso = index("torso")?;
    let head = index("head")?;
    let side = |s: usize| -> Option<Side> {
        let (a, f, h) = (index(ARMS[s][0])?, index(ARMS[s][1])?, index(ARMS[s][2])?);
        let (c1, c2) = (rig.parts[f].pivot, rig.parts[h].pivot);
        let l = js::hypot3(c1[0], c1[1], c1[2]) + js::hypot3(c2[0], c2[1], c2[2]) + js::hypot3(PALM[s][0], PALM[s][1], PALM[s][2]);
        Some(Side { arm: a, fore: f, hand: h, parent: rig.parts[a].parent?, c1, c2, l, j: ARMS[s].map(|k| rig.joint_index(k)) })
    };
    Some(ArmsOf { side: [side(0)?, side(1)?], torso, head, jt: ["torso", "neck", "head"].map(|k| rig.joint_index(k)) })
}

/// Weights armOnto lays the hand by (its opts).
struct Opts {
    along_w: f64,
    point: Option<V3>,
    point_w: f64,
    steps: usize,
    /// the target is the wrist's place, not the palm's
    wrist: bool,
    /// the elbow's way, in place of the side's own
    pole: Option<V3>,
    /// one start, always the same, in place of its own pose and the side's
    start: Option<[f64; 6]>,
}

/// M x = b, 6 × 6 (row-major), Gaussian elimination with pivoting (solveN).
fn solve_n(m: &[f64; 36], b: &[f64; 6]) -> [f64; 6] {
    let n = 6;
    let (mut a, mut x) = (*m, *b);
    for i in 0..n {
        let mut p = i;
        for r in i + 1..n {
            if a[n * r + i].abs() > a[n * p + i].abs() {
                p = r;
            }
        }
        if p != i {
            for k in 0..n {
                a.swap(n * i + k, n * p + k);
            }
            x.swap(i, p);
        }
        let d = if a[n * i + i] != 0.0 { a[n * i + i] } else { 1e-12 };
        for r in i + 1..n {
            let f = a[n * r + i] / d;
            for k in i..n {
                a[n * r + k] -= f * a[n * i + k];
            }
            x[r] -= f * x[i];
        }
    }
    for i in (0..n).rev() {
        let mut s = x[i];
        for k in i + 1..n {
            s -= a[n * i + k] * x[k];
        }
        x[i] = s / if a[n * i + i] != 0.0 { a[n * i + i] } else { 1e-12 };
    }
    x
}

const POLE: [V3; 2] = [[-0.3, -0.9, 0.3], [0.75, 0.05, 0.65]];

/// Bow.armOnto: arm `s` of `a` set (in place) so its palm lands on `t`,
/// the hand laid along `along`; what the palm misses by (m).
fn arm_onto(r: &Rig, arms: &ArmsOf, s: usize, a: &mut Angles, rp: &M3, sh: V3, t: V3, along: V3, o: &Opts) -> f64 {
    let l = &arms.side[s];
    let (Some(j0), Some(j1), Some(j2)) = (l.j[0], l.j[1], l.j[2]) else { return f64::INFINITY };
    let jn = [&r.core.joints[j0], &r.core.joints[j1], &r.core.joints[j2]];
    let dofs: Vec<(f64, f64)> = jn.iter().flat_map(|j| j.dofs.iter().map(|d| (d.lo, d.hi))).collect();
    if dofs.len() != 6 {
        return f64::INFINITY;
    }
    let pole = o.pole.unwrap_or_else(|| unit(POLE[s], [0.0, 0.0, -1.0]));
    let l1 = js::hypot3(l.c1[0], l.c1[1], l.c1[2]);
    let palm = PALM[s];
    let grip = grip_dir();
    let fk = |q: &[f64; 6]| {
        let r1 = ik::mul(rp, &ik::rotation(jn[0], &q[0..3]));
        let e = add(sh, ik::apply(&r1, l.c1), 1.0);
        let rf = ik::mul(&r1, &ik::rotation(jn[1], &q[3..4]));
        let wr = add(e, ik::apply(&rf, l.c2), 1.0);
        let rh = ik::mul(&rf, &ik::rotation(jn[2], &q[4..6]));
        (e, if o.wrist { wr } else { add(wr, ik::apply(&rh, palm), 1.0) }, ik::apply(&rh, grip), o.point.map(|_| ik::apply(&rh, DOWN_HAND)))
    };
    let want = add(sh, ik::apply(rp, pole), l1);
    let res = |q: &[f64; 6]| -> Vec<f64> {
        let (e, p, y, f) = fk(q);
        let mut out = Vec::with_capacity(12);
        for k in 0..3 {
            out.push(p[k] - t[k]);
        }
        for k in 0..3 {
            out.push(o.along_w * (y[k] - along[k]));
        }
        if let (Some(pt), Some(f)) = (o.point, f) {
            for k in 0..3 {
                out.push(o.point_w * (f[k] - pt[k]));
            }
        }
        for k in 0..3 {
            out.push(ELBOW_W * (e[k] - want[k]));
        }
        out
    };
    let hold = |q: [f64; 6]| -> [f64; 6] { std::array::from_fn(|k| js::min(dofs[k].1, js::max(dofs[k].0, q[k]))) };
    let cost = |r: &[f64]| r.iter().fold(0.0, |a, v| a + v * v);
    let solve = |q0: [f64; 6]| -> ([f64; 6], f64) {
        let mut q = hold(q0);
        let mut r0 = res(&q);
        for _ in 0..o.steps {
            let jc: Vec<Vec<f64>> = (0..6)
                .map(|j| {
                    let mut x = q;
                    x[j] += DIFF;
                    let rj = res(&x);
                    rj.iter().zip(&r0).map(|(v, rk)| (v - rk) / DIFF).collect()
                })
                .collect();
            let mut m = [0.0; 36];
            let mut b = [0.0; 6];
            for i in 0..6 {
                b[i] = -jc[i].iter().zip(&r0).fold(0.0, |a, (v, rk)| a + v * rk);
                for j in 0..6 {
                    m[6 * i + j] = jc[i].iter().zip(&jc[j]).fold(0.0, |a, (v, w)| a + v * w);
                }
                m[7 * i] = m[7 * i] * 1.05 + 1e-7;
            }
            let dq = solve_n(&m, &b);
            let next = hold(std::array::from_fn(|k| q[k] + js::max(-25.0, js::min(25.0, dq[k]))));
            let rn = res(&next);
            if cost(&rn) > cost(&r0) {
                break;
            }
            q = next;
            r0 = rn;
        }
        let c = cost(&r0);
        (q, c)
    };
    let best = if let Some(q0) = o.start {
        solve(q0)
    } else {
        let own = [a.v[j0][0], a.v[j0][1], a.v[j0][2], a.v[j1][0], a.v[j2][0], a.v[j2][1]];
        let (qa, ca) = solve(own);
        let (qb, cb) = solve(START[s]);
        if ca <= cb { (qa, ca) } else { (qb, cb) }
    };
    let q = best.0;
    a.v[j0][0] = q[0];
    a.v[j0][1] = q[1];
    a.v[j0][2] = q[2];
    a.v[j1][0] = q[3];
    a.v[j2][0] = q[4];
    a.v[j2][1] = q[5];
    let p = fk(&q).1;
    js::hypot3(p[0] - t[0], p[1] - t[1], p[2] - t[2])
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    One,
    Pair,
    Long,
}

/// Gun.kindOf(weapon, hands)
pub fn kind_of(weapon: &str, hands: u8) -> Kind {
    if hold_of(weapon, Kind::Long).half > 0.0 {
        Kind::Long
    } else if hands >= 2 {
        Kind::Pair
    } else {
        Kind::One
    }
}

fn hold_opts(point: V3, way: (V3, [f64; 6])) -> Opts {
    Opts { along_w: 0.03, point: Some(point), point_w: 0.04, steps: 24, wrist: true, pole: Some(way.0), start: Some(way.1) }
}

/// Gun.pose(rig, angles, d, side, kick, w, kind, weapon, m, aim, work): the
/// gun pose on `a`, in place, `w` of the way from the pose it had.
#[allow(clippy::too_many_arguments)]
pub fn gun_pose(r: &Rig, arms: &ArmsOf, a: &mut Angles, d: V3, side: usize, kick: f64, w: f64, kind: Kind, weapon: &str, m: f64, aim: f64, work: Option<&Work>) -> bool {
    let other = 1 - side;
    let feed = work.and_then(|k| k.feed);
    let both = kind != Kind::One || feed.is_some();
    let ids = arms.side[side].j;
    let oids: [Option<usize>; 4] = if both { arms.side[other].j } else { [None; 4] };
    if ids[..3].iter().any(|j| j.is_none()) {
        return false;
    }
    let mut was: Vec<(usize, [f64; 3])> = ids.iter().chain(oids.iter()).flatten().map(|&j| (j, a.v[j])).collect();
    let h = hold_of(weapon, kind);
    let low = if kind == Kind::Long { h.low } else { 0 };
    let twist = match kind {
        Kind::Long if low > 0 => LOW_TURN + if low == 1 { (LONG_TWIST - LOW_TURN) * aim } else { 0.0 },
        Kind::Long => LONG_TWIST,
        Kind::Pair => PAIR_TWIST,
        Kind::One => 0.0,
    };
    if twist != 0.0 {
        if let Some(jt) = arms.jt[0] {
            for j in arms.jt.iter().flatten() {
                was.push((*j, a.v[*j]));
            }
            let limit = |j: usize, i: usize, v: f64| {
                let q = &r.core.joints[j].dofs[i];
                js::min(q.hi, js::max(q.lo, v))
            };
            let t0 = a.v[jt][0];
            a.v[jt][0] = limit(jt, 0, t0 + if side == 0 { -twist } else { twist });
            let mut back = -(a.v[jt][0] - t0);
            for j in arms.jt[1..].iter().flatten() {
                let v0 = a.v[*j][0];
                a.v[*j][0] = limit(*j, 0, v0 + back);
                back -= a.v[*j][0] - v0;
            }
        }
    }
    let mut mm = Vec::new();
    r.core.matrices(&Root::default(), a, &mut mm);
    let e = add(pos3(&mm, arms.head), [0.0, 0.06, 0.0], 1.0);
    let l = &arms.side[side];
    let s = pos3(&mm, l.arm);
    let t0 = 16 * arms.torso;
    let axis = |c: usize| [f64::from(mm[t0 + 4 * c]), f64::from(mm[t0 + 4 * c + 1]), f64::from(mm[t0 + 4 * c + 2])];
    let (tx, ty, tz) = (axis(0), axis(1), axis(2));
    let inward = if side == 0 { tx.map(|c| -c) } else { tx };
    let long = js::hypot3(l.c1[0], l.c1[1], l.c1[2]) + js::hypot3(l.c2[0], l.c2[1], l.c2[2]);
    // (Grips.WRIST: where the wrists go from what each hand holds)
    let deep = if kind == Kind::Long { STUB } else { h.deep } / 1000.0;
    let mirrored = |p: V3, sd: usize| if sd == 0 { [p[0], p[1], -p[2]] } else { p };
    let wr = mirrored([0.05, -deep - 0.075, 0.012], side);
    let fwd = [0.0, 1.0, 0.0];
    let (mut barrel, mut grip) = if kind == Kind::Long {
        let far = add(e, d, 20.0);
        let up0 = top_of(d, 0.0);
        let butt = add(add(add(s, inward, POCKET[0] + AIM_IN * aim), tz, POCKET[2]), [0.0, AIM_UP * aim - POCKET[1], 0.0], 1.0);
        let along = unit(sub(far, butt), fwd);
        let high = add(butt, in_gun([(h.grip[0] - h.butt[0]) * m, (h.grip[1] - h.butt[1]) * m, 0.0], along, top_of(along, 0.0)), 1.0);
        if low > 0 {
            let down = js::max(0.0, -d[1]);
            let lift = LOW_RISE[0] * js::max(0.0, d[1]) + LOW_RISE[1] * down + if low == 2 { LOW_AIM * aim } else { 0.0 };
            let k = if low == 1 { aim * aim * (3.0 - 2.0 * aim) } else { 0.0 };
            let by = add(add(add(s, inward, -LOW[0]), tz, LOW[2] + LOW_RISE[2] * down), up0, -LOW[1] + lift);
            let grip: V3 = std::array::from_fn(|i| by[i] + (high[i] - by[i]) * k);
            (unit(sub(far, grip), fwd), grip)
        } else {
            (along, high)
        }
    } else {
        let u = top_of(d, 0.0);
        let r0 = cross(d, u);
        let out = if side == 0 { r0.map(|c| -c) } else { r0 };
        let from = add(add(e, out, (if kind == Kind::Pair { PAIR_OUT } else { ONE_OUT }) * (1.0 - aim)), u, -ONE_BELOW + (ONE_BELOW - AIM_BELOW) * aim);
        let reach = long * (REACH + (AIM_REACH - REACH) * aim);
        let v = sub(add(from, in_gun(wr, d, u), 1.0), s);
        let b = dot(d, v);
        let disc = b * b - (dot(v, v) - reach * reach);
        (d, add(from, d, js::max(0.2, if disc >= 0.0 { -b + disc.sqrt() } else { -b })))
    };
    let (tip, cant) = work.map_or((0.0, 0.0), |k| (k.tip, k.cant));
    if let Some(k) = work {
        if tip != 0.0 {
            barrel = unit(add(barrel.map(|c| c * js::cos(tip)), top_of(barrel, 0.0), js::sin(tip)), fwd);
        }
        grip = add(add(grip, [0.0, 1.0, 0.0], -k.drop), d, -k.back);
    }
    let up = top_of(barrel, cant);
    let g = add(add(grip, up, 0.04 * kick), barrel, -0.05 * kick);
    let length = unit(add(barrel, up, -0.8), fwd);
    let rp = |sd: usize| rot3(&mm, arms.side[sd].parent);
    arm_onto(r, arms, side, a, &rp(side), s, add(g, in_gun(wr, barrel, up), 1.0), up, &hold_opts(length, arm_way(kind, low > 0, false, side)));
    if both && oids[..3].iter().all(|j| j.is_some()) {
        let so = pos3(&mm, arms.side[other].arm);
        let is_long = kind == Kind::Long;
        let wo = mirrored(if is_long { [0.055, -0.09, h.half / 1000.0 + 0.012] } else { [0.075, -deep - 0.055, 0.05] }, other);
        let at = |y: f64| add(g, in_gun([wo[0] + if is_long { (h.fore[0] - h.grip[0]) * m } else { 0.0 }, wo[1] + if is_long { y } else { 0.0 }, wo[2]], barrel, up), 1.0);
        let mut y = if is_long { (h.fore[1] - h.grip[1]) * m } else { 0.0 };
        let (least, most) = (js::min(y, FORE_LEAST), 0.97 * long);
        for _ in 0..12 {
            if !(y > least) {
                break;
            }
            let v = sub(at(y), so);
            if js::hypot3(v[0], v[1], v[2]) <= most {
                break;
            }
            y = js::max(least, y - 0.015);
        }
        let rest = at(y);
        let p = match feed {
            Some((p, away, k)) => {
                let port = add(g, in_gun([(p[0] - h.grip[0]) * m, (p[1] - h.grip[1]) * m, p[2] * m], barrel, up), 1.0);
                let belt = add(add(add(so, if other == 0 { tx } else { tx.map(|c| -c) }, -PLACE[0]), tz, PLACE[2]), ty, PLACE[1]);
                let to: V3 = std::array::from_fn(|i| port[i] + (belt[i] - port[i]) * away);
                std::array::from_fn(|i| rest[i] + (to[i] - rest[i]) * k)
            }
            None => rest,
        };
        let right = cross(barrel, up);
        let across = if is_long { unit(add(right.map(|c| if other == 0 { c } else { -c }), up, 0.4), fwd) } else { length };
        arm_onto(r, arms, other, a, &rp(other), so, p, if is_long { barrel } else { up }, &hold_opts(across, arm_way(kind, low > 0, true, other)));
        // (a hand free of a one-handed gun comes to it from where it was)
        if let (Kind::One, Some((_, _, share))) = (kind, feed) {
            for j in oids.iter().flatten() {
                let v = was.iter().find(|(k, _)| k == j).map_or([0.0; 3], |(_, v)| *v);
                for i in 0..r.core.joints[*j].dofs.len().min(3) {
                    a.v[*j][i] = v[i] + (a.v[*j][i] - v[i]) * js::min(1.0, share);
                }
            }
        }
    }
    let sides: &[usize] = if both { &[side, other][..] } else { &[side][..] };
    for &sd in sides {
        if let Some(f) = arms.side[sd].j[3] {
            a.v[f][0] = curl_of(if sd == side { tip } else { cant });
        }
    }
    if w < 1.0 {
        for (j, v) in was {
            let n = r.core.joints[j].dofs.len().min(3);
            for i in 0..n {
                a.v[j][i] = v[i] + (a.v[j][i] - v[i]) * js::max(0.0, w);
            }
        }
    }
    true
}

/// Handling's arms put somewhere: `set` poses `a` from its bones as they
/// are, `w` of the way there.
struct Reach<'a> {
    r: &'a Rig,
    arms: &'a ArmsOf,
    mm: Vec<f32>,
}
impl Reach<'_> {
    fn new<'a>(r: &'a Rig, arms: &'a ArmsOf, a: &Angles) -> Reach<'a> {
        let mut mm = Vec::new();
        r.core.matrices(&Root::default(), a, &mut mm);
        Reach { r, arms, mm }
    }
    fn axis(&self, c: usize) -> V3 {
        let t = 16 * self.arms.torso + 4 * c;
        [f64::from(self.mm[t]), f64::from(self.mm[t + 1]), f64::from(self.mm[t + 2])]
    }
    /// The torso's way out to side `s`.
    fn out(&self, s: usize) -> V3 {
        if s == 0 { self.axis(0) } else { self.axis(0).map(|c| -c) }
    }
    /// `p` (out, up, forward) from shoulder `s`.
    fn from(&self, s: usize, p: V3) -> V3 {
        add(add(add(pos3(&self.mm, self.arms.side[s].arm), self.out(s), p[0]), self.axis(1), p[1]), self.axis(2), p[2])
    }
    /// Arm `s`'s wrist put at `p`, never past the arm's length.
    #[allow(clippy::too_many_arguments)]
    fn put(&self, a: &mut Angles, s: usize, p: V3, along: V3, point: V3, start: [f64; 6], pole: V3) {
        let l = &self.arms.side[s];
        let long = js::hypot3(l.c1[0], l.c1[1], l.c1[2]) + js::hypot3(l.c2[0], l.c2[1], l.c2[2]);
        let sh = pos3(&self.mm, l.arm);
        let v = sub(p, sh);
        let (far, most) = (js::hypot3(v[0], v[1], v[2]), 0.96 * long);
        let to = if far > most { add(sh, v, most / far) } else { p };
        let pole = if s == 0 { [-pole[0], pole[1], pole[2]] } else { pole };
        arm_onto(self.r, self.arms, s, a, &rot3(&self.mm, l.parent), sh, to, along, &hold_opts(point, (pole, start)));
    }
}
fn turn(r: &Rig, a: &mut Angles, j: Option<usize>, i: usize, v: f64) {
    if let Some(j) = j {
        let q = &r.core.joints[j].dofs[i];
        a.v[j][i] = js::min(q.hi, js::max(q.lo, a.v[j][i] + v));
    }
}
fn curl(arms: &ArmsOf, a: &mut Angles, s: usize, v: f64) {
    if let Some(f) = arms.side[s].j[3] {
        a.v[f][0] = v;
    }
}
fn blended(r: &Rig, arms: &ArmsOf, a: &mut Angles, w: f64, set: impl FnOnce(&mut Angles)) {
    if !(w > 0.0) {
        return;
    }
    let was: Vec<(usize, [f64; 3])> = arms.side.iter().flat_map(|s| s.j).chain(arms.jt).flatten().map(|j| (j, a.v[j])).collect();
    set(a);
    let k = js::max(0.0, js::min(1.0, w));
    if k < 1.0 {
        for (j, v) in was {
            for i in 0..r.core.joints[j].dofs.len().min(3) {
                a.v[j][i] = v[i] + (a.v[j][i] - v[i]) * k;
            }
        }
    }
}
fn mix(a: V3, b: V3, u: f64) -> V3 {
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * u)
}
const UP1: V3 = [0.0, 1.0, 0.0];
pub const SWING_MS: f64 = 420.0;
const LEAVE: f64 = 0.24;
const WORK_EASE_MS: f64 = 160.0;

/// What a body's hands are at besides its gun or its swing (main.js's
/// workOf): a throw (Handling.toss) or a wound wrapped (Handling.tend).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum What {
    Toss { side: usize, cock: f64, swing: Option<f64>, spear: bool, free: bool },
    Tend { part: usize, ms: f64, hands: [bool; 2] },
}
/// That, eased on and off.
#[derive(Debug, Clone, Copy)]
pub struct Doing {
    pub w: f64,
    pub t: f64,
    pub what: What,
}
/// A reload under way.
#[derive(Debug, Clone, Copy)]
pub struct Reload {
    /// the gun
    pub item: i64,
    pub since: f64,
    pub ms: f64,
    pub rounds: f64,
}
/// A throw just made: when, by which hand, how far wound back.
#[derive(Debug, Clone, Copy)]
pub struct Tossed {
    pub at: f64,
    pub side: usize,
    pub cock: f64,
    pub spear: bool,
    pub free: bool,
}

/// Handling.toss (no pin: bots throw no hand grenades).
#[allow(clippy::too_many_arguments)]
fn toss(r: &Rig, arms: &ArmsOf, a: &mut Angles, side: usize, cock: f64, swing: Option<f64>, pitch: f64, spear: bool, free: bool, w: f64) {
    let other = 1 - side;
    let sgn = if side == 0 { -1.0 } else { 1.0 };
    let s = swing.map_or(0.0, |s| js::max(0.0, js::min(1.0, s)));
    let (gone, over) = if swing.is_some() { (smooth(s / LEAVE), smooth((s - LEAVE) / 0.4)) } else { (0.0, 0.0) };
    let back = smooth(cock) * (1.0 - gone);
    blended(r, arms, a, w * (1.0 - smooth((s - 0.7) / 0.3)), |a| {
        let (yaw, lean) = (-26.0 * back + 20.0 * gone * (1.0 - 0.4 * over), -6.0 * back + 10.0 * gone);
        turn(r, a, arms.jt[0], 0, sgn * yaw);
        turn(r, a, arms.jt[0], 1, lean);
        turn(r, a, arms.jt[1], 0, -0.5 * sgn * yaw);
        turn(r, a, arms.jt[2], 0, -0.5 * sgn * yaw);
        turn(r, a, arms.jt[1], 1, -0.6 * lean);
        let f = Reach::new(r, arms, a);
        let (up, fwd) = (f.axis(1), f.axis(2));
        let p = mix(mix(mix([-0.02, -0.09, 0.32], [0.2, 0.14, -0.1], smooth(cock)), [0.02, 0.26, 0.36], gone), [-0.2, -0.2, 0.36], over);
        let at = add(f.from(side, p), up, pitch * 0.35 * gone * (1.0 - over));
        let look = unit(add(fwd, up, js::sin(js::max(-1.2, js::min(1.2, pitch))) / js::cos(js::max(-1.2, js::min(1.2, pitch)))), UP1);
        let hand = unit(add(up.map(|c| c * (1.0 - 1.4 * over)), fwd, 0.5 * gone + 0.6 * over - 0.3 * back), UP1);
        let along = if spear { look } else { unit(add(f.out(side).map(|c| -c), up, 0.4), UP1) };
        f.put(a, side, at, along, hand, [40.0, 40.0, -20.0, 100.0, 0.0, 0.0], [-0.8, -0.35, -0.1]);
        curl(arms, a, side, 80.0 * (1.0 - gone * (1.0 - 0.4 * over)));
        if free {
            let wound = js::max(back, cock * (1.0 - over));
            let q = mix(f.from(other, [-0.02, -0.24, 0.2]), f.from(other, [0.04, -0.1, 0.4]), wound);
            f.put(a, other, q, unit(add(up, f.out(other), -0.3), UP1), unit(add(fwd, f.out(other), -0.5), UP1), [55.0, 0.0, -40.0, 80.0, 0.0, 0.0], [-0.3, -0.9, 0.2]);
            curl(arms, a, other, 0.0);
        }
    });
}

/// Handling.tend, a wound wrapped.
#[allow(clippy::too_many_arguments)]
fn tend(r: &Rig, arms: &ArmsOf, a: &mut Angles, part: usize, hands: [bool; 2], ms: f64, w: f64) {
    const START: [f64; 6] = [45.0, 5.0, -45.0, 90.0, 0.0, 0.0];
    let Some(id) = r.parts.get(part).map(|p| p.id.as_str()) else { return };
    let leg = id.contains("leg") || id.contains("foot");
    let arm = (id.contains("arm") || id.contains("hand") || id.contains("finger")).then(|| usize::from(!id.contains("left")));
    // (main.js's partMid)
    let mid = r.parts.iter().find(|p| p.parent == Some(part)).map_or(if id == "head" { 0.08 } else { 0.0 }, |p| p.pivot[1] / 2.0);
    blended(r, arms, a, w, |a| {
        if leg {
            turn(r, a, arms.jt[0], 1, 22.0);
        }
        if id != "head" && id != "neck" {
            turn(r, a, arms.jt[1], 1, 12.0);
            turn(r, a, arms.jt[2], 1, 14.0);
        }
        if let Some(k) = arm {
            let f = Reach::new(r, arms, a);
            f.put(a, k, f.from(k, [-0.08, -0.2, 0.26]), f.axis(1), unit(add(f.axis(2), f.out(k), -0.8), UP1), START, [-0.4, -0.9, 0.1]);
        }
        let f = Reach::new(r, arms, a);
        let (up, fwd) = (f.axis(1), f.axis(2));
        let o = 16 * part;
        let p: V3 = std::array::from_fn(|k| f64::from(f.mm[o + 12 + k]) + f64::from(f.mm[o + 4 + k]) * mid);
        let by = (ms / 900.0) * 2.0 * std::f64::consts::PI;
        for k in 0..2 {
            if !hands[k] || arm == Some(k) {
                continue;
            }
            let t = by + if k == 1 { std::f64::consts::PI } else { 0.0 };
            let out = f.out(k);
            let q = add(add(add(p, out, 0.05 + 0.055 * js::cos(t)), up, 0.055 * js::sin(t) + 0.02), fwd, 0.13);
            let d = add(out.map(|c| -0.8 * c), fwd, if leg { 0.2 } else { -0.35 });
            f.put(a, k, q, unit(add(up, fwd, 0.4), UP1), unit(add(d, up, -0.4), UP1), START, [-0.7, -0.7, 0.0]);
            curl(arms, a, k, 45.0 + 15.0 * js::sin(t));
        }
    });
}

impl World {
    /// lineSound's part of a bot's `reload <2|id> <0|1|2>` line: its
    /// hands' reload begun or over.
    pub fn reload_said(&mut self, i: usize, line: &str, now: f64) {
        let mut words = line.split(' ');
        if words.next() != Some("reload") {
            return;
        }
        let id = self.npcs[i].id;
        let step = words.nth(1);
        // (two guns at once: the hand whose gun it is)
        let hand: Option<i64> = words.next().and_then(|h| h.parse().ok());
        self.npcs[i].reload = (step == Some("0"))
            .then(|| {
                let gun = super::gun::both(&self.holds, self.arms.as_ref(), id).into_iter().find(|g| hand.is_none_or(|h| g.hand == h))?;
                let r = self.gun_rounds(id, &gun);
                let mag = gun.row.get("mag").num();
                let from_mag = !r.spare.iter().any(|x| (x.slot as f64) < mag + 1000.0) && r.mags.iter().any(|q| q.1 > 0);
                let pellets = js::max(1.0, gun.row.get("pellets").num().max(1.0));
                let rounds = (js::min(r.spare.len() as f64, js::max(0.0, mag - r.loaded.len() as f64)) / pellets).ceil();
                let per = gun.row.get("round_ms").num();
                let ms = super::gun::reload_ms(&gun.row, r.loaded.len(), r.spare.len(), super::gun::knobs(&self.tuning).reload_ms);
                Some(Reload { item: gun.item, since: now, ms: if from_mag && per > 0.0 { 2.0 * per } else { ms }, rounds: if per > 0.0 && !from_mag { rounds } else { 0.0 } })
            })
            .flatten();
    }

    /// The part its worst open wound is in (the server's own choice).
    fn worst_wound(&self, id: i64) -> Option<usize> {
        let w = self.wounds.iter().map(|(_, w)| w).filter(|w| w.body == id && w.plugged != Some(true)).filter_map(|w| w.blood.filter(|b| b.0 > 0 && !b.3).map(|b| (b.0, w.part)));
        w.max_by_key(|w| w.0).and_then(|w| usize::try_from(w.1).ok())
    }

    /// workOf for npc `i`.
    fn work_of(&mut self, i: usize, now: f64) -> Option<What> {
        let id = self.npcs[i].id;
        if let Some(t) = self.npcs[i].tossed {
            if now - t.at > SWING_MS {
                self.npcs[i].tossed = None;
            } else {
                return Some(What::Toss { side: t.side, cock: t.cock, swing: Some((now - t.at) / SWING_MS), spear: t.spear, free: t.free });
            }
        }
        if let Some(t) = self.toss_wind(id, now) {
            return Some(What::Toss { side: t.side, cock: t.cock, swing: None, spear: t.spear, free: t.free });
        }
        if !self.npcs[i].wrapping {
            return None;
        }
        let part = self.worst_wound(id)?;
        let it = [0, 1].map(|h| self.holds.get(&(id, h)).map(|x| x.item));
        let gun = super::gun::held(&self.holds, self.arms.as_ref(), id).is_some();
        let hands = match it {
            [Some(l), Some(r)] => [l == r || !gun, false],
            _ => [it[0].is_none(), it[1].is_none()],
        };
        Some(What::Tend { part, ms: now, hands })
    }
    /// Its throw winding up, as its pose has it.
    pub fn toss_wind(&self, id: i64, now: f64) -> Option<Tossed> {
        let t = self.throw_winds.get(&id)?;
        let free = self.holds.get(&(id, 1 - t.hand)).is_none_or(|x| x.item == t.item);
        Some(Tossed { at: now, side: usize::from(t.hand == 1), cock: 0.35 + 0.65 * super::throw::share_pm(&self.throw_knobs(), now - t.since) / 1000.0, spear: t.shape == "point", free })
    }

    /// workPose for npc `i`, after its gun's pose.
    fn work_pose(&mut self, i: usize, can: bool, now: f64) {
        let at = if can { self.work_of(i, now) } else { None };
        let (Some(r), Some(arms)) = (self.rig.as_ref(), self.arms_of.as_ref()) else { return };
        let n = &mut self.npcs[i];
        let same = |a: &What, b: &What| matches!((a, b), (What::Toss { .. }, What::Toss { .. }) | (What::Tend { .. }, What::Tend { .. }));
        let mut st = match (n.work, at) {
            (Some(st), _) => st,
            (None, Some(what)) => Doing { w: 0.0, t: now, what },
            (None, None) => return,
        };
        let dt = js::max(0.0, js::min(100.0, now - st.t));
        st.t = now;
        match at {
            Some(what) if same(&what, &st.what) || !(st.w > 0.0) => {
                st.what = what;
                st.w = js::min(1.0, st.w + dt / WORK_EASE_MS);
            }
            _ => st.w = js::max(0.0, st.w - dt / WORK_EASE_MS),
        }
        n.work = (st.w > 0.0 || at.is_some()).then_some(st);
        let pitch = n.pose.look_pitch;
        let Some(a) = n.angles.as_mut() else { return };
        let w = smooth(st.w);
        match st.what {
            What::Toss { side, cock, swing, spear, free } => toss(r, arms, a, side, cock, swing, pitch, spear, free, w),
            What::Tend { part, ms, hands } => tend(r, arms, a, part, hands, ms, w),
        }
    }
}

/// gunShows' record: how far the gun pose is on.
#[derive(Debug, Clone, Default)]
pub struct Show {
    pub w: f64,
    pub t: Option<f64>,
}

impl World {
    /// lookAt(s, from, target) for npc `i`: its look toward its foe's head
    /// as it senses it (sensedHead), from its own head as last drawn.
    pub fn npc_look(&mut self, i: usize) {
        let Some(arms) = self.arms_of.as_ref() else { return };
        let n = &self.npcs[i];
        if n.bones.len() < 16 * (arms.head + 1) {
            return;
        }
        let from = pos3(&n.bones, arms.head);
        let s = &n.sensed;
        let target = if s.truthy() {
            let o = s.get("other");
            let v = if o.get("head").truthy() { o.get("head") } else if o.get("centre").truthy() { o.get("centre") } else { &clash_core::val::Val::Null };
            if v.truthy() { [v.n(0), v.n(1), v.n(2)] } else { let p = o.get("pos"); [p.n(0), p.n(1) + 1.6, p.n(2)] }
        } else {
            // playerHeadAt: its foe's head as last posed (else the page's
            // eye, not known here: the look kept)
            let Some(f) = n.foe.and_then(|f| self.npc(f)).filter(|f| f.bones.len() >= 16 * (arms.head + 1)) else { return };
            pos3(&f.bones, arms.head)
        };
        let (dx, dy, dz) = (target[0] - from[0], target[1] - from[1], target[2] - from[2]);
        let n = &mut self.npcs[i];
        let (sy, cy) = (js::sin(n.pose.yaw), js::cos(n.pose.yaw));
        let ahead = -sy * dx - cy * dz;
        let left = -cy * dx + sy * dz;
        n.pose.look_yaw = left.jatan2(ahead);
        n.pose.look_pitch = dy.jatan2(js::hypot(dx, dz));
    }

    /// Clone.finish (the carry: Attack.apply with no swing, clamped) and
    /// gunPose for npc `i`, after Motion.angles.
    pub fn npc_arms(&mut self, i: usize, now: f64, dt: f64) {
        let (Some(r), Some(arms)) = (self.rig.as_ref(), self.arms_of.as_ref()) else { return };
        let id = self.npcs[i].id;
        let worn = self.wears(id);
        let standing = self.npcs[i].pose.posture.as_ref().is_none_or(|p| p.to == 0);
        let lies = self.npcs[i].pose.posture.as_ref().is_some_and(|p| p.to >= super::clone::DRAGGING);
        // Clone.finish: arm(...) when it carries
        let held = super::weapons::held(&self.holds, id);
        // liveLag: no swing, guard or posture owns the arm
        let pair = super::weapons::pair(&self.holds, id);
        let lag = {
            let swinging = self.npcs[i].f.swing.is_some();
            let c = match (held.as_ref(), pair || lies || !standing || swinging) {
                (Some(h), false) => self.arms.as_ref().and_then(|ar| ar.row(&h.weapon).cloned()).map(|row| (row, h)),
                _ => None,
            };
            let materials = self.arms.as_ref().map(|ar| ar.materials.clone()).unwrap_or_default();
            let wk = &self.knobs.wind;
            let muscle = self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64);
            let n = &mut self.npcs[i];
            live_lag(n, c, &materials, super::wind::strength(&n.wind, now, wk), muscle, dt)
        };
        let crumpled = self.npcs[i].pose.posture.as_ref().is_some_and(|p| p.to == super::clone::CRUMPLED);
        let swing = self.npcs[i].f.swing.clone().filter(|_| !crumpled);
        if swing.is_some() || (held.is_some() && !lies) {
            // what it carries (carriedBy), in the swing's grip (Hands.swingCarried)
            let carried = held.as_ref().and_then(|h| {
                let ar = self.arms.as_ref()?;
                let s = super::weapons::swing_for(ar, &self.weps, &self.holds, id, "light", None, None);
                let row = match s {
                    Some(s) if !s.bare => Some(s.row),
                    _ => ar.row(&h.weapon).cloned(),
                }?;
                Some(match swing.as_ref() {
                    Some(sw) if sw.weapon == h.weapon && (sw.grip == 1 || sw.grip == 2) && sw.grip != h.hands => (sw.row.clone(), sw.grip, h.left),
                    _ => (row, h.hands, h.left),
                })
            });
            let t = if swing.is_some() { now } else { self.npcs[i].pose.t };
            let mut angles = self.npcs[i].angles.take();
            if let (Some(m), Some(a)) = (self.motion.as_mut(), angles.as_mut()) {
                let row = carried.as_ref().map(|(row, _, _)| clash_core::attack::Row::from_val(row));
                let grip = carried.as_ref().map(|c| f64::from(c.1));
                let left = carried.as_ref().is_some_and(|c| c.2);
                if let Some(sw) = swing.as_ref() {
                    // Hands.poseFists: a one-arm punch rises from the item
                    // carried; holding nothing, from the arms as motion has
                    // them and back to them (bareWeight)
                    if sw.s.one_arm && row.is_some() && held.is_some() {
                        m.attack().apply(&r.core, a, None, 0.0, row.as_ref(), left, grip, false);
                    }
                    let fists = sw.s.style == Some(clash_core::attack::Style::Fists);
                    let kept = if fists { Some(punch_joints(&r.core, a)) } else { None };
                    m.attack().apply(&r.core, a, Some(&sw.s), t, row.as_ref(), left, grip, false);
                    if sw.weapon == super::weapons::BARE {
                        if let Some(kept) = kept.as_ref() {
                            let w = bare_weight(clash_core::attack::phase(&sw.s, t));
                            for (j, v) in kept {
                                for (k, x) in v.iter().enumerate() {
                                    a.v[*j][k] = x + (a.v[*j][k] - x) * w;
                                }
                            }
                        }
                    }
                    // (beside the swing: each guarding item's arm but the swing's own)
                    if !crumpled {
                        let sleft = sw.s.left;
                        if let Some((aim, w, list)) = guard_posed_of(&self.npcs[i], self.arms.as_ref(), &self.weps, &self.holds, &self.knobs, id, now, carried.as_ref(), Some(sleft), worn) {
                            let list: Vec<_> = list.into_iter().filter(|g| g.left != sleft).collect();
                            m.attack().guards(&r.core, a, &list, aim, w);
                        }
                    }
                } else if let Some(row) = row.as_ref() {
                    m.attack().apply(&r.core, a, None, t, Some(row), left, grip, false);
                    // (tired, the carried weapon hangs lower, standing: Hands.lower
                    // by its breath, Hands.carryLow; less as a guard rises)
                    let n = &mut self.npcs[i];
                    if let (Some(b), true, false) = (n.pose.breath, standing, pair) {
                        let gw = super::guard::weight(&mut n.guard, now, f64::NAN);
                        let side = match clash_core::attack::style(Some(row), grip) {
                            clash_core::attack::Style::Fists => None,
                            clash_core::attack::Style::Spear | clash_core::attack::Style::Blade2 => Some(false),
                            _ => Some(left),
                        };
                        if let Some(side_left) = side {
                            hands_lower(&r.core, a, side_left, carry_low(b) * (1.0 - gw));
                        }
                    }
                    // (its guard as far as it has risen, toward its own look: every
                    // guarding item on its own arm, Attack.guards)
                    if !crumpled {
                        if let Some((aim, w, list)) = guard_posed_of(&self.npcs[i], self.arms.as_ref(), &self.weps, &self.holds, &self.knobs, id, now, carried.as_ref(), None, worn) {
                            m.attack().guards(&r.core, a, &list, aim, w);
                        }
                    }
                    // (the live weapon: Attack.lagArm turns its arm by liveLag's offset)
                    if let Some((left, yaw, pitch)) = lag {
                        lag_arm(&r.core, a, left, yaw, pitch);
                    }
                }
                // (a clash's give: the weapon arm pushed along the knock, or
                // knocked open, before a second hand follows it: Attack.give)
                if !crumpled {
                    let give_ms = self.tuning.get("clash.give_ms").map_or(250.0, |v| js::max(0.0, v / 1000.0));
                    let give_m = self.tuning.get("clash.give_mm").map_or(super::clash::GIVE_M, |v| js::max(0.0, v / 1000.0));
                    let n = &self.npcs[i];
                    let open = super::clash::open_give(&n.guard, now);
                    let amount = super::clash::giving(n.f.give.as_ref(), now, give_ms);
                    let give = match (open, n.f.give) {
                        (Some((dir, amount, metres)), _) => Some((dir, amount, metres, None)),
                        (None, Some(g)) if amount > 0.0 => Some((g.dir, amount, give_m, g.hand)),
                        _ => None,
                    };
                    if let Some((dir, amount, metres, hand)) = give {
                        // (of two: knocked open, the guarding item's; a clash's, the met item's)
                        let pair = super::weapons::pair(&self.holds, id);
                        let hand = if !pair {
                            None
                        } else if open.is_some() {
                            super::guard::hands(self.arms.as_ref(), &self.holds, id).first().copied()
                        } else {
                            hand
                        };
                        let pair_row = hand.and_then(|l| {
                            let ar = self.arms.as_ref()?;
                            let s = super::weapons::swing_for(ar, &self.weps, &self.holds, id, "light", Some(l), None)?;
                            (!s.bare).then(|| clash_core::attack::Row::from_val(&s.row))
                        });
                        let w_left = swing.as_ref().map(|s| s.s.left).or(held.as_ref().map(|h| h.left)).unwrap_or(false);
                        let left = hand.unwrap_or(w_left);
                        if let Some(grow) = pair_row.as_ref().or(row.as_ref()) {
                            let root = (self.npcs[i].pose.yaw, a.pitch, a.roll);
                            super::clash::pose_give(m, r, a, grow, left, root, dir, amount, metres);
                        }
                    }
                }
                // (two hands: the left on the handle or the shaft, eased on and off)
                let n = &mut self.npcs[i];
                match (row.as_ref(), grip) {
                    (Some(row), Some(grip)) if grip >= 2.0 && !lies && n.pose.hands[0] => {
                        r.core.clamp(a);
                        if self.left_hold.is_none() {
                            self.left_hold = Some(clash_core::hold::Left::new(&r.core));
                        }
                        if let Some(Some(l)) = self.left_hold.as_mut() {
                            if clash_core::attack::style(Some(row), Some(grip)) == clash_core::attack::Style::Blade2 {
                                let hand = r.core.side[1].hand.and_then(|j| r.core.joint_part[j]).unwrap_or(0);
                                clash_core::hold::off_hand(&r.core, hand, l, a, row, n.off_hold.get_or_insert_with(Default::default), now);
                            } else {
                                clash_core::hold::two_hands(&r.core, l, a, row, &mut n.left_hold, now);
                            }
                        }
                    }
                    _ => n.off_hold = None,
                }
            }
            self.npcs[i].angles = angles;
        } else {
            self.npcs[i].off_hold = None;
        }
        // (Cut.lean: its last blow's flinch, not lying)
        {
            let n = &mut self.npcs[i];
            let to = n.pose.posture.as_ref().map_or(0, |p| p.to);
            if to < super::clone::DRAGGING {
                let fl = n.flinch;
                if let Some(a) = n.angles.as_mut() {
                    super::blows::lean(fl.as_ref(), now, &r.core, a);
                }
            }
        }
        {
            let n = &mut self.npcs[i];
            if let Some(a) = n.angles.as_mut() {
                r.core.clamp(a);
                // Motion.floor: the root kept off the floor
                if let Some(c) = self.posture_cache.as_ref() {
                    super::posture::floor(r, c, &n.pose, a);
                }
            }
        }
        // bowPose(body, angles, look, yaw, can, now) (TODO(6e): the bots' draws, Archer's `drawing`)
        {
            let bow = {
                let (l, rr) = (self.holds.get(&(id, 0)), self.holds.get(&(id, 1)));
                match (l, rr) {
                    (Some(l), Some(rr)) if l.item == rr.item => rr.weapon.as_deref().and_then(|w| self.arms.as_ref().map(|ar| ar.bows.get(w))).filter(|row| row.truthy()),
                    _ => None,
                }
            };
            let bow = bow.filter(|row| !(row.get("span_ms").num() > 0.0));
            let k = BowKnobs::of(&self.tuning);
            let n = &mut self.npcs[i];
            show_step(&mut n.bow_show, &k, now, None, 1.0, bow.is_some() && !lies && standing && n.f.swing.is_none());
            if bow.is_some() && n.bow_show.w > 0.0 {
                let (ly, lp, yaw) = (n.pose.look_yaw, n.pose.look_pitch, n.pose.yaw);
                let (sy, cy) = (js::sin(yaw + ly), js::cos(yaw + ly));
                let look = [-sy * js::cos(lp), js::sin(lp), -cy * js::cos(lp)];
                let (c, s) = (js::cos(-yaw), js::sin(-yaw));
                let d = [look[0] * c + look[2] * s, look[1], -look[0] * s + look[2] * c];
                let ph = phases(&n.bow_show, &k, now);
                let w = n.bow_show.w;
                if let Some(a) = n.angles.as_mut() {
                    bow_pose(r, arms, a, &ph, d, now / 1000.0, BRACE, w);
                }
            }
        }
        self.npc_gun(i, !lies && standing && self.npcs[i].f.swing.is_none(), now);
        self.work_pose(i, !lies && standing && self.npcs[i].f.swing.is_none(), now);
    }

    /// gunPose(body, angles, look, yaw, can, now)
    fn npc_gun(&mut self, i: usize, can: bool, now: f64) {
        let mut guns = super::gun::both(&self.holds, self.arms.as_ref(), self.npcs[i].id).into_iter();
        let (gun, off) = (guns.next(), guns.next());
        let pair = off.is_some();
        // (two guns at once: the other hand's by its own record)
        if pair {
            self.npc_gun_of(i, can, now, off, true, true);
        } else {
            self.npcs[i].off_show = Default::default();
        }
        self.npc_gun_of(i, can, now, gun, false, pair);
    }
    /// gunPoseOf: that for its gun `gun` (`off`: the second it holds;
    /// `pair`: of two).
    fn npc_gun_of(&mut self, i: usize, can: bool, now: f64, gun: Option<super::gun::GunHeld>, off: bool, pair: bool) {
        let (Some(r), Some(arms)) = (self.rig.as_ref(), self.arms_of.as_ref()) else { return };
        let id = self.npcs[i].id;
        let n = &mut self.npcs[i];
        let st = if off { &mut n.off_show } else { &mut n.gun_show };
        let dt = js::max(0.0, js::min(100.0, now - st.t.unwrap_or(now)));
        st.t = Some(now);
        let want = gun.is_some() && can;
        st.w = if want { js::min(1.0, st.w + dt / GUN_EASE_MS) } else { js::max(0.0, st.w - dt / GUN_EASE_MS) };
        let Some(g) = gun else { return };
        if !(st.w > 0.0) {
            return;
        }
        let w = st.w;
        // (Gun.kickAt of cb.recoil: the clone's, which never fires on the host)
        let kick = 0.0;
        let hands = super::gun::hands(&self.holds, id, &g);
        let kind = kind_of(&g.weapon, hands);
        let (ly, lp, yaw) = (n.pose.look_yaw, n.pose.look_pitch, n.pose.yaw);
        let (sy, cy) = (js::sin(yaw + ly), js::cos(yaw + ly));
        let look = [-sy * js::cos(lp), js::sin(lp), -cy * js::cos(lp)];
        // Bow.toBody(look, yaw)
        let (c, s) = (js::cos(-yaw), js::sin(-yaw));
        let d = [look[0] * c + look[2] * s, look[1], -look[0] * s + look[2] * c];
        let m = self.voxel_mm.unwrap_or(25.0) / 1000.0;
        let side = if g.hand == 1 { 1 } else { 0 };
        // (reloading, or the hands at other work, the gun down: main.js's gunPose)
        let busy = n.work.as_ref().filter(|k| matches!(k.what, What::Tend { .. })).map_or(0.0, |k| k.w);
        let work = match n.reload {
            Some(rl) if (!pair || rl.item == g.item) && now >= rl.since && now < rl.since + rl.ms => Some(reload_work(&g.weapon, (now - rl.since) / rl.ms, rl.rounds, side, hands > 1 || self.holds.get(&(id, 1 - g.hand)).is_none())),
            _ if busy > 0.0 => Some(Work { tip: 0.5 * busy, cant: 0.0, drop: 0.12 * busy, back: 0.1 * busy, feed: None }),
            _ => None,
        };
        if let Some(a) = n.angles.as_mut() {
            gun_pose(r, arms, a, d, side, kick, w, kind, &g.weapon, m, 0.0, work.as_ref());
        }
    }
}

/// liveLag(id, c, yaw, pitch, now, dt): the carried weapon's turn from its
/// carried pose this frame, (left, yaw, pitch) for lagArm; with no `c`
/// (row, held) its state is dropped.
fn live_lag(n: &mut super::npc::Npc, c: Option<(clash_core::val::Val, &super::weapons::HeldNow)>, materials: &clash_core::val::Val, strength: f64, muscle: f64, dt: f64) -> Option<(bool, f64, f64)> {
    use super::live;
    let fig = c.as_ref().and_then(|(row, _)| {
        let st = clash_core::attack::style(Some(&clash_core::attack::Row::from_val(row)), None);
        live::inertia(row, materials, matches!(st, clash_core::attack::Style::Spear | clash_core::attack::Style::Spear1))
    });
    let (Some(fig), Some((row, h))) = (fig, c) else {
        n.live = None;
        return None;
    };
    let (yaw, pitch) = (n.pose.yaw, n.pose.look_pitch);
    if n.live.as_ref().is_none_or(|l| l.row != row) {
        n.live = Some(live::Lag { s: live::create(yaw, 0.0), row: clash_core::val::Val::Null, grip: 0.0, left: false, weapon: String::new(), elev: 0.4, wall: None, hit: None, prev_tip: None, vel: None });
    }
    let pos = n.state.pos;
    let l = n.live.as_mut().unwrap();
    let grip = f64::from(h.hands);
    l.row = row;
    l.grip = grip;
    l.left = grip < 2.0 && h.left;
    l.weapon = h.weapon.clone();
    // TODO(6e): stuck in a wall (stuckBy)
    live::step(&mut l.s, (yaw, live::aim(pitch)), Some(&fig), live::push(grip, strength, muscle), dt, l.elev);
    l.hit = match l.wall {
        Some(w) => live::against(&mut l.s, &w, Some(pos)),
        None => None,
    };
    let (y, p) = live::offset(&l.s);
    Some((l.left, y, p))
}

/// Hands.keep: the joints a punch moves (the waist, both arms and
/// fingers), as they are.
fn punch_joints(rig: &clash_core::rig::Rig, a: &clash_core::rig::Angles) -> Vec<(usize, Vec<f64>)> {
    let mut js = vec![rig.torso];
    for s in &rig.side {
        js.extend([s.arm, s.forearm, s.hand, s.fingers]);
    }
    js.into_iter().flatten().map(|j| (j, a.v[j][..rig.joints[j].dofs.len().min(3)].to_vec())).collect()
}

/// Hands.bareWeight(phase): a bare punch eased up over its windup, held,
/// eased back over its recovery.
fn bare_weight(ph: clash_core::attack::Phase) -> f64 {
    use clash_core::attack::Stage;
    let smooth = |u: f64| {
        let u = u.clamp(0.0, 1.0);
        u * u * (3.0 - 2.0 * u)
    };
    match ph.stage {
        Stage::Windup => smooth(ph.u),
        Stage::Hold | Stage::Active => 1.0,
        Stage::Recover => 1.0 - smooth(ph.u),
        Stage::Done => 0.0,
    }
}

/// Attack.lagArm(rig, angles, hand, yaw, pitch).
/// Hands.carryLow(breath): how much lower a tired carry hangs (m).
fn carry_low(b: [f64; 4]) -> f64 {
    const SAG_LOW: f64 = 0.08;
    const GASP_LOW: f64 = 0.25;
    let sag = js::min(1.0, js::max(0.0, js::or0(b[2])));
    let gasp = js::min(1.0, js::max(0.0, js::or0(b[3])));
    let low = SAG_LOW * sag;
    low + (GASP_LOW - low) * gasp
}

/// Hands.lower(rig, angles, side, metres): the arm turned at its shoulder
/// so its hand hangs `metres` lower in the chest's frame.
fn hands_lower(rig: &clash_core::rig::Rig, a: &mut clash_core::rig::Angles, left: bool, d: f64) {
    use clash_core::ik;
    if !(d > 0.0) {
        return;
    }
    let sk = &rig.side[if left { 0 } else { 1 }];
    let (Some(sh), Some(el), Some(wr)) = (sk.arm, sk.forearm, sk.hand) else { return };
    let (Some(pe), Some(pw)) = (rig.joint_part[el], rig.joint_part[wr]) else { return };
    let (js_, je) = (&rig.joints[sh], &rig.joints[el]);
    let rs = ik::rotation(js_, &a.v[sh]);
    let w = ik::apply(&ik::rotation(je, &a.v[el]), rig.parts[pw].pivot);
    let pv = rig.parts[pe].pivot;
    let p = ik::apply(&rs, [pv[0] + w[0], pv[1] + w[1], pv[2] + w[2]]);
    let down = match rig.torso {
        Some(t) => ik::tapply(&ik::rotation(&rig.joints[t], &a.v[t]), [0.0, -1.0, 0.0]),
        None => [0.0, -1.0, 0.0],
    };
    let r = js::hypot3(p[0], p[1], p[2]);
    let dd = ik::dot(p, down);
    let c = ik::cross(p, down);
    let cl = js::hypot3(c[0], c[1], c[2]);
    if !(r > 1e-6) || !(cl > 0.0) {
        return;
    }
    let axis = [c[0] / cl, c[1] / cl, c[2] / cl];
    let turn = vmath::asin(js::min(1.0, (dd + d) / r)) - vmath::asin(js::max(-1.0, js::min(1.0, dd / r)));
    if !(turn > 0.0) {
        return;
    }
    let (co, s1) = (vmath::cos(turn), vmath::sin(turn));
    let t = 1.0 - co;
    let [x, y, z] = axis;
    let m = [t * x * x + co, t * x * y + s1 * z, t * x * z - s1 * y, t * x * y - s1 * z, t * y * y + co, t * y * z + s1 * x, t * x * z + s1 * y, t * y * z - s1 * x, t * z * z + co];
    let mut v = [0.0; 3];
    ik::dofs(js_, &ik::mul(&m, &rs), &mut v[..js_.dofs.len()]);
    for (k, q) in js_.dofs.iter().enumerate() {
        a.v[sh][k] = js::min(q.hi, js::max(q.lo, v[k]));
    }
}

fn lag_arm(rig: &clash_core::rig::Rig, a: &mut clash_core::rig::Angles, left: bool, yaw: f64, pitch: f64) {
    use clash_core::ik;
    if yaw == 0.0 && pitch == 0.0 {
        return;
    }
    let Some(j) = rig.side[if left { 0 } else { 1 }].arm else { return };
    let jt = &rig.joints[j];
    let l = ik::mul(&ik::axis_turn(1, yaw), &ik::axis_turn(0, -pitch));
    let r = ik::mul(&l, &ik::rotation(jt, &a.v[j]));
    ik::dofs(jt, &r, &mut a.v[j]);
    rig.clamp(a);
}

// ---- bow.js: the bow held (Bow.showStep, phases, line, hands, pose) ----
const POSE_MS: f64 = 200.0;
const TREMBLE_M: f64 = 0.004;
const TREMBLE_RAMP_MS: f64 = 1000.0;
const TREMBLE_HZ: f64 = 7.0;
const KICK_FORWARD: f64 = 0.03;
const KICK_DOWN: f64 = 0.05;
const KICK_PEAK: f64 = 0.25;
const DROP_BACK: f64 = 0.06;
const DROP_DOWN: f64 = 0.05;
const DROP_OUT: f64 = 0.04;
const ARC_OUT: f64 = 0.12;
const STRING_CURL: f64 = 55.0;
const OPEN_CURL: f64 = 0.0;
const ARROW_CURL: f64 = 70.0;
const BOW_CURL: f64 = 80.0;
const ANCHOR: V3 = [0.06, -0.06, -0.06];
const BOW_REACH_SHARE: f64 = 0.97;
const TWIST: f64 = -30.0;
const CANT: f64 = 15.0;
const STAVE_OFF: f64 = 0.03;
/// bowBrace with no model of the bow (the bots' host draws none).
pub const BRACE: f64 = 0.07;

fn clamp01(x: f64) -> f64 {
    if x < 0.0 {
        0.0
    } else if x > 1.0 {
        1.0
    } else {
        x
    }
}
fn smooth(u: f64) -> f64 {
    let x = clamp01(u);
    x * x * (3.0 - 2.0 * x)
}
fn lerp3(a: V3, b: V3, u: f64) -> V3 {
    [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
}

/// Bow.knobs' few the pose reads (ms).
#[derive(Debug, Clone, Copy)]
pub struct BowKnobs {
    pub nock_ms: f64,
    pub letdown_ms: f64,
    pub recoil_ms: f64,
    pub tremble_ms: f64,
}
impl BowKnobs {
    pub fn of(t: &std::collections::HashMap<String, f64>) -> BowKnobs {
        let num = |k: &str, d: f64| t.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
        BowKnobs { nock_ms: num("shot.nock_ms", 600000.0) / 1000.0, letdown_ms: num("shot.letdown_ms", 400000.0) / 1000.0, recoil_ms: num("shot.recoil_ms", 250000.0) / 1000.0, tremble_ms: num("shot.tremble_ms", 2000000.0) / 1000.0 }
    }
}

/// How a body's draw looks (Bow's showNew).
#[derive(Debug, Clone, Copy, Default)]
pub struct BowShow {
    pub pull: f64,
    pub drawing: bool,
    pub full_at: Option<f64>,
    pub loose_at: Option<f64>,
    pub loose_pull: f64,
    pub t: Option<f64>,
    pub w: f64,
}

/// Bow.showStep(st, k, now, share, cap, on).
pub fn show_step(st: &mut BowShow, k: &BowKnobs, now: f64, share: Option<f64>, cap: f64, on: bool) {
    let dt = st.t.map_or(0.0, |t| js::max(0.0, now - t));
    st.t = Some(now);
    if let Some(share) = share {
        st.pull = clamp01(share);
        st.drawing = true;
        if st.pull > 0.0 && st.pull >= js::min(1.0, cap) - 1e-6 {
            if st.full_at.is_none() {
                st.full_at = Some(now);
            }
        } else {
            st.full_at = None;
        }
    } else {
        st.drawing = false;
        st.full_at = None;
        st.pull = if k.letdown_ms > 0.0 { js::max(0.0, st.pull - dt / k.letdown_ms) } else { 0.0 };
    }
    st.w = if on { js::min(1.0, st.w + dt / POSE_MS) } else { js::max(0.0, st.w - dt / POSE_MS) };
}

/// Bow.phases' answer.
#[derive(Debug, Clone, Copy)]
pub struct Phases {
    pub pull: f64,
    pub loose_pull: f64,
    pub recoil: Option<f64>,
    pub fetch: Option<f64>,
    pub drop_share: f64,
    pub tremble: f64,
}
pub fn phases(st: &BowShow, k: &BowKnobs, now: f64) -> Phases {
    let since = st.loose_at.map_or(f64::INFINITY, |t| now - t);
    Phases {
        pull: st.pull,
        loose_pull: st.loose_pull,
        recoil: if k.recoil_ms > 0.0 && since < k.recoil_ms { Some(since / k.recoil_ms) } else { None },
        fetch: if k.nock_ms > 0.0 && since < k.nock_ms { Some(since / k.nock_ms) } else { None },
        drop_share: if k.nock_ms > 0.0 { js::min(0.6, k.recoil_ms / k.nock_ms) } else { 0.6 },
        tremble: st.full_at.map_or(0.0, |f| clamp01((now - f - k.tremble_ms) / TREMBLE_RAMP_MS)),
    }
}

struct Line {
    d: V3,
    up: V3,
    grip: V3,
    stave: V3,
    brace: V3,
    length: f64,
}
fn bow_line(a: V3, d: V3, s: V3, reach: f64, brace: f64, cant: f64, side: V3) -> Line {
    let w = sub(a, s);
    let b = dot(d, w);
    let disc = b * b - (dot(w, w) - reach * reach);
    let t = js::max(brace, if disc >= 0.0 { -b + js::sqrt(disc) } else { -b });
    let grip = add(a, d, t);
    let mut up = unit([-d[0] * d[1], 1.0 - d[1] * d[1], -d[2] * d[1]], [0.0, 0.0, 1.0]);
    let right = unit(sub(side, d.map(|x| x * dot(side, d))), [1.0, 0.0, 0.0]);
    if cant != 0.0 {
        up = unit(add(up.map(|x| x * js::cos(cant)), right, -js::sin(cant)), [0.0, 0.0, -1.0]);
    }
    Line { d, up, grip, stave: add(grip, right, -STAVE_OFF), brace: add(grip, d, -brace), length: t }
}
fn nock_at(ln: &Line, pull: f64) -> V3 {
    add(ln.brace, ln.d, -js::max(0.0, ln.length - dot(sub(ln.grip, ln.brace), ln.d)) * clamp01(pull))
}
fn kick(u: f64) -> f64 {
    if u < KICK_PEAK {
        smooth(u / KICK_PEAK)
    } else {
        1.0 - smooth((u - KICK_PEAK) / (1.0 - KICK_PEAK))
    }
}
/// Bow.hands: (grip, palm, curl).
fn bow_hands(ln: &Line, ph: &Phases, quiver: V3, side: V3, time: f64) -> (V3, V3, f64) {
    let (d, up) = (ln.d, ln.up);
    let mut grip = ln.stave;
    let mut curl = STRING_CURL;
    let mut shake = [0.0; 3];
    if ph.tremble > 0.0 {
        let a = TREMBLE_M * ph.tremble;
        let w = 2.0 * std::f64::consts::PI * TREMBLE_HZ * time;
        shake = add(add([0.0; 3], up, a * js::sin(w)), side, a * 0.6 * js::sin(1.37 * w + 1.1));
    }
    grip = add(grip, shake, 1.0);
    if let Some(r) = ph.recoil {
        let e = kick(r);
        grip = add(add(grip, d, KICK_FORWARD * e), up, -KICK_DOWN * e);
    }
    let palm = match ph.fetch {
        None => add(nock_at(ln, ph.pull), shake, 0.5),
        Some(u) => {
            let from = nock_at(ln, ph.loose_pull);
            let dropped = add(add(add(from, d, -DROP_BACK), up, -DROP_DOWN), side, DROP_OUT);
            let ready = nock_at(ln, 0.0);
            let r = ph.drop_share;
            let mid = r + (1.0 - r) / 2.0;
            let arc = |a: V3, b: V3, s: f64| add(lerp3(a, b, s), side, ARC_OUT * js::sin(std::f64::consts::PI * s));
            if u < r {
                curl = OPEN_CURL;
                lerp3(from, dropped, smooth(u / r))
            } else if u < mid {
                curl = OPEN_CURL;
                arc(dropped, quiver, smooth((u - r) / (mid - r)))
            } else {
                curl = ARROW_CURL;
                arc(quiver, ready, smooth((u - mid) / (1.0 - mid)))
            }
        }
    };
    (grip, palm, curl)
}

/// Bow.pose(rig, angles, ph, d, time, brace, w): in place; false with no arms.
pub fn bow_pose(r: &Rig, arms: &ArmsOf, a: &mut Angles, ph: &Phases, d: V3, time: f64, brace: f64, w: f64) -> bool {
    let saved: Vec<usize> = arms.jt.iter().chain(arms.side[0].j.iter()).chain(arms.side[1].j.iter()).flatten().copied().collect();
    let was: Vec<(usize, [f64; 3])> = saved.iter().map(|&j| (j, a.v[j])).collect();
    let limit = |j: usize, i: usize, v: f64| {
        let q = &r.core.joints[j].dofs[i];
        js::min(q.hi, js::max(q.lo, v))
    };
    let twist = TWIST * js::max(ph.pull, ph.fetch.map_or(0.0, |f| ph.loose_pull * (1.0 - smooth(f))));
    if let Some(jt) = arms.jt[0] {
        let t0 = a.v[jt][0];
        a.v[jt][0] = limit(jt, 0, t0 + twist);
        let mut back = -(a.v[jt][0] - t0);
        for j in arms.jt[1..].iter().flatten() {
            let v0 = a.v[*j][0];
            a.v[*j][0] = limit(*j, 0, v0 + back);
            back -= a.v[*j][0] - v0;
        }
    }
    let mut m = Vec::new();
    r.core.matrices(&Root::default(), a, &mut m);
    let h = pos3(&m, arms.head);
    let yaw = (-d[0]).atan2(-d[2]);
    let (c, s) = (js::cos(yaw), js::sin(yaw));
    let anchor = add(h, [ANCHOR[0] * c + ANCHOR[2] * s, ANCHOR[1], -ANCHOR[0] * s + ANCHOR[2] * c], 1.0);
    let side = [c, 0.0, -s];
    let ln = bow_line(anchor, d, pos3(&m, arms.side[0].arm), BOW_REACH_SHARE * arms.side[0].l, brace, (CANT * std::f64::consts::PI) / 180.0, side);
    // quiverAt(m, torso, 0)
    let o = 16 * arms.torso;
    let turn = |v: V3| -> V3 { [0, 1, 2].map(|k| f64::from(m[o + k]) * v[0] + f64::from(m[o + 4 + k]) * v[1] + f64::from(m[o + 8 + k]) * v[2]) };
    let tail = add(turn([-0.07, 0.43, -0.2]), [f64::from(m[o + 12]), f64::from(m[o + 13]), f64::from(m[o + 14])], 1.0);
    let (grip, palm, curl) = bow_hands(&ln, ph, add(tail, [0.0, 0.05, 0.0], 1.0), side, time);
    let opts = Opts { along_w: 0.05, point: None, point_w: 0.0, steps: 12, wrist: false, pole: None, start: None };
    for (sd, t) in [(0, grip), (1, palm)] {
        let l = &arms.side[sd];
        if l.j[..3].iter().any(|j| j.is_none()) {
            continue;
        }
        arm_onto(r, arms, sd, a, &rot3(&m, l.parent), pos3(&m, l.arm), t, ln.up, &opts);
    }
    if let Some(j) = arms.side[0].j[3] {
        a.v[j][0] = BOW_CURL;
    }
    if let Some(j) = arms.side[1].j[3] {
        a.v[j][0] = curl;
    }
    if w < 1.0 {
        for (j, v) in was {
            for i in 0..r.core.joints[j].dofs.len() {
                a.v[j][i] = v[i] + (a.v[j][i] - v[i]) * js::max(0.0, w);
            }
        }
    }
    true
}


/// Its guard this frame (main.js's Guard.posed for the clone, Clone.finish's
/// `s.guard`): the aim (Ward's, else its look's), how far it has risen
/// (Guard.weight by raiseFor) and every guarding item ({ hand, row, grip }:
/// the carried one's grip for the guarding hand, Guard.raised for the
/// rest). None: not risen, or (with `swing_left`) a swing that lowers it.
#[allow(clippy::too_many_arguments)]
fn guard_posed_of(n: &super::npc::Npc, arms: Option<&super::weapons::Arms>, weps: &super::weapons::Weps, holds: &super::weapons::HoldMap, k: &super::knobs::Knobs, id: i64, now: f64, carried: Option<&(clash_core::val::Val, u8, bool)>, swing_left: Option<bool>, worn: bool) -> Option<((f64, f64), f64, Vec<clash_core::attack::Guarding>)> {
    let ar = arms?;
    let rise = {
        let base = super::guard::raise_ms(k.raise_ms, super::guard::grams(arms, holds, id), k.raise_g);
        super::wind::raise(base, super::wind::strength(&n.wind, now, &k.wind), &k.wind)
    };
    let mut g = n.guard.clone();
    let w = super::guard::weight(&mut g, now, rise);
    if !(w > 0.0) {
        return None;
    }
    if let Some(l) = swing_left {
        if super::guard::swing_lowers(arms, holds, id, Some(l), worn) {
            return None;
        }
    }
    let aim = if n.ward_aim.truthy() {
        (n.ward_aim.get("level").num(), n.ward_aim.get("side").num())
    } else {
        super::guard::aim(false, n.pose.look_pitch, n.pose.look_yaw, None, 0.0)
    };
    let hands = super::guard::hands(arms, holds, id);
    let mut list = Vec::new();
    for (k_, &left) in hands.iter().enumerate() {
        let c = match carried {
            Some((row, grip, cl)) if k_ == 0 && *cl == left || (k_ == 0 && holds.get(&(id, 0)).zip(holds.get(&(id, 1))).is_some_and(|(a, b)| a.item == b.item)) => Some((row.clone(), f64::from(*grip))),
            _ => super::weapons::swing_for(ar, weps, holds, id, "light", Some(left), None).filter(|s| !s.bare).map(|s| (s.row, 1.0)),
        };
        if let Some((row, grip)) = c {
            list.push(clash_core::attack::Guarding { left, row: clash_core::attack::Row::from_val(&row), grip: Some(grip) });
        }
    }
    Some((aim, w, list))
}
