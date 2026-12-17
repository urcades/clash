//! Just enough WebSocket (RFC 6455) for a page that talks many times a
//! second: the upgrade handshake (with a small SHA-1 and base64, since
//! the server takes no crates), frames in both directions, and a socket
//! that answers pings and closes by itself.
//!
//! A connection is two halves. Reading happens on the connection's own
//! thread ([`Socket::recv`]); writing goes through an [`Outbox`], a
//! queue drained by one writer thread per socket, so anyone may queue a
//! message for it without blocking on the network or spawning a thread
//! per message. Clients must mask their frames and the server never
//! does; a fragmented message is put back together, with control frames
//! allowed between its pieces.

use std::collections::VecDeque;
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::mpsc::{Sender, SyncSender, sync_channel};
use std::sync::{Arc, Mutex};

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
    let mut out = vec![(fin as u8) << 7 | (rsv1 as u8) << 6 | opcode];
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
pub struct Outbox(Delivery, bool);

#[derive(Clone)]
enum Delivery {
    Direct(Sender<Vec<u8>>),
    Socket {
        pending: Arc<Mutex<Pending>>,
        wake: SyncSender<()>,
        stream: Arc<TcpStream>,
    },
}

// Only explicitly marked bulk may be overtaken. Ordinary sends are
// barriers, including setup, roster, resync and WebSocket control frames.
enum Lane {
    Bulk,
    Combat,
    Ordered,
}

const WRITE_BATCH: usize = 16 * 1024;
const COMBAT_BURST: usize = 8;
// Do not silently lose a delta or block a match producer on a slow peer.
// Above either limit the socket closes and the client gets a fresh baseline.
const MAX_PENDING_BYTES: usize = 32 * 1024 * 1024;
const MAX_PENDING_FRAMES: usize = 32 * 1024;

struct Reply {
    // Counts on the ordinary stream, including bulk. Never cross a
    // barrier, or let newer bulk jump ahead of this reply for fairness.
    barrier: u64,
    queued_at: u64,
    bytes: Vec<u8>,
}

#[derive(Default)]
struct Pending {
    ordinary: VecDeque<Vec<u8>>,
    combat: VecDeque<Reply>,
    sent: u64,
    barrier: u64,
    burst: usize,
    bytes: usize,
    oversized: usize,
    closed: bool,
}

impl Pending {
    fn empty(&self) -> bool {
        self.ordinary.is_empty() && self.combat.is_empty()
    }

    fn push(&mut self, lane: Lane, bytes: Vec<u8>) -> bool {
        // Whole-arena joins can exceed the ordinary backlog limit. Reserve
        // space for one such ordered frame (10 bytes of server framing).
        let large = bytes.len() > MAX_PENDING_BYTES;
        let fits = if large {
            matches!(lane, Lane::Ordered) && self.oversized == 0 && bytes.len() <= MAX_SERVER_MESSAGE + 10
        } else {
            self.bytes - self.oversized + bytes.len() <= MAX_PENDING_BYTES
        };
        if self.closed || !fits || self.ordinary.len() + self.combat.len() >= MAX_PENDING_FRAMES {
            self.closed = true;
            return false;
        }
        if large {
            self.oversized = bytes.len();
        }
        self.bytes += bytes.len();
        let queued_at = self.sent + self.ordinary.len() as u64;
        match lane {
            Lane::Combat => self.combat.push_back(Reply { barrier: self.barrier, queued_at, bytes }),
            Lane::Ordered | Lane::Bulk => {
                if matches!(lane, Lane::Ordered) {
                    self.barrier = queued_at + 1;
                }
                self.ordinary.push_back(bytes);
            }
        }
        true
    }

    // Reconsider priorities between writes, never mid-frame. A large
    // indivisible frame goes alone, rather than filling a small reply's batch.
    fn batch(&mut self, buf: &mut Vec<u8>) {
        buf.clear();
        while !self.empty() {
            let urgent = self.combat.front().filter(|r| {
                self.sent >= r.barrier && (self.burst < COMBAT_BURST || self.sent == r.queued_at)
            });
            let len = urgent.map_or_else(|| self.ordinary[0].len(), |r| r.bytes.len());
            if !buf.is_empty() && buf.len() + len > WRITE_BATCH {
                break;
            }
            let bytes = if let Some(r) = urgent {
                if self.sent < r.queued_at {
                    self.burst += 1;
                }
                self.combat.pop_front().unwrap().bytes
            } else {
                self.burst = 0;
                self.sent += 1;
                self.ordinary.pop_front().unwrap()
            };
            self.bytes -= len;
            if len > MAX_PENDING_BYTES {
                self.oversized = 0;
            }
            if len >= WRITE_BATCH {
                *buf = bytes;
                break;
            }
            buf.extend_from_slice(&bytes);
        }
    }
}

