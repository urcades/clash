//! motion.js's postures (kneeling, sitting, dragging, lying), posed over
//! the core's standing pose: Motion.posture, settle, lay, hull, postured,
//! floor. Line for line with the JavaScript.

use super::npc::{Pose, Posture};
use super::rig::Rig;
use clash_core::ik::{self, M3, V3};
use clash_core::js;
use clash_core::rig::{Angles, Root};

const RAD: f64 = 180.0 / std::f64::consts::PI;
const BEND: usize = 1;
const SIDE: usize = 2;
const YAW: usize = 0;
const PITCH: usize = 1;
const FLEX: usize = 0;
const ABD: usize = 1;
const ANKLE_PITCH: usize = 0;
const KNEE_PAD: f64 = 0.05;
const DOWN_FOOT: f64 = -35.0;
const STUMBLE_S: f64 = 1.0;
const STUMBLE_ROLL: f64 = 12.0;
const STRIDES: [f64; 4] = [0.0, 0.18, 0.12, 0.25];
const SWING_KNEE: f64 = 0.04;
const SWING_FOOT: f64 = 0.06;
const SWING_HAND: f64 = 0.06;
const SHIN_RISE: f64 = 15.0;
const GO_RATE: f64 = 3.0;
const SETTLE_LIFT_S: f64 = 0.07;
const HAND_TOL: f64 = 0.0005;
const SIDES: [&str; 2] = ["left", "right"];
// (prone and rising) the poses of the way between postures (pathOf)
const PUSH: i64 = 5;
const QUAD: i64 = 6;
const SITBACK: i64 = 7;
const KNEELS: i64 = 8;
const HAND_PLANT: [f64; 2] = [0.2, 0.42];
const HAND_BEHIND: [f64; 2] = [0.26, -0.12];
const KEY_EASE: f64 = 0.6;
const PLANTED: (f64, f64, f64) = (0.0, 0.0, 0.0);
// (prone and rising, slice 2) the floor's slope under a body down; the
// heel scooting on the back; a crawling leg drawn up all the way
const SLOPE_MOST: f64 = 0.45;
const SLOPE_RATE: f64 = 1.5;
const SCOOT_FAR: f64 = 0.85;
const SCOOT_NEAR: f64 = 0.5;
const CRAWL_ABD: f64 = 38.0;
const CRAWL_FLEX: f64 = 8.0;
const CRAWL_TWIST: f64 = 30.0;
const CRAWL_KNEE: f64 = 20.0;
const ID3: M3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

fn clamp01(x: f64) -> f64 {
    if x < 0.0 {
        0.0
    } else if x > 1.0 {
        1.0
    } else {
        x
    }
}
fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let t = clamp01((x - a) / (b - a));
    t * t * (3.0 - 2.0 * t)
}
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
fn toward(x: f64, to: f64, most: f64) -> f64 {
    x + js::max(-most, js::min(most, to - x))
}
fn sub(p: V3, q: V3) -> V3 {
    [p[0] - q[0], p[1] - q[1], p[2] - q[2]]
}
fn hyp(v: V3) -> f64 {
    js::hypot3(v[0], v[1], v[2])
}
fn rot3(gm: &[f32], b: usize) -> M3 {
    let o = 16 * b;
    [0, 1, 2, 4, 5, 6, 8, 9, 10].map(|i| f64::from(gm[o + i]))
}
fn pos3(gm: &[f32], b: usize) -> V3 {
    [f64::from(gm[16 * b + 12]), f64::from(gm[16 * b + 13]), f64::from(gm[16 * b + 14])]
}

/// What a body rests on: a few points per bone (Motion.hull).
#[derive(Debug, Clone, PartialEq)]
pub struct Hull {
    pub bone: Vec<u16>,
    pub local: Vec<f32>,
}

fn hull_dirs() -> Vec<[i32; 3]> {
    fn gcd(p: i32, q: i32) -> i32 {
        if q != 0 { gcd(q, p % q) } else { p.abs() }
    }
    let mut out = Vec::new();
    for x in -2..=2 {
        for y in -2..=2 {
            for z in -2..=2 {
                if (x != 0 || y != 0 || z != 0) && gcd(gcd(x, y), z) == 1 {
                    out.push([x, y, z]);
                }
            }
        }
    }
    out
}

/// Motion.hull(rig, body, half): from a body's voxels (bone, local) as
/// Cut.rigid gives them; None with none.
pub fn hull(nb: usize, count: usize, bone: &[u16], local: &[f32], half: f64) -> Option<Hull> {
    hull_with::<true>(nb, count, bone, local, half)
}

fn hull_with<const SKIP_INTERIOR: bool>(nb: usize, count: usize, bone: &[u16], local: &[f32], half: f64) -> Option<Hull> {
    let dirs = hull_dirs();
    let mut best: Vec<Vec<(f64, i64)>> = (0..nb).map(|_| vec![(f64::NEG_INFINITY, -1); dirs.len()]).collect();
    for i in 0..count {
        let b = bone[i] as usize;
        let (x, y, z) = (f64::from(local[3 * i]), f64::from(local[3 * i + 1]), f64::from(local[3 * i + 2]));
        if b >= nb {
            continue;
        }
        // Voxels arrive in (part, x, y, z) order. An interior point on
        // a straight run cannot supply a support vertex. Every direction
        // either prefers one of its neighbours or ties the earlier one.
        // Keep both ends, including at bone boundaries and after arbitrary
        // removals/reinsertion. The spacing guard keeps a possible rounded
        // tie when given coordinates far outside the 8-bit body grid.
        if SKIP_INTERIOR && i > 0 && i + 1 < count && bone[i - 1] == bone[i] && bone[i + 1] == bone[i] {
            let j = 3 * i;
            if local[j - 3..j - 1] == local[j..j + 2] && local[j + 3..j + 5] == local[j..j + 2] {
                let a = f64::from(local[j - 1]);
                let c = f64::from(local[j + 5]);
                let gap = 16.0 * f64::EPSILON * (x.abs() + y.abs() + z.abs() + a.abs() + c.abs());
                if (z - a > gap && c - z > gap) || (a - z > gap && z - c > gap) {
                    continue;
                }
            }
        }
        for (k, u) in dirs.iter().enumerate() {
            let d = f64::from(u[0]) * x + f64::from(u[1]) * y + f64::from(u[2]) * z;
            if d > best[b][k].0 {
                best[b][k] = (d, i as i64);
            }
        }
    }
    let (mut ob, mut ol) = (Vec::new(), Vec::new());
    for (b, row) in best.iter().enumerate() {
        let mut seen = std::collections::HashSet::new();
        for (k, r) in row.iter().enumerate() {
            let u = dirs[k];
            let corner = r.1 * 27 + i64::from((u[0].signum() + 1) * 9 + (u[1].signum() + 1) * 3 + (u[2].signum() + 1));
            if r.1 < 0 || !seen.insert(corner) {
                continue;
            }
            ob.push(b as u16);
            for c in 0..3 {
                ol.push((f64::from(local[3 * r.1 as usize + c]) + f64::from(u[c].signum()) * half) as f32);
            }
        }
    }
    if ob.is_empty() {
        return None;
    }
    Some(Hull { bone: ob, local: ol })
}

/// Without the body's voxels: the joints' places (jointHull).
fn joint_hull(rig: &Rig) -> Hull {
    let (mut bone, mut local) = (Vec::new(), Vec::new());
    for (i, b) in rig.bones.iter().enumerate() {
        bone.push(i as u16);
        local.extend([0.0f32; 3]);
        if let Some(k) = b.knee {
            bone.push(i as u16);
            local.extend([k[0] as f32, (k[1] - KNEE_PAD) as f32, k[2] as f32]);
        } else if let Some(p) = b.parent {
            bone.push(p as u16);
            local.extend(rig.parts[i].pivot.map(|v| v as f32));
        }
    }
    Hull { bone, local }
}

