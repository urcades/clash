//! The parry (stage 3B-3): a guard raised by a fresh press of its key very
//! close to the moment a blow physically meets it stops the blow outright
//! and opens the attacker up (`strike::apply`).
//!
//! Only a pressed raise can parry: the guard line `guard <body> 2`
//! ([`crate::guard::press`]) marks the raise `fresh` when the guard had been
//! down for `rest_ms` ([`rested`]); a raise by `guard <body> 1` never is.
//! A fresh raise met by a blow at most `window_ms` after it went up is
//! [`timed`]; the blow is stopped (the clash sum is not consulted), the
//! guard takes no load and no push and stays up, no longer fresh. The
//! attacker is opened ([`opened`]) for a time its weapon and grip give
//! ([`open_ms`]), and a blow on any opened body starts with its momentum ×
//! `force_pm` (`strike::Knobs::force_pm`).
//!
//! The pure parts are integers: server milliseconds, thousandths.

use crate::schema::{ArenaRead, Guard, Weapon};
use crate::tuning;

/// The `parry.*` tuning values the server reads, as stored (`parry.back_ms`
/// is the browser's).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// How long after a fresh raise a meeting is still a parry,
    /// thousandths of a ms.
    pub window_ms: i64,
    /// How long a guard must have been down for a press to raise it fresh,
    /// thousandths of a ms.
    pub rest_ms: i64,
    /// How long a parried attacker is opened per whole unit of its
    /// weapon's guard weight, thousandths of a ms.
    pub open_pm: i64,
    /// What that opening is multiplied by in two hands, thousandths.
    pub open_two_hands_pm: i64,
    /// The shortest opening, thousandths of a ms.
    pub open_min_ms: i64,
    /// The longest opening, thousandths of a ms.
    pub open_max_ms: i64,
    /// What a strike's starting momentum is multiplied by when any of its
    /// posed targets is opened, thousandths.
    pub force_pm: i64,
    /// How far a parried attacker is knocked back, mm (the browser moves
    /// it).
    pub back_mm: i64,
}

impl Knobs {
    /// The values as committed in `r`.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| tuning::value_in(r, key);
        Ok(Knobs {
            window_ms: get("parry.window_ms")?,
            rest_ms: get("parry.rest_ms")?,
            open_pm: get("parry.open_pm")?,
            open_two_hands_pm: get("parry.open_two_hands_pm")?,
            open_min_ms: get("parry.open_min_ms")?,
            open_max_ms: get("parry.open_max_ms")?,
            force_pm: get("parry.force_pm")?,
            back_mm: get("parry.back_mm")?,
        })
    }
}

/// Whole milliseconds from a knob stored in thousandths of a ms (never
/// below 0).
fn whole_ms(thousandths: i64) -> u64 {
    u64::try_from(thousandths.max(0) / 1000).unwrap_or(0)
}

/// Has a guard that went down at `down_ms` rested by `now_ms`: it never
/// went down (`down_ms` 0), or it has been down for `rest_ms`.
pub fn rested(down_ms: u64, now_ms: u64, k: &Knobs) -> bool {
    down_ms == 0 || now_ms.saturating_sub(down_ms) >= whole_ms(k.rest_ms)
}

/// The parry window of `weapon`, the guarding item's row, thousandths of
/// a ms (stage 3D-3): its own `parry_ms` × 1000 when above 0, else the
/// knob `window_ms`.
pub fn window_ms(weapon: &Weapon, k: &Knobs) -> i64 {
    if weapon.parry_ms > 0 {
        i64::from(weapon.parry_ms) * 1000
    } else {
        k.window_ms
    }
}

/// Is the guard `row`, met by a blow at `met_at_ms`, a parry's: `fresh`,
/// raised, raised no later than the meeting and no more than `window_ms`
/// (thousandths of a ms: [`window_ms`] of the guarding item) before it.
pub fn timed(row: &Guard, met_at_ms: u64, window_ms: i64) -> bool {
    row.fresh
        && row.since_ms != 0
        && row.since_ms <= met_at_ms
        && met_at_ms - row.since_ms <= whole_ms(window_ms)
}

/// How long a parried attacker is opened, whole ms: its weapon's guard
/// `weight` (thousandths of momentum, `guard::weight`) × `open_pm`, ×
/// `open_two_hands_pm` in two hands, held between `open_min_ms` and
/// `open_max_ms` (a minimum above the maximum gives the maximum).
pub fn open_ms(weight: i64, hands: u8, k: &Knobs) -> i64 {
    let hands_pm = if hands >= 2 {
        i128::from(k.open_two_hands_pm.max(0))
    } else {
        1000
    };
    let raw = i128::from(weight.max(0)) * i128::from(k.open_pm.max(0)) * hands_pm / 1_000_000_000;
    let min = i128::from(k.open_min_ms.max(0) / 1000);
    let max = i128::from(k.open_max_ms.max(0) / 1000);
    raw.max(min).min(max) as i64
}

