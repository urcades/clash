//! Seed rows for materials, weapons and attacks, and their JSON view.

use fold3::schema::Db;
use paperdoll::Json;

use crate::schema::{Arena, ArenaRead, Attack, Contact, Material, Tissue, Weapon, Zone};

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
const MATERIALS: [(Tissue, Material); 12] = [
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
    // an eye cuts and pierces like fat, but takes no more of a blow than
    // the skin it sits in (Skin's absorb)
    (Tissue::EyeLeft, material(25, 45, 20, 60, 100)),
    (Tissue::EyeRight, material(25, 45, 20, 60, 100)),
];

/// The bare fist: the weapon a body strikes with when it holds nothing.
/// It is a weapon row and two attack rows, never an item: it is never on
/// the rack, in `items` or in `holds`.
pub const BARE: &str = "fist";

/// (base_momentum, windup_ms, active_ms, recover_ms).
const fn attack(base_momentum: i32, windup_ms: i32, active_ms: i32, recover_ms: i32) -> Attack {
    Attack {
        base_momentum,
        windup_ms,
        active_ms,
        recover_ms,
    }
}

/// The broadsword's rows are the calibrated ones; the others are starting
/// points.
const ATTACKS: [(&str, &str, Attack); 14] = [
    ("broadsword", "light", attack(88, 180, 160, 260)),
    ("broadsword", "heavy", attack(500, 420, 200, 480)),
    ("dagger", "light", attack(80, 120, 110, 180)),
    ("dagger", "heavy", attack(220, 280, 140, 320)),
    ("spear", "light", attack(80, 220, 180, 300)),
    ("spear", "heavy", attack(90, 460, 220, 520)),
    ("mace", "light", attack(140, 260, 180, 340)),
    ("mace", "heavy", attack(785, 520, 220, 600)),
    ("morning-star", "light", attack(160, 300, 190, 380)),
    ("morning-star", "heavy", attack(780, 580, 230, 660)),
    ("gloves", "light", attack(100, 100, 120, 160)),
    ("gloves", "heavy", attack(230, 220, 140, 260)),
    // the bare heavy bruises (from 95) and breaks nothing (to 150) at every
    // roll, uncharged and standing; 120 sits in the middle (`bare_heavy_scan`)
    (BARE, "light", attack(60, 100, 120, 160)),
    (BARE, "heavy", attack(120, 220, 140, 260)),
];

/// A plain zone: not pointed, not soft, no spikes.
const fn zone(
    from_mm: i32,
    to_mm: i32,
    contact: Contact,
    half_thickness_mm: i32,
    contact_area: i32,
) -> Zone {
    Zone {
        from_mm,
        to_mm,
        contact,
        half_thickness_mm,
        contact_area,
        pointed: false,
        soft: false,
        spikes: 0,
        pierce_pm: 1000,
    }
}

