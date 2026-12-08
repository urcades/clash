//! The flail's blows (the flail, slice 3:
//! `docs/superpowers/specs/2026-12-08-flail-design.md`, sections 6 and 7).
//! The browser steps the chain and claims the head's blows; the server
//! rebuilds what it claims and judges it here.
//!
//! Two lines, the strike line's shape with the chain's figures woven in
//! ([`crate::wire`]): `fstrike` (a swung, spun or let-go flail's head) and
//! `flive` (a carried flail's head swinging into a body). Each sample
//! carries the haft's base and tip as a strike line's does, then the
//! head's centre and the chain's points, from its fixing on the haft to
//! the head's eye (`links` + 1 points), all world mm, relative to the body
//! met as a live line's are.
//!
//! The judge ([`judge`]):
//! - every chain point is no more than a link's length (× [`SLACK_PM`],
//!   + `flail.slack_mm`) from the next (a chain does not stretch), its
//!   first within `flail.slack_mm` of the haft, and the head's centre its
//!   eye's distance from its last point (± `flail.slack_mm`): the head is
//!   at the chain's end;
//! - the head's speed over every step is no more than the arm can whirl
//!   the whole flail at its reach: `r × ω_max`, `r` the head's centre
//!   from the hand at full stretch (haft, chain, eye), `ω_max` the live
//!   weapon's rule ([`crate::live::whirl`]) for haft, chain and head about
//!   the hand at the body's full push, plus the bodies' own share, with
//!   [`SLACK_PM`] (the live weapon's bound, one joint further out). The
//!   spin's time is not counted: the bound is what an endless spin tends
//!   to (`Flail.most` in the browser), so a click's lagging head, which
//!   gains no less, is held to it too;
//! - the blow is the head's mass × its speed at the meeting (the path's
//!   last step, relative to the body met), × the speed factor past
//!   `force.fast_mm_s` ([`crate::shot::fast_pm`]), as the live weapon's;
//!   under [`crate::live::MIN_SPEED_MM_S`], no blow (so a resting head
//!   never strikes its wielder). The chain carries nothing: a chain cannot
//!   push.
//!
//! What it meets it meets as the head: a ball of its radius
//! ([`crate::lab::Flail::radius_mm`]), a [`HEAD_MM`] segment along the
//! chain through its centre swollen by it ([`head_path`], [`head_row`]),
//! with the mace's head's zone (blunt) or, spiked, the morning star's (its
//! spikes go in), weighing the head's weight.

use crate::live::{Figures, Might};
use crate::schema::{Part, Weapon, Zone};
use crate::strike::Sample;

/// The attack a flail line names, and its `strikes` rows keep.
pub const ATTACK: &str = "flail";
/// The variant it names: a ball leads (spikes are its zone's).
pub const VARIANT: &str = "blunt";
/// The head's segment's length (mm): short, so the head is all but a ball
/// of its radius about its centre.
pub const HEAD_MM: i32 = 10;
/// The most chain points a line carries (the lab's most links, 24, + 1).
pub const MAX_POINTS: usize = 25;
/// The slack on the claimed speed's bound (per mille), and on a link's
/// length: the live weapon's ([`crate::live::SLACK_PM`]).
pub const SLACK_PM: i64 = crate::live::SLACK_PM;
/// The knob holding the chain's and the head's places to slack, mm × 1000.
pub const SLACK_KNOB: &str = "flail.slack_mm";

/// What a flail line claims beside the haft's path: per sample, the head's
/// centre and the chain's points (fixing first, the head's eye last), world
/// mm.
#[derive(Clone, Debug, PartialEq)]
pub struct Claim {
    pub heads: Vec<[f32; 3]>,
    pub chains: Vec<Vec<[f32; 3]>>,
}

/// A flail's chain and head as the judge needs them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spec {
    /// The head's weight, g.
    pub head_g: i64,
    pub links: i32,
    /// Each link's weight, g.
    pub link_g: i32,
    pub length_mm: i32,
    /// The head's eye (where the chain holds it) from its centre, mm.
    pub eye_mm: f64,
    pub radius_mm: i32,
}

