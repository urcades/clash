//! Hazards (arena, part 2), slice 3: fire.
//!
//! - **What burns** is data: the plan's `burn` rows (`place::Burn`): the
//!   heat a block of a material catches at, the heat it gives its
//!   neighbours, how long it burns (by its least side), what it is left at
//!   and its smoke. Timber, plank, rope, cloth, coal and oil have rows;
//!   stone, iron, earth and ice do not. The plan's `lit` parts (the
//!   braziers' coal, the chandelier's candles) burn from the start and are
//!   never used up.
//! - **The server ticks the fire** ([`tick`]): a fixed step
//!   ([`STEP_MS`]), integer heat, one transaction a step for all of it,
//!   caught up from the `fire_clock` row (at most [`MOST_STEPS`] at a time:
//!   with no page open the fire waits, as the bleeding does). Each step:
//!   every burning block (a `fires` row lit, a `lit` part's block, a lit
//!   torch or arrow lying or stuck) gives each block joined to it its heat
//!   a second (twice to one over it: fire climbs); a block that is not
//!   burning loses `fire.cool_pm` of its heat a second; one past its
//!   material's catch point catches (oil on it catches at oil's). A burning
//!   block uses its fuel (the oil on it first), marked as it goes (levels 1
//!   to 3, drawn dark: char); burnt through it is left at its row's level,
//!   or goes, and what it held falls (`matter::settle`, slice 5's rule: a
//!   rope burnt through drops what it held). Ice joined to a fire melts at
//!   `fire.melt`. Nothing burns under water (`water::level_at`): a block
//!   under the level is put out.
//! - **Smoke** fills the plan's rooms (`room` lines): each burning block in
//!   a room adds its row's smoke (per mille of 100 m³, by the room's
//!   volume) a second; a room loses its `vent_pm` a second and passes
//!   `fire.rise_pm` a second to the room over it. The `smoke` rows.
//! - **Fire you carry** (items, [`ItemFire`]): torches on the sconces burn
//!   from the start (rack places 38..41, [`SCONCES`]); oil pots stand on
//!   the tower's shelves (42..47, [`SHELVES`]); both are taken with E as
//!   from the rack. A `light` line ([`light`]): a body within
//!   `fire.reach_mm` of a fire lights the torch in its hand, the arrow on
//!   its drawn bow, or heats the weapon (`fire.hot`, cooling at
//!   `fire.item_cool_s` a second). A lit thing or a hot weapon that meets a
//!   block heats it past catching ([`kindle`]); one that meets a body
//!   burns it where it touched ([`touch`]). A pot that lands breaks
//!   ([`break_pot`]): its oil spills on the tops near and splashes the
//!   bodies near; oil catches at almost nothing.
//! - **Fire on a body** ([`heat`]): the page that moves a body near fire,
//!   afire, or in smoke sends a `heat` line a few times a second (where it
//!   stands, held by the session, lying or not, choking or not); the server
//!   judges it by what it holds: the flames joined to the body's column
//!   char the parts at their height (skin, then fat, then muscle: a new
//!   voxel state, not intact: weaker by every rule that counts what is
//!   intact); worn cloth and oil there catch (a part aflame burns faster,
//!   its cloth burns away and the flame spreads to the next parts with
//!   cloth or oil on them; bare skin does not keep a flame); mail and plate
//!   heat and burn the skin under them; burns add pain (`pain::take`, by
//!   `fire.pain` a voxel). Lying `fire.roll_ms` puts the flames out (rolling counts
//!   `fire.roll_pm` / 1000 as much); water
//!   (`fire.douse_mm` over the feet) puts them out and soaks the body, which
//!   does not catch for `fire.soak_ms`; a head in thick smoke
//!   (`fire.thick_pm`) or aflame with no wind left chokes, by the
//!   suffocation rule (`choking`, as `drowning`). One transaction a line.

use std::collections::{HashMap, HashSet};

use fold3::schema::Db;

use crate::anatomy;
use crate::matter::{self, Changes};
use crate::place::Built;
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, BlockState, BodyFire, BodyId, FireRow, ItemFire, ItemId, ItemRow, PartIx, Place, Tissue, VoxelKey,
    VoxelState,
};
use crate::tuning;

/// ms: one step of the fire.
pub const STEP_MS: u64 = 250;
/// The most steps one [`tick`] catches up (the rest is skipped: the fire
/// waits while no page is open).
pub const MOST_STEPS: u64 = 8;
/// The torch, a weapon row: a short wooden club, its head burning.
pub const TORCH: &str = "torch";
/// The oil pot, a weapon row: thrown, it breaks and spills its oil.
pub const POT: &str = "oil-pot";
/// The material oil is, by name (its `burn` row).
pub const OIL: &str = "oil";
/// The first id a torch or a pot takes (above the bows' and arrows').
pub const FIRST: ItemId = 1 << 22;
/// The sconces' torches: their anchors and rack places.
pub const SCONCES: [(&str, u8); 4] = [("torch-keep-n", 38), ("torch-keep-e", 39), ("torch-undercroft", 40), ("torch-tower", 41)];
/// The shelves' pots: their anchors and rack places.
pub const SHELVES: [(&str, u8); 6] = [("oil-1", 42), ("oil-2", 43), ("oil-3", 44), ("oil-4", 45), ("oil-5", 46), ("oil-6", 47)];
/// mm: how far up a block's flame reaches over its top (what it heats, and
/// what of a body it touches).
const FLAME_MM: i32 = 500;
/// mm: a body's height, standing; lying, its flat height.
const BODY_MM: i32 = 1900;
const LYING_MM: i32 = 500;
/// ms: the most one `heat` line counts (its lines come a few a second).
const MOST_LINE_MS: u64 = 500;
/// The most `heat` lines one connection may send a second.
pub const PER_SECOND: u32 = 16;
/// The `heat` line's flags.
pub const LYING: u8 = 1;
pub const CHOKING: u8 = 2;
/// (the readout and bodies, slice 2) rolling on the ground: its time
/// counts `fire.roll_pm` / 1000 times toward `fire.roll_ms` (with LYING).
pub const ROLLING: u8 = 4;

/// The `fire.*` knobs the server reads, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub cool_pm: i64,
    pub rise_pm: i64,
    pub melt: i64,
    pub item_heat: i64,
    pub hot: i64,
    pub item_cool_s: i64,
    pub burns_at: i64,
    pub torch_ms: i64,
    pub arrow_ms: i64,
    pub reach_mm: i64,
    pub pot_ml: i64,
    pub spill_mm: i64,
    pub douse_mm: i64,
    pub roll_ms: i64,
    pub roll_pm: i64,
    pub char_per_s: i64,
    pub burn_per_s: i64,
    pub cloth_per_s: i64,
    pub spread_per_min: i64,
    pub metal_per_s: i64,
    pub metal_burns: i64,
    pub oil_ms: i64,
    pub soak_ms: i64,
    pub thick_pm: i64,
    pub touch: i64,
    pub pain: i64,
    /// (weather, slice 2) per mille a second at full rain: a fire open to
    /// it put out
    pub rain_out_pm: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs {
            cool_pm: get("fire.cool_pm")?,
            rise_pm: get("fire.rise_pm")?,
            melt: get("fire.melt")?,
            item_heat: get("fire.item_heat")?,
            hot: get("fire.hot")?,
            item_cool_s: get("fire.item_cool_s")?,
            burns_at: get("fire.burns_at")?,
            torch_ms: get("fire.torch_ms")?,
            arrow_ms: get("fire.arrow_ms")?,
            reach_mm: get("fire.reach_mm")?,
            pot_ml: get("fire.pot_ml")?,
            spill_mm: get("fire.spill_mm")?,
            douse_mm: get("fire.douse_mm")?,
            roll_ms: get("fire.roll_ms")?,
            roll_pm: get("fire.roll_pm")?,
            char_per_s: get("fire.char_per_s")?,
            burn_per_s: get("fire.burn_per_s")?,
            cloth_per_s: get("fire.cloth_per_s")?,
            spread_per_min: get("fire.spread_per_min")?,
            metal_per_s: get("fire.metal_per_s")?,
            metal_burns: get("fire.metal_burns")?,
            oil_ms: get("fire.oil_ms")?,
            soak_ms: get("fire.soak_ms")?,
            thick_pm: get("fire.thick_pm")?,
            touch: get("fire.touch")?,
            pain: get("fire.pain")?,
            rain_out_pm: get("rain.fire_out_pm")?,
        })
    }
}

