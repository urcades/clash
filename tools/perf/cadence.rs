// Compiled against the release library by cadence.sh.
use duel::{dm::Match, gun, kits::KITS, tuning};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

fn main() {
    if std::env::args().nth(1).as_deref() == Some("prepare") {
        // Only touch a fresh, disposable store.
        std::fs::create_dir("data").unwrap();
        let m = Match::open_mode(Path::new("data/shellshock"), true).unwrap();
        tuning::set(m.db(), "dm.bots", 0).unwrap();
        return;
    }
    for (weapon, fps) in [
        (gun::GATLING, 60),
        (gun::GATLING, 120),
        (gun::GATLING, 144),
        (gun::SMG, 30),
        (gun::SMG, 60),
        (gun::BEAM, 30),
        (gun::BEAM, 60),
        (gun::RIFLE, 60),
    ] {
        let m = Match::open_mode(Path::new(&format!("test-{weapon}-{fps}")), true).unwrap();
        let _here = m.here();
        let kit = KITS
            .iter()
            .position(|k| k.right.is_some_and(|(w, _)| w == weapon))
            .unwrap();
        let (body, stance) = m.join("bench", "Bench", "slight", 0, kit as u8).unwrap();
        let db = m.db();
        let (id, _, g) = db.write(|tx| gun::held(tx, body)).unwrap().unwrap();
        assert_eq!(gun::row(weapon).unwrap().round, g.round);
        let rounds = db.read(|r| gun::rounds(r, id)).unwrap();
        let mut from = stance.pos_mm;
        from[1] += 1250;
        let base = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
            + 1000;
        let mut ready = 0.0;
        let mut sent = 0;
        let mut refused = 0;
        for i in 0..10000 {
            // Match gunInput's frame clock and round to server milliseconds.
            let now = f64::from(i * 1000) / f64::from(fps);
            if now < ready {
                continue;
            }
            ready = (if now - ready < 34.0 { ready } else { now }) + f64::from(g.cycle_ms);
            let f = gun::Fire {
                body,
                round: rounds[sent].1,
                from,
                dir: [0, 0, 1000],
                body_mm_s: [0; 3],
                charged: false,
            };
            if let Err(e) = gun::fire(db, &f, base + now.round() as u64) {
                assert!(e.contains("gun fires again"), "{e}");
                refused += 1;
            }
            sent += 1;
            if sent == usize::from(g.mag) {
                break;
            }
        }
        assert_eq!(sent, usize::from(g.mag));
        println!("handler {weapon} {fps} Hz  {refused}/{sent} refused");
    }
}
