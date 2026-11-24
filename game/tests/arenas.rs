//! Each page's own arena, over the wire (`duel::arenas_app`): two pages
//! with two ids play on two stores; a bad id is refused before the socket
//! opens; a page past the cap is told the arena is full.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use duel::anatomy::{LEFT_HAND, LOWER_LEFT_ARM, body_pivot};
use duel::arenas::{self, Arenas};
use duel::bodies;
use duel::pose::{self, Pose};
use duel::schema::Arena;
use fold3::schema::Db;

fn temp_dir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("duel-arenas-wire-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

fn start(arenas: Arc<Arenas>) -> SocketAddr {
    let (route, sockets) = duel::arenas_app(arenas);
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || kit::serve(listener, route, Some(sockets)));
    addr
}

struct Client(TcpStream);

/// Open `path` as a WebSocket: the socket, or the HTTP status line it was
/// refused with.
fn connect(addr: SocketAddr, path: &str) -> Result<Client, String> {
    let mut c = TcpStream::connect(addr).unwrap();
    write!(
        c,
        "GET {path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    )
    .unwrap();
    c.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let mut b = [0u8];
        c.read_exact(&mut b).unwrap();
        head.push(b[0]);
    }
    let head = String::from_utf8(head).unwrap();
    if head.starts_with("HTTP/1.1 101") {
        Ok(Client(c))
    } else {
        Err(head.lines().next().unwrap().to_string())
    }
}

impl Client {
    fn send(&mut self, text: &str) {
        let mask = [1u8, 2, 3, 4];
        let mut frame = vec![0x81];
        match text.len() {
            n if n < 126 => frame.push(0x80 | n as u8),
            n => {
                frame.push(0x80 | 126);
                frame.extend(u16::try_from(n).unwrap().to_be_bytes());
            }
        }
        frame.extend(mask);
        frame.extend(text.bytes().enumerate().map(|(i, b)| b ^ mask[i % 4]));
        self.0.write_all(&frame).unwrap();
    }

    /// The next frame: its opcode and data.
    fn frame(&mut self) -> (u8, Vec<u8>) {
        let mut h = [0u8; 2];
        self.0.read_exact(&mut h).unwrap();
        let len = match h[1] & 0x7f {
            126 => {
                let mut b = [0u8; 2];
                self.0.read_exact(&mut b).unwrap();
                u16::from_be_bytes(b) as usize
            }
            127 => {
                let mut b = [0u8; 8];
                self.0.read_exact(&mut b).unwrap();
                u64::from_be_bytes(b) as usize
            }
            n => n as usize,
        };
        let mut data = vec![0u8; len];
        self.0.read_exact(&mut data).unwrap();
        (h[0] & 0x0f, data)
    }

    /// Text frames until one starts with `prefix` (that one).
    fn text_starting(&mut self, prefix: &str) -> String {
        for _ in 0..200 {
            let (op, data) = self.frame();
            if op == 1 {
                let t = String::from_utf8(data).unwrap();
                if t.starts_with(prefix) {
                    return t;
                }
            }
        }
        panic!("no {prefix:?} frame");
    }
}

fn voxels(db: &Db<Arena>) -> usize {
    db.read(|r| r.voxels.iter().count())
}

/// The player's heavy broadsword sweep through the clone's left forearm,
/// the clone at rest at (0, 0, −1500) (as `server.rs` builds it).
fn forearm_strike(db: &Db<Arena>) -> String {
    let part = LOWER_LEFT_ARM;
    let y_mm = (body_pivot(LOWER_LEFT_ARM)[1] + body_pivot(LEFT_HAND)[1]) / 2;
    let pose = Pose::rest([0, 0, -1500], 0);
    let placed = db.read(|r| pose::place(r, bodies::CLONE, &pose)).unwrap();
    let mine: Vec<_> = placed.iter().filter(|p| p.key.part == part).collect();
    let row_y = mine
        .iter()
        .map(|p| p.key.y)
        .min_by_key(|&y| (body_pivot(part)[1] + 20 * i32::from(y) - y_mm).abs())
        .unwrap();
    let row: Vec<[f32; 3]> = mine
        .iter()
        .filter(|p| p.key.y == row_y)
        .map(|p| p.world_mm)
        .collect();
    let lo = |i: usize| row.iter().map(|c| c[i]).fold(f32::INFINITY, f32::min) as i64;
    let hi = |i: usize| row.iter().map(|c| c[i]).fold(f32::NEG_INFINITY, f32::max) as i64;
    let y = row[0][1] as i64;
    let n = 33;
    let mut words: Vec<String> = "strike 1 broadsword heavy sweep 0 0 400"
        .split(' ')
        .map(str::to_string)
        .collect();
    words.push(n.to_string());
    for i in 0..n {
        let z = hi(2) + 40 + (lo(2) - hi(2) - 80) * i / (n - 1);
        for v in [hi(0), y, z, lo(0), y, z] {
            words.push(v.to_string());
        }
    }
    let target = Pose::rest([0, 0, -1500], 0)
        .ints()
        .iter()
        .map(|v| v.to_string())
        .collect::<Vec<_>>()
        .join(" ");
    words.push(format!("1 2 A {target}"));
    words.join(" ")
}

