use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use duel::anatomy::{HEAD, LEFT_HAND, LOWER_LEFT_ARM, NECK, body_pivot};
use duel::pose::{self, Pose};
use duel::schema::{self, Arena, PartIx, VoxelKey};
use duel::{arms, bodies, wire};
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
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    db
}

#[derive(Debug)]
enum Frame {
    Text(String),
    Binary(Vec<u8>),
}

/// (Hazards, slice 2) The `float` frame (each body's density) follows
/// `items`, so it comes after many changes these tests make for other
/// frames: past the connect, `frame` passes over it, and `quiet` does not
/// count it. A frame `quiet` read stays for the next `frame`.
/// (persistence: the third field is the whole `pieces` set, kept up by
/// `pieces~` changes, so a test reads whole `pieces` frames as before)
struct Client(TcpStream, Option<Frame>, std::collections::BTreeMap<u64, String>);

const FRAME_TIMEOUT: Duration = Duration::from_secs(5);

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
        c.set_read_timeout(Some(FRAME_TIMEOUT)).unwrap();
        Client(c, None, Default::default())
    }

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

    fn frame(&mut self) -> Frame {
        if let Some(f) = self.1.take() {
            return f;
        }
        // Periodic grid frames can keep the socket readable indefinitely.
        let start = std::time::Instant::now();
        loop {
            assert!(start.elapsed() < FRAME_TIMEOUT, "only background frames for {FRAME_TIMEOUT:?}");
            match self.raw_frame() {
                // (weather, slice 9: the run's weather frame, left out too)
                Frame::Text(t) if t.starts_with("float\n") || t.starts_with("weather\n") || grid_frame(&t) => continue,
                // (inventory, slices 2 and 3: the holds frame's quivers with
                // their bows and packs' contents are left out of what these
                // tests compare)
                Frame::Text(t) if t.starts_with("holds\n") => {
                    return Frame::Text(t.lines().filter(|l| !l.starts_with("0 with ") && !l.starts_with("0 in ")).map(|l| format!("{l}\n")).collect());
                }
                f => return f,
            }
        }
    }

    fn raw_frame(&mut self) -> Frame {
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
            1 => Frame::Text(self.whole_pieces(String::from_utf8(data).unwrap())),
            2 => Frame::Binary(data),
            op => panic!("unexpected opcode {op}"),
        }
    }

    /// A `pieces` frame is kept; a `pieces~` frame is applied to it and
    /// given back whole, as a `pieces` frame.
    fn whole_pieces(&mut self, t: String) -> String {
        let delta = t.starts_with("pieces~\n");
        if !delta && !t.starts_with("pieces\n") {
            return t;
        }
        if !delta {
            self.2.clear();
        }
        for line in t.lines().skip(1) {
            if let Some(id) = line.strip_prefix('-') {
                self.2.remove(&id.parse().unwrap());
            } else if let Some(id) = line.split(' ').next().and_then(|w| w.parse().ok()) {
                self.2.insert(id, line.to_string());
            }
        }
        let mut out = String::from("pieces\n");
        for line in self.2.values() {
            out.push_str(line);
            out.push('\n');
        }
        out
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

    /// Whether nothing arrives for a while (what does arrive stays unread).
    fn quiet(&mut self) -> bool {
        self.0
            .set_read_timeout(Some(Duration::from_millis(300)))
            .unwrap();
        let mut b = [0u8];
        let quiet = loop {
            if self.1.is_some() {
                break false;
            }
            let none = matches!(self.0.peek(&mut b), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut);
            if none {
                break true;
            }
            match self.raw_frame() {
                Frame::Text(t) if t.starts_with("float\n") || t.starts_with("weather\n") || grid_frame(&t) => {}
                f => self.1 = Some(f),
            }
        };
        self.0
            .set_read_timeout(Some(FRAME_TIMEOUT))
            .unwrap();
        quiet
    }
}

/// (weather, slice 1) the grid's frames (`grid`, `gridc`, `gridt`,
/// `gridh`), sent on their own clock, are left out of what these tests read
fn grid_frame(t: &str) -> bool {
    t.starts_with("grid\n") || t.starts_with("gridc ") || t.starts_with("gridt ") || t.starts_with("gridh ")
}

struct State {
    scale: String,
    place: String,
    anatomy: String,
    tuning: Vec<String>,
    arms: String,
    snapshots: Vec<(u32, u32)>,
    /// The `pieces` frame that ends the snapshots.
    pieces: String,
    wounds: String,
    breaks: String,
    /// The binary `paint` frame after `breaks`.
    paint: Vec<u8>,
    holds: String,
    rack: String,
    stance: String,
    caps: String,
    /// The `eyes` frame after `caps`.
    eyes: String,
    /// The `death` frame after `eyes`.
    death: String,
    /// The `blood` frame after `death` (blood, slice 1).
    blood: String,
}

fn u32_at(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
}

fn initial(c: &mut Client) -> State {
    let state = initial_through_mech(c);
    assert_eq!(c.text(), "grabs\n");
    state
}

// A non-default build gets its figures between the mechanisms and the grabs.
fn initial_through_mech(c: &mut Client) -> State {
    let scale = c.text();
    let place = c.text();
    let anatomy = c.text();
    let tuning = c.text();
    let arms = c.text();
    // snapshots come one per body with voxels, then the `pieces` frame
    let mut snapshots = Vec::new();
    let pieces = loop {
        match c.frame() {
            Frame::Binary(b) => {
                assert_eq!(b[0], 1);
                assert_eq!(b.len(), 9 + wire::VOXEL_RECORD * u32_at(&b, 5) as usize);
                snapshots.push((u32_at(&b, 1), u32_at(&b, 5)));
            }
            Frame::Text(t) => {
                assert!(t.starts_with("pieces\n"), "{t:?}");
                break t;
            }
        }
    };
    let wounds = c.text();
    assert!(wounds.starts_with("wounds\n"), "{wounds:?}");
    let breaks = c.text();
    assert!(breaks.starts_with("breaks\n"), "{breaks:?}");
    let paint = c.binary();
    assert_eq!(paint[0], 3);
    let holds = c.text();
    assert!(holds.starts_with("holds\n"), "{holds:?}");
    let rack = c.text();
    assert!(rack.starts_with("rack\n"), "{rack:?}");
    let stance = c.text();
    assert!(stance.starts_with("stance\n"), "{stance:?}");
    let caps = c.text();
    assert!(caps.starts_with("caps\n"), "{caps:?}");
    let eyes = c.text();
    assert!(eyes.starts_with("eyes\n"), "{eyes:?}");
    let death = c.text();
    assert!(death.starts_with("death\n"), "{death:?}");
    // (creatures, slice 1a: each body's kind and form, then the blood)
    let kind = c.text();
    assert!(kind.starts_with("kind\n"), "{kind:?}");
    let blood = c.text();
    assert!(blood.starts_with("blood\n"), "{blood:?}");
    // (blood, slice 3: then each body's pain)
    let pain = c.text();
    assert!(pain.starts_with("pain\n"), "{pain:?}");
    // (blood, slice 4: then retching and breath)
    let organs = c.text();
    assert!(organs.starts_with("organs\n"), "{organs:?}");
    // (hazards, slice 2: then the water's levels and each body's density)
    let water = c.text();
    assert!(water.starts_with("water\nsluice 0\n"), "{water:?}");
    let float = match c.raw_frame() {
        Frame::Text(t) => t,
        f => panic!("wanted the float frame, got {f:?}"),
    };
    assert!(float.starts_with("float\n"), "{float:?}");
    // (hazards, slice 3: then the fire: the sconces' torches lit)
    let fire = c.text();
    assert!(fire.starts_with("fire\n"), "{fire:?}");
    // (hazards, slice 4: then the mechanisms' motions)
    let mech = c.text();
    assert!(mech.starts_with("mech\n"), "{mech:?}");
    State {
        scale,
        place,
        anatomy,
        tuning: tuning.lines().map(str::to_string).collect(),
        arms,
        snapshots,
        pieces,
        wounds,
        breaks,
        paint,
        holds,
        rack,
        stance,
        caps,
        eyes,
        death,
        blood,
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
            mark: 0,
        },
    );
    assert_eq!(
        wire::snapshot(1, &[voxel]),
        [1, 1, 0, 0, 0, 1, 0, 0, 0, 3, 0xFE, 5, 1, 3, 0, 0]
    );
}

/// A voxel record is part, x, y, z, tissue, state and the mark byte.
#[test]
fn voxel_records_are_seven_bytes() {
    assert_eq!(wire::VOXEL_RECORD, 7);
    let key = VoxelKey {
        body: 1,
        part: 2,
        x: 3,
        y: -4,
        z: 5,
    };
    let row = schema::VoxelRow {
        tissue: schema::Tissue::Skin,
        state: schema::VoxelState::Crushed,
        mark: 9,
    };
    let snap = wire::snapshot(1, &[(key.clone(), row.clone()), (key.clone(), row.clone())]);
    assert_eq!(snap.len(), 9 + 2 * 7);
    assert_eq!(&snap[9..16], &[2, 3, 0xFC, 5, 0, 1, 9]);
    let ch = wire::changes(1, &[(key.clone(), Some(row)), (key, None)]);
    assert_eq!(ch.len(), 9 + 2 * 7);
    assert_eq!(&ch[16..23], &[2, 3, 0xFC, 5, 0, 255, 0]);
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
        mark: 0,
    };
    assert_eq!(
        wire::changes(2, &[(key.clone(), Some(row)), (key, None)]),
        [
            2, 2, 0, 0, 0, 2, 0, 0, 0, 4, 1, 0xFF, 0, 2, 1, 0, 4, 1, 0xFF, 0, 0, 255, 0
        ]
    );
}

#[test]
fn pieces_layout() {
    let piece = schema::PieceRow {
        kind: schema::Kind::Piece,
        origin: 2,
        born_ms: 77,
        item: String::new(),
        frozen: vec![5, -6],
        vel: [1, 2, 3, 4, 5, 6],
        at: [10, 20, 30, 1, 2, 3, 4],
        rested: true,
    };
    assert_eq!(wire::pieces(&[]), "pieces\n");
    assert_eq!(
        wire::pieces(&[(1000, piece)]),
        "pieces\n1000 1 2 77 - 1 10 20 30 1 2 3 4 1 2 3 4 5 6 2 5 -6\n"
    );
}

fn a_wound(size: u32) -> schema::Wound {
    schema::Wound {
        part: 5,
        cell: [1, -7, 2],
        out: [0, -1000, 0],
        size,
        class: 0,
        severed: true,
        at_ms: 1234,
        drain: 0,
        artery: false,
        core: false,
        inner: false,
        by: 0,
        weapon: String::new(),
        rolls: 0,
        spilled: false,
    }
}

#[test]
fn wounds_layout() {
    assert_eq!(wire::wounds(&[]), "wounds\n");
    let open = schema::Wound {
        part: 1,
        cell: [0, 3, -2],
        out: [0, 0, -1000],
        class: 2,
        severed: false,
        ..a_wound(17)
    };
    assert_eq!(
        wire::wounds(&[((2, 0), a_wound(12)), ((1000, 7), open)]),
        "wounds\n2 0 5 1 -7 2 0 -1000 0 12 0 1 1234 0 0 0 0 0 0 0\n1000 7 1 0 3 -2 0 0 -1000 17 2 0 1234 0 0 0 0 0 0 0\n"
    );
}

#[test]
fn connect_sends_the_stored_wounds() {
    let db = spawned();
    let s = initial(&mut Client::connect(start(db.clone())));
    assert_eq!(s.wounds, "wounds\n");
    db.write(|tx| tx.wounds.upsert((2, 3), a_wound(9))).unwrap();
    let s = initial(&mut Client::connect(start(db)));
    assert_eq!(s.wounds, "wounds\n2 3 5 1 -7 2 0 -1000 0 9 0 1 1234 0 0 0 0 0 0 0\n");
}

/// A change to `wounds` sends the whole frame again, once per change, to
/// every viewer; a commit that leaves the frame as it was sends nothing.
#[test]
fn wounds_are_forwarded_when_they_change() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    db.write(|tx| tx.wounds.upsert((2, 0), a_wound(4))).unwrap();
    for c in [&mut a, &mut b] {
        assert_eq!(c.text(), "wounds\n2 0 5 1 -7 2 0 -1000 0 4 0 1 1234 0 0 0 0 0 0 0\n");
    }
    db.write(|tx| tx.wounds.upsert((2, 0), a_wound(4))).unwrap();
    assert!(a.quiet());
    bodies::reset(&db).unwrap();
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("wounds\n")),
    );
    assert!(matches!(got.last(), Some(Frame::Text(t)) if t == "wounds\n"));
}

#[test]
fn paint_is_sent_on_connect() {
    let db = spawned();
    let s = initial(&mut Client::connect(start(db.clone())));
    assert_eq!(s.paint, [3, 0, 0, 0, 0]);
    let key = VoxelKey {
        body: 2,
        part: 7,
        x: -1,
        y: 3,
        z: 2,
    };
    db.write(|tx| {
        tx.paint_body.upsert(key.clone(), 2)?;
        tx.paint_place.upsert((600, 2, 5, 9), 3)?;
        tx.paint_arena.upsert((3, 300, 199), 1)
    })
    .unwrap();
    let s = initial(&mut Client::connect(start(db)));
    assert_eq!(
        s.paint,
        [
            3, 3, 0, 0, 0, // kind, count
            0, 2, 0, 0, 0, 7, 0xFF, 3, 2, 2, // body 2
            1, 3, 0x2C, 0x01, 199, 0, 1, // +z wall (300, 199)
            2, 0x58, 0x02, 0, 0, 2, 5, 0, 9, 0, 3, // block 600's top (5, 9) (bodies, slice 3)
        ]
    );
}

fn paint_rows(db: &Db<Arena>) -> (usize, usize) {
    db.read(|r| (r.paint_body.len().unwrap(), r.paint_arena.len().unwrap()))
}

/// Paint is stored and not sent to anyone during play; a malformed line is
/// refused with `paint: ` and writes nothing.
#[test]
fn paint_is_stored_quietly_and_malformed_lines_are_refused() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    let key = db.read(|r| r.voxels.iter().next().unwrap().unwrap().0);
    a.send(&format!(
        "paint 2 b {} {} {} {} {} 2 a 1 4 4 1",
        key.body, key.part, key.x, key.y, key.z
    ));
    assert!(a.quiet());
    assert!(b.quiet());
    assert_eq!(paint_rows(&db), (1, 1));
    for bad in [
        "paint 2 a 0 1 1 1".to_string(),
        "paint 1 a 0 1 1 1 a 0 2 2 2".into(),
        "paint 1 a 0 x 1 1".into(),
        "paint 1 a 0 1 1 3.5".into(),
        format!("paint 257 {}", "a 0 1 1 1 ".repeat(257)),
    ] {
        a.send(&bad);
        let t = a.text();
        assert!(t.starts_with("error\npaint: "), "{bad:.60}: {t}");
        assert_eq!(paint_rows(&db), (1, 1), "{bad:.60}");
    }
    assert!(b.quiet());
}

