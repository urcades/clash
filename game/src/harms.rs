//! The readout and bodies, slice 4: what was done to each body in its
//! life, one `harms` row per thing (see [`Harm`]), appended in the
//! transaction that did it and never merged; the death's `how`; and the
//! after-fight `report` frame that tells both fighters' harms in order.
//!
//! - A blow, a fall and spikes are written by the strike (`strike.rs`):
//!   one row per part it reached, with the tissues it reached there, the
//!   bone it broke, the parts it freed and a knock-out it caused.
//! - A burn that chars a part, once per part in a life (`fire.rs`).
//! - Water and smoke that stop the breath (`water.rs`, `fire.rs`).
//! - A faint from blood (`blood.rs`) or from want of breath (`organs.rs`).
//!
//! A life is the rows kept under the body's id: a new body on that id
//! (`bodies::remove_body`: a spawn, `R`) clears them, and so does the next
//! clone's walking in for its killer (the killer's re-form). A corpse
//! takes its clone's rows. Only the two fighters (1 and 2) keep rows, and
//! none after their death.
//!
//! What a harm stopped (the capability bits it took) is read from the
//! rows themselves: each row keeps the bits the body had before it, so a
//! harm stopped what it had and the next harm (or now) no longer has.
//! The few the writer knows (a knock-out, a faint) are kept as written.

use fold3::schema::Db;

use crate::anatomy::{HEAD, NECK};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Cause, Death, Harm, NO_PART, PartIx, Tissue};

/// What did it ([`Harm::cause`]).
pub const BLOW: u8 = 0;
pub const FALL: u8 = 1;
pub const SPIKES: u8 = 2;
pub const FIRE: u8 = 3;
pub const WATER: u8 = 4;
pub const SMOKE: u8 = 5;
pub const BLOOD: u8 = 6;
pub const BREATH: u8 = 7;
/// (Grappling, slice 2) a hold's work: a wrench, a squeeze, a throw.
pub const GRAPPLE: u8 = 8;
/// The causes' words on the wire, by code.
pub const CAUSES: [&str; 9] = ["blow", "fall", "spikes", "fire", "water", "smoke", "blood", "breath", "grapple"];

/// How ([`Harm::what`]): none, cut, crush, pierce, burn.
pub const CUT: u8 = 1;
pub const CRUSH: u8 = 2;
pub const PIERCE: u8 = 3;
pub const BURN: u8 = 4;

/// How a [`Cause::Suffocated`] death came ([`Death::how`]).
pub const HOW_DROWNED: u8 = 1;
pub const HOW_SMOKE: u8 = 2;
pub const HOW_LUNGS: u8 = 3;
pub const HOW_CORD: u8 = 4;
/// (Grappling, slice 2) a hand squeezing the neck shut.
pub const HOW_STRANGLED: u8 = 5;
/// The hows' words on the wire, by code (0 none).
pub const HOWS: [&str; 6] = ["-", "drowned", "smoke", "lungs", "cord", "strangled"];

/// The tissue's bit in [`Harm::reached`].
pub const fn bit(t: Tissue) -> u32 {
    1 << (t as u8)
}

/// A harm with nothing yet said of it but when, by whom, with what and
/// why; the caller fills in the rest.
pub fn new(at_ms: u64, by: BodyId, weapon: &str, cause: u8) -> Harm {
    Harm {
        at_ms,
        by,
        weapon: if weapon.is_empty() { "-".into() } else { weapon.into() },
        attack: "-".into(),
        variant: "-".into(),
        cause,
        part: NO_PART,
        what: 0,
        reached: 0,
        broke: 0,
        severed: 0,
        had: 0,
        stopped: 0,
    }
}

