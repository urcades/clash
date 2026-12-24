//! The swing's posing (`game/client/attack.js`): the arm's pose through a
//! swing of each style (the keyed blade swings, the chop and the carried
//! poses by their swivel plans, the spear's and dagger's strokes, the fists,
//! the shield, the blow at the ground, the stomp), where the weapon then is
//! (`blade`, `heel`), and a swing's path (`path`). Ported line for line with
//! attack.js's numbers (attack_data.rs, written from attack.js itself), so
//! the core poses a swing bit for bit as the page does.
//!
//! What attack.js keeps on the rig (`cache`) is a [`Cache`] here, made once
//! per rig; the swing is a [`Swing`], the weapon row a [`Row`].

use crate::js::JsF64;
use crate::attack_data as data;
use crate::ik::{self, M3, V3};
use crate::js::{self, hypot, hypot3};
use crate::rig::{Angles, Joint, Rig, Root};
use std::collections::HashMap;

pub type Keys = &'static [[f64; 6]];
/// A weapon's (base, tip) samples along a swing, kept.
pub type Samples = std::rc::Rc<Vec<(V3, V3)>>;

/// A swing's stretch of its path (attack.js's SPANS entries).
#[derive(Clone, Copy, Debug)]
pub struct Span {
    pub a: [f64; 2],
    pub w: Option<[f64; 2]>,
    /// The waist's keys, three or four (`keys`).
    pub waist: [[f64; 2]; 4],
    pub keys: usize,
    pub via: Option<f64>,
    pub via_waist: Option<[f64; 2]>,
    pub follow: Option<f64>,
}

impl Span {
    fn keys(&self) -> &[[f64; 2]] {
        &self.waist[..self.keys]
    }
}

/// A carried pose (CARRIES).
#[derive(Clone, Copy, Debug)]
pub struct Carry {
    pub p: V3,
    pub y: V3,
    pub z: Option<V3>,
}

/// A stroke's path (SPEAR_PATHS, DAGGER_PATHS ...): `turn` 0 when it
/// holds one direction.
#[derive(Clone, Copy, Debug)]
pub struct StrokePath {
    pub from: V3,
    pub via: Option<V3>,
    pub to: V3,
    pub pitch0: f64,
    pub yaw0: f64,
    pub pitch: f64,
    pub yaw: f64,
    pub turn: f64,
    pub waist: [[f64; 2]; 2],
    pub side: Option<[f64; 2]>,
}

/// A stroke's variant (SPEAR_VARIANTS, DAGGER_VARIANTS): `start` light, heavy.
#[derive(Clone, Copy, Debug)]
pub struct StrokeVariant {
    pub family: Option<&'static str>,
    pub start: [f64; 2],
    pub full: f64,
    pub drop: f64,
    pub aim: Option<f64>,
    pub yaw: f64,
}

const DEG: f64 = std::f64::consts::PI / 180.0;
const PI: f64 = std::f64::consts::PI;
const GRIP: V3 = data::GRIP;
const PALM: V3 = data::PALM;
const EDGE: V3 = data::EDGE;
const PALM_L: V3 = [-PALM[0], PALM[1], PALM[2]];
const GRIP_L: V3 = [-GRIP[0], GRIP[1], GRIP[2]];
const HOLD_CURL: f64 = 75.0;
const LUNGE_WINDOW: f64 = 150.0;
const SLASH_LEVEL: f64 = 1.3;
const SLASH_LOW: f64 = 0.25;
const SLASH_HIGH: f64 = 2.0;
const AIM_AHEAD: f64 = 1.5;
const AIM_DIST: f64 = 1.0;
const STAB_AIM: f64 = 35.0;
const CHOP_AIM: f64 = 20.0;
const SLASH_TILT: [f64; 2] = [25.0, 40.0];
const LOW_TILT: [[f64; 2]; 2] = [[-14.0, -4.0], [-14.0, -3.0]];
const RUSH: f64 = 0.4;
const RECOIL: f64 = 0.1;
const RECOIL_MS: f64 = 70.0;
const SHORT_GIVE: f64 = 0.15;
const UP: V3 = [0.0, 1.0, 0.0];
const ARM_SPAN: f64 = 1.4;
const SHORT_MM: f64 = 400.0;
const LONG_PLATE: f64 = 500.0;
const BLUNT_FOLLOW: f64 = 1.3;
const DRAW_AT: f64 = 0.55;
const FOLLOW_FOR: f64 = 0.35;
const FIST_GUARD: [f64; 6] = data::FIST_GUARD;
const FIST_GUARD_TWIST: f64 = -8.0;
const FIST_CURL: f64 = 90.0;
const FIST_SPOT: f64 = 0.62;
const FIST_VARIANTS: [&str; 7] = ["jab", "cross", "straight", "lunging-straight", "hook-left", "hook-right", "hammer"];
const HAMMER_DOWN: f64 = 80.0;
const MISS_WEIGHT: f64 = 20.0;
const POLE_WEIGHT: f64 = 0.3;
const TWIST_WEIGHT: f64 = 0.5;
const SHOULDER_ITER: usize = 4;
const SHOULDER_DAMP: f64 = 0.06;
const WRIST_DAMP: f64 = 0.1;
const PLAN_N: usize = 24;
const PLAN_RING: usize = 16;
const PLAN_SMOOTH: f64 = 0.6;
const PLAN_STEP: f64 = 0.1;
const PLAN_KEEP: usize = 128;
const FIT_EASE: f64 = 0.3;
const HOLD_WIND: f64 = 1.5;
const HOLD_TREMOR: f64 = 0.3;
const HOLD_HZ: f64 = 7.0;
const RELEASE_EASE: f64 = 0.3;
const SPEAR_LENGTH: f64 = 1.6;
const SPEAR_AIM_TURN: f64 = 2.0;
const SPEAR_LOW_DRAW: f64 = 0.34;
const LOW_FROM: f64 = 0.5;
const SPEAR1_LENGTH: f64 = 1.2;
const DAGGER_AHEAD: f64 = 0.65;
const SPEAR_ITER: usize = 10;
const SPEAR_STEP: f64 = 0.05;
const SPEAR_PALM: f64 = 0.15;
const STROKE_TURN_LEVER: f64 = 1.2;
const STOMP_STEP: [f64; 2] = [15.0, 35.0];
const HEEL_BACK: f64 = 0.04;
const HAND_BACK: f64 = 0.05;
const PLATE_GAP: f64 = 0.03;
const PLATE_OFF: f64 = HAND_BACK + PLATE_GAP;

#[inline]
fn smoothstep(u: f64) -> f64 {
    u * u * (3.0 - 2.0 * u)
}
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
fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo {
        lo
    } else if x > hi {
        hi
    } else {
        x
    }
}
#[inline]
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
/// `x || y` for numbers.
#[inline]
fn or(x: f64, y: f64) -> f64 {
    if x == 0.0 || x.is_nan() { y } else { x }
}
#[inline]
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
/// `v` made perpendicular to unit `y`, unit.
fn across(v: V3, y: V3) -> V3 {
    let d = v[0] * y[0] + v[1] * y[1] + v[2] * y[2];
    ik::norm([v[0] - y[0] * d, v[1] - y[1] * d, v[2] - y[2] * d])
}
#[inline]
fn s_(d: f64) -> f64 {
    js::sin(d * DEG)
}
#[inline]
fn c_(d: f64) -> f64 {
    js::cos(d * DEG)
}
fn tr(m: &M3) -> M3 {
    [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
}
fn min_of(v: impl Iterator<Item = f64>) -> f64 {
    v.fold(f64::INFINITY, js::min)
}
fn max_of(v: impl Iterator<Item = f64>) -> f64 {
    v.fold(f64::NEG_INFINITY, js::max)
}
fn find<T: Copy>(t: &[(&str, T)], k: &str) -> Option<T> {
    t.iter().find(|e| e.0 == k).map(|e| e.1)
}

// ---- the weapon row and the swing ----

/// A zone of a weapon row (or the row itself, when it has none: zonesOf).
#[derive(Clone, Debug, Default)]
pub struct Zone {
    pub soft: bool,
    pub pointed: bool,
    pub contact: String,
    pub spikes: f64,
}

/// A shield's plate as plateOf reads it (mm, (across, along)).
#[derive(Clone, Debug)]
pub struct Plate {
    pub outline: Vec<[f64; 2]>,
    pub half: f64,
    pub hold: [f64; 2],
    pub hold_given: bool,
    pub low: f64,
    pub high: f64,
}

/// A weapon row as posing reads it.
#[derive(Clone, Debug, Default)]
pub struct Row {
    pub plate: Option<Plate>,
    /// zonesOf: the row's zones, or the row itself.
    pub zones: Vec<Zone>,
    /// `Number(length_mm ?? blade_mm)` (NaN with neither).
    pub len: f64,
    /// `Number(grip_mm) || 0`.
    pub grip_mm: f64,
    /// `Number(hands)` (NaN with none).
    pub hands: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Style {
    Blade,
    Blade2,
    Spear,
    Spear1,
    Dagger,
    Fists,
    Shield,
}

/// A carried pose's kind (carryOf's).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CarryKind {
    Blade,
    Short,
    Blade2,
    Side,
    Shield,
    Spear,
    Spear1,
    Fists,
}

impl CarryKind {
    fn name(self) -> &'static str {
        match self {
            CarryKind::Blade => "blade",
            CarryKind::Short => "short",
            CarryKind::Blade2 => "blade2",
            CarryKind::Side => "side",
            CarryKind::Shield => "shield",
            CarryKind::Spear => "spear",
            CarryKind::Spear1 => "spear1",
            CarryKind::Fists => "fists",
        }
    }
    pub fn of(s: &str) -> Option<CarryKind> {
        Some(match s {
            "blade" => CarryKind::Blade,
            "short" => CarryKind::Short,
            "blade2" => CarryKind::Blade2,
            "side" => CarryKind::Side,
            "shield" => CarryKind::Shield,
            "spear" => CarryKind::Spear,
            "spear1" => CarryKind::Spear1,
            "fists" => CarryKind::Fists,
            _ => return None,
        })
    }
}

/// A swing (attack.js's swing object, as `start` and `wield` make it).
#[derive(Clone, Debug)]
pub struct Swing {
    pub heavy: bool,
    pub variant: String,
    pub t0: f64,
    pub stopped_at: Option<f64>,
    pub pitch: f64,
    pub height: Option<f64>,
    pub windup: f64,
    pub active: f64,
    pub recover: f64,
    pub held: bool,
    pub hold_ms: f64,
    pub charge: f64,
    pub base_active: f64,
    pub charge_ms: f64,
    pub quicken: f64,
    pub follow_scale: f64,
    /// None: no style given (the blade's, as styleOf takes it).
    pub style: Option<Style>,
    pub carry: Option<CarryKind>,
    /// 0: none.
    pub stroke_lever: f64,
    pub plate_middle: bool,
    pub plate_long: bool,
    pub left: bool,
    pub one_arm: bool,
    /// 0: none.
    pub aim_dist: f64,
    pub fit: Option<f64>,
    pub fit_ease: bool,
}

impl Swing {
    fn st(&self) -> Style {
        self.style.unwrap_or(Style::Blade)
    }
    fn is(&self, s: Style) -> bool {
        self.style == Some(s)
    }
}

/// zonesOf for a row of none.
fn style_of_row(w: Option<&Row>, grip: Option<f64>) -> Option<Style> {
    let Some(w) = w else {
        let g = grip;
        return Some(if g == Some(2.0) { Style::Blade2 } else { Style::Blade });
    };
    if w.plate.is_some() {
        return Some(Style::Shield);
    }
    let last = w.zones.last();
    if w.zones.iter().any(|z| z.soft) {
        return Some(Style::Fists);
    }
    if is_short_point(Some(w)) {
        return Some(Style::Dagger);
    }
    let spear_point = last.is_some_and(|z| z.pointed && z.contact == "piercing" && !is_pick(z));
    if w.hands == 2.0 && spear_point {
        return Some(if grip == Some(1.0) { Style::Spear1 } else { Style::Spear });
    }
    if w.hands == 1.0 && spear_point {
        return Some(if grip == Some(2.0) { Style::Spear } else { Style::Spear1 });
    }
    let g = if grip == Some(1.0) || grip == Some(2.0) {
        grip
    } else if w.hands == 2.0 {
        Some(2.0)
    } else {
        grip
    };
    Some(if g == Some(2.0) { Style::Blade2 } else { Style::Blade })
}
/// `style(weapon, grip)`.
pub fn style(w: Option<&Row>, grip: Option<f64>) -> Style {
    style_of_row(w, grip).unwrap_or(Style::Blade)
}
fn is_pick(z: &Zone) -> bool {
    z.pointed && z.contact == "piercing" && z.spikes > 0.0
}
fn is_short_point(w: Option<&Row>) -> bool {
    let Some(w) = w else { return false };
    let len = w.len;
    w.zones.len() == 1 && w.zones[0].pointed && (w.zones[0].contact == "edged" || w.zones[0].contact == "piercing") && len > 0.0 && len < SHORT_MM
}
/// `carryOf(weapon, grip, paired)`.
pub fn carry_of(w: Option<&Row>, grip: Option<f64>, paired: bool) -> CarryKind {
    let st = style(w, if grip == Some(2.0) || grip == Some(1.0) { grip } else { None });
    match st {
        Style::Shield => return CarryKind::Shield,
        Style::Blade2 => return CarryKind::Blade2,
        Style::Spear => return CarryKind::Spear,
        Style::Spear1 => return CarryKind::Spear1,
        Style::Fists => return CarryKind::Fists,
        _ => {}
    }
    if paired {
        return CarryKind::Side;
    }
    let len = w.map_or(f64::NAN, |w| w.len);
    if len > 0.0 && len < SHORT_MM { CarryKind::Short } else { CarryKind::Blade }
}
fn spear_length(w: Option<&Row>) -> f64 {
    let l = w.map_or(f64::NAN, |w| w.len);
    if l > 0.0 { l / 1000.0 } else { SPEAR_LENGTH }
}
fn dagger_lever(w: Option<&Row>) -> f64 {
    let l = w.map_or(0.0, |w| w.grip_mm) + w.map_or(0.0, |w| or(w.len, 0.0));
    if l > 0.0 { l / 1000.0 } else { 0.38 }
}
fn held_at_middle(p: Option<&Plate>) -> bool {
    let Some(p) = p else { return false };
    if !p.hold_given {
        return false;
    }
    let n = p.outline.len() as f64;
    let a = p.outline.iter().fold(0.0, |x, q| x + q[0]) / n;
    let l = p.outline.iter().fold(0.0, |x, q| x + q[1]) / n;
    hypot(p.hold[0] - a, p.hold[1] - l) <= 1.0
}
fn plate_long(p: Option<&Plate>) -> bool {
    p.is_some_and(|p| p.outline.iter().any(|q| hypot(q[0] - p.hold[0], q[1] - p.hold[1]) > LONG_PLATE))
}

/// What `start` is given of the attack row's timing.
#[derive(Clone, Copy, Debug)]
pub struct Def {
    pub windup_ms: f64,
    pub active_ms: f64,
    pub recover_ms: f64,
}

/// `start(def, kind, variant, t, aim, hold)`; `hold` (chargeMs, quicken).
pub fn start(def: &Def, heavy: bool, variant: &str, t: f64, pitch: Option<f64>, height: Option<f64>, hold: Option<(f64, f64)>) -> Swing {
    let pitch = pitch.filter(|p| p.is_finite()).unwrap_or(0.0);
    let height = height.filter(|h| h.is_finite()).map(|h| js::max(0.0, h));
    let active = js::max(1.0, def.active_ms);
    Swing {
        heavy,
        variant: variant.into(),
        t0: t,
        stopped_at: None,
        pitch,
        height,
        windup: js::max(1.0, def.windup_ms),
        active,
        recover: js::max(1.0, def.recover_ms),
        held: hold.is_some(),
        hold_ms: 0.0,
        charge: 0.0,
        base_active: active,
        charge_ms: hold.map_or(1.0, |h| js::max(1.0, h.0)),
        quicken: hold.map_or(0.0, |h| clamp(h.1, 0.0, 0.9)),
        follow_scale: 1.0,
        style: None,
        carry: None,
        stroke_lever: 0.0,
        plate_middle: false,
        plate_long: false,
        left: false,
        one_arm: false,
        aim_dist: 0.0,
        fit: None,
        fit_ease: false,
    }
}

/// What `wield` is told: the hand, which hands grasp, the grip, one arm, paired.
#[derive(Clone, Copy, Debug, Default)]
pub struct Opts {
    pub left: bool,
    pub grasp: Option<(bool, bool)>,
    pub grip: Option<f64>,
    pub one_arm: bool,
    pub paired: bool,
}

fn fist_hand(heavy: bool, grasp: Option<(bool, bool)>) -> bool {
    if let Some((l, r)) = grasp {
        if l != r {
            return l;
        }
    }
    !heavy
}

