//! A rifle round clips the first slot. Fragment 16 of that grenade hits
//! the other slot, so the inner pressure strike must precede fragment 17.
use super::input::Inbox;
use crate::bodies::{self, CLONE, PLAYER, RIGHT};
use crate::pose::Pose;
use crate::schema::{self, Arena, ItemRow, Loosed, Place, Stance};
use crate::strike::{self, Placement, Request, Sample, Target, Winds};
use crate::{anatomy, armour, arms, grenade, gun, items, place, rig, shot, wire};
use fold3::schema::{Db, Subscription};
use kit::ws::Message;
use std::cell::OnceCell;
use std::sync::{Arc, OnceLock};

const ROUND: u32 = gun::KIT_FIRST + 1;
const NEXT: u32 = gun::FIRST + 2;
const SPEED: i32 = 850_000;
const NOW: u64 = 1_000_001;

fn fixture(shooter_in_blast: bool) -> (Db<Arena>, Request) {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    bodies::put_back_clone_shield(&db).unwrap();
    arms::seed(&db).unwrap();
    let pose = Pose::rest([0, 0, 3000], 0);
    let m = rig::matrices(&pose)[rig::bone_of(anatomy::HIPS, 0)];
    let [x, y, z] = grenade::SLOT_MM[0].map(|v| v as f32);
    let at = [0, 1, 2].map(|i| m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]);
    let stance = |pos_mm| Stance {
        pos_mm,
        yaw_mrad: 0,
        pitch_mrad: 0,
        roll_mrad: 0,
        posture: 0,
    };
    db.write(|tx| {
        armour::set_suit(tx, CLONE, armour::whole(armour::POWER))?;
        grenade::stock(tx, CLONE, 2)?;
        tx.stance.upsert(CLONE, stance(pose.pos_mm))?;
        // Start after flight. The shooter's next round is loaded in a pistol.
        bodies::move_item(tx, 1, Place::Rack(0))?;
        bodies::move_item(
            tx,
            gun::FIRST,
            Place::Held {
                body: PLAYER,
                hand: RIGHT,
            },
        )?;
        if shooter_in_blast {
            // Put the shooter's chest at the blast centre. The original
            // rifle claim still names only the target.
            tx.stance.upsert(
                PLAYER,
                stance([at[0] as i32, at[1] as i32 - 1200, at[2] as i32]),
            )?;
        }
        tx.items.upsert(
            ROUND,
            ItemRow {
                weapon: gun::RIFLE_ROUND.into(),
                home: -1,
                at: Place::Flying { by: PLAYER },
            },
        )?;
        items::restore(tx, ROUND, gun::RIFLE_ROUND)?;
        tx.loosed.upsert(
            ROUND,
            Loosed {
                by: PLAYER,
                at_ms: NOW - 12,
                speed_mm_s: SPEED,
                from: [at[0] as i32, at[1] as i32, at[2] as i32 - 10_200],
                vel: [0, 0, SPEED],
            },
        )
    })
    .unwrap();
    let path = (-4..=4)
        .map(|i| {
            let z = at[2] + i as f32 * 100.0;
            Sample {
                base: [at[0], at[1], z - 15.0],
                tip: [at[0], at[1], z],
            }
        })
        .collect();
    let req = Request {
        attacker: PLAYER,
        weapon: gun::RIFLE_ROUND.into(),
        attack: shot::ATTACK.into(),
        variant: shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms: 1,
        path,
        targets: vec![Target {
            body: CLONE,
            at: Placement::Posed(pose),
        }],
        weapons: vec![],
        hand: None,
    };
    (db, req)
}

fn commits<T: 'static>(sub: Subscription<T>) -> Vec<(u64, Vec<T>)> {
    std::iter::from_fn(|| sub.try_recv().unwrap().map(|c| (c.epoch, c.changes))).collect()
}

