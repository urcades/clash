//! Fix-ups (project 12), call 2: the stomp is the foot's own blow.
//!
//! The fists' finishing blow (the page's `stomp` variant, thrown crouched
//! at a body on the floor) is judged by the foot that comes down, not by
//! the fist or the glove its line names: a row of its own ([`FEET`]), the
//! bare foot's by the body's kind ([`crate::creature::KindRow::foot`]: a
//! man's flesh over the heel bone, the skeleton's bone, the automaton's
//! frame), or the worn boot's when a plate boot is on that foot (light
//! plate's sabaton, heavy plate's heavier one, the automaton's iron). The
//! owner: "stomps with armor should be pretty devastating, like a charged
//! morning star hit" (the measure: `strike`'s
//! `a_plate_stomp_lands_about_like_a_charged_morning_star`).
//!
//! Any body with a standing leg may stomp; its hands do not matter. The
//! stomping foot is the swing's side (`hand`: 0 the left foot, 1 the
//! right), the leg it stands on the other: that leg must stand (`caps`),
//! and the stomping foot must work (`part_works`). A foot partly crushed
//! or cut away stomps with what is left of it: its blow × the share of
//! the foot's bone and muscle still intact. Every row's blow is then ×
//! `stomp.force_pm` (a knob).
//!
//! Only the blow's force and its contact come from the foot's row; its
//! timing stays the fist's or the glove's row the page swings it by.

use crate::anatomy::{LEFT_FOOT, RIGHT_FOOT};
use crate::schema::{ArenaRead, Attack, BodyId, Contact, Place, Tissue, VoxelKey, VoxelState, Weapon, Zone};

/// The variant name of the stomp (the page's `Attack.variant`).
pub const STOMP: &str = "stomp";

/// One foot's row: its contact (one blunt zone the heel's length, soft
/// for flesh), and the blow its light and heavy stomp start with (in the
/// strike's momentum units, as an attack row's `base_momentum`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Foot {
    pub soft: bool,
    pub half_thickness_mm: i32,
    pub contact_area: i32,
    pub light: i32,
    pub heavy: i32,
}

const fn foot(soft: bool, half_thickness_mm: i32, contact_area: i32, light: i32, heavy: i32) -> Foot {
    Foot { soft, half_thickness_mm, contact_area, light, heavy }
}

/// The feet (data rows; starting points). A leg drives a heel harder than
/// an arm a fist (the bare fist's heavy is 120, the glove's 230); a plate
/// boot adds its steel's weight behind a hard, narrow heel, tuned so a
/// fully charged heavy stomp in heavy plate lands about as a fully charged
/// heavy morning-star blow (call 2).
pub const FEET: [(&str, Foot); 6] = [
    // flesh over the heel bone: soft, a broad heel
    ("foot", foot(true, 40, 1600, 110, 260)),
    // (creatures) the skeleton's bare bone: hard
    ("foot-bone", foot(false, 30, 1200, 110, 260)),
    // (creatures) the automaton's iron frame, bare of its plates
    ("foot-frame", foot(false, 35, 1400, 130, 320)),
    // light plate's sabaton
    ("sabaton", foot(false, 40, 1800, 260, 640)),
    // heavy plate's: two layers of steel
    ("sabaton-heavy", foot(false, 45, 1850, 320, 800)),
    // the automaton's works plate: iron
    ("sabaton-iron", foot(false, 40, 1800, 260, 640)),
];

/// Foot row `name`, if there is one.
pub fn foot_row(name: &str) -> Option<Foot> {
    FEET.iter().find(|(n, _)| *n == name).map(|(_, f)| *f)
}

/// `foot` as a weapon row `length_mm` long (the heel's segment the page
/// sends: one zone over all of it), swung at the fists' speed share.
pub fn weapon(foot: &Foot, length_mm: i32) -> Weapon {
    let length_mm = length_mm.max(1);
    Weapon {
        grip_mm: 0,
        length_mm,
        hands: 1,
        speed_pm: 150,
        zones: vec![Zone {
            from_mm: 0,
            to_mm: length_mm,
            contact: Contact::Blunt,
            half_thickness_mm: foot.half_thickness_mm,
            contact_area: foot.contact_area,
            pointed: false,
            soft: foot.soft,
            spikes: 0,
            pierce_pm: 1000,
        }],
        parts: vec![],
        plate: None,
        parry_ms: 0,
    }
}

