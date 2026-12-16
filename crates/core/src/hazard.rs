//! Hazards (`game/client/hazard.js`): what the living place's hazards cost
//! the clone's way, how it saves itself from them, and the chances it takes
//! with them against the player. Line for line over the core's place and
//! map ([`Place`], [`Nav`]) and the page's records ([`Val`]); its memory
//! `st` goes in and comes back.
//!
//! What moves (the water, the fire, the mechanisms, which blocks are gone)
//! it asks of a [`World`]: the page's, through the core's `world` import,
//! and in time the server's own. The place's fixed hazards (Hazard.make's
//! zones, ropes, levers and the mechanisms they hold) are told it once
//! ([`Map`]).

use crate::js::JsF64;
use crate::js;
use crate::nav::{Nav, Scratch};
use crate::place::Place;
use crate::val::Val;

const PI: f64 = std::f64::consts::PI;
const CHEST: f64 = 1.3;
const HOLD_S: f64 = 0.5;
const SAVE_MS: f64 = 400.0;
const WAIT_MS: f64 = 500.0;
const SPOT_MS: f64 = 1000.0;
const TRIES: f64 = 3.0;
const GONE: f64 = 4.0;

/// The water at a body's feet (Water.body's).
#[derive(Clone, Copy, Default)]
pub struct WaterBody {
    pub depth: f64,
    pub wade: f64,
    pub afloat: bool,
    pub level: f64,
    pub under: bool,
}

/// What changes, as the page (or the server) has it this frame.
pub trait World {
    fn has_water(&self) -> bool;
    fn has_fire(&self) -> bool;
    fn has_mech(&self) -> bool;
    /// Water.body at feet `p` over bed `bed` (NaN: none); depth 0 dry
    fn water_body(&mut self, p: [f64; 3], bed: f64) -> WaterBody;
    /// Water.at: (level, bottom), or none
    fn water_at(&mut self, x: f64, z: f64) -> Option<(f64, f64)>;
    /// a burning block within reach of a body at feet (x, y, z)
    fn by_fire(&mut self, x: f64, y: f64, z: f64) -> bool;
    fn smoke_at(&mut self, p: [f64; 3]) -> f64;
    fn moving(&mut self, i: usize) -> bool;
    fn pose(&mut self, i: usize) -> f64;
    /// mechanism i's root's motion: (falling or swinging, its rate), or none
    fn row(&mut self, i: usize) -> Option<(bool, f64)>;
    fn loose(&mut self, i: usize) -> bool;
    fn level(&mut self, id: usize) -> f64;
    /// Place.segment's `at`, or none
    fn segment(&mut self, a: [f64; 3], c: [f64; 3]) -> Option<[f64; 3]>;
    /// Mech.offer's `use` at feet p (NaN: none named), or none offered
    fn offer(&mut self, p: [f64; 3]) -> Option<f64>;
}

pub struct Zone {
    pub kind: String,
    pub at: [f64; 4],
    pub y0: f64,
    pub y1: f64,
    /// (undefined: none)
    pub mech: Option<f64>,
    pub live: Option<String>,
}
pub struct MechDef {
    pub kind: String,
    pub lo: f64,
    pub hi: f64,
    pub start: f64,
    pub name: String,
}
/// The place's fixed hazards (Hazard.make's).
pub struct Map {
    pub zones: Vec<Zone>,
    pub ropes: Vec<Val>,
    pub levers: Vec<Val>,
    pub targets: Vec<(f64, [f64; 6])>,
    pub mechs: Vec<MechDef>,
    pub mech_blocks: Vec<Vec<usize>>,
}
/// `v` with its page objects copied in: the map outlives the call that
/// made it, and its ropes and levers go back to the page in a chance.
fn owned(v: &Val) -> Val {
    match v.inner() {
        Val::Arr(a) => Val::Arr(a.iter().map(owned).collect()),
        Val::Obj(kv) => Val::Obj(kv.iter().map(|(k, x)| (*k, owned(x))).collect()),
        x => x.clone(),
    }
}
fn arr<const N: usize>(v: &Val) -> [f64; N] {
    std::array::from_fn(|i| v.n(i))
}
impl Map {
    /// From the page's { zones, ropes, levers, targets ([mech, box]), mechs, mechBlocks }.
    pub fn of(v: &Val) -> Map {
        let s = |x: &Val| x.str().unwrap_or("").to_string();
        Map {
            zones: v
                .get("zones")
                .items()
                .iter()
                .map(|z| Zone {
                    kind: s(z.get("kind")),
                    at: arr(z.get("at")),
                    y0: z.get("y0").num(),
                    y1: z.get("y1").num(),
                    mech: if z.get("mech").is_undef() { None } else { Some(z.get("mech").num()) },
                    live: z.get("live").str().map(|x| x.to_string()),
                })
                .collect(),
            ropes: v.get("ropes").items().iter().map(owned).collect(),
            levers: v.get("levers").items().iter().map(owned).collect(),
            targets: v.get("targets").items().iter().map(|t| (t.n(0), arr(t.at(1)))).collect(),
            mechs: v
                .get("mechs")
                .items()
                .iter()
                .map(|d| MechDef { kind: s(d.get("kind")), lo: d.get("lo").num(), hi: d.get("hi").num(), start: d.get("start").num(), name: s(d.get("name")) })
                .collect(),
            mech_blocks: v.get("mechBlocks").items().iter().map(|l| l.items().iter().map(|x| x.num() as usize).collect()).collect(),
        }
    }
}

