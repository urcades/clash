//! The clone at its armour stand (`game/client/dress.js`): a new clone
//! walks to its own stand and takes its pieces kind by kind, choosing by
//! the player's weapon, and goes back mid-fight with a reason and the
//! time. Line for line over the page's records ([`Val`]); its memory `st`
//! goes in and comes back (its Sets as lists, in their order).
//!
//! The page tells it its stand's mannequins (`{ suit, pos, facing }`, the
//! clone's, in Stand's order), which one Stand.nearest names this frame,
//! and the player's weapon by its head (Blade.headOf; null: none).

use crate::js::JsF64;
use crate::attack;
use crate::blade::{self, Head, Stuff};
use crate::gear;
use crate::js;
use crate::val::Val;
use std::cell::RefCell;
use std::collections::HashMap;

const CLONE_BODY: f64 = 2.0;
pub const KINDS: [&[usize]; 10] = [&[0], &[1], &[2], &[3], &[4, 5], &[6, 7], &[8, 9], &[10, 11], &[12, 13], &[14, 15]];
const KIND_PARTS: [&str; 10] = ["head", "neck", "chest", "hips", "right-arm", "right-forearm", "right-hand", "right-leg", "right-knee", "right-foot"];
const SUITS: [f64; 4] = [1.0, 2.0, 3.0, 4.0];
const STOP: f64 = 0.5;
const MOVES: [(f64, f64); 5] = [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (-1.0, 0.0)];
pub const START_MS: f64 = 1000.0;
pub const ANSWER_MS: f64 = 1500.0;
pub const GAP_MS: f64 = 300.0;
const BREAK_SLACK: f64 = 0.5;
pub const TRIP_MS: f64 = 30000.0;
const RUN_FROM: f64 = 1.5;
pub const HOLD_MS: f64 = 10000.0;
const SUIT_NAMES: [&str; 7] = ["none", "padded cloth", "mail", "light plate", "heavy plate", "works plate", "power armour"];
const KIND_NAMES: [&str; 10] = ["helmet", "gorget", "cuirass", "fauld", "upper arms", "forearms", "gauntlets", "thighs", "shins", "boots"];

fn arrows_of(k: usize) -> &'static [f64] {
    match k {
        2 | 3 | 7 | 8 => &[3.0, 4.0, 2.0],
        _ => &[],
    }
}

fn yaw_to(from: [f64; 2], to: [f64; 2]) -> f64 {
    (from[0] - to[0]).jatan2(from[1] - to[1])
}
fn with(a: &Val, kv: Vec<(&str, Val)>) -> Val {
    let mut o = a.spread();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn has_item(list: &Val, v: &Val) -> bool {
    list.items().iter().any(|x| crate::val::same(x, v))
}
/// `set.add(v)` on a Set kept as a list
fn add_item(list: &mut Val, v: Val) {
    if !has_item(list, &v) {
        if let Val::Arr(a) = list {
            a.push(v);
        }
    }
}

/// The distinct variants of the weapon's blows in `style`.
fn variants(style: &str) -> Vec<&'static str> {
    let st = attack::Style::of(style).unwrap_or(attack::Style::Blade);
    let mut out: Vec<&'static str> = Vec::new();
    for heavy in [false, true] {
        for (fwd, side) in MOVES {
            let m = attack::Move { fwd, side, ground: Some(true), crouch: false, down: false, boost: None };
            let v = attack::variant(&m, st, heavy);
            if !out.contains(&v) {
                out.push(v);
            }
        }
    }
    out
}

/// Each kind's (stops, helps), lightest first.
type Ranked = Vec<(Vec<f64>, Vec<f64>)>;
thread_local! {
    static RANKED: RefCell<HashMap<(u8, String, u64), std::rc::Rc<Ranked>>> = RefCell::new(HashMap::new());
}
fn rank(head: Head, style: &str, muscle: f64) -> std::rc::Rc<Ranked> {
    let key = (head as u8, style.to_string(), muscle.to_bits());
    if let Some(r) = RANKED.with(|c| c.borrow().get(&key).cloned()) {
        return r;
    }
    let vs = variants(style);
    let out: Ranked = KINDS
        .iter()
        .enumerate()
        .map(|(k, pieces)| {
            let part = KIND_PARTS[k];
            let piece = pieces[pieces.len() - 1];
            let offered: Vec<f64> = SUITS.iter().copied().filter(|&s| !matches!(blade::stuff_of(s as i32, piece as i32), Stuff::None)).collect();
            let share = |s: f64| {
                let mut suit = vec![Val::Num(0.0); 16];
                for &p in pieces.iter() {
                    suit[p] = Val::Num(s);
                }
                let suit = Val::Arr(suit);
                vs.iter().filter(|v| blade::through(head, v, &suit, part, muscle)).count() as f64 / js::max(1.0, vs.len() as f64)
            };
            let stops = offered.iter().copied().filter(|&s| share(s) <= STOP).collect();
            let helps = offered.iter().copied().filter(|&s| share(s) < 1.0 || (head == Head::Blunt && matches!(blade::stuff_of(s as i32, piece as i32), Stuff::Plate))).collect();
            (stops, helps)
        })
        .collect();
    let r = std::rc::Rc::new(out);
    RANKED.with(|c| c.borrow_mut().insert(key, r.clone()));
    r
}

