//! Time construction separately from AI decisions and model parsing.
//! Run from the repository root with cargo run --release -p clash-bots --example perf-nav.
//! Optional arguments select maps, e.g. -- yard.
use clash_bots::page::{movement, place};
use clash_core::nav::{Body, Nav};
use std::time::Instant;

fn main() {
    let maps: Vec<_> = std::env::args().skip(1).collect();
    for (name, files) in [
        ("hall", &["hall", "hall-floor"][..]),
        ("crypt", &["crypt"][..]),
        ("yard", &["yard-wheel", "yard-floor"][..]),
    ] {
        if !maps.is_empty() && !maps.iter().any(|m| m == name) {
            continue;
        }
        let plan: String = files
            .iter()
            .map(|f| std::fs::read_to_string(format!("game/models/{f}.txt")).unwrap())
            .collect();
        let place = place::parse(&plan).and_then(place::build).unwrap();
        let c = movement::C::default();
        let body = Body {
            hull: 0.4,
            height: c.HEIGHT,
            step: c.STEP,
            jump: c.JUMP_HEIGHT - 0.1,
        };
        let start = Instant::now();
        let mut nav = Nav::new(&place.core, body);
        assert!(nav.grow(&place.core, || true));
        let ms = start.elapsed().as_secs_f64() * 1000.;
        println!(
            "{name} nodes={} digest={} build_ms={ms:.3}",
            nav.nodes(),
            nav.digest()
        );
    }
}
