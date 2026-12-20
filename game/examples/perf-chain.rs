//! Deterministic rifle contact at one grenade on a power-armoured fighter.
//! Time the primary strike, all bursts and their blasts. Compare the printed
//! fingerprints across builds on the same platform and Rust toolchain.
//! Run `cargo run --locked --release -p duel --example perf-chain -- 5`.
//! For a parity sweep over 16 different fragment patterns, pass `--sweep`
//! instead. Compare the `seed=` lines, which exclude elapsed time.
//! Add `--crossfire` before the count or sweep flag for two armoured
//! fighters half a metre apart in the Yard. Use `--nearby` for riflemen
//! 2.13 m apart, based on docs/performance-burst-cpu-stall.txt.
//! Use `--nearby --posed-sweep` to alternate articulated fragment poses
//! with standing blast poses on the same fighters.
//! Both variants capture strikes evicted from the 256-event log.
//! Set CLASH_REPLAY_SESSION=1 to prepare the default body weight before
//! the strike, as the server already does when sending the initial figures.
//! The first burst's fragment timer includes the complete nested burst.
//! Use the final case line for total elapsed time.
//! On Linux, CLASH_REPLAY_SCHED=1 also reports serving thread CPU and
//! runnable wait around the shot. The counters can lag a scheduler tick.
//! For a fresh on-disk save per trial, set CLASH_REPLAY_STORE to an
//! existing scratch directory. Each replay creates its own new child.
//! CLASH_REPLAY_CHECKPOINT=default or =512 checkpoints the seed before
//! timing, with the stock block size or a 512-byte target respectively.
//! Leave it unset to keep the fresh save in the write-ahead log.
//! CLASH_REPLAY_PUBLISH=bare or =hub records the primary commit and
//! subsequent work. The hub mode queues changes for the arena feeds.
//! It never starts the server or times subscriber-side work.
#[path = "perf/observers.rs"]
mod observers;
#[path = "perf/timer.rs"]
mod timer;

use duel::{
    anatomy, armour, arms, bandage,
    bodies::{self, CLONE, PLAYER},
    build, grenade, gun, items, kits, place,
    pose::Pose,
    rig,
    schema::{self, ItemRow, Loosed, Place, Stance},
    shot,
    strike::{self, Placement, Request, Sample, Target, Winds},
};
use std::hash::{DefaultHasher, Hash, Hasher};

const ROUND: u32 = gun::KIT_FIRST + 1;
const SPEED: i32 = 850_000;

// Grenade directions are seeded by item ID and strike time. Here the
// sixteenth outer fragment sets off the second belt grenade.
const NOW: u64 = 1_000_001;

const NEIGHBOUR: u32 = CLONE + 1;

#[derive(Clone, Copy, PartialEq)]
enum Case {
    Chain,
    Crossfire,
    Nearby,
}

const BYSTANDER: u32 = 5;

// Match tools/perf/shellshock.mjs's first belt shot. The 28.3 m flight
// takes 34 ms at 850 m/s. Include the trigger transaction in setup only.
fn nearby_shot(shooter: Pose, target: Pose) -> (gun::Fire, Vec<Sample>) {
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
    (fire, path)
}

