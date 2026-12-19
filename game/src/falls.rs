//! Rules as data, slice 2: falls and the moat judged by the server
//! (`docs/superpowers/specs/2026-12-10-rules-as-data-design.md`, section 5).
//!
//! Every body's pose comes to the server as it moves (a match page's and
//! the bots' `dm-at`, the duel page's `at`). Each, once taken, is seen here
//! before it goes to the motion store ([`moved`]):
//!
//! - **Its footing** ([`footing`]): its feet are on something when they
//!   are within `fall.air_mm` of the highest top under its hull (the
//!   place's heights, as a landing finds them: `fall::landing_y`), of the
//!   water's level there (a body in water, or on its ice), or of the top
//!   of a mechanism's block posed now (a lift, a bridge, a trap's leaf).
//!   Else it is in the air.
//! - **Its fall** ([`step`]): the rule the page's tracker had
//!   (`fall.js`): leaving the ground, the top is where it stood; while in
//!   the air, the highest its feet were; back on something, it came down
//!   from that top to where it is. A body limp or rolling (its posture, as
//!   its page said: its ragdoll's own landings are the page's) counts as
//!   on the ground, as the page's tracker counted it.
//! - **A landing** that came down more than a stride's step (`move.STEP`:
//!   a stair walked down is not a fall) is a fall: a `fall::Landing` with
//!   the top seen, the pose it came down in, and on its feet when its
//!   posture is standing and no shove of the server's sent it off its
//!   ground (a shove within `fall.push_ms` before it left). The landing is
//!   struck by today's code (`fall::land`: the drop held to the place, the
//!   legs' give, the water's catch, the ice, the spikes), on the socket's
//!   thread as the `fall` line was.
//!
//! The airborne flag and the top ride on the body's rows in the motion
//! store (`Moved::air`, `Moved::top_mm`).
//!
//! **The check** (`fall.check` on): the page sends its own judgment of
//! each fall again, as `fallcheck` (the old `fall` line's words). It is not
//! struck: it is judged without a write and set beside the server's own
//! landing of the same body within [`PAIR_MS`], and one line goes to the
//! server's output: `fall check: …` (both drops, feet, momentum, spikes, and
//! how far apart the two landings were).

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use std::time::{Duration, Instant};

use fold3::schema::Db;

use crate::fall::Landing;
use crate::place::Built;
use crate::pose::Pose;
use crate::schema::{Arena, ArenaRead, BodyId};

/// ms: a page's check and the server's landing of the same body this
/// close in time are the same fall.
pub const PAIR_MS: u64 = 1_500;

/// ms: a fall's time in the air (from the last pose on the ground to the
/// pose that lands it, as they came in) is taken this much longer, for the
/// network's jitter, before the drop is held to what that time allows.
pub const AIR_SLACK_MS: u64 = 150;

/// The knobs a pose is seen by, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// mm: feet this close over what holds them are on it.
    pub air_mm: i32,
    /// mm: a landing that came down more than this is a fall (`move.STEP`).
    pub step_mm: i32,
    /// ms: a shove this long before a body left its ground sent it off.
    pub push_ms: u64,
    /// Whether the page's `fallcheck` lines are compared.
    pub check: bool,
    /// mm/s²: Move's gravity (`move.sv_gravity`): no fall comes down
    /// faster.
    pub gravity_mm_s2: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| crate::tuning::value_in(r, k);
        Ok(Knobs {
            air_mm: i32::try_from(get("fall.air_mm")? / 1000).unwrap_or(60),
            // (`move.STEP` is in metres × 1000: mm)
            step_mm: i32::try_from(get("move.STEP")?).unwrap_or(300),
            push_ms: u64::try_from(get("fall.push_ms")? / 1000).unwrap_or(0),
            check: get("fall.check")? > 0,
            gravity_mm_s2: get("move.sv_gravity")?,
        })
    }
}

/// One body's feet as last seen: the page's tracker's state (`fall.js`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Air {
    pub air: bool,
    /// While in the air: the highest the feet were since leaving.
    pub top: i32,
    /// On the ground: where its feet were.
    pub ground_y: i32,
    pub was_pushing: bool,
    pub pushed: bool,
}

