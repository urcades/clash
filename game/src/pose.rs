//! A body's pose as integers (fold3 and the wire carry no floats), and
//! where every voxel of a posed body is.
//!
//! On the wire a pose is `POSE_INTS` (`7 + DOFS`) integers: position x, y,
//! z (mm, the body-frame origin on the floor), yaw (mrad), lift (mm, a
//! vertical root offset), the root's pitch and roll (mrad), then every
//! dof's angle (centidegrees) in `rig::JOINT_ORDER`. The root is
//! `T(pos + (0, lift, 0)) · Ry(yaw + π) · Rx(pitch) · Rz(roll)`.

use crate::anatomy::PARTS;
use crate::rig::{self, BONES, DOFS};
use crate::schema::{ArenaRead, BodyId, PartIx, VoxelKey, VoxelRow};
use crate::voxels::VOXEL_MM;

/// The largest position coordinate a pose may carry, in mm ((the tower
/// greybox) 12 km: its town is 1.3 km across, its roof 9.6 km up (the
/// design's 100 floors, 2026-12-20; it was 5 km for 40) and the ribbon
/// over it to 10 km).
pub const MAX_POS_MM: u64 = 12_000_000;
/// The largest root lift a pose may carry, either way, in mm.
pub const MAX_LIFT_MM: i32 = 2_000;
/// The integers of a pose on the wire.
pub const POSE_INTS: usize = 7 + DOFS;
/// The integers of a pose before root tilt was added (no pitch, no roll);
/// a piece's frozen pose of this length is read as untilted.
pub const UNTILTED_POSE_INTS: usize = 5 + DOFS;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pose {
    pub pos_mm: [i32; 3],
    pub yaw_mrad: i32,
    pub lift_mm: i32,
    /// The root's turn about its own x axis after the yaw, mrad.
    pub pitch_mrad: i32,
    /// The root's turn about its own z axis after the pitch, mrad.
    pub roll_mrad: i32,
    pub angles_cdeg: [i32; DOFS],
}

impl Pose {
    /// Standing straight at `pos_mm`, facing `yaw_mrad`.
    pub fn rest(pos_mm: [i32; 3], yaw_mrad: i32) -> Pose {
        Pose {
            pos_mm,
            yaw_mrad,
            lift_mm: 0,
            pitch_mrad: 0,
            roll_mrad: 0,
            angles_cdeg: [0; DOFS],
        }
    }

    /// Every angle held to its joint's limits, and the yaw, pitch and roll
    /// each reduced to the same turn within −π..=π (in mrad, rounded to a
    /// whole mrad).
    pub fn clamped(mut self) -> Pose {
        for (a, (lo, hi)) in self.angles_cdeg.iter_mut().zip(rig::limits()) {
            *a = (*a).clamp((lo * 100.0) as i32, (hi * 100.0) as i32);
        }
        let wrap = |mrad: i32| {
            let turn = 2000.0 * std::f64::consts::PI;
            let a = f64::from(mrad);
            (a - turn * (a / turn).round()).round() as i32
        };
        self.yaw_mrad = wrap(self.yaw_mrad);
        self.pitch_mrad = wrap(self.pitch_mrad);
        self.roll_mrad = wrap(self.roll_mrad);
        self
    }

    /// The pose's `POSE_INTS` integers, in wire order.
    pub fn ints(&self) -> Vec<i32> {
        let mut v = self.pos_mm.to_vec();
        v.extend([self.yaw_mrad, self.lift_mm, self.pitch_mrad, self.roll_mrad]);
        v.extend(self.angles_cdeg);
        v
    }

    /// A pose kept as integers (a piece's frozen pose): `POSE_INTS` of them,
    /// or `UNTILTED_POSE_INTS` for one from before root tilt (pitch and
    /// roll 0). `None` for any other length or a pose [`check`] refuses.
    pub fn from_ints(ints: &[i32]) -> Option<Pose> {
        let wide: Vec<i64> = match ints.len() {
            POSE_INTS => ints.iter().map(|&v| i64::from(v)).collect(),
            UNTILTED_POSE_INTS => {
                let mut v: Vec<i64> = ints.iter().map(|&v| i64::from(v)).collect();
                v.splice(5..5, [0, 0]);
                v
            }
            _ => return None,
        };
        parse_pose(&wide).ok()
    }
}

