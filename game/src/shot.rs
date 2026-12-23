//! The bow (ranged, part 1, slice 1; the design is
//! `docs/superpowers/specs/2026-12-03-ranged-bow-design.md`).
//!
//! - **The things.** A bow is an item of a row with a `bows` row (its draw
//!   weight and full-draw speed, [`crate::arms::BOWS`]); each bow has a
//!   quiver of [`QUIVER`] arrows, real items at `Place::Quiver { bow, slot
//!   }`, so the quiver goes wherever its bow goes: on the rack, in the
//!   hands, on the back. Bows and arrows take ids from [`FIRST`] (above the
//!   stands', so no other item's id moves); the bows hang at rack places
//!   [`PLACES`] (the player's, the clone's).
//! - **The draw** ([`draw`]): the server stamps when it began. A full draw
//!   takes `shot.draw_ms` × the bow's draw weight ÷ the body's muscle, never
//!   less than `shot.draw_min_ms` ([`full_ms`]); a body whose muscle is
//!   under the draw weight × `shot.reach_pm` never draws fully, its draw
//!   stopping at muscle ÷ that ([`cap_pm`]). [`let_down`] ends it.
//! - **Loosing** ([`loose`]): the body holds the bow in two working hands,
//!   the arrow is in its quiver, the draw has run long enough by the
//!   server's own clock for at least `shot.least_pm` of a full draw; the
//!   share claimed is held to what the clock allows. The arrow leaves at the
//!   bow's speed × that share, along the look, plus the archer's own motion
//!   (held to a walk, [`WALK_MOST_MM_S`]). It is `Place::Flying` with a
//!   `loosed` row; the next arrow is nocked `shot.nock_ms` later.
//! - **Flight** is the browser's (gravity and `shot.drag_pm`). What it meets
//!   it reports: a body or a weapon as a strike with the arrow as the weapon
//!   ([`crate::strike::apply_shot`]); the room as a landing ([`land`]).
//! - **The force** of anything fast ([`fast_pm`]): momentum × speed ÷
//!   `force.fast_mm_s` above that speed, 1 at or below it.
//! - **Fetching** ([`fetch`]): an arrow stuck or lying goes back into the
//!   quiver of the bow the body holds or has on its back, if not full;
//!   (throwing, slice 3) with no bow, into the body's own carried quiver
//!   (`Place::Carried`), where a thrown bow's arrows go ([`carry_off`])
//!   and from which the next bow it holds is filled ([`refill`]).
//! - A page that reconnects finds its arrows in flight lying where they
//!   were loosed ([`land_flying`]); `R` puts every bow home with ten
//!   arrows and takes the rest away ([`seed`]).

use fold3::schema::Db;

use crate::bodies::{self, LEFT, RIGHT};
#[cfg(test)]
use crate::bodies::{CLONE, PLAYER};
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, BodyId, Draw, ItemId, ItemRow, Loosed, PartIx, Place,
};

/// The bow's weapon row.
pub const BOW: &str = "bow";
/// (Ranged part 3, slice 5) The longbow's weapon row.
pub const LONGBOW: &str = "longbow";
/// (Ranged part 3, slice 5b) The crossbow's weapon row: spanned, not drawn.
pub const CROSSBOW: &str = "crossbow";
/// ms to span a crossbow whose draw weight is the body's muscle (× its
/// draw weight ÷ the muscle).
pub const SPAN_MS: i64 = 2500;
/// Whether a `bows` row is spanned (a crossbow), not drawn.
pub fn spans(weapon: &str) -> bool {
    weapon == CROSSBOW
}
/// How long spanning takes, ms ([`SPAN_MS`] × draw ÷ muscle).
pub fn span_ms(draw_pm: i64, muscle_pm: i64) -> i64 {
    (SPAN_MS * draw_pm.max(0) / muscle_pm.max(1)).max(1)
}
/// The arrow's weapon row.
pub const ARROW: &str = "arrow";
/// The arrow's point: what of the piercing cost it pays, per mille (a keen
/// narrow point; the seed is set so the design's section 9 holds).
pub const ARROW_PIERCE_PM: i32 = 250;
/// The attack a shot's `strikes` row keeps; the cadence passes over it.
pub const ATTACK: &str = "shot";
/// The variant a shot names: its point leads.
pub const VARIANT: &str = "point";
/// Arrows a quiver holds (inventory, slice 2: 20, was 10).
pub const QUIVER: u8 = 20;
/// Inventory, slice 2: the arrows each quiver starts with.
pub const START_ARROWS: u8 = 10;
/// Inventory, slice 2: the quiver's item name (no weapon row: the browser
/// draws its own model).
pub const QUIVER_ITEM: &str = "quiver";
/// Inventory, slice 2: the quivers' ids, one per bow from here, in the
/// bows' order ([`spawn_rows`]).
pub const QUIVERS_FIRST: ItemId = FIRST + 900;
/// Inventory, slice 2: the racks' loose arrows' ids from here: [`BUNDLE`]
/// lying at the foot of each rack under its bow.
pub const BUNDLE_FIRST: ItemId = FIRST + 1000;
/// Arrows lying at the foot of each rack.
pub const BUNDLE: u8 = 20;
/// The first id a bow or an arrow takes: the bows, then their arrows.
pub const FIRST: ItemId = 1 << 21;
/// The rack places of the bows: the player's (on its wall, beyond the
/// first row's place 0) and the clone's (mirrored on its wall).
/// (Ranged part 3, slice 5) Then the longbows', on the guns' wall: the
/// player's and the clone's, each `bows` row in [`crate::arms::BOWS`]'s
/// order holding its own two places.
/// (Slice 5b) And the crossbows' after them, 66 and 67.
pub const PLACES: [u8; 6] = [36, 37, 64, 65, 66, 67];
/// The most the archer's own motion may add to an arrow, mm/s: a walk (a
/// body drawing a bow walks), with room.
pub const WALK_MOST_MM_S: i64 = 4000;
/// Gravity, mm/s².
pub const G_MM_S2: f64 = 9810.0;
/// The slack on a reported speed's bound, per mille (frame timing).
pub const SLACK_PM: i64 = 1250;
/// How far from the arena's middle anything of a shot may be, mm (the arena,
/// slice 1: the 64 m field, `place`'s; the place itself holds a loose and
/// a landing inside it, [`crate::place::Built::in_room`]).
pub const ROOM_MM: i32 = 32_500;

/// The `shot.*` knobs the server reads, in their own units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// ms for a full draw of a bow whose draw weight is the body's muscle.
    pub draw_ms: i64,
    /// The least a full draw takes, ms.
    pub draw_min_ms: i64,
    /// Per mille: under the draw weight × this a body never draws fully.
    pub reach_pm: i64,
    /// ms to nock the next arrow after a loose.
    pub nock_ms: i64,
    /// The least share of a full draw that looses, per mille.
    pub least_pm: i64,
    /// How deep (voxels) a point must go to stay in.
    pub stick_voxels: i64,
    /// `force.fast_mm_s`: above this a contact's force grows as its speed.
    pub fast_mm_s: i64,
    /// Slice 2: under this share (per mille, the cosine off square) an
    /// arrow skids off armour or a shield.
    pub skid_pm: i64,
    /// Slice 2: what of plate's point threshold an arrow's point needs.
    pub plate_pm: i64,
    /// Slice 2: how far an arrow's head goes on past a shield's board it
    /// passed, mm.
    pub through_mm: i64,
    /// Slice 2 (head shots): what of the skull's shear yield an arrow's
    /// point needs, per mille.
    pub skull_pm: i64,
    /// Slice 2 (head shots): what each brain voxel an arrow bores counts
    /// as toward the brain's loss, thousandths (1000: itself alone).
    pub brain: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| crate::tuning::value_in(r, key);
        Ok(Knobs {
            draw_ms: get("shot.draw_ms")? / 1000,
            draw_min_ms: get("shot.draw_min_ms")? / 1000,
            reach_pm: get("shot.reach_pm")?,
            nock_ms: get("shot.nock_ms")? / 1000,
            least_pm: get("shot.least_pm")?,
            stick_voxels: get("shot.stick_voxels")? / 1000,
            fast_mm_s: get("force.fast_mm_s")? / 1000,
            skid_pm: get("shot.skid_pm")?,
            plate_pm: get("shot.plate_pm")?,
            through_mm: get("shot.through_mm")? / 1000,
            skull_pm: get("shot.skull_pm")?,
            brain: get("shot.brain")?,
        })
    }
}

/// The speed factor (the design's section 4), per mille: 1000 at or below
/// `fast_mm_s`, `speed ÷ fast_mm_s` above it (a fast thing's force grows
/// as its speed squared, as its energy does).
pub fn fast_pm(speed_mm_s: i64, fast_mm_s: i64) -> i64 {
    let fast = fast_mm_s.max(1);
    if speed_mm_s <= fast {
        1000
    } else {
        (speed_mm_s * 1000 + fast / 2) / fast
    }
}

/// How long a full draw takes, ms: `draw_ms × draw_pm ÷ muscle_pm`, never
/// under `draw_min_ms`.
pub fn full_ms(k: &Knobs, draw_pm: i64, muscle_pm: i64) -> i64 {
    (k.draw_ms * draw_pm.max(0) / muscle_pm.max(1)).max(k.draw_min_ms).max(1)
}

/// The most of a full draw a body reaches, per mille: 1000 when its muscle
/// is at least the draw weight × `reach_pm`; else muscle ÷ that.
pub fn cap_pm(k: &Knobs, draw_pm: i64, muscle_pm: i64) -> i64 {
    let need = draw_pm.max(1) * k.reach_pm.max(1) / 1000;
    if muscle_pm >= need {
        1000
    } else {
        (muscle_pm.max(0) * 1000 / need.max(1)).min(1000)
    }
}

/// The share of a full draw after `held_ms`, per mille ([`full_ms`],
/// [`cap_pm`]).
pub fn share_pm(k: &Knobs, draw_pm: i64, muscle_pm: i64, held_ms: i64) -> i64 {
    let by_time = held_ms.max(0) * 1000 / full_ms(k, draw_pm, muscle_pm);
    by_time.min(cap_pm(k, draw_pm, muscle_pm))
}

/// A shot's momentum, thousandths of a unit: the arrow's mass (g) × its
/// speed (mm/s) in the game's units ([`crate::force::units_per_kns`]),
/// × the speed factor ([`fast_pm`]).
pub fn momentum_pm(mass_g: i64, speed_mm_s: i64, fast_mm_s: i64) -> i64 {
    let u = i128::from(crate::force::units_per_kns());
    let p = i128::from(mass_g.max(0)) * i128::from(speed_mm_s.max(0)) * u / 1_000_000;
    let p = p * i128::from(fast_pm(speed_mm_s, fast_mm_s)) / 1000;
    i64::try_from(p).unwrap_or(i64::MAX)
}

/// The fastest an arrow loosed at `speed_mm_s` can be going after falling
/// `drop_mm` (drag only slows it), mm/s.
pub fn most_after(speed_mm_s: i64, drop_mm: i64) -> i64 {
    let v = speed_mm_s.max(0) as f64;
    (v * v + 2.0 * G_MM_S2 * drop_mm.max(0) as f64).sqrt() as i64
}

/// A quaternion × 10000 turning +y (an arrow's tail to tip) to unit `d`.
pub fn quat_to(d: [f64; 3]) -> [i32; 4] {
    let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    if l <= 0.0 {
        return [0, 0, 0, 10000];
    }
    let d = d.map(|c| c / l);
    // cross(+y, d) = (dz, 0, −dx), w = 1 + dy
    let (mut x, mut z, mut w) = (d[2], -d[0], 1.0 + d[1]);
    let mut y = 0.0;
    if w < 1e-6 {
        // straight down: half a turn about x
        (x, y, z, w) = (1.0, 0.0, 0.0, 0.0);
    }
    let n = (x * x + y * y + z * z + w * w).sqrt();
    [x, y, z, w].map(|c| (c / n * 10000.0).round() as i32)
}

/// Where an arrow lies flat at `at_mm` (x, z), fallen from `from_y` (mm),
/// pointing along `dir` (only its level part counts; none: +z): on the
/// highest top of the place there at or below `from_y` (the arena, slice
/// 1: the floor under a bridge it fell past, the bridge it fell on), 6 mm
/// up, inside the field.
pub fn lying(at_mm: [i32; 2], dir: [f64; 3], from_y: i32) -> [i32; 7] {
    let mut d = [dir[0], 0.0, dir[2]];
    if d[0].abs() + d[2].abs() <= 0.0 {
        d = [0.0, 0.0, 1.0];
    }
    let q = quat_to(d);
    let (x, y, z) = crate::place::rest_on(at_mm[0], at_mm[1], from_y);
    [x, y + 6, z, q[0], q[1], q[2], q[3]]
}

