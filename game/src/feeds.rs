//! (Performance pass, slice 3) Each update built once: one broadcaster per
//! store. Every page on a store used to run its own forwarding threads, each
//! re-reading and re-formatting the same frame on every commit; now one
//! worker per source or related group of sources hands the same bytes
//! to every page that needs them.
//!
//! Each negotiated format is encoded once per shared baseline. Nothing
//! depends on which body a page plays. Remember what it was last sent (its
//! connect snapshot, then each frame), so each listener keeps its own `last`
//! and a frame goes to a page only when it differs from that page's last,
//! as before. A page is joined to every feed before its connect snapshot is
//! read ([`join`]) and started from that snapshot's epoch once its first
//! frames are out ([`Conn`]'s `start_*`): a commit is forwarded to it only
//! if it is newer than the snapshot, as its own subscription did.
//!
//! The fire's and the grid's steps (and the armour stands' refill) are run
//! once per store, not once per page, while any page is on it.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};
use std::time::{Duration, Instant};

use fold3::schema::{Change, Db, Subscription};
use kit::ws::{Outbox, Prepared, PreparedBatch};

use crate::schema::{Arena, ArenaRead, BodyId, ItemId, ItemVoxel, VoxelKey, VoxelRow};
use crate::session::{self as s, FreshSent};
use crate::wire;

// Multi-source feeds block on only one subscription. Bound the time
// a change on a secondary source can sit unseen (e.g. wounds → organs).
const FRAME: Duration = Duration::from_millis(16);
/// How often a single-source feed checks for shutdown.
const POLL: Duration = Duration::from_millis(200);

// Only for replaceable snapshots and the inventory drain. Under a burst
// the reader can otherwise preempt the writer once per fragment and build
// many full snapshots in one display frame. Never wait for the first
// update, never hold a database snapshot or listener lock while waiting,
// and never move the deadline forward when more commits arrive.
#[derive(Default)]
struct SnapshotPacer(Option<Instant>);

impl SnapshotPacer {
    fn remaining(&self, now: Instant) -> Duration {
        self.0.map_or(Duration::ZERO, |last| {
            (FRAME / 2).saturating_sub(now.saturating_duration_since(last))
        })
    }

    fn ready(&mut self) {
        let remaining = self.remaining(Instant::now());
        if !remaining.is_zero() {
            std::thread::sleep(remaining);
        }
        self.0 = Some(Instant::now());
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn error(out: &Outbox, message: &str) {
    out.text(&format!("error\n{message}"));
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// What a feed's thread waits on: one subscription, or two, or three.
pub(crate) trait Wake: Send + 'static {
    /// Wait up to `POLL` for a commit; `Ok(Some(epoch))` if any came (and
    /// take every one queued behind it; the newest epoch taken), `Err`
    /// once the database is gone.
    fn wait(&self) -> Result<Option<u64>, ()>;
}

impl<T: Send + 'static> Wake for Subscription<T> {
    fn wait(&self) -> Result<Option<u64>, ()> {
        collect(self, POLL, |_| true)
    }
}

fn collect<T: 'static>(sub: &Subscription<T>, timeout: Duration, relevant: impl Fn(&T) -> bool) -> Result<Option<u64>, ()> {
    let mut latest = None;
    let mut next = sub.recv_timeout(timeout).map_err(|_| ())?;
    while let Some(c) = next {
        if c.changes.iter().any(&relevant) {
            latest = Some(c.epoch);
        }
        next = sub.try_recv().map_err(|_| ())?;
    }
    Ok(latest)
}

impl<A: Send + 'static, B: Send + 'static> Wake for (Subscription<A>, Subscription<B>) {
    fn wait(&self) -> Result<Option<u64>, ()> {
        let a = collect(&self.0, FRAME, |_| true)?;
        Ok(a.max(collect(&self.1, Duration::ZERO, |_| true)?))
    }
}

impl<A: Send + 'static, B: Send + 'static, C: Send + 'static> Wake for (Subscription<A>, Subscription<B>, Subscription<C>) {
    fn wait(&self) -> Result<Option<u64>, ()> {
        let a = collect(&self.0, FRAME, |_| true)?;
        let b = collect(&self.1, Duration::ZERO, |_| true)?;
        Ok(a.max(b).max(collect(&self.2, Duration::ZERO, |_| true)?))
    }
}

type ItemChange = (ItemId, Change<crate::schema::ItemRow>);

// Check both sides of a move. Taking the last weapon off the rack is
// just as visible as putting one on it.
fn touches_rack(change: &Change<crate::schema::ItemRow>) -> bool {
    change.before().into_iter().chain(change.after()).any(|r| matches!(r.at, crate::schema::Place::Rack(_)))
}

// The wound frame only consults items to find a plugged wound. Keep
// both ends of a move: pulling an arrow changes the old body's drain.
struct WoundsWake<T>(Subscription<T>, Subscription<ItemChange>);
impl<T: Send + 'static> Wake for WoundsWake<T> {
    fn wait(&self) -> Result<Option<u64>, ()> {
        let wounds = collect(&self.0, FRAME, |_| true)?;
        Ok(wounds.max(collect(&self.1, Duration::ZERO, |(_, change)| {
            change.before().into_iter().chain(change.after()).any(|row| matches!(row.at, crate::schema::Place::Lodged { .. }))
        })?))
    }
}

struct EquipmentWake<T>(Subscription<T>, Subscription<ItemChange>);
impl<T: Send + 'static> Wake for EquipmentWake<T> {
    fn wait(&self) -> Result<Option<u64>, ()> {
        let first = collect(&self.0, FRAME, |_| true)?;
        Ok(first.max(collect(&self.1, Duration::ZERO, |(_, c)| !ammo_only(c))?))
    }
}

static IDS: AtomicU64 = AtomicU64::new(1);

// ---------------------------------------------------------------------------
// A whole frame read again on each commit, sent where it differs.

/// Where a listener is: joined but not started (the newest build seen
/// while it waited, with the newest commit's epoch it covered), or started
/// from its snapshot's epoch with what it was last sent.
enum Phase<S> {
    Pending(Option<(u64, Arc<S>)>),
    Live { since: u64, last: Arc<S> },
}

struct Listener<S> {
    id: u64,
    out: Outbox,
    phase: Phase<S>,
}

/// One kind of frame on one store: read once per commit (`read`), and
/// sent to each listener as `diff` from what it was last sent.
pub(crate) struct Feed<S> {
    what: &'static str,
    read: fn(&ArenaRead<'_>) -> fold3::Result<S>,
    diff: fn(&S, &S) -> Option<String>,
    listeners: Mutex<Vec<Listener<S>>>,
}

/// A whole text frame: sent whole when it differs.
#[allow(clippy::ptr_arg)]
fn whole(last: &String, now: &String) -> Option<String> {
    (last != now).then(|| now.clone())
}

/// The `blocks` frame as `blocks~`: only the blocks whose line is new or
/// changed since `last`, and `<block> 0 0` for each block that is whole
/// again (an R or an arena reset). It used to go whole at every commit:
/// every block a match had broken, again, each time one more broke, so it
/// grew with the destruction (a page applies the lines it is sent over
/// what it holds). Whole (`blocks`) when that is shorter, as after a reset.
#[allow(clippy::ptr_arg)]
fn changed_blocks(last: &String, now: &String) -> Option<String> {
    if last == now {
        return None;
    }
    let id = |l: &str| l.split(' ').next().unwrap_or("").to_string();
    let was: std::collections::HashMap<String, &str> = last.lines().skip(1).map(|l| (id(l), l)).collect();
    let mut out = String::from("blocks~\n");
    let mut seen = std::collections::HashSet::new();
    for l in now.lines().skip(1).filter(|l| !l.is_empty()) {
        let k = id(l);
        if was.get(&k) != Some(&l) {
            out.push_str(l);
            out.push('\n');
        }
        seen.insert(k);
    }
    for (k, l) in &was {
        if !l.is_empty() && !seen.contains(k) {
            out.push_str(k);
            out.push_str(" 0 0\n");
        }
    }
    if out.len() == "blocks~\n".len() {
        return None;
    }
    Some(if out.len() < now.len() { out } else { now.clone() })
}

/// The `wounds` frame as `wounds~`: only the wounds whose line is new or
/// changed since `last`, and a bare `<body> <seq>` line for each wound
/// gone (a respawn, R, a reset). Whole it went again at every new wound,
/// every wound of every body each time: with 16 fighters about half of
/// what a page was sent (a page keeps the last whole set and applies
/// these over it). Whole (`wounds`) when that is shorter, as after a reset.
#[allow(clippy::ptr_arg)]
fn changed_wounds(last: &String, now: &String) -> Option<String> {
    if last == now {
        return None;
    }
    // a wound's key: its first two words, body and sequence
    fn key(l: &str) -> &str {
        let mut w = l.splitn(3, ' ');
        let (a, b) = (w.next().unwrap_or(""), w.next().unwrap_or(""));
        &l[..(a.len() + 1 + b.len()).min(l.len())]
    }
    let was: std::collections::HashMap<&str, &str> = last.lines().skip(1).filter(|l| !l.is_empty()).map(|l| (key(l), l)).collect();
    let mut out = String::from("wounds~\n");
    let mut seen = std::collections::HashSet::new();
    for l in now.lines().skip(1).filter(|l| !l.is_empty()) {
        let k = key(l);
        if was.get(k) != Some(&l) {
            out.push_str(l);
            out.push('\n');
        }
        seen.insert(k);
    }
    for k in was.keys() {
        if !seen.contains(k) {
            out.push_str(k);
            out.push('\n');
        }
    }
    if out.len() == "wounds~\n".len() {
        return None;
    }
    Some(if out.len() < now.len() { out } else { now.clone() })
}

/// The tuning frame: only the knobs that changed (a page sets each knob a
/// frame names and leaves the rest). It used to go whole at every commit to
/// `tuning`, where each body's figures are kept too: in a busy deathmatch
/// about 14 KB (4.5 KB compressed) more than once a second, a third of
/// what a page was sent, for nothing.
#[allow(clippy::ptr_arg)]
fn changed_knobs(last: &String, now: &String) -> Option<String> {
    if last == now {
        return None;
    }
    let was: std::collections::HashSet<&str> = last.lines().collect();
    let changed: Vec<&str> = now.lines().skip(1).filter(|l| !was.contains(l)).collect();
    (!changed.is_empty()).then(|| format!("tuning\n{}\n", changed.join("\n")))
}

impl<S: Send + Sync + 'static> Feed<S> {
    fn new(what: &'static str, read: fn(&ArenaRead<'_>) -> fold3::Result<S>, diff: fn(&S, &S) -> Option<String>) -> Arc<Self> {
        Arc::new(Feed { what, read, diff, listeners: Mutex::new(Vec::new()) })
    }

    fn pend(&self, id: u64, out: &Outbox) {
        lock(&self.listeners).push(Listener { id, out: out.clone(), phase: Phase::Pending(None) });
    }

    /// Start listener `id`, whose page was sent `first` as of epoch
    /// `since`: anything built since from a newer commit goes now.
    fn start(&self, id: u64, since: u64, first: S) {
        let mut g = lock(&self.listeners);
        let Some(at) = g.iter().position(|l| l.id == id) else { return };
        let l = &mut g[at];
        let mut last = Arc::new(first);
        if let Phase::Pending(Some((e, now))) = &l.phase
            && *e > since
        {
            if let Some(t) = (self.diff)(&last, now)
                && !l.out.text(&t)
            {
                g.remove(at);
                return;
            }
            last = now.clone();
        }
        l.phase = Phase::Live { since, last };
    }

    fn leave(&self, id: u64) {
        lock(&self.listeners).retain(|l| l.id != id);
    }

    /// The thread that reads this feed's frame once per wake-up of `sub`.
    fn run(self: Arc<Self>, sub: impl Wake, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        self.forward(sub, db, stop, None);
    }

    fn snapshots(self: Arc<Self>, sub: impl Wake, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        self.forward(sub, db, stop, Some(SnapshotPacer::default()));
    }

    fn forward(self: Arc<Self>, sub: impl Wake, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>, mut pace: Option<SnapshotPacer>) {
        crate::place::spawn_named(self.what, move || {
            let mut covered = None;
            while !stop.load(Ordering::Relaxed) {
                let epoch = match sub.wait() {
                    Ok(Some(e)) => e,
                    Ok(None) => continue,
                    Err(()) => break,
                };
                if let Some(pace) = &mut pace {
                    // The last read may have covered another commit that
                    // arrived during its wait, even on a secondary source.
                    if covered.is_some_and(|last| epoch <= last) {
                        continue;
                    }
                    pace.ready();
                }
                let Some(db) = db.upgrade() else { break };
                let (as_of, built) = {
                    let snap = db.snapshot();
                    (snap.epoch(), (self.read)(&db.at(&snap)))
                };
                drop(db);
                // Publish the epoch actually read so a listener joining
                // between a wake-up and the read gets the newer state.
                // Failed reads cover nothing and must not suppress retries.
                if pace.is_some() && built.is_ok() {
                    covered = Some(as_of);
                    self.publish(as_of, built);
                } else {
                    self.publish(epoch, built);
                }
            }
        });
    }

    /// Hand a frame built after commits up to `epoch` to every listener
    /// whose snapshot is older, each as it differs from its last; each
    /// difference made once for listeners that were sent the same last.
    fn publish(&self, epoch: u64, built: fold3::Result<S>) {
        let mut g = lock(&self.listeners);
        let now = match built {
            Ok(now) => Arc::new(now),
            Err(e) => {
                let what = self.what;
                g.retain(|l| match l.phase {
                    Phase::Live { since, .. } if since < epoch => {
                        error(&l.out, &format!("could not read {what}: {e}"));
                        false
                    }
                    _ => true,
                });
                return;
            }
        };
        let mut made: Vec<(Arc<S>, Option<Arc<Prepared>>)> = Vec::new();
        g.retain_mut(|l| match &mut l.phase {
            Phase::Pending(p) => {
                *p = Some((epoch, now.clone()));
                true
            }
            Phase::Live { since, last } => {
                if *since >= epoch {
                    return true;
                }
                let msg = match made.iter().find(|(k, _)| Arc::ptr_eq(k, last)) {
                    Some((_, m)) => m.clone(),
                    None => {
                        let m = (self.diff)(last, &now).map(|t| Arc::new(Prepared::text(&t)));
                        made.push((last.clone(), m.clone()));
                        m
                    }
                };
                *last = now.clone();
                msg.is_none_or(|p| l.out.prepared(&p))
            }
        });
    }
}

