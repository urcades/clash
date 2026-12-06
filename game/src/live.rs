//! The live weapon (the force model, slice 1): outside a clicked swing a
//! held weapon is always live, and what it meets with real speed it hurts.
//! The browser sends a `live` line (the strike line's shape; see
//! [`crate::wire`]) when its trailing weapon touches the other body fast
//! enough; the server judges the path's own speed here and resolves the
//! blow from it ([`crate::strike::apply_live`]).
//!
//! The figures, from the weapon's parts (each a uniform rod along the
//! weapon, its mass [`crate::arms::part_g`]), about the hand
//! ([`hand_mm`]):
//! - mass `M = Σ m`; balance `d = Σ m (r1 + r2) / 2 / M`;
//! - resistance to turning `I = Σ m (r1² + r1 r2 + r2²) / 3`,
//!
//! `r1`, `r2` a part's ends from the hand. The arm's push is
//! [`ARM_PUSH_NMM`] (× [`TWO_HANDS`] with two hands on it); the fastest the
//! weapon can be turned is `ω_max = √(2 (push + M g |d|) / I × π)` (the
//! whole push, and gravity, over half a turn), and the browser's trailing
//! weapon never goes faster (game/client/live.js holds it to the same).
//!
//! A live blow is judged at the weapon's head (the middle of its last
//! zone, [`head_mm`]), `r` from the hand: over each step of the path its
//! velocity `v` (relative to the body met: the browser sends the path
//! moved with that body), `v_ax` of it along the weapon toward the tip and
//! `v_perp` across it; the starting momentum is the most of
//! `((M + BODY_SHARE_G) × max(v_ax, 0) + min(M, I / r²) × v_perp)` in
//! units ([`units_per_kns`]) over the steps (a turning weapon presents
//! `I / r²` at `r`: a hammer's head nearly all its mass, a blade's middle
//! less).
//!
//! These constants are plain code in this slice, not tuning knobs.

use crate::schema::{Contact, Weapon};
use crate::strike::Sample;

/// The arm's push on a held weapon, newton-millimetres, one hand.
pub const ARM_PUSH_NMM: i64 = 40_000;
/// Two hands on a weapon push this many times as hard as one.
pub const TWO_HANDS: i64 = 2;
/// Momentum units per kg·m/s, thousandths: the game's one conversion
/// ([`crate::force::units_per_kns`], 37 699: the broadsword's keyed heavy
/// slash by the swung model is its stored 500). Slice 1 had 42.
pub fn units_per_kns() -> i64 {
    crate::force::units_per_kns()
}
/// What of the body is behind a weapon driven along its own length (a
/// braced spear, a walked-in point), grams.
pub const BODY_SHARE_G: i64 = 2000;
/// Below this speed at the weapon's head (mm/s) a contact is a brush and
/// is refused.
pub const MIN_SPEED_MM_S: i64 = 600;
/// A live contact of one attacker on one body waits this long after its
/// last (ms).
pub const REPEAT_MS: u64 = 250;
/// The most both bodies' own motion may add to a weapon's speed (mm/s:
/// two dashes closing, each at the browser's dash speed, [`DASH_MM_S`],
/// at its quickest under the lightest burden, [`DASH_MOST_PM`]: the force
/// model, slice 4; 25 000 before it).
pub const BODIES_MM_S: i64 = 2 * DASH_MM_S * DASH_MOST_PM / 1000;
/// The browser's dash speed unburdened, mm/s (movement.js `BOOST_SPEED`,
/// 12.5 blocks a second, a block a metre).
pub const DASH_MM_S: i64 = 12_500;
/// The quickest a burden lets a dash go, per mille of [`DASH_MM_S`]
/// (movement.js `BURDEN.dash.most`, carrying nothing).
pub const DASH_MOST_PM: i64 = 1500;
/// The slack on the claimed speed's bound (per mille): frame timing.
pub const SLACK_PM: i64 = 1250;
/// The attack a live line names, and its strikes rows keep.
pub const ATTACK: &str = "live";
/// The variants a live line may name: what leads the blow.
pub const VARIANTS: [&str; 3] = ["edge", "point", "blunt"];

const G: f64 = 9.81;

