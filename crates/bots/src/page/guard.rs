//! guard.js: a body's raised guard, its line to the server, knocked open
//! and parried. Line for line (its drawing's parts, posed/raised/drawn,
//! left out).

use clash_core::js;

use super::weapons::{self, Arms, HoldMap};

pub const LEVEL_RAD: f64 = 0.6;
pub const SIDE_RAD: f64 = 0.6;
pub const MID: f64 = 1.1;
pub const SPAN: f64 = 0.55;
pub const RAISE_MS: f64 = 120.0;
pub const TAP_MS: f64 = 400.0;
pub const GAP_MS: f64 = 125.0;
pub const WINDOW_MS: f64 = 1000.0;
pub const RETRY_MS: f64 = 300.0;
pub const OPEN_M: f64 = 0.6;
pub const OPEN_EASE_MS: f64 = 150.0;
pub const PARRIED_M: f64 = 0.8;
pub const PRESS_MS: f64 = 250.0;
pub const WIDE_BACK: f64 = 0.4;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Push {
    pub x: f64,
    pub z: f64,
    pub at: f64,
    pub ms: Option<f64>,
}

/// `holding`: undefined until first told, then the key it holds by.
#[derive(Debug, Clone, PartialEq)]
pub enum Holding {
    Unknown,
    Key(Option<String>),
}

#[derive(Debug, Clone)]
pub struct Guard {
    pub body: i64,
    pub up: bool,
    pub u0: f64,
    pub t0: f64,
    pub raise_ms: f64,
    pub now: f64,
    pub told: bool,
    pub offer: Option<bool>,
    pub offer_at: f64,
    pub last_at: f64,
    pub relower: bool,
    pub hold_until: f64,
    pub holding: Holding,
    pub again: f64,
    pub push: Option<Push>,
    pub open_at: f64,
    pub open_until: f64,
    pub open_dir: Option<[f64; 3]>,
    pub open_m: f64,
    pub test_at: f64,
    pub test_down: bool,
    pub key_down: bool,
    pub key_at: f64,
    pub key_up: f64,
    pub spent: bool,
    pub offer_press: bool,
}

const NI: f64 = f64::NEG_INFINITY;

pub fn create(body: i64) -> Guard {
    Guard {
        body, up: false, u0: 0.0, t0: 0.0, raise_ms: RAISE_MS, now: 0.0,
        told: false, offer: None, offer_at: 0.0, last_at: NI, relower: false, hold_until: NI, holding: Holding::Unknown, again: NI,
        push: None, open_at: NI, open_until: NI, open_dir: None, open_m: OPEN_M, test_at: NI, test_down: false,
        key_down: false, key_at: NI, key_up: NI, spent: true, offer_press: false,
    }
}
pub fn reset(g: &mut Guard) {
    let down = g.key_down;
    *g = create(g.body);
    g.key_down = down;
}

fn clamp1(x: f64) -> f64 {
    if x < -1.0 { -1.0 } else if x > 1.0 { 1.0 } else { x }
}
fn unit(v: [f64; 3]) -> Option<[f64; 3]> {
    let n = js::hypot3(v[0], v[1], v[2]);
    (n > 0.0).then(|| [v[0] / n, v[1] / n, v[2] / n])
}

/// Guard.aim: { level, side } (`hover_centre_y` the hover's centre's height, overhead).
pub fn aim(over: bool, pitch: f64, look_yaw: f64, hover_centre_y: Option<f64>, feet: f64) -> (f64, f64) {
    let or0 = |v: f64| if v.is_nan() || v == 0.0 { 0.0 } else { v };
    let mut level = 0.0;
    if !over {
        level = clamp1(or0(pitch) / LEVEL_RAD);
    } else if let Some(y) = hover_centre_y {
        level = clamp1((y - or0(feet) - MID) / SPAN);
    }
    (level, clamp1(or0(look_yaw) / SIDE_RAD))
}

pub fn opened(g: &Guard, now: f64) -> bool {
    now < g.open_until
}

pub struct Wants {
    pub held: bool,
    pub swinging: bool,
    pub pressed: bool,
    pub locked: bool,
    pub crumpled: bool,
}
pub fn wants(g: &Guard, w: &Wants, now: f64) -> bool {
    w.held && !w.swinging && !w.pressed && !w.locked && !w.crumpled && !opened(g, now)
}

fn linear(g: &Guard, now: f64) -> f64 {
    if !(g.raise_ms > 0.0) {
        return if g.up { 1.0 } else { 0.0 };
    }
    let u = if g.up { g.u0 + (now - g.t0) / g.raise_ms } else { g.u0 - (now - g.t0) / g.raise_ms };
    if u <= 0.0 { 0.0 } else if u >= 1.0 { 1.0 } else { u }
}
fn turn(g: &mut Guard, up: bool, now: f64) {
    if up == g.up {
        return;
    }
    g.u0 = linear(g, now);
    g.t0 = now;
    g.up = up;
}

