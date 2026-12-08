//! Throwing, slice 1: the throw judged, the speeds by weapon and body, and
//! thrown things landing by the bow's rules.

use super::*;
use crate::anatomy::{LEFT_LEG, TORSO};
use crate::pose::Pose;
use crate::schema::{Tissue, VoxelKey, VoxelRow};
use crate::strike::{Placement, Request, Sample, Target, Winds};
use std::collections::BTreeMap;

const T0: u64 = 1_000_000;
const FORE: [f64; 3] = [0.0, 0.0, 1.0];
const CHEST: [f64; 3] = [60.0, 1310.0, -1640.0];
/// Seed items: the player's sword, the mace, the spear, the dagger, the
/// round and the kite shields.
const SWORD: ItemId = 1;
const MACE: ItemId = 3;
const SPEAR: ItemId = 5;
const DAGGER: ItemId = 6;

fn arena() -> Db<Arena> {
    let db = crate::schema::memory();
    bodies::ensure_spawned_without_shield(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    // (the clone's sword out of the way: it lies on the floor)
    db.write(|tx| bodies::put_on_floor(tx, 2, CLONE, 0, [0; 6]).map(|_| ())).unwrap();
    db
}

fn clone_pose() -> Pose {
    Pose::rest([0, 0, -1500], 0)
}

fn at(db: &Db<Arena>, item: ItemId) -> Place {
    db.read(|r| -> fold3::Result<Place> { Ok(r.items.get(&item)?.unwrap().at) }).unwrap()
}

/// The player holding `item` in its own grip (the sword put home first).
fn holding(item: ItemId) -> Db<Arena> {
    let db = arena();
    db.write(|tx| {
        bodies::move_item(tx, SWORD, Place::Rack(0))?;
        bodies::move_item(tx, item, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    db
}

fn weapon_of(db: &Db<Arena>, name: &str) -> Weapon {
    db.read(|r| r.weapons.get(&name.to_string())).unwrap().unwrap()
}

/// The full-wind-up speed of weapon `name` thrown by `body`'s build in its
/// own grip, mm/s.
fn speed(db: &Db<Arena>, body: BodyId, name: &str) -> i64 {
    let w = weapon_of(db, name);
    let hands: Vec<u8> = if w.hands >= 2 { vec![LEFT, RIGHT] } else { vec![RIGHT] };
    db.read(|r| {
        let k = Knobs::read(r)?;
        speed_of(r, body, &w, &hands, &k)
    })
    .unwrap()
}

/// The design's section 3: the default body throws about the first
/// design's figures (dagger 18 m/s, sword 11, mace 10; the spear and the
/// shield, whose seed masses are heavier than those figures assume, come
/// out slower: see the design's "what was built"); a heavy two-handed
/// thing slower than a light one-handed one in the same hands; a stronger
/// body throws everything faster, as √ its muscle.
#[test]
fn the_speeds_by_weapon_and_body() {
    let db = arena();
    let mut table = Vec::new();
    for (name, _) in crate::arms::THROWS {
        table.push((name, speed(&db, PLAYER, name)));
    }
    for (name, v) in &table {
        println!("{name:20} {:5.1} m/s", *v as f64 / 1000.0);
    }
    let of = |n: &str| table.iter().find(|(m, _)| *m == n).unwrap().1;
    assert!((17_500..=19_500).contains(&of("dagger")), "dagger {}", of("dagger"));
    assert!((10_000..=12_000).contains(&of("broadsword")), "sword {}", of("broadsword"));
    assert!((9_000..=11_000).contains(&of("mace")), "mace {}", of("mace"));
    assert!((12_500..=17_000).contains(&of("spear")), "spear {}", of("spear"));
    assert!((6_500..=9_500).contains(&of("round-shield")), "round shield {}", of("round-shield"));
    assert!(of("dagger") > of("broadsword") && of("broadsword") > of("mace") && of("mace") > of("round-shield"));
    assert!(of("kite-shield") < of("round-shield"));
    // the same thing in one hand and in two: two push as two
    let w = weapon_of(&db, "spear");
    let (one, two) = db
        .read(|r| -> fold3::Result<(i64, i64)> {
            let k = Knobs::read(r)?;
            Ok((speed_of(r, PLAYER, &w, &[RIGHT], &k)?, speed_of(r, PLAYER, &w, &[LEFT, RIGHT], &k)?))
        })
        .unwrap();
    assert!(two > one * 14 / 10 && two < one * 15 / 10, "one hand {one}, two {two}");
    // a stronger body: the muscled build (muscle 2000) throws each √2 faster
    db.write(|tx| crate::build::write(tx, PLAYER, &crate::build::named("muscled").unwrap())).unwrap();
    for (name, v) in &table {
        let strong = speed(&db, PLAYER, name);
        println!("{name:20} muscled {:5.1} m/s", strong as f64 / 1000.0);
        assert!((strong * 1000 / v - 1414).abs() <= 3, "{name}: {v} -> {strong}");
    }
}

/// The wind-up and the throw are judged by the server's clock and the
/// body's state: no throw without a wind-up or under a quarter of one;
/// the share is held to the clock's; not what is not thrown, nor while
/// guarding, mid-swing or holding nothing. A throw puts the thing in
/// flight out of the hand, at the speed its wind-up gives.
#[test]
fn the_throw_is_judged_by_the_server() {
    let db = holding(DAGGER);
    let t = |share_pm: i32| Throw { body: PLAYER, hand: RIGHT, share_pm, from: [0, 1500, -4000], dir: [0, 0, 1000], body_mm_s: [0, 0, 0] };
    assert_eq!(throw(&db, &t(1000), T0), Err("not winding up".into()));
    assert_eq!(wind_up(&db, PLAYER, LEFT, T0), Err("hand 0 holds nothing".into()));
    wind_up(&db, PLAYER, RIGHT, T0).unwrap();
    // 100 ms of a 600 ms wind-up is a sixth: under a quarter
    assert!(throw(&db, &t(1000), T0 + 100).unwrap_err().starts_with("wound up 166 of 1000"));
    // the claim is held to the clock: 300 ms is half
    let (item, half) = throw(&db, &t(1000), T0 + 300).unwrap();
    assert_eq!(item, DAGGER);
    let full = speed(&db, PLAYER, "dagger");
    assert!((i64::from(half) - full / 2).abs() <= 2, "{half} against {full}");
    assert_eq!(at(&db, DAGGER), Place::Flying { by: PLAYER });
    assert_eq!(db.read(|r| r.holds.get(&(PLAYER, RIGHT))).unwrap(), None);
    assert!(db.read(|r| r.loosed.get(&DAGGER)).unwrap().is_some());
    // the wind-up is spent
    assert_eq!(throw(&db, &t(1000), T0 + 400), Err("hand 1 holds nothing".into()));
    // the gloves are not thrown
    let db = arena();
    db.write(|tx| {
        bodies::move_item(tx, SWORD, Place::Rack(0))?;
        bodies::move_item(tx, 7, Place::Worn { body: PLAYER })
    })
    .unwrap();
    assert_eq!(wind_up(&db, PLAYER, RIGHT, T0), Err("the gloves is not thrown".into()));
    // guarding: none
    let db = holding(DAGGER);
    crate::guard::set(&db, PLAYER, true, T0).unwrap();
    assert_eq!(wind_up(&db, PLAYER, RIGHT, T0 + 10), Err("blocking".into()));
}

/// A two-handed hold throws with both hands' push, from either button.
#[test]
fn a_two_handed_hold_throws_with_both_hands() {
    let db = holding(SPEAR);
    assert_eq!(db.read(|r| r.holds.get(&(PLAYER, LEFT))).unwrap(), Some(SPEAR));
    wind_up(&db, PLAYER, LEFT, T0).unwrap();
    let (_, v) = throw(&db, &Throw { body: PLAYER, hand: LEFT, share_pm: 1000, from: [0, 1500, 0], dir: [0, 0, 1000], body_mm_s: [0, 0, 0] }, T0 + 600).unwrap();
    assert_eq!(i64::from(v), speed(&db, PLAYER, "spear"));
    assert_eq!(db.read(|r| r.holds.get(&(PLAYER, LEFT))).unwrap(), None);
    assert_eq!(db.read(|r| r.holds.get(&(PLAYER, RIGHT))).unwrap(), None);
}

// ---- landing ----

/// `item` in flight from the player, thrown `ago_ms` before T0 from
/// `from` at `speed` (mm/s) along `axis`.
fn in_flight(db: &Db<Arena>, item: ItemId, from: [f64; 3], axis: [f64; 3], speed: i64, ago_ms: u64) {
    db.write(|tx| {
        bodies::move_item(tx, item, Place::Flying { by: PLAYER })?;
        tx.loosed.upsert(
            item,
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
}

/// The `shot` line of thrown `weapon` (its row `w`) whose balance point
/// runs from `before` mm short of `entry` to `after` past it along `axis`
/// at `speed` mm/s, the weapon's way `way(s)` at each step (unit, base to
/// tip; `s` mm along), `variant` leading. The tip leads into `entry` for
/// a point first.
#[allow(clippy::too_many_arguments)]
fn throw_req(w: &Weapon, name: &str, entry: [f64; 3], axis: [f64; 3], speed: i64, way: &dyn Fn(f64) -> [f64; 3], variant: &str, balance: f64) -> Request {
    let n = 33;
    let (before, after) = (150.0, 600.0);
    let len = f64::from(w.length_mm);
    let path: Vec<Sample> = (0..n)
        .map(|i| {
            let s = -before + (before + after) * i as f64 / (n - 1) as f64;
            let c = [0, 1, 2].map(|k| entry[k] + axis[k] * s);
            let d = way(s);
            let base = [0, 1, 2].map(|k| (c[k] - d[k] * balance) as f32);
            let tip = [0, 1, 2].map(|k| (c[k] + d[k] * (len - balance)) as f32);
            Sample { base, tip }
        })
        .collect();
    let span_ms = ((before + after) / speed as f64 * 1000.0).round().max(1.0) as i32;
    Request {
        attacker: PLAYER,
        weapon: name.into(),
        attack: ATTACK.into(),
        variant: variant.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms,
        path,
        targets: vec![Target { body: CLONE, at: Placement::Posed(clone_pose()) }],
        weapons: Vec::new(),
        hand: None,
    }
}

struct Landed {
    momentum: i32,
    removed: Vec<([f32; 3], Tissue)>,
    crushed: Vec<Tissue>,
    /// Bruised: marked and not crushed.
    bruised: usize,
    place: Place,
    /// (slice 3) The clone's broken bones after.
    breaks: usize,
}

fn voxels(db: &Db<Arena>) -> BTreeMap<VoxelKey, VoxelRow> {
    db.read(|r| {
        let lo = VoxelKey { body: CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
        let hi = VoxelKey { body: CLONE, part: 255, x: i16::MAX, y: i16::MAX, z: i16::MAX };
        r.voxels.range(lo..=hi).collect::<fold3::Result<_>>()
    })
    .unwrap()
}

/// Thrown `item` (weapon `name`) into the clone, the balance point at
/// `speed` along `axis` through `entry` (where its balance point would be
/// as its lead meets the body), its way `way`, from `metres` back; the
/// arena first set up by `setup`.
#[allow(clippy::too_many_arguments)]
fn hurl(item: ItemId, name: &str, entry: [f64; 3], axis: [f64; 3], speed: i64, way: &dyn Fn(f64) -> [f64; 3], variant: &str, setup: &dyn Fn(&Db<Arena>)) -> Landed {
    let db = arena();
    setup(&db);
    let w = weapon_of(&db, name);
    let balance = db.read(|r| balance_in(r, &w)).unwrap();
    let metres = 5.0;
    let from = [0, 1, 2].map(|k| entry[k] - axis[k] * metres * 1000.0);
    in_flight(&db, item, from, axis, speed, (metres * 1000.0 / speed as f64 * 1000.0) as u64);
    let before = voxels(&db);
    let world: BTreeMap<VoxelKey, [f32; 3]> = db
        .read(|r| crate::pose::place(r, CLONE, &clone_pose()))
        .unwrap()
        .into_iter()
        .map(|p| (p.key, p.world_mm))
        .collect();
    let req = throw_req(&w, name, entry, axis, speed, way, variant, balance);
    let s = crate::strike::apply_shot(&db, item, &req, &Winds::full(), T0).unwrap();
    let after = voxels(&db);
    let (mut removed, mut crushed, mut bruised) = (Vec::new(), Vec::new(), 0);
    for (k, v) in &before {
        match after.get(k) {
            None => removed.push((world.get(k).copied().unwrap_or([0.0; 3]), v.tissue)),
            Some(a) if a.state != v.state => crushed.push(v.tissue),
            Some(a) if a.mark != v.mark => bruised += 1,
            _ => {}
        }
    }
    let breaks = db.read(|r| -> fold3::Result<usize> { Ok(r.breaks.iter().filter(|b| matches!(b, Ok(((CLONE, _, _), _)))).count()) }).unwrap();
    Landed { momentum: s.momentum, removed, crushed, bruised, place: at(&db, item), breaks }
}

fn organ(t: Tissue) -> bool {
    matches!(t, Tissue::Lung | Tissue::Heart | Tissue::Liver | Tissue::Stomach | Tissue::Spleen | Tissue::Intestine)
}

/// A point-first thing's way: its flight's.
fn along(axis: [f64; 3]) -> impl Fn(f64) -> [f64; 3] {
    move |_| axis
}

/// The middle (x, y) of the front of the clone's `part` (its voxels of
/// `pick`), and the z where its front skin is there, 15 mm short.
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

/// Where the balance point is when the tip of a point-first `name` is at
/// `tip` along `axis`.
fn balance_behind(name: &str, tip: [f64; 3], axis: [f64; 3]) -> [f64; 3] {
    let db = arena();
    let w = weapon_of(&db, name);
    let b = db.read(|r| balance_in(r, &w)).unwrap();
    let back = f64::from(w.length_mm) - b;
    [0, 1, 2].map(|k| tip[k] - axis[k] * back)
}

/// A spear thrown at full wind-up by the default body goes through a bare
/// chest into a lung or the heart, and stays in it.
#[test]
fn a_thrown_spear_goes_through_a_bare_chest() {
    let db = arena();
    let v = speed(&db, PLAYER, "spear");
    let l = hurl(SPEAR, "spear", balance_behind("spear", CHEST, FORE), FORE, v, &along(FORE), "point", &|_| {});
    println!(
        "spear chest at {v} mm/s: momentum {}, removed {} ({:?} organs)",
        l.momentum,
        l.removed.len(),
        l.removed.iter().filter(|(_, t)| organ(*t)).map(|(_, t)| *t).collect::<Vec<_>>()
    );
    assert!(l.removed.iter().any(|(_, t)| matches!(t, Tissue::Lung | Tissue::Heart)), "a lung or the heart");
    assert!(l.removed.iter().any(|(w, _)| f64::from(w[2]) > CHEST[2] + 200.0), "through the chest");
    assert!(matches!(l.place, Place::Lodged { body: CLONE, part: TORSO, .. }), "{:?}", l.place);
}

/// A thrown spear into the thigh stays in the leg (the limp is the
/// browser's, by the lodged rules); pulled out with E it goes to the
/// puller's free hands.
#[test]
fn a_thrown_spear_lodges_in_a_thigh_and_is_pulled_into_the_hand() {
    let thigh = front_of(LEFT_LEG, |k| crate::rig::bone_of(LEFT_LEG, k.y) == LEFT_LEG as usize);
    let db = arena();
    let v = speed(&db, PLAYER, "spear");
    let w = weapon_of(&db, "spear");
    let balance = db.read(|r| balance_in(r, &w)).unwrap();
    let entry = balance_behind("spear", thigh, FORE);
    in_flight(&db, SPEAR, [0, 1, 2].map(|k| entry[k] - FORE[k] * 5000.0), FORE, v, 800);
    let req = throw_req(&w, "spear", entry, FORE, v, &along(FORE), "point", balance);
    let s = crate::strike::apply_shot(&db, SPEAR, &req, &Winds::full(), T0).unwrap();
    println!("spear thigh at {v} mm/s: momentum {} place {:?}", s.momentum, at(&db, SPEAR));
    assert!(matches!(at(&db, SPEAR), Place::Lodged { body: CLONE, part: LEFT_LEG, .. }), "{:?}", at(&db, SPEAR));
    // the clone (its sword on the floor, its hands free) pulls it out
    crate::lodged::start(&db, CLONE, T0 + 10).unwrap();
    crate::lodged::finish(&db, CLONE, T0 + 2000, [0, -1000]).unwrap();
    assert_eq!(at(&db, SPEAR), Place::Held { body: CLONE, hand: RIGHT });
    assert_eq!(db.read(|r| r.holds.get(&(CLONE, LEFT))).unwrap(), Some(SPEAR));
}

/// A sword arriving flat (its blade broadside to its flight, the flat
/// leading: the `blunt` variant) is a blow: it opens nothing with an edge,
/// and falls to the floor as a dropped item. The same sword arriving edge
/// first cuts.
#[test]
fn a_thrown_sword_landing_flat_is_a_blow() {
    let db = arena();
    let v = speed(&db, PLAYER, "broadsword");
    // broadside: the blade across the flight, level
    let across = |_: f64| [1.0, 0.0, 0.0];
    let w = weapon_of(&db, "broadsword");
    let b = db.read(|r| balance_in(r, &w)).unwrap();
    let entry = [CHEST[0] - (f64::from(w.length_mm) / 2.0 - b), CHEST[1], CHEST[2]];
    let flat = hurl(SWORD, "broadsword", entry, FORE, v, &across, "blunt", &|_| {});
    let edge = hurl(SWORD, "broadsword", entry, FORE, v, &across, "edge", &|_| {});
    println!(
        "sword flat at {v}: momentum {}, removed {:?}, crushed {:?}, bruised {}; edge: removed {}",
        flat.momentum,
        flat.removed.iter().map(|(_, t)| *t).collect::<Vec<_>>(),
        flat.crushed,
        flat.bruised,
        edge.removed.len()
    );
    assert!(flat.removed.is_empty(), "the flat opens nothing");
    assert!(!edge.removed.is_empty(), "the edge cuts");
    assert!(flat.bruised + flat.crushed.len() > 0, "a blow lands");
    assert!(matches!(flat.place, Place::Floor(_)), "{:?}", flat.place);
}

/// A dagger thrown at full wind-up into plate: square on, by the angle
/// rule and plate's share it goes through into the body; well off square
/// it skids off and falls, the flesh untouched.
#[test]
fn a_thrown_dagger_into_plate_square_on_and_at_an_angle() {
    use crate::armour::LIGHT_PLATE;
    let db = arena();
    let v = speed(&db, PLAYER, "dagger");
    let suited = |db: &Db<Arena>| crate::armour::choose(db, CLONE, LIGHT_PLATE).unwrap();
    let square = hurl(DAGGER, "dagger", balance_behind("dagger", CHEST, FORE), FORE, v, &along(FORE), "point", &suited);
    let a = 70f64.to_radians();
    let slant = [0.0, -a.sin(), a.cos()];
    let off = hurl(DAGGER, "dagger", balance_behind("dagger", CHEST, slant), slant, v, &along(slant), "point", &suited);
    let bare = hurl(DAGGER, "dagger", balance_behind("dagger", CHEST, FORE), FORE, v, &along(FORE), "point", &|_| {});
    println!(
        "dagger at {v}: square on plate removed {:?} {:?}; 70° removed {} {:?}; bare removed {}",
        square.removed.iter().map(|(_, t)| *t).collect::<Vec<_>>(),
        square.place,
        off.removed.len(),
        off.place,
        bare.removed.len()
    );
    assert!(!square.removed.is_empty(), "square on: through the plate into the body");
    assert!(square.removed.len() <= bare.removed.len(), "no deeper than bare");
    assert!(off.removed.is_empty() && off.crushed.is_empty(), "70°: skids");
    assert!(matches!(off.place, Place::Floor(_)), "{:?}", off.place);
}

/// A dagger thrown at the round wooden shield goes through its board and
/// stays in it; an edge or a blunt face does not.
#[test]
fn a_thrown_dagger_goes_through_a_round_shield() {
    let shield_setup = |db: &Db<Arena>| {
        db.write(|tx| bodies::move_item(tx, 8, Place::Held { body: CLONE, hand: LEFT })).unwrap();
    };
    let db = arena();
    shield_setup(&db);
    let solid = db
        .write(|tx| {
            let held = crate::wield::held_by(tx, CLONE)?;
            let h: Vec<crate::wield::Held<'_>> = held.iter().map(|h| h.held()).collect();
            Ok(crate::wield::solids(&clone_pose().clamped(), &h).into_iter().find(|s| s.plate.is_some()).unwrap())
        })
        .unwrap();
    let c = solid.plate.unwrap().corners;
    let n = c.len() as f64;
    let mid = [0, 1, 2].map(|k| c.iter().map(|p| f64::from(p[k])).sum::<f64>() / n);
    let f = |i: usize| c[i].map(f64::from);
    let (u, w) = ([0, 1, 2].map(|k| f(1)[k] - f(0)[k]), [0, 1, 2].map(|k| f(2)[k] - f(0)[k]));
    let cr = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    let l = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt();
    let mut nrm = cr.map(|x| x / l);
    if mid[0] * nrm[0] + (mid[2] + 1500.0) * nrm[2] < 0.0 {
        nrm = nrm.map(|x| -x);
    }
    let axis = nrm.map(|x| -x);
    let v = speed(&db, PLAYER, "dagger");
    let point = hurl(DAGGER, "dagger", balance_behind("dagger", mid, axis), axis, v, &along(axis), "point", &shield_setup);
    println!("dagger into the round shield: {:?}, {} removed behind", point.place, point.removed.len());
    assert!(matches!(point.place, Place::InShield { item: 8, .. }), "{:?}", point.place);
    let sword = speed(&db, PLAYER, "broadsword");
    let flat = hurl(SWORD, "broadsword", mid, axis, sword, &|_| [1.0, 0.0, 0.0], "blunt", &shield_setup);
    assert!(flat.removed.is_empty(), "a flat blade is stopped by the shield");
    assert!(matches!(flat.place, Place::Floor(_)), "{:?}", flat.place);
}

/// A thrown thing that met nothing lands in the room: a `land` line puts it
/// on the floor as a dropped item, falling (or stuck: at rest); refused
/// unless it is in flight.
#[test]
fn a_thrown_thing_lands_on_the_floor() {
    let db = arena();
    in_flight(&db, MACE, [0.0, 1500.0, 0.0], FORE, 9000, 300);
    land(&db, MACE, [100, 50, 2000, 0, 0, 0, 10000], false, T0).unwrap();
    let Place::Floor(piece) = at(&db, MACE) else { panic!("{:?}", at(&db, MACE)) };
    let p = db.read(|r| r.pieces.get(&piece)).unwrap().unwrap();
    assert_eq!((p.at, p.rested), ([100, 50, 2000, 0, 0, 0, 10000], false));
    assert!(db.read(|r| r.loosed.get(&MACE)).unwrap().is_none());
    assert_eq!(land(&db, MACE, [0, 50, 0, 0, 0, 0, 10000], true, T0), Err(format!("item {MACE} is not in flight")));
    in_flight(&db, DAGGER, [0.0, 1500.0, 0.0], FORE, 9000, 300);
    land(&db, DAGGER, [0, -40, 3000, 0, 0, 0, 10000], true, T0).unwrap();
    let Place::Floor(piece) = at(&db, DAGGER) else { panic!() };
    assert!(db.read(|r| r.pieces.get(&piece)).unwrap().unwrap().rested);
    // a page that reconnects: a thing still in flight falls where it was thrown
    in_flight(&db, SPEAR, [0.0, 1500.0, 0.0], FORE, 9000, 300);
    crate::shot::land_flying(&db).unwrap();
    assert!(matches!(at(&db, SPEAR), Place::Floor(_)), "{:?}", at(&db, SPEAR));
    // and R puts every thrown thing home
    in_flight(&db, SWORD, [0.0, 1500.0, 0.0], FORE, 9000, 300);
    crate::bodies::reset(&db).unwrap();
    assert_eq!(at(&db, SWORD), Place::Held { body: PLAYER, hand: RIGHT });
}

/// The `throws` rows: every weapon but the gloves, the fist and the arrow
/// has its family's shape (slice 3: the bow too).
#[test]
fn the_shapes_are_one_row_per_weapon() {
    let db = arena();
    let shape = |n: &str| db.read(|r| r.throws.get(&n.to_string())).unwrap().map(|t| t.shape);
    assert_eq!(shape("dagger"), Some(POINT));
    assert_eq!(shape("spear"), Some(POINT));
    assert_eq!(shape("broadsword"), Some(TUMBLE));
    assert_eq!(shape("sledgehammer"), Some(TUMBLE));
    assert_eq!(shape("kite-shield"), Some(FLAT));
    // (slice 3: the bow is thrown, end over end)
    assert_eq!(shape("bow"), Some(TUMBLE));
    for none in ["gloves", "fist", "arrow", "round", "heavy-round", "rifle-round"] {
        assert_eq!(shape(none), None, "{none}");
    }
    let weapons: Vec<String> = db.read(|r| r.weapons.iter().map(|w| w.map(|(k, _)| k)).collect::<fold3::Result<_>>()).unwrap();
    for w in weapons {
        if !["gloves", "fist", "bow", "arrow", "spear-1h", "round", "heavy-round", "rifle-round"].contains(&w.as_str()) {
            assert!(shape(&w).is_some(), "{w} has no shape");
        }
    }
}

/// The lines: `windup <body> <hand>`, `throw …`, and a `land` line's tenth
/// word for a thrown thing.
#[test]
fn the_throw_lines_parse() {
    use crate::wire::{ClientMsg, parse};
    assert!(matches!(parse("windup 1 0"), Ok(ClientMsg::WindUp(PLAYER, 0))));
    assert!(parse("windup 1 2").is_err());
    match parse("throw 2 1 800 0 1500 -4000 0 0 1000 10 0 -20") {
        Ok(ClientMsg::Throw(t)) => assert_eq!(
            t,
            Throw { body: CLONE, hand: 1, share_pm: 800, from: [0, 1500, -4000], dir: [0, 0, 1000], body_mm_s: [10, 0, -20] }
        ),
        _ => panic!("not a throw"),
    }
    assert!(parse("throw 1 1 800 0 1500").is_err());
    assert!(matches!(parse("land 6 1 2 3 0 0 0 10000 1"), Ok(ClientMsg::Landed(6, [1, 2, 3, 0, 0, 0, 10000], true))));
    assert!(matches!(parse("land 6 1 2 3 0 0 0 10000"), Ok(ClientMsg::Land(6, _))));
}

// ---- slice 3: the bow thrown ----

/// The player's bow (on its rack place, ten arrows in its quiver).
const BOW: ItemId = crate::shot::FIRST;

/// A bow thrown at full wind-up by the default body in both hands,
/// landing across (its stave level, broadside: a blunt face leading) with
/// its middle at `mid`; with `blow` its `throws` row's share of the blow
/// set to that first.
fn bow_across(mid: [f64; 3], blow: Option<i32>) -> (i64, Landed) {
    bow_across_at(mid, blow, 1000)
}

/// [`bow_across`] at `speed_pm` of the default body's speed.
fn bow_across_at(mid: [f64; 3], blow: Option<i32>, speed_pm: i64) -> (i64, Landed) {
    let db = arena();
    let v = speed(&db, PLAYER, "bow") * speed_pm / 1000;
    let w = weapon_of(&db, "bow");
    let b = db.read(|r| balance_in(r, &w)).unwrap();
    let entry = [mid[0] - (f64::from(w.length_mm) / 2.0 - b), mid[1], mid[2]];
    let set = move |db: &Db<Arena>| {
        if let Some(blow_pm) = blow {
            db.write(|tx| tx.throws.upsert(crate::shot::BOW.into(), crate::schema::ThrowRow { shape: TUMBLE, blow_pm })).unwrap();
        }
    };
    (v, hurl(BOW, "bow", entry, FORE, v, &|_| [1.0, 0.0, 0.0], "blunt", &set))
}

/// The design's section 9: the bow is thrown end over end, and its blow is
/// weak (its `throws` row's `blow_pm`, 200): a full-speed bow to a bare
/// head bruises it and never breaks a bone, crushes or opens anything; to
/// the chest the same; thrown by the muscled body (√2 faster) still no
/// more than a bruise. By the plain rule (1000) the same throw would land
/// about as a sword landing flat does (the eyes crushed). A thrown sword's
/// blow is unchanged by the new share (its row's is 1000).
#[test]
fn a_thrown_bow_lands_a_weak_blow() {
    let db = arena();
    assert_eq!(db.read(|r| r.throws.get(&crate::shot::BOW.to_string())).unwrap().map(|t| (t.shape, t.blow_pm)), Some((TUMBLE, 200)));
    assert_eq!(db.read(|r| r.throws.get(&"broadsword".to_string())).unwrap().map(|t| t.blow_pm), Some(1000));
    let head = front_of(crate::anatomy::HEAD, |_| true);
    let (v, h) = bow_across(head, None);
    let (_, h_plain) = bow_across(head, Some(1000));
    let (_, c) = bow_across(CHEST, None);
    let (_, c_plain) = bow_across(CHEST, Some(1000));
    let (_, strong) = bow_across_at(head, None, 1414);
    // the thrown sword's blow, flat at the chest, as slice 1 measured it
    let sv = speed(&db, PLAYER, "broadsword");
    let sw = weapon_of(&db, "broadsword");
    let sb = db.read(|r| balance_in(r, &sw)).unwrap();
    let s_entry = [CHEST[0] - (f64::from(sw.length_mm) / 2.0 - sb), CHEST[1], CHEST[2]];
    let sword = hurl(SWORD, "broadsword", s_entry, FORE, sv, &|_| [1.0, 0.0, 0.0], "blunt", &|_| {});
    let s_head = [head[0] - (f64::from(sw.length_mm) / 2.0 - sb), head[1], head[2]];
    let sword_head = hurl(SWORD, "broadsword", s_head, FORE, sv, &|_| [1.0, 0.0, 0.0], "blunt", &|_| {});
    let say = |n: &str, l: &Landed| {
        println!(
            "{n:24} momentum {:4}, removed {}, crushed {:?}, bruised {}, breaks {}",
            l.momentum,
            l.removed.len(),
            l.crushed,
            l.bruised,
            l.breaks
        )
    };
    println!("the bow thrown at {v} mm/s");
    say("bow, head", &h);
    say("bow, head (share 1000)", &h_plain);
    say("bow, chest", &c);
    say("bow, chest (share 1000)", &c_plain);
    say("bow, head, muscled", &strong);
    say("sword flat, chest", &sword);
    say("sword flat, head", &sword_head);
    // the bow: end over end, at about 20 m/s from two hands
    assert!((18_000..=23_000).contains(&v), "bow {v}");
    // its blow is the share of the plain one
    assert!((h.momentum * 1000 / h_plain.momentum.max(1) - 200).abs() <= 20, "{} of {}", h.momentum, h_plain.momentum);
    assert!(h.bruised > 0 && c.bruised > 0, "a blow lands: a bruise");
    for (n, l) in [("head", &h), ("chest", &c), ("head, muscled", &strong)] {
        assert!(l.removed.is_empty(), "{n}: opens nothing");
        assert!(l.crushed.is_empty(), "{n}: crushes nothing");
        assert_eq!(l.breaks, 0, "{n}: breaks nothing");
        assert!(matches!(l.place, Place::Floor(_)), "{n}: {:?}", l.place);
    }
    assert!(h.momentum < sword_head.momentum / 3, "weaker than a sword landing flat");
    // the sword is as slice 1 had it (its blow untouched by the share)
    assert!((470..=500).contains(&sword.momentum), "sword {}", sword.momentum);
}

/// The player holding its bow (ten arrows in its quiver).
fn with_bow() -> Db<Arena> {
    holding(BOW)
}

fn arrows_of(db: &Db<Arena>, body: BodyId) -> Vec<(u8, ItemId)> {
    db.read(|r| crate::shot::carried(r, body)).unwrap()
}

fn quiver_of(db: &Db<Arena>, bow: ItemId) -> Vec<(u8, ItemId)> {
    db.read(|r| crate::shot::quiver(r, bow)).unwrap()
}

/// The design's section 9: throwing the bow does not throw its arrows: in
/// the same write they go to the thrower's own carried quiver
/// (`Place::Carried`). With no bow it cannot shoot. The next bow it holds
/// (here the same bow picked up from the floor) takes them back into its
/// empty slots; what does not fit stays carried. An arrow fetched or pulled
/// out with no bow goes to the carried quiver too; R brings them home.
#[test]
fn a_thrown_bows_arrows_stay_with_the_thrower() {
    let db = with_bow();
    assert_eq!(db.read(|r| r.holds.get(&(PLAYER, LEFT))).unwrap(), Some(BOW));
    assert_eq!(quiver_of(&db, BOW).len(), 10);
    // Y and a button: the bow wound up and thrown in both hands
    wind_up(&db, PLAYER, RIGHT, T0).unwrap();
    let (item, v) = throw(&db, &Throw { body: PLAYER, hand: RIGHT, share_pm: 1000, from: [0, 1500, 0], dir: [0, 0, 1000], body_mm_s: [0, 0, 0] }, T0 + 600).unwrap();
    assert_eq!((item, i64::from(v)), (BOW, speed(&db, PLAYER, "bow")));
    assert_eq!(at(&db, BOW), Place::Flying { by: PLAYER });
    assert!(quiver_of(&db, BOW).is_empty());
    let mine = arrows_of(&db, PLAYER);
    assert_eq!(mine.len(), 10);
    assert_eq!(mine.iter().map(|(s, _)| *s).collect::<Vec<_>>(), (0..10).collect::<Vec<u8>>());
    // no bow: no draw
    assert_eq!(crate::shot::draw(&db, PLAYER, T0 + 700), Err("not holding a bow in both hands".into()));
    // the floor frame names them
    let listed = db.read(crate::shot::arrows).unwrap();
    assert_eq!(listed.iter().filter(|(_, p)| matches!(p, Place::Carried { body: PLAYER, .. })).count(), 10);
    assert!(crate::wire::arrows(&listed).contains(&format!("5 {} {PLAYER} 0\n", mine[0].1)));
    // it lands on the floor; an arrow lying is fetched to the carried quiver
    land(&db, BOW, [0, 50, 3000, 0, 0, 0, 10000], false, T0 + 900).unwrap();
    assert!(matches!(at(&db, BOW), Place::Floor(_)));
    let stray = crate::shot::FIRST + 12; // (the clone's bow's first arrow)
    db.write(|tx| bodies::move_item(tx, stray, Place::Stuck { at: [0, 6, 2000, 0, 0, 0, 10000] })).unwrap();
    crate::shot::fetch(&db, PLAYER, stray).unwrap();
    assert_eq!(at(&db, stray), Place::Carried { body: PLAYER, slot: 10 });
    assert_eq!(arrows_of(&db, PLAYER).len(), 11);
    // held again: ten go back into the bow, the eleventh stays carried
    db.write(|tx| bodies::move_item(tx, BOW, Place::Held { body: PLAYER, hand: RIGHT })).unwrap();
    let q = quiver_of(&db, BOW);
    assert_eq!(q.len(), 10);
    assert_eq!(q.iter().map(|(_, a)| *a).collect::<Vec<_>>(), mine.iter().map(|(_, a)| *a).collect::<Vec<_>>());
    assert_eq!(arrows_of(&db, PLAYER), vec![(10, stray)]);
    crate::shot::draw(&db, PLAYER, T0 + 1000).unwrap();
    // a bow with empty slots taken up takes what is carried: the clone's
    // bow, one slot empty (its stray arrow is the player's now)
    crate::shot::let_down(&db, PLAYER).unwrap();
    db.write(|tx| {
        bodies::move_item(tx, BOW, Place::Rack(36))?;
        bodies::move_item(tx, BOW + 1, Place::Held { body: PLAYER, hand: RIGHT })
    })
    .unwrap();
    assert_eq!(quiver_of(&db, BOW + 1).len(), 10);
    assert!(quiver_of(&db, BOW + 1).contains(&(0, stray)));
    assert!(arrows_of(&db, PLAYER).is_empty());
    // R: every arrow home to its own bow
    wind_up(&db, PLAYER, RIGHT, T0 + 2000).unwrap();
    throw(&db, &Throw { body: PLAYER, hand: LEFT, share_pm: 1000, from: [0, 1500, 0], dir: [0, 0, 1000], body_mm_s: [0, 0, 0] }, T0 + 2600).unwrap();
    assert_eq!(arrows_of(&db, PLAYER).len(), 10);
    bodies::reset(&db).unwrap();
    assert!(arrows_of(&db, PLAYER).is_empty());
    assert_eq!(quiver_of(&db, BOW).len(), 10);
    assert_eq!(quiver_of(&db, BOW + 1).len(), 10);
    assert!(quiver_of(&db, BOW + 1).iter().all(|(_, a)| *a >= crate::shot::FIRST + 12));
}

/// An arrow pulled out of itself by a body with no bow goes to its carried
/// quiver (as a fetched one).
#[test]
fn an_arrow_pulled_out_with_no_bow_is_carried() {
    let db = arena();
    let arrow = crate::shot::FIRST + 2;
    // (an arrow in the clone's thigh; its hands free: its sword on the floor)
    db.write(|tx| bodies::move_item(tx, arrow, Place::Lodged { body: CLONE, part: LEFT_LEG, cell: [0, 0, 0], dir: [0, 0, 1000] })).unwrap();
    crate::lodged::start(&db, CLONE, T0).unwrap();
    crate::lodged::finish(&db, CLONE, T0 + 2000, [0, -1000]).unwrap();
    assert_eq!(at(&db, arrow), Place::Carried { body: CLONE, slot: 0 });
}

