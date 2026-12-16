//! The minds' sense of edges (`game/client/brink.js`): where a body stands
//! near a drop, driving the player toward one behind them and keeping its
//! own back from one. Line for line over the core's place ([`Place`]) and
//! the page's records ([`Val`]); its memory `st` goes in and comes back.

use crate::js::JsF64;
use crate::js;
use crate::place::Place;
use crate::val::Val;

const PI: f64 = std::f64::consts::PI;
pub const STEP: f64 = 0.25;
const WALL_R: f64 = 0.12;
pub const DIRS: usize = 12;
pub const SENSE_MS: f64 = 200.0;
pub const BACK_HOLD_MS: f64 = 700.0;
pub const SIDE_M: f64 = 1.2;
const ROOM_R: f64 = 0.3;
const PUSH_M: f64 = 1.5;
const NEAR_PAD: f64 = 2.0;
pub const MIN_DEADLY: f64 = 0.3;
const STEP_UP: f64 = 0.3;

/// The knobs (`Brink.knobs`' record).
#[derive(Clone, Copy)]
pub struct K {
    pub on: bool,
    pub want: f64,
    pub drop_m: f64,
    pub dead_m: f64,
    pub look_m: f64,
    pub drive_m: f64,
    pub back_m: f64,
    pub press_ms: f64,
}
impl K {
    pub fn of(k: &Val) -> K {
        K {
            on: k.get("on").truthy(),
            want: k.get("want").num(),
            drop_m: k.get("dropM").num(),
            dead_m: k.get("deadM").num(),
            look_m: k.get("lookM").num(),
            drive_m: k.get("driveM").num(),
            back_m: k.get("backM").num(),
            press_ms: k.get("pressMs").num(),
        }
    }
}

/// A drop met (`sense`'s), with the way it lies (`around`'s).
#[derive(Clone, Copy)]
pub struct Edge {
    pub dist: f64,
    pub fall: f64,
    pub spikes: bool,
    pub deadly: f64,
    pub dir: Option<[f64; 2]>,
}
impl Edge {
    pub fn to_val(&self) -> Val {
        let mut o = Val::obj();
        o.set("dist", self.dist.into());
        o.set("fall", self.fall.into());
        o.set("spikes", self.spikes.into());
        o.set("deadly", self.deadly.into());
        if let Some(d) = self.dir {
            o.set("dir", Val::pair(d[0], d[1]));
        }
        o
    }
}

/// Whether spikes stand at feet (x, y, z) (Hazard's zones).
pub fn spiked(h: &Val, x: f64, y: f64, z: f64) -> bool {
    if !h.truthy() || !h.get("zones").truthy() {
        return false;
    }
    for zn in h.get("zones").items() {
        let at = zn.get("at");
        if zn.get("kind").is("spikes") && x >= at.n(0) && x <= at.n(2) && z >= at.n(1) && z <= at.n(3) && y >= zn.get("y0").num() - 0.5 && y <= zn.get("y1").num() + 0.5 {
            return true;
        }
    }
    false
}

/// `Brink.sense(b, H, p, dir, k)`.
pub fn sense(b: &Place, h: &Val, p: [f64; 3], dir: [f64; 2], k: &K) -> Option<Edge> {
    let mut y = p[1];
    let mut d = STEP;
    while d <= k.look_m + 1e-9 {
        let (x, z) = (p[0] + dir[0] * d, p[2] + dir[1] * d);
        if b.hits([x, y + STEP_UP, z], 1.2, WALL_R) {
            return None;
        }
        let g = b.ground_at(x, z, y, STEP_UP).or_else(|| b.ground_at(x + 1e-4, z + 1e-4, y, STEP_UP));
        if let Some(g) = g {
            let fall = y - g;
            if fall > STEP_UP + 1e-6 {
                let spikes = spiked(h, x, g, z);
                if fall >= k.drop_m || spikes {
                    return Some(Edge { dist: d, fall, spikes, deadly: if spikes { 1.0 } else { js::min(1.0, fall / k.dead_m) }, dir: None });
                }
            }
            y = g;
        }
        d += STEP;
    }
    None
}

/// `Brink.around(b, H, p, k)`.
pub fn around(b: &Place, h: &Val, p: [f64; 3], k: &K) -> Option<Edge> {
    let mut best: Option<Edge> = None;
    for i in 0..DIRS {
        let a = (2.0 * PI * i as f64) / DIRS as f64;
        let dir = [js::sin(a), js::cos(a)];
        if let Some(e) = sense(b, h, p, dir, k) {
            if e.deadly * k.want >= MIN_DEADLY && best.is_none_or(|b| e.dist < b.dist) {
                best = Some(Edge { dir: Some(dir), ..e });
            }
        }
    }
    best
}

