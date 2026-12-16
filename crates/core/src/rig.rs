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
