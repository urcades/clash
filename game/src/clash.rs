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
//! [`blow`] what the blow brings (stage 3D-2: the weight behind the
//! meeting point times that point's speed, [`swung_by`]);
//! [`resolve`] compares the two.
//!
//! All of it is pure. Distances are f64 while they are measured; what comes
//! out is integers (thousandths, mm), and nothing here is stored.

use crate::schema::{ArenaRead, BodyId, ItemMaterial};
use crate::strike::{MAX_SAMPLES, Sample, substeps};
use crate::tuning;
use crate::wield::{PlateAt, Solid};

/// The `clash.*` tuning values (and `strike.thrust_cos`), as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// What a gram of a carried weapon brings, thousandths of momentum
    /// (stage 3D-2).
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
    /// `strike.thrust_cos`: how near its own axis a blade must travel to
    /// be in line (a thrust).
    pub thrust_cos: i64,
    /// The weight of arm behind a blow in line, per arm driving it, grams
    /// (stage 3D-2).
    pub arm_g: i64,
    /// How much of an attack's force over its weapon's light counts in a
    /// cut's clash, per mille ([`drive_pm`]; Stop 1, ruling M1).
    pub drive_pm: i64,
    /// The most speed either weapon is credited with, thousandths of mm/s.
    pub max_speed_mm_s: i64,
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
            thrust_cos: get("strike.thrust_cos")?,
            arm_g: get("clash.arm_g")?,
            drive_pm: get("clash.drive_pm")?,
            max_speed_mm_s: get("clash.max_speed_mm_s")?,
        })
    }
}

/// What a struck body's weapon is doing, as the strike line's tail says
/// (`C` carried, `S <attack> <charge_pm>` swinging; stage 3D-1, `H <hand>
/// <attack> <charge_pm>`: the item in `hand` swings and anything else the
/// body holds is carried; stage 3D-2, `V <hand> <attack> <charge_pm> <bx>
/// <by> <bz> <tx> <ty> <tz>`: the item in `hand` is in the active stage of
/// `attack`, its solid's base moving at `base_mm_s` and its tip at
/// `tip_mm_s`, world frame, mm/s). Absent means carried.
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
    Travelling {
        hand: u8,
        attack: String,
        charge_pm: i32,
        base_mm_s: [i32; 3],
        tip_mm_s: [i32; 3],
    },
    /// The force model, slice 3, `L <hand> <bx> <by> <bz> <tx> <ty> <tz>`:
    /// the item in `hand` is in no swing but moving live (its holder
    /// turning or walking it in), its solid's base at `base_mm_s` and tip
    /// at `tip_mm_s`, mm/s, in the path's own frame (a clicked strike's:
    /// the world; a live contact's: relative to the struck body, as its
    /// path is). [`moving_brings`] counts it.
    Live {
        hand: u8,
        base_mm_s: [i32; 3],
        tip_mm_s: [i32; 3],
    },
}

/// What the struck weapon is doing at the meeting (stage 3D-2, call 6):
/// carried (or swinging but not swinging against the blow, [`swings_against`]:
/// what a carried one brings); `Swinging`, against the blow, bringing `own`
/// (thousandths of momentum, [`swung_by`] from its own travel, used as
/// given: no hands, no lever); `Guarding`, held in a guard that counts,
/// bringing `own` (thousandths of momentum, before hands and leverage:
/// [`crate::guard::own`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Carried,
    Swinging { own: i64 },
    Guarding { own: i64 },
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
/// blade did not move); stage 3D-2, `blade_pm`, where along the attacker's
/// own blade the touch is (0 its base, 1000 its tip), and `speed_mm_s`, how
/// fast that point of the blade travels over the fine step it was met in
/// (mm/s, the path's samples evenly spaced over `span_ms`; 0 when it did
/// not move).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Meeting {
    pub instant: usize,
    pub sample_pm: i32,
    pub along_pm: i32,
    pub dir: [i32; 3],
    pub axis_cos_pm: i32,
    pub across_pm: i32,
    pub blade_pm: i32,
    pub speed_mm_s: i32,
}

/// A clash a strike resolved, as the `clash` frame tells its sender: who
/// struck whose weapon, the outcome, the meeting's place in the path's
/// time (per mille), the momentum the blow kept (thousandths of it; 0 when
/// it did not go through), the attacker's travel there (a unit vector ×
/// 1000), when the struck weapon was guarding, what the guard did
/// (`guard`), and when that guard parried (stage 3B-3), what the parry did
/// to the attacker (`parry`); stage 3D-3, how much longer the attacker is
/// held because its edge bit into a yielding face (`bite_ms`, whole ms; 0
/// when it did not).
///
/// Its `Debug` is the derived one with `bite_ms` left out when it is 0, so
/// a clash with no bite prints (and the recorded replies' fingerprints
/// hash) exactly as before stage 3D-3.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Clash {
    pub attacker: BodyId,
    pub defender: BodyId,
    pub outcome: Outcome,
    pub at_pm: i32,
    pub left_pm: i64,
    pub dir: [i32; 3],
    pub guard: Option<GuardHit>,
    pub parry: Option<ParryHit>,
    pub bite_ms: i32,
}

impl std::fmt::Debug for Clash {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let mut d = f.debug_struct("Clash");
        d.field("attacker", &self.attacker)
            .field("defender", &self.defender)
            .field("outcome", &self.outcome)
            .field("at_pm", &self.at_pm)
            .field("left_pm", &self.left_pm)
            .field("dir", &self.dir)
            .field("guard", &self.guard)
            .field("parry", &self.parry);
        if self.bite_ms != 0 {
            d.field("bite_ms", &self.bite_ms);
        }
        d.finish()
    }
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

/// The least area-vector length (mm²) a plate's corners may have: below
/// it they lie on a line (or a point) and give no normal, so no plate.
const FLAT_MIN_AREA_MM2: f64 = 1e-9;

/// The least length (mm) an edge of a plate may have to bound it: a
/// shorter one is two corners at one place, which bounds nothing.
const FLAT_MIN_EDGE_MM: f64 = 1e-9;

/// How far (mm) a point may lie outside an edge and still count as over
/// the plate: the corners are rounded to whole mm, so a point on the
/// polygon's edge must not fall off it by rounding in the arithmetic.
const FLAT_OVER_SLACK_MM: f64 = 0.01;

/// A placed plate as the meeting measures it: its corners, unit normal
/// (the corners run counter-clockwise about it) and half thickness.
struct Flat {
    corners: Vec<V3>,
    normal: V3,
    half: f64,
}

impl Flat {
    /// `None` for fewer than three corners or no area.
    fn of(p: &PlateAt) -> Option<Flat> {
        let corners: Vec<V3> = p.corners.iter().map(|c| c.map(f64::from)).collect();
        if corners.len() < 3 {
            return None;
        }
        // Newell's normal: the polygon's area vector
        let mut a = [0.0; 3];
        for i in 0..corners.len() {
            let (p, q) = (corners[i], corners[(i + 1) % corners.len()]);
            a = [0, 1, 2].map(|k| a[k] + cross(p, q)[k]);
        }
        let len = dot(a, a).sqrt();
        if len <= FLAT_MIN_AREA_MM2 {
            return None;
        }
        Some(Flat {
            corners,
            normal: a.map(|v| v / len),
            half: f64::from(p.half_mm.max(0)),
        })
    }

    /// Whether `x`, on the plane or not, is over the polygon: on the inner
    /// side of every edge (within a hundredth of a mm).
    fn over(&self, x: V3) -> bool {
        let n = self.corners.len();
        (0..n).all(|i| {
            let (p, q) = (self.corners[i], self.corners[(i + 1) % n]);
            let edge = sub(q, p);
            let elen = dot(edge, edge).sqrt();
            elen <= FLAT_MIN_EDGE_MM
                || dot(cross(edge, sub(x, p)), self.normal) / elen >= -FLAT_OVER_SLACK_MM
        })
    }

    /// The distance from the segment `p0`–`p1` to the polygon and where
    /// along the segment (0..=1) it is least: 0 where the segment crosses
    /// the polygon; else the least of each end's distance from the plane
    /// when its foot is over the polygon and the segment's distance from
    /// each edge.
    fn distance(&self, p0: V3, p1: V3) -> (f64, f64) {
        let c = self.corners[0];
        let (d0, d1) = (dot(sub(p0, c), self.normal), dot(sub(p1, c), self.normal));
        if (d0 <= 0.0 && d1 >= 0.0 || d0 >= 0.0 && d1 <= 0.0) && d0 != d1 {
            let t = d0 / (d0 - d1);
            if self.over(lerp(p0, p1, t)) {
                return (0.0, t);
            }
        }
        let mut best = (f64::INFINITY, 0.0);
        for (d, t, p) in [(d0, 0.0, p0), (d1, 1.0, p1)] {
            if d.abs() < best.0 && self.over(p) {
                best = (d.abs(), t);
            }
        }
        let n = self.corners.len();
        for i in 0..n {
            let (s, _, d2) = closest(p0, p1, self.corners[i], self.corners[(i + 1) % n]);
            if d2.sqrt() < best.0 {
                best = (d2.sqrt(), s);
            }
        }
        best
    }
}

/// Do the blade `a0`–`a1` (zones `blade`) and the plate touch: the deepest
/// touching zone as (s along the blade, depth mm).
fn touch_flat(a0: V3, a1: V3, blade: &[(f64, f64, f64)], flat: &Flat) -> Option<(f64, f64)> {
    let mut best: Option<(f64, f64)> = None;
    for &(af, at, ah) in blade {
        let (dist, s) = flat.distance(lerp(a0, a1, af), lerp(a0, a1, at));
        let depth = ah + flat.half - dist;
        if depth >= 0.0 && best.is_none_or(|b| depth > b.1) {
            best = Some((af + (at - af) * s, depth));
        }
    }
    best
}

