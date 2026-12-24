//! The left hand on a two-handed weapon (attack.js's `twoHands`, the
//! spear's shaft, and `offHand`, a blade held in two hands): the left arm
//! by two-bone IK onto its spot, eased on and off. Line for line.

use crate::attack::{style, Row, Style};
use crate::ik::{self, M3, V3};
use crate::js;
use crate::rig::{Angles, Rig, Root};

const DEG: f64 = std::f64::consts::PI / 180.0;
const GRIP: V3 = crate::attack_data::GRIP;
const PALM: V3 = crate::attack_data::PALM;
const PALM_L: V3 = [-PALM[0], PALM[1], PALM[2]];
const HOLD_CURL: f64 = 75.0;
const FORWARD_HAND: f64 = 0.5;
const LEAD_SPOT: V3 = [-0.045, 0.1, 0.345];
const PLACE_MIN: f64 = 0.15;
const PLACE_MAX: f64 = 1.2;
const SLIDE_STEP: f64 = 0.04;
const SLIDE_MOST: f64 = 0.32;
const PLACE_LEAP: f64 = 0.04;
const PLACE_RATE: f64 = 1.5;
const HOLDS: f64 = 0.02;
const ORIGIN: V3 = [0.0; 3];
const RELAXED_FLAT: [f64; 6] = [25.0, 15.0, 0.0, 70.0, 0.0, 0.0];
const RELAXED_CURL: f64 = 20.0;
const EASE_RATE: f64 = 0.8;
const RELAX_SHARE: f64 = 0.3;
const OFF_HAND_DROP: f64 = 0.09;
const OFF_HAND_HOLDS: f64 = 0.03;
/// Further than that but within this it follows the grip open, ready to
/// take it (a stab is drawn back beside the hip, where the left arm does
/// not go); past it the arm hangs.
const OFF_HAND_NEAR: f64 = 0.5;
/// How much harder a hand on the grip stays there than one on its way.
const FIRM_SECOND: f64 = 2000.0;
const OFF_SWIVEL_MOST: f64 = 60.0;
const OFF_SWIVEL_STEP: f64 = 10.0;
const OFF_SWIVEL_COST: f64 = 0.0002;
const OFF_SWIVEL_RATE: f64 = 0.75;
const OFF_SWIVEL_FAST: f64 = 2.0;

fn left_pole() -> V3 {
    let v = [0.55, -0.8, -0.25];
    let l = js::hypot3(v[0], v[1], v[2]);
    [v[0] / l, v[1] / l, v[2] / l]
}
fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo {
        lo
    } else if x > hi {
        hi
    } else {
        x
    }
}

/// leftCache(rig): the left arm's joints and geometry.
pub struct Left {
    /// joint indices: shoulder, elbow, wrist, fingers
    j: [usize; 3],
    fingers: Option<usize>,
    /// part (bone) indices
    arm: usize,
    parent: usize,
    torso: usize,
    right: usize,
    c1: V3,
    c2: V3,
    rest_side: V3,
    bones: Vec<f32>,
    past: f64,
    palm: V3,
}

impl Left {
    pub fn new(rig: &Rig) -> Option<Left> {
        let side = rig.side[0];
        let (j1, j2, j3) = (side.arm?, side.forearm?, side.hand?);
        let part = |j: usize| rig.joint_part[j];
        let (arm, fore, hand) = (part(j1)?, part(j2)?, part(j3)?);
        let c1 = rig.parts[fore].pivot;
        let c2 = rig.parts[hand].pivot;
        let r = ik::norm([c1[0] + c2[0], c1[1] + c2[1], c1[2] + c2[2]]);
        let rest = [0.0, 0.0, -1.0];
        let rd = ik::dot(rest, r);
        let right = rig.side[1].hand.and_then(part).unwrap_or(0);
        Some(Left {
            j: [j1, j2, j3],
            fingers: side.fingers,
            arm,
            parent: rig.parts[arm].parent.unwrap_or(0),
            torso: rig.torso.and_then(part).unwrap_or(0),
            right,
            c1,
            c2,
            rest_side: ik::cross(ik::norm([rest[0] - r[0] * rd, rest[1] - r[1] * rd, rest[2] - r[2] * rd]), r),
            bones: Vec::new(),
            past: 0.0,
            palm: [0.0; 3],
        })
    }
}

