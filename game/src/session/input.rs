//! The socket keeps stamping arrivals. During an explosive hit the session
//! can decode the next commands, but only next() lets a command touch the
//! world. In particular, even firing a new round depends on surviving the
//! entire chain and still holding the gun.
use super::{ClientMsg, Instant, LINES_WAITING, Message, Socket, wire};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::{Arc, Mutex, Weak};

// Limit speculative allocations even for a stream of maximum-size paths.
// Never expand the *whole* socket backlog into decoded messages.
const AHEAD: usize = 32;
type Arrival = Option<(Instant, Message)>;

pub(super) struct Packet<'db> {
    pub(super) prior: Option<Box<crate::strike::QueuedTarget<'db>>>,
    pub(super) came: Instant,
    pub(super) message: Message,
    pub(super) decoded: Option<Box<Result<ClientMsg, String>>>,
}

impl Packet<'_> {
    fn new((came, message): (Instant, Message)) -> Self {
        Self {
            came,
            message,
            decoded: None,
            prior: None,
        }
    }

    fn prepare(&mut self, trace: bool) {
        if self.decoded.is_some() {
            return;
        }
        let Message::Text(line) = &self.message else {
            return;
        };
        let Some(kind @ ("fire" | "shot")) = line.split_whitespace().next() else {
            return;
        };
        // parse_shot decodes the trajectory, all posed targets, weapon
        // states and winds. Do not sample tuning, ownership, RTT or motion.
        let parsed = wire::parse(line);
        if trace {
            let round = match &parsed {
                Ok(ClientMsg::Fire(f)) => f.round,
                Ok(ClientMsg::Shot(id, ..)) => *id,
                _ => 0,
            };
            println!(
                "stats: prepared kind={kind} round={round} elapsed_us={}",
                self.came.elapsed().as_micros()
            );
        }
        self.decoded = Some(Box::new(parsed));
    }
}

pub(super) struct Sender(Arc<SyncSender<Arrival>>);

impl Sender {
    #[cfg(test)]
    pub(super) fn text(&self, line: &str) {
        self.0
            .send(Some((Instant::now(), Message::Text(line.into()))))
            .unwrap();
    }
}

pub(super) struct Inbox<'db> {
    lines: Receiver<Arrival>,
    wake: Weak<SyncSender<Arrival>>,
    // waiting has already had its poses coalesced. ahead belongs to
    // the next batch, whose last pose is unknown until the chain ends.
    waiting: VecDeque<Packet<'db>>,
    ahead: VecDeque<Packet<'db>>,
    pub(super) trace: bool,
}

impl<'db> Inbox<'db> {
    pub(super) fn channel() -> (Sender, Self) {
        let (lines, rx) = mpsc::sync_channel(LINES_WAITING);
        let tx = Arc::new(lines);
        let inbox = Self {
            lines: rx,
            wake: Arc::downgrade(&tx),
            waiting: VecDeque::new(),
            ahead: VecDeque::new(),
            trace: false,
        };
        (Sender(tx), inbox)
    }

    pub(super) fn read_apart(mut sock: Socket, trace: bool) -> Self {
        let (sender, mut input) = Self::channel();
        input.trace = trace;
        std::thread::spawn(move || {
            while let Some(m) = sock.recv() {
                if sender.0.send(Some((Instant::now(), m))).is_err() {
                    break;
                }
            }
        });
        input
    }

    pub(super) fn next(&mut self, in_match: bool, host: bool) -> Option<Packet<'db>> {
        if let Some(p) = self.waiting.pop_front() {
            return Some(p);
        }
        let first = match self.ahead.pop_front() {
            Some(p) => p,
            None => loop {
                if let Some(msg) = self.lines.recv().ok()? {
                    break Packet::new(msg);
                }
            },
        };
        if !in_match {
            return Some(first);
        }
        let mut batch = vec![first];
        batch.extend(self.ahead.drain(..));
        while batch.len() < LINES_WAITING {
            match self.lines.try_recv() {
                Ok(Some(msg)) => batch.push(Packet::new(msg)),
                Ok(None) => continue, // worker completion, never a player command
                Err(_) => break,
            }
        }
        self.waiting.extend(super::keep_newest_poses(batch, host));
        self.waiting.pop_front()
    }

    // Keep a projection only for a specific projectile already queued.
    // There is no idle subscription, and a stale or refused command drops
    // it with the packet. Recheck the body and database again at use.
    pub(super) fn hand_off(&mut self, batch: crate::strike::FragmentBatch<'db>) {
        for p in self.waiting.iter_mut().chain(&mut self.ahead).take(AHEAD) {
            if let Some(Ok(ClientMsg::Shot(_, req, _))) = p.decoded.as_deref() {
                if let [target] = req.targets.as_slice() {
                    p.prior = batch.into_queued(target.body);
                }
                break;
            }
        }
    }

    // One scoped worker for the entire root list, never one per fragment
    // or nested blast. No dropped job on EOF, unwinding or spawn failure.
    // Do not return to the stateful dispatcher before the worker finishes.
    pub(super) fn during_chain<T: Send>(&mut self, task: impl FnOnce() -> T + Send) -> T {
        let here = crate::place::current();
        let task = Mutex::new(Some(task));
        let run = || {
            let task = task.lock().unwrap().take().unwrap();
            task()
        };
        let done = AtomicBool::new(false);
        std::thread::scope(|scope| {
            let wake = Completion {
                done: &done,
                sender: self.wake.clone(),
            };
            let worker = std::thread::Builder::new()
                .name("shot-chain".into())
                .spawn_scoped(scope, move || {
                    let _wake = wake;
                    let _here = crate::place::Here::set(here);
                    run()
                });
            let Ok(worker) = worker else { return run() };
            self.prepare_until(&done);
            worker
                .join()
                .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
        })
    }

    fn prepare_until(&mut self, done: &AtomicBool) {
        for packet in self.waiting.iter_mut().chain(&mut self.ahead).take(AHEAD) {
            if done.load(Ordering::Acquire) {
                return;
            }
            packet.prepare(self.trace);
        }
        while self.waiting.len() + self.ahead.len() < AHEAD && !done.load(Ordering::Acquire) {
            match self.lines.recv() {
                Ok(Some(msg)) => {
                    let mut p = Packet::new(msg);
                    p.prepare(self.trace);
                    self.ahead.push_back(p);
                }
                Ok(None) => continue,
                Err(_) => break,
            }
        }
    }
}

// Wake an idle dispatcher even if the last strike panics. A full inbox
// already wakes it. A weak sender lets EOF close the channel immediately.
// A wake racing the done check can remain in the queue, so all readers
// skip wake tokens and use the flag belonging to their own chain.
struct Completion<'a> {
    done: &'a AtomicBool,
    sender: Weak<SyncSender<Arrival>>,
}

impl Drop for Completion<'_> {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(tx) = self.sender.upgrade() {
            let _ = tx.try_send(None);
        }
    }
}