/// The first instant the blade swept along `path` (zones `blade_zones`,
/// (from_mm, to_mm, half_thickness_mm) from its base, as a [`Solid`]'s)
/// meets `solid`, both inflated by their zones' half thicknesses; `None`
/// when it never does (or the path has fewer than two samples). The
/// path's samples are evenly spaced over `span_ms` (at least 1), which
/// only the meeting's speed reads.
///
/// Between two samples the blade moves linearly, as in the carving, and is
/// checked often enough that its farther-moving end travels no more than
/// the two thinnest zones' half thicknesses together (at least 1 mm, at
/// most `MAX_FINE` checks), so the thinnest blade cannot pass through the
/// thinnest weapon unseen.
///
/// A solid with a plate (stage 3D-3) is met as the plate only: the blade
/// touches it where a zone's segment is within the zone's half thickness
/// and the plate's of the polygon. Its `along_pm` is 0 (held at its
/// middle: no lever) and its `across_pm` is how squarely the travel meets
/// the plate's face (|cos| × 1000 of the angle between the travel and the
/// plate's normal: 1000 straight into it, 0 sliding along it; 1000 when
/// the blade did not move).
pub fn meeting(
    path: &[Sample],
    span_ms: i32,
    blade_zones: &[(i32, i32, i32)],
    solid: &Solid,
) -> Option<Meeting> {
    let path = &path[..path.len().min(MAX_SAMPLES)];
    if path.len() < 2 {
        return None;
    }
    let (blade, held) = (spans(blade_zones), spans(&solid.zones));
    let flat = solid.plate.as_ref().and_then(Flat::of);
    if blade.is_empty() || (held.is_empty() && flat.is_none()) {
        return None;
    }
    let thinnest = |z: &[(f64, f64, f64)]| z.iter().map(|z| z.2).fold(f64::INFINITY, f64::min);
    let step =
        (thinnest(&blade) + flat.as_ref().map_or_else(|| thinnest(&held), |f| f.half)).max(1.0);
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
            let met = match &flat {
                Some(f) => touch_flat(base, tip, &blade, f).map(|(s, _)| (s, 0.0)),
                None => touch(base, tip, &blade, b0, b1, &held).map(|(s, u, _)| (s, u)),
            };
            let Some((s, u)) = met else {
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
            let across_pm = if let Some(f) = &flat {
                if len > 0.0 {
                    (dot(d, f.normal).abs() / len * 1000.0).round().min(1000.0) as i32
                } else {
                    1000
                }
            } else if len > 0.0 && hlen > 0.0 {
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
            // the point's speed: `len` mm over one fine step, a `fine`th of
            // this interval's share of the span
            let step_s = f64::from(span_ms.max(1)) / 1000.0 / intervals as f64 / fine as f64;
            let speed_mm_s = (len / step_s).round().min(f64::from(i32::MAX)) as i32;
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
                blade_pm: (s * 1000.0).round().clamp(0.0, 1000.0) as i32,
                speed_mm_s,
            });
        }
        before += coarse;
    }
    None
}

/// What the struck weapon brings against a blow, thousandths of momentum
/// (stage 3D-2, call 6): carried, `carried` ([`carried`]: a small share of
/// its weight); guarding, the guard's own share as given; for both, two
/// hands (or more) multiply that by `two_hands_pm`, then it falls linearly
/// from all of it at the weapon's base to `tip_pm` of it at its tip, by
/// `along_pm`. Swinging against the blow, its own as given: the weight
/// behind its point already falls toward its tip, and neither hands nor
/// the lever multiply it, so a meeting brings the same whichever line
/// arrives first.
pub fn brings(state: State, carried: i64, hands: u8, along_pm: i32, knobs: &Knobs) -> i64 {
    let own = match state {
        State::Swinging { own } => return own.max(0),
        State::Carried => i128::from(carried.max(0)),
        State::Guarding { own } => i128::from(own.max(0)),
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

/// What a merely carried weapon of `weight_g` grams brings before its
/// hands and leverage, thousandths of momentum: `carried_pm` per gram.
pub fn carried(weight_g: i64, knobs: &Knobs) -> i64 {
    (i128::from(weight_g.max(0)) * i128::from(knobs.carried_pm.max(0))).min(i128::from(i64::MAX))
        as i64
}

/// The unit (call 5): a weight in grams times a speed in mm/s, divided by
/// this, is thousandths of momentum (one whole unit is 0.1 kg·m/s). A
/// unit, not a tuning value.
pub const G_MM_S_PER_PM: i64 = 100;

/// The weight behind the point `at_mm` of a weapon (grams; stage 3D-2,
/// call 6), from its `parts` as (from_mm, to_mm, grams), measured from the
/// weapon's base as its zones are (negative behind it), held at `palm_mm`
/// (same measure: `-grip_mm` for most weapons, 0 for the spear rows). In
/// line (`in_line`: [`in_line`]), the whole weapon and `arm_g` for each
/// hand on it. Otherwise the weapon's moment about the palm over the
/// square of the point's distance from the palm (at least 1 mm), at most
/// the whole weapon: `min(weight, Σ part_g × (d² + len²/12) ÷ r²)`, `d` a
/// part's middle from the palm, `len` its length. Integers, i128 inside;
/// negative grams and arms count as 0. Pure.
pub fn behind_g(
    parts: &[(i32, i32, i64)],
    palm_mm: i32,
    at_mm: i32,
    in_line: bool,
    hands: u8,
    arm_g: i64,
) -> i64 {
    let weight: i128 = parts.iter().map(|p| i128::from(p.2.max(0))).sum();
    let whole = if in_line {
        weight + i128::from(arm_g.max(0)) * i128::from(hands)
    } else {
        // Σ g × (d² + len²/12) × 12, with d doubled to stay whole:
        // d² + len²/12 = (3 × (2d)² + len²) / 12
        let moment: i128 = parts
            .iter()
            .map(|&(from, to, g)| {
                let d2 = i128::from(from) + i128::from(to) - 2 * i128::from(palm_mm);
                let len = i128::from(to) - i128::from(from);
                i128::from(g.max(0)).saturating_mul(3 * d2 * d2 + len * len)
            })
            .fold(0, i128::saturating_add);
        let r = (i128::from(at_mm) - i128::from(palm_mm)).abs().max(1);
        weight.min(moment / (12 * r * r))
    };
    whole.clamp(0, i128::from(i64::MAX)) as i64
}

/// Whether a weapon's blow at a meeting has all of it behind it (call 6):
/// it has a soft zone (`soft`: a fist, a glove; a punch has the arm behind
/// it), or its point travels within `thrust_cos` of its own axis
/// (`axis_cos_pm`, [`Meeting::axis_cos_pm`]). Any weapon, pointed or not.
pub fn in_line(soft: bool, axis_cos_pm: i32, thrust_cos: i64) -> bool {
    soft || i64::from(axis_cos_pm) >= thrust_cos
}

/// A cut's drive (Stop 1, call 6), thousandths: `1 + (R − 1) × drive_pm`,
/// `R` the attack row's force (`attack_force`) over the same weapon's
/// default-grip light row's (`light_force`); 1000 when that row has no
/// force (missing), never below 0. A blow in line takes 1000 instead and
/// does not call this. `drive_pm` is `clash.drive_pm` as stored.
pub fn drive_pm(attack_force: i32, light_force: i32, drive_pm: i64) -> i64 {
    if light_force <= 0 {
        return 1000;
    }
    let (a, l) = (i128::from(attack_force), i128::from(light_force));
    (1000 + (a - l) * i128::from(drive_pm) / l).clamp(0, i128::from(i64::MAX)) as i64
}

/// What a weapon's blow brings before the roll and the force it already
/// takes (call 6), thousandths of momentum: `behind_g` grams at
/// `speed_mm_s` (at most `max_speed`, thousandths of mm/s as
/// `clash.max_speed_mm_s` is stored; negatives count as 0), over
/// [`G_MM_S_PER_PM`], times `drive_pm` thousandths ([`drive_pm`]; 1000 in
/// line). One division at the end, in i128: at the largest plausible
/// figures (42 000 g behind, 100 000 mm/s, a drive of 5681) the product
/// is about 2.4 × 10¹³, far inside even `i64`; beyond anything plausible
/// it saturates and is held to `i64::MAX` rather than wrapping.
pub fn swung(behind_g: i64, speed_mm_s: i64, max_speed: i64, drive_pm: i64) -> i64 {
    let speed = i128::from(speed_mm_s.max(0)).min(i128::from(max_speed.max(0)) / 1000);
    let v = i128::from(behind_g.max(0))
        .saturating_mul(speed)
        .saturating_mul(i128::from(drive_pm.max(0)))
        / (i128::from(G_MM_S_PER_PM) * 1000);
    v.min(i128::from(i64::MAX)) as i64
}

/// How nearly a struck point must travel with a blow to count as moving
/// with it (ruling M5), thousandths of the cosine of the angle between the
/// two travels: above this it is not swinging against the blow. A
/// constant, not a tuning value.
pub const WITH_COS_PM: i64 = 500;

/// Whether a struck point moving at `point_mm_s` swings against a blow
/// whose travel is `dir` ([`Meeting::dir`]; ruling M5): it moves, and it
/// does not clearly move with the blow, that is the cosine of the angle
/// between the two travels is not above [`WITH_COS_PM`]. A point that does
/// not move never swings; a blow that did not move (`dir` zero) is met by
/// any moving point. Integers: dot > 0 and dot² × 1000² > cos² × |p|² ×
/// |dir|², in i128 (the largest a line carries: |p|² at most about
/// 1.4 × 10¹⁹ in all, summed over the three axes; |dir|² about 10⁶ for a
/// unit direction in thousandths, at most 3 × 10⁶; times 1000², about
/// 4 × 10³¹ at most, far inside it).
pub fn swings_against(point_mm_s: [i64; 3], dir: [i32; 3]) -> bool {
    let p = point_mm_s.map(i128::from);
    let d = dir.map(i128::from);
    let pp: i128 = (0..3).map(|i| p[i] * p[i]).sum();
    if pp == 0 {
        return false;
    }
    let dot: i128 = (0..3).map(|i| p[i] * d[i]).sum();
    let dd: i128 = (0..3).map(|i| d[i] * d[i]).sum();
    let with = dot > 0
        && dot * dot * 1_000_000 > i128::from(WITH_COS_PM) * i128::from(WITH_COS_PM) * pp * dd;
    !with
}

/// The velocity of the point `along_pm` (0 the base, 1000 the tip;
/// clamped) of a weapon whose base moves at `base_mm_s` and tip at
/// `tip_mm_s`: the two mixed linearly, mm/s, truncated toward zero.
pub fn point_velocity(base_mm_s: [i32; 3], tip_mm_s: [i32; 3], along_pm: i32) -> [i64; 3] {
    let along = i64::from(along_pm.clamp(0, 1000));
    [0, 1, 2].map(|i| {
        let (b, t) = (i64::from(base_mm_s[i]), i64::from(tip_mm_s[i]));
        b + (t - b) * along / 1000
    })
}

/// A weapon as the clash weighs it (stage 3D-2, call 6): its `parts` as
/// (from_mm, to_mm, grams), held at `palm_mm` (both measured from its base,
/// as [`behind_g`] takes them), its blade `length_mm` long (the last zone's
/// end: where a meeting's per mille along it is measured), `arms` arms
/// driving it (ruling M2: a punch, bare or gloved, has one; a weapon in two
/// hands two), the force of the attack it swings and of its default-grip
/// `light` row (the drive, [`drive_pm`]), and `soft` when it has a soft
/// zone (a fist, a glove: always in line).
#[derive(Clone, Copy, Debug)]
pub struct Wielded<'a> {
    pub parts: &'a [(i32, i32, i64)],
    pub palm_mm: i32,
    pub length_mm: i32,
    pub arms: u8,
    pub attack_force: i32,
    pub light_force: i32,
    pub soft: bool,
}

/// What `w` brings at the point `at_pm` along its blade (0 its base, 1000
/// its tip) travelling `speed_mm_s` (negatives count as 0, at most
/// `max_speed_mm_s`), `axis_cos_pm` of the way along its own axis
/// ([`Meeting::axis_cos_pm`]), before any roll or force, thousandths of
/// momentum (call 6): the weight behind that point ([`behind_g`]; in line
/// ([`in_line`]) the whole weapon and `arm_g` per arm) × the speed ÷
/// [`G_MM_S_PER_PM`] × the drive (1000 in line, else [`drive_pm`] at
/// `clash.drive_pm`). The charge is not in it: a charged swing already
/// travels faster.
pub fn swung_by(w: &Wielded<'_>, at_pm: i32, axis_cos_pm: i32, speed_mm_s: i64, k: &Knobs) -> i64 {
    let line = in_line(w.soft, axis_cos_pm, k.thrust_cos);
    let at_mm = i64::from(at_pm.clamp(0, 1000)) * i64::from(w.length_mm.max(0)) / 1000;
    let behind = behind_g(w.parts, w.palm_mm, at_mm as i32, line, w.arms, k.arm_g);
    let drive = if line {
        1000
    } else {
        drive_pm(w.attack_force, w.light_force, k.drive_pm)
    };
    swung(behind, speed_mm_s, k.max_speed_mm_s, drive)
}

/// What a blow by `w` brings to a clash at meeting `m` (call 6),
/// thousandths of momentum: [`swung_by`] at the point of its blade that met
/// (`m.blade_pm`), at that point's speed in the sent path (`m.speed_mm_s`)
/// plus the attacker's own speed (`body_speed_mm_s`, when positive), times
/// the roll (`roll_pm`) and the force the starting momentum already takes
/// (`force_pm`: an opened target, a winded attacker), thousandths each.
pub fn blow(
    w: &Wielded<'_>,
    m: &Meeting,
    body_speed_mm_s: i32,
    roll_pm: i32,
    force_pm: i64,
    k: &Knobs,
) -> i64 {
    let speed = i64::from(m.speed_mm_s.max(0)) + i64::from(body_speed_mm_s.max(0));
    let v = i128::from(swung_by(w, m.blade_pm, m.axis_cos_pm, speed, k));
    let v = v * i128::from(roll_pm.max(0)) / 1000;
    let v = if force_pm == 1000 {
        v
    } else {
        v.saturating_mul(i128::from(force_pm.max(0))) / 1000
    };
    v.clamp(0, i128::from(i64::MAX)) as i64
}

/// What a struck weapon `w` swinging against a blow brings (call 6,
/// ruling M5: [`swings_against`]),
/// thousandths of momentum, before its wind: [`swung_by`] at the meeting's
/// place along it (`along_pm`), at the speed of that point of it
/// (`point_mm_s`, [`point_velocity`]), in line when that travel runs within
/// `strike.thrust_cos` of its own axis (`axis`, base to tip), with no roll.
/// Measured in f64, as [`meeting`] is; integers out.
pub fn struck_swing(
    w: &Wielded<'_>,
    along_pm: i32,
    point_mm_s: [i64; 3],
    axis: [i32; 3],
    k: &Knobs,
) -> i64 {
    let v = point_mm_s.map(|c| c as f64);
    let a = axis.map(f64::from);
    let vlen = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let alen = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    let axis_cos_pm = if vlen > 0.0 && alen > 0.0 {
        ((v[0] * a[0] + v[1] * a[1] + v[2] * a[2]).abs() / (vlen * alen) * 1000.0)
            .round()
            .min(1000.0) as i32
    } else {
        0
    };
    let speed = vlen.round().min(i64::MAX as f64) as i64;
    swung_by(w, along_pm, axis_cos_pm, speed, k)
}

/// The momentum a met weapon `w` that is itself moving (the force model,
/// slice 3: [`WeaponState::Live`]) carries along a blow's travel `dir`
/// ([`Meeting::dir`], a unit vector × 1000), thousandths, signed: + with
/// the blow (moving away from it), − into it. Its point at the meeting
/// (`along_pm`) moves at `point_mm_s` ([`point_velocity`]); only the share
/// of that along `dir` meets the blow, and the weight behind that point
/// ([`swung_by`]: in line when the point travels within
/// `strike.thrust_cos` of its own `axis`, else the weapon's moment over
/// r², at most all of it) carries it, with no drive (a live weapon is in
/// no attack). 0 for a point at rest. Pure.
pub fn moving_own(
    w: &Wielded<'_>,
    along_pm: i32,
    point_mm_s: [i64; 3],
    axis: [i32; 3],
    dir: [i32; 3],
    k: &Knobs,
) -> i64 {
    let dot: i128 = (0..3)
        .map(|i| i128::from(point_mm_s[i]) * i128::from(dir[i]))
        .sum();
    let dd: i128 = (0..3).map(|i| i128::from(dir[i]) * i128::from(dir[i])).sum();
    if dot == 0 || dd == 0 {
        return 0;
    }
    // (the share along the blow's travel, mm/s: dir is a unit × 1000, but
    // divide by its own length so a rounded one does not stretch it)
    let along = dot / isqrt_i128(dd).max(1);
    let speed = i64::try_from(along.unsigned_abs()).unwrap_or(i64::MAX);
    let own = struck_swing(
        &Wielded {
            attack_force: w.light_force,
            ..*w
        },
        along_pm,
        point_mm_s,
        axis,
        k,
    );
    // (struck_swing is at the point's whole speed; scale to the share
    // along the blow)
    let whole = {
        let p = point_mm_s.map(|c| c as f64);
        (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt()
    };
    if whole <= 0.0 {
        return 0;
    }
    let part = (own as f64 * (speed as f64 / whole).min(1.0)).round() as i64;
    if along > 0 { part } else { -part }
}

fn isqrt_i128(n: i128) -> i128 {
    if n <= 0 {
        return 0;
    }
    let mut x = (n as f64).sqrt() as i128;
    while x * x > n {
        x -= 1;
    }
    while (x + 1) * (x + 1) <= n {
        x += 1;
    }
    x
}

/// What a carried weapon that is itself moving brings to a blow (the
/// force model, slice 3; "every meeting of weapons counts"): the blow and
/// the met weapon exchange momentum, so the met point's own momentum
/// along the blow (`own_along`, [`moving_own`]: − into the blow) counts
/// with the hold its holder's arm has on it (`brought`, what it brings at
/// rest: [`brings`] of a carried one). A weapon swept into the blow brings
/// more; one moving away with it less (none, past its own hold: it is
/// simply carried off). At rest (`own_along` 0) it is exactly `brought`.
/// The sum then is [`resolve`]'s, unchanged: this is the total momentum of
/// the two along the blow against the hold, the inelastic rule. Pure.
pub fn moving_brings(brought: i64, own_along: i64) -> i64 {
    (i128::from(brought.max(0)) - i128::from(own_along)).clamp(0, i128::from(i64::MAX)) as i64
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

/// The `shield.*` tuning values (stage 3D-3), as stored: how long an edge
/// a yielding face stopped is held in it at most (thousandths of a ms),
/// and the share of what a point lost going through such a face that it
/// keeps (thousandths).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ShieldKnobs {
    pub bite_ms: i64,
    pub pierce_pm: i64,
}

impl ShieldKnobs {
    /// The values as committed in `r`.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<ShieldKnobs> {
        Ok(ShieldKnobs {
            bite_ms: tuning::value_in(r, "shield.bite_ms")?,
            pierce_pm: tuning::value_in(r, "shield.pierce_pm")?,
        })
    }
}

/// What of a striking weapon meets a face (stage 3D-3): its point, its
/// edge, or neither (blunt).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lead {
    Point,
    Edge,
    Blunt,
}

