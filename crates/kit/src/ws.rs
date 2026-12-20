//! Just enough WebSocket (RFC 6455) for a page that talks many times a
//! second: the upgrade handshake (with a small SHA-1 and base64, since
//! the server takes no crates), frames in both directions, and a socket
//! that answers pings and closes by itself.
//!
//! A connection is two halves. Reading happens on the connection's own
//! thread ([`Socket::recv`]); writing goes through an [`Outbox`], a
//! channel drained by one writer thread per socket, so anyone may queue a
//! message for it without blocking on the network or spawning a thread
//! per message. Clients must mask their frames and the server never
//! does; a fragmented message is put back together, with control frames
//! allowed between its pieces.

use std::io::{self, BufReader, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// The GUID every handshake appends to the client's key.
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
/// The largest message accepted from a client; the pages send lines.
pub const MAX_MESSAGE: usize = 64 * 1024;
/// The longest message a server's socket is read for (its joins carry a
/// whole arena).
pub const MAX_SERVER_MESSAGE: usize = 256 * 1024 * 1024;

/// SHA-1 of `data`, for the handshake (not for anything secret).
pub fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x6745_2301, 0xEFCD_AB89, 0x98BA_DCFE, 0x1032_5476, 0xC3D2_E1F0];
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for block in msg.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([block[4 * i], block[4 * i + 1], block[4 * i + 2], block[4 * i + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A82_7999),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            (e, d, c, b, a) = (d, c, b.rotate_left(30), a, t);
        }
        for (x, y) in h.iter_mut().zip([a, b, c, d, e]) {
            *x = x.wrapping_add(y);
        }
    }
    let mut out = [0; 20];
    for (i, x) in h.iter().enumerate() {
        out[4 * i..4 * i + 4].copy_from_slice(&x.to_be_bytes());
    }
    out
}

/// Standard base64, padded.
pub fn base64(data: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ABC[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// The `Sec-WebSocket-Accept` answer to a client's `Sec-WebSocket-Key`.
pub fn accept_key(key: &str) -> String {
    base64(&sha1(format!("{}{GUID}", key.trim()).as_bytes()))
}

/// The handshake's answer, switching the connection over.
#[cfg(test)]
pub fn handshake(key: &str) -> String {
    handshake_for(&Offer { key: key.to_string(), deflate: false })
}

/// What the server agrees to, with compression: each message on its own
/// (no context kept between them, either way), so a socket keeps no
/// window and a message can be compressed once for every socket.
pub const DEFLATE: &str = "permessage-deflate; server_no_context_takeover; client_no_context_takeover";

fn handshake_for(offer: &Offer) -> String {
    let ext = if offer.deflate { format!("Sec-WebSocket-Extensions: {DEFLATE}\r\n") } else { String::new() };
    format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {}\r\n{ext}\r\n",
        accept_key(&offer.key)
    )
}

/// A client's upgrade: its key, and whether it offered `permessage-deflate`
/// (every browser does) in a form we can take: one asking for no
/// particular window of ours.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Offer {
    pub key: String,
    pub deflate: bool,
}

/// Whether a request's headers ask for a WebSocket, and its offer if so.
pub fn wants(headers: &[(String, String)]) -> Option<Offer> {
    let get = |name: &str| headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.trim());
    let upgrade = get("upgrade").is_some_and(|v| v.eq_ignore_ascii_case("websocket"));
    let key = upgrade.then(|| get("sec-websocket-key").map(str::to_string)).flatten()?;
    let deflate = headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("sec-websocket-extensions")).flat_map(|(_, v)| v.split(',')).any(|ext| {
        let mut p = ext.split(';').map(str::trim);
        p.next() == Some("permessage-deflate") && p.all(|param| !param.starts_with("server_max_window_bits=") || param.ends_with("=15"))
    });
    Some(Offer { key, deflate })
}

/// Messages shorter than this go as they are: a pose or a toast gains
/// nothing, and costs a compression.
pub const SQUEEZE: usize = 256;

/// `payload` as a compressed message's payload (RFC 7692 7.2.1): a block
/// that isn't the last, then the empty stored block a flush ends with,
/// less its four bytes `00 00 ff ff`.
pub fn squeeze(payload: &[u8]) -> Vec<u8> {
    let mut z = crate::deflate::deflate_flushed(payload);
    debug_assert!(z.ends_with(&[0, 0, 0xff, 0xff]));
    z.truncate(z.len() - 4);
    z
}

/// One frame, or one whole message once pieced together.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Frame {
    Text(String),
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    /// A close, with its status code if it gave one.
    Close(Option<u16>),
}

impl Frame {
    fn opcode(&self) -> u8 {
        match self {
            Frame::Text(_) => 1,
            Frame::Binary(_) => 2,
            Frame::Close(_) => 8,
            Frame::Ping(_) => 9,
            Frame::Pong(_) => 10,
        }
    }

    fn payload(&self) -> Vec<u8> {
        match self {
            Frame::Text(s) => s.as_bytes().to_vec(),
            Frame::Binary(b) | Frame::Ping(b) | Frame::Pong(b) => b.clone(),
            Frame::Close(code) => code.map_or(Vec::new(), |c| c.to_be_bytes().to_vec()),
        }
    }
}

/// A frame as the server sends it: final, unmasked.
pub fn encode(frame: &Frame) -> Vec<u8> {
    encode_with(frame, None, true)
}

