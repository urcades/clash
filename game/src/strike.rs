//! What a strike does to a body: the nerve signal that still reaches each
//! part from the brain, and what a blade's momentum carves out of the
//! voxels it meets.

use std::collections::HashMap;

use crate::anatomy::{PARTS, body_pivot};
use crate::pose::Placed;
use crate::schema::{
    ArenaRead, ArenaWrite, Attack, BodyId, Contact, Material, PartIx, Tissue, VoxelKey, VoxelRow,
    VoxelState, Weapon,
};
use crate::voxels::{VOXEL_MM, cell_of};

/// Every voxel of `body` with its body grid cell at rest, in `VoxelKey`
/// order.
pub fn body_cells(
    r: &ArenaRead<'_>,
    body: BodyId,
) -> fold3::Result<Vec<(VoxelKey, VoxelRow, [i32; 3])>> {
    let origins: [[i32; 3]; 16] = std::array::from_fn(|ix| cell_of(body_pivot(ix as PartIx)));
    let lo = VoxelKey {
        body,
        part: 0,
        x: i16::MIN,
        y: i16::MIN,
        z: i16::MIN,
    };
    let hi = VoxelKey {
        body,
        part: PartIx::MAX,
        x: i16::MAX,
        y: i16::MAX,
        z: i16::MAX,
    };
    r.voxels
        .range(lo..=hi)
        .map(|row| {
            let (key, row) = row?;
            let o = origins[key.part as usize];
            let cell = [
                o[0] + i32::from(key.x),
                o[1] + i32::from(key.y),
                o[2] + i32::from(key.z),
            ];
            Ok((key, row, cell))
        })
        .collect()
}

/// Which parts still have signal, in `PARTS` order.
///
/// The signal floods from every intact Brain voxel through face-adjacent
/// intact Nerve and Brain voxels, across part boundaries. A part that holds
/// nerve (`Part::nerve`) has signal when one of its Nerve voxels was
/// reached; a part without nerve takes its rig parent's signal.
pub fn signal_of(cells: &[(VoxelKey, VoxelRow, [i32; 3])]) -> [bool; 16] {
    let conducts = |v: &VoxelRow| {
        v.state == VoxelState::Intact && matches!(v.tissue, Tissue::Nerve | Tissue::Brain)
    };
    // conducting cell -> index into `cells`
    let at: HashMap<[i32; 3], usize> = cells
        .iter()
        .enumerate()
        .filter(|(_, (_, v, _))| conducts(v))
        .map(|(i, (_, _, c))| (*c, i))
        .collect();
    let mut reached = vec![false; cells.len()];
    let mut queue: Vec<usize> = Vec::new();
    for (i, (_, v, _)) in cells.iter().enumerate() {
        if v.tissue == Tissue::Brain && v.state == VoxelState::Intact {
            reached[i] = true;
            queue.push(i);
        }
    }
    while let Some(i) = queue.pop() {
        let c = cells[i].2;
        for d in [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
        ] {
            let n = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
            if let Some(&j) = at.get(&n) {
                if !reached[j] {
                    reached[j] = true;
                    queue.push(j);
                }
            }
        }
    }

    let mut own = [false; 16];
    for (i, (k, v, _)) in cells.iter().enumerate() {
        if reached[i] && v.tissue == Tissue::Nerve {
            if let Some(s) = own.get_mut(k.part as usize) {
                *s = true;
            }
        }
    }
    std::array::from_fn(|ix| {
        let mut p = ix;
        while !PARTS[p].nerve {
            p = PARTS[p].rig_parent.expect("the rig root holds nerve") as usize;
        }
        own[p]
    })
}

/// Store a body's signal, one row per part.
pub fn write_signal(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    signal: [bool; 16],
) -> fold3::Result<()> {
    for (ix, s) in signal.into_iter().enumerate() {
        tx.signal.upsert((body, ix as PartIx), s)?;
    }
    Ok(())
}

/// The most samples a blade path may have; the caller enforces it.
pub const MAX_SAMPLES: usize = 64;
/// The most instants checked between two consecutive samples.
pub const MAX_SUBSTEPS: usize = 64;

/// The blade's two ends at one instant, world millimetres.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sample {
    pub base: [f32; 3],
    pub tip: [f32; 3],
}

/// The `strike.*` tuning values, in thousandths as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub cut_cost: i64,
    pub crush_cost: i64,
    pub speed_gain: i64,
    pub floor: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    Removed,
    Crushed,
}

/// What a blade did, in the order it met the voxels. `momentum` is the
/// starting momentum; `stopped_pm` is −1 when the edge was never stopped,
/// else where along the path it stopped, per mille; `met` counts the voxels
/// the blade met before its momentum fell below the floor.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    pub effects: Vec<(VoxelKey, Effect)>,
    pub momentum: i32,
    pub stopped_pm: i32,
    pub met: u32,
}

