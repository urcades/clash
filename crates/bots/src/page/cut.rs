//! Cut (game/client/cut.js): as far as the host needs it. Line for line.

use super::rig::Rig;
use clash_core::js;
use clash_core::rig::Angles;
use std::f64::consts::PI;

pub const JOINT_ORDER: [(&str, usize); 17] = [
    ("torso", 3),
    ("neck", 3),
    ("head", 3),
    ("upper-left-arm", 3),
    ("lower-left-arm", 1),
    ("left-hand", 2),
    ("left-fingers", 1),
    ("upper-right-arm", 3),
    ("lower-right-arm", 1),
    ("right-hand", 2),
    ("right-fingers", 1),
    ("left-leg", 3),
    ("left-foot", 2),
    ("right-leg", 3),
    ("right-foot", 2),
    ("left-knee", 1),
    ("right-knee", 1),
];
const TWO_PI: f64 = 2.0 * PI;

/// `int(x)`: rounded, never −0 (a non-finite number throws in the page:
/// None here).
pub fn int(x: f64) -> Option<i64> {
    if !x.is_finite() {
        return None;
    }
    Some(js::round(x) as i64)
}

/// Radians to the same turn in (−π, π].
pub fn wrap_yaw(a: f64) -> f64 {
    a - TWO_PI * ((a - PI) / TWO_PI).ceil()
}

/// A pose as a strike or a report takes it.
pub struct Pose<'a> {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub angles: &'a Angles,
}

/// `poseWords(pose)` joined by spaces (None where the page would throw).
pub fn pose_words(rig: &Rig, p: &Pose) -> Option<String> {
    let mut w: Vec<i64> = Vec::with_capacity(48);
    for k in 0..3 {
        w.push(int(p.pos[k] * 1000.0)?);
    }
    w.push(int(wrap_yaw(p.yaw) * 1000.0)?);
    let or0 = |v: f64| if v.is_nan() || v == 0.0 { 0.0 } else { v };
    w.push(int(or0(p.angles.lift) * 1000.0)?);
    w.push(int(wrap_yaw(or0(p.pitch)) * 1000.0)?);
    w.push(int(wrap_yaw(or0(p.roll)) * 1000.0)?);
    for (key, count) in JOINT_ORDER {
        let j = rig.joint_index(key);
        let dofs = j.map_or(0, |j| rig.joints[j].dofs.len());
        for d in 0..count {
            w.push(match j {
                Some(j) if d < dofs => int(p.angles.v[j][d] * 100.0)?,
                _ => 0,
            });
        }
    }
    Some(w.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(" "))
}
