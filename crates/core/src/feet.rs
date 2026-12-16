//! The clever clone's feet (`game/client/feet.js`): a careful duelist's
//! footwork laid over the plain mind ([`mind::decide`]), re-arming, being
//! hurt and being helpless. Line for line over the page's records
//! ([`Val`]); its memory `f` and the plain mind's `m` go in and come back.
//!
//! The page tells it what it cannot know: the room's figures
//! (`Feet.roomOf()`, as [`Room`]), where to stand at each rack place
//! (`Rack.stand`), the take's reaches (Rack's), Mortal.HEAD_MARGIN, the
//! blade's own view of both bodies (`Blade`'s viewOf) and its muscle and
//! crouch.

use crate::js::JsF64;
use crate::blade::{self, Trials};
use crate::js;
use crate::mind;
use crate::room::{Room, RACK_KEEP};
use crate::val::{same, Val};

const PI: f64 = std::f64::consts::PI;

pub const STRIKE: f64 = 0.7;
pub const MEASURE: f64 = 0.2;
pub const DWELL_MS: [f64; 2] = [1000.0, 2500.0];
pub const TURN_MS: [f64; 2] = [3000.0, 6000.0];
pub const BACK_PREF: f64 = 0.75;
pub const ARC: f64 = 0.35;
const ARC_MORE: f64 = 0.6;
pub const CIRCLE_PACE: f64 = 0.6;
pub const FOLLOW_PACE: f64 = 1.0;
pub const FAR: f64 = 2.0;
const RING: f64 = 1.0;
pub const GIVE: f64 = 0.3;
pub const IN_MS: f64 = 1500.0;
pub const STRIKE_SLACK: f64 = 0.15;
const STAND_SLACK: f64 = 0.06;
pub const WEAK_BOLD: f64 = 0.2;
pub const PRESS_BOLD: f64 = 0.8;
pub const DOWN_ARRIVE: f64 = 0.2;
const REPLAN_MS: f64 = 400.0;

const HURT_HAND: f64 = 200.0;
const HURT_EYE: f64 = 120.0;
const HURT_LEG: f64 = 250.0;
const HURT_LEG_BROKEN: f64 = 150.0;
const HURT_LEG_CRACKED: f64 = 60.0;
const HURT_TRUNK: f64 = 100.0;
const HURT_BLEED: f64 = 120.0;
const HURT_BLEED_MOST: f64 = 300.0;
const HURT_LUNGS: f64 = 0.25;
const BLEED_FULL: f64 = 12.0;
const BLEED_FADE_MS: f64 = 14000.0;
const HURT_BLOOD: f64 = 1.6;
const TRUNK: [&str; 4] = ["head", "neck", "torso", "hips"];
const GRASP_LEFT: i32 = 0;
const GRASP_RIGHT: i32 = 1;
const STAND_LEFT: i32 = 2;
const STAND_RIGHT: i32 = 3;
const EYE_LEFT: i32 = 6;
const EYE_RIGHT: i32 = 7;

pub const HURT_FLOOR: f64 = 150.0;
const CARE_MARGIN: f64 = 2.0;
const CARE_DWELL: f64 = 3.0;
pub const OPEN_CARE: f64 = 0.25;
const HURT_TURN: f64 = 0.3;
const OPEN_HYST: f64 = 1.0;

const TAKE_SLACK: f64 = 0.1;
pub const DANGER_PAD: f64 = 0.3;
const ROUND_PAD: f64 = 0.35;
const ROUND_STEP: f64 = 0.6;
const FACE_NEAR: f64 = 2.0;
const PASS_W: f64 = 2.0;
const CLOSER_W: f64 = 3.0;
const BLOCKED_W: f64 = 20.0;
const KEEP_W: f64 = 1.0;
const BACK_W: f64 = 1.5;
const REFUGE_STEP: f64 = 1.0;
const CORNER: f64 = 2.5;
const REFUGE_HYST: f64 = 1.5;
pub const HELPLESS_HURT: f64 = 500.0;

pub const RUN_PAD: f64 = 1.0;
pub const DASH_GAP_MS: f64 = 1500.0;
pub const DASH_WIND: f64 = 400.0;
pub const TIRED_HYST: f64 = 100.0;
pub const DASH_M: f64 = 2.5;
pub const BACK_PAD: f64 = 1.5;
pub const BACK_HYST: f64 = 0.3;
const CLOSE_TAU_MS: f64 = 150.0;
const GOAL_FACE: f64 = 0.3;
pub const CORNER_GAIN: f64 = 1.0;
pub const CORNER_HYST: f64 = 1.0;
pub const RUN_LEAVE: f64 = 0.5;
pub const MODE_HOLD_MS: f64 = 600.0;
pub const FLINCH_FROM: f64 = 0.3;
pub const FLINCH_SPAN: f64 = 1.7;
pub const COWER_TURN: f64 = 0.35;
pub const PLEAD_PAD: f64 = 0.5;
pub const RUSH: f64 = 1.0;
pub const PLEAD_AFTER_MS: f64 = 600.0;
pub const PLEAD_LEAVE_MS: f64 = 1000.0;

/// What the page tells the feet besides the view.
pub struct Ctx<'a> {
    pub room: Room,
    /// where to stand at each of `view.rack`'s places (Rack.stand's, RACK_KEEP off)
    pub stands: &'a Val,
    pub item_reach: f64,
    pub rack_reach: f64,
    pub head_margin: f64,
    /// the blade's view (Blade's viewOf), when the blade is on
    pub bv: &'a Val,
    pub env: blade::Env,
    /// whether the page has the blade at all (window.Blade)
    pub blade: bool,
}

type P = [f64; 2];

