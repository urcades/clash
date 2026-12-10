//! Inventory, slice 1 (`docs/superpowers/specs/2026-12-08-inventory-and-
//! gear-design.md`): the places on the body beside the one stowed item.
//!
//! - **The right hip** ([`HIP_R`]): a one-handed thing up to
//!   [`HIP_MAX_MM`] long, not a shield or a bow.
//! - **The back strap** ([`BACK`]): anything held but a bow (a bow has its
//!   own place on the back, `Place::OnBack`) and the gloves.
//! - **The belt's pouches** (`Place::Belt`, `bandage::SLOTS`): a roll, or
//!   any thing no longer than [`POUCH_MAX_MM`] (a knife, a round).
//!
//! [`hang`] takes what a hand holds to a place; [`unhang`] takes it back
//! into an empty hand that grasps. Each is one transaction, refused by the
//! rules `stow` and `draw` use (awake, recovered, not mid-move), and busies
//! the hand for `stow.move_ms` as they do. Q reaches them through `stow`
//! and `draw` ([`spot_for`], [`next_hung`]). One rule for both bodies.
//!
//! Slice 3, **the pack** ([`PACK`]): a worn item that holds things by their
//! voxels ([`ROOM`]) at `Place::InPack`; [`pack`] and [`unpack`] reach in
//! for [`REACH_MS`]; a lying pack is put on by [`put_on`] in [`WEAR_MS`].
//! Two lie by each rack ([`lay_packs`]).

use fold3::schema::Db;

use crate::bodies::{self, LEFT, RIGHT};
use crate::rack::Refused;
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, ItemId, ItemRow, Place};

/// The right hip.
pub const HIP_R: u8 = 0;
/// The back strap.
pub const BACK: u8 = 1;
/// Inventory, slice 2: the quiver's place (a quiver only).
pub const QUIVER: u8 = 2;
/// Inventory, slice 3: the pack's place (a pack only).
pub const PACK: u8 = 3;
/// How many hung places a body has.
pub const SPOTS: u8 = 4;
/// Inventory, slice 3: the pack's item (no weapon row).
pub const PACK_ITEM: &str = "pack";
/// The pack's room, in its things' voxels (about two swords and a mace).
pub const ROOM: usize = 6000;
/// A reach into the pack, in or out, ms.
pub const REACH_MS: u64 = 1500;
/// Putting a pack on, ms (as a large armour piece).
pub const WEAR_MS: u64 = 2000;
/// The packs' first item id (after the knives and javelins).
pub const PACK_FIRST: ItemId = 1 << 25;
/// The packs lying by each rack.
pub const PACKS_EACH: u8 = 2;
/// A thing with neither stored voxels nor a model (a roll, a quiver) takes
/// this much room.
const SMALL_ROOM: usize = 150;
/// The longest thing a hip takes, mm.
pub const HIP_MAX_MM: i32 = 1000;
/// The longest thing a pouch takes, mm.
pub const POUCH_MAX_MM: i32 = 300;

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

fn refusal(e: fold3::Error, verb: &str) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not {verb}: {e}"),
    }
}

/// Whether weapon `name` goes in a pouch: a roll, or any weapon row no
/// longer than [`POUCH_MAX_MM`] that is not worn.
pub fn fits_pouch(r: &ArenaRead<'_>, name: &str) -> fold3::Result<bool> {
    if name == crate::bandage::ROLL {
        return Ok(true);
    }
    Ok(r.weapons.get(&name.to_string())?.is_some_and(|w| {
        w.length_mm > 0 && w.length_mm <= POUCH_MAX_MM && !crate::rack::is_worn(&w)
    }))
}