// ---------------------------------------------------------------------------
// The voxels: each commit's changes, by body, as they come.

// Keep the original records while a listener is still joining. Encode
// at most once per negotiated format, including mixed-version matches.
struct BodyFrame {
    epoch: u64,
    bytes: Vec<u8>,
    original: OnceLock<Prepared>,
    packed: OnceLock<Prepared>,
}

impl BodyFrame {
    fn get(&self, packed: bool) -> &Prepared {
        if packed && self.bytes.len() >= kit::ws::SQUEEZE {
            self.packed.get_or_init(|| Prepared::binary(&wire::columnar(self.bytes.clone())))
        } else {
            self.original.get_or_init(|| Prepared::binary(&self.bytes))
        }
    }
}

enum CPhase {
    Pending(Vec<Arc<Vec<BodyFrame>>>),
    Live(u64),
}

struct CListener {
    id: u64,
    out: Outbox,
    phase: CPhase,
    packed: bool,
}

pub(crate) struct Commits {
    listeners: Mutex<Vec<CListener>>,
}

impl Commits {
    fn pend(&self, id: u64, out: &Outbox) {
        lock(&self.listeners).push(CListener { id, packed: false, out: out.clone(), phase: CPhase::Pending(Vec::new()) });
    }

    fn start(&self, id: u64, since: u64) {
        let mut g = lock(&self.listeners);
        let Some(at) = g.iter().position(|l| l.id == id) else { return };
        let l = &mut g[at];
        if let CPhase::Pending(waiting) = std::mem::replace(&mut l.phase, CPhase::Live(since)) {
            for frames in waiting {
                if !Self::send_since(l, &frames, since) {
                    g.remove(at);
                    return;
                }
            }
        }
    }

    fn leave(&self, id: u64) {
        lock(&self.listeners).retain(|l| l.id != id);
    }

