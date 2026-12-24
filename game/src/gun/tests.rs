use super::*;
use crate::pose::Pose;
use crate::schema::{Death, Tissue, VoxelKey, VoxelRow};
use crate::strike::{Placement, Request, Sample, Target, Winds};
use std::collections::BTreeMap;

const T0: u64 = 1_000_000;
/// The pistol's round at 10 m (the drag's few per mille gone).
const AT_10: i64 = 352_000;
/// The pistol's muzzle speed: a round fired from a body's length off.
const POINT_BLANK: i64 = 360_000;
const FORE: [f64; 3] = [0.0, 0.0, 1.0];

fn arena() -> Db<Arena> {
    let db = crate::schema::memory();
    bodies::ensure_spawned_without_shield(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    db.write(|tx| bodies::put_on_floor(tx, 2, CLONE, 0, [0; 6]).map(|_| ())).unwrap();
    db
}

fn clone_pose() -> Pose {
    Pose::rest([0, 0, -1500], 0)
}

/// The player's gun's first round, fired `ago_ms` before T0 from `from` at
/// `speed` (mm/s) along `axis`.
fn fired(db: &Db<Arena>, from: [f64; 3], axis: [f64; 3], speed: i64, ago_ms: u64) -> ItemId {
    let round = FIRST + 2;
    db.write(|tx| {
        bodies::move_item(tx, round, Place::Flying { by: PLAYER })?;
        tx.loosed.upsert(
            round,
            Loosed {
                by: PLAYER,
                at_ms: T0 - ago_ms,
                speed_mm_s: speed as i32,
                from: from.map(|c| c as i32),
                vel: axis.map(|c| (c * speed as f64) as i32),
            },
        )
    })
    .unwrap();
    round
}

/// The shot line of a round whose tip runs from `before` mm short of
/// `entry` to `after` mm past it along `axis`, at `speed` mm/s.
fn shot_req(entry: [f64; 3], axis: [f64; 3], speed: i64, before: f64, after: f64) -> Request {
    let n = 41;
    let path: Vec<Sample> = (0..n)
        .map(|i| {
            let s = -before + (before + after) * i as f64 / (n - 1) as f64;
            let tip = [0, 1, 2].map(|k| (entry[k] + axis[k] * s) as f32);
            let base = [0, 1, 2].map(|k| tip[k] - (axis[k] * 13.0) as f32);
            Sample { base, tip }
        })
        .collect();
    let span_ms = ((before + after) / speed as f64 * 1000.0).max(1.0).round() as i32;
    Request {
        attacker: PLAYER,
        weapon: ROUND.into(),
        attack: crate::shot::ATTACK.into(),
        variant: crate::shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms,
        path,
        targets: vec![Target { body: CLONE, at: Placement::Posed(clone_pose()) }],
        weapons: Vec::new(),
        hand: None,
    }
}

#[test]
fn shot_reply_follows_commit_and_precedes_belt_explosion() {
    use crate::{grenade, strike};
    let db = arena();
    db.write(|tx| grenade::stock(tx, CLONE, 1)).unwrap();
    let belt = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;

    // Trace the actual slot of the first grenade on the posed body.
    let bones = crate::rig::matrices(&clone_pose().clamped());
    let m = bones[crate::rig::bone_of(crate::anatomy::HIPS, 0)];
    let slot = grenade::SLOT_MM[0].map(f64::from);
    let at = [0, 1, 2].map(|i| {
        f64::from(m[i]) * slot[0] + f64::from(m[4 + i]) * slot[1]
            + f64::from(m[8 + i]) * slot[2] + f64::from(m[12 + i])
    });
    let from = [0, 1, 2].map(|k| at[k] - FORE[k] * 10_000.0);
    let round = fired(&db, from, FORE, AT_10, 40);
    let req = shot_req(at, FORE, AT_10, 150.0, 550.0);
    let replies = std::cell::RefCell::new(Vec::new());
    let reply = |s: &strike::Struck| {
        // This read would still find the round if the write had not committed.
        assert!(db.read(|r| r.loosed.get(&round)).unwrap().is_none());
        assert!(db.read(|r| r.items.get(&belt)).unwrap().is_some());
        replies.borrow_mut().push(crate::wire::shot(round, s));
    };
    let shoot = || strike::apply_shot_with_reply(&db, round, &req, &Winds::full(), T0, Some(&reply));
    let struck = shoot().unwrap();
    assert!(db.read(|r| r.items.get(&belt)).unwrap().is_none());
    // The same round cannot score twice, nor can a refusal emit a reply.
    assert!(shoot().is_err());
    assert_eq!(replies.into_inner(), vec![crate::wire::shot(round, &struck)]);
}

#[test]
fn hand_contact_triggers_a_primed_grenade_without_a_belt_graze() {
    use crate::{anatomy, grenade, pose, strike};
    let db = arena();
    db.write(|tx| grenade::stock(tx, CLONE, 1)).unwrap();
    let item = grenade::prime(&db, CLONE, T0 - 100).unwrap();
    assert!(db.read(|r| grenade::worn(r, CLONE)).unwrap().is_empty());
    let placed = db.read(|r| pose::place(r, CLONE, &clone_pose().clamped())).unwrap();
    let hand: Vec<_> = placed.iter().filter(|p| p.key.part == anatomy::LEFT_HAND).collect();
    let at = hand[hand.len() / 2].world_mm.map(f64::from);
    let from = [0, 1, 2].map(|k| at[k] - FORE[k] * 10_000.0);
    let round = fired(&db, from, FORE, AT_10, 40);
    let req = shot_req(at, FORE, AT_10, 150.0, 550.0);
    strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
    assert!(db.read(|r| r.items.get(&item)).unwrap().is_none());
}

fn voxels(db: &Db<Arena>) -> BTreeMap<VoxelKey, VoxelRow> {
    db.read(|r| {
        let lo = VoxelKey { body: CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
        let hi = VoxelKey { body: CLONE, part: 255, x: i16::MAX, y: i16::MAX, z: i16::MAX };
        r.voxels.range(lo..=hi).collect::<fold3::Result<_>>()
    })
    .unwrap()
}

/// What a round did to the clone.
#[derive(Debug)]
struct Hit {
    momentum: i32,
    left: i32,
    /// Removed voxels: world place (as posed before) and tissue.
    removed: Vec<([f32; 3], Tissue)>,
    /// Crushed voxels: world place and tissue.
    crushed: Vec<([f32; 3], Tissue)>,
    /// Bruised voxels.
    bruised: Vec<([f32; 3], Tissue)>,
    round: Place,
    dead: bool,
    conscious: bool,
    wounds: usize,
}

fn hit_on(entry: [f64; 3], axis: [f64; 3], speed: i64, setup: &dyn Fn(&Db<Arena>)) -> Hit {
    let db = arena();
    setup(&db);
    for kv in std::env::var("PROBE_KNOBS").unwrap_or_default().split(',').filter(|kv| !kv.is_empty()) {
        let (k, v) = kv.split_once('=').unwrap();
        crate::tuning::set(&db, k, v.parse().unwrap()).unwrap();
    }
    let from = [0, 1, 2].map(|k| entry[k] - axis[k] * 10_000.0);
    let round = fired(&db, from, axis, speed, 40);
    let before = voxels(&db);
    let world: BTreeMap<VoxelKey, [f32; 3]> =
        db.read(|r| crate::pose::place(r, CLONE, &clone_pose())).unwrap().into_iter().map(|p| (p.key, p.world_mm)).collect();
    let req = shot_req(entry, axis, speed, 100.0, 700.0);
    let s = crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
    let after = voxels(&db);
    let mut removed = Vec::new();
    let mut crushed = Vec::new();
    let mut bruised = Vec::new();
    for (k, v) in &before {
        let w = world.get(k).copied().unwrap_or([0.0; 3]);
        match after.get(k) {
            None => removed.push((w, v.tissue)),
            Some(a) if a.state != v.state => crushed.push((w, v.tissue)),
            Some(a) if a.mark != v.mark => bruised.push((w, v.tissue)),
            _ => {}
        }
    }
    let (round, dead, conscious, wounds) = db
        .read(|r| -> fold3::Result<(Place, bool, bool, usize)> {
            let (_, caps) = crate::caps::read(r, CLONE)?;
            let wounds = r.wounds.iter().filter(|w| matches!(w, Ok((k, _)) if k.0 == CLONE)).count();
            Ok((r.items.get(&round)?.unwrap().at, r.deaths.get(&CLONE)?.is_some(), caps & (1 << crate::caps::CONSCIOUS) != 0, wounds))
        })
        .unwrap();
    Hit { momentum: s.momentum, left: s.momentum - s.absorbed, removed, crushed, bruised, round, dead, conscious, wounds }
}

fn hit(entry: [f64; 3], axis: [f64; 3], speed: i64) -> Hit {
    hit_on(entry, axis, speed, &|_| {})
}

const CHEST: [f64; 3] = [60.0, 1310.0, -1640.0];

fn organ(t: Tissue) -> bool {
    matches!(t, Tissue::Lung | Tissue::Heart | Tissue::Liver | Tissue::Stomach | Tissue::Spleen | Tissue::Intestine)
}

fn summary(name: &str, h: &Hit) {
    let count = |v: &[([f32; 3], Tissue)], f: &dyn Fn(Tissue) -> bool| v.iter().filter(|(_, t)| f(*t)).count();
    println!(
        "{name}: momentum {} left {} removed {} (organ {}, bone {}) crushed {} (organ {}) bruised {} wounds {} dead {} conscious {} round {:?}",
        h.momentum,
        h.left,
        h.removed.len(),
        count(&h.removed, &organ),
        count(&h.removed, &|t| t == Tissue::Bone),
        h.crushed.len(),
        count(&h.crushed, &organ),
        h.bruised.len(),
        h.wounds,
        h.dead,
        h.conscious,
        h.round
    );
}

#[test]
fn automatic_fire_accepts_a_full_magazine_on_frame_boundaries() {
    for (name, g) in GUNS.into_iter().filter(|(_, g)| g.auto) {
        for fps in [30, 60, 120, 144] {
            let mut local = 0.0;
            let mut due = 0;
            let mut sent = 0;
            // Replay gunInput's frame clock with millisecond server receipts.
            for frame in 0..10_000 {
                let now = f64::from(frame) * 1000.0 / f64::from(fps);
                if now < local {
                    continue;
                }
                if now - local >= 34.0 {
                    local = now;
                }
                local += f64::from(g.cycle_ms);
                due = next_ready_ms(&g, due, T0 + now.round() as u64)
                    .unwrap_or_else(|| panic!("{name} at {fps} Hz rejected shot after {sent} rounds"));
                sent += 1;
                if sent == g.mag {
                    break;
                }
            }
            assert_eq!(sent, g.mag);
        }
    }
}

#[test]
fn spamming_automatic_fire_cannot_raise_the_sustained_rate() {
    for (name, g) in GUNS.into_iter().filter(|(_, g)| g.auto) {
        let cycle = g.cycle_ms as u64;
        let mut due = 0;
        let mut accepted = 0;
        for now in T0..T0 + 60_000 {
            if let Some(next) = next_ready_ms(&g, due, now) {
                assert!(next >= due + cycle);
                assert_eq!(next_ready_ms(&g, next, now), None);
                due = next;
                accepted += 1;
            }
        }
        let grace = (cycle / 3).min(EARLY_MOST_MS);
        assert_eq!(accepted, 1 + (59_999 + grace) / cycle, "{name}");
    }
}

#[test]
fn late_fire_credit_is_bounded_and_expires_on_idle() {
    let g = row(GATLING).unwrap();
    assert_eq!(next_ready_ms(&g, 0, 10), Some(40));
    assert_eq!(next_ready_ms(&g, T0, T0 - 11), None);
    assert_eq!(next_ready_ms(&g, T0, T0 - 10), Some(T0 + 30));
    assert_eq!(next_ready_ms(&g, T0, T0 + 30), Some(T0 + 45));
    assert_eq!(next_ready_ms(&g, T0, T0 + 34), Some(T0 + 64));
    assert_eq!(next_ready_ms(&row(SMG).unwrap(), T0, T0 + 30), Some(T0 + 53));
    for name in [PISTOL, SHOTGUN, BURST_RIFLE] {
        let g = row(name).unwrap();
        assert_eq!(next_ready_ms(&g, T0, T0 + 13), Some(T0 + 13 + g.cycle_ms as u64));
    }
}

#[test]
fn the_pistol_is_a_gun_and_its_round_a_round() {
    assert!(is_gun(PISTOL));
    assert!(is_round(ROUND));
    assert!(!is_gun(ROUND));
}

/// The middle (x, y) of the front of the clone's `part` (its voxels of
/// `pick`), and the z just in front of its skin there.
fn front_of(part: u8, pick: impl Fn(&VoxelKey) -> bool) -> [f64; 3] {
    let db = arena();
    let placed: Vec<crate::pose::Placed> = db.read(|r| crate::pose::place(r, CLONE, &clone_pose())).unwrap();
    let mine: Vec<&crate::pose::Placed> = placed.iter().filter(|p| p.key.part == part && pick(&p.key)).collect();
    let n = mine.len() as f64;
    let x = mine.iter().map(|p| f64::from(p.world_mm[0])).sum::<f64>() / n;
    let y = mine.iter().map(|p| f64::from(p.world_mm[1])).sum::<f64>() / n;
    let z = mine
        .iter()
        .filter(|p| (f64::from(p.world_mm[0]) - x).abs() < 30.0 && (f64::from(p.world_mm[1]) - y).abs() < 30.0)
        .map(|p| f64::from(p.world_mm[2]))
        .fold(f64::INFINITY, f64::min);
    [x, y, z - 15.0]
}

fn thigh() -> [f64; 3] {
    use crate::anatomy::LEFT_LEG;
    front_of(LEFT_LEG, |k| crate::rig::bone_of(LEFT_LEG, k.y) == LEFT_LEG as usize)
}

fn head() -> [f64; 3] {
    front_of(crate::anatomy::HEAD, |_| true)
}

fn suited(suit: u8) -> impl Fn(&Db<Arena>) {
    move |db: &Db<Arena>| crate::armour::choose(db, CLONE, suit).unwrap()
}

/// What a pistol round does, printed (run with `--ignored --nocapture`).
#[test]
#[ignore]
fn round_probe() {
    use crate::armour::{CLOTH, HEAVY_PLATE, LIGHT_PLATE, MAIL};
    summary("pistol, bare chest", &hit(CHEST, FORE, AT_10));
    summary("pistol, bare head", &hit(head(), FORE, AT_10));
    summary("pistol, bare thigh", &hit(thigh(), FORE, AT_10));
    for (name, suit) in [("cloth", CLOTH), ("mail", MAIL), ("light plate", LIGHT_PLATE), ("heavy plate", HEAVY_PLATE)] {
        summary(&format!("pistol, {name} chest"), &hit_on(CHEST, FORE, AT_10, &suited(suit)));
        summary(&format!("pistol point blank, {name} chest"), &hit_on(CHEST, FORE, POINT_BLANK, &suited(suit)));
        summary(&format!("pistol point blank, {name} head"), &hit_on(head(), FORE, POINT_BLANK, &suited(suit)));
    }
}

/// Section 6.2 (slice 2): a round through the femur breaks it and the
/// bone flies on as fragments, tearing the thigh round the track further
/// on: more torn than the same shot with no fragments.
#[test]
fn a_round_through_the_femur_shreds_the_thigh_round_it() {
    let with = hit(thigh(), FORE, AT_10);
    let without = hit_on(thigh(), FORE, AT_10, &|db: &Db<Arena>| crate::tuning::set(db, "shot.fragments", 0).unwrap());
    assert!(with.removed.iter().any(|(_, t)| *t == Tissue::Bone), "the femur is broken");
    assert!(with.crushed.len() > without.crushed.len() + 4, "fragments: {} torn, without: {}", with.crushed.len(), without.crushed.len());
}

/// Where `h` crushed, split by depth along `axis` past `entry`: (the first
/// `mm`, the rest).
fn crushed_by_depth(h: &Hit, entry: [f64; 3], axis: [f64; 3], mm: f64) -> (usize, usize) {
    let depth = |w: &[f32; 3]| (0..3).map(|k| (f64::from(w[k]) - entry[k]) * axis[k]).sum::<f64>();
    let near = h.crushed.iter().filter(|(w, _)| depth(w) < mm).count();
    (near, h.crushed.len() - near)
}

/// Section 6.1, realistic: a hollow point into the bare chest at 10 m
/// bores into a lung and tears a wide wound round its track and a wider
/// one at the exit; the body bleeds badly but is not dropped at once (a
/// chest shot is not a switch); the round goes out of the back and lies.
#[test]
fn a_pistol_round_into_the_bare_chest_tears_a_lung_and_goes_through() {
    let h = hit(CHEST, FORE, AT_10);
    summary("pistol, bare chest", &h);
    assert!(h.removed.iter().any(|(_, t)| *t == Tissue::Lung), "into a lung");
    assert!(h.crushed.len() >= 40, "a torn track: {}", h.crushed.len());
    assert!(h.crushed.iter().any(|(_, t)| organ(*t)), "the cavity reaches an organ");
    assert!(!h.dead, "not dropped dead at once");
    assert!(h.wounds >= 1, "a wound");
    assert!(matches!(h.round, Place::Stuck { .. }), "through, lying: {:?}", h.round);
}

/// Section 6.1: the entry is small and the track widens on: fewer voxels
/// torn in the first 60 mm (the neck) than after it.
#[test]
fn the_entry_is_small_and_the_way_on_wider() {
    let h = hit(CHEST, FORE, AT_10);
    let (near, far) = crushed_by_depth(&h, CHEST, FORE, 60.0);
    println!("crushed in the first 60 mm {near}, after {far}");
    assert!(near < far, "{near} near the entry, {far} beyond");
}

/// Section 6.1: a slow round sheds its speed in the flesh and is spent
/// inside: it stays in, and nothing past where it stopped is bored.
#[test]
fn a_slow_round_is_spent_inside_and_stays() {
    let fast = hit(CHEST, FORE, AT_10);
    let slow = hit(CHEST, FORE, 70_000);
    summary("round at 70 m/s, bare chest", &slow);
    assert!(matches!(slow.round, Place::Lodged { body: CLONE, .. }), "{:?}", slow.round);
    assert_eq!(slow.left, 0, "spent");
    assert!(slow.removed.len() < fast.removed.len(), "{} bored against {}", slow.removed.len(), fast.removed.len());
}

/// Section 6.5, realistic (the owner: "headshots aren't as destructive as
/// they should be"): a pistol round into the bare head kills, and the
/// skull holds its cavity in, so the head is torn apart round the track:
/// hundreds of voxels, not a channel.
#[test]
fn a_pistol_round_into_the_head_kills_and_tears_it_apart() {
    let h = hit(head(), FORE, AT_10);
    summary("pistol, bare head", &h);
    assert!(h.removed.iter().any(|(_, t)| *t == Tissue::Brain), "into the brain");
    assert!(h.dead, "dead");
    assert!(h.removed.len() + h.crushed.len() >= 200, "torn apart: {} removed, {} crushed", h.removed.len(), h.crushed.len());
}

/// Realistic guns (the owner, 2026-12-07: "bullets at point blank range
/// aren't penetrating plate armor, which it absolutely should be"): every
/// suit, heavy plate too, lets a pistol round through into a lung, point
/// blank and at 10 m.
#[test]
fn a_pistol_round_goes_through_every_suit_heavy_plate_too() {
    use crate::armour::{CLOTH, HEAVY_PLATE, LIGHT_PLATE, MAIL};
    for (name, suit) in [("cloth", CLOTH), ("mail", MAIL), ("light plate", LIGHT_PLATE), ("heavy plate", HEAVY_PLATE)] {
        for (at, speed) in [("point blank", POINT_BLANK), ("10 m", AT_10)] {
            let h = hit_on(CHEST, FORE, speed, &suited(suit));
            summary(&format!("pistol {at}, {name}"), &h);
            assert!(h.removed.iter().any(|(_, t)| *t == Tissue::Lung), "{name} {at}: into a lung");
        }
    }
}

#[test]
fn single_round_fire_checks_the_held_gun_and_loaded_slot() {
    let db = arena();
    let gun = FIRST;
    let mag = usize::from(row(PISTOL).unwrap().mag);
    db.write(|tx| {
        bodies::move_item(tx, 1, Place::Rack(0))?;
        bodies::move_item(tx, gun, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    let ours = db.read(|r| rounds(r, gun)).unwrap();
    let other = db.read(|r| rounds(r, gun + 1)).unwrap()[0].1;
    let shoot = |round, t| {
        fire(&db, &Fire { body: PLAYER, round, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0; 3], charged: false }, t)
    };
    // Another pistol's loaded slot, our first spare and a missing round.
    for round in [other, ours[mag].1, crate::hurl::FIRST - 1] {
        assert_eq!(shoot(round, T0), Err(format!("round {round} is not loaded")));
        assert!(db.read(|r| r.loosed.get(&round)).unwrap().is_none());
    }
    let last = ours[mag - 1].1;
    assert_eq!(shoot(last, T0), Ok(360_000));
    assert_eq!(shoot(last, T0 + 500), Err(format!("round {last} is not loaded")));
}

#[test]
fn shotgun_starts_its_cycle_only_after_the_last_pellet() {
    let db = arena();
    let gun = db.write(|tx| {
        bodies::move_item(tx, 1, Place::Rack(0))?;
        let gun = arm(tx, PLAYER, SHOTGUN, RIGHT)?;
        bodies::move_item(tx, gun, Place::Held { body: PLAYER, hand: RIGHT })?;
        Ok(gun)
    }).unwrap();
    let g = row(SHOTGUN).unwrap();
    let rounds = db.read(|r| rounds(r, gun)).unwrap();
    let shoot = |i: usize, t| {
        fire(&db, &Fire { body: PLAYER, round: rounds[i].1, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0; 3], charged: false }, t)
    };
    let pellets = usize::from(g.pellets);
    for i in 0..pellets {
        assert_eq!(shoot(i, T0), Ok(g.speed_mm_s));
    }
    assert!(shoot(pellets, T0).unwrap_err().contains("fires again"));
    assert_eq!(shoot(pellets, T0 + g.cycle_ms as u64), Ok(g.speed_mm_s));
}

/// Section 6.6: the pistol fires its loaded rounds one at a time at its
/// cycle, from a hand that holds it; a reload takes `gun.reload_ms` and
/// fills the magazine from the spares; `R` puts it all back.
#[test]
fn the_pistol_fires_its_magazine_and_reloads_from_its_spares() {
    let db = arena();
    let gun = FIRST;
    db.write(|tx| {
        bodies::move_item(tx, 1, Place::Rack(0))?;
        bodies::move_item(tx, gun, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    let loaded = |db: &Db<Arena>| -> Vec<ItemId> {
        db.read(|r| rounds(r, gun)).unwrap().into_iter().filter(|(s, _)| *s < 15).map(|(_, id)| id).collect()
    };
    let fire_at = |round: ItemId, now: u64| {
        fire(&db, &Fire { body: PLAYER, round, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0, 0, 0], charged: false }, now)
    };
    let first = loaded(&db)[0];
    assert_eq!(fire_at(first, T0), Ok(360_000));
    assert!(matches!(db.read(|r| r.items.get(&first)).unwrap().unwrap().at, Place::Flying { by: PLAYER }));
    // (not again within its cycle, and not a round already gone)
    let second = loaded(&db)[0];
    assert!(fire_at(second, T0 + 50).unwrap_err().contains("fires again"));
    assert!(fire_at(first, T0 + 500).unwrap_err().contains("not loaded"));
    let mut now = T0 + 200;
    for round in loaded(&db) {
        assert!(fire_at(round, now).is_ok());
        now += 200;
    }
    assert!(loaded(&db).is_empty());
    // (a spare is not fired from the pouch)
    let spare = db.read(|r| rounds(r, gun)).unwrap()[0].1;
    assert!(fire_at(spare, now).unwrap_err().contains("not loaded"));
    // the reload
    reload_start(&db, PLAYER, None, now).unwrap();
    assert!(fire_at(spare, now + 10).unwrap_err().contains("reloading"));
    assert!(reload_done(&db, PLAYER, None, now + 500).unwrap_err().contains("done in"));
    reload_done(&db, PLAYER, None, now + 2000).unwrap();
    assert_eq!(loaded(&db).len(), 15);
    assert_eq!(db.read(|r| rounds(r, gun)).unwrap().len(), 30);
    // (stopped, nothing moves)
    for round in loaded(&db).into_iter().take(3) {
        now += 3000;
        fire_at(round, now).unwrap();
    }
    reload_start(&db, PLAYER, None, now).unwrap();
    reload_stop(&db, PLAYER, None, now + 10).unwrap();
    assert!(reload_done(&db, PLAYER, None, now + 5000).is_err());
    assert_eq!(loaded(&db).len(), 12);
    // R
    crate::bodies::reset(&db).unwrap();
    assert_eq!(db.read(|r| rounds(r, gun)).unwrap().len(), 45);
}

/// Section 6.6: no gun, no shot; and a gun is not fired from a hand that
/// does not hold it.
#[test]
fn no_gun_no_shot() {
    let db = arena();
    let round = FIRST + 2;
    let e = fire(&db, &Fire { body: PLAYER, round, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0, 0, 0], charged: false }, T0).unwrap_err();
    assert!(e.contains("not holding a gun"), "{e}");
    assert!(reload_start(&db, PLAYER, None, T0).unwrap_err().contains("not holding a gun"));
}

/// Slice 3: the revolver loads a round at a time (`round_ms`), a stopped
/// reload keeps what it loaded; the rifle is held in two hands and its
/// rounds leave at 850 m/s.
#[test]
fn the_revolver_loads_a_round_at_a_time_and_the_rifle_is_fast() {
    let db = arena();
    let rows = spawn_rows();
    let gun_of = |w: &str| rows.iter().find(|(_, r)| r.weapon == w && r.home == i32::from(PLACES[0]) + 2 * GUNS.iter().position(|(g, _)| *g == w).unwrap() as i32).unwrap().0;
    let revolver = gun_of(REVOLVER);
    assert_eq!(rows.iter().filter(|(_, r)| matches!(r.at, Place::Quiver { bow, .. } if bow == revolver)).count(), 24);
    db.write(|tx| {
        bodies::move_item(tx, 1, Place::Rack(0))?;
        bodies::move_item(tx, revolver, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    let loaded = |db: &Db<Arena>, gun: ItemId, mag: u8| -> Vec<ItemId> {
        db.read(|r| rounds(r, gun)).unwrap().into_iter().filter(|(s, _)| *s < mag).map(|(_, id)| id).collect()
    };
    let fire_at = |round: ItemId, now: u64| fire(&db, &Fire { body: PLAYER, round, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0, 0, 0], charged: false }, now);
    let mut now = T0;
    for round in loaded(&db, revolver, 6) {
        assert_eq!(fire_at(round, now), Ok(440_000));
        now += 300;
    }
    reload_start(&db, PLAYER, None, now).unwrap();
    assert!(reload_done(&db, PLAYER, None, now + 200).unwrap_err().contains("in in"));
    // (stopped after 1.2 s: two rounds in)
    reload_stop(&db, PLAYER, None, now + 1200).unwrap();
    assert_eq!(loaded(&db, revolver, 6).len(), 2);
    reload_start(&db, PLAYER, None, now + 2000).unwrap();
    reload_done(&db, PLAYER, None, now + 2000 + 5000).unwrap();
    assert_eq!(loaded(&db, revolver, 6).len(), 6);
    // the rifle: two hands, and fast
    let rifle = gun_of(RIFLE);
    db.write(|tx| {
        bodies::move_item(tx, revolver, Place::Rack(PLACES[2]))?;
        bodies::move_item(tx, rifle, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    assert!(row(RIFLE).unwrap().auto);
    assert!(!hollow(RIFLE_ROUND) && hollow(HEAVY_ROUND) && hollow(ROUND));
    let first = loaded(&db, rifle, 30)[0];
    assert_eq!(fire_at(first, now + 9000), Ok(850_000));
    let second = loaded(&db, rifle, 30)[0];
    assert!(fire_at(second, now + 9050).is_err(), "within its 83 ms cycle");
    assert!(fire_at(second, now + 9090).is_ok());
}

/// (Shellshock) What each gun does to a body in power armour, shot after
/// shot at one spot, printed (run with `--ignored --nocapture`): the
/// armour voxels it took (ceramic shattered, aramid torn), how much of the
/// body, whether a limb came free, dead.
#[test]
#[ignore]
fn power_probe() {
    use crate::armour::POWER;
    let arm = || {
        use crate::anatomy::UPPER_LEFT_ARM;
        front_of(UPPER_LEFT_ARM, |_| true)
    };
    let fore = || {
        use crate::anatomy::LOWER_LEFT_ARM;
        front_of(LOWER_LEFT_ARM, |_| true)
    };
    let guns: [(&str, &str, ItemId, i64); 3] = [("pistol", ROUND, FIRST + 2, AT_10), ("revolver", HEAVY_ROUND, FIRST + 94, 430_000), ("rifle", RIFLE_ROUND, FIRST + 144, 830_000)];
    let spots: [(&str, [f64; 3]); 5] = [("chest", CHEST), ("head", head()), ("thigh", thigh()), ("upper arm", arm()), ("forearm", fore())];
    for (suit_name, suit) in [("bare", crate::armour::NONE), ("heavy plate", crate::armour::HEAVY_PLATE), ("power", POWER)] {
        for (gun, round_w, first, speed) in guns {
            for (spot, entry) in spots {
                let db = arena();
                if suit != crate::armour::NONE {
                    crate::armour::choose(&db, CLONE, suit).unwrap();
                }
                let armour_n = |db: &Db<Arena>| {
                    db.read(|r| -> fold3::Result<(usize, usize)> {
                        let (mut c, mut a) = (0, 0);
                        for (id, row) in crate::items::held(r, crate::schema::Holder::Body(CLONE))? {
                            if !matches!(row.at, Place::Armour { .. }) {
                                continue;
                            }
                            for v in crate::items::voxels_of(r, id)? {
                                match crate::items::MATERIALS.get(usize::from(v.material)) {
                                    Some(&"aramid") => a += 1,
                                    _ => c += 1,
                                }
                            }
                        }
                        Ok((c, a))
                    })
                    .unwrap()
                };
                let mut line = format!("{suit_name:>11} {gun:>8} {spot:>9}:");
                for shot in 0..4u64 {
                    let (c0, a0) = armour_n(&db);
                    let hurt = |db: &Db<Arena>| voxels(db).values().filter(|v| v.state == crate::schema::VoxelState::Intact).count();
                    let body0 = hurt(&db);
                    let round = first + shot as ItemId;
                    // (each shot 20 mm from the last, round the spot: within the shatter)
                    let off = [[0.0, 0.0], [20.0, 0.0], [0.0, 20.0], [-20.0, 0.0]][shot as usize];
                    let entry = [entry[0] + off[0], entry[1] + off[1], entry[2]];
                    let from = [0, 1, 2].map(|k| entry[k] - FORE[k] * 10_000.0);
                    db.write(|tx| {
                        bodies::move_item(tx, round, Place::Flying { by: PLAYER })?;
                        tx.loosed.upsert(round, Loosed { by: PLAYER, at_ms: T0 + shot * 1000 - 40, speed_mm_s: speed as i32, from: from.map(|c| c as i32), vel: FORE.map(|c| (c * speed as f64) as i32) })
                    })
                    .unwrap();
                    let mut req = shot_req(entry, FORE, speed, 100.0, 700.0);
                    req.weapon = round_w.into();
                    let s = match crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0 + shot * 1000) {
                        Ok(s) => s,
                        Err(e) => {
                            line.push_str(&format!(" [{e}]"));
                            break;
                        }
                    };
                    let (c1, a1) = armour_n(&db);
                    let body1 = hurt(&db);
                    let dead = db.read(|r| r.deaths.get(&CLONE)).unwrap().is_some();
                    line.push_str(&format!(
                        " | #{} m{} shell-{} back-{} body-{}{}{}",
                        shot + 1,
                        s.momentum,
                        c0 - c1,
                        a0 - a1,
                        body0.saturating_sub(body1),
                        if s.pieces.is_empty() { String::new() } else { format!(" LIMB{:?}", s.pieces) },
                        if dead { " DEAD" } else { "" }
                    ));
                    if dead {
                        break;
                    }
                }
                println!("{line}");
            }
        }
    }
}

/// (Modern guns, slice 2a) The charge pistol's overcharge spends five
/// cells (the bolt goes as an overcharge), and the battery takes its spent
/// cells back one at a time once it has rested.
#[test]
fn an_overcharge_spends_five_cells_and_the_battery_recharges() {
    let db = arena();
    let gun = db.write(|tx| { let g = arm(tx, PLAYER, CHARGE_PISTOL, RIGHT)?; bodies::move_item(tx, g, Place::Held { body: PLAYER, hand: RIGHT })?; Ok(g) }).unwrap();
    let loaded = |db: &Db<Arena>| -> Vec<ItemId> { db.read(|r| rounds(r, gun)).unwrap().into_iter().filter(|(s, _)| *s < 40).map(|(_, id)| id).collect() };
    let first = loaded(&db)[0];
    let shot = Fire { body: PLAYER, round: first, from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0, 0, 0], charged: true };
    assert_eq!(fire(&db, &shot, T0).map(|_| ()), Ok(()));
    assert_eq!(loaded(&db).len(), 35);
    assert_eq!(db.read(|r| r.items.get(&first)).unwrap().unwrap().weapon, OVERCHARGE);
    // (not before it has rested; then a cell a RECHARGE_MS)
    recharge(&db, T0 + 1000).unwrap();
    assert_eq!(loaded(&db).len(), 35);
    let rest = T0 + 200 + RECHARGE_DELAY_MS;
    recharge(&db, rest).unwrap();
    assert_eq!(loaded(&db).len(), 36);
    recharge(&db, rest + 100).unwrap();
    assert_eq!(loaded(&db).len(), 36);
    recharge(&db, rest + RECHARGE_MS).unwrap();
    assert_eq!(loaded(&db).len(), 37);
}

/// (Modern guns, slice 2a) A bolt sears: it opens the chest, but leaves no
/// bleeding wound, and what it crushes round its track is charred.
#[test]
fn a_bolt_sears_without_a_bleeding_wound() {
    let db = arena();
    db.write(|tx| {
        let row = tx.items.get(&(FIRST + 2))?.unwrap();
        tx.items.upsert(FIRST + 2, ItemRow { weapon: CELL.into(), ..row })
    })
    .unwrap();
    let axis = [0.0, 0.0, -1.0];
    let from = [0, 1, 2].map(|k| CHEST[k] - axis[k] * 10_000.0);
    let round = fired(&db, from, axis, 70_000, 40);
    let before = voxels(&db);
    let req = Request { weapon: CELL.into(), ..shot_req(CHEST, axis, 70_000, 100.0, 700.0) };
    crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
    let after = voxels(&db);
    let removed = before.keys().filter(|k| !after.contains_key(*k)).count();
    let charred = after.values().filter(|v| v.state == crate::schema::VoxelState::Charred).count();
    let wounds = db.read(|r| -> fold3::Result<usize> { Ok(r.wounds.iter().filter(|w| matches!(w, Ok((k, _)) if k.0 == CLONE)).count()) }).unwrap();
    assert!(removed > 0, "it bores in");
    assert!(charred > 0, "it chars round its track");
    assert_eq!(wounds, 0, "no bleeding wound");
}

/// (Modern guns, slice 2b) A beam's pulse bores a wider hole than a bolt,
/// straight through the chest, and seals it as it goes: no bleeding wound.
#[test]
fn a_beam_pulse_bores_through_without_a_bleeding_wound() {
    let bore = |weapon: &str, speed: i64| {
        let db = arena();
        db.write(|tx| {
            let row = tx.items.get(&(FIRST + 2))?.unwrap();
            tx.items.upsert(FIRST + 2, ItemRow { weapon: weapon.into(), ..row })
        })
        .unwrap();
        let axis = [0.0, 0.0, -1.0];
        let from = [0, 1, 2].map(|k| CHEST[k] - axis[k] * 10_000.0);
        let round = fired(&db, from, axis, speed, 40);
        let before = voxels(&db);
        let req = Request { weapon: weapon.into(), ..shot_req(CHEST, axis, speed, 100.0, 700.0) };
        crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
        let after = voxels(&db);
        let wounds = db.read(|r| -> fold3::Result<usize> { Ok(r.wounds.iter().filter(|w| matches!(w, Ok((k, _)) if k.0 == CLONE)).count()) }).unwrap();
        (before.keys().filter(|k| !after.contains_key(*k)).count(), wounds)
    };
    let (bolt, _) = bore(CELL, 70_000);
    let (beam, wounds) = bore(BEAM_PULSE, 1_500_000);
    assert!(beam > bolt, "the beam bores more ({beam}) than a bolt ({bolt})");
    assert_eq!(wounds, 0, "no bleeding wound");
}

/// Times judging four rifle rounds into power armour at the chest (run
/// with --ignored --nocapture; the server's own tally is "shots:" lines).
#[test]
#[ignore]
fn shot_profile() {
    let db = arena();
    crate::armour::choose(&db, CLONE, crate::armour::POWER).unwrap();
    let (round_w, first, speed) = (RIFLE_ROUND, FIRST + 144, 830_000i64);
    for shot in 0..4u64 {
        let round = first + shot as ItemId;
        let off = [[0.0, 0.0], [20.0, 0.0], [0.0, 20.0], [-20.0, 0.0]][shot as usize];
        let entry = [CHEST[0] + off[0], CHEST[1] + off[1], CHEST[2]];
        let from = [0, 1, 2].map(|k| entry[k] - FORE[k] * 10_000.0);
        db.write(|tx| {
            bodies::move_item(tx, round, Place::Flying { by: PLAYER })?;
            tx.loosed.upsert(round, Loosed { by: PLAYER, at_ms: T0 + shot * 1000 - 40, speed_mm_s: speed as i32, from: from.map(|c| c as i32), vel: FORE.map(|c| (c * speed as f64) as i32) })
        })
        .unwrap();
        let mut req = shot_req(entry, FORE, speed, 100.0, 700.0);
        req.weapon = round_w.into();
        let t = std::time::Instant::now();
        let s = crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0 + shot * 1000);
        println!("shot {shot}: {:?} {} us", s.as_ref().map(|s| s.momentum), t.elapsed().as_micros());
    }
}

/// Times judging beam pulses and rifle rounds into power armour at the
/// chest, one after another (run with --ignored --nocapture).
#[test]
#[ignore]
fn beam_profile() {
    for (weapon, speed) in [(RIFLE_ROUND, 830_000i64), (BEAM_PULSE, 1_500_000)] {
        let db = arena();
        crate::armour::choose(&db, CLONE, crate::armour::POWER).unwrap();
        for shot in 0..6u64 {
            let round = FIRST + 2;
            db.write(|tx| {
                let row = tx.items.get(&round)?.unwrap();
                tx.items.upsert(round, ItemRow { weapon: weapon.into(), ..row })
            })
            .unwrap();
            let off = [[0.0, 0.0], [40.0, 0.0], [0.0, 40.0], [-40.0, 0.0], [0.0, -40.0], [40.0, 40.0]][shot as usize];
            let axis = [0.0, 0.0, -1.0];
            let entry = [CHEST[0] + off[0], CHEST[1] + off[1], CHEST[2]];
            let from = [0, 1, 2].map(|k| entry[k] - axis[k] * 10_000.0);
            let round = fired(&db, from, axis, speed, 40);
            let req = Request { weapon: weapon.into(), ..shot_req(entry, axis, speed, 100.0, 700.0) };
            let t = std::time::Instant::now();
            let s = crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0 + shot * 50);
            println!("{weapon} {shot}: {:?} {} us", s.as_ref().map(|s| s.momentum), t.elapsed().as_micros());
        }
    }
}

/// (Crippling) What Shellshock's rounds do to a fighter, hit at random over
/// the front of the body: killed at once, knocked out, a hand or a leg
/// stopped, bleeding (and how long to faint and to die, unbandaged), or
/// nothing. Run with `--ignored --nocapture`; `SURVEY_N` shots each (40),
/// `SURVEY_SUITS` (power,tactical,swat,bare), `SURVEY_GUNS`
/// (pistol,rifle,pellet,carbine).
#[test]
#[ignore]
fn cripple_survey() {
    use crate::caps::{CONSCIOUS, GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT};
    let n: usize = std::env::var("SURVEY_N").ok().and_then(|s| s.parse().ok()).unwrap_or(40);
    let suits = std::env::var("SURVEY_SUITS").unwrap_or_else(|_| "power,tactical,swat,bare".into());
    let guns = std::env::var("SURVEY_GUNS").unwrap_or_else(|_| "pistol,rifle,pellet,carbine".into());
    // the clone's front silhouette, as posed
    let placed: Vec<crate::pose::Placed> = arena().read(|r| crate::pose::place(r, CLONE, &clone_pose())).unwrap();
    let mut cols: BTreeMap<(i32, i32), (f32, u8)> = BTreeMap::new();
    for p in &placed {
        let k = ((p.world_mm[0] / 20.0).floor() as i32, (p.world_mm[1] / 20.0).floor() as i32);
        let e = cols.entry(k).or_insert((f32::INFINITY, p.key.part));
        if p.world_mm[2] < e.0 {
            *e = (p.world_mm[2], p.key.part);
        }
    }
    let cols: Vec<((i32, i32), (f32, u8))> = cols.into_iter().collect();
    let mut seed: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut rand = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    let aims: Vec<([f64; 3], u8)> = (0..n)
        .map(|_| {
            let ((cx, cy), (z, part)) = cols[(rand() % cols.len() as u64) as usize];
            let jx = (rand() % 20) as f64;
            let jy = (rand() % 20) as f64;
            ([f64::from(cx) * 20.0 + jx, f64::from(cy) * 20.0 + jy, f64::from(z) - 150.0], part)
        })
        .collect();
    let knobs: Vec<(String, i64)> = std::env::var("PROBE_KNOBS")
        .unwrap_or_default()
        .split(',')
        .filter(|kv| !kv.is_empty())
        .map(|kv| {
            let (k, v) = kv.split_once('=').unwrap();
            (k.to_string(), v.parse().unwrap())
        })
        .collect();
    for suit in suits.split(',') {
        for gun in guns.split(',') {
            let (weapon, speed) = match gun {
                "pistol" => (ROUND, AT_10),
                "rifle" => (RIFLE_ROUND, 830_000),
                "pellet" => (PELLET, 390_000),
                "carbine" => (CARBINE_ROUND, 730_000),
                "heavy" => (HEAVY_ROUND, 430_000),
                "sniper" => (SNIPER_ROUND, 860_000),
                other => panic!("no gun {other}"),
            };
            let mut tally: BTreeMap<&str, usize> = BTreeMap::new();
            let mut bleed_s: Vec<f64> = Vec::new();
            let mut lines = Vec::new();
            for (aim, part) in &aims {
                let db = arena();
                match suit {
                    "power" => crate::armour::choose(&db, CLONE, crate::armour::POWER).unwrap(),
                    "tactical" => crate::outfits::dress(&db, CLONE, "tactical").unwrap(),
                    "swat" => crate::outfits::dress(&db, CLONE, "response-swat").unwrap(),
                    "bare" => {}
                    other => panic!("no suit {other}"),
                }
                for (k, v) in &knobs {
                    crate::tuning::set(&db, k, *v).unwrap();
                }
                db.write(|tx| {
                    let row = tx.items.get(&(FIRST + 2))?.unwrap();
                    tx.items.upsert(FIRST + 2, ItemRow { weapon: weapon.into(), ..row })
                })
                .unwrap();
                let from = [0, 1, 2].map(|k| aim[k] - FORE[k] * 10_000.0);
                let round = fired(&db, from, FORE, speed, 40);
                let req = Request { weapon: weapon.into(), span_ms: (1000.0 * 1000.0 / speed as f64).ceil() as i32 + 1, ..shot_req(*aim, FORE, speed, 100.0, 900.0) };
                crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
                let read = |db: &Db<Arena>| {
                    db.read(|r| -> fold3::Result<(u8, Option<Death>, u64)> {
                        let (_, caps) = crate::caps::read(r, CLONE)?;
                        let drain = r.wounds.iter().filter_map(Result::ok).filter(|(k, _)| k.0 == CLONE).map(|(_, w)| crate::bandage::open_drain(&w)).sum();
                        Ok((caps, r.deaths.get(&CLONE)?, drain))
                    })
                    .unwrap()
                };
                let (caps, death, drain) = read(&db);
                let has = |b: u8| caps & (1 << b) != 0;
                let what = if let Some(d) = &death {
                    format!("killed ({:?})", d.cause)
                } else if !has(CONSCIOUS) {
                    "knocked out".into()
                } else {
                    let mut w = Vec::new();
                    if !has(GRASP_LEFT) || !has(GRASP_RIGHT) {
                        w.push("hand stopped");
                    }
                    if !has(STAND_LEFT) || !has(STAND_RIGHT) {
                        w.push("leg stopped");
                    }
                    if drain > 0 {
                        w.push("bleeding");
                    }
                    if w.is_empty() { "nothing".into() } else { w.join(" + ") }
                };
                // unbandaged: when it faints, when it dies
                let mut faint = None;
                let mut died = None;
                if death.is_none() && drain > 0 {
                    let mut t = T0;
                    while t < T0 + 240_000 && died.is_none() {
                        t += 500;
                        crate::blood::pulse(&db, &[CLONE], t).unwrap();
                        let (caps, d, _) = read(&db);
                        if faint.is_none() && caps & (1 << CONSCIOUS) == 0 {
                            faint = Some((t - T0) as f64 / 1000.0);
                        }
                        if d.is_some() {
                            died = Some((t - T0) as f64 / 1000.0);
                        }
                    }
                    if let Some(s) = died {
                        bleed_s.push(s);
                    }
                }
                let key: &'static str = Box::leak(what.clone().into_boxed_str());
                *tally.entry(key).or_default() += 1;
                lines.push(format!(
                    "    {:>14} {:<34} drain {:>6} µl/s faint {:>6} dies {:>6}",
                    crate::anatomy::PARTS[usize::from(*part)].id,
                    what,
                    drain,
                    faint.map_or("-".into(), |s| format!("{s:.1}s")),
                    died.map_or("-".into(), |s| format!("{s:.1}s"))
                ));
            }
            bleed_s.sort_by(f64::total_cmp);
            println!("== {suit} / {gun}: {n} shots");
            for (k, v) in &tally {
                println!("  {v:>3} {k}");
            }
            if !bleed_s.is_empty() {
                println!("  bled to death (unbandaged): {} of them, median {:.1}s, min {:.1}s", bleed_s.len(), bleed_s[bleed_s.len() / 2], bleed_s[0]);
            }
            if std::env::var("SURVEY_LINES").is_ok() {
                for l in &lines {
                    println!("{l}");
                }
            }
        }
    }
}

/// A round pushes its body by its true momentum, what it left in the
/// body over the body's mass: a pistol round at point blank (most of it
/// going on through) barely rocks a man; it once threw him 2.5 m/s.
#[test]
fn a_round_barely_pushes_its_body() {
    let db = arena();
    let from = [0, 1, 2].map(|k| CHEST[k] - FORE[k] * 10_000.0);
    let round = fired(&db, from, FORE, POINT_BLANK, 40);
    let req = shot_req(CHEST, FORE, POINT_BLANK, 100.0, 700.0);
    let s = crate::strike::apply_shot(&db, round, &req, &Winds::full(), T0).unwrap();
    let v = s.shoves.iter().find(|(b, _)| *b == CLONE).map_or(0, |(_, v)| v[0].abs().max(v[1].abs()));
    println!("pistol point blank chest: momentum {}, stopped {}, shove {v} mm/s, {:?}", s.momentum, s.stopped_pm, s.shoves);
    assert!(v < 100, "a round shoved its body {v} mm/s");
}

/// A revolver in each hand: each fires at its own cycle, whatever the other
/// does, and each is reloaded by its own hand's lines.
#[test]
fn two_guns_fire_and_reload_each_on_its_own() {
    let db = arena();
    let guns = db.write(|tx| {
        bodies::move_item(tx, 1, Place::Rack(0))?;
        let mut guns = Vec::new();
        for hand in [RIGHT, LEFT] {
            let gun = arm(tx, PLAYER, REVOLVER, hand)?;
            bodies::set_grip(tx, PLAYER, gun, 1, hand)?;
            guns.push(gun);
        }
        Ok(guns)
    }).unwrap();
    let g = row(REVOLVER).unwrap();
    let loaded = |gun| -> Vec<ItemId> { db.read(|r| rounds(r, gun)).unwrap().into_iter().filter(|(s, _)| *s < g.mag).map(|(_, id)| id).collect() };
    let shoot = |gun, t| {
        fire(&db, &Fire { body: PLAYER, round: loaded(gun)[0], from: [0, 1500, 5000], dir: [0, 0, -1000], body_mm_s: [0; 3], charged: false }, t)
    };
    assert_ne!(guns[0], guns[1]);
    assert_eq!((loaded(guns[0]).len(), loaded(guns[1]).len()), (usize::from(g.mag), usize::from(g.mag)));
    for gun in &guns {
        shoot(*gun, T0).unwrap();
        assert!(shoot(*gun, T0 + 20).unwrap_err().contains("fires again"));
    }
    shoot(guns[0], T0 + g.cycle_ms as u64).unwrap();
    // the left one's reload: nothing fires during it, and only it is filled
    let t = T0 + 5_000;
    reload_start(&db, PLAYER, Some(LEFT), t).unwrap();
    for gun in &guns {
        assert!(shoot(*gun, t + 10).unwrap_err().contains("reloading"));
    }
    reload_done(&db, PLAYER, Some(LEFT), t + 20_000).unwrap();
    assert_eq!((loaded(guns[0]).len(), loaded(guns[1]).len()), (usize::from(g.mag) - 2, usize::from(g.mag)));
}