/// Where the hand is along `weapon`, mm from its base: a spear's (its last
/// zone a pointed piercing one) the base itself, the rear hand; any other
/// weapon's `grip_mm` behind it (as the browser's `Attack.blade` has it).
pub fn hand_mm(weapon: &Weapon) -> i32 {
    match weapon.zones.last() {
        Some(z) if z.pointed && z.contact == Contact::Piercing => 0,
        _ => -weapon.grip_mm,
    }
}

/// The struck point: the middle of the weapon's last zone, mm from its
/// base (half its length with no zone).
pub fn head_mm(weapon: &Weapon) -> i32 {
    weapon
        .zones
        .last()
        .map_or(weapon.length_mm / 2, |z| (z.from_mm + z.to_mm) / 2)
}

/// A weapon's figures about its hand.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Figures {
    /// kg.
    pub mass: f64,
    /// The balance point from the hand, m (toward the tip +).
    pub balance: f64,
    /// Resistance to turning about the hand, kg·m².
    pub turn: f64,
    /// The head from the hand, m.
    pub head: f64,
    /// The tip from the hand, m.
    pub reach: f64,
    /// The base from the hand, m.
    pub base: f64,
}

/// `weapon`'s figures, each part weighed at `density(material)` (kg/m³;
/// a material with none weighs nothing), or `None` when it is not live: a
/// shield, a soft zone (the fists), no parts or no mass.
pub fn figures(weapon: &Weapon, density: &impl Fn(&str) -> Option<i32>) -> Option<Figures> {
    if weapon.plate.is_some() || weapon.zones.iter().any(|z| z.soft) || weapon.parts.is_empty() {
        return None;
    }
    let h = f64::from(hand_mm(weapon));
    let (mut mass, mut first, mut turn) = (0.0, 0.0, 0.0);
    for p in &weapon.parts {
        let Some(d) = density(&p.material) else {
            continue;
        };
        let g = crate::arms::part_g(p, d);
        if g <= 0 {
            continue;
        }
        let m = g as f64 / 1000.0;
        let (r1, r2) = ((f64::from(p.from_mm) - h) / 1000.0, (f64::from(p.to_mm) - h) / 1000.0);
        mass += m;
        first += m * (r1 + r2) / 2.0;
        turn += m * (r1 * r1 + r1 * r2 + r2 * r2) / 3.0;
    }
    if mass <= 0.0 || turn <= 0.0 {
        return None;
    }
    Some(Figures {
        mass,
        balance: first / mass,
        turn,
        head: (f64::from(head_mm(weapon)) - h) / 1000.0,
        reach: (f64::from(weapon.length_mm) - h) / 1000.0,
        base: -h / 1000.0,
    })
}

/// The arm's push on a weapon held in `grip` hands, N·m, at full strength.
pub fn push(grip: u8) -> f64 {
    let hands = if grip >= 2 { TWO_HANDS } else { 1 };
    (ARM_PUSH_NMM * hands) as f64 / 1000.0
}

/// What a body brings to its live weapon (stats and builds): its arm's
/// push per mille of the default's (the muscle figure), the share of its
/// weight behind a weapon driven along its length (g; [`BODY_SHARE_G`]
/// × weight ÷ the default's), and how fast its feet carry it, per mille
/// (the speed figure × the legs' drive; the bodies' share of the bound,
/// [`BODIES_MM_S`], grows with the quicker of the two, never shrinks).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Might {
    pub push_pm: i64,
    pub share_g: i64,
    pub pace_pm: i64,
}

impl Might {
    /// The default body's: exactly the constants above.
    pub const DEFAULT: Might = Might {
        push_pm: 1000,
        share_g: BODY_SHARE_G,
        pace_pm: 1000,
    };

    /// A body of `build` weighing `weight_g`.
    pub fn of(build: &crate::build::Build, weight_g: i64) -> Might {
        Might {
            push_pm: build.push_pm(),
            share_g: crate::build::share_g(BODY_SHARE_G, weight_g),
            pace_pm: i64::from(build.speed) * build.drive_pm() / 1000,
        }
    }

    /// [`push`] by this body's arm.
    pub fn push(&self, grip: u8) -> f64 {
        if self.push_pm == 1000 {
            return push(grip);
        }
        push(grip) * self.push_pm as f64 / 1000.0
    }

    /// [`BODIES_MM_S`] for this body, m/s.
    fn bodies(&self) -> f64 {
        let k = self.pace_pm.max(1000);
        (BODIES_MM_S * k / 1000) as f64 / 1000.0
    }
}

