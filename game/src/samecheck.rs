//! (Performance pass, slice 4) Same input, old code against new: a
//! scripted run of strikes, deaths, lays, restocks and pickups on a store
//! with kitted corpses.
//!
//! - `samecheck_digests` (ignored): the store's rows, views and item frames
//!   and what each lookup by holder says, digested after each step
//!   (`SAMECHECK_OUT=<file>` writes them, `SAMECHECK_WANT=<file>` compares;
//!   `SAMECHECK_CORPSES`, 3). Run on the old item scans and on the
//!   `held_by` view: the same 33 lines.
//! - `samecheck_times` (ignored): each step's time, best of three, with 50
//!   corpses (`SAMECHECK_DISK=<dir>` for a store on disk, as the server's).
//! - `held_by_is_every_item_by_its_holder` and
//!   `held_now_is_the_committed_items_read_again` (kept): the view against
//!   a full read of the items after each step, and in a transaction.
//!
//! `cargo test -p duel --release samecheck_ -- --ignored --nocapture`

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};

use fold3::schema::Db;

use crate::anatomy::{TORSO, body_pivot};
use crate::bodies::{self, CLONE, LEFT, PLAYER, RIGHT};
use crate::pose::{self, Placed, Pose};
use crate::schema::{self, Arena, BodyId, Kind, PartIx, Place};
use crate::strike::{Placement, Request, Sample, Target};

const T0: u64 = 1_000_000;

fn h<T: std::fmt::Debug>(hs: &mut DefaultHasher, v: &T) {
    format!("{v:?}").hash(hs);
}

macro_rules! table {
    ($r:expr, $hs:expr, $out:expr, $($t:ident),*) => {
        $(
            let mut one = DefaultHasher::new();
            let mut n = 0usize;
            for row in $r.$t.iter() {
                h(&mut one, &row.unwrap());
                n += 1;
            }
            $out.push(format!("{}={}:{:016x}", stringify!($t), n, one.finish()));
            h($hs, &one.finish());
        )*
    };
}

/// The store's rows and the item frames, digested.
fn digest(db: &Db<Arena>) -> String {
    db.read(|r| {
        let mut hs = DefaultHasher::new();
        let mut parts: Vec<String> = Vec::new();
        table!(r, &mut hs, parts, items, item_voxels, holds, bodies, voxels, paint_body, wounds, suits, shed, stance, moves, breaks, deaths, item_fire, loosed, harms, straps, profiles, vitals, baseline, signal, elements);
        // (a strewn corpse is laid at the wall clock's time: born_ms left out)
        let mut one = DefaultHasher::new();
        for row in r.pieces.iter() {
            let (id, p) = row.unwrap();
            h(&mut one, &(id, crate::schema::PieceRow { born_ms: 0, ..p }));
        }
        parts.push(format!("pieces:{:016x}", one.finish()));
        h(&mut hs, &one.finish());
        table!(r, &mut hs, parts, intact, bone_ok, part_works, organs, organ_ok, brain_sound, brain_half, caps);
        let mut frames = DefaultHasher::new();
        h(&mut frames, &crate::session::holds_frame(r).unwrap());
        h(&mut frames, &crate::session::rack_frame(r).unwrap());
        h(&mut frames, &crate::session::floor_frame(r).unwrap());
        h(&mut frames, &crate::session::caps_frame(r).unwrap());
        let mut stand: Vec<_> = crate::session::stand_pieces(r).unwrap().into_iter().collect();
        stand.sort();
        h(&mut frames, &stand);
        h(&mut frames, &crate::shot::arrows(r).unwrap());
        let items: Vec<u32> = r.items.iter().map(|row| row.unwrap().0).collect();
        for &i in &items {
            h(&mut frames, &crate::session::worn_frame(r, i).unwrap());
        }
        // what each body's lookups say
        let bodies: Vec<BodyId> = r.bodies.iter().map(|row| row.unwrap().0).collect();
        for &b in &bodies {
            h(&mut frames, &crate::bandage::pouches_of(r, b).unwrap());
            h(&mut frames, &crate::gear::hung_of(r, b).unwrap());
            h(&mut frames, &crate::gear::worn_pack(r, b).unwrap());
            h(&mut frames, &crate::shot::carried(r, b).unwrap());
            h(&mut frames, &crate::shot::lodged_in(r, b).unwrap());
            h(&mut frames, &crate::fall::mass_g(r, b).unwrap());
            h(&mut frames, &crate::fall::armour_g(r, b).unwrap());
            h(&mut frames, &crate::stomp::foot_name(r, b, 0).unwrap());
            h(&mut frames, &crate::stomp::foot_name(r, b, 1).unwrap());
            h(&mut frames, &crate::cold::keep_pm(r, b, 300, 200, &crate::cold::Knobs::read(r).unwrap()).unwrap());
        }
        for &i in &items {
            h(&mut frames, &crate::shot::quiver(r, i).unwrap());
            h(&mut frames, &crate::gun::rounds(r, i).unwrap());
        }
        h(&mut frames, &crate::items::top_id(r).unwrap());
        parts.push(format!("frames:{:016x}", frames.finish()));
        h(&mut hs, &frames.finish());
        format!("{:016x} {}", hs.finish(), parts.join(" "))
    })
}

