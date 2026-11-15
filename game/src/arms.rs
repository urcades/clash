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
const ATTACKS: [(&str, &str, Attack); 22] = [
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
    // the other grip: a one-handed weapon held in two hands hits harder and
    // slower to recover (force x 4/3, wind-up and active x 5/6, recovery
    // x 5/3); the two-handed spear held in one hand is the reverse (force
    // x 3/4, wind-up and active x 5/6, recovery x 4/5)
    ("broadsword", "light-2h", attack(117, 150, 133, 433)),
    ("broadsword", "heavy-2h", attack(667, 350, 167, 800)),
    ("mace", "light-2h", attack(187, 217, 150, 567)),
    ("mace", "heavy-2h", attack(1047, 433, 183, 1000)),
    ("morning-star", "light-2h", attack(213, 250, 158, 633)),
    ("morning-star", "heavy-2h", attack(1040, 483, 192, 1100)),
    ("spear", "light-1h", attack(60, 183, 150, 240)),
    ("spear", "heavy-1h", attack(68, 383, 183, 416)),
];

/// The other grip: one hand becomes two and two becomes one.
pub fn other_grip(weapon_hands: u8) -> u8 {
    if weapon_hands >= 2 { 1 } else { 2 }
}

/// The attack row for `kind` held in `grip` hands, when `default` is the
/// weapon's own grip: `kind` itself, else `"{kind}-{grip}h"`.
pub fn grip_attack(kind: &str, grip: u8, default: u8) -> String {
    if grip == default {
        kind.to_string()
    } else {
        format!("{kind}-{grip}h")
    }
}

/// The shape row for `weapon` held in `grip` hands: `weapon` itself for
/// the default grip, else `"{weapon}-{grip}h"` (the caller falls back to
/// `weapon` when that row is missing).
pub fn grip_shape(weapon: &str, grip: u8, default: u8) -> String {
    grip_attack(weapon, grip, default)
}

/// An attack name without its grip suffix: `"heavy-2h"` is `"heavy"`.
pub fn base_kind(attack: &str) -> &str {
    attack
        .strip_suffix("-1h")
        .or_else(|| attack.strip_suffix("-2h"))
        .unwrap_or(attack)
}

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