/// The page's rule (`Fall.step`): `y` its feet's height now (mm),
/// `grounded` whether they are on something, `pushing` whether a shove
/// moves it now. On a landing: (the top it came down from, whether a
/// shove sent it off).
pub fn step(s: &mut Air, y: i32, grounded: bool, pushing: bool) -> Option<(i32, bool)> {
    if grounded {
        if !s.air {
            s.ground_y = y;
            s.was_pushing = pushing;
            return None;
        }
        let out = (s.top.max(y), s.pushed);
        s.air = false;
        s.ground_y = y;
        s.was_pushing = pushing;
        s.pushed = false;
        return Some(out);
    }
    if s.air {
        s.top = s.top.max(y);
    } else {
        s.air = true;
        s.top = s.ground_y.max(y);
        s.pushed = s.was_pushing || pushing;
    }
    None
}

/// What holds feet at `p` (mm) at server time `t`, if anything does
/// within `air_mm` of them: its top (mm). The place's heights first (no
/// read); then the water's level there; then the mechanisms' blocks as
/// they are posed at `t`.
pub fn footing(r: Option<&ArenaRead<'_>>, b: &Built, p: [i32; 3], t: u64, air_mm: i32) -> fold3::Result<Option<i32>> {
    let g = under_hull(b, p);
    if p[1].saturating_sub(g) <= air_mm {
        return Ok(Some(g));
    }
    // (the yard's ladders) on a ladder: held there, not falling
    if b.in_climb(p) {
        return Ok(Some(p[1]));
    }
    let Some(r) = r else { return Ok(None) };
    // in the water or on its ice: at or under its level
    if let Some(level) = crate::water::level_at(r, p[0], p[2], t)?
        && p[1] <= level.saturating_add(air_mm)
    {
        return Ok(Some(level.min(p[1])));
    }
    if b.plan.mechs.is_empty() {
        return Ok(None);
    }
    let k = crate::mech::Knobs::read(r)?;
    let h = f64::from(crate::place::HULL_MM - 10);
    let (x, y, z) = (f64::from(p[0]), f64::from(p[1]), f64::from(p[2]));
    let mut best: Option<i32> = None;
    for i in 0..b.plan.mechs.len() {
        let ro = crate::mech::root(b, i);
        let row = crate::mech::row_now(r, b, ro, &k)?;
        let pose = crate::mech::pose(r, b, i, t, &k)?;
        for &id in &b.mech_blocks[i] {
            let Some((mid, half)) = crate::mech::posed(b, i, id, pose, &row) else { continue };
            let top = mid[1] + half[1];
            if top > y + f64::from(air_mm) || y - top > f64::from(air_mm) {
                continue;
            }
            let under = (x - mid[0]).abs() <= half[0] + h && (z - mid[2]).abs() <= half[2] + h;
            if under {
                let top = top.round() as i32;
                best = Some(best.map_or(top, |t: i32| t.max(top)));
            }
        }
    }
    Ok(best)
}

/// The highest top under a body's hull standing at `p` (mm), at or below
/// its feet, as Move stands it (its whole box, not `fall::landing_y`'s
/// five points, which miss the moat's spikes between them).
pub fn under_hull(b: &Built, p: [i32; 3]) -> i32 {
    let h = crate::place::HULL_MM;
    b.ground_under(p[0] - h, p[2] - h, p[0] + h, p[2] + h, p[1].saturating_add(1)).unwrap_or(p[1])
}

/// What one pose came to: whether its feet are in the air, the top of
/// its fall (its feet's height on the ground), and a landing to strike.
#[derive(Clone, Debug, PartialEq)]
pub struct Seen {
    pub air: bool,
    pub top_mm: i32,
    pub landing: Option<Landing>,
}

#[derive(Default)]
struct Body {
    air: Air,
    seen: bool,
    posture: u8,
    shoved_ms: Option<u64>,
    /// Whether it was limp or rolling when its feet left the ground: a
    /// body that left on its feet and went limp in the air (its page plays
    /// the landing's blow at once) still lands here.
    left_limp: bool,
    /// ms: when it was last seen on the ground.
    ground_ms: u64,
}

/// mm: the most a body can come down in `ms` of falling at `gravity_mm_s2`
/// (from rest, [`AIR_SLACK_MS`] added).
pub fn most_drop_mm(gravity_mm_s2: i64, ms: u64) -> i64 {
    let t = i64::try_from(ms.saturating_add(AIR_SLACK_MS)).unwrap_or(i64::MAX / 4).min(60_000);
    gravity_mm_s2.max(0).saturating_mul(t * t) / 2_000_000
}

/// One durable store's bodies' feet ([`of`]).
#[derive(Default)]
pub struct Falls {
    bodies: Mutex<HashMap<BodyId, Body>>,
    knobs: Mutex<Option<(Instant, Knobs)>>,
    checks: Mutex<Checks>,
}

