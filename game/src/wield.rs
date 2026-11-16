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
use crate::schema::{ArenaWrite, BodyId, Contact, Weapon};

/// The middle of the palm, mm in the right hand bone's frame.
const PALM: [f64; 3] = [-20.0, -45.0, -10.0];
/// The middle of the palm, mm in the left hand bone's frame.
const PALM_L: [f64; 3] = [20.0, -45.0, -10.0];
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
/// it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Solid {
    pub base: [i32; 3],
    pub tip: [i32; 3],
    pub zones: Vec<(i32, i32, i32)>,
    pub hands: u8,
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
            let (base, tip) = blade(&bones, h.weapon, h.hand);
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
/// rows ([`base_ahead`]).
pub fn palm_mm(weapon: &Weapon) -> i32 {
    -(base_ahead(weapon) as i32)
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
}
