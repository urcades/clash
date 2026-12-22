//! Time construction separately from AI decisions and model parsing.
//! Run from the repository root with cargo run --release -p clash-bots --example perf-nav.
//! Select maps by name, e.g. -- yard. Add --routes for all ordered spawn pairs.
use clash_bots::page::{movement, place};
use clash_core::nav::{Body, Nav};
use std::time::Instant;

fn main() {
    let mut maps: Vec<_> = std::env::args().skip(1).collect();
    let check_routes = maps.iter().any(|m| m == "--routes");
    maps.retain(|m| m != "--routes");
    for (name, files) in [
        ("hall", &["hall", "hall-floor"][..]),
        ("crypt", &["crypt"][..]),
        ("yard", &["yard-wheel", "yard-floor", "yard-carvings"][..]),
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
        if check_routes {
            routes(name, &place, &nav);
        }
    }
}

/// All ordered pairs of different spawns. Run first without a cost field,
/// then with fixed hazardous strips to exercise memoization and re-routing.
fn routes(name: &str, place: &place::Built, nav: &Nav) {
    let prefix = if name == "yard" { "gun-spawn" } else { "spawn" };
    let starts: Vec<_> = (1..)
        .map_while(|n| {
            let label = format!("{prefix}-{n}");
            let (_, a) = place.anchors.iter().find(|(k, _)| *k == label)?;
            Some([0, 1, 2].map(|i| a[i] as f64 / 1000.))
        })
        .collect();
    assert!(starts.len() > 1);
    let mut scratch = clash_core::nav::Scratch::default();
    let mut path = Vec::new();
    for weighted in [false, true] {
        let mut digest = 0u64;
        let (mut pairs, mut calls) = (0, 0);
        let start = Instant::now();
        for &from in &starts {
            for &to in &starts {
                if from == to {
                    continue;
                }
                let mut danger = |x: f64, y: f64, z: f64| {
                    calls += 1;
                    if (x.abs() < 1.25 && y < 1.25) || z.abs() < 1.0 {
                        2.234
                    } else {
                        0.
                    }
                };
                let found = nav.find(
                    &mut scratch,
                    from,
                    to,
                    2.2,
                    20_000.,
                    if weighted { Some(&mut danger) } else { None },
                    &mut path,
                );
                pairs += 1;
                for w in &path {
                    digest = digest
                        .wrapping_mul(1_000_003)
                        .wrapping_add(w.node as u64 * 3 + u64::from(w.kind));
                }
                digest = digest
                    .wrapping_mul(1_000_003)
                    .wrapping_add(u64::from(found));
            }
        }
        let ms = start.elapsed().as_secs_f64() * 1000.;
        println!(
            "{name} weighted={weighted} pairs={pairs} calls={calls} route_digest={digest} routes_ms={ms:.3}"
        );
    }
}