/// (Weather, slice 2) Whether point `p` (mm) is open to the sky: no block
/// over it (none whose bottom is at or above it, over its column).
pub fn open_sky(b: &Built, ch: &Changes, p: [i32; 3]) -> bool {
    let mut open = true;
    b.near_ids(p[0] - 1, p[2] - 1, p[0] + 1, p[2] + 1, |id| {
        if !open {
            return;
        }
        if let Some(o) = matter::box_of(b, ch, id)
            && o[0] <= p[0]
            && p[0] < o[3]
            && o[2] <= p[2]
            && p[2] < o[5]
            && o[1] >= p[1]
        {
            open = false;
        }
    });
    open
}

/// (Weather, slice 2) Whether the rain (`rain` per mille) puts out a fire
/// open to it over `dt_ms`: a chance of `rain.fire_out_pm` a second at full
/// strength, drawn from `key` and the time (the same draw for the same
/// fire and moment).
fn rained_out(rain: i64, k: &Knobs, dt_ms: i64, key: u32, now_ms: u64) -> bool {
    if rain <= 0 || k.rain_out_pm <= 0 || dt_ms <= 0 {
        return false;
    }
    let chance = rain.min(1000) * k.rain_out_pm.min(1000) * dt_ms.min(10_000) / 1000; // (millionths)
    i64::from(crate::place::hash(key as i32, (now_ms / 50) as i32, 0x0a1d) % 1_000_000) < chance
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(matter::Refused(why)))
}

// ---- the place ----

/// The oil material's index and row, if the plan has them.
fn oil_row(b: &Built) -> Option<(usize, crate::place::Burn)> {
    let i = b.plan.materials.iter().position(|m| m.name == OIL)?;
    Some((i, b.burn(i as i32)?))
}

/// Whether a block's box `bx` is under water now (its bottom at or under
/// the level of the basin at its middle).
fn wet(r: &ArenaRead<'_>, bx: &[i32; 6], now_ms: u64) -> fold3::Result<bool> {
    Ok(crate::water::level_at(r, (bx[0] + bx[3]) / 2, (bx[2] + bx[5]) / 2, now_ms)?.is_some_and(|l| l > bx[1]))
}

/// The fuel a block of `burn` with box `bx` has, burning (ms).
fn fuel_of(burn: &crate::place::Burn, bx: &[i32; 6]) -> i32 {
    if burn.burn_ms == 0 {
        return i32::MAX;
    }
    let least = (bx[3] - bx[0]).min(bx[4] - bx[1]).min(bx[5] - bx[2]).max(1);
    i32::try_from(i64::from(burn.burn_ms) * i64::from(least) / 100).unwrap_or(i32::MAX).max(1)
}

/// The blocks a fire in box `bx` reaches (other than `not`): joined to it,
/// or over it within its flame; each with whether it is over it.
fn reached(b: &Built, ch: &Changes, bx: &[i32; 6], not: u32) -> Vec<(u32, [i32; 6], bool)> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let grown = [bx[0] - 1, bx[1] - 1, bx[2] - 1, bx[3] + 1, bx[4] + FLAME_MM, bx[5] + 1];
    b.near_ids(grown[0], grown[2], grown[3], grown[5], |id| {
        if id == not || !seen.insert(id) {
            return;
        }
        let Some(o) = matter::box_of(b, ch, id) else { return };
        if (0..3).all(|k| o[k] <= grown[3 + k] && o[3 + k] >= grown[k]) {
            out.push((id, o, o[1] >= bx[4] - 1));
        }
    });
    out
}

/// A lit item's place as a point (mm), if it lies or is stuck in the room.
fn lying_at(r: &ArenaRead<'_>, at: &Place) -> fold3::Result<Option<[i32; 3]>> {
    Ok(match at {
        Place::Floor(body) => r.pieces.get(body)?.filter(|p| p.rested || p.at != crate::bodies::STILL).map(|p| [p.at[0], p.at[1], p.at[2]]),
        Place::Stuck { at } => Some([at[0], at[1], at[2]]),
        _ => None,
    })
}

/// Whether an item's fire burns at `now_ms`: lit, or hot past burning.
fn burns(f: &ItemFire, now_ms: u64, k: &Knobs) -> bool {
    f.lit_until > now_ms || heat_now(f, now_ms, k) >= k.burns_at
}

/// A weapon's heat at `now_ms`, cooled from its row's.
pub fn heat_now(f: &ItemFire, now_ms: u64, k: &Knobs) -> i64 {
    let dt = i64::try_from(now_ms.saturating_sub(f.at_ms)).unwrap_or(i64::MAX / 1000);
    (i64::from(f.heat) - k.item_cool_s.max(0).saturating_mul(dt) / 1000).max(0)
}

/// Every source of fire on the place at `now_ms`: (block or none, box,
/// heat a second). The burning blocks (`fires` rows lit, the `lit` parts'
/// blocks still there and above water) and the lit things lying or stuck
/// (a small box at the point).
/// A fire's source: its block (none for a lit thing), its box (mm) and its
/// heat a second.
type Source = (Option<u32>, [i32; 6], i64);

fn sources(r: &ArenaRead<'_>, b: &Built, ch: &Changes, fires: &HashMap<u32, FireRow>, now_ms: u64, k: &Knobs) -> fold3::Result<Vec<Source>> {
    let oil = oil_row(b);
    let mut out = Vec::new();
    for (&id, f) in fires {
        if !f.lit {
            continue;
        }
        let Some(bx) = matter::box_of(b, ch, id) else { continue };
        let own = b.block(id).and_then(|kk| b.burn(kk[6])).map_or(0, |w| w.heat);
        let heat = if f.oil_ml > 0 { oil.map_or(own, |(_, o)| o.heat.max(own)) } else { own };
        out.push((Some(id), bx, i64::from(heat)));
    }
    for &id in &b.lit {
        if fires.get(&id).is_some_and(|f| f.lit) {
            continue;
        }
        let Some(bx) = matter::box_of(b, ch, id) else { continue };
        if wet(r, &bx, now_ms)? {
            continue;
        }
        let heat = b.block(id).and_then(|kk| b.burn(kk[6])).map_or(0, |w| w.heat);
        out.push((Some(id), bx, i64::from(heat)));
    }
    for row in r.item_fire.iter() {
        let (item, f) = row?;
        if f.lit_until <= now_ms {
            continue;
        }
        let Some(at) = r.items.get(&item)?.map(|i| i.at) else { continue };
        if let Some(p) = lying_at(r, &at)? {
            out.push((None, [p[0] - 100, p[1] - 100, p[2] - 100, p[0] + 100, p[1] + 100, p[2] + 100], k.item_heat));
        }
    }
    // (weather, slice 7) the oil aflame on the grid, at oil's heat (set by
    // `grid::with_flames` round the fire's step, a body's heat and a light)
    let grid = crate::grid::flames_now();
    if !grid.is_empty() {
        let heat = oil.map_or(k.item_heat, |(_, o)| i64::from(o.heat));
        out.extend(grid.into_iter().map(|bx| (None, bx, heat)));
    }
    Ok(out)
}