/// `wield(swing, weapon, opts)`: true for the left hand.
pub fn wield(s: &mut Swing, w: Option<&Row>, o: &Opts) {
    let head = w.and_then(|w| w.zones.last());
    s.follow_scale = if head.is_some_and(|h| h.contact == "blunt") { BLUNT_FOLLOW } else { 1.0 };
    let st = style(w, o.grip);
    s.style = Some(match st {
        Style::Spear | Style::Spear1 | Style::Fists | Style::Dagger | Style::Blade2 | Style::Shield => st,
        _ => Style::Blade,
    });
    s.carry = Some(carry_of(w, o.grip, o.paired));
    if s.is(Style::Spear) || s.is(Style::Spear1) {
        s.stroke_lever = spear_length(w);
    }
    if s.is(Style::Shield) {
        let p = w.and_then(|w| w.plate.as_ref());
        s.plate_middle = held_at_middle(p);
        s.plate_long = plate_long(p);
    }
    if s.is(Style::Spear1) && w.is_some_and(|w| w.hands >= 2.0) {
        s.stroke_lever = SPEAR1_LENGTH;
    }
    if s.is(Style::Dagger) {
        s.stroke_lever = dagger_lever(w);
        s.follow_scale = 1.0;
    }
    s.left = !s.is(Style::Spear) && !s.is(Style::Blade2) && o.left;
    if s.is(Style::Fists) {
        s.left = if o.one_arm { o.left } else { fist_hand(s.heavy, o.grasp) };
        if o.one_arm {
            s.one_arm = true;
        }
        if s.variant == "jab" && !s.left {
            s.variant = "cross".into();
        } else if s.variant == "cross" && s.left {
            s.variant = "jab".into();
        }
        if s.variant == "hook-left" || s.variant == "hook-right" {
            s.variant = if s.left { "hook-left" } else { "hook-right" }.into();
        }
        if s.variant == "stomp" {
            s.left = !s.heavy;
        }
        s.aim_dist = FIST_SPOT;
        s.follow_scale = 1.0;
    }
}

/// A move as `variant` reads it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Move {
    pub fwd: f64,
    pub side: f64,
    pub ground: Option<bool>,
    pub crouch: bool,
    pub down: bool,
    /// true, or a number of ms since the boost (NaN: none).
    pub boost: Option<f64>,
}

/// `variant(move, style, kind)`.
pub fn variant(m: &Move, style: Style, heavy: bool) -> &'static str {
    let lunging = m.boost.is_some_and(|b| b.is_infinite() && b > 0.0 || (b >= 0.0 && b <= LUNGE_WINDOW));
    let ground = m.ground.unwrap_or(false);
    if m.down {
        return "ground";
    }
    if m.crouch && m.ground != Some(false) {
        if style == Style::Shield && heavy {
            return "rim-down";
        }
        if style != Style::Shield && style != Style::Fists {
            let thrusts = matches!(style, Style::Dagger | Style::Spear | Style::Spear1);
            let side = m.side.abs() >= 0.5 && m.side.abs() >= m.fwd.abs();
            let thrust = !side && !heavy && m.fwd > 0.5;
            if thrusts && !side && !thrust {
                return "crouch-plunge";
            }
            if !thrusts && side {
                return if m.side > 0.0 { "low-sweep" } else { "low-backhand" };
            }
            if !thrusts && !thrust {
                return "slam";
            }
        }
    }
    if style == Style::Shield {
        return if heavy { "rim" } else { "shove" };
    }
    if style == Style::Fists {
        if !ground {
            return "hammer";
        }
        if m.crouch {
            return "stomp";
        }
        if lunging {
            return "lunging-straight";
        }
        if m.side.abs() >= 0.5 && m.side.abs() >= m.fwd.abs() {
            return "hook-left";
        }
        if m.fwd > 0.5 {
            return "straight";
        }
        return "jab";
    }
    if style == Style::Dagger {
        if !ground {
            return "plunge";
        }
        if lunging {
            return "lunge";
        }
        if m.side.abs() >= 0.5 && m.side.abs() >= m.fwd.abs() {
            return if m.side > 0.0 { "hook-stab-right" } else { "hook-stab-left" };
        }
        if m.fwd < -0.5 {
            return "draw-stab";
        }
        return "stab";
    }
    if style == Style::Spear || style == Style::Spear1 {
        if !ground {
            return "plunge";
        }
        if lunging {
            return "lunge";
        }
        if m.side.abs() >= 0.5 && m.side.abs() >= m.fwd.abs() {
            return if m.side > 0.0 { "jab-right" } else { "jab-left" };
        }
        if m.fwd < -0.5 {
            return "draw-thrust";
        }
        return "thrust";
    }
    if !ground {
        return "chop";
    }
    if lunging {
        return "lunge";
    }
    if m.side >= 0.5 {
        return "sweep";
    }
    if m.side <= -0.5 {
        return "backhand";
    }
    if style == Style::Blade2 && heavy {
        return "cleave";
    }
    if m.fwd > 0.5 {
        return "stab";
    }
    if m.fwd < -0.5 {
        return "chop";
    }
    "slash"
}

/// `release(swing, t)`.
pub fn release(s: &mut Swing, t: f64) {
    if !s.held {
        return;
    }
    s.held = false;
    s.hold_ms = js::max(0.0, t - s.t0 - s.windup);
    s.charge = clamp01(s.hold_ms / s.charge_ms);
    s.active = js::max(1.0, s.base_active * (1.0 - s.quicken * s.charge));
}

pub fn active_start(s: &Swing) -> f64 {
    if s.held { f64::INFINITY } else { s.t0 + s.windup + s.hold_ms }
}
pub fn active_end(s: &Swing) -> f64 {
    active_start(s) + s.active
}

/// `fit(swing, m)`: its fit set once it is let go, in FIT_STEP steps.
pub fn fit(s: &mut Swing, m: f64) {
    const FIT_STEP: f64 = 0.01;
    if s.held || s.fit.is_some() {
        return;
    }
    let f = js::round((if m.is_finite() { m } else { 0.0 }) / FIT_STEP) * FIT_STEP;
    s.fit = Some(f);
    if f != 0.0 && s.hold_ms > 0.0 {
        s.fit_ease = true;
    }
}

fn stopped(s: &Swing) -> Option<f64> {
    s.stopped_at.map(clamp01)
}
fn is_low(v: &str) -> bool {
    v == "low-sweep" || v == "low-backhand"
}
/// `rush(swing, u)`: how far along its path a blow is, gathering speed.
fn rush(s: &Swing, u: f64) -> f64 {
    let even = s.is(Style::Shield)
        || s.is(Style::Fists)
        || matches!(s.variant.as_str(), "cleave" | "sweep" | "backhand" | "hook-stab-right" | "hook-stab-left" | "jab-right" | "jab-left")
        || is_low(&s.variant);
    if even {
        u
    } else if s.variant == "slash" {
        u - (RUSH * js::sin(2.0 * PI * u)) / (2.0 * PI)
    } else {
        u - RUSH * u * (1.0 - u)
    }
}
/// `sprung(swing, u)`: a blow stopped short springs back.
fn sprung(s: &Swing, u: f64) -> Option<f64> {
    let st = stopped(s)?;
    if u <= st {
        return Some(st);
    }
    Some(js::max(0.0, st - RECOIL * smoothstep(clamp01(((u - st) * s.active) / RECOIL_MS))))
}
/// `endAt(swing)`: where a recovery starts from (0..1 along the path).
fn end_at(s: &Swing) -> f64 {
    sprung(s, 1.0).map_or(1.0, |st| rush(s, st))
}
/// `floorGive(swing)`: how far beyond a short weapon's point its crouched
/// plunge meets the floor (m).
pub fn floor_give(s: &Swing) -> f64 {
    if s.is(Style::Dagger) && s.variant == "crouch-plunge" { SHORT_GIVE } else { 0.0 }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Windup,
    Hold,
    Active,
    Recover,
    Done,
}

#[derive(Clone, Copy, Debug)]
pub struct Phase {
    pub stage: Stage,
    pub u: f64,
}
const DONE: Phase = Phase { stage: Stage::Done, u: 1.0 };

pub fn phase(s: &Swing, t: f64) -> Phase {
    let mut e = js::max(0.0, t - s.t0);
    if e < s.windup {
        return Phase { stage: Stage::Windup, u: e / s.windup };
    }
    e -= s.windup;
    if s.held || e < s.hold_ms {
        return Phase { stage: Stage::Hold, u: clamp01(e / s.charge_ms) };
    }
    e -= s.hold_ms;
    if e < s.active {
        let u = e / s.active;
        return Phase { stage: Stage::Active, u: match stopped(s) { Some(st) if u > st => sprung(s, u).unwrap_or(u), _ => u } };
    }
    e -= s.active;
    if e < s.recover {
        return Phase { stage: Stage::Recover, u: e / s.recover };
    }
    DONE
}
fn staged(p: Phase) -> Phase {
    if p.stage == Stage::Hold { Phase { stage: Stage::Windup, u: 1.0 } } else { p }
}

// ---- keys passed through smoothly ----

fn slope<const N: usize>(k: &[[f64; N]], i: usize, d: usize) -> f64 {
    let n = k.len() - 1;
    let before = if i > 0 { Some(k[i][d] - k[i - 1][d]) } else { None };
    let after = if i < n { Some(k[i + 1][d] - k[i][d]) } else { None };
    match (before, after) {
        (None, Some(a)) => a,
        (Some(b), None) => b,
        (None, None) => f64::NAN,
        (Some(b), Some(a)) => {
            if b * a <= 0.0 {
                0.0
            } else {
                (2.0 * b * a) / (b + a)
            }
        }
    }
}
fn along<const N: usize, const M: usize>(k: &[[f64; N]], u: f64) -> [f64; M] {
    let n = k.len() - 1;
    let x = clamp01(u) * n as f64;
    let i = js::min(n as f64 - 1.0, x.floor()) as usize;
    let f = x - i as f64;
    let (f2, f3) = (f * f, f * f * f);
    let mut out = [0.0; M];
    for d in 0..M {
        out[d] = (2.0 * f3 - 3.0 * f2 + 1.0) * k[i][d] + (f3 - 2.0 * f2 + f) * slope(k, i, d) + (-2.0 * f3 + 3.0 * f2) * k[i + 1][d] + (f3 - f2) * slope(k, i + 1, d);
    }
    out
}
fn along_past(k: &[[f64; 6]], u: f64) -> [f64; 6] {
    let mut out: [f64; 6] = along(k, u);
    if !(u > 1.0) {
        return out;
    }
    let n = k.len() - 1;
    for d in 0..6 {
        out[d] += (u - 1.0) * n as f64 * slope(k, n, d);
    }
    out
}

// ---- styles: keys and spans ----

fn is_stab(s: &Swing) -> bool {
    match s.st() {
        Style::Blade | Style::Blade2 => s.variant == "stab" || s.variant == "lunge",
        Style::Spear | Style::Spear1 => find(data::SPEAR_VARIANTS, &s.variant).is_some(),
        Style::Dagger => find(data::DAGGER_VARIANTS, &s.variant).is_some(),
        Style::Fists => FIST_VARIANTS.contains(&s.variant.as_str()),
        Style::Shield => false,
    }
}
fn fist_path(variant: &str) -> &'static str {
    if variant == "hammer" {
        "hammer"
    } else if variant == "hook-left" || variant == "hook-right" {
        "hook"
    } else {
        "straight"
    }
}
/// keysOf for the keyed styles (the blade's, blade2's, the fists', the
/// shield's); `has` for the stroke styles, whose "keys" are their variants.
enum Keyed {
    Arm(Keys),
    Stroke,
}
fn keys_of(s: &Swing) -> Option<Keyed> {
    if s.is(Style::Fists) {
        return if FIST_VARIANTS.contains(&s.variant.as_str()) { find(data::FIST_KEYS, fist_path(&s.variant)).map(Keyed::Arm) } else { None };
    }
    let v = s.variant.as_str();
    if s.is(Style::Shield) {
        let t = if s.plate_middle {
            data::SHIELD_KEYS_MIDDLE
        } else if s.plate_long && find(data::SHIELD_KEYS_LONG, v).is_some() {
            data::SHIELD_KEYS_LONG
        } else {
            data::SHIELD_KEYS
        };
        return find(t, v).map(Keyed::Arm);
    }
    match s.st() {
        Style::Blade => find(data::ARM_KEYS, v).map(Keyed::Arm),
        Style::Blade2 => find(data::ARM_KEYS_2H, v).map(Keyed::Arm),
        Style::Spear | Style::Spear1 => find(data::SPEAR_VARIANTS, v).map(|_| Keyed::Stroke),
        Style::Dagger => find(data::DAGGER_VARIANTS, v).map(|_| Keyed::Stroke),
        _ => None,
    }
}
fn arm_keys(s: &Swing) -> Option<Keys> {
    match keys_of(s) {
        Some(Keyed::Arm(k)) => Some(k),
        _ => None,
    }
}
fn is_stomp(s: &Swing) -> bool {
    s.is(Style::Fists) && s.variant == "stomp"
}
pub fn is_ground(s: &Swing) -> bool {
    s.variant == "ground"
}
fn known(s: &Swing) -> bool {
    keys_of(s).is_some() || ((s.variant == "chop" || s.variant == "slam") && s.st() == Style::Blade) || is_stomp(s) || is_ground(s)
}
/// `downOf(swing)`: how far toward its down keys (DOWN_KEYS_2H) a two-handed
/// blade's swing is posed.
fn down_of(s: &Swing) -> f64 {
    if s.is(Style::Blade2) && find(data::DOWN_KEYS_2H, &s.variant).is_some() { clamp01((SLASH_LEVEL - aimed_height(s)) / (SLASH_LEVEL - SLASH_LOW)) } else { 0.0 }
}
fn span_of(s: &Swing) -> Option<Span> {
    let table = match (s.st(), s.heavy) {
        (Style::Blade, false) => data::SPANS_LIGHT,
        (Style::Blade, true) => data::SPANS_HEAVY,
        (Style::Blade2, false) => data::SPANS_2H_LIGHT,
        (Style::Blade2, true) => data::SPANS_2H_HEAVY,
        (Style::Fists, false) => data::FIST_SPANS_LIGHT,
        (Style::Fists, true) => data::FIST_SPANS_HEAVY,
        (Style::Shield, false) => data::SHIELD_SPANS_LIGHT,
        (Style::Shield, true) => data::SHIELD_SPANS_HEAVY,
        _ => return None,
    };
    let mut span = find(table, &s.variant)?;
    let down = down_of(s);
    if down > 0.0 {
        // (downSpan: the waist's keys blended as the arm's are)
        let low = find(data::DOWN_WAIST_2H, &s.variant)?;
        for (w, l) in span.waist.iter_mut().zip(low) {
            *w = [lerp(w[0], l[0], down), lerp(w[1], l[1], down)];
        }
    }
    let k = s.follow_scale;
    if let Some(f) = span.follow {
        if f != 0.0 && k.is_finite() && k != 1.0 {
            span.follow = Some(f * k);
        }
    }
    Some(span)
}
/// `fits(swing)`: a blade's cuts (not its thrusts) can be fitted.
pub fn fits(s: &Swing) -> bool {
    matches!(s.style, Some(Style::Blade) | Some(Style::Blade2)) && known(s) && !is_stab(s) && !is_ground(s) && !is_stomp(s)
}
fn mirror_variant(v: &str) -> &str {
    match v {
        "sweep" => "backhand",
        "backhand" => "sweep",
        "low-sweep" => "low-backhand",
        "low-backhand" => "low-sweep",
        "hook-stab-right" => "hook-stab-left",
        "hook-stab-left" => "hook-stab-right",
        "jab-right" => "jab-left",
        "jab-left" => "jab-right",
        _ => v,
    }
}

// ---- the rig's cache ----

#[derive(Clone, Copy, Debug)]
struct Sh {
    rw: M3,
    at: V3,
    waist: [f64; 2],
    side: f64,
}

#[derive(Clone, Debug)]
struct Plan {
    lo: f64,
    hi: f64,
    phi: [f64; PLAN_N],
    q: [f64; 5 * PLAN_N],
}

/// What attack.js keeps on the rig (`cache`).
#[derive(Clone, Debug)]
pub struct Cache {
    hand: usize,
    left_hand: Option<usize>,
    base: V3,
    shoulder_at: V3,
    upper: V3,
    fore: V3,
    torso: Joint,
    shoulder: Joint,
    elbow: Joint,
    wrist: Joint,
    bend: f64,
    chain_t: M3,
    plans: HashMap<String, std::rc::Rc<Plan>>,
    carries: HashMap<CarryKind, (f64, [f64; 5])>,
    rest_at: V3,
    spear_guard: Option<[f64; 6]>,
    spear1_guard: Option<[f64; 6]>,
    /// guardKeys' grids, by family (and `|left`)
    guard_grids: HashMap<String, Vec<f64>>,
    sole: Option<f64>,
    measured: HashMap<(u32, String), std::rc::Rc<Vec<f64>>>,
    stab_limits: HashMap<String, [f64; 2]>,
    trials: HashMap<(u32, String), Option<Samples>>,
    /// The rest stances (Motion.angles at rest, t 0 and 1), set by Motion.
    pub stances: std::rc::Rc<Stances>,
    /// The joints posing writes: arms 0 left, 1 right (shoulder, elbow,
    /// wrist, fingers), the waist, the legs (hip, knee, foot).
    arm: [[Option<usize>; 4]; 2],
    leg: [[Option<usize>; 3]; 2],
    torso_j: Option<usize>,
    foot_part: [Option<usize>; 2],
    pub(crate) bones: Vec<f32>,
}

#[derive(Clone, Copy, Debug)]
struct Reach {
    rw: M3,
    s: V3,
    w: V3,
    uc: V3,
    blade: V3,
    pole: V3,
    bend: f64,
    chain_t: M3,
}

#[derive(Clone, Copy, Debug, Default)]
struct Trial {
    s: [f64; 3],
    e: f64,
    w: [f64; 2],
    cost: f64,
}

