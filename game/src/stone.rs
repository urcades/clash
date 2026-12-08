//! Items as matter, slice 2b: a weapon meeting stone (the arena's floor and
//! walls). The browser stops a swing, or a live weapon, where it meets the
//! floor or a wall, and says so with a `stone` line; the server marks the
//! item there by the wear rule (`wear`, `damage`), the stone leading blunt
//! (a hard flat). No body is needed: a swing may meet nothing but stone.
//!
//! The force is the force model's: what the weapon brings at that point of
//! its blade at that speed (`clash::swung_by`: the weight behind the point,
//! the drive of the attack it swung), as a clash's blow is, with no roll,
//! × `wear.stone_pm` (stone gives nothing back, as a weapon does).
//! One transaction per meeting; what comes off is debris, and the piece
//! limit holds.
//!
//! The arena, slice 4 (weapons meet matter): the line may name the block
//! the weapon met. Then the item is marked by that block's material (its
//! `matter` row's `wear_pm` of a stone's: timber and earth mark it less),
//! and the block takes the meeting by its material in the same
//! transaction (`matter::strike`: marked, knocked out or cut through, and
//! what that lets fall, fallen). A block further than `matter.reach_mm`
//! from where the body was last held is not taken: the meeting is a
//! stone's, as before. A line naming no block is exactly as before.
//!
//! The flail, slice 4: a line whose attack is `flail` from a hand holding
//! a flail is its head meeting the place: the block takes the head's own
//! mass at the line's speed, a blunt face; no item is marked (the head is
//! no part of it).

use fold3::schema::Db;

use crate::bodies::{CLONE, PLAYER};
use crate::clash;
use crate::damage::{At, Side, Want, own_along};
use crate::schema::{Arena, BodyId, Contact};
use crate::wear::{self, Lead};
use crate::wield::{self, Hand};

/// At most this many `stone` lines a second per connection.
pub const PER_SECOND: u32 = 8;

/// The surfaces a `stone` line names: 0 the floor (a top), 1..=4 the walls
/// (as paint numbers them), 5 an underside (the arena, slice 4).
pub const SURFACES: u8 = 6;

/// One meeting with stone, as the `stone` line says it: whose weapon, in
/// which hand (0 left, 1 right), the attack it swung (`None`: a live
/// weapon, in no attack), where along its blade it met (0 its base, 1000
/// its tip), how nearly along its own axis it travelled (× 1000), how fast
/// that point went into the stone (mm/s), which surface, and (the arena,
/// slice 4) the block it met, if the page names one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Meeting {
    pub body: BodyId,
    pub hand: u8,
    pub attack: Option<String>,
    pub along_pm: i32,
    pub axis_cos_pm: i32,
    pub speed_mm_s: i32,
    pub surface: u8,
    pub block: Option<u32>,
}

/// Which way a surface faces into the arena, a unit vector × 1000 (what
/// breaks off flies that way).
fn normal(surface: u8) -> [i32; 3] {
    match surface {
        1 => [-1000, 0, 0],
        2 => [1000, 0, 0],
        3 => [0, 0, -1000],
        4 => [0, 0, 1000],
        5 => [0, -1000, 0],
        _ => [0, 1000, 0],
    }
}

