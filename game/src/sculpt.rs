//! The sculpted body in the rest pose: one smooth solid for the skin, and
//! the skeleton, organs and nerve paths inside it. Everything here is a
//! pure function of a body-space point in millimetres (floor y = 0, +x the
//! body's left, +z forward), or a constant; `voxels` samples it.
//!
//! The left side (+x) is described; every function folds x to |x| first,
//! so left and right are exact mirrors. The skin is a smooth union of
//! ellipsoids and tapered capsules (signed-distance style: negative inside).

use crate::voxels::VOXEL_MM;

pub type Point = [f64; 3];

/// One voxel's edge, for sizes that must stay resolvable on the grid.
const V: f64 = VOXEL_MM as f64;

// Joint centres (left side), mm. Part pivots are these snapped to the grid.
pub const SKULL_BASE: [i32; 3] = [0, 1572, -10];
pub const NECK_BASE: [i32; 3] = [0, 1452, 0];
pub const WAIST: [i32; 3] = [0, 1062, 0];
pub const PELVIS: [i32; 3] = [0, 952, 0];
/// The arms hang 10° out from vertical (the client's idle pose adds 12°).
pub const SHOULDER: [i32; 3] = [196, 1390, 0];
pub const ELBOW: [i32; 3] = [238, 1126, -14];
pub const WRIST: [i32; 3] = [279, 890, 0];
/// The hand continues the forearm's line: palm centre 58 mm and knuckles
/// 104 mm past the wrist.
pub const KNUCKLES: [i32; 3] = [297, 788, 0];
const PALM: [i32; 3] = [289, 833, 0];
pub const HIP: [i32; 3] = [90, 908, 0];
const KNEE: [i32; 3] = [98, 502, 8];
pub const ANKLE: [i32; 3] = [106, 92, -10];

/// Where the bone chains run: a face-connected line of Bone is laid along
/// each, so every limb's bones meet across its joints. The arm's ends
/// just inside the hand; the hand's own bones come from [`bone`].
pub const ARM_BONE: [[i32; 3]; 4] = [SHOULDER, ELBOW, WRIST, [281, 880, 0]];
pub const LEG_BONE: [[i32; 3]; 4] = [HIP, KNEE, ANKLE, [108, 52, 40]];

/// The spinal cord, from the base of the brain down the spine (x = 0),
/// deep enough that the spine's bone always lies behind it.
pub const CORD: [[i32; 3]; 8] = [
    [0, 1648, -12],
    [0, 1600, -14],
    [0, 1520, -8],
    [0, 1450, -22],
    [0, 1330, -48],
    [0, 1180, -40],
    [0, 1060, -24],
    [0, 962, -40],
];
/// Nerve branches, each leaving the cord: down the back of the arm into
/// the top of the hand (behind the bone, which the thin palm has no room
/// to pass at 25 mm), and down the back of the leg to just above the ankle.
pub const ARM_NERVE: [[i32; 3]; 6] = [
    [0, 1440, -30],
    [70, 1428, -30],
    [150, 1392, -26],
    [184, 1370, -24],
    [250, 1126, -36],
    [281, 880, -28],
];
pub const LEG_NERVE: [[i32; 3]; 5] = [
    [0, 980, -40],
    [52, 950, -38],
    [84, 900, -32],
    [94, 505, -30],
    [104, 150, -28],
];

/// The bounding box of everything above, in mm: [[lo, hi]; 3].
pub const BOUNDS_MM: [[i32; 2]; 3] = [[-500, 500], [0, 1860], [-260, 260]];

pub fn at(j: [i32; 3]) -> Point {
    j.map(f64::from)
}

fn fold(p: Point) -> Point {
    [p[0].abs(), p[1], p[2]]
}

fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn len(a: Point) -> f64 {
    dot(a, a).sqrt()
}

/// Approximate signed distance to an axis-aligned ellipsoid.
fn ellipsoid(p: Point, c: Point, r: Point) -> f64 {
    let q = sub(p, c);
    let k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]);
    let k1 = len([
        q[0] / (r[0] * r[0]),
        q[1] / (r[1] * r[1]),
        q[2] / (r[2] * r[2]),
    ]);
    if k1 == 0.0 {
        -r[0].min(r[1]).min(r[2])
    } else {
        k0 * (k0 - 1.0) / k1
    }
}

