//! Seed rows for materials, weapons and attacks, and their JSON view.

use fold3::schema::Db;
use paperdoll::Json;

use crate::schema::{Arena, ArenaRead, Attack, Contact, Material, Tissue, Weapon};

const fn material(
    shear_y: i32,
    shear_f: i32,
    impact_y: i32,
    impact_f: i32,
    absorb_pm: i32,
) -> Material {
    Material {
        shear_y,
        shear_f,
        impact_y,
        impact_f,
        absorb_pm,
    }
}

/// The viewer demo's tissue materials, `absorb` in per mille.
const MATERIALS: [(Tissue, Material); 10] = [
    (Tissue::Skin, material(20, 40, 15, 50, 100)),
    (Tissue::Fat, material(25, 45, 20, 60, 350)),
    (Tissue::Muscle, material(35, 60, 30, 70, 250)),
    (Tissue::Bone, material(115, 130, 40, 80, 200)),
    (Tissue::Nerve, material(30, 30, 45, 40, 50)),
    (Tissue::Brain, material(15, 30, 20, 60, 150)),
    (Tissue::Heart, material(15, 30, 20, 60, 150)),
    (Tissue::Lung, material(15, 30, 20, 60, 150)),
    (Tissue::Gut, material(15, 30, 20, 60, 150)),
    (Tissue::Armor, material(145, 160, 70, 120, 150)),
];

const ATTACKS: [(&str, &str, Attack); 2] = [
    (
        "broadsword",
        "light",
        Attack {
            base_momentum: 88,
            windup_ms: 180,
            active_ms: 160,
            recover_ms: 260,
        },
    ),
    (
        "broadsword",
        "heavy",
        Attack {
            base_momentum: 500,
            windup_ms: 420,
            active_ms: 200,
            recover_ms: 480,
        },
    ),
];

/// Write the rows that are missing; never overwrite an existing row.
pub fn seed(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        for (tissue, m) in MATERIALS {
            if !tx.read().materials.contains(&tissue)? {
                tx.materials.upsert(tissue, m)?;
            }
        }
        let sword = "broadsword".to_string();
        if !tx.read().weapons.contains(&sword)? {
            tx.weapons.upsert(
                sword,
                Weapon {
                    contact: Contact::Edged,
                    grip_mm: 120,
                    blade_mm: 900,
                    half_thickness_mm: 2,
                    contact_area: 45,
                },
            )?;
        }
        for (weapon, attack, a) in ATTACKS {
            let key = (weapon.to_string(), attack.to_string());
            if !tx.read().attacks.contains(&key)? {
                tx.attacks.upsert(key, a)?;
            }
        }
        Ok(())
    })
}

fn contact_name(c: Contact) -> &'static str {
    match c {
        Contact::Edged => "edged",
        Contact::Blunt => "blunt",
        Contact::Piercing => "piercing",
    }
}

fn obj(members: Vec<(&str, Json)>) -> Json {
    Json::Obj(
        members
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect(),
    )
}

/// `{"weapons": {id: {...}}, "attacks": {"weapon/attack": {...}}}`.
pub fn arms_json(r: &ArenaRead<'_>) -> fold3::Result<Json> {
    let mut weapons = Vec::new();
    for row in r.weapons.iter() {
        let (id, w) = row?;
        weapons.push((
            id,
            obj(vec![
                ("contact", Json::Str(contact_name(w.contact).into())),
                ("grip_mm", Json::Int(w.grip_mm.into())),
                ("blade_mm", Json::Int(w.blade_mm.into())),
                ("half_thickness_mm", Json::Int(w.half_thickness_mm.into())),
                ("contact_area", Json::Int(w.contact_area.into())),
            ]),
        ));
    }
    let mut attacks = Vec::new();
    for row in r.attacks.iter() {
        let ((weapon, attack), a) = row?;
        attacks.push((
            format!("{weapon}/{attack}"),
            obj(vec![
                ("base_momentum", Json::Int(a.base_momentum.into())),
                ("windup_ms", Json::Int(a.windup_ms.into())),
                ("active_ms", Json::Int(a.active_ms.into())),
                ("recover_ms", Json::Int(a.recover_ms.into())),
            ]),
        ));
    }
    Ok(obj(vec![
        ("weapons", Json::Obj(weapons)),
        ("attacks", Json::Obj(attacks)),
    ]))
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{FORMAT_VERSION, Material, Strike, Tissue, memory};
    use paperdoll::Json;

    fn member<'a>(json: &'a Json, key: &str) -> &'a Json {
        let Json::Obj(members) = json else {
            panic!("not an object: {json:?}")
        };
        &members
            .iter()
            .find(|(k, _)| k == key)
            .unwrap_or_else(|| panic!("no {key}"))
            .1
    }

    #[test]
    fn seed_writes_every_material() {
        let db = memory();
        seed(&db).unwrap();
        use Tissue::*;
        db.read(|r| {
            for t in [
                Skin, Fat, Muscle, Bone, Nerve, Brain, Heart, Lung, Gut, Armor,
            ] {
                assert!(r.materials.get(&t).unwrap().is_some(), "{t:?}");
            }
            assert_eq!(
                r.materials.get(&Bone).unwrap(),
                Some(Material {
                    shear_y: 115,
                    shear_f: 130,
                    impact_y: 40,
                    impact_f: 80,
                    absorb_pm: 200
                })
            );
        });
    }

    #[test]
    fn seed_is_idempotent_and_keeps_edits() {
        let db = memory();
        seed(&db).unwrap();
        db.write(|tx| {
            tx.weapons
                .update(&"broadsword".to_string(), |w| w.blade_mm = 700)
                .map(|_| ())
        })
        .unwrap();
        seed(&db).unwrap();
        db.read(|r| {
            assert_eq!(
                r.weapons
                    .get(&"broadsword".to_string())
                    .unwrap()
                    .unwrap()
                    .blade_mm,
                700
            )
        });
    }

    #[test]
    fn arms_json_lists_the_broadsword() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(|r| arms_json(r)).unwrap();
        let blade = member(member(member(&json, "weapons"), "broadsword"), "blade_mm");
        assert_eq!(blade, &Json::Int(900));
        let heavy = member(member(&json, "attacks"), "broadsword/heavy");
        assert_eq!(member(heavy, "base_momentum"), &Json::Int(500));
    }

    #[test]
    fn strikes_keep_the_last_256() {
        let db = memory();
        db.write(|tx| {
            for i in 0..300u64 {
                tx.strikes.push(Strike {
                    attacker: 1,
                    targets: vec![2],
                    weapon: "broadsword".into(),
                    attack: "light".into(),
                    variant: "a".into(),
                    speed_mm_s: 1,
                    charge_pm: 0,
                    momentum: 1,
                    removed: 0,
                    crushed: 0,
                    stopped_pm: -1,
                    at_ms: i,
                })?;
            }
            Ok(())
        })
        .unwrap();
        db.read(|r| assert_eq!(r.strikes.len().unwrap(), 256));
    }

    #[test]
    fn format_version_was_bumped() {
        assert_eq!(FORMAT_VERSION, 16);
    }
}
