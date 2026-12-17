//! (Rules as data, slice 1) A measuring aid, off unless the server runs
//! with `CLASH_STATS=1`: how long a move takes from its line arriving to
//! its relay going out, and how long its line takes to handle. Every ten
//! seconds one line on the server's output:
//! `stats: relay n=… p50=…µs p95=… max=… · handle n=… p50=… p95=… max=…`.
//! Off, each call is one load of a flag. Not a game number: hosting.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::schema::BodyId;

/// How often the line is printed.
const EVERY: Duration = Duration::from_secs(10);

/// Whether the server measures (`CLASH_STATS=1`).
pub fn on() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("CLASH_STATS").is_ok_and(|v| v == "1"))
}

struct Tally {
    /// Each body's latest move not yet relayed: when its line arrived.
    pending: HashMap<BodyId, Instant>,
    relay_us: Vec<u64>,
    handle_us: Vec<u64>,
    /// (slice 4) the warmth ticks: working out the facts, and their write
    work_us: Vec<u64>,
    write_us: Vec<u64>,
    /// (slice 3) a blow's check where its targets were
    blow_us: Vec<u64>,
    /// (slice 6) the spawn heat's working out, and its write
    heat_us: Vec<u64>,
    heat_write_us: Vec<u64>,
    since: Instant,
}

fn tally() -> std::sync::MutexGuard<'static, Tally> {
    static T: OnceLock<Mutex<Tally>> = OnceLock::new();
    T.get_or_init(|| Mutex::new(Tally { pending: HashMap::new(), relay_us: Vec::new(), handle_us: Vec::new(), work_us: Vec::new(), write_us: Vec::new(), blow_us: Vec::new(), heat_us: Vec::new(), heat_write_us: Vec::new(), since: Instant::now() }))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn us(d: Duration) -> u64 {
    u64::try_from(d.as_micros()).unwrap_or(u64::MAX)
}

/// Body `body`'s move, whose line arrived at `came`, was taken: the next
/// relay that carries it ends its delay.
pub fn moved(body: BodyId, came: Instant) {
    if on() {
        tally().pending.insert(body, came);
    }
}

/// A move's line was handled, `took` after it arrived.
pub fn handled(took: Duration) {
    if on() {
        tally().handle_us.push(us(took));
    }
}

/// (Slice 4) A warmth tick worked its facts out in `work` and wrote them
/// in `write`.
pub fn warmed(work: Duration, write: Duration) {
    if on() {
        let mut t = tally();
        t.work_us.push(us(work));
        t.write_us.push(us(write));
    }
}

/// (Slice 3) A blow's targets were checked where they were, in `took`.
pub fn blow(took: Duration) {
    if on() {
        tally().blow_us.push(us(took));
    }
}

/// (Slice 6) The spawn heat was worked out in `work` and written in
/// `write`.
pub fn heated(work: Duration, write: Duration) {
    if on() {
        let mut t = tally();
        t.heat_us.push(us(work));
        t.heat_write_us.push(us(write));
    }
}

/// Every pending move went out (the poses frame was queued on every page).
pub fn relayed() {
    if !on() {
        return;
    }
    let mut t = tally();
    let now = Instant::now();
    let done: Vec<u64> = t.pending.drain().map(|(_, came)| us(now.saturating_duration_since(came))).collect();
    t.relay_us.extend(done);
    if t.since.elapsed() >= EVERY {
        let mut line = format!("stats: relay {} · handle {}", summary(&mut t.relay_us), summary(&mut t.handle_us));
        if !t.work_us.is_empty() {
            let (n, sum) = (t.work_us.len(), t.work_us.iter().sum::<u64>() + t.write_us.iter().sum::<u64>());
            line.push_str(&format!(" · warmth work {} write {} total={sum}µs over {n} ticks", summary(&mut t.work_us), summary(&mut t.write_us)));
        }
        if !t.blow_us.is_empty() {
            line.push_str(&format!(" · blow check {}", summary(&mut t.blow_us)));
        }
        if !t.heat_us.is_empty() {
            line.push_str(&format!(" · heat work {} write {}", summary(&mut t.heat_us), summary(&mut t.heat_write_us)));
        }
        t.relay_us.clear();
        t.blow_us.clear();
        t.heat_us.clear();
        t.heat_write_us.clear();
        t.handle_us.clear();
        t.work_us.clear();
        t.write_us.clear();
        t.since = now;
        drop(t);
        println!("{line}");
    }
}

