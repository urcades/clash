//! Rules as data, slice 1: the motion store
//! (`docs/superpowers/specs/2026-12-10-rules-as-data-design.md`, section 4).
//!
//! Where every body is, moment to moment. Poses last a moment and mean
//! nothing after a restart, so they never touch a durable store: each
//! durable store (a duel's arena, the deathmatch) has a second Fold3
//! database of its own, in memory ([`Motion`]), where a commit costs
//! microseconds and no disk. A restart starts it empty.
//!
//! - `poses`: each body's half-second window ([`WINDOW_MS`]), plus a
//!   bounded history for queued blows, keyed by (body, server ms). Each
//!   new pose retracts that body's expired rows in the same commit. A body
//!   that stops moving keeps its last pose.
//! - `latest`: a view, each body's newest pose.
//!
//! What goes in is only what the server already receives: a match page's
//! `dm-at` pose once the match took it (the bots' too), and a `stance`
//! line once it was kept (the duel's player, clone and extras; the
//! match's pages). The posture is the last `stance` line's and the feet
//! flags and grip the last `poise` line's; the velocity is worked out here
//! from the body's pose before (the server is told none). A `poise` or
//! `stance` that changes only the flags rewrites the body's newest row.
//!
//! The socket's thread hands each over ([`Store::pose`], [`Store::stance`],
//! [`Store::poise`]: a channel send) after the move was taken and is
//! already what the next poses frame relays; the store's own thread
//! commits everything waiting in one transaction. So writing adds no
//! delay to what any page sees.
//!
//! Later slices read [`Store::latest`] and [`Store::at`] (a body's pose
//! at a past server time).
//!
//! (Slice 2) Each pose is first seen for its feet (`falls::moved`): its
//! rows carry whether it is in the air and the top of its fall
//! ([`Store::air`]); the duel page's poses come too (`at`); a place the
//! server puts a body (a spawn, a respawn, a pull back) is written
//! ([`Store::put`], [`FROM_SERVER`]); a body laid down or made anew loses
//! its rows ([`Store::forget`]).

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};

use fold3::schema::{Codec, Db, Declare, MapView, Schema, Table};

use crate::pose::Pose;
use crate::schema::{Arena, BodyId, Stance};

/// The ordinary motion and velocity window (ms): the rewind of a blow
/// (`dm.rewind_ms`, 450) fits inside it.
pub const WINDOW_MS: u64 = 500;

/// A target can keep moving while the attacker's session resolves a
/// grenade chain. Allow one second of dispatch delay without extending
/// the window of poses a blow can claim.
const RETAIN_MS: u64 = WINDOW_MS + 1_000;

/// The most jobs one transaction takes.
const BATCH: usize = 4096;

/// A body's pose as the motion store keeps it: feet (mm), facing, pitch
/// and roll (mrad), lift (mm), velocity (mm/s), and its flags.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Moved {
    pub pos_mm: [i32; 3],
    pub yaw_mrad: i32,
    pub pitch_mrad: i32,
    pub roll_mrad: i32,
    pub lift_mm: i32,
    /// From this body's pose before, when that was within [`WINDOW_MS`]
    /// and earlier; else 0.
    pub vel_mm_s: [i32; 3],
    /// The posture its last `stance` line said (`down`: 0 standing .. 8
    /// rising).
    pub posture: u8,
    /// Its last `poise` line's flags (`push::SWING`, `STEP`, `DASH`,
    /// `LOW`) and grip (per mille).
    pub poise: u8,
    pub grip_pm: i32,
    /// What it came from: [`FROM_MOVE`], [`FROM_STANCE`] or
    /// [`FROM_SERVER`].
    pub from: u8,
    /// (Slice 2) 1 while the body is in the air (its feet over anything
    /// that holds them, by the place's heights, the water and the
    /// mechanisms: `falls::footing`), else 0; and the highest its feet
    /// were since it left the ground (mm), its feet's height when on it.
    pub air: u8,
    pub top_mm: i32,
}

/// A match page's `dm-at` pose.
pub const FROM_MOVE: u8 = 0;
/// A `stance` line.
pub const FROM_STANCE: u8 = 1;
/// (Slice 2) A place the server put the body (a spawn, a respawn, a
/// match's pull back, `dm-back`).
pub const FROM_SERVER: u8 = 2;