/// More than 20 `paint` messages in a second: the extra ones are refused
/// with `paint: slow down` and write nothing.
#[test]
fn too_many_paint_messages_are_refused() {
    let db = spawned();
    let mut a = Client::connect(start(db.clone()));
    initial(&mut a);
    for u in 0..25 {
        a.send(&format!("paint 1 a 1 {u} 0 1"));
    }
    let mut refused = 0;
    while !a.quiet() {
        assert_eq!(a.text(), "error\npaint: slow down");
        refused += 1;
    }
    assert_eq!(refused, 5);
    assert_eq!(paint_rows(&db), (0, 20));
}

/// The holds and the rack of [`spawned`]: the clone's round shield put
/// back on its place, 6.
const SWORDS: &str = "holds\n1 1 1 broadsword\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n";

const RACK: &str = "rack\n0 - -\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n";

/// The holds and the rack after a reset: the spawn, the clone's round
/// shield in its left hand (stage 3D-3).
const SPAWN_HOLDS: &str = "holds\n1 1 1 broadsword\n2 0 8 round-shield\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n";
const SPAWN_RACK: &str = "rack\n0 - -\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n6 - -\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n";

#[test]
fn holds_layout() {
    assert_eq!(wire::holds(&[]), "holds\n");
    assert_eq!(
        wire::holds(&[
            ((1, 1), 1, "broadsword".into()),
            ((2, 0), 6, "dagger".into())
        ]),
        "holds\n1 1 1 broadsword\n2 0 6 dagger\n"
    );
}

#[test]
fn breaks_layout() {
    assert_eq!(wire::breaks(&[]), "breaks\n");
    let b = |level, y| schema::Break { level, y };
    assert_eq!(
        wire::breaks(&[((2, 5, 0), b(2, -7)), ((2, 12, 1), b(1, -30))]),
        "breaks\n2 5 0 2 -7\n2 12 1 1 -30\n"
    );
}

/// Broken bones are sent on connect (bare when none), again when they
/// change, and reset clears them.
#[test]
fn breaks_are_sent_on_connect_and_when_they_change() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    assert_eq!(initial(&mut a).breaks, "breaks\n");
    db.write(|tx| {
        tx.breaks
            .upsert((2, 5, 0), schema::Break { level: 2, y: -7 })
    })
    .unwrap();
    // (a full break also changes the caps, whose frame may come first)
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("breaks\n")),
    );
    assert!(matches!(got.last(), Some(Frame::Text(t)) if t == "breaks\n2 5 0 2 -7\n"));
    assert_eq!(
        initial(&mut Client::connect(addr)).breaks,
        "breaks\n2 5 0 2 -7\n"
    );
    bodies::reset(&db).unwrap();
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("breaks\n")),
    );
    assert!(matches!(got.last(), Some(Frame::Text(t)) if t == "breaks\n"));
}

#[test]
fn rack_layout() {
    assert_eq!(
        wire::rack(&std::array::from_fn(|_| None)),
        "rack\n0 - -\n1 - -\n2 - -\n3 - -\n4 - -\n5 - -\n6 - -\n7 - -\n8 - -\n9 - -\n10 - -\n11 - -\n12 - -\n13 - -\n14 - -\n15 - -\n16 - -\n17 - -\n18 - -\n19 - -\n20 - -\n21 - -\n22 - -\n23 - -\n24 - -\n25 - -\n26 - -\n27 - -\n28 - -\n29 - -\n30 - -\n31 - -\n32 - -\n33 - -\n34 - -\n35 - -\n36 - -\n37 - -\n38 - -\n39 - -\n40 - -\n41 - -\n42 - -\n43 - -\n44 - -\n45 - -\n46 - -\n47 - -\n48 - -\n49 - -\n50 - -\n51 - -\n52 - -\n53 - -\n54 - -\n55 - -\n56 - -\n57 - -\n58 - -\n59 - -\n60 - -\n61 - -\n62 - -\n63 - -\n64 - -\n65 - -\n66 - -\n67 - -\n68 - -\n69 - -\n70 - -\n71 - -\n72 - -\n73 - -\n74 - -\n75 - -\n76 - -\n77 - -\n78 - -\n79 - -\n"
    );
    let mut places: [Option<(u32, String)>; 80] = std::array::from_fn(|_| None);
    places[2] = Some((4, "morning-star".into()));
    places[5] = Some((7, "gloves".into()));
    places[7] = Some((9, "kite-shield".into()));
    places[8] = Some((10, "buckler".into()));
    assert_eq!(
        wire::rack(&places),
        "rack\n0 - -\n1 - -\n2 4 morning-star\n3 - -\n4 - -\n5 7 gloves\n6 - -\n7 9 kite-shield\n8 10 buckler\n9 - -\n10 - -\n11 - -\n12 - -\n13 - -\n14 - -\n15 - -\n16 - -\n17 - -\n18 - -\n19 - -\n20 - -\n21 - -\n22 - -\n23 - -\n24 - -\n25 - -\n26 - -\n27 - -\n28 - -\n29 - -\n30 - -\n31 - -\n32 - -\n33 - -\n34 - -\n35 - -\n36 - -\n37 - -\n38 - -\n39 - -\n40 - -\n41 - -\n42 - -\n43 - -\n44 - -\n45 - -\n46 - -\n47 - -\n48 - -\n49 - -\n50 - -\n51 - -\n52 - -\n53 - -\n54 - -\n55 - -\n56 - -\n57 - -\n58 - -\n59 - -\n60 - -\n61 - -\n62 - -\n63 - -\n64 - -\n65 - -\n66 - -\n67 - -\n68 - -\n69 - -\n70 - -\n71 - -\n72 - -\n73 - -\n74 - -\n75 - -\n76 - -\n77 - -\n78 - -\n79 - -\n"
    );
}

/// Stage 3D-3: the `rack` frame had eight lines, the last the kite
/// shield; stage 3D-3b: nine, the last the buckler; stage 3E-5:
/// eighteen, the clone's rack (places 9..18, items 11..20) after the
/// player's, full at spawn; the second row: thirty-six, each rack's
/// second row (the player's 18..27, items 20..28; the clone's 27..36,
/// items 29..37) after the first rows, full at spawn. At spawn the clone holds the round shield
/// (`2 0 8`) and its place, 6, is empty; put back, it lies there.
#[test]
fn the_rack_frame_has_thirty_six_places() {
    let db = Arc::new(schema::memory());
    bodies::ensure_spawned(&db).unwrap();
    arms::seed(&db).unwrap();
    let addr = start(db.clone());
    let first = initial(&mut Client::connect(addr));
    let lines: Vec<&str> = first.rack.lines().collect();
    // (the bow, ranged slice 1: and the two bows, places 36 and 37;
    // hazards, slice 3: the torches and the oil pots, 38..47; weapons,
    // batch 2: the third row, 48..57; firearms, slice 1: the guns, 58, 59;
    // slice 3: the revolvers and rifles, 60..63)
    assert_eq!(lines.len(), 1 + 80, "{:?}", first.rack);
    assert_eq!(lines[7], "6 - -");
    assert_eq!(lines[8], "7 9 kite-shield");
    assert_eq!(lines[9], "8 10 buckler");
    assert_eq!(lines[16], "15 17 round-shield");
    assert_eq!(lines[18], "17 19 buckler");
    assert_eq!(lines[19], "18 20 scimitar");
    assert_eq!(lines[36], "35 37 axe");
    assert_eq!(lines[38], "37 2097153 bow");
    assert_eq!(lines[48], "47 4194313 oil-pot");
    assert_eq!(lines[60], "59 8388609 pistol");
    assert_eq!(*lines.last().unwrap(), "79 16777227 javelin");
    assert_eq!(
        (first.holds.as_str(), first.rack.as_str()),
        (SPAWN_HOLDS, SPAWN_RACK)
    );
    bodies::put_back_clone_shield(&db).unwrap();
    let fresh = initial(&mut Client::connect(addr));
    assert_eq!((fresh.holds.as_str(), fresh.rack.as_str()), (SWORDS, RACK));
    assert!(
        fresh
            .rack
            .ends_with("\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n")
    );
}

/// What is on the rack is sent on connect, after `holds`, again to every
/// viewer when an item moves on or off it, and reset puts it back.
#[test]
fn the_rack_is_sent_on_connect_and_when_it_changes() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    assert_eq!(initial(&mut a).rack, RACK);
    db.write(|tx| {
        tx.items
            .update(&3, |i| i.at = schema::Place::Rack(0))
            .map(|_| ())
    })
    .unwrap();
    assert_eq!(
        a.text(),
        "rack\n0 3 mace\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n"
    );
    bodies::reset(&db).unwrap();
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("rack\n")),
    );
    assert!(matches!(got.last(), Some(Frame::Text(t)) if t == SPAWN_RACK));
}

/// Who holds what is sent on connect, again to every viewer when it
/// changes, and reset gives the swords back.
#[test]
fn holds_are_sent_on_connect_and_when_they_change() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    assert_eq!(initial(&mut a).holds, SWORDS);
    initial(&mut b);
    db.write(|tx| tx.holds.remove(&(2, 1))).unwrap();
    for c in [&mut a, &mut b] {
        assert_eq!(c.text(), "holds\n1 1 1 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n");
    }
    assert_eq!(
        initial(&mut Client::connect(addr)).holds,
        "holds\n1 1 1 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n"
    );
    db.write(|tx| tx.holds.remove(&(1, 1))).unwrap();
    assert_eq!(a.text(), "holds\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n");
    bodies::reset(&db).unwrap();
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("holds\n")),
    );
    assert!(matches!(got.last(), Some(Frame::Text(t)) if t == SPAWN_HOLDS));
}

/// The `holds` frame names each item's weapon, so a change to `items`
/// alone (no `holds` row changes) sends it too.
#[test]
fn holds_follow_the_items_table() {
    let db = spawned();
    let mut a = Client::connect(start(db.clone()));
    assert_eq!(initial(&mut a).holds, SWORDS);
    db.write(|tx| {
        tx.items
            .update(&2, |i| i.weapon = "dagger".into())
            .map(|_| ())
    })
    .unwrap();
    assert_eq!(a.text(), "holds\n1 1 1 broadsword\n2 1 2 dagger\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n");
    assert!(a.quiet());
}

/// The next `n` text frames, in the order they came; with a wall-clock
/// `born_ms` in a `pieces` line replaced by `T`.
fn next_texts(c: &mut Client, n: usize) -> Vec<String> {
    (0..n)
        .map(|_| {
            let t = c.text();
            if !t.starts_with("pieces\n") {
                return t;
            }
            let mut out = String::from("pieces\n");
            for line in t.lines().skip(1) {
                let mut words: Vec<&str> = line.split(' ').collect();
                words[3] = "T";
                out.push_str(&words.join(" "));
                out.push('\n');
            }
            out
        })
        .collect()
}

/// `want`, in any order, is exactly what `c` gets next, and then nothing.
fn gets(c: &mut Client, want: &[&str]) {
    let mut got = next_texts(c, want.len());
    got.sort();
    let mut want: Vec<String> = want.iter().map(|s| s.to_string()).collect();
    want.sort();
    assert_eq!(got, want);
    assert!(c.quiet());
}

/// Each kind of swap changes only the `holds`, `rack` and `pieces`
/// frames, sent to every viewer; a successful swap gets no reply of its
/// own.
#[test]
fn swaps_send_holds_rack_and_pieces() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    // the mace in the right hand: the sword goes to its own place, 0
    a.send("swap rack 1 1");
    gets(
        &mut a,
        &[
            "holds\n1 1 3 mace\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "rack\n0 1 broadsword\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n",
        ],
    );
    // the spear: both hands
    a.send("swap rack 3 1");
    gets(
        &mut a,
        &[
            "holds\n1 0 5 spear\n1 1 5 spear\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "rack\n0 1 broadsword\n1 3 mace\n2 4 morning-star\n3 - -\n4 6 dagger\n5 7 gloves\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n",
        ],
    );
    // the gloves: worn on both hands
    a.send("swap rack 5 1");
    gets(
        &mut a,
        &[
            "holds\n1 0 7 gloves\n1 1 7 gloves\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "rack\n0 1 broadsword\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 - -\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n",
        ],
    );
    // the clone's sword dropped (as a strike that frees its hand does)
    db.write(|tx| {
        let id = bodies::new_body(tx)?;
        tx.holds.remove(&(2, 1))?;
        tx.items.update(&2, |i| i.at = schema::Place::Floor(id))?;
        tx.pieces.upsert(
            id,
            schema::PieceRow {
                kind: schema::Kind::Item,
                origin: 2,
                born_ms: 5,
                item: "broadsword".into(),
                frozen: vec![],
                vel: [0; 6],
                at: [0, 0, 0, 0, 0, 0, 10000],
                rested: false,
            },
        )
    })
    .unwrap();
    gets(
        &mut a,
        &[
            "holds\n1 0 7 gloves\n1 1 7 gloves\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "pieces\n1000 2 2 T broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n",
        ],
    );
    // picked up from the floor: its body goes, the gloves given up are put
    // at the feet as a new item body (stage 3D-1, call 7; they went home
    // before), so the rack does not change
    a.send("swap floor 1000 1");
    gets(
        &mut a,
        &[
            "holds\n1 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "pieces\n1001 2 1 T gloves 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n",
        ],
    );
    // from another browser: the homeless sword is put on the floor as a
    // new item body at the identity transform, not yet at rest
    let mut b = Client::connect(addr);
    initial(&mut b);
    b.send("swap rack 1 1");
    let want = [
        "holds\n1 1 3 mace\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
        "pieces\n1001 2 1 T gloves 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n\
         1002 2 1 T broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n",
        "rack\n0 1 broadsword\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 - -\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n",
    ];
    gets(&mut a, &want);
    gets(&mut b, &want);
    // the browser puts it at the player's feet and reports its rest
    b.send("rest 1002 300 0 -200 0 0 0 10000");
    let rested = [
        "pieces\n1001 2 1 T gloves 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n\
                   1002 2 1 T broadsword 1 300 0 -200 0 0 0 10000 0 0 0 0 0 0 0\n",
    ];
    gets(&mut a, &rested);
    gets(&mut b, &rested);
    // a reset puts every weapon back where it started
    bodies::reset(&db).unwrap();
    let fresh = initial(&mut Client::connect(addr));
    assert_eq!(
        (
            fresh.holds.as_str(),
            fresh.rack.as_str(),
            fresh.pieces.as_str()
        ),
        (SPAWN_HOLDS, SPAWN_RACK, "pieces\n")
    );
}

