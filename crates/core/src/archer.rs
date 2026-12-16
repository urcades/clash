//! The clone and the bow (`game/client/archer.js`): aiming by the arc
//! (gravity and drag, led for the flight and the wind), the human spread,
//! and the choosing: pulling an arrow out of itself, keeping its range,
//! drawing and loosing, fetching arrows, the change-over, closing on your
//! bow. Line for line over the page's records; its memory `a` goes in and
//! comes back (its `fetched` set as a list). Also Bow's draw (`capPm`,
//! `sharePm`, the crossbow's span) and `leaving`.

use crate::js::JsF64;
use crate::flight::{self, State};
use crate::js;
use crate::val::{same, Val};

pub const EYE: f64 = 1.6;
const AHEAD: f64 = 0.45;
const BELOW: f64 = 0.08;
const CHEST: f64 = 1.3;
const LEGS: f64 = 0.55;
pub const STRIKE_S: f64 = 0.2;
const CLOSE_PAD: f64 = 1.5;
const AHEAD_M: f64 = 3.0;
const WEAVE_MS: [f64; 2] = [500.0, 1000.0];
const SETTLE: f64 = 2.0;
const RUN_PAST: f64 = 3.0;
const CHANGE_MS: f64 = 2000.0;
const FETCH_HOLD_MS: f64 = 500.0;
const FETCH_REACH: f64 = 1.0;
const ANSWER_MS: f64 = 1500.0;
const ROOM_PAD_S: f64 = 0.5;
const BOW_THROW_MS: f64 = 2500.0;
const PULL_RETRY_MS: f64 = 2000.0;
const BACK_STEP: f64 = 2.0;
const CORNERED: f64 = 0.3;
const WIND_LEAD_FROM: f64 = 0.3;
const WALK_MOST: f64 = 4.0;

pub type V3 = [f64; 3];

fn num(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn v3(v: &Val) -> V3 {
    [v.n(0), v.n(1), v.n(2)]
}
fn arr3(a: V3) -> Val {
    Val::Arr(vec![Val::Num(a[0]), Val::Num(a[1]), Val::Num(a[2])])
}

/// The pitch that carries an arrow from `from` to `to` at `speed` under
/// gravity and drag `c`, and its time there (`arc`).
pub fn arc(from: V3, to: V3, speed: f64, c: f64) -> (f64, f64) {
    let (dx, dz) = (to[0] - from[0], to[2] - from[2]);
    let h = js::hypot(dx, dz);
    let dy = to[1] - from[1];
    let mut pitch = dy.jatan2(js::max(1e-6, h));
    let mut t = h / js::max(1.0, speed);
    if !(h > 0.05) {
        return (pitch, t);
    }
    let dt = 1.0 / 240.0;
    for _ in 0..6 {
        let mut s = State { p: [0.0, 0.0, 0.0], v: [js::cos(pitch) * speed, js::sin(pitch) * speed, 0.0] };
        let mut n = 0;
        while s.p[0] < h && n < 2400 {
            let prev = s;
            s = flight::step(&s, dt, c, None);
            n += 1;
            if s.p[0] >= h {
                let u = (h - prev.p[0]) / js::max(1e-9, s.p[0] - prev.p[0]);
                let y = prev.p[1] + (s.p[1] - prev.p[1]) * u;
                t = (n as f64 - 1.0 + u) * dt;
                let err = dy - y;
                pitch += err.jatan2(h);
                break;
            }
        }
        if n >= 2400 {
            break;
        }
    }
    (js::max(-1.2, js::min(1.2, pitch)), t)
}

/// (dir, t, to): the look that puts an arrow through `at` moved on by
/// `vel` for its flight less `lead`, aimed off by the wind's drift (`aim`).
pub fn aim(from: V3, at: V3, vel: [f64; 2], speed: f64, c: f64, lead: f64, wind: Option<V3>) -> (V3, f64, V3) {
    let mut to = at;
    let mut r = arc(from, to, speed, c);
    for _ in 0..3 {
        let t = js::max(0.0, r.1 - lead);
        to = [at[0] + vel[0] * t, at[1], at[2] + vel[1] * t];
        r = arc(from, to, speed, c);
    }
    let dir_of = |q: V3, rr: (f64, f64)| {
        let (dx, dz) = (q[0] - from[0], q[2] - from[2]);
        let h0 = js::hypot(dx, dz);
        let h = if h0 != 0.0 && !h0.is_nan() { h0 } else { 1.0 };
        let cp = js::cos(rr.0);
        [(dx / h) * cp, js::sin(rr.0), (dz / h) * cp]
    };
    let mut q = to;
    if let Some(w) = wind
        && js::hypot3(w[0], js::or0(w[1]), w[2]) > WIND_LEAD_FROM
    {
        for _ in 0..2 {
            let d = drift(from, dir_of(q, r), speed, c, w, r.1);
            q = [to[0] - d[0], to[1] - d[1], to[2] - d[2]];
            r = arc(from, q, speed, c);
        }
    }
    (dir_of(q, r), r.1, to)
}

/// How far `wind` carries a flight against the same in still air (`drift`).
pub fn drift(from: V3, dir: V3, speed: f64, c: f64, wind: V3, t: f64) -> V3 {
    let dt = 1.0 / 240.0;
    let n = js::min(2400.0, js::max(1.0, js::round(t / dt))) as usize;
    let v = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
    let mut a = State { p: from, v };
    let mut b = State { p: from, v };
    for _ in 0..n {
        a = flight::step(&a, dt, c, Some(wind));
        b = flight::step(&b, dt, c, None);
    }
    [a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]]
}

