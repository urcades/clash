//! Exercise the handoff between real Fold3 writes. Observe each store through
//! its own feeds, since the audiovisual burst queue is shared across matches.
use super::*;
use crate::bodies::{CLONE, LEFT, PLAYER};
use crate::strike::FragmentBatch;
use crate::{armour, arms, gun, place, schema};
use fold3::schema::{Change, Id, Subscription};

const NEIGHBOUR: BodyId = CLONE + 1;
const NOW: u64 = 1_000_001;
const AT: [i32; 3] = [70_130, 3940, 8805];

// Four nested detonations on Yard. The first carrier dies after the
// second burst, and the neighbour after the third.
fn yard() -> Db<Arena> {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    bodies::spawn(&db, NEIGHBOUR, "nearby").unwrap();
    db.write(|tx| {
        for (body, x) in [(CLONE, 70_000), (NEIGHBOUR, 70_500)] {
            armour::set_suit(tx, body, armour::whole(armour::POWER))?;
            stock(tx, body, 2)?;
            tx.stance.upsert(
                body,
                schema::Stance { pos_mm: [x, 3000, 8900], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: bodies::STANDING },
            )?;
        }
        Ok(())
    })
    .unwrap();
    db
}

fn capture(db: &Db<Arena>, id: ItemId) -> Trigger {
    db.read(|r| Trigger::capture(r, (id, AT))).unwrap().unwrap()
}

type Edits<K, V> = Vec<(u64, Vec<(K, Change<V>)>)>;

fn drain<K: 'static, V: 'static>(feed: Subscription<(K, Change<V>)>) -> Edits<K, V> {
    std::iter::from_fn(|| feed.try_recv().unwrap()).map(|c| (c.epoch, c.changes)).collect()
}

#[derive(PartialEq)]
struct History {
    items: Edits<ItemId, ItemRow>,
    terrain: Edits<u32, schema::BlockState>,
    strikes: Edits<Id<schema::Strike>, schema::Strike>,
    deaths: Edits<BodyId, schema::Death>,
    wounds: Edits<(BodyId, u32), schema::Wound>,
    voxels: Edits<schema::VoxelKey, schema::VoxelRow>,
    armour: Edits<(ItemId, u16), schema::ItemVoxel>,
    pieces: Edits<BodyId, schema::PieceRow>,
}

fn observe(db: &Db<Arena>) -> impl FnOnce() -> History {
    db.read(|r| {
        let items = r.items.subscribe();
        let terrain = r.place_changes.subscribe();
        let strikes = r.strikes.subscribe();
        let deaths = r.deaths.subscribe();
        let wounds = r.wounds.subscribe();
        let voxels = r.voxels.subscribe();
        let armour = r.item_voxels.subscribe();
        let pieces = r.pieces.subscribe();
        move || History {
            items: drain(items),
            terrain: drain(terrain),
            strikes: drain(strikes),
            deaths: drain(deaths),
            wounds: drain(wounds),
            voxels: drain(voxels),
            armour: drain(armour),
            pieces: drain(pieces),
        }
    })
}

fn consumed(items: &Edits<ItemId, ItemRow>) -> Vec<(u64, ItemId)> {
    let mut ids = Vec::new();
    for (epoch, edits) in items {
        for (id, edit) in edits {
            if let Change::Delete(row) = edit
                && row.weapon == FRAG
            {
                ids.push((*epoch, *id));
            }
        }
    }
    ids
}

#[test]
fn empty_turns_match_synchronous_commits_for_both_observers() {
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let original = yard();
    let baseline = observe(&original);
    set_off(&original, ITEMS_FIRST, AT, NOW).unwrap();
    let expected = baseline();

    let db = yard();
    let first = observe(&db);
    let second = observe(&db);
    let mut boundaries = Vec::new();
    {
        let mut before = |id| boundaries.push((db.snapshot().epoch(), id));
        let mut batch = FragmentBatch::scheduled(&db, &mut before);
        chain(&db, Some(&mut batch), vec![capture(&db, ITEMS_FIRST)], NOW);
    }
    let actual = first();
    assert!(actual == second(), "observers received different deltas");
    assert!(actual == expected, "an empty turn changed a commit or its epoch");
    assert_eq!(db.snapshot().epoch(), original.snapshot().epoch());
    assert_eq!(actual.deaths.len(), 2);
    assert!(!actual.wounds.is_empty() && !actual.pieces.is_empty());

    let bursts = consumed(&actual.items);
    assert_eq!(bursts.iter().map(|&(_, id)| id).collect::<Vec<_>>(), [0, 1, 3, 2].map(|i| ITEMS_FIRST + i));
    // Never stop before the root, between two fighters, or for a stale
    // duplicate. Every turn immediately precedes consumption of its item.
    assert_eq!(boundaries, bursts[1..].iter().map(|&(epoch, id)| (epoch - 1, id)).collect::<Vec<_>>());
}

fn pistol(db: &Db<Arena>, body: BodyId) -> ItemId {
    db.write(|tx| {
        let id = gun::arm(tx, body, gun::PISTOL, LEFT)?;
        tx.holds.upsert((body, LEFT), id)?;
        Ok(id)
    })
    .unwrap()
}