/// Every bow's and arrow's row as a fresh arena has them: the player's bow
/// at [`FIRST`] on place 36, the clone's at `FIRST + 1` on place 37, each
/// with [`QUIVER`] arrows (the player's `FIRST + 2 ..`, the clone's after).
pub fn spawn_rows() -> Vec<(ItemId, ItemRow)> {
    // (slice 5: each `bows` row's block of ids in turn: its two bows, then
    // their arrows; the bow's first, as the bow's slice 1 numbered them)
    // (inventory, slice 2: the arrows' ids as before, ten a bow, now in the
    // bow's own quiver item, which goes with the bow; then the racks'
    // loose arrows)
    let mut out = Vec::new();
    let mut base = FIRST;
    let mut quiver_id = QUIVERS_FIRST;
    for (n, (weapon, _)) in crate::arms::BOWS.iter().enumerate() {
        let places = &PLACES[2 * n..2 * n + 2];
        for (i, &place) in places.iter().enumerate() {
            out.push((base + i as ItemId, ItemRow { weapon: (*weapon).into(), home: i32::from(place), at: Place::Rack(place) }));
        }
        for i in 0..places.len() {
            let q = quiver_id + i as ItemId;
            for slot in 0..START_ARROWS {
                out.push((
                    base + places.len() as ItemId + i as ItemId * ItemId::from(START_ARROWS) + ItemId::from(slot),
                    ItemRow { weapon: ARROW.into(), home: -1, at: Place::Quiver { bow: q, slot } },
                ));
            }
        }
        for i in 0..places.len() {
            out.push((quiver_id + i as ItemId, ItemRow { weapon: QUIVER_ITEM.into(), home: -1, at: Place::With { item: base + i as ItemId } }));
        }
        quiver_id += places.len() as ItemId;
        base += places.len() as ItemId * (1 + ItemId::from(START_ARROWS));
    }
    for (rack, (x, z)) in bundle_spots().into_iter().enumerate() {
        for k in 0..BUNDLE {
            // side by side, a finger apart, along the wall
            let at = lying([x + i32::from(k) * 25 - 250, z + i32::from(k % 3) * 30], [1.0, 0.0, 0.2 * f64::from(k % 3) - 0.2], 2000);
            out.push((BUNDLE_FIRST + rack as ItemId * ItemId::from(BUNDLE) + ItemId::from(k), ItemRow { weapon: ARROW.into(), home: -1, at: Place::Stuck { at } }));
        }
    }
    out
}

/// Inventory, slice 2: where each rack's loose arrows lie (x, z mm): at the
/// foot of its wall under its bow (the browser's `Rack` lays the bows out
/// 3.6 m from the middle, the player's on the `rack` anchor's wall, the
/// clone's mirrored); at the place's `bundle-1` and `bundle-2` anchors when
/// it has them (the Mausoleum, whose bows hang on its pillars).
pub(crate) fn bundle_spots() -> [(i32, i32); 2] {
    let place = crate::place::get();
    if let (Some(a), Some(b)) = (place.anchor("bundle-1"), place.anchor("bundle-2")) {
        return [(a[0], a[2]), (b[0], b[2])];
    }
    let wall = crate::place::get().anchor("rack").map_or(-12000, |a| a[2]);
    [(-3600, wall + 350), (3600, -wall - 350)]
}

