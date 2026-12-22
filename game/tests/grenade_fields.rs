//! Exercise grenade damage through the game entry points and the committed feeds.
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Mutex, mpsc};

use duel::{
    armour, arms,
    bodies::{self, CLONE, PLAYER},
    grenade, place,
    schema::{self, Stance},
    strike,
};

// The burst feed and thrown-grenade list are process-wide.
static BURSTS: Mutex<()> = Mutex::new(());

fn standing(pos_mm: [i32; 3], yaw_mrad: i32) -> Stance {
    Stance { pos_mm, yaw_mrad, pitch_mrad: 0, roll_mrad: 0, posture: bodies::STANDING }
}

#[test]
fn thrown_grenade_obeys_cover_and_the_separate_pressure_radius() {
    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _hall = place::Here::set(place::index_of("hall").unwrap());
    // Translate the same throw along the west gallery. At 5 m, the
    // alcove wall stops fragments. At 3 m the pressure still reaches.
    for (z, distance, expected) in
        [(2000, 5000, Some(grenade::FRAG_ROUND)), (-5000, 5000, None), (-5700, 3000, Some(strike::FALL))]
    {
        let db = schema::memory();
        arms::seed(&db).unwrap();
        bodies::spawn(&db, PLAYER, "thrower").unwrap();
        bodies::spawn(&db, CLONE, "target").unwrap();
        db.write(|tx| {
            tx.stance.upsert(PLAYER, standing([1000, 0, z], 0))?;
            tx.stance.upsert(CLONE, standing([-22_000, 0, z - distance], 0))?;
            grenade::stock(tx, PLAYER, 1)
        })
        .unwrap();

        let now = 1_000_000;
        let item = grenade::prime(&db, PLAYER, now - grenade::COOK_MS).unwrap();
        grenade::lob(&db, PLAYER, item, [1000, 1000, z], [-1000, 0, 0], [0; 3], false, now - 3000).unwrap();
        let at = [-22_000, 1000, z];
        grenade::burst(&db, item, at, now).unwrap();
        assert!(grenade::burst(&db, item, at, now).is_err());
        assert_eq!(grenade::fuse_left(item, now), None);

        db.read(|r| {
            assert!(!r.items.contains(&item).unwrap() && !r.loosed.contains(&item).unwrap());
            assert!(!r.deaths.contains(&CLONE).unwrap());
            let hits: Vec<_> = r.strikes.iter().map(|v| v.unwrap().1).collect();
            let bleeding = r.wounds.iter().any(|v| {
                let ((body, _), w) = v.unwrap();
                body == CLONE && w.drain > 0
            });
            assert_eq!(bleeding, expected.is_some(), "bleeding at z={z}");
            assert_eq!(hits.len(), usize::from(expected.is_some()), "one field per exposed body at z={z}");
            if let Some(weapon) = expected {
                let hit = &hits[0];
                assert_eq!(hit.targets, [CLONE]);
                assert_eq!(hit.weapon, weapon);
                assert!(hit.removed + hit.crushed > 0);
                if weapon == grenade::FRAG_ROUND {
                    assert_eq!(hit.attacker, PLAYER);
                }
            }
        });
    }
}