/// What of `weapon` (the shape it strikes with) meets at `blade_pm` along
/// its blade (0 its base, 1000 its tip; the blade is `length_mm` long, its
/// last zone's end), travelling `axis_cos_pm` of the way along its own
/// axis ([`Meeting::axis_cos_pm`]): the zone there ([`Weapon::zone_at`])
/// leads with its point when it is `pointed` and the blow is in line by
/// the travel alone (at least `thrust_cos`; a soft zone does not make it
/// so), else with its edge when its contact is `Edged`, else blunt. Off
/// the weapon, blunt.
pub fn lead(
    weapon: &crate::schema::Weapon,
    length_mm: i32,
    blade_pm: i32,
    axis_cos_pm: i32,
    thrust_cos: i64,
) -> Lead {
    let at_mm = i64::from(blade_pm.clamp(0, 1000)) * i64::from(length_mm.max(0)) / 1000;
    let Some(zone) = weapon.zone_at(at_mm as i32) else {
        return Lead::Blunt;
    };
    if zone.pointed && in_line(false, axis_cos_pm, thrust_cos) {
        Lead::Point
    } else if zone.contact == crate::schema::Contact::Edged {
        Lead::Edge
    } else {
        Lead::Blunt
    }
}

/// The part of `weapon` that covers `at_mm` from its base (the first, in
/// order, with `from_mm <= at_mm < to_mm`, or one ending exactly there:
/// the tip). `None` where no part is (the bare fist has none).
pub fn part_at(weapon: &crate::schema::Weapon, at_mm: i32) -> Option<&crate::schema::Part> {
    weapon
        .parts
        .iter()
        .find(|p| p.from_mm <= at_mm && at_mm < p.to_mm)
        .or_else(|| weapon.parts.iter().find(|p| p.to_mm == at_mm))
}

/// Whether a weapon of `attacker`'s material cuts a face of `face`'s
/// (stage 3D-3): the attacker's yield in shear (`shear_y`) is above what
/// the face takes to be sheared through (`shear_f`).
pub fn cuts(attacker: &ItemMaterial, face: &ItemMaterial) -> bool {
    attacker.shear_y > face.shear_f
}

