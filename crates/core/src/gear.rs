//! The clever clone's gear (`game/client/gear.js`): changing weapons at a
//! rack, the shield (in behind it, the shove, on its back for two hands),
//! and which hand strikes with two weapons. Line for line over the page's
//! records; its memory `g` goes in and comes back.
//!
//! What the page's ctx answered with closures it answers here through
//! [`Kit`]: a weapon's blade as Bout.trial takes it, its reach and grips;
//! and the trial itself (Bout.trial), which the core runs. A weapon goes
//! by its index in the ctx's `weapons` list.

#![allow(clippy::unnecessary_unwrap)]

use crate::attack::{self, Style};
use crate::blade::{self, Head};
use crate::js;
use crate::val::{same, Val};
use std::collections::HashMap;

const STOPPED_N: f64 = 3.0;
const SHOVE_AFTER: f64 = 2.0;
const TAKE_S: f64 = 0.5;
const MARGIN: f64 = 0.15;
const REACH_W: f64 = 0.5;
const REACH_CAP: f64 = 0.6;
const TRIP_MS: f64 = 9000.0;
const SEEN_MS: f64 = 10000.0;
const SHOVE_IN: f64 = 0.8;
const SHOVE_SLACK: f64 = 0.08;
const SHOVE_AIM: f64 = 1.3;
const SHOVE_STEP: f64 = 0.01;
const SHOVE_GRACE_MS: f64 = 150.0;
const MEASURE: f64 = 1.2;
const OUTREACH: f64 = 0.2;
const UP_MS: f64 = 700.0;
const STEP_MS: f64 = 1500.0;
const PUSH_SHOVE_MS: f64 = 2500.0;
const HEIGHTS: [f64; 4] = [0.92, 0.72, 0.55, 0.3];
const HEIGHT_PARTS: [&str; 4] = ["head", "chest", "chest", "right-leg"];
const NECK: f64 = 0.83;
const MOVES: [(f64, f64); 5] = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (-1.0, 0.0)];
const TALL: f64 = 1.8;
const BODY_PAD: f64 = 0.1;
const BOW_W: f64 = 1.5;
const GUN_W: f64 = 1.8;
const FAR_M: f64 = 8.0;
const FAR_MS: f64 = 2500.0;
const PICK_MARGIN: f64 = 0.2;
const FOLLOW_MS: f64 = 400.0;
/// Feet's STRIKE (`Feet.strike`: its striking distance, of its reach).
const STRIKE: f64 = 0.7;

/// A weapon's blade as Bout.trial takes it (ctx.blade's).
#[derive(Clone, Debug)]
pub struct Blade {
    /// Attack.style's name for it (the page's string)
    pub style: &'static str,
    /// its row (the core's key), None for none
    pub key: Option<u32>,
    /// the rig it is swung on (a posing handle), None for none
    pub rig: Option<u32>,
    pub head: Head,
    pub grip: f64,
    pub left: bool,
}

/// What the page answers.
pub trait Kit {
    /// ctx.blade(weapon, hand, grip)
    fn blade(&mut self, weapon: f64, left: bool, grip: f64) -> Option<Blade>;
    /// ctx.reach(weapon, hand, grip)
    fn reach(&mut self, weapon: f64, left: bool, grip: f64) -> f64;
    /// ctx.grips(weapon): (has 1, has 2)
    fn grips(&mut self, weapon: f64) -> (bool, bool);
    /// Bout.trial(w, kind, variant, height, fwd, 0, at)
    fn trial(&mut self, w: &Blade, heavy: bool, variant: &str, height: f64, fwd: f64, at: f64) -> f64;
}

fn style_of(name: &str) -> Style {
    Style::of(name).unwrap_or(Style::Blade)
}
fn variant(fwd: f64, side: f64, style: &str, heavy: bool) -> &'static str {
    let m = attack::Move { fwd, side, ground: Some(true), crouch: false, down: false, boost: None };
    attack::variant(&m, style_of(style), heavy)
}

fn obj(kv: Vec<(&str, Val)>) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn show(v: &Val) -> String {
    match v {
        Val::Num(x) => js::show(*x),
        Val::Undef => "undefined".into(),
        Val::Null => "null".into(),
        Val::Bool(b) => b.to_string(),
        _ => v.str().unwrap_or("").to_string(),
    }
}
/// `list.join(",")`.
fn join(v: &Val) -> String {
    v.items().iter().map(|x| if x.nullish() { String::new() } else { show(x) }).collect::<Vec<_>>().join(",")
}
fn s(x: &str) -> Val {
    Val::from(x)
}
fn opt_s(x: &Option<String>) -> Val {
    x.as_ref().map_or(Val::Null, |t| Val::from(t.as_str()))
}
fn inc(g: &mut Val, key: &str) -> f64 {
    let x = g.get(key).num();
    g.set(key, Val::Num(x + 1.0));
    x
}
fn yaw_to(from: [f64; 2], to: [f64; 2]) -> f64 {
    (from[0] - to[0]).atan2(from[1] - to[1])
}
fn hand_n(h: &Val) -> String {
    match h.str() {
        Some("left") => "0".into(),
        Some("right") => "1".into(),
        _ => "undefined".into(),
    }
}
/// `ctx.mine[key]` (any key as the page's property name).
fn mine<'a>(ctx: &'a Val, hand: &Val) -> &'a Val {
    ctx.get("mine").get(&match hand.str() {
        Some(t) => t.to_string(),
        None => show(hand),
    })
}
/// A weapon's index in ctx.weapons (−1: none).
fn wi(ctx: &Val, weapon: &Val) -> f64 {
    ctx.get("weapons").items().iter().position(|w| same(w, weapon)).map_or(-1.0, |i| i as f64)
}
fn is_left(hand: &str) -> bool {
    hand == "left"
}

