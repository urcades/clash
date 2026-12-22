//! scratch: belt chains, paired between builds; and one chain over three stores
use duel::{arms, bandage, bodies::{self, CLONE, PLAYER}, build, grenade, kits, place, schema::{self, Kind, Stance, VoxelState}};
type Db = fold3::schema::Db<schema::Arena>;
fn st(p: [i32; 3], yaw: i32) -> Stance { Stance { pos_mm: p, yaw_mrad: yaw, pitch_mrad: 0, roll_mrad: 0, posture: bodies::STANDING } }
fn fill(db: &Db, who: &[([i32; 3], i32)]) {
    arms::seed(db).unwrap();
    let slight = build::named("slight").unwrap();
    let kit = kits::KITS.iter().find(|k| k.name == "trooper").unwrap();
    for (i, (p, yaw)) in who.iter().enumerate() {
        let body = [PLAYER, CLONE, 5, 6, 7, 8][i];
        db.write(|tx| build::write(tx, body, &slight)).unwrap();
        bodies::spawn(db, body, "f").unwrap();
        db.write(|tx| { kits::arm(tx, body, kit, &slight)?; bandage::stock(tx, body, bandage::START)?; grenade::stock(tx, body, grenade::START)?; tx.stance.upsert(body, st(*p, *yaw)) }).unwrap();
    }
}
// deaths, pieces (>1 cell), cells still on, on pieces, live grenades, fractures
fn look(db: &Db, b: u32) -> (bool, usize, usize, usize, usize) {
    db.read(|r| {
        let mut n = std::collections::BTreeMap::new();
        for v in r.voxels.iter() { *n.entry(v.unwrap().0.body).or_insert(0usize) += 1; }
        let (mut p, mut c) = (0, 0);
        for x in r.pieces.iter() { let (id, x) = x.unwrap(); if x.kind == Kind::Piece && x.origin == b { let k = n.get(&id).copied().unwrap_or(0); if k > 1 { p += 1 } c += k } }
        (r.deaths.contains(&b).unwrap(), p, n.get(&b).copied().unwrap_or(0), c, grenade::worn(r, b).unwrap().len())
    })
}
fn rnd(s: &mut u64) -> f64 { *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (*s >> 33) as f64 / (1u64 << 31) as f64 }
#[test]
fn belts() {
    let n: usize = std::env::var("N").map_or(120, |v| v.parse().unwrap());
    let next = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| for _ in 0..3 { s.spawn(|| {
        let _h = place::Here::set(place::index_of("field").unwrap());
        loop {
            let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            if i >= n { break }
            let mut s = 77 + 1_000_003 * i as u64; for _ in 0..4 { rnd(&mut s); }
            let (d, th) = (700. + 3800. * rnd(&mut s), 6.2832 * rnd(&mut s));
            let (ya, yb) = ((6283. * rnd(&mut s)) as i32, (6283. * rnd(&mut s)) as i32);
            let db = schema::memory();
            fill(&db, &[([-14000, 0, -14000], 0), ([0, 0, 3000], ya), ([(d * th.cos()) as i32, 0, 3000 + (d * th.sin()) as i32], yb)]);
            let item = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;
            let a = f64::from(ya) / 1000. + 1.0;
            let at = [(180. * a.cos()) as i32, 950, 3000 + (180. * a.sin()) as i32];
            let now = 1_000_000 + i as u64 * 977;
            let t = std::time::Instant::now();
            grenade::set_off(&db, item, at, now).unwrap();
            let ms = t.elapsed().as_secs_f64() * 1e3;
            let (c, y) = (look(&db, CLONE), look(&db, 5));
            for k in 1..=28 { duel::blood::pulse(&db, &[CLONE, 5], now + k * 250).unwrap(); }
            let late = look(&db, 5).0;
            println!("BELT {i} {d:.0} {} {} {} {} {} {} {} {} {} {ms:.1}", c.0 as u8, c.1, c.2, c.3, c.4, y.0 as u8, late as u8, y.4, y.2 + y.3);
        }
    }); });
}
#[test]
fn stores() {
    let _h = place::Here::set(place::index_of("yard").unwrap());
    let who = [([60_281, 3000, 40_278], 393), ([71_106, 3000, 14_144], 1963), ([72_300, 3000, 14_350], 1571), ([60_000, 3000, 10_000], 0), ([58_000, 3000, 12_000], 0), ([62_000, 3000, 20_000], 0)];
    for seed in 0..6u64 {
        for step in 0..4 {
            let mode = ["memory", "file", "live-checkpoint", "reopened"][((step + seed) % 4) as usize];
            let dir = format!("/tmp/zzstore-{}-{seed}-{mode}", std::process::id());
            let _ = std::fs::remove_dir_all(&dir);
            let mut db = if mode == "memory" { schema::memory() } else { schema::open(&dir).unwrap() };
            fill(&db, &who);
            if mode == "live-checkpoint" { db.checkpoint().unwrap(); }
            if mode == "reopened" { db.close().unwrap(); db = schema::open(&dir).unwrap(); }
            // (a match reads the bodies all the time: the blocks are warm)
            for b in [CLONE, 5] { look(&db, b); }
            let item = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;
            let e0 = db.snapshot().epoch();
            let c0 = cpu();
            let t = std::time::Instant::now();
            grenade::set_off(&db, item, [71_250, 3950, 14_050], 1_000_001 + seed * 977).unwrap();
            let ms = t.elapsed().as_secs_f64() * 1e3;
            let cms = cpu() - c0;
            let (c, y) = (look(&db, CLONE), look(&db, 5));
            println!("STORE {seed} {mode} wall {ms:.1} cpu {cms:.1} commits {} out {c:?} {y:?}", db.snapshot().epoch() - e0);
            drop(db);
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
// this thread's CPU, ms
fn cpu() -> f64 { let s = std::fs::read_to_string("/proc/thread-self/schedstat").unwrap(); s.split(' ').next().unwrap().parse::<f64>().unwrap() / 1e6 }
#[test]
fn dump() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    let db = schema::memory();
    fill(&db, &[([-14000, 0, -14000], 0), ([0, 0, 3000], 0)]);
    let item = db.read(|r| grenade::worn(r, CLONE)).unwrap()[0].1;
    grenade::set_off(&db, item, [180, 950, 3000], 1_000_000).unwrap();
    let bones = duel::rig::matrices(&duel::pose::Pose::rest([0; 3], 0));
    let mut out = String::new();
    db.read(|r| for v in r.voxels.iter() { let (k, v) = v.unwrap();
        let own = k.body == CLONE || r.pieces.get(&k.body).unwrap().is_some_and(|p| p.origin == CLONE);
        if own { let w = cw(&bones[duel::rig::bone_of(k.part, k.y)], k.x, k.y, k.z); out += &format!("{} {:.0} {:.0} {:.0} {}\n", k.body, w[0], w[1], w[2], (v.state == VoxelState::Crushed) as u8); } });
    std::fs::write(std::env::var("OUT").unwrap(), out).unwrap();
}

fn cw(m: &[f32; 16], x: i16, y: i16, z: i16) -> [f32; 3] {
    let v = duel::voxels::VOXEL_MM as f32; let l = [x, y, z].map(|c| (f32::from(c) + 0.5) * v);
    [0, 1, 2].map(|i| m[i] * l[0] + m[4 + i] * l[1] + m[8 + i] * l[2] + m[12 + i])
}
#[test]
fn corpse() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    for (d, h) in [(300, 1200), (300, 900), (300, 100), (700, 1000), (1500, 100), (3000, 100)] {
        let (mut lost, mut pieces, mut big, mut on) = (0, 0, 0, 0);
        for i in 0..10u64 {
            let db = schema::memory();
            fill(&db, &[([-14000, 0, -14000], 0), ([0, 0, 3000], 0)]);
            // killed by loss of blood: a whole body, unworn grenades
            let w: Vec<_> = db.read(|r| grenade::worn(r, CLONE)).unwrap();
            db.write(|tx| { for (_, i) in &w { tx.items.remove(i)?; }
                tx.deaths.upsert(CLONE, schema::Death { attacker: PLAYER, weapon: "x".into(), attack: "shot".into(), variant: "point".into(), cause: schema::Cause::Heart, contact: schema::Contact::Piercing, eye: false, at_ms: 999_000, part: schema::NO_PART, inner: false, how: 0 }) }).unwrap();
            let c0 = look(&db, CLONE).2;
            let item = db.read(|r| grenade::worn(r, PLAYER)).unwrap()[0].1;
            let a = i as f64 * 0.62832;
            grenade::set_off(&db, item, [(f64::from(d) * a.cos()) as i32, h, 3000 + (f64::from(d) * a.sin()) as i32], 1_000_000 + i * 977).unwrap();
            let c = look(&db, CLONE);
            lost += c0 - c.2 - c.3; pieces += c.1; on += c.2; big = big.max(c.1);
            if i == 2 && d == 300 && h != 100 { save(&db, &format!("{}-{h}", std::env::var("OUT").unwrap())); }
        }
        println!("CORPSE {d} {h}: destroyed {} pieces {:.1} (most {big}) still attached {}", lost / 10, pieces as f64 / 10., on / 10);
    }
}
fn save(db: &Db, to: &str) {
    let bones = duel::rig::matrices(&duel::pose::Pose::rest([0; 3], 0));
    let mut out = String::new();
    db.read(|r| for v in r.voxels.iter() { let (k, _) = v.unwrap();
        if k.body == CLONE || r.pieces.get(&k.body).unwrap().is_some_and(|p| p.origin == CLONE) { let w = cw(&bones[duel::rig::bone_of(k.part, k.y)], k.x, k.y, k.z); out += &format!("{} {:.0} {:.0} {:.0}\n", k.body, w[0], w[1], w[2]); } });
    std::fs::write(to, out).unwrap();
}
#[test]
fn reads() {
    let who = [([0, 0, 3000], 0), ([3000, 0, 3000], 0), ([6000, 0, 3000], 0), ([0, 0, 6000], 0), ([0, 0, 9000], 0), ([3000, 0, 9000], 0)];
    for mode in ["memory", "checkpointed"] {
        let dir = format!("/tmp/zzreads-{}", std::process::id());
        let _ = std::fs::remove_dir_all(&dir);
        let db = if mode == "memory" { schema::memory() } else { schema::open(&dir).unwrap() };
        fill(&db, &who);
        if mode != "memory" { db.checkpoint().unwrap(); }
        let n = 60;
        let (mut a, mut b, mut cells, mut av) = (0., 0., 0, 0);
        for _ in 0..n {
            let t = cpu();
            cells = db.read(|r| r.voxels.range(schema::VoxelKey { body: CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN }..schema::VoxelKey { body: CLONE + 1, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN }).map(|v| v.unwrap()).count());
            a += cpu() - t; let t = cpu();
            av = db.read(|r| r.item_voxels.iter().map(|v| v.unwrap()).count());
            b += cpu() - t;
        }
        println!("READS {mode}: one body {cells} cells {:.2} ms, all armour {av} cells {:.2} ms", a / n as f64, b / n as f64);
        drop(db); let _ = std::fs::remove_dir_all(&dir);
    }
}
#[test]
fn corpse2() {
    let _h = place::Here::set(place::index_of("field").unwrap());
    for kind in ["bare", "power", "trooper killed by a first grenade"] { for (d, h) in [(350, 1200), (390, 1000), (450, 1000), (700, 1000), (1500, 100), (3000, 100)] {
        let (mut lost, mut pieces, mut n) = (0, 0, 0);
        for i in 0..10u64 {
            let db = schema::memory();
            fill(&db, &[([-14000, 0, -14000], 0), ([0, 0, 3000], 0)]);
            let w: Vec<_> = db.read(|r| grenade::worn(r, CLONE)).unwrap();
            let arm: Vec<u32> = db.read(|r| r.items.iter().map(|x| x.unwrap()).filter(|(_, x)| matches!(x.at, schema::Place::Armour { body, .. } if body == CLONE)).map(|(i, _)| i).collect());
            db.write(|tx| { for (_, i) in &w { tx.items.remove(i)?; }
                if kind == "bare" { for i in &arm { tx.items.remove(i)?; } }
                if kind == "power" { duel::armour::set_suit(tx, CLONE, duel::armour::whole(duel::armour::POWER))?; }
                Ok(()) }).unwrap();
            let g = db.read(|r| grenade::worn(r, PLAYER)).unwrap();
            if kind.starts_with("trooper") { grenade::set_off(&db, g[1].1, [0, 1200, 3700], 990_000 + i * 977).unwrap(); if !look(&db, CLONE).0 { continue } }
            else { db.write(|tx| tx.deaths.upsert(CLONE, schema::Death { attacker: PLAYER, weapon: "x".into(), attack: "shot".into(), variant: "point".into(), cause: schema::Cause::Heart, contact: schema::Contact::Piercing, eye: false, at_ms: 999_000, part: schema::NO_PART, inner: false, how: 0 })).unwrap(); }
            let c0 = look(&db, CLONE);
            let a = i as f64 * 0.62832;
            grenade::set_off(&db, g[0].1, [(f64::from(d) * a.cos()) as i32, h, 3000 + (f64::from(d) * a.sin()) as i32], 1_010_000 + i * 977).unwrap();
            let c = look(&db, CLONE);
            n += 1; lost += c0.2 - c.2; pieces += c.1 - c0.1;
        }
        println!("CORPSE {kind} {d} mm at {h}: n {n} cells taken off the body {} new pieces {:.1}", lost / n.max(1), pieces as f64 / n.max(1) as f64);
    } }
}