/// A sword pose (attack.js's `o`).
#[derive(Clone, Debug)]
struct Pose {
    p: V3,
    y: V3,
    z: V3,
    sh: Option<Sh>,
    phi: f64,
    ref_: Option<[f64; 5]>,
    arm: Option<[f64; 6]>,
    between: Option<Box<(Pose, Pose, f64)>>,
}
impl Pose {
    fn new(p: V3, y: V3, z: V3) -> Pose {
        Pose { p, y, z, sh: None, phi: 0.0, ref_: None, arm: None, between: None }
    }
}

impl Cache {
    pub fn new(rig: &Rig) -> Cache {
        let side = |s: usize| rig.side[s];
        let part = |j: Option<usize>| j.and_then(|j| rig.joint_part[j]);
        let (hand, shoulder, elbow, torso) = (part(side(1).hand), part(side(1).arm), part(side(1).forearm), part(rig.torso));
        let pivot = |i: Option<usize>| i.map_or([0.0; 3], |i| rig.parts[i].pivot);
        let base = rig.sum(torso);
        let (upper, fore) = (pivot(elbow), pivot(hand));
        let joint = |j: Option<usize>| j.map_or(Joint { kind: crate::rig::Kind::Waist, dofs: vec![] }, |j| rig.joints[j].clone());
        let mut c = Cache {
            hand: hand.unwrap_or(0),
            left_hand: part(side(0).hand),
            base,
            shoulder_at: pivot(shoulder),
            upper,
            fore,
            torso: joint(rig.torso),
            shoulder: joint(side(1).arm),
            elbow: joint(side(1).forearm),
            wrist: joint(side(1).hand),
            bend: 0.0,
            chain_t: ik::ID,
            plans: HashMap::new(),
            carries: HashMap::new(),
            rest_at: [0.0; 3],
            spear_guard: None,
            spear1_guard: None,
            guard_grids: HashMap::new(),
            sole: None,
            measured: HashMap::new(),
            stab_limits: HashMap::new(),
            trials: HashMap::new(),
            stances: std::rc::Rc::new(Stances::default()),
            arm: [0, 1].map(|s| [side(s).arm, side(s).forearm, side(s).hand, side(s).fingers]),
            leg: [0, 1].map(|s| [side(s).leg, side(s).knee, side(s).foot]),
            torso_j: rig.torso,
            foot_part: [0, 1].map(|s| side(s).foot_part),
            bones: vec![],
        };
        c.rest_at = c.shoulder_of(&[0.0; 3], 0.0).at;
        c.carry_for(CarryKind::Blade);
        c
    }

    fn shoulder_of(&self, torso: &[f64; 3], lift: f64) -> Sh {
        let rw = ik::rotation(&self.torso, torso);
        let s = ik::apply(&rw, self.shoulder_at);
        Sh { rw, at: [self.base[0] + s[0], self.base[1] + lift + s[1], self.base[2] + s[2]], waist: [torso[0], torso[1]], side: or(torso[2], 0.0) }
    }
    fn shoulder_of_angles(&self, a: &Angles) -> Sh {
        let t = self.torso_j.map_or([0.0; 3], |j| a.v[j]);
        self.shoulder_of(&t, or(a.lift, 0.0))
    }

    fn carry_for(&mut self, kind: CarryKind) -> (f64, [f64; 5]) {
        let kind = if find(data::CARRIES, kind.name()).is_some() { kind } else { CarryKind::Blade };
        if let Some(k) = self.carries.get(&kind) {
            return *k;
        }
        let mut o = carry_pose(kind);
        let sh = self.shoulder_of(&[0.0; 3], 0.0);
        o.p = add(sh.at, o.p);
        o.sh = Some(sh);
        let r = self.reach(&o);
        let phi = self.best_swivel(&r);
        let t = self.trial(&r, phi, None, 0);
        let k = (phi, [t.s[0], t.s[1], t.s[2], t.w[0], t.w[1]]);
        self.carries.insert(kind, k);
        k
    }

    /// The sword where the arm's angles `q` put it, in the chest's frame.
    fn arm_sword(&self, q: &[f64; 6]) -> (V3, V3, V3) {
        let ru = ik::rotation(&self.shoulder, &[q[0], q[1], q[2]]);
        let rf = ik::mul(&ru, &ik::rotation(&self.elbow, &[q[3]]));
        let rh = ik::mul(&rf, &ik::rotation(&self.wrist, &[q[4], q[5]]));
        let (k, f, palm) = (ik::apply(&ru, self.upper), ik::apply(&rf, self.fore), ik::apply(&rh, PALM));
        ([k[0] + f[0] + palm[0], k[1] + f[1] + palm[1], k[2] + f[2] + palm[2]], ik::apply(&rh, GRIP), ik::apply(&rh, EDGE))
    }

    fn elbow_for(&self, d: f64) -> f64 {
        let (u, f, j) = (self.upper, self.fore, self.elbow.dofs[0]);
        let p = u[0] * f[0];
        let q = u[1] * f[1] + u[2] * f[2];
        let r = u[2] * f[1] - u[1] * f[2];
        let k = (d * d - ik::dot(u, u) - ik::dot(f, f)) / 2.0 - p;
        let rho = hypot(q, r);
        let base = r.jatan2(q);
        let spread = clamp(k / rho, -1.0, 1.0).jacos();
        let (mut best, mut best_e) = (j.lo, f64::INFINITY);
        for a in [base + spread, base - spread] {
            let mut e = js::sin(a).jatan2(js::cos(a)) / (j.sign * DEG);
            let off = js::max(js::max(0.0, j.lo - e), e - j.hi);
            e = clamp(e, j.lo, j.hi);
            if off < best_e {
                best = e;
                best_e = off;
            }
        }
        best
    }

    fn reach(&mut self, o: &Pose) -> Reach {
        let sh = o.sh.expect("a placed pose");
        let (rw, s) = (sh.rw, sh.at);
        let c = ik::cross(o.y, o.z);
        let grip_rt = tr(&[-1.0, 0.0, 0.0, GRIP[0], GRIP[1], GRIP[2], EDGE[0], EDGE[1], EDGE[2]]);
        let rh = ik::mul(&[c[0], c[1], c[2], o.y[0], o.y[1], o.y[2], o.z[0], o.z[1], o.z[2]], &grip_rt);
        let palm = ik::apply(&rh, PALM);
        let w = [o.p[0] - palm[0], o.p[1] - palm[1], o.p[2] - palm[2]];
        let d = [w[0] - s[0], w[1] - s[1], w[2] - s[2]];
        self.bend = self.elbow_for(hypot3(d[0], d[1], d[2]));
        let f = ik::apply(&ik::rotation(&self.elbow, &[self.bend]), self.fore);
        let chain = [self.upper[0] + f[0], self.upper[1] + f[1], self.upper[2] + f[2]];
        let vd = ik::dot(self.upper, chain) / ik::dot(chain, chain);
        let offset = [self.upper[0] - chain[0] * vd, self.upper[1] - chain[1] * vd, self.upper[2] - chain[2] * vd];
        self.chain_t = tr(&ik::frame(chain, Some(offset)));
        Reach { rw, s, w, uc: ik::tapply(&rw, ik::norm(d)), blade: ik::tapply(&rw, o.y), pole: ik::tapply(&rw, data::ELBOW_POLE), bend: self.bend, chain_t: self.chain_t }
    }

    fn trial(&self, r: &Reach, phi: f64, ref_: Option<&[f64; 5]>, iters: usize) -> Trial {
        let iters = if iters == 0 { SHOULDER_ITER } else { iters };
        let mut out = Trial { e: self.bend, ..Trial::default() };
        let pole = ik::apply(&ik::axis_angle(r.uc, phi), r.pole);
        let rt = ik::mul(&ik::frame(r.uc, Some(pole)), &self.chain_t);
        if let Some(rf) = ref_ {
            shoulder_to(&self.shoulder, &rt, rf, &mut out.s, iters);
        } else {
            ik::dofs(&self.shoulder, &rt, &mut out.s);
            for k in 0..3 {
                out.s[k] = clamp(out.s[k], self.shoulder.dofs[k].lo, self.shoulder.dofs[k].hi);
            }
        }
        let ru = ik::rotation(&self.shoulder, &out.s);
        let rf = ik::mul(&ru, &ik::rotation(&self.elbow, &[out.e]));
        let k = ik::apply(&ik::mul(&r.rw, &ru), self.upper);
        let f = ik::apply(&ik::mul(&r.rw, &rf), self.fore);
        let (s, w) = (r.s, r.w);
        let miss = hypot3(s[0] + k[0] + f[0] - w[0], s[1] + k[1] + f[1] - w[1], s[2] + k[2] + f[2] - w[2]);
        if let Some(rf_) = ref_ {
            wrist_to(&self.wrist, ik::tapply(&rf, r.blade), rf_, &mut out.w, iters);
        } else {
            ik::aim(&self.wrist, GRIP, ik::tapply(&rf, r.blade), &mut out.w, None, None);
        }
        let blade = ik::apply(&ik::mul(&rf, &ik::rotation(&self.wrist, &out.w)), GRIP);
        let res = clamp(ik::dot(blade, r.blade), -1.0, 1.0).jacos();
        let turn = js::sin(phi).jatan2(js::cos(phi)).abs();
        let twist = out.s[2] / self.shoulder.dofs[2].hi;
        out.cost = MISS_WEIGHT * miss + res + POLE_WEIGHT * turn + TWIST_WEIGHT * twist * twist;
        out
    }

    fn best_swivel(&self, r: &Reach) -> f64 {
        let (mut best, mut best_phi) = (f64::INFINITY, 0.0);
        for i in 0..24 {
            let phi = -PI + (2.0 * PI * i as f64) / 24.0;
            let t = self.trial(r, phi, None, 0);
            if t.cost < best {
                best = t.cost;
                best_phi = phi;
            }
        }
        let mut step = PI / 24.0;
        while step > 0.002 {
            for phi in [best_phi - step, best_phi + step] {
                let t = self.trial(r, phi, None, 0);
                if t.cost < best {
                    best = t.cost;
                    best_phi = phi;
                }
            }
            step /= 2.0;
        }
        best_phi
    }
}

fn shoulder_to(j: &Joint, rt: &M3, ref_: &[f64; 5], q: &mut [f64; 3], iters: usize) {
    const UNIT: [V3; 3] = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    let d = &j.dofs;
    for k in 0..3 {
        q[k] = clamp(ref_[k], d[k].lo, d[k].hi);
    }
    for _ in 0..iters {
        let r1 = ik::axis_turn(d[0].axis, d[0].sign * q[0] * DEG);
        let r2 = ik::axis_turn(d[1].axis, d[1].sign * q[1] * DEG);
        let r3 = ik::axis_turn(d[2].axis, d[2].sign * q[2] * DEG);
        let r23 = ik::mul(&r2, &r3);
        let e_ = ik::tmul(&ik::mul(&r1, &r23), rt);
        let ca = clamp((e_[0] + e_[4] + e_[8] - 1.0) / 2.0, -1.0, 1.0);
        let ang = ca.jacos();
        let sn = js::sin(ang);
        let k = if sn > 1e-6 { ang / (2.0 * sn) } else { 0.5 };
        let e = [(e_[5] - e_[7]) * k, (e_[6] - e_[2]) * k, (e_[1] - e_[3]) * k];
        let mut a = [ik::tapply(&r23, UNIT[d[0].axis]), ik::tapply(&r3, UNIT[d[1].axis]), UNIT[d[2].axis]];
        for m in 0..3 {
            for n in 0..3 {
                a[m][n] *= d[m].sign;
            }
        }
        let (mut mm, mut b) = ([0.0; 9], [0.0; 3]);
        for m in 0..3 {
            b[m] = ik::dot(a[m], e);
            for n in 0..3 {
                mm[3 * m + n] = ik::dot(a[m], a[n]) + if m == n { SHOULDER_DAMP * SHOULDER_DAMP } else { 0.0 };
            }
        }
        let x = solve3(&mm, &b);
        for m in 0..3 {
            q[m] = clamp(q[m] + x[m] / DEG, d[m].lo, d[m].hi);
        }
    }
}
fn wrist_to(j: &Joint, want: V3, ref_: &[f64; 5], w: &mut [f64; 2], iters: usize) {
    const UNIT: [V3; 3] = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    let d = &j.dofs;
    for k in 0..2 {
        w[k] = clamp(ref_[3 + k], d[k].lo, d[k].hi);
    }
    for _ in 0..iters {
        let r1 = ik::axis_turn(d[0].axis, d[0].sign * w[0] * DEG);
        let r2 = ik::axis_turn(d[1].axis, d[1].sign * w[1] * DEG);
        let b = ik::apply(&ik::mul(&r1, &r2), GRIP);
        let e = [want[0] - b[0], want[1] - b[1], want[2] - b[2]];
        let a0 = UNIT[d[0].axis];
        let a1 = ik::apply(&r1, UNIT[d[1].axis]);
        let (s0, s1) = (d[0].sign, d[1].sign);
        let a = [ik::cross([a0[0] * s0, a0[1] * s0, a0[2] * s0], b), ik::cross([a1[0] * s1, a1[1] * s1, a1[2] * s1], b)];
        let m00 = ik::dot(a[0], a[0]) + WRIST_DAMP * WRIST_DAMP;
        let m01 = ik::dot(a[0], a[1]);
        let m11 = ik::dot(a[1], a[1]) + WRIST_DAMP * WRIST_DAMP;
        let (b0, b1) = (ik::dot(a[0], e), ik::dot(a[1], e));
        let det = m00 * m11 - m01 * m01;
        w[0] = clamp(w[0] + (m11 * b0 - m01 * b1) / det / DEG, d[0].lo, d[0].hi);
        w[1] = clamp(w[1] + (m00 * b1 - m01 * b0) / det / DEG, d[1].lo, d[1].hi);
    }
}
fn solve3(m: &[f64; 9], b: &[f64; 3]) -> [f64; 3] {
    let det = |a: &[f64; 9]| a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
    let dd = det(m);
    let mut out = [0.0; 3];
    for c in 0..3 {
        let mut x = *m;
        for r in 0..3 {
            x[3 * r + c] = b[r];
        }
        out[c] = det(&x) / dd;
    }
    out
}

fn carry_pose(kind: CarryKind) -> Pose {
    let k = find(data::CARRIES, kind.name()).or_else(|| find(data::CARRIES, "blade")).unwrap();
    let y = k.y;
    Pose::new(k.p, y, across(k.z.unwrap_or(UP), y))
}

/// A chop: the arm near straight on an arc from up in front to down in front.
/// `slamAt(sig)`: the crouched overhead blow, down at the floor.
fn slam_at(sig: f64) -> Pose {
    let f = (sig + 1.0) / 2.0;
    let arm = 62.0 - 156.0 * f;
    let blade = arm + 60.0 - 5.0 * clamp(f, 0.0, 1.0);
    let r = 0.42 + 0.02 * clamp(f, 0.0, 1.0);
    Pose::new([-0.1, r * s_(arm), r * c_(arm)], [0.0, s_(blade), c_(blade)], [0.0, -c_(blade), s_(blade)])
}
fn chop(sig: f64) -> Pose {
    let f = (sig + 1.0) / 2.0;
    let arm = 45.0 - 120.0 * f;
    let blade = arm + js::max(58.0, 58.0 + 14.0 * f);
    let r = 0.42 + 0.02 * clamp(f, 0.0, 1.0);
    Pose::new([-0.12, r * s_(arm), r * c_(arm)], [0.0, s_(blade), c_(blade)], [0.0, -c_(blade), s_(blade)])
}

fn waist_at(span: &Span, sig: f64) -> [f64; 2] {
    let a0 = span.a[0];
    let Some(via) = span.via.filter(|_| sig < a0) else { return keys_at(span, sig) };
    let k = keys_at(span, a0);
    along(&[span.via_waist.unwrap_or([f64::NAN; 2]), k], clamp01((sig - via) / (a0 - via)))
}
fn keys_at(span: &Span, sig: f64) -> [f64; 2] {
    let w = span.w.unwrap_or(span.a);
    along(span.keys(), clamp01((sig - w[0]) / (w[1] - w[0])))
}
fn pitch_of(s: &Swing) -> f64 {
    if s.pitch.is_finite() { s.pitch } else { 0.0 }
}
fn aimed_height(s: &Swing) -> f64 {
    clamp(SLASH_LEVEL + (if s.is(Style::Fists) { FIST_SPOT } else { AIM_AHEAD }) * js::tan(pitch_of(s)), SLASH_LOW, SLASH_HIGH)
}

