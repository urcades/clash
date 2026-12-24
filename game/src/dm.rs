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
//! where it was when the attacker saw it (rules as data, slice 3: the
//! motion store's poses from the attacker's lag ago until now,
//! [`passed_near`], [`Match::check_blow`]); one nowhere near is refused.
//!
//! A page gone: its body stands `dm.leave_ms`, then falls as a corpse
//! where it stands and its id is free. The roster (`dm` text frame, one
//! `<id> <name>` line a body) goes to every page whenever it changes.
//!
//! (Rules as data, slice 5) The match lives in its store: `dm_match`
//! (when it began, when its end began), `dm_seats` (who plays which body),
//! `dm_players` and `dm_deaths` (every death: who, killer, with what,
//! where, when), and the views over them (`dm_kills`, `dm_died`,
//! `dm_lives`, the ordered `dm_board`) that the scoreboard and the kill
//! feed read. A restart carries the match on: the same scores and clock,
//! and each page's socket finds its own body again when it reconnects
//! ([`Match::open`]). Only what is about connections stays in memory.
//!
//! These are hosting limits and the match's own rules; the game's numbers
//! are tuning knobs (`dm.*`).

use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use fold3::schema::Db;
use kit::ws::Outbox;

use crate::bodies::MAX_FIGHTERS;
use crate::pose::{Pose, POSE_INTS};
use crate::schema::{Arena, BodyId, Cause, Death, DmDeath, DmMatch, DmSeat, Harm, Holder, ItemId, ItemRow};
use crate::strike::{Placement, Request};
use crate::wire::ClientMsg;

/// The place the match plays in.
pub const PLACE: &str = "hall";
/// (Shellshock) The guns-only match's place: the yard.
pub const GUNS_PLACE: &str = "yard";
/// (The Tower's world, 2026-12-19) The melee match's second floor, the
/// Mausoleum: a match of its own, taken in turn with the hall's ([`Floors`]).
pub const CRYPT_PLACE: &str = "crypt";

/// How often the match's own work runs (about 30 a second): the leavers,
/// the referee, the bots.
pub const BEAT: Duration = Duration::from_millis(33);

/// How often every page is sent the poses that came since the last
/// (about 60 a second): a pose waits at most this long here, so the pages
/// see each other about 8 ms sooner on average and need less buffer to
/// draw them smoothly. Only new poses go, so it costs no more than one
/// frame a [`BEAT`] did; all of them go once a [`PING_EVERY`] (a page
/// that has just come, a body whose page went quiet).
pub const POSE_BEAT: Duration = Duration::from_millis(16);

/// How often each page is pinged for its round trip.
const PING_EVERY: Duration = Duration::from_secs(1);

/// How long a body's places are kept (ms): more than `dm.rewind_ms` may
/// reach back.
const KEEP_MS: u64 = 2_000;

/// (Solid bodies, slice 2) How long after a shove its body's moves may be
/// faster by its speed (ms): longer than a shove takes to stop on sure
/// footing (a few m/s lost at `push.drag_mm_s2`), with the round trip.
const SHOVE_MS: u64 = 3_000;

/// How long a body just joined for waits for its page's first socket (a
/// page takes a few seconds to start), before `dm.leave_ms` counts.
pub const FIRST_SOCKET: Duration = Duration::from_secs(30);

/// The longest name kept.
pub const MAX_NAME: usize = 16;

/// What a page is told when every body is taken.
pub const FULL: &str = "dm full: six already fight in the match; try again later";

/// (Slice 4) What a page is told while a bot makes room for it.
pub const WAIT: &str = "dm wait: a bot is leaving its place for you";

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

/// (Rules as data, slice 3) Whether a body whose poses were `poses` (the
/// motion store's: server ms, oldest first) passed within `slack_mm` of
/// `claimed` (feet, mm) at some time from `from` to `to` (ms): its path
/// then, straight between its poses as [`crate::motion::at_time`] draws it
/// (held at its first and last), the nearest point of each stretch. With
/// none at all, it may have been anywhere.
pub fn passed_near(poses: &[(u64, crate::motion::Moved)], claimed: [i32; 3], from: u64, to: u64, slack_mm: i64) -> bool {
    let (Some(first), Some(last)) = (crate::motion::at_time(poses, from), crate::motion::at_time(poses, to.max(from))) else {
        return true;
    };
    let mut path = Vec::with_capacity(poses.len() + 2);
    path.push(first.pos_mm);
    path.extend(poses.iter().filter(|(t, _)| *t > from && *t < to).map(|(_, p)| p.pos_mm));
    path.push(last.pos_mm);
    let c = claimed.map(f64::from);
    let most = (slack_mm.max(0) as f64).powi(2);
    let near = |a: [i32; 3], b: [i32; 3]| {
        let (a, b) = (a.map(f64::from), b.map(f64::from));
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let len = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
        let u = if len > 0.0 { ((ac[0] * ab[0] + ac[1] * ab[1] + ac[2] * ab[2]) / len).clamp(0.0, 1.0) } else { 0.0 };
        let d = [ac[0] - u * ab[0], ac[1] - u * ab[1], ac[2] - u * ab[2]];
        d[0] * d[0] + d[1] * d[1] + d[2] * d[2] <= most
    };
    path.windows(2).any(|w| near(w[0], w[1]))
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
        M::Stance(b, _) | M::Poise(b, _) | M::Wet(b, _, _) | M::Heat(b, _, _) | M::Light(b, _) | M::Chill(b, _) | M::Use(b, _) | M::Plate(b, _) => *b,
        M::Swap(b, _, _) | M::Put(b, _, _) | M::Stow(b, _) | M::Draw(b, _) | M::Grip(b, _) | M::Pass(b, _) | M::Guard(b, _) | M::GuardPress(b) => *b,
        M::Undead(b, _) | M::Kind(b, _) | M::Wrap(b, _) | M::Pick(b, _) | M::Rolls(b, _) | M::Clotting(b, _) | M::PainTo(b, _) => *b,
        M::Surge(b) | M::Grit(b, _) | M::Retch(b) | M::Suffocate(b) | M::Nock(b) | M::LetDown(b) | M::WindUp(b, _) | M::Fetch(b, _) => *b,
        M::Reload(b, _, _) | M::Pull(b, _, _) | M::PullFrom(b, _, _) | M::WrapAt(b, _, _) | M::PullAt(b, _, _, _) | M::Strap(b, _, _, _) => *b,
        M::Belt(b, _) | M::Hone(b, _) | M::Mend(b, _) | M::Unbelt(b, _, _) | M::Hang(b, _, _) | M::Unhang(b, _, _) | M::Gear(b, _) => *b,
        M::Pack(b, _) | M::Unpack(b, _, _) | M::Pocket(b, _) | M::Unpocket(b, _, _) | M::Stash(b, _) | M::Buy(b, _) | M::Board(b, _) | M::Deliver(b) | M::Look(b, _) | M::Outfit(b, _) | M::GiveIn(b) | M::Prime(b) | M::CookOff(b) => *b,
        M::Lob(b, _, _, _, _, _) => *b,
        M::Grab(b, _, _, _) | M::LetGo(b, _) | M::Struggle(b) | M::Wrestle(b, _, _, _) => *b,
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
        M::Reset | M::Choose(..) | M::Kit(_) | M::Spawn(_) | M::Fighter | M::Town(_) | M::FighterOff(_) | M::Corpse(..)
            | M::Open | M::Points | M::Yield | M::Spared | M::Spend(_) | M::Shut | M::CloneBloodTo(_) | M::BloodTo(_)
    )
}

/// (Slice 5) Who gets the kill of `dead`, which died `death` with `harms`
/// done to it in its life: the last other fighter to hurt it within
/// `credit_ms` of its death (a shove into the moat, a fall, spikes or a
/// blow after theirs); else, for a death its wounds ran to (bled out, its
/// lungs or the cord in its neck gone), the maker of its worst wound, or
/// the last other fighter to hurt it at all. Nobody for the rest: a fall,
/// the moat, drowning with no one's blow in the time.
pub fn credit(dead: BodyId, death: &Death, harms: &[Harm], credit_ms: u64) -> Option<BodyId> {
    let other = |b: BodyId| b != dead && crate::bodies::is_fighter(b);
    let last = |within: bool| {
        harms
            .iter()
            .filter(|h| other(h.by) && (!within || h.at_ms.saturating_add(credit_ms) >= death.at_ms))
            .max_by_key(|h| h.at_ms)
            .map(|h| h.by)
    };
    // (crippling: a body that turned its weapon on itself is the kill of
    // whoever last hurt it, however long ago)
    if death.attacker == dead {
        return last(false);
    }
    // (the killing blow itself, should the life's harms be full)
    if matches!(death.cause, Cause::Head | Cause::Brain | Cause::Heart | Cause::Halved) && other(death.attacker) {
        return Some(death.attacker);
    }
    if let Some(by) = last(true) {
        return Some(by);
    }
    match death.cause {
        Cause::Bled if other(death.attacker) => Some(death.attacker),
        Cause::Bled => last(false),
        Cause::Suffocated if death.how == crate::harms::HOW_STRANGLED && other(death.attacker) => Some(death.attacker),
        Cause::Suffocated if matches!(death.how, crate::harms::HOW_LUNGS | crate::harms::HOW_CORD) => last(false),
        _ => None,
    }
}

/// (Crippling) Whoever else last hurt `dead` in its life, however long ago.
pub fn last_hurt(dead: BodyId, harms: &[Harm]) -> Option<BodyId> {
    harms.iter().filter(|h| h.by != dead && crate::bodies::is_fighter(h.by)).max_by_key(|h| h.at_ms).map(|h| h.by)
}

/// (Slice 5) The log's line for a death: `dead`'s name, the killer's
/// name when one is credited, and what was last done to it (the cause of
/// its last harm, `harms::*`).
pub fn death_line(dead: &str, killer: Option<&str>, death: &Death, last: Option<u8>) -> String {
    use crate::harms as h;
    if let Some(k) = killer {
        return if last == Some(h::SPIKES) { format!("{dead} was sent into the moat by {k}") } else { format!("{dead} was killed by {k}") };
    }
    let how = match (death.cause, last) {
        (_, Some(h::SPIKES)) => "fell into the moat",
        (Cause::Suffocated, _) if death.how == h::HOW_DROWNED => "drowned",
        (Cause::Suffocated, _) if death.how == h::HOW_SMOKE => "choked on smoke",
        (Cause::Bled, _) => "bled out",
        (_, Some(h::FALL)) => "fell to their death",
        (_, Some(h::FIRE)) => "burned to death",
        _ => "died",
    };
    format!("{dead} {how}")
}

/// (Crippling) A death's shape for the log: what killed (`cause` and the
/// part a bled death names), how long the body lived and how long from its
/// first blow to its death, and each blow's part in order (`^` after a part
/// whose blow freed it). Kill times are read from these lines.
fn anatomy_line(id: BodyId, death: &Death, harms: &[Harm], life_ms: u64) -> String {
    let name = |p: crate::schema::PartIx| crate::anatomy::PARTS.get(usize::from(p)).map_or("-", |p| p.id);
    let cause = match death.cause {
        Cause::Head => "head",
        Cause::Brain => "brain",
        Cause::Heart => "heart",
        Cause::Bled => "bled",
        Cause::Halved => "halved",
        Cause::Suffocated => "suffocated",
    };
    let blows: Vec<&Harm> = harms.iter().filter(|h| h.cause == crate::harms::BLOW).collect();
    let first = blows.iter().map(|h| h.at_ms).min();
    let hit_to_death = first.map_or(-1, |t| death.at_ms as i64 - t as i64);
    let parts: Vec<String> = blows.iter().map(|h| format!("{}{}", name(h.part), if h.severed != 0 { "^" } else { "" })).collect();
    format!(
        "anatomy {id} {cause} part={} weapon={} life_ms={life_ms} hit_to_death_ms={hit_to_death} blows={} [{}]",
        if death.part == crate::schema::NO_PART { "-" } else { name(death.part) },
        death.weapon,
        blows.len(),
        parts.join(" ")
    )
}

/// (Slice 5) How near a body counts toward a spawn's danger (mm), and the
/// rest of the spawn choice's scale (after Blocks' `spawns::pick`).
/// (Rules as data, slice 6: a death's reach, `DEATH_NEAR_MM`, is its
/// heat's; the 20 s a death counted fully became the heat's cooling.)
const NEAR_MM: i64 = 20_000;
/// (Shellshock) A body's reach over the spawns in the guns-only match:
/// guns reach across the yard, so a spawn 20 m from one is no refuge;
/// and nearness weighs twice a melee spawn's (mm a point), so a spawn
/// half the yard away in sight is safer than one 23 m off behind a wall.
const GUN_NEAR_MM: i64 = 50_000;
const GUN_NEAR_PER: i64 = 50;
/// (Shellshock) A spawn this high (feet, mm) is up the keep. The wheel's
/// middle is near everyone, so by the scores alone hardly anyone is put
/// there: one spawn in `KEEP_ONE_IN` is drawn among the keep's own instead.
const KEEP_UP_MM: i32 = 8_000;
const KEEP_ONE_IN: u64 = 3;
const DEATH_NEAR_MM: i64 = 12_000;
const SEEN: i64 = 400;
const SLACK: i64 = 60;
const FEW: usize = 3;

fn dist(a: [i32; 3], b: [i32; 3]) -> i64 {
    let d = [0, 1, 2].map(|k| i64::from(a[k] - b[k]));
    ((d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) as f64).sqrt() as i64
}

/// (Slice 5) Each spawn's danger (lower is safer) and whether it may be
/// chosen: the living near it (more when they see it), and its `heat`
/// (rules as data, slice 6: the fighting and dying near it lately, in
/// the motion store; it was the places bodies died in the last 20 s);
/// none chosen within 2 m of one standing.
pub fn spawn_scores(spawns: &[[i32; 4]], living: &[[i32; 3]], heat: &[i64], near: (i64, i64), sees: impl Fn([i32; 3], [i32; 3]) -> bool) -> Vec<(i64, bool)> {
    spawns
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let at = [s[0], s[1], s[2]];
            let mut score = heat.get(i).copied().unwrap_or(0);
            let mut ok = true;
            for p in living {
                let d = dist(at, *p);
                ok &= (i64::from(p[0] - at[0])).pow(2) + (i64::from(p[2] - at[2])).pow(2) > 2_000 * 2_000;
                score += (near.0 - d).max(0) / near.1;
                if sees(at, *p) {
                    score += SEEN;
                }
            }
            (score, ok)
        })
        .collect()
}

/// (Slice 5) One of `scored` to spawn at (its index): never one that may
/// not be, never the most dangerous while a safer one exists; of the rest
/// the safest within `SLACK` of the best (at least `FEW`), drawn by `roll`.
pub fn pick_spawn(scored: &[(i64, bool)], roll: u64) -> Option<usize> {
    let ok: Vec<usize> = (0..scored.len()).filter(|i| scored[*i].1).collect();
    let pool0 = if ok.is_empty() { (0..scored.len()).collect() } else { ok };
    let max = pool0.iter().map(|i| scored[*i].0).max()?;
    let safer: Vec<usize> = pool0.iter().copied().filter(|i| scored[*i].0 < max).collect();
    let mut pool = if safer.is_empty() { pool0 } else { safer };
    pool.sort_by_key(|i| (scored[*i].0, *i));
    let best = scored[pool[0]].0;
    let within = pool.iter().filter(|i| scored[**i].0 <= best + SLACK).count();
    pool.truncate(within.max(FEW.min(pool.len())));
    Some(pool[(roll % pool.len() as u64) as usize])
}

/// (Slice 5) Whether an eye at `a` sees a head at `b` (feet mm, eyes 1.6 m
/// up) across the place: no solid block on the line between.
fn sees(a: [i32; 3], b: [i32; 3]) -> bool {
    let plan = crate::place::get();
    let (a, b) = ([a[0], a[1] + 1_600, a[2]], [b[0], b[1] + 1_600, b[2]]);
    let n = (dist(a, b) / 300).max(1);
    (1..n).all(|i| {
        let p = [0, 1, 2].map(|k| a[k] + ((i64::from(b[k] - a[k]) * i) / n) as i32);
        !plan.solid(p)
    })
}

/// (Rules as data, slice 6) The place's spawn points: each one's number
/// (`spawn-<n>`) and feet. (Shellshock) In the guns-only match, its own
/// (`gun-spawn-<n>`: the gallery round the wheel, the cloister's deck and
/// three storeys of the keep).
fn spawn_points(guns: bool) -> Vec<(u16, [i32; 3])> {
    spawn_anchors(guns).into_iter().zip(1..).map(|(a, n)| (n, [a[0], a[1], a[2]])).collect()
}

/// The place's spawn anchors (feet, yaw), in order: `spawn-<n>`, or
/// (Shellshock) `gun-spawn-<n>` in the guns-only match while the place
/// has them.
fn spawn_anchors(guns: bool) -> Vec<[i32; 4]> {
    let plan = crate::place::get();
    let named = |prefix: &str| -> Vec<[i32; 4]> { (1..=99).map_while(|n| plan.anchor(&format!("{prefix}-{n}"))).collect() };
    let gun = if guns { named("gun-spawn") } else { Vec::new() };
    if gun.is_empty() { named("spawn") } else { gun }
}

