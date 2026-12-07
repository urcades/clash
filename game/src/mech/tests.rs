//! Hazards, slice 4: the mechanisms.

use super::*;
use crate::bodies::{self, CLONE, PLAYER};
use crate::schema;

fn arena() -> Db<Arena> {
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    db
}

const T0: u64 = 1_000_000;

fn mech(name: &str) -> usize {
    crate::place::get().plan.mechs.iter().position(|m| m.name == name).unwrap_or_else(|| panic!("no mechanism {name}"))
}

fn thing(name: &str) -> usize {
    crate::place::get().plan.uses.iter().position(|u| u.thing == name).unwrap_or_else(|| panic!("no use {name}"))
}

fn pose_of(db: &Db<Arena>, name: &str, t: u64) -> f64 {
    let b = crate::place::get();
    db.read(|r| {
        let k = Knobs::read(r)?;
        pose(r, b, mech(name), t, &k)
    })
    .unwrap()
}

fn knobs(db: &Db<Arena>) -> Knobs {
    db.read(|r| Knobs::read(r)).unwrap()
}

#[test]
fn the_plan_lays_out_the_mechanisms() {
    let b = crate::place::get();
    assert_eq!(b.plan.mechs.len(), 18);
    for name in ["mill-wheel", "mill-gear", "mill-pinion", "mill-lift", "sluice-gate", "portcullis", "windlass", "murder-weight", "murder-trap", "door-mill", "chandelier", "cage"] {
        assert!(!b.mech_blocks[mech(name)].is_empty(), "{name}");
    }
    assert_eq!(b.plan.mechs[mech("mill-gear")].driver, Driver::Mech(mech("mill-wheel")));
    assert_eq!(b.plan.mechs[mech("mill-wheel")].driver, Driver::Water);
    // a turning part keeps to its round (the server holds bodies to it);
    // a door, the lift, the portcullis leave where they were built
    let first = |name: &str| b.mech_blocks[mech(name)][0];
    assert!(!b.mobile(first("mill-gear")));
    assert!(b.mobile(first("door-mill")) && b.mobile(first("mill-lift")) && b.mobile(first("portcullis")));
    // (so a body in an open doorway is not held out of it)
    let p = [-20_300, 0, 14_150];
    assert_eq!(crate::place::hold(b, p, Some(p), 0), p);
    // the doors start open
    let d = &b.plan.mechs[mech("door-tower-s")];
    assert!(crate::place::hinge_open(d, f64::from(d.start)));
    assert_eq!(b.plan.holds.len(), 1);
    assert_eq!(b.plan.plates[0].targets, vec![mech("murder-trap"), mech("murder-weight")]);
}

#[test]
fn the_wheel_turns_while_the_race_runs_and_the_gears_with_it() {
    let db = arena();
    let k = knobs(&db);
    let w0 = pose_of(&db, "mill-wheel", T0);
    let w1 = pose_of(&db, "mill-wheel", T0 + 1000);
    assert!((w1 - w0 - k.wheel_mrad_s as f64).abs() < 1.0, "a second's turn: {w0} {w1}");
    let g = pose_of(&db, "mill-gear", T0 + 1000) - pose_of(&db, "mill-gear", T0);
    let p = pose_of(&db, "mill-pinion", T0 + 1000) - pose_of(&db, "mill-pinion", T0);
    assert!((g - (w1 - w0)).abs() < 1.0, "the great gear on the wheel's shaft");
    assert!((p + 2.4 * (w1 - w0)).abs() < 2.0, "the pinion the other way, faster: {p}");
    // shut: the race (1 m deep) drains at water.fill_mm_s; the wheel stops
    // with `mech.wheel_mm` left
    crate::water::set_sluice(&db, true, T0).unwrap();
    let wk = db.read(|r| crate::water::Knobs::read(r)).unwrap();
    let stop = T0 + u64::try_from((1000 - k.wheel_mm) * 1000 / wk.fill_mm_s).unwrap();
    let a = pose_of(&db, "mill-wheel", stop + 100);
    let b = pose_of(&db, "mill-wheel", stop + 5000);
    assert!((a - b).abs() < 0.5, "still once the race is low");
    let c = pose_of(&db, "mill-wheel", stop - 2000);
    assert!(a - c > 1000.0, "turning until then");
    // the gate went down and the sluice's lever over
    assert!(pose_of(&db, "sluice-gate", T0 + 10_000) <= -2299.0);
    assert!(pose_of(&db, "sluice-lever", T0 + 10_000) >= 599.0);
    // opened again: it starts once the race is back over the mark
    let later = stop + 60_000;
    crate::water::set_sluice(&db, false, later).unwrap();
    let start = later + u64::try_from(k.wheel_mm * 1000 / wk.fill_mm_s).unwrap();
    assert!((pose_of(&db, "mill-wheel", start - 100) - pose_of(&db, "mill-wheel", later)).abs() < 0.5);
    assert!(pose_of(&db, "mill-wheel", start + 2000) - pose_of(&db, "mill-wheel", start) > 1000.0);
}

