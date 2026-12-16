//! The clone reads the weather (`game/client/weather-mind.js`): careful on
//! slippery ground, a torch at night, your trail when it has lost you, a
//! fire when chilled, closing unseen in thick air. Line for line over the
//! page's records ([`Val`]); its memory `w` goes in and comes back.

use crate::js::JsF64;
use crate::js;
use crate::val::Val;

const ENGAGED_M: f64 = 6.0;
const ARRIVE_M: f64 = 0.8;
const WADE_M: f64 = 0.3;
const FIRE_COST: f64 = 30.0;
const DRAG_LEAST: f64 = 0.2;
const WARM_M: f64 = 1.1;
const CIRCLE_M: f64 = 1.5;
const CIRCLE_RATE: f64 = 0.6;
const LIGHT_MS: f64 = 1500.0;
const HURT_TORCH: f64 = 500.0;
const DIM: f64 = 0.3;
const BUSY: [&str; 8] = ["flee", "cower", "plead", "helpless", "yield", "rearm", "regear", "wrap"];

/// What one metre of footing costs (`WeatherMind.cost`): drag, depth, grip
/// as the page has them (NaN for none: not finite), `fire` burning oil;
/// `slip` and `foot` the knobs.
pub fn cost(drag: f64, depth: f64, grip: f64, fire: bool, slip: f64, foot: f64) -> f64 {
    let drag = js::max(DRAG_LEAST, js::min(1.0, if drag.is_finite() { drag } else { 1.0 }));
    let slow = 1.0 / drag - 1.0;
    let wade = if depth > 0.02 { depth / WADE_M } else { 0.0 };
    let slip = slip * (1.0 - js::max(0.0, js::min(1.0, if grip.is_finite() { grip } else { 1.0 })));
    js::max(0.0, foot) * (slow + wade + slip) + if fire { FIRE_COST } else { 0.0 }
}

/// What the weather adds to its boldness (`WeatherMind.temper`): `by` 1 the
/// orc and the undead, −0.5 a man or a woman, else 0; fog and snow as the
/// page's `(w && w.fog) || 0`.
pub fn temper(by: f64, fog: f64, snow: f64, shiver: f64, fog_bold: f64, cold_bold: f64) -> f64 {
    let fog = js::max(0.0, js::min(1.0, fog));
    let snow = js::max(0.0, js::min(1.0, snow));
    let thick = js::max(fog, js::max(0.0, (snow - 0.5) / 0.5));
    by * fog_bold * thick - cold_bold * js::max(0.0, js::min(1.0, shiver))
}

fn flat(a: &Val, b: &Val) -> f64 {
    js::hypot(a.n(0) - b.n(0), a.n(2) - b.n(2))
}
fn yaw_to(from: &Val, to: &Val) -> f64 {
    (from.n(0) - to.n(0)).jatan2(from.n(2) - to.n(2))
}
fn nearest<'a>(me: &Val, list: &'a Val, most: f64) -> Option<&'a Val> {
    let (mut best, mut bd) = (None, most);
    for x in list.items() {
        let p = if x.get("p").truthy() { x.get("p") } else { x.get("pos") };
        if !p.truthy() {
            continue;
        }
        let dd = flat(me, p);
        if dd < bd {
            bd = dd;
            best = Some(x);
        }
    }
    best
}

/// A point `m` m from `p` toward `from` (on the floor; `p`'s height kept).
pub fn toward(p: &Val, from: &Val, m: f64) -> Val {
    let (dx, dz) = (from.n(0) - p.n(0), from.n(2) - p.n(2));
    let dd = js::hypot(dx, dz);
    if dd > 1e-6 {
        Val::Arr(vec![Val::Num(p.n(0) + (dx / dd) * js::min(m, dd)), p.at(1).clone(), Val::Num(p.n(2) + (dz / dd) * js::min(m, dd))])
    } else {
        p.slice()
    }
}

/// `!o.goal || Math.hypot(o.goal[0] - me[0], o.goal[1] - me[2]) < 0.3`
fn goal_near(g: &Val, me: &Val) -> bool {
    !g.truthy() || js::hypot(g.n(0) - me.n(0), g.n(1) - me.n(2)) < 0.3
}

fn inc(w: &mut Val, key: &str) {
    let n = w.get(key).num() + 1.0;
    w.set(key, Val::Num(n));
}

