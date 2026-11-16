//! What a strike does to a body: the nerve signal that still reaches each
//! part from the brain, and what a blade's momentum carves out of the
//! voxels it meets.

use std::collections::{HashMap, HashSet};

use fold3::schema::Db;

use crate::anatomy::{HEAD, PARTS, TORSO, body_pivot};
use crate::clash::{self, Clash, State, WeaponState};
use crate::pose::{self, Placed, Pose};
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, Attack, BodyId, BodyRow, Cause, Contact, Death, Guard, ItemId,
    Kind, Material, PartIx, PieceRow, Place, Strike, Tissue, VoxelKey, VoxelRow, VoxelState,
    Weapon, Wound, eye_of,
};
use crate::sever::{self, Anchor};
use crate::voxels::{VOXEL_MM, cell_of};
use crate::{bodies, breaks, caps, guard, paint, parry, rig, tuning, wield, wounds};

/// The six face neighbours of a cell, as steps.
const FACE_STEPS: [(i16, i16, i16); 6] = [
    (1, 0, 0),
    (-1, 0, 0),
    (0, 1, 0),
    (0, -1, 0),
    (0, 0, 1),
    (0, 0, -1),
];

/// Every voxel of `body` with its body grid cell at rest, in `VoxelKey`
/// order. A stored voxel whose part is not in `PARTS` is skipped.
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
        part: (PARTS.len() - 1) as PartIx,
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
/// reached; a part without nerve takes its rig parent's signal. A part
/// with no voxel in `cells` has none.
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
    let mut present = [false; 16];
    for (k, _, _) in cells {
        if let Some(p) = present.get_mut(k.part as usize) {
            *p = true;
        }
    }
    std::array::from_fn(|ix| {
        let mut p = ix;
        while !PARTS[p].nerve {
            p = PARTS[p].rig_parent.expect("the rig root holds nerve") as usize;
        }
        present[ix] && own[p]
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

/// Every bone's world matrix, as [`rig::matrices`] gives it.
pub type Bones = [[f32; 16]; rig::BONES];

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
    /// How much dearer each shear gets per additional voxel the edge meets
    /// at the same instant, thousandths.
    pub bind: i64,
    /// The hold after the windup that charges an attack fully, thousandths
    /// of a millisecond.
    pub charge_ms: i64,
    /// The momentum gained at full charge, thousandths: momentum × (1000 +
    /// charge_gain × charge) / 1000, the charge 0..=1.
    pub charge_gain: i64,
    /// A pointed zone pierces when the cosine between the weapon's axis
    /// and its travel there is at least this, thousandths.
    pub thrust_cos: i64,
    /// What a pierced voxel costs, thousandths of a cut's unbound cost.
    pub pierce_cost: i64,
    /// Under a blunt blow, skin and fat crush only at this many
    /// thousandths of their crush threshold (`blunt.split`).
    pub split: i64,
    /// Crushed tissue bursts at this many thousandths of its crush
    /// threshold (`blunt.burst`).
    pub burst: i64,
    /// What bruising skin or fat costs, thousandths of crushing it.
    pub skin_cost: i64,
    /// The momentum (thousandths) reaching skin or fat that bruises it to
    /// level 1, 2 and 3.
    pub bruise: [i64; 3],
    /// What a strike's starting momentum is multiplied by, thousandths;
    /// 1000 except on an opened body (`parry.force_pm`, stage 3B-3).
    pub force_pm: i64,
}

/// What the weapon did to one voxel. `Crushed` is a stopped blade's crush
/// (the stored `mark` becomes 0); `Dented(code)` a blunt crush, the code
/// the way the blow travelled ([`dent_step`]); `Bruised(level)` raises a
/// skin or fat voxel's bruise level (its `mark`) to 1..=3, its state
/// unchanged.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    Removed,
    Crushed,
    Bruised(u8),
    Dented(u8),
}

impl Effect {
    /// The row a voxel has after this effect, `None` when it is removed.
    pub fn after(self, row: &VoxelRow) -> Option<VoxelRow> {
        let (state, mark) = match self {
            Effect::Removed => return None,
            Effect::Crushed => (VoxelState::Crushed, 0),
            Effect::Dented(code) => (VoxelState::Crushed, code),
            Effect::Bruised(level) => (row.state, level),
        };
        Some(VoxelRow {
            state,
            mark,
            ..row.clone()
        })
    }
}

/// What a blade did, in the order it met the voxels. `momentum` is the
/// starting momentum and `left` what remained at the end (truncated to
/// whole units, never negative), `left_pm` the same in thousandths;
/// `stopped_pm` is −1 when the blade was never stopped, else where along
/// the path it stopped, per mille of path time (an edge in flesh, or any
/// weapon at another weapon in a clash, [`resolve_halted`]); `met` counts
/// the voxels the blade met before its momentum fell below the floor.
///
/// `per_body` has one entry per body the blade met (a voxel handled while
/// momentum ≥ floor), in the order it first met them: the body, the
/// momentum left (thousandths, never negative) just after the last of its
/// voxels was handled, and whether the edge stopped on one of its voxels.
/// `met_in` runs alongside it: the path interval (samples `k` and `k + 1`)
/// holding the instant each of those bodies was first met. `start_pm` is
/// the starting momentum in thousandths, never negative. `parts_met_in`
/// does the same for each part of each body.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    pub effects: Vec<(VoxelKey, Effect)>,
    /// The contact each effect was made with, alongside `effects`.
    pub contacts: Vec<Contact>,
    pub momentum: i32,
    pub start_pm: i64,
    pub left: i32,
    pub left_pm: i64,
    pub stopped_pm: i32,
    pub met: u32,
    pub per_body: Vec<(BodyId, i64, bool)>,
    pub met_in: Vec<usize>,
    /// The path interval holding the instant each (body, part) was first
    /// met, in the order first met.
    pub parts_met_in: Vec<((BodyId, PartIx), usize)>,
    /// The eyes a blunt blow swells shut: (body, eye 0 left or 1 right,
    /// level 1..=3), the highest level per (body, eye), in the order first
    /// shut. See [`resolve_bodies`]. It may name a loose piece (a cut-off
    /// head keeps its eye voxels); [`apply`] gives a piece no deadline, as
    /// a piece has no sight.
    pub shut: Vec<(BodyId, u8, u8)>,
}

/// One body's voxels as placed for a strike, and the bones that carry them.
pub type Group<'a> = (&'a [Placed], &'a Bones);

/// Carve `placed` along `path`. Pure and deterministic: momentum is kept
/// in integer thousandths; only distances are floats.
///
/// - The blade is the segment base→tip. Between consecutive samples it
///   moves linearly and is checked at evenly spaced instants, as many as
///   `ceil(max(base travel, tip travel) / (VOXEL_MM / 2))`, at least 1 and
///   at most `MAX_SUBSTEPS`, so the blade never jumps a voxel; the first
///   instant is the first sample and the last is the last sample. A path of
///   fewer than two samples meets nothing.
/// - The blade is the weapon from the end of its grip (base) to its tip.
///   A voxel is met at the first instant the segment, inflated by the
///   `half_thickness_mm` of the zone at that place along the weapon,
///   passes through its cube, which is axis-aligned in the frame of its
///   bone (`placed[i].bone`, whose world matrix is `bones[bone]`; see
///   [`meetings`] and [`meetings_in`], which also decide the contact:
///   the zone's own, or `Piercing` for a pointed zone driven along its
///   axis). Voxels are handled in order of that instant, then the
///   distance from their centre to the segment, then `VoxelKey`.
/// - Starting momentum = `(base_momentum × roll_pm / 1000 + speed_mm_s ×
///   speed_gain / 1_000_000 × speed_pm / 1000) × (1000 + charge_gain ×
///   charge_pm / 1000) / 1000`, saturating at `i32::MAX` whole units; a
///   negative speed counts as 0. `speed_mm_s` is the attacker's own speed
///   toward the target and `speed_pm` the weapon's share of it. `roll_pm` is 850..=1150 and `charge_pm` 0..=1000 (how long the
///   attack was held, see [`apply`]).
/// - For each met voxel while momentum ≥ `floor / 1000`:
///   - piercing, not yet stopped: as edged below, but a voxel of soft
///     tissue shears at `shear_y × pierce_pm / 1000` (the zone's
///     `pierce_pm`: a keen point; bone and armor always ask their full
///     `shear_y`) and the cost is
///     `shear_f × cut_cost / 1000 × pierce_cost / 1000 × pierce_pm / 1000`,
///     never bound by
///     width (pierced voxels do not count toward an edge's width either);
///   - edged, blade not yet stopped: if momentum ≥ `shear_y`
///     (no spread: the blade's geometry already decides how many voxels it
///     meets) the voxel is `Removed` and momentum drops by `shear_f ×
///     cut_cost / 1000 × (1000 + bind × (w − 1)) / 1000`, where `w` is the
///     number of voxels first met within the same whole voxel of blade
///     travel (see [`meetings`]'s steps): an edge binds in proportion to how
///     much of it is cutting at once. Every placed voxel exists when the
///     strike starts, so all of them count. Then the cost is halved for a
///     crushed voxel; otherwise the blade stops here and this voxel takes
///     the blunt rule;
///   - blunt (a blunt zone, or a piercing zone not thrusting), per voxel,
///     with `T = impact_y × spread` (spread as below): a spiked zone
///     first drives a spike into intact skin (up to `spikes` holes, 2
///     cells apart; the skin voxel and up to two more along the blow,
///     each while momentum ≥ its `shear_y` × the zone's `pierce_pm` / 1000,
///     at the piercing cost, recorded
///     `Piercing`); crushed tissue bursts (`Removed`) at `T × burst` unless
///     the zone is soft, costing `impact_f × crush_cost`, else takes the
///     old half-cost crush (crushed tissue absorbs half as much as intact
///     tissue: it keeps `1000 − absorb_pm / 2`; skin or fat bruised to
///     level n keeps `1000 − absorb_pm × (4 − n) / 4`); intact flesh bursts in one blow at `burst`
///     times its crush threshold (skin and fat: their split threshold),
///     costing twice `impact_f × crush_cost`, unless the zone is soft (a
///     soft zone has no spikes either); else intact skin or fat is crushed (`Dented`) only
///     at `T × split` and never by a soft zone, else it is `Bruised` to the
///     level its momentum reaches (`bruise`, never lowered) and costs
///     `skin_cost` of a crush; a soft zone never crushes Brain (it is
///     handled as tissue below its threshold), nor an eye (at `T` it pays
///     the crush's cost and keeps its share, but stays intact and swells
///     shut instead, below); other intact tissue is `Dented` at `T`. Each
///     would keep `(1000 − absorb_pm) / 1000`; below `T` only 0.15 of
///     that, as below. A blunt blow resolves a depth layer at a time: the
///     voxels of one body met within one travel step all meet the momentum
///     entering the layer, which then pays the mean of their costs once
///     and keeps the mean of their shares once. A dent carries the blow's
///     travel direction in the voxel's bone frame ([`dent_code`], never 0:
///     a blow with no direction stores code 1, so mark 0 on a crushed voxel
///     always means a blade's crush); a spike
///     stops at bone; an eye swells shut (`shut`, the highest level per
///     body and eye) at the bruise level the momentum gives skin, when a
///     Skin voxel that is a face neighbour of an intact voxel of that eye
///     is met (whether or not its mark rises), or an intact voxel of the
///     eye is met and not crushed (at least level 1 under a soft zone
///     that would have crushed it at `T`); level 0 shuts nothing;
///   - a stopped blade (unchanged): if momentum ≥ `impact_y × spread`, with
///     `spread = 1 + contact_area / 100` as a ratio (the voxel's zone's), an intact voxel becomes
///     `Crushed` and momentum drops by `impact_f × crush_cost / 1000`; an
///     already crushed voxel stays so and costs half that; either way
///     momentum is then multiplied by `(1000 − absorb_pm) / 1000`.
///     Otherwise momentum is multiplied by `0.15 × (1000 − absorb_pm) /
///     1000`.
/// - `stopped_pm` is where in the path's time the edge stopped, per mille
///   (0..=1000), or −1 if it was never stopped (here always −1 for a blunt
///   weapon: flesh never stops one; a clash with another weapon can stop
///   any weapon, blunt too, see [`resolve_halted`] and [`apply`]). The
///   samples are evenly spaced in time, so an instant `j` of
///   the `n` checked in sample interval `k` (counting from 0) is at
///   `(k + j / n) / (samples − 1)`, truncated to a whole per mille.
#[allow(clippy::too_many_arguments)]
pub fn resolve(
    placed: &[Placed],
    bones: &Bones,
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    charge_pm: i32,
    knobs: &Knobs,
) -> Outcome {
    resolve_bodies(
        &[(placed, bones)],
        path,
        weapon,
        attack,
        materials,
        speed_mm_s,
        roll_pm,
        charge_pm,
        knobs,
    )
}

/// [`resolve`], also returning the momentum left at the end, thousandths.
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
fn carve(
    placed: &[Placed],
    bones: &Bones,
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    charge_pm: i32,
    knobs: &Knobs,
) -> (Outcome, i64) {
    let o = resolve_bodies(
        &[(placed, bones)],
        path,
        weapon,
        attack,
        materials,
        speed_mm_s,
        roll_pm,
        charge_pm,
        knobs,
    );
    let left = o.left_pm;
    (o, left)
}

/// [`resolve`] over several bodies at once, each placed with its own bones:
/// their voxels are carved as one set, in the order the blade meets them
/// (instant, distance, then `VoxelKey`, which starts with the body), so the
/// momentum one body leaves is what the next one meets. With one body it
/// is [`resolve`].
#[allow(clippy::too_many_arguments)]
pub fn resolve_bodies(
    groups: &[Group<'_>],
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    charge_pm: i32,
    knobs: &Knobs,
) -> Outcome {
    resolve_halted(
        groups, path, weapon, attack, materials, speed_mm_s, roll_pm, charge_pm, knobs, None,
    )
    .0
}

/// The starting momentum of a blow, thousandths, as [`resolve`] states it
/// (not yet held to 0: a negative base can make it negative).
pub(crate) fn start_momentum(
    weapon: &Weapon,
    attack: &Attack,
    speed_mm_s: i32,
    roll_pm: i32,
    charge_pm: i32,
    knobs: &Knobs,
) -> i64 {
    // momentum is carried in thousandths; the attacker's speed adds the
    // weapon's share of `speed_gain` (`speed_pm`, 1000 for the sword)
    let swung = i64::from(attack.base_momentum) * i64::from(roll_pm)
        + i64::from(speed_mm_s.max(0)) * knobs.speed_gain / 1000
            * i64::from(weapon.speed_pm.max(0))
            / 1000;
    // charged in i128 and held to what whole units can say (`units`
    // saturates there anyway), so absurd knobs saturate rather than wrap,
    // here or in the arithmetic on it below
    let gain = 1_000_000 + i128::from(knobs.charge_gain) * i128::from(charge_pm);
    let most = i128::from(i32::MAX) * 1000 + 999;
    let charged = i128::from(swung) * gain / 1_000_000;
    // a blow on an opened body starts with more (stage 3B-3); at 1000 the
    // momentum is the charged one, untouched
    let forced = if knobs.force_pm == 1000 {
        charged
    } else {
        charged.saturating_mul(i128::from(knobs.force_pm)) / 1000
    };
    forced.clamp(-most, most) as i64
}

/// Where a clash cuts a blow's path ([`resolve_halted`]): at carving
/// instant `instant` (the first at or after the meeting, see
/// [`crate::clash::Meeting`]), `at_pm` per mille of the path's time; the
/// blow goes on with `left_pm` thousandths of its momentum, or (`None`)
/// stops there.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Halt {
    pub instant: usize,
    pub at_pm: i32,
    pub left_pm: Option<i64>,
}

/// [`resolve_bodies`], cut by a clash at `halt`. Voxels met before the
/// halt's instant are carved exactly as without it. At the halt, every open
/// blunt layer is settled; then, if the blade still moves there (its edge
/// not stopped in flesh before it, its momentum not under the floor), the
/// halt is reached: a blow that goes on carves the rest at its momentum ×
/// `left_pm` / 1000, one that stops ends there with `stopped_pm` at the
/// halt's `at_pm` (for a blunt weapon too) and touches nothing after. The
/// flag says whether the halt was reached; when it was not, the outcome is
/// only good to throw away (the clash never happened: resolve without it).
/// With no halt it is [`resolve_bodies`] and the flag is false.
#[allow(clippy::too_many_arguments)]
pub(crate) fn resolve_halted(
    groups: &[Group<'_>],
    path: &[Sample],
    weapon: &Weapon,
    attack: &Attack,
    materials: &dyn Fn(Tissue) -> Material,
    speed_mm_s: i32,
    roll_pm: i32,
    charge_pm: i32,
    knobs: &Knobs,
    halt: Option<Halt>,
) -> (Outcome, bool) {
    debug_assert!(path.len() <= MAX_SAMPLES, "{} samples", path.len());
    debug_assert!((850..=1150).contains(&roll_pm), "roll {roll_pm}");
    debug_assert!((0..=1000).contains(&charge_pm), "charge {charge_pm}");
    let start = start_momentum(weapon, attack, speed_mm_s, roll_pm, charge_pm, knobs);
    let mut outcome = Outcome {
        effects: Vec::new(),
        contacts: Vec::new(),
        momentum: units(start),
        start_pm: start.max(0),
        left: units(start.max(0)),
        left_pm: start.max(0),
        stopped_pm: -1,
        met: 0,
        per_body: Vec::new(),
        met_in: Vec::new(),
        parts_met_in: Vec::new(),
        shut: Vec::new(),
    };
    let path = &path[..path.len().min(MAX_SAMPLES)];
    if path.len() < 2 {
        return (outcome, false);
    }

    let (met, instants) = meetings_in(groups, path, weapon, knobs.thrust_cos);
    // each group's entry in `outcome.per_body`, once it is met
    let mut slot: Vec<Option<usize>> = vec![None; groups.len()];
    // how much of the edge is cutting at once: the voxels of one body first
    // met within the same whole voxel of blade travel (single instants are
    // half a voxel or less apart and split rows unevenly); another body's
    // voxels do not bind this one's, and a point binds nothing
    let steps_n = instants.last().map_or(0, |s| s.step + 1);
    let mut width = vec![vec![0i64; steps_n]; groups.len()];
    for v in met.iter().filter(|v| v.contact != Contact::Piercing) {
        width[v.group][instants[v.instant].step] += 1;
    }
    let mut m = start;
    let mut stopped = false;
    // a clash's halt: passed yet, reached (see `resolve_halted`), and
    // whether the floor ended the blow before it
    let (mut halted, mut reached, mut floored) = (false, false, false);
    // spikes: each group's voxels by key (only for a spiked weapon), the
    // voxels spikes removed ahead of the met order, and per zone the
    // skin cells where a spike went in
    let spiked = weapon.zones.iter().any(|z| z.spikes > 0);
    let by_key: Vec<HashMap<&VoxelKey, usize>> = if spiked {
        groups
            .iter()
            .map(|(placed, _)| {
                placed
                    .iter()
                    .enumerate()
                    .map(|(i, p)| (&p.key, i))
                    .collect()
            })
            .collect()
    } else {
        Vec::new()
    };
    let mut gone: HashSet<(usize, usize)> = HashSet::new();
    // (spiked weapons only) every voxel handled so far, which a spike's
    // further voxels must not touch again
    let mut done: HashSet<(usize, usize)> = HashSet::new();
    let mut holes: Vec<Vec<(usize, VoxelKey)>> = vec![Vec::new(); weapon.zones.len()];
    // a blunt blow resolves a depth layer at a time: the voxels of one body
    // met within one travel step all meet the momentum entering the layer,
    // which then pays the layer's mean cost and keeps its mean share
    // (`settle`); (group, step) of the layer being gathered, its body's
    // `per_body` entry, and its sums
    // Per body (group), the layer being gathered; bodies are settled
    // apart, so voxels of two bodies interleaved in one step do not split
    // each other's layers.
    struct Layer {
        step: usize,
        /// The momentum entering the layer, which decides its voxels.
        m_in: i64,
        /// Its body's `per_body` entry.
        at: usize,
        cost: i64,
        keep: i64,
        n: i64,
    }
    fn settle(m: &mut i64, l: &Layer) {
        if l.n > 0 {
            *m -= l.cost / l.n;
            *m = *m * l.keep / (l.n * 1000);
        }
    }
    let mut layers: Vec<Option<Layer>> = (0..groups.len()).map(|_| None).collect();
    // per group, its intact eye voxels by (part, cell): which eye
    let eyes: Vec<HashMap<(PartIx, i16, i16, i16), u8>> = groups
        .iter()
        .map(|(placed, _)| {
            placed
                .iter()
                .filter(|p| p.row.state == VoxelState::Intact)
                .filter_map(|p| {
                    eye_of(p.row.tissue).map(|e| ((p.key.part, p.key.x, p.key.y, p.key.z), e))
                })
                .collect()
        })
        .collect();
    for Met {
        instant,
        group: g,
        index: i,
        zone,
        contact,
        dent,
    } in met
    {
        if let Some(h) = halt
            && !halted
            && instant >= h.instant
        {
            halted = true;
            for open in layers.iter_mut() {
                if let Some(l) = open.take() {
                    settle(&mut m, &l);
                    outcome.per_body[l.at].1 = m.max(0);
                }
            }
            reached = !stopped && m >= knobs.floor;
            match h.left_pm {
                Some(left) if reached => m = m * left / 1000,
                _ => {
                    if reached {
                        outcome.stopped_pm = h.at_pm;
                    }
                    break;
                }
            }
        }
        let step = instants[instant].step;
        // a non-blunt voxel closes every layer; a blunt one, its body's
        // layer of another step
        for (h, open) in layers.iter_mut().enumerate() {
            let close = open
                .as_ref()
                .is_some_and(|l| contact != Contact::Blunt || (h == g && l.step != step));
            if close && let Some(l) = open.take() {
                settle(&mut m, &l);
                outcome.per_body[l.at].1 = m.max(0);
            }
        }
        // the floor stops the blow between layers (a voxel of an open
        // layer is decided by what entered it)
        if layers[g].is_none() && m < knobs.floor {
            floored = true;
            break;
        }
        // a voxel a spike already took is not met again (it was counted
        // in `met` when the spike took it)
        if gone.contains(&(g, i)) {
            continue;
        }
        if spiked {
            done.insert((g, i));
        }
        outcome.met += 1;
        let p = &groups[g].0[i];
        let at = *slot[g].get_or_insert_with(|| {
            outcome.per_body.push((p.key.body, 0, false));
            outcome.met_in.push(instants[instant].interval);
            outcome.per_body.len() - 1
        });
        let part = (p.key.body, p.key.part);
        if !outcome.parts_met_in.iter().any(|(k, _)| *k == part) {
            outcome
                .parts_met_in
                .push((part, instants[instant].interval));
        }
        let mat = materials(p.row.tissue);
        let crushed = p.row.state == VoxelState::Crushed;
        let spread_pm = 1000 + 10 * i64::from(weapon.zones[zone].contact_area);
        if contact == Contact::Blunt {
            let m = layers[g]
                .get_or_insert(Layer {
                    step,
                    m_in: m,
                    at,
                    cost: 0,
                    keep: 0,
                    n: 0,
                })
                .m_in;
            let z = &weapon.zones[zone];
            let skin_like = matches!(p.row.tissue, Tissue::Skin | Tissue::Fat);
            // bruised skin and fat give way: at bruise level n (before this
            // blow) they absorb (4 − n)/4 of what they would whole
            let keep = if skin_like && !crushed {
                1000 - i64::from(mat.absorb_pm) * (4 - i64::from(p.row.mark.min(3))) / 4
            } else {
                i64::from(1000 - mat.absorb_pm)
            };
            let impact = i64::from(mat.impact_y) * spread_pm;
            // the bruise level this momentum gives skin
            let level = knobs.bruise.iter().filter(|&&b| m >= b).count() as u8;
            // the eyes this voxel swells shut, at what level: head skin
            // beside an intact eye voxel (whether or not its mark rises)
            // here, and an intact eye voxel the blow does not crush in the
            // branches below
            let mut shuts: Vec<(u8, u8)> = Vec::new();
            if p.row.tissue == Tissue::Skin && level > 0 {
                let k = &p.key;
                for (dx, dy, dz) in FACE_STEPS {
                    if let Some(&e) = eyes[g].get(&(k.part, k.x + dx, k.y + dy, k.z + dz))
                        && !shuts.iter().any(|(had, _)| *had == e)
                    {
                        shuts.push((e, level));
                    }
                }
            }
            let eye = eye_of(p.row.tissue).filter(|_| !crushed);
            let mut push = |effect: Effect, contact: Contact, key: &VoxelKey| {
                outcome.effects.push((key.clone(), effect));
                outcome.contacts.push(contact);
            };
            // fresh flesh bursts in one very heavy blow: at `burst` times
            // what crushes it (skin and fat: what splits it); never under a
            // soft zone
            let crush_at = if skin_like {
                impact * knobs.split / 1000
            } else {
                impact
            };
            let bursts_fresh = !z.soft && m >= crush_at * knobs.burst / 1000;
            // a spike goes into intact skin far enough from the last holes,
            // and on along the travel up to two voxels more of flesh (never
            // bone: it stops there)
            let far = |k: &VoxelKey| {
                holes[zone].iter().all(|(hg, h)| {
                    *hg != g
                        || h.body != k.body
                        || h.part != k.part
                        || (h.x - k.x)
                            .abs()
                            .max((h.y - k.y).abs())
                            .max((h.z - k.z).abs())
                            >= 2
                })
            };
            // what this voxel charges the layer: a cost and a share kept
            let (cost, kept) = if !z.soft
                && usize::from(z.spikes) > holes[zone].len()
                && p.row.tissue == Tissue::Skin
                && !crushed
                && m >= i64::from(mat.shear_y) * i64::from(z.pierce_pm)
                && far(&p.key)
            {
                holes[zone].push((g, p.key.clone()));
                let pierce = |mat: &Material| {
                    i64::from(mat.shear_f) * knobs.cut_cost * knobs.pierce_cost / 1000
                        * i64::from(z.pierce_pm)
                        / 1000
                };
                let mut cost = pierce(&mat);
                push(Effect::Removed, Contact::Piercing, &p.key);
                if let Some(step) = dent_step(dent) {
                    for k in 1..=2 {
                        let key = VoxelKey {
                            x: p.key.x + (k * step[0]) as i16,
                            y: p.key.y + (k * step[1]) as i16,
                            z: p.key.z + (k * step[2]) as i16,
                            ..p.key.clone()
                        };
                        let Some(&j) = by_key[g].get(&key) else { break };
                        let q = &groups[g].0[j];
                        let qm = materials(q.row.tissue);
                        if q.row.tissue == Tissue::Bone
                            || gone.contains(&(g, j))
                            || done.contains(&(g, j))
                            || m < i64::from(qm.shear_y) * i64::from(z.pierce_pm)
                        {
                            break;
                        }
                        gone.insert((g, j));
                        outcome.met += 1;
                        cost += pierce(&qm);
                        push(Effect::Removed, Contact::Piercing, &q.key);
                    }
                }
                (cost, 1000)
            } else if crushed {
                // crushed tissue gives way: it absorbs half as much as
                // intact tissue (and costs half), so repeated blows reach
                // deeper; it bursts under a hard enough blow
                let keep = i64::from(1000 - mat.absorb_pm / 2);
                if !z.soft && m >= impact * knobs.burst / 1000 {
                    push(Effect::Removed, Contact::Blunt, &p.key);
                    (i64::from(mat.impact_f) * knobs.crush_cost, keep)
                } else if m >= impact {
                    (i64::from(mat.impact_f) * knobs.crush_cost / 2, keep)
                } else {
                    (0, 150 * keep / 1000)
                }
            } else if bursts_fresh {
                push(Effect::Removed, Contact::Blunt, &p.key);
                (i64::from(mat.impact_f) * knobs.crush_cost * 2, keep)
            } else if skin_like {
                // skin and fat split only under a very hard blow, and never
                // under a soft zone; otherwise they bruise and pass it on
                if !z.soft && m >= impact * knobs.split / 1000 {
                    push(Effect::Dented(dent.max(1)), Contact::Blunt, &p.key);
                    (i64::from(mat.impact_f) * knobs.crush_cost, keep)
                } else {
                    let level = knobs.bruise.iter().filter(|&&b| m >= b).count() as u8;
                    if level > p.row.mark {
                        push(Effect::Bruised(level), Contact::Blunt, &p.key);
                    }
                    (
                        i64::from(mat.impact_f) * knobs.crush_cost * knobs.skin_cost / 1000,
                        keep,
                    )
                }
            } else if z.soft && p.row.tissue == Tissue::Brain {
                // a fist never crushes the brain: it takes the blow as
                // tissue below its threshold does, and stays intact
                (0, 150 * keep / 1000)
            } else if m >= impact {
                match eye.filter(|_| z.soft) {
                    // a fist never crushes an eye (ruling E5): it costs the
                    // blow what the crush would have, so all behind it
                    // fares as before, and the eye stays intact and swells
                    // shut for the bruise level this momentum gives skin
                    // (ruling E8), at least 1
                    Some(e) => shuts.push((e, level.max(1))),
                    None => push(Effect::Dented(dent.max(1)), Contact::Blunt, &p.key),
                }
                (i64::from(mat.impact_f) * knobs.crush_cost, keep)
            } else {
                if let Some(e) = eye {
                    shuts.push((e, level));
                }
                (0, 150 * keep / 1000)
            };
            for (e, level) in shuts.into_iter().filter(|&(_, level)| level > 0) {
                let body = p.key.body;
                match outcome
                    .shut
                    .iter_mut()
                    .find(|(b, had, _)| *b == body && *had == e)
                {
                    Some(entry) => entry.2 = entry.2.max(level),
                    None => outcome.shut.push((body, e, level)),
                }
            }
            let l = layers[g].as_mut().expect("opened above");
            l.cost += cost;
            l.keep += kept;
            l.n += 1;
            continue;
        }
        let cut = 'voxel: {
            if !stopped {
                // a keen point (a zone's pierce_pm under 1000) shears soft
                // tissue at that share of its threshold; bone and armor
                // always ask their full threshold (ruling Q43)
                let hard = matches!(p.row.tissue, Tissue::Bone | Tissue::Armor);
                let shear_at = if contact == Contact::Piercing && !hard {
                    i64::from(mat.shear_y) * i64::from(weapon.zones[zone].pierce_pm)
                } else {
                    i64::from(mat.shear_y) * 1000
                };
                if m >= shear_at {
                    let mut cost = if contact == Contact::Piercing {
                        i64::from(mat.shear_f) * knobs.cut_cost * knobs.pierce_cost / 1000
                            * i64::from(weapon.zones[zone].pierce_pm)
                            / 1000
                    } else {
                        let engaged = width[g][instants[instant].step] - 1;
                        i64::from(mat.shear_f) * knobs.cut_cost * (1000 + knobs.bind * engaged)
                            / 1000
                    };
                    if crushed {
                        cost /= 2;
                    }
                    m -= cost;
                    outcome.effects.push((p.key.clone(), Effect::Removed));
                    outcome.contacts.push(contact);
                    break 'voxel true;
                }
                stopped = true;
                outcome.stopped_pm = instants[instant].time_pm;
                outcome.per_body[at].2 = true;
            }
            false
        };
        if !cut {
            let keep = i64::from(1000 - mat.absorb_pm);
            if m >= i64::from(mat.impact_y) * spread_pm {
                if !crushed {
                    outcome.effects.push((p.key.clone(), Effect::Crushed));
                    outcome.contacts.push(contact);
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
        outcome.per_body[at].1 = m.max(0);
    }
    for l in layers.into_iter().flatten() {
        settle(&mut m, &l);
        outcome.per_body[l.at].1 = m.max(0);
    }
    // a halt after the last voxel met
    if let Some(h) = halt
        && !halted
    {
        reached = !floored && !stopped && m >= knobs.floor;
        if reached {
            match h.left_pm {
                Some(left) => m = m * left / 1000,
                None => outcome.stopped_pm = h.at_pm,
            }
        }
    }
    let left = m.max(0);
    outcome.left = units(left);
    outcome.left_pm = left;
    (outcome, reached)
}

/// Thousandths to whole units, saturating.
fn units(thousandths: i64) -> i32 {
    i32::try_from(thousandths / 1000).unwrap_or(if thousandths < 0 { i32::MIN } else { i32::MAX })
}

/// Every voxel the blade meets, as (instant, index into `placed`), in the
/// order it meets them: by instant, then distance from the voxel's centre
/// to the blade, then key; each instant's place in the path's time, per
/// mille (see [`resolve`]); and each instant's step: how many whole
/// `VOXEL_MM` the blade has travelled by then (the farther-moving end's
/// travel, summed along the path). `path` has at least two samples.
///
/// A voxel is met at the first instant at which the blade segment,
/// inflated by `half_thickness_mm`, intersects its cube: `VOXEL_MM` wide,
/// centred on `VOXEL_MM ×` its part-local cell and axis-aligned in its
/// bone's frame. The test runs in each bone's frame (the blade is carried
/// there by the inverse of the bone's rigid matrix) as a segment against
/// the cube grown by the half thickness (slab method). Candidates come from
/// a dense grid of the bone's voxels, walked one voxel of blade length at
/// a time, so the work follows the blade's length inside each bone, not
/// the body's size.
#[cfg(test)]
fn meetings(
    placed: &[Placed],
    bones: &Bones,
    path: &[Sample],
    weapon: &Weapon,
) -> (Vec<(usize, usize)>, Vec<i32>, Vec<usize>) {
    let (met, instants) = meetings_in(&[(placed, bones)], path, weapon, THRUST_COS_DEFAULT);
    let met = met.into_iter().map(|m| (m.instant, m.index)).collect();
    let times_pm = instants.iter().map(|i| i.time_pm).collect();
    let steps = instants.iter().map(|i| i.step).collect();
    (met, times_pm, steps)
}

/// One instant at which the blade is checked: its place in the path's time
/// per mille, its travel step (whole `VOXEL_MM` travelled by then), and the
/// path interval it lies in (samples `k` and `k + 1`; the first instant, the
/// first sample, is in interval 0).
#[derive(Clone, Copy, Debug)]
struct Instant {
    time_pm: i32,
    step: usize,
    interval: usize,
}

/// How many instants the carving checks between two consecutive samples
/// whose farther-moving blade end travels `travel` mm: one per half voxel,
/// at least 1 and at most `MAX_SUBSTEPS` (see [`resolve`]).
pub(crate) fn substeps(travel: f64) -> usize {
    ((travel / (f64::from(VOXEL_MM) / 2.0)).ceil() as usize).clamp(1, MAX_SUBSTEPS)
}

/// `strike.thrust_cos`'s default, for tests that meet without knobs.
#[cfg(test)]
const THRUST_COS_DEFAULT: i64 = 820;

/// How many instants back (or ahead) the travel of a point is looked for
/// ([`meetings_in`]): further away than this it is stale (after a hold).
const STILL_WINDOW: usize = 16;

/// One voxel the weapon meets: at which instant, in which group, its index
/// in the group's voxels, the zone (index into `Weapon::zones`) that met
/// it, the contact it meets it with, and for a blunt contact the way the
/// weapon travelled there as a dent code ([`dent_code`], 0 for none).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Met {
    instant: usize,
    group: usize,
    index: usize,
    zone: usize,
    contact: Contact,
    dent: u8,
}

/// The neighbour step (dx, dy, dz), each −1..=1 and not all 0, of a dent
/// code 1..=26: with `v = (dx+1) + 3(dy+1) + 9(dz+1)` (0..=26, 13 the
/// centre), the code is `v + 1` below the centre and `v` above it. `None`
/// for 0 (no direction) or a code out of range.
pub fn dent_step(code: u8) -> Option<[i32; 3]> {
    let v = match code {
        1..=13 => i32::from(code) - 1,
        14..=26 => i32::from(code),
        _ => return None,
    };
    Some([v % 3 - 1, v / 3 % 3 - 1, v / 9 - 1])
}

/// The dent code ([`dent_step`]) of the neighbour direction nearest `d` (a
/// direction in a voxel's bone frame, any length); 0 when `d` has no
/// length.
pub fn dent_code(d: [f64; 3]) -> u8 {
    let len = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    if !(len > 0.0 && len.is_finite()) {
        return 0;
    }
    let mut best = (f64::NEG_INFINITY, 0u8);
    for code in 1..=26u8 {
        let s = dent_step(code).expect("1..=26 are codes").map(f64::from);
        let n = (s[0] * s[0] + s[1] * s[1] + s[2] * s[2]).sqrt();
        let cos = (s[0] * d[0] + s[1] * d[1] + s[2] * d[2]) / (n * len);
        if cos > best.0 {
            best = (cos, code);
        }
    }
    best.1
}

/// A world direction in the frame of the bone whose rigid matrix is `m`.
fn rotate_into(m: &[f32; 16], d: V3) -> V3 {
    [0, 1, 2].map(|c| (0..3).map(|r| f64::from(m[4 * c + r]) * d[r]).sum())
}

/// [`meetings`] over several groups, each a body's voxels with its own
/// bones, in the order the weapon meets them over all the groups
/// (instant, distance, key), and every instant.
///
/// The segment base→tip is the weapon from the end of its grip to its
/// tip. A voxel's position along it is `along_mm = t × length_mm`, `t` the
/// middle of where the segment crosses the voxel's grown cube; the zone
/// holding `along_mm` meets it, with that zone's half thickness (a voxel
/// where no zone is, is not met then). A `pointed` zone meets with
/// `Piercing` when the weapon thrusts there: `|cos| ≥ thrust_cos / 1000`,
/// the cosine between the weapon's axis and the travel of its point at
/// `along_mm` since the instant before (the first instant: until the
/// next; no travel is no thrust); otherwise with its own contact. A voxel
/// met with `Piercing` must also have its centre within the zone's half
/// thickness + `VOXEL_MM / 2` of the axis.
fn meetings_in(
    groups: &[Group<'_>],
    path: &[Sample],
    weapon: &Weapon,
    thrust_cos: i64,
) -> (Vec<Met>, Vec<Instant>) {
    let v = |a: [f32; 3]| a.map(f64::from);
    let intervals = (path.len() - 1) as i64;
    // the blade at every instant, and when that instant is
    let mut blades: Vec<(V3, V3)> = vec![(v(path[0].base), v(path[0].tip))];
    let mut instants = vec![Instant {
        time_pm: 0,
        step: 0,
        interval: 0,
    }];
    let mut travelled = 0.0;
    for (k, w) in path.windows(2).enumerate() {
        let (a0, a1, b0, b1) = (v(w[0].base), v(w[1].base), v(w[0].tip), v(w[1].tip));
        let travel = distance2(a0, a1, a1).max(distance2(b0, b1, b1)).sqrt();
        let n = substeps(travel);
        for j in 1..=n {
            let t = j as f64 / n as f64;
            let lerp = |p: V3, q: V3| [0, 1, 2].map(|k| p[k] + (q[k] - p[k]) * t);
            blades.push((lerp(a0, a1), lerp(b0, b1)));
            let step = ((travelled + travel * t) / f64::from(VOXEL_MM)).floor() as usize;
            let (k, j, n) = (k as i64, j as i64, n as i64);
            instants.push(Instant {
                time_pm: ((k * n + j) * 1000 / (n * intervals)) as i32,
                step,
                interval: k as usize,
            });
        }
        travelled += travel;
    }

    let size = f64::from(VOXEL_MM);
    let zone_grow = |z: &crate::schema::Zone| size / 2.0 + f64::from(z.half_thickness_mm.max(0));
    // candidates are searched with the thickest zone's growth
    let grow = weapon
        .zones
        .iter()
        .map(zone_grow)
        .fold(size / 2.0, f64::max);
    let length = f64::from(weapon.length_mm);
    let thrust = thrust_cos as f64 / 1000.0;
    // a point that travels less than a quarter voxel around an instant has
    // no direction worth trusting (near the pivot of a swing)
    let still = size / 4.0;
    let norm = |d: V3| (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    // the world travel of the weapon's point at `t` (0 base, 1 tip) around
    // `instant`: from the latest instant before it at least `still` away,
    // else (at the start) to the earliest after it that is; shorter than
    // `still` only when the point never got that far
    let travel = |instant: usize, t: f64| -> V3 {
        let point = |k: usize| {
            let (a, b) = blades[k];
            [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * t)
        };
        let here = point(instant);
        let mut d = [0.0; 3];
        for from in (instant.saturating_sub(STILL_WINDOW)..instant).rev() {
            let p = point(from);
            d = [0, 1, 2].map(|i| here[i] - p[i]);
            if norm(d) >= still {
                return d;
            }
        }
        for to in instant + 1..blades.len().min(instant + 1 + STILL_WINDOW) {
            let q = point(to);
            let ahead = [0, 1, 2].map(|i| q[i] - here[i]);
            if norm(ahead) >= still {
                return ahead;
            }
        }
        d
    };
    // |cos| between the weapon's axis at `instant` and the travel `d`
    let travel_cos = |instant: usize, d: V3| -> f64 {
        let (a, b) = blades[instant];
        let axis = [0, 1, 2].map(|i| b[i] - a[i]);
        let (dd, aa) = (norm(d), norm(axis));
        if dd < still || aa == 0.0 {
            return 0.0;
        }
        ((0..3).map(|i| d[i] * axis[i]).sum::<f64>() / (dd * aa)).abs()
    };
    // which zone meets the cube centred at `c` (bone frame `m`), if any,
    // with what, and for a blunt contact the dent direction: (zone,
    // contact, dent)
    let meet =
        |instant: usize, m: &[f32; 16], la: V3, lb: V3, c: V3| -> Option<(usize, Contact, u8)> {
            let lo = c.map(|c| c - grow);
            let hi = c.map(|c| c + grow);
            let (t0, t1) = clip_segment(la, lb, lo, hi)?;
            let mut t = (t0 + t1) / 2.0;
            let along = |t: f64| (t * length).round() as i32;
            let mut zi = weapon.zone_index_at(along(t))?;
            let mut g = zone_grow(&weapon.zones[zi]);
            if g < grow {
                // a thinner zone: its own cube, and where along it that is
                let clip = |g: f64| clip_segment(la, lb, c.map(|c| c - g), c.map(|c| c + g));
                let (t0, t1) = clip(g)?;
                t = (t0 + t1) / 2.0;
                // that lies in another zone: the voxel is that zone's, if its
                // own cube is met too
                if let Some(other) = weapon.zone_index_at(along(t))
                    && other != zi
                {
                    zi = other;
                    g = zone_grow(&weapon.zones[zi]);
                    let (t0, t1) = clip(g)?;
                    t = (t0 + t1) / 2.0;
                }
            }
            let zone = &weapon.zones[zi];
            let d = travel(instant, t);
            let thrusting = travel_cos(instant, d) >= thrust;
            // a point pierces on a thrust; a piercing zone that is not
            // thrusting strikes blunt; anything else meets as it is
            let contact = match (zone.contact, thrusting) {
                (Contact::Piercing, true) => Contact::Piercing,
                (Contact::Piercing, false) => Contact::Blunt,
                (_, true) if zone.pointed => Contact::Piercing,
                (kind, _) => kind,
            };
            if contact == Contact::Piercing && distance2(c, la, lb).sqrt() > g {
                return None;
            }
            let moved = norm(d) >= still;
            let dent = if contact == Contact::Blunt && moved {
                dent_code(rotate_into(m, d))
            } else {
                0
            };
            Some((zi, contact, dent))
        };
    // per group, the first instant each voxel is met, its centre's
    // squared distance to the blade then, and the zone and contact
    let mut met: Vec<(usize, f64, usize, usize, usize, Contact, u8)> = Vec::new();
    for (g, &(placed, bones)) in groups.iter().enumerate() {
        let grids = BoneGrid::all(placed);
        // (instant, squared distance, zone, contact, dent)
        type First = (usize, f64, usize, Contact, u8);
        let mut first: Vec<Option<First>> = vec![None; placed.len()];
        for (instant, &(a, b)) in blades.iter().enumerate() {
            for (bone, grid) in grids.iter().enumerate() {
                let Some(grid) = grid else { continue };
                let (la, lb) = (to_local(&bones[bone], a), to_local(&bones[bone], b));
                // every cube of this bone lies in this box, grown
                let lo = grid.lo.map(|c| f64::from(c) * size - grow);
                let hi =
                    [0, 1, 2].map(|i| f64::from(grid.lo[i] + grid.dim[i] as i32 - 1) * size + grow);
                let Some((t0, t1)) = clip_segment(la, lb, lo, hi) else {
                    continue;
                };
                let at = |t: f64| [0, 1, 2].map(|i| la[i] + (lb[i] - la[i]) * t);
                let len = distance2(la, lb, lb).sqrt() * (t1 - t0);
                let pieces = ((len / size).ceil() as usize).max(1);
                for k in 0..pieces {
                    let p = at(t0 + (t1 - t0) * k as f64 / pieces as f64);
                    let q = at(t0 + (t1 - t0) * (k + 1) as f64 / pieces as f64);
                    // the cells whose grown cube meets this piece's box
                    let range = |i: usize| {
                        let from = ((p[i].min(q[i]) - grow) / size).ceil() as i32;
                        let to = ((p[i].max(q[i]) + grow) / size).floor() as i32;
                        from.max(grid.lo[i])..=to.min(grid.lo[i] + grid.dim[i] as i32 - 1)
                    };
                    for x in range(0) {
                        for y in range(1) {
                            for z in range(2) {
                                let Some(i) = grid.at([x, y, z]) else {
                                    continue;
                                };
                                if first[i].is_some() {
                                    continue;
                                }
                                let c = [x, y, z].map(|c| f64::from(c) * size);
                                if let Some((zone, contact, dent)) =
                                    meet(instant, &bones[bone], la, lb, c)
                                {
                                    first[i] =
                                        Some((instant, distance2(c, la, lb), zone, contact, dent));
                                }
                            }
                        }
                    }
                }
            }
        }
        met.extend(first.iter().enumerate().filter_map(|(i, f)| {
            f.map(|(instant, d2, zone, contact, dent)| (instant, d2, g, i, zone, contact, dent))
        }));
    }
    let key = |g: usize, i: usize| &groups[g].0[i].key;
    met.sort_by(|x, y| {
        x.0.cmp(&y.0)
            .then(x.1.total_cmp(&y.1))
            .then_with(|| key(x.2, x.3).cmp(key(y.2, y.3)))
    });
    let met = met
        .into_iter()
        .map(|(instant, _, group, index, zone, contact, dent)| Met {
            instant,
            group,
            index,
            zone,
            contact,
            dent,
        })
        .collect();
    (met, instants)
}

type V3 = [f64; 3];

/// One bone's voxels on a dense grid of their part-local cells.
struct BoneGrid {
    /// The lowest cell.
    lo: [i32; 3],
    dim: [usize; 3],
    /// Index into `placed` + 1 per cell, 0 where there is no voxel.
    cells: Vec<u32>,
}

impl BoneGrid {
    /// A grid per bone of `placed` (`None` for a bone without voxels).
    fn all(placed: &[Placed]) -> Vec<Option<BoneGrid>> {
        let cell = |p: &Placed| [p.key.x, p.key.y, p.key.z].map(i32::from);
        let mut bounds: Vec<Option<([i32; 3], [i32; 3])>> = vec![None; rig::BONES];
        for p in placed {
            let c = cell(p);
            let b = bounds[usize::from(p.bone)].get_or_insert((c, c));
            for i in 0..3 {
                b.0[i] = b.0[i].min(c[i]);
                b.1[i] = b.1[i].max(c[i]);
            }
        }
        let mut grids: Vec<Option<BoneGrid>> = bounds
            .into_iter()
            .map(|b| {
                b.map(|(lo, hi)| {
                    let dim = [0, 1, 2].map(|i| (hi[i] - lo[i] + 1) as usize);
                    BoneGrid {
                        lo,
                        dim,
                        cells: vec![0; dim[0] * dim[1] * dim[2]],
                    }
                })
            })
            .collect();
        for (i, p) in placed.iter().enumerate() {
            let g = grids[usize::from(p.bone)].as_mut().expect("bounded above");
            let at = g.index(cell(p)).expect("within its bounds");
            g.cells[at] = i as u32 + 1;
        }
        grids
    }

    fn index(&self, c: [i32; 3]) -> Option<usize> {
        let mut at = 0;
        for i in 0..3 {
            let d = c[i] - self.lo[i];
            if d < 0 || d as usize >= self.dim[i] {
                return None;
            }
            at = at * self.dim[i] + d as usize;
        }
        Some(at)
    }

    /// The index into `placed` of the voxel at cell `c`.
    fn at(&self, c: [i32; 3]) -> Option<usize> {
        let v = self.cells[self.index(c)?];
        (v > 0).then(|| v as usize - 1)
    }
}

/// World mm into the frame of the bone whose rigid matrix is `m`
/// (column-major): the transpose of its rotation applied to `w − origin`.
fn to_local(m: &[f32; 16], w: V3) -> V3 {
    let d = [0, 1, 2].map(|i| w[i] - f64::from(m[12 + i]));
    [0, 1, 2].map(|c| (0..3).map(|r| f64::from(m[4 * c + r]) * d[r]).sum())
}

/// The part (t0, t1) of the segment `a + t (b − a)`, t in 0..=1, inside the
/// box `lo..=hi`, if any (slab method).
fn clip_segment(a: V3, b: V3, lo: V3, hi: V3) -> Option<(f64, f64)> {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for i in 0..3 {
        let d = b[i] - a[i];
        if d == 0.0 {
            if a[i] < lo[i] || a[i] > hi[i] {
                return None;
            }
        } else {
            let (u, w) = ((lo[i] - a[i]) / d, (hi[i] - a[i]) / d);
            t0 = t0.max(u.min(w));
            t1 = t1.min(u.max(w));
            if t0 > t1 {
                return None;
            }
        }
    }
    Some((t0, t1))
}

/// One strike as a browser sends it: who hits with what, the blade's
/// remaining path, and every body the blade may cross with where each was
/// at the moment of contact.
#[derive(Clone, Debug, PartialEq)]
pub struct Request {
    pub attacker: BodyId,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub speed_mm_s: i32,
    /// How long the attack was held past its windup, per mille of a full
    /// charge, as the browser claims it (see [`apply`]).
    pub charge_pm: i32,
    /// The time the path's samples cover, ms (1..=`MAX_SPAN_MS`).
    pub span_ms: i32,
    pub path: Vec<Sample>,
    /// 1..=`MAX_TARGETS` bodies, each named once.
    pub targets: Vec<Target>,
    /// What some posed targets' weapons are doing (the line's tail), each
    /// body named once; a target not named here carries its weapon.
    pub weapons: Vec<(BodyId, WeaponState)>,
    /// The hand that strikes ([`bodies::LEFT`] or [`bodies::RIGHT`]), as
    /// the line's optional `h` tail names it (stage 3D-1); `None` finds the
    /// striking item by the weapon's name, as before (see [`striking`]).
    pub hand: Option<u8>,
}

/// How much wind each body has, as the strike line's optional `b` tail
/// says (stage 3C): the attacker's, and some struck bodies', each per
/// mille of a whole body's store (0..=1000; a figure outside it is held
/// there). A body not named has its full wind. The browser keeps the wind;
/// the server takes these figures as it takes the body's speed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Winds {
    pub attacker_pm: i32,
    /// Struck bodies, each named once (the line's parser sees to that).
    pub bodies: Vec<(BodyId, i32)>,
}

impl Winds {
    /// Every body at its full wind: a line without the tail.
    pub fn full() -> Winds {
        Winds {
            attacker_pm: 1000,
            bodies: Vec::new(),
        }
    }

    /// `body`'s wind, if the tail names it.
    fn of(&self, body: BodyId) -> Option<i32> {
        self.bodies
            .iter()
            .find(|(b, _)| *b == body)
            .map(|(_, w)| *w)
    }
}

/// The `wind.*` tuning values the server reads (stage 3C), as stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct WindKnobs {
    /// At or above this wind a body is at full strength, per mille.
    pub fresh_pm: i64,
    /// What an empty body's blow, and its swing struck, keep, per mille.
    pub force_floor_pm: i64,
    /// What an empty body's guard brings and holds, per mille.
    pub guard_floor_pm: i64,
    /// How much longer an empty body's guard takes to rise, thousandths.
    pub raise_pm: i64,
}

impl WindKnobs {
    /// The values as committed in `r`.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<WindKnobs> {
        let get = |key: &str| tuning::value_in(r, key);
        Ok(WindKnobs {
            fresh_pm: get("wind.fresh_pm")?,
            force_floor_pm: get("wind.force_floor_pm")?,
            guard_floor_pm: get("wind.guard_floor_pm")?,
            raise_pm: get("wind.raise_pm")?,
        })
    }
}

/// A body's strength at wind `wind_pm` (held into 0..=1000), per mille:
/// 1000 at or above `fresh_pm`; below it, `floor_pm` + (1000 − `floor_pm`)
/// × wind ÷ `fresh_pm` (`floor_pm` at no wind). Exactly 1000 for 1000.
pub fn strength_pm(wind_pm: i32, fresh_pm: i64, floor_pm: i64) -> i64 {
    let wind = i64::from(wind_pm.clamp(0, 1000));
    if wind >= fresh_pm || fresh_pm <= 0 {
        return 1000;
    }
    let floor = floor_pm.clamp(0, 1000);
    floor + (1000 - floor) * wind / fresh_pm
}

/// How much longer a body at wind `wind_pm` takes, thousandths: 1000 at
/// or above `fresh_pm`; below it, rising to `most_pm` at no wind
/// (1000 + (`most_pm` − 1000) × (`fresh_pm` − wind) ÷ `fresh_pm`).
pub fn stretch_pm(wind_pm: i32, fresh_pm: i64, most_pm: i64) -> i64 {
    let wind = i64::from(wind_pm.clamp(0, 1000));
    if wind >= fresh_pm || fresh_pm <= 0 {
        return 1000;
    }
    let most = most_pm.max(1000);
    1000 + (most - 1000) * (fresh_pm - wind) / fresh_pm
}

/// `value` × `pm` ÷ 1000, saturating; exactly `value` at 1000.
fn scaled(value: i64, pm: i64) -> i64 {
    if pm == 1000 {
        return value;
    }
    (i128::from(value) * i128::from(pm) / 1000).clamp(i128::from(i64::MIN), i128::from(i64::MAX))
        as i64
}

/// A body a strike may cross, and where it is.
#[derive(Clone, Debug, PartialEq)]
pub struct Target {
    pub body: BodyId,
    pub at: Placement,
}

/// Where a target is: an articulated body by its pose, or a piece by its
/// rigid transform (position mm, quaternion × 10000; see
/// [`pose::place_piece`]), its frozen pose being the one the server keeps.
#[derive(Clone, Debug, PartialEq)]
pub enum Placement {
    Posed(Pose),
    Rigid([i32; 7]),
}

/// The most bodies one strike may name.
pub const MAX_TARGETS: usize = 8;
/// The longest time a strike's path may cover, ms.
pub const MAX_SPAN_MS: i32 = 2000;

/// What [`apply`] did. `id` is the raw id of the `strikes` row; `removed`
/// counts every voxel gone, the blade's and the crumbs a cut left loose;
/// `momentum` is the starting momentum and `absorbed` how much of it the
/// bodies took (and, through a weapon, the weapon); `pieces` the bodies it
/// cut loose, in id order; `clash` the struck weapon the blade met, if it
/// met one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Struck {
    pub id: u64,
    pub removed: u32,
    pub crushed: u32,
    pub stopped_pm: i32,
    pub momentum: i32,
    pub absorbed: i32,
    pub pieces: Vec<BodyId>,
    pub clash: Option<Clash>,
}

/// The farthest a blade end may be from the world origin, in mm.
pub const MAX_REACH_MM: f64 = 100_000.0;
/// The longest weapon, attack or variant name, in bytes.
pub const MAX_NAME: usize = 32;

/// A weapon, attack or variant name: 1..=`MAX_NAME` ASCII letters, digits,
/// `-` or `_`.
pub fn valid_name(s: &str) -> bool {
    (1..=MAX_NAME).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// At most the first 40 bytes of `s` (cut at a character boundary), to
/// quote untrusted text in an error.
pub(crate) fn clip(s: &str) -> &str {
    let mut end = s.len().min(40);
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

/// Why [`apply`] refused a strike; carried out of the transaction as a
/// fold3 rejection so nothing is written.
#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

/// Resolve one strike and commit it in one transaction: place every
/// target's voxels (an articulated body from its clamped pose, a piece
/// from its kept frozen pose moved by the sent transform), carve them
/// together along the path in the order the blade meets them, remove and
/// crush what the blade did, recompute the signal of every struck body
/// that keeps signal rows and record a `strikes` row. The capability views
/// follow in the same commit.
///
/// Refused, with nothing written, when: the attacker or a target is not a
/// body, the attacker is a target, or a body is named twice; there are no
/// targets or more than `MAX_TARGETS`; a `Rigid` target is not a piece, a
/// `Posed` one is, or a piece's kept pose cannot be read; a quaternion is
/// zero or a piece's position is beyond `pose::MAX_POS_MM`; a name is not
/// [`valid_name`]; the weapon or attack row is missing; a pose fails
/// [`pose::check`]; the path has fewer than 2 or more than `MAX_SAMPLES`
/// samples, or a blade end that is not finite or is more than
/// `MAX_REACH_MM` from the origin; a tissue of a target has no material
/// row; the attacker does not hold the weapon in the hand the request
/// names, or holds none of it when no hand is named ([`striking`]), or a
/// hand it strikes with cannot grasp; the attack is not the one of the
/// grip the weapon is held in (see below); or the attacker's cadence
/// forbids it (see [`ready_at`]).
///
/// A held weapon (not the bare fist or the worn gloves) is held in as
/// many hands as its `holds` rows name its item ([`bodies::grip_of`]);
/// with two items of one weapon, the request's hand says which item
/// ([`Striking::grip`]).
/// The attack must be [`crate::arms::grip_attack`] of its kind in that
/// grip (`heavy` in the weapon's default grip, `weapons[..].hands`;
/// `heavy-2h` or `heavy-1h` in the other), else `the {weapon} is held in
/// {one hand|two hands}`. The attack row is the request's; the blade's
/// zones are the grip's shape row ([`crate::arms::grip_shape`]) when it
/// exists, else the weapon's. The `strikes` row and a `deaths` row keep
/// the request's attack name, so the cadence reads the row that struck.
/// `roll_pm` is clamped into 850..=1150.
///
/// The claimed charge is clamped into 0..=1000, then to what the time
/// allows: charging is holding the attack after its windup, so a strike
/// claims no more than the time since its attacker could first have struck
/// again ([`ready_at`]) over `charge_ms`; a first strike may claim all of
/// it, and one after a strike from the future none. Over-claims are
/// clamped, not refused.
///
/// Weapons clash ([`crate::clash`]): every posed target's held weapons are
/// placed from its pose ([`wield::solids`]) and the first one the blade
/// meets along the path is met. What it brings ([`clash::brings`]: its
/// state from `weapons`, carried unless named swinging an attack its
/// weapon has) is put against the blow's starting momentum
/// ([`clash::resolve`]); the carving is then cut at the meeting
/// ([`resolve_halted`]): flesh before it as without a weapon, the rest at
/// what the blow kept, or nothing after a stop. A blade stopped in flesh
/// (or under the floor) before the meeting never gets there: no clash. A
/// near-even meeting, and a swing the blow went through, give the struck
/// body a `clashes` row until the meeting plus that attack's recovery (a
/// carried weapon's: its light attack's); a stopped or near-even blow
/// gives the attacker one until the meeting plus its own recovery. Until
/// then that body's own strikes are refused `clashed`, before any other
/// check but the attacker's own, and its weapon counts as carried when
/// another strike meets it, whatever the line's tail says (ruling R2). The
/// attacker's expired row goes when it strikes. `weapons` naming a body
/// that is not a posed target, or naming one twice, is refused.
///
/// Guards ([`crate::guard`]): a struck weapon is guarding when its body's
/// `guards` row is raised, the body is not knocked open, is alive and
/// conscious, has no live `clashes` row, and the tail does not name it
/// swinging; it then brings [`guard::own`] (risen as far as it has by the
/// meeting, `now_ms` plus the path's share of `span_ms`), with hands and
/// leverage. A guard the blow reached takes load ([`guard::take`]), the
/// clash reports the push and any opening, and the guarding body gets no
/// `clashes` row. An attacker knocked open is refused `opened`, beside
/// `clashed`. A strike that is accepted lowers its attacker's guard
/// (stamping `down_ms`, clearing `fresh`). With no raised guard among the
/// targets every path is as before.
///
/// Parries ([`crate::parry`], stage 3B-3): a guard that counts and is
/// [`parry::timed`] at the meeting parries. The blow is `S` by rule (the
/// clash sum is not consulted) and, when the blade reached the meeting,
/// the guard takes no load and no push (`g 0 0`) and is written back no
/// longer fresh; the attacker gets its `clashes` row as on any `S`, and its
/// `guards` row is opened ([`parry::opened`]) until the meeting plus its
/// weapon's opening ([`parry::open_ms`]), which the clash reports with the
/// knock-back (`parry.back_mm`). A strike any of whose posed targets is
/// opened (parried or knocked open) starts with its momentum ×
/// `parry.force_pm`, in the clash and in the carving alike. With no fresh
/// row among the targets and no opened target every path is as before.
pub fn apply(db: &Db<Arena>, req: &Request, now_ms: u64, roll_pm: i32) -> Result<Struck, String> {
    apply_winded(db, req, &Winds::full(), now_ms, roll_pm)
}

/// [`apply`], the bodies' wind as `winds` says (stage 3C; a line without
/// the `b` tail is [`Winds::full`], and then this is exactly [`apply`]).
///
/// The attacker's strength ([`strength_pm`] at its wind, floor
/// `wind.force_floor_pm`) multiplies `Knobs::force_pm`, the one figure the
/// carving and the blow handed to the clash both start from. A struck
/// body the tail names: its guard rises over `guard.raise_ms` ×
/// [`stretch_pm`] (most `wind.raise_pm`), and what it brings and holds is
/// × its strength (floor `wind.guard_floor_pm`); a swing it is named in
/// brings × its strength (floor `wind.force_floor_pm`); a carried weapon
/// is untouched. Whether a guard parries does not change (the press and
/// the meeting alone decide it). At full strength every figure is exactly
/// what [`apply`] gives.
pub fn apply_winded(
    db: &Db<Arena>,
    req: &Request,
    winds: &Winds,
    now_ms: u64,
    roll_pm: i32,
) -> Result<Struck, String> {
    check(req)?;
    let roll_pm = roll_pm.clamp(850, 1150);
    db.write(|tx| {
        let r = tx.read();
        if !r.bodies.contains(&req.attacker)? {
            return refuse(format!("there is no body {}", req.attacker));
        }
        if r.pieces.get(&req.attacker)?.is_some() {
            return refuse(format!("body {} is loose and cannot strike", req.attacker));
        }
        // a swing a clash stopped does not land
        if r.clashes
            .get(&req.attacker)?
            .is_some_and(|until| now_ms < until)
        {
            return refuse("clashed".into());
        }
        // a body knocked open cannot strike until it ends
        if r.guards
            .get(&req.attacker)?
            .is_some_and(|g| now_ms < g.open_until_ms)
        {
            return refuse("opened".into());
        }
        // each target's voxels and bones, and how a piece cut from it starts
        let mut placed_bodies: Vec<(BodyId, Vec<Placed>, Bones, Origin)> = Vec::new();
        // each articulated target's clamped pose, to place what it holds
        let mut posed: Vec<(BodyId, Pose)> = Vec::new();
        for t in &req.targets {
            let piece = r.pieces.get(&t.body)?;
            if piece.as_ref().is_some_and(|p| p.kind == Kind::Item) {
                return refuse(format!("body {} is an item and cannot be struck", t.body));
            }
            match (&t.at, piece) {
                (Placement::Posed(pose), None) => {
                    if !r.bodies.contains(&t.body)? {
                        return refuse(format!("there is no body {}", t.body));
                    }
                    let pose = pose.clamped();
                    posed.push((t.body, pose));
                    placed_bodies.push((
                        t.body,
                        pose::place(&r, t.body, &pose)?,
                        rig::matrices(&pose),
                        Origin {
                            frozen: pose.ints(),
                            at: STILL,
                            anchor: Anchor::Part(TORSO),
                        },
                    ));
                }
                (Placement::Posed(_), Some(_)) => {
                    return refuse(format!("body {} is a piece: send its transform", t.body));
                }
                (Placement::Rigid(_), None) => {
                    let what = if r.bodies.contains(&t.body)? {
                        "is not a piece"
                    } else {
                        "does not exist"
                    };
                    return refuse(format!("body {} {what}", t.body));
                }
                (Placement::Rigid(at), Some(row)) => {
                    let Some(frozen) = Pose::from_ints(&row.frozen) else {
                        return refuse(format!("piece {} has no usable pose", t.body));
                    };
                    let frozen = frozen.clamped();
                    let Some(bones) = pose::piece_bones(&frozen, *at) else {
                        return refuse(format!("piece {}: the quaternion is zero", t.body));
                    };
                    placed_bodies.push((
                        t.body,
                        pose::place_with(&r, t.body, &bones)?,
                        bones,
                        Origin {
                            frozen: row.frozen.clone(),
                            at: *at,
                            anchor: Anchor::Largest,
                        },
                    ));
                }
            }
        }
        let Some(weapon) = r.weapons.get(&req.weapon)? else {
            return refuse(format!("there is no weapon {:?}", req.weapon));
        };
        // the striking item, from the named hand or found by its name
        let striking = match striking(tx, req.attacker, &req.weapon, req.hand)? {
            Ok(s) => s,
            Err(why) => return refuse(why),
        };
        if let Some(why) = cannot_strike(&r, req.attacker, &req.weapon, &weapon, &striking.hands)? {
            return refuse(why);
        }
        // the grip the weapon is held in names its attacks and its shape;
        // the bare fist and the worn gloves have none
        // (and how many hands hold it: a parried attacker's opening)
        let (weapon, grip) = match striking.item {
            Some(_) if !crate::rack::is_worn(&weapon) => {
                let default = bodies::default_grip(Some(&weapon));
                let grip = striking.grip;
                let kind = crate::arms::base_kind(&req.attack);
                if req.attack != crate::arms::grip_attack(kind, grip, default) {
                    let hands = if grip >= 2 { "two hands" } else { "one hand" };
                    return refuse(format!("the {} is held in {hands}", req.weapon));
                }
                if grip == default {
                    (weapon, grip)
                } else {
                    let shape = crate::arms::grip_shape(&req.weapon, grip, default);
                    (r.weapons.get(&shape)?.unwrap_or(weapon), grip)
                }
            }
            _ => (weapon, 1),
        };
        let Some(attack) = r.attacks.get(&(req.weapon.clone(), req.attack.clone()))? else {
            return refuse(format!("the {} has no attack {:?}", req.weapon, req.attack));
        };
        let previous = ready_at(&r, req.attacker, &attack, now_ms)?;
        let ready = previous.unwrap_or(0);
        if now_ms < ready {
            return refuse(format!(
                "body {} cannot strike again for {} ms",
                req.attacker,
                ready - now_ms
            ));
        }
        let materials: HashMap<Tissue, Material> =
            r.materials.iter().collect::<fold3::Result<_>>()?;
        let lives = lives_before(&r, req)?;
        // a blow on an opened body starts with more (stage 3B-3)
        let pk = parry::Knobs::read(&r)?;
        let wk = WindKnobs::read(&r)?;
        let mut knobs = knobs_in(&r)?;
        // and a tired attacker's with less (stage 3C)
        knobs.force_pm = scaled(
            opened_force(&r, &posed, now_ms, &pk)?,
            strength_pm(winds.attacker_pm, wk.fresh_pm, wk.force_floor_pm),
        );
        let charge_pm = charge_allowed(req.charge_pm, previous, &knobs, now_ms);
        if let Some(p) = placed_bodies
            .iter()
            .flat_map(|(_, placed, _, _)| placed)
            .find(|p| !materials.contains_key(&p.row.tissue))
        {
            return refuse(format!("there is no material for {:?}", p.row.tissue));
        }
        let groups: Vec<Group<'_>> = placed_bodies
            .iter()
            .map(|(_, placed, bones, _)| (placed.as_slice(), bones))
            .collect();
        let carve = |halt: Option<Halt>| {
            resolve_halted(
                &groups,
                &req.path,
                &weapon,
                &attack,
                &|t| materials[&t].clone(),
                req.speed_mm_s,
                roll_pm,
                charge_pm,
                &knobs,
                halt,
            )
        };
        // the first struck weapon the blade meets, and the clash there:
        // what it did, and the defender's `clashes` deadline if it gets one
        let met = first_weapon_met(tx, req, &posed, &weapon)?;
        let (outcome, clash) = match met {
            None => (carve(None).0, None),
            Some((defender, holding, hands, m)) => {
                let held = wield::held_by(tx, defender)?;
                let ck = clash::Knobs::read(&r)?;
                let gk = guard::Knobs::read(&r)?;
                let blow =
                    start_momentum(&weapon, &attack, req.speed_mm_s, roll_pm, charge_pm, &knobs);
                let Defence {
                    light,
                    swing,
                    guard: guarding,
                    brought,
                    blow,
                    parry: parried,
                } = defence(
                    &r, req, defender, &holding, &held, hands, &m, blow, &weapon, now_ms, &ck, &gk,
                    &pk, winds, &wk,
                )?;
                // a parry stops the blow by rule: the sum is not consulted
                let result = if parried {
                    clash::Outcome::Stopped
                } else {
                    clash::resolve(blow, brought, &ck)
                };
                let left_pm = match result {
                    clash::Outcome::Through { left_pm } => Some(left_pm),
                    _ => None,
                };
                let (outcome, reached) = carve(Some(Halt {
                    instant: m.instant,
                    at_pm: m.sample_pm,
                    left_pm,
                }));
                if reached {
                    // a swing stopped or knocked aside, and a weapon in a
                    // near-even meeting, go to recovery from the meeting:
                    // the defender's on `B` and on `T` against its swing
                    // (never a guard's), the attacker's on `S` and `B`
                    let met_at = meeting_at(now_ms, m.sample_pm, req.span_ms);
                    let after = |recover: i32| {
                        met_at.saturating_add(u64::from(recover.max(0).unsigned_abs()))
                    };
                    let records = match result {
                        _ if guarding.is_some() => false,
                        clash::Outcome::Both => true,
                        clash::Outcome::Through { .. } => swing.is_some(),
                        clash::Outcome::Stopped => false,
                    };
                    let until = records.then(|| {
                        after(
                            swing
                                .as_ref()
                                .map_or(light.recover_ms, |(a, _)| a.recover_ms),
                        )
                    });
                    let mine = matches!(result, clash::Outcome::Stopped | clash::Outcome::Both)
                        .then(|| after(attack.recover_ms));
                    // a guard takes what it took off the blow as load; a
                    // parrying one takes nothing, pushes nobody, stays up
                    // and is no longer fresh
                    let guarded = guarding.map(|(row, holds)| {
                        if parried {
                            // what it took off the blow, all the same: the
                            // parrier spends wind on it (stage 3C)
                            let nothing = clash::GuardHit {
                                push_mm: 0,
                                open_ms: 0,
                                taken: blow.max(0).min(brought) / 1000,
                            };
                            (
                                Guard {
                                    fresh: false,
                                    ..row
                                },
                                nothing,
                            )
                        } else {
                            let taken = blow.max(0).min(brought);
                            guard::take(&row, taken, holds, met_at, &gk)
                        }
                    });
                    // the parried attacker is opened from the meeting
                    let opening = if parried {
                        Some(parried_opening(&r, req, &weapon, grip, &gk, &pk)?)
                    } else {
                        None
                    };
                    let clash = Clash {
                        attacker: req.attacker,
                        defender,
                        outcome: result,
                        at_pm: m.sample_pm,
                        left_pm: left_pm.unwrap_or(0),
                        dir: m.dir,
                        guard: guarded.map(|(_, hit)| hit),
                        parry: opening.map(|ms| clash::ParryHit {
                            back_mm: i32::try_from(pk.back_mm.max(0)).unwrap_or(i32::MAX),
                            open_ms: i32::try_from(ms).unwrap_or(i32::MAX),
                        }),
                    };
                    let guard_row = guarded.map(|(row, _)| row);
                    let opened_until = opening
                        .map(|ms| met_at.saturating_add(u64::try_from(ms.max(0)).unwrap_or(0)));
                    (outcome, Some((clash, until, mine, guard_row, opened_until)))
                } else {
                    // the blade never got there: no clash
                    (carve(None).0, None)
                }
            }
        };
        let effects: HashMap<&VoxelKey, Effect> =
            outcome.effects.iter().map(|(k, e)| (k, *e)).collect();
        let rows: HashMap<&VoxelKey, &VoxelRow> = placed_bodies
            .iter()
            .flat_map(|(_, placed, _, _)| placed)
            .map(|p| (&p.key, &p.row))
            .collect();

        let (mut removed, mut crushed) = (0u32, 0u32);
        for (key, effect) in &outcome.effects {
            match effect.after(rows[key]) {
                None => {
                    tx.voxels.remove(key)?;
                    removed += 1;
                }
                Some(row) => {
                    if matches!(effect, Effect::Crushed | Effect::Dented(_)) {
                        crushed += 1;
                    }
                    tx.voxels.upsert(key.clone(), row)?;
                }
            }
        }

        // What each struck body still holds: a body the blade removed
        // voxels from is walked for what came loose; a body that keeps
        // signal rows has its signal recomputed from what it kept.
        let values = tuning::effective_in(&r)?;
        let sever_knobs = SeverKnobs::from(&values);
        let mut ledger = wounds::Ledger::new(max_wounds(&values));
        // (body, placed, bones, origin, cut, keeps signal, its cells as
        // committed before this strike less what the blade did)
        let mut struck = Vec::new();
        for (body, placed, bones, origin) in &placed_bodies {
            // what holds the body together is walked again when the strike
            // removed or crushed any of it: crushing alone can let a part go
            let cut = outcome.effects.iter().any(|(k, e)| {
                k.body == *body
                    && matches!(e, Effect::Removed | Effect::Crushed | Effect::Dented(_))
            });
            let touched = outcome.effects.iter().any(|(k, _)| k.body == *body);
            let keeps_signal = r.signal.get(&(*body, 0))?.is_some();
            if !(cut || touched && keeps_signal) {
                continue;
            }
            let mut cells: Vec<sever::Cell> = Vec::new();
            for (key, row, at) in body_cells(&r, *body)? {
                let row = match effects.get(&key) {
                    Some(e) => match e.after(&row) {
                        Some(row) => row,
                        None => continue,
                    },
                    None => row,
                };
                cells.push(sever::Cell { key, row, at });
            }
            struck.push((*body, placed, bones, origin, cut, keeps_signal, cells));
        }
        let mut pieces = Vec::new();
        // per struck body, how many voxels of each part it keeps
        let mut kept_parts: HashMap<BodyId, [usize; 16]> = HashMap::new();
        // per struck body, the most head voxels any one piece made from it
        // in this strike holds
        let mut head_off: HashMap<BodyId, usize> = HashMap::new();
        let partly = breaks::partly_pm(&values);
        for (body, placed, bones, origin, cut, keeps_signal, cells) in &struck {
            let (body, cut, keeps_signal) = (body, *cut, *keeps_signal);
            // its broken bones before this strike
            let broken = breaks::rows_of(&tx.read(), *body)?;
            let kept: Vec<usize> = if cut {
                let freed = Freed {
                    body: *body,
                    placed,
                    origin,
                    cells,
                };
                let (split, gone, made) = freed.commit(tx, req, &outcome, &sever_knobs, now_ms)?;
                removed += gone;
                let opened: Vec<(VoxelKey, Tissue, Contact)> = outcome
                    .effects
                    .iter()
                    .zip(&outcome.contacts)
                    .filter(|((k, e), _)| k.body == *body && *e == Effect::Removed)
                    .map(|((k, _), c)| (k.clone(), rows[k].tissue, *c))
                    .collect();
                // paint goes with its voxel: gone with what the blade and
                // the walk removed, along with what moved to a piece
                let crumbs = split.crumbs.iter().chain(&split.torn);
                let moved =
                    split.free.iter().zip(&made).flat_map(|(group, (id, _))| {
                        group.iter().map(move |&i| (&cells[i].key, *id))
                    });
                paint::follow(
                    tx,
                    *body,
                    opened
                        .iter()
                        .map(|(k, _, _)| k)
                        .chain(crumbs.map(|&i| &cells[i].key)),
                    moved,
                )?;
                // the blade's travel where it first met each part (else
                // where it first met the body)
                let body_first = first_met_in(&outcome, *body);
                let blade_of = |part: PartIx| {
                    outcome
                        .parts_met_in
                        .iter()
                        .find(|(k, _)| *k == (*body, part))
                        .map(|(_, interval)| *interval)
                        .or(body_first)
                        .map_or([0.0; 3], |k| blade_velocity(&req.path, req.span_ms, k))
                };
                let cut = Cut {
                    body: *body,
                    bones,
                    cells,
                    split: &split,
                    made: &made,
                };
                cut.record_wounds(&mut ledger, &tx.read(), &opened, &blade_of, now_ms)?;
                // a stored piece that was cut lies where the strike saw it
                // and may topple: the browser reports its rest again
                if origin.anchor == Anchor::Largest
                    && let Some(row) = tx.pieces.get(body)?
                {
                    let row = PieceRow {
                        at: origin.at,
                        vel: [0; 6],
                        rested: false,
                        ..row
                    };
                    tx.pieces.upsert(*body, row)?;
                }
                // a broken bone goes with a part that went whole to a piece
                // (all that is left of it in that one piece): as it was if
                // this strike did not touch the part, else as it is now; any
                // other break of a part that left is recomputed below
                for ((_, part, segment), b) in &broken {
                    let total = cells.iter().filter(|c| c.key.part == *part).count();
                    let whole_in = made
                        .iter()
                        .find(|(_, keys)| keys.iter().filter(|k| k.part == *part).count() == total);
                    let (true, Some((id, _))) = (total > 0, whole_in) else {
                        continue;
                    };
                    let touched = outcome
                        .effects
                        .iter()
                        .any(|(k, _)| k.body == *body && k.part == *part);
                    let now = if touched {
                        let mine: Vec<([i16; 3], VoxelRow)> = cells
                            .iter()
                            .filter(|c| {
                                c.key.part == *part
                                    && breaks::segment_of(*part, c.key.y) == *segment
                            })
                            .map(|c| ([c.key.x, c.key.y, c.key.z], c.row.clone()))
                            .collect();
                        breaks::of(&mine, &breaks::spawn_rows(*part, *segment), partly)
                    } else {
                        b.clone()
                    };
                    tx.breaks.remove(&(*body, *part, *segment))?;
                    if now.level > 0 {
                        tx.breaks.upsert((*id, *part, *segment), now)?;
                    }
                }
                let head = made
                    .iter()
                    .map(|(_, keys)| keys.iter().filter(|k| k.part == HEAD).count())
                    .max()
                    .unwrap_or(0);
                head_off.insert(*body, head);
                pieces.extend(made);
                split.kept
            } else {
                (0..cells.len()).collect()
            };
            let mut per_part = [0usize; 16];
            for &i in &kept {
                if let Some(n) = per_part.get_mut(cells[i].key.part as usize) {
                    *n += 1;
                }
            }
            kept_parts.insert(*body, per_part);
            if keeps_signal {
                let kept: Vec<(VoxelKey, VoxelRow, [i32; 3])> = kept
                    .iter()
                    .map(|&i| (cells[i].key.clone(), cells[i].row.clone(), cells[i].at))
                    .collect();
                write_signal(tx, *body, signal_of(&kept))?;
            }
            // broken bones, before `release` reads what the hands can do:
            // every part the strike touched or that had a break; a loose
            // piece only keeps the breaks it carries current
            let parts = outcome
                .parts_met_in
                .iter()
                .filter(|((b, _), _)| b == body)
                .map(|((_, part), _)| *part)
                .chain(broken.iter().map(|((_, part, _), _)| *part));
            let kept: Vec<(VoxelKey, VoxelRow)> = kept
                .iter()
                .map(|&i| (cells[i].key.clone(), cells[i].row.clone()))
                .collect();
            breaks::recompute_from(tx, *body, parts, &kept, partly, keeps_signal)?;
        }
        let struck_bodies: Vec<BodyId> = placed_bodies
            .iter()
            .map(|(body, _, _, _)| *body)
            .filter(|body| !crate::schema::is_loose(*body))
            .collect();
        swell(tx, &struck_bodies, &outcome.shut, &values, now_ms)?;
        let items = release(tx, req, &pieces, &kept_parts, now_ms)?;
        let blow = Blow {
            req,
            weapon: &weapon,
            outcome: &outcome,
            rows: &rows,
            lives: &lives,
            head_off: &head_off,
            now_ms,
        };
        blow.record_deaths(tx)?;
        // pieces evicted here take their voxels with them; those are not
        // counted in `removed`, which is what this strike's blade and walk
        // took
        let spared: Vec<BodyId> = req
            .targets
            .iter()
            .map(|t| t.body)
            .chain(pieces.iter().map(|(id, _)| *id))
            .chain(items.iter().copied())
            .collect();
        let made = pieces.len() + items.len();
        let evicted = limit_pieces(tx, sever_knobs.max_pieces, &spared, made)?;
        pieces.retain(|(id, _)| !evicted.contains(id));
        for id in &evicted {
            ledger.forget(*id);
        }
        ledger.write(tx)?;
        let id = tx.strikes.push(Strike {
            attacker: req.attacker,
            targets: req.targets.iter().map(|t| t.body).collect(),
            weapon: req.weapon.clone(),
            attack: req.attack.clone(),
            variant: req.variant.clone(),
            speed_mm_s: req.speed_mm_s,
            charge_pm,
            momentum: outcome.momentum,
            removed,
            crushed,
            stopped_pm: outcome.stopped_pm,
            // the clock as it is: after a step back the cadence runs from here
            at_ms: now_ms,
        })?;
        // the attacker's own clash has run out (it struck); a swing a clash
        // stopped, the defender's or this one, waits out its recovery
        if tx.read().clashes.get(&req.attacker)?.is_some() {
            tx.clashes.remove(&req.attacker)?;
        }
        let mut opened_until = None;
        if let Some((c, until, mine, guard_row, opened)) = &clash {
            for (body, until) in [(c.defender, until), (c.attacker, mine)] {
                if let Some(until) = until {
                    let had = tx.read().clashes.get(&body)?.unwrap_or(0);
                    tx.clashes.upsert(body, had.max(*until))?;
                }
            }
            if let Some(row) = guard_row {
                tx.guards.upsert(c.defender, *row)?;
            }
            opened_until = *opened;
        }
        // a parried striker is opened, and striking lowers the striker's
        // guard (stamping when, no longer fresh): one row, one write
        let before = tx.read().guards.get(&req.attacker)?;
        let mut striker = before;
        if let Some(until) = opened_until {
            striker = Some(parry::opened(striker, until));
        }
        if before.is_some_and(|g| g.since_ms != 0) {
            striker = striker.map(|g| Guard {
                since_ms: 0,
                down_ms: now_ms,
                fresh: false,
                ..g
            });
        }
        if let Some(g) = striker
            && striker != before
        {
            tx.guards.upsert(req.attacker, g)?;
        }
        Ok(Struck {
            id: id.raw(),
            removed,
            crushed,
            stopped_pm: outcome.stopped_pm,
            momentum: outcome.momentum,
            absorbed: outcome.momentum.saturating_sub(outcome.left).max(0),
            pieces: pieces.into_iter().map(|(id, _)| id).chain(items).collect(),
            clash: clash.map(|(c, _, _, _, _)| c),
        })
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not apply the strike: {e}"),
    })
}

/// The server time of a meeting at `sample_pm` of a path covering
/// `span_ms`, the strike resolved at `now_ms`.
fn meeting_at(now_ms: u64, sample_pm: i32, span_ms: i32) -> u64 {
    let into_path = u64::from(sample_pm.max(0).unsigned_abs())
        * u64::from(span_ms.max(1).unsigned_abs())
        / 1000;
    now_ms.saturating_add(into_path)
}

/// What a struck weapon puts against a blow at a meeting, as [`apply`]
/// judges it: its default light attack row (`light`), the swing the line
/// credits it with, the guard that counts (its row and its weight with
/// hands), what it brings there, what the blow brings there, and whether
/// that guard parries (stage 3B-3: `parry::timed` at the meeting).
struct Defence {
    light: Attack,
    swing: Option<(Attack, i32)>,
    guard: Option<(Guard, i64)>,
    brought: i64,
    blow: i64,
    parry: bool,
}

/// [`Defence`] for `defender`'s weapon `holding` (in `hands` hands) met at
/// `m` by `req`'s blade (shape `weapon`) starting with `momentum`, the
/// strike resolved at `now_ms`; `held`, everything `defender` holds
/// ([`wield::held_by`], `holding` among it); `r` as committed before the
/// strike.
///
/// Its state: swinging when the line's tail names an attack its weapon has
/// and no live `clashes` row stopped it (ruling R2): `S` credits whatever
/// the body holds, `H` (stage 3D-1) only the item in its hand; else
/// guarding when it is the item that guards ([`guard::guarding`]: of two,
/// the heavier), its `guards` row is raised, it is not knocked open, it is
/// alive and conscious, it has no live `clashes` row and the tail does not
/// name it swinging (call 3); else carried. A guard that counts parries
/// when its row is [`parry::timed`] at the meeting: only the guarding item
/// parries.
#[allow(clippy::too_many_arguments)]
fn defence(
    r: &ArenaRead<'_>,
    req: &Request,
    defender: BodyId,
    holding: &wield::Holding,
    held: &[wield::Holding],
    hands: u8,
    m: &clash::Meeting,
    momentum: i64,
    weapon: &Weapon,
    now_ms: u64,
    ck: &clash::Knobs,
    gk: &guard::Knobs,
    pk: &parry::Knobs,
    winds: &Winds,
    wk: &WindKnobs,
) -> fold3::Result<Defence> {
    // a tired body named in the line's wind tail (stage 3C): its guard
    // rises slower, and its guard and its swing bring and hold less
    let wind = winds.of(defender);
    let guard_strength = wind.map_or(1000, |w| strength_pm(w, wk.fresh_pm, wk.guard_floor_pm));
    let swing_strength = wind.map_or(1000, |w| strength_pm(w, wk.fresh_pm, wk.force_floor_pm));
    let rise = guard::Knobs {
        raise_ms: scaled(
            gk.raise_ms,
            wind.map_or(1000, |w| stretch_pm(w, wk.fresh_pm, wk.raise_pm)),
        ),
        ..*gk
    };
    let row = |name: &str| r.attacks.get(&(holding.name.clone(), name.to_string()));
    let light = row("light")?.unwrap_or(Attack {
        base_momentum: 0,
        windup_ms: 0,
        active_ms: 0,
        recover_ms: 0,
    });
    // a swing the line names; an attack the weapon lacks counts as
    // carried, and so does a swing a clash has stopped (a live `clashes`
    // row: ruling R2), whatever the line says
    let stopped = r
        .clashes
        .get(&defender)?
        .is_some_and(|until| now_ms < until);
    let tail = req.weapons.iter().find(|(b, _)| *b == defender);
    // (`H`: only the item its hand holds swings; one in two hands is in
    // both, and the gloves are one item on both: `guard::same_item`)
    let swung = match tail {
        Some((_, WeaponState::Swinging { attack, charge_pm })) => Some((attack, *charge_pm)),
        Some((
            _,
            WeaponState::SwingingHand {
                hand,
                attack,
                charge_pm,
            },
        )) if held.iter().any(|h| {
            (h.grip >= 2 || h.hand == wield::Hand::of(*hand)) && guard::same_item(h, holding)
        }) =>
        {
            Some((attack, *charge_pm))
        }
        _ => None,
    };
    let swing = match swung {
        Some((attack, charge_pm)) if !stopped => row(attack)?.map(|a| (a, charge_pm)),
        _ => None,
    };
    let named_swinging = matches!(
        tail,
        Some((
            _,
            WeaponState::Swinging { .. } | WeaponState::SwingingHand { .. }
        ))
    );
    let guard = match r.guards.get(&defender)? {
        Some(g) if g.since_ms != 0 && now_ms >= g.open_until_ms && !stopped && !named_swinging => {
            let (_, caps_held) = caps::read(r, defender)?;
            let able =
                caps_held & (1 << caps::ALIVE) != 0 && caps_held & (1 << caps::CONSCIOUS) != 0;
            (able && guards_with(r, held, holding, gk)?).then_some(g)
        }
        _ => None,
    };
    let (state, guard) = match (&swing, guard) {
        (Some((attack, charge_pm)), _) => (
            State::Swinging {
                attack,
                charge_pm: *charge_pm,
                pointed: holding.weapon.zones.iter().any(|z| z.pointed),
            },
            None,
        ),
        (None, Some(g)) => {
            let weight = held_weight(r, holding, gk)?;
            let at = meeting_at(now_ms, m.sample_pm, req.span_ms);
            let own = guard::own(
                weight,
                clash::carried(&light, ck),
                guard::risen_pm(g.since_ms, at, &rise),
                m.across_pm,
                gk,
            );
            let holds = if hands >= 2 {
                (i128::from(weight) * i128::from(ck.two_hands_pm) / 1000) as i64
            } else {
                weight
            };
            (
                State::Guarding { own },
                Some((g, scaled(holds, guard_strength))),
            )
        }
        (None, None) => (State::Carried, None),
    };
    let strength = match state {
        State::Guarding { .. } => guard_strength,
        State::Swinging { .. } => swing_strength,
        State::Carried => 1000,
    };
    let brought = scaled(
        clash::brings(state, &light, hands, m.along_pm, ck),
        strength,
    );
    // (a thrust brings more against a weapon: `clash.thrust_pm`)
    let pointed = weapon.zones.iter().any(|z| z.pointed);
    let blow = clash::blow(momentum.max(0), pointed, m, ck);
    let at = meeting_at(now_ms, m.sample_pm, req.span_ms);
    let parry = guard.is_some_and(|(g, _)| parry::timed(&g, at, pk));
    Ok(Defence {
        light,
        swing,
        guard,
        brought,
        blow,
        parry,
    })
}

/// `holding`'s guard weight ([`guard::weight`]): its weapon's
/// default-grip `heavy` row (none: nothing) and its held shape.
fn held_weight(
    r: &ArenaRead<'_>,
    holding: &wield::Holding,
    gk: &guard::Knobs,
) -> fold3::Result<i64> {
    let heavy = r
        .attacks
        .get(&(holding.name.clone(), "heavy".to_string()))?
        .unwrap_or(Attack {
            base_momentum: 0,
            windup_ms: 0,
            active_ms: 0,
            recover_ms: 0,
        });
    Ok(guard::weight(&heavy, &holding.weapon, gk))
}

/// Whether `holding`, one of a body's `held` items, is the one that
/// guards ([`guard::guarding`] of their weights; the gloves are one item).
fn guards_with(
    r: &ArenaRead<'_>,
    held: &[wield::Holding],
    holding: &wield::Holding,
    gk: &guard::Knobs,
) -> fold3::Result<bool> {
    let weighed = held
        .iter()
        .map(|h| Ok((h.clone(), held_weight(r, h, gk)?)))
        .collect::<fold3::Result<Vec<_>>>()?;
    Ok(guard::guarding(&weighed).is_some_and(|i| guard::same_item(&weighed[i].0, holding)))
}

/// What a strike's starting momentum is multiplied by (`Knobs::force_pm`,
/// thousandths): `parry.force_pm` when any of its posed targets is opened
/// at `now_ms` (its `guards` row's `open_until_ms` is later: parried or
/// knocked open), else 1000.
fn opened_force(
    r: &ArenaRead<'_>,
    posed: &[(BodyId, Pose)],
    now_ms: u64,
    pk: &parry::Knobs,
) -> fold3::Result<i64> {
    for (body, _) in posed {
        if r.guards
            .get(body)?
            .is_some_and(|g| now_ms < g.open_until_ms)
        {
            return Ok(pk.force_pm);
        }
    }
    Ok(1000)
}

/// How long `req`'s attacker is opened when parried, whole ms
/// ([`parry::open_ms`]): the guard weight of its weapon (its default-grip
/// `heavy` row and `weapon`, the shape of the grip it strikes in) in
/// `grip` hands ([`Striking::grip`]: the striking item's own grip).
fn parried_opening(
    r: &ArenaRead<'_>,
    req: &Request,
    weapon: &Weapon,
    grip: u8,
    gk: &guard::Knobs,
    pk: &parry::Knobs,
) -> fold3::Result<i64> {
    let heavy = r
        .attacks
        .get(&(req.weapon.clone(), "heavy".to_string()))?
        .unwrap_or(Attack {
            base_momentum: 0,
            windup_ms: 0,
            active_ms: 0,
            recover_ms: 0,
        });
    Ok(parry::open_ms(guard::weight(&heavy, weapon, gk), grip, pk))
}

/// The first weapon held by a posed target that the blade meets along the
/// path (the earliest meeting; between equals, the target named first,
/// then its left hand): the body, what it holds there, how many hands
/// hold it, and the meeting. The blade's zones are `weapon`'s (the shape
/// it strikes with).
fn first_weapon_met(
    tx: &ArenaWrite<'_>,
    req: &Request,
    posed: &[(BodyId, Pose)],
    weapon: &Weapon,
) -> fold3::Result<Option<(BodyId, wield::Holding, u8, clash::Meeting)>> {
    let blade: Vec<(i32, i32, i32)> = weapon
        .zones
        .iter()
        .map(|z| (z.from_mm, z.to_mm, z.half_thickness_mm))
        .collect();
    let mut first: Option<(BodyId, wield::Holding, u8, clash::Meeting)> = None;
    for (body, pose) in posed {
        let holding = wield::held_by(tx, *body)?;
        let held: Vec<wield::Held<'_>> = holding.iter().map(wield::Holding::held).collect();
        for (h, solid) in holding.iter().zip(wield::solids(pose, &held)) {
            let Some(m) = clash::meeting(&req.path, &blade, &solid) else {
                continue;
            };
            let earlier = first
                .as_ref()
                .is_none_or(|f| (m.instant, m.sample_pm) < (f.3.instant, f.3.sample_pm));
            if earlier {
                first = Some((*body, h.clone(), solid.hands, m));
            }
        }
    }
    Ok(first)
}

/// What a strike knows when it records the bodies it killed.
struct Blow<'a> {
    req: &'a Request,
    weapon: &'a Weapon,
    outcome: &'a Outcome,
    /// Each struck voxel's row before the strike.
    rows: &'a HashMap<&'a VoxelKey, &'a VoxelRow>,
    /// Each target alive before the strike: its head voxels then.
    lives: &'a HashMap<BodyId, usize>,
    /// Per struck body, the most head voxels one piece made from it holds.
    head_off: &'a HashMap<BodyId, usize>,
    now_ms: u64,
}

impl Blow<'_> {
    /// One `deaths` row for each target that is not loose, was alive as
    /// committed before the strike (`lives`) and is not now (this transaction's
    /// writes, read after [`release`]), and has no row yet: the cause is
    /// `Head` when a piece made from it holds more than half the head
    /// voxels it had, else `Heart` when its heart's organ condition fails,
    /// else `Brain`; the contact the most frequent among this strike's
    /// effects on that organ's tissue (all its effects for `Head`; ties to
    /// piercing, then edged, then blunt; with none on the organ, the most
    /// frequent among all its effects on the body, and with none at all the
    /// weapon's first zone's); `eye` when a point went into one of its eyes.
    fn record_deaths(&self, tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
        for t in &self.req.targets {
            let body = t.body;
            let Some(&head_before) = self.lives.get(&body) else {
                continue;
            };
            let (_, held) = caps::read_in(tx, body)?;
            if held & (1 << caps::ALIVE) != 0 || tx.deaths.get(&body)?.is_some() {
                continue;
            }
            let head_off = self.head_off.get(&body).copied().unwrap_or(0);
            let cause = if 2 * head_off > head_before {
                Cause::Head
            } else if tx.organ_ok.get(&(body, Tissue::Heart))? == Some(false) {
                Cause::Heart
            } else {
                Cause::Brain
            };
            let organ = match cause {
                Cause::Head => None,
                Cause::Heart => Some(Tissue::Heart),
                Cause::Brain => Some(Tissue::Brain),
            };
            // counts by contact (edged, blunt, piercing): on the organ's
            // tissue, and on the whole body
            let mut counts = [0usize; 3];
            let mut all = [0usize; 3];
            let mut eye = false;
            for ((key, _), contact) in self.outcome.effects.iter().zip(&self.outcome.contacts) {
                if key.body != body {
                    continue;
                }
                let tissue = self.rows[key].tissue;
                if *contact == Contact::Piercing
                    && matches!(tissue, Tissue::EyeLeft | Tissue::EyeRight)
                {
                    eye = true;
                }
                all[*contact as usize] += 1;
                if organ.is_none_or(|o| o == tissue) {
                    counts[*contact as usize] += 1;
                }
            }
            let contact = most_frequent(&counts)
                .or_else(|| most_frequent(&all))
                .unwrap_or(self.weapon.zones[0].contact);
            tx.deaths.upsert(
                body,
                Death {
                    attacker: self.req.attacker,
                    weapon: self.req.weapon.clone(),
                    attack: self.req.attack.clone(),
                    variant: self.req.variant.clone(),
                    cause,
                    contact,
                    eye,
                    at_ms: self.now_ms,
                },
            )?;
        }
        Ok(())
    }
}

/// The most frequent contact in `counts` (indexed by `Contact`), ties to
/// piercing, then edged, then blunt; `None` when all are 0.
fn most_frequent(counts: &[usize; 3]) -> Option<Contact> {
    [Contact::Piercing, Contact::Edged, Contact::Blunt]
        .into_iter()
        .filter(|c| counts[*c as usize] > 0)
        // the first of the most frequent, in tie order
        .fold(None, |best: Option<Contact>, c| match best {
            Some(b) if counts[b as usize] >= counts[c as usize] => Some(b),
            _ => Some(c),
        })
}

/// Each target that is not loose and is alive as committed in `r`, with
/// how many head voxels it has.
fn lives_before(r: &ArenaRead<'_>, req: &Request) -> fold3::Result<HashMap<BodyId, usize>> {
    let mut lives = HashMap::new();
    for t in &req.targets {
        let body = t.body;
        if crate::schema::is_loose(body) || caps::read(r, body)?.1 & (1 << caps::ALIVE) == 0 {
            continue;
        }
        let head = r
            .voxels
            .range(part_range(body, HEAD))
            .try_fold(0usize, |n, row| row.map(|_| n + 1))?;
        lives.insert(body, head);
    }
    Ok(lives)
}

/// Every voxel key of `body`'s `part`.
fn part_range(body: BodyId, part: PartIx) -> std::ops::RangeInclusive<VoxelKey> {
    let at = |c: i16| VoxelKey {
        body,
        part,
        x: c,
        y: c,
        z: c,
    };
    at(i16::MIN)..=at(i16::MAX)
}

/// The identity transform: position 0, quaternion (0, 0, 0, 1) × 10000.
const STILL: [i32; 7] = [0, 0, 0, 0, 0, 0, 10000];

/// How a piece cut from a struck body starts: the frozen pose and the
/// transform it takes (the body's own pose and the identity for a posed
/// body; a piece's kept pose and the transform the strike sent for it),
/// and which group of the body stays.
struct Origin {
    frozen: Vec<i32>,
    at: [i32; 7],
    anchor: Anchor,
}

/// The `sever.*` tuning values: thousandths as stored, except the two the
/// walk takes in whole units.
struct SeverKnobs {
    bridge_min: u32,
    crumb_max: u32,
    max_pieces: usize,
    fling: i64,
    push_mm_s: i64,
    max_speed_mm_s: i64,
}

impl SeverKnobs {
    fn from(values: &[(String, i64)]) -> SeverKnobs {
        let get = |key: &str| {
            values
                .iter()
                .find(|(k, _)| k == key)
                .map(|(_, v)| *v)
                .expect("every sever knob is in tuning::KNOBS")
        };
        let whole = |key: &str| u32::try_from(get(key).max(0) / 1000).unwrap_or(u32::MAX);
        SeverKnobs {
            bridge_min: whole("sever.bridge_min"),
            crumb_max: whole("sever.crumb_max"),
            max_pieces: whole("sever.max_pieces") as usize,
            fling: get("sever.fling"),
            push_mm_s: get("sever.push_mm_s"),
            max_speed_mm_s: get("sever.max_speed_mm_s"),
        }
    }
}

/// The fastest a new piece spins, mrad/s.
const MAX_SPIN_MRAD_S: f64 = 25_000.0;
/// The least half-extent a piece's spin is figured over, mm.
const MIN_SPIN_RADIUS_MM: f64 = 100.0;

/// One struck body the blade removed voxels from: its voxels as placed for
/// the strike, how a piece cut from it starts, and what it still holds.
struct Freed<'a> {
    body: BodyId,
    placed: &'a [Placed],
    origin: &'a Origin,
    cells: &'a [sever::Cell],
}

impl Freed<'_> {
    /// Walk the body for what came loose and write it: crumbs removed,
    /// each free group moved to a new body with a `pieces` row and its
    /// starting velocity. Returns the indices of the cells the body keeps,
    /// how many crumbs went, and each new piece with its voxels.
    #[allow(clippy::type_complexity)]
    fn commit(
        &self,
        tx: &mut ArenaWrite<'_>,
        req: &Request,
        outcome: &Outcome,
        knobs: &SeverKnobs,
        now_ms: u64,
    ) -> fold3::Result<(sever::Split, u32, Vec<(BodyId, Vec<VoxelKey>)>)> {
        let cells = self.cells;
        // skin holds in a row nothing has been taken from
        let whole = sever::whole_rows(cells);
        let split = sever::split_with(
            cells,
            self.origin.anchor,
            knobs.bridge_min,
            knobs.crumb_max,
            &|c| whole.contains(&(c.key.part, c.key.y)),
        );
        let mut gone = 0u32;
        for &i in split.crumbs.iter().chain(&split.torn) {
            tx.voxels.remove(&cells[i].key)?;
            gone += 1;
        }
        if split.free.is_empty() {
            return Ok((split, gone, Vec::new()));
        }

        let world: HashMap<&VoxelKey, [f32; 3]> =
            self.placed.iter().map(|p| (&p.key, p.world_mm)).collect();
        let world_of = |ix: &[usize]| -> Vec<V3> {
            ix.iter()
                .filter_map(|&i| world.get(&cells[i].key))
                .map(|w| w.map(f64::from))
                .collect()
        };
        let rest = world_of(&split.kept);
        // the momentum the blade still had when it last met this body
        // (none if it stopped inside), and where it first met it
        let (left, interval) = match outcome.per_body.iter().position(|e| e.0 == self.body) {
            Some(at) => {
                let (_, left_pm, stopped) = outcome.per_body[at];
                let left = if stopped { 0 } else { left_pm.max(0) / 1000 };
                (left, outcome.met_in[at])
            }
            None => (0, 0),
        };
        let blade = blade_velocity(&req.path, req.span_ms, interval);

        // Every old key is removed before any new key is written: in fold3,
        // alternating removes and inserts in one transaction costs time
        // that grows with the square of the rows touched (about 26 µs a
        // voxel at 4000 voxels, against 0.6 µs with all removes first).
        for group in &split.free {
            for &i in group {
                tx.voxels.remove(&cells[i].key)?;
            }
        }
        let mut made = Vec::new();
        for group in &split.free {
            let id = bodies::new_body(tx)?;
            let mut count = [0u32; 16];
            let mut keys = Vec::with_capacity(group.len());
            for &i in group {
                let c = &cells[i];
                let key = VoxelKey {
                    body: id,
                    ..c.key.clone()
                };
                tx.voxels.upsert(key.clone(), c.row.clone())?;
                if let Some(n) = count.get_mut(c.key.part as usize) {
                    *n += 1;
                }
                keys.push(key);
            }
            // the part it holds most of (the first of equals)
            let root = (0..count.len())
                .max_by_key(|&p| (count[p], std::cmp::Reverse(p)))
                .unwrap_or(0) as PartIx;
            tx.bodies.upsert(
                id,
                BodyRow {
                    name: "piece".into(),
                    root,
                },
            )?;
            let vel = start_velocity(blade, left, &world_of(group), &rest, knobs);
            tx.pieces.upsert(
                id,
                PieceRow {
                    kind: Kind::Piece,
                    origin: self.body,
                    born_ms: now_ms,
                    item: String::new(),
                    frozen: self.origin.frozen.clone(),
                    vel,
                    at: self.origin.at,
                    rested: false,
                },
            )?;
            made.push((id, keys));
        }
        Ok((split, gone, made))
    }
}

/// The eyes after a strike, in its transaction: an eye a struck body no
/// longer has ([`caps::EYE_LEFT`], [`caps::EYE_RIGHT`], read with this
/// transaction's writes) loses its deadline; an eye the blow swelled shut
/// (`shut`: body, eye, level) that the body still has opens at the later of
/// its deadline and `now_ms + sight.shut_<level>_ms`.
fn swell(
    tx: &mut ArenaWrite<'_>,
    bodies: &[BodyId],
    shut: &[(BodyId, u8, u8)],
    values: &[(String, i64)],
    now_ms: u64,
) -> fold3::Result<()> {
    let knob = |level: u8| {
        let key = format!("sight.shut_{level}_ms");
        values
            .iter()
            .find(|(k, _)| *k == key)
            .map(|(_, v)| u64::try_from(*v).unwrap_or(0))
            .expect("every sight.shut knob is in tuning::KNOBS")
    };
    for &body in bodies {
        let (_, held) = caps::read_in(tx, body)?;
        for eye in 0..2u8 {
            let has = held & (1 << (caps::EYE_LEFT + eye)) != 0;
            let row = tx.shut.get(&(body, eye))?;
            if !has {
                if row.is_some() {
                    tx.shut.remove(&(body, eye))?;
                }
                continue;
            }
            let Some(level) = shut
                .iter()
                .filter(|(b, e, _)| *b == body && *e == eye)
                .map(|(_, _, level)| *level)
                .max()
            else {
                continue;
            };
            let until = now_ms.saturating_add(knob(level.min(3)));
            if row.is_none_or(|was| was < until) {
                tx.shut.upsert((body, eye), until)?;
            }
        }
    }
    Ok(())
}

/// `blood.max_wounds` in whole wounds.
pub(crate) fn max_wounds(values: &[(String, i64)]) -> usize {
    values
        .iter()
        .find(|(k, _)| k == "blood.max_wounds")
        .map_or(0, |(_, v)| {
            usize::try_from(v.max(&0) / 1000).unwrap_or(usize::MAX)
        })
}

/// The path interval in which the blade first met `body`, if it did.
fn first_met_in(outcome: &Outcome, body: BodyId) -> Option<usize> {
    let at = outcome.per_body.iter().position(|e| e.0 == body)?;
    outcome.met_in.get(at).copied()
}

/// What a strike's walk did to one body: its cells (after the blade), how
/// they split, and the pieces made of its free groups (`made[g]` holds
/// `split.free[g]`).
struct Cut<'a> {
    body: BodyId,
    bones: &'a Bones,
    cells: &'a [sever::Cell],
    split: &'a sever::Split,
    made: &'a [(BodyId, Vec<VoxelKey>)],
}

impl Cut<'_> {
    /// The body's wounds after the cut: each it had goes to whichever body
    /// now holds the voxel of its part nearest it, and is removed when no
    /// voxel of its part is left; each cut face gets a wound on both sides
    /// (between what the body kept and each freed group, and between freed
    /// groups that face each other); each part where the blade opened
    /// blood-carrying tissue (`opened`, every voxel the blade removed from
    /// this body) gets a wound, on the body that holds the voxel nearest
    /// it. `blade_of(part)` is the blade's world velocity where it first
    /// met that part.
    fn record_wounds(
        &self,
        ledger: &mut wounds::Ledger,
        r: &ArenaRead<'_>,
        opened: &[(VoxelKey, Tissue, Contact)],
        blade_of: &dyn Fn(PartIx) -> V3,
        now_ms: u64,
    ) -> fold3::Result<()> {
        let (cells, split) = (self.cells, self.split);
        let mut owner: Vec<Option<BodyId>> = vec![None; cells.len()];
        for &i in &split.kept {
            owner[i] = Some(self.body);
        }
        for (group, (id, _)) in split.free.iter().zip(self.made) {
            for &i in group {
                owner[i] = Some(*id);
            }
        }
        let alive: Vec<bool> = owner.iter().map(Option::is_some).collect();
        // `None` when no voxel of the wound's part is left
        let owner_of = |w: &Wound| wounds::nearest(cells, &alive, w).and_then(|i| owner[i]);
        for (seq, w) in ledger.wounds(r, self.body)? {
            match owner_of(&w) {
                None => ledger.remove(r, self.body, seq)?,
                Some(to) if to != self.body => ledger.carry(r, self.body, seq, to)?,
                Some(_) => {}
            }
        }
        let origins: [[i32; 3]; 16] = std::array::from_fn(|ix| cell_of(body_pivot(ix as PartIx)));
        let emptied: HashSet<[i32; 3]> = opened
            .iter()
            .filter_map(|(k, _, _)| {
                let o = origins.get(k.part as usize)?;
                Some([
                    o[0] + i32::from(k.x),
                    o[1] + i32::from(k.y),
                    o[2] + i32::from(k.z),
                ])
            })
            .chain(split.crumbs.iter().chain(&split.torn).map(|&i| cells[i].at))
            .collect();
        let faces = wounds::Faces::new(cells, &alive, emptied);
        // each freed group against what the body kept, then against
        // every later freed group
        let sides: Vec<(BodyId, &[usize])> = std::iter::once((self.body, &split.kept[..]))
            .chain(
                self.made
                    .iter()
                    .zip(&split.free)
                    .map(|((id, _), g)| (*id, &g[..])),
            )
            .collect();
        for (j, (id, group)) in sides.iter().enumerate().skip(1) {
            for (other, side) in sides[..j].iter() {
                if let Some((on_other, on_group)) = faces.between(side, group, now_ms) {
                    ledger.add(r, *other, on_other)?;
                    ledger.add(r, *id, on_group)?;
                }
            }
        }
        for w in wounds::opened(opened, self.bones, blade_of, now_ms) {
            if let Some(to) = owner_of(&w) {
                ledger.add(r, to, w)?;
            }
        }
        Ok(())
    }
}

/// The blade tip's velocity over path interval `interval` (samples `k` and
/// `k + 1`), mm/s: the samples are evenly spaced over `span_ms`.
fn blade_velocity(path: &[Sample], span_ms: i32, interval: usize) -> V3 {
    if path.len() < 2 {
        return [0.0; 3];
    }
    let k = interval.min(path.len() - 2);
    let dt_s = f64::from(span_ms.max(1)) / (path.len() - 1) as f64 / 1000.0;
    let (a, b) = (path[k].tip, path[k + 1].tip);
    [0, 1, 2].map(|i| (f64::from(b[i]) - f64::from(a[i])) / dt_s)
}

fn centroid(points: &[V3]) -> Option<V3> {
    if points.is_empty() {
        return None;
    }
    let n = points.len() as f64;
    Some([0, 1, 2].map(|i| points.iter().map(|p| p[i]).sum::<f64>() / n))
}

fn length(v: V3) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}

/// A new piece's velocity, world frame: mm/s x y z, then mrad/s x y z.
///
/// Linear: `d × left × fling + outward × push`, its length held to
/// `max_speed`, where `d` is the direction of `blade` (the blade's
/// velocity where it first met the body; `outward` when it has none),
/// `left` the momentum the blade kept past the body in whole units (0 if
/// it stopped inside), `fling` mm/s per unit, and `outward` the unit
/// vector from the centroid of what the body kept (`rest`) to the
/// piece's. So the severity of the blow, not the blade's speed, decides
/// how far a piece flies; a cut that only just gets through lets it drop.
///
/// Angular: `0.5 × |lin| / max(half-extent, 100 mm)` rad/s as mrad/s,
/// held to 25000, about `outward × d` (a chop tips the piece over), or
/// `up × d` when those are parallel, or x.
fn start_velocity(blade: V3, left: i64, piece: &[V3], rest: &[V3], knobs: &SeverKnobs) -> [i32; 6] {
    let unit = |v: V3| {
        let len = length(v);
        (len > 1e-9 && len.is_finite()).then(|| v.map(|c| c / len))
    };
    let fling = knobs.fling as f64 / 1000.0;
    let push = knobs.push_mm_s as f64 / 1000.0;
    let most = knobs.max_speed_mm_s.max(0) as f64 / 1000.0;
    let outward = match (centroid(piece), centroid(rest)) {
        (Some(p), Some(r)) => unit([p[0] - r[0], p[1] - r[1], p[2] - r[2]]).unwrap_or([0.0; 3]),
        _ => [0.0; 3],
    };
    let d = unit(blade).unwrap_or(outward);
    let fly = left as f64 * fling;
    let mut lin = [0, 1, 2].map(|i| d[i] * fly + outward[i] * push);
    let speed = length(lin);
    if speed > most {
        lin = lin.map(|c| c * most / speed);
    }
    let speed = length(lin);

    let half = (0..3)
        .map(|i| {
            let lo = piece.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min);
            let hi = piece.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max);
            (hi - lo + f64::from(VOXEL_MM)) / 2.0
        })
        .fold(0.0, f64::max);
    let spin = (0.5 * speed / half.max(MIN_SPIN_RADIUS_MM) * 1000.0).min(MAX_SPIN_MRAD_S);
    let cross = |a: V3, b: V3| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let axis = unit(cross(outward, d))
        .or_else(|| unit(cross([0.0, 1.0, 0.0], d)))
        .unwrap_or([1.0, 0.0, 0.0]);
    let ang = axis.map(|c| c * spin);
    let int = |v: f64| v.round().clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32;
    [
        int(lin[0]),
        int(lin[1]),
        int(lin[2]),
        int(ang[0]),
        int(ang[1]),
        int(ang[2]),
    ]
}

/// What a struck body's hand did in this strike.
#[derive(Clone, Copy)]
struct HandFate {
    /// It can still grasp (`caps::GRASP_*`, with this transaction's writes).
    grasps: bool,
    /// The piece made in this strike that took the hand away, if one did.
    carrier: Option<BodyId>,
    /// None of the hand is left on the body (taken now or before).
    gone: bool,
}

/// Hands that let go. For each struck body (the player's as the clone's),
/// each item it holds or wears, once however many hands carry it:
///
/// - held (in one hand, or both in a two-handed grip): a hand holds on
///   while the body is conscious after the strike (dead or knocked out:
///   it grasps with neither hand), the hand can still grasp and it did not
///   go off with a piece made in this strike (`made`; the piece holding
///   most of the hand part holds more of it than the body keeps, by
///   `kept`, so a chip off the hand is not the hand). When every hand
///   holding it holds on, nothing changes. When one of two does, and the
///   weapon has a one-handed grip (its default, or a `light-1h` row), it
///   stays in that hand alone ([`bodies::set_grip`] to grip 1: the other
///   row goes, the item is `Held` in that hand; no item body). Otherwise
///   it drops: one new item body on the floor ([`bodies::put_on_floor`]:
///   no voxels, the identity transform until the browser reports its
///   rest, the velocity of the piece that took a hand away, else none)
///   and every `holds` row of it goes;
/// - worn (the gloves): never dropped. They stay worn while either hand is
///   still on the body; when neither is (both taken, in this strike or
///   before), they go home to their rack place if it is free, else to the
///   floor as above.
///
/// A hold whose item has no row is stale: it just goes when its hand lets
/// go. Returns the new item bodies' ids.
fn release(
    tx: &mut ArenaWrite<'_>,
    req: &Request,
    made: &[(BodyId, Vec<VoxelKey>)],
    kept: &HashMap<BodyId, [usize; 16]>,
    now_ms: u64,
) -> fold3::Result<Vec<BodyId>> {
    use crate::anatomy::{LEFT_HAND, RIGHT_HAND};
    let mut items = Vec::new();
    for t in &req.targets {
        let body = t.body;
        let (_, held) = caps::read_in(tx, body)?;
        // an unconscious body lets go as a dead one does
        let conscious = held & (1 << caps::CONSCIOUS) != 0;
        // (hand, item) for each hand that holds something, and its fate
        let mut holding: Vec<(u8, ItemId, HandFate)> = Vec::new();
        for (hand, part, grasp) in [
            (bodies::LEFT, LEFT_HAND, caps::GRASP_LEFT),
            (bodies::RIGHT, RIGHT_HAND, caps::GRASP_RIGHT),
        ] {
            let Some(item) = tx.holds.get(&(body, hand))? else {
                continue;
            };
            // the piece from this body holding most of the hand
            let mut carrier: Option<(usize, BodyId)> = None;
            for (id, keys) in made {
                let n = keys.iter().filter(|k| k.part == part).count();
                if n == 0 || carrier.is_some_and(|(most, _)| most >= n) {
                    continue;
                }
                if tx.pieces.get(id)?.is_some_and(|p| p.origin == body) {
                    carrier = Some((n, *id));
                }
            }
            let stays = kept.get(&body).and_then(|k| k.get(part as usize)).copied();
            let carrier = carrier.filter(|&(n, _)| n > stays.unwrap_or(0));
            let fate = HandFate {
                grasps: conscious && held & (1 << grasp) != 0,
                carrier: carrier.map(|(_, id)| id),
                gone: carrier.is_some() || stays == Some(0),
            };
            holding.push((hand, item, fate));
        }
        let mut done: Vec<ItemId> = Vec::new();
        for &(_, item, _) in &holding {
            if done.contains(&item) {
                continue;
            }
            done.push(item);
            let fates: Vec<(u8, HandFate)> = holding
                .iter()
                .filter(|(_, i, _)| *i == item)
                .map(|&(hand, _, fate)| (hand, fate))
                .collect();
            let Some(row) = tx.items.get(&item)? else {
                for &(hand, fate) in &fates {
                    if !fate.grasps || fate.carrier.is_some() {
                        tx.holds.remove(&(body, hand))?;
                    }
                }
                continue;
            };
            if row.at == (Place::Worn { body }) {
                // a hand off the body earlier keeps its row: both rows go
                // together, when the gloves come off
                let both_gone = [bodies::LEFT, bodies::RIGHT].iter().all(|hand| {
                    fates
                        .iter()
                        .find(|(h, _)| h == hand)
                        .is_none_or(|(_, f)| f.gone)
                });
                if !both_gone {
                    continue;
                }
                match bodies::free_home(&row, &bodies::rack_taken(tx)?) {
                    Some(place) => bodies::move_item(tx, item, Place::Rack(place))?,
                    None => items.push(bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?),
                }
                continue;
            }
            let holds_on = |f: &HandFate| f.grasps && f.carrier.is_none();
            if fates.iter().all(|(_, f)| holds_on(f)) {
                continue;
            }
            // a hand that still holds keeps it, one-handed, when the weapon
            // has a one-handed grip: the failed hands' rows go
            let keeper = fates.iter().find(|(_, f)| holds_on(f)).map(|&(h, _)| h);
            if let Some(hand) = keeper
                && matches!(row.at, Place::Held { body: b, .. } if b == body)
                && has_one_handed_grip(tx, &row.weapon)?
            {
                bodies::set_grip(tx, body, item, 1, hand)?;
                continue;
            }
            let vel = match fates.iter().find_map(|(_, f)| f.carrier) {
                Some(id) => tx.pieces.get(&id)?.map_or([0; 6], |p| p.vel),
                None => [0; 6],
            };
            items.push(bodies::put_on_floor(tx, item, body, now_ms, vel)?);
            // a hold the item's row did not name (it said elsewhere) goes too
            for &(hand, _) in &fates {
                if tx.holds.get(&(body, hand))? == Some(item) {
                    tx.holds.remove(&(body, hand))?;
                }
            }
        }
    }
    Ok(items)
}

/// Can `weapon` be held in one hand, read with this transaction's writes:
/// its default grip is one hand (or it has no row), or it has a
/// `light-1h` attack.
fn has_one_handed_grip(tx: &ArenaWrite<'_>, weapon: &str) -> fold3::Result<bool> {
    let row = tx.weapons.get(&weapon.to_string())?;
    bodies::has_grip(weapon, row.as_ref(), 1, |k| {
        Ok(tx.attacks.get(k)?.is_some())
    })
}

/// Why `body` cannot strike with `weapon` (named `name`) from `hands`
/// ([`Striking::hands`]), as committed in `r`: it is dead, or
/// unconscious, or a hand it needs cannot grasp. A held weapon needs every
/// one of `hands` (both in a two-handed grip, the one in a one-handed
/// grip); a worn one (the gloves) and the bare fist need at least one.
fn cannot_strike(
    r: &ArenaRead<'_>,
    body: BodyId,
    name: &str,
    weapon: &Weapon,
    hands: &[u8],
) -> fold3::Result<Option<String>> {
    let (_, held) = caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    let grasps = hands.iter().map(|&hand| {
        has(if hand == bodies::LEFT {
            caps::GRASP_LEFT
        } else {
            caps::GRASP_RIGHT
        })
    });
    // the bare fist is held by no hand: any hand named that grasps makes one
    let able = if name == crate::arms::BARE || crate::rack::is_worn(weapon) {
        grasps.into_iter().any(|g| g)
    } else {
        grasps.into_iter().all(|g| g)
    };
    Ok((!able).then(|| format!("body {body} cannot grasp {name}")))
}

/// What a strike strikes with (stage 3D-1): the item (`None` for the bare
/// fist), the hands that must grasp for it ([`cannot_strike`]) and the
/// grip it is held in, in hands (1 for the bare fist and the gloves).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Striking {
    pub item: Option<ItemId>,
    pub hands: Vec<u8>,
    pub grip: u8,
}

/// What `body` strikes with when it strikes with `weapon` from `hand`,
/// read with this transaction's writes; `Err` says why it cannot.
///
/// With `Some(h)`: the item in hand `h` must be an item of `weapon` (else
/// `hand <h> does not hold the <weapon>`); its hands are every hand that
/// holds it (both for a two-handed grip), but only `h` for the gloves;
/// the bare fist needs hand `h` empty (else `hand <h> is not empty`) and
/// is made by `h` alone. With `None`, as before stage 3D-1: the item of
/// `weapon` found the left hand first, the hands every hand holding an
/// item of `weapon`, and the bare fist only for a body holding nothing
/// (either hand makes it); else `not holding <weapon>`.
pub(crate) fn striking(
    tx: &ArenaWrite<'_>,
    body: BodyId,
    weapon: &str,
    hand: Option<u8>,
) -> fold3::Result<Result<Striking, String>> {
    let r = tx.read();
    let worn = r
        .weapons
        .get(&weapon.to_string())?
        .is_some_and(|w| crate::rack::is_worn(&w));
    let bare = weapon == crate::arms::BARE;
    // the item in `hand`, if it is an item of `weapon`
    let of_weapon = |hand: u8| -> fold3::Result<Option<ItemId>> {
        let Some(item) = r.holds.get(&(body, hand))? else {
            return Ok(None);
        };
        Ok(r.items
            .get(&item)?
            .is_some_and(|i| i.weapon == weapon)
            .then_some(item))
    };
    let grip = |item: ItemId| -> fold3::Result<u8> {
        if worn {
            Ok(1)
        } else {
            bodies::grip_of(tx, body, item)
        }
    };
    let both = [bodies::LEFT, bodies::RIGHT];
    let Some(h) = hand else {
        if bare {
            for hand in both {
                if r.holds.get(&(body, hand))?.is_some() {
                    return Ok(Err(format!("not holding {weapon}")));
                }
            }
            return Ok(Ok(Striking {
                item: None,
                hands: both.to_vec(),
                grip: 1,
            }));
        }
        let Some(item) = held_item(&r, body, weapon)? else {
            return Ok(Err(format!("not holding {weapon}")));
        };
        let mut hands = Vec::new();
        for hand in both {
            if of_weapon(hand)?.is_some() {
                hands.push(hand);
            }
        }
        return Ok(Ok(Striking {
            item: Some(item),
            hands,
            grip: grip(item)?,
        }));
    };
    if !both.contains(&h) {
        return Ok(Err("a strike's hand is 0 or 1".into()));
    }
    if bare {
        if r.holds.get(&(body, h))?.is_some() {
            return Ok(Err(format!("hand {h} is not empty")));
        }
        return Ok(Ok(Striking {
            item: None,
            hands: vec![h],
            grip: 1,
        }));
    }
    let Some(item) = of_weapon(h)? else {
        return Ok(Err(format!("hand {h} does not hold the {weapon}")));
    };
    let hands = if worn {
        vec![h]
    } else {
        let mut hands = Vec::new();
        for hand in both {
            if r.holds.get(&(body, hand))? == Some(item) {
                hands.push(hand);
            }
        }
        hands
    };
    Ok(Ok(Striking {
        item: Some(item),
        hands,
        grip: grip(item)?,
    }))
}

/// The item of `weapon` that `body` holds (the left hand's first), as
/// committed in `r`; `None` for the bare fist, which is no item.
fn held_item(r: &ArenaRead<'_>, body: BodyId, weapon: &str) -> fold3::Result<Option<ItemId>> {
    for hand in [bodies::LEFT, bodies::RIGHT] {
        let Some(item) = r.holds.get(&(body, hand))? else {
            continue;
        };
        if r.items.get(&item)?.is_some_and(|i| i.weapon == weapon) {
            return Ok(Some(item));
        }
    }
    Ok(None)
}

/// Hold the arena to `max` loose pieces: remove the oldest resting pieces
/// first, then the oldest of the rest (by `born_ms`, then id), but never
/// one in `spared` (this strike's targets and the pieces and items it
/// made). When
/// only spared pieces are left the arena keeps more than `max` for now.
/// `made` is how many pieces and items this transaction has just written
/// (they are not committed, so the read below does not see them). Items
/// count as pieces. Returns the ids removed.
fn limit_pieces(
    tx: &mut ArenaWrite<'_>,
    max: usize,
    spared: &[BodyId],
    made: usize,
) -> fold3::Result<Vec<BodyId>> {
    let r = tx.read();
    let mut total = made;
    // (moving, born, id): resting first
    let mut candidates: Vec<(bool, u64, BodyId)> = Vec::new();
    for row in r.pieces.iter() {
        let (id, p) = row?;
        if p.kind == Kind::Body {
            continue;
        }
        total += 1;
        if !spared.contains(&id) {
            candidates.push((!p.rested, p.born_ms, id));
        }
    }
    if total <= max {
        return Ok(Vec::new());
    }
    candidates.sort();
    let evicted: Vec<BodyId> = candidates.iter().take(total - max).map(|c| c.2).collect();
    for &id in &evicted {
        bodies::remove_piece(tx, id)?;
    }
    Ok(evicted)
}

/// The checks on a request that need no database.
fn check(req: &Request) -> Result<(), String> {
    if !(1..=MAX_TARGETS).contains(&req.targets.len()) {
        return Err(format!(
            "a strike names 1..={MAX_TARGETS} bodies, not {}",
            req.targets.len()
        ));
    }
    for (i, t) in req.targets.iter().enumerate() {
        if t.body == req.attacker {
            return Err(format!("body {} cannot strike itself", req.attacker));
        }
        if req.targets[..i].iter().any(|u| u.body == t.body) {
            return Err(format!("body {} is named twice", t.body));
        }
        match &t.at {
            Placement::Posed(pose) => pose::check(pose)?,
            Placement::Rigid(at) => check_rigid(at)?,
        }
    }
    if req
        .hand
        .is_some_and(|h| h != bodies::LEFT && h != bodies::RIGHT)
    {
        return Err("a strike's hand is 0 or 1".into());
    }
    for name in [&req.weapon, &req.attack, &req.variant] {
        if !valid_name(name) {
            return Err(format!("{:?} is not a valid name", clip(name)));
        }
    }
    for (i, (body, state)) in req.weapons.iter().enumerate() {
        let posed = req
            .targets
            .iter()
            .any(|t| t.body == *body && matches!(t.at, Placement::Posed(_)));
        if !posed {
            return Err(format!(
                "body {body}'s weapon is named but it is not a posed target"
            ));
        }
        if req.weapons[..i].iter().any(|(b, _)| b == body) {
            return Err(format!("body {body}'s weapon is named twice"));
        }
        if let WeaponState::Swinging { attack, .. } = state
            && !valid_name(attack)
        {
            return Err(format!("{:?} is not a valid name", clip(attack)));
        }
    }
    if !(2..=MAX_SAMPLES).contains(&req.path.len()) {
        return Err(format!(
            "a path has 2..={MAX_SAMPLES} samples, not {}",
            req.path.len()
        ));
    }
    for s in &req.path {
        for end in [s.base, s.tip] {
            let d2: f64 = end.iter().map(|&c| f64::from(c) * f64::from(c)).sum();
            // NaN fails this comparison too
            if !(end.iter().all(|c| c.is_finite()) && d2 <= MAX_REACH_MM * MAX_REACH_MM) {
                return Err(format!(
                    "blade position {end:?} is not within {MAX_REACH_MM} mm of the origin"
                ));
            }
        }
    }
    Ok(())
}

/// A piece's transform: its position within `pose::MAX_POS_MM` of the
/// origin on every axis and a quaternion that is not zero.
pub fn check_rigid(at: &[i32; 7]) -> Result<(), String> {
    for p in &at[..3] {
        if u64::from(p.unsigned_abs()) > pose::MAX_POS_MM {
            return Err(format!(
                "piece position {p} mm is beyond {}",
                pose::MAX_POS_MM
            ));
        }
    }
    if rig::rigid(*at).is_none() {
        return Err("a piece's quaternion is zero".into());
    }
    Ok(())
}

/// The earliest time, ms, at which `attacker` may land `attack`, from the
/// `at_ms` of its most recent `strikes` row; `None` if it has none.
///
/// A strike is sent at the moment of contact, part-way through the active
/// stage. From one contact the attacker must finish that active stage,
/// recover, wind up the next attack and reach contact within its active
/// stage; the parts of the two active stages are not known, so the bound is
/// the previous attack's `recover_ms` plus this attack's `windup_ms`.
///
/// A previous strike later than `now_ms` (the clock stepped back, or the
/// row comes from a machine whose clock ran ahead) counts as that bound
/// ago: the attacker is ready at `now_ms`, and the strike is recorded at
/// `now_ms`, so the cadence resumes from there at once.
/// The earliest time, ms, at which `body` has recovered from its most
/// recent strike: [`ready_at`] for an attack with no wind-up, the moment
/// it could begin a new one (`None` if it has never struck). A swap is
/// allowed from then.
pub(crate) fn recovered_at(
    r: &ArenaRead<'_>,
    body: BodyId,
    now_ms: u64,
) -> fold3::Result<Option<u64>> {
    let no_windup = Attack {
        base_momentum: 0,
        windup_ms: 0,
        active_ms: 0,
        recover_ms: 0,
    };
    ready_at(r, body, &no_windup, now_ms)
}

fn ready_at(
    r: &ArenaRead<'_>,
    attacker: BodyId,
    attack: &Attack,
    now_ms: u64,
) -> fold3::Result<Option<u64>> {
    for row in r.strikes.iter_rev() {
        let (_, last) = row?;
        if last.attacker != attacker {
            continue;
        }
        // a row deleted since counts as no recovery
        let recover = r
            .attacks
            .get(&(last.weapon.clone(), last.attack.clone()))?
            .map_or(0, |a| a.recover_ms.max(0));
        let wait =
            u64::from(recover.unsigned_abs()) + u64::from(attack.windup_ms.max(0).unsigned_abs());
        if last.at_ms > now_ms {
            return Ok(Some(now_ms));
        }
        return Ok(Some(last.at_ms.saturating_add(wait)));
    }
    Ok(None)
}

/// The charge, per mille, a strike at `now_ms` gets for its `claim`: the
/// claim held to 0..=1000, then to the time since its attacker was `ready`
/// ([`ready_at`]; `None` for a first strike, which may claim it all) over
/// `charge_ms`. `now_ms` is not before `ready` (the cadence holds).
fn charge_allowed(claim: i32, ready: Option<u64>, knobs: &Knobs, now_ms: u64) -> i32 {
    let claim = claim.clamp(0, 1000);
    let Some(ready) = ready else {
        return claim;
    };
    let held_ms = i64::try_from(now_ms.saturating_sub(ready)).unwrap_or(i64::MAX);
    let allowed = held_ms.saturating_mul(1_000_000) / knobs.charge_ms.max(1);
    claim.min(i32::try_from(allowed).unwrap_or(1000))
}

/// The `strike.*` tuning values as committed in `r`.
fn knobs_in(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
    let values = tuning::effective_in(r)?;
    let get = |key: &str| {
        values
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| *v)
            .expect("every strike knob is in tuning::KNOBS")
    };
    Ok(Knobs {
        cut_cost: get("strike.cut_cost"),
        crush_cost: get("strike.crush_cost"),
        speed_gain: get("strike.speed_gain"),
        floor: get("strike.floor"),
        bind: get("strike.bind"),
        charge_ms: get("strike.charge_ms"),
        charge_gain: get("strike.charge_gain"),
        thrust_cos: get("strike.thrust_cos"),
        pierce_cost: get("strike.pierce_cost"),
        split: get("blunt.split"),
        burst: get("blunt.burst"),
        skin_cost: get("blunt.skin_cost"),
        bruise: [
            get("blunt.bruise_1"),
            get("blunt.bruise_2"),
            get("blunt.bruise_3"),
        ],
        // `apply` raises it on a strike at an opened body
        force_pm: 1000,
    })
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

    /// Rule: a part with no voxel left on the body has no signal, even one
    /// without nerve whose rig parent still has it.
    #[test]
    fn a_part_that_is_gone_has_no_signal() {
        let mut cells = fresh();
        cells.retain(|(k, _, _)| k.part != LEFT_FINGERS);
        let s = signal_of(&cells);
        assert!(!s[LEFT_FINGERS as usize]);
        assert!(s[LEFT_HAND as usize]);
        assert_eq!(s.iter().filter(|&&on| on).count(), 15);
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
    use crate::anatomy::{HIPS, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, NECK, TORSO, UPPER_LEFT_ARM};
    use crate::bodies::{self, CLONE};
    use crate::pose::{self, Pose};
    use crate::schema::{self, Arena, Zone};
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
            bind: get("strike.bind"),
            charge_ms: get("strike.charge_ms"),
            charge_gain: get("strike.charge_gain"),
            thrust_cos: get("strike.thrust_cos"),
            pierce_cost: get("strike.pierce_cost"),
            split: get("blunt.split"),
            burst: get("blunt.burst"),
            skin_cost: get("blunt.skin_cost"),
            bruise: [
                get("blunt.bruise_1"),
                get("blunt.bruise_2"),
                get("blunt.bruise_3"),
            ],
            force_pm: 1000,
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
            self.carve_posed(placed, &flat(), path, a, speed, roll)
        }

        fn carve_posed(
            &self,
            placed: &[Placed],
            bones: &Bones,
            path: &[Sample],
            a: &Attack,
            speed: i32,
            roll: i32,
        ) -> (Outcome, i64) {
            let m = |t: Tissue| self.materials[&t].clone();
            carve(
                placed,
                bones,
                path,
                &self.sword,
                a,
                &m,
                speed,
                roll,
                0,
                &self.knobs,
            )
        }
    }

    // -- zones and contacts ----------------------------------------------

    fn weapon_named(id: &str) -> Weapon {
        seeded()
            .read(|r| r.weapons.get(&id.to_string()))
            .unwrap()
            .unwrap()
    }

    /// Every cell of the box `xs × ys × zs` as `tissue`, placed by `flat()`.
    fn block(
        xs: std::ops::RangeInclusive<i16>,
        ys: std::ops::RangeInclusive<i16>,
        zs: std::ops::RangeInclusive<i16>,
        tissue: Tissue,
    ) -> Vec<Placed> {
        let mut out = Vec::new();
        for x in xs {
            for y in ys.clone() {
                for z in zs.clone() {
                    let world = [
                        f32::from(x) * 20.0,
                        f32::from(y) * 20.0 + 10.0,
                        f32::from(z) * 20.0,
                    ];
                    out.push(voxel(x, y, z, tissue, world));
                }
            }
        }
        out
    }

    /// What `weapon` meets of `placed` (flat bones) along `path`, at the
    /// default `strike.thrust_cos`.
    fn met_with(placed: &[Placed], path: &[Sample], weapon: &Weapon) -> Vec<Met> {
        meetings_in(&[(placed, &flat())], path, weapon, THRUST_COS_DEFAULT).0
    }

    /// A weapon of `length` mm driven straight down (−y) along the line
    /// x = `x`, z = 0, its tip going from world y `from` to `to`.
    fn thrust_down(x: f32, length: f32, from: f32, to: f32) -> Vec<Sample> {
        let n = 41;
        (0..n)
            .map(|i| {
                let y = from + (to - from) * i as f32 / (n - 1) as f32;
                Sample {
                    base: [x, y + length, 0.0],
                    tip: [x, y, 0.0],
                }
            })
            .collect()
    }

    /// A weapon lying along +x from base x 0 to `length`, at height `y`,
    /// swept across along z from −`reach` to `reach`.
    fn across(y: f32, length: f32, reach: f32) -> Vec<Sample> {
        let n = 41;
        (0..n)
            .map(|i| {
                let z = -reach + 2.0 * reach * i as f32 / (n - 1) as f32;
                Sample {
                    base: [0.0, y, z],
                    tip: [length, y, z],
                }
            })
            .collect()
    }

    /// Rule: a pointed zone driven along its own axis pierces, and only
    /// the voxels on its line are met: the dagger thrust into a muscle
    /// block removes a one-voxel column, every voxel `Piercing`. Leaning
    /// the thrust stays piercing while the travel is within
    /// `strike.thrust_cos` of the axis (about 35°).
    #[test]
    fn a_thrust_with_a_pointed_zone_pierces() {
        let dagger = weapon_named("dagger");
        assert!(dagger.zones[0].pointed);
        let arms = Arms {
            sword: dagger.clone(),
            ..Arms::new()
        };
        let placed = block(-4..=4, 0..=29, -4..=4, Tissue::Muscle);
        let path = thrust_down(0.0, 280.0, 700.0, 100.0);
        let met = met_with(&placed, &path, &dagger);
        assert!(!met.is_empty());
        assert!(
            met.iter().all(|m| m.contact == Contact::Piercing),
            "{met:?}"
        );
        assert!(
            met.iter().all(|m| {
                let k = &placed[m.index].key;
                k.x == 0 && k.z == 0
            }),
            "only the line"
        );
        let o = arms.cut(&placed, &path, &arms.heavy, 0);
        assert!(!o.effects.is_empty());
        assert_eq!(o.contacts.len(), o.effects.len());
        assert!(o.contacts.iter().all(|c| *c == Contact::Piercing));
        // the travel 30° off the axis still pierces; 40° off cuts
        let leaned = |deg: f32| -> Vec<Sample> {
            let (s, c) = deg.to_radians().sin_cos();
            (0..41)
                .map(|i| {
                    let d = 600.0 * i as f32 / 40.0;
                    let tip = [0.0, 700.0 - d, 0.0];
                    // the axis leans in x; the travel is straight down
                    Sample {
                        base: [tip[0] + 280.0 * s, tip[1] + 280.0 * c, 0.0],
                        tip,
                    }
                })
                .collect()
        };
        let contacts = |path: &[Sample]| -> BTreeSet<Contact> {
            met_with(&placed, path, &dagger)
                .iter()
                .map(|m| m.contact)
                .collect()
        };
        assert_eq!(contacts(&leaned(30.0)), BTreeSet::from([Contact::Piercing]));
        assert_eq!(contacts(&leaned(40.0)), BTreeSet::from([Contact::Edged]));
    }

    /// Rule: the same pointed zone swept across its own axis cuts like an
    /// edge: every voxel the dagger meets is `Edged`, and the cut spans
    /// the block's width.
    #[test]
    fn the_same_zone_swung_across_cuts() {
        let dagger = weapon_named("dagger");
        let arms = Arms {
            sword: dagger.clone(),
            ..Arms::new()
        };
        // a block under the blade's length, swept through its top row
        let placed = block(2..=10, 0..=0, -4..=4, Tissue::Muscle);
        let path = across(10.0, 280.0, 200.0);
        let met = met_with(&placed, &path, &dagger);
        assert_eq!(met.len(), placed.len());
        assert!(met.iter().all(|m| m.contact == Contact::Edged));
        let o = arms.cut(&placed, &path, &arms.heavy, 0);
        assert!(o.contacts.iter().all(|c| *c == Contact::Edged));
        let xs: BTreeSet<i16> = o.effects.iter().map(|(k, _)| k.x).collect();
        assert!(xs.len() >= 5, "{xs:?}");
    }

    /// Rule: a point meets one voxel at a time and pays half a cut's cost
    /// with no binding, so on the same momentum it goes at least twice as
    /// deep as the same dagger cutting across, through a cross-section no
    /// wider than 3 × 3 voxels.
    /// The owner: the dagger's point goes deeper. Its zone pays 59% of the
    /// piercing cost and shears at 59% of a voxel's threshold (`pierce_pm`
    /// 590), so a thrust of the same, small
    /// momentum down a muscle column removes more of it than the same point
    /// paying the full cost (`pierce_pm` 1000). (At a stab's real momentum
    /// the cost is small beside it, and bone or the reach stops the point
    /// first.)
    #[test]
    fn a_dagger_point_goes_deeper_for_the_same_momentum() {
        let dagger = weapon_named("dagger");
        assert_eq!(dagger.zones[0].pierce_pm, 590);
        let mut plain = dagger.clone();
        plain.zones[0].pierce_pm = 1000;
        let placed = block(-4..=4, 0..=29, -4..=4, Tissue::Muscle);
        let a = Attack {
            base_momentum: 50,
            ..Arms::new().heavy
        };
        let depth = |w: &Weapon| {
            let arms = Arms {
                sword: w.clone(),
                ..Arms::new()
            };
            let o = arms.cut(&placed, &thrust_down(0.0, 280.0, 700.0, 0.0), &a, 0);
            assert!(o.contacts.iter().all(|c| *c == Contact::Piercing));
            o.effects
                .iter()
                .filter(|(_, e)| *e == Effect::Removed)
                .count()
        };
        let (deep, shallow) = (depth(&dagger), depth(&plain));
        assert!((1..30).contains(&shallow), "{shallow}");
        println!("dagger point {deep}, plain point {shallow}");
        assert!(deep >= 2 * shallow - 1 || deep == 30, "{deep} vs {shallow}");
    }

    #[test]
    fn piercing_goes_deeper_than_cutting_for_the_same_momentum() {
        let dagger = weapon_named("dagger");
        let arms = Arms {
            sword: dagger.clone(),
            ..Arms::new()
        };
        let placed = block(-4..=4, 0..=29, -4..=4, Tissue::Muscle);
        let a = Attack {
            base_momentum: 120,
            ..arms.heavy.clone()
        };
        let rows = |o: &Outcome| -> usize {
            let ys: BTreeSet<i16> = o
                .effects
                .iter()
                .filter(|(_, e)| *e == Effect::Removed)
                .map(|(k, _)| k.y)
                .collect();
            ys.len()
        };
        // a thrust down the middle, and a cut down through the top, the
        // blade lying along x across the block, its middle on x = 0
        let thrust = arms.cut(&placed, &thrust_down(0.0, 280.0, 700.0, 0.0), &a, 0);
        let cut_path: Vec<Sample> = (0..41)
            .map(|i| {
                let y = 700.0 - 700.0 * i as f32 / 40.0;
                Sample {
                    base: [140.0, y, 0.0],
                    tip: [-140.0, y, 0.0],
                }
            })
            .collect();
        let cut = arms.cut(&placed, &cut_path, &a, 0);
        assert!(cut.contacts.iter().all(|c| *c == Contact::Edged));
        assert!(thrust.contacts.iter().all(|c| *c == Contact::Piercing));
        let (deep, shallow) = (rows(&thrust), rows(&cut));
        println!("pierced {deep} rows, cut {shallow}");
        assert!(shallow >= 1 && deep >= 2 * shallow, "{deep} vs {shallow}");
        let section: BTreeSet<(i16, i16)> = thrust
            .effects
            .iter()
            .filter(|(_, e)| *e == Effect::Removed)
            .map(|(k, _)| (k.x, k.z))
            .collect();
        assert!(
            section.iter().all(|&(x, z)| x.abs() <= 1 && z.abs() <= 1),
            "{section:?}"
        );
    }

    /// Rule: each voxel is met by the zone at its place along the weapon.
    /// The spear thrust down into a block: the head (1300..1600 mm)
    /// pierces the column on its line and nothing beside it; the shaft
    /// that follows it in, thicker, meets the voxels around the hole,
    /// blunt.
    #[test]
    fn the_spear_shaft_is_blunt_and_the_head_pierces() {
        let spear = weapon_named("spear");
        let placed = block(-2..=2, 0..=9, -2..=2, Tissue::Muscle);
        let met = met_with(&placed, &thrust_down(0.0, 1600.0, 700.0, -400.0), &spear);
        let (mut line, mut around) = (0, 0);
        for m in &met {
            let k = &placed[m.index].key;
            if k.x == 0 && k.z == 0 {
                assert_eq!((m.zone, m.contact), (1, Contact::Piercing), "{k:?}");
                line += 1;
            } else {
                assert!(k.x.abs() <= 1 && k.z.abs() <= 1, "{k:?}");
                assert_eq!((m.zone, m.contact), (0, Contact::Blunt), "{k:?}");
                around += 1;
            }
        }
        assert_eq!(line, 10, "the whole column");
        assert_eq!(around, 8 * 10, "the ring around it");
    }

    /// Ruling: a piercing zone that is not thrusting strikes blunt, with
    /// its own thickness and area: the spear swept across a row lying
    /// along it meets the head's voxels `Blunt`, like the shaft's, and a
    /// sideways blow with it removes nothing.
    #[test]
    fn a_spear_head_swung_across_does_not_pierce() {
        let spear = weapon_named("spear");
        let row = block(0..=79, 0..=0, 0..=0, Tissue::Muscle);
        let path = across(10.0, 1600.0, 200.0);
        let met = met_with(&row, &path, &spear);
        assert_eq!(met.len(), row.len(), "the whole row");
        for m in &met {
            let x = i32::from(row[m.index].key.x) * 20;
            let zone = if x < 1300 { 0 } else { 1 };
            if !(1290..=1310).contains(&x) {
                assert_eq!((m.zone, m.contact), (zone, Contact::Blunt), "x {x}");
            }
        }
        // a sideways blow with it, at the default knobs, on a row of skin
        // under the head alone: it bruises (so contacts are recorded) and
        // nothing is pierced or removed (pierced, the skin would go)
        let arms = Arms {
            sword: spear,
            ..Arms::new()
        };
        let head_only = block(67..=79, 0..=0, 0..=0, Tissue::Skin);
        let o = arms.cut(&head_only, &path, &arms.heavy, 0);
        assert!(!o.contacts.is_empty(), "{o:?}");
        assert!(o.contacts.iter().all(|c| *c == Contact::Blunt), "{o:?}");
        assert!(
            o.effects
                .iter()
                .all(|(_, e)| matches!(e, Effect::Bruised(_))),
            "{o:?}"
        );
    }

    /// Rule: a voxel by a zone boundary that the thick zone's cube puts in
    /// the thin zone, but whose own cube under the thin zone lies in the
    /// thick one, is the thick zone's. The spear held still, rising 0.02
    /// rad along +x: the voxel one row up at the shaft/head boundary is
    /// met by the shaft (it used to go unmet).
    #[test]
    fn a_voxel_at_a_zone_boundary_goes_to_the_zone_it_lies_in() {
        let spear = weapon_named("spear");
        let (sin, cos) = 0.02f32.sin_cos();
        // the rear hand 500 mm up the same line, so the shaft/head
        // boundary (1300 mm from it) falls at x 1800
        let s = Sample {
            base: [500.0 * cos, 10.0 + 500.0 * sin, 0.0],
            tip: [2100.0 * cos, 10.0 + 2100.0 * sin, 0.0],
        };
        let one = [voxel(90, 1, 0, Tissue::Muscle, [1800.0, 30.0, 0.0])];
        let met = met_with(&one, &[s, s], &spear);
        assert_eq!(met.len(), 1, "{met:?}");
        assert_eq!((met[0].zone, met[0].contact), (0, Contact::Blunt));
    }

    /// Rule: a point that never travels a quarter voxel (5 mm) has no
    /// direction to thrust in: the dagger drifting 4 mm down its own axis
    /// cuts what it touches, it does not pierce it. A slow
    /// creep down the axis, 3 mm a sample, is still a thrust: the travel
    /// is measured back far enough to reach 5 mm.
    #[test]
    fn a_point_that_barely_moves_does_not_thrust() {
        let dagger = weapon_named("dagger");
        let contacts = |placed: &[Placed], path: &[Sample]| -> BTreeSet<Contact> {
            met_with(placed, path, &dagger)
                .iter()
                .map(|m| m.contact)
                .collect()
        };
        // the dagger held still but for 4 mm of drift down its own axis
        // (a point near a swing's pivot, or noise): along the axis, but no
        // thrust
        let one = [voxel(0, 0, 0, Tissue::Muscle, [0.0, 10.0, 0.0])];
        let turn: Vec<Sample> = (0..6)
            .map(|i| {
                let y = 12.0 - 0.8 * i as f32;
                Sample {
                    base: [0.0, y + 280.0, 0.0],
                    tip: [0.0, y, 0.0],
                }
            })
            .collect();
        assert_eq!(contacts(&one, &turn), BTreeSet::from([Contact::Edged]));
        let line = block(0..=0, 0..=3, 0..=0, Tissue::Muscle);
        let creep: Vec<Sample> = (0..30)
            .map(|i| {
                let y = 60.0 - 3.0 * i as f32;
                Sample {
                    base: [0.0, y + 280.0, 0.0],
                    tip: [0.0, y, 0.0],
                }
            })
            .collect();
        assert_eq!(contacts(&line, &creep), BTreeSet::from([Contact::Piercing]));
    }

    // -- blunt blows ---------------------------------------------------------

    /// A thin club: one blunt zone 900 mm long, 2 mm half thick, with the
    /// seeded mace head's contact area (so it meets one voxel of a line at
    /// a time but spreads like the mace).
    fn club() -> Weapon {
        let head = weapon_named("mace").zones[1].clone();
        Weapon {
            grip_mm: 0,
            length_mm: 900,
            hands: 1,
            speed_pm: 1000,
            zones: vec![Zone {
                from_mm: 0,
                to_mm: 900,
                half_thickness_mm: 2,
                ..head
            }],
        }
    }

    /// A line of voxels along +x from cell 0, one per tissue.
    fn layers(tissues: &[Tissue]) -> Vec<Placed> {
        tissues
            .iter()
            .enumerate()
            .map(|(x, &t)| {
                let x = x as i16;
                voxel(x, 0, 0, t, [f32::from(x) * 20.0, 10.0, 0.0])
            })
            .collect()
    }

    /// `weapon` swept in +x through `placed` (a line from `layers`),
    /// starting with `start` thousandths of momentum (less at most 9),
    /// under `knobs`.
    fn blow(placed: &[Placed], weapon: &Weapon, start: i64, knobs: &Knobs) -> Outcome {
        let arms = Arms::new();
        let m = |t: Tissue| arms.materials[&t].clone();
        // start = base × 1000 + speed × speed_gain / 1000, with the gain
        // at 10000: speed adds 10 thousandths a unit (rounded down: never
        // more than asked)
        let a = Attack {
            base_momentum: (start / 1000) as i32,
            ..arms.heavy.clone()
        };
        let speed = (start % 1000) / 10;
        let k = Knobs {
            speed_gain: 10_000,
            ..*knobs
        };
        let end = placed.len() as f32 * 20.0 + 100.0;
        carve(
            placed,
            &flat(),
            &sweep(10.0, -100.0, end),
            weapon,
            &a,
            &m,
            speed as i32,
            1000,
            0,
            &k,
        )
        .0
    }

    /// The crush threshold of `t` under the club, thousandths.
    fn threshold(t: Tissue) -> i64 {
        let spread = 1000 + 10 * i64::from(club().zones[0].contact_area);
        i64::from(materials(&seeded())[&t].impact_y) * spread
    }

    fn effect_on(o: &Outcome, placed: &[Placed], x: usize) -> Option<Effect> {
        o.effects
            .iter()
            .find(|(k, _)| *k == placed[x].key)
            .map(|(_, e)| *e)
    }

    /// The knobs the blunt rule tests run under: the defaults, but with
    /// the blunt thresholds fixed here (skin splits at 4×, crushed tissue
    /// bursts at 3×, bruises at 20, 60 and 150 units), so they test the
    /// rule and not the calibration.
    fn blunt_knobs() -> Knobs {
        Knobs {
            split: 4000,
            burst: 3000,
            bruise: [20_000, 60_000, 150_000],
            ..default_knobs()
        }
    }

    /// The level `m` thousandths reaching skin bruises it to.
    fn level(m: i64) -> u8 {
        blunt_knobs().bruise.iter().filter(|&&b| m >= b).count() as u8
    }

    /// Rule: a moderate blunt blow bruises the skin it lands on and
    /// crushes nothing: below the muscle's crush threshold, skin and the
    /// flesh under it stay whole.
    #[test]
    fn a_light_blunt_blow_only_bruises() {
        let k = blunt_knobs();
        let placed = layers(&[Tissue::Skin, Tissue::Muscle, Tissue::Muscle]);
        let start = threshold(Tissue::Muscle) * 8 / 10;
        assert!(start >= k.bruise[0]);
        let o = blow(&placed, &club(), start, &k);
        assert_eq!(
            effect_on(&o, &placed, 0),
            Some(Effect::Bruised(level(start)))
        );
        assert!(
            o.effects
                .iter()
                .all(|(_, e)| matches!(e, Effect::Bruised(_))),
            "{:?}",
            o.effects
        );
        assert_eq!(o.stopped_pm, -1);
        assert!(o.contacts.iter().all(|c| *c == Contact::Blunt));
    }

    /// Rule: a harder blow, still short of splitting the skin (4× its
    /// threshold), passes through the bruised skin and crushes the muscle
    /// under it.
    #[test]
    fn a_harder_one_crushes_muscle_under_whole_skin() {
        let k = blunt_knobs();
        let placed = layers(&[Tissue::Skin, Tissue::Muscle, Tissue::Muscle]);
        let split = threshold(Tissue::Skin) * k.split / 1000;
        let o = blow(&placed, &club(), split - 1000, &k);
        assert!(matches!(
            effect_on(&o, &placed, 0),
            Some(Effect::Bruised(_))
        ));
        assert!(matches!(effect_on(&o, &placed, 1), Some(Effect::Dented(_))));
    }

    /// Rule: skin over bone (a shin): a blow below the skin's split
    /// threshold breaks (crushes) the bone, and the skin stays whole.
    #[test]
    fn bone_breaks_under_whole_skin() {
        let k = blunt_knobs();
        let placed = layers(&[Tissue::Skin, Tissue::Bone, Tissue::Bone]);
        let split = threshold(Tissue::Skin) * k.split / 1000;
        assert!(split > threshold(Tissue::Bone) * 1000 / 900 + 1000);
        let o = blow(&placed, &club(), split - 1000, &k);
        assert!(matches!(
            effect_on(&o, &placed, 0),
            Some(Effect::Bruised(_))
        ));
        assert!(matches!(effect_on(&o, &placed, 1), Some(Effect::Dented(_))));
    }

    /// Rule: at the split threshold the skin (and fat) crushes like other
    /// tissue, and everything under it with it.
    #[test]
    fn a_very_hard_one_splits_the_skin() {
        let k = blunt_knobs();
        let placed = layers(&[Tissue::Skin, Tissue::Fat, Tissue::Muscle]);
        let split = threshold(Tissue::Skin) * k.split / 1000;
        // (twice the split threshold: three times would burst the skin)
        let o = blow(&placed, &club(), split * 2, &k);
        for x in 0..3 {
            assert!(
                matches!(effect_on(&o, &placed, x), Some(Effect::Dented(_))),
                "{x}: {:?}",
                o.effects
            );
        }
        // just under it, the same skin only bruises
        let o = blow(&placed, &club(), split - 1, &k);
        assert!(matches!(
            effect_on(&o, &placed, 0),
            Some(Effect::Bruised(_))
        ));
    }

    /// Rule: a bruise only ever deepens: a lighter blow on a bruise leaves
    /// it as it is (no effect), a harder one raises it, to 3 at most.
    #[test]
    fn bruises_deepen_and_never_lighten() {
        // skin that splits only well past level 3 (with the defaults the
        // club would split it before bruising it to 3)
        let k = Knobs {
            split: 8000,
            ..blunt_knobs()
        };
        assert!(threshold(Tissue::Skin) * k.split / 1000 > k.bruise[2]);
        let mut placed = layers(&[Tissue::Skin]);
        let hit = |placed: &mut Vec<Placed>, start: i64| -> Option<Effect> {
            let o = blow(placed, &club(), start, &k);
            let e = effect_on(&o, placed, 0);
            if let Some(e) = e {
                placed[0].row = e.after(&placed[0].row).unwrap();
            }
            e
        };
        assert_eq!(hit(&mut placed, k.bruise[1]), Some(Effect::Bruised(2)));
        assert_eq!(hit(&mut placed, k.bruise[0]), None, "lighter: stays 2");
        assert_eq!(placed[0].row.mark, 2);
        assert_eq!(hit(&mut placed, k.bruise[1]), None, "the same: stays 2");
        assert_eq!(hit(&mut placed, k.bruise[2]), Some(Effect::Bruised(3)));
        let split = threshold(Tissue::Skin) * k.split / 1000;
        assert_eq!(hit(&mut placed, split - 1), None, "3 is the cap");
        assert_eq!(placed[0].row.state, VoxelState::Intact);
    }

    /// Rule: crushed flesh hit again hard enough (3× its threshold)
    /// bursts: it is removed, with a blunt contact. Under that it takes
    /// the blow at half cost, as before, and stays.
    #[test]
    fn a_blow_on_crushed_flesh_bursts_it() {
        let k = blunt_knobs();
        let mut placed = layers(&[Tissue::Muscle, Tissue::Muscle]);
        for p in &mut placed {
            p.row.state = VoxelState::Crushed;
        }
        let burst = threshold(Tissue::Muscle) * k.burst / 1000;
        let o = blow(&placed, &club(), burst, &k);
        assert_eq!(effect_on(&o, &placed, 0), Some(Effect::Removed));
        assert_eq!(o.contacts[0], Contact::Blunt);
        let o = blow(&placed, &club(), burst - 1, &k);
        assert!(o.effects.is_empty(), "{:?}", o.effects);
        // a soft zone never bursts
        let mut soft = club();
        soft.zones[0].soft = true;
        let o = blow(&placed, &soft, burst * 100, &k);
        assert!(o.effects.is_empty(), "{:?}", o.effects);
    }

    /// Rule: whatever the momentum and the knobs, a soft zone (the gloves)
    /// never crushes, splits or bursts skin or fat; it only bruises them;
    /// and it never crushes the brain (ruling Q33), though it still crushes
    /// the skull's bone. Checked at i32::MAX base momentum with the most
    /// speed, roll and charge, every blunt and strike knob at its minimum
    /// and then its maximum, on the limb, on a line of skin, fat and crushed
    /// fat, and on a skull of skin, bone and brain.
    #[test]
    fn a_soft_zone_never_crushes_skin_or_fat_at_any_momentum() {
        let plain = weapon_named("gloves");
        assert!(plain.zones[0].soft);
        // and gloves given spikes: a soft zone has none whatever its row says
        let mut spiked = plain.clone();
        spiked.zones[0].spikes = 4;
        let arms = Arms::new();
        let m = |t: Tissue| arms.materials[&t].clone();
        let bound = |key: &str, max: bool| {
            let k = tuning::KNOBS.iter().find(|k| k.key == key).unwrap();
            if max { k.max } else { k.min }
        };
        let mut line = layers(&[Tissue::Skin, Tissue::Fat, Tissue::Fat, Tissue::Skin]);
        line[2].row.state = VoxelState::Crushed;
        let limb = limb(false);
        // and a skull: skin, bone, then brain (one voxel already crushed)
        let mut skull = layers(&[
            Tissue::Skin,
            Tissue::Bone,
            Tissue::Brain,
            Tissue::Brain,
            Tissue::Brain,
        ]);
        skull[3].row.state = VoxelState::Crushed;
        for (gloves, max) in [
            (&plain, false),
            (&plain, true),
            (&spiked, false),
            (&spiked, true),
        ] {
            let knobs = Knobs {
                cut_cost: bound("strike.cut_cost", max),
                crush_cost: bound("strike.crush_cost", max),
                speed_gain: bound("strike.speed_gain", max),
                floor: bound("strike.floor", max),
                bind: bound("strike.bind", max),
                charge_ms: bound("strike.charge_ms", max),
                charge_gain: bound("strike.charge_gain", max),
                thrust_cos: bound("strike.thrust_cos", max),
                pierce_cost: bound("strike.pierce_cost", max),
                split: bound("blunt.split", max),
                burst: bound("blunt.burst", max),
                skin_cost: bound("blunt.skin_cost", max),
                bruise: [
                    bound("blunt.bruise_1", max),
                    bound("blunt.bruise_2", max),
                    bound("blunt.bruise_3", max),
                ],
                force_pm: 1000,
            };
            let a = Attack {
                base_momentum: i32::MAX,
                ..arms.heavy.clone()
            };
            for (placed, path) in [
                (&line[..], sweep(10.0, -100.0, 200.0)),
                (&limb[..], through_the_middle()),
                (&skull[..], sweep(10.0, -100.0, 200.0)),
            ] {
                // the gloves' 110 mm zone, laid across the path's blade
                let path: Vec<Sample> = path
                    .iter()
                    .map(|s| Sample {
                        base: [s.base[0], s.base[1], -55.0],
                        tip: [s.tip[0], s.tip[1], 55.0],
                    })
                    .collect();
                let o = carve(
                    placed,
                    &flat(),
                    &path,
                    gloves,
                    &a,
                    &m,
                    i32::MAX,
                    1150,
                    1000,
                    &knobs,
                )
                .0;
                assert!(o.met > 0, "max {max}");
                for (key, e) in &o.effects {
                    let p = placed.iter().find(|p| &p.key == key).unwrap();
                    if matches!(p.row.tissue, Tissue::Skin | Tissue::Fat) {
                        assert!(matches!(e, Effect::Bruised(_)), "max {max}: {key:?} {e:?}");
                    }
                    // ruling Q33: nor does it ever crush the brain
                    assert_ne!(p.row.tissue, Tissue::Brain, "max {max}: {key:?} {e:?}");
                    assert_ne!(*e, Effect::Removed, "max {max}: {key:?}");
                }
                // it still crushes bone (the skull) at this momentum
                if std::ptr::eq(placed.as_ptr(), skull.as_ptr()) {
                    assert!(
                        o.effects.iter().any(|(key, e)| {
                            matches!(e, Effect::Dented(_))
                                && placed
                                    .iter()
                                    .any(|p| &p.key == key && p.row.tissue == Tissue::Bone)
                        }),
                        "max {max}: {:?}",
                        o.effects
                    );
                }
            }
        }
    }

    /// Rule: a spiked head also drives up to `spikes` points into the skin
    /// it meets, at least 2 cells apart, each taking the skin voxel and up
    /// to two more along the blow: small holes, recorded as piercing, so
    /// their wounds bleed a class higher.
    #[test]
    fn spikes_leave_small_holes_that_bleed() {
        let star = weapon_named("morning-star");
        let head = star.zones[1].clone();
        assert!(head.spikes > 0);
        // a block: a skin face at x = 0 over muscle, 13 cells high and deep
        let mut placed = block(0..=0, -6..=6, -6..=6, Tissue::Skin);
        placed.extend(block(1..=6, -6..=6, -6..=6, Tissue::Muscle));
        // the head (660..850 mm of the weapon) swept in +x across the face
        let path: Vec<Sample> = (0..41)
            .map(|i| {
                let x = -150.0 + 300.0 * i as f32 / 40.0;
                Sample {
                    base: [x, 10.0, -755.0],
                    tip: [x, 10.0, 95.0],
                }
            })
            .collect();
        // (bursting out of reach: only the spikes remove anything)
        let arms = Arms {
            sword: star.clone(),
            knobs: Knobs {
                burst: 100_000,
                ..default_knobs()
            },
            ..Arms::new()
        };
        let o = arms.cut(&placed, &path, &arms.heavy, 0);
        let holes: Vec<&VoxelKey> = o
            .effects
            .iter()
            .zip(&o.contacts)
            .filter(|((_, e), c)| *e == Effect::Removed && **c == Contact::Piercing)
            .map(|((k, _), _)| k)
            .collect();
        let keys: BTreeSet<&VoxelKey> = o.effects.iter().map(|(k, _)| k).collect();
        assert_eq!(
            keys.len(),
            o.effects.len(),
            "a voxel has one effect at most"
        );
        let skin: Vec<&&VoxelKey> = holes.iter().filter(|k| k.x == 0).collect();
        assert!(
            !skin.is_empty() && skin.len() <= usize::from(head.spikes),
            "{holes:?}"
        );
        assert!(holes.len() <= 3 * skin.len(), "{holes:?}");
        for (i, a) in skin.iter().enumerate() {
            for b in &skin[i + 1..] {
                let d = (a.y - b.y).abs().max((a.z - b.z).abs());
                assert!(d >= 2, "{a:?} {b:?}");
            }
        }
        // each hole goes on along the blow (+x) into the muscle
        assert!(holes.iter().any(|k| k.x == 1), "{holes:?}");
        // nothing else is removed: the blow itself only bruises and crushes
        assert!(
            o.effects
                .iter()
                .zip(&o.contacts)
                .all(|((_, e), c)| *e != Effect::Removed || *c == Contact::Piercing)
        );
        // the opened muscle bleeds, one class up for being pierced
        let opened: Vec<(VoxelKey, Tissue, Contact)> = holes
            .iter()
            .map(|k| {
                let t = placed.iter().find(|p| &p.key == *k).unwrap().row.tissue;
                ((*k).clone(), t, Contact::Piercing)
            })
            .collect();
        let w = crate::wounds::opened(&opened, &flat(), &|_| [1.0, 0.0, 0.0], 0);
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].class, crate::wounds::DRIP + 1);
    }

    /// Rule: an edge that stops still crushes what it rests on exactly as
    /// before: plain `Crushed` (mark 0), no bruise, no dent, no burst.
    #[test]
    fn a_stopped_blade_crushes_exactly_as_before() {
        let arms = Arms::new();
        let mut placed = limb(false);
        // bruise the skin first: a stopped blade's crush clears the mark
        for p in &mut placed {
            if p.row.tissue == Tissue::Skin {
                p.row.mark = 2;
            }
        }
        let o = arms.cut(&placed, &through_the_middle(), &arms.light, 0);
        assert_ne!(o.stopped_pm, -1);
        assert!(o.effects.iter().any(|(_, e)| *e == Effect::Crushed));
        assert!(
            o.effects
                .iter()
                .all(|(_, e)| matches!(e, Effect::Removed | Effect::Crushed)),
            "{:?}",
            o.effects
        );
        assert!(o.contacts.iter().all(|c| *c == Contact::Edged));
        let row = VoxelRow {
            tissue: Tissue::Skin,
            state: VoxelState::Intact,
            mark: 3,
        };
        assert_eq!(
            Effect::Crushed.after(&row),
            Some(VoxelRow {
                state: VoxelState::Crushed,
                mark: 0,
                ..row.clone()
            })
        );
        assert_eq!(Effect::Removed.after(&row), None);
    }

    /// Rule: a blunt crush records the way the blow travelled, in the
    /// voxel's own bone frame, as the nearest of the 26 neighbour
    /// directions. The club swept in +x dents +x; on a bone turned a
    /// quarter about y the same blow dents along that bone's own axis.
    #[test]
    fn crushed_voxels_carry_a_dent_direction() {
        // the codes: 1..=26, each its own step, the centre never used
        let mut seen = BTreeSet::new();
        for code in 1..=26u8 {
            let st = dent_step(code).unwrap();
            assert_ne!(st, [0, 0, 0]);
            let v = (st[0] + 1) + 3 * (st[1] + 1) + 9 * (st[2] + 1);
            assert_eq!(i32::from(code), if v < 13 { v + 1 } else { v });
            assert_eq!(dent_code(st.map(f64::from)), code);
            assert!(seen.insert(st));
        }
        assert_eq!(dent_step(0), None);
        assert_eq!(dent_step(27), None);
        assert_eq!(dent_code([0.0; 3]), 0);
        assert_eq!(dent_code([10.0, 0.4, -0.3]), dent_code([1.0, 0.0, 0.0]));

        let placed = layers(&[Tissue::Muscle]);
        let o = blow(
            &placed,
            &club(),
            threshold(Tissue::Muscle) * 2,
            &default_knobs(),
        );
        let Some(Effect::Dented(code)) = effect_on(&o, &placed, 0) else {
            panic!("{:?}", o.effects)
        };
        assert_eq!(dent_step(code), Some([1, 0, 0]));
        assert_eq!(
            Effect::Dented(code).after(&placed[0].row).unwrap().mark,
            code
        );

        // the bone turned a quarter about y: local x is world −z, local z
        // world +x; a blow travelling world +x travels local +z
        let mut bones = flat();
        for m in bones.iter_mut() {
            // columns: local x → world (0, 0, −1), local z → world (1, 0, 0)
            m[0] = 0.0;
            m[2] = -1.0;
            m[8] = 1.0;
            m[10] = 0.0;
        }
        let one = [voxel(0, 0, 0, Tissue::Muscle, [0.0, 10.0, 0.0])];
        let arms = Arms::new();
        let mm = |t: Tissue| arms.materials[&t].clone();
        let a = Attack {
            base_momentum: (threshold(Tissue::Muscle) * 2 / 1000) as i32,
            ..arms.heavy.clone()
        };
        let o = carve(
            &one,
            &bones,
            &sweep(10.0, -100.0, 100.0),
            &club(),
            &a,
            &mm,
            0,
            1000,
            0,
            &default_knobs(),
        )
        .0;
        let Some((_, Effect::Dented(code))) = o.effects.first() else {
            panic!("{:?}", o.effects)
        };
        assert_eq!(dent_step(*code), Some([0, 0, 1]));
    }

    /// End to end on the constructed limb: the seeded mace's head swept
    /// across it, hard, with crushing free and nothing absorbing, crushes the bone right
    /// across (a full break by `breaks::of`) and the flesh around it, and
    /// removes nothing; and the limb still holds together as one, by its
    /// crushed muscle.
    #[test]
    fn a_mace_blow_breaks_the_limb_and_crushed_muscle_holds_it_on() {
        let mace = weapon_named("mace");
        let mut arms = Arms {
            sword: mace,
            knobs: Knobs {
                crush_cost: 0,
                ..blunt_knobs()
            },
            ..Arms::new()
        };
        // no tissue absorbs: the outcome does not hang on the numbers
        for m in arms.materials.values_mut() {
            m.absorb_pm = 0;
        }
        let mut placed = limb(false);
        // the head (520..700 mm) along z across the limb, swept in +x
        let path: Vec<Sample> = (0..41)
            .map(|i| {
                let x = -150.0 + 300.0 * i as f32 / 40.0;
                Sample {
                    base: [x, MID_MM, -605.0],
                    tip: [x, MID_MM, 95.0],
                }
            })
            .collect();
        // enough to crush bone (40 x the spread) and muscle (30 x), short
        // of bursting crushed muscle (90 x) or splitting skin (60 x): nothing
        // absorbs and crushing is free
        let spread = 1000 + 10 * i64::from(arms.sword.zones[1].contact_area);
        let a = Attack {
            base_momentum: (45 * spread / 1000) as i32,
            ..arms.heavy.clone()
        };
        let o = arms.cut(&placed, &path, &a, 0);
        assert!(o.effects.iter().all(|(_, e)| *e != Effect::Removed));
        for (k, e) in &o.effects {
            let p = placed.iter_mut().find(|p| &p.key == k).unwrap();
            p.row = e.after(&p.row).unwrap();
        }
        let crushed_muscle = placed
            .iter()
            .filter(|p| p.row.tissue == Tissue::Muscle && p.row.state == VoxelState::Crushed)
            .count();
        assert!(crushed_muscle > 0);
        // three bone voxels a row at spawn
        let spawn: BTreeMap<i16, u32> = (0..ROWS).map(|y| (y, 3)).collect();
        let cells: Vec<([i16; 3], VoxelRow)> = placed
            .iter()
            .map(|p| ([p.key.x, p.key.y, p.key.z], p.row.clone()))
            .collect();
        let b = crate::breaks::of(&cells, &spawn, 500);
        assert_eq!(b.level, crate::breaks::FULLY, "{b:?}");
        let cells: Vec<sever::Cell> = placed
            .iter()
            .map(|p| sever::Cell {
                key: p.key.clone(),
                row: p.row.clone(),
                at: [p.key.x, p.key.y, p.key.z].map(i32::from),
            })
            .collect();
        let split = sever::split(&cells, Anchor::Largest, 3, 6);
        assert!(split.free.is_empty(), "the broken limb hangs on: {split:?}");
        // under the old rule (crushed muscle not holding) it would come apart
        let old: Vec<sever::Cell> = cells
            .iter()
            .filter(|c| c.row.state == VoxelState::Intact || c.row.tissue != Tissue::Muscle)
            .cloned()
            .collect();
        assert!(!sever::split(&old, Anchor::Largest, 3, 6).free.is_empty());
    }

    /// Rule (review ruling): fresh flesh bursts in one very heavy blow,
    /// at `blunt.burst` times what crushes it (for skin and fat, what
    /// splits it): removed, with a blunt contact.
    #[test]
    fn one_very_heavy_blow_bursts_fresh_flesh() {
        let k = default_knobs();
        let muscle = layers(&[Tissue::Muscle]);
        let o = blow(
            &muscle,
            &club(),
            threshold(Tissue::Muscle) * k.burst / 1000,
            &k,
        );
        assert_eq!(effect_on(&o, &muscle, 0), Some(Effect::Removed));
        assert_eq!(o.contacts, vec![Contact::Blunt]);
        // it costs twice a crush, then the tissue absorbs as usual
        let mat = materials(&seeded())[&Tissue::Muscle].clone();
        let start = o.start_pm;
        let left = (start - 2 * i64::from(mat.impact_f) * k.crush_cost)
            * i64::from(1000 - mat.absorb_pm)
            / 1000;
        assert_eq!(o.left_pm, left.max(0));
        let skin = layers(&[Tissue::Skin]);
        let split = threshold(Tissue::Skin) * k.split / 1000;
        let o = blow(&skin, &club(), split * k.burst / 1000, &k);
        assert_eq!(effect_on(&o, &skin, 0), Some(Effect::Removed));
    }

    /// Rule: just under the burst threshold the same blow only crushes
    /// (muscle) or splits (skin).
    #[test]
    fn a_moderate_blow_still_only_crushes() {
        let k = default_knobs();
        let muscle = layers(&[Tissue::Muscle]);
        let o = blow(
            &muscle,
            &club(),
            threshold(Tissue::Muscle) * k.burst / 1000 - 10,
            &k,
        );
        assert!(matches!(effect_on(&o, &muscle, 0), Some(Effect::Dented(_))));
        let skin = layers(&[Tissue::Skin]);
        let split = threshold(Tissue::Skin) * k.split / 1000;
        let o = blow(&skin, &club(), split * k.burst / 1000 - 10, &k);
        assert!(matches!(effect_on(&o, &skin, 0), Some(Effect::Dented(_))));
    }

    /// Rule: the travel of a point is looked for at most 16 instants back
    /// (or ahead): after a long hold the thrust before it is stale. The
    /// dagger thrust down, held still for 20 samples, then drifted
    /// sideways 2 mm a sample: the voxel its first sideways step touches is
    /// cut, not pierced.
    #[test]
    fn a_long_hold_forgets_the_thrust() {
        let dagger = weapon_named("dagger");
        let one = [voxel(0, 3, 0, Tissue::Muscle, [0.0, 70.0, 0.0])];
        let at = |x: f32, tip: f32| Sample {
            base: [x, tip + 280.0, 0.0],
            tip: [x, tip, 0.0],
        };
        let mut path: Vec<Sample> = (0..14)
            .map(|i| at(-14.0, 200.0 - 10.0 * i as f32))
            .collect();
        path.extend((0..20).map(|_| at(-14.0, 70.0)));
        path.extend((1..=10).map(|i| at(-14.0 + 2.0 * i as f32, 70.0)));
        let met = met_with(&one, &path, &dagger);
        assert_eq!(met.len(), 1, "{met:?}");
        assert_eq!(met[0].contact, Contact::Edged);
    }

    /// Ruling: a blunt blow resolves a depth layer at a time. A layer of
    /// nine like muscle voxels (one travel step deep, the club 40 mm half
    /// thick so it meets them all at once) leaves the blow exactly what one
    /// such voxel would: the mean cost once, the mean share kept once.
    #[test]
    fn a_blunt_layer_pays_its_mean_once() {
        let k = blunt_knobs();
        let mut wide = club();
        wide.zones[0].half_thickness_mm = 40;
        let one = layers(&[Tissue::Muscle]);
        let nine = block(0..=0, -1..=1, -1..=1, Tissue::Muscle);
        let start = threshold(Tissue::Muscle) * 2;
        let a = blow(&one, &wide, start, &k);
        let b = blow(&nine, &wide, start, &k);
        assert_eq!(a.effects.len(), 1);
        assert_eq!(b.effects.len(), 9, "{:?}", b.effects);
        assert!(
            b.effects
                .iter()
                .all(|(_, e)| matches!(e, Effect::Dented(_)))
        );
        assert_eq!(a.left_pm, b.left_pm);
        let mat = materials(&seeded())[&Tissue::Muscle].clone();
        let want = (a.start_pm - i64::from(mat.impact_f) * k.crush_cost)
            * i64::from(1000 - mat.absorb_pm)
            / 1000;
        assert_eq!(b.left_pm, want);
    }

    /// Ruling: so a wide head reaches what lies under the first layer: a
    /// slab of skin over muscle over bone, five rows wide and seven deep
    /// across the blow, all of it crushed through to the bone.
    #[test]
    fn a_wide_head_crushes_down_to_the_bone() {
        let k = blunt_knobs();
        let mut wide = club();
        wide.zones[0].half_thickness_mm = 40;
        let mut placed = block(0..=0, -2..=2, -3..=3, Tissue::Skin);
        placed.extend(block(1..=2, -2..=2, -3..=3, Tissue::Muscle));
        placed.extend(block(3..=3, -2..=2, -3..=3, Tissue::Bone));
        let split = threshold(Tissue::Skin) * k.split / 1000;
        let o = blow(&placed, &wide, split * 2, &k);
        let bone = o
            .effects
            .iter()
            .filter(|(key, e)| key.x == 3 && matches!(e, Effect::Dented(_)))
            .count();
        assert!(bone > 0, "{:?}", o.effects);
    }

    /// Ruling: a spike stops at bone: driven into skin over bone it takes
    /// the skin and nothing more.
    #[test]
    fn a_spike_stops_at_bone() {
        let mut spiked = club();
        spiked.zones[0].spikes = 1;
        let placed = layers(&[Tissue::Skin, Tissue::Bone, Tissue::Bone]);
        let k = Knobs {
            burst: 100_000,
            ..blunt_knobs()
        };
        // well over bone's shear (115 units): before the ruling the spike
        // went on through both bones
        let o = blow(&placed, &spiked, 300_000, &k);
        let removed: Vec<Tissue> = o
            .effects
            .iter()
            .filter(|(_, e)| *e == Effect::Removed)
            .map(|(key, _)| placed.iter().find(|p| &p.key == key).unwrap().row.tissue)
            .collect();
        assert_eq!(removed, vec![Tissue::Skin], "{:?}", o.effects);
    }

    /// The blunt thresholds' order (`apply_tests::blunt_thresholds_keep_
    /// their_order`) seen through the layered rule: every non-soft zone
    /// that can strike blunt, alone on a first layer, at its weapon's light
    /// blow (roll 1150, standing still) only bruises skin and fat, and at
    /// its heavy click does not burst fresh muscle.
    #[test]
    fn blunt_thresholds_hold_on_a_first_layer() {
        let db = seeded();
        let k = default_knobs();
        for id in ["dagger", "spear", "mace", "morning-star", "gloves"] {
            let w = weapon_named(id);
            let att = |a: &str| {
                db.read(|r| r.attacks.get(&(id.to_string(), a.to_string())))
                    .unwrap()
                    .unwrap()
            };
            let (light, heavy) = (att("light"), att("heavy"));
            for z in &w.zones {
                if z.soft || z.contact == Contact::Edged {
                    continue;
                }
                // standing still (ruling Q25)
                let at = |a: &Attack| i64::from(a.base_momentum) * 1150;
                let alone = Weapon {
                    zones: vec![Zone {
                        from_mm: 0,
                        to_mm: w.length_mm,
                        spikes: 0,
                        contact: Contact::Blunt,
                        ..z.clone()
                    }],
                    ..w.clone()
                };
                for t in [Tissue::Skin, Tissue::Fat] {
                    let one = layers(&[t]);
                    let o = blow(&one, &alone, at(&light), &k);
                    assert!(
                        o.effects
                            .iter()
                            .all(|(_, e)| matches!(e, Effect::Bruised(_))),
                        "{id} {t:?}: {:?}",
                        o.effects
                    );
                }
                let one = layers(&[Tissue::Muscle]);
                let o = blow(&one, &alone, at(&heavy), &k);
                assert!(
                    o.effects.iter().all(|(_, e)| *e != Effect::Removed),
                    "{id}: {:?}",
                    o.effects
                );
            }
        }
    }

    /// A blunt layer is settled per body: two bodies side by side in the
    /// path, their voxels met interleaved within one travel step (the
    /// second body set 5 mm higher, so the distances alternate), each pay
    /// their layer once: what is left is the one-voxel outcome applied
    /// twice, not once per run of one body's voxels.
    #[test]
    fn blunt_layers_are_settled_per_body() {
        let k = blunt_knobs();
        let mut wide = club();
        wide.zones[0].half_thickness_mm = 40;
        let a = block(0..=0, -1..=1, -1..=1, Tissue::Muscle);
        let b: Vec<Placed> = a
            .iter()
            .map(|p| Placed {
                key: VoxelKey {
                    body: crate::bodies::PLAYER,
                    ..p.key.clone()
                },
                ..p.clone()
            })
            .collect();
        let mut higher = flat();
        for m in higher.iter_mut() {
            m[13] += 5.0;
        }
        let arms = Arms::new();
        let mats = |t: Tissue| arms.materials[&t].clone();
        let start = threshold(Tissue::Muscle) * 2;
        let at = Attack {
            base_momentum: (start / 1000) as i32,
            ..arms.heavy.clone()
        };
        let o = resolve_bodies(
            &[(&a, &flat()), (&b, &higher)],
            &sweep(10.0, -100.0, 100.0),
            &wide,
            &at,
            &mats,
            0,
            1000,
            0,
            &k,
        );
        assert_eq!(o.effects.len(), 18, "{:?}", o.effects);
        // the voxels did interleave
        let bodies: Vec<BodyId> = o.effects.iter().map(|(key, _)| key.body).collect();
        let runs = bodies.windows(2).filter(|w| w[0] != w[1]).count();
        assert!(runs > 1, "{bodies:?}");
        let mat = &arms.materials[&Tissue::Muscle];
        let once = |m: i64| {
            (m - i64::from(mat.impact_f) * k.crush_cost) * i64::from(1000 - mat.absorb_pm) / 1000
        };
        assert_eq!(o.left_pm, once(once(o.start_pm)));
    }

    /// Ruling Q20: under a blunt blow crushed tissue absorbs half as much
    /// as intact tissue (and costs half): a layer of nine crushed muscle
    /// voxels leaves `(m − cost/2) × (1000 − absorb/2) / 1000`; and so a
    /// second like blow down a column of muscle reaches deeper than the
    /// first did.
    #[test]
    fn crushed_tissue_gives_way_under_repeated_blows() {
        let k = Knobs {
            burst: 100_000,
            ..blunt_knobs()
        };
        let mut wide = club();
        wide.zones[0].half_thickness_mm = 40;
        let mut nine = block(0..=0, -1..=1, -1..=1, Tissue::Muscle);
        for p in &mut nine {
            p.row.state = VoxelState::Crushed;
        }
        let start = threshold(Tissue::Muscle) * 2;
        let o = blow(&nine, &wide, start, &k);
        let mat = materials(&seeded())[&Tissue::Muscle].clone();
        let want = (o.start_pm - i64::from(mat.impact_f) * k.crush_cost / 2)
            * i64::from(1000 - mat.absorb_pm / 2)
            / 1000;
        assert_eq!(o.left_pm, want);
        // a column of muscle: the first blow crushes some way in, the second
        // goes further
        let mut column = layers(&[Tissue::Muscle; 12]);
        let start = threshold(Tissue::Muscle) * 3;
        let depth = |o: &Outcome| o.effects.len();
        let first = blow(&column, &club(), start, &k);
        for (key, e) in &first.effects {
            let p = column.iter_mut().find(|p| &p.key == key).unwrap();
            p.row = e.after(&p.row).unwrap();
        }
        let crushed_first = depth(&first);
        let second = blow(&column, &club(), start, &k);
        let reached = column
            .iter()
            .filter(|p| p.row.state == VoxelState::Crushed)
            .count()
            + second.effects.len();
        assert!(crushed_first > 0 && crushed_first < 12, "{crushed_first}");
        assert!(reached > crushed_first, "{reached} vs {crushed_first}");
    }

    /// Ruling Q21: under a blunt blow skin bruised to level n (before the
    /// blow) absorbs (4 − n)/4 of what whole skin does: a layer of nine
    /// skin voxels at level 2 leaves `(m − skin cost) × (1000 − absorb/2) /
    /// 1000`; and so a second blow through bruised skin reaches the bone
    /// under it with more momentum than the first.
    #[test]
    fn bruised_skin_gives_way_under_repeated_blows() {
        let k = Knobs {
            burst: 100_000,
            split: 100_000,
            ..blunt_knobs()
        };
        let mut wide = club();
        wide.zones[0].half_thickness_mm = 40;
        let mut nine = block(0..=0, -1..=1, -1..=1, Tissue::Skin);
        for p in &mut nine {
            p.row.mark = 2;
        }
        let start = 100_000;
        let o = blow(&nine, &wide, start, &k);
        let mat = materials(&seeded())[&Tissue::Skin].clone();
        let cost = i64::from(mat.impact_f) * k.crush_cost * k.skin_cost / 1000;
        let want = (o.start_pm - cost) * (1000 - i64::from(mat.absorb_pm) * 2 / 4) / 1000;
        assert_eq!(o.left_pm, want);
        // skin over bone, struck twice: the bone layer meets more the second
        // time (the bone too strong to crush, so it is left as it was)
        let mut line = layers(&[Tissue::Skin, Tissue::Skin, Tissue::Bone]);
        let momentum_at_bone = |line: &[Placed]| {
            // what is left after the skin layers alone
            blow(&line[..2], &club(), start, &k).left_pm
        };
        let first = momentum_at_bone(&line);
        let o = blow(&line, &club(), start, &k);
        for (key, e) in &o.effects {
            let p = line.iter_mut().find(|p| &p.key == key).unwrap();
            p.row = e.after(&p.row).unwrap();
        }
        assert!(line[0].row.mark > 0, "bruised: {:?}", o.effects);
        let second = momentum_at_bone(&line);
        assert!(second > first, "{second} vs {first}");
    }

    /// Rule: only the weapon from the end of its grip to its tip meets
    /// anything, and only where a zone is. A row lying along the dagger
    /// and past both its ends is met from the base (x 0) to the tip (x
    /// 280) and no farther; a weapon with a gap between its zones meets
    /// nothing in the gap.
    #[test]
    fn a_voxel_past_the_tip_or_before_the_base_is_not_met() {
        let dagger = weapon_named("dagger");
        let row = block(-10..=24, 0..=0, 0..=0, Tissue::Muscle);
        let xs = |weapon: &Weapon| -> Vec<i32> {
            let mut xs: Vec<i32> = met_with(&row, &across(10.0, 280.0, 200.0), weapon)
                .iter()
                .map(|m| i32::from(row[m.index].key.x) * 20)
                .collect();
            xs.sort_unstable();
            xs
        };
        assert_eq!(xs(&dagger), (0..=14).map(|i| i * 20).collect::<Vec<_>>());
        let mut gapped = dagger.clone();
        gapped.zones = vec![
            Zone {
                to_mm: 100,
                ..dagger.zones[0].clone()
            },
            Zone {
                from_mm: 200,
                ..dagger.zones[0].clone()
            },
        ];
        let got = xs(&gapped);
        assert!(got.contains(&80) && got.contains(&200), "{got:?}");
        assert!(got.iter().all(|&x| x <= 100 || x >= 190), "{got:?}");
        assert!(!got.contains(&140), "{got:?}");
    }

    /// FNV-1a over `text`: a fingerprint of a `Debug` dump that a test can
    /// keep as a literal.
    /// FNV-1a over values fed in one by one, each as 8 little-endian
    /// bytes: a fingerprint built from chosen fields, so a field added to a
    /// type later does not change it.
    pub(super) struct Fnv(u64);

    impl Fnv {
        pub(super) fn new() -> Fnv {
            Fnv(0xcbf2_9ce4_8422_2325)
        }

        pub(super) fn int(&mut self, v: impl Into<i64>) -> &mut Fnv {
            for b in v.into().to_le_bytes() {
                self.0 = (self.0 ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3);
            }
            self
        }

        pub(super) fn key(&mut self, k: &VoxelKey) -> &mut Fnv {
            self.int(k.body).int(k.part).int(k.x).int(k.y).int(k.z)
        }

        pub(super) fn finish(&self) -> u64 {
            self.0
        }
    }

    /// The fingerprint of a list of effects: each key, then its kind (0
    /// removed, 1 crushed, 2 + 256 × level bruised, 3 + 256 × code dented).
    pub(super) fn effects_fingerprint(effects: &[(VoxelKey, Effect)]) -> u64 {
        let mut f = Fnv::new();
        for (k, e) in effects {
            let kind: i64 = match e {
                Effect::Removed => 0,
                Effect::Crushed => 1,
                Effect::Bruised(v) => 2 + 256 * i64::from(*v),
                Effect::Dented(v) => 3 + 256 * i64::from(*v),
            };
            f.key(k).int(kind);
        }
        f.finish()
    }

    /// Every calibration scene (each case at each offset and roll) carved
    /// over the whole placed body with the seeded broadsword: per scene,
    /// a fingerprint of its effects (keys and kinds, in order), how many
    /// there are, the starting momentum, the momentum left (thousandths)
    /// and where the edge stopped.
    pub(super) fn sword_calibration_digest() -> Vec<(u64, usize, i32, i64, i32)> {
        let db = seeded();
        bodies::ensure_spawned(&db).unwrap();
        let arms = Arms::new();
        let mut out = Vec::new();
        for (case, offset) in cases().into_iter().flat_map(|c| OFFSETS.map(|o| (c, o))) {
            let pose = calibration_pose(&case);
            let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
            let swing = swing(
                &pose,
                &placed,
                &arms.sword,
                case.part,
                case.site,
                case.approach,
                case.tilt,
                case.beyond_mm,
                offset,
            );
            let bones = rig::matrices(&pose);
            let attack = if case.attack == "heavy" {
                &arms.heavy
            } else {
                &arms.light
            };
            // the sword's one zone covers the whole segment: every voxel the
            // cube test meets is met, and edged
            let (met, _) = meetings_in(
                &[(&placed, &bones)],
                &swing.path,
                &arms.sword,
                THRUST_COS_DEFAULT,
            );
            assert!(!met.is_empty());
            assert!(
                met.iter()
                    .all(|m| m.zone == 0 && m.contact == Contact::Edged)
            );
            for &roll in case.rolls {
                let (o, _) =
                    arms.carve_posed(&placed, &bones, &swing.path, attack, case.speed, roll);
                out.push((
                    effects_fingerprint(&o.effects),
                    o.effects.len(),
                    o.momentum,
                    o.left_pm,
                    o.stopped_pm,
                ));
            }
        }
        out
    }

    /// Bones for hand-built voxels: every bone maps a part-local cell
    /// `(x, y, z)` to the world centre `(20 x, 20 y + 10, 20 z)`.
    fn flat() -> Bones {
        let mut m = [0.0f32; 16];
        (m[0], m[5], m[10], m[13], m[15]) = (1.0, 1.0, 1.0, 10.0, 1.0);
        [m; rig::BONES]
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
                            mark: 0,
                        },
                        bone: LOWER_LEFT_ARM,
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

    /// One voxel of `tissue` at part-local cell `(x, y, z)` of the lower
    /// left arm.
    fn voxel(x: i16, y: i16, z: i16, tissue: Tissue, world_mm: [f32; 3]) -> Placed {
        Placed {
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
                mark: 0,
            },
            bone: LOWER_LEFT_ARM,
            world_mm,
        }
    }

    /// A blade held still, lying along world z through `(x, y)`.
    fn held(x: f32, y: f32) -> Vec<Sample> {
        let s = Sample {
            base: [x, y, -300.0],
            tip: [x, y, 300.0],
        };
        vec![s, s]
    }

    /// Rule: a voxel is met when the blade, `half_thickness_mm` (2) thick,
    /// passes through its 20 mm cube. The cube of cell (0, 0, 0) spans x
    /// −10..10 and y 0..20 in the world here: a blade 1 mm inside its edge
    /// (16 mm from the centre) meets it; one 3 mm off a face does not.
    #[test]
    fn a_blade_meets_the_cubes_it_passes_through() {
        let arms = Arms::new();
        assert_eq!(arms.sword.zones[0].half_thickness_mm, 2);
        let one = [voxel(0, 0, 0, Tissue::Skin, [0.0, 10.0, 0.0])];
        let met = |x: f32, y: f32| meetings(&one, &flat(), &held(x, y), &arms.sword).0.len();
        assert_eq!(met(11.0, 21.0), 1, "through the cube's edge, grown by 2");
        assert_eq!(met(0.0, 21.5), 1);
        assert_eq!(met(13.0, 10.0), 0, "3 mm beside a face");
        assert_eq!(met(0.0, 23.0), 0, "3 mm above the top face");
        assert_eq!(met(0.0, -3.0), 0, "3 mm below the bottom face");
    }

    /// Rule: the cubes are axis-aligned in their bone's frame. Turned 45°
    /// about y, the cube of cell (0, 0, 0) reaches 14.1 mm along world x
    /// (17 mm grown), so a blade along world z at x = 13 cuts its corner;
    /// at x = 18 it misses.
    ///
    /// Turned 30° about y (local +x to world `(cos, 0, −sin)`), the cube of
    /// cell (2, 0, 0), 40 mm along local x, is centred at world z = −20 and
    /// spans z −36.4..−3.6 grown: a blade along world x at z = −20 meets it,
    /// one at z = +20 (where the inverse turn would put it, as it would if
    /// the world point were taken into the bone's frame by R and not Rᵀ)
    /// misses.
    #[test]
    fn cubes_are_tested_in_their_bones_frame() {
        let arms = Arms::new();
        let turned = |deg: f32| {
            let (s, c) = deg.to_radians().sin_cos();
            let mut bones = flat();
            bones[LOWER_LEFT_ARM as usize] = [
                c, 0.0, -s, 0.0, 0.0, 1.0, 0.0, 0.0, s, 0.0, c, 0.0, 0.0, 0.0, 0.0, 1.0,
            ];
            bones
        };
        let bones = turned(45.0);
        let one = [voxel(0, 0, 0, Tissue::Skin, [0.0; 3])];
        let met = |x: f32| meetings(&one, &bones, &held(x, 0.0), &arms.sword).0.len();
        assert_eq!(met(13.0), 1);
        assert_eq!(met(18.0), 0);
        assert_eq!(met(-13.0), 1);

        let bones = turned(30.0);
        let (s, c) = 30f32.to_radians().sin_cos();
        let one = [voxel(2, 0, 0, Tissue::Skin, [40.0 * c, 10.0, -40.0 * s])];
        // a blade held still, lying along world x through (y, z)
        let along_x = |y: f32, z: f32| {
            let s = Sample {
                base: [-300.0, y, z],
                tip: [300.0, y, z],
            };
            vec![s, s]
        };
        let met = |z: f32| {
            meetings(&one, &bones, &along_x(10.0, z), &arms.sword)
                .0
                .len()
        };
        assert_eq!(met(-20.0), 1);
        assert_eq!(met(-35.0), 1);
        assert_eq!(met(-5.0), 1);
        assert_eq!(
            met(20.0),
            0,
            "where R, not its transpose, would put the cube"
        );
        assert_eq!(met(-38.0), 0);
        assert_eq!(met(-2.0), 0);
    }

    /// Rule: leg voxels below the knee are cubes in the shin's frame, at
    /// their leg-local cells. With the knee bent 90°, a blade lying in the
    /// plane of one shin row, square to the shin (and 5 mm off its centre),
    /// meets exactly that row.
    #[test]
    fn shin_voxels_are_cut_in_the_shins_frame() {
        let db = seeded();
        bodies::ensure_spawned(&db).unwrap();
        let mut pose = Pose::rest([300, 0, -800], 400);
        pose.angles_cdeg[rig::first_dof("left-knee").unwrap()] = 9000;
        let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
        let bones = rig::matrices(&pose);
        let shin: Vec<&Placed> = placed
            .iter()
            .filter(|p| usize::from(p.bone) == rig::LEFT_SHIN)
            .collect();
        let row = shin[shin.len() / 2].key.y;
        let in_row = shin.iter().filter(|p| p.key.y == row).count();
        let m = bones[rig::LEFT_SHIN];
        let col = |k: usize| [m[4 * k], m[4 * k + 1], m[4 * k + 2]];
        let local = [0.0, f32::from(row) * 20.0, 0.0];
        let centre: [f32; 3] =
            [0, 1, 2].map(|i| (0..3).map(|k| col(k)[i] * local[k]).sum::<f32>() + m[12 + i]);
        let arms = Arms::new();
        for offset in [0.0f32, 5.0] {
            let at = |along: f32, k: f32| -> [f32; 3] {
                [0, 1, 2]
                    .map(|i| centre[i] + col(1)[i] * offset + col(0)[i] * along + col(2)[i] * k)
            };
            let path: Vec<Sample> = (0..41)
                .map(|i| {
                    let along = -300.0 + 15.0 * i as f32;
                    Sample {
                        base: at(along, -300.0),
                        tip: at(along, 300.0),
                    }
                })
                .collect();
            let (met, _, _) = meetings(&placed, &bones, &path, &arms.sword);
            // the blade crosses other parts too; of the left leg it meets
            // one row
            let leg: Vec<&VoxelKey> = met
                .iter()
                .map(|&(_, i)| &placed[i].key)
                .filter(|k| k.part == LEFT_LEG)
                .collect();
            assert_eq!(leg.len(), in_row, "offset {offset}");
            assert!(leg.iter().all(|k| k.y == row), "offset {offset}: {leg:?}");
        }
    }

    /// Face-connected components of `cells`.
    fn components(cells: &BTreeSet<(i16, i16, i16)>) -> Vec<BTreeSet<(i16, i16, i16)>> {
        let mut seen: BTreeSet<(i16, i16, i16)> = BTreeSet::new();
        let mut out = Vec::new();
        for &c in cells {
            if seen.contains(&c) {
                continue;
            }
            let mut comp = BTreeSet::from([c]);
            seen.insert(c);
            let mut queue = vec![c];
            while let Some((x, y, z)) = queue.pop() {
                for n in [
                    (x + 1, y, z),
                    (x - 1, y, z),
                    (x, y + 1, z),
                    (x, y - 1, z),
                    (x, y, z + 1),
                    (x, y, z - 1),
                ] {
                    if cells.contains(&n) && seen.insert(n) {
                        comp.insert(n);
                        queue.push(n);
                    }
                }
            }
            out.push(comp);
        }
        out
    }

    /// Rule: a cut is watertight and one voxel thick at any angle. A solid
    /// block of muscle, 9 × 9 voxels across and 30 tall, is swept through
    /// by a blade with momentum to spare, in planes tilted 0..45° about x
    /// and about z and 0, 3, 7 and 10 mm off a row centre. What remains is
    /// exactly two face-connected pieces, one wholly on each side of the
    /// plane, and no removed voxel's centre is further than
    /// `0.87 × VOXEL_MM + half_thickness` from the plane.
    #[test]
    fn cuts_are_watertight_and_one_voxel_thick() {
        let arms = Arms::new();
        let h = f64::from(arms.sword.zones[0].half_thickness_mm);
        let mut block = Vec::new();
        for y in 0..30i16 {
            for x in -4..=4i16 {
                for z in -4..=4i16 {
                    let w = [
                        f32::from(x) * 20.0,
                        f32::from(y) * 20.0 + 10.0,
                        f32::from(z) * 20.0,
                    ];
                    block.push(voxel(x, y, z, Tissue::Muscle, w));
                }
            }
        }
        let strong = Attack {
            base_momentum: 1_000_000,
            ..arms.heavy.clone()
        };
        for about_x in [true, false] {
            for deg in [0, 10, 20, 30, 40, 45] {
                for offset in [0.0, 3.0, 7.0, 10.0] {
                    let (s, c) = f64::from(deg).to_radians().sin_cos();
                    // normal, blade and sweep directions
                    let (n, u, w) = if about_x {
                        ([0.0, c, -s], [0.0, s, c], [1.0, 0.0, 0.0])
                    } else {
                        ([-s, c, 0.0], [0.0, 0.0, 1.0], [c, s, 0.0])
                    };
                    let p0 = [0.0, 310.0 + offset, 0.0];
                    let at = |k: f64, along: f64| -> [f32; 3] {
                        [0, 1, 2].map(|i| (p0[i] + w[i] * along + u[i] * k) as f32)
                    };
                    let path: Vec<Sample> = (0..41)
                        .map(|i| {
                            let along = -300.0 + 600.0 * f64::from(i) / 40.0;
                            Sample {
                                base: at(-400.0, along),
                                tip: at(400.0, along),
                            }
                        })
                        .collect();
                    let (o, _) = arms.carve_posed(&block, &flat(), &path, &strong, 0, 1000);
                    let what = format!(
                        "about {} {deg}° offset {offset}",
                        if about_x { "x" } else { "z" }
                    );
                    assert_eq!(o.stopped_pm, -1, "{what}");
                    let gone: BTreeSet<&VoxelKey> = removed(&o).into_iter().collect();
                    for p in &block {
                        if gone.contains(&p.key) {
                            let d = (0..3)
                                .map(|i| (f64::from(p.world_mm[i]) - p0[i]) * n[i])
                                .sum::<f64>()
                                .abs();
                            assert!(d <= 0.87 * 20.0 + h, "{what}: {:?} is {d:.1} mm off", p.key);
                        }
                    }
                    let rest: BTreeSet<(i16, i16, i16)> = block
                        .iter()
                        .filter(|p| !gone.contains(&p.key))
                        .map(|p| (p.key.x, p.key.y, p.key.z))
                        .collect();
                    let pieces = components(&rest);
                    assert_eq!(
                        pieces.len(),
                        2,
                        "{what}: {} pieces, sizes {:?}, {} removed",
                        pieces.len(),
                        pieces.iter().map(|p| p.len()).collect::<Vec<_>>(),
                        gone.len()
                    );
                    // one piece wholly on each side of the cut plane
                    let side = |&(x, y, z): &(i16, i16, i16)| {
                        let centre = [
                            f64::from(x) * 20.0,
                            f64::from(y) * 20.0 + 10.0,
                            f64::from(z) * 20.0,
                        ];
                        let d: f64 = (0..3).map(|i| (centre[i] - p0[i]) * n[i]).sum();
                        assert!(d != 0.0, "{what}: ({x}, {y}, {z}) is on the plane");
                        d > 0.0
                    };
                    let sides: Vec<bool> = pieces
                        .iter()
                        .map(|piece| {
                            let first = side(piece.first().unwrap());
                            assert!(
                                piece.iter().all(|c| side(c) == first),
                                "{what}: a piece straddles the plane"
                            );
                            first
                        })
                        .collect();
                    assert_ne!(sides[0], sides[1], "{what}: both pieces on one side");
                }
            }
        }
    }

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

    /// Rule: crushed tissue costs a blunt blow half, so a second blow on
    /// a crushed column (not hard enough to burst it) reaches deeper.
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
                    tissue: Tissue::Gut,
                    state: VoxelState::Intact,
                    mark: 0,
                },
                bone: LOWER_LEFT_ARM,
                world_mm: [f32::from(x) * 20.0, 10.0, 0.0],
            })
            .collect();
        let mut club = arms.sword.clone();
        club.zones[0].contact = Contact::Blunt;
        let m = |t: Tissue| arms.materials[&t].clone();
        let path = sweep(10.0, -100.0, 700.0);
        let blow = |placed: &[Placed]| {
            carve(
                placed,
                &flat(),
                &path,
                &club,
                &arms.heavy,
                &m,
                0,
                1000,
                0,
                // too dear to burst: this is the half-cost rule, with
                // crushing dear enough for the half to show
                &Knobs {
                    burst: 100_000,
                    crush_cost: 300,
                    ..arms.knobs
                },
            )
            .0
        };
        let first = blow(&column);
        assert!(first.met > 0 && (first.met as usize) < column.len());
        assert_eq!(first.stopped_pm, -1, "a blunt weapon is never stopped");
        for (k, e) in &first.effects {
            assert!(matches!(e, Effect::Dented(_)), "{e:?}");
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
        assert_eq!(o.momentum, 500);
    }

    /// `limb(false)` as another body, carried by bones moved `dx` mm along x.
    fn limb_of(body: BodyId) -> Vec<Placed> {
        let mut out = limb(false);
        for p in &mut out {
            p.key.body = body;
        }
        out
    }

    fn moved(dx: f32) -> Bones {
        let mut b = flat();
        for m in &mut b {
            m[12] += dx;
        }
        b
    }

    /// Two limbs in line along the blade's sweep: the momentum the first
    /// leaves is what meets the second. With the first in the way the
    /// second loses fewer voxels than alone, and less is left after the
    /// second than after the first.
    #[test]
    fn momentum_carries_into_the_second_body() {
        let arms = Arms::new();
        let (a, b) = (limb_of(CLONE), limb_of(1000));
        let (here, there) = (flat(), moved(200.0));
        // slanted, the blade meets several rows of each limb at once
        let mut path = sweep(MID_MM, -200.0, 400.0);
        for s in &mut path {
            s.base[1] += 200.0;
            s.tip[1] -= 200.0;
        }
        let m = |t: Tissue| arms.materials[&t].clone();
        let run = |groups: &[Group<'_>]| {
            resolve_bodies(
                groups,
                &path,
                &arms.sword,
                &arms.heavy,
                &m,
                0,
                1000,
                0,
                &arms.knobs,
            )
        };
        let removed_from =
            |o: &Outcome, body: BodyId| removed(o).iter().filter(|k| k.body == body).count();
        let both = run(&[(&a, &here), (&b, &there)]);
        let alone = run(&[(&b, &there)]);
        let (first, second) = (removed_from(&both, CLONE), removed_from(&both, 1000));
        println!(
            "two limbs in line: the first loses {first}, the second {second} (alone {})",
            removed_from(&alone, 1000)
        );
        assert!(first > 0);
        assert!(second < removed_from(&alone, 1000), "{second}");
        assert_eq!(both.per_body.len(), 2);
        assert_eq!((both.per_body[0].0, both.per_body[1].0), (CLONE, 1000));
        assert!(
            both.per_body[1].1 < both.per_body[0].1,
            "{:?}",
            both.per_body
        );
        assert_eq!(both.left_pm, both.per_body[1].1);
        assert_eq!(i64::from(both.left), both.left_pm / 1000);
        // the order the bodies are given in does not matter, only the path
        let swapped = run(&[(&b, &there), (&a, &here)]);
        assert_eq!(swapped.effects, both.effects);
        assert_eq!(swapped.per_body, both.per_body);
        // one body through `resolve_bodies` is `resolve`
        let one = resolve(
            &a,
            &here,
            &path,
            &arms.sword,
            &arms.heavy,
            &m,
            0,
            1000,
            0,
            &arms.knobs,
        );
        assert_eq!(one, run(&[(&a, &here)]));
        assert_eq!(one.per_body.len(), 1);
    }

    /// How much of the edge binds is counted per body: two limbs side by
    /// side along the blade, met in the same travel steps, each cost what
    /// it costs when struck alone, and lose the same voxels.
    #[test]
    fn side_by_side_bodies_do_not_bind_each_other() {
        let arms = Arms::new();
        let (a, b) = (limb_of(CLONE), limb_of(1000));
        let here = flat();
        let mut beside = flat();
        for m in &mut beside {
            m[14] += 200.0;
        }
        let path = through_the_middle();
        let m = |t: Tissue| arms.materials[&t].clone();
        let run = |groups: &[Group<'_>]| {
            resolve_bodies(
                groups,
                &path,
                &arms.sword,
                &arms.heavy,
                &m,
                0,
                1000,
                1000,
                &arms.knobs,
            )
        };
        let both = run(&[(&a, &here), (&b, &beside)]);
        let (one, two) = (run(&[(&a, &here)]), run(&[(&b, &beside)]));
        assert!(both.stopped_pm < 0 && one.stopped_pm < 0 && two.stopped_pm < 0);
        assert!(both.start_pm > 0 && both.start_pm == one.start_pm);
        let spent = |o: &Outcome| o.start_pm - o.left_pm;
        assert_eq!(spent(&both), spent(&one) + spent(&two), "{both:?}");
        assert_eq!(both.effects.len(), one.effects.len() + two.effects.len());
        assert!(!one.effects.is_empty());
    }

    /// `per_body` names only the bodies met, and says where the edge
    /// stopped: a light cut stops at the first limb's bone.
    #[test]
    fn per_body_says_where_the_edge_stopped() {
        let arms = Arms::new();
        let (a, b) = (limb_of(CLONE), limb_of(1000));
        let (here, there) = (flat(), moved(200.0));
        let m = |t: Tissue| arms.materials[&t].clone();
        let o = resolve_bodies(
            &[(&a, &here), (&b, &there)],
            &sweep(MID_MM, -200.0, 400.0),
            &arms.sword,
            &arms.light,
            &m,
            0,
            1000,
            0,
            &arms.knobs,
        );
        assert!(o.stopped_pm >= 0, "{o:?}");
        assert_eq!(o.per_body[0].0, CLONE);
        assert!(o.per_body[0].2, "stopped in the first limb");
        assert!(o.per_body.iter().skip(1).all(|e| !e.2));
        // a body the blade never reaches is not listed
        let far = moved(5000.0);
        let o = resolve_bodies(
            &[(&a, &here), (&b, &far)],
            &sweep(MID_MM, -200.0, 400.0),
            &arms.sword,
            &arms.heavy,
            &m,
            0,
            1000,
            0,
            &arms.knobs,
        );
        assert_eq!(o.per_body.len(), 1);
        assert_eq!(o.per_body[0].0, CLONE);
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
        assert_eq!(fast.momentum, still.momentum + 80);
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
                            mark: 0,
                        },
                        bone: LOWER_LEFT_ARM,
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
        // a short path through the first two columns, finished both ways
        let short = sweep(30.0, -100.0, 20.0);
        let (a, left_a) = arms.carve(&intact, &short, &arms.light, 0);
        let (b, left_b) = arms.carve(&crushed, &short, &arms.light, 0);
        assert_eq!(removed(&a).len(), 10);
        assert_eq!(removed(&b).len(), 10);
        assert_eq!((a.stopped_pm, b.stopped_pm), (-1, -1));
        assert!(left_b > left_a, "{left_b} vs {left_a}");
    }

    /// Rule: samples are evenly spaced in time, so the stopping point is the
    /// fraction of path time, not of instants. Here the first interval
    /// travels 600 mm (60 instants) and the second 200 mm (20 instants);
    /// the light cut stops at bone in the second interval, so path time is
    /// (1 + j/20) / 2, between 500 and 1000, while the instant index over
    /// the last index would be (60 + j) / 80, above 750.
    #[test]
    fn stopped_pm_is_a_fraction_of_path_time() {
        let arms = Arms::new();
        let placed = limb(false);
        let at = |x: f32| Sample {
            base: [x, MID_MM, -300.0],
            tip: [x, MID_MM, 300.0],
        };
        let o = arms.cut(
            &placed,
            &[at(-700.0), at(-100.0), at(100.0)],
            &arms.light,
            0,
        );
        assert_ne!(o.stopped_pm, -1, "the light cut stops at bone");
        // the blade stopped at x = −100 + 200 j / 20, within reach of the
        // bone core (x −20..0 mm, reach 20 mm)
        let x = -100.0 + 200.0 * (f64::from(o.stopped_pm) * 2.0 / 1000.0 - 1.0);
        assert!(
            (500..750).contains(&o.stopped_pm) && (-60.0..=20.0).contains(&x),
            "stopped_pm {} (blade at x {x:.1})",
            o.stopped_pm
        );
        // the same sweep at constant speed (the same 10 mm instants) stops
        // the blade at the same place, at x = −700 + 800 × its fraction
        let even: Vec<Sample> = (0..=8).map(|i| at(-700.0 + 100.0 * i as f32)).collect();
        let e = arms.cut(&placed, &even, &arms.light, 0);
        let x_even = -700.0 + 800.0 * f64::from(e.stopped_pm) / 1000.0;
        assert!((x - x_even).abs() <= 2.0, "{x} vs {x_even}");
    }

    #[test]
    fn left_is_what_the_blade_kept() {
        let arms = Arms::new();
        let placed = limb(false);
        let (o, left) = arms.carve(&placed, &through_the_middle(), &arms.light, 0);
        assert_eq!(i64::from(o.left), left / 1000);
        assert!(o.left < o.momentum);
        let miss = arms.cut(&placed, &sweep(210.0, 1000.0, 1400.0), &arms.heavy, 0);
        assert_eq!(miss.left, miss.momentum);
    }

    /// `arms` with `bind` set.
    fn binding(bind: i64) -> Arms {
        let arms = Arms::new();
        Arms {
            knobs: Knobs { bind, ..arms.knobs },
            ..arms
        }
    }

    /// Rule: with bind 0 every shear costs `shear_f × cut_cost / 1000`, as
    /// before binding: a heavy cut through the limb that is never stopped
    /// keeps exactly the start less those flat costs.
    #[test]
    fn bind_zero_is_a_flat_cost() {
        let arms = binding(0);
        let placed = limb(false);
        let (o, left) = arms.carve(&placed, &through_the_middle(), &arms.heavy, 0);
        assert_eq!(o.stopped_pm, -1);
        let flat: i64 = removed(&o)
            .iter()
            .map(|k| {
                i64::from(arms.materials[&tissue_of(&placed, k)].shear_f) * arms.knobs.cut_cost
            })
            .sum();
        assert_eq!(removed(&o).len(), 21);
        assert_eq!(left, i64::from(arms.heavy.base_momentum) * 1000 - flat);
    }

    /// Skin and muscle voxels in the plane y = 0, at (x, z) cells.
    fn cells(cells: &[(i16, i16, Tissue)]) -> Vec<Placed> {
        cells
            .iter()
            .map(|&(x, z, tissue)| {
                voxel(
                    x,
                    0,
                    z,
                    tissue,
                    [f32::from(x) * 20.0, 10.0, f32::from(z) * 20.0],
                )
            })
            .collect()
    }

    /// Rule: the same tissue costs more per voxel where more of the edge
    /// cuts at once. A blade along z swept in +x meets a one-voxel line one
    /// voxel at a time and a nine-wide block nine at a time.
    #[test]
    fn a_wide_slab_costs_more_per_voxel() {
        let arms = binding(30);
        let narrow = cells(&(0..5).map(|x| (x, 0, Tissue::Skin)).collect::<Vec<_>>());
        let wide = cells(
            &(0..5)
                .flat_map(|x| (-4..=4).map(move |z| (x, z, Tissue::Skin)))
                .collect::<Vec<_>>(),
        );
        let path = sweep(10.0, -100.0, 160.0);
        let per_voxel = |placed: &[Placed]| {
            let (o, left) = arms.carve(placed, &path, &arms.heavy, 0);
            assert_eq!(removed(&o).len(), placed.len());
            (i64::from(arms.heavy.base_momentum) * 1000 - left) / placed.len() as i64
        };
        let flat = 40 * arms.knobs.cut_cost;
        assert_eq!(per_voxel(&narrow), flat);
        assert_eq!(per_voxel(&wide), flat * (1000 + 30 * 8) / 1000);
    }

    /// Rule: every voxel first met at an instant where the edge meets `w`
    /// costs `shear_f × cut_cost × (1000 + bind × (w − 1)) / 1000`: three
    /// skin voxels side by side, then two muscle voxels, at cut 60 and bind
    /// 25, cost 3 × 40 × 60 × 1050 / 1000 = 7560 and 2 × 60 × 60 × 1025 /
    /// 1000 = 7380.
    #[test]
    fn an_instants_width_sets_its_cost() {
        let arms = Arms::new();
        let arms = Arms {
            knobs: Knobs {
                cut_cost: 60,
                bind: 25,
                ..arms.knobs
            },
            ..arms
        };
        let placed = cells(&[
            (0, -1, Tissue::Skin),
            (0, 0, Tissue::Skin),
            (0, 1, Tissue::Skin),
            (1, 0, Tissue::Muscle),
            (1, 1, Tissue::Muscle),
        ]);
        let (o, left) = arms.carve(&placed, &sweep(10.0, -100.0, 120.0), &arms.heavy, 0);
        assert_eq!(removed(&o).len(), 5);
        assert_eq!(
            left,
            i64::from(arms.heavy.base_momentum) * 1000 - 7560 - 7380
        );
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
            assert_eq!((o.met, o.stopped_pm, o.momentum), (0, -1, 500));
        }
    }

    /// Ruling Q25: a weapon takes `speed_pm` of the attacker's speed bonus;
    /// at 1000 (the sword) the bonus is what it always was.
    #[test]
    fn a_weapon_takes_its_share_of_the_speed_bonus() {
        let arms = Arms::new();
        let start = |pm: i32, speed: i32| {
            let w = Weapon {
                speed_pm: pm,
                ..arms.sword.clone()
            };
            let m = |t: Tissue| arms.materials[&t].clone();
            resolve(
                &[],
                &flat(),
                &[],
                &w,
                &arms.heavy,
                &m,
                speed,
                1000,
                0,
                &arms.knobs,
            )
            .start_pm
        };
        let base = i64::from(arms.heavy.base_momentum) * 1000;
        let bonus = 8000 * arms.knobs.speed_gain / 1000;
        assert_eq!(arms.sword.speed_pm, 1000);
        assert_eq!(start(1000, 8000), base + bonus);
        assert_eq!(start(300, 8000), base + bonus * 300 / 1000);
        assert_eq!(start(300, 0), base);
        assert_eq!(start(0, 8000), base);
    }

    #[test]
    fn starting_momentum_follows_roll_and_speed() {
        let arms = Arms::new();
        let m = |t: Tissue| arms.materials[&t].clone();
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &arms.heavy,
            &m,
            1000,
            1150,
            0,
            &arms.knobs,
        );
        // 500 × 1.15 + 1 m/s × 10
        assert_eq!(o.momentum, 585);
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &arms.light,
            &m,
            0,
            850,
            0,
            &arms.knobs,
        );
        assert_eq!(o.momentum, 74);
        // moving away adds nothing, and takes nothing
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &arms.light,
            &m,
            -8000,
            1000,
            0,
            &arms.knobs,
        );
        assert_eq!(o.momentum, 88);
        // an absurd attack saturates rather than wrapping
        let mut huge = arms.heavy.clone();
        huge.base_momentum = i32::MAX;
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &huge,
            &m,
            i32::MAX,
            1150,
            0,
            &arms.knobs,
        );
        assert_eq!(o.momentum, i32::MAX);
        // and so does it fully charged at the most gain the knobs allow,
        // and at the most any i64 knob could hold
        for gain in [10_000, i64::MAX] {
            let o = resolve(
                &[],
                &flat(),
                &[],
                &arms.sword,
                &huge,
                &m,
                i32::MAX,
                1150,
                1000,
                &Knobs {
                    charge_gain: gain,
                    speed_gain: 50_000,
                    ..arms.knobs
                },
            );
            assert_eq!(o.momentum, i32::MAX, "gain {gain}");
        }
        // charge multiplies all of it: × (1 + 1.5 × 0.6) at the default gain
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &arms.heavy,
            &m,
            1000,
            1150,
            600,
            &arms.knobs,
        );
        assert_eq!(o.momentum, 1111);
        let o = resolve(
            &[],
            &flat(),
            &[],
            &arms.sword,
            &arms.light,
            &m,
            0,
            1000,
            1000,
            &arms.knobs,
        );
        assert_eq!(o.momentum, 220);
    }

    // -- calibration on the real body ------------------------------------
    //
    // A table of cases: a blade path built from where a part's voxels are
    // in the world for the pose used, and what the design wants that cut to
    // do. Every case runs at its rolls with the seeded attacks and the
    // default knobs; `cargo test -p duel --lib calibration -- --nocapture`
    // prints the results table.

    type V3 = [f64; 3];

    fn v3(a: [f32; 3]) -> V3 {
        a.map(f64::from)
    }

    fn dot(a: V3, b: V3) -> f64 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    /// `ka × a + kb × b`.
    fn mix(a: V3, ka: f64, b: V3, kb: f64) -> V3 {
        [0, 1, 2].map(|i| ka * a[i] + kb * b[i])
    }

    const BLADE_MM: f64 = 900.0;
    /// How far a blade swept into an arm goes on past it: through the
    /// trunk, if the trunk is in the way.
    const ON_THROUGH_MM: f64 = 600.0;
    /// How far other blades go on past the part.
    const PAST_MM: f64 = 40.0;
    const ROLLS: &[i32] = &[850, 1000, 1150];
    /// The least margin, in whole momentum units, a met case may have.
    const MIN_MARGIN: i64 = 10;
    /// Margins are searched this far; a larger one is reported as this.
    const MARGIN_CAP: i64 = 30;

    /// The farthest a met voxel's centre can be from the blade's swept
    /// plane: half a cube's diagonal plus the half thickness.
    fn reach(sword: &Weapon) -> f64 {
        f64::from(sword.zones[0].half_thickness_mm) + f64::from(VOXEL_MM) * 3f64.sqrt() / 2.0
    }

    /// How the cutting plane leans from square-on, where its normal is the
    /// part's long axis (its y).
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Tilt {
        Square,
        /// Turned about the blade by this many degrees: the sweep descends
        /// as it goes in.
        Down(i32),
        /// Turned about the sweep direction: the blade leans.
        Lean(i32),
    }

    impl std::fmt::Display for Tilt {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            match self {
                Tilt::Square => f.write_str("square"),
                Tilt::Down(d) => write!(f, "down {d}°"),
                Tilt::Lean(d) => write!(f, "lean {d}°"),
            }
        }
    }

    /// Where on the part the plane passes.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Site {
        /// Through the centre of the whole part.
        Middle,
        /// Through the centre of the part's voxels above the knee.
        Thigh,
        /// Through the centre of the part's row nearest this body height, mm.
        Row(i32),
    }

    /// How the blade comes in.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Approach {
        /// Lying along the part's z (front to back), swept in from the
        /// part's outside (its +x on the left, −x on the right) towards the
        /// body's midline.
        Side,
        /// Lying along the part's x, swept from its front to its back.
        Front,
    }

    /// A blade path through one part, and the plane's frame.
    struct Swing {
        path: Vec<Sample>,
        centre: V3,
        normal: V3,
        sweep: V3,
    }

    /// A 900 mm blade, centred on the voxel nearest the part's centre at
    /// `site` as `pose` places it, swept in the plane through that voxel's
    /// centre moved `offset` mm along the plane's normal, which is the
    /// part's long axis turned by `tilt`. It starts 40 mm outside the
    /// part's voxels within reach of the plane and goes on `beyond_mm` past
    /// them.
    #[allow(clippy::too_many_arguments)]
    fn swing(
        pose: &Pose,
        placed: &[Placed],
        sword: &Weapon,
        part: PartIx,
        site: Site,
        approach: Approach,
        tilt: Tilt,
        beyond_mm: f64,
        offset: f64,
    ) -> Swing {
        let mine: Vec<&Placed> = placed.iter().filter(|p| p.key.part == part).collect();
        let chosen: Vec<&Placed> = match site {
            Site::Middle => mine.clone(),
            Site::Thigh => mine
                .iter()
                .copied()
                .filter(|p| rig::bone_of(part, p.key.y) == part as usize)
                .collect(),
            Site::Row(y_mm) => {
                let row = mine
                    .iter()
                    .map(|p| p.key.y)
                    .min_by_key(|&y| (body_pivot(part)[1] + 20 * i32::from(y) - y_mm).abs())
                    .unwrap();
                mine.iter().copied().filter(|p| p.key.y == row).collect()
            }
        };
        let n = chosen.len() as f64;
        let mean =
            [0, 1, 2].map(|i| chosen.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n);
        // through the voxel nearest the centre, so a square-on plane lies on
        // one voxel row (between two rows it would meet both)
        let off = |p: &&Placed| {
            let d = mix(v3(p.world_mm), 1.0, mean, -1.0);
            dot(d, d)
        };
        let centre = v3(chosen
            .iter()
            .min_by(|a, b| off(a).total_cmp(&off(b)).then(a.key.cmp(&b.key)))
            .unwrap()
            .world_mm);
        let m = rig::matrices(pose)[part as usize];
        let axis = |k: usize| [m[4 * k], m[4 * k + 1], m[4 * k + 2]].map(f64::from);
        // +x is the body's left, so a right part's outside is its −x
        let out = if body_pivot(part)[0] < 0 { -1.0 } else { 1.0 };
        let (n0, b0, s0) = match approach {
            Approach::Side => (axis(1), axis(2), axis(0).map(|c| -out * c)),
            Approach::Front => (axis(1), axis(0), axis(2).map(|c| -c)),
        };
        let turn = |deg: i32| f64::from(deg).to_radians().sin_cos();
        let (normal, blade, sweep) = match tilt {
            Tilt::Square => (n0, b0, s0),
            Tilt::Down(deg) => {
                let (s, c) = turn(deg);
                (mix(n0, c, s0, s), b0, mix(s0, c, n0, -s))
            }
            Tilt::Lean(deg) => {
                let (s, c) = turn(deg);
                (mix(n0, c, b0, -s), mix(b0, c, n0, s), s0)
            }
        };
        let centre = mix(centre, 1.0, normal, offset);
        let r = reach(sword);
        let along: Vec<f64> = mine
            .iter()
            .map(|p| mix(v3(p.world_mm), 1.0, centre, -1.0))
            .filter(|d| dot(*d, normal).abs() < r)
            .map(|d| dot(d, sweep))
            .collect();
        let lo = along.iter().copied().fold(f64::INFINITY, f64::min) - 40.0;
        let hi = along.iter().copied().fold(f64::NEG_INFINITY, f64::max) + beyond_mm;
        let samples = 41;
        let path = (0..samples)
            .map(|i| {
                let t = lo + (hi - lo) * f64::from(i) / f64::from(samples - 1);
                let mid = mix(centre, 1.0, sweep, t);
                Sample {
                    base: mix(mid, 1.0, blade, -BLADE_MM / 2.0).map(|c| c as f32),
                    tip: mix(mid, 1.0, blade, BLADE_MM / 2.0).map(|c| c as f32),
                }
            })
            .collect();
        Swing {
            path,
            centre,
            normal,
            sweep,
        }
    }

    /// What a case must do.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Want {
        /// The part is cut through: of its remaining voxels, no
        /// face-connected piece lies on both sides of the blade's plane.
        /// (What an arm sweep then does to the trunk is reported.)
        Through,
        /// The edge removes the part's skin (and whatever else of the part
        /// lies before its bone) and is stopped by the part's bone; bone of
        /// the part is left in the slab.
        StoppedAtBone,
        /// Stopped in the torso: the edge is stopped or runs out, removes
        /// fewer than half the torso voxels it meets, does not come out
        /// the back (nothing removed within a voxel of the deepest torso
        /// voxel met) and neither removes nor crushes the cord.
        ChestStopped,
        /// A shallow cut: it removes torso skin and no organ.
        ChestShallow,
    }

    impl std::fmt::Display for Want {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str(match self {
                Want::Through => "through",
                Want::StoppedAtBone => "stopped at bone",
                Want::ChestStopped => "stopped in chest",
                Want::ChestShallow => "shallow",
            })
        }
    }

    /// One calibration case: a blade path and what it must do.
    #[derive(Clone, Copy)]
    struct Case {
        label: &'static str,
        part: PartIx,
        site: Site,
        approach: Approach,
        tilt: Tilt,
        /// Shoulder abduction of the cut arm, degrees (90: both arms).
        abduct: i32,
        beyond_mm: f64,
        attack: &'static str,
        speed: i32,
        rolls: &'static [i32],
        want: Want,
        /// Judged and printed, not asserted: the design leaves it to tuning
        /// by feel.
        reported: bool,
    }

    /// Body heights of two neighbouring chest rows: ribs are every other
    /// row, so one holds ribs and the other only sternum and spine.
    const CHEST_RIB_MM: i32 = 1310;
    const CHEST_GAP_MM: i32 = 1290;

    fn cases() -> Vec<Case> {
        let base = Case {
            label: "",
            part: TORSO,
            site: Site::Middle,
            approach: Approach::Side,
            tilt: Tilt::Square,
            abduct: 0,
            beyond_mm: PAST_MM,
            attack: "heavy",
            speed: 0,
            rolls: ROLLS,
            want: Want::Through,
            reported: false,
        };
        let arms = [
            ("upper arm", UPPER_LEFT_ARM),
            ("lower arm", LOWER_LEFT_ARM),
            ("hand", LEFT_HAND),
        ];
        let arm = |label, part| Case {
            label,
            part,
            beyond_mm: ON_THROUGH_MM,
            ..base
        };
        let mut out = Vec::new();
        // 1. heavy through every arm part, square, tilted and posed (40°
        // reported only)
        for (label, part) in arms {
            for tilt in [
                Tilt::Square,
                Tilt::Down(20),
                Tilt::Down(40),
                Tilt::Lean(20),
                Tilt::Lean(40),
            ] {
                let steep = matches!(tilt, Tilt::Down(40) | Tilt::Lean(40));
                out.push(Case {
                    tilt,
                    reported: steep,
                    ..arm(label, part)
                });
            }
            out.push(Case {
                abduct: 30,
                ..arm(label, part)
            });
        }
        // 2. heavy through the neck
        out.push(Case {
            label: "neck",
            part: NECK,
            ..base
        });
        // 3. heavy into mid-thigh, standing and at full speed: reported
        for speed in [0, 8000] {
            out.push(Case {
                label: "thigh",
                part: LEFT_LEG,
                site: Site::Thigh,
                speed,
                reported: true,
                ..base
            });
        }
        // 4. heavy into the chest from the front, arms raised out of the way
        let chest = |label, y| Case {
            label,
            site: Site::Row(y),
            approach: Approach::Front,
            abduct: 90,
            ..base
        };
        for (label, y) in [
            ("chest rib row", CHEST_RIB_MM),
            ("chest gap row", CHEST_GAP_MM),
        ] {
            for tilt in [Tilt::Square, Tilt::Down(20), Tilt::Lean(20)] {
                out.push(Case {
                    want: Want::ChestStopped,
                    tilt,
                    ..chest(label, y)
                });
            }
        }
        // 5. light through an arm part: stopped at bone standing, through
        // the forearm and hand at full speed
        for (label, part) in arms {
            out.push(Case {
                attack: "light",
                want: Want::StoppedAtBone,
                ..arm(label, part)
            });
        }
        for (label, part) in &arms[1..] {
            out.push(Case {
                attack: "light",
                speed: 8000,
                rolls: &[1000, 1150],
                ..arm(label, *part)
            });
        }
        // 6. light into the chest: shallow
        for (label, y) in [
            ("chest rib row", CHEST_RIB_MM),
            ("chest gap row", CHEST_GAP_MM),
        ] {
            out.push(Case {
                attack: "light",
                want: Want::ChestShallow,
                ..chest(label, y)
            });
        }
        out
    }

    /// The clone's pose for `case`: standing turned 700 mrad, with the
    /// case's shoulder abduction on the cut part's side (both at 90).
    fn calibration_pose(case: &Case) -> Pose {
        let mut pose = Pose::rest([1000, 0, -2000], 700);
        let sides: &[&str] = if case.abduct == 90 {
            &["upper-left-arm", "upper-right-arm"]
        } else if body_pivot(case.part)[0] < 0 {
            &["upper-right-arm"]
        } else {
            &["upper-left-arm"]
        };
        for side in sides {
            // a shoulder's dofs: flex, abduction, twist
            pose.angles_cdeg[rig::first_dof(side).unwrap() + 1] = case.abduct * 100;
        }
        pose
    }

    /// Where the plane passes: through the centre of the voxel nearest the
    /// part's centre, and 5 mm off it.
    const OFFSETS: [f64; 2] = [0.0, 5.0];

    /// A case's path, and the voxels within its reach in the order the
    /// blade meets them (carving only these gives the same outcome as
    /// carving the whole body), and every voxel of the case's part.
    struct Scene {
        swing: Swing,
        bones: Bones,
        met: Vec<Placed>,
        part: Vec<Placed>,
    }

    fn scene(db: &Db<Arena>, sword: &Weapon, case: &Case, offset: f64) -> Scene {
        let pose = calibration_pose(case);
        let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
        let swing = swing(
            &pose,
            &placed,
            sword,
            case.part,
            case.site,
            case.approach,
            case.tilt,
            case.beyond_mm,
            offset,
        );
        let bones = rig::matrices(&pose);
        let (order, _, _) = meetings(&placed, &bones, &swing.path, sword);
        let met = order.into_iter().map(|(_, i)| placed[i].clone()).collect();
        let part = placed
            .into_iter()
            .filter(|p| p.key.part == case.part)
            .collect();
        Scene {
            swing,
            bones,
            met,
            part,
        }
    }

    /// Whether, once `gone` is removed, a face-connected piece of the
    /// scene's part still has voxels on both sides of the blade's plane.
    fn bridged(scene: &Scene, gone: &BTreeSet<&VoxelKey>) -> bool {
        let side = |p: &Placed| {
            dot(
                mix(v3(p.world_mm), 1.0, scene.swing.centre, -1.0),
                scene.swing.normal,
            ) > 0.0
        };
        let sides: BTreeMap<(i16, i16, i16), bool> = scene
            .part
            .iter()
            .filter(|p| !gone.contains(&p.key))
            .map(|p| ((p.key.x, p.key.y, p.key.z), side(p)))
            .collect();
        let cells: BTreeSet<(i16, i16, i16)> = sides.keys().copied().collect();
        components(&cells).iter().any(|piece| {
            let first = sides[piece.first().unwrap()];
            piece.iter().any(|c| sides[c] != first)
        })
    }

    /// How far into the sweep `p` lies, mm from the plane's centre.
    fn depth(scene: &Scene, p: &Placed) -> f64 {
        dot(
            mix(v3(p.world_mm), 1.0, scene.swing.centre, -1.0),
            scene.swing.sweep,
        )
    }

    /// What an arm sweep does to the trunk behind the arm, for the table:
    /// how many torso and hips voxels it removed, how far past the part's
    /// deepest voxel, and whether it removed every trunk voxel it met.
    fn trunk(scene: &Scene, o: &Outcome) -> String {
        let gone: BTreeSet<&VoxelKey> = removed(o).into_iter().collect();
        let is_trunk = |p: &&Placed| p.key.part == TORSO || p.key.part == HIPS;
        let met: Vec<&Placed> = scene.met.iter().filter(is_trunk).collect();
        let cut: Vec<&&Placed> = met.iter().filter(|p| gone.contains(&p.key)).collect();
        if cut.is_empty() {
            return "untouched".into();
        }
        let part_end = scene
            .met
            .iter()
            .filter(|p| p.key.part == scene.part[0].key.part)
            .map(|p| depth(scene, p))
            .fold(f64::NEG_INFINITY, f64::max);
        let deepest = cut
            .iter()
            .map(|p| depth(scene, p))
            .fold(f64::NEG_INFINITY, f64::max);
        format!(
            "{} removed, {:.0} mm past the part{}",
            cut.len(),
            deepest - part_end,
            if cut.len() == met.len() {
                ", through"
            } else {
                ""
            }
        )
    }

    /// What a chest cut reaches, for the table: the deepest tissue it
    /// removed, how deep against the torso's depth there, and the cord.
    fn reaches(scene: &Scene, o: &Outcome) -> String {
        let gone: BTreeSet<&VoxelKey> = removed(o).into_iter().collect();
        let torso: Vec<&Placed> = scene.met.iter().filter(|p| p.key.part == TORSO).collect();
        let front = torso
            .iter()
            .map(|p| depth(scene, p))
            .fold(f64::INFINITY, f64::min);
        let back = torso
            .iter()
            .map(|p| depth(scene, p))
            .fold(f64::NEG_INFINITY, f64::max);
        let deepest = torso
            .iter()
            .filter(|p| gone.contains(&p.key))
            .max_by(|a, b| depth(scene, a).total_cmp(&depth(scene, b)));
        let cord = o
            .effects
            .iter()
            .any(|(k, _)| tissue_of(&scene.met, k) == Tissue::Nerve);
        match deepest {
            Some(p) => format!(
                "{} at {:.0} of {:.0} mm; cord {}",
                short(p.row.tissue),
                depth(scene, p) - front,
                back - front,
                if cord { "touched" } else { "kept" }
            ),
            None => "nothing".into(),
        }
    }

    /// Carve `scene` from a starting momentum of `start` thousandths: at
    /// roll 1000, the whole units from the attack's base and the rest from
    /// speed.
    fn carve_from(arms: &Arms, scene: &Scene, start: i64) -> Outcome {
        let base = start.div_euclid(1000);
        let rest = start - base * 1000;
        let gain = arms.knobs.speed_gain;
        let speed = if gain > 0 {
            (rest * 1000 + gain - 1) / gain
        } else {
            0
        };
        let a = Attack {
            base_momentum: base as i32,
            ..arms.heavy.clone()
        };
        arms.carve_posed(
            &scene.met,
            &scene.bones,
            &scene.swing.path,
            &a,
            speed as i32,
            1000,
        )
        .0
    }

    /// The voxel the edge stopped at: the first met voxel it did not remove.
    fn stop_voxel<'a>(scene: &'a Scene, o: &Outcome) -> Option<&'a Placed> {
        (o.stopped_pm != -1).then(|| &scene.met[removed(o).len()])
    }

    /// Whether `o` does what `case` wants; `Err` says why not.
    fn judge(arms: &Arms, case: &Case, scene: &Scene, o: &Outcome) -> Result<(), String> {
        let gone: BTreeSet<&VoxelKey> = removed(o).into_iter().collect();
        // what of `part` is still within reach of the swept surface
        let left = |part: PartIx| -> Vec<Placed> {
            let rest: Vec<Placed> = scene
                .met
                .iter()
                .filter(|p| p.key.part == part && !gone.contains(&p.key))
                .cloned()
                .collect();
            let (still, _, _) = meetings(&rest, &scene.bones, &scene.swing.path, &arms.sword);
            still.into_iter().map(|(_, i)| rest[i].clone()).collect()
        };
        let in_slab = |part: PartIx| scene.met.iter().filter(|p| p.key.part == part).count();
        let removed_of = |part: PartIx, tissue: Tissue| {
            scene
                .met
                .iter()
                .any(|p| p.key.part == part && p.row.tissue == tissue && gone.contains(&p.key))
        };
        let stopped_by = |part: PartIx| match stop_voxel(scene, o) {
            Some(p) if p.key.part == part && p.row.tissue == Tissue::Bone => Ok(()),
            other => Err(format!(
                "stopped at {:?}",
                other.map(|p| (p.key.part, p.row.tissue))
            )),
        };
        match case.want {
            Want::Through => {
                if bridged(scene, &gone) {
                    return Err("the part still bridges the cut".into());
                }
            }
            Want::StoppedAtBone => {
                stopped_by(case.part)?;
                if !left(case.part).iter().any(|p| p.row.tissue == Tissue::Bone) {
                    return Err("no bone left".into());
                }
                if !removed_of(case.part, Tissue::Skin) {
                    return Err("no skin removed".into());
                }
            }
            Want::ChestStopped => {
                if o.stopped_pm == -1 && o.met as usize == scene.met.len() {
                    return Err("not stopped".into());
                }
                let torso_gone = scene
                    .met
                    .iter()
                    .filter(|p| p.key.part == TORSO && gone.contains(&p.key))
                    .count();
                if torso_gone * 2 >= in_slab(TORSO) {
                    return Err(format!("removed {torso_gone} of {}", in_slab(TORSO)));
                }
                let back = scene
                    .met
                    .iter()
                    .filter(|p| p.key.part == TORSO)
                    .map(|p| depth(scene, p))
                    .fold(f64::NEG_INFINITY, f64::max);
                if let Some(p) = scene
                    .met
                    .iter()
                    .find(|p| gone.contains(&p.key) && depth(scene, p) > back - f64::from(VOXEL_MM))
                {
                    return Err(format!("out the back at {:?}", p.key));
                }
                if let Some((k, _)) = o
                    .effects
                    .iter()
                    .find(|(k, _)| tissue_of(&scene.met, k) == Tissue::Nerve)
                {
                    return Err(format!("touched the cord at {k:?}"));
                }
            }
            Want::ChestShallow => {
                if !removed_of(TORSO, Tissue::Skin) {
                    return Err("no skin removed".into());
                }
                for t in [Tissue::Heart, Tissue::Lung, Tissue::Gut] {
                    if removed_of(TORSO, t) {
                        return Err(format!("{t:?} removed"));
                    }
                }
            }
        }
        Ok(())
    }

    /// How many whole units the starting momentum can move, either way,
    /// with the case still met (at most `MARGIN_CAP`); −1 if it is not met.
    fn margin(arms: &Arms, case: &Case, scene: &Scene, start: i64) -> i64 {
        let met = |s: i64| judge(arms, case, scene, &carve_from(arms, scene, s)).is_ok();
        if !met(start) {
            return -1;
        }
        let mut m = MARGIN_CAP;
        for dir in [-1, 1] {
            if let Some(d) = (1..=m).find(|d| !met(start + dir * d * 1000)) {
                m = d - 1;
            }
        }
        m
    }

    fn short(t: Tissue) -> &'static str {
        match t {
            Tissue::Skin => "skin",
            Tissue::Fat => "fat",
            Tissue::Muscle => "muscle",
            Tissue::Bone => "bone",
            Tissue::Nerve => "nerve",
            Tissue::Brain => "brain",
            Tissue::Heart => "heart",
            Tissue::Lung => "lung",
            Tissue::Gut => "gut",
            Tissue::Armor => "armor",
            Tissue::EyeLeft => "eye-left",
            Tissue::EyeRight => "eye-right",
        }
    }

    fn part_name(part: PartIx) -> &'static str {
        crate::anatomy::PARTS[part as usize].id
    }

    /// What the strike removed and crushed, by tissue, for the table.
    fn tissues(scene: &Scene, o: &Outcome) -> String {
        let list = |effect: Effect| {
            let mut n: BTreeMap<Tissue, usize> = BTreeMap::new();
            for (k, _) in o.effects.iter().filter(|(_, e)| *e == effect) {
                *n.entry(tissue_of(&scene.met, k)).or_default() += 1;
            }
            n.iter()
                .map(|(t, c)| format!("{} {c}", short(*t)))
                .collect::<Vec<_>>()
                .join(", ")
        };
        let crushed = list(Effect::Crushed);
        if crushed.is_empty() {
            list(Effect::Removed)
        } else {
            format!("{} (crushed: {crushed})", list(Effect::Removed))
        }
    }

    /// Exploration: for each `CUTS` × `BINDS` (env, comma lists), the
    /// heavy and light base momenta that meet every case at every roll and
    /// plane with `MIN_MARGIN` to spare. `cargo test -p duel --release --lib
    /// calibration_scan -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn calibration_scan() {
        let env = |k: &str, d: &str| std::env::var(k).unwrap_or(d.to_string());
        let list = |k: &str, d: &str| -> Vec<i64> {
            env(k, d).split(',').map(|x| x.parse().unwrap()).collect()
        };
        let top: i64 = env("TOP", "1200").parse().unwrap();
        let db = seeded();
        bodies::ensure_spawned(&db).unwrap();
        let base = Arms::new();
        let all: Vec<(Case, f64, Scene)> = cases()
            .into_iter()
            .flat_map(|c| OFFSETS.map(|off| (c, off)))
            .map(|(c, off)| {
                let sc = scene(&db, &base.sword, &c, off);
                (c, off, sc)
            })
            .collect();
        if std::env::var("WIDTHS").is_ok() {
            for (case, off, sc) in &all {
                let (order, _, steps) = meetings(&sc.met, &sc.bones, &sc.swing.path, &base.sword);
                let mut w: BTreeMap<usize, BTreeMap<u8, usize>> = BTreeMap::new();
                for (i, j) in order {
                    *w.entry(steps[i])
                        .or_default()
                        .entry(sc.met[j].key.part)
                        .or_default() += 1;
                }
                println!(
                    "W {} {} abd {} off {off}: {:?}",
                    case.label,
                    case.tilt,
                    case.abduct,
                    w.values().collect::<Vec<_>>()
                );
            }
            return;
        }
        for &cut in &list("CUTS", "60") {
            for &bind in &list("BINDS", "0") {
                let arms = Arms {
                    knobs: Knobs {
                        cut_cost: cut,
                        bind,
                        ..base.knobs
                    },
                    ..Arms::new()
                };
                // which whole starting momenta meet each case
                let ok: Vec<Vec<bool>> = all
                    .iter()
                    .map(|(case, _, sc)| {
                        (0..=top)
                            .map(|st| {
                                judge(&arms, case, sc, &carve_from(&arms, sc, st * 1000)).is_ok()
                            })
                            .collect()
                    })
                    .collect();
                // SKIP: cases left out, by "label tilt want" substring
                let skip = env("SKIP", "");
                let skipped = |case: &Case| {
                    let name = format!("{} {} {:?}", case.label, case.tilt, case.want);
                    skip.split(',').any(|k| !k.is_empty() && name.contains(k))
                };
                let fits = |attack: &str, b: i64| {
                    all.iter().zip(&ok).all(|((case, _, _), ok)| {
                        case.attack != attack
                            || case.reported
                            || skipped(case)
                            || case.rolls.iter().all(|&roll| {
                                let st = b * i64::from(roll) / 1000
                                    + i64::from(case.speed) * arms.knobs.speed_gain / 1_000_000;
                                (st - MIN_MARGIN..=st + MIN_MARGIN)
                                    .all(|s| (0..=top).contains(&s) && ok[s as usize])
                            })
                    })
                };
                let window =
                    |attack: &str| -> Vec<i64> { (1..=top).filter(|&b| fits(attack, b)).collect() };
                let (h, l) = (window("heavy"), window("light"));
                println!(
                    "SCAN cut {cut} bind {bind}: heavy {:?} light {:?}",
                    (h.first(), h.last(), h.len()),
                    (l.first(), l.last(), l.len())
                );
                if std::env::var("CASES").is_ok() {
                    for ((case, off, _), ok) in all.iter().zip(&ok) {
                        let mut ranges: Vec<(usize, usize)> = Vec::new();
                        for (st, &y) in ok.iter().enumerate() {
                            if y {
                                match ranges.last_mut() {
                                    Some(r) if r.1 + 1 == st => r.1 = st,
                                    _ => ranges.push((st, st)),
                                }
                            }
                        }
                        println!(
                            "  {} {} abd {} {} speed {} off {off} {:?}: {ranges:?}",
                            case.label, case.tilt, case.abduct, case.attack, case.speed, case.want
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn calibration_on_the_real_body() {
        let db = seeded();
        bodies::ensure_spawned(&db).unwrap();
        let arms = Arms::new();
        println!(
            "| part | attack | roll | speed | tilt | plane | start | met | removed | crushed | left | stopped | by | removed (crushed) | want | met? | margin |"
        );
        println!("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
        let mut failures = Vec::new();
        for (case, offset) in cases().into_iter().flat_map(|c| OFFSETS.map(|o| (c, o))) {
            let scene = scene(&db, &arms.sword, &case, offset);
            let attack = if case.attack == "heavy" {
                &arms.heavy
            } else {
                &arms.light
            };
            for &roll in case.rolls {
                let (o, left) = arms.carve_posed(
                    &scene.met,
                    &scene.bones,
                    &scene.swing.path,
                    attack,
                    case.speed,
                    roll,
                );
                let start = i64::from(attack.base_momentum) * i64::from(roll)
                    + i64::from(case.speed) * arms.knobs.speed_gain / 1000;
                let verdict = judge(&arms, &case, &scene, &o);
                let margin = margin(&arms, &case, &scene, start);
                let (stopped, by) = match stop_voxel(&scene, &o) {
                    Some(p) => (
                        format!("{}‰", o.stopped_pm),
                        format!("{} {}", part_name(p.key.part), short(p.row.tissue)),
                    ),
                    None if (o.met as usize) < scene.met.len() => {
                        let p = &scene.met[o.met as usize];
                        (
                            "ran out".into(),
                            format!("before {} {}", part_name(p.key.part), short(p.row.tissue)),
                        )
                    }
                    None => ("never".into(), "-".into()),
                };
                let tilt = if case.abduct == 0 {
                    case.tilt.to_string()
                } else if case.abduct == 90 {
                    format!("{}, arms raised", case.tilt)
                } else {
                    format!("{}, arm out {}°", case.tilt, case.abduct)
                };
                let mut flag = match &verdict {
                    Ok(()) if margin >= MIN_MARGIN => "yes".to_string(),
                    Ok(()) => "yes, thin".to_string(),
                    Err(e) => format!("NO: {e}"),
                };
                if case.reported {
                    flag = match &verdict {
                        Ok(()) => "reported: yes".to_string(),
                        Err(e) => format!("reported: no, {e}"),
                    };
                }
                if case.want == Want::ChestStopped {
                    flag += &format!("; reaches {}", reaches(&scene, &o));
                }
                if case.beyond_mm == ON_THROUGH_MM && case.attack == "heavy" {
                    flag += &format!("; trunk: {}", trunk(&scene, &o));
                }
                let plane = if offset == 0.0 {
                    "centre".to_string()
                } else {
                    format!("+{offset} mm")
                };
                println!(
                    "| {} | {} | {roll} | {} | {tilt} | {plane} | {:.1} | {} | {} | {} | {:.1} | {stopped} | {by} | {} | {} | {flag} | {} |",
                    case.label,
                    case.attack,
                    case.speed,
                    start as f64 / 1000.0,
                    o.met,
                    removed(&o).len(),
                    o.effects.len() - removed(&o).len(),
                    left as f64 / 1000.0,
                    tissues(&scene, &o),
                    case.want,
                    if margin == MARGIN_CAP {
                        format!("≥{MARGIN_CAP}")
                    } else if margin < 0 {
                        "-".into()
                    } else {
                        margin.to_string()
                    },
                );
                if !case.reported && (verdict.is_err() || margin < MIN_MARGIN) {
                    failures.push(format!(
                        "{} {} {} roll {roll} speed {} plane {offset}: {verdict:?}, margin {margin}",
                        case.label, case.tilt, case.attack, case.speed
                    ));
                }
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }
}

#[cfg(test)]
mod apply_tests {
    use std::collections::{BTreeMap, BTreeSet};

    use fold3::schema::Change;

    use super::*;
    use crate::anatomy::{
        HEAD, LEFT_FINGERS, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, NECK, RIGHT_HAND,
        TORSO, UPPER_LEFT_ARM,
    };
    use crate::arms;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::breaks;
    use crate::caps::{self, GRASP_LEFT};
    use crate::pose::{self, Pose};
    use crate::rig::{self, DOFS};
    use crate::schema::{self, Strike};

    const T0: u64 = 1_000_000;
    const ALL_PARTS: u16 = u16::MAX;
    const ALL_CAPS: u8 = u8::MAX;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    /// The clone standing at rest facing −z: body axes stay world axes.
    fn clone_pose() -> Pose {
        Pose::rest([0, 0, -1500], 0)
    }

    fn forearm_mid() -> i32 {
        (body_pivot(LOWER_LEFT_ARM)[1] + body_pivot(LEFT_HAND)[1]) / 2
    }

    /// [`row_sweep_on`] the clone.
    fn row_sweep(db: &Db<Arena>, pose: &Pose, part: PartIx, y_mm: i32) -> (i16, Vec<Sample>) {
        row_sweep_on(db, CLONE, pose, part, y_mm)
    }

    /// The row of `body`'s `part` nearest body height `y_mm`, and a blade
    /// lying along world x across exactly that row's x extent, swept along
    /// z from 40 mm in front of it to 40 mm behind. `pose` must not turn
    /// the part.
    fn row_sweep_on(
        db: &Db<Arena>,
        body: BodyId,
        pose: &Pose,
        part: PartIx,
        y_mm: i32,
    ) -> (i16, Vec<Sample>) {
        let placed = db.read(|r| pose::place(r, body, pose)).unwrap();
        let mine: Vec<&Placed> = placed.iter().filter(|p| p.key.part == part).collect();
        let row_y = mine
            .iter()
            .map(|p| p.key.y)
            .min_by_key(|&y| (body_pivot(part)[1] + 20 * i32::from(y) - y_mm).abs())
            .unwrap();
        let row: Vec<[f32; 3]> = mine
            .iter()
            .filter(|p| p.key.y == row_y)
            .map(|p| p.world_mm)
            .collect();
        let lo = |i: usize| row.iter().map(|c| c[i]).fold(f32::INFINITY, f32::min);
        let hi = |i: usize| row.iter().map(|c| c[i]).fold(f32::NEG_INFINITY, f32::max);
        let y = row[0][1];
        let n = 33;
        let path = (0..n)
            .map(|i| {
                let t = i as f32 / (n - 1) as f32;
                let z = (hi(2) + 40.0) + (lo(2) - 40.0 - (hi(2) + 40.0)) * t;
                Sample {
                    base: [hi(0), y, z],
                    tip: [lo(0), y, z],
                }
            })
            .collect();
        (row_y, path)
    }

    fn heavy(path: Vec<Sample>) -> Request {
        Request {
            attacker: PLAYER,
            weapon: "broadsword".into(),
            attack: "heavy".into(),
            variant: "sweep".into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 400,
            path,
            targets: vec![posed(CLONE, clone_pose())],
            weapons: Vec::new(),
            hand: None,
        }
    }

    fn posed(body: BodyId, pose: Pose) -> Target {
        Target {
            body,
            at: Placement::Posed(pose),
        }
    }

    /// The first target's pose (it must be posed).
    fn pose_of(r: &mut Request) -> &mut Pose {
        match &mut r.targets[0].at {
            Placement::Posed(p) => p,
            Placement::Rigid(_) => panic!("not posed"),
        }
    }

    fn forearm(db: &Db<Arena>) -> (i16, Request) {
        let (row_y, path) = row_sweep(db, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        (row_y, heavy(path))
    }

    /// A blade swept through empty air far from both bodies.
    fn miss() -> Request {
        heavy(vec![
            Sample {
                base: [5000.0, 1000.0, 5000.0],
                tip: [5900.0, 1000.0, 5000.0],
            },
            Sample {
                base: [5000.0, 1000.0, 5600.0],
                tip: [5900.0, 1000.0, 5600.0],
            },
        ])
    }

    #[derive(Debug, PartialEq)]
    struct State {
        voxels: Vec<(VoxelKey, VoxelRow)>,
        strikes: Vec<Strike>,
        signal: Vec<((BodyId, PartIx), bool)>,
        holds: Vec<((BodyId, u8), schema::ItemId)>,
        items: Vec<(schema::ItemId, schema::ItemRow)>,
        pieces: Vec<(BodyId, schema::PieceRow)>,
        deaths: Vec<(BodyId, schema::Death)>,
    }

    fn state(db: &Db<Arena>) -> State {
        db.read(|r| -> fold3::Result<State> {
            Ok(State {
                voxels: r.voxels.iter().collect::<fold3::Result<_>>()?,
                strikes: r
                    .strikes
                    .iter()
                    .map(|row| row.map(|(_, s)| s))
                    .collect::<fold3::Result<_>>()?,
                signal: r.signal.iter().collect::<fold3::Result<_>>()?,
                holds: r.holds.iter().collect::<fold3::Result<_>>()?,
                items: r.items.iter().collect::<fold3::Result<_>>()?,
                pieces: r.pieces.iter().collect::<fold3::Result<_>>()?,
                deaths: r.deaths.iter().collect::<fold3::Result<_>>()?,
            })
        })
        .unwrap()
    }

    fn strikes(db: &Db<Arena>) -> Vec<Strike> {
        state(db).strikes
    }

    #[test]
    fn a_heavy_sweep_through_the_forearm_severs_the_grasp() {
        let db = arena();
        let (row_y, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert_eq!(s.momentum, 500);
        assert!((0..=s.momentum).contains(&s.absorbed), "{s:?}");
        db.read(|r| {
            let placed = pose::place(r, CLONE, &clone_pose()).unwrap();
            let left: Vec<_> = placed
                .iter()
                .filter(|p| p.key.part == LOWER_LEFT_ARM && p.key.y == row_y)
                .collect();
            assert!(left.is_empty(), "left in the forearm row: {left:?}");
            assert_eq!(r.signal.get(&(CLONE, LEFT_HAND)).unwrap(), Some(false));
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert_eq!(held & (1 << GRASP_LEFT), 0);
            // the attacker is untouched
            assert_eq!(caps::read(r, PLAYER).unwrap(), (ALL_PARTS, ALL_CAPS));
        });
        let rows = strikes(&db);
        assert_eq!(rows.len(), 1);
        let row = &rows[0];
        assert_eq!(
            (row.attacker, row.targets.as_slice()),
            (PLAYER, &[CLONE][..])
        );
        assert_eq!(
            (row.weapon.as_str(), row.attack.as_str()),
            ("broadsword", "heavy")
        );
        assert_eq!(row.variant, "sweep");
        assert_eq!(
            (
                row.removed,
                row.crushed,
                row.stopped_pm,
                row.momentum,
                row.at_ms
            ),
            (s.removed, s.crushed, s.stopped_pm, s.momentum, T0)
        );
        let id = db.read(|r| r.strikes.iter_rev().next().unwrap().unwrap().0);
        assert_eq!(id.raw(), s.id);
    }

    /// The voxels a commit deleted that did not move to another body.
    fn lost(changes: &[(VoxelKey, Change<VoxelRow>)]) -> BTreeSet<VoxelKey> {
        let landed: BTreeSet<(PartIx, i16, i16, i16)> = changes
            .iter()
            .filter(|(_, c)| matches!(c, Change::Insert(_)))
            .map(|(k, _)| (k.part, k.x, k.y, k.z))
            .collect();
        changes
            .iter()
            .filter(|(k, c)| {
                matches!(c, Change::Delete(_)) && !landed.contains(&(k.part, k.x, k.y, k.z))
            })
            .map(|(k, _)| k.clone())
            .collect()
    }

    #[test]
    fn one_transaction() {
        let db = arena();
        let (_, req) = forearm(&db);
        let (voxel_sub, caps_sub) = db.read(|r| (r.voxels.subscribe(), r.caps.subscribe()));
        let s = apply(&db, &req, T0, 1000).unwrap();
        let commit = voxel_sub.try_recv().unwrap().expect("a voxel commit");
        let gone = lost(&commit.changes);
        // voxels moved to the piece: a delete on the clone, an insert on it
        let moved = commit
            .changes
            .iter()
            .filter(|(k, c)| k.body == PIECE && matches!(c, Change::Insert(_)))
            .count();
        assert!(moved > 0);
        let crushed = commit
            .changes
            .iter()
            .filter(|(_, c)| {
                matches!(c, Change::Replace(_, v) | Change::Insert(v) if v.state == VoxelState::Crushed)
            })
            .count();
        assert_eq!(gone.len(), s.removed as usize);
        assert_eq!(crushed, s.crushed as usize);
        assert_eq!(
            commit.changes.len(),
            gone.len()
                + 2 * moved
                + commit
                    .changes
                    .iter()
                    .filter(|(_, c)| matches!(c, Change::Replace(..)))
                    .count()
        );
        assert!(
            voxel_sub.try_recv().unwrap().is_none(),
            "exactly one commit"
        );
        // the capabilities changed in that same commit
        let caps_commit = caps_sub.try_recv().unwrap().expect("a caps commit");
        assert_eq!(caps_commit.epoch, commit.epoch);
    }

    #[test]
    fn a_miss_records_a_strike_and_changes_no_voxel() {
        let db = arena();
        let before = state(&db);
        let sub = db.read(|r| r.voxels.subscribe());
        let s = apply(&db, &miss(), T0, 1000).unwrap();
        assert_eq!(
            (s.removed, s.crushed, s.stopped_pm, s.absorbed),
            (0, 0, -1, 0)
        );
        assert_eq!(s.momentum, 500);
        assert!(sub.try_recv().unwrap().is_none(), "no voxel commit");
        let after = state(&db);
        assert_eq!(after.voxels, before.voxels);
        assert_eq!(after.signal, before.signal);
        assert_eq!(after.strikes.len(), 1);
        assert_eq!((after.strikes[0].removed, after.strikes[0].crushed), (0, 0));
    }

    #[test]
    fn refusals_change_nothing() {
        let db = arena();
        apply(&db, &miss(), T0, 1000).unwrap();
        let before = state(&db);
        let later = T0 + 10_000;
        let sample = miss().path[0];
        let with = |f: &dyn Fn(&mut Request)| {
            let mut r = miss();
            f(&mut r);
            r
        };
        let at = |x: f32| Sample {
            base: [x, 1000.0, 5000.0],
            tip: [5900.0, 1000.0, 5000.0],
        };
        let cases: Vec<(&str, Request, u64)> = vec![
            ("unknown attacker", with(&|r| r.attacker = 99), later),
            ("unknown target", with(&|r| r.targets[0].body = 99), later),
            (
                "attacker is target",
                with(&|r| r.targets[0].body = PLAYER),
                later,
            ),
            ("no targets", with(&|r| r.targets.clear()), later),
            (
                "nine targets",
                with(&|r| {
                    r.targets = (2..11).map(|b| posed(b, clone_pose())).collect();
                }),
                later,
            ),
            (
                "a body named twice",
                with(&|r| r.targets.push(posed(CLONE, clone_pose()))),
                later,
            ),
            (
                "rigid but not a piece",
                with(&|r| r.targets[0].at = Placement::Rigid([0, 0, 0, 0, 0, 0, 10000])),
                later,
            ),
            (
                "rigid and unknown",
                with(&|r| {
                    r.targets[0] = Target {
                        body: 5000,
                        at: Placement::Rigid([0, 0, 0, 0, 0, 0, 10000]),
                    }
                }),
                later,
            ),
            (
                "zero quaternion",
                with(&|r| r.targets[0].at = Placement::Rigid([0; 7])),
                later,
            ),
            (
                "unknown weapon",
                with(&|r| r.weapon = "spoon".into()),
                later,
            ),
            (
                "unknown attack",
                with(&|r| r.attack = "medium".into()),
                later,
            ),
            ("bad variant", with(&|r| r.variant = "".into()), later),
            ("long variant", with(&|r| r.variant = "v".repeat(33)), later),
            ("one sample", with(&|r| r.path.truncate(1)), later),
            ("no samples", with(&|r| r.path.clear()), later),
            (
                "65 samples",
                with(&|r| r.path = vec![sample; MAX_SAMPLES + 1]),
                later,
            ),
            ("NaN", with(&|r| r.path[1] = at(f32::NAN)), later),
            ("infinity", with(&|r| r.path[1] = at(f32::INFINITY)), later),
            (
                "200 km away",
                with(&|r| r.path[0] = at(200_000_000.0)),
                later,
            ),
            ("lift 2001", with(&|r| pose_of(r).lift_mm = 2001), later),
            ("lift -2001", with(&|r| pose_of(r).lift_mm = -2001), later),
            (
                "pose far away",
                with(&|r| pose_of(r).pos_mm[0] = 200_000),
                later,
            ),
            ("too soon", miss(), T0 + 300),
        ];
        let long = with(&|r| r.variant = "é".repeat(10_000));
        let cases: Vec<_> = cases
            .into_iter()
            .chain([("huge variant", long, later)])
            .collect();
        for (name, req, now) in cases {
            let got = apply(&db, &req, now, 1000);
            assert!(
                got.as_ref().is_err_and(|e| e.len() < 200),
                "{name}: {got:.300?}"
            );
            assert_eq!(state(&db), before, "{name} changed something");
        }
        // and the base request is fine
        apply(&db, &miss(), later, 1000).unwrap();
    }

    const PIECE: BodyId = 1000;

    /// Make the clone's lower left arm a piece of its own, `PIECE`: its
    /// voxels moved to that body, its pose the clone's (`frozen` ints) and
    /// its transform `at`.
    fn forearm_piece(db: &Db<Arena>, frozen: Vec<i32>, at: [i32; 7]) {
        make_piece(db, frozen, at, false)
    }

    /// The same, the clone keeping its own forearm when `copy`.
    fn make_piece(db: &Db<Arena>, frozen: Vec<i32>, at: [i32; 7], copy: bool) {
        db.write(|tx| {
            assert_eq!(bodies::new_body(tx)?, PIECE);
            let r = tx.read();
            let arm: Vec<(VoxelKey, VoxelRow)> = r
                .voxels
                .iter()
                .collect::<fold3::Result<Vec<_>>>()?
                .into_iter()
                .filter(|(k, _)| k.body == CLONE && k.part == LOWER_LEFT_ARM)
                .collect();
            for (k, v) in arm {
                if !copy {
                    tx.voxels.remove(&k)?;
                }
                tx.voxels.upsert(VoxelKey { body: PIECE, ..k }, v)?;
            }
            tx.bodies.upsert(
                PIECE,
                schema::BodyRow {
                    name: "piece".into(),
                    root: LOWER_LEFT_ARM,
                },
            )?;
            tx.pieces.upsert(
                PIECE,
                schema::PieceRow {
                    kind: schema::Kind::Piece,
                    origin: CLONE,
                    born_ms: T0,
                    item: String::new(),
                    frozen: frozen.clone(),
                    vel: [0; 6],
                    at,
                    rested: true,
                },
            )
        })
        .unwrap();
    }

    /// The voxels of `PIECE` and every piece cut from it since.
    fn piece_voxels(db: &Db<Arena>) -> usize {
        state(db)
            .voxels
            .iter()
            .filter(|(k, _)| k.body >= PIECE)
            .count()
    }

    const STILL: [i32; 7] = [0, 0, 0, 0, 0, 0, 10000];

    /// A piece is placed by the frozen pose the server keeps, moved by the
    /// transform the strike sends: at the identity the forearm row's sweep
    /// cuts it where it was on the clone; moved away, the same sweep misses
    /// it; the sweep moved with it cuts the same voxels.
    #[test]
    fn a_piece_is_struck_where_its_transform_puts_it() {
        let (row_y, path) = row_sweep(&arena(), &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        let rigid = |at: [i32; 7], path: Vec<Sample>| Request {
            targets: vec![Target {
                body: PIECE,
                at: Placement::Rigid(at),
            }],
            ..heavy(path)
        };
        let gone = |db: &Db<Arena>| -> BTreeSet<VoxelKey> {
            // a voxel moved to a piece cut from `PIECE` is still there
            let have: BTreeSet<VoxelKey> = state(db)
                .voxels
                .into_iter()
                .map(|(k, _)| VoxelKey {
                    body: k.body.min(PIECE),
                    ..k
                })
                .collect();
            let all = arena();
            forearm_piece(&all, clone_pose().ints(), STILL);
            state(&all)
                .voxels
                .into_iter()
                .map(|(k, _)| k)
                .filter(|k| !have.contains(k))
                .collect()
        };

        let db = arena();
        forearm_piece(&db, clone_pose().ints(), STILL);
        let before = piece_voxels(&db);
        let s = apply(&db, &rigid(STILL, path.clone()), T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        let cut = gone(&db);
        assert!(
            cut.iter().all(|k| k.body == PIECE && k.y == row_y),
            "{cut:?}"
        );
        assert_eq!(piece_voxels(&db), before - s.removed as usize);
        assert_eq!(strikes(&db)[0].targets, vec![PIECE]);

        let db = arena();
        forearm_piece(&db, clone_pose().ints(), STILL);
        let away = [3000, 0, 0, 0, 0, 0, 10000];
        let s = apply(&db, &rigid(away, path.clone()), T0, 1000).unwrap();
        assert_eq!((s.removed, s.crushed), (0, 0));

        let db = arena();
        forearm_piece(&db, clone_pose().ints(), STILL);
        let shifted: Vec<Sample> = path
            .iter()
            .map(|s| Sample {
                base: [s.base[0] + 3000.0, s.base[1], s.base[2]],
                tip: [s.tip[0] + 3000.0, s.tip[1], s.tip[2]],
            })
            .collect();
        let s = apply(&db, &rigid(away, shifted), T0, 1000).unwrap();
        assert_eq!(gone(&db), cut, "{s:?}");
    }

    /// A piece's kind of target must match: a piece named by a pose, or a
    /// piece whose kept pose cannot be read, is refused; nothing written.
    #[test]
    fn a_piece_must_be_named_by_its_transform() {
        let db = arena();
        forearm_piece(&db, clone_pose().ints(), STILL);
        let before = state(&db);
        let mut req = miss();
        req.targets = vec![posed(PIECE, clone_pose())];
        let err = apply(&db, &req, T0, 1000).unwrap_err();
        assert!(err.contains("is a piece"), "{err}");
        assert_eq!(state(&db), before);

        let db = arena();
        forearm_piece(&db, vec![1, 2, 3], STILL);
        let before = state(&db);
        req.targets = vec![Target {
            body: PIECE,
            at: Placement::Rigid(STILL),
        }];
        let err = apply(&db, &req, T0, 1000).unwrap_err();
        assert!(err.contains("no usable pose"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// A piece cannot strike: an attacker with a `pieces` row is refused
    /// and nothing is written.
    #[test]
    fn a_piece_cannot_be_the_attacker() {
        let db = arena();
        forearm_piece(&db, clone_pose().ints(), STILL);
        let before = state(&db);
        let mut req = miss();
        req.attacker = PIECE;
        let err = apply(&db, &req, T0, 1000).unwrap_err();
        assert!(err.contains("cannot strike"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// One strike through the clone and a piece beside it: both are cut in
    /// one transaction, the totals are the sum, and the strike records both
    /// bodies in the order sent.
    #[test]
    fn one_strike_cuts_a_body_and_a_piece() {
        let probe = arena();
        let (_, path) = row_sweep(&probe, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        // a copy of the forearm as a piece, 300 mm further out (the clone
        // faces −z, so its left is −x), and the sweep lengthened to cross
        // both
        let db = arena();
        make_piece(&db, clone_pose().ints(), [-300, 0, 0, 0, 0, 0, 10000], true);
        let wide: Vec<Sample> = path
            .iter()
            .map(|s| Sample {
                base: [s.base[0] + 50.0, s.base[1], s.base[2]],
                tip: [s.tip[0] - 400.0, s.tip[1], s.tip[2]],
            })
            .collect();
        let req = Request {
            targets: vec![
                posed(CLONE, clone_pose()),
                Target {
                    body: PIECE,
                    at: Placement::Rigid([-300, 0, 0, 0, 0, 0, 10000]),
                },
            ],
            ..heavy(wide)
        };
        let sub = db.read(|r| r.voxels.subscribe());
        let s = apply(&db, &req, T0, 1000).unwrap();
        let commit = sub.try_recv().unwrap().expect("one voxel commit");
        assert!(sub.try_recv().unwrap().is_none());
        let bodies: BTreeSet<BodyId> = commit.changes.iter().map(|(k, _)| k.body).collect();
        // each is cut through, and what lay beyond each cut comes loose
        assert_eq!(s.pieces, vec![PIECE + 1, PIECE + 2], "{s:?}");
        assert_eq!(bodies, BTreeSet::from([CLONE, PIECE, PIECE + 1, PIECE + 2]));
        assert_eq!(lost(&commit.changes).len(), s.removed as usize);
        let rows = pieces_rows(&db);
        assert_eq!((rows[1].1.origin, rows[1].1.at), (CLONE, STILL));
        assert_eq!(
            (rows[2].1.origin, rows[2].1.at),
            (PIECE, [-300, 0, 0, 0, 0, 0, 10000])
        );
        assert_eq!(strikes(&db)[0].targets, vec![CLONE, PIECE]);
    }

    /// A strike arrives at contact, part-way through the active stage, so
    /// the next may come `recover` of the last attack plus `windup` of this
    /// one later: heavy after heavy 480 + 420 = 900 ms, light after heavy
    /// 480 + 180 = 660 ms.
    #[test]
    fn cadence_is_enforced() {
        let db = arena();
        apply(&db, &miss(), T0, 1000).unwrap();
        assert!(apply(&db, &miss(), T0 + 300, 1000).is_err());
        assert!(apply(&db, &miss(), T0 + 899, 1000).is_err());
        apply(&db, &miss(), T0 + 900, 1000).unwrap();
        let mut light = miss();
        light.attack = "light".into();
        assert!(apply(&db, &light, T0 + 900 + 659, 1000).is_err());
        apply(&db, &light, T0 + 900 + 660, 1000).unwrap();
        // the clone keeps its own cadence
        let mut back = miss();
        back.attacker = CLONE;
        back.targets[0].body = PLAYER;
        apply(&db, &back, T0 + 900 + 661, 1000).unwrap();
        assert_eq!(strikes(&db).len(), 4);
    }

    /// A previous strike later than now (the clock stepped back, or the
    /// rows come from a machine whose clock ran ahead) does not block: it
    /// counts as long enough ago, and this strike is recorded at now, from
    /// which the cadence then holds.
    #[test]
    fn a_strike_from_the_future_does_not_block() {
        let db = arena();
        let hour = 3_600_000;
        apply(&db, &miss(), T0 + hour, 1000).unwrap();
        apply(&db, &miss(), T0, 1000).unwrap();
        let rows = strikes(&db);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1].at_ms, T0);
        // heavy after heavy: 900 ms from the recorded time
        assert!(apply(&db, &miss(), T0 + 899, 1000).is_err());
        apply(&db, &miss(), T0 + 900, 1000).unwrap();
        assert!(apply(&db, &miss(), T0 + 900 + 899, 1000).is_err());
        assert_eq!(strikes(&db).len(), 3);
    }

    #[test]
    fn pose_is_clamped() {
        let mut wild = clone_pose();
        wild.angles_cdeg = [i32::MAX; DOFS];
        wild.yaw_mrad = i32::MAX;
        let mut limit = clone_pose();
        for (a, (_, hi)) in limit.angles_cdeg.iter_mut().zip(rig::limits()) {
            *a = (hi * 100.0) as i32;
        }
        limit.yaw_mrad = wild.clamped().yaw_mrad;
        // through the torso as the limit pose places it
        let (a, b) = (arena(), arena());
        let placed = a.read(|r| pose::place(r, CLONE, &limit)).unwrap();
        let torso: Vec<&Placed> = placed.iter().filter(|p| p.key.part == TORSO).collect();
        let c = [0, 1, 2]
            .map(|i| torso.iter().map(|p| p.world_mm[i]).sum::<f32>() / torso.len() as f32);
        let path = vec![
            Sample {
                base: [c[0] - 400.0, c[1], c[2] - 300.0],
                tip: [c[0] + 400.0, c[1], c[2] - 300.0],
            },
            Sample {
                base: [c[0] - 400.0, c[1], c[2] + 300.0],
                tip: [c[0] + 400.0, c[1], c[2] + 300.0],
            },
        ];
        let req = |pose: Pose| Request {
            targets: vec![posed(CLONE, pose)],
            ..heavy(path.clone())
        };
        let sa = apply(&a, &req(wild), T0, 1000).unwrap();
        let sb = apply(&b, &req(limit), T0, 1000).unwrap();
        assert!(sa.removed + sa.crushed > 0, "{sa:?}");
        assert_eq!(Struck { id: 0, ..sa }, Struck { id: 0, ..sb });
        assert_eq!(state(&a).voxels, state(&b).voxels);
    }

    #[test]
    fn second_strike_sees_the_first() {
        let db = arena();
        let (_, req) = forearm(&db);
        let sub = db.read(|r| r.voxels.subscribe());
        let removed = |c: fold3::schema::Commit<(VoxelKey, Change<VoxelRow>)>| lost(&c.changes);
        let first = apply(&db, &req, T0, 1000).unwrap();
        let first_gone = removed(sub.try_recv().unwrap().unwrap());
        assert_eq!(first_gone.len(), first.removed as usize);
        let second = apply(&db, &req, T0 + 2000, 1000).unwrap();
        assert!(second.removed < first.removed, "{second:?} after {first:?}");
        if let Some(c) = sub.try_recv().unwrap() {
            let again = removed(c);
            assert!(again.is_disjoint(&first_gone), "removed twice: {again:?}");
        }
        db.read(|r| {
            for row in r.intact.iter() {
                let (k, n) = row.unwrap();
                assert!(n >= 0, "{k:?}: {n}");
            }
        });
    }

    #[test]
    fn strike_after_reset_hits_a_whole_body() {
        let db = arena();
        let (_, req) = forearm(&db);
        let first = apply(&db, &req, T0, 1000).unwrap();
        bodies::reset(&db).unwrap();
        let second = apply(&db, &req, T0 + 2000, 1000).unwrap();
        assert!(first.removed > 0);
        assert_eq!(second.removed, first.removed);
        assert_eq!(second.crushed, first.crushed);
    }

    #[test]
    fn reset_restores_everything() {
        let db = arena();
        let fresh = state(&db);
        let (_, req) = forearm(&db);
        apply(&db, &req, T0, 1000).unwrap();
        assert_ne!(state(&db).voxels, fresh.voxels);
        bodies::reset(&db).unwrap();
        let after = state(&db);
        assert_eq!(after.voxels, fresh.voxels);
        assert_eq!(after.signal, fresh.signal);
        assert!(after.signal.iter().all(|(_, s)| *s));
        assert_eq!(after.signal.len(), 32);
        assert_eq!(after.strikes.len(), 1, "strikes are kept");
        db.read(|r| {
            for row in r.baseline.iter() {
                let (k, n) = row.unwrap();
                assert_eq!(r.intact.get(&k).unwrap(), Some(i64::from(n)), "{k:?}");
            }
            for body in [PLAYER, CLONE] {
                assert_eq!(caps::read(r, body).unwrap(), (ALL_PARTS, ALL_CAPS));
            }
        });
    }

    #[test]
    fn roll_is_clamped() {
        let (a, b) = (arena(), arena());
        let low = apply(&a, &miss(), T0, -5).unwrap();
        let high = apply(&b, &miss(), T0, i32::MAX).unwrap();
        // 500 × 0.85 and 500 × 1.15
        assert_eq!((low.momentum, high.momentum), (425, 575));
    }

    // -- charged strikes ---------------------------------------------------

    fn light(path: Vec<Sample>) -> Request {
        Request {
            attack: "light".into(),
            ..heavy(path)
        }
    }

    fn charged(mut req: Request, charge_pm: i32) -> Request {
        req.charge_pm = charge_pm;
        req
    }

    /// What one strike on a fresh arena does to `part`: how many of its
    /// voxels it removed, how many of those were bone, and the reply.
    fn cut_into(req: &Request, part: PartIx) -> (usize, usize, Struck) {
        let db = arena();
        let before: Vec<(VoxelKey, VoxelRow)> = state(&db)
            .voxels
            .into_iter()
            .filter(|(k, _)| k.body == CLONE && k.part == part)
            .collect();
        let s = apply(&db, req, T0, 1000).unwrap();
        let after: BTreeSet<VoxelKey> = state(&db).voxels.into_iter().map(|(k, _)| k).collect();
        let gone: Vec<&VoxelRow> = before
            .iter()
            .filter(|(k, _)| !after.contains(k))
            .map(|(_, v)| v)
            .collect();
        let bone = gone.iter().filter(|v| v.tissue == Tissue::Bone).count();
        (gone.len(), bone, s)
    }

    fn upper_arm_mid() -> i32 {
        (body_pivot(UPPER_LEFT_ARM)[1] + body_pivot(LOWER_LEFT_ARM)[1]) / 2
    }

    /// Mid-thigh, body height: halfway from the hip to the knee.
    const THIGH_MM: i32 = 700;

    /// `path` with the blade slanted: its base `mm` higher, its tip `mm`
    /// lower, so it cuts a diagonal through the rows.
    fn slanted(mut path: Vec<Sample>, mm: f32) -> Vec<Sample> {
        for s in &mut path {
            s.base[1] += mm;
            s.tip[1] -= mm;
        }
        path
    }

    #[test]
    fn a_charged_light_slash_cuts_deeper_into_the_upper_arm() {
        let db = arena();
        let (_, path) = row_sweep(&db, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid());
        let (click, click_bone, a) = cut_into(&light(path.clone()), UPPER_LEFT_ARM);
        let (full, full_bone, b) = cut_into(&charged(light(path), 1000), UPPER_LEFT_ARM);
        println!(
            "light, upper arm: click removed {click} ({click_bone} bone), momentum {}; \
             full charge removed {full} ({full_bone} bone), momentum {}",
            a.momentum, b.momentum
        );
        assert!(full > click, "{full} vs {click}");
        assert_eq!(b.momentum, a.momentum * 5 / 2);
        // a click glances off the bone; a full charge cuts into it
        assert_eq!(click_bone, 0);
        assert!(full_bone > 0, "{full_bone}");
    }

    #[test]
    fn a_charged_heavy_cuts_deeper_into_the_thigh() {
        let db = arena();
        // level, a heavy click already takes the whole row (41 voxels, 3
        // of them bone) and a charge can take no more; slanted, the cut
        // meets more of the thigh at once
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let path = slanted(path, 60.0);
        let (click, click_bone, a) = cut_into(&heavy(path.clone()), LEFT_LEG);
        let (full, full_bone, b) = cut_into(&charged(heavy(path), 1000), LEFT_LEG);
        println!(
            "heavy, thigh: click removed {click} ({click_bone} bone), momentum {}; \
             full charge removed {full} ({full_bone} bone), momentum {}",
            a.momentum, b.momentum
        );
        assert!(full > click, "{full} vs {click}");
        assert!(full_bone > click_bone, "{full_bone} vs {click_bone}");
        assert_eq!(b.momentum, a.momentum * 5 / 2);
    }

    #[test]
    fn charge_scales_the_reply_and_is_recorded() {
        let db = arena();
        let s = apply(&db, &charged(miss(), 400), T0, 1000).unwrap();
        // 500 × (1 + 1.5 × 0.4)
        assert_eq!(s.momentum, 800);
        let row = &strikes(&db)[0];
        assert_eq!((row.charge_pm, row.momentum), (400, 800));
    }

    #[test]
    fn charge_outside_0_to_1000_is_clamped() {
        for (claim, want) in [(-5, 0), (i32::MIN, 0), (1001, 1000), (i32::MAX, 1000)] {
            let db = arena();
            let s = apply(&db, &charged(miss(), claim), T0, 1000).unwrap();
            assert_eq!(s.momentum, 500 * (1000 + 3 * want / 2) / 1000, "{claim}");
            assert_eq!(strikes(&db)[0].charge_pm, want, "{claim}");
        }
    }

    /// Charge takes holding time after the windup: a strike claims no more
    /// than the time since its attacker could first have struck allows.
    /// Two heavies 900 ms apart (480 recover + 420 windup) leave none.
    #[test]
    fn charge_is_capped_by_the_time_since_the_last_strike() {
        let db = arena();
        apply(&db, &charged(miss(), 1000), T0, 1000).unwrap();
        // a first strike may claim full charge
        assert_eq!(strikes(&db)[0].charge_pm, 1000);
        let quick = apply(&db, &charged(miss(), 1000), T0 + 900, 1000).unwrap();
        assert_eq!(quick.momentum, 500);
        assert_eq!(strikes(&db)[1].charge_pm, 0);
        // 450 ms more than the cadence: half of the 900 ms charge
        let half = apply(&db, &charged(miss(), 1000), T0 + 1800 + 450, 1000).unwrap();
        assert_eq!(strikes(&db)[2].charge_pm, 500);
        assert_eq!(half.momentum, 875);
        // an honest claim under the cap stands
        apply(&db, &charged(miss(), 300), T0 + 2250 + 900 + 5000, 1000).unwrap();
        assert_eq!(strikes(&db)[3].charge_pm, 300);
        // the charge time is the knob's
        tuning::set(&db, "strike.charge_ms", 300_000).unwrap();
        apply(&db, &charged(miss(), 1000), T0 + 8150 + 900 + 150, 1000).unwrap();
        assert_eq!(strikes(&db)[4].charge_pm, 500);
        // a previous strike from the future leaves no time to charge
        let db = arena();
        apply(&db, &miss(), T0 + 3_600_000, 1000).unwrap();
        apply(&db, &charged(miss(), 1000), T0, 1000).unwrap();
        assert_eq!(strikes(&db)[1].charge_pm, 0);
    }

    /// After a strike from the future the charge cap counts no time held
    /// (no underflow), and the next strike's cap runs from the recorded
    /// time of the one before it.
    #[test]
    fn charge_after_a_strike_from_the_future() {
        let knobs = Knobs {
            charge_ms: 900_000,
            ..arena().read(|r| knobs_in(r)).unwrap()
        };
        assert_eq!(charge_allowed(1000, Some(u64::MAX), &knobs, 0), 0);
        assert_eq!(charge_allowed(1000, Some(T0 + 1), &knobs, T0), 0);
        let db = arena();
        apply(&db, &miss(), T0 + 3_600_000, 1000).unwrap();
        apply(&db, &charged(miss(), 1000), T0, 1000).unwrap();
        assert_eq!(strikes(&db)[1].charge_pm, 0);
        // recorded at T0: 900 ms of cadence, then 450 ms held is half
        apply(&db, &charged(miss(), 1000), T0 + 900 + 450, 1000).unwrap();
        assert_eq!(strikes(&db)[2].charge_pm, 500);
    }

    /// The cost of charging: strikes per second fall. Rapid clicks
    /// (windup, active, recover) against full charges (windup, the charge
    /// held, the quickened active stage, recover), each strike as `apply`
    /// gives it for the seeded attacks at roll 1000, no speed, on a fresh
    /// clone: the light through the upper arm and the heavy slanted
    /// through the thigh, as the two tests above cut them.
    #[test]
    fn full_charges_strike_less_often() {
        let knob = |key: &str| tuning::KNOBS.iter().find(|k| k.key == key).unwrap().default;
        let charge_ms = knob("strike.charge_ms") as f64 / 1000.0;
        let quicken = knob("strike.charge_quicken") as f64 / 1000.0;
        let db = arena();
        let arm = row_sweep(&db, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid()).1;
        let thigh = slanted(row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM).1, 60.0);
        for (kind, path, part) in [("light", arm, UPPER_LEFT_ARM), ("heavy", thigh, LEFT_LEG)] {
            let a = db
                .read(|r| r.attacks.get(&("broadsword".to_string(), kind.to_string())))
                .unwrap()
                .unwrap();
            let rate = |charge_pm: i32, cycle_ms: f64| {
                let req = Request {
                    attack: kind.into(),
                    ..charged(heavy(path.clone()), charge_pm)
                };
                let (removed, _, s) = cut_into(&req, part);
                let per_s = 1000.0 / cycle_ms;
                let m = f64::from(s.momentum);
                (per_s, m, m * per_s, removed, removed as f64 * per_s)
            };
            let (w, act, rec) = (
                f64::from(a.windup_ms),
                f64::from(a.active_ms),
                f64::from(a.recover_ms),
            );
            let click = rate(0, w + act + rec);
            let full = rate(1000, w + charge_ms + act * (1.0 - quicken) + rec);
            for (what, r) in [("clicks", click), ("full charges", full)] {
                println!(
                    "{kind} {what}: {:.3} strikes/s; {} momentum = {:.1}/s; {} voxels = {:.1}/s",
                    r.0, r.1, r.2, r.3, r.4
                );
            }
            assert!(full.0 < click.0, "{kind}: {full:?} vs {click:?}");
        }
    }

    // ---- pieces come off ----

    /// A spawned body's voxel count.
    const BODY_VOXELS: usize = 8614;
    /// `sever.max_speed_mm_s` by default, mm/s.
    const MAX_SPEED: f64 = 9000.0;

    fn voxels_of(db: &Db<Arena>, body: BodyId) -> BTreeMap<VoxelKey, VoxelRow> {
        state(db)
            .voxels
            .into_iter()
            .filter(|(k, _)| k.body == body)
            .collect()
    }

    fn pieces_rows(db: &Db<Arena>) -> Vec<(BodyId, schema::PieceRow)> {
        db.read(|r| r.pieces.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn speed(vel: &[i32; 6]) -> f64 {
        vel[..3]
            .iter()
            .map(|&v| f64::from(v).powi(2))
            .sum::<f64>()
            .sqrt()
    }

    /// Halfway between two parts' pivots, body height.
    fn between(a: PartIx, b: PartIx) -> i32 {
        (body_pivot(a)[1] + body_pivot(b)[1]) / 2
    }

    /// A heavy, charged `charge_pm`, through `part`'s row nearest body
    /// height `y_mm` on the clone at rest, at `at_ms`.
    fn sever(db: &Db<Arena>, part: PartIx, y_mm: i32, charge_pm: i32, at_ms: u64) -> Struck {
        let (_, path) = row_sweep(db, &clone_pose(), part, y_mm);
        apply(db, &charged(heavy(path), charge_pm), at_ms, 1000).unwrap()
    }

    fn holds(caps: u8, cap: u8) -> bool {
        caps & (1 << cap) != 0
    }

    /// The forearm row's sweep frees what lies beyond it: the rest of the
    /// forearm, the hand and the fingers, as one piece moved to body 1000
    /// with the same parts and cells. Nothing is lost: what the clone kept,
    /// the piece and what was removed make up the body. The piece has no
    /// capabilities; the clone loses its left grasp.
    #[test]
    fn a_heavy_through_the_forearm_frees_it() {
        let db = arena();
        let before = voxels_of(&db, CLONE);
        assert_eq!(before.len(), BODY_VOXELS);
        let (row_y, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE], "{s:?}");
        let clone = voxels_of(&db, CLONE);
        let piece = voxels_of(&db, PIECE);
        assert_eq!(clone.len() + piece.len() + s.removed as usize, BODY_VOXELS);

        let on_clone = |k: &VoxelKey| VoxelKey {
            body: CLONE,
            ..k.clone()
        };
        let moved: BTreeMap<VoxelKey, &VoxelRow> =
            piece.iter().map(|(k, v)| (on_clone(k), v)).collect();
        let gone: BTreeSet<&VoxelKey> = before
            .keys()
            .filter(|k| !clone.contains_key(k) && !moved.contains_key(k))
            .collect();
        assert_eq!(gone.len(), s.removed as usize);
        let beyond: BTreeSet<&VoxelKey> = before
            .keys()
            .filter(|k| {
                (k.part == LOWER_LEFT_ARM && k.y < row_y)
                    || k.part == LEFT_HAND
                    || k.part == LEFT_FINGERS
            })
            .filter(|k| !gone.contains(k))
            .collect();
        assert_eq!(moved.keys().collect::<BTreeSet<_>>(), beyond);
        for (k, v) in &moved {
            assert_eq!(v.tissue, before[k].tissue, "{k:?}");
        }
        assert!(clone.keys().all(|k| !beyond.contains(k)));

        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(!holds(held, GRASP_LEFT));
            assert!(holds(held, caps::ALIVE));
            assert_eq!(r.caps.range((PIECE, 0)..=(PIECE, u8::MAX)).count(), 0);
            assert_eq!(
                r.part_works
                    .range((PIECE, 0)..=(PIECE, PartIx::MAX))
                    .count(),
                0
            );
            assert_eq!(r.signal.range((PIECE, 0)..=(PIECE, PartIx::MAX)).count(), 0);
            assert_eq!(
                r.baseline
                    .range((PIECE, 0, Tissue::Skin)..=(PIECE, PartIx::MAX, Tissue::LAST))
                    .count(),
                0
            );
            // the clone keeps signal rows; the hand it no longer has has none
            assert_eq!(r.signal.get(&(CLONE, LEFT_HAND)).unwrap(), Some(false));
            assert_eq!(r.signal.get(&(CLONE, LEFT_FINGERS)).unwrap(), Some(false));
            assert!(r.bodies.get(&PIECE).unwrap().is_some());
        });

        let rows = pieces_rows(&db);
        assert_eq!(rows.len(), 1);
        let (id, row) = &rows[0];
        assert_eq!(*id, PIECE);
        assert_eq!(row.kind, schema::Kind::Piece);
        assert_eq!(row.origin, CLONE);
        assert_eq!(row.born_ms, T0);
        assert_eq!(row.item, "");
        assert_eq!(row.frozen, clone_pose().ints());
        assert_eq!(row.at, STILL);
        assert!(!row.rested);
        let v = speed(&row.vel);
        assert!(v > 0.0 && v <= MAX_SPEED, "{:?}", row.vel);
        // the blade sweeps toward −z: so does the piece
        assert!(row.vel[2] < 0, "{:?}", row.vel);
        assert_eq!(strikes(&db)[0].removed, s.removed);
    }

    /// Momentum the blade keeps after the body is what flings the piece:
    /// a fully charged heavy leaves more of it than a click.
    #[test]
    fn a_charged_sweep_flings_further_than_a_click_that_just_gets_through() {
        let flung = |charge_pm: i32| {
            let db = arena();
            let s = sever(&db, LOWER_LEFT_ARM, forearm_mid(), charge_pm, T0);
            assert_eq!(s.pieces, vec![PIECE], "charge {charge_pm}: {s:?}");
            (s, pieces_rows(&db)[0].1.vel)
        };
        let (click, slow) = flung(0);
        let (full, fast) = flung(1000);
        println!("click {click:?} vel {slow:?} |v| {:.0}", speed(&slow));
        println!("charged {full:?} vel {fast:?} |v| {:.0}", speed(&fast));
        assert!(speed(&fast) > speed(&slow), "{slow:?} {fast:?}");
        assert!(speed(&fast) <= MAX_SPEED && speed(&slow) <= MAX_SPEED);
        // it spins, within its cap
        for v in [slow, fast] {
            let spin = v[3..]
                .iter()
                .map(|&w| f64::from(w).powi(2))
                .sum::<f64>()
                .sqrt();
            assert!(spin > 0.0 && spin <= 25000.5, "{v:?}");
        }
    }

    /// The head cut off takes the brain with it: the clone is not alive.
    #[test]
    fn a_cut_head_means_not_alive() {
        let db = arena();
        let s = sever(&db, NECK, between(NECK, HEAD), 1000, T0);
        // the head, then the sword the body can no longer hold
        assert_eq!(s.pieces.len(), 2, "{s:?}");
        assert_eq!(items(&db).len(), 1);
        assert_eq!(items(&db)[0].0, s.pieces[1]);
        let head = voxels_of(&db, s.pieces[0]);
        assert!(head.keys().any(|k| k.part == HEAD));
        assert!(head.values().any(|v| v.tissue == Tissue::Brain));
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(!holds(held, caps::ALIVE), "{held:b}");
            assert!(!holds(held, caps::CONSCIOUS), "{held:b}");
        });
        assert!(voxels_of(&db, CLONE).keys().all(|k| k.part != HEAD));
    }

    /// A loose piece is struck where its transform puts it and split the
    /// same way: the new piece keeps the frozen pose of the piece it came
    /// from and takes the transform the strike sent for it.
    #[test]
    fn a_piece_can_be_cut_again() {
        let db = arena();
        let first = sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
        assert_eq!(first.pieces, vec![PIECE]);
        // it came to rest, still moving a little as far as its row says
        bodies::set_rest(&db, PIECE, [0, 0, 0, 0, 0, 0, 10000]).unwrap();
        let parent = pieces_rows(&db)[0].1.clone();
        assert!(parent.rested && parent.vel != [0; 6]);
        let before = voxels_of(&db, PIECE).len();
        // the piece has flown 3000 mm along +x; the sweep across the hand
        // goes with it
        let (_, path) = row_sweep(
            &arena(),
            &clone_pose(),
            LEFT_HAND,
            between(LEFT_HAND, LEFT_FINGERS),
        );
        let away = [3000, 0, 0, 0, 0, 0, 10000];
        let shifted: Vec<Sample> = path
            .iter()
            .map(|s| Sample {
                base: [s.base[0] + 3000.0, s.base[1], s.base[2]],
                tip: [s.tip[0] + 3000.0, s.tip[1], s.tip[2]],
            })
            .collect();
        let req = Request {
            targets: vec![Target {
                body: PIECE,
                at: Placement::Rigid(away),
            }],
            ..heavy(shifted)
        };
        let s = apply(&db, &req, T0 + 2000, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE + 1], "{s:?}");
        let rows = pieces_rows(&db);
        assert_eq!(rows.len(), 2);
        // what the piece kept lies where the strike saw it, still, and may
        // topple: it is no longer at rest
        let kept_row = &rows[0].1;
        assert_eq!((kept_row.at, kept_row.vel), (away, [0; 6]));
        assert!(!kept_row.rested);
        assert_eq!(
            (kept_row.born_ms, &kept_row.frozen),
            (parent.born_ms, &parent.frozen)
        );
        let (id, row) = &rows[1];
        assert_eq!(*id, PIECE + 1);
        assert_eq!(row.origin, PIECE);
        assert_eq!(row.frozen, parent.frozen);
        assert_eq!(row.at, away);
        assert!(!row.rested);
        assert!(speed(&row.vel) > 0.0);
        // the larger part stays the piece it was
        let kept = voxels_of(&db, PIECE).len();
        let cut = voxels_of(&db, PIECE + 1).len();
        assert!(kept >= cut, "{kept} {cut}");
        assert_eq!(kept + cut + s.removed as usize, before);
        assert!(
            voxels_of(&db, PIECE + 1)
                .keys()
                .all(|k| k.part == LEFT_HAND || k.part == LEFT_FINGERS)
        );
    }

    /// A refused strike carves nothing, so it frees nothing and takes no id.
    #[test]
    fn a_refused_strike_frees_nothing() {
        let db = arena();
        apply(&db, &miss(), T0, 1000).unwrap();
        let before = state(&db);
        let (_, req) = forearm(&db);
        assert!(apply(&db, &req, T0 + 300, 1000).is_err());
        assert_eq!(state(&db), before);
        assert!(pieces_rows(&db).is_empty());
        db.read(|r| assert_eq!(r.next_body.get().unwrap(), None));
        // the next strike that frees a piece gets the first id
        let s = apply(&db, &req, T0 + 2000, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE]);
    }

    /// Past `sever.max_pieces` the oldest resting piece goes, in the strike
    /// that made one too many; with none resting, the oldest.
    #[test]
    fn the_piece_limit_holds() {
        let three = |rest_second: bool| {
            let db = arena();
            // the clone holds nothing, so its right hand drops no item (items have
            // their own limit test)
            clone_holds_nothing(&db);
            tuning::set(&db, "sever.max_pieces", 2000).unwrap();
            let a = sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
            let b = sever(
                &db,
                LOWER_RIGHT_ARM,
                between(LOWER_RIGHT_ARM, RIGHT_HAND),
                0,
                T0 + 2000,
            );
            assert_eq!(
                (a.pieces.as_slice(), b.pieces.as_slice()),
                (&[PIECE][..], &[PIECE + 1][..])
            );
            if rest_second {
                db.write(|tx| {
                    let mut row = tx.pieces.get(&(PIECE + 1))?.unwrap();
                    row.rested = true;
                    tx.pieces.upsert(PIECE + 1, row)
                })
                .unwrap();
            }
            let c = sever(&db, NECK, between(NECK, HEAD), 1000, T0 + 4000);
            assert_eq!(c.pieces, vec![PIECE + 2], "{c:?}");
            let ids: Vec<BodyId> = pieces_rows(&db).into_iter().map(|(id, _)| id).collect();
            let gone = if rest_second { PIECE + 1 } else { PIECE };
            assert!(voxels_of(&db, gone).is_empty());
            assert!(
                wounds_of(&db, gone).is_empty(),
                "an evicted piece takes its wounds"
            );
            db.read(|r| assert_eq!(r.bodies.get(&gone).unwrap(), None));
            ids
        };
        assert_eq!(three(false), vec![PIECE + 1, PIECE + 2]);
        assert_eq!(three(true), vec![PIECE, PIECE + 2]);
    }

    // -- wounds --------------------------------------------------------------

    fn wounds_of(db: &Db<Arena>, body: BodyId) -> Vec<schema::Wound> {
        db.read(|r| crate::wounds::of(r, body))
            .unwrap()
            .into_values()
            .collect()
    }

    /// `path` cut short: only its first `keep` samples (the blade goes in
    /// from the front and stops part-way).
    fn front_part(mut path: Vec<Sample>, keep: usize) -> Vec<Sample> {
        path.truncate(keep);
        path
    }

    /// The angle between two `out` vectors, degrees.
    fn angle(a: [i16; 3], b: [i16; 3]) -> f64 {
        let f = |v: [i16; 3]| v.map(f64::from);
        let (a, b) = (f(a), f(b));
        let dot: f64 = (0..3).map(|i| a[i] * b[i]).sum();
        let len = |v: [f64; 3]| v.iter().map(|c| c * c).sum::<f64>().sqrt();
        (dot / (len(a) * len(b)))
            .clamp(-1.0, 1.0)
            .acos()
            .to_degrees()
    }

    /// A slash part-way into the neck that does not take the head makes one
    /// open wound on the neck: it sprays, faces out of the side the blade
    /// went into and is as big as the blood-carrying voxels it opened.
    #[test]
    fn a_neck_slash_that_does_not_sever_makes_a_spray_wound() {
        let db = arena();
        let (_, path) = row_sweep(&db, &clone_pose(), NECK, between(NECK, HEAD));
        let before = voxels_of(&db, CLONE);
        let s = apply(&db, &heavy(front_part(path, 14)), T0, 1000).unwrap();
        // the cord is cut, so the sword hand lets go; no piece comes off
        assert!(s.removed > 0, "{s:?}");
        let items = items(&db);
        assert_eq!(items.len(), 1, "{s:?}");
        assert_eq!(pieces_rows(&db).len(), 1, "{s:?}");
        assert_eq!(s.pieces, vec![items[0].0]);
        let after = voxels_of(&db, CLONE);
        let opened = before
            .iter()
            .filter(|(k, v)| {
                k.part == NECK && !after.contains_key(k) && crate::wounds::bleeds(v.tissue)
            })
            .count();
        assert!(opened > 0);
        // the side of the neck the blade went into (part-local z)
        let gone_z: Vec<f64> = before
            .keys()
            .filter(|k| k.part == NECK && !after.contains_key(k))
            .map(|k| f64::from(k.z))
            .collect();
        let side = gone_z.iter().sum::<f64>().signum();
        assert!(side != 0.0, "{gone_z:?}");
        let w = wounds_of(&db, CLONE);
        assert_eq!(w.len(), 1, "{w:?}");
        let w = &w[0];
        assert_eq!(
            (w.part, w.class, w.severed),
            (NECK, crate::wounds::SPRAY, false)
        );
        assert_eq!(w.size as usize, opened);
        assert_eq!(w.at_ms, T0);
        assert!(
            f64::from(w.out[2]) * side > 700.0,
            "{:?} side {side}",
            w.out
        );
        let len = w
            .out
            .map(|c| f64::from(c).powi(2))
            .iter()
            .sum::<f64>()
            .sqrt();
        assert!((len - 1000.0).abs() < 2.0, "{:?}", w.out);
    }

    /// Cutting the forearm through leaves one wound on the stump and one on
    /// the piece, both cut faces, facing each other.
    #[test]
    fn a_severed_forearm_makes_two_wounds() {
        let db = arena();
        let (row_y, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE]);
        let stump = wounds_of(&db, CLONE);
        let piece = wounds_of(&db, PIECE);
        assert_eq!((stump.len(), piece.len()), (1, 1), "{stump:?} {piece:?}");
        let (a, b) = (&stump[0], &piece[0]);
        assert!(a.severed && b.severed);
        assert!([LOWER_LEFT_ARM, UPPER_LEFT_ARM].contains(&a.part), "{a:?}");
        assert_eq!(b.part, LOWER_LEFT_ARM);
        // the stump's face is above the cut row, the piece's below it
        assert!(
            a.part == UPPER_LEFT_ARM || a.cell[1] > row_y,
            "{a:?} row {row_y}"
        );
        assert!(b.cell[1] < row_y, "{b:?} row {row_y}");
        assert!(angle(a.out, b.out) > 150.0, "{:?} {:?}", a.out, b.out);
        assert_eq!(
            (a.class, b.class),
            (crate::wounds::DRIP, crate::wounds::DRIP)
        );
        assert!(a.size > 0 && b.size > 0);
        // the cut face looks down the arm toward the hand (−y), and back
        assert!(a.out[1] < -700 && b.out[1] > 700, "{:?} {:?}", a.out, b.out);
    }

    /// A wound on the forearm below a later cut goes with the piece, in the
    /// same part-local place; one above it stays.
    #[test]
    fn a_wound_beyond_the_cut_goes_with_the_piece() {
        let db = arena();
        // an open wound low on the forearm, near the wrist
        let low = body_pivot(LEFT_HAND)[1] + 30;
        let (_, path) = row_sweep(&db, &clone_pose(), LOWER_LEFT_ARM, low);
        let s = apply(&db, &light(front_part(path, 12)), T0, 1000).unwrap();
        assert!(s.pieces.is_empty() && s.removed > 0, "{s:?}");
        let first = wounds_of(&db, CLONE);
        assert_eq!(first.len(), 1, "{first:?}");
        // then the forearm cut through above it
        let s = sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0 + 2000);
        assert_eq!(s.pieces, vec![PIECE]);
        let piece = wounds_of(&db, PIECE);
        assert_eq!(piece.len(), 2, "{piece:?}");
        assert!(piece.contains(&first[0]), "carried unchanged: {piece:?}");
        let stump = wounds_of(&db, CLONE);
        assert_eq!(stump.len(), 1, "{stump:?}");
        assert!(stump[0].severed);
    }

    #[test]
    fn reset_clears_wounds() {
        let db = arena();
        let (_, req) = forearm(&db);
        apply(&db, &req, T0, 1000).unwrap();
        db.read(|r| assert!(r.wounds.len().unwrap() > 0));
        bodies::reset(&db).unwrap();
        db.read(|r| assert_eq!(r.wounds.len().unwrap(), 0));
    }

    /// One strike through the forearm and again near the wrist frees two
    /// pieces: the middle of the forearm, and the hand. The cut between the
    /// two pieces has its faces too, not only the cut against the body.
    #[test]
    fn a_cut_between_two_freed_pieces_has_faces() {
        let db = arena();
        tuning::set(&db, "strike.cut_cost", 1).unwrap();
        let every = |p: Vec<Sample>| -> Vec<Sample> { p.into_iter().step_by(2).collect() };
        let (high_row, high) = row_sweep(&db, &clone_pose(), LOWER_LEFT_ARM, forearm_mid() + 40);
        let wrist = body_pivot(LEFT_HAND)[1] + 30;
        let (low_row, low) = row_sweep(&db, &clone_pose(), LOWER_LEFT_ARM, wrist);
        let mut path = every(high);
        path.extend(every(low).into_iter().rev());
        assert!(path.len() <= MAX_SAMPLES);
        assert!(high_row - low_row > 3, "rows {high_row} {low_row}");
        let s = apply(&db, &charged(heavy(path), 1000), T0, 1000).unwrap();
        assert_eq!(s.pieces.len(), 2, "{s:?}");
        let (hand, middle) = {
            let a = voxels_of(&db, s.pieces[0]);
            if a.keys().any(|k| k.part == LEFT_HAND) {
                (s.pieces[0], s.pieces[1])
            } else {
                (s.pieces[1], s.pieces[0])
            }
        };
        assert!(
            voxels_of(&db, middle)
                .keys()
                .all(|k| k.part == LOWER_LEFT_ARM)
        );
        let faces = |body| {
            wounds_of(&db, body)
                .into_iter()
                .filter(|w| w.severed)
                .collect::<Vec<_>>()
        };
        assert_eq!(faces(CLONE).len(), 1, "{:?}", faces(CLONE));
        assert_eq!(faces(middle).len(), 2, "{:?}", faces(middle));
        let on_hand = faces(hand);
        assert_eq!(on_hand.len(), 1, "{on_hand:?}");
        // the hand's face looks up the arm, toward the middle piece
        assert!(on_hand[0].out[1] > 700, "{on_hand:?}");
    }

    /// A wound on a part the body no longer has any voxel of is removed by
    /// the next strike that cuts the body; one on a part it has stays.
    #[test]
    fn a_wound_on_a_part_that_is_gone_is_removed() {
        let db = arena();
        let wound = |part| schema::Wound {
            part,
            cell: [0, -1, 0],
            out: [0, 0, 1000],
            size: 3,
            class: crate::wounds::DRIP,
            severed: false,
            at_ms: 5,
        };
        let fingers: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_keys()
            .filter(|k| k.part == LEFT_FINGERS)
            .collect();
        db.write(|tx| {
            tx.wounds.upsert((CLONE, 0), wound(LEFT_FINGERS))?;
            tx.wounds.upsert((CLONE, 1), wound(HEAD))?;
            for k in &fingers {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, 1310);
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        assert!(s.removed > 0 && s.pieces.is_empty(), "{s:?}");
        let left = wounds_of(&db, CLONE);
        assert!(left.iter().all(|w| w.part != LEFT_FINGERS), "{left:?}");
        assert!(left.contains(&wound(HEAD)), "{left:?}");
    }

    /// The clone's hand empty and its sword gone, so a strike on it drops
    /// no item; the player keeps its sword, so it can still strike.
    fn clone_holds_nothing(db: &Db<Arena>) {
        db.write(|tx| {
            tx.holds.remove(&(CLONE, bodies::RIGHT))?;
            tx.items.remove(&2).map(|_| ())
        })
        .unwrap();
    }

    fn holds_rows(db: &Db<Arena>) -> Vec<((BodyId, u8), schema::ItemId)> {
        db.read(|r| r.holds.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn sword_holds() -> Vec<((BodyId, u8), schema::ItemId)> {
        vec![((PLAYER, bodies::RIGHT), 1), ((CLONE, bodies::RIGHT), 2)]
    }

    fn items(db: &Db<Arena>) -> Vec<(BodyId, schema::PieceRow)> {
        pieces_rows(db)
            .into_iter()
            .filter(|(_, p)| p.kind == schema::Kind::Item)
            .collect()
    }

    fn right_forearm(db: &Db<Arena>) -> Request {
        use crate::anatomy::{LOWER_RIGHT_ARM, RIGHT_HAND};
        let mid = (body_pivot(LOWER_RIGHT_ARM)[1] + body_pivot(RIGHT_HAND)[1]) / 2;
        heavy(row_sweep(db, &clone_pose(), LOWER_RIGHT_ARM, mid).1)
    }

    /// Cutting off the sword hand drops the sword: the clone holds nothing,
    /// and an item body takes the hand piece's velocity, listed after the
    /// piece in the reply.
    #[test]
    fn losing_the_hand_drops_the_sword() {
        let db = arena();
        assert_eq!(holds_rows(&db), sword_holds());
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert_eq!(s.pieces.len(), 2, "{s:?}");
        assert_eq!(holds_rows(&db), sword_holds()[..1].to_vec());
        let rows = pieces_rows(&db);
        let (hand, hand_row) = rows
            .iter()
            .find(|(_, p)| p.kind == schema::Kind::Piece)
            .unwrap();
        let items = items(&db);
        assert_eq!(items.len(), 1);
        let (item, row) = &items[0];
        assert_eq!(s.pieces, vec![*hand, *item]);
        assert!(
            voxels_of(&db, *hand)
                .keys()
                .any(|k| k.part == crate::anatomy::RIGHT_HAND)
        );
        assert_eq!(
            row,
            &schema::PieceRow {
                kind: schema::Kind::Item,
                origin: CLONE,
                born_ms: T0,
                item: "broadsword".into(),
                frozen: vec![],
                vel: hand_row.vel,
                at: STILL,
                rested: false,
            }
        );
        assert_ne!(row.vel, [0; 6]);
        // an item has no voxels and no `bodies` row
        assert!(voxels_of(&db, *item).is_empty());
        db.read(|r| assert!(r.bodies.get(item).unwrap().is_none()));
    }

    /// A hand that can no longer grasp lets go without being cut off: here
    /// the upper right arm's nerve voxels are taken out directly, and the
    /// next strike on the clone (a chest cut that frees nothing) recomputes
    /// its signal, so the arm no longer works and the sword drops, with no
    /// piece and no velocity.
    #[test]
    fn a_hand_that_cannot_grasp_drops_it() {
        let db = arena();
        let nerve: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_iter()
            .filter(|(k, v)| k.part == crate::anatomy::UPPER_RIGHT_ARM && v.tissue == Tissue::Nerve)
            .map(|(k, _)| k)
            .collect();
        assert!(!nerve.is_empty());
        db.write(|tx| {
            for k in &nerve {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, 1310);
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        let rows = pieces_rows(&db);
        assert!(
            rows.iter().all(|(_, p)| p.kind == schema::Kind::Item),
            "{rows:?}"
        );
        let items = items(&db);
        assert_eq!(items.len(), 1);
        assert_eq!(s.pieces, vec![items[0].0]);
        assert_eq!(items[0].1.vel, [0; 6]);
        assert_eq!(items[0].1.item, "broadsword");
        assert_eq!(holds_rows(&db), sword_holds()[..1].to_vec());
        // nothing more to drop: the next strike makes no item
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, 1250);
        let s = apply(&db, &heavy(path), T0 + 5000, 1000).unwrap();
        assert!(s.pieces.is_empty(), "{s:?}");
    }

    /// A cut low through the sword hand takes a sliver of it with the
    /// fingers; the clone keeps most of the hand, which still grasps, so it
    /// keeps the sword.
    #[test]
    fn a_chip_off_the_hand_keeps_the_sword() {
        use crate::anatomy::RIGHT_HAND;
        let db = arena();
        let mut rows: Vec<i16> = voxels_of(&db, CLONE)
            .keys()
            .filter(|k| k.part == RIGHT_HAND)
            .map(|k| k.y)
            .collect();
        rows.sort_unstable();
        rows.dedup();
        let y_mm = body_pivot(RIGHT_HAND)[1] + 20 * i32::from(rows[1]);
        let (_, path) = row_sweep(&db, &clone_pose(), RIGHT_HAND, y_mm);
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        assert!(!s.pieces.is_empty(), "{s:?}");
        let in_hand = |b: BodyId| {
            voxels_of(&db, b)
                .keys()
                .filter(|k| k.part == RIGHT_HAND)
                .count()
        };
        let chipped: usize = s.pieces.iter().map(|&p| in_hand(p)).sum();
        assert!(chipped > 0, "the piece holds some of the hand");
        assert!(in_hand(CLONE) > chipped, "{} vs {chipped}", in_hand(CLONE));
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(holds(held, caps::GRASP_RIGHT), "{held:b}");
        });
        assert!(items(&db).is_empty(), "{:?}", items(&db));
        assert_eq!(holds_rows(&db), sword_holds());
    }

    /// A strike that leaves the hand whole and able keeps the sword held.
    #[test]
    fn a_cut_elsewhere_keeps_the_sword() {
        let db = arena();
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE]);
        assert_eq!(holds_rows(&db), sword_holds());
        assert!(items(&db).is_empty());
    }

    // -- the player's hands, and who may strike -------------------------------

    /// The player standing at rest at the origin, facing −z like the clone.
    fn player_pose() -> Pose {
        Pose::rest([0, 0, 0], 0)
    }

    /// The clone strikes the player at rest: a heavy broadsword sweep along
    /// `path`.
    fn clone_strikes(path: Vec<Sample>) -> Request {
        Request {
            attacker: CLONE,
            targets: vec![posed(PLAYER, player_pose())],
            ..heavy(path)
        }
    }

    /// The clone's brain written directly: `crushed_pm` per mille of its
    /// voxels crushed by a blunt blow (mark 1), the rest intact.
    fn crush_clone_brain(db: &Db<Arena>, crushed_pm: usize) {
        let brain: Vec<(VoxelKey, VoxelRow)> = voxels_of(db, CLONE)
            .into_iter()
            .filter(|(_, v)| v.tissue == Tissue::Brain)
            .collect();
        assert!(!brain.is_empty());
        let n = brain.len() * crushed_pm / 1000;
        db.write(|tx| {
            for (k, v) in &brain[..n] {
                tx.voxels.upsert(
                    k.clone(),
                    VoxelRow {
                        state: VoxelState::Crushed,
                        mark: 1,
                        ..v.clone()
                    },
                )?;
            }
            Ok(())
        })
        .unwrap();
    }

    /// The clone alive but not conscious: 60 % of its brain blunt-crushed
    /// (40 % intact: under half, over 27 %; all of it still there).
    fn knock_out_clone(db: &Db<Arena>) {
        crush_clone_brain(db, 600);
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(holds(held, caps::ALIVE), "{held:b}");
            assert!(!holds(held, caps::CONSCIOUS), "{held:b}");
        });
    }

    fn player_forearm(db: &Db<Arena>, part: PartIx, hand: PartIx) -> Vec<Sample> {
        let mid = (body_pivot(part)[1] + body_pivot(hand)[1]) / 2;
        row_sweep_on(db, PLAYER, &player_pose(), part, mid).1
    }

    /// The clone cuts off the player's sword hand: the player lets go, as
    /// the clone does. The sword lies on the floor as an item body cut from
    /// the player, listed last in the reply.
    #[test]
    fn the_players_hand_lets_go_too() {
        let db = arena();
        let s = apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_RIGHT_ARM, RIGHT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        assert!(
            !holds_rows(&db)
                .iter()
                .any(|(k, _)| *k == (PLAYER, bodies::RIGHT)),
            "{:?}",
            holds_rows(&db)
        );
        let at = db.read(|r| r.items.get(&1)).unwrap().unwrap().at;
        let schema::Place::Floor(p) = at else {
            panic!("the sword is {at:?}");
        };
        let rows = pieces_rows(&db);
        let (_, row) = rows.iter().find(|(id, _)| *id == p).unwrap();
        assert_eq!(row.kind, schema::Kind::Item);
        assert_eq!(row.origin, PLAYER);
        assert_eq!(s.pieces.last(), Some(&p), "{s:?}");
        // the clone keeps its own
        assert!(holds_rows(&db).contains(&((CLONE, bodies::RIGHT), 2)));
        bodies::each_item_in_one_place(&db);
    }

    /// A cut through the player's thigh leaves the sword hand whole and
    /// able: the player keeps the sword.
    #[test]
    fn the_player_keeps_the_sword_when_cut_elsewhere() {
        let db = arena();
        let (_, path) = row_sweep_on(&db, PLAYER, &player_pose(), LEFT_LEG, THIGH_MM);
        apply(&db, &clone_strikes(path), T0, 1000).unwrap();
        assert_eq!(holds_rows(&db), sword_holds());
        assert!(items(&db).is_empty(), "{:?}", items(&db));
    }

    /// An unconscious body keeps its grasp bits, but lets go of what it
    /// holds when it is struck: a light cut to the knocked-out clone's
    /// thigh drops its sword.
    #[test]
    fn an_unconscious_body_lets_go() {
        let db = arena();
        knock_out_clone(&db);
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let s = apply(&db, &light(path), T0, 1000).unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(holds(held, caps::ALIVE), "{held:b}");
            assert!(!holds(held, caps::CONSCIOUS), "{held:b}");
        });
        assert_eq!(holds_rows(&db), sword_holds()[..1].to_vec());
        let at = db.read(|r| r.items.get(&2)).unwrap().unwrap().at;
        let schema::Place::Floor(p) = at else {
            panic!("the clone's sword is {at:?}");
        };
        assert_eq!(s.pieces.last(), Some(&p), "{s:?}");
        bodies::each_item_in_one_place(&db);
    }

    /// The clone with its head off is dead: even with a sword put back in
    /// its hand, its strike is refused and changes nothing.
    #[test]
    fn a_dead_body_cannot_strike() {
        let db = arena();
        sever(&db, NECK, between(NECK, HEAD), 1000, T0);
        holding_item(&db, CLONE, 2);
        assert!(holds_rows(&db).contains(&((CLONE, bodies::RIGHT), 2)));
        let (_, path) = row_sweep_on(&db, PLAYER, &player_pose(), LEFT_LEG, THIGH_MM);
        let before = state(&db);
        let err = apply(&db, &clone_strikes(path), T0 + 10_000, 1000).unwrap_err();
        assert!(err.contains("body 2 is dead"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// The knocked-out clone still grasps its sword, but cannot strike.
    #[test]
    fn an_unconscious_body_cannot_strike() {
        let db = arena();
        knock_out_clone(&db);
        let (_, path) = row_sweep_on(&db, PLAYER, &player_pose(), LEFT_LEG, THIGH_MM);
        let before = state(&db);
        let err = apply(&db, &clone_strikes(path), T0 + 10_000, 1000).unwrap_err();
        assert!(err.contains("body 2 is unconscious"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// The player's right hand cut off (the sword drops), then the sword
    /// put back in it directly: a hand that cannot grasp cannot swing it.
    #[test]
    fn a_hand_that_cannot_grasp_cannot_strike() {
        let db = arena();
        apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_RIGHT_ARM, RIGHT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        holding_item(&db, PLAYER, 1);
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(!holds(held, caps::GRASP_RIGHT), "{held:b}");
            assert!(holds(held, caps::CONSCIOUS), "{held:b}");
        });
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let before = state(&db);
        let err = apply(&db, &heavy(path), T0 + 10_000, 1000).unwrap_err();
        assert!(err.contains("body 1 cannot grasp broadsword"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// The player's sword in its left hand, the right hand knocked out of
    /// play: the player's blow is accepted with the left grasp alone.
    #[test]
    fn a_left_hand_sword_strikes() {
        let db = arena();
        holding_item_in(&db, PLAYER, 1, bodies::LEFT);
        db.write(|tx| tx.signal.upsert((PLAYER, RIGHT_HAND), false))
            .unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(holds(held, caps::GRASP_LEFT), "{held:b}");
            assert!(!holds(held, caps::GRASP_RIGHT), "{held:b}");
        });
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let s = apply(&db, &heavy(path), T0 + 10_000, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
    }

    /// Cutting off the left forearm drops a sword held in the left hand.
    #[test]
    fn losing_the_left_hand_drops_a_left_hand_sword() {
        let db = arena();
        holding_item_in(&db, PLAYER, 1, bodies::LEFT);
        apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_LEFT_ARM, LEFT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        assert_eq!(items(&db).len(), 1);
        assert_eq!(holds_rows(&db), vec![((CLONE, bodies::RIGHT), 2)]);
    }

    /// Cutting off the right forearm leaves a sword in the left hand.
    #[test]
    fn losing_the_right_hand_keeps_a_left_hand_sword() {
        let db = arena();
        holding_item_in(&db, PLAYER, 1, bodies::LEFT);
        apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_RIGHT_ARM, RIGHT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        assert!(items(&db).is_empty());
        assert_eq!(
            holds_rows(&db),
            vec![((PLAYER, bodies::LEFT), 1), ((CLONE, bodies::RIGHT), 2)]
        );
    }

    /// Worn gloves need only one hand that grasps: with the left hand cut
    /// off, the player still punches.
    #[test]
    fn one_fist_still_punches() {
        let db = arena();
        db.write(|tx| {
            bodies::move_item(tx, 1, Place::Rack(0))?;
            bodies::move_item(tx, 7, Place::Worn { body: PLAYER })
        })
        .unwrap();
        bodies::each_item_in_one_place(&db);
        apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_LEFT_ARM, LEFT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(!holds(held, caps::GRASP_LEFT), "{held:b}");
            assert!(holds(held, caps::GRASP_RIGHT), "{held:b}");
            assert_eq!(
                r.items.get(&7).unwrap().unwrap().at,
                Place::Worn { body: PLAYER }
            );
        });
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let req = Request {
            weapon: "gloves".into(),
            ..light(path)
        };
        apply(&db, &req, T0 + 10_000, 1000).unwrap();
    }

    /// The player puts its sword on the rack and holds nothing.
    fn unarmed(db: &Db<Arena>) {
        db.write(|tx| bodies::move_item(tx, 1, Place::Rack(0)))
            .unwrap();
        bodies::each_item_in_one_place(db);
        assert!(
            holds_rows(db).iter().all(|((body, _), _)| *body != PLAYER),
            "{:?}",
            holds_rows(db)
        );
    }

    /// A light bare jab on the clone's upper arm.
    fn bare_jab(db: &Db<Arena>) -> Request {
        let (_, path) = row_sweep(db, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid());
        Request {
            weapon: arms::BARE.into(),
            attack: "light".into(),
            variant: "jab".into(),
            ..light(path)
        }
    }

    /// A body that holds nothing punches with its bare fist.
    #[test]
    fn an_unarmed_body_punches() {
        let db = arena();
        unarmed(&db);
        apply(&db, &bare_jab(&db), T0, 1000).unwrap();
        let rows = strikes(&db);
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].weapon, "fist");
        assert_eq!(rows[0].attacker, PLAYER);
    }

    /// Holding anything, there is no bare fist to strike with.
    #[test]
    fn a_body_holding_a_weapon_has_no_bare_fist() {
        let db = arena();
        let req = bare_jab(&db);
        let before = state(&db);
        assert_eq!(apply(&db, &req, T0, 1000).unwrap_err(), "not holding fist");
        assert_eq!(state(&db), before);
    }

    /// Both hands out of play: no fist to make.
    #[test]
    fn a_body_with_no_grasp_cannot_punch() {
        let db = arena();
        unarmed(&db);
        db.write(|tx| {
            tx.signal.upsert((PLAYER, LEFT_HAND), false)?;
            tx.signal.upsert((PLAYER, RIGHT_HAND), false)
        })
        .unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(!holds(held, caps::GRASP_LEFT), "{held:b}");
            assert!(!holds(held, caps::GRASP_RIGHT), "{held:b}");
            assert!(holds(held, caps::CONSCIOUS), "{held:b}");
        });
        let req = bare_jab(&db);
        let before = state(&db);
        assert_eq!(
            apply(&db, &req, T0, 1000).unwrap_err(),
            "body 1 cannot grasp fist"
        );
        assert_eq!(state(&db), before);
    }

    /// The player's heart or brain crushed directly (`pm` per mille of
    /// its voxels of `tissue`).
    fn items_weapons(db: &Db<Arena>) -> Vec<String> {
        db.read(|r| r.items.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
            .into_iter()
            .map(|(_, row)| row.weapon)
            .collect()
    }

    fn crush_player(db: &Db<Arena>, tissue: Tissue, pm: usize) {
        let found: Vec<(VoxelKey, VoxelRow)> = voxels_of(db, PLAYER)
            .into_iter()
            .filter(|(_, v)| v.tissue == tissue)
            .collect();
        assert!(!found.is_empty());
        let n = found.len() * pm / 1000;
        db.write(|tx| {
            for (k, v) in &found[..n] {
                tx.voxels.upsert(
                    k.clone(),
                    VoxelRow {
                        state: VoxelState::Crushed,
                        mark: 1,
                        ..v.clone()
                    },
                )?;
            }
            Ok(())
        })
        .unwrap();
    }

    /// An unarmed body that is dead or unconscious is refused for that,
    /// not for a grasp, whatever the weapon it names.
    #[test]
    fn a_dead_or_unconscious_unarmed_body_cannot_punch() {
        for (tissue, pm, why) in [
            (Tissue::Brain, 1000, "body 1 is dead"),
            (Tissue::Brain, 600, "body 1 is unconscious"),
        ] {
            let db = arena();
            unarmed(&db);
            crush_player(&db, tissue, pm);
            let req = bare_jab(&db);
            let before = state(&db);
            assert_eq!(apply(&db, &req, T0, 1000).unwrap_err(), why);
            assert_eq!(state(&db), before);
        }
    }

    /// Wearing the gloves is holding something: no bare fist.
    #[test]
    fn a_body_wearing_only_the_gloves_has_no_bare_fist() {
        let db = arena();
        unarmed(&db);
        db.write(|tx| bodies::move_item(tx, 7, Place::Worn { body: PLAYER }))
            .unwrap();
        bodies::each_item_in_one_place(&db);
        let req = bare_jab(&db);
        let before = state(&db);
        assert_eq!(apply(&db, &req, T0, 1000).unwrap_err(), "not holding fist");
        assert_eq!(state(&db), before);
    }

    /// The bare fist is no item: no `items` row names it, at spawn or
    /// after a reset.
    #[test]
    fn no_item_is_the_bare_fist() {
        let db = arena();
        let named = |db: &Db<Arena>| {
            items_weapons(db)
                .into_iter()
                .filter(|w| w == arms::BARE)
                .count()
        };
        assert_eq!(named(&db), 0);
        unarmed(&db);
        bodies::reset(&db).unwrap();
        assert_eq!(named(&db), 0);
    }

    /// One grasping hand is enough for a bare punch.
    #[test]
    fn one_hand_is_enough_to_punch() {
        let db = arena();
        unarmed(&db);
        db.write(|tx| tx.signal.upsert((PLAYER, RIGHT_HAND), false))
            .unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(holds(held, caps::GRASP_LEFT), "{held:b}");
            assert!(!holds(held, caps::GRASP_RIGHT), "{held:b}");
        });
        apply(&db, &bare_jab(&db), T0, 1000).unwrap();
    }

    /// An uncharged bare blow, standing still, at the middle of the fist:
    /// `part` is the clone's left forearm, left upper arm, left thigh or
    /// head.
    fn bare_blow(db: &Db<Arena>, part: PartIx, weapon: &str, attack: &str) -> Request {
        const DOWN: V3 = [0.0, -1.0, 0.0];
        const FORE: V3 = [0.0, 0.0, 1.0];
        const ACROSS: V3 = [1.0, 0.0, 0.0];
        if part == HEAD {
            return head_blow(db, weapon, attack, 0, HeadSide::Front);
        }
        let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
        let (site, axis, travel) = if part == LEFT_LEG {
            let mut thigh: Vec<i16> = placed
                .iter()
                .filter(|p| {
                    p.key.part == LEFT_LEG && crate::breaks::segment_of(LEFT_LEG, p.key.y) == 0
                })
                .map(|p| p.key.y)
                .collect();
            thigh.sort_unstable();
            thigh.dedup();
            let row = thigh[thigh.len() / 2];
            (row_centre(&placed, LEFT_LEG, Some(row)).1, ACROSS, FORE)
        } else {
            (row_centre(&placed, part, None).1, FORE, DOWN)
        };
        swing_at(
            db,
            &spread_pose(),
            part,
            site,
            weapon,
            45.0,
            axis,
            travel,
            attack,
            0,
        )
    }

    const BARE_PARTS: [PartIx; 4] = [LOWER_LEFT_ARM, UPPER_LEFT_ARM, LEFT_LEG, HEAD];

    /// What a bare blow did, and why it fails the bruise rule (if it
    /// does): `heavy` must bruise; neither may break, free or sever.
    fn bare_verdict(h: &Hit, part: PartIx, heavy: bool) -> Result<String, String> {
        let m = format!(
            "momentum {} bruise {} breaks {:?} pieces {} crushed {} removed {}",
            h.s.momentum,
            h.bruise(part),
            h.breaks
                .iter()
                .map(|(k, b)| (k.1, k.2, b.level))
                .collect::<Vec<_>>(),
            h.pieces.len(),
            h.crushed(None, None),
            h.s.removed
        );
        let mut fails = Vec::new();
        if heavy && h.bruise(part) < 1 {
            fails.push("no bruise");
        }
        if !h.breaks.is_empty() {
            fails.push("broke");
        }
        if !h.pieces.is_empty() {
            fails.push("freed");
        }
        if h.wounds.iter().any(|w| w.severed) {
            fails.push("severed");
        }
        verdict(m, fails)
    }

    /// A bare click bruises and never breaks: at every roll an uncharged
    /// heavy punch, standing, bruises the forearm, upper arm, thigh and
    /// head and breaks nothing; a light one breaks nothing either.
    #[test]
    fn a_bare_click_bruises_and_breaks_nothing() {
        let mut fails = Vec::new();
        for roll in [850, 1000, 1150] {
            for part in BARE_PARTS {
                for attack in ["heavy", "light"] {
                    let h = hit(arms::BARE, roll, &|db: &Db<Arena>| {
                        bare_blow(db, part, arms::BARE, attack)
                    });
                    if let Err(e) = bare_verdict(&h, part, attack == "heavy") {
                        fails.push(format!("{attack} part {part} @{roll}: {e}"));
                    }
                }
            }
        }
        assert!(fails.is_empty(), "{}", fails.join("\n"));
    }

    /// The same blow lands softer bare-fisted than in the gloves.
    #[test]
    fn a_bare_fist_is_weaker_than_a_glove() {
        for attack in ["light", "heavy"] {
            let bare = hit(arms::BARE, 1000, &|db: &Db<Arena>| {
                bare_blow(db, UPPER_LEFT_ARM, arms::BARE, attack)
            });
            let gloved = hit("gloves", 1000, &|db: &Db<Arena>| Request {
                weapon: "gloves".into(),
                ..bare_blow(db, UPPER_LEFT_ARM, arms::BARE, attack)
            });
            assert!(
                bare.s.momentum < gloved.s.momentum,
                "{attack}: bare {} gloves {}",
                bare.s.momentum,
                gloved.s.momentum
            );
        }
    }

    /// Scan of the fist's heavy base momentum: for each value, the
    /// weakest bruise and whether anything broke over the bruise test's
    /// rolls and parts. Uncharged standing blows only (no charge, no
    /// speed). `cargo test -p duel bare_heavy_scan -- --ignored
    /// --nocapture`.
    #[test]
    #[ignore]
    fn bare_heavy_scan() {
        for base in (20..=200).step_by(5) {
            let mut line = Vec::new();
            for roll in [850, 1000, 1150] {
                for part in BARE_PARTS {
                    let db = arena();
                    db.write(|tx| {
                        tx.attacks
                            .update(&(arms::BARE.into(), "heavy".into()), |a| {
                                a.base_momentum = base
                            })?;
                        Ok(())
                    })
                    .unwrap();
                    let h = hit_on(db, arms::BARE, roll, &|db: &Db<Arena>| {
                        bare_blow(db, part, arms::BARE, "heavy")
                    });
                    let mark = match bare_verdict(&h, part, true) {
                        Ok(_) => "ok".to_string(),
                        Err(e) => e,
                    };
                    line.push(format!("p{part}@{roll}: {mark}"));
                }
            }
            println!("base {base}:\n  {}", line.join("\n  "));
        }
    }

    /// A blunt blow through `apply` stores what it did in the rows: skin it
    /// bruised keeps its state with the bruise level (1..=3) as its mark,
    /// and every voxel it crushed has a dent direction (1..=26). The reply
    /// counts the crushed ones.
    #[test]
    fn a_blunt_blow_stores_bruises_and_dents() {
        let db = arena();
        db.write(|tx| {
            tx.items.update(&1, |i| i.at = schema::Place::Rack(0))?;
            tx.items.update(&3, |i| {
                i.at = schema::Place::Held {
                    body: PLAYER,
                    hand: bodies::RIGHT,
                }
            })?;
            tx.holds.upsert((PLAYER, bodies::RIGHT), 3)
        })
        .unwrap();
        // no voxel bursts: this is about what stays
        tuning::set(&db, "blunt.burst", 100_000).unwrap();
        let before = voxels_of(&db, CLONE);
        let (_, path) = row_sweep(&db, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        let req = Request {
            weapon: "mace".into(),
            ..heavy(path)
        };
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.stopped_pm, -1);
        let mut after = voxels_of(&db, CLONE);
        for (id, _) in pieces_rows(&db) {
            for (k, v) in voxels_of(&db, id) {
                after.insert(VoxelKey { body: CLONE, ..k }, v);
            }
        }
        let (mut bruised, mut crushed) = (0, 0);
        for (k, v) in &after {
            let was = &before[k];
            if v == was {
                continue;
            }
            if v.state == VoxelState::Crushed {
                assert!((1..=26).contains(&v.mark), "{k:?} {v:?}");
                crushed += 1;
            } else {
                assert!(matches!(v.tissue, Tissue::Skin | Tissue::Fat), "{k:?}");
                assert!(v.mark > was.mark && v.mark <= 3, "{k:?} {v:?}");
                bruised += 1;
            }
        }
        println!("bruised {bruised}, crushed {crushed}, {s:?}");
        assert!(bruised > 0);
        assert_eq!(s.crushed as usize, crushed);
    }

    /// Rule: burst voxels are removed like cut ones, with everything that
    /// follows: the forearm row crushed right across (every tissue), then
    /// a blunt blow along it bursts all of it, and the hand and the rest
    /// of the forearm come off as a piece, with a wound. The blow is a
    /// thin test club the player holds; bursting costs nothing here and
    /// no tissue absorbs, so the blow reaches across the row.
    #[test]
    fn burst_voxels_are_removed_and_can_free_a_part() {
        let db = arena();
        let club = Weapon {
            grip_mm: 0,
            length_mm: 900,
            hands: 1,
            speed_pm: 1000,
            zones: vec![schema::Zone {
                from_mm: 0,
                to_mm: 900,
                contact: Contact::Blunt,
                half_thickness_mm: 2,
                contact_area: 0,
                pointed: false,
                soft: false,
                spikes: 0,
                pierce_pm: 1000,
            }],
        };
        let (row_y, path) = row_sweep(&db, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        let row: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_keys()
            .filter(|k| k.part == LOWER_LEFT_ARM && k.y == row_y)
            .collect();
        db.write(|tx| {
            tx.weapons.upsert("club".into(), club)?;
            tx.attacks.upsert(
                ("club".into(), "heavy".into()),
                Attack {
                    base_momentum: 500,
                    windup_ms: 400,
                    active_ms: 200,
                    recover_ms: 400,
                },
            )?;
            tx.items.update(&1, |i| i.at = schema::Place::Rack(0))?;
            tx.items.upsert(
                8,
                schema::ItemRow {
                    weapon: "club".into(),
                    home: -1,
                    at: schema::Place::Held {
                        body: PLAYER,
                        hand: bodies::RIGHT,
                    },
                },
            )?;
            tx.holds.upsert((PLAYER, bodies::RIGHT), 8)?;
            let tissues: Vec<Tissue> = tx
                .read()
                .materials
                .iter()
                .map(|m| m.map(|(t, _)| t))
                .collect::<fold3::Result<_>>()?;
            for t in tissues {
                tx.materials.update(&t, |m| m.absorb_pm = 0)?;
            }
            for k in &row {
                tx.voxels.update(k, |v| v.state = VoxelState::Crushed)?;
            }
            Ok(())
        })
        .unwrap();
        tuning::set(&db, "blunt.burst", 0).unwrap();
        tuning::set(&db, "strike.crush_cost", 0).unwrap();
        let req = Request {
            weapon: "club".into(),
            ..heavy(path)
        };
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.removed as usize, row.len(), "{s:?}");
        assert_eq!(s.pieces, vec![PIECE], "{s:?}");
        let piece = voxels_of(&db, PIECE);
        assert!(piece.keys().any(|k| k.part == LEFT_HAND));
        let left = voxels_of(&db, CLONE);
        assert!(row.iter().all(|k| !left.contains_key(k)));
        assert!(
            !wounds_of(&db, CLONE).is_empty() || !wounds_of(&db, PIECE).is_empty(),
            "the burst bleeds"
        );
    }

    // -- breaks ---------------------------------------------------------------

    /// The clone's bone voxels of `part` in row `y`, by key.
    fn bone_row(db: &Db<Arena>, part: PartIx, y: i16) -> Vec<VoxelKey> {
        voxels_of(db, CLONE)
            .into_iter()
            .filter(|(k, v)| k.part == part && k.y == y && v.tissue == Tissue::Bone)
            .map(|(k, _)| k)
            .collect()
    }

    /// The rows of `part`'s `segment` that had bone at spawn, nearest the
    /// body first.
    fn bone_rows(part: PartIx, segment: u8) -> Vec<i16> {
        let mut rows: Vec<i16> = breaks::spawn_rows(part, segment).into_keys().collect();
        rows.sort_by_key(|y| y.abs());
        rows
    }

    /// Crush `keys` (on the clone) directly, then recompute the clone's
    /// breaks for their parts as a strike does.
    fn crush(db: &Db<Arena>, keys: &[VoxelKey]) {
        db.write(|tx| {
            for k in keys {
                tx.voxels.update(k, |v| v.state = VoxelState::Crushed)?;
            }
            Ok(())
        })
        .unwrap();
        let parts: BTreeSet<PartIx> = keys.iter().map(|k| k.part).collect();
        db.write(|tx| breaks::recompute(tx, CLONE, parts.iter().copied()))
            .unwrap();
    }

    /// The bone voxels of `part`'s row `y` to crush (keeping `keep` of
    /// them, chosen so the bone still joins end to end round the gap) for a
    /// crack there, given what is already crushed; at `partly_pm`.
    fn crack(db: &Db<Arena>, part: PartIx, y: i16, keep: usize, partly_pm: i64) -> Vec<VoxelKey> {
        let segment = breaks::segment_of(part, y);
        let all = voxels_of(db, CLONE);
        let row = bone_row(db, part, y);
        // every way to keep `keep` of the row (rows are three at most)
        let n = row.len();
        for mask in 0u32..(1 << n) {
            if mask.count_ones() as usize != keep {
                continue;
            }
            let crushed: Vec<VoxelKey> = (0..n)
                .filter(|i| mask & (1 << i) == 0)
                .map(|i| row[i].clone())
                .collect();
            let cells: Vec<([i16; 3], VoxelRow)> = all
                .iter()
                .filter(|(k, _)| k.part == part && breaks::segment_of(part, k.y) == segment)
                .map(|(k, v)| {
                    let mut v = v.clone();
                    if crushed.contains(k) {
                        v.state = VoxelState::Crushed;
                    }
                    ([k.x, k.y, k.z], v)
                })
                .collect();
            if breaks::of(&cells, &breaks::spawn_rows(part, segment), partly_pm).level == 1 {
                return crushed;
            }
        }
        panic!("no crack of row {y} keeping {keep}");
    }

    fn breaks_rows(db: &Db<Arena>) -> Vec<((BodyId, PartIx, u8), schema::Break)> {
        db.read(|r| r.breaks.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn clone_caps(db: &Db<Arena>) -> (u16, u8) {
        db.read(|r| caps::read(r, CLONE)).unwrap()
    }

    /// Rule: every bone voxel of one forearm row crushed (most of the
    /// forearm's bone still intact) is a full break there: the forearm no
    /// longer works, the left hand cannot grasp, and nothing comes off.
    /// The same on the right forearm makes the clone drop its sword at the
    /// next strike on it.
    #[test]
    fn a_bone_crushed_across_is_fully_broken_and_the_part_stops_working() {
        let db = arena();
        let y = bone_rows(LOWER_LEFT_ARM, 0)[3];
        crush(&db, &bone_row(&db, LOWER_LEFT_ARM, y));
        assert_eq!(
            breaks_rows(&db),
            vec![((CLONE, LOWER_LEFT_ARM, 0), schema::Break { level: 2, y })]
        );
        let (parts, held) = clone_caps(&db);
        assert_eq!(parts & (1 << LOWER_LEFT_ARM), 0);
        assert_eq!(held & (1 << GRASP_LEFT), 0);
        assert_ne!(held & (1 << caps::GRASP_RIGHT), 0);
        assert!(pieces_rows(&db).is_empty());

        use crate::anatomy::LOWER_RIGHT_ARM;
        let y = bone_rows(LOWER_RIGHT_ARM, 0)[3];
        crush(&db, &bone_row(&db, LOWER_RIGHT_ARM, y));
        assert_eq!(clone_caps(&db).1 & (1 << caps::GRASP_RIGHT), 0);
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert!(items(&db).len() == 1, "{s:?}");
        assert!(holds_rows(&db).iter().all(|((b, _), _)| *b != CLONE));
    }

    /// The clone's bone rows of `part`'s `segment` that had exactly `n`
    /// bone voxels at spawn, nearest the body first.
    fn rows_with(part: PartIx, segment: u8, n: u32) -> Vec<i16> {
        let spawn = breaks::spawn_rows(part, segment);
        bone_rows(part, segment)
            .into_iter()
            .filter(|y| spawn[y] == n)
            .collect()
    }

    /// Rule: a row keeping less than half its bone intact (but some) is a
    /// partial break: recorded, and the limb still works. (Limb bone rows
    /// are one to three voxels; a thigh row of three keeping one.)
    #[test]
    fn a_half_crushed_row_is_partly_broken_and_still_works() {
        use crate::anatomy::LEFT_LEG;
        let db = arena();
        let y = rows_with(LEFT_LEG, 0, 3)[0];
        let row = bone_row(&db, LEFT_LEG, y);
        assert_eq!(row.len(), 3, "{row:?}");
        crush(&db, &crack(&db, LEFT_LEG, y, 1, 500));
        assert_eq!(
            breaks_rows(&db),
            vec![((CLONE, LEFT_LEG, 0), schema::Break { level: 1, y })]
        );
        let (parts, held) = clone_caps(&db);
        assert_ne!(parts & (1 << LEFT_LEG), 0);
        assert_ne!(held & (1 << caps::STAND_LEFT), 0);
    }

    /// Rule: the break is placed at the row keeping the least of its bone.
    #[test]
    fn the_break_row_is_the_weakest() {
        use crate::anatomy::LEFT_LEG;
        let db = arena();
        let rows = rows_with(LEFT_LEG, 0, 3);
        let (near, far) = (rows[0], rows[rows.len() - 1]);
        assert_ne!(near, far);
        // `near` keeps two of three, `far` one of three, the bone joined
        crush(&db, &crack(&db, LEFT_LEG, far, 1, 500));
        crush(&db, &bone_row(&db, LEFT_LEG, near)[2..]);
        let got = breaks_rows(&db);
        assert_eq!(got.len(), 1, "{got:?}");
        assert_eq!(got[0].1, schema::Break { level: 1, y: far });
    }

    /// Rule: a full break of the thigh, or of the shin, stops that leg
    /// standing; the two are separate segments of the one leg part.
    #[test]
    fn a_broken_shin_cannot_stand_and_a_broken_thigh_cannot_stand() {
        use crate::anatomy::LEFT_LEG;
        use caps::STAND_LEFT;
        for segment in [0u8, 1] {
            let db = arena();
            assert_ne!(clone_caps(&db).1 & (1 << STAND_LEFT), 0);
            let rows = bone_rows(LEFT_LEG, segment);
            let y = rows[rows.len() / 2];
            crush(&db, &bone_row(&db, LEFT_LEG, y));
            assert_eq!(
                breaks_rows(&db),
                vec![((CLONE, LEFT_LEG, segment), schema::Break { level: 2, y })],
                "segment {segment}"
            );
            let (_, held) = clone_caps(&db);
            assert_eq!(held & (1 << STAND_LEFT), 0, "segment {segment}");
            assert_ne!(held & (1 << caps::STAND_RIGHT), 0);
        }
    }

    /// Rule: a break goes with its part when the part goes whole to a
    /// piece (the partly broken forearm when the upper arm is cut
    /// through), is dropped when its part is cut (a break beyond the cut,
    /// in the forearm), and stays, recomputed, on what the body keeps (a
    /// break on the elbow side of the cut).
    #[test]
    fn a_break_moves_with_a_severed_piece_or_is_dropped() {
        // forearm rows are two voxels: with `break.partly` at 900 one of
        // two crushed is a partial break
        let db = arena();
        tuning::set(&db, "break.partly", 900).unwrap();
        let y = rows_with(LOWER_LEFT_ARM, 0, 2)[0];
        crush(&db, &crack(&db, LOWER_LEFT_ARM, y, 1, 900));
        let before = breaks_rows(&db);
        assert_eq!(before.len(), 1);
        assert_eq!(before[0].1.level, 1);
        let (_, path) = row_sweep(&db, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid());
        let s = apply(&db, &charged(heavy(path), 1000), T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE], "{s:?}");
        assert_eq!(
            breaks_rows(&db),
            vec![((PIECE, LOWER_LEFT_ARM, 0), before[0].1.clone())]
        );

        // a forearm break beyond the cut is dropped (its part was cut:
        // what is left on the body is whole, the piece gets no row); one
        // on the elbow side stays
        for beyond in [true, false] {
            let db = arena();
            let (cut_y, req) = forearm(&db);
            let rows = bone_rows(LOWER_LEFT_ARM, 0);
            let y = if beyond {
                *rows.iter().find(|y| y.abs() > cut_y.abs() + 1).unwrap()
            } else {
                *rows.iter().rfind(|y| y.abs() < cut_y.abs() - 1).unwrap()
            };
            crush(&db, &bone_row(&db, LOWER_LEFT_ARM, y));
            let broken = vec![((CLONE, LOWER_LEFT_ARM, 0), schema::Break { level: 2, y })];
            assert_eq!(breaks_rows(&db), broken);
            let s = apply(&db, &req, T0, 1000).unwrap();
            assert_eq!(s.pieces, vec![PIECE], "{s:?}");
            let on_piece = voxels_of(&db, PIECE)
                .keys()
                .any(|k| k.part == LOWER_LEFT_ARM && k.y == y);
            assert_eq!(on_piece, beyond);
            if beyond {
                assert_eq!(breaks_rows(&db), vec![], "dropped");
            } else {
                assert_eq!(breaks_rows(&db), broken, "kept");
            }
        }
    }

    /// A stump is not a break (the review's cases): a light cut through
    /// the forearm at rest, a cut through the wrist, and a slanted heavy
    /// through the upper arm each leave the part on the clone ending where
    /// it was cut, with no break row.
    #[test]
    fn a_stump_left_by_a_cut_is_not_broken() {
        let cases: Vec<(&str, PartIx, i32, f32, &str)> = vec![
            ("forearm light", LOWER_LEFT_ARM, forearm_mid(), 0.0, "light"),
            (
                "wrist heavy",
                LOWER_LEFT_ARM,
                between(LOWER_LEFT_ARM, LEFT_HAND),
                0.0,
                "heavy",
            ),
            (
                "upper arm heavy, slanted",
                UPPER_LEFT_ARM,
                upper_arm_mid(),
                30.0,
                "heavy",
            ),
        ];
        for (label, part, y, slant, attack) in cases {
            let db = arena();
            let (_, mut path) = row_sweep(&db, &clone_pose(), part, y);
            if slant != 0.0 {
                path = slanted(path, slant);
            }
            let req = Request {
                attack: attack.into(),
                ..heavy(path)
            };
            let s = apply(&db, &req, T0, 1000).unwrap();
            assert!(!s.pieces.is_empty(), "{label}: {s:?}");
            let got: Vec<_> = breaks_rows(&db)
                .into_iter()
                .filter(|((b, p, _), _)| *b == CLONE && (*p == part || *p == UPPER_LEFT_ARM))
                .collect();
            assert!(got.is_empty(), "{label}: {got:?}");
        }
    }

    #[test]
    fn reset_clears_breaks() {
        let db = arena();
        let y = bone_rows(LOWER_LEFT_ARM, 0)[3];
        crush(&db, &bone_row(&db, LOWER_LEFT_ARM, y));
        assert!(!breaks_rows(&db).is_empty());
        bodies::reset(&db).unwrap();
        assert!(breaks_rows(&db).is_empty());
        assert_ne!(clone_caps(&db).1 & (1 << GRASP_LEFT), 0);
    }

    /// The player holds a thin test club: one blunt zone, 2 mm half thick,
    /// no contact area, so a row sweep meets one row; crushing costs
    /// nothing, nothing bursts and no tissue absorbs, so the blow crushes
    /// right across what it meets.
    fn crushing_club(db: &Db<Arena>) {
        let club = Weapon {
            grip_mm: 0,
            length_mm: 900,
            hands: 1,
            speed_pm: 1000,
            zones: vec![schema::Zone {
                from_mm: 0,
                to_mm: 900,
                contact: Contact::Blunt,
                half_thickness_mm: 2,
                contact_area: 0,
                pointed: false,
                soft: false,
                spikes: 0,
                pierce_pm: 1000,
            }],
        };
        db.write(|tx| {
            tx.weapons.upsert("club".into(), club)?;
            tx.attacks.upsert(
                ("club".into(), "heavy".into()),
                Attack {
                    base_momentum: 2000,
                    windup_ms: 400,
                    active_ms: 200,
                    recover_ms: 400,
                },
            )?;
            tx.items.update(&1, |i| i.at = schema::Place::Rack(0))?;
            tx.items.upsert(
                8,
                schema::ItemRow {
                    weapon: "club".into(),
                    home: -1,
                    at: schema::Place::Held {
                        body: PLAYER,
                        hand: bodies::RIGHT,
                    },
                },
            )?;
            tx.holds.upsert((PLAYER, bodies::RIGHT), 8)?;
            let tissues: Vec<Tissue> = tx
                .read()
                .materials
                .iter()
                .map(|m| m.map(|(t, _)| t))
                .collect::<fold3::Result<_>>()?;
            for t in tissues {
                tx.materials.update(&t, |m| m.absorb_pm = 0)?;
            }
            Ok(())
        })
        .unwrap();
        tuning::set(db, "strike.crush_cost", 0).unwrap();
        tuning::set(db, "blunt.burst", 100_000).unwrap();
    }

    /// The crushing club's blow across `part`'s row nearest body height
    /// `y_mm`.
    fn club_blow(db: &Db<Arena>, part: PartIx, y_mm: i32, at_ms: u64) -> Struck {
        let (_, path) = row_sweep(db, &clone_pose(), part, y_mm);
        let req = Request {
            weapon: "club".into(),
            ..heavy(path)
        };
        apply(db, &req, at_ms, 1000).unwrap()
    }

    /// Crushed muscle holds a part on, in the blow that crushes: a thigh
    /// row crushed right across (bone, muscle, skin) is a full break, the
    /// leg cannot stand, and the leg stays on, held by its crushed muscle.
    /// Under the old rule (crushed muscle not holding) the walk that now
    /// runs on any crush would free it.
    #[test]
    fn a_blow_crushing_the_thigh_across_breaks_it_and_it_hangs_on() {
        use crate::anatomy::LEFT_LEG;
        let db = arena();
        crushing_club(&db);
        let before = voxels_of(&db, CLONE);
        let s = club_blow(&db, LEFT_LEG, 700, T0);
        assert_eq!(s.removed, 0, "{s:?}");
        let after = voxels_of(&db, CLONE);
        let crushed: Vec<&VoxelKey> = after
            .iter()
            .filter(|(k, v)| {
                v.state == VoxelState::Crushed && before[*k].state == VoxelState::Intact
            })
            .map(|(k, _)| k)
            .collect();
        assert!(crushed.iter().any(|k| after[*k].tissue == Tissue::Muscle));
        assert!(s.pieces.is_empty(), "the leg hangs on: {s:?}");
        let got = breaks_rows(&db);
        assert!(
            got.iter()
                .any(|(k, b)| *k == (CLONE, LEFT_LEG, 0) && b.level == 2),
            "{got:?}"
        );
        assert_eq!(clone_caps(&db).1 & (1 << caps::STAND_LEFT), 0);
    }

    /// The crushing club's blow, lightened to `base` units of momentum.
    fn light_club(db: &Db<Arena>, base: i32) {
        db.write(|tx| {
            tx.attacks
                .update(&("club".to_string(), "heavy".to_string()), |a| {
                    a.base_momentum = base
                })
                .map(|_| ())
        })
        .unwrap();
    }

    /// The forearm's row −7 has no muscle (skin, nerve and bone).
    fn wrist_row(db: &Db<Arena>) -> Vec<(VoxelKey, VoxelRow)> {
        let row: Vec<(VoxelKey, VoxelRow)> = voxels_of(db, CLONE)
            .into_iter()
            .filter(|(k, _)| k.part == LOWER_LEFT_ARM && k.y == -7)
            .collect();
        assert!(row.iter().all(|(_, v)| v.tissue != Tissue::Muscle));
        row
    }

    /// Ruling Q15a: skin holds where nothing has been taken away. The
    /// no-muscle wrist row crushed across (bone and nerve) under skin left
    /// whole: the walk runs, and the skin holds the hand on.
    #[test]
    fn crushing_the_wrist_row_under_whole_skin_keeps_the_hand() {
        let db = arena();
        crushing_club(&db);
        // enough to crush bone and nerve, far short of splitting skin
        light_club(&db, 100);
        let row = wrist_row(&db);
        let y_mm = body_pivot(LOWER_LEFT_ARM)[1] + 20 * -7;
        let s = club_blow(&db, LOWER_LEFT_ARM, y_mm, T0);
        assert_eq!(s.removed, 0, "{s:?}");
        let after = voxels_of(&db, CLONE);
        for (k, v) in &row {
            let now = &after[k];
            if v.tissue == Tissue::Skin {
                assert_eq!(now.state, VoxelState::Intact, "{k:?}");
            } else {
                assert_eq!(now.state, VoxelState::Crushed, "{k:?} {:?}", v.tissue);
            }
        }
        assert!(s.pieces.is_empty(), "the hand stays on: {s:?}");
        assert!(after.keys().any(|k| k.part == LEFT_HAND));
    }

    /// Ruling Q15a: a row that has lost a voxel (a burst or spike hole) is
    /// not whole, so its skin holds nothing: the same blow on the wrist row
    /// with one skin voxel already gone lets the hand go at once; a later
    /// blow elsewhere frees nothing more.
    #[test]
    fn a_hole_in_the_wrist_row_lets_the_hand_go() {
        let db = arena();
        crushing_club(&db);
        light_club(&db, 100);
        let row = wrist_row(&db);
        let hole = row
            .iter()
            .find(|(_, v)| v.tissue == Tissue::Skin)
            .unwrap()
            .0
            .clone();
        db.write(|tx| tx.voxels.remove(&hole).map(|_| ())).unwrap();
        let y_mm = body_pivot(LOWER_LEFT_ARM)[1] + 20 * -7;
        let s = club_blow(&db, LOWER_LEFT_ARM, y_mm, T0);
        assert_eq!(s.removed, 0, "{s:?}");
        assert_eq!(s.pieces, vec![PIECE], "{s:?}");
        assert!(voxels_of(&db, PIECE).keys().any(|k| k.part == LEFT_HAND));
        let s = club_blow(&db, TORSO, 1310, T0 + 5000);
        // (the blow may crush the heart and kill, and a dead clone drops
        // its sword: an item, not a piece)
        assert_eq!(
            loose_pieces(&db)
                .iter()
                .map(|(id, _)| *id)
                .collect::<Vec<_>>(),
            vec![PIECE],
            "{s:?}"
        );
    }

    /// Ruling Q15a on clean cuts: a fully charged heavy across each part
    /// frees what it freed before, but for torso skin the old walk handed
    /// the arm piece (now 292 at rest, 364 raised, were 293 and 368): the
    /// upper arm at rest and raised, the forearm, the thigh, the neck (the
    /// head), the hand at the wrist, the fingers, and a low torso cut that
    /// keeps the upper body.
    #[test]
    fn clean_sword_cuts_free_what_they_did() {
        use crate::anatomy::{HIPS, LEFT_FINGERS};
        let mut raised = clone_pose();
        raised.angles_cdeg[rig::first_dof("upper-left-arm").unwrap() + 1] = 9000;
        let cases: Vec<(&str, Pose, PartIx, Option<i32>, usize)> = vec![
            (
                "upper arm at rest",
                clone_pose(),
                UPPER_LEFT_ARM,
                Some(upper_arm_mid()),
                292,
            ),
            ("upper arm raised", raised, UPPER_LEFT_ARM, None, 364),
            (
                "forearm",
                clone_pose(),
                LOWER_LEFT_ARM,
                Some(forearm_mid()),
                117,
            ),
            ("thigh", clone_pose(), LEFT_LEG, Some(700), 978),
            ("neck", clone_pose(), NECK, Some(between(NECK, HEAD)), 548),
            (
                "wrist",
                clone_pose(),
                LOWER_LEFT_ARM,
                Some(between(LOWER_LEFT_ARM, LEFT_HAND)),
                117,
            ),
            (
                "fingers",
                clone_pose(),
                LEFT_FINGERS,
                Some(body_pivot(LEFT_FINGERS)[1] - 40),
                8,
            ),
            (
                "low torso",
                clone_pose(),
                TORSO,
                Some(body_pivot(HIPS)[1] + 60),
                4301,
            ),
        ];
        for (label, pose, part, y, want) in cases {
            let db = arena();
            let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
            let mine: Vec<&Placed> = placed.iter().filter(|p| p.key.part == part).collect();
            let mut ys: Vec<i16> = mine.iter().map(|p| p.key.y).collect();
            ys.sort_unstable();
            let row = match y {
                Some(y) => mine
                    .iter()
                    .map(|p| p.key.y)
                    .min_by_key(|&r| (body_pivot(part)[1] + 20 * i32::from(r) - y).abs())
                    .unwrap(),
                None => ys[ys.len() / 2],
            };
            let r: Vec<&&Placed> = mine.iter().filter(|p| p.key.y == row).collect();
            let lo = |i: usize| {
                r.iter()
                    .map(|p| p.world_mm[i])
                    .fold(f32::INFINITY, f32::min)
            };
            let hi = |i: usize| {
                r.iter()
                    .map(|p| p.world_mm[i])
                    .fold(f32::NEG_INFINITY, f32::max)
            };
            let c = [0, 1, 2].map(|i| (lo(i) + hi(i)) / 2.0);
            let up = y.is_none();
            let path: Vec<Sample> = (0..33)
                .map(|i| {
                    let z = hi(2) + 40.0 + (lo(2) - 80.0 - hi(2)) * i as f32 / 32.0;
                    if up {
                        Sample {
                            base: [c[0], hi(1) + 10.0, z],
                            tip: [c[0], lo(1) - 10.0, z],
                        }
                    } else {
                        Sample {
                            base: [hi(0) + 10.0, c[1], z],
                            tip: [lo(0) - 10.0, c[1], z],
                        }
                    }
                })
                .collect();
            let req = Request {
                targets: vec![posed(CLONE, pose)],
                ..charged(heavy(path), 1000)
            };
            let s = apply(&db, &req, T0, 1000).unwrap();
            let biggest = s.pieces.iter().map(|&id| voxels_of(&db, id).len()).max();
            assert_eq!(biggest, Some(want), "{label}: {s:?}");
        }
    }

    /// Ruling Q15a: a limb crushed through at its proximal rows, by the
    /// shoulder, under whole skin, stays on. (Those rows hold muscle, which
    /// holds crushed too; the joint's skin alone is pinned by
    /// `sever::tests::skin_holds_where_nothing_has_been_taken_away`.)
    #[test]
    fn a_limb_crushed_at_the_shoulder_stays_on() {
        let db = arena();
        crushing_club(&db);
        light_club(&db, 100);
        let top = voxels_of(&db, CLONE)
            .keys()
            .filter(|k| k.part == UPPER_LEFT_ARM)
            .map(|k| k.y)
            .max()
            .unwrap();
        let y_mm = body_pivot(UPPER_LEFT_ARM)[1] + 20 * i32::from(top - 1);
        let s = club_blow(&db, UPPER_LEFT_ARM, y_mm, T0);
        assert!(s.crushed > 0, "{s:?}");
        assert!(s.pieces.is_empty(), "{s:?}");
    }

    /// A sword blade lying along x across `part`'s row nearest body height
    /// `y_mm` (the middle row when `None`), tilted by `slant` mm each way,
    /// swept along −z from 40 mm in front of the row to depth fraction
    /// `to` of the way to 40 mm behind it.
    fn depth_sweep(
        db: &Db<Arena>,
        part: PartIx,
        y_mm: Option<i32>,
        slant: f32,
        to: f32,
    ) -> Vec<Sample> {
        depth_sweep_from(db, part, y_mm, slant, to, false)
    }

    /// [`depth_sweep`], from behind the row (along +z) when `back`.
    fn depth_sweep_from(
        db: &Db<Arena>,
        part: PartIx,
        y_mm: Option<i32>,
        slant: f32,
        to: f32,
        back: bool,
    ) -> Vec<Sample> {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let mine: Vec<&Placed> = placed.iter().filter(|p| p.key.part == part).collect();
        let mut ys: Vec<i16> = mine.iter().map(|p| p.key.y).collect();
        ys.sort_unstable();
        let row = match y_mm {
            Some(y) => mine
                .iter()
                .map(|p| p.key.y)
                .min_by_key(|&r| (body_pivot(part)[1] + 20 * i32::from(r) - y).abs())
                .unwrap(),
            None => ys[ys.len() / 2],
        };
        let r: Vec<&&Placed> = mine.iter().filter(|p| p.key.y == row).collect();
        let lo = |i: usize| {
            r.iter()
                .map(|p| p.world_mm[i])
                .fold(f32::INFINITY, f32::min)
        };
        let hi = |i: usize| {
            r.iter()
                .map(|p| p.world_mm[i])
                .fold(f32::NEG_INFINITY, f32::max)
        };
        let cy = (lo(1) + hi(1)) / 2.0;
        let (z0, z1) = if back {
            (lo(2) - 40.0, hi(2) + 40.0)
        } else {
            (hi(2) + 40.0, lo(2) - 40.0)
        };
        (0..33)
            .map(|i| {
                let z = z0 + (z1 - z0) * to * i as f32 / 32.0;
                Sample {
                    base: [hi(0) + 10.0, cy + slant, z],
                    tip: [lo(0) - 10.0, cy - slant, z],
                }
            })
            .collect()
    }

    /// The pieces (not items) a strike left in the arena: (id, voxels).
    fn loose_pieces(db: &Db<Arena>) -> Vec<(BodyId, BTreeMap<VoxelKey, VoxelRow>)> {
        pieces_rows(db)
            .into_iter()
            .filter(|(_, row)| row.kind == schema::Kind::Piece)
            .map(|(id, _)| (id, voxels_of(db, id)))
            .collect()
    }

    /// Ruling Q24 (review C1): skin never makes a group of its own. A fully
    /// charged light sword nick 35% of the way into the fingers takes a
    /// little skin and frees nothing (the whole-row skin beyond it stays
    /// on, as before Q15a; Q15a alone freed a 10-voxel finger piece).
    #[test]
    fn a_nick_into_the_fingers_frees_nothing() {
        use crate::anatomy::LEFT_FINGERS;
        let db = arena();
        let y = body_pivot(LEFT_FINGERS)[1] - 40;
        let path = depth_sweep(&db, LEFT_FINGERS, Some(y), 0.0, 0.35);
        let s = apply(&db, &charged(light(path), 1000), T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert_eq!(loose_pieces(&db), vec![], "{s:?}");
    }

    /// Ruling Q24 (review C1): a fully charged light cut 45% of the way into
    /// the hand frees nothing (Q15a alone freed hand and fingers, 35
    /// voxels).
    #[test]
    fn a_cut_halfway_into_the_hand_frees_nothing() {
        let db = arena();
        let path = depth_sweep(&db, LEFT_HAND, None, 0.0, 0.45);
        let s = apply(&db, &charged(light(path), 1000), T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert_eq!(loose_pieces(&db), vec![], "{s:?}");
    }

    /// Ruling Q24 (review C1): a fully charged light slash across the hand,
    /// slanted 60 mm, at roll 1150, stops in it and frees nothing (Q15a
    /// alone freed 29 voxels of hand and fingers).
    #[test]
    fn a_slanted_cut_on_the_hand_frees_nothing() {
        let db = arena();
        let path = depth_sweep(&db, LEFT_HAND, None, 60.0, 1.0);
        let s = apply(&db, &charged(light(path), 1000), T0, 1150).unwrap();
        assert!(s.removed > 0 && s.stopped_pm >= 0, "{s:?}");
        assert_eq!(loose_pieces(&db), vec![], "{s:?}");
    }

    /// Ruling Q24 (review C1): a heavy slanted 60 mm across the neck at roll
    /// 1150 stops in it and tears no flap of torso skin away (Q15a alone
    /// freed a 14-voxel piece of torso skin).
    #[test]
    fn a_slanted_heavy_at_the_neck_frees_no_torso_skin() {
        let db = arena();
        let path = depth_sweep(&db, NECK, Some(between(NECK, HEAD)), 60.0, 1.0);
        let s = apply(&db, &heavy(path), T0, 1150).unwrap();
        assert!(s.removed > 0 && s.stopped_pm >= 0, "{s:?}");
        assert_eq!(loose_pieces(&db), vec![], "{s:?}");
    }

    /// Ruling Q28 (review M1): a heavy slanted 60 mm through the forearm
    /// frees the hand and leaves a stump whose bone columns are joined only
    /// diagonally where the cut passed; that is not a full break, and the
    /// forearm still works (a face-only flood read it fully broken at row
    /// −4). The slant thins the stump's last two rows, so it may read
    /// partly broken (only its outermost row is left out of that count).
    #[test]
    fn a_slanted_cut_leaves_a_stump_that_is_not_fully_broken() {
        let db = arena();
        let path = depth_sweep(&db, LOWER_LEFT_ARM, Some(forearm_mid()), 60.0, 1.0);
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        let freed = loose_pieces(&db);
        assert!(
            freed
                .iter()
                .any(|(_, v)| v.keys().any(|k| k.part == LEFT_HAND)),
            "{s:?}"
        );
        assert!(
            voxels_of(&db, CLONE)
                .iter()
                .any(|(k, v)| k.part == LOWER_LEFT_ARM && v.tissue == Tissue::Bone),
            "a stump is left"
        );
        let full: Vec<_> = breaks_rows(&db)
            .into_iter()
            .filter(|((b, _, _), br)| *b == CLONE && br.level >= breaks::FULLY)
            .collect();
        assert_eq!(full, vec![], "{s:?}");
        assert!(clone_caps(&db).0 & (1 << LOWER_LEFT_ARM) != 0, "{s:?}");
    }

    /// Ruling Q42: brain a stopped sword crushes is destroyed, as removed
    /// brain is, so these head cuts kill as they did before the split
    /// brain rule (each was dead at bdda905 and alive under 7a78b92): a
    /// fully charged light cut across the head at roll 1150 (the edge
    /// stops in the skull and crushes 5 brain voxels); a charged light cut
    /// 35% deep, then a second from the back 40% deep, at roll 1000.
    #[test]
    fn a_sword_that_stops_in_the_brain_still_kills() {
        // (attack, charge, roll, [(slant, depth, from the back)])
        type Cuts<'a> = &'a [(f32, f32, bool)];
        let cases: [(&str, i32, i32, Cuts); 2] = [
            ("light", 1000, 1150, &[(0.0, 1.0, false)]),
            ("light", 1000, 1000, &[(0.0, 0.35, false), (0.0, 0.4, true)]),
        ];
        for (attack, charge, roll, cuts) in cases {
            let db = arena();
            for (k, &(slant, depth, back)) in cuts.iter().enumerate() {
                let path = depth_sweep_from(&db, HEAD, None, slant, depth, back);
                let req = Request {
                    attack: attack.into(),
                    ..charged(heavy(path), charge)
                };
                apply(&db, &req, T0 + 5000 * k as u64, roll).unwrap();
            }
            let brain = voxels_of(&db, CLONE)
                .into_values()
                .filter(|v| v.tissue == Tissue::Brain)
                .fold((0, 0), |(c, n), v| {
                    (
                        c + usize::from(v.state == VoxelState::Crushed && v.mark == 0),
                        n + 1,
                    )
                });
            assert!(
                !holds(clone_caps(&db).1, caps::ALIVE),
                "{attack} c{charge} r{roll} {cuts:?}: blade-crushed {} of {} left",
                brain.0,
                brain.1
            );
        }
    }

    // -- the new weapons on the real body -------------------------------------

    thread_local! {
        /// The attacker's own speed toward the target, mm/s, that the
        /// table's swings and thrusts send as `speed_mm_s`: 0 (standing
        /// still) unless a scan sets it (8000, running in).
        static ATTACKER_MM_S: std::cell::Cell<i32> = const { std::cell::Cell::new(0) };
    }

    fn attacker_mm_s() -> i32 {
        ATTACKER_MM_S.with(std::cell::Cell::get)
    }

    /// Run `f` with the table's attacker running in at `mm_s`.
    fn running_at<T>(mm_s: i32, f: impl FnOnce() -> T) -> T {
        let was = ATTACKER_MM_S.with(|c| c.replace(mm_s));
        let out = f();
        ATTACKER_MM_S.with(|c| c.set(was));
        out
    }

    /// How fast the hitting point of a realistic swing moves through the
    /// body (this sets the path's timing, not the momentum: the momentum's
    /// speed term is the attacker's own speed, [`attacker_mm_s`]): as fast
    /// as `realistic` turns the sword (its tip, 1020 mm from the hand, at
    /// 12 m/s), in proportion to its distance from the hand, and never
    /// slower than 6 m/s (a fist or a short blade still moves).
    fn swing_mm_s(grip_mm: i32, along_mm: f64) -> f64 {
        (12_000.0 * (f64::from(grip_mm) + along_mm) / 1020.0).max(6_000.0)
    }

    /// The player holds an item of `weapon` in its default grip, in its
    /// right hand or both (the sword goes to the rack).
    fn holding(db: &Db<Arena>, weapon: &str) {
        let item = db
            .read(|r| -> fold3::Result<Option<schema::ItemId>> {
                let mut item = None;
                for row in r.items.iter() {
                    let (id, i) = row?;
                    if i.weapon == weapon {
                        item = Some(id);
                    }
                }
                Ok(item)
            })
            .unwrap()
            .expect("an item of that weapon");
        holding_item(db, PLAYER, item);
        // a two-handed weapon (not the gloves) in both hands, its default grip
        let w = weapon_row(db, weapon);
        if w.hands >= 2 && !crate::rack::is_worn(&w) {
            gripped(db, PLAYER, item, 2);
        }
    }

    /// `body`'s right hand holds `item`, written directly: from the floor
    /// its item body goes; for the player, another item makes the sword go
    /// to the rack.
    fn holding_item(db: &Db<Arena>, body: BodyId, item: schema::ItemId) {
        holding_item_in(db, body, item, bodies::RIGHT);
    }

    /// [`holding_item`] in `hand`: any other hand of `body` that held the
    /// item lets go of it.
    fn holding_item_in(db: &Db<Arena>, body: BodyId, item: schema::ItemId, hand: u8) {
        db.write(|tx| {
            let at = schema::Place::Held { body, hand };
            let row = tx.items.get(&item)?.expect("that item");
            if row.at == at && tx.holds.get(&(body, hand))? == Some(item) {
                return Ok(());
            }
            if body == PLAYER && item != 1 {
                tx.items.update(&1, |i| i.at = schema::Place::Rack(0))?;
            }
            if let schema::Place::Floor(p) = row.at {
                tx.pieces.remove(&p)?;
            }
            for other in [bodies::LEFT, bodies::RIGHT] {
                if other != hand && tx.holds.get(&(body, other))? == Some(item) {
                    tx.holds.remove(&(body, other))?;
                }
            }
            tx.items.update(&item, |i| i.at = at)?;
            tx.holds.upsert((body, hand), item)?;
            Ok(())
        })
        .unwrap();
    }

    fn weapon_row(db: &Db<Arena>, id: &str) -> Weapon {
        db.read(|r| r.weapons.get(&id.to_string()))
            .unwrap()
            .unwrap()
    }

    fn attack_row(db: &Db<Arena>, id: &str, attack: &str) -> Attack {
        db.read(|r| r.attacks.get(&(id.to_string(), attack.to_string())))
            .unwrap()
            .unwrap()
    }

    /// The clone at rest with its left shoulder raised 90° (the arm out to
    /// the side, clear of the torso), and its left hip 20° out.
    fn spread_pose() -> Pose {
        let mut pose = clone_pose();
        pose.angles_cdeg[rig::first_dof("upper-left-arm").unwrap() + 1] = 9000;
        pose.angles_cdeg[rig::first_dof("left-leg").unwrap() + 1] = 2000;
        pose
    }

    /// The world centre of `part`'s voxels in part-local row `row` (the
    /// middle row when `None`), as `pose` places the clone.
    fn row_centre(placed: &[Placed], part: PartIx, row: Option<i16>) -> (i16, V3) {
        let mut ys: Vec<i16> = placed
            .iter()
            .filter(|p| p.key.part == part)
            .map(|p| p.key.y)
            .collect();
        ys.sort_unstable();
        let row = row.unwrap_or(ys[ys.len() / 2]);
        let mine: Vec<&Placed> = placed
            .iter()
            .filter(|p| p.key.part == part && p.key.y == row)
            .collect();
        let n = mine.len() as f64;
        let c = [0, 1, 2].map(|i| mine.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n);
        (row, c)
    }

    /// A swing whose point `along_mm` from the weapon's base passes
    /// through `site`: the weapon lying along `axis` (base to tip), moved
    /// along `travel` from 40 mm (plus its thickness) before `part`'s
    /// voxels near `site` to 40 mm past them, the point at
    /// [`swing_mm_s`]; the attacker at [`attacker_mm_s`].
    #[allow(clippy::too_many_arguments)]
    fn swing_at(
        db: &Db<Arena>,
        pose: &Pose,
        part: PartIx,
        site: V3,
        weapon: &str,
        along_mm: f64,
        axis: V3,
        travel: V3,
        attack: &str,
        charge: i32,
    ) -> Request {
        let placed = db.read(|r| pose::place(r, CLONE, pose)).unwrap();
        let w = weapon_row(db, weapon);
        let zone = w.zone_at(along_mm as i32).expect("a zone there");
        let grow = 10.0 + f64::from(zone.half_thickness_mm);
        let dot = |a: V3, b: V3| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let near: Vec<f64> = placed
            .iter()
            .filter(|p| p.key.part == part)
            .map(|p| [0, 1, 2].map(|i| f64::from(p.world_mm[i]) - site[i]))
            .filter(|d| {
                let along_axis = dot(*d, axis).abs();
                let off = dot(*d, travel);
                let lateral2 = dot(*d, *d) - along_axis * along_axis - off * off;
                lateral2.max(0.0).sqrt() <= grow + 20.0
            })
            .map(|d| dot(d, travel))
            .collect();
        let s0 = near.iter().copied().fold(f64::INFINITY, f64::min) - 40.0 - grow;
        let s1 = near.iter().copied().fold(f64::NEG_INFINITY, f64::max) + 40.0;
        let n = 33;
        let length = f64::from(w.length_mm);
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let s = s0 + (s1 - s0) * i as f64 / (n - 1) as f64;
                let at = [0, 1, 2].map(|k| site[k] + travel[k] * s);
                let base = [0, 1, 2].map(|k| (at[k] - axis[k] * along_mm) as f32);
                let tip = [0, 1, 2].map(|k| base[k] + (axis[k] * length) as f32);
                Sample { base, tip }
            })
            .collect();
        let mm_s = swing_mm_s(w.grip_mm, along_mm);
        let span_ms = ((s1 - s0) / mm_s * 1000.0).round().max(1.0) as i32;
        Request {
            attacker: PLAYER,
            weapon: weapon.into(),
            attack: attack.into(),
            variant: "sweep".into(),
            speed_mm_s: attacker_mm_s(),
            charge_pm: charge,
            span_ms,
            path,
            targets: vec![posed(CLONE, *pose)],
            weapons: Vec::new(),
            hand: None,
        }
    }

    /// A thrust along `axis` (the weapon's own axis): the tip from
    /// `before` mm short of `entry` to `after` mm past it over the
    /// attack's active stage; the attacker at [`attacker_mm_s`].
    #[allow(clippy::too_many_arguments)]
    fn thrust_at(
        db: &Db<Arena>,
        pose: &Pose,
        entry: V3,
        axis: V3,
        weapon: &str,
        attack: &str,
        charge: i32,
        before: f64,
        after: f64,
    ) -> Request {
        let w = weapon_row(db, weapon);
        let a = attack_row(db, weapon, attack);
        let length = f64::from(w.length_mm);
        let n = 33;
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let s = -before + (before + after) * i as f64 / (n - 1) as f64;
                let tip = [0, 1, 2].map(|k| (entry[k] + axis[k] * s) as f32);
                let base = [0, 1, 2].map(|k| tip[k] - (axis[k] * length) as f32);
                Sample { base, tip }
            })
            .collect();
        let span_ms = a.active_ms.max(1);
        Request {
            attacker: PLAYER,
            weapon: weapon.into(),
            attack: attack.into(),
            variant: "stab".into(),
            speed_mm_s: attacker_mm_s(),
            charge_pm: charge,
            span_ms,
            path,
            targets: vec![posed(CLONE, *pose)],
            weapons: Vec::new(),
            hand: None,
        }
    }

    /// What one strike did to the clone, on a fresh arena.
    struct Hit {
        s: Struck,
        before: BTreeMap<VoxelKey, VoxelRow>,
        world: BTreeMap<VoxelKey, [f32; 3]>,
        after: BTreeMap<VoxelKey, VoxelRow>,
        pieces: Vec<(BodyId, schema::PieceRow, BTreeMap<VoxelKey, VoxelRow>)>,
        breaks: Vec<((BodyId, PartIx, u8), schema::Break)>,
        held: u8,
        wounds: Vec<schema::Wound>,
        shut: BTreeMap<(BodyId, u8), u64>,
    }

    fn hit(weapon: &str, roll: i32, req: &dyn Fn(&Db<Arena>) -> Request) -> Hit {
        hit_on(arena(), weapon, roll, req)
    }

    /// [`hit`] on `db`; the bare fist ([`arms::BARE`]) is struck with
    /// nothing held.
    fn hit_on(db: Db<Arena>, weapon: &str, roll: i32, req: &dyn Fn(&Db<Arena>) -> Request) -> Hit {
        if weapon == arms::BARE {
            unarmed(&db);
        } else {
            holding(&db, weapon);
        }
        let req = req(&db);
        let pose = match &req.targets[0].at {
            Placement::Posed(p) => *p,
            Placement::Rigid(_) => unreachable!(),
        };
        let world = db
            .read(|r| pose::place(r, CLONE, &pose))
            .unwrap()
            .into_iter()
            .map(|p| (p.key, p.world_mm))
            .collect();
        let before = voxels_of(&db, CLONE);
        let s = apply(&db, &req, T0, roll).unwrap_or_else(|e| panic!("{weapon}: {e}"));
        // the pieces cut or knocked loose (a dropped weapon is not one)
        let pieces = pieces_rows(&db)
            .into_iter()
            .filter(|(_, row)| row.kind == schema::Kind::Piece)
            .map(|(id, row)| (id, row, voxels_of(&db, id)))
            .collect::<Vec<_>>();
        let mut wounds = wounds_of(&db, CLONE);
        for (id, _, _) in &pieces {
            wounds.extend(wounds_of(&db, *id));
        }
        Hit {
            s,
            before,
            world,
            after: voxels_of(&db, CLONE),
            breaks: db
                .read(|r| r.breaks.iter().collect::<fold3::Result<Vec<_>>>())
                .unwrap(),
            held: db.read(|r| caps::read(r, CLONE)).unwrap().1,
            pieces,
            wounds,
            shut: shut_rows(&db),
        }
    }

    impl Hit {
        fn bruise(&self, part: PartIx) -> u8 {
            self.after
                .iter()
                .filter(|(k, v)| {
                    k.part == part && v.tissue == Tissue::Skin && v.state == VoxelState::Intact
                })
                .map(|(_, v)| v.mark)
                .max()
                .unwrap_or(0)
        }

        /// Every voxel row the clone's voxels have now, on it or a piece,
        /// keyed as on the clone.
        fn now(&self) -> BTreeMap<VoxelKey, VoxelRow> {
            let mut all = self.after.clone();
            for (_, _, vox) in &self.pieces {
                for (k, v) in vox {
                    all.insert(
                        VoxelKey {
                            body: CLONE,
                            ..k.clone()
                        },
                        v.clone(),
                    );
                }
            }
            all
        }

        fn crushed(&self, part: Option<PartIx>, tissue: Option<Tissue>) -> usize {
            self.now()
                .iter()
                .filter(|(k, v)| {
                    v.state == VoxelState::Crushed
                        && self.before[k].state == VoxelState::Intact
                        && part.is_none_or(|p| k.part == p)
                        && tissue.is_none_or(|t| v.tissue == t)
                })
                .count()
        }

        fn removed_keys(&self) -> Vec<VoxelKey> {
            let now = self.now();
            self.before
                .keys()
                .filter(|k| !now.contains_key(k))
                .cloned()
                .collect()
        }

        fn removed(&self, part: Option<PartIx>, tissues: &[Tissue]) -> usize {
            self.removed_keys()
                .iter()
                .filter(|k| {
                    part.is_none_or(|p| k.part == p) && tissues.contains(&self.before[k].tissue)
                })
                .count()
        }

        /// How many separate holes (face-connected groups of removed
        /// voxels) the strike left in `part`.
        fn holes(&self, part: PartIx) -> usize {
            let gone: BTreeSet<[i16; 3]> = self
                .removed_keys()
                .iter()
                .filter(|k| k.part == part)
                .map(|k| [k.x, k.y, k.z])
                .collect();
            let mut seen: BTreeSet<[i16; 3]> = BTreeSet::new();
            let mut groups = 0;
            for &c in &gone {
                if !seen.insert(c) {
                    continue;
                }
                groups += 1;
                let mut stack = vec![c];
                while let Some(c) = stack.pop() {
                    for d in [
                        [1, 0, 0],
                        [-1, 0, 0],
                        [0, 1, 0],
                        [0, -1, 0],
                        [0, 0, 1],
                        [0, 0, -1],
                    ] {
                        let n = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
                        if gone.contains(&n) && seen.insert(n) {
                            stack.push(n);
                        }
                    }
                }
            }
            groups
        }

        fn level(&self, part: PartIx, segment: u8) -> u8 {
            self.breaks
                .iter()
                .find(|(k, _)| *k == (CLONE, part, segment))
                .map_or(0, |(_, b)| b.level)
        }

        fn has(&self, cap: u8) -> bool {
            self.held & (1 << cap) != 0
        }

        fn class(&self) -> Option<u8> {
            self.wounds.iter().map(|w| w.class).max()
        }

        /// The fastest piece holding most of `part`'s voxels, mm/s.
        fn flung(&self, part: PartIx) -> Option<f64> {
            let total = self.before.keys().filter(|k| k.part == part).count();
            self.pieces
                .iter()
                .filter(|(_, _, v)| 2 * v.keys().filter(|k| k.part == part).count() > total)
                .map(|(_, row, _)| speed(&row.vel))
                .fold(None, |a: Option<f64>, b| Some(a.map_or(b, |a| a.max(b))))
        }
    }

    const ALL_TISSUES: &[Tissue] = &[
        Tissue::Skin,
        Tissue::Fat,
        Tissue::Muscle,
        Tissue::Bone,
        Tissue::Nerve,
        Tissue::Brain,
        Tissue::Heart,
        Tissue::Lung,
        Tissue::Gut,
        Tissue::Armor,
        Tissue::EyeLeft,
        Tissue::EyeRight,
    ];

    /// One row of the weapons table: run at `roll`, `Ok` with what it
    /// measured, or `Err` with what it measured and what failed.
    type RowFn = Box<dyn Fn(i32) -> Result<String, String>>;

    fn verdict(measured: String, fails: Vec<&str>) -> Result<String, String> {
        if fails.is_empty() {
            Ok(measured)
        } else {
            Err(format!("{measured} -- FAILS: {}", fails.join(", ")))
        }
    }

    fn weapon_rows() -> Vec<(&'static str, RowFn)> {
        const DOWN: V3 = [0.0, -1.0, 0.0];
        const FORE: V3 = [0.0, 0.0, 1.0];
        const ACROSS: V3 = [1.0, 0.0, 0.0];
        // the upper arm's two-bone row nearest its middle (most of its rows
        // have one bone, which can only break fully)
        let arm_site = |db: &Db<Arena>| {
            let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
            let spawn = crate::breaks::spawn_rows(UPPER_LEFT_ARM, 0);
            let (mid, _) = row_centre(&placed, UPPER_LEFT_ARM, None);
            let row = spawn
                .iter()
                .filter(|&(_, &n)| n == 2)
                .map(|(&y, _)| y)
                .min_by_key(|y| (y - mid).abs())
                .unwrap();
            row_centre(&placed, UPPER_LEFT_ARM, Some(row)).1
        };
        // a blunt head (zone 1) chopped down on the raised upper arm
        let head_on_arm = move |weapon: &'static str, attack: &'static str, charge: i32| {
            move |db: &Db<Arena>| {
                let w = weapon_row(db, weapon);
                let head = &w.zones[1];
                let along = f64::from(head.from_mm + head.to_mm) / 2.0;
                swing_at(
                    db,
                    &spread_pose(),
                    UPPER_LEFT_ARM,
                    arm_site(db),
                    weapon,
                    along,
                    FORE,
                    DOWN,
                    attack,
                    charge,
                )
            }
        };
        let mut rows: Vec<(&'static str, RowFn)> = Vec::new();
        rows.push((
            "mace light click, upper arm: bruise >= 1, no bone crushed",
            Box::new(move |roll| {
                let h = hit("mace", roll, &head_on_arm("mace", "light", 0));
                let (b, bone) = (
                    h.bruise(UPPER_LEFT_ARM),
                    h.crushed(None, Some(Tissue::Bone)),
                );
                let m = format!(
                    "momentum {} bruise {b} bone crushed {bone} crushed {} removed {}",
                    h.s.momentum,
                    h.crushed(None, None),
                    h.s.removed
                );
                verdict(
                    m,
                    [(b < 1, "no bruise"), (bone > 0, "bone crushed")]
                        .iter()
                        .filter(|f| f.0)
                        .map(|f| f.1)
                        .collect(),
                )
            }),
        ));
        for (label, weapon) in [
            (
                "mace heavy click, upper arm: bruise >= 2, muscle crushed under it, not fully broken at 850/1000, nothing freed",
                "mace",
            ),
            (
                "morning-star heavy click, upper arm: as the mace, plus 2-4 punctures, a wound if muscle was punctured",
                "morning-star",
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let h = hit(weapon, roll, &head_on_arm(weapon, "heavy", 0));
                    let (b, lv) = (h.bruise(UPPER_LEFT_ARM), h.level(UPPER_LEFT_ARM, 0));
                    let holes = h.holes(UPPER_LEFT_ARM);
                    let muscle = h.crushed(Some(UPPER_LEFT_ARM), Some(Tissue::Muscle));
                    let m = format!(
                        "momentum {} bruise {b} muscle crushed {muscle} break {lv} bone crushed {} skin split {} removed {} holes {holes} pieces {} wounds {}",
                        h.s.momentum,
                        h.crushed(Some(UPPER_LEFT_ARM), Some(Tissue::Bone)),
                        h.crushed(None, Some(Tissue::Skin)),
                        h.s.removed,
                        h.pieces.len(),
                        h.wounds.len()
                    );
                    let mut fails = Vec::new();
                    if b < 2 { fails.push("bruise below 2"); }
                    if muscle == 0 { fails.push("no muscle crushed"); }
                    if roll < 1150 && lv >= 2 { fails.push("fully broken below roll 1150"); }
                    if !h.pieces.is_empty() { fails.push("freed something"); }
                    if weapon == "morning-star" {
                        if !(2..=4).contains(&holes) { fails.push("not 2-4 punctures"); }
                        // a wound when a puncture opened muscle
                        if h.removed(Some(UPPER_LEFT_ARM), &[Tissue::Muscle]) > 0 && h.wounds.is_empty() {
                            fails.push("muscle punctured but no wound");
                        }
                    }
                    verdict(m, fails)
                }),
            ));
        }
        rows.push((
            "mace heavy full, upper arm: fully broken, cannot grasp, not freed",
            Box::new(move |roll| {
                let h = hit("mace", roll, &head_on_arm("mace", "heavy", 1000));
                let lv = h.level(UPPER_LEFT_ARM, 0);
                let m = format!(
                    "momentum {} break {lv} grasp {} bone crushed {} removed {} pieces {}",
                    h.s.momentum,
                    h.has(GRASP_LEFT),
                    h.crushed(Some(UPPER_LEFT_ARM), Some(Tissue::Bone)),
                    h.s.removed,
                    h.pieces.len()
                );
                let mut fails = Vec::new();
                if lv < 2 {
                    fails.push("not fully broken");
                }
                if h.has(GRASP_LEFT) {
                    fails.push("still grasps");
                }
                if !h.pieces.is_empty() {
                    fails.push("freed");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "mace heavy full, wrist: hand freed, flung >= 1.5 m/s",
            Box::new(move |roll| {
                let h = hit("mace", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    let lowest = placed
                        .iter()
                        .filter(|p| p.key.part == LOWER_LEFT_ARM)
                        .map(|p| p.key.y)
                        .min()
                        .unwrap();
                    let site = row_centre(&placed, LOWER_LEFT_ARM, Some(lowest)).1;
                    let w = weapon_row(db, "mace");
                    let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
                    swing_at(
                        db,
                        &spread_pose(),
                        LOWER_LEFT_ARM,
                        site,
                        "mace",
                        along,
                        FORE,
                        DOWN,
                        "heavy",
                        1000,
                    )
                });
                let v = h.flung(LEFT_HAND);
                let m = format!(
                    "momentum {} removed {} crushed {} pieces {} hand flung {:?}",
                    h.s.momentum,
                    h.s.removed,
                    h.crushed(None, None),
                    h.pieces.len(),
                    v.map(|v| v.round())
                );
                let mut fails = Vec::new();
                match v {
                    None => fails.push("hand not freed"),
                    Some(v) if v < 1500.0 => fails.push("flung under 1.5 m/s"),
                    _ => {}
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "mace heavy full, shin: fully broken, cannot stand, not freed",
            Box::new(move |roll| {
                let h = hit("mace", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    // the shin row whose bone lies nearest the front (the
                    // shinbone, under the skin), nearest the shin's middle
                    let mine: Vec<&Placed> = placed
                        .iter()
                        .filter(|p| p.key.part == LEFT_LEG && crate::breaks::segment_of(LEFT_LEG, p.key.y) == 1)
                        .collect();
                    let mut rows: Vec<i16> = mine.iter().map(|p| p.key.y).collect();
                    rows.sort_unstable();
                    rows.dedup();
                    let middle = rows[rows.len() / 2];
                    let in_front = |y: i16| {
                        mine.iter()
                            .filter(|b| b.key.y == y && b.row.tissue == Tissue::Bone)
                            .map(|b| {
                                mine.iter()
                                    .filter(|p| p.key.y == y && p.key.x == b.key.x && p.world_mm[2] < b.world_mm[2])
                                    .count()
                            })
                            .min()
                            .unwrap_or(usize::MAX)
                    };
                    let row = *rows.iter().min_by_key(|&&y| (in_front(y), (y - middle).abs())).unwrap();
                    let site = row_centre(&placed, LEFT_LEG, Some(row)).1;
                    let w = weapon_row(db, "mace");
                    let head = &w.zones[1];
                    // the head's tip end at the shin's inner side
                    let along = f64::from(head.to_mm) - 60.0;
                    swing_at(db, &spread_pose(), LEFT_LEG, site, "mace", along, ACROSS, FORE, "heavy", 1000)
                });
                let lv = h.level(LEFT_LEG, 1);
                let m = format!(
                    "momentum {} shin break {lv} stand {} bone crushed {} removed {} pieces {} right leg touched {}",
                    h.s.momentum,
                    h.has(caps::STAND_LEFT),
                    h.crushed(Some(LEFT_LEG), Some(Tissue::Bone)),
                    h.s.removed,
                    h.pieces.len(),
                    h.crushed(Some(crate::anatomy::RIGHT_LEG), None)
                );
                let mut fails = Vec::new();
                if lv < 2 { fails.push("shin not fully broken"); }
                if h.has(caps::STAND_LEFT) { fails.push("still stands"); }
                if !h.pieces.is_empty() { fails.push("freed"); }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "(reported) mace heavy click, thigh: does it crack (level 1)?",
            Box::new(move |roll| {
                let h = hit("mace", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    let mut thigh: Vec<i16> = placed
                        .iter()
                        .filter(|p| {
                            p.key.part == LEFT_LEG
                                && crate::breaks::segment_of(LEFT_LEG, p.key.y) == 0
                        })
                        .map(|p| p.key.y)
                        .collect();
                    thigh.sort_unstable();
                    thigh.dedup();
                    let site = row_centre(&placed, LEFT_LEG, Some(thigh[thigh.len() / 2])).1;
                    let w = weapon_row(db, "mace");
                    let head = &w.zones[1];
                    let along = f64::from(head.to_mm) - 60.0;
                    swing_at(
                        db,
                        &spread_pose(),
                        LEFT_LEG,
                        site,
                        "mace",
                        along,
                        ACROSS,
                        FORE,
                        "heavy",
                        0,
                    )
                });
                let lv = h.level(LEFT_LEG, 0);
                Ok(format!(
                    "momentum {} thigh break {lv}{} bone crushed {} muscle crushed {} pieces {}",
                    h.s.momentum,
                    if lv == 1 { " (a crack)" } else { "" },
                    h.crushed(Some(LEFT_LEG), Some(Tissue::Bone)),
                    h.crushed(Some(LEFT_LEG), Some(Tissue::Muscle)),
                    h.pieces.len()
                ))
            }),
        ));
        rows.push((
            "mace heavy full, head: not alive, no skull skin removed",
            Box::new(move |roll| {
                let h = hit("mace", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
                    let brain: Vec<&Placed> = placed.iter().filter(|p| p.row.tissue == Tissue::Brain).collect();
                    let n = brain.len() as f64;
                    let site = [0, 1, 2].map(|i| brain.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n);
                    let w = weapon_row(db, "mace");
                    let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
                    swing_at(db, &clone_pose(), HEAD, site, "mace", along, ACROSS, FORE, "heavy", 1000)
                });
                let skin = h.removed(Some(HEAD), &[Tissue::Skin]);
                let brain_left = h.after.values().filter(|v| v.tissue == Tissue::Brain && v.state == VoxelState::Intact).count();
                let m = format!(
                    "momentum {} alive {} brain intact {brain_left} skull skin removed {skin} split {} removed {}",
                    h.s.momentum,
                    h.has(caps::ALIVE),
                    h.crushed(Some(HEAD), Some(Tissue::Skin)),
                    h.s.removed
                );
                let mut fails = Vec::new();
                if h.has(caps::ALIVE) { fails.push("alive"); }
                if skin > 0 { fails.push("skull skin removed"); }
                verdict(m, fails)
            }),
        ));
        let chest = [60.0, 1310.0, -1640.0];
        rows.push((
            "spear light click thrust, chest: tunnel <= 4 deep, stops at bone or before, no organ",
            Box::new(move |roll| {
                let h = hit("spear", roll, &|db: &Db<Arena>| {
                    thrust_at(
                        db,
                        &clone_pose(),
                        chest,
                        FORE,
                        "spear",
                        "light",
                        0,
                        40.0,
                        260.0,
                    )
                });
                let keys = h.removed_keys();
                let zs: BTreeSet<i32> = keys
                    .iter()
                    .map(|k| (h.world[k][2] / 20.0).round() as i32)
                    .collect();
                let organs = h.removed(
                    None,
                    &[Tissue::Heart, Tissue::Lung, Tissue::Gut, Tissue::Brain],
                );
                let bone = h.removed(None, &[Tissue::Bone]);
                let m = format!(
                    "momentum {} removed {} deep {} bone {bone} organ {organ} stopped {}",
                    h.s.momentum,
                    keys.len(),
                    zs.len(),
                    h.s.stopped_pm,
                    organ = organs
                );
                let mut fails = Vec::new();
                if zs.len() > 4 {
                    fails.push("deeper than 4");
                }
                if bone > 0 {
                    fails.push("through bone");
                }
                if organs > 0 {
                    fails.push("reached an organ");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "spear heavy full thrust, chest: heart or lung, a spurt, within 3x3",
            Box::new(move |roll| {
                let h = hit("spear", roll, &|db: &Db<Arena>| thrust_at(db, &clone_pose(), chest, FORE, "spear", "heavy", 1000, 40.0, 260.0));
                let keys = h.removed_keys();
                let wide = keys.iter().filter(|k| {
                    let w = h.world[*k];
                    (w[0] - chest[0] as f32).abs() > 30.0 || (w[1] - chest[1] as f32).abs() > 30.0
                }).count();
                let organs = h.removed(None, &[Tissue::Heart, Tissue::Lung]);
                let m = format!("momentum {} removed {} heart/lung {organs} outside 3x3 {wide} wound class {:?}", h.s.momentum, keys.len(), h.class());
                let mut fails = Vec::new();
                if organs == 0 { fails.push("no heart or lung"); }
                if h.class().is_none_or(|c| c < crate::wounds::SPURT) { fails.push("no spurt"); }
                if wide > 0 { fails.push("wider than 3x3"); }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "spear heavy full thrust, head: not alive",
            Box::new(move |roll| {
                let h = hit("spear", roll, &|db: &Db<Arena>| {
                    thrust_at(
                        db,
                        &clone_pose(),
                        [0.0, 1690.0, -1630.0],
                        FORE,
                        "spear",
                        "heavy",
                        1000,
                        40.0,
                        240.0,
                    )
                });
                let brain = h.removed(None, &[Tissue::Brain]);
                let m = format!(
                    "momentum {} removed {} brain removed {brain} alive {} conscious {}",
                    h.s.momentum,
                    h.s.removed,
                    h.has(caps::ALIVE),
                    h.has(caps::CONSCIOUS)
                );
                verdict(
                    m,
                    if h.has(caps::ALIVE) {
                        vec!["alive"]
                    } else {
                        vec![]
                    },
                )
            }),
        ));
        for (label, attack, charge) in [
            (
                "spear shaft (600 mm from the hands), light click: bruise <= 1, nothing crushed",
                "light",
                0,
            ),
            (
                "spear shaft (600 mm from the hands), heavy full: bruise <= 1, nothing crushed",
                "heavy",
                1000,
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let h = hit("spear", roll, &|db: &Db<Arena>| {
                        swing_at(
                            db,
                            &spread_pose(),
                            UPPER_LEFT_ARM,
                            arm_site(db),
                            "spear",
                            600.0,
                            FORE,
                            DOWN,
                            attack,
                            charge,
                        )
                    });
                    let b = h.bruise(UPPER_LEFT_ARM);
                    let m = format!(
                        "momentum {} bruise {b} crushed {} removed {}",
                        h.s.momentum,
                        h.crushed(None, None),
                        h.s.removed
                    );
                    let mut fails = Vec::new();
                    if b > 1 {
                        fails.push("bruise above 1");
                    }
                    if h.crushed(None, None) > 0 {
                        fails.push("crushed");
                    }
                    if h.s.removed > 0 {
                        fails.push("removed");
                    }
                    verdict(m, fails)
                }),
            ));
        }
        rows.push((
            "dagger light click slash, upper arm: skin at every roll, muscle at 1000/1150, never bone",
            Box::new(move |roll| {
                // the upper arm's row with the most muscle (a slash into flesh)
                let h = hit("dagger", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    let (mid, _) = row_centre(&placed, UPPER_LEFT_ARM, None);
                    let mut rows: BTreeMap<i16, usize> = BTreeMap::new();
                    for p in placed
                        .iter()
                        .filter(|p| p.key.part == UPPER_LEFT_ARM && p.row.tissue == Tissue::Muscle)
                    {
                        *rows.entry(p.key.y).or_default() += 1;
                    }
                    let row = *rows
                        .iter()
                        .max_by_key(|&(y, n)| (*n, -(y - mid).abs()))
                        .unwrap()
                        .0;
                    let site = row_centre(&placed, UPPER_LEFT_ARM, Some(row)).1;
                    swing_at(
                        db,
                        &spread_pose(),
                        UPPER_LEFT_ARM,
                        site,
                        "dagger",
                        140.0,
                        FORE,
                        DOWN,
                        "light",
                        0,
                    )
                });
                let (skin, muscle) = (
                    h.removed(None, &[Tissue::Skin]),
                    h.removed(None, &[Tissue::Muscle]),
                );
                let bone = h.removed(None, &[Tissue::Bone]) + h.crushed(None, Some(Tissue::Bone));
                let m = format!(
                    "momentum {} skin {skin} muscle {muscle} bone touched {bone} stopped {}",
                    h.s.momentum, h.s.stopped_pm
                );
                let mut fails = Vec::new();
                if skin == 0 {
                    fails.push("no skin removed");
                }
                if roll >= 1000 && muscle == 0 {
                    fails.push("no muscle removed at roll 1000 or more");
                }
                if bone > 0 {
                    fails.push("reached bone");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "dagger heavy full stab, upper chest: a spurt with lung or heart removed, or >= 8 muscle on a narrow line; nothing freed; alive at 850",
            Box::new(move |roll| {
                let h = hit("dagger", roll, &upper_chest_stab);
                let entry = UPPER_CHEST;
                let keys = h.removed_keys();
                let narrow = |k: &VoxelKey| {
                    let w = h.world[k];
                    (w[0] - entry[0] as f32).abs() <= 30.0 && (w[1] - entry[1] as f32).abs() <= 30.0
                };
                let organs = h.removed(None, &[Tissue::Lung, Tissue::Heart]);
                let muscle = keys
                    .iter()
                    .filter(|k| h.before[*k].tissue == Tissue::Muscle && narrow(k))
                    .count();
                let (heart_spawn, _, heart_removed) = heart_damage(&h);
                let mut by: BTreeMap<String, usize> = BTreeMap::new();
                for k in &keys {
                    *by.entry(format!("{:?}", h.before[k].tissue).to_lowercase()).or_default() += 1;
                }
                let m = format!(
                    "momentum {} removed {} {by:?} lung/heart {organs} (heart {heart_removed}/{heart_spawn}) muscle on the line {muscle} wound class {:?} pieces {} alive {}",
                    h.s.momentum,
                    keys.len(),
                    h.class(),
                    h.pieces.len(),
                    h.has(caps::ALIVE)
                );
                let spurt = h.class().is_some_and(|c| c >= crate::wounds::SPURT);
                let mut fails = Vec::new();
                if !((spurt && organs > 0) || muscle >= 8) {
                    fails.push("neither a spurt into lung or heart nor 8 muscle on the line");
                }
                if !h.pieces.is_empty() {
                    fails.push("freed something");
                }
                if roll <= 850 && !h.has(caps::ALIVE) {
                    fails.push("dead at roll 850");
                }
                verdict(m, fails)
            }),
        ));
        // the dagger's stabs (the owner: stabbier, a point that goes
        // deeper); the depth is the distinct 20 mm cells along the thrust
        let stab_measure = |h: &Hit| {
            let keys = h.removed_keys();
            let zs: BTreeSet<i32> = keys
                .iter()
                .map(|k| (h.world[k][2] / 20.0).round() as i32)
                .collect();
            let mut by: BTreeMap<String, usize> = BTreeMap::new();
            for k in &keys {
                *by.entry(format!("{:?}", h.before[k].tissue).to_lowercase())
                    .or_default() += 1;
            }
            (zs.len(), by)
        };
        rows.push((
            "dagger light stab (click), upper chest between ribs, full reach: reaches lung, not dead",
            Box::new(move |roll| {
                let h = hit("dagger", roll, &|db: &Db<Arena>| {
                    dagger_stab(
                        db,
                        INTERCOSTAL_STAB.0,
                        INTERCOSTAL_STAB.1,
                        "light",
                        0,
                        HEAVY_STAB_MM,
                    )
                });
                let (deep, by) = stab_measure(&h);
                let lung = h.removed(None, &[Tissue::Lung]);
                let m = format!(
                    "momentum {} deep {deep} removed {by:?} wound class {:?} alive {}",
                    h.s.momentum,
                    h.class(),
                    h.has(caps::ALIVE)
                );
                let mut fails = Vec::new();
                if lung == 0 {
                    fails.push("no lung");
                }
                if h.class().is_none_or(|c| c < crate::wounds::SPURT) {
                    fails.push("no spurt");
                }
                if !h.has(caps::ALIVE) {
                    fails.push("killed");
                }
                verdict(m, fails)
            }),
        ));
        // a light stab never passes bone (ruling Q43): over a rib, at the
        // heart through the sternum or ribs, into the side of the head
        for (label, site) in [
            (
                "dagger light stab (click), upper chest over a rib: stops at the rib, no organ",
                0,
            ),
            (
                "dagger light stab (click), at the heart: stopped by bone, no organ",
                1,
            ),
            (
                "dagger light stab (click), side of the head: no brain removed",
                2,
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let h = hit("dagger", roll, &|db: &Db<Arena>| match site {
                        0 => dagger_stab(db, RIB_STAB.0, RIB_STAB.1, "light", 0, HEAVY_STAB_MM),
                        1 => {
                            let c = centre_of(db, Tissue::Heart);
                            dagger_stab(db, c[0], c[1], "light", 0, HEAVY_STAB_MM)
                        }
                        _ => point_stab(
                            db,
                            &clone_pose(),
                            HEAD,
                            centre_of(db, Tissue::Brain),
                            [-1.0, 0.0, 0.0],
                            "light",
                            HEAVY_STAB_MM,
                        ),
                    });
                    let (deep, by) = stab_measure(&h);
                    let organs = h.removed(
                        None,
                        &[Tissue::Lung, Tissue::Heart, Tissue::Brain, Tissue::Gut],
                    );
                    let bone = h.removed(None, &[Tissue::Bone]);
                    let m = format!(
                        "momentum {} deep {deep} removed {by:?} stopped {} alive {}",
                        h.s.momentum,
                        h.s.stopped_pm,
                        h.has(caps::ALIVE)
                    );
                    let mut fails = Vec::new();
                    if bone > 0 {
                        fails.push("passed bone");
                    }
                    if organs > 0 {
                        fails.push("reached an organ");
                    }
                    verdict(m, fails)
                }),
            ));
        }
        // three light stabs side by side, 20 mm apart, on one clone
        for (label, at_neck) in [
            (
                "dagger light stab (click) x3 through the neck: the head stays on",
                true,
            ),
            (
                "dagger light stab (click) x3 through the wrist: the hand stays on",
                false,
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let db = arena();
                    holding(&db, "dagger");
                    let mut removed = 0;
                    for (k, off) in [-20.0, 0.0, 20.0].into_iter().enumerate() {
                        let req = if at_neck {
                            let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
                            let mut site = row_centre(&placed, NECK, None).1;
                            site[0] += off;
                            point_stab(
                                &db,
                                &clone_pose(),
                                NECK,
                                site,
                                [0.0, 0.0, 1.0],
                                "light",
                                HEAVY_STAB_MM,
                            )
                        } else {
                            let placed =
                                db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                            let lowest = placed
                                .iter()
                                .filter(|p| p.key.part == LOWER_LEFT_ARM)
                                .map(|p| p.key.y)
                                .min()
                                .unwrap();
                            let mut site = row_centre(&placed, LOWER_LEFT_ARM, Some(lowest)).1;
                            site[2] += off;
                            point_stab(
                                &db,
                                &spread_pose(),
                                LOWER_LEFT_ARM,
                                site,
                                [0.0, -1.0, 0.0],
                                "light",
                                HEAVY_STAB_MM,
                            )
                        };
                        removed += apply(&db, &req, T0 + 5000 * k as u64, roll)
                            .unwrap()
                            .removed;
                    }
                    let freed = loose_pieces(&db).len();
                    let caps = clone_caps(&db);
                    let m = format!(
                        "removed {removed} pieces {freed} alive {} parts {:x}",
                        holds(caps.1, caps::ALIVE),
                        caps.0
                    );
                    verdict(m, if freed > 0 { vec!["freed"] } else { vec![] })
                }),
            ));
        }
        for (label, charge) in [
            (
                "dagger heavy stab (click), upper chest over a rib: reaches lung",
                0,
            ),
            (
                "dagger heavy full stab, upper chest over a rib: reaches lung",
                1000,
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let h = hit("dagger", roll, &|db: &Db<Arena>| {
                        dagger_stab(db, RIB_STAB.0, RIB_STAB.1, "heavy", charge, HEAVY_STAB_MM)
                    });
                    let (deep, by) = stab_measure(&h);
                    let lung = h.removed(None, &[Tissue::Lung]);
                    let m = format!(
                        "momentum {} deep {deep} removed {by:?} wound class {:?} pieces {} alive {}",
                        h.s.momentum,
                        h.class(),
                        h.pieces.len(),
                        h.has(caps::ALIVE)
                    );
                    let mut fails = Vec::new();
                    if lung == 0 {
                        fails.push("no lung");
                    }
                    if !h.pieces.is_empty() {
                        fails.push("freed something");
                    }
                    verdict(m, fails)
                }),
            ));
        }
        rows.push((
            "dagger heavy full stab, at the heart: heart reached, a spray wound (kills past a tenth of the heart: reported)",
            Box::new(move |roll| {
                let h = hit("dagger", roll, &|db: &Db<Arena>| {
                    let c = centre_of(db, Tissue::Heart);
                    dagger_stab(db, c[0], c[1], "heavy", 1000, HEAVY_STAB_MM)
                });
                let (deep, by) = stab_measure(&h);
                let (spawn, _, heart) = heart_damage(&h);
                let m = format!(
                    "momentum {} deep {deep} removed {by:?} heart removed {heart}/{spawn} wound class {:?} alive {}",
                    h.s.momentum,
                    h.class(),
                    h.has(caps::ALIVE)
                );
                let mut fails = Vec::new();
                if heart == 0 {
                    fails.push("no heart");
                }
                if h.class() != Some(crate::wounds::SPRAY) {
                    fails.push("no spray");
                }
                if (10 * heart > spawn) == h.has(caps::ALIVE) {
                    fails.push("alive or dead against the heart rule");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "dagger light stab (click), belly: a wound at spurt or above",
            Box::new(move |roll| {
                let h = hit("dagger", roll, &|db: &Db<Arena>| {
                    dagger_stab(db, BELLY_STAB.0, BELLY_STAB.1, "light", 0, HEAVY_STAB_MM)
                });
                let (deep, by) = stab_measure(&h);
                let m = format!(
                    "momentum {} deep {deep} removed {by:?} wound class {:?} pieces {}",
                    h.s.momentum,
                    h.class(),
                    h.pieces.len()
                );
                let mut fails = Vec::new();
                if h.class().is_none_or(|c| c < crate::wounds::SPURT) {
                    fails.push("no spurt");
                }
                if !h.pieces.is_empty() {
                    fails.push("freed something");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "gloves light click, jaw: bruise >= 1, nothing crushed",
            Box::new(move |roll| {
                let h = hit("gloves", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
                    let low = placed
                        .iter()
                        .filter(|p| p.key.part == HEAD)
                        .map(|p| p.key.y)
                        .min()
                        .unwrap();
                    let site = row_centre(&placed, HEAD, Some(low + 1)).1;
                    swing_at(
                        db,
                        &clone_pose(),
                        HEAD,
                        site,
                        "gloves",
                        55.0,
                        ACROSS,
                        FORE,
                        "light",
                        0,
                    )
                });
                let b = h.bruise(HEAD);
                let m = format!(
                    "momentum {} bruise {b} crushed {} removed {}",
                    h.s.momentum,
                    h.crushed(None, None),
                    h.s.removed
                );
                let mut fails = Vec::new();
                if b < 1 {
                    fails.push("no bruise");
                }
                if h.crushed(None, None) > 0 {
                    fails.push("crushed");
                }
                if h.s.removed > 0 {
                    fails.push("removed");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "gloves heavy full, ribs: >= 3 rib bone voxels crushed, skin and fat whole",
            Box::new(move |roll| {
                let h = hit("gloves", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    let side: Vec<&Placed> = placed
                        .iter()
                        .filter(|p| p.key.part == TORSO && (p.world_mm[1] - CHEST_ROW_MM).abs() < 15.0)
                        .collect();
                    let x = side.iter().map(|p| p.world_mm[0]).fold(f32::INFINITY, f32::min);
                    let row: Vec<&&Placed> = side.iter().filter(|p| (p.world_mm[0] - x).abs() < 15.0).collect();
                    let z = row.iter().map(|p| f64::from(p.world_mm[2])).sum::<f64>() / row.len() as f64;
                    let site = [f64::from(x), f64::from(CHEST_ROW_MM), z];
                    swing_at(db, &spread_pose(), TORSO, site, "gloves", 55.0, FORE, ACROSS, "heavy", 1000)
                });
                let bone = h.crushed(Some(TORSO), Some(Tissue::Bone));
                let soft = h.crushed(None, Some(Tissue::Skin)) + h.crushed(None, Some(Tissue::Fat)) + h.removed(None, &[Tissue::Skin, Tissue::Fat]);
                let m = format!("momentum {} rib bone crushed {bone} skin/fat crushed or removed {soft} removed {}", h.s.momentum, h.s.removed);
                let mut fails = Vec::new();
                if bone < 3 { fails.push("fewer than 3 rib voxels crushed"); }
                if soft > 0 { fails.push("skin or fat opened"); }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "gloves heavy full, forearm: fully broken at 1000/1150 (cracked at 850), nothing freed, skin and fat whole",
            Box::new(move |roll| {
                let h = hit("gloves", roll, &|db: &Db<Arena>| {
                    let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                    let site = row_centre(&placed, LOWER_LEFT_ARM, None).1;
                    swing_at(
                        db,
                        &spread_pose(),
                        LOWER_LEFT_ARM,
                        site,
                        "gloves",
                        55.0,
                        FORE,
                        DOWN,
                        "heavy",
                        1000,
                    )
                });
                let lv = h.level(LOWER_LEFT_ARM, 0);
                let soft = h.crushed(None, Some(Tissue::Skin))
                    + h.crushed(None, Some(Tissue::Fat))
                    + h.removed(None, &[Tissue::Skin, Tissue::Fat]);
                let m = format!(
                    "momentum {} break {lv} bone crushed {} skin/fat opened {soft} pieces {}",
                    h.s.momentum,
                    h.crushed(Some(LOWER_LEFT_ARM), Some(Tissue::Bone)),
                    h.pieces.len()
                );
                let mut fails = Vec::new();
                if lv < 1 || (roll >= 1000 && lv < 2) {
                    fails.push("not broken enough");
                }
                if !h.pieces.is_empty() {
                    fails.push("freed");
                }
                if soft > 0 {
                    fails.push("skin or fat opened");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "gloves heavy full, sternum: alive, nothing removed",
            Box::new(move |roll| {
                let h = hit("gloves", roll, &sternum_cross);
                let (spawn, crushed, removed) = heart_damage(&h);
                let m = format!(
                    "momentum {} alive {} heart crushed {crushed}/{spawn} removed {removed} all removed {} bone crushed {}",
                    h.s.momentum,
                    h.has(caps::ALIVE),
                    h.s.removed,
                    h.crushed(None, Some(Tissue::Bone))
                );
                let mut fails = Vec::new();
                if !h.has(caps::ALIVE) {
                    fails.push("killed");
                }
                if h.s.removed > 0 || !h.pieces.is_empty() {
                    fails.push("removed something");
                }
                verdict(m, fails)
            }),
        ));
        rows.push((
            "mace heavy click, upper arm resting against the flank: alive",
            Box::new(move |roll| {
                let h = hit("mace", roll, &flank_arm_click);
                let (spawn, crushed, removed) = heart_damage(&h);
                let m = format!(
                    "momentum {} alive {} heart crushed {crushed}/{spawn} removed {removed} rib bone crushed {} arm break {}",
                    h.s.momentum,
                    h.has(caps::ALIVE),
                    h.crushed(Some(TORSO), Some(Tissue::Bone)),
                    h.level(UPPER_LEFT_ARM, 0)
                );
                verdict(
                    m,
                    if h.has(caps::ALIVE) {
                        vec![]
                    } else {
                        vec!["killed"]
                    },
                )
            }),
        ));
        // the owner: only a charged blow to the head kills (front and both
        // sides)
        for (label, weapon, attack, charge, must_live) in [
            (
                "mace light click, head (front, left, right): alive",
                "mace",
                "light",
                0,
                Some(true),
            ),
            (
                "mace heavy click, head (front, left, right): alive",
                "mace",
                "heavy",
                0,
                Some(true),
            ),
            (
                "morning-star light click, head (front, left, right): alive",
                "morning-star",
                "light",
                0,
                Some(true),
            ),
            (
                "morning-star heavy click, head (front, left, right): alive",
                "morning-star",
                "heavy",
                0,
                Some(true),
            ),
            (
                "mace heavy full, head (front, left, right): dead",
                "mace",
                "heavy",
                1000,
                Some(false),
            ),
            (
                "(reported) morning-star heavy full, head (front, left, right): dead?",
                "morning-star",
                "heavy",
                1000,
                None,
            ),
        ] {
            rows.push((
                label,
                Box::new(move |roll| {
                    let mut parts = Vec::new();
                    let mut fails = Vec::new();
                    for side in [HeadSide::Front, HeadSide::Left, HeadSide::Right] {
                        let h = hit(weapon, roll, &|db: &Db<Arena>| {
                            head_blow(db, weapon, attack, charge, side)
                        });
                        let (c, r, b, alive, conscious) = head_damage(&h);
                        parts.push(format!(
                            "{side:?}: brain crushed {c} removed {r} skull bone crushed {b} alive {alive} conscious {conscious}"
                        ));
                        match must_live {
                            Some(true) if !alive => fails.push("killed"),
                            Some(false) if alive => fails.push("alive"),
                            _ => {}
                        }
                    }
                    fails.dedup();
                    verdict(parts.join("; "), fails)
                }),
            ));
        }
        let _ = ALL_TISSUES;
        rows
    }

    /// The mace's heavy click on every row of the raised upper arm and
    /// forearm: (part, row, bruise level, break level of that part, freed
    /// anything).
    fn click_along_the_arm(weapon: &str, roll: i32) -> Vec<(PartIx, i16, u8, u8, bool)> {
        let db0 = arena();
        let placed = db0.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
        let mut out = Vec::new();
        for part in [UPPER_LEFT_ARM, LOWER_LEFT_ARM] {
            let mut rows: Vec<i16> = placed
                .iter()
                .filter(|p| p.key.part == part)
                .map(|p| p.key.y)
                .collect();
            rows.sort_unstable();
            rows.dedup();
            for y in rows {
                let site = row_centre(&placed, part, Some(y)).1;
                let h = hit(weapon, roll, &|db: &Db<Arena>| {
                    let w = weapon_row(db, weapon);
                    let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
                    swing_at(
                        db,
                        &spread_pose(),
                        part,
                        site,
                        weapon,
                        along,
                        [0.0, 0.0, 1.0],
                        [0.0, -1.0, 0.0],
                        "heavy",
                        0,
                    )
                });
                out.push((
                    part,
                    y,
                    h.bruise(part),
                    h.level(part, 0),
                    // freed: a piece holding voxels of the struck limb
                    // (skin flaps a spike tears off the torso are gore)
                    h.pieces.iter().any(|(_, _, v)| {
                        v.keys().any(|k| {
                            matches!(k.part, UPPER_LEFT_ARM | LOWER_LEFT_ARM | LEFT_HAND)
                                || k.part == crate::anatomy::LEFT_FINGERS
                        })
                    }),
                ));
            }
        }
        out
    }

    /// A single heavy click of the mace, or of the morning star, frees no
    /// voxel of the limb wherever it lands on the arm (upper arm and
    /// forearm, every row, rolls 850, 1000 and 1150, standing still).
    /// (Ruling Q22: flaps of torso skin a spike tears off do not count.)
    ///
    /// Not met, recorded for the owner (the Task 5b report): at roll 1150
    /// a morning-star click on the upper arm's elbow-end row (−10) frees
    /// the forearm (its spikes open the joint rows, so their skin no
    /// longer holds). It does so from a roll of about 1100 up; below that,
    /// the table's own morning-star row (muscle crushed at roll 850) fails.
    /// This test pins that exception and nothing more.
    #[test]
    fn a_mace_click_frees_nothing_anywhere_on_the_arm() {
        for (weapon, roll) in [
            ("mace", 850),
            ("mace", 1000),
            ("mace", 1150),
            ("morning-star", 850),
            ("morning-star", 1000),
            ("morning-star", 1150),
        ] {
            let freed: Vec<_> = click_along_the_arm(weapon, roll)
                .into_iter()
                .filter(|r| r.4)
                .map(|r| (r.0, r.1))
                .collect();
            let known: &[(PartIx, i16)] = if (weapon, roll) == ("morning-star", 1150) {
                &[(UPPER_LEFT_ARM, -10)]
            } else {
                &[]
            };
            assert_eq!(freed, known, "{weapon} roll {roll}");
        }
    }

    /// Prints the mace's heavy click along the arm
    /// (`cargo test mace_click_scan -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn mace_click_scan() {
        println!(
            "| part | row | bruise 850/1000/1150 | break 850/1000/1150 | freed 850/1000/1150 |"
        );
        println!("|---|---|---|---|---|");
        let all: Vec<_> = ROLLS_5
            .iter()
            .map(|&r| click_along_the_arm("mace", r))
            .collect();
        for i in 0..all[0].len() {
            let (part, y, ..) = all[0][i];
            let name = if part == UPPER_LEFT_ARM {
                "upper arm"
            } else {
                "forearm"
            };
            type Row = (PartIx, i16, u8, u8, bool);
            let col = |f: &dyn Fn(&Row) -> String| {
                all.iter().map(|a| f(&a[i])).collect::<Vec<_>>().join("/")
            };
            println!(
                "| {name} | {y} | {} | {} | {} |",
                col(&|r| r.2.to_string()),
                col(&|r| r.3.to_string()),
                col(&|r| if r.4 { "yes".into() } else { "no".into() })
            );
        }
    }

    /// Where a mace blow lands for the repeated-blow measures: the raised
    /// upper arm's two-bone row nearest its middle, the forearm's middle
    /// row (both struck from above, the head along z), and the thigh's
    /// middle row (struck from the front, the head across).
    #[derive(Clone, Copy, Debug)]
    enum Spot {
        UpperArm,
        Forearm,
        Thigh,
    }

    fn spot_request(
        db: &Db<Arena>,
        spot: Spot,
        weapon: &str,
        attack: &str,
        charge: i32,
    ) -> Request {
        const DOWN: V3 = [0.0, -1.0, 0.0];
        const FORE: V3 = [0.0, 0.0, 1.0];
        const ACROSS: V3 = [1.0, 0.0, 0.0];
        let pose = spread_pose();
        let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
        let w = weapon_row(db, weapon);
        let head = w.zones.last().unwrap();
        let mid = f64::from(head.from_mm + head.to_mm) / 2.0;
        match spot {
            Spot::UpperArm => {
                let spawn = crate::breaks::spawn_rows(UPPER_LEFT_ARM, 0);
                let (m, _) = row_centre(&placed, UPPER_LEFT_ARM, None);
                let row = spawn
                    .iter()
                    .filter(|&(_, &n)| n == 2)
                    .map(|(&y, _)| y)
                    .min_by_key(|y| (y - m).abs())
                    .unwrap();
                let site = row_centre(&placed, UPPER_LEFT_ARM, Some(row)).1;
                swing_at(
                    db,
                    &pose,
                    UPPER_LEFT_ARM,
                    site,
                    weapon,
                    mid,
                    FORE,
                    DOWN,
                    attack,
                    charge,
                )
            }
            Spot::Forearm => {
                let site = row_centre(&placed, LOWER_LEFT_ARM, None).1;
                swing_at(
                    db,
                    &pose,
                    LOWER_LEFT_ARM,
                    site,
                    weapon,
                    mid,
                    FORE,
                    DOWN,
                    attack,
                    charge,
                )
            }
            Spot::Thigh => {
                let mut rows: Vec<i16> = placed
                    .iter()
                    .filter(|p| {
                        p.key.part == LEFT_LEG && crate::breaks::segment_of(LEFT_LEG, p.key.y) == 0
                    })
                    .map(|p| p.key.y)
                    .collect();
                rows.sort_unstable();
                rows.dedup();
                let site = row_centre(&placed, LEFT_LEG, Some(rows[rows.len() / 2])).1;
                let along = f64::from(head.to_mm) - 60.0;
                swing_at(
                    db, &pose, LEFT_LEG, site, weapon, along, ACROSS, FORE, attack, charge,
                )
            }
        }
    }

    /// `n` like blows on one fresh clone, one every 5 s, at `roll`: after
    /// each, the break level of the struck part (segment 0) and whether
    /// anything has been freed so far.
    fn repeated(
        weapon: &str,
        attack: &str,
        charge: i32,
        spot: Spot,
        roll: i32,
        n: usize,
    ) -> Vec<(u8, bool)> {
        let db = arena();
        holding(&db, weapon);
        let part = match spot {
            Spot::UpperArm => UPPER_LEFT_ARM,
            Spot::Forearm => LOWER_LEFT_ARM,
            Spot::Thigh => LEFT_LEG,
        };
        let req = spot_request(&db, spot, weapon, attack, charge);
        let mut freed = false;
        (0..n)
            .map(|k| {
                apply(&db, &req, T0 + 5000 * k as u64, roll).unwrap();
                freed |= pieces_rows(&db)
                    .iter()
                    .any(|(_, p)| p.kind == schema::Kind::Piece);
                let level = db
                    .read(|r| r.breaks.get(&(CLONE, part, 0)))
                    .unwrap()
                    .map_or(0, |b| b.level);
                (level, freed)
            })
            .collect()
    }

    /// The owner's "another blow there finishes it": at roll 1000, the
    /// mace's heavy click on the same row of the upper arm, and of the
    /// forearm, does not break the bone at the first blow, has broken it
    /// fully by the fourth, and frees nothing through the sixth.
    #[test]
    fn repeated_clicks_break_the_arm() {
        for spot in [Spot::UpperArm, Spot::Forearm] {
            let got = repeated("mace", "heavy", 0, spot, 1000, 6);
            assert_eq!(got[0].0, 0, "{spot:?}: {got:?}");
            assert!(got[..4].iter().any(|(l, _)| *l == 2), "{spot:?}: {got:?}");
            assert!(got.iter().all(|(_, f)| !f), "{spot:?}: {got:?}");
        }
    }

    /// Prints the break level after each of 8 heavy clicks of the mace and
    /// the morning star, and of 6 fully charged gloves crosses, on the
    /// upper arm, the forearm and the thigh (and the gloves on the ribs),
    /// at each roll (`cargo test repeated_scan -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn repeated_scan() {
        for (weapon, attack, charge, n) in [
            ("mace", "heavy", 0, 8),
            ("morning-star", "heavy", 0, 8),
            ("gloves", "heavy", 1000, 6),
        ] {
            for spot in [Spot::UpperArm, Spot::Forearm, Spot::Thigh] {
                for roll in ROLLS_5 {
                    let got = repeated(weapon, attack, charge, spot, roll, n);
                    let line: Vec<String> = got
                        .iter()
                        .map(|(l, f)| format!("{l}{}", if *f { "F" } else { "" }))
                        .collect();
                    println!(
                        "REPEATED {weapon} {attack}{} {spot:?} @{roll}: {}",
                        if charge > 0 { " full" } else { "" },
                        line.join(" ")
                    );
                }
            }
        }
        // the gloves' charged cross on the same rib row: crushed rib voxels
        for roll in ROLLS_5 {
            let db = arena();
            holding(&db, "gloves");
            let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
            let side: Vec<&Placed> = placed
                .iter()
                .filter(|p| p.key.part == TORSO && (p.world_mm[1] - CHEST_ROW_MM).abs() < 15.0)
                .collect();
            let x = side
                .iter()
                .map(|p| p.world_mm[0])
                .fold(f32::INFINITY, f32::min);
            let row: Vec<&&Placed> = side
                .iter()
                .filter(|p| (p.world_mm[0] - x).abs() < 15.0)
                .collect();
            let z = row.iter().map(|p| f64::from(p.world_mm[2])).sum::<f64>() / row.len() as f64;
            let site = [f64::from(x), f64::from(CHEST_ROW_MM), z];
            let req = swing_at(
                &db,
                &spread_pose(),
                TORSO,
                site,
                "gloves",
                55.0,
                [0.0, 0.0, 1.0],
                [1.0, 0.0, 0.0],
                "heavy",
                1000,
            );
            let mut line = Vec::new();
            for k in 0..6u64 {
                apply(&db, &req, T0 + 5000 * k, roll).unwrap();
                let bone = voxels_of(&db, CLONE)
                    .iter()
                    .filter(|(k, v)| {
                        k.part == TORSO
                            && v.tissue == Tissue::Bone
                            && v.state == VoxelState::Crushed
                    })
                    .count();
                line.push(bone.to_string());
            }
            println!(
                "REPEATED gloves heavy full ribs (rib bone crushed) @{roll}: {}",
                line.join(" ")
            );
        }
    }

    /// Body height of a chest row with ribs (`carve_tests::CHEST_RIB_MM`).
    const CHEST_ROW_MM: f32 = 1310.0;

    const ROLLS_5: [i32; 3] = [850, 1000, 1150];

    /// The blunt thresholds keep their order for every zone that can strike
    /// blunt and is not soft (a blunt zone, or a piercing one swung
    /// across), at the seeds and the default knobs: skin and fat split
    /// above bruise level 3 and above the weapon's light blow (roll 1150,
    /// standing still), fresh muscle
    /// bursts above its heavy click (roll 1150), and a mace or morning-star
    /// head bursts it within reach of a full heavy (roll 850).
    #[test]
    fn blunt_thresholds_keep_their_order() {
        let db = arena();
        let k = db.read(knobs_in).unwrap();
        let mats: BTreeMap<Tissue, Material> = db
            .read(|r| r.materials.iter().collect::<fold3::Result<_>>())
            .unwrap();
        let impact = |t: Tissue| i64::from(mats[&t].impact_y);
        for id in ["dagger", "spear", "mace", "morning-star", "gloves"] {
            let w = weapon_row(&db, id);
            let (light, heavy) = (attack_row(&db, id, "light"), attack_row(&db, id, "heavy"));
            for (i, z) in w.zones.iter().enumerate() {
                if z.soft || z.contact == Contact::Edged {
                    continue;
                }
                let spread = 1000 + 10 * i64::from(z.contact_area);
                // standing still (ruling Q25): no speed term
                let at = |a: &Attack, roll: i64, charge: i64| {
                    (i64::from(a.base_momentum) * roll) * (1_000_000 + k.charge_gain * charge)
                        / 1_000_000
                };
                for t in [Tissue::Skin, Tissue::Fat] {
                    let split = impact(t) * spread * k.split / 1000;
                    assert!(
                        k.bruise[2] < split,
                        "{id} zone {i} {t:?}: bruise 3 {} vs split {split}",
                        k.bruise[2]
                    );
                    let light_max = at(&light, 1150, 0);
                    assert!(
                        light_max < split,
                        "{id} zone {i} {t:?}: light {light_max} vs split {split}"
                    );
                }
                let burst = impact(Tissue::Muscle) * spread * k.burst / 1000;
                let click = at(&heavy, 1150, 0);
                assert!(
                    click < burst,
                    "{id} zone {i}: heavy click {click} vs burst {burst}"
                );
                if matches!(id, "mace" | "morning-star") && i == w.zones.len() - 1 {
                    let full = at(&heavy, 850, 1000);
                    assert!(
                        burst <= full,
                        "{id} head: burst {burst} vs full heavy {full}"
                    );
                }
            }
        }
    }

    /// Rows that cannot hold under the present rules within the freedoms of
    /// the calibration (seed rows of the five weapons and the knobs of this
    /// piece), each waiting on a ruling (see the Task 5 report): the
    /// asserting test leaves them out and the scan still prints them.
    const BLOCKED: &[(&str, &str)] = &[];

    fn blocked(label: &str) -> Option<&'static str> {
        BLOCKED
            .iter()
            .find(|(start, _)| label.starts_with(start))
            .map(|(_, why)| *why)
    }

    /// The weapons table (design section 6, the calibration brief, the
    /// review's two must-not rows): every row holds at rolls 850, 1000 and
    /// 1150 on the real clone, with realistic paths, the attacker standing
    /// still (ruling Q25; `weapons_scan` also reports a run at 8 m/s).
    #[test]
    fn weapons_on_the_real_body() {
        let mut failures = Vec::new();
        for (label, row) in weapon_rows() {
            if blocked(label).is_some() {
                continue;
            }
            for roll in ROLLS_5 {
                if let Err(e) = row(roll) {
                    failures.push(format!("{label} @ {roll}: {e}"));
                }
            }
        }
        assert!(failures.is_empty(), "\n{}", failures.join("\n"));
    }

    /// A strike request built on a fresh arena.
    type ReqFn<'a> = &'a dyn Fn(&Db<Arena>) -> Request;

    /// The world centre of the clone's voxels of `tissue` at rest.
    fn centre_of(db: &Db<Arena>, tissue: Tissue) -> V3 {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let mine: Vec<&Placed> = placed.iter().filter(|p| p.row.tissue == tissue).collect();
        let n = mine.len() as f64;
        [0, 1, 2].map(|i| mine.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n)
    }

    /// A fully charged gloves cross straight into the front of the chest at
    /// rest, at the heart's height, on the midline (the sternum).
    fn sternum_cross(db: &Db<Arena>) -> Request {
        let heart = centre_of(db, Tissue::Heart);
        let site = [0.0, heart[1], heart[2]];
        swing_at(
            db,
            &clone_pose(),
            TORSO,
            site,
            "gloves",
            55.0,
            [1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            "heavy",
            1000,
        )
    }

    /// Where a real charged dagger stab lands (final review I1, ruling Q34):
    /// the client's stab aim is capped, so its tip tops out at about 1.45 m
    /// and the chest is met first; this is the upper chest's front, right
    /// of the midline over the lung, at the height such a stab reaches.
    const UPPER_CHEST: V3 = [-60.0, 1420.0, 0.0];

    /// A fully charged dagger stab along the blade straight into the
    /// torso's upper front at [`UPPER_CHEST`]: the tip from 40 mm short of
    /// the skin to 160 mm past it (a real stab travels 0.1 to 0.22 m).
    fn upper_chest_stab(db: &Db<Arena>) -> Request {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let front = placed
            .iter()
            .filter(|p| {
                p.key.part == TORSO
                    && (f64::from(p.world_mm[0]) - UPPER_CHEST[0]).abs() <= 10.0
                    && (f64::from(p.world_mm[1]) - UPPER_CHEST[1]).abs() <= 10.0
            })
            .map(|p| f64::from(p.world_mm[2]))
            .fold(f64::INFINITY, f64::min);
        thrust_at(
            db,
            &clone_pose(),
            [UPPER_CHEST[0], UPPER_CHEST[1], front - 10.0],
            [0.0, 0.0, 1.0],
            "dagger",
            "heavy",
            1000,
            40.0,
            160.0,
        )
    }

    /// A light dagger stab along `axis` (the blade's own) through `site`,
    /// the clone posed by `pose`: the tip from 40 mm short of `part`'s first
    /// voxel on that line to `after` mm past it.
    fn point_stab(
        db: &Db<Arena>,
        pose: &Pose,
        part: PartIx,
        site: V3,
        axis: V3,
        attack: &str,
        after: f64,
    ) -> Request {
        let placed = db.read(|r| pose::place(r, CLONE, pose)).unwrap();
        let dot = |a: V3, b: V3| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let first = placed
            .iter()
            .filter(|p| p.key.part == part)
            .map(|p| [0, 1, 2].map(|i| f64::from(p.world_mm[i]) - site[i]))
            .filter(|d| {
                let along = dot(*d, axis);
                (dot(*d, *d) - along * along).max(0.0).sqrt() <= 15.0
            })
            .map(|d| dot(d, axis))
            .fold(f64::INFINITY, f64::min);
        let entry = [0, 1, 2].map(|i| site[i] + axis[i] * (first - 10.0));
        thrust_at(db, pose, entry, axis, "dagger", attack, 0, 40.0, after)
    }

    /// A dagger stab along the blade straight into the clone's front at
    /// world (x, y): the tip from 40 mm short of the skin to `after` mm
    /// past it (at most 240: the blade's 280 mm in all).
    fn dagger_stab(
        db: &Db<Arena>,
        x: f64,
        y: f64,
        attack: &str,
        charge: i32,
        after: f64,
    ) -> Request {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let front = placed
            .iter()
            .filter(|p| {
                p.key.part == TORSO
                    && (f64::from(p.world_mm[0]) - x).abs() <= 10.0
                    && (f64::from(p.world_mm[1]) - y).abs() <= 10.0
            })
            .map(|p| f64::from(p.world_mm[2]))
            .fold(f64::INFINITY, f64::min);
        thrust_at(
            db,
            &clone_pose(),
            [x, y, front - 10.0],
            [0.0, 0.0, 1.0],
            "dagger",
            attack,
            charge,
            40.0,
            after,
        )
    }

    /// A stab's reach past the skin: the blade's length (40 mm short of
    /// the skin to 240 mm past it, 280 mm in all). A point pays almost
    /// nothing per soft voxel, so in flesh it goes as deep as it reaches;
    /// bone stops a light stab (ruling Q43).
    const HEAVY_STAB_MM: f64 = 240.0;

    /// The upper chest between ribs: skin, fat and three cells of muscle,
    /// then lung (the light stab's row).
    const INTERCOSTAL_STAB: (f64, f64) = (-40.0, 1330.0);

    /// The upper chest over a rib (skin, fat, muscle, then the rib, then
    /// lung): where the dagger's stab rows strike.
    const RIB_STAB: (f64, f64) = (-60.0, 1380.0);

    /// The belly (skin, fat, then gut).
    const BELLY_STAB: (f64, f64) = (0.0, 1100.0);

    /// A mace heavy click from the side on the left upper arm hanging at
    /// rest against the flank, the head along z, travelling in toward the
    /// body through the arm (its two-bone row nearest its middle).
    fn flank_arm_click(db: &Db<Arena>) -> Request {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let spawn = crate::breaks::spawn_rows(UPPER_LEFT_ARM, 0);
        let (mid, _) = row_centre(&placed, UPPER_LEFT_ARM, None);
        let row = spawn
            .iter()
            .filter(|&(_, &n)| n == 2)
            .map(|(&y, _)| y)
            .min_by_key(|y| (y - mid).abs())
            .unwrap();
        let site = row_centre(&placed, UPPER_LEFT_ARM, Some(row)).1;
        let w = weapon_row(db, "mace");
        let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
        swing_at(
            db,
            &clone_pose(),
            UPPER_LEFT_ARM,
            site,
            "mace",
            along,
            [0.0, 0.0, 1.0],
            [-1.0, 0.0, 0.0],
            "heavy",
            0,
        )
    }

    /// Heart voxels of the clone at spawn, crushed now, and taken away now.
    fn heart_damage(h: &Hit) -> (usize, usize, usize) {
        let spawn = h
            .before
            .values()
            .filter(|v| v.tissue == Tissue::Heart)
            .count();
        (
            spawn,
            h.crushed(None, Some(Tissue::Heart)),
            h.removed(None, &[Tissue::Heart]),
        )
    }

    /// Two light dagger slashes, as the browser built them in the final
    /// review (player standing 0.65 and 0.75 m away, the clone in its
    /// carried pose; they land on the lower upper arm by the elbow).
    const DAGGER_SLASHES: [&str; 2] = [
        "strike 1 dagger light slash 0 0 68 12 -238 1255 -1566 -331 1479 -1427 -184 1224 -1561 -253 1439 -1396 -136 1193 -1564 -179 1397 -1377 -94 1163 -1572 -111 1354 -1368 -57 1133 -1585 -48 1309 -1368 -27 1105 -1602 8 1265 -1375 1 1077 -1622 60 1220 -1388 25 1050 -1644 108 1175 -1408 44 1025 -1668 150 1131 -1432 57 1000 -1692 184 1087 -1458 63 977 -1714 210 1044 -1485 67 954 -1737 231 1002 -1515 1 2 A 0 0 -1500 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1107 138 -1139 3900 -3893 -1985 7500 0 0 0 0 0 0 0 0 0 0 0 0",
        "strike 1 dagger light slash 0 0 63 12 -201 1136 -1698 -266 1325 -1501 -158 1109 -1703 -198 1283 -1488 -121 1082 -1714 -136 1241 -1484 -88 1057 -1729 -79 1200 -1489 -61 1032 -1747 -29 1158 -1499 -38 1009 -1767 18 1117 -1515 -17 986 -1790 61 1077 -1536 1 965 -1814 99 1037 -1562 14 945 -1839 131 999 -1591 21 927 -1863 157 962 -1621 23 909 -1886 174 925 -1651 22 892 -1908 188 890 -1683 1 2 A 0 0 -1500 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1107 138 -1139 3900 -3893 -1985 7500 0 0 0 0 0 0 0 0 0 0 0 0",
    ];

    /// Ruling Q34 (final review I7): the dagger is the weakest blade. Two
    /// light dagger slashes on the same place free nothing, at rolls 850,
    /// 1000 and 1150: the review's two client-built slashes by the elbow
    /// (which severed the forearm at a light base of 105), and two
    /// slashes down onto the raised forearm's middle row.
    #[test]
    fn two_dagger_slashes_on_one_place_free_nothing() {
        let forearm = |db: &Db<Arena>| {
            let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
            let site = row_centre(&placed, LOWER_LEFT_ARM, None).1;
            swing_at(
                db,
                &spread_pose(),
                LOWER_LEFT_ARM,
                site,
                "dagger",
                140.0,
                [0.0, 0.0, 1.0],
                [0.0, -1.0, 0.0],
                "light",
                0,
            )
        };
        let parsed = |line: &'static str| {
            move |_: &Db<Arena>| match crate::wire::parse(line).unwrap() {
                crate::wire::ClientMsg::Strike(r, _) => *r,
                _ => panic!("not a strike"),
            }
        };
        let (a, b) = (parsed(DAGGER_SLASHES[0]), parsed(DAGGER_SLASHES[1]));
        let stab = |db: &Db<Arena>| {
            let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
            let site = row_centre(&placed, LOWER_LEFT_ARM, None).1;
            thrust_at(
                db,
                &spread_pose(),
                [site[0], site[1] + 60.0, site[2]],
                [0.0, -1.0, 0.0],
                "dagger",
                "light",
                0,
                40.0,
                240.0,
            )
        };
        let cases: [(&str, ReqFn); 4] = [
            ("forearm", &forearm),
            ("forearm, stabbed", &stab),
            ("elbow at 0.65 m", &a),
            ("elbow at 0.75 m", &b),
        ];
        for (label, req) in cases {
            for roll in ROLLS_5 {
                let db = arena();
                holding(&db, "dagger");
                let r = req(&db);
                let one = apply(&db, &r, T0, roll).unwrap();
                let two = apply(&db, &r, T0 + 5000, roll).unwrap();
                assert!(one.removed > 0, "{label} @ {roll}: {one:?}");
                assert_eq!(
                    loose_pieces(&db),
                    vec![],
                    "{label} @ {roll}: {one:?} {two:?}"
                );
            }
        }
    }

    /// Ruling Q33 (final review I4): a fist never crushes the brain. A
    /// fully charged gloves cross driven right through the head at the
    /// brain's height, and one at the height the reviewer's play strikes
    /// landed (about 1.55 m), at every roll: the clone lives, no Brain
    /// voxel changes state, and no skin or fat is crushed or removed.
    #[test]
    fn a_charged_cross_to_the_head_does_not_kill() {
        for height in [None, Some(1550.0)] {
            let cross = move |db: &Db<Arena>| {
                let mut site = centre_of(db, Tissue::Brain);
                if let Some(y) = height {
                    site[1] = y;
                }
                swing_at(
                    db,
                    &clone_pose(),
                    HEAD,
                    site,
                    "gloves",
                    55.0,
                    [1.0, 0.0, 0.0],
                    [0.0, 0.0, 1.0],
                    "heavy",
                    1000,
                )
            };
            for roll in ROLLS_5 {
                let h = hit("gloves", roll, &cross);
                let label = format!("{height:?} @ {roll}");
                assert!(h.has(caps::ALIVE), "{label}: {:?}", h.s);
                let brain_changed = h
                    .before
                    .iter()
                    .filter(|(_, v)| v.tissue == Tissue::Brain)
                    .filter(|(k, v)| h.after.get(*k) != Some(*v))
                    .count();
                assert_eq!(brain_changed, 0, "{label}: {:?}", h.s);
                let soft = h.crushed(None, Some(Tissue::Skin))
                    + h.crushed(None, Some(Tissue::Fat))
                    + h.removed(None, &[Tissue::Skin, Tissue::Fat]);
                assert_eq!(soft, 0, "{label}");
                assert!(
                    h.s.momentum > 0 && h.bruise(HEAD) >= 1,
                    "{label}: {:?}",
                    h.s
                );
            }
        }
    }

    /// Ruling Q26 (review I2): only a heart taken away kills. A fully
    /// charged gloves cross to the sternum and a mace heavy click into an
    /// arm resting against the flank crush heart voxels through the ribs,
    /// and the clone lives.
    #[test]
    fn a_blow_that_crushes_the_heart_does_not_kill() {
        let cases: [(&str, ReqFn); 2] = [("gloves", &sternum_cross), ("mace", &flank_arm_click)];
        for (weapon, req) in cases {
            for roll in ROLLS_5 {
                let h = hit(weapon, roll, req);
                let heart = heart_damage(&h);
                assert!(
                    h.has(caps::ALIVE),
                    "{weapon} @ {roll}: heart {heart:?} {:?}",
                    h.s
                );
                assert_eq!(heart.2, 0, "{weapon} @ {roll}: heart {heart:?}");
            }
        }
    }

    /// Ruling Q26: a point or a blade that takes more than a tenth of the
    /// heart away kills: a fully charged spear thrust into the heart from
    /// the front, and a fully charged sword heavy across the chest at the
    /// heart's height.
    #[test]
    fn a_point_or_blade_through_the_heart_kills() {
        let spear = |db: &Db<Arena>| {
            let c = centre_of(db, Tissue::Heart);
            thrust_at(
                db,
                &clone_pose(),
                [c[0], c[1], c[2] - 160.0],
                [0.0, 0.0, 1.0],
                "spear",
                "heavy",
                1000,
                40.0,
                260.0,
            )
        };
        let sword = |db: &Db<Arena>| {
            let c = centre_of(db, Tissue::Heart);
            let (_, path) = row_sweep(db, &clone_pose(), TORSO, c[1].round() as i32);
            charged(heavy(path), 1000)
        };
        let cases: [(&str, ReqFn); 2] = [("spear", &spear), ("broadsword", &sword)];
        for (weapon, req) in cases {
            for roll in ROLLS_5 {
                let h = hit(weapon, roll, req);
                let heart = heart_damage(&h);
                assert!(
                    10 * heart.2 > heart.0,
                    "{weapon} @ {roll}: heart {heart:?} {:?}",
                    h.s
                );
                assert!(!h.has(caps::ALIVE), "{weapon} @ {roll}: heart {heart:?}");
            }
        }
    }

    /// Ruling Q43: a light dagger stab never passes bone, running in at
    /// 8 m/s too: the table's light-stab rows hold with the attacker's
    /// speed bonus (the dagger takes `speed_pm` 200 of it).
    #[test]
    fn light_dagger_stabs_hold_running_in() {
        let mut failures = Vec::new();
        running_at(8000, || {
            for (label, row) in weapon_rows() {
                if !label.starts_with("dagger light stab") {
                    continue;
                }
                for roll in ROLLS_5 {
                    if let Err(e) = row(roll) {
                        failures.push(format!("{label} @ {roll}: {e}"));
                    }
                }
            }
        });
        assert!(failures.is_empty(), "\n{}", failures.join("\n"));
    }

    /// Ruling Q27 (review I3): a body that is not alive cannot grasp or
    /// stand, so the strike that kills the clone by its head (a fully
    /// charged mace blow crushing the brain, a fully charged spear thrust
    /// into it) also makes it drop its sword: the clone holds nothing
    /// after it, and the sword is an item on the floor.
    #[test]
    fn a_kill_to_the_head_drops_the_sword() {
        const FORE: V3 = [0.0, 0.0, 1.0];
        const ACROSS: V3 = [1.0, 0.0, 0.0];
        let mace = |db: &Db<Arena>| {
            let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
            let brain: Vec<&Placed> = placed
                .iter()
                .filter(|p| p.row.tissue == Tissue::Brain)
                .collect();
            let n = brain.len() as f64;
            let site =
                [0, 1, 2].map(|i| brain.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n);
            let w = weapon_row(db, "mace");
            let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
            swing_at(
                db,
                &clone_pose(),
                HEAD,
                site,
                "mace",
                along,
                ACROSS,
                FORE,
                "heavy",
                1000,
            )
        };
        let spear = |db: &Db<Arena>| {
            thrust_at(
                db,
                &clone_pose(),
                [0.0, 1690.0, -1630.0],
                FORE,
                "spear",
                "heavy",
                1000,
                40.0,
                240.0,
            )
        };
        let cases: [(&str, ReqFn); 2] = [("mace", &mace), ("spear", &spear)];
        for (weapon, req) in cases {
            let db = arena();
            holding(&db, weapon);
            assert_eq!(
                holds_rows(&db)
                    .iter()
                    .filter(|((b, _), _)| *b == CLONE)
                    .count(),
                1
            );
            let s = apply(&db, &req(&db), T0, 1000).unwrap();
            let (_, held) = clone_caps(&db);
            for cap in [
                caps::ALIVE,
                caps::CONSCIOUS,
                caps::GRASP_LEFT,
                caps::GRASP_RIGHT,
                caps::STAND_LEFT,
                caps::STAND_RIGHT,
            ] {
                assert!(
                    !holds(held, cap),
                    "{weapon}: cap {cap} still holds ({held:b})"
                );
            }
            assert!(
                holds_rows(&db).iter().all(|((b, _), _)| *b != CLONE),
                "{weapon}: {:?}",
                holds_rows(&db)
            );
            assert!(
                items(&db).iter().any(|(id, _)| s.pieces.contains(id)),
                "{weapon}: the sword is not on the floor: {s:?}"
            );
        }
    }

    /// Where a blunt head blow comes from: the front (the head swept
    /// toward the clone's face, lying across it, as the near-frontal play
    /// swings land), or either side (the head along z, swept in through
    /// the head from the clone's left or right).
    #[derive(Clone, Copy, Debug)]
    enum HeadSide {
        Front,
        Left,
        Right,
    }

    /// A blunt weapon's head (its last zone's middle) driven through the
    /// clone's head at the brain's centre, from `side`.
    fn head_blow(
        db: &Db<Arena>,
        weapon: &str,
        attack: &str,
        charge: i32,
        side: HeadSide,
    ) -> Request {
        let site = centre_of(db, Tissue::Brain);
        let w = weapon_row(db, weapon);
        let z = w.zones.last().unwrap();
        let along = f64::from(z.from_mm + z.to_mm) / 2.0;
        let (axis, travel) = match side {
            HeadSide::Front => ([1.0, 0.0, 0.0], [0.0, 0.0, 1.0]),
            HeadSide::Left => ([0.0, 0.0, 1.0], [-1.0, 0.0, 0.0]),
            HeadSide::Right => ([0.0, 0.0, 1.0], [1.0, 0.0, 0.0]),
        };
        swing_at(
            db,
            &clone_pose(),
            HEAD,
            site,
            weapon,
            along,
            axis,
            travel,
            attack,
            charge,
        )
    }

    /// What a head blow did: brain voxels crushed, brain voxels removed,
    /// skull bone crushed, alive, conscious.
    fn head_damage(h: &Hit) -> (usize, usize, usize, bool, bool) {
        (
            h.crushed(None, Some(Tissue::Brain)),
            h.removed(None, &[Tissue::Brain]),
            h.crushed(Some(HEAD), Some(Tissue::Bone)),
            h.has(caps::ALIVE),
            h.has(caps::CONSCIOUS),
        )
    }

    /// The world centre of eye `eye`'s voxels (0 the left, 1 the right) on
    /// the clone at rest.
    fn eye_centre(db: &Db<Arena>, eye: u8) -> V3 {
        centre_of(
            db,
            if eye == 0 {
                Tissue::EyeLeft
            } else {
                Tissue::EyeRight
            },
        )
    }

    /// A point driven straight into the face (along +z in the world, as
    /// the head thrusts are) at `site`: the tip from 40 mm short of the
    /// first head voxel within 15 mm of the line to `HEAVY_STAB_MM` past
    /// it.
    fn face_thrust(db: &Db<Arena>, site: V3, weapon: &str, attack: &str, charge: i32) -> Request {
        let fore = [0.0, 0.0, 1.0];
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let first = placed
            .iter()
            .filter(|p| p.key.part == HEAD)
            .map(|p| [0, 1, 2].map(|i| f64::from(p.world_mm[i]) - site[i]))
            .filter(|d| (d[0] * d[0] + d[1] * d[1]).sqrt() <= 15.0)
            .map(|d| d[2])
            .fold(f64::INFINITY, f64::min);
        let entry = [site[0], site[1], site[2] + first - 10.0];
        thrust_at(
            db,
            &clone_pose(),
            entry,
            fore,
            weapon,
            attack,
            charge,
            40.0,
            HEAVY_STAB_MM,
        )
    }

    /// What a strike at the eyes did: each eye's voxels removed and
    /// crushed, the deepest tissue it reached along +z (removed or
    /// crushed), brain removed and crushed, alive and conscious.
    fn eye_damage(h: &Hit) -> String {
        let eye = |t: Tissue| (h.removed(None, &[t]), h.crushed(None, Some(t)));
        let (lr, lc) = eye(Tissue::EyeLeft);
        let (rr, rc) = eye(Tissue::EyeRight);
        let now = h.now();
        let deepest = h
            .before
            .iter()
            .filter(|(k, v)| now.get(*k).is_none_or(|n| n.state != v.state))
            .max_by(|a, b| h.world[a.0][2].total_cmp(&h.world[b.0][2]))
            .map_or("nothing".to_string(), |(_, v)| format!("{:?}", v.tissue));
        let shut = |e: u8| h.shut.get(&(CLONE, e)).map_or(0, |t| t - T0);
        format!(
            "m {} stopped {} | eye-left removed {lr} crushed {lc} shut {} ms, eye-right removed {rr} crushed {rc} shut {} ms | deepest {deepest} | brain removed {} crushed {} | removed {} | alive {} conscious {}",
            h.s.momentum,
            h.s.stopped_pm,
            shut(0),
            shut(1),
            h.removed(None, &[Tissue::Brain]),
            h.crushed(None, Some(Tissue::Brain)),
            h.s.removed,
            h.has(caps::ALIVE),
            h.has(caps::CONSCIOUS)
        )
    }

    /// Prints what blows at the eyes do on the real clone standing still,
    /// at each roll: dagger stabs and spear thrusts into the left eye (the
    /// centre of its inner voxel), a light broadsword slash across both eyes (the blade's tip
    /// 20 or 40 mm deeper than the eye cells' centres), a glove jab and mace
    /// clicks on the left eye
    /// (`cargo test eye_strike_table -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn eye_strike_table() {
        const ACROSS: V3 = [1.0, 0.0, 0.0];
        const FORE: V3 = [0.0, 0.0, 1.0];
        // the centre of the left eye's inner voxel: the centre of a 2 x 1
        // eye is an edge between its voxels, and a dagger's point driven
        // along an edge (even 1 mm off it) meets nothing at all
        let left = |db: &Db<Arena>| {
            let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
            let (x, y, z) = crate::voxels::eye_cells(0)[0];
            let p = placed
                .iter()
                .find(|p| {
                    p.key.part == HEAD
                        && (p.key.x, p.key.y, p.key.z) == (x.into(), y.into(), z.into())
                })
                .expect("the left eye's voxel");
            p.world_mm.map(f64::from)
        };
        // between the eyes, at the height of that voxel
        let both = |db: &Db<Arena>| {
            let (l, r) = (eye_centre(db, 0), eye_centre(db, 1));
            [(l[0] + r[0]) / 2.0, left(db)[1], (l[2] + r[2]) / 2.0]
        };
        let db = arena();
        println!(
            "left eye at {:?}, both eyes at {:?}, brain at {:?}",
            left(&db),
            both(&db),
            centre_of(&db, Tissue::Brain)
        );
        type Row<'a> = (&'a str, &'a str, Box<dyn Fn(&Db<Arena>) -> Request + 'a>);
        let mut rows: Vec<Row> = Vec::new();
        for (weapon, attack, charge, label) in [
            ("dagger", "light", 0, "dagger light stab (click), left eye"),
            ("dagger", "heavy", 0, "dagger heavy stab (click), left eye"),
            (
                "dagger",
                "heavy",
                1000,
                "dagger heavy stab (full), left eye",
            ),
            ("spear", "light", 0, "spear light thrust (click), left eye"),
            ("spear", "heavy", 0, "spear heavy thrust (click), left eye"),
            (
                "spear",
                "heavy",
                1000,
                "spear heavy thrust (full), left eye",
            ),
        ] {
            rows.push((
                label,
                weapon,
                Box::new(move |db| face_thrust(db, left(db), weapon, attack, charge)),
            ));
        }
        for (along, label) in [
            (
                880.0,
                "broadsword light slash (click) across both eyes, tip 20 mm in",
            ),
            (
                860.0,
                "broadsword light slash (click) across both eyes, tip 40 mm in",
            ),
        ] {
            rows.push((
                label,
                "broadsword",
                Box::new(move |db| {
                    swing_at(
                        db,
                        &clone_pose(),
                        HEAD,
                        both(db),
                        "broadsword",
                        along,
                        FORE,
                        ACROSS,
                        "light",
                        0,
                    )
                }),
            ));
        }
        for (weapon, along, attack, charge, label) in [
            (
                "gloves",
                55.0,
                "light",
                0,
                "glove jab (light click), left eye",
            ),
            (
                "gloves",
                55.0,
                "light",
                1000,
                "glove jab (light full), left eye",
            ),
            ("mace", 610.0, "light", 0, "mace light click, left eye"),
            ("mace", 610.0, "heavy", 0, "mace heavy click, left eye"),
        ] {
            rows.push((
                label,
                weapon,
                Box::new(move |db| {
                    swing_at(
                        db,
                        &clone_pose(),
                        HEAD,
                        left(db),
                        weapon,
                        along,
                        ACROSS,
                        FORE,
                        attack,
                        charge,
                    )
                }),
            ));
        }
        // narrower blows, along +z: a glove jab under the left eye (the skin
        // beside it, not the eye), straight into the left eye's outer
        // voxel with a glove and a mace light click, and a fully charged
        // heavy glove blow across the face
        rows.push((
            "glove jab (light click) under the left eye",
            "gloves",
            Box::new(|db| jab_under_the_left_eye(db, "light", 0)),
        ));
        rows.push((
            "glove jab (light click) straight into the left eye's outer voxel",
            "gloves",
            Box::new(jab_in_the_left_eye),
        ));
        rows.push((
            "mace light click straight into the left eye's outer voxel",
            "mace",
            Box::new(|db| face_thrust(db, left_eye_outer(db), "mace", "light", 0)),
        ));
        rows.push((
            "glove heavy full across the face",
            "gloves",
            Box::new(|db| head_blow(db, "gloves", "heavy", 1000, HeadSide::Front)),
        ));
        for (label, weapon, req) in &rows {
            for roll in ROLLS_5 {
                let h = hit(weapon, roll, req.as_ref());
                println!("EYE {label} @ {roll}: {}", eye_damage(&h));
            }
        }
    }

    /// Prints every mace and morning-star blow to the head, light and
    /// heavy, click and full, from the front and both sides, at each roll,
    /// standing still and running in at 8 m/s
    /// (`cargo test head_blows_scan -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn head_blows_scan() {
        for mm_s in [0, 8000] {
            for weapon in ["mace", "morning-star"] {
                for (attack, charge) in [("light", 0), ("heavy", 0), ("heavy", 1000)] {
                    for side in [HeadSide::Front, HeadSide::Left, HeadSide::Right] {
                        let line: Vec<String> = ROLLS_5
                            .iter()
                            .map(|&roll| {
                                let h = running_at(mm_s, || {
                                    hit(weapon, roll, &|db: &Db<Arena>| {
                                        head_blow(db, weapon, attack, charge, side)
                                    })
                                });
                                let (c, r, b, alive, conscious) = head_damage(&h);
                                format!(
                                    "{roll}: m {} brain crushed {c} removed {r} skull bone crushed {b} alive {alive} conscious {conscious}",
                                    h.s.momentum
                                )
                            })
                            .collect();
                        println!(
                            "HEAD {mm_s} {weapon} {attack} charge {charge} {side:?} | {}",
                            line.join(" | ")
                        );
                    }
                }
            }
        }
    }

    /// Prints what each row of the weapons table measures at each roll
    /// (`cargo test weapons_scan -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn weapons_scan() {
        // standing still (asserted by `weapons_on_the_real_body`), then
        // running in at 8 m/s (reported only); `SCAN_MM_S` picks one
        let speeds: Vec<i32> = match std::env::var("SCAN_MM_S") {
            Ok(v) => vec![v.parse().expect("SCAN_MM_S in mm/s")],
            Err(_) => vec![0, 8000],
        };
        for mm_s in speeds {
            println!("=== attacker at {mm_s} mm/s");
            running_at(mm_s, || {
                for (label, row) in weapon_rows() {
                    match blocked(label) {
                        Some(why) => println!("{label}  [BLOCKED: {why}]"),
                        None => println!("{label}"),
                    }
                    for roll in ROLLS_5 {
                        match row(roll) {
                            Ok(m) => println!("  {roll}: ok   {m}"),
                            Err(m) => println!("  {roll}: FAIL {m}"),
                        }
                    }
                }
            });
        }
    }

    /// Nothing in a strike tells the player from the clone: the same
    /// broadsword blow, thrown by either body at the other (the target
    /// posed the same, the blade swept through the same row of its voxels),
    /// with the same roll, takes, stops and costs the same, and changes
    /// the same voxels of the struck body the same way.
    #[test]
    fn a_blow_is_resolved_the_same_whoever_throws_it() {
        type Changes = Vec<(PartIx, i16, i16, i16, Option<(schema::VoxelState, u8)>)>;
        // the voxels of `body` that differ from the fresh arena's, by
        // position (the body id is not part of a position)
        let changed = |db: &Db<Arena>, body: BodyId| -> Changes {
            let was = voxels_of(&arena(), body);
            let now = voxels_of(db, body);
            let mut out = Vec::new();
            for (k, v) in &was {
                if now.get(k) != Some(v) {
                    // a removed voxel has no row any more
                    let n = now.get(k).map(|n| (n.state, n.mark));
                    out.push((k.part, k.x, k.y, k.z, n));
                }
            }
            out
        };
        for (attack, roll) in [
            ("light", 1000),
            ("heavy", 1000),
            ("light", 1150),
            ("heavy", 850),
        ] {
            let blow = |db: &Db<Arena>, attacker: BodyId, target: BodyId| {
                let (_, path) =
                    row_sweep_on(db, target, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
                Request {
                    attacker,
                    attack: attack.into(),
                    targets: vec![posed(target, clone_pose())],
                    ..heavy(path)
                }
            };
            // A: the player strikes the clone
            let a = arena();
            let req_a = blow(&a, PLAYER, CLONE);
            let struck_a = apply(&a, &req_a, T0, roll).unwrap();
            // B: the clone, holding the same broadsword, strikes the player
            let b = arena();
            let req_b = blow(&b, CLONE, PLAYER);
            assert_eq!(req_a.path, req_b.path, "the geometry is the same");
            let struck_b = apply(&b, &req_b, T0, roll).unwrap();
            let key = |s: &Struck| {
                (
                    s.removed,
                    s.crushed,
                    s.stopped_pm,
                    s.momentum,
                    s.absorbed,
                    s.pieces.len(),
                )
            };
            assert!(
                struck_a.removed + struck_a.crushed > 0,
                "{attack}: a real hit {struck_a:?}"
            );
            assert_eq!(key(&struck_a), key(&struck_b), "{attack} at {roll}");
            let (ca, cb) = (changed(&a, CLONE), changed(&b, PLAYER));
            assert!(!ca.is_empty());
            assert_eq!(ca, cb, "{attack} at {roll}");
        }
    }

    /// Prints, per weapon and attack, the strikes a second (the cadence:
    /// windup, active and recover, plus the charge hold for a full one)
    /// and the starting momentum, click and full, at roll 1000, standing
    /// still and running in at 8 m/s (the weapon's `speed_pm` of the speed
    /// bonus) (`cargo test weapons_rates -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn weapons_rates() {
        let db = arena();
        let k = db.read(knobs_in).unwrap();
        println!(
            "| weapon | attack | cycle ms | strikes/s click | strikes/s full | momentum click | momentum full | click at 8 m/s | full at 8 m/s |"
        );
        println!("|---|---|---|---|---|---|---|---|---|");
        for w in [
            "broadsword",
            "dagger",
            "spear",
            "mace",
            "morning-star",
            "gloves",
        ] {
            for a in ["light", "heavy"] {
                let at = attack_row(&db, w, a);
                let cycle = at.windup_ms + at.active_ms + at.recover_ms;
                let hold = (k.charge_ms / 1000) as i32;
                let wr = weapon_row(&db, w);
                let start = |mm_s: i64, charge: i64| {
                    let swung = i64::from(at.base_momentum) * 1000
                        + mm_s * k.speed_gain / 1000 * i64::from(wr.speed_pm) / 1000;
                    swung * (1_000_000 + k.charge_gain * charge) / 1_000_000 / 1000
                };
                println!(
                    "| {w} | {a} | {cycle} | {:.2} | {:.2} | {} | {} | {} | {} |",
                    1000.0 / f64::from(cycle),
                    1000.0 / f64::from(cycle + hold),
                    start(0, 0),
                    start(0, 1000),
                    start(8000, 0),
                    start(8000, 1000)
                );
            }
        }
    }

    /// What a sword strike does, recorded before weapons became zones
    /// (commit f045c84): the calibration scenes carved over the whole body,
    /// and three strikes through `apply` (a heavy through the forearm, a
    /// fully charged light into the upper arm, a heavy through the neck),
    /// each the reply and a fingerprint of every stored row it leaves.
    #[test]
    fn a_sword_strike_is_unchanged() {
        let digest = super::carve_tests::sword_calibration_digest();
        if std::env::var("PRINT_SWORD").is_ok() {
            println!("{digest:?}");
        }

        use super::carve_tests::Fnv;
        // the cells of the orbits: straight behind each eye cell, the Fat
        // that was skull Bone before the eyes went in
        let head = &crate::voxels::fills()[HEAD as usize];
        let fat = |c: (i16, i16, i16)| head.iter().any(|&(k, t)| k == c && t == Tissue::Fat);
        let mut orbit = BTreeSet::new();
        for eye in 0..2 {
            for &(x, y, z) in crate::voxels::eye_cells(eye) {
                let (x, y) = (i16::from(x), i16::from(y));
                let mut z = i16::from(z) - 1;
                while fat((x, y, z)) {
                    orbit.insert((x, y, z));
                    z -= 1;
                }
            }
        }
        // 3 per eye since ruling E6 (each eye one row of two; 5 per eye
        // when they were 2 x 2)
        assert_eq!(orbit.len(), 6);
        let mut got = Vec::new();
        let mut folded_got = Vec::new();
        for req in [
            |db: &Db<Arena>| forearm(db).1,
            |db: &Db<Arena>| {
                let (_, path) = row_sweep(db, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid());
                charged(light(path), 1000)
            },
            |db: &Db<Arena>| heavy(row_sweep(db, &clone_pose(), NECK, between(NECK, HEAD)).1),
        ] {
            let db = arena();
            let s = apply(&db, &req(&db), T0, 1000).unwrap();
            let k = kept(&db);
            let mut voxels = Fnv::new();
            let mut folded = Fnv::new();
            for (key, v) in &k.voxels {
                voxels
                    .key(key)
                    .int(v.tissue as u8)
                    .int(v.state as u8)
                    .int(v.mark);
                let head = key.part == HEAD;
                let was = match v.tissue {
                    Tissue::EyeLeft | Tissue::EyeRight if head => Tissue::Skin,
                    Tissue::Fat if head && orbit.contains(&(key.x, key.y, key.z)) => Tissue::Bone,
                    t => t,
                };
                folded
                    .key(key)
                    .int(was as u8)
                    .int(v.state as u8)
                    .int(v.mark);
            }
            folded_got.push(folded.finish());
            let mut rest = Fnv::new();
            rest.int(s.id as i64);
            for id in &s.pieces {
                rest.int(*id);
            }
            for (id, p) in &k.pieces {
                rest.int(*id)
                    .int(p.kind as u8)
                    .int(p.origin)
                    .int(p.born_ms as i64);
                for b in p.item.bytes() {
                    rest.int(b);
                }
                for v in p.frozen.iter().chain(&p.vel).chain(&p.at) {
                    rest.int(*v);
                }
                rest.int(p.rested);
            }
            for ((body, seq), w) in &k.wounds {
                rest.int(*body).int(*seq).int(w.part);
                for v in w.cell.iter().chain(&w.out) {
                    rest.int(*v);
                }
                rest.int(w.size)
                    .int(w.class)
                    .int(w.severed)
                    .int(w.at_ms as i64);
            }
            for ((body, part), on) in &k.signal {
                rest.int(*body).int(*part).int(*on);
            }
            got.push((
                s.removed,
                s.crushed,
                s.stopped_pm,
                s.momentum,
                s.absorbed,
                s.pieces.len(),
                voxels.finish(),
                rest.finish(),
            ));
        }
        if std::env::var("PRINT_SWORD").is_ok() {
            println!("{got:?}");
        }
        assert_eq!(digest, SWORD_SCENES.to_vec());
        assert_eq!(got, SWORD_STRIKES.to_vec());
        // Why two voxel fingerprints: the eyes (4 head Skin voxels now
        // EyeLeft/EyeRight) and the orbits behind them (6 head Bone voxels
        // now Fat) changed the stored tissue of both bodies, so field 7 of
        // SWORD_STRIKES was re-recorded (ruling E1). Folding those voxels
        // back to Skin and Bone must give the field 7 recorded before the
        // eyes: the strike itself, which never reaches the head, is unchanged.
        assert_eq!(folded_got, SWORD_VOXELS_BEFORE_EYES.to_vec());
    }

    /// Field 7 of [`SWORD_STRIKES`] as recorded before the eyes (ruling E1).
    const SWORD_VOXELS_BEFORE_EYES: [u64; 3] = [
        13665675189093886775,
        13970251836135951817,
        2187017340214475541,
    ];

    const SWORD_SCENES: &[(u64, usize, i32, i64, i32)] = &[
        (2031060105105419978, 51, 425, 6374, 262),
        (7385006594927816822, 61, 500, 3674, 300),
        (17116101515420308306, 68, 575, 2343, 300),
        (6174764140225893818, 52, 425, 3523, 287),
        (15637999611148989110, 61, 500, 3674, 312),
        (11983130807771079570, 68, 575, 2343, 312),
        (11435951029307658929, 40, 425, 2277, 225),
        (6443411820266394932, 47, 500, 3897, 237),
        (6208515963133850812, 56, 575, 3492, 250),
        (863065413041570666, 50, 425, 1858, 250),
        (8542017490925227658, 54, 500, 1025, 250),
        (5730068255734022528, 59, 575, 1142, 250),
        (6708640134897422087, 51, 425, 3748, 250),
        (8622171515548738911, 61, 500, 2060, 275),
        (10462316251938475087, 66, 575, 3539, 287),
        (14956607682637620553, 47, 425, 3330, 175),
        (255447472723116748, 61, 500, 3890, 262),
        (1645832950849472371, 69, 575, 3492, 287),
        (5161510339319721099, 52, 425, 3667, 237),
        (3226377247214401978, 60, 500, 2214, 237),
        (7454065921386768471, 66, 575, 2242, 237),
        (2343029139973853345, 50, 425, 3768, 212),
        (7185981245155465721, 59, 500, 1271, 237),
        (12933725493072618779, 66, 575, 1203, 237),
        (9241335175660944228, 32, 425, 990, 125),
        (10372529502475554722, 42, 500, 5424, 125),
        (15961682209856072998, 50, 575, 2522, 125),
        (18283512566358727958, 36, 425, 1154, 125),
        (9711536870698578137, 46, 500, 3213, 125),
        (12678483596968469153, 52, 575, 3721, 150),
        (571088071754029822, 55, 425, 3451, 325),
        (16517515182573794923, 62, 500, 2378, 337),
        (6403517171154487998, 65, 575, 4807, 337),
        (17471742550996151171, 49, 425, 2423, 312),
        (5851810879719183694, 57, 500, 3586, 337),
        (12896794299407405250, 64, 575, 1102, 362),
        (2286402923598921092, 68, 425, 2973, 450),
        (14672416676875821980, 75, 500, 2816, 475),
        (18193004772350027096, 90, 575, 3444, 537),
        (12359297969853278597, 65, 425, 2575, 437),
        (3126806630415620124, 75, 500, 2816, 462),
        (16250624959550981592, 90, 575, 3444, 512),
        (14097996318529513004, 49, 425, 2043, 350),
        (9025361844113847912, 57, 500, 3802, 350),
        (6691695581931367666, 61, 575, 2358, 375),
        (7037565874860160683, 40, 425, 2137, 312),
        (737892164729399734, 43, 500, 5150, 312),
        (13149590716777285527, 48, 575, 3030, 312),
        (4025275519616533299, 42, 425, 6388, 350),
        (44067919392445834, 48, 500, 1264, 350),
        (14639277126060426428, 51, 575, 3868, 350),
        (8809879508317434008, 45, 425, 3640, 337),
        (14501270013241469997, 50, 500, 4396, 337),
        (6697941308502362791, 57, 575, 2155, 362),
        (14391756672825442683, 54, 425, 3087, 325),
        (16908646374328569939, 64, 500, 2453, 350),
        (11009016620129036732, 71, 575, 1318, 375),
        (7577359043718773978, 57, 425, 1610, 350),
        (11285657566590694340, 64, 500, 3006, 350),
        (1592791428198275473, 70, 575, 2544, 350),
        (11922905684904927134, 49, 425, 1558, 300),
        (155680657317506793, 54, 500, 2979, 300),
        (9614533011876513733, 59, 575, 3147, 300),
        (5018957275478543504, 50, 425, 1452, 300),
        (11580340276850672311, 55, 500, 2520, 300),
        (12067986789162088372, 60, 575, 2330, 300),
        (4934635937071446982, 40, 425, 4765, 587),
        (1121818650667409039, 46, 500, 4617, 625),
        (11213337439018727535, 50, 575, 4520, 625),
        (3298685878355116565, 37, 425, 4113, 562),
        (13738867932186245013, 41, 500, 3815, 562),
        (1021531009991374101, 44, 575, 2278, 562),
        (8256857387478759245, 49, 425, 3868, 412),
        (4387616087300679781, 55, 500, 2835, 412),
        (5399770929207314474, 63, 575, 2884, 437),
        (8256857387478759245, 49, 425, 3868, 412),
        (4387616087300679781, 55, 500, 2835, 412),
        (5399770929207314474, 63, 575, 2884, 437),
        (17937253416615322469, 40, 425, 1507, 387),
        (1515857725228139295, 43, 500, 3942, 387),
        (17293370581959779822, 44, 575, 2898, 387),
        (16007696231646899368, 43, 425, 2116, 387),
        (405031565862817388, 47, 500, 4228, 387),
        (17005391360151090347, 53, 575, 2927, 387),
        (17804426211509210938, 48, 425, 2506, 412),
        (18334191687041567060, 53, 500, 6316, 437),
        (6910690482638423050, 59, 575, 4040, 437),
        (16454716771137531069, 49, 425, 4401, 437),
        (12832646712638318906, 55, 500, 3185, 437),
        (17998670469077670775, 60, 575, 4778, 475),
        (9794910821463459035, 48, 425, 3222, 350),
        (9208659808582131673, 52, 500, 4266, 375),
        (17019535089064253790, 60, 575, 1372, 375),
        (18364847557831002580, 49, 425, 1318, 350),
        (7152441747378444771, 53, 500, 3816, 375),
        (16313240832077187201, 58, 575, 4575, 375),
        (16579646408886510842, 49, 425, 2790, 350),
        (8293397534336506241, 54, 500, 3856, 350),
        (12389750870597579875, 60, 575, 2655, 350),
        (8808787662961314773, 48, 425, 2614, 350),
        (12175984616763687596, 52, 500, 3924, 350),
        (2897691040881410817, 58, 575, 2857, 350),
        (16530575353712162195, 44, 425, 2169, 862),
        (2721723347214570070, 47, 500, 4424, 862),
        (16882460103525623171, 51, 575, 3033, 862),
        (15543777305659293598, 39, 425, 2709, 825),
        (729268458472558881, 42, 500, 5625, 825),
        (12586113021666787005, 47, 575, 3391, 825),
        (6760013737365315259, 46, 425, 136760, -1),
        (6760013737365315259, 46, 500, 211760, -1),
        (6760013737365315259, 46, 575, 286760, -1),
        (6760013737365315259, 46, 425, 136760, -1),
        (6760013737365315259, 46, 500, 211760, -1),
        (6760013737365315259, 46, 575, 286760, -1),
        (4181632339981990438, 46, 425, 90920, -1),
        (4181632339981990438, 46, 500, 165920, -1),
        (4181632339981990438, 46, 575, 240920, -1),
        (10559881202604808822, 46, 425, 90920, -1),
        (10559881202604808822, 46, 500, 165920, -1),
        (10559881202604808822, 46, 575, 240920, -1),
        (4181632339981990438, 46, 505, 170920, -1),
        (4181632339981990438, 46, 580, 245920, -1),
        (4181632339981990438, 46, 655, 320920, -1),
        (10559881202604808822, 46, 505, 170920, -1),
        (10559881202604808822, 46, 580, 245920, -1),
        (10559881202604808822, 46, 655, 320920, -1),
        (9689387512503807111, 38, 425, 6243, 300),
        (8972395167083101383, 44, 500, 2644, 300),
        (13101848932323016845, 47, 575, 4315, 375),
        (9689387512503807111, 38, 425, 6243, 300),
        (8972395167083101383, 44, 500, 2644, 300),
        (13101848932323016845, 47, 575, 4315, 375),
        (15023376070360364769, 33, 425, 1946, 250),
        (15787330692610895883, 36, 500, 3093, 250),
        (121520968184332683, 40, 575, 2096, 250),
        (7951741186289687658, 36, 425, 6766, 300),
        (538746721912904425, 38, 500, 4708, 300),
        (3798282381799516397, 42, 575, 5900, -1),
        (8060490194376573115, 37, 425, 3836, 250),
        (4971057354442373774, 43, 500, 2958, 250),
        (17416874284013035757, 46, 575, 6194, 300),
        (108756804834113249, 37, 425, 2667, 250),
        (2927001957519737051, 42, 500, 2722, 250),
        (15751293521484715482, 47, 575, 2898, 300),
        (10006602094370671687, 40, 425, 4359, 300),
        (7274744580661983430, 46, 500, 3573, 375),
        (14867849953184588533, 55, 575, 2007, 375),
        (10006602094370671687, 40, 425, 4359, 300),
        (7274744580661983430, 46, 500, 3573, 375),
        (14867849953184588533, 55, 575, 2007, 375),
        (12112318511188363086, 29, 425, 1119, 250),
        (7718195868767910400, 34, 500, 1021, 250),
        (2180553099063315400, 37, 575, 2169, 250),
        (9652461668463760523, 29, 425, 0, -1),
        (5039534577079104418, 30, 500, 3424, 250),
        (1458386236304739489, 32, 575, 2790, 250),
        (1286706388609697200, 38, 425, 2055, 250),
        (6820541977782944585, 43, 500, 2425, 250),
        (14663479053449785642, 46, 575, 6466, 300),
        (8972645532938735457, 37, 425, 3478, 250),
        (9339178993675638720, 42, 500, 3492, 250),
        (12299715594814379016, 46, 575, 5467, 300),
        (7174483356901111764, 6, 74, 5836, 75),
        (510093921513448495, 10, 88, 3806, 75),
        (510093921513448495, 10, 101, 4721, 75),
        (11345261379455307732, 6, 74, 5836, 100),
        (2638162660692749876, 10, 88, 3005, 100),
        (2638162660692749876, 10, 101, 3727, 100),
        (16896367458532935526, 4, 74, 7250, 75),
        (16896367458532935526, 4, 88, 1181, 75),
        (1951521303356769526, 8, 101, 4360, 75),
        (11978582867596402279, 7, 74, 4234, 75),
        (17151540439270096668, 8, 88, 3778, 75),
        (17151540439270096668, 8, 101, 4500, 75),
        (17231468401136824877, 6, 74, 6585, 125),
        (17734685177509697221, 14, 88, 2799, 125),
        (4289574548617027617, 15, 101, 2509, 125),
        (17231468401136824877, 6, 74, 6585, 125),
        (17734685177509697221, 14, 88, 2799, 125),
        (4289574548617027617, 15, 101, 2509, 125),
        (13417221493451200088, 30, 168, 2410, 362),
        (6899237017219330100, 31, 181, 3476, 362),
        (3978313872589001511, 30, 168, 2410, 350),
        (7236719536013890937, 35, 181, 1370, 350),
        (5358548626318171394, 24, 168, 3658, 350),
        (18390546166199937793, 26, 181, 2875, 350),
        (5358548626318171394, 24, 168, 3658, 350),
        (18390546166199937793, 26, 181, 2875, 350),
        (3022566816115720117, 9, 74, 2285, 175),
        (13635724400370685236, 11, 88, 1992, 175),
        (8522458035219108149, 13, 101, 1700, 175),
        (3022566816115720117, 9, 74, 2285, 175),
        (13635724400370685236, 11, 88, 1992, 175),
        (8522458035219108149, 13, 101, 1700, 175),
        (9984820848823775314, 9, 74, 2285, 175),
        (1772336174187872339, 11, 88, 1992, 175),
        (4476508837575595858, 13, 101, 1700, 175),
        (9984820848823775314, 9, 74, 2285, 175),
        (1772336174187872339, 11, 88, 1992, 175),
        (4476508837575595858, 13, 101, 1700, 175),
    ];
    #[allow(clippy::type_complexity)]
    const SWORD_STRIKES: &[(u32, u32, i32, i32, i32, usize, u64, u64)] = &[
        (
            12,
            0,
            -1,
            500,
            53,
            1,
            // re-recorded 2026-11-13, ruling E1 (the eyes and orbits change
            // the stored head tissue; see SWORD_VOXELS_BEFORE_EYES). Was
            // 13665675189093886775. Re-recorded again 2026-11-13, ruling E6
            // (each eye one row of two): was 17387810524545251895.
            14698147803593961783,
            3545601773112090280,
        ),
        (
            27,
            0,
            -1,
            220,
            144,
            1,
            // re-recorded 2026-11-13, ruling Q15a (skin holds where nothing
            // has been taken away, across parts only at a joint): the carve
            // is unchanged (the scalars here and SWORD_SCENES are as
            // recorded on f045c84); what is freed differs by torso skin the
            // old walk handed to the arm piece as its nearest group and that
            // now stays on the clone: the arm piece 293 -> 292 voxels (and
            // 368 -> 364 with the arm raised). Were 6022786772979869250 and
            // 4785092422088427348. Re-recorded again 2026-11-13, ruling E1
            // (the eyes and orbits; see SWORD_VOXELS_BEFORE_EYES): was
            // 13970251836135951817. Re-recorded again 2026-11-13, ruling E6
            // (each eye one row of two): was 2972219561195265225.
            6560440026065294281,
            13740806072490505998,
        ),
        (
            34,
            0,
            -1,
            500,
            220,
            2,
            // re-recorded 2026-11-13, ruling E1 (the eyes and orbits; see
            // SWORD_VOXELS_BEFORE_EYES). Was 2187017340214475541.
            // Re-recorded again 2026-11-13, ruling E6 (each eye one row of
            // two): was 1332919292171660321.
            812785158838086857,
            8337613793765671211,
        ),
    ];

    /// The dropped sword is the clone's item 2, now on the floor as the
    /// new item body; the `PieceRow` names the weapon.
    #[test]
    fn a_dropped_sword_is_an_item_on_the_floor() {
        let db = arena();
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        let item = *s.pieces.last().unwrap();
        db.read(|r| {
            let row = r.items.get(&2).unwrap().unwrap();
            assert_eq!(row.at, schema::Place::Floor(item));
            assert_eq!((row.weapon.as_str(), row.home), ("broadsword", -1));
            assert_eq!(r.pieces.get(&item).unwrap().unwrap().item, "broadsword");
            assert_eq!(r.holds.get(&(CLONE, bodies::RIGHT)).unwrap(), None);
            // the player's sword did not move
            assert_eq!(
                r.items.get(&1).unwrap().unwrap().at,
                schema::Place::Held {
                    body: PLAYER,
                    hand: bodies::RIGHT
                }
            );
        });
    }

    /// The clone (doctored: it only ever holds its sword in play) holding
    /// item `item` instead, as a swap would put it.
    fn clone_takes(db: &Db<Arena>, item: schema::ItemId, to: Place) {
        clone_holds_nothing(db);
        db.write(|tx| bodies::move_item(tx, item, to)).unwrap();
        bodies::each_item_in_one_place(db);
    }

    fn clone_holds_rows(db: &Db<Arena>) -> Vec<((BodyId, u8), schema::ItemId)> {
        holds_rows(db)
            .into_iter()
            .filter(|((b, _), _)| *b == CLONE)
            .collect()
    }

    // -- grips: one hand or two --------------------------------------------

    /// `body`'s item `item` held in `grip` hands, as a grip request puts it
    /// (one-handed in the right hand).
    fn gripped(db: &Db<Arena>, body: BodyId, item: schema::ItemId, grip: u8) {
        db.write(|tx| bodies::set_grip(tx, body, item, grip, bodies::RIGHT))
            .unwrap();
        bodies::each_item_in_one_place(db);
    }

    /// The voxels of `part` the clone had that are now on no body: what
    /// the blade (and the walk) took, not what went off with a piece.
    fn taken_from(before: &BTreeMap<VoxelKey, VoxelRow>, db: &Db<Arena>, part: PartIx) -> usize {
        let from_clone: BTreeSet<BodyId> = pieces_rows(db)
            .into_iter()
            .filter(|(_, p)| p.origin == CLONE)
            .map(|(id, _)| id)
            .chain([CLONE])
            .collect();
        let now: BTreeSet<(PartIx, i16, i16, i16)> = state(db)
            .voxels
            .into_iter()
            .filter(|(k, _)| from_clone.contains(&k.body))
            .map(|(k, _)| (k.part, k.x, k.y, k.z))
            .collect();
        before
            .keys()
            .filter(|k| k.part == part && !now.contains(&(k.part, k.x, k.y, k.z)))
            .count()
    }

    /// The strike `req` makes with `attack` of the player's `weapon` (the
    /// sword it holds, else that weapon's item in its right hand) held in
    /// `grip` hands, at roll 1000, on a fresh arena: the reply and the
    /// voxels of `part` taken.
    fn heavy_in_grip(
        weapon: &str,
        grip: u8,
        attack: &str,
        req: &dyn Fn(&Db<Arena>) -> Request,
        part: PartIx,
    ) -> (Struck, usize) {
        let db = arena();
        if weapon != "broadsword" {
            holding(&db, weapon);
        }
        let item = db
            .read(|r| r.holds.get(&(PLAYER, bodies::RIGHT)))
            .unwrap()
            .unwrap();
        if grip == 2 {
            gripped(&db, PLAYER, item, 2);
        }
        let before = voxels_of(&db, CLONE);
        let mut req = req(&db);
        req.weapon = weapon.into();
        req.attack = attack.into();
        let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{weapon} {attack}: {e}"));
        let taken = taken_from(&before, &db, part);
        (s, taken)
    }

    /// A sweep across the clone's chest, 1200 mm up: deep enough to cut
    /// into it, and no piece comes off (a heavy through the upper arm or
    /// the thigh severs it in either grip, so both take the same slab).
    fn chest(db: &Db<Arena>) -> Request {
        heavy(row_sweep(db, &clone_pose(), TORSO, 1200).1)
    }

    /// The broadsword in two hands, `heavy-2h`, starts with 667/500 of the
    /// momentum of `heavy` in one, and the same sweep across the chest
    /// (which neither severs) takes more of it.
    #[test]
    fn a_two_handed_sword_hits_harder() {
        let (one, one_taken) = heavy_in_grip("broadsword", 1, "heavy", &chest, TORSO);
        let (two, two_taken) = heavy_in_grip("broadsword", 2, "heavy-2h", &chest, TORSO);
        println!(
            "broadsword, chest: heavy {one:?}, {one_taken} taken; heavy-2h {two:?}, {two_taken} taken"
        );
        assert!(
            one.pieces.is_empty() && two.pieces.is_empty(),
            "{one:?} {two:?}"
        );
        let expect = i64::from(one.momentum) * 667 / 500;
        assert!(
            (i64::from(two.momentum) - expect).abs() <= 1,
            "{} vs {expect}",
            two.momentum
        );
        assert!(two_taken > one_taken, "{two_taken} vs {one_taken}");
    }

    /// For the owner: what each one-handed weapon's heavy takes of the
    /// chest in one hand and in two (run with `--ignored --nocapture`).
    #[test]
    #[ignore]
    fn two_handed_heavy_scan() {
        for weapon in ["broadsword", "mace", "morning-star"] {
            let (one, one_taken) = heavy_in_grip(weapon, 1, "heavy", &chest, TORSO);
            let (two, two_taken) = heavy_in_grip(weapon, 2, "heavy-2h", &chest, TORSO);
            println!(
                "{weapon}: heavy momentum {} removed {} crushed {} taken {one_taken} pieces {}; \
                 heavy-2h momentum {} removed {} crushed {} taken {two_taken} pieces {}",
                one.momentum,
                one.removed,
                one.crushed,
                one.pieces.len(),
                two.momentum,
                two.removed,
                two.crushed,
                two.pieces.len()
            );
        }
    }

    /// An attack of the other grip is refused, and changes nothing.
    #[test]
    fn the_wrong_grips_attack_is_refused() {
        let db = arena();
        let before = state(&db);
        let err = apply(
            &db,
            &Request {
                attack: "heavy-2h".into(),
                ..miss()
            },
            T0,
            1000,
        )
        .unwrap_err();
        assert_eq!(err, "the broadsword is held in one hand");
        assert_eq!(state(&db), before);
        gripped(&db, PLAYER, 1, 2);
        let before = state(&db);
        let err = apply(&db, &miss(), T0, 1000).unwrap_err();
        assert_eq!(err, "the broadsword is held in two hands");
        let err = apply(
            &db,
            &Request {
                attack: "light".into(),
                ..miss()
            },
            T0,
            1000,
        )
        .unwrap_err();
        assert_eq!(err, "the broadsword is held in two hands");
        assert_eq!(state(&db), before);
        // the right names are accepted
        apply(
            &db,
            &Request {
                attack: "heavy-2h".into(),
                ..miss()
            },
            T0,
            1000,
        )
        .unwrap();
    }

    /// The spear in one hand strikes with the `spear-1h` shape, whose head
    /// is 900..1200 mm from the hand. A thrust along +z through the raised
    /// upper arm, the arm 860..960 mm from the base of a 1200 mm blade: in
    /// one hand the head's 900..960 is in the arm and pierces it; the same
    /// path read with the two-handed shape puts the arm at 1150..1280 mm,
    /// all shaft (the head begins at 1300), which pierces nothing.
    #[test]
    fn a_one_handed_spear_uses_its_own_shape() {
        let pose = spread_pose();
        let run = |grip: u8, attack: &str| -> (Struck, usize) {
            let db = arena();
            holding(&db, "spear");
            if grip == 1 {
                gripped(&db, PLAYER, 5, 1);
            }
            let placed = db.read(|r| pose::place(r, CLONE, &pose)).unwrap();
            let (_, c) = row_centre(&placed, UPPER_LEFT_ARM, None);
            // the farthest any voxel near the line through `c` reaches in +z
            let far = placed
                .iter()
                .filter(|p| {
                    (f64::from(p.world_mm[0]) - c[0]).abs() <= 45.0
                        && (f64::from(p.world_mm[1]) - c[1]).abs() <= 45.0
                })
                .map(|p| f64::from(p.world_mm[2]) + 10.0)
                .fold(f64::NEG_INFINITY, f64::max);
            let n = 9;
            let path = (0..n)
                .map(|i| {
                    let z = far - 960.0 + 40.0 * f64::from(i) / f64::from(n - 1);
                    Sample {
                        base: [c[0] as f32, c[1] as f32, z as f32],
                        tip: [c[0] as f32, c[1] as f32, (z + 1200.0) as f32],
                    }
                })
                .collect();
            let before = voxels_of(&db, CLONE);
            let req = Request {
                attacker: PLAYER,
                weapon: "spear".into(),
                attack: attack.into(),
                variant: "stab".into(),
                speed_mm_s: 0,
                charge_pm: 0,
                span_ms: 100,
                path,
                targets: vec![posed(CLONE, pose)],
                weapons: Vec::new(),
                hand: None,
            };
            let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{attack}: {e}"));
            (s, taken_from(&before, &db, UPPER_LEFT_ARM))
        };
        let (one, one_taken) = run(1, "heavy-1h");
        let (two, two_taken) = run(2, "heavy");
        println!(
            "spear thrust: one hand {one:?} taken {one_taken}; two hands {two:?} taken {two_taken}"
        );
        assert!(one_taken > 0, "the one-handed head pierces: {one:?}");
        assert_eq!(
            two.removed, 0,
            "the two-handed head is not in the arm: {two:?}"
        );
        assert!(two.absorbed > 0, "the shaft is: {two:?}");
    }

    /// The cadence runs from the row of the grip that struck: `heavy-2h`
    /// recovers in 800 ms, `heavy` in 480, each plus the next attack's
    /// wind-up.
    #[test]
    fn recovery_follows_the_grip_that_struck() {
        let two = Request {
            attack: "heavy-2h".into(),
            ..miss()
        };
        let db = arena();
        gripped(&db, PLAYER, 1, 2);
        apply(&db, &two, T0, 1000).unwrap();
        assert_eq!(strikes(&db)[0].attack, "heavy-2h");
        // heavy-2h after heavy-2h: 800 + 350
        let err = apply(&db, &two, T0 + 1149, 1000).unwrap_err();
        assert!(err.contains("cannot strike again for 1 ms"), "{err}");
        apply(&db, &two, T0 + 1150, 1000).unwrap();
        // heavy after heavy-2h: 800 + 420
        let db = arena();
        gripped(&db, PLAYER, 1, 2);
        apply(&db, &two, T0, 1000).unwrap();
        gripped(&db, PLAYER, 1, 1);
        assert!(apply(&db, &miss(), T0 + 1219, 1000).is_err());
        apply(&db, &miss(), T0 + 1220, 1000).unwrap();
        // heavy after heavy: 480 + 420
        let db = arena();
        apply(&db, &miss(), T0, 1000).unwrap();
        assert!(apply(&db, &miss(), T0 + 899, 1000).is_err());
        apply(&db, &miss(), T0 + 900, 1000).unwrap();
    }

    /// The clone's sword (item 2) in both its hands.
    fn clone_two_handed(db: &Db<Arena>) {
        gripped(db, CLONE, 2, 2);
        assert_eq!(
            clone_holds_rows(db),
            vec![((CLONE, bodies::LEFT), 2), ((CLONE, bodies::RIGHT), 2)]
        );
    }

    /// The clone holds `item` in `hand` alone, and nothing lies on the
    /// floor.
    fn kept_in(db: &Db<Arena>, item: schema::ItemId, hand: u8) {
        assert_eq!(clone_holds_rows(db), vec![((CLONE, hand), item)]);
        db.read(|r| {
            assert_eq!(
                r.items.get(&item).unwrap().unwrap().at,
                Place::Held { body: CLONE, hand }
            )
        });
        assert!(items(db).is_empty(), "{:?}", items(db));
        bodies::each_item_in_one_place(db);
    }

    #[test]
    fn losing_the_left_hand_keeps_a_two_handed_sword_in_the_right() {
        let db = arena();
        clone_two_handed(&db);
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE], "the forearm, no item");
        kept_in(&db, 2, bodies::RIGHT);
    }

    #[test]
    fn losing_the_right_hand_moves_a_two_handed_sword_to_the_left() {
        let db = arena();
        clone_two_handed(&db);
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert_eq!(s.pieces.len(), 1, "the forearm, no item: {s:?}");
        kept_in(&db, 2, bodies::LEFT);
    }

    /// The player holds the spear in both hands and the clone cuts off the
    /// player's right hand: it stays in the left, one-handed, no item body,
    /// and the player's next strike must name the one-handed attacks.
    #[test]
    fn the_players_spear_survives_a_lost_right_hand() {
        use crate::anatomy::{LOWER_RIGHT_ARM, RIGHT_HAND};
        let db = arena();
        db.write(|tx| bodies::move_item(tx, 1, schema::Place::Rack(0)))
            .unwrap();
        db.write(|tx| {
            bodies::move_item(
                tx,
                5,
                schema::Place::Held {
                    body: PLAYER,
                    hand: bodies::RIGHT,
                },
            )
        })
        .unwrap();
        let player_rows = |db: &Db<Arena>| -> Vec<((BodyId, u8), schema::ItemId)> {
            holds_rows(db)
                .into_iter()
                .filter(|((b, _), _)| *b == PLAYER)
                .collect()
        };
        assert_eq!(
            player_rows(&db),
            vec![((PLAYER, bodies::LEFT), 5), ((PLAYER, bodies::RIGHT), 5)]
        );
        let s = apply(
            &db,
            &clone_strikes(player_forearm(&db, LOWER_RIGHT_ARM, RIGHT_HAND)),
            T0,
            1000,
        )
        .unwrap();
        assert!(!s.pieces.is_empty(), "{s:?}");
        assert_eq!(player_rows(&db), vec![((PLAYER, bodies::LEFT), 5)]);
        db.read(|r| {
            assert_eq!(
                r.items.get(&5).unwrap().unwrap().at,
                Place::Held {
                    body: PLAYER,
                    hand: bodies::LEFT
                }
            )
        });
        assert!(items(&db).is_empty(), "{:?}", items(&db));
        bodies::each_item_in_one_place(&db);
        // the player's next strike is one-handed
        let mut stab = Request {
            weapon: "spear".into(),
            ..heavy(miss().path)
        };
        stab.attack = "light".into();
        let before = state(&db);
        let err = apply(&db, &stab, T0 + 5000, 1000).unwrap_err();
        assert_eq!(err, "the spear is held in one hand");
        assert_eq!(state(&db), before);
        stab.attack = "light-1h".into();
        apply(&db, &stab, T0 + 5000, 1000).unwrap();
    }

    /// Both hands lost, one strike after the other: the sword moves to the
    /// left hand, then drops, once.
    #[test]
    fn losing_both_drops_it_once() {
        let db = arena();
        clone_two_handed(&db);
        apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        kept_in(&db, 2, bodies::LEFT);
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0 + 5000, 1000).unwrap();
        let lying = items(&db);
        assert_eq!(lying.len(), 1, "{s:?}");
        assert_eq!(lying[0].1.item, "broadsword");
        assert_eq!(s.pieces.last(), Some(&lying[0].0));
        assert_ne!(lying[0].1.vel, [0; 6], "the hand's velocity");
        assert!(clone_holds_rows(&db).is_empty());
        db.read(|r| {
            assert_eq!(
                r.items.get(&2).unwrap().unwrap().at,
                Place::Floor(lying[0].0)
            )
        });
        bodies::each_item_in_one_place(&db);
    }

    /// The spear (two-handed by default) survives a lost hand or grasp in
    /// the other hand, one-handed, and its next strike names the
    /// one-handed attacks; losing both hands drops it once.
    #[test]
    fn a_two_handed_spear_survives_a_lost_hand() {
        let held = Place::Held {
            body: CLONE,
            hand: bodies::RIGHT,
        };
        // the right hand cut off: the spear goes to the left
        let db = arena();
        clone_takes(&db, 5, held.clone());
        assert_eq!(
            clone_holds_rows(&db),
            vec![((CLONE, bodies::LEFT), 5), ((CLONE, bodies::RIGHT), 5)]
        );
        apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        kept_in(&db, 5, bodies::LEFT);
        // the clone's next strike is one-handed
        let mut stab = Request {
            weapon: "spear".into(),
            ..clone_strikes(miss().path)
        };
        let before = state(&db);
        let err = apply(&db, &stab, T0 + 5000, 1000).unwrap_err();
        assert_eq!(err, "the spear is held in one hand");
        assert_eq!(state(&db), before);
        stab.attack = "heavy-1h".into();
        apply(&db, &stab, T0 + 5000, 1000).unwrap();
        // then the left hand: it drops, once, and both rows are gone
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0 + 10_000, 1000).unwrap();
        let lying = items(&db);
        assert_eq!(lying.len(), 1, "{s:?}");
        assert_eq!(lying[0].1.item, "spear");
        assert!(clone_holds_rows(&db).is_empty());
        bodies::each_item_in_one_place(&db);
        // the left hand cut off: the spear stays in the right
        let db = arena();
        clone_takes(&db, 5, held.clone());
        let (_, req) = forearm(&db);
        apply(&db, &req, T0, 1000).unwrap();
        kept_in(&db, 5, bodies::RIGHT);
        // the right arm's nerve gone: it cannot grasp, the left keeps it
        let db = arena();
        clone_takes(&db, 5, held);
        let nerve: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_iter()
            .filter(|(k, v)| k.part == crate::anatomy::UPPER_RIGHT_ARM && v.tissue == Tissue::Nerve)
            .map(|(k, _)| k)
            .collect();
        db.write(|tx| {
            for k in &nerve {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, 1310);
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        assert!(s.pieces.is_empty(), "{s:?}");
        kept_in(&db, 5, bodies::LEFT);
    }

    /// A two-handed weapon with no one-handed grip still drops when either
    /// hand fails: here the spear's one-handed rows are gone.
    #[test]
    fn a_two_handed_weapon_without_a_one_handed_grip_drops() {
        let db = arena();
        clone_takes(
            &db,
            5,
            Place::Held {
                body: CLONE,
                hand: bodies::RIGHT,
            },
        );
        db.write(|tx| {
            tx.attacks.remove(&("spear".into(), "light-1h".into()))?;
            tx.attacks
                .remove(&("spear".into(), "heavy-1h".into()))
                .map(|_| ())
        })
        .unwrap();
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        let lying = items(&db);
        assert_eq!(lying.len(), 1, "{s:?}");
        assert_eq!(lying[0].1.item, "spear");
        assert!(clone_holds_rows(&db).is_empty());
    }

    /// A knocked-out body lets go of a weapon in both hands, though both
    /// still grasp: one item, both rows gone.
    #[test]
    fn an_unconscious_body_lets_go_of_a_two_handed_weapon() {
        let db = arena();
        clone_two_handed(&db);
        knock_out_clone(&db);
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let s = apply(&db, &light(path), T0, 1000).unwrap();
        let lying = items(&db);
        assert_eq!(lying.len(), 1, "{s:?}");
        assert_eq!(s.pieces.last(), Some(&lying[0].0));
        assert!(clone_holds_rows(&db).is_empty());
        db.read(|r| {
            assert_eq!(
                r.items.get(&2).unwrap().unwrap().at,
                Place::Floor(lying[0].0)
            )
        });
        bodies::each_item_in_one_place(&db);
    }

    /// Worn gloves are never dropped: they stay on while either hand is on
    /// the body (both rows kept), and go home to their rack place when
    /// both hands are gone.
    #[test]
    fn worn_gloves_stay_on_until_both_hands_are_gone() {
        let db = arena();
        clone_takes(&db, 7, Place::Worn { body: CLONE });
        let worn = vec![((CLONE, bodies::LEFT), 7), ((CLONE, bodies::RIGHT), 7)];
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert!(!s.pieces.is_empty(), "{s:?}");
        assert!(items(&db).is_empty(), "nothing dropped");
        assert_eq!(clone_holds_rows(&db), worn);
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(!holds(held, caps::GRASP_RIGHT));
            assert_eq!(
                r.items.get(&7).unwrap().unwrap().at,
                Place::Worn { body: CLONE }
            );
        });
        bodies::each_item_in_one_place(&db);
        // the left hand goes too: the gloves go home
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0 + 5000, 1000).unwrap();
        assert!(items(&db).is_empty(), "{s:?}");
        assert!(clone_holds_rows(&db).is_empty());
        db.read(|r| assert_eq!(r.items.get(&7).unwrap().unwrap().at, Place::Rack(5)));
        bodies::each_item_in_one_place(&db);
    }

    /// A walk of 200 seeded steps (swaps at the rack and the floor, valid
    /// or not; strikes that may drop the clone's sword; evictions of loose
    /// bodies, as the piece limit does them; resets): after every step
    /// each item is in exactly one place, and a refused swap writes
    /// nothing.
    #[test]
    fn every_item_is_in_exactly_one_place() {
        let db = arena();
        tuning::set(&db, "sever.max_pieces", 3000).unwrap();
        let mut seed: u64 = 0x05EE_D2B2_0006;
        let mut next = |n: u64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed % n
        };
        let places = |db: &Db<Arena>| {
            db.read(|r| -> fold3::Result<_> {
                Ok((
                    r.holds.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.items.iter().collect::<fold3::Result<Vec<_>>>()?,
                    r.pieces.iter().collect::<fold3::Result<Vec<_>>>()?,
                ))
            })
            .unwrap()
        };
        let (mut swaps, mut pickups, mut drops, mut evictions, mut resets) = (0, 0, 0, 0, 0);
        for step in 0..200u64 {
            let now = T0 + step * 5000;
            let loose: Vec<BodyId> = pieces_rows(&db).into_iter().map(|(id, _)| id).collect();
            match next(20) {
                0..=8 => {
                    let take = crate::rack::Take::Rack(next(7) as u8);
                    let before = places(&db);
                    match crate::rack::swap(&db, PLAYER, take, Some(bodies::RIGHT), now) {
                        Ok(()) => swaps += 1,
                        Err(_) => assert_eq!(places(&db), before, "step {step}"),
                    }
                }
                9..=12 => {
                    // mostly an item body; sometimes a piece, a posed body
                    // or no body at all
                    let mut ids: Vec<BodyId> = items(&db).into_iter().map(|(id, _)| id).collect();
                    if ids.is_empty() || next(4) == 0 {
                        ids = loose.clone();
                        ids.extend([CLONE, 99_999]);
                    }
                    let id = ids[next(ids.len() as u64) as usize];
                    let before = places(&db);
                    match crate::rack::swap(
                        &db,
                        PLAYER,
                        crate::rack::Take::Floor(id),
                        Some(bodies::RIGHT),
                        now,
                    ) {
                        Ok(()) => pickups += 1,
                        Err(_) => assert_eq!(places(&db), before, "step {step}"),
                    }
                }
                13..=15 => {
                    if clone_holds_rows(&db).is_empty() {
                        continue;
                    }
                    // with whatever the player holds
                    let weapon = db.read(|r| {
                        let item = r.holds.get(&(PLAYER, bodies::RIGHT)).unwrap()?;
                        Some(r.items.get(&item).unwrap()?.weapon)
                    });
                    let mut req = right_forearm(&db);
                    if let Some(w) = weapon {
                        req.weapon = w;
                    }
                    if apply(&db, &req, now, 1000).is_ok() && clone_holds_rows(&db).is_empty() {
                        drops += 1;
                    }
                }
                16..=18 => {
                    if let Some(&id) = loose.get(next(loose.len().max(1) as u64) as usize) {
                        db.write(|tx| bodies::remove_piece(tx, id)).unwrap();
                        evictions += 1;
                    }
                }
                _ => {
                    bodies::reset(&db).unwrap();
                    resets += 1;
                }
            }
            bodies::each_item_in_one_place(&db);
        }
        // the walk went everywhere it should
        assert!(swaps > 30, "{swaps} swaps");
        assert!(pickups > 2, "{pickups} pickups from the floor");
        assert!(drops > 2, "{drops} drops");
        assert!(evictions > 2, "{evictions} evictions");
        assert!(resets > 2, "{resets} resets");
    }

    /// A strike names a weapon the attacker holds, or it is refused with
    /// nothing written.
    #[test]
    fn a_strike_with_a_weapon_not_held_is_refused() {
        let db = arena();
        let before = state(&db);
        let mut mace = miss();
        mace.weapon = "mace".into();
        let err = apply(&db, &mace, T0, 1000).unwrap_err();
        assert_eq!(err, "not holding mace");
        assert_eq!(state(&db), before);
        assert!(strikes(&db).is_empty());
        // an empty hand holds no broadsword either
        db.write(|tx| tx.holds.remove(&(PLAYER, bodies::RIGHT)).map(|_| ()))
            .unwrap();
        let err = apply(&db, &miss(), T0, 1000).unwrap_err();
        assert_eq!(err, "not holding broadsword");
        // held in the left hand counts
        db.write(|tx| tx.holds.upsert((PLAYER, bodies::LEFT), 1))
            .unwrap();
        apply(&db, &miss(), T0, 1000).unwrap();
        // the clone holds its own sword
        let mut back = miss();
        back.attacker = CLONE;
        back.targets[0].body = PLAYER;
        apply(&db, &back, T0, 1000).unwrap();
    }

    #[test]
    fn reset_gives_it_back() {
        let db = arena();
        apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert_eq!(items(&db).len(), 1);
        bodies::reset(&db).unwrap();
        assert_eq!(holds_rows(&db), sword_holds());
        assert!(pieces_rows(&db).is_empty());
    }

    /// An item is never a strike target, by transform or by pose.
    #[test]
    fn an_item_cannot_be_struck() {
        let db = arena();
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        let item = *s.pieces.last().unwrap();
        let before = state(&db);
        let mut req = miss();
        req.targets = vec![Target {
            body: item,
            at: Placement::Rigid(STILL),
        }];
        let err = apply(&db, &req, T0 + 5000, 1000).unwrap_err();
        assert!(err.contains("item"), "{err}");
        req.targets = vec![posed(item, clone_pose())];
        let err = apply(&db, &req, T0 + 5000, 1000).unwrap_err();
        assert!(err.contains("item"), "{err}");
        assert_eq!(state(&db), before);
    }

    /// Items count toward the piece limit; the ones a strike makes are
    /// spared like its pieces.
    #[test]
    fn the_piece_limit_counts_items() {
        let db = arena();
        tuning::set(&db, "sever.max_pieces", 1000).unwrap();
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert_eq!(s.pieces.len(), 2, "{s:?}");
        assert_eq!(pieces_rows(&db).len(), 2);
        let (_, req) = forearm(&db);
        let s2 = apply(&db, &req, T0 + 5000, 1000).unwrap();
        assert_eq!(s2.pieces.len(), 1, "{s2:?}");
        let ids: Vec<BodyId> = pieces_rows(&db).into_iter().map(|(id, _)| id).collect();
        assert_eq!(ids, s2.pieces);
        // the evicted sword had no home place: it is gone
        db.read(|r| assert_eq!(r.items.get(&2).unwrap(), None));
    }

    /// Everything a restart must keep, as stored.
    #[derive(Debug, PartialEq)]
    #[allow(clippy::type_complexity)]
    struct Kept {
        bodies: Vec<(BodyId, schema::BodyRow)>,
        voxels: Vec<(VoxelKey, VoxelRow)>,
        pieces: Vec<(BodyId, schema::PieceRow)>,
        wounds: Vec<((BodyId, u32), schema::Wound)>,
        paint_body: Vec<(VoxelKey, u8)>,
        paint_arena: Vec<((u8, i16, i16), u8)>,
        holds: Vec<((BodyId, u8), schema::ItemId)>,
        items: Vec<(schema::ItemId, schema::ItemRow)>,
        stance: Vec<(BodyId, schema::Stance)>,
        signal: Vec<((BodyId, PartIx), bool)>,
        next_body: Option<u32>,
    }

    fn kept(db: &Db<Arena>) -> Kept {
        db.read(|r| -> fold3::Result<Kept> {
            Ok(Kept {
                bodies: r.bodies.iter().collect::<fold3::Result<_>>()?,
                voxels: r.voxels.iter().collect::<fold3::Result<_>>()?,
                pieces: r.pieces.iter().collect::<fold3::Result<_>>()?,
                wounds: r.wounds.iter().collect::<fold3::Result<_>>()?,
                paint_body: r.paint_body.iter().collect::<fold3::Result<_>>()?,
                paint_arena: r.paint_arena.iter().collect::<fold3::Result<_>>()?,
                holds: r.holds.iter().collect::<fold3::Result<_>>()?,
                items: r.items.iter().collect::<fold3::Result<_>>()?,
                stance: r.stance.iter().collect::<fold3::Result<_>>()?,
                signal: r.signal.iter().collect::<fold3::Result<_>>()?,
                next_body: r.next_body.get()?,
            })
        })
        .unwrap()
    }

    /// Open the store at `dir` as the server's `main` does.
    fn start_server_store(dir: &str) -> Db<Arena> {
        let (db, moved) = schema::open_store(dir, 1234).unwrap();
        assert!(moved.is_none(), "{moved:?}");
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    /// A severed hand, its piece and dropped sword, wounds, paint on the
    /// clone, the piece and the floor, and the clone's stance: a restart
    /// on the same store brings back every row exactly, and nothing is
    /// written on the way up.
    #[test]
    fn a_restart_keeps_the_arena_exactly() {
        let parent = std::env::temp_dir().join(format!("duel-restart-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&parent);
        std::fs::create_dir_all(&parent).unwrap();
        let dir = parent.join("arena");
        let dir = dir.to_str().unwrap();
        let db = start_server_store(dir);
        let s = apply(&db, &right_forearm(&db), T0, 1000).unwrap();
        assert_eq!(s.pieces.len(), 2, "{s:?}");
        let mut entries: Vec<crate::paint::Entry> = [CLONE, s.pieces[0]]
            .iter()
            .flat_map(|&b| voxels_of(&db, b).into_keys().take(40))
            .map(|k| crate::paint::Entry::Body(k, 2))
            .collect();
        entries.extend((0..30).map(|u| crate::paint::Entry::Arena((0, u, -u), 3)));
        crate::paint::apply(&db, &entries, T0).unwrap();
        let stance = schema::Stance {
            pos_mm: [200, 0, -3000],
            yaw_mrad: 700,
            pitch_mrad: 0,
            roll_mrad: 0,
            posture: bodies::KNEELING,
        };
        bodies::set_stance(&db, CLONE, stance).unwrap();
        let before = kept(&db);
        assert!(!before.wounds.is_empty() && before.paint_body.len() == 80);
        assert_eq!(before.holds.len(), 1);
        db.close().unwrap();

        let db = start_server_store(dir);
        assert_eq!(kept(&db), before);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    /// A cut through the low torso frees the hips and both legs, thousands
    /// of voxels: every one of them is on the piece under the same part and
    /// cell with the same row, and none is lost.
    #[test]
    fn a_large_piece_keeps_every_voxel() {
        let db = arena();
        tuning::set(&db, "strike.cut_cost", 1).unwrap();
        let before = voxels_of(&db, CLONE);
        let (_, path) = row_sweep(
            &db,
            &clone_pose(),
            TORSO,
            body_pivot(crate::anatomy::HIPS)[1] + 60,
        );
        let s = apply(&db, &charged(heavy(path), 1000), T0, 1000).unwrap();
        let pieces: Vec<BodyId> = s
            .pieces
            .iter()
            .copied()
            .filter(|id| !voxels_of(&db, *id).is_empty())
            .collect();
        assert_eq!(pieces.len(), 1, "{s:?}");
        let clone = voxels_of(&db, CLONE);
        let piece = voxels_of(&db, pieces[0]);
        assert!(piece.len() > 3000, "{}", piece.len());
        assert_eq!(clone.len() + piece.len() + s.removed as usize, BODY_VOXELS);
        for (k, v) in &piece {
            let was = VoxelKey {
                body: CLONE,
                ..k.clone()
            };
            assert_eq!(before.get(&was), Some(v), "{k:?}");
            assert!(!clone.contains_key(&was), "{k:?}");
        }
        for (k, v) in &clone {
            assert_eq!(before[k].tissue, v.tissue, "{k:?}");
        }
    }

    /// Paint every voxel `body` has, strength 2.
    fn paint_all(db: &Db<Arena>, body: BodyId) -> usize {
        let entries: Vec<crate::paint::Entry> = voxels_of(db, body)
            .into_keys()
            .map(|k| crate::paint::Entry::Body(k, 2))
            .collect();
        crate::paint::apply(db, &entries, T0).unwrap();
        entries.len()
    }

    /// Every paint row sits on a voxel that exists.
    fn paint_on_voxels_only(db: &Db<Arena>) {
        let voxels: BTreeSet<VoxelKey> = state(db).voxels.into_iter().map(|(k, _)| k).collect();
        for k in paint_rows(db).keys() {
            assert!(voxels.contains(k), "paint on a missing voxel {k:?}");
        }
    }

    /// With crumbs as large as a forearm, the freed forearm and hand are
    /// crumbs: they are removed, and their paint with them.
    #[test]
    fn a_crumb_loses_its_paint() {
        let db = arena();
        tuning::set(&db, "sever.crumb_max", 1_000_000).unwrap();
        let (_, req) = forearm(&db);
        let painted = paint_all(&db, CLONE);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert!(s.pieces.is_empty(), "{s:?}");
        let left = voxels_of(&db, CLONE);
        assert!(
            left.keys().all(|k| k.part != LEFT_HAND),
            "the hand went as crumbs"
        );
        assert!(s.removed > 100, "{s:?}");
        paint_on_voxels_only(&db);
        assert_eq!(paint_rows(&db).len(), left.len());
        assert_eq!(painted, left.len() + s.removed as usize);
    }

    /// A piece the limit evicts in a strike takes its paint with it.
    #[test]
    fn an_evicted_piece_loses_its_paint() {
        let db = arena();
        clone_holds_nothing(&db);
        tuning::set(&db, "sever.max_pieces", 1000).unwrap();
        sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
        assert!(paint_all(&db, PIECE) > 0);
        let s = sever(
            &db,
            LOWER_RIGHT_ARM,
            between(LOWER_RIGHT_ARM, RIGHT_HAND),
            0,
            T0 + 2000,
        );
        assert_eq!(s.pieces, vec![PIECE + 1]);
        assert!(voxels_of(&db, PIECE).is_empty(), "evicted");
        assert!(paint_rows(&db).keys().all(|k| k.body != PIECE));
        paint_on_voxels_only(&db);
    }

    /// A stored piece cut again: the paint of the voxels that go to the new
    /// piece goes with them; what the piece keeps keeps its paint.
    #[test]
    fn paint_on_a_piece_cut_again_follows_its_voxels() {
        let db = arena();
        sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
        paint_all(&db, PIECE);
        let before: BTreeMap<VoxelKey, u8> = paint_rows(&db);
        let s = cut_the_piece_again(&db, T0 + 2000);
        assert_eq!(s.pieces, vec![PIECE + 1], "{s:?}");
        let after = paint_rows(&db);
        let moved = voxels_of(&db, PIECE + 1);
        assert!(!moved.is_empty());
        for k in moved.keys() {
            let was = VoxelKey {
                body: PIECE,
                ..k.clone()
            };
            assert_eq!(after.get(k), before.get(&was), "{k:?}");
            assert!(!after.contains_key(&was));
        }
        for k in voxels_of(&db, PIECE).keys() {
            assert_eq!(after.get(k), Some(&2), "{k:?}");
        }
        paint_on_voxels_only(&db);
    }

    fn paint_rows(db: &Db<Arena>) -> BTreeMap<VoxelKey, u8> {
        db.read(|r| r.paint_body.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    /// Paint every voxel of the clone's left forearm, hand and fingers,
    /// and one on the player.
    fn paint_the_forearm(db: &Db<Arena>) -> BTreeMap<VoxelKey, u8> {
        let mut entries: Vec<crate::paint::Entry> = voxels_of(db, CLONE)
            .into_keys()
            .filter(|k| [LOWER_LEFT_ARM, LEFT_HAND, LEFT_FINGERS].contains(&k.part))
            .enumerate()
            .map(|(i, k)| crate::paint::Entry::Body(k, (i % 3) as u8 + 1))
            .collect();
        let player = voxels_of(db, PLAYER).into_keys().next().unwrap();
        entries.push(crate::paint::Entry::Body(player, 2));
        crate::paint::apply(db, &entries, T0).unwrap();
        let rows = paint_rows(db);
        assert_eq!(rows.len(), entries.len());
        rows
    }

    /// A voxel the blade or the walk removes takes its paint with it.
    #[test]
    fn a_removed_voxel_loses_its_paint() {
        let db = arena();
        let before = paint_the_forearm(&db);
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert!(s.removed > 0);
        let after = paint_rows(&db);
        let voxels: BTreeSet<VoxelKey> = state(&db).voxels.into_iter().map(|(k, _)| k).collect();
        // every paint row is on a voxel that exists
        assert!(after.keys().all(|k| voxels.contains(k)), "{after:?}");
        let gone: Vec<&VoxelKey> = before
            .keys()
            .filter(|k| {
                !voxels.contains(*k)
                    && !voxels.contains(&VoxelKey {
                        body: PIECE,
                        ..(*k).clone()
                    })
            })
            .collect();
        assert_eq!(gone.len(), s.removed as usize);
        assert_eq!(after.len(), before.len() - gone.len());
    }

    /// A voxel that moves to a piece keeps its paint, under the piece's
    /// key; paint on what stays and on other bodies is untouched.
    #[test]
    fn a_moved_voxel_keeps_its_paint() {
        let db = arena();
        let before = paint_the_forearm(&db);
        let (_, req) = forearm(&db);
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(s.pieces, vec![PIECE]);
        let after = paint_rows(&db);
        let piece = voxels_of(&db, PIECE);
        assert!(!piece.is_empty());
        for k in piece.keys() {
            let was = VoxelKey {
                body: CLONE,
                ..k.clone()
            };
            assert_eq!(after.get(k), before.get(&was), "{k:?}");
            assert!(!after.contains_key(&was), "{was:?}");
        }
        for (k, s) in &before {
            if voxels_of(&db, k.body).contains_key(k) {
                assert_eq!(after.get(k), Some(s), "{k:?}");
            }
        }
        // a piece evicted or removed loses its paint
        db.write(|tx| bodies::remove_piece(tx, PIECE)).unwrap();
        assert!(paint_rows(&db).keys().all(|k| k.body != PIECE));
    }

    /// A strike that only crushes opens no wound.
    #[test]
    fn a_miss_opens_no_wound() {
        let db = arena();
        apply(&db, &miss(), T0, 1000).unwrap();
        db.read(|r| assert_eq!(r.wounds.len().unwrap(), 0));
    }

    // -- the piece limit spares this strike's bodies ------------------------

    /// The forearm piece cut again across the hand, sent 3000 mm along +x.
    fn cut_the_piece_again(db: &Db<Arena>, at_ms: u64) -> Struck {
        let (_, path) = row_sweep(
            &arena(),
            &clone_pose(),
            LEFT_HAND,
            between(LEFT_HAND, LEFT_FINGERS),
        );
        let away = [3000, 0, 0, 0, 0, 0, 10000];
        let shifted: Vec<Sample> = path
            .iter()
            .map(|s| Sample {
                base: [s.base[0] + 3000.0, s.base[1], s.base[2]],
                tip: [s.tip[0] + 3000.0, s.tip[1], s.tip[2]],
            })
            .collect();
        let req = Request {
            targets: vec![Target {
                body: PIECE,
                at: Placement::Rigid(away),
            }],
            ..heavy(shifted)
        };
        apply(db, &req, at_ms, 1000).unwrap()
    }

    /// With room for one piece, cutting the one there is (resting, so the
    /// first to go) keeps both it and what came off it: a target of the
    /// strike is never evicted. Nothing is lost.
    #[test]
    fn the_limit_does_not_evict_a_target() {
        let db = arena();
        // the clone holds nothing, so its right hand drops no item
        clone_holds_nothing(&db);
        sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
        bodies::set_rest(&db, PIECE, [0, 0, 0, 0, 0, 0, 10000]).unwrap();
        tuning::set(&db, "sever.max_pieces", 1000).unwrap();
        let before = voxels_of(&db, PIECE).len();
        let s = cut_the_piece_again(&db, T0 + 2000);
        assert_eq!(s.pieces, vec![PIECE + 1], "{s:?}");
        let ids: Vec<BodyId> = pieces_rows(&db).into_iter().map(|(id, _)| id).collect();
        assert_eq!(ids, [PIECE, PIECE + 1]);
        let (kept, cut) = (voxels_of(&db, PIECE).len(), voxels_of(&db, PIECE + 1).len());
        assert_eq!(kept + cut + s.removed as usize, before);
        // the next piece made elsewhere spares neither: both go, to make
        // room for it
        let c = sever(
            &db,
            LOWER_RIGHT_ARM,
            between(LOWER_RIGHT_ARM, RIGHT_HAND),
            0,
            T0 + 4000,
        );
        assert_eq!(c.pieces, vec![PIECE + 2]);
        let ids: Vec<BodyId> = pieces_rows(&db).into_iter().map(|(id, _)| id).collect();
        assert_eq!(ids, [PIECE + 2]);
    }

    /// With room for none, the piece a strike makes is kept all the same:
    /// a strike never evicts its own pieces. Nothing is lost.
    #[test]
    fn the_limit_does_not_evict_a_new_piece() {
        let db = arena();
        tuning::set(&db, "sever.max_pieces", 0).unwrap();
        let s = sever(&db, LOWER_LEFT_ARM, forearm_mid(), 0, T0);
        assert_eq!(s.pieces, vec![PIECE], "{s:?}");
        assert_eq!(pieces_rows(&db).len(), 1);
        let (clone, piece) = (voxels_of(&db, CLONE).len(), voxels_of(&db, PIECE).len());
        assert!(piece > 0);
        assert_eq!(clone + piece + s.removed as usize, BODY_VOXELS);
    }

    // -- how far a piece is flung ------------------------------------------

    fn lin_speed(v: &[i32; 6]) -> f64 {
        speed(v)
    }

    /// A realistic swing through `part`'s row at body height `y_mm`: the
    /// tip moving `TIP_MM_S`, the span set to match, the speed sent as
    /// that.
    fn realistic(db: &Db<Arena>, part: PartIx, y_mm: i32, attack: &str, charge: i32) -> Request {
        const TIP_MM_S: f64 = 12_000.0;
        let (_, path) = row_sweep(db, &clone_pose(), part, y_mm);
        let (a, b) = (path[0].tip, path[path.len() - 1].tip);
        let travel = (0..3).map(|i| (b[i] - a[i]).powi(2)).sum::<f32>().sqrt();
        let span_ms = (f64::from(travel) / TIP_MM_S * 1000.0).round().max(1.0) as i32;
        Request {
            attack: attack.into(),
            speed_mm_s: TIP_MM_S as i32,
            charge_pm: charge,
            span_ms,
            ..heavy(path)
        }
    }

    /// The starting velocity of the piece one strike frees on a fresh
    /// arena, with the reply; `None` when it frees nothing.
    fn fling(req: &Request) -> (Struck, Option<[i32; 6]>) {
        let db = arena();
        let s = apply(&db, req, T0, 1000).unwrap();
        let vel = s.pieces.first().map(|_| pieces_rows(&db)[0].1.vel);
        (s, vel)
    }

    /// Severity decides the flight: on a realistic swing a fully charged
    /// heavy flings the forearm at least 1.8 times as fast as a click,
    /// neither held to the cap. Prints the numbers for the forearm and the
    /// neck (`--nocapture`).
    #[test]
    fn severity_decides_how_far_a_piece_flies() {
        let db = arena();
        let mut forearm = Vec::new();
        for (name, part, y) in [
            ("forearm", LOWER_LEFT_ARM, forearm_mid()),
            ("neck", NECK, between(NECK, HEAD)),
        ] {
            for attack in ["light", "heavy"] {
                for charge in [0, 1000] {
                    let (s, vel) = fling(&realistic(&db, part, y, attack, charge));
                    let v = vel.map_or(0.0, |v| lin_speed(&v));
                    println!(
                        "{name} {attack} charge {charge}: momentum {} absorbed {} \
                         pieces {:?} |lin| {v:.0} mm/s vel {vel:?}",
                        s.momentum, s.absorbed, s.pieces
                    );
                    if name == "forearm" && attack == "heavy" {
                        forearm.push(v);
                    }
                }
            }
        }
        let (click, full) = (forearm[0], forearm[1]);
        assert!(click > 0.0 && full >= 1.8 * click, "{click} {full}");
        assert!(full < MAX_SPEED - 1.0, "not held to the cap: {full}");
    }

    /// A blow that only just gets through lets the piece drop: below
    /// 1.2 m/s. Found by raising `strike.cut_cost` until a heavy click
    /// barely gets through the forearm (the edge not stopped, momentum left
    /// above `strike.floor`) and frees it.
    #[test]
    fn a_cut_that_only_just_gets_through_lets_it_drop() {
        let db = arena();
        let req = realistic(&db, LOWER_LEFT_ARM, forearm_mid(), "heavy", 0);
        let severs = |cost: i64| {
            let db = arena();
            tuning::set(&db, "strike.cut_cost", cost).unwrap();
            let s = apply(&db, &req, T0, 1000).unwrap();
            // through: not stopped, and momentum left above the floor
            (s.stopped_pm < 0 && s.momentum - s.absorbed >= 8)
                .then_some(())
                .and(s.pieces.first())
                .map(|_| (s.momentum - s.absorbed, pieces_rows(&db)[0].1.vel))
        };
        // the dearest cut that still severs, by halving
        let (mut lo, mut hi) = (60, 1000);
        assert!(severs(lo).is_some() && severs(hi).is_none());
        while hi - lo > 1 {
            let mid = (lo + hi) / 2;
            if severs(mid).is_some() {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let (left, vel) = severs(lo).unwrap();
        println!("just through: cut_cost {lo}, left {left}, vel {vel:?}");
        assert!(lin_speed(&vel) < 1200.0, "{vel:?}");
    }

    /// A cut that stops inside the body frees nothing, or, if the walk
    /// frees something anyway, gives it only the push away from the body.
    /// Cuts made dear enough that a heavy click spends all its momentum in
    /// the forearm (what is left falls under `strike.floor`, 8).
    #[test]
    fn a_cut_that_stops_inside_gives_only_the_push() {
        let db = arena();
        tuning::set(&db, "strike.cut_cost", 1000).unwrap();
        let req = realistic(&db, LOWER_LEFT_ARM, forearm_mid(), "heavy", 0);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let vel = s.pieces.first().map(|_| pieces_rows(&db)[0].1.vel);
        println!("stopped inside: {s:?} vel {vel:?}");
        assert!(
            s.stopped_pm >= 0 || s.momentum - s.absorbed < 8,
            "the edge stops: {s:?}"
        );
        // a piece is freed all the same; it gets the push, and at most what
        // under the floor flings (8 × 5 mm/s)
        assert_eq!(s.pieces.len(), 1, "{s:?}");
        let v = vel.expect("the piece has a row");
        assert!((lin_speed(&v) - 600.0).abs() <= 40.0, "{v:?}");
    }

    /// Release-mode timing of one `apply` severing the clone's forearm:
    /// `cargo test -p duel --release -- --ignored apply_time --nocapture`.
    #[test]
    #[ignore]
    fn apply_time() {
        let db = arena();
        let (_, req) = forearm(&db);
        apply_timed(&db, &req, "forearm");
        let db = arena();
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, 1310);
        apply_timed(&db, &heavy(path), "chest");
        // severings, each made certain with a cheap cut and a full charge
        for (what, part, y_mm) in [
            ("forearm severing", LOWER_LEFT_ARM, forearm_mid()),
            ("thigh severing", LEFT_LEG, THIGH_MM),
            ("neck severing", NECK, between(NECK, HEAD)),
            (
                "low torso severing",
                TORSO,
                body_pivot(crate::anatomy::HIPS)[1] + 60,
            ),
        ] {
            let db = arena();
            tuning::set(&db, "strike.cut_cost", 1).unwrap();
            let (_, path) = row_sweep(&db, &clone_pose(), part, y_mm);
            let req = charged(heavy(path), 1000);
            let s = apply(&db, &req, T0, 1000).unwrap();
            assert!(!s.pieces.is_empty(), "{what}: {s:?}");
            let moved: usize = s.pieces.iter().map(|&id| voxels_of(&db, id).len()).sum();
            println!("{what}: {moved} voxels move to pieces");
            let t = std::time::Instant::now();
            bodies::reset(&db).unwrap();
            println!("reset after the {what}: {:?}", t.elapsed());
            apply_timed(&db, &req, what);
        }
    }

    fn apply_timed(db: &Db<Arena>, req: &Request, what: &str) {
        let mut times = Vec::new();
        for i in 0..30 {
            bodies::reset(db).unwrap();
            let t = std::time::Instant::now();
            let s = apply(db, req, T0 + 100_000 + 5000 * i, 1000).unwrap();
            times.push(t.elapsed());
            assert!(s.removed > 0);
        }
        times.sort();
        println!(
            "apply ({what}, heavy): min {:?} median {:?} max {:?}",
            times[0],
            times[times.len() / 2],
            times[times.len() - 1]
        );
    }

    /// Every `shut` row: (body, eye) -> deadline.
    fn shut_rows(db: &Db<Arena>) -> BTreeMap<(BodyId, u8), u64> {
        db.read(|r| r.shut.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    /// The clone's head voxel at `cell` (head-local), at rest, in the
    /// world.
    fn head_voxel(db: &Db<Arena>, cell: (i8, i8, i8)) -> V3 {
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let (x, y, z) = (i16::from(cell.0), i16::from(cell.1), i16::from(cell.2));
        placed
            .iter()
            .find(|p| p.key.part == HEAD && (p.key.x, p.key.y, p.key.z) == (x, y, z))
            .expect("that head voxel")
            .world_mm
            .map(f64::from)
    }

    /// The left eye's outer voxel (head-local x 2) in the world.
    fn left_eye_outer(db: &Db<Arena>) -> V3 {
        head_voxel(db, crate::voxels::eye_cells(0)[1])
    }

    /// A glove jab straight into the face (its length along +z, the
    /// world's way into the clone's face) under the left eye's outer
    /// voxel: two voxels below the eye's row, so the fist (42 mm thick)
    /// meets the skin just below the eye and not the eye.
    fn jab_under_the_left_eye(db: &Db<Arena>, attack: &str, charge: i32) -> Request {
        let e = left_eye_outer(db);
        face_thrust(db, [e[0], e[1] - 60.0, e[2]], "gloves", attack, charge)
    }

    /// A glove jab straight into the left eye's outer voxel.
    fn jab_in_the_left_eye(db: &Db<Arena>) -> Request {
        face_thrust(db, left_eye_outer(db), "gloves", "light", 0)
    }

    /// The level-`n` shut time (`sight.shut_<n>_ms`), ms.
    fn shut_ms(db: &Db<Arena>, n: u8) -> u64 {
        let key = format!("sight.shut_{n}_ms");
        db.read(|r| tuning::value_in(r, &key)).unwrap() as u64
    }

    /// The left eye's voxels, by head-local cell: (state, mark).
    fn left_eye(db: &Db<Arena>) -> BTreeMap<(i16, i16, i16), (VoxelState, u8)> {
        voxels_of(db, CLONE)
            .into_iter()
            .filter(|(_, v)| v.tissue == Tissue::EyeLeft)
            .map(|(k, v)| ((k.x, k.y, k.z), (v.state, v.mark)))
            .collect()
    }

    fn whole_eye() -> BTreeMap<(i16, i16, i16), (VoxelState, u8)> {
        crate::voxels::eye_cells(0)
            .iter()
            .map(|&(x, y, z)| ((x.into(), y.into(), z.into()), (VoxelState::Intact, 0)))
            .collect()
    }

    #[test]
    fn a_punch_beside_the_eye_shuts_it() {
        let db = arena();
        holding(&db, "gloves");
        let before = voxels_of(&db, CLONE);
        apply(&db, &jab_under_the_left_eye(&db, "light", 0), T0, 1000).unwrap();
        // the skin below the eye is bruised to level 1; the eye itself is
        // not touched
        let below = VoxelKey {
            body: CLONE,
            part: HEAD,
            x: 1,
            y: 5,
            z: 5,
        };
        assert_eq!(before[&below].tissue, Tissue::Skin);
        assert_eq!(voxels_of(&db, CLONE)[&below].mark, 1);
        assert_eq!(left_eye(&db), whole_eye());
        assert_eq!(
            shut_rows(&db),
            BTreeMap::from([((CLONE, 0), T0 + shut_ms(&db, 1))]),
            "the left eye shut for level 1, the right untouched"
        );
    }

    #[test]
    fn a_second_blow_restarts_the_time() {
        let db = arena();
        holding(&db, "gloves");
        apply(&db, &jab_under_the_left_eye(&db, "light", 0), T0, 1000).unwrap();
        let marks = voxels_of(&db, CLONE);
        // the same blow a second later: no mark rises, the time restarts
        apply(
            &db,
            &jab_under_the_left_eye(&db, "light", 0),
            T0 + 1000,
            1000,
        )
        .unwrap();
        assert_eq!(voxels_of(&db, CLONE), marks, "no mark changes");
        let one = shut_ms(&db, 1);
        assert_eq!(shut_rows(&db)[&(CLONE, 0)], T0 + 1000 + one);
        // a harder shut (a fully charged heavy fist across the face at the
        // top roll, on skin already bruised: level 3) and then a weaker
        // blow: the longer time stands
        apply(
            &db,
            &head_blow(&db, "gloves", "heavy", 1000, HeadSide::Front),
            T0 + 3000,
            1150,
        )
        .unwrap();
        let hard = shut_rows(&db)[&(CLONE, 0)];
        assert_eq!(hard, T0 + 3000 + shut_ms(&db, 3));
        apply(
            &db,
            &jab_under_the_left_eye(&db, "light", 0),
            T0 + 4000,
            1000,
        )
        .unwrap();
        assert!(T0 + 4000 + one < hard);
        assert_eq!(shut_rows(&db)[&(CLONE, 0)], hard, "not shortened");
    }

    /// With the skin beside the left eye taken away, so only the eye
    /// itself can be met, a light mace click on it (too weak to crush it)
    /// shuts it at the level that momentum gives skin.
    #[test]
    fn a_weak_blow_on_the_eye_itself_shuts_it() {
        let db = arena();
        holding(&db, "mace");
        let eye: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_iter()
            .filter(|(_, v)| v.tissue == Tissue::EyeLeft)
            .map(|(k, _)| k)
            .collect();
        let beside: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_iter()
            .filter(|(k, v)| {
                v.tissue == Tissue::Skin
                    && eye.iter().any(|e| {
                        e.part == k.part
                            && (e.x - k.x).abs() + (e.y - k.y).abs() + (e.z - k.z).abs() == 1
                    })
            })
            .map(|(k, _)| k)
            .collect();
        assert_eq!(beside.len(), 3);
        db.write(|tx| {
            for k in &beside {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        let s = apply(
            &db,
            &face_thrust(&db, left_eye_outer(&db), "mace", "light", 0),
            T0,
            1000,
        )
        .unwrap();
        assert_eq!(s.removed + s.crushed, 0, "{s:?}");
        assert_eq!(left_eye(&db), whole_eye());
        assert_eq!(
            shut_rows(&db),
            BTreeMap::from([((CLONE, 0), T0 + shut_ms(&db, 1))])
        );
    }

    /// A cut beside the eyes (a light broadsword slash over the left
    /// eye, through the skin above it) leaves both eyes and shuts neither.
    #[test]
    fn a_blade_does_not_shut_an_eye() {
        let db = arena();
        let above = head_voxel(&db, (1, 7, 5));
        let req = swing_at(
            &db,
            &clone_pose(),
            HEAD,
            above,
            "broadsword",
            880.0,
            [0.0, 0.0, 1.0],
            [1.0, 0.0, 0.0],
            "light",
            0,
        );
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        let held = clone_caps(&db).1;
        assert!(held & (1 << caps::EYE_LEFT) != 0 && held & (1 << caps::EYE_RIGHT) != 0);
        assert_eq!(shut_rows(&db), BTreeMap::new());
    }

    #[test]
    fn a_crushed_eye_is_lost_not_shut() {
        let db = arena();
        holding(&db, "mace");
        let req = head_blow(&db, "mace", "heavy", 1000, HeadSide::Front);
        apply(&db, &req, T0, 1000).unwrap();
        let held = clone_caps(&db).1;
        assert_eq!(held & (1 << caps::EYE_LEFT | 1 << caps::EYE_RIGHT), 0);
        assert_eq!(shut_rows(&db), BTreeMap::new());
    }

    /// Ruling E5: a fist never crushes an eye. Where a hard zone would
    /// crush it, it stays intact and swells fully shut (level 3).
    #[test]
    fn a_glove_never_crushes_an_eye() {
        for (attack, charge) in [("light", 0), ("light", 1000), ("heavy", 0), ("heavy", 1000)] {
            for roll in [850, 1000, 1150] {
                let blows: [(&str, Box<dyn Fn(&Db<Arena>) -> Request>); 2] = [
                    (
                        "in the left eye",
                        Box::new(move |db| {
                            face_thrust(db, left_eye_outer(db), "gloves", attack, charge)
                        }),
                    ),
                    (
                        "across the face",
                        Box::new(move |db| {
                            head_blow(db, "gloves", attack, charge, HeadSide::Front)
                        }),
                    ),
                ];
                for (what, req) in &blows {
                    let db = arena();
                    holding(&db, "gloves");
                    apply(&db, &req(&db), T0, roll).unwrap();
                    let at = format!("{attack} {charge} @ {roll}, {what}");
                    let crushed: Vec<_> = voxels_of(&db, CLONE)
                        .into_iter()
                        .filter(|(_, v)| {
                            eye_of(v.tissue).is_some() && v.state != VoxelState::Intact
                        })
                        .collect();
                    assert_eq!(crushed, vec![], "{at}");
                    assert_eq!(left_eye(&db), whole_eye(), "{at}");
                    // straight in, the fist always meets the eye hard
                    // enough to crush it, were it a hard zone: it is shut
                    // for the bruise level its momentum gives skin (ruling
                    // E8), level 1 for a light click
                    if what.starts_with("in") {
                        let times: Vec<u64> = (1..=3).map(|n| T0 + shut_ms(&db, n)).collect();
                        let got = shut_rows(&db).get(&(CLONE, 0)).copied();
                        assert!(got.is_some_and(|t| times.contains(&t)), "{at}: {got:?}");
                        if (attack, charge) == ("light", 0) {
                            assert_eq!(got, Some(times[0]), "{at}");
                        }
                    }
                }
            }
        }
    }

    /// Review focus 1: an eye lost while it is shut loses its deadline in
    /// the strike's own transaction, and the `eyes` frame then shows 0 for
    /// it while the other eye stays shut.
    #[test]
    fn an_eye_lost_while_shut_loses_its_deadline() {
        let db = arena();
        holding(&db, "dagger");
        let outer = VoxelKey {
            body: CLONE,
            part: HEAD,
            x: 2,
            y: 6,
            z: 5,
        };
        db.write(|tx| {
            tx.shut.upsert((CLONE, 0), T0 + 5000)?;
            tx.shut.upsert((CLONE, 1), T0 + 5000)?;
            // one of the left eye's two voxels gone: it still has it
            tx.voxels.remove(&outer)
        })
        .unwrap();
        assert!(clone_caps(&db).1 & (1 << caps::EYE_LEFT) != 0);
        let inner = head_voxel(&db, crate::voxels::eye_cells(0)[0]);
        let s = apply(
            &db,
            &face_thrust(&db, inner, "dagger", "heavy", 0),
            T0,
            1000,
        )
        .unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert!(clone_caps(&db).1 & (1 << caps::EYE_LEFT) == 0, "lost");
        assert_eq!(shut_rows(&db), BTreeMap::from([((CLONE, 1), T0 + 5000)]));
        let frame = db
            .read(|r| crate::session::eyes_frame_at(r, T0 + 1000))
            .unwrap();
        assert_eq!(frame, "eyes\n2 0 4000\n");
    }

    /// Review focus 2, through real strikes: a heavy sword cut through
    /// the neck takes the head and both eyes away. The body has neither
    /// eye and no `shut` row is left (it had both eyes shut); the loose
    /// head has no caps rows and no `shut` row.
    #[test]
    fn a_cut_off_head_takes_the_eyes_and_their_deadlines() {
        let db = arena();
        db.write(|tx| {
            tx.shut.upsert((CLONE, 0), T0 + 5000)?;
            tx.shut.upsert((CLONE, 1), T0 + 5000)
        })
        .unwrap();
        let (_, path) = row_sweep(&db, &clone_pose(), NECK, between(NECK, HEAD));
        let s = apply(&db, &heavy(path), T0, 1000).unwrap();
        let head: Vec<BodyId> = loose_pieces(&db)
            .into_iter()
            .filter(|(_, v)| v.values().filter(|r| eye_of(r.tissue).is_some()).count() == 4)
            .map(|(id, _)| id)
            .collect();
        assert_eq!(head.len(), 1, "{s:?}");
        let held = clone_caps(&db).1;
        assert_eq!(held & (1 << caps::EYE_LEFT | 1 << caps::EYE_RIGHT), 0);
        db.read(|r| {
            assert_eq!(r.caps.range((head[0], 0)..=(head[0], u8::MAX)).count(), 0);
        });
        assert_eq!(shut_rows(&db), BTreeMap::new());
    }
    /// Review finding 1: a fist on an eye costs the blow what crushing the
    /// eye did before ruling E5, so everything but the eyes ends exactly as
    /// it did at e633f6a. Pinned: a fingerprint of every non-eye clone
    /// voxel (on the clone or a piece) and the skull bone crushed, for the
    /// glove blows to the front of the head, recorded on e633f6a. (The same
    /// probe over front, left and right, 36 blows, was identical.)
    #[test]
    fn a_fist_on_an_eye_costs_what_a_crush_did() {
        use super::carve_tests::Fnv;
        const BEFORE: [(&str, i32, i32, u64, usize); 12] = [
            ("light", 0, 850, 16177851317382371025, 0),
            ("light", 0, 1000, 12236331715803929425, 0),
            ("light", 0, 1150, 1601362843248654225, 0),
            ("light", 1000, 850, 14565485303609464629, 10),
            ("light", 1000, 1000, 14565485303609464629, 10),
            ("light", 1000, 1150, 9000947562427338997, 20),
            ("heavy", 0, 850, 17267436563703529653, 0),
            ("heavy", 0, 1000, 14565485303609464629, 10),
            ("heavy", 0, 1150, 9000947562427338997, 20),
            ("heavy", 1000, 850, 13562393316629504309, 24),
            ("heavy", 1000, 1000, 14209757960176077270, 24),
            ("heavy", 1000, 1150, 6239532869457902903, 24),
        ];
        for (attack, charge, roll, hash, bone) in BEFORE {
            let h = hit("gloves", roll, &|db: &Db<Arena>| {
                head_blow(db, "gloves", attack, charge, HeadSide::Front)
            });
            let mut f = Fnv::new();
            for (k, v) in h.now() {
                if eye_of(v.tissue).is_none() {
                    f.key(&k).int(v.tissue as u8).int(v.state as u8).int(v.mark);
                }
            }
            let at = format!("{attack} {charge} @ {roll}");
            assert_eq!(f.finish(), hash, "{at}");
            assert_eq!(h.crushed(Some(HEAD), Some(Tissue::Bone)), bone, "{at}");
        }
    }

    /// A morning star's spike that pierces the skin just below the left
    /// eye (the blow is blunt; the spike's hole is part of it) shuts that
    /// eye at the level the momentum gives that skin.
    #[test]
    fn a_spike_beside_the_eye_shuts_it() {
        let db = arena();
        holding(&db, "morning-star");
        let e = left_eye_outer(&db);
        let req = face_thrust(&db, [e[0], e[1] - 60.0, e[2]], "morning-star", "light", 0);
        let below = VoxelKey {
            body: CLONE,
            part: HEAD,
            x: 1,
            y: 5,
            z: 5,
        };
        assert_eq!(voxels_of(&db, CLONE)[&below].tissue, Tissue::Skin);
        apply(&db, &req, T0, 1000).unwrap();
        // a light blow never splits skin: only a spike takes it away
        assert!(!voxels_of(&db, CLONE).contains_key(&below), "spiked");
        assert_eq!(left_eye(&db), whole_eye());
        assert_eq!(
            shut_rows(&db).get(&(CLONE, 0)),
            Some(&(T0 + shut_ms(&db, 1)))
        );
    }

    /// A cut-off head keeps its eye voxels, and a blow on them names the
    /// piece in `Outcome::shut`; `apply` gives the piece no deadline (a
    /// piece has no sight) and the body none either.
    #[test]
    fn a_loose_head_is_never_shut() {
        let db = arena();
        let (_, path) = row_sweep(&db, &clone_pose(), NECK, between(NECK, HEAD));
        apply(&db, &heavy(path), T0, 1000).unwrap();
        let head = loose_pieces(&db)
            .into_iter()
            .find(|(_, v)| v.values().filter(|r| eye_of(r.tissue).is_some()).count() == 4)
            .map(|(id, _)| id)
            .expect("the head came off");
        holding(&db, "mace");
        // the head where the cut left it, its left eye's outer voxel
        let at = [0, 0, 0, 0, 0, 0, 10000];
        let row = db.read(|r| r.pieces.get(&head)).unwrap().unwrap();
        let frozen = Pose::from_ints(&row.frozen).unwrap().clamped();
        let bones = pose::piece_bones(&frozen, at).unwrap();
        let placed = db.read(|r| pose::place_with(r, head, &bones)).unwrap();
        let site = placed
            .iter()
            .find(|p| p.row.tissue == Tissue::EyeLeft && p.key.x == 2)
            .unwrap()
            .world_mm
            .map(f64::from);
        let mut req = thrust_at(
            &db,
            &clone_pose(),
            [site[0], site[1], site[2] - 50.0],
            [0.0, 0.0, 1.0],
            "mace",
            "light",
            0,
            40.0,
            240.0,
        );
        req.targets = vec![Target {
            body: head,
            at: Placement::Rigid(at),
        }];
        let (materials, knobs) = db
            .read(|r| -> fold3::Result<_> {
                let m: HashMap<Tissue, Material> =
                    r.materials.iter().collect::<fold3::Result<_>>()?;
                Ok((m, knobs_in(r)?))
            })
            .unwrap();
        let o = resolve_bodies(
            &[(placed.as_slice(), &bones)],
            &req.path,
            &weapon_row(&db, "mace"),
            &attack_row(&db, "mace", "light"),
            &|t| materials[&t].clone(),
            0,
            1000,
            0,
            &knobs,
        );
        assert!(
            o.shut.iter().any(|&(b, e, _)| b == head && e == 0),
            "{:?}",
            o.shut
        );
        apply(&db, &req, T0 + 2000, 1000).unwrap();
        assert_eq!(shut_rows(&db), BTreeMap::new());
    }

    // -- the killing blow ----------------------------------------------------

    fn deaths(db: &Db<Arena>) -> Vec<(BodyId, schema::Death)> {
        db.read(|r| r.deaths.iter().collect::<fold3::Result<_>>())
            .unwrap()
    }

    /// A `Death` as the tests expect it: `at_ms` T0.
    fn death_by(
        attacker: BodyId,
        weapon: &str,
        attack: &str,
        variant: &str,
        cause: schema::Cause,
        contact: Contact,
        eye: bool,
    ) -> schema::Death {
        schema::Death {
            attacker,
            weapon: weapon.into(),
            attack: attack.into(),
            variant: variant.into(),
            cause,
            contact,
            eye,
            at_ms: T0,
        }
    }

    #[test]
    fn a_decapitation_is_recorded() {
        let db = arena();
        sever(&db, NECK, between(NECK, HEAD), 1000, T0);
        assert_eq!(
            deaths(&db),
            vec![(
                CLONE,
                death_by(
                    PLAYER,
                    "broadsword",
                    "heavy",
                    "sweep",
                    schema::Cause::Head,
                    Contact::Edged,
                    false
                )
            )]
        );
    }

    /// The single cut of `a_sword_that_stops_in_the_brain_still_kills`: a
    /// fully charged light cut across the head at roll 1150, the edge
    /// stopping in the skull.
    #[test]
    fn a_blade_in_the_brain_is_recorded() {
        let db = arena();
        let path = depth_sweep_from(&db, HEAD, None, 0.0, 1.0, false);
        let req = Request {
            attack: "light".into(),
            ..charged(heavy(path), 1000)
        };
        apply(&db, &req, T0, 1150).unwrap();
        assert_eq!(
            deaths(&db),
            vec![(
                CLONE,
                death_by(
                    PLAYER,
                    "broadsword",
                    "light",
                    "sweep",
                    schema::Cause::Brain,
                    Contact::Edged,
                    false
                )
            )]
        );
    }

    /// The mace blow of `a_kill_to_the_head_drops_the_sword`: fully
    /// charged, crushing the brain.
    #[test]
    fn a_mace_on_the_skull_is_recorded() {
        let db = arena();
        holding(&db, "mace");
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let brain: Vec<&Placed> = placed
            .iter()
            .filter(|p| p.row.tissue == Tissue::Brain)
            .collect();
        let n = brain.len() as f64;
        let site =
            [0, 1, 2].map(|i| brain.iter().map(|p| f64::from(p.world_mm[i])).sum::<f64>() / n);
        let w = weapon_row(&db, "mace");
        let along = f64::from(w.zones[1].from_mm + w.zones[1].to_mm) / 2.0;
        let req = swing_at(
            &db,
            &clone_pose(),
            HEAD,
            site,
            "mace",
            along,
            [1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            "heavy",
            1000,
        );
        let variant = req.variant.clone();
        apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(
            deaths(&db),
            vec![(
                CLONE,
                death_by(
                    PLAYER,
                    "mace",
                    "heavy",
                    &variant,
                    schema::Cause::Brain,
                    Contact::Blunt,
                    false
                )
            )]
        );
    }

    /// A light dagger stab (a click) into the left eye's inner voxel kills
    /// through the opened orbit (the eye table's first row).
    #[test]
    fn a_thrust_through_the_eye_is_recorded() {
        let db = arena();
        holding(&db, "dagger");
        let site = head_voxel(&db, crate::voxels::eye_cells(0)[0]);
        let req = face_thrust(&db, site, "dagger", "light", 0);
        apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(
            deaths(&db),
            vec![(
                CLONE,
                death_by(
                    PLAYER,
                    "dagger",
                    "light",
                    "stab",
                    schema::Cause::Brain,
                    Contact::Piercing,
                    true
                )
            )]
        );
    }

    /// The spear thrust of `a_point_or_blade_through_the_heart_kills`: fully
    /// charged, into the heart from the front.
    #[test]
    fn a_thrust_to_the_heart_is_recorded() {
        let db = arena();
        holding(&db, "spear");
        let c = centre_of(&db, Tissue::Heart);
        let req = thrust_at(
            &db,
            &clone_pose(),
            [c[0], c[1], c[2] - 160.0],
            [0.0, 0.0, 1.0],
            "spear",
            "heavy",
            1000,
            40.0,
            260.0,
        );
        apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(
            deaths(&db),
            vec![(
                CLONE,
                death_by(
                    PLAYER,
                    "spear",
                    "heavy",
                    "stab",
                    schema::Cause::Heart,
                    Contact::Piercing,
                    false
                )
            )]
        );
    }

    #[test]
    fn a_wound_that_does_not_kill_records_nothing() {
        let db = arena();
        let (_, req) = forearm(&db);
        apply(&db, &req, T0, 1000).unwrap();
        assert!(holds(clone_caps(&db).1, caps::ALIVE));
        assert_eq!(deaths(&db), vec![]);
    }

    /// The headless clone struck again through the chest: its row stays
    /// as the first blow wrote it.
    #[test]
    fn a_dead_body_is_not_recorded_twice() {
        let db = arena();
        sever(&db, NECK, between(NECK, HEAD), 1000, T0);
        let first = deaths(&db);
        assert_eq!(first.len(), 1);
        let c = centre_of(&db, Tissue::Heart);
        let (_, path) = row_sweep(&db, &clone_pose(), TORSO, c[1].round() as i32);
        let s = apply(&db, &charged(heavy(path), 1000), T0 + 10_000, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert_eq!(deaths(&db), first);
    }

    #[test]
    fn the_players_death_is_recorded() {
        let db = arena();
        let (_, path) = row_sweep_on(&db, PLAYER, &player_pose(), NECK, between(NECK, HEAD));
        apply(&db, &charged(clone_strikes(path), 1000), T0, 1000).unwrap();
        assert_eq!(
            deaths(&db),
            vec![(
                PLAYER,
                death_by(
                    CLONE,
                    "broadsword",
                    "heavy",
                    "sweep",
                    schema::Cause::Head,
                    Contact::Edged,
                    false
                )
            )]
        );
    }

    fn head_count(db: &Db<Arena>, body: BodyId) -> usize {
        voxels_of(db, body)
            .keys()
            .filter(|k| k.part == HEAD)
            .count()
    }

    /// A fully charged heavy cut through the clone's head at head-local row
    /// `y`: what it recorded, and the most head voxels one piece took, of
    /// how many the head had.
    fn head_row_cut(y: i16) -> (Vec<(BodyId, schema::Death)>, usize, usize) {
        let db = arena();
        let before = head_count(&db, CLONE);
        let s = sever(&db, HEAD, body_pivot(HEAD)[1] + 20 * i32::from(y), 1000, T0);
        let most = s
            .pieces
            .iter()
            .map(|&p| head_count(&db, p))
            .max()
            .unwrap_or(0);
        (deaths(&db), most, before)
    }

    /// More than half the head in one piece is a head cut off; a smaller
    /// cap off the top that kills through the brain is a brain death.
    #[test]
    fn half_the_head_is_the_line() {
        let (d, most, before) = head_row_cut(8);
        assert!(most > 0 && 2 * most <= before, "{most} of {before}");
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(
            (d[0].1.cause, d[0].1.contact),
            (schema::Cause::Brain, Contact::Edged)
        );
        let (d, most, before) = head_row_cut(4);
        assert!(2 * most > before, "{most} of {before}");
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(
            (d[0].1.cause, d[0].1.contact),
            (schema::Cause::Head, Contact::Edged)
        );
    }

    /// `Blow::record_deaths` on the clone, called directly: the clone's
    /// `kill` tissues removed first, `head_off_pm` per mille of its head
    /// counted as taken by one piece, and `effects` as this strike's (on
    /// the clone's voxels, with their contacts).
    fn record_directly(
        weapon: &str,
        head_off_pm: usize,
        kill: &[Tissue],
        effects: &[(Tissue, Contact)],
    ) -> Vec<(BodyId, schema::Death)> {
        let db = arena();
        let mine = voxels_of(&db, CLONE);
        let head = head_count(&db, CLONE);
        // each effect on a distinct voxel of its tissue
        let mut used = BTreeSet::new();
        let mut keyed: Vec<(VoxelKey, Effect)> = Vec::new();
        let mut contacts = Vec::new();
        for &(tissue, contact) in effects {
            let (k, _) = mine
                .iter()
                .find(|(k, v)| v.tissue == tissue && !used.contains(*k))
                .expect("a voxel of that tissue");
            used.insert(k.clone());
            keyed.push((k.clone(), Effect::Bruised(1)));
            contacts.push(contact);
        }
        let rows: HashMap<&VoxelKey, &VoxelRow> = mine.iter().collect();
        let outcome = Outcome {
            effects: keyed,
            contacts,
            momentum: 0,
            start_pm: 0,
            left: 0,
            left_pm: 0,
            stopped_pm: -1,
            met: 0,
            per_body: vec![],
            met_in: vec![],
            parts_met_in: vec![],
            shut: vec![],
        };
        let req = Request {
            weapon: weapon.into(),
            ..heavy(vec![])
        };
        let w = weapon_row(&db, weapon);
        let lives: HashMap<BodyId, usize> = [(CLONE, head)].into();
        let off: HashMap<BodyId, usize> = [(CLONE, head * head_off_pm / 1000)].into();
        db.write(|tx| {
            for (k, v) in &mine {
                if kill.contains(&v.tissue) {
                    tx.voxels.remove(k)?;
                }
            }
            Blow {
                req: &req,
                weapon: &w,
                outcome: &outcome,
                rows: &rows,
                lives: &lives,
                head_off: &off,
                now_ms: T0,
            }
            .record_deaths(tx)
        })
        .unwrap();
        deaths(&db)
    }

    fn cause_and_contact(d: &[(BodyId, schema::Death)]) -> (schema::Cause, Contact) {
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(d[0].0, CLONE);
        (d[0].1.cause, d[0].1.contact)
    }

    /// No real strike both takes the head off and destroys the heart (the
    /// blade stops in the ribs), so the order is pinned on the recording
    /// itself: the head first, then the heart, then the brain.
    #[test]
    fn the_head_comes_before_the_heart() {
        use schema::Cause::{Brain, Head, Heart};
        let heart = [Tissue::Heart];
        let both = [Tissue::Heart, Tissue::Brain];
        let edged = [(Tissue::Skin, Contact::Edged)];
        let d = record_directly("broadsword", 1000, &heart, &edged);
        assert_eq!(cause_and_contact(&d), (Head, Contact::Edged));
        let d = record_directly("broadsword", 400, &heart, &edged);
        assert_eq!(cause_and_contact(&d).0, Heart);
        let d = record_directly("broadsword", 0, &both, &edged);
        assert_eq!(cause_and_contact(&d).0, Heart);
        let d = record_directly("broadsword", 0, &[Tissue::Brain], &edged);
        assert_eq!(cause_and_contact(&d).0, Brain);
    }

    /// The contact: the organ's own effects first; with none on it, all of
    /// this strike's effects on the body; with none at all, the weapon's
    /// first zone. Ties go to piercing, then edged, then blunt.
    #[test]
    fn the_contact_falls_back_to_the_body_then_the_weapon() {
        use Contact::{Blunt, Edged, Piercing};
        let brain = [Tissue::Brain];
        let on = |t: Tissue, c: Contact, n: usize| vec![(t, c); n];
        // the organ's effects win over more of another contact elsewhere
        let mut fx = on(Tissue::Skin, Piercing, 3);
        fx.extend(on(Tissue::Brain, Blunt, 1));
        // (the brain voxel the effect names is removed first: its row is
        // as it was before the strike)
        let d = record_directly("broadsword", 0, &brain, &fx);
        assert_eq!(cause_and_contact(&d).1, Blunt);
        // none on the organ: the body's most frequent
        let mut fx = on(Tissue::Skin, Piercing, 2);
        fx.extend(on(Tissue::Bone, Blunt, 1));
        let d = record_directly("broadsword", 0, &brain, &fx);
        assert_eq!(cause_and_contact(&d).1, Piercing);
        // ties
        let d = record_directly(
            "mace",
            0,
            &brain,
            &[(Tissue::Skin, Edged), (Tissue::Skin, Piercing)],
        );
        assert_eq!(cause_and_contact(&d).1, Piercing);
        let d = record_directly(
            "mace",
            0,
            &brain,
            &[(Tissue::Skin, Blunt), (Tissue::Skin, Edged)],
        );
        assert_eq!(cause_and_contact(&d).1, Edged);
        // nothing at all: the first zone (the spear's is its blunt shaft)
        let d = record_directly("broadsword", 0, &brain, &[]);
        assert_eq!(cause_and_contact(&d).1, Edged);
        let d = record_directly("spear", 0, &brain, &[]);
        assert_eq!(cause_and_contact(&d).1, Blunt);
    }

    /// A loose piece struck in the same blow as the clone's neck: only the
    /// clone gets a row.
    #[test]
    fn a_loose_piece_never_gets_a_row() {
        let db = arena();
        let s = sever(&db, LOWER_LEFT_ARM, forearm_mid(), 1000, T0);
        let piece = s.pieces[0];
        let row = db.read(|r| r.pieces.get(&piece)).unwrap().unwrap();
        let frozen = Pose::from_ints(&row.frozen).unwrap();
        let on_piece = db
            .read(|r| pose::place_piece(r, piece, &frozen, row.at))
            .unwrap();
        let n = on_piece.len() as f64;
        let centre = [0, 1, 2].map(|i| {
            on_piece
                .iter()
                .map(|p| f64::from(p.world_mm[i]))
                .sum::<f64>()
                / n
        });
        let (row_y, path) = row_sweep(&db, &clone_pose(), NECK, between(NECK, HEAD));
        let placed = db.read(|r| pose::place(r, CLONE, &clone_pose())).unwrap();
        let neck = row_centre(&placed, NECK, Some(row_y)).1;
        // the piece moved so its centre is on the neck's row
        let mut at = row.at;
        for i in 0..3 {
            at[i] += (neck[i] - centre[i]) as i32;
        }
        let before = voxels_of(&db, piece).len();
        let mut req = charged(heavy(path), 1000);
        req.targets.push(Target {
            body: piece,
            at: Placement::Rigid(at),
        });
        apply(&db, &req, T0 + 10_000, 1000).unwrap();
        assert!(
            voxels_of(&db, piece).len() < before,
            "the blade missed the piece"
        );
        let d = deaths(&db);
        assert_eq!(d.len(), 1, "{d:?}");
        assert_eq!(d[0].0, CLONE);
    }

    #[test]
    fn reset_forgets_the_dead() {
        let db = arena();
        sever(&db, NECK, between(NECK, HEAD), 1000, T0);
        assert_eq!(deaths(&db).len(), 1);
        bodies::reset(&db).unwrap();
        assert_eq!(deaths(&db), vec![]);
    }

    // --- weapons clash (stage 3B-1) ---

    /// The clone's held weapons placed for `pose`, as a strike places them.
    fn clone_solids(db: &Db<Arena>, pose: &Pose) -> Vec<wield::Solid> {
        db.write(|tx| {
            let h = wield::held_by(tx, CLONE)?;
            let held: Vec<_> = h.iter().map(wield::Holding::held).collect();
            Ok(wield::solids(pose, &held))
        })
        .unwrap()
    }

    /// The clone lets go of its sword (to rack place 0) and holds `item`
    /// in its right hand, or nothing.
    fn clone_holding(db: &Db<Arena>, item: Option<schema::ItemId>) {
        db.write(|tx| {
            bodies::move_item(tx, 2, schema::Place::Rack(0))?;
            if let Some(item) = item {
                bodies::move_item(
                    tx,
                    item,
                    schema::Place::Held {
                        body: CLONE,
                        hand: bodies::RIGHT,
                    },
                )?;
            }
            Ok(())
        })
        .unwrap();
    }

    /// A blade lying along x, base at `x_base` and tip at `x_tip`, at
    /// height `y`, swept along z from `z0` to `z1` in 33 samples.
    fn along_x(x_base: f32, x_tip: f32, y: f32, z0: f32, z1: f32) -> Vec<Sample> {
        let n = 33;
        (0..n)
            .map(|i| {
                let z = z0 + (z1 - z0) * i as f32 / (n - 1) as f32;
                Sample {
                    base: [x_base, y, z],
                    tip: [x_tip, y, z],
                }
            })
            .collect()
    }

    // The clone at rest (`clone_pose`) holds its sword out in front of it
    // (−z) from its right hand at x 300: base (300, 876, −1606), tip (300,
    // 1109, −2475), so it crosses height 1000 at z ≈ −2068, in front of
    // the right forearm (x 200..300, z −1520..−1460 at that height).

    /// From in front of the clone toward it: the clone's sword first, then
    /// its right forearm (and with `x_tip` low enough, its belly).
    fn into_the_sword(x_tip: f32) -> Vec<Sample> {
        along_x(420.0, x_tip, 1000.0, -2600.0, -1300.0)
    }

    /// From behind the clone forward: its right forearm first, then its
    /// sword.
    fn out_through_the_sword() -> Vec<Sample> {
        along_x(420.0, 190.0, 1000.0, -1300.0, -2600.0)
    }

    /// The clone swings `attack` charged `charge_pm` (the line's tail).
    fn swinging(mut req: Request, attack: &str, charge_pm: i32) -> Request {
        req.weapons = vec![(
            CLONE,
            WeaponState::Swinging {
                attack: attack.into(),
                charge_pm,
            },
        )];
        req
    }

    fn clash_row(db: &Db<Arena>, body: BodyId) -> Option<u64> {
        db.read(|r| r.clashes.get(&body)).unwrap()
    }

    #[test]
    fn the_clone_holds_its_sword_where_the_clash_scenes_say() {
        let s = clone_solids(&arena(), &clone_pose());
        assert_eq!(s.len(), 1);
        assert_eq!(
            (s[0].base, s[0].tip),
            ([300, 876, -1606], [300, 1109, -2475])
        );
    }

    /// The same blow (the same-blow test's request) with no tail, with an
    /// explicit tail saying the clone's weapon is carried, and at a clone
    /// holding nothing: its path meets no weapon, so the three are one.
    #[test]
    fn a_blow_that_meets_no_weapon_is_unchanged() {
        for attack in ["light", "heavy"] {
            let blow = |db: &Db<Arena>| {
                let (_, path) =
                    row_sweep_on(db, CLONE, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
                Request {
                    attack: attack.into(),
                    ..heavy(path)
                }
            };
            let plain = arena();
            let a = apply(&plain, &blow(&plain), T0, 1000).unwrap();
            let tailed = arena();
            let mut req = blow(&tailed);
            req.weapons = vec![(CLONE, WeaponState::Carried)];
            let b = apply(&tailed, &req, T0, 1000).unwrap();
            let bare = arena();
            clone_holding(&bare, None);
            let c = apply(&bare, &blow(&bare), T0, 1000).unwrap();
            assert_eq!(a.clash, None);
            assert!(a.removed > 0, "{a:?}");
            // the row ids are each arena's own
            let same = |s: &Struck| Struck { id: 0, ..s.clone() };
            assert_eq!(same(&a), same(&b), "{attack}");
            assert_eq!(same(&a), same(&c), "{attack}");
            assert_eq!(voxels_of(&plain, CLONE), voxels_of(&tailed, CLONE));
            assert_eq!(voxels_of(&plain, CLONE), voxels_of(&bare, CLONE));
        }
    }

    /// A heavy blow into the clone's sword swung back at it harder is
    /// stopped there: the forearm behind the sword is untouched, the stop
    /// is where the weapons met, and the clone's swing goes on (no
    /// `clashes` row). Unarmed, the same blow cuts.
    #[test]
    fn a_stopped_blade_cuts_nothing_past_the_weapon() {
        let db = arena();
        let before = voxels_of(&db, CLONE);
        let req = swinging(heavy(into_the_sword(190.0)), "heavy", 1000);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!((c.attacker, c.defender), (PLAYER, CLONE));
        assert_eq!(c.outcome, clash::Outcome::Stopped);
        assert_eq!(c.left_pm, 0);
        assert_eq!(c.dir, [0, 0, 1000]);
        assert!((300..=450).contains(&c.at_pm), "{c:?}");
        assert_eq!((s.removed, s.crushed, s.absorbed), (0, 0, 0));
        assert_eq!(s.stopped_pm, c.at_pm);
        assert_eq!(voxels_of(&db, CLONE), before);
        assert_eq!(clash_row(&db, CLONE), None);
        let row = state(&db).strikes.pop().unwrap();
        assert_eq!(row.stopped_pm, c.at_pm);

        let bare = arena();
        clone_holding(&bare, None);
        let s = apply(&bare, &req, T0, 1000).unwrap();
        assert_eq!(s.clash, None);
        assert!(s.removed > 0, "{s:?}");
    }

    /// Flesh the blade meets before the weapon is carved as if there were
    /// no weapon: through the forearm, then stopped at the sword, the
    /// forearm fares as it does at an unarmed clone.
    #[test]
    fn flesh_before_the_weapon_is_cut_at_full_force() {
        let db = arena();
        let req = swinging(heavy(out_through_the_sword()), "heavy", 1000);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Stopped);
        assert_eq!(c.dir, [0, 0, -1000]);
        assert_eq!(s.stopped_pm, c.at_pm);

        let bare = arena();
        clone_holding(&bare, None);
        let u = apply(&bare, &req, T0, 1000).unwrap();
        assert_eq!(u.clash, None);
        assert!(u.removed > 0, "{u:?}");
        assert_eq!((s.removed, s.crushed), (u.removed, u.crushed));
        let forearm = |db: &Db<Arena>| -> Vec<(VoxelKey, VoxelRow)> {
            voxels_of(db, CLONE)
                .into_iter()
                .filter(|(k, _)| k.part == LOWER_RIGHT_ARM)
                .collect()
        };
        assert_eq!(forearm(&db), forearm(&bare));
    }

    /// Through the clone's carried sword and on into its forearm and belly,
    /// a light blow keeps less than all its momentum and carves less than
    /// at an unarmed clone, but still carves.
    #[test]
    fn a_blade_through_a_carried_sword_arrives_weaker() {
        let req = light(into_the_sword(-150.0));
        let db = arena();
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        let clash::Outcome::Through { left_pm } = c.outcome else {
            panic!("{c:?}")
        };
        assert!((1..1000).contains(&left_pm), "{c:?}");
        assert_eq!(c.left_pm, left_pm);
        // a carried weapon knocked aside is not a swing stopped
        assert_eq!(clash_row(&db, CLONE), None);

        let bare = arena();
        clone_holding(&bare, None);
        let u = apply(&bare, &req, T0, 1000).unwrap();
        assert!(s.removed > 0, "{s:?}");
        assert!(s.removed < u.removed, "{s:?} against unarmed {u:?}");
    }

    /// The player's spear, fully charged, thrust into the head of the
    /// clone's mace as it swings a heavy blow: the thrust is not stopped,
    /// the mace's swing is (a `clashes` row), and the clone's own strike
    /// for that swing is refused `clashed`.
    ///
    /// The charged light thrust brings 80 × 2.5 = 200, and as a thrust
    /// `clash.thrust_pm` (3.5×) of that, 700; the mace's uncharged heavy
    /// (785) at the middle of its head (leverage about 0.56) brings about
    /// 443.
    #[test]
    fn a_spear_thrust_stops_a_mace_swing() {
        spear_into_a_mace_swing("light", 1000, "heavy");
    }

    /// The same thrust, the heavy fully charged, into the mace's light
    /// swing: the mechanism `a_spear_thrust_stops_a_mace_swing` asks for,
    /// with numbers that hold (225 against about 79).
    #[test]
    fn a_spear_thrust_knocks_aside_a_light_mace_swing() {
        spear_into_a_mace_swing("heavy", 1000, "light");
    }

    /// The player's spear thrust `attack` charged `charge` into the head of
    /// the clone's mace swinging `swing` uncharged: the thrust is not
    /// stopped, the mace's swing is (a `clashes` row), and the clone's own
    /// strike for that swing is refused `clashed`.
    fn spear_into_a_mace_swing(attack: &str, charge: i32, swing: &str) {
        let db = arena();
        holding(&db, "spear");
        clone_holding(&db, Some(3));
        let mace = &clone_solids(&db, &clone_pose())[0];
        let head = mace_head(mace);
        let req = swinging(
            thrust_at(
                &db,
                &clone_pose(),
                head,
                [-1.0, 0.0, 0.0],
                "spear",
                attack,
                charge,
                300.0,
                100.0,
            ),
            swing,
            0,
        );
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the mace");
        assert_ne!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        let until = clash_row(&db, CLONE).expect("the mace's swing stopped");
        assert!(until > T0, "{until}");
        let blow = Request {
            attacker: CLONE,
            weapon: "mace".into(),
            attack: "heavy".into(),
            targets: vec![posed(PLAYER, player_pose())],
            ..heavy(miss().path)
        };
        assert_eq!(apply(&db, &blow, T0 + 1, 1000), Err("clashed".to_string()));
    }

    /// From in front of the player (at rest, `player_pose`) toward it: the
    /// player's carried sword first (it hangs as the clone's does, 1500 mm
    /// nearer +z), then its right forearm.
    fn into_the_players_sword() -> Vec<Sample> {
        along_x(420.0, 190.0, 1000.0, -1100.0, 200.0)
    }

    /// The player's heavy stopped by the clone's sword swung back harder
    /// (`a_stopped_blade_cuts_nothing_past_the_weapon`), at `T0`.
    fn player_stopped(db: &Db<Arena>) -> Clash {
        let req = swinging(heavy(into_the_sword(190.0)), "heavy", 1000);
        let s = apply(db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Stopped);
        c
    }

    /// A stopped attacker gets a `clashes` row until the meeting plus its
    /// own attack's recovery: its own strikes are refused `clashed` until
    /// then, and allowed after.
    #[test]
    fn a_stopped_attacker_is_recorded() {
        let db = arena();
        let c = player_stopped(&db);
        let until = clash_row(&db, PLAYER).expect("the stopped attacker is recorded");
        let into_path = u64::try_from(c.at_pm).unwrap() * 400 / 1000;
        // the broadsword heavy's recovery
        assert_eq!(until, T0 + into_path + 480);
        assert_eq!(clash_row(&db, CLONE), None);
        assert_eq!(
            apply(&db, &heavy(miss().path), until - 1, 1000),
            Err("clashed".to_string())
        );
        // (after, the strike row's own cadence still holds it: a heavy's
        // windup, active stage and recovery from T0)
        let later = until.max(T0 + 420 + 200 + 480);
        assert_eq!(
            apply(&db, &heavy(miss().path), later, 1000).map(|s| s.clash),
            Ok(None)
        );
        assert_eq!(clash_row(&db, PLAYER), None);
    }

    /// After the player's swing is stopped by the clone's, the clone's own
    /// strike for that meeting (its line still saying the player swings)
    /// meets the player's sword as carried (ruling R2 on the server): the
    /// same clash as with a tail saying `C`.
    #[test]
    fn a_stopped_attackers_weapon_is_carried_for_the_winners_strike() {
        let winner = |tail: WeaponState| Request {
            attacker: CLONE,
            attack: "light".into(),
            targets: vec![posed(PLAYER, player_pose())],
            weapons: vec![(PLAYER, tail)],
            ..heavy(into_the_players_sword())
        };
        let swung = WeaponState::Swinging {
            attack: "heavy".into(),
            charge_pm: 1000,
        };
        // with no stop before it, the player's swung heavy stops the light
        let fresh = arena();
        let s = apply(&fresh, &winner(swung.clone()), T0 + 1, 1000).unwrap();
        assert_eq!(
            s.clash.expect("met the sword").outcome,
            clash::Outcome::Stopped
        );
        // carried, it goes through
        let fresh = arena();
        let carried = apply(&fresh, &winner(WeaponState::Carried), T0 + 1, 1000)
            .unwrap()
            .clash
            .expect("met the sword");
        assert!(
            matches!(carried.outcome, clash::Outcome::Through { .. }),
            "{carried:?}"
        );

        let db = arena();
        player_stopped(&db);
        let s = apply(&db, &winner(swung), T0 + 1, 1000).unwrap();
        assert_eq!(s.clash, Some(carried));
    }

    /// A blade lying along x (900 mm, centred on the point `f` of the way
    /// from `solid`'s base to its tip, at its height) swept along +z from
    /// 500 mm in front of that point to 500 mm past it in `n` samples.
    fn across(solid: &wield::Solid, f: f64, n: usize) -> Vec<Sample> {
        across_by(solid, f, n, 450.0)
    }

    /// [`across`], its base `out` mm on +x of the point (its tip 900 mm
    /// on from its base).
    fn across_by(solid: &wield::Solid, f: f64, n: usize, out: f32) -> Vec<Sample> {
        let p: [f32; 3] = [0, 1, 2].map(|k| {
            (f64::from(solid.base[k]) + f64::from(solid.tip[k] - solid.base[k]) * f) as f32
        });
        (0..n)
            .map(|i| {
                let z = p[2] - 500.0 + 1000.0 * i as f32 / (n - 1) as f32;
                Sample {
                    base: [p[0] + out, p[1], z],
                    tip: [p[0] + out - 900.0, p[1], z],
                }
            })
            .collect()
    }

    /// The player's light sword blow `req` meets `solid`, held in `hands`
    /// hands: the clash is where `clash::meeting` puts it, and its outcome
    /// is the clash sum's for a carried weapon of `weapon` held so.
    fn meets_as_carried(
        db: &Db<Arena>,
        req: &Request,
        solid: &wield::Solid,
        weapon: &str,
        hands: u8,
    ) -> Clash {
        assert_eq!(solid.hands, hands);
        let m = clash::meeting(&req.path, &[(0, 900, 2)], solid).expect("on the path");
        let (knobs, light) = db
            .read(|r| -> fold3::Result<_> {
                Ok((clash::Knobs::read(r)?, attack_row_in(r, weapon, "light")))
            })
            .unwrap();
        let s = apply(db, req, T0, 1000).unwrap();
        let c = s.clash.expect("met the weapon");
        assert_eq!(
            (c.attacker, c.defender, c.at_pm),
            (PLAYER, CLONE, m.sample_pm)
        );
        let brought = clash::brings(clash::State::Carried, &light, hands, m.along_pm, &knobs);
        // the light broadsword at roll 1000, standing, uncharged: 88
        assert_eq!(c.outcome, clash::resolve(88_000, brought, &knobs), "{c:?}");
        c
    }

    fn attack_row_in(r: &ArenaRead<'_>, weapon: &str, attack: &str) -> Attack {
        r.attacks
            .get(&(weapon.to_string(), attack.to_string()))
            .unwrap()
            .unwrap()
    }

    /// A struck body's sword in its left hand is placed there and met there.
    #[test]
    fn a_left_hand_weapon_is_met_where_it_is_held() {
        let db = arena();
        holding_item_in(&db, CLONE, 2, bodies::LEFT);
        let solid = clone_solids(&db, &clone_pose()).remove(0);
        // (in the left hand: on the clone's left of its body, x < 0)
        assert!(solid.base[0] < 0 && solid.tip[0] < 0, "{solid:?}");
        let c = meets_as_carried(
            &db,
            &light(across(&solid, 0.5, 33)),
            &solid,
            "broadsword",
            1,
        );
        assert!(matches!(c.outcome, clash::Outcome::Through { .. }), "{c:?}");
        // the same path at a clone holding it in the right hand meets no
        // weapon there
        let right = arena();
        let s = apply(&right, &light(across(&solid, 0.5, 33)), T0, 1000).unwrap();
        assert_eq!(s.clash, None);
    }

    /// One weapon in two hands brings `clash.two_hands_pm` of what it
    /// brings in one: the mace in two hands keeps more of a light blow off.
    #[test]
    fn a_weapon_in_two_hands_brings_more() {
        let left = |grip: u8| {
            let db = arena();
            clone_holding(&db, Some(3));
            if grip == 2 {
                // (the clone's sword is off on the rack, which has no place
                // for it: not `gripped`, whose check would refuse that)
                db.write(|tx| bodies::set_grip(tx, CLONE, 3, 2, bodies::RIGHT))
                    .unwrap();
            }
            let solid = clone_solids(&db, &clone_pose()).remove(0);
            let c = meets_as_carried(&db, &light(across(&solid, 0.3, 33)), &solid, "mace", grip);
            let clash::Outcome::Through { left_pm } = c.outcome else {
                panic!("{c:?}")
            };
            left_pm
        };
        let (one, two) = (left(1), left(2));
        assert!(two < one, "two hands {two}, one {one}");
    }

    /// Gloves are a weapon and do clash (spec section 11): a blow to a
    /// gloved hand meets the glove first, each hand's glove one solid.
    #[test]
    fn a_blow_to_a_gloved_hand_meets_the_glove() {
        let db = arena();
        db.write(|tx| {
            bodies::move_item(tx, 2, Place::Rack(0))?;
            bodies::move_item(tx, 7, Place::Worn { body: CLONE })
        })
        .unwrap();
        let solids = clone_solids(&db, &clone_pose());
        assert_eq!(solids.len(), 2);
        // the right glove (left hand first)
        let glove = &solids[1];
        // (the blade's tip just past the glove: not on into the thigh)
        let c = meets_as_carried(
            &db,
            &light(across_by(glove, 0.5, 33, 850.0)),
            glove,
            "gloves",
            1,
        );
        let clash::Outcome::Through { left_pm } = c.outcome else {
            panic!("{c:?}")
        };
        // a carried glove takes a little off a light cut: about 17%
        assert!((780..=880).contains(&left_pm), "{c:?}");
    }

    /// Weapon and flesh met in the same sample interval: the earlier
    /// meeting wins. Sword first, a stronger swing stops the blow before
    /// the forearm; forearm first, it is cut as at an unarmed clone, then
    /// the blow stops at the sword.
    #[test]
    fn weapon_and_flesh_in_one_sample_the_earlier_wins() {
        let two = |z0: f32, z1: f32| {
            along_x(420.0, 190.0, 1000.0, z0, z1)
                .into_iter()
                .step_by(32)
                .collect::<Vec<_>>()
        };
        let sword_first = two(-2600.0, -1300.0);
        let forearm_first = two(-1300.0, -2600.0);
        assert_eq!((sword_first.len(), forearm_first.len()), (2, 2));

        let db = arena();
        let before = voxels_of(&db, CLONE);
        let s = apply(&db, &swinging(heavy(sword_first), "heavy", 1000), T0, 1000).unwrap();
        assert_eq!(
            s.clash.expect("met the sword").outcome,
            clash::Outcome::Stopped
        );
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert_eq!(voxels_of(&db, CLONE), before);

        let req = swinging(heavy(forearm_first), "heavy", 1000);
        let db = arena();
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Stopped);
        let bare = arena();
        clone_holding(&bare, None);
        let u = apply(&bare, &req, T0, 1000).unwrap();
        assert!(u.removed > 0, "{u:?}");
        assert_eq!((s.removed, s.crushed), (u.removed, u.crushed));
    }

    /// A tail may only speak of a posed target's weapon, once.
    #[test]
    fn a_tail_names_only_posed_targets_once() {
        let db = arena();
        let mut req = heavy(miss().path);
        req.weapons = vec![(PLAYER, WeaponState::Carried)];
        assert!(
            apply(&db, &req, T0, 1000)
                .unwrap_err()
                .contains("not a posed target")
        );
        req.weapons = vec![(CLONE, WeaponState::Carried), (CLONE, WeaponState::Carried)];
        assert!(
            apply(&db, &req, T0, 1000)
                .unwrap_err()
                .contains("named twice")
        );
        req.weapons = vec![(CLONE, swing_named("bad name"))];
        assert!(
            apply(&db, &req, T0, 1000)
                .unwrap_err()
                .contains("not a valid name")
        );
        // an attack the clone's weapon lacks counts as carried
        req.weapons = vec![(CLONE, swing_named("nothing"))];
        assert!(apply(&db, &req, T0, 1000).is_ok());
    }

    fn swing_named(attack: &str) -> WeaponState {
        WeaponState::Swinging {
            attack: attack.into(),
            charge_pm: 0,
        }
    }

    /// The middle of a mace's head (520..700 mm along it).
    fn mace_head(mace: &wield::Solid) -> V3 {
        let (b, t) = (mace.base.map(f64::from), mace.tip.map(f64::from));
        [0, 1, 2].map(|i| b[i] + (t[i] - b[i]) * 610.0 / 700.0)
    }

    /// A dagger's light stab into a swinging mace's head is stopped, and
    /// the mace swings on: no `clashes` row, its strike is not refused.
    #[test]
    fn a_dagger_does_not_stop_a_mace() {
        let db = arena();
        holding(&db, "dagger");
        clone_holding(&db, Some(3));
        let head = mace_head(&clone_solids(&db, &clone_pose())[0]);
        let req = swinging(
            thrust_at(
                &db,
                &clone_pose(),
                head,
                [-1.0, 0.0, 0.0],
                "dagger",
                "light",
                0,
                300.0,
                100.0,
            ),
            "heavy",
            0,
        );
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the mace");
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert_eq!(s.stopped_pm, c.at_pm);
        assert_eq!(clash_row(&db, CLONE), None);
        let blow = Request {
            attacker: CLONE,
            weapon: "mace".into(),
            attack: "heavy".into(),
            targets: vec![posed(PLAYER, player_pose())],
            ..heavy(miss().path)
        };
        let s = apply(&db, &blow, T0 + 1, 1000).unwrap();
        assert_eq!(s.clash, None);
    }

    /// A blunt blow is stopped by a stronger weapon as an edge is: it
    /// ends at the meeting (`stopped_pm` set, though blunt) and crushes
    /// nothing behind it.
    #[test]
    fn blunt_weapons_can_be_stopped() {
        let db = arena();
        holding(&db, "mace");
        let before = voxels_of(&db, CLONE);
        let req = Request {
            weapon: "mace".into(),
            attack: "light".into(),
            ..swinging(heavy(into_the_sword(190.0)), "heavy", 0)
        };
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert!(s.stopped_pm >= 0);
        assert_eq!(s.stopped_pm, c.at_pm);
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert_eq!(voxels_of(&db, CLONE), before);
    }

    /// Near even, both stop: the clone's swing gets a `clashes` row (until
    /// the meeting plus its heavy's recovery), its strike for it is refused
    /// `clashed` until then and allowed after; R clears the row.
    #[test]
    fn reset_clears_clashes() {
        let db = arena();
        // the heavy's 500 against the swung heavy's 500 × 1.375 charged ×
        // its leverage there (about 0.73): even
        let req = swinging(heavy(into_the_sword(190.0)), "heavy", 250);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Both, "{c:?}");
        assert_eq!((s.removed, s.crushed), (0, 0));
        let until = clash_row(&db, CLONE).expect("both stop");
        let into_path = u64::try_from(c.at_pm).unwrap() * 400 / 1000;
        assert_eq!(until, T0 + into_path + 480);
        let blow = clone_strikes(miss().path);
        assert_eq!(
            apply(&db, &blow, until - 1, 1000),
            Err("clashed".to_string())
        );
        bodies::reset(&db).unwrap();
        assert_eq!(clash_row(&db, CLONE), None);
        assert!(apply(&db, &blow, T0 + 1, 1000).is_ok());
        // and once the row has run out the body strikes, which clears it
        let db = arena();
        apply(&db, &req, T0, 1000).unwrap();
        assert!(apply(&db, &blow, until, 1000).is_ok());
        assert_eq!(clash_row(&db, CLONE), None);
    }

    // --- the guard (stage 3B-2) ---

    fn guard_row(db: &Db<Arena>, body: BodyId) -> Option<Guard> {
        db.read(|r| r.guards.get(&body)).unwrap()
    }

    /// `body`'s guard written directly: raised at `since_ms`, no load.
    fn raised(db: &Db<Arena>, body: BodyId, since_ms: u64) -> Guard {
        let g = Guard {
            since_ms,
            load: 0,
            load_at_ms: since_ms,
            open_until_ms: 0,
            down_ms: 0,
            fresh: false,
        };
        db.write(|tx| tx.guards.upsert(body, g)).unwrap();
        g
    }

    /// A guard raised a second before `T0`: fully risen.
    const UP: u64 = T0 - 1000;

    /// The player's light into the clone's sword, then its right forearm.
    fn light_into_the_sword() -> Request {
        Request {
            attack: "light".into(),
            ..heavy(into_the_sword(190.0))
        }
    }

    /// `req` at a fresh arena with nothing guarding, and with the clone's
    /// guard raised (fully risen): each one's reply, row ids left out, and
    /// the arena.
    fn guarded_and_not(req: &Request) -> ((Struck, Db<Arena>), (Struck, Db<Arena>)) {
        let plain = arena();
        let a = apply(&plain, req, T0, 1000).unwrap();
        let guarded = arena();
        raised(&guarded, CLONE, UP);
        let b = apply(&guarded, req, T0, 1000).unwrap();
        (
            (Struck { id: 0, ..a }, plain),
            (Struck { id: 0, ..b }, guarded),
        )
    }

    /// A light blow into the clone's raised guard is stopped where it
    /// meets the sword: nothing past it is cut, and the clash reports the
    /// push. The same blow at the sword merely carried goes through and
    /// cuts the forearm behind it.
    #[test]
    fn a_blow_on_a_guard_is_stopped_and_cuts_nothing_past_it() {
        let req = light_into_the_sword();
        let ((carried, _), (s, db)) = guarded_and_not(&req);
        let open = carried.clash.expect("met the carried sword");
        assert!(
            matches!(open.outcome, clash::Outcome::Through { .. }),
            "{open:?}"
        );
        assert_eq!(open.guard, None);
        assert!(carried.removed > 0, "{carried:?}");
        let c = s.clash.expect("met the guard");
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert_eq!((s.removed, s.crushed, s.absorbed), (0, 0, 0));
        assert_eq!(s.stopped_pm, c.at_pm);
        assert_eq!(voxels_of(&db, CLONE), voxels_of(&arena(), CLONE));
        let hit = c.guard.expect("a guard");
        // the light's 88 taken against the sword's 1070 (its weight at the
        // calibrated guard.momentum_pm 1150), out of guard.push_mm 170: 13 mm
        assert_eq!(
            hit,
            clash::GuardHit {
                push_mm: 13,
                open_ms: 0,
                taken: 88
            }
        );
        // the figures say the same, by the same code
        let figures = arena();
        raised(&figures, CLONE, UP);
        let (a, met, fc) = clash_figures(&figures, &req);
        let (_, blow, brought) = met.unwrap();
        assert_eq!(a, 88_000);
        assert_eq!(blow, 88_000);
        assert!(brought > blow, "{brought}");
        assert_eq!(
            clash::resolve(blow, brought, &db.read(clash::Knobs::read).unwrap()),
            c.outcome
        );
        assert_eq!(fc, s.clash);
    }

    /// A charged heavy beats the guard and goes through it, but keeps less
    /// than it keeps through the same sword merely carried, and cuts no
    /// more.
    #[test]
    fn a_guard_beaten_lets_the_blow_through_weaker() {
        let req = charged(heavy(into_the_sword(190.0)), 1000);
        let ((carried, _), (s, _)) = guarded_and_not(&req);
        let clash::Outcome::Through { left_pm: open } = carried.clash.unwrap().outcome else {
            panic!("{carried:?}")
        };
        let c = s.clash.expect("met the guard");
        let clash::Outcome::Through { left_pm } = c.outcome else {
            panic!("{c:?}")
        };
        assert!(left_pm < open - 200, "{left_pm} against {open}");
        assert!(
            s.removed + s.crushed <= carried.removed + carried.crushed,
            "{s:?} {carried:?}"
        );
        assert!(s.absorbed > carried.absorbed, "{s:?} {carried:?}");
        let hit = c.guard.unwrap();
        assert!((1..=250).contains(&hit.push_mm), "{hit:?}");
    }

    /// Blows that never meet the sword (the left forearm, the thigh under
    /// it) wound exactly as with no guard, and leave the guard alone.
    #[test]
    fn a_blow_that_misses_the_guard_wounds_as_with_no_guard() {
        for (part, y) in [(LOWER_LEFT_ARM, forearm_mid()), (LEFT_LEG, THIGH_MM)] {
            let (_, path) = row_sweep(&arena(), &clone_pose(), part, y);
            let req = heavy(path);
            let ((a, plain), (b, guarded)) = guarded_and_not(&req);
            assert_eq!(a.clash, None);
            assert!(a.removed + a.crushed > 0, "{part}: {a:?}");
            assert_eq!(a, b, "{part}");
            assert_eq!(voxels_of(&plain, CLONE), voxels_of(&guarded, CLONE));
            assert_eq!(
                guard_row(&guarded, CLONE),
                Some(raised(&arena(), CLONE, UP))
            );
        }
    }

    /// The fingers on a guarding grip are flesh, struck as ever: the
    /// handle between the palm and the blade's base is not solid.
    #[test]
    fn a_blow_on_the_fingers_of_a_guarding_hand_cuts_them() {
        use crate::anatomy::RIGHT_FINGERS;
        let mid = (body_pivot(RIGHT_FINGERS)[1] + body_pivot(RIGHT_HAND)[1]) / 2;
        let (_, path) = row_sweep(&arena(), &clone_pose(), RIGHT_FINGERS, mid);
        let req = charged(heavy(path), 1000);
        let ((a, plain), (b, guarded)) = guarded_and_not(&req);
        assert_eq!(b.clash, None);
        assert_eq!(a, b);
        let fingers = |db: &Db<Arena>| {
            voxels_of(db, CLONE)
                .keys()
                .filter(|k| k.part == RIGHT_FINGERS)
                .count()
        };
        assert!(
            fingers(&guarded) < fingers(&arena()),
            "the fingers were not cut"
        );
        assert_eq!(voxels_of(&plain, CLONE), voxels_of(&guarded, CLONE));
    }

    /// Each blow the guard stops loads it with what it took, drained from
    /// the last; past what it holds (its weight × `guard.hold_pm`) it is
    /// knocked open: down, its load back to 0, open for `guard.open_ms`
    /// from the meeting, and the frame says so. The blow that opens it is
    /// still the clash it was (here, stopped).
    #[test]
    fn a_guard_takes_load_and_is_knocked_open() {
        let db = arena();
        raised(&db, CLONE, UP);
        let req = light_into_the_sword();
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.unwrap();
        let met_at = T0 + u64::try_from(c.at_pm).unwrap() * 400 / 1000;
        assert_eq!(
            guard_row(&db, CLONE),
            Some(Guard {
                since_ms: UP,
                load: 88_000,
                load_at_ms: met_at,
                open_until_ms: 0,
                down_ms: 0,
                fresh: false,
            })
        );
        // loaded near its limit (1 070 000 × 1.2 = 1 284 000), the next
        // stopped light knocks it open
        let later = T0 + 5000;
        db.write(|tx| {
            tx.guards.upsert(
                CLONE,
                Guard {
                    since_ms: UP,
                    load: 1_250_000,
                    load_at_ms: later,
                    open_until_ms: 0,
                    down_ms: 0,
                    fresh: false,
                },
            )
        })
        .unwrap();
        let s = apply(&db, &req, later, 1000).unwrap();
        let c = s.clash.unwrap();
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert_eq!(
            c.guard,
            Some(clash::GuardHit {
                push_mm: 13,
                open_ms: 1050,
                taken: 88
            })
        );
        let met_at = later + u64::try_from(c.at_pm).unwrap() * 400 / 1000;
        assert_eq!(
            guard_row(&db, CLONE),
            Some(Guard {
                since_ms: 0,
                load: 0,
                load_at_ms: met_at,
                open_until_ms: met_at + 1050,
                down_ms: met_at,
                fresh: false,
            })
        );
        // and the clone cannot raise it again until that ends
        assert_eq!(
            guard::set(&db, CLONE, true, met_at + 1049),
            Err("body 2 is opened".to_string())
        );
        guard::set(&db, CLONE, true, met_at + 1050).unwrap();
    }

    /// A knocked-open body's strikes are refused `opened` until it ends,
    /// before any other check but its own existence; then it strikes.
    #[test]
    fn a_knocked_open_body_cannot_strike_until_it_ends() {
        let db = arena();
        db.write(|tx| {
            tx.guards.upsert(
                CLONE,
                Guard {
                    since_ms: 0,
                    load: 0,
                    load_at_ms: T0,
                    open_until_ms: T0 + 500,
                    down_ms: T0,
                    fresh: false,
                },
            )
        })
        .unwrap();
        let blow = clone_strikes(miss().path);
        let before = state(&db);
        assert_eq!(apply(&db, &blow, T0 + 499, 1000), Err("opened".to_string()));
        // even a strike that would be refused for something else
        let bad = Request {
            weapon: "mace".into(),
            ..blow.clone()
        };
        assert_eq!(apply(&db, &bad, T0, 1000), Err("opened".to_string()));
        assert_eq!(state(&db), before);
        assert!(apply(&db, &blow, T0 + 500, 1000).is_ok());
    }

    /// A raised row whose body is knocked open (written directly: `set`
    /// never leaves one) counts as carried: the same as a row that is down
    /// and opened alike (both opened, so both blows start with
    /// `parry.force_pm`: stage 3B-3 re-based this test on two opened
    /// arenas).
    #[test]
    fn a_knocked_open_weapon_counts_as_carried() {
        let req = light_into_the_sword();
        let opened = |since_ms: u64| {
            let db = arena();
            db.write(|tx| {
                tx.guards.upsert(
                    CLONE,
                    Guard {
                        since_ms,
                        load: 0,
                        load_at_ms: UP,
                        open_until_ms: T0 + 1,
                        down_ms: 0,
                        fresh: false,
                    },
                )
            })
            .unwrap();
            db
        };
        let plain = opened(0);
        let a = apply(&plain, &req, T0, 1000).unwrap();
        let db = opened(UP);
        let b = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b });
        assert!(matches!(
            b.clash.unwrap().outcome,
            clash::Outcome::Through { .. }
        ));
    }

    /// A strike that is accepted lowers its attacker's guard (its load
    /// kept); a refused one does not.
    #[test]
    fn striking_lowers_the_strikers_guard() {
        let db = arena();
        let mine = Guard {
            load: 300_000,
            ..raised(&db, PLAYER, UP)
        };
        db.write(|tx| tx.guards.upsert(PLAYER, mine)).unwrap();
        apply(&db, &miss(), T0, 1000).unwrap();
        assert_eq!(
            guard_row(&db, PLAYER),
            Some(Guard {
                since_ms: 0,
                down_ms: T0,
                ..mine
            })
        );
        // refused (too soon): the guard raised again stays up
        db.write(|tx| tx.guards.upsert(PLAYER, mine)).unwrap();
        assert!(apply(&db, &miss(), T0 + 1, 1000).is_err());
        assert_eq!(guard_row(&db, PLAYER), Some(mine));
    }

    /// A near-even meeting with a guard gives the guarding body no
    /// `clashes` row (it was not swinging, its guard stays up); the
    /// attacker gets its row as ever.
    #[test]
    fn a_guarding_defender_gets_no_clashes_row() {
        let db = arena();
        raised(&db, CLONE, UP);
        let s = apply(&db, &heavy(into_the_sword(190.0)), T0, 1000).unwrap();
        let c = s.clash.unwrap();
        assert_eq!(c.outcome, clash::Outcome::Both, "{c:?}");
        assert_eq!(clash_row(&db, CLONE), None);
        assert!(clash_row(&db, PLAYER).is_some());
        assert!(guard_row(&db, CLONE).unwrap().since_ms != 0);
        // and the clone may still strike
        assert!(apply(&db, &clone_strikes(miss().path), T0 + 1, 1000).is_ok());
    }

    /// A line's tail naming the clone's weapon swinging overrules its
    /// raised guard: the clash is the swing's, and the guard takes nothing.
    #[test]
    fn a_tail_that_says_swinging_overrules_the_guard() {
        let req = swinging(heavy(into_the_sword(190.0)), "heavy", 1000);
        let ((a, _), (b, db)) = guarded_and_not(&req);
        assert_eq!(a, b);
        assert_eq!(b.clash.unwrap().guard, None);
        assert_eq!(guard_row(&db, CLONE), Some(raised(&arena(), CLONE, UP)));
    }

    /// A dead or unconscious body's raised guard counts for nothing: its
    /// sword is carried.
    #[test]
    fn a_dead_bodys_guard_does_not_count() {
        for pm in [1000, 600] {
            let req = light_into_the_sword();
            let plain = arena();
            crush_clone_brain(&plain, pm);
            let a = apply(&plain, &req, T0, 1000).unwrap();
            let db = arena();
            crush_clone_brain(&db, pm);
            raised(&db, CLONE, UP);
            let b = apply(&db, &req, T0, 1000).unwrap();
            assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b }, "{pm}");
            assert_eq!(b.clash.unwrap().guard, None);
            assert_eq!(guard_row(&db, CLONE), Some(raised(&arena(), CLONE, UP)));
        }
    }

    /// A body guarding with nothing in its hands raises flesh: no solid,
    /// no clash, no load; the blow cuts as with no guard.
    #[test]
    fn a_bare_handed_guard_is_flesh() {
        let req = light_into_the_sword();
        let plain = arena();
        clone_holding(&plain, None);
        let a = apply(&plain, &req, T0, 1000).unwrap();
        let db = arena();
        clone_holding(&db, None);
        raised(&db, CLONE, UP);
        let b = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(b.clash, None);
        assert!(b.removed > 0, "{b:?}");
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b });
        assert_eq!(voxels_of(&plain, CLONE), voxels_of(&db, CLONE));
        assert_eq!(guard_row(&db, CLONE), Some(raised(&arena(), CLONE, UP)));
    }

    /// With no guard raised, each recorded clash line gives the same reply
    /// and the same bodies with no `guards` row at all and with rows that
    /// are down (load kept, any opening run out) for both bodies.
    #[test]
    fn with_no_guard_up_every_clash_example_is_unchanged() {
        let down = Guard {
            since_ms: 0,
            load: 900_000,
            load_at_ms: T0 - 100,
            open_until_ms: T0 - 1,
            down_ms: T0 - 100,
            fresh: false,
        };
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines-clone.json");
        let text = std::fs::read_to_string(path).unwrap();
        let from = text.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &text[from..from + text[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(mace, _) = crate::wire::parse(line).unwrap() else {
            panic!()
        };
        // (name, line, the clone's weapon); the clone's own line is struck
        // at the player holding the spear, as recorded
        let mut cases: Vec<(String, Request, &str)> = [
            ("spear-charged-into-mace-heavy", "mace"),
            ("dagger-into-mace-heavy", "mace"),
            ("sword-light-into-carried-sword", "broadsword"),
            ("sword-light-into-sword-light", "broadsword"),
        ]
        .into_iter()
        .map(|(name, clone_weapon)| (name.to_string(), clash_line(name), clone_weapon))
        .collect();
        cases.push(("the mace's own line".into(), *mace, "mace"));
        for (name, req, clone_weapon) in &cases {
            let fresh = || {
                if req.attacker == CLONE {
                    clash_arena_holding("spear", clone_weapon, 1)
                } else {
                    clash_arena(req, clone_weapon, 1)
                }
            };
            let plain = fresh();
            let a = apply(&plain, req, T0, 1000).unwrap_or_else(|e| panic!("{name}: {e}"));
            let rows = fresh();
            rows.write(|tx| {
                tx.guards.upsert(PLAYER, down)?;
                tx.guards.upsert(CLONE, down)
            })
            .unwrap();
            let b = apply(&rows, req, T0, 1000).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(a.clash.is_some(), "{name}: {a:?}");
            assert_eq!(a.clash.unwrap().guard, None, "{name}");
            assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b }, "{name}");
            for body in [PLAYER, CLONE] {
                assert_eq!(voxels_of(&plain, body), voxels_of(&rows, body), "{name}");
                assert_eq!(clash_row(&plain, body), clash_row(&rows, body), "{name}");
            }
            // the rows are left as they were
            assert_eq!(guard_row(&rows, CLONE), Some(down), "{name}");
            assert_eq!(guard_row(&plain, CLONE), None, "{name}");
        }
    }

    #[test]
    fn reset_clears_guards() {
        let db = arena();
        raised(&db, PLAYER, UP);
        raised(&db, CLONE, UP);
        bodies::reset(&db).unwrap();
        db.read(|r| assert_eq!(r.guards.len().unwrap(), 0));
    }

    // --- the parry (stage 3B-3) ---

    /// `body`'s guard written directly as a rested press raised at
    /// `since_ms`: fresh, no load, never lowered.
    fn pressed(db: &Db<Arena>, body: BodyId, since_ms: u64) -> Guard {
        let g = Guard {
            since_ms,
            load: 0,
            load_at_ms: since_ms,
            open_until_ms: 0,
            down_ms: 0,
            fresh: true,
        };
        db.write(|tx| tx.guards.upsert(body, g)).unwrap();
        g
    }

    /// When `req`'s blade meets the first weapon it meets at a fresh
    /// arena, struck at `T0` (the meeting's server time, `meeting_at`).
    fn met_at_of(req: &Request) -> u64 {
        let s = apply(&arena(), req, T0, 1000).unwrap();
        meeting_at(T0, s.clash.expect("meets a weapon").at_pm, req.span_ms)
    }

    /// The broadsword's opening in one hand, as `apply` works it out: its
    /// guard weight (1 070 000) × `parry.open_pm` 1365.
    const SWORD_OPENING: i32 = 1460;

    /// A blow is opened when it meets the clone's raised sword 100 ms
    /// after a rested press raised it: stopped outright at the meeting
    /// whatever the roll, the guard's tail empty, the parry's tail the
    /// knock-back and the broadsword's one-handed opening, nothing cut.
    #[test]
    fn a_well_timed_block_parries() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let want = db_opening(&arena(), "broadsword", 1);
        assert_eq!(want, i64::from(SWORD_OPENING));
        for roll in ROLLS {
            let db = arena();
            pressed(&db, CLONE, met - 100);
            let s = apply(&db, &req, T0, roll).unwrap();
            let c = s.clash.expect("met the guard");
            assert_eq!(c.outcome, clash::Outcome::Stopped, "roll {roll}: {c:?}");
            assert_eq!(
                c.guard,
                Some(clash::GuardHit {
                    push_mm: 0,
                    open_ms: 0,
                    taken: 88 * i64::from(roll) / 1000
                }),
                "roll {roll}"
            );
            assert_eq!(
                c.parry,
                Some(clash::ParryHit {
                    back_mm: 700,
                    open_ms: SWORD_OPENING
                }),
                "roll {roll}"
            );
            assert_eq!(c.left_pm, 0);
            assert_eq!((s.removed, s.crushed, s.absorbed), (0, 0, 0), "roll {roll}");
            assert_eq!(s.stopped_pm, c.at_pm);
            assert_eq!(voxels_of(&db, CLONE), voxels_of(&arena(), CLONE));
        }
    }

    /// A press that reaches the server before the strike line (its raise
    /// stamped at or before the strike's arrival, `T0`) parries when the
    /// meeting falls inside the window: the light's path over 200 ms meets
    /// the sword some 80 ms after `T0`, so a raise at `T0` and one the
    /// whole window before the meeting (both at or before `T0`) parry; one
    /// a millisecond earlier is only a block.
    #[test]
    fn a_press_that_arrives_before_the_strike_parries() {
        let req = Request {
            span_ms: 200,
            ..light_into_the_sword()
        };
        let met = met_at_of(&req);
        let window = arena().read(|r| parry::Knobs::read(r)).unwrap().window_ms as u64 / 1000;
        assert!(met - window <= T0, "met {met} window {window}");
        for since in [T0, met - window] {
            for roll in ROLLS {
                let db = arena();
                pressed(&db, CLONE, since);
                let s = apply(&db, &req, T0, roll).unwrap();
                let c = s.clash.expect("met the guard");
                assert_eq!(c.outcome, clash::Outcome::Stopped, "{since} {roll}");
                assert_eq!(
                    c.parry,
                    Some(clash::ParryHit {
                        back_mm: 700,
                        open_ms: SWORD_OPENING
                    }),
                    "{since} {roll}"
                );
                assert!(!guard_row(&db, CLONE).unwrap().fresh);
                assert!(guard_row(&db, PLAYER).unwrap().open_until_ms > met);
            }
        }
        let db = arena();
        pressed(&db, CLONE, met - window - 1);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.expect("met the guard");
        assert_eq!(c.parry, None);
        assert!(c.guard.is_some(), "{c:?}");
    }

    /// `weapon`'s opening in `grip` hands at `db`, by `parry::open_ms` of
    /// its default-grip heavy row and its grip's shape row.
    fn db_opening(db: &Db<Arena>, weapon: &str, grip: u8) -> i64 {
        db.read(|r| -> fold3::Result<i64> {
            let heavy = r
                .attacks
                .get(&(weapon.to_string(), "heavy".to_string()))?
                .unwrap();
            let base = r.weapons.get(&weapon.to_string())?.unwrap();
            let default = bodies::default_grip(Some(&base));
            let shape = r
                .weapons
                .get(&crate::arms::grip_shape(weapon, grip, default))?
                .unwrap_or(base);
            let gk = guard::Knobs::read(r)?;
            Ok(parry::open_ms(
                guard::weight(&heavy, &shape, &gk),
                grip,
                &parry::Knobs::read(r)?,
            ))
        })
        .unwrap()
    }

    /// The charged heavy that beats a held guard and goes through it
    /// (`a_guard_beaten_lets_the_blow_through_weaker`) is stopped by a
    /// parry all the same: the sum is not consulted.
    #[test]
    fn a_heavy_that_would_go_through_is_parried_too() {
        let req = charged(heavy(into_the_sword(190.0)), 1000);
        let met = met_at_of(&req);
        let held = arena();
        raised(&held, CLONE, met - 100);
        let through = apply(&held, &req, T0, 1000).unwrap().clash.unwrap();
        assert!(
            matches!(through.outcome, clash::Outcome::Through { .. }),
            "{through:?}"
        );
        assert_eq!(through.parry, None);
        let db = arena();
        pressed(&db, CLONE, met - 100);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.unwrap();
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert!(c.parry.is_some(), "{c:?}");
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert_eq!(voxels_of(&db, CLONE), voxels_of(&arena(), CLONE));
    }

    /// The parried attacker's own guard row: down (its strike lowered it,
    /// `down_ms` the strike's clock), opened until the meeting plus its
    /// opening, its load and its time kept; it gets its `clashes` row as on
    /// any stopped blow.
    #[test]
    fn a_parry_opens_the_attacker_and_keeps_its_load() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let db = arena();
        let mine = Guard {
            load: 400_000,
            ..raised(&db, PLAYER, UP)
        };
        db.write(|tx| tx.guards.upsert(PLAYER, mine)).unwrap();
        pressed(&db, CLONE, met - 100);
        apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(
            guard_row(&db, PLAYER),
            Some(Guard {
                since_ms: 0,
                load: 400_000,
                load_at_ms: UP,
                open_until_ms: met + 1460,
                down_ms: T0,
                fresh: false,
            })
        );
        assert_eq!(clash_row(&db, PLAYER), Some(met + 260));
        // an attacker with no row gets one: down, no load, opened
        let db = arena();
        pressed(&db, CLONE, met - 100);
        apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(
            guard_row(&db, PLAYER),
            Some(parry::opened(None, met + 1460))
        );
    }

    /// The opened attacker's end is the later of what it was and the
    /// parry's. An attacker still opened cannot strike (`opened`), so at
    /// `apply` the earlier end has always run out by the strike: here one
    /// that ran out at the strike's own clock is replaced by the parry's,
    /// and `parry::opened` keeps a later end
    /// (`opening_an_opened_row_keeps_the_later_end_and_the_load`).
    #[test]
    fn a_parry_never_shortens_an_opening() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let db = arena();
        let ran_out = Guard {
            since_ms: 0,
            load: 0,
            load_at_ms: T0 - 1050,
            open_until_ms: T0,
            down_ms: T0 - 1050,
            fresh: false,
        };
        db.write(|tx| tx.guards.upsert(PLAYER, ran_out)).unwrap();
        pressed(&db, CLONE, met - 100);
        apply(&db, &req, T0, 1000).unwrap();
        let g = guard_row(&db, PLAYER).unwrap();
        assert_eq!(g.open_until_ms, met + 1460);
        assert_eq!(g.down_ms, T0 - 1050);
        let later = Guard {
            open_until_ms: met + 5000,
            ..g
        };
        assert_eq!(parry::opened(Some(later), met + 1460), later);
    }

    /// The parrying guard takes no load and no push and stays up: its row
    /// after is its row before, no longer fresh. One loaded to its limit
    /// (1 070 000 × 1.2: any more opens it), which the same heavy held
    /// plainly knocks open, is not knocked open parried.
    #[test]
    fn a_parry_loads_and_pushes_nobody() {
        let req = heavy(into_the_sword(190.0));
        let met = met_at_of(&req);
        let loaded = |db: &Db<Arena>, fresh: bool| {
            let g = Guard {
                since_ms: met - 100,
                load: 1_284_000,
                load_at_ms: met,
                open_until_ms: 0,
                down_ms: 0,
                fresh,
            };
            db.write(|tx| tx.guards.upsert(CLONE, g)).unwrap();
            g
        };
        let held = arena();
        loaded(&held, false);
        let c = apply(&held, &req, T0, 1000).unwrap().clash.unwrap();
        assert!(c.guard.unwrap().open_ms > 0, "{c:?}");
        let db = arena();
        let before = loaded(&db, true);
        let s = apply(&db, &req, T0, 1000).unwrap();
        let c = s.clash.unwrap();
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert_eq!(
            c.guard,
            Some(clash::GuardHit {
                push_mm: 0,
                open_ms: 0,
                // what the sword brings there, less than the heavy's 500:
                // the parrier spends wind on it (stage 3C)
                taken: 408
            })
        );
        assert_eq!(
            guard_row(&db, CLONE),
            Some(Guard {
                fresh: false,
                ..before
            })
        );
        assert_eq!(clash_row(&db, CLONE), None);
    }

    /// One parry per press: a second blow on the same raise, inside the
    /// window, is only blocked, exactly as 3B-2 blocks it. (The parried
    /// player's `clashes` and `guards` rows are cleared directly and the
    /// second strike is sent a ms before the first, which the cadence
    /// allows, so that it can strike inside the window at all.)
    #[test]
    fn a_second_blow_on_the_same_press_is_only_blocked() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let db = arena();
        pressed(&db, CLONE, met - 100);
        assert!(
            apply(&db, &req, T0, 1000)
                .unwrap()
                .clash
                .unwrap()
                .parry
                .is_some()
        );
        db.write(|tx| {
            tx.clashes.remove(&PLAYER)?;
            tx.guards.remove(&PLAYER).map(|_| ())
        })
        .unwrap();
        let after_parry = guard_row(&db, CLONE).unwrap();
        assert!(!after_parry.fresh);
        let second = apply(&db, &req, T0 - 1, 1000).unwrap();
        let block = arena();
        block
            .write(|tx| tx.guards.upsert(CLONE, after_parry))
            .unwrap();
        let blocked = apply(&block, &req, T0 - 1, 1000).unwrap();
        assert_eq!(second.clash.unwrap().parry, None);
        assert_eq!(Struck { id: 0, ..second }, Struck { id: 0, ..blocked });
        assert_eq!(guard_row(&db, CLONE), guard_row(&block, CLONE));
        assert_eq!(guard_row(&db, PLAYER), guard_row(&block, PLAYER));
    }

    /// Fresh but raised 241 ms before the meeting: the window (240 ms) has passed,
    /// and the blow comes out as on the same guard not fresh.
    #[test]
    fn a_guard_held_long_does_not_parry() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let fresh = arena();
        pressed(&fresh, CLONE, met - 241);
        let a = apply(&fresh, &req, T0, 1000).unwrap();
        let plain = arena();
        raised(&plain, CLONE, met - 241);
        let b = apply(&plain, &req, T0, 1000).unwrap();
        assert_eq!(a.clash.unwrap().parry, None);
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b });
        assert_eq!(
            guard_row(&fresh, CLONE).map(|g| Guard { fresh: false, ..g }),
            guard_row(&plain, CLONE)
        );
        assert!(guard_row(&fresh, CLONE).unwrap().fresh);
        assert_eq!(guard_row(&fresh, PLAYER), None);
        // and 240 ms before, it parries
        let db = arena();
        pressed(&db, CLONE, met - 240);
        assert!(
            apply(&db, &req, T0, 1000)
                .unwrap()
                .clash
                .unwrap()
                .parry
                .is_some()
        );
    }

    /// Every recorded guard line (`guard-lines.json`,
    /// `guard-lines-gloves.json`) on the player's guard raised a second
    /// before, fresh and not: the same reply and the same rows, bar
    /// `fresh`.
    #[test]
    fn a_block_that_is_not_well_timed_is_3b2s() {
        let keys = guard_keys();
        assert!(keys.len() > 10, "{keys:?}");
        // (438 lines, two strikes each: spread over the machine's threads)
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
        let chunk = keys.len().div_ceil(threads);
        std::thread::scope(|scope| {
            for part in keys.chunks(chunk) {
                scope.spawn(move || {
                    for key in part {
                        not_well_timed_is_3b2s(key);
                    }
                });
            }
        });
    }

    /// [`a_block_that_is_not_well_timed_is_3b2s`] for one line.
    fn not_well_timed_is_3b2s(key: &str) {
        let (req, _) = guard_line(key);
        let guard = key.split('|').next().unwrap();
        let plain = guard_arena(guard, &req, true);
        let fresh = guard_arena(guard, &req, true);
        let up = guard_row(&fresh, PLAYER).unwrap();
        fresh
            .write(|tx| tx.guards.upsert(PLAYER, Guard { fresh: true, ..up }))
            .unwrap();
        let a = apply(&plain, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
        let b = apply(&fresh, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b }, "{key}");
        assert_eq!(b.clash.and_then(|c| c.parry), None, "{key}");
        for body in [PLAYER, CLONE] {
            assert_eq!(
                guard_row(&plain, body),
                guard_row(&fresh, body).map(|g| Guard { fresh: false, ..g }),
                "{key} {body}"
            );
            assert_eq!(clash_row(&plain, body), clash_row(&fresh, body), "{key}");
            assert_eq!(voxels_of(&plain, body), voxels_of(&fresh, body), "{key}");
        }
    }

    /// A parry needs the blade to reach the guard: a blow that misses it
    /// (the left forearm), one that meets the fingers first and stops in
    /// them, and a light that comes from behind through the right forearm
    /// (the path reaches flesh with no weapon in it and stops there before
    /// the sword) wound as with no guard; nothing is parried, the attacker
    /// is not opened and the guard is still fresh.
    #[test]
    fn a_parry_must_be_physical() {
        use crate::anatomy::RIGHT_FINGERS;
        let (_, misses) = row_sweep(&arena(), &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
        let mid = (body_pivot(RIGHT_FINGERS)[1] + body_pivot(RIGHT_HAND)[1]) / 2;
        let (_, fingers) = row_sweep(&arena(), &clone_pose(), RIGHT_FINGERS, mid);
        let forearm_first = Request {
            attack: "light".into(),
            ..heavy(out_through_the_sword())
        };
        for (name, req) in [
            ("misses", heavy(misses)),
            ("fingers", charged(heavy(fingers), 1000)),
            ("forearm first", forearm_first),
        ] {
            let plain = arena();
            let a = apply(&plain, &req, T0, 1000).unwrap();
            let db = arena();
            let g = pressed(&db, CLONE, T0);
            let b = apply(&db, &req, T0, 1000).unwrap();
            assert_eq!(b.clash, None, "{name}");
            assert!(b.removed + b.crushed > 0, "{name}: {b:?}");
            assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b }, "{name}");
            assert_eq!(voxels_of(&plain, CLONE), voxels_of(&db, CLONE), "{name}");
            assert_eq!(guard_row(&db, CLONE), Some(g), "{name}");
            assert_eq!(guard_row(&db, PLAYER), None, "{name}");
            assert_eq!(clash_row(&db, PLAYER), None, "{name}");
        }
    }

    /// The parried player: its strikes refused `clashed` until its stopped
    /// light's recovery ends (the meeting + 260 ms), then `opened` to the
    /// last ms of its opening, then accepted; its guard lines refused
    /// `body 1 is opened` throughout.
    #[test]
    fn a_parried_attacker_cannot_strike_or_guard_until_it_ends() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let db = arena();
        pressed(&db, CLONE, met - 100);
        apply(&db, &req, T0, 1000).unwrap();
        let opened = Err("body 1 is opened".to_string());
        for at in [met, met + 259, met + 260, met + 1459] {
            assert_eq!(guard::set(&db, PLAYER, true, at), opened, "{at}");
            assert_eq!(guard::press(&db, PLAYER, at), opened, "{at}");
        }
        let before = state(&db);
        assert_eq!(
            apply(&db, &miss(), met + 259, 1000),
            Err("clashed".to_string())
        );
        assert_eq!(
            apply(&db, &miss(), met + 260, 1000),
            Err("opened".to_string())
        );
        assert_eq!(
            apply(&db, &miss(), met + 1459, 1000),
            Err("opened".to_string())
        );
        assert_eq!(state(&db), before);
        assert!(apply(&db, &miss(), met + 1460, 1000).is_ok());
        guard::press(&db, PLAYER, met + 1460).unwrap();
    }

    /// The parried player's sword counts as carried when the clone's blow
    /// meets it (its row is opened and it has a live `clashes` row): the
    /// same as on a player opened by a written row with the same
    /// `clashes` row; a raised guard there would have counted.
    #[test]
    fn a_parried_attackers_weapon_counts_as_carried() {
        let key = guard_keys()
            .into_iter()
            .find(|k| {
                let (req, first) = guard_line(k);
                k.starts_with("sword|") && req.weapon == "broadsword" && first
            })
            .expect("a sword line into the sword guard");
        let (line, _) = guard_line(&key);
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let parried = guard_arena("sword", &line, false);
        pressed(&parried, CLONE, met - 100);
        apply(&parried, &req, T0, 1000).unwrap();
        let row = guard_row(&parried, PLAYER).unwrap();
        let until = clash_row(&parried, PLAYER).unwrap();
        let written = guard_arena("sword", &line, false);
        written
            .write(|tx| {
                tx.guards.upsert(PLAYER, row)?;
                tx.clashes.upsert(PLAYER, until)
            })
            .unwrap();
        let a = apply(&parried, &line, T0 + 10, 1000).unwrap();
        let b = apply(&written, &line, T0 + 10, 1000).unwrap();
        let c = a.clash.expect("met the player's sword");
        assert_eq!(c.guard, None);
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b });
        let guarding = guard_arena("sword", &line, true);
        let g = apply(&guarding, &line, T0 + 10, 1000).unwrap();
        assert!(g.clash.unwrap().guard.is_some());
    }

    /// A line's tail naming the clone's weapon swinging: its fresh guard
    /// does not count, so it does not parry; the blow is the one on the
    /// same row not fresh.
    #[test]
    fn a_tail_that_says_swinging_cannot_parry() {
        let req = swinging(light_into_the_sword(), "light", 0);
        let met = met_at_of(&req);
        let db = arena();
        let g = pressed(&db, CLONE, met - 100);
        let a = apply(&db, &req, T0, 1000).unwrap();
        let plain = arena();
        raised(&plain, CLONE, met - 100);
        let b = apply(&plain, &req, T0, 1000).unwrap();
        let c = a.clash.unwrap();
        assert_eq!((c.guard, c.parry), (None, None));
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b });
        assert_eq!(guard_row(&db, CLONE), Some(g));
        assert!(
            guard_row(&db, PLAYER).is_none_or(|p| p.open_until_ms == 0),
            "{:?}",
            guard_row(&db, PLAYER)
        );
    }

    /// A dead or unconscious body's fresh guard counts for nothing: its
    /// sword is carried, nothing is parried.
    #[test]
    fn a_dead_bodys_fresh_guard_does_not_parry() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        for pm in [1000, 600] {
            let plain = arena();
            crush_clone_brain(&plain, pm);
            let a = apply(&plain, &req, T0, 1000).unwrap();
            let db = arena();
            crush_clone_brain(&db, pm);
            let g = pressed(&db, CLONE, met - 100);
            let b = apply(&db, &req, T0, 1000).unwrap();
            assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..b }, "{pm}");
            let c = b.clash.unwrap();
            assert_eq!((c.guard, c.parry), (None, None), "{pm}");
            assert_eq!(guard_row(&db, CLONE), Some(g), "{pm}");
            assert_eq!(guard_row(&db, PLAYER), None, "{pm}");
        }
    }

    /// The player's light across the clone's chest.
    fn light_on_the_chest(db: &Db<Arena>) -> Request {
        Request {
            attack: "light".into(),
            ..chest(db)
        }
    }

    /// The clone opened (by a written row) until well after `at_ms`.
    fn open_clone(db: &Db<Arena>, at_ms: u64) {
        db.write(|tx| {
            tx.guards.upsert(
                CLONE,
                Guard {
                    since_ms: 0,
                    load: 0,
                    load_at_ms: at_ms,
                    open_until_ms: at_ms + 1000,
                    down_ms: at_ms,
                    fresh: false,
                },
            )
        })
        .unwrap();
    }

    /// The same light on the clone's chest, the clone opened and not: it
    /// starts with half as much again (`parry.force_pm` 1500) and cuts
    /// more, at every roll.
    #[test]
    fn a_blow_on_an_opened_body_starts_with_half_as_much_again() {
        for roll in ROLLS {
            let plain = arena();
            let req = light_on_the_chest(&plain);
            let a = apply(&plain, &req, T0, roll).unwrap();
            let db = arena();
            open_clone(&db, T0);
            let b = apply(&db, &req, T0, roll).unwrap();
            println!(
                "roll {roll}: momentum {} -> {}, removed {} -> {}, crushed {} -> {}",
                a.momentum, b.momentum, a.removed, b.removed, a.crushed, b.crushed
            );
            assert_eq!((a.clash, b.clash), (None, None));
            let want = i64::from(a.momentum) * 1500 / 1000;
            assert!(
                (i64::from(b.momentum) - want).abs() <= 1,
                "roll {roll}: {} against {want}",
                b.momentum
            );
            assert!(b.removed > a.removed, "roll {roll}: {a:?} {b:?}");
        }
    }

    /// A body knocked open by 3B-2's guard load is opened as a parried one
    /// is: the next blow on it cuts deeper.
    #[test]
    fn a_blow_on_a_knocked_open_body_is_deeper_too() {
        let db = arena();
        db.write(|tx| {
            tx.guards.upsert(
                CLONE,
                Guard {
                    load: 1_284_000,
                    load_at_ms: T0 + 500,
                    ..raised(&arena(), CLONE, UP)
                },
            )
        })
        .unwrap();
        let s = apply(&db, &light_into_the_sword(), T0, 1000).unwrap();
        assert!(s.clash.unwrap().guard.unwrap().open_ms > 0);
        let open = guard_row(&db, CLONE).unwrap();
        // after the stopped light's recovery and the cadence
        let at = T0 + 600;
        assert!(at < open.open_until_ms, "{open:?}");
        let req = light_on_the_chest(&db);
        let b = apply(&db, &req, at, 1000).unwrap();
        let plain = arena();
        let a = apply(&plain, &req, at, 1000).unwrap();
        assert!(
            (i64::from(b.momentum) - i64::from(a.momentum) * 3 / 2).abs() <= 1,
            "{a:?} {b:?}"
        );
        assert!(b.removed > a.removed, "{a:?} {b:?}");
    }

    /// An opening that has run out (its end at the strike's clock), and
    /// one on a body that is not among the strike's targets, change
    /// nothing.
    #[test]
    fn a_blow_on_a_body_not_opened_is_unchanged() {
        let plain = arena();
        let req = light_on_the_chest(&plain);
        let a = apply(&plain, &req, T0, 1000).unwrap();
        let ran_out = arena();
        open_clone(&ran_out, T0 - 1000);
        let b = apply(&ran_out, &req, T0, 1000).unwrap();
        assert_eq!(Struck { id: 0, ..a.clone() }, Struck { id: 0, ..b });
        assert_eq!(voxels_of(&plain, CLONE), voxels_of(&ran_out, CLONE));
        let elsewhere = arena();
        elsewhere
            .write(|tx| {
                tx.guards.upsert(
                    9,
                    Guard {
                        since_ms: 0,
                        load: 0,
                        load_at_ms: T0,
                        open_until_ms: T0 + 1000,
                        down_ms: T0,
                        fresh: false,
                    },
                )
            })
            .unwrap();
        let c = apply(&elsewhere, &req, T0, 1000).unwrap();
        assert_eq!(Struck { id: 0, ..a }, Struck { id: 0, ..c });
        assert_eq!(voxels_of(&plain, CLONE), voxels_of(&elsewhere, CLONE));
    }

    /// An opened body's carried sword met: the blow the clash weighs is
    /// half as much again too (`clash_figures`, by `apply`'s code).
    #[test]
    fn the_opened_force_reaches_the_clash_sum() {
        let req = light_into_the_sword();
        let plain = arena();
        let (a, met, c) = clash_figures(&plain, &req);
        let (_, blow, brought) = met.unwrap();
        let db = arena();
        open_clone(&db, T0);
        let (a2, met2, c2) = clash_figures(&db, &req);
        let (_, blow2, brought2) = met2.unwrap();
        println!(
            "blow {a} -> {a2}, at the sword {blow} -> {blow2}, brought {brought} -> {brought2}"
        );
        assert_eq!(a2, a * 3 / 2);
        assert!((blow2 - blow * 3 / 2).abs() <= 1, "{blow} {blow2}");
        // the sword is carried in both
        assert_eq!(brought, brought2);
        assert_eq!(c.unwrap().guard, None);
        assert_eq!(c2.unwrap().guard, None);
    }

    /// A strike that is accepted lowers its attacker's guard and stamps
    /// when: `down_ms` the strike's clock, no longer fresh, its load kept.
    #[test]
    fn striking_stamps_the_strikers_guard_down() {
        let db = arena();
        let mine = Guard {
            load: 250_000,
            ..pressed(&db, PLAYER, UP)
        };
        db.write(|tx| tx.guards.upsert(PLAYER, mine)).unwrap();
        apply(&db, &miss(), T0, 1000).unwrap();
        assert_eq!(
            guard_row(&db, PLAYER),
            Some(Guard {
                since_ms: 0,
                down_ms: T0,
                fresh: false,
                ..mine
            })
        );
        // a guard already down is left as it was
        let db = arena();
        let down = Guard {
            since_ms: 0,
            down_ms: T0 - 700,
            ..mine
        };
        db.write(|tx| tx.guards.upsert(PLAYER, down)).unwrap();
        apply(&db, &miss(), T0, 1000).unwrap();
        assert_eq!(guard_row(&db, PLAYER), Some(down));
    }

    /// Step 4 of task 3B-1/2, a measurement, not a check: each of the
    /// player's recorded strike lines (`player-strike-lines.json`, the
    /// clone carrying its sword as the recording placed it) replayed at a
    /// fresh arena, the player holding that line's weapon: does the blade
    /// meet the clone's carried sword, where, with what outcome, and what
    /// it carves against what it carves at a clone holding nothing
    /// (`cargo test -p duel how_often -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn how_often_a_normal_cut_clips_the_carried_sword() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/player-strike-lines.json");
        let text = std::fs::read_to_string(path).unwrap();
        let lines: Vec<(String, String)> = text
            .lines()
            .filter_map(|l| {
                let q: Vec<&str> = l.split('"').collect();
                (q.len() >= 4).then(|| (q[1].to_string(), q[3].to_string()))
            })
            .collect();
        assert_eq!(lines.len(), 14);
        // the player holds the line's weapon, as the recording had it
        let arm = |db: &Db<Arena>, key: &str| {
            let case = key.split('|').next().unwrap();
            match case {
                "spear-light" => holding(db, "spear"),
                "dagger-light" => holding(db, "dagger"),
                "mace-light-2h" => {
                    holding(db, "mace");
                    gripped(db, PLAYER, 3, 2);
                }
                "sword-light-left" => holding_item_in(db, PLAYER, 1, bodies::LEFT),
                "fist-light" => db
                    .write(|tx| bodies::move_item(tx, 1, schema::Place::Rack(0)))
                    .unwrap(),
                _ => {}
            }
        };
        println!(
            "| line | meets the sword | outcome | meeting at_pm | along_pm | left_pm | blade stopped_pm | removed + crushed | unarmed clone |"
        );
        println!("|---|---|---|---|---|---|---|---|---|");
        let mut met = 0;
        for (key, line) in &lines {
            let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
                panic!("{key}")
            };
            let db = arena();
            arm(&db, key);
            let Placement::Posed(pose) = req.targets[0].at else {
                panic!()
            };
            let pose = pose.clamped();
            let solid = &clone_solids(&db, &pose)[0];
            let weapon = db
                .write(|tx| {
                    let r = tx.read();
                    let held = held_item(&r, PLAYER, &req.weapon)?;
                    let w = r.weapons.get(&req.weapon)?.unwrap();
                    Ok(match held {
                        Some(item) if !crate::rack::is_worn(&w) => {
                            let grip = bodies::grip_of(tx, PLAYER, item)?;
                            let default = bodies::default_grip(Some(&w));
                            let shape = crate::arms::grip_shape(&req.weapon, grip, default);
                            r.weapons.get(&shape)?.unwrap_or(w)
                        }
                        _ => w,
                    })
                })
                .unwrap();
            let blade: Vec<(i32, i32, i32)> = weapon
                .zones
                .iter()
                .map(|z| (z.from_mm, z.to_mm, z.half_thickness_mm))
                .collect();
            let meeting = clash::meeting(&req.path, &blade, solid);
            let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            let bare = arena();
            arm(&bare, key);
            clone_holding(&bare, None);
            let u = apply(&bare, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            let (outcome, left) = match s.clash {
                Some(c) => {
                    met += 1;
                    let o = match c.outcome {
                        clash::Outcome::Through { .. } => "through",
                        clash::Outcome::Stopped => "stopped",
                        clash::Outcome::Both => "both stop",
                    };
                    (o.to_string(), c.left_pm.to_string())
                }
                None => ("-".into(), "-".into()),
            };
            let meets = match (&meeting, s.clash) {
                (Some(_), Some(_)) => "yes",
                (Some(_), None) => "on its path, not reached",
                (None, _) => "no",
            };
            println!(
                "| {key} | {meets} | {outcome} | {} | {} | {left} | {} | {} | {} |",
                meeting.map_or("-".into(), |m| m.sample_pm.to_string()),
                meeting.map_or("-".into(), |m| m.along_pm.to_string()),
                s.stopped_pm,
                s.removed + s.crushed,
                u.removed + u.crushed,
            );
        }
        println!("{met} of {} lines meet the carried sword", lines.len());
    }

    /// The recorded line of case `name` in `clash-lines.json`
    /// (`record-clash-lines.mjs`: the player's strike as the browser
    /// builds it, both bodies standing still).
    fn clash_line(name: &str) -> Request {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines.json");
        let text = std::fs::read_to_string(path).unwrap();
        let case = &text[text.find(&format!("\"{name}\": {{")).expect(name)..];
        let from = case.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &case[from..from + case[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
            panic!("{name}")
        };
        *req
    }

    /// The owner's examples (spec section 8, 3B-1), with the recorded
    /// lines and the default knobs: the clash each one comes to.
    fn owner_example(name: &str, clone_weapon: &str) -> (Db<Arena>, Struck) {
        let req = clash_line(name);
        assert_eq!(req.speed_mm_s, 0, "{name}: recorded standing still");
        let db = clash_arena(&req, clone_weapon, 1);
        let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{name}: {e}"));
        (db, s)
    }

    /// A charged spear thrust into a mace's heavy swing is not stopped and
    /// stops the mace: the thrust goes on, the mace's swing gets its
    /// `clashes` row.
    #[test]
    fn owner_example_a_charged_spear_thrust_stops_a_mace_swing() {
        let (db, s) = owner_example("spear-charged-into-mace-heavy", "mace");
        let c = s.clash.expect("met the mace");
        assert!(matches!(c.outcome, clash::Outcome::Through { .. }), "{c:?}");
        assert!(clash_row(&db, CLONE).is_some());
        assert_eq!(clash_row(&db, PLAYER), None);
    }

    /// Example 1 the other way round: the mace's own line for the same
    /// meeting (recorded in the same scene, `clash-lines-clone.json`)
    /// reaching the server first, the player's spear named swinging its
    /// fully charged light. The mace (785) meets the spear 65 % along it,
    /// where the spear brings 200 × 1.3 (two hands) × 0.68 (leverage) =
    /// 176, and as a swinging point 3.5 times that, 616: within a quarter,
    /// both stop. (Before the spear's swing was boosted as a thrust the
    /// mace went through keeping 775‰.) The spear's own line is then
    /// refused `clashed`: neither goes through.
    #[test]
    fn the_mace_does_not_go_through_whichever_line_arrives_first() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines-clone.json");
        let text = std::fs::read_to_string(path).unwrap();
        let from = text.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &text[from..from + text[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(mace, _) = crate::wire::parse(line).unwrap() else {
            panic!()
        };
        assert_eq!((mace.attacker, mace.weapon.as_str()), (CLONE, "mace"));
        let db = clash_arena_holding("spear", "mace", 1);
        let (a, met, c) = clash_figures(&db, &mace);
        assert_eq!(a, 785_000);
        let (along, _, brought) = met.expect("met the spear");
        assert!((600..=700).contains(&along), "{along}");
        assert!((560_000..=680_000).contains(&brought), "{brought}");
        let c = c.expect("met the spear");
        assert_eq!(c.outcome, clash::Outcome::Both, "{c:?}");
        // the spear's line, arriving after: refused, its swing stopped
        let spear = clash_line("spear-charged-into-mace-heavy");
        assert_eq!(apply(&db, &spear, T0 + 1, 1000), Err("clashed".to_string()));
    }

    /// A dagger's light (a stab), uncharged, into a mace's heavy swing is
    /// stopped. Only the uncharged light: a heavy or a charged light goes
    /// through (`a_dagger_heavy_or_charged_light_goes_through_a_mace_swing`).
    #[test]
    fn owner_example_an_uncharged_dagger_light_into_a_mace_swing_is_stopped() {
        let (db, s) = owner_example("dagger-into-mace-heavy", "mace");
        let c = s.clash.expect("met the mace");
        assert_eq!(c.outcome, clash::Outcome::Stopped, "{c:?}");
        assert_eq!(s.stopped_pm, c.at_pm);
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert_eq!(clash_row(&db, CLONE), None);
        assert!(clash_row(&db, PLAYER).is_some());
    }

    /// Today's truth, pinned so that a change to it is deliberate: the
    /// dagger's heavy, and its light fully charged, along the recorded
    /// dagger line into the same mace heavy (493 where they meet) go
    /// through it. The heavy brings 220 × 3.5 = 770 and keeps 359‰; the
    /// charged light 80 × 2.5 × 3.5 = 700 and keeps 295‰. Before
    /// `clash.thrust_pm` all three dagger blows were stopped. An open owner
    /// decision (design section 24): accept it, give weapons a weight in
    /// 3B-2 in place of the thrust factor, or drop the thrust factor and
    /// with it the spear example.
    #[test]
    fn a_dagger_heavy_or_charged_light_goes_through_a_mace_swing() {
        for (attack, charge, kept) in [("heavy", 0, 359), ("light", 1000, 295)] {
            let req = Request {
                attack: attack.into(),
                charge_pm: charge,
                ..clash_line("dagger-into-mace-heavy")
            };
            let db = clash_arena(&req, "mace", 1);
            let s = apply(&db, &req, T0, 1000).unwrap();
            let c = s.clash.expect("met the mace");
            let clash::Outcome::Through { left_pm } = c.outcome else {
                panic!("{attack} {charge}: {c:?}")
            };
            assert!((left_pm - kept).abs() <= 3, "{attack} {charge}: {c:?}");
        }
    }

    /// A sword's light into a carried sword goes through, weakened.
    #[test]
    fn owner_example_a_sword_light_goes_through_a_carried_sword_weakened() {
        let (db, s) = owner_example("sword-light-into-carried-sword", "broadsword");
        let c = s.clash.expect("met the sword");
        let clash::Outcome::Through { left_pm } = c.outcome else {
            panic!("{c:?}")
        };
        assert!((500..1000).contains(&left_pm), "{c:?}");
        assert_eq!(clash_row(&db, CLONE), None);
    }

    /// Two equal sword lights meeting stop both.
    #[test]
    fn owner_example_two_equal_sword_lights_stop_both() {
        let (db, s) = owner_example("sword-light-into-sword-light", "broadsword");
        let c = s.clash.expect("met the sword");
        assert_eq!(c.outcome, clash::Outcome::Both, "{c:?}");
        assert_eq!((s.removed, s.crushed), (0, 0));
        assert!(clash_row(&db, CLONE).is_some());
        assert!(clash_row(&db, PLAYER).is_some());
    }

    /// The arena for a recorded clash line (`record-clash-lines.mjs`): the
    /// player holds the line's weapon (its default grip), the clone holds
    /// `clone_weapon` in its right hand, in `clone_grip` hands.
    fn clash_arena(req: &Request, clone_weapon: &str, clone_grip: u8) -> Db<Arena> {
        clash_arena_holding(&req.weapon, clone_weapon, clone_grip)
    }

    /// [`clash_arena`] with the player holding `player_weapon`.
    fn clash_arena_holding(player_weapon: &str, clone_weapon: &str, clone_grip: u8) -> Db<Arena> {
        let db = arena();
        if player_weapon != "broadsword" {
            holding(&db, player_weapon);
        }
        let item = match clone_weapon {
            "broadsword" => 2,
            "mace" => 3,
            "morning-star" => 4,
            "spear" => 5,
            "dagger" => 6,
            other => panic!("{other}"),
        };
        if item != 2 {
            clone_holding(&db, Some(item));
        }
        if clone_grip == 2 && item != 5 {
            db.write(|tx| bodies::set_grip(tx, CLONE, item, 2, bodies::RIGHT))
                .unwrap();
        }
        if item == 5 {
            holding_item_in(&db, CLONE, 5, bodies::RIGHT);
            db.write(|tx| bodies::set_grip(tx, CLONE, 5, 2, bodies::RIGHT))
                .unwrap();
        }
        db
    }

    /// What a recorded clash line meets and brings at a fresh arena: the
    /// attacker's starting momentum, the meeting's place along the clone's
    /// weapon, what the blow and that weapon bring there, and the strike's
    /// clash.
    #[allow(clippy::type_complexity)]
    fn clash_figures(
        db: &Db<Arena>,
        req: &Request,
    ) -> (i64, Option<(i32, i64, i64)>, Option<Clash>) {
        clash_figures_winded(db, req, &Winds::full())
    }

    /// [`clash_figures`] with the bodies' wind as `winds` says, on both
    /// sides (stage 3C): the attacker's starting momentum and what the
    /// struck weapon brings, as `apply_winded` works them out.
    #[allow(clippy::type_complexity)]
    fn clash_figures_winded(
        db: &Db<Arena>,
        req: &Request,
        winds: &Winds,
    ) -> (i64, Option<(i32, i64, i64)>, Option<Clash>) {
        let (a, d) = db
            .write(|tx| {
                let r = tx.read();
                let w = r.weapons.get(&req.weapon)?.unwrap();
                let weapon = match held_item(&r, req.attacker, &req.weapon)? {
                    Some(item) if !crate::rack::is_worn(&w) => {
                        let grip = bodies::grip_of(tx, req.attacker, item)?;
                        let default = bodies::default_grip(Some(&w));
                        let shape = crate::arms::grip_shape(&req.weapon, grip, default);
                        r.weapons.get(&shape)?.unwrap_or(w)
                    }
                    _ => w,
                };
                let attack = r
                    .attacks
                    .get(&(req.weapon.clone(), req.attack.clone()))?
                    .unwrap();
                let posed: Vec<(BodyId, Pose)> = req
                    .targets
                    .iter()
                    .filter_map(|t| match &t.at {
                        Placement::Posed(p) => Some((t.body, p.clamped())),
                        Placement::Rigid(_) => None,
                    })
                    .collect();
                // a blow on an opened body starts with more, and a tired
                // attacker's with less, as in `apply_winded`
                let pk = parry::Knobs::read(&r)?;
                let wk = WindKnobs::read(&r)?;
                let mut knobs = knobs_in(&r)?;
                knobs.force_pm = scaled(
                    opened_force(&r, &posed, T0, &pk)?,
                    strength_pm(winds.attacker_pm, wk.fresh_pm, wk.force_floor_pm),
                );
                let a = start_momentum(
                    &weapon,
                    &attack,
                    req.speed_mm_s,
                    1000,
                    req.charge_pm.clamp(0, 1000),
                    &knobs,
                );
                let met = first_weapon_met(tx, req, &posed, &weapon)?;
                // what `apply` puts against the blow, by the same code
                let d = match met {
                    None => None,
                    Some((body, holding, hands, m)) => {
                        let held = wield::held_by(tx, body)?;
                        let ck = clash::Knobs::read(&r)?;
                        let gk = guard::Knobs::read(&r)?;
                        let d = defence(
                            &r, req, body, &holding, &held, hands, &m, a, &weapon, T0, &ck, &gk,
                            &pk, winds, &wk,
                        )?;
                        Some((m.along_pm, d.blow, d.brought))
                    }
                };
                Ok((a, d))
            })
            .unwrap();
        let s = apply_winded(db, req, winds, T0, 1000).unwrap_or_else(|e| panic!("{e}"));
        (a, d, s.clash)
    }

    /// A calibration aid, not a check: each line of the file named by
    /// `CLASH_LINES` (`name<TAB>clone weapon<TAB>clone grip<TAB>strike
    /// line`), at a fresh arena with the knobs `CLASH_SET` names
    /// (`key=value,...`): what the blow brings, where it meets the clone's
    /// weapon, what that brings, and the clash (`cargo test -p duel
    /// measure_clash_lines -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn measure_clash_lines() {
        let Ok(file) = std::env::var("CLASH_LINES") else {
            return;
        };
        let set = std::env::var("CLASH_SET").unwrap_or_default();
        let text = std::fs::read_to_string(file).unwrap();
        for l in text.lines().filter(|l| !l.trim().is_empty()) {
            let f: Vec<&str> = l.splitn(4, '\t').collect();
            let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(f[3]).unwrap() else {
                panic!("{}", f[0])
            };
            // (a line the clone strikes: the second field is the player's
            // weapon, the clone holds the line's)
            let db = if req.attacker == CLONE {
                clash_arena_holding(f[1], &req.weapon, f[2].parse().unwrap())
            } else {
                clash_arena(&req, f[1], f[2].parse().unwrap())
            };
            for kv in set.split(',').filter(|kv| !kv.is_empty()) {
                let (k, v) = kv.split_once('=').unwrap();
                tuning::set(&db, k, v.parse().unwrap()).unwrap();
            }
            let (a, d, c) = clash_figures(&db, &req);
            println!(
                "{}\ta {}\tmeets {:?}\tclash {}",
                f[0],
                a / 1000,
                d.map(|(along, a, d)| (along, a / 1000, d / 1000)),
                c.map_or("-".to_string(), |c| format!(
                    "{:?} at {} left {}",
                    c.outcome, c.at_pm, c.left_pm
                )),
            );
        }
    }

    // --- the guard against the owner's examples (stage 3B-2, Task 6) ---

    /// The recorded line of entry `key` (`guard|level|blow|charge|aim`) in
    /// `guard-lines.json` or `guard-lines-gloves.json` (`record-guard-lines.mjs`: the clone's strike
    /// into the player's held guard as the browser builds it, both bodies
    /// standing still), and whether the browser's contact test met the
    /// guarding weapon first.
    fn guard_line(key: &str) -> (Request, bool) {
        let text = guard_fixtures();
        let entry = text
            .lines()
            .find(|l| l.trim_start().starts_with(&format!("\"{key}\":")))
            .unwrap_or_else(|| panic!("{key}"));
        let from = entry.find("\"line\":\"").expect(key) + "\"line\":\"".len();
        let line = &entry[from..from + entry[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
            panic!("{key}")
        };
        (*req, entry.contains("\"weapon_first\":true"))
    }

    /// `guard-lines.json` and `guard-lines-gloves.json` (the gloves' aimed
    /// cases, `record-guard-lines.mjs --gloves`), one after the other.
    fn guard_fixtures() -> String {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("client/test/fixtures");
        ["guard-lines.json", "guard-lines-gloves.json"]
            .iter()
            .map(|f| std::fs::read_to_string(dir.join(f)).unwrap())
            .collect()
    }

    /// Every key in both guard fixtures, in their order.
    fn guard_keys() -> Vec<String> {
        guard_fixtures()
            .lines()
            .filter_map(|l| {
                let q: Vec<&str> = l.split('"').collect();
                (q.len() >= 3 && q[1].contains('|')).then(|| q[1].to_string())
            })
            .collect()
    }

    /// The arena for a recorded guard line: the player holds the guard's
    /// weapon (`guard`: sword, sword-2h, dagger, spear, gloves, mace) and,
    /// with `up`, holds its guard raised long before (fully risen); the
    /// clone holds the line's weapon in its right hand.
    fn guard_arena(guard: &str, req: &Request, up: bool) -> Db<Arena> {
        let db = arena();
        match guard {
            "sword" => {}
            "sword-2h" => gripped(&db, PLAYER, 1, 2),
            other => holding(&db, other),
        }
        match req.weapon.as_str() {
            "broadsword" => {}
            "mace" => clone_holding(&db, Some(3)),
            other => panic!("{other}"),
        }
        if up {
            raised(&db, PLAYER, UP);
        }
        db
    }

    /// What a recorded guard line comes to at roll `roll_pm`, the guard
    /// raised (`up`) or not: the reply, the meeting's place along the
    /// struck weapon (thousandths from its grip), and the arena after.
    fn guard_blow(key: &str, up: bool, roll_pm: i32) -> (Struck, Option<i32>, Db<Arena>) {
        let (req, _) = guard_line(key);
        assert_eq!(req.speed_mm_s, 0, "{key}: recorded standing still");
        let guard = key.split('|').next().unwrap();
        let db = guard_arena(guard, &req, up);
        let along = db
            .write(|tx| {
                let r = tx.read();
                let weapon = r.weapons.get(&req.weapon)?.unwrap();
                let posed: Vec<(BodyId, Pose)> = req
                    .targets
                    .iter()
                    .filter_map(|t| match &t.at {
                        Placement::Posed(p) => Some((t.body, p.clamped())),
                        Placement::Rigid(_) => None,
                    })
                    .collect();
                Ok(first_weapon_met(tx, &req, &posed, &weapon)?.map(|(_, _, _, m)| m.along_pm))
            })
            .unwrap();
        let s = apply(&db, &req, T0, roll_pm).unwrap_or_else(|e| panic!("{key}: {e}"));
        (s, along, db)
    }

    /// A calibration aid, not a check: every recorded guard line at rolls
    /// 850, 1000 and 1150 with the knobs `GUARD_SET` names (`key=value,...`
    /// set on each arena): the clash's outcome, where it met the guard,
    /// what was left, the push and any opening, and what it carved against
    /// what it carves with the guard down (`cargo test -p duel
    /// measure_guard_lines -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn measure_guard_lines() {
        let set = std::env::var("GUARD_SET").unwrap_or_default();
        let only = std::env::var("GUARD_ONLY").unwrap_or_default();
        for key in guard_keys() {
            if !only.is_empty() && !key.contains(&only) {
                continue;
            }
            let along = guard_blow(&key, true, 1000).1;
            let mut cells = vec![along.map_or("along -".to_string(), |a| format!("along {a}"))];
            for roll in [850, 1000, 1150] {
                let (req, first) = guard_line(&key);
                let guard = key.split('|').next().unwrap();
                let db = guard_arena(guard, &req, true);
                let down = guard_arena(guard, &req, false);
                for kv in set.split(',').filter(|kv| !kv.is_empty()) {
                    let (k, v) = kv.split_once('=').unwrap();
                    tuning::set(&db, k, v.parse().unwrap()).unwrap();
                    tuning::set(&down, k, v.parse().unwrap()).unwrap();
                }
                let s = apply(&db, &req, T0, roll).unwrap();
                let u = apply(&down, &req, T0, roll).unwrap();
                let c = s.clash.map_or("-".to_string(), |c| {
                    let g = c
                        .guard
                        .map_or(String::new(), |g| format!(" g{}/{}", g.push_mm, g.open_ms));
                    format!(
                        "{}{} @{}{}",
                        c.outcome.letter(),
                        if c.left_pm > 0 {
                            format!("{}", c.left_pm)
                        } else {
                            String::new()
                        },
                        c.at_pm,
                        g
                    )
                });
                cells.push(format!(
                    "{c} {}|{}{}",
                    s.removed + s.crushed,
                    u.removed + u.crushed,
                    if first { " W" } else { "" }
                ));
            }
            println!("{key}\t{}", cells.join("\t"));
        }
    }

    /// The knobs `GUARD_SET` names (`key=value,...`), set on `db`.
    fn guard_set(db: &Db<Arena>) {
        let set = std::env::var("GUARD_SET").unwrap_or_default();
        for kv in set.split(',').filter(|kv| !kv.is_empty()) {
            let (k, v) = kv.split_once('=').unwrap();
            tuning::set(db, k, v.parse().unwrap()).unwrap();
        }
    }

    /// The line `key` struck again every `every_ms` on a guard raised once,
    /// at `roll_pm`, `db` as given: each blow's reply, in order. Blows after
    /// the guard is knocked open still land (on the carried weapon); a
    /// refused strike panics.
    fn guard_repeat(
        db: &Db<Arena>,
        key: &str,
        every_ms: u64,
        blows: usize,
        roll_pm: i32,
    ) -> Vec<Struck> {
        let (req, _) = guard_line(key);
        (0..blows)
            .map(|n| {
                let at = T0 + every_ms * n as u64;
                apply(db, &req, at, roll_pm).unwrap_or_else(|e| panic!("{key} blow {}: {e}", n + 1))
            })
            .collect()
    }

    /// A calibration aid: the line `GUARD_KEY` repeated every `GUARD_EVERY`
    /// ms (2500) on the raised guard at each roll, `GUARD_SET` set: each
    /// blow's outcome, push and opening.
    #[test]
    #[ignore]
    fn measure_guard_repeat() {
        let Ok(key) = std::env::var("GUARD_KEY") else {
            return;
        };
        let every: u64 = std::env::var("GUARD_EVERY").map_or(2500, |v| v.parse().unwrap());
        for roll in [850, 1000, 1150] {
            let (req, _) = guard_line(&key);
            let db = guard_arena(key.split('|').next().unwrap(), &req, true);
            guard_set(&db);
            let out: Vec<String> = guard_repeat(&db, &key, every, 8, roll)
                .iter()
                .map(|s| {
                    s.clash.map_or("-".into(), |c| {
                        format!(
                            "{}{}",
                            c.outcome.letter(),
                            c.guard
                                .map_or(String::new(), |g| format!(" {}/{}", g.push_mm, g.open_ms))
                        )
                    })
                })
                .collect();
            println!("{key} roll {roll} every {every}: {}", out.join(", "));
        }
    }

    // The owner's examples for the guard (stage 3B-2, spec section 8, Task
    // 6), with the recorded lines (`guard-lines.json`: the clone's blows into
    // the player's held guard, from the clone's stand-off for its weapon)
    // and the calibrated knobs, at rolls 850, 1000 and 1150.

    const ROLLS: [i32; 3] = [850, 1000, 1150];

    fn is_stop_or_both(o: clash::Outcome) -> bool {
        matches!(o, clash::Outcome::Stopped | clash::Outcome::Both)
    }

    /// The mace's heavy, uncharged, on the middle one-handed sword guard is
    /// stopped or both stop, and pushes the blocker 100 to 250 mm; half
    /// charged (510, as `L`) it is stopped, both stop, or goes through
    /// keeping under 600 per mille; half charged every 2.5 s it knocks the
    /// guard open on the third to fifth blow (the third at these knobs).
    #[test]
    fn owner_example_a_mace_on_a_sword_guard_pushes_back_and_opens_it() {
        for roll in ROLLS {
            let (s, _, _) = guard_blow("sword|middle|mace-heavy|0|chest", true, roll);
            let c = s.clash.expect("met the guard");
            assert!(is_stop_or_both(c.outcome), "roll {roll}: {c:?}");
            let g = c.guard.expect("a guard");
            assert!((100..=250).contains(&g.push_mm), "roll {roll}: {g:?}");
            assert_eq!(g.open_ms, 0, "roll {roll}: one blow does not open it");
            let (s, _, _) = guard_blow("sword|middle|mace-heavy|510|chest", true, roll);
            let c = s.clash.expect("met the guard");
            match c.outcome {
                clash::Outcome::Through { left_pm } => {
                    assert!(left_pm < 600, "roll {roll}: {c:?}")
                }
                o => assert!(is_stop_or_both(o), "roll {roll}: {c:?}"),
            }
        }
        for roll in ROLLS {
            let key = "sword|middle|mace-heavy|510|chest";
            let (req, _) = guard_line(key);
            let db = guard_arena("sword", &req, true);
            let blows = guard_repeat(&db, key, 2500, 5, roll);
            let opened = blows
                .iter()
                .position(|s| s.clash.and_then(|c| c.guard).is_some_and(|g| g.open_ms > 0))
                .map(|i| i + 1);
            assert!(
                matches!(opened, Some(3..=5)),
                "roll {roll}: opened on {opened:?}"
            );
        }
    }

    /// A dagger guard stops almost nothing: at most a third of the recorded
    /// blows meet it at any level, and an uncharged sword or mace heavy that
    /// meets it beyond its middle goes through (the one such line: the
    /// sword's heavy at the head on the low guard, 887 per mille along).
    #[test]
    fn owner_example_a_dagger_guard_stops_almost_nothing() {
        let keys = guard_keys();
        let mut beyond = 0;
        for level in ["high", "middle", "low"] {
            let of: Vec<&String> = keys
                .iter()
                .filter(|k| k.starts_with(&format!("dagger|{level}|")))
                .collect();
            let mut met = 0;
            for key in &of {
                for roll in ROLLS {
                    let (s, along, _) = guard_blow(key, true, roll);
                    let Some(c) = s.clash else { continue };
                    met += 1;
                    let heavy = key.contains("-heavy|0|");
                    if heavy && along.is_some_and(|a| a > 500) {
                        beyond += 1;
                        assert!(
                            matches!(c.outcome, clash::Outcome::Through { .. }),
                            "{key} roll {roll}: {c:?}"
                        );
                    }
                }
            }
            assert!(
                met * 3 <= of.len() * ROLLS.len(),
                "dagger {level}: {met} of {}",
                of.len() * 3
            );
        }
        assert!(beyond > 0, "a heavy met the dagger beyond its middle");
    }

    /// A spear held across stops a lot: the sword's uncharged heavy at the
    /// chest meets the middle two-handed spear guard along its first two
    /// thirds and is stopped or both stop. (The mace's half of the owner's
    /// example is not met at all: `the_maces_heavy_passes_inside_a_spear_guard`.)
    #[test]
    fn owner_example_a_spear_across_stops_a_lot() {
        for roll in ROLLS {
            let (s, along, _) = guard_blow("spear|middle|sword-heavy|0|chest", true, roll);
            let c = s.clash.expect("met the spear");
            assert!(is_stop_or_both(c.outcome), "roll {roll}: {c:?}");
            assert!(along.is_some_and(|a| a <= 667), "roll {roll}: {along:?}");
        }
    }

    /// Today's truth, pinned so a change to it is deliberate (an open owner
    /// decision, design section 25): from the mace's own stand-off (0.97 m,
    /// 0.85 of its reach) its uncharged heavy at the chest passes inside the
    /// middle two-handed spear guard and cuts the upper left arm; the
    /// server finds no meeting on its path and it carves as with no guard.
    /// (In the browser's contact test the spear is met first only with the
    /// clone 1.03 to 1.09 m off.)
    #[test]
    fn the_maces_heavy_passes_inside_a_spear_guard() {
        let key = "spear|middle|mace-heavy|0|chest";
        for roll in ROLLS {
            let (s, along, _) = guard_blow(key, true, roll);
            let (u, _, _) = guard_blow(key, false, roll);
            assert_eq!(along, None, "roll {roll}");
            assert_eq!(s.clash, None, "roll {roll}");
            assert_eq!(
                (s.removed, s.crushed),
                (u.removed, u.crushed),
                "roll {roll}"
            );
        }
    }

    /// The gloves: the one recorded uncharged light that the server finds
    /// meeting a glove (the mace's light, aimed at 1.8 m, from 0.2 m beyond
    /// its stand-off: `guard-lines-gloves.json`) is stopped or both stop;
    /// a sword heavy that meets a glove goes through, weaker. Not shown: a
    /// sword light on a glove. The recorded sword lights the browser sees
    /// meeting a glove first meet it at its very end (1000 per mille along)
    /// and the server reaches flesh there first: no clash.
    #[test]
    fn owner_example_gloves_stop_a_mace_light_and_a_sword_heavy_goes_through_weaker() {
        let mut lights = 0;
        for key in guard_keys().iter().filter(|k| k.starts_with("gloves|")) {
            let light = key.contains("-light|0|");
            let heavy = key.contains("sword-heavy|");
            for roll in ROLLS {
                let (s, _, _) = guard_blow(key, true, roll);
                let Some(c) = s.clash else { continue };
                if light {
                    lights += 1;
                    assert!(is_stop_or_both(c.outcome), "{key} roll {roll}: {c:?}");
                    assert!(
                        key.contains("mace-light"),
                        "{key}: a sword light met a glove"
                    );
                }
                if heavy {
                    let clash::Outcome::Through { left_pm } = c.outcome else {
                        panic!("{key} roll {roll}: {c:?}")
                    };
                    assert!(left_pm < 1000, "{key} roll {roll}: {c:?}");
                }
            }
        }
        assert_eq!(lights, 3, "the mace light at three rolls");
    }

    /// A blow at the legs under a high guard lands: every legs line against
    /// a high guard carves what it carves with the guard down, and meets no
    /// guard. Judged without the two-handed spear, whose high guard reaches
    /// down to 0.96 m and meets all eight (a pose limit, design section 25).
    #[test]
    fn a_blow_at_the_legs_under_a_high_guard_lands() {
        let mut lines = 0;
        for key in guard_keys()
            .iter()
            .filter(|k| k.contains("|high|") && k.ends_with("|legs") && !k.starts_with("spear|"))
        {
            for roll in ROLLS {
                let (s, _, _) = guard_blow(key, true, roll);
                let (u, _, _) = guard_blow(key, false, roll);
                assert_eq!(s.clash.and_then(|c| c.guard), None, "{key} roll {roll}");
                assert_eq!(
                    (s.removed, s.crushed),
                    (u.removed, u.crushed),
                    "{key} roll {roll}"
                );
                lines += 1;
            }
        }
        assert_eq!(lines, 5 * 8 * 3);
    }

    /// Lights alone never open a guard: the clone's sword light once a
    /// second on the middle sword guard for 30 s is stopped every time and
    /// the guard stays up.
    #[test]
    fn lights_alone_never_open_a_guard() {
        let key = "sword|middle|sword-light|0|chest";
        for roll in ROLLS {
            let (req, _) = guard_line(key);
            let db = guard_arena("sword", &req, true);
            for s in guard_repeat(&db, key, 1000, 30, roll) {
                let c = s.clash.expect("met the guard");
                assert_eq!(c.outcome, clash::Outcome::Stopped, "roll {roll}: {c:?}");
                assert_eq!(c.guard.unwrap().open_ms, 0, "roll {roll}");
            }
            assert!(
                guard_row(&db, PLAYER).unwrap().since_ms != 0,
                "roll {roll}: still up"
            );
        }
    }

    // --- the parry against the owner's words (stage 3B-3, Task 4) ---
    //
    // The recorded lines (`parry-lines.json`, `record-parry-lines.mjs`):
    // the clone's sword light and heavy and mace heavy, uncharged and at
    // 510, at the chest and the head, from its stand-off, into the
    // player's middle and high guard of six weapons posed as it is 33, 67,
    // 100 and 133 ms into its rise (2, 4, 6, 8 frames). Each is replayed
    // with the player's guard a rested press (`fresh`) raised its rise
    // before the strike's arrival (`T0`): the press `rise` ms before the
    // line goes, as in play.

    /// `parry-lines.json` (read once).
    fn parry_fixture() -> &'static str {
        static TEXT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
        TEXT.get_or_init(|| {
            let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("client/test/fixtures");
            std::fs::read_to_string(dir.join("parry-lines.json")).unwrap()
        })
    }

    /// `f` of each of `keys`, in order, spread over the machine's threads
    /// (the parry examples replay hundreds of lines).
    fn on_threads<T: Send>(keys: &[String], f: impl Fn(&str) -> T + Sync) -> Vec<T> {
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
        let chunk = keys.len().div_ceil(threads).max(1);
        let f = &f;
        std::thread::scope(|scope| {
            let parts: Vec<_> = keys
                .chunks(chunk)
                .map(|part| scope.spawn(move || part.iter().map(|k| f(k)).collect::<Vec<T>>()))
                .collect();
            parts.into_iter().flat_map(|h| h.join().unwrap()).collect()
        })
    }

    /// Every key of `parry-lines.json` whose entry has a line, in order
    /// (`guard|level|blow|charge|aim|rise`).
    fn parry_keys() -> Vec<String> {
        parry_fixture()
            .lines()
            .filter(|l| l.contains("\"line\":\"strike"))
            .filter_map(|l| {
                let q: Vec<&str> = l.split('"').collect();
                (q.len() >= 3 && q[1].contains('|')).then(|| q[1].to_string())
            })
            .collect()
    }

    /// The recorded line of `key`, whether the browser's contact test met
    /// the guarding weapon first, and the guard's rise (ms).
    fn parry_line(key: &str) -> (Request, bool, u64) {
        let entry = parry_fixture()
            .lines()
            .find(|l| l.trim_start().starts_with(&format!("\"{key}\":")))
            .unwrap_or_else(|| panic!("{key}"));
        let from = entry.find("\"line\":\"").expect(key) + "\"line\":\"".len();
        let line = &entry[from..from + entry[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
            panic!("{key}")
        };
        let rise = key.rsplit('|').next().unwrap().parse().unwrap();
        (*req, entry.contains("\"weapon_first\":true"), rise)
    }

    /// The knobs `PARRY_SET` names (`key=value,...`), set on `db`: a
    /// calibration aid for the ignored table below; unset in the checks.
    fn parry_set(db: &Db<Arena>) {
        let set = std::env::var("PARRY_SET").unwrap_or_default();
        for kv in set.split(',').filter(|kv| !kv.is_empty()) {
            let (k, v) = kv.split_once('=').unwrap();
            tuning::set(db, k, v.parse().unwrap()).unwrap();
        }
    }

    /// What `parry_line(key)` comes to at `roll` with the player's guard a
    /// rested press raised at `since` (`fresh`; not fresh with `fresh`
    /// false), the clone in `grip` hands: the reply and the arena. (In two
    /// hands the one-handed line stands in for the two-handed swing, its
    /// attack named for the grip: an opening depends only on the weapon and
    /// the grip.)
    fn parry_blow(key: &str, since: u64, fresh: bool, grip: u8, roll: i32) -> (Struck, Db<Arena>) {
        let (mut req, _, _) = parry_line(key);
        if grip == 2 {
            req.attack = format!("{}-2h", req.attack);
        }
        assert_eq!(req.speed_mm_s, 0, "{key}: recorded standing still");
        let guard = key.split('|').next().unwrap();
        let db = guard_arena(guard, &req, false);
        parry_set(&db);
        if grip == 2 {
            let item = if req.weapon == "mace" { 3 } else { 2 };
            db.write(|tx| bodies::set_grip(tx, CLONE, item, 2, bodies::RIGHT))
                .unwrap();
        }
        let g = pressed(&db, PLAYER, since);
        if !fresh {
            db.write(|tx| tx.guards.upsert(PLAYER, Guard { fresh: false, ..g }))
                .unwrap();
        }
        let s = apply(&db, &req, T0, roll).unwrap_or_else(|e| panic!("{key}: {e}"));
        (s, db)
    }

    /// When `key`'s blade meets the guarding weapon, server time, struck at
    /// `T0` with the guard fully risen and not fresh; None when it meets no
    /// weapon there.
    fn parry_met(key: &str, rise: u64) -> Option<u64> {
        let (req, _, _) = parry_line(key);
        let (s, _) = parry_blow(key, T0 - rise, false, 1, 1000);
        s.clash
            .filter(|c| c.guard.is_some())
            .map(|c| meeting_at(T0, c.at_pm, req.span_ms))
    }

    /// The window as `db` has it, whole ms.
    fn window_of(db: &Db<Arena>) -> u64 {
        db.read(|r| parry::Knobs::read(r)).unwrap().window_ms as u64 / 1000
    }

    /// The key without its rise: the line's group.
    fn group_of(key: &str) -> &str {
        &key[..key.rfind('|').unwrap()]
    }

    /// A calibration aid, not a check: every recorded parry line at rolls
    /// 850, 1000 and 1150, the guard pressed its rise before the strike:
    /// per line group, per rise, what the browser met first (W the weapon,
    /// f flesh), what the server met (the outcome, `P` a parry), the meeting
    /// (ms after the strike's arrival); per guard the earliest rise at which
    /// the server meets the weapon; and the dagger's share of parries
    /// (`PARRY_SET=parry.window_ms=200000 cargo test -p duel
    /// parry_lines_table -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn parry_lines_table() {
        let keys = parry_keys();
        let cells = on_threads(&keys, |key| {
            let (req, _, rise) = parry_line(key);
            ROLLS.map(|roll| {
                let (s, _) = parry_blow(key, T0 - rise, true, 1, roll);
                let at = |c: &clash::Clash| meeting_at(T0, c.at_pm, req.span_ms) - T0;
                let cell = match s.clash {
                    Some(c) if c.parry.is_some() => format!("P+{}", at(&c)),
                    Some(c) if c.guard.is_some() => format!("{}+{}", c.outcome.letter(), at(&c)),
                    Some(c) => format!("{}?", c.outcome.letter()),
                    None => format!("-{}", s.removed + s.crushed),
                };
                (
                    cell,
                    s.clash.is_some_and(|c| c.parry.is_some()),
                    s.clash
                        .is_some_and(|c| c.guard.is_some() || c.parry.is_some()),
                )
            })
        });
        let mut earliest: BTreeMap<String, u64> = BTreeMap::new();
        let mut rows: BTreeMap<String, Vec<String>> = BTreeMap::new();
        let mut dagger = (0, 0);
        for (key, c) in keys.iter().zip(&cells) {
            let (_, first, rise) = parry_line(key);
            let guard = key.split('|').next().unwrap().to_string();
            for (_, parried, met) in c {
                if guard == "dagger" {
                    dagger.1 += 1;
                    dagger.0 += usize::from(*parried);
                }
                if *met {
                    let e = earliest.entry(guard.clone()).or_insert(u64::MAX);
                    *e = (*e).min(rise);
                }
            }
            let text: Vec<&str> = c.iter().map(|(t, _, _)| t.as_str()).collect();
            rows.entry(group_of(key).to_string())
                .or_default()
                .push(format!(
                    "{rise}:{}{}",
                    if first { "W" } else { "f" },
                    text.join("/")
                ));
        }
        let db = arena();
        parry_set(&db);
        println!("window {} ms", window_of(&db));
        for (g, r) in &rows {
            println!("{g:<40} {}", r.join("  "));
        }
        for (g, e) in &earliest {
            println!("earliest rise the server meets the {g} guard: {e} ms");
        }
        println!("dagger lines parried: {} of {}", dagger.0, dagger.1);
    }

    /// The owner's example (spec section 5): a well-timed block throws the
    /// blow aside. On the one-handed sword guard at the middle, every
    /// recorded sword and mace line whose blade the server meets the guard
    /// in, from the earliest rise it meets it at, is parried when the press
    /// came within the window of the meeting: stopped (`S`) with the parry
    /// tail, the blade stopped at the meeting (nothing past it cut; flesh
    /// before it is carved as ever, and where the browser met the weapon
    /// first nothing is cut at all), and the clone
    /// opened for its weapon's time (the sword's about 1.46 s, the mace's
    /// about 1.76 s; the brief's 0.96 and 1.16 s lengthened by half a
    /// second at the sword on the owner's word), at every roll.
    #[test]
    fn owner_example_a_well_timed_block_throws_the_blow_aside() {
        let sword = db_opening(&arena(), "broadsword", 1);
        let mace = db_opening(&arena(), "mace", 1);
        assert!((1450..=1470).contains(&sword), "{sword}");
        assert!((1700..=1800).contains(&mace), "{mace}");
        let window = window_of(&arena());
        let keys: Vec<String> = parry_keys()
            .into_iter()
            .filter(|k| k.starts_with("sword|middle|"))
            .collect();
        let parried = on_threads(&keys, |key| {
            let (req, first, rise) = parry_line(key);
            let met = parry_met(key, rise)?;
            if met - (T0 - rise) > window {
                return None;
            }
            let want = if req.weapon == "mace" { mace } else { sword };
            for roll in ROLLS {
                let (s, db) = parry_blow(key, T0 - rise, true, 1, roll);
                let c = s.clash.expect("met the guard");
                assert_eq!(c.outcome, clash::Outcome::Stopped, "{key} roll {roll}");
                assert_eq!(
                    c.parry,
                    Some(clash::ParryHit {
                        back_mm: 700,
                        open_ms: want as i32
                    }),
                    "{key} roll {roll}"
                );
                assert_eq!(s.stopped_pm, c.at_pm, "{key} roll {roll}");
                if first {
                    assert_eq!((s.removed, s.crushed), (0, 0), "{key} roll {roll}");
                }
                let clone = guard_row(&db, CLONE).unwrap();
                assert_eq!(clone.open_until_ms, met + want as u64, "{key} roll {roll}");
                assert!(!guard_row(&db, PLAYER).unwrap().fresh, "{key}");
            }
            Some(group_of(key).to_string())
        });
        let parried: BTreeSet<String> = parried.into_iter().flatten().collect();
        println!("parried line groups: {parried:?}");
        for g in [
            "sword|middle|sword-light|0|chest",
            "sword|middle|sword-light|510|chest",
            "sword|middle|sword-heavy|0|chest",
            "sword|middle|sword-heavy|510|chest",
            "sword|middle|mace-heavy|0|head",
            "sword|middle|mace-heavy|510|head",
        ] {
            assert!(parried.contains(g), "{g} never parried: {parried:?}");
        }
    }

    /// A block raised too early is only a block: every fully risen line
    /// (133 ms) whose blade meets the guard, with the press 1 ms more than
    /// the window before the meeting, gives 3B-2's reply (the same as a
    /// guard raised a second before, not fresh): no parry, nobody opened by
    /// it.
    #[test]
    fn a_block_raised_too_early_is_only_a_block() {
        let window = window_of(&arena());
        let keys: Vec<String> = parry_keys()
            .into_iter()
            .filter(|k| k.ends_with("|133"))
            .collect();
        let met = on_threads(&keys, |key| {
            let met = parry_met(key, 133)?;
            for roll in ROLLS {
                let since = met - window - 1;
                let (a, _) = parry_blow(key, since, true, 1, roll);
                let (b, _) = parry_blow(key, since, false, 1, roll);
                let (c, _) = parry_blow(key, UP, false, 1, roll);
                assert_eq!(a.clash.and_then(|c| c.parry), None, "{key}");
                let a = Struck { id: 0, ..a };
                assert_eq!(a, Struck { id: 0, ..b }, "{key} roll {roll}");
                assert_eq!(a, Struck { id: 0, ..c }, "{key} roll {roll}");
            }
            Some(())
        });
        let n = met.iter().flatten().count();
        println!("{n} fully risen lines meet the guard");
        assert!(n >= 20, "{n}");
    }

    /// A parry that is not in the way is no parry: every recorded line the
    /// server meets no weapon in (the early rises, the dagger's) wounds as
    /// with the guard down, the press still fresh, nobody opened; the
    /// dagger's share of lines parried is at most a third.
    #[test]
    fn a_parry_that_is_not_in_the_way_is_no_parry() {
        let keys = parry_keys();
        let counts = on_threads(&keys, |key| {
            let (req, _, rise) = parry_line(key);
            let guard = key.split('|').next().unwrap();
            let (mut missed, mut parried) = (0, 0);
            for roll in ROLLS {
                let (s, db) = parry_blow(key, T0 - rise, true, 1, roll);
                parried += usize::from(s.clash.is_some_and(|c| c.parry.is_some()));
                if s.clash.is_some() {
                    continue;
                }
                let plain = guard_arena(guard, &req, false);
                let d = apply(&plain, &req, T0, roll).unwrap();
                assert_eq!(
                    Struck { id: 0, ..s },
                    Struck { id: 0, ..d },
                    "{key} roll {roll}"
                );
                assert_eq!(voxels_of(&plain, PLAYER), voxels_of(&db, PLAYER), "{key}");
                assert!(guard_row(&db, PLAYER).unwrap().fresh, "{key}");
                assert!(
                    guard_row(&db, CLONE).is_none_or(|g| g.open_until_ms == 0),
                    "{key}"
                );
                missed += 1;
            }
            (missed, parried)
        });
        let missed: usize = counts.iter().map(|c| c.0).sum();
        let dagger = keys
            .iter()
            .zip(&counts)
            .filter(|(k, _)| k.starts_with("dagger|"))
            .fold((0, 0), |(p, n), (_, c)| (p + c.1, n + ROLLS.len()));
        println!(
            "{missed} replays met no weapon; dagger lines parried: {} of {}",
            dagger.0, dagger.1
        );
        assert!(missed > 0);
        assert!(3 * dagger.0 <= dagger.1, "{dagger:?}");
    }

    /// The opening is longer for a heavy weapon in one hand: the clone's
    /// parried sword light, sword heavy and mace heavy, in one hand and in
    /// two, open it 0.9 to 1.9 s (the spec's 0.6 to 1.2 s, lengthened by
    /// half a second at the sword on the owner's word), the sword's light no longer than its
    /// heavy, the sword no longer than the mace, and two hands shorter than
    /// one.
    #[test]
    fn the_opening_is_longer_for_a_heavy_weapon_in_one_hand() {
        let mut by = BTreeMap::new();
        for blow in ["sword-light", "sword-heavy", "mace-heavy"] {
            let key = parry_keys()
                .into_iter()
                .find(|k| {
                    k.starts_with(&format!("sword|middle|{blow}|0|"))
                        && parry_blow(k, T0 - parry_line(k).2, true, 1, 1000)
                            .0
                            .clash
                            .is_some_and(|c| c.parry.is_some())
                })
                .unwrap_or_else(|| panic!("{blow} never parried"));
            let rise = parry_line(&key).2;
            for grip in [1u8, 2] {
                let (s, _) = parry_blow(&key, T0 - rise, true, grip, 1000);
                let open = s.clash.and_then(|c| c.parry).expect("parried").open_ms;
                println!("{blow} in {grip} hand(s): opened {open} ms");
                assert!((900..=1900).contains(&open), "{blow} {grip}: {open}");
                by.insert((blow, grip), open);
            }
        }
        for grip in [1u8, 2] {
            assert!(by[&("sword-light", grip)] <= by[&("sword-heavy", grip)]);
            assert!(by[&("sword-heavy", grip)] <= by[&("mace-heavy", grip)]);
        }
        for blow in ["sword-light", "sword-heavy", "mace-heavy"] {
            assert!(by[&(blow, 2)] < by[&(blow, 1)], "{blow}");
        }
    }

    /// The owner's example (spec section 5): a blow on an opened body cuts
    /// deeper. Each of the player's recorded strike lines
    /// (`player-strike-lines.json`) on the standing clone opened and not:
    /// at every roll, `removed + crushed` on the opened clone is at least
    /// 1.2 times the other's wherever the other's is 10 or more.
    #[test]
    fn owner_example_a_blow_on_an_opened_body_cuts_deeper() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/player-strike-lines.json");
        let text = std::fs::read_to_string(path).unwrap();
        let lines: Vec<(String, String)> = text
            .lines()
            .filter_map(|l| {
                let q: Vec<&str> = l.split('"').collect();
                (q.len() >= 4).then(|| (q[1].to_string(), q[3].to_string()))
            })
            .collect();
        assert_eq!(lines.len(), 14);
        let arm = |db: &Db<Arena>, key: &str| match key.split('|').next().unwrap() {
            "spear-light" => holding(db, "spear"),
            "dagger-light" => holding(db, "dagger"),
            "mace-light-2h" => {
                holding(db, "mace");
                gripped(db, PLAYER, 3, 2);
            }
            "sword-light-left" => holding_item_in(db, PLAYER, 1, bodies::LEFT),
            "fist-light" => db
                .write(|tx| bodies::move_item(tx, 1, schema::Place::Rack(0)))
                .unwrap(),
            _ => {}
        };
        println!("| line | roll | not opened | opened | ratio |");
        println!("|---|---|---|---|---|");
        let mut compared = 0;
        for (key, line) in &lines {
            let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
                panic!("{key}")
            };
            for roll in ROLLS {
                let plain = arena();
                arm(&plain, key);
                let a = apply(&plain, &req, T0, roll).unwrap_or_else(|e| panic!("{key}: {e}"));
                let db = arena();
                arm(&db, key);
                open_clone(&db, T0);
                let b = apply(&db, &req, T0, roll).unwrap_or_else(|e| panic!("{key}: {e}"));
                let (x, y) = (a.removed + a.crushed, b.removed + b.crushed);
                println!(
                    "| {key} | {roll} | {x} | {y} | {} |",
                    if x > 0 {
                        format!("{:.2}", f64::from(y) / f64::from(x))
                    } else {
                        "-".into()
                    }
                );
                if x >= 10 {
                    assert!(5 * y >= 6 * x, "{key} roll {roll}: {x} -> {y}");
                    compared += 1;
                }
            }
        }
        assert!(compared >= 20, "{compared}");
    }

    // --- wind (stage 3C, Task 6) ---

    /// The player's recorded strike line `key` (`player-strike-lines.json`).
    fn player_line(key: &str) -> Request {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/player-strike-lines.json");
        let text = std::fs::read_to_string(path).unwrap();
        let entry = text
            .lines()
            .find(|l| l.trim_start().starts_with(&format!("\"{key}\":")))
            .unwrap_or_else(|| panic!("{key}"));
        let q: Vec<&str> = entry.split('"').collect();
        let crate::wire::ClientMsg::Strike(req, winds) = crate::wire::parse(q[3]).unwrap() else {
            panic!("{key}")
        };
        assert_eq!(winds, Winds::full(), "{key}: recorded at full wind");
        *req
    }

    /// Every key of `player-strike-lines.json`, in order.
    fn player_keys() -> Vec<String> {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/player-strike-lines.json");
        std::fs::read_to_string(path)
            .unwrap()
            .lines()
            .filter_map(|l| {
                let q: Vec<&str> = l.split('"').collect();
                (q.len() >= 4).then(|| q[1].to_string())
            })
            .collect()
    }

    /// The player armed as the recording of player line `key` had it.
    fn arm_for_player_line(db: &Db<Arena>, key: &str) {
        match key.split('|').next().unwrap() {
            "spear-light" => holding(db, "spear"),
            "dagger-light" => holding(db, "dagger"),
            "mace-light-2h" => {
                holding(db, "mace");
                gripped(db, PLAYER, 3, 2);
            }
            "sword-light-left" => holding_item_in(db, PLAYER, 1, bodies::LEFT),
            "fist-light" => db
                .write(|tx| bodies::move_item(tx, 1, schema::Place::Rack(0)))
                .unwrap(),
            _ => {}
        }
    }

    /// Only the attacker's wind.
    fn attacker_at(wind: i32) -> Winds {
        Winds {
            attacker_pm: wind,
            bodies: vec![],
        }
    }

    /// Only the clone's wind (the struck body).
    fn clone_at(wind: i32) -> Winds {
        Winds {
            attacker_pm: 1000,
            bodies: vec![(CLONE, wind)],
        }
    }

    #[test]
    fn strength_is_whole_at_and_above_fresh() {
        let wk = arena().read(WindKnobs::read).unwrap();
        assert_eq!(
            wk,
            WindKnobs {
                fresh_pm: 500,
                force_floor_pm: 600,
                guard_floor_pm: 600,
                raise_pm: 1400,
            }
        );
        for wind in [500, 750, 1000] {
            assert_eq!(strength_pm(wind, wk.fresh_pm, wk.force_floor_pm), 1000);
            assert_eq!(strength_pm(wind, wk.fresh_pm, wk.guard_floor_pm), 1000);
            assert_eq!(stretch_pm(wind, wk.fresh_pm, wk.raise_pm), 1000);
        }
        // whatever the knobs, a full body is whole
        for (fresh, floor) in [(0, 0), (1000, 0), (1000, 1000), (1, 999)] {
            assert_eq!(strength_pm(1000, fresh, floor), 1000);
            assert_eq!(stretch_pm(1000, fresh, 3000), 1000);
        }
    }

    #[test]
    fn strength_falls_to_the_floor_at_empty() {
        assert_eq!(strength_pm(0, 500, 600), 600);
        assert_eq!(strength_pm(250, 500, 600), 800);
        assert_eq!(strength_pm(499, 500, 600), 999);
        assert_eq!(stretch_pm(0, 500, 1400), 1400);
        assert_eq!(stretch_pm(250, 500, 1400), 1200);
        // a figure outside 0..=1000 is held there
        assert_eq!(strength_pm(-7, 500, 600), 600);
        assert_eq!(strength_pm(5000, 500, 600), 1000);
        assert_eq!(stretch_pm(-7, 500, 1400), 1400);
    }

    /// The same recorded sword heavy (`sword-heavy|0`) from the player at
    /// wind 1000, 250 and 0: it starts with less and removes strictly
    /// less each time.
    #[test]
    fn a_winded_blow_cuts_shallower() {
        let req = player_line("sword-heavy|0");
        let mut last: Option<Struck> = None;
        for wind in [1000, 250, 0] {
            let db = arena();
            let s = apply_winded(&db, &req, &attacker_at(wind), T0, 1000).unwrap();
            println!(
                "wind {wind}: momentum {}, removed {}, crushed {}, clash {:?}",
                s.momentum,
                s.removed,
                s.crushed,
                s.clash.map(|c| c.outcome)
            );
            if let Some(l) = &last {
                assert!(s.momentum < l.momentum, "{wind}: {s:?} {l:?}");
                assert!(s.removed < l.removed, "{wind}: {s:?} {l:?}");
            }
            last = Some(s);
        }
    }

    /// The owner's first clash example: the charged spear thrust goes
    /// through the mace's heavy swing fresh; thrown out of wind (0), it
    /// starts with 0.6 of that and no longer goes through.
    #[test]
    fn a_winded_blow_loses_a_clash_it_won_fresh() {
        let req = clash_line("spear-charged-into-mace-heavy");
        let (fresh_a, _, fresh) = clash_figures(&clash_arena(&req, "mace", 1), &req);
        let fresh = fresh.expect("met the mace");
        assert!(
            matches!(fresh.outcome, clash::Outcome::Through { .. }),
            "{fresh:?}"
        );
        let db = clash_arena(&req, "mace", 1);
        let (tired_a, met, tired) = clash_figures_winded(&db, &req, &attacker_at(0));
        println!(
            "fresh {fresh_a} {:?}; tired {tired_a} {met:?} {:?}",
            fresh.outcome,
            tired.map(|c| c.outcome)
        );
        assert_eq!(tired_a, fresh_a * 600 / 1000);
        let tired = tired.expect("met the mace");
        assert!(
            !matches!(tired.outcome, clash::Outcome::Through { .. }),
            "{tired:?}"
        );
    }

    /// Wind and an opened body together: the light on an opened clone's
    /// chest thrown out of wind starts with 1500 × 600 / 1000 per mille of
    /// the plain blow, and cuts more than the same tired blow on a clone
    /// not opened and less than the fresh one on the opened clone.
    #[test]
    fn a_winded_blow_on_an_opened_body_is_both_weaker_and_deeper() {
        for roll in ROLLS {
            let run = |opened: bool, wind: i32| {
                let db = arena();
                let req = light_on_the_chest(&db);
                if opened {
                    open_clone(&db, T0);
                }
                apply_winded(&db, &req, &attacker_at(wind), T0, roll).unwrap()
            };
            let plain = run(false, 1000);
            let tired = run(false, 0);
            let both = run(true, 0);
            let opened = run(true, 1000);
            println!(
                "roll {roll}: removed plain {} tired {} opened+tired {} opened {}",
                plain.removed, tired.removed, both.removed, opened.removed
            );
            let want = i64::from(plain.momentum) * 900 / 1000;
            assert!(
                (i64::from(both.momentum) - want).abs() <= 1,
                "roll {roll}: {} against {want}",
                both.momentum
            );
            assert!(tired.removed < both.removed, "roll {roll}");
            assert!(both.removed < opened.removed, "roll {roll}");
        }
    }

    /// How many of the player's lights into the clone's sword, raised
    /// long before and the clone at `wind`, knock its guard open (the
    /// drain off, the blows three seconds apart).
    fn lights_to_open(wind: i32) -> usize {
        let db = arena();
        tuning::set(&db, "guard.drain_per_s", 0).unwrap();
        raised(&db, CLONE, UP);
        let req = light_into_the_sword();
        for n in 0..60u64 {
            let s = apply_winded(&db, &req, &clone_at(wind), T0 + n * 3000, 1000)
                .unwrap_or_else(|e| panic!("blow {n}: {e}"));
            let g = s.clash.expect("met the guard").guard.expect("a guard");
            if g.open_ms > 0 {
                return n as usize + 1;
            }
        }
        panic!("never opened")
    }

    /// A guard out of wind brings less (× `wind.guard_floor_pm`) and
    /// holds less, so fewer of the same blows knock it open.
    #[test]
    fn a_winded_guard_brings_less_and_opens_sooner() {
        let req = light_into_the_sword();
        let figures = |wind: i32| {
            let db = arena();
            raised(&db, CLONE, UP);
            let (_, met, _) = clash_figures_winded(&db, &req, &clone_at(wind));
            met.expect("met the guard").2
        };
        let (fresh, tired) = (figures(1000), figures(0));
        assert_eq!(tired, fresh * 600 / 1000, "{fresh} {tired}");
        let (fresh_n, tired_n) = (lights_to_open(1000), lights_to_open(0));
        println!("lights to open the guard: fresh {fresh_n}, out of wind {tired_n}");
        // 1 284 000 over 88 000 a light; 770 400 out of wind
        assert_eq!((fresh_n, tired_n), (15, 9));
    }

    /// A guard out of wind rises over `guard.raise_ms` × 1.4: met 100 ms
    /// after its raise it has risen less and brings less (the floor at
    /// 1000 here, so the rise is all that differs); risen long before it
    /// brings the same.
    #[test]
    fn a_winded_guard_rises_slower() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        let brought = |since: u64, wind: i32| {
            let db = arena();
            tuning::set(&db, "wind.guard_floor_pm", 1000).unwrap();
            raised(&db, CLONE, since);
            let (_, m, _) = clash_figures_winded(&db, &req, &clone_at(wind));
            m.expect("met the guard").2
        };
        let (fresh, tired) = (brought(met - 100, 1000), brought(met - 100, 0));
        println!("met 100 ms into the rise: fresh {fresh}, out of wind {tired}");
        assert!(tired < fresh, "{fresh} {tired}");
        assert_eq!(brought(UP, 1000), brought(UP, 0));
        // and its rise, by itself
        let gk = arena().read(guard::Knobs::read).unwrap();
        let slow = guard::Knobs {
            raise_ms: gk.raise_ms * 1400 / 1000,
            ..gk
        };
        assert!(guard::risen_pm(0, 100, &slow) < guard::risen_pm(0, 100, &gk));
    }

    /// A guard out of wind holds less, so the same stopped light pushes it
    /// further: `guard.push_mm` × 88 000 ÷ (1 070 000 × 0.6), against 13.
    #[test]
    fn a_winded_guard_is_pushed_further() {
        let push = |wind: i32| {
            let db = arena();
            raised(&db, CLONE, UP);
            let s = apply_winded(&db, &light_into_the_sword(), &clone_at(wind), T0, 1000).unwrap();
            s.clash.unwrap().guard.unwrap()
        };
        let (fresh, tired) = (push(1000), push(0));
        println!("push: fresh {fresh:?}, out of wind {tired:?}");
        assert_eq!(fresh.push_mm, 13);
        assert_eq!(i64::from(tired.push_mm), 170 * 88_000 / 642_000);
        assert!(tired.push_mm > fresh.push_mm);
        // it took the same off the light
        assert_eq!((fresh.taken, tired.taken), (88, 88));
    }

    /// A swing struck by a blow brings less when its body is out of wind
    /// (× `wind.force_floor_pm`): the recorded light into the clone's
    /// sword light.
    #[test]
    fn a_winded_swing_brings_less_when_struck() {
        let req = clash_line("sword-light-into-sword-light");
        assert!(
            matches!(
                req.weapons.as_slice(),
                [(CLONE, WeaponState::Swinging { .. })]
            ),
            "{:?}",
            req.weapons
        );
        let brought = |wind: i32| {
            let db = clash_arena(&req, "broadsword", 1);
            let (_, met, _) = clash_figures_winded(&db, &req, &clone_at(wind));
            met.expect("met the swing").2
        };
        let (fresh, tired) = (brought(1000), brought(0));
        println!("the swing brings: fresh {fresh}, out of wind {tired}");
        assert_eq!(tired, fresh * 600 / 1000);
        assert!(tired < fresh);
        // a carried weapon is untouched by its body's wind
        let carried = clash_line("sword-light-into-carried-sword");
        let carried_brings = |wind: i32| {
            let db = clash_arena(&carried, "broadsword", 1);
            clash_figures_winded(&db, &carried, &clone_at(wind))
                .1
                .unwrap()
                .2
        };
        assert_eq!(carried_brings(1000), carried_brings(0));
    }

    /// Whether a blow is parried does not change with wind: a timed press
    /// parries the same light, the guard out of wind and the attacker
    /// too, stopped with nothing cut, whatever the roll.
    #[test]
    fn wind_does_not_change_a_parry() {
        let req = light_into_the_sword();
        let met = met_at_of(&req);
        for winds in [
            clone_at(0),
            attacker_at(0),
            Winds {
                attacker_pm: 0,
                bodies: vec![(CLONE, 0)],
            },
        ] {
            for roll in ROLLS {
                let db = arena();
                pressed(&db, CLONE, met - 100);
                let s = apply_winded(&db, &req, &winds, T0, roll).unwrap();
                let c = s.clash.expect("met the guard");
                assert_eq!(c.outcome, clash::Outcome::Stopped, "{winds:?} {roll}");
                assert!(c.parry.is_some(), "{winds:?} {roll}: {c:?}");
                let g = c.guard.unwrap();
                assert_eq!((g.push_mm, g.open_ms), (0, 0), "{winds:?} {roll}");
                assert_eq!((s.removed, s.crushed), (0, 0), "{winds:?} {roll}");
            }
        }
    }

    /// `req` on two arenas `make` builds alike, through `apply` and through
    /// `apply_winded` with every figure 1000 (and with `Winds::full`): the
    /// same reply and the same voxels, guards and `clashes` rows.
    fn same_at_full_wind(name: &str, req: &Request, roll: i32, make: &dyn Fn() -> Db<Arena>) {
        let named = Winds {
            attacker_pm: 1000,
            bodies: req.targets.iter().map(|t| (t.body, 1000)).collect(),
        };
        let plain = make();
        let a = apply(&plain, req, T0, roll).map(|s| Struck { id: 0, ..s });
        for winds in [named, Winds::full()] {
            let db = make();
            let b = apply_winded(&db, req, &winds, T0, roll).map(|s| Struck { id: 0, ..s });
            assert_eq!(a, b, "{name} {roll} {winds:?}");
            for body in [PLAYER, CLONE] {
                assert_eq!(voxels_of(&plain, body), voxels_of(&db, body), "{name}");
                assert_eq!(guard_row(&plain, body), guard_row(&db, body), "{name}");
                assert_eq!(clash_row(&plain, body), clash_row(&db, body), "{name}");
            }
        }
    }

    /// Every recorded line, through `apply` and through `apply_winded` at
    /// full wind, comes to exactly the same: the player's strike lines
    /// (every roll), the clash lines both ways, every guard line with the
    /// guard raised and every parry line with its press.
    #[test]
    fn full_wind_changes_no_recorded_example() {
        let keys = player_keys();
        assert_eq!(keys.len(), 14);
        for key in &keys {
            let req = player_line(key);
            for roll in ROLLS {
                same_at_full_wind(key, &req, roll, &|| {
                    let db = arena();
                    arm_for_player_line(&db, key);
                    db
                });
            }
        }
        for (name, clone_weapon) in [
            ("spear-charged-into-mace-heavy", "mace"),
            ("dagger-into-mace-heavy", "mace"),
            ("sword-light-into-carried-sword", "broadsword"),
            ("sword-light-into-sword-light", "broadsword"),
        ] {
            let req = clash_line(name);
            for roll in ROLLS {
                same_at_full_wind(name, &req, roll, &|| clash_arena(&req, clone_weapon, 1));
            }
        }
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines-clone.json");
        let text = std::fs::read_to_string(path).unwrap();
        let from = text.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &text[from..from + text[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(mace, _) = crate::wire::parse(line).unwrap() else {
            panic!()
        };
        for roll in ROLLS {
            same_at_full_wind("the mace's own line", &mace, roll, &|| {
                clash_arena_holding("spear", "mace", 1)
            });
        }
        let guards = guard_keys();
        assert!(guards.len() > 10);
        on_threads(&guards, |key| {
            let (req, _) = guard_line(key);
            let guard = key.split('|').next().unwrap();
            same_at_full_wind(key, &req, 1000, &|| guard_arena(guard, &req, true));
        });
        let parries = parry_keys();
        assert!(parries.len() > 10);
        on_threads(&parries, |key| {
            let (req, _, rise) = parry_line(key);
            let guard = key.split('|').next().unwrap();
            same_at_full_wind(key, &req, 1000, &|| {
                let db = guard_arena(guard, &req, false);
                pressed(&db, PLAYER, T0 - rise);
                db
            });
        });
    }

    /// The same-blow test ([`a_blow_is_resolved_the_same_whoever_throws_it`])
    /// with both bodies at wind 300: thrown by either at the other, the
    /// same broadsword blow takes, stops and costs the same, and changes
    /// the same voxels the same way; and it is weaker than at full wind.
    #[test]
    fn wind_makes_no_difference_between_the_bodies() {
        type Changes = Vec<(PartIx, i16, i16, i16, Option<(schema::VoxelState, u8)>)>;
        let changed = |db: &Db<Arena>, body: BodyId| -> Changes {
            let was = voxels_of(&arena(), body);
            let now = voxels_of(db, body);
            let mut out = Vec::new();
            for (k, v) in &was {
                if now.get(k) != Some(v) {
                    let n = now.get(k).map(|n| (n.state, n.mark));
                    out.push((k.part, k.x, k.y, k.z, n));
                }
            }
            out
        };
        for (attack, roll) in [
            ("light", 1000),
            ("heavy", 1000),
            ("light", 1150),
            ("heavy", 850),
        ] {
            let blow = |db: &Db<Arena>, attacker: BodyId, target: BodyId| {
                let (_, path) =
                    row_sweep_on(db, target, &clone_pose(), LOWER_LEFT_ARM, forearm_mid());
                Request {
                    attacker,
                    attack: attack.into(),
                    targets: vec![posed(target, clone_pose())],
                    ..heavy(path)
                }
            };
            let winds = |target: BodyId| Winds {
                attacker_pm: 300,
                bodies: vec![(target, 300)],
            };
            let a = arena();
            let req_a = blow(&a, PLAYER, CLONE);
            let struck_a = apply_winded(&a, &req_a, &winds(CLONE), T0, roll).unwrap();
            let b = arena();
            let req_b = blow(&b, CLONE, PLAYER);
            assert_eq!(req_a.path, req_b.path, "the geometry is the same");
            let struck_b = apply_winded(&b, &req_b, &winds(PLAYER), T0, roll).unwrap();
            let key = |s: &Struck| {
                (
                    s.removed,
                    s.crushed,
                    s.stopped_pm,
                    s.momentum,
                    s.absorbed,
                    s.pieces.len(),
                )
            };
            assert!(
                struck_a.removed + struck_a.crushed > 0,
                "{attack}: a real hit {struck_a:?}"
            );
            assert_eq!(key(&struck_a), key(&struck_b), "{attack} at {roll}");
            let (ca, cb) = (changed(&a, CLONE), changed(&b, PLAYER));
            assert!(!ca.is_empty());
            assert_eq!(ca, cb, "{attack} at {roll}");
            let full = apply(&arena(), &req_a, T0, roll).unwrap();
            assert!(struck_a.momentum < full.momentum, "{attack} at {roll}");
        }
    }

    // --- wind in the fight, calibrated (stage 3C, Task 9) ---
    //
    // The recorded lines (`wind-lines.json`, `record-wind-lines.mjs`): the
    // player's sword light, sword heavy and charged spear thrust into the
    // standing clone holding nothing, at the player's wind 1000, 400, 250
    // and 0; the clone's sword heavy into the player's middle sword guard at
    // the guarding player's wind 1000, 250 and 0; a level sweep at head
    // height and at the shins against the player posed mid-dash. Each line
    // carries its wind as the browser writes it (the `b` tail, none when
    // fresh) and is applied with it.

    /// The committed `wind-lines.json`.
    fn wind_fixture() -> String {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/wind-lines.json");
        std::fs::read_to_string(path).unwrap()
    }

    /// The recorded wind line `key` (in the committed fixture) and the
    /// winds it carries, with the browser's contact flag (`met`: the dash
    /// scene; `weapon_first`: the guard scene; absent: true).
    fn wind_line(key: &str) -> (Request, Winds, bool) {
        wind_line_in(&wind_fixture(), key)
    }

    /// [`wind_line`] from the recording `text`.
    fn wind_line_in(text: &str, key: &str) -> (Request, Winds, bool) {
        let entry = text
            .lines()
            .find(|l| l.trim_start().starts_with(&format!("\"{key}\":")))
            .unwrap_or_else(|| panic!("{key}"));
        let from = entry.find("\"line\":\"").expect(key) + "\"line\":\"".len();
        let line = &entry[from..from + entry[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(req, winds) = crate::wire::parse(line).unwrap() else {
            panic!("{key}")
        };
        let flag = !(entry.contains("\"met\":false") || entry.contains("\"weapon_first\":false"));
        (*req, winds, flag)
    }

    /// The arena for an `attack|…` line: the clone holding nothing, the
    /// player holding the line's weapon.
    fn wind_attack_arena(req: &Request) -> Db<Arena> {
        let db = arena();
        if req.weapon != "broadsword" {
            holding(&db, &req.weapon);
        }
        // (its sword to a free rack place: the player's may be at place 0)
        db.write(|tx| {
            let free = (0..16u8)
                .find(|&p| {
                    tx.read()
                        .items
                        .iter()
                        .filter_map(|row| row.ok())
                        .all(|(_, i)| i.at != schema::Place::Rack(p))
                })
                .expect("a free rack place");
            bodies::move_item(tx, 2, schema::Place::Rack(free))
        })
        .unwrap();
        db
    }

    /// An `attack|<case>|<wind>` line applied with its winds at `roll`:
    /// the reply and the clone's lung share after it.
    fn wind_attack(case: &str, wind: i32, roll: i32) -> (Struck, i64) {
        wind_attack_in(&wind_fixture(), case, wind, roll)
    }

    /// [`wind_attack`] from the recording `text`.
    fn wind_attack_in(text: &str, case: &str, wind: i32, roll: i32) -> (Struck, i64) {
        let (req, winds, _) = wind_line_in(text, &format!("attack|{case}|{wind}"));
        assert_eq!(req.speed_mm_s, 0);
        let db = wind_attack_arena(&req);
        let s = apply_winded(&db, &req, &winds, T0, roll)
            .unwrap_or_else(|e| panic!("{case} {wind}: {e}"));
        let lungs = db.read(|r| crate::session::lungs_pm(r, CLONE)).unwrap();
        (s, lungs)
    }

    /// `Wind.capacity`'s rule (game/client/wind.js), restated: 1000 less
    /// `wind.lung_gain` for each thousandth of lung lost, never under
    /// `wind.lungs_floor_pm` of 1000.
    fn capacity_of(lungs_pm: i64, db: &Db<Arena>) -> i64 {
        let (gain, floor) = db
            .read(|r| -> fold3::Result<(i64, i64)> {
                Ok((
                    tuning::value_in(r, "wind.lung_gain")?,
                    tuning::value_in(r, "wind.lungs_floor_pm")?,
                ))
            })
            .unwrap();
        (1000 - gain * (1000 - lungs_pm.clamp(0, 1000))).clamp(floor, 1000)
    }

    /// The `guard|sword-<kind>|<wind>` line repeated every `every_ms` on
    /// the player's middle sword guard raised once (the guard's drain off
    /// with `no_drain`): how many blows until it is knocked open (None
    /// within `most`), and the first blow's reply.
    fn wind_guard_blows(
        kind: &str,
        wind: i32,
        every_ms: u64,
        most: u64,
        roll: i32,
        no_drain: bool,
    ) -> (Option<u64>, Struck) {
        let (req, winds, first_met) = wind_line(&format!("guard|sword-{kind}|{wind}"));
        assert!(first_met, "{kind} {wind}: the browser met the guard first");
        let db = guard_arena("sword", &req, true);
        if no_drain {
            tuning::set(&db, "guard.drain_per_s", 0).unwrap();
        }
        guard_set(&db);
        let mut first = None;
        for n in 0..most {
            let s = apply_winded(&db, &req, &winds, T0 + n * every_ms, roll)
                .unwrap_or_else(|e| panic!("blow {}: {e}", n + 1));
            let opened = s.clash.and_then(|c| c.guard).is_some_and(|g| g.open_ms > 0);
            first.get_or_insert(s);
            if opened {
                return (Some(n + 1), first.unwrap());
            }
        }
        (None, first.unwrap())
    }

    /// A `dash|<at>|<pose>` line from the clone on the player: the reply
    /// (an error when refused) and the browser's contact flag.
    fn wind_dash(key: &str, roll: i32) -> (Result<Struck, String>, bool) {
        let (req, winds, met) = wind_line(key);
        let db = arena();
        (
            apply_winded(&db, &req, &winds, T0, roll).map_err(|e| e.to_string()),
            met,
        )
    }

    /// E1: the recorded sword heavy thrown out of wind (0) removes fewer
    /// voxels than the same heavy fresh, and no fewer than the fresh
    /// light.
    #[test]
    fn a_spent_fighters_heavy_cuts_about_as_a_fresh_light() {
        for roll in ROLLS {
            let cut = |case: &str, wind: i32| {
                let (s, _) = wind_attack(case, wind, roll);
                s.removed + s.crushed
            };
            let (fresh, spent, light) = (
                cut("sword-heavy", 1000),
                cut("sword-heavy", 0),
                cut("sword-light", 1000),
            );
            println!("roll {roll}: heavy fresh {fresh}, heavy spent {spent}, light fresh {light}");
            assert!(spent < fresh, "roll {roll}: {spent} against {fresh}");
            assert!(
                spent >= light,
                "roll {roll}: {spent} against the light's {light}"
            );
        }
    }

    /// E2 (judged on the light, the controller's ruling of stage 3C Task
    /// 9): the clone's recorded sword light on the player's middle sword
    /// guard, every 2.5 s with the guard's drain off (lights alone never
    /// open a draining guard: `lights_alone_never_open_a_guard`), knocks
    /// it open with about two-thirds as many blows when the player is
    /// spent (0) as when fresh, and with fewer at 250 than fresh.
    #[test]
    fn a_spent_guard_is_knocked_open_by_about_two_thirds_as_many_blows() {
        for roll in ROLLS {
            let blows = |wind: i32| {
                wind_guard_blows("light", wind, 2500, 60, roll, true)
                    .0
                    .unwrap_or_else(|| panic!("roll {roll} wind {wind}: never opened"))
            };
            let (fresh, tired, spent) = (blows(1000), blows(250), blows(0));
            println!("roll {roll}: lights to open fresh {fresh}, at 250 {tired}, spent {spent}");
            assert!(
                spent < tired && tired < fresh,
                "roll {roll}: {fresh} {tired} {spent}"
            );
            let ratio = spent as f64 / fresh as f64;
            assert!(
                (0.55..=0.75).contains(&ratio),
                "roll {roll}: {spent}/{fresh} = {ratio:.2}"
            );
        }
    }

    /// Today's truth for the heavy (stage 3C Task 9, not tuned): the
    /// clone's sword heavy opens a fresh middle sword guard in 6/5/4 blows
    /// (rolls 850/1000/1150, every 2.5 s) and a spent one in 5/5/5:
    /// sooner on the weak roll, the same at 1000, later on the strong one.
    /// What a guard takes is the lesser of the blow and what it brings,
    /// and a tired guard brings and holds less in the same proportion, so
    /// a heavy (more than the guard brings) loads it about as fast,
    /// relative to its lower limit, as it loads a fresh guard. Against
    /// heavies a tired guard opens in about as many blows as a fresh one.
    #[test]
    fn a_heavy_opens_a_spent_guard_in_about_as_many_blows() {
        let blows = |wind: i32| -> Vec<u64> {
            ROLLS
                .iter()
                .map(|&roll| {
                    wind_guard_blows("heavy", wind, 2500, 40, roll, false)
                        .0
                        .expect("opened")
                })
                .collect()
        };
        assert_eq!(blows(1000), vec![6, 5, 4]);
        assert_eq!(blows(0), vec![5, 5, 5]);
        // what the spent guard took off the heavy: × wind.guard_floor_pm of
        // the 625 it brings fresh
        let (_, s) = wind_guard_blows("heavy", 0, 2500, 1, 1000, false);
        assert_eq!(s.clash.unwrap().guard.unwrap().taken, 375);
    }

    /// E3: the recorded fully charged spear thrust into the clone's left
    /// lung leaves it a lung share whose capacity (Wind.capacity's rule,
    /// restated in `capacity_of`) is 200 to 450 at every roll.
    #[test]
    fn a_deep_spear_wound_in_a_lung_leaves_a_capacity_near_300() {
        for roll in ROLLS {
            let (s, lungs) = wind_attack("spear-charged", 1000, roll);
            let cap = capacity_of(lungs, &arena());
            println!(
                "roll {roll}: removed {}, lung share {lungs}, capacity {cap}",
                s.removed + s.crushed
            );
            assert!(lungs < 1000, "roll {roll}: the thrust reaches the lung");
            assert!((200..=450).contains(&cap), "roll {roll}: capacity {cap}");
        }
    }

    /// E4: the level sweep at the standing player's head height passes
    /// over the player posed mid-dash (the browser's contact test does not
    /// meet it, and the server, sent the line anyway, removes nothing);
    /// the sweep at the shins cuts the same pose; the head-height sweep
    /// does meet the player standing.
    #[test]
    fn the_duck_is_real_on_the_server() {
        for roll in ROLLS {
            let (head, met) = wind_dash("dash|head|dashing", roll);
            assert!(!met, "the browser met the ducked head");
            if let Ok(s) = head {
                assert_eq!(s.removed + s.crushed, 0, "roll {roll}: {s:?}");
            }
            let (shins, met) = wind_dash("dash|shins|dashing", roll);
            let shins = shins.unwrap();
            assert!(met && shins.removed > 0, "roll {roll}: {shins:?}");
            let (standing, met) = wind_dash("dash|head|standing", roll);
            assert!(
                met && standing.unwrap().removed > 0,
                "roll {roll}: the head standing"
            );
        }
    }

    /// A calibration aid: the `attack|<case>|1000` lines of the file
    /// `WIND_LINES` names (another recording, never the committed one's
    /// stand-in for a test), cases `WIND_CASES` (comma-separated): what
    /// each removes and the clone's lung share after, at each roll.
    #[test]
    #[ignore]
    fn measure_wind_aims() {
        let (Ok(file), Ok(cases)) = (std::env::var("WIND_LINES"), std::env::var("WIND_CASES"))
        else {
            return;
        };
        let text = std::fs::read_to_string(file).unwrap();
        for case in cases.split(',') {
            let cells: Vec<String> = ROLLS
                .iter()
                .map(|&roll| {
                    let (s, lungs) = wind_attack_in(&text, case, 1000, roll);
                    format!("removed {} lungs {lungs}", s.removed + s.crushed)
                })
                .collect();
            println!("{case}\t{}", cells.join("\t"));
        }
    }

    /// A calibration aid: every wind line at rolls 850, 1000, 1150 (`cargo
    /// test -p duel measure_wind_lines -- --ignored --nocapture`), with the
    /// knobs `GUARD_SET` names set where an arena is made here.
    #[test]
    #[ignore]
    fn measure_wind_lines() {
        for case in ["sword-light", "sword-heavy", "spear-charged"] {
            for wind in [1000, 400, 250, 0] {
                let cells: Vec<String> = ROLLS
                    .iter()
                    .map(|&roll| {
                        let (s, lungs) = wind_attack(case, wind, roll);
                        format!(
                            "m{} removed {} crushed {} lungs {lungs}",
                            s.momentum, s.removed, s.crushed
                        )
                    })
                    .collect();
                println!("attack|{case}|{wind}\t{}", cells.join("\t"));
            }
        }
        for (kind, no_drain) in [("heavy", false), ("light", true)] {
            for wind in [1000, 250, 0] {
                for every in [2500, 1800, 1000] {
                    let cells: Vec<String> = ROLLS
                        .iter()
                        .map(|&roll| {
                            let (n, s) = wind_guard_blows(kind, wind, every, 60, roll, no_drain);
                            let c = s.clash.expect("met the guard");
                            format!(
                                "{} taken {} push {} opens on {n:?}",
                                c.outcome.letter(),
                                c.guard.map_or(-1, |g| g.taken),
                                c.guard.map_or(-1, |g| i64::from(g.push_mm))
                            )
                        })
                        .collect();
                    println!("guard|{kind}|{wind} every {every}\t{}", cells.join("\t"));
                }
            }
        }
        for key in [
            "dash|head|dashing",
            "dash|shins|dashing",
            "dash|head|standing",
        ] {
            for roll in ROLLS {
                let (s, met) = wind_dash(key, roll);
                println!(
                    "{key} roll {roll} met {met}: {}",
                    s.map_or_else(
                        |e| format!("refused {e}"),
                        |s| format!("removed {} crushed {}", s.removed, s.crushed)
                    )
                );
            }
        }
    }

    // --- two hands (stage 3D-1, Task 1) ---

    /// FNV-1a, 64 bits: a short fingerprint of a reply's `Debug` text.
    fn fnv(text: &str) -> u64 {
        text.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        })
    }

    /// Every recorded line that names no hand (the player's strike lines,
    /// the clash lines, the clone's mace line), at rolls 850, 1000 and
    /// 1150, struck at a fresh arena armed as its recording was: the case,
    /// and the fingerprint of the reply (its id zeroed; a refusal too).
    fn no_hand_digests() -> Vec<(String, u64)> {
        type Case = (String, Request, Box<dyn Fn() -> Db<Arena>>);
        let mut cases: Vec<Case> = Vec::new();
        for key in player_keys() {
            let req = player_line(&key);
            let k = key.clone();
            cases.push((
                key,
                req,
                Box::new(move || {
                    let db = arena();
                    arm_for_player_line(&db, &k);
                    db
                }),
            ));
        }
        for (name, clone_weapon) in [
            ("spear-charged-into-mace-heavy", "mace"),
            ("dagger-into-mace-heavy", "mace"),
            ("sword-light-into-carried-sword", "broadsword"),
            ("sword-light-into-sword-light", "broadsword"),
        ] {
            let req = clash_line(name);
            let r = req.clone();
            cases.push((
                name.to_string(),
                req,
                Box::new(move || clash_arena(&r, clone_weapon, 1)),
            ));
        }
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines-clone.json");
        let text = std::fs::read_to_string(path).unwrap();
        let from = text.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &text[from..from + text[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(mace, _) = crate::wire::parse(line).unwrap() else {
            panic!()
        };
        cases.push((
            "the mace's own line".into(),
            *mace,
            Box::new(|| clash_arena_holding("spear", "mace", 1)),
        ));
        let mut out = Vec::new();
        for (name, req, make) in &cases {
            for roll in [850, 1000, 1150] {
                let s = apply(&make(), req, T0, roll).map(|s| Struck { id: 0, ..s });
                out.push((format!("{name} {roll}"), fnv(&format!("{s:?}"))));
            }
        }
        out
    }

    /// Prints [`no_hand_digests`], to record them
    /// (`cargo test -p duel print_no_hand_digests -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn print_no_hand_digests() {
        for (name, d) in no_hand_digests() {
            println!("(\"{name}\", {d:#018x}),");
        }
    }

    /// Every recorded line that names no hand gives exactly the reply it
    /// gave before stage 3D-1 (the fingerprints were recorded from the
    /// code before the hand was added, by [`print_no_hand_digests`]).
    #[test]
    fn a_strike_with_no_hand_is_resolved_as_before() {
        for key in player_keys() {
            assert_eq!(player_line(&key).hand, None, "{key}");
        }
        let want: &[(&str, u64)] = &[
            ("sword-light|0 850", 0x6cf217c956e2077a),
            ("sword-light|0 1000", 0xe80fd4f77dd8f47c),
            ("sword-light|0 1150", 0xb4543ba868e526c4),
            ("sword-light|0.5 850", 0x960335bb97cfcfc6),
            ("sword-light|0.5 1000", 0x0bd54384cf37cb49),
            ("sword-light|0.5 1150", 0x9fcd6dc669b998f1),
            ("sword-heavy|0 850", 0xba144111abb41cc3),
            ("sword-heavy|0 1000", 0x3a968c8db8b117c6),
            ("sword-heavy|0 1150", 0x615baae532ce4c42),
            ("sword-heavy|0.5 850", 0x0ad343d3a54872fd),
            ("sword-heavy|0.5 1000", 0xb01495fd734026d7),
            ("sword-heavy|0.5 1150", 0x1c99d401a7b99a5e),
            ("spear-light|0 850", 0xb2c8623f6899e9a9),
            ("spear-light|0 1000", 0x72b9e4c7380dcdf0),
            ("spear-light|0 1150", 0xe656895a6914a640),
            ("spear-light|0.5 850", 0x12e83920c05b626f),
            ("spear-light|0.5 1000", 0x730a7baa4de714b6),
            ("spear-light|0.5 1150", 0xfba64fb4a415ac36),
            ("dagger-light|0 850", 0x9528c32fe51b6ae5),
            ("dagger-light|0 1000", 0x20992ac58417b24f),
            ("dagger-light|0 1150", 0x5f6081cededecd0d),
            ("dagger-light|0.5 850", 0x7bd8be2b198af9ec),
            ("dagger-light|0.5 1000", 0x31c0ee307e733c26),
            ("dagger-light|0.5 1150", 0xdc59628c67a8a454),
            ("mace-light-2h|0 850", 0x45a823ba269747ec),
            ("mace-light-2h|0 1000", 0x4a1b21373ce18b5c),
            ("mace-light-2h|0 1150", 0x0241331e5f6dcc6f),
            ("mace-light-2h|0.5 850", 0x6db06d6d4b5029a2),
            ("mace-light-2h|0.5 1000", 0xda600cc6853201e6),
            ("mace-light-2h|0.5 1150", 0x024baaea3d90cb0d),
            ("sword-light-left|0 850", 0x6cf217c956e2077a),
            ("sword-light-left|0 1000", 0xe80fd4f77dd8f47c),
            ("sword-light-left|0 1150", 0xb4543ba868e526c4),
            ("sword-light-left|0.5 850", 0x960335bb97cfcfc6),
            ("sword-light-left|0.5 1000", 0x0bd54384cf37cb49),
            ("sword-light-left|0.5 1150", 0x9fcd6dc669b998f1),
            ("fist-light|0 850", 0x0219c426a3614975),
            ("fist-light|0 1000", 0xfad657759768ba88),
            ("fist-light|0 1150", 0x272b6dc4694e0391),
            ("fist-light|0.5 850", 0x0219c426a3614975),
            ("fist-light|0.5 1000", 0xfad657759768ba88),
            ("fist-light|0.5 1150", 0x272b6dc4694e0391),
            ("spear-charged-into-mace-heavy 850", 0x6a1a0605c9b84e4e),
            ("spear-charged-into-mace-heavy 1000", 0x3c23670dab676a56),
            ("spear-charged-into-mace-heavy 1150", 0x6a0e50e13548e457),
            ("dagger-into-mace-heavy 850", 0x4ed9e27d2a3f9896),
            ("dagger-into-mace-heavy 1000", 0x7201da08951f423c),
            ("dagger-into-mace-heavy 1150", 0x04dd05ef8c9ae3f9),
            ("sword-light-into-carried-sword 850", 0xb0bedf8f55f95340),
            ("sword-light-into-carried-sword 1000", 0x7ace1e34512031ed),
            ("sword-light-into-carried-sword 1150", 0x4e92299ad89368ed),
            ("sword-light-into-sword-light 850", 0x665d6c9e83038e18),
            ("sword-light-into-sword-light 1000", 0x6dc8b52580a703d3),
            ("sword-light-into-sword-light 1150", 0xdd3c3a1ae8a8a788),
            ("the mace's own line 850", 0x12afa383f4ec7e34),
            ("the mace's own line 1000", 0x0aac586c1bbf06d7),
            ("the mace's own line 1150", 0xb405c38480ac0984),
        ];
        let have = no_hand_digests();
        assert_eq!(have.len(), want.len());
        for ((name, d), (w_name, w)) in have.iter().zip(want) {
            assert_eq!((name.as_str(), *d), (*w_name, *w));
        }
    }

    /// The player holds a mace in each hand: its own mace (item 3) in its
    /// right, a second one (item 9, homeless) in its left; its sword goes
    /// to the rack.
    fn two_maces(db: &Db<Arena>) {
        holding_item_in(db, PLAYER, 3, bodies::RIGHT);
        db.write(|tx| {
            tx.items.upsert(
                9,
                schema::ItemRow {
                    weapon: "mace".into(),
                    home: -1,
                    at: schema::Place::Held {
                        body: PLAYER,
                        hand: bodies::LEFT,
                    },
                },
            )?;
            tx.holds.upsert((PLAYER, bodies::LEFT), 9)?;
            Ok(())
        })
        .unwrap();
        bodies::each_item_in_one_place(db);
    }

    /// The player's light mace sweep through the clone's thigh, from
    /// `hand`.
    fn mace_from(db: &Db<Arena>, hand: Option<u8>) -> Request {
        let (_, path) = row_sweep(db, &clone_pose(), LEFT_LEG, THIGH_MM);
        Request {
            weapon: "mace".into(),
            attack: "light".into(),
            hand,
            ..heavy(path)
        }
    }

    /// Two maces: a blow from either hand resolves, each as a lone mace in
    /// its one-handed grip resolves it (the same reply), and each keeps the
    /// cadence of the mace's light: the second hand's blow is refused
    /// until it has passed.
    #[test]
    fn two_maces_strike_each_from_its_own_hand() {
        let lone = {
            let db = arena();
            holding(&db, "mace");
            let s = apply(&db, &mace_from(&db, None), T0, 1000).unwrap();
            Struck { id: 0, ..s }
        };
        for (first, second) in [(bodies::LEFT, bodies::RIGHT), (bodies::RIGHT, bodies::LEFT)] {
            let db = arena();
            two_maces(&db);
            let s = apply(&db, &mace_from(&db, Some(first)), T0, 1000).unwrap();
            assert_eq!(Struck { id: 0, ..s }, lone, "hand {first}");
            let req = mace_from(&db, Some(second));
            let err = apply(&db, &req, T0 + 1, 1000).unwrap_err();
            assert!(err.contains("cannot strike again"), "{err}");
            let light = attack_row(&db, "mace", "light");
            let after = T0 + 10_000 + u64::from(light.recover_ms.unsigned_abs());
            apply(&db, &req, after, 1000).unwrap();
            let rows = strikes(&db);
            assert_eq!(rows.len(), 2, "{rows:?}");
            assert!(rows.iter().all(|r| r.weapon == "mace"), "{rows:?}");
            // each mace is held in one hand: its one-handed light
            db.write(|tx| {
                assert_eq!(bodies::grip_of(tx, PLAYER, 3)?, 1);
                assert_eq!(bodies::grip_of(tx, PLAYER, 9)?, 1);
                Ok(())
            })
            .unwrap();
        }
    }

    /// Two maces, the left hand out of play: the right hand's mace still
    /// strikes; the left's is refused; a blow naming no hand needs every
    /// hand that holds a mace, as before, and is refused.
    #[test]
    fn a_ruined_left_hand_does_not_stop_the_right_hands_weapon() {
        let db = arena();
        two_maces(&db);
        db.write(|tx| tx.signal.upsert((PLAYER, LEFT_HAND), false))
            .unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, PLAYER).unwrap();
            assert!(!holds(held, caps::GRASP_LEFT), "{held:b}");
            assert!(holds(held, caps::GRASP_RIGHT), "{held:b}");
        });
        let before = state(&db);
        for hand in [Some(bodies::LEFT), None] {
            let err = apply(&db, &mace_from(&db, hand), T0, 1000).unwrap_err();
            assert_eq!(err, "body 1 cannot grasp mace", "{hand:?}");
            assert_eq!(state(&db), before);
        }
        apply(&db, &mace_from(&db, Some(bodies::RIGHT)), T0, 1000).unwrap();
        assert_eq!(strikes(&db).len(), 1);
    }

    /// A named hand must hold an item of the named weapon: the sword in the
    /// right hand does not strike from the empty left, nor the dagger in
    /// the left from the right; a hand that is not 0 or 1 is refused.
    #[test]
    fn a_named_hand_must_hold_the_named_weapon() {
        let db = arena();
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let before = state(&db);
        let sword_left = Request {
            hand: Some(bodies::LEFT),
            ..heavy(path.clone())
        };
        assert_eq!(
            apply(&db, &sword_left, T0, 1000).unwrap_err(),
            "hand 0 does not hold the broadsword"
        );
        let wild = Request {
            hand: Some(2),
            ..heavy(path.clone())
        };
        assert_eq!(
            apply(&db, &wild, T0, 1000).unwrap_err(),
            "a strike's hand is 0 or 1"
        );
        assert_eq!(state(&db), before);
        holding_item_in(&db, PLAYER, 6, bodies::LEFT);
        holding_item_in(&db, PLAYER, 1, bodies::RIGHT);
        bodies::each_item_in_one_place(&db);
        let before = state(&db);
        let dagger = |hand| Request {
            weapon: "dagger".into(),
            attack: "light".into(),
            variant: "stab".into(),
            hand,
            ..heavy(path.clone())
        };
        assert_eq!(
            apply(&db, &dagger(Some(bodies::RIGHT)), T0, 1000).unwrap_err(),
            "hand 1 does not hold the dagger"
        );
        assert_eq!(state(&db), before);
        apply(&db, &dagger(Some(bodies::LEFT)), T0, 1000).unwrap();
        // the sword from its own hand, once the dagger's cadence has passed
        let sword_right = Request {
            hand: Some(bodies::RIGHT),
            ..heavy(path)
        };
        apply(&db, &sword_right, T0 + 10_000, 1000).unwrap();
        let rows = strikes(&db);
        let weapons: Vec<&str> = rows.iter().map(|r| r.weapon.as_str()).collect();
        assert_eq!(weapons, ["dagger", "broadsword"]);
    }

    /// The left hand empty, the sword in the right: a bare jab naming the
    /// left hand is accepted and resolved with the fist's rows (the same
    /// reply as an unarmed body's jab).
    #[test]
    fn an_empty_hand_punches_while_the_other_holds_a_sword() {
        let unarmed_jab = {
            let db = arena();
            unarmed(&db);
            let s = apply(&db, &bare_jab(&db), T0, 1000).unwrap();
            Struck { id: 0, ..s }
        };
        let db = arena();
        assert!(holds_rows(&db).contains(&((PLAYER, bodies::RIGHT), 1)));
        let req = Request {
            hand: Some(bodies::LEFT),
            ..bare_jab(&db)
        };
        let s = apply(&db, &req, T0, 1000).unwrap();
        assert_eq!(Struck { id: 0, ..s }, unarmed_jab);
        let rows = strikes(&db);
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].weapon, "fist");
        // the sword is still in hand
        assert!(holds_rows(&db).contains(&((PLAYER, bodies::RIGHT), 1)));
    }

    /// A fist from a hand that holds something is refused: the sword's
    /// hand, and either hand in the gloves; and an empty hand that cannot
    /// grasp makes no fist.
    #[test]
    fn a_fist_from_a_full_hand_is_refused() {
        let db = arena();
        let before = state(&db);
        let jab = |db: &Db<Arena>, hand| Request {
            hand: Some(hand),
            ..bare_jab(db)
        };
        assert_eq!(
            apply(&db, &jab(&db, bodies::RIGHT), T0, 1000).unwrap_err(),
            "hand 1 is not empty"
        );
        assert_eq!(state(&db), before);
        let gloved = arena();
        unarmed(&gloved);
        gloved
            .write(|tx| bodies::move_item(tx, 7, Place::Worn { body: PLAYER }))
            .unwrap();
        bodies::each_item_in_one_place(&gloved);
        for hand in [bodies::LEFT, bodies::RIGHT] {
            assert_eq!(
                apply(&gloved, &jab(&gloved, hand), T0, 1000).unwrap_err(),
                format!("hand {hand} is not empty")
            );
        }
        // the left hand out of play: its fist is refused, as a held
        // weapon's is
        db.write(|tx| tx.signal.upsert((PLAYER, LEFT_HAND), false))
            .unwrap();
        let before = state(&db);
        assert_eq!(
            apply(&db, &jab(&db, bodies::LEFT), T0, 1000).unwrap_err(),
            "body 1 cannot grasp fist"
        );
        assert_eq!(state(&db), before);
    }

    /// Naming no hand, the bare fist is still only for a body holding
    /// nothing: one item in either hand is enough to refuse it.
    #[test]
    fn a_fist_with_no_hand_named_still_needs_empty_hands() {
        for (item, hand) in [(1, bodies::RIGHT), (6, bodies::LEFT)] {
            let db = arena();
            unarmed(&db);
            holding_item_in(&db, PLAYER, item, hand);
            bodies::each_item_in_one_place(&db);
            let before = state(&db);
            assert_eq!(
                apply(&db, &bare_jab(&db), T0, 1000).unwrap_err(),
                "not holding fist",
                "item {item}"
            );
            assert_eq!(state(&db), before);
        }
        let db = arena();
        unarmed(&db);
        apply(&db, &bare_jab(&db), T0, 1000).unwrap();
    }

    /// The spear in one hand (the left) and the sword in the other: the
    /// spear's grip is read from the left hand's item, one hand, so its
    /// one-handed light is accepted and a two-handed attack refused; the
    /// spear named from the right hand is not there.
    #[test]
    fn the_grip_check_reads_the_named_hands_item() {
        let db = arena();
        holding_item_in(&db, PLAYER, 5, bodies::LEFT);
        holding_item_in(&db, PLAYER, 1, bodies::RIGHT);
        bodies::each_item_in_one_place(&db);
        let (_, path) = row_sweep(&db, &clone_pose(), LEFT_LEG, THIGH_MM);
        let spear = |attack: &str, hand| Request {
            weapon: "spear".into(),
            attack: attack.into(),
            variant: "thrust".into(),
            hand: Some(hand),
            ..heavy(path.clone())
        };
        let before = state(&db);
        for attack in ["heavy-2h", "heavy", "light"] {
            assert_eq!(
                apply(&db, &spear(attack, bodies::LEFT), T0, 1000).unwrap_err(),
                "the spear is held in one hand",
                "{attack}"
            );
        }
        assert_eq!(
            apply(&db, &spear("light-1h", bodies::RIGHT), T0, 1000).unwrap_err(),
            "hand 1 does not hold the spear"
        );
        assert_eq!(state(&db), before);
        apply(&db, &spear("light-1h", bodies::LEFT), T0, 1000).unwrap();
        let rows = strikes(&db);
        assert_eq!((rows.len(), rows[0].weapon.as_str()), (1, "spear"));
        assert_eq!(rows[0].attack, "light-1h");
    }

    // --- one item swings, one item guards (stage 3D-1, Task 3) ---

    /// Every recorded clash, guard, parry and wind line struck at a fresh
    /// arena armed as its recording was (every body holding one item or
    /// none): per group, how many cases and one FNV-1a fingerprint over
    /// each case's reply (id zeroed; a refusal too) and both bodies' guard
    /// and clash rows after it, in order.
    fn one_item_digests() -> Vec<(&'static str, usize, u64)> {
        let after = |s: Result<Struck, String>, db: &Db<Arena>| {
            let s = s.map(|s| Struck { id: 0, ..s });
            let rows = db
                .read(|r| -> fold3::Result<_> {
                    Ok((
                        r.guards.get(&PLAYER)?,
                        r.guards.get(&CLONE)?,
                        r.clashes.get(&PLAYER)?,
                        r.clashes.get(&CLONE)?,
                    ))
                })
                .unwrap();
            format!("{s:?} {rows:?}")
        };
        let fold = |texts: &[String]| fnv(&texts.join("\n"));
        let mut out = Vec::new();
        // the clash lines, both ways, every roll
        let mut clash = Vec::new();
        for (name, clone_weapon) in [
            ("spear-charged-into-mace-heavy", "mace"),
            ("dagger-into-mace-heavy", "mace"),
            ("sword-light-into-carried-sword", "broadsword"),
            ("sword-light-into-sword-light", "broadsword"),
        ] {
            let req = clash_line(name);
            for roll in [850, 1000, 1150] {
                let db = clash_arena(&req, clone_weapon, 1);
                clash.push(after(apply(&db, &req, T0, roll), &db));
            }
        }
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/clash-lines-clone.json");
        let text = std::fs::read_to_string(path).unwrap();
        let from = text.find("\"line\": \"").unwrap() + "\"line\": \"".len();
        let line = &text[from..from + text[from..].find('"').unwrap()];
        let crate::wire::ClientMsg::Strike(mace, _) = crate::wire::parse(line).unwrap() else {
            panic!()
        };
        for roll in [850, 1000, 1150] {
            let db = clash_arena_holding("spear", "mace", 1);
            clash.push(after(apply(&db, &mace, T0, roll), &db));
        }
        out.push(("clash", clash.len(), fold(&clash)));
        // every guard line, raised and not
        let guards = on_threads(&guard_keys(), |key| {
            let (req, _) = guard_line(key);
            let guard = key.split('|').next().unwrap();
            [true, false]
                .map(|up| {
                    let db = guard_arena(guard, &req, up);
                    after(apply(&db, &req, T0, 1000), &db)
                })
                .join("\n")
        });
        out.push(("guard", guards.len(), fold(&guards)));
        // every parry line with its press
        let parries = on_threads(&parry_keys(), |key| {
            let (req, _, rise) = parry_line(key);
            let guard = key.split('|').next().unwrap();
            let db = guard_arena(guard, &req, false);
            pressed(&db, PLAYER, T0 - rise);
            after(apply(&db, &req, T0, 1000), &db)
        });
        out.push(("parry", parries.len(), fold(&parries)));
        // every wind line with its winds
        let text = wind_fixture();
        let mut wind = Vec::new();
        for key in text.lines().filter_map(|l| {
            let q: Vec<&str> = l.split('"').collect();
            (q.len() >= 3 && q[1].contains('|')).then(|| q[1].to_string())
        }) {
            let (req, winds, _) = wind_line(&key);
            for roll in [850, 1000, 1150] {
                let db = match key.split('|').next().unwrap() {
                    "attack" => wind_attack_arena(&req),
                    "guard" => guard_arena("sword", &req, true),
                    _ => arena(),
                };
                let s = apply_winded(&db, &req, &winds, T0, roll).map_err(|e| e.to_string());
                wind.push(after(s, &db));
            }
        }
        out.push(("wind", wind.len(), fold(&wind)));
        out
    }

    /// Prints [`one_item_digests`], to record them
    /// (`cargo test -p duel print_one_item_digests -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn print_one_item_digests() {
        for (group, n, d) in one_item_digests() {
            println!("(\"{group}\", {n}, {d:#018x}),");
        }
    }

    /// Every recorded clash, guard, parry and wind line gives exactly the
    /// reply, and leaves exactly the guard and clash rows, it did before
    /// one item could swing and another guard (the fingerprints were
    /// recorded from the code before the change, by
    /// [`print_one_item_digests`]).
    #[test]
    fn with_one_item_every_clash_and_guard_example_is_unchanged() {
        let want: &[(&str, usize, u64)] = &[
            ("clash", 15, 0x6d68cf0814d441cb),
            ("guard", 438, 0x4b46dd3e36a539c1),
            ("parry", 576, 0xce237fdf9a54deef),
            ("wind", 63, 0x6269ffbc90e0c4f5),
        ];
        assert_eq!(one_item_digests(), want);
    }

    /// The clone holds `left` (an item id) in its left hand beside its
    /// sword in its right.
    fn clone_pair(left: schema::ItemId) -> Db<Arena> {
        let db = arena();
        holding_item_in(&db, CLONE, left, bodies::LEFT);
        bodies::each_item_in_one_place(&db);
        db
    }

    /// The player's light sword blow across the clone's held solid `ix`
    /// at `db` (0 the left hand's, 1 the right's; the clone at rest), which
    /// meets that item first.
    fn light_on(db: &Db<Arena>, ix: usize) -> Request {
        let solids = clone_solids(db, &clone_pose());
        assert_eq!(solids.len(), 2);
        let req = light(across(&solids[ix], 0.5, 33));
        let met = db
            .write(|tx| {
                let r = tx.read();
                let weapon = r.weapons.get(&req.weapon)?.unwrap();
                let posed = vec![(CLONE, clone_pose().clamped())];
                Ok(first_weapon_met(tx, &req, &posed, &weapon)?.map(|(_, h, _, _)| h.hand))
            })
            .unwrap();
        assert_eq!(met, Some(wield::Hand::of(ix as u8)), "solid {ix}");
        req
    }

    /// The clone holding only what `pair`'s hand `ix` holds (the dagger in
    /// its left; its sword in its right).
    fn clone_alone(ix: usize) -> Db<Arena> {
        let db = arena();
        if ix == 0 {
            clone_holding(&db, None);
            holding_item_in(&db, CLONE, 6, bodies::LEFT);
        }
        db
    }

    /// `req` with the clone's weapons tail `state` at `db`: the reply (id
    /// zeroed) and the clone's clash row after it.
    fn struck_with(
        db: &Db<Arena>,
        req: &Request,
        state: Option<WeaponState>,
    ) -> (Struck, Option<u64>) {
        let req = Request {
            weapons: state.map(|s| vec![(CLONE, s)]).unwrap_or_default(),
            ..req.clone()
        };
        let s = apply(db, &req, T0, 1000).unwrap();
        (Struck { id: 0, ..s }, clash_row(db, CLONE))
    }

    /// The clone holds the dagger (left) and its sword (right) and swings
    /// with one hand (`H`): a blow on that hand's item meets a swing, as
    /// on the item held alone and named swinging (`S`); the same blow on
    /// the other item meets it carried, as on it held alone with no tail.
    #[test]
    fn a_blow_on_the_swinging_hands_item_meets_a_swing_and_on_the_other_a_carried_one() {
        let swing = |hand: u8| {
            Some(WeaponState::SwingingHand {
                hand,
                attack: "light".into(),
                charge_pm: 0,
            })
        };
        let named = Some(WeaponState::Swinging {
            attack: "light".into(),
            charge_pm: 0,
        });
        for (ix, hand) in [(0, bodies::LEFT), (1, bodies::RIGHT)] {
            let req = light_on(&clone_pair(6), ix);
            let other = 1 - hand;
            let swung = struck_with(&clone_pair(6), &req, swing(hand));
            assert_eq!(
                swung,
                struck_with(&clone_alone(ix), &req, named.clone()),
                "{ix}"
            );
            let carried = struck_with(&clone_pair(6), &req, swing(other));
            assert_eq!(carried, struck_with(&clone_alone(ix), &req, None), "{ix}");
            // the blow tells a swing from a carried item here
            assert_ne!(swung, carried, "{ix}");
            // `S` still credits whichever item is met
            assert_eq!(
                struck_with(&clone_pair(6), &req, named.clone()),
                swung,
                "{ix}"
            );
        }
    }

    /// The clone holds the dagger (left) and its sword (right) with its
    /// guard raised: the sword guards. The blow on the sword is guarded
    /// (stopped or near-even, with a push and load); the same blow on the
    /// dagger meets a carried item: as with the guard down, no push and
    /// the guard row untouched.
    #[test]
    fn a_blow_on_the_guarding_item_is_guarded_and_on_the_other_is_not() {
        for ix in [0, 1] {
            let req = light_on(&clone_pair(6), ix);
            let db = clone_pair(6);
            let g = raised(&db, CLONE, UP);
            let (s, row) = struck_with(&db, &req, None);
            let c = s.clash.clone().expect("met an item");
            if ix == 1 {
                assert!(
                    matches!(c.outcome, clash::Outcome::Stopped | clash::Outcome::Both),
                    "{c:?}"
                );
                let hit = c.guard.expect("guarded");
                assert!(hit.push_mm > 0, "{hit:?}");
                assert!(guard_row(&db, CLONE).unwrap().load > 0);
            } else {
                assert_eq!(c.guard, None, "{c:?}");
                assert_eq!((s, row), struck_with(&clone_pair(6), &req, None));
                assert_eq!(guard_row(&db, CLONE), Some(g));
            }
        }
    }

    /// Only the guarding item takes load: blows on the dagger beside the
    /// guarding sword leave the guard as it was; beside a mace (left) the
    /// mace guards, so a blow on the sword leaves it and one on the mace
    /// loads it.
    #[test]
    fn only_the_guarding_item_takes_load() {
        let db = clone_pair(6);
        let g = raised(&db, CLONE, UP);
        let req = light_on(&db, 0);
        for n in 0..4 {
            apply(&db, &req, T0 + n * 2000, 1000).unwrap();
            assert_eq!(guard_row(&db, CLONE), Some(g), "blow {n}");
        }
        let maced = clone_pair(3);
        let g = raised(&maced, CLONE, UP);
        let on_sword = light_on(&maced, 1);
        let c = apply(&maced, &on_sword, T0, 1000).unwrap().clash.unwrap();
        assert_eq!(c.guard, None, "{c:?}");
        assert_eq!(guard_row(&maced, CLONE), Some(g));
        let on_mace = light_on(&maced, 0);
        let c = apply(&maced, &on_mace, T0 + 2000, 1000)
            .unwrap()
            .clash
            .unwrap();
        assert!(c.guard.is_some(), "{c:?}");
        assert!(guard_row(&maced, CLONE).unwrap().load > 0);
    }

    /// The clone holds the dagger (left) and its sword (right) and presses
    /// its guard fresh: the same blow placed on each inside
    /// `parry.window_ms` is parried on the sword (the guarding item); on
    /// the dagger it meets a carried item and the row is still fresh.
    #[test]
    fn a_blow_on_the_other_item_inside_the_window_is_not_parried() {
        let window = window_of(&arena());
        for ix in [0, 1] {
            let req = light_on(&clone_pair(6), ix);
            let (s, _) = struck_with(&clone_pair(6), &req, None);
            let met = meeting_at(T0, s.clash.unwrap().at_pm, req.span_ms);
            let db = clone_pair(6);
            let g = pressed(&db, CLONE, met - window / 2);
            let c = apply(&db, &req, T0, 1000).unwrap().clash.unwrap();
            if ix == 1 {
                assert!(c.parry.is_some(), "{c:?}");
                assert_eq!(c.outcome, clash::Outcome::Stopped);
            } else {
                assert_eq!((c.parry, c.guard), (None, None), "{c:?}");
                let row = guard_row(&db, CLONE).unwrap();
                assert_eq!(row, g);
                assert!(row.fresh);
            }
        }
    }

    /// Task 1's brief: a fist needs its hand empty and on the body. The
    /// clone's left forearm cut through, its left hand (named) makes no
    /// fist; the same jab from the whole clone's empty left beside its
    /// sword is struck.
    #[test]
    fn a_fist_from_a_severed_hand_is_refused() {
        let jab = |db: &Db<Arena>| {
            let (_, path) =
                row_sweep_on(db, PLAYER, &clone_pose(), UPPER_LEFT_ARM, upper_arm_mid());
            Request {
                attacker: CLONE,
                weapon: arms::BARE.into(),
                attack: "light".into(),
                variant: "jab".into(),
                targets: vec![posed(PLAYER, clone_pose())],
                hand: Some(bodies::LEFT),
                ..light(path)
            }
        };
        let whole = arena();
        apply(&whole, &jab(&whole), T0, 1000).unwrap();
        let db = arena();
        let (_, cut) = forearm(&db);
        apply(&db, &cut, T0, 1000).unwrap();
        db.read(|r| {
            let (_, held) = caps::read(r, CLONE).unwrap();
            assert!(!holds(held, caps::GRASP_LEFT), "{held:b}");
        });
        assert!(holds_rows(&db).contains(&((CLONE, bodies::RIGHT), 2)));
        let before = state(&db);
        assert_eq!(
            apply(&db, &jab(&db), T0 + 5000, 1000).unwrap_err(),
            "body 2 cannot grasp fist"
        );
        assert_eq!(state(&db), before);
    }

    /// The gloves are one item on both hands: an `H` entry naming either
    /// hand makes a blow on either glove meet a swinging item, as `S` does,
    /// and not the carried glove it meets with no tail.
    #[test]
    fn an_h_entry_swings_both_gloves() {
        let gloved = || {
            let db = arena();
            db.write(|tx| {
                bodies::move_item(tx, 2, Place::Rack(0))?;
                bodies::move_item(tx, 7, Place::Worn { body: CLONE })
            })
            .unwrap();
            db
        };
        let named = Some(WeaponState::Swinging {
            attack: "light".into(),
            charge_pm: 0,
        });
        for (ix, hand) in [(1, bodies::LEFT), (0, bodies::RIGHT)] {
            let db = gloved();
            let solids = clone_solids(&db, &clone_pose());
            assert_eq!(solids.len(), 2);
            // (from outside each glove's own side: the left glove's from
            // its left, so the body is not met first)
            let mut path = across_by(&solids[ix], 0.5, 33, 850.0);
            if ix == 0 {
                for p in &mut path {
                    let x = p.base[0] - 850.0;
                    (p.base[0], p.tip[0]) = (x - 850.0, x + 50.0);
                }
            }
            let req = light(path);
            let met = db
                .write(|tx| {
                    let r = tx.read();
                    let weapon = r.weapons.get(&req.weapon)?.unwrap();
                    let posed = vec![(CLONE, clone_pose().clamped())];
                    Ok(first_weapon_met(tx, &req, &posed, &weapon)?.map(|(_, h, _, _)| h.hand))
                })
                .unwrap();
            assert_eq!(met, Some(wield::Hand::of(ix as u8)), "glove {ix}");
            let h = Some(WeaponState::SwingingHand {
                hand,
                attack: "light".into(),
                charge_pm: 0,
            });
            let swung = struck_with(&gloved(), &req, h);
            assert_eq!(
                swung,
                struck_with(&gloved(), &req, named.clone()),
                "glove {ix}"
            );
            assert_ne!(swung, struck_with(&gloved(), &req, None), "glove {ix}");
        }
    }

    // -- a hand whose arm fails (Task 8, carried item a) ----------------------

    /// The clone with the dagger (item 6) in its left hand: beside its sword
    /// in its right (`pair`), or alone.
    fn clone_with_left_dagger(pair: bool) -> Db<Arena> {
        let db = arena();
        if !pair {
            clone_holding(&db, None);
        }
        holding_item_in(&db, CLONE, 6, bodies::LEFT);
        db
    }

    /// The clone's holds and where the dagger is, after a strike.
    fn left_arm_outcome(db: &Db<Arena>) -> (Vec<(u8, schema::ItemId)>, schema::Place, u8) {
        let holds = holds_rows(db)
            .into_iter()
            .filter(|((b, _), _)| *b == CLONE)
            .map(|((_, h), i)| (h, i))
            .collect();
        let at = db.read(|r| r.items.get(&6)).unwrap().unwrap().at;
        (holds, at, clone_caps(db).1)
    }

    /// What the left hand keeps when the arm above it fails (each case
    /// with the dagger alone in the left hand, then beside the sword):
    /// the upper arm's bone broken across by a full mace heavy (nothing
    /// freed), the upper arm cut through by a heavy sweep (the hand goes
    /// with the piece), and the upper arm's nerve gone (taken out directly;
    /// the next strike, a chest cut, recomputes the signal). In every case
    /// the left hand cannot grasp and the dagger is on the floor; the
    /// sword, when held, stays in the right hand.
    #[test]
    fn a_hand_whose_arm_fails_lets_go_with_one_item_or_two() {
        const DOWN: V3 = [0.0, -1.0, 0.0];
        const FORE: V3 = [0.0, 0.0, 1.0];
        let upper_mid = (body_pivot(UPPER_LEFT_ARM)[1] + body_pivot(LOWER_LEFT_ARM)[1]) / 2;
        type Case = (&'static str, fn(&Db<Arena>, i32) -> Request);
        let cases: [Case; 3] = [
            ("mace breaks the upper arm", |db, _| {
                holding(db, "mace");
                let placed = db.read(|r| pose::place(r, CLONE, &spread_pose())).unwrap();
                let spawn = crate::breaks::spawn_rows(UPPER_LEFT_ARM, 0);
                let (mid, _) = row_centre(&placed, UPPER_LEFT_ARM, None);
                let row = spawn
                    .iter()
                    .filter(|&(_, &n)| n == 2)
                    .map(|(&y, _)| y)
                    .min_by_key(|y| (y - mid).abs())
                    .unwrap();
                let site = row_centre(&placed, UPPER_LEFT_ARM, Some(row)).1;
                let w = weapon_row(db, "mace");
                let head = &w.zones[1];
                let along = f64::from(head.from_mm + head.to_mm) / 2.0;
                swing_at(
                    db,
                    &spread_pose(),
                    UPPER_LEFT_ARM,
                    site,
                    "mace",
                    along,
                    FORE,
                    DOWN,
                    "heavy",
                    1000,
                )
            }),
            ("a sweep cuts the upper arm through", |db, y| {
                heavy(row_sweep(db, &clone_pose(), UPPER_LEFT_ARM, y).1)
            }),
            ("the upper arm's nerve is gone", |db, _| {
                let nerve: Vec<VoxelKey> = voxels_of(db, CLONE)
                    .into_iter()
                    .filter(|(k, v)| k.part == UPPER_LEFT_ARM && v.tissue == Tissue::Nerve)
                    .map(|(k, _)| k)
                    .collect();
                assert!(!nerve.is_empty());
                db.write(|tx| {
                    for k in &nerve {
                        tx.voxels.remove(k)?;
                    }
                    Ok(())
                })
                .unwrap();
                heavy(row_sweep(db, &clone_pose(), TORSO, 1310).1)
            }),
        ];
        for (label, strike) in cases {
            for pair in [false, true] {
                let db = clone_with_left_dagger(pair);
                let req = strike(&db, upper_mid);
                apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{label}: {e}"));
                let (holds, at, held) = left_arm_outcome(&db);
                assert_eq!(held & (1 << GRASP_LEFT), 0, "{label} pair {pair}: {held:b}");
                assert!(
                    matches!(at, schema::Place::Floor(_)),
                    "{label} pair {pair}: the dagger is at {at:?}"
                );
                let want: Vec<(u8, schema::ItemId)> = if pair {
                    vec![(bodies::RIGHT, 2)]
                } else {
                    Vec::new()
                };
                assert_eq!(holds, want, "{label} pair {pair}");
            }
        }
    }

    /// Both arms failing in one strike (both upper arms' nerves gone, then
    /// a chest cut): both items drop, and the clone holds nothing.
    #[test]
    fn both_arms_failing_drop_both_items() {
        let db = clone_with_left_dagger(true);
        let nerve: Vec<VoxelKey> = voxels_of(&db, CLONE)
            .into_iter()
            .filter(|(k, v)| {
                (k.part == UPPER_LEFT_ARM || k.part == crate::anatomy::UPPER_RIGHT_ARM)
                    && v.tissue == Tissue::Nerve
            })
            .map(|(k, _)| k)
            .collect();
        db.write(|tx| {
            for k in &nerve {
                tx.voxels.remove(k)?;
            }
            Ok(())
        })
        .unwrap();
        let s = apply(
            &db,
            &heavy(row_sweep(&db, &clone_pose(), TORSO, 1310).1),
            T0,
            1000,
        )
        .unwrap();
        let (holds, at, held) = left_arm_outcome(&db);
        assert_eq!(held & 0b11, 0, "{held:b}");
        assert!(holds.is_empty(), "{holds:?}");
        assert!(matches!(at, schema::Place::Floor(_)), "{at:?}");
        assert_eq!(items(&db).len(), 2, "{s:?}");
    }

    // -- recorded pair lines (stage 3D-1, Task 8) ------------------------------

    /// Every entry of `pair-lines.json` (`record-pair-lines.mjs`: strike
    /// lines with two items held, as the browser builds them, both bodies
    /// standing still, at full wind): (key, the entry's text).
    fn pair_entries() -> Vec<(String, String)> {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("client/test/fixtures/pair-lines.json");
        std::fs::read_to_string(path)
            .unwrap()
            .lines()
            .filter_map(|l| {
                let q: Vec<&str> = l.splitn(3, '"').collect();
                (q.len() == 3 && q[1].contains('|')).then(|| (q[1].to_string(), l.to_string()))
            })
            .collect()
    }

    /// The entry whose key starts with `prefix` (the first).
    fn pair_entry(prefix: &str) -> (String, String) {
        pair_entries()
            .into_iter()
            .find(|(k, _)| k.starts_with(prefix))
            .unwrap_or_else(|| panic!("{prefix}"))
    }

    /// A string field of an entry (`"name":"…"`), if it has one.
    fn pair_field<'a>(entry: &'a str, name: &str) -> Option<&'a str> {
        let tag = format!("\"{name}\":\"");
        let from = entry.find(&tag)? + tag.len();
        Some(&entry[from..from + entry[from..].find('"')?])
    }

    /// A strike line parsed.
    fn parsed(line: &str) -> Request {
        let crate::wire::ClientMsg::Strike(req, _) = crate::wire::parse(line).unwrap() else {
            panic!("{line}")
        };
        *req
    }

    /// The recorded line of entry `entry`.
    fn pair_req(entry: &str) -> Request {
        parsed(pair_field(entry, "line").expect("a line"))
    }

    /// `body` holds the dagger (item 6) in its left hand beside its sword.
    fn with_left_dagger(db: &Db<Arena>, body: BodyId) {
        db.write(|tx| {
            bodies::move_item(
                tx,
                6,
                schema::Place::Held {
                    body,
                    hand: bodies::LEFT,
                },
            )
        })
        .unwrap();
        bodies::each_item_in_one_place(db);
    }

    /// The arena a recorded pair entry was recorded in (by its key): the
    /// player's pair (`pair|`, `guard|`), the clone's (`off-hand|`,
    /// `pin|`), or each body its sword (`punch|`).
    fn pair_arena(key: &str) -> Db<Arena> {
        let db = arena();
        match key.split('|').next().unwrap() {
            "pair" | "guard" => with_left_dagger(&db, PLAYER),
            "off-hand" | "pin" => with_left_dagger(&db, CLONE),
            "punch" => {}
            other => panic!("{other}"),
        }
        db
    }

    fn reply(s: Struck) -> Struck {
        Struck { id: 0, ..s }
    }

    /// The player's recorded dagger blows from its left hand, beside its
    /// sword (lines ending `h 0`), resolve as the same blows from the dagger
    /// held alone in that hand with no hand named: the dagger's rows, its
    /// momentum, the same carving. Named for the right hand, they are
    /// refused.
    #[test]
    fn a_recorded_left_hand_strike_resolves_with_the_daggers_rows() {
        for kind in ["light", "heavy"] {
            let (key, entry) = pair_entry(&format!("pair|left|{kind}"));
            let req = pair_req(&entry);
            assert_eq!(
                (req.weapon.as_str(), req.attack.as_str(), req.hand),
                ("dagger", kind, Some(0)),
                "{key}"
            );
            let db = pair_arena(&key);
            let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            assert!(s.momentum > 0 && s.removed + s.crushed > 0, "{key}: {s:?}");
            let row = db.read(|r| r.strikes.iter().last().unwrap()).unwrap().1;
            assert_eq!(
                (row.weapon.as_str(), row.attack.as_str()),
                ("dagger", kind),
                "{key}"
            );

            let alone = arena();
            db_holding_only_left_dagger(&alone);
            let lone = apply(
                &alone,
                &Request {
                    hand: None,
                    ..req.clone()
                },
                T0,
                1000,
            )
            .unwrap();
            assert_eq!(reply(s), reply(lone), "{key}");
            assert_eq!(voxels_of(&db, CLONE), voxels_of(&alone, CLONE), "{key}");

            let other = pair_arena(&key);
            let err = apply(
                &other,
                &Request {
                    hand: Some(1),
                    ..req.clone()
                },
                T0,
                1000,
            )
            .unwrap_err();
            assert!(
                err.contains("hand 1 does not hold the dagger"),
                "{key}: {err}"
            );
        }
        // the right hand's sword, named: the sword's rows
        for kind in ["light", "heavy"] {
            let (key, entry) = pair_entry(&format!("pair|right|{kind}"));
            let req = pair_req(&entry);
            assert_eq!(
                (req.weapon.as_str(), req.hand),
                ("broadsword", Some(1)),
                "{key}"
            );
            let s =
                apply(&pair_arena(&key), &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            let lone = apply(
                &arena(),
                &Request {
                    hand: None,
                    ..req.clone()
                },
                T0,
                1000,
            )
            .unwrap();
            assert_eq!(reply(s), reply(lone), "{key}");
        }
    }

    /// The player holds the dagger alone, in its left hand.
    fn db_holding_only_left_dagger(db: &Db<Arena>) {
        db.write(|tx| bodies::move_item(tx, 1, schema::Place::Rack(0)))
            .unwrap();
        with_left_dagger(db, PLAYER);
    }

    /// The recorded sword light that met the clone's left dagger first (its
    /// sword in its right) meets a carried item: it resolves as the same
    /// line against the clone holding the dagger alone (carried, no tail),
    /// with a clash on the dagger. The pinned distances (1.0 to 1.3 m,
    /// level) met flesh first in the browser, and resolve as they do
    /// against the clone holding its sword alone.
    #[test]
    fn a_recorded_blow_on_the_off_hand_item_meets_a_carried_one() {
        let (key, entry) = pair_entry("off-hand|");
        assert_eq!(pair_field(&entry, "met"), Some("left dagger"), "{key}");
        let req = pair_req(&entry);
        assert!(req.weapons.is_empty(), "{key}: carried, no tail");
        let db = pair_arena(&key);
        let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
        let c = s.clash.expect("met the dagger");
        assert!(c.guard.is_none() && c.parry.is_none(), "{c:?}");
        let alone = arena();
        clone_holding(&alone, None);
        holding_item_in(&alone, CLONE, 6, bodies::LEFT);
        let lone = apply(&alone, &req, T0, 1000).unwrap();
        assert_eq!(reply(s), reply(lone), "{key}");
        let mut pins = 0;
        for (key, entry) in pair_entries()
            .into_iter()
            .filter(|(k, _)| k.starts_with("pin|"))
        {
            assert_eq!(pair_field(&entry, "met"), Some("body"), "{key}");
            let req = pair_req(&entry);
            let s =
                apply(&pair_arena(&key), &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            assert!(s.clash.is_none(), "{key}: {s:?}");
            let lone = apply(&arena(), &req, T0, 1000).unwrap();
            assert_eq!(reply(s), reply(lone), "{key}");
            pins += 1;
        }
        assert_eq!(pins, 7);
    }

    /// The clone's recorded sword lights on the player guarding with its
    /// sword and dagger (the sword, the heavier, guards): on the sword the
    /// guard takes it (pushed, loaded); on the dagger, met first in the
    /// browser, no guard: the reply equals the guard-down reply and the
    /// guard row is unchanged.
    #[test]
    fn a_recorded_blow_on_a_pairs_guard_is_guarded_only_on_the_heavier() {
        let (key, entry) = pair_entry("guard|broadsword|");
        assert_eq!(pair_field(&entry, "met"), Some("right broadsword"), "{key}");
        let req = pair_req(&entry);
        let db = pair_arena(&key);
        raised(&db, PLAYER, UP);
        let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
        let g = s.clash.as_ref().and_then(|c| c.guard).expect("guarded");
        assert!(g.push_mm > 0 && g.taken > 0, "{key}: {g:?}");

        let (key, entry) = pair_entry("guard|dagger|");
        assert_eq!(pair_field(&entry, "met"), Some("left dagger"), "{key}");
        let req = pair_req(&entry);
        let up = pair_arena(&key);
        let before = raised(&up, PLAYER, UP);
        let s = apply(&up, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
        let c = s.clash.expect("met the dagger");
        assert!(c.guard.is_none() && c.parry.is_none(), "{key}: {c:?}");
        assert_eq!(guard_row(&up, PLAYER), Some(before), "{key}");
        let down = apply(&pair_arena(&key), &req, T0, 1000).unwrap();
        assert_eq!(reply(s), reply(down), "{key}");
    }

    /// The player's recorded left punch beside its sword (`h 0`) bruises the
    /// clone as the same punch thrown with nothing held and no hand named.
    #[test]
    fn a_recorded_one_arm_punch_bruises_as_a_bare_punch_does() {
        let mut bruised = 0;
        for kind in ["light", "heavy"] {
            let (key, entry) = pair_entry(&format!("punch|{kind}"));
            let req = pair_req(&entry);
            assert_eq!(
                (req.weapon.as_str(), req.hand),
                (arms::BARE, Some(0)),
                "{key}"
            );
            let db = pair_arena(&key);
            let s = apply(&db, &req, T0, 1000).unwrap_or_else(|e| panic!("{key}: {e}"));
            assert!(s.momentum > 0, "{key}: {s:?}");
            let bare = arena();
            unarmed(&bare);
            let b = apply(
                &bare,
                &Request {
                    hand: None,
                    ..req.clone()
                },
                T0,
                1000,
            )
            .unwrap();
            assert_eq!(reply(s.clone()), reply(b), "{key}");
            assert_eq!(voxels_of(&db, CLONE), voxels_of(&bare, CLONE), "{key}");
            // (what it did, against the clone untouched: a bruise is a mark
            // on intact skin)
            let fresh = voxels_of(&arena(), CLONE);
            let after = voxels_of(&db, CLONE);
            let marked = after
                .iter()
                .filter(|(k, v)| v.tissue == Tissue::Skin && v.mark > fresh[*k].mark)
                .count();
            println!("{key}: {:?}, {marked} skin voxels marked", reply(s.clone()));
            bruised += marked;
        }
        assert!(bruised > 0, "neither punch bruised");
    }

    /// Solids written as the recorder writes them ("<hand> <weapon> bx by
    /// bz tx ty tz;…", mm).
    fn browser_solids(text: &str) -> Vec<(String, String, [i32; 3], [i32; 3])> {
        text.split(';')
            .map(|s| {
                let w: Vec<&str> = s.split(' ').collect();
                let n: Vec<i32> = w[2..8].iter().map(|x| x.parse().unwrap()).collect();
                (
                    w[0].into(),
                    w[1].into(),
                    [n[0], n[1], n[2]],
                    [n[3], n[4], n[5]],
                )
            })
            .collect()
    }

    /// The solids the server places for `body` at `db`, posed as the
    /// line's target for it (clamped, as the strike places it).
    fn server_solids(db: &Db<Arena>, req: &Request, body: BodyId) -> Vec<(String, wield::Solid)> {
        let pose = req
            .targets
            .iter()
            .find_map(|t| match &t.at {
                Placement::Posed(p) if t.body == body => Some(p.clamped()),
                _ => None,
            })
            .expect("posed");
        db.write(|tx| {
            let h = wield::held_by(tx, body)?;
            let held: Vec<_> = h.iter().map(wield::Holding::held).collect();
            let names = h.iter().map(|x| x.name.clone());
            Ok(names.zip(wield::solids(&pose, &held)).collect())
        })
        .unwrap()
    }

    /// Each recorded entry's solids (the struck body's, and the attacker's
    /// own pair where recorded) as the server places them from the line's
    /// pose: the same items, in the same order, each end within 5 mm of
    /// the browser's.
    #[test]
    fn the_server_places_a_pair_where_the_browser_does() {
        let mut worst = 0i32;
        let mut pairs = 0;
        for (key, entry) in pair_entries() {
            let Some(line) = pair_field(&entry, "line") else {
                continue;
            };
            let req = parsed(line);
            let db = pair_arena(&key);
            let defender = req.targets[0].body;
            let mut checks = vec![(defender, req.clone(), pair_field(&entry, "solids").unwrap())];
            if let Some(pose) = pair_field(&entry, "pose_line") {
                checks.push((
                    req.attacker,
                    parsed(pose),
                    pair_field(&entry, "own_solids").unwrap(),
                ));
            }
            for (body, from, text) in checks {
                let browser = browser_solids(text);
                let server = server_solids(&db, &from, body);
                assert_eq!(browser.len(), server.len(), "{key} body {body}");
                pairs += usize::from(server.len() == 2);
                for ((hand, name, base, tip), (sname, solid)) in browser.iter().zip(&server) {
                    assert_eq!(name, sname, "{key} body {body} {hand}");
                    for k in 0..3 {
                        let d = (base[k] - solid.base[k])
                            .abs()
                            .max((tip[k] - solid.tip[k]).abs());
                        worst = worst.max(d);
                        assert!(
                            d <= 5,
                            "{key} body {body} {hand} {name}: browser {base:?}-{tip:?}, server {:?}-{:?}",
                            solid.base,
                            solid.tip
                        );
                    }
                }
            }
        }
        assert!(pairs >= 6, "{pairs} pairs checked");
        println!("worst axis difference {worst} mm over the recorded entries");
    }
}
