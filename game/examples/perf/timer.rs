//! Per-replay CPU and runnable wait on Linux, sampled outside the timed region.
//! The scheduler counters can lag a tick.
use std::time::Instant;

fn schedule() -> (u64, u64) {
    let line = std::fs::read_to_string("/proc/thread-self/schedstat")
        .expect("CLASH_REPLAY_SCHED requires Linux scheduler statistics");
    let mut fields = line
        .split_ascii_whitespace()
        .take(2)
        .map(|n| n.parse().unwrap());
    (fields.next().unwrap(), fields.next().unwrap())
}

pub(super) struct Timer {
    schedule: Option<(u64, u64)>,
    pub(super) start: Instant,
}

impl Timer {
    pub(super) fn start() -> Self {
        Self {
            schedule: std::env::var("CLASH_REPLAY_SCHED")
                .is_ok_and(|s| s == "1")
                .then(schedule),
            start: Instant::now(),
        }
    }

    pub(super) fn finish(self) -> u128 {
        let us = self.start.elapsed().as_micros();
        if let Some((cpu, wait)) = self.schedule {
            let (end_cpu, end_wait) = schedule();
            println!(
                "stats: replay cpu={}µs runnable={}µs",
                (end_cpu - cpu) / 1000,
                (end_wait - wait) / 1000
            );
        }
        us
    }
}