    fn run(self: Arc<Self>, sub: Subscription<(VoxelKey, Change<VoxelRow>)>, stop: Arc<AtomicBool>) {
        crate::place::spawn(move || {
            // A burst used to wake every socket writer on every individual
            // hit. Send the first change immediately, then drain queued hits
            // every quarter frame. Unlike a snapshot feed, every epoch and
            // every per-body frame must be delivered in the original order.
            let mut previous: Option<Instant> = None;
            while !stop.load(Ordering::Relaxed) {
                let mut commit = match sub.recv_timeout(POLL) {
                    Ok(Some(c)) => c,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                let wait = previous.map_or(Duration::ZERO, |last| (FRAME / 4).saturating_sub(last.elapsed()));
                let mut first_after_idle = wait.is_zero();
                if !wait.is_zero() {
                    std::thread::sleep(wait);
                }
                previous = Some(Instant::now());
                // Only group frames already available. Bound the work before
                // a handoff even if the subscription never runs dry. One
                // oversized body update still travels on its own.
                let mut frames = Vec::new();
                let mut bytes = 0;
                loop {
                    // Fold3 commits arrive in key order, with body first.
                    for rows in commit.changes.chunk_by(|(a, _), (b, _)| a.body == b.body) {
                        // 9 bytes of Clash header, at most 10 of WebSocket.
                        let size = 19 + rows.len() * wire::VOXEL_RECORD;
                        if !frames.is_empty() && (frames.len() == 16 || bytes + size > 32 * 1024) {
                            self.forward(std::mem::take(&mut frames));
                            bytes = 0;
                        }
                        frames.push(BodyFrame {
                            epoch: commit.epoch,
                            bytes: wire::change_records(rows[0].0.body, rows.iter().map(|(k, c)| (k, c.after()))),
                            original: OnceLock::new(),
                            packed: OnceLock::new(),
                        });
                        bytes += size;
                    }
                    if first_after_idle && !frames.is_empty() {
                        self.forward(std::mem::take(&mut frames));
                        bytes = 0;
                        first_after_idle = false;
                    }
                    if stop.load(Ordering::Relaxed) {
                        return;
                    }
                    match sub.try_recv() {
                        Ok(Some(next)) => commit = next,
                        Ok(None) | Err(_) => break,
                    }
                }
                if !frames.is_empty() {
                    self.forward(frames);
                }
            }
        });
    }

    // A snapshot can land in the middle of a drain. Include only newer
    // epochs both during catch-up and if the page has just gone live.
    fn send_since(l: &CListener, frames: &[BodyFrame], since: u64) -> bool {
        frames.iter().filter(|f| f.epoch > since).all(|f| l.out.prepared(f.get(l.packed)))
    }

    fn forward(&self, frames: Vec<BodyFrame>) {
        let frames = Arc::new(frames);
        // Prepare the negotiated layouts outside the listener lock.
        // Deflate is lazy in Outbox::prepared and shared across listeners.
        // A new listener can still request another layout.
        let (legacy, packed) = {
            let g = lock(&self.listeners);
            (g.iter().any(|l| !l.packed), g.iter().any(|l| l.packed))
        };
        for f in frames.iter() {
            if legacy { f.get(false); }
            if packed { f.get(true); }
        }
        // Each layout shares a list of prepared frame references. The
        // transport picks the negotiated compression for each socket.
        let mut batches = [None, None];
        let mut g = lock(&self.listeners);
        g.retain_mut(|l| match &mut l.phase {
            CPhase::Pending(w) => {
                w.push(frames.clone());
                true
            }
            CPhase::Live(since) if *since >= frames[0].epoch || frames.len() == 1 => {
                let since = *since;
                Self::send_since(l, &frames, since)
            }
            CPhase::Live(_) => {
                let packed = l.packed;
                let batch = batches[usize::from(packed)].get_or_insert_with(|| {
                    PreparedBatch::new(frames.iter().map(|f| f.get(packed)).collect())
                });
                l.out.prepared_batch(batch)
            }
        });
    }
}

// ---------------------------------------------------------------------------
// The items: each changed item's voxels, the floor, what is worn, for the
// pages that asked (`items`).

enum IPhase {
    Pending(Vec<(u64, Vec<ItemId>, bool)>),
    Live { since: u64, touched: BTreeSet<ItemId>, moved: bool, last_floor: Option<Arc<String>>, fresh_sent: Arc<FreshSent> },
}

struct IListener {
    id: u64,
    out: Outbox,
    want: Arc<AtomicBool>,
    all: Arc<AtomicBool>,
    phase: IPhase,
    deltas: bool,
    quivers: bool,
    floor_epoch: u64,
    packed: bool,
    // Last keyed snapshot or patch per armour piece, and surviving cells.
    baselines: HashMap<ItemId, (u64, usize)>,
}

pub(crate) struct Items {
    listeners: Mutex<Vec<IListener>>,
}

/// What one round of the items reads once for every page: each kept by
/// what it is, so a page sent the same is sent the same bytes.
#[derive(Default)]
pub(crate) struct ItemsMemo {
    all: Option<Vec<(ItemId, Arc<Vec<ItemVoxel>>)>>,
    stored: HashMap<ItemId, Arc<Vec<ItemVoxel>>>,
    stands: Option<Arc<FreshSent>>,
    fresh: HashMap<ItemId, Arc<Vec<ItemVoxel>>>,
    builds: HashMap<BodyId, crate::build::Build>,
    floor_rows: Option<s::FloorRows>,
    floor: [Option<Arc<String>>; 2],
    floor_frame: [Option<Arc<Prepared>>; 2],
    worn: HashMap<ItemId, Option<Arc<Prepared>>>,
    keys: HashMap<ItemId, Vec<u16>>,
    armour: BTreeSet<ItemId>,
    edits: HashMap<ItemId, ArmourEdits>,
    encoded: HashMap<(ItemId, usize, bool), (Arc<Vec<ItemVoxel>>, Arc<Prepared>)>,
}

impl ItemsMemo {
    fn stored(&mut self, r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Arc<Vec<ItemVoxel>>> {
        if let Some(v) = self.stored.get(&item) {
            return Ok(v.clone());
        }
        let mut keys = Vec::new();
        let mut cells = Vec::new();
        for row in r.item_voxels.range((item, 0)..=(item, u16::MAX)) {
            let ((_, key), v) = row?;
            keys.push(key);
            cells.push(v);
        }
        self.keys.insert(item, keys);
        let v = Arc::new(cells);
        self.stored.insert(item, v.clone());
        Ok(v)
    }

    fn all(&mut self, r: &ArenaRead<'_>) -> fold3::Result<Vec<(ItemId, Arc<Vec<ItemVoxel>>)>> {
        if self.all.is_none() {
            let mut all = Vec::new();
            let mut current = None;
            let mut cells = Vec::new();
            let mut keys = Vec::new();
            for row in r.item_voxels.iter() {
                let ((item, key), v) = row?;
                if current != Some(item) {
                    if let Some(id) = current {
                        all.push((id, Arc::new(std::mem::take(&mut cells))));
                        self.keys.insert(id, std::mem::take(&mut keys));
                    }
                    current = Some(item);
                }
                cells.push(v);
                keys.push(key);
            }
            if let Some(id) = current {
                all.push((id, Arc::new(cells)));
                self.keys.insert(id, keys);
            }
            self.stored.extend(all.iter().cloned());
            self.all = Some(all);
        }
        Ok(self.all.clone().unwrap_or_default())
    }

    pub(crate) fn stands(&mut self, r: &ArenaRead<'_>) -> fold3::Result<Arc<FreshSent>> {
        if let Some(stands) = &self.stands {
            return Ok(stands.clone());
        }
        let stands = Arc::new(s::stand_pieces_in(r, self)?);
        self.stands = Some(stands.clone());
        Ok(stands)
    }

    // Both stand comparison and fresh voxel generation use the build
    // from this round's snapshot, once per body regardless of piece count.
    pub(crate) fn stand_build(&mut self, r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<crate::build::Build> {
        if let Some(b) = self.builds.get(&body) {
            return Ok(*b);
        }
        let build = crate::growth::formed(r, body)?;
        self.builds.insert(body, build);
        Ok(build)
    }

    /// Stand piece `item`'s voxels made new, as `what` (its body, suit,
    /// piece and shape) in this round's snapshot.
    pub(crate) fn fresh(&mut self, r: &ArenaRead<'_>, item: ItemId, what: (BodyId, u8, u8, [i32; 5])) -> fold3::Result<Arc<Vec<ItemVoxel>>> {
        if let Some(v) = self.fresh.get(&item) {
            return Ok(v.clone());
        }
        let (body, suit, piece, _) = what;
        let build = self.stand_build(r, body)?;
        let v = Arc::new(crate::armour::fresh(&build, suit, piece));
        self.fresh.insert(item, v.clone());
        Ok(v)
    }

    pub(crate) fn stored_voxels(&mut self, r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Arc<Vec<ItemVoxel>>> {
        self.stored(r, item)
    }

    fn floor(&mut self, r: &ArenaRead<'_>, ranges: bool) -> fold3::Result<Arc<String>> {
        let rows = match &self.floor_rows {
            Some(rows) => rows,
            None => {
                let (rows, armour) = s::floor_with_armour(r)?;
                self.armour = armour;
                self.floor_rows.insert(rows)
            }
        };
        Ok(self.floor[usize::from(ranges)].get_or_insert_with(|| Arc::new(rows.frame(ranges))).clone())
    }

    fn armour(&mut self, r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<bool> {
        // The head and a weapon can both use part zero. Only a worn
        // piece backed by table rows can receive sparse updates.
        if self.floor_rows.is_some() || self.armour.contains(&item) {
            return Ok(self.armour.contains(&item));
        }
        let armour = r.items.get(&item)?.is_some_and(|row| matches!(row.at, crate::schema::Place::Armour { .. }));
        if armour { self.armour.insert(item); }
        Ok(armour)
    }

    fn worn(&mut self, r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Option<Arc<Prepared>>> {
        if let Some(w) = self.worn.get(&item) {
            return Ok(w.clone());
        }
        let w = s::worn_frame(r, item)?.map(|f| Arc::new(Prepared::text(&f)));
        self.worn.insert(item, w.clone());
        Ok(w)
    }

    fn encoded(&mut self, packed: bool, baselines: &mut HashMap<ItemId, (u64, usize)>, epoch: u64, item: ItemId, voxels: &Arc<Vec<ItemVoxel>>) -> Arc<Prepared> {
        // A stand can display generated armour at the same ID. It has
        // no stable table keys and must never be the base for a patch.
        let keyed = packed && !voxels.is_empty() && self.armour.contains(&item)
            && self.stored.get(&item).is_some_and(|stored| Arc::ptr_eq(stored, voxels));
        if keyed {
            baselines.insert(item, (epoch, voxels.len()));
        } else {
            baselines.remove(&item);
        }
        let key = (item, Arc::as_ptr(voxels) as usize, packed);
        if let Some((_, e)) = self.encoded.get(&key) {
            return e.clone();
        }
        let bytes = if keyed {
            wire::armour_snapshot(item, epoch, &self.keys[&item], voxels)
        } else {
            let bytes = wire::item_voxels(item, voxels);
            if packed { wire::columnar(bytes) } else { bytes }
        };
        let e = Arc::new(Prepared::binary(&bytes));
        self.encoded.insert(key, (voxels.clone(), e.clone()));
        e
    }
}

// Fold3 publishes keyed voxel changes in commit order. Collapse repeated
// hits on a cell within this drain, retaining at most 128 rows per piece.
// Any insert (including reuse of an ID) forces a new keyed baseline.
#[derive(Default)]
struct ArmourEdits {
    first: Option<u64>,
    last: u64,
    full: bool,
    rows: BTreeMap<u16, Option<ItemVoxel>>,
    frames: HashMap<u64, Arc<Prepared>>,
}

impl ArmourEdits {
    fn record(&mut self, epoch: u64, key: u16, change: Change<ItemVoxel>) {
        if self.full { return; }
        self.first.get_or_insert(epoch);
        self.last = epoch;
        let after = match change {
            Change::Replace(_, v) if self.rows.len() < 128 => Some(v),
            Change::Delete(_) if self.rows.len() < 128 => None,
            _ => {
                self.full = true;
                self.rows.clear();
                return;
            }
        };
        self.rows.insert(key, after);
    }

    fn patch(&mut self, item: ItemId, base: &mut (u64, usize)) -> Option<Arc<Prepared>> {
        // A full read can be ahead of the subscription. Never replay an
        // overlapping batch over that snapshot, even on a new connection.
        if self.full || base.0 >= self.first? || self.rows.len() * 4 >= base.1 {
            return None;
        }
        let frame = self.frames.entry(base.0).or_insert_with(|| {
            Arc::new(Prepared::binary(&wire::armour_patch(item, base.0, self.last, &self.rows)))
        });
        base.0 = self.last;
        base.1 -= self.rows.values().filter(|v| v.is_none()).count();
        Some(frame.clone())
    }
}

// Hand off frames already drained in this round together. Each remains
// independently encoded and compressed. Bound the number in a handoff so a
// large inventory does not hold up the first writes of a full resync.
const INVENTORY_BATCH: usize = 16;

fn send_inventory(out: &Outbox, frames: &[Arc<Prepared>]) -> bool {
    frames.chunks(INVENTORY_BATCH).all(|group| match group {
        [one] => out.prepared(one),
        _ => out.prepared_batch(&PreparedBatch::new(group.iter().map(AsRef::as_ref).collect())),
    })
}

// A Fold3 commit containing only ammunition transitions cannot change
// armour, stands, shed pieces or floor bodies. Project those keys directly.
// Unknown transitions and mixed commits always use the complete snapshot.
fn ammo_only(change: &Change<crate::schema::ItemRow>) -> bool {
    use crate::schema::Place;
    change.before().into_iter().chain(change.after()).all(|row| {
        crate::gun::is_round(&row.weapon)
            && matches!(row.at, Place::Quiver { .. } | Place::Flying { .. } | Place::Stuck { .. } | Place::Lodged { .. } | Place::InShield { .. })
    })
}

fn ammo_delta(changes: &[ItemChange]) -> Option<String> {
    use crate::schema::Place;
    let mut rows = Vec::new();
    let mut removed = String::new();
    for (id, change) in changes {
        if !ammo_only(change) {
            return None;
        }
        // Spent bullets (unlike arrows) disappear from shot::arrows.
        match change.after() {
            Some(row) if !matches!(row.at, Place::Stuck { .. }) => rows.push((*id, row.at.clone())),
            _ => removed.push_str(&format!("-1 {id}\n")),
        }
    }
    Some(format!("arrows~\n{}{removed}", wire::arrows(&rows)))
}

impl Items {
    fn pend(&self, id: u64, out: &Outbox, want: Arc<AtomicBool>, all: Arc<AtomicBool>) {
        lock(&self.listeners).push(IListener {
            id, out: out.clone(), want, all, phase: IPhase::Pending(Vec::new()),
            deltas: false, quivers: false, floor_epoch: 0, packed: false, baselines: HashMap::new(),
        });
    }

    fn start(&self, id: u64, since: u64) {
        let mut g = lock(&self.listeners);
        let Some(l) = g.iter_mut().find(|l| l.id == id) else { return };
        if let IPhase::Pending(waiting) = &l.phase {
            let mut touched = BTreeSet::new();
            let mut moved = false;
            for (e, items, m) in waiting {
                if *e > since {
                    touched.extend(items.iter().copied());
                    moved |= *m;
                }
            }
            l.phase = IPhase::Live { since, touched, moved, last_floor: None, fresh_sent: Arc::default() };
        }
    }

    fn leave(&self, id: u64) {
        lock(&self.listeners).retain(|l| l.id != id);
    }

    fn run(
        self: Arc<Self>,
        voxels_sub: Subscription<((ItemId, u16), Change<ItemVoxel>)>,
        items_sub: Subscription<ItemChange>,
        rack: Arc<Feed<String>>,
        db: Weak<Db<Arena>>,
        stop: Arc<AtomicBool>,
    ) {
        crate::place::spawn_named("inventory", move || {
            let mut pace = SnapshotPacer::default();
            while !stop.load(Ordering::Relaxed) {
                let mut seen: Vec<(u64, Vec<ItemId>, bool)> = Vec::new();
                // Wake on item moves (fire, reload, pickup), and check
                // voxel-only damage and initial requests each frame.
                let first = match items_sub.recv_timeout(FRAME) {
                    Ok(c) => c,
                    Err(_) => break,
                };
                // Pace the drain, including ammo deltas. Moves still drain
                // in epoch order. A mixed update uses the full floor as
                // before. The direct fire and hit replies bypass this feed.
                if first.is_some() {
                    pace.ready();
                }
                let mut edits = HashMap::<ItemId, ArmourEdits>::new();
                loop {
                    match voxels_sub.try_recv() {
                        Ok(Some(c)) => {
                            let mut ids = BTreeSet::new();
                            for ((item, key), change) in c.changes {
                                ids.insert(item);
                                edits.entry(item).or_default().record(c.epoch, key, change);
                            }
                            seen.push((c.epoch, ids.into_iter().collect(), false));
                        }
                        Ok(None) => break,
                        Err(_) => return,
                    }
                }
                let mut rack_changed = false;
                let mut ammo = Vec::new();
                let mut next = first;
                while let Some(c) = next {
                    rack_changed |= c.changes.iter().any(|(_, change)| touches_rack(change));
                    if let Some(line) = ammo_delta(&c.changes) {
                        ammo.push((c.epoch, Prepared::text(&line)));
                    } else {
                        seen.push((c.epoch, Vec::new(), true));
                    }
                    next = match items_sub.try_recv() {
                        Ok(c) => c,
                        Err(_) => return,
                    };
                }
                let Some(db) = db.upgrade() else { break };
                // The inventory worker already consumes every item move,
                // including when nobody wants the full inventory.
                if rack_changed {
                    let (epoch, built) = {
                        let snap = db.snapshot();
                        (snap.epoch(), (rack.read)(&db.at(&snap)))
                    };
                    rack.publish(epoch, built);
                }
                self.round(&db, seen, &ammo, edits);
            }
        });
    }

    /// One round, as each page's own thread did it: what came in since
    /// the last, then, for each page that wants items, what it is sent.
    fn round(&self, db: &Db<Arena>, seen: Vec<(u64, Vec<ItemId>, bool)>, ammo: &[(u64, Prepared)], edits: HashMap<ItemId, ArmourEdits>) {
        let mut g = lock(&self.listeners);
        // Most listeners have the same starting epoch or need every
        // delta. Share frame references for those on the same boundary.
        let mut batches = HashMap::new();
        let mut any = false;
        for l in g.iter_mut() {
            match &mut l.phase {
                IPhase::Pending(w) => w.extend(seen.iter().cloned()),
                IPhase::Live { since, touched, moved, last_floor, .. } => {
                    for (e, items, m) in &seen {
                        if *e > *since {
                            touched.extend(items.iter().copied());
                            *moved |= *m;
                        }
                    }
                    if !l.want.load(Ordering::Acquire) {
                        continue;
                    }
                    // A snapshot may already include later commits still
                    // queued in the subscription. Never replay them over it.
                    let all = l.all.load(Ordering::Acquire);
                    let first = ammo.partition_point(|(epoch, _)| *epoch <= l.floor_epoch);
                    if first < ammo.len() {
                        if !l.deltas || *moved || all || last_floor.is_none() {
                            *moved = true;
                        } else {
                            for start in (first..ammo.len()).step_by(INVENTORY_BATCH) {
                                let end = (start + INVENTORY_BATCH).min(ammo.len());
                                if end == start + 1 {
                                    l.out.prepared(&ammo[start].1);
                                } else {
                                    let group = batches.entry(start).or_insert_with(|| {
                                        PreparedBatch::new(ammo[start..end].iter().map(|(_, frame)| frame).collect())
                                    });
                                    l.out.prepared_batch(group);
                                }
                            }
                            l.floor_epoch = ammo[ammo.len() - 1].0;
                            // A reload can restore the last full inventory
                            // exactly. Invalidate equality once per drain.
                            *last_floor = Some(Arc::new(String::new()));
                        }
                    }
                    any |= all || *moved || !touched.is_empty() || last_floor.is_none();
                }
            }
        }
        if !any {
            for l in g.iter_mut() {
                if let IPhase::Live { touched, moved, .. } = &mut l.phase {
                    touched.clear();
                    *moved = false;
                }
            }
            return;
        }
        // Release the Fold3 snapshot before the outboxes compress and
        // queue their frames. An old live snapshot can delay layer folding.
        let mut memo = ItemsMemo { edits, ..Default::default() };
        let outs = {
            let snap = db.snapshot();
            let r = db.at(&snap);
            g.iter_mut().map(|l| Self::page(&r, &mut memo, l, snap.epoch())).collect::<Vec<_>>()
        };
        drop(memo);
        let mut i = 0;
        g.retain_mut(|l| {
            let o = &outs[i];
            i += 1;
            match o {
                Ok(list) => send_inventory(&l.out, list),
                Err(e) => {
                    error(&l.out, &format!("could not read the items: {e}"));
                    false
                }
            }
        });
    }

    /// One page's round (the old per-page thread's body, its reads kept
    /// in `memo`).
    fn page(r: &ArenaRead<'_>, memo: &mut ItemsMemo, l: &mut IListener, epoch: u64) -> Result<Vec<Arc<Prepared>>, String> {
        let IPhase::Live { touched, moved, last_floor, fresh_sent, .. } = &mut l.phase else {
            return Ok(Vec::new());
        };
        let touched = std::mem::take(touched);
        let moved = std::mem::replace(moved, false);
        if !l.want.load(Ordering::Acquire) {
            return Ok(Vec::new());
        }
        let everything = l.all.swap(false, Ordering::AcqRel);
        let mut out = Vec::new();
        let read = (|| -> fold3::Result<_> {
            let mut sends = if everything {
                l.baselines.clear();
                memo.all(r)?
            } else {
                let mut v = Vec::new();
                for item in &touched {
                    if let Some(base) = l.baselines.get_mut(item)
                        && memo.armour(r, *item)?
                        && let Some(edits) = memo.edits.get_mut(item)
                        && let Some(frame) = edits.patch(*item, base)
                    {
                        out.push(frame);
                        continue;
                    }
                    v.push((*item, memo.stored(r, *item)?));
                }
                v
            };
            if everything {
                *fresh_sent = Arc::default();
            }
            if everything || moved || !touched.is_empty() {
                s::fresh_sends_in(r, &mut sends, fresh_sent, &touched, memo)?;
            }
            let floor = if everything || moved || last_floor.is_none() { Some(memo.floor(r, l.quivers)?) } else { None };
            // A full resync can race the commit removing the last row.
            // An empty worn piece has no group in item_voxels.iter().
            if everything && l.packed {
                for &item in &memo.armour {
                    if memo.stored.get(&item).is_none_or(|cells| cells.is_empty()) {
                        sends.push((item, Arc::new(Vec::new())));
                    }
                }
            }
            let mut worn = Vec::new();
            for (item, _) in &sends {
                if l.packed && memo.armour(r, *item)? {
                    // Armour has no weapon reach or weight frame.
                    continue;
                }
                if let Some(f) = memo.worn(r, *item)? {
                    worn.push(f);
                }
            }
            Ok((sends, floor, worn))
        })();
        let (sends, floor, worn) = read.map_err(|e| e.to_string())?;
        for (item, voxels) in &sends {
            let frame = memo.encoded(l.packed, &mut l.baselines, epoch, *item, voxels);
            out.push(frame);
        }
        out.extend(worn);
        if floor.is_some() { l.floor_epoch = epoch; }
        if let Some(f) = floor
            && (everything || last_floor.as_deref() != Some(&*f))
        {
            // All pages in this round share one read. Reuse both the
            // bytes and the lazy deflate result across interested pages.
            let frame = memo.floor_frame[usize::from(l.quivers)].get_or_insert_with(|| Arc::new(Prepared::text(&f)));
            out.push(frame.clone());
            *last_floor = Some(f);
        }
        Ok(out)
    }
}

// ---------------------------------------------------------------------------
// The fire and the grid: stepped from the clock, once per store.

struct Lit {
    id: u64,
    out: Outbox,
    last: Arc<String>,
}

pub(crate) struct Fire {
    listeners: Mutex<Vec<Lit>>,
}

impl Fire {
    fn run(self: Arc<Self>, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        crate::place::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(crate::fire::STEP_MS));
                if lock(&self.listeners).is_empty() {
                    continue;
                }
                let Some(db) = db.upgrade() else { break };
                if db.read(crate::fire::active).unwrap_or(false)
                    && let Err(e) = crate::fire::tick(&db, now_ms())
                {
                    lock(&self.listeners).iter().for_each(|l| error(&l.out, &e));
                }
                // (modern guns, slice 2a: the batteries recharge)
                if let Err(e) = crate::gun::recharge(&db, now_ms()) {
                    lock(&self.listeners).iter().for_each(|l| error(&l.out, &format!("could not recharge: {e}")));
                }
                // (armour, finished: the stands refill on their own)
                if let Err(e) = crate::armour::restock(&db, now_ms()) {
                    lock(&self.listeners).iter().for_each(|l| error(&l.out, &format!("could not refill the stands: {e}")));
                }
                let frame = db.read(|r| crate::fire::frame(r, now_ms()));
                drop(db);
                let mut g = lock(&self.listeners);
                match frame {
                    Ok(frame) => {
                        let frame = Arc::new(frame);
                        let mut made: Option<Arc<Prepared>> = None;
                        g.retain_mut(|l| {
                            if *l.last == *frame {
                                return true;
                            }
                            let p = made.get_or_insert_with(|| Arc::new(Prepared::text(&frame))).clone();
                            l.last = frame.clone();
                            l.out.prepared(&p)
                        });
                    }
                    Err(_) => g.clear(),
                }
            }
        });
    }
}

/// (Rules as data, slice 4) The warmth, judged by the server: every
/// `warmth::TICK_MS` while a page is on the store, each body's facts worked
/// out and its chill moved on (`warmth::tick`), the `warmth` frame sent to
/// each page where it differs from its last.
pub(crate) struct Warm {
    listeners: Mutex<Vec<Lit>>,
}

impl Warm {
    fn run(self: Arc<Self>, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        crate::place::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(crate::warmth::TICK_MS));
                if lock(&self.listeners).is_empty() {
                    continue;
                }
                let Some(db) = db.upgrade() else { break };
                let frame = crate::warmth::tick(&db, now_ms());
                drop(db);
                let mut g = lock(&self.listeners);
                match frame {
                    Ok(Some(frame)) => {
                        let frame = Arc::new(frame);
                        let mut made: Option<Arc<Prepared>> = None;
                        g.retain_mut(|l| {
                            if *l.last == *frame {
                                return true;
                            }
                            let p = made.get_or_insert_with(|| Arc::new(Prepared::text(&frame))).clone();
                            l.last = frame.clone();
                            l.out.prepared(&p)
                        });
                    }
                    Ok(None) => {}
                    Err(e) => g.iter().for_each(|l| error(&l.out, &e)),
                }
            }
        });
    }
}

