//! The browser's joint maths (`game/client/rig.js`), ported so the server
//! can pose a body: 18 bones, one per part plus a shin per leg.
//!
//! Units: millimetres for lengths; angles arrive from `Pose` in
//! centidegrees, yaw in milliradians. Body frame: y up, +x the body's left,
//! +z its front. Yaw follows movement.js: yaw 0 faces world −z. The root is
//! `T(pos + (0, lift, 0)) · Ry(yaw + π) · Rx(pitch) · Rz(roll)`: the yaw
//! turns the body, then it tips about its own x axis, then its own z.
//!
//! A bone's world matrix is `parent × T(pivot) × joint rotations` (the
//! rotations in dof order, the first outermost), so it maps part-local
//! millimetres, relative to the part's pivot, to world millimetres. A shin
//! is `leg × T(knee) × R(knee) × T(−knee)` and the foot hangs from it.
//! Matrices are column-major and, as in the browser's `Float32Array`, stored
//! in f32 with every operation computed in f64.

use crate::anatomy::{
    self, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, PARTS,
    RIGHT_FINGERS, RIGHT_FOOT, RIGHT_HAND, RIGHT_LEG, TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::pose::Pose;
use crate::schema::PartIx;
use crate::voxels::VOXEL_MM;

/// A man's bones.
pub const MAN_BONES: usize = 18;
/// The most bones a body may have (a creature's parts, `plan.rs`): a man's
/// matrices past his own are zero.
pub const BONES: usize = crate::creature_lab::MAX_PARTS;
pub const DOFS: usize = 35;
pub const LEFT_SHIN: usize = 16;
pub const RIGHT_SHIN: usize = 17;

/// The knee sits on the line from hip to ankle, this far down.
const KNEE_AT: f64 = 0.52;

#[derive(Clone, Copy)]
enum Axis {
    X,
    Y,
    Z,
}

/// `Side` is +1 on a left joint and −1 on a right one, so a positive angle
/// means the same motion on both sides.
#[derive(Clone, Copy)]
enum Sign {
    Plus,
    Minus,
    Side,
}

/// One degree of freedom: rotation axis, sign, limits in degrees.
#[derive(Clone, Copy)]
struct Dof {
    axis: Axis,
    sign: Sign,
    lo: i32,
    hi: i32,
}

const fn dof(axis: Axis, sign: Sign, lo: i32, hi: i32) -> Dof {
    Dof { axis, sign, lo, hi }
}

use Axis::{X, Y, Z};
use Sign::{Minus, Plus, Side};

// Joint types, copied from rig.js `TYPES` (names in the comments).
#[rustfmt::skip]
const WAIST: &[Dof] = &[dof(Y, Plus, -35, 35) /* twist */, dof(X, Plus, -15, 30) /* bend */, dof(Z, Plus, -15, 15) /* side */];
#[rustfmt::skip]
const NECK: &[Dof] = &[dof(Y, Plus, -25, 25) /* yaw */, dof(X, Minus, -15, 20) /* pitch */, dof(Z, Plus, -10, 10) /* roll */];
#[rustfmt::skip]
const HEAD: &[Dof] = &[dof(Y, Plus, -45, 45) /* yaw */, dof(X, Minus, -30, 30) /* pitch */, dof(Z, Plus, -10, 10) /* roll */];
#[rustfmt::skip]
const SHOULDER: &[Dof] = &[dof(X, Minus, -60, 170) /* flex */, dof(Z, Side, -30, 150) /* abd */, dof(Y, Side, -60, 60) /* twist */];
#[rustfmt::skip]
const ELBOW: &[Dof] = &[dof(X, Minus, 0, 145) /* bend: forearm swings forward */];
#[rustfmt::skip]
const WRIST: &[Dof] = &[dof(X, Minus, -50, 50) /* flex */, dof(Z, Side, -20, 20) /* dev */];
#[rustfmt::skip]
const KNUCKLES: &[Dof] = &[dof(X, Minus, 0, 90) /* curl */];
#[rustfmt::skip]
const HIP: &[Dof] = &[dof(X, Minus, -20, 110) /* flex */, dof(Z, Side, -10, 45) /* abd */, dof(Y, Side, -30, 30) /* twist */];
#[rustfmt::skip]
const KNEE: &[Dof] = &[dof(X, Plus, 0, 140) /* bend: shin swings back */];
#[rustfmt::skip]
const ANKLE: &[Dof] = &[dof(X, Minus, -35, 25) /* pitch: + lifts the toes */, dof(Z, Side, -10, 10) /* roll */];

/// Every joint, in `JOINT_ORDER`: (key, the bone it turns, its dofs). A
/// key is the part id, or `<side>-knee`; the pose's angles follow this
/// order, then each joint's dof order.
#[rustfmt::skip]
const JOINTS: [(&str, usize, &[Dof]); 17] = [
    ("torso", TORSO as usize, WAIST),
    ("neck", anatomy::NECK as usize, NECK),
    ("head", anatomy::HEAD as usize, HEAD),
    ("upper-left-arm", UPPER_LEFT_ARM as usize, SHOULDER),
    ("lower-left-arm", LOWER_LEFT_ARM as usize, ELBOW),
    ("left-hand", LEFT_HAND as usize, WRIST),
    ("left-fingers", LEFT_FINGERS as usize, KNUCKLES),
    ("upper-right-arm", UPPER_RIGHT_ARM as usize, SHOULDER),
    ("lower-right-arm", LOWER_RIGHT_ARM as usize, ELBOW),
    ("right-hand", RIGHT_HAND as usize, WRIST),
    ("right-fingers", RIGHT_FINGERS as usize, KNUCKLES),
    ("left-leg", LEFT_LEG as usize, HIP),
    ("left-foot", LEFT_FOOT as usize, ANKLE),
    ("right-leg", RIGHT_LEG as usize, HIP),
    ("right-foot", RIGHT_FOOT as usize, ANKLE),
    ("left-knee", LEFT_SHIN, KNEE),
    ("right-knee", RIGHT_SHIN, KNEE),
];

const fn joint_order() -> [(&'static str, usize); 17] {
    let mut out = [("", 0); 17];
    let mut i = 0;
    while i < JOINTS.len() {
        out[i] = (JOINTS[i].0, JOINTS[i].2.len());
        i += 1;
    }
    out
}

/// (joint key, dof count), in the order a pose lists its angles.
pub const JOINT_ORDER: [(&str, usize); 17] = joint_order();

/// The index in a pose's angles of `key`'s first dof.
pub fn first_dof(key: &str) -> Option<usize> {
    let mut n = 0;
    for (k, count) in JOINT_ORDER {
        if k == key {
            return Some(n);
        }
        n += count;
    }
    None
}

/// Every dof's (lower, upper) limit in degrees, in `JOINT_ORDER` then dof
/// order.
pub fn limits() -> [(f32, f32); DOFS] {
    let mut out = [(0.0, 0.0); DOFS];
    let mut n = 0;
    for (_, _, dofs) in JOINTS {
        for d in dofs {
            out[n] = (d.lo as f32, d.hi as f32);
            n += 1;
        }
    }
    out
}

/// The foot that hangs from a leg.
fn foot_of(side_leg: PartIx) -> PartIx {
    match side_leg {
        LEFT_LEG => LEFT_FOOT,
        RIGHT_LEG => RIGHT_FOOT,
        _ => panic!("part {side_leg} is not a leg"),
    }
}

/// Part-local y, in cells (`k + 0.5`, a boundary between voxel layers),
/// below which a voxel of `side_leg` follows the shin.
pub fn knee_y_cells(side_leg: PartIx) -> f32 {
    knee_cells(side_leg) as f32
}

/// The knee's y in the leg's frame, in cells: `KNEE_AT` of the way to the
/// ankle, snapped to the nearest layer boundary. rig.js writes
/// `Math.round(cells - 0.5) + 0.5`; `Math.round` takes halves up, which
/// is `(x + 0.5).floor()` (Rust's `round` takes them away from zero).
fn knee_cells(side_leg: PartIx) -> f64 {
    let foot = PARTS[foot_of(side_leg) as usize].pivot;
    let cells = KNEE_AT * foot[1] as f64 / VOXEL_MM as f64;
    (cells - 0.5 + 0.5).floor() + 0.5
}

/// The knee in the leg's frame, mm (beasts: the dog's sculpt reads it).
pub fn knee_mm_of(side_leg: PartIx) -> [f64; 3] {
    knee_mm(side_leg)
}

/// The knee in the leg's frame, mm.
fn knee_mm(side_leg: PartIx) -> [f64; 3] {
    let foot = PARTS[foot_of(side_leg) as usize].pivot;
    [
        KNEE_AT * foot[0] as f64,
        knee_cells(side_leg) * VOXEL_MM as f64,
        KNEE_AT * foot[2] as f64,
    ]
}

/// A bone's parent bone: the part's rig parent, except that a foot hangs
/// from its shin and a shin from its leg.
fn parent_bone(bone: usize) -> Option<usize> {
    match bone {
        LEFT_SHIN => Some(LEFT_LEG as usize),
        RIGHT_SHIN => Some(RIGHT_LEG as usize),
        b if b == LEFT_FOOT as usize => Some(LEFT_SHIN),
        b if b == RIGHT_FOOT as usize => Some(RIGHT_SHIN),
        b => PARTS[b].rig_parent.map(usize::from),
    }
}

/// m = m × T(x, y, z), in place.
fn post_translate(m: &mut [f32; 16], t: [f64; 3]) {
    for r in 0..3 {
        let v =
            m[12 + r] as f64 + m[r] as f64 * t[0] + m[4 + r] as f64 * t[1] + m[8 + r] as f64 * t[2];
        m[12 + r] = v as f32;
    }
}

/// m = m × R, a right-handed turn by `a` radians about `axis`: mixes the
/// other two columns.
fn post_rotate(m: &mut [f32; 16], axis: Axis, a: f64) {
    if a == 0.0 {
        return;
    }
    let (u, v) = match axis {
        Axis::X => (1, 2),
        Axis::Y => (2, 0),
        Axis::Z => (0, 1),
    };
    let (c, s) = (a.cos(), a.sin());
    for r in 0..3 {
        let (mu, mv) = (m[4 * u + r] as f64, m[4 * v + r] as f64);
        m[4 * u + r] = (c * mu + s * mv) as f32;
        m[4 * v + r] = (c * mv - s * mu) as f32;
    }
}

/// m = m × the joint's rotations, in dof order; `angles` in centidegrees.
fn rotate_joint(m: &mut [f32; 16], key: &str, dofs: &[Dof], angles: &[i32]) {
    let side = if key.contains("right") { -1.0 } else { 1.0 };
    for (d, &cdeg) in dofs.iter().zip(angles) {
        let sign = match d.sign {
            Sign::Plus => 1.0,
            Sign::Minus => -1.0,
            Sign::Side => side,
        };
        post_rotate(
            m,
            d.axis,
            sign * (cdeg as f64 / 100.0) * (std::f64::consts::PI / 180.0),
        );
    }
}

/// Where a pose's root puts the body frame.
pub(crate) fn root(pose: &Pose) -> [f32; 16] {
    let yaw = pose.yaw_mrad as f64 / 1000.0 + std::f64::consts::PI;
    let (c, s) = (yaw.cos() as f32, yaw.sin() as f32);
    let mut m = [0.0f32; 16];
    (m[0], m[2], m[5], m[8], m[10], m[15]) = (c, -s, 1.0, s, c, 1.0);
    m[12] = pose.pos_mm[0] as f32;
    m[13] = (pose.pos_mm[1] as f64 + pose.lift_mm as f64) as f32;
    m[14] = pose.pos_mm[2] as f32;
    post_rotate(&mut m, Axis::X, pose.pitch_mrad as f64 / 1000.0);
    post_rotate(&mut m, Axis::Z, pose.roll_mrad as f64 / 1000.0);
    m
}

/// `m` moved to a joint `at` (mm) and turned there by x, y, z angles
/// (centidegrees), in that order (a creature's part: `plan.rs`).
pub(crate) fn hinge(m: &mut [f32; 16], at: [f64; 3], cdeg: [i16; 3]) {
    post_translate(m, at);
    for (axis, a) in [Axis::X, Axis::Y, Axis::Z].into_iter().zip(cdeg) {
        post_rotate(m, axis, (f64::from(a) / 100.0).to_radians());
    }
}

/// World matrices of every bone for `pose`, angles used as given (clamp
/// first): column-major, mapping part-local millimetres (relative to the
/// part's pivot) to world millimetres.
pub fn matrices(pose: &Pose) -> [[f32; 16]; BONES] {
    // each bone's joint: (key, dofs, its angles)
    let mut joint: [Option<(&str, &[Dof], &[i32])>; MAN_BONES] = [None; MAN_BONES];
    let mut n = 0;
    for (key, bone, dofs) in JOINTS {
        joint[bone] = Some((key, dofs, &pose.angles_cdeg[n..n + dofs.len()]));
        n += dofs.len();
    }
    let mut out = [[0.0f32; 16]; BONES];
    if let Some(plan) = crate::plan::of_kind(pose.plan) {
        plan.bones(pose, &mut out);
        return out;
    }
    let mut done = [false; MAN_BONES];
    fn visit(
        b: usize,
        pose: &Pose,
        joint: &[Option<(&str, &[Dof], &[i32])>; MAN_BONES],
        out: &mut [[f32; 16]; BONES],
        done: &mut [bool; MAN_BONES],
    ) {
        if done[b] {
            return;
        }
        done[b] = true;
        let mut m = match parent_bone(b) {
            Some(p) => {
                visit(p, pose, joint, out, done);
                out[p]
            }
            None => root(pose),
        };
        let leg = match b {
            LEFT_SHIN => Some(LEFT_LEG),
            RIGHT_SHIN => Some(RIGHT_LEG),
            _ => None,
        };
        match leg {
            Some(leg) => {
                let k = knee_mm(leg);
                post_translate(&mut m, k);
                if let Some((key, dofs, angles)) = joint[b] {
                    rotate_joint(&mut m, key, dofs, angles);
                }
                post_translate(&mut m, [-k[0], -k[1], -k[2]]);
            }
            None => {
                let p = PARTS[b].pivot;
                post_translate(&mut m, [p[0] as f64, p[1] as f64, p[2] as f64]);
                if let Some((key, dofs, angles)) = joint[b] {
                    rotate_joint(&mut m, key, dofs, angles);
                }
            }
        }
        out[b] = m;
    }
    for b in 0..MAN_BONES {
        visit(b, pose, &joint, &mut out, &mut done);
    }
    out
}

/// A rigid transform as a matrix (column-major, mm): position mm x, y, z,
/// then a quaternion x, y, z, w × 10000, normalised here, so a point `p`
/// goes to `R(quat) · p + pos`. `None` for a zero quaternion, which names
/// no rotation.
pub fn rigid(at: [i32; 7]) -> Option<[f32; 16]> {
    let q = [at[3], at[4], at[5], at[6]].map(f64::from);
    let len = q.iter().map(|v| v * v).sum::<f64>().sqrt();
    if !(len > 0.0 && len.is_finite()) {
        return None;
    }
    let [x, y, z, w] = q.map(|v| v / len);
    let m = [
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y + z * w),
        2.0 * (x * z - y * w),
        0.0,
        2.0 * (x * y - z * w),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z + x * w),
        0.0,
        2.0 * (x * z + y * w),
        2.0 * (y * z - x * w),
        1.0 - 2.0 * (x * x + y * y),
        0.0,
        f64::from(at[0]),
        f64::from(at[1]),
        f64::from(at[2]),
        1.0,
    ];
    Some(m.map(|v| v as f32))
}