fn unit(dx: f64, dz: f64) -> Option<[f64; 2]> {
    let n = js::hypot(dx, dz);
    if n > 1e-9 { Some([dx / n, dz / n]) } else { None }
}
fn p3(v: &Val) -> [f64; 3] {
    [v.n(0), v.n(1), v.n(2)]
}
fn plays(e: &Val, k: &K) -> bool {
    e.truthy() && e.get("deadly").num() * k.want >= MIN_DEADLY
}

/// (goal, room)
fn off_line(b: &Place, h: &Val, me: [f64; 3], you: [f64; 3], k: &K) -> Option<([f64; 2], f64)> {
    let u = unit(you[0] - me[0], you[2] - me[2])?;
    let mut best: Option<([f64; 2], f64)> = None;
    for a in [PI / 2.0, -PI / 2.0, PI / 4.0, -PI / 4.0] {
        let (c, s) = (js::cos(a), js::sin(a));
        let dir = [u[0] * c - u[1] * s, u[0] * s + u[1] * c];
        let way = sense(b, h, me, dir, &K { look_m: SIDE_M + 0.5, ..*k });
        if way.is_some_and(|w| w.deadly * k.want >= MIN_DEADLY) {
            continue;
        }
        let q = [me[0] + dir[0] * SIDE_M, me[1], me[2] + dir[1] * SIDE_M];
        let back = unit(q[0] - you[0], q[2] - you[2]).and_then(|bu| sense(b, h, q, bu, k));
        let room = match back {
            Some(e) if e.deadly * k.want >= MIN_DEADLY => e.dist,
            _ => k.look_m + 1.0,
        };
        if best.is_none_or(|(_, r)| room > r + 1e-6) {
            best = Some(([q[0], q[2]], room));
        }
    }
    best
}

