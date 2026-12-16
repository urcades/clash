//! The clone's plain mind (`game/client/mind.js`): from a narrow view of
//! both bodies, where it walks, which way it faces and when and how it
//! attacks. Line for line over the page's records ([`Val`]); its memory `m`
//! goes in and its changes come back.

use crate::js::JsF64;
use crate::js;
use crate::val::{same, Val};

pub const STAND_OFF: f64 = 0.85;
pub const ATTACK_SLACK: f64 = 0.05;
pub const FACING: f64 = (20.0 * std::f64::consts::PI) / 180.0;
pub const DOWN_STAND_OFF: f64 = 0.8;
pub const DOWN_AIM: f64 = 0.5;
pub const DOWN_TURN: f64 = 0.45;
pub const REST_OFF: f64 = 1.8;
const READY_SLACK: f64 = 50.0;
pub const HEAD_SLACK: f64 = 0.1;
const PI: f64 = std::f64::consts::PI;

fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}

fn nothing() -> Val {
    let mut o = Val::obj();
    o.set("goal", Val::Null);
    o.set("face", Val::Null);
    o.set("attack", Val::Null);
    o.set("take", Val::Null);
    o.set("crouch", false.into());
    o.set("resting", false.into());
    o
}

/// (kind, holdMs)
fn choose(k: &Val, rng: &mut dyn FnMut() -> f64) -> (&'static str, f64) {
    let l = js::max(0.0, k.get("light").or(0.0));
    let h = js::max(0.0, k.get("heavy").or(0.0));
    let c = js::max(0.0, k.get("charged").or(0.0));
    let total = l + h + c;
    if !(total > 0.0) {
        return ("light", 0.0);
    }
    let u = rng() * total;
    if u < l {
        return ("light", 0.0);
    }
    if u < l + h {
        return ("heavy", 0.0);
    }
    let kind = if rng() < 0.5 { "light" } else { "heavy" };
    (kind, k.get("chargeMs").or(0.0) * (0.4 + 0.6 * rng()))
}

/// The least distance along `u` from `at` that keeps a point `radius` from
/// the head: 0 when nowhere on that line comes within it.
pub fn head_clear_off(at: [f64; 2], u: [f64; 2], head: [f64; 2], radius: f64) -> f64 {
    let (hx, hz) = (head[0] - at[0], head[1] - at[1]);
    let along = hx * u[0] + hz * u[1];
    let disc = along * along - (hx * hx + hz * hz) + radius * radius;
    if disc > 0.0 { along + disc.sqrt() } else { 0.0 }
}

/// The world height it aims at (`Mind.aimAt`).
pub fn aim_at(you: &Val) -> Val {
    if !you.get("down").truthy() {
        return you.get("chest").clone();
    }
    let feet = you.get("pos").n(1);
    let into = feet + DOWN_AIM * (you.get("top").num() - feet);
    let chest = you.get("chest");
    Val::Num(if chest.finite() { js::min(into, chest.num()) } else { into })
}

/// Whether it rests this frame (`m.resting` kept).
fn rests(m: &mut Val, me: &Val, k: &Val) -> bool {
    let wind = me.get("wind").num();
    if !wind.is_finite() {
        m.set("resting", false.into());
        return false;
    }
    let cap = me.get("capacity").num();
    let capacity = if cap.is_finite() { cap } else { 1000.0 };
    let ready = js::min(k.get("cloneReady").num(), capacity - READY_SLACK);
    let low = js::min(k.get("cloneRest").num(), ready);
    if m.get("resting").truthy() {
        if wind >= ready {
            m.set("resting", false.into());
        }
    } else if wind < low && !me.get("swinging").truthy() {
        m.set("resting", true.into());
    }
    m.get("resting").truthy()
}