#[test]
fn chain_outlives_a_subscription_and_records_each_death_once() {
    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    // Drop one subscription synchronously at the first death, while
    // another observer keeps receiving the rest of the chain.
    let (left, departed) = mpsc::channel();
    let mut page = None;
    let db = schema::Arena::memory()
        .version(schema::SCHEMA_VERSION)
        .commit_hook(move |r| {
            if let Some((body, _)) = r.deaths.iter().next().transpose().unwrap() {
                if page.take().is_some() {
                    left.send(body).unwrap();
                }
            } else if page.is_none() {
                page = Some(r.strikes.subscribe());
            }
        })
        .build()
        .unwrap();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    let neighbour = CLONE + 1;
    bodies::spawn(&db, neighbour, "nearby").unwrap();
    db.write(|tx| {
        for (body, x) in [(CLONE, 70_000), (neighbour, 70_500)] {
            armour::set_suit(tx, body, armour::whole(armour::POWER))?;
            grenade::stock(tx, body, 2)?;
            tx.stance.upsert(body, standing([x, 3000, 8900], 0))?;
        }
        Ok(())
    })
    .unwrap();

    let (items, shots, deaths, wounds) =
        db.read(|r| (r.items.subscribe(), r.strikes.subscribe(), r.deaths.subscribe(), r.wounds.subscribe()));
    let worn: BTreeSet<_> = [CLONE, neighbour]
        .into_iter()
        .flat_map(|body| db.read(|r| grenade::worn(r, body)).unwrap())
        .map(|(_, item)| item)
        .collect();
    assert_eq!(worn.len(), 4);
    let first = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;
    let at = [70_130, 3940, 8805];
    grenade::set_off(&db, first, at, 1_000_001).unwrap();
    let bursts = grenade::take_booms();
    assert_eq!(bursts.len(), worn.len());
    assert_eq!(bursts[0], at);

    let mut consumed = BTreeSet::new();
    while let Some(c) = items.try_recv().unwrap() {
        for (id, edit) in c.changes {
            if worn.contains(&id) && edit.after().is_none() {
                assert!(consumed.insert(id), "detonated twice: {id}");
            }
        }
    }
    assert_eq!(consumed, worn);
    let mut killed = BTreeMap::new();
    while let Some(c) = deaths.try_recv().unwrap() {
        for (body, edit) in c.changes {
            assert!(edit.before().is_none() && edit.after().is_some());
            if killed.is_empty() {
                assert_eq!(departed.try_recv().unwrap(), body);
            }
            assert!(killed.insert(body, c.epoch).is_none());
        }
    }
    assert_eq!(killed.len(), 2);
    assert_ne!(killed[&CLONE], killed[&neighbour]);

    let mut lethal = BTreeMap::new();
    let mut counts = BTreeMap::new();
    while let Some(c) = shots.try_recv().unwrap() {
        for (_, edit) in c.changes {
            let Some(hit) = edit.after() else { continue };
            assert_eq!(hit.targets.len(), 1);
            let body = hit.targets[0];
            let count = counts.entry((body, hit.weapon.clone())).or_insert(0);
            *count += 1;
            assert!(*count <= bursts.len(), "per-fragment strike on {body}");
            if killed.get(&body) == Some(&c.epoch) {
                lethal.insert(body, c.epoch);
            }
        }
    }
    // The lethal strike and death commit together. Later fragments can
    // still dismember the corpse, but must never replace the death.
    assert_eq!(lethal, killed);
    let mut injured = BTreeSet::new();
    while let Some(c) = wounds.try_recv().unwrap() {
        for ((body, _), edit) in c.changes {
            if let Some(&death) = killed.get(&body) {
                if c.epoch <= death && edit.after().is_some_and(|w| w.drain > 0) {
                    injured.insert(body);
                }
            }
        }
    }
    assert_eq!(injured, BTreeSet::from([CLONE, neighbour]));
    assert!(
        db.read(|r| r.pieces.iter().any(|row| {
            let (_, piece) = row.unwrap();
            piece.kind == schema::Kind::Piece && killed.contains_key(&piece.origin)
        })),
        "the burst should detach actual anatomy"
    );
}