#[derive(Schema)]
pub struct Motion {
    /// (Body, server ms) -> its pose, retained for the window and queued blows.
    pub poses: Table<(BodyId, u64), Moved>,
    /// Body -> (server ms, pose) of its newest.
    #[view]
    pub latest: MapView<BodyId, (u64, Moved)>,
    /// (Slice 6) Spawn point (`spawn-<n>`'s n) -> its heat: the fighting
    /// and dying near it lately, cooling (`heat.rs`).
    pub heat: Table<u16, crate::heat::Heat>,
}

impl Declare for Motion {
    fn declare(b: &mut MotionBuilder) {
        b.latest.define(&b.poses.map_with(|k, v| (k.1, *v)).key_by_with(|k, _| k.0).max());
    }
}

/// What a socket hands the store's thread.
enum Job {
    Pose(BodyId, u64, Pose),
    Stance(BodyId, u64, Stance),
    Poise(BodyId, crate::push::Poise),
    /// (Slice 2) its feet in the air or not, and the top of its fall.
    Air(BodyId, u8, i32),
    /// (Slice 2) both in one: its air and then its pose.
    Seen(BodyId, u64, Pose, u8, i32),
    /// (Slice 2) a place the server put it.
    Put(BodyId, u64, Pose),
    /// (Slice 2) a body laid down or made anew: its rows go.
    Forget(BodyId),
    /// Answered once everything sent before it is committed.
    Sync(Sender<()>),
}

/// One durable store's motion store: the database, and the way into its
/// thread.
pub struct Store {
    db: Arc<Db<Motion>>,
    jobs: Mutex<Sender<Job>>,
}

impl Store {
    /// A fresh, empty motion store and its thread (which ends when the
    /// store is dropped).
    pub fn open() -> Arc<Store> {
        let db = Arc::new(Motion::memory().build().expect("an in-memory motion store"));
        let (tx, rx) = channel();
        let writer = db.clone();
        std::thread::Builder::new().name("motion".into()).spawn(move || run(&writer, &rx)).expect("the motion thread");
        Arc::new(Store { db, jobs: Mutex::new(tx) })
    }

    fn send(&self, job: Job) {
        let _ = self.jobs.lock().unwrap_or_else(|e| e.into_inner()).send(job);
    }

    /// Body `body`'s pose, as the match took it at server time `t` (ms).
    pub fn pose(&self, body: BodyId, t: u64, pose: &Pose) {
        self.send(Job::Pose(body, t, *pose));
    }

    /// Body `body`'s `stance` line, kept at server time `t` (ms).
    pub fn stance(&self, body: BodyId, t: u64, stance: &Stance) {
        self.send(Job::Stance(body, t, stance.clone()));
    }

    /// Body `body`'s `poise` line.
    pub fn poise(&self, body: BodyId, poise: crate::push::Poise) {
        self.send(Job::Poise(body, poise));
    }

    /// (Slice 2) Body `body`'s feet are in the air (`air`) or not, the
    /// highest they were since it left the ground `top_mm`: its next
    /// rows carry it (send it before the pose it was judged from).
    pub fn air(&self, body: BodyId, air: bool, top_mm: i32) {
        self.send(Job::Air(body, u8::from(air), top_mm));
    }

    /// (Slice 2) [`Store::air`] then [`Store::pose`], in one hand-over.
    pub fn seen(&self, body: BodyId, t: u64, pose: &Pose, air: bool, top_mm: i32) {
        self.send(Job::Seen(body, t, *pose, u8::from(air), top_mm));
    }

    /// (Slice 2) The server put body `body` at `pose` at server time `t`
    /// (ms): a spawn, a respawn, a pull back. Its velocity is 0.
    pub fn put(&self, body: BodyId, t: u64, pose: &Pose) {
        self.send(Job::Put(body, t, *pose));
    }

    /// (Slice 2) Body `body` was laid down or made anew: its rows go (the
    /// next is taken whole, its velocity 0).
    pub fn forget(&self, body: BodyId) {
        self.send(Job::Forget(body));
    }

    /// Wait until everything handed over before this call is committed.
    pub fn sync(&self) {
        let (tx, rx) = channel();
        self.send(Job::Sync(tx));
        let _ = rx.recv_timeout(Duration::from_secs(5));
    }

    /// Body `body`'s newest pose and its server time.
    pub fn latest(&self, body: BodyId) -> Option<(u64, Moved)> {
        self.db.read(|r| r.latest.get(&body).ok().flatten())
    }