struct Gridded {
    id: u64,
    out: Outbox,
    sync: Arc<AtomicBool>,
    generation: u64,
    seq: u64,
    summed: u64,
    ticks: u64,
}

pub(crate) struct Grid {
    listeners: Mutex<Vec<Gridded>>,
}

impl Grid {
    fn run(self: Arc<Self>, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        crate::place::spawn(move || {
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(crate::grid::STEP_MS));
                if lock(&self.listeners).is_empty() {
                    continue;
                }
                let Some(db) = db.upgrade() else { break };
                let t = std::time::Instant::now();
                let r = crate::grid::tick(&db, now_ms());
                crate::grid::ticked(t.elapsed());
                if let Err(e) = r {
                    lock(&self.listeners).iter().for_each(|l| error(&l.out, &e));
                    continue;
                }
                let Ok(h) = crate::grid::host(&db) else { continue };
                drop(db);
                let mut sends: Vec<(usize, Vec<Arc<Prepared>>)> = Vec::new();
                let mut g = lock(&self.listeners);
                {
                    let h = h.lock().unwrap_or_else(|e| e.into_inner());
                    let mut whole: Option<Arc<Prepared>> = None;
                    // (the lines after a page's (seq, summed), made once
                    // for every page at the same)
                    let mut made: HashMap<(u64, u64), (Vec<Arc<Prepared>>, u64)> = HashMap::new();
                    let mut clock: Option<Arc<Prepared>> = None;
                    for (i, l) in g.iter_mut().enumerate() {
                        let mut lines: Vec<Arc<Prepared>> = Vec::new();
                        // (both read: a page's first grid answers its
                        // connect's ask too, not sent twice running)
                        let asked = l.sync.swap(false, Ordering::Relaxed);
                        if h.generation != l.generation || asked {
                            l.generation = h.generation;
                            l.seq = h.seq;
                            l.summed = h.grid.step;
                            lines.push(whole.get_or_insert_with(|| Arc::new(Prepared::text(&h.grid.frame()))).clone());
                            lines.push(clock.get_or_insert_with(|| Arc::new(Prepared::text(&format!("gridt {}", h.grid.step)))).clone());
                        } else {
                            let (after, summed) = made
                                .entry((l.seq, l.summed))
                                .or_insert_with(|| {
                                    let mut v = Vec::new();
                                    for (n, line) in &h.changes {
                                        if *n > l.seq {
                                            v.push(Arc::new(Prepared::text(line)));
                                        }
                                    }
                                    let mut summed = l.summed;
                                    for (st, sum) in &h.hashes {
                                        if *st > summed {
                                            v.push(Arc::new(Prepared::text(&format!("gridh {st} {sum}"))));
                                            summed = *st;
                                        }
                                    }
                                    (v, summed)
                                })
                                .clone();
                            lines.extend(after);
                            l.seq = h.seq;
                            l.summed = summed;
                            if l.ticks.is_multiple_of(20) {
                                lines.push(clock.get_or_insert_with(|| Arc::new(Prepared::text(&format!("gridt {}", h.grid.step)))).clone());
                            }
                        }
                        l.ticks += 1;
                        sends.push((i, lines));
                    }
                }
                let mut gone = Vec::new();
                for (i, lines) in sends {
                    if !lines.iter().all(|p| g[i].out.prepared(p)) {
                        gone.push(g[i].id);
                    }
                }
                g.retain(|l| !gone.contains(&l.id));
            }
        });
    }
}

