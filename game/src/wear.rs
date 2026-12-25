//! Items as matter, slice 2a: what a meeting of weapons does to their
//! voxels, and how keen an edge is from what is left of it. Pure.
//!
//! At a meeting each side's voxels at the meeting place are marked by their
//! own material against the force that side felt (thousandths of momentum,
//! the clash's numbers):
//! - below `wear.floor` nothing happens;
//! - a voxel's threshold `T` is its material's `shear_y` when an edge or a
//!   point leads the other side, else its `impact_y`, × `wear.hold_pm`; a
//!   thin voxel (an edge or a point) has `wear.thin_pm` of it; each mark
//!   level lowers it by `wear.step_pm`;
//! - force ≥ `T`: the voxel goes, except a metal face struck blunt that is
//!   not yet pushed in: it is pushed in;
//! - force ≥ `T × wear.mark_pm`: its mark rises a level (1 scuffed, 2
//!   nicked, 3 scored); a mark past 3 takes it;
//! - else nothing.
//!
//! Keenness: a whole edge voxel is as keen as its material (`keen_pm`, steel
//! 1000); a marked one `wear.keen_<level>_pm` of that; a gone one does not
//! cut.

use crate::items::{MATERIALS, PUSHED};
use crate::schema::{ArenaRead, ItemMaterial};
use crate::tuning;

/// The `wear.*` tuning values, as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub floor: i64,
    pub hold_pm: i64,
    pub thin_pm: i64,
    pub mark_pm: i64,
    pub step_pm: i64,
    pub keen_pm: [i64; 3],
    pub through_pm: i64,
    /// Thousandths of a mm.
    pub hold_mm: i64,
    /// Thousandths of mm/s.
    pub debris_mm_s: i64,
    /// Slice 2b: what a meeting with stone puts on a weapon, per mille of
    /// what it brought.
    pub stone_pm: i64,
    /// Weapon damage, slice 4: what snaps a thin blade's row, per mm² of
    /// its voxels' thicknesses squared, and the thickest that snaps.
    pub snap: i64,
    pub snap_fill_mm: i64,
    /// Weapon damage, slice 7: a honed edge's keenness, per mille of forged.
    pub honed_pm: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| tuning::value_in(r, key);
        Ok(Knobs {
            floor: get("wear.floor")?,
            hold_pm: get("wear.hold_pm")?,
            thin_pm: get("wear.thin_pm")?,
            mark_pm: get("wear.mark_pm")?,
            step_pm: get("wear.step_pm")?,
            keen_pm: [get("wear.keen_1_pm")?, get("wear.keen_2_pm")?, get("wear.keen_3_pm")?],
            through_pm: get("wear.through_pm")?,
            hold_mm: get("wear.hold_mm")?,
            debris_mm_s: get("wear.debris_mm_s")?,
            stone_pm: get("wear.stone_pm")?,
            snap: get("wear.snap")?,
            snap_fill_mm: get("wear.snap_fill_mm")?,
            honed_pm: get("wear.honed_pm")?,
        })
    }

    /// The knobs' defaults (tests).
    #[cfg(test)]
    pub fn defaults() -> Knobs {
        let d = |key: &str| tuning::KNOBS.iter().find(|k| k.key == key).unwrap().default;
        Knobs {
            floor: d("wear.floor"),
            hold_pm: d("wear.hold_pm"),
            thin_pm: d("wear.thin_pm"),
            mark_pm: d("wear.mark_pm"),
            step_pm: d("wear.step_pm"),
            keen_pm: [d("wear.keen_1_pm"), d("wear.keen_2_pm"), d("wear.keen_3_pm")],
            through_pm: d("wear.through_pm"),
            hold_mm: d("wear.hold_mm"),
            debris_mm_s: d("wear.debris_mm_s"),
            stone_pm: d("wear.stone_pm"),
            snap: d("wear.snap"),
            snap_fill_mm: d("wear.snap_fill_mm"),
            honed_pm: d("wear.honed_pm"),
        }
    }
}

/// The highest mark level; one more takes the voxel.
pub const MAX_MARK: u8 = 3;

