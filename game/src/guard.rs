//! The guard (stage 3B-2): a body holds what it carries up into the way of
//! blows. Where the guard is, is the pose the other fighter's strike line
//! already carries ([`crate::wield::solids`]); what this module keeps is
//! when it was raised, the load it has taken and until when it is knocked
//! open (`schema::Guard`, one row per body in `guards`).
//!
//! A guard counts against a blow (`strike::apply`) when its row is raised
//! (`since_ms > 0`), the body is not knocked open, is alive and conscious,
//! has no live `clashes` row, and the strike's tail does not say its
//! weapon is swinging. It then brings [`own`] (its [`weight`] met as
//! squarely as the blow crosses it, as far as it has risen), which the
//! clash scales by hands and leverage as any struck weapon
//! ([`crate::clash::brings`]). What it takes off the blow loads it
//! ([`take`]); past what it holds it is knocked open.
//!
//! A raise by a fresh press ([`press`], stage 3B-3) is `fresh` when the
//! guard had rested down ([`crate::parry::rested`]); a fresh guard met
//! inside the window parries ([`crate::parry`]).
//!
//! The pure parts are integers in thousandths (momentum) and server
//! milliseconds; [`set`], [`press`] and [`lower_all`] are one transaction
//! each.

use fold3::schema::Db;

use crate::caps;
use crate::clash::GuardHit;
use crate::parry;
use crate::schema::{Arena, ArenaRead, BodyId, Guard};
use crate::tuning;
use crate::wield::Holding;

/// The most `guard` lines one connection may send in a second.
pub const PER_SECOND: u32 = 20;

/// The `guard.*` tuning values, as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// How long a guard takes to rise fully, thousandths of a ms.
    pub raise_ms: i64,
    /// The weight in grams at or under which a guard rises in `raise_ms`;
    /// heavier, it takes `raise_ms` × weight ÷ `raise_g` (0: always
    /// `raise_ms`; stage 3D-3).
    pub raise_g: i64,
    /// What a gram of the guarding item's weight brings, thousandths of
    /// momentum (stage 3D-2).
    pub weight_pm: i64,
    /// The share of its weight a guard meets a blow travelling along it
    /// with, thousandths (one straight across it meets all of it).
    pub glance_pm: i64,
    /// The load a guard holds before it is knocked open, thousandths of
    /// its weight with hands.
    pub hold_pm: i64,
    /// How fast the load drains, thousandths of momentum a second.
    pub drain_per_s: i64,
    /// How long a knocked guard leaves the body open, thousandths of a ms.
    pub open_ms: i64,
    /// How far a stopped blow pushes the blocker at most, mm.
    pub push_mm: i64,
}

impl Knobs {
    /// The values as committed in `r`.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| tuning::value_in(r, key);
        Ok(Knobs {
            raise_ms: get("guard.raise_ms")?,
            raise_g: get("guard.raise_g")?,
            weight_pm: get("guard.weight_pm")?,
            glance_pm: get("guard.glance_pm")?,
            hold_pm: get("guard.hold_pm")?,
            drain_per_s: get("guard.drain_per_s")?,
            open_ms: get("guard.open_ms")?,
            push_mm: get("guard.push_mm")?,
        })
    }
}

/// A guard's weight, thousandths of momentum (stage 3D-2): the guarding
/// item's real weight (`weight_g` grams, [`crate::arms::weight_in`] of its
/// held shape) × `weight_pm`.
pub fn weight(weight_g: i64, k: &Knobs) -> i64 {
    (i128::from(weight_g.max(0)) * i128::from(k.weight_pm.max(0))).min(i128::from(i64::MAX)) as i64
}

/// Which of a guarding body's held items guards (stage 3D-1, call 3;
/// stage 3D-2, call 9), each given with its weight in grams (its held
/// shape's, [`crate::arms::weight_in`]): the index of the heaviest; on a
/// tie the right hand's. The gloves are one item on both hands
/// ([`same_item`]). None when nothing is held.
pub fn guarding(held: &[(Holding, i64)]) -> Option<usize> {
    held.iter()
        .enumerate()
        .max_by_key(|(_, (h, weight))| (*weight, h.hand == crate::wield::Hand::Right))
        .map(|(i, _)| i)
}

/// Every item of a guarding body that guards (stage 3D-3): every entry
/// whose row has a plate (a shield guards whatever it weighs; two shields
/// both guard); with none, the one [`guarding`] picks (the heaviest in
/// grams, the right hand's on a tie, the gloves one item). Empty when
/// nothing is held.
pub fn guarders(held: &[(Holding, i64)]) -> Vec<usize> {
    let shields: Vec<usize> = held
        .iter()
        .enumerate()
        .filter(|(_, (h, _))| h.weapon.plate().is_some())
        .map(|(i, _)| i)
        .collect();
    if shields.is_empty() {
        guarding(held).into_iter().collect()
    } else {
        shields
    }
}

/// Whether a `clashes` row naming `hand` (0 left, 1 right, 2 the whole
/// body) is about `item`, one of a body's `held` items (stage 3D-3): the
/// whole body's is about every item; a hand's is about the item that hand
/// holds (one in two hands is in both, the gloves are one item on both:
/// [`same_item`]).
pub fn about(hand: u8, held: &[Holding], item: &Holding) -> bool {
    hand >= 2
        || held
            .iter()
            .any(|h| (h.grip >= 2 || h.hand == crate::wield::Hand::of(hand)) && same_item(h, item))
}

/// How long a guard of `weight_g` grams takes to rise fully, thousandths
/// of a ms (stage 3D-3): `raise_ms` at or under `raise_g` grams, heavier
/// `raise_ms` × `weight_g` ÷ `raise_g`; `raise_g` 0 gives `raise_ms`.
pub fn raise_ms(weight_g: i64, k: &Knobs) -> i64 {
    if k.raise_g <= 0 || weight_g <= k.raise_g {
        return k.raise_ms;
    }
    (i128::from(k.raise_ms) * i128::from(weight_g) / i128::from(k.raise_g))
        .min(i128::from(i64::MAX)) as i64
}

/// Whether `a` and `b`, two entries of one body's [`crate::wield::held_by`],
/// are the same item: the same hand, or both worn (the gloves, one entry
/// per hand).
pub fn same_item(a: &Holding, b: &Holding) -> bool {
    a.hand == b.hand || (crate::rack::is_worn(&a.weapon) && crate::rack::is_worn(&b.weapon))
}