impl Spec {
    /// A lab weapon's head and chain.
    pub fn of(f: &crate::lab::Flail) -> Spec {
        let to = f.chain.to.map(f64::from);
        Spec {
            head_g: f.head_g,
            links: f.chain.links,
            link_g: f.chain.link_g,
            length_mm: f.chain.length_mm,
            eye_mm: (to[0] * to[0] + to[1] * to[1] + to[2] * to[2]).sqrt() * f64::from(crate::lab::VOXEL_MM),
            radius_mm: f.radius_mm,
        }
    }

    /// The head's centre from the hand at full stretch, m: the haft's tip
    /// (`haft.reach`, where the chain is fixed), the chain, the eye.
    pub fn reach(&self, haft: &Figures) -> f64 {
        haft.reach.max(0.0) + f64::from(self.length_mm) / 1000.0 + self.eye_mm / 1000.0
    }

    /// The whole flail about the hand at full stretch (the browser's
    /// `Flail.figures`' `whole`): the haft's figures, the chain's links at
    /// its middle, the head at [`Spec::reach`].
    pub fn whole(&self, haft: &Figures) -> Figures {
        let head = self.head_g as f64 / 1000.0;
        let chain = f64::from(self.links) * f64::from(self.link_g) / 1000.0;
        let anchor = haft.reach.max(0.0);
        let reach = self.reach(haft);
        let mid = anchor + f64::from(self.length_mm) / 2000.0;
        let mass = haft.mass + head + chain;
        let first = haft.balance * haft.mass + chain * mid + head * reach;
        Figures {
            mass,
            balance: first / mass,
            turn: haft.turn + chain * mid * mid + head * reach * reach,
            head: reach,
            reach,
            base: haft.base,
        }
    }

    /// The fastest the head can go, m/s, with push `tau` (N·m): the whole
    /// flail whirled at its reach ([`crate::live::whirl`]).
    pub fn most(&self, haft: &Figures, tau: f64) -> f64 {
        crate::live::whirl(&self.whole(haft), tau) * self.reach(haft)
    }
}

/// The head's path as the blow meets with it: per sample, a [`HEAD_MM`]
/// segment through its centre along the chain's last link (eye to centre;
/// straight down with none).
pub fn head_path(claim: &Claim) -> Vec<Sample> {
    claim
        .heads
        .iter()
        .zip(&claim.chains)
        .map(|(c, chain)| {
            let eye = chain.last().copied().unwrap_or(*c);
            let d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
            let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
            let u = if l > 1e-3 { [d[0] / l, d[1] / l, d[2] / l] } else { [0.0, -1.0, 0.0] };
            let h = HEAD_MM as f32 / 2.0;
            Sample {
                base: [c[0] - u[0] * h, c[1] - u[1] * h, c[2] - u[2] * h],
                tip: [c[0] + u[0] * h, c[1] + u[1] * h, c[2] + u[2] * h],
            }
        })
        .collect()
}

/// The head as a weapon row: [`HEAD_MM`] long, held at its base, one zone
/// (`zone`'s contact, area, spikes and piercing, the head's radius its
/// half thickness), one part of `material` at `density` (kg/m³) weighing
/// the head's weight.
pub fn head_row(spec: &Spec, zone: &Zone, material: &str, density: i32) -> Weapon {
    let mm3 = if density > 0 { spec.head_g as f64 * 1_000_000.0 / f64::from(density) } else { 0.0 };
    let side = (mm3 / f64::from(HEAD_MM)).sqrt().round().max(1.0) as i32;
    Weapon {
        grip_mm: 0,
        length_mm: HEAD_MM,
        hands: 1,
        speed_pm: 0,
        zones: vec![Zone {
            from_mm: 0,
            to_mm: HEAD_MM,
            half_thickness_mm: spec.radius_mm.max(1),
            ..zone.clone()
        }],
        parts: vec![Part {
            name: "head".into(),
            from_mm: 0,
            to_mm: HEAD_MM,
            width_mm: side,
            thickness_mm: side,
            material: material.into(),
        }],
        plate: None,
        parry_ms: 0,
    }
}