#[test]
fn a_rifle_shot_explodes_both_carriers_belts_once_even_after_the_first_dies() {
    use duel::{bandage, build, gun, kits, pose::Pose, shot};
    use strike::{Placement, Request, Sample, Target, Winds};

    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    // Shellshock's 28.3 m belt shot. Skipping all work at death used to
    // lose the fourth burst on this seed. The shooter is out of range.
    let db = schema::memory();
    let now = 1_000_008;
    let shooter = Pose::rest([60_281, 3000, 40_278], 393);
    let target = Pose::rest([71_106, 3000, 14_144], 1963);
    let bystander = Pose::rest([73_200, 3000, 14_550], 1571);
    let slight = build::named("slight").unwrap();
    let kit = kits::KITS.iter().find(|k| k.name == "trooper").unwrap();
    arms::seed(&db).unwrap();
    for (body, name, pose) in [(PLAYER, "rifle", shooter), (CLONE, "target", target), (5, "nearby", bystander)] {
        db.write(|tx| build::write(tx, body, &slight)).unwrap();
        bodies::spawn(&db, body, name).unwrap();
        db.write(|tx| {
            kits::arm(tx, body, kit, &slight)?;
            bandage::stock(tx, body, bandage::START)?;
            grenade::stock(tx, body, grenade::START)?;
            tx.stance.upsert(body, standing(pose.pos_mm, pose.yaw_mrad))
        })
        .unwrap();
    }
    let from = [shooter.pos_mm[0], 4250, shooter.pos_mm[2]];
    let aim = [target.pos_mm[0], 4040, target.pos_mm[2]];
    let delta = [0, 1, 2].map(|i| f64::from(aim[i] - from[i]));
    let distance = delta.iter().map(|x| x * x).sum::<f64>().sqrt();
    let direction = delta.map(|x| x / distance);
    let fire = gun::Fire {
        body: PLAYER,
        round: gun::KIT_FIRST + 1,
        from,
        dir: direction.map(|x| (x * 1000.).round() as i32),
        body_mm_s: [0; 3],
        charged: false,
    };
    gun::fire(&db, &fire, now - 34).unwrap();
    let at = |mm: i32| [0, 1, 2].map(|i| (f64::from(aim[i]) + direction[i] * f64::from(mm)).round() as f32);
    let req = Request {
        attacker: PLAYER,
        weapon: gun::RIFLE_ROUND.into(),
        attack: shot::ATTACK.into(),
        variant: shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms: 1,
        path: (-4..=4).map(|i| Sample { base: at(100 * i - 15), tip: at(100 * i) }).collect(),
        targets: vec![Target { body: CLONE, at: Placement::Posed(target) }],
        weapons: Vec::new(),
        hand: None,
    };
    let start = db.snapshot().epoch();
    strike::apply_shot(&db, fire.round, &req, &Winds::full(), now).unwrap();
    // This seed used to commit 21 times. The carrier and the bystander
    // both break up, but their final repeat blows can now be omitted.
    assert!(db.snapshot().epoch() - start < 21);
    let bursts = grenade::take_booms();
    assert_eq!(bursts.len(), 4);
    assert!(bursts[0][0] < 72_000, "the bullet hits the original carrier first");
    assert_eq!(bursts.iter().filter(|p| p[0] < 72_000).count(), 2);
    db.read(|r| {
        let death = r.deaths.get(&CLONE).unwrap().unwrap();
        assert_eq!(death.attacker, PLAYER);
        assert_eq!(death.weapon, gun::RIFLE_ROUND);
        let pieces =
            r.pieces.iter().map(Result::unwrap).filter(|(_, p)| p.kind == schema::Kind::Piece && p.origin == CLONE).count();
        assert!(pieces >= 12, "the carrier's own belt must break up the body ({pieces} pieces)");
        assert!(r.deaths.contains(&5).unwrap());
        assert!(grenade::worn(r, CLONE).unwrap().is_empty() && grenade::worn(r, 5).unwrap().is_empty());
        assert_eq!(grenade::worn(r, PLAYER).unwrap().len(), 2);
    });
}