/// Everything a call reads: the map, the place, the world, the view's
/// floats, wind and knobs (`vk`, the view's), and the clone's map of the
/// place (none: not grown).
pub struct H<'a> {
    pub map: &'a Map,
    pub b: &'a Place,
    pub w: &'a mut dyn World,
    pub floats: bool,
    pub wind: f64,
    pub vk: &'a Val,
    pub nav: Option<(&'a Nav, &'a mut Scratch)>,
    /// the levers' reach (the mechanisms' knobs')
    pub mech_reach: f64,
}

fn mm_box(bx: &[f64; 6]) -> [f64; 4] {
    [bx[0] / 1000.0, bx[2] / 1000.0, bx[3] / 1000.0, bx[5] / 1000.0]
}
fn grow(a: [f64; 4], e: f64, ez: f64) -> [f64; 4] {
    [a[0] - e, a[1] - ez, a[2] + e, a[3] + ez]
}
fn inside(a: &[f64; 4], x: f64, z: f64) -> bool {
    x >= a[0] && x <= a[2] && z >= a[1] && z <= a[3]
}
fn box6(v: &Val) -> [f64; 6] {
    arr(v)
}
fn blocks_there(h: &mut H, ids: &[usize]) -> bool {
    !ids.is_empty() && ids.iter().all(|&id| h.w.level(id) < GONE)
}
fn moving(h: &mut H, i: usize) -> bool {
    h.w.has_mech() && h.w.moving(i)
}
fn pose_of(h: &mut H, i: usize) -> f64 {
    if h.w.has_mech() { h.w.pose(i) } else { h.map.mechs[i].start }
}
fn live(h: &mut H, z: usize) -> bool {
    let zn = &h.map.zones[z];
    let Some(lv) = zn.live.clone() else { return true };
    let i = zn.mech.unwrap_or(f64::NAN);
    if i < 0.0 {
        return true;
    }
    let i = i as usize;
    if lv == "hung" {
        let ids = h.map.mech_blocks[i].clone();
        return !h.w.loose(i) && blocks_there(h, &ids);
    }
    let (lo, hi) = (h.map.mechs[i].lo, h.map.mechs[i].hi);
    if lv == "up" {
        return pose_of(h, i) > js::min(lo, hi) + 50.0;
    }
    moving(h, i)
}
fn wet(h: &mut H, x: f64, y: f64, z: f64) -> Option<WaterBody> {
    if !h.w.has_water() {
        return None;
    }
    let w = h.w.water_body([x, y, z], y);
    if w.depth > 0.0 { Some(w) } else { None }
}
fn cost(vk: &Val, kind: &str) -> f64 {
    vk.get(kind).num()
}
fn each(h: &mut H, x: f64, y: f64, z: f64, f: &mut dyn FnMut(&str, f64)) {
    let vk = h.vk;
    for i in 0..h.map.zones.len() {
        let zn = &h.map.zones[i];
        if inside(&zn.at, x, z) && y >= zn.y0 && y <= zn.y1 {
            let kind = zn.kind.clone();
            if live(h, i) {
                f(&kind, cost(vk, &kind));
            }
        }
    }
    if let Some(w) = wet(h, x, y, z) {
        if w.depth >= CHEST {
            f("deep", if h.floats && !(h.wind < 0.3) { cost(vk, "swim") } else { cost(vk, "sink") });
        } else if w.wade > 0.0 && w.wade < 1.0 {
            f("wading", 1.0 / w.wade - 1.0);
        }
    }
    if h.w.by_fire(x, y, z) {
        f("fire", cost(vk, "fire"));
    }
    if h.w.has_fire() {
        let s = h.w.smoke_at([x, y + 1.6, z]);
        if s > 0.0 {
            f("smoke", cost(vk, "smoke") * js::min(1.0, s / js::max(1e-3, cost(vk, "thick"))));
        }
    }
}
/// `Hazard.danger(H, x, y, z)`.
pub fn danger(h: &mut H, x: f64, y: f64, z: f64) -> f64 {
    let mut d = 0.0;
    each(h, x, y, z, &mut |_, c| d += c);
    d
}

// ---- saving itself ----

