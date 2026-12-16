//! The rig as posing reads it (`game/client/rig.js`): its parts, bones and
//! joints, and an angle set (degrees, a row per joint, in the joints'
//! order, plus the root's `lift`, `pitch` and `roll`). The page builds the
//! rig (`Rig.build`) and hands the core what it holds (`Core.rig`).

/// A joint's kind (rig.js's TYPES), by number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Waist,
    Neck,
    Head,
    Shoulder,
    Elbow,
    Wrist,
    Knuckles,
    Hip,
    Knee,
    Ankle,
}

impl Kind {
    pub fn of(n: u32) -> Kind {
        [Kind::Waist, Kind::Neck, Kind::Head, Kind::Shoulder, Kind::Elbow, Kind::Wrist, Kind::Knuckles, Kind::Hip, Kind::Knee, Kind::Ankle][n.min(9) as usize]
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Dof {
    /// 0 x, 1 y, 2 z.
    pub axis: usize,
    pub sign: f64,
    pub lo: f64,
    pub hi: f64,
}

#[derive(Clone, Debug)]
pub struct Joint {
    pub kind: Kind,
    pub dofs: Vec<Dof>,
}

#[derive(Clone, Debug)]
pub struct Part {
    pub pivot: [f64; 3],
    pub parent: Option<usize>,
}

#[derive(Clone, Debug)]
pub struct Bone {
    pub part: usize,
    pub parent: Option<usize>,
    pub joint: Option<usize>,
    pub knee: Option<[f64; 3]>,
}

/// The joints posing names, by side (0 left, 1 right): None where the rig
/// has none.
#[derive(Clone, Copy, Debug, Default)]
pub struct SideKeys {
    pub leg: Option<usize>,
    pub knee: Option<usize>,
    pub foot: Option<usize>,
    pub arm: Option<usize>,
    pub forearm: Option<usize>,
    pub hand: Option<usize>,
    pub fingers: Option<usize>,
    /// Parts and the shin bone.
    pub leg_part: Option<usize>,
    pub foot_part: Option<usize>,
    pub shin_bone: Option<usize>,
}

#[derive(Clone, Debug)]
pub struct Rig {
    pub parts: Vec<Part>,
    pub bones: Vec<Bone>,
    /// In the angle set's order (rig.joints' keys).
    pub joints: Vec<Joint>,
    /// Each joint's part (None for a knee).
    pub joint_part: Vec<Option<usize>>,
    pub torso: Option<usize>,
    pub neck: Option<usize>,
    pub head: Option<usize>,
    pub head_part: Option<usize>,
    pub side: [SideKeys; 2],
}

/// An angle set: a row of up to 3 dofs per joint, and the root's offsets.
#[derive(Clone, Debug, Default)]
pub struct Angles {
    pub v: Vec<[f64; 3]>,
    pub lift: f64,
    pub pitch: f64,
    pub roll: f64,
    pub speed: f64,
}

impl Rig {
    pub fn zero(&self) -> Angles {
        Angles { v: vec![[0.0; 3]; self.joints.len()], ..Angles::default() }
    }

    /// Holds every dof of `a` to its limits, NaN to 0 (`Rig.clamp`).
    pub fn clamp(&self, a: &mut Angles) {
        for (j, joint) in self.joints.iter().enumerate() {
            for (k, d) in joint.dofs.iter().enumerate() {
                let x = a.v[j][k];
                a.v[j][k] = if x < d.lo {
                    d.lo
                } else if x > d.hi {
                    d.hi
                } else if !x.is_nan() {
                    x
                } else {
                    0.0
                };
            }
        }
    }

    /// The sum of the pivots from part `p` up to the root.
    pub fn sum(&self, mut p: Option<usize>) -> [f64; 3] {
        let mut o = [0.0; 3];
        while let Some(i) = p {
            for (k, v) in o.iter_mut().enumerate() {
                *v += self.parts[i].pivot[k];
            }
            p = self.parts[i].parent;
        }
        o
    }
}

/// Where a body stands for [`Rig::matrices`]: its root's place and turns
/// (radians).
#[derive(Clone, Copy, Debug, Default)]
pub struct Root {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
}

// In-place column operations on the 4x4 at m[o..o+16) (rig.js's, the
// matrices kept as f32 as its Float32Array keeps them).
fn post_translate(m: &mut [f32], o: usize, x: f64, y: f64, z: f64) {
    for r in 0..3 {
        m[o + 12 + r] = (m[o + 12 + r] as f64 + (m[o + r] as f64 * x + m[o + 4 + r] as f64 * y + m[o + 8 + r] as f64 * z)) as f32;
    }
}
fn post_rotate(m: &mut [f32], o: usize, axis: usize, a: f64) {
    if a == 0.0 {
        return;
    }
    let (c, s) = (crate::js::cos(a), crate::js::sin(a));
    let (u, v) = [(1, 2), (2, 0), (0, 1)][axis];
    for r in 0..3 {
        let (mu, mv) = (m[o + 4 * u + r] as f64, m[o + 4 * v + r] as f64);
        m[o + 4 * u + r] = (c * mu + s * mv) as f32;
        m[o + 4 * v + r] = (c * mv - s * mu) as f32;
    }
}

impl Rig {
    fn rotate_joint(&self, m: &mut [f32], o: usize, j: usize, v: &[f64; 3]) {
        for (k, d) in self.joints[j].dofs.iter().enumerate() {
            post_rotate(m, o, d.axis, d.sign * v[k] * (std::f64::consts::PI / 180.0));
        }
    }

    /// World matrices of every bone (16 f32s a bone, column-major, in bone
    /// order) for `root` and the angle set `a` (used as given: clamp it
    /// first), into `out` (`Rig.matrices`).
    pub fn matrices(&self, root: &Root, a: &Angles, out: &mut Vec<f32>) {
        let n = self.bones.len();
        out.clear();
        out.resize(16 * n, 0.0);
        let mut done = vec![false; n];
        let mut order = Vec::with_capacity(n);
        for i in 0..n {
            let mut chain = vec![];
            let mut at = Some(i);
            while let Some(b) = at {
                if done[b] {
                    break;
                }
                done[b] = true;
                chain.push(b);
                at = self.bones[b].parent;
            }
            order.extend(chain.into_iter().rev());
        }
        for i in order {
            let b = &self.bones[i];
            let o = 16 * i;
            match b.parent {
                None => {
                    out[o..o + 16].fill(0.0);
                    let (c, s) = (crate::js::cos(root.yaw + std::f64::consts::PI), crate::js::sin(root.yaw + std::f64::consts::PI));
                    out[o] = c as f32;
                    out[o + 2] = (-s) as f32;
                    out[o + 5] = 1.0;
                    out[o + 8] = s as f32;
                    out[o + 10] = c as f32;
                    out[o + 15] = 1.0;
                    out[o + 12] = root.pos[0] as f32;
                    out[o + 13] = (root.pos[1] + a.lift) as f32;
                    out[o + 14] = root.pos[2] as f32;
                    post_rotate(out, o, 0, root.pitch);
                    post_rotate(out, o, 2, root.roll);
                }
                Some(p) => out.copy_within(16 * p..16 * p + 16, o),
            }
            match b.knee {
                Some(k) => {
                    post_translate(out, o, k[0], k[1], k[2]);
                    if let Some(j) = b.joint {
                        self.rotate_joint(out, o, j, &a.v[j]);
                    }
                    post_translate(out, o, -k[0], -k[1], -k[2]);
                }
                None => {
                    let p = self.parts[b.part].pivot;
                    post_translate(out, o, p[0], p[1], p[2]);
                    if let Some(j) = b.joint {
                        self.rotate_joint(out, o, j, &a.v[j]);
                    }
                }
            }
        }
    }
}
