//! Wind (game/client/wind.js): each body's store of breath. Line for line.

use clash_core::js;

#[derive(Debug, Clone)]
pub struct Knobs {
    pub dash: f64,
    pub light: f64,
    pub heavy: f64,
    pub charge: f64,
    pub jump: f64,
    pub hold_per_s: f64,
    pub run_per_s: f64,
    pub block: f64,
    pub regen_per_s: f64,
    pub guard_regen: f64,
    pub rest_ms: f64,
    pub fresh: f64,
    pub gasp_ms: f64,
    pub dash_floor: f64,
    pub force_floor: f64,
    pub windup: f64,
    pub guard_floor: f64,
    pub raise: f64,
    pub jump_floor: f64,
    pub lung_gain: f64,
    pub lungs_floor: f64,
    pub rib: f64,
    pub ribs_floor: f64,
    pub clone_rest: f64,
    pub clone_ready: f64,
    pub show: bool,
    pub swim_per_s: f64,
    pub under_per_s: f64,
    pub smoke_per_s: f64,
    pub flame_per_s: f64,
}

impl Default for Knobs {
    fn default() -> Knobs {
        Knobs {
            dash: 180.0, light: 70.0, heavy: 140.0, charge: 100.0, jump: 60.0,
            hold_per_s: 40.0, run_per_s: 35.0, block: 320.0, regen_per_s: 160.0, guard_regen: 0.4,
            rest_ms: 1400.0, fresh: 500.0, gasp_ms: 1000.0,
            dash_floor: 0.5, force_floor: 0.6, windup: 1.4, guard_floor: 0.6, raise: 1.4, jump_floor: 0.6,
            lung_gain: 25.0, lungs_floor: 0.15, rib: 0.08, ribs_floor: 0.4, clone_rest: 250.0, clone_ready: 700.0, show: false,
            swim_per_s: 30.0, under_per_s: 70.0, smoke_per_s: 25.0, flame_per_s: 60.0,
        }
    }
}

impl Knobs {
    /// Whether `key` was a wind knob (its tuning `value` put on the knobs).
    pub fn knob(&mut self, key: &str, value: f64) -> bool {
        if key == "wind.show" {
            self.show = value > 0.0;
            return true;
        }
        let (slot, per): (&mut f64, f64) = match key {
            "wind.dash" => (&mut self.dash, 1.0),
            "wind.light" => (&mut self.light, 1.0),
            "wind.heavy" => (&mut self.heavy, 1.0),
            "wind.charge" => (&mut self.charge, 1.0),
            "wind.jump" => (&mut self.jump, 1.0),
            "wind.hold_per_s" => (&mut self.hold_per_s, 1000.0),
            "wind.run_per_s" => (&mut self.run_per_s, 1000.0),
            "wind.block" => (&mut self.block, 1.0),
            "wind.regen_per_s" => (&mut self.regen_per_s, 1000.0),
            "wind.guard_regen_pm" => (&mut self.guard_regen, 1000.0),
            "wind.rest_ms" => (&mut self.rest_ms, 1000.0),
            "wind.fresh_pm" => (&mut self.fresh, 1.0),
            "wind.gasp_ms" => (&mut self.gasp_ms, 1000.0),
            "wind.dash_floor_pm" => (&mut self.dash_floor, 1000.0),
            "wind.force_floor_pm" => (&mut self.force_floor, 1000.0),
            "wind.windup_pm" => (&mut self.windup, 1000.0),
            "wind.guard_floor_pm" => (&mut self.guard_floor, 1000.0),
            "wind.raise_pm" => (&mut self.raise, 1000.0),
            "wind.jump_floor_pm" => (&mut self.jump_floor, 1000.0),
            "wind.lung_gain" => (&mut self.lung_gain, 1.0),
            "wind.lungs_floor_pm" => (&mut self.lungs_floor, 1000.0),
            "wind.rib_pm" => (&mut self.rib, 1000.0),
            "wind.ribs_floor_pm" => (&mut self.ribs_floor, 1000.0),
            "wind.clone_rest" => (&mut self.clone_rest, 1.0),
            "wind.clone_ready" => (&mut self.clone_ready, 1.0),
            "wind.swim_per_s" => (&mut self.swim_per_s, 1000.0),
            "wind.under_per_s" => (&mut self.under_per_s, 1000.0),
            "wind.smoke_per_s" => (&mut self.smoke_per_s, 1000.0),
            "wind.flame_per_s" => (&mut self.flame_per_s, 1000.0),
            _ => return false,
        };
        let v = value / per;
        if v.is_finite() {
            *slot = js::max(0.0, v);
        }
        true
    }
}

