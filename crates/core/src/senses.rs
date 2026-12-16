//! The clever clone's senses (`game/client/senses.js`): it knows only what
//! its own eyes and ears give it, a moment late. `perceive` turns the true
//! view into the one its mind acts on; `steer` holds back what it cannot
//! do on what it only remembers or hears. Line for line over the page's
//! records ([`Val`]); its memory is the core's (the copies of the player it
//! saw keep their page objects pinned).

use crate::js::JsF64;
use std::rc::Rc;

use crate::js;
use crate::val::{same, Pinned, Val};

const DEG: f64 = std::f64::consts::PI / 180.0;
const PI: f64 = std::f64::consts::PI;
pub const EYE_OUT: f64 = 100.0 * DEG;
pub const EYE_IN: f64 = 60.0 * DEG;
pub const MEMORY_MS: f64 = 3000.0;
pub const SEES: f64 = 0.5;
pub const FRESH_MS: f64 = 150.0;
pub const ONE_EYE_LATE: f64 = 1.5;
pub const ONE_EYE: f64 = 2.0;
pub const GUESS_MS: f64 = 1000.0;
const MAX_SPEED: f64 = 8.0;
const VEL_MS: f64 = 100.0;
const ERR_MS: [f64; 2] = [1500.0, 3000.0];
const NEAR_MS: f64 = 500.0;
const TOUCH_M: f64 = 0.8;
const PLACE: f64 = 0.25;
const SEARCH_RATE: f64 = 1.5;
const SWING_FACING: f64 = 0.6;
const AIM_CHEST: f64 = 1.3;
const MAX_SHOTS: usize = 600;
const REACT: [f64; 3] = [450.0, 250.0, 180.0];
const AIM: [f64; 3] = [0.12, 0.06, 0.02];
const REACT_FLOOR: f64 = 180.0;
const RANGE_ERR: f64 = 1.0;
const LEAD: [f64; 3] = [0.1, 0.8, 1.0];
const VEL_ERR: [f64; 3] = [0.5, 0.2, 0.05];
const STRIKE_MS: f64 = 200.0;
const LEAD_FROM: f64 = 0.3;
const SEEN_AT: f64 = 0.05;
const DIM: f64 = 0.3;

/// A copy of the player it saw, and when.
#[derive(Debug)]
struct ShotData {
    t: f64,
    delay: f64,
    span: f64,
    other: Pinned,
    dim: bool,
}
type Shot = Rc<ShotData>;

#[derive(Debug, Default)]
pub struct Senses {
    shots: Vec<Shot>,
    seen: Option<Shot>,
    pub vel: [f64; 2],
    heard: Val,
    struck: Val,
    err: f64,
    vel_err: f64,
    err_until: f64,
    /// The page's `belief` record (null when told the truth).
    pub belief: Val,
    lost_at: Option<f64>,
    lost_yaw: f64,
}

impl Senses {
    pub fn new() -> Senses {
        Senses { heard: Val::Null, struck: Val::Null, err_until: f64::NEG_INFINITY, belief: Val::Null, ..Senses::default() }
    }
    pub fn reset(&mut self) {
        *self = Senses::new();
    }
}

/// `Number.isFinite(Number(v)) ? Number(v) : d`
fn num(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
/// `k && k[key]` (k itself when falsy: null counts 0 to `num`).
fn kget<'a>(k: &'a Val, key: &str) -> &'a Val {
    if k.truthy() { k.get(key) } else { k }
}
/// `x || 0` of a number.
fn or0(x: f64) -> f64 {
    js::or0(x)
}
fn lerp3(a: [f64; 3], skill: f64) -> f64 {
    if skill <= 5.0 { a[0] + (a[1] - a[0]) * skill / 5.0 } else { a[1] + (a[2] - a[1]) * (skill - 5.0) / 5.0 }
}

pub fn on(k: &Val) -> bool {
    k.truthy() && k.get("senses").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}

