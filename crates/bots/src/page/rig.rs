//! Rig (game/client/rig.js): the skeleton built from the anatomy, with
//! the core's rig (crates/core rig.rs, as motion.js's coreRig lays it out)
//! made beside it. Angle sets are the core's `Angles`, a joint per key in
//! the rig's key order (rig.joints' keys).

use clash_core::rig as core;
use clash_core::val::Val;

pub const KNEE_AT: f64 = 0.52;

struct Type {
    name: &'static str,
    blend: f64,
    /// name, axis, sign (0: S, the side's), lo, hi
    dofs: &'static [(&'static str, usize, i8, f64, f64)],
}

const TYPES: [Type; 10] = [
    Type { name: "waist", blend: 100.0, dofs: &[("twist", 1, 1, -35.0, 35.0), ("bend", 0, 1, -15.0, 30.0), ("side", 2, 1, -15.0, 15.0)] },
    Type { name: "neck", blend: 40.0, dofs: &[("yaw", 1, 1, -25.0, 25.0), ("pitch", 0, -1, -15.0, 20.0), ("roll", 2, 1, -10.0, 10.0)] },
    Type { name: "head", blend: 40.0, dofs: &[("yaw", 1, 1, -45.0, 45.0), ("pitch", 0, -1, -30.0, 30.0), ("roll", 2, 1, -10.0, 10.0)] },
    Type { name: "shoulder", blend: 60.0, dofs: &[("flex", 0, -1, -60.0, 170.0), ("abd", 2, 0, -30.0, 150.0), ("twist", 1, 0, -60.0, 60.0)] },
    Type { name: "elbow", blend: 50.0, dofs: &[("bend", 0, -1, 0.0, 145.0)] },
    Type { name: "wrist", blend: 30.0, dofs: &[("flex", 0, -1, -50.0, 50.0), ("dev", 2, 0, -20.0, 20.0)] },
    Type { name: "knuckles", blend: 20.0, dofs: &[("curl", 0, -1, 0.0, 90.0)] },
    Type { name: "hip", blend: 80.0, dofs: &[("flex", 0, -1, -20.0, 110.0), ("abd", 2, 0, -10.0, 45.0), ("twist", 1, 0, -30.0, 30.0)] },
    Type { name: "knee", blend: 60.0, dofs: &[("bend", 0, 1, 0.0, 140.0)] },
    Type { name: "ankle", blend: 40.0, dofs: &[("pitch", 0, -1, -35.0, 25.0), ("roll", 2, 0, -10.0, 10.0)] },
];

/// The joint joining each part to its rig parent, by part id.
fn joint_of(id: &str) -> Option<usize> {
    Some(match id {
        "torso" => 0,
        "neck" => 1,
        "head" => 2,
        "upper-left-arm" | "upper-right-arm" => 3,
        "lower-left-arm" | "lower-right-arm" => 4,
        "left-hand" | "right-hand" => 5,
        "left-fingers" | "right-fingers" => 6,
        "left-leg" | "right-leg" => 7,
        "left-foot" | "right-foot" => 9,
        _ => return None,
    })
}

#[derive(Debug, Clone)]
pub struct Dof {
    pub name: &'static str,
    pub axis: usize,
    pub sign: f64,
    pub lo: f64,
    pub hi: f64,
}

#[derive(Debug, Clone)]
pub struct Joint {
    pub key: String,
    /// TYPES' index (motion.js's KIND)
    pub kind: usize,
    pub type_name: &'static str,
    pub blend: f64,
    pub dofs: Vec<Dof>,
}

fn joint(kind: usize, id: &str) -> Joint {
    let side = if id.contains("right") { -1.0 } else { 1.0 };
    let t = &TYPES[kind];
    Joint { key: id.to_string(), kind, type_name: t.name, blend: t.blend, dofs: t.dofs.iter().map(|&(name, axis, sign, lo, hi)| Dof { name, axis, sign: if sign == 0 { side } else { f64::from(sign) }, lo, hi }).collect() }
}

#[derive(Debug, Clone)]
pub struct Part {
    pub id: String,
    pub parent: Option<usize>,
    pub pivot: [f64; 3],
}

#[derive(Debug, Clone)]
pub struct Bone {
    pub id: String,
    pub part: usize,
    pub parent: Option<usize>,
    pub joint: Option<String>,
    pub knee: Option<[f64; 3]>,
}

pub struct Rig {
    pub parts: Vec<Part>,
    pub bones: Vec<Bone>,
    /// rig.joints, in key order
    pub joints: Vec<Joint>,
    pub order: Vec<usize>,
    pub core: core::Rig,
}

impl Rig {
    pub fn joint_index(&self, key: &str) -> Option<usize> {
        self.joints.iter().position(|j| j.key == key)
    }
    pub fn part_index(&self, id: &str) -> Option<usize> {
        self.parts.iter().position(|p| p.id == id)
    }
    pub fn bone_index(&self, id: &str) -> Option<usize> {
        self.bones.iter().position(|b| b.id == id)
    }
    /// A fresh angle set, every joint straight.
    pub fn zero(&self) -> core::Angles {
        self.core.zero()
    }
}