impl Cache {
    fn aim_turn(&self, s: &Swing, span: &Span, sig: f64) -> f64 {
        if s.is(Style::Shield) {
            return 0.0;
        }
        let v = s.variant.as_str();
        let pitch = pitch_of(s) / DEG;
        if (v == "chop" || v == "cleave") && !is_stab(s) {
            return clamp(pitch, -CHOP_AIM, CHOP_AIM) * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0]));
        }
        let two = s.is(Style::Blade2);
        if v == "slam" {
            return if two { -CHOP_AIM * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0])) } else { 0.0 };
        }
        if is_low(v) {
            let [lo, hi] = LOW_TILT[two as usize];
            return lerp(hi, lo, clamp01((8.0 - pitch) / 45.0));
        }
        if s.is(Style::Fists) {
            return clamp(self.fist_aim(s, span).0, if v == "hammer" { -HAMMER_DOWN } else { -STAB_AIM }, STAB_AIM);
        }
        if is_stab(s) {
            let dist = if s.is(Style::Fists) && s.aim_dist > 0.0 { s.aim_dist } else { AIM_DIST };
            let height = aimed_height(s);
            let w = keys_at(span, 0.0);
            let at = self.shoulder_of(&[w[0], w[1], 0.0], 0.0).at;
            let (dy, dz, below) = (height - at[1], dist - at[2], SLASH_LEVEL - at[1]);
            return clamp((dy.jatan2(dz) - js::asin(clamp(below / hypot(dy, dz), -1.0, 1.0))) / DEG, -STAB_AIM, STAB_AIM);
        }
        let rest = self.rest_at;
        let (dy, dz) = (aimed_height(s) - rest[1], AIM_DIST - rest[2]);
        let level = SLASH_LEVEL - rest[1];
        let spot = dy.jatan2(dz);
        let turn = (spot - level.jatan2(AIM_DIST - rest[2])) / DEG;
        clamp(turn, -SLASH_TILT[0], SLASH_TILT[1])
    }

    /// fistAim: (turn, spot).
    fn fist_aim(&self, s: &Swing, span: &Span) -> (f64, V3) {
        let w = keys_at(span, 0.0);
        let at = self.shoulder_of(&[w[0], w[1], 0.0], 0.0).at;
        let h = if s.variant == "hammer" && s.height.is_some_and(|h| h > 0.0) { s.height.unwrap() } else { 0.0 };
        let l = SLASH_LEVEL - h;
        let (y0, z0) = (SLASH_LEVEL - at[1], FIST_SPOT - at[2]);
        let r2 = y0 * y0 + z0 * z0;
        let k = js::tan(clamp(pitch_of(s), -1.2, 1.2));
        let a = 1.0 + k * k;
        let b = 2.0 * (k * (l - at[1]) - at[2]);
        let c = (l - at[1]).powi(2) + at[2] * at[2] - r2;
        let disc = b * b - 4.0 * a * c;
        let z = if disc >= 0.0 { (-b + disc.sqrt()) / (2.0 * a) } else { FIST_SPOT };
        let y = l + z * k;
        let turn = ((y - at[1]).jatan2(z - at[2]) - y0.jatan2(z0)) / DEG;
        (turn, [0.0, y, z])
    }

    fn sword_at(&self, s: &Swing, span: &Span, sig: f64, twist: f64) -> Pose {
        let mut o = if s.variant == "slam" { slam_at(sig) } else { chop(sig) };
        let r = ik::mul(&ik::axis_turn(0, -self.aim_turn(s, span, sig) * DEG), &ik::axis_turn(1, twist * DEG));
        o.p = ik::apply(&r, o.p);
        o.y = ik::apply(&r, o.y);
        o.z = ik::apply(&r, o.z);
        o
    }

    fn keyed_arm(&self, s: &Swing, span: &Span, sig: f64) -> [f64; 6] {
        let (at, down) = ((sig + ARM_SPAN) / (2.0 * ARM_SPAN), down_of(s));
        let mut q = along_past(arm_keys(s).unwrap(), at);
        if let Some(low) = find(data::DOWN_KEYS_2H, &s.variant).filter(|_| down > 0.0) {
            let l = along_past(low, at);
            let dofs = self.shoulder.dofs.iter().chain(&self.elbow.dofs).chain(&self.wrist.dofs);
            for (k, d) in dofs.enumerate() {
                q[k] = clamp(lerp(q[k], l[k], down), d.lo, d.hi);
            }
        }
        let j = &self.shoulder;
        let turn = self.aim_turn(s, span, sig);
        if is_stab(s) {
            let w = waist_at(span, sig);
            let rw = ik::rotation(&self.torso, &[w[0], w[1], 0.0]);
            let r = ik::mul(&ik::tmul(&rw, &ik::mul(&ik::axis_turn(0, -turn * DEG), &rw)), &ik::rotation(j, &[q[0], q[1], q[2]]));
            let mut sq = [0.0; 3];
            ik::dofs(j, &r, &mut sq);
            for k in 0..3 {
                q[k] = clamp(sq[k], j.dofs[k].lo, j.dofs[k].hi);
            }
            return q;
        }
        q[0] = clamp(q[0] + turn, j.dofs[0].lo, j.dofs[0].hi);
        q
    }

    fn plan_of(&mut self, s: &Swing, span: &Span) -> (std::rc::Rc<Plan>, Option<std::rc::Rc<Plan>>, f64) {
        let x = plan_aim(s) / PLAN_STEP;
        let i = x.floor();
        let f = x - i;
        let a = self.grid_plan(s, span, i);
        let b = if f > 0.0 { Some(self.grid_plan(s, span, i + 1.0)) } else { None };
        (a, b, f)
    }
    fn grid_plan(&mut self, s: &Swing, span: &Span, i: f64) -> std::rc::Rc<Plan> {
        let key = format!("{}|{}|{}|{}", if s.heavy { "heavy" } else { "light" }, s.variant, js::show(i), js::show(or(span.follow.unwrap_or(0.0), 0.0)));
        if let Some(p) = self.plans.get(&key) {
            return p.clone();
        }
        let mut fake = s.clone();
        fake.style = None;
        fake.pitch = i * PLAN_STEP;
        fake.height = None;
        let plan = std::rc::Rc::new(self.make_plan(&fake, span));
        if self.plans.len() >= 4 * PLAN_KEEP {
            self.plans.clear();
        }
        self.plans.insert(key, plan.clone());
        plan
    }
    fn make_plan(&mut self, s: &Swing, span: &Span) -> Plan {
        let lo = match span.via {
            None => span.a[0],
            Some(v) => js::min(v, span.a[0]),
        };
        let hi = span.a[1] + or(span.follow.unwrap_or(0.0), 0.0);
        let ring: [f64; PLAN_RING] = std::array::from_fn(|j| -PI + (2.0 * PI * j as f64) / PLAN_RING as f64);
        let mut reaches = Vec::with_capacity(PLAN_N);
        let mut cost = vec![[0.0; PLAN_RING]; PLAN_N];
        let mut total = vec![[0.0; PLAN_RING]; PLAN_N];
        let mut from = vec![[0usize; PLAN_RING]; PLAN_N];
        for i in 0..PLAN_N {
            let sig = lo + ((hi - lo) * i as f64) / (PLAN_N - 1) as f64;
            let w = waist_at(span, sig);
            let sh = self.shoulder_of(&[w[0], w[1], 0.0], 0.0);
            let mut o = self.sword_at(s, span, sig, w[0]);
            o.p = add(sh.at, o.p);
            o.sh = Some(sh);
            let r = self.reach(&o);
            reaches.push(r);
            for (j, &phi) in ring.iter().enumerate() {
                cost[i][j] = self.trial(&r, phi, None, 0).cost;
            }
            for j in 0..PLAN_RING {
                if i == 0 {
                    total[i][j] = cost[i][j];
                    continue;
                }
                let mut best = f64::INFINITY;
                for k in 0..PLAN_RING {
                    let d = (ring[j] - ring[k]).abs();
                    let turn = js::min(d, 2.0 * PI - d);
                    let t = total[i - 1][k] + PLAN_SMOOTH * turn * turn;
                    if t < best {
                        best = t;
                        from[i][j] = k;
                    }
                }
                total[i][j] = best + cost[i][j];
            }
        }
        let mut j = 0;
        for k in 1..PLAN_RING {
            if total[PLAN_N - 1][k] < total[PLAN_N - 1][j] {
                j = k;
            }
        }
        let mut pick = [0usize; PLAN_N];
        for i in (0..PLAN_N).rev() {
            pick[i] = j;
            j = from[i][j];
        }
        let mut plan = Plan { lo, hi, phi: [0.0; PLAN_N], q: [0.0; 5 * PLAN_N] };
        for i in 0..PLAN_N {
            let r = reaches[i];
            self.bend = r.bend;
            self.chain_t = r.chain_t;
            let mut p = ring[pick[i]];
            let mut best = cost[i][pick[i]];
            let mut s_ = PI / PLAN_RING as f64 / 2.0;
            while s_ > 0.01 {
                for q in [p - s_, p + s_] {
                    let t = self.trial(&r, q, None, 0);
                    if t.cost < best {
                        best = t.cost;
                        p = q;
                    }
                }
                s_ /= 2.0;
            }
            if i > 0 {
                p -= 2.0 * PI * js::round((p - plan.phi[i - 1]) / (2.0 * PI));
            }
            plan.phi[i] = p;
            let t0 = self.trial(&r, p, None, 0);
            let wrist = t0.w;
            let mut t = t0;
            if i > 0 {
                let rf = [plan.q[5 * i - 5], plan.q[5 * i - 4], plan.q[5 * i - 3], wrist[0], wrist[1]];
                t = self.trial(&r, p, Some(&rf), 8);
            }
            plan.q[5 * i..5 * i + 3].copy_from_slice(&t.s);
            plan.q[5 * i + 3..5 * i + 5].copy_from_slice(&wrist);
        }
        plan
    }

    fn solve_arm(&mut self, a: &mut Angles, o: &Pose) {
        let [sh, el, wr, fi] = self.arm[1];
        let q = match o.arm {
            Some(q) => q,
            None => {
                let r = self.reach(o);
                let t = self.trial(&r, o.phi, o.ref_.as_ref(), 0);
                [t.s[0], t.s[1], t.s[2], t.e, t.w[0], t.w[1]]
            }
        };
        if let (Some(sh), Some(el), Some(wr)) = (sh, el, wr) {
            a.v[sh][0] = q[0];
            a.v[sh][1] = q[1];
            a.v[sh][2] = q[2];
            a.v[el][0] = q[3];
            a.v[wr][0] = q[4];
            a.v[wr][1] = q[5];
        }
        if let Some(fi) = fi {
            a.v[fi][0] = HOLD_CURL;
        }
    }
    /// solveArm's answer alone (the arm's six).
    fn solved(&mut self, o: &Pose) -> [f64; 6] {
        match o.arm {
            Some(q) => q,
            None => {
                let r = self.reach(o);
                let t = self.trial(&r, o.phi, o.ref_.as_ref(), 0);
                [t.s[0], t.s[1], t.s[2], t.e, t.w[0], t.w[1]]
            }
        }
    }
}

fn plan_aim(s: &Swing) -> f64 {
    let v = s.variant.as_str();
    let p = pitch_of(s);
    if v == "slam" {
        return 0.0;
    }
    if is_stab(s) || v == "chop" {
        let most = (if v == "chop" { CHOP_AIM } else { STAB_AIM }) * DEG;
        return clamp(p, -most, most);
    }
    js::atan((aimed_height(s) - SLASH_LEVEL) / AIM_AHEAD)
}
fn swivel_at(plan: &(std::rc::Rc<Plan>, Option<std::rc::Rc<Plan>>, f64), sig: f64, o: &mut Pose) {
    let (a, b, f) = (&plan.0, &plan.1, plan.2);
    let x = clamp01((sig - a.lo) / (a.hi - a.lo)) * (PLAN_N - 1) as f64;
    let i = js::min((PLAN_N - 2) as f64, x.floor()) as usize;
    let t = x - i as f64;
    o.phi = lerp(a.phi[i], a.phi[i + 1], t);
    let mut r = [0.0; 5];
    for k in 0..5 {
        r[k] = lerp(a.q[5 * i + k], a.q[5 * i + 5 + k], t);
    }
    if let Some(b) = b {
        let turn = 2.0 * PI * js::round((b.phi[0] - a.phi[0]) / (2.0 * PI));
        o.phi = lerp(o.phi, lerp(b.phi[i], b.phi[i + 1], t) - turn, f);
        for k in 0..5 {
            r[k] = lerp(r[k], lerp(b.q[5 * i + k], b.q[5 * i + 5 + k], t), f);
        }
    }
    o.ref_ = Some(r);
}

/// waistOf: [twist, lean, weight].
fn waist_of(span: &Span, stage: Stage, u: f64, s: &Swing) -> [f64; 3] {
    let (a0, a1) = (span.a[0], span.a[1]);
    let w2 = |w: [f64; 2], k: f64| [w[0], w[1], k];
    match stage {
        Stage::Active => w2(keys_at(span, lerp(a0, a1, rush(s, u))), 1.0),
        Stage::Windup => {
            if let Some(vw) = span.via_waist {
                let w: [f64; 2] = along(&[vw, keys_at(span, a0)], smoothstep(clamp01((u - DRAW_AT) / (1.0 - DRAW_AT))));
                w2(w, smoothstep(clamp01(u / DRAW_AT)))
            } else {
                w2(keys_at(span, a0), smoothstep(u))
            }
        }
        _ => {
            let st = stopped(s);
            let follow = st.is_none() && span.follow.is_some();
            let w = keys_at(span, lerp(a0, a1, end_at(s)));
            w2(w, if stage == Stage::Done { 0.0 } else { 1.0 - smoothstep(if follow { clamp01((u - FOLLOW_FOR) / (1.0 - FOLLOW_FOR)) } else { u }) })
        }
    }
}

fn place(mut o: Pose, sh: &Sh) -> Pose {
    o.p = add(sh.at, o.p);
    o.sh = Some(*sh);
    o
}
fn between(a: Pose, b: Pose, w: f64) -> Pose {
    let p = [lerp(a.p[0], b.p[0], w), lerp(a.p[1], b.p[1], w), lerp(a.p[2], b.p[2], w)];
    let y = ik::norm([lerp(a.y[0], b.y[0], w), lerp(a.y[1], b.y[1], w), lerp(a.y[2], b.y[2], w)]);
    let z = across([lerp(a.z[0], b.z[0], w), lerp(a.z[1], b.z[1], w), lerp(a.z[2], b.z[2], w)], y);
    let mut o = Pose::new(p, y, z);
    o.sh = a.sh;
    o.between = Some(Box::new((a, b, w)));
    o
}

fn fit_at(s: &Swing, stage: Stage, u: f64) -> f64 {
    let m = s.fit.filter(|m| m.is_finite()).unwrap_or(0.0);
    if m == 0.0 || !fits(s) {
        return 0.0;
    }
    if !s.fit_ease {
        return m;
    }
    match stage {
        Stage::Windup | Stage::Hold => 0.0,
        Stage::Active => m * smoothstep(clamp01(u / FIT_EASE)),
        _ => m,
    }
}

impl Cache {
    fn lean_for(&self, twist: f64, lean: f64, side: f64, shift: f64, room: [f64; 2]) -> f64 {
        let z = |b: f64| self.shoulder_of(&[twist, b, side], 0.0).at[2];
        let z0 = z(lean);
        let (lo, hi) = (lean + js::min(0.0, room[0]), lean + js::max(0.0, room[1]));
        let (mut a, mut b) = (lo, hi);
        let (za, zb) = (z(a) - z0, z(b) - z0);
        if shift >= zb {
            return hi - lean;
        }
        if shift <= za {
            return lo - lean;
        }
        for _ in 0..24 {
            let m = (a + b) / 2.0;
            if z(m) - z0 < shift {
                a = m;
            } else {
                b = m;
            }
        }
        (a + b) / 2.0 - lean
    }
    /// `fitRange(rig, swing)`: [most back, most in] metres the waist alone
    /// carries its arc (None: not fitted).
    pub fn fit_range(&self, s: &Swing) -> Option<[f64; 2]> {
        if !fits(s) {
            return None;
        }
        let span = span_of(s)?;
        let mid = keys_at(&span, 0.0);
        let d = self.torso.dofs[1];
        let lo = min_of(span.keys().iter().map(|k| k[1]));
        let hi = max_of(span.keys().iter().map(|k| k[1]));
        let z = |b: f64| self.shoulder_of(&[mid[0], b, 0.0], 0.0).at[2];
        let z0 = z(mid[1]);
        Some([js::min(0.0, z(mid[1] + js::min(0.0, d.lo - lo)) - z0), js::max(0.0, z(mid[1] + js::max(0.0, d.hi - hi)) - z0)])
    }
    fn fit_lean(&self, s: &Swing, span: Option<&Span>, stage: Stage, u: f64) -> f64 {
        let Some(span) = span else { return 0.0 };
        let (st, uu) = if stage == Stage::Hold { (Stage::Windup, 1.0) } else { (stage, u) };
        let shift = fit_at(s, st, uu);
        if shift == 0.0 || shift.is_nan() {
            return 0.0;
        }
        let w = waist_of(span, st, uu, s);
        if !(w[2] > 0.0) {
            return 0.0;
        }
        let mid = keys_at(span, 0.0);
        let d = self.torso.dofs[1];
        let lo = min_of(span.keys().iter().map(|k| k[1]));
        let hi = max_of(span.keys().iter().map(|k| k[1]));
        self.lean_for(mid[0], mid[1], 0.0, shift, [d.lo - lo, d.hi - hi]) * w[2]
    }
    fn unlean(&self, q: &mut [f64; 6], sh: &Sh, lean: f64) {
        let j = &self.shoulder;
        let r0 = ik::rotation(&self.torso, &[sh.waist[0], sh.waist[1] - lean, sh.side]);
        let r = ik::mul(&ik::tmul(&sh.rw, &r0), &ik::rotation(j, &[q[0], q[1], q[2]]));
        let mut u = [0.0; 3];
        ik::dofs(j, &r, &mut u);
        for k in 0..3 {
            q[k] = clamp(u[k], j.dofs[k].lo, j.dofs[k].hi);
        }
    }

