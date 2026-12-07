use super::*;
use crate::bodies::{self, CLONE, PLAYER, RIGHT};
use crate::schema;

fn arena() -> Db<Arena> {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    db
}

/// The plan block whose box holds `p` (mm), of the material named.
fn block_at(p: [i32; 3], material: &str) -> u32 {
    let b = crate::place::get();
    let m = b.plan.materials.iter().position(|x| x.name == material).unwrap() as i32;
    let mut found = None;
    b.near_ids(p[0], p[2], p[0], p[2], |id| {
        let k = b.block(id).unwrap();
        if k[6] == m && p[0] >= k[0] && p[0] < k[3] && p[2] >= k[2] && p[2] < k[5] && p[1] >= k[1] && p[1] <= k[4] {
            found = Some(id);
        }
    });
    found.unwrap_or_else(|| panic!("no {material} block at {p:?}"))
}

fn steps(db: &Db<Arena>, from: u64, n: u64) -> u64 {
    for i in 1..=n {
        db.write(|tx| step(tx, from + i * STEP_MS)).unwrap();
    }
    from + n * STEP_MS
}

fn fire_of(db: &Db<Arena>, id: u32) -> FireRow {
    db.read(|r| r.fires.get(&id)).unwrap().unwrap_or_default()
}

fn level_of(db: &Db<Arena>, id: u32) -> BlockState {
    db.read(|r| r.place_changes.get(&id)).unwrap().unwrap_or_default()
}

#[test]
fn the_plan_says_what_burns_and_what_burns_from_the_start() {
    let b = crate::place::get();
    let row = |name: &str| b.burn(b.plan.materials.iter().position(|m| m.name == name).unwrap() as i32);
    for name in ["timber", "plank", "rope", "cloth", "coal", "oil"] {
        assert!(row(name).is_some(), "{name} burns");
    }
    for name in ["ashlar", "flag", "iron", "earth", "ice", "spikes"] {
        assert!(row(name).is_none(), "{name} does not burn");
    }
    assert_eq!(row("coal").unwrap().burn_ms, 0, "coal is never used up");
    // the braziers' coal and the four candles
    assert!(b.lit.len() >= 6, "{}", b.lit.len());
    assert!(b.lit.windows(2).all(|w| w[0] < w[1]), "sorted, for the search");
    assert!(b.plan.rooms.iter().any(|r| r.name == "undercroft"));
    let t0 = b.plan.rooms.iter().position(|r| r.name == "tower-0").unwrap();
    assert_eq!(b.plan.rooms[t0].up, b.plan.rooms.iter().position(|r| r.name == "tower-1"));
}

#[test]
fn a_kindled_plank_catches_spreads_burns_through_and_goes() {
    let db = arena();
    // the keep's bridge deck, over the spikes
    let id = block_at([-4000, 2970, 2200], "plank");
    db.write(|tx| kindle(tx, id, 0)).unwrap();
    let t = steps(&db, 0, 1);
    assert!(fire_of(&db, id).lit, "it catches");
    let t = steps(&db, t, 40);
    let lit_now = db.read(|r| Ok::<_, fold3::Error>(r.fires.iter().collect::<fold3::Result<Vec<_>>>()?.iter().filter(|x| x.1.lit).count())).unwrap();
    assert!(lit_now >= 2, "the fire spreads to what is joined to it: {lit_now} burning");
    assert!(level_of(&db, id).level >= 1, "it chars as it burns");
    // a 60 mm plank burns 24 s at 40 s a 100 mm
    steps(&db, t, 100);
    assert_eq!(level_of(&db, id).level, BlockState::GONE, "burnt through, it goes");
    assert_eq!(fire_of(&db, id), FireRow::default());
}

#[test]
fn a_rope_burnt_through_drops_what_it_held() {
    let db = arena();
    // the chandelier's rope where it runs down to its cleat
    let rope = block_at([13840, 10000, 13000], "rope");
    let ring = block_at([15000, 6925, 12425], "iron");
    db.write(|tx| kindle(tx, rope, 0)).unwrap();
    steps(&db, 0, 80);
    let fell = db.read(|r| Ok::<_, fold3::Error>(r.place_changes.iter().collect::<fold3::Result<Vec<_>>>()?.iter().filter(|x| x.1.drop_mm > 0).count())).unwrap();
    assert!(fell > 0 || level_of(&db, rope).level == BlockState::GONE, "the rope goes");
    assert!(level_of(&db, ring).drop_mm > 0, "and the chandelier falls: {:?}", level_of(&db, ring));
}