#[derive(Debug, Clone)]
struct Geo {
    knee: V3,
    shin: V3,
    l1: f64,
    ankle: V3,
    out: f64,
}

/// A side's joints (N[side]) and bones.
#[derive(Debug, Clone, Default)]
struct Keys {
    leg: Option<usize>,
    knee: Option<usize>,
    foot: Option<usize>,
    arm: Option<usize>,
    forearm: Option<usize>,
    hand: Option<usize>,
    fingers: Option<usize>,
}
#[derive(Debug, Clone)]
struct SideP {
    leg_b: Option<usize>,
    arm_b: Option<usize>,
    hand_b: Option<usize>,
    fingers_b: Option<usize>,
    c1: Option<V3>,
    c2: Option<V3>,
    arm_parent: Option<usize>,
    fpiv: V3,
}

/// What the postures keep for a rig (postureCache, and cache's geo).
#[derive(Debug, Clone)]
pub struct Cache {
    n: [Keys; 2],
    side: [SideP; 2],
    leg_set: [Vec<usize>; 2],
    trunk: Vec<usize>,
    back: Vec<usize>,
    hips: usize,
    joints: Hull,
    geo: [Option<Geo>; 2],
    torso: Option<usize>,
    neck: Option<usize>,
    head: Option<usize>,
}

impl Cache {
    pub fn new(rig: &Rig) -> Option<Cache> {
        let bi = |id: &str| rig.bones.iter().position(|b| b.id == id);
        let pi = |id: &str| rig.parts.iter().position(|p| p.id == id);
        let j = |id: &str| rig.joint_index(id);
        let n = SIDES.map(|s| Keys {
            leg: j(&format!("{s}-leg")),
            knee: j(&format!("{s}-knee")),
            foot: j(&format!("{s}-foot")),
            arm: j(&format!("upper-{s}-arm")),
            forearm: j(&format!("lower-{s}-arm")),
            hand: j(&format!("{s}-hand")),
            fingers: j(&format!("{s}-fingers")),
        });
        let side = SIDES.map(|s| {
            let ua = pi(&format!("upper-{s}-arm"));
            let la = pi(&format!("lower-{s}-arm"));
            let hd = pi(&format!("{s}-hand"));
            SideP {
                leg_b: bi(&format!("{s}-leg")),
                arm_b: bi(&format!("upper-{s}-arm")),
                hand_b: bi(&format!("{s}-hand")),
                fingers_b: bi(&format!("{s}-fingers")),
                c1: la.map(|i| rig.parts[i].pivot),
                c2: hd.map(|i| rig.parts[i].pivot),
                arm_parent: ua.and_then(|i| rig.parts[i].parent),
                fpiv: pi(&format!("{s}-fingers")).map_or([0.0; 3], |i| rig.parts[i].pivot),
            }
        });
        let leg_bones = |s: &str| [bi(&format!("{s}-leg")), bi(&format!("{s}-shin")), bi(&format!("{s}-foot"))];
        let arm_bones = |s: &str| [bi(&format!("upper-{s}-arm")), bi(&format!("lower-{s}-arm")), bi(&format!("{s}-hand")), bi(&format!("{s}-fingers"))];
        let arms: Vec<usize> = arm_bones("left").into_iter().chain(arm_bones("right")).flatten().collect();
        // (a missing bone is -1 in the page: a Set holding -1, never a bone)
        let trunk: Vec<usize> = (0..rig.bones.len()).filter(|b| !arms.contains(b)).collect();
        let leg_set: [Vec<usize>; 2] = SIDES.map(|s| leg_bones(s).into_iter().flatten().collect());
        let back = trunk.iter().copied().filter(|b| !leg_set[0].contains(b) && !leg_set[1].contains(b)).collect();
        let sum = |mut p: Option<usize>| {
            let mut o = [0.0; 3];
            while let Some(i) = p {
                for k in 0..3 {
                    o[k] += rig.parts[i].pivot[k];
                }
                p = rig.parts[i].parent;
            }
            o
        };
        let geo = SIDES.map(|s| {
            let shin = rig.bones.iter().find(|b| b.id == format!("{s}-shin"))?;
            let foot = pi(&format!("{s}-foot"))?;
            pi(&format!("{s}-leg"))?;
            let knee = shin.knee?;
            let ankle = sum(Some(foot));
            let fp = rig.parts[foot].pivot;
            let shin_v = [fp[0] - knee[0], fp[1] - knee[1], fp[2] - knee[2]];
            Some(Geo { knee, shin: shin_v, l1: hyp(knee), ankle, out: if s == "left" { 1.0 } else { -1.0 } })
        });
        Some(Cache { n, side, leg_set, trunk, back, hips: pi("hips")?, joints: joint_hull(rig), geo, torso: j("torso"), neck: j("neck"), head: j("head") })
    }
}

fn put(a: &mut Angles, key: Option<usize>, k: usize, v: f64) {
    if let Some(j) = key {
        a.v[j][k] = v;
    }
}
fn at2(a: &Angles, key: Option<usize>, k: usize) -> f64 {
    key.map_or(0.0, |j| a.v[j][k])
}

/// copyPose(rig, a, out)
fn copy_pose(a: &Angles, out: Option<Angles>) -> Angles {
    let mut o = out.unwrap_or_else(|| Angles { v: vec![[0.0; 3]; a.v.len()], ..Angles::default() });
    o.v.clone_from(&a.v);
    o.lift = js::or0(a.lift);
    o.pitch = js::or0(a.pitch);
    o.roll = js::or0(a.roll);
    o
}

/// groundBones: the root at the origin, unturned, tilted, at a's lift.
fn ground_bones(rig: &Rig, a: &Angles, pitch: f64, roll: f64, gm: &mut Vec<f32>) {
    rig.core.matrices(&Root { pos: [0.0; 3], yaw: -std::f64::consts::PI, pitch, roll }, a, gm);
}
/// lowest(h, gm, only, at)
fn lowest(h: &Hull, gm: &[f32], only: Option<&[usize]>) -> f64 {
    let mut lo = f64::INFINITY;
    for i in 0..h.bone.len() {
        let b = h.bone[i] as usize;
        if only.is_some_and(|o| !o.contains(&b)) {
            continue;
        }
        let o = 16 * b;
        let (x, y, z) = (f64::from(h.local[3 * i]), f64::from(h.local[3 * i + 1]), f64::from(h.local[3 * i + 2]));
        let wy = f64::from(gm[o + 1]) * x + f64::from(gm[o + 5]) * y + f64::from(gm[o + 9]) * z + f64::from(gm[o + 13]);
        if wy < lo {
            lo = wy;
        }
    }
    lo
}

