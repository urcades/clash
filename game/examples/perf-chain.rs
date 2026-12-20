//! Deterministic rifle contact at one grenade on a power-armoured fighter.
//! Time the primary strike, both bursts and both blasts. Compare the printed
//! fingerprints across builds on the same platform and Rust toolchain.
//! Run `cargo run --locked --release -p duel --example perf-chain -- 5`.
//! For a parity sweep over 16 different fragment patterns, pass `--sweep`
//! instead. Compare the `seed=` lines, which exclude elapsed time.
//! The first burst's fragment timer includes the complete nested burst.
//! Use the final case line for total elapsed time.
use duel::{
    anatomy, armour, arms,
    bodies::{self, CLONE, PLAYER},
    grenade, gun, items, place,
    pose::Pose,
    rig,
    schema::{self, ItemRow, Loosed, Place, Stance},
    shot,
    strike::{self, Placement, Request, Sample, Target, Winds},
};
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    time::Instant,
};

const FOOT: [i32; 3] = [0, 0, 3000];
const ROUND: u32 = gun::KIT_FIRST + 1;
const SPEED: i32 = 850_000;

// Grenade directions are seeded by item ID and strike time. Here the
// sixteenth outer fragment sets off the second belt grenade.
const NOW: u64 = 1_000_001;

fn run(now: u64) -> (u64, u64) {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    // Only the first grenade lies on this ray. A second burst must
    // be triggered by damage from the first.
    let pose = Pose::rest(FOOT, 0);
    let m = rig::matrices(&pose)[rig::bone_of(anatomy::HIPS, 0)];
    let slot = grenade::SLOT_MM[0].map(|v| v as f32);
    let at =
        [0, 1, 2].map(|i| m[i] * slot[0] + m[4 + i] * slot[1] + m[8 + i] * slot[2] + m[12 + i]);
    db.write(|tx| {
        armour::set_suit(tx, CLONE, armour::whole(armour::POWER))?;
        grenade::stock(tx, CLONE, 2)?;
        tx.stance.upsert(
            CLONE,
            Stance {
                pos_mm: FOOT,
                yaw_mrad: 0,
                pitch_mrad: 0,
                roll_mrad: 0,
                posture: 0,
            },
        )?;
        // Begin after flight. Only the target has a stance in blast range.
        tx.items.upsert(
            ROUND,
            ItemRow {
                weapon: gun::RIFLE_ROUND.into(),
                home: -1,
                at: Place::Flying { by: PLAYER },
            },
        )?;
        items::restore(tx, ROUND, gun::RIFLE_ROUND)?;
        tx.loosed.upsert(
            ROUND,
            Loosed {
                by: PLAYER,
                at_ms: now - 12,
                speed_mm_s: SPEED,
                from: [at[0] as i32, at[1] as i32, at[2] as i32 - 10_200],
                vel: [0, 0, SPEED],
            },
        )
    })
    .unwrap();
    let req = Request {
        attacker: PLAYER,
        weapon: gun::RIFLE_ROUND.into(),
        attack: shot::ATTACK.into(),
        variant: shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms: 1,
        path: (0..=8)
            .map(|i| {
                let z = at[2] + (i - 4) as f32 * 100.0;
                Sample {
                    base: [at[0], at[1], z - 15.0],
                    tip: [at[0], at[1], z],
                }
            })
            .collect(),
        targets: vec![Target {
            body: CLONE,
            at: Placement::Posed(pose),
        }],
        weapons: Vec::new(),
        hand: None,
    };
    let start = Instant::now();
    strike::apply_shot(&db, ROUND, &req, &Winds::full(), now).unwrap();
    let us = start.elapsed().as_micros();
    let booms = grenade::take_booms();
    db.read(|r| {
        let rows: Vec<_> = r.strikes.iter().map(Result::unwrap).collect();
        assert!((1..=2).contains(&booms.len()));
        if now == NOW {
            assert_eq!(booms.len(), 2);
            assert!(grenade::worn(r, CLONE).unwrap().is_empty());
            // Blast damage uses the landing strike. Seeing the second blast
            // before the outer fragments finish proves that the first burst
            // resumed after the nested burst changed the same body.
            assert_eq!(rows.len(), 123);
            for (i, (_, s)) in rows.iter().enumerate() {
                let weapon = match i {
                    0 => gun::RIFLE_ROUND,
                    77 | 122 => strike::FALL,
                    _ => grenade::FRAG_ROUND,
                };
                assert_eq!(s.weapon, weapon, "strike {i}");
            }
        }
        let mut ordered = DefaultHasher::new();
        rows.hash(&mut ordered);
        booms.hash(&mut ordered);
        let mut state = DefaultHasher::new();
        macro_rules! check {
            ($($table:ident),+) => {
                $(
                    stringify!($table).hash(&mut state);
                    for row in r.$table.iter() {
                        row.unwrap().hash(&mut state);
                    }
                )+
            };
        }
        check!(
            bodies,
            voxels,
            elements,
            pieces,
            signal,
            vitals,
            breaks,
            blood,
            wounds,
            deaths,
            harms,
            pains,
            retches,
            breaths,
            down,
            wakes,
            holds,
            suits,
            items,
            item_voxels,
            loosed,
            paint_body
        );
        let order = ordered.finish();
        let state = state.finish();
        if now == NOW {
            println!(
                "case=chain hits={} order={order:016x} state={state:016x} us={us}",
                rows.len()
            );
        } else {
            println!(
                "seed={now} bursts={} hits={} order={order:016x} state={state:016x}",
                booms.len(),
                rows.len()
            );
        }
        (order, state)
    })
}

fn main() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let _ = place::get();
    if std::env::args().nth(1).as_deref() == Some("--sweep") {
        // Strike time participates in grenade seeding. Depending on which
        // cells break, the second grenade can stay on the belt.
        for delta in 1..=16 {
            run(NOW + delta);
        }
        return;
    }
    let repeats = std::env::args()
        .nth(1)
        .map(|s| s.parse::<usize>().unwrap())
        .unwrap_or(1);
    assert!(repeats > 0);
    let expected = run(NOW);
    for _ in 1..repeats {
        assert_eq!(expected, run(NOW));
    }
}