fn xz(v: &Val) -> P {
    [v.n(0), v.n(2)]
}
fn pt(v: &Val) -> P {
    [v.n(0), v.n(1)]
}
fn pv(p: P) -> Val {
    Val::pair(p[0], p[1])
}
fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1]]
}
fn len(v: P) -> f64 {
    js::hypot(v[0], v[1])
}
fn is_int(v: &Val) -> bool {
    matches!(v, Val::Num(n) if n.is_finite() && n.trunc() == *n)
}
/// `${v}`, for the keys of what it could take
fn key_str(v: &Val) -> String {
    match v.inner() {
        Val::Num(n) => js::show(*n),
        Val::Str(s) => s.as_str().to_string(),
        Val::Bool(b) => b.to_string(),
        Val::Null => "null".into(),
        Val::Undef => "undefined".into(),
        _ => "[object Object]".into(),
    }
}
/// `{ ...a, k: v, ... }`
fn with(a: &Val, kv: Vec<(&str, Val)>) -> Val {
    let mut o = a.spread();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
/// `delete o.key`
fn remove(o: &mut Val, key: &str) {
    if let Val::Obj(kv) = o {
        kv.retain(|(k, _)| k.as_str() != key);
    }
}

pub struct Dials {
    pub skill: f64,
    pub bold: f64,
    pub margin: f64,
    pub band: f64,
    pub dwell: f64,
}
/// `dials(knobs)` of `Number(knobs.skill)` and `Number(knobs.bold)`.
pub fn dials_of(skill: f64, bold: f64) -> Dials {
    let skill = js::min(10.0, js::max(0.0, skill));
    let bold = js::min(1.0, js::max(0.0, bold));
    let sf = 1.2 - 0.04 * skill;
    Dials { skill, bold, margin: MEASURE * (1.4 - bold) * sf, band: GIVE * bold * sf, dwell: (1.3 - bold) * sf }
}
pub fn dials(k: &Val) -> Dials {
    dials_of(k.get("skill").num(), k.get("bold").num())
}
fn told(k: &Val) -> bool {
    k.truthy() && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}
fn blade_on(k: &Val) -> bool {
    k.truthy() && k.get("blade").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}
pub fn strike(reach: f64, radii: f64) -> f64 {
    js::max(STRIKE * reach, radii)
}
pub fn hold(your_reach: f64, strike_at: f64, k: &Val) -> f64 {
    js::max(your_reach + dials(k).margin, strike_at)
}
fn rot(u: P, a: f64) -> P {
    let (c, s) = (js::cos(a), js::sin(a));
    [u[0] * c + u[1] * s, -u[0] * s + u[1] * c]
}

fn side(f: &mut Val, u: P, you: &Val, now: f64, rng: &mut dyn FnMut() -> f64) -> f64 {
    let cur = f.get("side").num();
    if cur != 0.0 && now < f.get("sideUntil").num() {
        return cur;
    }
    let yaw = you.get("yaw");
    let s = if yaw.finite() {
        let ff = [-js::sin(yaw.num()), -js::cos(yaw.num())];
        let ahead = |k: f64| {
            let b = rot(u, k * ARC);
            b[0] * ff[0] + b[1] * ff[1]
        };
        let back = if ahead(1.0) <= ahead(-1.0) { 1.0 } else { -1.0 };
        if rng() < BACK_PREF { back } else { -back }
    } else if rng() < 0.5 {
        1.0
    } else {
        -1.0
    };
    f.set("side", s.into());
    let until = now + TURN_MS[0] + (TURN_MS[1] - TURN_MS[0]) * rng();
    f.set("sideUntil", until.into());
    s
}

fn ring(f: &mut Val, room: &Room, at: &Val, u: P, dist: f64, arc: f64) -> P {
    for k in 0..4 {
        let fs = f.get("side").num();
        for s in [fs, -fs] {
            let b = rot(u, s * (arc + k as f64 * ARC_MORE));
            let p = [at.n(0) + b[0] * dist, at.n(2) + b[1] * dist];
            if room.inside(p) {
                if s != f.get("side").num() {
                    f.set("side", s.into());
                }
                return p;
            }
        }
    }
    room.keep([at.n(0) + u[0] * dist, at.n(2) + u[1] * dist])
}

/// `Feet.hurt(body)`: how hurt (0..1000) and its hurt side.
pub fn hurt(body: &Val) -> (f64, Option<&'static str>) {
    if !body.truthy() {
        return (0.0, None);
    }
    let caps = if is_int(body.get("caps")) { Some(blade::int32(body.get("caps").num())) } else { None };
    let has = |bit: i32| caps.is_none_or(|c| (c & (1i32 << bit)) != 0);
    let names = body.get("names");
    let names: &[Val] = if matches!(names.inner(), Val::Arr(_)) { names.items() } else { &[] };
    let index = |id: &str| names.iter().position(|n| n.is(id));
    let gone = |id: &str| match index(id) {
        Some(i) => is_int(body.get("parts")) && (blade::int32(body.get("parts").num()) & (1i32 << (i as u32 & 31))) == 0,
        None => false,
    };
    let (mut h, mut left, mut right) = (0.0, 0, 0);
    if !has(GRASP_LEFT) {
        h += HURT_HAND;
        left += 1;
    }
    if !has(GRASP_RIGHT) {
        h += HURT_HAND;
        right += 1;
    }
    if !has(EYE_LEFT) {
        h += HURT_EYE;
        left += 1;
    }
    if !has(EYE_RIGHT) {
        h += HURT_EYE;
        right += 1;
    }
    for (bit, s) in [(STAND_LEFT, "left"), (STAND_RIGHT, "right")] {
        if !has(bit) {
            h += HURT_LEG;
            continue;
        }
        let legs: Vec<usize> = [index(&format!("{s}-leg")), index(&format!("{s}-foot"))].into_iter().flatten().collect();
        let mut worst = 0;
        for b in body.get("breaks").items() {
            if legs.iter().any(|&i| same(b.get("part"), &Val::Num(i as f64))) {
                worst = worst.max(blade::int32(b.get("level").num()));
            }
        }
        h += if worst >= 2 { HURT_LEG_BROKEN } else if worst == 1 { HURT_LEG_CRACKED } else { 0.0 };
    }
    let sided = if left > right { Some("left") } else if right > left { Some("right") } else { None };
    if body.get("pain").finite() {
        let bp = body.get("bloodPm");
        let lost = if bp.finite() { js::max(0.0, 1000.0 - bp.num()) } else { 0.0 };
        return (js::min(1000.0, js::round(js::max(js::min(1000.0, body.get("pain").num()), lost * HURT_BLOOD))), sided);
    }
    for id in TRUNK {
        if gone(id) {
            h += HURT_TRUNK;
        }
    }
    let mut bleed = 0.0;
    for w in body.get("wounds").items() {
        let a = w.get("ageMs");
        let age = if a.finite() { js::max(0.0, a.num()) } else { f64::INFINITY };
        let size = w.get("size").num();
        let size = if size.is_nan() || size == 0.0 { 0.0 } else { size };
        bleed += HURT_BLEED * js::min(1.0, js::max(0.0, size) / BLEED_FULL) * (-age / BLEED_FADE_MS).jexp() * if w.get("severed").truthy() { 2.0 } else { 1.0 };
    }
    h += js::min(HURT_BLEED_MOST, bleed);
    let lungs = body.get("lungsPm");
    if lungs.finite() {
        h += HURT_LUNGS * js::max(0.0, 1000.0 - lungs.num());
    }
    (js::min(1000.0, js::round(h)), sided)
}

/// `Feet.care(h, knobs)`.
pub fn care(h: f64, k: &Val) -> f64 {
    let fr = k.get("fear").num();
    let fear = js::min(1.0, js::max(0.0, if fr.is_nan() { 0.0 } else { fr }));
    if !(fear > 0.0) || !(h > HURT_FLOOR) {
        return 0.0;
    }
    let s = js::min(1.0, (h - HURT_FLOOR) / (1000.0 - HURT_FLOOR));
    js::min(1.0, s * fear * (1.4 - dials(k).bold))
}

pub struct Figures {
    pub margin: f64,
    pub band: f64,
    pub dwell: f64,
    pub open_only: bool,
}
pub fn figures(c: f64) -> Figures {
    Figures { margin: CARE_MARGIN * c, band: 1.0 - c, dwell: 1.0 + CARE_DWELL * c, open_only: c >= OPEN_CARE }
}
fn openness(room: &Room, p: P) -> f64 {
    2.0 * room.r - p[0].abs() - p[1].abs()
}

/// One thing it could take (`arsenal`'s).
pub struct Kit {
    pub key: String,
    pub from: &'static str,
    pub id: Val,
    pub item: Val,
    pub pos: P,
    pub at: P,
    pub reach: f64,
    pub hand: &'static str,
}
impl Kit {
    pub fn to_val(&self) -> Val {
        let mut o = Val::obj();
        o.set("key", Val::from(self.key.as_str()));
        o.set("from", self.from.into());
        o.set("id", self.id.clone());
        o.set("item", self.item.clone());
        o.set("pos", pv(self.pos));
        o.set("at", pv(self.at));
        o.set("reach", self.reach.into());
        o.set("hand", self.hand.into());
        o
    }
}

/// `Feet.arsenal(view, me)`.
pub fn arsenal(view: &Val, me: &Val, cx: &Ctx) -> Vec<Kit> {
    let g = me.get("grasp");
    let em = me.get("empty");
    let empty = |h: &str| !(em.truthy() && same(em.get(h), &Val::Bool(false)));
    let hand = |two: bool| -> Option<&'static str> {
        if two {
            return if g.get("left").truthy() && g.get("right").truthy() && empty("left") && empty("right") { Some("right") } else { None };
        }
        for h in ["right", "left"] {
            if g.get(h).truthy() && empty(h) {
                return Some(h);
            }
        }
        ["right", "left"].into_iter().find(|&h| g.get(h).truthy())
    };
    let mut out = Vec::new();
    for it in view.get("items").items() {
        let h = if it.get("weapon").truthy() { hand(it.get("two").truthy()) } else { None };
        let ip = it.get("pos");
        let at = cx.room.keep(xz(ip));
        if let Some(h) = h {
            if js::hypot(at[0] - ip.n(0), at[1] - ip.n(2)) <= cx.item_reach - TAKE_SLACK {
                out.push(Kit { key: format!("floor:{}", key_str(it.get("id"))), from: "floor", id: it.get("id").clone(), item: it.get("id").clone(), pos: xz(ip), at, reach: cx.item_reach, hand: h });
            }
        }
    }
    for (i, r) in view.get("rack").items().iter().enumerate() {
        let h = if r.get("weapon").truthy() { hand(r.get("two").truthy()) } else { None };
        if let Some(h) = h {
            let rp = r.get("pos");
            let st = cx.stands.at(i);
            let at = if st.truthy() { pt(st) } else { [rp.n(0), cx.room.wz + RACK_KEEP] };
            out.push(Kit { key: format!("rack:{}", key_str(r.get("place"))), from: "rack", id: r.get("place").clone(), item: r.get("item").clone(), pos: xz(rp), at, reach: cx.rack_reach, hand: h });
        }
    }
    out
}