/// The `fall.check` pairs waiting for their other half.
#[derive(Default)]
struct Checks {
    page: VecDeque<(u64, Landing, Option<Summary>)>,
    server: VecDeque<(u64, Landing, Option<Summary>)>,
}

/// A landing judged without a write, for the check.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Summary {
    pub drop_mm: i64,
    pub feet: bool,
    pub units: i32,
    pub spikes: usize,
}

impl Summary {
    fn of(j: &crate::fall::Judged) -> Summary {
        Summary { drop_mm: j.drop_mm, feet: j.feet, units: j.units, spikes: j.points.len() }
    }
}

impl Falls {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<BodyId, Body>> {
        self.bodies.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The knobs, read again at most once a second.
    pub fn knobs(&self, db: &Db<Arena>) -> Knobs {
        let mut k = self.knobs.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, kn)) = *k
            && at.elapsed() < Duration::from_secs(1)
        {
            return kn;
        }
        let kn = db.read(Knobs::read).unwrap_or(Knobs { air_mm: 60, step_mm: 300, push_ms: 400, check: false, gravity_mm_s2: 27_500 });
        *k = Some((Instant::now(), kn));
        kn
    }

    /// Body `body` was seen at `pose` at server time `t` (ms), its feet
    /// held by `footing` (Some: on something). See the module's header.
    pub fn see(&self, k: &Knobs, body: BodyId, t: u64, pose: &Pose, footing: Option<i32>) -> Seen {
        let mut bodies = self.lock();
        let b = bodies.entry(body).or_default();
        let y = pose.pos_mm[1];
        // (limp or rolling: its ragdoll lands for it, as on the page)
        let ragdoll = matches!(b.posture, crate::down::LIMP | crate::down::ROLLING);
        let grounded = footing.is_some() || (ragdoll && (!b.air.air || b.left_limp));
        if !b.seen {
            b.seen = true;
            b.air = Air { air: !grounded, top: y, ground_y: y, ..Air::default() };
            b.ground_ms = t;
            return Seen { air: !grounded, top_mm: y, landing: None };
        }
        let pushing = b.shoved_ms.is_some_and(|s| t >= s && t - s <= k.push_ms);
        let was_air = b.air.air;
        let landed = step(&mut b.air, y, grounded, pushing);
        if b.air.air && !was_air {
            b.left_limp = ragdoll;
        }
        let aloft_ms = t.saturating_sub(b.ground_ms);
        if !b.air.air {
            b.ground_ms = t;
        }
        let limp = b.left_limp;
        let top_mm = if b.air.air { b.air.top } else { y };
        // (its feet on what holds them, as the page's Move puts them: the
        // pose seen up to `fall.air_mm` over it)
        let on = footing.map_or(y, |g| g.min(y));
        // (no body comes down further than gravity takes it in the time it
        // was seen in the air: poses that jump about, two pages playing one
        // body, a backlog, do not make a run of falls from on high)
        let landed = landed.map(|(top, pushed)| {
            let most = i64::from(on).saturating_add(most_drop_mm(k.gravity_mm_s2, aloft_ms));
            (i32::try_from(i64::from(top).min(most)).unwrap_or(top), pushed)
        });
        let landing = landed.and_then(|(top, pushed)| {
            (i64::from(top) - i64::from(on) > i64::from(k.step_mm) && !limp).then(|| Landing {
                body,
                top_mm: top,
                feet: (b.posture == crate::bodies::STANDING || ragdoll) && !pushed,
                pose: Pose { pos_mm: [pose.pos_mm[0], on, pose.pos_mm[2]], ..*pose },
                at: None,
                seen: true,
            })
        });
        Seen { air: b.air.air, top_mm, landing }
    }

    /// Body `body`'s posture, as its page last said (`stance`).
    pub fn posture(&self, body: BodyId, posture: u8) {
        self.lock().entry(body).or_default().posture = posture;
    }

    /// The server shoved body `body` at `t` (ms).
    pub fn shoved(&self, body: BodyId, t: u64) {
        self.lock().entry(body).or_default().shoved_ms = Some(t);
    }

    /// Body `body` was put somewhere by the server, laid down or made
    /// anew: its next pose is taken whole, on the ground or not.
    pub fn forget(&self, body: BodyId) {
        self.lock().remove(&body);
    }

    /// Whether body `body`'s feet are in the air now, as last seen.
    pub fn in_air(&self, body: BodyId) -> bool {
        self.lock().get(&body).is_some_and(|b| b.air.air)
    }

    /// (`fall.check`) a landing at `t`, the page's (`page`) or the
    /// server's, judged as `sum`: paired with the other's of the same body
    /// within [`PAIR_MS`], a line out; the unpaired older than that, a
    /// line each.
    pub fn check(&self, page: bool, t: u64, l: Landing, sum: Option<Summary>) -> Vec<String> {
        let mut guard = self.checks.lock().unwrap_or_else(|e| e.into_inner());
        let c = &mut *guard;
        let mut out = Vec::new();
        let Checks { page: pq, server: sq } = c;
        let (mine, other) = if page { (pq, sq) } else { (sq, pq) };
        if let Some(i) = other.iter().position(|(ot, ol, _)| ol.body == l.body && ot.abs_diff(t) <= PAIR_MS) {
            let (ot, ol, os) = other.remove(i).expect("found");
            let (p, s) = if page { ((t, &l, sum), (ot, &ol, os)) } else { ((ot, &ol, os), (t, &l, sum)) };
            // (the page's judged after the server's strike: its body as
            // the server's fall left it)
            out.push(pair_line(Some(p), Some(s), page));
        } else {
            mine.push_back((t, l, sum));
        }
        let Checks { page: pq, server: sq } = c;
        for (q, is_page) in [(pq, true), (sq, false)] {
            while q.front().is_some_and(|(ot, _, _)| t.saturating_sub(*ot) > PAIR_MS) {
                let (ot, ol, os) = q.pop_front().expect("front");
                out.push(if is_page { pair_line(Some((ot, &ol, os)), None, false) } else { pair_line(None, Some((ot, &ol, os)), false) });
            }
        }
        out
    }
}