/// `swap 2 floor <id>` is the clone's: its own dropped sword goes back into
/// its hand, and the `holds` frame names body 2. A body that is neither
/// the player nor the clone is refused with the label.
#[test]
fn the_clone_swaps_over_the_wire() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    let first = initial(&mut a);
    assert_eq!(first.holds, SWORDS);
    // the clone's sword dropped, as a strike that frees its hand does
    db.write(|tx| {
        let id = bodies::new_body(tx)?;
        tx.holds.remove(&(2, 1))?;
        tx.items.update(&2, |i| i.at = schema::Place::Floor(id))?;
        tx.pieces.upsert(
            id,
            schema::PieceRow {
                kind: schema::Kind::Item,
                origin: 2,
                born_ms: 5,
                item: "broadsword".into(),
                frozen: vec![],
                vel: [0; 6],
                at: [0, 0, 0, 0, 0, 0, 10000],
                rested: false,
            },
        )
    })
    .unwrap();
    let dropped = next_texts(&mut a, 2);
    assert!(
        dropped
            .iter()
            .any(|t| t.starts_with("holds\n1 1 1 broadsword"))
    );
    assert!(!dropped.iter().any(|t| t.contains("\n2 1 2")));
    a.send("swap 2 floor 1000");
    let got = next_texts(&mut a, 2);
    assert!(
        got.iter()
            .any(|t| t.starts_with("holds\n") && t.contains("\n2 1 2 broadsword")),
        "{got:?}"
    );
    assert!(got.iter().any(|t| t == "pieces\n"), "{got:?}");
    assert!(a.quiet());
    std::thread::sleep(Duration::from_millis(300));
    a.send("swap 3 rack 1");
    assert!(a.text().starts_with("error\n"));
}

/// A refused swap gets `error\nswap: <why>` and writes nothing; more than
/// four swaps a second are refused with `swap: slow down`. A malformed line
/// is refused before it counts.
#[test]
fn swap_refusals_are_labelled() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    for (line, why) in [
        // (the bow, ranged slice 1: 36 and 37 are the bows')
        ("swap rack 80", "there is no rack place 80"),
        (
            "swap",
            "a swap line is `swap rack <place>` or `swap floor <item body id>`",
        ),
        ("swap rack 0", "rack place 0 is empty"),
        (
            "swap shelf 1",
            "a swap line is `swap rack <place>` or `swap floor <item body id>`",
        ),
        ("swap rack x", "place \"x\" is not a rack place"),
        ("swap floor 2", "there is no item body 2"),
        ("swap floor -1", "body \"-1\" is not an id"),
        ("swap floor 99999", "there is no item body 99999"),
        // the fifth that counts in this second
        ("swap rack 1", "slow down"),
    ] {
        a.send(line);
        assert_eq!(a.text(), format!("error\nswap: {why}"), "{line}");
    }
    assert!(a.quiet());
    let fresh = initial(&mut Client::connect(addr));
    assert_eq!((fresh.holds.as_str(), fresh.rack.as_str()), (SWORDS, RACK));
}

/// Stage 3D-1: `swap rack 4 0` takes the dagger into the left hand beside
/// the sword in the right, and the `holds` frame shows both; `put 0 home`
/// sends the dagger back to its place and the frame shows the sword alone.
#[test]
fn a_take_into_the_left_hand_shows_both_items_in_the_holds_frame() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("swap rack 4 0");
    gets(
        &mut a,
        &[
            "holds\n1 0 6 dagger\n1 1 1 broadsword\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "rack\n0 - -\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 - -\n5 7 gloves\n6 8 round-shield\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n",
        ],
    );
    a.send("put 0 home");
    gets(&mut a, &[SWORDS, RACK]);
    // at the feet: a new item body, not yet at rest
    a.send("put 1 feet");
    gets(
        &mut a,
        &[
            "holds\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n",
            "pieces\n1000 2 1 T broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n",
        ],
    );
}

/// Stage 3D-4: `stow 1` puts the sword away and the `holds` frame names it
/// stowed; `draw 0` draws it into the left hand; a refusal is labelled.
#[test]
fn a_stow_and_a_draw_show_in_the_holds_frame() {
    let db = spawned();
    // (stage 3D-4: no moment between them here; see
    // a_draw_waits_for_the_stow_to_be_made)
    duel::tuning::set(&db, "stow.move_ms", 0).unwrap();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("stow 1");
    gets(
        &mut a,
        &["holds\n2 1 2 broadsword\n1 stowed 1 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n"],
    );
    a.send("draw 0");
    gets(&mut a, &["holds\n1 0 1 broadsword\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n"]);
    a.send("draw 1");
    assert_eq!(a.text(), "error\ndraw: nothing is stowed");
    a.send("stow 1");
    assert_eq!(a.text(), "error\nstow: hand 1 holds nothing");
    assert!(a.quiet());
}

/// Stage 3D-4: a stow takes `stow.move_ms` (500 ms); a draw meanwhile is
/// refused over the wire, writing nothing.
#[test]
fn a_draw_waits_for_the_stow_to_be_made() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    let s = initial(&mut a);
    assert!(s.tuning.contains(&"stow.move_ms 500000".to_string()));
    a.send("stow 1");
    gets(
        &mut a,
        &["holds\n2 1 2 broadsword\n1 stowed 1 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n"],
    );
    a.send("draw 0");
    let t = a.text();
    assert!(
        t.starts_with("error\ndraw: body 1 is still stowing or drawing for "),
        "{t}"
    );
    assert!(a.quiet());
}

/// A refused put-down gets `error\nput: <why>` and writes nothing; it
/// counts with the swaps (four a second).
#[test]
fn a_refused_put_is_labelled() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    for (line, why) in [
        ("put 0 home", "hand 0 holds nothing"),
        ("put", "a put line is `put [<body>] <0|1> <home|feet>`"),
        (
            "put 0 rack",
            "a put line is `put [<body>] <0|1> <home|feet>`",
        ),
        ("put 17 0 home", "only a fighter puts down, not 17"),
        ("put 2 0 feet", "hand 0 holds nothing"),
        ("put 0 feet", "hand 0 holds nothing"),
        ("swap rack 0", "rack place 0 is empty"),
        // the fifth that counts in this second, a swap or a put
        ("put 1 home", "slow down"),
    ] {
        a.send(line);
        let label = line.split_whitespace().next().unwrap();
        assert_eq!(a.text(), format!("error\n{label}: {why}"), "{line}");
    }
    assert!(a.quiet());
    let fresh = initial(&mut Client::connect(addr));
    assert_eq!((fresh.holds.as_str(), fresh.rack.as_str()), (SWORDS, RACK));
}

/// A `grip` line changes the held weapon's `holds` rows, sent to every
/// viewer; the grip it already has sends nothing; a refusal arrives as
/// `error\ngrip: <why>`.
#[test]
fn a_grip_change_sends_holds() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("grip 2");
    gets(
        &mut a,
        &["holds\n1 0 1 broadsword\n1 1 1 broadsword\n2 1 2 broadsword\n1 belt 48 0\n1 belt 49 1\n1 belt 50 2\n2 belt 53 0\n2 belt 54 1\n2 belt 55 2\n"],
    );
    a.send("grip 2");
    assert!(a.quiet());
    a.send("grip 1");
    gets(&mut a, &[SWORDS]);
    a.send("swap rack 4 1");
    next_texts(&mut a, 2);
    for (line, why) in [
        ("grip 2", "the dagger has no two-handed grip"),
        ("grip 3", "a grip line is `grip 1` or `grip 2`"),
        ("grip", "a grip line is `grip 1` or `grip 2`"),
    ] {
        a.send(line);
        assert_eq!(a.text(), format!("error\ngrip: {why}"), "{line}");
    }
    assert!(a.quiet());
}

fn out_of_bounds_stance() -> String {
    format!("stance 2 300 0 {} 1500 0 -10 1", pose::MAX_POS_MM + 1)
}

/// A `stance` line stores the clone's place, sent to the next viewer on
/// connect. Refusals are labelled `stance: ` and write nothing. Reset
/// removes it. (The five-a-second limit is `rate::tests`'; this sends no
/// more than five, so it does not depend on timing.)
#[test]
fn stance_is_stored_checked_and_reset() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    assert_eq!(initial(&mut a).stance, "stance\n");
    a.send("stance 2 300 0 -2500 1500 0 -10 1");
    assert!(a.quiet());
    let stored = "stance\n2 300 0 -2500 1500 0 -10 1\n";
    assert_eq!(initial(&mut Client::connect(addr)).stance, stored);
    // (the readout and bodies, slice 2: the player's stance is taken, not
    // stored: its posture is this connection's, and refuses by it)
    a.send("stance 1 300 0 -2500 1500 0 -10 5");
    assert!(a.quiet());
    a.send("windup 1 1");
    let t = a.text();
    assert!(t.starts_with("error
") && t.contains("body 1: down throws nothing"), "{t}");
    for (why, line) in [
        ("unknown body", "stance 17 300 0 -2500 1500 0 -10 1"),
        ("posture 9", "stance 2 300 0 -2500 1500 0 -10 9"),
        ("too far", &out_of_bounds_stance()),
    ] {
        a.send(line);
        let t = a.text();
        assert!(t.starts_with("error\nstance: "), "{why}: {t}");
    }
    assert!(a.quiet());
    assert_eq!(initial(&mut Client::connect(addr)).stance, stored);
    a.send("stance 2 300 0");
    assert!(a.text().starts_with("error\nstance: "));
    bodies::reset(&db).unwrap();
    assert_eq!(initial(&mut Client::connect(addr)).stance, "stance\n");
}

/// (Rules as data, slice 1) The arena's motion store mirrors the stance
/// lines kept, the player's and the clone's (one rule for every body),
/// with the last poise's flags; a refused line puts nothing there. No
/// reply changes.
#[test]
fn the_motion_store_mirrors_kept_stances() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("poise 2 150 8");
    a.send("stance 2 300 0 -2500 1500 0 -10 1");
    a.send("stance 1 -300 0 2500 0 0 0 0");
    a.send(&out_of_bounds_stance());
    assert!(a.text().starts_with("error\nstance: "));
    assert!(a.quiet());
    let motion = duel::motion::of(&db);
    motion.sync();
    let (_, clone) = motion.latest(bodies::CLONE).expect("the clone's stance");
    assert_eq!((clone.pos_mm, clone.yaw_mrad, clone.posture, clone.poise, clone.grip_pm), ([300, 0, -2500], 1500, 1, 8, 150));
    let (_, player) = motion.latest(bodies::PLAYER).expect("the player's stance");
    assert_eq!(player.pos_mm, [-300, 0, 2500]);
    assert_eq!(motion.everyone().len(), 2);
}

/// (Rules as data, slice 4) The server judges warmth: the duel's page says
/// only where its bodies are (`at`); in a night blizzard the server's own
/// tick gives the player a row and sends the `warmth` frame unasked; a page in
/// check mode sends its old `warm` line and is answered with the server's
/// facts beside its own, nothing applied.
#[test]
fn the_server_judges_warmth_from_where_a_body_is() {
    let db = spawned();
    duel::weather::aid(&db, duel::weather::Aid::Set(2, 1000, 1000), 1).unwrap();
    duel::weather::aid(&db, duel::weather::Aid::Hour(400), 1).unwrap();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    // (slice 2's line: `at <body> <pose>`, the one position line)
    let at = {
        let mut w = vec!["0".to_string(); duel::pose::POSE_INTS];
        w[2] = "2500".into();
        format!("at 1 {}", w.join(" "))
    };
    let warmth = |a: &mut Client| {
        let until = std::time::Instant::now() + Duration::from_secs(5);
        loop {
            assert!(std::time::Instant::now() < until, "no warmth frame");
            a.send(&at);
            let t = a.text();
            if t.starts_with("warmth\n1 ") {
                return t;
            }
        }
    };
    // (the row made by the server's tick, unasked: its air a cold night's)
    let t = warmth(&mut a);
    let air: i64 = t.lines().nth(1).unwrap().split(' ').nth(3).unwrap().parse().unwrap();
    assert!(air < 100, "a cold night: {t}");
    // the check: the page's facts and the server's, nothing applied
    a.send("warm 400 1 7 7 7 7 1");
    let until = std::time::Instant::now() + Duration::from_secs(5);
    let check = loop {
        assert!(std::time::Instant::now() < until, "no warmcheck frame");
        let t = a.text();
        if t.starts_with("warmcheck\n") {
            break t;
        }
    };
    let words: Vec<&str> = check.lines().nth(1).unwrap().split(' ').collect();
    assert_eq!(&words[..6], ["1", "7", "7", "7", "7", "1"]);
    assert_eq!(words.len(), 11, "{check}");
    assert!(words[6..].iter().all(|w| w.parse::<u16>().is_ok()), "the server's own: {check}");
}