/// `Hazard.bankOut(H, me, level, c)`.
pub fn bank_out(h: &mut H, me: [f64; 3], level: f64, c: &Val) -> Option<[f64; 3]> {
    let b = h.b;
    let step = c.get("step").or(0.3);
    let hull = c.get("hull").or(0.4);
    let height = c.get("height").or(1.8);
    let ices: Vec<[f64; 4]> = h.map.zones.iter().filter(|zn| (zn.kind == "ice" || zn.kind == "thinIce") && (zn.y0 + 0.1 - level).abs() < 0.5).map(|zn| zn.at).collect();
    let mut r = 0.5;
    while r <= 12.0 {
        let n = js::max(8.0, js::round((2.0 * PI * r) / 0.5)) as usize;
        let mut best: Option<[f64; 3]> = None;
        for q in 0..n {
            let a = (q as f64 / n as f64) * 2.0 * PI;
            let (x, z) = (me[0] + r * js::sin(a), me[2] + r * js::cos(a));
            let Some(g) = b.ground_at(x, z, level + step + 0.05, 0.0) else { continue };
            if g < level - 0.6 {
                continue;
            }
            if h.w.water_at(x, z).is_some_and(|w| w.0 > g + 0.05) {
                continue;
            }
            if b.hits([x, g + step, z], height - step, hull) {
                continue;
            }
            let mut wet_edge = false;
            for (ox, oz) in [(hull, 0.0), (-hull, 0.0), (0.0, hull), (0.0, -hull)] {
                let g2 = b.ground_at(x + ox, z + oz, g + step + 0.05, 0.0);
                let w2 = h.w.water_at(x + ox, z + oz);
                match g2 {
                    None => {
                        wet_edge = true;
                        break;
                    }
                    Some(g2) => {
                        if (g2 - g).abs() > step || w2.is_some_and(|w| w.0 > g2 + 0.05) {
                            wet_edge = true;
                            break;
                        }
                    }
                }
            }
            if wet_edge || danger(h, x, g, z) > 1.0 {
                continue;
            }
            let mut across = false;
            let mut t = 0.0;
            while t <= 1.0 && !ices.is_empty() {
                let (sx, sz) = (me[0] + (x - me[0]) * t, me[2] + (z - me[2]) * t);
                if ices.iter().any(|a| inside(&grow(*a, hull, hull), sx, sz)) {
                    across = true;
                    break;
                }
                t += 0.1;
            }
            if across {
                continue;
            }
            if let Some(at) = h.w.segment([me[0], level + 0.15, me[2]], [x, level + 0.15, z]) {
                if js::hypot(at[0] - x, at[2] - z) > 0.8 {
                    continue;
                }
            }
            if best.is_none_or(|bb| g < bb[1]) {
                best = Some([x, g, z]);
            }
        }
        if best.is_some() {
            return best;
        }
        r += 0.5;
    }
    None
}

fn water_near(h: &mut H, me: [f64; 3], most: f64, douse: f64) -> Option<[f64; 3]> {
    if !h.w.has_water() {
        return None;
    }
    let b = h.b;
    let mut r = 0.0;
    while r <= most {
        let n = if r == 0.0 { 1 } else { js::max(8.0, js::round((2.0 * PI * r) / 0.75)) as usize };
        for q in 0..n {
            let a = (q as f64 / n as f64) * 2.0 * PI;
            let (x, z) = (me[0] + r * js::sin(a), me[2] + r * js::cos(a));
            if h.w.water_at(x, z).is_none() {
                continue;
            }
            let mut deep = |x: f64, z: f64| -> Option<f64> {
                let (level, bottom) = h.w.water_at(x, z)?;
                let bed = b.ground_at(x, z, level, 0.0).unwrap_or(bottom);
                if level - bed >= douse { Some(bed) } else { None }
            };
            if let Some(bed) = deep(x, z) {
                if [(0.5, 0.0), (-0.5, 0.0), (0.0, 0.5), (0.0, -0.5)].iter().all(|&(ox, oz)| deep(x + ox, z + oz).is_some()) {
                    return Some([x, bed, z]);
                }
            }
        }
        r += 0.5;
    }
    None
}

/// A node the way reaches (Nav.spot's): x y z, its way's cost, its score.
#[derive(Clone, Copy)]
struct Spot {
    x: f64,
    y: f64,
    z: f64,
    cost: f64,
    score: f64,
}
impl Spot {
    fn to_val(self) -> Val {
        let mut o = Val::obj();
        o.set("x", self.x.into());
        o.set("y", self.y.into());
        o.set("z", self.z.into());
        o.set("cost", self.cost.into());
        o.set("score", self.score.into());
        o
    }
}
/// `Nav.spot(nav, a, maxCost, maxDrop, score, budget, fn(H))`.
fn spot(h: &mut H, a: [f64; 3], max_cost: f64, max_drop: f64, score: &mut dyn FnMut(&mut H, [f64; 3], f64) -> f64, budget: f64) -> Option<Spot> {
    let (nav, scratch) = h.nav.take()?;
    let mut reach = Vec::new();
    let on = h.vk.get("on").truthy();
    let ok = {
        let mut dg = |x: f64, y: f64, z: f64| danger(h, x, y, z);
        nav.reachable(scratch, a, max_cost, max_drop, budget, if on { Some(&mut dg as &mut dyn FnMut(f64, f64, f64) -> f64) } else { None }, &mut reach)
    };
    let mut best: Option<Spot> = None;
    if ok {
        for &(v, g) in reach.iter() {
            let p = nav.node_xyz(v);
            let sc = score(h, p, g);
            if sc > f64::NEG_INFINITY && best.is_none_or(|bb| sc > bb.score) {
                best = Some(Spot { x: p[0], y: p[1], z: p[2], cost: g, score: sc });
            }
        }
    }
    h.nav = Some((nav, scratch));
    if ok { best } else { None }
}
fn max_drop(c: &Val) -> f64 {
    let m = c.get("maxDrop");
    if m.nullish() { f64::INFINITY } else { m.num() }
}
fn nearest_by(h: &mut H, c: &Val, most: f64, ok: &mut dyn FnMut(&mut H, [f64; 3]) -> bool) -> Option<[f64; 3]> {
    h.nav.as_ref()?;
    let me = p3(c.get("me"));
    let s = spot(h, me, most * 50.0, max_drop(c), &mut |h, n, g| if !(js::hypot(n[0] - me[0], n[2] - me[2]) > most) && ok(h, n) { -g } else { f64::NEG_INFINITY }, 8000.0)?;
    Some([s.x, s.y, s.z])
}
fn p3(v: &Val) -> [f64; 3] {
    [v.n(0), v.n(1), v.n(2)]
}