/// Whether weapon `name` hangs at `spot`.
pub fn fits(r: &ArenaRead<'_>, name: &str, spot: u8) -> fold3::Result<bool> {
    // (slice 2: a quiver goes on the quiver's place and nowhere else)
    if name == crate::shot::QUIVER_ITEM || spot == QUIVER {
        return Ok(name == crate::shot::QUIVER_ITEM && spot == QUIVER);
    }
    // (slice 3: and a pack on the pack's place)
    if name == PACK_ITEM || spot == PACK {
        return Ok(name == PACK_ITEM && spot == PACK);
    }
    if r.bows.get(&name.to_string())?.is_some() {
        return Ok(false);
    }
    let Some(w) = r.weapons.get(&name.to_string())? else {
        return Ok(false);
    };
    if crate::rack::is_worn(&w) {
        return Ok(false);
    }
    Ok(match spot {
        HIP_R => w.plate().is_none() && w.length_mm <= HIP_MAX_MM,
        BACK => true,
        _ => false,
    })
}

/// The item hung at `body`'s `spot`, with this transaction's writes.
pub fn hung_at(tx: &ArenaWrite<'_>, body: BodyId, spot: u8) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    bodies::item_at(tx, &Place::Hung { body, spot })
}

/// Every item hung on `body`, by spot.
pub fn hung_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId, String)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items on it, not every item)
    for (id, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if let Place::Hung { body: b, spot } = item.at
            && b == body
        {
            out.push((spot, id, item.weapon));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// The first free spot weapon `name` hangs at (the right hip, then the
/// back), for Q when the stowed place is full.
pub(crate) fn spot_for(tx: &ArenaWrite<'_>, body: BodyId, name: &str) -> fold3::Result<Option<u8>> {
    let r = tx.read();
    for spot in [HIP_R, BACK] {
        if fits(&r, name, spot)? && hung_at(tx, body, spot)?.is_none() {
            return Ok(Some(spot));
        }
    }
    Ok(None)
}

/// The first thing hung on `body` (the right hip, then the back), for Q
/// when nothing is stowed.
pub(crate) fn next_hung(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    for spot in [HIP_R, BACK] {
        if let Some(found) = hung_at(tx, body, spot)? {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

/// [`hang`]'s write, in the caller's transaction: what `hand` holds goes
/// to `spot`. The hand busied is the caller's.
pub(crate) fn hang_in(tx: &mut ArenaWrite<'_>, body: BodyId, hand: u8, spot: u8) -> fold3::Result<u8> {
    let r = tx.read();
    let Some(item) = tx.holds.get(&(body, hand))? else {
        return refuse(format!("hand {hand} holds nothing"));
    };
    let Some(row) = tx.items.get(&item)? else {
        return refuse(format!("there is no item {item}"));
    };
    if matches!(row.at, Place::Worn { .. }) {
        return refuse(format!("the {} are worn, not hung", row.weapon));
    }
    if !fits(&r, &row.weapon, spot)? {
        return refuse(format!("the {} does not hang there", row.weapon));
    }
    if let Some((_, there)) = hung_at(tx, body, spot)? {
        return refuse(format!("the {} hangs there already", there.weapon));
    }
    let both = tx.holds.get(&(body, RIGHT - hand))? == Some(item);
    bodies::move_item(tx, item, Place::Hung { body, spot })?;
    Ok(if both { 2 } else { hand })
}

/// `body` hangs what its hand `hand` holds at `spot`.
///
/// Refused, with nothing written: not the player or the clone; no such
/// hand or spot; dead or unconscious; the hand holds nothing; the gloves;
/// it does not fit there (`does not hang there`); something hangs there;
/// not recovered from a strike; a stow or draw still being made.
pub fn hang(db: &Db<Arena>, body: BodyId, hand: u8, spot: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, spot)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        let busy = hang_in(tx, body, hand, spot)?;
        crate::rack::start_move(tx, body, busy, now_ms)
    })
    .map_err(|e| refusal(e, "hang"))
}

/// `body` takes what hangs at `spot` into its empty hand `hand`, held as a
/// draw holds it (two hands for a two-handed thing when both are free).
pub fn unhang(db: &Db<Arena>, body: BodyId, spot: u8, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, spot)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((item, row)) = hung_at(tx, body, spot)? else {
            return refuse("nothing hangs there".into());
        };
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse(format!("hand {hand} is full"));
        }
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        // (slice 2: a quiver has no weapon row: straight into the hand, as
        // a roll from the belt)
        if r.weapons.get(&row.weapon)?.is_none() {
            let (_, held) = crate::caps::read(&r, body)?;
            let cap = if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT };
            if held & (1 << cap) == 0 {
                return refuse(format!("hand {hand} will not close"));
            }
            bodies::move_item(tx, item, Place::Held { body, hand })?;
            // (slice 3: a pack comes off as slowly as it goes on)
            if row.weapon == PACK_ITEM {
                return crate::rack::start_move_ms(tx, body, hand, now_ms, WEAR_MS);
            }
            return crate::rack::start_move(tx, body, hand, now_ms);
        }
        let busy = crate::rack::draw_into(tx, body, hand, item, &row)?;
        crate::rack::start_move(tx, body, busy, now_ms)
    })
    .map_err(|e| refusal(e, "unhang"))
}

