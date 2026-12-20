//! Prepare the fresh Yard used by tools/perf/shellshock.sh.
use duel::{dm::Match, place, tuning, weather};

fn main() {
    let kind: u8 = std::env::args().nth(1).unwrap().parse().unwrap();
    let bots: i64 = std::env::args().nth(2).unwrap().parse().unwrap();
    assert!((0..=4).contains(&bots));
    std::fs::create_dir("data").expect("run from an empty directory with no existing saves");
    let _here = place::Here::set(place::index_of("yard").unwrap());
    let m = Match::open_mode(std::path::Path::new("data/shellshock-yard"), true).unwrap();
    tuning::set(m.db(), "dm.bots", (bots * 1000) as _).unwrap();
    let weather = weather::Aid::Set(kind, if kind == 0 { 0 } else { 1000 }, 0);
    weather::aid(m.db(), weather, 1).unwrap();
    weather::aid(m.db(), weather::Aid::Hour(1200), 1).unwrap();
}