/// (kind, goal, straight, say)
fn out_of(h: &mut H, me: [f64; 3], c: &Val) -> Option<Val> {
    let hull = c.get("hull").or(0.4) + 0.3;
    for zi in 0..h.map.zones.len() {
        let zn = &h.map.zones[zi];
        let Some(i) = zn.mech else { continue };
        if i < 0.0 || !inside(&zn.at, me[0], me[2]) || me[1] > zn.y1 + 0.3 {
            continue;
        }
        let i = i as usize;
        let at = zn.at;
        let row = if h.w.has_mech() { h.w.row(i) } else { None };
        let d_kind = h.map.mechs[i].kind.clone();
        let falling = row.is_some_and(|(fs, rate)| fs || (d_kind == "slide" && rate < 0.0) || d_kind == "turn");
        if !falling || !moving(h, i) {
            continue;
        }
        let a = grow(at, hull - 0.3, hull - 0.3);
        let ways = [[a[0] - 0.05, me[2]], [a[2] + 0.05, me[2]], [me[0], a[1] - 0.05], [me[0], a[3] + 0.05]];
        let mut best: Option<(f64, [f64; 3])> = None;
        for [x, z] in ways {
            let Some(g) = h.b.ground_at(x, z, me[1] + c.get("step").or(0.3), 0.0) else { continue };
            if g < me[1] - 1.0 {
                continue;
            }
            let dd = js::hypot(x - me[0], z - me[2]);
            if best.is_none_or(|bb| dd < bb.0) {
                best = Some((dd, [x, g, z]));
            }
        }
        if let Some((_, p)) = best {
            let mut o = Val::obj();
            o.set("kind", "under".into());
            o.set("goal", Val::Arr(p.iter().map(|&x| Val::Num(x)).collect()));
            o.set("straight", true.into());
            o.set("say", Val::from(format!("out from under the {}", h.map.mechs[i].name)));
            return Some(o);
        }
    }
    None
}

fn obj(kv: Vec<(&str, Val)>) -> Val {
    let mut o = Val::obj();
    for (k, v) in kv {
        o.set(k, v);
    }
    o
}
fn pv3(p: [f64; 3]) -> Val {
    Val::Arr(p.iter().map(|&x| Val::Num(x)).collect())
}

/// `keep(kind, f)`: st.save kept SAVE_MS; the found (goal, straight, say).
fn keep(st: &mut Val, kind: &str, now: f64, f: &mut dyn FnMut() -> Option<([f64; 3], bool, String)>) -> Option<Val> {
    let s = st.get("save");
    if s.truthy() && s.get("kind").is(kind) && now - s.get("at").num() < SAVE_MS {
        return if s.get("goal").truthy() { Some(s.clone()) } else { None };
    }
    let g = f();
    let sv = obj(vec![
        ("kind", kind.into()),
        ("at", now.into()),
        ("goal", g.as_ref().map(|g| pv3(g.0)).unwrap_or(Val::Null)),
        ("straight", g.as_ref().map(|g| g.1).unwrap_or(false).into()),
        ("say", g.as_ref().map(|g| Val::from(g.2.as_str())).unwrap_or(Val::Null)),
    ]);
    st.set("save", sv.clone());
    if g.is_some() { Some(sv) } else { None }
}

