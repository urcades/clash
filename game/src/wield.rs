//! Where a body's held weapons are, from its pose: the browser's
//! `Attack.blade` (`game/client/attack.js`), ported so the server can place
//! the weapon a struck body holds from the pose a strike already carries.
//!
//! A weapon is held through the palm (`PALM`, in the hand bone's frame)
//! along `GRIP`, a fixed direction tilted 15° from the hand's +z toward its
//! +y; its base (where the business end starts) is `grip_mm` ahead of the
//! palm, its tip `length_mm` further on. In the left hand the frame is the
//! left hand bone's, which is the right's mirror image (rig.rs's joint
//! sign), so the grip direction keeps its numbers and only the palm's
//! offset is mirrored. The spear's base is the palm itself (its butt is
//! behind the hand), and the two-handed spear always stays in the right
//! hand's frame. The fists (a weapon with a soft zone: the gloves) are
//! `length_mm` along the hand from its wrist toward the knuckles.
//!
//! Positions are world millimetres, rounded to whole mm; the maths is f64
//! and nothing here is stored.

use crate::anatomy::{LEFT_HAND, RIGHT_HAND};
use crate::bodies;
use crate::pose::Pose;
use crate::rig::{self, BONES};
use crate::schema::{ArenaWrite, BodyId, Contact, Plate, Weapon};

/// The middle of the palm, mm in the right hand bone's frame.
const PALM: [f64; 3] = [-20.0, -45.0, -10.0];
/// The middle of the palm, mm in the left hand bone's frame.
const PALM_L: [f64; 3] = [20.0, -45.0, -10.0];
/// From the middle of the palm (`PALM`) to the hand's surface on the
/// side its shield plate is on (the right hand bone's −x, the left's +x),
/// mm: the hand's half thickness, its voxels' outermost centres (40) and
/// half a voxel (10); the same on the other side. A pose figure (stage
/// 3D-3).
const HAND_HALF_MM: f64 = 50.0;
/// From that surface of the hand to a shield plate's middle plane, mm
/// (stage 3D-3): a pose figure.
const PLATE_GAP_MM: f64 = 30.0;
/// From the middle of the palm to a shield plate's middle plane, mm.
const PLATE_OFF_MM: f64 = HAND_HALF_MM + PLATE_GAP_MM;
/// The grip's tilt from the hand's +z toward its +y, degrees.
const GRIP_TILT_DEG: f64 = 15.0;

/// One of a body's two hands.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hand {
    Left,
    Right,
}

impl Hand {
    /// The hand of a `holds` key (`bodies::LEFT` or `bodies::RIGHT`).
    pub fn of(hand: u8) -> Hand {
        if hand == bodies::LEFT {
            Hand::Left
        } else {
            Hand::Right
        }
    }
}

/// A weapon in a hand: its shape row (for the grip it is held in),
/// `grip` the hands on it (1 or 2; 1 for each worn glove). A two-handed
/// hold names the right hand.
#[derive(Clone, Copy, Debug)]
pub struct Held<'a> {
    pub hand: Hand,
    pub weapon: &'a Weapon,
    pub grip: u8,
}

/// [`Held`] owning its weapon row, as [`held_by`] reads it, with the
/// item's weapon name (`name`, the key of its attacks; the shape row may
/// be another).
#[derive(Clone, Debug, PartialEq)]
pub struct Holding {
    pub hand: Hand,
    pub weapon: Weapon,
    pub grip: u8,
    pub name: String,
}

impl Holding {
    pub fn held(&self) -> Held<'_> {
        Held {
            hand: self.hand,
            weapon: &self.weapon,
            grip: self.grip,
        }
    }
}

/// A held weapon placed in the world: the segment from `base` to `tip`
/// (mm), and along it the weapon's zones as (from_mm, to_mm,
/// half_thickness_mm) measured from `base`. `hands` is how many hands hold
/// it (a glove: 1). The handle between the palm and `base` is not part of
/// it. A shield (stage 3D-3) has `plate`: what a blow meets of it is the
/// plate only, and its `base`–`tip` (the outline's low and high ends on
/// its middle line) is its own striking line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Solid {
    pub base: [i32; 3],
    pub tip: [i32; 3],
    pub zones: Vec<(i32, i32, i32)>,
    pub hands: u8,
    pub plate: Option<PlateAt>,
}

/// A shield's plate placed in the world (stage 3D-3): its outline's
/// corners on the plate's middle plane, world mm, in the outline's order;
/// `half_mm` half its thickness.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlateAt {
    pub corners: Vec<[i32; 3]>,
    pub half_mm: i32,
}