#[derive(Clone, Copy, Debug)]
pub struct Figures {
    pub react_ms: f64,
    pub aim_m: f64,
    pub range_err: f64,
    pub lead: f64,
    pub vel_err: f64,
    pub hear: f64,
    pub place: f64,
}

/// `Senses.figures(knobs)`: `k` may be null.
pub fn figures(k: &Val) -> Figures {
    let skill = js::min(10.0, js::max(0.0, num(kget(k, "skill"), 5.0)));
    let sf = 1.2 - 0.04 * skill;
    let aim_m = lerp3(AIM, skill);
    Figures {
        react_ms: js::max(REACT_FLOOR, lerp3(REACT, skill) * js::max(0.0, num(kget(k, "react"), 1.0))),
        aim_m,
        range_err: RANGE_ERR * aim_m,
        lead: lerp3(LEAD, skill) * js::max(0.0, num(kget(k, "lead"), 1.0)),
        vel_err: lerp3(VEL_ERR, skill),
        hear: (2.0 - sf) * js::max(0.0, num(kget(k, "hear"), 1.0)),
        place: PLACE * sf,
    }
}

/// (left, right): rad seen each side of its front (`eyes` Sight.blind's).
pub fn field(eyes: &Val, k: &Val) -> (f64, f64) {
    if !eyes.truthy() {
        return (0.0, 0.0);
    }
    let out = num(kget(k, "eyeOut"), EYE_OUT);
    let inn = num(kget(k, "eyeIn"), EYE_IN);
    let (l, r) = (eyes.get("left").num() < SEES, eyes.get("right").num() < SEES);
    (js::max(if l { out } else { 0.0 }, if r { inn } else { 0.0 }), js::max(if r { out } else { 0.0 }, if l { inn } else { 0.0 }))
}

/// rad off its front (forward [−sin yaw, −cos yaw]), to its left positive.
pub fn bearing(pos: &Val, yaw: f64, p: &Val) -> f64 {
    let (vx, vz) = (p.n(0) - pos.n(0), p.n(2) - pos.n(2));
    let (s, c) = (js::sin(yaw), js::cos(yaw));
    (-c * vx + s * vz).jatan2(-s * vx - c * vz)
}
fn in_field(fl: (f64, f64), b: f64) -> bool {
    if b >= 0.0 { fl.0 > 0.0 && b <= fl.0 } else { fl.1 > 0.0 && -b <= fl.1 }
}
fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}

fn copy(o: &Val) -> Val {
    let mut c = o.spread();
    c.set("pos", o.get("pos").slice());
    c.set("centre", if o.get("centre").truthy() { o.get("centre").slice() } else { Val::Null });
    c.set("head", if o.get("head").truthy() { o.get("head").slice() } else { Val::Null });
    c
}
fn sh(p: &Val, dx: f64, dz: f64) -> Val {
    if p.truthy() { Val::Arr(vec![Val::Num(p.n(0) + dx), p.at(1).clone(), Val::Num(p.n(2) + dz)]) } else { Val::Null }
}
/// `o` moved by (dx, dz) on the floor: what it remembers, carried on.
fn moved(o: &Val, dx: f64, dz: f64) -> Val {
    let joints = o.get("joints");
    let mut m = o.spread();
    m.set("pos", sh(o.get("pos"), dx, dz));
    m.set("centre", sh(o.get("centre"), dx, dz));
    m.set("head", sh(o.get("head"), dx, dz));
    if !joints.is_undef() {
        let j = if joints.truthy() {
            match joints.inner() {
                Val::Obj(kv) => Val::Obj(kv.iter().map(|(k, p)| (*k, sh(p, dx, dz))).collect()),
                Val::Arr(a) => Val::Obj(a.iter().enumerate().map(|(i, p)| (crate::val::Sym::of(&i.to_string()), sh(p, dx, dz))).collect()),
                _ => Val::obj(),
            }
        } else {
            joints.clone()
        };
        m.set("joints", j);
    }
    m.set("swinging", false.into());
    m.set("swing", Val::Null);
    m
}
/// A body it has only heard: standing there, whole as far as it knows.
fn ghost(me: &Val, p: &Val, last: Option<&Val>) -> Val {
    if let Some(l) = last.filter(|l| l.truthy()) {
        return moved(l, p.n(0) - l.get("pos").n(0), p.n(2) - l.get("pos").n(2));
    }
    let y = me.get("pos").n(1);
    let mut g = Val::obj();
    g.set("pos", Val::Arr(vec![p.at(0).clone(), Val::Num(y), p.at(2).clone()]));
    g.set("radius", me.get("radius").clone());
    g.set("alive", true.into());
    g.set("awake", true.into());
    g.set("down", false.into());
    g.set("chest", Val::Num(y + AIM_CHEST));
    g.set("top", Val::Num(y + 1.8));
    g.set("centre", Val::Null);
    g.set("head", Val::Null);
    g.set("reach", Val::Null);
    g.set("yaw", Val::Null);
    g.set("swinging", false.into());
    g
}

