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

/// What a holder does with its hold ([`Grab::act`]): holds; squeezes a
/// held neck shut (slice 2: [`wrestle`]).
pub const HOLD: u8 = 0;
pub const SQUEEZE: u8 = 1;

/// (Slice 2) The work one wrench does to a held joint (per mille of what
/// dislocates it), with both bodies of equal muscle: four wrenches.
pub const WRENCH_PM: i64 = 260;

/// (Slice 2) The chance (per mille) one try strips what a held hand
/// carries, or throws the body held down, at equal muscle.
pub const STRIP_PM: i64 = 350;
pub const THROW_PM: i64 = 450;

/// (Slice 2) The fewest milliseconds between two moves of one hold.
pub const MOVE_MS: u64 = 300;

/// (Slice 2) The pain a wrench gives, and a dislocation on top.
pub const WRENCH_PAIN: i64 = 4_000;
pub const DISLOCATE_PAIN: i64 = 30_000;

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
        if crate::anatomy::origins()[usize::from(tpart)].is_none() || !has_part(&r, target, tpart)? {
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
        if let Some(old) = r.grabs.get(&(body, part))? {
            ease(tx, &old)?;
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
        if let Some(g) = tx.read().grabs.get(&(body, part))? {
            ease(tx, &g)?;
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
        let by: Vec<(BodyId, Vec<PartIx>, i32)> =
            by.into_iter().map(|(h, p)| Ok((h, p, crate::build::of(&r, h)?.muscle))).collect::<fold3::Result<_>>()?;
        drop(r);
        for (holder, parts, theirs) in by {
            s = splitmix(s);
            if ((s % 1000) as i64) < free_pm(i64::from(mine), i64::from(theirs), parts.len()) {
                for part in parts {
                    if let Some(g) = tx.read().grabs.get(&(holder, part))? {
                        ease(tx, &g)?;
                    }
                    tx.grabs.remove(&(holder, part))?;
                }
                freed += 1;
            }
        }
        Ok((freed, n))
    })
    .map_err(|e| format!("could not pull free: {e}"))
}

/// (Slice 2) A squeeze that ends: the neck it held breathes again, when
/// the breath it stopped is still the squeeze's (`breaths` since its
/// `act_ms`).
fn ease(tx: &mut ArenaWrite<'_>, g: &Grab) -> fold3::Result<()> {
    if g.act == SQUEEZE && tx.read().breaths.get(&g.target)? == Some(g.act_ms) {
        tx.breaths.remove(&g.target)?;
    }
    Ok(())
}

/// (Slice 2) Whether `body` is strangled now: a squeeze on its neck that
/// stands, and who squeezes (the first such holder).
pub fn strangler(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<BodyId>> {
    for ((holder, part), g) in standing(r)? {
        if g.target == body && g.act == SQUEEZE && g.part == crate::anatomy::NECK {
            let _ = part;
            return Ok(Some(holder));
        }
    }
    Ok(None)
}

/// (Slice 2, `organs::settle`) Every squeeze on `body` that no longer
/// stands (its holder knocked out, its hand cut) eased: its breath back.
pub fn ease_fallen(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let rows: Vec<((BodyId, PartIx), Grab)> = tx.read().grabs.iter().collect::<fold3::Result<_>>()?;
    for ((holder, part), g) in rows {
        if g.target == body && g.act == SQUEEZE && !stands(&tx.read(), holder, part, &g)? {
            ease(tx, &g)?;
            tx.grabs.upsert((holder, part), Grab { act: HOLD, ..g })?;
        }
    }
    Ok(())
}

/// (Slice 2) What [`wrestle`] did, for the page's note and sound.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Moved {
    /// A neck squeezed shut, or eased.
    Squeeze(bool),
    /// A joint wrenched: its work now (per mille), and whether it gave.
    Wrench(u32, bool),
    /// A held hand's item stripped from it (or not).
    Strip(bool),
    /// The body held thrown down (or not), with the shove's speed (mm/s).
    Throw(bool, [i32; 2], BodyId),
    /// Nothing to do with that part.
    Nothing,
}

