//! The clever clone's reading of a blow against the player
//! (`game/client/blade.js`): the parts its gear needs so far, line for
//! line: what a guard really covers (COVER, `guarded`), and whether a blow
//! gets through the armour over a part (`stuffOf`, `through`).

use crate::blade_data::{Cover, COVER, COVER_LEVELS};
use crate::val::Val;

/// m: a blade this near a spot meets it.
pub const HIT: f64 = 0.12;
/// m: the spot a blow is judged at, this much nearer than the body's middle.
pub const DEPTH: f64 = 0.1;

const COVER_STEP: f64 = 0.05;
const SHIELD_WIDE: f64 = 0.35;
const LIGHT_PLATE: i32 = 3;
const HEAVY_PLATE: i32 = 4;

/// A weapon's head (its last zone's contact; `headOf`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Head {
    Edged,
    Blunt,
    Piercing,
    /// any other contact (or none)
    Other,
}

/// `/stab|thrust|lunge|plunge|jab-/`.
pub fn is_thrust(v: &str) -> bool {
    ["stab", "thrust", "lunge", "plunge", "jab-"].iter().any(|p| v.contains(p))
}
/// `/jab$|straight|hook-left|hammer|cross/`.
fn is_punch(v: &str) -> bool {
    v.ends_with("jab") || ["straight", "hook-left", "hammer", "cross"].iter().any(|p| v.contains(p))
}
/// `blowClass`: 0 cut, 1 sweep, 2 backhand, 3 thrust (COVER's order).
pub fn blow_class(v: &str) -> usize {
    if v.contains("sweep") {
        1
    } else if v.contains("backhand") {
        2
    } else if is_thrust(v) || is_punch(v) {
        3
    } else {
        0
    }
}

/// `armourOn(knobs)`.
pub fn armour_on(knobs: &Val) -> bool {
    knobs.truthy() && knobs.get("armour").num() > 0.0
}

/// `x | 0`.
pub fn int32(x: f64) -> i32 {
    if !x.is_finite() {
        return 0;
    }
    (x.trunc().rem_euclid(4294967296.0) as u32) as i32
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stuff {
    Plate,
    Mail,
    Cloth,
    None,
}
/// `stuffOf(suit, piece)`.
pub fn stuff_of(suit: i32, piece: i32) -> Stuff {
    let arm_or_body = piece <= 7;
    let leg = (10..=13).contains(&piece);
    if suit == LIGHT_PLATE || suit == HEAVY_PLATE {
        return Stuff::Plate;
    }
    if suit == 2 && arm_or_body {
        return Stuff::Mail;
    }
    if (suit == 1 || suit == 2) && (arm_or_body || leg) {
        return Stuff::Cloth;
    }
    Stuff::None
}

/// `PART_PIECE[part]`.
fn part_piece(part: &str) -> Option<i32> {
    Some(match part {
        "head" => 0,
        "neck" => 1,
        "torso" | "chest" | "back" => 2,
        "hips" => 3,
        "left-arm" => 4,
        "right-arm" => 5,
        "left-forearm" => 6,
        "right-forearm" => 7,
        "left-hand" | "left-fingers" => 8,
        "right-hand" | "right-fingers" => 9,
        "left-leg" => 10,
        "right-leg" => 11,
        "left-knee" | "left-shin" => 12,
        "right-knee" | "right-shin" => 13,
        "left-foot" => 14,
        "right-foot" => 15,
        "left-elbow" => 4,
        "right-elbow" => 5,
        "left-armpit" | "right-armpit" => 2,
        "left-knee-back" => 10,
        "right-knee-back" => 11,
        _ => return None,
    })
}
const GAP_PARTS: [&str; 6] = ["left-elbow", "right-elbow", "left-armpit", "right-armpit", "left-knee-back", "right-knee-back"];

/// `worn(suit)`: a list with any piece on.
pub fn worn(suit: &Val) -> bool {
    matches!(suit.inner(), Val::Arr(_)) && suit.items().iter().any(|x| x.num() > 0.0)
}

/// `through(row, variant, suit, part, muscle)`: whether a blow of a
/// weapon whose head is `head` gets through the piece over `part`.
pub fn through(head: Head, variant: &str, suit: &Val, part: &str, muscle: f64) -> bool {
    if !worn(suit) {
        return true;
    }
    let piece = part_piece(part).unwrap_or(2);
    let on = int32(suit.n(piece as usize));
    let stuff = stuff_of(on, piece);
    let thrust = is_thrust(variant);
    if stuff == Stuff::None || stuff == Stuff::Cloth {
        return true;
    }
    if head == Head::Blunt {
        return true;
    }
    if GAP_PARTS.contains(&part) && stuff == Stuff::Plate && thrust {
        return true;
    }
    if stuff == Stuff::Mail {
        return thrust || head == Head::Piercing;
    }
    let lance = match on {
        LIGHT_PLATE => 2000.0,
        HEAVY_PLATE => 4000.0,
        _ => f64::INFINITY,
    };
    if head == Head::Piercing && thrust && muscle >= lance {
        return true;
    }
    if part == "head" && on == LIGHT_PLATE {
        return true;
    }
    part == "neck" && thrust
}

fn cover(name: &str) -> Option<&'static Cover> {
    COVER.iter().find(|(n, _)| *n == name).map(|(_, c)| c)
}
/// `coverOf(s)`.
fn cover_of(s: &Val) -> &'static Cover {
    if s.get("shield").truthy() {
        return s.get("plate").str().and_then(cover).or_else(|| cover("round-shield")).unwrap();
    }
    if s.get("family").is("blade") && s.get("hand").is("left") {
        return cover("blade|left").unwrap();
    }
    if let Some(c) = s.get("family").str().and_then(cover) {
        return c;
    }
    if s.get("bare").truthy() { cover("fists") } else { cover("blade") }.unwrap()
}
/// `levelIndex(s)`.
fn level_index(s: &Val) -> usize {
    let aim = s.get("aim");
    let l = if aim.finite() {
        aim.num()
    } else {
        match s.get("guard").str() {
            Some("low") => -1.0,
            Some("high") => 1.0,
            _ => 0.0,
        }
    };
    let mut best = 0;
    for i in 1..COVER_LEVELS.len() {
        if (COVER_LEVELS[i] - l).abs() < (COVER_LEVELS[best] - l).abs() {
            best = i;
        }
    }
    best
}
/// `guarded(s, f, side, variant)`: whether a target (fraction `f` of the
/// height, `side` m) lies behind the guard `s` holds against a blow of
/// `variant` (None: against every class).
pub fn guarded(s: &Val, f: f64, side: f64, variant: Option<&str>) -> bool {
    if !s.get("guard").truthy() || s.get("turned").truthy() {
        return false;
    }
    let shield = s.get("shield");
    if shield.truthy() && !(if shield.is("right") { side > -SHIELD_WIDE } else { side < SHIELD_WIDE }) {
        return false;
    }
    let rows = cover_of(s);
    let i = level_index(s);
    let h = f * 1.8;
    let half = COVER_STEP / 2.0;
    let covered = |c: usize| rows[c][i].iter().any(|[lo, hi]| h >= lo - half && h < hi + half);
    match variant {
        Some(v) => covered(blow_class(v)),
        None => (0..4).all(covered),
    }
}
