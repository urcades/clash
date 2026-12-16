//! The clone and throwing (`game/client/thrower.js`): what it would throw,
//! whether a throw reaches, the wind-up and the throw aimed as the Archer
//! aims, drawing its stowed weapon after, sidestepping your throw. Line for
//! line over the page's records; its memory `t` goes in and comes back. A
//! thing's full speed and drag (`Throw.fullSpeed`, `Throw.dragPerM`) the
//! page answers when asked (`flight`).

use crate::js::JsF64;
use crate::archer;
use crate::flight::{self, State};
use crate::js;
use crate::val::{same, Val};

const DRAW_RETRY_MS: f64 = 1000.0;
const DRAW_GIVE_MS: f64 = 5000.0;
const REACH_ERR: f64 = 0.3;
const CLOSED_M: f64 = 1.0;
const CLOSE_PAD: f64 = 1.5;

fn yaw_to(from: [f64; 2], to: [f64; 2]) -> f64 {
    (from[0] - to[0]).jatan2(from[1] - to[1])
}
fn arr3(a: [f64; 3]) -> Val {
    Val::Arr(vec![Val::Num(a[0]), Val::Num(a[1]), Val::Num(a[2])])
}
fn inc(a: &mut Val, key: &str, by: f64) {
    let x = a.get(key).num() + by;
    a.set(key, Val::Num(x));
}
fn obj(kv: Vec<(&str, Val)>) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn weapon_shape(s: &Val) -> bool {
    s.is("point") || s.is("tumble")
}
fn show(v: &Val) -> String {
    match v {
        Val::Num(x) => js::show(*x),
        Val::Undef => "undefined".into(),
        Val::Null => "null".into(),
        _ => v.str().unwrap_or("").to_string(),
    }
}

/// What it would throw (`pick`): (hand, the held record, hands on it).
pub struct Pick {
    pub hand: f64,
    pub it: Val,
    pub hands: f64,
}
pub fn pick(ctx: &Val) -> Option<Pick> {
    let mine = if ctx.truthy() { ctx.get("mine") } else { ctx };
    let (r, l) = (mine.get("right"), mine.get("left"));
    let mut held: Vec<Pick> = Vec::new();
    if r.truthy() && l.truthy() && same(r.get("item"), l.get("item")) {
        held.push(Pick { hand: 1.0, it: r.clone(), hands: 2.0 });
    } else {
        if r.truthy() {
            held.push(Pick { hand: 1.0, it: r.clone(), hands: r.get("hands").or(1.0) });
        }
        if l.truthy() {
            held.push(Pick { hand: 0.0, it: l.clone(), hands: l.get("hands").or(1.0) });
        }
    }
    let w = ctx.get("winding");
    if let Some(i) = held.iter().position(|h| h.it.get("bow").truthy() && h.it.get("shape").truthy() && ctx.truthy() && (ctx.get("bowThrow").truthy() || (w.truthy() && same(w.get("item"), h.it.get("item"))))) {
        return Some(held.swap_remove(i));
    }
    held.retain(|h| !h.it.get("bow").truthy());
    if let Some(i) = held.iter().position(|h| h.it.get("shape").is("point")) {
        return Some(held.swap_remove(i));
    }
    let st = ctx.get("stowed");
    if !(ctx.truthy() && st.truthy() && weapon_shape(st.get("shape"))) {
        return None;
    }
    held.iter().position(|h| h.it.get("shape").is("tumble")).map(|i| held.swap_remove(i))
}

