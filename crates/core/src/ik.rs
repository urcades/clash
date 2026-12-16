//! Inverse kinematics for the rig (`game/client/ik.js`): an analytic
//! two-bone solver, and a wanted rotation or bone direction turned into one
//! joint's dofs. Rotations are 3×3, column-major (m[c * 3 + r]). Angles out
//! are degrees, unclamped.

use crate::js::JsF64;
use crate::js::{self, hypot3};
use crate::rig::Joint;

pub type V3 = [f64; 3];
pub type M3 = [f64; 9];

const DEG: f64 = std::f64::consts::PI / 180.0;
const PI: f64 = std::f64::consts::PI;
/// A two-bone chain reaches this much of its length at most.
pub const REACH: f64 = 0.9995;
pub const ID: M3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

#[inline]
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
#[inline]
pub fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
#[inline]
pub fn norm(a: V3) -> V3 {
    let l = hypot3(a[0], a[1], a[2]);
    let l = if l == 0.0 || l.is_nan() { 1.0 } else { l };
    [a[0] / l, a[1] / l, a[2] / l]
}
#[inline]
fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}

pub fn mul(a: &M3, b: &M3) -> M3 {
    let mut o = [0.0; 9];
    for c in 0..3 {
        for r in 0..3 {
            o[3 * c + r] = a[r] * b[3 * c] + a[3 + r] * b[3 * c + 1] + a[6 + r] * b[3 * c + 2];
        }
    }
    o
}
pub fn tmul(a: &M3, b: &M3) -> M3 {
    let mut o = [0.0; 9];
    for c in 0..3 {
        for r in 0..3 {
            o[3 * c + r] = a[3 * r] * b[3 * c] + a[3 * r + 1] * b[3 * c + 1] + a[3 * r + 2] * b[3 * c + 2];
        }
    }
    o
}
#[inline]
pub fn apply(m: &M3, v: V3) -> V3 {
    [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]
}
#[inline]
pub fn tapply(m: &M3, v: V3) -> V3 {
    [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
}

/// A right-handed turn of `a` radians about coordinate axis i.
pub fn axis_turn(i: usize, a: f64) -> M3 {
    let (c, s) = (js::cos(a), js::sin(a));
    let mut m = ID;
    let (u, v) = ((i + 1) % 3, (i + 2) % 3);
    m[3 * u + u] = c;
    m[3 * u + v] = s;
    m[3 * v + u] = -s;
    m[3 * v + v] = c;
    m
}

/// A right-handed turn of `a` radians about the unit vector `k`.
pub fn axis_angle(k: V3, a: f64) -> M3 {
    let (c, s) = (js::cos(a), js::sin(a));
    let t = 1.0 - c;
    let [x, y, z] = norm(k);
    [t * x * x + c, t * x * y + s * z, t * x * z - s * y, t * x * y - s * z, t * y * y + c, t * y * z + s * x, t * x * z + s * y, t * y * z - s * x, t * z * z + c]
}

/// The rotation of joint `j` at dof angles `v` (degrees).
pub fn rotation(j: &Joint, v: &[f64]) -> M3 {
    let mut m: Option<M3> = None;
    for (k, d) in j.dofs.iter().enumerate() {
        let t = axis_turn(d.axis, d.sign * v[k] * DEG);
        m = Some(match m {
            Some(m) => mul(&m, &t),
            None => t,
        });
    }
    m.unwrap_or(ID)
}

fn excess(j: &Joint, v: &[f64]) -> f64 {
    let mut e = 0.0;
    for (k, d) in j.dofs.iter().enumerate() {
        e += js::max(js::max(0.0, d.lo - v[k]), v[k] - d.hi);
    }
    e
}

fn euler(r: &M3, i: usize, j: usize, k: usize) -> [[f64; 3]; 2] {
    let e = if (j + 3 - i) % 3 == 1 { 1.0 } else { -1.0 };
    let at = |r_: usize, c: usize| r[3 * c + r_];
    let p2 = (e * at(i, k)).jatan2(js::hypot(at(i, i), at(i, j)));
    let p1 = (-e * at(j, k)).jatan2(at(k, k));
    let p3 = (-e * at(i, j)).jatan2(at(i, i));
    [[p1, p2, p3], [wrap(p1 + PI), wrap(PI - p2), wrap(p3 + PI)]]
}

/// The dofs of joint `j` (degrees, into `out`) whose rotation is nearest `r`.
pub fn dofs(j: &Joint, r: &M3, out: &mut [f64]) {
    let d = &j.dofs;
    let n = d.len();
    let ax: Vec<usize> = d.iter().map(|x| x.axis).collect();
    if n == 1 {
        let i = ax[0];
        let (a, b) = ((i + 1) % 3, (i + 2) % 3);
        let at = |r_: usize, c: usize| r[3 * c + r_];
        out[0] = (at(b, a) - at(a, b)).jatan2(at(a, a) + at(b, b)) / (d[0].sign * DEG);
        return;
    }
    let k = if n == 3 { ax[2] } else { 3 - ax[0] - ax[1] };
    let mut best: Option<[f64; 3]> = None;
    let mut best_e = f64::INFINITY;
    for sol in euler(r, ax[0], ax[1], k) {
        let mut v = [0.0; 3];
        for m in 0..n {
            v[m] = sol[m] / (d[m].sign * DEG);
        }
        let e = excess(j, &v[..n]);
        if best.is_none() || e < best_e - 1e-9 {
            best = Some(v);
            best_e = e;
        }
    }
    let best = best.unwrap_or_default();
    out[..n].copy_from_slice(&best[..n]);
}

/// An orthonormal frame with y along `dir` and x toward `side`.
pub fn frame(dir: V3, side: Option<V3>) -> M3 {
    let y = norm(dir);
    let mut s = side.unwrap_or([1.0, 0.0, 0.0]);
    let proj = |s: V3| {
        let d = dot(s, y);
        [s[0] - y[0] * d, s[1] - y[1] * d, s[2] - y[2] * d]
    };
    let mut x = proj(s);
    if hypot3(x[0], x[1], x[2]) < 1e-9 {
        s = if y[0].abs() < 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 0.0, 1.0] };
        x = proj(s);
    }
    let x = norm(x);
    let z = cross(x, y);
    [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]]
}