/// Carve `placed` along `path`. Pure and deterministic: momentum is kept
/// in integer thousandths; only distances are floats.
///
/// - The blade is the segment base→tip. Between consecutive samples it
///   moves linearly and is checked at evenly spaced instants, as many as
///   `ceil(max(base travel, tip travel) / (VOXEL_MM / 2))`, at least 1 and
///   at most `MAX_SUBSTEPS`, so the blade never jumps a voxel; the first
///   instant is the first sample and the last is the last sample. A path of
///   fewer than two samples meets nothing.
/// - A voxel is met at the first instant its centre is closer than
///   `half_thickness_mm + VOXEL_MM / 2` to the segment (see [`meetings`]).
///   Voxels are handled in order of that instant, then distance, then
///   `VoxelKey`.
/// - Starting momentum = `base_momentum × roll_pm / 1000 + speed_mm_s ×
///   speed_gain / 1_000_000`; a negative speed counts as 0. `roll_pm` is
///   850..=1150.
/// - For each met voxel while momentum ≥ `floor / 1000`:
///   - edged or piercing, blade not yet stopped: if momentum ≥ `shear_y`
///     (no spread: the blade's geometry already decides how many voxels it
///     meets) the voxel is `Removed` and momentum drops by `shear_f ×
///     cut_cost / 1000`, halved for a crushed voxel; otherwise the blade
///     stops here and this voxel takes the blunt rule;
///   - blunt, or a stopped blade: if momentum ≥ `impact_y × spread`, with
///     `spread = 1 + contact_area / 100` as a ratio, an intact voxel becomes
///     `Crushed` and momentum drops by `impact_f × crush_cost / 1000`; an
///     already crushed voxel stays so and costs half that; either way
///     momentum is then multiplied by `(1000 − absorb_pm) / 1000`.
///     Otherwise momentum is multiplied by `0.15 × (1000 − absorb_pm) /
///     1000`.
/// - `stopped_pm` is the stopping instant's index over the index of the
///   last instant, per mille (0..=1000), or −1 if the edge was never stopped
///   (always −1 for a blunt weapon).
#[allow(clippy::too_many_arguments)]
pub fn resolve(
    placed: &[Placed],
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    knobs: &Knobs,
) -> Outcome {
    carve(
        placed, path, weapon, attack, materials, speed_mm_s, roll_pm, knobs,
    )
    .0
}

/// [`resolve`], also returning the momentum left at the end, thousandths.
#[allow(clippy::too_many_arguments)]
fn carve(
    placed: &[Placed],
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    knobs: &Knobs,
) -> (Outcome, i64) {
    debug_assert!(path.len() <= MAX_SAMPLES, "{} samples", path.len());
    debug_assert!((850..=1150).contains(&roll_pm), "roll {roll_pm}");
    // momentum is carried in thousandths
    let start = i64::from(attack.base_momentum) * i64::from(roll_pm)
        + i64::from(speed_mm_s.max(0)) * knobs.speed_gain / 1000;
    let mut outcome = Outcome {
        effects: Vec::new(),
        momentum: i32::try_from(start / 1000).unwrap_or(if start < 0 {
            i32::MIN
        } else {
            i32::MAX
        }),
        stopped_pm: -1,
        met: 0,
    };
    let path = &path[..path.len().min(MAX_SAMPLES)];
    if path.len() < 2 {
        return (outcome, start);
    }

    let (met, instants) = meetings(placed, path, weapon);
    let last = (instants - 1) as i64;
    let spread_pm = 1000 + 10 * i64::from(weapon.contact_area);
    let edged = weapon.contact != Contact::Blunt;
    let mut m = start;
    let mut stopped = false;
    for (instant, i) in met {
        if m < knobs.floor {
            break;
        }
        outcome.met += 1;
        let p = &placed[i];
        let mat = materials(p.row.tissue);
        let crushed = p.row.state == VoxelState::Crushed;
        if edged && !stopped {
            if m >= i64::from(mat.shear_y) * 1000 {
                let mut cost = i64::from(mat.shear_f) * knobs.cut_cost;
                if crushed {
                    cost /= 2;
                }
                m -= cost;
                outcome.effects.push((p.key.clone(), Effect::Removed));
                continue;
            }
            stopped = true;
            outcome.stopped_pm = (instant as i64 * 1000 / last) as i32;
        }
        let keep = i64::from(1000 - mat.absorb_pm);
        if m >= i64::from(mat.impact_y) * spread_pm {
            if !crushed {
                outcome.effects.push((p.key.clone(), Effect::Crushed));
            }
            let mut cost = i64::from(mat.impact_f) * knobs.crush_cost;
            if crushed {
                cost /= 2;
            }
            m -= cost;
            m = m * keep / 1000;
        } else {
            m = m * 150 * keep / 1_000_000;
        }
    }
    (outcome, m.max(0))
}

