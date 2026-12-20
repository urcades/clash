use super::*;
use crate::schema::{Kind, PieceRow};
use kit::ws::{Frame, encode};
use std::sync::mpsc::channel;

fn piece(n: i32) -> PieceRow {
    PieceRow {
        kind: Kind::Piece,
        origin: 1,
        born_ms: 1_000_000,
        item: String::new(),
        frozen: (0..crate::pose::POSE_INTS)
            .map(|i| i as i32 * 17 - n)
            .collect(),
        vel: [n, -1234, i32::MIN, i32::MAX, 0, 0],
        at: [44, -1, 2, 3, 4, 5, 10000],
        rested: n % 2 == 0,
    }
}

#[test]
fn pieces_match_full_reads_through_a_late_snapshot_reuse_and_reset() {
    let db = crate::schema::memory();
    let sub = db.read(|r| r.pieces.subscribe());
    db.write(|tx| tx.pieces.upsert(9999, piece(2))).unwrap();
    db.write(|tx| tx.pieces.upsert(9999, piece(3))).unwrap();
    let mut state = PieceState {
        epoch: db.snapshot().epoch(),
        lines: db.read(pieces_read).unwrap(),
    };
    let original = state.lines.clone();
    // Both edits arrived before the initial snapshot. Replaying the older
    // one would resurrect a stale row.
    for _ in 0..2 {
        let c = sub.try_recv().unwrap().unwrap();
        assert!(!state.apply(c.epoch, &c.changes));
        assert_eq!(state.lines, original);
    }
    db.write(|tx| {
        tx.pieces.upsert(
            10000,
            PieceRow {
                kind: Kind::Item,
                item: "sword".into(),
                frozen: vec![],
                ..piece(4)
            },
        )
    })
    .unwrap();
    let c = sub.try_recv().unwrap().unwrap();
    assert!(state.apply(c.epoch, &c.changes));
    assert!(Arc::ptr_eq(&original["9999"], &state.lines["9999"]));
    assert_eq!(state.lines, db.read(pieces_read).unwrap());
    assert_eq!(
        state.lines["10000"].as_ref(),
        "10000 2 1 1000000 sword 1 44 -1 2 3 4 5 10000 4 -1234 -2147483648 2147483647 0 0 0"
    );
    assert!(
        s::pieces_delta(&Lines::new(), &state.lines)
            .unwrap()
            .starts_with("pieces~\n10000 ")
    );
    let previous = state.lines.clone();
    db.write(|tx| tx.pieces.remove(&9999)).unwrap();
    db.write(|tx| tx.pieces.upsert(9999, piece(8))).unwrap();
    db.write(|tx| tx.pieces.remove(&10000)).unwrap();
    for _ in 0..3 {
        let c = sub.try_recv().unwrap().unwrap();
        assert!(state.apply(c.epoch, &c.changes));
    }
    let full = db.read(pieces_read).unwrap();
    assert_eq!(state.lines, full);
    assert_eq!(
        s::pieces_delta(&previous, &state.lines),
        s::pieces_delta(&previous, &full)
    );
    db.write(|tx| tx.pieces.remove(&9999)).unwrap();
    let c = sub.try_recv().unwrap().unwrap();
    assert!(state.apply(c.epoch, &c.changes));
    assert!(state.lines.is_empty());
    assert_eq!(
        s::pieces_delta(&full, &state.lines).as_deref(),
        Some("pieces~\n-9999\n")
    );
}

#[test]
fn pieces_queued_during_join_only_reach_older_pages() {
    let db = Arc::new(crate::schema::memory());
    let sub = db.read(|r| r.pieces.subscribe());
    let feed = Feed::new("pieces", pieces_read, s::pieces_delta);
    let (a, first) = channel();
    let (b, later) = channel();
    feed.pend(1, &Outbox::test(a));
    feed.pend(2, &Outbox::test(b));
    feed.start(1, db.snapshot().epoch(), Lines::new());
    db.write(|tx| tx.pieces.upsert(1000, piece(1))).unwrap();
    db.write(|tx| tx.pieces.upsert(1000, piece(2))).unwrap();
    // More than a drain of changes already covered by the seed, including
    // deleting and reusing the same ID while a listener is pending.
    for i in 3..80 {
        db.write(|tx| tx.pieces.upsert(1000, piece(i))).unwrap();
    }
    db.write(|tx| tx.pieces.remove(&1000)).unwrap();
    db.write(|tx| tx.pieces.upsert(1000, piece(2))).unwrap();
    let joined = db.snapshot().epoch();
    let full = db.read(pieces_read).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    feed.clone()
        .run_pieces(sub, Arc::downgrade(&db), stop.clone());
    let wait = Duration::from_secs(5);
    assert_eq!(
        first.recv_timeout(wait).unwrap(),
        encode(&Frame::Text(s::pieces_delta(&Lines::new(), &full).unwrap()))
    );
    feed.start(2, joined, full.clone());
    db.write(|tx| tx.pieces.upsert(1000, piece(3))).unwrap();
    let frame = encode(&Frame::Text(
        s::pieces_delta(&full, &db.read(pieces_read).unwrap()).unwrap(),
    ));
    assert_eq!(first.recv_timeout(wait).unwrap(), frame);
    assert_eq!(later.recv_timeout(wait).unwrap(), frame);
    stop.store(true, Ordering::Relaxed);
}

#[test]
#[ignore = "release comparison of full and incremental piece projection"]
fn piece_projection_cost() {
    for (count, dirty, steps) in [
        (4, 1, 200),
        (64, 1, 200),
        (512, 1, 80),
        (512, 32, 80),
        (512, 512, 40),
    ] {
        let db = crate::schema::memory();
        db.write(|tx| {
            tx.pieces
                .extend((0..count).map(|i| (1000 + i, piece(i as i32))))
        })
        .unwrap();
        let sub = db.read(|r| r.pieces.subscribe());
        let mut state = PieceState {
            epoch: db.snapshot().epoch(),
            lines: db.read(pieces_read).unwrap(),
        };
        let mut previous = state.lines.clone();
        let mut samples = Vec::new();
        for trial in 0..=steps {
            db.write(|tx| {
                tx.pieces.extend((0..dirty).map(|i| {
                    (
                        1000 + (trial + i) % count,
                        piece(((trial + 1) * count + i) as i32),
                    )
                }))
            })
            .unwrap();
            let mut costs = [0; 2];
            let mut outputs = [None, None];
            for j in 0..2 {
                let mode = ((trial + j) % 2) as usize;
                let start = Instant::now();
                let next = if mode == 0 {
                    db.read(pieces_read).unwrap()
                } else {
                    let c = sub.try_recv().unwrap().unwrap();
                    assert_eq!(c.changes.len(), dirty as usize);
                    assert!(state.apply(c.epoch, &c.changes));
                    state.lines.clone()
                };
                outputs[mode] = Some((s::pieces_delta(&previous, &next), next));
                costs[mode] = start.elapsed().as_nanos();
            }
            assert_eq!(outputs[0], outputs[1]);
            previous = outputs[0].take().unwrap().1;
            if trial > 0 {
                samples.push(costs);
            }
        }
        for (index, [full, delta]) in samples.iter().enumerate() {
            println!("piece_cost {count},{dirty},{index},{full},{delta}");
        }
    }
}