/// A frame with an optional mask (what a client sends) and FIN bit; the
/// tests use it to play the client.
pub fn encode_with(frame: &Frame, mask: Option<[u8; 4]>, fin: bool) -> Vec<u8> {
    raw(frame.opcode(), &frame.payload(), mask, fin)
}

fn raw(opcode: u8, payload: &[u8], mask: Option<[u8; 4]>, fin: bool) -> Vec<u8> {
    raw_with(opcode, payload, mask, fin, false)
}

/// A frame with `rsv1` set or not: set, its payload is compressed.
fn raw_with(opcode: u8, payload: &[u8], mask: Option<[u8; 4]>, fin: bool, rsv1: bool) -> Vec<u8> {
    // At most ten bytes of framing plus an optional four-byte mask.
    let mut out = Vec::with_capacity(payload.len() + 14);
    out.push((fin as u8) << 7 | (rsv1 as u8) << 6 | opcode);
    let m = (mask.is_some() as u8) << 7;
    match payload.len() {
        n if n < 126 => out.push(m | n as u8),
        n if n <= u16::MAX as usize => {
            out.push(m | 126);
            out.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            out.push(m | 127);
            out.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    match mask {
        Some(k) => {
            out.extend_from_slice(&k);
            out.extend(payload.iter().enumerate().map(|(i, b)| b ^ k[i % 4]));
        }
        None => out.extend_from_slice(payload),
    }
    out
}

fn bad(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why.to_string())
}

/// Reads a client's frames, putting fragmented messages back together.
pub struct Reader<R> {
    inner: R,
    /// A fragmented message so far: its opcode and payload.
    partial: Option<(u8, Vec<u8>)>,
    /// Whether compression was agreed (a message may then set RSV1), and
    /// whether the message being pieced together set it.
    deflate: bool,
    squeezed: bool,
    /// Reading a server's frames (unmasked), as a client does.
    of_server: bool,
}

impl<R: Read> Reader<R> {
    pub fn new(inner: R) -> Self {
        Reader { inner, partial: None, deflate: false, squeezed: false, of_server: false }
    }

    /// A reader of what a server sends (its frames unmasked): the server's
    /// own bots play as a client of it (Rust core, slice 6).
    pub fn of_server(inner: R) -> Self {
        Reader { of_server: true, ..Reader::new(inner) }
    }

    /// A reader of a socket that agreed to `permessage-deflate`.
    pub fn deflating(inner: R) -> Self {
        Reader { deflate: true, ..Reader::new(inner) }
    }

    /// The next whole message or control frame. An unmasked frame, an
    /// unknown opcode, an over-long message or bad UTF-8 is an error, and
    /// the connection should close.
    pub fn next(&mut self) -> io::Result<Frame> {
        loop {
            let mut head = [0; 2];
            self.inner.read_exact(&mut head)?;
            let (fin, opcode, masked) = (head[0] & 0x80 != 0, head[0] & 0x0F, head[1] & 0x80 != 0);
            if masked == self.of_server {
                return Err(bad(if self.of_server { "a server frame must not be masked" } else { "a client frame must be masked" }));
            }
            let rsv1 = head[0] & 0x40 != 0;
            if head[0] & 0x30 != 0 || (rsv1 && (!self.deflate || opcode == 0 || opcode >= 8)) {
                return Err(bad("reserved bits"));
            }
            if opcode == 1 || opcode == 2 {
                self.squeezed = rsv1;
            }
            let len = match head[1] & 0x7F {
                126 => {
                    let mut b = [0; 2];
                    self.inner.read_exact(&mut b)?;
                    u16::from_be_bytes(b) as usize
                }
                127 => {
                    let mut b = [0; 8];
                    self.inner.read_exact(&mut b)?;
                    u64::from_be_bytes(b) as usize
                }
                n => n as usize,
            };
            let so_far = self.partial.as_ref().map_or(0, |p| p.1.len());
            let most = if self.of_server { MAX_SERVER_MESSAGE } else { MAX_MESSAGE };
            if len + so_far > most {
                return Err(bad("message too long"));
            }
            let mut key = [0; 4];
            if masked {
                self.inner.read_exact(&mut key)?;
            }
            let mut payload = vec![0; len];
            self.inner.read_exact(&mut payload)?;
            if masked {
                for (i, b) in payload.iter_mut().enumerate() {
                    *b ^= key[i % 4];
                }
            }
            let whole = match opcode {
                // control frames may come between a message's pieces
                8 => return Ok(Frame::Close((payload.len() >= 2).then(|| u16::from_be_bytes([payload[0], payload[1]])))),
                9 => return Ok(Frame::Ping(payload)),
                10 => return Ok(Frame::Pong(payload)),
                0 => {
                    let Some((op, mut data)) = self.partial.take() else { return Err(bad("a continuation of nothing")) };
                    data.extend(payload);
                    if !fin {
                        self.partial = Some((op, data));
                        continue;
                    }
                    (op, data)
                }
                1 | 2 if self.partial.is_some() => return Err(bad("a new message inside another")),
                1 | 2 if !fin => {
                    self.partial = Some((opcode, payload));
                    continue;
                }
                1 | 2 => (opcode, payload),
                _ => return Err(bad("unknown opcode")),
            };
            let whole = if std::mem::take(&mut self.squeezed) {
                let mut data = whole.1;
                data.extend_from_slice(&[0, 0, 0xff, 0xff]);
                (whole.0, crate::deflate::inflate_flushed(&data, if self.of_server { MAX_SERVER_MESSAGE } else { MAX_MESSAGE }).map_err(bad)?)
            } else {
                whole
            };
            return match whole {
                (1, data) => String::from_utf8(data).map(Frame::Text).map_err(|_| bad("text that isn't UTF-8")),
                (_, data) => Ok(Frame::Binary(data)),
            };
        }
    }
}

/// The sending half of a socket: frames queued for its writer thread.
/// Cloning it is cheap; the socket closes once every clone and the
/// reading half are gone.
#[derive(Clone)]
pub struct Outbox(Tx, bool);

/// Where an outbox's frames go: a live socket's writer, each frame
/// stamped with when it was queued (for [`waited`]), or a test's channel.
#[derive(Clone)]
enum Tx {
    Live(Sender<(Instant, Queued)>),
    Test(Sender<Vec<u8>>),
}

// Keep one-off frames owned. Each live recipient of a broadcast holds
// just a reference to its negotiated encoding until the writer drains it.
type Frames = Arc<Vec<Arc<Vec<u8>>>>;

enum Queued {
    Owned(Vec<u8>),
    Shared(Arc<Vec<u8>>),
    Batch(Frames),
}

/// Drain available frames through the existing quarter-megabyte write
/// threshold, including when a grouped handoff straddles the boundary.
fn write_batches(
    rx: std::sync::mpsc::Receiver<(Instant, Queued)>,
    mut send: impl FnMut(Instant, &[u8]) -> io::Result<()>,
) -> io::Result<()> {
    const LIMIT: usize = 256 * 1024;
    let mut buf = Vec::new();
    while let Ok(first) = rx.recv() {
        let mut oldest = first.0;
        buf.clear();
        for (stamp, queued) in std::iter::once(first).chain(rx.try_iter()) {
            match queued {
                Queued::Owned(v) => buf.extend_from_slice(&v),
                Queued::Shared(v) => buf.extend_from_slice(&v),
                Queued::Batch(frames) => {
                    for frame in frames.iter() {
                        if buf.len() >= LIMIT {
                            send(oldest, &buf)?;
                            buf.clear();
                            oldest = stamp;
                        }
                        buf.extend_from_slice(frame);
                    }
                }
            }
            if buf.len() >= LIMIT {
                break;
            }
        }
        send(oldest, &buf)?;
    }
    Ok(())
}

impl Tx {
    fn send(&self, bytes: Vec<u8>) -> Result<(), ()> {
        self.enqueue(Queued::Owned(bytes))
    }

    fn enqueue(&self, bytes: Queued) -> Result<(), ()> {
        match self {
            Tx::Live(tx) => tx.send((Instant::now(), bytes)).map_err(|_| ()),
            Tx::Test(tx) => {
                let owned = match bytes {
                    Queued::Owned(v) => v,
                    Queued::Shared(v) => Arc::unwrap_or_clone(v),
                    Queued::Batch(frames) => {
                        // Test outboxes expose one event per wire frame.
                        for frame in frames.iter() {
                            tx.send(frame.as_ref().clone()).map_err(|_| ())?;
                        }
                        return Ok(());
                    }
                };
                tx.send(owned).map_err(|_| ())
            }
        }
    }
}

/// (Measuring the send queue) Every socket writer's batches over the last
/// minute: how long the oldest frame in each batch waited from being
/// queued to its write starting, how long the write took, and its size.
struct Waits {
    wait_us: Vec<u64>,
    most_write_us: u64,
    most_bytes: usize,
    since: Instant,
}

impl Waits {
    fn new(since: Instant) -> Self {
        Self { wait_us: Vec::new(), most_write_us: 0, most_bytes: 0, since }
    }

    fn record(&mut self, now: Instant, wait: Duration, write: Duration, bytes: usize) -> Option<Self> {
        self.wait_us.push(u64::try_from(wait.as_micros()).unwrap_or(u64::MAX));
        self.most_write_us = self.most_write_us.max(u64::try_from(write.as_micros()).unwrap_or(u64::MAX));
        self.most_bytes = self.most_bytes.max(bytes);
        // The first batch at or past the deadline still belongs to the old window.
        if now.duration_since(self.since) < Duration::from_secs(60) {
            return None;
        }
        Some(std::mem::replace(self, Self::new(now)))
    }
}

fn waits() -> std::sync::MutexGuard<'static, Waits> {
    static W: OnceLock<Mutex<Waits>> = OnceLock::new();
    W.get_or_init(|| Mutex::new(Waits::new(Instant::now())))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// A writer's batch of `bytes` waited `wait` (its oldest frame) and took
/// `write`. Once a minute, one line on the server's output:
/// `ws: N batches · oldest frame waited p50 … p95 … p99 … max … ms (K over 50 ms) · slowest write … ms · biggest batch … KB`.
fn waited(wait: Duration, write: Duration, bytes: usize) {
    // Every socket writer uses this lock. Hand off the whole window
    // before sorting so other rooms can keep writing during the report.
    let mut current = waits();
    let Some(w) = current.record(Instant::now(), wait, write, bytes) else { return };
    drop(current);
    let mut v = w.wait_us;
    v.sort_unstable();
    let at = |q: f64| v[((v.len() - 1) as f64 * q) as usize] as f64 / 1000.0;
    let line = format!(
        "ws: {} batches · oldest frame waited p50 {:.2} p95 {:.2} p99 {:.1} max {:.1} ms ({} over 50 ms) · slowest write {:.1} ms · biggest batch {} KB",
        v.len(),
        at(0.5),
        at(0.95),
        at(0.99),
        at(1.0),
        v.iter().filter(|&&us| us > 50_000).count(),
        w.most_write_us as f64 / 1000.0,
        w.most_bytes / 1024
    );
    println!("{line}");
}

/// One broadcast. A plain-only audience (e.g. native bots) never pays
/// for deflate. Cache even an unsuccessful attempt for mixed audiences.
pub struct Prepared {
    opcode: u8,
    payload_at: usize,
    plain: Arc<Vec<u8>>,
    squeezed: OnceLock<Option<Arc<Vec<u8>>>>,
}

impl Prepared {
    pub fn text(s: &str) -> Prepared {
        Prepared::of(1, s.as_bytes())
    }

    /// A binary message made ready once (a pose frame, a body's voxels):
    /// they shrink as well as text does (a pose frame about five times).
    pub fn binary(b: &[u8]) -> Prepared {
        Prepared::of(2, b)
    }

    fn of(opcode: u8, payload: &[u8]) -> Prepared {
        let plain = Arc::new(raw(opcode, payload, None, true));
        // Server frames are unmasked. Keep a single copy of the payload
        // behind the variable-length header for any later compression.
        Prepared { opcode, payload_at: plain.len() - payload.len(), plain, squeezed: OnceLock::new() }
    }

    fn bytes(&self, deflate: bool) -> &Arc<Vec<u8>> {
        let payload = &self.plain[self.payload_at..];
        if !deflate || payload.len() < SQUEEZE {
            return &self.plain;
        }
        let compressed = self.squeezed.get_or_init(|| {
            let z = squeeze(payload);
            (z.len() < payload.len()).then(|| Arc::new(raw_with(self.opcode, &z, None, true, true)))
        });
        compressed.as_ref().unwrap_or(&self.plain)
    }
}

/// A short ordered broadcast. Each audience shares a list of references
/// to already framed messages. Deflate still applies to each individually.
pub struct PreparedBatch<'a> {
    messages: Vec<&'a Prepared>,
    plain: OnceLock<Frames>,
    squeezed: OnceLock<Frames>,
}