fn seg_dist(p: P, a: P, b: P) -> f64 {
    let (ab, ap) = (sub(b, a), sub(p, a));
    let l2 = ab[0] * ab[0] + ab[1] * ab[1];
    let t = if l2 > 1e-12 { js::max(0.0, js::min(1.0, (ap[0] * ab[0] + ap[1] * ab[1]) / l2)) } else { 0.0 };
    len(sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t]))
}
fn yaw_to(from: P, to: P) -> f64 {
    (from[0] - to[0]).jatan2(from[1] - to[1])
}
fn wrap_a(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}
fn reach_of(you: &Val) -> Option<f64> {
    let r = you.get("reach");
    if r.finite() && r.num() > 0.0 { Some(r.num()) } else { None }
}
fn danger(me: &Val, you: &Val) -> f64 {
    js::max(reach_of(you).unwrap_or(0.0), me.get("radius").num() + you.get("radius").num()) + DANGER_PAD
}
fn forward(you: &Val) -> Option<P> {
    let y = you.get("yaw");
    if y.finite() { Some([-js::sin(y.num()), -js::cos(y.num())]) } else { None }
}
fn fears(me: &Val) -> bool {
    !(me.truthy() && me.get("kind").truthy() && same(me.get("kind").get("fears"), &Val::Bool(false)))
}
/// `(x || 0) === 0`
fn posture_zero(v: &Val) -> bool {
    if !v.truthy() {
        return true;
    }
    matches!(v, Val::Num(n) if *n == 0.0)
}