/// How much longer an edge a yielding face stopped is held (stage 3D-3),
/// whole ms: `bite_ms` (thousandths of a ms, as `shield.bite_ms` is
/// stored) × the lesser of the `blow` and what the shield `brought` ÷
/// `brought`; 0 when `brought` is 0. Negatives count as 0.
pub fn bite_ms(blow: i64, brought: i64, bite_ms: i64) -> i64 {
    if brought <= 0 {
        return 0;
    }
    let taken = i128::from(blow.max(0).min(brought));
    (i128::from(bite_ms.max(0)) * taken / (i128::from(brought) * 1000)) as i64
}

/// What a point that went through a yielding face keeps (stage 3D-3),
/// thousandths of its momentum: `left_pm` plus `pierce_pm` thousandths of
/// what it lost (`1000 − left_pm`). Both are held to 0..=1000.
pub fn pierced(left_pm: i64, pierce_pm: i64) -> i64 {
    let left = left_pm.clamp(0, 1000);
    left + (1000 - left) * pierce_pm.clamp(0, 1000) / 1000
}

#[cfg(test)]
mod tests {
    use super::*;

    const KNOBS: Knobs = Knobs {
        carried_pm: 11,
        two_hands_pm: 1300,
        tip_pm: 500,
        even_pm: 150,
        give_ms: 250_000,
        thrust_cos: 820,
        arm_g: 6000,
        drive_pm: 1000,
        max_speed_mm_s: 40_000_000,
    };

    /// A broadsword-like solid lying along +x from the origin, 900 mm.
    fn sword() -> Solid {
        Solid {
            base: [0, 0, 0],
            tip: [900, 0, 0],
            zones: vec![(0, 900, 2)],
            hands: 1,
            plate: None,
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

    /// Stage 3D-2: a carried weapon brings `carried_pm` thousandths of
    /// momentum per gram (the sword, 1169 g: 12 859), before its hands and
    /// leverage; a light cut at the tip of a sword going 10 m/s (305 g ×
    /// 10 000 mm/s ÷ 100 = 30 500) goes through it.
    #[test]
    fn a_carried_weapon_brings_a_small_share_of_its_weight() {
        assert_eq!(carried(1169, &KNOBS), 12_859);
        assert_eq!(carried(1486, &KNOBS), 16_346);
        assert_eq!(carried(0, &KNOBS), 0);
        assert_eq!(carried(-5, &KNOBS), 0);
        assert_eq!(brings(State::Carried, 12_859, 1, 0, &KNOBS), 12_859);
        let sword = broadsword();
        let cut = swung(
            behind_g(&sword, -120, 900, false, 1, 6000),
            10_000,
            40_000_000,
            1000,
        );
        assert_eq!(cut, 30_500);
        assert!(matches!(
            resolve(cut, carried(1169, &KNOBS), &KNOBS),
            Outcome::Through { .. }
        ));
    }

    /// Two hands multiply a carried weapon's share and a guard's by
    /// `two_hands_pm`; both fall linearly to `tip_pm` at the tip.
    #[test]
    fn two_hands_and_the_lever_apply_to_a_carried_weapon_and_a_guard() {
        let c = carried(1000, &KNOBS);
        assert_eq!(c, 11_000);
        assert_eq!(brings(State::Carried, c, 2, 0, &KNOBS), 14_300);
        assert_eq!(brings(State::Carried, c, 1, 1000, &KNOBS), 5_500);
        assert_eq!(brings(State::Carried, c, 1, 500, &KNOBS), 8_250);
        assert_eq!(brings(State::Carried, c, 2, 500, &KNOBS), 10_725);
        let guard = State::Guarding { own: 400_000 };
        assert_eq!(brings(guard, c, 1, 0, &KNOBS), 400_000);
        assert_eq!(brings(guard, c, 2, 0, &KNOBS), 520_000);
        assert_eq!(brings(guard, c, 1, 1000, &KNOBS), 200_000);
        assert_eq!(brings(guard, c, 2, 500, &KNOBS), 390_000);
        // a guard at the carried share brings what a carried weapon does
        assert_eq!(
            brings(State::Guarding { own: c }, 0, 1, 300, &KNOBS),
            brings(State::Carried, c, 1, 300, &KNOBS)
        );
    }

    /// A struck weapon swinging against the blow brings its own as given:
    /// no hands, no lever, nothing of the carried share.
    #[test]
    fn a_swinging_weapon_brings_its_own_as_given() {
        let swing = State::Swinging { own: 100_000 };
        for hands in [1, 2] {
            for along in [0, 500, 1000] {
                assert_eq!(brings(swing, 12_859, hands, along, &KNOBS), 100_000);
            }
        }
        assert_eq!(brings(State::Swinging { own: -5 }, 12_859, 1, 0, &KNOBS), 0);
    }

    /// The blow: [`swung_by`] at the blade's point that met and its speed
    /// plus the body's (when positive), × the roll and the force.
    #[test]
    fn a_blow_takes_its_point_its_speed_the_roll_and_the_force() {
        let sword = broadsword();
        let w = Wielded {
            parts: &sword,
            palm_mm: -120,
            length_mm: 900,
            arms: 1,
            attack_force: 88,
            light_force: 88,
            soft: false,
        };
        let m = Meeting {
            instant: 0,
            sample_pm: 500,
            along_pm: 500,
            dir: [0, 0, -1000],
            axis_cos_pm: 0,
            across_pm: 1000,
            blade_pm: 1000,
            speed_mm_s: 10_000,
        };
        assert_eq!(swung_by(&w, 1000, 0, 10_000, &KNOBS), 30_500);
        assert_eq!(blow(&w, &m, 0, 1000, 1000, &KNOBS), 30_500);
        assert_eq!(blow(&w, &m, 0, 1150, 1000, &KNOBS), 35_075);
        assert_eq!(blow(&w, &m, 0, 1000, 1500, &KNOBS), 45_750);
        assert_eq!(blow(&w, &m, 2_000, 1000, 1000, &KNOBS), 36_600);
        assert_eq!(blow(&w, &m, -2_000, 1000, 1000, &KNOBS), 30_500);
        // the heavy row drives a cut 5.681 times as hard at drive_pm 1000,
        // and not at all harder at 0
        let heavy = Wielded {
            attack_force: 500,
            ..w
        };
        assert_eq!(blow(&heavy, &m, 0, 1000, 1000, &KNOBS), 173_270);
        let flat = Knobs {
            drive_pm: 0,
            ..KNOBS
        };
        assert_eq!(blow(&heavy, &m, 0, 1000, 1000, &flat), 30_500);
        // in line (a stab): the whole sword and one arm, no drive
        let stab = Meeting {
            axis_cos_pm: 1000,
            ..m
        };
        assert_eq!(blow(&heavy, &stab, 0, 1000, 1000, &KNOBS), 716_900);
    }

    /// A struck swing: the point's speed is its velocity's length, and it
    /// is in line when that runs along the weapon's own axis.
    #[test]
    fn a_struck_swing_is_weighed_from_its_points_travel() {
        let sword = broadsword();
        let w = Wielded {
            parts: &sword,
            palm_mm: -120,
            length_mm: 900,
            arms: 2,
            attack_force: 88,
            light_force: 88,
            soft: false,
        };
        // across its axis (+x): a cut at 10 m/s (6 000, 8 000)
        assert_eq!(
            struck_swing(&w, 1000, [0, 6000, 8000], [900, 0, 0], &KNOBS),
            30_500
        );
        // along it: in line, the whole sword and two arms
        assert_eq!(
            struck_swing(&w, 1000, [10_000, 0, 0], [900, 0, 0], &KNOBS),
            1_316_900
        );
        assert_eq!(struck_swing(&w, 1000, [0, 0, 0], [900, 0, 0], &KNOBS), 0);
    }

    #[test]
    fn a_path_that_misses_the_solid_has_no_meeting() {
        // beyond the tip
        assert_eq!(
            meeting(&sweep(1000.0, 300.0, -300.0, 9), 400, &BLADE, &sword()),
            None
        );
        // behind the base (the handle is not part of the solid)
        assert_eq!(
            meeting(&sweep(-30.0, 300.0, -300.0, 9), 400, &BLADE, &sword()),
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
        assert_eq!(meeting(&high, 400, &BLADE, &sword()), None);
        // too short a path
        assert_eq!(
            meeting(&sweep(450.0, 0.0, 0.0, 2)[..1], 400, &BLADE, &sword()),
            None
        );
    }

    #[test]
    fn the_first_meeting_wins() {
        // swept across the sword at its middle, from +z to −z: met at the
        // half-way sample, travelling −z
        let path = sweep(450.0, 300.0, -300.0, 9);
        let m = meeting(&path, 400, &BLADE, &sword()).expect("met");
        assert!((480..=500).contains(&m.sample_pm), "{m:?}");
        assert_eq!(m.along_pm, 500);
        assert_eq!(m.dir, [0, 0, -1000]);
        // swept back and forth across it: the first crossing, not the second
        let mut there_and_back = path.clone();
        there_and_back.extend(sweep(450.0, -300.0, 300.0, 9).into_iter().skip(1));
        let back = meeting(&there_and_back, 400, &BLADE, &sword()).expect("met");
        assert!(back.sample_pm < 300, "{back:?}");
        assert_eq!(back.dir, [0, 0, -1000]);
        // near the tip: the meeting says so
        let tip = meeting(&sweep(800.0, 300.0, -300.0, 9), 400, &BLADE, &sword()).unwrap();
        assert_eq!(tip.along_pm, 889);
        // the blade's thickness counts: a sweep ending 3 mm short of the
        // sword's axis still meets it (2 + 2 mm), one ending 5 mm short
        // does not
        assert!(meeting(&sweep(450.0, 300.0, 3.0, 9), 400, &BLADE, &sword()).is_some());
        assert!(meeting(&sweep(450.0, 300.0, 5.0, 9), 400, &BLADE, &sword()).is_none());
        // samples far apart still cannot jump a thin blade
        assert!(meeting(&sweep(450.0, 3000.0, -3000.0, 2), 400, &BLADE, &sword()).is_some());
        // the instant is the carving's: the first instant at or after the
        // meeting (9 samples, 75 mm apart: 8 instants per interval; met at
        // the start of interval 4, instant 32)
        assert_eq!(m.instant, 32);
    }

    /// A blade travelling along its own axis at the meeting is in line
    /// (`axis_cos_pm` 1000); one swept across it is not (0).
    #[test]
    fn a_thrust_travels_along_its_own_axis() {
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
        let m = meeting(&thrust, 400, &BLADE, &sword()).expect("met");
        assert_eq!(m.axis_cos_pm, 1000);
        assert!(in_line(false, m.axis_cos_pm, KNOBS.thrust_cos));
        // swept across: a cut
        let cut = meeting(&sweep(450.0, 300.0, -300.0, 9), 400, &BLADE, &sword()).expect("met");
        assert_eq!(cut.axis_cos_pm, 0);
        assert!(!in_line(false, cut.axis_cos_pm, KNOBS.thrust_cos));
    }

    /// How squarely a blow meets the struck solid: straight across it
    /// 1000, along it 0, at 45° about 707, and a blade that did not move
    /// 1000.
    #[test]
    fn meeting_reports_how_squarely() {
        // swept across the sword (travel −z, the sword along x)
        let across = meeting(&sweep(450.0, 300.0, -300.0, 9), 400, &BLADE, &sword()).unwrap();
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
        let m = meeting(&along, 400, &BLADE, &sword()).unwrap();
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
        let m = meeting(&slant, 400, &BLADE, &sword()).unwrap();
        assert!((705..=709).contains(&m.across_pm), "{m:?}");
        // standing still on the sword
        let still = vec![
            Sample {
                base: [450.0, -450.0, 0.0],
                tip: [450.0, 450.0, 0.0],
            };
            2
        ];
        let m = meeting(&still, 400, &BLADE, &sword()).unwrap();
        assert_eq!(m.across_pm, 1000);
    }

    // -- stage 3D-2, Task 4: the meeting's speed, the weight behind a point

    /// A tip moving 100 mm over 10 ms across a still bar: the meeting is at
    /// the blade's tip (`blade_pm` 1000), travelling 10 000 mm/s (within
    /// 2 %); the same sweep over 20 ms is half as fast.
    #[test]
    fn the_meeting_says_how_fast_and_where_on_the_blade() {
        // the blade stands along +y from a still base at y −900 to its tip
        // at y 0, the tip sweeping along z from +50 to −50 across the
        // sword lying along x at y 0
        let path = vec![
            Sample {
                base: [450.0, -900.0, 0.0],
                tip: [450.0, 0.0, 50.0],
            },
            Sample {
                base: [450.0, -900.0, 0.0],
                tip: [450.0, 0.0, -50.0],
            },
        ];
        let m = meeting(&path, 10, &BLADE, &sword()).expect("met");
        assert_eq!(m.blade_pm, 1000, "{m:?}");
        assert!((9_800..=10_200).contains(&m.speed_mm_s), "{m:?}");
        let slow = meeting(&path, 20, &BLADE, &sword()).expect("met");
        assert!((4_900..=5_100).contains(&slow.speed_mm_s), "{slow:?}");
        // the middle sweep of the earlier tests: 600 mm over 8 intervals of
        // 400 / 8 ms, 1500 mm/s, met half way along the blade
        let mid = meeting(&sweep(450.0, 300.0, -300.0, 9), 400, &BLADE, &sword()).unwrap();
        assert_eq!((mid.blade_pm, mid.speed_mm_s), (500, 1500), "{mid:?}");
        // a blade met near its base
        let near: Vec<Sample> = sweep(450.0, 300.0, -300.0, 9)
            .into_iter()
            .map(|s| Sample {
                base: [s.base[0], -100.0, s.base[2]],
                tip: [s.tip[0], 800.0, s.tip[2]],
            })
            .collect();
        let m = meeting(&near, 400, &BLADE, &sword()).unwrap();
        assert!((105..=118).contains(&m.blade_pm), "{m:?}");
    }

    /// A blade that does not move meets with no speed; a span of 0 counts
    /// as 1 ms and does not divide by zero.
    #[test]
    fn a_still_blade_has_no_speed() {
        let still = vec![
            Sample {
                base: [450.0, -450.0, 0.0],
                tip: [450.0, 450.0, 0.0],
            };
            2
        ];
        let m = meeting(&still, 400, &BLADE, &sword()).unwrap();
        assert_eq!((m.speed_mm_s, m.blade_pm), (0, 500), "{m:?}");
        let m = meeting(&still, 0, &BLADE, &sword()).unwrap();
        assert_eq!(m.speed_mm_s, 0);
        let moving = meeting(&sweep(450.0, 300.0, -300.0, 9), 0, &BLADE, &sword()).unwrap();
        assert_eq!(moving.speed_mm_s, 600_000);
    }

    /// Every field the meeting had before this stage is what it was at
    /// 7aeb0c0, for each case of the meeting tests above (literals
    /// recorded from that code), whatever the span.
    #[test]
    fn the_meetings_other_fields_are_unchanged() {
        let path = sweep(450.0, 300.0, -300.0, 9);
        let mut there_and_back = path.clone();
        there_and_back.extend(sweep(450.0, -300.0, 300.0, 9).into_iter().skip(1));
        let thrust: Vec<Sample> = (0..9)
            .map(|i| {
                let y = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [450.0, y - 900.0, 0.0],
                    tip: [450.0, y, 0.0],
                }
            })
            .collect();
        let along: Vec<Sample> = (0..9)
            .map(|i| {
                let x = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [x, -450.0, 0.0],
                    tip: [x, 450.0, 0.0],
                }
            })
            .collect();
        let slant: Vec<Sample> = (0..9)
            .map(|i| {
                let t = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [450.0 + t, -450.0, -t],
                    tip: [450.0 + t, 450.0, -t],
                }
            })
            .collect();
        let still = vec![
            Sample {
                base: [450.0, -450.0, 0.0],
                tip: [450.0, 450.0, 0.0],
            };
            2
        ];
        // (instant, sample_pm, along_pm, dir, axis_cos_pm, across_pm)
        type Before = (usize, i32, i32, [i32; 3], i32, i32);
        let cases: [(&str, Vec<Sample>, Before); 9] = [
            ("middle", path, (32, 493, 500, [0, 0, -1000], 0, 1000)),
            (
                "there and back",
                there_and_back,
                (32, 246, 500, [0, 0, -1000], 0, 1000),
            ),
            (
                "tip",
                sweep(800.0, 300.0, -300.0, 9),
                (32, 493, 889, [0, 0, -1000], 0, 1000),
            ),
            (
                "3 mm short",
                sweep(450.0, 300.0, 3.0, 9),
                (32, 1000, 500, [0, 0, -1000], 0, 1000),
            ),
            (
                "far apart",
                sweep(450.0, 3000.0, -3000.0, 2),
                (32, 499, 500, [0, 0, -1000], 0, 1000),
            ),
            ("thrust", thrust, (32, 493, 500, [0, 1000, 0], 1000, 1000)),
            ("along", along, (32, 493, 0, [1000, 0, 0], 0, 0)),
            ("slant", slant, (44, 495, 497, [707, 0, -707], 0, 707)),
            ("still", still, (0, 0, 500, [0, 0, 0], 0, 1000)),
        ];
        for (name, p, before) in cases {
            for span in [1, 400, 30_000] {
                let m = meeting(&p, span, &BLADE, &sword()).expect(name);
                assert_eq!(
                    (
                        m.instant,
                        m.sample_pm,
                        m.along_pm,
                        m.dir,
                        m.axis_cos_pm,
                        m.across_pm
                    ),
                    before,
                    "{name} at {span} ms"
                );
            }
        }
    }

