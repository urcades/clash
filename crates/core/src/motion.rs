//! Procedural motion (`game/client/motion.js`): the walker's feet moved on
//! once a frame ([`Motion::step`]) and the joint angles for a pose state
//! ([`Motion::angles`]): idle, the walk and run by the feet (two-bone IK),
//! the air, the dash, a lame leg, going down, the look, the breath, the
//! shiver, limp parts, the crouch. A body in a posture (kneeling, sitting,
//! dragging, crumpled) is then posed over this by the page (`postured`,
//! still in motion.js).
//!
//! Line for line the page's, with its numbers (see `js`).

use crate::js::JsF64;
use crate::ik::{self, M3, V3};
use crate::js::{self, hypot, hypot3};
use crate::rig::{Angles, Kind, Rig};

const PI: f64 = std::f64::consts::PI;
const RAD: f64 = 180.0 / PI;
const TAU: f64 = 2.0 * PI;
const WALK_FROM: f64 = 0.2;
const WALK_FULL: f64 = 1.0;
const BREATH_PERIOD: f64 = 4.0;
const BREATH: f64 = 1.2;
const TWIST: usize = 0;
const BEND: usize = 1;
const SIDE: usize = 2;
const YAW: usize = 0;
const PITCH: usize = 1;
const FLEX: usize = 0;
const ABD: usize = 1;
const ANKLE_PITCH: usize = 0;
const LAME_FLEX: f64 = 6.0;
const LAME_KNEE: f64 = 15.0;
const LAME_LEAN: f64 = 6.0;
const DOWN_S: f64 = 0.4;
const KNEE_PAD: f64 = 0.05;
const DOWN_FOOT: f64 = -35.0;
const HEEL: f64 = -0.07;
const TOE: f64 = 0.17;
const LIMP_S: f64 = 0.2;
const BREATH_PITCH: f64 = 2.5;
const BREATH_ABD: f64 = 3.0;
const HEAVE: f64 = 0.025;
const HEAVE_FROM: f64 = 0.05;
const SAG_BOW: f64 = 6.0;
const SAG_ABD: f64 = 4.0;
const GASP_BEND: f64 = 35.0;
const GASP_HEAD: f64 = 25.0;
const WAIST_SPARE: f64 = 0.5;
const SHIVER_HUNCH: f64 = 5.0;
const SHIVER_HUG: f64 = 6.0;
const SHIVER_DEG: f64 = 1.6;
const SHIVER_HZ: f64 = 10.5;
const WALK_RUN: [f64; 2] = [2.5, 4.5];
const STANCE_MAX: f64 = 0.75;
const PITCH_WALK: [(f64, f64); 9] = [(0.0, 16.0), (0.07, 0.0), (0.18, 0.0), (0.3, -4.0), (0.4, -24.0), (0.5, -56.0), (0.66, -30.0), (0.85, 2.0), (1.0, 16.0)];
const PITCH_RUN: [(f64, f64); 9] = [(0.0, 4.0), (0.1, 0.0), (0.22, -8.0), (0.36, -22.0), (0.5, -50.0), (0.61, -62.0), (0.73, -45.0), (0.88, -5.0), (1.0, 4.0)];
const PITCH_BACK: [(f64, f64); 9] = [(0.0, -8.0), (0.1, -4.0), (0.2, -1.0), (0.32, 0.0), (0.43, 0.0), (0.5, 8.0), (0.65, 2.0), (0.84, -6.0), (1.0, -8.0)];
const ROLL_BLEND: f64 = 6.0;
const ROLL_LIFT: f64 = 400.0;
const KNEE_POLE: f64 = 0.12;
const CAP_SMOOTH: f64 = 0.03;
const CAP_FADE: f64 = 0.2;
const STANCE_SHORT: f64 = 0.01;
const REACH_EASE: f64 = 0.006;
const SWING_HOLD: f64 = 0.45;
const SWING_FREE: f64 = 0.25;
const SWING_EASE: f64 = 0.06;
const FREE_FOOT: [f64; 2] = [0.02, 0.05];
const ARM_LEAD: f64 = 0.28;
const ANKLE_SPARE: f64 = 3.0;
const SIDE_CYCLE: f64 = 0.5;
const BACK_STRIDE: f64 = 0.8;
const FOOT_GAP: f64 = 0.12;
const TURN_RATE: f64 = 10.0;
const OVER_AHEAD: f64 = 0.95;
const IN_SPARE: f64 = 0.02;
const IN_MOST: f64 = 0.1;
const CROSS_GAP: f64 = 0.09;
const GALLOP_PHASE: f64 = 0.2;
const GALLOP_CYCLE: f64 = 1.0;
const SPAN_GALLOP: f64 = 0.4;
const SIDE_ARMS: f64 = 0.7;
const SETTLE: f64 = 0.1;
const SETTLE_RATE: f64 = 0.4;
const SPEED_LAG: f64 = 0.015;
const WEIGHT_RATE: f64 = 4.0;
const RUN_RATE: f64 = 4.0;
const LIFT_RATE: f64 = 1.75;
const REACH_SPARE: f64 = 0.02;
const HOME: f64 = 0.02;
const WRAP: f64 = 0.25;

#[inline]
fn clamp01(x: f64) -> f64 {
    if x < 0.0 {
        0.0
    } else if x > 1.0 {
        1.0
    } else {
        x
    }
}
#[inline]
fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let t = clamp01((x - a) / (b - a));
    t * t * (3.0 - 2.0 * t)
}
#[inline]
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
#[inline]
fn toward(x: f64, to: f64, most: f64) -> f64 {
    x + js::max(-most, js::min(most, to - x))
}
fn run_of(v: f64) -> f64 {
    smoothstep(WALK_RUN[0], WALK_RUN[1], v)
}
fn duty(v: f64) -> f64 {
    lerp(0.6, 0.32, run_of(v)) - 0.08 * smoothstep(5.0, 8.0, v)
}
fn stance(v: f64) -> f64 {
    js::min(js::min(lerp(STANCE_MAX, 0.65, run_of(v)), 0.3 + 0.2 * v), 0.12 + 0.38 * v)
}
fn landing(v: f64) -> f64 {
    lerp(0.42, 0.28, run_of(v)) * stance(v)
}
fn narrowing(v: f64) -> f64 {
    smoothstep(WALK_FROM, WALK_FULL, v) * lerp(0.025, 0.04, run_of(v))
}
/// Metres walked per gait cycle at speed v (`Motion.cycle`).
pub fn cycle(v: f64) -> f64 {
    let v = js::max(0.0, js::or0(v));
    stance(v) / duty(v)
}
fn weight_of(v: f64) -> f64 {
    smoothstep(WALK_FROM, WALK_FULL, v)
}
fn scale_of(v: f64, dir: [f64; 2]) -> f64 {
    let tx = dir[0];
    let back = js::max(0.0, -dir[1]);
    let side = lerp(SIDE_CYCLE, GALLOP_CYCLE, run_of(v));
    lerp(1.0, js::min(1.0, side / cycle(v)), tx.abs()) * lerp(1.0, BACK_STRIDE, back * back)
}