/// The ease's state kept per body (`s.leftHold`, `s.offHold`).
#[derive(Debug, Clone, Default)]
pub struct Hold {
    pub on: bool,
    pub t: Option<f64>,
    pub place: Option<f64>,
    pub own: Option<f64>,
    pub swivel: Option<f64>,
    pub shown: Option<[f64; 6]>,
    pub rest: Option<[f64; 6]>,
    pub resting: bool,
    pub curl: Option<f64>,
}

fn rot3(m: &[f32], b: usize) -> M3 {
    let o = 16 * b;
    let f = |k: usize| f64::from(m[o + k]);
    [f(0), f(1), f(2), f(4), f(5), f(6), f(8), f(9), f(10)]
}
fn pos3(m: &[f32], b: usize) -> V3 {
    [f64::from(m[16 * b + 12]), f64::from(m[16 * b + 13]), f64::from(m[16 * b + 14])]
}

fn hold_j(rig: &Rig, j: usize, v: &mut [f64], past: &mut f64) {
    for (i, q) in rig.joints[j].dofs.iter().enumerate() {
        let x = clamp(v[i], q.lo, q.hi);
        *past = js::max(*past, (v[i] - x).abs());
        v[i] = x;
    }
}

/// leftOnto: the left arm set (from `start`) so the left palm lands on `t`
/// laid along `d`; what the palm misses by.
#[allow(clippy::too_many_arguments)]
fn left_onto(rig: &Rig, l: &mut Left, a: &mut Angles, rp: &M3, s: V3, t: V3, d: V3, pole: V3, st: &[f64; 6]) -> f64 {
    let [j1, j2, j3] = l.j;
    let (jt1, jt2, jt3) = (&rig.joints[j1], &rig.joints[j2], &rig.joints[j3]);
    let l1 = js::hypot3(l.c1[0], l.c1[1], l.c1[2]);
    let l2 = js::hypot3(l.c2[0], l.c2[1], l.c2[2]);
    a.v[j1][0] = st[0];
    a.v[j1][1] = st[1];
    a.v[j1][2] = st[2];
    a.v[j2][0] = st[3];
    a.v[j3][0] = st[4];
    a.v[j3][1] = st[5];
    let mut rh = ik::mul(rp, &ik::mul(&ik::mul(&ik::rotation(jt1, &a.v[j1]), &ik::rotation(jt2, &a.v[j2])), &ik::rotation(jt3, &a.v[j3])));
    let mut pal = [0.0; 3];
    for _ in 0..3 {
        l.past = 0.0;
        let off = ik::apply(&rh, PALM_L);
        let mut w = [0.0; 3];
        for k in 0..3 {
            w[k] = t[k] - off[k] - s[k];
        }
        let tl = ik::tapply(rp, w);
        let (mid, _) = ik::two_bone(ORIGIN, tl, l1, l2, pole);
        let u = ik::norm(tl);
        let pd = ik::dot(pole, u);
        for k in 0..3 {
            w[k] = pole[k] - u[k] * pd;
        }
        let hinge = ik::cross(ik::norm(w), u);
        ik::aim(jt1, l.c1, mid, &mut a.v[j1], Some(l.rest_side), Some(hinge));
        hold_j(rig, j1, &mut a.v[j1], &mut l.past);
        let r1 = ik::rotation(jt1, &a.v[j1]);
        let e = ik::apply(&r1, l.c1);
        for k in 0..3 {
            w[k] = tl[k] - e[k];
        }
        ik::aim(jt2, l.c2, ik::tapply(&r1, w), &mut a.v[j2], None, None);
        hold_j(rig, j2, &mut a.v[j2], &mut l.past);
        let rf = ik::mul(rp, &ik::mul(&r1, &ik::rotation(jt2, &a.v[j2])));
        ik::aim(jt3, GRIP, ik::tapply(&rf, d), &mut a.v[j3], None, None);
        hold_j(rig, j3, &mut a.v[j3], &mut l.past);
        rh = ik::mul(&rf, &ik::rotation(jt3, &a.v[j3]));
        let (ew, fw, pw) = (ik::apply(rp, e), ik::apply(&rf, l.c2), ik::apply(&rh, PALM_L));
        for k in 0..3 {
            pal[k] = s[k] + ew[k] + fw[k] + pw[k];
        }
    }
    l.palm = pal;
    js::hypot3(pal[0] - t[0], pal[1] - t[1], pal[2] - t[2])
}

