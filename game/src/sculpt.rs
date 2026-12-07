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
pub const KNEE: [i32; 3] = [98, 502, 8];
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

/// The arteries (blood, slice 1), left side, mm: the lines their runs
/// follow, beside the bone with the nerve. An artery only relabels Muscle
/// cells along its run (`voxels::lay_arteries`): it may pass through other
/// inner tissue (the gut, the heart, the bone and nerve of a thin forearm)
/// without changing it, so where a limb has no muscle the run has a gap.
///
/// Creature hook: this layout is body data. A giant, a dragon or an undead
/// would carry its own lines (or none: a skeleton or a slime has no
/// arteries); today every body is the human one.
///
/// The trunk: down the midline (x = 0) from the heart to the bowl of the
/// pelvis, where the runs into the legs leave it. Thin.
pub const TRUNK_ARTERY: [[i32; 3]; 4] = [
    [0, 1290, 0],
    [0, 1200, 0],
    [0, 1100, -10],
    [0, 980, -10],
];
/// The neck: one up each side, from the top of the chest to under the
/// jaw. Two cells thick.
pub const NECK_ARTERY: [[i32; 3]; 3] = [[30, 1410, 10], [40, 1500, 10], [40, 1570, 10]];
/// The thigh: from the trunk's end, out through the groin and down the
/// inside of the thigh to the knee (in front of it, where the knee has
/// muscle). Two cells thick.
pub const THIGH_ARTERY: [[i32; 3]; 6] = [
    [0, 980, -10],
    [60, 950, 10],
    [80, 880, 20],
    [76, 700, 20],
    [88, 560, 10],
    [90, 510, 30],
];
/// The shin: from the knee down behind the bone to the ankle and one row
/// into the foot, so a foot cut off shows it in both faces. Thin.
pub const SHIN_ARTERY: [[i32; 3]; 5] = [
    [90, 510, 30],
    [84, 440, -30],
    [90, 300, -40],
    [96, 150, -20],
    [110, 70, 0],
];
/// The upper arm: from the shoulder down the inside front of the humerus
/// to above the elbow. Two cells thick.
pub const UPPER_ARM_ARTERY: [[i32; 3]; 3] = [[176, 1390, 10], [200, 1260, 20], [222, 1190, 20]];
/// The forearm: from the elbow along the bone to the wrist and into the
/// first rows of the hand. Thin; the forearm is mostly bone and nerve, so
/// it has the most gaps.
pub const FOREARM_ARTERY: [[i32; 3]; 5] = [
    [222, 1190, 20],
    [240, 1100, 10],
    [256, 1040, 0],
    [272, 960, 10],
    [298, 862, 0],
];

/// How a body's figures shape the sculpt (stats and builds, slice 1): each
/// a factor that is exactly 1 for the default body, so every radius below
/// is then exactly as written and the body is today's, voxel for voxel.
/// `frame` widens or narrows the cladding and the limb bones; `muscle`
/// thickens the muscle most where it shows (shoulders, upper arms, chest,
/// thighs, calves); `fat` is the fat over it, 1 the default single layer
/// in the trunk, 0 none, 2 a soft body. Joints never move: what grows on
/// a limb grows outward from the bone, and the hands, the feet and the
/// head are as they are.
///
/// Creatures, slice 1a: `form` is the sculpt's form, [`MALE`] (today's
/// body) or [`FEMALE`] (the woman: more curve at the hips and waist, the
/// breasts, narrower shoulders, neck and arms; the same joints, rig and
/// height, so every swing and every armour piece falls as on the man). A
/// byte, never a float; the default body is male.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shape {
    pub frame: f64,
    pub muscle: f64,
    pub fat: f64,
    pub form: u8,
}

/// The forms (creatures 1a; `Profile::form`).
pub const MALE: u8 = 0;
pub const FEMALE: u8 = 1;
/// (creatures 6, the owner after slice 5) The automaton's doll: a smooth
/// mannequin of the man's joints and height ([`doll`]), never a stored
/// form (a `Build`'s form stays [`MALE`]; `Build::shape` gives it the
/// automaton). Male in every number that differs by form.
pub const DOLL: u8 = 2;