/// What [`judge`] found: the blow's starting momentum, whole units, and
/// the head's speed at the meeting, mm/s.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Judged {
    pub units: i32,
    pub head_mm_s: i64,
}

fn dist(a: [f32; 3], b: [f32; 3]) -> f64 {
    (0..3).map(|i| (f64::from(a[i]) - f64::from(b[i])).powi(2)).sum::<f64>().sqrt()
}

/// Point `p`'s distance from segment `a`→`b`, mm.
fn off_segment(p: [f32; 3], a: [f32; 3], b: [f32; 3]) -> f64 {
    let d: [f64; 3] = std::array::from_fn(|i| f64::from(b[i]) - f64::from(a[i]));
    let w: [f64; 3] = std::array::from_fn(|i| f64::from(p[i]) - f64::from(a[i]));
    let dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    let t = if dd > 0.0 { ((w[0] * d[0] + w[1] * d[1] + w[2] * d[2]) / dd).clamp(0.0, 1.0) } else { 0.0 };
    (0..3).map(|i| (w[i] - d[i] * t).powi(2)).sum::<f64>().sqrt()
}

/// A flail line's blow: the haft's `path` and the `claim` over `span_ms`
/// (ms, ≥ 1), the flail `spec` on a haft of figures `haft` held in `grip`
/// hands by a body of `might`; `slack_mm` the chain's and head's slack,
/// `fast_mm_s` the speed factor's start. Refused when the chain is broken
/// (a link stretched, its fixing off the haft, the head off its end), the
/// head goes faster than the arm can whirl it, or it meets at under
/// [`crate::live::MIN_SPEED_MM_S`]. See the module.
#[allow(clippy::too_many_arguments)]
pub fn judge(
    path: &[Sample],
    claim: &Claim,
    span_ms: i32,
    spec: &Spec,
    haft: &Figures,
    grip: u8,
    might: &Might,
    slack_mm: f64,
    fast_mm_s: i64,
) -> Result<Judged, String> {
    let n = path.len();
    if n < 2 || claim.heads.len() != n || claim.chains.len() != n {
        return Err("a flail line has at least 2 samples, each with its head and chain".into());
    }
    let points = usize::try_from(spec.links).unwrap_or(0) + 1;
    let link = f64::from(spec.length_mm) / f64::from(spec.links.max(1));
    let slack = SLACK_PM as f64 / 1000.0;
    for (k, (chain, head)) in claim.chains.iter().zip(&claim.heads).enumerate() {
        if chain.len() != points {
            return Err(format!("the chain has {points} points, not {}", chain.len()));
        }
        for w in chain.windows(2) {
            let d = dist(w[0], w[1]);
            if d > link * slack + slack_mm {
                return Err(format!("the chain is broken: a link {} mm long, at most {} mm", d as i64, link as i64));
            }
        }
        let off = off_segment(chain[0], path[k].base, path[k].tip);
        if off > slack_mm {
            return Err(format!("the chain is off the haft by {} mm", off as i64));
        }
        let eye = dist(*head, chain[points - 1]);
        if (eye - spec.eye_mm).abs() > slack_mm {
            return Err(format!("the head is off the chain's end: {} mm from its eye, not {} mm", eye as i64, spec.eye_mm as i64));
        }
    }
    let dt = f64::from(span_ms.max(1)) / 1000.0 / (n - 1) as f64;
    let bound = (spec.most(haft, might.push(grip)) + might.bodies()) * slack;
    let mut speed = 0.0;
    for w in claim.heads.windows(2) {
        speed = dist(w[0], w[1]) / 1000.0 / dt;
        if speed > bound {
            return Err(format!(
                "the head cannot move that fast: {} mm/s, at most {} mm/s",
                (speed * 1000.0) as i64,
                (bound * 1000.0) as i64
            ));
        }
    }
    let head_mm_s = (speed * 1000.0) as i64;
    if head_mm_s < crate::live::MIN_SPEED_MM_S {
        return Err(format!("too slow to hurt: {head_mm_s} mm/s"));
    }
    Ok(Judged {
        units: units_at(spec.head_g, speed, fast_mm_s),
        head_mm_s,
    })
}

