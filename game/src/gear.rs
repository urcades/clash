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
//!
//! The carried slots (Ed, 2026-12-19: "a space for true freeform
//! inventory... without a pack... maybe 8 slots. adding a pack should
//! double or triple the space"): every fighter carries [`POCKETS`] things
//! of any kind in its own slots (`Place::Pocket`, [`pocket`], [`unpocket`],
//! a quick reach); a pack holds things by slot, not by size: the pack
//! [`PACK_ITEM`] 8 more, the rucksack [`RUCKSACK_ITEM`] 16 ([`pack_slots`]).
//! [`stash`] takes a thing lying straight into the first free slot (the
//! errand's parcel, [`PARCEL_ITEM`], laid in the Tower by [`lay_packs`]);
//! [`buy`] is the outfitter's naive sale of a pack; [`deliver`] hands the
//! parcel over (it goes back to where it lay, for the next errand).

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
/// The carried slots every fighter has, without a pack.
pub const POCKETS: u8 = 8;
/// The larger pack (16 slots; the pack has 8).
pub const RUCKSACK_ITEM: &str = "rucksack";
/// The errand's parcel (no weapon row), laid in the Tower.
pub const PARCEL_ITEM: &str = "parcel";
/// The parcel's item id (after the packs by the racks).
pub const PARCEL_ID: ItemId = PACK_FIRST + 1000;
/// Where the parcel lies, x z mm (the healer's, `talk.js` PARCEL).
pub const PARCEL_AT: [i32; 2] = [11_200, 160_800]; // (45 m further north since the Tower was widened, 2026-12-20)
/// (The old words, 2026-12-25) The dagger in the crew's bundle at the foot
/// of a ladder on the canal's bed (tools/tower-words.py): its item id, what
/// it is, and where it lies, x y z mm.
pub const STASH_ID: ItemId = PARCEL_ID + 1;
pub const STASH_ITEM: &str = "mithril-dagger";
pub const STASH_AT: [i32; 3] = [38_850, -3_500, 182_330];
/// The first id of a bought pack.
pub const BOUGHT_FIRST: ItemId = PACK_FIRST + 2000;
/// Whether weapon `name` is a pack (worn at [`PACK`], holds things).
pub fn is_pack(name: &str) -> bool {
    name == PACK_ITEM || name == RUCKSACK_ITEM
}
/// How many things pack `name` holds (0: not a pack).
pub fn pack_slots(name: &str) -> u8 {
    match name {
        PACK_ITEM => 8,
        RUCKSACK_ITEM => 16,
        _ => 0,
    }
}
/// A reach into the pack, in or out, ms.
pub const REACH_MS: u64 = 1500;
/// Putting a pack on, ms (as a large armour piece).
pub const WEAR_MS: u64 = 2000;
/// The packs' first item id (after the knives and javelins).
pub const PACK_FIRST: ItemId = 1 << 25;
/// The packs lying by each rack.
pub const PACKS_EACH: u8 = 2;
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
    if is_pack(name) || spot == PACK {
        return Ok(is_pack(name) && spot == PACK);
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
            if is_pack(&row.weapon) {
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
            PACK_ITEM | RUCKSACK_ITEM => (PACK, Some(WEAR_MS)),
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

/// `body` puts what its hand `hand` holds into the pack it wears, a reach
/// of [`REACH_MS`].
///
/// Refused, with nothing written: not the player or the clone; dead or
/// unconscious; no pack worn; the hand holds nothing; the gloves; a pack;
/// every slot taken (`the pack is full`); not recovered; a move being made.
pub fn pack(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, PACK)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((worn, pack_row)) = hung_at(tx, body, PACK)? else {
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
        if is_pack(&row.weapon) {
            return refuse("a pack does not go in a pack".into());
        }
        let Some(n) = free_in_pack(tx, worn, &pack_row.weapon)? else {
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

/// The first free slot of pack item `pack` (of weapon `weapon`), with this
/// transaction's writes.
fn free_in_pack(tx: &ArenaWrite<'_>, pack: ItemId, weapon: &str) -> fold3::Result<Option<u8>> {
    let inside = packed(tx, pack)?;
    Ok((0..pack_slots(weapon)).find(|n| !inside.iter().any(|(m, ..)| m == n)))
}

/// What `body` carries in its own slots, by slot, as committed in `r`.
pub fn pockets_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId, String)>> {
    let mut out = Vec::new();
    for (id, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if let Place::Pocket { body: b, n } = item.at
            && b == body
        {
            out.push((n, id, item.weapon));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// `body`'s first free carried slot, with this transaction's writes.
fn free_pocket(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<u8>> {
    let mut taken = [false; POCKETS as usize];
    for (_, row) in crate::items::held_now(tx, crate::schema::Holder::Body(body))? {
        if let Place::Pocket { body: b, n } = row.at
            && b == body
            && let Some(t) = taken.get_mut(usize::from(n))
        {
            *t = true;
        }
    }
    Ok((0..POCKETS).find(|n| !taken[usize::from(*n)]))
}

/// Where a thing `body` stashes goes: its first free slot, else its worn
/// pack's, else none.
fn stash_place(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(Place, bool)>> {
    if let Some(n) = free_pocket(tx, body)? {
        return Ok(Some((Place::Pocket { body, n }, false)));
    }
    if let Some((worn, row)) = hung_at(tx, body, PACK)?
        && let Some(n) = free_in_pack(tx, worn, &row.weapon)?
    {
        return Ok(Some((Place::InPack { pack: worn, n }, true)));
    }
    Ok(None)
}

/// (Loot: Ed 2026-12-19, severed parts and whole organs taken up, "an
/// intact head is maybe needed to complete the quest") Where a carried
/// part's piece waits, mm below the world: it keeps its voxels, wounds and
/// the body it was cut from (`pieces.origin`), drawn nowhere.
pub const PARKED_Y: i32 = -1_000_000;
/// Where a part just set down by a body with no stance waits for its
/// place ([`place_unparked`]).
pub const UNPARKED_Y: i32 = PARKED_Y + 1;
/// The fewest voxels a severed piece has to be carried (fewer: a gib).
pub const REMAINS_MIN_VOXELS: usize = 40;
/// The first id of a carried part's item (its `home` names the piece:
/// [`remains_piece`]).
pub const REMAINS_FIRST: ItemId = PACK_FIRST + 3000;

/// Whether loose body row `p` is a severed part someone carries.
pub fn is_parked(p: &crate::schema::PieceRow) -> bool {
    p.kind == crate::schema::Kind::Piece && p.at[1] == PARKED_Y
}

/// The piece a carried part's item row stands for (its `home`, as `-2 -
/// piece`), or none: no other item's home is below -1.
pub fn remains_piece(row: &ItemRow) -> Option<BodyId> {
    (row.home < -1).then(|| BodyId::try_from(-2_i64 - i64::from(row.home)).ok()).flatten()
}

/// What severed piece `piece` is called by the parts it holds most of:
/// a head, the torso, a left arm, a right hand...
pub fn remains_name(r: &ArenaRead<'_>, piece: BodyId) -> fold3::Result<String> {
    use crate::schema::VoxelKey;
    use crate::schema::Tissue;
    let mut n = [0usize; crate::plan::PART_IDS];
    // (Ed 2026-12-21, "some gibs/organs ... don't show up explicitly in
    // inventory": a piece that is mostly one organ, or bone, is called that,
    // not the part it was cut from)
    let mut organs: Vec<(&'static str, usize)> = Vec::new();
    let (mut all, mut bone, mut skin) = (0usize, 0usize, 0usize);
    let lo = VoxelKey { body: piece, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
    let hi = VoxelKey { body: piece, part: crate::schema::PartIx::MAX, x: i16::MAX, y: i16::MAX, z: i16::MAX };
    for row in r.voxels.range(lo..=hi) {
        let (k, v) = row?;
        if let Some(c) = n.get_mut(k.part as usize) {
            *c += 1;
        }
        all += 1;
        let organ = match v.tissue {
            Tissue::Brain => "brain",
            Tissue::Heart => "heart",
            Tissue::Lung => "lung",
            Tissue::Gut | Tissue::Intestine => "guts",
            Tissue::Stomach => "stomach",
            Tissue::Liver => "liver",
            Tissue::Spleen => "spleen",
            Tissue::Bone => {
                bone += 1;
                continue;
            }
            Tissue::Skin => {
                skin += 1;
                continue;
            }
            _ => continue,
        };
        match organs.iter_mut().find(|(o, _)| *o == organ) {
            Some((_, c)) => *c += 1,
            None => organs.push((organ, 1)),
        }
    }
    // (a creature's piece is called by the part it holds most of)
    if let Some((part, _)) = n.iter().enumerate().skip(crate::plan::MAN_PARTS).filter(|(_, c)| **c > 0).max_by_key(|(_, c)| **c) {
        return Ok(crate::anatomy::name_of(part as crate::schema::PartIx).into());
    }
    // (a part still in its skin, a head, an arm, keeps the part's name)
    let in_organs: usize = organs.iter().map(|(_, c)| c).sum();
    let bare = 10 * skin < all;
    if all > 0 && bare && 2 * in_organs >= all {
        organs.sort_by(|a, b| b.1.cmp(&a.1));
        return Ok(organs[0].0.into());
    }
    if all > 0 && bare && 2 * bone >= all {
        return Ok("bone".into());
    }
    let has = |p: usize| n[p] > 0;
    let side = |l: usize, rr: usize| if n[l] >= n[rr] { "left" } else { "right" };
    Ok(if has(0) {
        "head".into()
    } else if has(2) || has(3) {
        "torso".into()
    } else if has(12) || has(14) {
        format!("{}-leg", side(12, 14))
    } else if has(13) || has(15) {
        format!("{}-foot", side(13, 15))
    } else if has(4) || has(8) {
        format!("{}-arm", side(4, 8))
    } else if has(5) || has(9) {
        format!("{}-forearm", side(5, 9))
    } else if has(6) || has(10) {
        format!("{}-hand", side(6, 10))
    } else if has(7) || has(11) {
        "fingers".into()
    } else if has(1) {
        "neck".into()
    } else {
        "remains".into()
    })
}

/// Severed piece `piece` taken up into place `to`: an item named for it
/// (its home naming the piece), the piece parked out of the world.
fn park(tx: &mut ArenaWrite<'_>, piece: BodyId, to: Place) -> fold3::Result<()> {
    // (a crumb stays gore: only a part of some size is carried)
    let lo = crate::schema::VoxelKey { body: piece, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
    let hi = crate::schema::VoxelKey { body: piece, part: crate::schema::PartIx::MAX, x: i16::MAX, y: i16::MAX, z: i16::MAX };
    if tx.read().voxels.range(lo..=hi).take(REMAINS_MIN_VOXELS).count() < REMAINS_MIN_VOXELS {
        return refuse("that is too small to carry".into());
    }
    let name = remains_name(&tx.read(), piece)?;
    let mut id = REMAINS_FIRST;
    while tx.items.get(&id)?.is_some() {
        id += 1;
    }
    if id >= crate::outfits::FIRST {
        return refuse("you cannot carry more remains".into());
    }
    let Some(row) = tx.pieces.get(&piece)? else {
        return refuse(format!("nothing lies as body {piece}"));
    };
    let home = i32::try_from(-2_i64 - i64::from(piece)).unwrap_or(i32::MIN);
    tx.items.upsert(id, ItemRow { weapon: name, home, at: to })?;
    let [_, _, _, qx, qy, qz, qw] = row.at;
    tx.pieces.upsert(piece, crate::schema::PieceRow { at: [0, PARKED_Y, 0, qx, qy, qz, qw], vel: [0; 6], rested: true, ..row })
}

/// When item `item` is a carried part: it goes, and its piece is set back
/// in the world at `by`'s feet (its stance), falling; the piece's id.
pub(crate) fn unpark(tx: &mut ArenaWrite<'_>, item: ItemId, by: BodyId) -> fold3::Result<Option<BodyId>> {
    let Some(row) = tx.items.get(&item)? else { return Ok(None) };
    let Some(piece) = remains_piece(&row) else { return Ok(None) };
    for hand in [LEFT, RIGHT] {
        if tx.holds.get(&(by, hand))? == Some(item) {
            tx.holds.remove(&(by, hand))?;
        }
    }
    tx.items.remove(&item)?;
    let Some(p) = tx.pieces.get(&piece)? else { return Ok(None) };
    // (no stance kept, as the player's: set down at UNPARKED_Y, for the
    // line's handler to move to where the body was seen: [`place_unparked`])
    let at = match tx.read().stance.get(&by)? {
        Some(s) => [s.pos_mm[0] + 300, s.pos_mm[1] + 700, s.pos_mm[2], p.at[3], p.at[4], p.at[5], p.at[6]],
        None => [0, UNPARKED_Y, 0, p.at[3], p.at[4], p.at[5], p.at[6]],
    };
    tx.pieces.upsert(piece, crate::schema::PieceRow { at, vel: [0; 6], rested: false, ..p })?;
    Ok(Some(piece))
}

/// Every part set down at [`UNPARKED_Y`] moved to `feet` (mm: where the
/// body that set it down was last seen), falling from a little above.
pub fn place_unparked(db: &Db<Arena>, feet: [i32; 3]) -> fold3::Result<()> {
    let waiting: Vec<BodyId> = db.read(|r| {
        let mut out = Vec::new();
        for row in r.pieces.iter() {
            let (id, p) = row?;
            if p.kind == crate::schema::Kind::Piece && p.at[1] == UNPARKED_Y {
                out.push(id);
            }
        }
        Ok(out)
    })?;
    if waiting.is_empty() {
        return Ok(());
    }
    db.write(|tx| {
        for (i, id) in waiting.iter().enumerate() {
            let Some(p) = tx.pieces.get(id)? else { continue };
            let at = [feet[0] + 300 + 250 * i as i32, feet[1] + 700, feet[2], p.at[3], p.at[4], p.at[5], p.at[6]];
            tx.pieces.upsert(*id, crate::schema::PieceRow { at, ..p })?;
        }
        Ok(())
    })
}

/// (Loot) The belt slot a thing of weapon `weapon` taken up goes to on
/// `body`, if it has a home there and one is free: a roll in the pouches
/// (`bandage::SLOTS`), a hand grenade in its loops (`grenade::FIRST..`), a
/// magazine in the chest rig (`gun::RIG_FIRST..`).
fn belt_slot_for(r: &ArenaRead<'_>, body: BodyId, weapon: &str) -> fold3::Result<Option<u8>> {
    // (Ed 2026-12-21: a roll or a grenade picked up joins the stock worn
    // on the body, the belt's and then the back's loops or the chest's
    // bandoliers, up to `bandage::MOST` and `grenade::MOST`; past that it
    // is carried)
    let range: Vec<u8> = if weapon == crate::bandage::ROLL {
        crate::bandage::roll_slots().collect()
    } else if weapon == crate::grenade::FRAG {
        crate::grenade::worn_slots().collect()
    } else if crate::gun::is_mag(weapon) {
        (crate::gun::RIG_FIRST..crate::gun::RIG_FIRST + crate::gun::RIG).collect()
    } else {
        return Ok(None);
    };
    let used: Vec<u8> = crate::bandage::pouches_of(r, body)?.into_iter().map(|(s, _)| s).collect();
    Ok(range.into_iter().find(|s| !used.contains(s)))
}

/// `body` puts what its hand `hand` holds in its first free carried slot.
///
/// Refused, with nothing written: not the player or the clone; dead or
/// unconscious; the hand holds nothing; the gloves or worn armour; a pack
/// (worn, not carried); every slot taken (`your slots are full`); not
/// recovered; a move being made.
pub fn pocket(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, HIP_R)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some(item) = tx.holds.get(&(body, hand))? else {
            return refuse(format!("hand {hand} holds nothing"));
        };
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if matches!(row.at, Place::Worn { .. }) {
            return refuse(format!("the {} are worn, not carried", row.weapon));
        }
        if is_pack(&row.weapon) {
            return refuse("a pack is worn, not carried".into());
        }
        let Some(n) = free_pocket(tx, body)? else {
            return refuse("your slots are full".into());
        };
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        let both = tx.holds.get(&(body, RIGHT - hand))? == Some(item);
        bodies::move_item(tx, item, Place::Pocket { body, n })?;
        crate::rack::start_move(tx, body, if both { 2 } else { hand }, now_ms)
    })
    .map_err(|e| refusal(e, "carry"))
}

/// `body` takes the thing in its carried slot `n` into its empty hand
/// `hand` (as a draw holds it).
pub fn unpocket(db: &Db<Arena>, body: BodyId, n: u8, hand: u8, now_ms: u64) -> Result<(), String> {
    checks(body, hand, HIP_R)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some((item, row)) = bodies::item_at(tx, &Place::Pocket { body, n })? else {
            return refuse("nothing is in that slot".into());
        };
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse(format!("hand {hand} is full"));
        }
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        if r.weapons.get(&row.weapon)?.is_none() {
            let (_, held) = crate::caps::read(&r, body)?;
            let cap = if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT };
            if held & (1 << cap) == 0 {
                return refuse(format!("hand {hand} will not close"));
            }
            bodies::move_item(tx, item, Place::Held { body, hand })?;
            return crate::rack::start_move(tx, body, hand, now_ms);
        }
        let busy = crate::rack::draw_into(tx, body, hand, item, &row)?;
        crate::rack::start_move(tx, body, busy, now_ms)
    })
    .map_err(|e| refusal(e, "take out"))
}

/// `body` takes the thing lying as body `loose` straight into its first
/// free carried slot, else its pack (a reach of [`REACH_MS`] there): no
/// hand needed. A pack or a quiver lying is put on instead ([`put_on`]).
pub fn stash(db: &Db<Arena>, body: BodyId, loose: BodyId, now_ms: u64) -> Result<(), String> {
    checks(body, LEFT, HIP_R)?;
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        // (loot: a part cut off a body, taken up as remains)
        if tx.read().pieces.get(&loose)?.is_some_and(|p| p.kind == crate::schema::Kind::Piece) {
            let Some((to, in_pack)) = stash_place(tx, body)? else {
                return refuse("your slots are full".into());
            };
            crate::rack::recovered(&r, body, now_ms)?;
            crate::rack::still_moving(&r, body, now_ms)?;
            park(tx, loose, to)?;
            return crate::rack::start_move_ms(tx, body, 2, now_ms, if in_pack { REACH_MS } else { 300 });
        }
        let Some((item, row)) = bodies::item_on_floor(tx, loose)? else {
            return refuse(format!("nothing lies as body {loose}"));
        };
        if is_pack(&row.weapon) || row.weapon == crate::shot::QUIVER_ITEM {
            return refuse(format!("the {} is put on, not carried", row.weapon));
        }
        if row.weapon == crate::items::DEBRIS {
            return refuse(format!("body {loose} is debris"));
        }
        // (a grenade with its pin out is not taken up: it is about to go)
        if r.loosed.get(&item)?.is_some() {
            return refuse(format!("the {} is live", row.weapon));
        }
        // (loot: Ed 2026-12-19, "I can finally pick up anything that happens
        // to rest on the ground": a thing goes where it belongs first, a
        // roll to a belt pouch, a grenade to the grenade loops, a magazine
        // to the chest rig; else the first free slot, else the pack)
        let to = match belt_slot_for(&r, body, &row.weapon)? {
            Some(slot) => Some((Place::Belt { body, slot }, false)),
            None => stash_place(tx, body)?,
        };
        let Some((to, in_pack)) = to else {
            return refuse("your slots are full".into());
        };
        crate::rack::recovered(&r, body, now_ms)?;
        crate::rack::still_moving(&r, body, now_ms)?;
        bodies::move_item(tx, item, to)?;
        bodies::remove_loose(tx, loose)?;
        crate::rack::start_move_ms(tx, body, 2, now_ms, if in_pack { REACH_MS } else { 300 })
    })
    .map_err(|e| refusal(e, "pick up"))
}

/// The outfitter's sale (naive: no money): a new pack of kind `weapon`
/// ([`PACK_ITEM`] or [`RUCKSACK_ITEM`]) put on `body` if it wears none,
/// else laid at its feet. Only in the Tower, where the outfitter is.
pub fn buy(db: &Db<Arena>, body: BodyId, weapon: &str, feet_mm: [i32; 3]) -> Result<(), String> {
    checks(body, LEFT, HIP_R)?;
    if !is_pack(weapon) {
        return Err(format!("the outfitter sells packs, not a {weapon}"));
    }
    if !crate::place::is_tower() {
        return Err("there is no outfitter here".into());
    }
    db.write(|tx| {
        let mut id = BOUGHT_FIRST;
        while tx.items.get(&id)?.is_some() {
            id += 1;
        }
        if id >= crate::outfits::FIRST {
            return refuse("the outfitter is sold out".into());
        }
        if hung_at(tx, body, PACK)?.is_none() {
            tx.items.upsert(id, ItemRow { weapon: weapon.into(), home: -1, at: Place::Hung { body, spot: PACK } })?;
            return Ok(());
        }
        lay_loose(tx, id, weapon, [feet_mm[0] + 400, feet_mm[2]], feet_mm[1] + 1500)
    })
    .map_err(|e| refusal(e, "buy"))
}

/// `body` hands over the parcel it carries (in a slot, its pack or a
/// hand): it goes back to where it lay, for the next errand.
pub fn deliver(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    checks(body, LEFT, HIP_R)?;
    db.write(|tx| {
        let Some(row) = tx.items.get(&PARCEL_ID)? else {
            return refuse("there is no parcel".into());
        };
        let carried = match row.at {
            Place::Pocket { body: b, .. } | Place::Held { body: b, .. } => b == body,
            Place::InPack { pack, .. } => hung_at(tx, body, PACK)?.is_some_and(|(worn, _)| worn == pack),
            _ => false,
        };
        if !carried {
            return refuse("you carry no parcel".into());
        }
        for hand in [LEFT, RIGHT] {
            if tx.holds.get(&(body, hand))? == Some(PARCEL_ID) {
                tx.holds.remove(&(body, hand))?;
            }
        }
        lay_loose(tx, PARCEL_ID, PARCEL_ITEM, PARCEL_AT, 2000)
    })
    .map_err(|e| refusal(e, "hand over"))
}

/// Item `id` (weapon `weapon`) laid loose at `at` (x z mm), fallen from
/// `from_y`, as a new loose body.
fn lay_loose(tx: &mut ArenaWrite<'_>, id: ItemId, weapon: &str, at: [i32; 2], from_y: i32) -> fold3::Result<()> {
    let loose = bodies::new_body(tx)?;
    tx.pieces.upsert(
        loose,
        crate::schema::PieceRow {
            kind: crate::schema::Kind::Item,
            origin: bodies::PLAYER,
            born_ms: 0,
            item: weapon.into(),
            frozen: Vec::new(),
            vel: [0; 6],
            at: crate::shot::lying(at, [0.0, 0.0, 1.0], from_y),
            rested: true,
        },
    )?;
    tx.items.upsert(id, ItemRow { weapon: weapon.into(), home: -1, at: Place::Floor(loose) })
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
    db.write(|tx| seed(tx, all))?;
    if crate::place::is_tower()
        && let Err(e) = lay_stash(db, all)
    {
        eprintln!("the crew's bundle is empty: {e}");
    }
    Ok(())
}

/// The crew's dagger back in its bundle (`all`, after `R`), or there if it
/// is nowhere; its metal's rows with it.
fn lay_stash(db: &Db<Arena>, all: bool) -> Result<(), String> {
    db.write(|tx| {
        if let Some(row) = tx.items.get(&STASH_ID)? {
            if !all {
                return Ok(());
            }
            if let Place::Floor(b) = row.at
                && tx.read().pieces.get(&b)?.is_some()
            {
                bodies::remove_loose(tx, b)?;
            }
        }
        lay_loose(tx, STASH_ID, STASH_ITEM, [STASH_AT[0], STASH_AT[2]], STASH_AT[1])
    })
    .map_err(|e| e.to_string())?;
    crate::lab::seed_one(db, STASH_ITEM)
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
        lay_loose(tx, id, PACK_ITEM, [x, z], 2000)?;
    }
    // (the carried slots: the errand's parcel at the healer's, in the Tower,
    // if it is nowhere)
    if crate::place::is_tower() && (all || tx.items.get(&PARCEL_ID)?.is_none()) {
        if let Some(ItemRow { at: Place::Floor(b), .. }) = tx.items.get(&PARCEL_ID)?
            && tx.read().pieces.get(&b)?.is_some()
        {
            bodies::remove_loose(tx, b)?;
        }
        if all || tx.items.get(&PARCEL_ID)?.is_none() {
            lay_loose(tx, PARCEL_ID, PARCEL_ITEM, PARCEL_AT, 2000)?;
        }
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

    /// The carried slots: the sword carried in slot 0 and taken out again;
    /// a lying pack is put on, not carried.
    #[test]
    fn a_sword_is_carried_in_a_slot() {
        let db = spawned();
        lay_packs(&db, false).unwrap();
        let sword = held(&db, RIGHT).expect("the player starts with a sword");
        pocket(&db, PLAYER, RIGHT, 10_000).unwrap();
        assert_eq!(held(&db, RIGHT), None);
        assert_eq!(db.read(|r| pockets_of(r, PLAYER)).unwrap(), vec![(0, sword, "broadsword".to_string())]);
        unpocket(&db, PLAYER, 0, RIGHT, 20_000).unwrap();
        assert_eq!(held(&db, RIGHT), Some(sword));
        let loose = db
            .read(|r| -> fold3::Result<BodyId> { match r.items.get(&PACK_FIRST)? {
                Some(ItemRow { at: Place::Floor(b), .. }) => Ok(b),
                other => panic!("the first pack lies: {other:?}"),
            } })
            .unwrap();
        assert!(stash(&db, PLAYER, loose, 30_000).unwrap_err().contains("put on"));
        crate::bodies::each_item_in_one_place(&db);
    }

    /// Loot: a roll put down is taken up again straight to a free belt
    /// pouch, not a carried slot.
    #[test]
    fn a_roll_lying_goes_back_to_the_belt() {
        let db = spawned();
        db.write(|tx| crate::bandage::stock(tx, PLAYER, 1)).unwrap();
        crate::rack::put(&db, PLAYER, RIGHT, crate::rack::PutTo::Feet, 5_000).unwrap();
        crate::strap::unbelt(&db, PLAYER, 0, RIGHT, 10_000).unwrap();
        crate::rack::put(&db, PLAYER, RIGHT, crate::rack::PutTo::Feet, 20_000).unwrap();
        let loose = db
            .read(|r| -> fold3::Result<Option<BodyId>> {
                for row in r.items.iter() {
                    let (_, item) = row?;
                    if item.weapon == crate::bandage::ROLL && let Place::Floor(b) = item.at {
                        return Ok(Some(b));
                    }
                }
                Ok(None)
            })
            .unwrap()
            .expect("the roll lies");
        stash(&db, PLAYER, loose, 30_000).unwrap();
        assert!(db.read(|r| pockets_of(r, PLAYER)).unwrap().is_empty(), "not in a slot");
        assert_eq!(db.read(|r| crate::bandage::pouches_of(r, PLAYER)).unwrap().len(), 1, "back on the belt");
        crate::bodies::each_item_in_one_place(&db);
    }

    /// Loot (Ed 2026-12-21): grenades and rolls taken up are worn, the
    /// belt's then the bandolier's and the waist's, up to 16 each; past
    /// that they are carried.
    #[test]
    fn grenades_and_rolls_taken_up_are_worn_up_to_sixteen() {
        let db = spawned();
        db.write(|tx| crate::bandage::stock(tx, PLAYER, 0)).unwrap();
        let first: ItemId = crate::grenade::ITEMS_FIRST + 5000;
        db.write(|tx| {
            for k in 0..36u32 {
                let weapon = if k % 2 == 0 { crate::grenade::FRAG } else { crate::bandage::ROLL };
                lay_loose(tx, first + k, weapon, [0, 0], 0)?;
            }
            Ok(())
        })
        .unwrap();
        for k in 0..36u32 {
            let loose = match db.read(|r| r.items.get(&(first + k))).unwrap().unwrap().at {
                Place::Floor(b) => b,
                at => panic!("item {k} at {at:?}"),
            };
            stash(&db, PLAYER, loose, 10_000 + 2_000 * u64::from(k)).unwrap();
        }
        let worn = db.read(|r| crate::grenade::worn(r, PLAYER)).unwrap();
        assert_eq!(worn.len(), usize::from(crate::grenade::MOST), "{worn:?}");
        assert!(worn.iter().all(|(s, _)| crate::grenade::slot_at(*s).is_some()));
        let rolls = db.read(|r| crate::bandage::belt_of(r, PLAYER)).unwrap();
        assert_eq!(rolls.len(), usize::from(crate::bandage::MOST), "{rolls:?}");
        assert!(rolls.iter().all(|(s, _)| crate::bandage::slot_at(*s).is_some()));
        assert_eq!(db.read(|r| pockets_of(r, PLAYER)).unwrap().len(), 4, "the rest carried");
    }

    /// Loot: a severed head is carried as "head" (its piece parked, kept),
    /// and set down again as the same piece.
    #[test]
    fn a_severed_head_is_carried_and_set_down() {
        use crate::schema::{Kind, PieceRow, VoxelKey};
        let db = spawned();
        let piece = db
            .write(|tx| -> fold3::Result<BodyId> {
                let id = bodies::new_body(tx)?;
                let lo = VoxelKey { body: crate::bodies::CLONE, part: 0, x: i16::MIN, y: i16::MIN, z: i16::MIN };
                let hi = VoxelKey { body: crate::bodies::CLONE, part: 0, x: i16::MAX, y: i16::MAX, z: i16::MAX };
                let head: Vec<_> = tx.read().voxels.range(lo..=hi).collect::<fold3::Result<_>>()?;
                assert!(head.len() > REMAINS_MIN_VOXELS, "a head of {} voxels", head.len());
                for (k, v) in head {
                    tx.voxels.upsert(VoxelKey { body: id, ..k }, v)?;
                }
                tx.pieces.upsert(id, PieceRow { kind: Kind::Piece, origin: crate::bodies::CLONE, born_ms: 0, item: String::new(), frozen: Vec::new(), vel: [0; 6], at: [1000, 100, 1000, 0, 0, 0, 10000], rested: true })?;
                Ok(id)
            })
            .unwrap();
        crate::rack::put(&db, PLAYER, RIGHT, crate::rack::PutTo::Feet, 5_000).unwrap();
        stash(&db, PLAYER, piece, 10_000).unwrap();
        let carried = db.read(|r| pockets_of(r, PLAYER)).unwrap();
        assert_eq!(carried.iter().map(|(_, _, w)| w.as_str()).collect::<Vec<_>>(), vec!["head"]);
        assert!(db.read(|r| r.pieces.get(&piece)).unwrap().is_some_and(|p| is_parked(&p) && p.origin == crate::bodies::CLONE), "kept, parked, still the clone's");
        unpocket(&db, PLAYER, carried[0].0, RIGHT, 20_000).unwrap();
        crate::rack::put(&db, PLAYER, RIGHT, crate::rack::PutTo::Feet, 30_000).unwrap();
        assert!(db.read(|r| r.items.get(&carried[0].1)).unwrap().is_none(), "the item goes");
        assert!(db.read(|r| r.pieces.get(&piece)).unwrap().is_some_and(|p| !is_parked(&p)), "the head lies again");
    }
}
