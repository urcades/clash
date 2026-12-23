//! The clever clone's guard (`game/client/ward.js`): it reads the player's
//! swing it perceives and steps out of its reach, guards, parries or
//! strikes first, holds a guard up while the player stands in reach with a
//! blow ready, and can be feinted. Line for line over the page's records
//! ([`Val`]); its memory `w` goes in and comes back. What its body's hurt
//! is (`Feet.hurt`) and whether a point is inside the room (`Feet.inside`)
//! the page tells it, until the feet are the core's.

use crate::js::JsF64;
use crate::js;
use crate::senses;
use crate::val::{same, Val};

pub const READ: [f64; 3] = [0.5, 0.75, 0.95];
pub const PARRY: [f64; 3] = [200.0, 90.0, 30.0];
pub const LAND: f64 = 0.5;
const AIM_LEVEL: f64 = 1.3;
const AIM_AHEAD: f64 = 1.5;
const AIM_LOW: f64 = 0.25;
const AIM_HIGH: f64 = 2.0;
pub const HIGH_M: f64 = 1.4;
pub const LOW_M: f64 = 0.95;
const HIGH_KINDS: [&str; 3] = ["chop", "cleave", "slam"];
pub const SIDE: f64 = 0.5;
const ONE_EYE_READ: f64 = 0.8;
const BLIND_SIDE_READ: f64 = 0.6;
const HURT_READ: f64 = 0.3;
const REACH_PAD: f64 = 0.3;
const STEP_PAD: f64 = 0.2;
const STRIKE_BOLD: f64 = 0.6;
const STRIKE_LEAD: f64 = 40.0;
const AFTER_MS: f64 = 200.0;
const OPEN_MS: f64 = 350.0;
const HOLD_MS: f64 = 2500.0;
const SHIELD_HOLD: f64 = 4.0;
const REST_MS: f64 = 700.0;
const LOW_WIND: f64 = 0.35;
const OK_WIND: f64 = 0.55;
const BREATHLESS: f64 = 0.15;
const HELD_SIDE: f64 = 0.4;
const BLIND_PAD: f64 = 0.5;
const BLIND_NEAR: f64 = 500.0;
const BLIND_MS: f64 = 600.0;
const MIN_UP_MS: f64 = 250.0;
const CLOSING: f64 = 0.5;
const CLOSE_TAU_MS: f64 = 150.0;
const CLOSE_KEEP_MS: f64 = 600.0;
const HELD_PAD: f64 = 0.15;
const ORDER: [(f64, &[&str]); 3] = [(0.3, &["step", "guard", "parry"]), (0.6, &["step", "parry", "guard"]), (f64::INFINITY, &["strike", "parry", "guard", "step"])];

fn num(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn lerp3(a: [f64; 3], s: f64) -> f64 {
    if s <= 5.0 { a[0] + (a[1] - a[0]) * s / 5.0 } else { a[1] + (a[2] - a[1]) * (s - 5.0) / 5.0 }
}
fn kget<'a>(k: &'a Val, key: &str) -> &'a Val {
    if k.truthy() { k.get(key) } else { k }
}
/// `Math.sign`
fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        x
    }
}
/// `x || 0`
fn or0(v: &Val) -> f64 {
    v.or(0.0)
}

pub fn on(k: &Val) -> bool {
    k.truthy() && k.get("guard").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}

pub struct Figures {
    pub reading: f64,
    pub parry_err: f64,
    pub react_ms: f64,
}
pub fn figures(k: &Val, has_senses: bool) -> Figures {
    let skill = js::min(10.0, js::max(0.0, num(kget(k, "skill"), 5.0)));
    Figures {
        reading: js::min(1.0, lerp3(READ, skill) * js::max(0.0, num(kget(k, "read"), 1.0))),
        parry_err: lerp3(PARRY, skill) * js::max(0.0, num(kget(k, "parry"), 1.0)),
        react_ms: if has_senses { senses::figures(k).react_ms } else { 250.0 },
    }
}