    /// A weapon's parts as `behind_g` takes them: (from, to, grams), the
    /// grams worked out as the arms seed works them out
    /// ([`crate::arms::part_g`]) from (from, to, width, thickness,
    /// density).
    fn parts_g(parts: &[(i32, i32, i32, i32, i32)]) -> Vec<(i32, i32, i64)> {
        parts
            .iter()
            .map(|&(from_mm, to_mm, width_mm, thickness_mm, density)| {
                let part = crate::schema::Part {
                    name: "part".into(),
                    from_mm,
                    to_mm,
                    width_mm,
                    thickness_mm,
                    material: "any".into(),
                };
                (from_mm, to_mm, crate::arms::part_g(&part, density))
            })
            .collect()
    }

    const STEEL: i32 = 7850;
    const IRON: i32 = 7700;
    const WOOD: i32 = 700;

    /// The broadsword of the seed (call 2), held 120 mm behind its base.
    fn broadsword() -> Vec<(i32, i32, i64)> {
        parts_g(&[
            (-150, -120, 28, 28, STEEL),
            (-120, -10, 30, 24, WOOD),
            (-10, 0, 160, 10, STEEL),
            (0, 900, 38, 3, STEEL),
        ])
    }

    /// The mace of the seed, held 120 mm behind its base.
    fn mace() -> Vec<(i32, i32, i64)> {
        parts_g(&[(-160, 520, 26, 26, WOOD), (520, 700, 29, 29, IRON)])
    }

    /// The spear of the seed, held at its base.
    fn spear() -> Vec<(i32, i32, i64)> {
        parts_g(&[(-800, 1300, 28, 28, WOOD), (1300, 1600, 32, 5, STEEL)])
    }

    fn weight(parts: &[(i32, i32, i64)]) -> i64 {
        parts.iter().map(|p| p.2).sum()
    }

    /// In line, the whole weapon is behind the point wherever it is, and
    /// the arm for each hand on it.
    #[test]
    fn the_whole_weapon_is_behind_a_thrust() {
        let (sword, spear) = (broadsword(), spear());
        assert_eq!((weight(&sword), weight(&spear)), (1169, 1528));
        for at in [0, 225, 675, 900] {
            assert_eq!(behind_g(&sword, -120, at, true, 1, 0), 1169);
            assert_eq!(behind_g(&sword, -120, at, true, 1, 6000), 7169);
            assert_eq!(behind_g(&sword, -120, at, true, 2, 6000), 13_169);
        }
        assert_eq!(behind_g(&spear, 0, 1600, true, 2, 6000), 13_528);
        assert_eq!(behind_g(&spear, 0, 1600, true, 1, 6000), 7528);
        // a negative arm adds nothing
        assert_eq!(behind_g(&spear, 0, 1600, true, 2, -5), 1528);
    }

    /// Out of line, less of a blade is behind a point the nearer it is to
    /// the tip: the sword has all 1169 g a quarter along its blade, 502 g
    /// at three quarters and 305 g at its tip (call 6, within 2 g).
    #[test]
    fn less_of_a_blade_is_behind_a_point_nearer_its_tip() {
        let sword = broadsword();
        let at = |mm| behind_g(&sword, -120, mm, false, 1, 6000);
        let near = |got: i64, want: i64| (got - want).abs() <= 2;
        assert!(near(at(225), 1169), "{}", at(225));
        assert!(near(at(675), 502), "{}", at(675));
        assert!(near(at(900), 305), "{}", at(900));
        // falling all the way out
        let mut last = i64::MAX;
        for mm in (0..=900).step_by(50) {
            assert!(at(mm) <= last, "{mm}: {} after {last}", at(mm));
            last = at(mm);
        }
        // the arm is not behind a cut, nor are the hands
        assert_eq!(at(675), behind_g(&sword, -120, 675, false, 2, 0));
    }