/// (Rules as data, slice 2) The duel page's `at` lines: the clone walked
/// off the field's bridge deck (3 m) is seen in the air and landed by the
/// server, which strikes the fall (no `fall` line); a jump on the floor is
/// a landing the legs take; the rows carry the air flag.
#[test]
fn the_server_judges_a_fall_from_the_at_lines() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let marks = |db: &Arc<Db<Arena>>| {
        db.read(|r| r.voxels.iter().filter(|row| row.as_ref().is_ok_and(|(k, v)| k.body == bodies::CLONE && (v.mark != 0 || v.state != schema::VoxelState::Intact))).count())
    };
    let before = marks(&db);
    let at = |x: i32, y: i32, z: i32| {
        let mut w = vec!["0".to_string(); duel::pose::POSE_INTS];
        (w[0], w[1], w[2]) = (x.to_string(), y.to_string(), z.to_string());
        format!("at 2 {}", w.join(" "))
    };
    // on the deck, then off its side: down 3 m at Move's 27.5 m/s²
    let (mut y, mut vy, mut z) = (3000.0f64, 0.0f64, 2200.0f64);
    let mut lines = Vec::new();
    for _ in 0..40 {
        z -= 4000.0 * 0.033;
        let g = if z < 1200.0 { 0.0 } else { 3000.0 };
        if y > g || z < 1200.0 {
            vy -= 27_500.0 * 0.033;
            y = (y + vy * 0.033).max(g);
        }
        lines.push(at(-1000, y.round() as i32, z.round() as i32));
    }
    let motion = duel::motion::of(&db);
    let mut was_air = false;
    for l in &lines {
        a.send(l);
        std::thread::sleep(std::time::Duration::from_millis(33));
        motion.sync();
        was_air |= motion.latest(bodies::CLONE).is_some_and(|(_, m)| m.air == 1);
    }
    // (the fall's frames: no error among them)
    let mut errors = Vec::new();
    while !a.quiet() {
        if let Frame::Text(t) = a.frame()
            && t.starts_with("error")
        {
            errors.push(t);
        }
    }
    assert!(errors.is_empty(), "{errors:?}");
    assert!(was_air, "seen in the air");
    let (_, m) = motion.latest(bodies::CLONE).unwrap();
    assert_eq!((m.air, m.pos_mm[1]), (0, 0), "on the ground at the end");
    assert!(marks(&db) > before, "the fall struck the clone's feet");
    // a bad line
    a.send("at 2 1 2 3");
    assert!(a.text().starts_with("error\nat: "));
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
    // (the arena, slice 1) the plan, its digest, no changes
    let b = duel::place::get();
    assert!(s.place.starts_with(&format!("place\n{} {} {}\n", b.plan.version, b.blocks.len(), b.digest)), "{:?}", &s.place[..40]);
    // (cached plans) the plan's text comes from its own file, by its hash
    let path = s.place.lines().nth(2).and_then(|l| l.strip_prefix("from ")).expect("a from line").to_string();
    assert!(path.starts_with("/place/field.txt?h="), "{path}");
    assert!(s.place.ends_with("changes\n"));
    let (status, plan) = get(addr, &path);
    assert!(status.contains(" 200 "), "{status}");
    assert!(plan.contains(&format!("plan {}\n", b.plan.version)));
    assert!(get(addr, "/place/field.txt?h=0").0.contains(" 404 "));
    assert!(s.anatomy.starts_with("anatomy\n["));
    assert_eq!(s.tuning[0], "tuning");
    let defaults: Vec<_> = duel::tuning::KNOBS
        .iter()
        .map(|k| format!("{} {}", k.key, k.default))
        .collect();
    assert_eq!(&s.tuning[1..], defaults);
    assert!(s.tuning.contains(&"move.sv_gravity 27500".to_string()));
    for seed in [
        "sight.shut_1_ms 3000",
        "sight.shut_2_ms 5500",
        "sight.shut_3_ms 8000",
        "sight.clear_ms 1000",
        "sight.murk_keep 120",
        "sight.blend_deg 6000",
        "sight.ring_speed 12000",
        "sight.outline_ms 1000",
        "sight.outline 700",
    ] {
        assert!(s.tuning.contains(&seed.to_string()), "{seed}");
    }
    assert_eq!(s.snapshots, counts(&db));
    assert!(s.snapshots.iter().all(|&(_, n)| n > 0));
}

#[test]
fn a_stored_piece_is_sent_on_connect() {
    let db = spawned();
    let id = db
        .write(|tx| {
            let id = bodies::new_body(tx)?;
            tx.pieces.upsert(
                id,
                schema::PieceRow {
                    kind: schema::Kind::Piece,
                    origin: 2,
                    born_ms: 5,
                    item: String::new(),
                    frozen: vec![],
                    vel: [0; 6],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: false,
                },
            )?;
            // a piece has a `bodies` row too; the caps frame leaves it out
            tx.bodies.upsert(
                id,
                schema::BodyRow {
                    name: "piece".into(),
                    root: 0,
                },
            )?;
            for x in 0..3 {
                tx.voxels.upsert(
                    VoxelKey {
                        body: id,
                        part: 0,
                        x,
                        y: 0,
                        z: 0,
                    },
                    schema::VoxelRow {
                        tissue: schema::Tissue::Muscle,
                        state: schema::VoxelState::Intact,
                        mark: 0,
                    },
                )?;
            }
            Ok(id)
        })
        .unwrap();
    assert_eq!(id, 1000);
    let addr = start(db);
    let s = initial(&mut Client::connect(addr));
    let bodies: Vec<u32> = s.snapshots.iter().map(|&(b, _)| b).collect();
    assert_eq!(bodies, [1, 2, 1000]);
    assert_eq!(s.snapshots[2].1, 3);
    let lines: Vec<&str> = s.pieces.lines().collect();
    assert_eq!(lines.len(), 2, "{lines:?}");
    assert_eq!(lines[0], "pieces");
    assert!(lines[1].starts_with("1000 1 2 "), "{}", lines[1]);
    assert_eq!(s.caps, FULLY_CAPABLE);
}

#[test]
fn connect_sends_an_empty_pieces_frame() {
    let addr = start(spawned());
    let s = initial(&mut Client::connect(addr));
    assert_eq!(s.pieces, "pieces\n");
}

const FULLY_CAPABLE: &str = "caps\n1 65535 255 1000 0 0\n2 65535 255 1000 0 0\n";

#[test]
fn connect_sends_arms_and_caps() {
    let db = spawned();
    let addr = start(db.clone());
    let s = initial(&mut Client::connect(addr));
    let json = db.read(arms::arms_json).unwrap().to_string();
    assert_eq!(s.arms, format!("arms\n{json}"));
    assert!(s.arms.contains("\"broadsword\""));
    assert_eq!(s.caps, FULLY_CAPABLE);
}

/// Stage 3D-2: the `arms` frame a connection gets names each weapon's
/// weight in grams (derived from its parts), its parts and the item
/// materials.
#[test]
fn the_arms_frame_names_each_weapons_weight() {
    let addr = start(spawned());
    let s = initial(&mut Client::connect(addr));
    let json = s.arms.strip_prefix("arms\n").expect("an arms frame");
    // the weapon's own `weight_g` comes before its parts' (which follow
    // in `parts`), and its zones carry none
    let weight = |id: &str| -> i64 {
        let at = json
            .find(&format!("\"{id}\":{{\"grip_mm\""))
            .unwrap_or_else(|| panic!("no {id}"));
        let rest = &json[at..];
        let from = rest.find("\"weight_g\":").expect("weight_g") + "\"weight_g\":".len();
        let digits: String = rest[from..]
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        assert_eq!(
            &rest[from + digits.len()..from + digits.len() + 10],
            ",\"parts\":[",
            "{id}"
        );
        digits.parse().unwrap()
    };
    for (id, grams) in [
        ("broadsword", 1169),
        ("dagger", 307),
        ("spear", 1528),
        ("spear-1h", 1528),
        ("mace", 1486),
        ("morning-star", 1618),
        ("gloves", 284),
        ("fist", 0),
    ] {
        assert_eq!(weight(id), grams, "{id}");
    }
    assert!(json.contains(
        "\"weight_g\":307,\"parts\":[{\"name\":\"steel-2mm--1\",\"from_mm\":-20,\"to_mm\":0,\"width_mm\":20,\"thickness_mm\":2,\"material\":\"steel\",\"weight_g\":6},"
    ));
    assert!(json.contains("\"fist\":{"));
    // (Shellshock: power armour's aramid now sorts first)
    assert!(json.contains(",\"materials\":{\"aramid\":{\"density\":1440,"));
    assert!(json.contains("\"cloth\":{\"density\":300,"));
    assert!(json.contains("\"iron\":{\"density\":7700,"));
    assert!(json.contains("\"wood\":{\"density\":700,\"shear_y\":60,\"shear_f\":95,\"impact_y\":30,\"impact_f\":85,\"absorb_pm\":300}}"));
    // (the bow, ranged slice 1: the bows' draw weights and speeds, last)
    assert!(json.contains(",\"bows\":{\"bow\":{\"draw_pm\":1000,\"speed_mm_s\":50000,\"span_ms\":0},\"crossbow\":{\"draw_pm\":1000,\"speed_mm_s\":65000,\"span_ms\":2500},\"longbow\":{\"draw_pm\":1500,\"speed_mm_s\":60000,\"span_ms\":0}}"), "{json}");
    // The original guns share defaults for the later reload, burst, aim and battery fields.
    let defaults = r#","reload_ms":0,"two_hand":false,"burst":1,"rest_ms":0,"spin_ms":0,"zoom_pm":0,"aimed_pm":0,"battery":false,"charge_ms":0,"charge_cells":0,"vent_shots":0,"vent_ms":0}"#;
    for gun in [
        r#","guns":{"pistol":{"round":"round","speed_mm_s":360000,"mag":15,"spare":30,"cycle_ms":120,"kick_mrad":60,"auto":false,"round_ms":0,"pellets":1,"spread_mrad":10,"bloom_mrad":6,"bloom_most_mrad":40"#,
        r#""revolver":{"round":"heavy-round","speed_mm_s":440000,"mag":6,"spare":18,"cycle_ms":250,"kick_mrad":120,"auto":false,"round_ms":500,"pellets":1,"spread_mrad":8,"bloom_mrad":14,"bloom_most_mrad":45"#,
        r#""rifle":{"round":"rifle-round","speed_mm_s":850000,"mag":30,"spare":60,"cycle_ms":83,"kick_mrad":50,"auto":true,"round_ms":0,"pellets":1,"spread_mrad":6,"bloom_mrad":4,"bloom_most_mrad":40"#,
        r#""shotgun":{"round":"pellet","speed_mm_s":400000,"mag":48,"spare":144,"cycle_ms":700,"kick_mrad":150,"auto":false,"round_ms":450,"pellets":8,"spread_mrad":45,"bloom_mrad":10,"bloom_most_mrad":30"#,
        r#""carbine":{"round":"carbine-round","speed_mm_s":750000,"mag":60,"spare":120,"cycle_ms":100,"kick_mrad":32,"auto":true,"round_ms":0,"pellets":1,"spread_mrad":7,"bloom_mrad":4,"bloom_most_mrad":40"#,
    ] {
        assert!(json.contains(&format!("{gun}{defaults}")), "{gun}");
    }
    assert!(json.ends_with(r#""flamethrower":{"round":"napalm","speed_mm_s":18000,"mag":100,"spare":100,"cycle_ms":40,"kick_mrad":1,"auto":true,"round_ms":0,"pellets":1,"spread_mrad":35,"bloom_mrad":0,"bloom_most_mrad":0,"reload_ms":3000,"two_hand":true,"burst":1,"rest_ms":0,"spin_ms":0,"zoom_pm":0,"aimed_pm":0,"battery":false,"charge_ms":0,"charge_cells":0,"vent_shots":0,"vent_ms":0}}}"#));
}

#[test]
fn connect_announces_the_voxel_size() {
    let addr = start(spawned());
    let mut c = Client::connect(addr);
    assert_eq!(c.text(), format!("scale\n{}", duel::voxels::VOXEL_MM));
    assert!(c.text().starts_with("place\n"));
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
    assert_eq!(first.arms, second.arms);
    assert_eq!(first.snapshots, second.snapshots);
    assert_eq!(first.caps, second.caps);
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
        let t = a.text();
        assert!(t.starts_with("error\n"), "{bad}");
        assert!(!t.starts_with("error\nstrike: "), "{bad}: {t}");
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
    assert_eq!(b.len(), 16);
    assert_eq!(b[9], key.part);
    assert_eq!(b[14], 255);
    assert_eq!(b[15], 0);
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

/// A heavy strike by the player through the clone's left forearm, the
/// clone standing at rest facing −z (body axes are world axes).
fn forearm_strike(db: &Db<Arena>) -> String {
    charged_forearm_strike(db, 0)
}

/// The same, charged `charge_pm` per mille.
fn charged_forearm_strike(db: &Db<Arena>, charge_pm: i32) -> String {
    forearm_line(db, charge_pm, &clone_target())
}

/// The clone as the one target: `1 2 A` and its pose, standing at rest at
/// (0, 0, −1500) facing −z, untilted.
fn clone_target() -> String {
    let pose = Pose::rest([0, 0, -1500], 0);
    let ints: Vec<String> = pose.ints().iter().map(|v| v.to_string()).collect();
    format!("1 2 A {}", ints.join(" "))
}

/// The forearm sweep, charged `charge_pm`, naming `targets` (the count and
/// each target's words).
fn forearm_line(db: &Db<Arena>, charge_pm: i32, targets: &str) -> String {
    let mid = (body_pivot(LOWER_LEFT_ARM)[1] + body_pivot(LEFT_HAND)[1]) / 2;
    row_line(db, LOWER_LEFT_ARM, mid, charge_pm, targets)
}

/// The player's heavy broadsword sweep through the clone's `part` (at
/// rest at (0, 0, −1500)), across its row nearest body height `y_mm`,
/// charged `charge_pm`, naming `targets`.
fn row_line(db: &Db<Arena>, part: PartIx, y_mm: i32, charge_pm: i32, targets: &str) -> String {
    let head = format!("strike 1 broadsword heavy sweep 0 {charge_pm} 400");
    row_line_as(db, &head, part, y_mm, targets)
}

/// [`row_line`] with the line's words before the samples given whole.
fn row_line_as(db: &Db<Arena>, head: &str, part: PartIx, y_mm: i32, targets: &str) -> String {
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
    let mut words: Vec<String> = head.split(' ').map(str::to_string).collect();
    words.push(n.to_string());
    for i in 0..n {
        let z = hi(2) + 40 + (lo(2) - hi(2) - 80) * i / (n - 1);
        for v in [hi(0), y, z, lo(0), y, z] {
            words.push(v.to_string());
        }
    }
    words.push(targets.to_string());
    words.join(" ")
}

/// Frames until `done` says everything wanted has arrived.
fn frames_until(c: &mut Client, mut done: impl FnMut(&Frame) -> bool) -> Vec<Frame> {
    let mut seen = Vec::new();
    loop {
        let f = c.frame();
        let stop = done(&f);
        seen.push(f);
        if stop {
            return seen;
        }
        assert!(seen.len() < 10, "too many frames: {seen:?}");
    }
}

fn is_changes_for(f: &Frame, body: u32) -> bool {
    matches!(f, Frame::Binary(b) if b[0] == 2 && u32_at(b, 1) == body)
}

/// A `pieces` frame listing body `id`.
fn is_pieces_with(f: &Frame, id: u32) -> bool {
    matches!(f, Frame::Text(t) if t.starts_with("pieces\n")
        && t.lines().skip(1).any(|l| l.split(' ').next() == Some(&id.to_string())))
}

fn is_caps(f: &Frame) -> bool {
    matches!(f, Frame::Text(t) if t.starts_with("caps\n"))
}

#[test]
fn strike_round_trip() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    let line = forearm_strike(&db);
    println!("a forearm strike line is {} bytes", line.len());
    a.send(&line);

    let (mut struck, mut changes, mut caps) = (None, false, None);
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            if let Some(rest) = t.strip_prefix("struck\n") {
                struck = Some(rest.to_string());
            }
            if t.starts_with("caps\n") {
                caps = Some(t.clone());
            }
        }
        changes |= is_changes_for(f, 2);
        struck.is_some() && changes && caps.is_some()
    });
    let struck = struck.unwrap();
    let fields: Vec<i64> = struck
        .split(" w ")
        .next()
        .unwrap()
        .split(' ')
        .map(|w| w.parse().unwrap())
        .collect();
    // and the pieces it cut loose: one, the forearm
    assert_eq!(fields.len(), 8, "{fields:?}");
    assert!(fields[1] > 0, "removed: {fields:?}");
    assert_eq!(&fields[6..], [1, 1000]);
    // the clone can no longer grasp with its left hand
    let caps = caps.unwrap();
    assert!(caps.contains("\n1 65535 255 1000 0 0\n"), "{caps}");
    let clone_caps: u8 = caps
        .lines()
        .nth(2)
        .unwrap()
        .split(' ')
        .nth(2)
        .unwrap()
        .parse()
        .unwrap();
    assert_eq!(clone_caps & 1, 0, "{caps}");

    let (mut changes, mut piece, mut pieces, mut caps) = (false, false, false, false);
    let (mut wounds, mut pain) = (false, false);
    let other = frames_until(&mut b, |f| {
        changes |= is_changes_for(f, 2);
        piece |= is_changes_for(f, 1000);
        pieces |= is_pieces_with(f, 1000);
        caps |= is_caps(f);
        wounds |= matches!(f, Frame::Text(t) if t.starts_with("wounds\n2 "));
        // (blood, slice 3: and the clone's pain)
        pain |= matches!(f, Frame::Text(t) if t.starts_with("pain\n") && t.contains("\n2 ") && !t.contains("\n2 0 "));
        changes && piece && pieces && caps && wounds && pain
    });
    assert!(
        !other
            .iter()
            .any(|f| matches!(f, Frame::Text(t) if t.starts_with("struck"))),
        "{other:?}"
    );
    assert!(b.quiet());
}

