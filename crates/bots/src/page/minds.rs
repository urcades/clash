//! The minds' thin page wrappers (feet.js, mind.js, senses.js, ward.js,
//! pace.js, gear.js, mend.js, archer.js, gunner.js, thrower.js,
//! weather-mind.js, brink.js, hazard.js): what each hands the core of the
//! view and its context (their viewOf/ctxOf/args), and what each keeps of
//! the answer (took). The decisions themselves are the core's
//! (clash_core::ffi::think_vals).

use clash_core::val::Val;

/// `{ k: v, ... }`.
#[macro_export]
macro_rules! rec {
    ($($k:expr => $v:expr),* $(,)?) => {{
        #[allow(unused_mut)]
        let mut o = clash_core::val::Val::obj();
        $(o.set($k, clash_core::val::Val::from($v));)*
        o
    }};
}
pub use rec;

/// `v && f(v)`.
pub fn and(v: &Val, f: impl FnOnce(&Val) -> Val) -> Val {
    if v.truthy() { f(v) } else { v.clone() }
}
/// `{ a: v.a, b: v.b, ... }`.
pub fn pick(v: &Val, keys: &[&str]) -> Val {
    let mut o = Val::obj();
    for k in keys {
        o.set(k, v.get(k).clone());
    }
    o
}
/// `v && { a: v.a, ... }`.
pub fn pick_of(v: &Val, keys: &[&str]) -> Val {
    and(v, |v| pick(v, keys))
}
pub fn list(items: Vec<Val>) -> Val {
    Val::Arr(items)
}
/// `Object.assign(st, from)`.
pub fn assign(st: &mut Val, from: &Val) {
    if !matches!(st, Val::Obj(_)) {
        *st = st.spread();
    }
    if let Val::Obj(kv) = from.inner() {
        for (k, v) in kv {
            st.set(k.as_str(), v.clone());
        }
    }
}
fn num_ok(v: &Val) -> bool {
    v.num().is_finite()
}
/// `!!k && Number(k[key]) > 0 && Number(k.mind) > 0 && finite skill, bold`.
pub fn mind_on(k: &Val, key: &str) -> bool {
    k.truthy() && k.get(key).num() > 0.0 && k.get("mind").num() > 0.0 && num_ok(k.get("skill")) && num_ok(k.get("bold"))
}
/// Feet.told.
pub fn feet_told(k: &Val) -> bool {
    k.truthy() && k.get("mind").num() > 0.0 && num_ok(k.get("skill")) && num_ok(k.get("bold"))
}
/// Blade.on.
pub fn blade_on(k: &Val) -> bool {
    mind_on(k, "blade")
}

// ---- Feet and Mind ----

const FEET_SELF: &[&str] = &["alive", "awake", "posture", "grasp", "armed", "empty", "body", "reach", "radius", "pos", "yaw", "swinging", "strikeEnd", "wind", "kind", "hand", "style", "capacity"];
const FEET_OTHER: &[&str] = &["alive", "awake", "down", "pos", "reach", "radius", "yaw", "swinging", "centre", "head", "chest", "top"];

/// The mind's memory: Mind.create's { nextAt, order, tookAt, resting }.
#[derive(Debug, Clone)]
pub struct Mind {
    pub next_at: f64,
    pub took_at: Val,
    pub resting: bool,
}
impl Mind {
    pub fn mm(&self) -> Val {
        rec! { "nextAt" => self.next_at, "tookAt" => self.took_at.clone(), "resting" => self.resting }
    }
}

/// Feet's args, with the parts the page works out handed in: Blade.viewOf
/// (`bv`, null when off), Blade.env, roomOf, the rack stands, Rack's
/// reaches and Mortal.HEAD_MARGIN.
pub struct FeetExtra {
    pub blade_view: Val,
    pub env: Val,
    pub room: Val,
    pub stands: Val,
}
pub fn feet_args(f: &Val, m: &Mind, view: &Val, knobs: &Val, now: f64, rng: bool, x: FeetExtra) -> Val {
    let v = and(view, |view| {
        let mut self_ = pick_of(view.get("self"), FEET_SELF);
        if self_.truthy() {
            let k = view.get("self").get("kind");
            self_.set("kind", and(k, |k| rec! { "fears" => k.get("fears").clone() }));
        }
        rec! { "fighting" => view.get("fighting").clone(), "self" => self_, "other" => pick_of(view.get("other"), FEET_OTHER), "items" => view.get("items").clone(), "rack" => view.get("rack").clone() }
    });
    let on = blade_on(knobs);
    list(vec![
        f.clone(),
        m.mm(),
        v,
        knobs.clone(),
        now.into(),
        rng.into(),
        x.blade_view,
        if on { x.env } else { Val::Null },
        x.room,
        if view.truthy() { x.stands } else { list(vec![]) },
        super::rack::ITEM_REACH.into(),
        super::rack::REACH.into(),
        HEAD_MARGIN.into(),
        on.into(),
    ])
}
pub const HEAD_MARGIN: f64 = 0.15;

