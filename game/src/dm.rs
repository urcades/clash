//! Deathmatch, slice 3: the one shared match
//! (`docs/superpowers/specs/2026-12-09-deathmatch-design.md`, sections 3
//! and 7).
//!
//! One store, `{data}/deathmatch`, played in the hall whatever
//! `DUEL_PLACE` chose: every thread that works on it runs with the hall
//! set ([`crate::place::Here`]). A page joins over HTTP first
//! (`/dm/join?who=&name=&body=&form=&kit=`: its browser's id `who`, kept
//! in its storage, its name, and the body and kit it chose) and is given a
//! body id, 1 up to [`MAX_FIGHTERS`]: a fresh body at a free `spawn-N`
//! anchor, or the one it had if it comes back while that still stands.
//! Then its socket (`/ws?dm=<who>`) plays that body: the duel's session,
//! with the duel-only lines refused and every line about a body held to
//! its own ([`acting`]).
//!
//! Each page reports its own body's pose about 30 times a second
//! (`dm-at <pose>`); the server checks the move is possible ([`plausible`]
//! and `place::hold`: speed, walls, rise) and pulls one that is not back
//! (`dm-back <x y z>`), keeps a short history of each body's place, and
//! sends every page every body's latest pose about 30 times a second (the
//! binary kind 7 frame, [`poses_frame`]). A blow's target is looked for
//! where it was up to the attacker's lag ago ([`was_near`], capped by
//! `dm.rewind_ms`); one nowhere near is refused.
//!
//! A page gone: its body stands `dm.leave_ms`, then falls as a corpse
//! where it stands and its id is free. The roster (`dm` text frame, one
//! `<id> <name>` line a body) goes to every page whenever it changes.
//!
//! These are hosting limits and the match's own rules; the game's numbers
//! are tuning knobs (`dm.*`).

use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use fold3::schema::Db;
use kit::ws::{Frame, Outbox};

use crate::bodies::MAX_FIGHTERS;
use crate::pose::{Pose, POSE_INTS};
use crate::schema::{Arena, BodyId};
use crate::strike::{Placement, Request};
use crate::wire::ClientMsg;

/// The place the match plays in.
pub const PLACE: &str = "hall";

/// How often every page is sent every body's pose (about 30 a second).
pub const BEAT: Duration = Duration::from_millis(33);

/// How often each page is pinged for its round trip.
const PING_EVERY: Duration = Duration::from_secs(1);

/// How long a body's places are kept (ms): more than `dm.rewind_ms` may
/// reach back.
const KEEP_MS: u64 = 2_000;

/// How long a body just joined for waits for its page's first socket (a
/// page takes a few seconds to start), before `dm.leave_ms` counts.
pub const FIRST_SOCKET: Duration = Duration::from_secs(30);

/// The longest name kept.
pub const MAX_NAME: usize = 16;

/// What a page is told when every body is taken.
pub const FULL: &str = "dm full: six already fight in the match; try again later";

/// The binary frame kind of every body's pose.
pub const POSES_KIND: u8 = 7;

/// Milliseconds since the Unix epoch.
pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// Whether a reported place `at` (mm, feet) is a move a body can make
/// from `was` (its last accepted place, and when, ms) by `t` (ms): no
/// faster across the ground than `fastest_mm_s`, with `slack_mm` to
/// spare (a report's jitter). Height is not judged here (a fall is free;
/// a rise is `place::hold`'s). With nothing before it, any place is.
pub fn plausible(was: Option<(u64, [i32; 3])>, at: [i32; 3], t: u64, fastest_mm_s: i64, slack_mm: i64) -> bool {
    let Some((t0, p)) = was else { return true };
    // (two reports in one beat: no less than 15 ms between, as Blocks)
    let dt = t.saturating_sub(t0).max(15) as i64;
    let (dx, dz) = (i64::from(at[0] - p[0]), i64::from(at[2] - p[2]));
    let most = fastest_mm_s.saturating_mul(dt) / 1000 + slack_mm;
    dx * dx + dz * dz <= most.saturating_mul(most)
}