fn start_of(l: &Left, a: &Angles) -> [f64; 6] {
    let [j1, j2, j3] = l.j;
    [a.v[j1][0], a.v[j1][1], a.v[j1][2], a.v[j2][0], a.v[j3][0], a.v[j3][1]]
}

const HAND_ROOT: Root = Root { pos: [0.0; 3], yaw: 0.0, pitch: 0.0, roll: 0.0 };

/// The eased end shared by both: `out` the target, `reach` whether it
/// holds there; sets the arm and the fingers.
fn ease_end(rig: &Rig, l: &Left, a: &mut Angles, mut out: [f64; 6], reach: bool, near: bool, st: &[f64; 6], state: &mut Hold, clock: f64, dt: f64, spear: bool) -> bool {
    let mut on;
    let shown = *state.shown.get_or_insert(*st);
    let e = if dt.is_finite() { dt } else { 0.0 };
    let most = EASE_RATE * e;
    if spear {
        let rest = state.rest.get_or_insert([0.0; 6]);
        if !reach && state.on {
            for n in 0..6 {
                rest[n] = shown[n] + (RELAXED_FLAT[n] - shown[n]) * RELAX_SHARE;
            }
        }
        let rest = *rest;
        if !reach {
            for n in 0..6 {
                out[n] = if state.on || state.resting { rest[n] } else { RELAXED_FLAT[n] };
            }
        }
        state.resting = !reach && (state.on || state.resting);
    } else if !near {
        out = RELAXED_FLAT;
    }
    on = reach && state.on;
    if !on {
        let mut left = 0.0;
        for n in 0..6 {
            let want = out[n];
            out[n] = shown[n] + clamp(want - shown[n], -most, most);
            left = js::max(left, (want - out[n]).abs());
        }
        on = reach && left < 0.5;
    }
    state.on = on;
    state.t = Some(clock);
    state.shown = Some(out);
    let curl = state.curl.unwrap_or(RELAXED_CURL);
    let want = if spear { if on || reach { HOLD_CURL } else { RELAXED_CURL } } else if reach { HOLD_CURL } else { RELAXED_CURL };
    state.curl = Some(curl + clamp(want - curl, -most, most));
    set_arm(rig, l, a, &out);
    if let Some(f) = l.fingers {
        a.v[f][0] = state.curl.unwrap();
    }
    on
}

fn set_arm(rig: &Rig, l: &Left, a: &mut Angles, out: &[f64; 6]) {
    let [j1, j2, j3] = l.j;
    a.v[j1][0] = out[0];
    a.v[j1][1] = out[1];
    a.v[j1][2] = out[2];
    a.v[j2][0] = out[3];
    a.v[j3][0] = out[4];
    a.v[j3][1] = out[5];
    for j in [j1, j2, j3] {
        for (i, d) in rig.joints[j].dofs.iter().enumerate() {
            a.v[j][i] = clamp(a.v[j][i], d.lo, d.hi);
        }
    }
}

fn dt_of(state: &Hold, clock: f64) -> f64 {
    match state.t {
        Some(t) if t.is_finite() && clock.is_finite() => js::max(0.0, clock - t),
        _ => f64::INFINITY,
    }
}