/// How far a guard raised at `since_ms` has risen at `at_ms`, per mille:
/// 0 at `since_ms`, all of it `raise_ms` later (at once when `raise_ms`
/// is 0).
pub fn risen_pm(since_ms: u64, at_ms: u64, k: &Knobs) -> i64 {
    if k.raise_ms <= 0 {
        return 1000;
    }
    let up = i128::from(at_ms.saturating_sub(since_ms));
    (up * 1_000_000 / i128::from(k.raise_ms)).clamp(0, 1000) as i64
}

/// What a guard brings before its hands and leverage, thousandths of
/// momentum: what the weapon brings carried (`carried`), plus, as far as
/// the guard has risen (`risen_pm`), the rest of its `weight` met as
/// squarely as the blow crosses it (from `glance_pm` along it to all of it
/// straight across: `across_pm`).
pub fn own(weight: i64, carried: i64, risen_pm: i64, across_pm: i32, k: &Knobs) -> i64 {
    let across = i128::from(across_pm.clamp(0, 1000));
    let glance = i128::from(k.glance_pm.clamp(0, 1000));
    let square = glance + (1000 - glance) * across / 1000;
    let met = i128::from(weight.max(0)) * square / 1000;
    let carried = i128::from(carried.max(0));
    let risen = i128::from(risen_pm.clamp(0, 1000));
    (carried + (met - carried) * risen / 1000).clamp(0, i128::from(i64::MAX)) as i64
}

/// A guard's `load` as it stood at `load_at_ms`, drained at `drain_per_s`
/// until `at_ms` (never below 0).
pub fn drained(load: i64, load_at_ms: u64, at_ms: u64, k: &Knobs) -> i64 {
    let gone =
        i128::from(at_ms.saturating_sub(load_at_ms)) * i128::from(k.drain_per_s.max(0)) / 1000;
    (i128::from(load.max(0)) - gone).max(0) as i64
}

/// A blow met the guard `row` at `at_ms` and the guard took `taken` off it
/// (thousandths of momentum: the lesser of the blow and what the guard
/// brought); `holds` is the guard's weight with its hands. The load,
/// drained to `at_ms`, grows by `taken`. Past `holds` × `hold_pm` the
/// guard is knocked open: open until `at_ms` + `open_ms`, its load back to
/// 0, down (`down_ms` the meeting) and no longer fresh. The blocker is
/// pushed `push_mm` × `taken` ÷ `holds`, at most `push_mm`. The hit says
/// what was taken in whole units (`taken` ÷ 1000).
pub fn take(row: &Guard, taken: i64, holds: i64, at_ms: u64, k: &Knobs) -> (Guard, GuardHit) {
    let taken = taken.max(0);
    let load = drained(row.load, row.load_at_ms, at_ms, k).saturating_add(taken);
    let push_max = k.push_mm.max(0);
    let push = if holds > 0 {
        (i128::from(push_max) * i128::from(taken) / i128::from(holds)).min(i128::from(push_max))
            as i64
    } else {
        push_max
    };
    let limit = i128::from(holds.max(0)) * i128::from(k.hold_pm) / 1000;
    let open_ms = k.open_ms.max(0);
    let (after, opened) = if i128::from(load) > limit {
        let open = u64::try_from(open_ms / 1000).unwrap_or(0);
        (
            Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: at_ms,
                open_until_ms: at_ms.saturating_add(open),
                down_ms: at_ms,
                fresh: false,
            },
            open_ms / 1000,
        )
    } else {
        (
            Guard {
                load,
                load_at_ms: at_ms,
                ..*row
            },
            0,
        )
    };
    let hit = GuardHit {
        push_mm: i32::try_from(push).unwrap_or(i32::MAX),
        open_ms: i32::try_from(opened).unwrap_or(i32::MAX),
        taken: taken / 1000,
    };
    (after, hit)
}

/// Why [`set`] refused; carried out of the transaction so nothing is
/// written.
#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

