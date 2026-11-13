//! A body's pose as integers (fold3 and the wire carry no floats), and
//! where every voxel of a posed body is.
//!
//! On the wire a pose is `5 + DOFS` integers: position x, y, z (mm, the
//! body-frame origin on the floor), yaw (mrad), lift (mm, a vertical root
//! offset), then every dof's angle (centidegrees) in `rig::JOINT_ORDER`.

use crate::anatomy::PARTS;
use crate::rig::{self, DOFS};
use crate::schema::{ArenaRead, BodyId, PartIx, VoxelKey, VoxelRow};
use crate::voxels::VOXEL_MM;

/// The largest position coordinate a pose may carry, in mm.
pub const MAX_POS_MM: u64 = 100_000;
/// The largest root lift a pose may carry, either way, in mm.
pub const MAX_LIFT_MM: i32 = 2_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pose {
    pub pos_mm: [i32; 3],
    pub yaw_mrad: i32,
    pub lift_mm: i32,
    pub angles_cdeg: [i32; DOFS],
}

impl Pose {
    /// Standing straight at `pos_mm`, facing `yaw_mrad`.
    pub fn rest(pos_mm: [i32; 3], yaw_mrad: i32) -> Pose {
        Pose {
            pos_mm,
            yaw_mrad,
            lift_mm: 0,
            angles_cdeg: [0; DOFS],
        }
    }

    /// Every angle held to its joint's limits, and the yaw reduced to the
    /// same heading within −π..=π (in mrad, rounded to a whole mrad).
    pub fn clamped(mut self) -> Pose {
        for (a, (lo, hi)) in self.angles_cdeg.iter_mut().zip(rig::limits()) {
            *a = (*a).clamp((lo * 100.0) as i32, (hi * 100.0) as i32);
        }
        let turn = 2000.0 * std::f64::consts::PI;
        let yaw = f64::from(self.yaw_mrad);
        self.yaw_mrad = (yaw - turn * (yaw / turn).round()).round() as i32;
        self
    }
}

/// Refuse a pose whose position is more than `MAX_POS_MM` from the origin
/// on any axis, or whose lift is beyond `MAX_LIFT_MM` either way. Angles
/// and yaw are never refused: [`Pose::clamped`] brings them into range.
pub fn check(pose: &Pose) -> Result<(), String> {
    for p in pose.pos_mm {
        if u64::from(p.unsigned_abs()) > MAX_POS_MM {
            return Err(format!("pose position {p} mm is beyond {MAX_POS_MM}"));
        }
    }
    if pose.lift_mm.unsigned_abs() > MAX_LIFT_MM.unsigned_abs() {
        return Err(format!(
            "pose lift {} mm is beyond {MAX_LIFT_MM}",
            pose.lift_mm
        ));
    }
    Ok(())
}

/// A pose from its `5 + DOFS` integers.
pub fn parse_pose(ints: &[i64]) -> Result<Pose, String> {
    if ints.len() != 5 + DOFS {
        return Err(format!(
            "a pose is {} integers, not {}",
            5 + DOFS,
            ints.len()
        ));
    }
    let int = |i: usize| {
        i32::try_from(ints[i]).map_err(|_| format!("pose value {} is out of range", ints[i]))
    };
    let mut pos_mm = [0; 3];
    for (k, p) in pos_mm.iter_mut().enumerate() {
        *p = int(k)?;
    }
    let mut angles_cdeg = [0; DOFS];
    for (k, a) in angles_cdeg.iter_mut().enumerate() {
        *a = int(5 + k)?;
    }
    let pose = Pose {
        pos_mm,
        yaw_mrad: int(3)?,
        lift_mm: int(4)?,
        angles_cdeg,
    };
    check(&pose)?;
    Ok(pose)
}

/// A voxel, the bone that carries it (`rig::bone_of`; its cube is
/// axis-aligned in that bone's frame, centred on `VOXEL_MM ×` the key's
/// part-local cell) and the world position of its centre, in mm.
#[derive(Clone, Debug, PartialEq)]
pub struct Placed {
    pub key: VoxelKey,
    pub row: VoxelRow,
    pub bone: u8,
    pub world_mm: [f32; 3],
}