/// twoHands(rig, angles, weapon, state, clock): the spear's shaft. Whether it holds.
pub fn two_hands(rig: &Rig, l: &mut Left, a: &mut Angles, w: &Row, state: &mut Hold, clock: f64) -> Option<bool> {
    if style(Some(w), None) != Style::Spear {
        return None;
    }
    let mut bones = std::mem::take(&mut l.bones);
    rig.matrices(&HAND_ROOT, a, &mut bones);
    let rr = rot3(&bones, l.right);
    let palm_r = {
        let p = ik::apply(&rr, PALM);
        let o = pos3(&bones, l.right);
        [p[0] + o[0], p[1] + o[1], p[2] + o[2]]
    };
    let d = ik::apply(&rr, GRIP);
    let rp = rot3(&bones, l.parent);
    let s = pos3(&bones, l.arm);
    let st = start_of(l, a);
    let point = |t: f64| [palm_r[0] + d[0] * t, palm_r[1] + d[1] * t, palm_r[2] + d[2] * t];
    let pole = left_pole();
    let dt = dt_of(state, clock);
    let rt = rot3(&bones, l.torso);
    let o = pos3(&bones, l.torso);
    let lead = ik::apply(&rt, LEAD_SPOT);
    l.bones = bones;
    let mut near = 0.0;
    for k in 0..3 {
        near += (o[k] + lead[k] - palm_r[k]) * d[k];
    }
    let own = clamp(near, PLACE_MIN, PLACE_MAX);
    let (mut t, mut best, mut found) = (own, f64::INFINITY, false);
    let mut try_at = |x: f64, l: &mut Left, a: &mut Angles, t: &mut f64, best: &mut f64| -> bool {
        let mm = left_onto(rig, l, a, &rp, s, point(x), d, pole, &st);
        if mm < *best {
            *best = mm;
            *t = x;
        }
        mm <= HOLDS
    };
    if try_at(own, l, a, &mut t, &mut best) {
        found = true;
    }
    let mut k = 1.0;
    while !found && k * SLIDE_STEP <= SLIDE_MOST + 1e-9 {
        let dirs: [f64; 2] = if state.place.is_some_and(|p| p.is_finite() && p > own) { [1.0, -1.0] } else { [-1.0, 1.0] };
        for dir in dirs {
            let x = own + dir * k * SLIDE_STEP;
            if x < PLACE_MIN - 1e-9 || x > PLACE_MAX + 1e-9 || !try_at(x, l, a, &mut t, &mut best) {
                continue;
            }
            let (mut lo, mut hi) = (own + dir * (k - 1.0) * SLIDE_STEP, x);
            for _ in 0..5 {
                let m = (lo + hi) / 2.0;
                if try_at(m, l, a, &mut t, &mut best) {
                    hi = m;
                } else {
                    lo = m;
                }
            }
            t = hi;
            found = true;
            break;
        }
        k += 1.0;
    }
    if let (true, Some(place), Some(sown)) = (state.on, state.place, state.own) {
        if place.is_finite() && sown.is_finite() && dt.is_finite() {
            let was = place + (own - sown);
            let most = (PLACE_RATE * dt) / 1000.0;
            let x = clamp(t, was - most, was + most);
            if x != t && left_onto(rig, l, a, &rp, s, point(x), d, pole, &st) <= HOLDS {
                t = x;
            }
        }
    }
    let miss = left_onto(rig, l, a, &rp, s, point(t), d, pole, &st);
    let leap = match (state.on, state.place, state.own) {
        (true, Some(p), Some(so)) if p.is_finite() && so.is_finite() => (t - p - (own - so)).abs(),
        _ => 0.0,
    };
    let reach = miss <= HOLDS && near >= PLACE_MIN && leap <= PLACE_LEAP;
    let out = start_of(l, a);
    let on = ease_end(rig, l, a, out, reach, reach, &st, state, clock, dt, true);
    state.place = Some(t);
    state.own = Some(own);
    let _ = FORWARD_HAND;
    Some(on)
}