/// A normal draw (Box-Muller).
fn normal(rng: &mut dyn FnMut() -> f64) -> f64 {
    let u = js::max(1e-12, rng());
    let w = rng();
    js::sqrt(-2.0 * js::log(u)) * js::cos(2.0 * std::f64::consts::PI * w)
}
pub fn spread(dir: V3, rad: f64, rng: &mut dyn FnMut() -> f64) -> V3 {
    if !(rad > 0.0) {
        return dir;
    }
    let yaw = dir[0].jatan2(dir[2]) + normal(rng) * rad;
    let pitch = js::asin(js::max(-1.0, js::min(1.0, dir[1]))) + normal(rng) * rad;
    let cp = js::cos(pitch);
    [js::sin(yaw) * cp, js::sin(pitch), js::cos(yaw) * cp]
}
pub fn from_of(pos: &Val, dir: V3) -> V3 {
    [pos.n(0) + dir[0] * AHEAD, pos.n(1) + EYE - BELOW + dir[1] * AHEAD, pos.n(2) + dir[2] * AHEAD]
}
/// (at, legs): where it aims at the player as it sees them.
pub fn target(you: &Val) -> (Val, bool) {
    let look = you.get("look");
    let hands = you.get("hands");
    let g = look.get("guard");
    let shielded = hands.truthy() && hands.get("shield").truthy() && !g.nullish();
    let centre = you.get("centre");
    if you.get("down").truthy() && matches!(centre.inner(), Val::Arr(_)) {
        return (centre.slice(), false);
    }
    let ch = you.get("chest");
    let pos = you.get("pos");
    let chest = if ch.finite() && ch.num() > 0.5 && ch.num() < 2.2 { ch.clone() } else { Val::Num(pos.at(1).num() + CHEST) };
    let y = if shielded { Val::Num(pos.at(1).num() + LEGS) } else { chest };
    (Val::Arr(vec![pos.at(0).clone(), y, pos.at(2).clone()]), shielded)
}

