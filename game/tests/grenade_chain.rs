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

// Two adjacent fighters, each wearing two grenades. The fragment directions
// depend on the item ID and the strike time. Keep the initial detonation fixed.
#[test]
fn a_departing_observer_cannot_interrupt_nested_blasts_or_change_death_order() {
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let mut leaving = None;
    let first_death = Arc::new(AtomicU32::new(0));
    let left_at = Arc::clone(&first_death);
    let db = schema::Arena::memory()
        .version(schema::SCHEMA_VERSION)
        .commit_hook(move |r| {
            if left_at.load(Ordering::Relaxed) != 0 {
                return;
            }
            // Drop a live feed on the first death, during the inner burst.
            if let Some((body, _)) = r.deaths.iter().next().transpose().unwrap() {
                assert!(leaving.take().is_some());
                left_at.store(body, Ordering::Relaxed);
            } else if leaving.is_none() {
                leaving = Some(r.strikes.subscribe());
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
    let (_, item) = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0];
    let before = db.snapshot().epoch();

    // A second observer stays for the entire sequence, including more
    // strikes than the retention window. Compare offsets, not absolute IDs.
    let (shots, deaths, wounds) = db.read(|r| {
        (
            r.strikes.subscribe(),
            r.deaths.subscribe(),
            r.wounds.subscribe(),
        )
    });
    grenade::set_off(&db, item, [70130, 3940, 8805], 1_000_001).unwrap();
    let mut fragments = 0;
    let mut pressure = Vec::new();
    let mut previous = before;
    let mut epochs = Vec::new();
    while let Some(c) = shots.try_recv().unwrap() {
        assert!(c.epoch > previous);
        previous = c.epoch;
        epochs.push(c.epoch);
        for (_, edit) in c.changes {
            let Some(hit) = edit.after() else { continue }; // an eviction
            if hit.weapon == strike::FALL {
                pressure.push((c.epoch - before, fragments));
            } else {
                assert_eq!(hit.weapon, grenade::FRAG_ROUND);
                fragments += 1;
            }
        }
    }
    assert_eq!(grenade::take_booms().len(), 4);
    assert_eq!(fragments, 8 * grenade::FRAG_HITS_CLOSE);
    // Pressure hits both fighters before the outer fragments resume.
    // These positions come from the same fixture on main.
    assert_eq!(
        pressure,
        [
            (305, 293),
            (306, 293),
            (360, 346),
            (361, 346),
            (392, 376),
            (393, 376),
            (499, 480),
            (500, 480)
        ]
    );
    let mut killed = Vec::new();
    while let Some(c) = deaths.try_recv().unwrap() {
        assert!(epochs.contains(&c.epoch));
        for (id, change) in c.changes {
            assert!(change.before().is_none() && change.after().is_some());
            killed.push((c.epoch - before, id));
        }
    }
    assert_eq!(first_death.load(Ordering::Relaxed), CLONE + 1);
    assert_eq!(killed, [(247, CLONE + 1), (305, CLONE)]);
    let mut wound_epochs = Vec::new();
    while let Some(c) = wounds.try_recv().unwrap() {
        assert!(epochs.contains(&c.epoch));
        wound_epochs.push(c.epoch - before);
    }
    assert_eq!(wound_epochs.len(), 120);
    assert!(wound_epochs.windows(2).all(|e| e[0] < e[1]));
    assert!(wound_epochs[0] < killed[0].0 && *wound_epochs.last().unwrap() > killed[1].0);
}