/// Whether `item`, one of `body`'s `held` items, is in a hand still
/// putting an item away or drawing one at `now_ms` (a live `moves` row
/// about it, stage 3D-4): it does not guard until the move is made.
pub fn moving(
    r: &crate::schema::ArenaRead<'_>,
    body: BodyId,
    held: &[Holding],
    item: &Holding,
    now_ms: u64,
) -> fold3::Result<bool> {
    Ok(r.moves
        .get(&body)?
        .is_some_and(|m| now_ms < m.until_ms && about(m.hand, held, item)))
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

/// Raise (`up`) or lower `body`'s guard at `now_ms`, in one transaction.
///
/// Refused, with nothing written: a body that is not 1 or 2 (`only body 1
/// or 2 guards, not N`), does not exist or is loose; raising while dead or
/// unconscious (`body N is dead` / `is unconscious`), while knocked open
/// (`body N is opened`), or with a live `clashes` row about every item
/// that would guard ([`guarders`], [`about`]; stage 3D-3) (`body N is
/// recovering`). Raising a raised guard changes nothing; raising one that
/// is down stamps `since_ms` and is never fresh. Lowering a raised guard
/// sets `since_ms` to 0, `down_ms` to `now_ms` and clears `fresh`, keeping
/// the load (lowering a guard that is down, or has no row, writes nothing).
pub fn set(db: &Db<Arena>, body: BodyId, up: bool, now_ms: u64) -> Result<(), String> {
    change(db, body, up, false, now_ms)
}

/// Raise `body`'s guard at `now_ms` by a fresh press of its key (the guard
/// line `guard <body> 2`), in one transaction: [`set`] raising, with the
/// same refusals, except that a guard it raises from down (or that had no
/// row) is `fresh` when it has rested (`parry::rested`). A guard already
/// raised is left as it is (a second press does not refresh it).
pub fn press(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    change(db, body, true, true, now_ms)
}

/// [`set`] and [`press`]: `pressed` marks a raise from down fresh when it
/// has rested.
fn change(
    db: &Db<Arena>,
    body: BodyId,
    up: bool,
    pressed: bool,
    now_ms: u64,
) -> Result<(), String> {
    if body != crate::bodies::PLAYER && body != crate::bodies::CLONE {
        return Err(format!("only body 1 or 2 guards, not {body}"));
    }
    db.write(|tx| {
        let r = tx.read();
        if !r.bodies.contains(&body)? {
            return refuse(format!("there is no body {body}"));
        }
        if r.pieces.get(&body)?.is_some() {
            return refuse(format!("body {body} is loose and cannot guard"));
        }
        // (blood, slice 4: a body retching cannot raise its guard)
        if up && crate::organs::retching(&r, body, now_ms)? {
            return refuse("retching".into());
        }
        let row = r.guards.get(&body)?;
        if !up {
            if let Some(g) = row
                && g.since_ms != 0
            {
                tx.guards.upsert(
                    body,
                    Guard {
                        since_ms: 0,
                        down_ms: now_ms,
                        fresh: false,
                        ..g
                    },
                )?;
            }
            return Ok(());
        }
        let (_, held) = caps::read(&r, body)?;
        if held & (1 << caps::ALIVE) == 0 {
            return refuse(format!("body {body} is dead"));
        }
        if held & (1 << caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} is unconscious"));
        }
        if row.is_some_and(|g| now_ms < g.open_until_ms) {
            return refuse(format!("body {body} is opened"));
        }
        // (stage 3D-3: only when every item that would guard is the one
        // the live row is about; with nothing held, as before)
        if let Some(s) = r.clashes.get(&body)?
            && now_ms < s.until_ms
        {
            let held = crate::wield::held_by(tx, body)?;
            let weighed = held
                .iter()
                .map(|h| Ok((h.clone(), crate::arms::weight_in(&r, &h.weapon)?)))
                .collect::<fold3::Result<Vec<_>>>()?;
            if guarders(&weighed)
                .iter()
                .all(|&i| about(s.hand, &held, &weighed[i].0))
            {
                return refuse(format!("body {body} is recovering"));
            }
        }
        // (stage 3D-4: nor while every item that would guard is in a hand
        // still putting an item away or drawing one; with nothing held, the
        // fists wait for it too)
        if let Some(m) = r.moves.get(&body)?
            && now_ms < m.until_ms
        {
            let held = crate::wield::held_by(tx, body)?;
            let weighed = held
                .iter()
                .map(|h| Ok((h.clone(), crate::arms::weight_in(&r, &h.weapon)?)))
                .collect::<fold3::Result<Vec<_>>>()?;
            if guarders(&weighed)
                .iter()
                .all(|&i| about(m.hand, &held, &weighed[i].0))
            {
                return refuse(format!("body {body} is stowing or drawing"));
            }
        }
        let fresh = |down_ms: u64| -> fold3::Result<bool> {
            Ok(pressed && parry::rested(down_ms, now_ms, &parry::Knobs::read(&r)?))
        };
        match row {
            Some(g) if g.since_ms != 0 => Ok(()),
            Some(g) => tx.guards.upsert(
                body,
                Guard {
                    since_ms: now_ms.max(1),
                    fresh: fresh(g.down_ms)?,
                    ..g
                },
            ),
            None => tx.guards.upsert(
                body,
                Guard {
                    since_ms: now_ms.max(1),
                    load: 0,
                    load_at_ms: now_ms,
                    open_until_ms: 0,
                    down_ms: 0,
                    fresh: fresh(0)?,
                },
            ),
        }
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not set the guard: {e}"),
    })
}

