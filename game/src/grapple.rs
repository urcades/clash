//! Grappling (slice 1): one body takes hold of another with one of its own
//! parts. A hold is a `grabs` row keyed by the holder and the part it holds
//! with (a hand; a creature's jaw is the same row with its head), naming
//! the body and part held ([`Grab`]).
//!
//! - [`grab`]: an empty hand that grasps (or any other working part, for a
//!   creature's bite) takes hold of a part of another living body. The
//!   page judges the reach; the server keeps the hold.
//! - A hold stands while the holder is alive and conscious, its holding
//!   part still holds (a hand grasps and carries nothing), and the body
//!   held is alive and still has that part ([`stands`]). The `grabs` frame
//!   sends only the holds that stand, so a hold whose hand is cut, whose
//!   holder is knocked out or whose part is cut away is let go at once
//!   without a write; the row is left until the next grab or `R`.
//! - [`let_go`]: the holder lets go.
//! - [`struggle`]: the body held tries to pull free (a dash or a jump on
//!   its page), against every hold on it: each is broken with a chance by
//!   its muscle against the holder's ([`free_pm`]).
//!
//! The pages move the bodies: a body held is kept within `LEASH_MM` of its
//! holder (the holder drags it), by whichever page drives it.

use fold3::schema::Db;

use crate::anatomy::{LEFT_HAND, RIGHT_HAND};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Grab, PartIx, Tissue};

/// What a holder does with its hold ([`Grab::act`]): only holds.
pub const HOLD: u8 = 0;

/// The chance (per mille) one pull of a body held breaks one hold, with
/// both bodies of equal muscle and the hold one-handed ([`free_pm`]).
pub const FREE_PM: i64 = 300;

/// The fewest milliseconds between two pulls of one body: a pull more
/// often than this is refused (`slow down`).
pub const PULL_MS: u64 = 350;

/// The part a hand number (0 left, 1 right, as `holds` keys them) is.
pub fn hand_part(hand: u8) -> PartIx {
    if hand == 0 { LEFT_HAND } else { RIGHT_HAND }
}

/// The hand number of a holding part, when it is a hand.
pub fn hand_of(part: PartIx) -> Option<u8> {
    match part {
        LEFT_HAND => Some(0),
        RIGHT_HAND => Some(1),
        _ => None,
    }
}

fn alive_and_awake(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    if r.deaths.get(&body)?.is_some() || !r.bodies.contains(&body)? {
        return Ok(false);
    }
    let (_, caps) = crate::caps::read(r, body)?;
    Ok(caps & (1 << crate::caps::ALIVE) != 0 && caps & (1 << crate::caps::CONSCIOUS) != 0)
}

/// Whether `body`'s part `part` can hold now: a hand that grasps and
/// carries nothing; any other part that works (a jaw).
pub fn holds_with(r: &ArenaRead<'_>, body: BodyId, part: PartIx) -> fold3::Result<bool> {
    let (works, caps) = crate::caps::read(r, body)?;
    match hand_of(part) {
        Some(hand) => {
            let cap = if hand == 0 { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT };
            Ok(caps & (1 << cap) != 0 && r.holds.get(&(body, hand))?.is_none())
        }
        None => Ok(u32::from(part) < u16::BITS && works & (1 << part) != 0),
    }
}

