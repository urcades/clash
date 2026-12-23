//! A Shellshock session normally finishes all the consequences of a line
//! before it receives another. A committed burst may hand this same thread
//! one round from its own inbox, immediately before consuming the next item.
//! Other sockets keep their own readers and writers. No match lock, worker
//! thread, timer or transaction spans the handoff.

use std::collections::VecDeque;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use super::{Arena, BodyId, Db, ItemId, Message, Outbox, error, strike};
use crate::benchstat::{self, Schedule};
use crate::grenade::{self, Trigger};

pub(super) type Line = (Instant, Message);

// Bound both lookahead and work even if a helper sends a stream of poses.
// With no eligible round in this prefix, leave everything for normal dispatch.
const LOOKAHEAD: usize = 16;

/// Ordinary dispatch still skips stale poses in exactly the original batches.
/// Mark them instead of throwing them away: a turn needs even an older pose
/// if a later one is on the other side of a fire/impact. Lines peeked from
/// the reader beyond the marked batch join the next ordinary batch.
pub(super) struct Inbox {
    lines: Receiver<Line>,
    waiting: VecDeque<Line>,
    keep: VecDeque<bool>,
}

impl Inbox {
    pub fn new(lines: Receiver<Line>) -> Self {
        Self { lines, waiting: VecDeque::new(), keep: VecDeque::new() }
    }

    pub fn next(&mut self, host: Option<bool>) -> Option<Line> {
        let Some(host) = host else { return self.lines.recv().ok() };
        if self.keep.is_empty() {
            if self.waiting.is_empty() {
                self.waiting.push_back(self.lines.recv().ok()?);
            }
            while self.waiting.len() < super::LINES_WAITING
                && let Ok(line) = self.lines.try_recv()
            {
                self.waiting.push_back(line);
            }
            self.keep.resize(self.waiting.len(), true);
            if self.waiting.len() > 1 {
                let mut newest = std::collections::HashSet::new();
                for ((_, msg), keep) in self.waiting.iter().zip(&mut self.keep).rev() {
                    let Message::Text(s) = msg else { continue };
                    let Some(rest) = s.strip_prefix("dm-at ") else { continue };
                    let body = if host { rest.split_whitespace().next().unwrap_or("") } else { "" };
                    *keep = newest.insert(body);
                }
            }
        }
        // The last line of a batch is always kept.
        while let Some(keep) = self.keep.pop_front() {
            let line = self.waiting.pop_front()?;
            if keep {
                return Some(line);
            }
        }
        None
    }

    fn take_turn(&mut self, before: ItemId, mut dispatch: impl FnMut(Line)) {
        let cutoff = Instant::now();
        while self.waiting.len() < LOOKAHEAD {
            let Ok(line) = self.lines.try_recv() else { break };
            let later = line.0 > cutoff;
            self.waiting.push_back(line);
            if later {
                break;
            }
        }
        let Some(turn) = ready(&self.waiting, cutoff) else { return };
        if benchstat::on() {
            let Turn { end, body, round, fire, shot } = turn;
            let (fire, shot) = (usize::from(fire), usize::from(shot));
            println!("stats: turn body={body} round={round} before={before} fire={fire} shot={shot} prefix={}", end - fire - shot);
        }
        self.keep.drain(..turn.end.min(self.keep.len()));
        for line in self.waiting.drain(..turn.end) {
            dispatch(line);
        }
    }
}

#[derive(Debug, PartialEq)]
struct Turn {
    end: usize,
    body: BodyId,
    round: ItemId,
    fire: bool,
    shot: bool,
}

// Peek only at the protocol header. Every consumed message, including a
// movement report, goes through the normal parser and authorization path.
fn ready(queue: &VecDeque<Line>, cutoff: Instant) -> Option<Turn> {
    let mut fire = None;
    for (i, (received, msg)) in queue.iter().take(LOOKAHEAD).enumerate() {
        if *received > cutoff {
            break;
        }
        let Message::Text(text) = msg else { break };
        let mut words = text.split_whitespace();
        match words.next() {
            Some("dm-at" | "dm-pong" | "poise" | "stance") => {}
            Some("fire") if fire.is_none() => {
                let Some(body) = words.next().and_then(|s| s.parse().ok()) else { break };
                let Some(round) = words.next().and_then(|s| s.parse().ok()) else { break };
                fire = Some(Turn { end: i + 1, body, round, fire: true, shot: false });
            }
            Some("shot") => {
                let Some(round) = words.next().and_then(|s| s.parse().ok()) else { break };
                let Some(body) = words.next().and_then(|s| s.parse().ok()) else { break };
                if !words.next().is_some_and(crate::gun::is_round) || fire.as_ref().is_some_and(|f| (f.body, f.round) != (body, round)) {
                    break;
                }
                return Some(Turn { end: i + 1, body, round, fire: fire.is_some(), shot: true });
            }
            _ => break,
        }
    }
    fire
}