/// A new clone knows where the player is, as if it walked in facing them.
pub fn prime(s: &mut Senses, other: &Val, now: f64) {
    s.reset();
    if other.truthy() {
        s.shots.push(Rc::new(ShotData { t: now, delay: 0.0, span: REACT[0] + FRESH_MS, other: Pinned::new(&copy(other)), dim: false }));
    }
}

/// A noise reaching `me` ({ id, pos }): kept, placed roughly, when it
/// carries to it. `rng` the page's chance.
pub fn hear(s: &mut Senses, noise: &Val, me: &Val, k: &Val, rng: &mut dyn FnMut() -> f64) -> bool {
    if !on(k) || !noise.truthy() || !noise.get("pos").truthy() || !me.truthy() || same(noise.get("by"), me.get("id")) {
        return false;
    }
    let f = figures(k);
    let (np, mp) = (noise.get("pos"), me.get("pos"));
    let (dx, dz) = (np.n(0) - mp.n(0), np.n(2) - mp.n(2));
    let d = js::hypot(dx, dz);
    if !(d <= noise.get("reach").or(0.0) * f.hear) {
        return false;
    }
    let a = 2.0 * PI * rng();
    let r = f.place * d * rng().sqrt();
    let mut h = Val::obj();
    h.set("pos", Val::Arr(vec![Val::Num(np.n(0) + r * js::cos(a)), np.at(1).clone(), Val::Num(np.n(2) + r * js::sin(a))]));
    h.set("kind", noise.get("kind").clone());
    h.set("t", noise.get("t").clone());
    h.set("noticeAt", Val::Num(noise.get("t").num() + f.react_ms));
    s.heard = h;
    true
}

/// A blow landed on it at `at` (world): felt at once, on that side.
pub fn struck(s: &mut Senses, at: &Val, me: &Val, now: f64) {
    if !at.truthy() || !me.truthy() {
        return;
    }
    let pos = me.get("pos");
    let (dx, dz) = (at.n(0) - pos.n(0), at.n(2) - pos.n(2));
    let d = js::hypot(dx, dz);
    let yaw = me.get("yaw").num();
    let u = if d > 1e-6 { [dx / d, dz / d] } else { [-js::sin(yaw), -js::cos(yaw)] };
    let p = Val::Arr(vec![Val::Num(pos.n(0) + u[0] * TOUCH_M), pos.at(1).clone(), Val::Num(pos.n(2) + u[1] * TOUCH_M)]);
    let mut st = Val::obj();
    st.set("pos", p.clone());
    st.set("t", Val::Num(now));
    s.struck = st;
    let mut h = Val::obj();
    h.set("pos", p);
    h.set("kind", "blow".into());
    h.set("t", Val::Num(now));
    h.set("noticeAt", Val::Num(now));
    s.heard = h;
}