impl Shape {
    pub const DEFAULT: Shape = Shape {
        frame: 1.0,
        muscle: 1.0,
        fat: 1.0,
        form: MALE,
    };

    /// Whether this is the female form.
    fn female(&self) -> bool {
        self.form == FEMALE
    }

    /// `male` for the male form, `female` for the female: the sculpt's
    /// numbers that differ by form (the male's exactly as they were).
    fn by_form(&self, male: f64, female: f64) -> f64 {
        if self.female() { female } else { male }
    }

    /// A radius `r` grown by the frame, by `wm` of the muscle's growth and
    /// by `wf` of [`FAT_MM`] for each unit of fat past the default.
    /// Exactly `r` for the default shape.
    fn grow(&self, r: f64, wm: f64, wf: f64) -> f64 {
        r * self.frame * (1.0 + wm * (self.muscle - 1.0)) + wf * (self.fat - 1.0) * FAT_MM
    }

    /// An ellipsoid's radii grown: across (x) by `lat` of [`Shape::grow`]'s
    /// change (a trunk that grew its full share sideways would swallow the
    /// arms, whose joints stay put), front to back (z) by all of it, along
    /// the body (y) not at all. Exactly `r` for the default shape.
    fn grow3(&self, r: Point, wm: f64, wf: f64, lat: f64) -> Point {
        let x = r[0] + lat * (self.grow(r[0], wm, wf) - r[0]);
        [x, r[1], self.grow(r[2], wm, wf)]
    }
}

/// The fat one unit of the fat figure lays on where it gathers, mm.
pub const FAT_MM: f64 = 20.0;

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
    skin_of(p, &Shape::DEFAULT)
}

/// [`skin`] for a body of `shape`.
pub fn skin_of(p: Point, shape: &Shape) -> f64 {
    let d = skin_formed(p, shape);
    // (creatures 1a: below the armpit, the column the arm's parts take
    // holds no more of a woman's flesh than of the man's of her build, so
    // her hips and thighs never reach her hands)
    if shape.female() && p[0].abs() >= ARM_COLUMN_X && p[1] < ARM_COLUMN_TOP {
        return d.max(skin_formed(p, &Shape { form: MALE, ..*shape }));
    }
    d
}

/// Where the arm's column below the armpit begins (`voxels::ARMPIT`'s
/// lowest is 196: a cell centred 10 mm inside it is the trunk's last), and
/// how high it is held for the woman, mm.
const ARM_COLUMN_X: f64 = 190.0;
const ARM_COLUMN_TOP: f64 = 1000.0;

fn skin_formed(p: Point, shape: &Shape) -> f64 {
    let p = fold(p);
    let d = if shape.form == DOLL {
        doll(p)
    } else {
        let d = smin(head(p), neck(p, shape), 22.0);
        let d = smin(d, trunk(p, shape), 26.0);
        let d = smin(d, arm(p, shape), 16.0);
        smin(d, leg(p, shape), 40.0)
    };
    let d = d.max(-p[1]);
    if p[1] < CROTCH {
        d.max(V / 2.0 - p[0])
    } else {
        d
    }
}

/// (creatures 6) The doll's ball joints (left side): centre and radius,
/// mm: the head on its neck, the shoulders, elbows, wrists, hips, knees
/// and ankles. Each a sphere a little wider than the limb either side of
/// it, joined to them with no blend, so it reads as a ball between two
/// shells (`voxels::automaton` makes its cells frame; the works plate
/// leaves them bare).
pub const DOLL_BALLS: [(Point, f64); 7] = [
    ([0.0, 1562.0, -8.0], 50.0),
    ([196.0, 1390.0, 0.0], 56.0),
    ([238.0, 1126.0, -14.0], 42.0),
    ([279.0, 890.0, 0.0], 36.0),
    ([94.0, 900.0, 0.0], 72.0),
    ([98.0, 502.0, 8.0], 56.0),
    ([106.0, 92.0, -10.0], 42.0),
];