// Queue the next trigger from a store hook so its position in the chain
// is independent of scheduling. The reader goes away on that very commit.
fn disconnect_on(db: &Db<Arena>, epoch: u64) -> (Inbox<'_>, Arc<OnceLock<u64>>) {
    let (sender, inbox) = Inbox::channel();
    let mut reader = Some(sender);
    let closed = Arc::new(OnceLock::new());
    let mark = closed.clone();
    db.raw().on_commit(move |snap| {
        if snap.epoch() == epoch {
            let sender = reader.take().unwrap();
            sender.text(&format!("fire {PLAYER} {NEXT} 0 1500 5000 0 0 -1000 0 0 0"));
            drop(sender);
            mark.set(epoch).unwrap();
        }
    });
    (inbox, closed)
}

fn fire_queued(db: &Db<Arena>, inbox: &mut Inbox) -> Result<i32, String> {
    let packet = inbox.next(true, false).expect("trigger before EOF");
    let Message::Text(line) = packet.message else {
        panic!("expected text")
    };
    let parsed = packet.decoded.map_or_else(|| wire::parse(&line), |p| *p);
    let wire::ClientMsg::Fire(fire) = parsed.unwrap() else {
        panic!("expected fire")
    };
    assert_eq!(fire.round, NEXT);
    assert!(inbox.next(true, false).is_none());
    gun::fire(db, &fire, NOW + 90)
}

#[test]
fn nested_chain_survives_mid_fragment_disconnect_with_the_same_commit_stream() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let replay = |worker: bool| {
        let (db, req) = fixture(false);
        let (strikes, wounds, deaths, pieces, items, blood) = db.read(|r| {
            (
                r.strikes.subscribe(),
                r.wounds.subscribe(),
                r.deaths.subscribe(),
                r.pieces.subscribe(),
                r.items.subscribe(),
                r.blood.subscribe(),
            )
        });
        let (mut inbox, closed) = disconnect_on(&db, db.snapshot().epoch() + 5);
        let replied = OnceCell::new();
        let reply = |hit: &strike::Struck| {
            assert_eq!(db.read(|r| grenade::worn(r, CLONE)).unwrap().len(), 2);
            replied
                .set((db.snapshot().epoch(), wire::shot(ROUND, hit)))
                .expect("one reply");
        };
        let winds = Winds::full();
        let hit = if worker {
            strike::apply_shot_ordered(
                &db,
                ROUND,
                &req,
                &winds,
                NOW,
                Some(&reply),
                Some(&mut |list| {
                    assert!(replied.get().is_some());
                    assert_eq!(list.len(), 1, "only one direct detonation");
                    inbox.during_chain(|| grenade::chain(&db, None, list, NOW));
                }),
                None,
            )
        } else {
            strike::apply_shot_with_reply(&db, ROUND, &req, &winds, NOW, Some(&reply))
        }
        .unwrap();
        let reply = replied.into_inner().unwrap();
        assert_eq!(reply.1, wire::shot(ROUND, &hit));
        let hits = commits(strikes);
        let weapons: Vec<_> = hits
            .iter()
            .flat_map(|(epoch, changes)| {
                changes.iter().filter_map(move |(_, change)| {
                    change.after().map(|s| (*epoch, s.weapon.as_str()))
                })
            })
            .collect();
        assert_eq!(weapons.len(), 123);
        assert_eq!(weapons[0], (reply.0, gun::RIFLE_ROUND));
        for (i, &(_, weapon)) in weapons.iter().enumerate().skip(1) {
            assert_eq!(
                weapon,
                if i == 77 || i == 122 {
                    strike::FALL
                } else {
                    grenade::FRAG_ROUND
                }
            );
        }
        let disconnect = *closed.get().expect("the reader went away");
        assert!((weapons[1].0..weapons[77].0).contains(&disconnect));
        assert!(db.read(|r| grenade::worn(r, CLONE)).unwrap().is_empty());
        let end = db.snapshot().epoch();
        assert_eq!(fire_queued(&db, &mut inbox), Ok(360_000));
        assert!(db.snapshot().epoch() > end);
        let final_rows = db.read(|r| {
            (
                r.voxels.iter().map(Result::unwrap).collect::<Vec<_>>(),
                r.item_voxels.iter().map(Result::unwrap).collect::<Vec<_>>(),
                r.loosed.iter().map(Result::unwrap).collect::<Vec<_>>(),
            )
        });
        let events = (
            reply,
            hits,
            commits(wounds),
            commits(deaths),
            commits(pieces),
            commits(items),
            commits(blood),
        );
        (events, final_rows)
    };
    let (inline, expected) = replay(false);
    let (offloaded, actual) = replay(true);
    assert_eq!(inline, offloaded);
    // Avoid dumping both entire voxel grids on failure.
    assert!(
        actual == expected,
        "different final voxel or projectile state"
    );
}