/// The fastest the weapon can be turned with push `tau` (N·m), rad/s.
pub fn whirl(f: &Figures, tau: f64) -> f64 {
    (2.0 * (tau + f.mass * G * f.balance.abs()) / f.turn * std::f64::consts::PI).sqrt()
}

/// The momentum (kg·m/s) of a blow at `r` m from the hand moving at `v`
/// (m/s) with the weapon's axis `axis` (unit, toward the tip).
pub fn momentum(f: &Figures, r: f64, v: [f64; 3], axis: [f64; 3]) -> f64 {
    momentum_with(f, r, v, axis, BODY_SHARE_G)
}

/// [`momentum`] with `share_g` of the body behind a weapon driven along
/// its length (a body's [`Might::share_g`]).
pub fn momentum_with(f: &Figures, r: f64, v: [f64; 3], axis: [f64; 3], share_g: i64) -> f64 {
    let ax = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    let perp = ((v[0] - ax * axis[0]).powi(2)
        + (v[1] - ax * axis[1]).powi(2)
        + (v[2] - ax * axis[2]).powi(2))
    .sqrt();
    let rr = r.abs().max(1e-3);
    let shown = f.mass.min(f.turn / (rr * rr));
    (f.mass + share_g as f64 / 1000.0) * ax.max(0.0) + shown * perp
}

/// What [`judge`] found: the starting momentum, thousandths of a unit,
/// and the fastest the head went, mm/s.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Judged {
    pub momentum_pm: i64,
    pub head_mm_s: i64,
}

/// A live path's blow: `path` over `span_ms` (ms, ≥ 1), the weapon of
/// `length_mm` with figures `f`, held in `grip` hands. Refused when a
/// point of it (base, head, tip) moves faster than the weapon could
/// (`ω_max × r` at full strength, plus [`BODIES_MM_S`], with
/// [`SLACK_PM`]), or its head never reaches [`MIN_SPEED_MM_S`]. The
/// momentum is the most the head carries over any step (see the module).
pub fn judge(path: &[Sample], span_ms: i32, length_mm: i32, f: &Figures, grip: u8) -> Result<Judged, String> {
    judge_as(path, span_ms, length_mm, f, grip, &Might::DEFAULT)
}

/// [`judge`] for a body of `might`: its push bounds the speed, its share
/// stands behind a thrust. Exactly [`judge`] for [`Might::DEFAULT`].
pub fn judge_as(
    path: &[Sample],
    span_ms: i32,
    length_mm: i32,
    f: &Figures,
    grip: u8,
    might: &Might,
) -> Result<Judged, String> {
    judge_fast(path, span_ms, length_mm, f, grip, might, i64::MAX)
}

/// [`judge_as`] with the speed factor (the bow's design, section 4): each
/// step's momentum × its head's speed ÷ `fast_mm_s` when that speed is
/// above it ([`crate::shot::fast_pm`]). `i64::MAX`: no factor, exactly
/// [`judge_as`].
pub fn judge_fast(
    path: &[Sample],
    span_ms: i32,
    length_mm: i32,
    f: &Figures,
    grip: u8,
    might: &Might,
    fast_mm_s: i64,
) -> Result<Judged, String> {
    if path.len() < 2 {
        return Err("a live path has at least 2 samples".into());
    }
    let dt = f64::from(span_ms.max(1)) / 1000.0 / (path.len() - 1) as f64;
    // (the head's place along the samples, base 0 to tip 1: its distance
    // from the base, which is `f.base` ahead of the hand)
    let k = if length_mm > 0 {
        (f.head - f.base) / (f64::from(length_mm) / 1000.0)
    } else {
        1.0
    };
    let at = |s: &Sample, k: f64| -> [f64; 3] {
        std::array::from_fn(|i| {
            f64::from(s.base[i]) + (f64::from(s.tip[i]) - f64::from(s.base[i])) * k
        })
    };
    let most = whirl(f, might.push(grip));
    let bodies = might.bodies();
    let slack = SLACK_PM as f64 / 1000.0;
    let (mut best, mut fastest) = (0.0f64, 0.0f64);
    for w in path.windows(2) {
        let (a, b) = (&w[0], &w[1]);
        // each end's and the head's speed (m/s), against its bound
        for (frac, r) in [(0.0, f.base), (k, f.head), (1.0, f.reach)] {
            let (p, q) = (at(a, frac), at(b, frac));
            let v = ((q[0] - p[0]).powi(2) + (q[1] - p[1]).powi(2) + (q[2] - p[2]).powi(2)).sqrt()
                / 1000.0
                / dt;
            if v > (most * r.abs() + bodies) * slack {
                return Err(format!(
                    "the weapon cannot move that fast: {} mm/s, at most {} mm/s",
                    (v * 1000.0) as i64,
                    ((most * r.abs() + bodies) * 1000.0) as i64
                ));
            }
        }
        let (p, q) = (at(a, k), at(b, k));
        let v: [f64; 3] = std::array::from_fn(|i| (q[i] - p[i]) / 1000.0 / dt);
        let speed = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        fastest = fastest.max(speed);
        let d: [f64; 3] = std::array::from_fn(|i| f64::from(a.tip[i]) - f64::from(a.base[i]));
        let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        if l > 0.0 {
            let p = momentum_with(f, f.head, v, [d[0] / l, d[1] / l, d[2] / l], might.share_g);
            let factor = crate::shot::fast_pm((speed * 1000.0) as i64, fast_mm_s);
            best = best.max(if factor == 1000 { p } else { p * factor as f64 / 1000.0 });
        }
    }
    let head_mm_s = (fastest * 1000.0) as i64;
    if head_mm_s < MIN_SPEED_MM_S {
        return Err(format!("too slow to hurt: {head_mm_s} mm/s"));
    }
    Ok(Judged {
        momentum_pm: (best * units_per_kns() as f64).round() as i64,
        head_mm_s,
    })
}

