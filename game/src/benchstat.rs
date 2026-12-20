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

/// Linux accounts CPU time and runnable wait separately for the *current*
/// thread. Sample at handler entry, primary reply and completion, outside the
/// database writer. Missing counters must not look like zero cost.
#[derive(Clone, Copy)]
pub(crate) struct Schedule {
    cpu_ns: u64,
    wait_ns: u64,
}

impl Schedule {
    pub(crate) fn sample() -> Option<Self> {
        if !cfg!(target_os = "linux") || !on() {
            return None;
        }
        let line = std::fs::read_to_string("/proc/thread-self/schedstat").ok()?;
        let mut fields = line.split_ascii_whitespace();
        Some(Self {
            cpu_ns: fields.next()?.parse().ok()?,
            wait_ns: fields.next()?.parse().ok()?,
        })
    }

    pub(crate) fn since(self, start: Self, stage: &str) -> String {
        format!(" {stage}_cpu_us={} {stage}_runnable_us={}",
            self.cpu_ns.saturating_sub(start.cpu_ns) / 1000,
            self.wait_ns.saturating_sub(start.wait_ns) / 1000)
    }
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
/// (Native bots 6e) Melee blows (`strike`, `live`, `flail`) the same way,
/// on their own `blows:` line, to line up with stutters in a melee match.
struct Timings {
    name: &'static str,
    waited_us: Vec<u64>,
    checked_us: Vec<u64>,
    judged_us: Vec<u64>,
    replied_us: Vec<u64>,
    since: Instant,
}

fn timings(melee: bool) -> std::sync::MutexGuard<'static, Timings> {
    static S: OnceLock<Mutex<Timings>> = OnceLock::new();
    static B: OnceLock<Mutex<Timings>> = OnceLock::new();
    let (cell, name) = if melee { (&B, "blows") } else { (&S, "shots") };
    cell.get_or_init(|| Mutex::new(Timings { name, waited_us: Vec::new(), checked_us: Vec::new(), judged_us: Vec::new(), replied_us: Vec::new(), since: Instant::now() })).lock().unwrap_or_else(|e| e.into_inner())
}

/// A `shot` line waited `waited` in its queue and was checked in `checked`.
pub fn shot_checked(waited: Duration, checked: Duration) {
    checked_in(false, waited, checked);
}

/// Time to enqueue the committed primary hit. Judgment below includes
/// the remaining work on the session, including secondary explosions.
pub fn shot_replied(took: Duration) {
    timings(false).replied_us.push(us(took));
}

/// A `shot` line was judged in `took`.
pub fn shot_judged(took: Duration) {
    judged_in(false, took);
}

/// A melee blow line waited `waited` in its queue and was checked in `checked`.
pub fn blow_checked(waited: Duration, checked: Duration) {
    checked_in(true, waited, checked);
}

/// A melee blow line was judged in `took`.
pub fn blow_judged(took: Duration) {
    judged_in(true, took);
}

fn checked_in(melee: bool, waited: Duration, checked: Duration) {
    let mut s = timings(melee);
    s.waited_us.push(us(waited));
    s.checked_us.push(us(checked));
}

fn judged_in(melee: bool, took: Duration) {
    let mut s = timings(melee);
    s.judged_us.push(us(took));
    if s.since.elapsed() < EVERY {
        return;
    }
    let name = s.name;
    let mut line = format!("{name}: waited {} · checked {} · judged {}", summary(&mut s.waited_us), summary(&mut s.checked_us), summary(&mut s.judged_us));
    if !s.replied_us.is_empty() {
        line.push_str(&format!(" · replied {}", summary(&mut s.replied_us)));
        s.replied_us.clear();
    }
    s.waited_us.clear();
    s.checked_us.clear();
    s.judged_us.clear();
    s.since = Instant::now();
    drop(s);
    println!("{line}");
}

/// Wall time between transaction boundaries. Entry includes Fold3 setup
/// and lock acquisition. The tail includes local drops and commit hooks.
/// Neither interval implies time on CPU or time spent on a particular lock.
#[derive(Default)]
pub(crate) struct StrikeCost {
    begin: Duration,
    setup: Duration,
    armour: Duration,
    contact: Duration,
    damage: Duration,
    tail: Duration,
    count: usize,
    max: Duration,
}

impl StrikeCost {
    fn add(&mut self, cost: Self) {
        self.begin += cost.begin;
        self.setup += cost.setup;
        self.armour += cost.armour;
        self.contact += cost.contact;
        self.damage += cost.damage;
        self.tail += cost.tail;
        self.count += cost.count;
        self.max = self.max.max(cost.max);
    }

    pub fn record(self, batch: Option<&mut Self>) {
        if let Some(sum) = batch {
            sum.add(self);
        } else if self.max >= Duration::from_millis(25) {
            self.report("slow strike");
        }
    }

    pub fn report(&self, what: &str) {
        if self.count != 0 {
            println!(
                "stats: {what} n={} begin={}µs setup={}µs contact={}µs damage={}µs tail={}µs max={}µs armour={}µs",
                self.count, us(self.begin), us(self.setup), us(self.contact), us(self.damage), us(self.tail), us(self.max), us(self.armour)
            );
        }
    }
}

pub(crate) struct StrikeTimer {
    start: Instant,
    entered: Instant,
    before_armour: Instant,
    placed: Instant,
    carved: Instant,
    leaving: Instant,
}

impl StrikeTimer {
    pub fn start() -> Option<Self> {
        on().then(|| {
            let start = Instant::now();
            Self { start, entered: start, before_armour: start, placed: start, carved: start, leaving: start }
        })
    }
    pub fn entered(&mut self) { self.entered = Instant::now(); }
    pub fn before_armour(&mut self) { self.before_armour = Instant::now(); }
    pub fn placed(&mut self) { self.placed = Instant::now(); }
    pub fn carved(&mut self) { self.carved = Instant::now(); }
    pub fn leaving(&mut self) { self.leaving = Instant::now(); }

    /// Successful writes only. Print outside the writer and combine an
    /// entire fragment series into one line to avoid perturbing its timing.
    pub fn committed(self) -> StrikeCost {
        let end = Instant::now();
        StrikeCost {
            begin: self.entered - self.start,
            setup: self.placed - self.entered,
            // A subset of setup. Keep existing totals comparable across builds.
            armour: self.placed - self.before_armour,
            contact: self.carved - self.placed,
            damage: self.leaving - self.carved,
            tail: end - self.leaving,
            count: 1,
            max: end - self.start,
        }
    }
}
