use super::*;
use crate::{arms, bodies, items, schema};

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
    let d = parse(&format!("{HEAD}voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).unwrap();
    let b = build(&d).unwrap();
    assert_eq!((b.row.grip_mm, b.row.length_mm), (80, 20));
    assert_eq!(b.row.parts.len(), 2);
}

#[test]
fn what_is_refused_says_why() {
    assert!(refused("voxel 0 0 0 steel 3 edge blade\n").contains("grip"));
    assert!(refused("voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\nvoxel 0 5 0 steel 3 edge blade\n").contains("not joined"));
    assert!(refused("voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 30 edge blade\n").contains("fill"));
    assert!(refused("voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 bronze 3 edge blade\n").contains("bronze"));
    assert!(refused("voxel 0 0 0 wood 20 grip -\nvoxel 0 -1 0 steel 3 edge blade\n").contains("not behind"));
    assert!(refused("voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\n").contains("zone blade has no voxels"));
    assert!(refused("voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 slice blade\n").contains("purpose"));
    let other = HEAD.replace("template sword", "template halberd");
    assert!(parse(&format!("{other}voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).and_then(|d| build(&d)).unwrap_err().contains("template"));
    let soft = HEAD.replace("material steel 7850", "material steel 7000");
    assert!(parse(&format!("{soft}voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 steel 3 edge blade\n")).and_then(|d| build(&d)).unwrap_err().contains("differ"));
}

#[test]
fn zones_follow_one_another_from_the_grip() {
    let two = HEAD.replace("template sword", "template hafted").replace(
        "zone blade edged\n",
        "material iron 7700 320 480 240 420 60 900 0 4000 850\nzone haft blunt\nzone head blunt area 1700\n",
    );
    let ok = format!("{two}voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 wood 20 plain haft\nvoxel 0 1 0 wood 20 plain -\nvoxel 0 2 0 iron 20 face head\nvoxel 1 2 0 iron 20 face head\n");
    let b = build(&parse(&ok).unwrap()).unwrap();
    let spans: Vec<(i32, i32, i32)> = b.row.zones.iter().map(|z| (z.from_mm, z.to_mm, z.contact_area)).collect();
    assert_eq!(spans, vec![(0, 40, 1900), (40, 60, 1700)]);
    assert_eq!(crate::force::family(&b.row), Some(crate::force::Family::Hafted));
    let bad = format!("{two}voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\nvoxel 0 0 0 iron 20 face head\nvoxel 0 1 0 wood 20 plain haft\n");
    assert!(build(&parse(&bad).unwrap()).unwrap_err().contains("from the grip outward"));
}

// ---------------------------------------------------------------------
// Slice 2

/// A design under a test's own name (the saved designs are one map for the
/// whole test run).
fn axe(name: &str, head_fill: i32) -> String {
    format!(
        "clash-weapon 1\nname {name}\nvoxel_mm 20\ntemplate hafted\n\
         material wood 700 60 95 30 85 300 0 0 1000 850\n\
         material iron 7700 320 480 240 420 60 900 0 4000 850\n\
         zone haft blunt\nzone head edged\n\
         voxel 0 -4 0 wood 20 grip -\nvoxel 0 -3 0 wood 20 grip -\nvoxel 0 -2 0 wood 20 grip -\nvoxel 0 -1 0 wood 20 grip -\n\
         voxel 0 0 0 wood 20 plain haft\nvoxel 0 1 0 wood 20 plain haft\n\
         voxel 0 2 0 wood 20 plain head\nvoxel 1 2 0 iron {head_fill} plain head\nvoxel 2 2 0 iron 4 edge head\n"
    )
}

#[test]
fn a_readout_gives_the_figures_and_the_blows_beside_the_template() {
    let j = readout(&axe("t-readout", 12)).unwrap().to_string();
    for want in ["\"weight_g\":", "\"balance_mm\":", "\"borrows\":\"mace\"", "\"attack\":\"heavy\"", "\"driven\":\"cut (a head on a haft)\""] {
        assert!(j.contains(want), "{want} in {j}");
    }
    // the edged head is as thick as its edge, not its haft
    assert!(j.contains("\"name\":\"head\",\"contact\":\"edged\",\"from_mm\":40,\"to_mm\":60,\"half_thickness_mm\":2"), "{j}");
    assert!(readout("clash-weapon 1\nname x\n").unwrap_err().contains("template"));
}

#[test]
fn a_saved_design_is_given_and_a_later_save_remakes_its_items() {
    let name = "t-saved-axe";
    remember(&axe(name, 12), None).unwrap();
    assert!(is_lab(name));
    assert_eq!(template_of(name).as_deref(), Some("hafted"));
    assert!(crate::items::model(name).is_some());
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    arms::seed(&db).unwrap();
    seed(&db).unwrap();
    seed_one(&db, name).unwrap();
    crate::items::give(&db, bodies::PLAYER, 1, name, 0).unwrap();
    crate::items::each_item_whole(&db);
    let held = db.read(|r| r.holds.get(&(bodies::PLAYER, 1))).unwrap().unwrap();
    // a heavier head, then one voxel more: the item in hand is remade
    remember(&axe(name, 20).replace("voxel 2 2 0 iron 4 edge head\n", "voxel 2 2 0 iron 4 edge head\nvoxel 2 3 0 iron 4 edge head\n"), None).unwrap();
    seed_one(&db, name).unwrap();
    let n = db.read(|r| crate::items::voxels_of(r, held)).unwrap().len();
    assert_eq!(n, 10, "remade as the design now is");
    crate::items::each_item_whole(&db);
    // the game's own names are not a design's
    assert!(check(&axe("broadsword", 12)).unwrap_err().contains("taken"));
    assert!(check(&axe("lab-falchion", 12)).unwrap_err().contains("taken"));
}

#[test]
fn every_weapon_the_lab_lists_opens_and_reads() {
    let j = list_json().to_string();
    let weapons: Vec<String> = match list_json() {
        paperdoll::Json::Obj(m) => match m.into_iter().find(|(k, _)| k == "weapons").unwrap().1 {
            paperdoll::Json::Arr(a) => a.into_iter().map(|w| if let paperdoll::Json::Str(s) = w { s } else { panic!() }).collect(),
            _ => panic!(),
        },
        _ => panic!(),
    };
    assert!(weapons.len() >= 15, "{j}");
    assert!(!weapons.iter().any(|w| w.contains("shield")), "{j}");
    // (slice 5: the three drawn looks that left a gap, the épée's and the
    // rapier's between hilt and blade and a morning star's spike, are
    // bridged, so every one opens joined)
    for w in &weapons {
        let text = starting_point(w).unwrap_or_else(|| panic!("{w} does not open"));
        if let Err(e) = readout(&text) {
            panic!("{w}: {e}\n{text}");
        }
    }
    assert!(starting_point("lab-falchion").unwrap().contains("name lab-falchion"));
    assert!(starting_point("round-shield").is_none());
}


// ---------------------------------------------------------------------
// Slice 3

fn built(template: &str, zones: &str, body: &str) -> Result<Built, String> {
    let text = format!(
        "clash-weapon 1\nname t\nvoxel_mm 20\ntemplate {template}\nmaterial steel 7850 400 600 300 500 50 1000 0 4000 850\nmaterial wood 700 60 95 30 85 300 0 0 1000 850\n{zones}{body}"
    );
    parse(&text).and_then(|d| build(&d))
}

/// A grip of `n` voxels, then `rows` rows of one zone's voxels.
fn shaft(n: i16, rows: i16, zone: &str, purpose: &str) -> String {
    let mut out = String::new();
    for y in -n..0 {
        out += &format!("voxel 0 {y} 0 wood 20 grip -\n");
    }
    for y in 0..rows {
        out += &format!("voxel 0 {y} 0 steel 3 {purpose} {zone}\n");
    }
    out
}

#[test]
fn each_template_refuses_a_shape_the_game_would_swing_as_another() {
    let blade = "zone b edged\n";
    let spearhead = "zone b piercing pointed\n";
    let stab = "zone b edged pointed\n";
    // a spear needs a spearhead
    assert!(built("spear", blade, &shaft(8, 30, "b", "edge")).unwrap_err().contains("spearhead"));
    assert!(built("spear", spearhead, &shaft(8, 30, "b", "point")).is_ok());
    // a dagger is short, edged and pointed
    assert!(built("dagger", blade, &shaft(5, 10, "b", "edge")).unwrap_err().contains("stabs"));
    assert!(built("dagger", stab, &shaft(5, 25, "b", "edge")).unwrap_err().contains("stabs"));
    assert!(built("dagger", stab, &shaft(5, 10, "b", "edge")).is_ok());
    // a sword is neither, and says which template it is
    assert!(built("sword", spearhead, &shaft(5, 30, "b", "point")).unwrap_err().contains("spear template"));
    assert!(built("sword", stab, &shaft(5, 10, "b", "edge")).unwrap_err().contains("dagger template"));
    // a hafted weapon is a haft and a head
    assert!(built("hafted", blade, &shaft(5, 30, "b", "edge")).unwrap_err().contains("haft"));
    let mut axe = shaft(5, 20, "h", "plain");
    axe += "voxel 0 20 0 steel 20 face k\nvoxel 1 20 0 steel 20 face k\n";
    assert!(built("hafted", "zone h blunt\nzone k blunt\n", &axe).is_ok());
    assert!(built("sword", "zone h blunt\nzone k blunt\n", &axe).unwrap_err().contains("hafted template"));
}

#[test]
fn the_grip_must_hold_the_templates_hands() {
    let blade = "zone b edged\n";
    assert!(built("sword", blade, &shaft(3, 30, "b", "edge")).unwrap_err().contains("at least 80 mm"));
    assert!(built("sword", blade, &shaft(4, 30, "b", "edge")).is_ok());
    assert!(built("great-sword", blade, &shaft(6, 50, "b", "edge")).unwrap_err().contains("two hands hold at least 140 mm"));
    assert!(built("great-sword", blade, &shaft(7, 50, "b", "edge")).is_ok());
    // every game weapon that is not a shield holds by its own template's rule
    for w in ["broadsword", "zweihander", "mace", "sledgehammer", "spear", "dagger", "katana", "axe"] {
        let text = starting_point(w).unwrap();
        build(&parse(&text).unwrap()).unwrap_or_else(|e| panic!("{w}: {e}"));
    }
}

#[test]
fn a_readout_warns_of_what_may_not_be_meant() {
    let warned = |template: &str, zones: &str, body: &str| -> String {
        let text = format!(
            "clash-weapon 1\nname t-warn\nvoxel_mm 20\ntemplate {template}\nmaterial steel 7850 400 600 300 500 50 1000 0 4000 850\nmaterial wood 700 60 95 30 85 300 0 0 1000 850\n{zones}{body}"
        );
        readout(&text).unwrap().to_string()
    };
    // an edged zone with no edge voxels
    let j = warned("sword", "zone b edged\n", &shaft(5, 40, "b", "plain"));
    assert!(j.contains("has no `edge` voxels"), "{j}");
    // the same, edged, and light beside the broadsword
    let j = warned("sword", "zone b edged\n", &shaft(5, 40, "b", "edge"));
    assert!(!j.contains("has no `edge` voxels"), "{j}");
    assert!(j.contains("under two fifths of the broadsword"), "{j}");
    // too long for one hand
    let j = warned("sword", "zone b edged\n", &shaft(5, 60, "b", "edge"));
    assert!(j.contains("long for one hand"), "{j}");
    // the falchion as shipped has nothing to warn of
    let text = FILES[0].1;
    let j = readout(text).unwrap().to_string();
    assert!(j.contains("\"warnings\":[]"), "{j}");
}

// ---------------------------------------------------------------------
// Slice 4: the test bench

fn bench(text: &str, target: &str, attack: &str, place: &str, way: &str, strength_pm: i32) -> Result<String, String> {
    let t = bench::Test { target: target.into(), attack: attack.into(), place: place.into(), way: way.into(), strength_pm };
    bench::run(text, &t).map(|j| j.to_string())
}

fn figure(j: &str, key: &str) -> i64 {
    let at = j.find(&format!("\"{key}\":")).unwrap_or_else(|| panic!("{key} in {j}")) + key.len() + 3;
    j[at..].split(|c| c == ',' || c == '}').next().unwrap().parse().unwrap()
}

fn falchion_text() -> &'static str {
    FILES.iter().find(|(n, _)| n.ends_with("lab-falchion.txt")).unwrap().1
}

/// A heavy cut cuts the bare chest and wounds it; the same cut on heavy
/// plate reaches no flesh, dents the plate and nicks the blade.
#[test]
fn the_bench_cuts_bare_flesh_and_plate_turns_the_blade() {
    let f = falchion_text();
    let bare = bench(f, "body", "heavy", "chest", "", 1000).unwrap();
    assert!(figure(&bare, "removed") > 0 && figure(&bare, "wounds") > 0, "{bare}");
    assert!(bare.contains("wound on the torso"), "{bare}");
    let plate = bench(f, "heavy-plate", "heavy", "chest", "", 1000).unwrap();
    assert_eq!(figure(&plate, "removed"), 0, "{plate}");
    assert!(figure(&plate, "armour_marked") > 0, "{plate}");
    assert!(figure(&plate, "weapon_gone") + figure(&plate, "weapon_marked") > 0, "{plate}");
    // the bench leaves nothing behind it: the design under test is gone
    assert!(items::model("lab-falchion").is_some());
    assert!(bench::model_under_test("lab-falchion").is_none());
}

/// A limb is cut through from its outer side, the body beside it spared;
/// a weaker arm cuts less deep.
#[test]
fn the_bench_cuts_a_limb_alone_and_strength_counts() {
    let f = falchion_text();
    let arm = bench(f, "body", "heavy", "forearm", "", 1000).unwrap();
    assert!(arm.contains("lower-left-arm") && !arm.contains("hips") && !arm.contains("torso"), "{arm}");
    let strong = bench(f, "body", "light", "thigh", "", 1000).unwrap();
    let weak = bench(f, "body", "light", "thigh", "", 200).unwrap();
    assert!(figure(&weak, "force") < figure(&strong, "force"), "{weak} vs {strong}");
}

/// Stone marks the blade; a timber post takes the blow.
#[test]
fn the_bench_meets_stone_and_timber() {
    let f = falchion_text();
    let stone = bench(f, "stone", "heavy", "", "", 1000).unwrap();
    assert!(figure(&stone, "weapon_marked") + figure(&stone, "weapon_gone") > 0, "{stone}");
    let post = bench(f, "post", "heavy", "", "", 1000).unwrap();
    assert!(figure(&post, "post_now") > figure(&post, "post_was"), "{post}");
}

/// A design not saved is tested as it stands (the axe, under its own name);
/// a stab is a stab.
#[test]
fn the_bench_tests_an_unsaved_design() {
    let a = axe("t-bench-axe", 12);
    let j = bench(&a, "body", "heavy", "upper-arm", "", 1000).unwrap();
    assert!(j.contains("t-bench-axe heavy (cut)"), "{j}");
    assert!(figure(&j, "removed") + figure(&j, "crushed") > 0, "{j}");
    assert!(items::model("t-bench-axe").is_none());
    let stab = bench(falchion_text(), "body", "heavy", "belly", "stab", 1000).unwrap();
    assert!(stab.contains("(stab)") && figure(&stab, "removed") > 0, "{stab}");
}

#[test]
fn the_bench_refuses_what_it_cannot_test() {
    let f = falchion_text();
    assert!(bench(f, "dragon", "heavy", "chest", "", 1000).unwrap_err().contains("no target"));
    assert!(bench(f, "body", "lunge", "chest", "", 1000).unwrap_err().contains("no attack"));
    assert!(bench(f, "body", "heavy", "elbow", "", 1000).unwrap_err().contains("no place"));
    assert!(bench(f, "body", "heavy", "chest", "smash", 1000).unwrap_err().contains("cut or stab"));
    assert!(bench(f, "body", "heavy", "chest", "", 9000).unwrap_err().contains("strength"));
    assert!(bench("clash-weapon 1\nname x\n", "body", "heavy", "chest", "", 1000).is_err());
}

/// Slice 5 survey: each old weapon's parts, their grams, their voxels, and
/// the fill each needs to keep its weight
/// (`cargo test -p duel --release port_survey -- --ignored --nocapture`).
#[test]
#[ignore]
fn port_survey() {
    let mut names: Vec<&str> = arms::weapon_ids();
    names.sort();
    names.dedup();
    for w in names {
        let row = arms::seed_row(w).unwrap();
        let Some(model) = items::model(w) else { println!("{w}: no model"); continue };
        if model.voxels.is_empty() { println!("{w}: no voxels"); continue }
        let mut line = format!("{w} (plate {}):", row.plate.is_some());
        for (i, p) in row.parts.iter().enumerate() {
            let n = model.voxels.iter().filter(|v| v.part == Some(i as u8)).count();
            let m = arms::seed_item_material(&p.material).unwrap();
            let g = arms::part_g(p, m.density);
            let fill = if n == 0 { f64::NAN } else { g as f64 * 1e6 / (400.0 * n as f64 * f64::from(m.density)) };
            line += &format!(" [{} {} {}g n{} fill {:.1}]", p.name, p.material, g, n, fill);
        }
        let none = model.voxels.iter().filter(|v| v.part.is_none()).count();
        println!("{line} unparted {none}");
    }
}

/// Slice 5: each old weapon beside its port, every figure the force model
/// reads and every attack's effective row, the references ported too
/// (`cargo test -p duel --release port_compare -- --ignored --nocapture`).
#[test]
#[ignore]
fn port_compare() {
    let db = schema::memory();
    arms::seed(&db).unwrap();
    let names: Vec<&str> = arms::weapon_ids().into_iter().filter(|w| port_text(w).is_some()).collect();
    let snapshot = |db: &fold3::schema::Db<schema::Arena>| {
        db.read(|r| -> fold3::Result<Vec<(String, Option<crate::force::Matter>, Vec<(String, Option<Attack>)>)>> {
            let mut out = Vec::new();
            for w in &names {
                let row = r.weapons.get(&w.to_string())?.unwrap();
                let m = crate::force::matter_in(r, &row)?;
                let mut atts = Vec::new();
                for (a, _) in arms::seed_attacks_of(w) {
                    atts.push((a.clone(), crate::force::effective(r, w, &a)?));
                }
                out.push((w.to_string(), m, atts));
            }
            Ok(out)
        })
        .unwrap()
    };
    let before = snapshot(&db);
    let mut built_info = Vec::new();
    for w in &names {
        let text = port_text(w).unwrap();
        let b = match parse(&text).and_then(|d| build(&d)) {
            Ok(b) => b,
            Err(e) => {
                println!("{w}: does not build: {e}");
                continue;
            }
        };
        let old = arms::seed_row(w).unwrap();
        let new = Weapon { parts: b.row.parts.clone(), zones: b.row.zones.clone(), grip_mm: b.row.grip_mm, length_mm: b.row.length_mm, ..old.clone() };
        built_info.push((w.to_string(), old.clone(), new.clone()));
        db.write(|tx| tx.weapons.upsert(w.to_string(), new.clone()).map(|_| ())).unwrap();
    }
    let after = snapshot(&db);
    for ((w, m0, a0), (_, m1, a1)) in before.iter().zip(after.iter()) {
        let (Some(m0), Some(m1)) = (m0, m1) else { println!("{w}: no matter"); continue };
        let pct = |a: i64, b: i64| if a == 0 { 0.0 } else { (b - a) as f64 * 100.0 / a as f64 };
        let mut line = format!(
            "{w}: mass {}->{} ({:+.1}%), turn {:+.1}%, head {}->{}",
            m0.mass_g, m1.mass_g, pct(m0.mass_g, m1.mass_g), pct(m0.turn, m1.turn), m0.head_mm, m1.head_mm
        );
        if let Some((_, old, new)) = built_info.iter().find(|(n, _, _)| n == w) {
            line += &format!(" | grip {}->{} length {}->{}", old.grip_mm, new.grip_mm, old.length_mm, new.length_mm);
            for (zo, zn) in old.zones.iter().zip(new.zones.iter()) {
                if zo != zn {
                    line += &format!(" | zone {}..{} h{} a{} -> {}..{} h{} a{}", zo.from_mm, zo.to_mm, zo.half_thickness_mm, zo.contact_area, zn.from_mm, zn.to_mm, zn.half_thickness_mm, zn.contact_area);
                }
            }
            if old.zones.len() != new.zones.len() {
                line += &format!(" | zones {} -> {}", old.zones.len(), new.zones.len());
            }
        }
        println!("{line}");
        for ((a, x), (_, y)) in a0.iter().zip(a1.iter()) {
            if x != y {
                let f = |o: &Option<Attack>| o.as_ref().map_or("-".to_string(), |a| format!("{} {}/{}/{}", a.base_momentum, a.windup_ms, a.active_ms, a.recover_ms));
                println!("    {a}: {} -> {}", f(x), f(y));
            }
        }
    }
}

#[test]
#[ignore]
fn port_columns() {
    for w in ["glaive", "sledgehammer", "mace", "spear", "pickaxe", "axe"] {
        let d = parse(&port_text(w).unwrap()).unwrap();
        let mut cols: std::collections::BTreeMap<(String, u8), std::collections::BTreeMap<usize, usize>> = Default::default();
        for v in &d.voxels {
            let n = d.voxels.iter().filter(|u| u.x == v.x && u.y == v.y).count();
            *cols.entry((format!("{:?}", v.zone), v.purpose)).or_default().entry(n).or_default() += 1;
        }
        println!("{w}: {cols:?}");
    }
}

#[test]
#[ignore]
fn port_gaps() {
    for w in ["epee", "rapier", "morning-star"] {
        let d = parse(&port_text(w).unwrap()).unwrap();
        let (x0, x1) = (d.voxels.iter().map(|v| v.x).min().unwrap(), d.voxels.iter().map(|v| v.x).max().unwrap());
        let (y0, y1) = (d.voxels.iter().map(|v| v.y).min().unwrap(), d.voxels.iter().map(|v| v.y).max().unwrap());
        println!("{w}: x {x0}..{x1} y {y0}..{y1}");
        for y in (y0..=y1).rev() {
            let mut line = format!("{y:4} ");
            for x in x0..=x1 {
                let zs: Vec<i16> = d.voxels.iter().filter(|v| v.x == x && v.y == y).map(|v| v.z).collect();
                line.push(match zs.len() { 0 => '.', 1 if zs[0] == 0 => '#', 1 => if zs[0] > 0 { '+' } else { '-' }, _ => '%' });
            }
            println!("{line}");
        }
        for y in [-3i16, -2, -1, 0, 1, 2, 35, 36, 37] {
            let row: Vec<(i16, i16)> = d.voxels.iter().filter(|v| v.y == y).map(|v| (v.x, v.z)).collect();
            println!("  {w} y{y}: {row:?}");
        }
    }
}

#[test]
#[ignore]
fn port_parts() {
    for w in ["rapier", "broadsword"] {
        let old = arms::seed_row(w).unwrap();
        let b = build(&parse(&port_text(w).unwrap()).unwrap()).unwrap();
        println!("{w} old:");
        for p in &old.parts { println!("  {} {}..{} w{} t{} {}", p.name, p.from_mm, p.to_mm, p.width_mm, p.thickness_mm, p.material); }
        println!("{w} new (grip {}):", b.row.grip_mm);
        for p in &b.row.parts { println!("  {} {}..{} w{} t{} {}", p.name, p.from_mm, p.to_mm, p.width_mm, p.thickness_mm, p.material); }
    }
}