#[test]
fn another_grenade_after_death_changes_the_body_without_changing_the_kill() {
    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let db = schema::memory();
    arms::seed(&db).unwrap();
    bodies::spawn(&db, PLAYER, "carrier").unwrap();
    db.write(|tx| {
        tx.stance.upsert(PLAYER, standing([0, 0, 3000], 0))?;
        grenade::stock(tx, PLAYER, 1)
    })
    .unwrap();
    let item = || db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
    let at = [350, 1200, 3000];
    let now = 1_000_000;
    grenade::set_off(&db, item(), at, now).unwrap();
    for i in 1..=40 {
        if db.read(|r| r.deaths.contains(&PLAYER)).unwrap() {
            break;
        }
        duel::blood::pulse(&db, &[PLAYER], now + i * 250).unwrap();
    }
    let death = || db.read(|r| r.deaths.get(&PLAYER)).unwrap().unwrap();
    let died = death();
    let count = || db.read(|r| r.voxels.iter().map(Result::unwrap).filter(|(k, _)| k.body == PLAYER).count());
    let before = count();
    let harms = || db.read(|r| r.harms.iter().map(Result::unwrap).collect::<Vec<_>>());
    let original_credit = harms();
    // A different attacker must not steal the kill or extend the credit window.
    bodies::spawn(&db, CLONE, "late").unwrap();
    let old: Vec<_> = db.read(|r| r.voxels.iter().map(Result::unwrap).filter(|(k, _)| k.body == PLAYER).map(|(k, _)| k).collect());
    db.write(|tx| {
        for k in &old {
            tx.paint_body.upsert(k.clone(), 1)?
        }
        grenade::stock(tx, CLONE, 1)
    })
    .unwrap();
    let second = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;
    grenade::set_off(&db, second, at, now + 10250).unwrap();
    assert_eq!(grenade::take_booms(), [at, at]);
    assert_eq!(death(), died);
    assert!(count() < before);
    assert_eq!(harms(), original_credit);
    db.read(|r| {
        let detached: BTreeSet<_> = r
            .pieces
            .iter()
            .map(Result::unwrap)
            .filter(|(_, p)| p.origin == PLAYER && p.kind == schema::Kind::Piece && p.born_ms > now)
            .map(|(id, _)| id)
            .collect();
        let mut seen = BTreeSet::new();
        let mut owners = BTreeSet::new();
        for (k, _) in r.voxels.iter().map(Result::unwrap) {
            if k.body != PLAYER && !detached.contains(&k.body) {
                continue;
            }
            owners.insert(k.body);
            assert_eq!(r.paint_body.get(&k).unwrap(), Some(1));
            let original = schema::VoxelKey { body: PLAYER, ..k };
            assert!(old.binary_search(&original).is_ok());
            assert!(seen.insert(original), "a tissue cell must not survive in two pieces");
        }
        assert!(seen.len() < before, "some tissue should actually be removed");
        assert!(detached.is_subset(&owners), "every new piece has real voxels");
        for (k, _) in r.paint_body.iter().map(Result::unwrap) {
            assert!(r.voxels.contains(&k).unwrap(), "orphaned body paint");
        }
        for ((owner, _), _) in r.wounds.iter().map(Result::unwrap) {
            if detached.contains(&owner) || owner == PLAYER {
                assert!(owners.contains(&owner), "wound on a missing body");
            }
        }
    });
}

#[test]
fn contact_bursts_keep_immediate_deaths_and_tissue_loss_within_ten_percent() {
    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _field = place::Here::set(place::index_of("field").unwrap());
    // Paired reference from 5a850fe, summed over 12 angles, four ranges
    // and both suits per height. A loss includes tissue on detached pieces.
    // Score before the first blood pulse. Eventual survival masks weak hits.
    for (h, kills, loss) in [(1200, 56, 525_357), (900, 24, 406_078), (100, 16, 200_848)] {
        let mut dead = 0_usize;
        let mut lost = 0_usize;
        for d in [200., 350., 500., 700.] {
            for i in 0..12 {
                let a = std::f64::consts::TAU * i as f64 / 12.;
                let at = [(d * a.cos()).round() as i32, h, 3000 + (d * a.sin()).round() as i32];
                for power in [false, true] {
                    let db = schema::memory();
                    arms::seed(&db).unwrap();
                    bodies::spawn(&db, PLAYER, "target").unwrap();
                    db.write(|tx| {
                        tx.stance.upsert(PLAYER, standing([0, 0, 3000], 0))?;
                        if power {
                            armour::set_suit(tx, PLAYER, armour::whole(armour::POWER))?;
                        }
                        grenade::stock(tx, PLAYER, 1)
                    })
                    .unwrap();
                    let item = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
                    let count = || db.read(|r| r.voxels.iter().map(Result::unwrap).filter(|(k, _)| k.body == PLAYER).count());
                    let before = count();
                    grenade::set_off(&db, item, at, 1_000_000 + i).unwrap();
                    assert_eq!(grenade::take_booms(), [at]);
                    dead += usize::from(db.read(|r| r.deaths.contains(&PLAYER)).unwrap());
                    lost += before - count();
                }
            }
        }
        eprintln!("{h} mm, {dead}/96 immediately dead, {lost} cells lost");
        assert!(10 * dead.abs_diff(kills) <= kills, "{h} mm, {dead} deaths vs {kills}");
        assert!(10 * lost.abs_diff(loss) <= loss, "{h} mm, {lost} cells lost vs {loss}");
    }
}