/// (Weather, slice 3) Where every fire is at `now_ms` (its source's box's
/// top middle, mm): what melts the snow round it.
pub fn flame_points(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<[i32; 3]>> {
    let b = crate::place::get();
    let k = Knobs::read(r)?;
    let ch = matter::read(r)?;
    let fires: HashMap<u32, FireRow> = r.fires.iter().collect::<fold3::Result<_>>()?;
    Ok(sources(r, b, &ch, &fires, now_ms, &k)?.into_iter().map(|(_, bx, _)| [(bx[0] + bx[3]) / 2, bx[4], (bx[2] + bx[5]) / 2]).collect())
}

/// Whether block `id` (its plan block `kk`) is burning by the plan (a `lit`
/// part's).
fn lit_by_plan(b: &Built, id: u32) -> bool {
    b.lit.binary_search(&id).is_ok()
}

/// Block `id` burnt through (or melted) at `now_ms`: gone, and what it held
/// let fall.
fn go(tx: &mut ArenaWrite<'_>, b: &Built, ch: &mut Changes, id: u32, now_ms: u64) -> fold3::Result<()> {
    let Some(bx) = matter::box_of(b, ch, id) else { return Ok(()) };
    let cur = ch.get(&id).copied().unwrap_or_default();
    let state = BlockState { level: BlockState::GONE, since_ms: now_ms, ..cur };
    ch.insert(id, state);
    tx.place_changes.upsert(id, state)?;
    matter::settle(tx, b, ch, &bx, id, now_ms)?;
    // (hazards, slice 4: a rope that held a mechanism up, burnt through)
    crate::mech::block_gone(tx, id, now_ms)?;
    // (bodies, slice 3: its faces' blood goes with it)
    crate::paint::block_gone(tx, id)?;
    Ok(())
}

/// One step of the fire at `now_ms` (see the module), in `tx`.
pub fn step(tx: &mut ArenaWrite<'_>, now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let b = crate::place::get();
    let k = Knobs::read(&r)?;
    let mut ch = matter::read(&r)?;
    let fires: HashMap<u32, FireRow> = r.fires.iter().collect::<fold3::Result<_>>()?;
    let dt = STEP_MS as i64;
    let srcs = sources(&r, b, &ch, &fires, now_ms, &k)?;
    let rain = crate::grid::rain_in(&r)?; // (weather, slice 2)
    // (the heat each block takes this step, from every fire that reaches it)
    let ice = b.plan.materials.iter().position(|m| m.name == crate::water::ICE);
    let mut add: HashMap<u32, i64> = HashMap::new();
    for (src, bx, heat) in &srcs {
        // (a lit part burns contained: a brazier's coal in its iron bowl, a
        // candle; it lights what is put to it and burns a body in its
        // flame, but does not set the place round it alight)
        if src.is_some_and(|id| lit_by_plan(b, id) && !fires.get(&id).is_some_and(|f| f.lit)) {
            continue;
        }
        for (n, _, over) in reached(b, &ch, bx, src.unwrap_or(u32::MAX)) {
            let Some(kk) = b.block(n) else { continue };
            let takes = b.burn(kk[6]).is_some() || usize::try_from(kk[6]).ok() == ice || fires.get(&n).is_some_and(|f| f.oil_ml > 0);
            if !takes || (n as usize) < b.ground_count {
                continue;
            }
            *add.entry(n).or_insert(0) += heat * dt * if over { 2 } else { 1 } / 1000;
        }
    }
    let oil = oil_row(b);
    let mut ids: Vec<u32> = fires.keys().chain(add.keys()).copied().collect();
    ids.sort_unstable();
    ids.dedup();
    // (what is under water, read before anything is written)
    let mut under_of: HashMap<u32, bool> = HashMap::new();
    for &id in ids.iter().chain(b.lit.iter()) {
        if let Some(bx) = matter::box_of(b, &ch, id) {
            under_of.insert(id, wet(&r, &bx, now_ms)?);
        }
    }
    let smoke_before: Vec<i64> = (0..b.plan.rooms.len()).map(|i| r.smoke.get(&(i as u32)).ok().flatten().map_or(0, i64::from)).collect();
    let items: Vec<(ItemId, ItemFire)> = r.item_fire.iter().collect::<fold3::Result<_>>()?;
    let mut item_out: Vec<ItemId> = Vec::new();
    for (item, f) in &items {
        let at = r.items.get(item)?.map(|i| i.at);
        let drowned = match &at {
            Some(p) => match lying_at(&r, p)? {
                Some(q) => {
                    crate::water::level_at(&r, q[0], q[2], now_ms)?.is_some_and(|l| l > q[1])
                        // (weather, slice 2: a lit thing lying in the rain goes out)
                        || (f.lit_until > now_ms && rain > 0 && open_sky(b, &ch, q) && rained_out(rain, &k, dt, *item, now_ms))
                }
                None => false,
            },
            None => true,
        };
        if drowned || (f.lit_until <= now_ms && heat_now(f, now_ms, &k) <= 0) {
            item_out.push(*item);
        }
    }
    let mut smoke_in: HashMap<usize, i64> = HashMap::new();
    for id in ids {
        let Some(kk) = b.block(id) else { continue };
        let Some(bx) = matter::box_of(b, &ch, id) else {
            if fires.contains_key(&id) {
                tx.fires.remove(&id)?;
            }
            continue;
        };
        let was = fires.get(&id).copied().unwrap_or_default();
        let mut f = was;
        let burn = b.burn(kk[6]);
        let under = under_of.get(&id).copied().unwrap_or(false);
        // (weather, slice 2) a fire open to the rain goes out by its
        // strength (a brazier's or a candle's, the plan's, burns on)
        if f.lit
            && !under
            && rain > 0
            && !lit_by_plan(b, id)
            && open_sky(b, &ch, [(bx[0] + bx[3]) / 2, bx[4], (bx[2] + bx[5]) / 2])
            && rained_out(rain, &k, dt, id, now_ms)
        {
            f.lit = false;
            f.heat = 0;
        }
        if under {
            f = FireRow { oil_ml: 0, ..FireRow::default() };
        } else {
            let gained = add.get(&id).copied().unwrap_or(0);
            if !f.lit {
                let lost = i64::from(f.heat) * k.cool_pm.max(0) * dt / 1_000_000;
                f.heat = i32::try_from((i64::from(f.heat) - lost.max(1) + gained).max(0)).unwrap_or(i32::MAX);
            }
            // (ice melts)
            if usize::try_from(kk[6]).ok() == ice && i64::from(f.heat) >= k.melt {
                go(tx, b, &mut ch, id, now_ms)?;
                if fires.contains_key(&id) {
                    tx.fires.remove(&id)?;
                }
                continue;
            }
            // (catches: at its own catch point, or oil's with oil on it)
            if !f.lit {
                let oil_catch = oil.filter(|_| f.oil_ml > 0).map(|(_, o)| o.catch);
                let catch = match (burn.map(|w| w.catch), oil_catch) {
                    (Some(a), Some(o)) => Some(a.min(o)),
                    (a, o) => a.or(o),
                };
                if catch.is_some_and(|c| f.heat >= c) {
                    f.lit = true;
                    f.fuel_ms = burn.map_or(0, |w| fuel_of(&w, &bx));
                    f.full_ms = f.fuel_ms;
                }
            }
            // (burns: the oil on it first, then itself)
            if f.lit {
                if f.oil_ml > 0 {
                    let per_l = oil.map_or(20_000, |(_, o)| i64::from(o.burn_ms.max(1)));
                    f.oil_ml = i32::try_from((i64::from(f.oil_ml) - dt * 1000 / per_l).max(0)).unwrap_or(0);
                } else if burn.is_some_and(|w| w.burn_ms > 0) {
                    f.fuel_ms = f.fuel_ms.saturating_sub(dt as i32);
                }
                f.heat = burn.map_or(f.heat, |w| w.catch.max(f.heat));
                // (smoke into its room)
                if let Some(room) = b.room_at([(bx[0] + bx[3]) / 2, bx[4] + 1, (bx[2] + bx[5]) / 2]) {
                    let s = if was.oil_ml > 0 { oil.map_or(0, |(_, o)| o.smoke) } else { burn.map_or(0, |w| w.smoke) };
                    *smoke_in.entry(room).or_insert(0) += i64::from(s);
                }
                let done = f.oil_ml == 0 && burn.is_none_or(|w| w.burn_ms > 0 && f.fuel_ms <= 0);
                if done {
                    match burn {
                        Some(w) if w.leaves > 0 => {
                            let cur = ch.get(&id).copied().unwrap_or_default();
                            let state = BlockState { level: w.leaves.max(cur.level), since_ms: now_ms, ..cur };
                            ch.insert(id, state);
                            tx.place_changes.upsert(id, state)?;
                            f = FireRow::default();
                        }
                        Some(_) => {
                            go(tx, b, &mut ch, id, now_ms)?;
                            if fires.contains_key(&id) {
                                tx.fires.remove(&id)?;
                            }
                            continue;
                        }
                        None => f = FireRow { heat: f.heat, ..FireRow::default() },
                    }
                } else if let Some(w) = burn.filter(|w| w.burn_ms > 0 && f.full_ms > 0) {
                    // (marked as it burns: char, levels 1 to 3)
                    let used = i64::from(f.full_ms - f.fuel_ms.max(0));
                    let level = (1 + 3 * used / i64::from(f.full_ms)).min(3) as u8;
                    let cur = ch.get(&id).copied().unwrap_or_default();
                    if level > cur.level && cur.level < BlockState::GONE && w.leaves < BlockState::GONE {
                        let state = BlockState { level, since_ms: now_ms, ..cur };
                        ch.insert(id, state);
                        tx.place_changes.upsert(id, state)?;
                    }
                }
            }
        }
        if f == FireRow::default() {
            if fires.contains_key(&id) {
                tx.fires.remove(&id)?;
            }
        } else if f != was || !fires.contains_key(&id) {
            tx.fires.upsert(id, f)?;
        }
    }
    // (the lit parts burn clean: a brazier's coal and a candle make no
    // smoke worth a room's figure, so a still arena sends no frames)
    // (smoke: in, out by the vent, up to the room over)
    let rooms = &b.plan.rooms;
    let mut now = smoke_before.clone();
    let before = smoke_before;
    let mut up = vec![0i64; rooms.len()];
    for (i, room) in rooms.iter().enumerate() {
        let vol = i64::from(room.b[3] - room.b[0]) * i64::from(room.b[4] - room.b[1]) / 1000 * i64::from(room.b[5] - room.b[2]) / 1_000_000;
        let added = smoke_in.get(&i).copied().unwrap_or(0) * dt * 100_000 / 1000 / vol.max(1);
        let s = now[i];
        let vented = s * i64::from(room.vent_pm) * dt / 1_000_000;
        let rose = if room.up.is_some() { s * k.rise_pm.max(0) * dt / 1_000_000 } else { 0 };
        now[i] = (s + added - vented.max(i64::from(s > 0)) - rose).clamp(0, 1000);
        if let Some(u) = room.up {
            up[u] += rose;
        }
    }
    for (i, v) in now.iter_mut().enumerate() {
        *v = (*v + up[i]).clamp(0, 1000);
        if *v != before[i] {
            if *v == 0 {
                tx.smoke.remove(&(i as u32))?;
            } else {
                tx.smoke.upsert(i as u32, *v as i32)?;
            }
        }
    }
    // (items: a lit thing's flame out at its time, a hot one cold, a lit
    // or hot thing under water out)
    for item in item_out {
        tx.item_fire.remove(&item)?;
    }
    Ok(())
}

/// Whether anything burns, is hot, smokes or is afire now (the tick has
/// work).
pub fn active(r: &ArenaRead<'_>) -> fold3::Result<bool> {
    Ok(!crate::place::get().lit.is_empty()
        || r.fires.iter().next().is_some()
        || r.smoke.iter().next().is_some()
        || r.item_fire.iter().next().is_some())
}

/// The fire brought up to `now_ms` in steps of [`STEP_MS`] from its clock
/// (at most [`MOST_STEPS`]; the rest skipped), one transaction a step.
/// Returns the steps taken.
pub fn tick(db: &Db<Arena>, now_ms: u64) -> Result<u64, String> {
    let last = db.read(|r| r.fire_clock.get(&0)).map_err(|e| e.to_string())?;
    let Some(last) = last else {
        db.write(|tx| tx.fire_clock.upsert(0, now_ms)).map_err(|e| e.to_string())?;
        return Ok(0);
    };
    let due = now_ms.saturating_sub(last) / STEP_MS;
    if due == 0 {
        return Ok(0);
    }
    let steps = due.min(MOST_STEPS);
    let start = now_ms - steps * STEP_MS;
    crate::grid::with_flames(db, || {
        for i in 1..=steps {
            let at = start + i * STEP_MS;
            db.write(|tx| {
                step(tx, at)?;
                tx.fire_clock.upsert(0, at)
            })
            .map_err(|e| format!("could not tick the fire: {e}"))?;
        }
        Ok(steps)
    })
}

/// The heat a lit thing or a hot weapon gives a block it meets: past its
/// catch point at once. `id`'s fire row raised to it, in `tx`.
pub fn kindle(tx: &mut ArenaWrite<'_>, id: u32, now_ms: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let Some(kk) = b.block(id) else { return Ok(()) };
    let oil = oil_row(b);
    let mut f = tx.fires.get(&id)?.unwrap_or_default();
    let catch = b.burn(kk[6]).map(|w| w.catch).or(oil.filter(|_| f.oil_ml > 0).map(|(_, o)| o.catch));
    let Some(c) = catch else { return Ok(()) };
    let state = tx.read().place_changes.get(&id)?.unwrap_or_default();
    let Some(bx) = matter::block_box(b, id, state) else { return Ok(()) };
    if wet(&tx.read(), &bx, now_ms)? {
        return Ok(());
    }
    // (a quarter past it, so a step's cooling does not take it back under)
    let past = c.saturating_add(c / 4 + 1);
    if f.heat < past {
        f.heat = past;
        tx.fires.upsert(id, f)?;
    }
    Ok(())
}

/// What `body` holds in `hand` (or, None, its right then its left), if
/// burning (a lit torch or arrow, a hot weapon) at `now_ms`.
fn burning_in(r: &ArenaRead<'_>, body: BodyId, hand: Option<u8>, now_ms: u64, k: &Knobs) -> fold3::Result<Option<ItemId>> {
    let hands = match hand {
        Some(h) => vec![h],
        None => vec![crate::bodies::RIGHT, crate::bodies::LEFT],
    };
    for h in hands {
        if let Some(item) = r.holds.get(&(body, h))?
            && r.item_fire.get(&item)?.is_some_and(|f| burns(&f, now_ms, k))
        {
            return Ok(Some(item));
        }
    }
    Ok(None)
}

/// A weapon met block `id` (a `stone` line): burning, it kindles it.
pub fn met_block(tx: &mut ArenaWrite<'_>, body: BodyId, hand: u8, id: u32, now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let k = Knobs::read(&r)?;
    if burning_in(&r, body, Some(hand), now_ms, &k)?.is_some() {
        kindle(tx, id, now_ms)?;
    }
    Ok(())
}

/// A thing in flight met block `id` (a `meets` line): lit, it kindles it.
pub fn thing_met(tx: &mut ArenaWrite<'_>, item: ItemId, id: u32, now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let k = Knobs::read(&r)?;
    if r.item_fire.get(&item)?.is_some_and(|f| burns(&f, now_ms, &k)) {
        kindle(tx, id, now_ms)?;
    }
    Ok(())
}

// ---- fire you carry ----

/// The torches and pots of a fresh arena: (id, row): a torch on each
/// sconce, a pot on each shelf place.
pub fn spawn_rows() -> Vec<(ItemId, ItemRow)> {
    let mut out = Vec::new();
    for (i, (_, place)) in SCONCES.iter().chain(SHELVES.iter()).enumerate() {
        let weapon = if i < SCONCES.len() { TORCH } else { POT };
        out.push((FIRST + i as ItemId, ItemRow { weapon: weapon.into(), home: i32::from(*place), at: Place::Rack(*place) }));
    }
    out
}

/// Every torch and pot as [`spawn_rows`] has them, none other in their
/// ids, the sconces' torches lit (never out until water takes them), in
/// `tx` (a fresh arena, `R`).
pub fn seed(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    let rows = spawn_rows();
    let stale: Vec<ItemId> = tx.read().items.range(FIRST..crate::gun::FIRST).map(|row| row.map(|(k, _)| k)).filter(|k| !matches!(k, Ok(k) if rows.iter().any(|(id, _)| id == k))).collect::<fold3::Result<_>>()?;
    for k in stale {
        tx.items.remove(&k)?;
    }
    for (id, row) in rows {
        if tx.items.get(&id)?.as_ref() != Some(&row) {
            tx.items.upsert(id, row.clone())?;
        }
        if row.weapon == TORCH {
            tx.item_fire.upsert(id, ItemFire { lit_until: u64::MAX, heat: 0, at_ms: 0 })?;
        }
    }
    Ok(())
}

/// Everything burning cleared (`R`): the place's fires, the smoke, the
/// items' fire, the bodies' fire and choking (with the breath the smoke
/// took), the clock.
pub fn clear(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    tx.fires.clear()?;
    tx.smoke.clear()?;
    tx.item_fire.clear()?;
    tx.burning.clear()?;
    let choking: Vec<(BodyId, u64)> = tx.read().choking.iter().collect::<fold3::Result<_>>()?;
    for (body, since) in choking {
        if tx.breaths.get(&body)? == Some(since) {
            tx.breaths.remove(&body)?;
        }
    }
    tx.choking.clear()?;
    tx.fire_clock.clear()
}

/// The fires a body at `pos` (feet, mm) can light from: the burning blocks
/// and the lit torches on the sconces within `reach_mm` (to its chest).
fn fire_near(r: &ArenaRead<'_>, pos: [i32; 3], reach_mm: i64, now_ms: u64) -> fold3::Result<bool> {
    let b = crate::place::get();
    let ch = matter::read(r)?;
    let fires: HashMap<u32, FireRow> = r.fires.iter().collect::<fold3::Result<_>>()?;
    let k = Knobs::read(r)?;
    let chest = [pos[0], pos[1] + 1200, pos[2]];
    let near = |bx: &[i32; 6]| {
        let d: i64 = (0..3).map(|a| i64::from((bx[a] - chest[a]).max(0).max(chest[a] - bx[3 + a]))).map(|v| v * v).sum();
        d <= reach_mm * reach_mm
    };
    for (_, bx, _) in sources(r, b, &ch, &fires, now_ms, &k)? {
        if near(&bx) {
            return Ok(true);
        }
    }
    for (i, (name, place)) in SCONCES.into_iter().enumerate() {
        let Some(a) = b.anchor(name) else { continue };
        let item = FIRST + i as ItemId;
        if r.items.get(&item)?.is_none_or(|row| row.at != Place::Rack(place)) {
            continue;
        }
        if r.item_fire.get(&item)?.is_some_and(|f| f.lit_until > now_ms) && near(&[a[0], a[1], a[2], a[0], a[1] + 300, a[2]]) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// What a `light` line lit (the reply's word).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lit {
    Torch,
    Arrow(ItemId),
    Hot,
}

/// `body` (at `pos`, held) puts what it holds in `hand` to a fire within
/// `fire.reach_mm`: a torch is lit (`fire.torch_ms`), the arrow nocked on a
/// drawn bow is lit (`fire.arrow_ms`: the first in its quiver), any other
/// weapon made hot (`fire.hot`). One transaction; refused with no fire in
/// reach, nothing in that hand, or the body unable.
pub fn light(db: &Db<Arena>, body: BodyId, hand: u8, pos: Option<[i32; 3]>, now_ms: u64) -> Result<Lit, String> {
    crate::grid::with_flames(db, || light_in(db, body, hand, pos, now_ms))
}

fn light_in(db: &Db<Arena>, body: BodyId, hand: u8, pos: Option<[i32; 3]>, now_ms: u64) -> Result<Lit, String> {
    db.write(|tx| {
        let r = tx.read();
        let k = Knobs::read(&r)?;
        let (_, caps) = crate::caps::read(&r, body)?;
        if caps & (1 << crate::caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} cannot light anything"));
        }
        let Some(pos) = pos else { return refuse(format!("body {body} has not been seen")) };
        if !fire_near(&r, pos, k.reach_mm, now_ms)? {
            return refuse("there is no fire in reach".into());
        }
        let Some(item) = r.holds.get(&(body, hand))? else {
            return refuse(format!("body {body} holds nothing in that hand"));
        };
        let Some(row) = r.items.get(&item)? else { return refuse(format!("there is no item {item}")) };
        let until = |ms: i64| now_ms.saturating_add(u64::try_from(ms.max(0)).unwrap_or(0));
        if row.weapon == TORCH {
            tx.item_fire.upsert(item, ItemFire { lit_until: until(k.torch_ms), heat: 0, at_ms: now_ms })?;
            return Ok(Lit::Torch);
        }
        if crate::shot::is_bow(&r, &row.weapon)? {
            if r.draws.get(&body)?.is_none() {
                return refuse("no arrow is nocked".into());
            }
            // (inventory, slice 2: the quiver it shoots from)
            let q = crate::shot::quiver_of(tx, body, Some(item))?;
            let Some((_, arrow)) = q.map_or(Ok(Vec::new()), |q| crate::shot::quiver(&r, q))?.into_iter().next() else {
                return refuse("the quiver is empty".into());
            };
            tx.item_fire.upsert(arrow, ItemFire { lit_until: until(k.arrow_ms), heat: 0, at_ms: now_ms })?;
            return Ok(Lit::Arrow(arrow));
        }
        if row.weapon == POT {
            return refuse("an oil pot is not lit in the hand".into());
        }
        let was = r.item_fire.get(&item)?.unwrap_or_default();
        tx.item_fire.upsert(item, ItemFire { heat: i32::try_from(k.hot).unwrap_or(i32::MAX), at_ms: now_ms, ..was })?;
        Ok(Lit::Hot)
    })
    .map_err(matter::refusal)
}

/// Whether `item` is an oil pot.
pub fn is_pot(db: &Db<Arena>, item: ItemId) -> bool {
    db.read(|r| r.items.get(&item)).ok().flatten().is_some_and(|i| i.weapon == POT)
}

/// The thrown pot `item` came to rest at `at` (the `land` line's place,
/// mm): it breaks (its item goes) and its oil (`fire.pot_ml`) spills on
/// the tops within `fire.spill_mm` of it (shared by their nearness), and
/// splashes each body in `near` (held places, feet) within that. One
/// transaction; refused unless the pot is in flight.
pub fn break_pot(db: &Db<Arena>, item: ItemId, at: [i32; 3], near: &[(BodyId, [i32; 3])], now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let r = tx.read();
        let Some(row) = r.items.get(&item)? else { return refuse(format!("there is no item {item}")) };
        if row.weapon != POT || !matches!(row.at, Place::Flying { .. }) {
            return refuse(format!("item {item} is not a pot in flight"));
        }
        let k = Knobs::read(&r)?;
        tx.items.remove(&item)?;
        crate::items::forget(tx, item)?;
        if tx.read().loosed.get(&item)?.is_some() {
            tx.loosed.remove(&item)?;
        }
        if tx.read().item_fire.get(&item)?.is_some() {
            tx.item_fire.remove(&item)?;
        }
        spill(tx, at, k.pot_ml, k.spill_mm, now_ms)?;
        for &(body, p) in near {
            let d = i64::from(p[0] - at[0]).pow(2) + i64::from(p[2] - at[2]).pow(2);
            if d <= k.spill_mm * k.spill_mm && (p[1] - at[1]).abs() < 2000 {
                let was = tx.burning.get(&body)?.unwrap_or_default();
                tx.burning.upsert(body, BodyFire { oiled_ms: now_ms, ..was })?;
            }
        }
        Ok(())
    })
    .map_err(matter::refusal)
}