/// Whether a body whose places were `seen` (when ms, feet mm; oldest
/// first) was within `slack_mm` of `claimed` at some time from `from` to
/// `to` (ms): any place it was seen at then, or the last one before
/// `from` (where it still was then). With none seen at all, it may have
/// been anywhere.
pub fn was_near(seen: &[(u64, [i32; 3])], claimed: [i32; 3], from: u64, to: u64, slack_mm: i64) -> bool {
    if seen.is_empty() {
        return true;
    }
    let before = seen.iter().rposition(|(t, _)| *t < from);
    let start = before.unwrap_or(0);
    seen[start..].iter().filter(|(t, _)| *t <= to).any(|(_, p)| {
        let d = [0, 1, 2].map(|k| i64::from(claimed[k] - p[k]));
        d[0] * d[0] + d[1] * d[1] + d[2] * d[2] <= slack_mm * slack_mm
    })
}

/// The binary kind 7 frame: kind u8, count u8, then per body: body u8,
/// its pose's report time (ms since the match opened, u32), position
/// x y z (mm, i32), then the yaw, lift, pitch and roll and every dof's
/// angle (i16 each: mrad, mm, mrad, mrad, centidegrees), little-endian.
pub fn poses_frame(poses: &[(BodyId, u32, Pose)]) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + poses.len() * (1 + 4 + 12 + 2 * (POSE_INTS - 3)));
    out.push(POSES_KIND);
    out.push(poses.len().min(255) as u8);
    for (body, t, p) in poses.iter().take(255) {
        out.push(u8::try_from(*body).unwrap_or(0));
        out.extend(t.to_le_bytes());
        for c in p.pos_mm {
            out.extend(c.to_le_bytes());
        }
        let small = |v: i32| (v.clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16).to_le_bytes();
        for v in [p.yaw_mrad, p.lift_mm, p.pitch_mrad, p.roll_mrad] {
            out.extend(small(v));
        }
        for a in p.angles_cdeg {
            out.extend(small(a));
        }
    }
    out
}

/// The body a line acts as, when it names one: its own, for a page of
/// the match (a blow's attacker, a stance's body, what a hand does). A
/// piece's landing names no fighter. `None`: the line names no body of
/// its own.
pub fn acting(msg: &ClientMsg) -> Option<BodyId> {
    use ClientMsg as M;
    Some(match msg {
        M::Strike(req, _) | M::Live(req, _) | M::Flail(req, _, _) | M::Shot(_, req, _) => req.attacker,
        M::Fall(l) if l.at.is_none() => l.body,
        M::Obsidian(b, _) | M::Lab(_, b, _) | M::Suit(b, _) | M::Don(b, _, _) | M::DonAt(b, _, _, _) | M::Figures(b, _) | M::Grow(b, _) => *b,
        M::Stance(b, _) | M::Wet(b, _, _) | M::Heat(b, _, _) | M::Light(b, _) | M::Chill(b, _) | M::Use(b, _) | M::Plate(b, _) => *b,
        M::Swap(b, _, _) | M::Put(b, _, _) | M::Stow(b, _) | M::Draw(b, _) | M::Grip(b, _) | M::Guard(b, _) | M::GuardPress(b) => *b,
        M::Undead(b, _) | M::Kind(b, _) | M::Wrap(b, _) | M::Pick(b, _) | M::Rolls(b, _) | M::Clotting(b, _) | M::PainTo(b, _) => *b,
        M::Surge(b) | M::Grit(b, _) | M::Retch(b) | M::Suffocate(b) | M::Nock(b) | M::LetDown(b) | M::WindUp(b, _) | M::Fetch(b, _) => *b,
        M::Reload(b, _) | M::Pull(b, _, _) | M::PullFrom(b, _, _) | M::WrapAt(b, _, _) | M::PullAt(b, _, _, _) | M::Strap(b, _, _, _) => *b,
        M::Belt(b, _) | M::Hone(b, _) | M::Mend(b, _) | M::Unbelt(b, _, _) | M::Hang(b, _, _) | M::Unhang(b, _, _) | M::Gear(b, _) => *b,
        M::Pack(b, _) | M::Unpack(b, _, _) => *b,
        M::Loose(l) => l.body,
        M::Fire(f) => f.body,
        M::Throw(t) => t.body,
        M::Caught(c) => c.body,
        _ => return None,
    })
}