#[test]
fn shooter_dies_during_chain_and_queued_fire_cannot_spend_a_round() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let (db, req) = fixture(true);
    let deaths = db.read(|r| r.deaths.subscribe());
    let strikes = db.read(|r| r.strikes.subscribe());
    // After the primary hit and removal of the first grenade, before its fragments.
    let (mut inbox, queued) = disconnect_on(&db, db.snapshot().epoch() + 2);
    strike::apply_shot_ordered(
        &db,
        ROUND,
        &req,
        &Winds::full(),
        NOW,
        None,
        Some(&mut |list| {
            assert!(db.read(|r| r.deaths.get(&PLAYER)).unwrap().is_none());
            inbox.during_chain(|| grenade::chain(&db, None, list, NOW));
        }),
        None,
    )
    .unwrap();
    let death = commits(deaths)
        .into_iter()
        .find(|(_, changes)| {
            changes
                .iter()
                .any(|(b, change)| *b == PLAYER && change.after().is_some())
        })
        .expect("the shooter's death")
        .0;
    assert!(*queued.get().unwrap() < death);
    assert!(
        commits(strikes)
            .iter()
            .any(|(epoch, changes)| *epoch > death && !changes.is_empty())
    );
    let before = db.snapshot().epoch();
    let why = fire_queued(&db, &mut inbox).unwrap_err();
    assert!(
        why == "not holding a gun" || why == format!("body {PLAYER} is dead"),
        "{why}"
    );
    assert_eq!(before, db.snapshot().epoch());
    assert!(db.read(|r| r.loosed.get(&NEXT)).unwrap().is_none());
}

// Fill the bounded channel, then make the worker send one more message.
// It cannot finish until the session consumes an input during the chain.
// No sleeps, polling or assumptions about relative thread speed.
#[test]
fn dispatches_during_the_chain_without_publishing_stale_poses() {
    let (sender, mut inbox) = Inbox::channel();
    let fire = format!("fire {PLAYER} {NEXT} 0 1500 5000 0 0 -1000 0 0 0");
    let t = std::time::Instant::now();
    sender.text(&fire);
    sender.text("shot invalid");
    for _ in 2..super::LINES_WAITING {
        sender.text("dm-at 1 old");
    }
    let finished = inbox.during_chain(|| {
        sender.text("dm-at 1 newer");
        sender.text("dm-at 1 newest");
        sender.text("dm-at 2 another");
        std::time::Instant::now()
    });
    drop(sender);
    let next = inbox.next(true, true).unwrap();
    assert!((t..=finished).contains(&next.came));
    assert_eq!(
        *next.decoded.expect("fire decoded before completion"),
        wire::parse(&fire)
    );
    let invalid = inbox.next(true, true).unwrap();
    assert_eq!(*invalid.decoded.unwrap(), wire::parse("shot invalid"));
    // Batch boundaries are still 4096 arrivals. Don't merge the two
    // batches just because some of the first one has already been read.
    for expected in ["dm-at 1 old", "dm-at 1 newest", "dm-at 2 another"] {
        let Message::Text(line) = inbox.next(true, true).unwrap().message else {
            panic!()
        };
        assert_eq!(line, expected);
    }
    assert!(inbox.next(true, true).is_none());
}

