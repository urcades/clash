//! Isolate the cost of table feeds from rendering, strikes and networking.
//! Compile against the Fold3 library used by each release. All measurements
//! include the complete transaction and the derived count and sum.
use fold3::{Db, DurabilityPolicy, KeyspaceId, OpDag, StoreBuilder, Sum, ops::Flatten};
use std::time::Instant;

const TABLES: usize = 68;
const TOTALS: KeyspaceId<u8, (i64, i64)> = KeyspaceId::new(100);
const WRITES: i64 = 1_000;

fn table(i: usize) -> KeyspaceId<u8, i64> {
    KeyspaceId::new(1 + i as u64)
}

fn run(changed: usize, consumers: usize) {
    let mut graph = OpDag::new();
    let mut inputs = Vec::new();
    for i in 0..TABLES {
        let source = graph.table(table(i));
        if i < consumers {
            inputs.push(graph.unary(source, Flatten::default()));
        }
    }
    graph.nary(&inputs, Sum::new(TOTALS));
    let db = Db::open(StoreBuilder::new(DurabilityPolicy::NONE), graph).unwrap();
    let commit = |value| {
        db.write(|tx| {
            for i in 0..changed {
                tx.table(table(i)).set(1, Some(value))?;
            }
            Ok(())
        })
        .unwrap();
    };
    for value in -50..0 {
        commit(value);
    }
    let start = Instant::now();
    for value in 1..=WRITES {
        commit(value);
    }
    let ns = start.elapsed().as_nanos() / WRITES as u128;
    let snapshot = db.snapshot();
    let count = changed.min(consumers) as i64;
    assert_eq!(
        snapshot.get(TOTALS, &1).unwrap().as_deref(),
        Some(&(count, count * WRITES))
    );
    for i in 0..TABLES {
        assert_eq!(
            snapshot.get(table(i), &1).unwrap().as_deref(),
            (i < changed).then_some(&WRITES)
        );
    }
    println!("{changed},{consumers},{ns}");
}

fn main() {
    for changed in [1, 8, TABLES] {
        run(changed, 4);
    }
    run(TABLES, TABLES);
}