fn route(f: &mut Val, room: &Room, m: P, t: P, p: P, d: f64, ff: Option<P>) -> P {
    if seg_dist(p, m, t) >= d {
        f.set("round", 0.0.into());
        return room.keep(t);
    }
    let r = d + ROUND_PAD;
    let a = (m[1] - p[1]).jatan2(m[0] - p[0]);
    let dd = wrap_a((t[1] - p[1]).jatan2(t[0] - p[0]) - a);
    struct Way {
        s: f64,
        p: P,
        cost: f64,
        inside: bool,
    }
    let way = |s: f64| {
        let dor = if dd == 0.0 || dd.is_nan() { 1.0 } else { dd };
        let arc = if s == dor.signum() { dd.abs() } else { 2.0 * PI - dd.abs() };
        let mid = a + (s * arc) / 2.0;
        let g = a + s * js::min(ROUND_STEP, arc);
        let q = [p[0] + r * js::cos(g), p[1] + r * js::sin(g)];
        let front = match ff {
            Some(ff) => ff[0] * js::cos(mid) + ff[1] * js::sin(mid),
            None => 0.0,
        };
        Way { s, p: q, cost: arc * r + BACK_W * (front + 1.0), inside: room.inside(q) }
    };
    let (w1, w2) = (way(1.0), way(-1.0));
    let cmp = |x: &Way, y: &Way| if x.inside != y.inside { if x.inside { -1.0 } else { 1.0 } } else { x.cost - y.cost };
    let ways = if cmp(&w2, &w1) < 0.0 { [w2, w1] } else { [w1, w2] };
    let round = f.get("round");
    let kept = if round.truthy() { ways.iter().find(|w| w.s == round.num() && w.inside) } else { None };
    let w = kept.unwrap_or(&ways[0]);
    f.set("round", w.s.into());
    room.keep(w.p)
}

fn rearm(f: &mut Val, m: &mut Val, plain: &Val, view: &Val, kit: &[Kit], now: f64, strike_at: f64, cx: &Ctx) -> Option<Val> {
    let (me, you) = (view.get("self"), view.get("other"));
    let (mm, pp) = (xz(me.get("pos")), xz(you.get("pos")));
    let d = danger(me, you);
    let ff = forward(you);
    let to_me = sub(mm, pp);
    let dist = len(to_me);
    let occupied = you.get("down").truthy() || ff.is_some_and(|ff| dist > 1e-9 && (ff[0] * to_me[0] + ff[1] * to_me[1]) / dist < 0.0);
    let mut best = 0;
    let mut found = false;
    let mut bc = f64::INFINITY;
    let want = f.get("want").clone();
    for (i, k) in kit.iter().enumerate() {
        let mine = len(sub(k.at, mm));
        let theirs = len(sub(k.at, pp));
        let kept = matches!(want.inner(), Val::Str(s) if s.as_str() == k.key);
        let cost = mine + PASS_W * js::max(0.0, d - seg_dist(pp, mm, k.at)) + (if theirs < mine { CLOSER_W } else { 0.0 }) + (if theirs < d { BLOCKED_W } else { 0.0 }) - (if kept { KEEP_W } else { 0.0 });
        if cost < bc {
            best = i;
            found = true;
            bc = cost;
        }
    }
    let _ = found;
    let best = &kit[best];
    f.set("want", Val::from(best.key.as_str()));
    let blocked = len(sub(best.at, pp)) < d;
    let face = if dist <= FACE_NEAR * d { Some(yaw_to(mm, pp)) } else { None };
    let out = with(plain, vec![("attack", Val::Null), ("take", Val::Null), ("crouch", false.into()), ("pace", Val::Null), ("intent", "rearm".into()), ("mode", "rearm".into())]);
    if len(sub(best.pos, mm)) <= best.reach && !me.get("swinging").truthy() && !same(m.get("tookAt"), &Val::Num(now)) {
        m.set("tookAt", now.into());
        let fv = face.map(Val::Num).unwrap_or_else(|| me.get("yaw").clone());
        return Some(with(&out, vec![("goal", pv(mm)), ("face", fv), ("take", best.id.clone()), ("takeHand", best.hand.into()), ("takeFrom", best.from.into()), ("takeItem", best.item.clone())]));
    }
    if blocked && !occupied {
        return None;
    }
    let goal = if blocked { cx.room.keep(best.at) } else { route(f, &cx.room, mm, best.at, pp, d, ff) };
    let attack = if dist <= strike_at { plain.get("attack").clone() } else { Val::Null };
    let fv = face.unwrap_or_else(|| yaw_to(mm, goal));
    Some(with(&out, vec![("goal", pv(goal)), ("face", fv.into()), ("attack", attack)]))
}

fn flee(f: &mut Val, plain: &Val, view: &Val, room: &Room) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let (mm, pp) = (xz(me.get("pos")), xz(you.get("pos")));
    let d = danger(me, you);
    let r = room.r;
    let score = |p: P| len(sub(p, pp)) - PASS_W * js::max(0.0, d - seg_dist(pp, mm, p));
    let mut best: Option<P> = None;
    let mut bs = f64::NEG_INFINITY;
    let mut t = -r;
    while t <= r + 1e-9 {
        for p in [[t, r], [t, -r], [r, t], [-r, t]] {
            if p[0].abs() > r - CORNER && p[1].abs() > r - CORNER {
                continue;
            }
            if !room.inside(p) {
                continue;
            }
            let sc = score(p);
            if sc > bs {
                best = Some(p);
                bs = sc;
            }
        }
        t += REFUGE_STEP;
    }
    let refuge = f.get("refuge");
    if !refuge.truthy() || !room.inside(pt(refuge)) || score(pt(refuge)) < bs - REFUGE_HYST {
        f.set("refuge", best.map(pv).unwrap_or(Val::Null));
    }
    let target = if f.get("refuge").truthy() { pt(f.get("refuge")) } else { mm };
    let goal = route(f, room, mm, target, pp, d, forward(you));
    let face = if len(sub(mm, pp)) > 1e-9 { Val::Num(yaw_to(mm, pp)) } else { me.get("yaw").clone() };
    with(plain, vec![("goal", pv(goal)), ("face", face), ("attack", Val::Null), ("take", Val::Null), ("crouch", false.into()), ("pace", Val::Null), ("intent", "helpless".into()), ("mode", "helpless".into())])
}