/// The name of the foot row `body` stomps with on side `side` (0 left, 1
/// right): the plate boot it wears on that foot, else its kind's bare
/// foot.
pub fn foot_name(r: &ArenaRead<'_>, body: BodyId, side: u8) -> fold3::Result<&'static str> {
    use crate::armour::{self, Stuff};
    let piece = if side == crate::bodies::LEFT { armour::BOOT_LEFT } else { armour::BOOT_RIGHT };
    // (performance pass, slice 4: the items on it, not every item)
    for (_, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if item.at != (Place::Armour { body, piece }) {
            continue;
        }
        let Some(suit) = armour::SUITS.iter().position(|s| *s == item.weapon) else {
            continue;
        };
        match armour::spec(suit as u8, piece) {
            Some((Stuff::Iron, _)) => return Ok("sabaton-iron"),
            Some((Stuff::Plate, layers)) if layers >= 2 => return Ok("sabaton-heavy"),
            Some((Stuff::Plate, _)) => return Ok("sabaton"),
            _ => {}
        }
    }
    Ok(crate::creature::row_of(r, body)?.foot)
}

/// What is left of `body`'s foot on side `side`, per mille: its bone and
/// muscle voxels still intact over those it was made with (the
/// `baseline`); 1000 with no baseline.
pub fn left_pm(r: &ArenaRead<'_>, body: BodyId, side: u8) -> fold3::Result<i64> {
    let part = if side == crate::bodies::LEFT { LEFT_FOOT } else { RIGHT_FOOT };
    let at = |c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    let kept = |t: Tissue| t == Tissue::Bone || t == Tissue::Muscle;
    let mut now = 0i64;
    for row in r.voxels.range(at(i16::MIN)..=at(i16::MAX)) {
        let (_, v) = row?;
        if kept(v.tissue) && v.state == VoxelState::Intact {
            now += 1;
        }
    }
    let mut made = 0i64;
    for t in [Tissue::Bone, Tissue::Muscle] {
        made += i64::from(r.baseline.get(&(body, part, t))?.unwrap_or(0));
    }
    Ok(if made > 0 { (now * 1000 / made).min(1000) } else { 1000 })
}

/// Why `body` cannot stomp with its foot on side `side` (as committed in
/// `r`), if it cannot: dead, unconscious, no standing leg on the other
/// side, or that foot not working.
pub fn cannot(r: &ArenaRead<'_>, body: BodyId, side: u8) -> fold3::Result<Option<String>> {
    use crate::caps;
    let (parts, held) = caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    let left = side == crate::bodies::LEFT;
    let stands = if left { caps::STAND_RIGHT } else { caps::STAND_LEFT };
    if !has(stands) {
        return Ok(Some(format!("body {body} has no leg to stand on")));
    }
    let foot = if left { LEFT_FOOT } else { RIGHT_FOOT };
    if parts & (1 << foot) == 0 {
        return Ok(Some(format!("body {body} has no foot to stomp with")));
    }
    Ok(None)
}

/// The stomp of `body` with its foot on side `side`, `attack` ("light" or
/// "heavy", any grip suffix ignored) timed as `timing` (the fist's or
/// glove's row): the weapon row it strikes as (`length_mm` long) and its
/// attack row, its blow × what is left of the foot × `stomp.force_pm`.
pub fn blow(
    r: &ArenaRead<'_>,
    body: BodyId,
    side: u8,
    attack: &str,
    timing: Attack,
    length_mm: i32,
) -> fold3::Result<(Weapon, Attack)> {
    let name = foot_name(r, body, side)?;
    let foot = foot_row(name).unwrap_or(FEET[0].1);
    let base = if crate::arms::base_kind(attack) == "heavy" { foot.heavy } else { foot.light };
    let knob = crate::tuning::value_in(r, "stomp.force_pm")?;
    let left = left_pm(r, body, side)?;
    let m = i64::from(base) * knob / 1000 * left / 1000;
    Ok((
        weapon(&foot, length_mm),
        Attack { base_momentum: i32::try_from(m).unwrap_or(i32::MAX), ..timing },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, PLAYER};
    use crate::schema;

    fn arena() -> fold3::schema::Db<schema::Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    #[test]
    fn every_kind_names_a_foot_row() {
        for row in &crate::creature::ROWS {
            assert!(foot_row(row.foot).is_some(), "{}", row.name);
        }
    }

    /// A bare man stomps with his flesh; in plate with the sabaton, the
    /// heavy plate's heavier, the works plate's iron.
    #[test]
    fn the_foot_is_the_boot_worn_on_it() {
        let db = arena();
        let name = |db: &fold3::schema::Db<schema::Arena>, side| db.read(|r| foot_name(r, PLAYER, side)).unwrap();
        assert_eq!(name(&db, 0), "foot");
        for (suit, want) in [
            (crate::armour::LIGHT_PLATE, "sabaton"),
            (crate::armour::HEAVY_PLATE, "sabaton-heavy"),
            (crate::armour::MAIL, "foot"),
        ] {
            let db = arena();
            db.write(|tx| crate::armour::set_suit(tx, PLAYER, crate::armour::whole(suit))).unwrap();
            assert_eq!((name(&db, 0), name(&db, 1)), (want, want), "suit {suit}");
        }
    }

    /// The armoured stomp is far harder than the bare one, every row's
    /// heavy harder than its light.
    #[test]
    fn plate_stomps_harder_than_flesh() {
        let bare = foot_row("foot").unwrap();
        for (name, f) in FEET {
            assert!(f.heavy > f.light, "{name}");
            if name.starts_with("sabaton") {
                assert!(f.heavy >= 2 * bare.heavy && !f.soft, "{name}");
            }
        }
    }

    /// A foot crushed away stomps by what is left of it.
    #[test]
    fn what_is_left_of_the_foot() {
        let db = arena();
        assert_eq!(db.read(|r| left_pm(r, PLAYER, 0)).unwrap(), 1000);
        db.write(|tx| {
            let at = |c: i16| VoxelKey { body: PLAYER, part: LEFT_FOOT, x: c, y: c, z: c };
            let keys: Vec<VoxelKey> = tx.read().voxels.range(at(i16::MIN)..=at(i16::MAX)).map(|r| r.map(|(k, _)| k)).collect::<fold3::Result<_>>()?;
            for k in keys.iter().step_by(2) {
                tx.voxels.update(k, |v| v.state = VoxelState::Crushed)?;
            }
            Ok(())
        })
        .unwrap();
        let left = db.read(|r| left_pm(r, PLAYER, 0)).unwrap();
        assert!((300..=700).contains(&left), "{left}");
        assert_eq!(db.read(|r| left_pm(r, PLAYER, 1)).unwrap(), 1000);
    }
}