/// Whether a line is the duel's only, refused in the match: `R`, the
/// choice of body and kit (made at the join), the clone's respawn, the
/// test aid's fighters, the ladder's lines, the blood test aids.
pub fn duel_only(msg: &ClientMsg) -> bool {
    use ClientMsg as M;
    matches!(
        msg,
        M::Reset | M::Choose(..) | M::Kit(_) | M::Spawn(_) | M::Fighter | M::FighterOff(_) | M::Corpse(..)
            | M::Open | M::Points | M::Yield | M::Spared | M::Spend(_) | M::Shut | M::CloneBloodTo(_) | M::BloodTo(_)
    )
}

/// One body's page, and what the match keeps of it.
struct Slot {
    who: String,
    name: String,
    /// Its sockets open now; none: since when (`left`).
    socks: usize,
    left: Option<Instant>,
    /// Its places (report ms, pose), oldest first, `KEEP_MS` of them.
    seen: VecDeque<(u64, Pose)>,
    /// Its last measured round trip (ms).
    rtt: Option<u64>,
    /// Whether a socket has come since it joined.
    came: bool,
}

#[derive(Default)]
struct Inner {
    slots: BTreeMap<BodyId, Slot>,
    /// Every page's socket: (its connection, its body, its outbox).
    outs: Vec<(u64, BodyId, Outbox)>,
    next_conn: u64,
}

/// The one deathmatch: its store and its pages.
pub struct Match {
    db: Arc<Db<Arena>>,
    hall: usize,
    opened_ms: u64,
    inner: Mutex<Inner>,
}

/// A page's seat in the match: its body, and its socket's connection.
pub struct Seat {
    pub m: Arc<Match>,
    pub body: BodyId,
    pub who: String,
    pub conn: u64,
}

impl Drop for Seat {
    fn drop(&mut self) {
        self.m.detach(&self.who, self.conn);
    }
}

/// Whether `who` names a browser: 1 to 32 characters, a-z and 0-9.
pub fn valid_who(who: &str) -> bool {
    crate::arenas::valid_id(who)
}

/// A name as kept: printable, no line breaks, at most `MAX_NAME`
/// characters, trimmed; `None` when nothing is left.
pub fn clean_name(name: &str) -> Option<String> {
    let s: String = name.chars().filter(|c| !c.is_control()).take(MAX_NAME).collect();
    let s = s.trim().to_string();
    (!s.is_empty()).then_some(s)
}

impl Match {
    /// The match's store at `path`, opened (made the first time) in the
    /// hall, and every body left from a run before taken away.
    pub fn open(path: &Path) -> Result<Arc<Match>, String> {
        let hall = crate::place::index_of(PLACE).ok_or("no hall")?;
        let _here = crate::place::Here::set(hall);
        let db = crate::arenas::open_arena(path)?;
        db.write(|tx| {
            for body in crate::bodies::FIGHTERS {
                crate::fighters::unmake(tx, body)?;
            }
            Ok(())
        })
        .map_err(|e| format!("clearing the match's bodies: {e}"))?;
        let db = Arc::new(db);
        let seed = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
        if let Err(e) = crate::weather::ensure(&db, seed) {
            eprintln!("could not draw the match's weather: {e}");
        }
        Ok(Arc::new(Match { db, hall, opened_ms: now_ms(), inner: Mutex::new(Inner::default()) }))
    }

    pub fn db(&self) -> &Arc<Db<Arena>> {
        &self.db
    }

