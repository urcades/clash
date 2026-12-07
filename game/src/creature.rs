//! Creatures (docs/superpowers/specs/2026-12-07-creatures-design.md):
//! a body's kind and form, and the draw that makes a new opponent one.
//!
//! Slice 1a (the woman) lays the make down: `Profile::kind` and
//! `Profile::form`, read with a body's figures as its
//! [`crate::build::Build`] (`build::of`), written with its voxels
//! (`bodies::remake`), copied to its corpse (`respawn`), told to the page
//! in the `kind` frame. Today every body is [`HUMAN`]; the form is
//! `sculpt::MALE` or `sculpt::FEMALE`. The kind rows (matter, vitals,
//! signal, fluid, flags) come with slices 1b to 5, keyed by [`Build::kind`]
//! as the form is.
//!
//! Every lookup takes a body id, never "the clone" (a seam for mobs).

use crate::build::Build;
use crate::schema::ArenaRead;

/// The kinds (design 3.2). Only the human is built in slice 1a.
pub const HUMAN: u8 = 0;

/// What `spawn.pin` asks for: 0 the mix; 1 a man; 2 a woman (the kinds of
/// slices 1b-5 follow: 3 an orc, ...).
pub const PIN_MIX: i64 = 0;
pub const PIN_MAN: i64 = 1;
pub const PIN_WOMAN: i64 = 2;

/// A xorshift step of its own (as `build`'s), so the draw takes nothing
/// from the session's rolls.
fn next(seed: &mut u64) -> u64 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *seed = x;
    x
}

/// A new opponent's make (kind, form) from the spawn's own draw `seed`
/// (`seed ^` a constant of its own: no second `rolls.next_u64()`, so every
/// later strike roll is as before): a human, a woman `spawn.female_pm` of
/// the time, unless `spawn.pin` names one.
pub fn draw(r: &ArenaRead<'_>, seed: u64) -> fold3::Result<(u8, u8)> {
    let pin = crate::tuning::value_in(r, "spawn.pin")? / 1000;
    let female_pm = crate::tuning::value_in(r, "spawn.female_pm")? / 1000;
    Ok((HUMAN, form_of(seed, pin, female_pm)))
}

/// The form of a draw `seed` under `pin` and `female_pm` (pure).
pub fn form_of(seed: u64, pin: i64, female_pm: i64) -> u8 {
    match pin {
        PIN_MAN => crate::sculpt::MALE,
        PIN_WOMAN => crate::sculpt::FEMALE,
        _ => {
            let mut s = (seed ^ 0x4B49_4E44_0000_0001).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
            let roll = (next(&mut s) >> 11) % 1000;
            if (roll as i64) < female_pm.clamp(0, 1000) { crate::sculpt::FEMALE } else { crate::sculpt::MALE }
        }
    }
}

/// `build` made as a new opponent of `seed`'s draw ([`draw`]).
pub fn drawn(r: &ArenaRead<'_>, seed: u64, build: &Build) -> fold3::Result<Build> {
    let (kind, form) = draw(r, seed)?;
    Ok(Build { kind, form, ..*build })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// About half of the drawn are women at the default share; the pin
    /// gives the one it names; the same seed the same make.
    #[test]
    fn the_draw_makes_women_by_the_share_and_the_pin() {
        let women = (0..4000u64).filter(|&s| form_of(s, PIN_MIX, 500) == crate::sculpt::FEMALE).count();
        assert!((1800..2200).contains(&women), "{women}");
        assert!((0..500u64).all(|s| form_of(s, PIN_MIX, 0) == crate::sculpt::MALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_MIX, 1000) == crate::sculpt::FEMALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_MAN, 1000) == crate::sculpt::MALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_WOMAN, 0) == crate::sculpt::FEMALE));
        assert_eq!(form_of(77, PIN_MIX, 500), form_of(77, PIN_MIX, 500));
        let db = crate::schema::memory();
        db.read(|r| {
            assert_eq!(draw(r, 5)?.0, HUMAN);
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }
}
