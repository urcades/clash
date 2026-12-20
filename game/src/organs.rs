//! The organs (blood, slice 4): retching and suffocation.
//!
//! - Retching: a wound that opened the stomach or the intestines makes the
//!   body retch in waves (one every `retch.stomach_every_ms`, or the slower
//!   `retch.intestine_every_ms`, each `retch.ms` long) for as long as that
//!   wound drains ([`retching`]): it doubles over and cannot strike or
//!   raise its guard (the server refuses both: `retching`). Adrenaline does
//!   not hold it off.
//! - Suffocation: both lungs below `breath.lung_pm` of their spawn (left
//!   and right by the voxel's side, x > 0 the left), or the cord cut in the
//!   neck, and the body cannot breathe ([`start`]): it faints at
//!   `breath.faint_ms` and dies at `breath.dead_ms` (cause `Suffocated`,
//!   [`settle`]); a surge's grace holds both off until it ends.
//! - The undead neither retch nor suffocate. Creature hook: a body with no
//!   insides (a slime) would have neither.

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Cause, Contact, Death, Retch};

/// A ` menu retch's wound: none; it lasts `AID_MS`.
pub const AID: u32 = u32::MAX;
const AID_MS: u64 = 12_000;

/// The `retch.*` and `breath.*` tuning values, in their own units.
#[derive(Clone, Debug, PartialEq)]
pub struct Knobs {
    pub retch_ms: u64,
    pub stomach_every_ms: u64,
    pub intestine_every_ms: u64,
    pub lung_pm: i64,
    pub faint_ms: u64,
    pub dead_ms: u64,
    pub spill_voxels: u32,
}

impl Knobs {
    pub fn from(values: &[(impl AsRef<str>, i64)]) -> Knobs {
        let v = |key: &str| values.iter().find(|(k, _)| k.as_ref() == key).map_or(0, |(_, v)| *v).max(0);
        Knobs {
            retch_ms: (v("retch.ms") / 1000) as u64,
            stomach_every_ms: (v("retch.stomach_every_ms") / 1000).max(1) as u64,
            intestine_every_ms: (v("retch.intestine_every_ms") / 1000).max(1) as u64,
            lung_pm: v("breath.lung_pm") / 1000,
            faint_ms: (v("breath.faint_ms") / 1000) as u64,
            dead_ms: (v("breath.dead_ms") / 1000) as u64,
            spill_voxels: (v("spill.voxels") / 1000) as u32,
        }
    }

    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs::from(&crate::tuning::snapshot_in(r)?))
    }

    pub fn defaults() -> Knobs {
        let values: Vec<(String, i64)> =
            crate::tuning::KNOBS.iter().map(|k| (k.key.to_string(), k.default)).collect();
        Knobs::from(&values)
    }
}

/// Is `row` still on: its wound open (draining), or the aid's time not
/// over. `r` with the transaction's writes is the caller's.
fn on(r: &ArenaRead<'_>, body: BodyId, row: &Retch, now_ms: u64) -> fold3::Result<bool> {
    if row.seq == AID {
        return Ok(now_ms < row.since_ms + AID_MS);
    }
    Ok(r
        .wounds
        .get(&(body, row.seq))?
        .is_some_and(|w| crate::bandage::open_drain(&w) > 0))
}