/// limb: two bones by IK in ground bones gm; the end's frame.
#[allow(clippy::too_many_arguments)]
fn limb(rig: &Rig, gm: &[f32], parent: usize, k1: usize, k2: usize, c1: V3, c2: V3, p1: V3, t: V3, pole_g: V3, pole_rest: V3, a: &mut Angles) -> M3 {
    let j1 = &rig.core.joints[k1];
    let j2 = &rig.core.joints[k2];
    let rp = rot3(gm, parent);
    let tl = ik::tapply(&rp, sub(t, p1));
    let pole = ik::tapply(&rp, pole_g);
    let (mid, _) = ik::two_bone([0.0; 3], tl, hyp(c1), hyp(c2), pole);
    let u = ik::norm(tl);
    let pd = ik::dot(pole, u);
    let hinge = ik::cross(ik::norm([pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd]), u);
    let r = ik::norm([c1[0] + c2[0], c1[1] + c2[1], c1[2] + c2[2]]);
    let rd = ik::dot(pole_rest, r);
    let rest_side = ik::cross(ik::norm([pole_rest[0] - r[0] * rd, pole_rest[1] - r[1] * rd, pole_rest[2] - r[2] * rd]), r);
    ik::aim(j1, c1, mid, &mut a.v[k1], Some(rest_side), Some(hinge));
    for (i, d) in j1.dofs.iter().enumerate() {
        a.v[k1][i] = js::min(d.hi, js::max(d.lo, a.v[k1][i]));
    }
    let r1 = ik::rotation(j1, &a.v[k1]);
    let m = ik::apply(&r1, c1);
    ik::aim(j2, c2, ik::tapply(&r1, sub(tl, m)), &mut a.v[k2], None, None);
    ik::mul(&ik::mul(&rp, &r1), &ik::rotation(j2, &a.v[k2]))
}
/// aimThigh: the thigh of `side` along dG, its knee hinge across.
fn aim_thigh(rig: &Rig, c: &Cache, gm: &[f32], side: usize, d_g: V3, a: &mut Angles) {
    let (Some(leg), Some(g)) = (c.n[side].leg, c.geo[side].as_ref()) else { return };
    let rp = rot3(gm, c.hips);
    ik::aim(&rig.core.joints[leg], g.knee, ik::tapply(&rp, d_g), &mut a.v[leg], Some([1.0, 0.0, 0.0]), Some(ik::tapply(&rp, [1.0, 0.0, 0.0])));
}
/// stepOf(i, n, D, stride): (o, up)
fn step_of(i: f64, n: f64, d: f64, stride: f64) -> (f64, f64) {
    let swing = js::min(0.4, 0.8 / n);
    let b = 1.0 - swing;
    let s = b * stride;
    let x = d / stride + i / n;
    let p = x - x.floor();
    if p < b {
        (s / 2.0 - (s * p) / b, 0.0)
    } else {
        let q = (p - b) / swing;
        let h = q * q * (3.0 - 2.0 * q);
        (-s / 2.0 + s * h, js::sin(std::f64::consts::PI * q))
    }
}

/// posturePose's memo of a slot.
#[derive(Debug, Clone)]
pub struct Memo {
    key: [f64; 11],
    hull: Option<std::sync::Arc<Hull>>,
    pose: Angles,
}
/// handTo's memo of a side.
#[derive(Debug, Clone, Copy)]
pub struct HandMemo {
    y: f64,
    cx: f64,
    cz: f64,
}

fn same_hull(a: &Option<std::sync::Arc<Hull>>, b: &Option<std::sync::Arc<Hull>>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(x), Some(y)) => std::sync::Arc::ptr_eq(x, y),
        _ => false,
    }
}

/// posturePose(rig, L, s, which, fall, a, slot): slot 0 "to", 1 "from".
fn posture_pose(rig: &Rig, c: &Cache, s: &mut Pose, which: i64, fall: i64, a: &mut Angles, slot: usize) {
    let tr = s.travel;
    let rec = s.posture.as_ref();
    let key = [which as f64, (fall & 3) as f64, s.lame as f64, f64::from(u8::from(s.hands[0])), f64::from(u8::from(s.hands[1])), js::or0(s.stride), rec.map_or(0.0, |r| r.go), tr[0], tr[1], f64::from(u8::from(s.stand[0])), f64::from(u8::from(s.stand[1]))];
    if let Some(m) = rec.and_then(|r| r.memo[slot].as_ref()) {
        if same_hull(&m.hull, &s.hull) && m.key == key {
            *a = copy_pose(&m.pose, Some(std::mem::take(a)));
            return;
        }
    }
    build_pose(rig, c, s, which, fall, a);
    let hull = s.hull.clone();
    if let Some(r) = s.posture.as_mut() {
        let old = r.memo[slot].take().map(|m| m.pose);
        r.memo[slot] = Some(Memo { key, hull, pose: copy_pose(a, old) });
    }
}

