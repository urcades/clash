//! Test the bot as a standalone client, with its own host and symbol table.
use clash_bots::{Host, rng, net::{Floor, Msg, decode_binary}};

const ITEM_RECORD: usize = 15;
// Hosts in one process share the core's symbol table.
static HOST: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn frame(kind: u8, count: u8) -> Vec<u8> {
    vec![kind, 12, 0, 0, 0, count, 0, 0, 0]
}

#[test]
fn visual_frames_leave_the_one_time_life_handshake_intact() {
    let _host = HOST.lock().unwrap();
    let mut host = Host::new(true, Box::new(rng::Live::new(1)));
    host.opened(0.);
    host.text(1., "pieces\n");
    host.text(2., "pieces~\n-1001\n");
    host.binary(3., &[3, 0, 0, 0, 0]);
    host.text(4., "pieces\n");
    assert!(host.world.pieces_connected);
    assert_eq!(host.take_lines(), ["life"]);
}

#[test]
fn columnar_frames_use_the_same_body_and_item_records() {
    for (kind, width) in [(1, 7), (2, 7), (5, ITEM_RECORD)] {
        let mut plain = frame(kind, 3);
        let mut packed = frame(kind | 128, 3);
        let rows: Vec<_> = (0..3 * width).map(|i| 255 - i as u8).collect();
        plain.extend_from_slice(&rows);
        for i in 0..width {
            packed.extend(rows.iter().skip(i).step_by(width));
        }
        assert!(decode_binary(&plain).is_some());
        assert_eq!(decode_binary(&plain), decode_binary(&packed));
        packed.pop();
        assert!(decode_binary(&packed).is_none());
    }
}

#[test]
fn armour_patches_preserve_key_order_and_reject_stale_or_missing_keys() {
    let _host = HOST.lock().unwrap();
    let mut host = Host::new(true, Box::new(rng::Live::new(1)));
    host.opened(0.);
    let mut snapshot = frame(136, 3);
    snapshot.extend(20u64.to_le_bytes());
    for col in 0..ITEM_RECORD {
        snapshot.extend(if col == 6 { [3, 7, 2] } else { [0; 3] });
    }
    snapshot.extend([1, 2, 3, 0, 0, 1]); // keys 1, 3, 261
    host.binary(1., &snapshot);
    assert_eq!(host.world.cells[&12], [3, 7, 2]);

    let mut patch = frame(9, 2);
    patch.extend(20u64.to_le_bytes());
    patch.extend(21u64.to_le_bytes());
    patch.extend([1, 0, 0, 5, 1, 1]);
    patch.extend([255, 255, 4, 0, 9, 0, 6, 0, 0, 0, 0, 0, 0, 0, 2]);
    for n in 0..patch.len() {
        assert!(decode_binary(&patch[..n]).is_none());
    }
    host.binary(2., &patch);
    assert_eq!(host.world.cells[&12], [7, 6]);
    assert_eq!(host.world.item_cells[&12][1], (2, -1, 4, 9, 6));
    // First key exists, second does not. No partial application.
    let mut next = frame(9, 2);
    next.extend(21u64.to_le_bytes());
    next.extend(22u64.to_le_bytes());
    next.extend([3, 0, 0, 4, 0, 0]);
    host.binary(3., &next);
    host.binary(4., &patch);
    assert_eq!(host.world.cells[&12], [7, 6]);
    assert_eq!(host.take_lines(), ["items"]);

    // The same item ID can come back as an ordinary, unkeyed piece.
    host.world.heard(5., Msg::Floor(Floor::default()));
    let mut plain = frame(5, 1);
    plain.extend([0; ITEM_RECORD]);
    host.binary(6., &plain);
    host.binary(7., &patch);
    assert_eq!(host.world.cells[&12], [0]);
    assert_eq!(host.take_lines(), ["items"]);
}

#[test]
fn ammo_edits_follow_the_floor_and_only_retire_the_affected_flights() {
    use clash_bots::{net::Arrow, page::world::Flying};
    let _host = HOST.lock().unwrap();
    let mut host = Host::new(true, Box::new(rng::Live::new(1)));
    host.opened(0.);
    host.text(1., "floor\n6 42\narmour\n4 17 2 3\narrows\n0 10 7 0\n0 11 7 1\n0 12 7 2\n0 13 7 3\n");
    for id in [10, 11, 12, 13] {
        host.world.flying.insert(id, Flying { by: 4, round: true, ..Default::default() });
    }
    // 11 was spent before a confirmation. 12's quiver update predates
    // the local shot. 13 missed this delta. 15 belongs to a different host.
    host.text(2., "arrows~\narrows\n1 10 4\n-1 11\n0 12 7 2\n1 15 2\n");
    assert!(host.world.flying[&10].confirmed);
    assert!(!host.world.flying[&12].confirmed);
    assert_eq!(host.world.flying.keys().copied().collect::<Vec<_>>(), [10, 12, 13]);
    assert!(!host.world.arrows.contains_key(&11));
    assert_eq!(host.world.arrows[&15], Arrow::Flying { by: 2 });
    assert_eq!(host.world.arrows[&13], Arrow::Quiver { bow: 7, slot: 3 });
    assert_eq!(host.world.armour[&4][0].item, 17);
    assert_eq!(host.world.floor_items[&6], 42);

    // A reload returns 10 to its quiver. 12 lodged without a flying
    // update. A later full floor replaces the projection of 13 and 15.
    host.text(3., "arrows~\narrows\n0 10 7 0\n3 12 6 1 0 0 0 0 0 1000\n1 13 4\n");
    assert_eq!(host.world.flying.keys().copied().collect::<Vec<_>>(), [13]);
    assert!(host.world.flying[&13].confirmed);
    assert!(matches!(host.world.arrows[&12], Arrow::Lodged { body: 6, .. }));
    host.text(4., "floor\narrows\n0 10 7 0\n");
    assert!(host.world.flying.is_empty());
    assert_eq!(host.world.arrows.len(), 1);
    assert_eq!(host.world.arrows[&10], Arrow::Quiver { bow: 7, slot: 0 });
    assert!(host.world.floor_items.is_empty());
    assert!(host.world.armour.is_empty());
    assert!(host.take_lines().is_empty());
}