fn splitmix(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// (Slice 4) The most bots in a match: "Bot 1" to "Bot 15".
pub const BOTS: u8 = 15;
pub(crate) const DEFAULT_BOTS: i64 = 3;
/// (16 fighters, Ed 2026-12-21) The seats a match offers by default
/// (`dm.seats`, 2 up to `MAX_FIGHTERS`): humans and bots share them.
pub(crate) const DEFAULT_SEATS: i64 = 6;
const BOT_REFILL_DELAY: Duration = Duration::from_secs(3);

/// (Slice 4) The host's body id in the outboxes: the bots' helper's socket,
/// which plays every bot body.
const HOST: BodyId = 0;

/// (Slice 4) The `who` of bot `n` (1 to [`BOTS`]), kept for its tally.
pub fn bot_who(n: u8) -> String {
    format!("bot{n}")
}
/// (Slice 4) Whether `who` is a bot's (a page may not join as one).
pub fn is_bot_who(who: &str) -> bool {
    who.strip_prefix("bot").is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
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
    /// (Slice 5) What it chose at the join (a respawn's body and kit).
    build: String,
    form: u8,
    kit: u8,
    /// When its body's life began (ms), and when it died (the death row's
    /// time, once seen) and is due back (ms).
    life_ms: u64,
    dead: Option<u64>,
    back_ms: Option<u64>,
    /// The last connection made before its body was made anew: a page's
    /// socket up to it played the body before, and what it says is not
    /// heard ([`Match::stale`]) until it loads again or answers for the
    /// new one ([`Match::anew_heard`]).
    made_conn: u64,
    /// (Solid bodies, slice 2) Its last shove: when (ms), and the speed
    /// (mm/s) of the shoves since then summed, which the move check allows
    /// on top of a run for `SHOVE_MS`.
    shoved: Option<(u64, i64)>,
    /// (Solid bodies, slice 4) Its feet as its page last said
    /// ([`crate::push::Poise`]): the blows of other pages judge its balance
    /// by it.
    poise: crate::push::Poise,
    /// (Slice 4) Its bot's number (1 to [`BOTS`]) when it is a bot, played
    /// by the helper's socket; and whether it leaves at its next death (a
    /// human wants its seat).
    bot: Option<u8>,
    leaving: bool,
    /// (Crippling) Whether its body gave in this life (`give_in`): its
    /// death is the kill of whoever last hurt it, and says so.
    gave_in: bool,
    /// (Shellshock) The armour a human chose at its join, worn each life
    /// in place of its kit's suit (not kept over a restart).
    outfit: Outfit,
}

impl Slot {
    /// A seat's slot as the store keeps it, with no socket yet.
    fn of(seat: &DmSeat) -> Slot {
        Slot {
            who: seat.who.clone(),
            name: seat.name.clone(),
            socks: 0,
            left: None,
            seen: VecDeque::new(),
            rtt: None,
            came: false,
            build: seat.build.clone(),
            form: seat.form,
            kit: seat.kit,
            life_ms: seat.life_ms,
            dead: seat.dead_ms,
            back_ms: seat.back_ms,
            made_conn: 0,
            shoved: None,
            poise: crate::push::Poise::default(),
            bot: (seat.bot != 0).then_some(seat.bot),
            leaving: false,
            gave_in: false,
            outfit: None,
        }
    }

    /// (Rules as data, slice 5) Its `dm_seats` row.
    fn seat(&self) -> DmSeat {
        DmSeat {
            who: self.who.clone(),
            name: self.name.clone(),
            build: self.build.clone(),
            form: self.form,
            kit: self.kit,
            bot: self.bot.unwrap_or(0),
            life_ms: self.life_ms,
            dead_ms: self.dead,
            back_ms: self.back_ms,
        }
    }
}

/// (Slice 5) A browser's tally in this match, kept by its `who` (one that
/// leaves and comes back keeps it): its name, kills, deaths, longest life
/// (ms) and most grown in a life (the tallies' sum, millionths).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Score {
    pub name: String,
    pub kills: u32,
    pub deaths: u32,
    pub longest_ms: u64,
    pub grown_ppm: i64,
}

#[derive(Default)]
struct Inner {
    slots: BTreeMap<BodyId, Slot>,
    /// Every page's socket: (its connection, its body, its outbox).
    outs: Vec<(u64, BodyId, Outbox)>,
    /// Each body's newest pose time the pages were last sent.
    sent_t: BTreeMap<BodyId, u64>,
    next_conn: u64,
    /// A draw's state. (Rules as data, slice 5: the tallies, the clock and
    /// the death lines are in the store; slice 6: where bodies died lately
    /// is the spawn points' heat, in the motion store.)
    roll: u64,
    /// (Rules as data, slice 6) The newest `dm_deaths` row the heat has
    /// counted (none since the server began: it reads back a few
    /// half-lives), and when the heat was last worked out.
    heat_after: Option<(u64, BodyId)>,
    heat_ms: u64,
    /// (Slice 4) Humans who asked for a seat while bots held them all (their
    /// `who`, when): a bot makes room for each.
    waiting: BTreeMap<String, Instant>,
    /// After a human leaves, give the next human first use of the free seat.
    refill_after: Option<Instant>,
    /// (Slice 4) The bots' helper processes, and the bots last told to
    /// them. (Bots over both cores: [`crate::bots::hosts`] helpers, each
    /// playing its share of the bots on a socket of its own.)
    helpers: BTreeMap<u8, crate::bots::Helper>,
    told_bots: Vec<(BodyId, u8)>,
    /// (Bots over both cores) Which helper plays each bot (kept while it
    /// lives, so no bot changes hands mid-fight), and which helper each
    /// helper's socket (by its connection) is.
    bot_host: BTreeMap<BodyId, u8>,
    host_conns: BTreeMap<u64, u8>,
}

impl Inner {
    /// Keep live assignments stable, including fighters retiring on their
    /// next death. Empty shards must not boot a second copy of the world.
    fn assign_helpers(&mut self, hosts: u8) {
        let Self { slots, bot_host, helpers, host_conns, outs, .. } = self;
        bot_host.retain(|id, p| *p < hosts && slots.get(id).is_some_and(|s| s.bot.is_some()));
        for (&id, slot) in slots.iter() {
            if slot.bot.is_some() && !bot_host.contains_key(&id) {
                let least = (0..hosts).min_by_key(|p| bot_host.values().filter(|q| *q == p).count()).unwrap_or(0);
                bot_host.insert(id, least);
            }
        }
        helpers.retain(|part, _| bot_host.values().any(|p| p == part));
        for &part in bot_host.values() {
            helpers.entry(part).or_default();
        }
        // A retiring socket may still have buffered messages. Revoke its
        // assignment before another bot can take that helper's number.
        host_conns.retain(|_, p| helpers.contains_key(p));
        outs.retain(|(conn, body, _)| *body != HOST || host_conns.contains_key(conn));
    }

    fn host_plays(&self, conn: u64, part: u8, body: BodyId) -> bool {
        self.host_conns.get(&conn) == Some(&part)
            && self.bot_host.get(&body) == Some(&part)
            && self.slots.get(&body).is_some_and(|s| s.bot.is_some())
    }

    fn wanted_bots(&self, seats: BodyId, humans: usize, limit: i64, current: usize, now: Instant) -> usize {
        let cap = limit.clamp(0, i64::from(BOTS)) as usize;
        let wanted = (seats as usize).saturating_sub(humans + self.waiting.len()).min(cap);
        // Only delay additions. Even during the grace period, a waiting
        // human or a lower live cap should still retire a bot immediately.
        if self.refill_after.is_some_and(|until| now < until) {
            wanted.min(current)
        } else {
            wanted
        }
    }
}

/// (The Tower's world, Ed 2026-12-19: "both floors ... the deathmatch mode
/// cycles between the two floors") The melee match's floors, each its own
/// match and store: the hall (the King's Guard's barracks, floor 12) and
/// the Mausoleum (floor 13). A browser with a seat on one plays there;
/// else it joins the floor people are on, and when nobody is on either,
/// the next floor in turn, so each new session finds the other floor.
pub struct Floors {
    pub floors: Vec<Arc<Match>>,
    turn: std::sync::atomic::AtomicUsize,
}

impl Floors {
    pub fn new(floors: Vec<Arc<Match>>) -> Floors {
        Floors { floors, turn: std::sync::atomic::AtomicUsize::new(0) }
    }

    /// The floor `who`'s socket plays on: its seat's, else the turn's.
    pub fn of(&self, who: &str) -> Option<&Arc<Match>> {
        let turn = self.turn.load(std::sync::atomic::Ordering::Relaxed);
        self.floors.iter().find(|m| m.seats(who)).or_else(|| self.floors.get(turn % self.floors.len().max(1)))
    }

    /// The floor `who` joins: its seat's, else the one people are on, else
    /// the next in turn.
    pub fn joining(&self, who: &str) -> Option<&Arc<Match>> {
        if let Some(m) = self.floors.iter().find(|m| m.seats(who)) {
            return Some(m);
        }
        if let Some(m) = self.floors.iter().find(|m| m.humans() > 0) {
            return Some(m);
        }
        let n = self.floors.len().max(1);
        let turn = (self.turn.load(std::sync::atomic::Ordering::Relaxed) + 1) % n;
        self.turn.store(turn, std::sync::atomic::Ordering::Relaxed);
        self.floors.get(turn)
    }
}

/// The one deathmatch: its store and its pages.
pub struct Match {
    db: Arc<Db<Arena>>,
    hall: usize,
    opened_ms: u64,
    inner: Mutex<Inner>,
    /// (Slice 4) Where the match's store is (the helper's script goes
    /// beside it), the server's port (0: bots off), and the key the
    /// helper's socket shows.
    dir: std::path::PathBuf,
    port: std::sync::atomic::AtomicU16,
    key: String,
    /// (Shellshock) The guns-only match: every body in power armour with a
    /// gun (its kits are `kits::offered(true)`); else the melee one.
    guns: bool,
}

/// A page's seat in the match: its body, and its socket's connection.
pub struct Seat {
    pub m: Arc<Match>,
    pub body: BodyId,
    pub who: String,
    pub conn: u64,
    /// (Slice 4) The bots' helper: it plays bot bodies, none of its own.
    /// (Bots over both cores: `part`, which helper; it plays its share.)
    pub host: bool,
    pub part: u8,
}

impl Seat {
    /// (Slice 4) Whether this socket plays body `b`.
    pub fn plays(&self, b: BodyId) -> bool {
        if self.host { self.m.lock().host_plays(self.conn, self.part, b) } else { b == self.body }
    }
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
    /// hall. (Rules as data, slice 5) A match it holds goes on: its clock,
    /// its scores, each human's seat (its page's socket finds its body
    /// again when it reconnects, as after a page's own reconnect; one that
    /// does not come within [`FIRST_SOCKET`] is laid down), the bots taken
    /// away (the helper is new; new bots come, their tallies kept by name).
    /// Else a match begins on a fresh arena, every body left taken away.
    pub fn open(path: &Path) -> Result<Arc<Match>, String> {
        Match::open_mode(path, false)
    }

    /// (Shellshock) As [`Match::open`], the guns-only match when `guns`.
    pub fn open_mode(path: &Path, guns: bool) -> Result<Arc<Match>, String> {
        Match::open_in(path, if guns { GUNS_PLACE } else { PLACE }, guns)
    }

    /// (The Tower's world) As [`Match::open_mode`], played in `place`.
    pub fn open_in(path: &Path, place: &str, guns: bool) -> Result<Arc<Match>, String> {
        let hall = crate::place::index_of(place).ok_or("no hall")?;
        let _here = crate::place::Here::set(hall);
        let db = crate::arenas::open_arena(path)?;
        let db = Arc::new(db);
        let seed = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
        if let Err(e) = crate::weather::ensure(&db, seed) {
            eprintln!("could not draw the match's weather: {e}");
        }
        let now = now_ms();
        let kept = db.read(|r| r.dm_match.get(&0)).map_err(|e| format!("reading the match: {e}"))?;
        let (opened_ms, slots) = match kept {
            Some(row) => {
                // (the poses' clock is a u32 of ms: begun again well before
                // it would wrap)
                if now.saturating_sub(row.clock_ms) > CLOCK_MAX_MS {
                    db.write(|tx| tx.dm_match.upsert(0, DmMatch { clock_ms: now, ..row })).map_err(|e| format!("the match's clock: {e}"))?;
                }
                let clock = if now.saturating_sub(row.clock_ms) > CLOCK_MAX_MS { now } else { row.clock_ms };
                let slots = carry_on(&db, now).map_err(|e| format!("carrying the match on: {e}"))?;
                println!("dm: the match goes on ({} seats)", slots.len());
                (clock, slots)
            }
            None => {
                // (slice 5: a match begins on a fresh arena, as one after the last)
                db.write(|tx| {
                    fresh_in(tx)?;
                    tx.dm_seats.clear()?;
                    tx.dm_match.upsert(0, DmMatch { clock_ms: now, began_ms: now, ending_ms: None })
                })
                .and_then(|()| unmake_fighters(&db))
                .map_err(|e| format!("making the match's arena fresh: {e}"))?;
                (now, BTreeMap::new())
            }
        };
        // (shellshock: guns only: no rack hangs a blade, and the bots keep
        // to their guns, neither re-arming, re-dressing nor throwing)
        if guns {
            guns_only(&db).map_err(|e| format!("making the match guns only: {e}"))?;
            // (guns and ammo boxes about the yard: a match that goes on
            // keeps its round's, one before them gets some now)
            if !crate::strew::strewn(&db).unwrap_or(true) {
                strew_round(&db, seed, now);
            }
        }
        // (2026-12-23: what earlier matches left goes, beside the server's
        // start and not in it: no one holds it, so nothing else touches it)
        let left = db.read(|r| ownerless(r)).map_err(|e| format!("finding the gear left over: {e}"))?;
        if !left.is_empty() {
            let db = Arc::clone(&db);
            std::thread::spawn(move || {
                let t = Instant::now();
                match remove_items(&db, &left) {
                    Ok(()) => println!("dm: {} pieces of gear left by earlier matches cleared in {} ms", left.len(), t.elapsed().as_millis()),
                    Err(e) => eprintln!("dm: could not clear the gear left over: {e}"),
                }
            });
        }
        let inner = Inner { slots, roll: seed, ..Inner::default() };
        let mut s = seed ^ 0x5eed;
        let key = format!("{:016x}{:016x}", splitmix(&mut s), splitmix(&mut s));
        let dir = path.parent().map_or_else(|| path.to_path_buf(), Path::to_path_buf);
        Ok(Arc::new(Match { db, hall, opened_ms, inner: Mutex::new(inner), dir, port: std::sync::atomic::AtomicU16::new(0), key, guns }))
    }

    /// (Slice 4) The server listens on `port`: the bots' helper may start
    /// (it reaches the server there). Never told, there are no bots.
    pub fn set_port(&self, port: u16) {
        self.port.store(port, std::sync::atomic::Ordering::Relaxed);
    }

    /// Optional load hint. The place frame still selects the authoritative plan.
    pub(crate) fn plan_path(&self) -> String {
        crate::place::plan_path(self.hall)
    }

    /// (Shellshock) Whether this is the guns-only match.
    pub fn guns(&self) -> bool {
        self.guns
    }

    /// (Slice 4) Whether body `b` is a bot's.
    pub fn is_bot(&self, b: BodyId) -> bool {
        self.lock().slots.get(&b).is_some_and(|s| s.bot.is_some())
    }

    /// (Bots over both cores) Whether body `b` is a bot that helper `part`
    /// plays.
    /// (Crippling) Body `b` turns what it holds on itself (`givein`), at
    /// its newest pose: its death, seen next tick, is the kill of whoever
    /// last hurt it.
    pub fn give_in(&self, b: BodyId, now_ms: u64) -> Result<(), String> {
        let pose = {
            let mut inner = self.lock();
            let Some(slot) = inner.slots.get_mut(&b) else { return Err(format!("body {b} is not in the match")) };
            if slot.dead.is_some() {
                return Err(format!("body {b} is dead"));
            }
            slot.gave_in = true;
            slot.seen.back().map(|(_, p)| *p)
        };
        let pose = pose.or_else(|| self.db.read(|r| r.stance.get(&b)).ok().flatten().map(|s| Pose::rest(s.pos_mm, s.yaw_mrad)));
        let Some(pose) = pose else { return Err(format!("body {b} has not been seen")) };
        match crate::givein::give_in(&self.db, b, pose, now_ms) {
            Ok(how) => {
                println!("dm: body {b} gave in ({how})");
                Ok(())
            }
            Err(e) => {
                if let Some(slot) = self.lock().slots.get_mut(&b) {
                    slot.gave_in = false;
                }
                Err(e)
            }
        }
    }

    pub fn plays_bot(&self, b: BodyId, part: u8) -> bool {
        let inner = self.lock();
        inner.slots.get(&b).is_some_and(|s| s.bot.is_some()) && host_of(&inner, b) == part
    }

    pub fn db(&self) -> &Arc<Db<Arena>> {
        &self.db
    }

    /// (Rules as data, slice 2) Body `id` laid down or made anew at `now`:
    /// its rows in the motion store and its feet forgotten; made at `s`,
    /// that place written there (the server put it).
    fn anew(&self, id: BodyId, s: Option<&crate::schema::Stance>, now: u64) {
        let motion = crate::motion::of(&self.db);
        motion.forget(id);
        crate::falls::of(&self.db).forget(id);
        if let Some(s) = s {
            motion.put(id, now, &Pose::rest(s.pos_mm, s.yaw_mrad));
        }
    }