/// Signed distance to a capsule from `a` (radius `ra`) to `b` (radius `rb`),
/// the radius varying linearly along it.
fn capsule(p: Point, a: Point, b: Point, ra: f64, rb: f64) -> f64 {
    let (ba, pa) = (sub(b, a), sub(p, a));
    let t = (dot(pa, ba) / dot(ba, ba)).clamp(0.0, 1.0);
    len(sub(pa, [ba[0] * t, ba[1] * t, ba[2] * t])) - (ra + (rb - ra) * t)
}

/// Polynomial smooth union with blend radius `k`.
fn smin(a: f64, b: f64, k: f64) -> f64 {
    let h = (0.5 + 0.5 * (b - a) / k).clamp(0.0, 1.0);
    b + (a - b) * h - k * h * (1.0 - h)
}

/// A chain of capsules through `points`, each of radius `r`.
fn chain(p: Point, points: &[[i32; 3]], r: f64) -> f64 {
    points
        .windows(2)
        .map(|w| capsule(p, at(w[0]), at(w[1]), r, r))
        .fold(f64::INFINITY, f64::min)
}

/// Below this height the midline is cut open, so the thighs stand apart.
const CROTCH: f64 = 900.0;

/// The skin: negative inside the body, positive outside, cut flat at the
/// floor, and open on the midline below the crotch.
pub fn skin(p: Point) -> f64 {
    let p = fold(p);
    let d = smin(head(p), neck(p), 22.0);
    let d = smin(d, trunk(p), 26.0);
    let d = smin(d, arm(p), 16.0);
    let d = smin(d, leg(p), 40.0);
    let d = d.max(-p[1]);
    if p[1] < CROTCH {
        d.max(V / 2.0 - p[0])
    } else {
        d
    }
}

fn head(p: Point) -> f64 {
    let cranium = ellipsoid(p, [0.0, 1688.0, -5.0], [82.0, 100.0, 94.0]);
    let face = ellipsoid(p, [0.0, 1620.0, 24.0], [58.0, 66.0, 72.0]);
    let jaw = capsule(p, [54.0, 1606.0, -12.0], [24.0, 1574.0, 46.0], 20.0, 18.0);
    let chin = ellipsoid(p, [0.0, 1566.0, 56.0], [30.0, 18.0, 22.0]);
    let brow = capsule(p, [0.0, 1692.0, 84.0], [46.0, 1690.0, 68.0], 14.0, 11.0);
    let nose = capsule(p, [0.0, 1662.0, 90.0], [0.0, 1624.0, 104.0], 11.0, 14.0);
    let d = smin(cranium, face, 30.0);
    let d = smin(d, jaw, 18.0);
    let d = smin(d, chin, 14.0);
    let d = smin(d, brow, 10.0);
    smin(d, nose, 8.0)
}

fn neck(p: Point) -> f64 {
    capsule(p, [0.0, 1440.0, -2.0], [0.0, 1600.0, -6.0], 64.0, 54.0)
}