/// Inventory, slice 2: `body` puts on the quiver lying loose as body
/// `loose`, onto its quiver place, with its arrows in it. (Slice 3: or a
/// pack, onto its pack place, with what is in it, in [`WEAR_MS`].)
///
/// Refused, with nothing written: not the player or the clone; dead or
/// unconscious; no quiver lies as that body; the body wears a quiver
/// already; not recovered from a strike; a stow or draw still being made.
pub fn put_on(db: &Db<Arena>, body: BodyId, loose: BodyId, now_ms: u64) -> Result<(), String> {
    checks(body, LEFT, QUIVER)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((item, row)) = bodies::item_on_floor(tx, loose)? else {
            return refuse(format!("nothing lies as body {loose}"));
        };
        // (slice 3: or a pack, onto the pack's place, slower)
        let (spot, ms) = match row.weapon.as_str() {
            crate::shot::QUIVER_ITEM => (QUIVER, None),
            PACK_ITEM => (PACK, Some(WEAR_MS)),
            other => return refuse(format!("the {other} is not put on so")),
        };
        if hung_at(tx, body, spot)?.is_some() {
            return refuse(format!("a {} hangs there already", row.weapon));
        }
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        bodies::move_item(tx, item, Place::Hung { body, spot })?;
        bodies::remove_loose(tx, loose)?;
        match ms {
            Some(ms) => crate::rack::start_move_ms(tx, body, 2, now_ms, ms),
            None => crate::rack::start_move(tx, body, 2, now_ms),
        }
    })
    .map_err(|e| refusal(e, "put on"))
}

