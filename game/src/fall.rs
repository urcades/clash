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
/// mm: the grid the highest top within reach is looked for on.
const REACH_STEP_MM: i32 = 500;
/// Real gravity, mm/s².
pub const G_MM_S2: f64 = 9810.0;
/// The most `fall` lines one connection may send in a second.
pub const PER_SECOND: u32 = 4;

/// The `fall.*` knobs, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub give_mm: i64,
    pub blow_pm: i64,
    pub area: i64,
    pub reach_mm: i64,
    pub rise_mm: i64,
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
    let knob = |k: &str| tuning::value_in(r, k);
    let (plate, mail, cloth) = (knob("armour.plate_g")?, knob("armour.mail_g")?, knob("armour.cloth_g")?);
    let mut armour_mg = 0i64;
    for row in r.items.iter() {
        let (id, item) = row?;
        let mine = match item.at {
            Place::Held { body: b, .. } | Place::Worn { body: b } | Place::Stowed { body: b } | Place::Carried { body: b, .. } => b == body,
            Place::Armour { body: b, .. } => {
                if b == body {
                    for v in crate::items::voxels_of(r, id)? {
                        armour_mg += match crate::items::MATERIALS.get(v.material as usize) {
                            Some(&"mail") => mail,
                            Some(&"cloth") => cloth,
                            _ => plate,
                        };
                    }
                }
                false
            }
            _ => false,
        };
        if mine && let Some(w) = r.weapons.get(&item.weapon)? {
            g += crate::arms::weight_in(r, &w)?;
        }
    }
    Ok(g + armour_mg / 1000)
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
}

/// Judge `l` as `r` holds the arena (see the module's header).
pub fn judge(r: &ArenaRead<'_>, l: &Landing) -> fold3::Result<Result<Judged, String>> {
    if !r.bodies.contains(&l.body)? || r.pieces.get(&l.body)?.is_some() {
        return Ok(Err(format!("body {} cannot land", l.body)));
    }
    let k = Knobs::read(r)?;
    let b = crate::place::get();
    let pose = l.pose.clamped();
    let land = landing_y(b, pose.pos_mm);
    let bound = highest_from(b, pose.pos_mm[0], pose.pos_mm[2], k.reach_mm, k.rise_mm);
    let drop = drop_mm(l.top_mm, bound, land);
    let (_, held) = caps::read(r, l.body)?;
    let has = |c: u8| held & (1 << c) != 0;
    let feet = l.feet && has(caps::ALIVE) && has(caps::CONSCIOUS) && (has(caps::STAND_LEFT) || has(caps::STAND_RIGHT));
    let give = if feet { k.give_mm * legs_pm(r, l.body)? / 1000 } else { 0 };
    let mass = mass_g(r, l.body)?;
    let units = units(mass, drop, give, k.blow_pm);
    let pose = if !feet && upright(&pose) { on_back(&pose) } else { pose };
    let placed = pose::place(r, l.body, &pose)?;
    let Some((path, length)) = slab_path(&placed, pose.yaw_mrad) else {
        return Ok(Err(format!("body {} has nothing to land on", l.body)));
    };
    let speed = speed_mm_s(drop, give).max(1);
    let span_ms = i32::try_from(i64::from(DEPTH_MM) * 1000 / speed).unwrap_or(1).clamp(1, crate::strike::MAX_SPAN_MS);
    Ok(Ok(Judged { drop_mm: drop, feet, units, pose, path, span_ms, ground: ground(length, k.area) }))
}

/// `l` lands: judged ([`judge`]) and, when anything lands, struck
/// ([`crate::strike::apply_landing`]) in one transaction. `None` when the
/// legs (or a short drop) took it all.
pub fn land(db: &Db<Arena>, l: &Landing, now_ms: u64) -> Result<Option<Struck>, String> {
    let j = db.read(|r| judge(r, l)).map_err(|e| format!("could not judge the landing: {e}"))??;
    if j.units <= 0 {
        return Ok(None);
    }
    let g = Ground { weapon: j.ground, units: j.units };
    crate::strike::apply_landing(db, l.body, j.pose, j.path, j.span_ms, &g, now_ms).map(Some)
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
        Landing { body: CLONE, top_mm: top, feet, pose: Pose::rest([0, 0, 0], 0) }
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

    #[test]
    #[ignore]
    fn calibrate() {
        for feet in [true, false] {
            for top in [1000, 2000, 3000, 4000, 6000, 8000, 12000] {
                let db = arena();
                tuning::set(&db, "place.rise_mm", 20_000_000).unwrap();
                let o = outcome(&db, &landing(top, feet));
                println!("feet {feet} drop {top}: units {} crushed {} bruised {} breaks {:?} caps {:08b}", o.0, o.1, o.2, o.3, o.4);
            }
        }
    }
}