fn with(a: &Val, kv: Vec<(&str, Val)>) -> Val {
    let mut o = a.spread();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn answer(decision: Val, pushy: f64, press: bool, kind: Val, say: Val) -> Val {
    let mut o = Val::obj();
    o.set("decision", decision);
    o.set("pushy", pushy.into());
    o.set("press", press.into());
    o.set("kind", kind);
    o.set("say", say);
    o
}

/// `Brink.decide(st, d, ctx, k, now)`: `b` the place (none: `ctx.b`
/// missing), `h` Hazard's H (its zones), `st` changed in place.
pub fn decide(st: &mut Val, d: &Val, ctx: &Val, b: Option<&Place>, h: &Val, kv: &Val, now: f64) -> Val {
    let k = K::of(kv);
    let none = || answer(d.clone(), 0.0, false, Val::Null, Val::Null);
    let (Some(b), true) = (b, k.on && d.truthy() && ctx.truthy() && ctx.get("me").truthy() && ctx.get("you").truthy()) else {
        st.set("kind", Val::Null);
        return none();
    };
    let mode = if d.get("mode").truthy() { d.get("mode").clone() } else { Val::from("fight") };
    if ["flee", "regear", "yield", "helpless", "cower", "plead"].iter().any(|m| mode.is(m)) || ctx.get("take").truthy() || d.get("take").truthy() {
        st.set("kind", Val::Null);
        return none();
    }
    let (me, you) = (p3(ctx.get("me")), p3(ctx.get("you")));
    let you_dead = matches!(ctx.get("youAlive"), Val::Bool(false));
    let you_down = ctx.get("youDown").truthy();
    if now - st.get("at").num() >= SENSE_MS {
        st.set("at", now.into());
        let yv = if you_dead || you_down { None } else { around(b, h, you, &k) };
        st.set("you", yv.map(|e| e.to_val()).unwrap_or(Val::Null));
        let bu = unit(me[0] - you[0], me[2] - you[2]);
        st.set("back", bu.and_then(|bu| sense(b, h, me, bu, &k)).map(|e| e.to_val()).unwrap_or(Val::Null));
        let behind = match (bu, yv) {
            (Some(bu), Some(_)) => sense(b, h, you, [-bu[0], -bu[1]], &k),
            _ => None,
        };
        st.set("behind", behind.map(|e| e.to_val()).unwrap_or(Val::Null));
    }
    let face = (me[0] - you[0]).jatan2(me[2] - you[2]);
    let sm = ctx.get("shovedMe");
    let shoved_me = sm.finite() && sm.num() < k.press_ms;
    let sy = ctx.get("shovedYou");
    let shoved_you = sy.finite() && sy.num() < k.press_ms;
    let out = |st: &mut Val, kind: &str, decision: Val, pushy: f64, say: &str, press: bool| {
        if !st.get("kind").is(kind) {
            let mut c = st.get("counts").spread();
            let n = c.get(kind).num() + 1.0;
            c.set(kind, n.into());
            st.set("counts", c);
        }
        st.set("kind", kind.into());
        answer(decision, pushy, press, kind.into(), say.into())
    };
    let back_m = k.back_m * if shoved_me { 2.0 } else { 1.0 };
    let gap = js::hypot(you[0] - me[0], you[2] - me[2]);
    let near = gap <= k.look_m + NEAR_PAD && (you[1] - me[1]).abs() <= 1.0;
    let back = st.get("back").clone();
    let back_near = near && plays(&back, &k) && back.get("dist").num() <= back_m;
    if back_near && (now >= st.get("backUntil").num() || !st.get("backGoal").truthy()) {
        let o = off_line(b, h, me, you, &k);
        st.set("backGoal", o.map(|(g, _)| Val::pair(g[0], g[1])).unwrap_or(Val::Null));
        st.set("backUntil", (now + BACK_HOLD_MS).into());
    }
    if now < st.get("backUntil").num() && st.get("backGoal").truthy() {
        let g = st.get("backGoal").clone();
        let dec = with(d, vec![("goal", g), ("face", face.into()), ("pace", Val::Null), ("dash", false.into()), ("dashIn", false.into())]);
        return out(st, "back", dec, 0.0, if shoved_me { "shoved: away from the edge" } else { "its back to the edge: off the line" }, false);
    }
    st.set("backGoal", Val::Null);
    let quit = |st: &mut Val| {
        st.set("kind", Val::Null);
        none()
    };
    if !mode.is("fight") || you_down || you_dead {
        return quit(st);
    }
    let e = st.get("you").clone();
    if !e.truthy() || e.get("dist").num() > k.drive_m {
        return quit(st);
    }
    let Some(u) = unit(you[0] - me[0], you[2] - me[2]) else { return quit(st) };
    if gap > k.look_m + NEAR_PAD || (you[1] - me[1]).abs() > 1.0 {
        return quit(st);
    }
    let behind = st.get("behind").clone();
    let bb = if plays(&behind, &k) && behind.get("dist").num() <= k.drive_m { Some(behind) } else { None };
    let ed = [e.get("dir").n(0), e.get("dir").n(1)];
    let along = if bb.is_some() { 1.0 } else { u[0] * ed[0] + u[1] * ed[1] };
    let rad = ctx.get("radii");
    let close = js::max(if rad.truthy() { rad.num() } else { 0.5 }, 0.0) + 0.05;
    let stand = js::max(close, if ctx.get("stand").finite() { ctx.get("stand").num() } else { 1.2 });
    let which = bb.as_ref().unwrap_or(&e);
    let pushy = if which.get("dist").num() <= PUSH_M { js::min(1.0, k.want * which.get("deadly").num()) } else { 0.0 };
    let dg = d.get("goal");
    let feet_at = if dg.truthy() { js::hypot(dg.n(0) - you[0], dg.n(1) - you[2]) } else { stand };
    let stepping = d.get("intent").is("in");
    let on_line = |at: f64| if stepping && dg.truthy() { dg.clone() } else { Val::pair(you[0] - u[0] * at, you[2] - u[1] * at) };
    let face_in = if stepping && d.get("face").finite() { d.get("face").clone() } else { Val::Num(face) };
    if shoved_you && along > 0.0 {
        let dec = with(d, vec![("goal", on_line(stand)), ("face", face_in), ("pace", Val::Null), ("run", false.into())]);
        return out(st, "press", dec, pushy, "pressing after the shove", true);
    }
    if along >= js::cos((40.0 * PI) / 180.0) {
        let dec = with(d, vec![("goal", on_line(js::max(close, feet_at))), ("face", face_in), ("pace", Val::Null), ("run", false.into())]);
        return out(st, "drive", dec, pushy, "driving you to the edge", true);
    }
    let s = [you[0] - ed[0] * stand, you[2] - ed[1] * stand];
    let v = unit(me[0] - you[0], me[2] - you[2]).unwrap_or([-ed[0], -ed[1]]);
    let stands_at = |q: [f64; 2]| match b.ground_at(q[0], q[1], you[1], STEP_UP) {
        Some(g) => (g - you[1]).abs() <= STEP_UP + 0.05 && !b.hits([q[0], g + STEP_UP, q[1]], 1.2, ROOM_R),
        None => false,
    };
    if !stands_at(s) {
        return quit(st);
    }
    let mut goal = s;
    if v[0] * -ed[0] + v[1] * -ed[1] < js::cos((70.0 * PI) / 180.0) {
        let side = if v[0] * -ed[1] + v[1] * ed[0] >= 0.0 { 1.0 } else { -1.0 };
        let w = [-ed[1] * side, ed[0] * side];
        goal = [you[0] + (w[0] - ed[0] * 0.5) * stand, you[2] + (w[1] - ed[1] * 0.5) * stand];
        if !stands_at(goal) {
            return quit(st);
        }
    }
    let dec = with(d, vec![("goal", Val::pair(goal[0], goal[1])), ("face", (me[0] - you[0]).jatan2(me[2] - you[2]).into()), ("pace", Val::Null)]);
    out(st, "round", dec, 0.0, "round to put the edge behind you", false)
}