#[test]
fn nothing_catches_under_water_and_a_brazier_burns_from_the_start() {
    let db = arena();
    // the mill wheel's bottom, in the race (its level −300)
    let wet = block_at([-20000, -500, 21600], "timber");
    db.write(|tx| kindle(tx, wet, 0)).unwrap();
    steps(&db, 0, 4);
    assert!(!fire_of(&db, wet).lit, "under water it does not catch");
    let frame = db.read(|r| frame(r, 0)).unwrap();
    let coal = crate::place::get().lit[0];
    assert!(frame.contains(&format!("b {coal} ")), "the braziers burn from the start: {frame}");
}

#[test]
fn smoke_fills_a_room_and_rises() {
    let db = arena();
    // the tower's first floor's planks
    let id = block_at([12000, 2970, 16000], "plank");
    db.write(|tx| kindle(tx, id, 0)).unwrap();
    steps(&db, 0, 60);
    let b = crate::place::get();
    let t1 = b.plan.rooms.iter().position(|r| r.name == "tower-1").unwrap() as u32;
    let t2 = b.plan.rooms.iter().position(|r| r.name == "tower-2").unwrap() as u32;
    let s1 = db.read(|r| r.smoke.get(&t1)).unwrap().unwrap_or(0);
    let s2 = db.read(|r| r.smoke.get(&t2)).unwrap().unwrap_or(0);
    assert!(s1 > 0, "the floor over the fire fills");
    assert!(s2 > 0, "and its smoke rises: {s1} {s2}");
}

#[test]
fn a_body_lights_a_torch_at_a_brazier_and_heats_a_blade() {
    let db = arena();
    // a torch from its sconce into the player's left hand
    let torch = FIRST;
    db.write(|tx| bodies::move_item(tx, torch, Place::Held { body: PLAYER, hand: bodies::LEFT })).unwrap();
    db.write(|tx| tx.item_fire.remove(&torch).map(|_| ())).unwrap();
    let near = Some([-6500, 0, -2700]);
    let far = Some([0, 0, -20_000]);
    assert!(light(&db, PLAYER, bodies::LEFT, far, 0).is_err(), "no fire in reach");
    assert_eq!(light(&db, PLAYER, bodies::LEFT, near, 0), Ok(Lit::Torch));
    assert!(db.read(|r| r.item_fire.get(&torch)).unwrap().unwrap().lit_until > 1000);
    assert_eq!(light(&db, PLAYER, RIGHT, near, 0), Ok(Lit::Hot));
    let sword = db.read(|r| r.holds.get(&(PLAYER, RIGHT))).unwrap().unwrap();
    let f = db.read(|r| r.item_fire.get(&sword)).unwrap().unwrap();
    let k = db.read(Knobs::read).unwrap();
    assert!(heat_now(&f, 0, &k) >= k.burns_at);
    assert!(heat_now(&f, 60_000, &k) < k.burns_at, "it cools");
}

#[test]
fn torches_and_pots_stand_on_their_places_and_come_back_at_r() {
    let db = arena();
    for (id, row) in spawn_rows() {
        assert_eq!(db.read(|r| r.items.get(&id)).unwrap(), Some(row.clone()));
        let lit = db.read(|r| r.item_fire.get(&id)).unwrap().is_some_and(|f| f.lit_until == u64::MAX);
        assert_eq!(lit, row.weapon == TORCH, "{id}");
    }
    db.write(|tx| bodies::move_item(tx, FIRST, Place::Held { body: PLAYER, hand: bodies::LEFT })).unwrap();
    db.write(|tx| kindle(tx, block_at([-4000, 2970, 2200], "plank"), 0)).unwrap();
    bodies::reset(&db).unwrap();
    assert_eq!(db.read(|r| r.items.get(&FIRST)).unwrap().unwrap().at, Place::Rack(SCONCES[0].1));
    assert_eq!(db.read(|r| Ok::<_, fold3::Error>(r.fires.iter().count())).unwrap(), 0);
}