/// What leads the other side of a meeting.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lead {
    /// An edge or a point: it shears.
    Sharp,
    /// Anything else: it strikes.
    Blunt,
}

/// What a meeting does to one voxel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fate {
    Nothing,
    /// Its mark rises to this level.
    Marked(u8),
    /// A metal face pushed in (bent, flattened).
    Pushed,
    /// It goes: a notch, a bite, a cut.
    Gone,
}

/// Whether item material index `material` is a metal.
pub fn metal(material: u8) -> bool {
    MATERIALS.get(usize::from(material)).is_some_and(|m| crate::forge::is_metal(m))
}

/// A voxel's threshold, thousandths of momentum (see the module).
pub fn threshold(m: &ItemMaterial, thin: bool, mark: u8, lead: Lead, k: &Knobs) -> i64 {
    let y = i64::from(match lead {
        Lead::Sharp => m.shear_y,
        Lead::Blunt => m.impact_y,
    })
    .max(0);
    let t = y * k.hold_pm;
    let t = if thin { t * k.thin_pm / 1000 } else { t };
    let lowered = (1000 - k.step_pm * i64::from(mark.min(MAX_MARK))).max(0);
    t * lowered / 1000
}

/// What `force` (thousandths of momentum) does to one voxel of material
/// `m` (metal or not), thin (an edge or a point) or not, a face or not, in
/// `state` with `mark`, `lead` leading the other side.
#[allow(clippy::too_many_arguments)]
pub fn meet(
    force: i64,
    m: &ItemMaterial,
    is_metal: bool,
    thin: bool,
    face: bool,
    state: u8,
    mark: u8,
    lead: Lead,
    k: &Knobs,
) -> Fate {
    if force < k.floor {
        return Fate::Nothing;
    }
    let t = threshold(m, thin, mark, lead, k);
    if force >= t {
        if is_metal && face && lead == Lead::Blunt && state != PUSHED {
            return Fate::Pushed;
        }
        return Fate::Gone;
    }
    if force >= t * k.mark_pm / 1000 {
        return if mark >= MAX_MARK {
            Fate::Gone
        } else {
            Fate::Marked(mark + 1)
        };
    }
    Fate::Nothing
}

/// Items as matter, slice 2b: whether a blunt `force` on a voxel of
/// brittle material `m` (its `shatter_pm` above 0) shatters it across: at
/// `shatter_pm` of its threshold or more.
pub fn shatters(force: i64, m: &ItemMaterial, thin: bool, mark: u8, lead: Lead, k: &Knobs) -> bool {
    m.shatter_pm > 0
        && lead == Lead::Blunt
        && force >= k.floor
        && force >= threshold(m, thin, mark, lead, k) * i64::from(m.shatter_pm) / 1000
}

/// Weapon damage, slice 4: whether a blunt `force` snaps a blade's row
/// across: its metal voxels' thicknesses `fills` (mm; none over
/// `snap_fill_mm`), the worst mark among them `mark`, of a metal `tough_pm`
/// of steel's strength.
pub fn snaps(force: i64, fills: &[i64], tough_pm: i64, mark: u8, lead: Lead, k: &Knobs) -> bool {
    if lead != Lead::Blunt || force < k.floor || k.snap <= 0 || fills.is_empty() {
        return false;
    }
    if fills.iter().any(|&f| f > k.snap_fill_mm || f <= 0) {
        return false;
    }
    let strength = k.snap * fills.iter().map(|f| f * f).sum::<i64>() * tough_pm / 1000;
    let lowered = (1000 - k.step_pm * i64::from(mark.min(MAX_MARK))).max(0);
    force >= strength * lowered / 1000
}