/// The joint a wrench of `part` turns ([`crate::breaks::joints`]): the
/// segment that dislocates (part, segment). A foot wrenches the knee; the
/// fingers the wrist. None for the head, neck, torso and hips.
pub fn wrenched(part: PartIx) -> Option<(PartIx, u8)> {
    use crate::anatomy::*;
    Some(match part {
        UPPER_LEFT_ARM | LOWER_LEFT_ARM | LEFT_HAND | UPPER_RIGHT_ARM | LOWER_RIGHT_ARM | RIGHT_HAND => (part, 0),
        LEFT_FINGERS => (LEFT_HAND, 0),
        RIGHT_FINGERS => (RIGHT_HAND, 0),
        LEFT_LEG | RIGHT_LEG => (part, 0),
        LEFT_FOOT => (LEFT_LEG, 1),
        RIGHT_FOOT => (RIGHT_LEG, 1),
        _ => return None,
    })
}

/// The hand (0, 1) a held part belongs to, when it is a hand or fingers.
fn held_hand(part: PartIx) -> Option<u8> {
    use crate::anatomy::*;
    match part {
        LEFT_HAND | LEFT_FINGERS => Some(0),
        RIGHT_HAND | RIGHT_FINGERS => Some(1),
        _ => None,
    }
}

/// A roll (per mille, 0..1000) of its own from `seed`.
fn roll(seed: u64) -> i64 {
    (splitmix(seed) % 1000) as i64
}