/// Feet.took: the feet's memory and the mind's kept; the decision.
pub fn feet_took(f: &mut Val, m: &mut Mind, r: &Val) -> Val {
    assign(f, r.at(0));
    m.resting = r.at(2).truthy();
    m.took_at = r.at(3).clone();
    r.at(1).clone()
}

const MIND_SELF: &[&str] = &["alive", "awake", "pos", "style", "hand", "yaw", "reach", "radius", "wind", "capacity", "swinging", "grasp", "armed", "empty"];
const MIND_OTHER: &[&str] = &["down", "alive", "awake", "centre", "pos", "head", "radius", "chest", "top"];
const MIND_KNOBS: &[&str] = &["light", "heavy", "charged", "chargeMs", "cloneReady", "cloneRest"];

pub fn mind_args(m: &Mind, view: &Val, knobs: &Val, now: f64) -> Val {
    let v = and(view, |view| rec! { "fighting" => view.get("fighting").clone(), "self" => pick_of(view.get("self"), MIND_SELF), "other" => pick_of(view.get("other"), MIND_OTHER), "items" => view.get("items").clone() });
    list(vec![m.mm(), v, pick_of(knobs, MIND_KNOBS), now.into(), HEAD_MARGIN.into(), super::rack::ITEM_REACH.into()])
}
pub fn mind_took(m: &mut Mind, r: &Val) -> Val {
    m.resting = r.at(1).truthy();
    m.took_at = r.at(2).clone();
    r.at(0).clone()
}

// ---- Senses ----

const SENSES_SELF: &[&str] = &["pos", "yaw", "alive", "awake", "radius", "reach", "swinging", "hand"];
const SENSES_K: &[&str] = &["senses", "mind", "skill", "bold", "react", "lead", "hear", "eyeOut", "eyeIn", "seenAt", "memoryMs"];

pub fn senses_knobs(k: &Val) -> Val {
    pick_of(k, SENSES_K)
}
/// Senses.perceive: the view as it perceives it (its `other` its senses').
pub fn perceive(s: &mut clash_core::senses::Senses, view: &Val, eyes: &Val, knobs: &Val, now: f64, rng: &mut dyn FnMut() -> f64, look: f64, lim: f64, lim_z: f64) -> Val {
    let v = if view.truthy() { rec! { "self" => pick_of(view.get("self"), SENSES_SELF), "other" => view.get("other").clone() } } else { Val::Null };
    let out = clash_core::senses::perceive(s, &v, eyes, &senses_knobs(knobs), now, rng, look, lim, lim_z);
    match out {
        Some(other) if !other.is_undef() => {
            let mut w = view.spread();
            w.set("other", other);
            w
        }
        _ => view.clone(),
    }
}
/// Senses.steerArgs.
pub fn steer_args(view: &Val, m: &Val, now: f64) -> Val {
    list(vec![and(view, |v| rec! { "fighting" => v.get("fighting").clone(), "self" => pick_of(v.get("self"), SENSES_SELF) }), m.clone(), now.into()])
}

// ---- Ward ----

const WARD_SELF: &[&str] = &["alive", "awake", "pos", "yaw", "hand", "reach", "radius", "wind", "capacity", "swinging"];
const WARD_K: &[&str] = &["guard", "mind", "skill", "bold", "read", "parry", "walk", "react"];

/// Ward.args; `hurt` Ward.hurtOf's [level, side, hurt, blindSide] (the
/// page's Feet.hurt over the body).
pub fn ward_args(w: &Val, view: &Val, d: &Val, belief: &Val, gear: &Val, knobs: &Val, now: f64, hurt: Val) -> Val {
    let other_of = |you: &Val| {
        and(you, |you| {
            let mut o = pick(you, &["alive", "awake", "down", "pos", "reach", "radius", "chest", "swing"]);
            o.set("look", pick_of(you.get("look"), &["recovering", "opened"]));
            o.set("hands", pick_of(you.get("hands"), &["hand"]));
            o
        })
    };
    let v = and(view, |v| rec! { "fighting" => v.get("fighting").clone(), "self" => pick_of(v.get("self"), WARD_SELF), "other" => other_of(v.get("other")) });
    let gear_of = and(gear, |g| {
        rec! {
            "guards" => g.get("guards").clone(), "shield" => g.get("shield").truthy(), "lowers" => g.get("lowers").clone(), "riseMs" => g.get("riseMs").clone(),
            "windowMs" => g.get("windowMs").clone(), "restMs" => g.get("restMs").clone(), "up" => g.get("up").clone(), "downAt" => g.get("downAt").clone(),
            "own" => pick_of(g.get("own"), &["windup", "active"]),
        }
    });
    list(vec![w.clone(), v, d.clone(), pick_of(belief, &["kind", "oneEye", "blind", "heard", "struck"]), gear_of, pick_of(knobs, WARD_K), now.into(), hurt, true.into(), true.into()])
}
/// Ward.took: { decision, guard, aim, say }.
pub fn ward_took(w: &mut Val, d: &Val, r: &Val) -> Val {
    assign(w, r.at(0));
    let out = r.at(1);
    rec! { "decision" => if out.is_undef() { d.clone() } else { out.clone() }, "guard" => r.at(2).clone(), "aim" => r.at(3).clone(), "say" => r.at(4).clone() }
}