fn save(h: &mut H, st: &mut Val, c: &Val, k: &Val, now: f64) -> Option<Val> {
    let me = p3(c.get("me"));
    if let Some(u) = out_of(h, me, c) {
        return Some(u);
    }
    let kf = c.get("kind");
    let how = |key: &str| if kf.truthy() && kf.get(key).truthy() { kf.get(key).str().unwrap_or("").to_string() } else { "save".to_string() };
    let (water_how, fire_how) = (how("water"), how("fire"));
    let breathes = !(kf.truthy() && matches!(kf.get("breathes"), Val::Bool(false)));
    if h.w.has_water() && water_how != "none" {
        let bed = h.b.ground_at(me[0], me[2], me[1] + 0.05, 0.0).unwrap_or(f64::NAN);
        let w = h.w.water_body(me, bed);
        if w.depth > 0.0 && (w.afloat || w.depth >= CHEST * 0.9 || w.under) {
            let walk = water_how == "walk";
            let s = {
                let cc = c.clone();
                keep(st, "water", now, &mut || {
                    let out = bank_out(h, me, w.level, &cc).or_else(|| {
                        if h.nav.is_some() {
                            nearest_by(h, &cc, 30.0, &mut |h, n| wet(h, n[0], n[1], n[2]).is_none_or(|w| w.depth < 0.5))
                        } else {
                            None
                        }
                    });
                    out.map(|o| (o, if walk { false } else { w.afloat }, if walk { "walks the bottom out" } else { "out of the water" }.to_string()))
                })
            };
            if walk {
                if let Some(s) = s {
                    return Some(obj(vec![("kind", "water".into()), ("goal", s.get("goal").clone()), ("straight", false.into()), ("run", false.into()), ("drop", Val::Null), ("shed", Val::Null), ("say", s.get("say").clone())]));
                }
            } else {
                let sinks = !w.afloat && (w.under || w.depth >= CHEST);
                let drop = if sinks && c.get("heavy").truthy() { c.get("heavy").get("hand").clone() } else { Val::Null };
                let shed_v = c.get("shed");
                let shed = if !drop.truthy() && sinks && matches!(shed_v, Val::Num(n) if n.trunc() == *n && n.is_finite()) { shed_v.clone() } else { Val::Null };
                if s.is_some() || drop.truthy() || !matches!(shed, Val::Null) {
                    let say = if drop.truthy() {
                        Val::from("puts down what sinks it")
                    } else if !matches!(shed, Val::Null) {
                        Val::from("sheds its armour")
                    } else {
                        s.as_ref().map(|s| s.get("say").clone()).unwrap_or(Val::Undef)
                    };
                    return Some(obj(vec![
                        ("kind", "water".into()),
                        ("goal", s.as_ref().map(|s| s.get("goal").clone()).unwrap_or(Val::Null)),
                        ("straight", s.as_ref().map(|s| s.get("straight").clone()).unwrap_or(false.into())),
                        ("run", true.into()),
                        ("drop", drop),
                        ("shed", shed),
                        ("say", say),
                    ]));
                }
            }
        }
    }
    let aflame = c.get("aflame").truthy();
    if aflame && fire_how == "walk" {
        let cc = c.clone();
        let s = keep(st, "fire", now, &mut || {
            if !h.w.by_fire(me[0], me[1], me[2]) {
                return None;
            }
            nearest_by(h, &cc, 12.0, &mut |h, n| !h.w.by_fire(n[0], n[1], n[2])).map(|o| (o, false, "walks off the fire, burning".to_string()))
        });
        if let Some(s) = s {
            return Some(obj(vec![("kind", "fire".into()), ("goal", s.get("goal").clone()), ("straight", s.get("straight").clone()), ("run", false.into()), ("say", s.get("say").clone())]));
        }
    }
    if aflame && fire_how == "save" {
        let cc = c.clone();
        let (douse_m, douse, leave) = (k.get("douseM").num(), k.get("douse").num(), k.get("leaveSmoke").num());
        let s = keep(st, "fire", now, &mut || {
            if let Some(w) = water_near(h, me, douse_m, douse) {
                return Some((w, true, "to the water, burning".to_string()));
            }
            if !h.w.by_fire(me[0], me[1], me[2]) {
                return None;
            }
            nearest_by(h, &cc, 12.0, &mut |h, n| !h.w.by_fire(n[0], n[1], n[2]) && !(h.w.has_fire() && h.w.smoke_at([n[0], n[1] + 1.6, n[2]]) >= leave)).map(|o| (o, false, "off the fire, burning".to_string()))
        });
        if let Some(s) = s {
            return Some(obj(vec![("kind", "fire".into()), ("goal", s.get("goal").clone()), ("straight", s.get("straight").clone()), ("run", true.into()), ("say", s.get("say").clone())]));
        }
        return Some(obj(vec![("kind", "fire".into()), ("goal", Val::Null), ("roll", true.into()), ("say", "lies down and rolls, burning".into())]));
    }
    let leave = k.get("leaveSmoke").num();
    if breathes && h.w.has_fire() && h.w.smoke_at([me[0], me[1] + 1.6, me[2]]) >= leave {
        let cc = c.clone();
        let s = keep(st, "smoke", now, &mut || {
            nearest_by(h, &cc, 30.0, &mut |h, n| h.w.smoke_at([n[0], n[1] + 1.6, n[2]]) < leave / 2.0 && !h.w.by_fire(n[0], n[1], n[2])).map(|o| (o, false, "out of the smoke".to_string()))
        });
        if let Some(s) = s {
            return Some(obj(vec![("kind", "smoke".into()), ("goal", s.get("goal").clone()), ("run", true.into()), ("say", s.get("say").clone())]));
        }
    }
    let on_ice = h.map.zones.iter().any(|zn| zn.kind == "thinIce" && inside(&zn.at, me[0], me[2]) && me[1] >= zn.y0 && me[1] <= zn.y1);
    if on_ice {
        let cc = c.clone();
        let s = keep(st, "ice", now, &mut || {
            let map = h.map;
            nearest_by(h, &cc, 10.0, &mut |_, n| !map.zones.iter().any(|zn| (zn.kind == "thinIce" || zn.kind == "ice") && inside(&grow(zn.at, 0.4, 0.4), n[0], n[2]) && n[1] >= zn.y0 && n[1] <= zn.y1)).map(|o| (o, false, "off the ice".to_string()))
        });
        if let Some(s) = s {
            return Some(obj(vec![("kind", "ice".into()), ("goal", s.get("goal").clone()), ("say", s.get("say").clone())]));
        }
    }
    st.set("save", Val::Null);
    None
}