fn trunk(p: Point) -> f64 {
    let chest = ellipsoid(p, [0.0, 1292.0, 6.0], [150.0, 180.0, 124.0]);
    let girdle = capsule(p, [0.0, 1420.0, -14.0], [190.0, 1392.0, -6.0], 44.0, 34.0);
    // the upper trapezius drops a short way from the neck, then the
    // shoulder runs nearly level out to the deltoid
    let trapezius = capsule(p, [40.0, 1500.0, -32.0], [110.0, 1440.0, -24.0], 28.0, 26.0);
    let shoulder = capsule(p, [80.0, 1412.0, -16.0], [200.0, 1402.0, -6.0], 30.0, 30.0);
    let pec = ellipsoid(p, [64.0, 1320.0, 70.0], [70.0, 56.0, 46.0]);
    let lat = ellipsoid(p, [112.0, 1236.0, -34.0], [52.0, 110.0, 74.0]);
    // the deltoid cap: rounder and wider than the upper arm below it
    let deltoid = ellipsoid(p, [214.0, 1356.0, 0.0], [60.0, 80.0, 62.0]);
    let abdomen = ellipsoid(p, [0.0, 1090.0, 8.0], [128.0, 160.0, 98.0]);
    let pelvis = ellipsoid(p, [0.0, 942.0, -4.0], [156.0, 118.0, 104.0]);
    let glute = ellipsoid(p, [64.0, 892.0, -66.0], [84.0, 100.0, 76.0]);
    let d = smin(chest, girdle, 36.0);
    let d = smin(d, trapezius, 30.0);
    let d = smin(d, shoulder, 24.0);
    let d = smin(d, pec, 24.0);
    let d = smin(d, lat, 30.0);
    let d = smin(d, deltoid, 30.0);
    let d = smin(d, abdomen, 50.0);
    let d = smin(d, pelvis, 46.0);
    smin(d, glute, 30.0)
}

fn arm(p: Point) -> f64 {
    let (s, e, w) = (at(SHOULDER), at(ELBOW), at(WRIST));
    // the upper arm: biceps in front and triceps behind make its belly,
    // narrowing to a slim elbow
    let upper = capsule(p, s, e, 44.0, 24.0);
    let biceps = ellipsoid(p, [218.0, 1270.0, 18.0], [54.0, 76.0, 42.0]);
    let triceps = ellipsoid(p, [216.0, 1286.0, -26.0], [44.0, 82.0, 44.0]);
    // the forearm: a belly just below the elbow, tapering to a round wrist
    let forearm = capsule(p, e, w, 24.0, 28.0);
    // the elbow: narrow across, deep front to back
    let elbow = ellipsoid(p, e, [24.0, 36.0, 40.0]);
    let belly = ellipsoid(p, [246.0, 1062.0, -8.0], [48.0, 66.0, 42.0]);
    // narrow across, but never too thin front to back for the bone and
    // the nerve to pass one behind the other, buried
    let deep = 30.0_f64.max(1.5 * V);
    let lower = ellipsoid(p, [268.0, 956.0, -4.0], [32.0, 90.0, deep]);
    let wrist = ellipsoid(p, w, [30.0, 40.0, deep]);
    // the hand: a paddle broad across, thin front to back; the fingers
    // are its lower half; the thumb bulges on the outer side
    let palm = ellipsoid(p, at(PALM), [46.0, 58.0, 22.0]);
    let fingers = ellipsoid(p, [305.0, 742.0, 0.0], [40.0, 56.0, 15.0]);
    let thumb = capsule(p, [323.0, 867.0, 6.0], [342.0, 820.0, 10.0], 15.0, 12.0);
    let d = smin(upper, biceps, 20.0);
    let d = smin(d, triceps, 20.0);
    let d = smin(d, forearm, 20.0);
    let d = smin(d, elbow, 12.0);
    let d = smin(d, belly, 24.0);
    let d = smin(d, lower, 16.0);
    let d = smin(d, wrist, 14.0);
    let d = smin(d, palm, 22.0);
    let d = smin(d, fingers, 18.0);
    smin(d, thumb, 10.0)
}

fn leg(p: Point) -> f64 {
    let (h, k, a) = (at(HIP), at(KNEE), at(ANKLE));
    // the thigh tapers steadily to the knee; the quads add depth in front
    let thigh = capsule(p, h, k, 86.0, 46.0);
    let quad = ellipsoid(p, [98.0, 720.0, 40.0], [52.0, 210.0, 60.0]);
    let knee = ellipsoid(p, [98.0, 500.0, 14.0], [50.0, 50.0, 48.0]);
    let shin = capsule(p, k, a, 40.0, 40.0);
    let calf = ellipsoid(p, [108.0, 334.0, -30.0], [68.0, 160.0, 68.0]);
    // the ankle bones stand out either side, so the ankle is short
    let ankle = ellipsoid(p, [106.0, 100.0, -10.0], [46.0, 36.0, 44.0]);
    let heel = capsule(p, [106.0, 48.0, -40.0], [110.0, 34.0, 120.0], 44.0, 36.0);
    let toes = capsule(p, [110.0, 30.0, 110.0], [112.0, 26.0, 172.0], 30.0, 24.0);
    let d = smin(thigh, quad, 30.0);
    let d = smin(d, knee, 14.0);
    let d = smin(d, shin, 18.0);
    let d = smin(d, calf, 30.0);
    let d = smin(d, ankle, 20.0);
    let d = smin(d, heel, 28.0);
    smin(d, toes, 16.0)
}

