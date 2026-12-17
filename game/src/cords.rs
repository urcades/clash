//! Cords: tendons and the feeling nerve (the DF gap "no tendons,
//! ligaments or sensory nerves", 2026-12-17).
//!
//! - A tendon (`Tissue::Tendon`) is laid in three places a side
//!   (`voxels::TENDONS`): the wrist's flexors in the lower forearm, the
//!   hamstring behind the knee, the heel cord in the foot. Cut enough of
//!   one (`TENDON_KEEP_PM`, the `tendon_ok` view in `schema`) and that
//!   side's grasp (the wrist) or stand (the knee or heel) fails, though the
//!   limb still moves and nothing comes off: the hand drops what it holds
//!   as a hand with an arrow through it does.
//! - The feeling nerve (`Tissue::Sense`) runs beside each limb's motor
//!   nerve. Cut enough of a part's ([`SENSE_KEEP_PM`]) and that part and
//!   every part below it is numb ([`numb`]): blows there give no pain and
//!   its open wounds no ache. It still moves (the motor nerve is apart).
//!
//! Every body has them, the player's, the clone's and every bot's: the
//! strike is the server's, one code for all. A kind whose fill has no
//! cords (the skeleton, the automaton) is never cut or numb.

use crate::anatomy::PARTS;
use crate::schema::{ArenaRead, BodyId, PartIx, Tissue};

/// A part feels while it keeps at least this much of its spawn feeling
/// nerve, per mille.
pub const SENSE_KEEP_PM: i64 = 500;

/// The parts of `body` that are numb, as bits by `PartIx`: a part whose
/// own feeling nerve is cut (below [`SENSE_KEEP_PM`] of its spawn count),
/// and every part below one (rig children). A part that had none at spawn
/// feels as its rig parent does.
pub fn numb(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<u16> {
    let mut cut = [false; 16];
    for (ix, c) in cut.iter_mut().enumerate() {
        let part = ix as PartIx;
        let spawn = i64::from(r.baseline.get(&(body, part, Tissue::Sense))?.unwrap_or(0));
        if spawn > 0 {
            let left = r.intact.get(&(body, part, Tissue::Sense))?.unwrap_or(0);
            *c = 1000 * left < SENSE_KEEP_PM * spawn;
        }
    }
    Ok(numb_of(cut))
}

/// The parts of `body` whose tendon is cut (`tendon_ok` false), as bits by
/// `PartIx`.
pub fn cut(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<u16> {
    let mut bits = 0u16;
    for row in r.tendon_ok.range((body, 0)..=(body, PartIx::MAX)) {
        let ((_, part), ok) = row?;
        if !ok && (part as u32) < 16 {
            bits |= 1 << part;
        }
    }
    Ok(bits)
}

/// [`numb`]'s bits from each part's own cut: a part is numb when it or
/// any part above it (its rig parents up to the root) is cut.
pub fn numb_of(cut: [bool; 16]) -> u16 {
    let mut bits = 0u16;
    for ix in 0..16 {
        let mut p = Some(ix as PartIx);
        while let Some(q) = p {
            if cut[q as usize] {
                bits |= 1 << ix;
                break;
            }
            p = PARTS[q as usize].rig_parent;
        }
    }
    bits
}

/// Is `part` in `bits` ([`numb`]'s)?
pub fn is_numb(bits: u16, part: PartIx) -> bool {
    (part as u32) < 16 && bits & (1 << part) != 0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{LEFT_FINGERS, LEFT_HAND, LOWER_LEFT_ARM, TORSO, UPPER_LEFT_ARM};

    #[test]
    fn a_cut_numbs_the_part_and_all_below_it() {
        let mut cut = [false; 16];
        cut[LOWER_LEFT_ARM as usize] = true;
        let b = numb_of(cut);
        assert!(is_numb(b, LOWER_LEFT_ARM) && is_numb(b, LEFT_HAND) && is_numb(b, LEFT_FINGERS));
        assert!(!is_numb(b, UPPER_LEFT_ARM) && !is_numb(b, TORSO));
    }
}
