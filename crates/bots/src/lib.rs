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
    /// What the page knows of the match (main.js's closures).
    pub world: page::World,
}

impl Host {
    pub fn new(guns: bool, rng: Box<dyn Random>) -> Host {
        let mut world = page::World::default();
        world.rng = Some(rng);
        Host { guns, world }
    }

    /// A line sent on the socket (dropped while it is not open, as
    /// net.send answers false).
    fn send(&mut self, line: String) -> bool {
        self.world.send(&line)
    }

    /// The lines sent since last taken.
    pub fn take_lines(&mut self) -> Vec<String> {
        std::mem::take(&mut self.world.out)
    }

    /// The socket opened.
    pub fn opened(&mut self, _now: f64) {
        self.world.open = true;
    }

    /// The socket closed.
    pub fn closed(&mut self, _now: f64) {
        self.world.open = false;
        // TODO(6c): main.js's close handler (pieces.connected false etc.)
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
        // TODO(6d): frameOnce up to here (main.js 11406-12076)
        self.world.burden_memo.clear();
        self.world.frame_ms = (now - self.world.last).max(0.0);
        self.world.last = now;
        // (frameOnce: the solid bodies parted, after the player's move)
        let dt = (self.world.frame_ms / 1000.0).min(0.1);
        self.world.solid_bodies(dt);
        self.world.choose_foes(now);
        for i in 0..self.world.npcs.len() {
            if self.world.npcs[i].puppet {
                continue;
            }
            self.world.driving = Some(self.world.npcs[i].id);
            self.world.npc_think(i, now);
            self.world.driving = None;
        }
        // (dmFrame: right after the thinking, so each bot's pose reported
        // is the one it was last drawn in, a frame ago)
        self.world.dm_frame(now);
        for i in 0..self.world.npcs.len() {
            if self.world.npcs[i].puppet {
                if self.world.sets.contains(&self.world.npcs[i].id) && self.world.puppet_set(i, now) {
                    self.world.place_npc(i);
                }
                continue;
            }
            self.world.driving = Some(self.world.npcs[i].id);
            self.world.npc_pose(i, now);
            self.world.driving = None;
            if self.world.sets.contains(&self.world.npcs[i].id) {
                self.world.place_npc(i);
            }
        }
        // (the ragdolls pushed by the walkers: walkerPushes, before Pieces.step)
        self.world.walker_pushes(dt);
        // (bowFly: the rounds the bots fired, after every body is placed)
        self.world.bow_fly(now, dt);
        // (staleWhole: whole-arena frames held too long by overlapping cuts)
        self.world.stale_whole(now);
        // (Bout.place: every fighter as the frame left it)
        let frame_s = self.world.frame_ms / 1000.0;
        self.world.fighters_placed(frame_s);
        // (trackHeld: each fighter's held solids followed, for a clash's knock)
        if self.world.rig.is_some() {
            self.world.track_held(now);
            // (cutFrame: each running cut's contact test, its strike sent)
            self.world.cut_frames(now);
        }
        // (the live weapons' walls: liveFrame)
        if self.world.rig.is_some() {
            self.world.live_frame(now, dt);
        }
        // (a surge's crash: its wind to nothing)
        for id in self.world.pain.crashes(now) {
            if std::env::var_os("BOTS_DBG").is_some() { eprintln!("crash {} {}", self.world.frame_no, id); }
            if let Some(n) = self.world.npcs.iter_mut().find(|n| n.id == id) {
                n.wind.wind = 0.0;
            }
        }
        // (galeFrame, rainFrame: late in the page's frame, once it draws)
        if self.world.rig.is_some() {
            self.world.weather_frame(now);
        }
        // TODO(6d): corpsesFrame
    }
}