#[test]
fn the_sluice_lever_is_pulled_with_e_from_near_it_only() {
    let db = arena();
    let u = thing("sluice-lever");
    assert!(use_thing(&db, PLAYER, u, Some([-20_000, 0, 18_000]), T0).is_err(), "out of reach");
    assert!(use_thing(&db, PLAYER, u, None, T0).is_err(), "not seen");
    assert_eq!(use_thing(&db, PLAYER, u, Some([-25_550, 0, 19_600]), T0), Ok(Done::Sluice(true)));
    assert!(db.read(|r| crate::water::shut(r)).unwrap());
    assert_eq!(use_thing(&db, CLONE, u, Some([-25_550, 0, 19_600]), T0 + 3000), Ok(Done::Sluice(false)), "either body");
    assert!(!db.read(|r| crate::water::shut(r)).unwrap());
}

#[test]
fn the_lift_goes_up_and_down_by_its_lever_while_the_wheel_turns() {
    let db = arena();
    let k = knobs(&db);
    let at = Some([-17_400, 0, 19_300]);
    assert_eq!(use_thing(&db, PLAYER, thing("mill-lever"), at, T0), Ok(Done::Lift(true)));
    let up = pose_of(&db, "mill-lift", T0 + 2000);
    assert!((up - 2.0 * k.lift_mm_s as f64).abs() < 1.0, "{up}");
    assert!(pose_of(&db, "mill-lift", T0 + 60_000) >= 5899.0, "to the top floor");
    assert!(pose_of(&db, "mill-lever", T0 + 1000) >= 599.0);
    // a pull on its rope from the lift, at the top, sends it down
    assert_eq!(use_thing(&db, PLAYER, thing("mill-lift-rope"), Some([-17_200, 6000, 17_300]), T0 + 60_000), Ok(Done::Lift(false)));
    assert!(pose_of(&db, "mill-lift", T0 + 62_000) < 5000.0);
    // the sluice shut, the race drained, the wheel still: the lever sends
    // the lift nowhere
    crate::water::set_sluice(&db, true, T0 + 80_000).unwrap();
    let dry = T0 + 120_000;
    assert_eq!(use_thing(&db, PLAYER, thing("mill-lever"), at, dry), Ok(Done::Lift(true)));
    let a = pose_of(&db, "mill-lift", dry + 5000);
    assert!(a.abs() < 0.5, "it does not go up: {a}");
    // the sluice opened, the race fills, the wheel turns: up it goes
    crate::water::set_sluice(&db, false, dry + 5000).unwrap();
    assert!(pose_of(&db, "mill-lift", dry + 30_000) > 1000.0);
}

#[test]
fn the_windlass_winds_the_portcullis_down_and_up() {
    let db = arena();
    let k = knobs(&db);
    let roof = Some([-7000, 3400, -13_600]);
    assert_eq!(use_thing(&db, PLAYER, thing("windlass"), roof, T0), Ok(Done::Wind(false)));
    assert!((pose_of(&db, "portcullis", T0 + 2000) + 2.0 * k.wind_mm_s as f64).abs() < 1.0);
    // the drum turns with it, 10 mrad a mm
    assert!((pose_of(&db, "windlass", T0 + 2000) - 10.0 * pose_of(&db, "portcullis", T0 + 2000)).abs() < 1.0);
    assert!(pose_of(&db, "portcullis", T0 + 60_000) <= -2199.0, "down");
    assert_eq!(use_thing(&db, PLAYER, thing("windlass"), roof, T0 + 60_000), Ok(Done::Wind(true)));
    assert!(pose_of(&db, "portcullis", T0 + 120_000) >= -1.0, "up again");
}

