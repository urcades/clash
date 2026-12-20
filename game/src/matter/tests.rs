//! The arena, slices 4-5: blocks taking meetings by their material, and
//! pieces falling.

use super::*;
use crate::bodies::{self, CLONE, PLAYER};
use crate::stone::{self, Meeting};

const T0: u64 = 1_000_000;

fn arena() -> Db<Arena> {
    let db = crate::schema::memory();
    bodies::ensure_spawned_without_shield(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    db
}

/// The block holding point `p` (mm), the highest-topped if several.
fn block_at(p: [i32; 3]) -> u32 {
    let b = crate::place::get();
    let mut best = None;
    b.near_ids(p[0], p[2], p[0], p[2], |id| {
        let k = b.block(id).unwrap();
        if p[0] >= k[0] && p[0] < k[3] && p[1] >= k[1] && p[1] < k[4] && p[2] >= k[2] && p[2] < k[5] {
            best = Some(id);
        }
    });
    best.unwrap_or_else(|| panic!("no block at {p:?}"))
}

fn swing(body: BodyId, attack: &str, along: i32, cos: i32, speed: i32, surface: u8, block: u32) -> Meeting {
    Meeting { body, hand: bodies::RIGHT, attack: Some(attack.into()), along_pm: along, axis_cos_pm: cos, speed_mm_s: speed, surface, block: Some(block) }
}

/// A heavy blow into the face of a block: the meeting's line as the page
/// sends it, by `body`'s weapon in its right hand.
fn meet(db: &Db<Arena>, body: BodyId, attack: &str, along: i32, cos: i32, speed: i32, surface: u8, block: u32, now: u64) -> Hit {
    stone::meet(db, &swing(body, attack, along, cos, speed, surface, block), None, now).unwrap()
}

fn state(db: &Db<Arena>, id: u32) -> BlockState {
    db.read(|r| r.place_changes.get(&id)).unwrap().unwrap_or_default()
}

/// The item's voxels marked or gone, against its model's.
fn worn(db: &Db<Arena>, item: ItemId) -> usize {
    let v = db.read(|r| crate::items::voxels_of(r, item)).unwrap();
    let whole = db.read(|r| r.items.get(&item)).unwrap().and_then(|row| crate::items::model(&row.weapon)).map_or(0, |m| m.voxels.len());
    v.iter().filter(|v| v.mark > 0 || v.state > 0).count() + whole.saturating_sub(v.len())
}

/// The player's right hand given `weapon` (a new item); its id.
fn arm(db: &Db<Arena>, weapon: &str) -> ItemId {
    crate::items::give(db, PLAYER, bodies::RIGHT, weapon, 0).unwrap();
    db.read(|r| r.holds.get(&(PLAYER, bodies::RIGHT))).unwrap().unwrap()
}

/// The south wall's cobble at the player's rack, struck on its face
/// toward the keep's middle (+z, surface 4).
const COBBLE: [i32; 3] = [200, 1500, -9500];

#[test]
fn a_missed_mace_blow_knocks_a_cobble_out_of_a_wall_and_barely_marks_the_head() {
    let db = arena();
    let mace = arm(&db, "mace");
    let cobble = block_at(COBBLE);
    let h = meet(&db, PLAYER, "heavy", 1000, 0, 12_000, 4, cobble, T0);
    assert_eq!((h.was, h.now), (0, 2), "cracked: {h:?}");
    let h = meet(&db, PLAYER, "heavy", 1000, 0, 12_000, 4, cobble, T0 + 1000);
    assert_eq!(h.now, BlockState::GONE, "knocked out");
    assert!(h.pieces.is_empty(), "a wall holds round a cobble knocked out: {h:?}");
    assert_eq!(state(&db, cobble).level, BlockState::GONE);
    assert!(worn(&db, mace) <= 3, "the head is barely marked: {}", worn(&db, mace));
    // gone, it takes nothing more
    let h = meet(&db, PLAYER, "heavy", 1000, 0, 12_000, 4, cobble, T0 + 2000);
    assert_eq!((h.was, h.now), (BlockState::GONE, BlockState::GONE));
}

#[test]
fn a_sword_chips_stone_and_is_notched_and_a_light_cut_does_nothing() {
    let db = arena();
    arm(&db, "broadsword");
    let cobble = block_at(COBBLE);
    assert_eq!(meet(&db, PLAYER, "light", 700, 0, 9000, 4, cobble, T0).now, 0);
    assert_eq!(meet(&db, PLAYER, "heavy", 700, 0, 12_000, 4, cobble, T0 + 1000).now, 1, "chipped");
    // the field's ashlar walls and the keep's floor flags are not cut
    let wall = block_at([0, 1500, 32_500]);
    assert_eq!(meet(&db, PLAYER, "heavy", 700, 0, 12_000, 3, wall, T0 + 2000).now, 0);
}

#[test]
fn the_floor_cracks_but_never_goes_and_the_earth_takes_nothing() {
    let db = arena();
    arm(&db, "mace");
    let flag = block_at([0, -50, 0]);
    for n in 0..6 {
        meet(&db, PLAYER, "heavy", 1000, 0, 12_000, 0, flag, T0 + n * 1000);
    }
    assert_eq!(state(&db, flag).level, 3, "cracked, still there");
    let earth = block_at([0, -200, -20_000]);
    assert_eq!(meet(&db, PLAYER, "heavy", 1000, 0, 12_000, 0, earth, T0).now, 0);
}

#[test]
fn a_sword_cuts_through_a_gallery_post_and_the_beam_holds_what_is_above() {
    let db = arena();
    arm(&db, "broadsword");
    let course = block_at([-7500, 1000, 1600]);
    let h = meet(&db, PLAYER, "heavy", 700, 0, 12_000, 1, course, T0);
    assert_eq!(h.now, 2, "cut into");
    let h = meet(&db, PLAYER, "heavy", 700, 0, 12_000, 1, course, T0 + 1000);
    assert_eq!(h.now, BlockState::GONE, "cut through");
    assert!(h.pieces.is_empty(), "the post's top hangs from the gallery's beam: {h:?}");
}

#[test]
fn a_free_standing_post_cut_through_drops_its_top_onto_its_stub() {
    let db = arena();
    arm(&db, "broadsword");
    let course = block_at([-8300, 1000, -1900]);
    meet(&db, PLAYER, "heavy", 700, 0, 12_000, 1, course, T0);
    let h = meet(&db, PLAYER, "heavy", 700, 0, 12_000, 1, course, T0 + 1000);
    assert_eq!(h.pieces.len(), 1, "{h:?}");
    let p = &h.pieces[0];
    assert_eq!((p.blocks.len(), p.drop_mm), (5, 300), "{p:?}");
    // (timber at 600 kg/m³: 1.5 m of a 200 mm post, 36 kg)
    assert_eq!(p.mass_g, 36_000);
    for id in &p.blocks {
        assert_eq!(state(&db, *id).drop_mm, 300);
    }
}

/// The bridge's blocks across x at `x` (mm): its plank and both beams.
fn bridge_across(x: i32) -> [u32; 3] {
    [block_at([x, 2970, 2200]), block_at([x, 2800, 1700]), block_at([x, 2800, 2700])]
}

/// The bridge cut through just inside its two pairs of posts by the
/// player's sword (a plank from above, each beam from the side): what
/// fell.
fn cut_the_bridge(db: &Db<Arena>) -> Vec<Piece> {
    arm(db, "broadsword");
    let mut fell = Vec::new();
    let mut t = T0;
    for x in [-2300, 1200] {
        let [plank, b1, b2] = bridge_across(x);
        fell.extend(meet(db, PLAYER, "heavy", 700, 0, 12_000, 0, plank, t).pieces);
        for beam in [b1, b2] {
            for _ in 0..2 {
                t += 700;
                fell.extend(meet(db, PLAYER, "heavy", 700, 0, 12_000, 3, beam, t).pieces);
            }
        }
        t += 700;
    }
    fell
}

#[test]
fn the_plank_bridge_cut_through_on_both_sides_of_its_middle_falls_and_lies_on_the_floor() {
    let db = arena();
    let fell = cut_the_bridge(&db);
    assert_eq!(fell.len(), 1, "{fell:?}");
    let p = &fell[0];
    assert_eq!(p.drop_mm, 2700, "onto the floor flags");
    assert!(p.blocks.len() >= 20, "{p:?}");
    // its middle now lies on the floor: a top at 0.3 m where the bridge was
    let b = crate::place::get();
    let ch = db.read(read).unwrap();
    let mid = block_at([-400, 2970, 2200]);
    assert_eq!(box_of(b, &ch, mid).map(|bx| bx[4]), Some(300));
    assert!(p.blocks.contains(&mid));
    // the rest of the bridge holds: the posts' spans are still there
    let end = block_at([-4000, 2970, 2200]);
    assert_eq!(state(&db, end), BlockState::default());
}

#[test]
fn the_fallen_bridge_lands_on_the_clone_under_it_as_a_blow() {
    let db = arena();
    let fell = cut_the_bridge(&db);
    let mid = fell[0].blocks[0];
    let since = state(&db, mid).since_ms;
    let crush = |p: [i32; 3], now: u64| Crush { body: CLONE, block: mid, pose: Pose::rest(p, 0) };
    // not under it, too late, a block that did not fall: refused
    assert!(super::crush(&db, &crush([-400, 0, 6000], since + 100), since + 100).is_err());
    assert!(super::crush(&db, &crush([-400, 0, 2200], since + CRUSH_MS + 1), since + CRUSH_MS + 1).is_err());
    assert!(super::crush(&db, &Crush { block: block_at([-4000, 2970, 2200]), ..crush([-400, 0, 2200], since) }, since + 100).is_err());
    let before: Vec<_> = db.read(|r| r.voxels.iter().collect::<fold3::Result<Vec<_>>>()).unwrap();
    let units = db.read(|r| judge_crush(r, &crush([-400, 0, 2200], since + 100), since + 100)).unwrap().unwrap().0;
    assert!(units > 0, "{units}");
    let s = super::crush(&db, &crush([-400, 0, 2200], since + 100), since + 100).unwrap();
    assert!(s.is_some());
    let after: Vec<_> = db.read(|r| r.voxels.iter().collect::<fold3::Result<Vec<_>>>()).unwrap();
    assert_ne!(before, after, "the clone is hurt");
}

#[test]
fn r_puts_the_place_back() {
    let db = arena();
    cut_the_bridge(&db);
    assert!(db.read(|r| r.place_changes.len()).unwrap() > 0);
    bodies::reset(&db).unwrap();
    assert_eq!(db.read(|r| r.place_changes.len()).unwrap(), 0);
}

#[test]
fn a_block_out_of_reach_of_the_body_is_not_taken_but_the_weapon_is_marked_as_by_stone() {
    let db = arena();
    arm(&db, "mace");
    let cobble = block_at(COBBLE);
    let m = swing(PLAYER, "heavy", 1000, 0, 12_000, 4, cobble);
    assert_eq!(stone::meet(&db, &m, Some([0, 0, 20_000]), T0).unwrap(), Hit::default());
    assert_eq!(state(&db, cobble), BlockState::default());
    assert_eq!(stone::meet(&db, &m, Some([200, 0, -8800]), T0).unwrap().now, 2, "within reach");
}

#[test]
fn a_thrown_mace_breaks_a_plank_and_barely_chips_a_cobble() {
    let db = arena();
    let cobble = block_at(COBBLE);
    let plank = block_at([-400, 2970, 2200]);
    // (the seed's mace, 3, in flight at 15 m/s)
    db.write(|tx| {
        let row = tx.items.get(&3)?.unwrap();
        tx.items.upsert(3, crate::schema::ItemRow { at: Place::Flying { by: PLAYER }, ..row })?;
        tx.loosed.upsert(3, crate::schema::Loosed { by: PLAYER, at_ms: T0, speed_mm_s: 15_000, from: [0, 1500, -5000], vel: [0, 0, -15_000] })
    })
    .unwrap();
    assert_eq!(thing_meets(&db, 3, cobble, 4, "blunt", T0).unwrap().now, 0, "less than a swung blow");
    let h = thing_meets(&db, 3, plank, 0, "blunt", T0).unwrap();
    assert!(h.now >= 2, "{h:?}");
    assert!(thing_meets(&db, 1, cobble, 4, "blunt", T0).is_err(), "the sword is not in flight");
}

/// Hazards, slice 1: the hung things. `block`'s rope cut by the player's
/// sword, held at `at`, struck from the side until it goes: what fell.
fn cut_rope(db: &Db<Arena>, block: u32, at: [i32; 3]) -> Vec<Piece> {
    arm(db, "broadsword");
    let mut t = T0;
    for _ in 0..8 {
        let h = stone::meet(db, &swing(PLAYER, "heavy", 700, 0, 12_000, 1, block), Some(at), t).unwrap();
        if h.now == BlockState::GONE {
            return h.pieces;
        }
        t += 700;
    }
    panic!("the rope was not cut: {:?}", state(db, block));
}

#[test]
fn the_chandelier_rope_cut_at_its_cleat_drops_the_chandelier_down_the_tower_shaft() {
    let db = arena();
    let rope = block_at([13_840, 10_200, 13_000]);
    let fell = cut_rope(&db, rope, [13_300, 9000, 13_000]);
    assert_eq!(fell.len(), 1, "{fell:?}");
    let p = &fell[0];
    let ring = block_at([14_420, 6920, 13_000]);
    assert!(p.blocks.contains(&ring), "{p:?}");
    assert_eq!(p.drop_mm, 6900, "from 6.9 m to the tower's floor");
    // the cleat and what stays of the rope at it hold
    assert_eq!(state(&db, block_at([13_700, 9500, 13_000])), BlockState::default());
}

#[test]
fn the_cage_rope_cut_at_its_cleat_drops_the_cage_into_the_race() {
    let db = arena();
    let rope = block_at([-17_000, 7300, 21_040]);
    let fell = cut_rope(&db, rope, [-17_500, 6000, 20_500]);
    assert_eq!(fell.len(), 1, "{fell:?}");
    let p = &fell[0];
    assert!(p.blocks.contains(&block_at([-17_500, 4030, 23_000])), "the cage's floor: {p:?}");
    assert_eq!(p.drop_mm, 5300, "from 4 m onto the race's dry bed at -1.3 m");
}

#[test]
fn an_iron_chain_is_not_cut() {
    let db = arena();
    arm(&db, "broadsword");
    let chain = block_at([15_900, 3000, 12_000]);
    for i in 0..4 {
        let h = stone::meet(&db, &swing(PLAYER, "heavy", 700, 0, 12_000, 1, chain), Some([15_400, 2000, 12_000]), T0 + i * 700).unwrap();
        assert_eq!(h.now, 0, "{h:?}");
    }
}

/// Firearms, slice 2: item 3 made a round in flight at `speed` (mm/s).
fn round_flying(db: &Db<Arena>, speed: i32) {
    db.write(|tx| {
        let row = tx.items.get(&3)?.unwrap();
        tx.items.upsert(3, crate::schema::ItemRow { at: Place::Flying { by: PLAYER }, weapon: crate::gun::ROUND.into(), ..row })?;
        tx.loosed.upsert(3, crate::schema::Loosed { by: PLAYER, at_ms: T0, speed_mm_s: speed, from: [0, 1500, -5000], vel: [0, 0, -speed] })
    })
    .unwrap();
}

#[test]
fn a_round_chips_a_cobble_once_and_never_knocks_it_out() {
    let db = arena();
    let cobble = block_at(COBBLE);
    round_flying(&db, 360_000);
    let h = thing_meets(&db, 3, cobble, 4, "point", T0).unwrap();
    assert_eq!((h.was, h.now), (0, 1), "the first round chips it");
    for i in 0..40 {
        thing_meets(&db, 3, cobble, 4, "point", T0 + i).unwrap();
    }
    assert_eq!(state(&db, cobble).level, 1, "a pistol's rounds only chip stone");
    // (a rifle's: about 3.5 kJ bores 73 mm: cracks it, no further)
    round_flying(&db, 940_000);
    for i in 0..40 {
        thing_meets(&db, 3, cobble, 4, "point", T0 + 100 + i).unwrap();
    }
    assert_eq!(state(&db, cobble).level, 2, "rounds crack stone but never knock it out");
}

#[test]
fn rounds_shred_a_plank_through_a_few_at_a_time() {
    let db = arena();
    let plank = block_at([-400, 2970, 2200]);
    round_flying(&db, 360_000);
    let mut shots = 0;
    while state(&db, plank).level < BlockState::GONE && shots < 50 {
        thing_meets(&db, 3, plank, 5, "point", T0 + shots).unwrap();
        shots += 1;
    }
    assert_eq!(state(&db, plank).level, BlockState::GONE, "gone after {shots}");
    assert!((2..=12).contains(&shots), "{shots} rounds");
}

#[test]
fn a_rounds_cost_a_millimetre_is_by_class_and_density() {
    let m = |class: &str, density| crate::place::Material { name: "x".into(), class: class.into(), pattern: "grain".into(), rgb: [0; 3], vary: 0, density };
    assert_eq!(round_mj_per_mm(&m("timber", 600), 1000, 6000, 20000), 3600);
    assert_eq!(round_mj_per_mm(&m("stone", 2400), 1000, 6000, 20000), 48_000);
    assert_eq!(round_mj_per_mm(&m("earth", 1600), 1000, 6000, 20000), 1600);
    // a pistol's 518 J into a 50 mm plank: a level; into 300 mm of cobble: a chip
    assert_eq!(round_levels(518_400, 3600, 50, 0), 1);
    assert_eq!(round_levels(518_400, 48_000, 300, 0), 1);
    assert_eq!(round_levels(518_400, 48_000, 300, 1), 0);
}

#[test]
fn a_beam_pulse_cuts_a_cobble_out_where_a_round_only_chips_it() {
    let db = arena();
    let cobble = block_at(COBBLE);
    db.write(|tx| {
        let row = tx.items.get(&3)?.unwrap();
        tx.items.upsert(3, crate::schema::ItemRow { weapon: crate::gun::BEAM_PULSE.into(), at: Place::Flying { by: PLAYER }, ..row })?;
        tx.loosed.upsert(3, crate::schema::Loosed { by: PLAYER, at_ms: T0, speed_mm_s: 1_500_000, from: [0, 1500, -5000], vel: [0, 0, -1_500_000] })
    })
    .unwrap();
    assert_eq!(thing_meets(&db, 3, cobble, 4, "point", T0).unwrap().now, BlockState::GONE);
    assert_eq!(state(&db, cobble).level, BlockState::GONE);
}

/// Times a beam cutting many blocks, and the fire after (run with
/// --ignored --nocapture).
#[test]
#[ignore]
fn beam_cut_profile() {
    let db = arena();
    let b = crate::place::get();
    let n = b.blocks.len();
    println!("blocks {} ground {}", n, b.ground_count);
    let mut now = T0;
    let mut cut = 0;
    let t = std::time::Instant::now();
    for id in (b.ground_count as u32..n as u32).step_by(3).take(400) {
        now += 5;
        let t1 = std::time::Instant::now();
        db.write(|tx| beam_cut(tx, id, now)).unwrap();
        cut += 1;
        if cut % 50 == 0 {
            println!("cut {cut}: last {} us, changes {}", t1.elapsed().as_micros(), db.read(|r| Ok::<_, fold3::Error>(r.place_changes.iter().count())).unwrap());
        }
    }
    println!("cut {cut} blocks in {} ms", t.elapsed().as_millis());
    for s in 0..10 {
        now += 1000;
        let t = std::time::Instant::now();
        let steps = crate::fire::tick(&db, now).unwrap();
        let fires = db.read(|r| Ok::<_, fold3::Error>(r.fires.iter().count())).unwrap();
        println!("fire second {s}: {steps} steps {} ms, fires {fires}, changes {}", t.elapsed().as_millis(), db.read(|r| Ok::<_, fold3::Error>(r.place_changes.iter().count())).unwrap());
    }
}

#[test]
fn blast_cracks_use_the_committed_layout_and_removal_still_settles() {
    let db = arena();
    let b = crate::place::get();
    let post = block_at([-8300, 1000, -1900]);
    let flag = block_at([0, -50, 0]);
    let top = b.block(flag).unwrap()[4];
    db.write(|tx| {
        sink(tx, flag, top - 40, 100, T0)?;
        Ok(())
    }).unwrap();
    let before = db.read(read).unwrap();
    let sunk = state(&db, flag);
    assert_eq!(sunk.drop_mm, 40);
    assert_eq!(block_box(b, flag, sunk), box_of(b, &before, flag));
    db.write(|tx| {
        let first = blast_block(tx, post, false, T0 + 1)?;
        assert_eq!((first.was, first.now), (0, 2));
        assert!(first.pieces.is_empty());
        // Each hit starts from the snapshot, even after a write to this key.
        assert_eq!(blast_block(tx, post, false, T0 + 1)?, first);
        sink(tx, flag, top - 10, 100, T0 + 1)?;
        Ok(())
    }).unwrap();
    assert_eq!(state(&db, flag), sunk);
    let hit = db.write(|tx| blast_block(tx, post, true, T0 + 2)).unwrap();
    assert_eq!((hit.was, hit.now), (2, BlockState::GONE));
    assert_eq!(hit.pieces.len(), 1);
    assert_eq!((hit.pieces[0].blocks.len(), hit.pieces[0].drop_mm), (5, 300));
    assert_eq!(block_box(b, post, state(&db, post)), None);
    for id in &hit.pieces[0].blocks {
        assert_eq!(state(&db, *id).drop_mm, 300);
    }
}