/// Whether `p` (body space, mm) is inside one of the doll's balls.
pub fn doll_ball(p: Point) -> bool {
    let p = fold(p);
    DOLL_BALLS.iter().any(|&(c, r)| len(sub(p, c)) <= r)
}

/// (creatures 6) The automaton's doll (left side, folded): a mannequin
/// of the man's joints and height with none of his muscle. An egg of a
/// head with no nose, jaw or chin (a soft brow keeps its lenses' row on
/// the face), a plain column of a neck, a smooth chest and belly and
/// pelvis, plain tapered limbs, the man's paddle hands and feet; each
/// limb meets its neighbour at a ball ([`DOLL_BALLS`]), unblended.
fn doll(p: Point) -> f64 {
    let cranium = ellipsoid(p, [0.0, 1688.0, -5.0], [82.0, 100.0, 94.0]);
    let face = ellipsoid(p, [0.0, 1624.0, 22.0], [60.0, 72.0, 74.0]);
    let brow = capsule(p, [0.0, 1690.0, 82.0], [44.0, 1688.0, 66.0], 14.0, 12.0);
    let head = smin(smin(cranium, face, 34.0), brow, 16.0);
    let neck = capsule(p, [0.0, 1430.0, -4.0], [0.0, 1590.0, -6.0], 46.0, 40.0);
    let chest = ellipsoid(p, [0.0, 1296.0, 4.0], [150.0, 176.0, 118.0]);
    let girdle = capsule(p, [0.0, 1446.0, -12.0], [170.0, 1386.0, -6.0], 52.0, 44.0);
    let abdomen = ellipsoid(p, [0.0, 1096.0, 6.0], [122.0, 160.0, 94.0]);
    let pelvis = ellipsoid(p, [0.0, 944.0, -6.0], [150.0, 112.0, 102.0]);
    let seat = ellipsoid(p, [60.0, 900.0, -50.0], [80.0, 90.0, 70.0]);
    let trunk = smin(smin(chest, girdle, 40.0), abdomen, 60.0);
    let trunk = smin(smin(trunk, pelvis, 50.0), seat, 40.0);
    let (s, e, w) = (at(SHOULDER), at(ELBOW), at(WRIST));
    let upper = capsule(p, s, e, 42.0, 28.0);
    let fore = capsule(p, e, w, 32.0, 28.0);
    let palm = ellipsoid(p, at(PALM), [46.0, 58.0, 22.0]);
    let fingers = ellipsoid(p, [305.0, 742.0, 0.0], [40.0, 56.0, 15.0]);
    let thumb = capsule(p, [323.0, 867.0, 6.0], [342.0, 820.0, 10.0], 15.0, 12.0);
    let hand = smin(smin(palm, fingers, 18.0), thumb, 10.0);
    let (h, k, a) = (at(HIP), at(KNEE), at(ANKLE));
    let thigh = capsule(p, h, k, 66.0, 40.0);
    let shin = capsule(p, k, a, 40.0, 30.0);
    let calf = ellipsoid(p, [104.0, 330.0, -14.0], [44.0, 140.0, 46.0]);
    let shin = smin(shin, calf, 40.0);
    let heel = capsule(p, [106.0, 48.0, -40.0], [110.0, 34.0, 120.0], 44.0, 36.0);
    let toes = capsule(p, [110.0, 30.0, 110.0], [112.0, 26.0, 172.0], 30.0, 24.0);
    let foot = smin(heel, toes, 16.0);
    let balls = DOLL_BALLS.iter().map(|&(c, r)| len(sub(p, c)) - r).fold(f64::INFINITY, f64::min);
    [smin(head, neck, 12.0), smin(trunk, neck, 20.0), upper, fore, hand, thigh, shin, foot, balls]
        .into_iter()
        .fold(f64::INFINITY, f64::min)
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

fn neck(p: Point, s: &Shape) -> f64 {
    let g = |r: f64| s.grow(r, 0.5, 0.3);
    // (creatures 1a: the woman's neck a little slimmer)
    let (lo, hi) = (s.by_form(64.0, FEMALE_NECK[0]), s.by_form(54.0, FEMALE_NECK[1]));
    capsule(p, [0.0, 1440.0, -2.0], [0.0, 1600.0, -6.0], g(lo), g(hi))
}

/// `p` moved in by `by` mm across (x): a primitive evaluated there stands
/// `by` further out, so what grows on a limb grows away from the body.
/// (Only growth moves a primitive: a thinner limb thins about its bone.)
fn out(p: Point, by: f64) -> Point {
    [p[0] - by.max(0.0), p[1], p[2]]
}

/// The least share of its default radius a limb's primitive keeps: the
/// bone and the nerve must still pass the elbow, wrist and knee buried.
const ARM_LEAST: f64 = 0.88;

fn trunk(p: Point, s: &Shape) -> f64 {
    let f = |m: f64, w: f64| s.by_form(m, w);
    let chest = ellipsoid(p, [0.0, 1292.0, 6.0], s.grow3([f(150.0, FEMALE_CHEST_X), 180.0, 124.0], 0.5, 0.4, 0.5));
    let gm = |r: f64| s.grow(r, 0.6, 0.2);
    let girdle = capsule(
        p,
        [0.0, 1450.0, -14.0],
        [176.0, 1378.0, -8.0],
        gm(f(50.0, FEMALE_GIRDLE[0])),
        gm(f(40.0, FEMALE_GIRDLE[1])),
    );
    // the upper trapezius: a ridge whose top falls evenly from beside the
    // neck to the deltoid, 1 mm down for every 2 mm out
    let gt = |r: f64| s.grow(r, 1.0, 0.2);
    let trapezius = capsule(
        p,
        [40.0, 1488.0, -24.0],
        [230.0, 1393.0, -14.0],
        gt(f(32.0, FEMALE_TRAPEZIUS[0])),
        gt(f(28.0, FEMALE_TRAPEZIUS[1])),
    );
    let pec = ellipsoid(p, [64.0, 1320.0, 70.0], s.grow3([70.0, 56.0, 46.0], 1.0, 0.3, 0.5));
    // (creatures 1a: the woman's lats further in, thinner and flatter, and
    // blended more softly below, so her back tapers from the shoulders to
    // the waist with no lobe of its own beside her narrower chest)
    let lat_at = if s.female() { FEMALE_LAT_AT } else { [112.0, 1236.0, -34.0] };
    let lat_r = if s.female() { FEMALE_LAT_R } else { [52.0, 110.0, 74.0] };
    let lat = ellipsoid(p, lat_at, s.grow3(lat_r, 0.8, 0.3, 0.5));
    // a modest deltoid: a rounded cap a little wider than the arm below
    // (it grows round, and outward from the shoulder)
    let (d0, d2) = (f(64.0, FEMALE_DELTOID[0]), f(62.0, FEMALE_DELTOID[1]));
    let dr = s.grow(d0, 1.0, 0.2);
    let deltoid = ellipsoid(
        out(p, dr - d0),
        [212.0, 1356.0, 0.0],
        [dr, s.grow(d0, 1.0, 0.2), s.grow(d2, 1.0, 0.2)],
    );
    // (creatures 1a: the woman's fat gathers at the hips, glutes and thighs
    // more, and on the belly less)
    let (belly_wf, hip_wf) = (f(1.0, FEMALE_BELLY_WF), f(0.8, FEMALE_HIP_WF));
    let abdomen = ellipsoid(p, [0.0, 1090.0, 8.0], s.grow3([f(128.0, FEMALE_ABDOMEN_X), 160.0, 98.0], 0.3, belly_wf, 0.7));
    // (creatures 1a: her hips wider and deeper and her glutes fuller; her
    // fat gathers there more)
    let more = |r: Point, add: Point| if s.female() { [r[0] + add[0], r[1] + add[1], r[2] + add[2]] } else { r };
    let pelvis = ellipsoid(
        p,
        [0.0, 942.0, -4.0],
        more(s.grow3([156.0, 118.0, 104.0], 0.2, hip_wf, 0.7), FEMALE_PELVIS_ADD),
    );
    let glute = ellipsoid(
        p,
        [64.0 + f(0.0, FEMALE_GLUTE_OUT), 892.0, -66.0],
        more(s.grow3([84.0, 100.0, 76.0], 0.8, hip_wf, 0.7), FEMALE_GLUTE_ADD),
    );
    let d = smin(chest, girdle, 36.0);
    let d = smin(d, trapezius, 30.0);
    let d = smin(d, pec, 24.0);
    let d = smin(d, lat, f(30.0, FEMALE_LAT_BLEND));
    let d = smin(d, deltoid, 30.0);
    let d = smin(d, abdomen, 50.0);
    let d = smin(d, pelvis, 46.0);
    let d = smin(d, glute, 30.0);
    if s.female() {
        smin(d, breast_sdf(p, s), FEMALE_BREAST_BLEND)
    } else {
        d
    }
}

/// The woman's breast (creatures 1a), left side: an ellipsoid over the
/// pectoral, inside the arm's swing, growing with the fat figure.
fn breast_sdf(p: Point, s: &Shape) -> f64 {
    ellipsoid(p, FEMALE_BREAST_AT, s.grow3(FEMALE_BREAST_R, 0.0, FEMALE_BREAST_WF, 0.5))
}

/// Whether a cell centred at `p` is breast (creatures 1a): inside the
/// woman's breast and in front of her chest and pectoral, so fat, as a
/// breast is. Never for the male form.
pub fn breast(p: Point, s: &Shape) -> bool {
    if !s.female() {
        return false;
    }
    let p = fold(p);
    let chest = ellipsoid(p, [0.0, 1292.0, 6.0], s.grow3([FEMALE_CHEST_X, 180.0, 124.0], 0.5, 0.4, 0.5));
    let pec = ellipsoid(p, [64.0, 1320.0, 70.0], s.grow3([70.0, 56.0, 46.0], 1.0, 0.3, 0.5));
    breast_sdf(p, s) <= 0.0 && chest > 0.0 && pec > 0.0
}

// The woman's numbers (creatures 1a, design 4.2), mm: where they differ
// from the man's, each beside the man's own in the sculpt above. Her
// joints, rig and height are his.
/// The chest's half-width (the man's 150).
const FEMALE_CHEST_X: f64 = 140.0;
/// The shoulder girdle's radii (the man's 50, 40).
const FEMALE_GIRDLE: [f64; 2] = [44.0, 36.0];
/// The upper trapezius's radii (the man's 32, 28).
const FEMALE_TRAPEZIUS: [f64; 2] = [26.0, 22.0];
/// The deltoid's radii across and front to back (the man's 64, 62).
const FEMALE_DELTOID: [f64; 2] = [56.0, 54.0];
/// The abdomen's half-width: the waist curves in (the man's 128).
const FEMALE_ABDOMEN_X: f64 = 110.0;
/// Her latissimus (the man's at [112, 1236, −34], r [52, 110, 74], blend
/// 30): in beside her narrower chest and waist, thinner across and flatter
/// at the back, and melted in by a wider blend.
const FEMALE_LAT_AT: Point = [98.0, 1240.0, -30.0];
const FEMALE_LAT_R: Point = [40.0, 100.0, 56.0];
const FEMALE_LAT_BLEND: f64 = 48.0;
/// What her pelvis adds to the man's radii (his 156, 118, 104, grown).
const FEMALE_PELVIS_ADD: Point = [28.0, 0.0, 6.0];
/// How much further out her glutes' centre is (his 64), and what they add
/// to his radii (84, 100, 76, grown).
const FEMALE_GLUTE_OUT: f64 = 10.0;
const FEMALE_GLUTE_ADD: Point = [12.0, 6.0, 10.0];
/// What her thigh adds at its top (his 86, grown), tapering to the same
/// knee.
const FEMALE_THIGH_ADD: f64 = 6.0;
/// The fat one unit of the fat figure lays on the hips, glutes and thighs
/// (the man's 0.8) and on the belly (the man's 1.0).
const FEMALE_HIP_WF: f64 = 1.0;
const FEMALE_BELLY_WF: f64 = 0.7;
/// The breast: its centre (left side), radii, its fat growth, and the
/// blend that joins it to the chest.
const FEMALE_BREAST_AT: Point = [64.0, 1272.0, 106.0];
const FEMALE_BREAST_R: Point = [60.0, 62.0, 56.0];
const FEMALE_BREAST_WF: f64 = 0.6;
const FEMALE_BREAST_BLEND: f64 = 24.0;
/// The neck's radii at its base and top (the man's 64, 54).
const FEMALE_NECK: [f64; 2] = [56.0, 48.0];
/// The upper arm's and forearm's radii, × (never below [`ARM_LEAST`] of
/// the man's).
const FEMALE_ARM: f64 = 0.92;

fn arm(p: Point, sh: &Shape) -> f64 {
    let (s, e, w) = (at(SHOULDER), at(ELBOW), at(WRIST));
    // the upper arm: biceps in front and triceps behind make its belly,
    // narrowing to a slim elbow (each grows outward: its inner side stays
    // where the arm meets the trunk)
    // (creatures 1a: the woman's arm slimmer, by [`FEMALE_ARM`], never
    // below the least the bone and the nerve need)
    let af = sh.by_form(1.0, FEMALE_ARM);
    let g = |r: f64| (af * sh.grow(r, 1.0, 0.3)).max(ARM_LEAST * r);
    let upper = capsule(out(p, g(44.0) - 44.0), s, e, g(44.0), g(24.0));
    let limb3 = |r: Point, wm: f64, wf: f64| {
        let g = |v: f64| (af * sh.grow(v, wm, wf)).max(ARM_LEAST * v);
        [g(r[0]), r[1], g(r[2])]
    };
    let bi = limb3([54.0, 70.0, 42.0], 1.0, 0.3);
    let biceps = ellipsoid(out(p, bi[0] - 54.0), [218.0, 1240.0, 18.0], bi);
    let tri = limb3([40.0, 80.0, 44.0], 1.0, 0.3);
    let triceps = ellipsoid(out(p, tri[0] - 40.0), [216.0, 1256.0, -26.0], tri);
    // the forearm: a belly just below the elbow, tapering to a round wrist
    let gf = |r: f64| (af * sh.grow(r, 0.6, 0.1)).max(ARM_LEAST * r);
    let forearm = capsule(out(p, gf(24.0) - 24.0), e, w, gf(24.0), gf(28.0));
    // the elbow: narrow across, deep front to back
    let elbow = ellipsoid(p, e, [24.0, 36.0, 40.0].map(|r| r * sh.frame.max(ARM_LEAST)));
    let be = limb3([48.0, 66.0, 42.0], 0.7, 0.1);
    let belly = ellipsoid(out(p, be[0] - 48.0), [246.0, 1062.0, -8.0], be);
    // narrow across, but never too thin front to back for the bone and
    // the nerve to pass one behind the other, buried
    let deep = (30.0 * sh.frame).max(1.5 * V);
    let lo = [(af * sh.grow(32.0, 0.4, 0.0)).max(ARM_LEAST * 32.0), 90.0, deep];
    let lower = ellipsoid(out(p, lo[0] - 32.0), [268.0, 956.0, -4.0], lo);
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

fn leg(p: Point, s: &Shape) -> f64 {
    let (h, k, a) = (at(HIP), at(KNEE), at(ANKLE));
    // the thigh tapers steadily to the knee; the quads add depth in front
    // (creatures 1a: the woman's thigh fuller at the top, where fat
    // gathers on it more, tapering to the man's knee)
    let gt = |r: f64| s.grow(r, 0.8, 0.8).max(ARM_LEAST * r);
    let top = if s.female() {
        s.grow(86.0, 0.8, FEMALE_HIP_WF).max(ARM_LEAST * 86.0) + FEMALE_THIGH_ADD
    } else {
        gt(86.0)
    };
    let thigh = capsule(p, h, k, top, gt(46.0));
    let limb3 = |r: Point, wm: f64, wf: f64| {
        let g = |v: f64| s.grow(v, wm, wf).max(ARM_LEAST * v);
        [g(r[0]), r[1], g(r[2])]
    };
    let quad = ellipsoid(p, [98.0, 720.0, 40.0], limb3([52.0, 210.0, 60.0], 1.0, 0.6));
    let knee = ellipsoid(p, [98.0, 500.0, 14.0], [50.0, 50.0, 48.0].map(|r| r * s.frame.max(ARM_LEAST)));
    let gs = |r: f64| s.grow(r, 0.3, 0.2).max(ARM_LEAST * r);
    let shin = capsule(p, k, a, gs(40.0), gs(40.0));
    let calf = ellipsoid(p, [108.0, 334.0, -30.0], limb3([68.0, 160.0, 68.0], 1.0, 0.3));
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
    bone_of(p, &Shape::DEFAULT)
}

/// [`bone`] for a body of `shape`: the frame thickens or thins the
/// collarbones and the limbs' long bones (never below what the grid can
/// show); the skull, spine, ribs, pelvis and the hands' and feet's bones
/// are as they are.
pub fn bone_of(p: Point, shape: &Shape) -> f64 {
    let p = fold(p);
    let f = shape.frame;
    let tf = |r: f64| thick(r * f);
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
        tf(12.0),
        tf(12.0),
    );
    let scapula = ellipsoid(p, [100.0, 1340.0, -74.0], [48.0, 66.0, thick(10.0)]);

    let (s, e, w) = (at(SHOULDER), at(ELBOW), at(WRIST));
    let humerus = capsule(p, s, e, tf(14.0), tf(14.0))
        .min(ellipsoid(p, s, [26.0, 26.0, 26.0].map(|r| r * f)))
        .min(ellipsoid(p, e, [24.0, 20.0, 22.0].map(|r| r * f)));
    let forearm = capsule(p, e, w, tf(13.0), tf(14.0));
    let hand = capsule(p, w, at(PALM), thick(10.0), thick(10.0));
    let finger = capsule(p, at(KNUCKLES), [312.0, 700.0, 0.0], thick(8.0), thick(8.0));

    let (h, k, a) = (at(HIP), at(KNEE), at(ANKLE));
    let femur = capsule(p, h, k, tf(18.0), tf(18.0))
        .min(ellipsoid(p, h, [28.0, 28.0, 28.0].map(|r| r * f)))
        .min(capsule(
            p,
            h,
            [130.0, 930.0, -6.0],
            tf(18.0),
            tf(18.0),
        ))
        .min(ellipsoid(p, k, [32.0, 24.0, 28.0].map(|r| r * f)));
    let tibia = capsule(p, k, a, tf(16.0), tf(16.0))
        .min(ellipsoid(p, [98.0, 478.0, 6.0], [30.0, 18.0, 28.0].map(|r| r * f)))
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

/// (Fix-ups, call 5) Whether body-space `p` lies in a rib: in the rib
/// cage's banded shell ([`ribs`]) and off the midline, where the shell is
/// solid sternum and spine. Which cells are rib is the spawn fill's bone
/// at these points (`breaks::ribs_for`).
pub fn rib(p: Point) -> bool {
    let q = fold(p);
    q[0] >= 1.2 * V && ribs(q) <= 0.0
}

/// (Fix-ups, call 5) Whether body-space `p` lies in the skull's shell
/// round the brain (not the jaw or chin).
pub fn skull(p: Point) -> bool {
    let q = fold(p);
    skull_outer(q) <= 0.0 && brain_sdf(q) > 0.0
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

/// (creatures, slice 3) The skeleton's core (design 7.2): an ellipsoid
/// behind its ribs, at the heart's place a little back, touching the front
/// of the spine so the signal can leave it. Its voxels are the Brain slot.
pub const CORE_AT: Point = [0.0, 1300.0, -10.0];
pub const CORE_R: Point = [46.0, 50.0, 40.0];

/// Whether `p` is inside the skeleton's core ([`CORE_AT`], [`CORE_R`]).
pub fn core(p: Point) -> bool {
    ellipsoid(fold(p), CORE_AT, CORE_R) <= 0.0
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