type Has<'a> = Option<&'a dyn Fn(usize, f64) -> bool>;
/// `Dress.choose(row, style, muscle, has)`, the row by its head (None: no row).
pub fn choose(head: Option<Head>, style: &str, muscle: f64, has: Has) -> Vec<f64> {
    let Some(head) = head else { return vec![0.0; 10] };
    rank(head, style, muscle)
        .iter()
        .enumerate()
        .map(|(k, (stops, helps))| {
            let ok = |s: &f64| has.is_none_or(|h| h(k, *s));
            stops.iter().find(|s| ok(s)).or_else(|| helps.iter().find(|s| ok(s))).copied().unwrap_or(0.0)
        })
        .collect()
}
pub fn arrows(has: Has) -> Vec<f64> {
    (0..10).map(|k| arrows_of(k).iter().copied().find(|&s| has.is_none_or(|h| h(k, s))).unwrap_or(0.0)).collect()
}
fn pick(ctx: &Val, has: Has) -> Vec<f64> {
    if ctx.get("youBow").truthy() {
        return arrows(has);
    }
    let h = ctx.get("youHead");
    let head = if h.nullish() { None } else { Some(blade::head_of(h)) };
    let mu = ctx.get("youMuscle");
    let muscle = if mu.is_undef() { 1000.0 } else { mu.num() };
    choose(head, ctx.get("youStyle").str().unwrap_or(""), muscle, has)
}
fn joined(c: &[f64]) -> String {
    c.iter().map(|&x| js::show(x)).collect::<Vec<_>>().join(",")
}
/// `wornOf(worn, k)`
pub fn worn_of(worn: &Val, k: usize) -> f64 {
    if !worn.truthy() {
        return 0.0;
    }
    let s = blade::int32(worn.at(KINDS[k][0]).num());
    if KINDS[k].iter().all(|&p| blade::int32(worn.at(p).num()) == s) { s as f64 } else { 0.0 }
}
fn having<'a>(worn: &'a Val, hanging: &'a Val) -> impl Fn(usize, f64) -> bool + 'a {
    move |k, s| worn_of(worn, k) == s || hanging.items().iter().any(|h| matches!(h.get("suit"), Val::Num(x) if *x == s) && matches!(h.get("piece"), Val::Num(p) if KINDS[k].iter().any(|&q| q as f64 == *p)))
}
/// (kind, suit, piece)
pub fn wants(choice: &[f64], worn: &Val, hanging: &Val) -> Vec<(usize, f64, Val)> {
    let mut out = Vec::new();
    for (kind, &suit) in choice.iter().enumerate() {
        if suit == 0.0 || worn_of(worn, kind) == suit {
            continue;
        }
        let h = hanging.items().iter().find(|x| matches!(x.get("suit"), Val::Num(s) if *s == suit) && matches!(x.get("piece"), Val::Num(p) if KINDS[kind].iter().any(|&q| q as f64 == *p)));
        if let Some(h) = h {
            out.push((kind, suit, h.get("piece").clone()));
        }
    }
    out
}

/// Its stand's mannequin of `suit`: (its middle [x, z], the spot it stands at).
fn mannequin(ms: &Val, suit: f64) -> Option<([f64; 2], [f64; 2])> {
    let m = ms.items().iter().find(|x| matches!(x.get("suit"), Val::Num(s) if *s == suit))?;
    let (p, f) = (m.get("pos"), m.get("facing"));
    Some(([p.n(0), p.n(2)], [p.n(0) + f.n(0) * 0.9, p.n(2) + f.n(1) * 0.9]))
}

fn starts_fight(d: &Val) -> bool {
    let m = d.get("mode");
    !m.truthy() || m.str().is_some_and(|s| s.starts_with("fight"))
}

