//! gun.js's logic (and the bits of bow.js the guns and the minds read):
//! the gun held, its rounds, recoil, heat and cone. Line for line; the
//! drawing (pose, debris) left out.

use std::collections::{BTreeMap, HashMap};

use clash_core::js;
use clash_core::val::Val;

use super::weapons::{Arms, HoldMap};
use crate::net::{Arrow, Held};

pub const FIRST: i64 = 1 << 23;
pub const ROUND_DRAG: f64 = 0.25;
pub const ASIDE: f64 = 0.25;
pub const SETTLE_MS: f64 = 260.0;
pub const TWO_HANDS: f64 = 0.55;

/// `num(v, or)`: Number(v) when finite.
pub fn num(v: Option<f64>, or: f64) -> f64 {
    v.filter(|x| x.is_finite()).unwrap_or(or)
}

/// The tuning values (×1000, as the frame has them), by key.
pub type Values = HashMap<String, f64>;

#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub reload_ms: f64,
}
pub fn knobs(v: &Values) -> Knobs {
    Knobs { reload_ms: num(v.get("gun.reload_ms").copied(), 2_000_000.0) / 1000.0 }
}

/// The gun in a body's hands: { item, weapon, hand, row }.
#[derive(Debug, Clone)]
pub struct GunHeld {
    pub item: i64,
    pub weapon: String,
    pub hand: i64,
    pub row: Val,
}
/// Gun.both: the guns a body holds, the right hand's first (two: a
/// one-handed gun in each hand).
pub fn both(holds: &HoldMap, arms: Option<&Arms>, body: i64) -> Vec<GunHeld> {
    let mut out: Vec<GunHeld> = Vec::new();
    let Some(arms) = arms else { return out };
    for hand in [1, 0] {
        let Some(h) = holds.get(&(body, hand)) else { continue };
        let Some(w) = h.weapon.as_deref() else { continue };
        if let Some(row) = arms.gun(w)
            && out.first().is_none_or(|g| g.item != h.item)
        {
            out.push(GunHeld { item: h.item, weapon: w.to_string(), hand, row: row.clone() });
        }
    }
    out
}
pub fn held(holds: &HoldMap, arms: Option<&Arms>, body: i64) -> Option<GunHeld> {
    both(holds, arms, body).into_iter().next()
}