pub const WHOLE: f64 = 1000.0;

#[derive(Debug, Clone, Default)]
pub struct Breath {
    pub phase: f64,
    pub effort: f64,
    pub sag: f64,
    pub gasp_u: f64,
    pub heard: u8,
}

#[derive(Debug, Clone)]
pub struct Wind {
    pub wind: f64,
    pub capacity: f64,
    pub rest_until: f64,
    pub gasp_until: f64,
    pub gasp_due: bool,
    pub breath: Breath,
    pub endurance: Option<f64>,
    pub tireless: bool,
    pub ribs: Option<f64>,
}

impl Default for Wind {
    fn default() -> Wind {
        Wind { wind: WHOLE, capacity: WHOLE, rest_until: 0.0, gasp_until: 0.0, gasp_due: false, breath: Breath::default(), endurance: None, tireless: false, ribs: None }
    }
}

/// The breath as Motion.angles reads it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BreathOut {
    pub phase: f64,
    pub depth: f64,
    pub sag: f64,
    pub gasp: f64,
}

/// What the body is doing, for [`step`].
#[derive(Debug, Clone, Default)]
pub struct Doing {
    pub running: bool,
    pub air: bool,
    pub dashing: bool,
    pub holding: bool,
    pub swinging: bool,
    pub guarding: bool,
    pub swimming: bool,
    pub under: bool,
    pub smoky: bool,
    pub aflame: bool,
    /// Cold.windOf's (drain a second, regen ×)
    pub chill: Option<(f64, f64)>,
}

pub fn reset(w: &mut Wind) {
    let (e, t, r) = (w.endurance, w.tireless, w.ribs);
    *w = Wind::default();
    w.endurance = e;
    w.tireless = t;
    w.ribs = r;
}

pub fn set_ribs(w: &mut Wind, n: f64) {
    let r = js::max(0.0, js::or0(n).floor());
    w.ribs = if r > 0.0 { Some(r) } else { None };
}

pub fn set_tireless(w: &mut Wind, on: bool) {
    if on {
        w.tireless = true;
        w.wind = w.capacity;
        w.gasp_until = 0.0;
        w.gasp_due = false;
    } else {
        w.tireless = false;
    }
}

pub fn set_endurance(w: &mut Wind, pm: f64) {
    w.endurance = if pm > 0.0 && pm != 1000.0 { Some(pm / 1000.0) } else { None };
}

fn end_of(w: &Wind) -> f64 {
    match w.endurance {
        Some(e) if e > 0.0 => e,
        _ => 1.0,
    }
}

fn clamp01(v: f64) -> f64 {
    let v = if v.is_finite() { v } else { 0.0 };
    js::min(1.0, js::max(0.0, v))
}

pub enum Cost {
    Dash(f64),
    Jump,
    Light,
    Heavy(f64),
    Block(f64),
}

/// `Wind.cost`.
pub fn cost(kind: Cost, k: &Knobs) -> f64 {
    match kind {
        Cost::Dash(scale) => k.dash * if scale > 0.0 { scale } else { 1.0 },
        Cost::Jump => k.jump,
        Cost::Light => k.light,
        Cost::Heavy(charge) => k.heavy + k.charge * clamp01(charge),
        Cost::Block(taken) => k.block * js::max(0.0, if taken.is_finite() { taken } else { 0.0 }) / WHOLE,
    }
}

pub fn gasping(w: &Wind, now: f64) -> bool {
    now < w.gasp_until
}
fn gasp(w: &mut Wind, now: f64, k: &Knobs) {
    w.gasp_until = js::max(w.gasp_until, now + k.gasp_ms);
}
fn rest(w: &mut Wind, now: f64, k: &Knobs) {
    w.rest_until = js::max(w.rest_until, now + k.rest_ms);
}

