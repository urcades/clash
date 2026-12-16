//! Move (game/client/movement.js): the movement constants (`Move.C`, set
//! by the tuning frame), the burden, the dash's rule, friction, shoves,
//! grip and the solid bodies' parting. Line for line. The player's own
//! step (Move.step, advance: the keys' body) is not here: the host's
//! player is a ghost that no key moves.

use clash_core::js::{self, JsF64};

const UNITS: f64 = 40.0;
const fn u(x: f64) -> f64 {
    x / UNITS
}

/// `Move.C`: Source's defaults, some set by the tuning frame (applyTuning).
#[derive(Debug, Clone)]
#[allow(non_snake_case)]
pub struct C {
    pub TICK: f64,
    pub sv_gravity: f64,
    pub sv_friction: f64,
    pub sv_stopspeed: f64,
    pub sv_accelerate: f64,
    pub sv_airaccelerate: f64,
    pub AIR_WISH_CAP: f64,
    pub sv_maxspeed: f64,
    pub WALK: f64,
    pub JUMP_HEIGHT: f64,
    pub STEP: f64,
    pub sv_maxvelocity: f64,
    pub HEIGHT: f64,
    pub EYE: f64,
    pub GROUND_PROBE: f64,
    pub NON_GROUND_VY: f64,
    pub TAP_MS: f64,
    pub TAP_HOLD: f64,
    pub BOOST_SPEED: f64,
    pub BOOST_MS: f64,
    pub BOOST_EXIT: f64,
    pub BOOST_COOLDOWN: f64,
    pub ICE_GRIP: f64,
    pub WET_GRIP: f64,
    pub OIL_GRIP: f64,
    pub SNOW_GRIP: f64,
    pub PUSH_DRAG: f64,
    pub JUMP_SPEED: f64,
}

impl Default for C {
    fn default() -> C {
        let mut c = C {
            TICK: 0.015,
            sv_gravity: u(1100.0),
            sv_friction: 4.0,
            sv_stopspeed: u(100.0),
            sv_accelerate: 10.0,
            sv_airaccelerate: 100.0,
            AIR_WISH_CAP: u(30.0),
            sv_maxspeed: u(320.0),
            WALK: 0.35,
            JUMP_HEIGHT: u(48.0),
            STEP: 0.3,
            sv_maxvelocity: u(3500.0),
            HEIGHT: u(72.0),
            EYE: 1.62,
            GROUND_PROBE: u(2.0),
            NON_GROUND_VY: u(140.0),
            TAP_MS: 250.0,
            TAP_HOLD: 220.0,
            BOOST_SPEED: 12.5,
            BOOST_MS: 200.0,
            BOOST_EXIT: 6.0,
            BOOST_COOLDOWN: 0.0,
            ICE_GRIP: 0.15,
            WET_GRIP: 0.6,
            OIL_GRIP: 0.3,
            SNOW_GRIP: 0.4,
            PUSH_DRAG: 3.0,
            JUMP_SPEED: 0.0,
        };
        c.JUMP_SPEED = (2.0 * c.sv_gravity * c.JUMP_HEIGHT).sqrt();
        c
    }
}

impl C {
    /// Set one of the tunable fields (any other key is ignored), and the jump's speed with it.
    pub fn apply_tuning(&mut self, key: &str, value: f64) {
        let f = match key {
            "sv_gravity" => &mut self.sv_gravity,
            "sv_maxspeed" => &mut self.sv_maxspeed,
            "sv_accelerate" => &mut self.sv_accelerate,
            "sv_airaccelerate" => &mut self.sv_airaccelerate,
            "sv_friction" => &mut self.sv_friction,
            "sv_stopspeed" => &mut self.sv_stopspeed,
            "JUMP_HEIGHT" => &mut self.JUMP_HEIGHT,
            "STEP" => &mut self.STEP,
            "BOOST_SPEED" => &mut self.BOOST_SPEED,
            "BOOST_MS" => &mut self.BOOST_MS,
            "BOOST_EXIT" => &mut self.BOOST_EXIT,
            "BOOST_COOLDOWN" => &mut self.BOOST_COOLDOWN,
            "TAP_MS" => &mut self.TAP_MS,
            "ICE_GRIP" => &mut self.ICE_GRIP,
            "WET_GRIP" => &mut self.WET_GRIP,
            "SNOW_GRIP" => &mut self.SNOW_GRIP,
            "OIL_GRIP" => &mut self.OIL_GRIP,
            "PUSH_DRAG" => &mut self.PUSH_DRAG,
            _ => return,
        };
        *f = value;
        self.JUMP_SPEED = (2.0 * self.sv_gravity * self.JUMP_HEIGHT).sqrt();
    }