fn level(g: &Val) -> Val {
    match g {
        Val::Undef | Val::Null => Val::Null,
        Val::Str(_) => g.clone(),
        _ => {
            let x = g.num();
            s(if x < -0.33 { "low" } else if x > 0.33 { "high" } else { "mid" })
        }
    }
}
fn or_null(v: &Val) -> Val {
    if v.truthy() { v.clone() } else { Val::Null }
}

fn suit_of(view: &Val) -> Option<Val> {
    let look = view.get("other").get("look");
    let suit = look.get("suit");
    (matches!(suit.inner(), Val::Arr(_)) && suit.items().iter().any(|x| x.num() > 0.0)).then(|| suit.clone())
}
/// `guardSeen(view, knobs)`.
fn guard_seen(view: &Val, knobs: &Val, ctx: &Val) -> Val {
    let o = view.get("other");
    let look = o.get("look");
    let h = o.get("hands");
    let lg = look.get("guard");
    let mut out = obj(vec![
        ("guard", level(lg)),
        ("shield", or_null(h.get("shield"))),
        ("aim", if matches!(lg, Val::Num(_)) { lg.clone() } else { Val::Null }),
        ("family", or_null(h.get("family"))),
        ("plate", or_null(h.get("plate"))),
        ("hand", or_null(h.get("hand"))),
    ]);
    let suit = if blade::armour_on(knobs) { suit_of(view) } else { None };
    if let Some(suit) = suit {
        out.set("suit", suit);
        out.set("unfit", Val::Num(js::max(0.0, js::min(1000.0, js::or0(knobs.get("unfitPm").num()))) / 1000.0));
        out.set("muscle", Val::Num(ctx.get("muscle").num()));
    }
    out
}

/// `score(ctx, weapon, hand, grip, s, youReach)`.
fn score(kit: &mut dyn Kit, ctx: &Val, weapon: &Val, hand: &str, grip: f64, s: &Val, you_reach: f64) -> f64 {
    let i = wi(ctx, weapon);
    let w = kit.blade(i, is_left(hand), grip);
    let reach = kit.reach(i, is_left(hand), grip);
    let (mut open, mut tried) = (0.0, 0.0);
    if let Some(w) = w {
        let at = js::max(0.5, 0.9 * reach);
        let suit = s.get("suit");
        let plate = suit.truthy() && blade::stuff_of(blade::int32(suit.n(2)), 2) == blade::Stuff::Plate;
        let mut hs: Vec<f64> = HEIGHTS.to_vec();
        let mut parts: Vec<&str> = HEIGHT_PARTS.to_vec();
        if plate {
            hs.push(NECK);
            parts.push("neck");
        }
        for heavy in [false, true] {
            let mut vs: Vec<&str> = Vec::new();
            for (fwd, side) in MOVES {
                let v = variant(fwd, side, w.style, heavy);
                if !vs.contains(&v) {
                    vs.push(v);
                }
            }
            for v in vs {
                for (i, f) in hs.iter().enumerate() {
                    tried += 1.0;
                    let d = kit.trial(&w, heavy, v, f * TALL, at, f * TALL);
                    if d <= blade::HIT + BODY_PAD && !blade::guarded(s, *f, 0.0, None) {
                        open += if !suit.truthy() || blade::through(w.head, v, suit, parts[i], s.get("muscle").num()) { 1.0 } else { s.get("unfit").num() };
                    }
                }
            }
        }
    }
    let share = if tried != 0.0 { open / tried } else { 0.0 };
    let r = if you_reach.is_finite() { js::max(-REACH_CAP, js::min(REACH_CAP, reach - you_reach)) } else { 0.0 };
    REACH_W * r + share
}

thread_local! {
    static SHOVE_FAR: std::cell::RefCell<HashMap<(u32, String), f64>> = std::cell::RefCell::new(HashMap::new());
}
/// `shoveReach(w, aim, least)`: the farthest the player's middle may be for
/// the shield's light to meet the body there; cached per row (as the
/// page's, whatever the rig).
fn shove_reach(kit: &mut dyn Kit, w: &Blade, aim: f64, least: f64) -> f64 {
    let Some(row) = w.key else { return 0.0 };
    let key = (row, format!("{}|{}|{}|{}", if w.left { "left" } else { "right" }, w.style, js::show(aim), js::fixed(least, 3)));
    if let Some(f) = SHOVE_FAR.with(|c| c.borrow().get(&key).copied()) {
        return f;
    }
    let v = variant(0.0, 0.0, w.style, false);
    let mut far = 0.0;
    let mut d = least;
    while d <= least + 1.5 {
        if kit.trial(w, false, v, aim, js::max(0.05, d - blade::DEPTH), aim) <= blade::HIT {
            far = d;
        }
        d += SHOVE_STEP;
    }
    SHOVE_FAR.with(|c| c.borrow_mut().insert(key, far));
    far
}