#[test]
fn two_pages_play_in_two_arenas() {
    let dir = temp_dir("two");
    let arenas = Arenas::new(&dir).unwrap();
    let addr = start(arenas.clone());
    let mut a = connect(addr, "/ws?arena=pagea").unwrap();
    let mut b = connect(addr, "/ws?arena=pageb").unwrap();
    a.text_starting("organs\n");
    b.text_starting("organs\n");
    assert_eq!(arenas.open_count(), 2);
    let (da, db) = (
        arenas.visit("pagea").unwrap(),
        arenas.visit("pageb").unwrap(),
    );
    let (a0, b0) = (voxels(da.db()), voxels(db.db()));
    assert_eq!(a0, b0);
    a.send(&forearm_strike(da.db()));
    let struck = a.text_starting("struck\n");
    assert!(voxels(da.db()) < a0, "the strike cut nothing: {struck:?}");
    assert_eq!(
        voxels(db.db()),
        b0,
        "a strike in one arena touched the other"
    );
    drop((a, b, da, db));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_bad_id_is_refused_before_the_socket_opens() {
    let dir = temp_dir("bad");
    let arenas = Arenas::new(&dir).unwrap();
    let addr = start(arenas.clone());
    for path in [
        "/ws",
        "/ws?arena=",
        "/ws?arena=..%2Fx",
        "/ws?arena=ABC",
        &format!("/ws?arena={}", "a".repeat(33)),
    ] {
        let refused = connect(addr, path)
            .err()
            .unwrap_or_else(|| panic!("{path} was let in"));
        assert!(refused.contains(" 400 "), "{path}: {refused}");
    }
    assert_eq!(arenas.open_count(), 0);
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_page_past_the_cap_is_told_the_arena_is_full() {
    let dir = temp_dir("full");
    let arenas = Arenas::with_limits(&dir, 1, arenas::CLOSE_AFTER, arenas::DELETE_AFTER).unwrap();
    let addr = start(arenas.clone());
    let mut a = connect(addr, "/ws?arena=first").unwrap();
    a.text_starting("organs\n");
    let mut b = connect(addr, "/ws?arena=second").unwrap();
    assert_eq!(
        b.text_starting("error\n"),
        format!("error\n{}", arenas::FULL)
    );
    // and then closed
    let (op, _) = b.frame();
    assert_eq!(op, 8);
    // the first page plays on
    let mut a2 = connect(addr, "/ws?arena=first").unwrap();
    a2.text_starting("organs\n");
    drop((a, a2, b));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_body_is_exported_from_the_named_arena() {
    let dir = temp_dir("export");
    let arenas = Arenas::new(&dir).unwrap();
    let addr = start(arenas.clone());
    drop(arenas.enter("mine").unwrap());
    let get = |path: &str| {
        let mut c = TcpStream::connect(addr).unwrap();
        write!(
            c,
            "GET {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        let mut s = String::new();
        c.read_to_string(&mut s).unwrap();
        s
    };
    assert!(get("/body/1.json?arena=mine").contains("paper-doll/v3"));
    assert!(get("/body/1.json").contains(" 400 "));
    assert!(get("/body/1.json?arena=other").contains(" 404 "));
    assert!(!dir.join("other").exists());
    let _ = std::fs::remove_dir_all(&dir);
}
