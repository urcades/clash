use std::sync::{
    Arc,
    atomic::{AtomicU32, Ordering},
};

use duel::{
    armour, arms,
    bodies::{self, CLONE},
    grenade, place,
    schema::{self, Stance},
    strike,
};

// The burst feed is shared within this test process.
static BURSTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn nested_blasts_finish_after_an_observer_leaves_and_stop_striking_the_dead() {
    let _guard = BURSTS.lock().unwrap();
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let left_on = Arc::new(AtomicU32::new(0));
    let left = Arc::clone(&left_on);
    let mut observer = None;
    let db = schema::Arena::memory()
        .version(schema::SCHEMA_VERSION)
        .commit_hook(move |r| {
            if left.load(Ordering::Relaxed) != 0 {
                return;
            }
            if let Some((body, _)) = r.deaths.iter().next().transpose().unwrap() {
                assert!(observer.take().is_some());
                left.store(body, Ordering::Relaxed);
            } else if observer.is_none() {
                observer = Some(r.strikes.subscribe());
            }
        })
        .build()
        .unwrap();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    bodies::spawn(&db, CLONE + 1, "nearby").unwrap();
    db.write(|tx| {
        for (body, x) in [(CLONE, 70_000), (CLONE + 1, 70_500)] {
            armour::set_suit(tx, body, armour::whole(armour::POWER))?;
            grenade::stock(tx, body, 2)?;
            tx.stance.upsert(
                body,
                Stance {
                    pos_mm: [x, 3000, 8900],
                    yaw_mrad: 0,
                    pitch_mrad: 0,
                    roll_mrad: 0,
                    posture: 0,
                },
            )?;
        }
        Ok(())
    })
    .unwrap();

    // One explicit detonation. This item and time select a fragment pattern
    // that sets off both fighters' belts and kills one during the inner burst.
    let (_, item) = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0];
    let (shots, deaths, wounds) = db.read(|r| {
        (
            r.strikes.subscribe(),
            r.deaths.subscribe(),
            r.wounds.subscribe(),
        )
    });
    grenade::set_off(&db, item, [70_130, 3940, 8805], 1_000_001).unwrap();
    // Position and order of the four bursts from the same input on main.
    assert_eq!(
        grenade::take_booms(),
        [
            [70130, 3940, 8805],
            [69920, 3910, 8820],
            [70420, 3990, 8860],
            [70580, 3970, 8860],
        ]
    );

    // A second observer sees each killing strike and the corresponding
    // death in the same commit, including the death after the first leaves.
    let mut killed = Vec::new();
    while let Some(c) = deaths.try_recv().unwrap() {
        for (body, edit) in c.changes {
            assert!(edit.before().is_none() && edit.after().is_some());
            killed.push((body, c.epoch));
        }
    }
    assert_eq!(killed.len(), 2);
    assert_eq!([killed[0].0, killed[1].0], [CLONE + 1, CLONE]);
    assert_eq!(left_on.load(Ordering::Relaxed), killed[0].0);
    assert!(killed[0].1 < killed[1].1);

    let mut last_hit = std::collections::BTreeMap::new();
    let mut fragment = false;
    let mut pressure = false;
    let mut previous = 0;
    while let Some(c) = shots.try_recv().unwrap() {
        assert!(c.epoch > previous);
        previous = c.epoch;
        for (_, edit) in c.changes {
            let Some(hit) = edit.after() else { continue }; // Ignore evictions.
            match hit.weapon.as_str() {
                grenade::FRAG_ROUND => fragment = true,
                strike::FALL => pressure = true,
                other => panic!("unexpected strike with {other}"),
            }
            assert_eq!(hit.targets.len(), 1);
            last_hit.insert(hit.targets[0], c.epoch);
        }
    }
    assert!(fragment && pressure);
    for (body, death) in killed {
        assert_eq!(last_hit.get(&body), Some(&death), "last strike on {body}");
    }
    let mut injured = false;
    while let Some(c) = wounds.try_recv().unwrap() {
        for ((body, _), edit) in c.changes {
            if let Some(&death) = last_hit.get(&body) {
                assert!(c.epoch <= death);
                injured |= edit.after().is_some() && c.epoch < death;
            }
        }
    }
    assert!(injured);
}