    /// While held, this thread plays in the match's place.
    pub fn here(&self) -> crate::place::Here {
        crate::place::Here::set(self.hall)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// (16 fighters) The seats this match offers now: `dm.seats`.
    fn seat_count(&self) -> BodyId {
        self.knob("dm.seats", DEFAULT_SEATS).clamp(2, i64::from(MAX_FIGHTERS)) as BodyId
    }

    fn knob(&self, key: &str, default: i64) -> i64 {
        self.db.read(|r| crate::tuning::value_in(r, key)).map_or(default, |v| v / 1000)
    }

    /// A join: `who`'s body (its id and stance), made fresh at a free spawn
    /// in `build` (`form`) and `kit`, or the one it has while that stands
    /// alive. Refused when the match is full or a choice is not one.
    pub fn join(&self, who: &str, name: &str, build: &str, form: u8, kit: u8) -> Result<(BodyId, crate::schema::Stance), String> {
        self.join_in(who, name, build, form, kit, "")
    }

    /// [`Match::join`] (Shellshock) in armour `armour`: one of
    /// [`BOT_OUTFITS`]' outfits, worn in place of the kit's suit (only in
    /// the guns-only match; anything else, the kit's own suit).
    /// (The Tower's world) Whether browser `who` has a seat here.
    pub fn seats(&self, who: &str) -> bool {
        self.lock().slots.values().any(|s| s.who == who)
    }

    /// (The Tower's world) Whether `key` is this match's bots' helper's.
    pub fn key_is(&self, key: &str) -> bool {
        self.key == key
    }

    /// (The Tower's world) How many seats are people's (not bots').
    pub fn humans(&self) -> usize {
        self.lock().slots.values().filter(|s| s.bot.is_none()).count()
    }

    pub fn join_in(&self, who: &str, name: &str, build: &str, form: u8, kit: u8, armour: &str) -> Result<(BodyId, crate::schema::Stance), String> {
        let outfit = if self.guns { modern(armour) } else { None };
        if !valid_who(who) {
            return Err("a browser's id is 1 to 32 characters, a-z and 0-9".into());
        }
        if is_bot_who(who) {
            return Err("that id is a bot's".into());
        }
        let name = clean_name(name).unwrap_or_else(|| "someone".into());
        let Some(b) = crate::build::named(build) else { return Err(format!("there is no body {build:?}")) };
        if form > crate::sculpt::FEMALE {
            return Err(format!("there is no form {form}"));
        }
        let b = b.in_form(form);
        if usize::from(kit) >= crate::kits::KITS.len() {
            return Err(format!("there is no kit {kit}"));
        }
        // (shellshock: a kit of the other mode's is the first of this one's)
        let offered = crate::kits::offered(self.guns);
        let kit = if offered.contains(&kit) { kit } else { offered[0] };
        let k = crate::kits::KITS[usize::from(kit)];
        let _here = self.here();
        let mut inner = self.lock();
        let had = inner.slots.iter().find(|(_, s)| s.who == who).map(|(id, _)| *id);
        let id = match had {
            Some(id) => id,
            None => match (1..=self.seat_count()).find(|id| !inner.slots.contains_key(id)) {
                Some(id) => id,
                // (slice 4: a bot makes room: at once when it is out of
                // the fight, else at its next death; the page asks again)
                None if inner.slots.values().any(|s| s.bot.is_some()) => {
                    inner.waiting.insert(who.to_string(), Instant::now());
                    self.bots_in(&mut inner);
                    return Err(WAIT.into());
                }
                None => return Err(FULL.to_string()),
            },
        };
        inner.waiting.remove(who);
        let last = had.and_then(|id| inner.slots.get(&id)).and_then(|s| s.seen.back().map(|(_, p)| *p));
        let now = now_ms();
        let seed = now ^ (u64::from(id) << 32);
        let at = self.safest(&mut inner, id);
        let found = self
            .db
            .read(|r| -> fold3::Result<_> { Ok((r.bodies.contains(&id)?, r.stance.get(&id)?)) })
            .map_err(|e| format!("could not read your body: {e}"))?;
        let (stance, made) = match found {
            // (slice 5: alive, or dead and waiting for its respawn, the page
            // with it)
            (true, Some(s)) if had.is_some() => {
                // (rules as data, slice 5: what it chose now kept with its seat)
                let mut seat = inner.slots.get(&id).map(Slot::seat).unwrap_or_default();
                (seat.name, seat.build, seat.form, seat.kit) = (name.clone(), build.to_string(), form, kit);
                self.db
                    .write(|tx| {
                        tx.dm_seats.upsert(id, seat.clone())?;
                        tx.dm_players.upsert(who.to_string(), name.clone())
                    })
                    .map_err(|e| format!("could not keep your seat: {e}"))?;
                (s, false)
            }
            // (dead, or never made: the dead one falls where it lay)
            (_, stance) => {
                let died = if last.is_none() { self.db.read(|r| died_pose(r, id)).ok().flatten() } else { None };
                let corpse = last.or(died).unwrap_or_else(|| stance.as_ref().map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                let seat = DmSeat { who: who.to_string(), name: name.clone(), build: build.to_string(), form, kit, bot: 0, life_ms: now, dead_ms: None, back_ms: None };
                let s = lay_and_seat(&self.db, id, &corpse, now, &seat, &b, &k, seed, at, outfit, self.guns).map_err(|e| format!("could not make your body: {e}"))?;
                self.anew(id, Some(&s), now);
                (s, true)
            }
        };
        let made_conn = inner.next_conn;
        let slot = inner.slots.entry(id).or_insert_with(|| Slot {
            who: who.to_string(),
            name: name.clone(),
            socks: 0,
            left: None,
            seen: VecDeque::new(),
            rtt: None,
            came: false,
            build: build.to_string(),
            form,
            kit,
            life_ms: now,
            dead: None,
            back_ms: None,
            made_conn: 0,
            shoved: None,
            poise: crate::push::Poise::default(),
            bot: None,
            leaving: false,
            gave_in: false,
            outfit,
        });
        slot.name = name.clone();
        (slot.build, slot.form, slot.kit, slot.outfit) = (build.to_string(), form, kit, outfit);
        if made {
            // (a socket open before is the page that played the one before)
            (slot.life_ms, slot.dead, slot.back_ms) = (now, None, None);
            slot.made_conn = made_conn;
        }
        let slot = inner.slots.get_mut(&id).ok_or("the seat went")?;
        // (a fresh body, or one come back to: its next report taken whole)
        slot.seen.clear();
        if slot.socks == 0 {
            slot.came = false;
            slot.left = Some(Instant::now());
        }
        Ok((id, stance))
    }

    /// (Slice 4) The bots' helper's socket, when it shows the match's key:
    /// a seat that plays every bot body.
    /// (Bots over both cores) `part`: which of the helpers it is.
    pub fn attach_host(self: &Arc<Self>, key: &str, part: u8, out: Outbox) -> Option<Seat> {
        if key != self.key {
            return None;
        }
        let mut inner = self.lock();
        if !inner.helpers.contains_key(&part) {
            return None;
        }
        inner.next_conn += 1;
        let conn = inner.next_conn;
        // (its own earlier socket, if any, let go; the other helpers' kept)
        let Inner { outs, host_conns, .. } = &mut *inner;
        outs.retain(|(c, b, _)| *b != HOST || host_conns.get(c) != Some(&part));
        host_conns.retain(|_, p| *p != part);
        host_conns.insert(conn, part);
        inner.outs.push((conn, HOST, out));
        println!("dm: the bots' helper {part} is connected");
        inner.told_bots.clear();
        let roster = roster_frame(&inner);
        send_all(&mut inner, &roster);
        Some(Seat { m: self.clone(), body: HOST, who: "bots".into(), conn, host: true, part })
    }

    /// A page's socket for `who`, which joined: its seat, or `None`.
    pub fn attach(self: &Arc<Self>, who: &str, out: Outbox) -> Option<Seat> {
        if is_bot_who(who) {
            return None;
        }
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
        Some(Seat { m: self.clone(), body: id, who: who.to_string(), conn, host: false, part: 0 })
    }

    fn detach(&self, who: &str, conn: u64) {
        let mut inner = self.lock();
        inner.outs.retain(|(c, _, _)| *c != conn);
        if who == "bots" {
            if let Some(part) = inner.host_conns.remove(&conn) {
                println!("dm: the bots' helper {part}'s socket closed");
            }
            return;
        }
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
        // All four limits from the same snapshot, once per incoming pose.
        let (fastest, slack, rise, rise_s) = self.db.read(|r| {
            let k = |key, default| crate::tuning::value_in(r, key).map_or(default, |v| v / 1000);
            (k("dm.move_mm_s", 14_000), k("dm.slack_mm", 1_500), k("place.rise_mm", 1_300), k("place.rise_mm_s", 6_000))
        });
        let mut inner = self.lock();
        let Some(slot) = inner.slots.get_mut(&body) else { return Ok(()) };
        let was = slot.seen.back().map(|(t0, p)| (*t0, p.pos_mm));
        // (solid bodies, slice 2: a body shoved lately may go faster)
        let shoved = slot.shoved.filter(|(at, _)| t.saturating_sub(*at) <= SHOVE_MS).map_or(0, |(_, v)| v);
        if !plausible(was, pose.pos_mm, t, fastest.saturating_add(shoved), slack) {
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
        crate::grenade::seen(body, &pose);
        while slot.seen.front().is_some_and(|(t0, _)| t.saturating_sub(*t0) > KEEP_MS) {
            slot.seen.pop_front();
        }
        Ok(())
    }

    /// (Solid bodies, slice 2) A blow pushed body `body` at `v` (level
    /// mm/s) at `t` (ms): its page is told (`shove`), and its moves are
    /// allowed that much faster for a while. (Slice 4) `down`: it was past
    /// the body's balance, and its page drops it.
    pub fn shove(&self, body: BodyId, v: [i32; 2], down: bool, t: u64) {
        let speed = (f64::from(v[0]).hypot(f64::from(v[1]))).round() as i64;
        let mut inner = self.lock();
        let Some(slot) = inner.slots.get_mut(&body) else { return };
        let before = slot.shoved.filter(|(at, _)| t.saturating_sub(*at) <= SHOVE_MS).map_or(0, |(_, s)| s);
        slot.shoved = Some((t, before.saturating_add(speed)));
        send_to(&mut inner, body, &crate::wire::shoves(&[(body, v, down)]));
    }

    /// (Solid bodies, slice 4) Body `body`'s feet, as its page last said.
    pub fn set_poise(&self, body: BodyId, poise: crate::push::Poise) {
        if let Some(slot) = self.lock().slots.get_mut(&body) {
            slot.poise = poise;
        }
    }
    /// What body `body`'s page last said of its feet (sure, still, else).
    pub fn poise(&self, body: BodyId) -> crate::push::Poise {
        self.lock().slots.get(&body).map_or_else(crate::push::Poise::default, |s| s.poise)
    }

    /// (Slice 5) Whether socket `conn` of body `body`'s page played the
    /// body before it was made anew (a respawn, a fresh arena): its page is
    /// loading again, and nothing it says is heard (a dead body's last
    /// pose would be taken as the new one's place).
    pub fn stale(&self, body: BodyId, conn: u64) -> bool {
        self.lock().slots.get(&body).is_some_and(|s| s.bot.is_none() && conn <= s.made_conn)
    }

    /// (Respawn on the same page) Body `body`'s page on socket `conn` has
    /// put itself in the body made at `life_ms` (its `dm-respawn`'s last
    /// number, said back as `dm-anew`): it is heard again. Not one that
    /// answers for a life since ended.
    pub fn anew_heard(&self, body: BodyId, conn: u64, life_ms: u64) {
        if let Some(s) = self.lock().slots.get_mut(&body)
            && s.bot.is_none()
            && s.life_ms == life_ms
            && conn <= s.made_conn
        {
            s.made_conn = conn.saturating_sub(1);
        }
    }

    /// A page's round trip measured (its `dm-pong`).
    /// (Deathmatch fix-ups 2: `came_ms`, when the pong came in.)
    pub fn pong(&self, body: BodyId, sent_ms: u64, came_ms: u64) {
        let rtt = came_ms.saturating_sub(sent_ms);
        if rtt >= 10_000 {
            return;
        }
        let mut inner = self.lock();
        // (slice 4: the helper's round trip is every bot's)
        for (id, s) in &mut inner.slots {
            if *id == body || (body == HOST && s.bot.is_some()) {
                s.rtt = Some(rtt);
            }
        }
    }

    /// A blow from `attacker`'s page: refused when a fighter it names was
    /// nowhere near where the page put it.
    ///
    /// (Rules as data, slice 3) Checked against where the fighter was when
    /// the attacker saw it, from the motion store's poses: the attacker's
    /// page draws the others `dm.interp_ms` behind the newest it has, which
    /// came a trip down, and its blow came a trip up; so it saw them about
    /// `dm.interp_ms` plus its round trip (`dm-ping`, at most `dm.lag_ms`;
    /// unmeasured, that most) before the line came. The fighter's path from
    /// `dm.band_ms` before that view (never more than `dm.rewind_ms` back)
    /// until now must pass within `dm.blow_slack_mm` of the place claimed:
    /// until now, since a page sees the bodies it plays itself (the bots'
    /// helper's) without delay. One rule for every page and every bot.
    pub fn check_blow(&self, attacker: BodyId, req: &Request, now: u64) -> Result<(), String> {
        let [interp, lag, band, rewind, slack] = self
            .db
            .read(|r| -> fold3::Result<[i64; 5]> {
                let v = |k: &str| crate::tuning::value_in(r, k).map(|v| v / 1000);
                Ok([v("dm.interp_ms")?, v("dm.lag_ms")?, v("dm.band_ms")?, v("dm.rewind_ms")?, v("dm.blow_slack_mm")?])
            })
            .unwrap_or([100, 250, 100, 450, 500]);
        let [interp, lag, band, rewind] = [interp, lag, band, rewind].map(|v| v.max(0) as u64);
        let (rtt, named) = {
            let inner = self.lock();
            let rtt = inner.slots.get(&attacker).and_then(|s| s.rtt);
            let named: Vec<(BodyId, [i32; 3])> = req
                .targets
                .iter()
                .filter(|t| t.body != attacker && inner.slots.contains_key(&t.body))
                .filter_map(|t| match &t.at {
                    Placement::Posed(p) => Some((t.body, p.pos_mm)),
                    _ => None,
                })
                .collect();
            (rtt, named)
        };
        if named.is_empty() {
            return Ok(());
        }
        let view = now.saturating_sub(interp + rtt.map_or(lag, |r| r.min(lag)));
        let from = view.saturating_sub(band).max(now.saturating_sub(rewind));
        let motion = crate::motion::of(&self.db);
        for (body, claimed) in named {
            if !passed_near(&motion.poses(body), claimed, from, now, slack) {
                return Err(format!("body {body} was not there"));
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
            let (mut pinged, mut worked) = (Instant::now(), Instant::now());
            let mut next = Instant::now();
            loop {
                // (on a fixed schedule: the work below doesn't stretch it)
                next += POSE_BEAT;
                let now = Instant::now();
                match next.checked_duration_since(now) {
                    Some(wait) => std::thread::sleep(wait),
                    None => next = now,
                }
                let second = pinged.elapsed() >= PING_EVERY;
                m.beat(second);
                if second {
                    pinged = Instant::now();
                }
                if worked.elapsed() + Duration::from_millis(2) >= BEAT || second {
                    worked = Instant::now();
                    m.sweep();
                    m.referee(second);
                    m.bots();
                }
            }
        });
    }

    fn beat(&self, ping: bool) {
        let mut inner = self.lock();
        if inner.outs.is_empty() {
            return;
        }
        // the poses come since the last beat (all of them once a second)
        let Inner { slots, sent_t, .. } = &mut *inner;
        let poses: Vec<(BodyId, u32, Pose)> = slots
            .iter()
            .filter_map(|(id, s)| s.seen.back().map(|(t, p)| (*id, *t, *p)))
            .filter(|(id, t, _)| ping || sent_t.get(id) != Some(t))
            .map(|(id, t, p)| (id, t.saturating_sub(self.opened_ms) as u32, p))
            .collect();
        sent_t.retain(|id, _| slots.contains_key(id));
        for (id, s) in slots.iter() {
            if let Some((t, _)) = s.seen.back() {
                sent_t.insert(*id, *t);
            }
        }
        if !poses.is_empty() {
            // (compressed once for every page: about a fifth the size)
            let frame = kit::ws::Prepared::binary(&poses_frame(&poses));
            inner.outs.retain(|(_, _, out)| out.prepared(&frame));
            crate::benchstat::relayed();
        }
        // (crippling, round 2) the hand grenades burst on a body or in a
        // hand since, seen on every page
        for at in crate::grenade::take_booms() {
            send_all(&mut inner, &format!("dm-boom\n{} {} {}", at[0], at[1], at[2]));
        }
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
        let gone: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.bot.is_none() && s.socks == 0 && s.left.is_some_and(|l| l.elapsed() >= if s.came { leave } else { leave.max(FIRST_SOCKET) })).map(|(id, _)| *id).collect();
        if gone.is_empty() {
            return;
        }
        let now = now_ms();
        for id in gone {
            println!("dm: body {id}'s page left; laid down");
            let last = inner.slots.get(&id).and_then(|s| s.seen.back().map(|(_, p)| *p));
            let r = self.db.write(|tx| {
                tx.dm_seats.remove(&id)?;
                let r = tx.read();
                if !r.bodies.contains(&id)? {
                    return Ok(());
                }
                let stance = r.stance.get(&id)?;
                // (rules as data, slice 5: never seen since a restart: where
                // it died, if dead)
                let died = if last.is_none() && r.deaths.get(&id)?.is_some() { died_pose(&r, id)? } else { None };
                drop(r);
                let at = last.or(died).unwrap_or_else(|| stance.map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                crate::fighters::lay_in_match(tx, id, &at, now)
            });
            if let Err(e) = r {
                eprintln!("could not lay body {id} down: {e}");
            }
            self.anew(id, None, now);
            inner.slots.remove(&id);
        }
        inner.refill_after = inner.slots.values().any(|s| s.bot.is_none()).then(|| Instant::now() + BOT_REFILL_DELAY);
        let roster = roster_frame(&inner);
        send_all(&mut inner, &roster);
    }

    /// (Slice 5) The spawn anchor safest for `body` now (see
    /// [`spawn_scores`]): away from the living and in none's sight, away
    /// from where bodies died lately. `None` in a place with no spawns.
    fn safest(&self, inner: &mut Inner, body: BodyId) -> Option<[i32; 4]> {
        self.safest_among(inner, body, &[])
    }

    fn safest_among(&self, inner: &mut Inner, body: BodyId, also: &[[i32; 3]]) -> Option<[i32; 4]> {
        let spawns = spawn_anchors(self.guns);
        if spawns.is_empty() {
            return None;
        }
        // (rules as data, slice 6: the living from the motion store's
        // `latest`, each point's heat from its `heat`)
        let motion = crate::motion::of(&self.db);
        // (Shellshock: a body made a moment ago, as the bots are one after
        // another at a match's start, is put through the motion store's
        // thread: wait for it, or the next spawns on top of it)
        motion.sync();
        let mut living: Vec<[i32; 3]> = motion.everyone().into_iter().filter(|(id, _)| *id != body && inner.slots.get(id).is_some_and(|s| s.dead.is_none())).map(|(_, (_, m))| m.pos_mm).collect();
        living.extend_from_slice(also);
        let rows = motion.heat();
        let heat: Vec<i64> = (1..=spawns.len()).map(|n| u16::try_from(n).ok().and_then(|n| rows.get(&n)).map_or(0, crate::heat::Heat::points)).collect();
        let near = if self.guns { (GUN_NEAR_MM, GUN_NEAR_PER) } else { (NEAR_MM, 100) };
        let mut scored = spawn_scores(&spawns, &living, &heat, near, sees);
        if self.guns {
            let keep = splitmix(&mut inner.roll) % KEEP_ONE_IN == 0;
            let kept = |i: usize| (spawns[i][1] >= KEEP_UP_MM) == keep;
            if (0..scored.len()).any(|i| kept(i) && scored[i].1) {
                (0..scored.len()).filter(|&i| !kept(i)).for_each(|i| scored[i].1 = false);
            }
        }
        let roll = splitmix(&mut inner.roll);
        pick_spawn(&scored, roll).map(|i| spawns[i])
    }

    /// (Slice 5) The match's referee, each beat: each death seen (its
    /// credit, its line, its respawn due), each respawn due made, the end
    /// begun at the clock or the kills, the fresh arena after it; the
    /// scoreboard to every page once a second (`second`) and at each change.
    /// (Rules as data, slice 5: each death a `dm_deaths` row, the clock the
    /// `dm_match` row, the scores read from the views.)
    fn referee(&self, second: bool) {
        let now = now_ms();
        let k = |key: &str, d: i64| u64::try_from(self.knob(key, d).max(0)).unwrap_or(0);
        let (credit_ms, back_ms, match_ms, goal, end_ms) = (k("dm.credit_s", 5) * 1000, k("dm.respawn_s", 4) * 1000, k("dm.match_s", 600) * 1000, k("dm.kills", 15), k("dm.end_s", 20) * 1000);
        let mut inner = self.lock();
        let mut changed = false;
        let mut row = self.match_row();
        // deaths
        let watch: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.dead.is_none()).map(|(id, _)| *id).collect();
        if !watch.is_empty() {
            let seen = self.db.read(|r| -> fold3::Result<Vec<(BodyId, Death, Vec<Harm>, i64)>> {
                let mut out = Vec::new();
                for id in &watch {
                    let Some(d) = r.deaths.get(id)? else { continue };
                    let harms: Vec<Harm> = r.harms.range((*id, 0)..=(*id, u32::MAX)).map(|row| row.map(|(_, h)| h)).collect::<fold3::Result<_>>()?;
                    let grown: i64 = crate::growth::tally(r, *id)?.iter().map(|t| (*t).max(0)).sum();
                    out.push((*id, d, harms, grown));
                }
                Ok(out)
            });
            match seen {
                Ok(seen) => {
                    for (id, death, harms, grown) in seen {
                        self.died(&mut inner, id, &death, &harms, grown, credit_ms, back_ms, now, row.ending_ms.is_some());
                        changed = true;
                    }
                }
                Err(e) => eprintln!("dm: could not read the deaths: {e}"),
            }
        }
        match row.ending_ms {
            None => {
                let scores = self.db.read(scores_in).unwrap_or_default();
                let top = scores.values().map(|s| u64::from(s.kills)).max().unwrap_or(0);
                if now.saturating_sub(row.began_ms) >= match_ms || (goal > 0 && top >= goal) {
                    row.ending_ms = Some(now);
                    if let Err(e) = self.db.write(|tx| tx.dm_match.upsert(0, row)) {
                        eprintln!("dm: could not end the match: {e}");
                    }
                    send_all(&mut inner, &format!("dm-log\n{}", end_line(&scores)));
                    changed = true;
                } else {
                    let due: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.back_ms.is_some_and(|t| t <= now)).map(|(id, _)| *id).collect();
                    for id in due {
                        self.respawn(&mut inner, id, now);
                    }
                }
            }
            Some(at) if now.saturating_sub(at) >= end_ms => {
                self.fresh(&mut inner, now);
                row = self.match_row();
                changed = true;
            }
            Some(_) => {}
        }
        // (rules as data, slice 6) the spawn points' heat
        if now.saturating_sub(inner.heat_ms) >= crate::heat::EVERY_MS {
            self.warm(&mut inner, now);
        }
        if changed || second {
            let board = self.board_in(&inner, now, &row, match_ms, goal);
            send_all(&mut inner, &board);
        }
    }

    /// (Rules as data, slice 6) The spawn points' heat worked out at `now`
    /// (`heat.rs`): cooled, eased toward the living bodies near each point
    /// now (their newest poses in the motion store's `latest`, a swinging
    /// one more), and the deaths the durable store's `dm_deaths` has had
    /// since the last time added; written to the motion store's `heat`.
    fn warm(&self, inner: &mut Inner, now: u64) {
        let start = Instant::now();
        inner.heat_ms = now;
        let spawns = spawn_points(self.guns);
        if spawns.is_empty() {
            return;
        }
        let rules = self.heat_rules();
        let motion = crate::motion::of(&self.db);
        let living: Vec<([i32; 3], bool)> = motion
            .everyone()
            .into_iter()
            .filter(|(id, _)| inner.slots.get(id).is_some_and(|s| s.dead.is_none()))
            .map(|(_, (_, m))| (m.pos_mm, m.poise & crate::push::SWING != 0))
            .collect();
        let from = match inner.heat_after {
            Some((t, b)) if b == BodyId::MAX => (t.saturating_add(1), 0),
            Some((t, b)) => (t, b + 1),
            None => (now.saturating_sub(4 * rules.half_ms), 0),
        };
        let deaths: Vec<((u64, BodyId), [i32; 3])> = self
            .db
            .read(|r| r.dm_deaths.range(from..).filter_map(Result::ok).map(|(k, d)| (k, Pose::from_ints(&d.pose).map(|p| p.pos_mm))).collect::<Vec<_>>())
            .into_iter()
            .filter_map(|(k, p)| p.map(|p| (k, p)))
            .collect();
        if let Some((k, _)) = deaths.last() {
            inner.heat_after = Some(*k);
        } else if inner.heat_after.is_none() {
            inner.heat_after = Some((from.0, 0));
        }
        let deaths: Vec<(u64, [i32; 3])> = deaths.into_iter().map(|((t, _), p)| (t, p)).collect();
        let was = motion.heat();
        let rows = crate::heat::warm(&rules, &spawns, &was, &living, &deaths, now);
        let work = start.elapsed();
        motion.set_heat(&rows, false);
        crate::benchstat::heated(work, start.elapsed().saturating_sub(work));
    }

    /// (Rules as data, slice 6) The heat's numbers, from the knobs.
    fn heat_rules(&self) -> crate::heat::Rules {
        let raw = |key: &str, d: i64| self.db.read(|r| crate::tuning::value_in(r, key)).unwrap_or(d).max(0);
        crate::heat::Rules {
            near_mm: NEAR_MM,
            death_near_mm: DEATH_NEAR_MM,
            half_ms: u64::try_from(raw("dm.heat_half_s", 10_000)).unwrap_or(0),
            death: raw("dm.heat_death", 3_000) as f64 / 1000.0,
            fight: raw("dm.heat_fight", 2_000) as f64 / 1000.0,
        }
    }

    /// (Rules as data, slice 5) The match's row (its clock, when it began,
    /// when its end began).
    fn match_row(&self) -> DmMatch {
        self.db.read(|r| r.dm_match.get(&0)).ok().flatten().unwrap_or_default()
    }

    /// (Slice 5) Body `id` seen dead: its credit (a kill for its killer, a
    /// death for it, its life's length and growth kept; none while the
    /// scoreboard shows, `ending`), its line to every page, its respawn due.
    /// (Rules as data, slice 5) All of it one `dm_deaths` row and its seat's
    /// row, in one transaction.
    #[allow(clippy::too_many_arguments)]
    fn died(&self, inner: &mut Inner, id: BodyId, death: &Death, harms: &[Harm], grown: i64, credit_ms: u64, back_ms: u64, now: u64, ending: bool) {
        let gave_in = inner.slots.get_mut(&id).is_some_and(|s| std::mem::take(&mut s.gave_in));
        let killer = if gave_in { last_hurt(id, harms) } else { credit(id, death, harms, credit_ms) };
        let killer_slot = killer.and_then(|k| inner.slots.get(&k)).map(|s| (s.who.clone(), s.name.clone()));
        let Some(slot) = inner.slots.get_mut(&id) else { return };
        slot.dead = Some(death.at_ms);
        slot.back_ms = Some(now + back_ms);
        let life = death.at_ms.saturating_sub(slot.life_ms);
        let (who, name) = (slot.who.clone(), slot.name.clone());
        let seat = slot.seat();
        let pose = slot.seen.back().map(|(_, p)| *p);
        let last = harms.iter().max_by_key(|h| h.at_ms).map(|h| h.cause);
        let line = if gave_in {
            match &killer_slot {
                Some((_, k)) => format!("{name} gave in to {k}"),
                None => format!("{name} gave in"),
            }
        } else {
            death_line(&name, killer_slot.as_ref().map(|(_, n)| n.as_str()), death, last)
        };
        let row = DmDeath {
            who,
            name,
            killer: killer_slot.map(|(w, _)| w),
            by: killer.unwrap_or(0),
            weapon: death.weapon.clone(),
            cause: death.cause,
            last: last.unwrap_or(u8::MAX),
            at_ms: death.at_ms,
            pose: pose.map_or_else(Vec::new, |p| p.ints()),
            life_ms: life,
            grown_ppm: grown,
            counts: !ending,
            line: line.clone(),
        };
        if let Err(e) = self.db.write(|tx| {
            tx.dm_deaths.upsert((now, id), row.clone())?;
            tx.dm_seats.upsert(id, seat.clone())
        }) {
            eprintln!("dm: could not keep a death: {e}");
        }
        // (late deaths) a bot the native bots play has no fall of its own
        // yet: it stood frozen where it died until its respawn laid its
        // corpse, `dm.respawn_s` later. Laid now, it falls at its death;
        // its respawn finds no body to lay and only makes the new one.
        if inner.slots.get(&id).is_some_and(|s| s.bot.is_some()) && lays_at_death(self.guns) {
            let at = pose.unwrap_or_else(|| Pose::rest([0, 0, 0], 0));
            let r = self.db.write(|tx| if tx.read().bodies.contains(&id)? && pose.is_some() { crate::fighters::lay_in_match(tx, id, &at, now) } else { Ok(()) });
            match r {
                Ok(()) => {
                    self.anew(id, None, now);
                    // (the pages drop its standing puppet now, not at its
                    // respawn's snapshot: `dm-laid <body>`)
                    send_all(inner, &format!("dm-laid\n{id}"));
                }
                Err(e) => eprintln!("dm: could not lay body {id} down at its death: {e}"),
            }
        }
        println!("dm: {line}");
        println!("dm: {}", anatomy_line(id, death, harms, life));
        send_all(inner, &format!("dm-log\n{line}"));
        // (slice 4: a bot a human wants the seat of leaves at its death)
        if inner.slots.get(&id).is_some_and(|s| s.leaving) {
            self.drop_bot(inner, id, now);
        }
    }

    /// (Slice 5) Body `id` back: its corpse laid where it lies, a fresh body
    /// in the body and kit it chose, under its name, at the safest spawn;
    /// its page told (`dm-respawn`: where, and it goes on in it).
    fn respawn(&self, inner: &mut Inner, id: BodyId, now: u64) {
        let at = self.safest(inner, id);
        let Some(slot) = inner.slots.get(&id) else { return };
        let (Some(b), Some(k)) = (crate::build::named(&slot.build), crate::kits::KITS.get(usize::from(slot.kit)).copied()) else { return };
        let b = b.in_form(slot.form);
        let name = slot.name.clone();
        let last = slot.seen.back().map(|(_, p)| *p);
        let seed = now ^ (u64::from(id) << 32);
        let stance = self.db.read(|r| r.stance.get(&id)).ok().flatten();
        // (rules as data, slice 5: not seen since a restart: where it died)
        let died = if last.is_none() { self.db.read(|r| died_pose(r, id)).ok().flatten() } else { None };
        let corpse = last.or(died).unwrap_or_else(|| stance.as_ref().map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
        // (slice 4: a bot draws its form and kit again each life)
        let (b, k, outfit) = match slot.bot {
            Some(_) => {
                let (form, kit, outfit) = draw_bot(&mut inner.roll, self.guns);
                let slot = inner.slots.get_mut(&id).expect("its slot");
                (slot.form, slot.kit) = (form, kit);
                (crate::build::named(BOT_BUILD).map_or(b, |x| x.in_form(form)), crate::kits::KITS[usize::from(kit)], outfit)
            }
            // (shellshock: a human's chosen armour)
            None => (b, k, slot.outfit),
        };
        let Some(slot) = inner.slots.get(&id) else { return };
        let seat = DmSeat { life_ms: now, dead_ms: None, back_ms: None, ..slot.seat() };
        let r = lay_and_seat(&self.db, id, &corpse, now, &seat, &b, &k, seed, at, outfit, self.guns);
        let conn = inner.next_conn;
        let Some(slot) = inner.slots.get_mut(&id) else { return };
        match r {
            Ok(s) => {
                self.anew(id, Some(&s), now);
                (slot.dead, slot.back_ms, slot.life_ms) = (None, None, now);
                slot.seen.clear();
                slot.made_conn = conn;
                println!("dm: body {id} ({name}) respawned{}", outfit.map(|o| format!(" in {o}")).unwrap_or_default());
                if slot.bot.is_some() {
                    // (its host is told where it stands; a report from the
                    // body before is pulled back there)
                    slot.seen.push_back((now, Pose::rest(s.pos_mm, s.yaw_mrad)));
                    send_to(inner, id, &respawn_line(id, &s));
                } else {
                    // (a page goes on in the new body where it stands, and
                    // says so with its life's start: `anew_heard`)
                    send_to(inner, id, &format!("{} {now}", respawn_line(id, &s)));
                }
            }
            Err(e) => {
                eprintln!("dm: could not respawn body {id}: {e}");
                slot.back_ms = Some(now + 1_000);
            }
        }
    }

    /// (Slice 4) The bots, each beat: helpers running only for their
    /// seated bots (all gone when no humans remain); the seats a
    /// human does not hold filled with bots, and bots let go when humans
    /// want their seats; the helper told which bodies it plays.
    fn bots(&self) {
        let mut inner = self.lock();
        self.bots_in(&mut inner);
    }

    fn bots_in(&self, inner: &mut Inner) {
        let now = now_ms();
        inner.waiting.retain(|_, t| t.elapsed() < Duration::from_secs(15));
        let humans = inner.slots.values().filter(|s| s.bot.is_none()).count();
        let port = self.port.load(std::sync::atomic::Ordering::Relaxed);
        if humans == 0 || port == 0 {
            let ids: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.bot.is_some()).map(|(id, _)| *id).collect();
            for id in ids {
                self.drop_bot(inner, id, now);
            }
        } else {
            let staying: Vec<BodyId> = inner.slots.iter().filter(|(_, s)| s.bot.is_some() && !s.leaving).map(|(id, _)| *id).collect();
            let want = inner.wanted_bots(self.seat_count(), humans, self.knob("dm.bots", DEFAULT_BOTS), staying.len(), Instant::now());
            if staying.len() > want {
                self.let_go(inner, &staying, now);
            } else if staying.len() < want && self.match_row().ending_ms.is_none() {
                // Building five dressed bodies in one critical section
                // stalls every socket and pose broadcast. Let players act
                // between spawns and recheck demand on the next beat.
                if let Some(bot) = inner.slots.values_mut().find(|s| s.leaving) {
                    // A seat freed up before this fighter died. Keep the
                    // existing body instead of building a replacement.
                    bot.leaving = false;
                } else {
                    self.add_bot(inner, now);
                }
            }
        }
        let hosts = crate::bots::hosts(inner.slots.values().filter(|s| s.bot.is_some()).count());
        inner.assign_helpers(hosts);
        for (&part, h) in &mut inner.helpers {
            // Keep retrying after a dropped helper even if the roster is unchanged.
            h.ensure(&self.dir, port, &self.key, self.guns, part);
        }
        let told: Vec<(BodyId, u8)> = inner.bot_host.iter().map(|(&id, &part)| (id, part)).collect();
        if told != inner.told_bots {
            inner.told_bots = told;
            let Inner { outs, host_conns, told_bots, .. } = &mut *inner;
            outs.retain(|(c, b, out)| *b != HOST || out.text(&bots_frame(told_bots, host_conns.get(c).copied().unwrap_or(0))));
        }
    }

    /// Retire at most one bot per pass while players are present. Each
    /// retirement deletes a body's worth of voxels under the match lock.
    /// Prefer dead bots, then idle ones. Fighters leave at their next death.
    fn let_go(&self, inner: &mut Inner, staying: &[BodyId], now: u64) {
        let credit_ms = u64::try_from(self.knob("dm.credit_s", 5).max(0)).unwrap_or(0) * 1000;
        let fighting = |id: BodyId| -> bool {
            self.db
                .read(|r| -> fold3::Result<bool> {
                    for row in r.harms.iter() {
                        let ((body, _), h) = row?;
                        if (body == id || h.by == id) && now.saturating_sub(h.at_ms) <= credit_ms {
                            return Ok(true);
                        }
                    }
                    Ok(false)
                })
                .unwrap_or(true)
        };
        let candidate = staying
            .iter()
            .map(|id| {
                let dead = inner.slots.get(id).is_some_and(|s| s.dead.is_some());
                (if dead { 0 } else if !fighting(*id) { 1 } else { 2 }, *id)
            })
            .min();
        if let Some((rank, id)) = candidate {
            if rank < 2 {
                self.drop_bot(inner, id, now);
            } else if let Some(s) = inner.slots.get_mut(&id) {
                println!("dm: {} leaves at its next death", s.name);
                s.leaving = true;
            }
        }
    }

    /// (Slice 4) Bot body `id` gone and its seat free: a dead one laid
    /// down where it lies, a living one taken away whole.
    fn drop_bot(&self, inner: &mut Inner, id: BodyId, now: u64) {
        let Some(slot) = inner.slots.remove(&id) else { return };
        let last = slot.seen.back().map(|(_, p)| *p);
        let r = self.db.write(|tx| {
            tx.dm_seats.remove(&id)?;
            let r = tx.read();
            if !r.bodies.contains(&id)? {
                return Ok(());
            }
            let dead = r.deaths.get(&id)?.is_some();
            let stance = r.stance.get(&id)?;
            drop(r);
            if dead {
                let at = last.unwrap_or_else(|| stance.map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                crate::fighters::lay_in_match(tx, id, &at, now)
            } else {
                crate::fighters::unmake(tx, id)
            }
        });
        if let Err(e) = r {
            eprintln!("dm: could not take {} away: {e}", slot.name);
        }
        self.anew(id, None, now);
        println!("dm: {} left the match", slot.name);
        let roster = roster_frame(inner);
        send_all(inner, &roster);
    }

    /// (Slice 4) A bot seated in a free seat (the lowest free number's
    /// name, the slight body in a form and kit drawn, at the safest spawn);
    /// false when no seat or number is free or its body could not be made.
    fn add_bot(&self, inner: &mut Inner, now: u64) -> bool {
        let Some(id) = (1..=self.seat_count()).rev().find(|id| !inner.slots.contains_key(id)) else { return false };
        let Some(n) = (1..=BOTS).find(|n| !inner.slots.values().any(|s| s.bot == Some(*n))) else { return false };
        let (form, kit, outfit) = draw_bot(&mut inner.roll, self.guns);
        let Some(b) = crate::build::named(BOT_BUILD) else { return false };
        let b = b.in_form(form);
        let k = crate::kits::KITS[usize::from(kit)];
        let name = format!("Bot {n}");
        let at = self.safest(inner, id);
        let seed = now ^ (u64::from(id) << 32);
        let stance = self.db.read(|r| r.stance.get(&id)).ok().flatten();
        let corpse = stance.as_ref().map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad));
        let who = bot_who(n);
        let seat = DmSeat { who: who.clone(), name: name.clone(), build: BOT_BUILD.into(), form, kit, bot: n, life_ms: now, dead_ms: None, back_ms: None };
        let s = match lay_and_seat(&self.db, id, &corpse, now, &seat, &b, &k, seed, at, outfit, self.guns) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("dm: could not make {name}: {e}");
                return false;
            }
        };
        self.anew(id, Some(&s), now);
        let mut seen = VecDeque::new();
        seen.push_back((now, Pose::rest(s.pos_mm, s.yaw_mrad)));
        inner.slots.insert(
            id,
            Slot {
                who: who.clone(),
                name: name.clone(),
                socks: 0,
                left: None,
                seen,
                rtt: None,
                came: true,
                build: BOT_BUILD.into(),
                form,
                kit,
                life_ms: now,
                dead: None,
                back_ms: None,
                made_conn: 0,
                shoved: None,
                poise: crate::push::Poise::default(),
                bot: Some(n),
                leaving: false,
                gave_in: false,
                outfit: None,
            },
        );
        println!("dm: {name} plays body {id}");
        let roster = roster_frame(inner);
        send_all(inner, &roster);
        send_to(inner, id, &respawn_line(id, &s));
        true
    }

    /// (Slice 5) The match over: the arena made fresh (`R`'s reset: the
    /// corpses, pieces, blood, marks and lying items gone, the racks
    /// refilled, the weather and hour drawn again), every seat's body made
    /// anew at a safe spawn, every tally at zero; every page told.
    fn fresh(&self, inner: &mut Inner, now: u64) {
        let mut made: Vec<(BodyId, String, crate::build::Build, crate::kits::Kit, [i32; 4], Outfit)> = Vec::new();
        let mut placed: Vec<[i32; 3]> = Vec::new();
        // (rules as data, slice 6: the old match's heat goes with its deaths)
        crate::motion::of(&self.db).set_heat(&BTreeMap::new(), true);
        (inner.heat_after, inner.heat_ms) = (Some((now, BodyId::MAX)), now);
        let ids: Vec<BodyId> = inner.slots.keys().copied().collect();
        for id in ids {
            for s in inner.slots.values_mut() {
                s.dead = Some(now); // (none counts as living while placed)
            }
            let at = self.safest_among(inner, id, &placed);
            let Some(slot) = inner.slots.get(&id) else { continue };
            let (Some(b), Some(k)) = (crate::build::named(&slot.build), crate::kits::KITS.get(usize::from(slot.kit)).copied()) else { continue };
            let at = at.unwrap_or([0, 0, 0, 0]);
            placed.push([at[0], at[1], at[2]]);
            // (shellshock: a bot draws its outfit again)
            let outfit = if slot.bot.is_some() && self.guns { bot_outfit(splitmix(&mut inner.roll)) } else { slot.outfit };
            made.push((id, slot.name.clone(), b.in_form(slot.form), k, at, outfit));
        }
        // (rules as data, slice 5: the seats begin new lives, every tally at
        // zero, a new clock; the match's deaths cleared with the corpses)
        let conn = inner.next_conn;
        for s in inner.slots.values_mut() {
            (s.dead, s.back_ms, s.life_ms) = (None, None, now);
            s.seen.clear();
            s.made_conn = conn;
        }
        let seats: Vec<(BodyId, DmSeat)> = inner.slots.iter().map(|(id, s)| (*id, s.seat())).collect();
        let clock = self.match_row().clock_ms;
        // (the bodies made in a transaction after the reset's: in one, a new
        // body's views kept the old one's harm; see [`lay_and_seat`])
        // (the reset's biggest writes, the corpses and the marks on the
        // arena, made ahead in small transactions: in the reset's one they
        // took it over fold3's 64 MB limit)
        let t = std::time::Instant::now();
        match clear_ahead(&self.db) {
            Ok(n) => println!("dm: {n} corpses and pieces cleared ahead of the reset in {} ms", t.elapsed().as_millis()),
            Err(e) => eprintln!("dm: could not clear ahead of the reset: {e}"),
        }
        let t_reset = std::time::Instant::now();
        let (mut t_unmade, mut t_made) = (None, None);
        let r = self
            .db
            .write(|tx| {
                fresh_in(tx)?;
                for (id, seat) in &seats {
                    tx.dm_seats.upsert(*id, seat.clone())?;
                    tx.dm_players.upsert(seat.who.clone(), seat.name.clone())?;
                }
                tx.dm_match.upsert(0, DmMatch { clock_ms: clock, began_ms: now, ending_ms: None })
            })
            .and_then(|()| {
                t_unmade = Some(std::time::Instant::now());
                unmake_fighters(&self.db)
            })
            .and_then(|()| {
                t_made = Some(std::time::Instant::now());
                self.db.write(|tx| {
                    let mut out = Vec::new();
                    for (id, name, b, k, at, outfit) in &made {
                        out.push((*id, make_dressed(tx, *id, name, b, k, now ^ (u64::from(*id) << 32), Some(*at), *outfit, self.guns)?));
                    }
                    Ok(out)
                })
            });
        let stances = r.unwrap_or_else(|e| {
            eprintln!("dm: could not make the arena fresh: {e}");
            Vec::new()
        });
        for (id, s) in &stances {
            self.anew(*id, Some(s), now);
        }
        // (shellshock: a new round's guns and ammo boxes, somewhere new)
        if self.guns {
            strew_round(&self.db, splitmix(&mut inner.roll), now);
        }
        let ms = |a: Option<std::time::Instant>, b: Option<std::time::Instant>| a.zip(b).map_or(0, |(a, b)| (b - a).as_millis());
        let now_i = Some(std::time::Instant::now());
        println!(
            "dm: a new match begins (the arena reset in {} ms, the duel's bodies taken away in {} ms, the seats' bodies made in {} ms)",
            ms(Some(t_reset), t_unmade),
            ms(t_unmade, t_made),
            ms(t_made, now_i)
        );
        // (slice 4: the pages load again; the bots' host is told each bot's place)
        inner.outs.retain(|(_, b, out)| *b == HOST || out.text("dm-respawn"));
        for (id, s) in stances {
            if let Some(slot) = inner.slots.get_mut(&id).filter(|s| s.bot.is_some()) {
                slot.seen.push_back((now, Pose::rest(s.pos_mm, s.yaw_mrad)));
                send_to(inner, id, &respawn_line(id, &s));
            }
        }
    }

    /// (Slice 5) The scoreboard frame now (see [`board_frame`]), from the
    /// match's row and views (rules as data, slice 5).
    fn board_in(&self, inner: &Inner, now: u64, row: &DmMatch, match_ms: u64, goal: u64) -> String {
        let upto = row.ending_ms.unwrap_or(now);
        let mut scores = self.db.read(scores_in).unwrap_or_else(|e| {
            eprintln!("dm: could not read the scores: {e}");
            BTreeMap::new()
        });
        // (a life still going counts as long as it has lasted; its growth
        // is not read until it ends)
        for s in inner.slots.values() {
            if s.dead.is_none()
                && let Some(sc) = scores.get_mut(&s.who)
            {
                sc.longest_ms = sc.longest_ms.max(upto.saturating_sub(s.life_ms));
            }
        }
        let seated: Vec<&str> = inner.slots.values().map(|s| s.who.as_str()).collect();
        let left_ms = match row.ending_ms {
            None => (row.began_ms + match_ms).saturating_sub(now),
            Some(at) => (at + self.knob("dm.end_s", 20).max(0) as u64 * 1000).saturating_sub(now),
        };
        board_frame(&scores, &seated, row.ending_ms.is_some(), left_ms, goal)
    }

    /// (Slice 5) What a page is told as it comes: the scoreboard and the
    /// death lines of the last few seconds.
    pub fn greet(&self) -> Vec<String> {
        let now = now_ms();
        let (match_ms, goal) = (self.knob("dm.match_s", 600).max(0) as u64 * 1000, self.knob("dm.kills", 15).max(0) as u64);
        let inner = self.lock();
        let row = self.match_row();
        let mut out = vec![self.board_in(&inner, now, &row, match_ms, goal)];
        // (rules as data, slice 5: the kill feed, the newest deaths, and
        // the end's line while it shows)
        let lines = self
            .db
            .read(|r| -> fold3::Result<Vec<(u64, String)>> {
                let mut lines: Vec<(u64, String)> = Vec::new();
                for row in r.dm_deaths.iter_rev().take(LOG_KEEP) {
                    let ((t, _), d) = row?;
                    lines.push((t, d.line));
                }
                lines.reverse();
                if let Some(at) = row.ending_ms {
                    lines.push((at, end_line(&scores_in(r)?)));
                }
                Ok(lines)
            })
            .unwrap_or_default();
        let skip = lines.len().saturating_sub(LOG_KEEP);
        for (t, line) in lines.into_iter().skip(skip) {
            if now.saturating_sub(t) < 8_000 {
                out.push(format!("dm-log\n{line}"));
            }
        }
        out
    }

    /// The roster frame now.
    pub fn roster(&self) -> String {
        roster_frame(&self.lock())
    }
}

