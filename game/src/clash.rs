//! Weapons clash: a strike's blade path against the struck body's held
//! weapons, and the sum that decides what a meeting does.
//!
//! A weapon is solid all the time ([`crate::wield::Solid`]: its blade
//! segment inflated by each zone's half thickness; the handle between the
//! palm and the base is not part of it). The attacker's blade is the sent
//! path's base–tip segment at every instant, inflated the same way by the
//! attacker's own zones. [`meeting`] finds the first instant the two touch;
//! [`brings`] says what the struck weapon puts against the blow there
//! (carried, swinging, or held in a guard: [`crate::guard`]);
//! [`blow`] what the blow brings (a pointed weapon's thrust brings more);
//! [`resolve`] compares the two.
//!
//! All of it is pure. Distances are f64 while they are measured; what comes
//! out is integers (thousandths, mm), and nothing here is stored.

use crate::schema::{ArenaRead, Attack, BodyId};
use crate::strike::{MAX_SAMPLES, Sample, substeps};
use crate::tuning;
use crate::wield::Solid;

/// The `clash.*` tuning values (and the strike charge gain a swinging
/// weapon is scaled by), thousandths as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// What a carried weapon brings, thousandths of its default light
    /// attack's base momentum.
    pub carried_pm: i64,
    /// What two hands on the struck weapon multiply its share by.
    pub two_hands_pm: i64,
    /// What the struck weapon brings at its tip, thousandths of what it
    /// brings at its base (linear between).
    pub tip_pm: i64,
    /// Within this many thousandths of the larger, the two are even.
    pub even_pm: i64,
    /// How long a knocked weapon's arm gives, thousandths of a ms (read
    /// by the browser only).
    pub give_ms: i64,
    /// What a thrust brings against a weapon, thousandths of its blow
    /// (a pointed weapon travelling along its own axis at the meeting,
    /// within `strike.thrust_cos`: its force goes down its length).
    pub thrust_pm: i64,
    /// `strike.thrust_cos`: how near its own axis a blade must travel to
    /// thrust.
    pub thrust_cos: i64,
    /// `strike.charge_gain`: a swinging weapon's charge scales it exactly
    /// as a strike's charge scales a strike.
    pub charge_gain: i64,
}

impl Knobs {
    /// The values as committed in `r`.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| tuning::value_in(r, key);
        Ok(Knobs {
            carried_pm: get("clash.carried_pm")?,
            two_hands_pm: get("clash.two_hands_pm")?,
            tip_pm: get("clash.tip_pm")?,
            even_pm: get("clash.even_pm")?,
            give_ms: get("clash.give_ms")?,
            thrust_pm: get("clash.thrust_pm")?,
            thrust_cos: get("strike.thrust_cos")?,
            charge_gain: get("strike.charge_gain")?,
        })
    }
}

/// What a struck body's weapon is doing, as the strike line's tail says
/// (`C` carried, `S <attack> <charge_pm>` swinging; stage 3D-1, `H <hand>
/// <attack> <charge_pm>`: the item in `hand` swings and anything else the
/// body holds is carried). Absent means carried.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WeaponState {
    Carried,
    Swinging {
        attack: String,
        charge_pm: i32,
    },
    SwingingHand {
        hand: u8,
        attack: String,
        charge_pm: i32,
    },
}

/// [`WeaponState`] with its attack row looked up; `pointed`, the struck
/// weapon has a pointed zone (the dagger, the spear: every attack of theirs
/// is a thrust). `Guarding`: held in a guard that counts, bringing `own`
/// (thousandths of momentum, before hands and leverage: [`crate::guard::own`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State<'a> {
    Carried,
    Swinging {
        attack: &'a Attack,
        charge_pm: i32,
        pointed: bool,
    },
    Guarding {
        own: i64,
    },
}