impl<'a> PreparedBatch<'a> {
    pub fn new(messages: Vec<&'a Prepared>) -> Self {
        Self { messages, plain: OnceLock::new(), squeezed: OnceLock::new() }
    }

    fn frames(&self, deflate: bool) -> &Frames {
        let slot = if deflate { &self.squeezed } else { &self.plain };
        slot.get_or_init(|| Arc::new(self.messages.iter().map(|p| p.bytes(deflate).clone()).collect()))
    }
}

impl Outbox {
    /// Queue a frame (a long text or binary one compressed if this socket
    /// agreed to it); `false` once the socket has closed.
    pub fn send(&self, frame: &Frame) -> bool {
        match frame {
            Frame::Text(s) if self.1 && s.len() >= SQUEEZE => self.prepared(&Prepared::text(s)),
            Frame::Binary(b) if self.1 && b.len() >= SQUEEZE => self.prepared(&Prepared::binary(b)),
            _ => self.0.send(encode(frame)).is_ok(),
        }
    }

    /// Queue a prepared message, compressed if this socket agreed to it.
    pub fn prepared(&self, p: &Prepared) -> bool {
        let bytes = Arc::clone(p.bytes(self.1));
        self.0.enqueue(Queued::Shared(bytes)).is_ok()
    }

    /// Queue several prepared messages in one handoff to the socket writer.
    pub fn prepared_batch(&self, batch: &PreparedBatch<'_>) -> bool {
        match batch.messages.as_slice() {
            [] => true,
            [p] => self.prepared(p),
            _ => self.0.enqueue(Queued::Batch(batch.frames(self.1).clone())).is_ok(),
        }
    }