/// How keen an edge voxel of material `m` with `mark` cuts, per mille.
pub fn keen(m: &ItemMaterial, mark: u8, state: u8, k: &Knobs) -> i64 {
    let whole = i64::from(m.keen_pm).max(0);
    match mark {
        // (weapon damage, slice 7: honed past forged)
        0 if state == crate::items::HONED => whole * k.honed_pm / 1000,
        0 => whole,
        n => whole * k.keen_pm[usize::from(n.min(MAX_MARK) - 1)] / 1000,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steel() -> ItemMaterial {
        ItemMaterial {
            density: 7850,
            shear_y: 400,
            shear_f: 600,
            impact_y: 300,
            impact_f: 500,
            absorb_pm: 50,
            keen_pm: 1000,
            shatter_pm: 0,
            point_pm: 1000,
            spread_pm: 850,
        }
    }
    fn wood() -> ItemMaterial {
        ItemMaterial {
            density: 700,
            shear_y: 60,
            shear_f: 95,
            impact_y: 30,
            impact_f: 85,
            absorb_pm: 300,
            keen_pm: 0,
            shatter_pm: 0,
            point_pm: 1000,
            spread_pm: 850,
        }
    }

    #[test]
    fn below_the_floor_nothing_happens() {
        let k = Knobs::defaults();
        assert_eq!(meet(k.floor - 1, &wood(), false, false, false, 0, 3, Lead::Sharp, &k), Fate::Nothing);
    }

    #[test]
    fn an_edge_marks_a_shaft_three_times_and_the_fourth_takes_it() {
        // at the seeded knobs a wooden shaft's voxel asks 960 units of an
        // edge (shear 60 × hold 16); blows at a guard meet at 400 to 800
        let k = Knobs::defaults();
        let mut mark = 0;
        let mut blows = 0;
        loop {
            blows += 1;
            match meet(600_000, &wood(), false, false, false, 0, mark, Lead::Sharp, &k) {
                Fate::Marked(m) => mark = m,
                Fate::Gone => break,
                f => panic!("{f:?}"),
            }
        }
        assert_eq!(blows, 4);
        // a heavier one takes it at once
        assert_eq!(meet(1_000_000, &wood(), false, false, false, 0, 0, Lead::Sharp, &k), Fate::Gone);
        // a heavy blunt blow (a mace's 600 and more) snaps it: wood gives
        // to a blow before an edge
        assert_eq!(meet(600_000, &wood(), false, false, false, 0, 0, Lead::Blunt, &k), Fate::Gone);
    }

    #[test]
    fn edges_nick_before_faces_dent() {
        let k = Knobs::defaults();
        assert!(threshold(&steel(), true, 0, Lead::Blunt, &k) < threshold(&steel(), false, 0, Lead::Blunt, &k));
        // a metal face struck hard is pushed in, then goes
        let f = threshold(&steel(), false, 0, Lead::Blunt, &k);
        assert_eq!(meet(f, &steel(), true, false, true, 0, 0, Lead::Blunt, &k), Fate::Pushed);
        assert_eq!(meet(f, &steel(), true, false, true, PUSHED, 0, Lead::Blunt, &k), Fate::Gone);
    }

    #[test]
    fn whole_steel_is_exactly_keen() {
        let k = Knobs::defaults();
        assert_eq!(keen(&steel(), 0, 0, &k), 1000);
        assert!(keen(&steel(), 1, 0, &k) > keen(&steel(), 2, 0, &k));
        assert!(keen(&steel(), 2, 0, &k) > keen(&steel(), 3, 0, &k));
        assert_eq!(keen(&wood(), 0, 0, &k), 0);
    }

    #[test]
    fn materials_say_what_is_metal() {
        assert!(metal(0) && metal(1));
        assert!(!metal(2) && !metal(3) && !metal(4));
    }

    #[test]
    fn a_thin_blade_snaps_at_one_blunt_blow_and_a_broad_one_does_not() {
        let k = Knobs::defaults();
        let mace_heavy = 990_000;
        assert!(snaps(mace_heavy, &[1], 1000, 0, Lead::Blunt, &k), "an épée");
        assert!(snaps(mace_heavy, &[2], 1000, 0, Lead::Blunt, &k), "a rapier");
        assert!(!snaps(mace_heavy, &[3, 3], 1000, 0, Lead::Blunt, &k), "a broadsword");
        assert!(!snaps(mace_heavy, &[1], 1000, 0, Lead::Sharp, &k), "an edge cuts, it does not bend");
        assert!(!snaps(mace_heavy, &[1, 20], 1000, 0, Lead::Blunt, &k), "a head is no blade");
    }

}