fn spear_in_one(kit: &mut dyn Kit, ctx: &Val, hand: &str) -> bool {
    let m = ctx.get("mine").get(hand);
    if !m.truthy() {
        return false;
    }
    kit.blade(wi(ctx, m.get("weapon")), is_left(hand), 1.0).is_some_and(|b| b.style == "spear1")
}

fn is_shield(e: &Val) -> bool {
    e.truthy() && !e.get("style").nullish() && e.get("style").is("shield")
}
fn is_weapon(e: &Val) -> bool {
    e.truthy() && !e.get("style").nullish() && !(e.get("style").is("shield") || e.get("style").is("fists"))
}
struct Hands {
    weapon: Option<&'static str>,
    shield: Option<&'static str>,
    both: bool,
}
fn hands(m: &Val) -> Hands {
    let (r, l) = (m.get("right"), m.get("left"));
    Hands {
        weapon: if is_weapon(r) { Some("right") } else if is_weapon(l) { Some("left") } else { None },
        shield: if is_shield(r) { Some("right") } else if is_shield(l) { Some("left") } else { None },
        both: is_weapon(r) && is_weapon(l) && !same(r.get("item"), l.get("item")),
    }
}

/// `Gear.blow(g, result)`.
pub fn blow(g: &mut Val, result: &str) {
    let st = if result == "guarded" || result == "missed" { g.get("stopped").num() + 1.0 } else { 0.0 };
    g.set("stopped", Val::Num(st));
    let gs = if result == "guarded" { g.get("guardStops").num() + 1.0 } else { 0.0 };
    g.set("guardStops", Val::Num(gs));
}

fn there(m: [f64; 2], stand: [f64; 2], speed: f64) -> f64 {
    js::hypot(stand[0] - m[0], stand[1] - m[1]) / js::max(0.1, speed)
}
fn yours_at(p: [f64; 2], stand: [f64; 2], you_speed: f64, within: &[f64]) -> f64 {
    js::max(0.0, within.iter().fold(js::hypot(stand[0] - p[0], stand[1] - p[1]), |d, w| d - w)) / js::max(0.1, you_speed)
}

fn clamp01(x: f64) -> f64 {
    js::max(0.0, js::min(1.0, x))
}
/// `bowScore(view, ctx)` (`near` ctx.bowNear, or the gun's).
fn bow_score(view: &Val, ctx: &Val, near_v: &Val) -> f64 {
    let (me, you) = (view.get("self"), view.get("other"));
    let dist = js::hypot(you.get("pos").n(0) - me.get("pos").n(0), you.get("pos").n(2) - me.get("pos").n(2));
    let near = if near_v.finite() { near_v.num() } else { 5.0 };
    let far_m = if ctx.get("bowFar").finite() { ctx.get("bowFar").num() } else { 12.0 };
    let (run, walk) = (ctx.get("run").num(), ctx.get("walk").num());
    let far = clamp01((dist - near) / js::max(0.1, (far_m - near) / 2.0));
    let slow = clamp01((run - ctx.get("youSpeed").or(walk)) / js::max(0.1, run - walk));
    let open = if you.get("hands").truthy() && you.get("hands").get("shield").truthy() { 0.0 } else { 1.0 };
    (BOW_W * far * (1.0 + slow + open)) / 3.0
}
fn gun_score(view: &Val, ctx: &Val) -> f64 {
    (bow_score(view, ctx, ctx.get("gunNear")) * GUN_W) / BOW_W
}

fn pos2(v: &Val) -> [f64; 2] {
    [v.n(0), v.n(2)]
}
fn arr2(v: &Val) -> [f64; 2] {
    [v.n(0), v.n(1)]
}

struct Item {
    r: Val,
    score: f64,
    was: f64,
    stand: Val,
    reach_r: f64,
    hand: &'static str,
    trip: f64,
}

fn pick_margin(k: &Val) -> f64 {
    if k.truthy() && k.get("pickMargin").finite() { js::max(0.0, k.get("pickMargin").num()) } else { PICK_MARGIN }
}
fn follow_ms(k: &Val) -> f64 {
    if k.truthy() && k.get("followMs").finite() { js::max(0.0, k.get("followMs").num()) } else { FOLLOW_MS }
}

