//! ragdoll.js: a body on the ground as the rig's bones, each a rigid body
//! of its own voxels, held at the rig's joints within their limits. Line
//! for line (the page's order of operations kept, so the bots' limp bodies
//! fall as the page's did).

use super::place::Built;
use super::rig::Rig;
use clash_core::{js, vmath};

const DEG: f64 = std::f64::consts::PI / 180.0;
const PI: f64 = std::f64::consts::PI;

/// The `rag.*` knobs in the units used here.
#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub blow_speed: f64,
    pub land_ms: f64,
    pub push_share: f64,
    pub blow_share: f64,
    pub awake_max: f64,
    pub joint_damp: f64,
    pub iterations: f64,
    pub step_s: f64,
    pub water_drag: f64,
    pub freeze_ms: f64,
}

impl Default for Knobs {
    fn default() -> Knobs {
        Knobs { blow_speed: 3.0, land_ms: 300.0, push_share: 0.5, blow_share: 1.0, awake_max: 6.0, joint_damp: 6.0, iterations: 6.0, step_s: 1.0 / 120.0, water_drag: 2.0, freeze_ms: 2000.0 }
    }
}

impl Knobs {
    pub fn knob(&mut self, key: &str, value: f64) -> bool {
        let (slot, per): (&mut f64, f64) = match key {
            "rag.blow_speed" => (&mut self.blow_speed, 1e6),
            "rag.land_ms" => (&mut self.land_ms, 1000.0),
            "rag.push_share" => (&mut self.push_share, 1e6),
            "rag.blow_share" => (&mut self.blow_share, 1e6),
            "rag.awake_max" => (&mut self.awake_max, 1000.0),
            "rag.joint_damp" => (&mut self.joint_damp, 1000.0),
            "rag.iterations" => (&mut self.iterations, 1000.0),
            "rag.step_hz" => (&mut self.step_s, -1000.0),
            "rag.water_drag" => (&mut self.water_drag, 1000.0),
            "rag.freeze_ms" => (&mut self.freeze_ms, 1000.0),
            _ => return false,
        };
        let mut v = value / per.abs();
        if per < 0.0 {
            v = if v > 0.0 { 1.0 / v } else { f64::NAN };
        }
        if v.is_finite() {
            *slot = js::max(0.0, v);
        }
        true
    }
}

const WALL_KEEP: f64 = 0.4;
const FRICTION: f64 = 0.6;
const SLEEP_SPEED: f64 = 0.05;
const SLEEP_SPIN: f64 = 0.3;
const SLEEP_S: f64 = 0.4;
const MAX_STEPS: f64 = 6.0;
const WATER_KG_M3: f64 = 1000.0;

type Q = [f64; 4];
type V = [f64; 3];

fn qmul(a: &Q, b: &Q) -> Q {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] + a[1] * b[3] + a[2] * b[0] - a[0] * b[2],
        a[3] * b[2] + a[2] * b[3] + a[0] * b[1] - a[1] * b[0],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}
fn qconj(q: &Q) -> Q {
    [-q[0], -q[1], -q[2], q[3]]
}
fn or1(l: f64) -> f64 {
    if l == 0.0 || l.is_nan() {
        1.0
    } else {
        l
    }
}
fn hypot4(a: f64, b: f64, c: f64, d: f64) -> f64 {
    js::hypot_n(&[a, b, c, d])
}
fn qnorm(q: &Q) -> Q {
    let l = or1(hypot4(q[0], q[1], q[2], q[3]));
    [q[0] / l, q[1] / l, q[2] / l, q[3] / l]
}
fn rot(q: &Q, v: &V) -> V {
    let [x, y, z, w] = *q;
    let tx = 2.0 * (y * v[2] - z * v[1]);
    let ty = 2.0 * (z * v[0] - x * v[2]);
    let tz = 2.0 * (x * v[1] - y * v[0]);
    [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]
}
/// The rotation part of column-major 4×4 `m` at `o` as a quaternion.
pub fn quat_of_m(m: &[f64], o: usize) -> Q {
    let (m00, m11, m22) = (m[o], m[o + 5], m[o + 10]);
    let tr = m00 + m11 + m22;
    let q = if tr > 0.0 {
        let s = 2.0 * js::sqrt(tr + 1.0);
        [(m[o + 6] - m[o + 9]) / s, (m[o + 8] - m[o + 2]) / s, (m[o + 1] - m[o + 4]) / s, s / 4.0]
    } else if m00 > m11 && m00 > m22 {
        let s = 2.0 * js::sqrt(1.0 + m00 - m11 - m22);
        [s / 4.0, (m[o + 4] + m[o + 1]) / s, (m[o + 8] + m[o + 2]) / s, (m[o + 6] - m[o + 9]) / s]
    } else if m11 > m22 {
        let s = 2.0 * js::sqrt(1.0 + m11 - m00 - m22);
        [(m[o + 4] + m[o + 1]) / s, s / 4.0, (m[o + 9] + m[o + 6]) / s, (m[o + 8] - m[o + 2]) / s]
    } else {
        let s = 2.0 * js::sqrt(1.0 + m22 - m00 - m11);
        [(m[o + 8] + m[o + 2]) / s, (m[o + 9] + m[o + 6]) / s, s / 4.0, (m[o + 1] - m[o + 4]) / s]
    };
    qnorm(&q)
}
fn mat3(q: &Q) -> [f64; 9] {
    let [x, y, z, w] = *q;
    [
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y - z * w),
        2.0 * (x * z + y * w),
        2.0 * (x * y + z * w),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z - x * w),
        2.0 * (x * z - y * w),
        2.0 * (y * z + x * w),
        1.0 - 2.0 * (x * x + y * y),
    ]
}
fn clamp1(x: f64) -> f64 {
    js::max(-1.0, js::min(1.0, x))
}
fn euler(r: &[f64; 9], i: usize, j: usize, k: usize) -> V {
    let e = if (j + 3 - i) % 3 == 1 { 1.0 } else { -1.0 };
    let b = js::asin(clamp1(e * r[3 * i + k]));
    let a = vmath::atan2(-e * r[3 * j + k], r[3 * k + k]);
    let c = vmath::atan2(-e * r[3 * i + j], r[3 * i + i]);
    [a, b, c]
}
fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}

/// A joint's dof as the ragdoll reads it.
#[derive(Debug, Clone, Copy)]
struct Dof {
    axis: usize,
    sign: f64,
    lo: f64,
    hi: f64,
}

