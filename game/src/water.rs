//! Hazards (arena, part 2), slice 2: water and ice.
//!
//! - **Levels** are the server's: each basin of the plan (`basin` lines,
//!   [`crate::place::Basin`]) has one level over its footprint. With the
//!   sluice open it rests at its plan `level`; shut, at its `fill` line's
//!   (`shut`). When the sluice moves, each basin moves from where it is
//!   toward its new level at `water.fill_mm_s` (a `water` row: from, toward,
//!   since; [`level_now`]), so a level is a function of the rows and the
//!   time, and nothing ticks. A level at its basin's bottom is dry. The
//!   `water` frame ([`frame`]) gives the page each basin's level now and
//!   where it is going; the page moves it on at the same rate.
//! - **The sluice** (`sluice` table, 0 the mill's) is a state the server
//!   holds. Slice 4's lever works it; until then the ` menu's aid
//!   (`sluice <0|1>`, [`set_sluice`]).
//! - **Floating** is by density: a body's mass as it lands (its voxels,
//!   what it holds, stows and carries, its armour's voxels:
//!   `fall::mass_g`) over its volume (its body voxels: what it holds and
//!   wears adds weight, not room). The lungs' tissue is light (air). The
//!   `float` frame ([`float_frame`]) gives the page each body's density
//!   (kg/m³): under water's 1000 it floats.
//! - **Drowning** goes by the suffocation rule (`organs`): the page, which
//!   moves the bodies, says when a body's head is under with its wind gone
//!   (`wet` lines); the server holds that to its levels (the water over the
//!   body's held feet at least `water.under_mm`) and the body cannot
//!   breathe from then ([`drown`]: a `breaths` row, the water's, marked in
//!   `drowning`): it faints and dies by `breath.*`. Its head up, the
//!   water's breath goes ([`surface`]); a body that could not breathe
//!   already (its lungs, its cord) is left as it was.
//! - **Ice over water** cracks under weight ([`Load`]): each `wet` line
//!   names where a body stands; on a block of `ice` whose underside is at
//!   or under a basin's level, the body's weight × the time it stands there
//!   adds up, and each `ice.crack_kgs` of it raises the block a level by
//!   the matter rules (`matter::strike`); at the last it goes and what
//!   stood on it drops into the water. A blow cracks it as any block
//!   (`stone` and `meets` lines), and so does a landing ([`ice_blow`]).
//! - **Falls into water** (`fall.rs`): each metre of water over the
//!   landing's top takes `water.catch_pm` per mille of a metre off the drop.

use std::collections::HashMap;

use fold3::schema::Db;

use crate::place::{Basin, Built};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BlockState, BodyId, Tissue, WaterRow};
use crate::tuning;

/// The material whose blocks over water crack under weight, known by name.
pub const ICE: &str = "ice";
/// The mill's sluice (its row in `sluice`).
pub const MILL: u32 = 0;
/// mm: a block topped this far under a body's feet is what it stands on.
const UNDER_FEET_MM: i32 = 50;
/// ms: the most one `wet` line counts a body as standing there (its lines
/// come several a second; a gap is not weight).
const MOST_STEP_MS: u64 = 500;
/// The most `wet` lines one connection may send in a second.
pub const PER_SECOND: u32 = 16;

/// The `water.*` and `ice.*` knobs the server reads, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub fill_mm_s: i64,
    pub catch_pm: i64,
    pub under_mm: i64,
    pub crack_kgs: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs { fill_mm_s: get("water.fill_mm_s")?, catch_pm: get("water.catch_pm")?, under_mm: get("water.under_mm")?, crack_kgs: get("ice.crack_kgs")? })
    }
}

/// Basin `b`'s level at `now_ms` (mm), by its row (none: its plan level),
/// moving at `fill_mm_s`.
pub fn level_now(b: &Basin, row: Option<WaterRow>, now_ms: u64, fill_mm_s: i64) -> i32 {
    let Some(w) = row else { return b.level };
    let dt = i64::try_from(now_ms.saturating_sub(w.at_ms)).unwrap_or(i64::MAX / 1_000_000);
    let moved = fill_mm_s.max(0).saturating_mul(dt) / 1000;
    let (from, toward) = (i64::from(w.from_mm), i64::from(w.toward_mm));
    let at = if toward >= from { (from + moved).min(toward) } else { (from - moved).max(toward) };
    i32::try_from(at).unwrap_or(w.toward_mm)
}