// ---- chances ----

fn target(h: &H, i: f64) -> Option<[f64; 6]> {
    h.map.targets.iter().find(|t| t.0 == i).map(|t| t.1)
}
fn under(h: &H, i: f64, p: Option<[f64; 3]>) -> bool {
    let (Some(bx), Some(p)) = (target(h, i), p) else { return false };
    let at = mm_box(&bx);
    let a = if h.map.mechs[i as usize].kind == "slide" { grow(at, 0.1, 0.6) } else { grow(at, 0.25, 0.25) };
    inside(&a, p[0], p[2]) && p[1] < bx[1] / 1000.0 - 0.3
}
fn up(h: &mut H, i: usize) -> bool {
    let ids = h.map.mech_blocks[i].clone();
    if h.w.loose(i) || !blocks_there(h, &ids) {
        return false;
    }
    let d = &h.map.mechs[i];
    if d.kind == "slide" {
        let lo = js::min(d.lo, d.hi);
        return pose_of(h, i) > lo + 50.0 && !moving(h, i);
    }
    true
}
fn ids_of(v: &Val) -> Vec<usize> {
    v.items().iter().map(|x| x.num() as usize).collect()
}
/// The chances open now: (kind, mech, rope | lever)
fn open(h: &mut H, c: &Val) -> Vec<(&'static str, f64, Val)> {
    let mut out = Vec::new();
    let you = if c.get("you").truthy() { Some(p3(c.get("you"))) } else { None };
    let ropes = h.map.ropes.clone();
    for r in ropes.iter() {
        let m = r.get("mech").num();
        if c.get("edge").truthy() && blocks_there(h, &ids_of(r.get("blocks"))) && up(h, m as usize) && under(h, m, you) {
            out.push(("cut", m, r.clone()));
        }
    }
    let levers = h.map.levers.clone();
    for l in levers.iter() {
        let m = l.get("mech").num();
        if c.get("offer").truthy() && up(h, m as usize) && under(h, m, you) {
            out.push(("use", m, l.clone()));
        }
    }
    out
}
fn place_for(h: &mut H, kind: &str, mech: f64, thing: &Val, c: &Val, k: &Val) -> Option<Val> {
    h.nav.as_ref()?;
    let most = k.get("chanceM").num();
    let me = p3(c.get("me"));
    let bx: Vec<f64> = box6(thing.get("box")).iter().map(|x| x / 1000.0).collect();
    if kind == "cut" {
        let s = spot(
            h,
            me,
            most,
            max_drop(c),
            &mut |h, n, g| {
                let dx = js::max(js::max(bx[0] - n[0], 0.0), n[0] - bx[3]);
                let dz = js::max(js::max(bx[2] - n[2], 0.0), n[2] - bx[5]);
                let d = js::hypot(dx, dz);
                if d < 0.4 || d > 1.0 {
                    return f64::NEG_INFINITY;
                }
                let lo = js::max(bx[1], n[1] + 1.0);
                let hi = js::min(bx[4], n[1] + 1.6);
                if hi - lo < 0.15 || under(h, mech, Some(n)) {
                    return f64::NEG_INFINITY;
                }
                -g - 2.0 * (d - 0.7).abs()
            },
            8000.0,
        )?;
        let lo = js::max(bx[1], s.y + 1.0);
        let hi = js::min(bx[4], s.y + 1.6);
        return Some(obj(vec![
            ("x", s.x.into()),
            ("y", s.y.into()),
            ("z", s.z.into()),
            ("cost", s.cost.into()),
            ("aim", Val::pair((bx[0] + bx[3]) / 2.0, (bx[2] + bx[5]) / 2.0)),
            ("height", js::min(1.5, js::max(1.05, (lo + hi) / 2.0 - s.y + 0.1)).into()),
        ]));
    }
    let reach = h.mech_reach;
    let s = spot(
        h,
        me,
        most,
        max_drop(c),
        &mut |h, n, g| {
            let dx = js::max(js::max(bx[0] - n[0], 0.0), n[0] - bx[3]);
            let dy = js::max(js::max(bx[1] - (n[1] + 1.2), 0.0), n[1] + 1.2 - bx[4]);
            let dz = js::max(js::max(bx[2] - n[2], 0.0), n[2] - bx[5]);
            if js::hypot3(dx, dy, dz) > reach * 0.7 || under(h, mech, Some(n)) {
                return f64::NEG_INFINITY;
            }
            -g
        },
        8000.0,
    )?;
    Some(obj(vec![("x", s.x.into()), ("y", s.y.into()), ("z", s.z.into()), ("cost", s.cost.into()), ("aim", Val::pair((bx[0] + bx[3]) / 2.0, (bx[2] + bx[5]) / 2.0))]))
}
fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}