/// The parried attacker's `guards` row: opened until the later of what it
/// was and `until_ms`, down (`since_ms` 0), not fresh, its load, its
/// `down_ms` and the rest kept. With no row, a new one: down, no load.
pub fn opened(row: Option<Guard>, until_ms: u64) -> Guard {
    match row {
        Some(g) => Guard {
            since_ms: 0,
            open_until_ms: g.open_until_ms.max(until_ms),
            fresh: false,
            ..g
        },
        None => Guard {
            since_ms: 0,
            load: 0,
            load_at_ms: 0,
            open_until_ms: until_ms,
            down_ms: 0,
            fresh: false,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies;
    use crate::schema::{self, Arena};
    use fold3::schema::Db;

    const T0: u64 = 1_000_000;

    const SEEDED: Knobs = Knobs {
        window_ms: 240_000,
        rest_ms: 300_000,
        open_pm: 1343,
        open_two_hands_pm: 700,
        open_min_ms: 900_000,
        open_max_ms: 1_900_000,
        force_pm: 1500,
        back_mm: 700,
    };

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn fresh(since_ms: u64) -> Guard {
        Guard {
            since_ms,
            load: 0,
            load_at_ms: since_ms,
            open_until_ms: 0,
            down_ms: 0,
            fresh: true,
        }
    }

    #[test]
    fn the_knobs_are_the_seeded_ones() {
        assert_eq!(arena().read(Knobs::read).unwrap(), SEEDED);
    }

    #[test]
    fn a_guard_never_lowered_is_rested() {
        assert!(rested(0, T0, &SEEDED));
        assert!(rested(0, 0, &SEEDED));
    }

    #[test]
    fn a_guard_down_for_the_rest_is_rested_and_one_ms_less_is_not() {
        assert!(rested(T0, T0 + 300, &SEEDED));
        assert!(rested(T0, T0 + 5000, &SEEDED));
        assert!(!rested(T0, T0 + 299, &SEEDED));
        assert!(!rested(T0, T0, &SEEDED));
        // a clock read before the guard went down: not rested
        assert!(!rested(T0, T0 - 10, &SEEDED));
    }

    #[test]
    fn a_fresh_raise_inside_the_window_is_timed() {
        let g = fresh(T0);
        assert!(timed(&g, T0, SEEDED.window_ms));
        assert!(timed(&g, T0 + 240, SEEDED.window_ms));
        assert!(!timed(&g, T0 + 241, SEEDED.window_ms));
        // raised after the meeting: not timed
        assert!(!timed(&g, T0 - 1, SEEDED.window_ms));
    }

    #[test]
    fn a_raise_that_is_not_fresh_is_never_timed() {
        let g = Guard {
            fresh: false,
            ..fresh(T0)
        };
        for at in [T0, T0 + 1, T0 + 150] {
            assert!(!timed(&g, at, SEEDED.window_ms), "{at}");
        }
    }

    #[test]
    fn a_lowered_guard_is_never_timed() {
        let g = Guard {
            since_ms: 0,
            ..fresh(T0)
        };
        for at in [0, 1, T0, T0 + 150] {
            assert!(!timed(&g, at, SEEDED.window_ms), "{at}");
        }
    }

    /// Every weapon in each grip it has, from the seeded arena: its guard
    /// weight (`guard::weight` of its grip's shape row's grams, stage 3D-2)
    /// turned into an opening.
    #[test]
    fn opened_length_follows_the_weapon_and_the_grip() {
        let db = arena();
        let figures: Vec<(String, u8, i64)> = db
            .read(|r| -> fold3::Result<_> {
                let gk = crate::guard::Knobs::read(r)?;
                let k = Knobs::read(r)?;
                let mut out = Vec::new();
                for row in r.weapons.iter() {
                    let (name, base) = row?;
                    if name.ends_with("-1h") || name.ends_with("-2h") {
                        continue;
                    }
                    // worn (the gloves) and the bare fist strike in one
                    // hand, as `strike::apply` counts them
                    let worn = crate::rack::is_worn(&base);
                    let default = if worn {
                        1
                    } else {
                        bodies::default_grip(Some(&base))
                    };
                    for grip in [1u8, 2] {
                        let has = grip == default
                            || (!worn
                                && r.attacks
                                    .get(&(name.clone(), format!("light-{grip}h")))?
                                    .is_some());
                        if !has {
                            continue;
                        }
                        let shape = crate::arms::grip_shape(&name, grip, default);
                        let shape = r.weapons.get(&shape)?.unwrap_or_else(|| base.clone());
                        let weight = crate::guard::weight(crate::arms::weight_in(r, &shape)?, &gk);
                        out.push((name.clone(), grip, open_ms(weight, grip, &k)));
                    }
                }
                Ok(out)
            })
            .unwrap();
        for (name, grip, ms) in &figures {
            println!("{name} in {grip} hand(s): opened {ms} ms");
        }
        let get = |name: &str, grip: u8| {
            figures
                .iter()
                .find(|(n, g, _)| n == name && *g == grip)
                .map(|(_, _, ms)| *ms)
        };
        for (_, _, ms) in &figures {
            assert!((900..=1900).contains(ms), "{figures:?}");
        }
        let mut both = 0;
        for (name, _, _) in &figures {
            if let (Some(one), Some(two)) = (get(name, 1), get(name, 2)) {
                assert!(two < one, "{name}: {figures:?}");
                both += 1;
            }
        }
        assert!(both >= 4, "{figures:?}");
        let one = |n| get(n, 1).unwrap();
        assert!(one("dagger") <= one("broadsword"), "{figures:?}");
        assert!(one("broadsword") <= one("mace"), "{figures:?}");
        assert!(one("mace") <= one("morning-star"), "{figures:?}");
        // the sword in one hand: its weight 1 070 000 × 1365 = 1460 ms
        // (the owner's "half a second" more than the plan's 963)
        assert_eq!(one("broadsword"), 1460);
    }

    #[test]
    fn open_ms_is_held_between_the_knobs() {
        assert_eq!(open_ms(0, 1, &SEEDED), 900);
        assert_eq!(open_ms(10_000_000, 1, &SEEDED), 1900);
        // the sword's guard weight, 1169 g × guard.weight_pm 930, in two
        // hands (stage 3D-2, Task 7)
        assert_eq!(open_ms(1_087_170, 2, &SEEDED), 1022);
        // a minimum above the maximum gives the maximum
        let odd = Knobs {
            open_min_ms: 2_000_000,
            open_max_ms: 1_000_000,
            ..SEEDED
        };
        assert_eq!(open_ms(0, 1, &odd), 1000);
        assert_eq!(open_ms(10_000_000, 1, &odd), 1000);
    }

    #[test]
    fn opening_an_opened_row_keeps_the_later_end_and_the_load() {
        let row = Guard {
            since_ms: T0,
            load: 400_000,
            load_at_ms: T0 + 5,
            open_until_ms: T0 + 2000,
            down_ms: T0 - 700,
            fresh: true,
        };
        let later = opened(Some(row), T0 + 2500);
        assert_eq!(
            later,
            Guard {
                since_ms: 0,
                open_until_ms: T0 + 2500,
                fresh: false,
                ..row
            }
        );
        // an earlier end never shortens it
        let kept = opened(Some(row), T0 + 1000);
        assert_eq!(kept.open_until_ms, T0 + 2000);
        assert_eq!((kept.load, kept.load_at_ms), (400_000, T0 + 5));
        // no row: a new one, down, with no load
        assert_eq!(
            opened(None, T0 + 963),
            Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: 0,
                open_until_ms: T0 + 963,
                down_ms: 0,
                fresh: false,
            }
        );
    }

    /// The row of `name`, as seeded.
    fn weapon(db: &Db<Arena>, name: &str) -> Weapon {
        db.read(|r| r.weapons.get(&name.to_string()))
            .unwrap()
            .unwrap()
    }

    /// Stage 3D-3: the window is the guarding item's own. Stage 3D-3b: the
    /// buckler's 400 ms, at any knob; the round shield, the kite and the
    /// sword have none of their own and take the knob's.
    #[test]
    fn the_window_is_the_items_own() {
        let db = arena();
        assert_eq!(window_ms(&weapon(&db, "buckler"), &SEEDED), 400_000);
        assert_eq!(window_ms(&weapon(&db, "round-shield"), &SEEDED), 240_000);
        assert_eq!(window_ms(&weapon(&db, "kite-shield"), &SEEDED), 240_000);
        assert_eq!(window_ms(&weapon(&db, "broadsword"), &SEEDED), 240_000);
        let k = Knobs {
            window_ms: 100_000,
            ..SEEDED
        };
        assert_eq!(window_ms(&weapon(&db, "buckler"), &k), 400_000);
        assert_eq!(window_ms(&weapon(&db, "round-shield"), &k), 100_000);
        assert_eq!(window_ms(&weapon(&db, "kite-shield"), &k), 100_000);
        assert_eq!(window_ms(&weapon(&db, "broadsword"), &k), 100_000);
    }

    /// Stage 3D-3b: a meeting 300 ms after a fresh press is parried on the
    /// buckler (400 ms, to 400 and not past it) and not on the round
    /// shield or a sword (the knob's 240 ms). (Written when the round
    /// shield had the 400 ms window; restated in the marked commit,
    /// pending the owner's table.)
    #[test]
    fn a_meeting_300_ms_after_the_press_parries_on_the_buckler_and_not_on_the_round_shield_or_a_sword()
     {
        let db = arena();
        let g = fresh(T0);
        let buckler = window_ms(&weapon(&db, "buckler"), &SEEDED);
        let round = window_ms(&weapon(&db, "round-shield"), &SEEDED);
        let sword = window_ms(&weapon(&db, "broadsword"), &SEEDED);
        assert!(timed(&g, T0 + 300, buckler));
        assert!(timed(&g, T0 + 400, buckler));
        assert!(!timed(&g, T0 + 401, buckler));
        assert!(!timed(&g, T0 + 300, round));
        assert!(!timed(&g, T0 + 300, sword));
    }
}