/// Inventory, slice 4: the pack `body` wears, as committed in `r`.
pub fn worn_pack(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<ItemId>> {
    Ok(hung_of(r, body)?.into_iter().find(|(spot, ..)| *spot == PACK).map(|(_, id, _)| id))
}

/// What is in pack item `pack`, by room, with this transaction's writes.
pub fn packed(tx: &ArenaWrite<'_>, pack: ItemId) -> fold3::Result<Vec<(u8, ItemId, ItemRow)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items in it, not every item)
    for (id, row) in crate::items::held_now(tx, crate::schema::Holder::Item(pack))? {
        if let Place::InPack { pack: p, n } = row.at
            && p == pack
        {
            out.push((n, id, row));
        }
    }
    out.sort_unstable_by_key(|(n, ..)| *n);
    Ok(out)
}

/// The room item `item` (of weapon `weapon`) takes: its voxels as stored,
/// else its model's, else [`SMALL_ROOM`].
pub fn room_of(r: &ArenaRead<'_>, item: ItemId, weapon: &str) -> fold3::Result<usize> {
    let stored = crate::items::voxels_of(r, item)?.len();
    if stored > 0 {
        return Ok(stored);
    }
    Ok(crate::items::model(weapon).map_or(0, |m| m.voxels.len()).max(SMALL_ROOM))
}

/// `body` puts what its hand `hand` holds into the pack it wears, a reach
/// of [`REACH_MS`].
///
/// Refused, with nothing written: not the player or the clone; dead or
/// unconscious; no pack worn; the hand holds nothing; the gloves; a pack;
/// no room left (`the pack is full`); not recovered; a move being made.
pub fn pack(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, PACK)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((worn, _)) = hung_at(tx, body, PACK)? else {
            return refuse("no pack is worn".into());
        };
        let Some(item) = tx.holds.get(&(body, hand))? else {
            return refuse(format!("hand {hand} holds nothing"));
        };
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if matches!(row.at, Place::Worn { .. }) {
            return refuse(format!("the {} are worn, not packed", row.weapon));
        }
        if row.weapon == PACK_ITEM {
            return refuse("a pack does not go in a pack".into());
        }
        let inside = packed(tx, worn)?;
        let mut used = 0;
        for (_, id, row) in &inside {
            used += room_of(&r, *id, &row.weapon)?;
        }
        if used + room_of(&r, item, &row.weapon)? > ROOM {
            return refuse("the pack is full".into());
        }
        let Some(n) = (0..=u8::MAX).find(|n| !inside.iter().any(|(m, ..)| m == n)) else {
            return refuse("the pack is full".into());
        };
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        let both = tx.holds.get(&(body, RIGHT - hand))? == Some(item);
        bodies::move_item(tx, item, Place::InPack { pack: worn, n })?;
        crate::rack::start_move_ms(tx, body, if both { 2 } else { hand }, now_ms, REACH_MS)
    })
    .map_err(|e| refusal(e, "pack"))
}

/// `body` takes the thing at room `n` of the pack it wears into its empty
/// hand `hand` (as a draw holds it), a reach of [`REACH_MS`].
pub fn unpack(db: &Db<Arena>, body: BodyId, n: u8, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, PACK)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((worn, _)) = hung_at(tx, body, PACK)? else {
            return refuse("no pack is worn".into());
        };
        let Some((item, row)) = bodies::item_at(tx, &Place::InPack { pack: worn, n })? else {
            return refuse("nothing is there in the pack".into());
        };
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse(format!("hand {hand} is full"));
        }
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        // (a roll or a quiver: straight into the hand, as from the belt)
        if r.weapons.get(&row.weapon)?.is_none() {
            let (_, held) = crate::caps::read(&r, body)?;
            let cap = if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT };
            if held & (1 << cap) == 0 {
                return refuse(format!("hand {hand} will not close"));
            }
            bodies::move_item(tx, item, Place::Held { body, hand })?;
            return crate::rack::start_move_ms(tx, body, hand, now_ms, REACH_MS);
        }
        let busy = crate::rack::draw_into(tx, body, hand, item, &row)?;
        crate::rack::start_move_ms(tx, body, busy, now_ms, REACH_MS)
    })
    .map_err(|e| refusal(e, "unpack"))
}

/// Where the packs lie (x, z mm): beside each rack's loose arrows.
fn pack_spots() -> Vec<(i32, i32)> {
    let mut out = Vec::new();
    for (x, z) in crate::shot::bundle_spots() {
        for k in 0..PACKS_EACH {
            out.push((x + x.signum() * -(700 + 450 * i32::from(k)), z));
        }
    }
    out
}

/// The packs laid by their racks, empty, a new loose body each: every one
/// with `all` (after `R`), else only those the arena does not have (the
/// server's start). Its own transaction, after the spawn's: the spawn and
/// `R` themselves lay no loose body (the tests' piece ids stay as they
/// were).
pub fn lay_packs(db: &Db<Arena>, all: bool) -> fold3::Result<()> {
    db.write(|tx| seed(tx, all))
}

