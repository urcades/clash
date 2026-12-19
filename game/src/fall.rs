//! The arena (project 10, slice 2): falls.
//!
//! A body leaving a surface falls under gravity in the browser (Move for
//! the player, the clone's own step for the clone, one tracker for both:
//! `fall.js`). When it lands the page sends a `fall` line: the body, the
//! highest its feet were since it left the ground, whether it came down
//! on its feet, and its pose at the landing. The server judges the rest
//! and the landing is a blow by the force model ([`land`]):
//!
//! - **The drop** is held to what the server knows: the landing is on the
//!   highest top under the body's hull at its held place
//!   (`place::Held`), and the top it fell from is no higher than the
//!   highest top within `fall.reach_mm` of the landing plus
//!   `place.rise_mm` (a jump), nor higher than the body was last seen plus
//!   the rise a report may make (`place.rise_*`). A page can claim a
//!   smaller fall than it had (it can always not report one: the page
//!   moves the bodies), never a bigger one than the place allows.
//! - **The speed down** is the drop's under real gravity (9.81 m/s²; Move
//!   falls faster for feel, 27.5 m/s², but the hurt follows the height).
//! - **On the feet** the legs give: they take the energy of a drop of
//!   `fall.give_mm`, each leg half of it, a leg giving its half only if
//!   it stands, nothing if its bone is fully broken, half if partly, and
//!   by the share of its muscle still intact. What is left lands as the
//!   blow's speed: √(2 g (drop − give)). Off the feet (the page says so,
//!   or the body cannot stand, or is out or dead) nothing gives: a body
//!   still upright lands on its back (its pose pitched back a quarter
//!   turn), a lying one on whatever is lowest.
//! - **The blow** is the body's mass (its voxels now, what it holds,
//!   stows and carries, and its armour at `armour.*_g` a voxel) × that
//!   speed, in the game's units, × `fall.blow_pm`: how much of a falling
//!   body's momentum lands on the part that touches (the rest is the
//!   body's own give). It is struck by the place's face, a blunt slab of
//!   contact area `fall.area`, rising from under the lowest voxels
//!   (across both feet on the feet) through the body: the strike carving
//!   every blow takes ([`crate::strike::apply_landing`]), one transaction.
//! - **Onto spikes** (hazards, slice 1; spikes that kill, 2026-12-09):
//!   where blocks of the material named [`SPIKES`] stand under the body
//!   (under any of its voxels a spike's height can reach), the place's
//!   face is their points. Each spike, at most `spikes.most` of them
//!   (nearest the middle of the lowest voxels first), is a thrust: a
//!   pointed piercing zone of contact area `spikes.area`, as long as the
//!   spike is tall, rising its whole height up through the body at that
//!   point ([`spikes_under`], [`spike_path`], [`spike`]), each its own
//!   transaction. However far the body fell, each starts with
//!   `spikes.units` (the body's weight carries it down the spike): nothing
//!   stops it, plate and bone included. The same for both bodies.
//! - **Into water** (hazards, slice 2): each metre of water over the
//!   landing's top (the server's level there, `water.rs`) takes
//!   `water.catch_pm` per mille of a metre off the drop; and ice over water
//!   under the body takes the blow as a block takes a blunt face
//!   (`water::ice_blow`).

use fold3::schema::Db;

use crate::anatomy::{LEFT_FOOT, LEFT_LEG, RIGHT_FOOT, RIGHT_LEG};
use crate::caps;
use crate::pose::{self, Placed, Pose};
use crate::schema::{Arena, ArenaRead, BodyId, Contact, PartIx, Place, Tissue, VoxelKey, VoxelState, Weapon, Zone};
use crate::strike::{Ground, Sample, Struck};
use crate::tuning;

/// mm: half the place's slab's thickness as it rises under the body (a
/// foot's half length).
pub const SLAB_HALF_MM: i32 = 100;
/// mm: how far the slab rises into the body, past where it first meets it.
pub const DEPTH_MM: i32 = 400;
/// The samples of the slab's rise.
const SAMPLES: usize = 9;
/// (Spikes that kill) the samples of a spike's rise: a 1.8 m rise in
/// steps the carving's substeps keep within half a voxel.
const SPIKE_SAMPLES: usize = 17;
/// mm: the grid the highest top within reach is looked for on.
const REACH_STEP_MM: i32 = 500;
/// Real gravity, mm/s².
pub const G_MM_S2: f64 = 9810.0;
/// The most `fall` lines one connection may send in a second.
pub const PER_SECOND: u32 = 4;

/// (Hazards, slice 1) The material whose blocks are points, known by name.
pub const SPIKES: &str = "spikes";
/// mm: the most of a spike's height that is its point, as a weapon (a
/// sanity cap: the hall's moat spikes are 1.8 m).
const POINT_MM: i32 = 4000;

/// The `spikes.*` knobs, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SpikeKnobs {
    pub give_pm: i64,
    pub area: i64,
    pub most: i64,
    /// (Spikes that kill) whole units each spike's strike starts with.
    pub units: i64,
}

impl SpikeKnobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<SpikeKnobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(SpikeKnobs { give_pm: get("spikes.give_pm")?, area: get("spikes.area")?, most: get("spikes.most")?, units: get("spikes.units")? })
    }
}

/// The `fall.*` knobs, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub give_mm: i64,
    pub blow_pm: i64,
    pub area: i64,
    pub reach_mm: i64,
    pub rise_mm: i64,
    pub lethal_mm: i64,
    pub burst_mm: i64,
    pub terminal_mm_s: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs {
            give_mm: get("fall.give_mm")?,
            blow_pm: get("fall.blow_pm")?,
            area: get("fall.area")?,
            reach_mm: get("fall.reach_mm")?,
            rise_mm: get("place.rise_mm")?,
            lethal_mm: get("fall.lethal_mm")?,
            burst_mm: get("fall.burst_mm")?,
            terminal_mm_s: get("fall.terminal_mm_s")?,
        })
    }
}