fn cyc(keys: &[(f64, f64)], u: f64) -> f64 {
    let n = keys.len() - 1;
    let mut i = 0;
    while i < n - 1 && u > keys[i + 1].0 {
        i += 1;
    }
    let (p0, p1) = (keys[i], keys[i + 1]);
    let pm = if i > 0 { keys[i - 1] } else { (keys[n - 1].0 - 1.0, keys[n - 1].1) };
    let pn = if i < n - 1 { keys[i + 2] } else { (keys[1].0 + 1.0, keys[1].1) };
    let dt = p1.0 - p0.0;
    let s = (u - p0.0) / dt;
    let s2 = s * s;
    let s3 = s2 * s;
    let m0 = (p1.1 - pm.1) / (p1.0 - pm.0);
    let m1 = (pn.1 - p0.1) / (pn.0 - p0.0);
    (2.0 * s3 - 3.0 * s2 + 1.0) * p0.1 + (s3 - 2.0 * s2 + s) * dt * m0 + (-2.0 * s3 + 3.0 * s2) * p1.1 + (s3 - s2) * dt * m1
}
fn at_phase(keys: &[(f64, f64); 9], b: f64) -> [(f64, f64); 9] {
    let mut out = [(0.0, 0.0); 9];
    for (i, &(q, v)) in keys.iter().enumerate() {
        out[i] = (if q <= 0.5 { 2.0 * b * q } else { b + (q - 0.5) * 2.0 * (1.0 - b) }, v);
    }
    out
}

/// A foot of the walker's record (fields unset in the page are NaN).
#[derive(Clone, Copy, Debug)]
pub struct Foot {
    pub stance: bool,
    pub e: f64,
    pub ex: f64,
    pub dx: f64,
    pub b: f64,
    pub gl: f64,
    pub glo: f64,
    pub len: f64,
    pub zlo: f64,
    pub xlo: f64,
    pub dxlo: f64,
    pub lands: f64,
}
impl Default for Foot {
    fn default() -> Foot {
        let n = f64::NAN;
        Foot { stance: false, e: n, ex: n, dx: n, b: n, gl: n, glo: n, len: n, zlo: n, xlo: n, dxlo: n, lands: 0.0 }
    }
}

/// The walker's record (`Motion.feet()`).
#[derive(Clone, Copy, Debug)]
pub struct Walker {
    pub ready: bool,
    pub d: f64,
    pub g: f64,
    pub v: f64,
    pub w: f64,
    pub r: f64,
    pub lift: f64,
    pub feet: [Foot; 2],
    pub dir: [f64; 2],
    pub tr: [f64; 2],
    pub c: f64,
    pub skew: f64,
    pub q: [f64; 2],
    pub wide: f64,
}
impl Default for Walker {
    fn default() -> Walker {
        Walker { ready: false, d: 0.0, g: 0.0, v: 0.0, w: 0.0, r: 0.0, lift: 0.0, feet: [Foot::default(); 2], dir: [0.0, 1.0], tr: [0.0, 1.0], c: 1.0, skew: 0.0, q: [0.0, 0.0], wide: 0.0 }
    }
}

#[derive(Clone, Copy, Debug, Default)]
struct FootT {
    z: f64,
    sx: f64,
    dx: f64,
    lift: f64,
    sw: f64,
    th: f64,
    x: f64,
    zf: f64,
    free: f64,
    a: V3,
}

#[derive(Clone, Copy, Debug, Default)]
struct Numbers {
    sprint: f64,
    beta: f64,
    r: f64,
    hw: f64,
    hr: f64,
}

#[derive(Clone, Copy, Debug)]
struct Geo {
    hip: V3,
    knee: V3,
    shin: V3,
    l1: f64,
    l2: f64,
    ankle: V3,
    out: f64,
}

#[derive(Clone, Copy, Debug)]
struct Legs {
    thigh: f64,
    shin: f64,
    ankle: f64,
}

/// What a pose is asked for (the page's state `s`, its numbers made plain).
#[derive(Clone, Debug, Default)]
pub struct State {
    pub speed: f64,
    pub stride: f64,
    /// amount(s.air), amount(s.boost)
    pub air: f64,
    pub boost: f64,
    /// s.travel (as given; [0, 1] without)
    pub travel: [f64; 2],
    pub t: f64,
    pub vy: f64,
    /// stand[n] === false
    pub lame_leg: [bool; 2],
    pub down: bool,
    pub down_for: f64,
    pub look_yaw: f64,
    pub look_pitch: f64,
    pub look_waist: f64,
    /// Breathing (s.breath, and breathing(s.breath)): phase, depth, sag, gasp.
    pub breath: Option<[f64; 4]>,
    pub shiver: f64,
    pub limp: i64,
    pub limp_for: Option<Vec<f64>>,
    pub dead: bool,
    pub crouch: f64,
    /// In a posture other than standing (the page poses it after).
    pub posing: bool,
}

/// A rig's posing: the rig and what is made once for it (motion.js's `cache`).
pub struct Motion {
    pub rig: Rig,
    /// What the swing's posing keeps for the rig (attack.rs), once asked.
    pub attack: Option<Box<crate::attack::Cache>>,
    gaits: bool,
    geo: [Option<Geo>; 2],
    legs: [Option<Legs>; 2],
    /// (joint, part, kind) of the parts' joints that go slack, the waist first.
    slack: Vec<(usize, usize, Kind)>,
    /// The kneeling pose by joint.
    down: Vec<Option<[f64; 3]>>,
    leg_keys: Vec<bool>,
    walk: Angles,
    air: Angles,
    feet: [FootT; 2],
    caps: [f64; 2],
    gp: Numbers,
    temp: Walker,
    probe: FootT,
    probe2: FootT,
    qs: [f64; 2],
    qp: [f64; 2],
}

fn slack_of(k: Kind) -> Option<[f64; 3]> {
    match k {
        Kind::Waist => Some([0.0, 15.0, 0.0]),
        Kind::Neck => Some([0.0, -10.0, 0.0]),
        Kind::Head => Some([0.0, -25.0, 0.0]),
        Kind::Shoulder => Some([0.0, 0.0, 0.0]),
        Kind::Elbow => Some([5.0, 0.0, 0.0]),
        Kind::Wrist => Some([0.0, 0.0, 0.0]),
        Kind::Knuckles => Some([15.0, 0.0, 0.0]),
        _ => None,
    }
}
fn dead_limp(k: Kind) -> bool {
    matches!(k, Kind::Neck | Kind::Head | Kind::Shoulder | Kind::Elbow | Kind::Wrist | Kind::Knuckles)
}