/// One `fall check:` line: the page's landing and the server's, each its
/// top, feet, drop, momentum and spikes; the same or not; how far apart.
fn pair_line(page: Option<(u64, &Landing, Option<Summary>)>, server: Option<(u64, &Landing, Option<Summary>)>, after: bool) -> String {
    let one = |x: Option<(u64, &Landing, Option<Summary>)>| match x {
        None => "none".to_string(),
        Some((_, l, s)) => {
            let p = l.pose.pos_mm;
            match s {
                Some(s) => format!("top={} at=({},{},{}) feet={} drop={} units={} spikes={}", l.top_mm, p[0], p[1], p[2], u8::from(s.feet), s.drop_mm, s.units, s.spikes),
                None => format!("top={} at=({},{},{}) not judged", l.top_mm, p[0], p[1], p[2]),
            }
        }
    };
    let body = page.or(server).map_or(0, |(_, l, _)| l.body);
    let same = match (page, server) {
        (Some((_, _, Some(a))), Some((_, _, Some(b)))) => {
            // (the same blow: feet, spikes, momentum within 1 %, the drop
            // within 25 mm, a frame's sampling)
            if a.feet == b.feet && a.spikes == b.spikes && a.units.abs_diff(b.units) <= 1 + a.units.unsigned_abs() / 100 && a.drop_mm.abs_diff(b.drop_mm) <= 25 {
                "same".to_string()
            } else {
                "DIFFERENT".to_string()
            }
        }
        (Some(_), Some(_)) => "unjudged".to_string(),
        (Some(_), None) => "page only".to_string(),
        _ => "server only".to_string(),
    };
    let apart = match (page, server) {
        (Some((pt, pl, _)), Some((st, sl, _))) => {
            let d = (0..3).map(|i| (i64::from(pl.pose.pos_mm[i]) - i64::from(sl.pose.pos_mm[i])).pow(2)).sum::<i64>();
            format!(" apart={}mm {}ms top_off={}mm", (d as f64).sqrt().round(), st as i64 - pt as i64, sl.top_mm - pl.top_mm)
        }
        _ => String::new(),
    };
    let after = if after { " (the page's judged after the server's strike)" } else { "" };
    format!("fall check: body {body} {same}{apart}{after} | page {} | server {}", one(page), one(server))
}