/// A light sweep into the clone's carried sword (held out in front of it
/// at rest, crossing height 1000 mm at z ≈ −2068) and on into its right
/// forearm: the sender hears `clash` (through) before `struck`, and no
/// one else hears either.
#[test]
fn a_clash_is_reported_before_struck() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    let n = 33;
    let mut words = vec![
        "strike 1 broadsword light slash 0 0 200".to_string(),
        n.to_string(),
    ];
    for i in 0..n {
        let z = -2600 + 1300 * i / (n - 1);
        for v in [420, 1000, z, 190, 1000, z] {
            words.push(v.to_string());
        }
    }
    words.push(clone_target());
    a.send(&words.join(" "));
    let mut texts = Vec::new();
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            texts.push(t.clone());
        }
        texts.iter().any(|t| t.starts_with("struck\n"))
    });
    let at = |kind: &str| texts.iter().position(|t| t.starts_with(kind));
    let (clash, struck) = (
        at("clash\n").expect("a clash frame"),
        at("struck\n").unwrap(),
    );
    assert!(clash < struck, "{texts:?}");
    let fields: Vec<&str> = texts[clash]["clash\n".len()..].split(' ').collect();
    assert_eq!(fields.len(), 8, "{fields:?}");
    assert_eq!(&fields[..3], ["1", "2", "T"], "{fields:?}");
    let left: i64 = fields[4].parse().unwrap();
    assert!((1..1000).contains(&left), "{fields:?}");
    assert_eq!(&fields[5..], ["0", "0", "1000"], "{fields:?}");
    let other = frames_until(&mut b, |f| is_changes_for(f, 2));
    assert!(
        !other.iter().any(
            |f| matches!(f, Frame::Text(t) if t.starts_with("clash") || t.starts_with("struck"))
        ),
        "{other:?}"
    );
}

/// The light sweep of `a_clash_is_reported_before_struck`: into the
/// clone's sword, then its right forearm.
fn light_into_the_sword() -> String {
    light_into_the_sword_over(200)
}

/// The same light with its path covering `span_ms`.
fn light_into_the_sword_over(span_ms: u32) -> String {
    let n = 33;
    let mut words = vec![
        format!("strike 1 broadsword light slash 0 0 {span_ms}"),
        n.to_string(),
    ];
    for i in 0..n {
        let z = -2600 + 1300 * i / (n - 1);
        for v in [420, 1000, z, 190, 1000, z] {
            words.push(v.to_string());
        }
    }
    words.push(clone_target());
    words.join(" ")
}

/// The clone raises its guard (`guard 2 1`, answered by nothing) and,
/// once it is up, the player's light into its sword is stopped there: the
/// `clash` frame carries the guard's tail, ` g <push_mm> 0 <taken>` (stage
/// 3D-2: the light's 51..69 taken against the sword's 1169 g at
/// guard.weight_pm 930: 12 to 17 mm of push, not knocked open).
#[test]
fn a_blow_on_a_raised_guard_reports_the_push() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("guard 2 1");
    assert!(a.quiet());
    let since = db.read(|r| r.guards.get(&2)).unwrap().unwrap().since_ms;
    assert!(since > 0);
    // fully risen (120 ms) well before the blow
    std::thread::sleep(Duration::from_millis(200));
    a.send(&light_into_the_sword());
    let mut texts = Vec::new();
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            texts.push(t.clone());
        }
        texts.iter().any(|t| t.starts_with("struck\n"))
    });
    let clash = texts
        .iter()
        .find(|t| t.starts_with("clash\n"))
        .expect("a clash frame");
    let fields: Vec<&str> = clash["clash\n".len()..].split(' ').collect();
    assert_eq!(fields.len(), 12, "{fields:?}");
    assert_eq!(&fields[..3], ["1", "2", "S"], "{fields:?}");
    assert_eq!(&fields[5..8], ["0", "0", "1000"], "{fields:?}");
    assert_eq!(fields[8], "g", "{fields:?}");
    assert_eq!(fields[10], "0", "{fields:?}");
    // stage 3D-2: the guard took the light's whole blow (it was stopped),
    // so the load is the blow, worked out from the rule (`clash::blow`):
    // - the blade meets the clone's sword 522 per mille along its 900 mm,
    //   469 mm from its base, 589 mm from the palm (grip_mm 120);
    // - a cut, so the weight behind that point is the sword's moment about
    //   the palm over 589² (`clash::behind_g`), 314 072 400 ÷ 589² = 905 g;
    // - that point's speed: the path moves 1300 mm in z over 32 intervals
    //   of 6.25 ms, in whole-mm steps of 40 or 41 (1300 × i / 32 truncated);
    //   the meeting's interval is a 41 mm one, 6560 mm/s;
    // - a light: drive 1000 whatever `clash.drive_pm` is; no knob enters;
    // - at roll 1000, 905 × 6560 ÷ 100 = 59 368, then × the
    //   server's roll ÷ 1000, truncated: 50 462 at 850, 68 273 at 1150.
    // None of it moves with Task 7's knobs (a guard's knobs do not touch
    // the blow, and the guard, about 585 000 here, still stops it). The
    // push is that share of guard.push_mm (275 mm) of the sword's weight
    // (1169 g × guard.weight_pm 930 = 1 087 170): 12 to 17 mm.
    let g = db.read(|r| r.guards.get(&2)).unwrap().unwrap();
    assert_eq!(g.since_ms, since);
    assert!((850..=1150).any(|roll| 59_368 * roll / 1000 == g.load), "{g:?}");
    let push: i64 = fields[9].parse().unwrap();
    assert_eq!(push, 275 * g.load / 1_087_170, "{fields:?}");
}

/// A browser that has just connected holds no guard: connecting lowers
/// every raised guard, keeping its load.
#[test]
fn a_new_connection_lowers_every_guard() {
    let db = spawned();
    let addr = start(db.clone());
    let up = schema::Guard {
        since_ms: wall_ms(),
        load: 400_000,
        load_at_ms: wall_ms(),
        open_until_ms: 0,
        down_ms: 0,
        fresh: false,
    };
    db.write(|tx| {
        tx.guards.upsert(1, up)?;
        tx.guards.upsert(2, up)
    })
    .unwrap();
    initial(&mut Client::connect(addr));
    for body in [1, 2] {
        let g = db.read(|r| r.guards.get(&body)).unwrap().unwrap();
        assert_eq!(g, schema::Guard { since_ms: 0, ..up }, "{body}");
    }
}

/// A guard's refusal arrives as `error\nguard: <why>`; a raise and a
/// lower that are allowed answer nothing.
#[test]
fn a_refused_guard_is_labelled() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("guard 1 1");
    a.send("guard 1 0");
    assert!(a.quiet());
    db.write(|tx| {
        tx.guards.upsert(
            2,
            schema::Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: 0,
                open_until_ms: wall_ms() + 60_000,
                down_ms: 0,
                fresh: false,
            },
        )
    })
    .unwrap();
    for (line, why) in [
        ("guard 17 1", "only a fighter guards, not body 17"),
        ("guard 1", "a guard line is `guard <body> <0|1|2>`"),
        ("guard 1 up", "a guard line is `guard <body> <0|1|2>`"),
        ("guard 2 1", "body 2 is opened"),
    ] {
        a.send(line);
        assert_eq!(a.text(), format!("error\nguard: {why}"), "{line}");
    }
    assert!(a.quiet());
}

/// The clone's guard raised by a fresh press (`guard 2 2`, answered by
/// nothing) and the player's light sent at once: it meets the sword
/// inside the window (the light's path covers 60 ms and meets the sword
/// about 0.41 of the way, some 25 ms after the strike arrives, leaving the
/// rest of the window for the two lines' passage and the machine's
/// load), so it is parried: the `clash` frame ends with an
/// empty guard tail and ` p 700 <open>`, `struck` follows with nothing
/// removed, and the player's next strike is refused (`clashed` while its
/// stopped light recovers, then `opened`).
#[test]
fn a_pressed_guard_then_a_blow_reports_the_parry() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    // the guard risen at once (`guard.raise_ms` 0), so what it took does
    // not hang on how long the two lines took to arrive (stage 3D-2)
    a.send("set guard.raise_ms 0");
    frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("tuning\n")),
    );
    a.send("guard 2 2");
    a.send(&light_into_the_sword_over(60));
    let mut texts = Vec::new();
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            texts.push(t.clone());
        }
        texts.iter().any(|t| t.starts_with("struck\n"))
    });
    let clash = texts
        .iter()
        .find(|t| t.starts_with("clash\n"))
        .expect("a clash frame");
    let fields: Vec<&str> = clash["clash\n".len()..].split(' ').collect();
    assert_eq!(fields.len(), 15, "{fields:?}");
    assert_eq!(&fields[..3], ["1", "2", "S"], "{fields:?}");
    assert_eq!(fields[4], "0", "{fields:?}");
    assert_eq!(&fields[8..11], ["g", "0", "0"], "{fields:?}");
    // what the guard took off the light (stage 3C): the lesser of the
    // blow and what the guard brings. Risen at once, the sword guard
    // brings far more than a light (about 1087 units), so it takes the
    // whole blow. Stage 3D-2: the blow is the 200 ms line's
    // (`a_blow_on_a_raised_guard_reports_the_push`: 905 g behind the
    // point, 41 mm a step) over a step of 60 ÷ 32 ms in place of 200 ÷
    // 32. The speed rounds to 21 867 mm/s, giving 905 × 21 867 ÷ 100 = 197 896 at
    // roll 1000, × 850 and × 1150 per mille: 168 211 to 227 580, whole
    // units 168 to 227 (the roll is the server's, so any of them).
    let taken: i64 = fields[11].parse().unwrap();
    assert!((168..=227).contains(&taken), "{fields:?}");
    assert_eq!(fields[12], "p", "{fields:?}");
    assert_eq!(fields[13], "700", "{fields:?}");
    // the broadsword's one-handed opening: its guard weight (stage 3D-2:
    // 1169 g × guard.weight_pm 930 = 1087 units) × parry.open_pm 1.343
    assert_eq!(fields[14], "1460", "{fields:?}");
    let struck = texts.iter().find(|t| t.starts_with("struck\n")).unwrap();
    let words: Vec<&str> = struck["struck\n".len()..].split(' ').collect();
    assert_eq!(words[1], "0", "nothing removed: {struck:?}");
    let g = db.read(|r| r.guards.get(&2)).unwrap().unwrap();
    assert!(g.since_ms > 0 && !g.fresh, "{g:?}");
    let p = db.read(|r| r.guards.get(&1)).unwrap().unwrap();
    assert!(p.open_until_ms > wall_ms(), "{p:?}");
    a.send(&light_into_the_sword());
    let mut refused = String::new();
    frames_until(&mut a, |f| match f {
        Frame::Text(t) if t.starts_with("error\n") => {
            refused = t.clone();
            true
        }
        _ => false,
    });
    assert!(
        refused == "error\nstrike: clashed" || refused == "error\nstrike: opened",
        "{refused:?}"
    );
}

/// A plain raise (`guard 2 1`) and the same blow at once: no parry tail,
/// the frame as 3B-2 sends it (the guard's tail with its push, and since
/// 3C what it took: twelve words).
#[test]
fn a_plain_guard_then_a_blow_is_3b2s_frame() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("guard 2 1");
    a.send(&light_into_the_sword());
    let mut texts = Vec::new();
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            texts.push(t.clone());
        }
        texts.iter().any(|t| t.starts_with("struck\n"))
    });
    let clash = texts
        .iter()
        .find(|t| t.starts_with("clash\n"))
        .expect("a clash frame");
    let fields: Vec<&str> = clash["clash\n".len()..].split(' ').collect();
    assert_eq!(fields.len(), 12, "{fields:?}");
    assert_eq!(fields[8], "g", "{fields:?}");
    assert!(!clash.contains(" p "), "{clash:?}");
    let g = db.read(|r| r.guards.get(&2)).unwrap().unwrap();
    assert!(!g.fresh, "{g:?}");
    assert!(db.read(|r| r.guards.get(&1)).unwrap().is_none());
}

/// A pressed guard's refusal is labelled as a raise's is; a press that is
/// allowed answers nothing.
#[test]
fn a_refused_pressed_guard_is_labelled() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("guard 1 2");
    a.send("guard 1 2");
    a.send("guard 1 0");
    assert!(a.quiet());
    db.write(|tx| {
        tx.guards.upsert(
            2,
            schema::Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: 0,
                open_until_ms: wall_ms() + 60_000,
                down_ms: 0,
                fresh: false,
            },
        )
    })
    .unwrap();
    for (line, why) in [
        ("guard 17 2", "only a fighter guards, not body 17"),
        ("guard 2 2", "body 2 is opened"),
        ("guard 1 3", "a guard line is `guard <body> <0|1|2>`"),
    ] {
        a.send(line);
        assert_eq!(a.text(), format!("error\nguard: {why}"), "{line}");
    }
    assert!(a.quiet());
}