/// (Rules as data, slice 5) The longest the poses frame's clock runs before
/// it is begun again at a server's start (its u32 of ms wraps at 49 days).
const CLOCK_MAX_MS: u64 = 40 * 24 * 3_600_000;

/// (Rules as data, slice 5) The seats a restart finds, as slots: each
/// human's waiting for its page (`FIRST_SOCKET`); each bot's taken away (a
/// dead one laid down where it died, a living one whole) and its seat
/// freed.
fn carry_on(db: &Db<Arena>, now: u64) -> fold3::Result<BTreeMap<BodyId, Slot>> {
    let seats: Vec<(BodyId, DmSeat)> = db.read(|r| r.dm_seats.iter().collect::<fold3::Result<_>>())?;
    let mut slots = BTreeMap::new();
    for (id, seat) in seats {
        if seat.bot == 0 {
            let mut slot = Slot::of(&seat);
            slot.left = Some(Instant::now());
            slots.insert(id, slot);
            continue;
        }
        db.write(|tx| {
            tx.dm_seats.remove(&id)?;
            let (here, dead, stance, died) = {
                let r = tx.read();
                (r.bodies.contains(&id)?, r.deaths.get(&id)?.is_some(), r.stance.get(&id)?, died_pose(&r, id)?)
            };
            if !here {
                return Ok(());
            }
            if dead {
                let at = died.unwrap_or_else(|| stance.map_or(Pose::rest([0, 0, 0], 0), |s| Pose::rest(s.pos_mm, s.yaw_mrad)));
                crate::fighters::lay_in_match(tx, id, &at, now)
            } else {
                crate::fighters::unmake(tx, id)
            }
        })?;
        println!("dm: {} taken away at the restart", seat.name);
    }
    Ok(slots)
}