/// Where a blade path first meets a solid: `instant`, the index of the
/// first instant the strike's carving checks ([`crate::strike::resolve`])
/// at or after the meeting, so flesh met at an earlier instant was met
/// before the weapon; `sample_pm`, the meeting's place in the path's time,
/// per mille (truncated); `along_pm`, where along the struck weapon, 0 its
/// base and 1000 its tip; `dir`, the attacker's travel there, a unit
/// vector × 1000 (0 when it did not move); `axis_cos_pm`, how nearly that
/// travel runs along the attacker's own blade (|cos| × 1000: 1000 a pure
/// thrust, 0 a pure cut or no travel); `across_pm`, how squarely that
/// travel meets the struck solid (|sin| × 1000 of the angle between it and
/// the solid's axis: 1000 straight across it, 0 along it; 1000 when the
/// blade did not move).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Meeting {
    pub instant: usize,
    pub sample_pm: i32,
    pub along_pm: i32,
    pub dir: [i32; 3],
    pub axis_cos_pm: i32,
    pub across_pm: i32,
}

/// A clash a strike resolved, as the `clash` frame tells its sender: who
/// struck whose weapon, the outcome, the meeting's place in the path's
/// time (per mille), the momentum the blow kept (thousandths of it; 0 when
/// it did not go through), the attacker's travel there (a unit vector ×
/// 1000), when the struck weapon was guarding, what the guard did
/// (`guard`), and when that guard parried (stage 3B-3), what the parry did
/// to the attacker (`parry`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Clash {
    pub attacker: BodyId,
    pub defender: BodyId,
    pub outcome: Outcome,
    pub at_pm: i32,
    pub left_pm: i64,
    pub dir: [i32; 3],
    pub guard: Option<GuardHit>,
    pub parry: Option<ParryHit>,
}

/// What a parry did to the attacker ([`crate::parry`]): how far it is
/// knocked back along the line from the parrier to it (mm; the browser
/// moves it), and how long it is opened from the meeting (ms).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ParryHit {
    pub back_mm: i32,
    pub open_ms: i32,
}

/// What a blow did to the guard it met ([`crate::guard::take`]): how far
/// the blocker is pushed along the line from the attacker to it (mm; the
/// browser moves it), how long it is
/// knocked open from the meeting (ms; 0 when it was not knocked open),
/// and what it took off the blow (stage 3C: whole units of momentum, the
/// lesser of the blow and what the guard brought, truncated; the browser
/// spends the blocker's wind on it). A parrying guard takes the same,
/// with no push and no opening.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GuardHit {
    pub push_mm: i32,
    pub open_ms: i32,
    pub taken: i64,
}

/// What a clash does: the blow goes through with `left_pm` thousandths of
/// its momentum, is stopped, or both stop.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Through { left_pm: i64 },
    Stopped,
    Both,
}

impl Outcome {
    /// The letter the `clash` frame carries: `T`, `S` or `B`.
    pub fn letter(self) -> char {
        match self {
            Outcome::Through { .. } => 'T',
            Outcome::Stopped => 'S',
            Outcome::Both => 'B',
        }
    }
}

/// The most checks between two consecutive samples when looking for a
/// meeting.
const MAX_FINE: usize = 4096;