/// `ml` of oil spilt at `at` (mm) over the tops within `radius_mm` of it
/// (each block topped within 400 mm under the point, by its nearness), in
/// `tx`. Oil under a basin's water is lost (a seam). (Weather, slice 7:
/// the grid takes `liquid.oil_run_pm` of what a top gains as oil that runs,
/// floats on the grid's water and burns there: `grid::liquids`.)
pub fn spill(tx: &mut ArenaWrite<'_>, at: [i32; 3], ml: i64, radius_mm: i64, now_ms: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let ch = matter::read(&tx.read())?;
    let r = radius_mm.max(1) as i32;
    let mut ids = Vec::new();
    b.near_ids(at[0] - r, at[2] - r, at[0] + r, at[2] + r, |id| {
        if !ids.contains(&id) {
            ids.push(id);
        }
    });
    let mut tops: Vec<(u32, i64)> = Vec::new();
    for id in ids {
        if (id as usize) < b.ground_count {
            // (the ground takes oil too: it soaks in and burns there)
        }
        let Some(bx) = matter::box_of(b, &ch, id) else { continue };
        if bx[4] > at[1] + 200 || bx[4] < at[1] - 400 {
            continue;
        }
        let dx = i64::from((bx[0] - at[0]).max(0).max(at[0] - bx[3]));
        let dz = i64::from((bx[2] - at[2]).max(0).max(at[2] - bx[5]));
        let d = ((dx * dx + dz * dz) as f64).sqrt() as i64;
        if d > radius_mm {
            continue;
        }
        // (only a top with nothing on it: the highest at its middle)
        let mid = ((bx[0] + bx[3]) / 2, (bx[2] + bx[5]) / 2);
        if b.solid([mid.0, bx[4] + 20, mid.1]) {
            continue;
        }
        if wet(&tx.read(), &bx, now_ms)? || crate::water::level_at(&tx.read(), mid.0, mid.1, now_ms)?.is_some_and(|l| l >= bx[4]) {
            continue;
        }
        tops.push((id, radius_mm + 1 - d));
    }
    let total: i64 = tops.iter().map(|t| t.1).sum();
    if total <= 0 {
        return Ok(());
    }
    for (id, w) in tops {
        let add = ml * w / total;
        if add <= 0 {
            continue;
        }
        let f = tx.fires.get(&id)?.unwrap_or_default();
        tx.fires.upsert(id, FireRow { oil_ml: f.oil_ml.saturating_add(i32::try_from(add).unwrap_or(i32::MAX)), ..f })?;
    }
    Ok(())
}

