//! Time the server's first rifle impact on fresh power armour.
//! Run `cargo run --locked --release -p duel --example perf-primary -- 5`.
//! Compare the fingerprints across builds on the same platform and toolchain.
//! The timer covers apply_shot through commit. It excludes flight, networking,
//! setup and verification. There are no grenades to trigger secondary strikes.
//! On Linux, CLASH_REPLAY_SCHED=1 also reports thread CPU and runnable wait.
#[path = "perf/timer.rs"]
mod timer;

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
use std::hash::{DefaultHasher, Hash, Hasher};

const ROUND: u32 = gun::KIT_FIRST + 1;
const SPEED: i32 = 850_000;
const NOW: u64 = 1_000_000;

fn run(name: &str, pose: Pose, part: u8, height_mm: f32, piece: u8) -> (u64, u64) {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    // Aim the same +Z ray at a point above the posed part's pivot.
    let m = rig::matrices(&pose)[rig::bone_of(part, 0)];
    let at = [0, 1, 2].map(|i| m[12 + i] + height_mm * m[4 + i]);
    db.write(|tx| {
        armour::set_suit(tx, CLONE, armour::whole(armour::POWER))?;
        tx.stance.upsert(
            CLONE,
            Stance {
                pos_mm: pose.pos_mm,
                yaw_mrad: pose.yaw_mrad,
                pitch_mrad: pose.pitch_mrad,
                roll_mrad: pose.roll_mrad,
                posture: 0,
            },
        )?;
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
                at_ms: NOW - 12,
                speed_mm_s: SPEED,
                from: [at[0] as i32, at[1] as i32, at[2] as i32 - 10_200],
                vel: [0, 0, SPEED],
            },
        )
    })
    .unwrap();
    let plate = db.read(|r| {
        r.items
            .iter()
            .map(Result::unwrap)
            .find(|(_, item)| item.at == Place::Armour { body: CLONE, piece })
            .unwrap()
            .0
    });
    let size =
        |r: &schema::ArenaRead<'_>| r.item_voxels.range((plate, 0)..=(plate, u16::MAX)).count();
    let before = db.read(|r| {
        assert!(r.deaths.get(&CLONE).unwrap().is_none());
        assert!(grenade::worn(r, CLONE).unwrap().is_empty());
        size(r)
    });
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
    let winds = Winds::full();
    let start = timer::Timer::start();
    let struck = strike::apply_shot(&db, ROUND, &req, &winds, NOW).unwrap();
    let us = start.finish();
    assert!(grenade::take_booms().is_empty());
    db.read(|r| {
        let rows: Vec<_> = r.strikes.iter().map(Result::unwrap).collect();
        assert_eq!(rows.len(), 1);
        let (id, event) = &rows[0];
        assert_eq!(*id, struck.id.into());
        assert_eq!(event.weapon, gun::RIFLE_ROUND);
        assert_eq!(event.targets, [CLONE]);
        assert_eq!(event.attacker, PLAYER);
        assert!(struck.reached.contains(&(CLONE, part)));
        let after = size(r);
        assert!(
            after < before,
            "{name}: expected the targeted plate to shatter"
        );
        let lost = before - after;
        let mut ordered = DefaultHasher::new();
        rows.hash(&mut ordered);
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
        println!(
            "case={name} hits=1 shattered={lost} order={order:016x} state={state:016x} us={us}"
        );
        (order, state)
    })
}

fn main() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let _ = place::get();
    let repeats = std::env::args()
        .nth(1)
        .map(|s| s.parse::<usize>().unwrap())
        .unwrap_or(1);
    assert!(repeats > 0);
    // Independent snapshots, each on a fresh database. Joint angles are
    // centidegrees, root yaw is milliradians.
    let standing = Pose::rest([0, 0, 3000], 0);
    let mut stepping = Pose::rest([600, 0, 3000], 400);
    stepping.angles_cdeg[rig::first_dof("left-leg").unwrap()] = 3000;
    stepping.angles_cdeg[rig::first_dof("left-knee").unwrap()] = 4500;
    stepping.angles_cdeg[rig::first_dof("torso").unwrap() + 1] = 1200;
    let mut turning = Pose::rest([-400, 0, 3000], -600);
    turning.angles_cdeg[rig::first_dof("head").unwrap()] = -3000;
    let replay = || {
        [
            run("standing", standing, anatomy::HIPS, 0.0, armour::FAULD),
            run("stepping", stepping, anatomy::TORSO, 250.0, armour::CUIRASS),
            run("turning", turning, anatomy::HEAD, 100.0, armour::HELMET),
        ]
    };
    let expected = replay();
    for _ in 1..repeats {
        assert_eq!(expected, replay());
    }
}
