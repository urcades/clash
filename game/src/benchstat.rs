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

/// Exclusive intervals within damage. Repeated bodies add to each interval.
/// Keep these local to the write. Only committed costs reach the log.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Damage {
    Gear,
    Cells,
    Parts,
    Split,
    Follow,
    Wounds,
    Kept,
    Signal,
    Bones,
    Tissue,
    Release,
    Extras,
    Pain,
    Debris,
    Vitals,
    Ledger,
    Harm,
    Finish,
}

const PHASES: [Damage; 18] = [
    Damage::Gear,
    Damage::Cells,
    Damage::Parts,
    Damage::Split,
    Damage::Follow,
    Damage::Wounds,
    Damage::Kept,
    Damage::Signal,
    Damage::Bones,
    Damage::Tissue,
    Damage::Release,
    Damage::Extras,
    Damage::Pain,
    Damage::Debris,
    Damage::Vitals,
    Damage::Ledger,
    Damage::Harm,
    Damage::Finish,
];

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
    phases: [Duration; PHASES.len()],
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
        for (total, sample) in self.phases.iter_mut().zip(cost.phases) {
            *total += sample;
        }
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
            use std::fmt::Write;
            let mut detail = String::new();
            for (name, duration) in PHASES.into_iter().zip(self.phases) {
                let _ = write!(detail, " {name:?}={}µs", us(duration));
            }
            println!(
                "stats: {what} n={} begin={}µs setup={}µs contact={}µs damage={}µs tail={}µs max={}µs armour={}µs{detail}",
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
    phases: [Duration; PHASES.len()],
    leaving: Instant,
}

impl StrikeTimer {
    pub fn start() -> Option<Self> {
        on().then(|| {
            let start = Instant::now();
            Self { start, entered: start, before_armour: start, placed: start, carved: start, leaving: start, phases: [Duration::ZERO; PHASES.len()] }
        })
    }
    pub fn entered(&mut self) { self.entered = Instant::now(); }
    pub fn before_armour(&mut self) { self.before_armour = Instant::now(); }
    pub fn placed(&mut self) { self.placed = Instant::now(); }
    pub fn carved(&mut self) {
        self.carved = Instant::now();
        self.leaving = self.carved;
        self.phases.fill(Duration::ZERO);
    }

    pub fn end(&mut self, phase: Damage) {
        let now = Instant::now();
        self.phases[phase as usize] += now - self.leaving;
        self.leaving = now;
    }

    pub fn leaving(&mut self) { self.end(Damage::Finish); }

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
            phases: self.phases,
            tail: end - self.leaving,
            count: 1,
            max: end - self.start,
        }
    }
}

/// One stack per synchronous grenade chain. Push only after the place
/// breaks successfully, so a refused nested grenade leaves no frame.
#[derive(Default)]
pub(crate) struct Detonations(Vec<Detonation>);

#[derive(Clone, Copy)]
pub(crate) struct Boundary {
    wall: Instant,
    cpu_ns: Option<u64>,
}

impl Boundary {
    fn sample() -> Self {
        Self { wall: Instant::now(), cpu_ns: Schedule::sample().map(|s| s.cpu_ns) }
    }

    fn since(self, start: Self) -> Span {
        Span {
            wall: self.wall.saturating_duration_since(start.wall),
            cpu_ns: self.cpu_ns.zip(start.cpu_ns).map(|(end, begin)| end.saturating_sub(begin)),
        }
    }
}

#[derive(Clone, Copy)]
struct Span {
    wall: Duration,
    cpu_ns: Option<u64>,
}

impl Span {
    const ZERO: Self = Self { wall: Duration::ZERO, cpu_ns: Some(0) };

    fn without(self, children: Self) -> Self {
        Self {
            wall: self.wall.saturating_sub(children.wall),
            cpu_ns: self.cpu_ns.zip(children.cpu_ns).map(|(all, nested)| all.saturating_sub(nested)),
        }
    }

    fn add(&mut self, child: Self) {
        self.wall += child.wall;
        self.cpu_ns = self.cpu_ns.zip(child.cpu_ns).map(|(a, b)| a + b);
    }
}

struct Detonation {
    item: crate::schema::ItemId,
    start: Boundary,
    phase: Boundary,
    broken: Span,
    fragments: Span,
    children: Span,
}

impl Detonation {
    fn pressure_at(&mut self, now: Boundary) {
        self.fragments = now.since(self.phase).without(self.children);
        self.phase = now;
        self.children = Span::ZERO;
    }
}