// ---------------------------------------------------------------------------
// The store's hub, and a page's place in it.

/// The text frames, each a [`Feed`] of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Text {
    Holds,
    Rack,
    Blocks,
    Water,
    Float,
    Weather,
    Mech,
    Breaks,
    Eyes,
    Deaths,
    Figures,
    Kind,
    Blood,
    Organs,
    Grabs,
    Pain,
    Wounds,
    Tuning,
    Caps,
}

const TEXTS: usize = 19;

use s::PieceLines as Lines;

fn pieces_read(r: &ArenaRead<'_>) -> fold3::Result<Lines> {
    Ok(s::piece_lines(&s::pieces_frame(r)?))
}

type PieceEdit = (BodyId, Change<crate::schema::PieceRow>);

// Keep the exact textual key order of the wire delta (e.g. "10000"
// before "9999"). Unchanged frozen poses are shared across snapshots.
struct PieceState {
    epoch: u64,
    lines: Lines,
}

impl PieceState {
    fn apply(&mut self, epoch: u64, edits: &[PieceEdit]) -> bool {
        if epoch <= self.epoch || edits.is_empty() {
            return false;
        }
        for (id, edit) in edits {
            let key = id.to_string();
            if let Some(row) = edit.after() {
                let mut line = String::new();
                wire::push_piece(&mut line, *id, row);
                self.lines.insert(Arc::from(key), Arc::from(line));
            } else {
                self.lines.remove(key.as_str());
            }
        }
        self.epoch = epoch;
        true
    }
}

impl Feed<Lines> {
    fn run_pieces(self: Arc<Self>, sub: Subscription<PieceEdit>, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        crate::place::spawn_named(self.what, move || {
            let mut state: Option<PieceState> = None;
            while !stop.load(Ordering::Relaxed) {
                let mut commit = match sub.recv_timeout(POLL) {
                    Ok(Some(c)) => c,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                // Subscribe before the first snapshot. A join can race this
                // read, so publish the snapshot's own epoch and discard any
                // queued changes already included. Retry failed reads on the
                // next wake without carrying forward a partial baseline.
                let mut changed = state.is_none();
                if state.is_none() {
                    let (epoch, built) = {
                        let Some(db) = db.upgrade() else { break };
                        let snap = db.snapshot();
                        (snap.epoch(), (self.read)(&db.at(&snap)))
                    };
                    match built {
                        Ok(lines) => state = Some(PieceState { epoch, lines }),
                        Err(e) => {
                            self.publish(epoch, Err(e));
                            continue;
                        }
                    }
                }
                let current = state.as_mut().unwrap();
                // Bound a handoff under continuous writes. No database
                // snapshot or listener lock spans a drain.
                for i in 1..=64 {
                    changed |= current.apply(commit.epoch, &commit.changes);
                    if i == 64 { break; }
                    match sub.try_recv() {
                        Ok(Some(next)) => commit = next,
                        _ => break,
                    }
                }
                if changed {
                    self.publish(current.epoch, Ok(current.lines.clone()));
                }
            }
        });
    }
}

// A fragment can increment muscle growth on every strike. The three
// consumers of `tuning` need only the latest figures, looks and actual
// knobs. Drain the commit stream once, then build the affected frames
// together. Do not apply this to ordered injury or item deltas.
#[derive(Default)]
struct CharacterChanges {
    consumed: bool,
    figures: bool,
    looks: bool,
    knobs: bool,
}

impl CharacterChanges {
    fn tuning(&mut self, key: &str) {
        if crate::tuning::is_knob(key) {
            self.knobs = true;
        } else if let Some((_, field)) = key.strip_prefix("body.").and_then(|s| s.split_once('.')) {
            self.figures |= crate::build::NAMES.contains(&field);
            self.looks |= field == "look";
        }
    }
}

type TableUpdates<K, V> = Subscription<(K, Change<V>)>;

struct Characters {
    tuning: TableUpdates<String, i64>,
    baseline: TableUpdates<(BodyId, crate::schema::PartIx, crate::schema::Tissue), u32>,
    bodies: TableUpdates<BodyId, crate::schema::BodyRow>,
    profiles: TableUpdates<BodyId, crate::schema::Profile>,
    figures: Arc<Feed<String>>,
    kinds: Arc<Feed<String>>,
    knobs: Arc<Feed<String>>,
}

impl Characters {
    fn subscribe(r: &ArenaRead<'_>, texts: &[Arc<Feed<String>>]) -> Self {
        Self {
            tuning: r.tuning.subscribe(),
            baseline: r.baseline.subscribe(),
            bodies: r.bodies.subscribe(),
            profiles: r.profiles.subscribe(),
            figures: texts[Text::Figures as usize].clone(),
            kinds: texts[Text::Kind as usize].clone(),
            knobs: texts[Text::Tuning as usize].clone(),
        }
    }

    fn changes(&self, timeout: Duration) -> Result<CharacterChanges, ()> {
        let mut dirty = CharacterChanges::default();
        let mut next = self.tuning.recv_timeout(timeout).map_err(|_| ())?;
        while let Some(c) = next {
            dirty.consumed = true;
            for (key, _) in c.changes {
                dirty.tuning(&key);
            }
            next = self.tuning.try_recv().map_err(|_| ())?;
        }
        // Both reads use the body list and profiles. Always drain both,
        // including when a tuning change already selected the same frame.
        let bodies = collect(&self.bodies, Duration::ZERO, |_| true)?;
        let profiles = collect(&self.profiles, Duration::ZERO, |_| true)?;
        let baseline = collect(&self.baseline, Duration::ZERO, |_| true)?;
        dirty.looks |= bodies.is_some() || profiles.is_some();
        dirty.figures |= bodies.is_some() || profiles.is_some() || baseline.is_some();
        dirty.consumed |= dirty.figures;
        Ok(dirty)
    }