    /// Every body's newest pose.
    pub fn everyone(&self) -> Vec<(BodyId, (u64, Moved))> {
        self.db.read(|r| r.latest.iter().filter_map(Result::ok).collect())
    }

    /// Body `body`'s poses in the window, oldest first.
    pub fn poses(&self, body: BodyId) -> Vec<(u64, Moved)> {
        self.window_at(body, u64::MAX).unwrap_or_default()
    }

    /// The window at receipt, with at most one later pose for
    /// [`crate::dm::passed_near`] to interpolate the final point. An unseen
    /// body keeps its empty path. If all poses postdate the line, return None:
    /// clamping to a future pose or allowing an unchecked hit is unsafe.
    pub(crate) fn window_at(&self, body: BodyId, arrived: u64) -> Option<Vec<(u64, Moved)>> {
        self.db.read(|r| {
            let Some((latest, _)) = r.latest.get(&body).ok()? else { return Some(Vec::new()) };
            let (end, through) = if latest <= arrived {
                (latest, latest)
            } else {
                let ((_, before), _) = r.poses.range_rev((body, 0)..=(body, arrived)).next()?.ok()?;
                // Hold the last known pose across an idle gap or server
                // correction. Neither is a stretch the fighter travelled.
                if before == arrived {
                    (before, before)
                } else {
                    let ((_, after), p) = r.poses.range((body, arrived)..=(body, latest)).next()?.ok()?;
                    // Anchor the window at the last pose that was available
                    // at receipt. A later sample must not shift its left edge
                    // and discard the bracket used to interpolate the start.
                    if after - before > WINDOW_MS || p.from == FROM_SERVER { (before, before) } else { (before, after) }
                }
            };
            let start = end.saturating_sub(WINDOW_MS);
            r.poses.range((body, start)..=(body, through)).map(|row| row.ok().map(|((_, t), p)| (t, p))).collect()
        })
    }

    /// Where body `body` was at server time `t` (ms): between its two
    /// poses either side of `t` ([`at_time`]), held at its oldest or newest
    /// outside them. `None` for a body never seen.
    pub fn at(&self, body: BodyId, t: u64) -> Option<Moved> {
        at_time(&self.poses(body), t)
    }

    /// (Slice 6) Every spawn point's heat, by its number.
    pub fn heat(&self) -> BTreeMap<u16, crate::heat::Heat> {
        self.db.read(|r| r.heat.iter().filter_map(Result::ok).collect())
    }

    /// (Slice 6) The spawn points' heat is now `rows` (each upserted; with
    /// `clear`, every other row removed first). Written here, on the
    /// caller's thread, in one transaction (a dozen rows, twice a second).
    pub fn set_heat(&self, rows: &BTreeMap<u16, crate::heat::Heat>, clear: bool) {
        let r = self.db.write(|tx| {
            if clear {
                let old: Vec<u16> = tx.read().heat.iter().filter_map(Result::ok).map(|(n, _)| n).filter(|n| !rows.contains_key(n)).collect();
                for n in old {
                    tx.heat.remove(&n)?;
                }
            }
            for (n, h) in rows {
                tx.heat.upsert(*n, *h)?;
            }
            Ok(())
        });
        if let Err(e) = r {
            eprintln!("motion store: the heat: {e}");
        }
    }

    /// The database, for tests and later slices' views.
    pub fn db(&self) -> &Db<Motion> {
        &self.db
    }
}

/// The pose at server time `t` from `poses` (oldest first): its place,
/// lift, pitch, roll and velocity in a straight line between the two
/// either side by time, its facing the short way round, its flags the
/// nearer one's; held at the first or last outside them.
pub fn at_time(poses: &[(u64, Moved)], t: u64) -> Option<Moved> {
    let i = poses.iter().position(|(pt, _)| *pt >= t);
    let (t0, a, t1, b) = match i {
        None => return poses.last().map(|(_, p)| *p),
        Some(0) => return Some(poses[0].1),
        Some(i) => (poses[i - 1].0, poses[i - 1].1, poses[i].0, poses[i].1),
    };
    let span = t1.saturating_sub(t0).max(1) as i64;
    let k = t.saturating_sub(t0) as i64;
    let mix = |x: i32, y: i32| i32::try_from(i64::from(x) + (i64::from(y) - i64::from(x)) * k / span).unwrap_or(x);
    let turn = |x: i32, y: i32| {
        let full = std::f64::consts::TAU * 1000.0;
        let d = f64::from(y - x);
        let d = d - full * (d / full).round();
        let v = f64::from(x) + d * k as f64 / span as f64;
        let v = v - full * (v / full).round();
        v.round() as i32
    };
    let near = if 2 * k <= span { a } else { b };
    Some(Moved {
        pos_mm: [0, 1, 2].map(|c| mix(a.pos_mm[c], b.pos_mm[c])),
        yaw_mrad: turn(a.yaw_mrad, b.yaw_mrad),
        pitch_mrad: mix(a.pitch_mrad, b.pitch_mrad),
        roll_mrad: mix(a.roll_mrad, b.roll_mrad),
        lift_mm: mix(a.lift_mm, b.lift_mm),
        vel_mm_s: [0, 1, 2].map(|c| mix(a.vel_mm_s[c], b.vel_mm_s[c])),
        ..near
    })
}