fn build_pose(rig: &Rig, c: &Cache, s: &mut Pose, which: i64, fall: i64, a: &mut Angles) {
    let hull = s.hull.clone();
    let h: &Hull = hull.as_deref().unwrap_or(&c.joints);
    for v in a.v.iter_mut() {
        *v = [0.0; 3];
    }
    a.lift = 0.0;
    let m = if s.lame == 1 { 1 } else { 0 };
    let (mm, gg) = (m, 1 - m);
    let sm = if m == 0 { 1.0 } else { -1.0 };
    let hands = s.hands;
    let go = s.posture.as_ref().map_or(0.0, |r| r.go);
    let d = js::or0(s.stride);
    let tr = s.travel;
    let tr_len = {
        let l = js::hypot(tr[0], tr[1]);
        if l != 0.0 { l } else { 1.0 }
    };
    let (tx, tz) = (tr[0] / tr_len, tr[1] / tr_len);
    let (mut pitch, mut roll) = (0.0, 0.0);
    let at = |i: f64, n: f64| {
        let (o, up) = step_of(i, n, d, STRIDES.get(which as usize).copied().filter(|v| *v != 0.0).unwrap_or(0.2));
        (tx * o, tz * o, up * go)
    };
    let n = &c.n;
    let hang_arm = |a: &mut Angles, side: usize, flex: f64| {
        put(a, n[side].arm, FLEX, flex);
        put(a, n[side].arm, ABD, 8.0);
        put(a, n[side].forearm, 0, 15.0);
        put(a, n[side].fingers, 0, 20.0);
    };
    let mut gm = Vec::new();
    if which == 4 {
        let f = fall & 3;
        put(a, c.torso, BEND, 12.0);
        put(a, c.neck, PITCH, -10.0);
        for side in 0..2 {
            put(a, n[side].leg, FLEX, 10.0);
            put(a, n[side].knee, 0, 15.0);
            put(a, n[side].foot, ANKLE_PITCH, -25.0);
            put(a, n[side].arm, ABD, 15.0);
            put(a, n[side].forearm, 0, 20.0);
            put(a, n[side].fingers, 0, 25.0);
        }
        if f == 0 {
            // (prone and rising) face down flat: the chest, hips and thighs on
            // the floor, the head turned onto a cheek
            pitch = 87.0;
            put(a, c.head, YAW, 40.0);
            put(a, c.torso, BEND, 0.0);
            put(a, c.neck, PITCH, -15.0);
            put(a, c.head, PITCH, -10.0);
            for side in 0..2 {
                put(a, n[side].leg, FLEX, 0.0);
                put(a, n[side].knee, 0, 4.0);
                put(a, n[side].foot, ANKLE_PITCH, DOWN_FOOT);
                put(a, n[side].arm, ABD, 20.0);
                put(a, n[side].forearm, 0, 10.0);
                put(a, n[side].fingers, 0, 5.0);
            }
        } else if f == 1 {
            pitch = -86.0;
            put(a, c.torso, BEND, -5.0);
            put(a, c.head, YAW, -35.0);
        } else {
            let k = if f == 3 { 1.0 } else { -1.0 };
            roll = 72.0 * k;
            pitch = 50.0;
            put(a, c.torso, BEND, 20.0);
            for side in 0..2 {
                put(a, n[side].leg, FLEX, 0.0);
                put(a, n[side].knee, 0, 27.0);
            }
            let (under, over) = if f == 3 { (1, 0) } else { (0, 1) };
            put(a, n[under].arm, FLEX, 165.0);
            put(a, n[under].arm, ABD, -15.0);
            put(a, n[under].forearm, 0, 22.0);
            put(a, n[over].arm, FLEX, 32.0);
            put(a, n[over].arm, ABD, 0.0);
            put(a, n[over].forearm, 0, 105.0);
            put(a, c.torso, SIDE, 8.0 * k);
        }
        pitch /= RAD;
        roll /= RAD;
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, None);
        a.pitch = pitch;
        a.roll = roll;
        return;
    }
    if which == KNEELS {
        // (prone and rising) both knees struck the floor, the arms coming forward
        pitch = 14.0 / RAD;
        put(a, c.torso, BEND, 10.0);
        for side in 0..2 {
            put(a, n[side].leg, FLEX, 14.0);
            put(a, n[side].leg, ABD, 5.0);
            put(a, n[side].knee, 0, js::min(138.0, 14.0 - pitch * RAD + 90.0 + SHIN_RISE / 2.0));
            put(a, n[side].foot, ANKLE_PITCH, DOWN_FOOT);
            put(a, n[side].arm, FLEX, 45.0);
            put(a, n[side].arm, ABD, 12.0);
            put(a, n[side].forearm, 0, 25.0);
        }
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.trunk));
        a.pitch = pitch;
        a.roll = roll;
        return;
    }
    if which == PUSH || which == QUAD {
        // (prone and rising) the push-up; hands and knees
        let quad = which == QUAD;
        pitch = (if quad { 80.0 } else { 64.0 }) / RAD;
        put(a, c.torso, BEND, if quad { 4.0 } else { -15.0 });
        put(a, c.neck, PITCH, -12.0);
        put(a, c.head, PITCH, -15.0);
        for side in 0..2 {
            put(a, n[side].leg, ABD, if quad { 6.0 } else { 4.0 });
            put(a, n[side].foot, ANKLE_PITCH, DOWN_FOOT);
            if quad {
                put(a, n[side].leg, FLEX, 82.0);
                put(a, n[side].knee, 0, js::min(138.0, 82.0 - pitch * RAD + 90.0 + SHIN_RISE / 2.0));
            } else {
                put(a, n[side].leg, FLEX, -20.0);
                put(a, n[side].knee, 0, 8.0);
            }
        }
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.trunk));
        plant_hands(rig, c, h, s, pitch, roll, a, which);
        a.pitch = pitch;
        a.roll = roll;
        return;
    }
    if which == SITBACK {
        // (prone and rising) the sit-up from the back, on the hands behind
        pitch = -40.0 / RAD;
        put(a, c.torso, BEND, 14.0);
        put(a, c.neck, PITCH, 8.0);
        for side in 0..2 {
            put(a, n[side].leg, FLEX, 86.0);
            put(a, n[side].leg, ABD, 8.0);
            put(a, n[side].knee, 0, 100.0);
            put(a, n[side].foot, ANKLE_PITCH, 12.0);
        }
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.trunk));
        plant_hands(rig, c, h, s, pitch, roll, a, SITBACK);
        a.pitch = pitch;
        a.roll = roll;
        return;
    }
    if which == 1 {
        pitch = 4.0 / RAD;
        roll = (-sm * 8.0) / RAD;
        put(a, c.torso, BEND, 4.0);
        put(a, c.torso, SIDE, -sm * 4.0);
        for side in 0..2 {
            hang_arm(a, side, 10.0);
        }
        let kn = at(0.0, 2.0);
        let ft = at(1.0, 2.0);
        ground_bones(rig, a, pitch, roll, &mut gm);
        let hip_g = c.side[gg].leg_b.map_or([0.0; 3], |b| pos3(&gm, b));
        if let Some(g) = c.geo[mm].as_ref() {
            let (l1, kdx, kdz) = (g.l1, kn.0, 0.06 + kn.1);
            aim_thigh(rig, c, &gm, mm, [kdx, -js::sqrt(js::max(0.01, l1 * l1 - kdx * kdx - kdz * kdz)), kdz], a);
        }
        put(a, n[mm].knee, 0, js::min(138.0, at2(a, n[mm].leg, FLEX) - pitch * RAD + 90.0 + SHIN_RISE));
        put(a, n[mm].foot, ANKLE_PITCH, DOWN_FOOT);
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.leg_set[mm])) + SWING_KNEE * kn.2;
        ground_bones(rig, a, pitch, roll, &mut gm);
        if let Some(g) = c.geo[gg].as_ref() {
            let t = [hip_g[0] - g.out * 0.04 + ft.0, g.ankle[1] + SWING_FOOT * ft.2, hip_g[2] + 0.4 + ft.1];
            foot_to(rig, c, &gm, gg, t, a, None);
        }
    } else if which == 2 {
        pitch = 52.0 / RAD;
        roll = (-sm * 5.0) / RAD;
        put(a, c.torso, BEND, 20.0);
        put(a, n[mm].leg, FLEX, 100.0);
        put(a, n[mm].knee, 0, 30.0);
        let cnt = 1.0 + f64::from(u8::from(hands[0])) + f64::from(u8::from(hands[1]));
        let kn = at(0.0, cnt);
        ground_bones(rig, a, pitch, roll, &mut gm);
        if let Some(g) = c.geo[gg].as_ref() {
            let (l1, kdz, kdx) = (g.l1, 0.2 + kn.1, kn.0);
            aim_thigh(rig, c, &gm, gg, [kdx, -js::sqrt(js::max(0.01, l1 * l1 - kdx * kdx - kdz * kdz)), kdz], a);
        }
        put(a, n[gg].knee, 0, js::min(138.0, at2(a, n[gg].leg, FLEX) - pitch * RAD + 90.0 + SHIN_RISE));
        put(a, n[gg].foot, ANKLE_PITCH, DOWN_FOOT);
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.leg_set[gg])) + SWING_KNEE * kn.2;
        let mut i = 1.0;
        for side in 0..2 {
            if !hands[side] {
                hang_arm(a, side, 30.0);
                put(a, n[side].forearm, 0, 110.0);
                continue;
            }
            let st = at(i, cnt);
            i += 1.0;
            hand_to(rig, c, h, s, side, pitch, roll, [0.05, 0.03], st, a, [if side == 0 { 0.5 } else { -0.5 }, 0.0, -1.0], [0.0, -1.0, 0.0], None);
        }
    } else if (fall & 3) == 1 {
        // (prone and rising, slice 2) dragging on the back: a scoot feet first
        pitch = -80.0 / RAD;
        let stand = s.stand;
        put(a, c.torso, BEND, 14.0);
        put(a, c.neck, PITCH, 15.0);
        put(a, c.head, PITCH, 18.0);
        for side in 0..2 {
            put(a, n[side].leg, FLEX, 0.0);
            put(a, n[side].knee, 0, 8.0);
            put(a, n[side].foot, ANKLE_PITCH, 10.0);
        }
        for side in 0..2 {
            put(a, n[side].arm, ABD, 24.0);
            put(a, n[side].arm, FLEX, -12.0);
            put(a, n[side].forearm, 0, 18.0);
            put(a, n[side].hand, 0, 25.0);
            put(a, n[side].fingers, 0, 10.0);
        }
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.back));
        let legs = f64::from(u8::from(stand[0])) + f64::from(u8::from(stand[1]));
        let mut j = 0.0;
        for side in 0..2 {
            if !stand[side] {
                continue;
            }
            let st = at(j, js::max(1.0, legs));
            j += 1.0;
            let Some(g) = c.geo[side].as_ref() else { continue };
            ground_bones(rig, a, pitch, roll, &mut gm);
            let hip_g = c.side[side].leg_b.map_or([0.0; 3], |b| pos3(&gm, b));
            let s_len = (1.0 - js::min(0.4, 0.8 / js::max(1.0, legs))) * STRIDES[3];
            let along = lerp(SCOOT_NEAR, SCOOT_FAR, clamp01((tx * st.0 + tz * st.1) / s_len + 0.5));
            let far = lerp(SCOOT_FAR - 0.1, along, go);
            let t = [hip_g[0] + g.out * 0.06, g.ankle[1] + SWING_FOOT * st.2, hip_g[2] + far];
            foot_to(rig, c, &gm, side, t, a, Some([0.0, 1.0, 0.3]));
        }
    } else {
        // (prone and rising, slice 2: the crawl) an army crawl: head up, the
        // forearms flat on the floor pulling in turn, legs that can push
        // drawn up in turn with their own side's forearm (with no working
        // hands, in turn by themselves)
        pitch = 84.0 / RAD;
        let stand = s.stand;
        for side in 0..2 {
            put(a, n[side].leg, FLEX, 0.0);
            put(a, n[side].knee, 0, 10.0);
            put(a, n[side].foot, ANKLE_PITCH, DOWN_FOOT);
        }
        put(a, c.torso, BEND, -10.0);
        put(a, c.neck, PITCH, -12.0);
        put(a, c.head, PITCH, -18.0);
        let cnt = f64::from(u8::from(hands[0])) + f64::from(u8::from(hands[1]));
        let mut steps: [Option<(f64, f64, f64)>; 2] = [None, None];
        let mut i = 0.0;
        for side in 0..2 {
            if hands[side] {
                steps[side] = Some(at(i, js::max(1.0, cnt)));
                i += 1.0;
            }
        }
        let s_len = (1.0 - js::min(0.4, 0.8 / js::max(1.0, cnt))) * STRIDES[3];
        let legs = f64::from(u8::from(stand[0])) + f64::from(u8::from(stand[1]));
        if cnt == 0.0 {
            let mut j = 0.0;
            for side in 0..2 {
                if stand[side] {
                    steps[side] = Some(at(j, js::max(1.0, legs)));
                    j += 1.0;
                }
            }
        }
        let drawn: [f64; 2] = [0, 1].map(|k| {
            let Some(st) = steps[k].or(steps[1 - k]) else { return 0.0 };
            let ahead = (tx * st.0 + tz * st.1) / (if s_len != 0.0 { s_len } else { 1.0 }) + 0.5;
            let d = if steps[k].is_some() { ahead } else { 1.0 - ahead };
            smoothstep(0.0, 1.0, d) * go
        });
        for side in 0..2 {
            if !stand[side] {
                continue;
            }
            let d = drawn[side];
            put(a, n[side].leg, ABD, 6.0 + CRAWL_ABD * d);
            put(a, n[side].leg, FLEX, CRAWL_FLEX * d);
            put(a, n[side].leg, 2, CRAWL_TWIST * d);
            put(a, n[side].knee, 0, 10.0 + CRAWL_KNEE * d);
        }
        ground_bones(rig, a, pitch, roll, &mut gm);
        a.lift = -lowest(h, &gm, Some(&c.trunk));
        for side in 0..2 {
            let st = if hands[side] && cnt != 0.0 { steps[side].unwrap_or(PLANTED) } else { PLANTED };
            forearm_to(rig, c, side, pitch, roll, st, a);
        }
    }
    a.pitch = pitch;
    a.roll = roll;
}