/// Every voxel the blade meets, as (instant, index into `placed`), in the
/// order it meets them: by instant, then distance to the blade, then key;
/// and how many instants the path has. `path` has at least two samples.
///
/// A voxel is met when the squared distance from its centre to the blade
/// is below `reach² − 1e-3` mm², reach = `half_thickness_mm + VOXEL_MM /
/// 2`. The margin keeps a voxel exactly one reach away (for the broadsword,
/// the next row up or down from a blade at a row centre) out, whatever the
/// float rounding.
fn meetings(placed: &[Placed], path: &[Sample], weapon: &Weapon) -> (Vec<(usize, usize)>, usize) {
    let reach = f64::from(weapon.half_thickness_mm) + f64::from(VOXEL_MM) / 2.0;
    let reach2 = reach * reach - 1e-3;
    let v = |a: [f32; 3]| a.map(f64::from);
    // the blade at every instant
    let mut blades: Vec<([f64; 3], [f64; 3])> = vec![(v(path[0].base), v(path[0].tip))];
    for w in path.windows(2) {
        let (a0, a1, b0, b1) = (v(w[0].base), v(w[1].base), v(w[0].tip), v(w[1].tip));
        let travel = distance2(a0, a1, a1).max(distance2(b0, b1, b1)).sqrt();
        let n = ((travel / (f64::from(VOXEL_MM) / 2.0)).ceil() as usize).clamp(1, MAX_SUBSTEPS);
        for j in 1..=n {
            let t = j as f64 / n as f64;
            let lerp = |p: [f64; 3], q: [f64; 3]| [0, 1, 2].map(|k| p[k] + (q[k] - p[k]) * t);
            blades.push((lerp(a0, a1), lerp(b0, b1)));
        }
    }
    // everything the blade can reach lies in this box
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for (a, b) in &blades {
        for j in 0..3 {
            lo[j] = lo[j].min(a[j]).min(b[j]);
            hi[j] = hi[j].max(a[j]).max(b[j]);
        }
    }
    let lo = lo.map(|x| x - reach);
    let hi = hi.map(|x| x + reach);

    let mut met: Vec<(usize, f64, usize)> = Vec::new();
    for (i, p) in placed.iter().enumerate() {
        let c = v(p.world_mm);
        if (0..3).any(|j| c[j] < lo[j] || c[j] > hi[j]) {
            continue;
        }
        for (instant, (a, b)) in blades.iter().enumerate() {
            let d2 = distance2(c, *a, *b);
            if d2 < reach2 {
                met.push((instant, d2, i));
                break;
            }
        }
    }
    met.sort_by(|x, y| {
        x.0.cmp(&y.0)
            .then(x.1.total_cmp(&y.1))
            .then_with(|| placed[x.2].key.cmp(&placed[y.2].key))
    });
    let met = met
        .into_iter()
        .map(|(instant, _, i)| (instant, i))
        .collect();
    (met, blades.len())
}

/// Squared distance from `c` to the segment `a`–`b`.
fn distance2(c: [f64; 3], a: [f64; 3], b: [f64; 3]) -> f64 {
    let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
    let t = if len2 > 0.0 {
        ((ac[0] * ab[0] + ac[1] * ab[1] + ac[2] * ab[2]) / len2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let d = [ac[0] - ab[0] * t, ac[1] - ab[1] * t, ac[2] - ab[2] * t];
    d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{
        HEAD, HIPS, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, NECK, RIGHT_LEG,
        TORSO, UPPER_LEFT_ARM,
    };
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema::{self, PartIx, Tissue, VoxelState};

    type Cells = Vec<(VoxelKey, VoxelRow, [i32; 3])>;

    fn fresh() -> Cells {
        let db = schema::memory();
        bodies::spawn(&db, PLAYER, "player").unwrap();
        db.read(|r| body_cells(r, PLAYER)).unwrap()
    }

    /// The body rows (cell y) holding `part`'s Nerve voxels, low to high.
    fn nerve_rows(cells: &Cells, part: PartIx) -> Vec<i32> {
        let mut rows: Vec<i32> = cells
            .iter()
            .filter(|(k, v, _)| k.part == part && v.tissue == Tissue::Nerve)
            .map(|(_, _, c)| c[1])
            .collect();
        rows.sort();
        rows.dedup();
        rows
    }

    /// Remove every Nerve voxel of `part` in body row `y`.
    fn cut(cells: &mut Cells, part: PartIx, y: i32) -> usize {
        let before = cells.len();
        cells.retain(|(k, v, c)| !(k.part == part && v.tissue == Tissue::Nerve && c[1] == y));
        before - cells.len()
    }

    fn middle(rows: &[i32]) -> i32 {
        assert!(rows.len() >= 3, "too few nerve rows: {rows:?}");
        rows[rows.len() / 2]
    }

    #[test]
    fn body_cells_are_the_rest_pose_grid() {
        let cells = fresh();
        let mut want: Vec<(PartIx, [i32; 3], Tissue)> = crate::voxels::placed();
        want.sort_by_key(|(p, c, _)| (*p, *c));
        let mut have: Vec<(PartIx, [i32; 3], Tissue)> = cells
            .iter()
            .map(|(k, v, c)| (k.part, *c, v.tissue))
            .collect();
        have.sort_by_key(|(p, c, _)| (*p, *c));
        assert_eq!(have, want);
        assert!(cells.windows(2).all(|w| w[0].0 < w[1].0), "VoxelKey order");
    }

    #[test]
    fn fresh_body_has_signal_everywhere() {
        assert_eq!(signal_of(&fresh()), [true; 16]);
    }

    /// Rule: the forearm keeps signal while one of its own nerve voxels is
    /// reached. Cutting a middle row leaves the rows above it joined to the
    /// upper arm, so the forearm stays true; the hand's nerve is below the
    /// cut, so it is false, and the fingers (no nerve) follow the hand.
    #[test]
    fn cutting_the_arm_nerve_kills_signal_below() {
        let mut cells = fresh();
        let rows = nerve_rows(&cells, LOWER_LEFT_ARM);
        let y = middle(&rows);
        assert!(cut(&mut cells, LOWER_LEFT_ARM, y) > 0);
        assert!(rows.iter().any(|&r| r > y), "nerve above the cut remains");
        let s = signal_of(&cells);
        assert!(
            s[LOWER_LEFT_ARM as usize],
            "nerve above the cut still reached"
        );
        assert!(!s[LEFT_HAND as usize]);
        assert!(!s[LEFT_FINGERS as usize]);
        assert!(s[UPPER_LEFT_ARM as usize]);
        for part in [8, 9, 10, 11, 14, 15, HEAD, NECK, TORSO, HIPS, 12, 13] {
            assert!(s[part as usize], "part {part}");
        }
    }

    /// Rule: cutting a middle row of the neck's cord leaves the neck's upper
    /// nerve joined to the brain (neck true, head true); nothing below it
    /// can be reached.
    #[test]
    fn cutting_the_cord_in_the_neck_kills_everything_below() {
        let mut cells = fresh();
        let y = middle(&nerve_rows(&cells, NECK));
        assert!(cut(&mut cells, NECK, y) > 0);
        let s = signal_of(&cells);
        assert!(s[HEAD as usize]);
        assert!(s[NECK as usize], "the neck's nerve above the cut");
        for part in 2..16 {
            assert!(!s[part], "part {part}");
        }
    }

    /// Rule: crushed nerve does not conduct. Crushing the left leg's
    /// highest nerve row leaves no leg nerve reached, so the leg is false
    /// and the foot (no nerve) follows it. Crushing a lower row leaves the
    /// leg's upper nerve reached: the leg is true and the foot follows it.
    #[test]
    fn crushed_nerve_does_not_conduct() {
        let crush = |y: i32| {
            let mut cells = fresh();
            let mut n = 0;
            for (k, v, c) in &mut cells {
                if k.part == LEFT_LEG && v.tissue == Tissue::Nerve && c[1] == y {
                    v.state = VoxelState::Crushed;
                    n += 1;
                }
            }
            assert!(n > 0);
            signal_of(&cells)
        };
        let rows = nerve_rows(&fresh(), LEFT_LEG);
        let s = crush(*rows.last().unwrap());
        assert!(!s[LEFT_LEG as usize]);
        assert!(!s[LEFT_FOOT as usize]);
        assert!(s[RIGHT_LEG as usize]);
        assert!(s[HIPS as usize]);

        let s = crush(middle(&rows));
        assert!(s[LEFT_LEG as usize], "the leg's nerve above the crush");
        assert!(s[LEFT_FOOT as usize], "the foot follows the leg");
        assert!(s[RIGHT_LEG as usize]);
    }

    #[test]
    fn destroying_the_brain_kills_all_signal() {
        let mut cells = fresh();
        cells.retain(|(_, v, _)| v.tissue != Tissue::Brain);
        assert_eq!(signal_of(&cells), [false; 16]);
    }

    #[test]
    fn crushed_brain_sends_nothing() {
        let mut cells = fresh();
        for (_, v, _) in &mut cells {
            if v.tissue == Tissue::Brain {
                v.state = VoxelState::Crushed;
            }
        }
        assert_eq!(signal_of(&cells), [false; 16]);
    }

    fn signal_rows(db: &fold3::schema::Db<schema::Arena>, body: BodyId) -> Vec<bool> {
        db.read(|r| {
            r.signal
                .range((body, 0)..=(body, PartIx::MAX))
                .map(|row| row.map(|(_, s)| s))
                .collect::<fold3::Result<Vec<_>>>()
        })
        .unwrap()
    }

    #[test]
    fn spawn_writes_signal_rows() {
        let db = schema::memory();
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);
        assert!(signal_rows(&db, CLONE).is_empty());

        // a respawn restores lost signal
        db.write(|tx| write_signal(tx, PLAYER, [false; 16]))
            .unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![false; 16]);
        bodies::spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);

        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        assert_eq!(signal_rows(&db, PLAYER), vec![true; 16]);
        assert_eq!(signal_rows(&db, CLONE), vec![true; 16]);
    }
}

