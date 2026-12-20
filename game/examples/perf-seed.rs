//! Prepare the fresh Yard used by tools/perf/shellshock.sh.
//! CLASH_SEED_CHECKPOINT=1 puts the initial gear in a checkpoint table
//! before the server opens this disposable match.
use duel::{dm::Match, place, tuning, weather};

fn main() {
    let kind: u8 = std::env::args().nth(1).unwrap().parse().unwrap();
    let bots: i64 = std::env::args().nth(2).unwrap().parse().unwrap();
    assert!((0..=4).contains(&bots));
    std::fs::create_dir("data").expect("run from an empty directory with no existing saves");
    let _here = place::Here::set(place::index_of("yard").unwrap());
    let m = Match::open_mode(std::path::Path::new("data/shellshock-yard"), true).unwrap();
    // Prepare returning humans in this disposable save. The regular
    // join path will keep their bodies and stances, independent of spawn
    // heat, clock time and the order in which the sockets arrive.
    if std::env::var("FIXED_SEATS").as_deref() == Ok("1") {
        let count = std::env::var("HUMANS")
            .unwrap_or_else(|_| "2".into())
            .parse::<usize>()
            .unwrap();
        // Moving from anchor 5 to the adjacent bay at 2 turns the line
        // of fire by 589 mrad. Rotate both fighters to keep the same aspect.
        let close = std::env::var("CLOSE_SEATS").as_deref() == Ok("1");
        let nearby = std::env::var("NEARBY_SEAT").as_deref() == Ok("1");
        if nearby {
            assert!(close && count == 3 && bots == 0);
        }
        let seats = [
            ("first", if close { 2 } else { 5 }),
            ("second", 1),
            ("third", 3),
            ("fourth", 7),
            ("fifth", 9),
            ("sixth", 12),
        ];
        assert!((2..=seats.len()).contains(&count) && count + bots as usize <= seats.len());
        for &(who, number) in &seats[..count] {
            let (body, mut stance) = m.join(who, who, "slight", 0, 5).unwrap();
            // A stationary rifleman beside the target, as in perf-chain
            // --nearby. The other two seats and rifle path stay unchanged.
            let [x, y, z, mut yaw] = if nearby && who == "third" {
                [73_200, 3000, 14_550, 1571]
            } else {
                place::get().anchor(&format!("gun-spawn-{number}")).unwrap()
            };
            if close {
                match number {
                    2 => yaw = place::get().anchor("gun-spawn-5").unwrap()[3] + 589,
                    1 => yaw += 589,
                    _ => {}
                }
            }
            stance.pos_mm = [x, y, z];
            stance.yaw_mrad = yaw;
            m.db()
                .write(|tx| tx.stance.upsert(body, stance.clone()))
                .unwrap();
            println!("seat {who} {body} {x} {y} {z} {yaw}");
        }
    }
    tuning::set(m.db(), "dm.bots", (bots * 1000) as _).unwrap();
    let weather = weather::Aid::Set(kind, if kind == 0 { 0 } else { 1000 }, 0);
    weather::aid(m.db(), weather, 1).unwrap();
    weather::aid(m.db(), weather::Aid::Hour(1200), 1).unwrap();
    if std::env::var("CLASH_SEED_CHECKPOINT").as_deref() == Ok("1") {
        let epoch = m.db().checkpoint().unwrap().expect("expected a saved Yard");
        let stats = m.db().store().stats();
        assert_eq!(stats.tables, 1);
        println!("checkpoint epoch={epoch} tables={}", stats.tables);
    }
}