/// The eight weapons, the bare fist and the one-handed spear's shape among
/// them. The broadsword is one
/// plain edged zone, exactly the single-contact sword of before; the
/// others' numbers are starting points.
fn weapons() -> [(&'static str, Weapon); 8] {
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
            // the spear held in one hand, at its middle: the same 2.4 m
            // spear, so the hand is 1200 mm from the butt. A shape row only,
            // never an item (the spear's one-handed attacks are rows of
            // `spear`)
            "spear-1h",
            weapon(
                1200,
                1200,
                1,
                250,
                vec![
                    zone(0, 900, Blunt, 15, 2000),
                    Zone {
                        pointed: true,
                        ..zone(900, 1200, Piercing, 6, 1900)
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
    fn seed_gives_eight_weapons_with_zones() {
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
                    "spear",
                    "spear-1h"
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
                // spear-1h is a shape row only: its attacks are the spear's
                if id == "spear-1h" {
                    continue;
                }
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
        assert_eq!(FORMAT_VERSION, 39);
    }

    /// The `clashes` table (stage 3B-1) came with schema 12, the `guards`
    /// table (stage 3B-2) with 13.
    #[test]
    fn schema_version_was_bumped() {
        assert_eq!(crate::schema::SCHEMA_VERSION, 13);
    }

    #[test]
    fn the_other_grip_has_rows() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let attack = |w: &str, a: &str| r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
            for (w, a, want) in [
                ("broadsword", "light-2h", super::attack(117, 150, 133, 433)),
                ("broadsword", "heavy-2h", super::attack(667, 350, 167, 800)),
                ("mace", "light-2h", super::attack(187, 217, 150, 567)),
                ("mace", "heavy-2h", super::attack(1047, 433, 183, 1000)),
                (
                    "morning-star",
                    "light-2h",
                    super::attack(213, 250, 158, 633),
                ),
                (
                    "morning-star",
                    "heavy-2h",
                    super::attack(1040, 483, 192, 1100),
                ),
                ("spear", "light-1h", super::attack(60, 183, 150, 240)),
                ("spear", "heavy-1h", super::attack(68, 383, 183, 416)),
            ] {
                assert_eq!(attack(w, a), Some(want), "{w}/{a}");
            }
            let one = r.weapons.get(&"spear-1h".to_string()).unwrap().unwrap();
            assert_eq!(
                one,
                Weapon {
                    grip_mm: 1200,
                    length_mm: 1200,
                    hands: 1,
                    speed_pm: 250,
                    zones: vec![
                        zone(0, 900, Contact::Blunt, 15, 2000),
                        Zone {
                            pointed: true,
                            ..zone(900, 1200, Contact::Piercing, 6, 1900)
                        },
                    ],
                }
            );
            // no attack rows of its own
            for a in ["light", "heavy", "light-1h", "heavy-1h"] {
                assert_eq!(attack("spear-1h", a), None, "{a}");
            }
            // dagger, gloves and fist have no other grip
            for w in ["dagger", "gloves", BARE] {
                for a in ["light", "heavy"] {
                    for g in ["1h", "2h"] {
                        assert_eq!(attack(w, &format!("{a}-{g}")), None, "{w}/{a}-{g}");
                    }
                }
                assert_eq!(r.weapons.get(&format!("{w}-1h")).unwrap(), None);
                assert_eq!(r.weapons.get(&format!("{w}-2h")).unwrap(), None);
            }
        });
    }

    /// Every row that existed before the other grip, as literal values.
    #[test]
    fn todays_rows_are_untouched() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            for (w, a, m, wi, ac, re) in [
                ("broadsword", "light", 88, 180, 160, 260),
                ("broadsword", "heavy", 500, 420, 200, 480),
                ("dagger", "light", 80, 120, 110, 180),
                ("dagger", "heavy", 220, 280, 140, 320),
                ("spear", "light", 80, 220, 180, 300),
                ("spear", "heavy", 90, 460, 220, 520),
                ("mace", "light", 140, 260, 180, 340),
                ("mace", "heavy", 785, 520, 220, 600),
                ("morning-star", "light", 160, 300, 190, 380),
                ("morning-star", "heavy", 780, 580, 230, 660),
                ("gloves", "light", 100, 100, 120, 160),
                ("gloves", "heavy", 230, 220, 140, 260),
                ("fist", "light", 60, 100, 120, 160),
                ("fist", "heavy", 120, 220, 140, 260),
            ] {
                let got = r.attacks.get(&(w.to_string(), a.to_string())).unwrap();
                assert_eq!(got, Some(super::attack(m, wi, ac, re)), "{w}/{a}");
            }
            let plain = |from, to, contact, ht, area| zone(from, to, contact, ht, area);
            use Contact::{Blunt, Edged, Piercing};
            let w = |g, l, h, s, zones| Weapon {
                grip_mm: g,
                length_mm: l,
                hands: h,
                speed_pm: s,
                zones,
            };
            let want = [
                (
                    "broadsword",
                    w(120, 900, 1, 1000, vec![plain(0, 900, Edged, 2, 45)]),
                ),
                (
                    "dagger",
                    w(
                        100,
                        280,
                        1,
                        200,
                        vec![Zone {
                            pointed: true,
                            pierce_pm: 590,
                            ..plain(0, 280, Edged, 2, 25)
                        }],
                    ),
                ),
                (
                    "spear",
                    w(
                        800,
                        1600,
                        2,
                        250,
                        vec![
                            plain(0, 1300, Blunt, 15, 2000),
                            Zone {
                                pointed: true,
                                ..plain(1300, 1600, Piercing, 6, 1900)
                            },
                        ],
                    ),
                ),
                (
                    "mace",
                    w(
                        120,
                        700,
                        1,
                        250,
                        vec![
                            plain(0, 520, Blunt, 12, 1900),
                            plain(520, 700, Blunt, 45, 1700),
                        ],
                    ),
                ),
                (
                    "morning-star",
                    w(
                        120,
                        850,
                        1,
                        250,
                        vec![
                            plain(0, 660, Blunt, 12, 1900),
                            Zone {
                                spikes: 3,
                                ..plain(660, 850, Blunt, 50, 1850)
                            },
                        ],
                    ),
                ),
                (
                    "gloves",
                    w(
                        0,
                        110,
                        2,
                        150,
                        vec![Zone {
                            soft: true,
                            ..plain(0, 110, Blunt, 42, 300)
                        }],
                    ),
                ),
                (
                    "fist",
                    w(
                        0,
                        90,
                        1,
                        150,
                        vec![Zone {
                            soft: true,
                            ..plain(0, 90, Blunt, 38, 300)
                        }],
                    ),
                ),
            ];
            for (id, row) in want {
                assert_eq!(r.weapons.get(&id.to_string()).unwrap(), Some(row), "{id}");
            }
        });
    }

    #[test]
    fn grip_names() {
        assert_eq!(grip_attack("light", 2, 1), "light-2h");
        assert_eq!(grip_attack("light", 1, 1), "light");
        assert_eq!(grip_attack("heavy", 1, 2), "heavy-1h");
        assert_eq!(grip_shape("spear", 1, 2), "spear-1h");
        assert_eq!(grip_shape("spear", 2, 2), "spear");
        assert_eq!(base_kind("heavy-2h"), "heavy");
        assert_eq!(base_kind("light-1h"), "light");
        assert_eq!(base_kind("heavy"), "heavy");
        assert_eq!(other_grip(1), 2);
        assert_eq!(other_grip(2), 1);
    }

    /// Two hands hit as hard and wind up quicker, but the whole cycle is
    /// about 20% longer than in one hand, so the grip is a real choice.
    #[test]
    fn two_hands_cost_time() {
        let db = memory();
        seed(&db).unwrap();
        db.read(|r| {
            let cycle = |w: &str, a: &str| {
                let a = r
                    .attacks
                    .get(&(w.to_string(), a.to_string()))
                    .unwrap()
                    .unwrap();
                (a.windup_ms + a.active_ms + a.recover_ms) as f64
            };
            for w in ["broadsword", "mace", "morning-star"] {
                for k in ["light", "heavy"] {
                    let ratio = cycle(w, &format!("{k}-2h")) / cycle(w, k);
                    assert!((1.15..=1.25).contains(&ratio), "{w}/{k}: {ratio}");
                }
            }
        });
    }

    #[test]
    fn arms_json_lists_the_other_grip() {
        let db = memory();
        seed(&db).unwrap();
        let json = db.read(|r| arms_json(r)).unwrap();
        let attacks = member(&json, "attacks");
        let heavy = member(attacks, "mace/heavy-2h");
        assert_eq!(member(heavy, "base_momentum"), &Json::Int(1047));
        assert_eq!(member(heavy, "recover_ms"), &Json::Int(1000));
        let spear = member(attacks, "spear/light-1h");
        assert_eq!(member(spear, "windup_ms"), &Json::Int(183));
        let one = member(member(&json, "weapons"), "spear-1h");
        assert_eq!(member(one, "hands"), &Json::Int(1));
        assert_eq!(member(one, "grip_mm"), &Json::Int(1200));
        let Json::Arr(zones) = member(one, "zones") else {
            panic!("zones")
        };
        assert_eq!(zones.len(), 2);
        let Json::Obj(a) = attacks else { panic!() };
        assert_eq!(a.len(), 22);
        assert!(a.iter().all(|(k, _)| !k.starts_with("spear-1h/")));
    }
}