/// A landing as the page reports it: the body, the highest its feet were
/// in the fall (mm), whether it came down on its feet, and its pose at
/// the landing (its place already held by the session, `place::Held`).
#[derive(Clone, Debug, PartialEq)]
pub struct Landing {
    pub body: BodyId,
    pub top_mm: i32,
    pub feet: bool,
    pub pose: Pose,
    /// (Bodies, slice 1) a piece's transform (its root bone's frame,
    /// position mm, quaternion × 10000): `pose` is then its folded pose.
    pub at: Option<[i32; 7]>,
    /// The server saw the fall itself (`falls.rs`, from the poses): its top
    /// is already held to what gravity takes a body down in the time it
    /// was seen in the air, so it is not held to the place's heights near
    /// the landing as well (a body off a tower lands far from it).
    pub seen: bool,
}

/// The highest top under a body's hull standing at `p` (mm), at or below
/// its feet: where it lands.
pub fn landing_y(b: &crate::place::Built, p: [i32; 3]) -> i32 {
    let h = crate::place::HULL_MM - 10;
    let mut best: Option<i32> = None;
    for (dx, dz) in [(0, 0), (-1, -1), (1, -1), (-1, 1), (1, 1)] {
        if let Some(g) = b.ground_at(p[0] + dx * h, p[2] + dz * h, p[1].saturating_add(1)) {
            best = Some(best.map_or(g, |t: i32| t.max(g)));
        }
    }
    best.unwrap_or(p[1])
}

/// The highest a fall landing at (x, z) can have begun: the highest top
/// within `reach_mm` of it (on a 0.5 m grid), plus `rise_mm` (a jump).
pub fn highest_from(b: &crate::place::Built, x: i32, z: i32, reach_mm: i64, rise_mm: i64) -> i32 {
    let reach = i32::try_from(reach_mm.clamp(0, 64_000)).unwrap_or(0);
    let n = reach / REACH_STEP_MM;
    let mut top = i32::MIN;
    for j in -n..=n {
        for i in -n..=n {
            let (px, pz) = b.clamp_xz(x + i * REACH_STEP_MM, z + j * REACH_STEP_MM, 0);
            top = top.max(b.top(px, pz));
        }
    }
    top.saturating_add(i32::try_from(rise_mm.clamp(0, 100_000)).unwrap_or(0))
}

/// The drop judged (mm, 0 or more): from the claimed top held under
/// `bound` (the highest the place allows) down to `land`.
pub fn drop_mm(claimed_top: i32, bound: i32, land: i32) -> i64 {
    (i64::from(claimed_top.min(bound)) - i64::from(land)).max(0)
}

/// The blow's starting momentum, whole units: `mass_g` × √(2 g (`drop` −
/// `give`)) (mm/s) in the game's units, × `blow_pm` ÷ 1000. 0 when the
/// legs take it all.
pub fn units(mass_g: i64, drop_mm: i64, give_mm: i64, blow_pm: i64) -> i32 {
    let left = (drop_mm - give_mm.max(0)).max(0);
    if left == 0 || mass_g <= 0 {
        return 0;
    }
    let speed = (2.0 * G_MM_S2 * left as f64).sqrt() as i128;
    let pm = i128::from(mass_g) * speed * i128::from(crate::force::units_per_kns()) / 1_000_000;
    let pm = pm * i128::from(blow_pm.clamp(0, 100_000)) / 1000;
    i32::try_from((pm + 500) / 1000).unwrap_or(i32::MAX)
}

/// The speed down left after the legs' give, mm/s.
pub fn speed_mm_s(drop_mm: i64, give_mm: i64) -> i64 {
    let left = (drop_mm - give_mm.max(0)).max(0);
    (2.0 * G_MM_S2 * left as f64).sqrt() as i64
}

/// Every voxel of `body`'s `part`, as `r` holds them.
fn part_voxels(r: &ArenaRead<'_>, body: BodyId, part: PartIx) -> fold3::Result<Vec<crate::schema::VoxelRow>> {
    let at = |c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    r.voxels.range(at(i16::MIN)..=at(i16::MAX)).map(|row| row.map(|(_, v)| v)).collect()
}

/// How much of the legs' give `body` has, per mille: each leg half, if
/// it stands (`caps`), nothing with its bone fully broken, half partly,
/// × the share of its leg's and foot's muscle still intact.
pub fn legs_pm(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let (_, held) = caps::read(r, body)?;
    let mut sum = 0;
    for (cap, leg, foot) in [(caps::STAND_LEFT, LEFT_LEG, LEFT_FOOT), (caps::STAND_RIGHT, RIGHT_LEG, RIGHT_FOOT)] {
        if held & (1 << cap) == 0 {
            continue;
        }
        let mut broke = 1000;
        for seg in crate::breaks::segments(leg) {
            if let Some(b) = r.breaks.get(&(body, leg, *seg))? {
                broke = broke.min(if b.level >= crate::breaks::FULLY { 0 } else { 500 });
            }
        }
        let (mut now, mut spawn) = (0i64, 0i64);
        for part in [leg, foot] {
            now += part_voxels(r, body, part)?.iter().filter(|v| v.tissue == Tissue::Muscle && v.state == VoxelState::Intact).count() as i64;
            spawn += i64::from(r.baseline.get(&(body, part, Tissue::Muscle))?.unwrap_or(0));
        }
        let muscle = if spawn > 0 { (now * 1000 / spawn).min(1000) } else { 1000 };
        sum += 500 * broke / 1000 * muscle / 1000;
    }
    Ok(sum)
}