/// A thrown oil pot that struck and fell (lying on the floor, its piece
/// at rest where it fell) breaks there: its item goes and its oil spills
/// (`fire.pot_ml`). Anything else is left as it is. In `tx`.
pub fn shatter(tx: &mut ArenaWrite<'_>, item: ItemId, now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let Some(row) = r.items.get(&item)? else { return Ok(()) };
    if row.weapon != POT {
        return Ok(());
    }
    let Place::Floor(piece) = row.at else { return Ok(()) };
    let at = r.pieces.get(&piece)?.map(|p| [p.at[0], p.at[1], p.at[2]]);
    let k = Knobs::read(&r)?;
    crate::bodies::remove_piece(tx, piece)?;
    if tx.items.get(&item)?.is_some() {
        tx.items.remove(&item)?;
        crate::items::forget(tx, item)?;
    }
    if let Some(at) = at {
        let (x, ground, z) = crate::place::rest_on(at[0], at[2], at[1]);
        spill(tx, [x, ground, z], k.pot_ml, k.spill_mm, now_ms)?;
    }
    Ok(())
}

// ---- fire on a body ----

/// The parts a piece of armour covers.
fn parts_of_piece(piece: u8) -> &'static [PartIx] {
    use crate::armour as a;
    match piece {
        a::HELMET => &[anatomy::HEAD],
        a::GORGET => &[anatomy::NECK],
        a::CUIRASS => &[anatomy::TORSO],
        a::FAULD => &[anatomy::HIPS],
        a::UPPER_LEFT => &[anatomy::UPPER_LEFT_ARM],
        a::UPPER_RIGHT => &[anatomy::UPPER_RIGHT_ARM],
        a::FORE_LEFT => &[anatomy::LOWER_LEFT_ARM],
        a::FORE_RIGHT => &[anatomy::LOWER_RIGHT_ARM],
        a::GAUNTLET_LEFT => &[anatomy::LEFT_HAND, anatomy::LEFT_FINGERS],
        a::GAUNTLET_RIGHT => &[anatomy::RIGHT_HAND, anatomy::RIGHT_FINGERS],
        a::THIGH_LEFT | a::SHIN_LEFT => &[anatomy::LEFT_LEG],
        a::THIGH_RIGHT | a::SHIN_RIGHT => &[anatomy::RIGHT_LEG],
        a::BOOT_LEFT => &[anatomy::LEFT_FOOT],
        _ => &[anatomy::RIGHT_FOOT],
    }
}