#[test]
fn queued_projectile_rechecks_damage_and_armour_after_handoff() {
    let _here = place::Here::set(place::index_of("ring").unwrap());
    let replay = |use_cache: bool| {
        let (db, req) = fixture(false);
        // Another round in flight. Its flight may finish while the
        // previous shot is still exploding. Reuse its path at a new pose.
        let id = ROUND + 1000;
        db.write(|tx| {
            let row = tx.items.get(&ROUND)?.unwrap();
            let loosed = tx.loosed.get(&ROUND)?.unwrap();
            tx.items.upsert(id, row)?;
            items::restore(tx, id, gun::RIFLE_ROUND)?;
            tx.loosed.upsert(
                id,
                Loosed {
                    at_ms: loosed.at_ms + 90,
                    ..loosed
                },
            )
        })
        .unwrap();
        let path = req
            .path
            .iter()
            .flat_map(|s| s.base.into_iter().chain(s.tip))
            .map(|v| (v.round() as i32).to_string())
            .collect::<Vec<_>>()
            .join(" ");
        let pose = Pose::rest([2, 0, 3000], 12)
            .ints()
            .iter()
            .map(i32::to_string)
            .collect::<Vec<_>>()
            .join(" ");
        let line =
            format!("shot {id} {PLAYER} rifle-round shot point 0 0 1 9 {path} 1 {CLONE} A {pose}");
        let (sender, mut inbox) = Inbox::channel();
        sender.text(&line);
        for _ in 1..super::LINES_WAITING {
            sender.text("dm-at 1 old");
        }
        strike::apply_shot_ordered(
            &db,
            ROUND,
            &req,
            &Winds::full(),
            NOW,
            None,
            Some(&mut |list| {
                let batch = inbox.during_chain(|| {
                    sender.text("dm-at 1 newest");
                    let mut batch = strike::FragmentBatch::new(&db);
                    grenade::chain(&db, Some(&mut batch), list, NOW);
                    batch
                });
                inbox.hand_off(batch);
            }),
            None,
        )
        .unwrap();
        let packet = inbox.next(true, false).unwrap();
        assert!(
            packet.prior.is_some(),
            "the queued claim has the prior projection"
        );
        let wire::ClientMsg::Shot(round, req, winds) = (*packet.decoded.unwrap()).unwrap() else {
            panic!()
        };
        // An intervening writer changes the inventory and tissue. The
        // projectile still needs to match a fresh scan under its writer.
        db.write(|tx| {
            armour::set_suit(tx, CLONE, armour::whole(armour::POWER))?;
            let first = tx
                .read()
                .voxels
                .iter()
                .filter_map(Result::ok)
                .find(|(k, _)| k.body == CLONE)
                .unwrap()
                .0;
            tx.voxels.remove(&first)
        })
        .unwrap();
        let hits = db.read(|r| r.strikes.subscribe());
        let prior = if use_cache { packet.prior } else { None };
        let hit = strike::apply_shot_ordered(&db, round, &req, &winds, NOW + 90, None, None, prior)
            .unwrap();
        db.read(|r| {
            (
                wire::shot(round, &hit),
                commits(hits),
                r.voxels.iter().map(Result::unwrap).collect::<Vec<_>>(),
                r.item_voxels.iter().map(Result::unwrap).collect::<Vec<_>>(),
                r.wounds.iter().map(Result::unwrap).collect::<Vec<_>>(),
                r.deaths.iter().map(Result::unwrap).collect::<Vec<_>>(),
            )
        })
    };
    assert_eq!(replay(false), replay(true));
}

#[test]
fn completion_wakes_an_idle_open_connection_and_is_never_a_command() {
    use std::sync::mpsc;
    use std::time::Duration;

    let ring = place::index_of("ring").unwrap();
    let _here = place::Here::set(ring);
    let (sender, mut inbox) = Inbox::channel();
    let (completed, peer) = mpsc::channel();
    // Keep the socket open with no input until the worker has returned.
    // Close on timeout, so a lost wake fails this test instead of hanging.
    let reader = std::thread::spawn(move || {
        peer.recv_timeout(Duration::from_secs(10)).unwrap();
        sender.text("after");
    });
    for _ in 0..3 {
        assert_eq!(inbox.during_chain(place::current), ring);
    }
    completed.send(()).unwrap();
    let packet = inbox.next(true, false).expect("still connected");
    let Message::Text(line) = packet.message else {
        panic!()
    };
    assert_eq!(line, "after");
    reader.join().unwrap();
    assert!(inbox.next(true, false).is_none());
}