/// Refuse a pose whose position is more than `MAX_POS_MM` from the origin
/// on any axis, or whose lift is beyond `MAX_LIFT_MM` either way. Angles,
/// yaw, pitch and roll are never refused: [`Pose::clamped`] brings them
/// into range.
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

/// A pose from its `POSE_INTS` integers.
pub fn parse_pose(ints: &[i64]) -> Result<Pose, String> {
    if ints.len() != POSE_INTS {
        return Err(format!(
            "a pose is {POSE_INTS} integers, not {}",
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
        *a = int(7 + k)?;
    }
    let pose = Pose {
        pos_mm,
        yaw_mrad: int(3)?,
        lift_mm: int(4)?,
        pitch_mrad: int(5)?,
        roll_mrad: int(6)?,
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

// Refresh the same bone-local cells after a stance change. Always start
// from the integer cell key, never transform the previous world position.
pub(crate) fn reposition(placed: &mut [Placed], bones: &[[f32; 16]; BONES]) {
    for p in placed {
        p.world_mm = cell_world(&bones[p.bone as usize], p.key.x, p.key.y, p.key.z);
    }
}

#[inline]
pub(crate) fn cell_world(m: &[f32; 16], x: i16, y: i16, z: i16) -> [f32; 3] {
    let v = VOXEL_MM as f32;
    let l = [x as f32 * v, y as f32 * v, z as f32 * v];
    [0, 1, 2].map(|i| m[i] * l[0] + m[4 + i] * l[1] + m[8 + i] * l[2] + m[12 + i])
}

/// Every voxel of `body` posed by `pose` (angles used as given), in
/// `VoxelKey` order. A stored voxel whose part is not in `PARTS` has no
/// bone and is skipped.
pub fn place(r: &ArenaRead<'_>, body: BodyId, pose: &Pose) -> fold3::Result<Vec<Placed>> {
    place_with(r, body, &rig::matrices(pose))
}

/// A piece's bone matrices: those of its `frozen` pose (angles used as
/// given), each moved by its rigid transform `at` ([`rig::rigid`]), so a
/// point's world position is `R(quat) · p + pos` with `p` its world
/// position under the frozen pose. `None` for a zero quaternion.
pub fn piece_bones(frozen: &Pose, at: [i32; 7]) -> Option<[[f32; 16]; BONES]> {
    let t = rig::rigid(at)?;
    Some(rig::matrices(frozen).map(|m| rig::multiply(&t, &m)))
}

/// Every voxel of the piece `body`, posed by its `frozen` pose and moved by
/// its rigid transform `at` (see [`piece_bones`]), in `VoxelKey` order.
/// A zero quaternion is refused (a rejection, nothing placed).
pub fn place_piece(
    r: &ArenaRead<'_>,
    body: BodyId,
    frozen: &Pose,
    at: [i32; 7],
) -> fold3::Result<Vec<Placed>> {
    match piece_bones(frozen, at) {
        Some(bones) => place_with(r, body, &bones),
        None => Err(fold3::Error::reject(ZeroQuaternion)),
    }
}

/// A rigid transform whose quaternion is zero: it names no rotation.
#[derive(Debug)]
pub struct ZeroQuaternion;

impl std::fmt::Display for ZeroQuaternion {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("a piece's quaternion is zero")
    }
}

impl std::error::Error for ZeroQuaternion {}

/// Every voxel of `body` carried by `bones`, in `VoxelKey` order.
pub fn place_with(
    r: &ArenaRead<'_>,
    body: BodyId,
    bones: &[[f32; 16]; BONES],
) -> fold3::Result<Vec<Placed>> {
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
            let world_mm = cell_world(&bones[bone], key.x, key.y, key.z);
            Ok(Placed {
                key,
                row,
                bone: bone as u8,
                world_mm,
            })
        })
        .collect()
}

/// The short-lived placement of one target during a grenade chain. Each fragment
/// remains a separate strike and can change the tissue the next one hits.
pub(crate) struct FragmentPlacement<'db> {
    db: &'db fold3::schema::Db<crate::schema::Arena>,
    target: Option<FragmentTarget>,
}