/// (Rules as data, slice 5) How body `id` lay at its last death in the
/// match, from its `dm_deaths` row.
fn died_pose(r: &crate::schema::ArenaRead<'_>, id: BodyId) -> fold3::Result<Option<Pose>> {
    for row in r.dm_deaths.iter_rev() {
        let ((_, body), d) = row?;
        if body == id {
            return Ok(Pose::from_ints(&d.pose));
        }
    }
    Ok(None)
}

/// (Rules as data, slice 5) Every browser's tally, from the match's views:
/// the board (every player and its kills, most first), its deaths, its
/// best life, its name.
fn scores_in(r: &crate::schema::ArenaRead<'_>) -> fold3::Result<BTreeMap<String, Score>> {
    let mut out: BTreeMap<String, Score> = BTreeMap::new();
    for row in r.dm_board.desc() {
        let (who, kills) = row?;
        out.entry(who).or_default().kills = u32::try_from(kills.max(0)).unwrap_or(u32::MAX);
    }
    for row in r.dm_players.iter() {
        let (who, name) = row?;
        out.entry(who).or_default().name = name;
    }
    for row in r.dm_died.iter() {
        let (who, n) = row?;
        out.entry(who).or_default().deaths = u32::try_from(n.max(0)).unwrap_or(u32::MAX);
    }
    for row in r.dm_lives.iter() {
        let (who, (longest, grown)) = row?;
        let s = out.entry(who).or_default();
        (s.longest_ms, s.grown_ppm) = (longest, grown);
    }
    Ok(out)
}

/// (Rules as data, slice 5) Body `id` laid where it lies (when it stands
/// in the store) and made anew, seated as `seat` (its browser's name kept
/// with it): two transactions, as `fighters::lay_and_make`.
#[allow(clippy::too_many_arguments)]
/// (Late deaths) Whether a bot's corpse is laid at its death rather than at
/// its respawn: the guns-only match's native bots. Since slice 6e the
/// native bots fall on death by their own ragdoll (as the Node helper's
/// did), so melee's are not laid early; Shellshock keeps the early corpse
/// until a playtest says the ragdoll there is as good.
fn lays_at_death(guns: bool) -> bool {
    guns && crate::native_bots::wanted(guns)
}

fn lay_and_seat(db: &Db<Arena>, id: BodyId, corpse: &Pose, now_ms: u64, seat: &DmSeat, build: &crate::build::Build, kit: &crate::kits::Kit, seed: u64, at: Option<[i32; 4]>, outfit: Outfit, guns: bool) -> fold3::Result<crate::schema::Stance> {
    db.write(|tx| if tx.read().bodies.contains(&id)? { crate::fighters::lay_in_match(tx, id, corpse, now_ms) } else { Ok(()) })?;
    db.write(|tx| {
        let s = make_dressed(tx, id, &seat.name, build, kit, seed, at, outfit, guns)?;
        tx.dm_seats.upsert(id, seat.clone())?;
        tx.dm_players.upsert(seat.who.clone(), seat.name.clone())?;
        Ok(s)
    })
}

/// `dm`: one `<id> <name>` line per body in the match.
fn roster_frame(inner: &Inner) -> String {
    let mut out = String::from("dm\n");
    for (id, s) in &inner.slots {
        out.push_str(&format!("{id} {}\n", s.name));
    }
    out
}

/// (2026-12-23: the live wheel held 12,367 items, and every page joining
/// was sent them all, 70 MB unpacked) The packs, outfits and grenades of the
/// match over, on the dead and on the living: the reset puts back only the
/// arena's own items and leaves these, whose ids begin at
/// [`crate::gear::PACK_FIRST`], so each match added its own to the last's.
/// The seats' bodies are dressed anew after it.
fn clear_worn_ahead(db: &Db<Arena>) -> fold3::Result<()> {
    let ids: Vec<ItemId> = db.read(|r| r.items.range(crate::gear::PACK_FIRST..).map(|row| row.map(|(id, _)| id)).collect::<fold3::Result<_>>())?;
    remove_items(db, &ids)
}

/// Items `ids` and their voxels taken away, a few to a transaction.
fn remove_items(db: &Db<Arena>, ids: &[ItemId]) -> fold3::Result<()> {
    for chunk in ids.chunks(ITEMS_PER_WRITE) {
        db.write(|tx| {
            for id in chunk {
                if tx.items.get(id)?.is_some() {
                    tx.items.remove(id)?;
                    crate::items::forget(tx, *id)?;
                }
            }
            Ok(())
        })?;
    }
    Ok(())
}

/// (2026-12-23) The packs, outfits and grenades nobody holds: what holds
/// each (a body, a loose item, a pack or gun) is itself gone. Matches
/// before [`clear_worn_ahead`] left thousands of these in the live stores.
fn ownerless(r: &crate::schema::ArenaRead<'_>) -> fold3::Result<Vec<ItemId>> {
    let mut out = Vec::new();
    for row in r.items.range(crate::gear::PACK_FIRST..) {
        let (id, mut at) = row.map(|(id, i)| (id, i.at))?;
        // (a grenade in a pack on a body is two steps deep)
        let held = 'held: {
            for _ in 0..8 {
                match crate::schema::holder_of(&at) {
                    Holder::Body(b) => break 'held r.bodies.contains(&b)?,
                    Holder::Floor(b) => break 'held r.pieces.contains(&b)?,
                    Holder::Item(of) => match r.items.get(&of)? {
                        Some(i) => at = i.at,
                        None => break 'held false,
                    },
                    Holder::Rack(_) | Holder::Air | Holder::Room => break 'held true,
                }
            }
            true
        };
        if !held {
            out.push(id);
        }
    }
    Ok(out)
}

/// Items [`clear_worn_ahead`] removes in one transaction (a piece of an
/// outfit is a few thousand voxels at most).
const ITEMS_PER_WRITE: usize = 32;

/// Rows of an arena-wide table [`clear_ahead`] removes in one transaction.
const DRAIN_PER_WRITE: usize = 20_000;

/// What [`fresh_in`] would clear that can grow without bound in a match,
/// cleared ahead of it in small transactions: the loose bodies (corpses,
/// cut pieces), then the arena's marks, blood and changes and the weather
/// grid. Returns how many loose bodies went.
fn clear_ahead(db: &Db<Arena>) -> fold3::Result<usize> {
    let n = crate::bodies::clear_loose_ahead(db)?;
    clear_worn_ahead(db)?;
    macro_rules! drain {
        ($t:ident) => {
            loop {
                let keys: Vec<_> = db.read(|r| r.$t.iter().take(DRAIN_PER_WRITE).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>())?;
                if keys.is_empty() {
                    break;
                }
                db.write(|tx| {
                    for k in &keys {
                        tx.$t.remove(k)?;
                    }
                    Ok(())
                })?;
            }
        };
    }
    drain!(paint_arena);
    drain!(paint_place);
    drain!(place_changes);
    drain!(grid_cells);
    drain!(harms);
    Ok(n)
}