#[inline]
fn put(a: &mut Angles, key: Option<usize>, k: usize, v: f64) {
    if let Some(j) = key {
        a.v[j][k] = v;
    }
}
#[inline]
fn add(a: &mut Angles, key: Option<usize>, k: usize, v: f64) {
    if let Some(j) = key {
        a.v[j][k] += v;
    }
}
#[inline]
fn at(a: &Angles, key: Option<usize>, k: usize) -> f64 {
    key.map_or(0.0, |j| a.v[j][k])
}
#[inline]
fn foot_phase(g: f64, n: usize, skew: Option<f64>) -> f64 {
    let x = g + if n == 1 { 0.5 + skew.unwrap_or(0.0) } else { 0.0 };
    x - x.floor()
}
fn stance_phase(k: &Walker, n: usize, g: f64) -> f64 {
    let p = foot_phase(g, n, Some(k.skew));
    let f = &k.feet[n];
    if p > 1.0 - WRAP && p >= f.b && g - f.gl < f.b / 2.0 { p - 1.0 } else { p }
}
fn numbers(g: &mut Numbers, v: f64, r: f64) -> Numbers {
    g.sprint = smoothstep(5.0, 8.0, v);
    g.beta = duty(v);
    g.r = r;
    g.hw = js::min(0.06, 0.02 + 0.05 * v);
    g.hr = 0.3 + 0.04 * g.sprint;
    *g
}
fn want_of(g: &Numbers, gg: f64, w: f64) -> f64 {
    let c = (g.beta + 0.5) / 2.0;
    let amp = lerp(-0.008, 0.02, g.r);
    let base = lerp(0.016, 0.025, g.r) + 0.005 * g.sprint;
    w * (-base + amp * js::cos(2.0 * TAU * (foot_phase(gg, 0, None) - c)))
}
fn ankle_at(x: f64, zf: f64, lift: f64, th_deg: f64, sole: f64) -> V3 {
    let th = th_deg / RAD;
    let (c, sn) = (js::cos(th), js::sin(th));
    let blend = ROLL_BLEND + ROLL_LIFT * js::max(0.0, lift);
    let pz = lerp(HEEL, TOE, smoothstep(blend, -blend, th_deg));
    [x, sole * c - pz * sn + lift, zf + pz - sole * sn - pz * c]
}
fn smin(a: f64, b: f64, k: f64) -> f64 {
    let h = clamp01(0.5 + (0.5 * (b - a)) / k);
    b + (a - b) * h - k * h * (1.0 - h)
}
fn soft(x: f64, lo: f64, hi: f64, k: f64) -> f64 {
    if x > hi - k {
        return hi - k * (-(x - hi + k) / k).jexp();
    }
    if x < lo + k {
        return lo + k * ((x - lo - k) / k).jexp();
    }
    x
}

impl Motion {
    /// The rig's posing (motion.js's `cache`).
    pub fn new(rig: Rig) -> Motion {
        let mut geo = [None, None];
        let mut legs = [None, None];
        for s in 0..2 {
            let sk = rig.side[s];
            let (Some(shin), Some(foot)) = (sk.shin_bone, sk.foot_part) else { continue };
            let knee = rig.bones[shin].knee.unwrap_or_default();
            let fp = rig.parts[foot].pivot;
            let ankle = rig.sum(Some(foot));
            legs[s] = Some(Legs { thigh: -knee[1], shin: knee[1] - fp[1], ankle: ankle[1] });
            let Some(leg) = sk.leg_part else { continue };
            let hip = rig.sum(Some(leg));
            let shin_v = [fp[0] - knee[0], fp[1] - knee[1], fp[2] - knee[2]];
            geo[s] = Some(Geo { hip, knee, shin: shin_v, l1: hypot3(knee[0], knee[1], knee[2]), l2: hypot3(shin_v[0], shin_v[1], shin_v[2]), ankle, out: if s == 0 { 1.0 } else { -1.0 } });
        }
        let mut slack = Vec::new();
        // (by part, as the page walks rig.parts: the waist first)
        for p in 0..rig.parts.len() {
            if let Some(j) = rig.joint_part.iter().position(|&q| q == Some(p)) {
                let k = rig.joints[j].kind;
                if slack_of(k).is_some() {
                    if k == Kind::Waist {
                        slack.insert(0, (j, p, k));
                    } else {
                        slack.push((j, p, k));
                    }
                }
            }
        }
        let mut down = vec![None; rig.joints.len()];
        if let Some(t) = rig.torso {
            down[t] = Some([0.0, 30.0, 0.0]);
        }
        for s in 0..2 {
            let sk = rig.side[s];
            for (key, v) in [(sk.leg, [15.0, 4.0, 0.0]), (sk.knee, [130.0, 0.0, 0.0]), (sk.arm, [30.0, 8.0, 0.0]), (sk.forearm, [25.0, 0.0, 0.0]), (sk.hand, [0.0, 0.0, 0.0]), (sk.fingers, [20.0, 0.0, 0.0])] {
                if let Some(j) = key {
                    down[j] = Some(v);
                }
            }
        }
        let mut leg_keys = vec![false; rig.joints.len()];
        for s in 0..2 {
            for j in [rig.side[s].leg, rig.side[s].knee, rig.side[s].foot].into_iter().flatten() {
                leg_keys[j] = true;
            }
        }
        let gaits = geo[0].is_some() && geo[1].is_some();
        let (walk, air) = (rig.zero(), rig.zero());
        Motion { rig, attack: None, gaits, geo, legs, slack, down, leg_keys, walk, air, feet: [FootT::default(); 2], caps: [0.0; 2], gp: Numbers::default(), temp: Walker::default(), probe: FootT::default(), probe2: FootT::default(), qs: [0.0; 2], qp: [0.0; 2] }
    }

    fn geo(&self, n: usize) -> Geo {
        self.geo[n].expect("a leg's geometry")
    }

    fn wide_of(&self, v: f64, k: &Walker) -> f64 {
        let tx = k.dir[0].abs();
        if !(tx > 0.0) || !self.gaits {
            return 0.0;
        }
        let base = self.geo(0).ankle[0] - self.geo(1).ankle[0] - 2.0 * narrowing(v);
        js::max(0.0, tx * cycle(v) * k.c * lerp(0.5, SPAN_GALLOP, run_of(v)) + FOOT_GAP - base) / 2.0
    }

    fn aim(k: &mut Walker, travel: [f64; 2], wb: f64, dt: Option<f64>) {
        let (mut tx, mut tz) = (js::or0(travel[0]), js::or0(travel[1]));
        let len = hypot(tx, tz);
        if len > 0.0 {
            tx /= len;
            tz /= len;
        } else {
            tx = 0.0;
            tz = 1.0;
        }
        tx *= 1.0 - wb;
        tz = tz * (1.0 - wb) + wb;
        k.tr = [tx, tz];
        match dt {
            None => k.dir = [tx, tz],
            Some(dt) => {
                let (ex, ez) = (tx - k.dir[0], tz - k.dir[1]);
                let e = hypot(ex, ez);
                let most = TURN_RATE * dt;
                if e > most {
                    k.dir[0] += (ex * most) / e;
                    k.dir[1] += (ez * most) / e;
                } else if e > 0.0 {
                    k.dir = [tx, tz];
                }
            }
        }
        k.c = scale_of(k.v, k.dir);
        k.skew = (GALLOP_PHASE - 0.5) * run_of(k.v) * k.dir[0] * k.dir[0].abs();
    }

    fn steady(&self, k: &mut Walker, v: f64, d: f64) {
        let w = weight_of(v);
        let b = duty(v);
        let s = w * stance(v) * k.c;
        let land = w * landing(v) * k.c;
        let (tx, tz) = (k.dir[0], k.dir[1]);
        k.d = d;
        k.g = d / (cycle(v) * k.c);
        k.q = [0.0, 0.0];
        k.wide = if self.gaits { self.wide_of(v, k) } else { 0.0 };
        for n in 0..2 {
            let p = foot_phase(k.g, n, Some(k.skew));
            let (kg, wide) = (k.g, k.wide);
            let f = &mut k.feet[n];
            f.dx = narrowing(v) - wide;
            f.b = b;
            if p < b {
                f.stance = true;
                f.e = d + land * tz - ((s * p) / b) * tz;
                f.ex = (land - (s * p) / b) * tx;
                f.gl = kg - p;
            } else {
                f.stance = false;
                f.glo = kg - (p - b);
                f.len = 1.0 - b;
                f.zlo = (land - s) * tz;
                f.xlo = (land - s) * tx;
                f.dxlo = f.dx;
            }
        }
    }