pub fn weight(g: &mut Guard, now: f64, raise_ms: f64) -> f64 {
    if raise_ms.is_finite() {
        g.raise_ms = js::max(0.0, raise_ms);
    }
    let u = linear(g, now);
    u * u * (3.0 - 2.0 * u)
}

pub fn holding(g: &mut Guard, key: Option<String>, now: f64) -> bool {
    if g.holding == Holding::Unknown {
        g.holding = Holding::Key(key);
        return false;
    }
    if g.holding == Holding::Key(key.clone()) {
        return false;
    }
    g.holding = Holding::Key(key);
    if g.told || g.offer.is_some() {
        g.relower = true;
        spend(g);
    }
    g.u0 = 0.0;
    g.t0 = now;
    true
}

pub fn key(g: &mut Guard, down: bool, now: f64) -> bool {
    if down && !g.key_down {
        g.key_at = now;
        g.spent = false;
    }
    if !down && g.key_down {
        g.key_up = now;
    }
    g.key_down = down;
    down
}
fn spend(g: &mut Guard) {
    g.spent = true;
}

/// The line to say this frame (`guard <body> 0|1|2`), or None.
pub fn step(g: &mut Guard, wants: bool, now: f64) -> Option<String> {
    g.now = now;
    turn(g, wants && now >= g.hold_until, now);
    if g.relower && !g.told {
        g.relower = false;
    }
    let want = if g.relower { false } else { g.up };
    let unsure = g.again > NI;
    if unsure {
        spend(g);
    }
    if unsure && now < g.again {
        g.offer = None;
        return None;
    }
    if want == g.told && !unsure {
        g.offer = None;
        return None;
    }
    if now - g.last_at < GAP_MS {
        g.offer = None;
        return None;
    }
    g.offer = Some(want);
    g.offer_at = now;
    g.offer_press = want && !g.spent && now - g.key_at <= PRESS_MS;
    Some(format!("guard {} {}", g.body, if want { if g.offer_press { 2 } else { 1 } } else { 0 }))
}
pub fn sent(g: &mut Guard) {
    let Some(offer) = g.offer else { return };
    g.told = offer;
    g.last_at = g.offer_at;
    if offer {
        spend(g);
    }
    g.offer = None;
    g.offer_press = false;
    g.again = NI;
    if !g.told {
        g.relower = false;
    }
}

pub fn hit(g: &mut Guard, push_mm: f64, open_ms: f64, dir: [f64; 3], now: f64, open_dir: [f64; 3]) {
    let h = js::hypot(dir[0], dir[2]);
    let m = (if push_mm.is_nan() { 0.0 } else { push_mm }) / 1000.0;
    g.push = (h > 0.0 && m > 0.0).then(|| Push { x: (dir[0] / h) * m, z: (dir[2] / h) * m, at: now, ms: None });
    if open_ms > 0.0 {
        g.open_at = now;
        g.open_until = now + open_ms;
        g.open_dir = unit(open_dir);
        g.open_m = OPEN_M;
        put_down(g, now);
    }
}
pub fn put_down(g: &mut Guard, now: f64) {
    turn(g, false, now);
    g.told = false;
    g.offer = None;
    g.relower = false;
    spend(g);
}

pub fn parried(g: &mut Guard, back_mm: f64, open_ms: f64, away: Option<[f64; 3]>, now: f64, wide: Option<[f64; 3]>, back_ms: f64) {
    let h = away.map_or(0.0, |a| js::hypot(a[0], a[2]));
    let m = (if back_mm.is_nan() { 0.0 } else { back_mm }) / 1000.0;
    g.push = match away {
        Some(a) if h > 0.0 && m > 0.0 => Some(Push { x: (a[0] / h) * m, z: (a[2] / h) * m, at: now, ms: Some(js::max(0.0, if back_ms.is_nan() { 0.0 } else { back_ms })) }),
        _ => None,
    };
    if open_ms > 0.0 {
        if !(g.open_until > now) {
            g.open_at = now;
        }
        g.open_until = js::max(g.open_until, now + open_ms);
        g.open_dir = wide.and_then(unit);
        g.open_m = PARRIED_M;
    }
    put_down(g, now);
}