/// The force model, slice 3: a met weapon's claimed own motion (its
/// solid's base at `base_mm_s`, its tip at `tip_mm_s`, mm/s), held to what
/// its holder could turn it at ([`judge`]'s bound: `ω_max × r` at full
/// strength with `grip` hands, plus [`BODIES_MM_S`], with [`SLACK_PM`]),
/// the base `f.base` from the hand and the tip `f.reach`. Refused as the
/// striking weapon's own path is.
pub fn bound_met(f: &Figures, grip: u8, base_mm_s: [i32; 3], tip_mm_s: [i32; 3]) -> Result<(), String> {
    bound_met_as(f, grip, base_mm_s, tip_mm_s, &Might::DEFAULT)
}

/// [`bound_met`] for a holder of `might`.
pub fn bound_met_as(
    f: &Figures,
    grip: u8,
    base_mm_s: [i32; 3],
    tip_mm_s: [i32; 3],
    might: &Might,
) -> Result<(), String> {
    let most = whirl(f, might.push(grip));
    let bodies = might.bodies();
    let slack = SLACK_PM as f64 / 1000.0;
    for (v, r) in [(base_mm_s, f.base), (tip_mm_s, f.reach)] {
        let speed = v.iter().map(|&c| f64::from(c).powi(2)).sum::<f64>().sqrt() / 1000.0;
        if speed > (most * r.abs() + bodies) * slack {
            return Err(format!(
                "the met weapon cannot move that fast: {} mm/s, at most {} mm/s",
                (speed * 1000.0) as i64,
                ((most * r.abs() + bodies) * 1000.0) as i64
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_met_weapons_impossible_speed_is_refused() {
        let katana = figs("katana");
        // turned at 20 rad/s: tip 0.8 m out at about 16 m/s; fair
        assert!(bound_met(&katana, 1, [0, 0, 2000], [0, 0, 16_000]).is_ok());
        // its tip at 120 m/s: no arm turns it so fast
        let e = bound_met(&katana, 1, [0, 0, 0], [120_000, 0, 0]).unwrap_err();
        assert!(e.contains("met weapon cannot move that fast"), "{e}");
        let hammer = figs("sledgehammer");
        // (slice 4: the bodies' share is two of the quickest dashes, 37.5
        // m/s, so 80 m/s, not 60, is past it)
        assert!(bound_met(&hammer, 2, [0; 3], [80_000, 0, 0]).is_err());
    }

    fn densities(m: &str) -> Option<i32> {
        match m {
            "steel" => Some(7850),
            "iron" => Some(7700),
            "wood" => Some(700),
            _ => None,
        }
    }

    /// The seed's rows, as `arms` makes them.
    fn row(id: &str) -> Weapon {
        crate::arms::seed_weapon(id).unwrap_or_else(|| panic!("no {id}"))
    }

    fn figs(id: &str) -> Figures {
        figures(&row(id), &densities).expect("live")
    }

    #[test]
    fn the_figures_come_from_the_parts() {
        let sword = figs("broadsword");
        assert!((sword.mass - 1.169).abs() < 0.002, "{sword:?}");
        assert!((sword.balance - 0.405).abs() < 0.002, "{sword:?}");
        assert!((sword.turn - 0.318).abs() < 0.002, "{sword:?}");
        let katana = figs("katana");
        let hammer = figs("sledgehammer");
        let spear = figs("spear");
        // the sledgehammer far harder to turn than the katana
        assert!(hammer.turn > 10.0 * katana.turn, "{hammer:?} {katana:?}");
        assert!(hammer.mass > 3.0 * katana.mass);
        // the spear's hand is its base: 800 mm of butt behind it
        assert_eq!(hand_mm(&row("spear")), 0);
        assert!((spear.base - 0.0).abs() < 1e-9 && (spear.reach - 1.6).abs() < 1e-9);
        assert_eq!(hand_mm(&row("broadsword")), -120);
        // the fists and the shields are not live
        assert!(figures(&row("fist"), &densities).is_none());
        assert!(figures(&row("round-shield"), &densities).is_none());
    }

    #[test]
    fn two_hands_push_harder() {
        assert_eq!(push(2), 2.0 * push(1));
        let hammer = figs("sledgehammer");
        assert!(whirl(&hammer, push(2)) > whirl(&hammer, push(1)));
        assert!(whirl(&figs("katana"), push(1)) > 2.0 * whirl(&hammer, push(2)));
    }

    /// A straight path: the weapon along +z from `base`, moved by `step`
    /// (mm) each of `n − 1` steps over `span_ms`.
    fn moved(base: [f32; 3], length: f32, step: [f32; 3], n: usize) -> Vec<Sample> {
        (0..n)
            .map(|i| {
                let b = [
                    base[0] + step[0] * i as f32,
                    base[1] + step[1] * i as f32,
                    base[2] + step[2] * i as f32,
                ];
                Sample {
                    base: b,
                    tip: [b[0], b[1], b[2] + length],
                }
            })
            .collect()
    }

    #[test]
    fn momentum_is_mass_by_real_speed() {
        let spear = figs("spear");
        let s = row("spear");
        // still: nothing, refused as a brush
        let still = moved([0.0, 1200.0, 0.0], 1600.0, [0.0; 3], 3);
        assert!(judge(&still, 32, 1600, &spear, 2).unwrap_err().contains("too slow"));
        // walked in along its length at 1.4 m/s: (M + the body's share) × v
        let walked = moved([0.0, 1200.0, 0.0], 1600.0, [0.0, 0.0, 22.4], 3);
        let j = judge(&walked, 32, s.length_mm, &spear, 2).unwrap();
        let want = (spear.mass + 2.0) * 1.4 * units_per_kns() as f64;
        assert!((j.momentum_pm as f64 - want).abs() < 2000.0, "{j:?} {want}");
        assert_eq!(j.head_mm_s, 1400);
        // the calibration (slice 2, `force::units_per_kns`): the
        // broadsword's head straight across at 13.56 m/s (its keyed heavy
        // slash by the swung model, 13.27 kg·m/s) gives near 500 units
        let sword = figs("broadsword");
        let across = moved([0.0, 1200.0, 0.0], 900.0, [216.96, 0.0, 0.0], 2);
        let j = judge(&across, 16, 900, &sword, 1).unwrap();
        assert!((495_000..=505_000).contains(&j.momentum_pm), "{j:?}");
    }

    #[test]
    fn an_impossible_speed_is_refused() {
        let katana = figs("katana");
        // the katana's tip at 120 m/s: no arm turns it so fast
        let flung = moved([0.0, 1200.0, 0.0], 700.0, [1920.0, 0.0, 0.0], 2);
        assert!(judge(&flung, 16, 700, &katana, 1).unwrap_err().contains("cannot move that fast"));
        // the sledgehammer's head at 60 m/s across (two hands): too fast;
        // at 8 m/s it may be
        let hammer = figs("sledgehammer");
        let fast = moved([0.0, 1200.0, 0.0], 880.0, [960.0, 0.0, 0.0], 2);
        assert!(judge(&fast, 16, 880, &hammer, 2).is_err());
        let fair = moved([0.0, 1200.0, 0.0], 880.0, [128.0, 0.0, 0.0], 2);
        assert!(judge(&fair, 16, 880, &hammer, 2).is_ok());
    }

    /// Slice 1b: the browser's weapon follows the view up and down, so a
    /// live path may sweep down or up. The bound is on each point's speed
    /// whichever way it goes, by the same strength and inertia, gravity
    /// counted in (`whirl`'s `M g |d|`: the most it can add over the half
    /// turn, a fall's), so it covers a downward sweep and is no looser for
    /// an upward one; a sweep down cuts as one across does.
    #[test]
    fn a_sweep_up_or_down_is_bounded_and_judged_as_one_across() {
        let hammer = figs("sledgehammer");
        let sword = figs("broadsword");
        // gravity is in the bound: more than the push alone would give
        let push_only = (2.0 * push(2) / hammer.turn * std::f64::consts::PI).sqrt();
        assert!(whirl(&hammer, push(2)) > push_only * 1.05, "{} {push_only}", whirl(&hammer, push(2)));
        // the weapon turned about its hand (at the origin) by `turn` rad
        // a 16 ms frame, from level, in the upright plane (`up`) or the
        // level one
        let swept = |f: &Figures, turn: f64, up: bool| -> Vec<Sample> {
            (0..2)
                .map(|i| {
                    let a = turn * f64::from(i);
                    let d = if up { [0.0, a.sin(), a.cos()] } else { [a.sin(), 0.0, a.cos()] };
                    let at = |r: f64| -> [f32; 3] { std::array::from_fn(|k| (d[k] * r * 1000.0) as f32) };
                    Sample { base: at(f.base), tip: at(f.reach) }
                })
                .collect()
        };
        for (id, f, len, grip) in [("sledgehammer", hammer, 880, 2u8), ("broadsword", sword, 900, 1)] {
            // the turn a frame that puts the tip at its bound
            let most = (whirl(&f, push(grip)) * f.reach + BODIES_MM_S as f64 / 1000.0) * SLACK_PM as f64 / 1000.0;
            let turn = most * 0.016 / f.reach;
            for dir in [-1.0, 1.0] {
                let v = judge(&swept(&f, dir * turn * 0.9, true), 16, len, &f, grip);
                let v = v.unwrap_or_else(|e| panic!("{id} {dir}: {e}"));
                let h = judge(&swept(&f, dir * turn * 0.9, false), 16, len, &f, grip).unwrap();
                assert_eq!(v, h, "{id} {dir}");
                assert!(
                    judge(&swept(&f, dir * turn * 1.1, true), 16, len, &f, grip)
                        .unwrap_err()
                        .contains("cannot move that fast"),
                    "{id} {dir}"
                );
            }
        }
        // the head is judged where it is (its middle, `f.head` from the
        // hand; slice 1 read it `2 f.base` too far out, past the tip of a
        // hammer): turned at 10 rad/s, the head goes 10 × f.head m/s
        for (f, len, grip) in [(hammer, 880, 2u8), (sword, 900, 1)] {
            let j = judge(&swept(&f, 0.16, true), 16, len, &f, grip).unwrap();
            let want = 2.0 * (0.08f64).sin() / 0.016 * f.head * 1000.0;
            assert!((j.head_mm_s as f64 - want).abs() < 10.0, "{j:?} {want}");
        }
        // a sword brought down across a body at 6 m/s at its head cuts
        let down = moved([0.0, 1200.0, 0.0], 900.0, [0.0, -96.0, 0.0], 2);
        let j = judge(&down, 16, 900, &sword, 1).unwrap();
        assert!(j.momentum_pm > 20_000, "{j:?}");
    }

    /// Slice 4: the bodies' share of the bound allows two of the quickest
    /// dashes closing, the figures movement.js holds.
    #[test]
    fn the_bodies_bound_is_two_of_the_quickest_dashes() {
        assert_eq!(BODIES_MM_S, 37_500);
        let js = include_str!("../client/movement.js");
        assert!(js.contains("BOOST_SPEED: 12.5,"), "movement.js's BOOST_SPEED");
        assert!(js.contains("dash: Object.freeze({ power: 0.6, least: 0.55, most: 1.5 })"), "movement.js's BURDEN.dash");
    }
}