/// The flags a body's rows carry: its posture, poise flags and grip.
#[derive(Clone, Copy)]
struct Flags {
    posture: u8,
    poise: u8,
    grip_pm: i32,
    air: u8,
    top_mm: i32,
}

impl Default for Flags {
    fn default() -> Self {
        let p = crate::push::Poise::default();
        Flags { posture: 0, poise: p.flags, grip_pm: i32::try_from(p.grip_pm).unwrap_or(1000), air: 0, top_mm: 0 }
    }
}

/// The store's thread: every job waiting, one transaction.
fn run(db: &Db<Motion>, jobs: &Receiver<Job>) {
    // each body's newest row as committed, and its flags as last said
    let mut newest: HashMap<BodyId, (u64, Moved)> = HashMap::new();
    let mut flags: HashMap<BodyId, Flags> = HashMap::new();
    let mut tally = Tally::new();
    while let Ok(first) = jobs.recv() {
        let mut batch = vec![first];
        batch.extend(jobs.try_iter().take(BATCH));
        let mut rows: BTreeMap<(BodyId, u64), Moved> = BTreeMap::new();
        let mut reflagged: BTreeSet<BodyId> = BTreeSet::new();
        let mut syncs = Vec::new();
        // (slice 2) bodies forgotten in this batch: their stored rows go
        let mut forgot: BTreeSet<BodyId> = BTreeSet::new();
        for job in batch {
            let job = match job {
                Job::Seen(body, t, p, air, top) => {
                    let f = flags.entry(body).or_default();
                    (f.air, f.top_mm) = (air, top);
                    Job::Pose(body, t, p)
                }
                other => other,
            };
            let (body, t, mut m) = match job {
                Job::Pose(body, t, p) => {
                    let m = Moved { pos_mm: p.pos_mm, yaw_mrad: p.yaw_mrad, pitch_mrad: p.pitch_mrad, roll_mrad: p.roll_mrad, lift_mm: p.lift_mm, from: FROM_MOVE, ..Moved::default() };
                    (body, t, m)
                }
                Job::Stance(body, t, s) => {
                    let f = flags.entry(body).or_default();
                    if f.posture != s.posture {
                        f.posture = s.posture;
                        reflagged.insert(body);
                    }
                    let m = Moved { pos_mm: s.pos_mm, yaw_mrad: s.yaw_mrad, pitch_mrad: s.pitch_mrad, roll_mrad: s.roll_mrad, from: FROM_STANCE, ..Moved::default() };
                    (body, t, m)
                }
                Job::Poise(body, p) => {
                    let f = flags.entry(body).or_default();
                    let grip = i32::try_from(p.grip_pm).unwrap_or(i32::MAX);
                    if (f.poise, f.grip_pm) != (p.flags, grip) {
                        (f.poise, f.grip_pm) = (p.flags, grip);
                        reflagged.insert(body);
                    }
                    continue;
                }
                Job::Sync(tx) => {
                    syncs.push(tx);
                    continue;
                }
                Job::Air(body, air, top) => {
                    let f = flags.entry(body).or_default();
                    (f.air, f.top_mm) = (air, top);
                    continue;
                }
                // (made a pose above)
                Job::Seen(..) => continue,
                Job::Put(body, t, p) => {
                    let m = Moved { pos_mm: p.pos_mm, yaw_mrad: p.yaw_mrad, pitch_mrad: p.pitch_mrad, roll_mrad: p.roll_mrad, lift_mm: p.lift_mm, from: FROM_SERVER, ..Moved::default() };
                    // (a place put, not moved to: no velocity from the last)
                    newest.remove(&body);
                    (body, t, m)
                }
                Job::Forget(body) => {
                    rows.retain(|k, _| k.0 != body);
                    reflagged.remove(&body);
                    newest.remove(&body);
                    flags.remove(&body);
                    forgot.insert(body);
                    continue;
                }
            };
            // a pose older than the body's newest came late: history already
            let was = newest.get(&body).copied();
            if was.is_some_and(|(wt, _)| wt > t) {
                continue;
            }
            m.vel_mm_s = match was {
                Some((wt, w)) if t > wt && t - wt <= WINDOW_MS => {
                    let dt = i64::try_from(t - wt).unwrap_or(1);
                    [0, 1, 2].map(|c| i32::try_from((i64::from(m.pos_mm[c]) - i64::from(w.pos_mm[c])) * 1000 / dt).unwrap_or(0))
                }
                Some((wt, w)) if wt == t => w.vel_mm_s,
                _ => [0; 3],
            };
            let f = flags.get(&body).copied().unwrap_or_default();
            (m.posture, m.poise, m.grip_pm, m.air, m.top_mm) = (f.posture, f.poise, f.grip_pm, f.air, f.top_mm);
            rows.insert((body, t), m);
            newest.insert(body, (t, m));
        }
        // a body whose flags changed with no new pose here: its newest row
        // carries them
        for body in &reflagged {
            if rows.keys().any(|(b, _)| b == body) {
                continue;
            }
            if let Some((t, m)) = newest.get_mut(body) {
                let f = flags[body];
                (m.posture, m.poise, m.grip_pm, m.air, m.top_mm) = (f.posture, f.poise, f.grip_pm, f.air, f.top_mm);
                rows.insert((*body, *t), *m);
            }
        }
        if !rows.is_empty() || !forgot.is_empty() {
            let start = Instant::now();
            let moved: BTreeSet<BodyId> = rows.keys().map(|(b, _)| *b).collect();
            let r = db.write(|tx| {
                let r = tx.read();
                let mut stale: BTreeSet<(BodyId, u64)> = BTreeSet::new();
                // (slice 2) a forgotten body's rows before its new ones
                for body in &forgot {
                    let first = rows.range((*body, 0)..=(*body, u64::MAX)).next().map_or(u64::MAX, |(k, _)| k.1);
                    for row in r.poses.range((*body, 0)..(*body, first)) {
                        stale.insert(row?.0);
                    }
                }
                for body in &moved {
                    let Some((t, _)) = newest.get(body) else { continue };
                    let cut = t.saturating_sub(RETAIN_MS);
                    for row in r.poses.range((*body, 0)..(*body, cut)) {
                        stale.insert(row?.0);
                    }
                }
                drop(r);
                for k in &stale {
                    tx.poses.remove(k)?;
                }
                for (k, m) in &rows {
                    if k.1 >= newest.get(&k.0).map_or(0, |(t, _)| t.saturating_sub(RETAIN_MS)) {
                        tx.poses.upsert(*k, *m)?;
                    }
                }
                Ok(())
            });
            if let Err(e) = r {
                eprintln!("motion store: {e}");
            }
            tally.add(rows.len(), start.elapsed(), db);
        }
        for s in syncs {
            let _ = s.send(());
        }
    }
}