    /// Queue a frame already encoded (`encode`): one encoding for many
    /// sockets.
    pub fn raw(&self, bytes: Vec<u8>) -> bool {
        self.0.send(bytes).is_ok()
    }

    /// Queue a text message, compressed if it's long and the socket
    /// agreed to it.
    pub fn text(&self, s: &str) -> bool {
        if self.1 && s.len() >= SQUEEZE {
            return self.prepared(&Prepared::text(s));
        }
        self.0.send(raw(1, s.as_bytes(), None, true)).is_ok()
    }

    /// An outbox whose frames go to `tx`, encoded: for apps' tests.
    pub fn test(tx: Sender<Vec<u8>>) -> Self {
        Outbox(Tx::Test(tx), false)
    }

    /// The same, for a socket that agreed to compression.
    #[cfg(test)]
    pub fn test_deflating(tx: Sender<Vec<u8>>) -> Self {
        Outbox(Tx::Test(tx), true)
    }
}

/// What a socket hands its owner: messages, and the pongs that come back
/// for its pings (for timing the round trip).
#[derive(Debug, PartialEq, Eq)]
pub enum Message {
    Text(String),
    Binary(Vec<u8>),
    Pong(Vec<u8>),
}

/// An open socket: frames read here, on the connection's thread, and
/// sent through its [`Outbox`].
pub struct Socket {
    reader: Reader<BufReader<TcpStream>>,
    out: Outbox,
}