fn seed(tx: &mut ArenaWrite<'_>, all: bool) -> fold3::Result<()> {
    for (i, (x, z)) in pack_spots().into_iter().enumerate() {
        let id = PACK_FIRST + i as ItemId;
        if let Some(row) = tx.items.get(&id)? {
            if !all {
                continue;
            }
            if let Place::Floor(b) = row.at
                && tx.read().pieces.get(&b)?.is_some()
            {
                bodies::remove_loose(tx, b)?;
            }
            for (_, inside, _) in packed(tx, id)? {
                tx.items.remove(&inside)?;
                crate::items::forget(tx, inside)?;
            }
        }
        let loose = bodies::new_body(tx)?;
        tx.pieces.upsert(
            loose,
            crate::schema::PieceRow {
                kind: crate::schema::Kind::Item,
                origin: bodies::PLAYER,
                born_ms: 0,
                item: PACK_ITEM.into(),
                frozen: Vec::new(),
                vel: [0; 6],
                at: crate::shot::lying([x, z], [0.0, 0.0, 1.0], 2000),
                rested: true,
            },
        )?;
        tx.items.upsert(id, ItemRow { weapon: PACK_ITEM.into(), home: -1, at: Place::Floor(loose) })?;
    }
    Ok(())
}

fn checks(body: BodyId, hand: u8, spot: u8) -> Result<(), String> {
    if !bodies::is_fighter(body) {
        return Err(format!("only a fighter hangs things, not body {body}"));
    }
    if hand != LEFT && hand != RIGHT {
        return Err(format!("there is no hand {hand}"));
    }
    if spot >= SPOTS {
        return Err(format!("there is no place {spot}"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::PLAYER;
    use crate::schema::memory;

    fn spawned() -> Db<Arena> {
        let db = memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn held(db: &Db<Arena>, hand: u8) -> Option<ItemId> {
        db.read(|r| r.holds.get(&(PLAYER, hand))).unwrap()
    }

    /// The sword hangs on the right hip, Q-style stow falls back to it
    /// once the stowed place is full, and it comes back into the hand.
    #[test]
    fn a_sword_hangs_and_comes_back() {
        let db = spawned();
        let sword = held(&db, RIGHT).expect("the player starts with a sword");
        hang(&db, PLAYER, RIGHT, HIP_R, 10_000).unwrap();
        assert_eq!(held(&db, RIGHT), None);
        assert!(hang(&db, PLAYER, RIGHT, HIP_R, 20_000).unwrap_err().contains("holds nothing"));
        unhang(&db, PLAYER, HIP_R, RIGHT, 20_000).unwrap();
        assert_eq!(held(&db, RIGHT), Some(sword));
        // the stowed place full, a stow goes to the hip
        crate::rack::stow(&db, PLAYER, RIGHT, 30_000).unwrap();
        crate::rack::draw(&db, PLAYER, RIGHT, 40_000).unwrap();
        assert_eq!(held(&db, RIGHT), Some(sword));
    }

    /// Slice 3: a lying pack put on, the sword packed and taken out again,
    /// and the pack refusing what does not fit.
    #[test]
    fn a_pack_is_worn_and_holds_a_sword() {
        let db = spawned();
        lay_packs(&db, false).unwrap();
        let sword = held(&db, RIGHT).expect("the player starts with a sword");
        assert!(pack(&db, PLAYER, RIGHT, 10_000).unwrap_err().contains("no pack"));
        let loose = db
            .read(|r| -> fold3::Result<BodyId> { match r.items.get(&PACK_FIRST)? {
                Some(ItemRow { at: Place::Floor(b), .. }) => Ok(b),
                other => panic!("the first pack lies: {other:?}"),
            } })
            .unwrap();
        put_on(&db, PLAYER, loose, 10_000).unwrap();
        pack(&db, PLAYER, RIGHT, 10_000 + WEAR_MS).unwrap();
        assert_eq!(held(&db, RIGHT), None);
        assert!(unpack(&db, PLAYER, 0, RIGHT, 10_000 + WEAR_MS + 100).unwrap_err().contains("still"), "a reach takes time");
        unpack(&db, PLAYER, 0, RIGHT, 20_000).unwrap();
        assert_eq!(held(&db, RIGHT), Some(sword));
        crate::bodies::each_item_in_one_place(&db);
    }
}