/// With its sword put away the player holds nothing, and a bare light
/// jab through the clone's forearm is struck.
#[test]
fn an_unarmed_player_punches() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    db.write(|tx| {
        tx.items.update(&1, |i| i.at = schema::Place::Rack(0))?;
        tx.holds
            .remove(&(bodies::PLAYER, bodies::RIGHT))
            .map(|_| ())
    })
    .unwrap();
    let mid = (body_pivot(LOWER_LEFT_ARM)[1] + body_pivot(LEFT_HAND)[1]) / 2;
    let line = row_line_as(
        &db,
        "strike 1 fist light jab 0 0 220",
        LOWER_LEFT_ARM,
        mid,
        &clone_target(),
    );
    a.send(&line);
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("struck\n") || t.starts_with("error\n")),
    );
    assert!(
        matches!(got.last(), Some(Frame::Text(t)) if t.starts_with("struck\n")),
        "{got:?}"
    );
}

/// A strike that cuts the forearm off: the striker gets the clone's
/// changes, the new piece's voxels, a `pieces` frame listing it, a caps
/// frame without the left grasp, and `struck … 1 1000`. The frames come
/// from different threads, so their order is not fixed.
#[test]
fn a_severing_strike_sends_the_piece() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&forearm_strike(&db));
    let (mut struck, mut clone, mut piece, mut pieces, mut caps) = (None, false, false, None, None);
    let mut wounds = None;
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            if t.starts_with("wounds\n") {
                wounds = Some(t.clone());
            }
            if let Some(rest) = t.strip_prefix("struck\n") {
                struck = Some(rest.to_string());
            }
            if is_pieces_with(f, 1000) {
                pieces = Some(t.clone());
            }
            if t.starts_with("caps\n") {
                caps = Some(t.clone());
            }
        }
        clone |= is_changes_for(f, 2);
        piece |= is_changes_for(f, 1000);
        struck.is_some() && clone && piece && pieces.is_some() && caps.is_some() && wounds.is_some()
    });
    // the wounds: a cut face on the clone and one on the piece
    let wounds = wounds.unwrap();
    let owners: Vec<&str> = wounds
        .lines()
        .skip(1)
        .map(|l| l.split(' ').next().unwrap())
        .collect();
    assert_eq!(owners, ["2", "1000"], "{wounds}");
    // (the parts the blow reached follow, after " w ")
    let struck = struck.unwrap();
    assert!(struck.split(" w ").next().unwrap().ends_with(" 1 1000"), "{struck}");
    let line = pieces.unwrap();
    let words: Vec<&str> = line.lines().nth(1).unwrap().split(' ').collect();
    // id, kind Piece, origin the clone, born, no item, not resting
    assert_eq!(
        (words[0], words[1], words[2], words[4], words[5]),
        ("1000", "1", "2", "-", "0")
    );
    // the transform is the identity; the frozen pose is the 42 pose ints
    assert_eq!(&words[6..13], ["0", "0", "0", "0", "0", "0", "10000"]);
    assert_eq!(words[19], "42");
    let caps = caps.unwrap();
    assert!(!caps.contains("\n1000 "), "{caps}");
    let clone_caps: u8 = caps
        .lines()
        .nth(2)
        .unwrap()
        .split(' ')
        .nth(2)
        .unwrap()
        .parse()
        .unwrap();
    assert_eq!(clone_caps & 1, 0, "{caps}");
    // the piece is stored: a new connection gets its voxels and its row
    let s = initial(&mut Client::connect(addr));
    assert!(s.snapshots.iter().any(|&(b, n)| b == 1000 && n > 0));
    assert!(s.pieces.lines().nth(1).unwrap().starts_with("1000 1 2 "));
    assert!(!s.caps.contains("\n1000 "));
}

/// The `struck` reply's momentum is the charged one: the heavy's 500,
/// rolled 850..=1150 per mille, times 2.5 at full charge.
#[test]
fn a_charged_strike_reports_its_momentum() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&charged_forearm_strike(&db, 1000));
    let mut struck = None;
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            struck = t
                .strip_prefix("struck\n")
                .map(str::to_string)
                .or(struck.take());
        }
        struck.is_some()
    });
    let momentum: i64 = struck.unwrap().split(' ').nth(4).unwrap().parse().unwrap();
    assert!((1062..=1437).contains(&momentum), "{momentum}");
}

#[test]
fn bad_strike_gets_an_error_frame() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    let good = forearm_strike(&db);
    for bad in [
        "strike banana".to_string(),
        "strike".to_string(),
        good.replace("broadsword", "spoon"),
        good.replacen(" 33 ", " 34 ", 1),
        good.replacen("strike 1 ", "strike 2 ", 1),
    ] {
        a.send(&bad);
        let t = a.text();
        assert!(t.starts_with("error\nstrike: "), "{bad:.60}: {t}");
    }
    assert!(b.quiet());
    assert!(a.quiet());
    db.read(|r| assert_eq!(r.strikes.len().unwrap(), 0));
}

/// Strikes that name their bodies wrongly are refused, labelled, and
/// write nothing: no bodies or nine, a body named twice, a transform for a
/// body that is not a piece, a pose for one that is, a zero quaternion.
#[test]
fn refusals() {
    let db = spawned();
    // body 1000 is a piece (a copy of one clone voxel, kept pose untilted)
    db.write(|tx| {
        let key = VoxelKey {
            body: 1000,
            part: LOWER_LEFT_ARM,
            x: 0,
            y: 0,
            z: 0,
        };
        let row = schema::VoxelRow {
            tissue: schema::Tissue::Bone,
            state: schema::VoxelState::Intact,
            mark: 0,
        };
        tx.voxels.upsert(key, row)?;
        tx.bodies.upsert(
            1000,
            schema::BodyRow {
                name: "piece".into(),
                root: LOWER_LEFT_ARM,
            },
        )?;
        tx.pieces.upsert(
            1000,
            schema::PieceRow {
                kind: schema::Kind::Piece,
                origin: 2,
                born_ms: 0,
                item: String::new(),
                frozen: Pose::rest([0, 0, -1500], 0).ints(),
                vel: [0; 6],
                at: [0, 0, 0, 0, 0, 0, 10000],
                rested: true,
            },
        )
    })
    .unwrap();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let clone = clone_target();
    let one = &clone[2..]; // "2 A <pose>"
    let pose = &clone[6..]; // the pose ints
    let still = "0 0 0 0 0 0 10000";
    let voxels = || db.read(|r| r.voxels.len().unwrap());
    let before = voxels();
    for (name, targets) in [
        ("k = 0", "0".to_string()),
        ("k = 9", format!("9 {}", vec![one; 9].join(" "))),
        ("named twice", format!("2 {one} {one}")),
        ("rigid, not a piece", format!("1 2 R {still}")),
        ("posed piece", format!("1 1000 A {pose}")),
        ("zero quaternion", "1 1000 R 0 0 0 0 0 0 0".to_string()),
    ] {
        a.send(&forearm_line(&db, 0, &targets));
        let t = a.text();
        assert!(t.starts_with("error\nstrike: "), "{name}: {t}");
    }
    assert!(a.quiet());
    db.read(|r| assert_eq!(r.strikes.len().unwrap(), 0));
    assert_eq!(voxels(), before);
    // and the piece by its transform is fine
    a.send(&forearm_line(&db, 0, &format!("1 1000 R {still}")));
    assert!(a.text().starts_with("struck\n"));
}

/// A `rest` line stores where a loose body lies and every viewer gets the
/// new `pieces` frame. The five refusals are labelled `rest: ` and write
/// nothing; the same rest again sends nothing.
#[test]
fn rest_is_stored_and_checked() {
    let db = spawned();
    let id = db
        .write(|tx| {
            let id = bodies::new_body(tx)?;
            tx.pieces.upsert(
                id,
                schema::PieceRow {
                    kind: schema::Kind::Piece,
                    origin: 2,
                    born_ms: 5,
                    item: String::new(),
                    frozen: vec![],
                    vel: [100, 0, 0, 0, 0, 0],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: false,
                },
            )?;
            tx.bodies.upsert(
                id,
                schema::BodyRow {
                    name: "piece".into(),
                    root: 0,
                },
            )?;
            Ok(id)
        })
        .unwrap();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    initial(&mut a);
    initial(&mut b);
    let rows = || db.read(|r| r.pieces.iter().collect::<fold3::Result<Vec<_>>>().unwrap());
    let before = rows();
    for (why, line) in [
        ("unknown id", "rest 4242 10 20 30 0 0 0 10000".to_string()),
        ("not a piece", "rest 2 10 20 30 0 0 0 10000".to_string()),
        ("zero quaternion", format!("rest {id} 10 20 30 0 0 0 0")),
        ("too far", format!("rest {id} 10 {} 30 0 0 0 10000", pose::MAX_POS_MM + 1)),
        ("malformed", format!("rest {id} 10 20 30 0 0 0")),
    ] {
        a.send(&line);
        let t = a.text();
        assert!(t.starts_with("error\nrest: "), "{why}: {t}");
        assert_eq!(rows(), before, "{why}");
    }
    assert!(a.quiet());
    assert!(b.quiet());

    let line = format!("rest {id} 10 20 -30 0 7071 0 7071");
    a.send(&line);
    for c in [&mut a, &mut b] {
        let t = c.text();
        assert_eq!(
            t,
            format!("pieces\n{id} 1 2 5 - 1 10 20 -30 0 7071 0 7071 100 0 0 0 0 0 0\n")
        );
    }
    a.send(&line);
    assert!(a.quiet());
    assert!(b.quiet());
}

#[test]
fn a_refused_strike_is_labelled() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let line = forearm_strike(&db);
    a.send(&line);
    frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("struck\n")),
    );
    // the second comes too soon after the first
    a.send(&line);
    let refusal = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("error\n")),
    );
    let Some(Frame::Text(t)) = refusal.last() else {
        unreachable!()
    };
    assert!(
        t.starts_with("error\nstrike: body 1 cannot strike again for "),
        "{t}"
    );
    db.read(|r| assert_eq!(r.strikes.len().unwrap(), 1));
}

/// How many caps frames arrive before the connection goes quiet.
fn caps_frames_until_quiet(c: &mut Client) -> usize {
    let mut n = 0;
    while !c.quiet() {
        n += usize::from(is_caps(&c.frame()));
    }
    n
}

#[test]
fn caps_go_out_only_when_they_change() {
    let db = spawned();
    let addr = start(db.clone());
    let mut c = Client::connect(addr);
    initial(&mut c);
    let of = |part: u8, tissue: schema::Tissue| -> Vec<VoxelKey> {
        db.read(|r| {
            r.voxels
                .iter()
                .map(|v| v.unwrap())
                .filter(|(k, v)| k.body == bodies::CLONE && k.part == part && v.tissue == tissue)
                .map(|(k, _)| k)
                .collect()
        })
    };
    let remove = |keys: &[VoxelKey]| {
        db.write(|tx| {
            for k in keys {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
    };
    // a respawn of whole bodies
    bodies::reset(&db).unwrap();
    assert_eq!(caps_frames_until_quiet(&mut c), 0, "reset");
    // a voxel of a body the arena does not list: the views move, the
    // frame (which lists the arena's bodies) does not
    db.write(|tx| {
        let key = VoxelKey {
            body: 3,
            part: LOWER_LEFT_ARM,
            x: 0,
            y: 0,
            z: 0,
        };
        let row = schema::VoxelRow {
            tissue: schema::Tissue::Bone,
            state: schema::VoxelState::Intact,
            mark: 0,
        };
        tx.voxels.upsert(key, row)
    })
    .unwrap();
    assert_eq!(caps_frames_until_quiet(&mut c), 0, "body 3");
    // one bone voxel of many: the counts move, the capabilities do not
    let bone = of(LOWER_LEFT_ARM, schema::Tissue::Bone);
    remove(&bone[..1]);
    assert!(is_changes_for(&c.frame(), bodies::CLONE));
    assert_eq!(caps_frames_until_quiet(&mut c), 0);
    // most of the forearm bone: the clone's left grasp goes
    remove(&bone[1..bone.len() * 6 / 10]);
    assert_eq!(caps_frames_until_quiet(&mut c), 1);
}

/// A loose body is told by its id alone: one from 1000 up is never in the
/// caps frame, even with signal rows, while any other body is.
#[test]
fn a_loose_id_is_never_in_the_caps_frame() {
    let db = spawned();
    let addr = start(db.clone());
    let mut c = Client::connect(addr);
    initial(&mut c);
    let body = |id: u32| {
        db.write(|tx| {
            tx.bodies.upsert(
                id,
                schema::BodyRow {
                    name: "other".into(),
                    root: 0,
                },
            )?;
            tx.signal.upsert((id, LOWER_LEFT_ARM), true)
        })
        .unwrap()
    };
    body(1000);
    assert!(c.quiet(), "a loose body moves no capability view");
    body(3);
    let f = c.text();
    // (no lung counted at its spawn: whole lungs, 1000)
    assert_eq!(
        f,
        format!("{FULLY_CAPABLE}3 {} 0 1000 0 0\n", 1 << LOWER_LEFT_ARM)
    );
}

#[test]
fn reset_resends_whole_bodies() {
    let db = spawned();
    let addr = start(db.clone());
    let (mut a, mut b) = (Client::connect(addr), Client::connect(addr));
    let fresh = initial(&mut a).snapshots;
    initial(&mut b);
    a.send(&forearm_strike(&db));
    for (c, sender) in [(&mut a, true), (&mut b, false)] {
        let (mut changes, mut caps, mut struck) = (false, false, !sender);
        frames_until(c, |f| {
            changes |= is_changes_for(f, 2);
            caps |= is_caps(f);
            struck |= matches!(f, Frame::Text(t) if t.starts_with("struck\n"));
            changes && caps && struck
        });
    }
    let damaged = counts(&db);
    assert!(damaged[1].1 < fresh[1].1);

    a.send("reset");
    for c in [&mut a, &mut b] {
        let (mut restored, mut caps) = (0usize, None);
        frames_until(c, |f| {
            if is_changes_for(f, 2)
                && let Frame::Binary(bytes) = f
            {
                restored += bytes[9..]
                    .chunks(wire::VOXEL_RECORD)
                    .filter(|v| v[5] != 255)
                    .count();
            }
            if is_caps(f)
                && let Frame::Text(t) = f
            {
                caps = Some(t.clone());
            }
            restored > 0 && caps.is_some()
        });
        assert!(restored >= (fresh[1].1 - damaged[1].1) as usize);
        assert_eq!(caps.unwrap(), FULLY_CAPABLE);
    }
    assert_eq!(counts(&db), fresh);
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

/// The wall clock in ms, as the server reads it.
fn wall_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}

/// The next `eyes` frame, skipping anything else.
fn next_eyes(c: &mut Client) -> String {
    match frames_until(
        c,
        |f| matches!(f, Frame::Text(t) if t.starts_with("eyes\n")),
    )
    .pop()
    {
        Some(Frame::Text(t)) => t,
        f => panic!("no eyes frame: {f:?}"),
    }
}

/// The next `caps` frame, skipping anything else.
fn next_caps(c: &mut Client) -> String {
    match frames_until(c, is_caps).pop() {
        Some(Frame::Text(t)) => t,
        f => panic!("no caps frame: {f:?}"),
    }
}

/// `<body> <left_ms> <right_ms>` lines of an `eyes` frame.
fn eyes_lines(frame: &str) -> Vec<[u64; 3]> {
    frame
        .lines()
        .skip(1)
        .map(|l| {
            let v: Vec<u64> = l.split(' ').map(|w| w.parse().unwrap()).collect();
            [v[0], v[1], v[2]]
        })
        .collect()
}

#[test]
fn eyes_layout() {
    assert_eq!(wire::eyes(&[]), "eyes\n");
    assert_eq!(wire::eyes(&[(2, 7400, 0)]), "eyes\n2 7400 0\n");
}

/// The `eyes` frame follows `caps` on connect: bare with no eye shut, the
/// time left on each shut eye otherwise, and 0 for a deadline already past.
#[test]
fn eyes_follow_caps_on_connect() {
    let db = spawned();
    let addr = start(db.clone());
    assert_eq!(initial(&mut Client::connect(addr)).eyes, "eyes\n");
    let now = wall_ms();
    db.write(|tx| {
        tx.shut.upsert((2, 0), 1)?;
        tx.shut.upsert((2, 1), now + 60_000)
    })
    .unwrap();
    let lines = eyes_lines(&initial(&mut Client::connect(addr)).eyes);
    assert_eq!(lines.len(), 1, "{lines:?}");
    let [body, left, right] = lines[0];
    assert_eq!((body, left), (2, 0), "a deadline in the past is sent as 0");
    assert!((55_000..=60_000).contains(&right), "{right}");
}

/// `eye left`, three times, takes the player's left eye from seeing to
/// shut (the longest time), to gone (its voxels removed: the left-eye bit
/// falls, a wound opens), and back to seeing (its two voxels intact again,
/// the wound gone).
#[test]
fn the_eye_message_cycles_the_players_own_eye() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let left_eye = |db: &Db<Arena>| -> Vec<(VoxelKey, schema::VoxelRow)> {
        db.read(|r| {
            r.voxels
                .iter()
                .map(|row| row.unwrap())
                .filter(|(k, v)| k.body == 1 && v.tissue == schema::Tissue::EyeLeft)
                .collect()
        })
    };
    let fresh = left_eye(&db);
    assert_eq!(fresh.len(), 2);

    a.send("eye left");
    let lines = eyes_lines(&next_eyes(&mut a));
    assert_eq!(lines.len(), 1, "{lines:?}");
    let [body, left, right] = lines[0];
    assert_eq!((body, right), (1, 0));
    assert!((7_000..=8_000).contains(&left), "{left}");
    assert_eq!(db.read(|r| duel::caps::read(r, 1)).unwrap().1, 255);

    a.send("eye left");
    assert_eq!(
        next_caps(&mut a),
        "caps\n1 65535 191 1000 0 0\n2 65535 255 1000 0 0\n"
    );
    assert_eq!(left_eye(&db), vec![]);
    let wounds: Vec<schema::Wound> = db.read(|r| {
        r.wounds
            .iter()
            .map(|row| row.unwrap())
            .filter(|((b, _), _)| *b == 1)
            .map(|(_, w)| w)
            .collect()
    });
    assert_eq!(wounds.len(), 1, "{wounds:?}");
    assert_eq!(wounds[0].size, 2);
    assert_eq!(initial(&mut Client::connect(addr)).eyes, "eyes\n");

    a.send("eye left");
    assert_eq!(next_caps(&mut a), FULLY_CAPABLE);
    assert_eq!(left_eye(&db), fresh);
    assert_eq!(db.read(|r| r.wounds.iter().count()), 0);
    assert_eq!(initial(&mut Client::connect(addr)).eyes, "eyes\n");

    // (the wound's and the voxels' frames may still be on their way)
    a.send("eye up");
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("error\n")),
    );
    assert!(
        matches!(got.last(), Some(Frame::Text(t)) if t.starts_with("error\neye: ")),
        "{got:?}"
    );
}