pub fn spend(w: &mut Wind, c: f64, now: f64, k: &Knobs, defer: bool) {
    if w.tireless {
        return;
    }
    let c = if c.is_finite() { c } else { 0.0 };
    let amount = if w.endurance.is_none() { c } else { c / end_of(w) };
    if !(amount > 0.0) {
        return;
    }
    let before = w.wind;
    w.wind = js::max(0.0, before - js::min(amount, before));
    rest(w, now, k);
    if amount > before {
        if defer {
            w.gasp_due = true;
        } else {
            gasp(w, now, k);
        }
    }
}

pub fn dash_ended(w: &mut Wind, now: f64, k: &Knobs) {
    if !w.gasp_due {
        return;
    }
    w.gasp_due = false;
    gasp(w, now, k);
}

const MAX_FRAME_MS: f64 = 250.0;

pub fn step(w: &mut Wind, frame_ms: f64, d: &Doing, now: f64, k: &Knobs) {
    let dt = js::min(MAX_FRAME_MS, js::max(0.0, js::or0(frame_ms))) / 1000.0;
    if !(dt > 0.0) {
        return;
    }
    let trickle0 = ((if d.running && !d.air { k.run_per_s } else { 0.0 }) + (if d.holding { k.hold_per_s } else { 0.0 }) + (if d.swimming { k.swim_per_s } else { 0.0 }) + (if d.under { k.under_per_s } else { 0.0 }) + (if d.smoky { k.smoke_per_s } else { 0.0 }) + (if d.aflame { k.flame_per_s } else { 0.0 })) * dt;
    let chill = if w.tireless { None } else { d.chill };
    if let Some((drain, _)) = chill {
        if drain > 0.0 {
            w.wind = js::max(0.0, w.wind - drain * dt);
        }
    }
    let trickle = if w.tireless { 0.0 } else if w.endurance.is_none() { trickle0 } else { trickle0 / end_of(w) };
    if trickle > 0.0 {
        w.wind = js::max(0.0, w.wind - trickle);
        rest(w, now, k);
        if w.wind == 0.0 && !gasping(w, now) {
            gasp(w, now, k);
        }
        return;
    }
    if now < w.rest_until || d.running || d.air || d.dashing || d.holding || d.swinging {
        return;
    }
    let rate0 = k.regen_per_s * w.capacity / WHOLE * (if d.guarding { k.guard_regen } else { 1.0 }) * ribs_factor(w, k);
    let rate = (if w.endurance.is_none() { rate0 } else { rate0 * end_of(w) }) * match chill {
        Some((_, regen)) if regen < 1.0 => js::max(0.0, regen),
        _ => 1.0,
    };
    w.wind = js::min(w.capacity, w.wind + rate * dt);
}

pub fn strength(w: &Wind, now: f64, k: &Knobs) -> f64 {
    if gasping(w, now) {
        return 0.0;
    }
    let fresh = k.fresh;
    if !(fresh > 0.0) || w.wind >= fresh {
        return 1.0;
    }
    clamp01(w.wind / fresh)
}

pub fn ribs_factor(w: &Wind, k: &Knobs) -> f64 {
    match w.ribs {
        Some(r) if r > 0.0 => js::max(js::min(1.0, k.ribs_floor), 1.0 - k.rib * r),
        _ => 1.0,
    }
}

pub fn scale(t: f64, floor: f64) -> f64 {
    floor + (1.0 - floor) * clamp01(t)
}
pub fn stretch(t: f64, most: f64) -> f64 {
    1.0 + (most - 1.0) * (1.0 - clamp01(t))
}

/// The tired run's speeds for [`move_input`].
#[derive(Debug, Clone, Copy)]
pub struct Speeds {
    pub run: f64,
    pub walk: f64,
    pub slow: f64,
}

/// The parts of a movement sample Wind reads and writes (Input.sample's).
pub trait Sample: Clone {
    fn walk(&self) -> bool;
    fn cap(&self) -> Option<f64>;
    fn set_tired(&mut self, boost_scale: f64, jump_scale: f64);
    fn set_gasping(&mut self, cap: f64);
    fn set_cap(&mut self, cap: f64);
}