pub(super) struct Timing {
    pub came: Instant,
    pub start: Instant,
    pub schedule: Option<Schedule>,
    pub replied: Option<(Duration, Option<Schedule>)>,
    pub body: BodyId,
    pub round: ItemId,
}

impl Timing {
    pub fn finish(self) {
        let elapsed = self.start.elapsed();
        let end = Schedule::sample();
        benchstat::shot_judged(elapsed);
        if benchstat::on()
            && let Some((reply, scheduled)) = self.replied
        {
            let primary = self.schedule.zip(scheduled).map(|(begin, end)| end.since(begin, "primary")).unwrap_or_default();
            let cost = scheduled.zip(end).map(|(begin, end)| end.since(begin, "followup")).unwrap_or_default();
            println!(
                "stats: shot body={} round={} dispatch_us={} reply_us={} followup_us={}{}{primary}",
                self.body,
                self.round,
                self.start.saturating_duration_since(self.came).as_micros(),
                reply.as_micros(),
                elapsed.saturating_sub(reply).as_micros(),
                cost
            );
        }
    }
}

pub(super) enum Chain {
    Shot { triggers: Vec<Trigger>, at_ms: u64, struck: Box<strike::Struck>, timing: Timing },
    Cook(BodyId, u64),
    Burst(ItemId, [i32; 3], u64),
}