/// Every basin's level at `now_ms`, in the plan's order.
pub fn levels(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<i32>> {
    let b = crate::place::get();
    let k = Knobs::read(r)?;
    let mut out = Vec::with_capacity(b.plan.basins.len());
    for (i, basin) in b.plan.basins.iter().enumerate() {
        out.push(level_now(basin, r.water.get(&(i as u32))?, now_ms, k.fill_mm_s));
    }
    Ok(out)
}

/// The basin whose footprint holds (x, z) (mm), if any: its number.
pub fn basin_at(b: &Built, x: i32, z: i32) -> Option<usize> {
    b.plan.basins.iter().position(|w| x >= w.at[0] && x < w.at[2] && z >= w.at[1] && z < w.at[3])
}

/// The water's level over (x, z) at `now_ms` (mm): None where no basin is,
/// or its basin is dry (its level at its bottom).
pub fn level_at(r: &ArenaRead<'_>, x: i32, z: i32, now_ms: u64) -> fold3::Result<Option<i32>> {
    let b = crate::place::get();
    let Some(i) = basin_at(b, x, z) else { return Ok(None) };
    let basin = &b.plan.basins[i];
    let k = Knobs::read(r)?;
    let level = level_now(basin, r.water.get(&(i as u32))?, now_ms, k.fill_mm_s);
    Ok((level > basin.bottom).then_some(level))
}

/// Whether the mill's sluice is shut.
pub fn shut(r: &ArenaRead<'_>) -> fold3::Result<bool> {
    Ok(r.sluice.get(&MILL)?.unwrap_or(false))
}

/// The mill's sluice shut (or opened) at `now_ms`: each basin moves from
/// where it is toward its level for that (its `fill` line's shut, its
/// plan level open). One transaction ([`sluice_in`]).
pub fn set_sluice(db: &Db<Arena>, to_shut: bool, now_ms: u64) -> Result<(), String> {
    db.write(|tx| sluice_in(tx, to_shut, now_ms)).map_err(|e| format!("could not move the sluice: {e}"))
}

/// [`set_sluice`] in `tx`; (hazards, slice 4) the mill follows in the same
/// transaction (`mech::sluice_moved`: the wheel, the lift, the gate, the
/// lever).
pub fn sluice_in(tx: &mut ArenaWrite<'_>, to_shut: bool, now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let b = crate::place::get();
    let k = Knobs::read(&r)?;
    let mut rows = Vec::new();
    for (i, basin) in b.plan.basins.iter().enumerate() {
        let key = i as u32;
        let row = r.water.get(&key)?;
        let at = level_now(basin, row, now_ms, k.fill_mm_s);
        let toward = if to_shut { basin.shut } else { basin.level };
        rows.push((key, row.is_some(), at, toward, basin.level));
    }
    let had = r.sluice.get(&MILL)?.is_some();
    drop(r);
    for (key, had_row, at, toward, level) in rows {
        if at == level && toward == level {
            if had_row {
                tx.water.remove(&key)?;
            }
        } else {
            tx.water.upsert(key, WaterRow { from_mm: at, toward_mm: toward, at_ms: now_ms })?;
        }
    }
    if to_shut {
        tx.sluice.upsert(MILL, true)?;
    } else if had {
        tx.sluice.remove(&MILL)?;
    }
    crate::mech::sluice_moved(tx, to_shut, now_ms)
}

/// The `water` frame at `now_ms`: `sluice <0|1>`, then one line per basin
/// in the plan's order: `<basin> <level_mm> <toward_mm>` (the level now and
/// where it is going, at `water.fill_mm_s`, the tuning frame's).
pub fn frame(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<String> {
    let b = crate::place::get();
    let k = Knobs::read(r)?;
    let mut out = format!("water\nsluice {}\n", u8::from(shut(r)?));
    for (i, basin) in b.plan.basins.iter().enumerate() {
        let row = r.water.get(&(i as u32))?;
        let toward = row.map_or(basin.level, |w| w.toward_mm);
        out.push_str(&format!("{i} {} {toward}\n", level_now(basin, row, now_ms, k.fill_mm_s)));
    }
    Ok(out)
}

/// `body`'s density (kg/m³): its mass as it lands (`fall::mass_g`: its
/// voxels, what it holds, wears on its hands, stows and carries, its
/// armour) over its room: its body voxels (armour tissue none), the breath
/// it holds (`water.air_ml`, by the share of its lungs intact), what it
/// holds, stows and carries (each part's length × width × thickness) and
/// its armour (each voxel's weight, `armour.*_g`, at its material's
/// density: plate is steel). None for a body with no voxels.
pub fn density(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<i64>> {
    Ok(mass_and_room(r, body)?.map(|(mass_g, room_mm3)| mass_g * 1_000_000 / room_mm3.max(1)))
}

// The float feed runs on intact changes, including hits on dry land. Compute
// fall::mass_g alongside volume so a single snapshot needs only one pass over
// each fighter's tissue, weapons and armour. As in fall::mass_g, round body
// and armour separately to grams, and each armour cell's volume to mm³.
fn mass_and_room(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<(i64, i64)>> {
    use crate::items::MATERIALS;
    use crate::schema::{PartIx, Place, VoxelKey};
    let at = |part: PartIx, c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    let kind = crate::creature::of(r, body)?;
    let (mut n, mut body_mg) = (0i64, 0i64);
    for row in r.voxels.range(at(0, i16::MIN)..=at(PartIx::MAX, i16::MAX)) {
        let tissue = row?.1.tissue;
        body_mg += crate::build::kind_voxel_mg(kind, tissue);
        if tissue != Tissue::Armor {
            n += 1;
        }
    }
    if n == 0 {
        return Ok(None);
    }
    let mut mass_g = body_mg / 1000;
    let mut armour_mg = 0i64;
    let v = i64::from(crate::voxels::VOXEL_MM);
    let air_ml = tuning::value_in(r, "water.air_ml")? / 1000;
    let mut room_mm3 = n * v * v * v + air_ml.max(0) * 1000 * crate::session::lungs_pm(r, body)? / 1000;
    let knob = |k: &str| tuning::value_in(r, k);
    let (plate, mail, cloth) = (knob("armour.plate_g")?, knob("armour.mail_g")?, knob("armour.cloth_g")?);
    let (ceramic, aramid) = (knob("armour.ceramic_g")?, knob("armour.aramid_g")?);
    let pack = crate::gear::worn_pack(r, body)?;
    let mut mine = crate::items::held(r, crate::schema::Holder::Body(body))?;
    if let Some(p) = pack {
        mine.extend(crate::items::held(r, crate::schema::Holder::Item(p))?);
    }
    for (id, item) in mine {
        if let Place::Armour { body: b, .. } = item.at
            && b == body
        {
            let share = crate::outfits::voxel_mg(&item.weapon);
            // A material's contribution is constant within each piece.
            // The extra slot gives unknown materials the steel fallback.
            let mut contributions = [None; MATERIALS.len() + 1];
            for row in r.item_voxels.range((id, 0)..=(id, u16::MAX)) {
                let index = usize::from(row?.1.material).min(MATERIALS.len());
                let (mg, mm3) = match contributions[index] {
                    Some(pair) => pair,
                    None => {
                        let name = MATERIALS.get(index).copied().unwrap_or("steel");
                        let (mg, material) = match (share, name) {
                            (Some(mg), _) => (mg, name),
                            (_, "mail") => (mail, name),
                            (_, "cloth") => (cloth, name),
                            (_, "ceramic") => (ceramic, name),
                            (_, "aramid") => (aramid, name),
                            _ => (plate, "steel"),
                        };
                        let d = r.item_materials.get(&material.to_string())?.map_or(7800, |m| i64::from(m.density)).max(1);
                        let pair = (mg, mg * 1000 / d);
                        contributions[index] = Some(pair);
                        pair
                    }
                };
                armour_mg += mg;
                room_mm3 += mm3;
            }
            continue;
        }
        let carried = match item.at {
            Place::Held { body: b, .. } | Place::Worn { body: b } | Place::Stowed { body: b } | Place::Carried { body: b, .. } | Place::Hung { body: b, .. } | Place::Pocket { body: b, .. } => b == body,
            Place::InPack { pack: p, .. } => Some(p) == pack,
            _ => false,
        };
        if carried && let Some(w) = r.weapons.get(&item.weapon)? {
            mass_g += crate::arms::weight_in(r, &w)?;
            for p in &w.parts {
                room_mm3 += (i64::from(p.to_mm) - i64::from(p.from_mm)).max(0) * i64::from(p.width_mm) * i64::from(p.thickness_mm);
            }
        }
    }
    Ok(Some((mass_g + armour_mg / 1000, room_mm3)))
}

/// The `float` frame: `<body> <density kg/m³>` for the player and the
/// clone.
pub fn float_frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    let mut out = String::from("float\n");
    for body in crate::bodies::FIGHTERS {
        if r.bodies.contains(&body)?
            && let Some(d) = density(r, body)?
        {
            out.push_str(&format!("{body} {d}\n"));
        }
    }
    Ok(out)
}

/// `body` cannot breathe from `now_ms`, by the water: unless it could not
/// already (its `breaths` row stays as it is) or is undead.
pub fn drown(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    if tx.breaths.get(&body)?.is_some() || !crate::creature::row_in(tx, body)?.breathes {
        return Ok(());
    }
    crate::organs::start(tx, body, now_ms)?;
    // (bodies, slice 4) the water stopped its breath
    let mut h = crate::harms::new(now_ms, 0, "-", crate::harms::WATER);
    h.part = crate::anatomy::HEAD;
    crate::harms::push(tx, body, h)?;
    tx.drowning.upsert(body, now_ms)
}

/// `body`'s head is up: the breath the water took comes back (its
/// `breaths` row goes, if the water's).
pub fn surface(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let Some(since) = tx.drowning.get(&body)? else { return Ok(()) };
    tx.drowning.remove(&body)?;
    if tx.breaths.get(&body)? == Some(since) {
        tx.breaths.remove(&body)?;
    }
    Ok(())
}

/// The blocks of [`ICE`] over water a body standing at `pos` (feet, mm)
/// stands on: topped within [`UNDER_FEET_MM`] under its feet, under its
/// hull, still there, their underside at or under the level of the basin
/// at their middle.
pub fn ice_under(r: &ArenaRead<'_>, pos: [i32; 3], now_ms: u64) -> fold3::Result<Vec<u32>> {
    let b = crate::place::get();
    let Some(m) = b.plan.materials.iter().position(|m| m.name == ICE) else { return Ok(Vec::new()) };
    let ch = crate::matter::read(r)?;
    let h = crate::place::HULL_MM;
    let mut ids = Vec::new();
    b.near_ids(pos[0] - h, pos[2] - h, pos[0] + h, pos[2] + h, |id| {
        if !ids.contains(&id) {
            ids.push(id);
        }
    });
    let mut out = Vec::new();
    for id in ids {
        let Some(k) = b.block(id) else { continue };
        if usize::try_from(k[6]).ok() != Some(m) {
            continue;
        }
        let Some(bx) = crate::matter::box_of(b, &ch, id) else { continue };
        if bx[4] > pos[1] + 10 || bx[4] < pos[1] - UNDER_FEET_MM {
            continue;
        }
        if !(pos[0] + h > bx[0] && pos[0] - h < bx[3] && pos[2] + h > bx[2] && pos[2] - h < bx[5]) {
            continue;
        }
        let over = level_at(r, (bx[0] + bx[3]) / 2, (bx[2] + bx[5]) / 2, now_ms)?.is_some_and(|l| l >= bx[1]);
        if over {
            out.push(id);
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// The force (thousandths) that takes ice block `id` one level by a
/// blunt face from above (`matter::levels`), None for a block with no
/// matter row.
fn one_level(b: &Built, id: u32) -> Option<i64> {
    let k = b.block(id)?;
    let m = b.matter(k[6])?;
    (m.blow > 0).then(|| i64::from(m.blow) * 1000 * i64::from(k[4] - k[1]) / 100)
}

/// What one connection has counted of the weight on the ice: when each
/// body was last seen standing on it, and each block's load (kg·ms)
/// toward its next level.
#[derive(Default)]
pub struct Load {
    seen: HashMap<BodyId, u64>,
    load: HashMap<u32, i64>,
}

impl Load {
    /// Forget everything (`R`, a new clone).
    pub fn clear(&mut self) {
        self.seen.clear();
        self.load.clear();
    }
}

/// A `wet` line: `body` stands at `pos` (feet, mm, already held), its head
/// under with no wind left (`drowning`) or not. Drowning is held to the
/// levels (the water over its feet at least `water.under_mm`); a head up
/// surfaces it. Standing on ice over water, its weight × the time since
/// its last line loads the blocks under it, each `ice.crack_kgs` a level.
/// One transaction.
pub fn wet(db: &Db<Arena>, body: BodyId, pos: [i32; 3], drowning: bool, now_ms: u64, load: &mut Load) -> Result<(), String> {
    let was = load.seen.insert(body, now_ms);
    // (weather, slice 1) the grid's water under its feet, read before the
    // write (the grid's lock is never taken inside a transaction)
    let on_grid = crate::grid::water_at(db, pos, now_ms).map_err(|e| format!("could not read the grid: {e}"))?.map(|(top, _)| top);
    db.write(|tx| -> fold3::Result<Result<(), String>> {
        let r = tx.read();
        if !r.bodies.contains(&body)? {
            return Ok(Err(format!("no body {body}")));
        }
        let k = Knobs::read(&r)?;
        // (weather, slice 1: or the grid's water on the floor under it)
        let level = level_at(&r, pos[0], pos[2], now_ms)?.or(on_grid);
        let mut refused = None;
        if drowning {
            if level.is_some_and(|l| i64::from(l) - i64::from(pos[1]) >= k.under_mm) {
                drown(tx, body, now_ms)?;
            } else {
                refused = Some(format!("body {body} is not under water"));
            }
        } else {
            surface(tx, body)?;
        }
        // (the ice under it, by its weight and the time)
        let under = ice_under(&tx.read(), pos, now_ms)?;
        if under.is_empty() {
            load.seen.remove(&body);
        } else if let Some(t) = was {
            let dt = i64::try_from(now_ms.saturating_sub(t).min(MOST_STEP_MS)).unwrap_or(0);
            let kg = crate::fall::mass_g(&tx.read(), body)? / 1000;
            let per = k.crack_kgs.max(1).saturating_mul(1000);
            let b = crate::place::get();
            for id in under {
                let acc = load.load.entry(id).or_insert(0);
                *acc += kg * dt;
                while *acc >= per {
                    *acc -= per;
                    let Some(f) = one_level(b, id) else { break };
                    let hit = crate::matter::strike(tx, id, crate::damage::Want::Face, f, 0, now_ms)?;
                    if hit.now >= BlockState::GONE {
                        *acc = 0;
                        break;
                    }
                }
            }
        }
        Ok(refused.map_or(Ok(()), Err))
    })
    .map_err(|e| format!("could not read the water: {e}"))?
}

/// A landing's blow (whole units) on the ice over water under a body at
/// `pos` (feet, mm): each block under it struck as a blunt face from above
/// by the matter rules. One transaction.
pub fn ice_blow(db: &Db<Arena>, pos: [i32; 3], units: i32, now_ms: u64) -> Result<(), String> {
    if units <= 0 {
        return Ok(());
    }
    db.write(|tx| {
        let under = ice_under(&tx.read(), pos, now_ms)?;
        for id in under {
            crate::matter::strike(tx, id, crate::damage::Want::Face, i64::from(units) * 1000, 0, now_ms)?;
        }
        Ok(())
    })
    .map_err(|e: fold3::Error| format!("could not strike the ice: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::schema;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn basin(name: &str) -> (usize, Basin) {
        let b = crate::place::get();
        let i = b.plan.basins.iter().position(|w| w.name == name).unwrap();
        (i, b.plan.basins[i].clone())
    }

    #[test]
    fn the_plan_lays_out_the_water_with_the_sluice_open() {
        let db = arena();
        let r = |x, z| db.read(|r| level_at(r, x, z, 0)).unwrap();
        assert_eq!(r(0, 22_500), Some(-300), "the race runs 1 m deep");
        assert_eq!(r(-30_000, 22_500), Some(-300), "its head");
        assert_eq!(r(6000, 5000), Some(-2900), "the cistern stands full");
        assert_eq!(r(0, 8000), None, "the undercroft's channel is dry");
        assert_eq!(r(-28_000, 15_000), None, "the bypass is dry");
        assert_eq!(r(-10_000, -18_000), None, "the ditch is dry");
        assert_eq!(r(0, 0), None, "the keep's floor");
        assert!(!db.read(shut).unwrap());
    }

    #[test]
    fn shutting_the_sluice_drains_the_race_and_floods_the_undercroft_at_the_fill_rate() {
        let db = arena();
        let k = db.read(Knobs::read).unwrap();
        set_sluice(&db, true, 1000).unwrap();
        assert!(db.read(shut).unwrap());
        let (race, _) = basin("race");
        let (ch, _) = basin("uc-channel");
        let at = |t: u64| db.read(|r| levels(r, t)).unwrap();
        assert_eq!(at(1000)[race], -300);
        let half = 1000 + (500 * 1000 / k.fill_mm_s) as u64;
        assert_eq!(at(half)[race], -800, "half a metre down");
        assert_eq!(at(1_000_000)[race], -1300, "drained");
        assert_eq!(at(1_000_000)[ch], -2900, "the channel to the cistern's level");
        assert_eq!(db.read(|r| level_at(r, 0, 22_500, 1_000_000)).unwrap(), None, "the race dry");
        assert_eq!(db.read(|r| level_at(r, -30_000, 22_500, 1_000_000)).unwrap(), Some(-300), "its head still full");
        // opened halfway down: back up from where it was
        set_sluice(&db, false, half).unwrap();
        assert_eq!(at(half)[race], -800);
        assert_eq!(at(1_000_000)[race], -300);
        assert_eq!(at(1_000_000)[ch], -4000);
        // the frame says it
        let f = db.read(|r| frame(r, 1_000_000)).unwrap();
        assert!(f.starts_with("water\nsluice 0\n"), "{f}");
        assert!(f.contains(&format!("\n{race} -300 -300\n")), "{f}");
    }

    #[test]
    fn float_mass_matches_landing_and_a_shattered_plate_loses_its_volume() {
        let db = arena();
        let room = || db.read(|r| {
            let (mass, volume) = mass_and_room(r, CLONE).unwrap().unwrap();
            assert_eq!(mass, crate::fall::mass_g(r, CLONE).unwrap());
            volume
        });
        let bare = room();
        crate::armour::choose(&db, CLONE, crate::armour::POWER).unwrap();
        let full = room();
        let (key, mm3) = db.read(|r| {
            let worn = crate::items::held(r, schema::Holder::Body(CLONE)).unwrap();
            let key = worn.into_iter().find_map(|(id, row)| {
                if !matches!(row.at, schema::Place::Armour { .. }) {
                    return None;
                }
                r.item_voxels.range((id, 0)..=(id, u16::MAX)).find_map(|entry| {
                    let (key, cell) = entry.unwrap();
                    (crate::items::MATERIALS[cell.material as usize] == "ceramic").then_some(key)
                })
            }).unwrap();
            let mg = tuning::value_in(r, "armour.ceramic_g").unwrap();
            let d = r.item_materials.get(&"ceramic".to_string()).unwrap().unwrap().density;
            (key, mg * 1000 / i64::from(d))
        });
        db.write(|tx| tx.item_voxels.remove(&key)).unwrap();
        assert_eq!(room(), full - mm3);
        crate::armour::choose(&db, CLONE, crate::armour::NONE).unwrap();
        assert_eq!(room(), bare);
    }

    #[test]
    fn a_body_floats_bare_and_sinks_in_heavy_plate() {
        let db = arena();
        let bare = db.read(|r| density(r, CLONE)).unwrap().unwrap();
        println!("the default body with its sword: {bare} kg/m³");
        assert!(bare < 1000, "{bare}");
        for suit in 1..4 {
            crate::armour::choose(&db, CLONE, suit).unwrap();
            println!("in {}: {} kg/m³", crate::armour::SUITS[suit as usize], db.read(|r| density(r, CLONE)).unwrap().unwrap());
        }
        crate::armour::choose(&db, CLONE, 4).unwrap();
        let plate = db.read(|r| density(r, CLONE)).unwrap().unwrap();
        println!("in heavy plate: {plate} kg/m³");
        assert!(plate > 1000, "{plate}");
        let f = db.read(float_frame).unwrap();
        assert!(f.starts_with("float\n") && f.contains(&format!("{PLAYER} ")) && f.contains(&format!("{CLONE} {plate}\n")), "{f}");
    }

    /// Creatures, slice 4 (design 8.6): an automaton sinks, bare or plated
    /// (its frame and works are dense; it does not breathe, so it does not
    /// drown).
    #[test]
    fn an_automaton_sinks() {
        let db = arena();
        crate::creature::set_kind(&db, CLONE, crate::creature::AUTOMATON).unwrap();
        let plated = db.read(|r| density(r, CLONE)).unwrap().unwrap();
        println!("an automaton in its works plate: {plated} kg/m³");
        assert!(plated > 1500, "{plated}");
        assert!(!crate::creature::row(crate::creature::AUTOMATON).breathes);
    }

    #[test]
    fn a_head_under_water_drowns_and_coming_up_breathes_again() {
        let db = arena();
        let mut load = Load::default();
        // the cistern's open end, its feet on the bed (2.4 m under)
        let deep = [6000, -5300, 5800];
        wet(&db, CLONE, deep, true, 1000, &mut load).unwrap();
        assert_eq!(db.read(|r| r.breaths.get(&CLONE)).unwrap(), Some(1000));
        // faints and dies by the suffocation rule
        let ok = crate::organs::Knobs::defaults();
        db.write(|tx| crate::organs::settle(tx, CLONE, 1000 + ok.faint_ms, &ok)).unwrap();
        assert!(db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none());
        wet(&db, CLONE, deep, false, 2000, &mut load).unwrap();
        assert_eq!(db.read(|r| r.breaths.get(&CLONE)).unwrap(), None, "breathing again");
        assert_eq!(db.read(|r| r.drowning.get(&CLONE)).unwrap(), None);
        // on dry ground it cannot claim to drown
        assert!(wet(&db, CLONE, [0, 0, 0], true, 3000, &mut load).is_err());
        assert_eq!(db.read(|r| r.breaths.get(&CLONE)).unwrap(), None);
        // a body that could not breathe already keeps its own breath
        crate::organs::suffocate_now(&db, PLAYER, 500).unwrap();
        wet(&db, PLAYER, deep, true, 1000, &mut load).unwrap();
        wet(&db, PLAYER, deep, false, 2000, &mut load).unwrap();
        assert_eq!(db.read(|r| r.breaths.get(&PLAYER)).unwrap(), Some(500));
        // drowned to the end
        wet(&db, CLONE, deep, true, 10_000, &mut load).unwrap();
        db.write(|tx| crate::organs::settle(tx, CLONE, 10_000 + ok.dead_ms, &ok)).unwrap();
        assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap().unwrap().cause, crate::schema::Cause::Suffocated);
    }

    #[test]
    fn ice_over_the_cistern_cracks_under_a_body_and_drops_it_in() {
        let db = arena();
        let mut load = Load::default();
        let on = [6400, -2850, 3900];
        let under = db.read(|r| ice_under(r, on, 0)).unwrap();
        assert!(!under.is_empty(), "the cistern's ice is over water");
        // the gatehouse's frozen puddle is on the ground: no weight cracks it
        assert!(db.read(|r| ice_under(r, [-6900, 30, -8600], 0)).unwrap().is_empty());
        let k = db.read(Knobs::read).unwrap();
        let kg = db.read(|r| crate::fall::mass_g(r, CLONE)).unwrap() / 1000;
        let mut t = 1000u64;
        wet(&db, CLONE, on, false, t, &mut load).unwrap();
        let mut gone_at = None;
        for _ in 0..200 {
            t += 250;
            wet(&db, CLONE, on, false, t, &mut load).unwrap();
            let ch = db.read(crate::matter::read).unwrap();
            if under.iter().all(|id| ch.get(id).is_some_and(|s| s.level >= BlockState::GONE)) {
                gone_at = Some(t - 1000);
                break;
            }
        }
        let gone = gone_at.expect("the ice goes");
        println!("{kg} kg on the ice: gone in {gone} ms");
        let want = (k.crack_kgs * 1000 * 4 / kg) as u64;
        assert!(gone >= want && gone <= want + 500, "{gone} against {want}");
        // the body now stands on nothing there: the cistern's bed under it
        assert!(db.read(|r| ice_under(r, on, t)).unwrap().is_empty());
    }

    #[test]
    fn a_hard_landing_on_the_ice_breaks_it() {
        let db = arena();
        let on = [6400, -2850, 3900];
        let under = db.read(|r| ice_under(r, on, 0)).unwrap();
        ice_blow(&db, on, 1000, 1000).unwrap();
        let ch = db.read(crate::matter::read).unwrap();
        assert!(under.iter().all(|id| ch.get(id).is_some_and(|s| s.level >= BlockState::GONE)));
    }
}
