//! Modern guns, slice 3: a grenade bursts.
//!
//! The page that flies a grenade sees it land (on the place or a body) and
//! says so: `burst <grenade> <x y z mm>`. The server holds that to the
//! grenade's flight (in flight, no further from where it left than it
//! could have flown since) and, in one transaction, takes the grenade out
//! of the world and breaks the place round the point: each block within
//! [`CUT_MM`] is knocked out (a ground column only cratered), each further
//! off within [`RADIUS_MM`] cracked two levels, what they held falls
//! (`matter::settle`), and what burns there catches (the blast sears).
//! Then each fighter whose middle is within [`RADIUS_MM`] is struck by the
//! blast, a strike of its own: a wide blunt face driven into the side that
//! faced it (`strike::apply_landing`, as a fall's slab is), with momentum
//! [`BLAST_NS`] at the point falling to none at the edge.

use fold3::schema::Db;

use crate::matter::Refused;
use crate::pose::Pose;
use crate::schema::{Arena, BodyId, ItemId, Place};
use crate::strike::{Ground, Sample};

/// mm: blocks this near the burst are knocked out.
pub const CUT_MM: i64 = 1400;
/// mm: the blast's reach: blocks cracked, bodies struck.
pub const RADIUS_MM: i64 = 3500;
/// N·s: the blast's push on a body at the point (none at the reach).
pub const BLAST_NS: i64 = 220;
/// mm a body's middle stands over its feet.
const MIDDLE_MM: i32 = 1000;
/// mm a burst may lie past where its grenade could have flown (the page's
/// frame and the link's lag).
const SLACK_MM: i64 = 3000;

/// How near point `p` is to box `bx` (mm: x0 y0 z0 x1 y1 z1).
fn to_box(p: [i32; 3], bx: &[i32; 6]) -> i64 {
    let mut d2 = 0i64;
    for a in 0..3 {
        let v = if p[a] < bx[a] { bx[a] - p[a] } else if p[a] > bx[3 + a] { p[a] - bx[3 + a] } else { 0 };
        d2 += i64::from(v) * i64::from(v);
    }
    (d2 as f64).sqrt() as i64
}

/// Grenade `item` bursts at `at` (mm), seen by its page at `now_ms` (see
/// the module). Returns the blocks it changed and the bodies it struck.
pub fn burst(db: &Db<Arena>, item: ItemId, at: [i32; 3], now_ms: u64) -> Result<(usize, usize), String> {
    explode(db, item, at, now_ms, |r| {
        let Some(row) = r.items.get(&item)? else { return Ok(Some(format!("there is no item {item}"))) };
        if row.weapon != crate::gun::GRENADE || !matches!(row.at, Place::Flying { .. }) {
            return Ok(Some(format!("item {item} is not a grenade in flight")));
        }
        let Some(l) = r.loosed.get(&item)? else { return Ok(Some(format!("item {item} is not in flight"))) };
        let flown = i64::from(l.speed_mm_s.max(0)) * i64::try_from(now_ms.saturating_sub(l.at_ms)).unwrap_or(i64::MAX / 1_000_000) / 1000;
        let off = (0..3).map(|a| i64::from(at[a] - l.from[a]).pow(2)).sum::<i64>();
        if (off as f64).sqrt() as i64 > flown + SLACK_MM {
            return Ok(Some(format!("grenade {item} could not have flown so far")));
        }
        Ok(None)
    })
}