/// forearmTo (prone and rising, slice 2: the army crawl): the forearm of
/// `side` flat on the floor ahead of its shoulder, the elbow down.
const ELBOW_AHEAD: f64 = 0.35;
const FORE_IN: f64 = 0.5;
const FORE_R: f64 = 0.045;
const HAND_DOWN: f64 = 0.4;
fn forearm_to(rig: &Rig, c: &Cache, side: usize, pitch: f64, roll: f64, st: (f64, f64, f64), a: &mut Angles) {
    let ps = &c.side[side];
    let (Some(c1), Some(c2), Some(arm_parent)) = (ps.c1, ps.c2, ps.arm_parent) else { return };
    let n = &c.n[side];
    let (Some(arm), Some(forearm), Some(hand), Some(arm_b)) = (n.arm, n.forearm, n.hand, ps.arm_b) else { return };
    let out = if side == 0 { 1.0 } else { -1.0 };
    let mut gm = Vec::new();
    ground_bones(rig, a, pitch, roll, &mut gm);
    let sh = pos3(&gm, arm_b);
    let (l1, l2) = (js::hypot3(c1[0], c1[1], c1[2]), js::hypot3(c2[0], c2[1], c2[2]));
    let y = FORE_R + SWING_HAND * st.2;
    let dy = js::max(0.0, sh[1] - y);
    let r = js::sqrt(js::max(0.0, l1 * l1 - dy * dy));
    let z0 = ELBOW_AHEAD * r;
    let e = [sh[0] + out * js::sqrt(r * r - z0 * z0) + st.0, y, sh[2] + z0 + st.1];
    let k = js::hypot(FORE_IN, 1.0);
    let dir = [-out * FORE_IN / k, 0.0, 1.0 / k];
    let w = [e[0] + dir[0] * l2, y, e[2] + dir[2] * l2];
    let rf = limb(rig, &gm, arm_parent, arm, forearm, c1, c2, sh, w, sub(e, sh), [0.0, 0.0, -1.0], a);
    put(a, n.fingers, 0, 15.0);
    ik::aim(&rig.core.joints[hand], [0.0, -1.0, 0.0], ik::tapply(&rf, [dir[0], -HAND_DOWN, dir[2]]), &mut a.v[hand], None, None);
}

/// footTo: the foot of `side` flat, its ankle at T.
fn foot_to(rig: &Rig, c: &Cache, gm: &[f32], side: usize, t: V3, a: &mut Angles, pole: Option<V3>) {
    let n = &c.n[side];
    let (Some(leg), Some(knee), Some(g), Some(lb)) = (n.leg, n.knee, c.geo[side].as_ref(), c.side[side].leg_b) else { return };
    let rf = limb(rig, gm, c.hips, leg, knee, g.knee, g.shin, pos3(gm, lb), t, pole.unwrap_or([0.0, 0.0, 1.0]), [0.0, 0.0, 1.0], a);
    if let Some(foot) = n.foot {
        ik::dofs(&rig.core.joints[foot], &ik::tmul(&rf, &ID3), &mut a.v[foot]);
    }
}

/// lowestOf(h, idx, R, x, y, z, lo, at)
fn lowest_of(h: &Hull, idx: &[usize], r: &M3, x: f64, y: f64, z: f64, mut lo: f64, at: &mut V3) -> f64 {
    for &i in idx {
        let (px, py, pz) = (f64::from(h.local[3 * i]), f64::from(h.local[3 * i + 1]), f64::from(h.local[3 * i + 2]));
        let wy = y + r[1] * px + r[4] * py + r[7] * pz;
        if wy < lo {
            lo = wy;
            at[0] = x + r[0] * px + r[3] * py + r[6] * pz;
            at[1] = wy;
            at[2] = z + r[2] * px + r[5] * py + r[8] * pz;
        }
    }
    lo
}

