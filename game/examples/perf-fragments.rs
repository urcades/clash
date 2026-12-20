//! Replay one point-blank burst against a fresh fighter, with and without armour.
//! Run `cargo run --locked --release -p duel --example perf-fragments -- 5`.
//! Compare the ordered row fingerprints on the same platform and Rust toolchain.
//! The timer excludes world construction, fixture setup and verification.
//! On Linux, CLASH_REPLAY_SCHED=1 also reports thread CPU and runnable wait.
#[path = "perf/timer.rs"]
mod timer;

use duel::{
    armour, arms,
    bodies::{self, CLONE, PLAYER},
    grenade, place, schema,
};
use std::hash::{DefaultHasher, Hash, Hasher};

const SEED: u64 = 0x5eed;
const NOW: u64 = 1_000_000;

// Fold3 iterates in key order. Include event IDs so a change to commit order
// or the number of transactions is visible even for identical damage totals.
fn fingerprint<T: Hash>(rows: impl Iterator<Item = T>) -> (usize, u64) {
    let mut hash = DefaultHasher::new();
    let mut count = 0;
    for row in rows {
        row.hash(&mut hash);
        count += 1;
    }
    (count, hash.finish())
}

fn run(suit: u8, name: &str) -> (u64, u64) {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    db.write(|tx| {
        armour::set_suit(tx, CLONE, armour::whole(suit))?;
        // Keep the thrower outside fragment range, even at the nearest point.
        for (body, x) in [(PLAYER, -25_000), (CLONE, 0)] {
            tx.stance.upsert(
                body,
                schema::Stance {
                    pos_mm: [x, 0, 3000],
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
    let start = timer::Timer::start();
    let hits = grenade::fragments(&db, PLAYER, [0, 1200, 3000], SEED, NOW);
    let us = start.finish();
    assert_eq!(hits, 60);
    db.read(|r| {
        let (n, order) = fingerprint(r.strikes.iter().map(Result::unwrap));
        assert_eq!(n, hits);
        let mut state = DefaultHasher::new();
        macro_rules! check {
            ($($table:ident),+) => {
                $(
                    stringify!($table).hash(&mut state);
                    fingerprint(r.$table.iter().map(Result::unwrap)).hash(&mut state);
                )+
            }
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
        let digest = state.finish();
        println!("case={name} hits={hits} order={order:016x} state={digest:016x} us={us}");
        (order, digest)
    })
}

fn main() {
    let repeats = std::env::args()
        .nth(1)
        .map(|s| s.parse::<usize>().unwrap())
        .unwrap_or(1);
    assert!(repeats > 0);
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let _ = place::get();
    for (suit, name) in [(armour::NONE, "bare"), (armour::POWER, "power")] {
        let expected = run(suit, name);
        for _ in 1..repeats {
            assert_eq!(expected, run(suit, name));
        }
    }
}