/// What `body` weighs as it lands, grams: its voxels now, what it holds,
/// wears on its hands, stows and carries (their rows' parts), and its
/// armour's voxels at `armour.plate_g`, `armour.mail_g` and
/// `armour.cloth_g` each.
pub fn mass_g(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let mut g = crate::build::body_weight_g(r, body)?;
    // (inventory, slice 4: and what is in the pack it wears)
    let pack = crate::gear::worn_pack(r, body)?;
    // (performance pass, slice 4: the items on it and in its pack, not
    // every item)
    let mut held = crate::items::held(r, crate::schema::Holder::Body(body))?;
    if let Some(p) = pack {
        held.extend(crate::items::held(r, crate::schema::Holder::Item(p))?);
    }
    for (_, item) in held {
        let mine = match item.at {
            Place::Held { body: b, .. } | Place::Worn { body: b } | Place::Stowed { body: b } | Place::Carried { body: b, .. } | Place::Hung { body: b, .. } | Place::Pocket { body: b, .. } => b == body,
            Place::InPack { pack: p, .. } => Some(p) == pack,
            _ => false,
        };
        if mine && let Some(w) = r.weapons.get(&item.weapon)? {
            g += crate::arms::weight_in(r, &w)?;
        }
    }
    Ok(g + armour_g(r, body)?)
}

/// What the armour `body` wears weighs, grams: its voxels at
/// `armour.plate_g`, `armour.mail_g` and `armour.cloth_g` each (mg).
pub fn armour_g(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let knob = |k: &str| tuning::value_in(r, k);
    let (plate, mail, cloth) = (knob("armour.plate_g")?, knob("armour.mail_g")?, knob("armour.cloth_g")?);
    let (ceramic, aramid) = (knob("armour.ceramic_g")?, knob("armour.aramid_g")?);
    let mut armour_mg = 0i64;
    // (performance pass, slice 4: the items on it, not every item)
    for (id, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if let Place::Armour { body: b, .. } = item.at
            && b == body
        {
            // (outfits as items: an outfit item's voxels its own share of its mass)
            let share = crate::outfits::voxel_mg(&item.weapon);
            for v in crate::items::voxels_of(r, id)? {
                armour_mg += if let Some(mg) = share { mg } else { match crate::items::MATERIALS.get(v.material as usize) {
                    Some(&"mail") => mail,
                    Some(&"cloth") => cloth,
                    Some(&"ceramic") => ceramic,
                    Some(&"aramid") => aramid,
                    _ => plate,
                } };
            }
        }
    }
    Ok(armour_mg / 1000)
}

/// The place's face as a blunt weapon row `length_mm` long: one blunt
/// zone, [`SLAB_HALF_MM`] thick each side, of contact area `area`.
pub fn ground(length_mm: i32, area: i64) -> Weapon {
    let length_mm = length_mm.max(1);
    Weapon {
        grip_mm: 0,
        length_mm,
        hands: 1,
        speed_pm: 0,
        zones: vec![Zone {
            from_mm: 0,
            to_mm: length_mm,
            contact: Contact::Blunt,
            half_thickness_mm: SLAB_HALF_MM,
            contact_area: i32::try_from(area.clamp(0, 100_000)).unwrap_or(0),
            pointed: false,
            soft: false,
            spikes: 0,
            pierce_pm: 1000,
        }],
        parts: Vec::new(),
        plate: None,
        parry_ms: 0,
    }
}

/// A spike's point as a weapon row `length_mm` long: one pointed piercing
/// zone (a thrust, [`crate::force::is_thrust`]), as thick as the spike, of
/// contact area `area`.
pub fn spike(length_mm: i32, half_thickness_mm: i32, area: i64) -> Weapon {
    let mut w = ground(length_mm, area);
    let z = &mut w.zones[0];
    z.contact = Contact::Piercing;
    z.pointed = true;
    z.half_thickness_mm = half_thickness_mm.max(1);
    w
}

