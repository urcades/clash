//! Deterministic rifle contact at one grenade on a power-armoured fighter.
//! Time the primary strike, both bursts and both blasts. Compare the printed
//! fingerprints across builds on the same platform and Rust toolchain.
//! Run `cargo run --locked --release -p duel --example perf-chain -- 5`.
//! For a parity sweep over 16 different fragment patterns, pass `--sweep`
//! instead. Compare the `seed=` lines, which exclude elapsed time.
//! Add `--crossfire` before the count or sweep flag for two armoured
//! fighters carrying two grenades each in the Yard. A subscription
//! captures even the strikes evicted from the 256-event log.
//! The first burst's fragment timer includes the complete nested burst.
//! Use the final case line for total elapsed time.
//! On Linux, CLASH_REPLAY_SCHED=1 also reports serving thread CPU and
//! runnable wait around the shot. The counters can lag a scheduler tick.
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

const ROUND: u32 = gun::KIT_FIRST + 1;
const SPEED: i32 = 850_000;

// Grenade directions are seeded by item ID and strike time. Here the
// sixteenth outer fragment sets off the second belt grenade.
const NOW: u64 = 1_000_001;

const NEIGHBOUR: u32 = CLONE + 1;

fn schedule() -> (u64, u64) {
    let line = std::fs::read_to_string("/proc/thread-self/schedstat")
        .expect("CLASH_REPLAY_SCHED requires Linux scheduler statistics");
    let mut fields = line
        .split_ascii_whitespace()
        .take(2)
        .map(|n| n.parse().unwrap());
    (fields.next().unwrap(), fields.next().unwrap())
}

fn run(now: u64, crossfire: bool) -> (u64, u64) {
    // The Yard's gallery near a coal block. The blast should damage
    // the floor and heat the coal, even after successive detonations.
    let foot = if crossfire {
        [70_000, 3000, 8900]
    } else {
        [0, 0, 3000]
    };
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    if crossfire {
        bodies::spawn(&db, NEIGHBOUR, "nearby").unwrap();
    }
    // Only the first grenade lies on this ray. A second burst must
    // be triggered by damage from the first.
    let pose = Pose::rest(foot, 0);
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
                pos_mm: foot,
                yaw_mrad: 0,
                pitch_mrad: 0,
                roll_mrad: 0,
                posture: 0,
            },
        )?;
        if crossfire {
            // Half a metre to one side, off the rifle path but within
            // point-blank fragment range of either fighter's belt.
            armour::set_suit(tx, NEIGHBOUR, armour::whole(armour::POWER))?;
            grenade::stock(tx, NEIGHBOUR, 2)?;
            tx.stance.upsert(
                NEIGHBOUR,
                Stance {
                    pos_mm: [foot[0] + 500, foot[1], foot[2]],
                    yaw_mrad: 0,
                    pitch_mrad: 0,
                    roll_mrad: 0,
                    posture: 0,
                },
            )?;
        }
        // Begin after flight. The shooter has no stance in blast range.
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
    // Subscribe only for the larger workload. Leave the original
    // single-target timing and event IDs unchanged.
    let history = crossfire.then(|| db.read(|r| r.strikes.subscribe()));
    let cpu_start = std::env::var("CLASH_REPLAY_SCHED")
        .is_ok_and(|s| s == "1")
        .then(schedule);
    let start = Instant::now();
    strike::apply_shot(&db, ROUND, &req, &Winds::full(), now).unwrap();
    let us = start.elapsed().as_micros();
    if let Some((cpu, wait)) = cpu_start {
        let (end_cpu, end_wait) = schedule();
        println!(
            "stats: replay cpu={}µs runnable={}µs",
            (end_cpu - cpu) / 1000,
            (end_wait - wait) / 1000
        );
    }
    let booms = grenade::take_booms();
    db.read(|r| {
        let retained: Vec<_> = r.strikes.iter().map(Result::unwrap).collect();
        let rows = if let Some(history) = history {
            let mut all = Vec::new();
            while let Some(commit) = history.try_recv().unwrap() {
                for (id, change) in commit.changes {
                    if let Some(hit) = change.after() {
                        all.push((id, hit.clone()));
                    }
                }
            }
            assert!(all.ends_with(&retained));
            all
        } else {
            retained
        };
        let max_bursts = if crossfire { 4 } else { 2 };
        assert!((1..=max_bursts).contains(&booms.len()));
        if crossfire && now == NOW {
            assert!(!r.place_changes.is_empty().unwrap());
            assert!(r.fires.iter().any(|row| row.unwrap().1.heat > 0));
            assert_eq!(booms.len(), 4);
            assert_eq!(rows[0].1.weapon, gun::RIFLE_ROUND);
            assert_eq!(rows[0].1.targets, [CLONE]);
            assert_eq!(rows.len(), 489);
            for body in [CLONE, NEIGHBOUR] {
                assert!(grenade::worn(r, body).unwrap().is_empty());
                let count = |weapon| {
                    rows.iter()
                        .filter(|(_, s)| s.weapon == weapon && s.targets == [body])
                        .count()
                };
                assert_eq!(count(grenade::FRAG_ROUND), 240);
                assert_eq!(count(strike::FALL), 4);
            }
        } else if now == NOW {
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
        if crossfire {
            check!(place_changes, fires);
        }
        let order = ordered.finish();
        let state = state.finish();
        if now == NOW {
            println!(
                "case={} hits={} order={order:016x} state={state:016x} us={us}",
                if crossfire { "crossfire" } else { "chain" },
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
    let mut args = std::env::args().skip(1).peekable();
    let crossfire = args.next_if(|arg| arg == "--crossfire").is_some();
    let map = if crossfire { "yard" } else { "ring" };
    let _here = place::Here::set(place::index_of(map).unwrap());
    let _ = place::get();
    let mode = args.next();
    assert!(
        args.next().is_none(),
        "usage: perf-chain [--crossfire] [--sweep|N]"
    );
    if mode.as_deref() == Some("--sweep") {
        // Strike time participates in grenade seeding. Depending on which
        // cells break, the second grenade can stay on the belt.
        for delta in 1..=16 {
            run(NOW + delta, crossfire);
        }
        return;
    }
    let repeats = mode.map(|s| s.parse::<usize>().unwrap()).unwrap_or(1);
    assert!(repeats > 0);
    let expected = run(NOW, crossfire);
    for _ in 1..repeats {
        assert_eq!(expected, run(NOW, crossfire));
    }
}