/// `Ward.seen(swing, now)`: what can be seen of a running swing, or null.
pub fn seen(swing: &Val, now: f64) -> Val {
    if !swing.truthy() {
        return Val::Null;
    }
    let t0 = swing.get("t0").num();
    let e = now - t0;
    let hold = swing.get("holdMs").or(0.0);
    let (windup, active, recover) = (swing.get("windup").num(), swing.get("active").num(), swing.get("recover").num());
    let stage = if e < windup {
        "windup"
    } else if swing.get("held").truthy() || e < windup + hold {
        "hold"
    } else if e < windup + hold + active {
        "active"
    } else if e < windup + hold + active + recover {
        "recover"
    } else {
        "done"
    };
    if stage == "done" {
        return Val::Null;
    }
    let aim = swing.get("aim");
    let height = if aim.get("height").finite() { aim.get("height").num() } else { js::max(AIM_LOW, js::min(AIM_HIGH, AIM_LEVEL + AIM_AHEAD * num(aim.get("pitch"), 0.0).tan())) };
    let act = if stage == "windup" {
        let b = swing.get("baseActive");
        if b.truthy() { b.num() } else { active }
    } else {
        active
    };
    let land_at = if stage == "hold" { None } else { Some(t0 + windup + if stage == "windup" { 0.0 } else { hold } + act * LAND) };
    let mut o = Val::obj();
    o.set("t0", swing.get("t0").clone());
    o.set("kind", swing.get("kind").clone());
    let v = swing.get("variant");
    o.set("variant", if v.truthy() { v.clone() } else { Val::Null });
    o.set("hand", if swing.get("hand").is("left") { "left" } else { "right" }.into());
    o.set("height", Val::Num(height));
    o.set("stage", stage.into());
    o.set("landAt", land_at.map_or(Val::Null, Val::Num));
    o.set("endAt", land_at.map_or(Val::Null, |l| Val::Num(l + act * (1.0 - LAND))));
    o
}

pub fn level(height: f64, variant: &Val) -> f64 {
    if variant.str().is_some_and(|v| HIGH_KINDS.contains(&v)) || height >= HIGH_M {
        1.0
    } else if height < LOW_M || variant.str().is_some_and(|v| v.starts_with("low-")) {
        -1.0
    } else {
        0.0
    }
}
pub fn side(s: &Val) -> f64 {
    let m = if s.get("hand").is("left") { -1.0 } else { 1.0 };
    let v = s.get("variant");
    if v.is("slash") || v.is("sweep") || v.is("low-sweep") {
        return SIDE * m;
    }
    if v.is("backhand") || v.is("low-backhand") {
        return -SIDE * m;
    }
    0.0
}
fn word(s: &Val) -> String {
    let v = s.get("variant");
    format!("{}{}", if s.get("kind").is("heavy") { "heavy " } else { "" }, if v.is("stab") || v.is("lunge") { "thrust" } else { "cut" })
}
fn level_word(l: &Val) -> &'static str {
    match l {
        Val::Num(x) if *x == -1.0 => "low",
        Val::Num(x) if *x == 0.0 => "middle",
        Val::Num(x) if *x == 1.0 => "high",
        _ => "undefined",
    }
}

/// What is hurt: the level that covers it, the side (+ left), how much.
pub struct Hurt {
    pub level: Option<f64>,
    pub side: f64,
    pub hurt: Val,
    pub blind_side: f64,
}
impl Hurt {
    /// From the page's `Ward.hurtOf` record: [level|null, side, hurt, blindSide].
    pub fn of(v: &Val) -> Hurt {
        let l = v.at(0);
        Hurt { level: if l.nullish() { None } else { Some(l.num()) }, side: v.at(1).num(), hurt: v.at(2).clone(), blind_side: v.at(3).num() }
    }
}

