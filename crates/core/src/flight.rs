//! A missile's flight (`game/client/bow.js`'s `step`, `fly` and `blade`)
//! and, per stretch of it, its first touch on the bodies near it (what
//! `main.js`'s `bowFly` asks `Bout.firstTouch` body by body).
//!
//! Line for line the page's, with its numbers (see `js`).

use crate::contact::{self, Blade, Body, Reach, V3};
use crate::js;

pub const G: f64 = 9.81;
/// The longest step of a flight (`STEP_M`).
pub const STEP_M: f64 = 0.05;
const WATER_DRAG: f64 = 60.0;
const WATER_DRAG_MIN: f64 = 0.5;

/// Where a missile is and how fast it goes.
#[derive(Clone, Copy, Debug)]
pub struct State {
    pub p: V3,
    pub v: V3,
}

/// One step of `dt` s with drag `c` (a metre) in wind `wind` (`step`).
pub fn step(s: &State, dt: f64, c: f64, wind: Option<V3>) -> State {
    let (wx, wz) = wind.map_or((0.0, 0.0), |w| (w[0], w[2]));
    let (rx, rz) = (s.v[0] - wx, s.v[2] - wz);
    let sp = js::hypot3(rx, s.v[1], rz);
    let f = 1.0 / (1.0 + c * sp * dt);
    let v = [wx + rx * f, (s.v[1] - G * dt) * f, wz + rz * f];
    State { p: [s.p[0] + v[0] * dt, s.p[1] + v[1] * dt, s.p[2] + v[2] * dt], v }
}

/// The flight of `s` over `dt` in steps of at most STEP_M: (from, to) per
/// step (`fly`). `wet` (whether a point is under water), when given: a
/// step that goes in keeps `keep` of its speed; under water the drag is
/// WATER_DRAG times the air's.
pub fn fly(s: State, dt: f64, c: f64, mut wet: Option<&mut dyn FnMut(V3) -> bool>, keep: f64, wind: Option<V3>, out: &mut Vec<(State, State)>) {
    out.clear();
    let sp = js::max(1.0, js::hypot3(s.v[0], s.v[1], s.v[2]) + G * dt);
    let n = js::max(1.0, ((sp * dt) / STEP_M).ceil());
    let mut cur = s;
    let mut i = 0.0;
    while i < n {
        let inside = match wet.as_mut() {
            Some(w) => w(cur.p),
            None => false,
        };
        let w = if inside { None } else { wind };
        let mut next = step(&cur, dt / n, if inside { js::max(WATER_DRAG_MIN, c * WATER_DRAG) } else { c }, w);
        if !inside {
            if let Some(wf) = wet.as_mut() {
                if wf(next.p) {
                    let k = js::max(0.0, js::min(1.0, keep));
                    next.v = [next.v[0] * k, next.v[1] * k, next.v[2] * k];
                }
            }
        }
        out.push((cur, next));
        cur = next;
        i += 1.0;
    }
}

/// The missile as a blade: tail and tip for a tip at `p` flying along `v`
/// (`blade`; it thrusts).
pub fn blade(p: V3, v: V3, len: f64) -> Blade {
    let l = js::hypot3(v[0], v[1], v[2]);
    let l = if l == 0.0 || l.is_nan() { 1.0 } else { l };
    Blade { base: [p[0] - (v[0] / l) * len, p[1] - (v[1] / l) * len, p[2] - (v[2] / l) * len], tip: p }
}

/// For each step of a flight (`steps`, fly's) up to the first that touches
/// one: the first body (index into `bodies`: centre, radius, body) the
/// missile of length `len` touches in it and where (0..1], as `bowFly`
/// takes it (the least; the first body of equals); None for none.
pub fn touches(steps: &[(State, State)], len: f64, bodies: &[(V3, f64, &Body)], reach: &Reach, out: &mut Vec<Option<(f64, usize)>>) {
    out.clear();
    let mut indices = Vec::new();
    for (from, to) in steps {
        let (a, b) = (blade(from.p, from.v, len), blade(to.p, to.v, len));
        let samples = [a, b];
        let mut hit: Option<(f64, usize)> = None;
        for (i, &(c, r, body)) in bodies.iter().enumerate() {
            if !contact::is_near(&samples, c, r, reach) {
                continue;
            }
            // Tiny pieces are cheaper to scan. For larger bodies one
            // index serves every close pass of this flight, including
            // turns in wind and water, until the next placement.
            let u = if body.count < 256 {
                contact::first_touch(Some(&a), &b, body, reach, true)
            } else {
                if indices.is_empty() {
                    indices.resize_with(bodies.len(), || None);
                }
                let index = indices[i].get_or_insert_with(|| contact::FlightIndex::new(body));
                index.first_touch(&a, &b, reach)
            };
            if u >= 0.0 && hit.is_none_or(|h| u < h.0) {
                hit = Some((u, i));
            }
        }
        out.push(hit);
        if hit.is_some() {
            break;
        }
    }
}