/// Gun.twoNew: which of two guns a bot fired last, is reloading and last
/// reloaded, and whether it goes on to the other's reload.
#[derive(Debug, Clone, Copy, Default)]
pub struct Two {
    pub last: Option<i64>,
    pub loading: Option<i64>,
    pub done: Option<i64>,
    pub refill: bool,
}
/// Gun.pick: which of its guns (`n`: each one's item, its loaded rounds and
/// its spare ones) a bot uses now, its place among them.
pub fn pick(two: &mut Two, n: &[(i64, usize, usize)]) -> usize {
    if n.len() < 2 {
        return 0;
    }
    if let Some(k) = n.iter().position(|g| Some(g.0) == two.loading) {
        return k;
    }
    if two.refill {
        if let Some(k) = n.iter().position(|g| g.1 == 0 && g.2 > 0 && Some(g.0) != two.done) {
            return k;
        }
        two.refill = false;
    }
    n.iter().position(|g| g.1 > 0 && Some(g.0) != two.last).or_else(|| n.iter().position(|g| g.1 > 0)).or_else(|| n.iter().position(|g| g.2 > 0)).unwrap_or(0)
}
/// Gun.picked: its reload line's step (0 begun, 1 done, 2 stopped).
pub fn picked(two: &mut Two, step: u8, item: i64) {
    two.loading = (step == 0).then_some(item);
    match step {
        0 => two.refill = true,
        1 => two.done = Some(item),
        _ => two.refill = false,
    }
}
/// gunHands: how many hands hold it.
pub fn hands(holds: &HoldMap, body: i64, g: &GunHeld) -> u8 {
    match holds.get(&(body, 1 - g.hand)) {
        Some(o) if o.item == g.item => 2,
        _ => 1,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Round {
    pub round: i64,
    pub slot: i64,
}
#[derive(Debug, Clone, Default)]
pub struct Rounds {
    pub loaded: Vec<Round>,
    pub spare: Vec<Round>,
    /// (magazine item, rounds in it), the fullest first
    pub mags: Vec<(i64, i64)>,
}
pub fn rounds(arrows: &BTreeMap<i64, Arrow>, gun: i64, mag: i64, mags: &[i64]) -> Rounds {
    let mut r = Rounds::default();
    let mut in_mag: Vec<(i64, i64)> = mags.iter().map(|m| (*m, 0)).collect();
    // (a Map keyed by item: a repeated item kept once, at its first place)
    let mut seen = std::collections::HashSet::new();
    in_mag.retain(|(m, _)| seen.insert(*m));
    for (round, a) in arrows {
        let Arrow::Quiver { bow, slot } = a else { continue };
        if let Some(e) = in_mag.iter_mut().find(|(m, _)| m == bow) {
            e.1 += 1;
            r.spare.push(Round { round: *round, slot: mag + 1000 + slot });
            continue;
        }
        if *bow != gun {
            continue;
        }
        if *slot < mag { &mut r.loaded } else { &mut r.spare }.push(Round { round: *round, slot: *slot });
    }
    r.loaded.sort_by_key(|q| q.slot);
    r.spare.sort_by_key(|q| q.slot);
    in_mag.sort_by(|a, b| b.1.cmp(&a.1));
    r.mags = in_mag;
    r
}
pub fn mag_of(weapon: &str) -> Option<&'static str> {
    match weapon {
        "pistol" => Some("pistol-mag"),
        "rifle" => Some("rifle-mag"),
        "carbine" => Some("carbine-mag"),
        _ => None,
    }
}
pub fn can_reload(r: &Rounds, mag: i64) -> bool {
    (r.loaded.len() as i64) < mag && !r.spare.is_empty()
}
pub fn round_kg(arms: Option<&Arms>, round: &Val) -> f64 {
    let g = match (arms, round.str()) {
        (Some(a), Some(name)) => a.weapons.get(name).get("weight_g").num(),
        _ => f64::NAN,
    };
    if g > 0.0 { g / 1000.0 } else { 0.008 }
}
pub fn drag_per_m(bk: &BowKnobs, kg: f64) -> f64 {
    bow_drag_per_m(bk, kg) * ROUND_DRAG
}
pub fn leaving(dir: [f64; 3], speed_ms: f64, body: Option<[f64; 3]>) -> [f64; 3] {
    let v = body.unwrap_or([0.0; 3]);
    let l = js::hypot3(v[0], v[1], v[2]);
    let most = 8.0;
    let k = if l > most { most / l } else { 1.0 };
    [dir[0] * speed_ms + v[0] * k, dir[1] * speed_ms + v[1] * k, dir[2] * speed_ms + v[2] * k]
}

/// A body's recoil and heat (Gun.recoilNew, with the heat cone's).
#[derive(Debug, Clone, Copy)]
pub struct Recoil {
    pub up: f64,
    pub aside: f64,
    pub at: f64,
    pub side: f64,
    pub heat: Option<f64>,
    pub heat_at: Option<f64>,
}
pub fn recoil_new() -> Recoil {
    Recoil { up: 0.0, aside: 0.0, at: f64::NEG_INFINITY, side: 1.0, heat: None, heat_at: None }
}
pub fn settle_ms(muscle_pm: f64, hands: u8) -> f64 {
    SETTLE_MS * (1000.0 / js::max(100.0, muscle_pm)) * if hands >= 2 { TWO_HANDS } else { 1.0 }
}
pub fn shot(st: &mut Recoil, row: &Val, muscle_pm: f64, hands: u8, now: f64) -> (f64, f64) {
    let kick = row.get("kick_mrad").num();
    let k = ((if kick.is_nan() { 0.0 } else { kick }) / 1000.0) * (1000.0 / js::max(100.0, muscle_pm)) * if hands >= 2 { TWO_HANDS } else { 1.0 };
    st.side = -st.side;
    let d = (k, k * ASIDE * st.side);
    st.up += d.0;
    st.aside += d.1;
    st.at = now;
    d
}
pub fn settle(st: &mut Recoil, muscle_pm: f64, hands: u8, dt: f64) {
    let t = settle_ms(muscle_pm, hands);
    let f = js::min(1.0, js::max(0.0, dt) / js::max(1.0, t / 3.0));
    let d = (-st.up * f, -st.aside * f);
    st.up += d.0;
    st.aside += d.1;
}
pub fn kick_at(st: &Recoil, now: f64, muscle_pm: f64, hands: u8) -> f64 {
    let u = (now - st.at) / settle_ms(muscle_pm, hands);
    if !(u >= 0.0) || u >= 1.0 {
        return 0.0;
    }
    if u < 0.12 { u / 0.12 } else { 1.0 - (u - 0.12) / 0.88 }
}
pub fn auto(row: &Val) -> bool {
    row.get("auto").truthy()
}
pub fn reload_ms(row: &Val, loaded: usize, spare: usize, knob_ms: f64) -> f64 {
    let per = row.get("round_ms").num();
    if !(per > 0.0) {
        // (modern guns: a gun's own reload, else the knob's)
        let own = row.get("reload_ms").num();
        return if own > 0.0 { own } else { knob_ms };
    }
    let p = row.get("pellets").num();
    let pel = js::max(1.0, if p.is_nan() || p == 0.0 { 1.0 } else { p });
    let mag = row.get("mag").num();
    let mag = if mag.is_nan() { 0.0 } else { mag };
    per * js::max(1.0, (js::min(spare as f64, js::max(0.0, mag - loaded as f64)) / pel).ceil())
}

pub const COOL_RAD_S: f64 = 0.08;
pub const MOVE_RAD: f64 = 0.006;
pub const AIMED: f64 = 0.35;
pub const ONE_HAND: f64 = 1.3;
fn rown(row: &Val, k: &str, or: f64) -> f64 {
    let v = row.get(k).num();
    if v.is_finite() { v } else { or }
}
pub fn heat_now(st: &Recoil, now: f64) -> f64 {
    let h = st.heat.filter(|h| !h.is_nan()).unwrap_or(0.0);
    let at = st.heat_at.filter(|a| a.is_finite()).unwrap_or(now);
    js::max(0.0, h - COOL_RAD_S * js::max(0.0, now - at) / 1000.0)
}
pub fn cone(st: &Recoil, row: &Val, vel: [f64; 3], hands: u8, aimed: f64, now: f64) -> f64 {
    let speed = js::hypot(vel[0], vel[2]);
    let base = rown(row, "spread_mrad", 0.0) / 1000.0;
    let c = (base + heat_now(st, now) + MOVE_RAD * speed) * if hands >= 2 || !row.get("auto").truthy() { 1.0 } else { ONE_HAND };
    // (modern guns: a row's own aimed cone, the sniper's scope)
    let at = if rown(row, "aimed_pm", 0.0) > 0.0 { rown(row, "aimed_pm", 0.0) / 1000.0 } else { AIMED };
    c * (1.0 - (1.0 - at) * js::max(0.0, js::min(1.0, if aimed.is_nan() { 0.0 } else { aimed })))
}
pub fn heat(st: &mut Recoil, row: &Val, now: f64) {
    let most = rown(row, "bloom_most_mrad", 0.0) / 1000.0;
    st.heat = Some(js::min(most, heat_now(st, now) + rown(row, "bloom_mrad", 0.0) / 1000.0));
    st.heat_at = Some(now);
}
pub fn scatter(dir: [f64; 3], rad: f64, rng: &mut dyn FnMut() -> f64) -> [f64; 3] {
    if !(rad > 0.0) {
        return dir;
    }
    let r = rad * rng().sqrt();
    let a = 2.0 * std::f64::consts::PI * rng();
    let up = if dir[1].abs() < 0.99 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
    let cx = |p: [f64; 3], q: [f64; 3]| [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    let nz = |w: [f64; 3]| {
        let l = js::hypot3(w[0], w[1], w[2]);
        let l = if l == 0.0 || l.is_nan() { 1.0 } else { l };
        [w[0] / l, w[1] / l, w[2] / l]
    };
    let s = nz(cx(dir, up));
    let u = nz(cx(s, dir));
    let (x, y) = (js::tan(r) * js::cos(a), js::tan(r) * js::sin(a));
    nz([dir[0] + s[0] * x + u[0] * y, dir[1] + s[1] * x + u[1] * y, dir[2] + s[2] * x + u[2] * y])
}

// ---- bow.js ----

pub const REF_KG: f64 = 0.064;

#[derive(Debug, Clone, Copy)]
pub struct BowKnobs {
    pub draw_ms: f64,
    pub draw_min_ms: f64,
    pub reach_pm: f64,
    pub nock_ms: f64,
    pub least_pm: f64,
    pub stick_voxels: f64,
    pub drag_pm: f64,
    pub hold_wind: f64,
    pub mark: bool,
    pub streak_m: f64,
    pub streak_ms: f64,
    pub letdown_ms: f64,
    pub recoil_ms: f64,
    pub tremble_ms: f64,
}
pub fn bow_knobs(v: &Values) -> BowKnobs {
    let g = |k: &str, d: f64| num(v.get(k).copied(), d);
    BowKnobs {
        draw_ms: g("shot.draw_ms", 900_000.0) / 1000.0,
        draw_min_ms: g("shot.draw_min_ms", 500_000.0) / 1000.0,
        reach_pm: g("shot.reach_pm", 700.0),
        nock_ms: g("shot.nock_ms", 600_000.0) / 1000.0,
        least_pm: g("shot.least_pm", 250.0),
        stick_voxels: g("shot.stick_voxels", 2000.0) / 1000.0,
        drag_pm: g("shot.drag_pm", 1270.0),
        hold_wind: g("shot.hold_wind", 40_000.0) / 1000.0,
        mark: g("shot.mark", 1000.0) > 0.0,
        streak_m: g("shot.streak_mm", 400_000.0) / 1e6,
        streak_ms: g("shot.streak_ms", 40_000.0) / 1000.0,
        letdown_ms: g("shot.letdown_ms", 400_000.0) / 1000.0,
        recoil_ms: g("shot.recoil_ms", 250_000.0) / 1000.0,
        tremble_ms: g("shot.tremble_ms", 2_000_000.0) / 1000.0,
    }
}
impl BowKnobs {
    /// The record as the minds take it (bowK).
    pub fn to_val(&self) -> Val {
        crate::rec! {
            "drawMs" => self.draw_ms, "drawMinMs" => self.draw_min_ms, "reachPm" => self.reach_pm, "nockMs" => self.nock_ms, "leastPm" => self.least_pm,
            "stickVoxels" => self.stick_voxels, "dragPm" => self.drag_pm, "holdWind" => self.hold_wind, "mark" => self.mark, "streakM" => self.streak_m,
            "streakMs" => self.streak_ms, "letdownMs" => self.letdown_ms, "recoilMs" => self.recoil_ms, "trembleMs" => self.tremble_ms,
        }
    }
}
pub fn bow_drag_per_m(k: &BowKnobs, kg: f64) -> f64 {
    (js::max(0.0, k.drag_pm) / 1e6) * (REF_KG / js::max(1e-3, kg))
}
pub fn mass_kg(arms: Option<&Arms>) -> f64 {
    let g = arms.map_or(f64::NAN, |a| a.weapons.get("arrow").get("weight_g").num());
    if g > 0.0 { g / 1000.0 } else { REF_KG }
}
/// Bow.held: a bow in both hands: (item, weapon, row).
pub fn bow_held(holds: &HoldMap, arms: Option<&Arms>, body: i64) -> Option<(i64, String, Val)> {
    let (l, r) = (holds.get(&(body, 0))?, holds.get(&(body, 1))?);
    let w = r.weapon.as_deref().filter(|w| !w.is_empty())?;
    if l.item != r.item {
        return None;
    }
    let row = arms?.bows.get(w);
    row.truthy().then(|| (r.item, w.to_string(), row.clone()))
}
pub fn spans(row: &Val) -> bool {
    row.get("span_ms").num() > 0.0
}
/// Bow.carried: the bow it carries (in a hand, on its back, stowed).
pub fn bow_carried(holds: &HoldMap, stowed: &BTreeMap<i64, Held>, arms: Option<&Arms>, body: i64, backs: Option<&BTreeMap<i64, Held>>) -> Option<i64> {
    let is_bow = |h: &Held| h.weapon.as_deref().is_some_and(|w| !w.is_empty() && arms.is_some_and(|a| a.bows.get(w).truthy()));
    for k in [(body, 1), (body, 0)] {
        if let Some(h) = holds.get(&k).filter(|h| is_bow(h)) {
            return Some(h.item);
        }
    }
    if let Some(b) = backs.and_then(|b| b.get(&body)).filter(|h| is_bow(h)) {
        return Some(b.item);
    }
    stowed.get(&body).filter(|h| is_bow(h)).map(|h| h.item)
}
/// Bow.quiver: its arrows by slot.
pub fn quiver(arrows: &BTreeMap<i64, Arrow>, bow: i64) -> Vec<(i64, i64)> {
    let mut out: Vec<(i64, i64)> = arrows
        .iter()
        .filter_map(|(id, a)| match a {
            Arrow::Quiver { bow: b, slot } if *b == bow => Some((*id, *slot)),
            _ => None,
        })
        .collect();
    out.sort_by_key(|x| x.1);
    out
}
/// Bow.changeOver.
pub fn change_over(holds: &HoldMap, stowed: &BTreeMap<i64, Held>, backs: Option<&BTreeMap<i64, Held>>, arms: Option<&Arms>, body: i64, left: bool) -> Option<String> {
    let h = if left { 0 } else { 1 };
    let in_hand = holds.get(&(body, h));
    let who = if body == 1 { String::new() } else { format!("{body} ") };
    if bow_held(holds, arms, body).is_some() {
        return Some(format!("stow {who}{}", if holds.contains_key(&(body, 1)) { 1 } else { h }));
    }
    if !backs.is_some_and(|b| b.contains_key(&body)) {
        return None;
    }
    if in_hand.is_some() {
        return Some(format!("stow {who}{h}"));
    }
    if holds.contains_key(&(body, 1 - h)) {
        return Some(format!("stow {who}{}", 1 - h));
    }
    if !stowed.contains_key(&body) {
        return Some(format!("draw {who}{h}"));
    }
    None
}