    fn keyed_at(&self, s: &Swing, span: &Span, sig: f64, sh: &Sh, lean: f64) -> Pose {
        let mut q = self.keyed_arm(s, span, sig);
        if lean != 0.0 && !lean.is_nan() {
            self.unlean(&mut q, sh, lean);
        }
        let (p, y, z) = self.arm_sword(&q);
        let mut o = Pose::new(ik::apply(&sh.rw, p), ik::apply(&sh.rw, y), ik::apply(&sh.rw, z));
        o.arm = Some(q);
        place(o, sh)
    }

    fn held_pose(&mut self, kind: CarryKind, sh: &Sh) -> Pose {
        let k = self.carry_for(kind);
        let mut o = carry_pose(kind);
        o.phi = k.0;
        o.ref_ = Some(k.1);
        place(o, sh)
    }

    fn pose_at(&mut self, s: Option<&Swing>, stage: Stage, u: f64, sh: &Sh, carried: Option<CarryKind>) -> Pose {
        let span = s.filter(|s| known(s)).and_then(span_of);
        let kind = s.and_then(|s| s.carry).or(carried).unwrap_or(CarryKind::Blade);
        let (Some(s), Some(span)) = (s, span) else { return self.held_pose(kind, sh) };
        if stage == Stage::Done {
            return self.held_pose(kind, sh);
        }
        let (a0, a1) = (span.a[0], span.a[1]);
        let lean = self.fit_lean(s, Some(&span), stage, u);
        let plan = if arm_keys(s).is_some() { None } else { Some(self.plan_of(s, &span)) };
        let on = |c: &mut Cache, sig: f64| -> Pose {
            match &plan {
                None => c.keyed_at(s, &span, sig, sh, lean),
                Some(p) => {
                    let mut o = c.sword_at(s, &span, sig, sh.waist[0]);
                    swivel_at(p, sig, &mut o);
                    place(o, sh)
                }
            }
        };
        if stage == Stage::Active {
            return on(self, lerp(a0, a1, rush(s, u)));
        }
        if stage == Stage::Windup {
            let Some(via) = span.via else {
                let h = self.held_pose(kind, sh);
                return between(h, on(self, a0), smoothstep(u));
            };
            if u < DRAW_AT {
                let h = self.held_pose(kind, sh);
                return between(h, on(self, via), smoothstep(u / DRAW_AT));
            }
            return on(self, lerp(via, a0, smoothstep((u - DRAW_AT) / (1.0 - DRAW_AT))));
        }
        let st = stopped(s);
        let Some(follow) = span.follow.filter(|_| st.is_none()) else {
            let a = on(self, lerp(a0, a1, end_at(s)));
            let h = self.held_pose(kind, sh);
            return between(a, h, smoothstep(u));
        };
        let end = a1 + follow;
        if u < FOLLOW_FOR {
            let f = u / FOLLOW_FOR;
            return on(self, a1 + follow * (1.0 - (1.0 - f) * (1.0 - f)));
        }
        let a = on(self, end);
        let h = self.held_pose(kind, sh);
        between(a, h, smoothstep((u - FOLLOW_FOR) / (1.0 - FOLLOW_FOR)))
    }

    fn posed_in(&mut self, a: &Angles, s: Option<&Swing>, t: f64, carried: Option<CarryKind>) -> Pose {
        let ph = staged(s.map_or(DONE, |s| phase(s, t)));
        let sh = self.shoulder_of_angles(a);
        self.pose_at(s, ph.stage, ph.u, &sh, carried)
    }
}

/// holdLife: [twist, lean].
fn hold_life(s: &Swing, span: &Span, ph: Phase, t: f64) -> [f64; 2] {
    let (mut at, mut fade) = (t, 1.0);
    if ph.stage == Stage::Active && s.hold_ms > 0.0 {
        at = active_start(s);
        fade = 1.0 - smoothstep(clamp01(ph.u / RELEASE_EASE));
    } else if ph.stage != Stage::Hold {
        return [0.0, 0.0];
    }
    let since = at - s.t0 - s.windup;
    let k = clamp01(since / s.charge_ms) * fade;
    let w = span.keys();
    let d = w[0][0] - w[w.len() - 1][0];
    let sign = if d > 0.0 {
        1.0
    } else if d < 0.0 {
        -1.0
    } else {
        d
    };
    [sign * HOLD_WIND * k, HOLD_TREMOR * k * js::sin((2.0 * PI * HOLD_HZ * since) / 1000.0)]
}

fn mix_q(a: &[f64; 6], b: &[f64; 6], w: f64) -> [f64; 6] {
    std::array::from_fn(|k| lerp(a[k], b[k], w))
}
fn put_arm(a: &mut Angles, arm: &[Option<usize>; 4], q: &[f64; 6]) {
    let (Some(s), Some(e), Some(w)) = (arm[0], arm[1], arm[2]) else { return };
    a.v[s][0] = q[0];
    a.v[s][1] = q[1];
    a.v[s][2] = q[2];
    a.v[e][0] = q[3];
    a.v[w][0] = q[4];
    a.v[w][1] = q[5];
}
fn get_arm(a: &Angles, arm: &[Option<usize>; 4]) -> [f64; 6] {
    let (s, e, w) = (arm[0].unwrap(), arm[1].unwrap(), arm[2].unwrap());
    [a.v[s][0], a.v[s][1], a.v[s][2], a.v[e][0], a.v[w][0], a.v[w][1]]
}
fn has_arm(arm: &[Option<usize>; 4]) -> bool {
    arm[0].is_some() && arm[1].is_some() && arm[2].is_some()
}

// ---- the pose ----

impl Cache {
    /// `apply(rig, angles, swing, t, weapon, hand, grip, paired)`.
    pub fn apply(&mut self, rig: &Rig, a: &mut Angles, s: Option<&Swing>, t: f64, w: Option<&Row>, left: bool, grip: Option<f64>, paired: bool) {
        self.posed_arm(rig, a, s, t, w, left, grip, paired);
        if let Some(s) = s.filter(|s| matches!(s.style, Some(Style::Spear | Style::Spear1 | Style::Dagger))) {
            clear_stroke(rig, a, s, t, w);
        } else if !s.is_some_and(is_ground) {
            clear(rig, a, w, s.map(Swing::st), s.map_or(1.0, |s| firmness(s, t)));
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn posed_arm(&mut self, rig: &Rig, a: &mut Angles, s: Option<&Swing>, t: f64, w: Option<&Row>, left: bool, grip: Option<f64>, paired: bool) {
        if self.torso_j.is_none() || !has_arm(&self.arm[1]) {
            return;
        }
        if let Some(s) = s.filter(|s| is_ground(s)) {
            return self.ground_blow(a, s, t);
        }
        if s.map_or(left, |s| s.left) && mirrors(s, w, grip) {
            return self.left_handed(rig, a, s, t, w, grip, paired);
        }
        self.right_handed(rig, a, s, t, w, grip, paired)
    }

    fn left_handed(&mut self, rig: &Rig, a: &mut Angles, s: Option<&Swing>, t: f64, w: Option<&Row>, grip: Option<f64>, paired: bool) {
        let l = self.arm[0];
        if !has_arm(&l) {
            return;
        }
        let r = self.arm[1];
        let tw = self.torso_j.unwrap();
        let keep = get_arm(a, &r);
        let rf = r[3].map(|f| a.v[f][0]);
        a.v[tw][0] = -a.v[tw][0];
        a.v[tw][2] = -a.v[tw][2];
        let twin = s.map(twin_of);
        self.right_handed(rig, a, twin.as_ref(), t, w, grip, paired);
        a.v[tw][0] = -a.v[tw][0];
        a.v[tw][2] = -a.v[tw][2];
        let solved = get_arm(a, &r);
        put_arm(a, &l, &solved);
        if let (Some(f), Some(lf)) = (r[3], l[3]) {
            a.v[lf][0] = a.v[f][0];
        }
        put_arm(a, &r, &keep);
        if let (Some(f), Some(v)) = (r[3], rf) {
            a.v[f][0] = v;
        }
    }

    fn right_handed(&mut self, rig: &Rig, a: &mut Angles, s: Option<&Swing>, t: f64, w: Option<&Row>, grip: Option<f64>, paired: bool) {
        if s.is_some_and(|s| s.is(Style::Fists)) || (s.is_none() && w.is_some() && carry_of(w, None, false) == CarryKind::Fists) {
            return self.fists(rig, a, s, t);
        }
        if let Some(sw) = s.filter(|s| s.is(Style::Spear) || s.is(Style::Spear1)) {
            return self.stroke_pose(a, s, t, w, sw.st(), CarryKind::Short);
        }
        if s.is_none() && w.is_some() {
            let k = carry_of(w, grip, false);
            if k == CarryKind::Spear || k == CarryKind::Spear1 {
                return self.stroke_pose(a, None, t, w, if k == CarryKind::Spear { Style::Spear } else { Style::Spear1 }, CarryKind::Short);
            }
        }
        let mut carried = w.map(|_| carry_of(w, grip, paired));
        let mut s = s;
        if let Some(sw) = s.filter(|s| s.is(Style::Dagger)) {
            let side = sw.carry == Some(CarryKind::Side);
            if phase(sw, t).stage != Stage::Done {
                return self.stroke_pose(a, s, t, w, Style::Dagger, if side { CarryKind::Side } else { CarryKind::Short });
            }
            carried = if side { Some(CarryKind::Side) } else { carried.or(sw.carry) };
            s = None;
        }
        let tw = self.torso_j.unwrap();
        if let Some((sw, span)) = s.filter(|s| known(s) && !s.is(Style::Shield)).and_then(|sw| span_of(sw).map(|sp| (sw, sp))) {
            let ph = phase(sw, t);
            let st = staged(ph);
            let w = waist_of(&span, st.stage, st.u, sw);
            a.v[tw][0] = a.v[tw][0] * (1.0 - w[2]) + w[0] * w[2];
            a.v[tw][1] = a.v[tw][1] * (1.0 - w[2]) + w[1] * w[2];
            a.v[tw][1] += self.fit_lean(sw, Some(&span), st.stage, st.u);
            let life = hold_life(sw, &span, ph, t);
            if life[0] != 0.0 || life[1] != 0.0 {
                let d = &self.torso.dofs;
                a.v[tw][0] = clamp(a.v[tw][0] + life[0], d[0].lo, d[0].hi);
                a.v[tw][1] = clamp(a.v[tw][1] + life[1], d[1].lo, d[1].hi);
            }
        }
        let o = self.posed_in(a, s, t, carried);
        let Some(bw) = o.between else { return self.solve_arm(a, &o) };
        let (pa, pb, wt) = *bw;
        let from = self.solved(&pa);
        self.solve_arm(a, &pa);
        self.solve_arm(a, &pb);
        let r = self.arm[1];
        let (sh, el, wr) = (r[0].unwrap(), r[1].unwrap(), r[2].unwrap());
        for k in 0..3 {
            a.v[sh][k] = lerp(from[k], a.v[sh][k], wt);
        }
        a.v[el][0] = lerp(from[3], a.v[el][0], wt);
        a.v[wr][0] = lerp(from[4], a.v[wr][0], wt);
        a.v[wr][1] = lerp(from[5], a.v[wr][1], wt);
    }
}

/// How hard a two-handed swing keeps its line against the body's push at
/// `t`: its strokes are keyed clear of the body, so it firms as the swing
/// winds up and eases as the arm comes back to its carry; between, a cut's
/// grip gives a little and a thrust's not at all (the server pierces only
/// along the blade, and the second hand could not follow a grip pushed
/// aside).
const FIRM: f64 = 10000.0;
const FIRM_CUT: f64 = 60.0;
const FIRM_OUT: f64 = 160.0;
fn firmness(s: &Swing, t: f64) -> f64 {
    let to = active_end(s) + js::max(0.0, s.recover - FIRM_OUT);
    let u = if t < to { (t - s.t0) / s.windup } else { 1.0 - (t - to) / FIRM_OUT };
    let u = clamp(u, 0.0, 1.0);
    let v = u * u * (3.0 - 2.0 * u);
    let most = if matches!(s.variant.as_str(), "stab" | "lunge") { FIRM } else { FIRM_CUT };
    1.0 + (most - 1.0) * v * v * v
}

/// How far a handle reaches behind the palm, metres.
const HANDLE: f64 = 0.12;
/// `clear(rig, angles, weapon, kind, firm)`: the right arm with `w` in both
/// hands moved out of the body it was posed in (crate::clear); the other
/// styles are left as posed.
fn clear(rig: &Rig, a: &mut Angles, w: Option<&Row>, kind: Option<Style>, firm: f64) {
    if w.map(|w| style(Some(w), None)).or(kind) != Some(Style::Blade2) {
        return;
    }
    let held = w.map_or_else(Default::default, |w| crate::clear::Held { back: HANDLE, ahead: base_ahead(w) / 1000.0 + w.len / 1000.0, firm });
    crate::clear::arm(rig, a, false, crate::clear::Held { firm, ..held }, false);
}

/// `clearStroke(rig, angles, swing, t, weapon)`: a stroke's arm (the
/// spear's, the dagger's) and what it holds moved out of the body on the way
/// to its path and back from it; the path itself is never touched.
fn clear_stroke(rig: &Rig, a: &mut Angles, s: &Swing, t: f64, w: Option<&Row>) {
    let Some(w) = w else { return };
    let ph = phase(s, t);
    let u = match ph.stage {
        Stage::Windup => clamp01(ph.u),
        Stage::Recover => clamp01(1.0 - (ph.u * s.recover) / FIRM_OUT),
        _ => return,
    };
    let v = u * u * (3.0 - 2.0 * u);
    let grip = w.grip_mm / 1000.0;
    let len = or(w.len, 0.0) / 1000.0;
    let (back, ahead) = match s.st() {
        Style::Dagger => (0.0, len + grip),
        Style::Spear1 => (0.0, 0.0),
        _ => (grip, len),
    };
    let left = s.left && !s.is(Style::Spear);
    crate::clear::arm(rig, a, left, crate::clear::Held { back, ahead, firm: 1.0 + (FIRM - 1.0) * v * v * v }, false);
}

fn mirrors(s: Option<&Swing>, w: Option<&Row>, grip: Option<f64>) -> bool {
    let st = match s {
        Some(s) => Some(match s.st() {
            Style::Fists => "fists",
            Style::Spear => "spear",
            Style::Blade2 => "blade2",
            _ => "other",
        }),
        None => w.map(|_| carry_of(w, grip, false).name()),
    };
    st != Some("fists") && st != Some("spear") && st != Some("blade2")
}
fn twin_of(s: &Swing) -> Swing {
    let mut t = s.clone();
    t.variant = mirror_variant(&s.variant).into();
    t.left = false;
    t
}

// ---- strokes: the spear's thrusts and the dagger's stabs ----

fn stroke_dir(pitch: f64, yaw: f64) -> V3 {
    [s_(yaw) * c_(pitch), s_(pitch), c_(yaw) * c_(pitch)]
}

/// A stroke's family of paths: (name, path, the arm's reference keys).
pub type Family = &'static [(&'static str, StrokePath, Keys)];
struct Stroke {
    style: Style,
    variants: &'static [(&'static str, StrokeVariant)],
    fallback: &'static str,
    aim: f64,
    ahead: f64,
    low_draw: f64,
}
fn stroke_of(st: Style) -> Stroke {
    match st {
        Style::Spear1 => Stroke { style: st, variants: data::SPEAR_VARIANTS, fallback: "thrust", aim: SPEAR_AIM_TURN, ahead: 0.0, low_draw: SPEAR_LOW_DRAW },
        Style::Dagger => Stroke { style: st, variants: data::DAGGER_VARIANTS, fallback: "stab", aim: 6.0, ahead: DAGGER_AHEAD, low_draw: 0.0 },
        _ => Stroke { style: Style::Spear, variants: data::SPEAR_VARIANTS, fallback: "thrust", aim: SPEAR_AIM_TURN, ahead: 0.0, low_draw: SPEAR_LOW_DRAW },
    }
}
impl Stroke {
    fn family(&self, fam: &str) -> Family {
        match self.style {
            Style::Spear1 => match fam {
                "down" => data::SPEAR1_DOWN_PATHS,
                "drive" => data::SPEAR1_DRIVE_PATHS,
                _ => data::SPEAR1_PATHS,
            },
            Style::Dagger => find(data::DAGGER_PATHS, fam).unwrap_or(data::DAGGER_PATHS[0].1),
            _ => match fam {
                "down" => data::SPEAR_DOWN_PATHS,
                "drive" => data::SPEAR_DRIVE_PATHS,
                _ => data::SPEAR_PATHS,
            },
        }
    }
    fn lever(&self, w: Option<&Row>) -> f64 {
        if self.style == Style::Dagger { dagger_lever(w) } else { spear_length(w) }
    }
    fn variant(&self, v: &str) -> StrokeVariant {
        find(self.variants, v).or_else(|| find(self.variants, self.fallback)).unwrap()
    }
}
fn stroke_start(st: Style, variant: &str, heavy: bool, floor: f64, k: f64) -> f64 {
    let v = stroke_of(st).variant(variant);
    let s0 = v.start[heavy as usize];
    js::max(floor, s0 + (v.full - s0) * smoothstep(clamp01(k)))
}
fn stroke_mid(st: Style, variant: &str) -> f64 {
    (stroke_start(st, variant, false, 0.0, 0.0) + 1.0) / 2.0
}
fn path_palm(p: &StrokePath, s: f64) -> V3 {
    let Some(via) = p.via else { return std::array::from_fn(|k| p.from[k] + (p.to[k] - p.from[k]) * s) };
    let (a, b, c) = ((1.0 - s) * (1.0 - s), 2.0 * (1.0 - s) * s, s * s);
    std::array::from_fn(|k| a * p.from[k] + b * via[k] + c * p.to[k])
}
fn path_dir(p: &StrokePath, s: f64) -> V3 {
    if !(p.turn > 0.0) {
        return stroke_dir(p.pitch, p.yaw);
    }
    let k = smoothstep(clamp01(s / p.turn));
    stroke_dir(lerp(p.pitch0, p.pitch, k), lerp(p.yaw0, p.yaw, k))
}
fn path_point(p: &StrokePath, s: f64, lever: f64) -> V3 {
    let d = path_dir(p, s);
    let m = path_palm(p, s);
    std::array::from_fn(|k| m[k] + lever * d[k])
}