fn run(now: u64, case: Case, posed: bool, trial: usize) -> (u64, u64) {
    let yard = case != Case::Chain;
    let store = std::env::var_os("CLASH_REPLAY_STORE");
    let checkpoint = std::env::var_os("CLASH_REPLAY_CHECKPOINT");
    let db = if let Some(parent) = &store {
        let path = std::path::Path::new(parent).join(format!("replay-{trial}"));
        std::fs::create_dir(&path).expect("replay needs a fresh directory");
        let dir = path.to_str().expect("UTF-8 store path");
        // Stamp the game format and reopen every disk variant the same
        // way. Only these disposable stores use alternate table settings.
        drop(schema::open(dir).unwrap());
        let mut builder = schema::Arena::open(dir).version(schema::SCHEMA_VERSION);
        if let Some(size) = &checkpoint {
            match size.to_str() {
                Some("default") => {}
                Some("512") => builder = builder.options_with(|opts| opts.block_size = 512),
                _ => panic!("CLASH_REPLAY_CHECKPOINT must be default or 512"),
            }
        }
        builder.build().unwrap()
    } else {
        assert!(
            checkpoint.is_none(),
            "checkpoint requires CLASH_REPLAY_STORE"
        );
        schema::memory()
    };
    let (pose, path) = if case == Case::Nearby {
        // Match perf-seed's close seats and the trooper kit. The log
        // records the two bystander blast locations, not the exact pose
        // or grenade seeds. Approximate the stance and use our fixed seed.
        let shooter = Pose::rest([60_281, 3000, 40_278], 393);
        let target = Pose::rest([71_106, 3000, 14_144], 1963);
        let bystander = Pose::rest([73_200, 3000, 14_550], 1571);
        if posed {
            // The original rifle path still hits the belt. Fragments will
            // see the latest poses, while pressure uses the stored stance.
            for (body, mut moving) in [(CLONE, target), (BYSTANDER, bystander)] {
                moving.angles_cdeg[rig::first_dof("left-leg").unwrap()] = 3000;
                moving.angles_cdeg[rig::first_dof("left-knee").unwrap()] = 4500;
                moving.angles_cdeg[rig::first_dof("torso").unwrap() + 1] = 1200;
                grenade::seen(body, &moving);
            }
        }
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
                kits::arm(tx, body, &kits::KITS[5], &slight)?;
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
        let (fire, path) = nearby_shot(shooter, target);
        gun::fire(&db, &fire, now - 34).unwrap();
        (target, path)
    } else {
        let crossfire = case == Case::Crossfire;
        // The Yard's gallery near a coal block. The blast should damage
        // the floor and heat the coal, even after successive detonations.
        let foot = if crossfire {
            [70_000, 3000, 8900]
        } else {
            [0, 0, 3000]
        };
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
        let path = (0..=8)
            .map(|i| {
                let z = at[2] + (i - 4) as f32 * 100.0;
                Sample {
                    base: [at[0], at[1], z - 15.0],
                    tip: [at[0], at[1], z],
                }
            })
            .collect();
        (pose, path)
    };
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
            at: Placement::Posed(pose),
        }],
        weapons: Vec::new(),
        hand: None,
    };
    // A live session checks frame_rows_all_default before accepting inputs.
    // With only non-default fighters, a fresh standalone process otherwise
    // generates the default sculpt inside the first severing calculation.
    if std::env::var("CLASH_REPLAY_SESSION").is_ok_and(|s| s == "1") {
        std::hint::black_box(build::default_weight_g());
    }
    if checkpoint.is_some() {
        db.checkpoint().unwrap().expect("expected a new checkpoint");
    }
    if store.is_some() {
        let stats = db.store().stats();
        assert_eq!(stats.tables, usize::from(checkpoint.is_some()));
        println!(
            "stats: seed tables={} block={} index={} wal={}",
            stats.tables,
            db.store().options().block_size,
            stats.index_bytes,
            stats.wal_bytes
        );
    }
    // Subscribe only for the larger workload. Leave the original
    // single-target timing and event IDs unchanged.
    let history = yard.then(|| db.read(|r| r.strikes.subscribe()));
    // No concurrent writers in this example. The first commit after
    // installing the hook belongs to the rifle strike. A new DB per run
    // means the hook cannot observe setup or an earlier replay.
    let publication = std::env::var_os("CLASH_REPLAY_PUBLISH").map(|mode| {
        let drains = match mode.to_str() {
            Some("bare") => Vec::new(),
            Some("hub") => db.read(observers::subscribe),
            _ => panic!("CLASH_REPLAY_PUBLISH must be bare or hub"),
        };
        let opening = std::sync::Arc::new(std::sync::OnceLock::new());
        let mark = opening.clone();
        db.raw().on_commit(move |snapshot| {
            mark.get_or_init(|| (std::time::Instant::now(), snapshot.epoch()));
        });
        (drains, opening, db.snapshot().epoch())
    });
    // Bound the optional Fold3 counter trace to the same work as the timer.
    let feeds = std::env::var_os("CLASH_REPLAY_FEEDS").is_some();
    if feeds {
        eprintln!("feeds: start");
    }
    let start = timer::Timer::start();
    let began = start.start;
    strike::apply_shot(&db, ROUND, &req, &Winds::full(), now).unwrap();
    let us = start.finish();
    if feeds {
        eprintln!("feeds: end");
    }
    if let Some((drains, opening, before)) = publication {
        let &(time, first) = opening.get().expect("primary strike committed");
        assert_eq!(first, before + 1);
        let primary = time.duration_since(began).as_micros();
        let later = us - primary;
        let commits = db.snapshot().epoch() - before;
        let bytes = db.store().stats().subscription_bytes;
        let receivers = drains.len();
        let mut counts = observers::Counts::default();
        for drain in drains {
            drain(first, &mut counts);
        }
        println!(
            "stats: publish primary={primary} later={later} commits={commits} receivers={receivers} bytes={bytes} deliveries={} changes={} opening={}",
            counts.deliveries, counts.changes, counts.opening
        );
    }
    if store.is_some() {
        let stats = db.store().stats();
        assert_eq!(stats.tables, usize::from(checkpoint.is_some()));
        println!(
            "stats: result cache={} wal={}",
            stats.cache_bytes, stats.wal_bytes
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
        let max_bursts = if yard { 4 } else { 2 };
        assert!((1..=max_bursts).contains(&booms.len()));
        if yard && now == NOW {
            assert!(!r.place_changes.is_empty().unwrap());
            assert_eq!(booms.len(), 4);
            assert_eq!(rows[0].1.weapon, gun::RIFLE_ROUND);
            assert_eq!(rows[0].1.targets, [CLONE]);
            let fragments = if case == Case::Nearby {
                // Four point-blank bursts plus the hits crossing the gap.
                assert_eq!(rows.len(), 285);
                [(CLONE, 139), (BYSTANDER, 137)]
            } else {
                assert!(r.fires.iter().any(|row| row.unwrap().1.heat > 0));
                assert_eq!(rows.len(), 489);
                [(CLONE, 240), (NEIGHBOUR, 240)]
            };
            for (body, expected) in fragments {
                assert!(grenade::worn(r, body).unwrap().is_empty());
                let count = |weapon| {
                    rows.iter()
                        .filter(|(_, s)| s.weapon == weapon && s.targets == [body])
                        .count()
                };
                assert_eq!(count(grenade::FRAG_ROUND), expected);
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
        if yard {
            check!(place_changes, fires);
        }
        let order = ordered.finish();
        let state = state.finish();
        if now == NOW {
            println!(
                "case={} hits={} order={order:016x} state={state:016x} us={us}",
                match case {
                    Case::Chain => "chain",
                    Case::Crossfire => "crossfire",
                    Case::Nearby => "nearby",
                },
                rows.len()
            );
        } else {
            if std::env::var("CLASH_REPLAY_SCHED").is_ok_and(|s| s == "1") {
                println!("stats: sweep us={us}");
            }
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
    let case = if args.next_if(|arg| arg == "--nearby").is_some() {
        Case::Nearby
    } else if args.next_if(|arg| arg == "--crossfire").is_some() {
        Case::Crossfire
    } else {
        Case::Chain
    };
    let map = if case == Case::Chain { "ring" } else { "yard" };
    let _here = place::Here::set(place::index_of(map).unwrap());
    let _ = place::get();
    let mode = args.next();
    assert!(
        args.next().is_none(),
        "usage: perf-chain [--crossfire|--nearby] [--sweep|N] or perf-chain --nearby --posed-sweep"
    );
    let posed = mode.as_deref() == Some("--posed-sweep");
    assert!(
        !posed || case == Case::Nearby,
        "--posed-sweep requires --nearby"
    );
    if posed || mode.as_deref() == Some("--sweep") {
        // Strike time participates in grenade seeding. Depending on which
        // cells break, the second grenade can stay on the belt.
        for delta in 1..=16 {
            run(NOW + delta, case, posed, delta as usize);
        }
        return;
    }
    let repeats = mode.map(|s| s.parse::<usize>().unwrap()).unwrap_or(1);
    assert!(repeats > 0);
    let expected = run(NOW, case, false, 0);
    for trial in 1..repeats {
        assert_eq!(expected, run(NOW, case, false, trial));
    }
}