/// Reset clears every deadline, and the frame says so.
#[test]
fn reset_clears_a_deadline() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("eye right");
    let lines = eyes_lines(&next_eyes(&mut a));
    assert_eq!(lines.len(), 1);
    assert_eq!(lines[0][0], 1);
    a.send("reset");
    assert_eq!(next_eyes(&mut a), "eyes\n");
    assert_eq!(db.read(|r| r.shut.iter().count()), 0);
}

/// After the player's left eye is gone (caps 191), a reset sends the
/// fresh caps (255) to the browser within a moment, with the `eyes`
/// frame. (A reset that leaves every bit as it was sends no `caps` frame:
/// a frame goes out only when it differs from the last one sent.)
#[test]
fn reset_sends_the_caps_an_eye_restores() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("eye left");
    next_eyes(&mut a);
    a.send("eye left");
    assert_eq!(
        next_caps(&mut a),
        "caps\n1 65535 191 1000 0 0\n2 65535 255 1000 0 0\n"
    );
    let sent = std::time::Instant::now();
    a.send("reset");
    assert_eq!(next_caps(&mut a), FULLY_CAPABLE);
    assert!(
        sent.elapsed() < Duration::from_secs(1),
        "{:?}",
        sent.elapsed()
    );
}

/// `eye` is limited like `swap`: a burst beyond the limit is refused,
/// labelled, and the connection stays usable.
#[test]
fn too_many_eye_messages_are_refused() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let n = bodies::EYES_PER_SECOND as usize;
    for _ in 0..n + 2 {
        a.send("eye right");
    }
    // (each accepted eye line commits a change whose frames interleave with
    // the errors, uncoalesced when the machine is idle: counted here with a
    // cap of its own, not frames_until's)
    let mut refused = 0;
    for _ in 0..60 {
        if matches!(a.frame(), Frame::Text(t) if t == "error\neye: slow down") {
            refused += 1;
            if refused == 2 {
                break;
            }
        }
    }
    assert_eq!(refused, 2);
    // still connected: a new message after the second is answered
    std::thread::sleep(Duration::from_millis(1100));
    a.send("eye up");
    let got = frames_until(
        &mut a,
        |f| matches!(f, Frame::Text(t) if t.starts_with("error\neye: an eye line")),
    );
    assert!(!got.is_empty());
}

// -- the killing blow ----------------------------------------------------

/// The player's fully charged heavy sweep through the clone's neck.
fn neck_strike(db: &Db<Arena>) -> String {
    let y = (body_pivot(NECK)[1] + body_pivot(HEAD)[1]) / 2;
    row_line(db, NECK, y, 1000, &clone_target())
}

/// The next `death` frame, skipping anything else (a kill sends many).
fn next_death(c: &mut Client) -> String {
    for _ in 0..40 {
        if let Frame::Text(t) = c.frame()
            && t.starts_with("death\n")
        {
            return t;
        }
    }
    panic!("no death frame in 40 frames");
}

const NECK_DEATH: &str = "death\n2 1 broadsword heavy sweep head edged 0 255 0\n";

#[test]
fn death_follows_eyes_on_connect() {
    let db = spawned();
    let addr = start(db);
    assert_eq!(initial(&mut Client::connect(addr)).death, "death\n");
}

#[test]
fn a_kill_sends_death() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&neck_strike(&db));
    assert_eq!(next_death(&mut a), NECK_DEATH);
}

/// (Bodies, slice 4) After a kill the page asks for the report: the
/// clone's death and its harms (the neck, by the broadsword), to this page.
#[test]
fn a_kill_then_the_report() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&neck_strike(&db));
    next_death(&mut a);
    a.send("report");
    let mut text = String::new();
    for _ in 0..40 {
        if let Frame::Text(t) = a.frame()
            && t.starts_with("report\n")
        {
            text = t;
            break;
        }
    }
    assert!(text.contains("d 2 head - 1 broadsword edged 0 255 0\n"), "{text}");
    assert!(text.lines().any(|l| l.starts_with("h 2 0 ") && l.contains(" 1 broadsword heavy sweep blow 1 ")), "{text}");
}

#[test]
fn death_survives_a_reconnect() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&neck_strike(&db));
    assert_eq!(next_death(&mut a), NECK_DEATH);
    assert_eq!(initial(&mut Client::connect(addr)).death, NECK_DEATH);
}

#[test]
fn reset_clears_death() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send(&neck_strike(&db));
    assert_eq!(next_death(&mut a), NECK_DEATH);
    a.send("reset");
    assert_eq!(next_death(&mut a), "death\n");
    assert_eq!(initial(&mut Client::connect(addr)).death, "death\n");
}

/// Every text frame until the connection has been quiet a moment.
fn drain(c: &mut Client) -> Vec<String> {
    let mut texts = Vec::new();
    while !c.quiet() {
        if let Frame::Text(t) = c.frame() {
            texts.push(t);
        }
    }
    texts
}

/// Send `line` until it is not refused for cadence; every text frame from
/// the accepted strike's `struck` reply until quiet, and those before it.
fn strike_until_accepted(a: &mut Client, line: &str) -> Vec<String> {
    for _ in 0..20 {
        a.send(line);
        let mut texts = Vec::new();
        loop {
            if let Frame::Text(t) = a.frame() {
                if t.starts_with("struck\n") {
                    texts.push(t);
                    texts.extend(drain(a));
                    return texts;
                }
                if t.starts_with("error\n") {
                    assert!(t.contains("cannot strike again"), "{t}");
                    break;
                }
                texts.push(t);
            }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    panic!("never accepted");
}

fn deaths_in(texts: &[String]) -> Vec<&str> {
    texts
        .iter()
        .filter(|t| t.starts_with("death\n"))
        .map(String::as_str)
        .collect()
}

/// A connection that did not strike gets the `death` frame once, as the
/// striker does; a strike or a reset that leaves `deaths` as it was sends
/// none.
#[test]
fn death_goes_to_a_bystander_once_and_only_on_change() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let mut b = Client::connect(addr);
    initial(&mut b);
    let got = strike_until_accepted(&mut a, &neck_strike(&db));
    assert_eq!(deaths_in(&got), vec![NECK_DEATH], "{got:?}");
    let got = drain(&mut b);
    assert_eq!(deaths_in(&got), vec![NECK_DEATH], "{got:?}");
    // the dead clone struck again: no frame anywhere
    let got = strike_until_accepted(&mut a, &forearm_strike(&db));
    assert_eq!(deaths_in(&got), Vec::<&str>::new(), "{got:?}");
    let got = drain(&mut b);
    assert!(!got.is_empty(), "the bystander saw the second strike");
    assert_eq!(deaths_in(&got), Vec::<&str>::new(), "{got:?}");
    // a reset clears it once; a second reset changes nothing
    a.send("reset");
    assert_eq!(deaths_in(&drain(&mut b)), vec!["death\n"]);
    a.send("reset");
    assert_eq!(deaths_in(&drain(&mut b)), Vec::<&str>::new());
}

/// Stage 3C: a blow a raised guard stops says what the guard took, the
/// guard tail's third number: the load the stop put on it, whole units.
#[test]
fn a_stopped_blow_reports_what_the_guard_took() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("guard 2 1");
    assert!(a.quiet());
    std::thread::sleep(Duration::from_millis(200));
    a.send(&light_into_the_sword());
    let mut texts = Vec::new();
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f {
            texts.push(t.clone());
        }
        texts.iter().any(|t| t.starts_with("struck\n"))
    });
    let clash = texts
        .iter()
        .find(|t| t.starts_with("clash\n"))
        .expect("a clash frame");
    let fields: Vec<&str> = clash["clash\n".len()..].split(' ').collect();
    assert_eq!(fields.len(), 12, "{fields:?}");
    assert_eq!(fields[8], "g", "{fields:?}");
    let taken: i64 = fields[11].parse().unwrap();
    let g = db.read(|r| r.guards.get(&2)).unwrap().unwrap();
    // the guard had no load: what it took is its load now
    assert_eq!(taken, g.load / 1000, "{fields:?} {g:?}");
    // stage 3D-2: the guard fully risen brings more than the light, so it
    // takes the light's blow: 50 462..=68 273 at the rolls, derived in
    // `a_blow_on_a_raised_guard_reports_the_push` (the same line)
    assert!((50..=68).contains(&taken), "{fields:?}");
}

/// The lung share in a caps line: `<body> <parts> <caps> <lungs_pm> <numb> <cut>`.
fn lungs_of(caps: &str, body: u32) -> i64 {
    let line = caps
        .lines()
        .skip(1)
        .find(|l| l.split(' ').next() == Some(&body.to_string()))
        .unwrap_or_else(|| panic!("{caps:?}"));
    let words: Vec<&str> = line.split(' ').collect();
    assert_eq!(words.len(), 6, "{caps:?}");
    words[3].parse().unwrap()
}

/// Stage 3C: a few lung voxels gone change no capability, yet the caps
/// frame goes out once, the clone's lung share lowered and its bits as
/// they were.
#[test]
fn a_lung_wound_alone_sends_a_caps_frame() {
    let db = spawned();
    let addr = start(db.clone());
    let mut c = Client::connect(addr);
    initial(&mut c);
    let lungs: Vec<VoxelKey> = db.read(|r| {
        r.voxels
            .iter()
            .map(|v| v.unwrap())
            .filter(|(k, v)| k.body == bodies::CLONE && v.tissue == schema::Tissue::Lung)
            .map(|(k, _)| k)
            .collect()
    });
    assert!(lungs.len() > 100, "{}", lungs.len());
    let gone = lungs.len() / 10;
    db.write(|tx| {
        for k in &lungs[..gone] {
            tx.voxels.remove(k)?;
        }
        Ok(())
    })
    .unwrap();
    let mut caps = Vec::new();
    while !c.quiet() {
        if let Frame::Text(t) = c.frame()
            && t.starts_with("caps\n")
        {
            caps.push(t);
        }
    }
    assert_eq!(caps.len(), 1, "{caps:?}");
    let want = ((lungs.len() - gone) * 1000 / lungs.len()) as i64;
    assert_eq!(
        caps[0],
        format!("caps\n1 65535 255 1000 0 0\n2 65535 255 {want} 0 0\n")
    );
}

