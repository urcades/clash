//! Rust core, slice 6: the bots played natively, in the server's own
//! process (`docs/superpowers/specs/2026-12-16-rust-core-design.md`,
//! "Slice 6, planned").
//!
//! A thread plays the bots' host ([`clash_bots::Host`], the page's bots
//! ported to Rust) as the node helper did: a websocket client of this
//! server over loopback (`/ws?dm=bots&key=<key>`), so the match and its
//! sessions see the same socket and the same lines as before. A frame
//! every [`FRAME_MS`] on a fixed schedule, as `bots.mjs` ran it.
//!
//! `CLASH_BOTS=node` keeps the node helper ([`crate::bots`]) for both modes.

use clash_bots::{rng, Host};
use kit::ws::{self, Frame};
use std::io::{BufRead, BufReader, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// A frame every this many ms (bots.mjs's `FRAME_MS`).
pub const FRAME_MS: u64 = 50;
/// Nothing heard from the server this long: it is gone (bots.mjs's `SILENT_MS`).
const SILENT: Duration = Duration::from_secs(20);

/// Whether this match's bots are played natively (both matches, melee
/// since slice 6e), unless `CLASH_BOTS=node`.
pub fn wanted(_guns: bool) -> bool {
    std::env::var("CLASH_BOTS").map_or(true, |v| v != "node")
}

/// The native host's thread, while it runs.
pub struct Native {
    stop: Arc<AtomicBool>,
    stream: Option<TcpStream>,
    thread: Option<JoinHandle<()>>,
}

impl Native {
    /// Started: the host's thread, its socket to `port` showing `key`.
    pub fn start(port: u16, key: &str, guns: bool, part: u8) -> std::io::Result<Native> {
        let stream = connect(port, key, guns, part)?;
        let stop = Arc::new(AtomicBool::new(false));
        let (s2, st2) = (stream.try_clone()?, stop.clone());
        let thread = std::thread::Builder::new().name(format!("bots {part}")).spawn(move || {
            if let Err(e) = play(s2, guns, &st2) {
                eprintln!("dm: the native bots stopped: {e}");
            }
        })?;
        Ok(Native { stop, stream: Some(stream), thread: Some(thread) })
    }

    /// Whether it still runs.
    pub fn running(&self) -> bool {
        self.thread.as_ref().is_some_and(|t| !t.is_finished())
    }

    /// Retired under the match lock. Shut the socket and let the worker
    /// exit on its own so a cold graph build cannot stall the match.
    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(s) = self.stream.take() {
            let _ = s.shutdown(Shutdown::Both);
        }
        drop(self.thread.take());
    }
}

impl Drop for Native {
    fn drop(&mut self) {
        self.stop();
    }
}

/// The socket opened and upgraded, as a page opens it (Dm.wsUrl).
fn connect(port: u16, key: &str, guns: bool, part: u8) -> std::io::Result<TcpStream> {
    let mut s = TcpStream::connect(("127.0.0.1", port))?;
    s.set_nodelay(true)?;
    let part = if part > 0 { format!("&part={part}") } else { String::new() };
    // Share the pages' packed voxel frames and sparse armour patches. A
    // legacy listener forces a full item range read even for one lost cell.
    let mode = if guns { "&mode=guns" } else { "" };
    let r = seed().to_le_bytes();
    let nonce = ws::base64(&[r, r.map(|x| x.rotate_left(3))].concat());
    write!(s, "GET /ws?dm=bots&key={key}{part}{mode}&vox=1&quivers=1 HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {nonce}\r\nSec-WebSocket-Version: 13\r\n\r\n")?;
    // the answer's head, a byte at a time (nothing of the frames after it read)
    let mut head = Vec::new();
    let mut b = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        if std::io::Read::read(&mut s, &mut b)? == 0 || head.len() > 8192 {
            return Err(std::io::Error::other("the upgrade was not answered"));
        }
        head.push(b[0]);
    }
    let first = BufReader::new(&head[..]).lines().next().transpose()?.unwrap_or_default();
    if !first.contains(" 101 ") {
        return Err(std::io::Error::other(format!("the upgrade was refused: {first}")));
    }
    Ok(s)
}