/// (level, side, right)
pub fn misread(truth: f64, sd: f64, p: f64, hurt: &Hurt, rng: &mut dyn FnMut() -> f64) -> (f64, f64, bool) {
    if rng() < p {
        return (truth, sd, true);
    }
    let lv = match hurt.level {
        Some(h) if (h - truth).abs() == 1.0 => h,
        _ => {
            if truth == 0.0 {
                if rng() < 0.5 { -1.0 } else { 1.0 }
            } else {
                0.0
            }
        }
    };
    (lv, -sd, false)
}
pub fn parry_at(land_at: f64, rise_ms: f64, window_ms: f64, err: f64, rng: &mut dyn FnMut() -> f64) -> Option<f64> {
    if !(window_ms > rise_ms) {
        return None;
    }
    Some(land_at - (rise_ms + window_ms) / 2.0 + (2.0 * rng() - 1.0) * err)
}
pub fn parries(at: f64, land_at: f64, rise_ms: f64, window_ms: f64) -> bool {
    land_at - at >= rise_ms && land_at - at <= window_ms
}
fn yaw_to(me: &Val, p: &Val) -> f64 {
    (me.n(0) - p.n(0)).jatan2(me.n(2) - p.n(2))
}
fn land(s: &Val) -> Option<f64> {
    let l = s.get("landAt");
    if same(l, &Val::Null) { None } else { Some(l.num()) }
}

#[allow(clippy::too_many_arguments)]
fn plan(w: &Val, s: &Val, view: &Val, gear: &Val, k: &Val, f: &Figures, now: f64, rng: &mut dyn FnMut() -> f64, inside: &mut dyn FnMut(f64, f64) -> bool) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let bold = num(k.get("bold"), 0.4);
    let (mp, yp) = (me.get("pos"), you.get("pos"));
    let (dx, dz) = (mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
    let h = js::hypot(dx, dz);
    let dist = if h != 0.0 && !h.is_nan() { h } else { 1e-6 };
    let radii = or0(me.get("radius")) + or0(you.get("radius"));
    let reach = num(you.get("reach"), 1.3);
    let land_at = land(s);
    let left = land_at.map_or(f64::INFINITY, |l| l - now);
    let walk = num(k.get("walk"), 2.8);
    let wind = num(me.get("wind"), 1000.0) / js::max(1.0, num(me.get("capacity"), 1000.0));
    let order = ORDER.iter().find(|(b, _)| bold < *b).unwrap().1;
    let r = w.get("read");
    let end_at = s.get("endAt");
    let mk = |act: &str| {
        let mut o = Val::obj();
        o.set("act", act.into());
        o
    };
    for &a in order {
        if a == "step" && land_at.is_some() {
            let need = reach + radii + STEP_PAD - dist;
            let to = [mp.n(0) + dx / dist * js::max(0.0, need), mp.n(2) + dz / dist * js::max(0.0, need)];
            if need > 0.0 && inside(to[0], to[1]) && need / walk <= left {
                let mut o = mk("step");
                o.set("goal", Val::pair(to[0], to[1]));
                o.set("until", end_at.clone());
                return o;
            }
        } else if a == "guard" && gear.get("guards").truthy() && wind >= BREATHLESS && (gear.get("up").truthy() || gear.get("riseMs").num() <= left) {
            let mut o = mk("guard");
            o.set("at", Val::Num(now));
            o.set("until", if land_at.is_none() { Val::Null } else { Val::Num(end_at.num() + AFTER_MS) });
            return o;
        } else if a == "parry" && gear.get("guards").truthy() && wind >= BREATHLESS && (s.get("kind").is("heavy") || r.get("held").truthy()) && let Some(l) = land_at {
            let rise = gear.get("riseMs").num();
            let aim_at = parry_at(l, rise, gear.get("windowMs").num(), 0.0, rng);
            let Some(aim_at) = aim_at else { continue };
            if l - js::max(aim_at, now) < rise {
                continue;
            }
            let down_from = if gear.get("up").truthy() { now } else { gear.get("downAt").num() };
            let at = js::max(now, aim_at + (2.0 * rng() - 1.0) * f.parry_err);
            if at - down_from < gear.get("restMs").num() {
                continue;
            }
            let mut o = mk("parry");
            o.set("at", Val::Num(at));
            o.set("until", Val::Num(end_at.num() + AFTER_MS));
            return o;
        } else if a == "strike" && bold >= STRIKE_BOLD && gear.get("own").truthy() && let Some(l) = land_at && !me.get("swinging").truthy() {
            let own = gear.get("own");
            let mine = now + own.get("windup").num() + own.get("active").num() * LAND;
            if dist <= num(me.get("reach"), 0.0) + radii && mine + STRIKE_LEAD < l {
                let mut o = mk("strike");
                o.set("until", Val::Num(l));
                return o;
            }
        }
    }
    mk("late")
}