#[test]
fn the_portcullis_falls_by_its_lever_or_its_pawl_rope_cut_and_then_the_windlass_will_not_hold_it() {
    let db = arena();
    let roof = Some([-5500, 3400, -13_300]);
    assert_eq!(use_thing(&db, PLAYER, thing("portcullis-lever"), roof, T0), Ok(Done::Dropped));
    let half = pose_of(&db, "portcullis", T0 + 300);
    assert!(half < -400.0 && half > -2200.0, "falling: {half}");
    assert!(pose_of(&db, "portcullis", T0 + 1000) <= -2199.0, "down in under a second");
    // the windlass winds it back up; the lever pulled back resets it
    assert_eq!(use_thing(&db, PLAYER, thing("windlass"), Some([-7000, 3400, -13_600]), T0 + 2000), Ok(Done::Wind(true)));
    assert_eq!(use_thing(&db, PLAYER, thing("portcullis-lever"), roof, T0 + 2000), Ok(Done::Lever));
    let up_at = T0 + 30_000;
    assert!(pose_of(&db, "portcullis", up_at) >= -1.0);
    // the pawl's rope cut through: it falls, and will not be wound up
    let b = crate::place::get();
    let rope = b.hold_blocks[0][0];
    db.write(|tx| crate::matter::strike(tx, rope, crate::damage::Want::Edge, 1_000_000_000, 1, up_at)).unwrap();
    assert!(pose_of(&db, "portcullis", up_at + 1500) <= -2199.0);
    let err = use_thing(&db, PLAYER, thing("windlass"), Some([-7000, 3400, -13_600]), up_at + 2000).unwrap_err();
    assert!(err.contains("will not hold"), "{err}");
}

#[test]
fn the_plate_opens_the_trap_and_the_weight_falls_onto_whoever_is_under_it() {
    let db = arena();
    assert!(plate(&db, PLAYER, [0, 0, 0], T0).is_err(), "not on the plate");
    plate(&db, PLAYER, [-7000, 0, -12_300], T0).unwrap();
    assert!(pose_of(&db, "murder-weight", T0 + 2000) <= -3399.0, "on the floor");
    assert!(crate::place::hinge_open(&crate::place::get().plan.mechs[mech("murder-trap")], pose_of(&db, "murder-trap", T0 + 1000)));
    // caught under it as it comes down: struck
    let b = crate::place::get();
    let block = b.mech_blocks[mech("murder-weight")][0];
    let t = T0 + 580; // (fallen 1.65 m: at a standing head)
    let c = Caught { body: PLAYER, mech: mech("murder-weight") as u16, block, what: 0, pose: Pose::rest([-7000, 0, -12_300], 0) };
    match caught(&db, &c, t).unwrap() {
        Outcome::Struck(s) => assert!(s.momentum > 0, "{s:?}"),
        o => panic!("{o:?}"),
    }
    // a body well away is not caught by it
    let far = Caught { pose: Pose::rest([0, 0, 0], 0), ..c };
    assert!(caught(&db, &far, t + 10).is_err());
}