/// Item `item` bursts at `at` (mm) as a grenade does ([`burst`]), once
/// `check` (reading the arena as it stands) finds no reason it may not
/// (`Some(why)`): the launcher's grenade landing, or (crippling, round 2)
/// a hand grenade set off on a body or in a hand.
pub fn explode(db: &Db<Arena>, item: ItemId, at: [i32; 3], now_ms: u64, check: impl Fn(&crate::schema::ArenaRead<'_>) -> fold3::Result<Option<String>>) -> Result<(usize, usize), String> {
    let refuse = |why: String| -> fold3::Result<_> { Err(fold3::Error::reject(Refused(why))) };
    let near: Vec<(BodyId, crate::schema::Stance, i64)> = db
        .write(|tx| {
            let r = tx.read();
            if let Some(why) = check(&r)? {
                return refuse(why);
            }
            let mut bodies = Vec::new();
            for body in crate::bodies::FIGHTERS {
                let Some(s) = r.stance.get(&body)? else { continue };
                if !r.bodies.contains(&body)? {
                    continue;
                }
                let mid = [s.pos_mm[0], s.pos_mm[1] + MIDDLE_MM, s.pos_mm[2]];
                let d = ((0..3).map(|a| i64::from(mid[a] - at[a]).pow(2)).sum::<i64>() as f64).sqrt() as i64;
                if d < RADIUS_MM {
                    bodies.push((body, s, d));
                }
            }
            drop(r);
            tx.items.remove(&item)?;
            crate::items::forget(tx, item)?;
            tx.loosed.remove(&item)?;
            let b = crate::place::get();
            let ch = crate::matter::read(&tx.read())?;
            let reach = RADIUS_MM as i32;
            let mut ids: Vec<u32> = Vec::new();
            b.near_ids(at[0] - reach, at[2] - reach, at[0] + reach, at[2] + reach, |id| ids.push(id));
            ids.sort_unstable();
            ids.dedup();
            let mut hits: Vec<(u32, bool)> = Vec::new();
            for id in ids {
                let Some(bx) = crate::matter::box_of(b, &ch, id) else { continue };
                let d = to_box(at, &bx);
                if d <= RADIUS_MM {
                    hits.push((id, d <= CUT_MM));
                }
            }
            // (the nearest first: what they held falls before the rest is reached)
            for (id, near) in hits {
                crate::matter::blast_block(tx, id, near, now_ms)?;
            }
            Ok(bodies)
        })
        .map_err(crate::matter::refusal)?;
    let blocks = db.read(|r| r.place_changes.len()).unwrap_or(0) as usize;
    let mut struck = 0;
    for (body, s, d) in near {
        if blow(db, body, &s, at, d, now_ms).is_ok() {
            struck += 1;
        }
    }
    Ok((blocks, struck))
}

/// The blast strikes `body` (standing as `s`, its middle `d` mm from the
/// burst at `at`): a wide blunt face across the side that faced the burst,
/// driven `fall::DEPTH_MM` into it at its middle's height.
fn blow(db: &Db<Arena>, body: BodyId, s: &crate::schema::Stance, at: [i32; 3], d: i64, now_ms: u64) -> Result<(), String> {
    let pose = Pose::rest(s.pos_mm, s.yaw_mrad);
    let (placed, area) = db
        .read(|r| -> fold3::Result<_> { Ok((crate::pose::place(r, body, &pose)?, crate::matter::Knobs::read(r)?.area)) })
        .map_err(|e| e.to_string())?;
    if placed.is_empty() {
        return Err("nothing to strike".into());
    }
    let n = placed.len() as f32;
    let c = [0, 1, 2].map(|a| placed.iter().map(|p| p.world_mm[a]).sum::<f32>() / n);
    // (from the burst toward the body, level)
    let (mut ux, mut uz) = (c[0] - at[0] as f32, c[2] - at[2] as f32);
    let ul = (ux * ux + uz * uz).sqrt();
    if ul < 1.0 {
        (ux, uz) = (0.0, 1.0);
    } else {
        (ux, uz) = (ux / ul, uz / ul);
    }
    let (px, pz) = (-uz, ux);
    let near = placed.iter().map(|p| (p.world_mm[0] - c[0]) * ux + (p.world_mm[2] - c[2]) * uz).fold(0.0f32, f32::min);
    let half = placed.iter().map(|p| ((p.world_mm[0] - c[0]) * px + (p.world_mm[2] - c[2]) * pz).abs()).fold(0.0f32, f32::max) + 50.0;
    let start = near - crate::voxels::VOXEL_MM as f32 / 2.0 - crate::fall::SLAB_HALF_MM as f32 - 5.0;
    let steps = 8;
    let path: Vec<Sample> = (0..steps)
        .map(|i| {
            let t = start + crate::fall::DEPTH_MM as f32 * i as f32 / (steps - 1) as f32;
            let m = [c[0] + ux * t, c[1], c[2] + uz * t];
            Sample { base: [m[0] - px * half, m[1], m[2] - pz * half], tip: [m[0] + px * half, m[1], m[2] + pz * half] }
        })
        .collect();
    let ns = BLAST_NS * (RADIUS_MM - d).max(0) / RADIUS_MM;
    let units = i32::try_from(ns * crate::force::units_per_kns() / 1000).unwrap_or(i32::MAX);
    if units <= 0 {
        return Err("too far".into());
    }
    let g = Ground { weapon: crate::fall::ground((2.0 * half).ceil() as i32, area), units };
    crate::strike::apply_landing(db, body, pose, path, 20, &g, now_ms).map(|_| ())
}

// ---- (slice 4) the flamethrower's fuel ----

/// ml of oil a glob of fuel spills, and how wide (mm).
pub const GLOB_ML: i64 = 60;
pub const GLOB_SPILL_MM: i64 = 350;
/// mm under a glob's landing that a block's top may lie and still be lit.
const LIT_UNDER_MM: i32 = 500;

/// Glob `item` of burning fuel lands at `at` (mm), on body `body` (0: the
/// place), as its page sees it at `now_ms`: it is gone, its oil spilt there
/// (`fire::spill`) and alight (each block topped just under it kindled), so
/// it burns on for its fuel; a body it lands on (its middle within reach of
/// the point) is oiled and catches at the torso and the part nearest.
pub fn douse(db: &Db<Arena>, item: ItemId, at: [i32; 3], body: BodyId, now_ms: u64) -> Result<(), String> {
    let refuse = |why: String| -> fold3::Result<_> { Err(fold3::Error::reject(Refused(why))) };
    db.write(|tx| {
        let r = tx.read();
        let Some(row) = r.items.get(&item)? else { return refuse(format!("there is no item {item}")) };
        if row.weapon != crate::gun::NAPALM || !matches!(row.at, Place::Flying { .. }) {
            return refuse(format!("item {item} is not fuel in flight"));
        }
        let Some(l) = r.loosed.get(&item)? else { return refuse(format!("item {item} is not in flight")) };
        let flown = i64::from(l.speed_mm_s.max(0)) * i64::try_from(now_ms.saturating_sub(l.at_ms)).unwrap_or(i64::MAX / 1_000_000) / 1000;
        let off = (0..3).map(|a| i64::from(at[a] - l.from[a]).pow(2)).sum::<i64>();
        if (off as f64).sqrt() as i64 > flown + SLACK_MM {
            return refuse(format!("fuel {item} could not have flown so far"));
        }
        let mut lit_body = None;
        if body != 0 && let Some(s) = r.stance.get(&body)? {
            let mid = [s.pos_mm[0], s.pos_mm[1] + MIDDLE_MM, s.pos_mm[2]];
            let d = ((0..3).map(|a| i64::from(mid[a] - at[a]).pow(2)).sum::<i64>() as f64).sqrt() as i64;
            if d < 1600 {
                lit_body = Some((body, at[1] - s.pos_mm[1]));
            }
        }
        drop(r);
        tx.items.remove(&item)?;
        crate::items::forget(tx, item)?;
        tx.loosed.remove(&item)?;
        if let Some((body, up)) = lit_body {
            let was = tx.read().burning.get(&body)?.unwrap_or_default();
            // (the part nearest by height: the head high, the legs low)
            let part = if up > 1500 { crate::anatomy::HEAD } else if up < 800 { crate::anatomy::HIPS } else { crate::anatomy::TORSO };
            let bits = (1u16 << crate::anatomy::TORSO) | (1u16 << part);
            tx.burning.upsert(body, crate::schema::BodyFire { oiled_ms: now_ms, aflame: was.aflame | bits, ..was })?;
            return Ok(());
        }
        crate::fire::spill(tx, at, GLOB_ML, GLOB_SPILL_MM, now_ms)?;
        let b = crate::place::get();
        let ch = crate::matter::read(&tx.read())?;
        let r = GLOB_SPILL_MM as i32;
        let mut ids = Vec::new();
        b.near_ids(at[0] - r, at[2] - r, at[0] + r, at[2] + r, |id| ids.push(id));
        ids.sort_unstable();
        ids.dedup();
        for id in ids {
            let Some(bx) = crate::matter::box_of(b, &ch, id) else { continue };
            if bx[4] <= at[1] + 50 && bx[4] >= at[1] - LIT_UNDER_MM || to_box(at, &bx) < 60 {
                crate::fire::kindle(tx, id, now_ms)?;
            }
        }
        Ok(())
    })
    .map_err(crate::matter::refusal)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::{BlockState, ItemRow, Loosed};

    const T0: u64 = 1_000_000;

    #[test]
    fn a_grenade_knocks_out_the_place_round_it_and_strikes_the_body_near() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let b = crate::place::get();
        // (the old room's cobble, at head height, and the clone beside it)
        let at = [200, 1500, -9500];
        let mut id = None;
        b.near_ids(at[0], at[2], at[0], at[2], |i| {
            let k = b.block(i).unwrap();
            if (0..3).all(|a| at[a] >= k[a] && at[a] < k[3 + a]) {
                id = Some(i);
            }
        });
        let id = id.expect("the cobble");
        let item: ItemId = 3;
        db.write(|tx| {
            let row = tx.items.get(&item)?.unwrap();
            tx.items.upsert(item, ItemRow { weapon: crate::gun::GRENADE.into(), at: Place::Flying { by: PLAYER }, ..row })?;
            tx.loosed.upsert(item, Loosed { by: PLAYER, at_ms: T0 - 1000, speed_mm_s: 75_000, from: [at[0], at[1], at[2] - 20_000], vel: [0, 0, 75_000] })?;
            tx.stance.upsert(CLONE, crate::schema::Stance { pos_mm: [at[0] + 1200, at[1] - 1000, at[2]], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })
        })
        .unwrap();
        let before = db.read(|r| r.voxels.len()).unwrap();
        let (_, struck) = burst(&db, item, at, T0).unwrap();
        let level = db.read(|r| r.place_changes.get(&id)).unwrap().unwrap_or_default().level;
        assert_eq!(level, BlockState::GONE, "the block under it is knocked out");
        assert!(db.read(|r| r.items.get(&item)).unwrap().is_none(), "the grenade is gone");
        assert_eq!(struck, 1, "the clone is struck");
        let after = db.read(|r| r.voxels.len()).unwrap();
        assert!(after <= before);
        assert!(burst(&db, item, at, T0).is_err(), "it bursts once");
    }

    #[test]
    fn fuel_spills_and_burns_where_it_lands_and_sets_a_body_alight() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let fly = |item: ItemId, at: [i32; 3]| {
            db.write(|tx| {
                let row = tx.items.get(&item)?.unwrap();
                tx.items.upsert(item, ItemRow { weapon: crate::gun::NAPALM.into(), at: Place::Flying { by: PLAYER }, ..row })?;
                tx.loosed.upsert(item, Loosed { by: PLAYER, at_ms: T0 - 500, speed_mm_s: 18_000, from: [at[0], at[1] + 500, at[2] - 5000], vel: [0, 0, 18_000] })
            })
            .unwrap();
        };
        // (on the floor of the old room)
        let at = [0, 0, -5000];
        fly(3, at);
        douse(&db, 3, at, 0, T0).unwrap();
        let lit = db.read(|r| r.fires.iter().filter(|f| f.as_ref().is_ok_and(|(_, f)| f.oil_ml > 0 || f.heat > 0)).count());
        assert!(lit > 0, "the floor there is oiled and hot");
        // (on the clone)
        db.write(|tx| tx.stance.upsert(CLONE, crate::schema::Stance { pos_mm: [0, 0, -3000], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })).unwrap();
        fly(1, [0, 1200, -3000]);
        douse(&db, 1, [0, 1200, -3000], CLONE, T0).unwrap();
        let f = db.read(|r| r.burning.get(&CLONE)).unwrap().unwrap();
        assert!(f.aflame != 0 && f.oiled_ms == T0, "the clone is oiled and alight");
    }
}