/// `choose(...)`: the best rack item for its weapon hand, or None.
#[allow(clippy::too_many_arguments)]
fn choose(kit: &mut dyn Kit, g: &mut Val, view: &Val, ctx: &Val, h: &Hands, only_bow: bool, margin: f64, rng: Option<&mut dyn FnMut() -> f64>) -> Option<Item> {
    let (me, you) = (view.get("self"), view.get("other"));
    let (m, p) = (pos2(me.get("pos")), pos2(you.get("pos")));
    let knobs = g.get("knobs").clone();
    let s = guard_seen(view, &knobs, ctx);
    let you_reach = if you.get("reach").finite() { you.get("reach").num() } else { 0.0 };
    g.set("judged", Val::Null);
    let wh = h.weapon.unwrap_or("undefined");
    let cur = ctx.get("mine").get(wh).clone();
    let cs = if cur.truthy() { score(kit, ctx, cur.get("weapon"), wh, ctx.get("grip").or(1.0), &s, you_reach) } else { 0.0 };
    let other = ctx.get("mine").get(if wh == "right" { "left" } else { "right" }).clone();
    let mut best: Option<Item> = None;
    let mut pool: Vec<Item> = Vec::new();
    for r in ctx.get("rack").items() {
        let (bow, gun) = (r.get("bow").truthy(), r.get("gun").truthy());
        if !bow && !gun && (only_bow || !is_weapon(r) || (cur.truthy() && same(r.get("weapon"), cur.get("weapon")))) {
            continue;
        }
        if bow && (other.truthy() || ctx.get("youBow").truthy()) {
            continue;
        }
        if gun && cur.truthy() && same(r.get("weapon"), cur.get("weapon")) {
            continue;
        }
        let grips = if bow { (false, true) } else { kit.grips(wi(ctx, r.get("weapon"))) };
        let grip = if grips.0 { 1.0 } else { 2.0 };
        if grip == 2.0 && other.truthy() {
            continue;
        }
        let sc = if bow {
            bow_score(view, ctx, ctx.get("bowNear"))
        } else if gun {
            gun_score(view, ctx)
        } else {
            score(kit, ctx, r.get("weapon"), wh, grip, &s, you_reach)
        };
        if sc < cs + margin {
            continue;
        }
        let stand_v = r.get("stand").clone();
        let stand = arr2(&stand_v);
        let trip = there(m, stand, ctx.get("speed").num()) + TAKE_S;
        let yours = yours_at(p, stand, ctx.get("youSpeed").num(), &[you_reach, me.get("radius").num(), you.get("radius").num()]);
        let back = js::max(0.0, js::hypot(stand[0] - p[0], stand[1] - p[1]) - MEASURE) / js::max(0.1, ctx.get("speed").num());
        let j = g.get("judged");
        if !j.truthy() || sc > j.get("score").num() || (sc == j.get("score").num() && trip < j.get("trip").num()) {
            g.set("judged", obj(vec![("place", r.get("place").clone()), ("weapon", r.get("weapon").clone()), ("score", sc.into()), ("trip", trip.into()), ("round", (trip + back).into()), ("yours", yours.into())]));
        }
        if trip > yours && margin == MARGIN {
            continue;
        }
        let it = Item { r: r.clone(), score: sc, was: cs, stand: stand_v, reach_r: r.get("reachR").num(), hand: wh, trip };
        match pool.iter().position(|x| same(x.r.get("weapon"), r.get("weapon"))) {
            None => pool.push(it.clone()),
            Some(i) => {
                if sc > pool[i].score || (sc == pool[i].score && trip < pool[i].trip) {
                    pool[i] = it.clone();
                }
            }
        }
        if let Some(b) = &best {
            if sc < b.score || (sc == b.score && trip >= b.trip) {
                continue;
            }
        }
        best = Some(it);
    }
    let pm = pick_margin(&knobs);
    let near: Vec<usize> = match &best {
        Some(b) => (0..pool.len()).filter(|&i| pool[i].score >= b.score - pm).collect(),
        None => Vec::new(),
    };
    if near.len() > 1 {
        if let Some(rng) = rng {
            let n = near.len() as f64;
            let k = js::min(n - 1.0, (rng() * n).floor()) as usize;
            let x = &pool[near[k]];
            best = Some(x.clone());
        }
    }
    if let Some(b) = &best {
        let of: Vec<Val> = pool.iter().map(|x| Val::Arr(vec![x.r.get("weapon").clone(), Val::Num(js::round(x.score * 1000.0) / 1000.0)])).collect();
        let pick = obj(vec![("weapon", b.r.get("weapon").clone()), ("of", Val::Arr(of)), ("near", Val::Num(near.len() as f64))]);
        let mut picks = g.get("picks").slice();
        if let Val::Arr(a) = &mut picks {
            a.push(pick);
        }
        g.set("picks", picks);
    }
    best
}

impl Item {
    fn floor(&self) -> Option<Val> {
        let f = self.r.get("floor");
        (!f.nullish()).then(|| f.clone())
    }
}

// (Item is copied field by field where the page shares one object)
impl Clone for Item {
    fn clone(&self) -> Item {
        Item { r: self.r.clone(), stand: self.stand.clone(), ..*self }
    }
}