/// (why, kinds)
fn watch(st: &mut Val, view: &Val, d: &Val, ctx: &Val, ms: &Val, now: f64) -> Option<(String, Vec<usize>)> {
    let empty = Val::Arr(Vec::new());
    let worn = if ctx.get("worn").truthy() { ctx.get("worn") } else { &empty };
    let hanging = if ctx.get("hanging").truthy() { ctx.get("hanging") } else { &empty };
    let pure = joined(&pick(ctx, None));
    let reason = |st: &mut Val, why: &str, k: Option<usize>| {
        let r0 = st.get("reason").clone();
        let r = if r0.truthy() && now - r0.get("at").num() <= HOLD_MS { Some(r0) } else { None };
        let w = match &r {
            Some(r) if !r.get("why").is(why) => format!("{}; {}", r.get("why").str().unwrap_or("undefined"), why),
            _ => why.to_string(),
        };
        let kinds = match (k, &r) {
            (None, _) => Val::Null,
            (Some(_), Some(r)) if !r.get("kinds").truthy() => Val::Null,
            (Some(k), r) => {
                let mut l = r.as_ref().map(|r| r.get("kinds").slice()).unwrap_or(Val::Arr(Vec::new()));
                add_item(&mut l, Val::Num(k as f64));
                l
            }
        };
        let mut o = Val::obj();
        o.set("at", now.into());
        o.set("why", Val::from(w));
        o.set("kinds", kinds);
        st.set("reason", o);
    };
    if matches!(st.get("seen"), Val::Null) {
        st.set("seen", Val::from(pure.as_str()));
    } else if !st.get("seen").is(&pure) {
        st.set("seen", Val::from(pure.as_str()));
        reason(st, "you changed weapons", None);
    }
    let mut relied = st.get("relied").slice();
    for k in 0..KINDS.len() {
        let w = worn_of(worn, k);
        if w != 0.0 {
            if let Val::Arr(a) = &mut relied {
                a[k] = Val::Num(w);
            }
        } else if relied.at(k).truthy() {
            if let Val::Arr(a) = &mut relied {
                a[k] = Val::Num(0.0);
            }
            st.set("relied", relied.clone());
            reason(st, "a piece lost", Some(k));
        }
    }
    st.set("relied", relied);
    if st.get("reason").truthy() && now - st.get("reason").get("at").num() > HOLD_MS {
        st.set("reason", Val::Null);
    }
    if !st.get("reason").truthy() || !starts_fight(d) || ctx.get("swinging").truthy() || ctx.get("regearing").truthy() || !ctx.get("speed").num().is_finite() || !ctx.get("youSpeed").num().is_finite() {
        return None;
    }
    let r = st.get("reason").clone();
    let has = having(worn, hanging);
    let choice = pick(ctx, Some(&has));
    let rk = r.get("kinds");
    let todo: Vec<_> = wants(&choice, worn, hanging).into_iter().filter(|t| !rk.truthy() || has_item(rk, &Val::Num(t.0 as f64))).collect();
    if todo.is_empty() {
        st.set("reason", Val::Null);
        return None;
    }
    let (me, you) = (view.get("self"), view.get("other"));
    let mm = [me.get("pos").n(0), me.get("pos").n(2)];
    let pp = [you.get("pos").n(0), you.get("pos").n(2)];
    let mut suits: Vec<f64> = Vec::new();
    for t in &todo {
        if !suits.contains(&t.1) {
            suits.push(t.1);
        }
    }
    let spots: Vec<[f64; 2]> = suits.iter().filter_map(|&s| mannequin(ms, s)).map(|x| x.1).collect();
    if spots.is_empty() {
        st.set("reason", Val::Null);
        return None;
    }
    let first = spots[1..].iter().fold(spots[0], |a, &b| if gear::there(mm, a, 1.0) <= gear::there(mm, b, 1.0) { a } else { b });
    let mut span: f64 = 0.0;
    for a in &spots {
        for b in &spots {
            span = js::max(span, js::hypot(a[0] - b[0], a[1] - b[1]));
        }
    }
    let speed = ctx.get("speed").num();
    let trip = gear::there(mm, first, speed) + span / js::max(0.1, speed) + todo.len() as f64 * gear::TAKE_S;
    let yr = you.get("reach");
    let within = [if yr.finite() { yr.num() } else { 0.0 }, me.get("radius").or(0.0), you.get("radius").or(0.0)];
    let yours = spots.iter().map(|&x| gear::yours_at(pp, x, ctx.get("youSpeed").num(), &within)).fold(f64::INFINITY, js::min);
    let mut j = Val::obj();
    j.set("trip", trip.into());
    j.set("yours", yours.into());
    j.set("n", (todo.len() as f64).into());
    j.set("at", now.into());
    st.set("judged", j);
    if trip > yours {
        return None;
    }
    st.set("reason", Val::Null);
    let mut kinds = Vec::new();
    for t in &todo {
        if !kinds.contains(&t.0) {
            kinds.push(t.0);
        }
    }
    Some((r.get("why").str().unwrap_or("undefined").to_string(), kinds))
}