/// Count, median, 95th percentile and most of `v` (µs).
fn summary(v: &mut [u64]) -> String {
    if v.is_empty() {
        return "n=0".into();
    }
    v.sort_unstable();
    let q = |p: f64| v[((v.len() as f64 * p) as usize).min(v.len() - 1)];
    format!("n={} p50={}µs p95={}µs max={}µs", v.len(), q(0.5), q(0.95), v[v.len() - 1])
}

/// (Shellshock, late deaths) Every round's `shot` line, always measured:
/// how long it waited in its socket's queue before it was taken, how long
/// its blow check took (where its targets were) and how long it took to
/// judge (`strike::apply_shot`, its transaction). One line every ten
/// seconds while rounds hit: `shots: waited … · checked … · judged …`.
struct Shots {
    waited_us: Vec<u64>,
    checked_us: Vec<u64>,
    judged_us: Vec<u64>,
    since: Instant,
}

fn shots() -> std::sync::MutexGuard<'static, Shots> {
    static S: OnceLock<Mutex<Shots>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(Shots { waited_us: Vec::new(), checked_us: Vec::new(), judged_us: Vec::new(), since: Instant::now() })).lock().unwrap_or_else(|e| e.into_inner())
}

/// A `shot` line waited `waited` in its queue and was checked in `checked`.
pub fn shot_checked(waited: Duration, checked: Duration) {
    let mut s = shots();
    s.waited_us.push(us(waited));
    s.checked_us.push(us(checked));
}

/// A `shot` line was judged in `took`.
pub fn shot_judged(took: Duration) {
    let mut s = shots();
    s.judged_us.push(us(took));
    if s.since.elapsed() < EVERY {
        return;
    }
    let line = format!("shots: waited {} · checked {} · judged {}", summary(&mut s.waited_us), summary(&mut s.checked_us), summary(&mut s.judged_us));
    s.waited_us.clear();
    s.checked_us.clear();
    s.judged_us.clear();
    s.since = Instant::now();
    drop(s);
    println!("{line}");
}

/// (The hot lane) One line of a page's, by its first word: how long it
/// waited from arriving until its turn, and how long its turn took (its
/// checks, its transaction, its reply). Every ten seconds a line a kind,
/// the costliest first: `lines: shot n=… wait p50=… max=… took p50=… max=…
/// sum=…ms`. Says which lines hold a connection's thread, and so which a
/// shot waits behind.
pub fn line(kind: &str, waited: Duration, took: Duration) {
    if !on() {
        return;
    }
    struct Kind {
        wait: Vec<u64>,
        took: Vec<u64>,
    }
    static T: OnceLock<Mutex<(HashMap<String, Kind>, Instant)>> = OnceLock::new();
    let mut t = T.get_or_init(|| Mutex::new((HashMap::new(), Instant::now()))).lock().unwrap_or_else(|e| e.into_inner());
    let k = match t.0.get_mut(kind) {
        Some(k) => k,
        None => t.0.entry(kind.to_string()).or_insert(Kind { wait: Vec::new(), took: Vec::new() }),
    };
    k.wait.push(us(waited));
    k.took.push(us(took));
    if t.1.elapsed() < EVERY {
        return;
    }
    t.1 = Instant::now();
    let mut kinds: Vec<(String, Kind)> = t.0.drain().collect();
    drop(t);
    kinds.sort_by_key(|(_, k)| std::cmp::Reverse(k.took.iter().sum::<u64>()));
    let mid = |v: &mut Vec<u64>| {
        v.sort_unstable();
        (v[v.len() / 2], v[v.len() - 1])
    };
    let mut out = String::from("lines:");
    for (name, mut k) in kinds.into_iter().take(12) {
        let sum = k.took.iter().sum::<u64>() / 1000;
        let ((w50, wmax), (t50, tmax)) = (mid(&mut k.wait), mid(&mut k.took));
        out.push_str(&format!(" · {name} n={} wait p50={w50}µs max={wmax} took p50={t50}µs max={tmax} sum={sum}ms", k.took.len()));
    }
    println!("{out}");
}