fn reset(w: &mut Val) {
    let mut c = Val::obj();
    for (k, v) in [
        ("read", Val::Null),
        ("plan", Val::Null),
        ("up", false.into()),
        ("upAt", Val::Num(f64::NEG_INFINITY)),
        ("heldSince", Val::Null),
        ("restUntil", Val::Num(f64::NEG_INFINITY)),
        ("tired", false.into()),
        ("openUntil", Val::Num(f64::NEG_INFINITY)),
        ("blindUntil", Val::Num(f64::NEG_INFINITY)),
        ("blindSide", Val::Num(0.0)),
        ("say", "".into()),
        ("seenT0", Val::Null),
        ("firstAt", Val::Num(0.0)),
    ] {
        c.set(k, v);
    }
    // (Object.assign(w, create()): its other keys stay)
    if let Val::Obj(kv) = c {
        for (k, v) in kv {
            w.set(k.as_str(), v);
        }
    }
}

/// `Ward.decide`: the decision is None when `d` itself is kept.
/// `hurt` the page's `Ward.hurtOf(self.body)`; `inside` the page's
/// `Feet.inside` (true without feet).
#[allow(clippy::too_many_arguments)]
pub fn decide(w: &mut Val, view: &Val, d: &Val, belief: &Val, gear: &Val, k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, hurt: &Hurt, has_senses: bool, inside: &mut dyn FnMut(f64, f64) -> bool) -> (Option<Val>, bool, Val, String) {
    let off = (None, false, Val::Null, String::new());
    if !on(k) || !view.truthy() || !view.get("fighting").truthy() || !view.get("self").truthy() || !view.get("other").truthy() || !d.truthy() {
        if w.get("read").truthy() || w.get("up").truthy() {
            reset(w);
        }
        return off;
    }
    let (me, you) = (view.get("self"), view.get("other"));
    if same(me.get("alive"), &Val::Bool(false)) || same(me.get("awake"), &Val::Bool(false)) || d.get("intent").is("helpless") || !gear.truthy() {
        w.set("read", Val::Null);
        w.set("plan", Val::Null);
        w.set("up", false.into());
        w.set("heldSince", Val::Null);
        return off;
    }
    let f = figures(k, has_senses);
    let rearm = d.get("intent").is("rearm");
    let sees = !belief.truthy() || belief.get("kind").is("sees");
    let mut out: Option<Val> = None;
    let mut guard = false;
    let mut aim = Val::Null;
    let mut say = String::new();
    let (mp, yp) = (me.get("pos"), you.get("pos"));

    let s = if sees && !same(you.get("alive"), &Val::Bool(false)) && you.get("swing").truthy() { you.get("swing").clone() } else { Val::Null };
    let has_s = s.truthy();
    if has_s && !same(s.get("t0"), w.get("seenT0")) {
        w.set("seenT0", s.get("t0").clone());
        w.set("firstAt", Val::Num(now));
    }
    let noticed = has_s && (belief.truthy() || now - w.get("firstAt").num() >= f.react_ms);
    if w.get("read").truthy() && (!has_s || !same(s.get("t0"), w.get("read").get("t0"))) {
        let r = w.get("read");
        let ls = r.get("lastStage");
        if sees && r.get("committed").truthy() && (ls.is("windup") || ls.is("hold") || (r.get("moved").truthy() && !r.get("answered").is("step") && !same(r.get("level"), r.get("lastTrue")))) {
            w.set("openUntil", Val::Num(now + OPEN_MS));
            w.set("say", "fooled by a feint".into());
        }
        w.set("read", Val::Null);
        w.set("plan", Val::Null);
    }
    let open = now < w.get("openUntil").num();
    if noticed && !w.get("read").truthy() && !s.get("stage").is("recover") {
        let truth = level(s.get("height").num(), s.get("variant"));
        let sd = side(&s);
        let mut p = f.reading * (1.0 - HURT_READ * js::min(1.0, hurt.hurt.num() / 1000.0));
        if belief.truthy() && belief.get("oneEye").truthy() {
            p *= ONE_EYE_READ;
            let b = if has_senses { senses::bearing(mp, me.get("yaw").num(), yp) } else { 0.0 };
            if hurt.blind_side != 0.0 && sign(b) == hurt.blind_side {
                p *= BLIND_SIDE_READ;
            }
        }
        let (lv, sdv, _) = misread(truth, sd, p, hurt, rng);
        let mut r = Val::obj();
        r.set("t0", s.get("t0").clone());
        r.set("level", Val::Num(lv));
        r.set("side", Val::Num(sdv));
        r.set("lastTrue", Val::Num(truth));
        r.set("p", Val::Num(p));
        r.set("held", s.get("stage").is("hold").into());
        r.set("committed", false.into());
        r.set("answered", Val::Null);
        r.set("moved", false.into());
        r.set("lastStage", s.get("stage").clone());
        r.set("landAt", s.get("landAt").clone());
        r.set("plan", Val::Null);
        w.set("read", r);
    }
    let has_r = w.get("read").truthy();
    if has_r && has_s {
        let mut r = w.get("read").spread();
        if s.get("stage").is("hold") {
            r.set("held", true.into());
        }
        r.set("lastStage", s.get("stage").clone());
        let truth = level(s.get("height").num(), s.get("variant"));
        if !same(&Val::Num(truth), r.get("lastTrue")) {
            r.set("lastTrue", Val::Num(truth));
            r.set("moved", true.into());
            if rng() < r.get("p").num() {
                r.set("level", Val::Num(truth));
            }
        }
        let dist = js::hypot(mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
        let threat = dist <= num(you.get("reach"), 1.3) + or0(me.get("radius")) + or0(you.get("radius")) + REACH_PAD;
        let land_at = land(&s);
        if s.get("stage").is("recover") {
            let p = r.get("plan");
            let keep = p.truthy() && !same(p.get("until"), &Val::Null) && now < p.get("until").num();
            if !keep {
                r.set("plan", Val::Null);
            }
        } else if open {
            r.set("plan", Val::Null);
        } else if !threat {
            r.set("plan", Val::Null);
            say = format!("read a {}, out of its reach", word(&s));
        } else if !r.get("plan").truthy() || !same(r.get("landAt"), s.get("landAt")) {
            r.set("landAt", s.get("landAt").clone());
            let p = r.get("plan");
            let keep = p.truthy() && (p.get("act").is("guard") || p.get("act").is("parry")) && w.get("up").truthy();
            let mut np = if keep {
                let mut o = Val::obj();
                o.set("act", "guard".into());
                o.set("at", Val::Num(now));
                o.set("until", if land_at.is_none() { Val::Null } else { Val::Num(s.get("endAt").num() + AFTER_MS) });
                o
            } else {
                // (plan reads w.read: the record as it is now)
                let mut wr = w.clone();
                wr.set("read", r.clone());
                plan(&wr, &s, view, gear, k, &f, now, rng, inside)
            };
            let late = || {
                let mut o = Val::obj();
                o.set("act", "late".into());
                o
            };
            if rearm && !np.get("act").is("guard") && !np.get("act").is("parry") {
                np = late();
            }
            if rearm && !gear.get("shield").truthy() {
                np = late();
            }
            r.set("plan", np);
        }
        let p = r.get("plan").clone();
        let lv = level_word(r.get("level"));
        if p.truthy() {
            let act = p.get("act");
            if act.is("step") {
                let mut o = out.take().unwrap_or_else(|| d.spread());
                o.set("goal", p.get("goal").clone());
                o.set("face", Val::Num(yaw_to(mp, yp)));
                o.set("pace", Val::Null);
                o.set("attack", Val::Null);
                out = Some(o);
                say = format!("read a {} {}, stepped out", lv, word(&s));
                r.set("committed", true.into());
                r.set("answered", "step".into());
            } else if act.is("guard") {
                guard = true;
                say = format!("read a {} {}, guarding {}", lv, word(&s), lv);
                r.set("committed", true.into());
                r.set("answered", "guard".into());
            } else if act.is("parry") {
                guard = now >= p.get("at").num();
                say = if guard { format!("parrying {}", lv) } else { format!("read a {} {}, waiting to parry", lv, word(&s)) };
                r.set("committed", true.into());
                r.set("answered", "parry".into());
            } else if act.is("strike") {
                let da = d.get("attack");
                let a = if da.truthy() && da.get("kind").is("light") {
                    da.clone()
                } else {
                    let mut a = Val::obj();
                    a.set("kind", "light".into());
                    a.set("holdMs", Val::Num(0.0));
                    a.set("height", Val::Num(num(you.get("chest"), mp.n(1) + 1.3) - mp.n(1)));
                    a.set("hand", if me.get("hand").is("left") { "left" } else { "right" }.into());
                    a
                };
                let mut o = out.take().unwrap_or_else(|| d.spread());
                o.set("attack", a);
                out = Some(o);
                say = format!("read a {}, striking first", word(&s));
            } else if act.is("late") {
                say = format!("read a {} {}, too late", lv, word(&s));
            }
        }
        if guard {
            let mut a = Val::obj();
            a.set("level", r.get("level").clone());
            a.set("side", r.get("side").clone());
            aim = a;
        }
        w.set("read", r);
    }

    // blind
    if belief.truthy() && belief.get("blind").truthy() && gear.get("guards").truthy() && !rearm {
        let (h, st) = (belief.get("heard"), belief.get("struck"));
        let near = h.truthy() && h.get("kind").is("swing") && now - h.get("noticeAt").num() <= BLIND_NEAR && js::hypot(h.get("pos").n(0) - mp.n(0), h.get("pos").n(2) - mp.n(2)) <= num(you.get("reach"), 1.3) + or0(me.get("radius")) * 2.0 + BLIND_PAD;
        let felt = st.truthy() && now - st.get("t").num() <= BLIND_NEAR;
        if (near || felt) && now >= w.get("blindUntil").num() - BLIND_MS + BLIND_NEAR {
            let at = if felt { st.get("pos") } else { h.get("pos") };
            let b = if has_senses { senses::bearing(mp, me.get("yaw").num(), at) } else { 0.0 };
            w.set("blindUntil", Val::Num(now + BLIND_MS));
            w.set("blindSide", Val::Num(if b.abs() < 0.5 { 0.0 } else { sign(b) * SIDE }));
        }
        if now < w.get("blindUntil").num() {
            guard = true;
            let mut a = Val::obj();
            a.set("level", Val::Num(0.0));
            a.set("side", w.get("blindSide").clone());
            aim = a;
            say = "blind: heard a swing, guarding the middle".into();
        }
    }

    // the held guard
    let wind = num(me.get("wind"), 1000.0) / js::max(1.0, num(me.get("capacity"), 1000.0));
    if wind < LOW_WIND {
        w.set("tired", true.into());
    } else if wind >= OK_WIND {
        w.set("tired", false.into());
    }
    let gap = js::hypot(mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
    let last_at = w.get("lastAt").clone();
    if !last_at.is_undef() && now > last_at.num() && w.get("lastYou").truthy() && gap > 1e-6 {
        let (ux, uz) = ((mp.n(0) - yp.n(0)) / gap, (mp.n(2) - yp.n(2)) / gap);
        let ly = w.get("lastYou");
        let raw = (((yp.n(0) - ly.n(0)) * ux + (yp.n(2) - ly.n(1)) * uz) / (now - last_at.num())) * 1000.0;
        let c = or0(w.get("closing"));
        let closing = c + (raw - or0(w.get("closing"))) * js::min(1.0, (now - last_at.num()) / CLOSE_TAU_MS);
        w.set("closing", Val::Num(closing));
    }
    w.set("lastYou", Val::Arr(vec![yp.at(0).clone(), yp.at(2).clone()]));
    w.set("lastAt", Val::Num(now));
    if or0(w.get("closing")) >= CLOSING {
        w.set("comingUntil", Val::Num(now + CLOSE_KEEP_MS));
    }
    let r_plan = w.get("read").truthy() && has_r && w.get("read").get("plan").truthy();
    if !guard && !r_plan && !open && gear.get("guards").truthy() && !rearm && sees {
        let in_reach = gap <= num(you.get("reach"), 1.3) + or0(me.get("radius")) + HELD_PAD;
        let look = you.get("look");
        let cu = w.get("comingUntil");
        let coming = now < if cu.truthy() { cu.num() } else { f64::NEG_INFINITY };
        let ready = !same(you.get("alive"), &Val::Bool(false)) && !same(you.get("awake"), &Val::Bool(false)) && !you.get("down").truthy() && !look.get("recovering").truthy() && !look.get("opened").truthy() && coming;
        let out_attack = out.as_ref().map_or_else(|| d.get("attack").truthy(), |o| o.get("attack").truthy());
        let striking = (out_attack || me.get("swinging").truthy() || d.get("intent").is("in")) && gear.get("lowers").truthy();
        if in_reach && ready && !striking && !w.get("tired").truthy() && now >= w.get("restUntil").num() {
            if same(w.get("heldSince"), &Val::Null) {
                w.set("heldSince", Val::Num(now));
            }
            if now - w.get("heldSince").num() > HOLD_MS * if gear.get("shield").truthy() { SHIELD_HOLD } else { 1.0 } {
                w.set("heldSince", Val::Null);
                w.set("restUntil", Val::Num(now + REST_MS));
            } else {
                guard = true;
                let hands = you.get("hands");
                let weapon_side = if hands.truthy() && hands.get("hand").is("left") { -HELD_SIDE } else { HELD_SIDE };
                let mut a = Val::obj();
                a.set("level", Val::Num(hurt.level.unwrap_or(0.0)));
                a.set("side", Val::Num(if hurt.side != 0.0 { hurt.side * HELD_SIDE } else { weapon_side }));
                aim = a;
                say = if hurt.level.is_some() || hurt.side != 0.0 { "holding its guard over what is hurt" } else { "holding its guard up" }.into();
            }
        } else {
            w.set("heldSince", Val::Null);
            if w.get("tired").truthy() && in_reach {
                say = "lowered its guard to breathe".into();
            }
        }
    }
    let out_attack = |out: &Option<Val>| out.as_ref().map_or_else(|| d.get("attack").truthy(), |o| o.get("attack").truthy());
    if guard && out_attack(&out) && gear.get("lowers").truthy() {
        let mut o = out.take().unwrap_or_else(|| d.spread());
        o.set("attack", Val::Null);
        out = Some(o);
    }
    let parrying = has_r && w.get("read").truthy() && w.get("read").get("plan").truthy() && w.get("read").get("plan").get("act").is("parry");
    if !guard && w.get("up").truthy() && now - w.get("upAt").num() < MIN_UP_MS && !(out_attack(&out) && gear.get("lowers").truthy()) && !parrying {
        guard = true;
        aim = w.get("aim").clone();
    }
    if guard && !w.get("up").truthy() {
        w.set("upAt", Val::Num(now));
    }
    w.set("up", guard.into());
    if guard {
        w.set("aim", aim.clone());
    }
    if open && say.is_empty() {
        let ws = w.get("say");
        say = if ws.truthy() { ws.str().unwrap_or("").to_string() } else { "fooled by a feint".into() };
    }
    if !say.is_empty() {
        w.set("say", say.clone().into());
    }
    (out, guard, if guard { aim } else { Val::Null }, say)
}