/// `WeatherMind.decide`: `None` when off or not fighting (the page keeps
/// `d` itself); else `{ decision, say, light, doing }`. `w` updated.
pub fn decide(w: &mut Val, view: &Val, d: &Val, b: &Val, ctx: &Val, k: &Val, now: f64) -> Option<Val> {
    let me_self = view.get("self");
    if !k.truthy() || !k.get("on").truthy() || !d.truthy() || !view.truthy() || !me_self.truthy() || !view.get("fighting").truthy() || !ctx.truthy() {
        return None;
    }
    let me = me_self.get("pos");
    let you = view.get("other");
    let intent = d.get("intent");
    let busy = intent.is("helpless") || intent.is("rearm") || d.get("mode").str().is_some_and(|m| BUSY.contains(&m)) || !d.get("take").nullish();
    let sees = !b.truthy() || b.get("kind").is("sees");
    let dist = if you.truthy() && you.get("pos").truthy() { flat(me, you.get("pos")) } else { f64::INFINITY };
    let engaged = sees && dist < ENGAGED_M;
    let mut o = d.spread();
    let mut says: Vec<String> = Vec::new();
    let mut light = Val::Null;
    let mut doing = Val::Null;
    if b.truthy() && b.get("kind").is("sees") {
        let t = js::max(w.get("trailT").num(), now - 2000.0);
        w.set("trailT", Val::Num(t));
    }

    let grip = ctx.get("grip");
    let careful = grip.finite() && grip.num() < k.get("care").num();
    if careful {
        let foot = ctx.get("footName");
        says.push(format!("careful on the {}", if foot.truthy() { foot.str().unwrap_or("slippery ground") } else { "slippery ground" }));
        inc(w, "cares");
        doing = "care".into();
    }
    let mut goal_set = false;
    let go_to = |o: &mut Val, says: &mut Vec<String>, p: &Val, face: Option<f64>, text: &str| {
        o.set("goal", Val::Arr(vec![p.at(0).clone(), p.at(2).clone()]));
        if let Some(f) = face {
            o.set("face", Val::Num(f));
        }
        o.set("attack", Val::Null);
        o.set("dash", false.into());
        o.set("dashIn", false.into());
        o.set("pace", Val::Null);
        says.push(text.to_string());
    };
    let here = || Val::Arr(vec![me.at(0).clone(), me.at(2).clone()]);

    // at night, a torch
    if k.get("torch").truthy() && ctx.get("night").truthy() && !busy && !engaged && !(ctx.get("hurt").num() > HURT_TORCH) {
        let torch = ctx.get("torch");
        if torch.truthy() && !torch.get("lit").truthy() {
            if ctx.get("fireNear").truthy() {
                o.set("goal", here());
                o.set("attack", Val::Null);
                goal_set = true;
                doing = "torch".into();
                says.push("lights its torch".into());
                if now - w.get("lightAt").num() >= LIGHT_MS {
                    w.set("lightAt", Val::Num(now));
                    light = torch.get("hand").clone();
                }
            } else if let Some(f) = nearest(me, ctx.get("fires"), k.get("torchM").num()) {
                go_to(&mut o, &mut says, &toward(f.get("p"), me, WARM_M * 0.6), None, "goes to light its torch");
                goal_set = true;
                doing = "torch".into();
            }
        } else if !ctx.get("lit").truthy() && !torch.truthy() && !ctx.get("freeHand").nullish() {
            if let Some(t) = nearest(me, ctx.get("torches"), k.get("torchM").num()) {
                if flat(me, t.get("pos")) <= ctx.get("takeReach").or(1.4) {
                    o.set("goal", here());
                    o.set("attack", Val::Null);
                    goal_set = true;
                    doing = "torch".into();
                    o.set("take", t.get("place").clone());
                    o.set("takeFrom", "rack".into());
                    o.set("takeHand", ctx.get("freeHand").clone());
                    o.set("takeItem", t.get("item").clone());
                    says.push("takes a torch".into());
                    inc(w, "torches");
                } else {
                    go_to(&mut o, &mut says, &toward(t.get("pos"), me, 0.6), None, "fetches a torch");
                    goal_set = true;
                    doing = "torch".into();
                }
            }
        }
    }

    // lost: your trail
    let signs = ctx.get("signs");
    if !goal_set && !busy && b.truthy() && b.get("kind").is("lost") && signs.truthy() && !signs.is_empty() {
        let newest = |after: f64| {
            let mut pick: Option<&Val> = None;
            for s in signs.items() {
                if s.get("t").num() > after && pick.is_none_or(|p| s.get("t").num() > p.get("t").num()) {
                    pick = Some(s);
                }
            }
            pick
        };
        let mut pick = newest(w.get("trailT").num());
        if let Some(p) = pick {
            if flat(me, p.get("pos")) < ARRIVE_M {
                w.set("trailT", p.get("t").clone());
                pick = newest(w.get("trailT").num());
            }
        }
        if let Some(p) = pick {
            let pos = p.get("pos");
            go_to(&mut o, &mut says, pos, Some(yaw_to(me, pos)), if p.get("kind").is("blood") { "follows your blood" } else { "follows your tracks" });
            goal_set = true;
            doing = "trail".into();
            o.set("run", false.into());
            inc(w, "follows");
        }
    }

    // chilled: a fire, or keep moving
    if !goal_set && !busy && !engaged && ctx.get("shiver").num() > 0.0 {
        if let Some(f) = nearest(me, ctx.get("fires"), k.get("warmM").num()) {
            let at = toward(f.get("p"), me, WARM_M);
            if flat(me, &at) > ARRIVE_M {
                go_to(&mut o, &mut says, &at, None, "goes to the fire to warm");
            } else {
                o.set("goal", here());
                o.set("face", Val::Num(yaw_to(me, f.get("p"))));
                o.set("attack", Val::Null);
                says.push("warms at the fire".into());
            }
            goal_set = true;
            doing = "warm".into();
            inc(w, "warms");
        } else if goal_near(o.get("goal"), me) {
            let mut circle = w.get("circle").spread();
            if !w.get("circle").truthy() {
                circle = Val::obj();
                circle.set("a", Val::Num(me.n(2).jatan2(me.n(0))));
                circle.set("at", Val::Num(now));
            }
            let a = circle.get("a").num() + (CIRCLE_RATE * js::min(250.0, now - circle.get("at").num())) / 1000.0;
            circle.set("a", Val::Num(a));
            circle.set("at", Val::Num(now));
            w.set("circle", circle);
            o.set("goal", Val::pair(me.n(0) + CIRCLE_M * js::cos(a), me.n(2) + CIRCLE_M * js::sin(a)));
            o.set("pace", Val::Null);
            says.push("keeps moving in the cold".into());
            goal_set = true;
            doing = "move".into();
        }
    } else {
        w.set("circle", Val::Null);
    }

    // thick air: closing unseen
    let air = ctx.get("air");
    let thick = air.finite() && air.num() < k.get("closeAir").num();
    let kind = b.get("kind");
    if !goal_set && !busy && b.truthy() && you.truthy() && thick && !ctx.get("lit").truthy() && (kind.is("memory") || kind.is("heard") || (kind.is("sees") && b.get("look").num() < DIM)) {
        o.set("run", false.into());
        o.set("dash", false.into());
        let mode = d.get("mode");
        if kind.is("sees") && (!mode.truthy() || mode.str().is_some_and(|m| m.starts_with("fight"))) {
            let reach = js::max(0.9, me_self.get("reach").or(0.0) * 0.8 + me_self.get("radius").or(0.0) + you.get("radius").or(0.0));
            if dist > reach {
                let yp = you.get("pos");
                o.set("goal", Val::pair(yp.n(0) + ((me.n(0) - yp.n(0)) / dist) * reach, yp.n(2) + ((me.n(2) - yp.n(2)) / dist) * reach));
            }
        }
        says.push(if ctx.get("snow").num() > ctx.get("fog").num() { "closes in the snow unseen" } else { "closes in the fog unseen" }.into());
        inc(w, "closes");
        if !doing.truthy() {
            doing = "close".into();
        }
    } else if ctx.get("lit").truthy() && b.truthy() && !kind.is("sees") && thick {
        says.push("its torch shows it".into());
    }

    if careful {
        o.set("dash", false.into());
        o.set("dashIn", false.into());
        o.set("run", false.into());
        let walk = k.get("careWalk").num();
        let pace = o.get("pace");
        let p = if pace.finite() { js::min(pace.num(), walk) } else { walk };
        o.set("pace", Val::Num(p));
    }
    let mut out = Val::obj();
    out.set("decision", o);
    out.set("say", if says.is_empty() { Val::Null } else { says.join(" · ").into() });
    out.set("light", light);
    out.set("doing", doing);
    Some(out)
}