/// A stroke's path for an aim: the blend and its arm's reference.
#[derive(Clone, Copy, Debug)]
struct MixedPath {
    path: StrokePath,
    low: f64,
    lo: Keys,
    hi: Option<Keys>,
    k: f64,
}
impl MixedPath {
    fn ref_(&self, s: f64) -> [f64; 6] {
        let mut r: [f64; 6] = along(self.lo, s);
        if let Some(hi) = self.hi {
            let q: [f64; 6] = along(hi, s);
            for j in 0..6 {
                r[j] += (q[j] - r[j]) * self.k;
            }
        }
        r
    }
}
fn stroke_path(paths: Family, height: f64, mid: f64, lever: f64) -> MixedPath {
    let mut list: Vec<(&str, StrokePath, Keys, f64)> = paths.iter().map(|(n, p, r)| (*n, *p, *r, path_point(p, mid, lever)[1])).collect();
    list.sort_by(|a, b| a.3.partial_cmp(&b.3).unwrap_or(std::cmp::Ordering::Equal));
    if list.len() == 1 {
        return MixedPath { path: list[0].1, low: 0.0, lo: list[0].2, hi: None, k: 0.0 };
    }
    let mut i = 0;
    while i < list.len() - 2 && height > list[i + 1].3 {
        i += 1;
    }
    let (lo, hi) = (&list[i], &list[i + 1]);
    let k = clamp01((height - lo.3) / (hi.3 - lo.3));
    let mix = |x: f64, y: f64| x + (y - x) * k;
    let (a, b) = (&lo.1, &hi.1);
    let path = StrokePath {
        from: std::array::from_fn(|j| mix(a.from[j], b.from[j])),
        via: None,
        to: std::array::from_fn(|j| mix(a.to[j], b.to[j])),
        pitch0: 0.0,
        yaw0: 0.0,
        pitch: mix(a.pitch, b.pitch),
        yaw: mix(a.yaw, b.yaw),
        turn: 0.0,
        waist: std::array::from_fn(|j| [mix(a.waist[j][0], b.waist[j][0]), mix(a.waist[j][1], b.waist[j][1])]),
        side: None,
    };
    MixedPath { path, low: if lo.0 == "low" { 1.0 - k } else { 0.0 }, lo: lo.2, hi: Some(hi.2), k }
}

/// strokeAimOf's: the path for the aim, its middle, the turn and the floor.
#[derive(Clone, Copy, Debug)]
struct StrokeAim {
    path: MixedPath,
    pv: V3,
    x: M3,
    yaw: f64,
    floor: f64,
}
/// `strafed(aim, p)`: a strafing thrust turned to its side about the spine.
fn strafed(aim: &StrokeAim, p: V3) -> V3 {
    if aim.yaw != 0.0 {
        ik::apply(&ik::axis_turn(1, aim.yaw * DEG), p)
    } else {
        p
    }
}
fn stroke_aimed(s: &Swing, stroke: &Stroke) -> f64 {
    if stroke.ahead != 0.0 {
        clamp(SLASH_LEVEL + stroke.ahead * js::tan(clamp(pitch_of(s), -1.3, 1.3)), SLASH_LOW, SLASH_HIGH)
    } else {
        aimed_height(s)
    }
}
fn stroke_aim_of(s: &Swing, lever: f64) -> StrokeAim {
    let stroke = stroke_of(s.st());
    let v = stroke.variant(&s.variant);
    let aimed = js::max(SLASH_LOW, stroke_aimed(s, &stroke) - v.drop);
    let mid = stroke_mid(s.st(), &s.variant);
    let fam = v.family.unwrap_or(stroke.fallback);
    let path = stroke_path(stroke.family(fam), aimed, mid, lever);
    let pv = path_palm(&path.path, mid);
    let spot = path_point(&path.path, mid, lever);
    let (dy, dz) = (spot[1] - pv[1], spot[2] - pv[2]);
    let r = hypot(dy, dz);
    let want = clamp(aimed - pv[1], -0.95 * r, 0.95 * r);
    let most = v.aim.unwrap_or(stroke.aim);
    let turn = clamp((want.jatan2((r * r - want * want).sqrt()) - dy.jatan2(dz)) / DEG, -most, most);
    StrokeAim { path, pv, x: ik::axis_turn(0, -turn * DEG), yaw: v.yaw, floor: stroke.low_draw * clamp01((path.low - LOW_FROM) / (1.0 - LOW_FROM - 0.1)) }
}
struct Target {
    p: V3,
    d: V3,
    w: [f64; 3],
    ref_: [f64; 6],
}
impl Cache {
    fn stroke_target(&self, aim: &StrokeAim, s: f64, side: f64) -> Target {
        let path = &aim.path.path;
        let w = path.waist;
        let d = &self.torso.dofs;
        let tw = clamp(lerp(w[0][0], w[1][0], s) + aim.yaw, d[0].lo + 1.0, d[0].hi - 1.0);
        let ln = clamp(lerp(w[0][1], w[1][1], s), d[1].lo + 1.0, d[1].hi - 1.0);
        let pv = aim.pv;
        let pp = path_palm(path, s);
        let p = ik::apply(&aim.x, [pp[0] - pv[0], pp[1] - pv[1], pp[2] - pv[2]]);
        Target { p: strafed(aim, add(p, pv)), d: strafed(aim, ik::apply(&aim.x, path_dir(path, s))), w: [tw, ln, path.side.map_or(or(side, 0.0), |p| clamp(lerp(p[0], p[1], s), d[2].lo + 1.0, d[2].hi - 1.0))], ref_: aim.path.ref_(s) }
    }

    fn stroke_arm(&self, w: &[f64; 3], p_: V3, d_: V3, length: f64, ref_: &[f64; 6], iters: usize) -> [f64; 6] {
        let dofs: Vec<crate::rig::Dof> = self.shoulder.dofs.iter().chain(self.elbow.dofs.iter()).chain(self.wrist.dofs.iter()).copied().collect();
        let sh = self.shoulder_of(w, 0.0);
        let (r, at) = (sh.rw, sh.at);
        let lever = js::max(length, STROKE_TURN_LEVER);
        let miss = |x: &[f64; 6]| -> [f64; 6] {
            let (op, oy, _) = self.arm_sword(x);
            let (p, y) = (ik::apply(&r, op), ik::apply(&r, oy));
            let mut out = [0.0; 6];
            for k in 0..3 {
                let e = p[k] + at[k] - p_[k];
                out[k] = SPEAR_PALM * e;
                out[3 + k] = e + lever * (y[k] - d_[k]);
            }
            out
        };
        let mut q: [f64; 6] = std::array::from_fn(|k| clamp(ref_[k], dofs[k].lo, dofs[k].hi));
        for _ in 0..iters {
            let r0 = miss(&q);
            let mut jac = [[0.0; 6]; 6];
            for j in 0..6 {
                let mut x = q;
                x[j] += SPEAR_STEP;
                let rj = miss(&x);
                for k in 0..6 {
                    jac[j][k] = (rj[k] - r0[k]) / SPEAR_STEP;
                }
            }
            let mut m = [0.0; 36];
            let mut b = [0.0; 6];
            for i in 0..6 {
                let mut s = 0.0;
                for k in 0..6 {
                    s += jac[i][k] * r0[k];
                }
                b[i] = -s;
                for j in 0..6 {
                    let mut mm = 0.0;
                    for k in 0..6 {
                        mm += jac[i][k] * jac[j][k];
                    }
                    m[6 * i + j] = mm;
                }
                m[7 * i] = m[7 * i] * 1.01 + 1e-9;
            }
            let dq = solve_n(&m, &b);
            for k in 0..6 {
                q[k] = clamp(q[k] + clamp(dq[k], -20.0, 20.0), dofs[k].lo, dofs[k].hi);
            }
        }
        q
    }

    fn spear_guard(&mut self, one: bool) -> [f64; 6] {
        if let Some(g) = if one { self.spear1_guard } else { self.spear_guard } {
            return g;
        }
        let (g, refs, at, len) = if one { (data::SPEAR1_GUARD, data::SPEAR1_PATHS, 0.8, SPEAR1_LENGTH) } else { (data::SPEAR_GUARD, data::SPEAR_PATHS, 0.45, SPEAR_LENGTH) };
        let level = refs.iter().find(|e| e.0 == "level").unwrap().2;
        let rf: [f64; 6] = along(level, at);
        let q = self.stroke_arm(&[0.0; 3], g.0, stroke_dir(g.1, g.2), len, &rf, 60);
        if one {
            self.spear1_guard = Some(q);
        } else {
            self.spear_guard = Some(q);
        }
        q
    }

    fn carried_q(&mut self, a: &Angles, kind: CarryKind) -> [f64; 6] {
        let o = self.posed_in(a, None, 0.0, Some(kind));
        self.solved(&o)
    }

    fn stroke_pose(&mut self, a: &mut Angles, s: Option<&Swing>, t: f64, w: Option<&Row>, kind: Style, held: CarryKind) {
        let tw = self.torso_j.unwrap();
        let guard = match kind {
            Style::Spear => self.spear_guard(false),
            Style::Spear1 => self.spear_guard(true),
            _ => self.carried_q(a, held),
        };
        let lever = match s {
            Some(s) if s.stroke_lever > 0.0 => s.stroke_lever,
            _ => {
                if kind == Style::Dagger {
                    dagger_lever(w)
                } else {
                    spear_length(w)
                }
            }
        };
        let ph = match s {
            Some(sw) if known(sw) => Some(phase(sw, t)),
            _ => None,
        };
        let aim = match (s, ph) {
            (Some(sw), Some(_)) => Some(stroke_aim_of(sw, lever)),
            _ => None,
        };
        let floor = aim.map_or(0.0, |a| a.floor);
        let start = |sw: &Swing, k: f64| stroke_start(sw.st(), &sw.variant, sw.heavy, floor, k);
        let (mut at, mut ease) = (None, 0.0);
        if let (Some(sw), Some(ph)) = (s, ph) {
            match ph.stage {
                Stage::Windup => {
                    at = Some(start(sw, 0.0));
                    ease = smoothstep(ph.u);
                }
                Stage::Hold => {
                    at = Some(start(sw, ph.u));
                    ease = 1.0;
                }
                Stage::Active => {
                    at = Some(lerp(start(sw, sw.charge), 1.0, rush(sw, ph.u)));
                    ease = 1.0;
                }
                Stage::Recover => {
                    at = Some(lerp(start(sw, sw.charge), 1.0, end_at(sw)));
                    ease = 1.0 - smoothstep(ph.u);
                }
                Stage::Done => {}
            }
        }
        let arm = self.arm[1];
        match at {
            None => put_arm(a, &arm, &guard),
            Some(sv) => {
                let target = self.stroke_target(aim.as_ref().unwrap(), sv, a.v[tw][2]);
                a.v[tw][0] = lerp(a.v[tw][0], target.w[0], ease);
                a.v[tw][1] = lerp(a.v[tw][1], target.w[1], ease);
                a.v[tw][2] = lerp(a.v[tw][2], target.w[2], ease);
                let q = self.stroke_arm(&target.w, target.p, target.d, lever, &target.ref_, SPEAR_ITER);
                put_arm(a, &arm, &if ease < 1.0 { mix_q(&guard, &q, ease) } else { q });
            }
        }
        if let Some(f) = arm[3] {
            a.v[f][0] = HOLD_CURL;
        }
    }

    // ---- the fists, the ground blow, the stomp ----

    fn fists(&mut self, rig: &Rig, a: &mut Angles, s: Option<&Swing>, t: f64) {
        if let Some(sw) = s.filter(|s| is_stomp(s)) {
            return self.stomp(a, sw, t);
        }
        let tw = self.torso_j.unwrap();
        let d = self.torso.dofs.clone();
        let left = s.is_some_and(|s| s.left);
        let base = clamp(a.v[tw][0] + FIST_GUARD_TWIST, d[0].lo, d[0].hi);
        let guard_lean = a.v[tw][1];
        let mut q = FIST_GUARD;
        let mut weight = 0.0;
        if let Some((sw, span)) = s.filter(|s| known(s)).and_then(|sw| span_of(sw).map(|sp| (sw, sp))) {
            let ph = staged(phase(sw, t));
            let (a0, a1) = (span.a[0], span.a[1]);
            let w = waist_of(&span, ph.stage, ph.u, sw);
            weight = w[2];
            a.v[tw][0] = clamp(base * (1.0 - weight) + (if left { -w[0] } else { w[0] }) * weight, d[0].lo, d[0].hi);
            a.v[tw][1] = clamp(a.v[tw][1] * (1.0 - weight) + w[1] * weight, d[1].lo, d[1].hi);
            match ph.stage {
                Stage::Active => q = self.keyed_arm(sw, &span, lerp(a0, a1, rush(sw, ph.u))),
                Stage::Windup => q = mix_q(&FIST_GUARD, &self.keyed_arm(sw, &span, a0), smoothstep(ph.u)),
                Stage::Recover => {
                    q = mix_q(&self.keyed_arm(sw, &span, lerp(a0, a1, end_at(sw))), &FIST_GUARD, smoothstep(ph.u));
                }
                _ => {}
            }
        } else {
            a.v[tw][0] = base;
        }
        let (punch, guard) = if left { (self.arm[0], self.arm[1]) } else { (self.arm[1], self.arm[0]) };
        put_arm(a, &punch, &q);
        if s.is_some_and(|s| s.one_arm) {
            if let Some(f) = punch[3] {
                a.v[f][0] = FIST_CURL;
            }
            return;
        }
        let g = if weight > 0.0 { self.hold_guard(rig, a, &guard, base, guard_lean) } else { FIST_GUARD };
        put_arm(a, &guard, &g);
        for f in [self.arm[1][3], self.arm[0][3]].into_iter().flatten() {
            a.v[f][0] = FIST_CURL;
        }
    }
    fn hold_guard(&self, rig: &Rig, a: &Angles, arm: &[Option<usize>; 4], base: f64, guard_lean: f64) -> [f64; 6] {
        let Some(sj) = arm[0] else { return FIST_GUARD };
        let j = &rig.joints[sj];
        let tw = a.v[self.torso_j.unwrap()];
        let was = ik::rotation(&self.torso, &[base, guard_lean, tw[2]]);
        let now = ik::rotation(&self.torso, &[tw[0], tw[1], tw[2]]);
        let mut g3 = [0.0; 3];
        ik::dofs(j, &ik::mul(&ik::tmul(&now, &was), &ik::rotation(j, &FIST_GUARD[0..3])), &mut g3);
        let mut out = FIST_GUARD;
        for k in 0..3 {
            out[k] = clamp(g3[k], j.dofs[k].lo, j.dofs[k].hi);
        }
        out
    }

    fn ground_blow(&mut self, a: &mut Angles, s: &Swing, t: f64) {
        let arm = self.arm[if s.left { 0 } else { 1 }];
        if !has_arm(&arm) {
            return;
        }
        let ga = get_arm(a, &arm);
        let (raised, struck) = (data::GROUND_RAISED, data::GROUND_STRUCK);
        let ph = phase(s, t);
        let q = match ph.stage {
            Stage::Windup => mix_q(&ga, &raised, smoothstep(ph.u)),
            Stage::Hold => raised,
            Stage::Active => mix_q(&raised, &struck, rush(s, ph.u)),
            Stage::Recover => {
                mix_q(&mix_q(&raised, &struck, end_at(s)), &ga, smoothstep(ph.u))
            }
            Stage::Done => return,
        };
        put_arm(a, &arm, &q);
        if let Some(f) = arm[3] {
            a.v[f][0] = if s.is(Style::Fists) { FIST_CURL } else { HOLD_CURL };
        }
    }

    fn stomp(&mut self, a: &mut Angles, s: &Swing, t: f64) {
        put_arm(a, &self.arm[1], &FIST_GUARD);
        put_arm(a, &self.arm[0], &FIST_GUARD);
        for f in [self.arm[1][3], self.arm[0][3]].into_iter().flatten() {
            a.v[f][0] = FIST_CURL;
        }
        let [hip, knee, foot] = self.leg[if s.left { 0 } else { 1 }];
        let (Some(hip), Some(knee), Some(foot)) = (hip, knee, foot) else { return };
        let sql = [a.v[hip][0], a.v[hip][1], a.v[hip][2], a.v[knee][0], a.v[foot][0], a.v[foot][1]];
        let lift = data::STOMP_LIFT[s.heavy as usize];
        let plant = data::STOMP_PLANT;
        let ph = phase(s, t);
        let q = match ph.stage {
            Stage::Windup => mix_q(&sql, &lift, smoothstep(ph.u)),
            Stage::Hold => lift,
            Stage::Active => mix_q(&lift, &plant, rush(s, ph.u)),
            Stage::Recover => {
                let w = smoothstep(ph.u);
                let up = js::sin(PI * w);
                let mut q = mix_q(&mix_q(&lift, &plant, end_at(s)), &sql, w);
                q[0] += STOMP_STEP[0] * up;
                q[3] += STOMP_STEP[1] * up;
                q
            }
            Stage::Done => return,
        };
        a.v[hip][0] = q[0];
        a.v[hip][1] = q[1];
        a.v[hip][2] = q[2];
        a.v[knee][0] = q[3];
        a.v[foot][0] = q[4];
        a.v[foot][1] = q[5];
    }
}