fn wall_gain(room: &Room, mm: P, pp: P, d: f64, dist: f64) -> f64 {
    let r = room.r;
    let mut best = f64::NEG_INFINITY;
    let mut t = -r;
    while t <= r + 1e-9 {
        for p in [[t, r], [t, -r], [r, t], [-r, t]] {
            if !room.inside(p) || seg_dist(pp, mm, p) < d {
                continue;
            }
            best = js::max(best, len(sub(p, pp)) - dist);
        }
        t += REFUGE_STEP;
    }
    best
}

fn helpless(f: &mut Val, plain: &Val, view: &Val, knobs: &Val, now: f64, rng: &mut dyn FnMut() -> f64, room: &Room) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let (mm, pp) = (xz(me.get("pos")), xz(you.get("pos")));
    let d = danger(me, you);
    let mut h = if f.get("help").truthy() {
        f.get("help").spread()
    } else {
        let mut h = Val::obj();
        h.set("mode", Val::Null);
        h.set("since", now.into());
        h.set("closing", 0.0.into());
        h.set("lastD", Val::Null);
        h.set("lastAt", Val::Null);
        h.set("dashAt", f64::NEG_INFINITY.into());
        h.set("back", false.into());
        h.set("tired", false.into());
        h
    };
    let out = helpless_with(f, &mut h, plain, view, knobs, now, rng, room, me, you, mm, pp, d);
    f.set("help", h);
    out
}

#[allow(clippy::too_many_arguments)]
fn helpless_with(f: &mut Val, h: &mut Val, plain: &Val, view: &Val, knobs: &Val, now: f64, rng: &mut dyn FnMut() -> f64, room: &Room, me: &Val, you: &Val, mm: P, pp: P, d: f64) -> Val {
    let dist = len(sub(mm, pp));
    let last_at = h.get("lastAt").clone();
    if !matches!(last_at, Val::Null) && now > last_at.num() {
        let dt = now - last_at.num();
        let raw = ((h.get("lastD").num() - dist) / dt) * 1000.0;
        let c = h.get("closing").num();
        h.set("closing", (c + (raw - c) * js::min(1.0, dt / CLOSE_TAU_MS)).into());
    }
    h.set("lastD", dist.into());
    h.set("lastAt", now.into());
    let fr = knobs.get("fleeRun");
    let run_pad = if !fr.nullish() && fr.num().is_finite() { js::max(0.0, fr.num()) } else { RUN_PAD };
    let run_at = d + run_pad;
    let wv = me.get("wind");
    let wind = if wv.finite() { wv.num() } else { 1000.0 };
    let tired = if h.get("tired").truthy() { wind < DASH_WIND + TIRED_HYST } else { wind < DASH_WIND };
    h.set("tired", tired.into());
    let standing = posture_zero(me.get("posture"));
    let gain = if standing { wall_gain(room, mm, pp, d, dist) } else { f64::NEG_INFINITY };
    let cornered = if h.get("cornered").truthy() { dist < run_at + RUN_LEAVE && gain < CORNER_GAIN + CORNER_HYST } else { dist < run_at && gain < CORNER_GAIN };
    h.set("cornered", cornered.into());
    let caught = tired && dist < run_at;
    let mut mode = if !standing || cornered || caught { "cower" } else { "flee" };
    let hm = h.get("mode").clone();
    if standing && (hm.is("flee") || hm.is("cower")) && !hm.is(mode) && now - h.get("since").num() < MODE_HOLD_MS {
        mode = hm.str().unwrap_or(mode);
    }
    let reach = reach_of(you).unwrap_or(me.get("radius").num() + you.get("radius").num());
    let ff = forward(you);
    let facing = ff.is_some_and(|ff| dist > 1e-9 && (ff[0] * (mm[0] - pp[0]) + ff[1] * (mm[1] - pp[1])) / dist >= js::cos(PI / 4.0));
    let rushing = h.get("closing").num() >= RUSH || you.get("swinging").truthy();
    let ok = dist <= reach + PLEAD_PAD && facing && !rushing && !you.get("down").truthy();
    if ok {
        if h.get("okSince").nullish() {
            h.set("okSince", now.into());
        }
        h.set("badSince", Val::Null);
    } else {
        h.set("okSince", Val::Null);
        if h.get("badSince").nullish() {
            h.set("badSince", now.into());
        }
    }
    if hm.is("plead") {
        if rushing {
            mode = "cower";
        } else if ok || now - h.get("badSince").num() < PLEAD_LEAVE_MS {
            mode = "plead";
        }
    } else if ok && now - h.get("okSince").num() >= PLEAD_AFTER_MS {
        mode = "plead";
    }
    if !hm.is(mode) {
        h.set("mode", mode.into());
        h.set("since", now.into());
    }
    let keep_m = if standing { room.keep(mm) } else { mm };
    if mode == "plead" {
        let at = if dist > 1e-9 { Val::Num(yaw_to(mm, pp)) } else { me.get("yaw").clone() };
        return with(plain, vec![("goal", pv(keep_m)), ("face", at), ("attack", Val::Null), ("take", Val::Null), ("crouch", standing.into()), ("pace", 0.0.into()), ("dash", false.into()), ("flinch", 0.0.into()), ("intent", "helpless".into()), ("mode", mode.into())]);
    }
    if h.get("side").is_undef() {
        let s = if rng() < 0.5 { 1.0 } else { -1.0 };
        h.set("side", s.into());
    }
    if mode == "cower" {
        let near = dist < run_at;
        let flinch = if !near {
            0.0
        } else if you.get("swinging").truthy() {
            1.0
        } else {
            js::max(0.0, js::min(1.0, (h.get("closing").num() - FLINCH_FROM) / FLINCH_SPAN))
        };
        let at = if dist > 1e-9 { Val::Num(wrap_a(yaw_to(mm, pp) + h.get("side").num() * COWER_TURN)) } else { me.get("yaw").clone() };
        return with(plain, vec![("goal", pv(keep_m)), ("face", at), ("attack", Val::Null), ("take", Val::Null), ("crouch", standing.into()), ("pace", 0.0.into()), ("dash", false.into()), ("flinch", flinch.into()), ("intent", "helpless".into()), ("mode", mode.into())]);
    }
    let out = flee(f, plain, view, room);
    let back = if h.get("back").truthy() { dist > run_at + BACK_PAD - BACK_HYST } else { dist > run_at + BACK_PAD + BACK_HYST };
    h.set("back", back.into());
    let goal = pt(out.get("goal"));
    let face = if back && len(sub(goal, mm)) > GOAL_FACE { Val::Num(yaw_to(mm, goal)) } else { out.get("face").clone() };
    let mut dash = false;
    if dist < run_at && !tired && now - h.get("dashAt").num() >= DASH_GAP_MS && dist > 1e-9 {
        let u = [(mm[0] - pp[0]) / dist, (mm[1] - pp[1]) / dist];
        if room.inside([mm[0] + u[0] * DASH_M, mm[1] + u[1] * DASH_M]) {
            dash = true;
            h.set("dashAt", now.into());
        }
    }
    let _ = view;
    with(&out, vec![("face", face), ("dash", dash.into()), ("mode", mode.into())])
}