#[cfg(test)]
mod carve_tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;
    use crate::anatomy::{HIPS, LOWER_LEFT_ARM, TORSO};
    use crate::bodies::{self, CLONE};
    use crate::pose::{self, Pose};
    use crate::schema::{self, Arena};
    use crate::{arms, rig, tuning};
    use fold3::schema::Db;

    fn seeded() -> Db<Arena> {
        let db = schema::memory();
        arms::seed(&db).unwrap();
        db
    }

    fn materials(db: &Db<Arena>) -> BTreeMap<Tissue, Material> {
        db.read(|r| {
            r.materials
                .iter()
                .collect::<fold3::Result<BTreeMap<_, _>>>()
        })
        .unwrap()
    }

    fn sword(db: &Db<Arena>) -> Weapon {
        db.read(|r| r.weapons.get(&"broadsword".to_string()))
            .unwrap()
            .unwrap()
    }

    fn attack(db: &Db<Arena>, name: &str) -> Attack {
        db.read(|r| r.attacks.get(&("broadsword".to_string(), name.to_string())))
            .unwrap()
            .unwrap()
    }

    fn default_knobs() -> Knobs {
        let get = |key: &str| tuning::KNOBS.iter().find(|k| k.key == key).unwrap().default;
        Knobs {
            cut_cost: get("strike.cut_cost"),
            crush_cost: get("strike.crush_cost"),
            speed_gain: get("strike.speed_gain"),
            floor: get("strike.floor"),
        }
    }

    /// Everything a cut needs but the voxels and the path.
    struct Arms {
        materials: BTreeMap<Tissue, Material>,
        sword: Weapon,
        light: Attack,
        heavy: Attack,
        knobs: Knobs,
    }

    impl Arms {
        fn new() -> Arms {
            let db = seeded();
            Arms {
                materials: materials(&db),
                sword: sword(&db),
                light: attack(&db, "light"),
                heavy: attack(&db, "heavy"),
                knobs: default_knobs(),
            }
        }

        fn cut(&self, placed: &[Placed], path: &[Sample], a: &Attack, speed: i32) -> Outcome {
            self.carve(placed, path, a, speed).0
        }

        fn carve(
            &self,
            placed: &[Placed],
            path: &[Sample],
            a: &Attack,
            speed: i32,
        ) -> (Outcome, i64) {
            self.carve_rolled(placed, path, a, speed, 1000)
        }

        fn carve_rolled(
            &self,
            placed: &[Placed],
            path: &[Sample],
            a: &Attack,
            speed: i32,
            roll: i32,
        ) -> (Outcome, i64) {
            let m = |t: Tissue| self.materials[&t].clone();
            carve(placed, path, &self.sword, a, &m, speed, roll, &self.knobs)
        }
    }

    const ROWS: i16 = 20;
    const MID: i16 = 10;

    /// A limb standing on y = 0: a cylinder 5 voxels across, 20 rows tall;
    /// skin ring, muscle, a bone core of 3 voxels with one nerve voxel
    /// beside it, and with `armor` one ring of Armor outside the skin.
    fn limb(armor: bool) -> Vec<Placed> {
        let mut out = Vec::new();
        for y in 0..ROWS {
            for x in -3i16..=3 {
                for z in -3i16..=3 {
                    let r2 = x * x + z * z;
                    let tissue = if r2 > 10 {
                        continue;
                    } else if r2 > 5 {
                        if !armor {
                            continue;
                        }
                        Tissue::Armor
                    } else if r2 > 2 {
                        Tissue::Skin
                    } else if [(0, 0), (-1, 0), (0, -1)].contains(&(x, z)) {
                        Tissue::Bone
                    } else if (x, z) == (1, 0) {
                        Tissue::Nerve
                    } else {
                        Tissue::Muscle
                    };
                    out.push(Placed {
                        key: VoxelKey {
                            body: CLONE,
                            part: LOWER_LEFT_ARM,
                            x,
                            y,
                            z,
                        },
                        row: VoxelRow {
                            tissue,
                            state: VoxelState::Intact,
                        },
                        world_mm: [
                            f32::from(x) * 20.0,
                            f32::from(y) * 20.0 + 10.0,
                            f32::from(z) * 20.0,
                        ],
                    });
                }
            }
        }
        out
    }

    /// A blade lying along z at height `y`, swept in +x from `x0` to `x1`.
    fn sweep(y: f32, x0: f32, x1: f32) -> Vec<Sample> {
        let n = 41;
        (0..n)
            .map(|i| {
                let x = x0 + (x1 - x0) * i as f32 / (n - 1) as f32;
                Sample {
                    base: [x, y, -300.0],
                    tip: [x, y, 300.0],
                }
            })
            .collect()
    }

    /// Through the middle of row `MID`, at its centre height.
    fn through_the_middle() -> Vec<Sample> {
        sweep(f32::from(MID) * 20.0 + 10.0, -200.0, 200.0)
    }

    fn removed(o: &Outcome) -> Vec<&VoxelKey> {
        o.effects
            .iter()
            .filter(|(_, e)| *e == Effect::Removed)
            .map(|(k, _)| k)
            .collect()
    }

    fn tissue_of(placed: &[Placed], key: &VoxelKey) -> Tissue {
        placed.iter().find(|p| &p.key == key).unwrap().row.tissue
    }

    /// A blade lying along x at height `y`, swept along z from `z0` to `z1`.
    fn sweep_z(y: f32, z0: f32, z1: f32) -> Vec<Sample> {
        let n = 41;
        (0..n)
            .map(|i| {
                let z = z0 + (z1 - z0) * i as f32 / (n - 1) as f32;
                Sample {
                    base: [-300.0, y, z],
                    tip: [300.0, y, z],
                }
            })
            .collect()
    }

    const MID_MM: f32 = MID as f32 * 20.0 + 10.0;

    #[test]
    fn a_sweep_in_minus_x_meets_the_plus_x_side_first() {
        let arms = Arms::new();
        let placed = limb(false);
        let o = arms.cut(&placed, &sweep(MID_MM, 200.0, -200.0), &arms.light, 0);
        let (first, _) = &o.effects[0];
        assert_eq!(first.x, 2);
        assert_eq!(tissue_of(&placed, first), Tissue::Skin);
        assert!(
            o.effects.windows(2).all(|w| w[0].0.x >= w[1].0.x),
            "{:?}",
            o.effects
        );
    }

    #[test]
    fn a_sweep_along_z_meets_voxels_in_z_order() {
        let arms = Arms::new();
        let placed = limb(false);
        let o = arms.cut(&placed, &sweep_z(MID_MM, -200.0, 200.0), &arms.light, 0);
        assert!(o.effects.len() > 3);
        assert_eq!(o.effects[0].0.z, -2);
        assert!(
            o.effects.windows(2).all(|w| w[0].0.z <= w[1].0.z),
            "{:?}",
            o.effects
        );
    }

    #[test]
    fn far_apart_samples_do_not_tunnel() {
        // two samples 600 mm apart: four fixed instants would be 150 mm
        // apart and meet only the middle column
        let arms = Arms::new();
        let placed = limb(false);
        let path = [
            Sample {
                base: [-300.0, MID_MM, -300.0],
                tip: [-300.0, MID_MM, 300.0],
            },
            Sample {
                base: [300.0, MID_MM, -300.0],
                tip: [300.0, MID_MM, 300.0],
            },
        ];
        let o = arms.cut(&placed, &path, &arms.heavy, 0);
        let gone: BTreeSet<&VoxelKey> = removed(&o).into_iter().collect();
        let slab: Vec<&Placed> = placed.iter().filter(|p| p.key.y == MID).collect();
        assert_eq!(slab.len(), 21);
        for p in slab {
            assert!(gone.contains(&p.key), "{:?} skipped", p.key);
        }
        assert_eq!(o.stopped_pm, -1);
    }

    #[test]
    fn blunt_blows_on_crushed_tissue_reach_deeper() {
        let arms = Arms::new();
        let mut column: Vec<Placed> = (0..30i16)
            .map(|x| Placed {
                key: VoxelKey {
                    body: CLONE,
                    part: LOWER_LEFT_ARM,
                    x,
                    y: 0,
                    z: 0,
                },
                row: VoxelRow {
                    tissue: Tissue::Skin,
                    state: VoxelState::Intact,
                },
                world_mm: [f32::from(x) * 20.0, 10.0, 0.0],
            })
            .collect();
        let mut club = arms.sword.clone();
        club.contact = Contact::Blunt;
        let m = |t: Tissue| arms.materials[&t].clone();
        let path = sweep(10.0, -100.0, 700.0);
        let blow = |placed: &[Placed]| {
            carve(placed, &path, &club, &arms.heavy, &m, 0, 1000, &arms.knobs).0
        };
        let first = blow(&column);
        assert!(first.met > 0 && (first.met as usize) < column.len());
        assert_eq!(first.stopped_pm, -1, "a blunt weapon is never stopped");
        for (k, e) in &first.effects {
            assert_eq!(*e, Effect::Crushed);
            column.iter_mut().find(|p| &p.key == k).unwrap().row.state = VoxelState::Crushed;
        }
        let second = blow(&column);
        assert!(
            second.met > first.met,
            "second blow met {}, first {}",
            second.met,
            first.met
        );
    }

    #[test]
    fn a_miss_changes_nothing() {
        let arms = Arms::new();
        let o = arms.cut(&limb(false), &sweep(210.0, 1000.0, 1400.0), &arms.heavy, 0);
        assert!(o.effects.is_empty());
        assert_eq!(o.met, 0);
        assert_eq!(o.stopped_pm, -1);
        assert_eq!(o.momentum, 150);
    }

    #[test]
    fn voxels_are_met_in_path_order() {
        let arms = Arms::new();
        let placed = limb(false);
        let o = arms.cut(&placed, &through_the_middle(), &arms.light, 0);
        let (first, _) = &o.effects[0];
        assert_eq!(first.x, -2);
        assert_eq!(tissue_of(&placed, first), Tissue::Skin);
        assert!(
            o.effects.windows(2).all(|w| w[0].0.x <= w[1].0.x),
            "{:?}",
            o.effects
        );
    }

    #[test]
    fn a_slab_is_one_voxel_thick() {
        let arms = Arms::new();
        let o = arms.cut(&limb(false), &through_the_middle(), &arms.heavy, 0);
        let rows: BTreeSet<i16> = removed(&o).iter().map(|k| k.y).collect();
        assert_eq!(rows, BTreeSet::from([MID]));
        let all: BTreeSet<i16> = o.effects.iter().map(|(k, _)| k.y).collect();
        assert_eq!(all, BTreeSet::from([MID]));
    }

    #[test]
    fn enough_momentum_severs_the_limb() {
        let arms = Arms::new();
        let placed = limb(false);
        let o = arms.cut(&placed, &through_the_middle(), &arms.heavy, 0);
        let gone: BTreeSet<&VoxelKey> = removed(&o).into_iter().collect();
        let left: Vec<&Placed> = placed
            .iter()
            .filter(|p| p.key.y == MID && !gone.contains(&p.key))
            .collect();
        assert!(left.is_empty(), "left in the slab: {left:?}");
        assert_eq!(o.stopped_pm, -1);
    }

    #[test]
    fn a_light_cut_stops_at_bone() {
        let arms = Arms::new();
        let placed = limb(false);
        let o = arms.cut(&placed, &through_the_middle(), &arms.light, 0);
        let gone: BTreeSet<&VoxelKey> = removed(&o).into_iter().collect();
        // the entry side: the −x skin column, and skin and muscle before
        // the first bone
        for p in &placed {
            if p.key.y == MID && (p.key.x == -2 || (p.key.x == -1 && p.key.z < 0)) {
                assert!(gone.contains(&p.key), "{:?} {:?}", p.key, p.row.tissue);
            }
        }
        let bone_left = placed
            .iter()
            .any(|p| p.key.y == MID && p.row.tissue == Tissue::Bone && !gone.contains(&p.key));
        assert!(bone_left);
        assert_ne!(o.stopped_pm, -1);
        assert!(o.effects.iter().any(|(_, e)| *e == Effect::Crushed));
    }

    #[test]
    fn speed_adds_momentum() {
        let arms = Arms::new();
        let placed = limb(false);
        let still = arms.cut(&placed, &through_the_middle(), &arms.light, 0);
        let fast = arms.cut(&placed, &through_the_middle(), &arms.light, 8000);
        assert_eq!(fast.momentum, still.momentum + 40);
        assert!(
            removed(&fast).len() > removed(&still).len(),
            "{} vs {}",
            removed(&fast).len(),
            removed(&still).len()
        );
    }

    /// A boneless block of soft tissue, 40 voxels long in x, 5 across in z
    /// and 3 rows tall: skin on its faces, muscle inside.
    fn soft_block(state: VoxelState) -> Vec<Placed> {
        let mut out = Vec::new();
        for y in 0..3i16 {
            for x in 0..40i16 {
                for z in -2i16..=2 {
                    let face = y == 0 || y == 2 || x == 0 || x == 39 || z.abs() == 2;
                    out.push(Placed {
                        key: VoxelKey {
                            body: CLONE,
                            part: LOWER_LEFT_ARM,
                            x,
                            y,
                            z,
                        },
                        row: VoxelRow {
                            tissue: if face { Tissue::Skin } else { Tissue::Muscle },
                            state,
                        },
                        world_mm: [
                            f32::from(x) * 20.0,
                            f32::from(y) * 20.0 + 10.0,
                            f32::from(z) * 20.0,
                        ],
                    });
                }
            }
        }
        out
    }

    #[test]
    fn crushed_voxels_cut_cheaper() {
        let arms = Arms::new();
        let intact = soft_block(VoxelState::Intact);
        let crushed = soft_block(VoxelState::Crushed);
        // the whole block: the light cut runs out of momentum inside it
        let long = sweep(30.0, -100.0, 900.0);
        let (a, _) = arms.carve(&intact, &long, &arms.light, 0);
        let (b, _) = arms.carve(&crushed, &long, &arms.light, 0);
        assert!(
            removed(&a).len() < intact.len() / 3,
            "the light cut stops inside the block: {} removed",
            removed(&a).len()
        );
        assert!(
            removed(&b).len() > removed(&a).len(),
            "{} vs {}",
            removed(&b).len(),
            removed(&a).len()
        );
        // a short path through the first five columns, finished both ways
        let short = sweep(30.0, -100.0, 70.0);
        let (a, left_a) = arms.carve(&intact, &short, &arms.light, 0);
        let (b, left_b) = arms.carve(&crushed, &short, &arms.light, 0);
        assert_eq!(removed(&a).len(), 25);
        assert_eq!(removed(&b).len(), 25);
        assert_eq!((a.stopped_pm, b.stopped_pm), (-1, -1));
        assert!(left_b > left_a, "{left_b} vs {left_a}");
    }

    #[test]
    fn armor_stops_a_light_cut() {
        let arms = Arms::new();
        let placed = limb(true);
        let o = arms.cut(&placed, &through_the_middle(), &arms.light, 0);
        assert!(o.met > 0);
        assert_ne!(o.stopped_pm, -1);
        for k in removed(&o) {
            assert_eq!(tissue_of(&placed, k), Tissue::Armor, "{k:?}");
        }
    }

    #[test]
    fn deterministic() {
        let arms = Arms::new();
        let placed = limb(false);
        let path = through_the_middle();
        let a = arms.carve(&placed, &path, &arms.light, 3000);
        let b = arms.carve(&placed, &path, &arms.light, 3000);
        assert_eq!(a, b);
        // the order voxels arrive in does not matter
        let mut reversed = placed.clone();
        reversed.reverse();
        assert_eq!(arms.carve(&reversed, &path, &arms.light, 3000), a);
    }

    #[test]
    fn path_limits() {
        let arms = Arms::new();
        let placed = limb(false);
        let one = &through_the_middle()[20..21];
        for path in [one, &[]] {
            let o = arms.cut(&placed, path, &arms.heavy, 0);
            assert!(o.effects.is_empty());
            assert_eq!((o.met, o.stopped_pm, o.momentum), (0, -1, 150));
        }
    }

    #[test]
    fn starting_momentum_follows_roll_and_speed() {
        let arms = Arms::new();
        let m = |t: Tissue| arms.materials[&t].clone();
        let o = resolve(
            &[],
            &[],
            &arms.sword,
            &arms.heavy,
            &m,
            1000,
            1150,
            &arms.knobs,
        );
        // 150 × 1.15 + 1 m/s × 5
        assert_eq!(o.momentum, 177);
        let o = resolve(&[], &[], &arms.sword, &arms.light, &m, 0, 850, &arms.knobs);
        assert_eq!(o.momentum, 76); // 76.5, truncated
        // moving away adds nothing, and takes nothing
        let o = resolve(
            &[],
            &[],
            &arms.sword,
            &arms.light,
            &m,
            -8000,
            1000,
            &arms.knobs,
        );
        assert_eq!(o.momentum, 90);
        // an absurd attack saturates rather than wrapping
        let mut huge = arms.heavy.clone();
        huge.base_momentum = i32::MAX;
        let o = resolve(
            &[],
            &[],
            &arms.sword,
            &huge,
            &m,
            i32::MAX,
            1150,
            &arms.knobs,
        );
        assert_eq!(o.momentum, i32::MAX);
    }

    // -- calibration on the real body ------------------------------------

    /// A body-frame point (mm) in the world, through the pose's root.
    fn world_of(pose: &Pose, body_mm: [f64; 3]) -> [f32; 3] {
        let m = rig::matrices(pose)[HIPS as usize];
        let p = body_pivot(HIPS);
        let l = [0, 1, 2].map(|i| body_mm[i] - f64::from(p[i]));
        [0, 1, 2].map(|i| {
            (f64::from(m[i]) * l[0]
                + f64::from(m[4 + i]) * l[1]
                + f64::from(m[8 + i]) * l[2]
                + f64::from(m[12 + i])) as f32
        })
    }

    /// A voxel's rest-pose body-frame centre, mm.
    fn rest_mm(k: &VoxelKey) -> [i32; 3] {
        let p = body_pivot(k.part);
        [
            p[0] + 20 * i32::from(k.x),
            p[1] + 20 * i32::from(k.y),
            p[2] + 20 * i32::from(k.z),
        ]
    }

    struct Cut {
        part: PartIx,
        row_y: i16,
        outcome: Outcome,
        left: i64,
    }

    impl Cut {
        fn in_row<'a>(&self, placed: &'a [Placed]) -> Vec<&'a Placed> {
            placed
                .iter()
                .filter(|p| p.key.part == self.part && p.key.y == self.row_y)
                .collect()
        }

        fn count(&self, effect: Effect) -> usize {
            self.outcome
                .effects
                .iter()
                .filter(|(_, e)| *e == effect)
                .count()
        }

        fn report(&self, name: &str, placed: &[Placed]) {
            let stop = self
                .outcome
                .effects
                .iter()
                .find(|(_, e)| *e == Effect::Crushed)
                .map(|(k, _)| format!("{:?} at {:?}", tissue_of(placed, k), rest_mm(k)));
            println!(
                "{name}: start {} met {} removed {} crushed {} (row holds {}) left {:.3} stopped_pm {} first crushed {}",
                self.outcome.momentum,
                self.outcome.met,
                self.count(Effect::Removed),
                self.count(Effect::Crushed),
                self.in_row(placed).len(),
                self.left as f64 / 1000.0,
                self.outcome.stopped_pm,
                stop.unwrap_or_else(|| "none".into())
            );
        }
    }

    /// A blade lying along body x across the row of `part` nearest body
    /// height `y_mm` (its exact x extent), swept from in front of it to
    /// behind it.
    fn horizontal_cut(
        arms: &Arms,
        pose: &Pose,
        placed: &[Placed],
        part: PartIx,
        y_mm: i32,
        a: &Attack,
        roll: i32,
    ) -> Cut {
        let mine: Vec<&Placed> = placed.iter().filter(|p| p.key.part == part).collect();
        let row_y = mine
            .iter()
            .map(|p| p.key.y)
            .min_by_key(|&y| ((body_pivot(part)[1] + 20 * i32::from(y)) - y_mm).abs())
            .unwrap();
        let row: Vec<[i32; 3]> = mine
            .iter()
            .filter(|p| p.key.y == row_y)
            .map(|p| rest_mm(&p.key))
            .collect();
        let lo = |i: usize| row.iter().map(|c| c[i]).min().unwrap() as f64;
        let hi = |i: usize| row.iter().map(|c| c[i]).max().unwrap() as f64;
        let y = row[0][1] as f64;
        let n = 33;
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let t = i as f64 / (n - 1) as f64;
                let z = (hi(2) + 40.0) + (lo(2) - 40.0 - (hi(2) + 40.0)) * t;
                Sample {
                    base: world_of(pose, [hi(0), y, z]),
                    tip: world_of(pose, [lo(0), y, z]),
                }
            })
            .collect();
        let (outcome, left) = arms.carve_rolled(placed, &path, a, 0, roll);
        Cut {
            part,
            row_y,
            outcome,
            left,
        }
    }

    #[test]
    fn heavy_sword_takes_a_forearm_and_not_a_torso() {
        let db = seeded();
        bodies::ensure_spawned(&db).unwrap();
        let pose = Pose::rest([1000, 0, -2000], 700);
        let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
        let arms = Arms::new();

        let elbow = body_pivot(LOWER_LEFT_ARM)[1];
        let wrist = body_pivot(crate::anatomy::LEFT_HAND)[1];
        let forearm_mid = (elbow + wrist) / 2;

        for roll in [850, 1000, 1150] {
            let heavy_arm = horizontal_cut(
                &arms,
                &pose,
                &placed,
                LOWER_LEFT_ARM,
                forearm_mid,
                &arms.heavy,
                roll,
            );
            heavy_arm.report(&format!("roll {roll} heavy forearm"), &placed);
            let torso = horizontal_cut(&arms, &pose, &placed, TORSO, 1290, &arms.heavy, roll);
            torso.report(&format!("roll {roll} heavy torso"), &placed);
            let light_arm = horizontal_cut(
                &arms,
                &pose,
                &placed,
                LOWER_LEFT_ARM,
                forearm_mid,
                &arms.light,
                roll,
            );
            light_arm.report(&format!("roll {roll} light forearm"), &placed);

            for cut in [&heavy_arm, &torso, &light_arm] {
                for (k, _) in &cut.outcome.effects {
                    assert_eq!(
                        (k.part, k.y),
                        (cut.part, cut.row_y),
                        "{k:?} outside the slab"
                    );
                }
            }

            let gone: BTreeSet<&VoxelKey> = removed(&heavy_arm.outcome).into_iter().collect();
            let row = heavy_arm.in_row(&placed);
            assert!(row.len() >= 9, "{} voxels in the forearm row", row.len());
            let left: Vec<_> = row.iter().filter(|p| !gone.contains(&p.key)).collect();
            assert!(
                left.is_empty(),
                "roll {roll}: heavy leaves {} forearm voxels",
                left.len()
            );

            assert_ne!(
                torso.outcome.stopped_pm, -1,
                "roll {roll}: the torso stops the heavy cut"
            );
            let row = torso.in_row(&placed).len();
            assert!(
                torso.count(Effect::Removed) * 2 < row,
                "roll {roll}: {} of {row}",
                torso.count(Effect::Removed)
            );

            let gone: BTreeSet<&VoxelKey> = removed(&light_arm.outcome).into_iter().collect();
            assert!(
                light_arm
                    .in_row(&placed)
                    .iter()
                    .any(|p| p.row.tissue == Tissue::Bone && !gone.contains(&p.key)),
                "roll {roll}: the light cut leaves bone"
            );
        }
    }
}