/// Its weaving goal (memory `a.weave`).
#[allow(clippy::too_many_arguments)]
pub fn weave(a: &mut Val, now: f64, rng: &mut dyn FnMut() -> f64, m: [f64; 2], ux: f64, uz: f64, dist: f64, weave_m: f64, limit: f64, z_more: f64) -> Val {
    let w = a.get("weave");
    if !w.truthy() || now >= w.get("until").num() {
        let sign = if w.truthy() { -w.get("sign").num() } else if rng() < 0.5 { -1.0 } else { 1.0 };
        let mut nw = Val::obj();
        nw.set("sign", Val::Num(sign));
        nw.set("until", Val::Num(now + WEAVE_MS[0] + (WEAVE_MS[1] - WEAVE_MS[0]) * rng()));
        a.set("weave", nw);
    }
    let side = a.get("weave").get("sign").num() * weave_m;
    let ahead = js::min(AHEAD_M, dist);
    let cl = |x: f64| js::max(-limit, js::min(limit, x));
    let lz = limit + z_more;
    let clz = |z: f64| js::max(-lz, js::min(lz, z));
    Val::pair(cl(m[0] + ux * ahead - uz * side), clz(m[1] + uz * ahead + ux * side))
}

// ---- Bow's draw ----
fn full_ms(k: &Val, draw_pm: f64, muscle: f64) -> f64 {
    js::max(1.0, js::max(k.get("drawMinMs").num(), (k.get("drawMs").num() * js::max(0.0, draw_pm)) / js::max(1.0, muscle)))
}
pub fn cap_pm(k: &Val, draw_pm: f64, muscle: f64) -> f64 {
    let need = (js::max(1.0, draw_pm) * js::max(1.0, k.get("reachPm").num())) / 1000.0;
    if muscle >= need { 1000.0 } else { js::min(1000.0, (js::max(0.0, muscle) * 1000.0) / need) }
}
pub fn share_pm(k: &Val, draw_pm: f64, muscle: f64, held_ms: f64) -> f64 {
    js::min((js::max(0.0, held_ms) * 1000.0) / full_ms(k, draw_pm, muscle), cap_pm(k, draw_pm, muscle))
}
pub fn spans(row: &Val) -> bool {
    row.truthy() && row.get("span_ms").num() > 0.0
}
fn span_ms(row: &Val, muscle: f64) -> f64 {
    js::max(1.0, (row.get("span_ms").num() * js::max(0.0, js::or0(row.get("draw_pm").num()))) / js::max(1.0, muscle))
}
pub fn span_share_pm(row: &Val, muscle: f64, held_ms: f64) -> f64 {
    if held_ms >= span_ms(row, muscle) { 1000.0 } else { 0.0 }
}
pub fn leaving(dir: V3, speed: f64, share: f64, body: V3) -> V3 {
    let mut b = body;
    let bl = js::hypot3(b[0], b[1], b[2]);
    if bl > WALK_MOST {
        b = [(b[0] * WALK_MOST) / bl, (b[1] * WALK_MOST) / bl, (b[2] * WALK_MOST) / bl];
    }
    let l0 = js::hypot3(dir[0], dir[1], dir[2]);
    let l = if l0 != 0.0 && !l0.is_nan() { l0 } else { 1.0 };
    [(dir[0] / l) * speed * share + b[0], (dir[1] / l) * speed * share + b[1], (dir[2] / l) * speed * share + b[2]]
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
fn yaw_to(from: [f64; 2], to: [f64; 2]) -> f64 {
    (from[0] - to[0]).jatan2(from[1] - to[1])
}
/// `${x}` of a number or string
fn show(v: &Val) -> String {
    match v {
        Val::Num(x) => js::show(*x),
        _ => v.str().unwrap_or("").to_string(),
    }
}
/// `!d.mode || /^fight/.test(d.mode)`
pub fn fighting(d: &Val) -> bool {
    let m = d.get("mode");
    !m.truthy() || show(m).starts_with("fight")
}
fn has(list: &Val, x: &Val) -> bool {
    list.items().iter().any(|y| same(y, x) || (y.num().is_nan() && x.num().is_nan() && matches!((y, x), (Val::Num(_), Val::Num(_)))))
}

/// `Archer.decide` → { decision, guard, lines, say, loose, drawing[, throwBow] }.
#[allow(clippy::too_many_arguments)]
pub fn decide(a: &mut Val, view: &Val, d: &Val, ctx: &Val, k: &Val, now: f64, rng: &mut dyn FnMut() -> f64, limit: f64, z_more: f64) -> Val {
    let mut lines: Vec<Val> = Vec::new();
    let let_down = |a: &mut Val, lines: &mut Vec<Val>| {
        if a.get("draw").truthy() {
            lines.push("letdown 2".into());
            a.set("draw", Val::Null);
            inc(a, "letdowns");
        }
    };
    let stop_pull = |a: &mut Val, lines: &mut Vec<Val>| {
        if a.get("pull").truthy() {
            lines.push("pull-stop 2".into());
            a.set("pull", Val::Null);
            inc(a, "pullsStopped");
            a.set("pullAt", Val::Num(now + PULL_RETRY_MS));
        }
    };
    let off = |lines: Vec<Val>| {
        obj(vec![("decision", d.clone()), ("guard", if ctx.truthy() { ctx.get("guard").clone() } else { false.into() }), ("lines", Val::Arr(lines)), ("say", Val::Null), ("loose", Val::Null), ("drawing", Val::Null)])
    };
    if !k.truthy() || !k.get("on").truthy() || !ctx.truthy() || !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() {
        let_down(a, &mut lines);
        stop_pull(a, &mut lines);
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
    let fight = fighting(d);
    let look = you.get("look");
    if ctx.get("locked").truthy() || ctx.get("wrapping").truthy() {
        let_down(a, &mut lines);
        stop_pull(a, &mut lines);
        return off(lines);
    }
    let here = || Val::pair(m[0], m[1]);
    let drawing_of = |a: &Val| {
        let dr = a.get("draw");
        if dr.truthy() { obj(vec![("since", dr.get("since").clone())]) } else { Val::Null }
    };
    let still = |a: &Val, lines: Vec<Val>, say: &str| {
        let dec = over(d, vec![("attack", Val::Null), ("dash", false.into()), ("dashIn", false.into()), ("run", false.into()), ("crouch", false.into()), ("goal", here()), ("pace", Val::Null), ("face", Val::Num(yaw_to(m, p)))]);
        obj(vec![("decision", dec), ("guard", false.into()), ("lines", Val::Arr(lines)), ("say", say.into()), ("loose", Val::Null), ("drawing", drawing_of(a))])
    };
    let res = |dec: Val, guard: Val, lines: Vec<Val>, say: Val, loose: Val, drawing: Val| obj(vec![("decision", dec), ("guard", guard), ("lines", Val::Arr(lines)), ("say", say), ("loose", loose), ("drawing", drawing)]);

    // pulling an arrow out of itself
    let yr = ctx.get("youReach");
    let you_reach = if yr.finite() { yr.num() } else { 1.0 };
    let room_s = js::max(0.0, dist - you_reach - radii) / js::max(0.1, num(ctx.get("youSpeed"), 1.6));
    let pull_ms = ctx.get("pullMs").num();
    let room = room_s >= pull_ms / 1000.0 + ROOM_PAD_S;
    if a.get("pull").truthy() {
        if !ctx.get("pullable").truthy() || ctx.get("struck").truthy() || dist < you_reach + radii + 0.5 {
            stop_pull(a, &mut lines);
        } else if now - a.get("pull").get("since").num() >= pull_ms {
            lines.push(format!("pull-done 2 {} {}", js::show(js::round(m[0] * 1000.0)), js::show(js::round(m[1] * 1000.0))).into());
            a.set("pull", Val::Null);
            inc(a, "pulls");
            return still(a, lines, "pulled an arrow out");
        } else {
            return still(a, lines, "pulling an arrow out");
        }
    }
    if ctx.get("pullable").truthy() && room && now >= a.get("pullAt").num() && !ctx.get("struck").truthy() && (fight || d.get("intent").is("evade")) && !ctx.get("swinging").truthy() && !a.get("fetch").truthy() {
        let_down(a, &mut lines);
        a.set("pull", obj(vec![("since", Val::Num(now))]));
        lines.push("pull 2".into());
        return still(a, lines, "room: pulling an arrow out");
    }

    let cl = |x: f64| js::max(-limit, js::min(limit, x));
    let clz = |z: f64| js::max(-(limit + z_more), js::min(limit + z_more, z));
    // with a bow in both hands
    let bow = ctx.get("bow");
    if bow.truthy() {
        let bk = ctx.get("bowK");
        let quiver = ctx.get("quiver").clone();
        let qlen = quiver.items().len();
        let out = over(d, vec![("attack", Val::Null), ("dash", false.into()), ("dashIn", false.into()), ("crouch", false.into()), ("take", Val::Null)]);
        let can_change = ctx.get("changeOver").truthy() && now - a.get("changeAt").num() >= CHANGE_MS && !ctx.get("swinging").truthy();
        let change = |a: &mut Val, mut lines: Vec<Val>, say: String| {
            if a.get("draw").truthy() {
                lines.push("letdown 2".into());
                a.set("draw", Val::Null);
                inc(a, "letdowns");
            }
            a.set("changeAt", Val::Num(now));
            inc(a, "changes");
            a.set("fetch", Val::Null);
            lines.push(ctx.get("changeOver").clone());
            let dec = over(&out, vec![("goal", here()), ("face", Val::Num(yaw_to(m, p))), ("run", false.into()), ("pace", Val::Null)]);
            res(dec, false.into(), lines, say.into(), Val::Null, Val::Null)
        };
        if !fight && !d.get("intent").is("regear") && !d.get("mode").is("dress") {
            let_down(a, &mut lines);
            return res(out, false.into(), lines, Val::Null, Val::Null, Val::Null);
        }
        let near_m = k.get("nearM").num();
        if dist < near_m && ctx.get("stowed").truthy() && can_change {
            let bt = a.get("bowThrow");
            if ctx.get("throwBow").truthy() && (!bt.truthy() || now - bt.get("since").num() < BOW_THROW_MS) {
                let_down(a, &mut lines);
                a.set("fetch", Val::Null);
                if !a.get("bowThrow").truthy() {
                    a.set("bowThrow", obj(vec![("since", Val::Num(now))]));
                    inc(a, "bowThrows");
                }
                let dec = over(&out, vec![("goal", here()), ("face", Val::Num(yaw_to(m, p))), ("run", false.into()), ("pace", Val::Null), ("intent", "bow".into())]);
                let mut r = res(dec, false.into(), lines, format!("inside {} m: its bow thrown at you", js::show(near_m)).into(), Val::Null, Val::Null);
                r.set("throwBow", true.into());
                return r;
            }
            a.set("bowThrow", Val::Null);
            return change(a, lines, format!("inside {} m: the change-over", js::show(near_m)));
        }
        a.set("bowThrow", Val::Null);
        if qlen == 0 && !a.get("draw").truthy() {
            let f = a.get("fetch").clone();
            if f.truthy() && now - f.get("at").num() > ANSWER_MS && f.get("sent").truthy() {
                let mut fetched = a.get("fetched").items().to_vec();
                if !has(&Val::Arr(fetched.clone()), f.get("arrow")) {
                    fetched.push(f.get("arrow").clone());
                }
                a.set("fetched", Val::Arr(fetched));
                a.set("fetch", Val::Null);
            }
            let fetched = a.get("fetched").clone();
            let lying: Vec<Val> = ctx.get("lying").items().iter().filter(|x| !has(&fetched, x.get("arrow")) && js::hypot(x.get("at").n(0) - p[0], x.get("at").n(2) - p[1]) >= near_m).cloned().collect();
            let far_of = |x: &Val| js::hypot(x.get("at").n(0) - m[0], x.get("at").n(2) - m[1]);
            let near = lying.iter().skip(1).fold(lying.first().cloned(), |b, x| b.map(|b| if far_of(x) < far_of(&b) { x.clone() } else { b }));
            if let Some(near) = near
                && dist >= near_m
            {
                let f = a.get("fetch");
                if !f.truthy() || !same(f.get("arrow"), near.get("arrow")) {
                    a.set("fetch", obj(vec![("arrow", near.get("arrow").clone()), ("at", Val::Num(now)), ("by", Val::Null), ("sent", false.into())]));
                }
                let far = far_of(&near);
                let at = near.get("at");
                if far > FETCH_REACH {
                    let mut f = a.get("fetch").spread();
                    f.set("by", Val::Null);
                    a.set("fetch", f);
                    let g = [at.n(0), at.n(2)];
                    let dec = over(&out, vec![("goal", Val::Arr(vec![at.at(0).clone(), at.at(2).clone()])), ("face", Val::Num(yaw_to(m, g))), ("run", (far > 2.0).into()), ("pace", Val::Null), ("intent", "fetch".into())]);
                    return res(dec, false.into(), lines, "out of arrows: fetching".into(), Val::Null, Val::Null);
                }
                let mut f = a.get("fetch").spread();
                if same(f.get("by"), &Val::Null) {
                    f.set("by", Val::Num(now));
                }
                if !f.get("sent").truthy() && now - f.get("by").num() >= FETCH_HOLD_MS {
                    lines.push(format!("fetch 2 {}", show(near.get("arrow"))).into());
                    f.set("sent", true.into());
                    f.set("at", Val::Num(now));
                    a.set("fetch", f);
                    inc(a, "fetches");
                } else {
                    a.set("fetch", f);
                }
                return still(a, lines, "taking up an arrow");
            }
            a.set("fetch", Val::Null);
            if can_change {
                return change(a, lines, if ctx.get("stowed").truthy() { "out of arrows: the change-over" } else { "out of arrows: the bow on its back" }.into());
            }
            let dec = over(&out, vec![("goal", here()), ("face", Val::Num(yaw_to(m, p))), ("run", false.into()), ("pace", Val::Null)]);
            return res(dec, false.into(), lines, "out of arrows".into(), Val::Null, Val::Null);
        }
        if qlen > 0 {
            a.set("fetch", Val::Null);
            a.set("fetched", Val::Arr(vec![]));
        }
        let far_m = k.get("farM").num();
        let mut goal = here();
        let mut run = false;
        let mut backing = false;
        if dist > far_m && !a.get("draw").truthy() {
            let k2 = (dist - (far_m - SETTLE)) / dist;
            goal = Val::pair(m[0] + dx * k2, m[1] + dz * k2);
            run = dist > far_m + RUN_PAST;
        } else if dist < near_m {
            let g = [cl(m[0] - ux * BACK_STEP), clz(m[1] - uz * BACK_STEP)];
            if js::hypot(g[0] - m[0], g[1] - m[1]) > CORNERED {
                goal = Val::pair(g[0], g[1]);
                run = true;
                backing = true;
            }
        }
        let face = Val::Num(yaw_to(m, p));
        let row = bow.get("row");
        let muscle = num(ctx.get("muscle"), 1000.0);
        let draw_pm = num(row.get("draw_pm"), 1000.0);
        let wind = ctx.get("wind").num();
        let span = spans(row);
        if a.get("draw").truthy() && (ctx.get("hindered").truthy() || (wind <= 0.0 && !span) || backing || ctx.get("swinging").truthy()) {
            let_down(a, &mut lines);
        }
        if !a.get("draw").truthy() && !backing && qlen > 0 && !ctx.get("hindered").truthy() && now >= a.get("readyAt").num() && wind > 0.0 && !matches!(ctx.get("sees"), Val::Bool(false)) && !matches!(you.get("alive"), Val::Bool(false)) && dist <= far_m + 1.0 && !ctx.get("swinging").truthy() {
            a.set("draw", obj(vec![("since", Val::Num(now)), ("arrow", quiver.at(0).clone())]));
            lines.push("nock 2".into());
        }
        let mut loose = Val::Null;
        let mut say: String = if backing { "too near: backing off".into() } else if dist > far_m { "in to its range".into() } else { "keeping its range".into() };
        if a.get("draw").truthy() {
            goal = here();
            let held = now - a.get("draw").get("since").num();
            let share = if span { span_share_pm(row, muscle, held) } else { share_pm(bk, draw_pm, muscle, held) };
            let cap = if span { 1000.0 } else { cap_pm(bk, draw_pm, muscle) };
            say = format!("drawing ({} of {})", js::show(js::round(share)), js::show(js::round(cap)));
            if share >= cap {
                let (t_at, legs) = target(you);
                let row_speed = num(row.get("speed_mm_s"), 50000.0) / 1000.0;
                let speed = row_speed * (share / 1000.0);
                let from0 = from_of(mp, [ux, 0.0, uz]);
                let yv = you.get("vel");
                let has_vel = matches!(yv.inner(), Val::Arr(_));
                let led = if has_vel { STRIKE_S } else { 0.0 };
                let vel = if yv.truthy() { [yv.n(0), yv.n(1)] } else { [0.0, 0.0] };
                let gale = ctx.get("gale");
                let wind3 = if gale.truthy() { Some(v3(gale)) } else { None };
                let drag = ctx.get("dragC").num();
                let at = v3(&t_at);
                let aimed0 = aim(from0, at, vel, speed, drag, led, wind3);
                let aimed = aim(from_of(mp, aimed0.0), at, vel, speed, drag, led, wind3);
                let dir = spread(aimed.0, k.get("aimRad").num(), rng);
                let from = from_of(mp, dir);
                let cv = ctx.get("vel");
                let body = if cv.truthy() { v3(cv) } else { [0.0, 0.0, 0.0] };
                let v = leaving(dir, row_speed, share / 1000.0, body);
                let dr = a.get("draw").clone();
                loose = obj(vec![("arrow", dr.get("arrow").clone()), ("share", Val::Num(share.floor())), ("from", arr3(from)), ("dir", arr3(dir)), ("v", arr3(v)), ("legs", legs.into())]);
                a.set("draw", Val::Null);
                a.set("readyAt", Val::Num(now + bk.get("nockMs").num()));
                inc(a, "shots");
                say = if legs { "loosed at your legs".into() } else { "loosed".into() };
            }
        }
        let dec = over(&out, vec![("goal", goal), ("face", face), ("run", run.into()), ("pace", Val::Null), ("intent", "bow".into())]);
        let drawing = drawing_of(a);
        return res(dec, false.into(), lines, say.into(), loose, drawing);
    }
    let_down(a, &mut lines);
    a.set("fetch", Val::Null);
    a.set("bowThrow", Val::Null);

    let near_m = k.get("nearM").num();
    let far_m = k.get("farM").num();
    if ctx.get("onBack").truthy() && ctx.get("changeOver").truthy() && !ctx.get("quiver").items().is_empty() && fight && !ctx.get("swinging").truthy() && !ctx.get("youBow").truthy() && dist >= (near_m + far_m) / 2.0 && now - a.get("changeAt").num() >= CHANGE_MS {
        a.set("changeAt", Val::Num(now));
        inc(a, "changes");
        lines.push(ctx.get("changeOver").clone());
        let dec = over(d, vec![("attack", Val::Null), ("dash", false.into())]);
        return res(dec, false.into(), lines, "you are far: the bow again".into(), Val::Null, Val::Null);
    }

    let mr = me.get("reach");
    let stand = (if mr.finite() { mr.num() } else { 1.0 }) + radii;
    if ctx.get("youBow").truthy() && fight && dist > stand + CLOSE_PAD {
        let goal = weave(a, now, rng, m, ux, uz, dist, k.get("weaveM").num(), limit, z_more);
        let guard = ctx.get("shield").truthy() && look.truthy() && look.get("drawing").truthy();
        let dec = over(d, vec![("goal", goal), ("face", Val::Num(yaw_to(m, p))), ("run", (!guard).into()), ("pace", Val::Null), ("intent", "in".into())]);
        return res(dec, guard.into(), lines, if guard { "your draw: in behind its shield" } else { "your bow: closing, weaving" }.into(), Val::Null, Val::Null);
    }
    res(d.clone(), ctx.get("guard").clone(), lines, Val::Null, Val::Null, Val::Null)
}