pub fn wide(forward: Option<[f64; 3]>, left: bool) -> Option<[f64; 3]> {
    let f = forward?;
    let fl = js::hypot(f[0], f[2]);
    if !(fl > 0.0) {
        return None;
    }
    let (fx, fz) = (f[0] / fl, f[2] / fl);
    let s = if left { -1.0 } else { 1.0 };
    let (x, z) = (-fz * s - WIDE_BACK * fx, fx * s - WIDE_BACK * fz);
    let n = js::hypot(x, z);
    Some([x / n, 0.0, z / n])
}

pub fn push_step(g: &mut Guard, prev: f64, now: f64, ms: f64) -> [f64; 2] {
    let Some(p) = g.push else { return [0.0, 0.0] };
    let ms = p.ms.filter(|m| m.is_finite()).unwrap_or(ms);
    let f = |t: f64| {
        if !(ms > 0.0) {
            return if t >= p.at { 1.0 } else { 0.0 };
        }
        let e = (t - p.at) / ms;
        if e <= 0.0 { 0.0 } else if e >= 1.0 { 1.0 } else { 1.0 - (1.0 - e) * (1.0 - e) }
    };
    let (a, b) = (f(prev), f(now));
    if a >= 1.0 {
        g.push = None;
        return [0.0, 0.0];
    }
    let k = b - a;
    [p.x * k, p.z * k]
}

pub fn raise_ms(base_ms: f64, weight_g: Option<f64>, raise_g: Option<f64>) -> f64 {
    let w = weight_g.unwrap_or(0.0);
    let r = raise_g.unwrap_or(0.0);
    if !(r > 0.0) || !(w > r) { base_ms } else { (base_ms * w) / r }
}
pub fn walk_pm(weight_g: Option<f64>, walk_g: Option<f64>) -> f64 {
    let w = weight_g.unwrap_or(0.0);
    let k = walk_g.unwrap_or(0.0);
    if !(k > 0.0) || !(w > k) { 1000.0 } else { ((1000.0 * k) / w).floor() }
}

pub fn test_key(g: &mut Guard, down: bool, now: f64) -> bool {
    if down && !g.test_down {
        g.test_at = now;
    }
    g.test_down = down;
    down || now - g.test_at < TAP_MS
}

pub fn struck(g: &mut Guard) {
    spend(g);
    if !g.told {
        return;
    }
    g.told = false;
    g.offer = None;
    g.relower = false;
}

/// heldWeight: the item's grams in its grip's row (None: unknown).
pub fn held_weight(arms: Option<&Arms>, e: &weapons::Item) -> Option<f64> {
    let a = arms?;
    let two = format!("{}-{}h", e.weapon, e.grip);
    let id = if a.weapons.get(&two).truthy() { two } else { e.weapon.clone() };
    weapons::weight(a, &id)
}
pub fn lowers(hands: &[bool], left: Option<bool>, worn: bool, two: bool) -> bool {
    hands.is_empty() || worn || two || left.is_none() || hands.contains(&left.unwrap())
}
pub fn swing_lowers(arms: Option<&Arms>, holds: &HoldMap, body: i64, left: Option<bool>, worn: bool) -> bool {
    let hs = hands(arms, holds, body);
    let two = weapons::items(holds, body, arms).iter().any(|e| e.grip >= 2 && hs.contains(&e.left));
    lowers(&hs, left, worn, two)
}
pub fn grams(arms: Option<&Arms>, holds: &HoldMap, body: i64) -> Option<f64> {
    let hs = hands(arms, holds, body);
    let mut most: Option<f64> = None;
    for e in weapons::items(holds, body, arms) {
        if !hs.contains(&e.left) {
            continue;
        }
        if let Some(g) = held_weight(arms, &e) {
            if most.is_none_or(|m| g > m) {
                most = Some(g);
            }
        }
    }
    most
}
fn heaviest_hand(arms: Option<&Arms>, holds: &HoldMap, body: i64) -> Option<bool> {
    let mut best = None;
    let mut most = f64::NEG_INFINITY;
    for e in weapons::items(holds, body, arms) {
        let w = held_weight(arms, &e).unwrap_or(-1.0);
        if w > most || (w == most && !e.left) {
            best = Some(e.left);
            most = w;
        }
    }
    best
}
/// The hands whose items guard (each `left`): every plated one, else the heaviest's.
pub fn hands(arms: Option<&Arms>, holds: &HoldMap, body: i64) -> Vec<bool> {
    let items = weapons::items(holds, body, arms);
    let plated: Vec<bool> = [true, false]
        .into_iter()
        .filter(|&h| items.iter().any(|e| e.left == h && arms.and_then(|a| a.row(&e.weapon)).is_some_and(super::view::plated)))
        .collect();
    if !plated.is_empty() {
        return plated;
    }
    heaviest_hand(arms, holds, body).into_iter().collect()
}