/// [`digest`] with the store read through the write side's lookups too
/// (each with this transaction's writes), in a transaction written back.
fn tx_digest(db: &Db<Arena>) -> String {
    let mut hs = DefaultHasher::new();
    let _ = db.write(|tx| {
        let bodies: Vec<BodyId> = tx.read().bodies.iter().map(|row| row.unwrap().0).collect();
        for &b in &bodies {
            h(&mut hs, &crate::armour::worn(tx, b)?);
            for spot in 0..4 {
                h(&mut hs, &crate::gear::hung_at(tx, b, spot)?);
            }
            h(&mut hs, &bodies::item_at(tx, &Place::Stowed { body: b })?);
            h(&mut hs, &bodies::item_at(tx, &Place::OnBack { body: b })?);
        }
        let pieces: Vec<BodyId> = tx.read().pieces.iter().map(|row| row.unwrap().0).collect();
        for &p in &pieces {
            h(&mut hs, &bodies::item_on_floor(tx, p)?);
        }
        h(&mut hs, &bodies::rack_taken(tx)?);
        for place in 0..schema::RACK_PLACES {
            h(&mut hs, &bodies::item_at(tx, &Place::Rack(place))?);
        }
        let items: Vec<u32> = tx.read().items.iter().map(|row| row.unwrap().0).collect();
        for &i in &items {
            h(&mut hs, &crate::gear::packed(tx, i)?);
        }
        Err::<(), _>(fold3::Error::reject(Stop))
    });
    format!("{:016x}", hs.finish())
}

#[derive(Debug)]
struct Stop;
impl std::fmt::Display for Stop {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("stop")
    }
}
impl std::error::Error for Stop {}

/// A blade across `body`'s `part` at body height `y_mm` (as the strike
/// tests' `row_sweep_on`).
fn sweep(db: &Db<Arena>, body: BodyId, p: &Pose, part: PartIx, y_mm: i32) -> Vec<Sample> {
    let placed = db.read(|r| pose::place(r, body, p)).unwrap();
    let mine: Vec<&Placed> = placed.iter().filter(|q| q.key.part == part).collect();
    let row_y = mine.iter().map(|q| q.key.y).min_by_key(|&y| (body_pivot(part)[1] + 20 * i32::from(y) - y_mm).abs()).unwrap();
    let row: Vec<[f32; 3]> = mine.iter().filter(|q| q.key.y == row_y).map(|q| q.world_mm).collect();
    let lo = |i: usize| row.iter().map(|c| c[i]).fold(f32::INFINITY, f32::min);
    let hi = |i: usize| row.iter().map(|c| c[i]).fold(f32::NEG_INFINITY, f32::max);
    let y = row[0][1];
    let n = 33;
    (0..n)
        .map(|i| {
            let t = i as f32 / (n - 1) as f32;
            let z = (hi(2) + 40.0) + (lo(2) - 40.0 - (hi(2) + 40.0)) * t;
            Sample { base: [hi(0), y, z], tip: [lo(0), y, z] }
        })
        .collect()
}