/// (Slice 2) `body` works its hold with hand part `part` at `now_ms`:
/// `throw` false, the held part's own move: a neck squeezed shut (or eased,
/// a second time), a hand that carries something stripped of it (a roll),
/// a limb wrenched ([`WRENCH_PM`] of work × muscle ÷ muscle, the joint
/// dislocated at 1000: its segment `breaks::JAMMED`, with pain); `throw`
/// true, the body held thrown down along `way` (a roll; the hold ends
/// either way it goes). Refused when the hold does not stand, or within
/// [`MOVE_MS`] of its last move.
pub fn wrestle(db: &Db<Arena>, body: BodyId, part: PartIx, throw: bool, way: [i32; 2], seed: u64, now_ms: u64) -> Result<Moved, String> {
    db.write(|tx| -> fold3::Result<Result<Moved, String>> {
        let r = tx.read();
        let Some(g) = r.grabs.get(&(body, part))? else {
            return Ok(Err(format!("body {body}: that hand holds nobody")));
        };
        if !stands(&r, body, part, &g)? {
            return Ok(Err(format!("body {body}: that hold has gone")));
        }
        if now_ms < g.act_ms.max(g.since_ms) + MOVE_MS && g.act != SQUEEZE {
            return Ok(Err("slow down".into()));
        }
        let mine = i64::from(crate::build::of(&r, body)?.muscle).max(1);
        let theirs = i64::from(crate::build::of(&r, g.target)?.muscle).max(1);
        let pk = crate::pain::Knobs::read(&r)?;
        let s = seed ^ now_ms ^ u64::from(body).wrapping_mul(0x9e37_79b9);
        if throw {
            let pm = (THROW_PM * mine / theirs).clamp(100, 950);
            let won = roll(s) < pm;
            let len = (f64::from(way[0]).hypot(f64::from(way[1]))).max(1.0);
            let speed = 2_600.0;
            let v = [(f64::from(way[0]) / len * speed).round() as i32, (f64::from(way[1]) / len * speed).round() as i32];
            ease(tx, &g)?;
            tx.grabs.remove(&(body, part))?;
            if won {
                let mut h = crate::harms::new(now_ms, body, "-", crate::harms::GRAPPLE);
                h.part = g.part;
                crate::harms::push(tx, g.target, h)?;
            }
            return Ok(Ok(Moved::Throw(won, v, g.target)));
        }
        if g.part == crate::anatomy::NECK {
            if g.act == SQUEEZE {
                ease(tx, &g)?;
                tx.grabs.upsert((body, part), Grab { act: HOLD, act_ms: now_ms, ..g })?;
                return Ok(Ok(Moved::Squeeze(false)));
            }
            if !crate::creature::row_in(tx, g.target)?.breathes {
                return Ok(Ok(Moved::Nothing));
            }
            // (a breath already stopped, by the lungs or water, is left as
            // it is: the squeeze keeps its own clock only when it began it)
            let since = match tx.read().breaths.get(&g.target)? {
                Some(_) => 0,
                None => {
                    crate::organs::start(tx, g.target, now_ms)?;
                    now_ms
                }
            };
            tx.grabs.upsert((body, part), Grab { act: SQUEEZE, act_ms: since, ..g })?;
            let mut h = crate::harms::new(now_ms, body, "-", crate::harms::GRAPPLE);
            h.part = g.part;
            crate::harms::push(tx, g.target, h)?;
            return Ok(Ok(Moved::Squeeze(true)));
        }
        if let Some(hand) = held_hand(g.part)
            && let Some(item) = r.holds.get(&(g.target, hand))?
        {
            let pm = (STRIP_PM * mine / theirs).clamp(60, 900);
            let won = roll(s) < pm;
            tx.grabs.upsert((body, part), Grab { act_ms: now_ms, ..g })?;
            if won {
                crate::rack::give_up(tx, g.target, item, crate::rack::PutTo::Feet, now_ms)?;
            }
            return Ok(Ok(Moved::Strip(won)));
        }
        let Some((jpart, segment)) = wrenched(g.part) else {
            return Ok(Ok(Moved::Nothing));
        };
        let had = r.breaks.get(&(g.target, jpart, segment))?;
        if had.as_ref().is_some_and(|b| b.level >= crate::breaks::FULLY) {
            // (already broken or out: it only hurts)
            crate::pain::take(tx, g.target, crate::pain::Blow { pain: WRENCH_PAIN * 2, bone: true, serious: false }, now_ms, &pk)?;
            tx.grabs.upsert((body, part), Grab { act_ms: now_ms, ..g })?;
            return Ok(Ok(Moved::Wrench(1000, true)));
        }
        let work = (i64::from(g.work) + WRENCH_PM * mine / theirs).clamp(0, 1000);
        let gave = work >= 1000;
        let pain = if gave { DISLOCATE_PAIN } else { WRENCH_PAIN };
        crate::pain::take(tx, g.target, crate::pain::Blow { pain, bone: gave, serious: false }, now_ms, &pk)?;
        if gave {
            tx.breaks.upsert((g.target, jpart, segment), crate::schema::Break { level: crate::breaks::JAMMED, y: 0 })?;
            let mut h = crate::harms::new(now_ms, body, "-", crate::harms::GRAPPLE);
            h.part = jpart;
            h.broke = (segment << 4) | crate::breaks::JAMMED;
            crate::harms::push(tx, g.target, h)?;
        }
        tx.grabs.upsert((body, part), Grab { act_ms: now_ms, work: work as u32, ..g })?;
        Ok(Ok(Moved::Wrench(work as u32, gave)))
    })
    .map_err(|e| format!("could not wrestle: {e}"))?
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
    fn a_neck_squeezed_and_a_joint_wrenched_out() {
        use crate::anatomy::{LOWER_LEFT_ARM, NECK};
        let db = spawned();
        grab(&db, PLAYER, LEFT_HAND, CLONE, NECK, 0).unwrap();
        assert_eq!(wrestle(&db, PLAYER, LEFT_HAND, false, [0, 0], 1, 1000).unwrap(), Moved::Squeeze(true));
        assert_eq!(db.read(|r| r.breaths.get(&CLONE)).unwrap(), Some(1000));
        let_go(&db, PLAYER, LEFT_HAND).unwrap();
        assert_eq!(db.read(|r| r.breaths.get(&CLONE)).unwrap(), None, "let go, it breathes");
        grab(&db, PLAYER, LEFT_HAND, CLONE, LOWER_LEFT_ARM, 2000).unwrap();
        let mut t = 2000;
        let mut last = Moved::Nothing;
        for _ in 0..4 {
            t += MOVE_MS;
            last = wrestle(&db, PLAYER, LEFT_HAND, false, [0, 0], 1, t).unwrap();
        }
        assert_eq!(last, Moved::Wrench(1000, true));
        assert_eq!(db.read(|r| r.breaks.get(&(CLONE, LOWER_LEFT_ARM, 0))).unwrap().map(|b| b.level), Some(crate::breaks::JAMMED));
        assert!(db.read(|r| crate::caps::read(r, CLONE)).unwrap().0 & (1 << LOWER_LEFT_ARM) == 0, "the forearm stops");
        t += MOVE_MS;
        assert!(matches!(wrestle(&db, PLAYER, LEFT_HAND, true, [0, 1000], 1, t).unwrap(), Moved::Throw(_, _, CLONE)));
        assert!(db.read(|r| frame_rows(r, t)).unwrap().is_empty(), "a throw ends the hold");
    }

    #[test]
    fn the_odds_of_pulling_free() {
        assert_eq!(free_pm(1000, 1000, 1), 300);
        assert_eq!(free_pm(1000, 1000, 2), 150);
        assert_eq!(free_pm(500, 1000, 1), 150);
        assert_eq!(free_pm(4000, 1000, 1), 900);
    }
}