/// The parts next to each part (a flame spreads along them).
fn next_to(part: PartIx) -> &'static [PartIx] {
    use anatomy::*;
    match part {
        HEAD => &[NECK],
        NECK => &[HEAD, TORSO],
        TORSO => &[NECK, HIPS, UPPER_LEFT_ARM, UPPER_RIGHT_ARM],
        HIPS => &[TORSO, LEFT_LEG, RIGHT_LEG],
        UPPER_LEFT_ARM => &[TORSO, LOWER_LEFT_ARM],
        LOWER_LEFT_ARM => &[UPPER_LEFT_ARM, LEFT_HAND],
        LEFT_HAND => &[LOWER_LEFT_ARM, LEFT_FINGERS],
        LEFT_FINGERS => &[LEFT_HAND],
        UPPER_RIGHT_ARM => &[TORSO, LOWER_RIGHT_ARM],
        LOWER_RIGHT_ARM => &[UPPER_RIGHT_ARM, RIGHT_HAND],
        RIGHT_HAND => &[LOWER_RIGHT_ARM, RIGHT_FINGERS],
        RIGHT_FINGERS => &[RIGHT_HAND],
        LEFT_LEG => &[HIPS, LEFT_FOOT],
        LEFT_FOOT => &[LEFT_LEG],
        RIGHT_LEG => &[HIPS, RIGHT_FOOT],
        _ => &[RIGHT_LEG],
    }
}

/// The parts at a height over the feet (mm), standing.
fn parts_at(lo: i32, hi: i32) -> u16 {
    use anatomy::*;
    let bands: [(i32, i32, &[PartIx]); 4] = [
        (0, 600, &[LEFT_FOOT, RIGHT_FOOT, LEFT_LEG, RIGHT_LEG]),
        (600, 1100, &[LEFT_LEG, RIGHT_LEG, HIPS, LEFT_HAND, RIGHT_HAND, LEFT_FINGERS, RIGHT_FINGERS, LOWER_LEFT_ARM, LOWER_RIGHT_ARM]),
        (1100, 1500, &[TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM, LOWER_LEFT_ARM, LOWER_RIGHT_ARM]),
        (1500, BODY_MM, &[NECK, HEAD]),
    ];
    let mut bits = 0u16;
    for (a, b, parts) in bands {
        if hi > a && lo < b {
            for &p in parts {
                bits |= 1 << p;
            }
        }
    }
    bits
}

/// What `body` wears on each part: (cloth, metal) bits by part, and each
/// cloth piece's item with its parts.
/// What a body wears, by part: (cloth bits, metal bits, each cloth piece
/// with its bits).
type Wearing = (u16, u16, Vec<(ItemId, u16)>);

