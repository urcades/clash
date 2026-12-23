//! The clone and the gun (`game/client/gunner.js`): it keeps its range,
//! fires in bursts aimed as the Archer aims (its spread, its recoil not yet
//! settled), reloads, and puts an empty gun down. Line for line over the
//! page's records; its memory `s` goes in and comes back. Also Gun's
//! `auto` and `reloadMs`.

use crate::js::JsF64;
use crate::archer;
use crate::js;
use crate::val::Val;

const NEAR: f64 = 3.0;
const FAR: f64 = 18.0;
const FIRE: f64 = 35.0;
/// (the gun range: in a long place, a gunfight's range: near, far, fire)
const LONG: [f64; 3] = [8.0, 32.0, 90.0];
const RUN_PAST: f64 = 4.0;
const BURST_AUTO: [f64; 2] = [3.0, 6.0];
const BURST_SEMI: [f64; 2] = [2.0, 3.0];
const PULL_MS: f64 = 180.0;
const PAUSE_MS: [f64; 2] = [500.0, 900.0];
const RELOAD_ROOM: f64 = 6.0;
const BACK_STEP: f64 = 2.0;
const CORNERED: f64 = 0.3;

fn num(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn drawn(rng: &mut dyn FnMut() -> f64, r: [f64; 2]) -> f64 {
    r[0] + (r[1] - r[0]) * rng()
}
fn yaw_to(from: [f64; 2], to: [f64; 2]) -> f64 {
    (from[0] - to[0]).jatan2(from[1] - to[1])
}
fn arr3(a: [f64; 3]) -> Val {
    Val::Arr(vec![Val::Num(a[0]), Val::Num(a[1]), Val::Num(a[2])])
}
fn inc(a: &mut Val, key: &str) {
    let x = a.get(key).num() + 1.0;
    a.set(key, Val::Num(x));
}
fn obj(kv: Vec<(&str, Val)>) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn over(d: &Val, kv: Vec<(&str, Val)>) -> Val {
    let mut o = d.spread();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}

pub fn auto(row: &Val) -> bool {
    row.truthy() && row.get("auto").truthy()
}
pub fn reload_ms(row: &Val, loaded: f64, spare: f64, knob_ms: f64) -> f64 {
    let per = if row.truthy() { js::or0(row.get("round_ms").num()) } else { 0.0 };
    if !(per > 0.0) {
        return knob_ms;
    }
    let pel = js::max(1.0, { let p = js::or0(row.get("pellets").num()); if p == 0.0 { 1.0 } else { p } });
    per * js::max(1.0, (js::min(spare, js::max(0.0, js::or0(row.get("mag").num()) - loaded)) / pel).ceil())
}

/// The look `dir` turned by the recoil `r` ({ up, aside } rad).
pub fn kicked(dir: [f64; 3], r: &Val) -> [f64; 3] {
    let (up, aside) = (r.get("up").num(), r.get("aside").num());
    if !r.truthy() || !(up.abs() > 1e-9 || aside.abs() > 1e-9) {
        return dir;
    }
    let yaw = dir[0].jatan2(dir[2]) + aside;
    let pitch = js::max(-1.5, js::min(1.5, js::asin(js::max(-1.0, js::min(1.0, dir[1]))) + up));
    let cp = js::cos(pitch);
    [js::sin(yaw) * cp, js::sin(pitch), js::cos(yaw) * cp]
}

/// `Gunner.decide` → { decision, guard, lines, say, fire }.
#[allow(clippy::too_many_arguments)]
pub fn decide(s: &mut Val, view: &Val, d: &Val, ctx: &Val, k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, limit: f64, z_more: f64) -> Val {
    let mut lines: Vec<Val> = Vec::new();
    let stop_reload = |s: &mut Val, lines: &mut Vec<Val>| {
        if s.get("reload").truthy() {
            lines.push("reload 2 2".into());
            s.set("reload", Val::Null);
            inc(s, "reloadsStopped");
        }
    };
    let res = |dec: Val, guard: Val, lines: Vec<Val>, say: Val, fire: Val| obj(vec![("decision", dec), ("guard", guard), ("lines", Val::Arr(lines)), ("say", say), ("fire", fire)]);
    let off = |lines: Vec<Val>| res(d.clone(), if ctx.truthy() { ctx.get("guard").clone() } else { false.into() }, lines, Val::Null, Val::Null);
    if !k.truthy() || !k.get("on").truthy() || !ctx.truthy() || !ctx.get("gun").truthy() || !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() || ctx.get("locked").truthy() {
        stop_reload(s, &mut lines);
        s.set("burst", Val::Num(0.0));
        return off(lines);
    }
    if !archer::fighting(d) {
        stop_reload(s, &mut lines);
        return off(lines);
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
    let face = yaw_to(m, p);
    let gr = ctx.get("gun").get("row");
    let row = if gr.truthy() { gr.clone() } else { Val::obj() };
    let loaded = ctx.get("loaded");
    let nloaded = loaded.items().len();
    let spare = num(ctx.get("spare"), 0.0);
    let out = over(d, vec![("attack", Val::Null), ("dash", false.into()), ("dashIn", false.into()), ("crouch", false.into()), ("take", Val::Null), ("intent", "gun".into()), ("face", Val::Num(face)), ("pace", Val::Null)]);
    let cl = |x: f64| js::max(-limit, js::min(limit, x));
    let clz = |z: f64| js::max(-(limit + z_more), js::min(limit + z_more, z));
    let back_goal = || {
        let g = [cl(m[0] - ux * BACK_STEP), clz(m[1] - uz * BACK_STEP)];
        if js::hypot(g[0] - m[0], g[1] - m[1]) > CORNERED { Some(g) } else { None }
    };
    let you_reach = num(ctx.get("youReach"), 1.0);
    let long = z_more > 0.0;
    let (near_m, far_m, fire_m) = if long { (LONG[0], LONG[1], LONG[2]) } else { (NEAR, FAR, FIRE) };
    // (at a vantage: as far as its gun carries, and its aim there)
    let fire_m = num(ctx.get("fireM"), fire_m);
    let aim_rad = num(ctx.get("aimRad"), k.get("aimRad").num());
    let here = || Val::pair(m[0], m[1]);
    let stand = |out: &Val| over(out, vec![("goal", here()), ("run", false.into())]);

    // reloading
    if s.get("reload").truthy() {
        if dist < you_reach + radii + 0.5 || ctx.get("swinging").truthy() {
            stop_reload(s, &mut lines);
        } else if now - s.get("reload").get("since").num() >= s.get("reload").get("ms").num() {
            lines.push("reload 2 1".into());
            s.set("reload", Val::Null);
            inc(s, "reloads");
            s.set("burst", Val::Num(0.0));
            let r = now + drawn(rng, PAUSE_MS) / 2.0;
            s.set("readyAt", Val::Num(r));
            return res(stand(&out), false.into(), lines, "reloaded".into(), Val::Null);
        } else {
            return res(stand(&out), false.into(), lines, "reloading".into(), Val::Null);
        }
    }

    // empty
    if nloaded == 0 {
        if spare == 0.0 {
            if ctx.get("putLine").truthy() && now - s.get("putAt").num() > 1500.0 && !ctx.get("swinging").truthy() {
                lines.push(ctx.get("putLine").clone());
                s.set("putAt", Val::Num(now));
                inc(s, "puts");
            }
            return res(stand(&out), ctx.get("guard").clone(), lines, "out of rounds: the gun put down".into(), Val::Null);
        }
        let g = if dist < RELOAD_ROOM { back_goal() } else { None };
        if let Some(g) = g {
            let dec = over(&out, vec![("goal", Val::pair(g[0], g[1])), ("run", true.into())]);
            return res(dec, false.into(), lines, "empty: backing off to reload".into(), Val::Null);
        }
        if dist < you_reach + radii + 0.5 {
            return res(stand(&out), ctx.get("guard").clone(), lines, "empty and cornered".into(), Val::Null);
        }
        s.set("reload", obj(vec![("since", Val::Num(now)), ("ms", Val::Num(reload_ms(&row, 0.0, spare, num(ctx.get("reloadMs"), 2000.0))))]));
        lines.push("reload 2 0".into());
        return res(stand(&out), false.into(), lines, "empty: reloading".into(), Val::Null);
    }

    // its feet
    let mut goal = here();
    let mut run = false;
    let mut say: &str = "keeping its range";
    let sees_false = matches!(ctx.get("sees"), Val::Bool(false));
    if dist > far_m || sees_false {
        let dg = d.get("goal");
        if dg.truthy() {
            goal = dg.clone();
        }
        run = d.get("run").truthy() || dist > far_m + RUN_PAST;
        say = if sees_false { "looking for you" } else { "in to its range" };
    } else if dist < near_m
        && let Some(g) = back_goal()
    {
        goal = Val::pair(g[0], g[1]);
        say = "too near: backing off, firing";
    }

    // the burst
    let mut fire = Val::Null;
    let can = !sees_false && !matches!(you.get("alive"), Val::Bool(false)) && !ctx.get("swinging").truthy() && dist <= fire_m;
    if can && now >= s.get("readyAt").num() {
        if s.get("burst").num() <= 0.0 {
            let b = js::round(drawn(rng, if auto(&row) { BURST_AUTO } else { BURST_SEMI }));
            s.set("burst", Val::Num(b));
            inc(s, "bursts");
        }
        let (t_at, legs) = archer::target(you);
        let speed = num(row.get("speed_mm_s"), 360000.0) / 1000.0;
        let from0 = archer::from_of(mp, [ux, 0.0, uz]);
        let yv = you.get("vel");
        let led = if matches!(yv.inner(), Val::Arr(_)) { archer::STRIKE_S } else { 0.0 };
        let vel = if yv.truthy() { [yv.n(0), yv.n(1)] } else { [0.0, 0.0] };
        let at = [t_at.n(0), t_at.n(1), t_at.n(2)];
        let aimed = archer::aim(from0, at, vel, speed, num(ctx.get("dragC"), 0.0), led, None);
        let dir = kicked(archer::spread(aimed.0, aim_rad, rng), ctx.get("recoil"));
        fire = obj(vec![("round", loaded.at(0).clone()), ("from", arr3(archer::from_of(mp, dir))), ("dir", arr3(dir)), ("legs", legs.into())]);
        inc(s, "shots");
        let b = s.get("burst").num() - 1.0;
        s.set("burst", Val::Num(b));
        let cycle = js::max(60.0, num(row.get("cycle_ms"), 120.0)) + if auto(&row) { 0.0 } else { PULL_MS };
        let next = now + if b > 0.0 { cycle } else { js::max(cycle, drawn(rng, PAUSE_MS)) };
        s.set("readyAt", Val::Num(next));
        say = if legs { "fired at your legs" } else { "fired" };
    } else if !can {
        s.set("burst", Val::Num(0.0));
    }
    let dec = over(&out, vec![("goal", goal), ("run", run.into())]);
    res(dec, false.into(), lines, say.into(), fire)
}