    /// The dash's speed for a `boostScale` (None: 1).
    pub fn dash_speed(&self, boost_scale: Option<f64>) -> f64 {
        self.BOOST_SPEED * scale(boost_scale)
    }
    pub fn dash_left(&self, elapsed: f64, dt: f64) -> f64 {
        dt.max(0.0).min(((self.BOOST_MS - elapsed) / 1000.0).max(0.0))
    }
    pub fn dash_over(&self, elapsed: f64) -> bool {
        elapsed >= self.BOOST_MS - 1e-6
    }
    pub fn dash_exit(&self, speed: f64, prior: f64) -> f64 {
        speed.min(prior.max(self.BOOST_EXIT))
    }

    /// `friction(s, dt, stop)` on velocity `v`; `stop` None: sv_stopspeed.
    pub fn friction(&self, v: &mut [f64; 3], dt: f64, stop: Option<f64>) {
        let stop = stop.unwrap_or(self.sv_stopspeed);
        let speed = js::hypot(v[0], v[2]);
        if speed < 0.1 / UNITS {
            return;
        }
        let control = if speed < stop { stop } else { speed };
        let drop = control * self.sv_friction * dt;
        let k = (speed - drop).max(0.0) / speed;
        v[0] *= k;
        v[2] *= k;
    }

    /// The feet's hold on what they stand on (a material's name, or None).
    pub fn grip(&self, name: Option<&str>, wet: f64, packed: f64, slick: f64) -> f64 {
        let c01 = |x: f64| x.clamp(0.0, 1.0).max(0.0).min(1.0);
        if name == Some("ice") {
            return 0f64.max(1f64.min(self.ICE_GRIP));
        }
        let fin = |x: f64| if x.is_nan() { 0.0 } else { x };
        let (w, k, o) = (c01(fin(wet)), c01(fin(packed)), c01(fin(slick)));
        let mut hold = if w > 0.0 { 1.0 - w * (1.0 - 0f64.max(1f64.min(self.WET_GRIP))) } else { 1.0 };
        if o > 0.0 {
            hold = hold.min(1.0 - o * (1.0 - 0f64.max(1f64.min(self.OIL_GRIP))));
        }
        if k > 0.0 { hold * (1.0 - k * (1.0 - 0f64.max(1f64.min(self.SNOW_GRIP)))) } else { hold }
    }

    /// shoveStep(s, dt, hold, air) → [dx, dz] (m), the shove slowed for it; None when none is left.
    pub fn shove_step(&self, shove: &mut Option<[f64; 2]>, dt: f64, hold: f64, air: bool) -> Option<[f64; 2]> {
        let v = (*shove)?;
        let n = js::hypot(v[0], v[1]);
        if !(n >= 1e-3) {
            *shove = None;
            return None;
        }
        let a = if air { 0.0 } else { self.PUSH_DRAG.max(0.0) * hold.clamp(0.0, 1.0).max(0.0).min(1.0) };
        let drop = a * dt;
        let left = (n - drop).max(0.0);
        let travel = if left > 0.0 { (n + left) / 2.0 * dt } else { n * n / (2.0 * a) };
        *shove = if left > 0.0 { Some([v[0] / n * left, v[1] / n * left]) } else { None };
        Some([v[0] / n * travel, v[1] / n * travel])
    }
}

/// shove(s, v): `v` added to what carries `s` now.
pub fn shove(s: &mut Option<[f64; 2]>, v: [f64; 2]) {
    if !v[0].is_finite() || !v[1].is_finite() {
        return;
    }
    let had = s.unwrap_or([0.0, 0.0]);
    *s = Some([had[0] + v[0], had[1] + v[1]]);
}

/// an optional scale (boostScale, jumpScale): a number at or above 0, else 1
pub fn scale(k: Option<f64>) -> f64 {
    match k {
        Some(v) if v >= 0.0 => v,
        _ => 1.0,
    }
}

pub const DEFAULT_BODY_G: f64 = 76705.0;
pub const BODY_BURDEN: f64 = 0.05;
pub const LEG_DRIVE: f64 = 0.15;
pub const BODY_RADIUS: f64 = 0.25;