impl Delivery {
    fn enqueue(&self, lane: Lane, bytes: Vec<u8>) -> bool {
        let (pending, wake, stream) = match self {
            Self::Direct(tx) => return tx.send(bytes).is_ok(),
            Self::Socket { pending, wake, stream } => (pending, wake, stream),
        };
        let mut q = pending.lock().unwrap();
        let notify = q.empty();
        if !q.push(lane, bytes) {
            drop(q);
            let _ = stream.shutdown(Shutdown::Both);
            return false;
        }
        // One token suffices for the whole queue. The last sender's
        // drop disconnects the writer after the last batch is drained.
        !notify || !matches!(wake.try_send(()), Err(std::sync::mpsc::TrySendError::Disconnected(_)))
    }
}

/// A text message made ready once for many sockets: as it is, and
/// compressed if it's long enough to be worth it.
pub struct Prepared {
    plain: Vec<u8>,
    squeezed: Option<Vec<u8>>,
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
        let squeezed = (payload.len() >= SQUEEZE).then(|| squeeze(payload)).filter(|z| z.len() < payload.len()).map(|z| raw_with(opcode, &z, None, true, true));
        Prepared { plain: raw(opcode, payload, None, true), squeezed }
    }
}

impl Outbox {
    /// Queue a frame (a long text or binary one compressed if this socket
    /// agreed to it); `false` once the socket has closed.
    pub fn send(&self, frame: &Frame) -> bool {
        match frame {
            Frame::Text(s) if self.1 && s.len() >= SQUEEZE => self.prepared(&Prepared::text(s)),
            Frame::Binary(b) if self.1 && b.len() >= SQUEEZE => self.prepared(&Prepared::binary(b)),
            _ => self.0.enqueue(Lane::Ordered, encode(frame)),
        }
    }

    /// Queue a prepared message, compressed if this socket agreed to it.
    pub fn prepared(&self, p: &Prepared) -> bool {
        self.enqueue_prepared(Lane::Ordered, p)
    }

    /// A feed update that can safely follow a later combat reply. The
    /// relative order of all feed updates and ordinary frames is preserved.
    pub fn bulk_prepared(&self, p: &Prepared) -> bool {
        self.enqueue_prepared(Lane::Bulk, p)
    }

    fn enqueue_prepared(&self, lane: Lane, p: &Prepared) -> bool {
        let bytes = match (&p.squeezed, self.1) {
            (Some(z), true) => z.clone(),
            _ => p.plain.clone(),
        };
        self.0.enqueue(lane, bytes)
    }


    /// Queue a frame already encoded (`encode`): one encoding for many
    /// sockets.
    pub fn raw(&self, bytes: Vec<u8>) -> bool {
        self.0.enqueue(Lane::Ordered, bytes)
    }

    /// Like `bulk_prepared`, for an already encoded frame.
    pub fn bulk_raw(&self, bytes: Vec<u8>) -> bool {
        self.0.enqueue(Lane::Bulk, bytes)
    }

    /// Queue a text message, compressed if it's long and the socket
    /// agreed to it.
    pub fn text(&self, s: &str) -> bool {
        self.enqueue_text(Lane::Ordered, s)
    }

    /// Send an action acknowledgment or refusal ahead of pending bulk,
    /// preserving order with every other reply and ordinary frame.
    pub fn combat(&self, s: &str) -> bool {
        self.enqueue_text(Lane::Combat, s)
    }

    fn enqueue_text(&self, lane: Lane, s: &str) -> bool {
        if self.1 && s.len() >= SQUEEZE {
            return self.enqueue_prepared(lane, &Prepared::text(s));
        }
        self.0.enqueue(lane, raw(1, s.as_bytes(), None, true))
    }

    /// An outbox whose frames go to `tx`, encoded: for apps' tests.
    pub fn test(tx: Sender<Vec<u8>>) -> Self {
        Outbox(Delivery::Direct(tx), false)
    }