/// Each held weapon of a body posed `pose` (used as given: clamp it
/// first), one solid per entry of `held`. Nothing held gives none.
pub fn solids(pose: &Pose, held: &[Held<'_>]) -> Vec<Solid> {
    if held.is_empty() {
        return Vec::new();
    }
    let bones = rig::matrices(pose);
    held.iter()
        .map(|h| {
            let (base, tip, plate) = match h.weapon.plate() {
                Some(p) => plate_at(&bones, p, h.hand),
                None => {
                    let (base, tip) = blade(&bones, h.weapon, h.hand);
                    (base, tip, None)
                }
            };
            Solid {
                base: base.map(|v| v.round() as i32),
                tip: tip.map(|v| v.round() as i32),
                zones: h
                    .weapon
                    .zones
                    .iter()
                    .map(|z| (z.from_mm, z.to_mm, z.half_thickness_mm))
                    .collect(),
                hands: if is_fists(h.weapon) { 1 } else { h.grip },
                plate,
            }
        })
        .collect()
}

/// What `body` holds, read with this transaction's writes: each held item
/// once, in its grip (`bodies::grip_of`) and its shape row for that grip
/// (`arms::grip_shape`, falling back to the weapon's own row), at the hand
/// whose `holds` row names it (a two-handed hold: the right); a worn
/// item (the gloves) once per hand that wears it, in grip 1. Left hand
/// first. An item or weapon with no row is skipped.
pub fn held_by(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<Holding>> {
    let mut out = Vec::new();
    let mut seen = Vec::new();
    for hand in [bodies::LEFT, bodies::RIGHT] {
        let Some(item) = tx.holds.get(&(body, hand))? else {
            continue;
        };
        let Some(row) = tx.items.get(&item)? else {
            continue;
        };
        let Some(weapon) = tx.weapons.get(&row.weapon)? else {
            continue;
        };
        if crate::rack::is_worn(&weapon) {
            out.push(Holding {
                hand: Hand::of(hand),
                weapon,
                grip: 1,
                name: row.weapon.clone(),
            });
            continue;
        }
        if seen.contains(&item) {
            continue;
        }
        seen.push(item);
        let grip = bodies::grip_of(tx, body, item)?;
        let default = bodies::default_grip(Some(&weapon));
        let weapon = if grip == default {
            weapon
        } else {
            let shape = crate::arms::grip_shape(&row.weapon, grip, default);
            tx.weapons.get(&shape)?.unwrap_or(weapon)
        };
        out.push(Holding {
            hand: if grip >= 2 {
                Hand::Right
            } else {
                Hand::of(hand)
            },
            weapon,
            grip,
            name: row.weapon.clone(),
        });
    }
    Ok(out)
}

/// The fists' rule applies (`style` "fists"): a soft zone.
fn is_fists(weapon: &Weapon) -> bool {
    weapon.zones.iter().any(|z| z.soft)
}

/// The two-handed spear's row (`style` "spear"): two hands and a pointed
/// last zone.
fn is_spear(weapon: &Weapon) -> bool {
    weapon.hands == 2 && weapon.zones.last().is_some_and(|z| z.pointed)
}

/// The one-handed spear's row (`style` "spear1"): one hand and a pointed,
/// piercing last zone.
fn is_spear1(weapon: &Weapon) -> bool {
    weapon.hands == 1
        && weapon
            .zones
            .last()
            .is_some_and(|z| z.pointed && z.contact == Contact::Piercing)
}

/// How far ahead of the palm (mm, along the grip) the base is: the spear's
/// is the palm itself, any other weapon's `grip_mm` ahead.
fn base_ahead(weapon: &Weapon) -> f64 {
    if is_spear(weapon) || is_spear1(weapon) {
        0.0
    } else {
        f64::from(weapon.grip_mm)
    }
}

/// Where the palm holds `weapon`, mm from its base as its parts are
/// measured (stage 3D-2): `-grip_mm` for most weapons, 0 for the two spear
/// rows ([`base_ahead`]); for a shield (stage 3D-3), whose base is its
/// outline's low end, `hold.along − low end`.
pub fn palm_mm(weapon: &Weapon) -> i32 {
    if let Some(p) = weapon.plate() {
        return p.hold[1] - along_ends(p).0;
    }
    -(base_ahead(weapon) as i32)
}

/// The outline's low and high ends along (0 and 0 for no outline).
fn along_ends(p: &Plate) -> (i32, i32) {
    let along = p.outline.iter().map(|q| q[1]);
    (along.clone().min().unwrap_or(0), along.max().unwrap_or(0))
}

/// Whether an outline is a plate: three points or more, wound
/// counter-clockwise (across, along) with an area (twice the signed
/// area, by the shoelace, above 0).
fn has_area(outline: &[[i32; 2]]) -> bool {
    if outline.len() < 3 {
        return false;
    }
    let twice: i64 = (0..outline.len())
        .map(|i| {
            let (a, b) = (outline[i], outline[(i + 1) % outline.len()]);
            i64::from(a[0]) * i64::from(b[1]) - i64::from(b[0]) * i64::from(a[1])
        })
        .sum();
    twice > 0
}

/// A shield's plate held in `hand`, for the bone matrices `bones`: its
/// base and tip (the outline's points (0, low end) and (0, high end)) and
/// its corners. In the hand bone's frame, `g` the grip direction
/// [`blade`] uses, `e` the hand's +y made square to `g` (toward the
/// elbow), `n` the right hand's −x or the left's +x (ruling S5: away
/// from the body in the standing pose): the point (a, l) is at `palm + (a − hold.across) e + (l −
/// hold.along) g + PLATE_OFF_MM n`. An outline that is not a plate
/// ([`has_area`]) gives no corners.
fn plate_at(
    bones: &[[f32; 16]; BONES],
    plate: &Plate,
    hand: Hand,
) -> ([f64; 3], [f64; 3], Option<PlateAt>) {
    let col = |m: &[f32; 16], c: usize| -> [f64; 3] { [0, 1, 2].map(|r| f64::from(m[4 * c + r])) };
    let left = hand == Hand::Left;
    let m = &bones[usize::from(if left { LEFT_HAND } else { RIGHT_HAND })];
    let (x, y, z, origin) = (col(m, 0), col(m, 1), col(m, 2), col(m, 3));
    let axis = |v: [f64; 3]| [0, 1, 2].map(|r| x[r] * v[0] + y[r] * v[1] + z[r] * v[2]);
    let unit = |v: [f64; 3]| {
        let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        if l > 0.0 { v.map(|c| c / l) } else { v }
    };
    let tilt = GRIP_TILT_DEG.to_radians();
    let g = unit(axis([0.0, tilt.sin(), tilt.cos()]));
    // the hand's +y less its part along g
    let e = unit(axis([0.0, tilt.cos(), -tilt.sin()]));
    let c = [
        e[1] * g[2] - e[2] * g[1],
        e[2] * g[0] - e[0] * g[2],
        e[0] * g[1] - e[1] * g[0],
    ];
    let side = if left { 1.0 } else { -1.0 };
    let n = if (c[0] * x[0] + c[1] * x[1] + c[2] * x[2]) * side >= 0.0 {
        c
    } else {
        c.map(|v| -v)
    };
    let palm = axis(if left { PALM_L } else { PALM });
    let [ha, hl] = plate.hold.map(f64::from);
    let at = |a: f64, l: f64| {
        [0, 1, 2]
            .map(|r| origin[r] + palm[r] + (a - ha) * e[r] + (l - hl) * g[r] + PLATE_OFF_MM * n[r])
    };
    let (low, high) = along_ends(plate);
    let placed = has_area(&plate.outline).then(|| PlateAt {
        corners: plate
            .outline
            .iter()
            .map(|q| at(f64::from(q[0]), f64::from(q[1])).map(|v| v.round() as i32))
            .collect(),
        half_mm: plate.half_thickness_mm,
    });
    (at(0.0, f64::from(low)), at(0.0, f64::from(high)), placed)
}

/// `Attack.blade`: the weapon's base and tip in world mm for the bone
/// matrices `bones`, held in `hand`.
fn blade(bones: &[[f32; 16]; BONES], weapon: &Weapon, hand: Hand) -> ([f64; 3], [f64; 3]) {
    let col = |m: &[f32; 16], c: usize| -> [f64; 3] { [0, 1, 2].map(|r| f64::from(m[4 * c + r])) };
    let len = f64::from(weapon.length_mm);
    if is_fists(weapon) {
        let m = &bones[usize::from(if hand == Hand::Left {
            LEFT_HAND
        } else {
            RIGHT_HAND
        })];
        let (base, y) = (col(m, 3), col(m, 1));
        let tip = [0, 1, 2].map(|r| base[r] - y[r] * len);
        return (base, tip);
    }
    let left = hand == Hand::Left && !is_spear(weapon);
    let m = &bones[usize::from(if left { LEFT_HAND } else { RIGHT_HAND })];
    let (x, y, z, origin) = (col(m, 0), col(m, 1), col(m, 2), col(m, 3));
    let axis = |v: [f64; 3]| [0, 1, 2].map(|r| x[r] * v[0] + y[r] * v[1] + z[r] * v[2]);
    let tilt = GRIP_TILT_DEG.to_radians();
    // GRIP_L has the same numbers as GRIP (it has no x part to mirror)
    let d = axis([0.0, tilt.sin(), tilt.cos()]);
    let palm = axis(if left { PALM_L } else { PALM });
    let at = |mm: f64| [0, 1, 2].map(|r| origin[r] + palm[r] + d[r] * mm);
    let from = base_ahead(weapon);
    (at(from), at(from + len))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, LEFT, PLAYER, RIGHT};
    use crate::pose::parse_pose;
    use crate::schema::{self, Arena, ItemId, Place};
    use crate::{arms, rig};
    use fold3::schema::Db;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    fn weapon(db: &Db<Arena>, name: &str) -> Weapon {
        db.read(|r| r.weapons.get(&name.to_string()))
            .unwrap()
            .unwrap_or_else(|| panic!("no weapon row {name}"))
    }

    // spawn items: 1 the player's broadsword, 5 the spear, 7 the gloves
    const SWORD: ItemId = 1;
    const SPEAR: ItemId = 5;
    const GLOVES: ItemId = 7;

    /// The player's holds after `arrange` (the spawn sword is put on its
    /// rack place first, so the player starts empty-handed).
    fn holding(db: &Db<Arena>, arrange: impl Fn(&mut ArenaWrite<'_>)) -> Vec<Holding> {
        db.write(|tx| {
            bodies::move_item(tx, SWORD, Place::Rack(0))?;
            arrange(tx);
            held_by(tx, PLAYER)
        })
        .unwrap()
    }

    /// A pose with both arms raised apart, away from the origin and turned,
    /// so the hands are far from each other and from any default.
    fn posed() -> Pose {
        let mut p = Pose::rest([700, 0, -1200], 1300);
        let at = |key: &str| rig::first_dof(key).unwrap();
        p.angles_cdeg[at("upper-left-arm")] = 6000;
        p.angles_cdeg[at("upper-right-arm")] = 9000;
        p.angles_cdeg[at("lower-right-arm")] = 4000;
        p.clamped()
    }

    struct Entry {
        name: String,
        pose: Vec<i64>,
        weapon: String,
        hand: Hand,
        grip: u8,
        base: [i32; 3],
        tip: [i32; 3],
    }

    /// game/tests/fixtures/blades.json, one entry per line (written by
    /// game/client/tools/record-blades.mjs).
    fn fixture() -> Vec<Entry> {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/blades.json");
        let text = std::fs::read_to_string(&path).unwrap();
        let after = |line: &str, key: &str| -> String {
            let at = line
                .find(&format!("\"{key}\":"))
                .unwrap_or_else(|| panic!("{key}"));
            line[at + key.len() + 3..].to_string()
        };
        let ints = |line: &str, key: &str| -> Vec<i64> {
            let rest = after(line, key);
            let inner = &rest[1..rest.find(']').unwrap()];
            inner.split(',').map(|v| v.parse().unwrap()).collect()
        };
        let string = |line: &str, key: &str| -> String {
            let rest = after(line, key);
            rest[1..].split('"').next().unwrap().to_string()
        };
        let three = |v: Vec<i64>| -> [i32; 3] { [v[0] as i32, v[1] as i32, v[2] as i32] };
        text.lines()
            .filter(|l| l.starts_with('{'))
            .map(|l| Entry {
                name: string(l, "name"),
                pose: ints(l, "pose"),
                weapon: string(l, "weapon"),
                hand: if string(l, "hand") == "left" {
                    Hand::Left
                } else {
                    Hand::Right
                },
                grip: after(l, "grip")
                    .split([',', '}'])
                    .next()
                    .unwrap()
                    .parse()
                    .unwrap(),
                base: three(ints(l, "base")),
                tip: three(ints(l, "tip")),
            })
            .collect()
    }

    #[test]
    fn blades_match_the_browser() {
        let db = arena();
        let entries = fixture();
        assert_eq!(entries.len(), 52);
        let mut worst = (0, String::new());
        for e in &entries {
            let pose = parse_pose(&e.pose).unwrap().clamped();
            let w = weapon(&db, &e.weapon);
            let held = [Held {
                hand: e.hand,
                weapon: &w,
                grip: e.grip,
            }];
            let got = solids(&pose, &held);
            assert_eq!(got.len(), 1);
            let what = format!("{} {:?} grip {} {}", e.weapon, e.hand, e.grip, e.name);
            for (end, have, want) in [("base", got[0].base, e.base), ("tip", got[0].tip, e.tip)] {
                for k in 0..3 {
                    let err = (have[k] - want[k]).abs();
                    if err > worst.0 {
                        worst = (err, format!("{what} {end}[{k}]"));
                    }
                    assert!(err <= 3, "{what}: {end} {have:?}, the browser's {want:?}");
                }
            }
        }
        println!("largest error: {} mm ({})", worst.0, worst.1);
    }

    #[test]
    fn nothing_held_gives_no_solid() {
        let db = arena();
        let held = holding(&db, |_| {});
        assert!(held.is_empty());
        assert!(solids(&posed(), &[]).is_empty());
        // the clone still holds its sword: one solid
        let clone = db.write(|tx| held_by(tx, CLONE)).unwrap();
        assert_eq!(clone.len(), 1);
        let held: Vec<Held<'_>> = clone.iter().map(Holding::held).collect();
        assert_eq!(solids(&posed(), &held).len(), 1);
    }

    #[test]
    fn gloves_give_one_solid_per_hand() {
        let db = arena();
        let held = holding(&db, |tx| {
            bodies::move_item(tx, GLOVES, Place::Worn { body: PLAYER }).unwrap()
        });
        assert_eq!(
            held.iter().map(|h| (h.hand, h.grip)).collect::<Vec<_>>(),
            [(Hand::Left, 1), (Hand::Right, 1)]
        );
        let pose = posed();
        let held: Vec<Held<'_>> = held.iter().map(Holding::held).collect();
        let got = solids(&pose, &held);
        assert_eq!(got.len(), 2);
        let bones = rig::matrices(&pose);
        for (s, hand) in got.iter().zip([LEFT_HAND, RIGHT_HAND]) {
            assert_eq!(s.hands, 1);
            assert_eq!(s.zones, [(0, 110, 42)]);
            // from the wrist, 110 mm along the hand
            let m = bones[usize::from(hand)];
            let wrist = [12, 13, 14].map(|i| m[i].round() as i32);
            assert_eq!(s.base, wrist);
            let len = (0..3)
                .map(|k| f64::from(s.tip[k] - s.base[k]).powi(2))
                .sum::<f64>()
                .sqrt();
            assert!((len - 110.0).abs() <= 1.5, "{len}");
        }
        assert_ne!(got[0].base, got[1].base);
    }

    #[test]
    fn a_two_handed_weapon_is_one_solid_with_hands_2() {
        let db = arena();
        // the spear, in its default two-handed grip
        let held = holding(&db, |tx| {
            let to = Place::Held {
                body: PLAYER,
                hand: RIGHT,
            };
            bodies::move_item(tx, SPEAR, to).unwrap()
        });
        assert_eq!(held.len(), 1);
        assert_eq!((held[0].hand, held[0].grip), (Hand::Right, 2));
        assert_eq!(held[0].weapon, weapon(&db, "spear"));
        let got = solids(&posed(), &[held[0].held()]);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].hands, 2);
        assert_eq!(got[0].zones, [(0, 1300, 15), (1300, 1600, 6)]);
        let len = (0..3)
            .map(|k| f64::from(got[0].tip[k] - got[0].base[k]).powi(2))
            .sum::<f64>()
            .sqrt();
        assert!((len - 1600.0).abs() <= 1.5, "{len}");
        // the sword taken up in two hands: one solid, hands 2 (no
        // `broadsword-2h` shape row, so the sword's own)
        let held = holding(&db, |tx| {
            let to = Place::Held {
                body: PLAYER,
                hand: RIGHT,
            };
            bodies::move_item(tx, SPEAR, Place::Rack(3)).unwrap();
            bodies::move_item(tx, SWORD, to).unwrap();
            bodies::set_grip(tx, PLAYER, SWORD, 2, RIGHT).unwrap()
        });
        assert_eq!(held.len(), 1);
        assert_eq!((held[0].hand, held[0].grip), (Hand::Right, 2));
        assert_eq!(held[0].weapon, weapon(&db, "broadsword"));
        assert_eq!(solids(&posed(), &[held[0].held()])[0].hands, 2);
    }

    #[test]
    fn a_spear_in_one_hand_is_its_one_handed_shape_in_that_hand() {
        let db = arena();
        let held = holding(&db, |tx| {
            let to = Place::Held {
                body: PLAYER,
                hand: RIGHT,
            };
            bodies::move_item(tx, SPEAR, to).unwrap();
            bodies::set_grip(tx, PLAYER, SPEAR, 1, LEFT).unwrap()
        });
        assert_eq!(held.len(), 1);
        assert_eq!((held[0].hand, held[0].grip), (Hand::Left, 1));
        assert_eq!(held[0].weapon, weapon(&db, "spear-1h"));
        // in the left hand's frame: its base is the left palm, not the right
        let pose = posed();
        let left = solids(&pose, &[held[0].held()]);
        let right = solids(
            &pose,
            &[Held {
                hand: Hand::Right,
                ..held[0].held()
            }],
        );
        assert_eq!(left[0].hands, 1);
        assert_ne!(left[0].base, right[0].base);
    }
    // -- stage 3D-3, Task 4: the plate placed from the hand

    /// Standing at rest, facing −z.
    fn standing() -> Pose {
        Pose::rest([0, 0, -1500], 0)
    }

    fn plate_solid(db: &Db<Arena>, name: &str, hand: Hand) -> Solid {
        let w = weapon(db, name);
        let got = solids(
            &standing(),
            &[Held {
                hand,
                weapon: &w,
                grip: 1,
            }],
        );
        assert_eq!(got.len(), 1);
        got[0].clone()
    }

    fn f3(v: [i32; 3]) -> [f64; 3] {
        v.map(f64::from)
    }

    fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
        (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt()
    }

    fn dotf(a: [f64; 3], b: [f64; 3]) -> f64 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    /// The corners' unit normal (Newell's) and their mean.
    fn plane_of(corners: &[[i32; 3]]) -> ([f64; 3], [f64; 3]) {
        let c: Vec<[f64; 3]> = corners.iter().map(|&p| f3(p)).collect();
        let mut a = [0.0; 3];
        for i in 0..c.len() {
            let (p, q) = (c[i], c[(i + 1) % c.len()]);
            a[0] += p[1] * q[2] - p[2] * q[1];
            a[1] += p[2] * q[0] - p[0] * q[2];
            a[2] += p[0] * q[1] - p[1] * q[0];
        }
        let l = dotf(a, a).sqrt();
        let n = a.map(|v| v / l);
        let mean = [0, 1, 2].map(|k| c.iter().map(|p| p[k]).sum::<f64>() / c.len() as f64);
        (n, mean)
    }

    /// The hand bone's x column and origin, and the palm in the world.
    fn hand_frame(hand: Hand) -> ([f64; 3], [f64; 3], [f64; 3]) {
        let bones = rig::matrices(&standing());
        let m = bones[usize::from(if hand == Hand::Left {
            LEFT_HAND
        } else {
            RIGHT_HAND
        })];
        let col = |c: usize| [0, 1, 2].map(|r| f64::from(m[4 * c + r]));
        let (x, y, z, o) = (col(0), col(1), col(2), col(3));
        let p = if hand == Hand::Left { PALM_L } else { PALM };
        let palm = [0, 1, 2].map(|r| o[r] + x[r] * p[0] + y[r] * p[1] + z[r] * p[2]);
        (x, o, palm)
    }

    #[test]
    fn a_plate_is_placed_from_the_hand() {
        let db = arena();
        for (name, hand) in [
            ("round-shield", Hand::Right),
            ("round-shield", Hand::Left),
            ("kite-shield", Hand::Right),
            ("kite-shield", Hand::Left),
        ] {
            let w = weapon(&db, name);
            let p = w.plate().unwrap();
            let s = plate_solid(&db, name, hand);
            let plate = s.plate.as_ref().expect("a plate");
            assert_eq!(plate.corners.len(), p.outline.len(), "{name}");
            assert_eq!(plate.half_mm, p.half_thickness_mm, "{name}");
            let (n, mean) = plane_of(&plate.corners);
            for c in &plate.corners {
                let off = dotf([0, 1, 2].map(|k| f64::from(c[k]) - mean[k]), n);
                assert!(off.abs() <= 1.0, "{name} {hand:?}: {off} off the plane");
            }
            // the corners are as far apart as the outline's points
            for i in 0..p.outline.len() {
                for j in 0..i {
                    let (a, b) = (p.outline[i], p.outline[j]);
                    let want = f64::from((a[0] - b[0]).pow(2) + (a[1] - b[1]).pow(2)).sqrt();
                    let have = dist(f3(plate.corners[i]), f3(plate.corners[j]));
                    assert!((have - want).abs() <= 2.0, "{name} {i} {j}: {have} {want}");
                }
            }
            // the plate faces the hand's ±x, PLATE_OFF_MM (the hand's half
            // thickness and the gap) out from the palm on
            // the plate's side (the right hand's −x, the left's +x)
            let (x, origin, palm) = hand_frame(hand);
            assert!(
                dotf(n, x).abs() >= 0.999,
                "{name} {hand:?}: normal {n:?}, x {x:?}"
            );
            let side = if hand == Hand::Left { 1.0 } else { -1.0 };
            let out = dotf([0, 1, 2].map(|k| mean[k] - palm[k]), x) * side;
            assert!((out - PLATE_OFF_MM).abs() <= 1.0, "{name} {hand:?}: {out}");
            // the hold is on the palm's line through the plate: the point
            // (hold) is palm + PLATE_OFF_MM along n
            let held_at = |a: f64, l: f64| {
                // (a, l) → world, from the corners' own frame is not
                // available here: use base (0, low) and tip (0, high)
                let (low, high) = (
                    p.outline.iter().map(|q| q[1]).min().unwrap(),
                    p.outline.iter().map(|q| q[1]).max().unwrap(),
                );
                let f = (l - f64::from(low)) / f64::from(high - low);
                let on =
                    [0, 1, 2].map(|k| f64::from(s.base[k]) + f64::from(s.tip[k] - s.base[k]) * f);
                (on, a)
            };
            let (mid, _) = held_at(0.0, f64::from(p.hold[1]));
            // from the palm to (0, hold.along): −hold.across along e (up
            // the forearm) and PLATE_OFF_MM along n
            let to = [0, 1, 2].map(|k| mid[k] - palm[k]);
            let along_n = dotf(to, x) * side;
            assert!((along_n - PLATE_OFF_MM).abs() <= 1.0, "{name}: {along_n}");
            let rest = (dotf(to, to) - along_n * along_n).sqrt();
            assert!(
                (rest - f64::from(-p.hold[0])).abs() <= 1.5,
                "{name}: {rest}"
            );
            // standing, the plate lies along the forearm (the forearm runs
            // in its plane) and its normal leaves the hand on the plate's side
            let bones = rig::matrices(&standing());
            let fore = usize::from(if hand == Hand::Left {
                crate::anatomy::LOWER_LEFT_ARM
            } else {
                crate::anatomy::LOWER_RIGHT_ARM
            });
            let elbow = [12, 13, 14].map(|i| f64::from(bones[fore][i]));
            let arm = [0, 1, 2].map(|k| origin[k] - elbow[k]);
            let arm_len = dotf(arm, arm).sqrt();
            let nb = n.map(|v| v * dotf(n, x).signum() * side);
            println!(
                "{name} {hand:?}: normal on the plate side {nb:?}, forearm {:?}, |cos| {:.3}",
                arm.map(|v| v / arm_len),
                dotf(nb, arm).abs() / arm_len
            );
            assert!(
                dotf(nb, arm).abs() / arm_len < 0.2,
                "{name} {hand:?}: across the forearm"
            );
        }
    }

    #[test]
    fn the_left_hands_plate_is_the_rights_mirrored() {
        let db = arena();
        for name in ["round-shield", "kite-shield"] {
            let r = plate_solid(&db, name, Hand::Right);
            let l = plate_solid(&db, name, Hand::Left);
            let mirror = |v: [i32; 3]| [-v[0], v[1], v[2]];
            let close = |a: [i32; 3], b: [i32; 3]| (0..3).all(|k| (a[k] - b[k]).abs() <= 1);
            assert!(close(l.base, mirror(r.base)), "{name}: {r:?} {l:?}");
            assert!(close(l.tip, mirror(r.tip)), "{name}");
            let (rc, lc) = (r.plate.unwrap().corners, l.plate.unwrap().corners);
            assert_eq!(rc.len(), lc.len());
            for (a, b) in rc.iter().zip(&lc) {
                assert!(close(*b, mirror(*a)), "{name}: {a:?} {b:?}");
            }
        }
    }

    #[test]
    fn a_plate_rows_base_and_tip_are_its_outlines_ends() {
        let db = arena();
        // (the outline's index of (0, low end) and (0, high end), if a
        // corner)
        for (name, low_at, high_at) in [
            ("round-shield", Some(12), Some(4)),
            ("kite-shield", Some(0), None),
        ] {
            let w = weapon(&db, name);
            let s = plate_solid(&db, name, Hand::Right);
            let len = dist(f3(s.base), f3(s.tip));
            assert!((len - f64::from(w.length_mm)).abs() <= 1.5, "{name}: {len}");
            let c = &s.plate.as_ref().unwrap().corners;
            let near = |a: [i32; 3], b: [i32; 3]| (0..3).all(|k| (a[k] - b[k]).abs() <= 1);
            if let Some(i) = low_at {
                assert!(near(s.base, c[i]), "{name}: {:?} {:?}", s.base, c[i]);
            }
            if let Some(i) = high_at {
                assert!(near(s.tip, c[i]), "{name}");
            }
            // on the plate's middle plane, its zones the row's
            let (n, mean) = plane_of(c);
            for end in [s.base, s.tip] {
                let off = dotf([0, 1, 2].map(|k| f64::from(end[k]) - mean[k]), n);
                assert!(off.abs() <= 1.0, "{name}: {off}");
            }
            assert_eq!(s.zones, [(0, w.length_mm, w.zones[0].half_thickness_mm)]);
            assert_eq!(s.hands, 1);
        }
        // the kite's top corners (±240, 400) are level with its tip
        let s = plate_solid(&db, "kite-shield", Hand::Right);
        let c = &s.plate.as_ref().unwrap().corners;
        let top = [0, 1, 2].map(|k| f64::from(c[3][k] + c[4][k]) / 2.0);
        assert!(dist(top, f3(s.tip)) <= 1.5, "{top:?} {:?}", s.tip);
    }

    #[test]
    fn a_plates_palm_is_where_it_is_held() {
        let db = arena();
        assert_eq!(palm_mm(&weapon(&db, "round-shield")), 300);
        assert_eq!(palm_mm(&weapon(&db, "kite-shield")), 700);
        // (the rows without a plate as before)
        assert_eq!(palm_mm(&weapon(&db, "broadsword")), -120);
        assert_eq!(palm_mm(&weapon(&db, "spear")), 0);
    }

    #[test]
    fn an_outline_without_area_is_no_plate() {
        let db = arena();
        let round = weapon(&db, "round-shield");
        let with = |outline: Vec<[i32; 2]>| {
            let mut w = round.clone();
            w.plate.as_mut().unwrap().outline = outline;
            w
        };
        let clockwise: Vec<[i32; 2]> = round
            .plate()
            .unwrap()
            .outline
            .iter()
            .rev()
            .copied()
            .collect();
        for (what, w) in [
            ("none", with(vec![])),
            ("one point", with(vec![[0, -300]])),
            ("two points", with(vec![[0, -300], [0, 300]])),
            ("three in a line", with(vec![[0, -300], [0, 0], [0, 300]])),
            ("clockwise", with(clockwise)),
        ] {
            for hand in [Hand::Left, Hand::Right] {
                let got = solids(
                    &standing(),
                    &[Held {
                        hand,
                        weapon: &w,
                        grip: 1,
                    }],
                );
                assert_eq!(got.len(), 1, "{what}");
                assert_eq!(got[0].plate, None, "{what}");
                assert_eq!(got[0].zones, [(0, 600, 7)], "{what}");
            }
        }
        // the real outline is one
        let got = solids(
            &standing(),
            &[Held {
                hand: Hand::Left,
                weapon: &round,
                grip: 1,
            }],
        );
        assert!(got[0].plate.is_some());
    }

    /// The broadsword in either hand of `posed()` is the solid it was at
    /// 9f7ade9 (literals recorded from that code, whose placement this
    /// stage leaves as it was), with no plate.
    #[test]
    fn a_row_without_a_plate_is_placed_as_before() {
        let db = arena();
        let w = weapon(&db, "broadsword");
        for (hand, base, tip) in [
            (Hand::Right, [420, 1630, -1589], [1131, 2146, -1392]),
            (Hand::Left, [140, 1225, -1044], [-85, 2094, -1106]),
        ] {
            let got = solids(
                &posed(),
                &[Held {
                    hand,
                    weapon: &w,
                    grip: 1,
                }],
            );
            assert_eq!(
                got,
                [Solid {
                    base,
                    tip,
                    zones: vec![(0, 900, 2)],
                    hands: 1,
                    plate: None,
                }],
                "{hand:?}"
            );
        }
    }
    /// Standing, each shield in either hand clears its bearer: no corner
    /// of the plate is inside a voxel of that hand, its fingers or its
    /// forearm, and the plate's near face (its middle plane less half its
    /// thickness) is beyond the surface of the hand's and the fingers'
    /// voxels on the plate's side, by `PLATE_GAP_MM` less that half thickness.
    #[test]
    fn a_plate_clears_the_hand_that_holds_it() {
        let db = arena();
        let placed = db
            .read(|r| crate::pose::place(r, PLAYER, &standing()))
            .unwrap();
        let half_voxel = f64::from(crate::voxels::VOXEL_MM) / 2.0;
        for name in ["round-shield", "kite-shield"] {
            for hand in [Hand::Left, Hand::Right] {
                let (hand_ix, fore) = if hand == Hand::Left {
                    (LEFT_HAND, crate::anatomy::LOWER_LEFT_ARM)
                } else {
                    (RIGHT_HAND, crate::anatomy::LOWER_RIGHT_ARM)
                };
                let s = plate_solid(&db, name, hand);
                let plate = s.plate.as_ref().unwrap();
                let own: Vec<[f64; 3]> = placed
                    .iter()
                    .filter(|p| [hand_ix, hand_ix + 1, fore].contains(&p.key.part))
                    .map(|p| p.world_mm.map(f64::from))
                    .collect();
                for c in &plate.corners {
                    let c = f3(*c);
                    for v in &own {
                        let inside = (0..3).all(|k| (c[k] - v[k]).abs() <= half_voxel);
                        assert!(
                            !inside,
                            "{name} {hand:?}: corner {c:?} in the voxel at {v:?}"
                        );
                    }
                }
                // along n from the palm: the hand's and fingers' surface,
                // and the plate's near face
                let (x, _, palm) = hand_frame(hand);
                let n = x.map(|v| if hand == Hand::Left { v } else { -v });
                let surface = placed
                    .iter()
                    .filter(|p| [hand_ix, hand_ix + 1].contains(&p.key.part))
                    .map(|p| dotf([0, 1, 2].map(|k| f64::from(p.world_mm[k]) - palm[k]), n))
                    .fold(f64::NEG_INFINITY, f64::max)
                    + half_voxel;
                assert!(
                    (surface - HAND_HALF_MM).abs() <= 0.5,
                    "{name} {hand:?}: {surface}"
                );
                let (_, mean) = plane_of(&plate.corners);
                let middle = dotf([0, 1, 2].map(|k| mean[k] - palm[k]), n);
                let near = middle - f64::from(plate.half_mm);
                let clear = near - surface;
                let want = PLATE_GAP_MM - f64::from(plate.half_mm);
                assert!(
                    clear > 0.0 && (clear - want).abs() <= 1.0,
                    "{name} {hand:?}: {clear}"
                );
                // (for the report: forearm voxels the plate's slab passes
                // through, the forearm leaning toward the body at rest)
                let fore_hit = placed
                    .iter()
                    .filter(|p| p.key.part == fore)
                    .filter(|p| {
                        let d = dotf([0, 1, 2].map(|k| f64::from(p.world_mm[k]) - mean[k]), n);
                        d.abs() <= f64::from(plate.half_mm) + half_voxel
                    })
                    .count();
                println!(
                    "{name} {hand:?}: clears the hand by {clear:.1} mm; forearm voxels within the slab's reach: {fore_hit}"
                );
            }
        }
    }
    /// Standing (ruling S5), each plate's middle is farther from the body's
    /// midline (x 0) than the palm that holds it: the plate is outside the
    /// arm, not between the arm and the body.
    #[test]
    fn a_plate_is_outside_the_arm_standing() {
        let db = arena();
        for name in ["round-shield", "kite-shield"] {
            for hand in [Hand::Left, Hand::Right] {
                let s = plate_solid(&db, name, hand);
                let (_, mean) = plane_of(&s.plate.as_ref().unwrap().corners);
                let (_, _, palm) = hand_frame(hand);
                assert!(
                    mean[0].abs() > palm[0].abs() + PLATE_OFF_MM - 1.0,
                    "{name} {hand:?}: plate {mean:?}, palm {palm:?}"
                );
            }
        }
    }
}