/// offHand(rig, angles, weapon, state, clock): a blade in two hands. Whether it holds.
pub fn off_hand(rig: &Rig, c_hand: usize, l: &mut Left, a: &mut Angles, w: &Row, state: &mut Hold, clock: f64) -> Option<bool> {
    if style(Some(w), Some(2.0)) != Style::Blade2 {
        return None;
    }
    let mut bones = std::mem::take(&mut l.bones);
    rig.matrices(&HAND_ROOT, a, &mut bones);
    // offSpot
    let r = rot3(&bones, c_hand);
    let palm = ik::apply(&r, PALM);
    let d = ik::apply(&r, GRIP);
    let ho = pos3(&bones, c_hand);
    let t = [ho[0] + palm[0] - d[0] * OFF_HAND_DROP, ho[1] + palm[1] - d[1] * OFF_HAND_DROP, ho[2] + palm[2] - d[2] * OFF_HAND_DROP];
    let rp = rot3(&bones, l.parent);
    let s = pos3(&bones, l.arm);
    l.bones = bones;
    let st = start_of(l, a);
    let u = ik::norm(ik::tapply(&rp, [t[0] - s[0], t[1] - s[1], t[2] - s[2]]));
    let was = state.swivel.filter(|v| v.is_finite()).unwrap_or(0.0);
    let dt = dt_of(state, clock);
    let lp = left_pole();
    let pole_at = |phi: f64| ik::apply(&ik::axis_angle(u, phi * DEG), lp);
    let has_swivel = state.swivel.is_some_and(|v| v.is_finite());
    let within = |rate: f64, l: &mut Left, a: &mut Angles| -> f64 {
        let turn = if has_swivel { rate * dt } else { f64::INFINITY };
        let lo = js::max(-OFF_SWIVEL_MOST, was - turn);
        let hi = js::min(OFF_SWIVEL_MOST, was + turn);
        let (mut swivel, mut best) = (was, f64::INFINITY);
        let mut try_at = |phi: f64, l: &mut Left, a: &mut Angles, swivel: &mut f64, best: &mut f64| {
            if phi < lo || phi > hi {
                return;
            }
            let cost = left_onto(rig, l, a, &rp, s, t, d, pole_at(phi), &st) + OFF_SWIVEL_COST * (phi - was).abs();
            if cost < *best {
                *best = cost;
                *swivel = phi;
            }
        };
        try_at(was, l, a, &mut swivel, &mut best);
        let mut phi = -OFF_SWIVEL_MOST;
        while phi <= OFF_SWIVEL_MOST {
            try_at(phi, l, a, &mut swivel, &mut best);
            phi += OFF_SWIVEL_STEP;
        }
        try_at(lo, l, a, &mut swivel, &mut best);
        try_at(hi, l, a, &mut swivel, &mut best);
        let mut step = OFF_SWIVEL_STEP / 2.0;
        while step >= OFF_SWIVEL_STEP / 4.0 {
            let at = swivel;
            try_at(at - step, l, a, &mut swivel, &mut best);
            try_at(at + step, l, a, &mut swivel, &mut best);
            step /= 2.0;
        }
        swivel
    };
    let mut swivel = within(OFF_SWIVEL_RATE, l, a);
    let mut gap = left_onto(rig, l, a, &rp, s, t, d, pole_at(swivel), &st);
    if gap > OFF_HAND_HOLDS {
        swivel = within(OFF_SWIVEL_FAST, l, a);
        gap = left_onto(rig, l, a, &rp, s, t, d, pole_at(swivel), &st);
    }
    let reach = gap <= OFF_HAND_HOLDS;
    let out = start_of(l, a);
    let on = ease_end(rig, l, a, out, reach, gap <= OFF_HAND_NEAR, &st, state, clock, dt, false);
    state.swivel = Some(swivel);
    crate::clear::arm(rig, a, true, crate::clear::Held { firm: if on { FIRM_SECOND } else { 1.0 }, ..Default::default() }, true);
    Some(on)
}