// The direct response has already gone out. Keep the original shot's shove
// and timing after its children. A newly admitted impact can trigger a belt
// too. Finish the active traversal before starting that separate root. Drain
// even on EOF, a stale seat or a failed send. Never call recv() here.
pub(super) fn drain(
    first: Chain,
    db: &Db<Arena>,
    out: &Outbox,
    inbox: &mut Inbox,
    mut dispatch: impl FnMut(Line) -> Option<Chain>,
    shove: impl Fn(&strike::Struck),
) {
    let mut pending = VecDeque::from([first]);
    while let Some(chain) = pending.pop_front() {
        let mut before = |item| {
            inbox.take_turn(item, |line| {
                if let Some(next) = dispatch(line) {
                    pending.push_back(next);
                }
            });
        };
        let mut batch = strike::FragmentBatch::scheduled(db, &mut before);
        match chain {
            Chain::Shot { triggers, at_ms, struck, timing } => {
                grenade::chain(db, Some(&mut batch), triggers, at_ms);
                timing.finish();
                shove(&struck);
            }
            Chain::Cook(body, at_ms) => {
                if let Err(e) = grenade::cook_off_in(&mut batch, body, at_ms) {
                    error(out, &format!("cook-off: {e}"));
                }
            }
            Chain::Burst(item, at, at_ms) => {
                if let Err(e) = grenade::burst_in(&mut batch, item, at, at_ms) {
                    error(out, &e);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;

    fn line(t: Instant, s: &str) -> Line {
        (t, Message::Text(s.into()))
    }

    fn text((_, m): Line) -> String {
        let Message::Text(s) = m else { panic!() };
        s
    }

    fn take(inbox: &mut Inbox) -> Vec<String> {
        let mut v = vec![];
        inbox.take_turn(1, |l| v.push(text(l)));
        v
    }

    #[test]
    fn marked_pose_before_fire_and_intervening_poses_keep_their_original_order_and_times() {
        let (tx, rx) = channel();
        let t = Instant::now() - Duration::from_secs(1);
        let words = [
            "shot 10 1 rifle-round",
            "dm-at a",
            "fire 1 11",
            "dm-at b",
            "dm-pong 4",
            "poise 1 0 0",
            "shot 11 1 rifle-round",
            "dm-at c",
            "fire 1 12",
            "shot 12 1 rifle-round",
        ];
        let at = |i: usize| t + Duration::from_millis(i as u64);
        for (i, s) in words[..4].iter().enumerate() {
            tx.send(line(at(i), s)).unwrap();
        }
        let mut inbox = Inbox::new(rx);
        assert_eq!(text(inbox.next(Some(false)).unwrap()), words[0]);
        for (i, s) in words.iter().enumerate().skip(4) {
            tx.send(line(at(i), s)).unwrap();
        }
        drop(tx);
        let mut sent = vec![];
        inbox.take_turn(7, |l| {
            assert_eq!(l.0, at(sent.len() + 1));
            sent.push(text(l));
        });
        assert_eq!(sent, words[1..7]);
        assert_eq!(take(&mut inbox), words[7..]);
        assert!(inbox.next(Some(false)).is_none());
    }

    #[test]
    fn before_a_turn_no_shot_does_not_flush_poses_or_change_normal_coalescing() {
        let (tx, rx) = channel();
        let mut inbox = Inbox::new(rx);
        for s in ["dm-at a", "dm-at b", "reload 1 1", "fire 1 22"] {
            tx.send(line(Instant::now(), s)).unwrap();
        }
        assert!(take(&mut inbox).is_empty());
        tx.send(line(Instant::now(), "dm-at c")).unwrap();
        drop(tx);
        let got: Vec<_> = std::iter::from_fn(|| inbox.next(Some(false))).map(text).collect();
        assert_eq!(got, ["reload 1 1", "fire 1 22", "dm-at c"]);
    }

    #[test]
    fn no_wait_for_a_late_impact_or_a_client_and_never_bypass_an_earlier_action() {
        let (tx, rx) = channel();
        let mut inbox = Inbox::new(rx);
        assert!(take(&mut inbox).is_empty());
        let fire = "fire 1 23";
        tx.send(line(Instant::now(), fire)).unwrap();
        let shot = "shot 23 1 rifle-round";
        let later = Instant::now() + Duration::from_secs(60);
        tx.send(line(later, shot)).unwrap();
        assert_eq!(take(&mut inbox), [fire]);
        assert!(take(&mut inbox).is_empty());
        assert_eq!(ready(&inbox.waiting, later), Some(Turn { end: 1, body: 1, round: 23, fire: false, shot: true }));
        assert_eq!(text(inbox.next(Some(false)).unwrap()), shot);
        for s in ["dm-at 9", "reload 1 0", fire, shot] {
            tx.send(line(Instant::now(), s)).unwrap();
        }
        assert!(take(&mut inbox).is_empty());
        assert_eq!(text(inbox.next(Some(false)).unwrap()), "dm-at 9");
        assert_eq!(text(inbox.next(Some(false)).unwrap()), "reload 1 0");
        assert_eq!(take(&mut inbox), [fire, shot]);
    }

    #[test]
    fn a_second_body_round_or_weapon_cannot_piggyback() {
        for other in ["shot 7 2 rifle-round", "shot 8 1 rifle-round", "shot 7 1 arrow", "fire 1 8", "shot invalid"] {
            let (tx, rx) = channel();
            let mut inbox = Inbox::new(rx);
            for s in ["fire 1 7", "dm-at 1 a", other] {
                tx.send(line(Instant::now(), s)).unwrap();
            }
            assert_eq!(take(&mut inbox), ["fire 1 7"]);
            assert_eq!(text(inbox.next(Some(true)).unwrap()), "dm-at 1 a");
            assert_eq!(text(inbox.next(Some(true)).unwrap()), other);
        }
    }

    #[test]
    fn one_busy_socket_cannot_extend_a_turn_or_hold_another_reader() {
        let (a, ar) = channel();
        let (b, br) = channel();
        let mut busy = Inbox::new(ar);
        let mut other = Inbox::new(br);
        for _ in 0..100 {
            a.send(line(Instant::now(), "dm-at 1 x")).unwrap();
        }
        a.send(line(Instant::now(), "fire 1 1")).unwrap();
        b.send(line(Instant::now(), "fire 2 2")).unwrap();
        assert!(take(&mut busy).is_empty());
        assert_eq!(busy.waiting.len(), LOOKAHEAD);
        assert_eq!(take(&mut other), ["fire 2 2"]);
        assert_eq!(text(busy.next(Some(true)).unwrap()), "dm-at 1 x");
        assert_eq!(take(&mut busy), ["fire 1 1"]);
        for _ in 0..100 {
            a.send(line(Instant::now(), "fire 1 3")).unwrap();
        }
        assert_eq!(take(&mut busy), ["fire 1 3"]);
        assert_eq!(busy.waiting.len(), LOOKAHEAD - 1);
    }
}