struct FragmentTarget {
    body: BodyId,
    pose: Pose,
    // On loan while a strike is running. A rejected strike may never put
    // the buffer back, in which case place() must start from a fresh scan.
    voxels: Option<Vec<Placed>>,
    updates: fold3::schema::Subscription<(VoxelKey, fold3::schema::Change<VoxelRow>)>,
}

impl<'db> FragmentPlacement<'db> {
    pub(crate) fn new(db: &'db fold3::schema::Db<crate::schema::Arena>) -> Self {
        Self { db, target: None }
    }

    // Both callers hold the Fold3 writer while consuming changes. No new
    // snapshot can be published between the last delta and our read.
    fn take_current(&mut self, body: BodyId) -> Option<(Pose, Vec<Placed>)> {
        let target = self.target.as_mut()?;
        if target.body != body {
            return None;
        }
        let mut voxels = target.voxels.take()?;
        target.refresh(&mut voxels).then_some((target.pose, voxels))
    }

    /// Project a target for choosing rays or the shape of a pressure blow.
    /// Called outside a strike. Use the original pose here, even if the
    /// strike will clamp it later. Read companion values from the same
    /// snapshot. No lock spans the scan, repositioning or collision tests.
    pub(crate) fn preview<T>(
        &mut self,
        body: BodyId,
        pose: &Pose,
        read: impl FnOnce(&ArenaRead<'_>) -> fold3::Result<T>,
    ) -> fold3::Result<(&[Placed], T)> {
        // A snapshot alone can be visible before its deltas are delivered.
        // Take the writer just to synchronize the feed with that snapshot.
        // Dropping the empty transaction publishes nothing.
        let fence = self.db.store().begin()?;
        let snapshot = self.db.snapshot();
        let r = self.db.at(&snapshot);
        let current = self.take_current(body);
        if current.is_none() {
            self.target = Some(FragmentTarget {
                body,
                pose: *pose,
                voxels: None,
                updates: r.voxels.subscribe(),
            });
        }
        drop(fence);
        let voxels = match current {
            Some((prior, mut voxels)) => {
                if prior != *pose {
                    reposition(&mut voxels, &rig::matrices(pose));
                }
                voxels
            }
            None => place(&r, body, pose)?,
        };
        let target = self.target.as_mut().expect("current or freshly subscribed target");
        target.pose = *pose;
        Ok((target.voxels.insert(voxels), read(&r)?))
    }

    /// Called only inside db.write, with the matrices of the clamped pose.
    /// Fold3 publishes all changes before the next writer starts. Taking
    /// the snapshot and subscribing under the writer lock closes the gap
    /// between them, and draining here reaches exactly tx.read(), including
    /// any intervening writes by other players or nested explosions.
    pub(crate) fn place(
        &mut self,
        db: &fold3::schema::Db<crate::schema::Arena>,
        tx: &crate::schema::ArenaWrite<'_>,
        body: BodyId,
        pose: &Pose,
        bones: &[[f32; 16]; BONES],
    ) -> fold3::Result<Vec<Placed>> {
        if !std::ptr::eq(self.db, db) {
            self.target = None;
            return place_with(&tx.read(), body, bones);
        }
        if let Some((prior, mut voxels)) = self.take_current(body) {
            if prior != *pose {
                reposition(&mut voxels, bones);
                self.target.as_mut().unwrap().pose = *pose;
            }
            return Ok(voxels);
        }
        self.target = None;
        let r = tx.read();
        let voxels = place_with(&r, body, bones)?;
        self.target = Some(FragmentTarget {
            body,
            pose: *pose,
            voxels: None,
            updates: r.voxels.subscribe(),
        });
        Ok(voxels)
    }

    /// Return the immutable input projection, never the result of damage.
    /// Only committed changes in the subscription can alter it.
    pub(crate) fn recycle(&mut self, body: BodyId, pose: &Pose, voxels: Vec<Placed>) {
        if let Some(target) = &mut self.target
            && target.body == body
            && target.pose == *pose
        {
            target.voxels = Some(voxels);
        }
    }
}

impl FragmentTarget {
    fn refresh(&mut self, voxels: &mut Vec<Placed>) -> bool {
        loop {
            let commit = match self.updates.try_recv() {
                Ok(Some(commit)) => commit,
                Ok(None) => return true,
                Err(_) => return false,
            };
            // A fragment often marks or removes only one or two cells.
            // Avoid scanning the whole body for a short list of changes.
            // For bulk removals keep the single linear compaction below.
            if commit.changes.len() <= 8 {
                for (key, change) in commit.changes {
                    if key.body != self.body || (key.part as usize) >= PARTS.len() {
                        continue;
                    }
                    let Ok(i) = voxels.binary_search_by(|p| p.key.cmp(&key)) else {
                        return false;
                    };
                    if change.before() != Some(&voxels[i].row) {
                        return false;
                    }
                    if let Some(row) = change.after() {
                        voxels[i].row = row.clone();
                    } else {
                        voxels.remove(i);
                    }
                }
                continue;
            }
            // Both sequences are ordered by VoxelKey. Replacements keep
            // their existing world coordinates. Compact deletions in one
            // pass, even if a whole limb came off. A new key (regrowth,
            // respawn) has no coordinates yet and requires a fresh scan.
            let mut changes = commit
                .changes
                .into_iter()
                .filter(|(key, _)| key.body == self.body && (key.part as usize) < PARTS.len())
                .peekable();
            if changes.peek().is_none() {
                continue;
            }
            let mut valid = true;
            voxels.retain_mut(|p| {
                if !changes.peek().is_some_and(|(k, _)| *k == p.key) {
                    return true;
                }
                let (_, change) = changes.next().unwrap();
                if change.before() != Some(&p.row) {
                    valid = false;
                }
                if let Some(row) = change.after() {
                    p.row = row.clone();
                    true
                } else {
                    false
                }
            });
            if !valid || changes.next().is_some() {
                return false;
            }
        }
    }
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
        bodies::ensure_spawned_without_shield(&db).unwrap();
        db.read(|r| place(r, PLAYER, pose)).unwrap()
    }