/// Mark the item `m.body` holds in `m.hand` where it met stone (see the
/// module), in one transaction; with a block named (the arena, slice 4),
/// the block takes it too, unless it is out of reach of `at` (where the
/// body was last held, feet, mm; None: not seen, not held to it). A hand
/// holding nothing, or an item with no voxels (the gloves), is nothing to
/// mark: no error. Returns what the block took (none without one).
pub fn meet(db: &Db<Arena>, m: &Meeting, at: Option<[i32; 3]>, now_ms: u64) -> Result<crate::matter::Hit, String> {
    if m.body != PLAYER && m.body != CLONE {
        return Err(format!("only the player's or the clone's weapon meets stone, not body {}", m.body));
    }
    let b = crate::place::get();
    if let Some(id) = m.block
        && b.block(id).is_none()
    {
        return Err(format!("there is no block {id}"));
    }
    db.write(|tx| {
        let r = tx.read();
        let Some(item) = tx.holds.get(&(m.body, m.hand))? else {
            return Ok(crate::matter::Hit::default());
        };
        let held = wield::held_by(tx, m.body)?;
        let Some(holding) = held
            .iter()
            .find(|h| h.grip >= 2 || h.hand == Hand::of(m.hand))
            .cloned()
        else {
            return Ok(crate::matter::Hit::default());
        };
        // (the flail, slice 4: its head met the place, the line's attack
        // `flail`: the head's own mass at its speed, a blunt face, by the
        // block's rules as any weapon's; the head is no part of the item,
        // so nothing of the item is marked)
        if m.attack.as_deref() == Some(crate::flail::ATTACK)
            && let Some(f) = crate::lab::flail_of(&holding.name)
        {
            let ck = clash::Knobs::read(&r)?;
            let brought = clash::swung(f.head_g, i64::from(m.speed_mm_s.max(0)), ck.max_speed_mm_s, 1000);
            let reach = crate::matter::Knobs::read(&r)?.reach_mm;
            let block = m.block.filter(|&id| at.is_none_or(|p| crate::matter::within_reach(b, id, p, reach)));
            drop(r);
            return match block {
                Some(id) => {
                    crate::mech::pushed(tx, id, m.surface, now_ms)?;
                    crate::matter::strike(tx, id, Want::Face, brought, m.surface, now_ms)
                }
                None => Ok(crate::matter::Hit::default()),
            };
        }
        let Some(own) = r.weapons.get(&holding.name)? else {
            return Ok(crate::matter::Hit::default());
        };
        let shape = &holding.weapon;
        let ck = clash::Knobs::read(&r)?;
        let light = crate::strike::light_force(&r, &holding.name)?;
        let attack_force = match &m.attack {
            Some(a) => r
                .attacks
                .get(&(holding.name.clone(), a.clone()))?
                .map_or(light, |row| row.base_momentum),
            None => light,
        };
        let parts = crate::strike::parts_g(&r, shape)?;
        let w = clash::Wielded {
            parts: &parts,
            palm_mm: wield::palm_mm(shape),
            length_mm: crate::strike::blade_length(shape),
            arms: holding.grip.max(1),
            attack_force,
            light_force: light,
            soft: shape.zones.iter().any(|z| z.soft) || shape.plate().is_some(),
        };
        let force = clash::swung_by(&w, m.along_pm, m.axis_cos_pm, i64::from(m.speed_mm_s.max(0)), &ck);
        let along_mm = f64::from(m.along_pm.clamp(0, 1000)) * f64::from(shape.length_mm) / 1000.0;
        let thrust = i64::from(m.axis_cos_pm) >= ck.thrust_cos;
        let want = match shape.zone_at(along_mm.round() as i32) {
            Some(z) if z.is_pick() => if thrust { Want::Face } else { Want::Point },
            Some(z) if thrust && (z.pointed || z.contact == Contact::Piercing) => Want::Point,
            Some(z) if z.contact == Contact::Edged => Want::Edge,
            _ => Want::Face,
        };
        let wk = wear::Knobs::read(&r)?;
        // (the arena, slice 4: the block it met, its material's row, if it
        // is within reach of where the body was held)
        let reach = crate::matter::Knobs::read(&r)?.reach_mm;
        let block = m.block.filter(|&id| at.is_none_or(|p| crate::matter::within_reach(b, id, p, reach)));
        let matter = block.and_then(|id| b.block(id)).and_then(|k| b.matter(k[6]));
        let brought = force;
        // (stone gives nothing back: `wear.stone_pm` of what it brought; a
        // block by its material's share of that)
        let force = i64::try_from(i128::from(force) * i128::from(wk.stone_pm) / 1000).unwrap_or(i64::MAX);
        let force = matter.map_or(force, |mt| i64::try_from(i128::from(force) * i128::from(mt.wear_pm) / 1000).unwrap_or(i64::MAX));
        let side = Side {
            item,
            holder: m.body,
            dir: normal(m.surface),
            at: At::Along(own_along(shape, &own, along_mm)),
            want,
            force,
            lead: Lead::Blunt,
        };
        let mut mats = Vec::new();
        for name in crate::items::MATERIALS {
            mats.push(r.item_materials.get(&name.to_string())?);
        }
        let material = |i: u8| mats.get(usize::from(i)).cloned().flatten();
        let max_pieces = usize::try_from(crate::tuning::value_in(&r, "sever.max_pieces")? / 1000).unwrap_or(0);
        drop(r);
        if crate::damage::mark(tx, &side, &material, &wk)? > 0 {
            let v = side.dir.map(|d| i32::try_from(i64::from(d) * wk.debris_mm_s / 1_000_000).unwrap_or(0));
            let made = crate::damage::come_apart(tx, item, m.body, now_ms, [v[0], v[1], v[2], 0, 0, 0], &wk)?;
            if !made.is_empty() {
                crate::strike::limit_pieces(tx, max_pieces, &made, made.len())?;
            }
        }
        match block {
            // (the block by what the weapon brought: the force model's, as
            // a clash's blow, before the wear's shares; hazards, slice 3: a
            // lit torch or a hot weapon kindles it)
            Some(id) => {
                crate::fire::met_block(tx, m.body, m.hand, id, now_ms)?;
                // (hazards, slice 4: a hung thing struck swings away)
                crate::mech::pushed(tx, id, m.surface, now_ms)?;
                crate::matter::strike(tx, id, want, brought, m.surface, now_ms)
            }
            None => Ok(crate::matter::Hit::default()),
        }
    })
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{arms, bodies, items, schema};

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    fn meeting(speed_mm_s: i32, along_pm: i32, axis_cos_pm: i32) -> Meeting {
        Meeting {
            body: PLAYER,
            hand: bodies::RIGHT,
            attack: Some("heavy".into()),
            along_pm,
            axis_cos_pm,
            speed_mm_s,
            surface: 1,
            block: None,
        }
    }

    fn worn(db: &Db<Arena>, item: schema::ItemId) -> usize {
        db.read(|r| items::voxels_of(r, item)).unwrap().iter().filter(|v| v.mark > 0 || v.state > 0).count()
    }

    /// A sword's heavy cut into a wall marks its edge where it met; a slow
    /// touch marks nothing; the gloves or an empty hand are no error.
    #[test]
    fn a_swing_into_stone_marks_its_edge() {
        let db = arena();
        meet(&db, &meeting(500, 700, 0), None, 1000).unwrap();
        assert_eq!(worn(&db, 1), 0, "a slow touch");
        let before = db.read(|r| items::voxels_of(r, 1)).unwrap().len();
        meet(&db, &meeting(12_000, 700, 0), None, 2000).unwrap();
        let after = db.read(|r| items::voxels_of(r, 1)).unwrap();
        assert!(worn(&db, 1) > 0 || after.len() < before, "the edge is marked");
        // the left hand holds nothing
        meet(&db, &Meeting { hand: bodies::LEFT, ..meeting(12_000, 700, 0) }, None, 3000).unwrap();
        assert!(meet(&db, &Meeting { body: 7, ..meeting(1, 1, 1) }, None, 0).is_err());
    }

    /// Struck at stone again and again at one place, a blade wears on: the
    /// marks rise and a bite is taken, by the same rule as a clash.
    #[test]
    fn stone_wears_a_blade_on() {
        let db = arena();
        let before = db.read(|r| items::voxels_of(r, 1)).unwrap().len();
        for n in 0..12 {
            meet(&db, &meeting(15_000, 700, 0), None, 1000 + 100 * n).unwrap();
        }
        let after = db.read(|r| items::voxels_of(r, 1)).unwrap().len();
        assert!(after < before, "{after} of {before}");
    }
}