    /// A mace has its head behind it: all 1486 g up to three quarters of
    /// its length, 989 g at its end.
    #[test]
    fn a_mace_has_its_head_behind_it() {
        let mace = mace();
        assert_eq!(weight(&mace), 1486);
        for mm in [0, 175, 350, 525] {
            assert_eq!(behind_g(&mace, -120, mm, false, 1, 6000), 1486, "{mm}");
        }
        let end = behind_g(&mace, -120, 700, false, 1, 6000);
        assert!((987..=991).contains(&end), "{end}");
    }

    /// Out of line, nothing behind a point is more than the weapon, nor
    /// below 0, wherever the point and the palm are (a point at the palm
    /// counts 1 mm from it); no parts, nothing behind.
    #[test]
    fn nothing_behind_exceeds_the_weapon() {
        for (parts, palm) in [(broadsword(), -120), (mace(), -120), (spear(), 0)] {
            let w = weight(&parts);
            for at in (-1000..=2000).step_by(25) {
                let b = behind_g(&parts, palm, at, false, 2, 6000);
                assert!((0..=w).contains(&b), "{at}: {b} of {w}");
            }
            assert_eq!(behind_g(&parts, palm, palm, false, 1, 0), w);
        }
        assert_eq!(behind_g(&[], 0, 500, false, 1, 6000), 0);
        // the bare fist: no parts, the arm alone in line
        assert_eq!(behind_g(&[], 0, 90, true, 1, 6000), 6000);
        // the most any figures could be: no overflow, held to i64
        let huge = [
            (i32::MIN, i32::MAX, i64::MAX),
            (i32::MIN, i32::MAX, i64::MAX),
        ];
        let b = behind_g(&huge, i32::MAX, i32::MIN, false, 255, i64::MAX);
        assert!((0..=i64::MAX).contains(&b));
        assert_eq!(behind_g(&huge, 0, 0, true, 255, i64::MAX), i64::MAX);
    }

    /// A punch (a soft zone) is in line whichever way it travels; anything
    /// else only within `thrust_cos` of its own axis.
    #[test]
    fn a_punch_is_in_line() {
        assert!(in_line(true, 0, 820));
        assert!(in_line(true, 1000, 820));
        assert!(in_line(false, 820, 820));
        assert!(in_line(false, 1000, 820));
        assert!(!in_line(false, 819, 820));
        assert!(!in_line(false, 0, 820));
    }

    /// Drive: a blow in line takes 1000 (the caller does not ask); a cut
    /// takes `1 + (R − 1) × drive_pm`, `R` the row's force over the
    /// light's: the sword's heavy 5.68, its light in two hands 1.33, its
    /// light 1; half the knob, half the way; 1000 with no light row.
    #[test]
    fn drive_is_one_in_line_and_the_rows_ratio_in_a_cut() {
        // the seeded broadsword rows: light 88, heavy 500, light-2h 117
        assert_eq!(drive_pm(500, 88, 1000), 5681);
        assert_eq!(drive_pm(117, 88, 1000), 1329);
        assert_eq!(drive_pm(88, 88, 1000), 1000);
        assert_eq!(drive_pm(500, 88, 500), 3340);
        assert_eq!(drive_pm(500, 0, 1000), 1000);
        assert_eq!(drive_pm(500, -3, 1000), 1000);
        // a row weaker than the light drives less, never below 0
        assert_eq!(drive_pm(44, 88, 1000), 500);
        assert_eq!(drive_pm(-1000, 88, 1000), 0);
        // in line it is not asked: the whole sum is at drive 1000
        let sword = broadsword();
        let thrust = swung(
            behind_g(&sword, -120, 900, true, 1, 0),
            10_000,
            40_000_000,
            1000,
        );
        assert_eq!(thrust, 116_900);
    }

    /// At no knob a cut's drive is 1 whatever the rows (option (a)).
    #[test]
    fn drive_at_no_knob_is_one() {
        for (a, l) in [(500, 88), (117, 88), (88, 88), (1047, 187), (1, 1000)] {
            assert_eq!(drive_pm(a, l, 0), 1000, "{a}/{l}");
        }
    }

    /// Grams times mm/s over a hundred is thousandths of momentum, times
    /// the drive; and the largest plausible figures cannot overflow: a 2 kg
    /// item with two arms at the knob's most (20 000 g each) at the speed
    /// cap's most (100 m/s) and the largest drive a seeded pair of rows
    /// gives (about 5.7), and far beyond, held to `i64`.
    #[test]
    fn swung_is_grams_times_speed_over_a_hundred() {
        assert_eq!(G_MM_S_PER_PM, 100);
        assert_eq!(swung(1169, 10_000, 40_000_000, 1000), 116_900);
        assert_eq!(swung(305, 18_400, 40_000_000, 1000), 56_120);
        assert_eq!(swung(305, 18_400, 40_000_000, 5681), 318_817);
        assert_eq!(swung(0, 18_400, 40_000_000, 1000), 0);
        assert_eq!(swung(1169, 0, 40_000_000, 1000), 0);
        assert_eq!(swung(1169, -5000, 40_000_000, 1000), 0);
        assert_eq!(swung(-1, 5000, 40_000_000, 1000), 0);
        // the largest plausible: (2000 + 2 × 20 000) g × 100 000 mm/s ×
        // 5681 / 100 000, exact
        let most = swung(42_000, 100_000, 100_000_000, 5681);
        assert_eq!(most, 42_000 * 100_000 / 100 * 5681 / 1000);
        assert_eq!(most, 238_602_000);
        // far beyond anything plausible, held to i64 rather than wrapping
        assert_eq!(swung(i64::MAX, i64::MAX, i64::MAX, i64::MAX), i64::MAX);
        assert_eq!(swung(i64::MAX, 1000, i64::MAX, 1000), i64::MAX);
        let k = i64::MAX / 1000;
        assert_eq!(swung(k, 100, i64::MAX, 1000), k);
    }

    /// The speed counted is held to `max_speed` (thousandths of mm/s, as
    /// the knob is stored).
    #[test]
    fn speed_is_held_to_the_most() {
        assert_eq!(
            swung(1000, 60_000, 40_000_000, 1000),
            swung(1000, 40_000, 40_000_000, 1000)
        );
        assert_eq!(swung(1000, 60_000, 40_000_000, 1000), 400_000);
        assert_eq!(swung(1000, 39_000, 40_000_000, 1000), 390_000);
        assert_eq!(swung(1000, 60_000, 0, 1000), 0);
        assert_eq!(swung(1000, 60_000, -1, 1000), 0);
    }

    /// Ruling M5: a struck point that moves counts as swinging against the
    /// blow unless it clearly moves with it, its travel within
    /// [`WITH_COS_PM`] (cos above 0.5) of the attacker's; a point that does
    /// not move never does; the point's velocity is the base's and the
    /// tip's mixed by where it is.
    #[test]
    fn a_struck_point_swings_unless_it_clearly_moves_with_the_blow() {
        let dir = [0, 0, -1000];
        // against it, square to it, and crossing at cos 0.2: swinging
        assert!(swings_against([0, 0, 5000], dir));
        assert!(swings_against([5000, 0, 0], dir));
        assert!(swings_against([4899, 0, -1000], dir));
        // cos 0.49 swings, cos 0.51 is with the blow
        // (the boundary, cos exactly 0.5, is pinned in its own test)
        assert!(swings_against([8717, 0, -4900], dir));
        assert!(!swings_against([8603, 0, -5100], dir));
        // with it at cos 0.8 and straight with it: not swinging
        assert!(!swings_against([600, 0, -800], dir));
        assert!(!swings_against([0, 0, -5000], dir));
        // no travel: not swinging; an attacker that did not move: swinging
        assert!(!swings_against([0, 0, 0], dir));
        assert!(swings_against([0, 0, 5000], [0, 0, 0]));
        assert!(swings_against([3000, 0, 1], [-707, 0, 707]));
        // the largest velocities a line can carry do not overflow
        let most = i64::from(i32::MAX);
        assert!(swings_against([most, most, most], [-1000, -1000, -1000]));
        assert!(!swings_against([most, most, most], [1000, 1000, 1000]));
        assert!(!swings_against(
            [-most, -most, -most],
            [-1000, -1000, -1000]
        ));
        // the point's velocity
        let (base, tip) = ([-3650, -420, 1210], [-9810, -2140, 3320]);
        assert_eq!(point_velocity(base, tip, 0), [-3650, -420, 1210]);
        assert_eq!(point_velocity(base, tip, 1000), [-9810, -2140, 3320]);
        assert_eq!(point_velocity(base, tip, 500), [-6730, -1280, 2265]);
        assert_eq!(point_velocity(base, tip, 2000), [-9810, -2140, 3320]);
        assert_eq!(point_velocity(base, tip, -5), [-3650, -420, 1210]);
        let ends = [i32::MIN, i32::MAX, 0];
        assert_eq!(
            point_velocity(ends, [i32::MAX, i32::MIN, 0], 1000),
            [i64::from(i32::MAX), i64::from(i32::MIN), 0]
        );
    }

    /// Ruling M5's boundary: "clearly with the blow" is a cosine strictly
    /// above [`WITH_COS_PM`], so a struck point whose travel makes a cosine
    /// of exactly 0.5 with the blow's still swings against it. Integer
    /// travels that give exactly 0.5: the blow along (0, 1, 1), the point
    /// along (1, 1, 0) (dot 1 over √2 × √2).
    #[test]
    fn a_struck_point_at_exactly_cos_one_half_still_swings() {
        let dir = [0, 1000, 1000];
        let exact = [5000, 5000, 0];
        // the cosine is exactly 0.5: dot² × 1000² = 0.5² × |p|² × |dir|²
        let dot: i128 = 5000 * 1000;
        let (pp, dd): (i128, i128) = (5000 * 5000 * 2, 1000 * 1000 * 2);
        assert_eq!(dot * dot * 1_000_000, 500 * 500 * pp * dd);
        assert!(swings_against(exact, dir));
        assert!(swings_against(exact.map(|v| v * 7), dir));
        // a hair more with the blow (cos just above 0.5): not swinging;
        // a hair less: swinging
        assert!(!swings_against([5000, 5001, 0], dir));
        assert!(swings_against([5001, 5000, 0], dir));
    }
    // -- stage 3D-3, Task 4: a blade meets a plate