/// Stage 3C: whole bodies report whole lungs, on connect and after a
/// reset.
#[test]
fn a_whole_body_reports_full_lungs() {
    let db = spawned();
    let addr = start(db.clone());
    let s = initial(&mut Client::connect(addr));
    assert_eq!(s.caps, FULLY_CAPABLE);
    assert_eq!((lungs_of(&s.caps, 1), lungs_of(&s.caps, 2)), (1000, 1000));
    bodies::reset(&db).unwrap();
    let s = initial(&mut Client::connect(addr));
    assert_eq!(s.caps, FULLY_CAPABLE);
}

/// The recorded charged spear thrust (`clash-lines.json`,
/// `spear-charged-into-mace-heavy`), the player holding the spear and the
/// clone its sword: it reaches the clone's lung, and the caps frame that
/// follows gives the clone a lower lung share (printed). The strike is
/// applied at roll 1000 (the socket's roll is random, and at the lowest
/// rolls this thrust stops short of the lung); its caps frame comes over
/// the socket as any commit's does.
#[test]
fn a_spear_through_a_lung_lowers_the_share() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("swap rack 3 1");
    while !a.quiet() {
        a.frame();
    }
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("client/test/fixtures/clash-lines.json");
    let text = std::fs::read_to_string(path).unwrap();
    let case = &text[text.find("\"spear-charged-into-mace-heavy\": {").unwrap()..];
    let from = case.find("\"line\": \"").unwrap() + "\"line\": \"".len();
    let line = &case[from..from + case[from..].find('"').unwrap()];
    assert!(
        line.starts_with("strike 1 spear light thrust 0 1000 "),
        "{line:.60}"
    );
    let Ok(wire::ClientMsg::Strike(req, winds)) = wire::parse(line) else {
        panic!("{line:.60}")
    };
    let s = duel::strike::apply_winded(&db, &req, &winds, wall_ms(), 1000).unwrap();
    println!("removed {}, crushed {}", s.removed, s.crushed);
    let mut caps = None;
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f
            && t.starts_with("caps\n")
        {
            caps = Some(t.clone());
        }
        caps.is_some()
    });
    let caps = caps.unwrap();
    let share = lungs_of(&caps, 2);
    println!("the clone's lung share after the thrust: {share} ({caps:?})");
    assert!(share < 1000, "{caps:?}");
    assert_eq!(lungs_of(&caps, 1), 1000);
    let (base, intact) = db
        .read(|r| -> fold3::Result<(u32, i64)> {
            let key = (bodies::CLONE, duel::anatomy::TORSO, schema::Tissue::Lung);
            Ok((
                r.baseline.get(&key)?.unwrap(),
                r.intact.get(&key)?.unwrap_or(0),
            ))
        })
        .unwrap();
    assert_eq!(share, intact * 1000 / i64::from(base));
}

/// Stage 3D-1: the player holds the dagger in its left hand beside its
/// sword in its right (written directly: no take names a hand yet). Its
/// dagger stab through the clone's forearm, the line naming the left hand
/// (` h 0`), is accepted over the socket; the same line naming the right
/// hand is refused with the label, since that hand holds the sword.
#[test]
fn a_strike_from_the_left_hand_of_two_is_accepted_over_the_socket() {
    let db = spawned();
    db.write(|tx| {
        tx.items.update(&6, |i| {
            i.at = schema::Place::Held {
                body: bodies::PLAYER,
                hand: bodies::LEFT,
            }
        })?;
        tx.holds.upsert((bodies::PLAYER, bodies::LEFT), 6)?;
        Ok(())
    })
    .unwrap();
    // the right hand holds the sword (item 1), so `h 1` below is refused
    // for holding another weapon, not for being empty
    let right = db
        .read(|r| -> fold3::Result<_> {
            let item = r.holds.get(&(bodies::PLAYER, bodies::RIGHT))?;
            Ok(match item {
                Some(i) => r.items.get(&i)?.map(|row| (i, row.weapon)),
                None => None,
            })
        })
        .unwrap();
    assert_eq!(right, Some((1, "broadsword".to_string())));
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let mid = (body_pivot(LOWER_LEFT_ARM)[1] + body_pivot(LEFT_HAND)[1]) / 2;
    let stab = row_line_as(
        &db,
        "strike 1 dagger light stab 0 0 400",
        LOWER_LEFT_ARM,
        mid,
        &clone_target(),
    );
    a.send(&format!("{stab} h 1"));
    assert_eq!(a.text(), "error\nstrike: hand 1 does not hold the dagger");
    a.send(&format!("{stab} h 0"));
    let mut struck = None;
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f
            && let Some(rest) = t.strip_prefix("struck\n")
        {
            struck = Some(rest.to_string());
        }
        struck.is_some()
    });
    let rows = db
        .read(|r| r.strikes.iter().collect::<fold3::Result<Vec<_>>>())
        .unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].1.weapon, "dagger");
}

/// Stage 3D-2, Task 4: the player's sword sweep through the clone's
/// forearm, its weapons tail naming the clone's right-hand item travelling
/// (`V`, call 7), is accepted over the socket and struck; the same line
/// naming a hand that is not 0 or 1 is refused with the label.
#[test]
fn a_strike_naming_a_travelling_weapon_is_accepted_over_the_socket() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let sweep = forearm_line(&db, 0, &clone_target());
    a.send(&format!(
        "{sweep} w 1 2 V 2 light 0 -3650 -420 1210 -9810 -2140 3320"
    ));
    assert_eq!(a.text(), "error\nstrike: a travelling hand is 0 or 1");
    a.send(&format!(
        "{sweep} w 1 2 V 1 light 0 -3650 -420 1210 -9810 -2140 3320 b 1000 1 2 1000 h 1"
    ));
    let mut struck = None;
    frames_until(&mut a, |f| {
        if let Frame::Text(t) = f
            && let Some(rest) = t.strip_prefix("struck\n")
        {
            struck = Some(rest.to_string());
        }
        struck.is_some()
    });
    let rows = db
        .read(|r| r.strikes.iter().collect::<fold3::Result<Vec<_>>>())
        .unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].1.weapon, "broadsword");
}

/// Stage 3E: a `spawn` while the clone lives is refused, labelled; once it
/// has lain dead past `spawn.delay_ms`, the line stands a new clone up
/// (fresh items, new ids, in its hands; no death row) and the dead one lies as a
/// corpse (a `pieces` line of kind 0 from the clone, at rest).
#[test]
fn a_spawn_brings_a_new_clone_after_a_kill() {
    let db = spawned();
    // (creatures, slice 1a: the new clone pinned a man, as before the mix;
    // a woman's fills are new and slower to build in a debug test)
    duel::tuning::set(&db, "spawn.pin", 1000).unwrap();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    let words: Vec<String> = Pose::rest([1500, 200, 2500], 700)
        .ints()
        .iter()
        .map(i32::to_string)
        .collect();
    let line = format!("spawn 0 4000 0 {}", words.join(" "));
    a.send(&line);
    assert_eq!(a.text(), "error\nspawn: the clone is alive");
    db.write(|tx| {
        tx.deaths.upsert(
            bodies::CLONE,
            schema::Death {
                attacker: bodies::PLAYER,
                weapon: "broadsword".into(),
                attack: "heavy".into(),
                variant: "stab".into(),
                cause: schema::Cause::Heart,
                contact: schema::Contact::Edged,
                eye: false,
                at_ms: 0,
                part: duel::schema::NO_PART,
                inner: false,
                how: 0,
            },
        )
    })
    .unwrap();
    // (the dead clone's frame first: sent before the spawn, else a death
    // written and removed before the forwarder reads it sends nothing, and
    // the loop below waits for a "death\n" that never comes)
    until_text(&mut a, "death\n2 ");
    a.send(&line);
    let (mut holds, mut death, mut corpse) = (false, false, false);
    for _ in 0..40 {
        let t = match a.frame() {
            Frame::Text(t) => t,
            Frame::Binary(_) => continue,
        };
        // (stage 3E's second piece: a random loadout, so its items' ids
        // past the seed's ten are what is checked)
        holds |= t.starts_with("holds\n1 1 1 broadsword\n")
            && t.lines().any(|l| {
                let w: Vec<&str> = l.split(' ').collect();
                w[0] == "2" && w[2].parse::<u32>().is_ok_and(|id| id > 10)
            });
        death |= t == "death\n";
        corpse |= t.starts_with("pieces\n")
            && t.lines().skip(1).any(|l| {
                let w: Vec<&str> = l.split(' ').collect();
                w[1] == "0" && w[2] == "2" && w[5] == "1"
            });
        if holds && death && corpse {
            break;
        }
    }
    assert!(holds && death && corpse, "holds {holds}, death {death}, corpse {corpse}");
}

/// Reads frames until a text frame that starts with `prefix` (others,
/// in whatever order the forwarders send them, are passed over).
fn until_text(c: &mut Client, prefix: &str) -> String {
    loop {
        if let Frame::Text(t) = c.frame()
            && t.starts_with(prefix)
        {
            return t;
        }
    }
}

/// Stats and builds, slice 2: a fresh arena has no life in progress
/// (`life 0`); the player chooses the herculean body, which is made and
/// sent (the figures frame), and the life is in progress for every page
/// that connects after, without a change to what connecting sends. Its
/// strength unlocks the Zweihänder in one hand through the real lines: a
/// take from the rack and `grip 1`. `R` makes the arena fresh again.
#[test]
fn a_chosen_body_starts_a_life_and_unlocks_a_great_weapon_in_one_hand() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("life");
    assert_eq!(until_text(&mut a, "life "), "life 0");
    a.send("choose herculean");
    let f = until_text(&mut a, "figures\n");
    assert!(f.contains("\n1 1200 11000 500 800 950 "), "{f}");
    a.send("life");
    assert_eq!(until_text(&mut a, "life "), "life 1");
    // the Zweihänder from the player's rack (item 25, place 23), then one hand
    a.send("swap rack 23 1");
    let h = until_text(&mut a, "holds\n");
    assert!(h.contains("1 0 25 zweihander\n1 1 25 zweihander\n"), "{h}");
    a.send("grip 1");
    let h = until_text(&mut a, "holds\n");
    assert!(h.contains("1 1 25 zweihander\n") && !h.contains("1 0 25 zweihander"), "{h}");
    // a page connecting now gets the usual frames, and then the figures
    let mut b = Client::connect(addr);
    initial_through_mech(&mut b);
    assert!(b.text().starts_with("figures\n1 1200 11000"));
    assert_eq!(b.text(), "grabs\n");
    b.send("life");
    assert_eq!(until_text(&mut b, "life "), "life 1");
    a.send("reset");
    a.send("life");
    assert_eq!(until_text(&mut a, "life "), "life 0");
}

/// Items as matter, slice 1: a browser that asks (`items`) gets every
/// item's voxels (frame 5, the item id where a snapshot has its body,
/// `wire::ITEM_RECORD` bytes a voxel) and the `floor` frame; one that does
/// not ask gets neither. An item's voxels go out again when they change.
#[test]
fn items_are_sent_to_a_browser_that_asks() {
    let db = spawned();
    let addr = start(db.clone());
    let mut quiet = Client::connect(addr);
    initial(&mut quiet);
    let mut a = Client::connect(addr);
    initial(&mut a);
    a.send("items");
    let want: Vec<(u32, usize)> = db
        .read(|r| duel::items::all(r))
        .unwrap()
        .into_iter()
        .map(|(id, v)| (id, v.len()))
        .collect();
    assert!(want.len() > 30, "{want:?}");
    let mut got = Vec::new();
    for _ in 0..want.len() {
        let b = a.binary();
        assert_eq!(b[0], 5);
        let n = u32_at(&b, 5) as usize;
        assert_eq!(b.len(), 9 + wire::ITEM_RECORD * n);
        got.push((u32_at(&b, 1), n));
    }
    assert_eq!(got, want);
    // (the armour stand, 6d: then each piece hanging on a stand, never worn,
    // its voxels made new: 56 on each body's stand)
    for _ in 0..112 {
        let b = a.binary();
        assert_eq!(b[0], 5);
        assert!(u32_at(&b, 1) >= duel::armour::STAND_FIRST);
        assert!(u32_at(&b, 5) > 0);
    }
    // (slice 3a-1: the worn armour after the floor's lines, none here; the
    // armour stand, 6d: then what hangs on each stand)
    // (weapon damage, slice 2: then a `worn` line for each weapon, all
    // whole here)
    let mut floor = a.text();
    while floor.starts_with("worn\n") {
        assert!(floor.ends_with(" -"), "{floor}");
        floor = a.text();
    }
    assert!(floor.starts_with("floor\narmour\nstand\n"), "{floor}");
    // (the bow, ranged slice 1: then the arrows, ten in each bow's quiver)
    assert!(floor.contains("\narrows\n0 2097154 2098052 0\n"), "{floor}"); // (inventory, slice 2: in the bow's quiver item)
    // (bodies, slice 5: and a `shed` line, no loose armour pieces here)
    assert!(floor.contains("\nshed\narrows\n"), "{floor}");
    // (firearms, slice 1: and each pistol's 45 rounds, 15 loaded and 30 spare)
    // (slice 3: the revolvers' 24 heavy rounds and the rifles' 90 each)
    // (ranged part 3, slice 5: and the longbows' 20 arrows)
    // (inventory, slice 2: and the 2 × 20 loose arrows at the racks)
    assert_eq!(floor.lines().count(), 3 + 112 + 1 + 1 + 20 + 90 + 48 + 180 + 20 + 20 + 40); // (inventory, slice 2: and the racks' 40 loose arrows)
    assert!(a.quiet());
    // a changed voxel: that item again, whole
    db.write(|tx| tx.item_voxels.update(&(1, 0), |v| v.mark = 1)).unwrap();
    let b = a.binary();
    assert_eq!((b[0], u32_at(&b, 1)), (5, 1));
    assert_eq!(u32_at(&b, 5) as usize, want.iter().find(|(id, _)| *id == 1).unwrap().1);
    // (the mark, after x, y, z, material, purpose, zone and state)
    assert_eq!(b[9 + 10], 1);
    // (weapon damage, slice 2: and its `worn` line: a mark leaves it whole)
    assert_eq!(a.text(), "worn\n1 -");
    assert!(a.quiet());
    assert!(quiet.quiet());
}

/// Hazards, slice 4: E at a mechanism, a pressure plate and a catch over
/// the socket: refusals labelled `use:`, `plate:`, `caught:`.
#[test]
fn mechanism_lines_are_labelled_when_refused() {
    let db = spawned();
    let addr = start(db.clone());
    let mut a = Client::connect(addr);
    initial(&mut a);
    for line in ["use 1 0", "use 1 999", "use", "plate 1 0 0 0", "plate 1 x", "caught 1 0 0 0"] {
        a.send(line);
        let label = line.split_whitespace().next().unwrap();
        let t = a.text();
        assert!(t.starts_with(&format!("error\n{label}: ")), "{line}: {t:?}");
    }
}