    /// The same, for a socket that agreed to compression.
    #[cfg(test)]
    pub fn test_deflating(tx: Sender<Vec<u8>>) -> Self {
        Outbox(Delivery::Direct(tx), true)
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
    reader: Reader<TcpStream>,
    out: Outbox,
}

impl Socket {
    /// Answer the handshake for `offer` on `stream` and start its writer.
    /// The writer batches small frames but releases the queue before
    /// any socket I/O. No match thread waits for a slow receiver.
    pub fn accept(mut stream: TcpStream, offer: &Offer) -> io::Result<Socket> {
        stream.write_all(handshake_for(offer).as_bytes())?;
        stream.set_nodelay(true)?;
        let writer = Arc::new(stream.try_clone()?);
        let (wake, rx) = sync_channel(1);
        let pending = Arc::new(Mutex::new(Pending::default()));
        let out = Outbox(Delivery::Socket { pending: pending.clone(), wake, stream: writer.clone() }, offer.deflate);
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            'writer: while rx.recv().is_ok() {
                loop {
                    {
                        let mut q = pending.lock().unwrap();
                        if q.closed { break 'writer; }
                        if q.empty() { break; }
                        q.batch(&mut buf);
                    }
                    if (&*writer).write_all(&buf).is_err() {
                        pending.lock().unwrap().closed = true;
                        break 'writer;
                    }
                    // A large join must not pin its buffer for the whole match.
                    if buf.capacity() > WRITE_BATCH * 2 {
                        buf = Vec::new();
                    }
                }
            }
            let _ = writer.shutdown(Shutdown::Both);
        });
        let reader = if offer.deflate { Reader::deflating(stream) } else { Reader::new(stream) };
        Ok(Socket { reader, out })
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
    use std::sync::mpsc::channel;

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
    fn combat_only_passes_older_bulk_since_the_last_barrier() {
        use Lane::*;
        let mut q = Pending::default();
        for (lane, name) in [
            (Bulk, "old-delta"), (Ordered, "respawn"), (Ordered, "snapshot"),
            (Ordered, "baseline"), (Bulk, "a"), (Combat, "fired"),
            (Bulk, "b"), (Combat, "refused"), (Combat, "shot"),
            (Ordered, "reset"), (Bulk, "c"), (Combat, "struck"),
        ] {
            assert!(q.push(lane, format!("{name} ").into_bytes()));
        }
        let mut batch = Vec::new();
        q.batch(&mut batch);
        assert_eq!(batch, b"old-delta respawn snapshot baseline fired refused shot a b reset struck c ");
        assert!(q.empty());
        assert_eq!(q.bytes, 0);
    }

    #[test]
    fn pending_bulk_makes_progress_even_with_a_continuous_burst() {
        let mut q = Pending::default();
        assert!(q.push(Lane::Bulk, vec![1; WRITE_BATCH]));
        for _ in 0..COMBAT_BURST * 2 {
            assert!(q.push(Lane::Combat, vec![2]));
        }
        assert!(q.push(Lane::Bulk, vec![3]));
        let mut batch = Vec::new();
        q.batch(&mut batch);
        assert_eq!(batch, vec![2; COMBAT_BURST]);
        q.batch(&mut batch);
        assert_eq!(batch, vec![1; WRITE_BATCH]);
        q.batch(&mut batch);
        assert_eq!(batch, [vec![2; COMBAT_BURST], vec![3]].concat());
        assert!(q.empty());
    }

    #[test]
    fn backlog_limit_requires_a_new_baseline_instead_of_skipping_a_delta() {
        let mut q = Pending { bytes: MAX_PENDING_BYTES - 1, ..Pending::default() };
        assert!(q.push(Lane::Bulk, vec![1]));
        assert!(!q.push(Lane::Bulk, vec![2]));
        assert!(!q.push(Lane::Combat, vec![3]));
        assert!(q.closed);
    }

    #[test]
    fn a_whole_arena_join_can_exceed_the_backlog_limit() {
        let mut q = Pending::default();
        let len = MAX_PENDING_BYTES + 1;
        assert!(q.push(Lane::Ordered, vec![0; len]));
        assert!(q.push(Lane::Combat, vec![2]));
        let mut batch = Vec::new();
        q.batch(&mut batch);
        assert_eq!(batch.len(), len);
        assert_eq!(q.oversized, 0);
        assert_eq!(q.bytes, 1);
        q.batch(&mut batch);
        assert_eq!(batch, vec![2]);
    }

    #[test]
    fn stalled_writer_backlog_before_ack() {
        // Model the instant a blocked writer resumes, with a reply behind
        // 128 unrelated 4 KiB frames. Count actual encoded bytes ahead of
        // that reply. Excludes any bytes already handed to TCP.
        let mut q = Pending::default();
        let bulk = encode(&Frame::Binary(vec![0; 4096]));
        for _ in 0..128 {
            assert!(q.push(Lane::Bulk, bulk.clone()));
        }
        let fifo = q.bytes;
        let ack = encode(&Frame::Text("fired\n123 850000".into()));
        assert!(q.push(Lane::Combat, ack.clone()));
        let mut batch = Vec::new();
        q.batch(&mut batch);
        let ahead = batch.windows(ack.len()).position(|b| b == ack).unwrap();
        println!("encoded bytes ahead of fired: FIFO {fifo}, scheduled {ahead}");
        assert_eq!(ahead, 0);
        assert!(batch.len() <= WRITE_BATCH);
        let mut total = batch.len();
        while !q.empty() {
            q.batch(&mut batch);
            total += batch.len();
        }
        assert_eq!(total, fifo + ack.len());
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