/// Body `body`, taken at `pose` at server time `t` on a socket's thread
/// (in its place): seen ([`Falls::see`]), its air and pose to the motion
/// store, and a landing struck (`fall::land`). Errors are the landing's.
pub fn moved(db: &Db<Arena>, motion: &crate::motion::Store, falls: &Falls, body: BodyId, t: u64, pose: &Pose) -> Result<(), String> {
    let k = falls.knobs(db);
    let b = crate::place::get();
    // the place's heights first; only off them is the store read
    let start = Instant::now();
    let (foot, read) = match footing(None, b, pose.pos_mm, t, k.air_mm) {
        Ok(Some(g)) => (Some(g), false),
        _ => (db.read(|r| footing(Some(r), b, pose.pos_mm, t, k.air_mm)).unwrap_or(None), true),
    };
    tally(Count::Seen(read, start.elapsed()));
    let seen = falls.see(&k, body, t, pose, foot);
    motion.seen(body, t, pose, seen.air, seen.top_mm);
    let Some(l) = seen.landing else { return Ok(()) };
    if k.check {
        let sum = db.read(|r| crate::fall::judge_at(r, &l, t)).ok().and_then(Result::ok).map(|j| Summary::of(&j));
        for line in falls.check(false, t, l.clone(), sum) {
            println!("{line}");
        }
    }
    let start = Instant::now();
    let r = crate::fall::land(db, &l, t).map(|_| ());
    tally(Count::Landed(start.elapsed()));
    r
}

enum Count {
    /// A pose seen: whether the store was read for its footing, and the
    /// time its footing took.
    Seen(bool, Duration),
    Landed(Duration),
}

#[derive(Default)]
struct Tallied {
    seen: u64,
    read: u64,
    seen_took: Duration,
    landed: u64,
    landed_took: Duration,
}

/// (`CLASH_STATS=1`) The poses seen (how many read the store for their
/// footing, and the time their footing took) and the landings struck (and
/// their time), one line every ten seconds: `stats: falls seen=… read=…
/// footing=…µs landed=… took=…µs`.
fn tally(c: Count) {
    if !crate::benchstat::on() {
        return;
    }
    static T: OnceLock<Mutex<(Tallied, Instant)>> = OnceLock::new();
    let mut t = T.get_or_init(|| Mutex::new((Tallied::default(), Instant::now()))).lock().unwrap_or_else(|e| e.into_inner());
    match c {
        Count::Seen(read, took) => {
            t.0.seen += 1;
            t.0.read += u64::from(read);
            t.0.seen_took += took;
        }
        Count::Landed(took) => {
            t.0.landed += 1;
            t.0.landed_took += took;
        }
    }
    if t.1.elapsed() >= Duration::from_secs(10) {
        let a = &t.0;
        println!("stats: falls seen={} read={} footing={}µs landed={} took={}µs", a.seen, a.read, a.seen_took.as_micros(), a.landed, a.landed_took.as_micros());
        *t = (Tallied::default(), Instant::now());
    }
}

/// (`fall.check`) The page's own judgment of a fall (`fallcheck`, the old
/// `fall` line, its place held as the line was): judged without a write
/// and set beside the server's.
pub fn page_check(db: &Db<Arena>, falls: &Falls, l: Landing, t: u64) {
    let sum = db.read(|r| crate::fall::judge_at(r, &l, t)).ok().and_then(Result::ok).map(|j| Summary::of(&j));
    for line in falls.check(true, t, l, sum) {
        println!("{line}");
    }
}

struct Entry {
    db: Weak<Db<Arena>>,
    falls: Arc<Falls>,
}

