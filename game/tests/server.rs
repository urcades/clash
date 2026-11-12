use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use duel::schema::{self, Arena, VoxelKey};
use duel::{bodies, wire};
use fold3::schema::Db;

fn start(db: Arc<Db<Arena>>) -> SocketAddr {
    let (route, sockets) = duel::app(db);
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = listener.local_addr().unwrap();
    std::thread::spawn(move || kit::serve(listener, route, Some(sockets)));
    addr
}

fn spawned() -> Arc<Db<Arena>> {
    let db = Arc::new(schema::memory());
    bodies::ensure_spawned(&db).unwrap();
    db
}

#[derive(Debug)]
enum Frame {
    Text(String),
    Binary(Vec<u8>),
}

struct Client(TcpStream);

impl Client {
    fn connect(addr: SocketAddr) -> Client {
        let mut c = TcpStream::connect(addr).unwrap();
        write!(
            c,
            "GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
        )
        .unwrap();
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            let mut b = [0u8];
            c.read_exact(&mut b).unwrap();
            head.push(b[0]);
        }
        assert!(String::from_utf8(head).unwrap().starts_with("HTTP/1.1 101"));
        c.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        Client(c)
    }

    fn send(&mut self, text: &str) {
        let mask = [1u8, 2, 3, 4];
        assert!(text.len() < 126);
        let mut frame = vec![0x81, 0x80 | text.len() as u8];
        frame.extend(mask);
        frame.extend(text.bytes().enumerate().map(|(i, b)| b ^ mask[i % 4]));
        self.0.write_all(&frame).unwrap();
    }

    fn frame(&mut self) -> Frame {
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
        match h[0] & 0x0f {
            1 => Frame::Text(String::from_utf8(data).unwrap()),
            2 => Frame::Binary(data),
            op => panic!("unexpected opcode {op}"),
        }
    }

    fn text(&mut self) -> String {
        match self.frame() {
            Frame::Text(t) => t,
            f => panic!("wanted text, got {f:?}"),
        }
    }

    fn binary(&mut self) -> Vec<u8> {
        match self.frame() {
            Frame::Binary(b) => b,
            f => panic!("wanted binary, got {f:?}"),
        }
    }

    /// Whether nothing arrives for a while.
    fn quiet(&mut self) -> bool {
        self.0
            .set_read_timeout(Some(Duration::from_millis(300)))
            .unwrap();
        let mut b = [0u8];
        let quiet = matches!(self.0.read(&mut b), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut);
        self.0
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        quiet
    }
}

struct State {
    scale: String,
    anatomy: String,
    tuning: Vec<String>,
    snapshots: Vec<(u32, u32)>,
}

fn u32_at(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
}

fn initial(c: &mut Client) -> State {
    let scale = c.text();
    let anatomy = c.text();
    let tuning = c.text();
    let snapshots = (0..2)
        .map(|_| {
            let b = c.binary();
            assert_eq!(b[0], 1);
            assert_eq!(b.len(), 9 + 6 * u32_at(&b, 5) as usize);
            (u32_at(&b, 1), u32_at(&b, 5))
        })
        .collect();
    State {
        scale,
        anatomy,
        tuning: tuning.lines().map(str::to_string).collect(),
        snapshots,
    }
}

fn counts(db: &Db<Arena>) -> Vec<(u32, u32)> {
    db.read(|r| {
        [bodies::PLAYER, bodies::CLONE]
            .map(|body| {
                let n = r
                    .voxels
                    .iter()
                    .filter(|v| v.as_ref().unwrap().0.body == body)
                    .count();
                (body, n as u32)
            })
            .to_vec()
    })
}

#[test]
fn snapshot_layout() {
    let voxel = (
        VoxelKey {
            body: 1,
            part: 3,
            x: -2,
            y: 5,
            z: 1,
        },
        schema::VoxelRow {
            tissue: schema::Tissue::Bone,
            state: schema::VoxelState::Intact,
        },
    );
    assert_eq!(
        wire::snapshot(1, &[voxel]),
        [1, 1, 0, 0, 0, 1, 0, 0, 0, 3, 0xFE, 5, 1, 3, 0]
    );
}

#[test]
fn changes_layout() {
    let key = VoxelKey {
        body: 2,
        part: 4,
        x: 1,
        y: -1,
        z: 0,
    };
    let row = schema::VoxelRow {
        tissue: schema::Tissue::Muscle,
        state: schema::VoxelState::Crushed,
    };
    assert_eq!(
        wire::changes(2, &[(key.clone(), Some(row)), (key, None)]),
        [
            2, 2, 0, 0, 0, 2, 0, 0, 0, 4, 1, 0xFF, 0, 2, 1, 4, 1, 0xFF, 0, 0, 255
        ]
    );
}