// ---- Pace ----

/// Pace.args: its `pre` worked out by the page (Pace.preOf, null when off).
pub fn pace_args(p: &Val, view: &Val, belief: &Val, ctx: &Val, k: &Val, now: f64, pre: Val) -> Val {
    let other_of = |you: &Val| {
        and(you, |you| {
            let mut o = pick(you, &["alive", "down", "pos", "radius", "reach", "swing", "vel"]);
            o.set("look", pick_of(you.get("look"), &["breath", "opened"]));
            o
        })
    };
    let v = and(view, |v| rec! { "fighting" => v.get("fighting").clone(), "self" => pick_of(v.get("self"), &["alive", "awake", "posture", "wind", "pos", "radius", "reach", "swinging"]), "other" => other_of(v.get("other")) });
    let c = pick_of(ctx, &["gasping", "ready", "crouchMs"]);
    list(vec![p.clone(), v, Val::Null, pick_of(belief, &["kind"]), c, pick_of(k, &["pace", "mind", "skill", "bold", "walk"]), now.into(), pre])
}
pub fn pace_took(p: &mut Val, d: &Val, r: &Val) -> Val {
    assign(p, r.at(0));
    let out = r.at(1);
    rec! { "decision" => if out.is_undef() { d.clone() } else { out.clone() }, "guard" => r.at(2).clone(), "say" => r.at(3).clone() }
}

// ---- Mend, Archer, Gunner, Thrower, WeatherMind, Brink ----

pub fn mend_args(m: &Val, view: &Val, ctx: &Val, knobs: &Val, now: f64, limit: f64, z_more: f64) -> Val {
    let v = and(view, |v| rec! { "self" => and(v.get("self"), |s| rec! { "pos" => s.get("pos").clone() }), "other" => and(v.get("other"), |s| rec! { "pos" => s.get("pos").clone() }) });
    let c = pick_of(ctx, &["down", "bandages", "rolls", "hands", "wounds", "force", "woozy", "struck", "wrapMs"]);
    list(vec![m.clone(), v, Val::Undef, c, pick_of(knobs, &["wrapUl", "range", "retryMs"]), now.into(), limit.into(), z_more.into()])
}
/// Mend/Archer/Gunner/Thrower/Brink took: memory kept, the answer.
pub fn took2(st: &mut Val, r: &Val) -> Val {
    assign(st, r.at(0));
    r.at(1).clone()
}

fn other_shooting(you: &Val, look: &[&str]) -> Val {
    and(you, |you| {
        let mut o = pick(you, &["pos", "radius", "alive", "down", "centre", "chest", "vel"]);
        o.set("look", pick_of(you.get("look"), look));
        o.set("hands", pick_of(you.get("hands"), &["shield"]));
        o
    })
}

/// Archer.args: `a` with its fetched set as a list already; `lying` only
/// passed when it would fetch.
pub fn archer_args(a: &Val, view: &Val, ctx: &Val, knobs: &Val, now: f64, limit: f64, z_more: f64) -> Val {
    let v = and(view, |v| rec! { "self" => pick_of(v.get("self"), &["pos", "radius", "reach"]), "other" => other_shooting(v.get("other"), &["guard", "drawing"]) });
    let c = and(ctx, |c| {
        let bow = and(c.get("bow"), |b| rec! { "row" => pick_of(b.get("row"), &["draw_pm", "speed_mm_s", "span_ms"]) });
        let fetch = c.get("bow").truthy() && c.get("quiver").items().is_empty() && !a.get("draw").truthy();
        let mut o = pick(c, &["guard", "locked", "wrapping", "youReach", "youSpeed", "pullMs", "pullable", "struck", "swinging"]);
        o.set("bow", bow);
        o.set("bowK", pick_of(c.get("bowK"), &["drawMs", "drawMinMs", "reachPm", "nockMs"]));
        for k in ["quiver", "changeOver", "stowed", "throwBow"] {
            o.set(k, c.get(k).clone());
        }
        o.set("lying", if fetch { c.get("lying").clone() } else { Val::Undef });
        for k in ["muscle", "hindered", "wind", "sees", "dragC", "gale", "vel", "onBack", "youBow", "shield"] {
            o.set(k, c.get(k).clone());
        }
        o
    });
    list(vec![a.clone(), v, Val::Undef, c, knobs.clone(), now.into(), limit.into(), z_more.into()])
}

