//! The clever clone's wind and dash (`game/client/pace.js`): it paces
//! itself, presses a gasping player, dashes back out of a blow it cannot
//! answer and in for a lunge, ducks under a level blow at its head, and
//! runs to close or to reach a weapon. Line for line over the page's
//! records; its memory `p` goes in and comes back. What needs the page's
//! other parts (the wind's costs, Move's dash, Blade's reading of the
//! player, Bout's trial of their blade, the rack) the page works out first
//! ([`Pre`]) or answers when asked (`ducks`, `dash_scale`).

use crate::js::JsF64;
use crate::js;
use crate::room::Room;
use crate::val::{same, Val};

const MARK_PAD: f64 = 100.0;
const DEEP: f64 = 250.0;
const READY_PAD: f64 = 200.0;
const BREATHE_OUT: f64 = 1.0;
const HARD_DEEP: f64 = 150.0;
const MISJUDGE: [f64; 3] = [150.0, 60.0, 15.0];
const MISJUDGE_MS: f64 = 3000.0;
const HOPE: f64 = 0.3;
const DASH_GAP_MS: f64 = 1500.0;
const NEED_GAP_MS: f64 = 300.0;
const DASH_LAG_MS: f64 = 40.0;
const REACH_PAD: f64 = 0.3;
const OUT_PAD: f64 = 0.2;
const LUNGE_MIN: f64 = 0.8;
const LUNGE_MS: f64 = 900.0;
const LUNGE_BOLD: f64 = 0.2;
const DUCK_LAG_MS: f64 = 30.0;
const RUN_FAR: f64 = 1.5;
const RUN_SPARE: f64 = 100.0;
const CHASE_SPEED: f64 = 0.9;
const CHASE_AWAY: f64 = 0.5;
const CHASE_NEAR: f64 = 0.3;