    /// Foot n of walker k at phase G (`footAt`).
    #[allow(clippy::too_many_arguments)]
    fn foot_at(g: &Numbers, k: &Walker, gg: f64, n: usize, v: f64, d: f64, q: [f64; 2], out: &mut FootT) {
        let f = &k.feet[n];
        let (tz, gx, gz) = (k.dir[1], k.tr[0], k.tr[1]);
        let tau;
        if f.stance {
            out.z = f.e - d - q[1];
            out.sx = f.ex - q[0];
            out.dx = f.dx;
            out.lift = 0.0;
            out.sw = 0.0;
            tau = js::max(0.0, js::min(stance_phase(k, n, gg), f.b));
        } else {
            let s = clamp01((gg - f.glo) / f.len);
            let s2 = s * s;
            let s3 = s2 * s;
            let s4 = s3 * s;
            let s5 = s4 * s;
            let m = -cycle(v) * k.c * f.len;
            let h5 = 10.0 * s3 - 15.0 * s4 + 6.0 * s5;
            let h3 = 3.0 * s2 - 2.0 * s3;
            let z1 = landing(v) * k.c;
            let q5 = s - 6.0 * s3 + 8.0 * s4 - 3.0 * s5 + (-4.0 * s3 + 7.0 * s4 - 3.0 * s5);
            let q3 = s - 2.0 * s2 + s3 + (s3 - s2);
            let quintic = (1.0 - h5) * f.zlo + h5 * (z1 * k.dir[1]) + q5 * (m * gz);
            let cubic = (1.0 - h3) * f.zlo + h3 * (z1 * k.dir[1]) + q3 * (m * gz);
            out.z = lerp(quintic, cubic, g.r);
            out.sx = lerp((1.0 - h5) * f.xlo + h5 * (z1 * k.dir[0]) + q5 * (m * gx), (1.0 - h3) * f.xlo + h3 * (z1 * k.dir[0]) + q3 * (m * gx), g.r);
            out.dx = lerp(f.dxlo, narrowing(v) - k.wide, h3);
            let arc = js::sin(PI * s);
            let tuck = js::sin(PI * (s + 0.6 * s * (1.0 - s)));
            out.lift = lerp(g.hw * arc * arc, g.hr * tuck * tuck, g.r);
            out.sw = js::max(s, 1e-9);
            tau = 1.0 - f.len * (1.0 - s);
        }
        let th = lerp(cyc(&at_phase(&PITCH_WALK, f.b), tau), cyc(&at_phase(&PITCH_RUN, f.b), tau), g.r);
        out.th = if tz >= 0.0 { th * tz } else { cyc(&at_phase(&PITCH_BACK, f.b), tau) * -tz };
    }

    fn cap_of(&self, g: &Numbers, n: usize, f: &mut FootT, w: f64) -> f64 {
        let geo = self.geo(n);
        f.x = geo.ankle[0] - geo.out * f.dx + f.sx;
        f.th *= w;
        f.zf = geo.ankle[2] + f.z;
        f.a = ankle_at(f.x, f.zf, f.lift, f.th, geo.ankle[1]);
        let reach = (geo.l1 + geo.l2) * ik::REACH * (1.0 - STANCE_SHORT * w);
        let (dx, dz, sw) = (f.a[0] - geo.hip[0], f.a[2] - geo.hip[2], f.sw);
        f.free = if sw == 0.0 { 0.0 } else { g.r * SWING_FREE * smoothstep(0.0, SWING_HOLD, sw) * smoothstep(1.0, 1.0 - SWING_HOLD, sw) };
        f.a[1] + js::max(0.0, reach * reach - dx * dx - dz * dz).sqrt() - geo.hip[1] + f.free
    }

    /// Both feet of walker k at stride D into `feet`, and the lift allowed.
    fn place(&mut self, k: &Walker, d: f64) -> f64 {
        let (v, w) = (k.v, k.w);
        let g = numbers(&mut self.gp, v, k.r);
        let want = want_of(&g, k.g, w);
        for n in 0..2 {
            let mut f = self.feet[n];
            Self::foot_at(&g, k, k.g, n, v, d, k.q, &mut f);
            let mut cap = self.cap_of(&g, n, &mut f, w);
            let foot = &k.feet[n];
            if !foot.stance && foot.len > 1.0 - foot.b + 1e-9 {
                cap = js::max(cap, want - REACH_SPARE - SWING_FREE * smoothstep(1.0 - SWING_HOLD, 1.0, f.sw));
            }
            self.feet[n] = f;
            self.caps[n] = cap;
        }
        let k2 = CAP_SMOOTH * (CAP_FADE + (1.0 - CAP_FADE) * w);
        smin(want, smin(self.caps[0], self.caps[1], k2), k2)
    }

