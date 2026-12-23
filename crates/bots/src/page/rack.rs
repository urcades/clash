//! rack.js, as far as the bots read it: the places' layout (on the place's
//! `rack` anchor's wall, the fire places at their anchors) and Rack.shown.

use std::collections::BTreeMap;

use crate::net::Held;
use crate::page::weapons::HoldMap;

/// A filled place within REACH (facing it) or an item within ITEM_REACH can be taken.
pub const REACH: f64 = 1.6;
pub const ITEM_REACH: f64 = 1.2;

pub const PER: i64 = 9;
pub const ROW: i64 = 2 * PER;
const BOWS: i64 = 2;
const SPACING: f64 = 0.6;
const HEIGHT: f64 = 1.2;
pub const FIRE_FIRST: i64 = 2 * ROW + BOWS;
const FIRE_ANCHORS: [&str; 10] = ["torch-keep-n", "torch-keep-e", "torch-undercroft", "torch-tower", "oil-1", "oil-2", "oil-3", "oil-4", "oil-5", "oil-6"];
const THIRD: i64 = 5;
pub const THIRD_FIRST: i64 = FIRE_FIRST + FIRE_ANCHORS.len() as i64;
pub const GUN_FIRST: i64 = THIRD_FIRST + 2 * THIRD;
const GUN_X: f64 = 6.5;
pub const GUNS: i64 = 6;
const GUN_STEP: f64 = 0.5;
const HURLS: i64 = 12;
const WALL_N: i64 = GUNS + 4 + HURLS;
pub const LONG_FIRST: i64 = GUN_FIRST + GUNS;
pub const XBOW_FIRST: i64 = LONG_FIRST + 2;
const LONG_GAP: f64 = 0.8;
pub const COUNT: i64 = GUN_FIRST + WALL_N;
const HEIGHT2: f64 = 1.75;
const ROW_SHIFT: f64 = PER as f64 * SPACING;
const HEIGHT3: f64 = 1.95;
const THIRD_SPACING: f64 = 0.43;
const THIRD_X: f64 = -(4.2 + ((THIRD - 1) as f64 / 2.0) * THIRD_SPACING);
const OUT: f64 = 0.08;
const BOW_X: f64 = ((PER - 1) as f64 / 2.0 + 2.0) * SPACING;

pub fn is_fire(place: i64) -> bool {
    (FIRE_FIRST..THIRD_FIRST).contains(&place)
}

pub fn is_gun(place: i64) -> bool {
    (GUN_FIRST..GUN_FIRST + GUNS).contains(&place)
}

/// One place: where its weapon hangs from (m) and the way it faces.
#[derive(Clone, Debug)]
pub struct Place {
    pub place: i64,
    pub pos: [f64; 3],
    pub yaw: f64,
    /// hung at the place's own `shop-<place>` anchor (rack.js's `shop`)
    pub shop: bool,
}