#[test]
fn a_pot_breaks_spills_oil_and_the_oil_catches_at_almost_nothing() {
    let db = arena();
    let pot = FIRST + SCONCES.len() as ItemId;
    db.write(|tx| bodies::move_item(tx, pot, Place::Flying { by: PLAYER })).unwrap();
    // onto the keep's floor by the brazier, the clone standing there
    let at = [-6000, 0, -2000];
    break_pot(&db, pot, at, &[(CLONE, [-6200, 0, -2100]), (PLAYER, [0, 0, -20_000])], 0).unwrap();
    assert!(db.read(|r| r.items.get(&pot)).unwrap().is_none(), "the pot is gone");
    let oiled: Vec<(u32, FireRow)> = db.read(|r| r.fires.iter().collect::<fold3::Result<Vec<_>>>()).unwrap();
    let ml: i32 = oiled.iter().map(|(_, f)| f.oil_ml).sum();
    assert!(ml > 800 && ml <= 1000, "{ml} ml spilt on {} tops", oiled.len());
    assert!(db.read(|r| r.burning.get(&CLONE)).unwrap().is_some_and(|f| f.oiled_ms > 0 || f == BodyFire { oiled_ms: 0, ..f.clone() }), "the clone is splashed");
    assert!(db.read(|r| r.burning.get(&PLAYER)).unwrap().is_none(), "the player, far, is not");
    // oil on stone catches at oil's catch point and burns
    let (id, _) = *oiled.iter().max_by_key(|x| x.1.oil_ml).unwrap();
    db.write(|tx| {
        let f = tx.fires.get(&id)?.unwrap();
        tx.fires.upsert(id, FireRow { heat: 50, ..f })
    })
    .unwrap();
    steps(&db, 0, 1);
    assert!(fire_of(&db, id).lit, "oil catches: {id} {:?} {:?} ground {}", fire_of(&db, id), crate::place::get().block(id), crate::place::get().ground_count);
    steps(&db, STEP_MS, 200);
    assert_eq!(fire_of(&db, id).oil_ml, 0, "and burns away");
    assert!(!fire_of(&db, id).lit, "flag does not burn on");
}

fn charred(db: &Db<Arena>, body: BodyId, part: PartIx) -> usize {
    let at = |c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    db.read(|r| Ok::<_, fold3::Error>(r.voxels.range(at(i16::MIN)..=at(i16::MAX)).collect::<fold3::Result<Vec<_>>>()?.iter().filter(|x| x.1.state == VoxelState::Charred).count())).unwrap()
}

#[test]
fn flames_char_the_feet_catch_cloth_and_water_and_rolling_put_them_out() {
    let db = arena();
    crate::armour::choose(&db, PLAYER, crate::armour::CLOTH).unwrap();
    // the timber bed under the keep's bridge, burning
    let bed = block_at([-4800, 50, 2200], "timber");
    db.write(|tx| {
        kindle(tx, bed, 0)?;
        let f = tx.fires.get(&bed)?.unwrap();
        tx.fires.upsert(bed, FireRow { lit: true, fuel_ms: 100_000, full_ms: 100_000, ..f })
    })
    .unwrap();
    let mut seen = Seen::default();
    let pos = [-4800, 100, 2200];
    for i in 0..8 {
        heat(&db, PLAYER, pos, 0, i * 250, &mut seen).unwrap();
    }
    assert!(charred(&db, PLAYER, anatomy::LEFT_FOOT) + charred(&db, PLAYER, anatomy::RIGHT_FOOT) > 0, "the feet char");
    assert_eq!(charred(&db, PLAYER, anatomy::HEAD), 0, "the head is above the flames");
    let fire = db.read(|r| r.burning.get(&PLAYER)).unwrap().unwrap();
    assert!(fire.aflame & (1 << anatomy::LEFT_LEG) != 0, "the cloth on the legs catches: {:b}", fire.aflame);
    assert!(db.read(|r| r.pains.get(&PLAYER)).unwrap().is_some_and(|p| p.level > 0), "burns hurt");
    // lying, away from the fire, it rolls the flames out
    let away = [-4800, 0, -2000];
    for i in 8..30 {
        heat(&db, PLAYER, away, LYING, i * 250, &mut seen).unwrap();
    }
    assert_eq!(db.read(|r| r.burning.get(&PLAYER)).unwrap().map_or(0, |f| f.aflame), 0, "rolled out");
    // splashed with oil and set alight again, water puts it out
    db.write(|tx| tx.burning.upsert(PLAYER, BodyFire { aflame: 1 << anatomy::TORSO, oiled_ms: 7000, ..BodyFire::default() })).unwrap();
    let race = [0, -1300, 22_500];
    heat(&db, PLAYER, race, 0, 7500, &mut seen).unwrap();
    let f = db.read(|r| r.burning.get(&PLAYER)).unwrap().unwrap();
    assert_eq!((f.aflame, f.oiled_ms), (0, 0), "water puts it out");
    assert!(f.soaked_ms > 0, "and soaks it");
}