fn blow(db: &Db<Arena>, target: BodyId, p: &Pose, weapon: &str, charge: i32) -> Request {
    Request {
        attacker: PLAYER,
        weapon: weapon.into(),
        attack: "heavy".into(),
        variant: "sweep".into(),
        speed_mm_s: 0,
        charge_pm: charge,
        span_ms: 400,
        path: sweep(db, target, p, TORSO, 1310),
        targets: vec![Target { body: target, at: Placement::Posed(p.clone()) }],
        weapons: Vec::new(),
        hand: None,
    }
}

fn stance_pose(db: &Db<Arena>, body: BodyId) -> Pose {
    let s = db.read(|r| r.stance.get(&body)).unwrap();
    match s {
        Some(s) => Pose::rest(s.pos_mm, s.yaw_mrad),
        None => Pose::rest([0, 0, -1500], 0),
    }
}

/// The items lying loose by weapon, in id order: (piece, weapon).
fn lying(db: &Db<Arena>) -> Vec<(BodyId, String)> {
    db.read(|r| r.pieces.iter().filter_map(|row| row.ok()).filter(|(_, p)| p.kind == Kind::Item).map(|(id, p)| (id, p.item)).collect())
}

fn kill_clone(db: &Db<Arena>, at_ms: u64) {
    use crate::schema::{Cause, Contact, Death, Tissue, VoxelKey};
    db.write(|tx| {
        let hearts: Vec<VoxelKey> = tx
            .read()
            .voxels
            .range(VoxelKey { body: CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN }..=VoxelKey { body: CLONE, part: PartIx::MAX, x: i16::MAX, y: i16::MAX, z: i16::MAX })
            .filter_map(|row| match row {
                Ok((k, v)) if v.tissue == Tissue::Heart => Some(Ok(k)),
                Ok(_) => None,
                Err(e) => Some(Err(e)),
            })
            .collect::<fold3::Result<_>>()?;
        for k in &hearts {
            tx.voxels.remove(k)?;
        }
        tx.deaths.upsert(
            CLONE,
            Death { attacker: PLAYER, weapon: "broadsword".into(), attack: "heavy".into(), variant: "stab".into(), cause: Cause::Heart, contact: Contact::Edged, eye: false, at_ms, part: crate::schema::NO_PART, inner: false, how: 0 },
        )
    })
    .unwrap();
}