fn chance(h: &mut H, st: &mut Val, c: &Val, k: &Val, now: f64) -> Option<Val> {
    let done = |st: &mut Val, why: &str| {
        st.set("chance", Val::Null);
        st.set("next", (now + k.get("chanceMs").num()).into());
        let mut d = st.get("done").slice();
        if let Val::Arr(a) = &mut d {
            a.push(obj(vec![("why", why.into()), ("at", now.into())]));
        }
        st.set("done", d);
        None
    };
    let (me, you) = (p3(c.get("me")), p3(c.get("you")));
    let you_near = js::hypot(you[0] - me[0], you[2] - me[2]) <= c.get("reach").or(1.0) + 1.0 && (you[1] - me[1]).abs() < 1.5;
    if st.get("chance").truthy() {
        let ch = st.get("chance").clone();
        let still = open(h, c).into_iter().any(|o| ch.get("kind").is(o.0) && ch.get("mech").num() == o.1);
        if !still {
            let why = if ch.get("kind").is("cut") && !blocks_there(h, &ids_of(ch.get("rope").get("blocks"))) {
                "cut"
            } else if ch.get("used").truthy() {
                "used"
            } else {
                "closed"
            };
            return done(st, why);
        }
        if you_near {
            return done(st, "you came");
        }
        if now - ch.get("since").num() > ch.get("most").num() {
            return done(st, "too long");
        }
    } else {
        let mode = c.get("mode");
        if !k.get("chance").truthy() || now < st.get("next").num() || you_near || c.get("youDown").truthy() || !c.get("fighting").truthy() || mode.is("flee") || mode.is("helpless") {
            return None;
        }
        let list = open(h, c);
        if list.is_empty() {
            return None;
        }
        let mut best: Option<(&str, f64, Val, Val)> = None;
        for (kind, mech, thing) in list.iter() {
            let at = place_for(h, kind, *mech, thing, c, k);
            if let Some(at) = at {
                if best.as_ref().is_none_or(|b| at.get("cost").num() < b.3.get("cost").num()) {
                    best = Some((kind, *mech, thing.clone(), at));
                }
            }
        }
        let Some((kind, mech, thing, at)) = best else {
            st.set("next", (now + SPOT_MS).into());
            return None;
        };
        let most = 4000.0 + (at.get("cost").num() / 1.6) * 1000.0;
        st.set(
            "chance",
            obj(vec![
                ("kind", kind.into()),
                ("mech", mech.into()),
                (if kind == "cut" { "rope" } else { "lever" }, thing),
                ("at", at),
                ("since", now.into()),
                ("most", most.into()),
                ("tries", 0.0.into()),
                ("hold", 0.0.into()),
                ("swung", false.into()),
                ("used", false.into()),
            ]),
        );
    }
    let mut ch = st.get("chance").spread();
    let s = ch.get("at").clone();
    let (sx, sy, sz) = (s.get("x").num(), s.get("y").num(), s.get("z").num());
    let there = js::hypot(sx - me[0], sz - me[2]) < 0.3 && (sy - me[1]).abs() < 0.4;
    let aim = s.get("aim");
    let face = (me[0] - aim.n(0)).jatan2(me[2] - aim.n(1));
    let is_cut = ch.get("kind").is("cut");
    let mut out = obj(vec![
        ("goal", Val::pair(sx, sz)),
        ("goalY", sy.into()),
        ("face", if js::hypot(sx - me[0], sz - me[2]) < 1.5 { Val::Num(face) } else { Val::Undef }),
        ("attack", Val::Null),
        ("use", Val::Null),
        ("say", if is_cut { "the rope over you" } else { "the lever over your head" }.into()),
    ]);
    if !there {
        ch.set("hold", 0.0.into());
        st.set("chance", ch);
        return Some(out);
    }
    if is_cut {
        if c.get("swinging").truthy() {
            ch.set("swung", true.into());
            st.set("chance", ch);
            return Some(out);
        }
        if ch.get("swung").truthy() {
            ch.set("swung", false.into());
            let tries = ch.get("tries").num() + 1.0;
            ch.set("tries", tries.into());
            st.set("chance", ch.clone());
            if tries >= TRIES {
                return done(st, "missed");
            }
        }
        let yaw = c.get("yaw");
        let yw = if yaw.nullish() { face } else { yaw.num() };
        if wrap(face - yw).abs() < 0.2 {
            out.set("attack", obj(vec![("kind", "heavy".into()), ("height", s.get("height").clone()), ("holdMs", 0.0.into()), ("hand", c.get("edge").get("hand").clone()), ("target", "rope".into())]));
        }
        st.set("chance", ch);
        return Some(out);
    }
    let offer = if c.get("offer").truthy() { h.w.offer(me) } else { None };
    if offer.is_some_and(|u| u == ch.get("lever").get("use").num()) {
        let hold = ch.get("hold").num() + c.get("dt").or(0.0);
        ch.set("hold", hold.into());
        if hold >= HOLD_S && !ch.get("used").truthy() {
            ch.set("used", true.into());
            out.set("use", ch.get("lever").get("use").clone());
        }
    } else {
        ch.set("hold", 0.0.into());
    }
    st.set("chance", ch);
    Some(out)
}