#[test]
fn parse_client_messages() {
    assert!(matches!(
        wire::parse("set move.sv_gravity 20000"),
        Ok(wire::ClientMsg::Set(k, 20000)) if k == "move.sv_gravity"
    ));
    assert!(matches!(
        wire::parse("reset-tuning"),
        Ok(wire::ClientMsg::ResetTuning)
    ));
    for bad in [
        "set x",
        "set x y",
        "",
        "fly",
        "set a 1 2",
        "reset-tuning now",
    ] {
        assert!(wire::parse(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn connect_gets_full_state() {
    let db = spawned();
    let addr = start(db.clone());
    let s = initial(&mut Client::connect(addr));
    assert_eq!(s.scale, format!("scale\n{}", duel::voxels::VOXEL_MM));
    assert!(s.anatomy.starts_with("anatomy\n["));
    assert_eq!(s.tuning[0], "tuning");
    assert_eq!(s.tuning.len() - 1, 21);
    assert!(s.tuning.contains(&"move.sv_gravity 27500".to_string()));
    assert_eq!(s.snapshots, counts(&db));
    assert!(s.snapshots.iter().all(|&(_, n)| n > 0));
}

#[test]
fn connect_announces_the_voxel_size() {
    let addr = start(spawned());
    let mut c = Client::connect(addr);
    assert_eq!(c.text(), format!("scale\n{}", duel::voxels::VOXEL_MM));
    assert!(c.text().starts_with("anatomy\n"));
}

#[test]
fn second_connection_gets_the_same() {
    let db = spawned();
    let addr = start(db);
    let first = initial(&mut Client::connect(addr));
    let second = initial(&mut Client::connect(addr));
    assert_eq!(first.anatomy, second.anatomy);
    assert_eq!(first.tuning, second.tuning);
    assert_eq!(first.snapshots, second.snapshots);
}

#[test]
fn set_broadcasts_tuning() {
    let addr = start(spawned());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    a.send("set move.sv_gravity 20000");
    for c in [&mut a, &mut b] {
        let t = c.text();
        assert!(t.starts_with("tuning\n"));
        assert!(t.lines().any(|l| l == "move.sv_gravity 20000"), "{t}");
    }
}

#[test]
fn reset_tuning_broadcasts_defaults() {
    let addr = start(spawned());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("set move.sv_gravity 20000");
    a.text();
    a.send("reset-tuning");
    assert!(a.text().lines().any(|l| l == "move.sv_gravity 27500"));
}

#[test]
fn bad_set_is_refused() {
    let addr = start(spawned());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    for bad in [
        "set move.sv_gravity banana",
        "set move.sv_gravity -1",
        "fly",
    ] {
        a.send(bad);
        assert!(a.text().starts_with("error\n"), "{bad}");
    }
    assert!(b.quiet());
    let s = initial(&mut Client::connect(addr));
    assert!(s.tuning.contains(&"move.sv_gravity 27500".to_string()));
}

#[test]
fn voxel_removal_is_forwarded() {
    let db = spawned();
    let addr = start(db.clone());
    let mut c = Client::connect(addr);
    initial(&mut c);
    let key = db.read(|r| r.voxels.iter().next().unwrap().unwrap().0);
    db.write(|tx| tx.voxels.remove(&key)).unwrap();
    let b = c.binary();
    assert_eq!(b[0], 2);
    assert_eq!(u32_at(&b, 1), key.body);
    assert_eq!(u32_at(&b, 5), 1);
    assert_eq!(b.len(), 15);
    assert_eq!(b[9], key.part);
    assert_eq!(b[14], 255);
}

#[test]
fn session_threads_end_with_the_socket() {
    let db = spawned();
    let addr = start(db.clone());
    let idle = Arc::strong_count(&db);
    let mut c = Client::connect(addr);
    c.frame(); // the session is up
    assert!(
        Arc::strong_count(&db) > idle,
        "a live session holds the database"
    );
    drop(c);
    // the session and its forwarding threads let go of the database
    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    while Arc::strong_count(&db) > idle {
        assert!(
            std::time::Instant::now() < deadline,
            "the session still holds the database 2 s after the socket closed"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn get(addr: SocketAddr, path: &str) -> (String, String) {
    let mut s = TcpStream::connect(addr).unwrap();
    write!(s, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
    let mut heard = String::new();
    s.read_to_string(&mut heard).unwrap();
    let (head, body) = heard.split_once("\r\n\r\n").unwrap();
    (head.lines().next().unwrap().to_string(), body.to_string())
}

#[test]
fn export_route() {
    let addr = start(spawned());
    let (status, body) = get(addr, "/body/1.json");
    assert!(status.contains(" 200 "), "{status}");
    assert!(
        body.starts_with("{\"protocol\":\"paper-doll/v3\""),
        "{}",
        &body[..60]
    );
    assert!(get(addr, "/body/9.json").0.contains(" 404 "));
    assert!(get(addr, "/body/x.json").0.contains(" 404 "));
}

#[test]
fn page_and_script() {
    let addr = start(spawned());
    let (status, page) = get(addr, "/");
    assert!(status.contains(" 200 "));
    assert!(page.contains("<canvas id=\"world\""));
    assert!(page.contains("<script src=\"/game.js?v="));
    assert!(get(addr, "/game.js").0.contains(" 200 "));
    assert!(get(addr, "/nowhere").0.contains(" 404 "));
}