struct DetonationCost {
    item: crate::schema::ItemId,
    parent: crate::schema::ItemId,
    broken: Span,
    fragments: Span,
    pressure: Span,
    inclusive: Span,
}

impl DetonationCost {
    fn report(&self) {
        use std::fmt::Write;
        let mut line = format!("stats: detonation item={} parent={}", self.item, self.parent);
        for (name, span) in [("break", self.broken), ("fragments", self.fragments), ("pressure", self.pressure), ("inclusive", self.inclusive)] {
            let _ = write!(line, " {name}_us={}", us(span.wall));
            if let Some(ns) = span.cpu_ns {
                let _ = write!(line, " {name}_cpu_us={}", ns / 1000);
            }
        }
        println!("{line}");
    }
}

impl Detonations {
    pub(crate) fn start() -> Option<Boundary> {
        on().then(Boundary::sample)
    }

    pub(crate) fn fragments(&mut self, item: crate::schema::ItemId, start: Option<Boundary>) {
        if let Some(start) = start {
            self.push(item, start, Boundary::sample());
        }
    }

    fn push(&mut self, item: crate::schema::ItemId, start: Boundary, now: Boundary) {
        self.0.push(Detonation { item, start, phase: now, broken: now.since(start), fragments: Span::ZERO, children: Span::ZERO });
    }

    pub(crate) fn pressure(&mut self) {
        if let Some(frame) = self.0.last_mut() {
            frame.pressure_at(Boundary::sample());
        }
    }

    pub(crate) fn finish(&mut self) {
        if !self.0.is_empty() {
            self.finish_at(Boundary::sample()).report();
        }
    }

    fn finish_at(&mut self, now: Boundary) -> DetonationCost {
        let frame = self.0.pop().expect("a detonation in progress");
        let inclusive = now.since(frame.start);
        // A child's inclusive interval already covers its descendants.
        // Debit it once, to the phase in which its parent is suspended.
        let parent = self.0.last_mut().map_or(0, |outer| {
            outer.children.add(inclusive);
            outer.item
        });
        DetonationCost {
            item: frame.item, parent, broken: frame.broken, fragments: frame.fragments,
            pressure: now.since(frame.phase).without(frame.children), inclusive,
        }
    }
}

#[test]
fn detonation_phases_exclude_nested_fragments_and_pressure() {
    let base = Instant::now();
    let at = |n| Boundary { wall: base + Duration::from_micros(n), cpu_ns: Some(n * 700) };
    let mut chain = Detonations::default();
    chain.push(1, at(0), at(5));
    chain.push(2, at(10), at(12));
    chain.0.last_mut().unwrap().pressure_at(at(15));
    chain.push(3, at(16), at(17));
    chain.0.last_mut().unwrap().pressure_at(at(18));
    let grandchild = chain.finish_at(at(20));
    let child = chain.finish_at(at(25));
    chain.0.last_mut().unwrap().pressure_at(at(35));
    chain.push(4, at(40), at(42));
    chain.0.last_mut().unwrap().pressure_at(at(44));
    let sibling = chain.finish_at(at(50));
    let root = chain.finish_at(at(60));
    for (row, parent, times) in [
        (grandchild, 2, [1, 1, 2, 4]),
        (child, 1, [2, 3, 6, 15]),
        (sibling, 1, [2, 2, 6, 10]),
        (root, 0, [5, 15, 15, 60]),
    ] {
        assert_eq!(row.parent, parent);
        for (phase, expected) in [row.broken, row.fragments, row.pressure, row.inclusive].into_iter().zip(times) {
            assert_eq!(us(phase.wall), expected);
            assert_eq!(phase.cpu_ns, Some(expected * 700));
        }
    }
    assert!(chain.0.is_empty());
}

#[test]
fn damage_intervals_cover_each_committed_strike_once() {
    let mut total = StrikeCost::default();
    for _ in 0..2 {
        let start = Instant::now();
        let mut timer = StrikeTimer {
            start, entered: start, before_armour: start, placed: start, carved: start,
            leaving: start, phases: [Duration::ZERO; PHASES.len()],
        };
        timer.carved();
        for phase in [Damage::Split, Damage::Signal, Damage::Split] {
            timer.end(phase);
        }
        timer.leaving();
        timer.committed().record(Some(&mut total));
    }
    assert_eq!(total.count, 2);
    assert_eq!(total.phases.iter().sum::<Duration>(), total.damage);
    for (i, phase) in PHASES.iter().enumerate() {
        assert_eq!(i, *phase as usize);
    }
}