    /// While held, this thread plays in the match's place.
    pub fn here(&self) -> crate::place::Here {
        crate::place::Here::set(self.hall)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn knob(&self, key: &str, default: i64) -> i64 {
        self.db.read(|r| crate::tuning::value_in(r, key)).map_or(default, |v| v / 1000)
    }

    /// A join: `who`'s body (its id and stance), made fresh at a free spawn
    /// in `build` (`form`) and `kit`, or the one it has while that stands
    /// alive. Refused when the match is full or a choice is not one.
    pub fn join(&self, who: &str, name: &str, build: &str, form: u8, kit: u8) -> Result<(BodyId, crate::schema::Stance), String> {
        if !valid_who(who) {
            return Err("a browser's id is 1 to 32 characters, a-z and 0-9".into());
        }
        let name = clean_name(name).unwrap_or_else(|| "someone".into());
        let Some(b) = crate::build::named(build) else { return Err(format!("there is no body {build:?}")) };
        if form > crate::sculpt::FEMALE {
            return Err(format!("there is no form {form}"));
        }
        let b = b.in_form(form);
        let Some(k) = crate::kits::KITS.get(usize::from(kit)).copied() else { return Err(format!("there is no kit {kit}")) };
        let _here = self.here();
        let mut inner = self.lock();
        let had = inner.slots.iter().find(|(_, s)| s.who == who).map(|(id, _)| *id);
        let id = match had {
            Some(id) => id,
            None => (1..=MAX_FIGHTERS).find(|id| !inner.slots.contains_key(id)).ok_or_else(|| FULL.to_string())?,
        };
        let last = had.and_then(|id| inner.slots.get(&id)).and_then(|s| s.seen.back().map(|(_, p)| *p));
        let now = now_ms();
        let seed = now ^ (u64::from(id) << 32);
        let stance = self
            .db
            .write(|tx| {
                let r = tx.read();
                let alive = r.bodies.contains(&id)? && r.deaths.get(&id)?.is_none();
                let stance = r.stance.get(&id)?;
                drop(r);
                if had.is_some() && alive && let Some(s) = stance.clone() {
                    return Ok(s);
                }
                // (dead, or never made: the dead one falls where it lay)
                if tx.read().bodies.contains(&id)? {
                    let at = last.unwrap_or_else(|| stance.as_ref().map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                    crate::fighters::lay_in(tx, id, &at, now)?;
                }
                crate::fighters::make_in(tx, id, &name, &b, &k, seed)
            })
            .map_err(|e| format!("could not make your body: {e}"))?;
        let slot = inner.slots.entry(id).or_insert_with(|| Slot { who: who.to_string(), name: name.clone(), socks: 0, left: None, seen: VecDeque::new(), rtt: None, came: false });
        slot.name = name;
        // (a fresh body, or one come back to: its next report taken whole)
        slot.seen.clear();
        if slot.socks == 0 {
            slot.came = false;
            slot.left = Some(Instant::now());
        }
        Ok((id, stance))
    }

    /// A page's socket for `who`, which joined: its seat, or `None`.
    pub fn attach(self: &Arc<Self>, who: &str, out: Outbox) -> Option<Seat> {
        let mut inner = self.lock();
        let id = inner.slots.iter().find(|(_, s)| s.who == who).map(|(id, _)| *id)?;
        let slot = inner.slots.get_mut(&id)?;
        slot.socks += 1;
        slot.left = None;
        slot.came = true;
        inner.next_conn += 1;
        let conn = inner.next_conn;
        inner.outs.push((conn, id, out));
        println!("dm: {who} plays body {id}");
        let roster = roster_frame(&inner);
        send_all(&mut inner, &roster);
        Some(Seat { m: self.clone(), body: id, who: who.to_string(), conn })
    }

    fn detach(&self, who: &str, conn: u64) {
        let mut inner = self.lock();
        inner.outs.retain(|(c, _, _)| *c != conn);
        println!("dm: a socket of {who} closed");
        if let Some(s) = inner.slots.values_mut().find(|s| s.who == who) {
            s.socks = s.socks.saturating_sub(1);
            if s.socks == 0 {
                s.left = Some(Instant::now());
            }
        }
    }

    /// Body `body`'s page reports its pose at `t` (ms): kept, or `Err` with
    /// the place it is pulled back to.
    pub fn report(&self, body: BodyId, pose: Pose, t: u64) -> Result<(), [i32; 3]> {
        let _here = self.here();
        let fastest = self.knob("dm.move_mm_s", 14_000);
        let slack = self.knob("dm.slack_mm", 1_500);
        let (rise, rise_s) = (self.knob("place.rise_mm", 1_300), self.knob("place.rise_mm_s", 6_000));
        let mut inner = self.lock();
        let Some(slot) = inner.slots.get_mut(&body) else { return Ok(()) };
        let was = slot.seen.back().map(|(t0, p)| (*t0, p.pos_mm));
        if !plausible(was, pose.pos_mm, t, fastest, slack) {
            return Err(was.map_or(pose.pos_mm, |w| w.1));
        }
        // walls and rise: where the place holds it (a step up within
        // reach, a jump; no climbing a wall, no standing in one)
        let held = was.map_or(pose.pos_mm, |(t0, w)| {
            let dt = i64::try_from(t.saturating_sub(t0)).unwrap_or(0);
            let most = i32::try_from(rise.saturating_add(rise_s.saturating_mul(dt) / 1000)).unwrap_or(i32::MAX);
            crate::place::hold(crate::place::get(), pose.pos_mm, Some(w), most)
        });
        let off = [0, 1, 2].map(|k| i64::from(held[k] - pose.pos_mm[k]));
        if off[0] * off[0] + off[1] * off[1] + off[2] * off[2] > 500 * 500 {
            return Err(held);
        }
        slot.seen.push_back((t, pose));
        while slot.seen.front().is_some_and(|(t0, _)| t.saturating_sub(*t0) > KEEP_MS) {
            slot.seen.pop_front();
        }
        Ok(())
    }

    /// A page's round trip measured (its `dm-pong`).
    pub fn pong(&self, body: BodyId, sent_ms: u64) {
        let rtt = now_ms().saturating_sub(sent_ms);
        if rtt < 10_000
            && let Some(s) = self.lock().slots.get_mut(&body)
        {
            s.rtt = Some(rtt);
        }
    }

    /// A blow from `attacker`'s page: refused when a fighter it names was
    /// nowhere near where the page put it, at any time from the attacker's
    /// lag ago (how far behind it draws, `dm.interp_ms`, plus its round
    /// trip, at most `dm.rewind_ms`) until now.
    pub fn check_blow(&self, attacker: BodyId, req: &Request, now: u64) -> Result<(), String> {
        let cap = self.knob("dm.rewind_ms", 450).max(0) as u64;
        let interp = self.knob("dm.interp_ms", 100).max(0) as u64;
        let slack = self.knob("dm.slack_mm", 1_500);
        let inner = self.lock();
        let rtt = inner.slots.get(&attacker).and_then(|s| s.rtt);
        let back = rtt.map_or(cap, |r| (interp + r).min(cap));
        for t in &req.targets {
            let Placement::Posed(p) = &t.at else { continue };
            if t.body == attacker {
                continue;
            }
            let Some(slot) = inner.slots.get(&t.body) else { continue };
            let seen: Vec<(u64, [i32; 3])> = slot.seen.iter().map(|(t, p)| (*t, p.pos_mm)).collect();
            if !was_near(&seen, p.pos_mm, now.saturating_sub(back), now, slack) {
                return Err(format!("body {} was not there", t.body));
            }
        }
        Ok(())
    }

    /// Every pose and the pings out, the leavers laid down, for as long as
    /// the server runs: on a thread of its own, in the match's place.
    pub fn keep(self: &Arc<Self>) {
        let m = self.clone();
        let _here = self.here();
        crate::place::spawn(move || {
            let mut pinged = Instant::now();
            loop {
                std::thread::sleep(BEAT);
                m.beat(pinged.elapsed() >= PING_EVERY);
                if pinged.elapsed() >= PING_EVERY {
                    pinged = Instant::now();
                }
                m.sweep();
            }
        });
    }

    fn beat(&self, ping: bool) {
        let mut inner = self.lock();
        if inner.outs.is_empty() {
            return;
        }
        let poses: Vec<(BodyId, u32, Pose)> = inner
            .slots
            .iter()
            .filter_map(|(id, s)| s.seen.back().map(|(t, p)| (*id, t.saturating_sub(self.opened_ms) as u32, *p)))
            .collect();
        let frame = Frame::Binary(poses_frame(&poses));
        inner.outs.retain(|(_, _, out)| out.send(&frame));
        if ping {
            let line = format!("dm-ping\n{}", now_ms());
            inner.outs.retain(|(_, _, out)| out.text(&line));
        }
    }

    /// Each body whose page has been gone `dm.leave_ms`: laid down where it
    /// stood (dead or alive), its id free.
    fn sweep(&self) {
        let leave = Duration::from_millis(self.knob("dm.leave_ms", 5_000).max(0) as u64);
        let mut inner = self.lock();
        let gone: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.socks == 0 && s.left.is_some_and(|l| l.elapsed() >= if s.came { leave } else { leave.max(FIRST_SOCKET) })).map(|(id, _)| *id).collect();
        if gone.is_empty() {
            return;
        }
        let now = now_ms();
        for id in gone {
            println!("dm: body {id}'s page left; laid down");
            let last = inner.slots.get(&id).and_then(|s| s.seen.back().map(|(_, p)| *p));
            let r = self.db.write(|tx| {
                let r = tx.read();
                if !r.bodies.contains(&id)? {
                    return Ok(());
                }
                let stance = r.stance.get(&id)?;
                drop(r);
                let at = last.unwrap_or_else(|| stance.map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                crate::fighters::lay_in(tx, id, &at, now)
            });
            if let Err(e) = r {
                eprintln!("could not lay body {id} down: {e}");
            }
            inner.slots.remove(&id);
        }
        let roster = roster_frame(&inner);
        send_all(&mut inner, &roster);
    }

    /// The roster frame now.
    pub fn roster(&self) -> String {
        roster_frame(&self.lock())
    }
}

/// `dm`: one `<id> <name>` line per body in the match.
fn roster_frame(inner: &Inner) -> String {
    let mut out = String::from("dm\n");
    for (id, s) in &inner.slots {
        out.push_str(&format!("{id} {}\n", s.name));
    }
    out
}

fn send_all(inner: &mut Inner, text: &str) {
    inner.outs.retain(|(_, _, out)| out.text(text));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_move_faster_than_a_body_runs_is_refused() {
        let was = Some((1_000, [0, 0, 0]));
        // a dash: 12.5 m/s for a beat of 33 ms is 413 mm
        assert!(plausible(was, [413, 0, 0], 1_033, 14_000, 1_500));
        // the slack covers a late report, not a jump across the hall
        assert!(plausible(was, [1_900, 0, 0], 1_033, 14_000, 1_500));
        assert!(!plausible(was, [2_000, 0, 0], 1_033, 14_000, 1_500));
        assert!(!plausible(was, [0, 0, 8_000], 1_100, 14_000, 1_500));
        // a second later it may be 15.5 m away, and no further
        assert!(plausible(was, [15_000, 0, 0], 2_000, 14_000, 1_500));
        assert!(!plausible(was, [16_000, 0, 0], 2_000, 14_000, 1_500));
        // a fall is not judged here (height)
        assert!(plausible(was, [0, -8_000, 0], 1_033, 14_000, 1_500));
        // the first report is taken whole
        assert!(plausible(None, [30_000, 0, 0], 5, 14_000, 1_500));
    }

    #[test]
    fn a_blow_finds_its_target_only_where_it_was_within_the_lag() {
        // it walked from x 0 to x 4 m over 400 ms
        let seen: Vec<(u64, [i32; 3])> = (0..=4).map(|i| (1_000 + 100 * i, [1_000 * i as i32, 0, 0])).collect();
        // seen where it is now, or 200 ms ago, by a page 300 ms behind
        assert!(was_near(&seen, [4_000, 0, 0], 1_100, 1_400, 500));
        assert!(was_near(&seen, [2_100, 0, 0], 1_100, 1_400, 500));
        // where it stood before the window began, still standing there then
        assert!(was_near(&seen, [1_000, 0, 0], 1_150, 1_400, 500));
        // where it was 400 ms ago, by a page whose lag is 100 ms: no
        assert!(!was_near(&seen, [0, 0, 0], 1_300, 1_400, 500));
        // nowhere it has been
        assert!(!was_near(&seen, [2_000, 0, 3_000], 900, 1_400, 500));
        // never seen: anywhere
        assert!(was_near(&[], [9_000, 0, 0], 0, 10, 500));
    }

    #[test]
    fn the_poses_frame_carries_each_body() {
        let mut p = Pose::rest([1_500, -400, 23_000], 3_000);
        p.angles_cdeg[0] = -9_000;
        let f = poses_frame(&[(3, 77, p)]);
        assert_eq!((f[0], f[1], f[2]), (POSES_KIND, 1, 3));
        assert_eq!(f.len(), 2 + 1 + 4 + 12 + 2 * (POSE_INTS - 3));
        assert_eq!(u32::from_le_bytes(f[3..7].try_into().unwrap()), 77);
        assert_eq!(i32::from_le_bytes(f[11..15].try_into().unwrap()), -400);
        assert_eq!(i16::from_le_bytes(f[19..21].try_into().unwrap()), 3_000);
        assert_eq!(i16::from_le_bytes(f[27..29].try_into().unwrap()), -9_000);
    }
}
