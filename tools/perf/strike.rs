// From the repo root, after cargo build --release -p duel --lib:
// rustc --edition=2024 -O -L dependency=target/release/deps --extern duel=target/release/libduel.rlib tools/perf/strike.rs -o /tmp/strike
// /tmp/strike [samples]
use duel::bodies::{self, CLONE, PLAYER};
use duel::strike::{self, Placement, Request, Sample, Target};
use duel::{arms, pose::Pose, schema, tuning};
use std::time::Instant;

fn main() {
    let n: usize = std::env::args().nth(1).map_or(30, |s| s.parse().unwrap());
    assert!(n > 0);
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    arms::seed(&db).unwrap();
    tuning::set(&db, "log.blows", 0).unwrap();
    // A heavy cut across the clone's chest. All coordinates in mm.
    let req = Request {
        attacker: PLAYER,
        weapon: "broadsword".into(),
        attack: "heavy".into(),
        variant: "sweep".into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms: 400,
        path: (0..=32)
            .map(|i| {
                let z = -1300.0 - 12.5 * i as f32;
                Sample {
                    base: [100.0, 1310.0, z],
                    tip: [-100.0, 1310.0, z],
                }
            })
            .collect(),
        targets: vec![Target {
            body: CLONE,
            at: Placement::Posed(Pose::rest([0, 0, -1500], 0)),
        }],
        weapons: Vec::new(),
        hand: None,
    };
    let mut times = Vec::with_capacity(n);
    let mut expected = None;
    for i in 0..n + 3 {
        bodies::reset(&db).unwrap();
        bodies::put_back_clone_shield(&db).unwrap();
        let start = Instant::now();
        let s = strike::apply(&db, &req, 1_000_000 + i as u64 * 5000, 1000).unwrap();
        let elapsed = start.elapsed();
        assert!(s.removed > 0);
        let outcome = (
            s.removed,
            s.crushed,
            s.momentum,
            s.absorbed,
            s.stopped_pm,
            s.pieces.len(),
        );
        assert_eq!(*expected.get_or_insert(outcome), outcome);
        if i >= 3 {
            times.push(elapsed);
        }
    }
    times.sort_unstable();
    let p = |pct: usize| times[(n * pct).div_ceil(100) - 1];
    println!(
        "removed/crushed/momentum/absorbed/stop_pm/pieces {:?}",
        expected.unwrap()
    );
    println!(
        "strike::apply n={n} min={:?} p50={:?} p95={:?} max={:?}",
        times[0],
        p(50),
        p(95),
        times[n - 1]
    );
}