#[test]
fn incoming_fragments_can_still_trigger_a_scheduled_grenade_early() {
    use duel::{
        bandage,
        bodies::PLAYER,
        build, gun, kits,
        pose::Pose,
        shot,
        strike::{Placement, Request, Sample, Target, Winds},
    };
    let _guard = BURSTS.lock().unwrap();
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    // The rifle schedules both belt grenades. The first burst sets off
    // the bystander's grenade. A fragment coming back from that burst
    // intercepts the second belt grenade before the rifle chain resumes.
    const BYSTANDER: u32 = 5;
    const ROUND: u32 = gun::KIT_FIRST + 1;
    let now = 1_000_008;
    let db = schema::memory();
    let shooter = Pose::rest([60_281, 3000, 40_278], 393);
    let target = Pose::rest([71_106, 3000, 14_144], 1963);
    let bystander = Pose::rest([73_200, 3000, 14_550], 1571);
    let slight = build::named("slight").unwrap();
    arms::seed(&db).unwrap();
    for (body, name, pose) in [
        (PLAYER, "first", shooter),
        (CLONE, "second", target),
        (BYSTANDER, "nearby", bystander),
    ] {
        db.write(|tx| build::write(tx, body, &slight)).unwrap();
        bodies::spawn(&db, body, name).unwrap();
        // Commit each kit before allocating the next gun and its rounds.
        db.write(|tx| {
            kits::arm(
                tx,
                body,
                kits::KITS.iter().find(|k| k.name == "trooper").unwrap(),
                &slight,
            )?;
            bandage::stock(tx, body, bandage::START)?;
            grenade::stock(tx, body, grenade::START)?;
            tx.stance.upsert(
                body,
                Stance {
                    pos_mm: pose.pos_mm,
                    yaw_mrad: pose.yaw_mrad,
                    pitch_mrad: 0,
                    roll_mrad: 0,
                    posture: bodies::STANDING,
                },
            )
        })
        .unwrap();
    }
    let from = [
        shooter.pos_mm[0],
        shooter.pos_mm[1] + 1250,
        shooter.pos_mm[2],
    ];
    let aim = [target.pos_mm[0], target.pos_mm[1] + 1040, target.pos_mm[2]];
    let delta = [0, 1, 2].map(|i| f64::from(aim[i] - from[i]));
    let distance = delta.iter().map(|x| x * x).sum::<f64>().sqrt();
    let unit = delta.map(|x| x / distance);
    let fire = gun::Fire {
        body: PLAYER,
        round: ROUND,
        from,
        dir: unit.map(|x| (x * 1000.).round() as i32),
        body_mm_s: [0; 3],
        charged: false,
    };
    let at =
        |mm: i32| [0, 1, 2].map(|i| (f64::from(aim[i]) + unit[i] * f64::from(mm)).round() as f32);
    let path = (-4..=4)
        .map(|i| Sample {
            base: at(100 * i - 15),
            tip: at(100 * i),
        })
        .collect();
    gun::fire(&db, &fire, now - 34).unwrap();
    let req = Request {
        attacker: PLAYER,
        weapon: gun::RIFLE_ROUND.into(),
        attack: shot::ATTACK.into(),
        variant: shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms: 1,
        path,
        targets: vec![Target {
            body: CLONE,
            at: Placement::Posed(target),
        }],
        weapons: Vec::new(),
        hand: None,
    };
    strike::apply_shot(&db, ROUND, &req, &Winds::full(), now).unwrap();
    assert_eq!(
        grenade::take_booms(),
        [
            [71038, 3990, 14085],
            [73160, 3990, 14630],
            [71067, 3940, 14300],
            [73159, 3970, 14470],
        ]
    );
    let fatal = db.read(|r| r.deaths.get(&BYSTANDER)).unwrap().unwrap();
    assert_eq!(fatal.attacker, CLONE);
    assert_eq!(fatal.weapon, grenade::FRAG_ROUND);
    assert_eq!(fatal.cause, schema::Cause::Halved);
}