#[test]
fn corpse_bursts_keep_tissue_loss_and_piece_counts_at_range() {
    use duel::{bandage, build, kits};
    let _guard = BURSTS.lock().unwrap_or_else(|e| e.into_inner());
    let _field = place::Here::set(place::index_of("field").unwrap());
    let slight = build::named("slight").unwrap();
    let kit = kits::KITS.iter().find(|k| k.name == "trooper").unwrap();
    // The reviewer's corpse2 fixture. An intact body already marked dead
    // isolates the second strike from what killed the fighter. Compare
    // tissue removed from that body and detached pieces larger than one cell.
    // Reference totals on bf8fac9 over ten bearings, per suit and range.
    for (power, distance, height, cells, pieces) in [
        (false, 700, 1000, 58_269_usize, 153_usize),
        (false, 1500, 100, 44_995, 200),
        (true, 700, 1000, 50_983, 138),
        (true, 1500, 100, 38_960, 159),
    ] {
        let (mut lost, mut detached) = (0_usize, 0_usize);
        for i in 0..10 {
            let db = schema::memory();
            arms::seed(&db).unwrap();
            for (body, pos) in [(PLAYER, [-14000, 0, -14000]), (CLONE, [0, 0, 3000])] {
                db.write(|tx| build::write(tx, body, &slight)).unwrap();
                bodies::spawn(&db, body, "f").unwrap();
                db.write(|tx| {
                    kits::arm(tx, body, kit, &slight)?;
                    bandage::stock(tx, body, bandage::START)?;
                    grenade::stock(tx, body, grenade::START)?;
                    tx.stance.upsert(body, standing(pos, 0))
                })
                .unwrap();
            }
            let belt = db.read(|r| grenade::worn(r, CLONE)).unwrap();
            let death = schema::Death {
                attacker: PLAYER, weapon: "x".into(), attack: "shot".into(), variant: "point".into(),
                cause: schema::Cause::Heart, contact: schema::Contact::Piercing, eye: false,
                at_ms: 999_000, part: schema::NO_PART, inner: false, how: 0,
            };
            db.write(|tx| {
                for &(_, item) in &belt {
                    tx.items.remove(&item)?;
                }
                if power {
                    armour::set_suit(tx, CLONE, armour::whole(armour::POWER))?;
                } else {
                    armour::undress(tx, CLONE)?;
                }
                tx.deaths.upsert(CLONE, death.clone())
            })
            .unwrap();
            let measure = || db.read(|r| {
                let mut counts = BTreeMap::new();
                for (k, _) in r.voxels.iter().map(Result::unwrap) {
                    *counts.entry(k.body).or_insert(0_usize) += 1;
                }
                let parts = r.pieces.iter().map(Result::unwrap)
                    .filter(|(id, p)| p.origin == CLONE && p.kind == schema::Kind::Piece && counts.get(id).copied().unwrap_or(0) > 1)
                    .count();
                (counts.get(&CLONE).copied().unwrap_or(0), parts)
            });
            let before = measure();
            let a = i as f64 * 0.62832; // same rounded angle step and truncation as the paired survey
            let at = [(f64::from(distance) * a.cos()) as i32, height, 3000 + (f64::from(distance) * a.sin()) as i32];
            let item = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
            grenade::set_off(&db, item, at, 1_010_000 + i * 977).unwrap();
            assert_eq!(grenade::take_booms(), [at]);
            assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap(), Some(death));
            let after = measure();
            lost += before.0 - after.0;
            detached += after.1 - before.1;
        }
        println!("corpse power={power} range={distance} mm: lost={lost} pieces={detached}");
        assert!(lost.abs_diff(cells) * 10 <= cells, "power={power} range={distance} cells={lost} vs {cells}");
        assert!(detached.abs_diff(pieces) * 10 <= pieces, "power={power} range={distance} pieces={detached} vs {pieces}");
    }
}
