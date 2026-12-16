//! The deathmatch's bots, played natively (Rust core, slice 6:
//! docs/superpowers/specs/2026-12-16-rust-core-design.md, "Slice 6,
//! planned").
//!
//! The page's bots' host (game/client/tools/bots.mjs: the page's own script
//! run with no window, `/?dm&host=<key>`) ported to Rust over the shared
//! core, part by part, each checked by replaying a recorded match: the
//! same lines sent as the JavaScript host, byte for byte
//! (`src/bin/replay.rs` against `game/client/tools/bots-replay.mjs`).
//! What is ported and what is not yet: PORTING.md.
//!
//! [`Host`] is the page: it is told what its socket hears ([`Host::text`],
//! [`Host::binary`]), runs a frame when asked ([`Host::frame`]), and
//! queues the lines it sends ([`Host::take_lines`]). The clock is the
//! caller's (ms, as `performance.now()`); the server's wall clock as
//! `Date.now()` is the start's date plus the clock's run since.

pub mod json;
pub mod net;
pub mod page;
pub mod rec;
pub mod rng;

use rng::Random;

/// The page, as the bots' host.
pub struct Host {
    /// `&guns`: the guns-only match (Shellshock).
    pub guns: bool,
    rng: Box<dyn Random>,
    /// The lines sent, waiting to be taken.
    out: Vec<String>,
    /// The socket is open.
    open: bool,
    /// What the page knows of the match (main.js's closures).
    pub world: page::World,
}

impl Host {
    pub fn new(guns: bool, rng: Box<dyn Random>) -> Host {
        Host { guns, rng, out: Vec::new(), open: false, world: page::World::default() }
    }

    /// A line sent on the socket (dropped while it is not open, as
    /// net.send answers false).
    fn send(&mut self, line: String) -> bool {
        if !self.open {
            return false;
        }
        self.out.push(line);
        true
    }

    /// The lines sent since last taken.
    pub fn take_lines(&mut self) -> Vec<String> {
        std::mem::take(&mut self.out)
    }

    /// The socket opened.
    pub fn opened(&mut self, _now: f64) {
        self.open = true;
    }

    /// The socket closed.
    pub fn closed(&mut self, _now: f64) {
        self.open = false;
    }

    /// Timers due by `now` run (the page's setTimeout and setInterval).
    pub fn advance(&mut self, _now: f64) {}

    /// A text frame heard.
    pub fn text(&mut self, now: f64, text: &str) {
        let (kind, rest) = text.split_once('\n').unwrap_or((text, ""));
        if kind == "dm-ping" {
            let t = rest.trim();
            if !t.is_empty() && t.bytes().all(|c| c.is_ascii_digit()) {
                self.send(format!("dm-pong {t}"));
            }
            return;
        }
        if let Some(msg) = net::decode_text(text) {
            self.world.heard(now, msg);
        }
    }

    /// A binary frame heard.
    pub fn binary(&mut self, now: f64, bytes: &[u8]) {
        if let Some(msg) = net::decode_binary(bytes) {
            self.world.heard(now, msg);
        }
    }

    /// A frame of the page (requestAnimationFrame's), at `now`.
    pub fn frame(&mut self, now: f64) {
        let _ = self.rng.next("frame");
        // TODO(6d): frameOnce up to here (main.js 11406-12076)
        self.world.choose_foes(now);
    }
}