/// `Hazard.decide(st, H, decision, ctx, k, now)`.
pub fn decide(h: &mut H, st: &mut Val, decision: &Val, c: &Val, k: &Val, now: f64) -> Val {
    let none = || obj(vec![("decision", decision.clone()), ("use", Val::Null), ("drop", Val::Null), ("say", Val::Null), ("kind", Val::Null)]);
    if !k.get("on").truthy() || !decision.truthy() {
        return none();
    }
    let me = p3(c.get("me"));
    if let Some(s) = save(h, st, c, k, now) {
        st.set("chance", Val::Null);
        st.set("wait", Val::Null);
        let g = s.get("goal").clone();
        let mut d = decision.spread();
        for (key, v) in [
            ("attack", Val::Null),
            ("dash", false.into()),
            ("dashIn", false.into()),
            ("run", s.get("run").truthy().into()),
            ("pace", Val::Undef),
            ("mode", decision.get("mode").clone()),
            ("roll", s.get("roll").truthy().into()),
        ] {
            d.set(key, v);
        }
        if g.truthy() {
            d.set("goal", Val::pair(g.n(0), g.n(2)));
            d.set("goalY", g.n(1).into());
            d.set("straight", s.get("straight").truthy().into());
            d.set("face", (me[0] - g.n(0)).jatan2(me[2] - g.n(2)).into());
        }
        let drop = if s.get("drop").truthy() { s.get("drop").clone() } else { Val::Null };
        let shed = if s.get("shed").nullish() { Val::Null } else { s.get("shed").clone() };
        return obj(vec![("decision", d), ("use", Val::Null), ("drop", drop), ("shed", shed), ("say", s.get("say").clone()), ("kind", s.get("kind").clone())]);
    }
    let mut d = decision.clone();
    let (mut say, mut kind, uses) = (Val::Null, Val::Null, Val::Null);
    if h.map.zones.iter().any(|zn| (zn.kind == "ice" || zn.kind == "thinIce") && inside(&zn.at, me[0], me[2]) && me[1] >= zn.y0 && me[1] <= zn.y1) {
        let mut o = d.spread();
        o.set("run", false.into());
        o.set("dash", false.into());
        o.set("dashIn", false.into());
        d = o;
    }
    let ch = if c.get("you").truthy() { chance(h, st, c, k, now) } else { None };
    if let Some(ch) = ch {
        let mut o = d.spread();
        o.set("goal", ch.get("goal").clone());
        o.set("goalY", ch.get("goalY").clone());
        o.set("attack", ch.get("attack").clone());
        o.set("run", false.into());
        o.set("dash", false.into());
        o.set("dashIn", false.into());
        o.set("take", Val::Null);
        if !ch.get("face").is_undef() {
            o.set("face", ch.get("face").clone());
        }
        return obj(vec![("decision", o), ("use", ch.get("use").clone()), ("drop", Val::Null), ("say", ch.get("say").clone()), ("kind", "chance".into())]);
    }
    let goal = d.get("goal").clone();
    // (ctx.nav: whether it has a map at all; one not yet grown finds nothing)
    if goal.truthy() && c.get("nav").truthy() {
        let gy0 = d.get("goalY");
        let gy = if gy0.finite() { gy0.num() } else { c.get("goalY").num() };
        let dg = if gy.is_finite() { danger(h, goal.n(0), gy, goal.n(1)) } else { 0.0 };
        let refuse = k.get("refuse").num();
        if dg > refuse {
            let w = st.get("wait").clone();
            if !w.truthy() || now - w.get("at").num() >= WAIT_MS || js::hypot(w.get("goal").n(0) - goal.n(0), w.get("goal").n(1) - goal.n(1)) > 1.0 {
                let (tx, tz) = (goal.n(0), goal.n(1));
                let sp = spot(h, me, 14.0, max_drop(c), &mut |h, n, g| if danger(h, n[0], n[1], n[2]) <= refuse / 2.0 { -js::hypot(n[0] - tx, n[2] - tz) - 0.1 * g } else { f64::NEG_INFINITY }, 8000.0);
                st.set("wait", obj(vec![("at", now.into()), ("goal", goal.slice()), ("spot", sp.map(|s| s.to_val()).unwrap_or(Val::Null))]));
            }
            let sp = st.get("wait").get("spot").clone();
            if sp.truthy() {
                let mut o = d.spread();
                o.set("goal", Val::pair(sp.get("x").num(), sp.get("z").num()));
                o.set("goalY", sp.get("y").clone());
                d = o;
                say = "waits out of the danger".into();
                kind = "wait".into();
            }
        } else {
            st.set("wait", Val::Null);
        }
    }
    obj(vec![("decision", d), ("use", uses), ("drop", Val::Null), ("say", say), ("kind", kind)])
}