    #[test]
    fn fragment_preview_and_strike_follow_committed_updates_without_a_lock_during_reads() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        let mut cache = FragmentPlacement::new(&db);
        let pose = Pose::rest([27, 234, -260], 1247);
        let mut moved = pose;
        moved.angles_cdeg[0] = 2100;
        let before = db.read(|r| place(r, PLAYER, &pose)).unwrap();
        let key = before[1].key.clone();
        let knob = String::from("preview.test");
        let epoch = db.snapshot().epoch();
        let (cold, seen) = cache.preview(PLAYER, &pose, |r| {
            // Force another commit after taking the snapshot. The read
            // must see the old pair and the next strike the new state.
            db.write(|tx| {
                tx.voxels.remove(&key)?;
                tx.tuning.upsert(knob.clone(), 123)
            })?;
            r.tuning.get(&knob)
        }).unwrap();
        assert_eq!(seen, None);
        assert_eq!(cold, before);
        let buffer = cold.as_ptr();
        assert_eq!(db.snapshot().epoch(), epoch + 1);
        db.write(|tx| {
            let hot = cache.place(&db, tx, PLAYER, &moved, &matrices(&moved))?;
            assert_eq!(hot.as_ptr(), buffer);
            assert_eq!(hot, place(&tx.read(), PLAYER, &moved)?);
            assert_eq!(hot.len() + 1, before.len());
            cache.recycle(PLAYER, &moved, hot);
            Ok(())
        }).unwrap();
        let rejected = db.write(|tx| {
            tx.voxels.remove(&before[2].key)?;
            Err::<(), _>(fold3::Error::reject(ZeroQuaternion))
        });
        assert!(rejected.is_err());
        let (hot, seen) = cache.preview(PLAYER, &pose, |r| r.tuning.get(&knob)).unwrap();
        assert_eq!(seen, Some(123));
        assert_eq!(hot.as_ptr(), buffer);
        assert_eq!(hot, db.read(|r| place(r, PLAYER, &pose)).unwrap());
        assert_eq!(db.snapshot().epoch(), epoch + 1);
        // Reinserting tissue requires recalculating the missing coordinates.
        db.write(|tx| tx.voxels.upsert(key.clone(), before[1].row.clone())).unwrap();
        let (restored, ()) = cache.preview(PLAYER, &pose, |_| Ok(())).unwrap();
        assert_eq!(restored, before);
        let (other, ()) = cache.preview(bodies::CLONE, &moved, |_| Ok(())).unwrap();
        assert_eq!(other, db.read(|r| place(r, bodies::CLONE, &moved)).unwrap());
    }

    #[test]
    fn fragment_placement_tracks_the_exact_start_of_each_write() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        let mut cache = FragmentPlacement::new(&db);
        let pose = Pose::rest([17, 83, -206], 791);
        let bones = matrices(&pose);
        let compare =
            |tx: &schema::ArenaWrite<'_>, cache: &mut FragmentPlacement<'_>, body, pose: &Pose| {
                let bones = matrices(pose);
                let actual = cache.place(&db, tx, body, pose, &bones)?;
                let expected = place_with(&tx.read(), body, &bones)?;
                assert_eq!(actual.len(), expected.len());
                for (p, q) in actual.iter().zip(expected) {
                    assert_eq!(*p, q);
                    assert_eq!(p.world_mm.map(f32::to_bits), q.world_mm.map(f32::to_bits));
                }
                cache.recycle(body, pose, actual);
                Ok::<_, fold3::Error>(())
            };
        // Do not recycle the first result, as if a strike had failed. The
        // following check must refill, then reuse that second buffer.
        let initial = db
            .write(|tx| cache.place(&db, tx, PLAYER, &pose, &bones))
            .unwrap();
        let limb = &initial[initial.len() / 2];
        db.write(|tx| {
            tx.voxels.remove(&initial[0].key)?;
            let mut row = limb.row.clone();
            row.mark ^= 1;
            tx.voxels.upsert(limb.key.clone(), row)?;
            // Uncommitted writes are not in tx.read().
            compare(tx, &mut cache, PLAYER, &pose)
        })
        .unwrap();
        let buffer = |c: &FragmentPlacement<'_>| {
            c.target.as_ref().unwrap().voxels.as_ref().unwrap().as_ptr()
        };
        let previous = buffer(&cache);
        // Other writers can commit between fragments.
        db.write(|tx| tx.voxels.remove(&initial.last().unwrap().key))
            .unwrap();
        db.write(|tx| compare(tx, &mut cache, PLAYER, &pose))
            .unwrap();
        assert_eq!(previous, buffer(&cache));
        // Blast pressure uses a rest pose between two moving poses.
        let mut moved = Pose::rest([-19, 800, 235], 1524);
        moved.angles_cdeg[0] = 2100;
        for next in [&moved, &pose] {
            db.write(|tx| compare(tx, &mut cache, PLAYER, next)).unwrap();
            assert_eq!(previous, buffer(&cache));
        }
        // A larger commit follows the linear compaction path.
        db.write(|tx| {
            for p in &initial[1..17] {
                tx.voxels.remove(&p.key)?;
            }
            Ok(())
        })
        .unwrap();
        db.write(|tx| compare(tx, &mut cache, PLAYER, &pose))
            .unwrap();
        let refused = db.write(|tx| {
            tx.voxels.remove(&limb.key)?;
            Err::<(), _>(fold3::Error::reject(ZeroQuaternion))
        });
        assert!(refused.is_err());
        db.write(|tx| compare(tx, &mut cache, PLAYER, &pose))
            .unwrap();
        db.write(|tx| {
            tx.voxels
                .upsert(initial[0].key.clone(), initial[0].row.clone())
        })
        .unwrap();
        db.write(|tx| {
            compare(tx, &mut cache, PLAYER, &pose)?;
            compare(tx, &mut cache, PLAYER, &Pose::rest([0; 3], 0))?;
            compare(tx, &mut cache, bodies::CLONE, &pose)
        })
        .unwrap();
        let other = schema::memory();
        other
            .write(|tx| {
                assert!(
                    cache
                        .place(&other, tx, bodies::CLONE, &pose, &bones)?
                        .is_empty()
                );
                Ok(())
            })
            .unwrap();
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
        let mut ints = vec![0i64; POSE_INTS];
        ints[0] = 1200;
        ints[3] = -700;
        ints[4] = -40;
        ints[5] = 300;
        ints[6] = -1600;
        ints[7 + 12] = 4500;
        let p = parse_pose(&ints).unwrap();
        assert_eq!(p.pos_mm, [1200, 0, 0]);
        assert_eq!((p.yaw_mrad, p.lift_mm), (-700, -40));
        assert_eq!((p.pitch_mrad, p.roll_mrad), (300, -1600));
        assert_eq!(p.angles_cdeg[12], 4500);
        assert_eq!(
            p.ints().iter().map(|&v| i64::from(v)).collect::<Vec<_>>(),
            ints
        );

        assert_eq!(POSE_INTS, 42);
        assert!(parse_pose(&ints[..41]).is_err());
        assert!(parse_pose(&ints[..40]).is_err(), "the untilted layout");
        assert!(parse_pose(&[ints.clone(), vec![0]].concat()).is_err());
        let mut far = ints.clone();
        far[2] = -(MAX_POS_MM as i64);
        assert!(parse_pose(&far).is_ok());
        far[2] -= 1;
        assert!(parse_pose(&far).is_err());
        let mut huge = ints.clone();
        huge[7] = i64::from(i32::MAX) + 1;
        assert!(parse_pose(&huge).is_err());
        huge[7] = 0;
        huge[1] = i64::MIN;
        assert!(parse_pose(&huge).is_err());
        huge[1] = 0;
        huge[5] = i64::from(i32::MAX) + 1;
        assert!(parse_pose(&huge).is_err(), "pitch beyond i32");
        huge[5] = 0;
        huge[6] = i64::from(i32::MIN) - 1;
        assert!(parse_pose(&huge).is_err(), "roll beyond i32");
    }

    #[test]
    fn lift_is_bounded() {
        let mut ints = vec![0i64; POSE_INTS];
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
        p.pos_mm[2] = (MAX_POS_MM + 1) as i32;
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

    #[test]
    fn pitch_and_roll_are_reduced_modulo_a_turn() {
        for a in [i32::MAX, i32::MIN, 7000, -7000, 3141, 0] {
            let mut raw = Pose::rest([0, 0, 0], 0);
            (raw.pitch_mrad, raw.roll_mrad) = (a, a / -2);
            let c = raw.clamped();
            assert!(
                c.pitch_mrad.abs() <= 3142 && c.roll_mrad.abs() <= 3142,
                "{a}"
            );
            for (ma, mb) in matrices(&raw).iter().zip(&matrices(&c)) {
                for (i, (x, y)) in ma.iter().zip(mb).enumerate() {
                    let tol = if (12..15).contains(&i) { 1.5 } else { 1e-3 };
                    assert!((x - y).abs() < tol, "{a}: element {i}: {x} vs {y}");
                }
            }
        }
    }

    /// A frozen pose of 42 ints reads as the pose; one of 40 (before root
    /// tilt) as untilted; any other length, or a pose `check` refuses, as
    /// none.
    #[test]
    fn frozen_poses_read_back() {
        let mut p = Pose::rest([100, 0, -300], 900);
        (p.lift_mm, p.pitch_mrad, p.roll_mrad) = (-20, 400, -700);
        p.angles_cdeg[3] = 1500;
        assert_eq!(Pose::from_ints(&p.ints()), Some(p));
        let mut old = p.ints();
        old.drain(5..7);
        assert_eq!(old.len(), UNTILTED_POSE_INTS);
        let untilted = Pose {
            pitch_mrad: 0,
            roll_mrad: 0,
            ..p
        };
        assert_eq!(Pose::from_ints(&old), Some(untilted));
        assert_eq!(Pose::from_ints(&old[..39]), None);
        assert_eq!(Pose::from_ints(&[]), None);
        let mut far = p.ints();
        far[0] = MAX_POS_MM as i32;
        assert!(Pose::from_ints(&far).is_some());
        far[0] += 1;
        assert_eq!(Pose::from_ints(&far), None);
    }

    /// A piece at the identity transform is where its frozen pose put it;
    /// moved, every voxel is `R · p + pos`; a zero quaternion is refused.
    #[test]
    fn a_piece_is_placed_by_its_frozen_pose_and_transform() {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        let mut frozen = Pose::rest([300, 0, -800], 600);
        (frozen.pitch_mrad, frozen.roll_mrad) = (250, -100);
        frozen.angles_cdeg[first_dof("lower-left-arm").unwrap()] = 4000;
        let posed = db.read(|r| place(r, PLAYER, &frozen)).unwrap();
        let still = db
            .read(|r| place_piece(r, PLAYER, &frozen, [0, 0, 0, 0, 0, 0, 10000]))
            .unwrap();
        assert_eq!(still.len(), posed.len());
        for (a, b) in posed.iter().zip(&still) {
            assert_eq!(a.key, b.key);
            assert_eq!(a.bone, b.bone);
            for k in 0..3 {
                assert!((a.world_mm[k] - b.world_mm[k]).abs() < 0.01, "{:?}", a.key);
            }
        }
        // half a turn about y (quaternion (0, 1, 0, 0)), then moved
        let at = [1000, 50, -2000, 0, 7071, 0, 7071];
        let moved = db.read(|r| place_piece(r, PLAYER, &frozen, at)).unwrap();
        let (s, c) = (
            std::f32::consts::FRAC_PI_2.sin(),
            std::f32::consts::FRAC_PI_2.cos(),
        );
        for (a, b) in posed.iter().zip(&moved) {
            let p = a.world_mm;
            let want = [
                c * p[0] + s * p[2] + 1000.0,
                p[1] + 50.0,
                -s * p[0] + c * p[2] - 2000.0,
            ];
            for k in 0..3 {
                assert!(
                    (b.world_mm[k] - want[k]).abs() < 0.05,
                    "{:?}: {:?} vs {want:?}",
                    a.key,
                    b.world_mm
                );
            }
        }
        // the quaternion need not be unit length: it is normalised
        let long = db
            .read(|r| place_piece(r, PLAYER, &frozen, [1000, 50, -2000, 0, 3, 0, 3]))
            .unwrap();
        for (a, b) in moved.iter().zip(&long) {
            for k in 0..3 {
                assert!((a.world_mm[k] - b.world_mm[k]).abs() < 0.05);
            }
        }
        let zero = db.read(|r| place_piece(r, PLAYER, &frozen, [0, 0, 0, 0, 0, 0, 0]));
        assert!(zero.is_err_and(|e| e.rejected::<ZeroQuaternion>().is_some()));
        assert!(rig::rigid([0; 7]).is_none());
    }

    /// A stored voxel whose part is not in `PARTS` is skipped, not a panic.
    #[test]
    fn place_skips_unknown_parts() {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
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
                    mark: 0,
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
        // tipped forward and rolled, then lying on its side
        let mut tipped = Pose::rest([200, 0, -300], 900);
        (tipped.pitch_mrad, tipped.roll_mrad) = (600, -350);
        let mut lying = mixed;
        (lying.pos_mm, lying.yaw_mrad, lying.lift_mm) = ([-800, 0, 1200], 2100, 150);
        (lying.pitch_mrad, lying.roll_mrad) = (-1571, 1400);
        vec![
            Pose::rest([0, 0, 0], 0),
            Pose::rest([1000, 0, -2000], 700),
            at(&|_, hi| hi),
            at(&|lo, _| lo),
            mixed,
            bends,
            tipped,
            lying,
        ]
    }

    /// The root turned by yaw, then pitch about its own x, then roll about
    /// its own z, worked out here from rotation matrices.
    fn root_by_hand(p: &Pose) -> [[f64; 3]; 3] {
        let mul = |a: [[f64; 3]; 3], b: [[f64; 3]; 3]| {
            std::array::from_fn(|r| {
                std::array::from_fn(|c| (0..3).map(|k| a[r][k] * b[k][c]).sum())
            })
        };
        let (y, x, z) = (
            p.yaw_mrad as f64 / 1000.0 + std::f64::consts::PI,
            p.pitch_mrad as f64 / 1000.0,
            p.roll_mrad as f64 / 1000.0,
        );
        let ry = [
            [y.cos(), 0.0, y.sin()],
            [0.0, 1.0, 0.0],
            [-y.sin(), 0.0, y.cos()],
        ];
        let rx = [
            [1.0, 0.0, 0.0],
            [0.0, x.cos(), -x.sin()],
            [0.0, x.sin(), x.cos()],
        ];
        let rz = [
            [z.cos(), -z.sin(), 0.0],
            [z.sin(), z.cos(), 0.0],
            [0.0, 0.0, 1.0],
        ];
        mul(mul(ry, rx), rz)
    }

    /// The fixture holds tilted poses, and the server's root for each is
    /// `T(pos + lift) · Ry(yaw + π) · Rx(pitch) · Rz(roll)`: the hips (the
    /// rig root, which has no joint) are that root moved to their pivot.
    #[test]
    fn tilt_matches_the_fixture() {
        let poses = fixture_poses();
        let tilted: Vec<&Pose> = poses
            .iter()
            .filter(|p| p.pitch_mrad != 0 && p.roll_mrad != 0)
            .collect();
        assert!(tilted.len() >= 2);
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/poses.json");
        let have = std::fs::read_to_string(&path).unwrap();
        for p in &tilted {
            let ints: Vec<String> = p.ints().iter().map(|v| v.to_string()).collect();
            assert!(
                have.contains(&format!("\"pose\":[{}]", ints.join(","))),
                "the fixture pins {:?}",
                &ints[..7]
            );
        }
        for p in &poses {
            let r = root_by_hand(p);
            let hips = matrices(p)[crate::anatomy::HIPS as usize];
            let pivot = PARTS[crate::anatomy::HIPS as usize].pivot.map(f64::from);
            let t = [
                p.pos_mm[0] as f64,
                (p.pos_mm[1] + p.lift_mm) as f64,
                p.pos_mm[2] as f64,
            ];
            for row in 0..3 {
                for col in 0..3 {
                    let got = f64::from(hips[4 * col + row]);
                    assert!(
                        (got - r[row][col]).abs() < 1e-5,
                        "{row},{col}: {got} vs {}",
                        r[row][col]
                    );
                }
                let want = t[row] + (0..3).map(|k| r[row][k] * pivot[k]).sum::<f64>();
                assert!(
                    (f64::from(hips[12 + row]) - want).abs() < 0.01,
                    "origin {row}"
                );
            }
        }
    }

    fn pose_ints(p: &Pose) -> Vec<i64> {
        p.ints().into_iter().map(i64::from).collect()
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
