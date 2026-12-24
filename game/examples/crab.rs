//! How the giant crab takes blows as a body of the game: `cargo run
//! --release -p duel --example crab [weapon:way:part[:attack[:charge]] ...]`. Each blow falls on a crab made anew,
//! standing at rest, and the line says what it did and how long it took.
use duel::schema::{Tissue, VoxelKey};
use duel::strike::{Placement, Request, Sample, Target};
use duel::{anatomy, arms, bodies, caps, creature, items, lab, plan, pose, schema, strike};
use std::collections::BTreeMap;
use std::time::Instant;

/// How fast a thing let fly goes, mm in a ms (about what its bow, gun or
/// arm gives it); none for what stays in the hand.
fn flown(weapon: &str) -> Option<f32> {
    Some(match weapon {
        "arrow" => 60.0,
        "javelin" | "throwing-knife" => 22.0,
        "round" => 370.0,
        "rifle-round" => 850.0,
        _ => return None,
    })
}

fn main() {
    let p = plan::of_kind(creature::CRAB).expect("the crab has a plan");
    let part = |name: &str| p.first + p.parts.iter().position(|q| q.name == name).unwrap_or_else(|| panic!("no part {name}")) as u8;
    let mut pose = pose::Pose::rest([0, 0, -1500], 0);
    pose.plan = creature::CRAB;
    let c = bodies::CLONE;
    // `weapon:way:part` words, else these: a way is `sweep` or `thrust`
    let given: Vec<String> = std::env::args().skip(1).collect();
    let usual = ["broadsword:sweep:body", "mace:sweep:body", "broadsword:sweep:leg-l-b-2", "mace:sweep:crusher-palm"].map(String::from);
    let blows = if given.is_empty() { usual.to_vec() } else { given };
    let names: Vec<&str> = p.parts.iter().map(|q| q.name.as_str()).collect();
    println!("parts {names:?}");
    for blow in &blows {
        let words: Vec<&str> = blow.split(':').collect();
        let attack = words.get(3).copied().unwrap_or("heavy");
        let [weapon, way, at] = words[..words.len().min(3)] else { panic!("a blow is weapon:way:part, not {blow}") };
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        lab::seed(&db).unwrap();
        let t = Instant::now();
        creature::set_kind(&db, c, creature::CRAB).unwrap();
        let made = t.elapsed();
        db.write(|tx| {
            for h in [bodies::LEFT, bodies::RIGHT] {
                if tx.holds.get(&(c, h))?.is_some() {
                    tx.holds.remove(&(c, h))?;
                }
            }
            Ok(())
        }).unwrap();
        let placed = db.read(|x| pose::place(x, c, &pose)).unwrap();
        let alive = |n: u8| db.read(|x| x.caps.get(&(c, n))).unwrap();
        println!("== {weapon} {way} on {at}: made in {made:.0?}, {} voxels, alive {:?}", placed.len(), alive(caps::ALIVE));
        let struck: Vec<[f32; 3]> = placed.iter().filter(|v| v.key.part == part(at)).map(|v| v.world_mm).collect();
        let m = [0, 1, 2].map(|i| struck.iter().map(|v| v[i]).sum::<f32>() / struck.len() as f32);
        let top = struck.iter().filter(|v| (v[0] - m[0]).abs() < 30.0 && (v[2] - m[2]).abs() < 30.0).map(|v| v[1]).fold(f32::MIN, f32::max);
        // (a fifth word: how far it was wound up, 0 to 1)
        let wound: f32 = words.get(4).map_or(1.0, |v| v.parse().expect("a share"));
        if items::give(&db, bodies::PLAYER, bodies::RIGHT, weapon, 1_000_000).is_err() {
            println!("   no such weapon");
            continue;
        }
        let row = db.read(|x| x.weapons.get(&weapon.to_string())).unwrap().unwrap();
        if row.hands == 2 {
            db.write(|tx| {
                let held = tx.holds.get(&(bodies::PLAYER, bodies::RIGHT))?.expect("just given");
                tx.holds.upsert((bodies::PLAYER, bodies::LEFT), held).map(|_| ())
            }).unwrap();
        }
        let len = row.length_mm as f32;
        let ms = db.read(|x| x.attacks.get(&(weapon.to_string(), attack.to_string()))).unwrap().map_or(200, |a| a.active_ms.max(1));
        for k in 0..4u64 {
            // down through it, the blade level; or point first from above
            let path = (0..17).map(|i| {
                let f = i as f32 / 16.0;
                if way == "sweep" {
                    let y = top + 120.0 - 420.0 * f;
                    Sample { base: [m[0], y, m[2] + len * 0.75], tip: [m[0], y, m[2] - len * 0.25] }
                } else {
                    let y = top + 120.0 - 420.0 * f;
                    Sample { base: [m[0], y + len, m[2]], tip: [m[0], y, m[2]] }
                }
            }).collect();
            let req = Request {
                attacker: bodies::PLAYER, weapon: weapon.into(), attack: attack.into(), variant: if attack == "shot" { "point".into() } else { way.into() }, speed_mm_s: 0,
                charge_pm: (wound * 1000.0) as i32, span_ms: flown(weapon).map_or(ms, |v| (420.0f32 / v).ceil() as i32), path, targets: vec![Target { body: c, at: Placement::Posed(pose) }], weapons: vec![], hand: None,
            };
            let t = Instant::now();
            match strike::apply(&db, &req, 1_000_000 + 5_000 * k, 1000) {
                Ok(s) => println!("   blow {k}: {:.0?}, cut {}, crushed {}, pieces {}, alive {:?}", t.elapsed(), s.removed, s.crushed, s.pieces.len(), alive(caps::ALIVE)),
                Err(e) => {
                    println!("   blow {k}: {e}");
                    break;
                }
            }
        }
        let mut left: BTreeMap<Tissue, i64> = BTreeMap::new();
        for v in &placed {
            *left.entry(v.row.tissue).or_default() -= 1;
        }
        let lo = VoxelKey { body: c, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
        let hi = VoxelKey { body: c, part: u8::MAX, x: i16::MAX, y: i16::MAX, z: i16::MAX };
        db.read(|x| {
            for row in x.voxels.range(lo..=hi) {
                *left.entry(row?.1.tissue).or_default() += 1;
            }
            Ok::<_, fold3::Error>(())
        }).unwrap();
        println!("   lost {left:?}");
        for (id, row) in db.read(|x| x.pieces.iter().collect::<fold3::Result<Vec<_>>>()).unwrap() {
            println!("   piece {id} of {}: {}", row.origin, db.read(|x| x.bodies.get(&id)).unwrap().map_or("?", |b| anatomy::name_of(b.root)));
        }
    }
}
