//! Hot table lookups with the same store code the combat replay uses.
//! Pass a new directory. The driver owns and removes the temporary store.
use fold3::{DurabilityPolicy, KeyspaceId, StoreBuilder};
use std::time::Instant;

const CELLS: KeyspaceId<u64, i64> = KeyspaceId::new(3);
const N: u64 = 8192;
const PASSES: u64 = 8;

fn main() {
    let dir = std::env::args_os().nth(1).expect("path to a new save");
    std::fs::create_dir(&dir).expect("expected a new save directory");
    let db = StoreBuilder::new(DurabilityPolicy::RELAXED)
        .dir(dir)
        .keyspace(CELLS)
        .build()
        .unwrap();
    let mut tx = db.begin().unwrap();
    let mut cells = tx.keyspace(CELLS);
    for i in 0..N {
        cells.set(2 * i, Some(i as i64)).unwrap();
    }
    assert_eq!(db.finish(tx).unwrap(), Some(1));
    assert_eq!(db.checkpoint().unwrap(), Some(1));
    let view = db.snapshot();
    // Check every existing key and every gap, bringing all blocks into cache.
    for k in 0..2 * N {
        let want = (k % 2 == 0).then_some((k / 2) as i64);
        assert_eq!(view.get(CELLS, &k).unwrap().as_deref(), want.as_ref());
    }
    for (name, stride, gap) in [
        ("ascending", 1, 0),
        ("scattered", 3571, 0),
        ("miss", 3571, 1),
    ] {
        let mut sum = 0;
        let start = Instant::now();
        for i in 0..N * PASSES {
            let k = 2 * (i * stride % N) + gap;
            if let Some(v) = view.get(CELLS, &k).unwrap() {
                sum += *v;
            }
        }
        let elapsed = start.elapsed().as_nanos();
        let expected = if gap == 0 {
            PASSES * N * (N - 1) / 2
        } else {
            0
        };
        assert_eq!(sum, expected as i64);
        println!("{name},{elapsed},{}", db.stats().cache_bytes);
    }
}
