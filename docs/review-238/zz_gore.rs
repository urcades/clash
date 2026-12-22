//! scratch: paired gore survey (main vs #238)
use duel::{arms, bodies::{self, CLONE, PLAYER}, build, grenade, kits, place, schema::{self, Kind, Stance, VoxelState}};
fn st(p: [i32; 3]) -> Stance { Stance { pos_mm: p, yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: bodies::STANDING } }
type Db = fold3::schema::Db<schema::Arena>;
fn make(kit: &str, dist: i32, seed_x: i32) -> Db {
    let db = schema::memory();
    arms::seed(&db).unwrap();
    bodies::spawn(&db, PLAYER, "a").unwrap();
    bodies::spawn(&db, CLONE, "b").unwrap();
    let k = kits::KITS.iter().find(|k| k.name == kit).unwrap();
    db.write(|tx| {
        kits::arm(tx, CLONE, k, &build::DEFAULT)?;
        tx.stance.upsert(PLAYER, st([-15000, 0, 3000]))?;
        tx.stance.upsert(CLONE, st([dist, 0, 3000 + seed_x]))?;
        grenade::stock(tx, PLAYER, 3)
    }).unwrap();
    // the clone's own grenades off, so only the thrown one counts
    let w: Vec<_> = db.read(|r| grenade::worn(r, CLONE)).unwrap();
    db.write(|tx| { for (_, i) in &w { tx.items.remove(i)?; } Ok(()) }).unwrap();
    db
}
#[derive(Default, Clone, Debug)]
struct S { dead: usize, pieces: usize, cells: usize, armour: usize, blood: i64, ms: f64, strikes: usize, crushed: usize }
fn look(db: &Db) -> S {
    db.read(|r| {
        let mut s = S::default();
        s.dead = r.deaths.contains(&CLONE).unwrap() as usize;
        s.pieces = r.pieces.iter().filter(|p| { let p = &p.as_ref().unwrap().1; p.kind == Kind::Piece && p.origin == CLONE }).count();
        for v in r.voxels.iter() { let (k, v) = v.unwrap(); if k.body == CLONE { s.cells += 1; if v.state == VoxelState::Crushed { s.crushed += 1 } } }
        for v in r.item_voxels.iter() { let _ = v.unwrap(); s.armour += 1; }
        for w in r.wounds.iter() { let ((b, _), w) = w.unwrap(); if b == CLONE { s.blood += w.drain as i64 } }
        s.strikes = r.strikes.iter().count();
        s
    })
}
#[test]
fn survey() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    let n = 6;
    println!("ROW kit dist up | dead/{n} pieces cells_lost crushed armour_lost bleed ms strikes");
    for kit in ["slugger", "page", "plain"] {
        let kit = if kit == "plain" { kits::KITS[0].name } else { kit };
        for (d, up) in [(150, 1200), (300, 100), (1000, 100), (2000, 100), (3000, 100), (5000, 100)] {
            let mut t = S::default();
            for s in 0..n {
                let db = make(kit, d, 0);
                let a = look(&db);
                let i = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
                let t0 = std::time::Instant::now();
                grenade::set_off(&db, i, [0, up, 3000], 1_000_000 + s * 977).unwrap();
                let ms = t0.elapsed().as_secs_f64() * 1e3;
                let b = look(&db);
                t.dead += b.dead; t.pieces += b.pieces; t.cells += a.cells - b.cells; t.crushed += b.crushed; t.armour += a.armour.saturating_sub(b.armour); t.blood += b.blood; t.ms += ms; t.strikes += b.strikes;
            }
            let m = n as f64;
            println!("ROW {kit} {d} {up} | {} {:.1} {:.0} {:.0} {:.0} {:.0} {:.1} {:.1}", t.dead, t.pieces as f64 / m, t.cells as f64 / m, t.crushed as f64 / m, t.armour as f64 / m, t.blood as f64 / m, t.ms / m, t.strikes as f64 / m);
        }
    }
}
/// a second and a third grenade on someone already dead (respawn wait, or the 1v1's loser)
#[test]
fn on_the_dead() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    let db = make("trooper", 150, 0);
    for k in 0..2 {
        let a = look(&db);
        let i = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
        grenade::set_off(&db, i, [0, if k == 0 { 1200 } else { 300 }, 3000], 1_000_000 + k * 3000).unwrap();
        let b = look(&db);
        println!("DEAD grenade {k}: dead {}->{} pieces {}->{} cells {}->{}", a.dead, b.dead, a.pieces, b.pieces, a.cells, b.cells);
    }
}

#[test]
fn contact() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    for kit in ["slugger", "naked"] {
        for up in [1200, 900, 100] {
            for r in [200, 300, 450, 700] {
                let (mut now, mut out, mut late, mut alive, mut t, mut pieces, mut lost, mut n) = (0, 0, 0, 0, 0u64, 0, 0, 0);
                for a in 0..12 {
                    let th = a as f64 * std::f64::consts::TAU / 12.0;
                    let db = make(kit, 0, 0);
                    let c = look(&db).cells;
                    let i = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
                    let t0 = 1_000_000 + a * 977;
                    grenade::set_off(&db, i, [(r as f64 * th.cos()) as i32, up, 3000 + (r as f64 * th.sin()) as i32], t0).unwrap();
                    let s = look(&db);
                    n += 1; pieces += s.pieces; lost += c - s.cells;
                    let caps = db.read(|r| duel::caps::read(r, CLONE)).unwrap().1;
                    if s.dead == 1 { now += 1; continue }
                    if caps & (1 << duel::caps::CONSCIOUS) == 0 { out += 1 }
                    let mut died = None;
                    for k in 1..=40 { let ms = t0 + k * 250; duel::blood::pulse(&db, &[CLONE], ms).unwrap(); if db.read(|r| r.deaths.contains(&CLONE)).unwrap() { died = Some(k * 250); break } }
                    match died { Some(ms) => { late += 1; t += ms } None => alive += 1 }
                }
                println!("ROW {kit} up {up} r {r} | killed_at_once {now}/{n} (of the rest knocked out {out}) bled_out {late} after {} ms, alive_10s {alive} | pieces {:.1} cells_lost {:.0}", if late > 0 { t / late } else { 0 }, pieces as f64 / n as f64, lost as f64 / n as f64);
            }
        }
    }
}