/// The scripted run: each step's name, what it returned, its time, and
/// the digests after it.
fn run(corpses: u32, check: &dyn Fn(&Db<Arena>) -> String) -> Vec<String> {
    // (`SAMECHECK_DISK=<dir>`: a store on disk, as the server's)
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let db = match std::env::var("SAMECHECK_DISK") {
        Ok(d) => {
            let dir = format!("{d}/run{}-{}", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
            let _ = std::fs::remove_dir_all(&dir);
            schema::open(&dir).unwrap()
        }
        Err(_) => schema::memory(),
    };
    bodies::ensure_spawned(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    crate::gear::lay_packs(&db, true).unwrap();
    let mut out = Vec::new();
    let mut t = T0;
    let mut step = |name: &str, db: &Db<Arena>, said: String, took: std::time::Duration| {
        let d = check(db);
        let line = format!("{name}: {said} [{:.1} ms] {d}", took.as_secs_f64() * 1000.0);
        eprintln!("{}", &line[..line.len().min(400)]);
        out.push(format!("{name}: {said} {d}"));
        out.push(format!("TIME {name} {:.3}", took.as_secs_f64() * 1000.0));
    };
    macro_rules! timed {
        ($name:expr, $e:expr) => {{
            let s = std::time::Instant::now();
            let said = format!("{:?}", $e);
            let took = s.elapsed();
            step($name, &db, said, took);
        }};
    }
    timed!("suit player", crate::armour::choose(&db, PLAYER, crate::armour::LIGHT_PLATE));
    timed!("suit clone", crate::armour::choose(&db, CLONE, crate::armour::MAIL));
    for seed in [7u64, 8, 11] {
        timed!("add", crate::fighters::add(&db, seed));
    }
    timed!("strew", crate::fighters::strew(&db, corpses, 99));
    // restock: the player takes from the clone's stand, the stand refills
    timed!("take other", crate::armour::don_from(&db, PLAYER, CLONE, crate::armour::HEAVY_PLATE, crate::armour::HELMET, t));
    for i in 0..3 {
        t += 70_000;
        timed!(&format!("restock {i}"), crate::armour::restock(&db, t));
    }
    // restock's cost when nothing is due (as it runs four times a second)
    timed!("restock x100", (0..100).try_for_each(|_| crate::armour::restock(&db, t)));
    // strikes: the clone in mail, an extra fighter in its kit
    for (i, (target, weapon, charge)) in [(CLONE, "broadsword", 1000), (3, "broadsword", 1000), (4, "broadsword", 0), (CLONE, "broadsword", 0)].into_iter().enumerate() {
        t += 10_000;
        let p = if target == CLONE { Pose::rest([0, 0, -1500], 0) } else { stance_pose(&db, target) };
        let req = blow(&db, target, &p, weapon, charge);
        timed!(&format!("strike {i} on {target}"), crate::strike::apply(&db, &req, t, 1000).map(|s| (s.removed, s.crushed, s.stopped_pm, s.pieces)));
    }
    // a deathmatch death: fighter 3 laid down
    t += 10_000;
    timed!("lay 3", db.write(|tx| crate::fighters::lay_in(tx, 3, &Pose::rest([1500, 200, 2500], 700), t)));
    // the duel's death: the clone killed and a new one spawned
    t += 10_000;
    kill_clone(&db, t);
    t += 10_000;
    let s = crate::respawn::Spawn { at_mm: [0, 4000], yaw_mrad: 0, corpse: Pose { pitch_mrad: -1500, ..Pose::rest([1500, 200, 2500], 700) } };
    timed!("spawn", crate::respawn::spawn_suited(&db, &s, &crate::respawn::starting_loadout(), &crate::build::DEFAULT, &crate::armour::whole(crate::armour::CLOTH), t));
    // pickups: every lying thing the player can take, in turn
    let all = lying(&db);
    // (a pack first, so the pack's steps below have one to fill)
    let mut things: Vec<(BodyId, String)> = all.iter().filter(|(_, i)| i == crate::gear::PACK_ITEM).take(1).cloned().collect();
    things.extend(all.iter().filter(|(_, i)| i != crate::gear::PACK_ITEM).cloned());
    let mut n = 0;
    for (piece, item) in things {
        if n >= 8 {
            break;
        }
        t += 10_000;
        if item == crate::bandage::ROLL {
            timed!(&format!("pick roll {piece}"), crate::bandage::pick(&db, PLAYER, piece));
        } else if item == crate::gear::PACK_ITEM {
            timed!(&format!("put on pack {piece}"), crate::gear::put_on(&db, PLAYER, piece, t));
        } else {
            timed!(&format!("take {item} {piece}"), crate::rack::swap(&db, PLAYER, crate::rack::Take::Floor(piece), Some(LEFT), t));
        }
        n += 1;
    }
    t += 10_000;
    timed!("hang", crate::gear::hang(&db, PLAYER, LEFT, crate::gear::HIP_R, t));
    t += 10_000;
    timed!("stow", crate::rack::stow(&db, PLAYER, RIGHT, t));
    t += 10_000;
    timed!("draw", crate::rack::draw(&db, PLAYER, RIGHT, t));
    t += 10_000;
    timed!("unhang", crate::gear::unhang(&db, PLAYER, crate::gear::HIP_R, LEFT, t));
    t += 10_000;
    timed!("rack 3", crate::rack::swap(&db, PLAYER, crate::rack::Take::Rack(3), Some(LEFT), t));
    t += 10_000;
    timed!("pack", crate::gear::pack(&db, PLAYER, LEFT, t));
    t += 10_000;
    timed!("unpack", crate::gear::unpack(&db, PLAYER, 0, LEFT, t));
    t += 10_000;
    db.write(|tx| {
        use crate::schema::{Cause, Contact, Death};
        tx.deaths.upsert(4, Death { attacker: PLAYER, weapon: "broadsword".into(), attack: "heavy".into(), variant: "stab".into(), cause: Cause::Heart, contact: Contact::Edged, eye: false, at_ms: t, part: crate::schema::NO_PART, inner: false, how: 0 })
    })
    .unwrap();
    timed!("lay 4", crate::fighters::lay_down(&db, 4, &Pose::rest([-1500, 200, 2500], 300), t));
    timed!("remove 5", crate::fighters::remove(&db, 5));
    out
}

/// The run's lines, written to `SAMECHECK_OUT` (or compared with
/// `SAMECHECK_WANT`).
#[test]
#[ignore]
fn samecheck_digests() {
    let corpses = std::env::var("SAMECHECK_CORPSES").ok().and_then(|s| s.parse().ok()).unwrap_or(3);
    let lines = run(corpses, &|db| format!("{} tx:{}", digest(db), tx_digest(db)));
    let text: String = lines.iter().filter(|l| !l.starts_with("TIME")).map(|l| format!("{l}\n")).collect();
    if let Ok(path) = std::env::var("SAMECHECK_OUT") {
        std::fs::write(&path, &text).unwrap();
    }
    if let Ok(path) = std::env::var("SAMECHECK_WANT") {
        let want = std::fs::read_to_string(&path).unwrap();
        for (a, b) in want.lines().zip(text.lines()) {
            assert_eq!(a, b);
        }
        assert_eq!(want.lines().count(), text.lines().count());
    }
}

/// The run's timings with `SAMECHECK_CORPSES` corpses (no digests), three
/// times; each step's best.
#[test]
#[ignore]
fn samecheck_times() {
    let corpses = std::env::var("SAMECHECK_CORPSES").ok().and_then(|s| s.parse().ok()).unwrap_or(50);
    let runs: Vec<Vec<String>> = (0..3).map(|_| run(corpses, &|_| String::new())).collect();
    let mut best: Vec<(String, f64)> = Vec::new();
    for lines in &runs {
        for (i, l) in lines.iter().filter(|l| l.starts_with("TIME")).enumerate() {
            let (name, ms) = l[5..].rsplit_once(' ').unwrap();
            let ms: f64 = ms.parse().unwrap();
            if best.len() <= i {
                best.push((name.to_string(), ms));
            } else {
                best[i].1 = best[i].1.min(ms);
            }
        }
    }
    for (name, ms) in best {
        println!("BEST {name}: {ms:.1} ms");
    }
}


/// The old way, a full read: every item, grouped by what holds it.
fn by_scan(r: &crate::schema::ArenaRead<'_>) -> std::collections::BTreeMap<crate::schema::Holder, Vec<u32>> {
    let mut out: std::collections::BTreeMap<crate::schema::Holder, Vec<u32>> = Default::default();
    for row in r.items.iter() {
        let (id, i) = row.unwrap();
        out.entry(schema::holder_of(&i.at)).or_default().push(id);
    }
    out
}

/// The view, read whole and holder by holder, is the full read's grouping.
fn view_is_scan(db: &Db<Arena>) -> String {
    db.read(|r| {
        let want = by_scan(r);
        let mut got: std::collections::BTreeMap<crate::schema::Holder, Vec<u32>> = Default::default();
        for row in r.held_by.iter() {
            let (h, id, n) = row.unwrap();
            assert_eq!(n, 1, "item {id} once under {h:?}");
            got.entry(h).or_default().push(id);
        }
        assert_eq!(got, want);
        for (h, ids) in &want {
            let held: Vec<u32> = crate::items::held(r, *h).unwrap().into_iter().map(|(id, _)| id).collect();
            assert_eq!(&held, ids, "{h:?}");
        }
        format!("{} holders", want.len())
    })
}

#[test]
fn held_by_is_every_item_by_its_holder() {
    // (the scripted run with one corpse: each step's items against the view)
    let lines = run(1, &view_is_scan);
    assert!(lines.iter().any(|l| l.starts_with("lay 3: Ok")), "{lines:?}");
}

#[test]
fn held_now_is_the_committed_items_read_again() {
    // the old rule: every committed item, read again with this
    // transaction's writes, kept when what holds it now is the one asked
    let old = |tx: &crate::schema::ArenaWrite<'_>, h: crate::schema::Holder| -> Vec<(u32, crate::schema::ItemRow)> {
        let ids: Vec<u32> = tx.read().items.iter().map(|row| row.unwrap().0).collect();
        ids.into_iter().filter_map(|id| tx.items.get(&id).unwrap().map(|i| (id, i))).filter(|(_, i)| schema::holder_of(&i.at) == h).collect()
    };
    let db = schema::memory();
    bodies::ensure_spawned(&db).unwrap();
    crate::arms::seed(&db).unwrap();
    crate::armour::choose(&db, CLONE, crate::armour::MAIL).unwrap();
    let _ = db.write(|tx| {
        let r = tx.read();
        let rack: Vec<(u32, crate::schema::ItemRow)> = r.items.iter().map(|row| row.unwrap()).filter(|(_, i)| matches!(i.at, Place::Rack(_))).take(3).collect();
        let worn = crate::armour::worn(tx, CLONE)?;
        // an item moved onto the player, one moved off the clone, one made
        // on the player, one gone
        tx.items.upsert(rack[0].0, crate::schema::ItemRow { at: Place::Stowed { body: PLAYER }, ..rack[0].1.clone() })?;
        tx.items.upsert(worn[0].0, crate::schema::ItemRow { at: Place::Rack(70), ..tx.items.get(&worn[0].0)?.unwrap() })?;
        tx.items.upsert(999_999, crate::schema::ItemRow { weapon: "dagger".into(), home: -1, at: Place::Belt { body: PLAYER, slot: 9 } })?;
        tx.items.remove(&rack[1].0)?;
        let mut holders: Vec<crate::schema::Holder> = vec![crate::schema::Holder::Body(PLAYER), crate::schema::Holder::Body(CLONE), crate::schema::Holder::Air, crate::schema::Holder::Room];
        holders.extend((0..schema::RACK_PLACES).map(crate::schema::Holder::Rack));
        for h in holders {
            assert_eq!(crate::items::held_now(tx, h)?, old(tx, h), "{h:?}");
        }
        assert_eq!(bodies::item_at(tx, &Place::Stowed { body: PLAYER })?.map(|(id, _)| id), Some(rack[0].0));
        assert_eq!(bodies::item_at(tx, &Place::Rack(70))?.map(|(id, _)| id), Some(worn[0].0));
        assert!(bodies::rack_taken(tx)?[70]);
        assert!(crate::armour::worn(tx, CLONE)?.iter().all(|(id, _)| *id != worn[0].0));
        Err::<(), _>(fold3::Error::reject(Stop))
    });
}