/// The falls of durable store `db`: made with it the first time it is
/// asked for, kept while `db` is open (as `motion::of`).
pub fn of(db: &Arc<Db<Arena>>) -> Arc<Falls> {
    static ALL: OnceLock<Mutex<Vec<Entry>>> = OnceLock::new();
    let mut all = ALL.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|e| e.db.strong_count() > 0);
    if let Some(e) = all.iter().find(|e| std::ptr::eq(e.db.as_ptr(), Arc::as_ptr(db))) {
        return e.falls.clone();
    }
    let falls = Arc::new(Falls::default());
    all.push(Entry { db: Arc::downgrade(db), falls: falls.clone() });
    falls
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::CLONE;
    use crate::fall;

    fn arena() -> Db<Arena> {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    const K: Knobs = Knobs { air_mm: 60, step_mm: 300, push_ms: 400, check: false, gravity_mm_s2: 27_500 };

    #[test]
    fn the_rule_is_the_pages() {
        // a jump on flat ground: up 1.2 m and down
        let mut s = Air::default();
        assert_eq!(step(&mut s, 0, true, false), None);
        assert_eq!(step(&mut s, 400, false, false), None);
        assert_eq!(step(&mut s, 1200, false, false), None);
        assert_eq!(step(&mut s, 500, false, false), None);
        assert_eq!(step(&mut s, 0, true, false), Some((1200, false)));
        // off a ledge 3 m up, a shove as it went
        assert_eq!(step(&mut s, 3000, true, true), None);
        assert_eq!(step(&mut s, 2800, false, false), None);
        assert_eq!(step(&mut s, 0, true, false), Some((3000, true)));
    }

    #[test]
    fn a_body_seen_is_landed_once_past_a_step_on_its_feet_when_standing() {
        let f = Falls::default();
        let p = |y: i32| Pose::rest([0, y, 0], 0);
        assert!(f.see(&K, CLONE, 0, &p(3000), Some(3000)).landing.is_none());
        let s = f.see(&K, CLONE, 33, &p(2900), None);
        assert!(s.air && s.top_mm == 3000);
        assert!(f.in_air(CLONE));
        let s = f.see(&K, CLONE, 400, &p(0), Some(0));
        let l = s.landing.expect("a landing");
        assert_eq!((l.top_mm, l.feet, s.air, s.top_mm), (3000, true, false, 0));
        // a step down is no fall
        f.see(&K, CLONE, 500, &p(0), Some(0));
        f.see(&K, CLONE, 533, &p(-50), None);
        assert!(f.see(&K, CLONE, 566, &p(-300), Some(-300)).landing.is_none());
        // kneeling: not on its feet; shoved: not on its feet
        f.posture(CLONE, crate::bodies::KNEELING);
        f.see(&K, CLONE, 600, &p(2000), None);
        assert!(!f.see(&K, CLONE, 900, &p(-300), Some(-300)).landing.unwrap().feet);
        f.posture(CLONE, 0);
        f.shoved(CLONE, 950);
        f.see(&K, CLONE, 1000, &p(2000), None);
        assert!(!f.see(&K, CLONE, 1300, &p(-300), Some(-300)).landing.unwrap().feet);
        // limp: its ragdoll lands for it
        f.posture(CLONE, crate::down::LIMP);
        f.see(&K, CLONE, 2000, &p(2000), None);
        assert!(f.see(&K, CLONE, 2300, &p(-300), Some(-300)).landing.is_none());
        // left on its feet, limp before the pose that lands it came (its
        // page played the blow at once): still landed, on its feet
        f.posture(CLONE, 0);
        f.see(&K, CLONE, 2400, &p(2000), None);
        f.posture(CLONE, crate::down::LIMP);
        assert!(f.see(&K, CLONE, 2500, &p(1000), None).air);
        assert!(f.see(&K, CLONE, 2700, &p(-300), Some(-300)).landing.unwrap().feet);
        // forgotten (put elsewhere): taken whole
        f.posture(CLONE, 0);
        f.see(&K, CLONE, 3000, &p(2000), None);
        f.forget(CLONE);
        assert!(f.see(&K, CLONE, 3033, &p(-300), Some(-300)).landing.is_none());
    }

    #[test]
    fn poses_that_jump_about_make_no_run_of_falls_from_on_high() {
        // (live, 2026-12-15: a body struck by ~20 landings at full force
        // in 3 s) poses 8 m up and on the floor, one after the other
        let f = Falls::default();
        let p = |y: i32| Pose::rest([0, y, 0], 0);
        let mut worst = 0;
        for i in 0..90u64 {
            let (y, foot) = if i % 2 == 0 { (0, Some(0)) } else { (8000, None) };
            if let Some(l) = f.see(&K, CLONE, i * 33, &p(y), foot).landing {
                worst = worst.max(l.top_mm);
            }
        }
        assert!(worst <= 700, "a fall from {worst} mm in 66 ms");
        // a real fall from 8 m (Move's gravity: 0.76 s) is all there
        f.see(&K, CLONE, 10_000, &p(8000), Some(8000));
        f.see(&K, CLONE, 10_033, &p(7990), None);
        let l = f.see(&K, CLONE, 10_800, &p(0), Some(0)).landing.expect("a landing");
        assert_eq!(l.top_mm, 8000);
    }

    /// A body walked as Move walks it (60 frames a second, its hull on the
    /// highest top under it, a step down taken in stride, else a fall at
    /// Move's 27.5 m/s²), from `from` along `way` (mm/s, level) for `secs`.
    /// Each frame its feet and whether the page's tracker counted it on
    /// the ground (its feet on the place's top, or in the water).
    fn walk(b: &Built, r: &ArenaRead<'_>, from: [i32; 3], way: [f64; 2], secs: f64, jump_at: Option<f64>) -> Vec<(u64, [i32; 3], bool)> {
        let mut jump_at = jump_at;
        let dt = 1.0 / 60.0;
        let (mut x, mut y, mut z, mut vy) = (f64::from(from[0]), f64::from(from[1]), f64::from(from[2]), 0.0f64);
        let mut on = true;
        let mut out = Vec::new();
        for i in 0..(secs * 60.0) as u64 {
            x += way[0] * dt;
            z += way[1] * dt;
            let p = [x.round() as i32, y.round() as i32, z.round() as i32];
            let g = f64::from(under_hull(b, p));
            let level = crate::water::level_at(r, p[0], p[2], 0).unwrap().map(f64::from);
            // (a jump, Move's 1.2 m)
            if on && jump_at.is_some_and(|j| i as f64 / 60.0 >= j) {
                jump_at = None;
                (on, vy) = (false, (2.0f64 * 27_500.0 * 1_200.0).sqrt());
                y += vy * dt;
            } else if on && y - g <= 300.0 {
                y = g;
            } else {
                on = false;
                vy -= 27_500.0 * dt;
                y += vy * dt;
                if y <= g {
                    (y, vy, on) = (g, 0.0, true);
                }
            }
            // the page swims once its feet are under the water's level
            let swim = level.is_some_and(|l| y <= l);
            if swim && !on {
                vy = vy.max(-500.0);
            }
            out.push((i * 1000 / 60, [x.round() as i32, y.round() as i32, z.round() as i32], on || swim));
        }
        out
    }

    /// The page's landings (every frame, its tracker) and the server's
    /// (every other frame, its footing), each judged on a fresh arena:
    /// (landing, summary) pairs, page's then server's.
    #[allow(clippy::type_complexity)]
    fn both(db0: &Db<Arena>, path: &[(u64, [i32; 3], bool)], b: &Built) -> (Vec<(Landing, Summary)>, Vec<(Landing, Summary)>) {
        let db = db0;
        let mut page = Vec::new();
        let mut s = Air::default();
        for (i, (_, p, on)) in path.iter().enumerate() {
            if i == 0 {
                s.ground_y = p[1];
                continue;
            }
            if let Some((top, pushed)) = step(&mut s, p[1], *on, false)
                && top - p[1] > K.step_mm
            {
                page.push(Landing { body: CLONE, top_mm: top, feet: !pushed, pose: Pose::rest(*p, 0), at: None, seen: false });
            }
        }
        let f = Falls::default();
        let mut server = Vec::new();
        for (t, p, _) in path.iter().step_by(2) {
            let foot = db.read(|r| footing(Some(r), b, *p, *t, K.air_mm)).unwrap();
            if let Some(l) = f.see(&K, CLONE, *t, &Pose::rest(*p, 0), foot).landing {
                server.push(l);
            }
        }
        let judge = |ls: Vec<Landing>| -> Vec<(Landing, Summary)> {
            ls.into_iter()
                .map(|l| {
                    let j = db.read(|r| fall::judge_in(r, &l, 0, b)).unwrap().unwrap();
                    (l, Summary::of(&j))
                })
                .collect()
        };
        (judge(page), judge(server))
    }

    fn compare(db: &Db<Arena>, name: &str, path: &[(u64, [i32; 3], bool)], b: &Built) -> (Vec<(Landing, Summary)>, Vec<(Landing, Summary)>) {
        let (page, server) = both(db, path, b);
        for (i, ((pl, ps), (sl, ss))) in page.iter().zip(&server).enumerate() {
            eprintln!(
                "{name} #{i}: page top {} at {:?} {ps:?} | server top {} at {:?} {ss:?}",
                pl.top_mm, pl.pose.pos_mm, sl.top_mm, sl.pose.pos_mm
            );
        }
        assert_eq!(page.len(), server.len(), "{name}: the same falls: page {page:?} server {server:?}");
        (page, server)
    }

    fn here(name: &str) -> crate::place::Here {
        crate::place::Here::set(crate::place::index_of(name).unwrap())
    }

    /// The same falls, the same judgment: drop, feet, momentum, spikes.
    fn same(name: &str, from: [i32; 3], way: [f64; 2], secs: f64, falls: usize) -> Vec<(Summary, Summary)> {
        same_in(&arena(), name, from, way, secs, None, falls)
    }

    #[allow(clippy::too_many_arguments)]
    fn same_in(db: &Db<Arena>, name: &str, from: [i32; 3], way: [f64; 2], secs: f64, jump_at: Option<f64>, falls: usize) -> Vec<(Summary, Summary)> {
        let b = crate::place::get();
        let path = db.read(|r| walk(b, r, from, way, secs, jump_at));
        if std::env::var("FALLS_TRACE").is_ok_and(|v| v == name) {
            for (t, p, on) in &path {
                let foot = db.read(|r| footing(Some(r), b, *p, *t, K.air_mm)).unwrap();
                let lv = db.read(|r| crate::water::level_at(r, p[0], p[2], *t)).unwrap();
                eprintln!("{t} {p:?} page_on={on} foot={foot:?} level={lv:?}");
            }
        }
        let (page, server) = compare(db, name, &path, b);
        assert_eq!(page.len(), falls, "{name}: {falls} falls");
        for ((pl, ps), (sl, ss)) in page.iter().zip(&server) {
            assert!((pl.top_mm - sl.top_mm).abs() <= 25, "{name}: tops {} and {}", pl.top_mm, sl.top_mm);
            assert_eq!((ps.feet, ps.spikes > 0), (ss.feet, ss.spikes > 0), "{name}");
            // the same drop and blow; onto spikes, where the landing is
            // judged (a frame apart at a run, up to 67 mm) picks which
            // spikes are under it and whether `fall::landing_y`'s five
            // points find their tops or the floor between them
            if ps.spikes == 0 {
                assert!(ps.drop_mm.abs_diff(ss.drop_mm) <= 25 && ps.units.abs_diff(ss.units) <= 1 + ps.units.unsigned_abs() / 100, "{name}: {ps:?} {ss:?}");
            }
        }
        page.into_iter().zip(server).map(|((_, a), (_, b))| (a, b)).collect()
    }

    #[test]
    fn the_server_sees_the_falls_the_page_saw() {
        // the field: a jump's worth off the keep's wall top (3 m) onto the
        // floor inside; off the bridge's deck (3 m) beside it; into the
        // ditch's spikes; into the undercroft's spiked pit; into the
        // cistern's water
        let cases: Vec<(&str, [i32; 3], [f64; 2], f64, usize)> = vec![
            ("keep wall", [-2000, 3000, -9700], [0.0, 4000.0], 1.2, 1),
            ("bridge deck", [-1000, 3000, 2200], [0.0, -4000.0], 1.2, 1),
            ("ditch spikes", [-11000, 0, -15000], [0.0, -4000.0], 1.5, 1),
            ("undercroft pit", [-7500, -2800, 4300], [0.0, 4000.0], 1.0, 1),
        ];
        for (name, from, way, secs, n) in cases {
            let r = same(name, from, way, secs, n);
            if name.contains("spikes") || name.contains("pit") {
                assert!(r.iter().all(|(a, b)| a.spikes > 0 && b.spikes > 0), "onto the spikes: {r:?}");
            }
        }
    }

    #[test]
    fn the_server_sees_a_jump_and_a_fall_into_water_as_the_page_did() {
        // a jump on the keep's floor: a landing, the legs take it
        let r = same_in(&arena(), "jump", [0, 0, -4000], [0.0, 0.0], 1.0, Some(0.2), 1);
        assert!(r.iter().all(|(a, b)| a.units == 0 && b.units == 0), "{r:?}");
        // the west ditch flooded to 300 mm under the rim: a jump from the
        // rim into it, the water over its spikes catching some of the drop
        let db = arena();
        let ditch = crate::place::get().plan.basins.iter().position(|w| w.name == "ditch-w").unwrap();
        db.write(|tx| tx.water.upsert(ditch as u32, crate::schema::WaterRow { from_mm: -300, toward_mm: -300, at_ms: 0 })).unwrap();
        let r = same_in(&db, "water", [-11000, 0, -15300], [0.0, -4000.0], 1.5, Some(0.0), 1);
        eprintln!("water: {r:?}");
    }

    #[test]
    fn the_server_sees_the_moat_the_page_saw() {
        let _h = here("hall");
        // off the south walkway's west opening (top 4 m) into the moat,
        // beside the plank across it (hall-floor.txt: x -16.5 to -15.5 m)
        let r = same("moat", [-17300, 4000, -22500], [0.0, -4000.0], 1.6, 1);
        assert!(r.iter().all(|(a, b)| a.spikes > 0 && b.spikes > 0 && a.units_or_spikes() && b.units_or_spikes()), "{r:?}");
    }

    #[test]
    fn the_rings_terraces_are_no_falls() {
        let _h = here("ring");
        // from the wall's band to the middle: three 50 mm steps down
        same("terraces", [0, 0, -11500], [0.0, 4000.0], 3.0, 0);
        same("terraces across", [-11500, 0, 0], [4000.0, 0.0], 5.5, 0);
    }

    impl Summary {
        fn units_or_spikes(&self) -> bool {
            self.units > 0 || self.spikes > 0
        }
    }
}