/// Every bow and arrow as [`spawn_rows`] has them, whole, and none other
/// in their ids (at the first spawn and at `R`); the draws and the arrows
/// in flight gone. A row already right is not written again.
pub fn seed(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    // (the gun range: its racks hang guns, no bows)
    let want = if crate::place::is_range() { Vec::new() } else { spawn_rows() };
    // (hazards, slice 3: the torches and pots above are `fire::seed`'s)
    let have: Vec<ItemId> = tx
        .read()
        .items
        .range(FIRST..crate::fire::FIRST)
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for id in have {
        if !want.iter().any(|(w, _)| *w == id) {
            // (a held bow's hands go free)
            for key in bodies::FIGHTERS.flat_map(|b| [(b, LEFT), (b, RIGHT)]) {
                if tx.holds.get(&key)? == Some(id) {
                    tx.holds.remove(&key)?;
                }
            }
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    for (id, row) in want {
        match tx.items.get(&id)? {
            Some(had) if had == row => {}
            Some(had) => {
                // (a held bow goes home: its holds go)
                if let Place::Held { body, .. } = had.at {
                    for hand in [LEFT, RIGHT] {
                        if tx.holds.get(&(body, hand))? == Some(id) {
                            tx.holds.remove(&(body, hand))?;
                        }
                    }
                }
                tx.items.upsert(id, row.clone())?;
            }
            None => tx.items.upsert(id, row.clone())?,
        }
        crate::items::restore(tx, id, &row.weapon)?;
    }
    clear(tx)
}

/// The draws and the arrows in flight gone (`R`).
pub fn clear(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    if !tx.read().draws.is_empty()? {
        tx.draws.clear()?;
    }
    if !tx.read().loosed.is_empty()? {
        tx.loosed.clear()?;
    }
    Ok(())
}

/// Whether `weapon` is a bow (it has a `bows` row).
pub fn is_bow(r: &ArenaRead<'_>, weapon: &str) -> fold3::Result<bool> {
    Ok(r.bows.get(&weapon.to_string())?.is_some())
}

/// The bow `body` holds in both hands, and its row's draw weight and
/// speed, read with this transaction's writes.
pub fn bow_held(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, crate::schema::BowRow)>> {
    let Some(item) = tx.holds.get(&(body, RIGHT))? else {
        return Ok(None);
    };
    if tx.holds.get(&(body, LEFT))? != Some(item) {
        return Ok(None);
    }
    let Some(row) = tx.items.get(&item)? else {
        return Ok(None);
    };
    Ok(tx.bows.get(&row.weapon)?.map(|b| (item, b)))
}

/// The bow `body` carries: in its hands (either grip) or on its back.
pub fn bow_worn(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<ItemId>> {
    for hand in [RIGHT, LEFT] {
        if let Some(item) = tx.holds.get(&(body, hand))?
            && let Some(row) = tx.items.get(&item)?
            && tx.bows.get(&row.weapon)?.is_some()
        {
            return Ok(Some(item));
        }
    }
    // (performance pass, slice 4: the committed items on it, not every item)
    let ids: Vec<(ItemId, ItemRow)> = crate::items::held(&tx.read(), crate::schema::Holder::Body(body))?.into_iter().filter(|(id, _)| *id >= FIRST).collect();
    for (id, row) in ids {
        if (row.at == Place::Stowed { body } || row.at == Place::OnBack { body }) && tx.bows.get(&row.weapon)?.is_some() {
            return Ok(Some(id));
        }
    }
    Ok(None)
}

/// Inventory, slice 2: the quiver `body` shoots from with bow `bow`: the
/// one it wears, else the one that goes with the bow; read with this
/// transaction's writes.
pub fn quiver_of(tx: &ArenaWrite<'_>, body: BodyId, bow: Option<ItemId>) -> fold3::Result<Option<ItemId>> {
    if let Some((q, _)) = crate::gear::hung_at(tx, body, crate::gear::QUIVER)? {
        return Ok(Some(q));
    }
    match bow {
        Some(b) => with_bow(tx, b),
        None => Ok(None),
    }
}

/// Inventory, slice 2: the quiver that goes with bow `bow`, if any.
pub fn with_bow(tx: &ArenaWrite<'_>, bow: ItemId) -> fold3::Result<Option<ItemId>> {
    Ok(bodies::item_at(tx, &Place::With { item: bow })?.map(|(q, _)| q))
}

/// Inventory, slice 2: a bow `body` has just taken into its hands brings
/// its quiver onto the body's quiver place when that is free.
pub fn take_quiver(tx: &mut ArenaWrite<'_>, body: BodyId, bow: ItemId) -> fold3::Result<()> {
    if crate::gear::hung_at(tx, body, crate::gear::QUIVER)?.is_some() {
        return Ok(());
    }
    if let Some(q) = with_bow(tx, bow)? {
        bodies::move_item(tx, q, Place::Hung { body, spot: crate::gear::QUIVER })?;
    }
    Ok(())
}

/// The arrows in quiver `bow` (inventory, slice 2: a quiver item's id; a
/// gun's rounds keep their gun's), (slot, arrow), by slot, as committed in
/// `r`.
pub fn quiver(r: &ArenaRead<'_>, bow: ItemId) -> fold3::Result<Vec<(u8, ItemId)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items with it, not every item)
    for (id, i) in crate::items::held(r, crate::schema::Holder::Item(bow))? {
        if id < FIRST {
            continue;
        }
        if let Place::Quiver { bow: b, slot } = i.at
            && b == bow
        {
            out.push((slot, id));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// Throwing, slice 3: the arrows `body` carries with no bow
/// (`Place::Carried`), (slot, arrow), by slot, as `r` has them.
pub fn carried(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items on it, not every item)
    for (id, i) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if id < FIRST {
            continue;
        }
        if let Place::Carried { body: b, slot } = i.at
            && b == body
        {
            out.push((slot, id));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// The first slot of `0..n` not in `have`.
fn free_slot(have: &[(u8, ItemId)], n: u16) -> Option<u8> {
    (0..n).filter_map(|s| u8::try_from(s).ok()).find(|s| !have.iter().any(|(h, _)| h == s))
}

/// Where an arrow `body` takes up goes (a fetch, a pull): the first free
/// slot of the quiver of the bow it carries ([`bow_worn`]); with no bow
/// (throwing, slice 3), its own carried quiver. `None` when its bow's
/// quiver is full.
pub fn quiver_place(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<Place>> {
    // (inventory, slice 2: the quiver it wears, else its bow's; with none,
    // a fistful of up to FISTFUL carried)
    let bow = bow_worn(tx, body)?;
    match quiver_of(tx, body, bow)? {
        Some(q) => Ok(free_slot(&quiver(&tx.read(), q)?, u16::from(QUIVER)).map(|slot| Place::Quiver { bow: q, slot })),
        None => Ok(free_slot(&carried(&tx.read(), body)?, u16::from(FISTFUL)).map(|slot| Place::Carried { body, slot })),
    }
}

/// Inventory, slice 2: the most arrows a body carries with no quiver.
pub const FISTFUL: u8 = 10;

/// Throwing, slice 3: `body` throws its bow `bow`: the arrows in its
/// quiver stay with the body, in its carried quiver's free slots. (The
/// slots are counted here: a range read does not see this write's rows.)
pub fn carry_off(tx: &mut ArenaWrite<'_>, body: BodyId, bow: ItemId) -> fold3::Result<()> {
    // (inventory, slice 2: its quiver, if it went with the bow, comes onto
    // the body's quiver place when free; else its arrows are carried)
    take_quiver(tx, body, bow)?;
    let Some(q) = with_bow(tx, bow)? else { return Ok(()) };
    let mut have = carried(&tx.read(), body)?;
    for (_, arrow) in quiver(&tx.read(), q)? {
        let Some(slot) = free_slot(&have, 256) else { break };
        if let Some(row) = tx.items.get(&arrow)? {
            tx.items.upsert(arrow, ItemRow { at: Place::Carried { body, slot }, ..row })?;
            have.push((slot, arrow));
        }
    }
    Ok(())
}

/// Throwing, slice 3: `body` has taken bow `bow` into its hands: the
/// arrows it carries fill the bow's empty slots, in slot order; any that
/// do not fit stay carried.
pub fn refill(tx: &mut ArenaWrite<'_>, body: BodyId, bow: ItemId) -> fold3::Result<()> {
    // (inventory, slice 2: the bow's quiver comes onto the body when its
    // place is free; the carried arrows go into the quiver it shoots from)
    take_quiver(tx, body, bow)?;
    let Some(q) = quiver_of(tx, body, Some(bow))? else { return Ok(()) };
    let mut have = quiver(&tx.read(), q)?;
    for (_, arrow) in carried(&tx.read(), body)? {
        let Some(slot) = free_slot(&have, u16::from(QUIVER)) else { break };
        if let Some(row) = tx.items.get(&arrow)? {
            tx.items.upsert(arrow, ItemRow { at: Place::Quiver { bow: q, slot }, ..row })?;
            have.push((slot, arrow));
        }
    }
    Ok(())
}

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

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not shoot: {e}"),
    }
}

/// Why `body` cannot draw or loose now, if it cannot: it is a fighter,
/// alive and awake, both hands grasp, and it is not knocked open, clashed,
/// flinched, retching or moving an item.
fn unable(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<Option<String>> {
    if !bodies::is_fighter(body) {
        return Ok(Some(format!("body {body} is no fighter")));
    }
    let (_, held) = crate::caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(crate::caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(crate::caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    if !(has(crate::caps::GRASP_LEFT) && has(crate::caps::GRASP_RIGHT)) {
        return Ok(Some("the bow needs both hands".into()));
    }
    if r.guards.get(&body)?.is_some_and(|g| now_ms < g.open_until_ms) {
        return Ok(Some("opened".into()));
    }
    if r.clashes.get(&body)?.is_some_and(|s| now_ms < s.until_ms) {
        return Ok(Some("clashed".into()));
    }
    if crate::pain::flinched(r, body, now_ms)? {
        return Ok(Some("flinched".into()));
    }
    if crate::organs::retching(r, body, now_ms)? {
        return Ok(Some("retching".into()));
    }
    if r.moves.get(&body)?.is_some_and(|m| now_ms < m.until_ms) {
        return Ok(Some("stowing or drawing".into()));
    }
    // (slice 3: an arrow in either arm, which both draw with)
    if crate::lodged::arm_hindered(r, body, 0)? || crate::lodged::arm_hindered(r, body, 1)? {
        return Ok(Some("an arrow in its arm".into()));
    }
    Ok(None)
}

/// `body` nocks and begins to draw at `now_ms`: it holds a bow in both
/// hands with an arrow in its quiver, the next arrow is nocked (the last
/// loose was `shot.nock_ms` ago) and it is able ([`unable`]). Stamps the
/// draw's start (a draw already begun keeps its start).
pub fn draw(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let r = tx.read();
        if let Some(why) = unable(&r, body, now_ms)? {
            return refuse(why);
        }
        let Some((bow, _)) = bow_held(tx, body)? else {
            return refuse("not holding a bow in both hands".into());
        };
        // (inventory, slice 2: the quiver it wears, else its bow's)
        let q = quiver_of(tx, body, Some(bow))?;
        if q.map_or(Ok(true), |q| quiver(&r, q).map(|v| v.is_empty()))? {
            return refuse("the quiver is empty".into());
        }
        let had = r.draws.get(&body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if now_ms < had.ready_ms {
            return refuse(format!("the next arrow is nocked in {} ms", had.ready_ms - now_ms));
        }
        if had.since_ms != 0 {
            return Ok(());
        }
        tx.draws.upsert(body, Draw { since_ms: now_ms, ..had })
    })
    .map_err(refusal)
}

/// `body` lets its draw down without loosing (block, or its wind ran
/// out). Nothing to let down writes nothing.
pub fn let_down(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    db.write(|tx| {
        if let Some(d) = tx.read().draws.get(&body)?
            && d.since_ms != 0
        {
            tx.draws.upsert(body, Draw { since_ms: 0, ..d })?;
        }
        Ok(())
    })
    .map_err(refusal)
}

/// A loose as the browser asks it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Loose {
    pub body: BodyId,
    pub arrow: ItemId,
    /// The share of a full draw the browser claims, per mille.
    pub share_pm: i32,
    /// Where the arrow leaves from (its tip), mm.
    pub from: [i32; 3],
    /// The way it leaves (the look), a unit vector × 1000.
    pub dir: [i32; 3],
    /// The archer's own velocity, mm/s.
    pub body_mm_s: [i32; 3],
}

/// `l.body` looses `l.arrow` at `now_ms`, as the module says. Returns the
/// arrow's speed as it leaves, mm/s.
pub fn loose(db: &Db<Arena>, l: &Loose, now_ms: u64) -> Result<i32, String> {
    let dl = l.dir.map(|c| f64::from(c));
    let len = (dl[0] * dl[0] + dl[1] * dl[1] + dl[2] * dl[2]).sqrt();
    if !(900.0..=1100.0).contains(&len) {
        return Err("a loose's way is a unit vector × 1000".into());
    }
    if !crate::place::get().in_room(l.from, 500) {
        return Err("a loose is from inside the room".into());
    }
    db.write(|tx| {
        let r = tx.read();
        if let Some(why) = unable(&r, l.body, now_ms)? {
            return refuse(why);
        }
        let Some((bow, row)) = bow_held(tx, l.body)? else {
            return refuse("not holding a bow in both hands".into());
        };
        let q = quiver_of(tx, l.body, Some(bow))?;
        if !q.map_or(Ok(false), |q| quiver(&r, q).map(|v| v.iter().any(|(_, a)| *a == l.arrow)))? {
            return refuse(format!("arrow {} is not in the quiver", l.arrow));
        }
        let Some(d) = r.draws.get(&l.body)?.filter(|d| d.since_ms != 0) else {
            return refuse("not drawing".into());
        };
        let k = Knobs::read(&r)?;
        let muscle = crate::build::of(&r, l.body)?.push_pm();
        let held = i64::try_from(now_ms.saturating_sub(d.since_ms)).unwrap_or(i64::MAX);
        // (slice 5b: a crossbow is spanned or not; spanned, it holds forever)
        let weapon = tx.items.get(&bow)?.map(|i| i.weapon).unwrap_or_default();
        let allowed = if spans(&weapon) {
            if held >= span_ms(i64::from(row.draw_pm), muscle) { 1000 } else { 0 }
        } else {
            share_pm(&k, i64::from(row.draw_pm), muscle, held)
        };
        let share = i64::from(l.share_pm.clamp(0, 1000)).min(allowed);
        if share < k.least_pm {
            return refuse(format!("drawn {share} of 1000, under {}", k.least_pm));
        }
        let speed = i64::from(row.speed_mm_s.max(0)) * share / 1000;
        let mut own = l.body_mm_s.map(|c| f64::from(c));
        let ol = (own[0] * own[0] + own[1] * own[1] + own[2] * own[2]).sqrt();
        if ol > WALK_MOST_MM_S as f64 {
            own = own.map(|c| c * WALK_MOST_MM_S as f64 / ol);
        }
        let vel: [i32; 3] = std::array::from_fn(|i| (dl[i] / len * speed as f64 + own[i]).round() as i32);
        let fv = vel.map(f64::from);
        let total = (fv[0] * fv[0] + fv[1] * fv[1] + fv[2] * fv[2]).sqrt().round() as i32;
        tx.loosed.upsert(
            l.arrow,
            Loosed {
                by: l.body,
                at_ms: now_ms,
                speed_mm_s: total,
                from: l.from,
                vel,
            },
        )?;
        bodies::move_item(tx, l.arrow, Place::Flying { by: l.body })?;
        tx.draws.upsert(
            l.body,
            Draw {
                since_ms: 0,
                ready_ms: now_ms.saturating_add(u64::try_from(k.nock_ms.max(0)).unwrap_or(0)),
            },
        )?;
        Ok(total)
    })
    .map_err(refusal)
}

/// The arrow `arrow` in flight came to rest in the room at `at` (its
/// tip, mm, and a quaternion × 10000: stuck at the angle it came in, or
/// lying): `Place::Stuck`, its `loosed` row gone. Refused unless it is in
/// flight; the place must be inside the room and the quaternion not zero.
pub fn land(db: &Db<Arena>, arrow: ItemId, at: [i32; 7]) -> Result<(), String> {
    if !crate::place::get().in_room([at[0], at[1], at[2]], 1000) {
        return Err("an arrow lands inside the room".into());
    }
    if at[3..].iter().all(|&c| c == 0) {
        return Err("the quaternion is zero".into());
    }
    db.write(|tx| {
        let Some(row) = tx.items.get(&arrow)? else {
            return refuse(format!("there is no item {arrow}"));
        };
        if !matches!(row.at, Place::Flying { .. }) {
            return refuse(format!("arrow {arrow} is not in flight"));
        }
        tx.items.upsert(arrow, ItemRow { at: Place::Stuck { at }, ..row })?;
        if tx.read().loosed.get(&arrow)?.is_some() {
            tx.loosed.remove(&arrow)?;
        }
        Ok(())
    })
    .map_err(refusal)
}

/// `body` puts the arrow `arrow`, stuck or lying in the room, back in the
/// quiver of the bow it holds or has on its back, at its first free slot;
/// (throwing, slice 3) with no bow, in its own carried quiver
/// ([`quiver_place`]). Refused when it is not in the room or the bow's
/// quiver is full.
pub fn fetch(db: &Db<Arena>, body: BodyId, arrow: ItemId) -> Result<(), String> {
    db.write(|tx| {
        let Some(row) = tx.items.get(&arrow)? else {
            return refuse(format!("there is no item {arrow}"));
        };
        if row.weapon != ARROW || !matches!(row.at, Place::Stuck { .. }) {
            return refuse(format!("item {arrow} is no arrow lying or stuck"));
        }
        // (slice 3: a snapped arrow's head is not shot again)
        if crate::lodged::snapped(&tx.read(), arrow)? {
            return refuse(format!("arrow {arrow} snapped: only its head is left"));
        }
        // (throwing, slice 3: with no bow, to its own carried quiver)
        let Some(at) = quiver_place(tx, body)? else {
            return refuse("the quiver is full".into());
        };
        tx.items.upsert(arrow, ItemRow { at, ..row })
    })
    .map_err(refusal)
}

/// Every arrow in flight lies where it was loosed from (a page that
/// reconnects flies none of them); (throwing, slice 1) a thrown thing in
/// flight falls to the floor from there. (Faster networking) `by`: only
/// those that body loosed (a page joining the match).
pub fn land_flying(db: &Db<Arena>, by: Option<BodyId>) -> fold3::Result<()> {
    db.write(|tx| {
        // (performance pass, slice 4: the items in flight, not every item)
        let flying: Vec<(ItemId, ItemRow)> = crate::items::held(&tx.read(), crate::schema::Holder::Air)?
            .into_iter()
            .filter(|(_, i)| matches!(i.at, Place::Flying { by: b } if by.is_none_or(|by| by == b)))
            .collect();
        for (id, row) in flying {
            let l = tx.read().loosed.get(&id)?;
            if row.weapon != ARROW {
                let from = l.map_or([0, 1000, 0], |l| l.from);
                crate::throw::land_in(tx, id, [from[0], from[1], from[2], 0, 0, 0, 10000], false, 0)?;
                continue;
            }
            let at = match l {
                Some(l) => lying([l.from[0], l.from[2]], l.vel.map(f64::from), l.from[1]),
                None => lying([0, 0], [0.0, 0.0, 1.0], 1000),
            };
            tx.items.upsert(id, ItemRow { at: Place::Stuck { at }, ..row })?;
            if l.is_some() {
                tx.loosed.remove(&id)?;
            }
        }
        Ok(())
    })
}

/// The arrows lodged in `from` now lodge in `to` (a dead clone's corpse).
pub fn to_corpse(tx: &mut ArenaWrite<'_>, from: BodyId, to: BodyId) -> fold3::Result<()> {
    for (id, row) in lodged_in(&tx.read(), from)? {
        if let Place::Lodged { part, cell, dir, .. } = row.at {
            tx.items.upsert(id, ItemRow { at: Place::Lodged { body: to, part, cell, dir }, ..row })?;
        }
    }
    Ok(())
}

/// The arrows lodged in `body`, as committed in `r` (throwing, slice 1:
/// and the thrown things).
pub fn lodged_in(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(ItemId, ItemRow)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items in it, not every item)
    for (id, i) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if matches!(i.at, Place::Lodged { body: b, .. } if b == body) {
            out.push((id, i));
        }
    }
    Ok(out)
}

/// After a cut of `body` (in a strike): each arrow lodged in it goes with
/// the nearest voxel left of its part (`owner`: who holds each of `cells`
/// now, `None` gone; `cells` the body's cells as the strike placed them,
/// part-local by their keys, `world` each one's world place, mm). With no
/// voxel of its part left it falls, lying on the floor below where it was.
pub fn follow_cut(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    cells: &[(crate::schema::VoxelKey, [f32; 3])],
    owner: &[Option<BodyId>],
) -> fold3::Result<()> {
    let lodged = lodged_in(&tx.read(), body)?;
    follow_cut_with(tx, body, &lodged, cells, owner)
}

pub(crate) fn follow_cut_with(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    lodged: &[(ItemId, ItemRow)],
    cells: &[(crate::schema::VoxelKey, [f32; 3])],
    owner: &[Option<BodyId>],
) -> fold3::Result<()> {
    for (id, row) in lodged {
        let Place::Lodged { part, cell, dir, .. } = row.at else { continue };
        let near = cells
            .iter()
            .enumerate()
            .filter(|(_, (k, _))| k.part == part)
            .min_by_key(|(_, (k, _))| {
                let d = [k.x - cell[0], k.y - cell[1], k.z - cell[2]].map(i32::from);
                d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
            });
        let at = match near {
            Some((i, _)) => match owner.get(i).copied().flatten() {
                Some(to) if to == body => continue,
                Some(to) => Place::Lodged { body: to, part, cell, dir },
                None => {
                    let w = cells[i].1;
                    Place::Stuck { at: lying([w[0] as i32, w[2] as i32], [0.0, 0.0, 1.0], w[1] as i32) }
                }
            },
            None => continue,
        };
        tx.items.upsert(*id, ItemRow { at, ..row.clone() })?;
    }
    Ok(())
}

/// Where a shot leaves its arrow, from what the strike did: lodged when
/// its point went at least `stick_voxels` deep into the first body it
/// met (at the deepest voxel it opened there, along its flight in that
/// voxel's bone frame), else lying on the floor below where it met.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fate {
    Lodged { body: BodyId, part: PartIx, cell: [i16; 3], dir: [i16; 3] },
    Lying { at: [i32; 7] },
    /// Slice 2: in (or through) a shield, in its model's frame.
    InShield { item: ItemId, at: [i16; 3], dir: [i16; 3] },
}

/// The arrow's place for `fate`.
pub fn place_of(fate: &Fate) -> Place {
    match *fate {
        Fate::Lodged { body, part, cell, dir } => Place::Lodged { body, part, cell, dir },
        Fate::Lying { at } => Place::Stuck { at },
        Fate::InShield { item, at, dir } => Place::InShield { item, at, dir },
    }
}

/// The arrows lodged anywhere, stuck or lying, and in quivers (throwing,
/// slice 3: and carried with no bow), for the `floor` frame's `arrows`
/// section, in id order: (arrow, its place).
/// (Throwing, slice 1: and every thrown thing in flight, lodged in a body
/// or in a shield, by the same lines.)
pub fn arrows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(ItemId, Place)>> {
    let mut out = Vec::new();
    for row in r.items.iter() {
        let (id, i) = row?;
        if in_arrows(&i) {
            out.push((id, i.at));
        }
    }
    Ok(out)
}

// The floor projection already walks every item for gear and stands.
// Keep the rules for thrown items, arrows and spent bullets in one place.
pub(crate) fn in_arrows(i: &ItemRow) -> bool {
    match i.at {
        Place::Flying { .. } | Place::Lodged { .. } | Place::InShield { .. } => true,
        Place::Quiver { .. } => i.weapon == ARROW || crate::gun::is_round(&i.weapon),
        Place::Stuck { .. } | Place::Carried { .. } => i.weapon == ARROW,
        _ => false,
    }
}

/// The `shot.*` knobs' arrow mass, g, of the arrow row as committed (its
/// parts at their materials' densities).
pub fn arrow_g(r: &ArenaRead<'_>) -> fold3::Result<i64> {
    match r.weapons.get(&ARROW.to_string())? {
        Some(w) => crate::arms::weight_in(r, &w),
        None => Ok(0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn knobs() -> Knobs {
        Knobs {
            draw_ms: 900,
            draw_min_ms: 500,
            reach_pm: 700,
            nock_ms: 600,
            least_pm: 250,
            stick_voxels: 2,
            fast_mm_s: 40_000,
            skid_pm: 500,
            plate_pm: 175,
            through_mm: 100,
            skull_pm: 1000,
            brain: 1000,
        }
    }

    #[test]
    fn the_speed_factor_is_one_up_to_fast_and_the_speed_over_it_past() {
        assert_eq!(fast_pm(0, 40_000), 1000);
        assert_eq!(fast_pm(39_999, 40_000), 1000);
        assert_eq!(fast_pm(40_000, 40_000), 1000);
        assert_eq!(fast_pm(50_000, 40_000), 1250);
        assert_eq!(fast_pm(80_000, 40_000), 2000);
        // so a fast thing's force grows as its speed squared
        let p = |v| momentum_pm(30, v, 40_000);
        assert_eq!(p(80_000) * 1000 / p(40_000), 4000);
        assert_eq!(p(20_000) * 2, p(40_000));
    }

    #[test]
    fn the_draw_is_by_muscle() {
        let k = knobs();
        // the default body: 900 ms to a full draw of a 1000 bow
        assert_eq!(full_ms(&k, 1000, 1000), 900);
        // a strong one never under the least
        assert_eq!(full_ms(&k, 1000, 4000), 500);
        // a weaker one takes longer
        assert_eq!(full_ms(&k, 1000, 800), 1125);
        assert_eq!(cap_pm(&k, 1000, 800), 1000);
        // under 700 of the draw weight it never draws fully
        assert_eq!(cap_pm(&k, 1000, 700), 1000);
        assert_eq!(cap_pm(&k, 1000, 560), 800);
        assert_eq!(share_pm(&k, 1000, 560, 100_000), 800);
        // a share by the clock
        assert_eq!(share_pm(&k, 1000, 1000, 450), 500);
        assert_eq!(share_pm(&k, 1000, 1000, 2000), 1000);
        assert_eq!(share_pm(&k, 1000, 1000, -5), 0);
    }

    #[test]
    fn a_fall_is_bounded_by_gravity_alone() {
        assert_eq!(most_after(50_000, 0), 50_000);
        // 5 m of fall from rest: about 9.9 m/s
        assert!((most_after(0, 5000) - 9905).abs() < 5);
        assert!(most_after(50_000, 5000) > 50_000);
    }

    #[test]
    fn a_quaternion_turns_the_arrow_to_its_way() {
        let rot = |q: [i32; 4], v: [f64; 3]| -> [f64; 3] {
            let [x, y, z, w] = q.map(|c| f64::from(c) / 10000.0);
            // v + 2 w (q × v) + 2 q × (q × v)
            let c = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            let u = [x, y, z];
            let t = c(u, v);
            let t2 = c(u, t);
            [0, 1, 2].map(|i| v[i] + 2.0 * w * t[i] + 2.0 * t2[i])
        };
        for d in [[0.0, 0.0, 1.0], [1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 1.0, 0.0], [0.6, -0.48, 0.64]] {
            let r = rot(quat_to(d), [0.0, 1.0, 0.0]);
            for i in 0..3 {
                assert!((r[i] - d[i]).abs() < 2e-3, "{d:?} -> {r:?}");
            }
        }
    }

    #[test]
    fn the_bows_lines_parse() {
        use crate::wire::{ClientMsg, parse};
        assert!(matches!(parse("nock 1"), Ok(ClientMsg::Nock(PLAYER))));
        assert!(matches!(parse("letdown 2"), Ok(ClientMsg::LetDown(CLONE))));
        assert!(matches!(parse("fetch 1 2097154"), Ok(ClientMsg::Fetch(PLAYER, 2_097_154))));
        match parse("loose 1 2097154 1000 0 1500 -4000 0 0 1000 0 0 0") {
            Ok(ClientMsg::Loose(l)) => assert_eq!(
                l,
                Loose { body: PLAYER, arrow: 2_097_154, share_pm: 1000, from: [0, 1500, -4000], dir: [0, 0, 1000], body_mm_s: [0; 3] }
            ),
            other => panic!("{other:?}"),
        }
        assert!(parse("loose 1 2097154 1000 0 1500").is_err());
        assert!(matches!(parse("land 2097154 1 2 3 0 0 0 10000"), Ok(ClientMsg::Land(2_097_154, [1, 2, 3, 0, 0, 0, 10000]))));
        assert!(parse("land 2097154 1 2 3").is_err());
        let line = "shot 2097154 1 arrow shot point 0 0 10 2 0 0 0 0 750 0 0 0 100 0 850 100 1 2 A";
        // (a target needs its pose: refused by the strike parser, after `shot <arrow>` was read)
        assert!(parse(line).is_err());
    }

    #[test]
    fn the_spawn_rows_are_two_bows_and_twenty_arrows() {
        let rows = spawn_rows();
        // (slice 5: then the longbows' block, the same shape; slice 5b: and
        // the crossbows'; inventory, slice 2: each block ends in its two
        // quivers, and the racks' loose arrows come last)
        assert_eq!(rows.len(), 3 * 24 + 2 * BUNDLE as usize);
        assert_eq!(rows[24], (FIRST + 22, ItemRow { weapon: LONGBOW.into(), home: 64, at: Place::Rack(64) }));
        assert_eq!(rows[45].1.at, Place::Quiver { bow: QUIVERS_FIRST + 3, slot: 9 });
        assert_eq!(rows[0], (FIRST, ItemRow { weapon: BOW.into(), home: 36, at: Place::Rack(36) }));
        assert_eq!(rows[1].1.at, Place::Rack(37));
        assert!(rows[2..22].iter().all(|(_, r)| r.weapon == ARROW));
        assert_eq!(rows[2].1.at, Place::Quiver { bow: QUIVERS_FIRST, slot: 0 });
        assert_eq!(rows[21].1.at, Place::Quiver { bow: QUIVERS_FIRST + 1, slot: 9 });
        assert_eq!(rows[22], (QUIVERS_FIRST, ItemRow { weapon: QUIVER_ITEM.into(), home: -1, at: Place::With { item: FIRST } }));
        assert!(matches!(rows[72].1.at, Place::Stuck { .. }));
        assert!(FIRST > crate::armour::STAND_FIRST + 10_000);
    }
}

/// The design's section 9, the bare body's rows, and the loose, landing
/// and fetching checks, against a whole arena.
#[cfg(test)]
mod arena_tests {
    use super::*;
    use crate::anatomy::{HEAD, LEFT_LEG, TORSO};
    use crate::pose::Pose;
    use crate::schema::{Tissue, VoxelKey, VoxelRow};
    use crate::strike::{Placement, Request, Sample, Target, Winds};
    use std::collections::BTreeMap;

    const T0: u64 = 1_000_000;

    fn arena() -> Db<Arena> {
        let db = crate::schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        // (the clone's sword out of the way: it lies on the floor)
        db.write(|tx| bodies::put_on_floor(tx, 2, CLONE, 0, [0; 6]).map(|_| ())).unwrap();
        db
    }

    /// The clone standing at rest facing −z.
    fn clone_pose() -> Pose {
        Pose::rest([0, 0, -1500], 0)
    }

    /// The player's first arrow, loosed `ago_ms` before T0 from `from` at
    /// `speed` (mm/s) along `axis`.
    fn loosed(db: &Db<Arena>, from: [f64; 3], axis: [f64; 3], speed: i64, ago_ms: u64) -> ItemId {
        let arrow = FIRST + 2;
        db.write(|tx| {
            bodies::move_item(tx, arrow, Place::Flying { by: PLAYER })?;
            tx.loosed.upsert(
                arrow,
                Loosed {
                    by: PLAYER,
                    at_ms: T0 - ago_ms,
                    speed_mm_s: speed as i32,
                    from: from.map(|c| c as i32),
                    vel: axis.map(|c| (c * speed as f64) as i32),
                },
            )
        })
        .unwrap();
        arrow
    }

    /// The shot line of an arrow whose tip runs from `before` mm short of
    /// `entry` to `after` mm past it along `axis`, at `speed` mm/s.
    fn shot_req(entry: [f64; 3], axis: [f64; 3], speed: i64, before: f64, after: f64) -> Request {
        let n = 33;
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let s = -before + (before + after) * i as f64 / (n - 1) as f64;
                let tip = [0, 1, 2].map(|k| (entry[k] + axis[k] * s) as f32);
                let base = [0, 1, 2].map(|k| tip[k] - (axis[k] * 750.0) as f32);
                Sample { base, tip }
            })
            .collect();
        let span_ms = ((before + after) / speed as f64 * 1000.0).round().max(1.0) as i32;
        Request {
            attacker: PLAYER,
            weapon: ARROW.into(),
            attack: ATTACK.into(),
            variant: VARIANT.into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms,
            path,
            targets: vec![Target {
                body: CLONE,
                at: Placement::Posed(clone_pose()),
            }],
            weapons: Vec::new(),
            hand: None,
        }
    }

    /// What a shot did to the clone: the struck reply, the voxels it
    /// removed with their world places (as posed before) and the tissue
    /// each was, and the arrow's place after.
    struct Shot {
        momentum: i32,
        /// What it had left when its path ended, whole units.
        left: i32,
        removed: Vec<([f32; 3], Tissue)>,
        crushed: Vec<Tissue>,
        arrow: Place,
        dead: bool,
    }

    fn voxels(db: &Db<Arena>) -> BTreeMap<VoxelKey, VoxelRow> {
        db.read(|r| {
            let lo = VoxelKey { body: CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
            let hi = VoxelKey { body: CLONE, part: 255, x: i16::MAX, y: i16::MAX, z: i16::MAX };
            r.voxels.range(lo..=hi).collect::<fold3::Result<_>>()
        })
        .unwrap()
    }

    /// A shot at `speed` mm/s along `axis` entering at `entry`, loosed
    /// `metres` m back.
    fn shoot(entry: [f64; 3], axis: [f64; 3], speed: i64, metres: f64) -> Shot {
        shoot_on(entry, axis, speed, metres, &|_| {}).0
    }

    /// How far past `entry` along `axis` the deepest removed voxel is, mm.
    fn depth(s: &Shot, entry: [f64; 3], axis: [f64; 3]) -> f64 {
        s.removed
            .iter()
            .map(|(w, _)| (0..3).map(|k| (f64::from(w[k]) - entry[k]) * axis[k]).sum::<f64>())
            .fold(0.0, f64::max)
    }

    fn organ(t: Tissue) -> bool {
        matches!(t, Tissue::Lung | Tissue::Heart | Tissue::Liver | Tissue::Stomach | Tissue::Spleen | Tissue::Intestine)
    }

    /// The middle (x, y) of the front of the clone's `part` (its voxels
    /// of `pick`), and the z where its front skin is there.
    fn front_of(part: u8, pick: impl Fn(&VoxelKey) -> bool) -> [f64; 3] {
        let db = arena();
        let placed: Vec<crate::pose::Placed> = db.read(|r| crate::pose::place(r, CLONE, &clone_pose())).unwrap();
        let mine: Vec<&crate::pose::Placed> = placed.iter().filter(|p| p.key.part == part && pick(&p.key)).collect();
        let n = mine.len() as f64;
        let x = mine.iter().map(|p| f64::from(p.world_mm[0])).sum::<f64>() / n;
        let y = mine.iter().map(|p| f64::from(p.world_mm[1])).sum::<f64>() / n;
        // the front: the clone faces −z, so its least z near that (x, y)
        let z = mine
            .iter()
            .filter(|p| (f64::from(p.world_mm[0]) - x).abs() < 30.0 && (f64::from(p.world_mm[1]) - y).abs() < 30.0)
            .map(|p| f64::from(p.world_mm[2]))
            .fold(f64::INFINITY, f64::min);
        [x, y, z - 15.0]
    }

    const FORE: [f64; 3] = [0.0, 0.0, 1.0];
    /// A full draw's speed at 10 m: 50 m/s less the drag's 1.27 per mille
    /// a metre.
    const FULL_AT_10: i64 = 49_369;

    /// Section 9: a full-draw arrow into the bare chest at 10 m goes
    /// through the ribs into a lung or the heart, about as deep as a fully
    /// charged spear heavy (here: within a voxel and a half of it, or
    /// deeper), and stays in.
    #[test]
    fn a_full_draw_into_the_bare_chest_reaches_a_lung_or_the_heart() {
        let chest = [60.0, 1310.0, -1640.0];
        let s = shoot(chest, FORE, FULL_AT_10, 10.0);
        let d = depth(&s, chest, FORE);
        // the reference: the fully charged spear heavy, by the same measure
        let spear = spear_depth(chest);
        println!(
            "full draw chest: momentum {}, removed {} (organs {:?}), depth {d:.0} mm; charged spear heavy {spear:.0} mm",
            s.momentum,
            s.removed.len(),
            s.removed.iter().filter(|(_, t)| organ(*t)).map(|(_, t)| *t).collect::<Vec<_>>()
        );
        assert!(s.removed.iter().any(|(_, t)| matches!(t, Tissue::Lung | Tissue::Heart)), "a lung or the heart");
        assert!(d >= spear - 30.0, "{d} against the spear's {spear}");
        assert!(matches!(s.arrow, Place::Lodged { body: CLONE, part: TORSO, .. }), "{:?}", s.arrow);
    }

    /// The depth a fully charged two-handed spear heavy reaches into the
    /// clone at `entry` along +z, mm.
    fn spear_depth(entry: [f64; 3]) -> f64 {
        let db = arena();
        db.write(|tx| {
            let spear = 5;
            bodies::move_item(tx, 1, Place::Rack(0))?;
            bodies::move_item(tx, spear, Place::Held { body: PLAYER, hand: RIGHT })
        })
        .unwrap();
        let before = voxels(&db);
        let world: BTreeMap<VoxelKey, [f32; 3]> = db
            .read(|r| crate::pose::place(r, CLONE, &clone_pose()))
            .unwrap()
            .into_iter()
            .map(|p| (p.key, p.world_mm))
            .collect();
        let n = 33;
        let (before_mm, after_mm) = (100.0, 260.0);
        let path: Vec<Sample> = (0..n)
            .map(|i| {
                let s = -before_mm + (before_mm + after_mm) * i as f64 / (n - 1) as f64;
                let tip = [0, 1, 2].map(|k| (entry[k] + FORE[k] * s) as f32);
                let base = [0, 1, 2].map(|k| tip[k] - (FORE[k] * 1600.0) as f32);
                Sample { base, tip }
            })
            .collect();
        let req = Request {
            attacker: PLAYER,
            weapon: "spear".into(),
            attack: "heavy".into(),
            variant: "stab".into(),
            speed_mm_s: 0,
            charge_pm: 1000,
            span_ms: 220,
            path,
            targets: vec![Target { body: CLONE, at: Placement::Posed(clone_pose()) }],
            weapons: Vec::new(),
            hand: None,
        };
        crate::strike::apply(&db, &req, T0, 1000).unwrap();
        let after = voxels(&db);
        before
            .keys()
            .filter(|k| !after.contains_key(*k))
            .filter_map(|k| world.get(k))
            .map(|w| (0..3).map(|i| (f64::from(w[i]) - entry[i]) * FORE[i]).sum::<f64>())
            .fold(0.0, f64::max)
    }

    /// A shot as [`shoot`], the arena first set up by `setup`; also the
    /// clone's caps after (alive, conscious) and its death's cause.
    fn shoot_on(entry: [f64; 3], axis: [f64; 3], speed: i64, metres: f64, setup: &dyn Fn(&Db<Arena>)) -> (Shot, bool, Option<crate::schema::Cause>, usize) {
        let db = arena();
        setup(&db);
        // (a probe may try other knobs: PROBE_KNOBS="key=value,…")
        for kv in std::env::var("PROBE_KNOBS").unwrap_or_default().split(',').filter(|kv| !kv.is_empty()) {
            let (k, v) = kv.split_once('=').unwrap();
            crate::tuning::set(&db, k, v.parse().unwrap()).unwrap();
        }
        let from = [0, 1, 2].map(|k| entry[k] - axis[k] * metres * 1000.0);
        let arrow = loosed(&db, from, axis, speed, (metres * 1000.0 / speed as f64 * 1000.0) as u64);
        let before = voxels(&db);
        let armour_before = armour_count(&db);
        let world: BTreeMap<VoxelKey, [f32; 3]> = db
            .read(|r| crate::pose::place(r, CLONE, &clone_pose()))
            .unwrap()
            .into_iter()
            .map(|p| (p.key, p.world_mm))
            .collect();
        let req = shot_req(entry, axis, speed, 150.0, 600.0);
        let s = crate::strike::apply_shot(&db, arrow, &req, &Winds::full(), T0).unwrap();
        let after = voxels(&db);
        let mut removed = Vec::new();
        let mut crushed = Vec::new();
        for (k, v) in &before {
            match after.get(k) {
                None => removed.push((world.get(k).copied().unwrap_or([0.0; 3]), v.tissue)),
                Some(a) if a.state != v.state => crushed.push(v.tissue),
                _ => {}
            }
        }
        let (place, dead, conscious, cause) = db
            .read(|r| -> fold3::Result<(Place, bool, bool, Option<crate::schema::Cause>)> {
                let (_, caps) = crate::caps::read(r, CLONE)?;
                let d = r.deaths.get(&CLONE)?;
                Ok((r.items.get(&arrow)?.unwrap().at, d.is_some(), caps & (1 << crate::caps::CONSCIOUS) != 0, d.map(|d| d.cause)))
            })
            .unwrap();
        let holed = armour_before - armour_count(&db);
        (Shot { momentum: s.momentum, left: s.momentum - s.absorbed, removed, crushed, arrow: place, dead }, conscious, cause, holed)
    }

    /// The armour voxels the clone wears.
    fn armour_count(db: &Db<Arena>) -> usize {
        db.read(|r| -> fold3::Result<usize> {
            let mut n = 0;
            for row in r.items.iter() {
                let (id, i) = row?;
                if matches!(i.at, Place::Armour { body: CLONE, .. }) {
                    n += crate::items::voxels_of(r, id)?.len();
                }
            }
            Ok(n)
        })
        .unwrap()
    }

    /// The clone in a helmet of `suit` (none at 0).
    fn helmed(suit: u8) -> impl Fn(&Db<Arena>) {
        move |db: &Db<Arena>| {
            if suit != 0 {
                let mut pieces = [crate::armour::NONE; crate::armour::PIECES];
                pieces[crate::armour::HELMET as usize] = suit;
                db.write(|tx| crate::armour::set_suit(tx, CLONE, pieces)).unwrap();
            }
        }
    }

    /// The head's voxels as placed: (min, max, the brain's middle).
    fn head_box() -> ([f64; 3], [f64; 3], [f64; 3]) {
        let db = arena();
        let placed: Vec<crate::pose::Placed> = db.read(|r| crate::pose::place(r, CLONE, &clone_pose())).unwrap();
        let mut lo = [f64::INFINITY; 3];
        let mut hi = [f64::NEG_INFINITY; 3];
        let (mut b, mut n) = ([0.0; 3], 0.0);
        for p in placed.iter().filter(|p| p.key.part == HEAD) {
            for k in 0..3 {
                lo[k] = lo[k].min(f64::from(p.world_mm[k]));
                hi[k] = hi[k].max(f64::from(p.world_mm[k]));
            }
            if p.row.tissue == Tissue::Brain {
                for k in 0..3 {
                    b[k] += f64::from(p.world_mm[k]);
                }
                n += 1.0;
            }
        }
        (lo, hi, b.map(|c| c / n))
    }

    /// Head shots measured (bow slice 2, step 1): full and half draw, 5,
    /// 10 and 20 m, square to the forehead, the face, the side of the
    /// skull, slanting, bare and in each helmet
    /// (`cargo test -p duel head_shot_probe -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn head_shot_probe() {
        let (lo, hi, brain) = head_box();
        let brains = voxels(&arena()).values().filter(|v| v.tissue == Tissue::Brain).count();
        println!("head box {lo:?}..{hi:?}, brain middle {brain:?}, {brains} brain voxels");
        let n = |v: [f64; 3]| {
            let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
            v.map(|c| c / l)
        };
        // each aim: a name, a point the arrow passes through, its way
        let aims: Vec<(&str, [f64; 3], [f64; 3])> = vec![
            ("forehead square", [brain[0], brain[1] + 20.0, brain[2]], FORE),
            ("brain middle square", brain, FORE),
            ("face (eye level)", [brain[0], brain[1] - 30.0, brain[2]], FORE),
            ("face (mouth)", [brain[0], brain[1] - 90.0, brain[2]], FORE),
            ("side of skull", brain, [1.0, 0.0, 0.0]),
            ("slant 30 down", brain, n([0.0, -0.5, 0.866])),
            ("slant 45 across", brain, n([0.707, 0.0, 0.707])),
            ("off-centre 40 mm, square", [brain[0] + 40.0, brain[1], brain[2]], FORE),
            ("off-centre 60 mm, square", [brain[0] + 60.0, brain[1], brain[2]], FORE),
        ];
        for (draw, at10) in [("full", FULL_AT_10), ("half", 24_685)] {
            for metres in [5.0, 10.0, 20.0] {
                // (drag: 1.27 per mille a metre)
                let speed = (at10 as f64 * (1.0 - 0.00127 * (metres - 10.0))) as i64;
                for (name, through, axis) in &aims {
                    // enter 200 mm before the point, outside the head
                    let entry = [0, 1, 2].map(|k| through[k] - axis[k] * 200.0);
                    for suit in [0u8, 1, 2, 3, 4] {
                        if (metres != 10.0 || draw == "half") && suit != 0 && suit != 3 {
                            continue;
                        }
                        if std::env::var("PROBE_BARE").is_ok() && (suit != 0 || metres != 10.0) {
                            continue;
                        }
                        let (s, conscious, cause, holed) = shoot_on(entry, *axis, speed, metres, &helmed(suit));
                        let brain_n = s.removed.iter().filter(|(_, t)| *t == Tissue::Brain).count();
                        let bone_n = s.removed.iter().filter(|(_, t)| *t == Tissue::Bone).count();
                        let bone_c = s.crushed.iter().filter(|t| **t == Tissue::Bone).count();
                        let brain_c = s.crushed.iter().filter(|t| **t == Tissue::Brain).count();
                        let fate = match s.arrow {
                            Place::Lodged { part, .. } => format!("lodged p{part}"),
                            _ => "lying".into(),
                        };
                        println!(
                            "{draw:>4} {metres:>2} m {name:<26} helm {suit}: m {:>3} removed {:>2} (bone {bone_n}, brain {brain_n}) crushed bone {bone_c} brain {brain_c} armour holed {holed} | dead {} {:?} conscious {conscious} | {fate}",
                            s.momentum,
                            s.removed.len(),
                            s.dead,
                            cause
                        );
                    }
                }
            }
        }
    }

    /// The head shots of the probe, as tests (slice 2, the owner's "a +
    /// c"): each aim's name, a point the arrow passes through and its way.
    fn head_aims() -> Vec<(&'static str, [f64; 3], [f64; 3])> {
        let (_, _, brain) = head_box();
        let n = |v: [f64; 3]| {
            let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
            v.map(|c| c / l)
        };
        vec![
            ("forehead", [brain[0], brain[1] + 20.0, brain[2]], FORE),
            ("eye level", [brain[0], brain[1] - 30.0, brain[2]], FORE),
            ("mouth", [brain[0], brain[1] - 90.0, brain[2]], FORE),
            ("side", brain, [1.0, 0.0, 0.0]),
            ("30 down", brain, n([0.0, -0.5, 0.866])),
            ("45 across", brain, n([0.707, 0.0, 0.707])),
            ("40 off", [brain[0] + 40.0, brain[1], brain[2]], FORE),
            ("60 off", [brain[0] + 60.0, brain[1], brain[2]], FORE),
        ]
    }

    /// Dead or knocked out, and how many brain voxels it bored, by a shot
    /// at `speed` along `aim`.
    fn head_shot(aim: &(&str, [f64; 3], [f64; 3]), speed: i64) -> (bool, usize) {
        let (_, through, axis) = *aim;
        let entry = [0, 1, 2].map(|k| through[k] - axis[k] * 200.0);
        let (s, conscious, ..) = shoot_on(entry, axis, speed, 10.0, &|_| {});
        let brain = s.removed.iter().filter(|(_, t)| *t == Tissue::Brain).count();
        (s.dead || !conscious, brain)
    }

    /// Section 9 (head shots, slice 2): a full draw that reaches the brain
    /// kills, wherever it enters: the forehead, the side, the face at eye
    /// level, slanting, a little off the middle; one that misses the brain
    /// (the mouth, the skull's edge) does not.
    #[test]
    fn a_full_draw_into_the_brain_kills_wherever_it_enters() {
        for aim in head_aims() {
            let (down, brain) = head_shot(&aim, FULL_AT_10);
            println!("full draw {}: brain {brain}, dead or down {down}", aim.0);
            assert_eq!(down, brain > 0, "{}: brain {brain}", aim.0);
            if !matches!(aim.0, "mouth" | "60 off") {
                assert!(down, "{}", aim.0);
            }
        }
    }

    /// Section 9: a half draw into the bare head goes through the skull
    /// into the brain, at the forehead and the side: dead or down.
    #[test]
    fn a_half_draw_into_the_bare_head_reaches_the_brain() {
        for aim in head_aims().into_iter().filter(|a| matches!(a.0, "forehead" | "side")) {
            let (down, brain) = head_shot(&aim, 24_685);
            assert!(brain > 0 && down, "half draw {}: brain {brain}", aim.0);
        }
    }

    /// Section 9: a full draw into the thigh goes in to the bone and stays.
    #[test]
    fn a_full_draw_into_the_thigh_reaches_the_bone_and_stays() {
        let thigh = front_of(LEFT_LEG, |k| crate::rig::bone_of(LEFT_LEG, k.y) == LEFT_LEG as usize);
        let s = shoot(thigh, FORE, FULL_AT_10, 10.0);
        println!(
            "full draw thigh at {thigh:?}: momentum {}, removed {:?}, crushed {:?}",
            s.momentum,
            s.removed.iter().map(|(_, t)| *t).collect::<Vec<_>>(),
            s.crushed
        );
        assert!(
            s.removed.iter().any(|(_, t)| *t == Tissue::Bone) || s.crushed.contains(&Tissue::Bone),
            "to the bone"
        );
        assert!(matches!(s.arrow, Place::Lodged { body: CLONE, part: LEFT_LEG, .. }), "{:?}", s.arrow);
    }

    /// Section 9: a full draw into the head goes through the skull: dead.
    #[test]
    fn a_full_draw_into_the_head_goes_through_the_skull() {
        let head = front_of(HEAD, |_| true);
        let s = shoot(head, FORE, FULL_AT_10, 10.0);
        println!(
            "full draw head at {head:?}: momentum {}, removed {:?}",
            s.momentum,
            s.removed.iter().map(|(_, t)| *t).collect::<Vec<_>>()
        );
        assert!(s.removed.iter().any(|(_, t)| *t == Tissue::Brain), "into the brain");
        assert!(s.dead, "dead");
    }

    /// Section 9: a half draw into the bare torso stops in muscle, stays
    /// in, and opens no organ.
    #[test]
    fn a_half_draw_into_the_torso_stops_in_muscle() {
        let chest = [60.0, 1310.0, -1640.0];
        let s = shoot(chest, FORE, 25_000, 10.0);
        println!(
            "half draw chest: momentum {}, removed {:?}",
            s.momentum,
            s.removed.iter().map(|(_, t)| *t).collect::<Vec<_>>()
        );
        assert!(!s.removed.iter().any(|(_, t)| organ(*t)), "no organ");
        assert!(s.removed.iter().any(|(_, t)| *t == Tissue::Muscle), "into the muscle");
        assert!(matches!(s.arrow, Place::Lodged { body: CLONE, .. }), "{:?}", s.arrow);
    }

    // ---- slice 2: armour and shields (the design's sections 7 and 9) ----

    const CHEST: [f64; 3] = [60.0, 1310.0, -1640.0];

    /// The clone in the whole of suit `suit`.
    fn suited(suit: u8) -> impl Fn(&Db<Arena>) {
        move |db: &Db<Arena>| crate::armour::choose(db, CLONE, suit).unwrap()
    }

    /// The body tissue a shot removed, by kind, for a message.
    fn tissues(s: &Shot) -> Vec<Tissue> {
        s.removed.iter().map(|(_, t)| *t).collect()
    }

    /// Section 9: a full draw through cloth or mail goes through, a little
    /// shallower than bare; square on, through plate (light or heavy) into
    /// the body, a little shallower than mail. Every one reaches a lung or
    /// the heart at 10 m, and stays in.
    #[test]
    fn a_full_draw_goes_through_cloth_mail_and_plate_square_on() {
        use crate::armour::{CLOTH, HEAVY_PLATE, LIGHT_PLATE, MAIL};
        // (a full draw goes through the chest and out of the back, so
        // "shallower" is measured as what it has left once through)
        let depth_in = |suit: u8| {
            let (s, ..) = shoot_on(CHEST, FORE, FULL_AT_10, 10.0, &suited(suit));
            let d = s.left;
            println!("full draw chest, suit {suit}: momentum {}, left {d}, {:?}", s.momentum, tissues(&s));
            assert!(s.removed.iter().any(|(_, t)| matches!(t, Tissue::Lung | Tissue::Heart)), "suit {suit}: a lung or the heart");
            assert!(matches!(s.arrow, Place::Lodged { body: CLONE, part: TORSO, .. }), "suit {suit}: {:?}", s.arrow);
            d
        };
        let bare = depth_in(0);
        let (cloth, mail, light, heavy) = (depth_in(CLOTH), depth_in(MAIL), depth_in(LIGHT_PLATE), depth_in(HEAVY_PLATE));
        assert!(cloth < bare && mail < bare, "cloth {cloth}, mail {mail}, bare {bare}");
        assert!(light < mail && heavy < mail, "light {light}, heavy {heavy}, mail {mail}");
        // (a little: within about three voxels of the one before)
        assert!(cloth.min(mail) * 2 >= bare && light.min(heavy) * 2 >= mail, "{bare} {cloth} {mail} {light} {heavy}");
    }

    /// A shot at the chest at `deg` off square, coming down (aimed at the
    /// same spot).
    fn slanted(deg: f64) -> [f64; 3] {
        let a = deg.to_radians();
        [0.0, -a.sin(), a.cos()]
    }

    /// Section 9: off square, plate takes the angle's share (the cosine):
    /// shallower than square on; past about 60° the arrow skids, a mark on
    /// the plate and nothing more, and drops.
    #[test]
    fn off_square_plate_takes_its_share_and_past_sixty_degrees_it_skids() {
        use crate::armour::LIGHT_PLATE;
        let shot = |deg: f64, suit: u8| {
            let (s, ..) = shoot_on(CHEST, slanted(deg), FULL_AT_10, 10.0, &suited(suit));
            println!("{deg}° suit {suit}: left {}, {:?}", s.left, tissues(&s));
            s
        };
        let square = shot(0.0, LIGHT_PLATE);
        let (bare, thirty) = (shot(30.0, 0), shot(30.0, LIGHT_PLATE));
        assert!(thirty.removed.iter().any(|(_, t)| matches!(t, Tissue::Lung | Tissue::Heart)), "30°: into the body");
        assert!(thirty.left < square.left && thirty.left < bare.left, "30° {} against square {} and bare {}", thirty.left, square.left, bare.left);
        let db = arena();
        suited(LIGHT_PLATE)(&db);
        let (s, ..) = shoot_on(CHEST, slanted(70.0), FULL_AT_10, 10.0, &suited(LIGHT_PLATE));
        assert!(s.removed.is_empty() && s.crushed.is_empty(), "70°: skids: {:?}", tissues(&s));
        assert!(matches!(s.arrow, Place::Stuck { .. }), "70°: it drops: {:?}", s.arrow);
        let marked = |db: &Db<Arena>| -> usize {
            db.read(|r| -> fold3::Result<usize> {
                let mut n = 0;
                for row in r.items.iter() {
                    let (id, i) = row?;
                    if matches!(i.at, Place::Armour { body: CLONE, .. }) {
                        n += crate::items::voxels_of(r, id)?.iter().filter(|v| v.mark > 0).count();
                    }
                }
                Ok(n)
            })
            .unwrap()
        };
        // (the mark, on a shot of its own)
        let db = arena();
        suited(LIGHT_PLATE)(&db);
        let axis = slanted(70.0);
        let from = [0, 1, 2].map(|k| CHEST[k] - axis[k] * 10_000.0);
        let arrow = loosed(&db, from, axis, FULL_AT_10, 200);
        crate::strike::apply_shot(&db, arrow, &shot_req(CHEST, axis, FULL_AT_10, 150.0, 600.0), &Winds::full(), T0).unwrap();
        assert!(marked(&db) > 0, "a scratch on the plate");
    }

    /// Section 9: a half draw on plate dents or sticks, never through; on
    /// bare skin it goes in.
    #[test]
    fn a_half_draw_does_not_go_through_plate() {
        use crate::armour::{HEAVY_PLATE, LIGHT_PLATE};
        for suit in [LIGHT_PLATE, HEAVY_PLATE] {
            let (s, _, _, holed) = shoot_on(CHEST, FORE, 24_685, 10.0, &suited(suit));
            assert_eq!((holed, s.removed.len()), (0, 0), "suit {suit}: {:?}", tissues(&s));
            assert!(matches!(s.arrow, Place::Stuck { .. }), "{:?}", s.arrow);
        }
    }

    /// Section 9: the gaps in plate take an arrow as bare skin: light
    /// plate's open face is as the bare face.
    #[test]
    fn light_plates_open_face_is_bare() {
        let (lo, hi, brain) = head_box();
        let _ = (lo, hi);
        let face = [brain[0], brain[1] - 30.0, brain[2] - 200.0];
        let (bare, ..) = shoot_on(face, FORE, FULL_AT_10, 10.0, &helmed(0));
        let (helm, _, _, holed) = shoot_on(face, FORE, FULL_AT_10, 10.0, &helmed(crate::armour::LIGHT_PLATE));
        assert_eq!(holed, 0);
        assert_eq!(tissues(&bare), tissues(&helm));
        assert!(!bare.removed.is_empty());
    }

    /// The clone holding item `item` (a shield) in its left hand, its
    /// sword in the right; where its plate is placed at rest: the middle of
    /// its corners and its unit normal, outward (away from the body).
    fn shield_held(item: ItemId) -> (Db<Arena>, [f64; 3], [f64; 3]) {
        let db = arena();
        db.write(|tx| {
            if item != 8 {
                bodies::move_item(tx, 8, Place::Rack(6))?;
            }
            bodies::move_item(tx, item, Place::Held { body: CLONE, hand: LEFT })
        })
        .unwrap();
        let solid = db
            .write(|tx| {
                let held = crate::wield::held_by(tx, CLONE)?;
                let h: Vec<crate::wield::Held<'_>> = held.iter().map(|h| h.held()).collect();
                Ok(crate::wield::solids(&clone_pose().clamped(), &h).into_iter().find(|s| s.plate.is_some()).unwrap())
            })
            .unwrap();
        let c = solid.plate.unwrap().corners;
        let n = c.len() as f64;
        let mid = [0, 1, 2].map(|k| c.iter().map(|p| f64::from(p[k])).sum::<f64>() / n);
        let f = |i: usize| c[i].map(f64::from);
        let (u, v) = ([0, 1, 2].map(|k| f(1)[k] - f(0)[k]), [0, 1, 2].map(|k| f(2)[k] - f(0)[k]));
        let cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        let l = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt();
        let n = cr.map(|x| x / l);
        let out = (mid[0] - 0.0) * n[0] + (mid[2] + 1500.0) * n[2];
        (db, mid, if out >= 0.0 { n } else { n.map(|x| -x) })
    }

    /// A full-draw shot on `db` whose tip runs along `axis` through `at`.
    fn shot_through(db: &Db<Arena>, at: [f64; 3], axis: [f64; 3]) -> (crate::strike::Struck, Place, usize) {
        let from = [0, 1, 2].map(|k| at[k] - axis[k] * 10_000.0);
        let arrow = loosed(db, from, axis, FULL_AT_10, 200);
        let before = voxels(db).len();
        let s = crate::strike::apply_shot(db, arrow, &shot_req(at, axis, FULL_AT_10, 150.0, 600.0), &Winds::full(), T0).unwrap();
        (s, at_place(db, arrow), before - voxels(db).len())
    }

    fn at_place(db: &Db<Arena>, item: ItemId) -> Place {
        db.read(|r| -> fold3::Result<Place> { Ok(r.items.get(&item)?.unwrap().at) }).unwrap()
    }

    /// Section 9: a full draw goes through the round wooden shield, its
    /// head a hand's width out the back, and stays in the shield; what lies
    /// within that hand's width behind is wounded.
    #[test]
    fn a_full_draw_goes_through_the_round_shield_and_stays_in_it() {
        let (db, mid, n) = shield_held(8);
        // square on, from outside
        let (s, place, removed) = shot_through(&db, mid, n.map(|c| -c));
        println!("round shield: {place:?}, {removed} removed behind, {s:?}");
        // through it, its head a hand's width out the back (toward the
        // hand: −z in the shield's model), and in it
        assert!(matches!(place, Place::InShield { item: 8, at, .. } if (-120..=-80).contains(&at[2])), "{place:?}");
    }

    /// Section 9: the iron-faced kite shield stops a full draw: it drops,
    /// and nothing behind is touched.
    #[test]
    fn the_kite_shield_stops_a_full_draw() {
        let (db, mid, n) = shield_held(9);
        let (_, place, removed) = shot_through(&db, mid, n.map(|c| -c));
        assert_eq!(removed, 0);
        assert!(matches!(place, Place::Stuck { .. }), "{place:?}");
    }

    /// Section 9: a blade in the arrow's line stops it.
    #[test]
    fn a_blade_in_its_line_stops_it() {
        let db = arena();
        db.write(|tx| bodies::move_item(tx, 2, Place::Held { body: CLONE, hand: RIGHT })).unwrap();
        let solid = db
            .write(|tx| {
                let held = crate::wield::held_by(tx, CLONE)?;
                let h: Vec<crate::wield::Held<'_>> = held.iter().map(|h| h.held()).collect();
                Ok(crate::wield::solids(&clone_pose().clamped(), &h).into_iter().next().unwrap())
            })
            .unwrap();
        let mid = [0, 1, 2].map(|k| f64::from(solid.base[k]) * 0.4 + f64::from(solid.tip[k]) * 0.6);
        let (s, place, removed) = shot_through(&db, mid, FORE);
        assert_eq!(removed, 0, "{s:?}");
        assert!(matches!(place, Place::Stuck { .. }), "{place:?}");
    }

    /// The player holding its bow in both hands, its sword home.
    fn armed() -> Db<Arena> {
        let db = arena();
        db.write(|tx| {
            bodies::move_item(tx, 1, Place::Rack(0))?;
            bodies::move_item(tx, FIRST, Place::Held { body: PLAYER, hand: RIGHT })
        })
        .unwrap();
        db
    }

    fn at(db: &Db<Arena>, item: ItemId) -> Place {
        db.read(|r| -> fold3::Result<Place> { Ok(r.items.get(&item)?.unwrap().at) }).unwrap()
    }

    fn a_loose(arrow: ItemId, share_pm: i32) -> Loose {
        Loose {
            body: PLAYER,
            arrow,
            share_pm,
            from: [0, 1500, -4000],
            dir: [0, 0, 1000],
            body_mm_s: [0, 0, 0],
        }
    }

    /// The draw is stamped and checked by the server's clock: no loose
    /// without a draw, nor under a quarter of a full one; the share is held
    /// to the clock's; the arrow must be in the bow's quiver; the next is
    /// nocked after `shot.nock_ms`.
    #[test]
    fn loosing_is_checked_by_the_servers_clock() {
        let db = armed();
        let arrow = FIRST + 2;
        assert_eq!(loose(&db, &a_loose(arrow, 1000), T0), Err("not drawing".into()));
        draw(&db, PLAYER, T0).unwrap();
        // 100 ms of a 900 ms draw is a ninth: under a quarter
        assert!(loose(&db, &a_loose(arrow, 1000), T0 + 100).unwrap_err().starts_with("drawn 111 of 1000"));
        // the clone's arrow is not in the player's quiver
        assert_eq!(
            loose(&db, &a_loose(FIRST + 12, 1000), T0 + 900),
            Err(format!("arrow {} is not in the quiver", FIRST + 12))
        );
        // half drawn by the clock, though the page claims all of it
        assert_eq!(loose(&db, &a_loose(arrow, 1000), T0 + 450), Ok(25_000));
        assert_eq!(at(&db, arrow), Place::Flying { by: PLAYER });
        // the next arrow is nocked 600 ms on
        assert!(draw(&db, PLAYER, T0 + 500).unwrap_err().starts_with("the next arrow is nocked in"));
        draw(&db, PLAYER, T0 + 1050).unwrap();
        // the full draw, with the archer's walk added, held to a walk
        let l = Loose { body_mm_s: [0, 0, 9000], ..a_loose(FIRST + 3, 1000) };
        assert_eq!(loose(&db, &l, T0 + 1050 + 900), Ok(50_000 + WALK_MOST_MM_S as i32));
        // a let-down ends a draw without loosing
        draw(&db, PLAYER, T0 + 3000).unwrap();
        let_down(&db, PLAYER).unwrap();
        assert_eq!(loose(&db, &a_loose(FIRST + 4, 1000), T0 + 4000), Err("not drawing".into()));
    }

    /// A weak body draws slower and never fully.
    #[test]
    fn a_weak_body_never_draws_fully() {
        let db = armed();
        crate::build::set_body(&db, PLAYER, &crate::build::Build { muscle: 560, ..crate::build::DEFAULT }).unwrap();
        draw(&db, PLAYER, T0).unwrap();
        // 900 × 1000 ÷ 560 = 1607 ms to full; held 5 s it reaches 800
        assert_eq!(loose(&db, &a_loose(FIRST + 2, 1000), T0 + 5000), Ok(40_000));
    }

    /// No bow in two hands, no draw; an empty quiver, no draw.
    #[test]
    fn a_draw_needs_the_bow_and_an_arrow() {
        let db = arena();
        assert_eq!(draw(&db, PLAYER, T0), Err("not holding a bow in both hands".into()));
        let db = armed();
        db.write(|tx| {
            for slot in 0..QUIVER {
                tx.items.remove(&(FIRST + 2 + ItemId::from(slot)))?;
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(draw(&db, PLAYER, T0), Err("the quiver is empty".into()));
    }

    /// An arrow lands where the page says, stuck or lying; E fetches it
    /// back into the quiver (the bow held or on the back), not into a full
    /// one; a page that reconnects lands what flies where it was loosed.
    #[test]
    fn an_arrow_lands_and_is_fetched() {
        let db = armed();
        let arrow = FIRST + 2;
        draw(&db, PLAYER, T0).unwrap();
        loose(&db, &a_loose(arrow, 1000), T0 + 900).unwrap();
        let stuck = [100, -40, 3000, 0, 0, 0, 10000];
        land(&db, arrow, stuck).unwrap();
        assert_eq!(at(&db, arrow), Place::Stuck { at: stuck });
        assert!(db.read(|r| r.loosed.is_empty()).unwrap());
        assert_eq!(land(&db, arrow, stuck), Err(format!("arrow {arrow} is not in flight")));
        // the quiver is full again? no: slot 0 is free
        fetch(&db, PLAYER, arrow).unwrap();
        assert_eq!(at(&db, arrow), Place::Quiver { bow: QUIVERS_FIRST, slot: 0 });
        // (inventory, slice 2: a quiver holds twenty: the clone's arrow too)
        let other = FIRST + 12;
        db.write(|tx| bodies::move_item(tx, other, Place::Stuck { at: stuck })).unwrap();
        fetch(&db, PLAYER, other).unwrap();
        assert_eq!(at(&db, other), Place::Quiver { bow: QUIVERS_FIRST, slot: 10 });
        db.write(|tx| bodies::move_item(tx, other, Place::Stuck { at: stuck })).unwrap();
        // the clone has no bow (throwing, slice 3: it carries the arrow)
        fetch(&db, CLONE, other).unwrap();
        assert_eq!(at(&db, other), Place::Carried { body: CLONE, slot: 0 });
        // a reload: what flies lies where it was loosed
        draw(&db, PLAYER, T0 + 2000).unwrap();
        loose(&db, &a_loose(FIRST + 3, 1000), T0 + 2900).unwrap();
        land_flying(&db, None).unwrap();
        assert!(matches!(at(&db, FIRST + 3), Place::Stuck { at } if at[0] == 0 && at[2] == -4000));
    }

    /// R: both bows home, ten arrows each, every other arrow's place
    /// undone; the draws and flights gone.
    #[test]
    fn r_puts_the_bows_home_with_ten_arrows_each() {
        let db = armed();
        draw(&db, PLAYER, T0).unwrap();
        loose(&db, &a_loose(FIRST + 2, 1000), T0 + 900).unwrap();
        bodies::reset(&db).unwrap();
        let rows: Vec<(ItemId, ItemRow)> = db
            .read(|r| r.items.range(FIRST..crate::fire::FIRST).collect::<fold3::Result<_>>())
            .unwrap();
        let mut want = spawn_rows();
        want.sort_by_key(|(id, _)| *id);
        assert_eq!(rows, want);
        assert!(db.read(|r| -> fold3::Result<bool> { Ok(r.draws.is_empty()? && r.loosed.is_empty()?) }).unwrap());
        crate::bodies::each_item_in_one_place(&db);
    }

    /// The bow travels with its quiver: taken from the rack the arrows are
    /// still its own, and the rack frame shows it on place 36.
    #[test]
    fn the_bows_hang_on_places_36_and_37() {
        let db = arena();
        let rack: Vec<(u8, String)> = db
            .read(|r| -> fold3::Result<Vec<(u8, String)>> {
                let mut out = Vec::new();
                for row in r.items.iter() {
                    let (_, i) = row?;
                    if let Place::Rack(p) = i.at
                        && (36..48).contains(&p)
                    {
                        out.push((p, i.weapon));
                    }
                }
                Ok(out)
            })
            .unwrap();
        // (hazards, slice 3: the torches and pots after, 38..47)
        assert_eq!(rack[..2], [(36, BOW.to_string()), (37, BOW.to_string())]);
        assert_eq!(rack.len(), 12);
        assert_eq!(db.read(|r| quiver(r, QUIVERS_FIRST)).unwrap().len(), 10);
        assert_eq!(db.read(|r| quiver(r, QUIVERS_FIRST + 1)).unwrap().len(), 10);
    }

    /// An arrow lodged in a part goes with the nearest voxel left of that
    /// part: to the piece a cut made of it, or it falls lying when none is
    /// left; one in a part the body keeps stays.
    #[test]
    fn a_lodged_arrow_goes_with_its_part() {
        let db = arena();
        let part = crate::anatomy::LOWER_LEFT_ARM;
        let lodge = |arrow: ItemId, cell: [i16; 3]| {
            db.write(|tx| bodies::move_item(tx, arrow, Place::Lodged { body: CLONE, part, cell, dir: [0, 0, 1000] })).unwrap();
        };
        lodge(FIRST + 12, [0, 2, 0]);
        lodge(FIRST + 13, [0, 9, 0]);
        let key = |y: i16| VoxelKey { body: CLONE, part, x: 0, y, z: 0 };
        // the cell at y 2 went to piece 1500; the one at y 9 the body keeps
        let cells = vec![(key(2), [10.0, 900.0, -1500.0]), (key(9), [10.0, 1000.0, -1500.0])];
        db.write(|tx| follow_cut(tx, CLONE, &cells, &[Some(1500), Some(CLONE)])).unwrap();
        assert_eq!(at(&db, FIRST + 12), Place::Lodged { body: 1500, part, cell: [0, 2, 0], dir: [0, 0, 1000] });
        assert_eq!(at(&db, FIRST + 13), Place::Lodged { body: CLONE, part, cell: [0, 9, 0], dir: [0, 0, 1000] });
        // nothing of the part left: it falls under where it was
        db.write(|tx| follow_cut(tx, CLONE, &cells, &[None, None])).unwrap();
        assert!(matches!(at(&db, FIRST + 13), Place::Stuck { at } if at[0] == 10 && at[2] == -1500));
        // and a corpse keeps what was lodged in the clone
        lodge(FIRST + 14, [1, 1, 1]);
        db.write(|tx| to_corpse(tx, CLONE, 1600)).unwrap();
        assert!(matches!(at(&db, FIRST + 14), Place::Lodged { body: 1600, .. }));
    }

    /// The change-over (design section 5, "Up close"): Q with the bow in
    /// hand puts it on its own place on the back and draws what is stowed,
    /// in one move; Q with that weapon in hand puts it away and takes the
    /// bow; with nothing stowed the bow goes to the back alone and comes
    /// back by a draw. The quiver stays with the bow, and E still fills it
    /// while the bow is on the back.
    #[test]
    fn the_change_over_on_the_back() {
        use crate::rack::{draw as rack_draw, stow};
        let db = armed();
        let held = |db: &Db<Arena>| -> Vec<((BodyId, u8), ItemId)> {
            db.read(|r| r.holds.iter().filter(|h| matches!(h, Ok(((PLAYER, _), _)))).collect::<fold3::Result<_>>()).unwrap()
        };
        // nothing stowed: the bow to the back, the hands empty
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        assert_eq!(at(&db, FIRST), Place::OnBack { body: PLAYER });
        assert!(held(&db).is_empty());
        assert_eq!(db.read(|r| quiver(r, QUIVERS_FIRST)).unwrap().len(), 10);
        // a draw with empty hands brings it back, in both hands
        rack_draw(&db, PLAYER, RIGHT, T0 + 5000).unwrap();
        assert_eq!(held(&db), [((PLAYER, LEFT), FIRST), ((PLAYER, RIGHT), FIRST)]);
        // the sword stowed: one press swaps them
        db.write(|tx| bodies::move_item(tx, 1, Place::Stowed { body: PLAYER })).unwrap();
        stow(&db, PLAYER, RIGHT, T0 + 10_000).unwrap();
        assert_eq!(at(&db, FIRST), Place::OnBack { body: PLAYER });
        assert_eq!(held(&db), [((PLAYER, RIGHT), 1)]);
        // (the move is one, of both hands, about sheathing's time)
        assert_eq!(db.read(|r| r.moves.get(&PLAYER)).unwrap().map(|m| m.hand), Some(2));
        // E fills the quiver while the bow is on the back
        let stuck = [0, -40, 3000, 0, 0, 0, 10000];
        db.write(|tx| {
            bodies::move_item(tx, FIRST + 2, Place::Stuck { at: stuck })
        })
        .unwrap();
        fetch(&db, PLAYER, FIRST + 2).unwrap();
        assert_eq!(at(&db, FIRST + 2), Place::Quiver { bow: QUIVERS_FIRST, slot: 0 });
        // and back: the sword away, the bow in hand
        stow(&db, PLAYER, RIGHT, T0 + 15_000).unwrap();
        assert_eq!(at(&db, 1), Place::Stowed { body: PLAYER });
        assert_eq!(held(&db), [((PLAYER, LEFT), FIRST), ((PLAYER, RIGHT), FIRST)]);
        crate::bodies::each_item_in_one_place(&db);
        // a shield in the other hand: no room for the bow
        stow(&db, PLAYER, RIGHT, T0 + 20_000).unwrap();
        db.write(|tx| bodies::move_item(tx, 9, Place::Held { body: PLAYER, hand: LEFT })).unwrap();
        assert_eq!(stow(&db, PLAYER, RIGHT, T0 + 25_000), Err("the other hand is not free".into()));
    }

    /// Slice 3 (lodged): a half draw left in the chest, then a sword swept
    /// across its shaft in front of the body. Returns the arena, the arrow
    /// and the sweep's reply.
    fn torn_chest() -> (Db<Arena>, ItemId, crate::strike::Struck) {
        let db = arena();
        let chest = [60.0, 1310.0, -1640.0];
        let speed = 25_000;
        let arrow = loosed(&db, [chest[0], chest[1], chest[2] - 10_000.0], FORE, speed, 400);
        db.write(|tx| crate::items::fresh(tx, arrow, ARROW)).unwrap();
        crate::strike::apply_shot(&db, arrow, &shot_req(chest, FORE, speed, 150.0, 600.0), &Winds::full(), T0).unwrap();
        assert!(matches!(at(&db, arrow), Place::Lodged { body: CLONE, part: TORSO, .. }));
        // a blade upright 300 mm in front of the chest, swept across in x
        let z = chest[2] - 300.0;
        let path: Vec<Sample> = (0..17)
            .map(|i| {
                let x = -400.0 + 50.0 * f64::from(i);
                Sample { base: [x as f32, 1000.0, z as f32], tip: [x as f32, 1700.0, z as f32] }
            })
            .collect();
        let req = Request {
            attacker: PLAYER,
            weapon: "broadsword".into(),
            attack: "heavy".into(),
            variant: "sweep".into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 400,
            path,
            targets: vec![Target { body: CLONE, at: Placement::Posed(clone_pose()) }],
            weapons: Vec::new(),
            hand: None,
        };
        let struck = crate::strike::apply(&db, &req, T0 + 5000, 1000).unwrap();
        (db, arrow, struck)
    }

    /// Slice 3: a blow across a lodged shaft snaps it where it crossed (the
    /// head stays in, the shaft falls as debris from where it was) and
    /// tears the wound it plugs to grave.
    #[test]
    fn a_blow_across_the_shaft_snaps_it_and_tears_its_wound() {
        let (db, arrow, struck) = torn_chest();
        assert!(db.read(|r| crate::lodged::snapped(r, arrow)).unwrap());
        assert!(matches!(at(&db, arrow), Place::Lodged { body: CLONE, part: TORSO, .. }), "the head stays in");
        let kept = db.read(|r| crate::items::voxels_of(r, arrow)).unwrap();
        let back = kept.iter().map(|v| crate::lodged::TIP_ROW - v.y).max().unwrap();
        // crossed about 300 mm back from the skin, the tip a little deeper
        assert!((15..=20).contains(&back), "{back} rows kept behind the tip");
        let piece = *struck.pieces.last().expect("the shaft fell");
        let p = db.read(|r| r.pieces.get(&piece)).unwrap().unwrap();
        assert_eq!(p.item, crate::items::DEBRIS);
        assert!(p.at[2] < -1900, "it falls from in front of the chest: {:?}", p.at);
        let wounds = db.read(|r| crate::wounds::of(r, CLONE)).unwrap();
        let plugged = db.read(|r| crate::lodged::plugged(r, CLONE, &wounds)).unwrap();
        assert_eq!(plugged.len(), 1, "the head still plugs it");
        let w = &wounds[plugged.iter().next().unwrap()];
        assert!(w.artery, "torn to grave: {w:?}");
        // the blow itself touched no voxel of the body
        assert_eq!(struck.removed, 0);
    }

    /// Slice 3: an arrow in an arm stops that body drawing a bow.
    #[test]
    fn an_arrow_in_an_arm_stops_the_draw() {
        let db = arena();
        db.write(|tx| {
            bodies::move_item(tx, 1, Place::Rack(0))?;
            bodies::move_item(tx, FIRST, Place::Held { body: PLAYER, hand: RIGHT })
        })
        .unwrap();
        draw(&db, PLAYER, T0).unwrap();
        let_down(&db, PLAYER).unwrap();
        db.write(|tx| bodies::move_item(tx, FIRST + 5, Place::Lodged { body: PLAYER, part: crate::anatomy::LOWER_LEFT_ARM, cell: [0, -3, 0], dir: [0, 0, 1000] }))
            .unwrap();
        assert!(draw(&db, PLAYER, T0 + 1000).unwrap_err().contains("arm"));
    }

    /// Slice 3: an arrow in the sword arm's forearm: its blow starts at
    /// `lodged.arm_pm` of its force; one in the other arm changes nothing.
    #[test]
    fn an_arrow_in_the_sword_arm_weakens_its_blow() {
        let blow = |part: Option<PartIx>| {
            let db = arena();
            if let Some(part) = part {
                db.write(|tx| bodies::move_item(tx, FIRST + 5, Place::Lodged { body: PLAYER, part, cell: [0, -3, 0], dir: [0, 0, 1000] }))
                    .unwrap();
            }
            let z = -1640.0f32;
            let path: Vec<Sample> = (0..17)
                .map(|i| {
                    let x = -400.0 + 50.0 * i as f32;
                    Sample { base: [x, 1250.0, z + 60.0], tip: [x, 1350.0, z + 60.0] }
                })
                .collect();
            let req = Request {
                attacker: PLAYER,
                weapon: "broadsword".into(),
                attack: "heavy".into(),
                variant: "sweep".into(),
                speed_mm_s: 0,
                charge_pm: 0,
                span_ms: 400,
                path,
                targets: vec![Target { body: CLONE, at: Placement::Posed(clone_pose()) }],
                weapons: Vec::new(),
                hand: None,
            };
            crate::strike::apply(&db, &req, T0, 1000).unwrap().momentum
        };
        let (bare, right, left) = (blow(None), blow(Some(crate::anatomy::LOWER_RIGHT_ARM)), blow(Some(crate::anatomy::LOWER_LEFT_ARM)));
        assert!(bare > 0);
        assert_eq!(left, bare, "the other arm");
        assert!((i64::from(right) - i64::from(bare) * 600 / 1000).abs() <= 1, "{right} of {bare}");
    }
}