/// handTo: the hand of `side` on the floor.
#[allow(clippy::too_many_arguments)]
fn hand_to(rig: &Rig, c: &Cache, h: &Hull, s: &mut Pose, side: usize, pitch: f64, roll: f64, off: [f64; 2], st: (f64, f64, f64), a: &mut Angles, pole_g: V3, hand_dir: V3, abs: Option<[f64; 2]>) {
    let ps = &c.side[side];
    let (Some(c1), Some(c2), Some(arm_parent)) = (ps.c1, ps.c2, ps.arm_parent) else { return };
    let n = &c.n[side];
    let (Some(arm), Some(forearm), Some(hand), Some(arm_b)) = (n.arm, n.forearm, n.hand, ps.arm_b) else { return };
    let out = if side == 0 { 1.0 } else { -1.0 };
    put(a, n.fingers, 0, 30.0);
    let up = SWING_HAND * st.2;
    let mut gm = Vec::new();
    ground_bones(rig, a, pitch, roll, &mut gm);
    let rp = rot3(&gm, arm_parent);
    let sh = pos3(&gm, arm_b);
    // (prone and rising: or at `abs` from the body's place, shiftOf)
    let (wx, wz) = match abs {
        Some(q) => {
            let x = -0.95 * js::sin(roll);
            let y = 0.95 * js::cos(roll);
            let shf = [-x, -(js::sin(pitch) * y)];
            (q[0] * out - shf[0], q[1] - shf[1])
        }
        None => (sh[0] + out * off[0] + st.0, sh[2] + off[1] + st.1),
    };
    let by = |b: Option<usize>| -> Vec<usize> { b.map_or(Vec::new(), |b| (0..h.bone.len()).filter(|&i| h.bone[i] as usize == b).collect()) };
    let (hp, fp) = (by(ps.hand_b), by(ps.fingers_b));
    let rk = n.fingers.map_or(ID3, |f| ik::rotation(&rig.core.joints[f], &a.v[f]));
    let fpiv = ps.fpiv;
    let rec = s.posture.as_mut();
    let m = rec.as_ref().and_then(|r| r.hands[side]).unwrap_or(HandMemo { y: 0.12, cx: 0.0, cz: 0.0 });
    let mut t = [wx + m.cx, m.y, wz + m.cz];
    let mut at = [0.0; 3];
    let jh = &rig.core.joints[hand];
    let mut place = |y: f64, t: &mut V3, a: &mut Angles, at: &mut V3| -> f64 {
        t[1] = y;
        let rf = limb(rig, &gm, arm_parent, arm, forearm, c1, c2, sh, *t, pole_g, [0.0, 0.0, -1.0], a);
        ik::aim(jh, [0.0, -1.0, 0.0], ik::tapply(&rf, hand_dir), &mut a.v[hand], None, None);
        let r1 = ik::mul(&rp, &ik::rotation(&rig.core.joints[arm], &a.v[arm]));
        let e = ik::apply(&r1, c1);
        let w = ik::apply(&rf, c2);
        let wv = [sh[0] + e[0] + w[0], sh[1] + e[1] + w[1], sh[2] + e[2] + w[2]];
        let rh = ik::mul(&rf, &ik::rotation(jh, &a.v[hand]));
        let f = ik::apply(&rh, fpiv);
        let rfi = ik::mul(&rh, &rk);
        let mut lo = f64::INFINITY;
        lo = lowest_of(h, &hp, &rh, wv[0], wv[1], wv[2], lo, at);
        lo = lowest_of(h, &fp, &rfi, wv[0] + f[0], wv[1] + f[1], wv[2] + f[2], lo, at);
        lo - up
    };
    let mut solve = |t: &mut V3, a: &mut Angles, at: &mut V3| {
        let mut y0 = t[1];
        let mut f0 = place(y0, t, a, at);
        if f0.abs() < HAND_TOL {
            return;
        }
        let mut y1 = y0 - f0;
        let mut f1 = place(y1, t, a, at);
        let mut i = 0;
        while i < 6 && f1.abs() >= HAND_TOL {
            let d = f1 - f0;
            if !(d.abs() > 1e-9) {
                break;
            }
            let y2 = y1 - (f1 * (y1 - y0)) / d;
            y0 = y1;
            f0 = f1;
            y1 = js::max(-0.1, js::min(0.4, y2));
            f1 = place(y1, t, a, at);
            i += 1;
        }
        if f1.abs() < HAND_TOL {
            return;
        }
        let (mut lo, mut hi) = (-0.1, 0.4);
        for _ in 0..14 {
            let mid = (lo + hi) / 2.0;
            if place(mid, t, a, at) > 0.0 {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        place(hi, t, a, at);
    };
    for pass in 0..4 {
        solve(&mut t, a, &mut at);
        let (ex, ez) = (wx - at[0], wz - at[2]);
        if js::hypot(ex, ez) < 0.001 {
            break;
        }
        t[0] += ex;
        t[2] += ez;
        if pass == 3 {
            solve(&mut t, a, &mut at);
        }
    }
    if let Some(r) = s.posture.as_mut() {
        r.hands[side] = Some(HandMemo { y: t[1], cx: t[0] - wx, cz: t[2] - wz });
    }
}

/// plantHands: the working hands planted for pose `which` (PUSH, QUAD
/// under the shoulders, SITBACK behind); one that cannot lean hangs.
#[allow(clippy::too_many_arguments)]
fn plant_hands(rig: &Rig, c: &Cache, h: &Hull, s: &mut Pose, pitch: f64, roll: f64, a: &mut Angles, which: i64) {
    let hands = s.hands;
    let behind = which == SITBACK;
    for side in 0..2 {
        let n = &c.n[side];
        if !hands[side] {
            put(a, n.arm, FLEX, if behind { -20.0 } else { 40.0 });
            put(a, n.arm, ABD, 10.0);
            put(a, n.forearm, 0, 60.0);
            continue;
        }
        let sx = if side == 0 { 1.0 } else { -1.0 };
        let (pole, dir, at) = if behind { ([0.4 * sx, 0.0, -1.0], [0.0, -0.15, -1.0], HAND_BEHIND) } else { ([0.6 * sx, 0.0, -1.0], [0.0, -0.1, 1.0], HAND_PLANT) };
        hand_to(rig, c, h, s, side, pitch, roll, [0.0, 0.0], PLANTED, a, pole, dir, Some(at));
    }
}

/// face(L, a, ly, lp): the head along the look (degrees).
fn face(rig: &Rig, c: &Cache, a: &mut Angles, ly: f64, lp: f64) {
    let lp = js::max(-85.0, js::min(85.0, lp));
    let mut parent = ID3;
    if let Some(t) = c.torso {
        parent = ik::rotation(&rig.core.joints[t], &a.v[t]);
    }
    if let Some(nk) = c.neck {
        parent = ik::mul(&parent, &ik::rotation(&rig.core.joints[nk], &a.v[nk]));
    }
    let want = ik::mul(&ik::axis_turn(1, ly / RAD), &ik::axis_turn(0, -lp / RAD));
    if let Some(hd) = c.head {
        ik::dofs(&rig.core.joints[hd], &ik::tmul(&parent, &want), &mut a.v[hd]);
    }
}

/// (prone and rising) a pose of the way: `w` the pose (a posture 0..4 or
/// PUSH, QUAD, SITBACK, KNEELS), `f` its fall, `t` its share of the time.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Key {
    pub w: i64,
    pub f: i64,
    pub t: f64,
}

/// pathOf(from, fall, to): the poses between, after the start.
fn path_of(from: i64, fall: i64, to: i64) -> Option<Vec<Key>> {
    let k = |w: i64, t: f64| Key { w, f: 0, t };
    if from == to {
        return None;
    }
    let back = (from == 4 || from == 3) && fall == 1;
    let side = from == 4 && fall >= 2;
    let pre = |v: Vec<Key>| -> Vec<Key> { if side { std::iter::once(k(4, 0.5)).chain(v).collect() } else { v } };
    if from == 3 || from == 4 {
        return match to {
            0 => Some(if back { vec![k(SITBACK, 1.1), k(1, 1.2), k(0, 1.1)] } else { pre(vec![k(PUSH, 1.1), k(QUAD, 1.0), k(1, 1.0), k(0, 1.0)]) }),
            1 => Some(if back { vec![k(SITBACK, 1.0), k(1, 1.2)] } else { pre(vec![k(PUSH, 1.0), k(QUAD, 1.0), k(1, 1.0)]) }),
            2 => Some(if back { vec![k(SITBACK, 1.0), k(2, 1.0)] } else { pre(vec![k(PUSH, 1.0), k(2, 1.0)]) }),
            _ => None,
        };
    }
    if to == 3 {
        return Some(if from == 0 { vec![k(KNEELS, 0.5), k(QUAD, 0.75), k(3, 0.9)] } else { vec![k(QUAD, 1.4), k(3, 1.0)] });
    }
    None
}

/// Motion.posture(rig, s, target, dt, last, span)
pub fn posture(s: &mut Pose, target: i64, dt: f64, last: Option<&Angles>, span: f64) {
    let fall = super::npc::fall_index(&s.fall);
    let speed = s.speed;
    let slope = s.slope;
    if s.posture.is_none() {
        s.settle(target, None);
    }
    let p = s.posture.as_mut().unwrap();
    if target != p.to {
        p.snap = last.map(|l| copy_pose(l, p.snap.take()));
        let was = match p.snap.as_ref() {
            Some(sn) if p.from != 0 || p.to != 0 => super::npc::fall_index(fall_of_tilt(js::or0(sn.pitch), js::or0(sn.roll))),
            _ => p.fall,
        };
        p.from = p.to;
        p.to = target;
        p.u = 0.0;
        p.span = if span > 0.0 { span } else { STUMBLE_S };
        if target == 4 {
            p.fall = if p.from == 3 { p.fall } else { fall };
        }
        if target == 3 {
            p.fall = if (p.from == 4 || p.from == 3) && was == 1 { 1 } else { 0 };
        }
        p.path = path_of(p.from, was, target);
        p.c0 = None;
        p.memo = Default::default();
    }
    let dt = js::max(0.0, js::or0(dt));
    p.u = js::min(1.0, p.u + dt / if p.span != 0.0 { p.span } else { STUMBLE_S });
    p.dt = dt;
    p.go = toward(p.go, if js::or0(speed) > 0.02 { 1.0 } else { 0.0 }, GO_RATE * dt);
    p.k = toward(p.k, js::max(-SLOPE_MOST, js::min(SLOPE_MOST, js::or0(slope))), SLOPE_RATE * dt);
}

/// Motion.lay(rig, s, fall, last)
pub fn lay(s: &mut Pose, fall: &str, last: Option<&Angles>) {
    if s.posture.is_none() {
        s.settle(4, Some(fall));
    }
    let p = s.posture.as_mut().unwrap();
    p.snap = last.map(|l| copy_pose(l, p.snap.take()));
    p.from = 4;
    p.to = 4;
    p.u = if last.is_some() { 0.0 } else { 1.0 };
    p.span = STUMBLE_S;
    p.path = None;
    p.fall = super::npc::fall_index(fall);
}

/// Motion.fallOfTilt(pitch, roll)
pub fn fall_of_tilt(pitch: f64, roll: f64) -> &'static str {
    if roll.abs() > pitch.abs() {
        if roll > 0.0 { "right" } else { "left" }
    } else if pitch >= 0.0 {
        "forward"
    } else {
        "back"
    }
}