/// Rack.places() for the place's anchors (mm; none: the old room's).
pub fn places(anchors: Option<&[(String, [i64; 4])]>) -> Vec<Place> {
    let find = |name: &str| anchors.and_then(|a| a.iter().find(|(k, _)| k == name)).map(|(_, v)| *v);
    let wall_z = find("rack").map_or(-12.0, |a| a[2] as f64 / 1000.0);
    let first: Vec<Place> = (0..ROW)
        .map(|p| {
            if p < PER {
                Place { place: p, pos: [(p as f64 - (PER - 1) as f64 / 2.0) * SPACING, HEIGHT, wall_z + OUT], yaw: std::f64::consts::PI, shop: false }
            } else {
                Place { place: p, pos: [-(((p - PER) as f64) - (PER - 1) as f64 / 2.0) * SPACING, HEIGHT, -wall_z - OUT], yaw: 0.0, shop: false }
            }
        })
        .collect();
    let mut out = first.clone();
    for f in &first {
        out.push(Place { place: ROW + f.place, pos: [f.pos[0] + if f.place < PER { ROW_SHIFT } else { -ROW_SHIFT }, HEIGHT2, f.pos[2]], yaw: f.yaw, shop: false });
    }
    out.push(Place { place: 2 * ROW, pos: [-BOW_X, HEIGHT2, wall_z + OUT], yaw: std::f64::consts::PI, shop: false });
    out.push(Place { place: 2 * ROW + 1, pos: [BOW_X, HEIGHT2, -wall_z - OUT], yaw: 0.0, shop: false });
    for (i, name) in FIRE_ANCHORS.iter().enumerate() {
        let a = find(name);
        out.push(Place {
            place: FIRE_FIRST + i as i64,
            pos: a.map_or([1000.0, -1000.0, 1000.0], |a| [a[0] as f64 / 1000.0, a[1] as f64 / 1000.0, a[2] as f64 / 1000.0]),
            yaw: a.map_or(0.0, |a| a[3] as f64 / 1000.0),
            shop: false,
        });
    }
    for i in 0..2 * THIRD {
        let q = i % THIRD;
        let x = THIRD_X + (q as f64 - (THIRD - 1) as f64 / 2.0) * THIRD_SPACING;
        out.push(if i < THIRD {
            Place { place: THIRD_FIRST + i, pos: [x, HEIGHT3, wall_z + OUT], yaw: std::f64::consts::PI, shop: false }
        } else {
            Place { place: THIRD_FIRST + i, pos: [-x, HEIGHT3, -wall_z - OUT], yaw: 0.0, shop: false }
        });
    }
    for i in 0..WALL_N {
        let x = GUN_X
            + (i / 2) as f64 * GUN_STEP
            + if i >= GUNS { LONG_GAP } else { 0.0 }
            + if i >= GUNS + 2 { 0.5 } else { 0.0 }
            + if i >= GUNS + 4 { 0.5 } else { 0.0 };
        out.push(if i % 2 == 1 {
            Place { place: GUN_FIRST + i, pos: [x, HEIGHT, -wall_z - OUT], yaw: 0.0, shop: false }
        } else {
            Place { place: GUN_FIRST + i, pos: [-x, HEIGHT, wall_z + OUT], yaw: std::f64::consts::PI, shop: false }
        });
    }
    // (rack.js's `shopped`: a place with `shop-<place>` anchors hangs those
    // places there, the way they face, and the rest nowhere)
    if shop_mode(anchors) {
        for p in &mut out {
            if let Some(a) = find(&format!("shop-{}", p.place)) {
                *p = Place { place: p.place, pos: [a[0] as f64 / 1000.0, a[1] as f64 / 1000.0, a[2] as f64 / 1000.0], yaw: a[3] as f64 / 1000.0, shop: true };
            } else if !(is_fire(p.place) && find(FIRE_ANCHORS[(p.place - FIRE_FIRST) as usize]).is_some()) {
                p.pos = [1000.0, -1000.0, 1000.0];
            }
        }
    }
    out
}

/// Rack.shopMode(): whether the place hangs its weapons on `shop-` anchors
/// (no rack wall to keep off).
pub fn shop_mode(anchors: Option<&[(String, [i64; 4])]>) -> bool {
    anchors.is_some_and(|a| a.iter().any(|(k, _)| k.starts_with("shop-")))
}

/// Rack.shown: the filled places whose item nobody holds, in layout order:
/// (place, weapon, item).
pub fn shown<'a>(places: &[Place], rack: &'a BTreeMap<i64, Option<Held>>, holds: &HoldMap) -> Vec<(i64, &'a str, i64)> {
    let held: std::collections::BTreeSet<i64> = holds.values().map(|h| h.item).collect();
    let mut out = vec![];
    for p in places {
        if let Some(Some(r)) = rack.get(&p.place) {
            if let Some(w) = r.weapon.as_deref() {
                if !w.is_empty() && !held.contains(&r.item) {
                    out.push((p.place, w, r.item));
                }
            }
        }
    }
    out
}

fn on_wall(place: i64) -> bool {
    (GUN_FIRST..GUN_FIRST + WALL_N).contains(&place)
}
fn is_third(place: i64) -> bool {
    (THIRD_FIRST..THIRD_FIRST + 2 * THIRD).contains(&place)
}
/// Which rack `place` is on (0 the player's, 1 the clone's).
pub fn rack_of(place: i64) -> i64 {
    if on_wall(place) {
        (place - GUN_FIRST) % 2
    } else if is_third(place) {
        i64::from(place - THIRD_FIRST >= THIRD)
    } else if place >= FIRE_FIRST {
        0
    } else if place >= 2 * ROW {
        place - 2 * ROW
    } else {
        i64::from(place % ROW >= PER)
    }
}
/// The rack walls' z: the player's then the clone's.
pub fn wall_z(anchors: Option<&[(String, [i64; 4])]>) -> f64 {
    anchors.and_then(|a| a.iter().find(|(k, _)| k == "rack")).map_or(-12.0, |(_, a)| a[2] as f64 / 1000.0)
}
/// Rack.stand(place, keep): where a body stands `keep` m off the wall in front of `place`, [x, z].
pub fn stand(places: &[Place], wall: f64, place: i64, keep: f64) -> Option<[f64; 2]> {
    let p = places.get(usize::try_from(place).ok()?)?;
    if p.shop {
        return Some([p.pos[0] - p.yaw.sin() * keep, p.pos[2] - p.yaw.cos() * keep]);
    }
    let (w, inward) = if rack_of(place) == 1 { (-wall, -1.0) } else { (wall, 1.0) };
    Some([p.pos[0], w + inward * keep])
}
