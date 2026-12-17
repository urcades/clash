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

const ARMS: [[&str; 4]; 2] = [["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"], ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"]];
const PALM: [V3; 2] = [[0.02, -0.045, -0.01], [-0.02, -0.045, -0.01]];
const DOWN_HAND: V3 = [0.0, -1.0, 0.0];
const ELBOW_W: f64 = 0.15;
const DIFF: f64 = 0.5;
const START: [[f64; 6]; 2] = [[80.0, 10.0, 0.0, 5.0, 0.0, 0.0], [80.0, 60.0, 0.0, 120.0, 0.0, 0.0]];
// gun.js
const GUN_REACH_SHARE: f64 = 0.92;
const RAKE: f64 = 18.0;
const STOCK_RAKE: f64 = 40.0;
const ONE_OUT: f64 = 0.07;
const PAIR_OUT: f64 = 0.05;
const ONE_BELOW: f64 = 0.1;
const POCKET: V3 = [0.05, 0.03, 0.07];
const SUPPORT_M: f64 = 0.24;
const SUPPORT_BELOW: f64 = 0.035;
const AIM_SIGHT: f64 = 0.08;
const AIM_UP: f64 = 0.08;
const AIM_IN: f64 = 0.02;
const LONG_TWIST: f64 = -35.0;
const PAIR_TWIST: f64 = -10.0;
const GUN_CURL: f64 = 85.0;
const GUN_EASE_MS: f64 = 140.0;
const HOLD_ALONG_W: f64 = 0.12;
const HOLD_POINT_W: f64 = 0.08;
const HOLD_STEPS: usize = 24;
const HOLD_STARTS: [[f64; 6]; 3] = [[90.0, -20.0, 0.0, 30.0, 0.0, 0.0], [70.0, 0.0, 40.0, 60.0, 0.0, 0.0], [100.0, -30.0, -30.0, 20.0, 0.0, 0.0]];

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
    starts: &'static [[f64; 6]],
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
    let pole = unit(POLE[s], [0.0, 0.0, -1.0]);
    let l1 = js::hypot3(l.c1[0], l.c1[1], l.c1[2]);
    let palm = PALM[s];
    let grip = grip_dir();
    let fk = |q: &[f64; 6]| {
        let r1 = ik::mul(rp, &ik::rotation(jn[0], &q[0..3]));
        let e = add(sh, ik::apply(&r1, l.c1), 1.0);
        let rf = ik::mul(&r1, &ik::rotation(jn[1], &q[3..4]));
        let wr = add(e, ik::apply(&rf, l.c2), 1.0);
        let rh = ik::mul(&rf, &ik::rotation(jn[2], &q[4..6]));
        (e, add(wr, ik::apply(&rh, palm), 1.0), ik::apply(&rh, grip), o.point.map(|_| ik::apply(&rh, DOWN_HAND)))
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
    let own = [a.v[j0][0], a.v[j0][1], a.v[j0][2], a.v[j1][0], a.v[j2][0], a.v[j2][1]];
    let (qa, ca) = solve(own);
    let (qb, cb) = solve(START[s]);
    let mut best = if ca <= cb { (qa, ca) } else { (qb, cb) };
    for q0 in o.starts {
        let c = solve(*q0);
        if c.1 < best.1 {
            best = c;
        }
    }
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

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    One,
    Pair,
    Long,
}

/// Gun.kindOf(row, hands)
pub fn kind_of(row: &clash_core::val::Val, hands: u8) -> Kind {
    if row.get("hands").num() >= 2.0 {
        Kind::Long
    } else if hands >= 2 {
        Kind::Pair
    } else {
        Kind::One
    }
}

/// Gun.pose(rig, angles, d, side, kick, w, kind, weapon, m, aim): the gun
/// pose on `a`, in place, `w` of the way from the pose it had.
#[allow(clippy::too_many_arguments)]
pub fn gun_pose(r: &Rig, arms: &ArmsOf, a: &mut Angles, d: V3, side: usize, kick: f64, w: f64, kind: Kind, weapon: &str, m: f64, aim: f64) -> bool {
    let other = 1 - side;
    let ids = arms.side[side].j;
    let oids: [Option<usize>; 4] = if kind == Kind::One { [None; 4] } else { arms.side[other].j };
    if ids[..3].iter().any(|j| j.is_none()) {
        return false;
    }
    let mut was: Vec<(usize, [f64; 3])> = ids.iter().chain(oids.iter()).flatten().map(|&j| (j, a.v[j])).collect();
    let twist = match kind {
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
    let e = add(pos3(&mm, arms.head), [0.0, -0.07, 0.0], 1.0);
    let l = &arms.side[side];
    let s = pos3(&mm, l.arm);
    let t0 = 16 * arms.torso;
    let tx = [f64::from(mm[t0]), f64::from(mm[t0 + 1]), f64::from(mm[t0 + 2])];
    let tz = [f64::from(mm[t0 + 8]), f64::from(mm[t0 + 9]), f64::from(mm[t0 + 10])];
    let inward = if side == 0 { tx.map(|c| -c) } else { tx };
    let butt = add(add(add(s, inward, POCKET[0] + AIM_IN * aim), tz, POCKET[2]), [0.0, AIM_UP * aim - POCKET[1], 0.0], 1.0);
    // lay(d, E, side, kind, reach, S, butt, buttCells, m, aim)
    let reach = GUN_REACH_SHARE * l.l;
    let up = unit([-d[0] * d[1], 1.0 - d[1] * d[1], -d[2] * d[1]], [0.0, 0.0, 1.0]);
    let r0 = unit(cross(d, up), [1.0, 0.0, 0.0]);
    let out = if side == 0 { r0.map(|c| -c) } else { r0 };
    let (barrel, gup, right, palm) = if kind == Kind::Long {
        let far = add(e, d, 20.0);
        let barrel = unit(sub(far, butt), [0.0, 1.0, 0.0]);
        let u = unit(sub(up, barrel.map(|c| c * dot(up, barrel))), [0.0, 1.0, 0.0]);
        let g = butt_of(weapon);
        let rifle = grips_of("rifle");
        let (k, x) = ((g[1] - rifle[1]) * m, (g[0] - rifle[0]) * m);
        (barrel, u, out, add(add(butt, barrel, -k), u, x))
    } else {
        let from = add(add(e, out, (if kind == Kind::Pair { PAIR_OUT } else { ONE_OUT }) * (1.0 - aim)), up, -ONE_BELOW + AIM_SIGHT * aim);
        let w0 = sub(from, s);
        let b = dot(d, w0);
        let disc = b * b - (dot(w0, w0) - reach * reach);
        let t = js::max(0.2, if disc >= 0.0 { -b + disc.sqrt() } else { -b });
        (d, up, out, add(from, d, t))
    };
    let t = add(add(palm, gup, 0.05 * kick), barrel, -0.06 * kick);
    let tilt = |deg: f64| {
        let rad = (deg * std::f64::consts::PI) / 180.0;
        unit(add(gup.map(|c| c * js::cos(rad)), barrel, js::sin(rad)), [0.0, 1.0, 0.0])
    };
    let channel = tilt(if kind == Kind::Long { STOCK_RAKE } else { RAKE });
    let length = unit(add(barrel, channel, -1.1), [0.0, 1.0, 0.0]);
    let hold = |point: V3| Opts { along_w: HOLD_ALONG_W, point: Some(point), point_w: HOLD_POINT_W, steps: HOLD_STEPS, starts: &HOLD_STARTS };
    let rp = |sd: usize| rot3(&mm, arms.side[sd].parent);
    arm_onto(r, arms, side, a, &rp(side), s, t, channel, &hold(length));
    if kind != Kind::One && oids[..3].iter().all(|j| j.is_some()) {
        let so = pos3(&mm, arms.side[other].arm);
        if kind == Kind::Long {
            let p = add(add(t, barrel, SUPPORT_M), gup, -SUPPORT_BELOW);
            let across = unit(add(right.map(|c| -c), gup, -0.6), [0.0, 1.0, 0.0]);
            arm_onto(r, arms, other, a, &rp(other), so, p, barrel, &hold(across));
        } else {
            let p = add(add(t, right, -0.035), channel, -0.04);
            arm_onto(r, arms, other, a, &rp(other), so, p, channel, &hold(length));
        }
    }
    let sides: &[usize] = if kind == Kind::One { &[side][..] } else { &[side, other][..] };
    for &sd in sides {
        if let Some(f) = arms.side[sd].j[3] {
            a.v[f][0] = GUN_CURL;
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
    pub fn npc_arms(&mut self, i: usize, now: f64) {
        let (Some(r), Some(arms)) = (self.rig.as_ref(), self.arms_of.as_ref()) else { return };
        let id = self.npcs[i].id;
        let standing = self.npcs[i].pose.posture.as_ref().is_none_or(|p| p.to == 0);
        let lies = self.npcs[i].pose.posture.as_ref().is_some_and(|p| p.to >= super::clone::DRAGGING);
        // Clone.finish: arm(...) when it carries
        let held = super::weapons::held(&self.holds, id);
        if let (Some(h), false) = (held.as_ref(), lies) {
            let row = self.arms.as_ref().and_then(|ar| {
                let s = super::weapons::swing_for(ar, &self.weps, &self.holds, id, "light", None, None);
                match s {
                    Some(s) if !s.bare => Some(s.row),
                    _ => ar.row(&h.weapon).cloned(),
                }
            });
            let t = self.npcs[i].pose.t;
            let mut angles = self.npcs[i].angles.take();
            if let (Some(row), Some(m), Some(a)) = (row, self.motion.as_mut(), angles.as_mut()) {
                let row = clash_core::attack::Row::from_val(&row);
                let grip = f64::from(h.hands);
                m.attack().apply(&r.core, a, None, t, Some(&row), h.left, Some(grip), false);
                // (two hands: the left on the handle or the shaft, eased on and off)
                let n = &mut self.npcs[i];
                if h.hands >= 2 && n.pose.hands[0] {
                    r.core.clamp(a);
                    if self.left_hold.is_none() {
                        self.left_hold = Some(clash_core::hold::Left::new(&r.core));
                    }
                    if let Some(Some(l)) = self.left_hold.as_mut() {
                        if clash_core::attack::style(Some(&row), Some(grip)) == clash_core::attack::Style::Blade2 {
                            let hand = r.core.side[1].hand.and_then(|j| r.core.joint_part[j]).unwrap_or(0);
                            clash_core::hold::off_hand(&r.core, hand, l, a, &row, n.off_hold.get_or_insert_with(Default::default), now);
                        } else {
                            clash_core::hold::two_hands(&r.core, l, a, &row, &mut n.left_hold, now);
                        }
                    }
                } else {
                    n.off_hold = None;
                }
            }
            self.npcs[i].angles = angles;
        } else {
            self.npcs[i].off_hold = None;
        }
        if let Some(a) = self.npcs[i].angles.as_mut() {
            r.core.clamp(a);
        }
        // gunPose(body, angles, look, yaw, can, now)
        let gun = super::gun::held(&self.holds, self.arms.as_ref(), id);
        let n = &mut self.npcs[i];
        let st = &mut n.gun_show;
        let dt = js::max(0.0, js::min(100.0, now - st.t.unwrap_or(now)));
        st.t = Some(now);
        let can = !lies && standing;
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
        let kind = kind_of(&g.row, hands);
        let (ly, lp, yaw) = (n.pose.look_yaw, n.pose.look_pitch, n.pose.yaw);
        let (sy, cy) = (js::sin(yaw + ly), js::cos(yaw + ly));
        let look = [-sy * js::cos(lp), js::sin(lp), -cy * js::cos(lp)];
        // Bow.toBody(look, yaw)
        let (c, s) = (js::cos(-yaw), js::sin(-yaw));
        let d = [look[0] * c + look[2] * s, look[1], -look[0] * s + look[2] * c];
        let m = self.voxel_mm.unwrap_or(25.0) / 1000.0;
        let side = if g.hand == 1 { 1 } else { 0 };
        if let Some(a) = n.angles.as_mut() {
            gun_pose(r, arms, a, d, side, kick, w, kind, &g.weapon, m, 0.0);
        }
    }
}