/// Whether Motion.angles poses `s` by its posture.
pub fn posing(s: &Pose) -> bool {
    s.posture.as_ref().is_some_and(|p| p.to != 0 || p.u < 1.0)
}

/// postured(rig, L, s, a): the posture layer on `a` (after the core's
/// standing pose).
pub fn postured(rig: &Rig, c: &Cache, s: &mut Pose, a: &mut Angles) {
    let (pto, pfrom, pfall, pu) = {
        let p = s.posture.as_ref().unwrap();
        (p.to, p.from, p.fall, p.u)
    };
    if pu < 1.0 && s.posture.as_ref().unwrap().path.is_some() {
        along(rig, c, s, a);
        return;
    }
    let e = smoothstep(0.0, 1.0, pu);
    let tgt = if pto == 0 {
        None
    } else {
        let mut t = rig.zero();
        posture_pose(rig, c, s, pto, pfall, &mut t, 0);
        Some(t)
    };
    let from = match s.posture.as_ref().unwrap().snap.clone() {
        Some(f) => f,
        None if pfrom == 0 => copy_pose(a, None),
        None => {
            let mut f = rig.zero();
            posture_pose(rig, c, s, pfrom, pfall, &mut f, 1);
            f
        }
    };
    let (tp, troll) = tgt.as_ref().map_or((0.0, 0.0), |t| (js::or0(t.pitch), js::or0(t.roll)));
    {
        let p = s.posture.as_mut().unwrap();
        p.pitch = tp;
        p.roll = troll;
    }
    for j in 0..rig.core.joints.len() {
        for k in 0..rig.core.joints[j].dofs.len() {
            let t = tgt.as_ref().map_or(a.v[j][k], |t| t.v[j][k]);
            a.v[j][k] = lerp(from.v[j][k], t, e);
        }
    }
    let tlift = tgt.as_ref().map_or(a.lift, |t| t.lift);
    a.lift = lerp(js::or0(from.lift), js::or0(tlift), e);
    a.pitch = lerp(js::or0(from.pitch), tp, e);
    a.roll = lerp(js::or0(from.roll), troll, e);
    if pu < 1.0 && (pto == 1 || pto == 2) {
        a.roll += (if s.lame == 1 { 1.0 } else { -1.0 }) * (STUMBLE_ROLL / RAD) * js::sin(std::f64::consts::PI * pu);
    }
    if pto != 4 && !s.dead {
        if let Some(hd) = c.head {
            face(rig, c, a, s.look_yaw * RAD, s.look_pitch * RAD);
            for (k, d) in rig.core.joints[hd].dofs.iter().enumerate() {
                let want = js::min(d.hi, js::max(d.lo, a.v[hd][k]));
                a.v[hd][k] = lerp(from.v[hd][k], want, e);
            }
        }
    }
    let hull = s.hull.clone();
    let h: &Hull = hull.as_deref().unwrap_or(&c.joints);
    let p = s.posture.as_mut().unwrap();
    if pto == 4 && pu >= 1.0 {
        if let Some(sl) = p.shown_lift {
            a.lift = sl + (a.lift - sl) * js::min(1.0, p.dt / SETTLE_LIFT_S);
        }
    }
    let kk = on_slope(rig, c, h, s, a);
    let p = s.posture.as_mut().unwrap();
    floor_it(rig, c, h, a, kk);
    p.shown_lift = if pto == 4 && pu >= 1.0 { Some(a.lift) } else { None };
}