pub fn gunner_args(s: &Val, view: &Val, ctx: &Val, knobs: &Val, now: f64, limit: f64, z_more: f64) -> Val {
    let v = and(view, |v| rec! { "self" => pick_of(v.get("self"), &["pos", "radius"]), "other" => other_shooting(v.get("other"), &["guard"]) });
    let c = and(ctx, |c| {
        rec! {
            "guard" => c.get("guard").clone(),
            "gun" => and(c.get("gun"), |g| rec! { "row" => pick_of(g.get("row"), &["auto", "round_ms", "pellets", "mag", "speed_mm_s", "cycle_ms"]) }),
            "loaded" => c.get("loaded").clone(), "spare" => c.get("spare").clone(), "reloadMs" => c.get("reloadMs").clone(),
            "recoil" => pick_of(c.get("recoil"), &["up", "aside"]),
            "dragC" => c.get("dragC").clone(), "sees" => c.get("sees").clone(), "swinging" => c.get("swinging").clone(), "locked" => c.get("locked").clone(), "youReach" => c.get("youReach").clone(), "putLine" => c.get("putLine").clone(),
        }
    });
    list(vec![s.clone(), v, Val::Undef, c, knobs.clone(), now.into(), limit.into(), z_more.into()])
}

pub fn thrower_args(t: &Val, view: &Val, ctx: &Val, knobs: &Val, aim_k: &Val, now: f64, limit: f64, z_more: f64) -> Val {
    let v = and(view, |v| rec! { "self" => pick_of(v.get("self"), &["pos", "radius", "reach"]), "other" => other_shooting(v.get("other"), &["guard", "winding"]) });
    let held_of = |h: &Val| pick_of(h, &["item", "weapon", "shape", "hands", "bow"]);
    let c = and(ctx, |c| {
        rec! {
            "guard" => c.get("guard").clone(), "bow" => c.get("bow").clone(), "bowThrow" => c.get("bowThrow").clone(),
            "winding" => pick_of(c.get("winding"), &["hand", "item", "since"]),
            "mine" => and(c.get("mine"), |m| rec! { "right" => held_of(m.get("right")), "left" => held_of(m.get("left")) }),
            "stowed" => pick_of(c.get("stowed"), &["weapon", "shape"]),
            "throwK" => pick_of(c.get("throwK"), &["windupMs", "leastPm"]),
            "wind" => c.get("wind").clone(), "sees" => c.get("sees").clone(), "swinging" => c.get("swinging").clone(), "wrapping" => c.get("wrapping").clone(), "locked" => c.get("locked").clone(),
            "struck" => c.get("struck").clone(), "pulling" => c.get("pulling").clone(), "shield" => c.get("shield").clone(), "incoming" => c.get("incoming").clone(), "gale" => c.get("gale").clone(),
        }
    });
    list(vec![t.clone(), v, Val::Undef, c, knobs.clone(), aim_k.clone(), now.into(), limit.into(), z_more.into()])
}

pub fn weather_args(w: &Val, view: &Val, belief: &Val, ctx: &Val, k: &Val, now: f64) -> Val {
    let v = and(view, |v| rec! { "fighting" => v.get("fighting").clone(), "self" => pick_of(v.get("self"), &["pos", "reach", "radius"]), "other" => pick_of(v.get("other"), &["pos", "radius"]) });
    list(vec![w.clone(), v, Val::Undef, pick_of(belief, &["kind", "look"]), ctx.clone(), k.clone(), now.into()])
}
pub fn weather_took(w: &mut Val, d: &Val, r: &Val) -> Val {
    assign(w, r.at(0));
    let out = r.at(1);
    if out.is_undef() { rec! { "decision" => d.clone(), "say" => Val::Null, "light" => Val::Null, "doing" => Val::Null } } else { out.clone() }
}

/// Brink.args: `place` the core place's handle (null: none), `zones` the
/// hazard's ({ zones }; null: none).
pub fn brink_args(st: &Val, ctx: &Val, place: Val, zones: Val, k: &Val, now: f64) -> Val {
    let c = pick_of(ctx, &["me", "you", "youDown", "youAlive", "radii", "stand", "shovedMe", "shovedYou", "take"]);
    list(vec![st.clone(), Val::Undef, c, place, zones, k.clone(), now.into()])
}