fn solve_n(m: &[f64; 36], b: &[f64; 6]) -> [f64; 6] {
    const N: usize = 6;
    let (mut a, mut x) = (*m, *b);
    for i in 0..N {
        let mut p = i;
        for r in i + 1..N {
            if a[N * r + i].abs() > a[N * p + i].abs() {
                p = r;
            }
        }
        if p != i {
            for k in 0..N {
                a.swap(N * i + k, N * p + k);
            }
            x.swap(i, p);
        }
        let d = or(a[N * i + i], 1e-12);
        for r in i + 1..N {
            let f = a[N * r + i] / d;
            if f == 0.0 || f.is_nan() {
                continue;
            }
            for k in i..N {
                a[N * r + k] -= f * a[N * i + k];
            }
            x[r] -= f * x[i];
        }
    }
    for i in (0..N).rev() {
        let mut s = x[i];
        for k in i + 1..N {
            s -= a[N * i + k] * x[k];
        }
        x[i] = s / or(a[N * i + i], 1e-12);
    }
    x
}

// ---- where the weapon is ----

fn base_ahead(w: &Row) -> f64 {
    let st = style(Some(w), None);
    if st == Style::Spear || st == Style::Spear1 { 0.0 } else { w.grip_mm }
}

impl Cache {
    /// `blade(rig, bones, weapon, hand)`: (base, tip), world metres.
    pub fn blade(&self, bones: &[f32], w: &Row, left: bool) -> (V3, V3) {
        let b = |i: usize| bones[i] as f64;
        if let Some(pl) = &w.plate {
            let (palm, e, g, n) = self.plate_frame(bones, left);
            let at = |a: f64, l: f64| -> V3 { std::array::from_fn(|r| palm[r] + (e[r] * (a - pl.hold[0]) + g[r] * (l - pl.hold[1])) / 1000.0 + n[r] * PLATE_OFF) };
            return (at(0.0, pl.low), at(0.0, pl.high));
        }
        if style(Some(w), None) == Style::Fists {
            let h = 16 * if left { self.left_hand.unwrap_or(0) } else { self.hand };
            let len = or(w.len, 0.0) / 1000.0;
            let base = [b(h + 12), b(h + 13), b(h + 14)];
            return (base, std::array::from_fn(|r| base[r] - b(h + 4 + r) * len));
        }
        let left = left && style(Some(w), None) != Style::Spear;
        let o = 16 * if left { self.left_hand.unwrap_or(0) } else { self.hand };
        let axis = |v: V3| -> V3 { std::array::from_fn(|r| b(o + r) * v[0] + b(o + 4 + r) * v[1] + b(o + 8 + r) * v[2]) };
        let d = axis(if left { GRIP_L } else { GRIP });
        let palm = axis(if left { PALM_L } else { PALM });
        let at = |mm: f64| -> V3 { std::array::from_fn(|r| b(o + 12 + r) + palm[r] + (d[r] * mm) / 1000.0) };
        let from = base_ahead(w);
        (at(from), at(from + w.len))
    }

    /// plateFrame: (palm, e, g, n).
    fn plate_frame(&self, bones: &[f32], left: bool) -> (V3, V3, V3, V3) {
        let b = |i: usize| bones[i] as f64;
        let o = 16 * if left { self.left_hand.unwrap_or(0) } else { self.hand };
        let axis = |v: V3| -> V3 { std::array::from_fn(|r| b(o + r) * v[0] + b(o + 4 + r) * v[1] + b(o + 8 + r) * v[2]) };
        let g = ik::norm(axis(if left { GRIP_L } else { GRIP }));
        let e = across(axis([0.0, 1.0, 0.0]), g);
        let n = axis(if left { [1.0, 0.0, 0.0] } else { [-1.0, 0.0, 0.0] });
        let pm = axis(if left { PALM_L } else { PALM });
        let palm = std::array::from_fn(|r| b(o + 12 + r) + pm[r]);
        (palm, e, g, n)
    }

    /// `heel(rig, bones, weapon, hand)`; `sole` the foot's sole (footSole).
    fn heel(&self, bones: &[f32], w: &Row, left: bool, sole: f64) -> (V3, V3) {
        let Some(i) = self.foot_part[if left { 0 } else { 1 }] else { return self.blade(bones, w, left) };
        let b = |i: usize| bones[i] as f64;
        let o = 16 * i;
        let len = or(w.len, 90.0) / 1000.0;
        let at = |z: f64| -> V3 { std::array::from_fn(|r| b(o + 12 + r) - b(o + 4 + r) * sole + b(o + 8 + r) * z) };
        (at(-HEEL_BACK), at(-HEEL_BACK + len))
    }

    /// The foot's sole (footSole): the right foot's height standing at
    /// rest, from `bones` posed so (Rig.pose of the rest stance).
    pub fn set_sole(&mut self, bones: &[f32]) {
        self.sole = Some(self.foot_part[1].map_or(0.09, |i| bones[16 * i + 13] as f64));
    }

    /// `path(rig, root, baseAngles, weapon, swing, fromU, n)`: (base, tip)
    /// samples of the weapon over the swing's active stage from `from_u`.
    pub fn path(&mut self, rig: &Rig, root: &Root, base: &Angles, w: &Row, swing: &Swing, from_u: f64, n: usize) -> Vec<(V3, V3)> {
        let mut out = Vec::with_capacity(n);
        let mut at = swing.clone();
        at.stopped_at = None;
        if at.held {
            let t = at.t0 + at.windup;
            release(&mut at, t);
        }
        let mut bones = std::mem::take(&mut self.bones);
        for i in 0..n {
            let u = if n == 1 { from_u } else { from_u + ((1.0 - from_u) * i as f64) / (n - 1) as f64 };
            let mut a = base.clone();
            self.posed_arm(rig, &mut a, Some(&at), active_start(&at) + u * at.active, None, false, None, false);
            if !is_ground(&at) {
                clear(rig, &mut a, Some(w), Some(at.st()), firmness(&at, active_start(&at) + u * at.active));
            }
            rig.clamp(&mut a);
            rig.matrices(root, &a, &mut bones);
            out.push(if is_stomp(&at) { self.heel(&bones, w, at.left, self.sole.unwrap_or(0.09)) } else { self.blade(&bones, w, at.left) });
        }
        self.bones = bones;
        out
    }
}

// ---- from the page's records ----

use crate::val::Val;

impl Row {
    /// A weapon row from the page's (plateOf's checks, zonesOf's zones).
    pub fn from_val(w: &Val) -> Row {
        let zone = |z: &Val| Zone { soft: z.get("soft").truthy(), pointed: z.get("pointed").truthy(), contact: z.get("contact").str().unwrap_or("").into(), spikes: z.get("spikes").num() };
        let zs = w.get("zones");
        let zones = if !zs.is_empty() { zs.items().iter().map(zone).collect() } else { vec![zone(w)] };
        let len = if w.get("length_mm").nullish() { w.get("blade_mm").num() } else { w.get("length_mm").num() };
        Row { plate: plate_of(w.get("plate")), zones, len, grip_mm: or(w.get("grip_mm").num(), 0.0), hands: w.get("hands").num() }
    }
}
fn plate_of(p: &Val) -> Option<Plate> {
    if !matches!(p.inner(), Val::Obj(..)) {
        return None;
    }
    let ol = p.get("outline");
    let outline: Vec<[f64; 2]> = ol.items().iter().map(|q| [q.n(0), q.n(1)]).collect();
    let ok = outline.len() >= 3 && ol.items().iter().all(|q| q.len() >= 2 && q.at(0).finite() && q.at(1).finite());
    if !ok {
        return None;
    }
    let mut twice = 0.0;
    for i in 0..outline.len() {
        let (a, b) = (outline[i], outline[(i + 1) % outline.len()]);
        twice += a[0] * b[1] - b[0] * a[1];
    }
    if !(twice > 0.0) {
        return None;
    }
    let half_mm = js::max(0.0, or(p.get("half_thickness_mm").num(), 0.0));
    let h = p.get("hold");
    let held = matches!(h.inner(), Val::Arr(..));
    let hold = if held { [or(h.at(0).num(), 0.0), or(h.at(1).num(), 0.0)] } else { [0.0, 0.0] };
    Some(Plate { half: half_mm / 1000.0, hold, hold_given: held, low: min_of(outline.iter().map(|q| q[1])), high: max_of(outline.iter().map(|q| q[1])), outline })
}

impl Style {
    pub fn of(s: &str) -> Option<Style> {
        Some(match s {
            "blade" => Style::Blade,
            "blade2" => Style::Blade2,
            "spear" => Style::Spear,
            "spear1" => Style::Spear1,
            "dagger" => Style::Dagger,
            "fists" => Style::Fists,
            "shield" => Style::Shield,
            _ => return None,
        })
    }
}

impl Swing {
    /// A swing from the page's swing object.
    pub fn from_val(s: &Val) -> Swing {
        let num = |k: &str, d: f64| {
            let v = s.get(k);
            if v.nullish() { d } else { v.num() }
        };
        let aim = s.get("aim");
        let fit = s.get("fit");
        Swing {
            heavy: s.get("kind").is("heavy"),
            variant: s.get("variant").str().unwrap_or("").into(),
            t0: num("t0", 0.0),
            stopped_at: if s.get("stoppedAt").nullish() { None } else { Some(s.get("stoppedAt").num()) },
            pitch: aim.get("pitch").num(),
            height: if aim.get("height").finite() { Some(aim.get("height").num()) } else { None },
            windup: num("windup", 1.0),
            active: num("active", 1.0),
            recover: num("recover", 1.0),
            held: s.get("held").truthy(),
            hold_ms: or(s.get("holdMs").num(), 0.0),
            charge: or(s.get("charge").num(), 0.0),
            base_active: num("baseActive", 1.0),
            charge_ms: num("chargeMs", 1.0),
            quicken: num("quicken", 0.0),
            follow_scale: num("followScale", f64::NAN),
            style: s.get("style").str().and_then(Style::of),
            carry: s.get("carry").str().and_then(CarryKind::of),
            stroke_lever: num("strokeLever", 0.0),
            plate_middle: s.get("plateMiddle").truthy(),
            plate_long: s.get("plateLong").truthy(),
            left: s.get("hand").is("left"),
            one_arm: s.get("oneArm").truthy(),
            aim_dist: num("aimDist", 0.0),
            fit: if fit.is_undef() { None } else { Some(fit.num()) },
            fit_ease: s.get("fitEase").truthy(),
        }
    }
}

// ---- aiming at a height (aimPitch) ----

const AIM_PITCH: f64 = 1.2;
const AIM_STEPS: usize = 40;
const AIM_FLAT: f64 = 1e-6;
const MEASURE_N: usize = 32;
const MEASURE_STEP: f64 = 0.05;

fn right_twin(s: &Swing) -> Swing {
    if s.left && !s.is(Style::Fists) && !s.is(Style::Spear) { twin_of(s) } else { s.clone() }
}
fn pitch_for(mut f: impl FnMut(f64) -> f64, want: f64, lo: f64, hi: f64) -> f64 {
    let (mut lo, mut hi, mut want) = (lo, hi, want);
    let (low, high) = (f(lo), f(hi));
    if want <= low + AIM_FLAT {
        for _ in 0..AIM_STEPS {
            let m = (lo + hi) / 2.0;
            if f(m) <= low + AIM_FLAT {
                lo = m;
            } else {
                hi = m;
            }
        }
        return lo;
    }
    if want >= high - AIM_FLAT {
        want = high - AIM_FLAT;
    }
    for _ in 0..AIM_STEPS {
        let m = (lo + hi) / 2.0;
        if f(m) >= want {
            hi = m;
        } else {
            lo = m;
        }
    }
    hi
}
fn table_at(t: &[f64], pitch: f64) -> f64 {
    let x = clamp((pitch + AIM_PITCH) / MEASURE_STEP, 0.0, (t.len() - 1) as f64);
    let i = js::min((t.len() - 2) as f64, x.floor()) as usize;
    t[i] + (t[i + 1] - t[i]) * (x - i as f64)
}
fn kind_key(s: &Swing) -> String {
    let st = match s.style {
        None | Some(Style::Blade) => "blade",
        Some(Style::Blade2) => "blade2",
        Some(Style::Spear) => "spear",
        Some(Style::Spear1) => "spear1",
        Some(Style::Dagger) => "dagger",
        Some(Style::Fists) => "fists",
        Some(Style::Shield) => "shield",
    };
    format!("{}|{}|{}", st, if s.heavy { "heavy" } else { "light" }, s.variant)
}

/// `strokeSpot(style, weapon, kind, charge, variant, pitch)`.
fn stroke_spot(st: Style, w: &Row, heavy: bool, charge: f64, variant: &str, pitch: f64) -> V3 {
    let mut s = start(&Def { windup_ms: 1.0, active_ms: 1.0, recover_ms: 1.0 }, heavy, variant, 0.0, Some(pitch), None, None);
    s.style = Some(st);
    let lever = stroke_of(st).lever(Some(w));
    let aim = stroke_aim_of(&s, lever);
    let sv = (stroke_start(st, variant, heavy, aim.floor, charge) + 1.0) / 2.0;
    let p = path_point(&aim.path.path, sv, lever);
    let pv = aim.pv;
    let r = ik::apply(&aim.x, [p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]]);
    strafed(&aim, add(r, pv))
}

/// The rest stances the swing's measures pose from (Motion.angles of a
/// body standing at rest at t 0 and t 1), the page's, made once a rig.
#[derive(Clone, Debug, Default)]
pub struct Stances {
    pub t0: Angles,
    pub t1: Angles,
}

impl Cache {
    fn slash_crossing(&mut self, rig: &Rig, base: &Angles, w: &Row, s: &Swing, pitch: f64) -> f64 {
        let mut probe = s.clone();
        probe.pitch = pitch;
        let smp = self.path(rig, &Root::default(), base, w, &probe, 0.0, MEASURE_N);
        let (mut prev_side, mut prev_h, mut best, mut best_miss, mut crossed, mut cross_miss) = (f64::NAN, f64::NAN, f64::NAN, f64::INFINITY, f64::NAN, f64::INFINITY);
        for (b, t) in &smp {
            let (ax, az, bx, bz) = (-b[0], -b[2], -t[0], -t[2]);
            let (dx, dz) = (bx - ax, bz - az);
            let l2 = dx * dx + dz * dz;
            let l = l2.sqrt();
            let tt = if l2 > 0.0 { clamp(((0.0 - ax) * dx + (AIM_DIST - az) * dz) / l2, 0.0, 1.0) } else { 0.0 };
            let h = b[1] + tt * (t[1] - b[1]);
            let miss = hypot(ax + tt * dx, az + tt * dz - AIM_DIST);
            let side = if l > 0.0 { (dx * (AIM_DIST - az) - dz * (0.0 - ax)) / l } else { 0.0 };
            if miss < best_miss {
                best_miss = miss;
                best = h;
            }
            if prev_side.is_finite() && (prev_side <= 0.0) != (side <= 0.0) && prev_side != side {
                let k = prev_side / (prev_side - side);
                let at = prev_h + k * (h - prev_h);
                if miss < cross_miss {
                    cross_miss = miss;
                    crossed = at;
                }
            }
            prev_side = side;
            prev_h = h;
        }
        if crossed.is_finite() { crossed } else { best }
    }

    fn measured_table(&mut self, rig: &Rig, stances: &Stances, row_key: u32, w: &Row, s: &Swing) -> std::rc::Rc<Vec<f64>> {
        let key = (row_key, kind_key(s));
        if let Some(t) = self.measured.get(&key) {
            return t.clone();
        }
        let n = js::round((2.0 * AIM_PITCH) / MEASURE_STEP) as usize + 1;
        let mut t = vec![0.0; n];
        for i in 0..n {
            let h = self.slash_crossing(rig, &stances.t0, w, s, -AIM_PITCH + i as f64 * MEASURE_STEP);
            t[i] = if i > 0 { js::max(t[i - 1], if h.is_finite() { h } else { t[i - 1] }) } else if h.is_finite() { h } else { 0.0 };
        }
        let t = std::rc::Rc::new(t);
        self.measured.insert(key, t.clone());
        t
    }

    fn stab_pitches(&mut self, s: &Swing) -> [f64; 2] {
        let key = kind_key(s);
        if let Some(p) = self.stab_limits.get(&key) {
            return *p;
        }
        let Some(span) = span_of(s) else { return [-AIM_PITCH, AIM_PITCH] };
        let mut probe = s.clone();
        let mut turn = |p: f64| {
            probe.pitch = p;
            self.aim_turn(&probe, &span, 0.0)
        };
        let lo = pitch_for(&mut turn, -STAB_AIM, -AIM_PITCH, AIM_PITCH);
        let hi = pitch_for(&mut turn, STAB_AIM, -AIM_PITCH, AIM_PITCH);
        self.stab_limits.insert(key, [lo, hi]);
        [lo, hi]
    }