/// The spikes a body posed as `placed`, landing on `land` (mm) with its
/// feet at `feet_y`, comes down on: the blocks of [`SPIKES`] under one of
/// its voxels that the spike's height reaches (no higher over its lowest
/// voxel than the spike is tall), their tops no higher than its feet and
/// no deeper than [`DEPTH_MM`] under the landing, nearest the middle of
/// its lowest voxels (those within a voxel of the lowest) first.
pub fn spikes_under(b: &crate::place::Built, placed: &[Placed], land: i32, feet_y: i32) -> Vec<[i32; 6]> {
    let Some(m) = b.plan.materials.iter().position(|m| m.name == SPIKES) else {
        return Vec::new();
    };
    let low = placed.iter().map(|p| p.world_mm[1]).fold(f32::INFINITY, f32::min);
    if !low.is_finite() {
        return Vec::new();
    }
    let v = crate::voxels::VOXEL_MM as f32;
    let patch: Vec<[f32; 3]> = placed.iter().filter(|p| p.world_mm[1] <= low + v).map(|p| p.world_mm).collect();
    let n = patch.len() as f32;
    let c = [patch.iter().map(|p| p[0]).sum::<f32>() / n, patch.iter().map(|p| p[2]).sum::<f32>() / n];
    let (mut x0, mut z0, mut x1, mut z1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for p in &patch {
        x0 = x0.min(p[0] - v / 2.0);
        x1 = x1.max(p[0] + v / 2.0);
        z0 = z0.min(p[2] - v / 2.0);
        z1 = z1.max(p[2] + v / 2.0);
    }
    // (spikes that kill: the whole body's footprint, not only its lowest
    // voxels)
    for p in placed {
        x0 = x0.min(p.world_mm[0] - v / 2.0);
        x1 = x1.max(p.world_mm[0] + v / 2.0);
        z0 = z0.min(p.world_mm[2] - v / 2.0);
        z1 = z1.max(p.world_mm[2] + v / 2.0);
    }
    let mut found: Vec<[i32; 6]> = Vec::new();
    b.near_ids(x0.floor() as i32, z0.floor() as i32, x1.ceil() as i32, z1.ceil() as i32, |id| {
        let Some(k) = b.block(id) else { return };
        if usize::try_from(k[6]).ok() != Some(m) || k[4] > feet_y + 60 || k[4] < land - DEPTH_MM {
            return;
        }
        let bx = [k[0], k[1], k[2], k[3], k[4], k[5]];
        let reach = low + v + (k[4] - k[1]).clamp(1, POINT_MM) as f32;
        let under = placed.iter().map(|p| p.world_mm).any(|p| {
            p[1] <= reach
                && (p[0] + v / 2.0) > k[0] as f32
                && (p[0] - v / 2.0) < k[3] as f32
                && (p[2] + v / 2.0) > k[2] as f32
                && (p[2] - v / 2.0) < k[5] as f32
        });
        if under && !found.contains(&bx) {
            found.push(bx);
        }
    });
    let d = |k: &[i32; 6]| {
        let (x, z) = ((k[0] + k[3]) as f32 / 2.0 - c[0], (k[2] + k[5]) as f32 / 2.0 - c[1]);
        x * x + z * z
    };
    found.sort_by(|a, b| d(a).total_cmp(&d(b)).then(a.cmp(b)));
    found
}

/// A spike's rise into a body: its point, under the lowest voxels at the
/// spike's middle, rising the spike's whole height (spikes that kill: not
/// [`DEPTH_MM`]) in [`SPIKE_SAMPLES`] samples, its base that length under
/// it: at the end the spike stands through the body from under its lowest
/// voxel to its height over it. With that length.
pub fn spike_path(placed: &[Placed], k: &[i32; 6]) -> Option<(Vec<Sample>, i32)> {
    let low = placed.iter().map(|p| p.world_mm[1]).fold(f32::INFINITY, f32::min);
    if !low.is_finite() {
        return None;
    }
    let v = crate::voxels::VOXEL_MM as f32;
    let length = (k[4] - k[1]).clamp(1, POINT_MM);
    let (x, z) = ((k[0] + k[3]) as f32 / 2.0, (k[2] + k[5]) as f32 / 2.0);
    let y0 = low - v / 2.0 - 5.0;
    let path = (0..SPIKE_SAMPLES)
        .map(|i| {
            let y = y0 + length as f32 * i as f32 / (SPIKE_SAMPLES - 1) as f32;
            Sample { base: [x, y - length as f32, z], tip: [x, y, z] }
        })
        .collect();
    Some((path, length))
}

/// Whether `pose` stands upright (its root tilted less than 45°).
fn upright(pose: &Pose) -> bool {
    pose.pitch_mrad.abs() < 785 && pose.roll_mrad.abs() < 785
}

/// A body landing off its feet still upright lands on its back: its pose
/// pitched back a quarter turn (its front up).
pub fn on_back(pose: &Pose) -> Pose {
    Pose { pitch_mrad: -1571, roll_mrad: 0, ..*pose }
}

/// The slab's rise under `placed` (a body posed at its landing): a
/// horizontal segment just under its lowest voxels, centred under them and
/// across them along whichever of the body's two level axes (its left or
/// its front, by `yaw_mrad`) they spread further on, rising [`DEPTH_MM`]
/// in [`SAMPLES`] samples. With its length.
pub fn slab_path(placed: &[Placed], yaw_mrad: i32) -> Option<(Vec<Sample>, i32)> {
    let low = placed.iter().map(|p| p.world_mm[1]).fold(f32::INFINITY, f32::min);
    if !low.is_finite() {
        return None;
    }
    let v = crate::voxels::VOXEL_MM as f32;
    let patch: Vec<[f32; 3]> = placed.iter().filter(|p| p.world_mm[1] <= low + v).map(|p| p.world_mm).collect();
    let n = patch.len() as f32;
    let c = [patch.iter().map(|p| p[0]).sum::<f32>() / n, 0.0, patch.iter().map(|p| p[2]).sum::<f32>() / n];
    let yaw = f64::from(yaw_mrad) / 1000.0 + std::f64::consts::PI;
    let (cy, sy) = (yaw.cos() as f32, yaw.sin() as f32);
    let axes = [[cy, -sy], [sy, cy]];
    let spread = |a: [f32; 2]| patch.iter().map(|p| ((p[0] - c[0]) * a[0] + (p[2] - c[2]) * a[1]).abs()).fold(0.0f32, f32::max);
    let a = if spread(axes[0]) >= spread(axes[1]) { axes[0] } else { axes[1] };
    let half = spread(a) + SLAB_HALF_MM as f32;
    let y0 = low - v / 2.0 - SLAB_HALF_MM as f32 - 5.0;
    let path = (0..SAMPLES)
        .map(|i| {
            let y = y0 + DEPTH_MM as f32 * i as f32 / (SAMPLES - 1) as f32;
            Sample {
                base: [c[0] - a[0] * half, y, c[2] - a[1] * half],
                tip: [c[0] + a[0] * half, y, c[2] + a[1] * half],
            }
        })
        .collect();
    Some((path, (2.0 * half).ceil() as i32))
}

/// What a landing comes to, before it is struck: the blow's momentum
/// (whole units, 0: nothing lands), the pose it lands in, the slab's rise
/// and the weapon it is, and the time the rise takes (ms).
#[derive(Clone, Debug, PartialEq)]
pub struct Judged {
    pub drop_mm: i64,
    pub feet: bool,
    pub units: i32,
    pub pose: Pose,
    pub path: Vec<Sample>,
    pub span_ms: i32,
    pub ground: Weapon,
    /// (Hazards, slice 1) onto spikes: each point's rise and weapon, and
    /// (spikes that kill) the units each starts with, `spikes.units`
    /// whatever the fall (`units` is the fall's blow, unused on spikes).
    pub points: Vec<(Vec<Sample>, Weapon)>,
    pub units_each: i32,
    /// (Bodies, slice 1) a piece's transform, as it landed; and where it
    /// landed (mm: its voxels' middle, at the top it met)
    pub at: Option<[i32; 7]>,
    pub spot: [i32; 3],
    /// The place's face's contact area (`fall.area`).
    pub ground_area: i64,
}

/// Judge `l` as `r` holds the arena (see the module's header), the water
/// as it stands at the plan's levels or its rows' start.
pub fn judge(r: &ArenaRead<'_>, l: &Landing) -> fold3::Result<Result<Judged, String>> {
    judge_at(r, l, 0)
}

/// (Hazards, slice 2) The water over a landing's top `land` at (x, z) at
/// `now_ms` (mm, 0 or more), and the drop it leaves of `drop`: each metre
/// of it takes `water.catch_pm` per mille of a metre.
pub fn caught(r: &ArenaRead<'_>, x: i32, z: i32, land: i32, drop: i64, now_ms: u64) -> fold3::Result<(i64, i64)> {
    let depth = crate::water::level_at(r, x, z, now_ms)?.map_or(0, |l| i64::from(l) - i64::from(land)).max(0);
    if depth == 0 {
        return Ok((0, drop));
    }
    let k = crate::water::Knobs::read(r)?;
    Ok((depth, (drop - depth * k.catch_pm.max(0) / 1000).max(0)))
}

/// [`judge`] at `now_ms` (the water's levels then).
pub fn judge_at(r: &ArenaRead<'_>, l: &Landing, now_ms: u64) -> fold3::Result<Result<Judged, String>> {
    judge_in(r, l, now_ms, crate::place::get())
}

/// [`judge_at`] in the place `b` (spikes that kill: a test lands in the
/// hall).
pub fn judge_in(r: &ArenaRead<'_>, l: &Landing, now_ms: u64, b: &crate::place::Built) -> fold3::Result<Result<Judged, String>> {
    let row = r.pieces.get(&l.body)?;
    if !r.bodies.contains(&l.body)? || row.is_some() != l.at.is_some() || row.as_ref().is_some_and(|p| p.kind == crate::schema::Kind::Item) {
        return Ok(Err(format!("body {} cannot land", l.body)));
    }
    let k = Knobs::read(r)?;
    let pose = l.pose.clamped();
    // (bodies, slice 1) a piece lands where its voxels are: placed by its
    // transform and folded pose, as a strike places it, its spot their
    // middle at their lowest
    let piece = match l.at {
        Some(at) => {
            let Some(bones) = pose::piece_bones(&pose, at) else {
                return Ok(Err(format!("piece {}: the quaternion is zero", l.body)));
            };
            let placed = pose::place_with(r, l.body, &bones)?;
            if placed.is_empty() {
                return Ok(Err(format!("body {} has nothing to land on", l.body)));
            }
            let n = placed.len() as f32;
            let mid = |k: usize| (placed.iter().map(|p| p.world_mm[k]).sum::<f32>() / n).round() as i32;
            let low = placed.iter().map(|p| p.world_mm[1]).fold(f32::INFINITY, f32::min) - crate::voxels::VOXEL_MM as f32 / 2.0;
            let spot = [mid(0), low.round() as i32, mid(2)];
            Some((placed, spot))
        }
        None => None,
    };
    let foot = piece.as_ref().map_or(pose.pos_mm, |(_, spot)| *spot);
    let land = landing_y(b, foot);
    let bound = highest_from(b, foot[0], foot[2], k.reach_mm, k.rise_mm);
    let drop = if l.seen { (i64::from(l.top_mm) - i64::from(land)).max(0) } else { drop_mm(l.top_mm, bound, land) };
    // (hazards, slice 2: deep water catches it)
    let (_, drop) = caught(r, foot[0], foot[2], land, drop, now_ms)?;
    let (_, held) = caps::read(r, l.body)?;
    let has = |c: u8| held & (1 << c) != 0;
    let feet = l.at.is_none() && l.feet && has(caps::ALIVE) && has(caps::CONSCIOUS) && (has(caps::STAND_LEFT) || has(caps::STAND_RIGHT));
    let mut give = if feet { k.give_mm * legs_pm(r, l.body)? / 1000 } else { 0 };
    let mass = mass_g(r, l.body)?;
    let (pose, placed) = match piece {
        Some((placed, _)) => (pose, placed),
        None => {
            let pose = if !feet && upright(&pose) { on_back(&pose) } else { pose };
            let placed = pose::place(r, l.body, &pose)?;
            (pose, placed)
        }
    };
    let Some((path, length)) = slab_path(&placed, pose.yaw_mrad) else {
        return Ok(Err(format!("body {} has nothing to land on", l.body)));
    };
    // (hazards, slice 1) onto spikes: the legs give less; (spikes that
    // kill) each point's strike is `spikes.units`, whatever the fall
    let sk = SpikeKnobs::read(r)?;
    let mut under = spikes_under(b, &placed, land, foot[1]);
    under.truncate(usize::try_from(sk.most.max(1)).unwrap_or(1));
    if !under.is_empty() {
        give = give * sk.give_pm.clamp(0, 1000) / 1000;
    }
    // (the tower) no faster than the air lets a body fall: the drop that
    // speed is reached by, past the legs' give
    let hit = if k.terminal_mm_s > 0 { drop.min(give + k.terminal_mm_s * k.terminal_mm_s / (2 * G_MM_S2 as i64)) } else { drop };
    let units = units(mass, hit, give, k.blow_pm);
    let points: Vec<(Vec<Sample>, Weapon)> = under
        .iter()
        .filter_map(|bx| spike_path(&placed, bx).map(|(p, len)| (p, spike(len, (bx[3] - bx[0]).min(bx[5] - bx[2]) / 2, sk.area))))
        .collect();
    let units_each = if points.is_empty() { 0 } else { i32::try_from(sk.units.max(0)).unwrap_or(i32::MAX) };
    let speed = speed_mm_s(hit, give).max(1);
    let span_ms = i32::try_from(i64::from(DEPTH_MM) * 1000 / speed).unwrap_or(1).clamp(1, crate::strike::MAX_SPAN_MS);
    let spot = [foot[0], land, foot[2]];
    Ok(Ok(Judged { drop_mm: drop, feet, units, pose, path, span_ms, ground: ground(length, k.area), points, units_each, at: l.at, spot, ground_area: k.area }))
}

/// `l` lands: judged ([`judge`]) and, when anything lands, struck
/// ([`crate::strike::apply_landing`]) in one transaction. `None` when the
/// legs (or a short drop) took it all. Onto spikes, each point is struck
/// in turn, each its own transaction, however short the drop; the last
/// point's strike is returned.
pub fn land(db: &Db<Arena>, l: &Landing, now_ms: u64) -> Result<Option<Struck>, String> {
    land_in(db, l, now_ms, crate::place::get())
}

/// [`land`] in the place `b`.
pub fn land_in(db: &Db<Arena>, l: &Landing, now_ms: u64, b: &crate::place::Built) -> Result<Option<Struck>, String> {
    let j = db.read(|r| judge_in(r, l, now_ms, b)).map_err(|e| format!("could not judge the landing: {e}"))??;
    if j.units <= 0 && (j.points.is_empty() || j.units_each <= 0) {
        return Ok(None);
    }
    // (hazards, slice 2: ice over water under it takes the blow too)
    crate::water::ice_blow(db, if j.at.is_some() { j.spot } else { j.pose.pos_mm }, j.units, now_ms)?;
    let at = match j.at {
        Some(at) => crate::strike::Placement::Folded(at, j.pose),
        None => crate::strike::Placement::Posed(j.pose),
    };
    if j.points.is_empty() {
        let g = Ground { weapon: j.ground.clone(), units: j.units };
        let struck = crate::strike::apply_landing_at(db, l.body, at, j.path.clone(), j.span_ms, &g, now_ms)?;
        return Ok(Some(after(db, l.body, &j, now_ms)?.unwrap_or(struck)));
    }
    let mut last = None;
    if j.units_each > 0 {
        for (path, weapon) in j.points {
            let g = Ground { weapon, units: j.units_each };
            last = Some(crate::strike::apply_landing_at(db, l.body, at.clone(), path, j.span_ms, &g, now_ms)?);
        }
    }
    Ok(last)
}

/// (The tower greybox) a body (not a piece) that came down `fall.lethal_mm`
/// or more is struck again by the same blow: head first; from
/// `fall.burst_mm`, on its front and its back as well. The last strike, if
/// any.
fn after(db: &Db<Arena>, body: BodyId, j: &Judged, now_ms: u64) -> Result<Option<Struck>, String> {
    let k = db.read(Knobs::read).map_err(|e| e.to_string())?;
    if j.at.is_some() || j.units <= 0 || k.lethal_mm <= 0 || j.drop_mm < k.lethal_mm {
        return Ok(None);
    }
    let mut turns = vec![3142];
    if k.burst_mm > 0 && j.drop_mm >= k.burst_mm {
        turns.extend([1571, -1571]);
    }
    let mut last = None;
    for pitch in turns {
        let pose = Pose { pitch_mrad: pitch, roll_mrad: 0, ..j.pose };
        let placed = db.read(|r| pose::place(r, body, &pose)).map_err(|e| e.to_string())?;
        let Some((path, length)) = slab_path(&placed, pose.yaw_mrad) else { continue };
        let g = Ground { weapon: ground(length, j.ground_area), units: j.units };
        last = Some(crate::strike::apply_landing_at(db, body, crate::strike::Placement::Posed(pose), path, j.span_ms, &g, now_ms)?);
    }
    Ok(last)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE};
    use crate::schema;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    /// The clone standing on the keep's floor (y 0, clear of everything),
    /// landing from `top` mm, on its feet or not.
    fn landing(top: i32, feet: bool) -> Landing {
        Landing { body: CLONE, top_mm: top, feet, pose: Pose::rest([0, 0, 0], 0), at: None, seen: false }
    }

    /// What a landing did: (units, crushed or dented, bruised, removed,
    /// the clone's breaks, its caps).
    #[allow(clippy::type_complexity)]
    fn outcome(db: &Db<Arena>, l: &Landing) -> (i32, usize, usize, Vec<(PartIx, u8, u8)>, u8, std::collections::BTreeSet<PartIx>) {
        let before: std::collections::BTreeMap<VoxelKey, crate::schema::VoxelRow> =
            db.read(|r| r.voxels.iter().collect::<fold3::Result<_>>()).unwrap();
        let j = db.read(|r| judge(r, l)).unwrap().unwrap();
        land(db, l, 1_000_000).unwrap();
        let after: std::collections::BTreeMap<VoxelKey, crate::schema::VoxelRow> =
            db.read(|r| r.voxels.iter().collect::<fold3::Result<_>>()).unwrap();
        let (mut crushed, mut bruised) = (0, 0);
        let mut parts = std::collections::BTreeSet::new();
        for (k, v) in &before {
            if k.body != CLONE {
                continue;
            }
            match after.get(k) {
                None => {
                    crushed += 1;
                    parts.insert(k.part);
                }
                Some(a) if a.state != v.state => {
                    crushed += 1;
                    parts.insert(k.part);
                }
                Some(a) if a.mark != v.mark => bruised += 1,
                _ => {}
            }
        }
        let breaks = db
            .read(|r| r.breaks.iter().map(|row| row.map(|((b, p, s), x)| (b, p, s, x.level))).collect::<fold3::Result<Vec<_>>>())
            .unwrap()
            .into_iter()
            .filter(|(b, ..)| *b == CLONE)
            .map(|(_, p, s, l)| (p, s, l))
            .collect();
        let caps = db.read(|r| caps::read(r, CLONE)).unwrap().1;
        (j.units, crushed, bruised, breaks, caps, parts)
    }

    const ALL: u8 = u8::MAX;
    const NO_STAND: u8 = !((1 << caps::STAND_LEFT) | (1 << caps::STAND_RIGHT));

    /// The arena without its height bound (`place.rise_mm` 20 m): a drop
    /// as claimed.
    fn unbounded() -> Db<Arena> {
        let db = arena();
        tuning::set(&db, "place.rise_mm", 20_000_000).unwrap();
        db
    }

    #[test]
    fn two_metres_on_the_feet_cost_nothing() {
        for top in [1000, 2000, 2400] {
            let db = arena();
            let o = outcome(&db, &landing(top, true));
            assert_eq!((o.0, o.1, o.2), (0, 0, 0), "{top} mm");
        }
    }

    #[test]
    fn four_metres_on_the_feet_bruise_and_crack_the_feet_and_the_legs_still_stand() {
        let o = outcome(&unbounded(), &landing(4000, true));
        assert!(o.0 > 0 && o.2 > 0, "{o:?}");
        assert!(o.1 > 0 && o.5.iter().all(|&p| p == LEFT_FOOT || p == RIGHT_FOOT), "only the feet crack: {o:?}");
        assert!(o.3.is_empty() && o.4 == ALL, "{o:?}");
    }

    #[test]
    fn much_higher_on_the_feet_breaks_the_legs() {
        let o = outcome(&unbounded(), &landing(8000, true));
        assert_eq!(o.4 & !NO_STAND, 0, "neither leg stands: {o:?}");
        let o = outcome(&unbounded(), &landing(12000, true));
        assert!(o.3.contains(&(LEFT_LEG, 1, crate::breaks::FULLY)) && o.3.contains(&(RIGHT_LEG, 1, crate::breaks::FULLY)), "both shins: {o:?}");
    }

    #[test]
    fn five_storeys_kill_and_a_tower_bursts_the_body() {
        let dead = |top: i32| {
            let db = arena();
            let o = outcome(&db, &Landing { seen: true, ..landing(top, true) });
            (o.4 & (1 << caps::ALIVE) == 0, o.1)
        };
        assert!(!dead(12_000).0, "12 m: legs broken, alive");
        assert!(dead(15_000).0, "15 m: dead");
        let (d, crushed) = dead(3_800_000);
        assert!(d && crushed > 3000, "the tower's top: burst ({crushed})");
    }

    #[test]
    fn a_fall_the_server_saw_is_not_held_to_the_heights_near_its_landing() {
        let db = arena();
        let far = db.read(|r| judge(r, &landing(3_800_000, true))).unwrap().unwrap();
        let seen = db.read(|r| judge(r, &Landing { seen: true, ..landing(3_800_000, true) })).unwrap().unwrap();
        assert!(far.drop_mm < 10_000 && seen.drop_mm == 3_800_000, "{} {}", far.drop_mm, seen.drop_mm);
    }

    #[test]
    fn off_the_feet_nothing_gives() {
        let feet = outcome(&arena(), &landing(2000, true));
        let back = outcome(&arena(), &landing(2000, false));
        assert_eq!(feet.0, 0);
        assert!(back.0 > 0 && back.1 > 0, "{back:?}");
        assert!(!back.5.contains(&LEFT_FOOT) && !back.5.contains(&RIGHT_FOOT), "an upright body off its feet lands on its back: {back:?}");
    }

    #[test]
    fn the_drop_is_held_to_what_the_place_allows() {
        // the keep's floor: nothing near is higher than its walls (3.4 m)
        // and a jump: a claimed 20 m lands as that
        let db = arena();
        let claimed = db.read(|r| judge(r, &landing(20_000, false))).unwrap().unwrap();
        let bound = highest_from(crate::place::get(), 0, 0, 6000, 1300);
        assert!(bound < 6000, "{bound}");
        assert_eq!(claimed.drop_mm, i64::from(bound));
        // the landing is on the floor under the hull, not in the air
        let mut l = landing(3000, false);
        l.pose.pos_mm[1] = 2500;
        assert_eq!(db.read(|r| judge(r, &l)).unwrap().unwrap().drop_mm, 3000);
    }

    #[test]
    fn a_body_in_heavy_plate_lands_harder() {
        let db = arena();
        let bare = db.read(|r| judge(r, &landing(3000, false))).unwrap().unwrap().units;
        crate::armour::choose(&db, CLONE, crate::armour::HEAVY_PLATE).unwrap();
        let plate = db.read(|r| judge(r, &landing(3000, false))).unwrap().unwrap().units;
        assert!(plate > bare, "{plate} > {bare}");
    }

    #[test]
    fn a_broken_or_lost_leg_gives_less() {
        let db = arena();
        assert_eq!(db.read(|r| legs_pm(r, CLONE)).unwrap(), 1000);
        db.write(|tx| tx.breaks.upsert((CLONE, LEFT_LEG, 1), crate::schema::Break { level: crate::breaks::FULLY, y: -30 })).unwrap();
        assert_eq!(db.read(|r| legs_pm(r, CLONE)).unwrap(), 500);
        // and a 2.4 m drop the sound legs took now hurts
        assert!(db.read(|r| judge(r, &landing(2400, true))).unwrap().unwrap().units > 0);
    }

    #[test]
    fn a_landing_is_one_strike_the_cadence_passes_over() {
        let db = unbounded();
        land(&db, &landing(5000, true), 1_000_000).unwrap().unwrap();
        let rows: Vec<crate::schema::Strike> = db.read(|r| r.strikes.iter().map(|row| row.map(|(_, s)| s)).collect::<fold3::Result<_>>()).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].attacker, rows[0].weapon.as_str(), rows[0].attack.as_str()), (CLONE, crate::strike::FALL, crate::strike::FALL));
        // nothing lands: no strike
        assert!(land(&db, &landing(1000, true), 1_000_100).unwrap().is_none());
    }

    /// (Hazards, slice 1) The clone landing on the spikes under the keep's
    /// bridge (their tops at 0.4 m, 300 mm apart), from `top`, on its feet
    /// or not: its right foot over a point.
    fn on_spikes(top: i32, feet: bool) -> Landing {
        Landing { body: CLONE, top_mm: top, feet, pose: Pose::rest([-4700, 400, 2200], 0), at: None, seen: false }
    }

    #[test]
    fn a_body_landing_on_spikes_is_struck_by_their_points_as_thrusts() {
        let db = arena();
        let j = db.read(|r| judge(r, &on_spikes(2400, true))).unwrap().unwrap();
        let most = db.read(|r| SpikeKnobs::read(r)).unwrap().most as usize;
        assert!(!j.points.is_empty() && j.points.len() <= most, "{}", j.points.len());
        for (_, w) in &j.points {
            assert!(crate::force::is_thrust(w, ""));
        }
        // the same drop onto the floor the legs take whole; onto points they
        // cannot spread, and it lands
        assert_eq!(db.read(|r| judge(r, &landing(2400, true))).unwrap().unwrap().units, 0);
        assert!(j.units > 0 && j.units_each > 0, "{j:?}");
        // (spikes that kill: each point starts with `spikes.units`, not a
        // share of the fall's blow, and goes its whole 300 mm in: through
        // the foot into the shin, no further)
        let sk = db.read(|r| SpikeKnobs::read(r)).unwrap();
        assert_eq!(i64::from(j.units_each), sk.units);
        let o = outcome(&db, &on_spikes(2400, true));
        assert!(o.1 > 0, "the points go into the feet: {o:?}");
        assert!(o.5.iter().any(|&p| p == LEFT_FOOT || p == RIGHT_FOOT), "{o:?}");
        assert!(o.5.iter().all(|&p| [LEFT_FOOT, RIGHT_FOOT, LEFT_LEG, RIGHT_LEG].contains(&p)), "{o:?}");
        let rows: Vec<crate::schema::Strike> = db.read(|r| r.strikes.iter().map(|row| row.map(|(_, s)| s)).collect::<fold3::Result<_>>()).unwrap();
        assert_eq!(rows.len(), j.points.len(), "a strike a point");
    }

    #[test]
    fn spikes_hurt_more_than_the_floor_from_the_same_height() {
        let floor = outcome(&unbounded(), &landing(3000, false));
        let spikes = outcome(&unbounded(), &on_spikes(3400, false));
        assert!(spikes.1 > floor.1, "spikes {spikes:?} floor {floor:?}");
    }

    /// (Spikes that kill) The hall, built here (the tests' place is the
    /// field), and the clone over its south moat, on the spikes' tops
    /// (-2.2 m), landing from `drop` mm above them.
    fn hall() -> crate::place::Built {
        crate::place::parse(include_str!("../models/hall.txt")).and_then(crate::place::build).unwrap()
    }

    fn in_the_moat(drop: i32, feet: bool) -> Landing {
        Landing { body: CLONE, top_mm: -2200 + drop, feet, pose: Pose::rest([0, -2200, -27000], 0), at: None, seen: false }
    }

    /// Whether the clone is dead, and how much of its brain and its
    /// neck's bone are left (intact voxels, before and after).
    fn killed(db: &Db<Arena>, b: &crate::place::Built, l: &Landing) -> (bool, (usize, usize), (usize, usize), usize) {
        let count = |db: &Db<Arena>, f: &dyn Fn(&VoxelKey, &crate::schema::VoxelRow) -> bool| {
            db.read(|r| r.voxels.iter().map(|row| row.map(|(k, v)| usize::from(k.body == CLONE && v.state == VoxelState::Intact && f(&k, &v)))).sum::<fold3::Result<usize>>())
                .unwrap()
        };
        let brain = |_: &VoxelKey, v: &crate::schema::VoxelRow| v.tissue == Tissue::Brain;
        let spine = |k: &VoxelKey, v: &crate::schema::VoxelRow| k.part == crate::anatomy::NECK && v.tissue == Tissue::Bone;
        let before = (count(db, &brain), count(db, &spine));
        let j = db.read(|r| judge_in(r, l, 1_000_000, b)).unwrap().unwrap();
        land_in(db, l, 1_000_000, b).unwrap();
        let after = (count(db, &brain), count(db, &spine));
        let alive = db.read(|r| caps::read(r, CLONE)).unwrap().1 & (1 << caps::ALIVE) != 0;
        (!alive, (before.0, after.0), (before.1, after.1), j.points.len())
    }

    #[test]
    fn a_body_landing_in_the_halls_moat_in_heavy_plate_dies_from_a_short_drop() {
        let b = hall();
        for feet in [true, false] {
            let db = arena();
            crate::armour::choose(&db, CLONE, crate::armour::HEAVY_PLATE).unwrap();
            let o = killed(&db, &b, &in_the_moat(1000, feet));
            assert!(o.3 > 1, "several spikes under it: {o:?}");
            assert!(o.0, "feet {feet}: dead {o:?}");
        }
    }

    #[test]
    #[ignore]
    fn calibrate_the_moat() {
        let b = hall();
        for plate in [false, true] {
            for feet in [true, false] {
                for (dx, dz) in (0..6).flat_map(|i| (0..6).map(move |j| (i * 50, j * 50))) {
                    let db = arena();
                    if plate {
                        crate::armour::choose(&db, CLONE, crate::armour::HEAVY_PLATE).unwrap();
                    }
                    let mut l = in_the_moat(1000, feet);
                    l.pose.pos_mm[0] += dx;
                    l.pose.pos_mm[2] += dz;
                    let t = std::time::Instant::now();
                    let o = killed(&db, &b, &l);
                    let ms = t.elapsed().as_millis();
                    let bled = |at: u64| {
                        db.write(|tx| {
                            let k = crate::blood::Knobs::read(&tx.read())?;
                            let mut now = 1_000_000;
                            while now < 1_000_000 + at {
                                now += 1000;
                                crate::blood::settle(tx, CLONE, now, &k)?;
                            }
                            Ok(())
                        })
                        .unwrap();
                        db.read(|r| caps::read(r, CLONE)).unwrap().1 & (1 << caps::ALIVE) == 0
                    };
                    let (d10, d60) = (bled(10_000), bled(60_000));
                    println!("plate {plate} feet {feet} at +{dx},+{dz}: dead {} brain {:?} neck bone {:?} spikes {} in {ms} ms; dead by 10 s {d10}, by 70 s {d60}", o.0, o.1, o.2, o.3);
                }
            }
        }
    }

    #[test]
    fn no_spikes_under_a_body_on_the_floor() {
        let db = arena();
        let j = db.read(|r| judge(r, &landing(3000, true))).unwrap().unwrap();
        assert!(j.points.is_empty());
    }

    #[test]
    #[ignore]
    fn calibrate() {
        for feet in [true, false] {
            for top in [1000, 2000, 3000, 4000, 6000, 8000, 12000, 15000, 20000, 40000, 100000, 1000000, 3800000] {
                let db = arena();
                let l = Landing { seen: true, ..landing(top, feet) };
                let o = outcome(&db, &l);
                println!("feet {feet} drop {top}: units {} crushed {} bruised {} breaks {} dead {} parts {:?}", o.0, o.1, o.2, o.3.len(), o.4 & (1 << caps::ALIVE) == 0, o.5);
            }
        }
    }
}