/// `anatomy`: the server's list { id, parent, pivot } (mm); `voxel_mm` snaps the knees.
pub fn build(anatomy: &Val, voxel_mm: Option<f64>) -> Result<Rig, String> {
    let list = anatomy.items();
    let ids: Vec<String> = list.iter().map(|p| p.get("id").str().unwrap_or("undefined").to_string()).collect();
    let by_id = |id: &str| ids.iter().position(|i| i == id);
    let mut parts = Vec::new();
    for (i, p) in list.iter().enumerate() {
        let par = p.get("parent");
        let parent = if par.nullish() {
            None
        } else if let Val::Num(n) = par {
            if list.get(*n as usize).is_none() {
                return Err(format!("part {}: unknown parent {}", ids[i], n));
            }
            Some(*n as usize)
        } else {
            let name = par.str().unwrap_or("");
            match by_id(name) {
                Some(ix) => Some(ix),
                None => return Err(format!("part {}: unknown parent \"{}\"", ids[i], name)),
            }
        };
        let pv = p.get("pivot");
        parts.push(Part { id: ids[i].clone(), parent, pivot: [pv.n(0) / 1000.0, pv.n(1) / 1000.0, pv.n(2) / 1000.0] });
    }
    let mut joints: Vec<Joint> = Vec::new();
    let mut bones: Vec<Bone> = parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let mut has = false;
            if p.parent.is_some() {
                if let Some(k) = joint_of(&p.id) {
                    joints.push(joint(k, &p.id));
                    has = true;
                }
            }
            Bone { id: p.id.clone(), part: i, parent: p.parent, joint: has.then(|| p.id.clone()), knee: None }
        })
        .collect();
    for side in ["left", "right"] {
        let (Some(leg), Some(foot)) = (by_id(&format!("{side}-leg")), by_id(&format!("{side}-foot"))) else { continue };
        if parts[foot].parent != Some(leg) {
            continue;
        }
        let f = parts[foot].pivot;
        let mut y = KNEE_AT * f[1];
        if let Some(mm) = voxel_mm.filter(|v| *v != 0.0) {
            let cells = y * 1000.0 / mm;
            y = (clash_core::js::round(cells - 0.5) + 0.5) * mm / 1000.0;
        }
        let key = format!("{side}-knee");
        joints.push(joint(8, &key));
        bones[foot].parent = Some(bones.len());
        bones.push(Bone { id: format!("{side}-shin"), part: leg, parent: Some(leg), joint: Some(key), knee: Some([KNEE_AT * f[0], y, KNEE_AT * f[2]]) });
    }
    let mut order = Vec::new();
    let mut done = vec![false; bones.len()];
    fn visit(i: usize, bones: &[Bone], done: &mut [bool], order: &mut Vec<usize>) {
        if done[i] {
            return;
        }
        done[i] = true;
        if let Some(p) = bones[i].parent {
            visit(p, bones, done, order);
        }
        order.push(i);
    }
    for i in 0..bones.len() {
        visit(i, &bones, &mut done, &mut order);
    }
    let core = core_rig(&parts, &bones, &joints);
    Ok(Rig { parts, bones, joints, order, core })
}

/// motion.js's coreRig: the core's rig of this one.
fn core_rig(parts: &[Part], bones: &[Bone], joints: &[Joint]) -> core::Rig {
    let j = |key: &str| joints.iter().position(|x| x.key == key);
    let part = |id: &str| parts.iter().position(|p| p.id == id);
    let bone = |id: &str| bones.iter().position(|b| b.id == id);
    let mut side = [core::SideKeys::default(); 2];
    for (i, s) in ["left", "right"].iter().enumerate() {
        side[i] = core::SideKeys {
            leg: j(&format!("{s}-leg")),
            knee: j(&format!("{s}-knee")),
            foot: j(&format!("{s}-foot")),
            arm: j(&format!("upper-{s}-arm")),
            forearm: j(&format!("lower-{s}-arm")),
            hand: j(&format!("{s}-hand")),
            fingers: j(&format!("{s}-fingers")),
            leg_part: part(&format!("{s}-leg")),
            foot_part: part(&format!("{s}-foot")),
            shin_bone: bone(&format!("{s}-shin")),
        };
    }
    core::Rig {
        parts: parts.iter().map(|p| core::Part { pivot: p.pivot, parent: p.parent }).collect(),
        bones: bones.iter().map(|b| core::Bone { part: b.part, parent: b.parent, joint: b.joint.as_deref().and_then(j), knee: b.knee }).collect(),
        joints: joints.iter().map(|x| core::Joint { kind: core::Kind::of(x.kind as u32), dofs: x.dofs.iter().map(|d| core::Dof { axis: d.axis, sign: d.sign, lo: d.lo, hi: d.hi }).collect() }).collect(),
        joint_part: joints.iter().map(|x| part(&x.key)).collect(),
        torso: j("torso"),
        neck: j("neck"),
        head: j("head"),
        head_part: part("head"),
        side,
    }
}