/// anglesOf(dofs, q): the dofs' angles (degrees, unclamped), of the two readings the one nearer its limits.
fn angles_of(dofs: &[Dof], q: &Q) -> Vec<f64> {
    let mut axes: Vec<usize> = dofs.iter().map(|d| d.axis).collect();
    let mut a = 0;
    while axes.len() < 3 {
        if !axes.contains(&a) {
            axes.push(a);
        }
        a += 1;
    }
    let e = euler(&mat3(q), axes[0], axes[1], axes[2]);
    let f = [wrap(e[0] + PI), wrap(PI - e[1]), wrap(e[2] + PI)];
    let read = |x: &V| -> Vec<f64> { dofs.iter().enumerate().map(|(n, d)| (x[n] / DEG) * d.sign).collect() };
    let off = |x: &V, v: &[f64]| -> f64 {
        let mut o = 0.0;
        for n in 0..3 {
            if n < dofs.len() {
                o += js::max(js::max(0.0, dofs[n].lo - v[n]), v[n] - dofs[n].hi);
            } else {
                o += x[n].abs() / DEG;
            }
        }
        o
    };
    let (ra, rb) = (read(&e), read(&f));
    if off(&f, &rb) < off(&e, &ra) {
        rb
    } else {
        ra
    }
}
fn clamp_dof(d: &Dof, x: f64) -> f64 {
    if x < d.lo {
        d.lo
    } else if x > d.hi {
        d.hi
    } else {
        x
    }
}

fn dirs() -> Vec<[f64; 3]> {
    let mut out = Vec::new();
    for x in -1..=1 {
        for y in -1..=1 {
            for z in -1..=1 {
                let n = i32::abs(x) + i32::abs(y) + i32::abs(z);
                if n == 1 || n == 3 {
                    out.push([f64::from(x), f64::from(y), f64::from(z)]);
                }
            }
        }
    }
    out
}

/// A bone's rods (ragdoll.js RODS): from, to, the radius at each; by the
/// right side's bones, the left's mirrored.
fn rods(id: &str) -> &'static [[f64; 8]] {
    match id {
        "head" => &[[0.0, 0.03, 0.02, 0.0, 0.12, 0.02, 0.075, 0.08]],
        "torso" => &[[-0.055, 0.02, 0.01, -0.06, 0.3, 0.01, 0.085, 0.095], [0.055, 0.02, 0.01, 0.06, 0.3, 0.01, 0.085, 0.095]],
        "hips" => &[[-0.05, 0.02, 0.0, 0.05, 0.02, 0.0, 0.095, 0.095]],
        "right-leg" => &[[0.0, -0.06, -0.01, 0.0, -0.38, 0.0, 0.075, 0.055]],
        "right-shin" => &[[0.0, -0.46, -0.015, 0.0, -0.78, -0.02, 0.055, 0.035]],
        "right-foot" => &[[0.0, 0.0, 0.0, 0.0, -0.03, 0.12, 0.035, 0.03]],
        "upper-right-arm" => &[[-0.015, -0.09, -0.01, -0.035, -0.25, -0.01, 0.05, 0.045]],
        "lower-right-arm" => &[[-0.005, -0.03, 0.01, -0.03, -0.23, 0.01, 0.035, 0.035]],
        "right-hand" => &[[0.0, -0.02, 0.0, -0.02, -0.08, 0.0, 0.03, 0.03]],
        "right-fingers" => &[[0.0, -0.01, 0.0, 0.0, -0.05, 0.0, 0.025, 0.02]],
        _ => &[],
    }
}
/// A rod's push parts two bones by at most this in one go (metres).
const PART_MOST: f64 = 0.003;

/// A rod of body `b`: its end and run in the body's frame, and in the world.
#[derive(Debug, Clone)]
struct Rod {
    b: usize,
    a: V,
    d: V,
    ra: f64,
    rb: f64,
    p: V,
    u: V,
}
/// The body kept out of itself: its rods, the pairs that may meet, and those near now.
#[derive(Debug, Clone, Default)]
struct Selves {
    rods: Vec<Rod>,
    pairs: Vec<(usize, usize)>,
    near: Vec<(usize, usize)>,
}