pub fn move_input<S: Sample>(sample: S, w: &Wind, now: f64, k: &Knobs, sp: Speeds) -> S {
    let g = gasping(w, now);
    let t = strength(w, now, k);
    if !g && t >= 1.0 {
        return sample;
    }
    let mut out = sample.clone();
    out.set_tired(scale(t, k.dash_floor), scale(t, k.jump_floor));
    let was = sample.cap().unwrap_or(f64::INFINITY);
    if g {
        out.set_gasping(js::min(was, js::max(0.0, sp.slow)));
    } else if !sample.walk() {
        let cap = sp.walk + (sp.run - sp.walk) * t;
        if cap < was {
            out.set_cap(cap);
        }
    }
    out
}

/// Dashes and hops Move started since `seen` (dashes, hops), paid for.
pub fn paid(w: &mut Wind, dashes_now: f64, hops_now: f64, seen: Option<(f64, f64)>, now: f64, k: &Knobs, dash_cost: f64) -> (f64, f64) {
    let was = seen.unwrap_or((0.0, 0.0));
    let dashes = js::max(0.0, dashes_now - was.0);
    let hops = js::max(0.0, hops_now - was.1);
    let mut i = 0.0;
    while i < hops {
        spend(w, cost(Cost::Jump, k), now, k, false);
        i += 1.0;
    }
    let mut i = 0.0;
    while i < dashes {
        spend(w, cost(Cost::Dash(dash_cost), k), now, k, true);
        i += 1.0;
    }
    (dashes_now, hops_now)
}

pub const THRUST_WIND: f64 = 0.4;

/// What Wind reads of a swing.
pub struct SwingCostOf<'a> {
    pub kind: &'a str,
    pub charge: f64,
    pub wind_pm: Option<f64>,
    pub style: &'a str,
    pub variant: &'a str,
}

pub fn thrust(style: &str, variant: &str) -> bool {
    style != "fists" && style != "shield" && (matches!(style, "spear" | "spear1" | "dagger") || matches!(variant, "stab" | "lunge"))
}

pub fn swing_cost(s: &SwingCostOf, k: &Knobs) -> f64 {
    let base = if s.kind == "heavy" { cost(Cost::Heavy(s.charge), k) } else { cost(Cost::Light, k) };
    let pm = match s.wind_pm {
        Some(p) if p.is_finite() && p >= 0.0 => p,
        _ => 1000.0,
    };
    base * (pm / 1000.0) * if thrust(s.style, s.variant) { THRUST_WIND } else { 1.0 }
}

const BREATH_HZ: [f64; 2] = [0.25, 1.6];
const BREATH_DEPTH: [f64; 2] = [0.05, 1.0];
const BREATH_FOLLOW: f64 = 2.0;
const GASP_IN_MS: f64 = 150.0;
const GASP_OUT_MS: f64 = 300.0;

fn toward(x: f64, to: f64, most: f64) -> f64 {
    x + js::max(-most, js::min(most, to - x))
}
fn smooth(u: f64) -> f64 {
    u * u * (3.0 - 2.0 * u)
}

pub fn breath(w: &mut Wind, frame_ms: f64, now: f64, k: &Knobs) -> BreathOut {
    let ms = js::min(MAX_FRAME_MS, js::max(0.0, js::or0(frame_ms)));
    let dt = ms / 1000.0;
    let g = gasping(w, now);
    let fresh = k.fresh;
    let effort = if g { 1.0 } else { clamp01(1.0 - w.wind / WHOLE) };
    let sag = if fresh > 0.0 { clamp01(1.0 - w.wind / fresh) } else { 0.0 };
    let b = &mut w.breath;
    b.effort = toward(b.effort, effort, BREATH_FOLLOW * dt);
    b.sag = toward(b.sag, sag, BREATH_FOLLOW * dt);
    b.gasp_u = clamp01(b.gasp_u + if g { ms / GASP_IN_MS } else { -ms / GASP_OUT_MS });
    let hz = BREATH_HZ[0] + (BREATH_HZ[1] - BREATH_HZ[0]) * b.effort;
    b.phase = (b.phase + hz * dt) % 1.0;
    BreathOut { phase: b.phase, depth: BREATH_DEPTH[0] + (BREATH_DEPTH[1] - BREATH_DEPTH[0]) * b.effort, sag: b.sag, gasp: smooth(b.gasp_u) }
}