#[test]
fn a_body_in_the_turning_gears_is_struck_and_a_closing_door_stalls_on_one() {
    let db = arena();
    let b = crate::place::get();
    let gear = mech("mill-gear");
    // a block of the great gear at its south-east, near the floor
    let block = *b.mech_blocks[gear].iter().find(|&&id| b.block(id).unwrap()[1] <= 400).unwrap();
    let c = Caught { body: PLAYER, mech: gear as u16, block, what: 0, pose: Pose::rest([-20_000, 0, 19_400], 0) };
    match caught(&db, &c, T0).unwrap() {
        Outcome::Struck(s) => assert!(s.momentum > 0, "{s:?}"),
        o => panic!("{o:?}"),
    }
    // the gears stopped (the sluice shut and the race run dry): nothing
    crate::water::set_sluice(&db, true, T0).unwrap();
    assert!(caught(&db, &c, T0 + 600_000).is_err(), "still");
    // a door shut on a body: a hand's drive stalls on it
    let door = mech("door-mill");
    assert_eq!(use_thing(&db, PLAYER, thing("door-mill"), Some([-20_300, 0, 13_600]), T0), Ok(Done::Door(false)));
    let dblock = b.mech_blocks[door][0];
    let d = Caught { body: CLONE, mech: door as u16, block: dblock, what: 0, pose: Pose::rest([-20_600, 0, 14_150], 0) };
    let mid = pose_of(&db, "door-mill", T0 + 300);
    assert_eq!(caught(&db, &d, T0 + 300).unwrap(), Outcome::Stalled);
    assert!((pose_of(&db, "door-mill", T0 + 800) - mid).abs() < 1.0, "held where it was");
}

#[test]
fn a_hung_thing_pushed_swings_and_strikes_what_it_swings_into() {
    let db = arena();
    let b = crate::place::get();
    let ch = mech("chandelier");
    // from the second floor's edge of the shaft
    let at = Some([13_400, 6000, 13_000]);
    assert!(use_thing(&db, PLAYER, thing("chandelier"), Some([0, 0, 0]), T0).is_err());
    assert_eq!(use_thing(&db, PLAYER, thing("chandelier"), at, T0), Ok(Done::Pushed));
    let k = knobs(&db);
    let w = (G_MM_S2 / swing_len(b, ch)).sqrt();
    let quarter = T0 + (std::f64::consts::FRAC_PI_2 / w * 1000.0) as u64;
    let a = pose_of(&db, "chandelier", quarter);
    assert!(a > 0.8 * k.push_mrad as f64 && a <= k.push_mrad as f64, "out at a quarter swing: {a}");
    // pushed again, more; no more than its most
    for i in 1..10 {
        use_thing(&db, PLAYER, thing("chandelier"), at, T0 + i * 100).unwrap();
    }
    let row = db.read(|r| r.mechs.get(&(ch as u32))).unwrap().unwrap();
    assert_eq!(row.from, b.plan.mechs[ch].hi);
    // swinging back through the bottom, fast: a body there is struck
    let block = b.mech_blocks[ch][0];
    let t = row.start_ms + (std::f64::consts::PI / w * 1000.0) as u64;
    let c = Caught { body: CLONE, mech: ch as u16, block, what: 0, pose: Pose::rest([15_000, 6000, 13_000], 0) };
    match caught(&db, &c, t).unwrap() {
        Outcome::Struck(s) => assert!(s.momentum > 0, "{s:?}"),
        o => panic!("{o:?}"),
    }
    let after = db.read(|r| r.mechs.get(&(ch as u32))).unwrap().unwrap();
    assert!(after.from < row.from, "it keeps less of its swing");
    // the frame says it swings
    let f = db.read(|r| frame(r, t)).unwrap();
    assert!(f.lines().any(|l| l.starts_with(&format!("{ch} ")) && l.ends_with(" 2")), "{f}");
}

#[test]
fn the_frame_gives_each_motion_of_its_own_and_r_puts_them_back() {
    let db = arena();
    let f = db.read(|r| frame(r, T0)).unwrap();
    let b = crate::place::get();
    let own = b.plan.mechs.iter().filter(|m| !matches!((m.kind, m.driver), (MechKind::Turn, Driver::Mech(_)))).count();
    assert_eq!(f.lines().count(), 1 + own, "{f}");
    let wheel = mech("mill-wheel");
    let line = f.lines().find(|l| l.starts_with(&format!("{wheel} "))).unwrap();
    let k = knobs(&db);
    assert!(line.ends_with(&format!(" {} 0 -1 0", k.wheel_mrad_s)), "{line}");
    use_thing(&db, PLAYER, thing("door-mill"), Some([-20_300, 0, 13_600]), T0).unwrap();
    bodies::reset(&db).unwrap();
    assert_eq!(db.read(|r| r.mechs.iter().count()), 0);
}