/// `a × b` for column-major 4×4 matrices, computed in f64.
pub fn multiply(a: &[f32; 16], b: &[f32; 16]) -> [f32; 16] {
    std::array::from_fn(|i| {
        let (c, r) = (i / 4, i % 4);
        (0..4)
            .map(|k| f64::from(a[4 * k + r]) * f64::from(b[4 * c + k]))
            .sum::<f64>() as f32
    })
}

/// The bone that moves a voxel of `part` at part-local cell row `local_y`:
/// the part's own, or a shin for a leg voxel below the knee.
pub fn bone_of(part: PartIx, local_y: i16) -> usize {
    match part {
        LEFT_LEG if (local_y as f64) < knee_cells(LEFT_LEG) => LEFT_SHIN,
        RIGHT_LEG if (local_y as f64) < knee_cells(RIGHT_LEG) => RIGHT_SHIN,
        _ => crate::plan::of_part(part).map_or(usize::from(part), |p| usize::from(part - p.first)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::body_pivot;

    fn origin(m: &[f32; 16]) -> [f32; 3] {
        [m[12], m[13], m[14]]
    }

    #[test]
    fn joint_order_has_35_dofs_in_the_brief_order() {
        let keys: Vec<&str> = JOINT_ORDER.iter().map(|j| j.0).collect();
        assert_eq!(
            keys,
            [
                "torso",
                "neck",
                "head",
                "upper-left-arm",
                "lower-left-arm",
                "left-hand",
                "left-fingers",
                "upper-right-arm",
                "lower-right-arm",
                "right-hand",
                "right-fingers",
                "left-leg",
                "left-foot",
                "right-leg",
                "right-foot",
                "left-knee",
                "right-knee"
            ]
        );
        assert_eq!(JOINT_ORDER.iter().map(|j| j.1).sum::<usize>(), DOFS);
        assert_eq!(first_dof("torso"), Some(0));
        assert_eq!(first_dof("lower-left-arm"), Some(12));
        assert_eq!(first_dof("left-knee"), Some(33));
        assert_eq!(first_dof("hips"), None);
        let l = limits();
        assert_eq!(l[0], (-35.0, 35.0));
        assert_eq!(l[12], (0.0, 145.0));
        assert_eq!(l[34], (0.0, 140.0));
    }

    #[test]
    fn knee_is_52_percent_down_on_a_layer_boundary() {
        for leg in [LEFT_LEG, RIGHT_LEG] {
            let foot_y = PARTS[leg as usize + 1].pivot[1] as f32 / VOXEL_MM as f32;
            let k = knee_y_cells(leg);
            assert_eq!(k.fract().abs(), 0.5, "knee {k} on a boundary");
            assert!((k - 0.52 * foot_y).abs() <= 0.5 + 1e-6, "knee {k}");
        }
    }

    #[test]
    fn rest_bones_are_the_body_pivots() {
        let m = matrices(&Pose::rest([0, 0, 0], 0));
        for part in 0..16u8 {
            let p = body_pivot(part);
            let o = origin(&m[part as usize]);
            // yaw 0 turns the body by π about y: x and z flip
            let want = [-p[0] as f32, p[1] as f32, -p[2] as f32];
            for k in 0..3 {
                assert!(
                    (o[k] - want[k]).abs() < 0.01,
                    "part {part}: {o:?} vs {want:?}"
                );
            }
        }
        // a straight knee leaves the shin on its leg (up to f32 round-off)
        for (shin, leg) in [(LEFT_SHIN, LEFT_LEG), (RIGHT_SHIN, RIGHT_LEG)] {
            for (a, b) in m[shin].iter().zip(&m[leg as usize]) {
                assert!(
                    (a - b).abs() < 1e-3,
                    "{:?} vs {:?}",
                    m[shin],
                    m[leg as usize]
                );
            }
        }
    }
}
