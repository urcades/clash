//! Test the bot as a standalone client, with its own host and symbol table.
use clash_bots::{Host, rng, net::{Floor, Msg, decode_binary}};

const ITEM_RECORD: usize = 15;

fn frame(kind: u8, count: u8) -> Vec<u8> {
    vec![kind, 12, 0, 0, 0, count, 0, 0, 0]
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