/// `Senses.perceive`: None when off (the page keeps `view`); else the
/// perceived `other` (the page's view with it in its place). `look` the share seen (NaN: none told); `lim`
/// Clone.LIMIT (∞ without it).
#[allow(clippy::too_many_arguments)]
pub fn perceive(s: &mut Senses, view: &Val, eyes: &Val, k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, look: f64, lim: f64, lim_z: f64) -> Option<Val> {
    if !on(k) || !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() {
        s.belief = Val::Null;
        return None;
    }
    let f = figures(k);
    let (me, you) = (view.get("self"), view.get("other"));
    let me_pos = me.get("pos");
    let me_yaw = me.get("yaw").num();
    let fl = if !same(me.get("alive"), &Val::Bool(false)) && !same(me.get("awake"), &Val::Bool(false)) { field(eyes, k) } else { (0.0, 0.0) };
    let blind = !(fl.0 > 0.0 || fl.1 > 0.0);
    let left_sees = eyes.get("left").num() < SEES;
    let one_eye = !blind && left_sees != (eyes.get("right").num() < SEES);
    let b = bearing(me_pos, me_yaw, if you.get("centre").truthy() { you.get("centre") } else { you.get("pos") });
    let share = if look.is_finite() { look } else { 1.0 };
    let dim = share < DIM;
    if !blind && in_field(fl, b) && share >= num(k.get("seenAt"), SEEN_AT) {
        let late = (one_eye && (b >= 0.0) == !left_sees) || dim;
        let delay = f.react_ms * if late { ONE_EYE_LATE } else { 1.0 };
        s.shots.push(Rc::new(ShotData { t: now, delay, span: delay + FRESH_MS, other: Pinned::new(&copy(you)), dim }));
    }
    let keep_from = now - f.react_ms * ONE_EYE_LATE - VEL_MS - FRESH_MS;
    let mut drop = 0;
    while s.shots.len() - drop > 2 && s.shots[drop + 1].t < keep_from {
        drop += 1;
    }
    if s.shots.len() - drop > MAX_SHOTS {
        drop = s.shots.len() - MAX_SHOTS;
    }
    if drop > 0 {
        s.shots.drain(..drop);
    }
    let sh = &s.shots;
    let mut i = sh.len() as isize - 1;
    while i >= 0 && sh[i as usize].t + sh[i as usize].delay > now {
        i -= 1;
    }
    if i >= 0 && !s.seen.as_ref().is_some_and(|x| Rc::ptr_eq(x, &sh[i as usize])) {
        let c = sh[i as usize].clone();
        let mut j = i - 1;
        while j > 0 && sh[j as usize].t > c.t - VEL_MS {
            j -= 1;
        }
        if j >= 0 && c.t - sh[j as usize].t > 1.0 {
            let o = &sh[j as usize];
            let dt = (c.t - o.t) / 1000.0;
            let (p, cp) = (o.other.0.get("pos"), c.other.0.get("pos"));
            let mut vx = (cp.n(0) - p.n(0)) / dt;
            let mut vz = (cp.n(2) - p.n(2)) / dt;
            let v = js::hypot(vx, vz);
            if v > MAX_SPEED {
                vx *= MAX_SPEED / v;
                vz *= MAX_SPEED / v;
            }
            s.vel = [vx, vz];
        } else {
            s.vel = [0.0, 0.0];
        }
        s.seen = Some(c);
    }
    if now >= s.err_until {
        s.err = (2.0 * rng() - 1.0) * f.range_err;
        s.vel_err = (2.0 * rng() - 1.0) * f.vel_err;
        s.err_until = now + ERR_MS[0] + (ERR_MS[1] - ERR_MS[0]) * rng();
    }
    let seen = s.seen.clone();
    let fresh = seen.as_ref().is_some_and(|c| now - c.t <= c.span);
    let heard = if s.heard.truthy() && now >= s.heard.get("noticeAt").num() { s.heard.clone() } else { Val::Null };
    let seen_t = seen.as_ref().map_or(f64::NEG_INFINITY, |c| c.t);
    let heard_new = heard.truthy() && heard.get("t").num() > seen_t;
    let since = js::max(seen_t, if heard_new { heard.get("t").num() } else { f64::NEG_INFINITY });
    let seen_other = seen.as_ref().map(|c| &c.other.0);
    let (kind, mut other): (&str, Val);
    if fresh && !blind {
        kind = "sees";
        other = seen_other.unwrap().clone();
    } else if blind {
        kind = "blind";
        other = if heard.truthy() { ghost(me, heard.get("pos"), seen_other) } else { seen_other.cloned().unwrap_or(Val::Null) };
    } else if !(now - since <= num(k.get("memoryMs"), MEMORY_MS)) {
        kind = "lost";
        other = if heard.truthy() && heard_new { ghost(me, heard.get("pos"), seen_other) } else { seen_other.cloned().unwrap_or(Val::Null) };
    } else if heard_new {
        kind = "heard";
        other = ghost(me, heard.get("pos"), seen_other);
    } else {
        kind = "memory";
        let c = seen.as_ref().unwrap();
        let so = &c.other.0;
        let g = js::min(now - c.t, GUESS_MS) / 1000.0;
        let sp = so.get("pos");
        let gx = js::max(-lim, js::min(lim, sp.n(0) + s.vel[0] * g));
        let gz = js::max(-lim_z, js::min(lim_z, sp.n(2) + s.vel[1] * g));
        other = moved(so, gx - sp.n(0), gz - sp.n(2));
    }
    let speed = js::hypot(s.vel[0], s.vel[1]);
    if kind == "sees" && f.lead > 0.0 && speed >= LEAD_FROM {
        let c = seen.as_ref().unwrap();
        let t = f.lead * (1.0 + or0(s.vel_err)) * (now - c.t + STRIKE_MS) / 1000.0;
        let p = other.get("pos").clone();
        let (rx, rz) = (p.n(0) - me_pos.n(0), p.n(2) - me_pos.n(2));
        let r = js::hypot(rx, rz);
        let mut gx = p.n(0) + s.vel[0] * t;
        let mut gz = p.n(2) + s.vel[1] * t;
        if r > 1e-6 {
            let (ux, uz) = (rx / r, rz / r);
            let vr = s.vel[0] * ux + s.vel[1] * uz;
            let vt = -s.vel[0] * uz + s.vel[1] * ux;
            let r2 = js::max(me.get("radius").or(0.0) + other.get("radius").or(0.0), r + vr * t);
            let a = uz.jatan2(ux) + (vt / r) * t;
            gx = me_pos.n(0) + r2 * js::cos(a);
            gz = me_pos.n(2) + r2 * js::sin(a);
        }
        gx = js::max(-lim, js::min(lim, gx));
        gz = js::max(-lim_z, js::min(lim_z, gz));
        let (sw, swing) = (other.get("swinging").clone(), other.get("swing").clone());
        other = moved(&other, gx - p.n(0), gz - p.n(2));
        other.set("swinging", sw);
        other.set("swing", swing);
        let e = 1.0 + or0(s.vel_err);
        other.set("vel", Val::pair(s.vel[0] * e, s.vel[1] * e));
    }
    if kind == "lost" {
        if s.lost_at.is_none() {
            s.lost_at = Some(now);
            s.lost_yaw = me_yaw;
        }
    } else {
        s.lost_at = None;
    }
    if !other.truthy() {
        other = ghost(me, &Val::Arr(vec![Val::Num(me_pos.n(0) - 3.0 * js::sin(me_yaw)), Val::Num(0.0), Val::Num(me_pos.n(2) - 3.0 * js::cos(me_yaw))]), None);
    }
    let err = s.err * if one_eye || seen.as_ref().is_some_and(|c| c.dim) { ONE_EYE } else { 1.0 };
    if err != 0.0 && !err.is_nan() && kind != "blind" {
        let op = other.get("pos");
        let (dx, dz) = (op.n(0) - me_pos.n(0), op.n(2) - me_pos.n(2));
        let d = js::hypot(dx, dz);
        let radii = me.get("radius").or(0.0) + other.get("radius").or(0.0);
        if d > 1e-6 {
            let nd = js::max(radii, d + err) - d;
            other = moved(&other, dx / d * nd, dz / d * nd);
            if kind == "sees" {
                let so = &seen.as_ref().unwrap().other.0;
                other.set("swinging", so.get("swinging").clone());
                other.set("swing", so.get("swing").clone());
            }
        }
    }
    let mut belief = Val::obj();
    belief.set("kind", kind.into());
    belief.set("since", Val::Num(since));
    belief.set("age", if since.is_finite() { Val::Num(now - since) } else { Val::Null });
    belief.set("heard", heard);
    belief.set("oneEye", one_eye.into());
    belief.set("blind", blind.into());
    belief.set("struck", s.struck.clone());
    belief.set("look", Val::Num(share));
    s.belief = belief;
    Some(other)
}

