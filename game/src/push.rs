//! (Solid bodies and pushes, slice 2) Every blow pushes: a share of the
//! blow's momentum, along its direction at the contact (its level part's
//! way; a blow come nearly straight down, from the striker's hands to the
//! body), divided by the struck body's mass, is a level speed the body is
//! carried back at. The page moves the body ([`crate::wire::shoves`]); its
//! footing slows it (`push.drag_mm_s2` × the grip, the page's `Move`).
//!
//! - A blow that lands: the momentum entering the body (the blow's own for
//!   the first body it meets), × `push.blow_pm`.
//! - A blow taken on a guard or shield (or any held weapon): all of it when
//!   it stopped there; going on, what the guard took (unguarded, what the
//!   meeting took off the blow), × `push.blow_pm`
//!   (× `push.parry_pm` instead when it parried), along the blow's travel at
//!   the meeting.
//! - A shield's shove (its face, the `shove` variant) has its striker's
//!   weight behind it: its body's mass × `push.behind_mm_s` more momentum.
//!   So has a clicked thrust in two hands (a spear's: the arms and body
//!   keep driving it on); a one-handed stab has none.
//! - Falls and spikes push nothing.

use crate::schema::{ArenaRead, BodyId};

/// The `push.*` knobs, as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub blow_pm: i64,
    pub parry_pm: i64,
    pub behind_mm_s: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let k = |key: &str| crate::tuning::value_in(r, key);
        Ok(Knobs { blow_pm: k("push.blow_pm")?, parry_pm: k("push.parry_pm")?, behind_mm_s: k("push.behind_mm_s")? })
    }
}

/// The level speed (mm/s, [x, z]) `share_pm` thousandths of `units` whole
/// units of momentum give a body of `mass_g` grams, along the level way of
/// `dir` ([x, z], any length). `upk`: units per kN·s
/// ([`crate::force::units_per_kns`]). Nothing for no mass, no momentum or
/// no way.
pub fn speed(units: i64, dir: [f64; 2], mass_g: i64, share_pm: i64, upk: i64) -> [i32; 2] {
    let len = dir[0].hypot(dir[1]);
    if units <= 0 || mass_g <= 0 || share_pm <= 0 || upk <= 0 || len < 1e-9 {
        return [0, 0];
    }
    // units ÷ (upk ÷ 1000) is kg·m/s; ÷ (mass_g ÷ 1000) is m/s; × 1000 mm/s
    let v = units as f64 * share_pm as f64 / 1000.0 * 1e9 / (upk as f64 * mass_g as f64);
    let k = v / len;
    [(dir[0] * k).round() as i32, (dir[1] * k).round() as i32]
}

/// The way a blow pushes ([x, z]): the level part of its travel `travel`
/// ([x, y, z]), or, when that is under a fifth of it (a blow come nearly
/// straight down or up), `fallback` (from the striker's hands to the body).
pub fn way(travel: [f64; 3], fallback: [f64; 2]) -> [f64; 2] {
    let level = travel[0].hypot(travel[2]);
    let all = (level * level + travel[1] * travel[1]).sqrt();
    if all > 1e-9 && level >= all / 5.0 { [travel[0], travel[2]] } else { fallback }
}

/// The momentum (whole units) a body of `mass_g` grams brings stepping in
/// at `mm_s`: the weight behind a shield's shove or a thrust.
pub fn behind_units(mass_g: i64, mm_s: i64, upk: i64) -> i64 {
    let u = i128::from(mass_g.max(0)) * i128::from(mm_s.max(0)) * i128::from(upk.max(0)) / 1_000_000_000;
    i64::try_from(u).unwrap_or(i64::MAX)
}

/// The shoves of one blow, by body: (body, [vx, vz] mm/s), one per body,
/// in the order given, those under 1 mm/s left out. `wants`: (body, whole
/// units, direction, share per mille); a body named twice keeps the
/// bigger.
pub fn shoves(wants: &[(BodyId, i64, [f64; 2], i64)], mass_g: impl Fn(BodyId) -> fold3::Result<i64>, upk: i64) -> fold3::Result<Vec<(BodyId, [i32; 2])>> {
    let mut out: Vec<(BodyId, [i32; 2])> = Vec::new();
    for (body, units, dir, share) in wants {
        let v = speed(*units, *dir, mass_g(*body)?, *share, upk);
        let n = |v: [i32; 2]| i64::from(v[0]).pow(2) + i64::from(v[1]).pow(2);
        if n(v) < 1 {
            continue;
        }
        match out.iter_mut().find(|(b, _)| b == body) {
            Some(had) if n(had.1) < n(v) => had.1 = v,
            Some(_) => {}
            None => out.push((*body, v)),
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const UPK: i64 = 37_699;

    /// The shove's size: momentum × share ÷ mass, along the blow's level
    /// way; plate (more mass) lessens the speed only by its weight.
    #[test]
    fn a_blows_shove_is_its_momentum_over_the_bodys_mass() {
        // the broadsword's heavy (500 units, 13.26 kg·m/s), level, on 75 kg,
        // all of it: 0.177 m/s
        let v = speed(500, [1.0, 0.0], 75_000, 1000, UPK);
        assert_eq!(v, [177, 0]);
        // four times the share, four times the speed
        assert_eq!(speed(500, [1.0, 0.0], 75_000, 4000, UPK), [707, 0]);
        // twice the momentum or half the mass, twice the speed
        assert_eq!(speed(1000, [0.0, -2.0], 75_000, 1000, UPK), [0, -354]);
        assert_eq!(speed(500, [0.0, 1.0], 37_500, 1000, UPK), [0, 354]);
        // a great maul's heavy (1684 units) on a slight body in plate (60 +
        // 25 kg) at the default share: the same as on 85 kg of anything
        assert_eq!(speed(1684, [3.0, 4.0], 85_000, 4000, UPK), [1261, 1682]);
        // nothing for no momentum, mass, share or way
        assert_eq!(speed(0, [1.0, 0.0], 75_000, 1000, UPK), [0, 0]);
        assert_eq!(speed(500, [1.0, 0.0], 0, 1000, UPK), [0, 0]);
        assert_eq!(speed(500, [0.0, 0.0], 75_000, 1000, UPK), [0, 0]);
        // the way: the level part of the travel; nearly straight down, the
        // fallback (hands to body)
        assert_eq!(way([1.0, -1.0, 0.0], [0.0, 1.0]), [1.0, 0.0]);
        assert_eq!(way([0.1, -1.0, 0.0], [0.0, 1.0]), [0.0, 1.0]);
        // a 75 kg body stepping in at 1 m/s: 75 kg·m/s, 2827 units
        assert_eq!(behind_units(75_000, 1000, UPK), 2827);
    }

    #[test]
    fn a_body_named_twice_keeps_the_bigger_shove() {
        let wants = [(2, 500, [1.0, 0.0], 1000), (3, 100, [0.0, 1.0], 1000), (2, 900, [1.0, 0.0], 1000), (4, 0, [1.0, 0.0], 1000)];
        let got = shoves(&wants, |_| Ok(75_000), UPK).unwrap();
        assert_eq!(got, vec![(2, [318, 0]), (3, [0, 35])]);
    }
}