/// A bone radius never thinner than the grid can show.
fn thick(r: f64) -> f64 {
    r.max(0.55 * V)
}

/// Bone: negative inside. The skull is a shell around the brain one voxel
/// (at least 14 mm) thick; ribs are every other voxel row of a shell
/// around heart and lungs, solid near the spine and sternum.
pub fn bone(p: Point) -> f64 {
    let p = fold(p);
    let skull = skull_outer(p).max(-brain_sdf(p));
    let jaw = capsule(
        p,
        [48.0, 1604.0, -14.0],
        [18.0, 1574.0, 44.0],
        thick(12.0),
        thick(12.0),
    );
    let chin = capsule(
        p,
        [18.0, 1574.0, 44.0],
        [0.0, 1570.0, 50.0],
        thick(12.0),
        thick(12.0),
    );
    let spine = chain(p, &CORD[1..], 22.0_f64.max(1.1 * V));
    let clavicle = capsule(
        p,
        [14.0, 1450.0, 42.0],
        [166.0, 1430.0, 0.0],
        thick(12.0),
        thick(12.0),
    );
    let scapula = ellipsoid(p, [100.0, 1340.0, -74.0], [48.0, 66.0, thick(10.0)]);

    let (s, e, w) = (at(SHOULDER), at(ELBOW), at(WRIST));
    let humerus = capsule(p, s, e, thick(14.0), thick(14.0))
        .min(ellipsoid(p, s, [26.0, 26.0, 26.0]))
        .min(ellipsoid(p, e, [24.0, 20.0, 22.0]));
    let forearm = capsule(p, e, w, thick(13.0), thick(14.0));
    let hand = capsule(p, w, at(PALM), thick(10.0), thick(10.0));
    let finger = capsule(p, at(KNUCKLES), [312.0, 700.0, 0.0], thick(8.0), thick(8.0));

    let (h, k, a) = (at(HIP), at(KNEE), at(ANKLE));
    let femur = capsule(p, h, k, thick(18.0), thick(18.0))
        .min(ellipsoid(p, h, [28.0, 28.0, 28.0]))
        .min(capsule(
            p,
            h,
            [130.0, 930.0, -6.0],
            thick(18.0),
            thick(18.0),
        ))
        .min(ellipsoid(p, k, [32.0, 24.0, 28.0]));
    let tibia = capsule(p, k, a, thick(16.0), thick(16.0))
        .min(ellipsoid(p, [98.0, 478.0, 6.0], [30.0, 18.0, 28.0]))
        .min(ellipsoid(p, a, [22.0, 20.0, 22.0]));
    let foot = capsule(p, a, [106.0, 40.0, -46.0], thick(18.0), thick(18.0)).min(capsule(
        p,
        a,
        [110.0, 36.0, 140.0],
        thick(14.0),
        thick(12.0),
    ));

    [
        skull,
        jaw,
        chin,
        spine,
        clavicle,
        scapula,
        ribs(p),
        pelvis_bone(p),
        humerus,
        forearm,
        hand,
        finger,
        femur,
        tibia,
        foot,
    ]
    .into_iter()
    .fold(f64::INFINITY, f64::min)
}

fn skull_outer(p: Point) -> f64 {
    ellipsoid(p, [0.0, 1688.0, -3.0], [68.0, 88.0, 84.0])
}

/// The brain: the skull's outer ellipsoid shrunk by the skull's thickness.
fn brain_sdf(p: Point) -> f64 {
    let t = V.max(14.0);
    ellipsoid(p, [0.0, 1688.0, -3.0], [68.0 - t, 88.0 - t, 84.0 - t])
}