fn limb_of(id: &str) -> u8 {
    let side = u8::from(id.contains("right"));
    if id.contains("arm") || id.contains("hand") || id.contains("fingers") {
        1 + side
    } else if id.contains("leg") || id.contains("shin") || id.contains("foot") {
        3 + side
    } else {
        0
    }
}
/// rodsOf(rig, bodies).
fn rods_of(rig: &Rig, bodies: &[Body]) -> Selves {
    let mut out = Selves::default();
    let mut ids: Vec<&str> = Vec::new();
    for (b, body) in bodies.iter().enumerate() {
        let id = rig.bones[body.lead].id.as_str();
        let left = id.contains("left");
        let m = if left { -1.0 } else { 1.0 };
        let c = body.c0;
        for r in rods(&id.replace("left", "right")) {
            ids.push(id);
            out.rods.push(Rod { b, a: [m * r[0] - c[0], r[1] - c[1], r[2] - c[2]], d: [m * (r[3] - r[0]), r[4] - r[1], r[5] - r[2]], ra: r[6], rb: r[7], p: [0.0; 3], u: [0.0; 3] });
        }
    }
    for i in 0..ids.len() {
        for j in i + 1..ids.len() {
            let thigh = |x: &str| x.ends_with("-leg");
            if limb_of(ids[i]) == limb_of(ids[j]) || (ids[i] == "hips" && thigh(ids[j])) || (ids[j] == "hips" && thigh(ids[i])) {
                continue;
            }
            out.pairs.push((i, j));
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct Body {
    pub lead: usize,
    members: Vec<usize>,
    /// welded bones: (bone, q, t), in the order welded (a Map)
    weld: Vec<(usize, Q, V)>,
    q: Q,
    o: V,
    n: usize,
    c0: V,
    pts: Vec<f64>,
    pub x: V,
    pub v: V,
    pub w: V,
    px: V,
    pq: Q,
    pub m: f64,
    pub inertia: f64,
    pub r: f64,
    near: Vec<usize>,
    walled: bool,
}

impl Body {
    fn weld_of(&self, b: usize) -> Option<&(usize, Q, V)> {
        self.weld.iter().find(|w| w.0 == b)
    }
}

#[derive(Debug, Clone)]
struct Joint {
    c: usize,
    p: usize,
    key: Option<String>,
    dofs: Vec<Dof>,
    rc: V,
    rp: V,
    wq: Q,
    n: usize,
    axes: [usize; 3],
    par: f64,
}

#[derive(Debug, Clone, Default)]
struct Contact {
    b: usize,
    i: usize,
    n: V,
    s: V,
    dn: f64,
}

/// A blow it met: { speed, at, bone }.
#[derive(Debug, Clone, Copy)]
pub struct Blow {
    pub speed: f64,
    pub at: V,
    pub bone: usize,
}

/// Ragdoll.step's answer.
#[derive(Debug, Clone, Copy, Default)]
pub struct Stepped {
    pub touched: bool,
    pub blow: Option<Blow>,
    pub first: bool,
}

#[derive(Debug, Clone)]
pub struct Ragdoll {
    pub bodies: Vec<Body>,
    joints: Vec<Joint>,
    of_bone: Vec<i32>,
    pub root: usize,
    pub half: f64,
    pub density: f64,
    pub asleep: bool,
    pub still: f64,
    pub landed: bool,
    pub top: f64,
    pub mass: f64,
    pub touch: u32,
    pub touch_at: [Option<V>; 6],
    pool: Vec<Contact>,
    pub wet: bool,
    selves: Selves,
    /// the rig's bone count, each bone's part (for pose's pivot)
    nb: usize,
}

/// Ragdoll.make(rig, body, half, bones, o): `bone`/`local` Cut.rigid's
/// (local 3 a voxel), `bones` the world matrices (16 a rig bone).
pub fn make(rig: &Rig, bone: &[u16], local: &[f32], half: f64, bones: &[f32], density: Option<f64>, voxel_m: Option<f64>) -> Option<Ragdoll> {
    let nb = rig.bones.len();
    let count_n = bone.len();
    let mut count = vec![0i32; nb];
    for &b in bone {
        if usize::from(b) < nb {
            count[usize::from(b)] += 1;
        }
    }
    let has = |b: Option<usize>| b.is_some_and(|b| b < nb && count[b] > 0);
    let depth = |b: usize| {
        let mut d = 0;
        let mut p = rig.bones[b].parent;
        while let Some(pp) = p {
            d += 1;
            p = rig.bones[pp].parent;
        }
        d
    };
    let mut root: i64 = -1;
    for b in 0..nb {
        if has(Some(b)) && (root < 0 || depth(b) < depth(root as usize)) {
            root = b as i64;
        }
    }
    if root < 0 {
        return None;
    }
    let root = root as usize;
    let mut host = vec![-1i32; nb];
    let mut leads = Vec::new();
    let order: Vec<usize> = rig.order.iter().copied().filter(|&b| has(Some(b))).collect();
    for &b in &order {
        if b == root || has(rig.bones[b].parent) {
            host[b] = b as i32;
            leads.push(b);
            continue;
        }
        let mut a = rig.bones[b].parent;
        while let Some(aa) = a {
            if has(Some(aa)) {
                break;
            }
            a = rig.bones[aa].parent;
        }
        host[b] = match a {
            Some(aa) if has(Some(aa)) => host[aa],
            _ => root as i32,
        };
    }
    if leads.len() < 2 {
        return None;
    }
    let vm = voxel_m.filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(2.0 * half);
    let density = density.filter(|d| *d > 0.0).unwrap_or(WATER_KG_M3);
    let voxel_kg = vm * vm * vm * density;
    let bm: Vec<f64> = bones.iter().map(|&x| f64::from(x)).collect();
    let mut of_bone = vec![-1i32; nb];
    let mut bodies: Vec<Body> = leads
        .iter()
        .enumerate()
        .map(|(n, &b)| {
            of_bone[b] = n as i32;
            let ob = 16 * b;
            Body {
                lead: b,
                members: vec![b],
                weld: Vec::new(),
                q: quat_of_m(&bm, ob),
                o: [bm[ob + 12], bm[ob + 13], bm[ob + 14]],
                n: 0,
                c0: [0.0; 3],
                pts: Vec::new(),
                x: [0.0; 3],
                v: [0.0; 3],
                w: [0.0; 3],
                px: [0.0; 3],
                pq: [0.0; 4],
                m: 0.0,
                inertia: 0.0,
                r: 0.0,
                near: Vec::new(),
                walled: false,
            }
        })
        .collect();
    for &b in &order {
        if host[b] == b as i32 {
            continue;
        }
        let hb = host[b] as usize;
        let n = of_bone[hb] as usize;
        of_bone[b] = n as i32;
        let bb = &mut bodies[n];
        bb.members.push(b);
        let qi = qconj(&bb.q);
        let d = [bm[16 * b + 12] - bb.o[0], bm[16 * b + 13] - bb.o[1], bm[16 * b + 14] - bb.o[2]];
        let wq = qmul(&qi, &quat_of_m(&bm, 16 * b));
        let wt = rot(&qi, &d);
        bb.weld.push((b, wq, wt));
    }
    let in_lead = |bb: &Body, b: usize, p: V| -> V {
        match bb.weld_of(b) {
            Some(wd) => {
                let r = rot(&wd.1, &p);
                [r[0] + wd.2[0], r[1] + wd.2[1], r[2] + wd.2[2]]
            }
            None => p,
        }
    };
    let lf = |i: usize| -> V { [f64::from(local[3 * i]), f64::from(local[3 * i + 1]), f64::from(local[3 * i + 2])] };
    for i in 0..count_n {
        let b = usize::from(bone[i]);
        if b >= nb || of_bone[b] < 0 {
            continue;
        }
        let n = of_bone[b] as usize;
        let p = in_lead(&bodies[n], b, lf(i));
        let bb = &mut bodies[n];
        bb.n += 1;
        for k in 0..3 {
            bb.c0[k] += p[k];
        }
    }
    for bb in bodies.iter_mut() {
        let d = if bb.n == 0 { 1.0 } else { bb.n as f64 };
        for k in 0..3 {
            bb.c0[k] /= d;
        }
    }
    let dirs = dirs();
    let mut best: Vec<Vec<(f64, Option<V>)>> = bodies.iter().map(|_| dirs.iter().map(|_| (f64::NEG_INFINITY, None)).collect()).collect();
    let mut r2 = vec![0.0f64; bodies.len()];
    for i in 0..count_n {
        let b = usize::from(bone[i]);
        if b >= nb || of_bone[b] < 0 {
            continue;
        }
        let n = of_bone[b] as usize;
        let bb = &bodies[n];
        let welded = bb.weld_of(b).is_some();
        let [lx, ly, lz] = lf(i);
        let c = in_lead(bb, b, [lx, ly, lz]);
        let (dx, dy, dz) = (c[0] - bb.c0[0], c[1] - bb.c0[1], c[2] - bb.c0[2]);
        r2[n] += (dx * dx + dy * dy + dz * dz) / bb.n as f64;
        for (j, u) in dirs.iter().enumerate() {
            let mut p = [lx + u[0] * half, ly + u[1] * half, lz + u[2] * half];
            if welded {
                p = in_lead(bb, b, p);
            }
            let d = (p[0] - bb.c0[0]) * u[0] + (p[1] - bb.c0[1]) * u[1] + (p[2] - bb.c0[2]) * u[2];
            if d > best[n][j].0 {
                best[n][j] = (d, Some(p));
            }
        }
    }
    for (n, bb) in bodies.iter_mut().enumerate() {
        bb.m = bb.n as f64 * voxel_kg;
        bb.inertia = bb.m * js::max(1e-5, (2.0 / 3.0) * r2[n] + (half * half * 2.0) / 3.0);
        let mut seen: Vec<[i64; 3]> = Vec::new();
        for (_, p) in &best[n] {
            let Some(p) = p else { continue };
            let key = [js::round(p[0] * 1e5) as i64, js::round(p[1] * 1e5) as i64, js::round(p[2] * 1e5) as i64];
            if seen.contains(&key) {
                continue;
            }
            seen.push(key);
            let r = [p[0] - bb.c0[0], p[1] - bb.c0[1], p[2] - bb.c0[2]];
            bb.pts.extend_from_slice(&r);
            bb.r = js::max(bb.r, js::hypot3(r[0], r[1], r[2]));
        }
        let c = rot(&bb.q, &bb.c0);
        bb.x = [bb.o[0] + c[0], bb.o[1] + c[1], bb.o[2] + c[2]];
    }
    let mut joints = Vec::new();
    for ci in 0..bodies.len() {
        let b = bodies[ci].lead;
        let Some(pb) = rig.bones[b].parent else { continue };
        if b == root || of_bone[pb] < 0 {
            continue;
        }
        let pi = of_bone[pb] as usize;
        let jb = &rig.bones[b];
        let key = jb.joint.clone();
        let jt = key.as_deref().and_then(|k| rig.joint_index(k)).map(|i| &rig.joints[i]);
        let pl = jb.knee.unwrap_or([0.0; 3]);
        let mut pw = [bm[16 * b + 12], bm[16 * b + 13], bm[16 * b + 14]];
        let pr = rot(&bodies[ci].q, &pl);
        for k in 0..3 {
            pw[k] += pr[k];
        }
        let c0 = bodies[ci].c0;
        let rc = [pl[0] - c0[0], pl[1] - c0[1], pl[2] - c0[2]];
        let pp = &bodies[pi];
        let pq = qconj(&pp.q);
        let d = rot(&pq, &[pw[0] - pp.x[0], pw[1] - pp.x[1], pw[2] - pp.x[2]]);
        let wq = pp.weld_of(pb).map_or([0.0, 0.0, 0.0, 1.0], |w| w.1);
        let dofs: Vec<Dof> = jt.map_or(vec![], |j| j.dofs.iter().map(|d| Dof { axis: d.axis, sign: d.sign, lo: d.lo, hi: d.hi }).collect());
        let mut axes: Vec<usize> = dofs.iter().map(|d| d.axis).collect();
        let mut a = 0;
        while axes.len() < 3 {
            if !axes.contains(&a) {
                axes.push(a);
            }
            a += 1;
        }
        let par = if (axes[1] + 3 - axes[0]) % 3 == 1 { 1.0 } else { -1.0 };
        joints.push(Joint { c: ci, p: pi, key, n: dofs.len(), dofs, rc, rp: d, wq, axes: [axes[0], axes[1], axes[2]], par });
    }
    let selves = rods_of(rig, &bodies);
    let mut rd = Ragdoll {
        selves,
        bodies,
        joints,
        of_bone,
        root,
        half,
        density,
        asleep: false,
        still: 0.0,
        landed: false,
        top: f64::NEG_INFINITY,
        mass: 0.0,
        touch: 0,
        touch_at: [None; 6],
        pool: Vec::new(),
        wet: false,
        nb,
    };
    rd.mass = rd.bodies.iter().fold(0.0, |s, b| s + b.m);
    rd.top = centre(&rd)[1];
    Some(rd)
}

/// Every body moving as one: vel [vx vy vz wx wy wz] about the mass centre.
pub fn start(rd: &mut Ragdoll, vel: [f64; 6]) {
    let c = centre(rd);
    let v = vel;
    for b in rd.bodies.iter_mut() {
        let (rx, ry, rz) = (b.x[0] - c[0], b.x[1] - c[1], b.x[2] - c[2]);
        b.v[0] = v[0] + v[4] * rz - v[5] * ry;
        b.v[1] = v[1] + v[5] * rx - v[3] * rz;
        b.v[2] = v[2] + v[3] * ry - v[4] * rx;
        b.w = [v[3], v[4], v[5]];
    }
    wake(rd);
}
pub fn wake(rd: &mut Ragdoll) {
    rd.asleep = false;
    rd.still = 0.0;
}
pub fn sleep(rd: &mut Ragdoll) {
    rd.asleep = true;
    for b in rd.bodies.iter_mut() {
        b.v = [0.0; 3];
        b.w = [0.0; 3];
    }
}
pub fn centre(rd: &Ragdoll) -> V {
    let mut c = [0.0; 3];
    for b in &rd.bodies {
        for k in 0..3 {
            c[k] += (b.x[k] * b.m) / rd.mass;
        }
    }
    c
}

fn rot_to(q: &Q, x: f64, y: f64, z: f64) -> V {
    let (qx, qy, qz, qw) = (q[0], q[1], q[2], q[3]);
    let tx = 2.0 * (qy * z - qz * y);
    let ty = 2.0 * (qz * x - qx * z);
    let tz = 2.0 * (qx * y - qy * x);
    [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx]
}
fn mul_to(a: &Q, b: &Q) -> Q {
    qmul(a, b)
}
fn cmul_to(a: &Q, b: &Q) -> Q {
    let (ax, ay, az, aw) = (-a[0], -a[1], -a[2], a[3]);
    [
        aw * b[0] + ax * b[3] + ay * b[2] - az * b[1],
        aw * b[1] + ay * b[3] + az * b[0] - ax * b[2],
        aw * b[2] + az * b[3] + ax * b[1] - ay * b[0],
        aw * b[3] - ax * b[0] - ay * b[1] - az * b[2],
    ]
}
fn mulc_to(a: &Q, b: &Q) -> Q {
    let (bx, by, bz, bw) = (-b[0], -b[1], -b[2], b[3]);
    [
        a[3] * bx + a[0] * bw + a[1] * bz - a[2] * by,
        a[3] * by + a[1] * bw + a[2] * bx - a[0] * bz,
        a[3] * bz + a[2] * bw + a[0] * by - a[1] * bx,
        a[3] * bw - a[0] * bx - a[1] * by - a[2] * bz,
    ]
}
fn norm_to(q: &mut Q) {
    let l = or1(hypot4(q[0], q[1], q[2], q[3]));
    q[0] /= l;
    q[1] /= l;
    q[2] /= l;
    q[3] /= l;
}
fn turn_by(q: &mut Q, x: f64, y: f64, z: f64) {
    let (qx, qy, qz, qw) = (q[0], q[1], q[2], q[3]);
    q[0] = qx + 0.5 * (x * qw + y * qz - z * qy);
    q[1] = qy + 0.5 * (y * qw + z * qx - x * qz);
    q[2] = qz + 0.5 * (z * qw + x * qy - y * qx);
    q[3] = qw - 0.5 * (x * qx + y * qy + z * qz);
    norm_to(q);
}
fn turn_axis(q: &mut Q, ux: f64, uy: f64, uz: f64, a: f64) {
    let (s, c) = (js::sin(a / 2.0), js::cos(a / 2.0));
    let u = [ux * s, uy * s, uz * s, c];
    *q = mul_to(&u, q);
    norm_to(q);
}
fn apply(b: &mut Body, r: &V, dx: f64, dy: f64, dz: f64, sign: f64) {
    let (s, k) = (sign / b.m, sign / b.inertia);
    b.x[0] += dx * s;
    b.x[1] += dy * s;
    b.x[2] += dz * s;
    turn_by(&mut b.q, (r[1] * dz - r[2] * dy) * k, (r[2] * dx - r[0] * dz) * k, (r[0] * dy - r[1] * dx) * k);
}
fn weight(b: &Body, r: &V, nx: f64, ny: f64, nz: f64) -> f64 {
    let cx = r[1] * nz - r[2] * ny;
    let cy = r[2] * nx - r[0] * nz;
    let cz = r[0] * ny - r[1] * nx;
    1.0 / b.m + (cx * cx + cy * cy + cz * cz) / b.inertia
}
fn two<'a>(v: &'a mut [Body], i: usize, j: usize) -> (&'a mut Body, &'a mut Body) {
    if i < j {
        let (a, b) = v.split_at_mut(j);
        (&mut a[i], &mut b[0])
    } else {
        let (a, b) = v.split_at_mut(i);
        (&mut b[0], &mut a[j])
    }
}
fn pivot(bodies: &mut [Body], j: &Joint) {
    let (c, p) = two(bodies, j.c, j.p);
    let rc = rot_to(&c.q, j.rc[0], j.rc[1], j.rc[2]);
    let rp = rot_to(&p.q, j.rp[0], j.rp[1], j.rp[2]);
    let dx = p.x[0] + rp[0] - c.x[0] - rc[0];
    let dy = p.x[1] + rp[1] - c.x[1] - rc[1];
    let dz = p.x[2] + rp[2] - c.x[2] - rc[2];
    let len = js::hypot3(dx, dy, dz);
    if len < 1e-7 {
        return;
    }
    let (nx, ny, nz) = (dx / len, dy / len, dz / len);
    let lam = len / (weight(c, &rc, nx, ny, nz) + weight(p, &rp, nx, ny, nz));
    apply(c, &rc, nx * lam, ny * lam, nz * lam, 1.0);
    apply(p, &rp, nx * lam, ny * lam, nz * lam, -1.0);
}
fn angles_into(j: &Joint, q: &Q, out: &mut [f64; 3]) {
    let r = mat3(q);
    let (i, jj, k, e) = (j.axes[0], j.axes[1], j.axes[2], j.par);
    let b = js::asin(clamp1(e * r[3 * i + k]));
    let a = vmath::atan2(-e * r[3 * jj + k], r[3 * k + k]);
    let c = vmath::atan2(-e * r[3 * i + jj], r[3 * i + i]);
    let n = j.n;
    let (mut o1, mut o2) = (0.0, 0.0);
    let pick = |m: usize| -> (f64, f64) {
        match m {
            0 => (a, wrap(a + PI)),
            1 => (b, wrap(PI - b)),
            _ => (c, wrap(c + PI)),
        }
    };
    for m in 0..3 {
        let (e1, e2) = pick(m);
        if m < n {
            let (v1, v2) = ((e1 / DEG) * j.dofs[m].sign, (e2 / DEG) * j.dofs[m].sign);
            o1 += js::max(js::max(0.0, j.dofs[m].lo - v1), v1 - j.dofs[m].hi);
            o2 += js::max(js::max(0.0, j.dofs[m].lo - v2), v2 - j.dofs[m].hi);
        } else {
            o1 += e1.abs() / DEG;
            o2 += e2.abs() / DEG;
        }
    }
    let flip = o2 < o1;
    for m in 0..n {
        let (e1, e2) = pick(m);
        out[m] = ((if flip { e2 } else { e1 }) / DEG) * j.dofs[m].sign;
    }
}
fn turn_into(j: &Joint, v: &[f64; 3]) -> Q {
    let mut out = [0.0, 0.0, 0.0, 1.0];
    for m in 0..j.n {
        let h = (j.dofs[m].sign * v[m] * DEG) / 2.0;
        let mut u = [0.0, 0.0, 0.0, js::cos(h)];
        u[j.axes[m]] = js::sin(h);
        out = mul_to(&out, &u);
    }
    out
}
fn limit(bodies: &mut [Body], j: &Joint) {
    if j.n == 0 {
        return;
    }
    let (c, p) = two(bodies, j.c, j.p);
    let par = mul_to(&p.q, &j.wq);
    let rel = cmul_to(&par, &c.q);
    let mut a = [0.0; 3];
    angles_into(j, &rel, &mut a);
    let mut held = [0.0; 3];
    for m in 0..j.n {
        let d = &j.dofs[m];
        held[m] = if a[m] < d.lo {
            d.lo
        } else if a[m] > d.hi {
            d.hi
        } else {
            a[m]
        };
    }
    let want = mul_to(&par, &turn_into(j, &held));
    let mut dq = mulc_to(&want, &c.q);
    if dq[3] < 0.0 {
        dq = [-dq[0], -dq[1], -dq[2], -dq[3]];
    }
    let s = js::hypot3(dq[0], dq[1], dq[2]);
    if s < 1e-6 {
        return;
    }
    let ang = 2.0 * vmath::atan2(s, dq[3]);
    let (ux, uy, uz) = (dq[0] / s, dq[1] / s, dq[2] / s);
    let (wc, wp) = (1.0 / c.inertia, 1.0 / p.inertia);
    let kc = wc / (wc + wp);
    turn_axis(&mut c.q, ux, uy, uz, ang * kc);
    turn_axis(&mut p.q, ux, uy, uz, -ang * (1.0 - kc));
}
fn contact(bodies: &mut [Body], c: &mut Contact) {
    let b = &mut bodies[c.b];
    let n = c.n;
    let o = c.i;
    let (p0, p1, p2) = (b.pts[o], b.pts[o + 1], b.pts[o + 2]);
    let r = rot_to(&b.q, p0, p1, p2);
    let depth = (c.s[0] - b.x[0] - r[0]) * n[0] + (c.s[1] - b.x[1] - r[1]) * n[1] + (c.s[2] - b.x[2] - r[2]) * n[2];
    if depth <= 0.0 {
        return;
    }
    let lam = depth / weight(b, &r, n[0], n[1], n[2]);
    apply(b, &r, n[0] * lam, n[1] * lam, n[2] * lam, 1.0);
    c.dn += depth;
    let pr = rot_to(&b.pq, p0, p1, p2);
    let (px, py, pz) = (b.px[0] + pr[0], b.px[1] + pr[1], b.px[2] + pr[2]);
    let r2 = rot_to(&b.q, p0, p1, p2);
    let (mx, my, mz) = (b.x[0] + r2[0] - px, b.x[1] + r2[1] - py, b.x[2] + r2[2] - pz);
    let mn = mx * n[0] + my * n[1] + mz * n[2];
    let (tx, ty, tz) = (mx - mn * n[0], my - mn * n[1], mz - mn * n[2]);
    let tl = js::hypot3(tx, ty, tz);
    if tl < 1e-9 {
        return;
    }
    let (ux, uy, uz) = (tx / tl, ty / tl, tz / tl);
    let take = js::min(tl, FRICTION * depth);
    let lt = take / weight(b, &r2, ux, uy, uz);
    apply(b, &r2, -ux * lt, -uy * lt, -uz * lt, 1.0);
}
fn vel_apply(b: &mut Body, r: &V, jx: f64, jy: f64, jz: f64) {
    b.v[0] += jx / b.m;
    b.v[1] += jy / b.m;
    b.v[2] += jz / b.m;
    b.w[0] += (r[1] * jz - r[2] * jy) / b.inertia;
    b.w[1] += (r[2] * jx - r[0] * jz) / b.inertia;
    b.w[2] += (r[0] * jy - r[1] * jx) / b.inertia;
}

/// rodAt: a rod's end and run in the world, as its body stands.
fn rod_at(bodies: &[Body], k: &mut Rod) {
    let b = &bodies[k.b];
    k.p = rot_to(&b.q, k.a[0], k.a[1], k.a[2]);
    k.u = rot_to(&b.q, k.d[0], k.d[1], k.d[2]);
    for i in 0..3 {
        k.p[i] += b.x[i];
    }
}
/// nearRods: the pairs near enough to meet this substep.
fn near_rods(bodies: &[Body], me: &mut Selves) {
    for k in me.rods.iter_mut() {
        rod_at(bodies, k);
    }
    me.near.clear();
    for &(i, j) in &me.pairs {
        let (a, c) = (&me.rods[i], &me.rods[j]);
        let dx = a.p[0] + a.u[0] / 2.0 - c.p[0] - c.u[0] / 2.0;
        let dy = a.p[1] + a.u[1] / 2.0 - c.p[1] - c.u[1] / 2.0;
        let dz = a.p[2] + a.u[2] / 2.0 - c.p[2] - c.u[2] / 2.0;
        let la = js::sqrt(a.u[0] * a.u[0] + a.u[1] * a.u[1] + a.u[2] * a.u[2]);
        let lc = js::sqrt(c.u[0] * c.u[0] + c.u[1] * c.u[1] + c.u[2] * c.u[2]);
        let r = (la + lc) / 2.0 + js::max(a.ra, a.rb) + js::max(c.ra, c.rb) + 0.02;
        if dx * dx + dy * dy + dz * dz < r * r {
            me.near.push((i, j));
        }
    }
}
fn clamp01(x: f64) -> f64 {
    if x < 0.0 {
        0.0
    } else if x > 1.0 {
        1.0
    } else {
        x
    }
}
/// part: two rods that overlap parted where they are nearest.
fn part(bodies: &mut [Body], rods: &mut [Rod], i: usize, j: usize) {
    rod_at(bodies, &mut rods[i]);
    rod_at(bodies, &mut rods[j]);
    let (ra, rc) = (&rods[i], &rods[j]);
    let (u, v) = (ra.u, rc.u);
    let (wx, wy, wz) = (ra.p[0] - rc.p[0], ra.p[1] - rc.p[1], ra.p[2] - rc.p[2]);
    let a = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    let b = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    let c = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    let d = u[0] * wx + u[1] * wy + u[2] * wz;
    let e = v[0] * wx + v[1] * wy + v[2] * wz;
    let dd = a * c - b * b;
    let s = if dd > 1e-9 { clamp01((b * e - c * d) / dd) } else { 0.5 };
    let t = clamp01((b * s + e) / c);
    let s = clamp01((b * t - d) / a);
    let mut nx = wx + s * u[0] - t * v[0];
    let mut ny = wy + s * u[1] - t * v[1];
    let mut nz = wz + s * u[2] - t * v[2];
    let l = js::sqrt(nx * nx + ny * ny + nz * nz);
    let depth = ra.ra + (ra.rb - ra.ra) * s + rc.ra + (rc.rb - rc.ra) * t - l;
    if depth <= 0.0 || l < 1e-6 {
        return;
    }
    nx /= l;
    ny /= l;
    nz /= l;
    let (p, q) = two(bodies, ra.b, rc.b);
    let r: V = std::array::from_fn(|k| ra.p[k] + s * u[k] - p.x[k]);
    let r2: V = std::array::from_fn(|k| rc.p[k] + t * v[k] - q.x[k]);
    let lam = js::min(depth, PART_MOST) / (weight(p, &r, nx, ny, nz) + weight(q, &r2, nx, ny, nz));
    apply(p, &r, nx * lam, ny * lam, nz * lam, 1.0);
    apply(q, &r2, nx * lam, ny * lam, nz * lam, -1.0);
}

const WALLS: [[f64; 2]; 4] = [[-1.0, 0.0], [1.0, 0.0], [0.0, -1.0], [0.0, 1.0]];

/// Ragdoll.step(rd, dt, env, k): env's water none (TODO: the water's basins).
pub fn step(rd: &mut Ragdoll, dt: f64, gravity: f64, place: &Built, k: &Knobs) -> Stepped {
    let mut out = Stepped::default();
    if rd.asleep || !(dt > 0.0) {
        return out;
    }
    let hs = if k.step_s > 0.0 { k.step_s } else { Knobs::default().step_s };
    let ns = js::min(MAX_STEPS, js::max(1.0, js::round(dt / hs)));
    let h = dt / ns;
    let ns = ns as usize;
    let iters = js::max(1.0, js::round(if k.iterations == 0.0 || k.iterations.is_nan() { 6.0 } else { k.iterations })) as usize;
    let g = gravity;
    let blow_at = if k.blow_speed > 0.0 { k.blow_speed } else { 3.0 };
    let f = place.core.field;
    let lim = [f[3] - WALL_KEEP, f[0] + WALL_KEEP, f[5] - WALL_KEEP, f[2] + WALL_KEEP];
    rd.touch = 0;
    let blocks = &place.core.blocks;
    for b in rd.bodies.iter_mut() {
        let reach = b.r + js::hypot3(b.v[0], b.v[1], b.v[2]) * dt + 0.1;
        b.near.clear();
        let (x0, x1, z0, z1) = (b.x[0] - reach, b.x[0] + reach, b.x[2] - reach, b.x[2] + reach);
        let (y0, y1) = (b.x[1] - reach - g * dt * dt, b.x[1] + reach);
        let mut ids = std::mem::take(&mut b.near);
        let mut take = |id: usize| {
            let o = 7 * id;
            let v = |k: usize| f64::from(blocks[o + k]) / 1000.0;
            if v(4) > y0 && v(1) < y1 && v(3) > x0 && v(0) < x1 && v(5) > z0 && v(2) < z1 {
                ids.push(id);
            }
            false
        };
        place.near_ground(x0, z0, x1, z1, &mut take, y0);
        place.near(x0, z0, x1, z1, &mut take, y0);
        b.near = ids;
        b.walled = x0 < lim[0] || x1 > lim[1] || z0 < lim[2] || z1 > lim[3];
    }
    let mut pool = std::mem::take(&mut rd.pool);
    let mut pen = [0.0f64; 4];
    for _ in 0..ns {
        for b in rd.bodies.iter_mut() {
            b.px = b.x;
            b.pq = b.q;
            b.v[1] -= g * h;
            b.x[0] += b.v[0] * h;
            b.x[1] += b.v[1] * h;
            b.x[2] += b.v[2] * h;
            let wl = js::hypot3(b.w[0], b.w[1], b.w[2]);
            if wl > 1e-9 {
                let (a, bb, c) = (b.w[0] / wl, b.w[1] / wl, b.w[2] / wl);
                turn_axis(&mut b.q, a, bb, c, wl * h);
            }
        }
        let mut nc = 0usize;
        for bi in 0..rd.bodies.len() {
            let b = &rd.bodies[bi];
            if b.near.is_empty() && !b.walled {
                continue;
            }
            let mut o = 0;
            while o < b.pts.len() {
                let r = rot_to(&b.q, b.pts[o], b.pts[o + 1], b.pts[o + 2]);
                let p = [b.x[0] + r[0], b.x[1] + r[1], b.x[2] + r[2]];
                let mut depth = place.pen_among(p, &b.near, &mut pen);
                let (mut nx, mut ny, mut nz) = (0.0, 0.0, 0.0);
                if depth > 0.0 {
                    nx = pen[0];
                    ny = pen[1];
                    nz = pen[2];
                }
                for wi in 0..4 {
                    let d = match wi {
                        0 => p[0] - lim[0],
                        1 => lim[1] - p[0],
                        2 => p[2] - lim[2],
                        _ => lim[3] - p[2],
                    };
                    if d > depth {
                        depth = d;
                        nx = WALLS[wi][0];
                        ny = 0.0;
                        nz = WALLS[wi][1];
                    }
                }
                if !(depth > 0.0) {
                    o += 3;
                    continue;
                }
                if pool.len() <= nc {
                    pool.push(Contact::default());
                }
                let c = &mut pool[nc];
                nc += 1;
                c.b = bi;
                c.i = o;
                c.dn = 0.0;
                c.n = [nx, ny, nz];
                c.s = [p[0] + nx * depth, p[1] + ny * depth, p[2] + nz * depth];
                let vx = b.v[0] + b.w[1] * r[2] - b.w[2] * r[1];
                let vy = b.v[1] + b.w[2] * r[0] - b.w[0] * r[2];
                let vz = b.v[2] + b.w[0] * r[1] - b.w[1] * r[0];
                let into = -(vx * nx + vy * ny + vz * nz);
                if into > blow_at && out.blow.is_none_or(|bl| into > bl.speed) {
                    out.blow = Some(Blow { speed: into, at: c.s, bone: b.lead });
                }
                let way = if ny > 0.5 {
                    0
                } else if nx < -0.5 {
                    1
                } else if nx > 0.5 {
                    2
                } else if nz < -0.5 {
                    3
                } else if nz > 0.5 {
                    4
                } else {
                    5
                };
                rd.touch |= 1 << way;
                rd.touch_at[way] = Some(c.s);
                o += 3;
            }
        }
        if nc > 0 {
            out.touched = true;
        }
        near_rods(&rd.bodies, &mut rd.selves);
        for _ in 0..iters {
            for j in &rd.joints {
                pivot(&mut rd.bodies, j);
            }
            for j in &rd.joints {
                limit(&mut rd.bodies, j);
            }
            for n in 0..rd.selves.near.len() {
                let (i, j) = rd.selves.near[n];
                part(&mut rd.bodies, &mut rd.selves.rods, i, j);
            }
            for c in pool.iter_mut().take(nc) {
                contact(&mut rd.bodies, c);
            }
        }
        for j in &rd.joints {
            pivot(&mut rd.bodies, j);
        }
        for b in rd.bodies.iter_mut() {
            for i in 0..3 {
                b.v[i] = (b.x[i] - b.px[i]) / h;
            }
            let dq = mulc_to(&b.q, &b.pq);
            let sg = if dq[3] < 0.0 { -2.0 / h } else { 2.0 / h };
            b.w = [dq[0] * sg, dq[1] * sg, dq[2] * sg];
        }
        for c in pool.iter().take(nc) {
            if c.dn <= 0.0 {
                continue;
            }
            let b = &mut rd.bodies[c.b];
            let n = c.n;
            let r = rot_to(&b.q, b.pts[c.i], b.pts[c.i + 1], b.pts[c.i + 2]);
            let vx = b.v[0] + b.w[1] * r[2] - b.w[2] * r[1];
            let vy = b.v[1] + b.w[2] * r[0] - b.w[0] * r[2];
            let vz = b.v[2] + b.w[0] * r[1] - b.w[1] * r[0];
            let vn = vx * n[0] + vy * n[1] + vz * n[2];
            if vn < 0.0 {
                let l = -vn / weight(b, &r, n[0], n[1], n[2]);
                vel_apply(b, &r, n[0] * l, n[1] * l, n[2] * l);
            }
            let (tx, ty, tz) = (vx - vn * n[0], vy - vn * n[1], vz - vn * n[2]);
            let tl = js::hypot3(tx, ty, tz);
            if tl < 1e-9 {
                continue;
            }
            let (ux, uy, uz) = (tx / tl, ty / tl, tz / tl);
            let dv = js::min(tl, (FRICTION * c.dn) / h);
            let l = dv / weight(b, &r, ux, uy, uz);
            vel_apply(b, &r, -ux * l, -uy * l, -uz * l);
        }
        let kd = js::min(1.0, (if k.joint_damp >= 0.0 { k.joint_damp } else { 6.0 }) * h);
        if kd > 0.0 {
            for j in &rd.joints {
                let (c, p) = two(&mut rd.bodies, j.c, j.p);
                let (wc, wp) = (1.0 / c.inertia, 1.0 / p.inertia);
                let (sc, sp) = ((kd * wc) / (wc + wp), (kd * wp) / (wc + wp));
                for i in 0..3 {
                    let dw = c.w[i] - p.w[i];
                    c.w[i] -= dw * sc;
                    p.w[i] += dw * sp;
                }
            }
        }
    }
    rd.pool = pool;
    let c = centre(rd);
    if out.touched && !rd.landed {
        rd.landed = true;
        out.first = true;
    }
    let (mut sv, mut sw, mut si) = (0.0, 0.0, 0.0);
    for b in &rd.bodies {
        sv += b.m * js::hypot3(b.v[0], b.v[1], b.v[2]);
        sw += b.inertia * js::hypot3(b.w[0], b.w[1], b.w[2]);
        si += b.inertia;
    }
    let still = sv / rd.mass < SLEEP_SPEED && sw / si < SLEEP_SPIN;
    rd.still = if still && out.touched { rd.still + dt } else { 0.0 };
    if rd.still >= SLEEP_S - 1e-9 {
        sleep(rd);
    }
    rd.top = js::max(rd.top, c[1]);
    out
}

/// The world matrix (column-major) of rig bone `b`, None when not in it.
pub fn bone_matrix(rd: &Ragdoll, b: usize) -> Option<[f64; 16]> {
    let n = *rd.of_bone.get(b)?;
    if n < 0 {
        return None;
    }
    let bb = &rd.bodies[n as usize];
    let mut q = bb.q;
    let o0 = rot(&bb.q, &bb.c0);
    let mut o = [bb.x[0] - o0[0], bb.x[1] - o0[1], bb.x[2] - o0[2]];
    let wd = if b == bb.lead { None } else { bb.weld_of(b) };
    if let Some(wd) = wd {
        let t = rot(&q, &wd.2);
        o = [o[0] + t[0], o[1] + t[1], o[2] + t[2]];
        q = qmul(&q, &wd.1);
    }
    let r = mat3(&q);
    Some([r[0], r[3], r[6], 0.0, r[1], r[4], r[7], 0.0, r[2], r[5], r[8], 0.0, o[0], o[1], o[2], 1.0])
}

fn joint_ints(rd: &Ragdoll, ints: &mut [f64]) {
    for j in &rd.joints {
        let Some(key) = j.key.as_deref() else { continue };
        let mut at = 7;
        let mut first = None;
        for (k, cnt) in super::cut::JOINT_ORDER {
            if k == key {
                first = Some(at);
                break;
            }
            at += cnt;
        }
        let Some(first) = first else { continue };
        let (c, p) = (&rd.bodies[j.c], &rd.bodies[j.p]);
        let rel = qmul(&qconj(&qmul(&p.q, &j.wq)), &c.q);
        let a = angles_of(&j.dofs, &rel);
        for (n, x) in a.iter().enumerate() {
            ints[first + n] = js::or0(js::round(clamp_dof(&j.dofs[n], *x) * 100.0));
        }
    }
}

/// Ragdoll.pose(rd, ref): a whole body's 42 pose ints (ref: those the joints it lacks keep).
pub fn pose(rd: &Ragdoll, rig: &Rig, reference: Option<&[f64]>) -> Vec<f64> {
    let mut ints: Vec<f64> = match reference {
        Some(r) if r.len() >= 42 => r[..42].to_vec(),
        _ => vec![0.0; 42],
    };
    let m = bone_matrix(rd, rd.root).unwrap();
    let piv = rig.parts[rig.bones[rd.root].part].pivot;
    let q = quat_of_m(&m, 0);
    let r = mat3(&q);
    let e = euler(&r, 1, 0, 2);
    let p = rot(&q, &piv);
    ints[0] = js::round((m[12] - p[0]) * 1000.0);
    ints[1] = js::round((m[13] - p[1]) * 1000.0);
    ints[2] = js::round((m[14] - p[2]) * 1000.0);
    ints[3] = js::round(wrap(e[0] - PI) * 1000.0);
    ints[4] = 0.0;
    ints[5] = js::round(wrap(e[1]) * 1000.0);
    ints[6] = js::round(wrap(e[2]) * 1000.0);
    joint_ints(rd, &mut ints);
    ints.iter().map(|v| js::or0(*v)).collect()
}

/// The lowest contact point's height (m).
pub fn lowest(rd: &Ragdoll) -> f64 {
    let mut lo = f64::INFINITY;
    for b in &rd.bodies {
        let mut o = 0;
        while o < b.pts.len() {
            lo = js::min(lo, b.x[1] + rot_to(&b.q, b.pts[o], b.pts[o + 1], b.pts[o + 2])[1]);
            o += 3;
        }
    }
    lo
}

/// Ragdoll.bones(rd, base, out): its own bones where they are, any other as `out` had it.
pub fn bones(rd: &Ragdoll, out: &mut [f32]) {
    for b in 0..rd.nb {
        if let Some(m) = bone_matrix(rd, b) {
            for k in 0..16 {
                out[16 * b + k] = m[k] as f32;
            }
        }
    }
}