fn turn_about(a: V3, v: V3, w: V3) -> f64 {
    let (dv, dw) = (dot(v, a), dot(w, a));
    let vp = [v[0] - a[0] * dv, v[1] - a[1] * dv, v[2] - a[2] * dv];
    let wp = [w[0] - a[0] * dw, w[1] - a[1] * dw, w[2] - a[2] * dw];
    dot(a, cross(vp, wp)).jatan2(dot(vp, wp))
}
#[inline]
fn clamp_dof(lo: f64, hi: f64, v: f64) -> f64 {
    if v < lo { lo } else if v > hi { hi } else { v }
}
#[inline]
fn unit(i: usize) -> V3 {
    let mut u = [0.0; 3];
    u[i] = 1.0;
    u
}
#[inline]
fn tmul_t(m: &M3) -> M3 {
    [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
}

/// The dofs of joint `j` (into `out`) that point a bone whose rest direction
/// is `rest` along `want` (`Ik.aim`).
pub fn aim(j: &Joint, rest: V3, want: V3, out: &mut [f64], rest_side: Option<V3>, want_side: Option<V3>) {
    let d = &j.dofs;
    let n = d.len();
    if n == 3 {
        let r = mul(&frame(want, want_side), &tmul_t(&frame(rest, rest_side)));
        dofs(j, &r, out);
        return;
    }
    let r = norm(rest);
    let w = norm(want);
    if n == 1 {
        out[0] = clamp_dof(d[0].lo, d[0].hi, turn_about(unit(d[0].axis), r, w) / (d[0].sign * DEG));
        return;
    }
    let (ia, ib) = (d[0].axis, d[1].axis);
    let (ea, eb) = (unit(ia), unit(ib));
    let (a_, b_, c_) = (dot(ea, r), dot(ea, cross(eb, r)), dot(ea, w));
    let rho = js::hypot(a_, b_);
    let base = b_.jatan2(a_);
    let spread = if rho > 1e-12 { js::max(-1.0, js::min(1.0, c_ / rho)).jacos() } else { 0.0 };
    let (mut vb, mut best_e) = (0.0f64, f64::INFINITY);
    for pb in [base + spread, base - spread] {
        let v = wrap(pb) / (d[1].sign * DEG);
        let e = js::max(js::max(0.0, d[1].lo - v), v - d[1].hi);
        if e < best_e - 1e-9 || ((e - best_e).abs() < 1e-9 && v.abs() < vb.abs()) {
            vb = v;
            best_e = e;
        }
    }
    vb = clamp_dof(d[1].lo, d[1].hi, vb);
    let mut va = clamp_dof(d[0].lo, d[0].hi, turn_about(ea, apply(&axis_turn(ib, d[1].sign * vb * DEG), r), w) / (d[0].sign * DEG));
    let wl = tapply(&axis_turn(ia, d[0].sign * va * DEG), w);
    vb = clamp_dof(d[1].lo, d[1].hi, turn_about(eb, r, wl) / (d[1].sign * DEG));
    va = clamp_dof(d[0].lo, d[0].hi, turn_about(ea, apply(&axis_turn(ib, d[1].sign * vb * DEG), r), w) / (d[0].sign * DEG));
    out[0] = va;
    out[1] = vb;
}

/// Two bones from `root` toward `target`, the middle joint toward `pole`:
/// (mid, end) (`Ik.twoBone`).
pub fn two_bone(root: V3, target: V3, l1: f64, l2: f64, pole: V3) -> (V3, V3) {
    let v = [target[0] - root[0], target[1] - root[1], target[2] - root[2]];
    let len = hypot3(v[0], v[1], v[2]);
    let u = if len > 1e-12 { [v[0] / len, v[1] / len, v[2] / len] } else { [0.0, -1.0, 0.0] };
    let d = js::max((l1 - l2).abs() + 1e-6, js::min(len, (l1 + l2) * REACH));
    let pd = dot(pole, u);
    let mut p = [pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd];
    if hypot3(p[0], p[1], p[2]) < 1e-9 {
        let f = frame(u, None);
        p = [f[0], f[1], f[2]];
    }
    let p = norm(p);
    let ca = js::max(-1.0, js::min(1.0, (l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d)));
    let sa = (1.0 - ca * ca).sqrt();
    let mid = [root[0] + u[0] * l1 * ca + p[0] * l1 * sa, root[1] + u[1] * l1 * ca + p[1] * l1 * sa, root[2] + u[2] * l1 * ca + p[2] * l1 * sa];
    let end = [root[0] + u[0] * d, root[1] + u[1] * d, root[2] + u[2] * d];
    (mid, end)
}