/// `Senses.steer`: None to keep `d` itself; `m` the plain mind's memory.
pub fn steer(s: &Senses, d: &Val, view: &Val, m: &Val, now: f64) -> Option<Val> {
    let b = &s.belief;
    if !b.truthy() || !d.truthy() || !view.truthy() || !view.get("fighting").truthy() || b.get("kind").is("sees") {
        return None;
    }
    let me = view.get("self");
    let pos = me.get("pos");
    let here = || Val::Arr(vec![pos.at(0).clone(), pos.at(2).clone()]);
    let mut out = d.spread();
    out.set("attack", Val::Null);
    if d.get("intent").is("helpless") || d.get("intent").is("rearm") {
        return Some(out);
    }
    let kind = b.get("kind");
    if kind.is("lost") {
        out.set("goal", here());
        out.set("face", Val::Num(wrap(s.lost_yaw + SEARCH_RATE * (now - s.lost_at.unwrap_or(0.0)) / 1000.0)));
        out.set("pace", Val::Num(0.0));
        out.set("dash", false.into());
        return Some(out);
    }
    if !kind.is("blind") {
        return Some(out);
    }
    let h = b.get("heard");
    if !h.truthy() {
        out.set("goal", here());
        out.set("face", me.get("yaw").clone());
        out.set("pace", Val::Num(0.0));
        return Some(out);
    }
    let hp = h.get("pos");
    let (dx, dz) = (pos.n(0) - hp.n(0), pos.n(2) - hp.n(2));
    let dist = js::hypot(dx, dz);
    let face = if dist > 1e-9 { Val::Num(dx.jatan2(dz)) } else { me.get("yaw").clone() };
    let reach = me.get("reach").or(0.0);
    let strike_at = js::max(0.7 * reach, me.get("radius").or(0.0) * 2.0);
    out.set("face", face.clone());
    out.set("goal", if dist > strike_at { Val::pair(hp.n(0) + dx / dist * strike_at, hp.n(2) + dz / dist * strike_at) } else { here() });
    out.set("pace", Val::Null);
    let fresh = now - h.get("noticeAt").num() <= NEAR_MS;
    let next_at = if m.truthy() { m.get("nextAt").num() } else { 0.0 };
    if fresh && dist <= reach + me.get("radius").or(0.0) && !me.get("swinging").truthy() && now >= next_at && wrap(face.num() - me.get("yaw").num()).abs() <= SWING_FACING {
        let mut a = Val::obj();
        a.set("kind", "light".into());
        a.set("holdMs", Val::Num(0.0));
        a.set("height", Val::Num(AIM_CHEST));
        a.set("hand", if me.get("hand").is("left") { "left" } else { "right" }.into());
        out.set("attack", a);
    }
    Some(out)
}