/// (prone and rising) along(rig, L, P, h, s, p, a): the posture layer
/// along a path: the poses of the way through a Catmull-Rom curve, the
/// look, the body on the floor, the hands planted where they lean.
fn along(rig: &Rig, c: &Cache, s: &mut Pose, a: &mut Angles) {
    let (path, pfrom, pfall, pto, pu) = {
        let p = s.posture.as_ref().unwrap();
        (p.path.clone().unwrap(), p.from, p.fall, p.to, p.u)
    };
    let n = path.len();
    let std_pose = copy_pose(a, None);
    let mut keys: Vec<Angles> = Vec::with_capacity(n + 1);
    let snap = s.posture.as_ref().unwrap().snap.clone();
    keys.push(match snap {
        Some(f) => f,
        None if pfrom == 0 => copy_pose(a, None),
        None => {
            let mut f = rig.zero();
            posture_pose(rig, c, s, pfrom, pfall, &mut f, 1);
            f
        }
    });
    for (i, k) in path.iter().enumerate() {
        if k.w == 0 {
            keys.push(copy_pose(&std_pose, None));
        } else {
            let mut f = rig.zero();
            posture_pose(rig, c, s, k.w, if (k.w == 4 || k.w == 3) && i == n - 1 { pfall } else { k.f }, &mut f, 2 + i);
            keys.push(f);
        }
    }
    let total: f64 = path.iter().map(|k| k.t).sum();
    let mut x = pu * total;
    let mut i = 0;
    while i < n - 1 && x > path[i].t {
        x -= path[i].t;
        i += 1;
    }
    let t0 = js::min(1.0, x / path[i].t);
    let t = lerp(t0, smoothstep(0.0, 1.0, t0), KEY_EASE);
    let (i0, i3) = (if i == 0 { 0 } else { i - 1 }, js::min(n as f64, (i + 2) as f64) as usize);
    let cr = |q0: f64, q1: f64, q2: f64, q3: f64| 0.5 * (2.0 * q1 + (q2 - q0) * t + (2.0 * q0 - 5.0 * q1 + 4.0 * q2 - q3) * t * t + (3.0 * q1 - q0 - 3.0 * q2 + q3) * t * t * t);
    {
        let (k0, k1, k2, k3) = (&keys[i0], &keys[i], &keys[i + 1], &keys[i3]);
        for j in 0..rig.core.joints.len() {
            for d in 0..rig.core.joints[j].dofs.len() {
                a.v[j][d] = cr(k0.v[j][d], k1.v[j][d], k2.v[j][d], k3.v[j][d]);
            }
        }
        a.pitch = cr(js::or0(k0.pitch), js::or0(k1.pitch), js::or0(k2.pitch), js::or0(k3.pitch));
        a.roll = cr(js::or0(k0.roll), js::or0(k1.roll), js::or0(k2.roll), js::or0(k3.roll));
    }
    {
        let last = &keys[n];
        let p = s.posture.as_mut().unwrap();
        p.pitch = js::or0(last.pitch);
        p.roll = js::or0(last.roll);
    }
    let e = smoothstep(0.0, 1.0, pu);
    if pto != 4 && !s.dead {
        if let Some(hd) = c.head {
            face(rig, c, a, s.look_yaw * RAD, s.look_pitch * RAD);
            for (k, d) in rig.core.joints[hd].dofs.iter().enumerate() {
                a.v[hd][k] = lerp(keys[0].v[hd][k], js::min(d.hi, js::max(d.lo, a.v[hd][k])), e);
            }
        }
    }
    let leans = |k: Option<&Key>| k.is_some_and(|k| k.w == PUSH || k.w == QUAD || k.w == SITBACK);
    let was = if i > 0 { Some(&path[i - 1]) } else { None };
    let now = Some(&path[i]);
    let reach = if leans(was) && leans(now) {
        1.0
    } else if leans(now) {
        t
    } else if leans(was) {
        1.0 - t
    } else {
        0.0
    };
    let hull = s.hull.clone();
    let h: &Hull = hull.as_deref().unwrap_or(&c.joints);
    let mut gm = Vec::new();
    ground_bones(rig, a, a.pitch, a.roll, &mut gm);
    a.lift = -lowest(h, &gm, if reach > 0.0 { Some(&c.trunk) } else { None });
    let c0 = match s.posture.as_ref().unwrap().c0 {
        Some(v) => v,
        None => {
            ground_bones(rig, &keys[0], js::or0(keys[0].pitch), js::or0(keys[0].roll), &mut gm);
            let v = -lowest(h, &gm, None) - js::or0(keys[0].lift);
            s.posture.as_mut().unwrap().c0 = Some(v);
            v
        }
    };
    if i == 0 {
        a.lift -= c0 * (1.0 - t);
    }
    if reach > 0.0 {
        let w = if leans(now) { path[i].w } else { was.unwrap().w };
        let keep = a.clone();
        plant_hands(rig, c, h, s, a.pitch, a.roll, a, w);
        if reach < 1.0 {
            let r = smoothstep(0.0, 1.0, reach);
            for side in 0..2 {
                let nk = &c.n[side];
                for key in [nk.arm, nk.forearm, nk.hand, nk.fingers].into_iter().flatten() {
                    for d in 0..rig.core.joints[key].dofs.len() {
                        a.v[key][d] = lerp(keep.v[key][d], a.v[key][d], r);
                    }
                }
            }
        }
    }
    let kk = on_slope(rig, c, h, s, a);
    if reach > 0.0 && reach < 1.0 {
        ground_bones(rig, a, a.pitch, a.roll, &mut gm);
        let lo = if kk != 0.0 { lowest_on(h, &gm, kk, f64::from(gm[16 * c.hips + 14]), Some(&c.trunk)) } else { lowest(h, &gm, Some(&c.trunk)) };
        a.lift = js::max(a.lift, a.lift - lo);
    } else {
        floor_it(rig, c, h, a, kk);
    }
    s.posture.as_mut().unwrap().shown_lift = None;
}

/// floorIt: the root raised so nothing is under the floor (or the plane
/// sloping by k through the hips).
fn floor_it(rig: &Rig, c: &Cache, h: &Hull, a: &mut Angles, k: f64) {
    let mut gm = Vec::new();
    ground_bones(rig, a, js::or0(a.pitch), js::or0(a.roll), &mut gm);
    let lo = if k != 0.0 { lowest_on(h, &gm, k, f64::from(gm[16 * c.hips + 14]), None) } else { lowest(h, &gm, None) };
    a.lift = js::max(a.lift, a.lift - lo);
}

/// (prone and rising, slice 2) lowestOn(h, gm, k, z0, only)
fn lowest_on(h: &Hull, gm: &[f32], k: f64, z0: f64, only: Option<&[usize]>) -> f64 {
    let t = js::tan(k);
    let mut lo = f64::INFINITY;
    for i in 0..h.bone.len() {
        let b = h.bone[i] as usize;
        if only.is_some_and(|o| !o.contains(&b)) {
            continue;
        }
        let o = 16 * b;
        let (x, y, z) = (f64::from(h.local[3 * i]), f64::from(h.local[3 * i + 1]), f64::from(h.local[3 * i + 2]));
        let wy = f64::from(gm[o + 1]) * x + f64::from(gm[o + 5]) * y + f64::from(gm[o + 9]) * z + f64::from(gm[o + 13]);
        let wz = f64::from(gm[o + 2]) * x + f64::from(gm[o + 6]) * y + f64::from(gm[o + 10]) * z + f64::from(gm[o + 14]);
        lo = js::min(lo, wy + t * (wz - z0));
    }
    lo
}

/// (prone and rising, slice 2) onSlope: tipped along the floor's slope as
/// much as it lies, set on that plane; the slope it rests on.
fn on_slope(rig: &Rig, c: &Cache, h: &Hull, s: &mut Pose, a: &mut Angles) -> f64 {
    let k = s.posture.as_ref().map_or(0.0, |p| p.k);
    if k == 0.0 {
        return 0.0;
    }
    let w = js::sin(js::or0(a.pitch)).abs();
    let kk = k * w;
    a.pitch = js::or0(a.pitch) + kk;
    let mut gm = Vec::new();
    ground_bones(rig, a, a.pitch, js::or0(a.roll), &mut gm);
    a.lift -= lowest_on(h, &gm, kk, f64::from(gm[16 * c.hips + 14]), None);
    if let Some(p) = s.posture.as_mut() {
        p.kk = kk;
    }
    kk
}

/// Motion.floor(rig, s, a): the same after the posing; standing, untouched.
pub fn floor(rig: &Rig, c: &Cache, s: &Pose, a: &mut Angles) {
    let Some(p) = s.posture.as_ref() else { return };
    if p.to == 0 && p.u >= 1.0 {
        return;
    }
    let kk = if p.k != 0.0 { p.kk } else { 0.0 };
    match s.hull.as_deref() {
        Some(h) => floor_it(rig, c, h, a, kk),
        None => floor_it(rig, c, &c.joints, a, kk),
    }
}

#[cfg(test)]
mod hull_tests {
    use super::*;

    #[test]
    fn pruned_hull_matches_every_support_point_including_ties() {
        let mut bone = Vec::new();
        let mut local = Vec::new();
        for y in -3..=3 {
            for x in -4..=4 {
                for z in [-4, -3, -2, 0, 2, 3, 2, 2, -1, -3] {
                    bone.push(if z == 3 || y < 0 { 1 } else { 0 });
                    local.extend([x, y, z].map(|n| n as f32 * 0.02));
                }
            }
        }
        // Widely differing scales can round two distinct supports to a tie.
        for z in -2..=2 {
            bone.push(2);
            local.extend([1e28, 0.0, z as f32]);
        }
        for count in [0, 1, 3, 9, 15, bone.len()] {
            assert_eq!(hull(3, count, &bone, &local, 0.01), hull_with::<false>(3, count, &bone, &local, 0.01));
        }
    }
}
