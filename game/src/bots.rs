//! Deathmatch, slice 4: the bots' helper process
//! (`docs/superpowers/specs/2026-12-09-deathmatch-design.md`, sections 6
//! and 7).
//!
//! The bots live in no player's browser: a node process beside the server
//! runs the page's own script (`/game.js`, fetched from this server) with
//! no window, as the match's bots' host (`game/client/tools/bots.mjs`,
//! embedded here and written out beside the match's store when it starts).
//! It joins no seat of its own: its one socket (`/ws?dm=bots&key=<key>`)
//! plays every bot body the match seats ([`crate::dm::Match`]), with the
//! same lines a page speaks.
//!
//! Each helper runs while it has assigned fighters, including those
//! retiring at their next death. A crash is retried after [`RETRY`].
//! `CLASH_NODE` names the node binary (default `node`).
//!
//! (Bots over both cores) There are [`hosts`] helpers, each its own process
//! on its own socket (`&part=<n>`), each playing its share of the bots: one
//! node runs its page's script on one core, and the live box has two.

use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// The helper's script.
pub const SCRIPT: &str = include_str!("../client/tools/bots.mjs");

/// The least time between two starts of the helper.
pub const RETRY: Duration = Duration::from_secs(5);

/// (Bots over both cores) How many helpers share the bots: `CLASH_BOT_HOSTS`
/// (1 to 4), else 1: on the live box (two burstable cores) two helpers each
/// still ran the whole world, cost ~46% more CPU and gave no faster bots
/// (2026-12-16); 2 may pay off on a box with steady cores.
///
/// (16 fighters, 2026-12-21) Unset, the native bots go on two threads once
/// a match has more than [`ONE_HOST_BOTS`] bots: each bot costs its thread
/// ~2.4 ms of a 50 ms beat (cloud core), so fifteen on one thread took
/// 36-39 ms; on two, ~17.5 ms each for the same total CPU.
pub fn hosts(bots: usize) -> u8 {
    std::env::var("CLASH_BOT_HOSTS").ok().and_then(|v| v.parse::<u8>().ok()).unwrap_or(if bots > ONE_HOST_BOTS { 2 } else { 1 }).clamp(1, 4)
}

/// The most bots one thread plays when `CLASH_BOT_HOSTS` is unset.
pub const ONE_HOST_BOTS: usize = 7;

/// The helper process, while it runs, and when it was last started.
#[derive(Default)]
pub struct Helper {
    child: Option<Child>,
    /// (Rust core, slice 6) The bots played natively instead, in a thread
    /// of the server's own ([`crate::native_bots`]).
    native: Option<crate::native_bots::Native>,
    started: Option<Instant>,
    /// Said once: node could not be started.
    warned: bool,
}

impl Helper {
    /// Whether the helper is running now (one that exited is reaped).
    pub fn running(&mut self) -> bool {
        if let Some(n) = &mut self.native {
            if n.running() {
                return true;
            }
            eprintln!("dm: the native bots stopped");
            self.native = None;
            return false;
        }
        match &mut self.child {
            Some(c) => match c.try_wait() {
                Ok(None) => true,
                Ok(Some(status)) => {
                    eprintln!("dm: a bots' helper stopped ({status})");
                    self.child = None;
                    false
                }
                Err(_) => {
                    self.child = None;
                    false
                }
            },
            None => false,
        }
    }

    /// Started (when not running, and not started within [`RETRY`]): node
    /// on the script written to `dir`, told the server's `port` and the
    /// bots' `key`, and which helper it is (`part`).
    pub fn ensure(&mut self, dir: &std::path::Path, port: u16, key: &str, guns: bool, part: u8) {
        if self.running() || self.started.is_some_and(|t| t.elapsed() < RETRY) {
            return;
        }
        self.started = Some(Instant::now());
        if crate::native_bots::wanted(guns) {
            match crate::native_bots::Native::start(port, key, guns, part) {
                Ok(n) => {
                    println!("dm: the native bots {part} started");
                    self.native = Some(n);
                }
                Err(e) => eprintln!("dm: NO BOTS: the native bots could not start: {e}"),
            }
            return;
        }
        let node = std::env::var("CLASH_NODE").unwrap_or_else(|_| "node".into());
        let script = dir.join("bots.mjs");
        if let Err(e) = std::fs::create_dir_all(dir).and_then(|()| std::fs::write(&script, SCRIPT)) {
            eprintln!("dm: could not write the bots' helper to {}: {e}", script.display());
            return;
        }
        // (node before 22 has its WebSocket behind a flag)
        let flag = match Command::new(&node).arg("--version").output() {
            Ok(o) => {
                let v = String::from_utf8_lossy(&o.stdout);
                let major = v.trim().trim_start_matches('v').split('.').next().and_then(|m| m.parse::<u32>().ok()).unwrap_or(0);
                major < 22
            }
            Err(e) => {
                if !self.warned {
                    eprintln!("dm: NO BOTS: node ({node}) could not be run: {e}");
                    self.warned = true;
                }
                return;
            }
        };
        let mut cmd = Command::new(&node);
        if flag {
            cmd.arg("--experimental-websocket");
        }
        cmd.arg(&script).env("DM_URL", format!("http://127.0.0.1:{port}")).env("DM_KEY", key).env("DM_MODE", if guns { "guns" } else { "" }).env("DM_PART", part.to_string()).stdin(Stdio::null());
        match cmd.spawn() {
            Ok(c) => {
                println!("dm: the bots' helper {part} started (pid {})", c.id());
                self.child = Some(c);
            }
            Err(e) => eprintln!("dm: NO BOTS: the bots' helper could not start: {e}"),
        }
    }

    /// Stopped, if running.
    pub fn stop(&mut self) {
        if let Some(mut n) = self.native.take() {
            n.stop();
            println!("dm: the native bots stopped (helper retired)");
        }
        if let Some(mut c) = self.child.take() {
            let _ = c.kill();
            let _ = c.wait();
            println!("dm: a bots' helper stopped (helper retired)");
        }
        self.started = None;
    }
}

impl Drop for Helper {
    fn drop(&mut self) {
        self.stop();
    }
}