fn blade_attack(b: &Val, me: &Val) -> Val {
    let mut o = Val::obj();
    o.set("kind", b.get("kind").clone());
    o.set("holdMs", b.get("holdMs").clone());
    o.set("height", b.get("height").clone());
    o.set("hand", if me.get("hand").is("left") { "left" } else { "right" }.into());
    o.set("move", b.get("move").clone());
    o.set("target", b.get("target").clone());
    o
}

fn hold_phase(f: &mut Val) {
    f.set("phase", "hold".into());
    f.set("until", Val::Null);
}

/// `Feet.decide(f, m, view, knobs, now, rng)`: `f` and `m` (the plain
/// mind's `{ nextAt, tookAt, resting }`) are changed in place.
#[allow(clippy::too_many_arguments)]
pub fn decide(tr: &mut dyn Trials, f: &mut Val, m: &mut Val, view: &Val, knobs: &Val, now: f64, rng: &mut dyn FnMut() -> f64, cx: &Ctx) -> Val {
    let mut plain = mind::decide(m, view, knobs, now, rng, cx.head_margin, cx.item_reach);
    if !told(knobs) {
        return plain;
    }
    let me = view.get("self");
    let you = view.get("other");
    let knobs = if !fears(me) { with(knobs, vec![("fear", 0.0.into())]) } else { knobs.clone() };
    let knobs = &knobs;
    let live_both = view.truthy() && view.get("fighting").truthy() && me.truthy() && you.truthy() && me.get("alive").truthy() && me.get("awake").truthy() && you.get("alive").truthy() && you.get("awake").truthy();
    if fears(me) && live_both && !posture_zero(me.get("posture")) {
        let g = me.get("grasp").truthy() && (me.get("grasp").get("left").truthy() || me.get("grasp").get("right").truthy());
        if !g || (!me.get("armed").truthy() && arsenal(view, me, cx).is_empty() && hurt(me.get("body")).0 >= HELPLESS_HURT) {
            hold_phase(f);
            return helpless(f, &plain, view, knobs, now, rng, &cx.room);
        }
    }
    if !live_both || plain.get("resting").truthy() || !posture_zero(me.get("posture")) {
        f.set("help", Val::Null);
        hold_phase(f);
        return plain;
    }
    let grasps = me.get("grasp").truthy() && (me.get("grasp").get("left").truthy() || me.get("grasp").get("right").truthy());
    let kit = if me.get("armed").truthy() || !grasps { Vec::new() } else { arsenal(view, me, cx) };
    if !matches!(plain.get("take"), Val::Null) {
        if kit.iter().any(|k| k.from == "floor" && same(&k.id, plain.get("take"))) {
            hold_phase(f);
            return plain;
        }
        plain.set("take", Val::Null);
        remove(&mut plain, "takeHand");
    }
    let plain = &plain;
    let body = hurt(me.get("body"));
    let c = care(body.0, knobs);
    let radii = me.get("radius").num() + you.get("radius").num();
    let strike_at = strike(me.get("reach").num(), radii);
    if fears(me) && (!grasps || (!me.get("armed").truthy() && kit.is_empty() && body.0 >= HELPLESS_HURT)) {
        hold_phase(f);
        return helpless(f, plain, view, knobs, now, rng, &cx.room);
    }
    f.set("help", Val::Null);
    let mut waiting = false;
    if !kit.is_empty() {
        if let Some(r) = rearm(f, m, plain, view, &kit, now, strike_at, cx) {
            hold_phase(f);
            return r;
        }
        waiting = true;
    } else {
        f.set("want", Val::Null);
    }
    f.set("refuge", Val::Null);
    let blade = cx.blade && blade_on(knobs);
    if you.get("down").truthy() {
        hold_phase(f);
        if blade {
            return downed(tr, f, m, plain, view, knobs, now, rng, strike_at, cx);
        }
        return plain.clone();
    }
    let weak = if blade { blade::weakness(&blade::seen(cx.bv)) } else { 0.0 };
    let bold_now = if blade { js::min(1.0, dials(knobs).bold + WEAK_BOLD * weak) } else { 0.0 };
    let d = if blade { dials_of(knobs.get("skill").num(), bold_now) } else { dials(knobs) };
    let at = you.get("pos");
    let k = figures(c);
    let presses = blade && ((weak > 0.0 && bold_now >= PRESS_BOLD) || knobs.get("press").truthy());
    let mp = me.get("pos");
    let (dx, dz) = (mp.n(0) - at.n(0), mp.n(2) - at.n(2));
    let dist = js::hypot(dx, dz);
    let yaw = me.get("yaw").num();
    let u = if dist > 1e-9 { [dx / dist, dz / dist] } else { [js::sin(yaw), js::cos(yaw)] };
    let your_reach = reach_of(you).unwrap_or(me.get("reach").num());
    let hold_at = js::max(hold(your_reach, strike_at, knobs) + k.margin, if waiting { danger(me, you) } else { 0.0 });
    let band = d.band * k.band;
    side(f, u, you, now, rng);
    if c > 0.0 {
        let s0 = f.get("side").num();
        let pa = ring(f, &cx.room, at, u, hold_at, ARC);
        let sa = f.get("side").num();
        f.set("side", (-s0).into());
        let pb = ring(f, &cx.room, at, u, hold_at, ARC);
        let sb = f.get("side").num();
        f.set("side", (if openness(&cx.room, pb) > openness(&cx.room, pa) + OPEN_HYST { sb } else { sa }).into());
    }
    let ff = forward(you);
    let open = ff.is_some_and(|ff| (ff[0] * u[0] + ff[1] * u[1]) < 0.0);
    let swinging = me.get("swinging").truthy();
    let se = me.get("strikeEnd");
    let landing = swinging && se.finite() && now < se.num();
    let line = if dist > 1e-9 { dx.jatan2(dz) } else { yaw };
    let live = |b: &Val| -> Val {
        if b.truthy() && b.get("rel").finite() {
            Val::Num(wrap_a(line + b.get("rel").num()))
        } else if b.truthy() {
            b.get("face").clone()
        } else {
            Val::Null
        }
    };
    let aim = |mut b: Val| -> Val {
        if b.truthy() && !b.get("rel").finite() {
            let rel = wrap_a(b.get("face").num() - line);
            b.set("rel", rel.into());
        }
        b
    };
    let stand_of = |x: f64| js::max(js::min(x, strike_at), radii);
    if swinging && !f.get("struck").truthy() && f.get("aimed").truthy() {
        let a = f.get("aimed");
        let mut s = Val::obj();
        s.set("rel", a.get("rel").clone());
        s.set("stand", if a.get("stand").finite() { a.get("stand").clone() } else { Val::Num(stand_of(dist)) });
        f.set("struck", s);
    } else if swinging && !f.get("struck").truthy() {
        let mut s = Val::obj();
        s.set("rel", Val::Null);
        s.set("stand", stand_of(dist).into());
        f.set("struck", s);
    }
    if !swinging {
        f.set("struck", Val::Null);
    }
    if swinging {
        f.set("aimed", Val::Null);
    }
    if swinging {
        f.set("blow", Val::Null);
        f.set("phase", (if presses || landing { "in" } else { "out" }).into());
        if (presses || landing) && f.get("inAt").num() < now - 1.0 {
            f.set("inAt", now.into());
        }
    }
    let next_at = m.get("nextAt").num();
    if f.get("phase").is("out") && !swinging && dist >= hold_at - band - 1e-9 {
        hold_phase(f);
    }
    if f.get("phase").is("hold") && matches!(f.get("until"), Val::Null) {
        let until = now + d.dwell * k.dwell * (DWELL_MS[0] + (DWELL_MS[1] - DWELL_MS[0]) * rng());
        f.set("until", until.into());
    }
    if f.get("phase").is("hold") && blade && open && !matches!(f.get("until"), Val::Null) && f.get("until").num() > now {
        f.set("until", now.into());
    }
    if f.get("phase").is("hold") && now >= f.get("until").num() && now >= next_at && !swinging && !waiting && (!k.open_only || open) {
        f.set("phase", "in".into());
        f.set("inAt", now.into());
        f.set("blow", Val::Null);
    }
    if f.get("phase").is("in") && now - f.get("inAt").num() > IN_MS {
        f.set("phase", "out".into());
    }
    if blade && f.get("phase").is("in") && !swinging && !f.get("blow").truthy() {
        let b = aim(blade::plan(tr, cx.bv, knobs, rng, strike_at, &cx.env));
        let none = !b.truthy();
        f.set("blow", b);
        if none {
            hold_phase(f);
        }
    }
    let goal: P;
    let mut pace = Val::Null;
    let mut attack = Val::Null;
    let mut crouch = plain.get("crouch").clone();
    let mut say = Val::Null;
    let phase = f.get("phase").clone();
    let reach = me.get("reach").num();
    let facing_ok = |b: &Val| wrap_a(live(b).num() - yaw).abs() <= mind::FACING;
    if landing && !presses && f.get("struck").truthy() {
        let st = f.get("struck").get("stand").num();
        goal = cx.room.keep([at.n(0) + u[0] * st, at.n(2) + u[1] * st]);
    } else if phase.is("in") && blade && f.get("blow").truthy() {
        let b = f.get("blow").clone();
        let to = js::max(radii, b.get("stand").num() - STRIKE_SLACK);
        goal = cx.room.keep([at.n(0) + u[0] * to, at.n(2) + u[1] * to]);
        crouch = b.get("crouch").truthy().into();
        say = b.get("say").clone();
        if dist <= b.get("stand").num() + js::min(STRIKE_SLACK, STAND_SLACK * reach) && now >= next_at && !swinging && facing_ok(&b) {
            attack = blade_attack(&b, me);
            f.set("aimed", b);
        }
    } else if phase.is("in") {
        goal = cx.room.keep([at.n(0) + u[0] * strike_at, at.n(2) + u[1] * strike_at]);
        if dist <= strike_at + STRIKE_SLACK {
            attack = plain.get("attack").clone();
        }
    } else if phase.is("out") {
        goal = ring(f, &cx.room, at, u, hold_at, 0.0);
    } else {
        goal = ring(f, &cx.room, at, u, hold_at, if (dist - hold_at).abs() < RING { ARC } else { 0.0 });
        if dist < hold_at - band || dist > hold_at + FAR {
            pace = Val::Null;
        } else {
            pace = Val::Num(if dist > hold_at + band { FOLLOW_PACE } else { CIRCLE_PACE });
        }
        if dist <= strike_at {
            attack = plain.get("attack").clone();
        }
        if attack.truthy() && blade {
            let near = f.get("near");
            if !near.truthy() || now - near.get("at").num() > REPLAN_MS {
                let b = aim(blade::plan(tr, cx.bv, knobs, rng, js::max(dist, radii), &cx.env));
                let mut n = Val::obj();
                n.set("at", now.into());
                n.set("b", b);
                f.set("near", n);
            }
            let b = f.get("near").get("b").clone();
            attack = if b.truthy() && facing_ok(&b) { blade_attack(&b, me) } else { Val::Null };
            if attack.truthy() {
                let mut a = Val::obj();
                a.set("rel", b.get("rel").clone());
                a.set("stand", js::max(dist, radii).into());
                f.set("aimed", a);
            }
            if b.truthy() {
                say = b.get("say").clone();
            }
        }
    }
    let mut face = plain.get("face").clone();
    if f.get("phase").is("in") && blade && f.get("blow").truthy() {
        face = live(f.get("blow"));
    }
    let struck = f.get("struck");
    if landing && struck.truthy() && struck.get("rel").finite() {
        face = Val::Num(wrap_a(line + struck.get("rel").num()));
    }
    if c > 0.0 && body.1.is_some() && !f.get("phase").is("in") && face.finite() {
        face = Val::Num(wrap_a(face.num() + (if body.1 == Some("left") { 1.0 } else { -1.0 }) * HURT_TURN * js::min(1.0, 2.0 * c)));
    }
    let mode = if waiting { "rearm" } else if c > 0.0 { "evade" } else { "fight" };
    let intent = if waiting { Val::from("rearm") } else if c > 0.0 && !f.get("phase").is("in") { Val::from("evade") } else { f.get("phase").clone() };
    let mut out = with(plain, vec![("goal", pv(goal)), ("face", face), ("attack", attack), ("pace", pace), ("intent", intent), ("mode", mode.into())]);
    if blade {
        out.set("crouch", crouch);
        out.set("say", say);
        out.set("weak", weak.into());
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn downed(tr: &mut dyn Trials, f: &mut Val, m: &Val, plain: &Val, view: &Val, knobs: &Val, now: f64, rng: &mut dyn FnMut() -> f64, strike_at: f64, cx: &Ctx) -> Val {
    let (me, you) = (view.get("self"), view.get("other"));
    let mp = me.get("pos");
    let yaw = me.get("yaw").num();
    if me.get("swinging").truthy() {
        f.set("downSwung", true.into());
        let b = f.get("blow");
        if b.truthy() && b.get("goal").truthy() {
            return with(plain, vec![("goal", pv(cx.room.keep(pt(b.get("goal"))))), ("face", b.get("face").clone()), ("attack", Val::Null), ("crouch", plain.get("crouch").clone()), ("pace", Val::Null), ("intent", "in".into()), ("mode", "fight".into()), ("say", b.get("say").clone()), ("weak", 0.0.into())]);
        }
        return with(plain, vec![("goal", pv(cx.room.keep(xz(mp)))), ("attack", Val::Null), ("pace", Val::Null), ("intent", "hold".into()), ("mode", "fight".into()), ("weak", 0.0.into())]);
    }
    if f.get("downSwung").truthy() {
        f.set("downSwung", false.into());
        f.set("blow", Val::Null);
    }
    if !f.get("blow").truthy() || !f.get("blow").get("goal").truthy() {
        let b = blade::downed(tr, cx.bv, knobs, rng, strike_at, &cx.env);
        f.set("blow", b);
    }
    let b = f.get("blow").clone();
    if !b.truthy() {
        let at = if you.get("centre").truthy() { you.get("centre") } else { you.get("pos") };
        let (dx, dz) = (mp.n(0) - at.n(0), mp.n(2) - at.n(2));
        let dd = js::hypot(dx, dz);
        let dd = if dd == 0.0 || dd.is_nan() { 1.0 } else { dd };
        let u = [dx / dd, dz / dd];
        let mut off = js::max(strike_at, me.get("radius").num() + you.get("radius").num());
        let head = you.get("head");
        if matches!(head.inner(), Val::Arr(_)) {
            off = js::max(off, mind::head_clear_off(xz(at), u, xz(head), me.get("radius").num() + cx.head_margin + mind::HEAD_SLACK));
        }
        return with(plain, vec![("goal", pv(cx.room.keep([at.n(0) + u[0] * off, at.n(2) + u[1] * off]))), ("attack", Val::Null), ("crouch", false.into()), ("pace", Val::Null), ("intent", "hold".into()), ("mode", "fight".into()), ("say", "over you: nothing reaches you down there".into()), ("weak", 0.0.into())]);
    }
    let g = pt(b.get("goal"));
    let dist = js::hypot(mp.n(0) - g[0], mp.n(2) - g[1]);
    let mut attack = Val::Null;
    if dist <= DOWN_ARRIVE && now >= m.get("nextAt").num() && !me.get("swinging").truthy() && wrap_a(b.get("face").num() - yaw).abs() <= mind::FACING {
        attack = blade_attack(&b, me);
    }
    with(plain, vec![("goal", pv(cx.room.keep(g))), ("face", b.get("face").clone()), ("attack", attack), ("crouch", plain.get("crouch").clone()), ("pace", Val::Null), ("intent", "in".into()), ("mode", "fight".into()), ("say", b.get("say").clone()), ("weak", 0.0.into())])
}