/// Is `body` in a wave of retching at `now_ms`?
pub fn retching(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<bool> {
    let Some(row) = r.retches.get(&body)? else {
        return Ok(false);
    };
    if now_ms < row.since_ms || !on(r, body, &row, now_ms)? {
        return Ok(false);
    }
    let k = Knobs::read(r)?;
    Ok((now_ms - row.since_ms) % row.every_ms.max(1) < k.retch_ms)
}

/// A wound `seq` on `body` opened its stomach (`stomach`) or intestines:
/// it retches from `now_ms`, the faster of what it had and this.
pub fn retch(tx: &mut ArenaWrite<'_>, body: BodyId, seq: u32, stomach: bool, now_ms: u64, k: &Knobs) -> fold3::Result<()> {
    if !crate::creature::row_in(tx, body)?.breathes {
        return Ok(());
    }
    let every = if stomach { k.stomach_every_ms } else { k.intestine_every_ms };
    if let Some(had) = tx.retches.get(&body)?
        && had.every_ms <= every
        && on(&tx.read(), body, &had, now_ms)?
    {
        return Ok(());
    }
    tx.retches.upsert(body, Retch { since_ms: now_ms, every_ms: every, seq })
}

/// `body` cannot breathe from `now_ms` (unless it already could not, or
/// is undead).
pub fn start(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    if !crate::creature::row_in(tx, body)?.breathes || tx.breaths.get(&body)?.is_some() {
        return Ok(());
    }
    tx.breaths.upsert(body, now_ms)
}

/// Bring `body`'s breath up to `now_ms` (with `blood::settle`): a body
/// that cannot breathe faints at `faint_ms` and dies at `dead_ms`, unless
/// it surges (the grace) or is undead.
pub fn settle(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64, k: &Knobs) -> fold3::Result<()> {
    // (grappling, slice 2: a squeeze whose hold has gone lets the neck breathe)
    crate::grapple::ease_fallen(tx, body)?;
    let Some(since) = tx.breaths.get(&body)? else {
        return Ok(());
    };
    if tx.deaths.get(&body)?.is_some()
        || !crate::creature::row_in(tx, body)?.breathes
        || tx.pains.get(&body)?.is_some_and(|p| crate::pain::surging(&p, now_ms))
    {
        return Ok(());
    }
    let gone = now_ms.saturating_sub(since);
    let level = if gone >= k.dead_ms {
        crate::blood::DEAD
    } else if gone >= k.faint_ms {
        crate::blood::FAINT
    } else {
        return Ok(());
    };
    let had = tx.down.get(&body)?.unwrap_or(0);
    if level <= had {
        return Ok(());
    }
    tx.down.upsert(body, level)?;
    crate::blood::let_go(tx, body, now_ms)?;
    // (bodies, slice 4) want of breath felled it
    if had < crate::blood::FAINT {
        let mut h = crate::harms::new(now_ms, 0, "-", crate::harms::BREATH);
        h.stopped = 1 << crate::caps::CONSCIOUS;
        crate::harms::push(tx, body, h)?;
    }
    let how = crate::harms::how(tx, body)?;
    if level >= crate::blood::DEAD {
        // (grappling, slice 2: strangled, the death is the strangler's)
        let attacker = if how == crate::harms::HOW_STRANGLED { crate::grapple::strangler(&tx.read(), body)?.unwrap_or(0) } else { 0 };
        tx.deaths.upsert(
            body,
            Death {
                attacker,
                weapon: "-".into(),
                attack: "-".into(),
                variant: "-".into(),
                cause: Cause::Suffocated,
                contact: Contact::Edged,
                eye: false,
                at_ms: now_ms,
                part: crate::schema::NO_PART,
                inner: false,
                how,
            },
        )?;
    }
    Ok(())
}

/// A test aid (the ` menu): `body` retches now, a while.
pub fn retch_now(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let k = Knobs::read(&tx.read())?;
        tx.retches.upsert(body, Retch { since_ms: now_ms, every_ms: k.stomach_every_ms, seq: AID })
    })
    .map_err(|e| format!("could not retch: {e}"))
}

/// A test aid (the ` menu): `body` stops breathing now.
pub fn suffocate_now(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| start(tx, body, now_ms)).map_err(|e| format!("could not stop the breath: {e}"))
}