/// Every voxel of `body` posed by `pose` (angles used as given), in
/// `VoxelKey` order. A stored voxel whose part is not in `PARTS` has no
/// bone and is skipped.
pub fn place(r: &ArenaRead<'_>, body: BodyId, pose: &Pose) -> fold3::Result<Vec<Placed>> {
    let bones = rig::matrices(pose);
    let lo = VoxelKey {
        body,
        part: 0,
        x: i16::MIN,
        y: i16::MIN,
        z: i16::MIN,
    };
    let hi = VoxelKey {
        body,
        part: (PARTS.len() - 1) as PartIx,
        x: i16::MAX,
        y: i16::MAX,
        z: i16::MAX,
    };
    r.voxels
        .range(lo..=hi)
        .map(|row| {
            let (key, row) = row?;
            let bone = rig::bone_of(key.part, key.y);
            let m = &bones[bone];
            let v = VOXEL_MM as f32;
            let l = [key.x as f32 * v, key.y as f32 * v, key.z as f32 * v];
            let world_mm =
                [0, 1, 2].map(|i| m[i] * l[0] + m[4 + i] * l[1] + m[8 + i] * l[2] + m[12 + i]);
            Ok(Placed {
                key,
                row,
                bone: bone as u8,
                world_mm,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, body_pivot};
    use crate::bodies::{self, PLAYER};
    use crate::rig::{BONES, first_dof, limits, matrices};
    use crate::schema;

    /// World mm back into the body frame (undo the root's translation and
    /// its turn of `yaw + π` about y).
    fn body_frame(pose: &Pose, w: [f32; 3]) -> [f64; 3] {
        let a = pose.yaw_mrad as f64 / 1000.0 + std::f64::consts::PI;
        let (c, s) = (a.cos(), a.sin());
        let x = w[0] as f64 - pose.pos_mm[0] as f64;
        let y = w[1] as f64 - pose.pos_mm[1] as f64 - pose.lift_mm as f64;
        let z = w[2] as f64 - pose.pos_mm[2] as f64;
        // the root maps body (x, z) to (c x + s z, −s x + c z); invert it
        [c * x - s * z, y, s * x + c * z]
    }

    fn origin(m: &[[f32; 16]; BONES], bone: usize) -> [f32; 3] {
        [m[bone][12], m[bone][13], m[bone][14]]
    }

    fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
        ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
    }

    fn placed(pose: &Pose) -> Vec<Placed> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        db.read(|r| place(r, PLAYER, pose)).unwrap()
    }

    #[test]
    fn rest_pose_places_voxels_where_they_were_generated() {
        let pose = Pose::rest([0, 0, 0], 0);
        let all = placed(&pose);
        assert!(all.len() > 1000);
        assert!(
            all.windows(2).all(|w| w[0].key < w[1].key),
            "VoxelKey order"
        );
        for p in &all {
            let pivot = body_pivot(p.key.part);
            let want = [
                (pivot[0] + VOXEL_MM * p.key.x as i32) as f64,
                (pivot[1] + VOXEL_MM * p.key.y as i32) as f64,
                (pivot[2] + VOXEL_MM * p.key.z as i32) as f64,
            ];
            let got = body_frame(&pose, p.world_mm);
            assert!(dist(got, want) < 0.01, "{:?}: {got:?} vs {want:?}", p.key);
            assert_eq!(usize::from(p.bone), rig::bone_of(p.key.part, p.key.y));
        }
    }

    #[test]
    fn yaw_faces_minus_z_at_zero() {
        let front = |yaw: i32| {
            let m = matrices(&Pose::rest([0, 0, 0], yaw));
            let h = &m[crate::anatomy::HIPS as usize];
            [h[8], h[9], h[10]] // the image of body +z
        };
        let f = front(0);
        assert!((f[0]).abs() < 1e-6 && (f[2] + 1.0).abs() < 1e-6, "{f:?}");
        let f = front(1571);
        assert!((f[0] + 1.0).abs() < 1e-3 && f[2].abs() < 1e-3, "{f:?}");
    }

    #[test]
    fn elbow_bends_forward_only() {
        let rest = Pose::rest([300, 0, -500], 400);
        let mut bent = rest;
        bent.angles_cdeg[first_dof("lower-left-arm").unwrap()] = 9000;
        let (m0, m1) = (matrices(&rest), matrices(&bent));
        let elbow = body_frame(&bent, origin(&m1, LOWER_LEFT_ARM as usize));
        let h0 = body_frame(&rest, origin(&m0, LEFT_HAND as usize));
        let h1 = body_frame(&bent, origin(&m1, LEFT_HAND as usize));
        assert!(
            h1[2] > h0[2] + 100.0,
            "hand moves to the front: {h0:?} -> {h1:?}"
        );
        assert!(h1[1] > h0[1] + 100.0, "and up: {h0:?} -> {h1:?}");
        assert!((dist(h0, elbow) - dist(h1, elbow)).abs() < 0.05);

        let mut back = rest;
        back.angles_cdeg[first_dof("lower-left-arm").unwrap()] = -9000;
        assert_eq!(back.clamped(), rest);
    }

    #[test]
    fn knee_bends_backward() {
        let rest = Pose::rest([0, 0, 0], 0);
        let mut bent = rest;
        bent.angles_cdeg[first_dof("left-knee").unwrap()] = 9000;
        let (m0, m1) = (matrices(&rest), matrices(&bent));
        let f0 = body_frame(&rest, origin(&m0, LEFT_FOOT as usize));
        let f1 = body_frame(&bent, origin(&m1, LEFT_FOOT as usize));
        assert!(
            f1[2] < f0[2] - 100.0,
            "foot moves to the back: {f0:?} -> {f1:?}"
        );
        assert!(f1[1] > f0[1] + 100.0, "and up: {f0:?} -> {f1:?}");

        let (p0, p1) = (placed(&rest), placed(&bent));
        let mut thigh = 0;
        for (a, b) in p0.iter().zip(&p1) {
            assert_eq!(a.key, b.key);
            if a.key.part == LEFT_LEG && rig::bone_of(LEFT_LEG, a.key.y) == LEFT_LEG as usize {
                thigh += 1;
                assert_eq!(a.world_mm, b.world_mm, "{:?} above the knee moved", a.key);
            }
        }
        assert!(thigh > 100);

        let k = rig::knee_y_cells(LEFT_LEG);
        let below = (k - 0.5) as i16;
        assert_eq!(rig::bone_of(LEFT_LEG, below), rig::LEFT_SHIN);
        assert_eq!(rig::bone_of(LEFT_LEG, below - 5), rig::LEFT_SHIN);
        assert_eq!(rig::bone_of(LEFT_LEG, below + 1), LEFT_LEG as usize);
        assert_eq!(rig::bone_of(LEFT_LEG, 0), LEFT_LEG as usize);
        assert_eq!(
            rig::bone_of(crate::anatomy::RIGHT_LEG, below),
            rig::RIGHT_SHIN
        );
        assert_eq!(rig::bone_of(LEFT_FOOT, -3), LEFT_FOOT as usize);
    }

    #[test]
    fn clamped_respects_every_limit() {
        let lim = limits();
        for (fill, upper) in [(i32::MAX, true), (i32::MIN, false)] {
            let mut p = Pose::rest([0, 0, 0], 0);
            p.angles_cdeg = [fill; DOFS];
            let c = p.clamped();
            for (i, &(lo, hi)) in lim.iter().enumerate() {
                let want = if upper { hi } else { lo };
                assert_eq!(c.angles_cdeg[i], (want * 100.0) as i32, "dof {i}");
            }
        }
    }

    #[test]
    fn parse_pose_rejects_bad_input() {
        let mut ints = vec![0i64; 5 + DOFS];
        ints[0] = 1200;
        ints[3] = -700;
        ints[4] = -40;
        ints[5 + 12] = 4500;
        let p = parse_pose(&ints).unwrap();
        assert_eq!(p.pos_mm, [1200, 0, 0]);
        assert_eq!((p.yaw_mrad, p.lift_mm), (-700, -40));
        assert_eq!(p.angles_cdeg[12], 4500);

        assert!(parse_pose(&ints[..39]).is_err());
        assert!(parse_pose(&[ints.clone(), vec![0]].concat()).is_err());
        let mut far = ints.clone();
        far[2] = -200_000;
        assert!(parse_pose(&far).is_err());
        let mut huge = ints.clone();
        huge[5] = i64::from(i32::MAX) + 1;
        assert!(parse_pose(&huge).is_err());
        huge[5] = 0;
        huge[1] = i64::MIN;
        assert!(parse_pose(&huge).is_err());
    }

    #[test]
    fn lift_is_bounded() {
        let mut ints = vec![0i64; 5 + DOFS];
        for lift in [-2000, 2000] {
            ints[4] = lift;
            assert_eq!(parse_pose(&ints).unwrap().lift_mm, lift as i32);
        }
        for lift in [-2001, 2001, i64::from(i32::MAX)] {
            ints[4] = lift;
            assert!(parse_pose(&ints).is_err(), "lift {lift}");
        }
        let mut p = Pose::rest([0, 0, 0], 0);
        assert!(check(&p).is_ok());
        p.lift_mm = -2001;
        assert!(check(&p).is_err());
        p.lift_mm = 0;
        p.pos_mm[2] = 100_001;
        assert!(check(&p).is_err());
    }

    #[test]
    fn yaw_is_reduced_modulo_a_turn() {
        for yaw in [i32::MAX, i32::MIN, 7000, -7000, 3141, -3141, 400, 0] {
            let raw = Pose::rest([100, 0, -300], yaw);
            let c = raw.clamped();
            assert!(c.yaw_mrad.abs() <= 3142, "{yaw} -> {}", c.yaw_mrad);
            let (a, b) = (matrices(&raw), matrices(&c));
            // rounding to whole mrad moves a bone at most ~0.5 mrad
            for (ma, mb) in a.iter().zip(&b) {
                for (i, (x, y)) in ma.iter().zip(mb).enumerate() {
                    let tol = if (12..15).contains(&i) { 1.0 } else { 1e-3 };
                    assert!((x - y).abs() < tol, "{yaw}: element {i}: {x} vs {y}");
                }
            }
        }
        assert_eq!(Pose::rest([0, 0, 0], 400).clamped().yaw_mrad, 400);
        assert_eq!(Pose::rest([0, 0, 0], 7000).clamped().yaw_mrad, 717);
    }

    /// A stored voxel whose part is not in `PARTS` is skipped, not a panic.
    #[test]
    fn place_skips_unknown_parts() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        let pose = Pose::rest([0, 0, 0], 0);
        let before = db.read(|r| place(r, PLAYER, &pose)).unwrap();
        db.write(|tx| {
            for part in [16, 17, 200, PartIx::MAX] {
                let key = VoxelKey {
                    body: PLAYER,
                    part,
                    x: 0,
                    y: 0,
                    z: 0,
                };
                let row = VoxelRow {
                    tissue: schema::Tissue::Bone,
                    state: schema::VoxelState::Intact,
                };
                tx.voxels.upsert(key, row)?;
            }
            Ok(())
        })
        .unwrap();
        let after = db.read(|r| place(r, PLAYER, &pose)).unwrap();
        assert_eq!(after, before);
        let cells = db.read(|r| crate::strike::body_cells(r, PLAYER)).unwrap();
        assert!(cells.iter().all(|(k, _, _)| (k.part as usize) < 16));
    }

    /// The poses pinned by the shared fixture.
    fn fixture_poses() -> Vec<Pose> {
        let lim = limits();
        let at = |f: &dyn Fn(f32, f32) -> f32| {
            let mut p = Pose::rest([0, 0, 0], 0);
            for (i, &(lo, hi)) in lim.iter().enumerate() {
                p.angles_cdeg[i] = (f(lo, hi) * 100.0) as i32;
            }
            p
        };
        let mut mixed = at(&|_, _| 0.0);
        for (i, &(lo, hi)) in lim.iter().enumerate() {
            let span = ((hi - lo) * 100.0) as i32;
            mixed.angles_cdeg[i] = (lo * 100.0) as i32 + span * ((i as i32 * 37 + 11) % 100) / 100;
        }
        mixed.pos_mm = [-350, 120, 480];
        mixed.yaw_mrad = -2400;
        mixed.lift_mm = -40;
        let mut bends = Pose::rest([0, 0, 0], 0);
        for key in [
            "lower-left-arm",
            "lower-right-arm",
            "left-knee",
            "right-knee",
        ] {
            bends.angles_cdeg[first_dof(key).unwrap()] = 9000;
        }
        vec![
            Pose::rest([0, 0, 0], 0),
            Pose::rest([1000, 0, -2000], 700),
            at(&|_, hi| hi),
            at(&|lo, _| lo),
            mixed,
            bends,
        ]
    }

    fn pose_ints(p: &Pose) -> Vec<i64> {
        let mut v: Vec<i64> = p.pos_mm.iter().map(|&x| x.into()).collect();
        v.push(p.yaw_mrad.into());
        v.push(p.lift_mm.into());
        v.extend(p.angles_cdeg.iter().map(|&x| i64::from(x)));
        v
    }

    /// Translation to 3 decimals (mm); rotation elements to 6, so the
    /// browser can be held to 1e-4 on them.
    fn num(x: f32, translation: bool) -> String {
        let s = if translation {
            format!("{x:.3}")
        } else {
            format!("{x:.6}")
        };
        if s.trim_start_matches('-')
            .chars()
            .all(|c| c == '0' || c == '.')
        {
            s.trim_start_matches('-').to_string()
        } else {
            s
        }
    }

    fn fixture() -> String {
        let order: Vec<String> = rig::JOINT_ORDER
            .iter()
            .map(|(k, n)| format!("[\"{k}\",{n}]"))
            .collect();
        let limits: Vec<String> = rig::limits()
            .iter()
            .map(|(lo, hi)| format!("[{lo},{hi}]"))
            .collect();
        let cases: Vec<String> = fixture_poses()
            .iter()
            .map(|p| {
                let ints: Vec<String> = pose_ints(p).iter().map(|v| v.to_string()).collect();
                let ms: Vec<String> = matrices(p)
                    .iter()
                    .map(|m| {
                        let e: Vec<String> = m
                            .iter()
                            .enumerate()
                            .map(|(i, &x)| num(x, (12..15).contains(&i)))
                            .collect();
                        format!("[{}]", e.join(","))
                    })
                    .collect();
                assert_eq!(parse_pose(&pose_ints(p)), Ok(*p));
                format!(
                    "{{\"pose\":[{}],\"matrices\":[{}]}}",
                    ints.join(","),
                    ms.join(",")
                )
            })
            .collect();
        format!(
            "{{\"voxel_mm\":{VOXEL_MM},\"joint_order\":[{}],\"limits\":[{}],\
             \"knee_below\":{{\"left\":{},\"right\":{}}},\"anatomy\":{},\"cases\":[\n{}\n]}}\n",
            order.join(","),
            limits.join(","),
            rig::knee_y_cells(crate::anatomy::LEFT_LEG),
            rig::knee_y_cells(crate::anatomy::RIGHT_LEG),
            crate::anatomy::anatomy_json().to_string(),
            cases.join(",\n")
        )
    }

    #[test]
    fn fixture_is_current() {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/poses.json");
        let want = fixture();
        if std::env::var("UPDATE_FIXTURES").as_deref() == Ok("1") {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, &want).unwrap();
        }
        let have = std::fs::read_to_string(&path).unwrap_or_else(|e| {
            panic!(
                "{}: {e} (regenerate with UPDATE_FIXTURES=1)",
                path.display()
            )
        });
        assert!(
            have == want,
            "{} is stale: regenerate with UPDATE_FIXTURES=1",
            path.display()
        );
    }
}
