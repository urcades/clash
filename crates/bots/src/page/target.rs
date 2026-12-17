//! Target (game/client/target.js): which body a bot fights. Line for line.

use super::jsx;
use clash_core::js;
use std::f64::consts::PI;

pub const FIGHT_M: f64 = 3.0;
pub const FIGHT_DEG: f64 = 60.0;
/// (Crippling) A body down counts this share of its distance.
pub const WEAK_PULL: f64 = 0.4;

#[derive(Debug, Clone)]
pub struct Target {
    pub id: Option<i64>,
    pub since: f64,
    pub hurt_by: Option<i64>,
    pub hurt_at: f64,
    pub crowd: i64,
    pub switches: i64,
}

pub fn create() -> Target {
    Target { id: None, since: f64::NEG_INFINITY, hurt_by: None, hurt_at: f64::NEG_INFINITY, crowd: 0, switches: 0 }
}

#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub hold_ms: f64,
    pub hurt_ms: f64,
    pub crowd: f64,
}

/// knobs(values): `value(key)` the tuning value (None: not there).
pub fn knobs(value: impl Fn(&str) -> Option<f64>) -> Knobs {
    let v = |key: &str, d: f64| value(key).filter(|x| x.is_finite()).map_or(d, |x| x / 1000.0);
    Knobs { hold_ms: v("clone.target_hold_ms", 4000.0), hurt_ms: v("clone.target_hurt_ms", 3000.0), crowd: v("clone.target_crowd", 2.0) }
}

pub fn hurt(t: &mut Target, by: i64, now: f64) {
    t.hurt_by = Some(by);
    t.hurt_at = now;
}

/// A body as Target weighs it. `target`: None for undefined (a puppet:
/// its facing tells), Some(None) for a bot with no foe.
#[derive(Debug, Clone, Copy)]
pub struct Body {
    pub id: i64,
    pub pos: [f64; 3],
    pub yaw: f64,
    pub alive: bool,
    pub target: Option<Option<i64>>,
    /// (Crippling) Down, crawling or dragging itself: sought out.
    pub weak: bool,
}

fn flat(a: [f64; 3], b: [f64; 3]) -> f64 {
    js::hypot(a[0] - b[0], a[2] - b[2])
}

/// How many of `bodies` (not `me`) fight `o` (its id and place).
pub fn fighting(o_id: i64, o_pos: [f64; 3], bodies: &[Body], me: i64) -> i64 {
    let mut n = 0;
    for b in bodies {
        if b.id == o_id || b.id == me || !b.alive || flat(b.pos, o_pos) > FIGHT_M {
            continue;
        }
        if let Some(Some(t)) = b.target {
            if t == o_id {
                n += 1;
            }
            continue;
        }
        if !b.yaw.is_finite() {
            continue;
        }
        let (dx, dz) = (o_pos[0] - b.pos[0], o_pos[2] - b.pos[2]);
        let d = jsx::or1(js::hypot(dx, dz));
        let cos = (-js::sin(b.yaw) * dx - js::cos(b.yaw) * dz) / d;
        if cos >= js::cos(FIGHT_DEG * PI / 180.0) {
            n += 1;
        }
    }
    n
}

pub fn choose(t: &mut Target, me_id: i64, me_pos: [f64; 3], bodies: &[Body], now: f64, k: &Knobs, mut sees: impl FnMut(&Body) -> bool) -> Option<i64> {
    let alive: Vec<&Body> = bodies.iter().filter(|b| b.id != me_id && b.alive).collect();
    let by_id = |id: i64| alive.iter().find(|b| b.id == id).copied();
    let pick = |t: &mut Target, id: i64| {
        if Some(id) != t.id {
            t.id = Some(id);
            t.since = now;
            t.switches += 1;
        }
        t.crowd = by_id(id).map_or(0, |o| fighting(o.id, o.pos, bodies, me_id));
        Some(id)
    };
    if let Some(h) = t.hurt_by {
        if now - t.hurt_at <= k.hurt_ms && by_id(h).is_some() {
            return pick(t, h);
        }
    }
    if let Some(id) = t.id {
        if by_id(id).is_some() && now - t.since < k.hold_ms {
            return pick(t, id);
        }
    }
    if alive.is_empty() {
        t.id = None;
        t.crowd = 0;
        return None;
    }
    let mut near: Vec<(&Body, f64)> = alive.iter().map(|b| (*b, flat(b.pos, me_pos) * if b.weak { WEAK_PULL } else { 1.0 })).collect();
    near.sort_by(|a, b| jsx::compare(a.1 - b.1));
    let seen: Vec<&(&Body, f64)> = near.iter().filter(|e| sees(e.0)).collect();
    let open = seen.iter().find(|e| (fighting(e.0.id, e.0.pos, bodies, me_id) as f64) < k.crowd);
    let id = open.map(|e| e.0.id).or_else(|| seen.first().map(|e| e.0.id)).unwrap_or(near[0].0.id);
    pick(t, id)
}

pub fn crowded(t: &Target, k: &Knobs) -> bool {
    t.crowd as f64 >= k.crowd
}