/// `Dress.decide(st, view, d, ctx, knobs, now)`: `ms` its stand's
/// mannequins, `near` the suit Stand.nearest names (NaN: none).
#[allow(clippy::too_many_arguments)]
pub fn decide(st: &mut Val, view: &Val, d: &Val, ctx: &Val, knobs: &Val, now: f64, ms: &Val, near: f64) -> Val {
    let off = |say: Val| {
        let mut o = Val::obj();
        o.set("decision", d.clone());
        o.set("line", Val::Null);
        o.set("say", say);
        o.set("dressing", false.into());
        o
    };
    let on = knobs.truthy() && knobs.get("stand").num() > 0.0;
    if !on || !ctx.truthy() || !view.truthy() || !view.get("self").truthy() || !view.get("other").truthy() {
        return off(Val::Null);
    }
    let (me, you) = (view.get("self"), view.get("other"));
    if me.get("kind").truthy() && matches!(me.get("kind").get("dresses"), Val::Bool(false)) {
        st.set("phase", "done".into());
        return off(Val::Null);
    }
    if matches!(st.get("at"), Val::Null) {
        st.set("at", now.into());
    }
    let empty = Val::Arr(Vec::new());
    let worn = if ctx.get("worn").truthy() { ctx.get("worn") } else { &empty };
    let hanging = if ctx.get("hanging").truthy() { ctx.get("hanging") } else { &empty };
    let back = |st: &Val| st.get("phase").is("back");
    let end = |st: &mut Val, why: &str, broke: bool| {
        if back(st) {
            let mut b = st.get("back").spread();
            let n = b.get("broke").num() + if broke { 1.0 } else { 0.0 };
            b.set("broke", n.into());
            st.set("back", b);
            st.set("only", Val::Null);
        } else {
            st.set("ended", now.into());
            st.set("why", why.into());
            st.set("broke", broke.into());
        }
        st.set("phase", "done".into());
        st.set("asked", Val::Null);
        off(why.into())
    };
    if st.get("phase").is("start") {
        if !worn.items().iter().any(|x| x.num() > 0.0) && !hanging.is_empty() {
            st.set("phase", "dress".into());
            st.set("from", now.into());
        } else {
            if now - st.get("at").num() > START_MS {
                st.set("phase", "done".into());
            }
            return off(Val::Null);
        }
    }
    if st.get("phase").is("done") {
        let Some((why, kinds)) = watch(st, view, d, ctx, ms, now) else { return off(Val::Null) };
        st.set("phase", "back".into());
        st.set("from", now.into());
        st.set("only", Val::Arr(kinds.iter().map(|&k| Val::Num(k as f64)).collect()));
        st.set("asked", Val::Null);
        st.set("tried", Val::Arr(Vec::new()));
        let w = ctx.get("wounds");
        st.set("woundsAt", (if w.finite() { w.num() } else { 0.0 }).into());
        let mut b = st.get("back").spread();
        b.set("trips", (b.get("trips").num() + 1.0).into());
        b.set("kinds", (b.get("kinds").num() + kinds.len() as f64).into());
        let mut whys = b.get("why").slice();
        if let Val::Arr(a) = &mut whys {
            a.push(Val::from(why.as_str()));
        }
        b.set("why", whys);
        st.set("back", b);
        st.set("backWhy", Val::from(why.as_str()));
    }
    let mm = [me.get("pos").n(0), me.get("pos").n(2)];
    let pp = [you.get("pos").n(0), you.get("pos").n(2)];
    let wv = ctx.get("wounds");
    if back(st) && wv.finite() {
        st.set("woundsAt", js::min(st.get("woundsAt").num(), wv.num()).into());
    }
    let struck = if back(st) { wv.finite() && wv.num() > st.get("woundsAt").num() } else { ctx.get("struck").truthy() };
    let yr = you.get("reach");
    let reach = (if yr.finite() { yr.num() } else { 1.0 }) + me.get("radius").or(0.0) + you.get("radius").or(0.0) + BREAK_SLACK;
    if struck || (you.get("swinging").truthy() && js::hypot(pp[0] - mm[0], pp[1] - mm[1]) <= reach) {
        return end(st, "attacked at the stand: it fights", true);
    }
    let asked = st.get("asked").clone();
    if asked.truthy() {
        let (ak, asuit) = (asked.get("kind").num(), asked.get("suit").num());
        if worn_of(worn, ak as usize) == asuit {
            st.set("asked", Val::Null);
            if back(st) {
                let mut b = st.get("back").spread();
                b.set("took", (b.get("took").num() + 1.0).into());
                st.set("back", b);
            } else {
                st.set("took", (st.get("took").num() + 1.0).into());
            }
        } else if ctx.get("refused").truthy() || now - asked.get("at").num() > ANSWER_MS {
            let mut tried = st.get("tried").slice();
            add_item(&mut tried, Val::from(format!("{}:{}", js::show(ak), js::show(asuit))));
            st.set("tried", tried);
            st.set("asked", Val::Null);
        }
    }
    let has = having(worn, hanging);
    let choice = pick(ctx, Some(&has));
    let tried = st.get("tried").clone();
    let only = st.get("only").clone();
    let is_back = back(st);
    let todo: Vec<_> = wants(&choice, worn, hanging)
        .into_iter()
        .filter(|t| !has_item(&tried, &Val::from(format!("{}:{}", t.0, js::show(t.1)))) && (!is_back || has_item(&only, &Val::Num(t.0 as f64))))
        .collect();
    let asked = st.get("asked").clone();
    if !asked.truthy() && todo.is_empty() {
        let took = st.get("took").num();
        let why = if is_back { "back from its stand".to_string() } else if took != 0.0 && !took.is_nan() { format!("dressed ({} taken)", js::show(took)) } else { "nothing at the stand for your weapon".to_string() };
        return end(st, &why, false);
    }
    if now - st.get("from").num() > TRIP_MS {
        return end(st, "gave up the stand", false);
    }
    if !starts_fight(d) {
        return off(Val::Null);
    }
    let (kind, suit, piece) = if asked.truthy() {
        (asked.get("kind").num() as usize, asked.get("suit").num(), Val::Undef)
    } else {
        let dist = |s: f64| match mannequin(ms, s) {
            Some((_, spot)) => js::hypot(spot[0] - mm[0], spot[1] - mm[1]),
            None => f64::INFINITY,
        };
        let cmp = |a: &(usize, f64, Val), b: &(usize, f64, Val)| if a.1 == b.1 { a.0 as f64 - b.0 as f64 } else { dist(a.1) - dist(b.1) };
        let mut best = 0;
        for i in 1..todo.len() {
            if cmp(&todo[i], &todo[best]) < 0.0 {
                best = i;
            }
        }
        todo[best].clone()
    };
    let Some((mid, spot)) = mannequin(ms, suit) else { return end(st, "no stand", false) };
    let far = js::hypot(spot[0] - mm[0], spot[1] - mm[1]);
    let out = with(
        d,
        vec![
            ("attack", Val::Null),
            ("crouch", false.into()),
            ("dash", false.into()),
            ("dashIn", false.into()),
            ("intent", "dress".into()),
            ("mode", "dress".into()),
            ("goal", Val::pair(spot[0], spot[1])),
            ("run", (far > RUN_FROM).into()),
            ("pace", Val::Null),
            ("face", (if far < RUN_FROM { yaw_to(mm, mid) } else { yaw_to(mm, spot) }).into()),
        ],
    );
    let mut line = Val::Null;
    if !asked.truthy() && near == suit && !ctx.get("swinging").truthy() && now - st.get("lastAt").num() >= GAP_MS {
        line = Val::from(format!("don {} {} {}", js::show(CLONE_BODY), js::show(suit), key(&piece)));
        let mut a = Val::obj();
        a.set("kind", (kind as f64).into());
        a.set("suit", suit.into());
        a.set("at", now.into());
        st.set("asked", a);
        st.set("lastAt", now.into());
    }
    let lead = if back(st) { format!("back to its stand ({})", key(st.get("backWhy"))) } else { "to its stand".to_string() };
    let mut o = Val::obj();
    o.set("decision", out);
    o.set("line", line);
    o.set("say", Val::from(format!("{lead}: the {} {}", SUIT_NAMES.get(suit as usize).copied().unwrap_or("undefined"), KIND_NAMES[kind])));
    o.set("dressing", true.into());
    o
}

fn key(v: &Val) -> String {
    match v {
        Val::Num(n) => js::show(*n),
        Val::Str(s) => s.as_str().to_string(),
        Val::Null => "null".into(),
        _ => "undefined".into(),
    }
}