    /// `aimPitch(swing, row, height, rig)`.
    pub fn aim_pitch(&mut self, rig: &Rig, stances: &Stances, row_key: u32, w: &Row, swing: &Swing, height: f64) -> f64 {
        if !height.is_finite() {
            return 0.0;
        }
        let s = right_twin(swing);
        let st = s.style.unwrap_or_else(|| style(Some(w), None));
        let blade = st == Style::Blade || st == Style::Blade2;
        if blade && s.variant == "slash" {
            let t = self.measured_table(rig, stances, row_key, w, &s);
            return pitch_for(|p| table_at(&t, p), height, -AIM_PITCH, AIM_PITCH);
        }
        if matches!(st, Style::Spear | Style::Spear1 | Style::Dagger) {
            let variant = if s.variant.is_empty() { stroke_of(st).fallback.to_string() } else { s.variant.clone() };
            return pitch_for(|p| stroke_spot(st, w, false, 0.0, &variant, p)[1], height, -AIM_PITCH, AIM_PITCH);
        }
        if st == Style::Fists {
            let Some(span) = span_of(&s) else { return 0.0 };
            let mut probe = s.clone();
            let mut at = |p: f64| {
                probe.pitch = p;
                self.fist_aim(&probe, &span)
            };
            let down = if s.variant == "hammer" { -HAMMER_DOWN } else { -STAB_AIM };
            let lo = pitch_for(|p| at(p).0, down, -AIM_PITCH, AIM_PITCH);
            let hi = pitch_for(|p| at(p).0, STAB_AIM, -AIM_PITCH, AIM_PITCH);
            return pitch_for(|p| at(p).1[1], height, lo, hi);
        }
        let ahead = if st == Style::Fists { FIST_SPOT } else { AIM_AHEAD };
        let p = js::atan((clamp(height, SLASH_LOW, SLASH_HIGH) - SLASH_LEVEL) / ahead);
        if blade && (s.variant == "chop" || s.variant == "cleave") {
            return clamp(p, -CHOP_AIM * DEG, CHOP_AIM * DEG);
        }
        if blade && is_stab(&s) {
            let [lo, hi] = self.stab_pitches(&s);
            return clamp(p, lo, hi);
        }
        p
    }

    // ---- the clone's trial of a blow (Bout.trialPath, Bout.trial) ----

    /// Bout.trialPath: the blade of row `w` (held as `style`, `grip`,
    /// `left`) swung as `heavy` in `variant` aimed `height` m up, over its
    /// active stage, for a body at the origin facing −z; cached per row
    /// and blow, the height in TRIAL_STEP buckets. None: it cannot swing.
    pub fn trial_path(&mut self, rig: &Rig, stances: &Stances, row_key: u32, w: &Row, style_name: &str, grip: Option<f64>, left: bool, heavy: bool, variant: &str, height: f64) -> Option<Samples> {
        const TRIAL_SAMPLES: usize = 16;
        const TRIAL_STEP: f64 = 0.05;
        let h = js::round(height / TRIAL_STEP) * TRIAL_STEP;
        let key = (row_key, format!("{}|{}|{}|{}|{}|{:.2}", style_name, grip.map_or("undefined".into(), js::show), if left { "left" } else { "right" }, if heavy { "heavy" } else { "light" }, variant, h));
        if let Some(p) = self.trials.get(&key) {
            return p.clone();
        }
        let def = Def { windup_ms: 100.0, active_ms: 100.0, recover_ms: 100.0 };
        let mut s = start(&def, heavy, variant, 0.0, Some(0.0), Some(0.0), None);
        wield(&mut s, Some(w), &Opts { left, grasp: Some((true, true)), grip, one_arm: false, paired: false });
        let pitch = self.aim_pitch(rig, stances, row_key, w, &s, h);
        if pitch.is_finite() {
            s.pitch = pitch;
        }
        let out = std::rc::Rc::new(self.path(rig, &Root::default(), &stances.t1, w, &s, 0.0, TRIAL_SAMPLES));
        self.trials.insert(key, Some(out.clone()));
        Some(out)
    }
}

/// Bout.trial's measure: how near (m) the samples' blade comes to the
/// spot `fwd` m ahead, `right` m to the right and `at` m up.
pub fn trial_gap(samples: Option<&[(V3, V3)]>, fwd: f64, right: f64, at: f64) -> f64 {
    let Some(samples) = samples.filter(|s| !s.is_empty()) else { return f64::INFINITY };
    let p = [right, at, -fwd];
    let mut best = f64::INFINITY;
    for (base, tip) in samples {
        let d = [tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]];
        let q = [p[0] - base[0], p[1] - base[1], p[2] - base[2]];
        let dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        let t = if dd > 0.0 { js::max(0.0, js::min(1.0, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / dd)) } else { 0.0 };
        best = js::min(best, hypot3(q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]));
    }
    best
}


// ---- the guard (attack.js guardFamily, guardAt, guardKeys, guardArm,
// shieldArm, guard, guards) ----

const GUARD_LEVELS: [f64; 5] = [-1.0, -0.5, 0.0, 0.5, 1.0];
const GUARD_SIDES: [f64; 3] = [-1.0, 0.0, 1.0];
const GUARD_KEY_ITER: usize = 60;
const GUARD_ITER: usize = 8;
const GUARD_LEVER: f64 = 1.2;
const ONE_POSITION_MM: f64 = 1000.0;
const SHIELD_LIFT: f64 = 0.35;
const HIP_FREE: f64 = 5.0;
const HIP_SPAN: f64 = 25.0;
const SHIELD_LEAD: f64 = 1.6;
const CROUCH_FREE: f64 = 8.0;
const CROUCH_RISE: f64 = 0.009;
const KITE_CROUCH_SPAN: f64 = 52.0;

fn by_level(l: f64, lo: f64, mi: f64, hi: f64) -> f64 {
    if l < 0.0 { mi + (mi - lo) * l } else { mi + (hi - mi) * l }
}
fn guard_keys_of(family: &str) -> Option<&'static data::GuardKeys> {
    data::GUARDS.iter().find(|e| e.0 == family).map(|e| &e.1)
}

/// A guarding item: its hand (true the left), row and grip (Guard.raised's).
#[derive(Clone, Debug)]
pub struct Guarding {
    pub left: bool,
    pub row: Row,
    pub grip: Option<f64>,
}

impl Cache {
    /// guardAt: the guard's grip centre and weapon way for the aim.
    fn guard_at(&self, family: &str, level: f64, side: f64, w: &[f64; 3], left: bool) -> (V3, V3) {
        let g = guard_keys_of(family).unwrap();
        let (keys, f) = match (left, g.left.as_ref()) {
            (true, Some(l)) => (l, -1.0),
            _ => (&g.keys, 1.0),
        };
        let l = clamp(level, -1.0, 1.0);
        let sd = clamp(side, -1.0, 1.0);
        let th = sd * g.side_turn * DEG;
        let (cs, sn) = (js::cos(th), js::sin(th));
        let at = self.shoulder_of(w, 0.0).at;
        let mut y = [0.0; 3];
        for k in 0..3 {
            y[k] = by_level(l, keys.low.1[k], keys.mid.1[k], keys.high.1[k]) * if k == 0 { f } else { 1.0 };
        }
        let n = hypot3(y[0], y[1], y[2]);
        let d = if n > 0.0 { [y[0] / n, y[1] / n, y[2] / n] } else { y };
        let mut p: V3 = std::array::from_fn(|k| at[k] + by_level(l, keys.low.0[k], keys.mid.0[k], keys.high.0[k]) * if k == 0 { f } else { 1.0 });
        p[0] += sd * g.side_m;
        (p, [d[0] * cs + d[2] * sn, d[1], d[2] * cs - d[0] * sn])
    }

    /// carriedArm: the family's carried arm, standing.
    fn carried_arm(&mut self, family: &str, zero: &Angles) -> [f64; 6] {
        match family {
            "spear" => self.spear_guard(false),
            "spear1" => self.spear_guard(true),
            "fists" => FIST_GUARD,
            _ => self.carried_q(zero, CarryKind::of(family).unwrap_or(CarryKind::Blade)),
        }
    }

    /// guardKeys: the family's guard arms on the grid of aims, made once.
    fn guard_keys(&mut self, family: &str, left: bool, zero: &Angles) -> Vec<f64> {
        let name = if left && guard_keys_of(family).is_some_and(|g| g.left.is_some()) { format!("{family}|left") } else { family.to_string() };
        if let Some(q) = self.guard_grids.get(&name) {
            return q.clone();
        }
        let (nl, ns) = (GUARD_LEVELS.len(), GUARD_SIDES.len());
        let mut q = vec![0.0; 6 * nl * ns];
        let (ci, cj) = ((nl - 1) as f64 / 2.0, (ns - 1) as f64 / 2.0);
        let mut order: Vec<(usize, usize)> = (0..nl).flat_map(|i| (0..ns).map(move |j| (i, j))).collect();
        order.sort_by(|a, b| {
            let da = (a.0 as f64 - ci).abs() + (a.1 as f64 - cj).abs();
            let db = (b.0 as f64 - ci).abs() + (b.1 as f64 - cj).abs();
            da.partial_cmp(&db).unwrap()
        });
        let mut done = vec![false; nl * ns];
        for (i, j) in order {
            let mut from = self.carried_arm(family, zero);
            let sg = |c: f64, x: usize| if c > x as f64 { 1i64 } else if c < x as f64 { -1 } else { 0 };
            for (ii, jj) in [((i as i64 + sg(ci, i)) as usize, j), (i, (j as i64 + sg(cj, j)) as usize)] {
                let k = ii * ns + jj;
                if (ii != i || jj != j) && done[k] {
                    from.copy_from_slice(&q[6 * k..6 * k + 6]);
                    break;
                }
            }
            let (p, d) = self.guard_at(family, GUARD_LEVELS[i], GUARD_SIDES[j], &[0.0; 3], left);
            let r = self.stroke_arm(&[0.0; 3], p, d, GUARD_LEVER, &from, GUARD_KEY_ITER);
            q[6 * (i * ns + j)..6 * (i * ns + j) + 6].copy_from_slice(&r);
            done[i * ns + j] = true;
        }
        self.guard_grids.insert(name, q.clone());
        q
    }

    /// guardArm: the family's guard arm for the aim and the waist `torso`.
    fn guard_arm(&mut self, torso: [f64; 3], family: &str, level: f64, side: f64, left: bool, zero: &Angles) -> [f64; 6] {
        let keys = self.guard_keys(family, left, zero);
        let (p, d) = self.guard_at(family, level, side, &torso, left);
        let (nl, ns) = (GUARD_LEVELS.len(), GUARD_SIDES.len());
        let li = (clamp(level, -1.0, 1.0) + 1.0) * ((nl - 1) as f64 / 2.0);
        let i = ((nl - 2) as f64).min(li.floor()) as usize;
        let u = li - i as f64;
        let sj = (clamp(side, -1.0, 1.0) + 1.0) * ((ns - 1) as f64 / 2.0);
        let j = ((ns - 2) as f64).min(sj.floor()) as usize;
        let v = sj - j as f64;
        let (a, b) = (6 * (i * ns + j), 6 * (i * ns + j) + 6);
        let (e, f) = (a + 6 * ns, a + 6 * ns + 6);
        let rf: [f64; 6] = std::array::from_fn(|k| (1.0 - u) * ((1.0 - v) * keys[a + k] + v * keys[b + k]) + u * ((1.0 - v) * keys[e + k] + v * keys[f + k]));
        self.stroke_arm(&torso, p, d, GUARD_LEVER, &rf, GUARD_ITER)
    }

    fn blend_joints(rig: &Rig, a: &mut Angles, arm: &[Option<usize>; 4], q: &[f64; 6], w: f64, from: usize) {
        if !has_arm(arm) {
            return;
        }
        let mut n = if from == 1 { 3 } else { 0 };
        for id in arm[from..3].iter().flatten() {
            let d = &rig.joints[*id].dofs;
            for i in 0..d.len() {
                a.v[*id][i] = clamp(a.v[*id][i] + (q[n] - a.v[*id][i]) * w, d[i].lo, d[i].hi);
                n += 1;
            }
        }
    }

    fn legs_flex(&self, a: &Angles) -> (f64, f64) {
        let l = self.leg[0][0].map_or(0.0, |j| a.v[j][0]);
        let r = self.leg[1][0].map_or(0.0, |j| a.v[j][0]);
        (l, r)
    }

    /// Attack.guard(rig, angles, weapon, hand, grip, aim, weight, pair).
    #[allow(clippy::too_many_arguments)]
    pub fn guard(&mut self, rig: &Rig, a: &mut Angles, w: Option<&Row>, left: bool, grip: Option<f64>, aim: (f64, f64), weight: f64, pair: bool) {
        let Some(tj) = self.torso_j else { return };
        if !(weight > 0.0) {
            return;
        }
        let wt = js::min(1.0, weight);
        let family = match w {
            Some(_) => carry_of(w, grip, false).name(),
            None => "fists",
        };
        let (level, side) = (if aim.0.is_finite() { aim.0 } else { 0.0 }, if aim.1.is_finite() { aim.1 } else { 0.0 });
        let zero = { let mut z = a.clone(); for v in z.v.iter_mut() { *v = [0.0; 3]; } z.lift = 0.0; z };
        let tw = a.v[tj];
        let mirrored = |c: &mut Cache, s: f64, l: bool| c.guard_arm([-tw[0], tw[1], -tw[2]], family, level, s, l, &zero);
        let (right_arm, left_arm) = (self.arm[1], self.arm[0]);
        if family == "fists" {
            let q = self.guard_arm(tw, family, level, side, false, &zero);
            Self::blend_joints(rig, a, &right_arm, &q, wt, 0);
            let q = mirrored(self, -side, false);
            Self::blend_joints(rig, a, &left_arm, &q, wt, 0);
            for f in [right_arm[3], left_arm[3]].into_iter().flatten() {
                a.v[f][0] += (FIST_CURL - a.v[f][0]) * wt;
            }
            return;
        }
        if family == "shield" {
            let pl = w.and_then(|w| w.plate.as_ref());
            let arm = if left { left_arm } else { right_arm };
            let one = pl.is_some_and(|p| p.high - p.low >= ONE_POSITION_MM);
            let (l, r) = self.legs_flex(a);
            let floor = {
                let f = js::max(l, r) - js::max(0.0, js::min(l, r) - HIP_FREE);
                let walk = -1.0 + SHIELD_LIFT * clamp((f - HIP_FREE) / HIP_SPAN, 0.0, 1.0);
                let crouch = -1.0 + CROUCH_RISE * js::max(0.0, js::min(l, r) - CROUCH_FREE);
                js::max(walk, crouch)
            };
            let mut q = shield_arm(if one { 0.0 } else { js::max(level, floor) }, pair);
            if one && !pair {
                let u = clamp((js::min(l, r) - CROUCH_FREE) / KITE_CROUCH_SPAN, 0.0, 1.0);
                let k = data::SHIELD_GUARD_CROUCHED;
                for i in 0..6 {
                    q[i] += (k[i] - q[i]) * u;
                }
            }
            if let Some(sj) = arm[0] {
                let d = &rig.joints[sj].dofs;
                let ws = js::min(1.0, wt * SHIELD_LEAD);
                for i in 0..3.min(d.len()) {
                    a.v[sj][i] = clamp(a.v[sj][i] + (q[i] - a.v[sj][i]) * ws, d[i].lo, d[i].hi);
                }
                Self::blend_joints(rig, a, &arm, &q, wt, 1);
            }
            return;
        }
        if left && family != "spear" && family != "blade2" {
            let q = mirrored(self, -side, true);
            Self::blend_joints(rig, a, &left_arm, &q, wt, 0);
        } else {
            let q = self.guard_arm(tw, family, level, side, false, &zero);
            Self::blend_joints(rig, a, &right_arm, &q, wt, 0);
        }
        clear(rig, a, w, None, FIRM_CUT);
    }

    /// Attack.guards(rig, angles, list, aim, weight).
    pub fn guards(&mut self, rig: &Rig, a: &mut Angles, list: &[Guarding], aim: (f64, f64), weight: f64) {
        let pair = list.len() == 2 && list[0].left != list[1].left && list.iter().all(|g| g.row.plate.is_some());
        for g in list {
            self.guard(rig, a, Some(&g.row), g.left, g.grip, aim, weight, pair);
        }
    }
}

/// shieldArm(level, q, pair).
fn shield_arm(level: f64, pair: bool) -> [f64; 6] {
    let l = clamp(level, -1.0, 1.0);
    if pair {
        let g = data::SHIELD_PAIR_GUARD;
        let (a, b, u) = (g[1], if l < 0.0 { g[0] } else { g[2] }, l.abs());
        return std::array::from_fn(|k| a[k] + (b[k] - a[k]) * u);
    }
    let ks = data::SHIELD_GUARD_KEYS;
    let mut i = 0;
    while i < ks.len() - 2 && l > ks[i + 1].0 {
        i += 1;
    }
    let (a, b) = (ks[i].1, ks[i + 1].1);
    let u = clamp((l - ks[i].0) / (ks[i + 1].0 - ks[i].0), 0.0, 1.0);
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * u)
}