    /// A plate in the plane z 0 with `outline`'s corners (x, y), half
    /// thickness `half`; its line from (0, low) to (0, high) and one zone
    /// as a plate row has.
    fn flat(outline: &[[i32; 2]], half: i32) -> Solid {
        let low = outline.iter().map(|p| p[1]).min().unwrap();
        let high = outline.iter().map(|p| p[1]).max().unwrap();
        Solid {
            base: [0, low, 0],
            tip: [0, high, 0],
            zones: vec![(0, high - low, half)],
            hands: 1,
            plate: Some(PlateAt {
                corners: outline.iter().map(|p| [p[0], p[1], 0]).collect(),
                half_mm: half,
            }),
        }
    }

    /// A board 400 wide and 600 tall, 14 mm thick.
    const BOARD: [[i32; 2]; 4] = [[-200, -300], [200, -300], [200, 300], [-200, 300]];

    fn board() -> Solid {
        flat(&BOARD, 7)
    }

    /// The round shield's outline (`arms`), a plate 14 mm thick.
    const ROUND: [[i32; 2]; 16] = [
        [300, 0],
        [277, 114],
        [212, 212],
        [114, 277],
        [0, 300],
        [-114, 277],
        [-212, 212],
        [-277, 114],
        [-300, 0],
        [-277, -114],
        [-212, -212],
        [-114, -277],
        [0, -300],
        [114, -277],
        [212, -212],
        [277, -114],
    ];

    /// The buckler's outline (`arms`, stage 3D-3b), a plate 4 mm thick.
    const BUCKLER: [[i32; 2]; 16] = [
        [160, 0],
        [147, 61],
        [113, 113],
        [61, 147],
        [0, 160],
        [-61, 147],
        [-113, 113],
        [-147, 61],
        [-160, 0],
        [-147, -61],
        [-113, -113],
        [-61, -147],
        [0, -160],
        [61, -147],
        [113, -113],
        [147, -61],
    ];

    /// A blade standing along z at (x, y), its tip leading, driven along
    /// −z from the tip at `z0` to `z1` in `n` samples.
    fn stab(x: f32, y: f32, z0: f32, z1: f32, n: usize) -> Vec<Sample> {
        (0..n)
            .map(|i| {
                let z = z0 + (z1 - z0) * i as f32 / (n - 1) as f32;
                let back = if z1 < z0 { 900.0 } else { -900.0 };
                Sample {
                    base: [x, y, z + back],
                    tip: [x, y, z],
                }
            })
            .collect()
    }

    /// The tip's z at a meeting of a [`stab`] path from `z0` to `z1`.
    fn tip_at(m: &Meeting, z0: f32, z1: f32) -> f32 {
        z0 + (z1 - z0) * m.sample_pm as f32 / 1000.0
    }

    #[test]
    fn a_blade_through_the_face_meets_it() {
        let path = stab(0.0, 0.0, 40.0, -40.0, 61);
        let m = meeting(&path, 400, &BLADE, &board()).expect("met");
        // 7 + 2 mm from the plane, within the samples' 1.33 mm (the fine
        // step) and the sample_pm's truncation (0.08 mm)
        let z = tip_at(&m, 40.0, -40.0);
        assert!((7.6..=9.0).contains(&z), "{z} {m:?}");
        assert_eq!(m.across_pm, 1000, "{m:?}");
        assert_eq!(m.along_pm, 0);
        assert_eq!(m.blade_pm, 1000);
        assert_eq!(m.dir, [0, 0, -1000]);
        assert_eq!(m.axis_cos_pm, 1000);
        // the round plate alike
        let m = meeting(&path, 400, &BLADE, &flat(&ROUND, 7)).expect("met");
        assert!((7.6..=9.0).contains(&tip_at(&m, 40.0, -40.0)), "{m:?}");
    }

    #[test]
    fn a_blade_past_the_rim_misses() {
        // the nearest edge is x 200; both half thicknesses 9 mm
        let outside = stab(200.0 + 9.0 + 10.0, 0.0, 40.0, -40.0, 61);
        assert_eq!(meeting(&outside, 400, &BLADE, &board()), None);
        let inside = stab(190.0, 0.0, 40.0, -40.0, 61);
        let m = meeting(&inside, 400, &BLADE, &board()).expect("met");
        assert!((7.6..=9.0).contains(&tip_at(&m, 40.0, -40.0)), "{m:?}");
        // past the top edge (y 300) and past a corner alike
        let above = stab(0.0, 319.0, 40.0, -40.0, 61);
        assert_eq!(meeting(&above, 400, &BLADE, &board()), None);
        let corner = stab(214.0, 314.0, 40.0, -40.0, 61);
        assert_eq!(meeting(&corner, 400, &BLADE, &board()), None);
        // just within reach of the rim: met by the edge
        let grazing = stab(207.0, 0.0, 40.0, -40.0, 61);
        assert!(meeting(&grazing, 400, &BLADE, &board()).is_some());
    }

    /// The buckler (stage 3D-3b): its nearest edge on the line y 0 is its
    /// corner (160, 0); both half thicknesses 2 + 2 mm. A stroke along the
    /// normal 10 mm outside that reach misses; 10 mm inside the edge, it
    /// meets the face.
    #[test]
    fn a_blade_past_the_bucklers_rim_misses() {
        let buckler = flat(&BUCKLER, 2);
        let outside = stab(160.0 + 4.0 + 10.0, 0.0, 40.0, -40.0, 61);
        assert_eq!(meeting(&outside, 400, &BLADE, &buckler), None);
        let inside = stab(150.0, 0.0, 40.0, -40.0, 61);
        let m = meeting(&inside, 400, &BLADE, &buckler).expect("met");
        // 2 + 2 mm from the plane, within the samples' 1.33 mm and the
        // sample_pm's truncation
        let z = tip_at(&m, 40.0, -40.0);
        assert!((2.6..=4.0).contains(&z), "{z} {m:?}");
        assert_eq!(m.across_pm, 1000, "{m:?}");
        // past the top corner (0, 160) alike
        let above = stab(0.0, 160.0 + 4.0 + 10.0, 40.0, -40.0, 61);
        assert_eq!(meeting(&above, 400, &BLADE, &buckler), None);
        let below_top = stab(0.0, 150.0, 40.0, -40.0, 61);
        assert!(meeting(&below_top, 400, &BLADE, &buckler).is_some());
    }

    #[test]
    fn a_blade_sliding_along_the_face_meets_it_glancing() {
        // a blade lying along y over the face, travelling along +x and
        // sinking 1 mm in 20 onto it from 30 mm above
        let path: Vec<Sample> = (0..41)
            .map(|i| {
                let x = -400.0 + 800.0 * i as f32 / 40.0;
                let z = 30.0 - (x + 400.0) / 20.0;
                Sample {
                    base: [x, -450.0, z],
                    tip: [x, 450.0, z],
                }
            })
            .collect();
        let m = meeting(&path, 400, &BLADE, &board()).expect("met");
        assert!(m.across_pm < 100, "{m:?}");
        assert_eq!(m.along_pm, 0);
    }

    #[test]
    fn a_blade_from_behind_meets_the_back_of_the_plate() {
        let path = stab(0.0, 0.0, -40.0, 40.0, 61);
        let m = meeting(&path, 400, &BLADE, &board()).expect("met");
        let z = tip_at(&m, -40.0, 40.0);
        assert!((-9.0..=-7.6).contains(&z), "{z} {m:?}");
        assert_eq!((m.across_pm, m.dir), (1000, [0, 0, 1000]));
    }