fn ribs(p: Point) -> f64 {
    let outer = [120.0, 150.0, 82.0];
    let t = V.max(18.0);
    let c = [0.0, 1296.0, -8.0];
    let shell = ellipsoid(p, c, outer).max(-ellipsoid(p, c, outer.map(|r| r - t)));
    let band = (p[1] / V).round() as i64 % 2 == 0 || p[0] < 1.2 * V;
    if band && p[1] > 1150.0 {
        shell
    } else {
        f64::INFINITY
    }
}

fn pelvis_bone(p: Point) -> f64 {
    let sacrum = capsule(p, [0.0, 1000.0, -58.0], [0.0, 912.0, -62.0], 24.0, 18.0);
    let crest = [104.0, 1010.0, -24.0];
    let front = [118.0, 978.0, 34.0];
    let socket = at(HIP);
    let pubis = [26.0, 872.0, 48.0];
    let r = thick(15.0);
    [
        sacrum,
        capsule(p, [0.0, 990.0, -58.0], crest, 20.0, r),
        capsule(p, crest, front, r, r),
        capsule(p, front, socket, r, r),
        capsule(p, socket, pubis, r, r),
        capsule(p, socket, [70.0, 860.0, -34.0], r, r),
    ]
    .into_iter()
    .fold(f64::INFINITY, f64::min)
}

pub fn brain(p: Point) -> bool {
    brain_sdf(fold(p)) <= 0.0
}

pub fn heart(p: Point) -> bool {
    ellipsoid(fold(p), [0.0, 1300.0, 10.0], [44.0, 48.0, 36.0]) <= 0.0
}

pub fn lung(p: Point) -> bool {
    ellipsoid(fold(p), [62.0, 1312.0, -12.0], [52.0, 108.0, 56.0]) <= 0.0
}

/// The gut: the belly below the diaphragm and the bowl of the pelvis.
pub fn gut(p: Point) -> bool {
    let p = fold(p);
    let belly = ellipsoid(p, [0.0, 1070.0, 12.0], [98.0, 110.0, 66.0]);
    let bowl = ellipsoid(p, [0.0, 965.0, 0.0], [100.0, 70.0, 70.0]);
    p[1] < 1180.0 && belly.min(bowl) <= 0.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn primitives_measure_distance() {
        let o = [0.0; 3];
        assert!((ellipsoid([20.0, 0.0, 0.0], o, [10.0, 10.0, 10.0]) - 10.0).abs() < 1e-9);
        assert!((capsule([0.0, 5.0, 7.0], o, [0.0, 10.0, 0.0], 2.0, 2.0) - 5.0).abs() < 1e-9);
        assert!((capsule([0.0, 10.0, 0.0], o, [0.0, 10.0, 0.0], 2.0, 4.0) + 4.0).abs() < 1e-9);
        // the smooth union never exceeds the hard one and blends nearby
        assert!(smin(3.0, 4.0, 10.0) < 3.0);
        assert_eq!(smin(3.0, 40.0, 10.0), 3.0);
    }

    #[test]
    fn functions_are_mirrored() {
        for p in [
            [37.0, 1300.0, 12.0],
            [250.0, 1100.0, -10.0],
            [95.0, 400.0, -40.0],
        ] {
            let q = [-p[0], p[1], p[2]];
            assert_eq!(skin(p), skin(q));
            assert_eq!(bone(p), bone(q));
            assert_eq!(lung(p), lung(q));
        }
    }

    #[test]
    fn landmarks_are_inside() {
        for j in [
            SKULL_BASE, NECK_BASE, WAIST, PELVIS, SHOULDER, ELBOW, WRIST, HIP, ANKLE,
        ] {
            assert!(skin(at(j)) < 0.0, "joint {j:?} is inside the skin");
        }
        assert!(brain(at(CORD[0])));
        assert!(heart([0.0, 1300.0, 10.0]));
        assert!(bone(at(KNEE)) < 0.0);
    }
}