/// (`CLASH_STATS=1`) What the store's thread did, one line every ten
/// seconds: commits, poses, the writer's time, its rows and memory.
struct Tally {
    commits: u64,
    poses: u64,
    took: Duration,
    since: Instant,
}

impl Tally {
    fn new() -> Tally {
        Tally { commits: 0, poses: 0, took: Duration::ZERO, since: Instant::now() }
    }

    fn add(&mut self, poses: usize, took: Duration, db: &Db<Motion>) {
        if !crate::benchstat::on() {
            return;
        }
        self.commits += 1;
        self.poses += poses as u64;
        self.took += took;
        if self.since.elapsed() < Duration::from_secs(10) {
            return;
        }
        let rows = db.read(|r| r.poses.len().unwrap_or(0));
        let s = db.store().stats();
        println!(
            "stats: motion commits={} poses={} writer={}µs ({}µs a commit) rows={} memtable={}B layers={} tables={}",
            self.commits,
            self.poses,
            self.took.as_micros(),
            self.took.as_micros() / u128::from(self.commits.max(1)),
            rows,
            s.memtable_bytes,
            s.layers,
            s.tables
        );
        *self = Tally::new();
    }
}

struct Entry {
    db: Weak<Db<Arena>>,
    store: Arc<OnceLock<Arc<Store>>>,
}

