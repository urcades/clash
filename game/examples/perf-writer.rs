//! Calibration for the grid save trace. Run with CLASH_STATS=1.
//! Hold an unrelated arena write across the twentieth step, when the
//! 20 Hz grid first persists its clock and dirty chunks.
use duel::{grid, place, schema};
use std::sync::{Arc, Barrier};
use std::time::{Duration, Instant};

fn run(hold_ms: u64) -> u32 {
    let db = Arc::new(schema::memory());
    grid::set_snow(&db, 500).unwrap();
    grid::pour_as(&db, [0, 10, 3000], 1, grid::BLOOD).unwrap();
    for step in 0..20 {
        grid::tick(&db, step * grid::STEP_MS).unwrap();
    }
    let ready = Barrier::new(2);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            db.write(|_| {
                ready.wait();
                std::thread::sleep(Duration::from_millis(hold_ms));
                Ok(())
            })
            .unwrap();
        });
        ready.wait();
        let start = Instant::now();
        grid::tick(&db, 20 * grid::STEP_MS).unwrap();
        println!("hold_ms={hold_ms} tick_us={}", start.elapsed().as_micros());
    });
    db.read(|r| {
        assert_eq!(r.grid_clock.get(&0).unwrap().unwrap().step, 20);
        assert!(r.grid_cells.iter().next().is_some());
        grid::Grid::load(place::get(), r).unwrap().hash()
    })
}

fn main() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let initial = run(0);
    for delay in [0, 50, 100] {
        assert_eq!(run(delay), initial);
    }
}