pub fn heard(w: &mut Wind, now: f64, k: &Knobs) -> u32 {
    if !gasping(w, now) {
        w.breath.heard = 0;
        return 0;
    }
    let mut n = 0;
    if w.breath.heard < 1 {
        w.breath.heard = 1;
        n += 1;
    }
    if w.breath.heard < 2 && now >= w.gasp_until - k.gasp_ms / 2.0 {
        w.breath.heard = 2;
        n += 1;
    }
    n
}

pub fn claim(w: &Wind, now: f64, k: &Knobs) -> Option<f64> {
    if gasping(w, now) {
        return Some(0.0);
    }
    let wind = js::min(WHOLE, js::max(0.0, w.wind));
    if wind >= k.fresh { None } else { Some(js::round(wind)) }
}

pub fn capacity(lung_pm: f64, k: &Knobs) -> f64 {
    let lungs = js::min(WHOLE, js::max(0.0, if lung_pm.is_finite() { lung_pm } else { WHOLE }));
    js::max(k.lungs_floor * WHOLE, js::min(WHOLE, WHOLE - k.lung_gain * (WHOLE - lungs)))
}

pub fn set_lungs(w: &mut Wind, lung_pm: f64, k: &Knobs) {
    w.capacity = capacity(if w.tireless { 1000.0 } else { lung_pm }, k);
    w.wind = js::min(w.wind, w.capacity);
}

/// An attack row's windup stretched by strength `t` (None: unchanged).
pub fn windup_ms(windup_ms: f64, t: f64, k: &Knobs) -> Option<f64> {
    let f = stretch(t, k.windup);
    if f == 1.0 { None } else { Some(windup_ms * f) }
}

pub fn raise(raise_ms: f64, t: f64, k: &Knobs) -> f64 {
    raise_ms * stretch(t, k.raise)
}

pub fn blocked(w: &mut Wind, taken: f64, now: f64, k: &Knobs) {
    spend(w, cost(Cost::Block(taken), k), now, k, false);
}

pub fn refill(w: &mut Wind, lung_pm: f64, k: &Knobs) {
    reset(w);
    set_lungs(w, lung_pm, k);
}

impl Knobs {
    /// `windKnobs` as the page's record (its keys in DEFAULTS' order), for
    /// the minds that take it whole.
    pub fn to_val(&self) -> clash_core::val::Val {
        use clash_core::val::Val;
        let mut o = Val::obj();
        for (k, v) in [
            ("dash", self.dash), ("light", self.light), ("heavy", self.heavy), ("charge", self.charge), ("jump", self.jump),
            ("hold_per_s", self.hold_per_s), ("run_per_s", self.run_per_s), ("block", self.block), ("regen_per_s", self.regen_per_s), ("guard_regen", self.guard_regen),
            ("rest_ms", self.rest_ms), ("fresh", self.fresh), ("gasp_ms", self.gasp_ms),
            ("dash_floor", self.dash_floor), ("force_floor", self.force_floor), ("windup", self.windup), ("guard_floor", self.guard_floor), ("raise", self.raise), ("jump_floor", self.jump_floor),
            ("lung_gain", self.lung_gain), ("lungs_floor", self.lungs_floor), ("rib", self.rib), ("ribs_floor", self.ribs_floor), ("clone_rest", self.clone_rest), ("clone_ready", self.clone_ready),
        ] {
            o.set(k, v.into());
        }
        o.set("show", self.show.into());
        for (k, v) in [("swim_per_s", self.swim_per_s), ("under_per_s", self.under_per_s), ("smoke_per_s", self.smoke_per_s), ("flame_per_s", self.flame_per_s)] {
            o.set(k, v.into());
        }
        o
    }
}