#[test]
fn a_hot_blade_burns_where_it_touches_and_cloth_burns_away() {
    let db = arena();
    db.write(|tx| tx.item_fire.upsert(1, ItemFire { lit_until: 0, heat: 1000, at_ms: 0 })).unwrap();
    db.write(|tx| touch(tx, 1, CLONE, &[anatomy::TORSO], 0)).unwrap();
    assert!(charred(&db, CLONE, anatomy::TORSO) >= 1, "seared");
    // a cold blade does nothing
    let before = charred(&db, CLONE, anatomy::HIPS);
    db.write(|tx| touch(tx, 1, CLONE, &[anatomy::HIPS], 120_000)).unwrap();
    assert_eq!(charred(&db, CLONE, anatomy::HIPS), before);
    // cloth on a part aflame burns away, and then the part goes out
    crate::armour::choose(&db, CLONE, crate::armour::CLOTH).unwrap();
    db.write(|tx| tx.burning.upsert(CLONE, BodyFire { aflame: 1 << anatomy::TORSO, ..BodyFire::default() })).unwrap();
    let mut seen = Seen::default();
    for i in 0..400 {
        heat(&db, CLONE, [0, 0, 20_000], 0, i * 250, &mut seen).unwrap();
    }
    let f = db.read(|r| r.burning.get(&CLONE)).unwrap().unwrap_or_default();
    assert_eq!(f.aflame, 0, "its cloth gone, the flames go out");
    assert!(charred(&db, CLONE, anatomy::TORSO) > 1);
}

#[test]
fn ice_by_a_fire_melts() {
    let db = arena();
    // the gatehouse's frozen puddle: oil burning on one block of it melts
    // the next
    let lit = block_at([-7500, 15, -9000], "ice");
    let next = block_at([-6400, 15, -9000], "ice");
    db.write(|tx| tx.fires.upsert(lit, FireRow { heat: 500, lit: true, fuel_ms: 0, full_ms: 0, oil_ml: 100_000 })).unwrap();
    steps(&db, 0, 40);
    assert_eq!(level_of(&db, next).level, BlockState::GONE, "the ice melts");
}

#[test]
fn the_braziers_and_candles_do_not_set_the_place_alight() {
    let db = arena();
    steps(&db, 0, 120);
    let rows = db.read(|r| Ok::<_, fold3::Error>(r.fires.iter().count())).unwrap();
    assert_eq!(rows, 0, "a still arena stays still");
    let gone = db.read(|r| Ok::<_, fold3::Error>(r.place_changes.iter().count())).unwrap();
    assert_eq!(gone, 0);
}

/// The readout and bodies, slice 2: rolling (`ROLLING` with `LYING`)
/// counts `fire.roll_pm` / 1000 as much as lying still: three half-second
/// rolls and the lying between them put out what lying alone takes
/// `fire.roll_ms` to.
#[test]
fn rolling_puts_flames_out_sooner_than_lying_still() {
    let out_after = |flags: u8| {
        let db = arena();
        crate::armour::choose(&db, PLAYER, crate::armour::CLOTH).unwrap();
        db.write(|tx| tx.burning.upsert(PLAYER, BodyFire { aflame: 1 << anatomy::TORSO, ..BodyFire::default() })).unwrap();
        let mut seen = Seen::default();
        let away = [-4800, 0, -2000];
        for i in 0..40u64 {
            heat(&db, PLAYER, away, flags, 100_000 + i * 250, &mut seen).unwrap();
            if db.read(|r| r.burning.get(&PLAYER)).unwrap().map_or(0, |f| f.aflame) == 0 {
                return i * 250;
            }
        }
        u64::MAX
    };
    let lying = out_after(LYING);
    let rolling = out_after(LYING | ROLLING);
    assert!(lying >= 3000 && lying < 4000, "lying still: {lying} ms");
    assert!(rolling < 2000, "rolling: {rolling} ms");
}
