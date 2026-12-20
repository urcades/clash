//! Run the same moving-target claims immediately and after a server stall.
//! Build against either library to compare validation (no firing or damage).
//! The argument is a fresh directory for the disposable match.
use duel::{
    dm::{Match, now_ms},
    motion,
    pose::Pose,
    strike::{Placement, Request, Target},
};
use std::time::Instant;

fn main() {
    let dir = std::path::PathBuf::from(std::env::args_os().nth(1).expect("fresh directory"));
    std::fs::create_dir(&dir).unwrap();
    let game = Match::open(&dir.join("deathmatch")).unwrap();
    let (a, _) = game.join("a", "Ana", "slight", 0, 0).unwrap();
    let (b, _) = game.join("b", "Bo", "slight", 1, 1).unwrap();
    let store = motion::of(game.db());
    let received = now_ms() + 4_000;
    let claim = |x| Request {
        attacker: a,
        weapon: "rifle-round".into(),
        attack: "shot".into(),
        variant: "point".into(),
        span_ms: 1,
        speed_mm_s: 850_000,
        charge_pm: 0,
        path: Vec::new(),
        weapons: Vec::new(),
        hand: None,
        targets: vec![Target {
            body: b,
            at: Placement::Posed(Pose::rest([x, 0, 0], 0)),
        }],
    };
    let claims: Vec<_> = (0..=64).map(|i| claim(i * 250)).collect();
    // Run at 10 m/s on a straight line. The target reaches 5 m at receipt.
    let mut step: i32 = -80;
    for delay in [0, 50, 100, 200, 250, 350, 450, 500, 600, 750, 1000] {
        while step * 25 <= delay {
            let when = received.checked_add_signed(i64::from(step * 25)).unwrap();
            store.pose(b, when, &Pose::rest([5000 + step * 250, 0, 0], 0));
            step += 1;
        }
        store.sync();
        let mut accepted = 0;
        let mut rejected = 0;
        let mut missed = 0;
        let mut extra = 0;
        for lag in [0, 100, 200, 250] {
            game.pong(a, 1000, 1000 + lag);
            // 100 ms interpolation + RTT + 100 ms band, capped at 450 ms.
            // Reference path has 500 mm slack on each side.
            let low = 5000 - 10 * (200 + lag as i32) - 500;
            for (i, req) in claims.iter().enumerate() {
                let expected = (low..=5500).contains(&(i as i32 * 250));
                let got = game.check_blow(a, req, received).is_ok();
                accepted += usize::from(expected);
                rejected += usize::from(!expected);
                missed += usize::from(expected && !got);
                extra += usize::from(!expected && got);
            }
        }
        if delay == 0 {
            assert_eq!((missed, extra), (0, 0));
        }
        println!(
            "queue_ms={delay} valid={accepted} invalid={rejected} false_reject={missed} false_accept={extra}"
        );
    }
    // Isolate the common case with a full history but no queue.
    let now = received + 1000;
    let req = claim(14_000);
    let mut ns = Vec::with_capacity(2000);
    for _ in 0..2000 {
        let t = Instant::now();
        game.check_blow(a, &req, now).unwrap();
        ns.push(t.elapsed().as_nanos());
    }
    ns.sort_unstable();
    println!(
        "checks=2000 median_ns={} p95_ns={}",
        (ns[999] + ns[1000]) / 2,
        ns[1899]
    );
}