/// The seven weapons, the bare fist among them. The broadsword is one plain edged zone, exactly the
/// single-contact sword of before; the others' numbers are starting
/// points.
fn weapons() -> [(&'static str, Weapon); 7] {
    use Contact::{Blunt, Edged, Piercing};
    let weapon = |grip_mm, length_mm, hands, speed_pm, zones| Weapon {
        grip_mm,
        length_mm,
        hands,
        speed_pm,
        zones,
    };
    [
        (
            "broadsword",
            weapon(120, 900, 1, 1000, vec![zone(0, 900, Edged, 2, 45)]),
        ),
        (
            "dagger",
            weapon(
                100,
                280,
                1,
                200,
                vec![Zone {
                    pointed: true,
                    pierce_pm: 590,
                    ..zone(0, 280, Edged, 2, 25)
                }],
            ),
        ),
        (
            "spear",
            // held a third of the way up: the base is the rear hand, with
            // 800 mm of butt behind it (drawn, no contact) and 1600 mm of
            // shaft and head in front, 2400 mm in all
            weapon(
                800,
                1600,
                2,
                250,
                vec![
                    zone(0, 1300, Blunt, 15, 2000),
                    Zone {
                        pointed: true,
                        ..zone(1300, 1600, Piercing, 6, 1900)
                    },
                ],
            ),
        ),
        (
            "mace",
            weapon(
                120,
                700,
                1,
                250,
                vec![
                    zone(0, 520, Blunt, 12, 1900),
                    zone(520, 700, Blunt, 45, 1700),
                ],
            ),
        ),
        (
            "morning-star",
            weapon(
                120,
                850,
                1,
                250,
                vec![
                    zone(0, 660, Blunt, 12, 1900),
                    Zone {
                        spikes: 3,
                        ..zone(660, 850, Blunt, 50, 1850)
                    },
                ],
            ),
        ),
        (
            "gloves",
            weapon(
                0,
                110,
                2,
                150,
                vec![Zone {
                    soft: true,
                    ..zone(0, 110, Blunt, 42, 300)
                }],
            ),
        ),
        (
            // a bare hand, smaller and softer than a gloved one; never an
            // item, so never on the rack
            BARE,
            weapon(
                0,
                90,
                1,
                150,
                vec![Zone {
                    soft: true,
                    ..zone(0, 90, Blunt, 38, 300)
                }],
            ),
        ),
    ]
}

/// Write the rows that are missing; never overwrite an existing row.
pub fn seed(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        for (tissue, m) in MATERIALS {
            if !tx.read().materials.contains(&tissue)? {
                tx.materials.upsert(tissue, m)?;
            }
        }
        for (id, w) in weapons() {
            let id = id.to_string();
            if !tx.read().weapons.contains(&id)? {
                tx.weapons.upsert(id, w)?;
            }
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

pub(crate) fn contact_name(c: Contact) -> &'static str {
    match c {
        Contact::Edged => "edged",
        Contact::Blunt => "blunt",
        Contact::Piercing => "piercing",
    }
}

fn zone_json(z: &Zone) -> Json {
    obj(vec![
        ("from_mm", Json::Int(z.from_mm.into())),
        ("to_mm", Json::Int(z.to_mm.into())),
        ("contact", Json::Str(contact_name(z.contact).into())),
        ("half_thickness_mm", Json::Int(z.half_thickness_mm.into())),
        ("contact_area", Json::Int(z.contact_area.into())),
        ("pointed", Json::Bool(z.pointed)),
        ("soft", Json::Bool(z.soft)),
        ("spikes", Json::Int(z.spikes.into())),
        ("pierce_pm", Json::Int(z.pierce_pm.into())),
    ])
}

fn obj(members: Vec<(&str, Json)>) -> Json {
    Json::Obj(
        members
            .into_iter()
            .map(|(k, v)| (k.to_string(), v))
            .collect(),
    )
}

/// `{"weapons": {id: {...}}, "attacks": {"weapon/attack": {...}}}`. Each
/// weapon carries `grip_mm`, `length_mm`, `hands`, `speed_pm` and its
/// `zones`, and, for readers of the single-contact rows, `blade_mm` (=
/// `length_mm`) and its first zone's `contact`, `half_thickness_mm` and
/// `contact_area`.
pub fn arms_json(r: &ArenaRead<'_>) -> fold3::Result<Json> {
    let mut weapons = Vec::new();
    for row in r.weapons.iter() {
        let (id, w) = row?;
        let zones = w.zones.iter().map(zone_json).collect();
        let mut members = vec![("grip_mm", Json::Int(w.grip_mm.into()))];
        if let Some(first) = w.zones.first() {
            members.extend([
                ("contact", Json::Str(contact_name(first.contact).into())),
                (
                    "half_thickness_mm",
                    Json::Int(first.half_thickness_mm.into()),
                ),
                ("contact_area", Json::Int(first.contact_area.into())),
            ]);
        }
        members.extend([
            ("blade_mm", Json::Int(w.length_mm.into())),
            ("length_mm", Json::Int(w.length_mm.into())),
            ("hands", Json::Int(w.hands.into())),
            ("speed_pm", Json::Int(w.speed_pm.into())),
            ("zones", Json::Arr(zones)),
        ]);
        weapons.push((id, obj(members)));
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
                Skin, Fat, Muscle, Bone, Nerve, Brain, Heart, Lung, Gut, Armor, EyeLeft, EyeRight,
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
                .update(&"broadsword".to_string(), |w| w.length_mm = 700)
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
                    .length_mm,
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
        // the bare fist, which is never an item, is a weapon the client reads
        let fist = member(member(&json, "weapons"), "fist");
        assert_eq!(member(fist, "length_mm"), &Json::Int(90));
        assert!(matches!(
            member(member(&json, "attacks"), "fist/light"),
            Json::Obj(_)
        ));
        // the zones, and the first zone's fields at the top for old readers
        let mace = member(member(&json, "weapons"), "mace");
        assert_eq!(member(mace, "length_mm"), &Json::Int(700));
        assert_eq!(member(mace, "blade_mm"), &Json::Int(700));
        assert_eq!(member(mace, "hands"), &Json::Int(1));
        let sword = member(member(&json, "weapons"), "broadsword");
        assert_eq!(member(sword, "speed_pm"), &Json::Int(1000));
        assert!(matches!(member(mace, "speed_pm"), Json::Int(_)));
        assert_eq!(member(mace, "contact"), &Json::Str("blunt".into()));
        assert_eq!(member(mace, "half_thickness_mm"), &Json::Int(12));
        assert_eq!(member(mace, "contact_area"), &Json::Int(1900));
        let Json::Arr(zones) = member(mace, "zones") else {
            panic!("zones")
        };
        assert_eq!(zones.len(), 2);
        let head = &zones[1];
        for (key, want) in [
            ("from_mm", Json::Int(520)),
            ("to_mm", Json::Int(700)),
            ("contact", Json::Str("blunt".into())),
            ("half_thickness_mm", Json::Int(45)),
            ("contact_area", Json::Int(1700)),
            ("pointed", Json::Bool(false)),
            ("soft", Json::Bool(false)),
            ("spikes", Json::Int(0)),
        ] {
            assert_eq!(member(head, key), &want, "{key}");
        }
    }

    #[test]
    fn seed_gives_seven_weapons_with_zones() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let rows: Vec<(String, Weapon)> = r.weapons.iter().map(|w| w.unwrap()).collect();
            let ids: Vec<&str> = rows.iter().map(|(id, _)| id.as_str()).collect();
            assert_eq!(
                ids,
                [
                    "broadsword",
                    "dagger",
                    "fist",
                    "gloves",
                    "mace",
                    "morning-star",
                    "spear"
                ]
            );
            for (id, w) in &rows {
                // zones run from the base to the tip with no gap or overlap
                assert!(!w.zones.is_empty(), "{id}");
                assert_eq!(w.zones[0].from_mm, 0, "{id}");
                assert_eq!(w.zones.last().unwrap().to_mm, w.length_mm, "{id}");
                for pair in w.zones.windows(2) {
                    assert_eq!(pair[0].to_mm, pair[1].from_mm, "{id}");
                }
                assert!(w.zones.iter().all(|z| z.from_mm < z.to_mm), "{id}");
                let hands = if matches!(id.as_str(), "spear" | "gloves") {
                    2
                } else {
                    1
                };
                assert_eq!(w.hands, hands, "{id}");
                for attack in ["light", "heavy"] {
                    let key = (id.clone(), attack.to_string());
                    assert!(r.attacks.get(&key).unwrap().is_some(), "{id}/{attack}");
                }
            }
            let get = |id: &str| rows.iter().find(|(k, _)| k == id).unwrap().1.clone();
            let spear = get("spear");
            assert_eq!((spear.grip_mm, spear.length_mm), (800, 1600));
            assert_eq!(spear.zone_at(100).unwrap().contact, Contact::Blunt);
            assert_eq!(spear.zone_at(1299).unwrap().contact, Contact::Blunt);
            let head = spear.zone_at(1600).unwrap();
            assert_eq!((head.contact, head.pointed), (Contact::Piercing, true));
            assert!(get("dagger").zones[0].pointed);
            assert_eq!(get("dagger").zones[0].pierce_pm, 590);
            assert_eq!(get("dagger").zones[0].contact, Contact::Edged);
            let star = get("morning-star");
            assert_eq!(star.zone_at(700).unwrap().spikes, 3);
            assert_eq!(star.zone_at(659).unwrap().spikes, 0);
            let mace = get("mace");
            assert_eq!(mace.zone_at(520).unwrap().half_thickness_mm, 45);
            assert_eq!(mace.zone_at(519).unwrap().half_thickness_mm, 12);
            assert_eq!(mace.zone_at(701), None);
            assert_eq!(mace.zone_at(-1), None);
            let gloves = get("gloves");
            assert_eq!(gloves.length_mm, 110);
            assert!(gloves.zones[0].soft && gloves.zones[0].contact == Contact::Blunt);
            let fist = get(BARE);
            assert_eq!(
                (fist.grip_mm, fist.length_mm, fist.hands, fist.speed_pm),
                (0, 90, 1, 150)
            );
            assert_eq!(
                fist.zones,
                vec![Zone {
                    soft: true,
                    ..zone(0, 90, Contact::Blunt, 38, 300)
                }]
            );
        });
    }

    /// The sword does not change: one plain edged zone with the numbers
    /// of the single-contact row it replaces.
    #[test]
    fn the_broadsword_row_is_one_plain_edged_zone() {
        let db = memory();
        seed(&db).unwrap();
        let sword = db
            .read(|r| r.weapons.get(&"broadsword".to_string()))
            .unwrap()
            .unwrap();
        assert_eq!(
            sword,
            Weapon {
                grip_mm: 120,
                length_mm: 900,
                hands: 1,
                speed_pm: 1000,
                zones: vec![Zone {
                    from_mm: 0,
                    to_mm: 900,
                    contact: Contact::Edged,
                    half_thickness_mm: 2,
                    contact_area: 45,
                    pointed: false,
                    soft: false,
                    spikes: 0,
                    pierce_pm: 1000,
                }],
            }
        );
        db.read(|r| {
            let attack = |a: &str| {
                r.attacks
                    .get(&("broadsword".to_string(), a.to_string()))
                    .unwrap()
                    .unwrap()
            };
            assert_eq!(attack("light"), super::attack(88, 180, 160, 260));
            assert_eq!(attack("heavy"), super::attack(500, 420, 200, 480));
        });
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
        assert_eq!(FORMAT_VERSION, 34);
    }
}
