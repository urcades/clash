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
//!
//! (Slice 4) Balance: each body takes a shove up to its balance standing
//! ([`balance_mm_s`]); a shove past it knocks the body down (the shove
//! frame says so, and the page drops the body: limp, then down). The
//! balance is `balance.base_mm_s` × (mass ÷ the default body's)^`mass_pm`
//! × (muscle ÷ 1000)^`muscle_pm` × the legs (both 1, one `leg_pm`, none
//! 0) × the footing's grip^`footing_pm` × `swing_pm` mid-swing ×
//! `dash_pm` mid-dash (else `step_pm` mid-step) × `low_pm` crouched
//! (exponents and factors per mille). The footing and the busy flags are
//! the page's ([`Poise`], the `poise` line: the server keeps no footing of
//! its own, nor a swing before its strike); the legs, mass and muscle are
//! the server's.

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

/// (Slice 4) What the page says of a body's feet ([`balance_mm_s`]): the
/// grip under them (per mille, the page's `Move.grip`), and what it is
/// busy doing ([`SWING`], [`STEP`], [`DASH`], [`LOW`]). Sure footing and
/// standing still until it says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Poise {
    pub grip_pm: i64,
    pub flags: u8,
}

impl Default for Poise {
    fn default() -> Self {
        Poise { grip_pm: 1000, flags: 0 }
    }
}

/// [`Poise::flags`]: mid-swing (wind-up, hold or the blow), mid-step,
/// mid-dash, crouched.
pub const SWING: u8 = 1;
pub const STEP: u8 = 2;
pub const DASH: u8 = 4;
pub const LOW: u8 = 8;

/// The `balance.*` knobs, as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Balance {
    pub base_mm_s: i64,
    pub mass_pm: i64,
    pub muscle_pm: i64,
    pub leg_pm: i64,
    pub footing_pm: i64,
    pub swing_pm: i64,
    pub step_pm: i64,
    pub dash_pm: i64,
    pub low_pm: i64,
}

impl Balance {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Balance> {
        let k = |key: &str| crate::tuning::value_in(r, key);
        Ok(Balance {
            base_mm_s: k("balance.base_mm_s")?,
            mass_pm: k("balance.mass_pm")?,
            muscle_pm: k("balance.muscle_pm")?,
            leg_pm: k("balance.leg_pm")?,
            footing_pm: k("balance.footing_pm")?,
            swing_pm: k("balance.swing_pm")?,
            step_pm: k("balance.step_pm")?,
            dash_pm: k("balance.dash_pm")?,
            low_pm: k("balance.low_pm")?,
        })
    }
}

/// How big a shove (mm/s) a body of `mass_g` grams (all it carries and
/// wears), `muscle` (per mille) and `legs` standing legs (0..=2) takes on
/// its feet, `poise` as its page last said; `default_g` the default body's
/// weight.
pub fn balance_mm_s(mass_g: i64, default_g: i64, muscle: i64, legs: u8, poise: Poise, k: &Balance) -> i64 {
    let pm = |v: i64| v.max(0) as f64 / 1000.0;
    let mass = if mass_g > 0 && default_g > 0 { (mass_g as f64 / default_g as f64).powf(pm(k.mass_pm)) } else { 1.0 };
    let muscle = (muscle.max(1) as f64 / 1000.0).powf(pm(k.muscle_pm));
    let legs = match legs {
        0 => 0.0,
        1 => pm(k.leg_pm),
        _ => 1.0,
    };
    let footing = (poise.grip_pm.clamp(1, 1000) as f64 / 1000.0).powf(pm(k.footing_pm));
    let f = |flag: u8, by: i64| if poise.flags & flag != 0 { pm(by) } else { 1.0 };
    let busy = f(SWING, k.swing_pm) * if poise.flags & DASH != 0 { pm(k.dash_pm) } else { f(STEP, k.step_pm) } * f(LOW, k.low_pm);
    (k.base_mm_s.max(0) as f64 * mass * muscle * legs * footing * busy).round() as i64
}

/// Whether shove `v` (mm/s) knocks down a body whose balance is
/// `balance_mm_s`: past it.
pub fn knocks(v: [i32; 2], balance_mm_s: i64) -> bool {
    f64::from(v[0]).hypot(f64::from(v[1])) > balance_mm_s as f64
}

/// Body `body`'s balance (mm/s) as committed in `r`, `poise` its page's.
pub fn balance_of(r: &ArenaRead<'_>, body: BodyId, poise: Poise, k: &Balance) -> fold3::Result<i64> {
    let (_, caps) = crate::caps::read(r, body)?;
    let legs = u8::from(caps & (1 << crate::caps::STAND_LEFT) != 0) + u8::from(caps & (1 << crate::caps::STAND_RIGHT) != 0);
    let muscle = crate::build::of(r, body)?.muscle;
    Ok(balance_mm_s(crate::fall::mass_g(r, body)?, crate::build::default_weight_g(), i64::from(muscle), legs, poise, k))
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

    const K: Balance = Balance { base_mm_s: 4200, mass_pm: 500, muscle_pm: 250, leg_pm: 450, footing_pm: 600, swing_pm: 600, step_pm: 850, dash_pm: 400, low_pm: 1300 };

    /// The balance rule: the same shove drops a body off balance (mid-swing,
    /// on ice, on one leg, mid-dash) and not one standing firm; more mass,
    /// muscle or a crouch take more.
    #[test]
    fn the_same_shove_drops_a_body_off_balance_and_not_one_standing_firm() {
        let firm = Poise::default();
        let b = |mass_g, muscle, legs, poise| balance_mm_s(mass_g, 76_705, muscle, legs, poise, &K);
        assert_eq!(b(76_705, 1000, 2, firm), 4200);
        let shove = [3000, -1500]; // 3.35 m/s
        assert!(!knocks(shove, b(76_705, 1000, 2, firm)));
        for (why, legs, poise) in [
            ("mid-swing", 2, Poise { grip_pm: 1000, flags: SWING }),
            ("on ice", 2, Poise { grip_pm: 150, flags: 0 }),
            ("one leg", 1, firm),
            ("mid-dash", 2, Poise { grip_pm: 1000, flags: DASH }),
            ("no legs", 0, firm),
        ] {
            assert!(knocks(shove, b(76_705, 1000, legs, poise)), "{why}");
        }
        // a dash counts, not a step besides; a crouch takes more
        assert_eq!(b(76_705, 1000, 2, Poise { grip_pm: 1000, flags: DASH | STEP }), 1680);
        assert_eq!(b(76_705, 1000, 2, Poise { grip_pm: 1000, flags: LOW }), 5460);
        // heavier and stronger, more; wet ground, less
        assert!(b(103_000, 1000, 2, firm) > 4800);
        assert!(b(76_705, 2000, 2, firm) > 4900);
        assert!(b(76_705, 1000, 2, Poise { grip_pm: 600, flags: 0 }) < 3100);
    }

    #[test]
    fn a_body_named_twice_keeps_the_bigger_shove() {
        let wants = [(2, 500, [1.0, 0.0], 1000), (3, 100, [0.0, 1.0], 1000), (2, 900, [1.0, 0.0], 1000), (4, 0, [1.0, 0.0], 1000)];
        let got = shoves(&wants, |_| Ok(75_000), UPK).unwrap();
        assert_eq!(got, vec![(2, [318, 0]), (3, [0, 35])]);
    }
}