    /// A turning blade: its base slides along +y over the board (1000 mm
    /// over the path) while its tip sinks along −z past the board's edge
    /// (x 250, beyond the edge at 200), so it first meets the plate near
    /// its tip, at the rim. `across_pm` is taken from the travel of the
    /// blade's point that meets it, the same travel (`dir`) the
    /// blade-on-blade meeting reads: neither the tip's (straight into the
    /// face, 1000), nor the base's (along it, 0), nor the middle's.
    #[test]
    fn a_turning_blade_meets_the_plate_with_its_meeting_points_travel() {
        let n = 81;
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let t = i as f32 / (n - 1) as f32;
                Sample {
                    base: [-650.0, -500.0 + 1000.0 * t, 40.0],
                    tip: [250.0, 0.0, 40.0 - 80.0 * t],
                }
            })
            .collect();
        let m = meeting(&path, 400, &BLADE, &board()).expect("met");
        // the meeting point, s along the blade: its travel is s of the
        // tip's (80 along −z) and 1 − s of the base's (1000 along +y)
        let s = f64::from(m.blade_pm) / 1000.0;
        let (z, y) = (80.0 * s, 1000.0 * (1.0 - s));
        let want = (z / (z * z + y * y).sqrt() * 1000.0).round() as i32;
        let mid = (40.0f64 / (40.0f64.powi(2) + 500.0f64.powi(2)).sqrt() * 1000.0).round() as i32;
        println!("{m:?}: the point's {want}, the tip's 1000, the base's 0, the middle's {mid}");
        assert!((900..990).contains(&m.blade_pm), "{m:?}");
        assert!((m.across_pm - want).abs() <= 2, "{m:?} {want}");
        // and it is |dir · normal| (the normal is ±z)
        assert!((m.across_pm - m.dir[2].abs()).abs() <= 2, "{m:?}");
        assert!(m.across_pm < 950 && m.across_pm > mid + 100, "{m:?}");
    }

    #[test]
    fn a_path_that_starts_touching_meets_at_once() {
        // the blade already through the plate at sample 0
        let path = stab(0.0, 0.0, -50.0, -350.0, 9);
        let m = meeting(&path, 400, &BLADE, &board()).expect("met");
        assert_eq!((m.instant, m.sample_pm), (0, 0), "{m:?}");
        // still, through it: met, square (no travel)
        let still = vec![path[0]; 2];
        let m = meeting(&still, 400, &BLADE, &board()).expect("met");
        assert_eq!(
            (m.instant, m.sample_pm, m.across_pm, m.speed_mm_s),
            (0, 0, 1000, 0)
        );
    }

    /// The exact distance from a point to the round plate's middle polygon
    /// (in the plane z 0): over it, its height; else the distance to the
    /// nearest edge.
    fn to_round(p: [f64; 3]) -> f64 {
        let c: Vec<[f64; 2]> = ROUND.iter().map(|q| q.map(f64::from)).collect();
        let n = c.len();
        let inside = (0..n).all(|i| {
            let (a, b) = (c[i], c[(i + 1) % n]);
            (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0.0
        });
        if inside {
            return p[2].abs();
        }
        let mut best = f64::INFINITY;
        for i in 0..n {
            let (a, b) = (c[i], c[(i + 1) % n]);
            let d = [b[0] - a[0], b[1] - a[1]];
            let t = (((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]))
                .clamp(0.0, 1.0);
            let q = [a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1], -p[2]];
            best = best.min((q[0] * q[0] + q[1] * q[1] + q[2] * q[2]).sqrt());
        }
        best
    }

    /// 2000 random segments, each held still: any further than both half
    /// thicknesses (2 + 7 mm) from the exact polygon at every one of 4000
    /// points along it (and so, the points 0.4 mm apart at most, by more
    /// than that) is not met; any that crosses the polygon's interior is.
    #[test]
    fn the_plate_is_never_larger_than_its_outline() {
        let plate = flat(&ROUND, 7);
        let mut seed: u64 = 0x05ee_d3d3;
        let mut rand = || {
            seed = seed
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((seed >> 33) as f64 / (1u64 << 31) as f64) * 2.0 - 1.0
        };
        let (mut met, mut missed, mut crossed) = (0, 0, 0);
        for _ in 0..2000 {
            let a = [rand() * 450.0, rand() * 450.0, rand() * 200.0];
            let b = [
                a[0] + rand() * 400.0,
                a[1] + rand() * 400.0,
                a[2] + rand() * 200.0,
            ];
            let sample = Sample {
                base: a.map(|v| v as f32),
                tip: b.map(|v| v as f32),
            };
            let (a, b) = (sample.base.map(f64::from), sample.tip.map(f64::from));
            let got = meeting(&[sample, sample], 400, &BLADE, &plate);
            let nearest = (0..=4000)
                .map(|i| to_round(lerp(a, b, f64::from(i) / 4000.0)))
                .fold(f64::INFINITY, f64::min);
            if nearest > 9.0 + 0.5 {
                assert_eq!(got, None, "{a:?} {b:?}: {nearest}");
                missed += 1;
            }
            // crossing the plane strictly over the polygon's interior
            if a[2] * b[2] < 0.0 {
                let t = a[2] / (a[2] - b[2]);
                let x = lerp(a, b, t);
                if to_round([x[0], x[1], 0.0]) == 0.0 && to_round([x[0], x[1], 1.0]) == 1.0 {
                    assert!(got.is_some(), "{a:?} {b:?}");
                    crossed += 1;
                }
            }
            met += usize::from(got.is_some());
        }
        assert!(
            missed > 1000 && crossed > 100 && met > crossed,
            "{missed} {crossed} {met}"
        );
    }

    /// A 2 mm blade (half 1 mm) at 40 m/s through the kite's 10 mm plate
    /// in three samples, none of them touching it, is still met; and
    /// through the buckler's 4 mm one (half thickness 2, stage 3D-3b).
    #[test]
    fn a_thin_blade_cannot_pass_a_thin_plate_unseen() {
        let kite = flat(
            &[
                [0, -700],
                [220, -250],
                [300, 150],
                [240, 400],
                [-240, 400],
                [-300, 150],
                [-220, -250],
            ],
            5,
        );
        let path: Vec<Sample> = [1037.0, 37.0, -963.0]
            .iter()
            .map(|&z| Sample {
                base: [-200.0, 0.0, z],
                tip: [200.0, 0.0, z],
            })
            .collect();
        let thin = [(0, 400, 1)];
        // 2000 mm in 50 ms
        let m = meeting(&path, 50, &thin, &kite).expect("met");
        assert_eq!(m.across_pm, 1000);
        assert!((39_000..=41_000).contains(&m.speed_mm_s), "{m:?}");
        let m = meeting(&path, 50, &thin, &flat(&BUCKLER, 2)).expect("met");
        assert_eq!(m.across_pm, 1000);
        assert!((39_000..=41_000).contains(&m.speed_mm_s), "{m:?}");
    }

    /// A solid with no plate meets as it did at 9f7ade9: two of the
    /// meeting tests' cases, every field (literals recorded from that
    /// code).
    #[test]
    fn a_segment_solid_meets_as_before() {
        let slant: Vec<Sample> = (0..9)
            .map(|i| {
                let t = -300.0 + 600.0 * i as f32 / 8.0;
                Sample {
                    base: [450.0 + t, -450.0, -t],
                    tip: [450.0 + t, 450.0, -t],
                }
            })
            .collect();
        assert_eq!(
            meeting(&sweep(450.0, 300.0, -300.0, 9), 400, &BLADE, &sword()),
            Some(Meeting {
                instant: 32,
                sample_pm: 493,
                along_pm: 500,
                dir: [0, 0, -1000],
                axis_cos_pm: 0,
                across_pm: 1000,
                blade_pm: 500,
                speed_mm_s: 1500,
            })
        );
        assert_eq!(
            meeting(&slant, 400, &BLADE, &sword()),
            Some(Meeting {
                instant: 44,
                sample_pm: 495,
                along_pm: 497,
                dir: [707, 0, -707],
                axis_cos_pm: 0,
                across_pm: 707,
                blade_pm: 500,
                speed_mm_s: 2121,
            })
        );
    }

    // --- the face's material (stage 3D-3) ---

    fn mat(shear_y: i32, shear_f: i32) -> ItemMaterial {
        ItemMaterial {
            density: 1000,
            shear_y,
            shear_f,
            impact_y: 0,
            impact_f: 0,
            absorb_pm: 0,
            keen_pm: 0,
            shatter_pm: 0,
            point_pm: 1000,
            spread_pm: 850,
        }
    }

    /// By the seeded numbers: steel's yield (400) is above wood's shear
    /// (95) and not iron's (480); wood (60) cuts neither; iron (320) cuts
    /// wood.
    #[test]
    fn steel_cuts_wood_and_not_iron() {
        let (steel, iron, wood) = (mat(400, 600), mat(320, 480), mat(60, 95));
        assert!(cuts(&steel, &wood));
        assert!(!cuts(&steel, &iron));
        assert!(!cuts(&wood, &wood));
        assert!(!cuts(&wood, &iron));
        assert!(cuts(&iron, &wood));
        assert!(!cuts(&iron, &iron));
        // (at exactly the face's shear, it does not)
        assert!(!cuts(&mat(95, 0), &wood));
        assert!(cuts(&mat(96, 0), &wood));
    }

    /// The bite runs with the blow over what the shield brought, all of
    /// `shield.bite_ms` at an equal blow or more, in whole ms.
    #[test]
    fn a_bite_holds_longer_the_harder_the_blow() {
        assert_eq!(bite_ms(0, 2000, 300_000), 0);
        assert_eq!(bite_ms(1000, 2000, 300_000), 150);
        assert_eq!(bite_ms(2000, 2000, 300_000), 300);
        assert_eq!(bite_ms(5000, 2000, 300_000), 300);
        // nothing brought, nothing held
        assert_eq!(bite_ms(5000, 0, 300_000), 0);
        assert_eq!(bite_ms(-5, 2000, 300_000), 0);
        // whole ms, truncated
        assert_eq!(bite_ms(1, 3, 1000), 0);
        assert_eq!(bite_ms(2, 3, 3000), 2);
        assert_eq!(bite_ms(1000, 2000, 0), 0);
    }

    /// A point through a yielding face keeps `pierce_pm` of what it lost.
    #[test]
    fn a_point_keeps_half_of_what_it_lost() {
        assert_eq!(pierced(400, 500), 700);
        assert_eq!(pierced(1000, 500), 1000);
        assert_eq!(pierced(0, 500), 500);
        assert_eq!(pierced(400, 0), 400);
        assert_eq!(pierced(400, 1000), 1000);
    }

    /// The zone at the meeting leads: the dagger's pointed edged zone with
    /// a point in line, an edge across; the spear's head a point in line
    /// and blunt across; the sword's edge an edge whatever its travel; the
    /// mace blunt.
    #[test]
    fn the_zone_at_the_meeting_leads() {
        use crate::schema::{Contact, Weapon, Zone};
        let z = |from_mm, to_mm, contact, pointed| Zone {
            from_mm,
            to_mm,
            contact,
            half_thickness_mm: 2,
            contact_area: 100,
            pointed,
            soft: false,
            spikes: 0,
            pierce_pm: 1000,
        };
        let w = |zones| Weapon {
            grip_mm: 100,
            length_mm: 1000,
            hands: 1,
            speed_pm: 1000,
            zones,
            parts: vec![],
            plate: None,
            parry_ms: 0,
        };
        let dagger = w(vec![z(0, 280, Contact::Edged, true)]);
        assert_eq!(lead(&dagger, 280, 900, 900, 820), Lead::Point);
        assert_eq!(lead(&dagger, 280, 900, 819, 820), Lead::Edge);
        assert_eq!(lead(&dagger, 280, 1000, 820, 820), Lead::Point);
        let spear = w(vec![
            z(0, 1300, Contact::Blunt, false),
            z(1300, 1600, Contact::Piercing, true),
        ]);
        assert_eq!(lead(&spear, 1600, 950, 1000, 820), Lead::Point);
        assert_eq!(lead(&spear, 1600, 950, 0, 820), Lead::Blunt);
        assert_eq!(lead(&spear, 1600, 500, 1000, 820), Lead::Blunt);
        let sword = w(vec![z(0, 900, Contact::Edged, false)]);
        assert_eq!(lead(&sword, 900, 500, 0, 820), Lead::Edge);
        assert_eq!(lead(&sword, 900, 500, 1000, 820), Lead::Edge);
        let mace = w(vec![
            z(0, 520, Contact::Blunt, false),
            z(520, 700, Contact::Blunt, false),
        ]);
        assert_eq!(lead(&mace, 700, 900, 1000, 820), Lead::Blunt);
    }

    /// A clash with no bite prints as the derived `Debug` printed it
    /// before stage 3D-3 (the recorded replies' fingerprints hash it); a
    /// bite is printed last.
    #[test]
    fn a_clash_without_a_bite_prints_as_before() {
        let c = Clash {
            attacker: 1,
            defender: 2,
            outcome: Outcome::Through { left_pm: 640 },
            at_pm: 412,
            left_pm: 640,
            dir: [0, -6, 1000],
            guard: None,
            parry: None,
            bite_ms: 0,
        };
        assert_eq!(
            format!("{c:?}"),
            "Clash { attacker: 1, defender: 2, outcome: Through { left_pm: 640 }, at_pm: 412, \
             left_pm: 640, dir: [0, -6, 1000], guard: None, parry: None }"
        );
        let c = Clash { bite_ms: 23, ..c };
        assert!(format!("{c:?}").ends_with("parry: None, bite_ms: 23 }"));
    }
}