fn wearing(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Wearing> {
    let (mut cloth, mut metal) = (0u16, 0u16);
    let mut cloths = Vec::new();
    for (item, piece) in crate::armour::worn(tx, body)? {
        let Some(row) = tx.items.get(&item)? else { continue };
        let Some(suit) = crate::armour::SUITS.iter().position(|s| *s == row.weapon) else { continue };
        let Some((stuff, _)) = crate::armour::spec(suit as u8, piece) else { continue };
        let mut bits = 0u16;
        for &p in parts_of_piece(piece) {
            bits |= 1 << p;
        }
        match stuff {
            crate::armour::Stuff::Cloth => {
                if tx.read().item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_some() {
                    cloth |= bits;
                    cloths.push((item, bits));
                }
            }
            _ => metal |= bits,
        }
    }
    Ok((cloth, metal, cloths))
}

/// Up to `n` voxels of `body`'s `part` charred: its intact skin first, then
/// fat, then muscle (spread over the part by a hash of the cell), in `tx`.
/// Returns how many.
pub fn char_part(tx: &mut ArenaWrite<'_>, body: BodyId, part: PartIx, n: i64) -> fold3::Result<i64> {
    // (creatures, slice 4: a kind that does not char, the automaton: no
    // skin under its plate, its works do not burn; its oil does)
    if n <= 0 || !crate::creature::row_in(tx, body)?.chars {
        return Ok(0);
    }
    let at = |c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    let mut cand: Vec<(u8, u32, VoxelKey, crate::schema::VoxelRow)> = Vec::new();
    for row in tx.read().voxels.range(at(i16::MIN)..=at(i16::MAX)) {
        let (key, v) = row?;
        if v.state != VoxelState::Intact {
            continue;
        }
        let rank = match v.tissue {
            Tissue::Skin => 0,
            Tissue::Fat => 1,
            Tissue::Muscle | Tissue::Artery | Tissue::Tendon | Tissue::Sense => 2,
            _ => continue,
        };
        let h = crate::place::hash(i32::from(key.x) * 131 + i32::from(key.z), i32::from(key.y), 77);
        cand.push((rank, h, key, v));
    }
    cand.sort_unstable_by_key(|c| (c.0, c.1));
    let mut done = 0;
    for (_, _, key, v) in cand.into_iter().take(usize::try_from(n).unwrap_or(0)) {
        tx.voxels.upsert(key, crate::schema::VoxelRow { state: VoxelState::Charred, mark: 0, ..v })?;
        done += 1;
    }
    Ok(done)
}

/// Up to `n` cloth voxels of `item` on the parts `bits` burnt away; the
/// item goes when it has none left. In `tx`.
fn burn_cloth(tx: &mut ArenaWrite<'_>, item: ItemId, bits: u16, n: i64) -> fold3::Result<()> {
    if n <= 0 {
        return Ok(());
    }
    let cloth = crate::items::MATERIALS.iter().position(|m| *m == "cloth").map_or(u8::MAX, |i| i as u8);
    let keys: Vec<(ItemId, u16)> = tx
        .read()
        .item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .filter_map(|row| row.ok())
        .filter(|(_, v)| v.material == cloth && (bits >> v.part.min(15)) & 1 == 1)
        .map(|(k, _)| k)
        .take(usize::try_from(n).unwrap_or(0))
        .collect();
    for k in keys {
        tx.item_voxels.remove(&k)?;
    }
    if tx.read().item_voxels.range((item, 0)..=(item, u16::MAX)).next().is_none() {
        tx.items.remove(&item)?;
    }
    Ok(())
}

/// What one connection has counted of the bodies' fire: when each body's
/// last `heat` line came, and each (body, part)'s share of a voxel toward
/// its next char (thousandths), and of cloth.
#[derive(Default)]
pub struct Seen {
    at: HashMap<BodyId, u64>,
    frac: HashMap<(BodyId, PartIx, u8), i64>,
}

impl Seen {
    /// Forget everything (`R`, a new clone).
    pub fn clear(&mut self) {
        self.at.clear();
        self.frac.clear();
    }

    /// Whole voxels of `per_s` over `dt_ms`, carrying the rest.
    fn whole(&mut self, key: (BodyId, PartIx, u8), per_s: i64, dt_ms: i64) -> i64 {
        let acc = self.frac.entry(key).or_insert(0);
        *acc += per_s.max(0) * dt_ms;
        let n = *acc / 1000;
        *acc -= n * 1000;
        n
    }
}

/// The flames joined to a body standing (or lying) at `pos`: the parts they
/// touch (bits by part). From the burning blocks and oil, the `lit` parts
/// and the lit things lying, each reaching [`FLAME_MM`] over its top.
fn flames_on(r: &ArenaRead<'_>, pos: [i32; 3], lying: bool, now_ms: u64) -> fold3::Result<u16> {
    let b = crate::place::get();
    let ch = matter::read(r)?;
    let fires: HashMap<u32, FireRow> = r.fires.iter().collect::<fold3::Result<_>>()?;
    let k = Knobs::read(r)?;
    let h = crate::place::HULL_MM + 100;
    let tall = if lying { LYING_MM } else { BODY_MM };
    let mut bits = 0u16;
    for (_, bx, _) in sources(r, b, &ch, &fires, now_ms, &k)? {
        if bx[0] > pos[0] + h || bx[3] < pos[0] - h || bx[2] > pos[2] + h || bx[5] < pos[2] - h {
            continue;
        }
        let (lo, hi) = (bx[1] - pos[1], bx[4] + FLAME_MM - pos[1]);
        if hi <= -100 || lo >= tall {
            continue;
        }
        bits |= if lying { u16::MAX } else { parts_at(lo.max(0), hi.min(tall)) };
    }
    Ok(bits)
}

/// The smoke at `p` (mm): its room's (per mille), 0 in the open.
pub fn smoke_at(r: &ArenaRead<'_>, p: [i32; 3]) -> fold3::Result<i64> {
    let b = crate::place::get();
    Ok(match b.room_at(p) {
        Some(i) => r.smoke.get(&(i as u32))?.map_or(0, i64::from),
        None => 0,
    })
}

/// Whether `body` has a wound that drains now (creatures, slice 4: an
/// automaton's open leak).
fn leaking(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    let wounds = crate::wounds::of(r, body)?;
    Ok(wounds.values().any(|w| crate::bandage::open_drain(w) > 0))
}

/// A body's fire put out by water at `now_ms` (and soaked), what it holds
/// put out and cooled, in `tx`.
fn douse(tx: &mut ArenaWrite<'_>, body: BodyId, row: &mut BodyFire, now_ms: u64) -> fold3::Result<()> {
    row.aflame = 0;
    row.oiled_ms = 0;
    row.metal = [0; 16];
    row.soaked_ms = now_ms;
    for hand in [crate::bodies::LEFT, crate::bodies::RIGHT] {
        if let Some(item) = tx.holds.get(&(body, hand))?
            && tx.item_fire.get(&item)?.is_some()
        {
            tx.item_fire.remove(&item)?;
        }
    }
    Ok(())
}

/// Burns on `body`'s parts `bits`: `n_of(part)` voxels charred each, the
/// pain they give taken (`fire.pain` a voxel). In `tx`.
fn burn_parts(tx: &mut ArenaWrite<'_>, body: BodyId, per: &[(PartIx, i64)], k: &Knobs, now_ms: u64) -> fold3::Result<i64> {
    let mut charred = 0;
    for &(part, n) in per {
        let done = char_part(tx, body, part, n)?;
        charred += done;
        // (bodies, slice 4) a part the fire chars, once in a life
        if done > 0 && !crate::harms::has(tx, body, crate::harms::FIRE, part)? {
            let mut h = crate::harms::new(now_ms, 0, "-", crate::harms::FIRE);
            h.part = part;
            h.what = crate::harms::BURN;
            h.reached = crate::harms::bit(Tissue::Skin);
            crate::harms::push(tx, body, h)?;
        }
    }
    if charred > 0 {
        let pk = crate::pain::Knobs::read(&tx.read())?;
        crate::pain::take(tx, body, crate::pain::Blow { pain: charred * k.pain, bone: false, serious: false }, now_ms, &pk)?;
    }
    Ok(charred)
}

/// A `heat` line: `body` at `pos` (feet, mm, held), lying or not, choking
/// (its head in smoke or flame with no wind left) or not: see the module.
/// One transaction.
pub fn heat(db: &Db<Arena>, body: BodyId, pos: [i32; 3], flags: u8, now_ms: u64, seen: &mut Seen) -> Result<(), String> {
    let was = seen.at.insert(body, now_ms);
    let dt = was.map_or(0, |t| i64::try_from(now_ms.saturating_sub(t).min(MOST_LINE_MS)).unwrap_or(0));
    let lying = flags & LYING != 0;
    // (the voxel counts this line, by part, worked out before the write so
    // the carried shares are this connection's)
    let r0 = crate::grid::with_flames(db, || db.read(|r| -> fold3::Result<(u16, Knobs, Option<i32>, i64, i64)> {
        Ok((
            flames_on(r, pos, lying, now_ms)?,
            Knobs::read(r)?,
            crate::water::level_at(r, pos[0], pos[2], now_ms)?,
            smoke_at(r, [pos[0], pos[1] + 1600, pos[2]])?,
            crate::grid::rain_in(r)?,
        ))
    }));
    let (touched, k, level, smoke, rain) = r0.map_err(|e| e.to_string())?;
    // (weather, slice 2) the rain on a body under the open sky: by its
    // strength it puts out the body's flames and what burns in its hands
    let rained = rain > 0 && {
        let ch = db.read(matter::read).map_err(|e| e.to_string())?;
        open_sky(crate::place::get(), &ch, [pos[0], pos[1] + 1900, pos[2]]) && rained_out(rain, &k, dt, body ^ 0x0b0d, now_ms)
    };
    let mut counts: Vec<(PartIx, u8, i64)> = Vec::new();
    let pre = db.read(|r| r.burning.get(&body)).map_err(|e| e.to_string())?.unwrap_or_default();
    for part in 0..16 as PartIx {
        let bit = 1u16 << part;
        let per_s = if pre.aflame & bit != 0 {
            k.burn_per_s
        } else if touched & bit != 0 || i64::from(pre.metal[part as usize]) >= k.metal_burns {
            k.char_per_s
        } else {
            0
        };
        if per_s > 0 {
            counts.push((part, 0, seen.whole((body, part, 0), per_s, dt)));
        }
        if pre.aflame & bit != 0 {
            counts.push((part, 1, seen.whole((body, part, 1), k.cloth_per_s, dt)));
        }
    }
    // (the hops the flames climb this line, one part a hop)
    let hops = {
        let acc = seen.frac.entry((body, 0, 2)).or_insert(0);
        *acc += k.spread_per_min.max(0) * dt;
        let n = *acc / 60_000;
        *acc -= n * 60_000;
        n.min(16)
    };
    db.write(|tx| -> fold3::Result<Result<(), String>> {
        let r = tx.read();
        if !r.bodies.contains(&body)? {
            return Ok(Err(format!("no body {body}")));
        }
        if r.deaths.get(&body)?.is_some() {
            return Ok(Ok(()));
        }
        let mut row = r.burning.get(&body)?.unwrap_or_default();
        let before = row.clone();
        // (water puts it out)
        let doused = level.is_some_and(|l| i64::from(l) - i64::from(pos[1]) >= k.douse_mm)
            || (rained && (row.aflame != 0 || burning_in(&r, body, None, now_ms, &k)?.is_some()));
        if doused {
            douse(tx, body, &mut row, now_ms)?;
        } else {
            // (lying puts the flames out, in time)
            if lying {
                if row.lying_ms == 0 {
                    row.lying_ms = now_ms.max(1);
                }
                // (slice 2 of the bodies: a roll's time counts the more,
                // the time it lay brought forward by its extra share)
                if flags & ROLLING != 0 {
                    let extra = u64::try_from(dt.saturating_mul((k.roll_pm - 1000).max(0)) / 1000).unwrap_or(0);
                    row.lying_ms = row.lying_ms.saturating_sub(extra).max(1);
                }
                if row.aflame != 0 && i64::try_from(now_ms.saturating_sub(row.lying_ms)).unwrap_or(0) >= k.roll_ms {
                    row.aflame = 0;
                    row.oiled_ms = 0;
                }
            } else {
                row.lying_ms = 0;
            }
            let (cloth, metal, cloths) = wearing(tx, body)?;
            // (oil on it lasts until it has burnt `fire.oil_ms`)
            let since = i64::try_from(now_ms.saturating_sub(row.oiled_ms)).unwrap_or(i64::MAX);
            if row.oiled_ms > 0 && row.aflame != 0 && since >= k.oil_ms {
                row.oiled_ms = 0;
            }
            // (creatures, slice 4: an oily kind with a wound that drains,
            // the automaton leaking, is oiled while it leaks: it catches
            // from any flame, and aflame it burns its own oil, `blood::settle`)
            if crate::creature::row_in(tx, body)?.oily && leaking(&tx.read(), body)? {
                row.oiled_ms = now_ms.max(1);
            }
            let oiled = row.oiled_ms > 0;
            let soaked = row.soaked_ms > 0 && i64::try_from(now_ms.saturating_sub(row.soaked_ms)).unwrap_or(i64::MAX) < k.soak_ms;
            // (catches: cloth or oil where the flames touch it)
            if !soaked {
                let fuel = cloth | if oiled { u16::MAX } else { 0 };
                let was_aflame = row.aflame;
                row.aflame |= touched & fuel;
                // (and climbs, a part a hop, along the parts with fuel on them)
                for _ in 0..hops {
                    let mut spread = row.aflame;
                    for part in 0..16 as PartIx {
                        if row.aflame & (1 << part) != 0 {
                            for &n in next_to(part) {
                                spread |= (1 << n) & fuel;
                            }
                        }
                    }
                    row.aflame = spread;
                }
                if was_aflame == 0 && row.aflame != 0 && oiled {
                    row.oiled_ms = now_ms.max(1);
                }
            }
            // (burns: skin charred; cloth burnt away)
            let per: Vec<(PartIx, i64)> = counts.iter().filter(|c| c.1 == 0).map(|c| (c.0, c.2)).collect();
            burn_parts(tx, body, &per, &k, now_ms)?;
            for &(item, bits) in &cloths {
                let n: i64 = counts.iter().filter(|c| c.1 == 1 && bits & (1 << c.0) != 0).map(|c| c.2).sum();
                burn_cloth(tx, item, bits & row.aflame, n)?;
            }
            // (bare skin keeps no flame: with no cloth left and no oil it goes out)
            if row.oiled_ms == 0 {
                let (cloth_now, _, _) = wearing(tx, body)?;
                row.aflame &= cloth_now;
            }
            // (metal heats in the flames and cools out of them)
            for part in 0..16usize {
                let bit = 1u16 << part;
                let m = i64::from(row.metal[part]);
                let m = if metal & bit != 0 && (touched | row.aflame) & bit != 0 {
                    (m + k.metal_per_s * dt / 1000).min(k.hot.max(1))
                } else {
                    m - (m * k.cool_pm.max(0) * dt / 1_000_000).max(i64::from(m > 0))
                };
                row.metal[part] = i32::try_from(m.max(0)).unwrap_or(0);
            }
        }
        // (choking: the head in thick smoke or aflame, no wind left)
        let head_fire = row.aflame & (1 << anatomy::HEAD) != 0;
        if flags & CHOKING != 0 && (smoke >= k.thick_pm || head_fire) {
            if tx.read().breaths.get(&body)?.is_none() && crate::creature::row_of(&tx.read(), body)?.breathes {
                crate::organs::start(tx, body, now_ms)?;
                tx.choking.upsert(body, now_ms)?;
                // (bodies, slice 4) smoke stopped its breath
                crate::harms::push(tx, body, crate::harms::new(now_ms, 0, "-", crate::harms::SMOKE))?;
            }
        } else if let Some(since) = tx.read().choking.get(&body)? {
            tx.choking.remove(&body)?;
            if tx.read().breaths.get(&body)? == Some(since) {
                tx.breaths.remove(&body)?;
            }
        }
        if row != before {
            if row == BodyFire::default() {
                tx.burning.remove(&body)?;
            } else {
                tx.burning.upsert(body, row)?;
            }
        }
        Ok(Ok(()))
    })
    .map_err(|e| format!("could not burn: {e}"))?
}

/// A burning thing touched `body` on `parts` (a hot weapon's or a lit
/// torch's blow, a lit arrow or a thrown torch that struck it): `fire.touch`
/// voxels charred on each (at most two), cloth or oil there catches, metal
/// there heated by the thing's heat; an oil pot splashes it instead. In
/// `tx` (the strike's).
pub fn touch(tx: &mut ArenaWrite<'_>, item: ItemId, body: BodyId, parts: &[PartIx], now_ms: u64) -> fold3::Result<()> {
    let r = tx.read();
    let Some(row) = r.items.get(&item)? else { return Ok(()) };
    if row.weapon == POT {
        let was = r.burning.get(&body)?.unwrap_or_default();
        return tx.burning.upsert(body, BodyFire { oiled_ms: now_ms, ..was });
    }
    let Some(f) = r.item_fire.get(&item)? else { return Ok(()) };
    let k = Knobs::read(&r)?;
    if !burns(&f, now_ms, &k) {
        return Ok(());
    }
    let heat = if f.lit_until > now_ms { k.hot } else { heat_now(&f, now_ms, &k) };
    let mut fire = r.burning.get(&body)?.unwrap_or_default();
    let before = fire.clone();
    let mut ps: Vec<PartIx> = parts.to_vec();
    ps.sort_unstable();
    ps.dedup();
    ps.truncate(2);
    let per: Vec<(PartIx, i64)> = ps.iter().map(|&p| (p, k.touch)).collect();
    burn_parts(tx, body, &per, &k, now_ms)?;
    let (cloth, metal, _) = wearing(tx, body)?;
    let soaked = fire.soaked_ms > 0 && i64::try_from(now_ms.saturating_sub(fire.soaked_ms)).unwrap_or(i64::MAX) < k.soak_ms;
    let oiled = fire.oiled_ms > 0;
    for &p in &ps {
        let bit = 1u16 << p;
        if f.lit_until > now_ms && !soaked && (cloth & bit != 0 || oiled) {
            fire.aflame |= bit;
        }
        if metal & bit != 0 {
            fire.metal[p as usize] = fire.metal[p as usize].max(i32::try_from(heat / 2).unwrap_or(0));
        }
    }
    if fire != before {
        tx.burning.upsert(body, fire)?;
    }
    Ok(())
}

// ---- the frame ----

/// The `fire` frame at `now_ms`: one line per thing burning, hot or oiled:
/// `b <block> <heat> <lit 0|1> <oil_ml>` (the burning blocks, the `lit`
/// parts' included, and the blocks with heat or oil), `s <room> <smoke
/// per mille>`, `i <item> <lit 0|1> <heat>` (lit torches and arrows, hot
/// weapons), `o <body> <aflame bits> <oiled 0|1> <hottest metal>`.
pub fn frame(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<String> {
    let b = crate::place::get();
    let k = Knobs::read(r)?;
    let ch = matter::read(r)?;
    let mut out = String::from("fire\n");
    let mut seen = HashSet::new();
    for row in r.fires.iter() {
        let (id, f) = row?;
        seen.insert(id);
        out.push_str(&format!("b {id} {} {} {}\n", f.heat, u8::from(f.lit || lit_by_plan(b, id)), f.oil_ml));
    }
    for &id in &b.lit {
        if seen.contains(&id) {
            continue;
        }
        let Some(bx) = matter::box_of(b, &ch, id) else { continue };
        if !wet(r, &bx, now_ms)? {
            let heat = b.block(id).and_then(|kk| b.burn(kk[6])).map_or(0, |w| w.catch);
            out.push_str(&format!("b {id} {heat} 1 0\n"));
        }
    }
    for row in r.smoke.iter() {
        let (room, s) = row?;
        out.push_str(&format!("s {room} {s}\n"));
    }
    for row in r.item_fire.iter() {
        let (item, f) = row?;
        let lit = f.lit_until > now_ms;
        let h = heat_now(&f, now_ms, &k);
        if lit || h > 0 {
            out.push_str(&format!("i {item} {} {h}\n", u8::from(lit)));
        }
    }
    for row in r.burning.iter() {
        let (body, f) = row?;
        let oiled = f.oiled_ms > 0;
        out.push_str(&format!("o {body} {} {} {}\n", f.aflame, u8::from(oiled), f.metal.iter().max().copied().unwrap_or(0)));
    }
    Ok(out)
}

#[cfg(test)]
mod tests;