/// `Mind.decide`: `head_margin` Mortal.HEAD_MARGIN, `item_reach`
/// Rack.ITEM_REACH.
pub fn decide(m: &mut Val, view: &Val, k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, head_margin: f64, item_reach: f64) -> Val {
    let me = view.get("self");
    let you = view.get("other");
    if !view.truthy() || !view.get("fighting").truthy() || !me.truthy() || !you.truthy() || !me.get("alive").truthy() || !me.get("awake").truthy() {
        return nothing();
    }
    let downed = you.get("down").truthy() && you.get("alive").truthy() && you.get("awake").truthy();
    let centre = you.get("centre");
    let at = if downed && matches!(centre.inner(), Val::Arr(_)) && centre.at(0).finite() && centre.at(2).finite() { centre } else { you.get("pos") };
    let mp = me.get("pos");
    let (dx, dz) = (mp.n(0) - at.n(0), mp.n(2) - at.n(2));
    let dist = js::hypot(dx, dz);
    let style = me.get("style");
    let slashing = style.is("blade") || style.is("blade2");
    let turn = if downed && slashing { if me.get("hand").is("left") { DOWN_TURN } else { -DOWN_TURN } } else { 0.0 };
    let yaw = me.get("yaw");
    let face = if dist > 1e-9 { Val::Num(wrap(dx.jatan2(dz) + turn)) } else { yaw.clone() };
    let reach = me.get("reach").num();
    let radii = me.get("radius").num() + you.get("radius").num();
    let mut off = js::max((if downed { DOWN_STAND_OFF } else { 1.0 }) * STAND_OFF * reach, radii);
    let (ux, uz) = if dist > 1e-9 { (dx / dist, dz / dist) } else { (js::sin(yaw.num()), js::cos(yaw.num())) };
    let head = you.get("head");
    if downed && matches!(head.inner(), Val::Arr(_)) {
        off = js::max(off, head_clear_off([at.n(0), at.n(2)], [ux, uz], [head.n(0), head.n(2)], me.get("radius").num() + head_margin + HEAD_SLACK));
    }
    if !you.get("alive").truthy() || !you.get("awake").truthy() {
        m.set("resting", false.into());
    } else if rests(m, me, k) {
        let back = js::max(REST_OFF * reach, off);
        let mut o = Val::obj();
        o.set("goal", Val::pair(at.n(0) + ux * back, at.n(2) + uz * back));
        o.set("face", if dist > 1e-9 { Val::Num(wrap(dx.jatan2(dz))) } else { yaw.clone() });
        o.set("attack", Val::Null);
        o.set("take", Val::Null);
        o.set("crouch", false.into());
        o.set("resting", true.into());
        return o;
    }
    let mut out = Val::obj();
    out.set("goal", Val::pair(at.n(0) + ux * off, at.n(2) + uz * off));
    out.set("face", face.clone());
    out.set("attack", Val::Null);
    out.set("take", Val::Null);
    out.set("crouch", false.into());
    out.set("resting", false.into());
    if !you.get("alive").truthy() || !you.get("awake").truthy() {
        return out;
    }
    let within = dist <= js::max(reach, off + ATTACK_SLACK);
    let grasp = me.get("grasp");
    let grasping = grasp.truthy() && (grasp.get("left").truthy() || grasp.get("right").truthy());
    if !grasping {
        return out;
    }
    let swinging = me.get("swinging").truthy();
    let next_at = m.get("nextAt").num();
    out.set("crouch", (you.get("down").truthy() && within && (swinging || now >= next_at)).into());
    if !me.get("armed").truthy() && !swinging && !same(m.get("tookAt"), &Val::Num(now)) {
        let (mut best, mut bd): (Option<&Val>, f64) = (None, f64::INFINITY);
        for it in view.get("items").items() {
            if !it.get("weapon").truthy() {
                continue;
            }
            let ip = it.get("pos");
            let d = js::hypot(ip.n(0) - mp.n(0), ip.n(2) - mp.n(2));
            if d <= item_reach && d < bd {
                best = Some(it);
                bd = d;
            }
        }
        let empty = me.get("empty");
        let free = |hand: &str| grasp.get(hand).truthy() && !(empty.truthy() && same(empty.get(hand), &Val::Bool(false)));
        let hand = if free("right") { Some("right") } else if free("left") { Some("left") } else { None };
        if let (Some(b), Some(h)) = (best, hand) {
            m.set("tookAt", Val::Num(now));
            out.set("take", b.get("id").clone());
            out.set("takeHand", h.into());
            return out;
        }
    }
    if swinging || now < next_at || !within {
        return out;
    }
    if wrap(face.num() - yaw.num()).abs() > FACING {
        return out;
    }
    let (kind, hold) = choose(k, rng);
    let mut a = Val::obj();
    a.set("kind", kind.into());
    a.set("holdMs", Val::Num(hold));
    a.set("height", Val::Num(aim_at(you).num() - mp.n(1)));
    a.set("hand", if me.get("hand").is("left") { "left" } else { "right" }.into());
    out.set("attack", a);
    out
}

/// `Mind.swung`: the next `nextAt`.
pub fn swung(recovered_at: f64, pause_min: f64, pause_max: f64, rng: &mut dyn FnMut() -> f64) -> f64 {
    recovered_at + pause_min + (pause_max - pause_min) * rng()
}

/// `Mind.chargeHold`: `windup` Number(def.windup_ms) (NaN: none told).
pub fn charge_hold(has_def: bool, windup: f64, hold_ms: f64) -> f64 {
    if hold_ms > 0.0 && has_def { js::max(1.0, js::or0(windup)) + hold_ms } else { 0.0 }
}
