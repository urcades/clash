use super::*;
use crate::{arms, bodies, schema};

fn falchion() -> &'static Built {
    shipped().iter().find(|b| b.name == "lab-falchion").unwrap()
}

/// The file's voxels weighed directly: 20 × 20 × fill mm³ at density.
fn direct_g(text: &str) -> i64 {
    let d = parse(text).unwrap();
    let density = |k: &str| d.materials.iter().find(|(n, _)| n == k).unwrap().1.density;
    let mm3_kg: i64 = d
        .voxels
        .iter()
        .map(|v| i64::from(VOXEL_MM * VOXEL_MM * v.fill) * i64::from(density(&v.material)))
        .sum();
    mm3_kg / 1_000_000
}

#[test]
fn the_falchion_is_built_from_its_voxels() {
    let b = falchion();
    assert_eq!(b.template, "sword");
    assert_eq!(b.row.grip_mm, 120, "five grip rows behind the first zone");
    assert_eq!(b.row.length_mm, 700, "35 rows of blade");
    assert_eq!(b.row.hands, 1);
    assert_eq!(b.row.zones.len(), 1);
    let z = &b.row.zones[0];
    assert_eq!((z.from_mm, z.to_mm, z.contact), (0, 700, Contact::Edged));
    assert_eq!(z.half_thickness_mm, 2, "a 4 mm spine");
    assert_eq!(b.model.centre0_mm, 10, "row 0's centre 10 mm past the base");
    assert!(b.model.voxels.iter().all(|v| v.part.is_some_and(|p| usize::from(p) < b.row.parts.len())));
    assert!(b.model.voxels.iter().filter(|v| v.y < 0).all(|v| v.zone == NO_ZONE));
    assert!(b.model.voxels.iter().filter(|v| v.y >= 0).all(|v| v.zone == 0));
    assert_eq!(b.attacks, arms::seed_attacks_of("broadsword"));
}

#[test]
fn its_weight_is_its_voxels_weight() {
    let text = FILES.iter().find(|(p, _)| p.ends_with("lab-falchion.txt")).unwrap().1;
    let b = falchion();
    let w = arms::weight_g(&b.row, &|n: &str| arms::seed_item_material(n));
    let direct = direct_g(text);
    // each part rounds its grams down once
    assert!(w <= direct && direct - w < b.row.parts.len() as i64, "parts {w} g, voxels {direct} g");
    assert!((1_000..1_600).contains(&w), "a one-handed falchion's weight, {w} g");
}

#[test]
fn every_voxel_carries_its_own_part_and_the_parts_cover_them() {
    let b = falchion();
    for (i, p) in b.row.parts.iter().enumerate() {
        let mine: Vec<&ModelVoxel> = b.model.voxels.iter().filter(|v| v.part == Some(i as u8)).collect();
        assert!(!mine.is_empty(), "part {} carries no voxel", p.name);
        let rows: std::collections::BTreeSet<i16> = mine.iter().map(|v| v.y).collect();
        assert_eq!(p.width_mm as usize, mine.len() / rows.len() * VOXEL_MM as usize, "{}", p.name);
        assert_eq!((p.to_mm - p.from_mm) as usize, rows.len() * VOXEL_MM as usize, "{}", p.name);
    }
}

#[test]
fn it_is_seeded_given_and_its_blows_are_its_own() {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    arms::seed(&db).unwrap();
    seed(&db).unwrap();
    let row = db.read(|r| r.weapons.get(&"lab-falchion".to_string())).unwrap().unwrap();
    assert_eq!(row, falchion().row);
    // the force model derives its blows from its own matter
    let (mine, sword) = db
        .read(|r| -> fold3::Result<_> {
            Ok((
                crate::force::effective(r, "lab-falchion", "heavy")?.unwrap(),
                crate::force::effective(r, "broadsword", "heavy")?.unwrap(),
            ))
        })
        .unwrap();
    assert_ne!(mine, sword, "the falchion's matter is not the broadsword's");
    // the arms frame says it is a lab weapon
    let json = db.read(|r| arms::arms_json(r)).unwrap().to_string();
    assert!(json.contains("\"lab\":\"sword\""), "{json}");
    crate::items::give(&db, bodies::PLAYER, 1, "lab-falchion", 0).unwrap();
    let held = db.read(|r| r.holds.get(&(bodies::PLAYER, 1))).unwrap().unwrap();
    let n = db.read(|r| crate::items::voxels_of(r, held)).unwrap().len();
    assert_eq!(n, falchion().model.voxels.len());
    // seeding again changes nothing
    arms::seed(&db).unwrap();
    seed(&db).unwrap();
    crate::items::each_item_whole(&db);
}

const HEAD: &str = "clash-weapon 1\nname t\nvoxel_mm 20\ntemplate sword\nmaterial steel 7850 400 600 300 500 50 1000 0 4000 850\nmaterial wood 700 60 95 30 85 300 0 0 1000 850\nzone blade edged\n";

fn refused(body: &str) -> String {
    let text = format!("{HEAD}{body}");
    match parse(&text).and_then(|d| build(&d)) {
        Ok(_) => panic!("built: {body}"),
        Err(e) => e,
    }
}

#[test]
fn a_small_design_builds() {
    let d = parse(&format!("{HEAD}voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).unwrap();
    let b = build(&d).unwrap();
    assert_eq!((b.row.grip_mm, b.row.length_mm), (20, 20));
    assert_eq!(b.row.parts.len(), 2);
}

#[test]
fn what_is_refused_says_why() {
    assert!(refused("voxel 0 0 0 steel 3 edge blade\n").contains("grip"));
    assert!(refused("voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\nvoxel 0 5 0 steel 3 edge blade\n").contains("not joined"));
    assert!(refused("voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 30 edge blade\n").contains("fill"));
    assert!(refused("voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 bronze 3 edge blade\n").contains("bronze"));
    assert!(refused("voxel 0 0 0 wood 20 grip -\nvoxel 0 -1 0 steel 3 edge blade\n").contains("not behind"));
    assert!(refused("voxel 0 -1 0 wood 20 grip -\n").contains("zone blade has no voxels"));
    assert!(refused("voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 slice blade\n").contains("purpose"));
    let other = HEAD.replace("template sword", "template halberd");
    assert!(parse(&format!("{other}voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).and_then(|d| build(&d)).unwrap_err().contains("template"));
    let soft = HEAD.replace("material steel 7850", "material steel 7000");
    assert!(parse(&format!("{soft}voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).and_then(|d| build(&d)).unwrap_err().contains("differ"));
}

#[test]
fn zones_follow_one_another_from_the_grip() {
    let two = HEAD.replace(
        "zone blade edged\n",
        "material iron 7700 320 480 240 420 60 900 0 4000 850\nzone haft blunt\nzone head blunt area 1700\n",
    );
    let ok = format!("{two}voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 wood 20 plain haft\nvoxel 0 1 0 wood 20 plain -\nvoxel 0 2 0 iron 20 face head\nvoxel 1 2 0 iron 20 face head\n");
    let b = build(&parse(&ok).unwrap()).unwrap();
    let spans: Vec<(i32, i32, i32)> = b.row.zones.iter().map(|z| (z.from_mm, z.to_mm, z.contact_area)).collect();
    assert_eq!(spans, vec![(0, 40, 1900), (40, 60, 1700)]);
    assert_eq!(crate::force::family(&b.row), Some(crate::force::Family::Hafted));
    let bad = format!("{two}voxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 iron 20 face head\nvoxel 0 1 0 wood 20 plain haft\n");
    assert!(build(&parse(&bad).unwrap()).unwrap_err().contains("from the grip outward"));
}