/// (Slice 5) The arena made fresh in `tx`, for a match: `R`'s reset, then
/// every body of the duel's two it makes taken away (the seats' bodies are
/// made by the caller), and a life marked in progress (growth counts).
/// (Rules as data, slice 5) The match's deaths and players cleared with
/// the corpses (the caller writes the new match's rows).
fn fresh_in(tx: &mut crate::schema::ArenaWrite<'_>) -> fold3::Result<()> {
    tx.dm_deaths.clear()?;
    tx.dm_players.clear()?;
    crate::bodies::reset_for_match(tx)?;
    tx.tuning.upsert(crate::build::CHOSEN_KEY.to_string(), 1)
}

/// (Shellshock lag) The duel's two bodies that [`fresh_in`]'s reset made
/// taken away again, in a transaction of their own after it: in the
/// reset's, each of their items' voxels removed after its many writes cost
/// time that grew with them (the reset ran 5.5 s live, 27 s on one core).
fn unmake_fighters(db: &Db<Arena>) -> fold3::Result<()> {
    // (one body a transaction: their items' voxels removed in one grew
    // slower with each)
    for body in crate::bodies::FIGHTERS {
        if db.read(|r| r.bodies.contains(&body))? {
            db.write(|tx| crate::fighters::unmake(tx, body))?;
        }
    }
    Ok(())
}

/// The death lines a page is told as it comes, at most (with the end's).
const LOG_KEEP: usize = 8;

/// (Rules as data, slice 5) The line the match's end says.
fn end_line(scores: &BTreeMap<String, Score>) -> String {
    best(scores).map_or_else(|| "The match is over".to_string(), |(_, s)| format!("The match is over: {} wins", s.name))
}

/// The best of `scores`: the most kills, then the fewest deaths.
fn best(scores: &BTreeMap<String, Score>) -> Option<(&String, &Score)> {
    scores.iter().filter(|(_, s)| s.kills > 0).max_by_key(|(_, s)| (s.kills, std::cmp::Reverse(s.deaths)))
}

/// (Slice 5) `dm-board`: `<play|end> <left_ms> <goal kills>`, then a line
/// per browser, the most kills first: `<kills> <deaths> <longest life ms>
/// <grown ppm> <seated 0|1> <name>`.
pub fn board_frame(scores: &BTreeMap<String, Score>, seated: &[&str], over: bool, left_ms: u64, goal: u64) -> String {
    let mut rows: Vec<(&String, &Score)> = scores.iter().collect();
    rows.sort_by_key(|(_, s)| (std::cmp::Reverse(s.kills), s.deaths));
    let mut out = format!("dm-board\n{} {left_ms} {goal}\n", if over { "end" } else { "play" });
    for (who, s) in rows {
        out.push_str(&format!("{} {} {} {} {} {}\n", s.kills, s.deaths, s.longest_ms, s.grown_ppm, u8::from(seated.contains(&who.as_str())), s.name));
    }
    out
}

fn send_to(inner: &mut Inner, body: BodyId, text: &str) {
    // (slice 4: a bot's lines to the helper's socket; bots over both cores:
    // the helper that plays it)
    if inner.slots.get(&body).is_some_and(|s| s.bot.is_some()) {
        let part = host_of(inner, body);
        let Inner { outs, host_conns, .. } = inner;
        outs.retain(|(c, b, out)| *b != HOST || host_conns.get(c).copied().unwrap_or(0) != part || out.text(text));
    } else {
        inner.outs.retain(|(_, b, out)| *b != body || out.text(text));
    }
}

/// (Bots over both cores) The helper that plays bot `body` (the first,
/// before one is chosen).
fn host_of(inner: &Inner, body: BodyId) -> u8 {
    inner.bot_host.get(&body).copied().unwrap_or(0)
}

/// (Slice 4) The body a bot is made in, and its form and kit drawn: either
/// form, any of the kits.
const BOT_BUILD: &str = "slight";
/// (Shellshock) The guns-only match's store made so: every weapon on a
/// rack taken away (only guns are fought with, and those come with the
/// kits), and the bots' minds kept to their guns (`clone.gear`,
/// `clone.armour` and `clone.throw` off).
fn guns_only(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let racked: Vec<ItemId> = tx
            .read()
            .items
            .iter()
            .filter_map(|row| match row {
                Ok((id, crate::schema::ItemRow { at: crate::schema::Place::Rack(_), .. })) => Some(Ok(id)),
                Ok(_) => None,
                Err(e) => Some(Err(e)),
            })
            .collect::<fold3::Result<_>>()?;
        for id in racked {
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
        Ok(())
    })?;
    for key in ["clone.gear", "clone.armour", "clone.throw"] {
        if let Err(e) = crate::tuning::set(db, key, 0) {
            eprintln!("shellshock: could not set {key}: {e}");
        }
    }
    Ok(())
}

/// (Shellshock) [`crate::strew::strew`], said in the log.
fn strew_round(db: &Db<Arena>, seed: u64, now: u64) {
    let t = std::time::Instant::now();
    match crate::strew::strew(db, seed, now) {
        Ok(n) => println!("shellshock: {n} guns and ammo boxes strewn in {} ms", t.elapsed().as_millis()),
        Err(e) => eprintln!("shellshock: could not strew guns and ammo: {e}"),
    }
}

fn draw_bot(roll: &mut u64, guns: bool) -> (u8, u8, Outfit) {
    let r = splitmix(roll);
    // (shellshock: among the match's own kits, and an outfit over it)
    let kits = crate::kits::offered(guns);
    ((r % u64::from(crate::sculpt::FEMALE + 1)) as u8, kits[((r >> 8) % kits.len() as u64) as usize], if guns { bot_outfit(r >> 24) } else { None })
}

/// (Shellshock) What a bot wears in place of its kit's suit: an outfit's
/// name, or none (the kit's own suit).
type Outfit = Option<&'static str>;

/// (Shellshock) The modern armour a bot draws each life, by family (the
/// owner, 2026-12-16: tactical, counter-terrorist and power armour, made
/// to turn rounds): tactical plate carriers and helmets (aramid); the
/// response team's (aramid); the powered suits (ceramic) and the visor
/// rig, or the kit's own black power armour (`None`). The insurgents are
/// left out: they wear no armour that stops a round.
pub const BOT_OUTFITS: [&[Outfit]; 3] = [
    &[Some("tactical"), Some("tactical-urban"), Some("tactical-arctic")],
    &[Some("response-swat"), Some("response-gasmask"), Some("response-ranger"), Some("response-cap")],
    &[
        None,
        Some("powered-scout"),
        Some("powered-marine"),
        Some("powered-heavy"),
        Some("powered-recon"),
        Some("powered-medic"),
        Some("powered-engineer"),
        Some("powered-vanguard"),
        Some("powered-salvage"),
        Some("visor-rig"),
    ],
];

/// (Shellshock) Outfit `name` when it is one of [`BOT_OUTFITS`]' (the
/// armour a player may choose), else none.
pub fn modern(name: &str) -> Outfit {
    BOT_OUTFITS.iter().flat_map(|f| f.iter()).flatten().find(|o| **o == name).copied()
}

/// (Shellshock) A bot's outfit drawn from `r`: a family, then one of it.
pub fn bot_outfit(r: u64) -> Outfit {
    let family = BOT_OUTFITS[(r % BOT_OUTFITS.len() as u64) as usize];
    family[((r >> 4) % family.len() as u64) as usize]
}

/// (Shellshock) Body `id` made in `kit` (as `fighters::make_in`), wearing
/// `outfit` in place of the kit's suit when it has one, and (`guns`) hand
/// grenades on its belt.
#[allow(clippy::too_many_arguments)]
fn make_dressed(tx: &mut crate::schema::ArenaWrite<'_>, id: BodyId, name: &str, build: &crate::build::Build, kit: &crate::kits::Kit, seed: u64, at: Option<[i32; 4]>, outfit: Outfit, guns: bool) -> fold3::Result<crate::schema::Stance> {
    // (crippling, round 2: in Shellshock every fighter wears hand grenades)
    let grenades = if guns { crate::grenade::START } else { 0 };
    let Some(fit) = outfit.and_then(crate::outfits::outfit) else {
        let s = crate::fighters::make_in(tx, id, name, build, kit, seed, at)?;
        crate::grenade::stock(tx, id, grenades)?;
        return Ok(s);
    };
    // (its kit's weapons and no suit: a suit just put on is not yet seen
    // as worn in this transaction, to be taken off again)
    let bare = crate::kits::Kit { armour: [crate::armour::NONE; crate::armour::PIECES], ..*kit };
    let s = crate::fighters::make_in(tx, id, name, build, &bare, seed, at)?;
    crate::outfits::wear(tx, id, fit, build)?;
    crate::grenade::stock(tx, id, grenades)?;
    Ok(s)
}

/// (Slice 4) `dm-respawn` to the bots' host: `<body> <x y z mm> <yaw mrad>`.
fn respawn_line(id: BodyId, s: &crate::schema::Stance) -> String {
    format!("dm-respawn\n{id} {} {} {} {}", s.pos_mm[0], s.pos_mm[1], s.pos_mm[2], s.yaw_mrad)
}

/// (Slice 4) `dm-bots`: the bot bodies the helper's socket plays.
/// (Bots over both cores: helper `part`'s share of the bots `told`.)
fn bots_frame(told: &[(BodyId, u8)], part: u8) -> String {
    let ids: Vec<String> = told.iter().filter(|(_, p)| *p == part).map(|(id, _)| id.to_string()).collect();
    format!("dm-bots\n{}", ids.join(" "))
}

impl Match {
    /// (Shellshock) A round fired on page `conn` (`dm-fire <body> <round>
    /// <from mm> <vel mm/s>`), to every other page: each flies it as a
    /// tracer only (the firing page alone judges what it meets).
    pub fn fired(&self, conn: u64, body: BodyId, round: ItemId, from: [i32; 3], vel: [i32; 3]) {
        let line = format!("dm-fire\n{body} {round} {} {} {} {} {} {}", from[0], from[1], from[2], vel[0], vel[1], vel[2]);
        let mut inner = self.lock();
        inner.outs.retain(|(c, _, out)| *c == conn || out.text(&line));
    }

    /// (Crippling, round 2) A hand grenade thrown on page `conn`, to every
    /// other page as [`Match::fired`]'s tracer, marked a grenade (a last
    /// `1`) and the ms `fuse_ms` left on its fuse: it bounces there too, and
    /// bursts when its fuse is out.
    pub fn lobbed(&self, conn: u64, body: BodyId, item: ItemId, from: [i32; 3], vel: [i32; 3], fuse_ms: u64) {
        let line = format!("dm-fire\n{body} {item} {} {} {} {} {} {} 1 {fuse_ms}", from[0], from[1], from[2], vel[0], vel[1], vel[2]);
        let mut inner = self.lock();
        inner.outs.retain(|(c, _, out)| *c == conn || out.text(&line));
    }
}

impl Match {
    /// (Blades turned by armour, shown) A blow's `glanced` frame
    /// (`wire::glanced`) to every page but the striking one's (`conn`) and
    /// the bots' helpers (sparks and sound are for eyes and ears).
    pub fn glanced(&self, conn: u64, line: &str) {
        let mut inner = self.lock();
        inner.outs.retain(|(c, b, out)| *c == conn || *b == HOST || out.text(line));
    }
}