/// The motion store of durable store `db`: made with it the first time it
/// is asked for, kept while `db` is open.
pub fn of(db: &Arc<Db<Arena>>) -> Arc<Store> {
    store_for(db, Store::open)
}

fn store_for(db: &Arc<Db<Arena>>, open: impl FnOnce() -> Arc<Store>) -> Arc<Store> {
    static STORES: OnceLock<Mutex<Vec<Entry>>> = OnceLock::new();
    let mut stores = STORES.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    stores.retain(|e| e.db.strong_count() > 0);
    let slot = if let Some(e) = stores.iter().find(|e| std::ptr::eq(e.db.as_ptr(), Arc::as_ptr(db))) {
        if let Some(store) = e.store.get() {
            return store.clone();
        }
        e.store.clone()
    } else {
        let slot = Arc::new(OnceLock::new());
        stores.push(Entry { db: Arc::downgrade(db), store: slot.clone() });
        slot
    };
    // Building Fold3 and spawning the writer may take time. Other matches
    // can validate hits while callers for this arena share one initializer.
    drop(stores);
    slot.get_or_init(open).clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pose_at(x: i32, z: i32, yaw: i32) -> Pose {
        Pose::rest([x, 0, z], yaw)
    }

    #[test]
    fn the_window_slides_and_latest_follows() {
        let s = Store::open();
        for i in 0..40u64 {
            s.pose(3, 1_000 + 33 * i, &pose_at(i32::try_from(i).unwrap() * 100, 0, 0));
            s.pose(4, 1_000 + 33 * i, &pose_at(0, 5_000, 0));
        }
        s.sync();
        let mine = s.poses(3);
        let newest = 1_000 + 33 * 39;
        assert_eq!(mine.last().map(|(t, _)| *t), Some(newest));
        assert!(mine.iter().all(|(t, _)| t + WINDOW_MS >= newest), "nothing older than the window: {:?}", mine.iter().map(|(t, _)| t).collect::<Vec<_>>());
        assert_eq!(mine.len(), 16, "half a second at 33 ms");
        let (t, m) = s.latest(3).unwrap();
        assert_eq!((t, m.pos_mm), (newest, [3_900, 0, 0]));
        // 100 mm in 33 ms
        assert_eq!(m.vel_mm_s, [3_030, 0, 0]);
        assert_eq!(s.latest(4).unwrap().1.vel_mm_s, [0, 0, 0]);
        assert_eq!(s.everyone().len(), 2);
        assert_eq!(s.latest(5), None);
    }

    #[test]
    fn queued_window_interpolates_only_up_to_receipt() {
        let s = Store::open();
        for i in 0..=20 {
            s.pose(1, 1_000 + i * 100, &pose_at(i as i32 * 1_400, 0, 0));
        }
        s.sync();
        // At exactly one second of delay the entire 500 ms window
        // survives. Even a longer configured rewind gets no older poses.
        let exact = s.window_at(1, 2_000).unwrap();
        assert_eq!((exact[0].0, exact.last().unwrap().0), (1_500, 2_000));
        assert!(!crate::dm::passed_near(&exact, [5_600, 0, 0], 1_000, 2_000, 500));
        // Halfway to the next report, x=14.7 m has been reached, x=15.4 m
        // has not. The report after that cannot affect either decision.
        let path = s.window_at(1, 2_050).unwrap();
        assert_eq!(path.last().unwrap().0, 2_100);
        assert!(crate::dm::passed_near(&path, [14_700, 0, 0], 1_600, 2_050, 500));
        assert!(!crate::dm::passed_near(&path, [15_400, 0, 0], 1_600, 2_050, 500));
        assert!(s.window_at(1, 1_499).is_none(), "all retained poses are newer");
        assert_eq!(s.window_at(2, 2_000), Some(Vec::new()), "never seen");
    }

    #[test]
    fn a_new_sample_preserves_the_start_of_an_uneven_rewind() {
        let s = Store::open();
        let report = |t: u64| s.pose(1, t, &pose_at((t - 1_490) as i32 * 10, 0, 0));
        for t in [1_490, 1_590, 1_960] {
            report(t);
        }
        let check = || {
            s.sync();
            let path = s.window_at(1, 2_000).unwrap();
            // At 1,550 ms the target has reached 600 mm. At 500 mm
            // slack, 100 mm is just in reach and 99 mm is not.
            assert!(crate::dm::passed_near(&path, [100, 0, 0], 1_550, 2_000, 500));
            assert!(!crate::dm::passed_near(&path, [99, 0, 0], 1_550, 2_000, 500));
        };
        check();
        report(2_060);
        check();
    }

    #[test]
    fn queued_window_holds_idle_poses_and_respects_respawn() {
        let s = Store::open();
        s.pose(1, 1_000, &pose_at(0, 0, 0));
        s.pose(1, 1_800, &pose_at(8_000, 0, 0));
        s.sync();
        assert_eq!(s.latest(1).unwrap().1.vel_mm_s, [0; 3], "800 ms is too old for velocity");
        assert_eq!(s.poses(1).len(), 1);
        assert_eq!(s.window_at(1, 1_700).unwrap().last().unwrap().0, 1_000);
        assert_eq!(s.window_at(1, 20_000), Some(s.poses(1)), "stationary");
        s.put(1, 1_900, &pose_at(9_000, 0, 0));
        s.sync();
        assert_eq!(s.window_at(1, 1_850).unwrap().last().unwrap().0, 1_800, "no path to a pullback");
        s.forget(1);
        s.put(1, 2_000, &pose_at(-7_000, 0, 0));
        s.sync();
        assert!(s.window_at(1, 1_900).is_none(), "the previous life is gone");
        let fresh = s.window_at(1, 2_000).unwrap();
        assert_eq!(fresh.len(), 1);
        assert_eq!(fresh[0].1.pos_mm, [-7_000, 0, 0]);
    }

    #[test]
    fn a_still_body_keeps_its_last_pose_and_a_late_one_is_left_out() {
        let s = Store::open();
        s.pose(1, 10_000, &pose_at(1, 2, 3));
        s.pose(1, 9_000, &pose_at(9, 9, 9));
        s.sync();
        assert_eq!(s.poses(1).len(), 1);
        assert_eq!(s.latest(1).unwrap(), (10_000, Moved { pos_mm: [1, 0, 2], yaw_mrad: 3, ..Moved::default().with_default_flags() }));
        // seconds later it is still there
        assert_eq!(s.at(1, 60_000).unwrap().pos_mm, [1, 0, 2]);
    }

    #[test]
    fn a_past_pose_is_found_between_two() {
        let s = Store::open();
        s.pose(2, 1_000, &pose_at(0, 0, 3_000));
        s.pose(2, 1_100, &pose_at(1_000, -500, -3_000));
        s.sync();
        let m = s.at(2, 1_025).unwrap();
        assert_eq!(m.pos_mm, [250, 0, -125]);
        // the short way round through pi: 3000 to -3000 mrad is 283 mrad
        assert!((m.yaw_mrad.abs() - 3_071).abs() <= 1, "{}", m.yaw_mrad);
        assert_eq!(s.at(2, 500).unwrap().pos_mm, [0, 0, 0], "held at the oldest");
        assert_eq!(s.at(2, 2_000).unwrap().pos_mm, [1_000, 0, -500], "held at the newest");
    }

    #[test]
    fn stance_and_poise_flags_ride_on_the_rows() {
        let s = Store::open();
        let st = Stance { pos_mm: [10, 20, 30], yaw_mrad: 5, pitch_mrad: 6, roll_mrad: 7, posture: 5 };
        s.stance(2, 1_000, &st);
        s.sync();
        let (_, m) = s.latest(2).unwrap();
        assert_eq!((m.pos_mm, m.posture, m.from), ([10, 20, 30], 5, FROM_STANCE));
        s.poise(2, crate::push::Poise { grip_pm: 150, flags: crate::push::LOW });
        s.sync();
        let (t, m) = s.latest(2).unwrap();
        assert_eq!((t, m.poise, m.grip_pm, m.posture), (1_000, crate::push::LOW, 150, 5), "the newest row rewritten");
        s.pose(2, 1_033, &pose_at(10, 30, 5));
        s.sync();
        let (_, m) = s.latest(2).unwrap();
        assert_eq!((m.poise, m.posture, m.from), (crate::push::LOW, 5, FROM_MOVE));
    }

    #[test]
    fn opening_motion_only_blocks_the_same_arena() {
        let a = Arc::new(crate::schema::memory());
        let b = Arc::new(crate::schema::memory());
        let active = of(&b);
        let (began, opening) = channel();
        let (release, wait) = channel();
        let timeout = std::time::Duration::from_secs(5);
        std::thread::scope(|scope| {
            let first = scope.spawn(|| store_for(&a, move || {
                began.send(()).unwrap();
                wait.recv_timeout(timeout).expect("another arena waited on this initializer");
                Store::open()
            }));
            opening.recv_timeout(timeout).unwrap();
            let other = scope.spawn(|| store_for(&a, || panic!("second writer for the same arena")));
            assert!(Arc::ptr_eq(&active, &of(&b)));
            release.send(()).unwrap();
            assert!(Arc::ptr_eq(&first.join().unwrap(), &other.join().unwrap()));
        });
    }

    #[test]
    fn one_store_per_durable_store() {
        let a = Arc::new(crate::schema::memory());
        let b = Arc::new(crate::schema::memory());
        assert!(Arc::ptr_eq(&of(&a), &of(&a)));
        assert!(!Arc::ptr_eq(&of(&a), &of(&b)));
        let ma = of(&a);
        ma.pose(1, 5, &pose_at(1, 1, 1));
        ma.sync();
        assert_eq!(of(&b).latest(1), None);
        assert!(of(&a).latest(1).is_some());
    }

    /// A match's minute at six bodies, 30 poses a second each, committed
    /// a few at a time as the thread would: the window stays half a
    /// second, the extra history and the store's memory stay bounded.
    #[test]
    fn a_minute_of_six_bodies_stays_small() {
        let s = Store::open();
        let mut mem = Vec::new();
        for i in 0..1_800u64 {
            for b in 1..=6 {
                s.pose(b, 33 * i, &pose_at(i32::try_from(i % 300).unwrap() * 10, i32::try_from(b).unwrap() * 1_000, 0));
            }
            if i % 3 == 0 {
                s.sync();
            }
            if i % 300 == 299 {
                mem.push(s.db().store().stats().memtable_bytes);
            }
        }
        s.sync();
        assert_eq!(s.poses(1).len(), 16);
        assert_eq!(s.db().read(|r| r.poses.len().unwrap()), 6 * (1 + RETAIN_MS as usize / 33));
        let (first, last) = (mem[0], *mem.last().unwrap());
        eprintln!("motion memtable bytes every 10 s: {mem:?}");
        assert!(last <= first.max(1) * 3 && last < 4 << 20, "memory grows with time: {mem:?}");
    }

    /// (Slice 2) The air flag rides on the rows; a body forgotten loses
    /// its rows and its velocity; a place the server put has none.
    #[test]
    fn air_forget_and_put() {
        let s = Store::open();
        s.pose(1, 1_000, &pose_at(0, 0, 0));
        s.air(1, true, 3_000);
        s.pose(1, 1_033, &pose_at(100, 0, 0));
        s.sync();
        let (_, m) = s.latest(1).unwrap();
        assert_eq!((m.air, m.top_mm, m.vel_mm_s[0]), (1, 3_000, 3_030));
        assert_eq!(s.poses(1)[0].1.air, 0, "the pose before was on the ground");
        s.forget(1);
        s.pose(1, 1_066, &pose_at(5_000, 0, 0));
        s.sync();
        let rows = s.poses(1);
        assert_eq!(rows.len(), 1, "only the new: {rows:?}");
        assert_eq!((rows[0].1.vel_mm_s, rows[0].1.air), ([0; 3], 0), "no jump from the old place; its flags afresh");
        s.forget(1);
        s.put(1, 2_000, &pose_at(-7_000, 0, 0));
        s.pose(1, 2_033, &pose_at(-7_000, 33, 0));
        s.sync();
        let rows = s.poses(1);
        assert_eq!(rows.iter().map(|(_, m)| m.from).collect::<Vec<_>>(), vec![FROM_SERVER, FROM_MOVE]);
        assert_eq!((rows[0].1.vel_mm_s, rows[1].1.vel_mm_s), ([0; 3], [0, 0, 1_000]));
        // a forget with nothing after it: none left
        s.forget(1);
        s.sync();
        assert!(s.poses(1).is_empty() && s.latest(1).is_none());
    }

    impl Moved {
        fn with_default_flags(self) -> Moved {
            let f = Flags::default();
            Moved { posture: f.posture, poise: f.poise, grip_pm: f.grip_pm, ..self }
        }
    }
}
