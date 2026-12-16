//! The helpless clone's body (`game/client/cower.js`): how its arms, head
//! and waist show the feet's helpless modes, "cower" (curled down, the arms
//! over the head, flinching) and "plead" (open hands raised, palms out,
//! trembling). Line for line; the record stays the page's for now and goes
//! in and out each call.

use crate::js;
use crate::rig::{Angles, Rig};

const COWER: [f64; 6] = [165.0, -9.0, -27.0, 75.0, 45.0, 0.0];
const FLINCH: [f64; 6] = [160.0, -9.0, -27.0, 100.0, 45.0, 0.0];
const PLEAD: [f64; 6] = [25.0, 51.0, 57.0, 136.0, 45.0, 0.0];
/// bend, neck, head, turn
const LEAN_COWER: [f64; 4] = [18.0, -10.0, -22.0, 18.0];
const LEAN_FLINCH: [f64; 4] = [24.0, -14.0, -28.0, 22.0];
const LEAN_PLEAD: [f64; 4] = [8.0, 8.0, 15.0, 0.0];
const RISE_MS: f64 = 250.0;
const FLINCH_RISE_MS: f64 = 80.0;
const FLINCH_FALL_MS: f64 = 400.0;
const TREMBLE_DEG: f64 = 1.5;
const TREMBLE_HZ: f64 = 6.0;
const OPEN_CURL: f64 = 5.0;

#[derive(Clone, Copy, Debug, Default)]
pub struct Cower {
    pub cower: f64,
    pub plead: f64,
    pub flinch: f64,
    pub phase: f64,
    pub side: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    None,
    Cower,
    Plead,
}

fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    js::max(lo, js::min(hi, x))
}
fn smooth(u: f64) -> f64 {
    u * u * (3.0 - 2.0 * u)
}

/// `Cower.create(seed)`: `seed` already a number (NaN counts as 0).
pub fn create(seed: f64) -> Cower {
    let s = js::sin(js::or0(seed) * 12.9898 + 78.233).abs() * 43758.5453;
    let r = s - s.floor();
    Cower { cower: 0.0, plead: 0.0, flinch: 0.0, phase: r * 2.0 * std::f64::consts::PI, side: if r < 0.5 { 1.0 } else { -1.0 } }
}

pub fn step(c: &mut Cower, mode: Mode, flinch: f64, frame_ms: f64) {
    let dt = js::max(0.0, js::or0(frame_ms));
    let k = dt / RISE_MS;
    let want = [(mode == Mode::Cower) as u8 as f64, (mode == Mode::Plead) as u8 as f64];
    let mut v = [c.cower, c.plead];
    for i in 0..2 {
        if v[i] > want[i] {
            v[i] = js::max(want[i], v[i] - k);
        }
    }
    for i in 0..2 {
        let other = v[1 - i];
        if v[i] < want[i] {
            v[i] = js::min(js::min(want[i], v[i] + k), 1.0 - other);
        }
    }
    c.cower = v[0];
    c.plead = v[1];
    let f = if mode == Mode::Cower { clamp(js::or0(flinch), 0.0, 1.0) } else { 0.0 };
    c.flinch = if f > c.flinch { js::min(f, c.flinch + dt / FLINCH_RISE_MS) } else { js::max(f, c.flinch - dt / FLINCH_FALL_MS) };
}

/// (cower, plead): the smoothstep of each progress.
pub fn weights(c: &Cower) -> (f64, f64) {
    (smooth(clamp(c.cower, 0.0, 1.0)), smooth(clamp(c.plead, 0.0, 1.0)))
}

fn target(w: (f64, f64), fl: f64, tr: f64, q: &mut [f64; 6]) -> f64 {
    let total = js::min(1.0, w.0 + w.1);
    if !(total > 0.0) {
        return 0.0;
    }
    for i in 0..6 {
        let cw = COWER[i] + (FLINCH[i] - COWER[i]) * fl;
        q[i] = (w.0 * cw + w.1 * PLEAD[i]) / (w.0 + w.1);
    }
    q[0] += tr;
    total
}

/// `Cower.pose` on angle set `a` (not lying: the page checks that). `works`
/// and `held` by side, 0 left, 1 right.
pub fn pose(rig: &Rig, a: &mut Angles, c: &Cower, works: [bool; 2], held: [bool; 2], t: f64) {
    let w = weights(c);
    let fl = clamp(c.flinch, 0.0, 1.0);
    let total = js::min(1.0, w.0 + w.1);
    if !(total > 0.0) {
        return;
    }
    let tremble = TREMBLE_DEG * w.1 * js::sin(2.0 * std::f64::consts::PI * TREMBLE_HZ * t + c.phase);
    let mut put = |j: Option<usize>, i: usize, v: f64, by: f64| {
        let Some(j) = j else { return };
        let Some(d) = rig.joints[j].dofs.get(i) else { return };
        let x = a.v[j][i];
        a.v[j][i] = clamp(x + (v - x) * by, d.lo, d.hi);
    };
    let mut q = [0.0; 6];
    for n in 0..2 {
        if !works[n] || held[n] {
            continue;
        }
        let by = target(w, fl, if n == 0 { tremble * 0.8 } else { tremble }, &mut q);
        let s = &rig.side[n];
        put(s.arm, 0, q[0], by);
        put(s.arm, 1, q[1], by);
        put(s.arm, 2, q[2], by);
        put(s.forearm, 0, q[3], by);
        put(s.hand, 0, q[4], by);
        put(s.hand, 1, q[5], by);
        if w.1 > 0.0 {
            put(s.fingers, 0, OPEN_CURL, w.1);
        }
    }
    let lean = |k: usize| {
        let cw = LEAN_COWER[k] + (LEAN_FLINCH[k] - LEAN_COWER[k]) * fl;
        (w.0 * cw + w.1 * LEAN_PLEAD[k]) / (w.0 + w.1)
    };
    put(rig.torso, 1, lean(0), total);
    put(rig.neck, 1, lean(1), total);
    put(rig.head, 1, lean(2) + tremble * 0.5, total);
    put(rig.head, 0, lean(3) * c.side, total);
}