/// A head of `head_g` grams at `speed` m/s: its blow's starting momentum,
/// whole units, the speed factor past `fast_mm_s` on top.
fn units_at(head_g: i64, speed: f64, fast_mm_s: i64) -> i32 {
    let head_mm_s = (speed * 1000.0) as i64;
    let p = head_g as f64 / 1000.0 * speed * crate::shot::fast_pm(head_mm_s, fast_mm_s) as f64 / 1000.0;
    let pm = (p * crate::live::units_per_kns() as f64).round() as i64;
    i32::try_from((pm + 500) / 1000).unwrap_or(i32::MAX)
}

/// The knob for the chain's half thickness, mm × 1000: each link is a
/// capsule of it (slice 4).
pub const LINK_KNOB: &str = "flail.link_mm";
/// The knob for the share of the head's speed a wrap's stop costs
/// (thousandths, slice 4).
pub const WRAP_COST_KNOB: &str = "flail.wrap_cost_pm";
/// The knob for the share of the head's momentum the guard or shield the
/// chain wraps takes as its load (thousandths, slice 4).
pub const WRAP_LOAD_KNOB: &str = "flail.wrap_load_pm";

/// (Slice 4: the wrap) A claim whose chain met a guard or a shield at
/// `at_pm` of its span (per mille) before the head landed: the browser's
/// head went on round it, and its blow is judged at the speed the claim
/// shows at the end, but never more than the fastest it went up to the
/// meeting less `cost_pm` of that (the stop's cost). The blow's starting
/// momentum, whole units, as [`judge`]'s (the head's mass × that speed,
/// the speed factor past `fast_mm_s`); 0 for a claim with under 2 samples.
pub fn wrapped_units(claim: &Claim, span_ms: i32, at_pm: i32, head_g: i64, cost_pm: i64, fast_mm_s: i64) -> i32 {
    let n = claim.heads.len();
    if n < 2 {
        return 0;
    }
    let dt = f64::from(span_ms.max(1)) / 1000.0 / (n - 1) as f64;
    let speeds: Vec<f64> = claim.heads.windows(2).map(|w| dist(w[0], w[1]) / 1000.0 / dt).collect();
    let k = (i64::from(at_pm.clamp(0, 1000)) * (n as i64 - 1) / 1000).clamp(0, n as i64 - 2) as usize;
    let before = speeds[..=k].iter().copied().fold(0.0, f64::max);
    let left = before * (1000 - cost_pm.clamp(0, 1000)) as f64 / 1000.0;
    units_at(head_g, speeds[n - 2].min(left), fast_mm_s)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The shipped flail's spec, and its haft's figures at the seed's
    /// densities.
    fn flail() -> (Spec, Figures) {
        let f = crate::lab::flail_of("flail").expect("the shipped flail");
        let row = crate::lab::shipped().iter().find(|b| b.name == "flail").unwrap().row.clone();
        let d = |m: &str| match m {
            "iron" => Some(7700),
            "wood" => Some(700),
            _ => None,
        };
        (Spec::of(&f), crate::live::figures(&row, &d).expect("a live haft"))
    }

    /// A spun head going round a circle of radius `r` mm about the haft's
    /// tip at `v` m/s, sampled `n` times over `span_ms`: the haft still
    /// (base at the origin, tip 450 mm up), the chain straight out to the
    /// eye, the head beyond it.
    fn spun(spec: &Spec, v: f64, n: usize, span_ms: i32) -> (Vec<Sample>, Claim) {
        let tip = [0.0f32, 450.0, 0.0];
        let r = f64::from(spec.length_mm) + spec.eye_mm;
        let w = v * 1000.0 / r; // rad/s
        let dt = f64::from(span_ms) / 1000.0 / (n - 1) as f64;
        let (mut path, mut heads, mut chains) = (Vec::new(), Vec::new(), Vec::new());
        for k in 0..n {
            let a = w * dt * k as f64;
            let u = [a.cos() as f32, 0.0, a.sin() as f32];
            let at = |mm: f64| [tip[0] + u[0] * mm as f32, tip[1], tip[2] + u[2] * mm as f32];
            path.push(Sample { base: [0.0; 3], tip });
            let link = f64::from(spec.length_mm) / f64::from(spec.links);
            chains.push((0..=spec.links).map(|i| at(link * f64::from(i))).collect());
            heads.push(at(r));
        }
        (path, Claim { heads, chains })
    }

    fn judged(spec: &Spec, haft: &Figures, path: &[Sample], claim: &Claim, span_ms: i32) -> Result<Judged, String> {
        judge(path, claim, span_ms, spec, haft, 1, &Might::DEFAULT, 40.0, i64::MAX)
    }

    #[test]
    fn a_fair_spun_blow_is_taken_and_weighs_the_heads_mass_at_its_speed() {
        let (spec, haft) = flail();
        let most = spec.most(&haft, Might::DEFAULT.push(1));
        // (about 17 m/s for the default body: what the browser's spin
        // tends to, 11 m/s after a second of it)
        assert!((10.0..25.0).contains(&most), "{most}");
        let (path, claim) = spun(&spec, most, 3, 20);
        let j = judged(&spec, &haft, &path, &claim, 20).unwrap();
        let v = j.head_mm_s as f64 / 1000.0;
        assert!((v - most).abs() < 0.05 * most, "{j:?} {most}");
        // the head's mass × its speed, in units
        let want = spec.head_g as f64 / 1000.0 * v * crate::live::units_per_kns() as f64 / 1000.0;
        assert!((f64::from(j.units) - want).abs() <= 1.0, "{j:?} {want}");
    }

    #[test]
    fn an_over_fast_head_is_refused() {
        let (spec, haft) = flail();
        let most = spec.most(&haft, Might::DEFAULT.push(1));
        let bound = (most + Might::DEFAULT.bodies()) * SLACK_PM as f64 / 1000.0;
        let (path, claim) = spun(&spec, bound * 1.1, 3, 2);
        let e = judged(&spec, &haft, &path, &claim, 2).unwrap_err();
        assert!(e.contains("cannot move that fast"), "{e}");
        // and a resting head, no blow
        let (path, claim) = spun(&spec, 0.3, 3, 20);
        let e = judged(&spec, &haft, &path, &claim, 20).unwrap_err();
        assert!(e.contains("too slow"), "{e}");
    }

    #[test]
    fn a_broken_chain_is_refused() {
        let (spec, haft) = flail();
        let (path, claim) = spun(&spec, 8.0, 3, 20);
        // a link pulled out to twice its length
        let mut stretched = claim.clone();
        for p in &mut stretched.chains[1][3..] {
            p[1] += 200.0;
        }
        stretched.heads[1][1] += 200.0;
        let e = judged(&spec, &haft, &path, &stretched, 20).unwrap_err();
        assert!(e.contains("chain is broken"), "{e}");
        // the head away from the chain's end
        let mut loose = claim.clone();
        loose.heads[2][0] += 200.0;
        let e = judged(&spec, &haft, &path, &loose, 20).unwrap_err();
        assert!(e.contains("off the chain's end"), "{e}");
        // the chain fixed nowhere near the haft
        let mut off = claim.clone();
        for p in &mut off.chains[0] {
            p[2] += 300.0;
        }
        off.heads[0][2] += 300.0;
        let e = judged(&spec, &haft, &path, &off, 20).unwrap_err();
        assert!(e.contains("off the haft"), "{e}");
        // a chain of the wrong count
        let mut short = claim;
        short.chains[0].pop();
        assert!(judged(&spec, &haft, &path, &short, 20).is_err());
    }
}