struct Rule {
    power: f64,
    least: f64,
    most: f64,
}
const STEP: Rule = Rule { power: 0.3, least: 0.65, most: 1.25 };
const DASH: Rule = Rule { power: 0.6, least: 0.55, most: 1.5 };

/// A body's figures, as Move reads them (the `figures` frame's weight,
/// speed and muscle; None: not given).
#[derive(Debug, Clone, Copy, Default)]
pub struct Body {
    pub weight: Option<f64>,
    pub speed: Option<f64>,
    pub muscle: Option<f64>,
}

fn pos(v: Option<f64>) -> Option<f64> {
    v.filter(|x| *x > 0.0)
}

fn is_default_body(b: Option<&Body>) -> bool {
    let Some(b) = b else { return true };
    (pos(b.weight).is_none() || b.weight == Some(DEFAULT_BODY_G)) && (pos(b.speed).is_none() || b.speed == Some(1000.0)) && (pos(b.muscle).is_none() || b.muscle == Some(1000.0))
}

pub fn pace(body: Option<&Body>) -> f64 {
    if is_default_body(body) {
        return 1.0;
    }
    let b = body.unwrap();
    let speed = pos(b.speed).map_or(1.0, |v| v / 1000.0);
    let muscle = pos(b.muscle).map_or(1.0, |v| v / 1000.0);
    speed * (muscle).jpow(LEG_DRIVE)
}

/// The burden on the feet: { step, dash, dashCost }.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Burden {
    pub step: f64,
    pub dash: f64,
    pub dash_cost: f64,
}
pub const UNBURDENED: Burden = Burden { step: 1.0, dash: 1.0, dash_cost: 1.0 };

pub fn burden(grams: Option<f64>, ref_grams: Option<f64>, body: Option<&Body>) -> Burden {
    let (Some(grams), Some(rg)) = (grams.filter(|g| g.is_finite()), ref_grams.filter(|r| *r > 0.0)) else { return UNBURDENED };
    let own = if is_default_body(body) || pos(body.unwrap().weight).is_none() { 0.0 } else { (body.unwrap().weight.unwrap() - DEFAULT_BODY_G) * BODY_BURDEN };
    let g = (grams + own).max(0.0);
    let by = |b: &Rule| if g <= 0.0 { b.most } else { b.most.min(b.least.max((rg / g).jpow(b.power))) };
    let step = by(&STEP);
    let k = pace(body);
    Burden { step: step * k, dash: by(&DASH) * k, dash_cost: 1.0 / step }
}

/// Another body as the world sees it (Move.blocks).
pub fn blocks(p: [f64; 3], height: f64, other: Option<([f64; 3], f64)>) -> bool {
    let Some((op, top)) = other else { return false };
    let (dx, dz, r) = (p[0] - op[0], p[2] - op[2], 2.0 * BODY_RADIUS);
    if dx * dx + dz * dz >= r * r {
        return false;
    }
    p[1] < op[1] + top && p[1] + height > op[1]
}

const EASE: f64 = 1.5;
const PART_JUMP: f64 = 4.0;

fn near(x0: f64, z0: f64, x1: f64, z1: f64) -> f64 {
    let (ex, ez) = (x1 - x0, z1 - z0);
    let l2 = ex * ex + ez * ez;
    let t = if l2 > 0.0 { 0f64.max(1f64.min(-(x0 * ex + z0 * ez) / l2)) } else { 0.0 };
    js::hypot(x0 + ex * t, z0 + ez * t)
}

/// A body for [`part`]: feet `p` (moved in place), radius, height, its
/// heft (worked out when first needed), whether this page moves it, its
/// feet when last parted, and whether a place fits it.
pub struct Solid<'a> {
    pub p: [f64; 3],
    pub r: f64,
    pub h: f64,
    pub heft: Heft<'a>,
    pub moves: bool,
    pub was: Option<[f64; 3]>,
    pub fits: Option<Box<dyn Fn([f64; 3]) -> bool + 'a>>,
}

pub enum Heft<'a> {
    Known(f64),
    Later(Box<dyn FnOnce() -> f64 + 'a>),
}

impl Heft<'_> {
    fn get(&mut self) -> f64 {
        if let Heft::Later(_) = self {
            let Heft::Later(f) = std::mem::replace(self, Heft::Known(0.0)) else { unreachable!() };
            *self = Heft::Known(f());
        }
        let Heft::Known(v) = *self else { unreachable!() };
        let v = if v.is_nan() { 0.0 } else { v };
        1e-6f64.max(v)
    }
}