    fn run(self, db: Weak<Db<Arena>>, stop: Arc<AtomicBool>) {
        crate::place::spawn_named("characters", move || {
            let mut pace = SnapshotPacer::default();
            while !stop.load(Ordering::Relaxed) {
                // Sleep before the next wait so a long burst cannot wake
                // this worker once for each per-hit growth tally. After
                // idle, a tuning change wakes the worker immediately.
                let wait = pace.remaining(Instant::now());
                if !wait.is_zero() {
                    std::thread::sleep(wait);
                }
                let Ok(dirty) = self.changes((FRAME / 2).saturating_sub(wait)) else { break };
                // Even an invisible growth tally can be the first in a
                // burst. An empty timeout, on the other hand, stays idle.
                if dirty.consumed {
                    pace.0 = Some(Instant::now());
                }
                if !dirty.figures && !dirty.looks && !dirty.knobs {
                    continue;
                }
                let Some(db) = db.upgrade() else { break };
                let feeds = [
                    (dirty.figures, &self.figures),
                    (dirty.looks, &self.kinds),
                    (dirty.knobs, &self.knobs),
                ];
                let (epoch, frames) = {
                    let snap = db.snapshot();
                    let r = db.at(&snap);
                    (snap.epoch(), feeds.map(|(changed, feed)| changed.then(|| (feed.read)(&r))))
                };
                drop(db);
                for ((_, feed), frame) in feeds.into_iter().zip(frames) {
                    if let Some(frame) = frame {
                        feed.publish(epoch, frame);
                    }
                }
            }
        });
    }
}

fn tuning_read(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(wire::tuning(&crate::tuning::effective_in(r)?))
}

pub(crate) struct Hub {
    stop: Arc<AtomicBool>,
    voxels: Arc<Commits>,
    pieces: Arc<Feed<Lines>>,
    texts: Vec<Arc<Feed<String>>>,
    items: Arc<Items>,
    fire: Arc<Fire>,
    grid: Arc<Grid>,
    warm: Arc<Warm>,
}

impl Hub {
    /// The hub of `db`: its subscriptions taken and its threads started.
    fn open(db: &Arc<Db<Arena>>) -> fold3::Result<Arc<Hub>> {
        let stop = Arc::new(AtomicBool::new(false));
        let texts: Vec<Arc<Feed<String>>> = vec![
            Feed::new("holds", s::holds_frame, whole),
            Feed::new("the rack", s::rack_frame, whole),
            Feed::new("the place", s::blocks_frame, changed_blocks),
            Feed::new("the water", s::water_frame, whole),
            Feed::new("the floats", crate::water::float_frame, whole),
            Feed::new("the run's weather", crate::weather::frame, whole),
            Feed::new("the mechanisms", s::mech_frame, whole),
            Feed::new("breaks", s::breaks_frame, whole),
            Feed::new("eyes", s::eyes_frame, whole),
            Feed::new("deaths", s::death_frame, whole),
            Feed::new("figures", s::figures_frame, whole),
            Feed::new("kind", s::kind_frame, whole),
            Feed::new("blood", s::blood_frame, whole),
            Feed::new("organs", s::organs_frame, whole),
            Feed::new("grabs", s::grabs_frame, whole),
            Feed::new("pain", s::pain_frame, whole),
            Feed::new("wounds", s::wounds_frame, changed_wounds),
            Feed::new("tuning", tuning_read, changed_knobs),
            Feed::new("capabilities", s::caps_frame, whole),
        ];
        debug_assert_eq!(texts.len(), TEXTS);
        let hub = Arc::new(Hub {
            stop: stop.clone(),
            voxels: Arc::new(Commits { listeners: Mutex::new(Vec::new()) }),
            pieces: Feed::new("pieces", pieces_read, s::pieces_delta),
            texts,
            items: Arc::new(Items { listeners: Mutex::new(Vec::new()) }),
            fire: Arc::new(Fire { listeners: Mutex::new(Vec::new()) }),
            grid: Arc::new(Grid { listeners: Mutex::new(Vec::new()) }),
            warm: Arc::new(Warm { listeners: Mutex::new(Vec::new()) }),
        });
        let weak = Arc::downgrade(db);
        // (the subscriptions each page's forwarders took, once)
        db.read(|r| -> fold3::Result<()> {
            let t = |k: Text| hub.texts[k as usize].clone();
            let (w, st) = (weak.clone(), stop.clone());
            hub.voxels.clone().run(r.voxels.subscribe(), st.clone());
            hub.pieces.clone().run_pieces(r.pieces.subscribe(), w.clone(), st.clone());
            // `holds` names each item's weapon, so it follows `items` too
            t(Text::Holds).run(EquipmentWake(r.holds.subscribe(), r.items.subscribe()), w.clone(), st.clone());
            t(Text::Blocks).run(r.place_changes.subscribe(), w.clone(), st.clone());
            t(Text::Water).run((r.water.subscribe(), r.sluice.subscribe()), w.clone(), st.clone());
            t(Text::Float).snapshots(EquipmentWake(r.intact.subscribe(), r.items.subscribe()), w.clone(), st.clone());
            t(Text::Weather).run(r.run_weather.subscribe(), w.clone(), st.clone());
            t(Text::Mech).run(r.mechs.subscribe(), w.clone(), st.clone());
            t(Text::Breaks).run(r.breaks.subscribe(), w.clone(), st.clone());
            t(Text::Eyes).run(r.shut.subscribe(), w.clone(), st.clone());
            t(Text::Deaths).run(r.deaths.subscribe(), w.clone(), st.clone());
            Characters::subscribe(r, &hub.texts).run(w.clone(), st.clone());
            // (blood, slice 1) the frame names who is undead, from `profiles`
            t(Text::Blood).snapshots((r.blood.subscribe(), r.profiles.subscribe()), w.clone(), st.clone());
            // (slice 4) retching and breath follow their rows and the wounds
            t(Text::Organs).snapshots((r.retches.subscribe(), r.breaths.subscribe(), r.wounds.subscribe()), w.clone(), st.clone());
            // (grappling, slice 1) the holds that stand: their rows, and
            // what lets one go (a hand cut or filled, a death, a faint)
            t(Text::Grabs).run((r.grabs.subscribe(), r.holds.subscribe(), r.caps.subscribe()), w.clone(), st.clone());
            // (slice 3) pain follows its rows and the wounds (their ache)
            t(Text::Pain).snapshots((r.pains.subscribe(), r.wounds.subscribe(), r.items.subscribe()), w.clone(), st.clone());
            // (the bow, slice 3: and `items`: an arrow lodged in a wound,
            // or pulled from it, changes its line)
            t(Text::Wounds).snapshots(WoundsWake(r.wounds.subscribe(), r.items.subscribe()), w.clone(), st.clone());
            // the caps frame carries `part_works`, `caps` and the lung
            // share (from `intact`)
            t(Text::Caps).snapshots((r.caps.subscribe(), r.part_works.subscribe(), r.intact.subscribe()), w.clone(), st.clone());
            hub.items.clone().run(r.item_voxels.subscribe(), r.items.subscribe(), t(Text::Rack), w.clone(), st.clone());
            Ok(())
        })?;
        hub.fire.clone().run(weak.clone(), stop.clone());
        hub.warm.clone().run(weak.clone(), stop.clone());
        hub.grid.clone().run(weak, stop);
        Ok(hub)
    }
}

struct Entry {
    db: Weak<Db<Arena>>,
    hub: Arc<Hub>,
    users: usize,
}

fn hubs() -> MutexGuard<'static, Vec<Entry>> {
    static HUBS: OnceLock<Mutex<Vec<Entry>>> = OnceLock::new();
    lock(HUBS.get_or_init(|| Mutex::new(Vec::new())))
}

/// A page's place in its store's hub: joined to every feed, started from
/// its snapshot by the `start_*` calls, and out of all of them when
/// dropped (the store's hub stops with its last page).
pub(crate) struct Conn {
    id: u64,
    hub: Arc<Hub>,
}

/// Join a page (`out`) to `db`'s hub, made if it has none, before the
/// page's snapshot is read: every commit from here on is kept for it until
/// it starts. `want` and `all` are its `items` flags.
pub(crate) fn join(db: &Arc<Db<Arena>>, out: &Outbox, want: Arc<AtomicBool>, all: Arc<AtomicBool>) -> fold3::Result<Conn> {
    let mut hubs = hubs();
    hubs.retain(|e| e.db.strong_count() > 0);
    let hub = match hubs.iter_mut().find(|e| std::ptr::eq(e.db.as_ptr(), Arc::as_ptr(db))) {
        Some(e) => {
            e.users += 1;
            e.hub.clone()
        }
        None => {
            let hub = Hub::open(db)?;
            hubs.push(Entry { db: Arc::downgrade(db), hub: hub.clone(), users: 1 });
            hub
        }
    };
    drop(hubs);
    let id = IDS.fetch_add(1, Ordering::Relaxed);
    hub.voxels.pend(id, out);
    hub.pieces.pend(id, out);
    for f in &hub.texts {
        f.pend(id, out);
    }
    hub.items.pend(id, out, want, all);
    Ok(Conn { id, hub })
}

impl Conn {
    pub(crate) fn enable_packed_voxels(&self) {
        if let Some(l) = lock(&self.hub.voxels.listeners).iter_mut().find(|l| l.id == self.id) {
            l.packed = true;
        }
        if let Some(l) = lock(&self.hub.items.listeners).iter_mut().find(|l| l.id == self.id) {
            l.packed = true;
        }
    }

    pub(crate) fn start_voxels(&self, since: u64) {
        self.hub.voxels.start(self.id, since);
    }

    /// `first`: the `pieces` frame the page was sent.
    pub(crate) fn start_pieces(&self, since: u64, first: &str) {
        self.hub.pieces.start(self.id, since, s::piece_lines(first));
    }

    pub(crate) fn start_text(&self, kind: Text, since: u64, first: String) {
        self.hub.texts[kind as usize].start(self.id, since, first);
    }

    pub(crate) fn enable_quiver_ranges(&self) {
        if let Some(l) = lock(&self.hub.items.listeners).iter_mut().find(|l| l.id == self.id) {
            l.quivers = true;
        }
    }

    pub(crate) fn enable_ammo_deltas(&self) {
        if let Some(l) = lock(&self.hub.items.listeners).iter_mut().find(|l| l.id == self.id) {
            l.deltas = true;
        }
    }

    pub(crate) fn start_items(&self, since: u64) {
        self.hub.items.start(self.id, since);
    }

    /// `first`: the fire frame the page was sent.
    pub(crate) fn start_fire(&self, out: &Outbox, first: String) {
        lock(&self.hub.fire.listeners).push(Lit { id: self.id, out: out.clone(), last: Arc::new(first) });
    }

    /// (Rules as data, slice 4) the server's `warmth` frames.
    pub(crate) fn start_warmth(&self, out: &Outbox) {
        lock(&self.hub.warm.listeners).push(Lit { id: self.id, out: out.clone(), last: Arc::new(crate::wire::warmth(&[])) });
    }

    /// `sync`: set when the page asks for the whole grid again.
    pub(crate) fn start_grid(&self, out: &Outbox, sync: Arc<AtomicBool>) {
        lock(&self.hub.grid.listeners).push(Gridded { id: self.id, out: out.clone(), sync, generation: 0, seq: 0, summed: 0, ticks: 0 });
    }
}

impl Drop for Conn {
    fn drop(&mut self) {
        let id = self.id;
        self.hub.voxels.leave(id);
        self.hub.pieces.leave(id);
        for f in &self.hub.texts {
            f.leave(id);
        }
        self.hub.items.leave(id);
        lock(&self.hub.fire.listeners).retain(|l| l.id != id);
        lock(&self.hub.grid.listeners).retain(|l| l.id != id);
        lock(&self.hub.warm.listeners).retain(|l| l.id != id);
        let mut hubs = hubs();
        if let Some(at) = hubs.iter().position(|e| Arc::ptr_eq(&e.hub, &self.hub)) {
            hubs[at].users -= 1;
            if hubs[at].users == 0 {
                self.hub.stop.store(true, Ordering::Relaxed);
                hubs.remove(at);
            }
        }
    }
}