// Keep read-ahead across recv calls. One socket read can supply the
// header, mask, payload and any adjacent frames already available.
// BufReader doesn't wait for the buffer to fill.
fn client_reader<R: Read>(stream: R, deflate: bool) -> Reader<BufReader<R>> {
    let input = BufReader::new(stream);
    if deflate { Reader::deflating(input) } else { Reader::new(input) }
}

impl Socket {
    /// Answer the handshake for `offer` on `stream` and start its writer.
    /// The writer sends whatever has queued in one write: under load, many
    /// frames a syscall.
    pub fn accept(mut stream: TcpStream, offer: &Offer) -> io::Result<Socket> {
        stream.write_all(handshake_for(offer).as_bytes())?;
        stream.set_nodelay(true)?;
        let mut writer = stream.try_clone()?;
        let (tx, rx) = channel::<(Instant, Queued)>();
        std::thread::spawn(move || {
            let _ = write_batches(rx, |oldest, buf| {
                let start = Instant::now();
                writer.write_all(buf)?;
                waited(start - oldest, start.elapsed(), buf.len());
                Ok(())
            });
            let _ = writer.shutdown(Shutdown::Both);
        });
        let reader = client_reader(stream, offer.deflate);
        Ok(Socket { reader, out: Outbox(Tx::Live(tx), offer.deflate) })
    }

    pub fn outbox(&self) -> Outbox {
        self.out.clone()
    }