type V3 = [f64; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn lerp(a: V3, b: V3, t: f64) -> V3 {
    [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * t)
}

/// The closest points of segments `p0`–`p1` and `q0`–`q1`, as the
/// parameters (s on p, u on q, each 0..=1) and the squared distance
/// between them (Ericson, Real-Time Collision Detection 5.1.9).
fn closest(p0: V3, p1: V3, q0: V3, q1: V3) -> (f64, f64, f64) {
    let d1 = sub(p1, p0);
    let d2 = sub(q1, q0);
    let r = sub(p0, q0);
    let a = dot(d1, d1);
    let e = dot(d2, d2);
    let f = dot(d2, r);
    const EPS: f64 = 1e-9;
    let (s, u) = if a <= EPS && e <= EPS {
        (0.0, 0.0)
    } else if a <= EPS {
        (0.0, (f / e).clamp(0.0, 1.0))
    } else {
        let c = dot(d1, r);
        if e <= EPS {
            ((-c / a).clamp(0.0, 1.0), 0.0)
        } else {
            let b = dot(d1, d2);
            let denom = a * e - b * b;
            let mut s = if denom > EPS {
                ((b * f - c * e) / denom).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let mut u = (b * s + f) / e;
            if u < 0.0 {
                u = 0.0;
                s = (-c / a).clamp(0.0, 1.0);
            } else if u > 1.0 {
                u = 1.0;
                s = ((b - c) / a).clamp(0.0, 1.0);
            }
            (s, u)
        }
    };
    let gap = sub(lerp(p0, p1, s), lerp(q0, q1, u));
    (s, u, dot(gap, gap))
}

/// A weapon's zones as fractions of its length: (from, to, half
/// thickness mm), the length being the last zone's end.
fn spans(zones: &[(i32, i32, i32)]) -> Vec<(f64, f64, f64)> {
    let length = zones.iter().map(|z| z.1).max().unwrap_or(0);
    if length <= 0 {
        return Vec::new();
    }
    let l = f64::from(length);
    zones
        .iter()
        .map(|&(from, to, half)| {
            (
                f64::from(from) / l,
                f64::from(to) / l,
                f64::from(half.max(0)),
            )
        })
        .collect()
}

/// Do the blade `a0`–`a1` (zones `blade`) and the solid `b0`–`b1` (zones
/// `solid`) touch: the deepest touching pair of zones as (s along the
/// blade, u along the solid, depth mm).
fn touch(
    a0: V3,
    a1: V3,
    blade: &[(f64, f64, f64)],
    b0: V3,
    b1: V3,
    solid: &[(f64, f64, f64)],
) -> Option<(f64, f64, f64)> {
    let mut best: Option<(f64, f64, f64)> = None;
    for &(af, at, ah) in blade {
        let (pa, pb) = (lerp(a0, a1, af), lerp(a0, a1, at));
        for &(bf, bt, bh) in solid {
            let (qa, qb) = (lerp(b0, b1, bf), lerp(b0, b1, bt));
            let (s, u, d2) = closest(pa, pb, qa, qb);
            let depth = ah + bh - d2.sqrt();
            if depth >= 0.0 && best.is_none_or(|b| depth > b.2) {
                best = Some((af + (at - af) * s, bf + (bt - bf) * u, depth));
            }
        }
    }
    best
}

/// The first instant the blade swept along `path` (zones `blade_zones`,
/// (from_mm, to_mm, half_thickness_mm) from its base, as a [`Solid`]'s)
/// meets `solid`, both inflated by their zones' half thicknesses; `None`
/// when it never does (or the path has fewer than two samples).
///
/// Between two samples the blade moves linearly, as in the carving, and is
/// checked often enough that its farther-moving end travels no more than
/// the two thinnest zones' half thicknesses together (at least 1 mm, at
/// most `MAX_FINE` checks), so the thinnest blade cannot pass through the
/// thinnest weapon unseen.
pub fn meeting(path: &[Sample], blade_zones: &[(i32, i32, i32)], solid: &Solid) -> Option<Meeting> {
    let path = &path[..path.len().min(MAX_SAMPLES)];
    if path.len() < 2 {
        return None;
    }
    let (blade, held) = (spans(blade_zones), spans(&solid.zones));
    if blade.is_empty() || held.is_empty() {
        return None;
    }
    let thinnest = |z: &[(f64, f64, f64)]| z.iter().map(|z| z.2).fold(f64::INFINITY, f64::min);
    let step = (thinnest(&blade) + thinnest(&held)).max(1.0);
    let v = |a: [f32; 3]| a.map(f64::from);
    let (b0, b1) = (solid.base.map(f64::from), solid.tip.map(f64::from));
    let intervals = path.len() - 1;
    // the carving's instants before this interval (instant 0 is sample 0)
    let mut before = 0usize;
    for (k, w) in path.windows(2).enumerate() {
        let (a0, a1, t0, t1) = (v(w[0].base), v(w[1].base), v(w[0].tip), v(w[1].tip));
        let travel = dot(sub(a1, a0), sub(a1, a0))
            .max(dot(sub(t1, t0), sub(t1, t0)))
            .sqrt();
        let coarse = substeps(travel);
        let fine = ((travel / step).ceil() as usize).clamp(1, MAX_FINE);
        let blade_at = |i: usize| {
            let f = i as f64 / fine as f64;
            (lerp(a0, a1, f), lerp(t0, t1, f))
        };
        for i in usize::from(k > 0)..=fine {
            let (base, tip) = blade_at(i);
            let Some((s, u, _)) = touch(base, tip, &blade, b0, b1, &held) else {
                continue;
            };
            let f = i as f64 / fine as f64;
            // the blade's point at s, an instant before (or, at the very
            // start, after)
            let (pa, pb) = if i > 0 { (i - 1, i) } else { (0, 1) };
            let point = |j: usize| {
                let (base, tip) = blade_at(j);
                lerp(base, tip, s)
            };
            let d = sub(point(pb), point(pa));
            let len = dot(d, d).sqrt();
            let dir = if len > 0.0 {
                d.map(|c| (c / len * 1000.0).round() as i32)
            } else {
                [0; 3]
            };
            let axis = sub(tip, base);
            let alen = dot(axis, axis).sqrt();
            let held_axis = sub(b1, b0);
            let hlen = dot(held_axis, held_axis).sqrt();
            let across_pm = if len > 0.0 && hlen > 0.0 {
                let c = cross(d, held_axis);
                (dot(c, c).sqrt() / (len * hlen) * 1000.0)
                    .round()
                    .min(1000.0) as i32
            } else {
                1000
            };
            let axis_cos_pm = if len > 0.0 && alen > 0.0 {
                (dot(d, axis).abs() / (len * alen) * 1000.0)
                    .round()
                    .min(1000.0) as i32
            } else {
                0
            };
            // the first carving instant of this interval at or after f
            let j = (f * coarse as f64 - 1e-9).ceil().max(0.0) as usize;
            let sample_pm = ((k as f64 + f) * 1000.0 / intervals as f64) as i32;
            return Some(Meeting {
                instant: before + j.min(coarse),
                sample_pm: sample_pm.clamp(0, 1000),
                along_pm: (u * 1000.0).round().clamp(0.0, 1000.0) as i32,
                dir,
                axis_cos_pm,
                across_pm,
            });
        }
        before += coarse;
    }
    None
}

/// What the struck weapon brings against a blow, thousandths of momentum:
/// swinging, its own attack's base momentum scaled by its charge as a
/// strike's is (no roll, no body speed), and a pointed weapon's swing (a
/// thrust) `thrust_pm` of that, as a thrusting blow brings ([`blow`]);
/// carried, `carried_pm` of its
/// default light attack's (`light`) base momentum ([`carried`]); guarding,
/// the guard's own share as given. Two hands (or more)
/// multiply that by `two_hands_pm`; then it falls linearly from all of it
/// at the weapon's base to `tip_pm` of it at its tip, by `along_pm`.
pub fn brings(state: State<'_>, light: &Attack, hands: u8, along_pm: i32, knobs: &Knobs) -> i64 {
    let own = match state {
        State::Carried => i128::from(carried(light, knobs)),
        State::Guarding { own } => i128::from(own.max(0)),
        State::Swinging {
            attack,
            charge_pm,
            pointed,
        } => {
            let charge = i128::from(charge_pm.clamp(0, 1000));
            let swung = i128::from(attack.base_momentum.max(0))
                * 1000
                * (1_000_000 + i128::from(knobs.charge_gain) * charge)
                / 1_000_000;
            if pointed {
                swung * i128::from(knobs.thrust_pm) / 1000
            } else {
                swung
            }
        }
    };
    let own = if hands >= 2 {
        own * i128::from(knobs.two_hands_pm) / 1000
    } else {
        own
    };
    let along = i128::from(along_pm.clamp(0, 1000));
    let lever = 1000 - (1000 - i128::from(knobs.tip_pm)) * along / 1000;
    (own * lever / 1000).clamp(0, i128::from(i64::MAX)) as i64
}

/// What a merely carried weapon brings before its hands and leverage,
/// thousandths of momentum: `carried_pm` of its default light attack's
/// (`light`) base momentum.
pub fn carried(light: &Attack, knobs: &Knobs) -> i64 {
    i64::from(light.base_momentum.max(0)) * knobs.carried_pm
}

/// What a blow of `momentum` (thousandths) brings to a clash at meeting
/// `m`: a pointed weapon (`pointed`) thrusting there (travelling within
/// `thrust_cos` of its own axis) brings `thrust_pm` thousandths of it,
/// anything else all of it.
pub fn blow(momentum: i64, pointed: bool, m: &Meeting, knobs: &Knobs) -> i64 {
    if pointed && i64::from(m.axis_cos_pm) >= knobs.thrust_cos {
        (i128::from(momentum) * i128::from(knobs.thrust_pm) / 1000)
            .clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64
    } else {
        momentum
    }
}

/// The clash sum: within `even_pm` thousandths of the larger the two are
/// even and both stop; otherwise the larger wins. An attacker that wins
/// goes through with the defender's share taken off (`left_pm` of its
/// momentum left); one that loses is stopped. Negative inputs count as 0.
pub fn resolve(attacker: i64, defender: i64, knobs: &Knobs) -> Outcome {
    let (a, d) = (i128::from(attacker.max(0)), i128::from(defender.max(0)));
    let larger = a.max(d);
    if (a - d).abs() * 1000 <= i128::from(knobs.even_pm) * larger {
        Outcome::Both
    } else if a > d {
        Outcome::Through {
            left_pm: ((a - d) * 1000 / a) as i64,
        }
    } else {
        Outcome::Stopped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KNOBS: Knobs = Knobs {
        carried_pm: 150,
        two_hands_pm: 1300,
        tip_pm: 500,
        even_pm: 150,
        give_ms: 250_000,
        thrust_pm: 3500,
        thrust_cos: 820,
        charge_gain: 1500,
    };

    fn attack(base_momentum: i32) -> Attack {
        Attack {
            base_momentum,
            windup_ms: 200,
            active_ms: 150,
            recover_ms: 300,
        }
    }

    /// A broadsword-like solid lying along +x from the origin, 900 mm.
    fn sword() -> Solid {
        Solid {
            base: [0, 0, 0],
            tip: [900, 0, 0],
            zones: vec![(0, 900, 2)],
            hands: 1,
        }
    }

    const BLADE: [(i32, i32, i32); 1] = [(0, 900, 2)];

    /// A blade standing along +y at x, swept along z from z0 to z1 in n
    /// samples.
    fn sweep(x: f32, z0: f32, z1: f32, n: usize) -> Vec<Sample> {
        (0..n)
            .map(|i| {
                let z = z0 + (z1 - z0) * i as f32 / (n - 1) as f32;
                Sample {
                    base: [x, -450.0, z],
                    tip: [x, 450.0, z],
                }
            })
            .collect()
    }

    #[test]
    fn even_forces_stop_both() {
        assert_eq!(resolve(1000, 1000, &KNOBS), Outcome::Both);
        // within 150 per mille of the larger, either way
        assert_eq!(resolve(1000, 850, &KNOBS), Outcome::Both);
        assert_eq!(resolve(850, 1000, &KNOBS), Outcome::Both);
        assert_eq!(resolve(0, 0, &KNOBS), Outcome::Both);
    }

    #[test]
    fn the_stronger_goes_through_with_the_weaker_taken_off() {
        assert_eq!(
            resolve(1000, 400, &KNOBS),
            Outcome::Through { left_pm: 600 }
        );
        assert_eq!(resolve(1000, 0, &KNOBS), Outcome::Through { left_pm: 1000 });
        assert_eq!(
            resolve(1000, 849, &KNOBS),
            Outcome::Through { left_pm: 151 }
        );
    }

    #[test]
    fn a_weaker_attacker_is_stopped() {
        assert_eq!(resolve(400, 1000, &KNOBS), Outcome::Stopped);
        assert_eq!(resolve(0, 1000, &KNOBS), Outcome::Stopped);
        assert_eq!(resolve(849, 1000, &KNOBS), Outcome::Stopped);
    }

    #[test]
    fn leverage_falls_toward_the_tip() {
        let light = attack(100);
        let swing = State::Swinging {
            attack: &light,
            charge_pm: 0,
            pointed: false,
        };
        let at = |along| brings(swing, &light, 1, along, &KNOBS);
        assert_eq!(at(0), 100_000);
        assert_eq!(at(500), 75_000);
        assert_eq!(at(1000), 50_000);
        assert!(at(200) > at(800));
    }

    #[test]
    fn two_hands_bring_more() {
        let light = attack(100);
        let one = brings(State::Carried, &light, 1, 0, &KNOBS);
        let two = brings(State::Carried, &light, 2, 0, &KNOBS);
        assert_eq!(two, one * 1300 / 1000);
        assert!(two > one);
    }

    #[test]
    fn a_carried_weapon_brings_little() {
        let light = attack(100);
        let carried = brings(State::Carried, &light, 1, 0, &KNOBS);
        let swinging = brings(
            State::Swinging {
                attack: &light,
                charge_pm: 0,
                pointed: false,
            },
            &light,
            1,
            0,
            &KNOBS,
        );
        assert_eq!(carried, 15_000);
        assert_eq!(swinging, 100_000);
        // and a charged swing brings what a charged strike would
        let charged = brings(
            State::Swinging {
                attack: &light,
                charge_pm: 1000,
                pointed: false,
            },
            &light,
            1,
            0,
            &KNOBS,
        );
        assert_eq!(charged, 250_000);
        // a light blow goes through a carried weapon
        assert!(matches!(
            resolve(swinging, carried, &KNOBS),
            Outcome::Through { .. }
        ));
    }

    #[test]
    fn a_path_that_misses_the_solid_has_no_meeting() {
        // beyond the tip
        assert_eq!(
            meeting(&sweep(1000.0, 300.0, -300.0, 9), &BLADE, &sword()),
            None
        );
        // behind the base (the handle is not part of the solid)
        assert_eq!(
            meeting(&sweep(-30.0, 300.0, -300.0, 9), &BLADE, &sword()),
            None
        );
        // passing above it
        let high: Vec<Sample> = sweep(450.0, 300.0, -300.0, 9)
            .into_iter()
            .map(|s| Sample {
                base: [s.base[0], 10.0, s.base[2]],
                tip: [s.tip[0], 900.0, s.tip[2]],
            })
            .collect();
        assert_eq!(meeting(&high, &BLADE, &sword()), None);
        // too short a path
        assert_eq!(
            meeting(&sweep(450.0, 0.0, 0.0, 2)[..1], &BLADE, &sword()),
            None
        );
    }

    #[test]
    fn the_first_meeting_wins() {
        // swept across the sword at its middle, from +z to −z: met at the
        // half-way sample, travelling −z
        let path = sweep(450.0, 300.0, -300.0, 9);
        let m = meeting(&path, &BLADE, &sword()).expect("met");
        assert!((480..=500).contains(&m.sample_pm), "{m:?}");
        assert_eq!(m.along_pm, 500);
        assert_eq!(m.dir, [0, 0, -1000]);
        // swept back and forth across it: the first crossing, not the second
        let mut there_and_back = path.clone();
        there_and_back.extend(sweep(450.0, -300.0, 300.0, 9).into_iter().skip(1));
        let back = meeting(&there_and_back, &BLADE, &sword()).expect("met");
        assert!(back.sample_pm < 300, "{back:?}");
        assert_eq!(back.dir, [0, 0, -1000]);
        // near the tip: the meeting says so
        let tip = meeting(&sweep(800.0, 300.0, -300.0, 9), &BLADE, &sword()).unwrap();
        assert_eq!(tip.along_pm, 889);
        // the blade's thickness counts: a sweep ending 3 mm short of the
        // sword's axis still meets it (2 + 2 mm), one ending 5 mm short
        // does not
        assert!(meeting(&sweep(450.0, 300.0, 3.0, 9), &BLADE, &sword()).is_some());
        assert!(meeting(&sweep(450.0, 300.0, 5.0, 9), &BLADE, &sword()).is_none());
        // samples far apart still cannot jump a thin blade
        assert!(meeting(&sweep(450.0, 3000.0, -3000.0, 2), &BLADE, &sword()).is_some());
        // the instant is the carving's: the first instant at or after the
        // meeting (9 samples, 75 mm apart: 8 instants per interval; met at
        // the start of interval 4, instant 32)
        assert_eq!(m.instant, 32);
    }

    /// A pointed blade travelling along its own axis at the meeting (a
    /// thrust) brings `thrust_pm` of its blow; a cut, or a blade with no
    /// point, brings all of it and no more.
    #[test]
    fn a_thrust_brings_more_against_a_weapon() {
        // a blade standing along y, driven along y into the sword (along
        // x at y 0): a pure thrust
        let thrust: Vec<Sample> = (0..9)
            .map(|i| {
                let y = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [450.0, y - 900.0, 0.0],
                    tip: [450.0, y, 0.0],
                }
            })
            .collect();
        let m = meeting(&thrust, &BLADE, &sword()).expect("met");
        assert_eq!(m.axis_cos_pm, 1000);
        assert_eq!(blow(80_000, true, &m, &KNOBS), 280_000);
        assert_eq!(blow(80_000, false, &m, &KNOBS), 80_000);
        // swept across: a cut
        let cut = meeting(&sweep(450.0, 300.0, -300.0, 9), &BLADE, &sword()).expect("met");
        assert_eq!(cut.axis_cos_pm, 0);
        assert_eq!(blow(80_000, true, &cut, &KNOBS), 80_000);
    }

    /// A guard brings its own share, then two hands and leverage as every
    /// struck weapon does.
    #[test]
    fn a_guard_brings_its_weight_with_hands_and_leverage() {
        let light = attack(100);
        let guard = State::Guarding { own: 400_000 };
        assert_eq!(brings(guard, &light, 1, 0, &KNOBS), 400_000);
        assert_eq!(brings(guard, &light, 2, 0, &KNOBS), 520_000);
        assert_eq!(brings(guard, &light, 1, 1000, &KNOBS), 200_000);
        assert_eq!(brings(guard, &light, 2, 500, &KNOBS), 390_000);
        // what a carried weapon brings is the guard's floor
        assert_eq!(carried(&light, &KNOBS), 15_000);
        assert_eq!(
            brings(State::Guarding { own: 15_000 }, &light, 1, 300, &KNOBS),
            brings(State::Carried, &light, 1, 300, &KNOBS)
        );
    }

    /// How squarely a blow meets the struck solid: straight across it
    /// 1000, along it 0, at 45° about 707, and a blade that did not move
    /// 1000.
    #[test]
    fn meeting_reports_how_squarely() {
        // swept across the sword (travel −z, the sword along x)
        let across = meeting(&sweep(450.0, 300.0, -300.0, 9), &BLADE, &sword()).unwrap();
        assert_eq!(across.across_pm, 1000);
        // a blade standing along y driven along x into the sword's base:
        // travelling along the solid
        let along: Vec<Sample> = (0..9)
            .map(|i| {
                let x = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [x, -450.0, 0.0],
                    tip: [x, 450.0, 0.0],
                }
            })
            .collect();
        let m = meeting(&along, &BLADE, &sword()).unwrap();
        assert_eq!(m.dir, [1000, 0, 0]);
        assert_eq!(m.across_pm, 0);
        // at 45°: driven along x and −z together
        let slant: Vec<Sample> = (0..9)
            .map(|i| {
                let t = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [450.0 + t, -450.0, -t],
                    tip: [450.0 + t, 450.0, -t],
                }
            })
            .collect();
        let m = meeting(&slant, &BLADE, &sword()).unwrap();
        assert!((705..=709).contains(&m.across_pm), "{m:?}");
        // standing still on the sword
        let still = vec![
            Sample {
                base: [450.0, -450.0, 0.0],
                tip: [450.0, 450.0, 0.0],
            };
            2
        ];
        let m = meeting(&still, &BLADE, &sword()).unwrap();
        assert_eq!(m.across_pm, 1000);
    }

    /// A pointed weapon swinging (every dagger and spear attack is a
    /// thrust) brings `thrust_pm` of what it would, as a thrusting blow
    /// does; carried, or with no point, it does not.
    #[test]
    fn a_swinging_pointed_weapon_brings_its_thrust() {
        let light = attack(100);
        let swing = |pointed| State::Swinging {
            attack: &light,
            charge_pm: 0,
            pointed,
        };
        assert_eq!(brings(swing(false), &light, 1, 0, &KNOBS), 100_000);
        assert_eq!(brings(swing(true), &light, 1, 0, &KNOBS), 350_000);
        // with its leverage and two hands as before
        assert_eq!(brings(swing(true), &light, 2, 1000, &KNOBS), 227_500);
        assert_eq!(brings(State::Carried, &light, 1, 0, &KNOBS), 15_000);
    }
}