fn num(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn lerp3(a: [f64; 3], s: f64) -> f64 {
    if s <= 5.0 { a[0] + (a[1] - a[0]) * s / 5.0 } else { a[1] + (a[2] - a[1]) * (s - 5.0) / 5.0 }
}
fn or0(v: &Val) -> f64 {
    v.or(0.0)
}
fn yaw_to(from: &Val, to: &Val) -> f64 {
    (from.n(0) - to.n(0)).jatan2(from.n(2) - to.n(2))
}

pub fn on(k: &Val) -> bool {
    k.truthy() && k.get("pace").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}

pub struct Figures {
    pub floor: f64,
    pub ready: f64,
    pub misjudge: f64,
    pub bold: f64,
}
/// `fresh` the wind's fresh mark (its knobs', or its default)
pub fn figures(k: &Val, fresh: f64) -> Figures {
    let kb = if k.truthy() { k.get("bold") } else { k };
    let ks = if k.truthy() { k.get("skill") } else { k };
    let bold = js::min(1.0, js::max(0.0, num(kb, 0.4)));
    let skill = js::min(10.0, js::max(0.0, num(ks, 5.0)));
    let floor = fresh + MARK_PAD - DEEP * bold;
    Figures { floor, ready: floor + READY_PAD, misjudge: lerp3(MISJUDGE, skill), bold }
}

/// What the page works out for a decision.
pub struct Pre {
    /// the wind is the page's (`window.Wind`)
    pub wind: bool,
    pub fresh: f64,
    pub dash_cost: f64,
    pub light_cost: f64,
    /// what the decision's own blow (`d.attack`) costs
    pub attack_cost: f64,
    /// Blade's reading of the player (`Blade.seen`), or null
    pub seen: Val,
    pub strike_at: f64,
    /// `Feet.hold` (2 without feet)
    pub hold: f64,
    pub at_rack: bool,
    /// a full dash's speed, its burden's dash factor in
    pub dash_speed: f64,
    pub dash_by: f64,
    pub room: Option<Room>,
}

fn reset(p: &mut Val) {
    for (k, v) in [
        ("err", Val::Num(0.0)),
        ("errUntil", Val::Num(f64::NEG_INFINITY)),
        ("breathing", false.into()),
        ("dashAt", Val::Num(f64::NEG_INFINITY)),
        ("lungeUntil", Val::Num(f64::NEG_INFINITY)),
        ("duckUntil", Val::Num(f64::NEG_INFINITY)),
        ("duckT0", Val::Null),
        ("say", "".into()),
    ] {
        p.set(k, v);
    }
}

/// `{ ...out, k: v, ... }`
fn with(out: &mut Option<Val>, d: &Val, kv: &[(&str, Val)]) {
    let mut o = out.take().unwrap_or_else(|| d.spread());
    for (k, v) in kv {
        o.set(k, v.clone());
    }
    *out = Some(o);
}

/// `Pace.decide`: (decision (None: `d` itself), guard, say).
#[allow(clippy::too_many_arguments)]
pub fn decide(
    p: &mut Val,
    view: &Val,
    d: &Val,
    belief: &Val,
    ctx: &Val,
    k: &Val,
    now: f64,
    rng: &mut dyn FnMut() -> f64,
    pre: &Pre,
    ducks: &mut dyn FnMut() -> bool,
    dash_scale: &mut dyn FnMut(f64, f64) -> Option<f64>,
) -> (Option<Val>, bool, String) {
    let c = ctx;
    let off = (None, c.get("guard").truthy(), String::new());
    if !on(k) || !view.truthy() || !view.get("fighting").truthy() || !view.get("self").truthy() || !view.get("other").truthy() || !d.truthy() {
        if p.get("breathing").truthy() || p.get("say").truthy() {
            reset(p);
        }
        return off;
    }
    let (me, you) = (view.get("self"), view.get("other"));
    if same(me.get("alive"), &Val::Bool(false)) || same(me.get("awake"), &Val::Bool(false)) || d.get("intent").is("helpless") || me.get("posture").or(0.0) != 0.0 {
        return off;
    }
    let has_f = pre.room.is_some();
    let f = figures(k, pre.fresh);
    if now >= p.get("errUntil").num() {
        p.set("err", Val::Num((rng() * (1.0 + HOPE) - HOPE) * f.misjudge));
        p.set("errUntil", Val::Num(now + MISJUDGE_MS));
    }
    let judged = num(me.get("wind"), 1000.0) + p.get("err").num();
    let (dash_cost, light_cost) = (pre.dash_cost, pre.light_cost);
    let sees = !belief.truthy() || belief.get("kind").is("sees");
    let yl = you.get("look");
    let look = if sees && yl.truthy() { yl.clone() } else { Val::obj() };
    let breath = if sees {
        let b = look.get("breath");
        if b.truthy() { b.str().unwrap_or("").to_string() } else { "easy".into() }
    } else {
        "easy".into()
    };
    let s_seen = &pre.seen;
    let (mp, yp) = (me.get("pos"), you.get("pos"));
    let h = js::hypot(mp.n(0) - yp.n(0), mp.n(2) - yp.n(2));
    let dist = if h != 0.0 && !h.is_nan() { h } else { 1e-6 };
    let u = [(mp.n(0) - yp.n(0)) / dist, (mp.n(2) - yp.n(2)) / dist];
    let radii = or0(me.get("radius")) + or0(you.get("radius"));
    let strike_at = pre.strike_at;
    let floor = f.floor - if breath == "gasping" { HARD_DEEP } else if breath == "hard" { HARD_DEEP / 2.0 } else { 0.0 };
    let worth = look.get("opened").truthy() || you.get("down").truthy() || breath == "gasping";
    let face = Val::Num(yaw_to(mp, yp));
    let keep = |q: [f64; 2]| pre.room.map_or(q, |r| r.keep(q));
    let inside = |q: [f64; 2]| pre.room.is_none_or(|r| r.inside(q));
    let pt = |q: [f64; 2]| Val::pair(q[0], q[1]);
    let mut out: Option<Val> = None;
    let mut guard = c.get("guard").truthy();
    let mut say = String::new();
    let mut word: Option<&str> = None;
    let rearm = d.get("intent").is("rearm");
    let gasping = c.get("gasping").truthy();
    let cur = |out: &Option<Val>, key: &str| out.as_ref().map_or_else(|| d.get(key).clone(), |o| o.get(key).clone());

    // breathing
    if pre.wind && gasping {
        p.set("breathing", true.into());
    } else if p.get("breathing").truthy() {
        if judged >= f.ready {
            p.set("breathing", false.into());
        }
    } else if judged - light_cost < floor {
        p.set("breathing", true.into());
    }
    let pressing = breath == "gasping" && !you.get("down").truthy() && !same(you.get("alive"), &Val::Bool(false)) && judged >= light_cost && !gasping && !rearm;
    if p.get("breathing").truthy() && !pressing && !rearm {
        let back = js::max(pre.hold + BREATHE_OUT, dist);
        let goal = keep([yp.n(0) + u[0] * back, yp.n(2) + u[1] * back]);
        let g = if dist < back - 0.05 { pt(goal) } else { Val::Arr(vec![mp.at(0).clone(), mp.at(2).clone()]) };
        with(&mut out, d, &[("goal", g), ("face", face.clone()), ("pace", Val::Null)]);
        word = Some("breathing");
        say = if gasping { "gasping, backing off to breathe".into() } else { format!("breathing (wind {} of a floor {})", js::show(js::round(judged)), js::show(js::round(floor))) };
    }
    let toward = || keep([yp.n(0) + u[0] * strike_at, yp.n(2) + u[1] * strike_at]);
    if pressing {
        with(&mut out, d, &[("goal", pt(toward())), ("face", face.clone()), ("pace", Val::Null)]);
        word = Some("pressing");
        say = "you are gasping: pressing".into();
    }

    // a blow it cannot afford
    if cur(&out, "attack").truthy() {
        let ok = judged - pre.attack_cost >= floor || worth;
        if !ok {
            with(&mut out, d, &[("attack", Val::Null)]);
            if say.is_empty() {
                say = format!("kept its wind ({}): no blow", js::show(js::round(judged)));
            }
        } else if p.get("breathing").truthy() && !worth && !pressing {
            with(&mut out, d, &[("attack", Val::Null)]);
        }
    }

    // the swing it reads
    let w = c.get("ward");
    let r = if w.truthy() { w.get("read") } else { w };
    let s = if sees && you.get("swing").truthy() { you.get("swing").clone() } else { Val::Null };
    let (mut dash, mut dash_in, mut scale, mut crouch) = (false, false, Val::Null, false);
    let threat = s.truthy() && r.truthy() && same(r.get("t0"), s.get("t0")) && !same(s.get("landAt"), &Val::Null) && dist <= num(you.get("reach"), 1.3) + radii + REACH_PAD;
    if threat && !s.get("stage").is("recover") {
        let left = s.get("landAt").num() - now;
        let plan = r.get("plan");
        let act = if plan.truthy() { plan.get("act").clone() } else { Val::Null };
        if !same(p.get("duckT0"), s.get("t0")) && (act.is("late") || act.is("guard")) && same(r.get("level"), &Val::Num(1.0)) && left >= num(c.get("crouchMs"), 150.0) + DUCK_LAG_MS && ducks() {
            p.set("duckT0", s.get("t0").clone());
            p.set("duckUntil", Val::Num(s.get("endAt").num() + 100.0));
        }
        if !same(p.get("duckT0"), s.get("t0")) && act.is("late") && now - p.get("dashAt").num() >= NEED_GAP_MS && judged >= dash_cost {
            let need = num(you.get("reach"), 1.3) + radii + OUT_PAD - dist;
            let speed = pre.dash_speed * pre.dash_by;
            if need > 0.0 && left >= need / speed * 1000.0 + DASH_LAG_MS && inside([mp.n(0) + u[0] * 2.5, mp.n(2) + u[1] * 2.5]) {
                dash = true;
                say = "read a blow too late: dashed out".into();
            }
        }
    }
    if now < p.get("duckUntil").num() && s.truthy() && same(p.get("duckT0"), s.get("t0")) {
        crouch = true;
        word = Some("ducking");
        say = "ducked under a blow at its head".into();
    }

    // the lunge
    let sg = |key: &str| s_seen.truthy() && s_seen.get(key).truthy();
    let opening = s_seen.truthy() && (sg("opened") || sg("busy") || sg("turned")) && !you.get("down").truthy();
    if !dash && !crouch && opening && !p.get("breathing").truthy() && !rearm && c.get("ready").truthy() && !me.get("swinging").truthy() && f.bold >= LUNGE_BOLD && now - p.get("dashAt").num() >= DASH_GAP_MS {
        let gap = dist - strike_at;
        let spare = judged - dash_cost - light_cost;
        let sc = if gap >= LUNGE_MIN { dash_scale(gap, pre.dash_by) } else { None };
        if let Some(sc) = sc
            && sc > 0.2
            && (spare >= floor || (worth && spare >= 0.0))
        {
            dash = true;
            dash_in = true;
            scale = Val::Num(sc);
            p.set("lungeUntil", Val::Num(now + LUNGE_MS));
            say = format!("lunged in at {}", if sg("opened") { "an opening" } else if sg("turned") { "your back" } else { "your recovery" });
        }
    }
    if dash {
        p.set("dashAt", Val::Num(now));
        let a = if dash_in { cur(&out, "attack") } else { Val::Null };
        with(&mut out, d, &[("dash", true.into()), ("dashIn", dash_in.into()), ("dashScale", scale.clone()), ("attack", a)]);
        guard = false;
        word = Some("dashing");
    }
    if now < p.get("lungeUntil").num() && !dash && !rearm {
        let g = if has_f { pt(toward()) } else { cur(&out, "goal") };
        with(&mut out, d, &[("goal", g), ("face", face.clone()), ("pace", Val::Null)]);
        if word.is_none() {
            word = Some("lunging");
        }
    }
    if crouch {
        with(&mut out, d, &[("crouch", true.into())]);
    }

    // running
    if !dash && !crouch && !p.get("breathing").truthy() && !gasping && judged >= floor + RUN_SPARE {
        let og = cur(&out, "goal");
        if rearm && og.truthy() {
            if js::hypot(og.n(0) - mp.n(0), og.n(1) - mp.n(2)) > RUN_FAR {
                with(&mut out, d, &[("run", true.into()), ("pace", Val::Null)]);
                word = Some("running");
                if say.is_empty() {
                    say = "running for a weapon".into();
                }
            }
        } else if s_seen.truthy() && (sg("turned") || pre.at_rack) && !you.get("down").truthy() && c.get("ready").truthy() && !me.get("swinging").truthy() && dist - strike_at > RUN_FAR {
            let g = if has_f { pt(toward()) } else { og };
            with(&mut out, d, &[("goal", g), ("face", face.clone()), ("run", true.into()), ("pace", Val::Null)]);
            word = Some("running");
            if say.is_empty() {
                say = if sg("turned") { "you turned away: running in" } else { "you are at the rack: running in" }.into();
            }
        }
    }
    let vel = you.get("vel");
    let has_vel = matches!(vel.inner(), Val::Arr(_));
    let your_speed = if has_vel { js::hypot(vel.n(0), vel.n(1)) } else { 0.0 };
    let along = if has_vel && your_speed > 1e-6 { (vel.n(0) * u[0] + vel.n(1) * u[1]) / your_speed } else { 0.0 };
    let chasing = sees && has_vel && (your_speed >= num(k.get("walk"), 2.8) * CHASE_SPEED || along <= -CHASE_AWAY) && d.get("intent").is("in");
    let og = cur(&out, "goal");
    if chasing && !cur(&out, "run").truthy() && !dash && !crouch && !p.get("breathing").truthy() && !gasping && !rearm && !you.get("down").truthy() && judged >= floor && og.truthy() && js::hypot(og.n(0) - mp.n(0), og.n(1) - mp.n(2)) > CHASE_NEAR {
        with(&mut out, d, &[("run", true.into()), ("pace", Val::Null)]);
        if word.is_none() {
            word = Some("running");
        }
        if say.is_empty() {
            say = "you are getting away: running after you".into();
        }
    }
    if pressing && dist - strike_at > RUN_FAR && !cur(&out, "run").truthy() && !gasping && judged >= light_cost + RUN_SPARE {
        with(&mut out, d, &[("run", true.into())]);
    }

    if let Some(wd) = word {
        let m = d.get("mode");
        let mode = if m.truthy() { js_str(m) } else { "fight".into() };
        with(&mut out, d, &[("mode", format!("{mode}, {wd}").into())]);
    }
    if breath != "easy" && sees && say.is_empty() {
        say = format!("you breathe {}", if breath == "hard" { "hard" } else { "in gasps" });
    }
    if !say.is_empty() {
        p.set("say", say.clone().into());
    }
    (out, guard, say)
}

/// `${x}` for the strings and numbers a mode is
fn js_str(v: &Val) -> String {
    match v {
        Val::Num(x) => js::show(*x),
        _ => v.str().unwrap_or("").to_string(),
    }
}