/// The `organs` frame's rows at `now_ms`: per body with blood, its retching
/// (ms since it began, its period; 0 0 when not) and its breath (ms since
/// it stopped; 0 when it breathes), for the browser's waves and view.
pub fn frame_rows(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<(BodyId, u64, u64, u64)>> {
    let mut out = Vec::new();
    for row in r.blood.iter() {
        let (body, _) = row?;
        let (ago, every) = match r.retches.get(&body)? {
            Some(rt) if on(r, body, &rt, now_ms)? => (now_ms.saturating_sub(rt.since_ms).max(1), rt.every_ms),
            _ => (0, 0),
        };
        let breath = r.breaths.get(&body)?.map_or(0, |s| now_ms.saturating_sub(s).max(1));
        out.push((body, ago, every, breath));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::{Wound, memory};

    fn spawned() -> Db<Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn gut_wound(drain: u32) -> Wound {
        Wound {
            part: crate::anatomy::TORSO,
            cell: [0, -5, 3],
            out: [0, 0, 1000],
            size: 5,
            class: 0,
            severed: false,
            at_ms: 0,
            drain,
            artery: false,
            core: false,
            inner: false,
            by: PLAYER,
            weapon: "spear".into(),
            rolls: 0,
            spilled: false,
        }
    }

    #[test]
    fn retching_comes_in_waves_while_the_wound_is_open() {
        let db = spawned();
        let k = Knobs::defaults();
        db.write(|tx| tx.wounds.upsert((CLONE, 0), gut_wound(30_000))).unwrap();
        db.write(|tx| retch(tx, CLONE, 0, true, 1000, &k)).unwrap();
        let at = |t: u64| db.read(|r| retching(r, CLONE, t)).unwrap();
        assert!(at(1000) && at(1000 + k.retch_ms - 1));
        assert!(!at(1000 + k.retch_ms + 1), "between waves");
        assert!(at(1000 + k.stomach_every_ms + 10), "the next wave");
        // a slower wave from the intestines does not replace the stomach's
        db.write(|tx| retch(tx, CLONE, 0, false, 2000, &k)).unwrap();
        assert_eq!(db.read(|r| r.retches.get(&CLONE)).unwrap().unwrap().every_ms, k.stomach_every_ms);
        // closed, it stops
        db.write(|tx| tx.wounds.upsert((CLONE, 0), Wound { rolls: 1, ..gut_wound(30_000) })).unwrap();
        assert!(!at(1000 + k.stomach_every_ms + 10));
    }

    #[test]
    fn a_retching_body_cannot_raise_its_guard_and_the_undead_never_retch() {
        let db = spawned();
        retch_now(&db, PLAYER, 1000).unwrap();
        assert_eq!(crate::guard::set(&db, PLAYER, true, 1100).unwrap_err(), "retching");
        crate::blood::set_undead(&db, CLONE, true).unwrap();
        db.write(|tx| tx.wounds.upsert((CLONE, 0), gut_wound(30_000))).unwrap();
        db.write(|tx| retch(tx, CLONE, 0, true, 1000, &Knobs::defaults())).unwrap();
        assert!(!db.read(|r| retching(r, CLONE, 1000)).unwrap());
        suffocate_now(&db, CLONE, 1000).unwrap();
        assert!(db.read(|r| r.breaths.get(&CLONE)).unwrap().is_none());
    }

    #[test]
    fn suffocation_faints_at_8_s_and_kills_at_15_and_a_surge_holds_it_off() {
        let db = spawned();
        let k = Knobs::defaults();
        suffocate_now(&db, CLONE, 0).unwrap();
        let down = |db: &Db<Arena>| db.read(|r| r.down.get(&CLONE)).unwrap();
        crate::blood::pulse(&db, &[CLONE], k.faint_ms - 1).unwrap();
        assert_eq!(down(&db), None);
        crate::blood::pulse(&db, &[CLONE], k.faint_ms).unwrap();
        assert_eq!(down(&db), Some(crate::blood::FAINT));
        crate::blood::pulse(&db, &[CLONE], k.dead_ms).unwrap();
        assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap().unwrap().cause, Cause::Suffocated);
        // the grace
        let db = spawned();
        suffocate_now(&db, CLONE, 0).unwrap();
        crate::pain::surge(&db, CLONE, k.faint_ms - 100).unwrap();
        crate::blood::pulse(&db, &[CLONE], k.faint_ms + 1000).unwrap();
        assert_eq!(down(&db), None, "it surges");
        // and drops when the surge ends
        let end = db.read(|r| r.pains.get(&CLONE)).unwrap().unwrap().surge_until;
        crate::blood::pulse(&db, &[CLONE], end + 10).unwrap();
        assert!(down(&db).is_some());
    }

    #[test]
    fn a_spilled_wound_takes_a_roll_more() {
        assert_eq!(crate::bandage::need(&gut_wound(1)), 1);
        assert_eq!(crate::bandage::need(&Wound { spilled: true, ..gut_wound(1) }), 2);
    }

    #[test]
    fn the_organ_lines_parse() {
        use crate::wire::{ClientMsg, parse};
        assert_eq!(parse("retch 2"), Ok(ClientMsg::Retch(CLONE)));
        assert_eq!(parse("suffocate 1"), Ok(ClientMsg::Suffocate(PLAYER)));
    }
}