/// Lower every guard (every row's `since_ms` to 0 and `fresh` cleared,
/// loads and `down_ms` kept: it has no clock, so the first press after a
/// reconnect may parry), in one transaction: a browser that has just
/// connected holds none.
pub fn lower_all(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let raised: Vec<(BodyId, Guard)> = tx
            .read()
            .guards
            .iter()
            .filter(|row| row.as_ref().map_or(true, |(_, g)| g.since_ms != 0))
            .collect::<fold3::Result<_>>()?;
        for (body, g) in raised {
            tx.guards.upsert(
                body,
                Guard {
                    since_ms: 0,
                    fresh: false,
                    ..g
                },
            )?;
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::{self, Tissue, VoxelKey, VoxelRow, VoxelState};

    const T0: u64 = 1_000_000;

    /// The knobs as seeded (calibrated in stage 3B-2 Task 6 against the
    /// owner's examples, `strike.rs` `owner_example_*`; `weight_pm`,
    /// `glance_pm` and `push_mm` in stage 3D-2 Task 7 against the spec's,
    /// `strike.rs` `weight_example_*`).
    const SEEDED: Knobs = Knobs {
        raise_ms: 120_000,
        raise_g: 2900,
        weight_pm: 930,
        glance_pm: 650,
        hold_pm: 1200,
        drain_per_s: 100_000,
        open_ms: 1_050_000,
        push_mm: 275,
    };

    /// Round knobs the arithmetic below is worked with (the plan's start
    /// figures, before the calibration).
    const K: Knobs = Knobs {
        raise_ms: 120_000,
        raise_g: 3000,
        weight_pm: 1000,
        glance_pm: 500,
        hold_pm: 2000,
        drain_per_s: 150_000,
        open_ms: 500_000,
        push_mm: 250,
    };

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    /// A `clashes` row of the whole body until `until_ms`.
    fn stopped(until_ms: u64) -> schema::Stopped {
        schema::Stopped { until_ms, hand: 2 }
    }

    fn row(db: &Db<Arena>, body: BodyId) -> Option<Guard> {
        db.read(|r| r.guards.get(&body)).unwrap()
    }

    fn up(since_ms: u64) -> Guard {
        Guard {
            since_ms,
            load: 0,
            load_at_ms: since_ms,
            open_until_ms: 0,
            down_ms: 0,
            fresh: false,
        }
    }

    #[test]
    fn the_knobs_are_the_seeded_ones() {
        assert_eq!(arena().read(Knobs::read).unwrap(), SEEDED);
    }

    /// Stage 3D-2: a guard's weight is its item's grams (worked out from
    /// its parts) × `weight_pm`: the sword 1169 g, the dagger 307, the
    /// mace 1486, the morning star 1618, the spear 1528 (in either grip), a
    /// glove 284.
    #[test]
    fn a_guards_weight_is_its_grams() {
        let db = arena();
        db.read(|r| {
            for (shape, grams) in [
                ("broadsword", 1169),
                ("dagger", 307),
                ("mace", 1486),
                ("morning-star", 1618),
                ("spear", 1528),
                ("spear-1h", 1528),
                ("gloves", 284),
            ] {
                let row = r.weapons.get(&shape.to_string()).unwrap().unwrap();
                let g = crate::arms::weight_in(r, &row).unwrap();
                assert_eq!(g, grams, "{shape}");
                assert_eq!(weight(g, &K), grams * 1000, "{shape}");
                assert_eq!(
                    weight(
                        g,
                        &Knobs {
                            weight_pm: 500,
                            ..K
                        }
                    ),
                    grams * 500
                );
            }
        });
        assert_eq!(weight(-3, &K), 0);
        assert_eq!(weight(1169, &Knobs { weight_pm: -1, ..K }), 0);
    }

    /// A guard still rising brings what the weapon brings carried, and
    /// more of its weight the further it has risen.
    #[test]
    fn a_rising_guard_brings_part_of_its_weight() {
        assert_eq!(risen_pm(T0, T0, &K), 0);
        assert_eq!(risen_pm(T0, T0 + 60, &K), 500);
        assert_eq!(risen_pm(T0, T0 + 120, &K), 1000);
        assert_eq!(risen_pm(T0, T0 + 5000, &K), 1000);
        // a meeting before the guard was raised: not risen at all
        assert_eq!(risen_pm(T0, T0 - 10, &K), 0);
        // no rise time: up at once
        let quick = Knobs { raise_ms: 0, ..K };
        assert_eq!(risen_pm(T0, T0, &quick), 1000);
        // the sword (995 000, carried 13 200), straight across
        assert_eq!(own(995_000, 13_200, 0, 1000, &K), 13_200);
        assert_eq!(own(995_000, 13_200, 500, 1000, &K), 504_100);
        assert_eq!(own(995_000, 13_200, 1000, 1000, &K), 995_000);
    }

    /// A blow travelling along the guarding weapon meets `glance_pm` of
    /// its weight; one straight across it meets all of it.
    #[test]
    fn a_glancing_blow_meets_less_of_the_guard() {
        assert_eq!(own(1_000_000, 0, 1000, 1000, &K), 1_000_000);
        assert_eq!(own(1_000_000, 0, 1000, 0, &K), 500_000);
        assert_eq!(own(1_000_000, 0, 1000, 500, &K), 750_000);
        assert!(own(1_000_000, 0, 1000, 300, &K) < own(1_000_000, 0, 1000, 700, &K));
    }

    /// The load drains at `drain_per_s` from when it was last written,
    /// never below 0.
    #[test]
    fn load_drains_with_time() {
        assert_eq!(drained(600_000, T0, T0, &K), 600_000);
        assert_eq!(drained(600_000, T0, T0 + 1000, &K), 450_000);
        assert_eq!(drained(600_000, T0, T0 + 2000, &K), 300_000);
        assert_eq!(drained(600_000, T0, T0 + 10_000, &K), 0);
        // read before it was written: as it was
        assert_eq!(drained(600_000, T0, T0 - 5, &K), 600_000);
    }

    /// A blow adds what the guard took to its drained load; past what it
    /// holds (weight with hands × `hold_pm`) the guard is knocked open:
    /// down, its load back to 0, open for `open_ms` from the meeting.
    #[test]
    fn enough_load_knocks_the_guard_open() {
        let holds = 995_000;
        let (after, hit) = take(&up(T0), 500_000, holds, T0 + 200, &K);
        assert_eq!(
            after,
            Guard {
                since_ms: T0,
                load: 500_000,
                load_at_ms: T0 + 200,
                open_until_ms: 0,
                down_ms: 0,
                fresh: false,
            }
        );
        assert_eq!(hit.open_ms, 0);
        // a second second later: 500 000 drained by 150 000, plus 500 000
        let (after, hit) = take(&after, 500_000, holds, T0 + 1200, &K);
        assert_eq!(after.load, 850_000);
        assert_eq!(hit.open_ms, 0);
        // up to the limit (1 990 000) it holds; past it, it opens
        let full = Guard {
            load: 1_490_000,
            ..after
        };
        let (held, hit) = take(&full, 500_000, holds, T0 + 1200, &K);
        assert_eq!((held.load, held.since_ms, hit.open_ms), (1_990_000, T0, 0));
        let (opened, hit) = take(&full, 500_001, holds, T0 + 1200, &K);
        assert_eq!(
            opened,
            Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: T0 + 1200,
                open_until_ms: T0 + 1700,
                down_ms: T0 + 1200,
                fresh: false,
            }
        );
        assert_eq!(hit.open_ms, 500);
    }

    /// Two hands hold more: the same blows open a one-handed guard and not
    /// the same weapon held in two (its weight × `clash.two_hands_pm`).
    #[test]
    fn two_hands_hold_more() {
        let weight = 995_000;
        let two = weight * 1300 / 1000;
        let loaded = Guard {
            load: 1_800_000,
            ..up(T0)
        };
        let (one_hand, hit1) = take(&loaded, 300_000, weight, T0, &K);
        let (two_hands, hit2) = take(&loaded, 300_000, two, T0, &K);
        assert_eq!((one_hand.since_ms, hit1.open_ms), (0, 500));
        assert_eq!((two_hands.since_ms, hit2.open_ms), (T0, 0));
        assert_eq!(two_hands.load, 2_100_000);
        // and pushed less
        assert!(hit2.push_mm < hit1.push_mm, "{hit1:?} {hit2:?}");
    }

    /// The push is `push_mm` × what the guard took ÷ its weight with hands,
    /// at most `push_mm`.
    #[test]
    fn the_push_grows_with_what_was_taken_up_to_the_knob() {
        let push = |taken| take(&up(T0), taken, 1_000_000, T0, &K).1.push_mm;
        assert_eq!(push(0), 0);
        assert_eq!(push(88_000), 22);
        assert_eq!(push(400_000), 100);
        assert_eq!(push(1_000_000), 250);
        assert_eq!(push(3_000_000), 250);
        assert!(push(200_000) < push(300_000));
    }

    #[test]
    fn raising_twice_keeps_since() {
        let db = arena();
        set(&db, CLONE, true, T0).unwrap();
        assert_eq!(row(&db, CLONE), Some(up(T0)));
        set(&db, CLONE, true, T0 + 300).unwrap();
        assert_eq!(row(&db, CLONE), Some(up(T0)));
        // the other body is its own
        assert_eq!(row(&db, PLAYER), None);
    }

    #[test]
    fn lowering_keeps_the_load() {
        let db = arena();
        // lowering a guard never raised writes nothing
        set(&db, PLAYER, false, T0).unwrap();
        assert_eq!(row(&db, PLAYER), None);
        let loaded = Guard {
            load: 700_000,
            load_at_ms: T0 + 50,
            ..up(T0)
        };
        db.write(|tx| tx.guards.upsert(PLAYER, loaded)).unwrap();
        set(&db, PLAYER, false, T0 + 100).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: 0,
                down_ms: T0 + 100,
                ..loaded
            })
        );
        // raised again: a new since, the load as it was
        set(&db, PLAYER, true, T0 + 400).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: T0 + 400,
                down_ms: T0 + 100,
                ..loaded
            })
        );
        // a new connection lowers it, load kept
        lower_all(&db).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: 0,
                down_ms: T0 + 100,
                ..loaded
            })
        );
    }

    #[test]
    fn an_opened_body_cannot_raise() {
        let db = arena();
        let opened = Guard {
            since_ms: 0,
            load: 0,
            load_at_ms: T0,
            open_until_ms: T0 + 500,
            down_ms: T0,
            fresh: false,
        };
        db.write(|tx| tx.guards.upsert(CLONE, opened)).unwrap();
        assert_eq!(
            set(&db, CLONE, true, T0 + 499),
            Err("body 2 is opened".to_string())
        );
        assert_eq!(row(&db, CLONE), Some(opened));
        // lowering is never refused
        set(&db, CLONE, false, T0 + 499).unwrap();
        // and once it has run out
        set(&db, CLONE, true, T0 + 500).unwrap();
        assert_eq!(row(&db, CLONE).unwrap().since_ms, T0 + 500);
    }

    /// The clone's brain crushed directly: `crushed_pm` per mille of it.
    fn crush_clone_brain(db: &Db<Arena>, crushed_pm: usize) {
        let brain: Vec<(VoxelKey, VoxelRow)> = db
            .read(|r| {
                r.voxels
                    .iter()
                    .filter(|v| {
                        v.as_ref()
                            .map_or(true, |(k, v)| k.body == CLONE && v.tissue == Tissue::Brain)
                    })
                    .collect::<fold3::Result<Vec<_>>>()
            })
            .unwrap();
        assert!(!brain.is_empty());
        let n = brain.len() * crushed_pm / 1000;
        db.write(|tx| {
            for (k, v) in &brain[..n] {
                tx.voxels.upsert(
                    k.clone(),
                    VoxelRow {
                        state: VoxelState::Crushed,
                        mark: 1,
                        ..v.clone()
                    },
                )?;
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn a_dead_or_unconscious_body_cannot_raise() {
        for (pm, why) in [(1000, "body 2 is dead"), (600, "body 2 is unconscious")] {
            let db = arena();
            crush_clone_brain(&db, pm);
            assert_eq!(set(&db, CLONE, true, T0), Err(why.to_string()));
            assert_eq!(row(&db, CLONE), None);
            set(&db, CLONE, false, T0).unwrap();
        }
    }

    #[test]
    fn a_body_with_a_live_clash_cannot_raise() {
        let db = arena();
        db.write(|tx| tx.clashes.upsert(PLAYER, stopped(T0 + 300)))
            .unwrap();
        assert_eq!(
            set(&db, PLAYER, true, T0 + 299),
            Err("body 1 is recovering".to_string())
        );
        assert_eq!(row(&db, PLAYER), None);
        set(&db, PLAYER, true, T0 + 300).unwrap();
        assert_eq!(row(&db, PLAYER), Some(up(T0 + 300)));
    }

    #[test]
    fn only_the_two_bodies_guard() {
        let db = arena();
        assert_eq!(
            set(&db, 9, true, T0),
            Err("only body 1 or 2 guards, not 9".to_string())
        );
        assert_eq!(
            set(&db, 1000, false, T0),
            Err("only body 1 or 2 guards, not 1000".to_string())
        );
        db.read(|r| assert_eq!(r.guards.len().unwrap(), 0));
    }

    // --- the press (stage 3B-3) ---

    /// A raised guard whose press was rested: `up`, fresh.
    fn pressed(since_ms: u64, down_ms: u64) -> Guard {
        Guard {
            down_ms,
            fresh: true,
            ..up(since_ms)
        }
    }

    #[test]
    fn a_press_raises_fresh_when_rested() {
        // never raised: rested
        let db = arena();
        press(&db, CLONE, T0).unwrap();
        assert_eq!(row(&db, CLONE), Some(pressed(T0, 0)));
        // down for the rest: fresh, the load and its time kept
        let db = arena();
        let loaded = Guard {
            load: 300_000,
            load_at_ms: T0 - 900,
            ..up(T0 - 1000)
        };
        db.write(|tx| tx.guards.upsert(PLAYER, loaded)).unwrap();
        set(&db, PLAYER, false, T0).unwrap();
        press(&db, PLAYER, T0 + 300).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: T0 + 300,
                down_ms: T0,
                fresh: true,
                ..loaded
            })
        );
    }

    #[test]
    fn a_plain_raise_is_never_fresh() {
        let db = arena();
        set(&db, CLONE, true, T0).unwrap();
        assert_eq!(row(&db, CLONE), Some(up(T0)));
        set(&db, CLONE, false, T0 + 100).unwrap();
        set(&db, CLONE, true, T0 + 5000).unwrap();
        assert_eq!(
            row(&db, CLONE),
            Some(Guard {
                since_ms: T0 + 5000,
                down_ms: T0 + 100,
                ..up(T0)
            })
        );
    }

    #[test]
    fn a_press_on_a_raised_guard_changes_nothing() {
        // raised plainly: a press does not make it fresh
        let db = arena();
        set(&db, CLONE, true, T0).unwrap();
        press(&db, CLONE, T0 + 500).unwrap();
        assert_eq!(row(&db, CLONE), Some(up(T0)));
        // raised by a press: a second press does not refresh it
        let db = arena();
        press(&db, CLONE, T0).unwrap();
        press(&db, CLONE, T0 + 500).unwrap();
        assert_eq!(row(&db, CLONE), Some(pressed(T0, 0)));
        // nor does a plain raise clear it
        set(&db, CLONE, true, T0 + 600).unwrap();
        assert_eq!(row(&db, CLONE), Some(pressed(T0, 0)));
    }

    #[test]
    fn a_re_press_inside_the_rest_is_only_a_block() {
        let lowered = || {
            let db = arena();
            press(&db, PLAYER, T0 - 1000).unwrap();
            set(&db, PLAYER, false, T0).unwrap();
            db
        };
        let db = lowered();
        press(&db, PLAYER, T0 + 299).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: T0 + 299,
                down_ms: T0,
                ..up(T0 - 1000)
            })
        );
        let db = lowered();
        press(&db, PLAYER, T0 + 300).unwrap();
        assert_eq!(
            row(&db, PLAYER),
            Some(Guard {
                since_ms: T0 + 300,
                ..pressed(T0 - 1000, T0)
            })
        );
    }

    #[test]
    fn tapping_never_parries() {
        let db = arena();
        let mut fresh = Vec::new();
        let mut t = T0;
        while t < T0 + 3000 {
            press(&db, PLAYER, t).unwrap();
            let g = row(&db, PLAYER).unwrap();
            assert_eq!(g.since_ms, t);
            fresh.push(g.fresh);
            set(&db, PLAYER, false, t + 100).unwrap();
            t += 200;
        }
        assert_eq!(fresh.len(), 15);
        assert!(fresh[0]);
        assert!(fresh[1..].iter().all(|f| !f), "{fresh:?}");
    }

    #[test]
    fn lowering_stamps_down_and_clears_fresh() {
        let db = arena();
        press(&db, CLONE, T0).unwrap();
        set(&db, CLONE, false, T0 + 40).unwrap();
        assert_eq!(
            row(&db, CLONE),
            Some(Guard {
                since_ms: 0,
                down_ms: T0 + 40,
                ..up(T0)
            })
        );
        // lowering it again (already down) writes nothing
        set(&db, CLONE, false, T0 + 900).unwrap();
        assert_eq!(row(&db, CLONE).unwrap().down_ms, T0 + 40);
        // a new connection clears `fresh` and leaves `down_ms`
        let db = arena();
        let raised = Guard {
            down_ms: T0 - 2000,
            ..pressed(T0, T0 - 2000)
        };
        db.write(|tx| tx.guards.upsert(CLONE, raised)).unwrap();
        lower_all(&db).unwrap();
        assert_eq!(
            row(&db, CLONE),
            Some(Guard {
                since_ms: 0,
                fresh: false,
                ..raised
            })
        );
    }

    #[test]
    fn a_press_is_refused_as_a_raise_is() {
        let refusals = |prepare: &dyn Fn(&Db<Arena>), body: BodyId, at: u64| {
            let db = arena();
            prepare(&db);
            let before = row(&db, body);
            let a = set(&db, body, true, at);
            let b = press(&db, body, at);
            assert_eq!(row(&db, body), before);
            assert!(a.is_err(), "{a:?}");
            assert_eq!(a, b);
            a.unwrap_err()
        };
        // opened
        let opened = |db: &Db<Arena>| {
            db.write(|tx| {
                tx.guards.upsert(
                    CLONE,
                    Guard {
                        since_ms: 0,
                        open_until_ms: T0 + 500,
                        ..up(T0)
                    },
                )
            })
            .unwrap()
        };
        assert_eq!(refusals(&opened, CLONE, T0 + 499), "body 2 is opened");
        // dead, unconscious
        let dead = |db: &Db<Arena>| crush_clone_brain(db, 1000);
        assert_eq!(refusals(&dead, CLONE, T0), "body 2 is dead");
        let out = |db: &Db<Arena>| crush_clone_brain(db, 600);
        assert_eq!(refusals(&out, CLONE, T0), "body 2 is unconscious");
        // recovering
        let clashed = |db: &Db<Arena>| {
            db.write(|tx| tx.clashes.upsert(PLAYER, stopped(T0 + 300)))
                .unwrap()
        };
        assert_eq!(refusals(&clashed, PLAYER, T0), "body 1 is recovering");
        // body 9
        assert_eq!(
            refusals(&|_: &Db<Arena>| {}, 9, T0),
            "only body 1 or 2 guards, not 9"
        );
        // loose: a `pieces` row under the body's id, written directly
        let loose = |db: &Db<Arena>| {
            db.write(|tx| {
                tx.pieces.upsert(
                    CLONE,
                    schema::PieceRow {
                        kind: schema::Kind::Piece,
                        origin: CLONE,
                        born_ms: 0,
                        item: String::new(),
                        frozen: vec![],
                        vel: [0; 6],
                        at: [0, 0, 0, 0, 0, 0, 10000],
                        rested: true,
                    },
                )
            })
            .unwrap()
        };
        assert_eq!(
            refusals(&loose, CLONE, T0),
            "body 2 is loose and cannot guard"
        );
    }

    #[test]
    fn a_knocked_open_guard_is_stamped_down() {
        let loaded = Guard {
            load: 1_900_000,
            ..pressed(T0, 0)
        };
        let (after, hit) = take(&loaded, 500_000, 995_000, T0 + 120, &K);
        assert_eq!(hit.open_ms, 500);
        assert_eq!(
            after,
            Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: T0 + 120,
                open_until_ms: T0 + 620,
                down_ms: T0 + 120,
                fresh: false,
            }
        );
        // a blow it holds keeps both
        let (held, hit) = take(&pressed(T0, T0 - 400), 100_000, 995_000, T0 + 120, &K);
        assert_eq!(hit.open_ms, 0);
        assert_eq!((held.down_ms, held.fresh), (T0 - 400, true));
    }

    // --- which item guards (stage 3D-1, Task 3) ---

    /// `weapon` held in `hand` (grip 1, the shape row `shape`) and its
    /// weight in grams, as `strike::defence` works it out (call 9).
    fn held_as(
        db: &Db<Arena>,
        weapon: &str,
        shape: &str,
        hand: crate::wield::Hand,
    ) -> (Holding, i64) {
        db.read(|r| -> fold3::Result<(Holding, i64)> {
            let shape = r.weapons.get(&shape.to_string())?.unwrap();
            let g = crate::arms::weight_in(r, &shape)?;
            Ok((
                Holding {
                    hand,
                    weapon: shape,
                    grip: 1,
                    name: weapon.to_string(),
                },
                g,
            ))
        })
        .unwrap()
    }

    /// [`held_as`] in its own shape row.
    fn held(db: &Db<Arena>, weapon: &str, hand: crate::wield::Hand) -> (Holding, i64) {
        held_as(db, weapon, weapon, hand)
    }

    /// Stage 3D-2 (call 9): of two items the heavier in grams guards,
    /// whichever hand holds it: sword (1169) and dagger (307), the sword;
    /// sword and mace (1486), the mace; mace and morning star (1618), the
    /// morning star; sword and a spear in one hand (1528), the spear. The
    /// browser picks from the same literal grams.
    #[test]
    fn the_heavier_item_by_weight_guards() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let spear1 = |hand| held_as(&db, "spear", "spear-1h", hand);
        let cases = [
            (
                held(&db, "dagger", Left),
                held(&db, "broadsword", Right),
                "broadsword",
            ),
            (
                held(&db, "broadsword", Left),
                held(&db, "dagger", Right),
                "broadsword",
            ),
            (
                held(&db, "broadsword", Left),
                held(&db, "mace", Right),
                "mace",
            ),
            (
                held(&db, "mace", Left),
                held(&db, "broadsword", Right),
                "mace",
            ),
            (
                held(&db, "mace", Left),
                held(&db, "morning-star", Right),
                "morning-star",
            ),
            (
                held(&db, "morning-star", Left),
                held(&db, "mace", Right),
                "morning-star",
            ),
            (held(&db, "broadsword", Left), spear1(Right), "spear"),
            (spear1(Left), held(&db, "broadsword", Right), "spear"),
        ];
        for (l, r, want) in cases {
            println!("{} {} g | {} {} g: {want}", l.0.name, l.1, r.0.name, r.1);
            let pair = [l, r];
            let i = guarding(&pair).expect("one guards");
            assert_eq!(pair[i].0.name, want);
        }
        let w = |name| held(&db, name, Left).1;
        assert_eq!(
            [
                w("broadsword"),
                w("dagger"),
                w("mace"),
                w("morning-star"),
                spear1(Left).1,
                w("gloves")
            ],
            [1169, 307, 1486, 1618, 1528, 284]
        );
    }

    /// Two items of the same weight (two maces): the right hand's guards.
    #[test]
    fn a_tie_goes_to_the_right_hand() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let pair = [held(&db, "mace", Left), held(&db, "mace", Right)];
        assert_eq!(guarding(&pair), Some(1));
        let flipped = [held(&db, "mace", Right), held(&db, "mace", Left)];
        assert_eq!(guarding(&flipped), Some(0));
    }

    /// The gloves (one entry per hand) are one item: either glove met is
    /// the guarding item.
    #[test]
    fn gloves_guard_as_one_item() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let gloves = [held(&db, "gloves", Left), held(&db, "gloves", Right)];
        let i = guarding(&gloves).expect("the gloves guard");
        for (g, _) in &gloves {
            assert!(same_item(g, &gloves[i].0), "{:?}", g.hand);
        }
        // two different items are not one
        let pair = [held(&db, "dagger", Left), held(&db, "broadsword", Right)];
        assert!(!same_item(&pair[0].0, &pair[1].0));
    }

    /// One item held guards, whatever it weighs; nothing held, nothing.
    #[test]
    fn one_item_always_guards() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        for weapon in ["dagger", "broadsword", "mace", "spear", "gloves"] {
            for hand in [Left, Right] {
                assert_eq!(guarding(&[held(&db, weapon, hand)]), Some(0), "{weapon}");
            }
        }
        let (mut zero, _) = held(&db, "dagger", Left);
        zero.weapon.length_mm = 0;
        assert_eq!(guarding(&[(zero, 0)]), Some(0));
        assert_eq!(guarding(&[]), None);
    }

    /// The grams the browser keeps for the guard choice: the spear in one
    /// hand and in two weighs the same, a glove 284 (the pair 568).
    #[test]
    fn the_spear_and_a_glove_weigh_as_the_browser_says() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let one = held_as(&db, "spear", "spear-1h", Left).1;
        let two = held(&db, "spear", Left).1;
        let gloves = held(&db, "gloves", Left).1 + held(&db, "gloves", Right).1;
        println!("spear in one hand {one}, in two {two}, the gloves {gloves}");
        assert_eq!((one, two, gloves), (1528, 1528, 568));
    }

    // --- which items guard, the rise (stage 3D-3, Task 5) ---

    /// A shield guards whatever it weighs beside a weapon: the round
    /// shield (2891 g) beside the mace (1486 g), the kite (5593 g) beside
    /// the sword, and a round shield whose board is a fifth as thick (578
    /// g) beside the morning star (1618 g), lighter than the weapon, in
    /// either hand; the weapon does not.
    #[test]
    fn a_shield_guards_whatever_it_weighs() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        // (the light one: a test row, the round shield's with a 3 mm board)
        db.write(|tx| {
            let mut w = tx.weapons.get(&"round-shield".to_string())?.unwrap();
            for p in &mut w.parts {
                p.thickness_mm /= 5;
            }
            tx.weapons.upsert("light-shield".to_string(), w)
        })
        .unwrap();
        let light = held(&db, "light-shield", Left).1;
        let star = held(&db, "morning-star", Right).1;
        assert!(light < star, "{light} {star}");
        for (shield, weapon) in [
            ("round-shield", "mace"),
            ("kite-shield", "broadsword"),
            ("light-shield", "morning-star"),
            // the buckler guards, though the sword is four times its weight
            ("buckler", "broadsword"),
        ] {
            for (sh, wh) in [(Left, Right), (Right, Left)] {
                let pair = [held(&db, shield, sh), held(&db, weapon, wh)];
                println!("{shield} {} g | {weapon} {} g", pair[0].1, pair[1].1);
                assert_eq!(guarders(&pair), vec![0], "{shield} {weapon}");
                let flipped = [pair[1].clone(), pair[0].clone()];
                assert_eq!(guarders(&flipped), vec![1], "{shield} {weapon}");
            }
        }
    }

    /// Two shields both guard.
    #[test]
    fn two_shields_both_guard() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let pair = [
            held(&db, "round-shield", Left),
            held(&db, "kite-shield", Right),
        ];
        assert_eq!(guarders(&pair), vec![0, 1]);
        let one = [held(&db, "kite-shield", Left)];
        assert_eq!(guarders(&one), vec![0]);
    }

    /// With no shield, the one item 3D-2's rule picks guards, alone: the
    /// heavier in grams, the right hand's on a tie, the gloves one item;
    /// nothing held, nothing.
    #[test]
    fn with_no_shield_the_heavier_guards_as_before() {
        use crate::wield::Hand::{Left, Right};
        let db = arena();
        let spear1 = |hand| held_as(&db, "spear", "spear-1h", hand);
        let cases = [
            (
                held(&db, "dagger", Left),
                held(&db, "broadsword", Right),
                "broadsword",
            ),
            (
                held(&db, "broadsword", Left),
                held(&db, "dagger", Right),
                "broadsword",
            ),
            (
                held(&db, "broadsword", Left),
                held(&db, "mace", Right),
                "mace",
            ),
            (
                held(&db, "mace", Left),
                held(&db, "broadsword", Right),
                "mace",
            ),
            (
                held(&db, "mace", Left),
                held(&db, "morning-star", Right),
                "morning-star",
            ),
            (
                held(&db, "morning-star", Left),
                held(&db, "mace", Right),
                "morning-star",
            ),
            (held(&db, "broadsword", Left), spear1(Right), "spear"),
            (spear1(Left), held(&db, "broadsword", Right), "spear"),
        ];
        for (l, r, want) in cases {
            let pair = [l, r];
            let g = guarders(&pair);
            assert_eq!(g.len(), 1, "{want}");
            assert_eq!(pair[g[0]].0.name, want);
            assert_eq!(Some(g[0]), guarding(&pair));
        }
        let maces = [held(&db, "mace", Left), held(&db, "mace", Right)];
        assert_eq!(guarders(&maces), vec![1]);
        let gloves = [held(&db, "gloves", Left), held(&db, "gloves", Right)];
        let g = guarders(&gloves);
        assert_eq!(g.len(), 1);
        for (h, _) in &gloves {
            assert!(same_item(h, &gloves[g[0]].0));
        }
        assert_eq!(guarders(&[]), Vec::<usize>::new());
    }

    /// A guard of at most `raise_g` grams rises in `raise_ms`; a heavier
    /// one takes longer in proportion: the sword and the round shield 120
    /// ms, the kite 223.72 ms; `raise_g` 0 turns it off.
    #[test]
    fn a_heavy_guard_rises_slower() {
        assert_eq!(raise_ms(1169, &SEEDED), 120_000);
        assert_eq!(raise_ms(2891, &SEEDED), 120_000);
        assert_eq!(raise_ms(2900, &SEEDED), 120_000);
        assert_eq!(raise_ms(3000, &SEEDED), 124_137);
        assert_eq!(raise_ms(5593, &SEEDED), 231_434);
        let off = Knobs {
            raise_g: 0,
            ..SEEDED
        };
        assert_eq!(raise_ms(5593, &off), 120_000);
        // the seeded rows' own grams
        let db = arena();
        let g = |name| held(&db, name, crate::wield::Hand::Left).1;
        assert_eq!(raise_ms(g("round-shield"), &SEEDED), 120_000);
        assert_eq!(raise_ms(g("kite-shield"), &SEEDED), 231_434);
        // the buckler: its own 272 g (a missing row weighs nothing and
        // fails here), and under `raise_g` any weight rises at the floor,
        // as fast as a sword guard: the floor is the truth for it
        assert_eq!(g("buckler"), 272);
        assert!(g("buckler") < SEEDED.raise_g);
        assert_eq!(raise_ms(g("buckler"), &SEEDED), 120_000);
    }

    /// Stage 3D-4: `F` does not raise a guard whose every guarding item is
    /// in a hand still drawing it (the clone draws its round shield, left);
    /// once the move is made (`stow.move_ms`, 500 ms) it does. Drawing the
    /// sword (right) leaves the shield free to guard at once.
    #[test]
    fn a_raise_waits_for_a_draw_of_the_guarding_item() {
        let shielded = || {
            let db = schema::memory();
            bodies::ensure_spawned(&db).unwrap();
            crate::arms::seed(&db).unwrap();
            db
        };
        let db = shielded();
        crate::rack::stow(&db, CLONE, bodies::LEFT, T0 - 2000).unwrap();
        crate::rack::draw(&db, CLONE, bodies::LEFT, T0 - 100).unwrap();
        assert_eq!(
            set(&db, CLONE, true, T0),
            Err("body 2 is stowing or drawing".to_string())
        );
        assert!(press(&db, CLONE, T0 + 399).is_err());
        assert_eq!(row(&db, CLONE), None);
        assert_eq!(set(&db, CLONE, true, T0 + 400), Ok(()));
        assert_eq!(row(&db, CLONE), Some(up(T0 + 400)));
        let db = shielded();
        crate::rack::stow(&db, CLONE, bodies::RIGHT, T0 - 2000).unwrap();
        crate::rack::draw(&db, CLONE, bodies::RIGHT, T0 - 100).unwrap();
        assert_eq!(set(&db, CLONE, true, T0), Ok(()));
    }

    /// A raise is refused `recovering` only when every item that would
    /// guard is the item a live `clashes` row is about: the clone with its
    /// round shield (left) and sword (right) raises with its sword's swing
    /// stopped (`hand` 1), not with its shield's (`hand` 0) nor its whole
    /// body's (`hand` 2). Its sword alone guards with the left hand's row.
    #[test]
    fn a_raise_is_refused_only_when_every_guarder_is_recovering() {
        let shielded = || {
            let db = schema::memory();
            bodies::ensure_spawned(&db).unwrap();
            crate::arms::seed(&db).unwrap();
            db
        };
        for (hand, refused) in [(1u8, false), (0, true), (2, true)] {
            let db = shielded();
            db.write(|tx| {
                tx.clashes.upsert(
                    CLONE,
                    schema::Stopped {
                        until_ms: T0 + 300,
                        hand,
                    },
                )
            })
            .unwrap();
            let got = set(&db, CLONE, true, T0);
            if refused {
                assert_eq!(got, Err("body 2 is recovering".to_string()), "{hand}");
                assert_eq!(row(&db, CLONE), None);
            } else {
                assert_eq!(got, Ok(()), "{hand}");
                assert_eq!(row(&db, CLONE), Some(up(T0)));
            }
            let pressed = press(&db, CLONE, T0);
            assert_eq!(pressed.is_err(), refused, "{hand}");
        }
        // the sword alone (right hand): a row about the left hand leaves
        // it free, one about the right refuses
        for (hand, refused) in [(0u8, false), (1, true)] {
            let db = arena();
            db.write(|tx| {
                tx.clashes.upsert(
                    CLONE,
                    schema::Stopped {
                        until_ms: T0 + 300,
                        hand,
                    },
                )
            })
            .unwrap();
            assert_eq!(set(&db, CLONE, true, T0).is_err(), refused, "{hand}");
        }
        // holding nothing: refused as before
        let db = arena();
        db.write(|tx| {
            bodies::move_item(tx, 2, schema::Place::Rack(0))?;
            tx.clashes.upsert(
                CLONE,
                schema::Stopped {
                    until_ms: T0 + 300,
                    hand: 1,
                },
            )
        })
        .unwrap();
        assert_eq!(
            set(&db, CLONE, true, T0),
            Err("body 2 is recovering".to_string())
        );
    }
}