fn send_all(inner: &mut Inner, text: &str) {
    inner.outs.retain(|(_, _, out)| out.text(text));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_bots_build_the_same_arena_as_the_match() {
        use clash_bots::{net, page::place as bot_place};
        for name in [PLACE, CRYPT_PLACE, GUNS_PLACE] {
            let _here = crate::place::Here::set(crate::place::index_of(name).unwrap());
            let frame = crate::place::frame(&[]);
            let text = crate::place::frame_with_plan(&frame);
            let Some(net::Msg::Place { blocks, digest, plan, .. }) = net::decode_text(&text) else {
                panic!("{name} did not reach the bot as a place frame");
            };
            let b = bot_place::parse(&plan).and_then(bot_place::build).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!((b.count as i64, i64::from(b.digest)), (blocks, digest), "{name}");
        }
    }

    #[test]
    fn helpers_follow_occupied_shards_through_retirement_and_reconnect() {
        let slot = |n| Slot::of(&DmSeat { bot: n, ..DmSeat::default() });
        let mut inner = Inner::default();
        inner.slots.insert(1, slot(0));
        inner.assign_helpers(4);
        assert!(inner.helpers.is_empty()); // human only
        inner.slots.insert(2, slot(1));
        inner.slots.insert(3, slot(2));
        inner.assign_helpers(4);
        assert_eq!(inner.helpers.len(), 2);
        inner.host_conns.insert(10, 0);
        inner.host_conns.insert(11, 1);
        inner.slots.remove(&2);
        inner.slots.get_mut(&3).unwrap().leaving = true;
        inner.assign_helpers(4);
        assert_eq!(inner.helpers.keys().copied().collect::<Vec<_>>(), [1]);
        assert!(inner.host_plays(11, 1, 3));
        assert!(!inner.host_conns.contains_key(&10));
        inner.slots.remove(&3);
        inner.assign_helpers(4);
        assert!(inner.helpers.is_empty() && inner.host_conns.is_empty());
        inner.slots.insert(2, slot(1));
        inner.assign_helpers(4);
        inner.host_conns.insert(12, 0);
        assert!(inner.host_plays(12, 0, 2));
        assert!(!inner.host_plays(10, 0, 2));
    }

    #[test]
    fn bots_leave_room_for_humans_before_refilling() {
        let db = crate::schema::memory();
        let limit = || db.read(|r| crate::tuning::value_in(r, "dm.bots")).unwrap() / 1000;
        let mut inner = Inner::default();
        let now = Instant::now();
        assert_eq!(limit(), DEFAULT_BOTS);
        assert_eq!(inner.wanted_bots(6, 1, limit(), 0, now), 3);
        crate::tuning::set(&db, "dm.bots", 5000).unwrap();
        assert_eq!(inner.wanted_bots(6, 1, limit(), 0, now), 5);
        assert_eq!(inner.wanted_bots(6, 6, limit(), 0, now), 0);
        inner.refill_after = Some(now + BOT_REFILL_DELAY);
        assert_eq!(inner.wanted_bots(6, 3, limit(), 2, now), 2);
        assert_eq!(inner.wanted_bots(6, 3, limit(), 2, now + BOT_REFILL_DELAY), 3);
        inner.waiting.insert("next".into(), now);
        assert_eq!(inner.wanted_bots(6, 4, limit(), 2, now), 1);
        crate::tuning::set(&db, "dm.bots", 0).unwrap();
        assert_eq!(inner.wanted_bots(6, 1, limit(), 2, now), 0);
        // (16 fighters) sixteen seats: fifteen bots round one human
        inner.waiting.clear();
        crate::tuning::set(&db, "dm.bots", 15000).unwrap();
        assert_eq!(inner.wanted_bots(16, 1, limit(), 0, now + BOT_REFILL_DELAY), 15);
        assert_eq!(inner.wanted_bots(6, 1, limit(), 0, now + BOT_REFILL_DELAY), 5);
    }

    #[test]
    fn a_match_preserves_a_fall_already_shown_by_the_player() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        for (body, pitch_mrad, roll_mrad) in [(1, -1571, 0), (2, 0, 1571)] {
            let pose = Pose { pitch_mrad, roll_mrad, ..Pose::rest([0, 0, 0], 300) };
            db.write(|tx| crate::fighters::lay_in_match(tx, body, &pose, 1)).unwrap();
            let p = db.read(|r| r.pieces.iter().map(Result::unwrap).find(|(_, p)| p.origin == body && p.kind == crate::schema::Kind::Body)).unwrap().1;
            assert_eq!(p.frozen, pose.ints());
            assert!(p.rested, "a prone fighter should stay at rest");
        }
    }

    /// (Shellshock) A bot made in a drawn outfit wears it in place of its
    /// kit's suit, and dies in it: made again, its corpse still wears the
    /// last life's and the new body a fresh one.
    #[test]
    fn a_bot_wears_its_outfit_and_its_corpse_keeps_it() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let b = crate::build::named(BOT_BUILD).unwrap();
        let k = crate::kits::KITS[usize::from(crate::kits::offered(true)[0])];
        let make = |seed| db.write(|tx| make_dressed(tx, 3, "Bot 1", &b, &k, seed, Some([0, 0, 0, 0]), Some("response-swat"), true));
        let worn = |body| {
            db.read(|r| -> fold3::Result<Vec<String>> {
                Ok(crate::items::held(r, crate::schema::Holder::Body(body))?.into_iter().filter(|(_, i)| matches!(i.at, crate::schema::Place::Armour { .. })).map(|(_, i)| i.weapon).collect())
            })
            .unwrap()
        };
        make(1).unwrap();
        let first = worn(3);
        let n = crate::outfits::outfit("response-swat").unwrap().items.len();
        assert_eq!(first.len(), n, "{first:?}");
        assert!(first.iter().all(|w| w.starts_with("outfit:response-swat:")), "{first:?}");
        assert!(db.read(|r| r.suits.get(&3)).unwrap().is_none());
        db.write(|tx| crate::fighters::lay_in_match(tx, 3, &Pose::rest([0, 0, 0], 0), 0)).unwrap();
        make(2).unwrap();
        let corpse = db.read(|r| r.bodies.iter().map(|b| b.map(|(id, _)| id)).collect::<fold3::Result<Vec<_>>>()).unwrap().into_iter().max().unwrap();
        let row = db.read(|r| r.pieces.get(&corpse)).unwrap().unwrap();
        assert!(!row.rested, "the last standing pose must fall without another hit");
        let folded = Pose { roll_mrad: 1571, ..Pose::rest([0, 0, 0], 0) };
        crate::bodies::set_rest_posed(&db, corpse, crate::bodies::STILL, Some(&folded)).unwrap();
        let saved = db.read(|r| r.pieces.get(&corpse)).unwrap().unwrap();
        assert!(saved.rested);
        assert_eq!(saved.frozen, folded.ints());
        assert_eq!(worn(corpse).len(), n, "the corpse keeps its outfit");
        assert_eq!(worn(3).len(), n, "the new body wears a fresh one");
        // every family's names are outfits
        assert!(BOT_OUTFITS.iter().flat_map(|f| f.iter()).flatten().all(|o| crate::outfits::outfit(o).is_some()));
    }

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
        let row = |x: i32, z: i32| crate::motion::Moved { pos_mm: [x, 0, z], ..Default::default() };
        // it walked from x 0 to x 4 m over 400 ms
        let seen: Vec<(u64, crate::motion::Moved)> = (0..=4).map(|i| (1_000 + 100 * i, row(1_000 * i as i32, 0))).collect();
        // seen where it is now, or 200 ms ago, by a page 300 ms behind
        assert!(passed_near(&seen, [4_000, 0, 0], 1_100, 1_400, 500));
        assert!(passed_near(&seen, [2_100, 0, 0], 1_100, 1_400, 500));
        // between two poses: on the way, not only at them
        assert!(passed_near(&seen, [2_500, 0, 450], 1_100, 1_400, 500));
        // where it was when the window began (between two poses)
        assert!(passed_near(&seen, [1_500, 0, 0], 1_150, 1_400, 500));
        // where it was 400 ms ago, by a page whose lag is 100 ms: no
        assert!(!passed_near(&seen, [0, 0, 0], 1_300, 1_400, 500));
        // nowhere it has been
        assert!(!passed_near(&seen, [2_000, 0, 3_000], 900, 1_400, 500));
        // standing still since long before: where it stands
        assert!(passed_near(&seen, [4_200, 0, 0], 3_000, 3_300, 500));
        assert!(!passed_near(&seen, [3_000, 0, 0], 3_000, 3_300, 500));
        // never seen: anywhere
        assert!(passed_near(&[], [9_000, 0, 0], 0, 10, 500));
    }

    /// (Rules as data, slice 3) A blow is checked where its target was
    /// when the attacker saw it, by the motion store's poses and the
    /// attacker's round trip: a place fair at that view is taken, a place
    /// the target had already left is refused, at 0, 80 and 200 ms; a page
    /// slower than `dm.lag_ms` is not waited for.
    #[test]
    fn a_blow_is_checked_where_the_target_was_when_the_attacker_saw_it() {
        let dir = std::env::temp_dir().join(format!("dm-lag-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let (b, _) = m.join("bbb", "Bo", "slight", 1, 1).unwrap();
        let (c, cy) = m.join("ccc", "Cy", "slight", 0, 0).unwrap();
        let cy = cy.pos_mm;
        let motion = crate::motion::of(m.db());
        let now = now_ms();
        // Bo stood at x 0 until 600 ms ago, then ran along x at 10 m/s,
        // a pose every 33 ms (6 m by now); Cy has stood where it was made
        let x = |t: u64| i32::try_from(10 * t.saturating_sub(now - 600)).unwrap();
        let mut t = now - 1_500;
        while t <= now {
            motion.pose(b, t, &Pose::rest([x(t), 0, 0], 0));
            t += 33;
        }
        motion.pose(b, now, &Pose::rest([x(now), 0, 0], 0));
        motion.sync();
        let blow = |targets: &[(BodyId, [i32; 3])]| Request {
            attacker: a,
            weapon: "broadsword".into(),
            attack: "light".into(),
            variant: "slash".into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 200,
            path: Vec::new(),
            targets: targets.iter().map(|(body, at)| crate::strike::Target { body: *body, at: Placement::Posed(Pose::rest(*at, 0)) }).collect(),
            weapons: Vec::new(),
            hand: None,
        };
        for lag in [0u64, 80, 200] {
            m.pong(a, 1_000, 1_000 + lag);
            // it drew Bo `dm.interp_ms` (100) behind, a round trip ago
            let view = now - 100 - lag;
            assert_eq!(m.check_blow(a, &blow(&[(b, [x(view), 0, 0])]), now), Ok(()), "fair at {lag} ms");
            // a little either side of that view (the jitter), or where Bo is now
            assert_eq!(m.check_blow(a, &blow(&[(b, [x(view) - 900, 0, 0])]), now), Ok(()), "{lag} ms, 90 ms before its view");
            assert_eq!(m.check_blow(a, &blow(&[(b, [x(now), 0, 0])]), now), Ok(()), "{lag} ms, where Bo is now");
            // where Bo had left 250 ms before the view: gone
            assert_eq!(m.check_blow(a, &blow(&[(b, [x(view - 250), 0, 0])]), now), Err(format!("body {b} was not there")), "gone at {lag} ms");
            // beside its path, never on it
            assert_eq!(m.check_blow(a, &blow(&[(b, [x(view), 0, 800])]), now), Err(format!("body {b} was not there")), "beside at {lag} ms");
            // Cy, standing still: where it stands, and one target gone is the blow refused
            assert_eq!(m.check_blow(a, &blow(&[(c, [cy[0] + 100, cy[1], cy[2]]), (b, [x(view), 0, 0])]), now), Ok(()));
            assert!(m.check_blow(a, &blow(&[(c, [cy[0] + 100, cy[1], cy[2]]), (b, [x(view - 250), 0, 0])]), now).is_err());
        }
        // a page 600 ms behind is not waited for (`dm.lag_ms`, 250): where it
        // saw Bo then is refused; where a page 250 ms behind saw it, taken
        m.pong(a, 1_000, 1_600);
        assert!(m.check_blow(a, &blow(&[(b, [x(now - 700), 0, 0])]), now).is_err());
        assert_eq!(m.check_blow(a, &blow(&[(b, [x(now - 350), 0, 0])]), now), Ok(()));
        // its own body, and a body with no seat, are not looked for
        assert_eq!(m.check_blow(a, &blow(&[(a, [50_000, 0, 0]), (99, [50_000, 0, 0])]), now), Ok(()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Rules as data, slice 3) A blow's check, timed: six bodies' half
    /// second of poses in the motion store, a blow naming two
    /// (`cargo test --release -p duel dm::tests::blow_check_times --
    /// --ignored --nocapture`).
    #[test]
    #[ignore]
    fn blow_check_times() {
        let dir = std::env::temp_dir().join(format!("dm-blowt-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        let ids: Vec<BodyId> = (0..6).map(|k| m.join(&format!("t{k}"), "T", "slight", 0, 0).unwrap().0).collect();
        let motion = crate::motion::of(m.db());
        let now = now_ms();
        for k in 0..16u64 {
            for (j, b) in ids.iter().enumerate() {
                let x = 1_000 * j as i32 + 100 * k as i32;
                motion.pose(*b, now - 500 + 33 * k, &Pose::rest([x, 0, 0], 0));
            }
        }
        motion.sync();
        m.pong(ids[0], 1_000, 1_040);
        let req = Request {
            attacker: ids[0],
            weapon: "mace".into(),
            attack: "live".into(),
            variant: "blunt".into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 100,
            path: Vec::new(),
            targets: [1, 2].iter().map(|j| crate::strike::Target { body: ids[*j], at: Placement::Posed(Pose::rest([1_000 * *j as i32 + 1_100, 0, 0], 0)) }).collect(),
            weapons: Vec::new(),
            hand: None,
        };
        let mut took = Vec::new();
        for _ in 0..2_000 {
            let t = Instant::now();
            assert_eq!(m.check_blow(ids[0], &req, now), Ok(()));
            took.push(t.elapsed().as_secs_f64() * 1e6);
        }
        took.sort_by(f64::total_cmp);
        println!("blow check: p50 {:.1} µs, p95 {:.1} µs, max {:.1} µs", took[took.len() / 2], took[took.len() * 95 / 100], took[took.len() - 1]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn death(attacker: BodyId, cause: Cause, how: u8, at_ms: u64) -> Death {
        let c = crate::schema::Contact::Edged;
        Death { attacker, weapon: "-".into(), attack: "-".into(), variant: "-".into(), cause, contact: c, eye: false, at_ms, part: crate::schema::NO_PART, inner: false, how }
    }

    fn harm(at_ms: u64, by: BodyId, cause: u8) -> Harm {
        crate::harms::new(at_ms, by, if by == 0 { "-" } else { "sword" }, cause)
    }

    #[test]
    fn the_last_to_hurt_the_dead_within_the_time_gets_the_kill() {
        use crate::harms::{BLOOD, BLOW, FALL, SPIKES};
        let five = 5_000;
        // a blow that kills: its striker
        assert_eq!(credit(3, &death(1, Cause::Brain, 0, 10_000), &[harm(10_000, 1, BLOW)], five), Some(1));
        // a shove into the moat: the spikes (its own fall) 2 s after 4's blow
        let moat = [harm(1_000, 2, BLOW), harm(8_000, 4, BLOW), harm(10_000, 0, SPIKES)];
        assert_eq!(credit(3, &death(3, Cause::Heart, 0, 10_000), &moat, five), Some(4));
        // the last to hurt it, not the first
        let two = [harm(7_000, 2, BLOW), harm(8_000, 4, BLOW), harm(9_000, 2, BLOW), harm(10_000, 0, FALL)];
        assert_eq!(credit(3, &death(3, Cause::Brain, 0, 10_000), &two, five), Some(2));
        // a fall long after anyone's blow: nobody
        let old = [harm(1_000, 2, BLOW), harm(10_000, 0, FALL)];
        assert_eq!(credit(3, &death(3, Cause::Brain, 0, 10_000), &old, five), None);
        assert_eq!(credit(3, &death(3, Cause::Brain, 0, 10_000), &[harm(10_000, 0, SPIKES)], five), None);
        // its own blow is no one's kill
        assert_eq!(credit(3, &death(3, Cause::Brain, 0, 10_000), &[harm(9_000, 3, BLOW)], five), None);
        // a cut artery a minute before: bled out, the wound's maker
        let cut = [harm(1_000, 5, BLOW), harm(30_000, 2, BLOW), harm(61_000, 0, BLOOD)];
        assert_eq!(credit(3, &death(5, Cause::Bled, 0, 61_000), &cut, five), Some(5));
        // bled from a fall's wound: the last who hurt it in its life
        assert_eq!(credit(3, &death(0, Cause::Bled, 0, 61_000), &cut, five), Some(2));
        // the cord cut long ago: the last who hurt it
        assert_eq!(credit(3, &death(0, Cause::Suffocated, crate::harms::HOW_CORD, 61_000), &cut, five), Some(2));
        // drowned long after a blow: nobody
        assert_eq!(credit(3, &death(0, Cause::Suffocated, crate::harms::HOW_DROWNED, 61_000), &old, five), None);
        // and its line
        let d = death(3, Cause::Heart, 0, 10_000);
        assert_eq!(death_line("Ana", Some("Bo"), &d, Some(BLOW)), "Ana was killed by Bo");
        assert_eq!(death_line("Ana", None, &d, Some(SPIKES)), "Ana fell into the moat");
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

    /// (Rules as data, slice 5) What a socket was sent, as text: each
    /// frame's text (a binary frame by its kind and size), the clock's
    /// numbers masked (a board's time left, each row's longest life).
    pub(super) fn drained(rx: &std::sync::mpsc::Receiver<Vec<u8>>) -> Vec<String> {
        let mut out = Vec::new();
        while let Ok(b) = rx.try_recv() {
            let (op, mut len, mut at) = (b[0] & 15, usize::from(b[1] & 127), 2);
            if len == 126 {
                len = usize::from(u16::from_be_bytes([b[2], b[3]]));
                at = 4;
            } else if len == 127 {
                len = u64::from_be_bytes(b[2..10].try_into().unwrap()) as usize;
                at = 10;
            }
            let body = &b[at..at + len];
            out.push(if op == 1 { masked(&String::from_utf8_lossy(body)) } else { format!("<binary {} {}>", body.first().copied().unwrap_or(0), len) });
        }
        out
    }

    pub(super) fn masked(text: &str) -> String {
        if !text.starts_with("dm-board") {
            return text.to_string();
        }
        text.lines()
            .enumerate()
            .map(|(i, l)| {
                let mut w: Vec<&str> = l.split(' ').collect();
                if i == 1 && w.len() > 1 {
                    w[1] = "~";
                } else if i > 1 && w.len() > 2 {
                    w[2] = "~";
                }
                w.join(" ")
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    /// (Rules as data, slice 5) Body `body` killed now: by `by`'s blow
    /// (`by` 0: no one's), as `cause` (`how` its kind), after `harms`
    /// (when ms ago, by, `harms::*`).
    pub(super) fn kill(m: &Match, body: BodyId, by: BodyId, cause: Cause, how: u8, harms: &[(u64, BodyId, u8)]) {
        let now = now_ms();
        m.db()
            .write(|tx| {
                for (ago, who, what) in harms {
                    crate::harms::push(tx, body, harm(now - ago, *who, *what))?;
                }
                tx.deaths.upsert(body, death(by, cause, how, now))
            })
            .unwrap();
    }

    /// (Rules as data, slice 5) A scripted match, the same on the old match
    /// (in memory) and the new (in the store): two pages join, a blow kills,
    /// a shove into a fall kills, one drowns, the kills end the match, the
    /// arena is made fresh; everything the two pages were sent, and what a
    /// page coming is told. `cargo test -p duel dm::tests::scripted_match
    /// -- --ignored --nocapture` prints it (`DM_SCRIPT_OUT` writes it).
    #[test]
    #[ignore]
    fn scripted_match() {
        let dir = std::env::temp_dir().join(format!("dm-script-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        for (k, v) in [("dm.respawn_s", 0), ("dm.kills", 2_000), ("dm.end_s", 0)] {
            crate::tuning::set(m.db(), k, v).unwrap();
        }
        let mut log = Vec::new();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let (b, _) = m.join("bbb", "Bo", "slight", 1, 1).unwrap();
        log.push(format!("seats {a} {b}"));
        let (ta, ra) = std::sync::mpsc::channel();
        let (tb, rb) = std::sync::mpsc::channel();
        let sa = m.attach("aaa", Outbox::test(ta)).unwrap();
        let sb = m.attach("bbb", Outbox::test(tb)).unwrap();
        let step = |what: &str, log: &mut Vec<String>| {
            m.referee(false);
            log.push(format!("== {what}"));
            log.extend(drained(&ra).into_iter().map(|t| format!("A {t}")));
            log.extend(drained(&rb).into_iter().map(|t| format!("B {t}")));
        };
        step("start", &mut log);
        kill(&m, b, a, Cause::Brain, 0, &[(300, a, crate::harms::BLOW)]);
        step("Bo killed by Ana", &mut log);
        step("Bo back", &mut log);
        kill(&m, a, 0, Cause::Brain, 0, &[(2_000, b, crate::harms::BLOW), (0, 0, crate::harms::FALL)]);
        step("Ana shoved to a fall by Bo", &mut log);
        step("Ana back", &mut log);
        kill(&m, b, 0, Cause::Suffocated, crate::harms::HOW_DROWNED, &[]);
        step("Bo drowned", &mut log);
        step("Bo back", &mut log);
        log.push(format!("greet {:?}", m.greet().iter().map(|t| masked(t)).collect::<Vec<_>>()));
        kill(&m, b, a, Cause::Heart, 0, &[(100, a, crate::harms::BLOW)]);
        step("Bo killed by Ana: the end", &mut log);
        log.push(format!("greet {:?}", m.greet().iter().map(|t| masked(t)).collect::<Vec<_>>()));
        step("fresh", &mut log);
        log.push(format!("greet {:?}", m.greet().iter().map(|t| masked(t)).collect::<Vec<_>>()));
        log.push(format!("roster {:?}", m.roster()));
        drop((sa, sb));
        let text = log.join("\n");
        println!("{text}");
        if let Ok(p) = std::env::var("DM_SCRIPT_OUT") {
            std::fs::write(p, &text).unwrap();
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Respawn on the same page) A page whose body was made anew is not
    /// heard until it answers for that life, on the socket it has.
    #[test]
    fn a_page_is_heard_again_once_it_answers_for_its_new_body() {
        let dir = std::env::temp_dir().join(format!("dm-anew-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        crate::tuning::set(m.db(), "dm.respawn_s", 0).unwrap();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let seat = m.attach("aaa", Outbox::test(tx)).unwrap();
        assert!(!m.stale(a, seat.conn));
        kill(&m, a, 0, Cause::Brain, 0, &[]);
        m.referee(false);
        m.referee(false);
        assert!(m.stale(a, seat.conn));
        let told = drained(&rx).into_iter().find_map(|t| t.strip_prefix("dm-respawn\n").map(str::to_string)).expect("told of its new body");
        let ints: Vec<u64> = told.split_whitespace().filter_map(|w| w.parse::<i64>().ok()).map(i64::unsigned_abs).collect();
        assert_eq!((ints.len(), ints[0]), (6, u64::from(a)));
        m.anew_heard(a, seat.conn, ints[5] - 1);
        assert!(m.stale(a, seat.conn));
        m.anew_heard(a, seat.conn, ints[5]);
        assert!(!m.stale(a, seat.conn));
        drop(seat);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Rules as data, slice 5) A restart in the middle of a match carries
    /// it on: the same clock, scores and kill feed; each page's socket
    /// finds its own body; a dead one comes back where it died is laid.
    #[test]
    fn a_restart_carries_the_match_on() {
        let dir = std::env::temp_dir().join(format!("dm-restart-{}-{}", std::process::id(), now_ms()));
        let path = dir.join("deathmatch");
        let m = Match::open(&path).unwrap();
        crate::tuning::set(m.db(), "dm.respawn_s", 60_000).unwrap();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let (b, stood) = m.join("bbb", "Bo", "slight", 1, 2).unwrap();
        let (ta, ra) = std::sync::mpsc::channel();
        let sa = m.attach("aaa", Outbox::test(ta)).unwrap();
        m.report(b, Pose::rest(stood.pos_mm, 300), now_ms()).unwrap();
        kill(&m, b, a, Cause::Brain, 0, &[(300, a, crate::harms::BLOW)]);
        m.referee(false);
        let row = m.match_row();
        // (the board, and the kill feed whole: a page told only the last
        // 8 s of it, and a slow machine takes longer to open the store)
        let board = |m: &Match| {
            let mut out = vec![masked(&m.greet()[0])];
            out.extend(m.db().read(|r| r.dm_deaths.iter().map(|row| row.map(|(_, d)| format!("dm-log\n{}", d.line))).collect::<fold3::Result<Vec<_>>>()).unwrap());
            out
        };
        let before = board(&m);
        assert!(before.iter().any(|t| t == "dm-log\nBo was killed by Ana"), "{before:?}");
        assert!(before[0].contains("1 0 ~ 0 1 Ana") && before[0].contains("0 1 ~ 0 1 Bo"), "{before:?}");
        let _ = drained(&ra);
        drop(sa);
        drop(m);
        // (the server again)
        let m = Match::open(&path).unwrap();
        assert_eq!(m.match_row(), row);
        assert_eq!(m.opened_ms, row.clock_ms);
        assert_eq!(board(&m), before);
        assert_eq!(m.roster(), "dm\n1 Ana\n2 Bo\n");
        // each page's socket finds its own body, alive or waiting to come back
        let (ta, _ra) = std::sync::mpsc::channel();
        let (tb, _rb) = std::sync::mpsc::channel();
        assert_eq!(m.attach("aaa", Outbox::test(ta)).map(|s| s.body), Some(a));
        assert_eq!(m.attach("bbb", Outbox::test(tb)).map(|s| s.body), Some(b));
        assert_eq!(m.join("bbb", "Bo", "slight", 1, 2).map(|(id, _)| id), Ok(b));
        {
            let inner = m.lock();
            let s = &inner.slots[&b];
            assert!(s.dead.is_some() && s.back_ms.is_some() && (s.form, s.kit) == (1, 2));
        }
        // its death is not counted again; its respawn lays it where it died
        m.referee(false);
        assert_eq!(board(&m), before);
        crate::tuning::set(m.db(), "dm.respawn_s", 0).unwrap();
        m.lock().slots.get_mut(&b).unwrap().back_ms = Some(0);
        m.referee(false);
        let awake = m.db().read(|r| r.pieces.iter().map(Result::unwrap).any(|(_, p)| p.origin == b && p.kind == crate::schema::Kind::Body && !p.rested));
        assert!(awake, "an upright human at respawn must still fall");
        let laid: Vec<Vec<i32>> = m.db().read(|r| r.pieces.iter().filter_map(|row| row.ok()).filter(|(_, p)| p.origin == b && !p.frozen.is_empty()).map(|(_, p)| p.frozen).collect::<Vec<_>>());
        assert_eq!(laid.iter().map(|f| f[..4].to_vec()).collect::<Vec<_>>(), vec![vec![stood.pos_mm[0], stood.pos_mm[1], stood.pos_mm[2], 300]], "the corpse where it died");
        assert!(m.lock().slots[&b].dead.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Shellshock) The guns-only match plays in the yard and spawns its
    /// bodies on its gallery, its cloister's deck or up its keep, and the
    /// next one away from those already standing.
    #[test]
    fn shellshock_spawns_on_the_gallery_far_apart() {
        let dir = std::env::temp_dir().join(format!("dm-gunspawn-{}-{}", std::process::id(), now_ms()));
        let m = Match::open_mode(&dir.join("shellshock"), true).unwrap();
        let _here = m.here();
        assert_eq!(spawn_anchors(true).len(), 26, "the yard's gun spawns");
        let mut at = Vec::new();
        let up = |p: [i32; 3]| p[1] >= KEEP_UP_MM;
        for (who, kit) in [("aaa", 0), ("bbb", 1), ("ccc", 2)] {
            let (_, s) = m.join(who, who, "slight", 0, kit).unwrap();
            assert!(s.pos_mm[1] >= 3_000, "{who} on the gallery or the cloister's deck: {:?}", s.pos_mm);
            assert!(up(s.pos_mm) || s.pos_mm[0].abs().max(s.pos_mm[2].abs()) >= 24_000, "{who} up the keep or out from it: {:?}", s.pos_mm);
            at.push(s.pos_mm);
        }
        // (each far from the others: the reach is most of the yard; the
        // keep's storeys lie nearer everything)
        for (i, a) in at.iter().enumerate() {
            for b in &at[..i] {
                assert!(dist(*a, *b) >= if up(*a) || up(*b) { 5_000 } else { 30_000 }, "{a:?} near {b:?}");
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Rules as data, slice 6) A death heats the spawn points near it in
    /// the motion store, a living body near warms them, and a restart (a
    /// new, empty motion store) reads the durable store's deaths again.
    #[test]
    fn spawn_heat_follows_the_deaths_and_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("dm-heat-{}-{}", std::process::id(), now_ms()));
        let path = dir.join("deathmatch");
        let m = Match::open(&path).unwrap();
        let _here = m.here();
        crate::tuning::set(m.db(), "dm.respawn_s", 60_000).unwrap();
        let spawns = spawn_points(false);
        let (n, s3) = spawns[2];
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let (b, _) = m.join("bbb", "Bo", "slight", 1, 1).unwrap();
        let now = now_ms();
        let died_at = [s3[0] + 1_000, s3[1], s3[2]];
        m.lock().slots.get_mut(&b).unwrap().seen.push_back((now, Pose::rest(died_at, 0)));
        // (Ana stands 5 m from that point for a while)
        let stood = [s3[0] + 5_000, s3[1], s3[2]];
        let motion = crate::motion::of(m.db());
        motion.pose(a, now, &Pose::rest(stood, 0));
        motion.sync();
        kill(&m, b, a, Cause::Brain, 0, &[(300, a, crate::harms::BLOW)]);
        m.referee(false);
        let rules = m.heat_rules();
        let heat = motion.heat();
        assert_eq!(heat.len(), spawns.len(), "a row a spawn point");
        // (12 m less 1 m, by 100, three times; cooled a moment at most)
        let want = crate::heat::death_points(&rules, s3, died_at) as i64;
        assert_eq!(want, 330);
        assert!((heat[&n].died / 1000 - want).abs() <= 2, "{:?}", heat[&n]);
        assert_eq!(heat[&n].near, 0, "a body near eases in");
        let far = spawns.iter().max_by_key(|(_, p)| dist(*p, s3)).unwrap().0;
        assert_eq!(heat[&far].died, 0, "far from the death");
        // half a second on, Ana has warmed it a little
        m.lock().heat_ms = 0;
        std::thread::sleep(Duration::from_millis(50));
        m.referee(false);
        let later = motion.heat();
        assert!(later[&n].near > 0 && later[&n].near < 150_000, "{:?}", later[&n]);
        drop(motion);
        drop(m);
        // (the server again: the motion store starts empty)
        let m = Match::open(&path).unwrap();
        let _here = m.here();
        assert!(crate::motion::of(m.db()).heat().is_empty());
        m.referee(false);
        let again = crate::motion::of(m.db()).heat();
        assert!((again[&n].died / 1000 - want).abs() <= 10, "{:?}", again[&n]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Rules as data, slice 6) A scripted match to set the spawn choice
    /// beside main's: six bodies fight in two places that move every
    /// `DM_SPAWNS_MOVE_S` (15) s, one near a fight dies every 600 ms, each
    /// comes back a second later; at every respawn, how far its spawn is
    /// from the nearest living body, from the last five deaths, from the
    /// deaths of the last 10 s, and from the fights now and just before.
    /// The same text runs on main. `DM_SPAWNS_S` (150) s of real time:
    /// `cargo test --release -p duel dm::tests::spawns_scripted -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn spawns_scripted() {
        let secs: u64 = std::env::var("DM_SPAWNS_S").ok().and_then(|v| v.parse().ok()).unwrap_or(150);
        let move_ms: u64 = std::env::var("DM_SPAWNS_MOVE_S").ok().and_then(|v| v.parse::<u64>().ok()).unwrap_or(15) * 1000;
        let mut seed: u64 = std::env::var("DM_SPAWNS_SEED").ok().and_then(|v| v.parse().ok()).unwrap_or(7);
        let dir = std::env::temp_dir().join(format!("dm-spawns-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        let _here = m.here();
        for (k, v) in [("dm.respawn_s", 1_000), ("dm.kills", 0), ("dm.match_s", 7_200_000)] {
            crate::tuning::set(m.db(), k, v).unwrap();
        }
        // (`DM_SPAWNS_KNOBS=key=value,..`: knobs main may not have)
        for kv in std::env::var("DM_SPAWNS_KNOBS").unwrap_or_default().split(',').filter(|s| !s.is_empty()) {
            let (k, v) = kv.split_once('=').unwrap();
            let _ = crate::tuning::set(m.db(), k, v.parse().unwrap());
        }
        let plan = crate::place::get();
        let spawns: Vec<[i32; 3]> = (1..=99).map_while(|n| plan.anchor(&format!("spawn-{n}"))).map(|a| [a[0], a[1], a[2]]).collect();
        assert!(spawns.len() >= 4, "the hall's spawns");
        let motion = crate::motion::of(m.db());
        let mut ids = Vec::new();
        for k in 0..6 {
            let (id, s) = m.join(&format!("p{k}"), &format!("P{k}"), "slight", 0, 0).unwrap();
            ids.push((id, s.pos_mm));
        }
        let fd = |a: [i32; 3], b: [i32; 3]| {
            let d = [0, 1, 2].map(|k| f64::from(a[k] - b[k]));
            (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt() / 1000.0
        };
        let zone_at = |seed: &mut u64| {
            let s = spawns[(splitmix(seed) % spawns.len() as u64) as usize];
            [s[0] + 2_500, s[1], s[2]]
        };
        let mut zones = [zone_at(&mut seed), zone_at(&mut seed)];
        let mut was_zone: Vec<(u64, [i32; 3])> = Vec::new();
        let mut aim: BTreeMap<BodyId, usize> = ids.iter().enumerate().map(|(i, (id, _))| (*id, i % 2)).collect();
        let mut at: BTreeMap<BodyId, [i32; 3]> = ids.iter().copied().collect();
        let mut dead: BTreeMap<BodyId, bool> = ids.iter().map(|(id, _)| (*id, false)).collect();
        let mut deaths: Vec<(u64, [i32; 3])> = Vec::new();
        let (start, mut last_kill, mut last_move) = (now_ms(), now_ms(), now_ms());
        let mut rows: Vec<[f64; 6]> = Vec::new();
        let mut moved_k = 0;
        while now_ms() - start < secs * 1000 {
            std::thread::sleep(Duration::from_millis(100));
            let now = now_ms();
            if now - last_move >= move_ms {
                was_zone.push((now, zones[moved_k]));
                zones[moved_k] = zone_at(&mut seed);
                moved_k = 1 - moved_k;
                last_move = now;
            }
            // each living body walks to its fight (6 m/s) and mills about it
            for (id, _) in &ids {
                if dead[id] {
                    continue;
                }
                let z = zones[aim[id]];
                let p = at[id];
                let d = fd(p, z);
                let jit = |s: &mut u64| i32::try_from(splitmix(s) % 2_000).unwrap() - 1_000;
                let next = if d > 3.0 {
                    let f = (0.6 / d).min(1.0);
                    [0, 1, 2].map(|k| p[k] + (f64::from(z[k] - p[k]) * f) as i32)
                } else {
                    [z[0] + jit(&mut seed), z[1], z[2] + jit(&mut seed)]
                };
                at.insert(*id, next);
                let pose = Pose::rest(next, 0);
                {
                    let mut inner = m.lock();
                    let slot = inner.slots.get_mut(id).unwrap();
                    slot.seen.push_back((now, pose));
                    while slot.seen.len() > 30 {
                        slot.seen.pop_front();
                    }
                }
                motion.pose(*id, now, &pose);
                motion.poise(*id, crate::push::Poise { grip_pm: 1000, flags: if d <= 4.0 { crate::push::SWING } else { 0 } });
            }
            // one near a fight dies
            if now - last_kill >= 600 {
                let near: Vec<BodyId> = ids.iter().map(|(id, _)| *id).filter(|id| !dead[id] && fd(at[id], zones[aim[id]]) <= 4.0).collect();
                if !near.is_empty() {
                    let v = near[(splitmix(&mut seed) % near.len() as u64) as usize];
                    let by = near.iter().copied().find(|b| *b != v).unwrap_or(0);
                    kill(&m, v, by, Cause::Brain, 0, &[(300, by, crate::harms::BLOW)]);
                    dead.insert(v, true);
                    deaths.push((now, at[&v]));
                    last_kill = now;
                }
            }
            m.referee(false);
            // the respawned: where they came back, against what was there
            for (id, _) in &ids {
                let back = m.lock().slots.get(id).is_some_and(|s| s.dead.is_none());
                if !(dead[id] && back) {
                    continue;
                }
                let s = m.db().read(|r| r.stance.get(id)).unwrap().unwrap();
                let p = s.pos_mm;
                dead.insert(*id, false);
                at.insert(*id, p);
                aim.insert(*id, (splitmix(&mut seed) % 2) as usize);
                let enemy = ids.iter().filter(|(o, _)| o != id && !dead[o]).map(|(o, _)| fd(p, at[o])).fold(f64::MAX, f64::min);
                let last5: Vec<f64> = deaths.iter().rev().take(5).map(|(_, q)| fd(p, *q)).collect();
                let last5 = last5.iter().sum::<f64>() / last5.len().max(1) as f64;
                let lately = deaths.iter().filter(|(t, _)| now - t <= 10_000).map(|(_, q)| fd(p, *q)).fold(f64::MAX, f64::min);
                let fight = zones.iter().map(|z| fd(p, *z)).fold(f64::MAX, f64::min);
                let left = was_zone.iter().filter(|(t, _)| now - t <= 10_000).map(|(_, z)| fd(p, *z)).fold(f64::MAX, f64::min);
                rows.push([enemy, last5, lately, fight, left, 0.0]);
            }
        }
        let n = rows.len();
        let col = |k: usize| {
            let mut v: Vec<f64> = rows.iter().map(|r| r[k]).filter(|x| *x < 1e9).collect();
            v.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let mean = v.iter().sum::<f64>() / v.len().max(1) as f64;
            let near = |m: f64| v.iter().filter(|x| **x < m).count();
            format!("n={} mean={:.1} p10={:.1} p50={:.1} under8m={} under15m={}", v.len(), mean, v.get(v.len() / 10).copied().unwrap_or(0.0), v.get(v.len() / 2).copied().unwrap_or(0.0), near(8.0), near(15.0))
        };
        println!("spawns: {n} respawns, {} deaths, {secs} s, fights move every {} s", deaths.len(), move_ms / 1000);
        println!("  nearest living body (m):        {}", col(0));
        println!("  the last five deaths, mean (m): {}", col(1));
        println!("  nearest death of the last 10 s: {}", col(2));
        println!("  nearest fight now (m):          {}", col(3));
        println!("  nearest fight left < 10 s ago:  {}", col(4));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (2026-12-23) A new match keeps none of the last one's outfits,
    /// packs and grenades: what is there after it is the seats' own.
    #[test]
    fn a_new_match_keeps_no_gear_of_the_last() {
        let dir = std::env::temp_dir().join(format!("dm-items-{}-{}", std::process::id(), now_ms()));
        let m = Match::open_mode(&dir.join("shellshock"), true).unwrap();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 5).unwrap();
        m.add_bot(&mut m.lock(), now_ms());
        m.add_bot(&mut m.lock(), now_ms());
        let worn = || {
            m.db().read(|r| {
                let rows: Vec<(ItemId, crate::schema::Place)> = r.items.range(crate::gear::PACK_FIRST..).filter_map(Result::ok).map(|(id, row)| (id, row.at)).collect();
                let cells: usize = rows.iter().map(|(id, _)| r.item_voxels.range((*id, 0)..=(*id, u16::MAX)).count()).sum();
                println!("{} worn items, {cells} voxels; {} items, {} voxels in all", rows.len(), r.items.iter().count(), r.item_voxels.iter().count());
                rows
            })
        };
        worn();
        for _ in 0..2 {
            for _ in 0..2 {
                let ids: Vec<BodyId> = m.lock().slots.keys().copied().filter(|id| *id != a).collect();
                for id in ids {
                    m.respawn(&mut m.lock(), id, now_ms());
                }
            }
            worn();
            // (what earlier matches left behind: gear on a body now gone)
            m.db()
                .write(|tx| {
                    let row = ItemRow { weapon: "grenade".into(), home: -1, at: crate::schema::Place::Belt { body: 999_999, slot: 5 } };
                    tx.items.upsert(crate::grenade::ITEMS_FIRST + 900_000, row)
                })
                .unwrap();
            assert_eq!(m.db().read(ownerless).unwrap(), vec![crate::grenade::ITEMS_FIRST + 900_000]);
            m.fresh(&mut m.lock(), now_ms());
            assert_eq!(m.db().read(ownerless).unwrap(), Vec::<ItemId>::new());
            let now = worn();
            for (id, at) in &now {
                match at {
                    crate::schema::Place::Armour { body, .. } | crate::schema::Place::Belt { body, .. } => assert!(m.lock().slots.contains_key(body), "item {id} on {at:?}"),
                    at => panic!("item {id} left at {at:?}"),
                }
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// (Rules as data, slice 5) The referee's time with 50 corpses lying:
    /// a quiet beat, a beat that sends the board, a beat that sees a death
    /// (`cargo test --release -p duel dm::tests::referee_times -- --ignored
    /// --nocapture`).
    #[test]
    #[ignore]
    fn referee_times() {
        let dir = std::env::temp_dir().join(format!("dm-times-{}-{}", std::process::id(), now_ms()));
        let m = Match::open(&dir.join("deathmatch")).unwrap();
        crate::tuning::set(m.db(), "dm.respawn_s", 60_000).unwrap();
        crate::fighters::strew(m.db(), 50, 7).unwrap();
        let (a, _) = m.join("aaa", "Ana", "slight", 0, 0).unwrap();
        let mut deaths = Vec::new();
        let (mut quiet, mut board) = (Vec::new(), Vec::new());
        for round in 0..5 {
            let (b, _) = m.join(&format!("bb{round}"), "Bo", "slight", 1, 1).unwrap();
            for _ in 0..200 {
                let t = Instant::now();
                m.referee(false);
                quiet.push(t.elapsed().as_secs_f64() * 1e3);
            }
            for _ in 0..20 {
                let t = Instant::now();
                m.referee(true);
                board.push(t.elapsed().as_secs_f64() * 1e3);
            }
            kill(&m, b, a, Cause::Brain, 0, &[(300, a, crate::harms::BLOW)]);
            let t = Instant::now();
            m.referee(false);
            deaths.push(t.elapsed().as_secs_f64() * 1e3);
            m.lock().slots.remove(&b);
        }
        let med = |v: &mut Vec<f64>| {
            v.sort_by(|x, y| x.partial_cmp(y).unwrap());
            v[v.len() / 2]
        };
        println!("referee ms (median): quiet {:.4}, with the board {:.4}, a death {:.3} {:?}", med(&mut quiet), med(&mut board), med(&mut deaths.clone()), deaths);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