    #[allow(clippy::too_many_arguments)]
    fn over_reach(&mut self, g: &Numbers, k: &Walker, n: usize, w: f64, v: f64, g0: f64, dg: f64, d0: f64, d: f64, at_: f64, dqx: f64, dqz: f64) -> f64 {
        let over = |s: &mut Self, x: f64| {
            let gg = g0 + x * dg;
            s.qp = [k.q[0] + x * dqx, k.q[1] + x * dqz];
            let mut f = s.probe;
            Self::foot_at(g, k, gg, n, v, d0 + x * d, s.qp, &mut f);
            let cap = s.cap_of(g, n, &mut f, w);
            s.probe = f;
            want_of(g, gg, w) - cap > REACH_SPARE
        };
        if !over(self, 1.0) {
            return 1.0;
        }
        if over(self, at_) {
            return at_;
        }
        let (mut lo, mut hi) = (at_, 1.0);
        for _ in 0..14 {
            let mid = (lo + hi) / 2.0;
            if over(self, mid) {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        hi
    }

    #[allow(clippy::too_many_arguments)]
    fn crossing(&mut self, g: &Numbers, k: &Walker, n: usize, v: f64, g0: f64, dg: f64, d0: f64, d: f64, at_: f64, dqx: f64, dqz: f64) -> f64 {
        let m = 1 - n;
        if k.feet[m].stance {
            return 1.0;
        }
        let (gn, gm) = (self.geo(n), self.geo(m));
        let apart = |s: &mut Self, x: f64| {
            let gg = g0 + x * dg;
            let dd = d0 + x * d;
            s.qp = [k.q[0] + x * dqx, k.q[1] + x * dqz];
            let (mut fa, mut fb) = (s.probe, s.probe2);
            Self::foot_at(g, k, gg, n, v, dd, s.qp, &mut fa);
            Self::foot_at(g, k, gg, m, v, dd, s.qp, &mut fb);
            s.probe = fa;
            s.probe2 = fb;
            gn.out * (gn.ankle[0] - gn.out * fa.dx + fa.sx - (gm.ankle[0] - gm.out * fb.dx + fb.sx))
        };
        let (a0, a1) = (apart(self, at_), apart(self, 1.0));
        if !(a1 < CROSS_GAP && a1 < a0) {
            return 1.0;
        }
        if a0 < CROSS_GAP {
            return at_;
        }
        let (mut lo, mut hi) = (at_, 1.0);
        for _ in 0..14 {
            let mid = (lo + hi) / 2.0;
            if apart(self, mid) < CROSS_GAP {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        hi
    }

    fn inward(&self, k: &Walker, n: usize, v: f64, dqx: f64, at_: f64) -> f64 {
        let f = &k.feet[n];
        let geo = self.geo(n);
        let rate = geo.out * dqx;
        if !(rate > 0.0) {
            return 1.0;
        }
        let most = js::min(IN_MOST, f.dx + k.dir[0].abs() * (stance(v) - landing(v)) * k.c + IN_SPARE);
        let x = (most - f.dx + geo.out * (f.ex - k.q[0])) / rate;
        if x <= at_ {
            at_
        } else if x < 1.0 {
            x
        } else {
            1.0
        }
    }

    fn advance(&mut self, k: &mut Walker, v: f64, d: f64, dt: f64) {
        let b = duty(v);
        let land = landing(v) * k.c;
        let g = numbers(&mut self.gp, v, k.r);
        let w = k.w;
        let swinging = !k.feet[0].stance || !k.feet[1].stance;
        let q0 = k.q;
        let (dqx, dqz) = (d * k.tr[0], d * (k.tr[1] - 1.0));
        let mut dg = d / (cycle(v) * k.c);
        if v < SETTLE && swinging {
            dg = js::max(dg, SETTLE_RATE * dt);
        }
        if !(dg > 0.0) {
            return;
        }
        let (g0, d0) = (k.g, k.d);
        let mut at_ = 0.0;
        for _guard in 0..8 {
            let (mut next, mut who) = (1.0, -1i32);
            for n in 0..2 {
                let f = k.feet[n];
                let mut x = 1.0;
                if f.stance {
                    if v >= SETTLE {
                        let p = stance_phase(k, n, g0 + at_ * dg);
                        x = if p >= f.b { at_ } else { at_ + (f.b - p) / dg };
                    }
                    if d > 0.0 && (v >= WALK_RUN[0] || k.feet[1 - n].stance || k.dir[1] < OVER_AHEAD) {
                        x = js::min(x, self.over_reach(&g, k, n, w, v, g0, dg, d0, d, at_, dqx, dqz));
                    }
                    if dqx != 0.0 {
                        x = js::min(js::min(x, self.crossing(&g, k, n, v, g0, dg, d0, d, at_, dqx, dqz)), self.inward(k, n, v, dqx, at_));
                    }
                } else {
                    x = js::max(at_, (f.glo + f.len - g0) / dg);
                }
                if x < next {
                    next = x;
                    who = n as i32;
                }
            }
            if who < 0 {
                break;
            }
            at_ = next;
            let who = who as usize;
            let gg = g0 + at_ * dg;
            let dd = d0 + at_ * d;
            self.qs = [q0[0] + at_ * dqx, q0[1] + at_ * dqz];
            let q = self.qs;
            if k.feet[who].stance {
                let p = stance_phase(k, who, gg);
                let f = &mut k.feet[who];
                f.stance = false;
                f.zlo = f.e - dd - q[1];
                f.xlo = f.ex - q[0];
                f.dxlo = f.dx;
                f.glo = gg;
                f.len = 1.0 - js::min(f.b, js::max(0.0, p));
            } else {
                let (dir, wide) = (k.dir, k.wide);
                let f = &mut k.feet[who];
                f.stance = true;
                f.e = dd + land * dir[1] + q[1];
                f.ex = land * dir[0] + q[0];
                f.dx = narrowing(v) - wide;
                f.b = b;
                f.gl = gg;
                f.lands = js::or0(f.lands) + 1.0;
            }
        }
        k.g = g0 + dg;
        k.q[0] += dqx;
        k.q[1] += dqz;
    }

    /// Moves walker `k` on to the state's stride and speed, dt seconds after
    /// the last step (`Motion.step`; the page's numbers already made plain:
    /// v ≥ 0, dt ≥ 0).
    pub fn step(&mut self, k: &mut Walker, v: f64, stride: f64, travel: [f64; 2], boost: f64, dt: f64) {
        let d = stride - k.d;
        if !k.ready || !(d >= 0.0 && d < 2.0) {
            k.v = v;
            k.w = weight_of(v);
            k.r = run_of(v);
            Self::aim(k, travel, boost, None);
            self.steady(k, v, stride);
            k.ready = true;
            k.lift = if self.gaits { self.place(k, stride) } else { 0.0 };
            return;
        }
        k.v += (v - k.v) * (1.0 - (-dt / SPEED_LAG).jexp());
        k.w = toward(k.w, weight_of(k.v), WEIGHT_RATE * dt);
        k.r = toward(k.r, run_of(k.v), RUN_RATE * dt);
        Self::aim(k, travel, boost, Some(dt));
        if self.gaits {
            k.wide = self.wide_of(k.v, k);
            let kv = k.v;
            self.advance(k, kv, d, dt);
        }
        k.d = stride;
        if self.gaits {
            let p = self.place(k, stride);
            k.lift = toward(k.lift, p, LIFT_RATE * dt);
        }
    }

    /// One leg by two-bone IK (`solveLeg`); the ankle pitch it wanted.
    #[allow(clippy::too_many_arguments)]
    fn solve_leg(&self, side: usize, a_t: &mut V3, th_deg: f64, lift: f64, a: &mut Angles, free: f64) -> f64 {
        let g = self.geo(side);
        let sk = self.rig.side[side];
        let (leg, knee, foot) = (sk.leg.expect("leg"), sk.knee.expect("knee"), sk.foot.expect("foot"));
        let h = [g.hip[0], g.hip[1] + lift, g.hip[2]];
        let pole = [g.out * KNEE_POLE, 0.0, 1.0];
        let hi = (g.l1 + g.l2) * ik::REACH;
        let dist = hypot3(a_t[0] - h[0], a_t[1] - h[1], a_t[2] - h[2]);
        let ease = REACH_EASE + SWING_EASE * (1.0 - ((-3.0 * js::or0(free)) / SWING_EASE).jexp());
        if dist > hi - ease {
            let k = soft(dist, 0.0, hi, ease) / dist;
            for i in 0..3 {
                a_t[i] = h[i] + (a_t[i] - h[i]) * k;
            }
        }
        let (mid, _) = ik::two_bone(h, *a_t, g.l1, g.l2, pole);
        let u = ik::norm([a_t[0] - h[0], a_t[1] - h[1], a_t[2] - h[2]]);
        let pd = ik::dot(pole, u);
        let hinge = ik::cross(ik::norm([pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd]), u);
        let thigh = [mid[0] - h[0], mid[1] - h[1], mid[2] - h[2]];
        let joints = &self.rig.joints;
        let nl = joints[leg].dofs.len();
        ik::aim(&joints[leg], g.knee, thigh, &mut a.v[leg][..nl], Some([1.0, 0.0, 0.0]), Some(hinge));
        let rt = ik::rotation(&joints[leg], &a.v[leg]);
        let kk = ik::apply(&rt, g.knee);
        let kp = [h[0] + kk[0], h[1] + kk[1], h[2] + kk[2]];
        let nk = joints[knee].dofs.len();
        ik::aim(&joints[knee], g.shin, ik::tapply(&rt, [a_t[0] - kp[0], a_t[1] - kp[1], a_t[2] - kp[2]]), &mut a.v[knee][..nk], None, None);
        let rs = ik::mul(&rt, &ik::rotation(&joints[knee], &a.v[knee]));
        let nf = joints[foot].dofs.len();
        ik::dofs(&joints[foot], &ik::tmul(&rs, &ik::axis_turn(0, -th_deg / RAD)), &mut a.v[foot][..nf]);
        if let Some(roll) = joints[foot].dofs.get(1) {
            a.v[foot][1] = soft(a.v[foot][1], roll.lo, roll.hi, ANKLE_SPARE);
        }
        a.v[foot][ANKLE_PITCH]
    }

    fn reset(a: &mut Angles) {
        for r in a.v.iter_mut() {
            *r = [0.0; 3];
        }
        a.lift = 0.0;
    }

    fn idle(&self, s: &State, a: &mut Angles) {
        Self::reset(a);
        let breath = js::sin((2.0 * PI * s.t) / BREATH_PERIOD);
        put(a, self.rig.torso, BEND, -BREATH * breath);
        for sd in 0..2 {
            let sk = self.rig.side[sd];
            put(a, sk.arm, ABD, 4.0 + BREATH * breath);
            put(a, sk.forearm, 0, 8.0);
            put(a, sk.fingers, 0, 10.0);
        }
    }

    /// The walk and run into self.walk (`gait`), walker `k` (`own`: the
    /// state's own record, else the steady walk).
    fn gait(&mut self, s: &State, k: &Walker, own: bool) {
        let mut a = std::mem::take(&mut self.walk);
        Self::reset(&mut a);
        let (v, w, r) = (k.v, k.w, k.r);
        let sprint = smoothstep(5.0, 8.0, v);
        let allowed = self.place(k, s.stride);
        let lift = if own { k.lift } else { allowed };
        let u = foot_phase(k.g, 0, None);
        let g = self.gp;
        let mut home = 0.0f64;
        for f in &self.feet {
            home = js::max(js::max(js::max(js::max(home, f.z.abs()), f.sx.abs()), f.dx.abs()), f.lift);
        }
        let straight = js::max(smoothstep(0.0, 0.3, w), smoothstep(0.0, HOME, home));
        a.lift = lift * straight;
        for n in 0..2 {
            let sk = self.rig.side[n];
            let foot_j = sk.foot.expect("foot");
            let ankle = self.rig.joints[foot_j].dofs[ANKLE_PITCH];
            let mut f = self.feet[n];
            let near = 1.0 - smoothstep(FREE_FOOT[0], FREE_FOOT[1], f.lift);
            for pass in 0..4 {
                let p = self.solve_leg(n, &mut f.a, f.th, lift, &mut a, f.free);
                let held = soft(p, ankle.lo + 1.0, ankle.hi - 1.0, ANKLE_SPARE);
                if pass == 3 || near == 0.0 {
                    a.v[foot_j][ANKLE_PITCH] = p + (held - p) * (1.0 - near);
                    break;
                }
                f.th += (held - p) * near;
                f.a = ankle_at(f.x, f.zf, f.lift, f.th, self.geo(n).ankle[1]);
            }
            self.feet[n] = f;
            for key in [sk.leg, sk.knee, sk.foot].into_iter().flatten() {
                for d in 0..self.rig.joints[key].dofs.len() {
                    a.v[key][d] *= straight;
                }
            }
        }
        let vv = js::min(1.0, v / 2.0);
        let lead = ARM_LEAD * r;
        let tz = k.dir[1];
        let sw = 1.0 - SIDE_ARMS * (1.0 - tz.abs());
        let lean = if tz >= 0.0 { 1.0 - 0.7 * (1.0 - tz) } else { 0.3 + 0.5 * tz };
        for n in 0..2 {
            let sk = self.rig.side[n];
            let ph = TAU * ((u + 0.5 * n as f64 + lead) % 1.0);
            let c = sw * js::cos(ph);
            put(&mut a, sk.arm, FLEX, lerp(-(10.0 + 8.0 * vv) * c, -5.0 - (34.0 + 8.0 * sprint) * c, r));
            put(&mut a, sk.arm, ABD, lerp(5.0, 8.0, r));
            put(&mut a, sk.forearm, 0, lerp(20.0 - 12.0 * js::cos(ph - 0.06 * TAU), 88.0 - 14.0 * js::cos(ph - 0.06 * TAU), r));
            put(&mut a, sk.fingers, 0, lerp(25.0, 45.0, r));
        }
        let torso = self.rig.torso;
        put(&mut a, torso, TWIST, lerp(5.0, 8.0, r) * vv * (sw * js::cos(TAU * (u + lead))));
        put(&mut a, torso, SIDE, -lerp(2.5, 1.5, r) * js::cos(TAU * (u - g.beta / 2.0)));
        put(&mut a, torso, BEND, (lerp(3.0, 9.0, r) + 4.0 * sprint) * lean);
        self.walk = a;
    }

    fn air_pose(&mut self, s: &State) {
        let mut a = std::mem::take(&mut self.air);
        Self::reset(&mut a);
        let k = js::max(-1.0, js::min(1.0, js::or0(s.vy) / 7.0));
        for n in 0..2 {
            let sk = self.rig.side[n];
            put(&mut a, sk.leg, FLEX, 25.0 + 5.0 * k);
            put(&mut a, sk.knee, 0, 50.0 + 8.0 * k);
            put(&mut a, sk.arm, FLEX, 20.0 + 8.0 * k);
            put(&mut a, sk.arm, ABD, 30.0 - 8.0 * k);
            put(&mut a, sk.forearm, 0, 45.0);
            put(&mut a, sk.fingers, 0, 20.0);
        }
        put(&mut a, self.rig.torso, BEND, 6.0);
        self.air = a;
    }

    fn boost(&self, a: &mut Angles, travel: [f64; 2], b: f64) {
        if b <= 0.0 {
            return;
        }
        let (tx, tz) = (travel[0], travel[1]);
        let (ahead, behind) = (js::max(0.0, tz), js::max(0.0, -tz));
        let rg = &self.rig;
        let (torso, head) = (rg.torso, rg.head);
        let (l, r) = (rg.side[0], rg.side[1]);
        let v = at(a, torso, BEND);
        put(a, torso, BEND, lerp(v, 25.0 * tz, b));
        let v = at(a, torso, SIDE);
        put(a, torso, SIDE, lerp(v, -25.0 * tx, b));
        let v = at(a, head, PITCH);
        put(a, head, PITCH, lerp(v, 20.0 * tz, b));
        let v = at(a, r.leg, FLEX);
        put(a, r.leg, FLEX, lerp(v, -18.0 * ahead + 40.0 * behind, b));
        let v = at(a, r.knee, 0);
        put(a, r.knee, 0, lerp(v, 5.0, b));
        let v = at(a, l.leg, FLEX);
        put(a, l.leg, FLEX, lerp(v, 35.0 * tz.abs(), b));
        let v = at(a, l.knee, 0);
        put(a, l.knee, 0, lerp(v, 45.0 * tz.abs(), b));
        add(a, l.leg, ABD, 25.0 * js::max(0.0, -tx) * b);
        add(a, r.leg, ABD, 25.0 * js::max(0.0, tx) * b);
        for sk in [l, r] {
            let v = at(a, sk.arm, FLEX);
            put(a, sk.arm, FLEX, lerp(v, -30.0 * tz, b));
            let v = at(a, sk.arm, ABD);
            put(a, sk.arm, ABD, lerp(v, 20.0, b));
            let v = at(a, sk.forearm, 0);
            put(a, sk.forearm, 0, lerp(v, 30.0, b));
        }
    }

    fn support(&self, a: &Angles) -> f64 {
        let mut deepest: Option<f64> = None;
        let mut rest = 0.0;
        for n in 0..2 {
            let Some(leg) = self.legs[n] else { continue };
            let sk = self.rig.side[n];
            let h = at(a, sk.leg, FLEX) / RAD;
            let k = at(a, sk.knee, 0) / RAD;
            let foot = h - k + at(a, sk.foot, ANKLE_PITCH) / RAD;
            let knee = leg.thigh * js::cos(h);
            let ankle = knee + leg.shin * js::cos(h - k);
            let sole = |z: f64| ankle + leg.ankle * js::cos(foot) - z * js::sin(foot);
            let depth = js::max(js::max(sole(HEEL), sole(TOE)), knee + KNEE_PAD);
            if deepest.is_none_or(|dp| depth > dp) {
                deepest = Some(depth);
                rest = leg.thigh + leg.shin + leg.ankle;
            }
        }
        match deepest {
            None => 0.0,
            Some(d) => js::min(0.0, d - rest),
        }
    }

    fn face(&self, a: &mut Angles, ly: f64, lp: f64) {
        let lp = js::max(-85.0, js::min(85.0, lp));
        let j = &self.rig.joints;
        let mut parent: M3 = ik::ID;
        if let Some(t) = self.rig.torso {
            parent = ik::rotation(&j[t], &a.v[t]);
        }
        if let Some(nk) = self.rig.neck {
            parent = ik::mul(&parent, &ik::rotation(&j[nk], &a.v[nk]));
        }
        let want = ik::mul(&ik::axis_turn(1, ly / RAD), &ik::axis_turn(0, -lp / RAD));
        if let Some(hd) = self.rig.head {
            let n = j[hd].dofs.len();
            ik::dofs(&j[hd], &ik::tmul(&parent, &want), &mut a.v[hd][..n]);
        }
    }

    fn limp_of(s: &State, part: usize) -> f64 {
        if ((s.limp as i32) >> (part & 31)) & 1 != 0 {
            match &s.limp_for {
                Some(lf) => smoothstep(0.0, LIMP_S, js::or0(lf.get(part).copied().unwrap_or(f64::NAN))),
                None => 1.0,
            }
        } else {
            0.0
        }
    }

    fn slacken(&self, a: &mut Angles, s: &State, w_down: f64) {
        if s.limp == 0 && !s.dead {
            return;
        }
        for &(j, part, kind) in &self.slack {
            let slack = slack_of(kind).unwrap_or_default();
            let w = if s.dead && dead_limp(kind) { 1.0 } else { Self::limp_of(s, part) };
            if !(w > 0.0) {
                continue;
            }
            let mut t = slack;
            if kind == Kind::Waist {
                t[BEND] = lerp(slack[BEND], 30.0, w_down);
            }
            if kind == Kind::Shoulder {
                t[FLEX] += at(a, self.rig.torso, BEND) * w_down;
            }
            for k in 0..self.rig.joints[j].dofs.len() {
                a.v[j][k] = lerp(a.v[j][k], t[k], w);
            }
        }
    }

    fn breathe(&self, a: &mut Angles, b: [f64; 4], hi: f64) {
        let (depth, sag, gasp, w) = (clamp01(b[1]), clamp01(b[2]), clamp01(b[3]), inhaled(b));
        if let Some(t) = self.rig.torso {
            let cur = a.v[t][BEND];
            let swing = BREATH_PITCH * depth;
            let forward = js::min(SAG_BOW * sag + GASP_BEND * gasp, js::max(0.0, hi - WAIST_SPARE - swing - cur));
            a.v[t][BEND] = cur + forward - swing * (2.0 * w - 1.0);
        }
        for n in 0..2 {
            add(a, self.rig.side[n].arm, ABD, BREATH_ABD * depth * w - SAG_ABD * sag);
        }
    }

    fn shiver_in(&self, a: &mut Angles, x: f64, t: f64) {
        let q = |k: f64| js::sin(TAU * SHIVER_HZ * k * t + k * 1.7) * 0.6 + js::sin(TAU * SHIVER_HZ * 1.43 * k * t) * 0.4;
        let rg = &self.rig;
        add(a, rg.torso, BEND, SHIVER_HUNCH * x + SHIVER_DEG * x * q(1.0));
        add(a, rg.torso, SIDE, SHIVER_DEG * 0.6 * x * q(1.13));
        add(a, rg.neck, PITCH, SHIVER_DEG * 0.8 * x * q(0.91));
        for n in 0..2 {
            add(a, rg.side[n].arm, ABD, -SHIVER_HUG * x + SHIVER_DEG * x * q(if n == 0 { 1.07 } else { 0.97 }));
        }
    }

    /// Joint angles for state `s` into `a` (`Motion.angles`, all but the
    /// posture layer), walker `k` (the state's record, stepped) or none.
    pub fn angles(&mut self, s: &State, k: Option<&Walker>, a: &mut Angles) {
        let walker = if self.gaits {
            match k {
                Some(k) if k.ready => Some((*k, true)),
                _ => {
                    let mut t = self.temp;
                    let v = js::max(0.0, js::or0(s.speed));
                    t.v = v;
                    t.w = weight_of(v);
                    t.r = run_of(v);
                    Self::aim(&mut t, s.travel, s.boost, None);
                    self.steady(&mut t, v, s.stride);
                    self.temp = t;
                    Some((t, false))
                }
            }
        } else {
            None
        };
        let w_walk = walker.map_or(0.0, |(k, _)| k.w);
        let (w_air, w_boost) = (s.air, s.boost);
        self.idle(s, a);
        if let Some((k, own)) = walker {
            self.gait(s, &k, own);
        }
        if w_air > 0.0 {
            self.air_pose(s);
        }
        for j in 0..self.rig.joints.len() {
            let leg = self.leg_keys[j];
            for k in 0..self.rig.joints[j].dofs.len() {
                if self.gaits {
                    a.v[j][k] = if leg { self.walk.v[j][k] } else { lerp(a.v[j][k], self.walk.v[j][k], w_walk) };
                }
                if w_air > 0.0 {
                    a.v[j][k] = lerp(a.v[j][k], self.air.v[j][k], w_air);
                }
            }
        }
        self.boost(a, s.travel, w_boost);
        let mut lame = [false, false];
        for n in 0..2 {
            if !s.lame_leg[n] || s.lame_leg[1 - n] {
                continue;
            }
            let sk = self.rig.side[n];
            lame[n] = true;
            let v = at(a, sk.leg, FLEX);
            put(a, sk.leg, FLEX, LAME_FLEX + 0.5 * v);
            let v = at(a, sk.knee, 0);
            put(a, sk.knee, 0, LAME_KNEE + 0.4 * v);
            add(a, self.rig.torso, SIDE, if n == 0 { -LAME_LEAN } else { LAME_LEAN });
        }
        let posing = s.posing;
        let w_down = if s.down && !posing { smoothstep(0.0, DOWN_S, js::or0(s.down_for)) } else { 0.0 };
        if w_down > 0.0 {
            for j in 0..self.rig.joints.len() {
                if let Some(d) = self.down[j] {
                    for k in 0..self.rig.joints[j].dofs.len() {
                        a.v[j][k] = lerp(a.v[j][k], d[k], w_down);
                    }
                }
            }
        }
        let to_level = js::max(js::max(w_air, w_boost), w_down);
        for n in 0..2 {
            let sk = self.rig.side[n];
            let Some(fj) = sk.foot else { continue };
            let level = (at(a, sk.knee, 0) - at(a, sk.leg, FLEX)) * (1.0 - 0.5 * w_air);
            let w = if lame[n] { 1.0 } else { to_level };
            a.v[fj][ANKLE_PITCH] = lerp(a.v[fj][ANKLE_PITCH], level, w);
            for k in 1..self.rig.joints[fj].dofs.len() {
                a.v[fj][k] *= 1.0 - w;
            }
            if w_down > 0.0 {
                let d = self.rig.joints[fj].dofs[ANKLE_PITCH];
                a.v[fj][ANKLE_PITCH] = lerp(js::min(d.hi, js::max(d.lo, a.v[fj][ANKLE_PITCH])), DOWN_FOOT, w_down * w_down * w_down);
            }
        }
        let (ly, lp) = (s.look_yaw * RAD, s.look_pitch * RAD);
        let waist = if s.look_waist.is_finite() { s.look_waist } else { 0.3 };
        let rg_torso = self.rig.torso;
        let rg_neck = self.rig.neck;
        add(a, rg_neck, YAW, 0.2 * ly);
        add(a, rg_torso, TWIST, waist * ly);
        add(a, rg_neck, PITCH, 0.2 * lp);
        add(a, rg_torso, BEND, -0.2 * lp);
        let breath = s.breath;
        if let Some(b) = breath {
            let hi = rg_torso.map_or(0.0, |t| self.rig.joints[t].dofs[BEND].hi);
            self.breathe(a, b, hi);
        }
        if s.shiver > 0.0 && !s.dead {
            self.shiver_in(a, clamp01(s.shiver), js::or0(s.t));
        }
        self.slacken(a, s, w_down);
        self.rig.clamp(a);
        let head_limp = self.rig.head_part.map_or(0.0, |h| Self::limp_of(s, h));
        if let Some(hd) = self.rig.head {
            if !s.dead && head_limp < 1.0 {
                self.face(a, ly, match breath {
                    Some(b) => lp - GASP_HEAD * clamp01(b[3]),
                    None => lp,
                });
                if head_limp > 0.0 {
                    let sl = slack_of(Kind::Head).unwrap_or_default();
                    for k in 0..self.rig.joints[hd].dofs.len() {
                        a.v[hd][k] = lerp(a.v[hd][k], sl[k], head_limp);
                    }
                }
            }
        }
        self.rig.clamp(a);
        a.lift = if self.gaits && w_air < 1.0 { (1.0 - w_air) * self.walk.lift } else { 0.0 };
        a.speed = walker.map_or(0.0, |(k, _)| k.v);
        if w_down > 0.0 {
            let floor = self.support(a);
            a.lift = js::max(floor, lerp(a.lift, floor, js::min(1.0, 4.0 * w_down)));
        }
        let drop = js::or0(s.crouch) + breath.map_or(0.0, |b| heave_of(b, (1.0 - w_air) * (1.0 - w_boost)));
        if drop > 0.0 && !posing && !(w_down > 0.0) {
            let l = a.lift - drop;
            self.crouch(a, l, false);
        }
        a.pitch = 0.0;
        a.roll = 0.0;
    }

    /// The angle set lowered to `lift`, each leg solved again with its toe
    /// tip held (`Motion.crouch`).
    pub fn crouch(&self, a: &mut Angles, lift: f64, unclamped: bool) {
        if !self.gaits || !(lift < a.lift) {
            return;
        }
        let j = &self.rig.joints;
        for n in 0..2 {
            let g = self.geo(n);
            let sk = self.rig.side[n];
            let (leg, knee, foot) = (sk.leg.expect("leg"), sk.knee.expect("knee"), sk.foot.expect("foot"));
            let ankle = j[foot].dofs[ANKLE_PITCH];
            let toe_of = |a: &Angles, lift: f64| -> (V3, V3, f64) {
                let rt = ik::rotation(&j[leg], &a.v[leg]);
                let rs = ik::mul(&rt, &ik::rotation(&j[knee], &a.v[knee]));
                let rf = ik::mul(&rs, &ik::rotation(&j[foot], &a.v[foot]));
                let (k, sh, to) = (ik::apply(&rt, g.knee), ik::apply(&rs, g.shin), ik::apply(&rf, [0.0, -g.ankle[1], TOE]));
                let mut aa = [0.0; 3];
                for i in 0..3 {
                    aa[i] = g.hip[i] + (if i == 1 { lift } else { 0.0 }) + k[i] + sh[i];
                }
                let toe = [aa[0] + to[0], aa[1] + to[1], aa[2] + to[2]];
                let fwd = ik::apply(&rf, [0.0, 0.0, 1.0]);
                (aa, toe, fwd[1].jatan2(hypot(fwd[0], fwd[2])) * RAD)
            };
            let (_, was_toe, was_th) = toe_of(a, a.lift);
            let sole = [0.0, -g.ankle[1], TOE];
            let mut corr = [0.0; 3];
            let mut th = was_th;
            for _pass in 0..6 {
                let off = ik::apply(&ik::axis_turn(0, -th / RAD), sole);
                let mut target = [was_toe[0] - off[0] + corr[0], was_toe[1] - off[1] + corr[1], was_toe[2] - off[2] + corr[2]];
                let p = self.solve_leg(n, &mut target, th, lift, a, f64::NAN);
                let (_, now_toe, _) = toe_of(a, lift);
                let over = p - (ankle.hi - 1.0);
                let e = [was_toe[0] - now_toe[0], was_toe[1] - now_toe[1], was_toe[2] - now_toe[2]];
                if over <= 0.0 && hypot3(e[0], e[1], e[2]) < 1e-4 {
                    break;
                }
                if over > 0.0 {
                    th -= over;
                }
                for i in 0..3 {
                    corr[i] += e[i];
                }
            }
            if !unclamped {
                for key in [leg, knee, foot] {
                    for (i, d) in j[key].dofs.iter().enumerate() {
                        a.v[key][i] = js::min(d.hi, js::max(d.lo, a.v[key][i]));
                    }
                }
            }
        }
        a.lift = lift;
    }
}

fn inhaled(b: [f64; 4]) -> f64 {
    0.5 - 0.5 * js::cos(TAU * js::or0(b[0]))
}
fn heave_of(b: [f64; 4], free: f64) -> f64 {
    HEAVE * clamp01((clamp01(b[1]) - HEAVE_FROM) / (1.0 - HEAVE_FROM)) * (1.0 - inhaled(b)) * free
}

impl State {
    /// A body standing at rest at time `t` (what motion.js reads of a
    /// plain `{ speed: 0, stride: 0, air: 0, boost: 0, t }`: no look, no
    /// travel given, no shiver (NaN, as `undefined` is)).
    pub fn rest(t: f64) -> State {
        State {
            speed: 0.0,
            stride: 0.0,
            air: 0.0,
            boost: 0.0,
            travel: [0.0, 1.0],
            t,
            vy: 0.0,
            lame_leg: [false, false],
            down: false,
            down_for: 0.0,
            look_yaw: 0.0,
            look_pitch: 0.0,
            look_waist: f64::NAN,
            breath: None,
            shiver: f64::NAN,
            limp: 0,
            limp_for: None,
            dead: false,
            crouch: 0.0,
            posing: false,
        }
    }
}

impl Motion {
    /// What the swing's posing keeps for this rig (attack.rs's cache, with
    /// the foot's sole as Rig.pose of the rest stance gives it), made once.
    pub fn attack(&mut self) -> &mut crate::attack::Cache {
        if self.attack.is_none() {
            let mut c = crate::attack::Cache::new(&self.rig);
            let mut a = self.rig.zero();
            self.angles(&State::rest(0.0), None, &mut a);
            self.rig.clamp(&mut a);
            let mut bones = vec![];
            self.rig.matrices(&crate::rig::Root::default(), &a, &mut bones);
            c.set_sole(&bones);
            let mut t1 = self.rig.zero();
            self.angles(&State::rest(1.0), None, &mut t1);
            let mut t0 = self.rig.zero();
            self.angles(&State::rest(0.0), None, &mut t0);
            c.stances = std::rc::Rc::new(crate::attack::Stances { t0, t1 });
            self.attack = Some(Box::new(c));
        }
        self.attack.as_mut().unwrap()
    }
}