/// Whether `body` still has some of part `part` on it (skin, flesh or
/// bone intact).
pub fn has_part(r: &ArenaRead<'_>, body: BodyId, part: PartIx) -> fold3::Result<bool> {
    for t in [Tissue::Skin, Tissue::Muscle, Tissue::Bone, Tissue::Fat] {
        if r.intact.get(&(body, part, t))?.unwrap_or(0) > 0 {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Whether the hold `g` of `holder`'s part `part` stands, as committed in
/// `r` (see the module's notes).
pub fn stands(r: &ArenaRead<'_>, holder: BodyId, part: PartIx, g: &Grab) -> fold3::Result<bool> {
    Ok(alive_and_awake(r, holder)?
        && holds_with(r, holder, part)?
        && g.target != holder
        && r.deaths.get(&g.target)?.is_none()
        && r.bodies.contains(&g.target)?
        && has_part(r, g.target, g.part)?)
}

/// Every hold that stands, in key order.
pub fn standing(r: &ArenaRead<'_>) -> fold3::Result<Vec<((BodyId, PartIx), Grab)>> {
    let mut out = Vec::new();
    for row in r.grabs.iter() {
        let ((holder, part), g) = row?;
        if stands(r, holder, part, &g)? {
            out.push(((holder, part), g));
        }
    }
    Ok(out)
}

/// `body`'s part `part` (a hand: [`hand_part`]) takes hold of `target`'s
/// part `tpart` at `now_ms`.
pub fn grab(db: &Db<Arena>, body: BodyId, part: PartIx, target: BodyId, tpart: PartIx, now_ms: u64) -> Result<(), String> {
    db.write(|tx| -> fold3::Result<Result<(), String>> {
        let r = tx.read();
        if target == body || crate::schema::is_loose(target) || !r.bodies.contains(&target)? {
            return Ok(Err(format!("body {target} cannot be held")));
        }
        if usize::from(tpart) >= crate::anatomy::PARTS.len() || !has_part(&r, target, tpart)? {
            return Ok(Err(format!("body {target} has no part {tpart}")));
        }
        if r.deaths.get(&target)?.is_some() {
            return Ok(Err(format!("body {target} is dead")));
        }
        if !alive_and_awake(&r, body)? {
            return Ok(Err(format!("body {body} cannot hold anything")));
        }
        if !holds_with(&r, body, part)? {
            return Ok(Err(format!("body {body}: that hand cannot hold")));
        }
        let g = Grab { target, part: tpart, since_ms: now_ms, act: HOLD, act_ms: now_ms, work: 0 };
        tx.grabs.upsert((body, part), g)?;
        Ok(Ok(()))
    })
    .map_err(|e| format!("could not grab: {e}"))?
}

/// `body` lets go of what its part `part` holds (nothing held: nothing
/// done).
pub fn let_go(db: &Db<Arena>, body: BodyId, part: PartIx) -> Result<(), String> {
    db.write(|tx| {
        if tx.read().grabs.get(&(body, part))?.is_some() {
            tx.grabs.remove(&(body, part))?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not let go: {e}"))
}

/// The chance (per mille) that one pull of the body held breaks a hold:
/// [`FREE_PM`] × the held body's muscle ÷ the holder's, halved when the
/// holder holds it with two parts, at most 900.
pub fn free_pm(held_muscle: i64, holder_muscle: i64, holder_parts: usize) -> i64 {
    let base = FREE_PM * held_muscle.max(1) / holder_muscle.max(1);
    let base = if holder_parts > 1 { base / 2 } else { base };
    base.clamp(30, 900)
}

/// A splitmix64 step (a roll of its own: nothing else's sequence moves).
fn splitmix(s: u64) -> u64 {
    let mut z = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// `body` pulls against every hold on it at `now_ms`: each holder's holds
/// on it are broken together, with the chance [`free_pm`] (rolled from
/// `seed`). Returns how many holders it broke free of, and how many held
/// it.
pub fn struggle(db: &Db<Arena>, body: BodyId, seed: u64, now_ms: u64) -> Result<(usize, usize), String> {
    db.write(|tx| -> fold3::Result<(usize, usize)> {
        let r = tx.read();
        let mine = crate::build::of(&r, body)?.muscle;
        let mut by: std::collections::BTreeMap<BodyId, Vec<PartIx>> = std::collections::BTreeMap::new();
        for ((holder, part), g) in standing(&r)? {
            if g.target == body {
                by.entry(holder).or_default().push(part);
            }
        }
        let (mut freed, n) = (0, by.len());
        let mut s = seed ^ now_ms ^ u64::from(body).wrapping_mul(0x2545_f491_4f6c_dd1d);
        for (holder, parts) in by {
            let theirs = crate::build::of(&r, holder)?.muscle;
            s = splitmix(s);
            if ((s % 1000) as i64) < free_pm(i64::from(mine), i64::from(theirs), parts.len()) {
                for part in parts {
                    tx.grabs.remove(&(holder, part))?;
                }
                freed += 1;
            }
        }
        Ok((freed, n))
    })
    .map_err(|e| format!("could not pull free: {e}"))
}

/// Every hold cleared (`R`).
pub fn clear(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    tx.grabs.clear()
}

/// Every hold `body` has or is held by, cleared (its body removed).
pub fn clear_body(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let rows: Vec<((BodyId, PartIx), Grab)> = tx.read().grabs.iter().collect::<fold3::Result<_>>()?;
    for ((holder, part), g) in rows {
        if holder == body || g.target == body {
            tx.grabs.remove(&(holder, part))?;
        }
    }
    Ok(())
}

/// The `grabs` frame's rows at `now_ms`: per hold that stands, the
/// holder, its holding part, the body and part held, ms since the hold,
/// the act and ms since it began, and its work.
pub fn frame_rows(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<[u64; 8]>> {
    Ok(standing(r)?
        .into_iter()
        .map(|((holder, part), g)| {
            [
                u64::from(holder),
                u64::from(part),
                u64::from(g.target),
                u64::from(g.part),
                now_ms.saturating_sub(g.since_ms),
                u64::from(g.act),
                now_ms.saturating_sub(g.act_ms),
                u64::from(g.work),
            ]
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};

    fn spawned() -> Db<Arena> {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    #[test]
    fn a_hand_takes_hold_and_lets_go() {
        let db = spawned();
        // (the player starts with the sword in its right hand: the left is free)
        assert!(grab(&db, PLAYER, RIGHT_HAND, CLONE, crate::anatomy::LOWER_LEFT_ARM, 10).is_err());
        grab(&db, PLAYER, LEFT_HAND, CLONE, crate::anatomy::LOWER_LEFT_ARM, 10).unwrap();
        let rows = db.read(|r| frame_rows(r, 110)).unwrap();
        assert_eq!(rows, vec![[1, u64::from(LEFT_HAND), 2, u64::from(crate::anatomy::LOWER_LEFT_ARM), 100, 0, 100, 0]]);
        assert!(grab(&db, PLAYER, LEFT_HAND, PLAYER, crate::anatomy::HEAD, 10).is_err());
        let_go(&db, PLAYER, LEFT_HAND).unwrap();
        assert!(db.read(|r| frame_rows(r, 120)).unwrap().is_empty());
    }

    #[test]
    fn the_odds_of_pulling_free() {
        assert_eq!(free_pm(1000, 1000, 1), 300);
        assert_eq!(free_pm(1000, 1000, 2), 150);
        assert_eq!(free_pm(500, 1000, 1), 150);
        assert_eq!(free_pm(4000, 1000, 1), 900);
    }
}