/// `body`'s capability bits as committed before this transaction.
pub fn caps_before(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<u16> {
    Ok(u16::from(crate::caps::read(&tx.read(), body)?.1))
}

/// Does `body` keep harms now: a fighter (1 or 2), alive as committed
/// before this transaction (a harm that kills is written; one after is
/// not).
pub(crate) fn keeps(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<bool> {
    let r = tx.read();
    Ok(!crate::schema::is_loose(body) && body != 0 && r.bodies.contains(&body)? && r.deaths.get(&body)?.is_none())
}

/// `body`'s harms, oldest first, read with `tx`'s writes.
fn rows_in(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Vec<(u32, Harm)>> {
    let keys: Vec<u32> = tx
        .read()
        .harms
        .range((body, 0)..=(body, u32::MAX))
        .map(|row| row.map(|((_, seq), _)| seq))
        .collect::<fold3::Result<_>>()?;
    let mut out = Vec::new();
    // (rows this transaction wrote follow the committed ones)
    let last = keys.last().copied();
    for seq in keys {
        if let Some(h) = tx.harms.get(&(body, seq))? {
            out.push((seq, h));
        }
    }
    let mut seq = last.map_or(0, |s| s + 1);
    while let Some(h) = tx.harms.get(&(body, seq))? {
        out.push((seq, h));
        seq += 1;
    }
    Ok(out)
}

/// Append `h` to `body`'s harms, its `had` the body's capabilities before
/// this transaction, unless `body` keeps none ([`keeps`]) or already has
/// `harms.max`. Returns its seq.
pub fn push(tx: &mut ArenaWrite<'_>, body: BodyId, h: Harm) -> fold3::Result<Option<u32>> {
    if !keeps(tx, body)? {
        return Ok(None);
    }
    append_kept(tx, body, [h])
}

/// After [`keeps`], append one strike's parts in order and return the
/// first sequence number. Earlier writes in this transaction count toward
/// the limit. All parts share the same pre-transaction capabilities.
pub(crate) fn append_kept(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    entries: impl IntoIterator<Item = Harm>,
) -> fold3::Result<Option<u32>> {
    let rows = rows_in(tx, body)?;
    let most = (crate::tuning::value_in(&tx.read(), "harms.max")?.max(0) / 1000) as usize;
    if rows.len() >= most {
        return Ok(None);
    }
    let had = caps_before(tx, body)?;
    let start = rows.last().map_or(0, |(s, _)| s + 1);
    let mut first = None;
    for (offset, mut h) in entries.into_iter().take(most - rows.len()).enumerate() {
        h.had = had;
        tx.harms.upsert((body, start + offset as u32), h)?;
        first = Some(start);
    }
    Ok(first)
}

/// Has `body` a harm of `cause` on `part` in this life (read with `tx`'s
/// writes)?
pub fn has(tx: &ArenaWrite<'_>, body: BodyId, cause: u8, part: PartIx) -> fold3::Result<bool> {
    Ok(rows_in(tx, body)?.iter().any(|(_, h)| h.cause == cause && h.part == part))
}

/// Clear `body`'s harms (a new life), in `tx`.
pub fn clear(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    for (seq, _) in rows_in(tx, body)? {
        tx.harms.remove(&(body, seq))?;
    }
    Ok(())
}

/// Move `from`'s harms to `to` (a clone's to its corpse), in `tx`.
pub fn move_to(tx: &mut ArenaWrite<'_>, from: BodyId, to: BodyId) -> fold3::Result<()> {
    for (seq, h) in rows_in(tx, from)? {
        tx.harms.remove(&(from, seq))?;
        tx.harms.upsert((to, seq), h)?;
    }
    Ok(())
}

/// A [`Cause::Suffocated`] death's `how` for `body`, read with `tx`'s
/// writes: drowned while its head is under (a `drowning` row), smoke while
/// it chokes, else the cord when a harm of its life reached the nerve in
/// its neck, else its lungs.
pub fn how(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<u8> {
    if tx.drowning.get(&body)?.is_some() {
        return Ok(HOW_DROWNED);
    }
    if tx.choking.get(&body)?.is_some() {
        return Ok(HOW_SMOKE);
    }
    if crate::grapple::strangler(&tx.read(), body)?.is_some() {
        return Ok(HOW_STRANGLED);
    }
    let cord = rows_in(tx, body)?.iter().any(|(_, h)| h.part == NECK && h.reached & bit(Tissue::Nerve) != 0);
    Ok(if cord { HOW_CORD } else { HOW_LUNGS })
}

/// The capability bits each of `rows` (one body's, oldest first) stopped:
/// what it is known to have stopped, and what the body had before it but
/// no longer had before the next harm (or has `now`, for the last), given
/// to the first row of a strike's group (rows at the same `at_ms`) whose
/// part goes with the bit (a hand's arm for its grasp, a leg for its
/// stand, the head for the eyes and waking), else the group's first. A
/// dead body's last group is given only what it was known to stop (death
/// takes every bit; the death row says it). `ALIVE` is never given.
pub fn stopped(rows: &[(u32, Harm)], now: u16, dead: bool) -> Vec<u16> {
    use crate::caps::{ALIVE, CONSCIOUS, EYE_LEFT, EYE_RIGHT, GRASP_LEFT, GRASP_RIGHT, STAND_LEFT, STAND_RIGHT};
    let mut out: Vec<u16> = rows.iter().map(|(_, h)| h.stopped & !(1 << ALIVE)).collect();
    let mut i = 0;
    while i < rows.len() {
        let at = rows[i].1.at_ms;
        let mut j = i;
        while j < rows.len() && rows[j].1.at_ms == at {
            j += 1;
        }
        let last = j == rows.len();
        if last && dead {
            break;
        }
        let next = if last { now } else { rows[j].1.had };
        let lost = rows[i].1.had & !next & !(1 << ALIVE);
        for cap in 0..crate::caps::CAPS as u8 {
            if lost & (1 << cap) == 0 {
                continue;
            }
            let goes = |part: PartIx| match cap {
                c if c == GRASP_LEFT || c == GRASP_RIGHT || c == STAND_LEFT || c == STAND_RIGHT => {
                    crate::caps::cap_of_part(part) == Some(c)
                        || matches!((c, part), (GRASP_LEFT, crate::anatomy::LEFT_FINGERS) | (GRASP_RIGHT, crate::anatomy::RIGHT_FINGERS))
                }
                c if c == EYE_LEFT || c == EYE_RIGHT || c == CONSCIOUS => part == HEAD,
                _ => false,
            };
            let k = (i..j).find(|&k| goes(rows[k].1.part)).unwrap_or(i);
            out[k] |= 1 << cap;
        }
        i = j;
    }
    out
}

/// The `report` frame: for each fighter (1, then 2), its death if it has
/// one, `d <body> <cause> <how> <attacker> <weapon> <contact> <eye> <part>
/// <inner>`, then each harm of its life in order, `h <body> <seq> <ago_ms>
/// <by> <weapon> <attack> <variant> <cause> <part> <what> <reached>
/// <broke> <severed> <stopped>` (`ago_ms` how long before `now_ms`; the
/// cause in words, the rest ints; `stopped` as [`stopped`] says).
pub fn report(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<String> {
    let mut out = String::from("report\n");
    for body in crate::bodies::FIGHTERS {
        // (deathmatch, slice 2: every fighter standing; the duel's two always are)
        if body > crate::bodies::CLONE && !r.bodies.contains(&body)? {
            continue;
        }
        let death = r.deaths.get(&body)?;
        if let Some(d) = &death {
            out.push_str(&death_line(body, d));
        }
        let rows: Vec<(u32, Harm)> = r
            .harms
            .range((body, 0)..=(body, u32::MAX))
            .map(|row| row.map(|((_, seq), h)| (seq, h)))
            .collect::<fold3::Result<_>>()?;
        let now = u16::from(crate::caps::read(r, body)?.1);
        let stops = stopped(&rows, now, death.is_some());
        for ((seq, h), stop) in rows.iter().zip(stops) {
            out.push_str(&format!(
                "h {body} {seq} {} {} {} {} {} {} {} {} {} {} {} {stop}\n",
                now_ms.saturating_sub(h.at_ms),
                h.by,
                h.weapon,
                h.attack,
                h.variant,
                CAUSES.get(usize::from(h.cause)).unwrap_or(&"blow"),
                h.part,
                h.what,
                h.reached,
                h.broke,
                h.severed,
            ));
        }
    }
    Ok(out)
}

/// One `d` line of the report.
fn death_line(body: BodyId, d: &Death) -> String {
    let cause = match d.cause {
        Cause::Head => "head",
        Cause::Brain => "brain",
        Cause::Heart => "heart",
        Cause::Bled => "bled",
        Cause::Halved => "halved",
        Cause::Suffocated => "suffocated",
    };
    format!(
        "d {body} {cause} {} {} {} {} {} {} {}\n",
        HOWS.get(usize::from(d.how)).unwrap_or(&"-"),
        d.attacker,
        d.weapon,
        crate::arms::contact_name(d.contact),
        u8::from(d.eye),
        d.part,
        u8::from(d.inner)
    )
}

/// The page's `report` line: the frame, read now.
pub fn read_report(db: &Db<Arena>, now_ms: u64) -> Result<String, String> {
    db.read(|r| report(r, now_ms)).map_err(|e| format!("could not read the report: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::caps::{CONSCIOUS, GRASP_LEFT, STAND_RIGHT};
    use crate::schema::memory;

    fn spawned() -> Db<Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn row(at_ms: u64, part: PartIx, had: u16) -> (u32, Harm) {
        (0, Harm { part, had, ..new(at_ms, CLONE, "mace", BLOW) })
    }

    #[test]
    fn a_harm_stops_what_the_next_one_no_longer_had() {
        let all = 0xff;
        let rows = vec![
            row(10, crate::anatomy::TORSO, all),
            row(10, crate::anatomy::LOWER_LEFT_ARM, all),
            row(20, crate::anatomy::RIGHT_LEG, all & !(1 << GRASP_LEFT)),
        ];
        // the first strike took the left grasp: its forearm row is given it
        let s = stopped(&rows, all & !(1 << GRASP_LEFT) & !(1 << STAND_RIGHT), false);
        assert_eq!(s, vec![0, 1 << GRASP_LEFT, 1 << STAND_RIGHT]);
        // a dead body's last strike is given nothing of what death took
        let s = stopped(&rows, 0, true);
        assert_eq!(s, vec![0, 1 << GRASP_LEFT, 0]);
        // a knock-out written as stopping consciousness keeps it, though it
        // woke before the next
        let mut ko = rows.clone();
        ko[0].1.stopped = 1 << CONSCIOUS;
        assert_eq!(stopped(&ko, all, false)[0], 1 << CONSCIOUS);
    }

    #[test]
    fn harms_are_appended_cleared_and_kept_for_the_fighters_alive() {
        let db = spawned();
        db.write(|tx| {
            assert_eq!(push(tx, CLONE, new(5, PLAYER, "mace", BLOW))?, Some(0));
            assert_eq!(push(tx, CLONE, new(6, PLAYER, "mace", BLOW))?, Some(1));
            // (a piece keeps none)
            assert_eq!(push(tx, crate::schema::FIRST_PIECE, new(6, PLAYER, "mace", BLOW))?, None);
            Ok(())
        })
        .unwrap();
        let rows: Vec<u32> = db.read(|r| r.harms.range((CLONE, 0)..=(CLONE, u32::MAX)).map(|x| x.map(|(k, _)| k.1)).collect::<fold3::Result<_>>()).unwrap();
        assert_eq!(rows, vec![0, 1]);
        // the whole caps as they were before each
        let had = db.read(|r| r.harms.get(&(CLONE, 0))).unwrap().unwrap().had;
        assert_eq!(had, 0xff);
        let text = db.read(|r| report(r, 100)).unwrap();
        assert!(text.starts_with("report\n"), "{text}");
        assert!(text.contains("h 2 0 95 1 mace - - blow 255 0 0 0 0 0\n"), "{text}");
        // a new body on the id: a new life, none
        db.write(|tx| clear(tx, CLONE)).unwrap();
        assert_eq!(db.read(|r| r.harms.iter().count()), 0);
    }

    #[test]
    fn killing_strike_appends_in_part_order_up_to_the_remaining_limit() {
        let db = spawned();
        db.write(|tx| {
            tx.tuning.upsert("harms.max".into(), 4000)?;
            push(tx, CLONE, new(1, PLAYER, "mace", BLOW))?;
            Ok(())
        }).unwrap();
        db.write(|tx| {
            push(tx, CLONE, new(2, PLAYER, "mace", BLOW))?;
            tx.deaths.upsert(CLONE, crate::blood::bled(None, 3))?;
            assert!(keeps(tx, CLONE)?);
            let parts = [NECK, HEAD, crate::anatomy::TORSO]
                .map(|part| Harm { part, ..new(3, PLAYER, "slug", BLOW) });
            assert_eq!(append_kept(tx, CLONE, parts)?, Some(2));
            assert_eq!(push(tx, CLONE, new(3, PLAYER, "slug", BLOW))?, None);
            Ok(())
        }).unwrap();
        db.write(|tx| {
            assert!(!keeps(tx, CLONE)?);
            let recorded: Vec<_> = rows_in(tx, CLONE)?.into_iter()
                .map(|(seq, h)| (seq, h.part, h.had)).collect();
            assert_eq!(recorded, vec![(0, NO_PART, 255), (1, NO_PART, 255), (2, NECK, 255), (3, HEAD, 255)]);
            Ok(())
        }).unwrap();
    }
}