/// Every body solid to every other (Move.part); `ease`, `jump`: None for the defaults.
pub fn part(list: &mut [Solid], dt: f64, ease: Option<f64>, jump: Option<f64>) -> bool {
    let ease = ease.filter(|v| v.is_finite()).unwrap_or(EASE);
    let jump = jump.filter(|v| v.is_finite()).unwrap_or(PART_JUMP);
    let steady = |b: &Solid| b.was.is_some_and(|w| js::hypot(b.p[0] - w[0], b.p[2] - w[2]) < jump);
    let mut moved = false;
    for _pass in 0..4 {
        let mut any = false;
        for i in 0..list.len() {
            for j in (i + 1)..list.len() {
                let (l, r) = list.split_at_mut(j);
                let (a, b) = (&mut l[i], &mut r[0]);
                if !(a.p[1] < b.p[1] + b.h && a.p[1] + a.h > b.p[1]) {
                    continue;
                }
                let rr = a.r + b.r;
                let (dx, dz) = (b.p[0] - a.p[0], b.p[2] - a.p[2]);
                let d = js::hypot(dx, dz);
                let known = steady(a) && steady(b);
                let (wx, wz) = if known { (b.was.unwrap()[0] - a.was.unwrap()[0], b.was.unwrap()[2] - a.was.unwrap()[2]) } else { (0.0, 0.0) };
                let w = js::hypot(wx, wz);
                let crossed = w > 1e-6 && (d < 1e-6 || wx * dx + wz * dz < 0.0) && near(wx, wz, dx, dz) < rr;
                if !crossed && d >= rr - 1e-9 {
                    continue;
                }
                let (ux, uz) = if crossed {
                    (wx / w, wz / w)
                } else if d > 1e-6 {
                    (dx / d, dz / d)
                } else {
                    (1.0, 0.0)
                };
                let depth = rr - (dx * ux + dz * uz);
                let before = if known { 0f64.max(rr - w) } else { depth };
                let fix = depth - 0f64.max(before - ease * dt.max(0.0));
                if !(fix > 1e-9) {
                    continue;
                }
                let (sa, sb) = (a.heft.get(), b.heft.get());
                let mut ka = if !a.moves { 0.0 } else { sb };
                let mut kb = if !b.moves { 0.0 } else { sa };
                for _t in 0..3 {
                    let tot = ka + kb;
                    if !(tot > 0.0) {
                        break;
                    }
                    let (ma, mb) = (fix * ka / tot, fix * kb / tot);
                    let pa = [a.p[0] - ux * ma, a.p[1], a.p[2] - uz * ma];
                    let pb = [b.p[0] + ux * mb, b.p[1], b.p[2] + uz * mb];
                    let ok_a = ka == 0.0 || a.fits.as_ref().is_none_or(|f| f(pa));
                    let ok_b = kb == 0.0 || b.fits.as_ref().is_none_or(|f| f(pb));
                    if ok_a && ok_b {
                        a.p[0] = pa[0];
                        a.p[2] = pa[2];
                        b.p[0] = pb[0];
                        b.p[2] = pb[2];
                        any = true;
                        moved = true;
                        break;
                    }
                    if !ok_a {
                        ka = 0.0;
                    }
                    if !ok_b {
                        kb = 0.0;
                    }
                }
            }
        }
        if !any {
            break;
        }
    }
    moved
}

/// A body's heft against another's (Move.heft): None fields as not given.
pub fn heft(kg: Option<f64>, legs: Option<f64>, muscle: Option<f64>, footing: Option<f64>) -> f64 {
    let kg = pos(kg).unwrap_or(DEFAULT_BODY_G / 1000.0);
    let legs = legs.filter(|v| v.is_finite()).unwrap_or(2.0);
    let drive = if legs >= 2.0 {
        1.0
    } else if legs >= 1.0 {
        0.5
    } else {
        0.2
    };
    let muscle = pos(muscle).map_or(1.0, |v| v / 1000.0);
    let hold = footing.filter(|v| v.is_finite()).map_or(1.0, |f| 0.05f64.max(1f64.min(f)));
    kg * drive * muscle.sqrt() * hold
}

/// A body's radius (m) from its build.
pub fn body_radius(weight_g: Option<f64>, radius: f64) -> f64 {
    let k = pos(weight_g).map_or(1.0, |w| (w / DEFAULT_BODY_G).sqrt());
    radius * 0.85f64.max(1.2f64.min(k))
}