fn seed() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64)
}

/// A frame as a client sends it: masked.
fn send(s: &mut TcpStream, f: &Frame, mask: &mut u32) -> std::io::Result<()> {
    *mask = mask.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    s.write_all(&ws::encode_with(f, Some(mask.to_le_bytes()), true))
}

/// The host played on `stream` until it closes, falls silent or is told
/// to stop.
fn play(stream: TcpStream, guns: bool, stop: &Arc<AtomicBool>) -> std::io::Result<()> {
    let (tx, rx) = mpsc::channel::<Frame>();
    let reading = stream.try_clone()?;
    std::thread::Builder::new().name("bots reader".into()).spawn(move || {
        let mut r = ws::Reader::of_server(BufReader::new(reading));
        loop {
            match r.next() {
                Ok(f) => {
                    let close = matches!(f, Frame::Close(_));
                    if tx.send(f).is_err() || close {
                        break;
                    }
                }
                Err(e) => {
                    eprintln!("dm: the native bots' socket: {e}");
                    break;
                }
            }
        }
    })?;
    let mut out = stream;
    let mut mask = seed() as u32;
    // Negotiate before the host asks for items. The first inventory is
    // still a full floor, and mixed commits always refresh that snapshot.
    send(&mut out, &Frame::Text("arrows~".into()), &mut mask)?;
    let t0 = Instant::now();
    let now = |t: Instant| t.duration_since(t0).as_secs_f64() * 1000.0;
    let mut host = Host::new(guns, Box::new(rng::Live::new(seed())));
    host.world.stop = Some(stop.clone());
    host.opened(now(Instant::now()));
    let mut heard = Instant::now();
    let mut due = Instant::now();
    let (mut frames, mut busy, mut minute) = (0u32, Duration::ZERO, Instant::now());
    while !stop.load(Ordering::Relaxed) {
        let start = Instant::now();
        loop {
            if stop.load(Ordering::Relaxed) {
                return Ok(());
            }
            match rx.try_recv() {
                Ok(f) => {
                    heard = Instant::now();
                    let t = now(heard);
                    match f {
                        // (2026-12-18: since the plans were sent as files, #169, the
                        // `place` frame names its plan; the native host has no fetch,
                        // so the text is put back in, or its bots played in the bare
                        // room, hanging over the yard's court)
                        Frame::Text(text) => host.text(t, &crate::place::frame_with_plan(&text)),
                        Frame::Binary(b) => host.binary(t, &b),
                        Frame::Ping(p) => send(&mut out, &Frame::Pong(p), &mut mask)?,
                        Frame::Pong(_) => {}
                        Frame::Close(_) => {
                            host.closed(t);
                            return Ok(());
                        }
                    }
                }
                Err(mpsc::TryRecvError::Empty) => break,
                Err(mpsc::TryRecvError::Disconnected) => return Err(std::io::Error::other("the socket closed")),
            }
        }
        if heard.elapsed() > SILENT {
            return Err(std::io::Error::other("the server fell silent"));
        }
        let t = now(Instant::now());
        host.advance(t);
        host.frame(t);
        for line in host.take_lines() {
            send(&mut out, &Frame::Text(line), &mut mask)?;
        }
        frames += 1;
        busy += start.elapsed();
        if minute.elapsed() >= Duration::from_secs(60) {
            println!("bots: {frames} frames in the minute, {:.1} ms of CPU a frame (native)", busy.as_secs_f64() * 1000.0 / f64::from(frames.max(1)));
            (frames, busy, minute) = (0, Duration::ZERO, Instant::now());
        }
        // (a fixed schedule: late, the next frame comes at once, but never
        // more than one behind)
        due += Duration::from_millis(FRAME_MS);
        let n = Instant::now();
        if due > n {
            std::thread::sleep(due - n);
        } else if n - due > Duration::from_millis(FRAME_MS) {
            due = n;
        }
    }
    Ok(())
}