/// Whether `db` has a hub (for the tests).
#[cfg(test)]
fn has_hub(db: &Arc<Db<Arena>>) -> bool {
    hubs().iter().any(|e| std::ptr::eq(e.db.as_ptr(), Arc::as_ptr(db)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kit::ws::{Frame, encode};
    use std::sync::mpsc::{Receiver, channel};

    #[test]
    fn wounds_go_as_changes_and_gone_keys() {
        let line = |b: u32, q: u32, d: u32| format!("{b} {q} 3 0 0 0 0 0 1 2 1 0 100 {d} 0 0 0 0 0 0\n");
        let mut last = String::from("wounds\n");
        for b in 1..=8 {
            last += &line(b, 1, 5);
            last += &line(b, 2, 5);
        }
        let mut now = last.replace(&line(3, 2, 5), &line(3, 2, 7)).replace(&line(4, 1, 5), "");
        now += &line(9, 1, 5);
        let d = changed_wounds(&last, &now).unwrap();
        assert!(d.starts_with("wounds~\n"), "{d}");
        let mut got: Vec<&str> = d.lines().skip(1).collect();
        got.sort();
        let (c, n) = (line(3, 2, 7), line(9, 1, 5));
        let mut want = vec!["4 1", c.trim_end(), n.trim_end()];
        want.sort();
        assert_eq!(got, want);
        assert_eq!(changed_wounds(&now, &now), None);
        // a reset: whole, being shorter
        assert_eq!(changed_wounds(&now, &"wounds\n".to_string()).as_deref(), Some("wounds\n"));
    }

    #[test]
    fn snapshots_start_immediately_and_a_burst_has_a_fixed_deadline() {
        let start = Instant::now();
        let mut pace = SnapshotPacer::default();
        assert_eq!(pace.remaining(start), Duration::ZERO);
        pace.0 = Some(start);
        for ms in [0, 1, 4, 7, 8, 9, 50] {
            let since = Duration::from_millis(ms);
            assert_eq!(pace.remaining(start + since), (FRAME / 2).saturating_sub(since));
        }
    }

    #[test]
    fn blocks_go_as_what_changed_and_whole_after_a_reset() {
        let f = |t: &str| t.to_string();
        let a = f("blocks\n3 1 0\n9 4 0\n");
        assert_eq!(changed_blocks(&a, &a), None);
        // one more broken, one cracked further: only those two lines
        let b = f("blocks\n3 1 0\n9 4 0\n12 2 0\n40 1 250\n");
        assert_eq!(changed_blocks(&a, &b).as_deref(), Some("blocks~\n12 2 0\n40 1 250\n"));
        let c = f("blocks\n3 2 0\n9 4 0\n12 2 0\n40 1 250\n");
        assert_eq!(changed_blocks(&b, &c).as_deref(), Some("blocks~\n3 2 0\n"));
        // a block whole again goes as `0 0`; all of them (R): the bare whole
        let d = f("blocks\n3 2 0\n12 2 0\n40 1 250\n");
        assert_eq!(changed_blocks(&c, &d).as_deref(), Some("blocks~\n9 0 0\n"));
        assert_eq!(changed_blocks(&d, &f("blocks\n")).as_deref(), Some("blocks\n"));
    }

    #[test]
    fn resync_clears_even_an_empty_worn_piece_seen_by_another_listener() {
        use crate::schema::{ItemRow, Place};
        let db = crate::schema::memory();
        let item = 100;
        db.write(|tx| tx.items.upsert(item, ItemRow {
            weapon: "mail".into(), home: -1, at: Place::Armour { body: 1, piece: crate::armour::HELMET },
        })).unwrap();
        let items = Items { listeners: Mutex::new(Vec::new()) };
        let flag = |v| Arc::new(AtomicBool::new(v));
        let (one, _sink) = channel();
        let (two, rx) = channel();
        items.pend(1, &Outbox::test(one), flag(true), flag(false));
        items.pend(2, &Outbox::test(two), flag(true), flag(true));
        lock(&items.listeners)[1].packed = true;
        items.start(1, 0);
        items.start(2, 0);
        items.round(&db, vec![(1, vec![item], false)], &[], HashMap::new());
        assert_eq!(rx.try_recv().unwrap(), encode(&Frame::Binary(wire::item_voxels(item, &[]))));
    }

    #[test]
    fn sparse_armour_keeps_the_last_change_per_key_and_falls_back_on_reuse() {
        let cell = |mark| ItemVoxel {
            x: 0, y: 1, z: 2, material: 3, purpose: 0, zone: 0, state: 0,
            mark, rgb: [0; 3], part: crate::anatomy::HEAD, matter: Vec::new(),
        };
        let mut edits = ArmourEdits::default();
        edits.record(21, 16, Change::Replace(cell(0), cell(3)));
        edits.record(22, 16, Change::Replace(cell(3), cell(5)));
        edits.record(22, 3, Change::Delete(cell(0)));
        let mut base = (19, 20);
        let patch = edits.patch(7, &mut base).unwrap();
        assert_eq!(base, (22, 19));
        assert!(Arc::ptr_eq(&patch, &edits.patch(7, &mut (19, 20)).unwrap()));
        assert_eq!(edits.rows[&16].as_ref().unwrap().mark, 5);
        assert!(edits.rows[&3].is_none());
        assert!(edits.patch(7, &mut base).is_none());
        assert!(edits.patch(7, &mut (21, 20)).is_none()); // overlapping snapshot
        assert!(edits.patch(7, &mut (19, 8)).is_none()); // too dense
        edits.record(23, 3, Change::Insert(cell(0)));
        assert!(edits.patch(7, &mut (19, 20)).is_none());
    }

    #[test]
    fn wound_feed_skips_flight_but_keeps_lodging_pulling_and_deletion() {
        use crate::schema::{ItemRow, Place};
        let db = crate::schema::memory();
        let wake = db.read(|r| WoundsWake(r.wounds.subscribe(), r.items.subscribe()));
        let row = |at| ItemRow { weapon: crate::gun::RIFLE_ROUND.into(), home: 0, at };
        let flying = row(Place::Flying { by: 1 });
        let lodged = row(Place::Lodged { body: 2, part: crate::anatomy::TORSO, cell: [0; 3], dir: [0, 0, 1000] });
        db.write(|tx| tx.items.upsert(71, row(Place::Quiver { bow: 9, slot: 0 }))).unwrap();
        db.write(|tx| tx.items.upsert(71, flying.clone())).unwrap();
        assert_eq!(wake.wait(), Ok(None));
        db.write(|tx| {
            tx.items.upsert(71, lodged.clone())?;
            tx.items.upsert(72, flying.clone())
        }).unwrap();
        let lodged_epoch = db.snapshot().epoch();
        db.write(|tx| tx.items.remove(&72)).unwrap();
        assert_eq!(wake.wait(), Ok(Some(lodged_epoch)));
        db.write(|tx| tx.items.upsert(71, flying)).unwrap();
        assert_eq!(wake.wait(), Ok(Some(db.snapshot().epoch())));
        db.write(|tx| tx.items.upsert(71, lodged)).unwrap();
        db.write(|tx| tx.items.remove(&71)).unwrap();
        assert_eq!(wake.wait(), Ok(Some(db.snapshot().epoch())));
    }

    #[test]
    fn character_changes_keep_figures_looks_and_knobs_separate() {
        let mut d = CharacterChanges::default();
        for k in ["body.2.tally.speed", "body.2.base.muscle", "body.3.formed.muscle", "body.1.chosen"] {
            d.tuning(k);
        }
        assert!(!d.figures && !d.looks && !d.knobs);
        d.tuning("body.2.muscle");
        assert!(d.figures && !d.looks && !d.knobs);
        // Some knob names also start with "body.".
        d.tuning("body.radius_mm");
        assert!(d.figures && !d.looks && d.knobs);
        d.tuning("body.1.look");
        assert!(d.looks);
    }

    #[test]
    fn character_subscription_drains_mixed_changes_and_removals() {
        let db = crate::schema::memory();
        let texts = vec![Feed::new("test", s::kind_frame, whole); TEXTS];
        let worker = db.read(|r| Characters::subscribe(r, &texts));
        let knob = "body.radius_mm".to_owned();
        db.write(|tx| {
            tx.tuning.upsert("body.2.muscle".into(), 1005)?;
            tx.tuning.upsert(knob.clone(), 260)
        }).unwrap();
        db.write(|tx| tx.tuning.upsert("body.2.look".into(), 11)).unwrap();
        let d = worker.changes(Duration::ZERO).unwrap();
        assert!(d.figures && d.looks && d.knobs);
        db.write(|tx| tx.tuning.remove(&knob)).unwrap();
        let d = worker.changes(Duration::ZERO).unwrap();
        assert!(!d.figures && !d.looks && d.knobs);
        db.write(|tx| tx.profiles.upsert(2, Default::default())).unwrap();
        let d = worker.changes(Duration::ZERO).unwrap();
        assert!(d.consumed && d.figures && d.looks && !d.knobs);
        db.write(|tx| tx.tuning.upsert("body.2.tally.speed".into(), 12)).unwrap();
        let d = worker.changes(Duration::ZERO).unwrap();
        assert!(d.consumed && !d.figures && !d.looks && !d.knobs);
        let d = worker.changes(Duration::ZERO).unwrap();
        assert!(!d.consumed && !d.figures && !d.looks && !d.knobs);
    }

    #[test]
    fn rack_wakes_on_both_sides_of_an_item_move() {
        use crate::schema::{ItemRow, Place};
        let row = |at| ItemRow { weapon: "sword".into(), home: 0, at };
        let rack = row(Place::Rack(2));
        let dropped = row(Place::Floor(2));
        assert!(touches_rack(&Change::Replace(rack.clone(), dropped.clone())));
        assert!(touches_rack(&Change::Replace(dropped.clone(), rack)));
        assert!(!touches_rack(&Change::Delete(dropped)));
    }

    #[test]
    fn rack_updates_without_an_inventory_request_including_after_last_pickup() {
        use crate::schema::{ItemRow, Place};
        let db = Arc::new(crate::schema::memory());
        let (conn, _out, rx) = page(&db);
        let empty = db.read(s::rack_frame).unwrap();
        conn.start_text(Text::Rack, db.snapshot().epoch(), empty.clone());
        let item = ItemRow { weapon: "sword".into(), home: 0, at: Place::Rack(1) };
        db.write(|tx| tx.items.upsert(71, item.clone())).unwrap();
        let full = db.read(s::rack_frame).unwrap();
        assert_ne!(full, empty);
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), encode(&Frame::Text(full)));
        db.write(|tx| tx.items.remove(&71)).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), encode(&Frame::Text(empty)));
    }

    #[test]
    fn mixed_quiver_layouts_and_mid_burst_ammo_epochs() {
        use crate::schema::{ItemRow, Place};
        let db = crate::schema::memory();
        db.write(|tx| {
            for slot in 0..4 {
                tx.items.upsert(100 + u32::from(slot), ItemRow {
                    weapon: crate::gun::RIFLE_ROUND.into(), home: -1, at: Place::Quiver { bow: 9, slot },
                })?;
            }
            Ok(())
        }).unwrap();
        let items = Items { listeners: Mutex::new(Vec::new()) };
        let add = |id| {
            let (tx, rx) = channel();
            items.pend(id, &Outbox::test(tx), Arc::new(AtomicBool::new(true)), Arc::new(AtomicBool::new(false)));
            items.start(id, 0);
            rx
        };
        let old = add(1);
        let new = add(2);
        lock(&items.listeners)[1].quivers = true;
        items.round(&db, vec![], &[], HashMap::new());
        let plain = db.read(s::floor_frame).unwrap();
        let compact = plain.replace("0 100 9 0\n0 101 9 1\n0 102 9 2\n0 103 9 3\n", "6 100 9 0 4\n");
        assert_ne!(plain, compact);
        assert_eq!(old.try_recv().unwrap(), encode(&Frame::Text(plain)));
        assert_eq!(new.try_recv().unwrap(), encode(&Frame::Text(compact)));
        {
            let mut listeners = lock(&items.listeners);
            listeners[0].deltas = true;
            listeners[1].deltas = true;
            listeners[0].floor_epoch = 7;
            listeners[1].floor_epoch = 12;
        }
        let line = |i| format!("arrows~\narrows\n-1 {i}\n");
        let ammo: Vec<_> = (1..=45).map(|i| (i, Prepared::text(&line(i)))).collect();
        // Drain twice. Covered deltas must never be replayed.
        for _ in 0..2 {
            items.round(&db, vec![], &ammo, HashMap::new());
        }
        for (rx, from) in [(old, 8), (new, 13)] {
            for i in from..=45 {
                assert_eq!(rx.try_recv().unwrap(), encode(&Frame::Text(line(i))));
            }
            assert!(rx.try_recv().is_err());
        }
    }

    #[test]
    fn ammo_commits_match_the_floor_projection() {
        use crate::schema::{ItemRow, Place};
        let row = |at| ItemRow { weapon: crate::gun::RIFLE_ROUND.into(), home: 0, at };
        let loaded = row(Place::Quiver { bow: 9, slot: 0 });
        let fired = row(Place::Flying { by: 1 });
        let spent = row(Place::Stuck { at: [0; 7] });
        let fire = (71, Change::Replace(loaded.clone(), fired.clone()));
        let land = (72, Change::Replace(fired, spent));
        let line = ammo_delta(&[fire.clone(), land]).unwrap();
        assert_eq!(line, "arrows~\narrows\n1 71 1\n-1 72\n");
        assert!(ammo_delta(&[fire, (73, Change::Replace(loaded, row(Place::Floor(7))))]).is_none());
    }

    /// The frames `rx` is given within `ms`.
    fn given(rx: &Receiver<Vec<u8>>, ms: u64) -> Vec<Vec<u8>> {
        let mut v = Vec::new();
        let until = std::time::Instant::now() + Duration::from_millis(ms);
        while let Some(left) = until.checked_duration_since(std::time::Instant::now()) {
            match rx.recv_timeout(left) {
                Ok(f) => v.push(f),
                Err(_) => break,
            }
        }
        v
    }

    fn page(db: &Arc<Db<Arena>>) -> (Conn, Outbox, Receiver<Vec<u8>>) {
        let (tx, rx) = channel();
        let out = Outbox::test(tx);
        let flag = || Arc::new(AtomicBool::new(false));
        (join(db, &out, flag(), flag()).unwrap(), out, rx)
    }

    #[test]
    fn a_snapshot_ahead_of_its_wake_covers_a_join_and_skips_the_duplicate_read() {
        // Deliver notifications one at a time, after both changes are
        // committed. The next wait is a barrier after publication.
        struct Steps(Receiver<u64>, std::sync::mpsc::Sender<()>);
        impl Wake for Steps {
            fn wait(&self) -> Result<Option<u64>, ()> {
                self.1.send(()).map_err(|_| ())?;
                self.0.recv().map(Some).map_err(|_| ())
            }
        }
        let db = Arc::new(crate::schema::memory());
        let change = |left_ul| {
            db.write(|tx| tx.blood.upsert(1, crate::schema::Blood {
                full_ul: 1000, left_ul, settled_ms: 0,
            })).unwrap();
        };
        let feed = Feed::new("blood", s::blood_frame, whole);
        let (out, rx) = channel();
        feed.pend(1, &Outbox::test(out));
        change(990);
        let since = db.snapshot().epoch();
        let first = db.read(s::blood_frame).unwrap();
        change(980);
        let latest = db.snapshot().epoch();
        let (wake, steps) = channel();
        let (ready, done) = channel();
        let wait = || done.recv_timeout(Duration::from_secs(2)).unwrap();
        feed.clone().snapshots(Steps(steps, ready), Arc::downgrade(&db), Arc::new(AtomicBool::new(false)));
        wait();
        wake.send(since).unwrap();
        wait();
        feed.start(1, since, first);
        assert_eq!(rx.try_recv().unwrap(), encode(&Frame::Text(db.read(s::blood_frame).unwrap())));
        // A new pending listener can detect even a redundant publication.
        let (other, _rx) = channel();
        feed.pend(2, &Outbox::test(other));
        wake.send(latest).unwrap();
        wait();
        assert!(matches!(&lock(&feed.listeners)[1].phase, Phase::Pending(None)));
    }

    #[test]
    fn a_severing_commit_keeps_body_order_and_every_cell_change() {
        use crate::schema::{Tissue, VoxelState};
        let db = Arc::new(crate::schema::memory());
        let key = |body, x| VoxelKey { body, part: 1, x, y: 0, z: 0 };
        let row = |state| VoxelRow { tissue: Tissue::Bone, state, mark: 0 };
        let whole = row(VoxelState::Intact);
        let hit = row(VoxelState::Crushed);
        let piece = crate::schema::FIRST_PIECE;
        db.write(|tx| {
            tx.voxels.upsert(key(1, 0), whole.clone())?;
            tx.voxels.upsert(key(1, 1), whole.clone())
        }).unwrap();
        let (a, _out, rx) = page(&db);
        a.start_voxels(db.snapshot().epoch());
        db.write(|tx| {
            tx.voxels.upsert(key(piece, 1), whole.clone())?;
            tx.voxels.remove(&key(1, 1))?;
            tx.voxels.upsert(key(1, 0), hit.clone())
        }).unwrap();
        let next = || rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(next(), encode(&Frame::Binary(wire::changes(1, &[(key(1, 0), Some(hit)), (key(1, 1), None)]))));
        assert_eq!(next(), encode(&Frame::Binary(wire::changes(piece, &[(key(piece, 1), Some(whole))]))));
    }

    #[test]
    fn a_drain_spanning_a_join_filters_live_and_pending_pages_by_epoch_and_layout() {
        let commits = Commits { listeners: Mutex::new(Vec::new()) };
        let page = |id, packed| {
            let (tx, rx) = channel();
            commits.pend(id, &Outbox::test(tx));
            lock(&commits.listeners).last_mut().unwrap().packed = packed;
            rx
        };
        let plain = page(1, false);
        let packed = page(2, true);
        let live = page(3, false);
        let pending = page(4, true);
        commits.start(1, 0);
        commits.start(2, 0);
        commits.start(3, 10);
        let bytes = |id: u8| {
            let mut b = vec![id; 9 + wire::VOXEL_RECORD * 50];
            b[0] = 2;
            b
        };
        commits.forward([(10, 1), (10, 2), (11, 3), (12, 4)].into_iter()
            .map(|(epoch, id)| BodyFrame {
                epoch, bytes: bytes(id), original: OnceLock::new(), packed: OnceLock::new(),
            }).collect());
        assert!(pending.try_recv().is_err());
        commits.start(4, 10);
        for (rx, first, packed) in [(plain, 1, false), (packed, 1, true), (live, 3, false), (pending, 3, true)] {
            for id in first..=4 {
                let payload = if packed { wire::columnar(bytes(id)) } else { bytes(id) };
                assert_eq!(rx.try_recv().unwrap(), encode(&Frame::Binary(payload)));
            }
            assert!(rx.try_recv().is_err());
        }
    }

    #[test]
    fn a_burst_keeps_each_voxel_change_in_order_across_a_join() {
        use crate::schema::{Tissue, VoxelState};
        let db = Arc::new(crate::schema::memory());
        let key = VoxelKey { body: 1, part: 1, x: 1, y: 1, z: 1 };
        let cell = |n| VoxelRow { tissue: Tissue::Bone, state: VoxelState::Intact, mark: n };
        let (a, _ao, ra) = page(&db);
        a.start_voxels(db.snapshot().epoch());
        let (b, _bo, rb) = page(&db);
        let mut since = 0;
        for mark in 0..60 {
            db.write(|tx| tx.voxels.upsert(key.clone(), cell(mark))).unwrap();
            if mark == 19 {
                since = db.snapshot().epoch();
            }
        }
        b.start_voxels(since);
        for (rx, start) in [(&ra, 0), (&rb, 20)] {
            for mark in start..60 {
                let bytes = wire::changes(1, &[(key.clone(), Some(cell(mark)))]);
                assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), encode(&Frame::Binary(bytes)));
            }
            assert!(rx.try_recv().is_err());
        }
    }

    #[test]
    fn rapid_blood_updates_reach_live_and_joining_pages_without_a_later_wake() {
        let db = Arc::new(crate::schema::memory());
        let change = |left_ul| {
            db.write(|tx| tx.blood.upsert(1, crate::schema::Blood {
                full_ul: 1000, left_ul, settled_ms: 0,
            })).unwrap();
        };
        let (a, _ao, ra) = page(&db);
        a.start_text(Text::Blood, db.snapshot().epoch(), db.read(s::blood_frame).unwrap());
        change(990);
        let first = encode(&Frame::Text(db.read(s::blood_frame).unwrap()));
        assert_eq!(ra.recv_timeout(Duration::from_secs(2)).unwrap(), first);

        let (b, _bo, rb) = page(&db);
        let since = db.snapshot().epoch();
        let initial = db.read(s::blood_frame).unwrap();
        for n in 1..=60 {
            change(990 - n);
        }
        b.start_text(Text::Blood, since, initial);
        let last = encode(&Frame::Text(db.read(s::blood_frame).unwrap()));
        assert_ne!(first, last);
        for rx in [&ra, &rb] {
            let sent = given(rx, 500);
            assert_eq!(sent.last(), Some(&last));
            assert!(!sent.contains(&first));
        }
    }

    /// The tuning frame (its changed knobs, at a commit to `tuning`) through one
    /// feed to three pages: each is sent what is built from a commit newer
    /// than its own snapshot, at once if it came while it waited to start,
    /// and the pages are sent the same bytes; the store's hub goes with its
    /// last page.
    #[test]
    fn each_page_is_sent_the_same_bytes_and_only_what_is_newer_than_its_snapshot() {
        let db = Arc::new(crate::schema::memory());
        let frame = |db: &Db<Arena>| db.read(tuning_read).unwrap();
        let epoch = |db: &Db<Arena>| db.snapshot().epoch();
        let knob = "armour.refill_ms";
        let set = |v: i64| crate::tuning::set(&db, knob, v).unwrap();
        let (a, _ao, ra) = page(&db);
        a.start_text(Text::Tuning, epoch(&db), frame(&db));
        assert!(has_hub(&db));
        let one = |v: i64| encode(&Frame::Text(format!("tuning\n{knob} {v}\n")));
        set(1000);
        let got = given(&ra, 1500);
        assert_eq!(got, vec![one(1000)]);
        // (b: a commit before its snapshot is not sent it)
        let (b, _bo, rb) = page(&db);
        set(2000);
        let since_b = epoch(&db);
        std::thread::sleep(Duration::from_millis(500));
        b.start_text(Text::Tuning, since_b, frame(&db));
        assert!(given(&rb, 400).is_empty());
        assert_eq!(given(&ra, 100).len(), 1);
        // (c: a commit after its snapshot, before it starts, is sent at its start)
        let (c, _co, rc) = page(&db);
        let (since_c, first_c) = (epoch(&db), frame(&db));
        set(3000);
        std::thread::sleep(Duration::from_millis(500));
        c.start_text(Text::Tuning, since_c, first_c);
        assert_eq!(given(&rc, 100), vec![one(3000)]);
        given(&ra, 100);
        given(&rb, 100);
        // (then every page the same bytes)
        set(4000);
        let (fa, fb, fc) = (given(&ra, 1500), given(&rb, 300), given(&rc, 300));
        assert_eq!(fa, vec![one(4000)]);
        assert_eq!((&fa, &fa), (&fb, &fc));
        // (a commit to `tuning` that changes no knob sends nothing)
        set(4000);
        assert!(given(&ra, 1000).is_empty());
        drop((a, b));
        assert!(has_hub(&db));
        drop(c);
        assert!(!has_hub(&db));
    }
}

#[cfg(test)]
mod piece_tests;