#[test]
fn both_observers_see_the_admitted_round_before_the_child_explodes() {
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let db = yard();
    let round = pistol(&db, PLAYER) + 1;
    let mut queued =
        Some(gun::Fire { body: PLAYER, round, from: [60_281, 4250, 40_278], dir: [0, 0, -1000], body_mm_s: [0; 3], charged: false });
    let first = observe(&db);
    let second = observe(&db);
    {
        let mut before = |next| {
            if let Some(fire) = queued.take() {
                assert_eq!(next, ITEMS_FIRST + 1);
                gun::fire(&db, &fire, NOW + 1).unwrap();
            }
        };
        let mut batch = FragmentBatch::scheduled(&db, &mut before);
        chain(&db, Some(&mut batch), vec![capture(&db, ITEMS_FIRST)], NOW);
    }
    let history = first();
    assert!(history == second());
    let bursts = consumed(&history.items);
    assert_eq!(bursts.len(), 4);
    let fired: Vec<_> = history
        .items
        .iter()
        .filter_map(|(epoch, changes)| {
            changes
                .iter()
                .any(|(id, edit)| *id == round && edit.after().is_some_and(|r| r.at == Place::Flying { by: PLAYER }))
                .then_some(*epoch)
        })
        .collect();
    assert_eq!(fired, [bursts[1].0 - 1]);
    assert!(bursts[0].0 < fired[0]);
}

#[test]
fn death_refuses_a_queued_trigger_and_losing_a_reader_does_not_stop_the_chain() {
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let db = yard();
    let pistol = pistol(&db, CLONE);
    let shot = |round| gun::Fire { body: CLONE, round, from: [70_000, 4250, 8900], dir: [0, 0, -1000], body_mm_s: [0; 3], charged: false };
    gun::fire(&db, &shot(pistol + 1), NOW - 500).unwrap();

    let remaining = observe(&db);
    let mut leaving = Some(db.read(|r| r.deaths.subscribe()));
    let mut at_death = None;
    {
        let mut before = |_| {
            if at_death.is_some() || !db.read(|r| r.deaths.contains(&CLONE)).unwrap() {
                return;
            }
            let death = leaving.take().unwrap().try_recv().unwrap().unwrap();
            assert_eq!(death.changes[0].0, CLONE);
            at_death = Some(death.epoch);
            let epoch = db.snapshot().epoch();
            let why = gun::fire(&db, &shot(pistol + 2), NOW + 1).unwrap_err();
            assert!(why.contains("dead") || why == "not holding a gun", "unexpected refusal: {why}");
            assert_eq!(db.snapshot().epoch(), epoch);
        };
        let mut batch = FragmentBatch::scheduled(&db, &mut before);
        chain(&db, Some(&mut batch), vec![capture(&db, ITEMS_FIRST)], NOW);
    }
    let history = remaining();
    let death = at_death.expect("the shooter's death was visible before a child burst");
    let bursts = consumed(&history.items);
    assert_eq!(bursts.len(), 4);
    assert!(bursts[1].0 < death && death < bursts[2].0);
    assert_eq!(history.deaths.len(), 2);
    assert_eq!(history.deaths[0].0, death);
    assert_eq!(history.deaths[1].1[0].0, NEIGHBOUR);
    assert!(history.deaths[1].0 > death);
}

#[test]
fn restock_after_admission_cannot_transfer_a_trigger_to_the_next_life() {
    let _yard = place::Here::set(place::index_of("yard").unwrap());
    let db = schema::memory();
    arms::seed(&db).unwrap();
    let life = |life_ms| schema::DmSeat { who: "target".into(), life_ms, ..Default::default() };
    // Stock the target first so restocking can reuse the exact deleted ID.
    // No nearby bodies: only the explicitly queued sibling attacks matter.
    db.write(|tx| {
        tx.dm_seats.upsert(CLONE, life(NOW - 10))?;
        stock(tx, CLONE, 1)?;
        stock(tx, PLAYER, 2)
    })
    .unwrap();
    let restocked = ITEMS_FIRST;
    let root = ITEMS_FIRST + 1;
    let last = ITEMS_FIRST + 2;
    let contacts = [root, root, restocked, last].into_iter().map(|id| capture(&db, id)).collect();
    let mut offered = Vec::new();
    {
        let mut before = |id| {
            offered.push(id);
            assert_eq!(id, restocked, "an already consumed grenade must not offer a turn");
            db.write(|tx| stock(tx, CLONE, 0)).unwrap();
            db.write(|tx| {
                tx.dm_seats.upsert(CLONE, life(NOW + 1))?;
                stock(tx, CLONE, 1)
            })
            .unwrap();
            assert_eq!(db.read(|r| worn(r, CLONE)).unwrap(), [(FIRST, restocked)]);
        };
        let mut batch = FragmentBatch::scheduled(&db, &mut before);
        chain(&db, Some(&mut batch), contacts, NOW);
    }
    // The skipped contact didn't consume anything and can't admit another
    // round. The final valid sibling still goes off.
    assert_eq!(offered, [restocked]);
    assert_eq!(db.read(|r| worn(r, CLONE)).unwrap(), [(FIRST, restocked)]);
    assert!(db.read(|r| worn(r, PLAYER)).unwrap().is_empty());
}