fn result(decision: Val, guard: Val, line: &Option<String>, say: &Option<String>) -> Val {
    obj(vec![("decision", decision), ("guard", guard), ("line", opt_s(line)), ("say", opt_s(say))])
}
fn toward(m: [f64; 2], p: [f64; 2], k: f64) -> Val {
    Val::pair(m[0] + (p[0] - m[0]) * k, m[1] + (p[1] - m[1]) * k)
}

/// `Gear.decide(g, view, d, ctx, knobs, now, rng)` past its `off` (the
/// page answers that itself): { decision, guard, line, say }.
#[allow(clippy::too_many_arguments)]
pub fn decide(kit: &mut dyn Kit, g: &mut Val, view: &Val, d: &Val, ctx: &Val, knobs: &Val, now: f64, mut rng: Option<&mut dyn FnMut() -> f64>) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let (m, p) = (pos2(me.get("pos")), pos2(you.get("pos")));
    let h = hands(ctx.get("mine"));
    let mut out = d.spread();
    let mut guard = ctx.get("guard").clone();
    let mut line: Option<String> = None;
    let mut say: Option<String> = None;
    g.set("knobs", knobs.clone());
    // what the player holds: a change seen
    let cy = ctx.get("you").clone();
    if g.get("you").is_undef() {
        g.set("you", cy);
    } else if !same(&cy, g.get("you")) {
        let t = cy.truthy();
        g.set("you", cy);
        if t {
            g.set("youChangedAt", now.into());
        }
    }
    // what the player wears: a change seen
    if blade::armour_on(knobs) {
        let suit = suit_of(view);
        let key = suit.as_ref().map_or(String::new(), join);
        let gs = g.get("suit");
        if if gs.is_undef() { !key.is_empty() } else { !gs.is(&key) } {
            let cur = h.weapon.map(|w| ctx.get("mine").get(w).clone()).unwrap_or(Val::Null);
            let yr = if you.get("reach").finite() { you.get("reach").num() } else { 0.0 };
            let s_as = guard_seen(view, knobs, ctx);
            let s_bare = obj(["guard", "shield", "aim", "family", "plate", "hand"].iter().map(|k| (*k, s_as.get(k).clone())).collect());
            let wh = h.weapon.unwrap_or("undefined");
            let unfit = cur.truthy() && s_as.get("suit").truthy() && {
                let grip = ctx.get("grip").or(1.0);
                let a = score(kit, ctx, cur.get("weapon"), wh, grip, &s_as, yr);
                a < score(kit, ctx, cur.get("weapon"), wh, grip, &s_bare, yr) - 1e-9
            };
            g.set("suitChangedAt", Val::Num(if unfit || suit.is_none() { now } else { f64::NEG_INFINITY }));
        }
        g.set("suit", Val::from(key));
    }
    let mode = d.get("mode");
    let fight = !mode.truthy() || mode.is("fight");
    let dist_now = js::hypot(p[0] - m[0], p[1] - m[1]);
    let fightish = !mode.truthy() || show(mode).starts_with("fight");
    if fightish && dist_now > FAR_M {
        if matches!(g.get("farSince"), Val::Null) {
            g.set("farSince", now.into());
        }
    } else {
        g.set("farSince", Val::Null);
    }
    let rack = ctx.get("rack").items();
    let far_why = !matches!(g.get("farSince"), Val::Null) && now - g.get("farSince").num() >= FAR_MS && rack.iter().any(|r| r.get("bow").truthy() || r.get("gun").truthy());

    // ---- the trip to the rack ----
    if g.get("trip").truthy() {
        let mut t = g.get("trip").spread();
        let held = mine(ctx, t.get("hand")).clone();
        let there_r = rack.iter().any(|r| same(r.get("place"), t.get("place")) && same(r.get("item"), t.get("item")));
        if held.truthy() && same(held.get("item"), t.get("item")) {
            g.set("trip", Val::Null);
            g.set("lastChange", now.into());
            g.set("stopped", 0.0.into());
            g.set("guardStops", 0.0.into());
            say = Some(format!("took up the {}", show(t.get("weapon"))));
        } else if !there_r || now - t.get("at").num() > TRIP_MS || !(fight || (t.get("bow").truthy() && (fightish || mode.is("rearm")))) {
            g.set("trip", Val::Null);
            g.set("lastChange", now.into());
            say = Some("gave up the rack".into());
        } else {
            let tp = t.get("pos").clone();
            let near = js::hypot(tp.n(0) - m[0], tp.n(2) - m[1]);
            for (k, v) in [("attack", Val::Null), ("crouch", false.into()), ("dash", false.into()), ("intent", s("regear")), ("mode", s("regear")), ("goal", t.get("stand").clone()), ("run", (near > 1.5).into()), ("pace", Val::Null)] {
                out.set(k, v);
            }
            out.set("face", Val::Num(if near < 1.5 { yaw_to(m, [tp.n(0), tp.n(2)]) } else { yaw_to(m, arr2(t.get("stand"))) }));
            if t.get("bow").truthy() {
                out.set("take", Val::Null);
            }
            if t.get("stow").truthy() && near <= t.get("reachR").num() + 1.0 {
                let l = show(t.get("stow"));
                t.set("stow", Val::Null);
                g.set("trip", t);
                let mut dd = out.spread();
                dd.set("take", Val::Null);
                let sy = format!("its {} stowed for the bow", if held.truthy() { show(held.get("weapon")) } else { "weapon".into() });
                return result(dd, false.into(), &Some(l), &Some(sy));
            }
            let floor = t.get("floor");
            if near <= t.get("reachR").num() - 0.1 && !ctx.get("swinging").truthy() && !ctx.get("pending").truthy() {
                let on_floor = !floor.is_undef();
                out.set("take", if on_floor { floor.clone() } else { t.get("place").clone() });
                out.set("takeFrom", s(if on_floor { "floor" } else { "rack" }));
                out.set("takeHand", t.get("hand").clone());
                out.set("takeItem", t.get("item").clone());
            }
            let sy = say.clone().unwrap_or_else(|| if !floor.is_undef() { format!("to the {} on the floor", show(t.get("weapon"))) } else { format!("to the rack for the {}", show(t.get("weapon"))) });
            return result(out, false.into(), &None, &Some(sy));
        }
    }

    // (a bow in both hands: Archer's)
    if ctx.get("bowHeld").truthy() {
        return result(out, guard, &None, &say);
    }

    // ---- the shield on its back for two hands, and back again ----
    let pushy = ctx.get("pushy").num() > 0.0;
    let two = g.get("two").clone();
    let open_now = you.get("down").truthy() || (you.get("look").truthy() && you.get("look").get("opened").truthy()) || (pushy && h.shield.is_none() && two.truthy() && !two.get("shieldHand").truthy());
    if open_now {
        g.set("upSince", Val::Null);
    } else if matches!(g.get("upSince"), Val::Null) {
        g.set("upSince", now.into());
    }
    let swinging = ctx.get("swinging").truthy();
    let pending = ctx.get("pending").truthy();
    let grip_is = |n: f64| matches!(ctx.get("grip"), Val::Num(x) if *x == n);
    if !two.truthy()
        && open_now
        && fight
        && h.shield.is_some()
        && h.weapon.is_some()
        && !g.get("shove").truthy()
        && matches!(g.get("follow"), Val::Null)
        && !ctx.get("stowed").truthy()
        && !swinging
        && !pending
        && kit.grips(wi(ctx, ctx.get("mine").get(h.weapon.unwrap()).get("weapon"))).1
    {
        g.set("two", obj(vec![("step", s("stow")), ("at", now.into()), ("hand", s(h.weapon.unwrap())), ("shieldHand", s(h.shield.unwrap()))]));
        inc(g, "stows");
        line = Some(format!("stow 2 {}", hand_n(&s(h.shield.unwrap()))));
        say = Some("shield on its back: two hands".into());
    } else if !two.truthy()
        && (you.get("down").truthy() || pushy)
        && fight
        && h.shield.is_none()
        && h.weapon.is_some()
        && !ctx.get("mine").get(if h.weapon == Some("right") { "left" } else { "right" }).truthy()
        && ctx.get("grip").or(1.0) != 2.0
        && !swinging
        && !pending
        && kit.grips(wi(ctx, ctx.get("mine").get(h.weapon.unwrap()).get("weapon"))).1
        && spear_in_one(kit, ctx, h.weapon.unwrap())
    {
        g.set("two", obj(vec![("step", s("grip2")), ("at", now.into()), ("hand", s(h.weapon.unwrap())), ("shieldHand", Val::Null)]));
        line = Some("grip 2 2".into());
        say = Some("two hands on the spear".into());
    } else if two.truthy() {
        let mut t = two.spread();
        let late = now - t.get("at").num() > STEP_MS;
        let closed = !matches!(g.get("upSince"), Val::Null) && now - g.get("upSince").num() >= UP_MS;
        let mut gone = false;
        let step = |t: &mut Val, st: &str, l: Option<String>, line: &mut Option<String>| {
            t.set("step", s(st));
            t.set("at", now.into());
            *line = l;
        };
        if !pending && !swinging {
            let sh = t.get("shieldHand").clone();
            let stowed = ctx.get("stowed").truthy();
            let sh_free = !mine(ctx, &sh).truthy();
            let stp = t.get("step").clone();
            if stp.is("stow") && stowed && sh_free {
                step(&mut t, if closed { "grip1" } else { "grip2" }, if closed { None } else { Some("grip 2 2".into()) }, &mut line);
            } else if stp.is("grip2") && (grip_is(2.0) || late) {
                step(&mut t, if closed || late { "grip1" } else { "two" }, None, &mut line);
            } else if stp.is("two") && closed {
                step(&mut t, "grip1", if grip_is(2.0) { Some("grip 2 1".into()) } else { None }, &mut line);
            } else if stp.is("grip1") && (!grip_is(2.0) || late) && !sh.truthy() {
                gone = true;
            } else if stp.is("grip1") && (!grip_is(2.0) || late) {
                step(&mut t, "draw", if stowed && sh_free { Some(format!("draw 2 {}", hand_n(&sh))) } else { None }, &mut line);
            } else if stp.is("draw") && (!stowed || late) {
                gone = true;
                say = if stowed { None } else { Some("shield drawn again".into()) };
            } else if stp.is("stow") && late {
                gone = true;
            }
        }
        g.set("two", if gone { Val::Null } else { t });
    }

    // ---- choosing to change at a rack ----
    if !g.get("two").truthy() && (fight || far_why) && h.weapon.is_some() && !swinging && !pending && now - g.get("lastChange").num() >= ctx.get("regearMs").num() {
        let sca = g.get("suitChangedAt");
        let suit_at = if sca.finite() { sca.num() } else { f64::NEG_INFINITY };
        let yca = g.get("youChangedAt").num();
        let lc = g.get("lastChange").num();
        let why = if now - yca <= SEEN_MS && yca > lc {
            Some("you changed weapons")
        } else if now - suit_at <= SEEN_MS && suit_at > lc {
            Some("your armour")
        } else if g.get("stopped").num() >= STOPPED_N {
            Some("it is not getting through")
        } else if far_why {
            Some("you keep away")
        } else if g.get("first").truthy() && ctx.get("walkIn").truthy() {
            Some("to arm")
        } else {
            None
        };
        let best = match why {
            Some(w) => choose(kit, g, view, ctx, &h, w == "you keep away", if w == "to arm" { 1e-9 } else { MARGIN }, rng.take()),
            None => None,
        };
        g.set("first", false.into());
        if let Some(b) = best {
            let floor = b.floor();
            let mut trip = obj(vec![
                ("place", b.r.get("place").clone()),
                ("item", b.r.get("item").clone()),
                ("weapon", b.r.get("weapon").clone()),
                ("hand", s(b.hand)),
                ("pos", b.r.get("pos").clone()),
                ("stand", b.stand.clone()),
                ("reachR", b.reach_r.into()),
                ("at", now.into()),
            ]);
            if let Some(f) = &floor {
                trip.set("floor", f.clone());
            }
            let bowish = b.r.get("bow").truthy() || b.r.get("gun").truthy();
            if bowish {
                trip.set("bow", true.into());
            }
            if bowish && ctx.get("mine").get(b.hand).truthy() && !ctx.get("stowed").truthy() {
                trip.set("stow", Val::from(format!("stow 2 {}", hand_n(&s(b.hand)))));
            }
            g.set("trip", trip);
            inc(g, "trips");
            g.set("stopped", 0.0.into());
            for (k, v) in [("attack", Val::Null), ("intent", s("regear")), ("mode", s("regear")), ("goal", b.stand.clone()), ("face", yaw_to(m, arr2(&b.stand)).into()), ("run", true.into())] {
                out.set(k, v);
            }
            let w = show(b.r.get("weapon"));
            let to = if floor.is_some() { format!("to the {w} on the floor") } else { format!("to the rack for the {w}") };
            let sy = format!("{}: {} ({} over {})", why.unwrap(), to, js::fixed(b.score, 2), js::fixed(b.was, 2));
            return result(out, false.into(), &line, &Some(sy));
        }
        if why.is_some() && now - g.get("youChangedAt").num() > SEEN_MS {
            g.set("youChangedAt", f64::NEG_INFINITY.into());
        }
        if why == Some("you keep away") {
            g.set("farSince", now.into());
        }
        if why.is_some() && now - suit_at > SEEN_MS {
            g.set("suitChangedAt", f64::NEG_INFINITY.into());
        }
    }

    // ---- its shove running ----
    if g.get("shove").truthy() {
        if swinging || now - g.get("shove").get("at").num() < SHOVE_GRACE_MS {
            let dist = js::hypot(p[0] - m[0], p[1] - m[1]);
            let k = if dist > 1e-6 { js::max(0.0, (dist - g.get("shove").get("stand").num()) / dist) } else { 0.0 };
            for (key, v) in [("attack", Val::Null), ("goal", toward(m, p, k)), ("face", yaw_to(m, p).into()), ("intent", s("in")), ("run", false.into()), ("dash", false.into()), ("pace", Val::Null)] {
                out.set(key, v);
            }
            let sy = say.clone().unwrap_or_else(|| "the shove".into());
            return result(out, guard, &line, &Some(sy));
        }
        g.set("shove", Val::Null);
        let f = now + follow_ms(g.get("knobs"));
        g.set("follow", f.into());
    }

    // ---- after its shove: your guard knocked open, a quick blow ----
    if !matches!(g.get("follow"), Val::Null) && now > g.get("follow").num() {
        g.set("follow", Val::Null);
    }
    if !matches!(g.get("follow"), Val::Null) && you.get("look").truthy() && you.get("look").get("opened").truthy() && h.weapon.is_some() && fight && !you.get("down").truthy() && !swinging && !pending && !g.get("two").truthy() {
        let mut a = attack_or_default(&out);
        a.set("kind", s("light"));
        a.set("holdMs", 0.0.into());
        a.set("hand", s(h.weapon.unwrap()));
        out.set("attack", a);
        g.set("follow", Val::Null);
        inc(g, "follows");
        guard = false.into();
        say = Some("your guard is open: a quick blow".into());
        return result(out, guard, &line, &say);
    }

    // ---- the blow: which hand, the shove ----
    let push_shove = pushy && now - g.get("pushShoveAt").num() >= PUSH_SHOVE_MS;
    let shove_due = g.get("guardStops").num() >= SHOVE_AFTER || push_shove;
    if (out.get("attack").truthy() || (h.shield.is_some() && shove_due && fight && !you.get("down").truthy())) && !swinging {
        let a = attack_or_default(&out);
        if h.shield.is_some() && h.weapon.is_some() && shove_due && !g.get("two").truthy() {
            let sh = h.shield.unwrap();
            let radii = me.get("radius").num() + you.get("radius").num();
            let dist = js::hypot(p[0] - m[0], p[1] - m[1]);
            let sw_i = wi(ctx, ctx.get("mine").get(sh).get("weapon"));
            let sw = kit.blade(sw_i, is_left(sh), 1.0);
            let far = match &sw {
                Some(sw) => shove_reach(kit, sw, SHOVE_AIM, radii),
                None => SHOVE_IN * kit.reach(sw_i, is_left(sh), 1.0) + me.get("radius").num() + SHOVE_SLACK,
            };
            let at = js::max(radii, far - SHOVE_SLACK);
            if far <= 0.0 {
                // (nothing)
            } else if dist > js::max(at + SHOVE_STEP, js::min(far, radii + SHOVE_SLACK)) {
                let k = js::max(0.0, (dist - radii) / dist);
                for (key, v) in [("attack", Val::Null), ("goal", toward(m, p, k)), ("face", yaw_to(m, p).into()), ("intent", s("in")), ("pace", Val::Null)] {
                    out.set(key, v);
                }
                guard = true.into();
                say = Some("in behind the shield to shove".into());
            } else {
                let mut sa = a.clone();
                sa.set("hand", s(sh));
                sa.set("kind", s("light"));
                sa.set("holdMs", 0.0.into());
                sa.set("move", obj(vec![("fwd", 0.0.into()), ("side", 0.0.into())]));
                sa.set("height", SHOVE_AIM.into());
                out.set("attack", sa);
                g.set("guardStops", 0.0.into());
                inc(g, "shoves");
                if push_shove {
                    g.set("pushShoveAt", now.into());
                }
                g.set("shove", obj(vec![("at", now.into()), ("stand", at.into())]));
                guard = false.into();
                say = Some("the shove: to load your guard".into());
            }
        } else if h.both && out.get("attack").truthy() {
            let sn = guard_seen(view, knobs, ctx);
            let yr = if you.get("reach").finite() { you.get("reach").num() } else { 0.0 };
            let sr = score(kit, ctx, ctx.get("mine").get("right").get("weapon"), "right", 1.0, &sn, yr);
            let sl = score(kit, ctx, ctx.get("mine").get("left").get("weapon"), "left", 1.0, &sn, yr);
            let hand = if (sr - sl).abs() < 0.05 {
                let t = inc(g, "turn");
                if js::or0(t % 2.0) != 0.0 { "left" } else { "right" }
            } else if sr > sl {
                "right"
            } else {
                "left"
            };
            let mut na = a.clone();
            na.set("hand", s(hand));
            out.set("attack", na);
        }
    }

    // ---- in behind the shield against a longer weapon ----
    if !out.get("attack").truthy() && h.shield.is_some() && h.weapon.is_some() && !g.get("two").truthy() && fight && !you.get("down").truthy() {
        let reach = if me.get("reach").finite() { me.get("reach").num() } else { 0.0 };
        let yr = if you.get("reach").finite() { you.get("reach").num() } else { 0.0 };
        let intent = d.get("intent");
        if yr > reach + OUTREACH && (intent.is("out") || intent.is("hold")) {
            let dist = js::hypot(p[0] - m[0], p[1] - m[1]);
            let radii = me.get("radius").num() + you.get("radius").num();
            let stand = if ctx.get("feet").truthy() { js::max(STRIKE * reach, radii) } else { reach * 0.85 };
            if dist > stand {
                let k = (dist - stand) / dist;
                for (key, v) in [("goal", toward(m, p, k)), ("face", yaw_to(m, p).into()), ("intent", s("in")), ("run", false.into()), ("dash", false.into())] {
                    out.set(key, v);
                }
                guard = true.into();
                if say.is_none() {
                    say = Some("in behind the shield".into());
                }
            }
        }
    }
    result(out, guard, &line, &say)
}

/// `out.attack || { kind: "light", height: 1.3 }`, spread.
fn attack_or_default(out: &Val) -> Val {
    let a = out.get("attack");
    if a.truthy() { a.spread() } else { obj(vec![("kind", s("light")), ("height", 1.3.into())]) }
}

/// `Gear.bowScore(view, ctx)`, or `Gear.gunScore` (`gun`).
pub fn bow_score_of(view: &Val, ctx: &Val, gun: bool) -> f64 {
    if gun { gun_score(view, ctx) } else { bow_score(view, ctx, ctx.get("bowNear")) }
}