/// Whether a thing thrown from `from` at `speed` with drag `c` passes
/// within REACH_ERR of `at` by the Archer's arc.
pub fn reaches(from: [f64; 3], at: [f64; 3], speed: f64, c: f64) -> bool {
    let (dx, dz) = (at[0] - from[0], at[2] - from[2]);
    let h = js::hypot(dx, dz);
    if !(h > 0.05) {
        return true;
    }
    let (pitch, _) = archer::arc(from, at, speed, c);
    let mut s = State { p: [0.0, 0.0, 0.0], v: [js::cos(pitch) * speed, js::sin(pitch) * speed, 0.0] };
    let dt = 1.0 / 240.0;
    let mut n = 0;
    while n < 2400 {
        let prev = s;
        s = flight::step(&s, dt, c, None);
        n += 1;
        if s.p[0] >= h {
            let u = (h - prev.p[0]) / js::max(1e-9, s.p[0] - prev.p[0]);
            let y = prev.p[1] + (s.p[1] - prev.p[1]) * u;
            return (at[1] - from[1] - y).abs() <= REACH_ERR;
        }
        if s.v[0] <= 0.0 || s.p[1] < -20.0 {
            return false;
        }
    }
    false
}

/// `Thrower.decide` → { decision, guard, windup, letDown, throw, line, say }.
/// `flight(hand, hands, which)` the page's full speed (which 0) or drag
/// (which 1) of what that hand holds.
#[allow(clippy::too_many_arguments)]
pub fn decide(t: &mut Val, view: &Val, d: &Val, ctx: &Val, k: &Val, aim_k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, limit: f64, z_more: f64, flight_of: &mut dyn FnMut(f64, f64, f64) -> f64) -> Val {
    let la = t.get("lastAt").clone();
    let frame_ms = if same(&la, &Val::Null) { 0.0 } else { js::max(0.0, now - la.num()) };
    t.set("lastAt", Val::Num(now));
    let out = |decision: Val, o: Vec<(&str, Val)>| {
        let guard = o.iter().find(|(k, _)| *k == "guard").map(|(_, v)| v.clone()).unwrap_or_else(|| if ctx.truthy() { ctx.get("guard").clone() } else { false.into() });
        let mut r = obj(vec![("decision", decision), ("guard", guard), ("windup", Val::Null), ("letDown", false.into()), ("throw", Val::Null), ("line", Val::Null), ("say", Val::Null)]);
        for (k, v) in o {
            r.set(k, v);
        }
        r
    };
    let winding = ctx.truthy() && ctx.get("winding").truthy();
    let let_down = |t: &mut Val, say: Val| {
        inc(t, "letdowns", 1.0);
        t.set("inBand", Val::Null);
        out(d.clone(), vec![("letDown", true.into()), ("say", say)])
    };
    if !k.truthy() || !k.get("on").truthy() || !ctx.truthy() || !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() {
        t.set("inBand", Val::Null);
        return if winding { let_down(t, Val::Null) } else { out(d.clone(), vec![]) };
    }
    let bowing = ctx.get("bow").truthy() && (ctx.get("bowThrow").truthy() || winding);
    if (ctx.get("bow").truthy() && !bowing) || ctx.get("locked").truthy() || ctx.get("wrapping").truthy() || ctx.get("pulling").truthy() {
        t.set("inBand", Val::Null);
        t.set("threw", Val::Null);
        return if winding { let_down(t, Val::Null) } else { out(d.clone(), vec![]) };
    }
    let (me, you) = (view.get("self"), view.get("other"));
    let (mp, yp) = (me.get("pos"), you.get("pos"));
    let m = [mp.n(0), mp.n(2)];
    let p = [yp.n(0), yp.n(2)];
    let (dx, dz) = (p[0] - m[0], p[1] - m[1]);
    let dist = js::hypot(dx, dz);
    let ux = if dist > 1e-6 { dx / dist } else { 0.0 };
    let uz = if dist > 1e-6 { dz / dist } else { 1.0 };
    let radii = me.get("radius").or(0.0) + you.get("radius").or(0.0);
    let mr = me.get("reach");
    let stand = (if mr.finite() { mr.num() } else { 1.0 }) + radii;
    let fight = archer::fighting(d);
    let look = you.get("look");
    let up = !matches!(you.get("alive"), Val::Bool(false)) && !you.get("down").truthy();
    let still = |say: String, o: Vec<(&str, Val)>| {
        let mut dec = d.spread();
        for (k, v) in [("attack", Val::Null), ("dash", false.into()), ("dashIn", false.into()), ("run", false.into()), ("crouch", false.into()), ("take", Val::Null), ("goal", Val::pair(m[0], m[1])), ("pace", Val::Null), ("face", Val::Num(yaw_to(m, p))), ("intent", "throw".into())] {
            dec.set(k, v);
        }
        let mut oo = vec![("guard", false.into()), ("say", say.into())];
        oo.extend(o);
        out(dec, oo)
    };
    let tk = ctx.get("throwK");
    let speed_of = |w: &Pick, share: f64, f: &mut dyn FnMut(f64, f64, f64) -> f64| (f(w.hand, w.hands, 0.0) * (share.floor() / 1000.0), f(w.hand, w.hands, 1.0));
    let yv = you.get("vel");
    let led = if matches!(yv.inner(), Val::Arr(_)) { archer::STRIKE_S } else { 0.0 };
    let vel = if yv.truthy() { [yv.n(0), yv.n(1)] } else { [0.0, 0.0] };

    // its wind-up
    if winding {
        let wd = ctx.get("winding");
        let w = match pick(ctx) {
            Some(w) if same(w.it.get("item"), wd.get("item")) => w,
            _ => return let_down(t, "its wind-up: what it held is gone".into()),
        };
        let share = js::min(1000.0, (js::max(0.0, now - wd.get("since").num()) * 1000.0) / tk.get("windupMs").num());
        let is_bow = w.it.get("bow").truthy();
        let close = dist < stand + CLOSE_PAD;
        let early = is_bow && close && share >= tk.get("leastPm").num();
        if !fight || !up || ctx.get("struck").truthy() || ctx.get("swinging").truthy() || ctx.get("wind").num() <= 0.0 || matches!(ctx.get("sees"), Val::Bool(false)) || (close && !early) {
            return let_down(t, "its wind-up let down".into());
        }
        if share < 1000.0 && !early {
            return still(format!("winding up ({})", js::show(js::round(share))), vec![]);
        }
        let (speed, c) = speed_of(&w, share, flight_of);
        let (tg_at, legs) = archer::target(you);
        let at = [tg_at.n(0), tg_at.n(1), tg_at.n(2)];
        let gale = ctx.get("gale");
        let wind = if gale.truthy() { Some([gale.n(0), gale.n(1), gale.n(2)]) } else { None };
        let aimed0 = archer::aim(archer::from_of(mp, [ux, 0.0, uz]), at, vel, speed, c, led, wind);
        let aimed = archer::aim(archer::from_of(mp, aimed0.0), at, vel, speed, c, led, wind);
        if !is_bow && !reaches(archer::from_of(mp, aimed.0), aimed.2, speed, c) {
            return let_down(t, "you are out of its reach: let down".into());
        }
        let dir = archer::spread(aimed.0, aim_k.get("aimRad").num(), rng);
        let from = archer::from_of(mp, dir);
        inc(t, "throws", 1.0);
        t.set("inBand", Val::Null);
        t.set("threw", obj(vec![("hand", wd.get("hand").clone()), ("item", w.it.get("item").clone()), ("at", Val::Num(now)), ("askedAt", Val::Num(f64::NEG_INFINITY))]));
        let weapon = show(w.it.get("weapon"));
        let say = if legs { format!("threw its {weapon} at your legs") } else { format!("threw its {weapon}") };
        let th = obj(vec![("from", arr3(from)), ("dir", arr3(dir)), ("weapon", w.it.get("weapon").clone()), ("item", w.it.get("item").clone())]);
        return still(say, vec![("throw", th)]);
    }

    // its bow, thrown at you when the Archer says
    if bowing {
        let w = pick(ctx);
        let ok = matches!(&w, Some(w) if w.it.get("bow").truthy());
        if !ok || ctx.get("swinging").truthy() || ctx.get("wind").num() <= 0.0 || ctx.get("struck").truthy() || !up {
            return out(d.clone(), vec![]);
        }
        let w = w.unwrap();
        return still(format!("too near: winding up its {}", show(w.it.get("weapon"))), vec![("windup", Val::Num(w.hand))]);
    }

    // after a throw: its stowed weapon drawn
    if t.get("threw").truthy() {
        let mut th = t.get("threw").spread();
        let hand_key = if same(th.get("hand"), &Val::Num(0.0)) { "left" } else { "right" };
        let mine = ctx.get("mine");
        let empty = !(mine.truthy() && mine.get(hand_key).truthy());
        let st = ctx.get("stowed");
        let since = now - th.get("at").num();
        if since > DRAW_GIVE_MS || !st.truthy() || !weapon_shape(st.get("shape")) || (!empty && since > DRAW_RETRY_MS) {
            t.set("threw", Val::Null);
        } else if empty && !ctx.get("swinging").truthy() && now - th.get("askedAt").num() >= DRAW_RETRY_MS {
            th.set("askedAt", Val::Num(now));
            let line = format!("draw 2 {}", show(th.get("hand")));
            t.set("threw", th);
            inc(t, "draws", 1.0);
            return out(d.clone(), vec![("line", line.into()), ("say", format!("drawing its {}", show(st.get("weapon"))).into())]);
        }
    }

    // facing your wind-up
    if fight && up && ((look.truthy() && look.get("winding").truthy()) || ctx.get("incoming").truthy()) && dist > stand + CLOSE_PAD {
        t.set("inBand", Val::Null);
        inc(t, "dodgeMs", frame_ms);
        let goal = archer::weave(t, now, rng, m, ux, uz, dist, aim_k.get("weaveM").num(), limit, z_more);
        let guard = ctx.get("shield").truthy();
        let mut dec = d.spread();
        for (k, v) in [("goal", goal), ("face", Val::Num(yaw_to(m, p))), ("run", (!guard).into()), ("pace", Val::Null), ("intent", "in".into())] {
            dec.set(k, v);
        }
        return out(dec, vec![("guard", guard.into()), ("say", if guard { "your throw: in behind its shield" } else { "your throw: sidestepping" }.into())]);
    }

    // whether to wind up
    let band = fight && !d.get("resting").truthy() && up && dist >= k.get("nearM").num() && dist <= k.get("farM").num() && !matches!(ctx.get("sees"), Val::Bool(false));
    if !band {
        t.set("inBand", Val::Null);
        return out(d.clone(), vec![]);
    }
    let band_of = || obj(vec![("since", Val::Num(now)), ("d", Val::Num(dist))]);
    if same(t.get("inBand"), &Val::Null) {
        t.set("inBand", band_of());
    }
    if now - t.get("inBand").get("since").num() < k.get("waitMs").num() {
        return out(d.clone(), vec![]);
    }
    if dist < t.get("inBand").get("d").num() - CLOSED_M {
        t.set("inBand", band_of());
        return out(d.clone(), vec![]);
    }
    if ctx.get("swinging").truthy() || ctx.get("wind").num() <= 0.0 || ctx.get("struck").truthy() {
        return out(d.clone(), vec![]);
    }
    let Some(w) = pick(ctx) else { return out(d.clone(), vec![]) };
    let (speed, c) = speed_of(&w, 1000.0, flight_of);
    let (tg_at, _) = archer::target(you);
    if !reaches(archer::from_of(mp, [ux, 0.0, uz]), [tg_at.n(0), tg_at.n(1), tg_at.n(2)], speed, c) {
        return out(d.clone(), vec![("say", format!("you are too far for its {}", show(w.it.get("weapon"))).into())]);
    }
    still(format!("you keep away: winding up its {}", show(w.it.get("weapon"))), vec![("windup", Val::Num(w.hand))])
}