    /// The next message, answering pings and a close along the way;
    /// `None` once the socket has closed or broken.
    pub fn recv(&mut self) -> Option<Message> {
        loop {
            match self.reader.next() {
                Ok(Frame::Text(s)) => return Some(Message::Text(s)),
                Ok(Frame::Binary(b)) => return Some(Message::Binary(b)),
                Ok(Frame::Pong(p)) => return Some(Message::Pong(p)),
                Ok(Frame::Ping(p)) => {
                    self.out.send(&Frame::Pong(p));
                }
                Ok(Frame::Close(code)) => {
                    self.out.send(&Frame::Close(code.or(Some(1000))));
                    return None;
                }
                Err(_) => {
                    self.out.send(&Frame::Close(Some(1002)));
                    return None;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writer_waits_rotate_whole_windows_including_the_boundary_batch() {
        let start = Instant::now();
        let minute = Duration::from_secs(60);
        let ms = Duration::from_millis;
        let mut current = Waits::new(start);
        assert!(current.record(start, ms(51), ms(8), 300).is_none());
        assert!(current.record(start + minute - ms(1), ms(50), ms(4), 200).is_none());
        let first = current.record(start + minute, ms(7), ms(6), 400).unwrap();
        assert_eq!(first.wait_us, [51_000, 50_000, 7_000]);
        assert_eq!((first.most_write_us, first.most_bytes), (8_000, 400));

        // The next writer can record against a fresh window while the
        // previous writer still owns the unsorted samples.
        assert!(current.record(start + minute, ms(1), ms(2), 100).is_none());
        let second = current.record(start + minute * 2, ms(3), ms(5), 80).unwrap();
        assert_eq!(second.wait_us, [1_000, 3_000]);
        assert_eq!((second.most_write_us, second.most_bytes), (5_000, 100));
        assert_eq!(first.wait_us.len() + second.wait_us.len(), 5);
        assert!(current.wait_us.is_empty());
    }

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn sha1_and_base64_match_their_test_vectors() {
        assert_eq!(hex(&sha1(b"")), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(hex(&sha1(b"abc")), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(
            hex(&sha1(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")),
            "84983e441c3bd26ebaae4aa1f95129e5e54670f1"
        );
        assert_eq!(hex(&sha1(&vec![b'a'; 1_000_000])), "34aa973cd4c4daa4f61eeb2bdbad27316534016f");
        for (plain, coded) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foob", "Zm9vYg=="), ("fooba", "Zm9vYmE="), ("foobar", "Zm9vYmFy")] {
            assert_eq!(base64(plain.as_bytes()), coded);
        }
        // RFC 6455's own example.
        assert_eq!(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
        let headers = vec![("Upgrade".to_string(), "WebSocket".to_string()), ("Sec-WebSocket-Key".to_string(), " k== ".to_string())];
        assert_eq!(wants(&headers), Some(Offer { key: "k==".into(), deflate: false }));
        assert_eq!(wants(&headers[1..]), None, "no upgrade asked for");
    }

    #[test]
    fn frames_encode_and_decode_masked_and_in_pieces() {
        // The server's frames: unmasked, with 7-bit, 16-bit and 64-bit lengths.
        assert_eq!(encode(&Frame::Text("Hello".into())), b"\x81\x05Hello");
        assert_eq!(&encode(&Frame::Binary(vec![0; 300]))[..4], &[0x82, 126, 1, 44]);
        assert_eq!(&encode(&Frame::Binary(vec![0; 70_000]))[..10], &[0x82, 127, 0, 0, 0, 0, 0, 1, 0x11, 0x70]);
        assert_eq!(encode(&Frame::Close(Some(1000))), [0x88, 2, 0x03, 0xE8]);

        // RFC 6455's masked "Hello", a ping between the pieces of a
        // fragmented message, a pong, a 16-bit length, and a close.
        let k = Some([0x37, 0xfa, 0x21, 0x3d]);
        let mut wire = vec![0x81, 0x85, 0x37, 0xfa, 0x21, 0x3d, 0x7f, 0x9f, 0x4d, 0x51, 0x58];
        wire.extend(encode_with(&Frame::Text("Hel".into()), k, false));
        wire.extend(encode_with(&Frame::Ping(b"t".to_vec()), k, true));
        wire.extend(raw(0, b"lo", k, true));
        wire.extend(encode_with(&Frame::Pong(b"42".to_vec()), k, true));
        wire.extend(encode_with(&Frame::Binary(vec![7; 200]), k, true));
        wire.extend(encode_with(&Frame::Close(Some(1001)), k, true));
        let mut r = Reader::new(&wire[..]);
        assert_eq!(r.next().unwrap(), Frame::Text("Hello".into()));
        assert_eq!(r.next().unwrap(), Frame::Ping(b"t".to_vec()), "a control frame between pieces");
        assert_eq!(r.next().unwrap(), Frame::Text("Hello".into()), "the pieces put together");
        assert_eq!(r.next().unwrap(), Frame::Pong(b"42".to_vec()));
        assert_eq!(r.next().unwrap(), Frame::Binary(vec![7; 200]));
        assert_eq!(r.next().unwrap(), Frame::Close(Some(1001)));
        assert!(r.next().is_err(), "nothing more");

        // Refused: an unmasked client frame, a stray continuation, and a
        // message over the limit.
        assert!(Reader::new(&encode(&Frame::Text("x".into()))[..]).next().is_err());
        assert!(Reader::new(&raw(0, b"x", k, true)[..]).next().is_err());
        assert!(Reader::new(&encode_with(&Frame::Binary(vec![0; MAX_MESSAGE + 1]), k, true)[..]).next().is_err());
    }

    #[test]
    fn buffered_input_keeps_adjacent_frames_in_order_across_short_reads() {
        let k = Some([7, 2, 6, 5]);
        let text = "a compressed message ".repeat(80);
        let wire = [
            encode_with(&Frame::Text("first".into()), k, true),
            raw_with(1, &squeeze(text.as_bytes()), k, true, true),
            encode_with(&Frame::Ping(vec![3]), k, true),
            encode_with(&Frame::Binary(vec![9; 300]), k, true),
            encode_with(&Frame::Close(Some(1000)), k, true),
        ].concat();
        for chunk in [1, 3, 7, wire.len()] {
            let mut r = client_reader(Input { bytes: &wire, chunk, calls: 0 }, true);
            assert_eq!(r.next().unwrap(), Frame::Text("first".into()));
            assert_eq!(r.next().unwrap(), Frame::Text(text.clone()));
            assert_eq!(r.next().unwrap(), Frame::Ping(vec![3]));
            assert_eq!(r.next().unwrap(), Frame::Binary(vec![9; 300]));
            assert_eq!(r.next().unwrap(), Frame::Close(Some(1000)));
        }
    }

    // Count actual calls to the underlying Read without depending on
    // how loopback TCP schedules writes or splits packets.
    struct Input<'a> {
        bytes: &'a [u8],
        chunk: usize,
        calls: usize,
    }

    impl Read for Input<'_> {
        fn read(&mut self, dst: &mut [u8]) -> io::Result<usize> {
            self.calls += 1;
            let n = self.chunk.min(dst.len());
            self.bytes.read(&mut dst[..n])
        }
    }

    #[test]
    fn buffered_input_read_counts() {
        // A 42-word pose, trigger and nine-sample rifle hit like
        // tools/perf/shellshock.mjs, each in its own masked frame.
        let angles = " 125 -50 260 0 0 30 -120".repeat(5);
        let mut shot = String::from("shot 4242 1 rifle-round shot point 0 0 1 9");
        for i in -4..=4 {
            let z = 3000 + i * 100;
            shot.push_str(&format!(" 1000 1250 {} 1000 1250 {z}", z - 15));
        }
        shot.push_str(&format!(" 1 2 A 1000 0 3000 0 0 0 0{angles}"));
        let frames = [
            Frame::Text(format!("dm-at 1000 0 -2000 3142 0 0 0{angles}")),
            Frame::Text("fire 1 4242 1000 1250 -2000 0 0 1000 0 0 0".into()),
            Frame::Text(shot),
        ];
        let count = |messages: &[Frame]| {
            let wire: Vec<_> = messages.iter().enumerate()
                .flat_map(|(i, f)| encode_with(f, Some([1, 2, 3, i as u8]), true))
                .collect();
            let input = || Input { bytes: &wire, chunk: wire.len(), calls: 0 };
            let mut raw = Reader::new(input());
            let mut buffered = client_reader(input(), false);
            for expected in messages {
                assert_eq!(&raw.next().unwrap(), expected);
                assert_eq!(&buffered.next().unwrap(), expected);
            }
            (raw.inner.calls, buffered.inner.get_ref().calls)
        };
        let separate = frames.each_ref().map(|f| count(std::slice::from_ref(f)));
        let adjacent = count(&frames);
        println!("underlying reads (raw, buffered) per frame {separate:?}, adjacent {adjacent:?}");
        assert_eq!(separate, [(4, 1), (3, 1), (4, 1)]);
        assert_eq!(adjacent, (11, 1));
    }

    #[test]
    fn permessage_deflate_is_agreed_and_long_messages_go_compressed_both_ways() {
        let h = |ext: &str| vec![("Upgrade".to_string(), "websocket".to_string()), ("Sec-WebSocket-Key".to_string(), "k==".to_string()), ("Sec-WebSocket-Extensions".to_string(), ext.to_string())];
        // what Chrome and Firefox offer
        assert!(wants(&h("permessage-deflate; client_max_window_bits")).unwrap().deflate);
        assert!(wants(&h("x-webkit-deflate-frame, permessage-deflate")).unwrap().deflate);
        assert!(!wants(&h("permessage-deflate; server_max_window_bits=10")).unwrap().deflate, "we keep a full window");
        assert!(!wants(&h("x-webkit-deflate-frame")).unwrap().deflate);
        assert!(handshake_for(&Offer { key: "k==".into(), deflate: true }).contains(&format!("\r\nSec-WebSocket-Extensions: {DEFLATE}\r\n")));
        assert!(!handshake("k==").contains("Extensions"));

        // a long message goes compressed (RSV1) to a socket that agreed,
        // as it is to one that didn't, and a short one as it is to both
        let (tx, rx) = channel();
        let (yes, no) = (Outbox::test_deflating(tx.clone()), Outbox::test(tx));
        let long = format!("faces\ne 7\n{}", "+ 12 3 40 2 5\n".repeat(200));
        yes.text(&long);
        no.text(&long);
        yes.text("toast\nhi");
        let p = Prepared::text(&long);
        yes.prepared(&p);
        no.prepared(&p);
        let frames: Vec<Vec<u8>> = rx.try_iter().collect();
        let payload = |f: &[u8]| -> Vec<u8> {
            let skip = match f[1] & 127 { 126 => 4, 127 => 10, _ => 2 };
            f[skip..].to_vec()
        };
        assert_eq!(frames[0][0], 0x80 | 0x40 | 1, "final, compressed, text");
        assert!(frames[0].len() * 5 < long.len());
        let mut back = payload(&frames[0]);
        back.extend_from_slice(&[0, 0, 0xff, 0xff]);
        assert_eq!(crate::deflate::inflate_flushed(&back, 1 << 20).unwrap(), long.as_bytes());
        assert_eq!(frames[1], encode(&Frame::Text(long.clone())));
        assert_eq!(frames[2], encode(&Frame::Text("toast\nhi".into())));
        assert_eq!((&frames[3], &frames[4]), (&frames[0], &frames[1]));

        // binary the same: a long one compressed, opcode 2, a short one not
        let (tx, rx) = channel();
        let yes = Outbox::test_deflating(tx);
        let bin: Vec<u8> = (0..600u32).map(|i| (i % 7) as u8).collect();
        yes.send(&Frame::Binary(bin.clone()));
        yes.send(&Frame::Binary(vec![7; 20]));
        let frames: Vec<Vec<u8>> = rx.try_iter().collect();
        assert_eq!(frames[0][0], 0x80 | 0x40 | 2, "final, compressed, binary");
        let mut back = payload(&frames[0]);
        back.extend_from_slice(&[0, 0, 0xff, 0xff]);
        assert_eq!(crate::deflate::inflate_flushed(&back, 1 << 20).unwrap(), bin);
        assert_eq!(frames[1], encode(&Frame::Binary(vec![7; 20])));

        // a browser's compressed frame (masked, RSV1) reads as its text;
        // RSV1 without the extension is refused
        let k = Some([9, 8, 7, 6]);
        let z = squeeze(long.as_bytes());
        let wire = raw_with(1, &z, k, true, true);
        assert_eq!(Reader::deflating(&wire[..]).next().unwrap(), Frame::Text(long.clone()));
        assert!(Reader::new(&wire[..]).next().is_err());
        // in pieces: RSV1 on the first only
        let (a, b) = z.split_at(z.len() / 2);
        let wire = [raw_with(1, a, k, false, true), raw_with(0, b, k, true, false)].concat();
        assert_eq!(Reader::deflating(&wire[..]).next().unwrap(), Frame::Text(long));
        // and a plain frame still reads plain
        assert_eq!(Reader::deflating(&encode_with(&Frame::Text("m 1".into()), k, true)[..]).next().unwrap(), Frame::Text("m 1".into()));
    }

    #[test]
    fn broadcasts_defer_deflate_and_share_the_selected_encoding_in_fifo_order() {
        let (tx, rx) = channel();
        let plain = Outbox(Tx::Live(tx.clone()), false);
        let zipped = Outbox(Tx::Live(tx), true);
        let data = vec![7; 70_000];
        let p = Prepared::binary(&data);
        let before = Instant::now();
        assert!(plain.prepared(&p));
        assert!(plain.prepared(&p));
        assert!(p.squeezed.get().is_none());
        assert!(zipped.text("small"));
        assert!(zipped.prepared(&p));
        assert!(zipped.prepared(&p));
        assert!(plain.prepared(&p));
        let (when, frames): (Vec<_>, Vec<_>) = rx.try_iter().unzip();
        assert_eq!(frames.len(), 6);
        assert!(when[0] >= before && when.windows(2).all(|t| t[0] <= t[1]));
        let frames: Vec<&[u8]> = frames.iter().map(|frame| match frame {
            Queued::Owned(v) => v.as_slice(),
            Queued::Shared(v) => v.as_slice(),
            Queued::Batch(_) => panic!("unexpected batch"),
        }).collect();
        assert_eq!(frames[0], encode(&Frame::Binary(data.clone())));
        assert_eq!(frames[2], encode(&Frame::Text("small".into())));
        assert_eq!(frames[3], raw_with(2, &squeeze(&data), None, true, true));
        for (i, j) in [(0, 1), (0, 5), (3, 4)] {
            assert_eq!(frames[i].as_ptr(), frames[j].as_ptr());
        }
        drop(rx);
        assert!(!plain.prepared(&p));
        assert!(!zipped.prepared(&p));
    }

    #[test]
    fn prepared_batches_share_one_handoff_and_preserve_wire_frames_and_order() {
        let (tx, rx) = channel();
        let plain = Outbox(Tx::Live(tx.clone()), false);
        let zipped = Outbox(Tx::Live(tx), true);
        let data = vec![7; 4096];
        let first = Prepared::binary(&data);
        let second = Prepared::text("small");
        let batch = PreparedBatch::new(vec![&first, &second]);
        assert!(plain.prepared_batch(&batch));
        assert!(first.squeezed.get().is_none());
        assert!(plain.prepared_batch(&batch));
        assert!(zipped.prepared_batch(&batch));
        assert!(plain.text("end"));
        let queued: Vec<_> = rx.try_iter().map(|(_, q)| q).collect();
        assert_eq!(queued.len(), 4);
        let [Queued::Batch(a), Queued::Batch(b), Queued::Batch(c), _] = &queued[..] else {
            panic!("expected three grouped handoffs followed by one message");
        };
        assert!(Arc::ptr_eq(a, b));
        assert!(Arc::ptr_eq(&a[0], first.bytes(false)));
        assert!(Arc::ptr_eq(&c[0], first.bytes(true)));
        assert!(Arc::ptr_eq(&a[1], &c[1]));
        let (tx, drain) = channel();
        let start = Instant::now();
        let stamp = start + Duration::from_millis(1);
        let prefix = 256 * 1024 - a[0].len();
        tx.send((start, Queued::Owned(vec![0; prefix]))).unwrap();
        for q in queued {
            tx.send((stamp, q)).unwrap();
        }
        drop(tx);
        let mut bytes = Vec::new();
        let mut writes = Vec::new();
        write_batches(drain, |oldest, buf| {
            writes.push((oldest, buf.len()));
            bytes.extend_from_slice(buf);
            Ok(())
        }).unwrap();
        assert_eq!(writes.len(), 2);
        assert_eq!(writes[0], (start, 256 * 1024));
        assert_eq!(writes[1].0, stamp);
        let bytes = &bytes[prefix..];
        let mut reader = Reader { deflate: true, ..Reader::of_server(&bytes[..]) };
        for _ in 0..3 {
            assert_eq!(reader.next().unwrap(), Frame::Binary(data.clone()));
            assert_eq!(reader.next().unwrap(), Frame::Text("small".into()));
        }
        assert_eq!(reader.next().unwrap(), Frame::Text("end".into()));
        assert!(reader.inner.is_empty());
        drop(rx);
        assert!(!plain.prepared_batch(&batch));
        assert!(!zipped.prepared_batch(&batch));
    }

    #[test]
    fn broadcasts_skip_short_payloads_and_remember_incompressible_ones() {
        let short = Prepared::binary(&[0; SQUEEZE - 1]);
        assert!(Arc::ptr_eq(short.bytes(true), short.bytes(false)));
        assert!(short.squeezed.get().is_none());
        let unique: Vec<_> = (0..=255u8).collect();
        let p = Prepared::binary(&unique);
        assert!(Arc::ptr_eq(p.bytes(true), p.bytes(false)));
        assert!(matches!(p.squeezed.get(), Some(None)));
    }

    #[test]
    fn a_socket_answers_pings_and_closes() {
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (server, _) = listener.accept().unwrap();
        let mut sock = Socket::accept(server, &Offer { key: "dGhlIHNhbXBsZSBub25jZQ==".into(), deflate: false }).unwrap();
        let k = Some([1, 2, 3, 4]);
        client.write_all(&encode_with(&Frame::Ping(b"hi".to_vec()), k, true)).unwrap();
        client.write_all(&encode_with(&Frame::Text("m 1".into()), k, true)).unwrap();
        client.write_all(&encode_with(&Frame::Close(Some(1000)), k, true)).unwrap();
        assert_eq!(sock.recv(), Some(Message::Text("m 1".into())));
        sock.outbox().text("too late?");
        assert_eq!(sock.recv(), None);
        drop(sock);
        let mut heard = Vec::new();
        client.read_to_end(&mut heard).unwrap();
        let head = handshake("dGhlIHNhbXBsZSBub25jZQ==");
        assert!(heard.starts_with(head.as_bytes()));
        let rest = &heard[head.len()..];
        assert_eq!(&rest[..4], b"\x8a\x02hi", "the ping answered");
        assert!(rest.ends_with(&[0x88, 2, 0x03, 0xE8]), "the close echoed");
    }
}
