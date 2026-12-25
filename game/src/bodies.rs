//! Spawning voxel bodies into the database, and exporting one as a
//! `paper-doll/v3` document.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use fold3::schema::Db;
use paperdoll::{Body, Element, Endpoint, Json, Side, Vessel};

use crate::anatomy::{self, PARTS};
use crate::schema::RACK_PLACES;
use crate::schema::{
    Arena, ArenaWrite, BodyId, BodyRow, Contact, ElementRow, FIRST_PIECE, ItemId, ItemRow, Kind,
    PartIx, PieceRow, Place, Stance, Tissue, VoxelKey, VoxelRow, VoxelState, Weapon, is_loose,
};
use crate::pose::Pose;
use crate::{caps, paint, strike, voxels, wounds};

pub const PLAYER: BodyId = 1;
pub const CLONE: BodyId = 2;

/// (Deathmatch, slice 2) The most fighters an arena holds: body 1 (the
/// page's own body), 2 (the duel's clone) and the extra fighters 3 up to
/// this, which a `fighter` line spawns ([`add_fighter`]). Pieces, items and
/// corpses are `FIRST_PIECE` and up.
pub const MAX_FIGHTERS: BodyId = 16;

/// Every fighter id, 1 to [`MAX_FIGHTERS`] (whether it stands now or not).
pub const FIGHTERS: std::ops::RangeInclusive<BodyId> = PLAYER..=MAX_FIGHTERS;

/// Whether `body` is a fighter's id: one a page moves, swings and dresses.
pub fn is_fighter(body: BodyId) -> bool {
    FIGHTERS.contains(&body)
}

/// The fighters standing in the arena now (each id of [`FIGHTERS`] with a
/// `bodies` row), in id order: the duel's two, and any extra ones.
pub fn fighters(r: &crate::schema::ArenaRead<'_>) -> fold3::Result<Vec<BodyId>> {
    let mut out = Vec::new();
    for body in FIGHTERS {
        if r.bodies.contains(&body)? {
            out.push(body);
        }
    }
    Ok(out)
}

/// The hands of `holds` keys.
pub const LEFT: u8 = 0;
pub const RIGHT: u8 = 1;

/// What the two bodies hold at spawn: a broadsword (items 1 and 2) in
/// each right hand, and the clone the round shield (item 8) in its left.
pub const SPAWN_HOLDS: [((BodyId, u8), ItemId); 3] = [
    ((PLAYER, RIGHT), 1),
    ((CLONE, RIGHT), 2),
    ((CLONE, LEFT), 8),
];

/// Every item at spawn, and after a reset: (id, weapon, home rack place or
/// −1, where it is). The player's broadsword lives on rack place 0 and the
/// clone's round shield on place 6, both empty at spawn; the clone's sword
/// has no home. The buckler (stage 3D-3b) lies on place 8. The clone's
/// rack (stage 3E-5), places 9..18, holds a copy of each of the player's
/// rack's nine items (ids 11..20, after every earlier one, so none moves),
/// place 9 + p the copy of place p's, every one hanging at spawn. The
/// second row (the nine second-row weapons): the player's on places
/// 18..27 (items 20..28), the clone's on 27..36 (items 29..37), place
/// 27 + p a copy of place 18 + p's, all hanging at spawn. The third row
/// (weapons, batch 2: the épée, the ice pick, the pickaxe, the glaive and
/// the colossal sword): the player's on places 48..53 (items 38..42), the
/// clone's on 53..58 (items 43..47), after the torches' and pots' places,
/// so no place moves.
pub const SPAWN_ITEMS: [(ItemId, &str, i32, Place); 47] = [
    (
        1,
        "broadsword",
        0,
        Place::Held {
            body: PLAYER,
            hand: RIGHT,
        },
    ),
    (
        2,
        "broadsword",
        -1,
        Place::Held {
            body: CLONE,
            hand: RIGHT,
        },
    ),
    (3, "mace", 1, Place::Rack(1)),
    (4, "morning-star", 2, Place::Rack(2)),
    (5, "spear", 3, Place::Rack(3)),
    (6, "dagger", 4, Place::Rack(4)),
    (7, "gloves", 5, Place::Rack(5)),
    (
        8,
        "round-shield",
        6,
        Place::Held {
            body: CLONE,
            hand: LEFT,
        },
    ),
    (9, "kite-shield", 7, Place::Rack(7)),
    (10, "buckler", 8, Place::Rack(8)),
    (11, "broadsword", 9, Place::Rack(9)),
    (12, "mace", 10, Place::Rack(10)),
    (13, "morning-star", 11, Place::Rack(11)),
    (14, "spear", 12, Place::Rack(12)),
    (15, "dagger", 13, Place::Rack(13)),
    (16, "gloves", 14, Place::Rack(14)),
    (17, "round-shield", 15, Place::Rack(15)),
    (18, "kite-shield", 16, Place::Rack(16)),
    (19, "buckler", 17, Place::Rack(17)),
    (20, "scimitar", 18, Place::Rack(18)),
    (21, "falchion", 19, Place::Rack(19)),
    (22, "machete", 20, Place::Rack(20)),
    (23, "katana", 21, Place::Rack(21)),
    (24, "rapier", 22, Place::Rack(22)),
    (25, "zweihander", 23, Place::Rack(23)),
    (26, "executioners-sword", 24, Place::Rack(24)),
    (27, "sledgehammer", 25, Place::Rack(25)),
    (28, "axe", 26, Place::Rack(26)),
    (29, "scimitar", 27, Place::Rack(27)),
    (30, "falchion", 28, Place::Rack(28)),
    (31, "machete", 29, Place::Rack(29)),
    (32, "katana", 30, Place::Rack(30)),
    (33, "rapier", 31, Place::Rack(31)),
    (34, "zweihander", 32, Place::Rack(32)),
    (35, "executioners-sword", 33, Place::Rack(33)),
    (36, "sledgehammer", 34, Place::Rack(34)),
    (37, "axe", 35, Place::Rack(35)),
    (38, "epee", 48, Place::Rack(48)),
    (39, "ice-pick", 49, Place::Rack(49)),
    (40, "pickaxe", 50, Place::Rack(50)),
    (41, "glaive", 51, Place::Rack(51)),
    (42, "colossal-sword", 52, Place::Rack(52)),
    (43, "epee", 53, Place::Rack(53)),
    (44, "ice-pick", 54, Place::Rack(54)),
    (45, "pickaxe", 55, Place::Rack(55)),
    (46, "glaive", 56, Place::Rack(56)),
    (47, "colossal-sword", 57, Place::Rack(57)),
];

/// [`SPAWN_ITEMS`] as this place has them: (the gun range, its racks
/// stocked with guns) in the range, only the held ones; the racks' places
/// are `gun::seed`'s there.
pub fn spawn_items() -> impl Iterator<Item = (ItemId, &'static str, i32, Place)> {
    let range = crate::place::is_range();
    SPAWN_ITEMS.into_iter().filter(move |(_, _, _, at)| !(range && matches!(at, Place::Rack(_))))
}

/// The clone's round shield (item 8) put home on rack place 6 and the
/// clone's left hand emptied, in one transaction (what `put 2 0 home`
/// does): the clone the tests and the recorded lines struck before
/// shields, its sword alone.
pub fn put_back_clone_shield(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| move_item(tx, 8, Place::Rack(6)))
}

/// Make `holds` exactly `SPAWN_HOLDS` and `items` exactly `SPAWN_ITEMS`:
/// rows not in them removed, their rows written (over what is there, never
/// removed and written again; a row already right is not written).
/// The voxels of the items `gone`, their rows removed by the caller, go too.
fn seed_holds(tx: &mut ArenaWrite<'_>, gone: Vec<ItemId>) -> fold3::Result<()> {
    let r = tx.read();
    let stale: Vec<(BodyId, u8)> = r
        .holds
        .iter()
        .map(|row| row.map(|(k, _)| k))
        .filter(|k| !matches!(k, Ok(k) if SPAWN_HOLDS.iter().any(|(s, _)| s == k)))
        .collect::<fold3::Result<_>>()?;
    for k in &stale {
        tx.holds.remove(k)?;
    }
    for (k, item) in SPAWN_HOLDS {
        if r.holds.get(&k)? != Some(item) {
            tx.holds.upsert(k, item)?;
        }
    }
    // (blood, slice 2: a roll still on a belt stays; `bandage::stock` fills
    // the belts after) (the armour stand, 6d: and a piece on a stand;
    // `armour::refill` fills the stands after)
    let stale: Vec<ItemId> = r
        .items
        .iter()
        .filter(|row| !matches!(row, Ok((_, i)) if matches!(i.at, Place::Belt { .. } | Place::Stand { .. })))
        .map(|row| row.map(|(k, _)| k))
        .filter(|k| !matches!(k, Ok(k) if spawn_items().any(|(s, ..)| s == *k)))
        // (the bow, ranged slice 1: the bows and arrows are `shot::seed`'s)
        .filter(|k| !matches!(k, Ok(k) if *k >= crate::shot::FIRST))
        .collect::<fold3::Result<_>>()?;
    for k in &stale {
        tx.items.remove(k)?;
    }
    for (id, weapon, home, at) in spawn_items() {
        let row = ItemRow {
            weapon: weapon.to_string(),
            home,
            at,
        };
        if r.items.get(&id)?.as_ref() != Some(&row) {
            tx.items.upsert(id, row)?;
        }
    }
    // (items as matter: every item whole again, at `R` too; a gone item's
    // voxels go)
    // (save freezes: in key order, the spawn's low ids first. Written after
    // the gone items' thousands of voxels were removed, each of theirs cost
    // a sort of them all; see `items::write_whole`)
    for (id, weapon, ..) in spawn_items() {
        crate::items::restore(tx, id, weapon)?;
    }
    let mut gone: Vec<ItemId> = gone.into_iter().chain(stale).filter(|k| spawn_items().all(|(s, ..)| s != *k)).collect();
    gone.sort_unstable();
    gone.dedup();
    for k in gone {
        crate::items::forget(tx, k)?;
    }
    // (the bow, ranged slice 1: both bows home, ten arrows each)
    crate::shot::seed(tx)?;
    // (hazards, slice 3: the torches on their sconces, lit, and the oil
    // pots on their shelves)
    crate::fire::seed(tx)?;
    // (firearms, slice 1: both guns home, loaded, with their spares)
    crate::gun::seed(tx)?;
    // (ranged part 3, slice 6: the throwing knives and javelins home)
    crate::hurl::seed(tx)
}

/// Write a fresh body in one transaction, replacing any rows it had.
pub fn spawn(db: &Db<Arena>, body: BodyId, name: &str) -> fold3::Result<()> {
    db.write(|tx| {
        let build = crate::build::of(&tx.read(), body)?;
        write_body(tx, body, name, &build)
    })
}

/// Spawn `PLAYER` and `CLONE` (in one transaction), with `SPAWN_HOLDS` and
/// `SPAWN_ITEMS`, only if `bodies` is empty.
pub fn ensure_spawned(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| spawn_if_empty(tx).map(|_| ()))
}

/// The body of [`ensure_spawned`]: whether it spawned (`bodies` was empty).
fn spawn_if_empty(tx: &mut ArenaWrite<'_>) -> fold3::Result<bool> {
    if !tx.read().bodies.is_empty()? {
        return Ok(false);
    }
    write_body(tx, PLAYER, "player", &crate::build::DEFAULT)?;
    write_body(tx, CLONE, "clone", &crate::build::DEFAULT)?;
    seed_holds(tx, Vec::new())?;
    // (blood, slice 2: each body's belt, after the seed's items)
    crate::bandage::stock_fresh(tx, PLAYER)?;
    crate::bandage::stock_fresh(tx, CLONE)?;
    // (the armour stand, 6d: each body's stand filled, after the belts)
    crate::armour::dress(tx, PLAYER, &crate::build::DEFAULT)?;
    crate::armour::dress(tx, CLONE, &crate::build::DEFAULT)?;
    Ok(true)
}

/// Tests only: [`ensure_spawned`] and, when it spawned,
/// [`put_back_clone_shield`]'s move, in the one transaction (ruling S2):
/// the clone the tests and the recorded lines struck before shields, its
/// sword alone, with no extra transaction before what the test does next
/// (a strike's event id counts transactions).
#[cfg(test)]
pub(crate) fn ensure_spawned_without_shield(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        if spawn_if_empty(tx)? {
            move_item(tx, 8, Place::Rack(6))?;
        }
        Ok(())
    })
}

/// Allocate a body id for a piece or item: `FIRST_PIECE` the first time,
/// then one more each call. An id is never handed out twice, even after
/// its body is removed. Refused (a rejection) when the ids have run out.
pub fn new_body(tx: &mut ArenaWrite<'_>) -> fold3::Result<BodyId> {
    let id = tx.next_body.get()?.unwrap_or(FIRST_PIECE);
    let Some(next) = id.checked_add(1) else {
        return Err(fold3::Error::reject(NoIdsLeft));
    };
    tx.next_body.set(next)?;
    Ok(id)
}

/// Every body id has been handed out.
#[derive(Debug)]
pub struct NoIdsLeft;

impl std::fmt::Display for NoIdsLeft {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("no body ids are left")
    }
}

impl std::error::Error for NoIdsLeft {}

/// The identity transform a new item body starts with, until the browser
/// reports where it came to rest.
pub const STILL: [i32; 7] = [0, 0, 0, 0, 0, 0, 10000];

/// The default grip of `weapon`: how many hands its row says (2 for
/// `hands >= 2`, else 1). The one place this rule is written; a weapon
/// with no row counts as one-handed (callers pass `None`'s answer, 1).
pub(crate) fn default_grip(weapon: Option<&Weapon>) -> u8 {
    match weapon {
        Some(w) if w.hands >= 2 => 2,
        _ => 1,
    }
}

/// Does `weapon` (named `name`, `None` for no row) have a grip in `grip`
/// hands (1 or 2): its default, or the other one when its `(name,
/// "light-<grip>h")` attack row exists. `has_attack` looks that row up in
/// whichever view the caller reads. The one place this rule is written.
pub(crate) fn has_grip(
    name: &str,
    weapon: Option<&Weapon>,
    grip: u8,
    has_attack: impl FnOnce(&(String, String)) -> fold3::Result<bool>,
) -> fold3::Result<bool> {
    debug_assert!(matches!(grip, 1 | 2));
    if grip == default_grip(weapon) {
        return Ok(true);
    }
    has_attack(&(name.to_string(), format!("light-{grip}h")))
}

/// The `holds` keys an item at `place` fills, held in `grip` hands: the
/// one hand (`RIGHT` or `LEFT`) for grip 1, both for grip 2 (its place is
/// then `Held { hand: RIGHT }`), both worn, and none elsewhere.
fn hands_at(place: &Place, grip: u8) -> Vec<(BodyId, u8)> {
    match *place {
        Place::Held { body, hand } => {
            if grip >= 2 {
                vec![(body, LEFT), (body, RIGHT)]
            } else {
                vec![(body, hand)]
            }
        }
        Place::Worn { body } => vec![(body, LEFT), (body, RIGHT)],
        Place::Rack(_)
        | Place::Floor(_)
        | Place::Stowed { .. }
        | Place::Belt { .. }
        | Place::Armour { .. }
        | Place::Stand { .. }
        | Place::Quiver { .. }
        | Place::Flying { .. }
        | Place::Stuck { .. }
        | Place::Lodged { .. }
        | Place::InShield { .. }
        | Place::OnBack { .. }
        | Place::Carried { .. }
        | Place::Hung { .. }
        | Place::Pocket { .. }
        | Place::With { .. }
        | Place::InPack { .. } => Vec::new(),
    }
}

/// How many hands of `body` hold `item`: the number of its `holds` rows
/// naming it (0 when not held), read with this transaction's writes.
pub(crate) fn grip_of(tx: &ArenaWrite<'_>, body: BodyId, item: ItemId) -> fold3::Result<u8> {
    let mut n = 0;
    for hand in [LEFT, RIGHT] {
        if tx.holds.get(&(body, hand))? == Some(item) {
            n += 1;
        }
    }
    Ok(n)
}

/// Move item `item` to `to`, writing its `items` row and the `holds` rows
/// together, read with this transaction's writes: the rows of the body it
/// was on that still hold it and that `to` does not fill are removed, the
/// rows `to` fills are written over whatever they hold. Held, it is held
/// in its weapon's default grip (`weapons[..].hands`): two-handed, always
/// at `Held { hand: RIGHT }` with both hands' rows; worn, both hands'
/// rows. A row already right is not written again, and no row is removed
/// and written again. An item with no row is left alone. The caller frees
/// the hands `to` fills first, or moves what they held afterwards (its
/// rows are then no longer its own, so they stay).
pub(crate) fn move_item(tx: &mut ArenaWrite<'_>, item: ItemId, to: Place) -> fold3::Result<()> {
    move_in_grip(tx, item, to, None)
}

/// [`move_item`] held in `grip` hands instead of the default one when
/// `grip` is given (and `to` is `Held`).
fn move_in_grip(
    tx: &mut ArenaWrite<'_>,
    item: ItemId,
    to: Place,
    grip: Option<u8>,
) -> fold3::Result<()> {
    let Some(row) = tx.items.get(&item)? else {
        return Ok(());
    };
    let grip = match grip {
        Some(g) => g,
        None => default_grip(tx.weapons.get(&row.weapon)?.as_ref()),
    };
    debug_assert!(matches!(grip, 1 | 2));
    let to = match to {
        Place::Held { body, .. } if grip >= 2 => Place::Held { body, hand: RIGHT },
        to => to,
    };
    let fills = hands_at(&to, grip);
    if let Place::Held { body, .. } | Place::Worn { body } = row.at {
        for key in [(body, LEFT), (body, RIGHT)] {
            if !fills.contains(&key) && tx.holds.get(&key)? == Some(item) {
                tx.holds.remove(&key)?;
            }
        }
    }
    for key in fills {
        if tx.holds.get(&key)? != Some(item) {
            tx.holds.upsert(key, item)?;
        }
    }
    let was_had = matches!(row.at, Place::Held { body: b, .. } if matches!(to, Place::Held { body, .. } if body == b));
    if row.at != to {
        tx.items.upsert(item, ItemRow { at: to.clone(), ..row.clone() })?;
    }
    // (throwing, slice 3: a bow come into a body's hands takes up the
    // arrows it carries)
    if let Place::Held { body, .. } = to
        && !was_had
        && tx.bows.get(&row.weapon)?.is_some()
    {
        crate::shot::refill(tx, body, item)?;
    }
    Ok(())
}

/// Hold item `item` in `body`'s hands in `grip` hands, wherever it is
/// now: `grip == 2` both hands' rows, at `Held { hand: RIGHT }`; `grip ==
/// 1` only `hand`'s row, at `Held { hand }`. A row that stays is kept
/// (not written again), the other is removed; no key is removed and
/// written again. Whether the weapon has that grip is the caller's to
/// say.
pub(crate) fn set_grip(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    item: ItemId,
    grip: u8,
    hand: u8,
) -> fold3::Result<()> {
    debug_assert!(matches!(grip, 1 | 2));
    move_in_grip(tx, item, Place::Held { body, hand }, Some(grip))
}

/// Put item `item` on the floor: a new item body (`PieceRow` of kind
/// `Item` naming its weapon, cut from `origin`, born `now_ms`, no voxels,
/// at [`STILL`] until the browser reports its rest, moving at `vel`) and
/// the item moved there with [`move_item`]. Returns the new body's id.
pub(crate) fn put_on_floor(
    tx: &mut ArenaWrite<'_>,
    item: ItemId,
    origin: BodyId,
    now_ms: u64,
    vel: [i32; 6],
) -> fold3::Result<BodyId> {
    let weapon = tx.items.get(&item)?.map(|i| i.weapon).unwrap_or_default();
    // (loot: a severed part carried is set down as the piece it was, not
    // an item)
    if let Some(piece) = crate::gear::unpark(tx, item, origin)? {
        return Ok(piece);
    }
    let id = new_body(tx)?;
    tx.pieces.upsert(
        id,
        PieceRow {
            kind: Kind::Item,
            origin,
            born_ms: now_ms,
            item: weapon,
            frozen: Vec::new(),
            vel,
            at: STILL,
            rested: false,
        },
    )?;
    move_item(tx, item, Place::Floor(id))?;
    Ok(id)
}

/// Which rack places hold an item, read with this transaction's writes.
pub(crate) fn rack_taken(tx: &ArenaWrite<'_>) -> fold3::Result<[bool; RACK_PLACES as usize]> {
    let mut taken = [false; RACK_PLACES as usize];
    // (performance pass, slice 4: what the rack places hold, not every
    // item: one read of the `held_by` view, its keys sorting as `Holder`)
    use crate::schema::Holder;
    let ids: Vec<ItemId> = tx.held_by.range(Holder::Rack(0)..=Holder::Rack(u8::MAX)).map(|row| row.map(|(_, id, _)| id)).collect::<fold3::Result<_>>()?;
    for item in ids {
        if tx.read().items.contains(&item)?
            && let Some(ItemRow { at: Place::Rack(place), .. }) = tx.items.get(&item)?
            && let Some(t) = taken.get_mut(place as usize)
        {
            *t = true;
        }
    }
    Ok(taken)
}

/// Item `row`'s home rack place, if it has one and nothing lies there
/// (`taken`, from [`rack_taken`]).
pub(crate) fn free_home(row: &ItemRow, taken: &[bool; RACK_PLACES as usize]) -> Option<u8> {
    u8::try_from(row.home)
        .ok()
        .filter(|&h| h < RACK_PLACES && !taken[h as usize])
}

/// Remove every row `id` has in `bodies`, `pieces`, `voxels`, `ports`,
/// `elements`, `baseline`, `signal`, `breaks`, `wounds` and `paint_body`. An item
/// lying there (`Place::Floor(id)`) goes back to its home rack place when
/// it has one and nothing else is there; otherwise its `items` row goes.
pub fn remove_piece(tx: &mut ArenaWrite<'_>, id: BodyId) -> fold3::Result<()> {
    remove_loose(tx, id)?;
    // (items as matter, slice 3a-1: a corpse's armour goes with it)
    crate::armour::undress(tx, id)?;
    let Some((item, row)) = item_on_floor(tx, id)? else {
        return Ok(());
    };
    // (inventory, slice 3: a pack that goes takes what is in it: home, or
    // gone)
    for (_, inside, row) in crate::gear::packed(tx, item)? {
        match free_home(&row, &rack_taken(tx)?) {
            Some(place) => move_item(tx, inside, Place::Rack(place))?,
            None => {
                tx.items.remove(&inside)?;
                crate::items::forget(tx, inside)?;
            }
        }
    }
    match free_home(&row, &rack_taken(tx)?) {
        Some(place) => move_item(tx, item, Place::Rack(place)),
        None => {
            tx.items.remove(&item)?;
            crate::items::forget(tx, item)
        }
    }
}

/// The item lying as loose body `id` (`Place::Floor(id)`), if any, read
/// with this transaction's writes.
pub(crate) fn item_on_floor(
    tx: &ArenaWrite<'_>,
    id: BodyId,
) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    item_at(tx, &Place::Floor(id))
}

/// The item at `place`, if any, read with this transaction's writes.
pub(crate) fn item_at(
    tx: &ArenaWrite<'_>,
    place: &Place,
) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    // the ids as committed, each read with this transaction's writes
    // (performance pass, slice 4: those its holder holds now, not every item)
    Ok(crate::items::held_now(tx, crate::schema::holder_of(place))?.into_iter().find(|(_, row)| row.at == *place))
}

/// [`remove_piece`] without touching `items`.
pub(crate) fn remove_loose(tx: &mut ArenaWrite<'_>, id: BodyId) -> fold3::Result<()> {
    remove_body(tx, id, &HashSet::new())?;
    if tx.read().pieces.get(&id)?.is_some() {
        tx.pieces.remove(&id)?;
    }
    // (creatures 1a: a corpse's make goes with it)
    if tx.profiles.get(&id)?.is_some() {
        tx.profiles.remove(&id)?;
    }
    Ok(())
}

/// Store where loose body `id` (a piece or an item) came to rest: position
/// mm, quaternion × 10000 (see [`strike::check_rigid`]). Its velocity is
/// left as it was. Refused, with nothing written, for an id with no
/// `pieces` row, a zero quaternion or a position beyond
/// `pose::MAX_POS_MM`. A rest already stored is not written again.
pub fn set_rest(db: &Db<Arena>, id: BodyId, at: [i32; 7]) -> Result<(), String> {
    set_rest_posed(db, id, at, None)
}

/// (Bodies, slice 1) [`set_rest`] with the folded pose a ragdoll came to
/// rest in: stored as `frozen`, clamped inside the joints' limits (as
/// `Pose::clamped`), its position checked as a pose's is. Refused for an
/// item (items stay rigid) or a pose out of range.
pub fn set_rest_posed(db: &Db<Arena>, id: BodyId, at: [i32; 7], pose: Option<&Pose>) -> Result<(), String> {
    strike::check_rigid(&at)?;
    let frozen = match pose {
        Some(p) => {
            crate::pose::check(p)?;
            Some(p.clamped().ints())
        }
        None => None,
    };
    db.write(|tx| {
        let Some(row) = tx.pieces.get(&id)? else {
            return Err(fold3::Error::reject(NotLoose(id)));
        };
        if frozen.is_some() && row.kind == Kind::Item {
            return Err(fold3::Error::reject(NotLoose(id)));
        }
        // (loot: a severed part carried lies nowhere; a page's late word
        // of its rest does not bring it back)
        if crate::gear::is_parked(&row) {
            return Err(fold3::Error::reject(NotLoose(id)));
        }
        let frozen = frozen.clone().unwrap_or_else(|| row.frozen.clone());
        if row.rested && row.at == at && row.frozen == frozen {
            return Ok(());
        }
        tx.pieces.upsert(
            id,
            PieceRow {
                at,
                frozen,
                rested: true,
                ..row
            },
        )
    })
    .map_err(|e| match e.rejected::<NotLoose>() {
        Some(why) => why.to_string(),
        None => format!("could not store the rest: {e}"),
    })
}

/// Postures a stance may hold.
pub const STANDING: u8 = 0;
pub const KNEELING: u8 = 1;
pub const SITTING: u8 = 2;
pub const DRAGGING: u8 = 3;
pub const CRUMPLED: u8 = 4;

/// The most `stance` messages one connection may send in a second.
pub const STANCES_PER_SECOND: u32 = 5;

/// Store where `body` stands. Only the clone's stance is kept; the
/// player's is checked and not stored (the readout and bodies, slice 2:
/// its posture is the connection's, `down::Postures`). The
/// position is checked as a pose's is (each coordinate within
/// ±`pose::MAX_POS_MM`); the angles, any `i32`, are wrapped into one turn
/// about 0, as a pose's are; the posture must be `STANDING..=`
/// [`crate::down::RISING`]. Refused, with nothing written, otherwise. A
/// stance already stored is not written again.
pub fn set_stance(db: &Db<Arena>, body: BodyId, stance: Stance) -> Result<(), String> {
    if !is_fighter(body) {
        return Err(format!("body {body} has no stance"));
    }
    if stance.posture > crate::down::RISING {
        return Err(format!("posture {} is not 0..={}", stance.posture, crate::down::RISING));
    }
    let mut pose = crate::pose::Pose::rest(stance.pos_mm, stance.yaw_mrad);
    (pose.pitch_mrad, pose.roll_mrad) = (stance.pitch_mrad, stance.roll_mrad);
    crate::pose::check(&pose)?;
    if body == PLAYER {
        return Ok(());
    }
    let pose = pose.clamped();
    let stance = Stance {
        yaw_mrad: pose.yaw_mrad,
        pitch_mrad: pose.pitch_mrad,
        roll_mrad: pose.roll_mrad,
        ..stance
    };
    db.write(|tx| {
        if tx.stance.get(&body)?.as_ref() == Some(&stance) {
            return Ok(());
        }
        tx.stance.upsert(body, stance)
    })
    .map_err(|e| format!("could not store the stance: {e}"))
}

/// The most `eye` messages one connection may send in a second.
pub const EYES_PER_SECOND: u32 = 4;

/// Why [`cycle_eye`] refused, carried out of its transaction.
#[derive(Debug)]
struct NoEye(String);

impl std::fmt::Display for NoEye {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for NoEye {}

/// A testing aid (the `eye left` / `eye right` message): `body`'s eye
/// `eye` (0 the left, 1 the right) goes on to its next state, in one
/// transaction.
///
/// - Seeing (the body has the eye, `caps::EYE_LEFT` / `EYE_RIGHT`, and it
///   is not shut): shut until `now_ms + sight.shut_3_ms`.
/// - Shut: gone. Its voxels are removed as a blade's are: their paint goes
///   with them, and a wound of their size opens where they were (it bleeds
///   as an edged wound of the head does); the deadline is cleared.
/// - Gone (the body does not have it): seeing. Its spawn cells
///   (`voxels::eye_cells`) are put back as intact voxels of its tissue with
///   mark 0, any paint on them and any wound at one of them is cleared,
///   and so is the deadline.
///
/// Refused, with nothing written, for a body that is loose or has no head
/// voxels, or an eye other than 0 and 1.
pub fn cycle_eye(db: &Db<Arena>, body: BodyId, eye: u8, now_ms: u64) -> Result<(), String> {
    let refuse = |why: String| Err(fold3::Error::reject(NoEye(why)));
    if eye > 1 {
        return Err(format!("there is no eye {eye}"));
    }
    let tissue = [Tissue::EyeLeft, Tissue::EyeRight][eye as usize];
    db.write(|tx| {
        let r = tx.read();
        if is_loose(body) || !r.bodies.contains(&body)? {
            return refuse(format!("body {body} has no eyes to change"));
        }
        let head = anatomy::HEAD;
        let lo = VoxelKey {
            body,
            part: head,
            x: i16::MIN,
            y: i16::MIN,
            z: i16::MIN,
        };
        let hi = VoxelKey {
            x: i16::MAX,
            y: i16::MAX,
            z: i16::MAX,
            ..lo.clone()
        };
        let in_head: Vec<(VoxelKey, VoxelRow)> =
            r.voxels.range(lo..=hi).collect::<fold3::Result<_>>()?;
        if in_head.iter().all(|(_, row)| row.tissue == tissue) {
            return refuse(format!("body {body} has no head"));
        }
        let (_, held) = caps::read_in(tx, body)?;
        let has = held & (1 << (caps::EYE_LEFT + eye)) != 0;
        let until = tx.shut.get(&(body, eye))?;
        let values = crate::tuning::effective_in(&r)?;
        let mut ledger = wounds::Ledger::new(strike::max_wounds(&values));
        if has && until.is_none_or(|t| t <= now_ms) {
            // seeing -> shut, for the longest time
            let ms = values
                .iter()
                .find(|(k, _)| k == "sight.shut_3_ms")
                .map_or(0, |(_, v)| u64::try_from(*v).unwrap_or(0));
            return tx.shut.upsert((body, eye), now_ms.saturating_add(ms));
        }
        if until.is_some() {
            tx.shut.remove(&(body, eye))?;
        }
        if has {
            // shut -> gone
            let gone: Vec<(VoxelKey, Tissue, Contact)> = in_head
                .into_iter()
                .filter(|(_, row)| row.tissue == tissue)
                .map(|(k, _)| (k, tissue, Contact::Edged))
                .collect();
            for (k, _, _) in &gone {
                tx.voxels.remove(k)?;
            }
            paint::follow(tx, body, gone.iter().map(|(k, _, _)| k), [])?;
            // the wound faces out from the head's axis, so the bones and
            // the blade's travel do not decide it
            let bones = crate::rig::matrices(&crate::pose::Pose::rest([0; 3], 0));
            for w in wounds::opened(&gone, &bones, &|_| [0.0; 3], now_ms, &crate::blood::Knobs::from(&values)) {
                ledger.add(&tx.read(), body, w)?;
            }
        } else {
            // gone -> seeing
            let keys: Vec<VoxelKey> = voxels::eye_cells(eye)
                .iter()
                .map(|&(x, y, z)| VoxelKey {
                    body,
                    part: head,
                    x: x.into(),
                    y: y.into(),
                    z: z.into(),
                })
                .collect();
            for k in &keys {
                tx.voxels.upsert(
                    k.clone(),
                    VoxelRow {
                        tissue,
                        state: VoxelState::Intact,
                        mark: 0,
                    },
                )?;
            }
            paint::follow(tx, body, &keys, [])?;
            for (seq, w) in ledger.wounds(&tx.read(), body)? {
                if w.part == head && keys.iter().any(|k| [k.x, k.y, k.z] == w.cell) {
                    ledger.remove(&tx.read(), body, seq)?;
                }
            }
        }
        ledger.write(tx)
    })
    .map_err(|e| match e.rejected::<NoEye>() {
        Some(why) => why.to_string(),
        None => format!("could not change the eye: {e}"),
    })
}

/// A body that has no `pieces` row, so it cannot be put at rest.
#[derive(Debug)]
struct NotLoose(BodyId);

impl std::fmt::Display for NotLoose {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "body {} is not a loose piece or item", self.0)
    }
}

impl std::error::Error for NotLoose {}

/// Respawn `PLAYER` and `CLONE` in one transaction: every voxel whole and
/// intact, signal everywhere, each holding what it held at spawn
/// (`SPAWN_HOLDS`), every item back where it started (`SPAWN_ITEMS`).
/// Every piece and item body is removed, and all paint on
/// bodies and on the arena, and every stance (the clone goes back to its
/// spawn place), clash record and guard. Strikes are kept.
pub fn reset(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(reset_in)
}

/// The loose bodies a [`reset`] would remove (corpses and cut pieces,
/// not lying items, which the reset puts back), removed ahead of it, a few
/// per transaction; returns how many. A match's corpses are about half a
/// megabyte of writes each, so a long match's took the reset's one
/// transaction over fold3's 64 MB limit, and every reset after failed
/// (2026-12-16). Lying items are left to the reset: their rows go with
/// their pieces there.
pub fn clear_loose_ahead(db: &Db<Arena>) -> fold3::Result<usize> {
    let ids: Vec<BodyId> = db.read(|r| {
        let mut items: BTreeSet<BodyId> = BTreeSet::new();
        let mut loose: BTreeSet<BodyId> = BTreeSet::new();
        for row in r.pieces.iter() {
            let (id, p) = row?;
            if p.kind == Kind::Item {
                items.insert(id);
            } else {
                loose.insert(id);
            }
        }
        for row in r.bodies.range(FIRST_PIECE..) {
            let id = row?.0;
            if !items.contains(&id) {
                loose.insert(id);
            }
        }
        Ok(loose.into_iter().collect())
    })?;
    for chunk in ids.chunks(LOOSE_PER_WRITE) {
        db.write(|tx| {
            for &id in chunk {
                remove_loose(tx, id)?;
            }
            Ok(())
        })?;
    }
    Ok(ids.len())
}

/// Loose bodies [`clear_loose_ahead`] removes in one transaction (a few
/// megabytes of writes at most).
const LOOSE_PER_WRITE: usize = 4;

/// [`reset`] inside a caller's transaction (deathmatch, slice 5: the
/// match's fresh arena, its bodies made after it).
pub(crate) fn reset_in(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    reset_with(tx, true)
}

/// (Shellshock lag) [`reset_in`] for a deathmatch's new match, whose
/// fighters are all taken away and made again after it: the two bodies'
/// voxels are not written fresh (about 4/5 of the reset's time, 5 s live).
pub(crate) fn reset_for_match(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    reset_with(tx, false)
}

fn reset_with(tx: &mut ArenaWrite<'_>, fill: bool) -> fold3::Result<()> {
    {
        let r = tx.read();
        let mut loose: BTreeSet<BodyId> = BTreeSet::new();
        for row in r.pieces.iter() {
            loose.insert(row?.0);
        }
        for row in r.bodies.range(FIRST_PIECE..) {
            loose.insert(row?.0);
        }
        // The two bodies are written before the pieces are removed. In a
        // fold3 transaction, writing a key that sorts before many keys
        // already removed in it costs time that grows with their number
        // (about 180 ms to put back the 4300 voxels of a cut-off lower
        // body after removing the piece's, against 2 ms the other way
        // round); piece ids sort after both bodies.
        // (every body back to the default figures: stats and builds)
        let d = crate::build::DEFAULT;
        // (creatures, slice 3: a body whose kind has voxels of its own, the
        // skeleton, is made of them: its kind is kept by `R`, as the
        // undead's is, so its voxels must be its kind's)
        let made = |body: BodyId| -> fold3::Result<crate::build::Build> {
            let kind = crate::creature::of(&r, body)?;
            Ok(if crate::creature::row(kind).fill == crate::creature::HUMAN {
                d
            } else {
                crate::creature::held(crate::build::Build { kind, ..d })
            })
        };
        let (dp, dc) = (made(PLAYER)?, made(CLONE)?);
        // (deathmatch, slice 2: every extra fighter goes, and its belt's
        // rolls and its stand's pieces; the seed below takes its other items back, as it does
        // every item not its own)
        let mut extras: Vec<BodyId> = Vec::new();
        for body in CLONE + 1..=MAX_FIGHTERS {
            if r.bodies.contains(&body)? {
                extras.push(body);
            }
        }
        let belted: Vec<ItemId> = r
            .items
            .iter()
            .filter_map(|row| match row {
                Ok((id, ItemRow { at: Place::Belt { body, .. } | Place::Stand { body, .. }, .. })) if extras.contains(&body) => Some(Ok(id)),
                Ok(_) => None,
                Err(e) => Some(Err(e)),
            })
            .collect::<fold3::Result<_>>()?;
        crate::build::clear_all(tx)?;
        for body in extras {
            crate::fighters::clear_rows(tx, body)?;
        }
        // (their voxels go in `seed_holds`, in key order)
        for id in &belted {
            tx.items.remove(id)?;
        }
        // (the ladder, slice 3: a new run's bank)
        crate::ladder::clear(tx)?;
        crate::grapple::clear(tx)?;
        clear_body(tx, PLAYER, &dp)?;
        clear_body(tx, CLONE, &dc)?;
        if fill {
            fill_body(tx, PLAYER, "player", &dp)?;
            fill_body(tx, CLONE, "clone", &dc)?;
        } else {
            // (their rows kept, voxels or none, so the match's taking them
            // away after finds them and the items seeded on them)
            for (body, name, b) in [(PLAYER, "player", &dp), (CLONE, "clone", &dc)] {
                let doll = anatomy::body_of(&voxels::fills_for(b));
                let root = anatomy::part_ix(&doll.root).expect("the root is a part");
                tx.bodies.upsert(body, BodyRow { name: name.into(), root })?;
            }
        }
        // items are put back whole by `seed_holds` below
        for id in loose {
            remove_loose(tx, id)?;
        }
        tx.paint_arena.clear()?;
        tx.paint_place.clear()?;
        tx.place_changes.clear()?;
        // (hazards, slice 2: the water at its plan levels, the sluice open)
        tx.water.clear()?;
        tx.sluice.clear()?;
        // (weather, slice 1: the grid cleared: a new run)
        // (weather, slice 9: a new run draws its weather and hour again,
        // the grid's clock taking it)
        let run = crate::weather::new_run(tx)?;
        crate::grid::clear(tx, run.as_ref())?;
        // (hazards, slice 3: nothing burning, no smoke)
        crate::fire::clear(tx)?;
        // (hazards, slice 4: every mechanism at its start)
        crate::mech::clear(tx)?;
        tx.stance.clear()?;
        tx.clashes.clear()?;
        tx.guards.clear()?;
        tx.moves.clear()?;
        tx.wraps.clear()?;
        tx.pulls.clear()?;
        tx.straps.clear()?;
        // (bodies, slice 4: every life begins again)
        tx.harms.clear()?;
        seed_holds(tx, belted)?;
        // (blood, slice 2: each body's belt, after the seed's items)
        crate::bandage::stock_fresh(tx, PLAYER)?;
        crate::bandage::stock_fresh(tx, CLONE)?;
        // (items as matter, slice 3a-1: the player's suit made fresh, after
        // the belts' items; the first clone after `R` has none)
        // (the armour stand, 6d: each stand filled anew, the clone's too)
        tx.suits.remove(&CLONE)?;
        crate::creature::dress(tx, PLAYER, &dp)?;
        crate::creature::dress(tx, CLONE, &dc)
    }
}

/// [`write_body`] inside a caller's transaction (stage 3E: the clone made
/// whole again for a new enemy), of `build` (stats and builds: its figures
/// kept, its body shaped by them).
pub(crate) fn remake(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    name: &str,
    build: &crate::build::Build,
) -> fold3::Result<()> {
    crate::growth::reset_life(tx, body)?;
    crate::build::write(tx, body, build)?;
    write_body(tx, body, name, build)
}

/// `body`'s `elements` rows made anew from `fills` (the tissues each part
/// holds, outermost first), the old rows gone (slice 3: a re-form).
pub(crate) fn rewrite_elements(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    fills: &[voxels::Fill],
) -> fold3::Result<()> {
    let old: Vec<_> = tx
        .read()
        .elements
        .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for k in old {
        tx.elements.remove(&k)?;
    }
    let doll = anatomy::body_of(fills);
    for (ix, p) in PARTS.iter().enumerate() {
        for (pos, e) in doll.vessels[p.id].contains.iter().enumerate() {
            let row = ElementRow {
                kind: e.kind.clone(),
                ty: e.ty.clone().unwrap_or_default(),
                id: e.id.clone().unwrap_or_default(),
            };
            tx.elements.upsert((body, ix as PartIx, pos as u16), row)?;
        }
    }
    Ok(())
}

/// Remove every row `body` has, then write it fresh from the anatomy.
///
/// Voxels the fresh body also has are not removed but written over: in
/// fold3, removing a row and writing it again in one transaction costs
/// hundreds of times more than writing it over itself (about 460 ms
/// against 1 ms for a body, release build), and the net change is the
/// same.
fn write_body(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    name: &str,
    build: &crate::build::Build,
) -> fold3::Result<()> {
    clear_body(tx, body, build)?;
    // (creatures 1a: made as its make: its kind and form kept with it)
    crate::build::write_make(tx, body, build)?;
    fill_body(tx, body, name, build)
}

/// The voxel keys a freshly spawned `body` of its figures has.
/// (`build` is passed, not read: a transaction's reads see what was
/// committed before it, not the figures it has just written.)
fn fresh_keys(body: BodyId, build: &crate::build::Build) -> fold3::Result<HashSet<VoxelKey>> {
    let fills = voxels::fills_for(build);
    Ok(fills
        .iter()
        .enumerate()
        .flat_map(|(ix, fill)| {
            fill.iter().map(move |&((x, y, z), _)| VoxelKey {
                body,
                part: ix as PartIx,
                x,
                y,
                z,
            })
        })
        .collect())
}

/// The first half of [`write_body`]: remove every row of `body` that the
/// fresh body will not write over.
fn clear_body(tx: &mut ArenaWrite<'_>, body: BodyId, build: &crate::build::Build) -> fold3::Result<()> {
    let keep = fresh_keys(body, build)?;
    remove_body(tx, body, &keep)
}

/// The second half of [`write_body`]: write `body` fresh from the anatomy.
fn fill_body(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    name: &str,
    build: &crate::build::Build,
) -> fold3::Result<()> {
    let fills = voxels::fills_for(build);
    let fills = &*fills;
    // the voxels it has now, as committed: a voxel already as it should be
    // is not written again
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
    let had: HashMap<VoxelKey, VoxelRow> = tx
        .read()
        .voxels
        .range(lo..=hi)
        .collect::<fold3::Result<_>>()?;
    let doll = anatomy::body_of(fills);
    // (its trunk; a creature made from a file hangs from its own)
    let root = crate::plan::of_kind(build.kind).map_or(anatomy::part_ix(&doll.root).expect("the root is a part"), |p| p.first);
    // (creatures, slice 2) its spawn Brain and Heart, for its `vitals`
    let mut organs = [0u32; 2];
    tx.bodies.upsert(
        body,
        BodyRow {
            name: name.into(),
            root,
        },
    )?;
    for (ix, fill) in fills.iter().enumerate() {
        // (the paper doll is a man's: a creature's own parts are not on it)
        let vessel = PARTS.get(ix).map(|p| &doll.vessels[p.id]);
        let ix = ix as PartIx;
        for (side, to) in vessel.iter().flat_map(|v| &v.ports) {
            let neighbour = anatomy::part_ix(&to.vessel).expect("ports join parts");
            tx.ports.upsert((body, ix, side_index(*side)), neighbour)?;
        }
        for (pos, e) in vessel.iter().flat_map(|v| &v.contains).enumerate() {
            let row = ElementRow {
                kind: e.kind.clone(),
                ty: e.ty.clone().unwrap_or_default(),
                id: e.id.clone().unwrap_or_default(),
            };
            tx.elements.upsert((body, ix, pos as u16), row)?;
        }
        let mut baseline: BTreeMap<Tissue, u32> = BTreeMap::new();
        for &((x, y, z), tissue) in fill {
            *baseline.entry(tissue).or_default() += 1;
            let key = VoxelKey {
                body,
                part: ix,
                x,
                y,
                z,
            };
            let row = VoxelRow {
                tissue,
                state: VoxelState::Intact,
                mark: 0,
            };
            if had.get(&key) != Some(&row) {
                tx.voxels.upsert(key, row)?;
            }
        }
        for (tissue, n) in baseline {
            match tissue {
                Tissue::Brain => organs[0] += n,
                Tissue::Heart => organs[1] += n,
                _ => {}
            }
            tx.baseline.upsert((body, ix, tissue), n)?;
        }
    }
    // (creatures, slice 2) what it owes of each to stay alive, by its kind
    crate::creature::write_vitals(tx, body, build.kind, organs[0], organs[1])?;
    // (blood, slice 1) full blood at every spawn, from its weight
    // (creatures, slice 3: none for a kind without a fluid, the skeleton)
    if crate::creature::row(build.kind).fluid {
        crate::blood::fill(tx, body, crate::build::build_weight_g(build))?;
    } else {
        crate::blood::none(tx, body)?;
    }
    strike::write_signal(tx, body, vec![true; crate::plan::PART_IDS])
}

/// (Deathmatch, slice 2) [`remove_body`] keeping nothing: every row of
/// `body` gone (an extra fighter taken away, `fighters::unmake`).
pub(crate) fn unmake_rows(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    remove_body(tx, body, &HashSet::new())
}

/// Remove `body`'s rows from every table (its wounds and paint too), as
/// committed when the transaction began, except the voxels in `keep`
/// (their paint goes all the same).
fn remove_body(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    keep: &HashSet<VoxelKey>,
) -> fold3::Result<()> {
    let r = tx.read();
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
    let voxels: Vec<VoxelKey> = r
        .voxels
        .range(lo..=hi)
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let ports: Vec<_> = r
        .ports
        .range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let elements: Vec<_> = r
        .elements
        .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let baseline: Vec<_> = r
        .baseline
        .range((body, 0, Tissue::Skin)..=(body, PartIx::MAX, Tissue::LAST))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let signal: Vec<_> = r
        .signal
        .range((body, 0)..=(body, PartIx::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let broken: Vec<_> = r
        .breaks
        .range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for k in voxels.iter().filter(|k| !keep.contains(k)) {
        tx.voxels.remove(k)?;
    }
    for k in &ports {
        tx.ports.remove(k)?;
    }
    for k in &elements {
        tx.elements.remove(k)?;
    }
    for k in &baseline {
        tx.baseline.remove(k)?;
    }
    // (creatures, slice 2) its vitals go with its spawn counts
    for t in [Tissue::Brain, Tissue::Heart] {
        if r.vitals.get(&(body, t))?.is_some() {
            tx.vitals.remove(&(body, t))?;
        }
    }
    for k in &signal {
        tx.signal.remove(k)?;
    }
    for k in &broken {
        tx.breaks.remove(k)?;
    }
    for eye in 0..2 {
        if r.shut.get(&(body, eye))?.is_some() {
            tx.shut.remove(&(body, eye))?;
        }
    }
    if r.deaths.get(&body)?.is_some() {
        tx.deaths.remove(&body)?;
    }
    // (blood, slice 1; its profile stays, as tuning does)
    if r.blood.get(&body)?.is_some() {
        tx.blood.remove(&body)?;
    }
    if r.down.get(&body)?.is_some() {
        tx.down.remove(&body)?;
    }
    if r.wakes.get(&body)?.is_some() {
        tx.wakes.remove(&body)?;
    }
    // (blood, slice 3: its pain goes with it)
    if r.pains.get(&body)?.is_some() {
        tx.pains.remove(&body)?;
    }
    // (weather, slice 6: and its chill)
    if r.warmth.get(&body)?.is_some() {
        tx.warmth.remove(&body)?;
    }
    // (hazards, slice 3: its fire, and its choking)
    if r.burning.get(&body)?.is_some() {
        tx.burning.remove(&body)?;
    }
    if r.choking.get(&body)?.is_some() {
        tx.choking.remove(&body)?;
    }
    // (grappling, slice 1: its holds, and the holds on it)
    for row in r.grabs.iter() {
        let ((holder, part), g) = row?;
        if holder == body || g.target == body {
            tx.grabs.remove(&(holder, part))?;
        }
    }
    // (hazards, slice 2: and its drowning)
    if r.drowning.get(&body)?.is_some() {
        tx.drowning.remove(&body)?;
    }
    // (blood, slice 4: its breath, whatever stopped it: a cut cord or
    // lost lungs as well as water or smoke; left, a new body made on this
    // id was breathless from before it was made and, past
    // `breath.dead_ms`, died at its first pulse. And its retching.)
    if r.breaths.get(&body)?.is_some() {
        tx.breaths.remove(&body)?;
    }
    if r.retches.get(&body)?.is_some() {
        tx.retches.remove(&body)?;
    }
    // (and whatever it was doing with its hands: a draw, a wrap, a pull)
    if r.draws.get(&body)?.is_some() {
        tx.draws.remove(&body)?;
    }
    if r.draws.get(&crate::gun::left_key(body))?.is_some() {
        tx.draws.remove(&crate::gun::left_key(body))?;
    }
    if r.wraps.get(&body)?.is_some() {
        tx.wraps.remove(&body)?;
    }
    if r.pulls.get(&body)?.is_some() {
        tx.pulls.remove(&body)?;
    }
    if r.straps.get(&body)?.is_some() {
        tx.straps.remove(&body)?;
    }
    // (bodies, slice 4: its harms: a new body on the id is a new life)
    crate::harms::clear(tx, body)?;
    tx.bodies.remove(&body)?;
    wounds::remove_all(tx, body)?;
    paint::remove_all(tx, body)
}

/// A side's position in `Side::ALL`, as stored in `ports`.
fn side_index(side: Side) -> u8 {
    Side::ALL
        .iter()
        .position(|&s| s == side)
        .expect("ALL holds every side") as u8
}

/// A stored body that does not form a valid paperdoll body: an
/// out-of-range part or side, or a paperdoll law broken.
#[derive(Debug, Clone, PartialEq)]
pub struct InvalidBody {
    pub body: BodyId,
    pub problems: Vec<String>,
}

impl std::fmt::Display for InvalidBody {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "body {} is not a valid paperdoll body: {}",
            self.body,
            self.problems.join("; ")
        )
    }
}

impl std::error::Error for InvalidBody {}

/// The body as a `paper-doll/v3` document, each tissue element carrying
/// `{"integrity": intact voxels, "max": voxels at spawn}`, rebuilt from
/// `ports` and `elements` and validated. `Ok(None)` when the body does not
/// exist; `Err` for a storage error, or for stored rows that do not form a
/// valid body (an [`InvalidBody`] inside `fold3::Error::Rejected`).
pub fn export(db: &Db<Arena>, body: BodyId) -> fold3::Result<Option<Json>> {
    let invalid = |problem: String| {
        fold3::Error::reject(InvalidBody {
            body,
            problems: vec![problem],
        })
    };
    let part_id = |ix: PartIx| {
        PARTS
            .get(ix as usize)
            .map(|p| p.id.to_string())
            .ok_or_else(|| invalid(format!("no part {ix}")))
    };
    db.read(|r| {
        let Some(row) = r.bodies.get(&body)? else {
            return Ok(None);
        };
        let mut vessels: BTreeMap<String, Vessel> = PARTS
            .iter()
            .map(|p| {
                let vessel = Vessel {
                    accepts: Some(anatomy::accepts()),
                    contains: vec![],
                    ports: BTreeMap::new(),
                };
                (p.id.to_string(), vessel)
            })
            .collect();

        for row in r.ports.range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX)) {
            let ((_, ix, side), neighbour) = row?;
            let side = *Side::ALL
                .get(side as usize)
                .ok_or_else(|| invalid(format!("no side {side}")))?;
            let endpoint = Endpoint {
                vessel: part_id(neighbour)?,
                side: side.opposite(),
            };
            vessels
                .get_mut(&part_id(ix)?)
                .expect("every part has a vessel")
                .ports
                .insert(side, endpoint);
        }

        for row in r
            .elements
            .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX))
        {
            let ((_, ix, _), e) = row?;
            let data = match voxels::tissue_named(&e.ty).filter(|_| e.kind == "tissue") {
                Some(tissue) => {
                    let key = (body, ix, tissue);
                    let intact = r.intact.get(&key)?.unwrap_or(0);
                    let max = r.baseline.get(&key)?.unwrap_or(0);
                    Some(Json::Obj(vec![
                        ("integrity".into(), Json::Int(intact)),
                        ("max".into(), Json::Int(max.into())),
                    ]))
                }
                None => None,
            };
            let element = Element {
                kind: e.kind,
                ty: Some(e.ty).filter(|t| !t.is_empty()),
                id: Some(e.id).filter(|i| !i.is_empty()),
                data,
                body: None,
            };
            vessels
                .get_mut(&part_id(ix)?)
                .expect("every part has a vessel")
                .contains
                .push(element);
        }

        let doll = Body {
            root: part_id(row.root)?,
            vessels,
        };
        let problems = paperdoll::validate(&doll);
        if !problems.is_empty() {
            return Err(fold3::Error::reject(InvalidBody {
                body,
                problems: problems
                    .into_iter()
                    .map(|p| format!("{}: {}", p.path, p.message))
                    .collect(),
            }));
        }
        Ok(Some(paperdoll::document_to_json(&doll)))
    })
}

/// Every item is in exactly one place, as committed (a test check):
///
/// - no two items share a place;
/// - `holds` and `items` agree both ways: an item `Held` has one or two
///   rows (its grip): one, that hand's row, only when its weapon has a
///   one-handed grip; two, both hands' rows at `Held { hand: RIGHT }`,
///   only when it has a two-handed grip (its default, `hands`, or the
///   other one, whose `(weapon, "light-<g>h")` attack row exists); one
///   `Worn` has both rows; every row names an item that says so;
/// - a rack place holds only the item whose home it is;
/// - a floor item's body exists, is of kind `Item` and names the same
///   weapon; every item body has its item.
///
/// A weapon with no `weapons` row counts as one-handed only.
#[cfg(test)]
pub(crate) fn each_item_in_one_place(db: &Db<Arena>) {
    db.read(|r| -> fold3::Result<()> {
        let items: Vec<(ItemId, ItemRow)> = r.items.iter().collect::<fold3::Result<_>>()?;
        let holds: Vec<((BodyId, u8), ItemId)> = r.holds.iter().collect::<fold3::Result<_>>()?;
        let pieces: Vec<(BodyId, PieceRow)> = r.pieces.iter().collect::<fold3::Result<_>>()?;
        // whether `weapon` has a grip in `g` hands
        let has = |weapon: &str, g: u8| -> fold3::Result<bool> {
            let w = r.weapons.get(&weapon.to_string())?;
            has_grip(weapon, w.as_ref(), g, |k| Ok(r.attacks.get(k)?.is_some()))
        };
        let mut seen = HashSet::new();
        for (id, row) in &items {
            assert!(seen.insert(row.at.clone()), "item {id} shares {:?}", row.at);
            let rows: Vec<(BodyId, u8)> = holds
                .iter()
                .filter(|(_, i)| i == id)
                .map(|(k, _)| *k)
                .collect();
            match row.at {
                Place::Held { body, hand } if rows.len() == 2 => {
                    assert!(has(&row.weapon, 2)?, "item {id} in two hands");
                    assert_eq!(hand, RIGHT, "two-handed item {id}");
                    assert_eq!(rows, vec![(body, LEFT), (body, RIGHT)], "item {id}");
                }
                Place::Held { body, hand } => {
                    assert!(has(&row.weapon, 1)?, "item {id} in one hand");
                    assert_eq!(rows, vec![(body, hand)], "item {id}")
                }
                Place::Worn { body } => {
                    assert_eq!(rows, vec![(body, LEFT), (body, RIGHT)], "item {id}")
                }
                Place::Rack(p) => {
                    assert!(p < RACK_PLACES, "item {id}");
                    assert_eq!(row.home, i32::from(p), "item {id} on another's place");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                Place::Floor(body) => {
                    let piece = &pieces
                        .iter()
                        .find(|(b, _)| *b == body)
                        .unwrap_or_else(|| panic!("item {id}: no body {body}"))
                        .1;
                    assert_eq!(piece.kind, Kind::Item, "item {id}");
                    assert_eq!(piece.item, row.weapon, "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                Place::Belt { body, slot } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert!(crate::bandage::is_roll_slot(slot) || crate::grenade::is_worn_slot(slot), "item {id}");
                    // (inventory, slice 1: a roll or any small thing)
                    assert!(crate::gear::fits_pouch(&r, &row.weapon)?, "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (inventory, slice 1: hung on the right hip or the back)
                Place::Hung { body, spot } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert!(spot < crate::gear::SPOTS, "item {id}");
                    assert_eq!(spot == crate::gear::QUIVER, row.weapon == crate::shot::QUIVER_ITEM, "item {id}");
                    assert_eq!(spot == crate::gear::PACK, crate::gear::is_pack(&row.weapon), "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (inventory, slice 3: in a pack)
                Place::InPack { pack, .. } => {
                    assert!(!crate::gear::is_pack(&row.weapon), "item {id}: a pack in a pack");
                    assert!(items.iter().any(|(i, p)| *i == pack && crate::gear::is_pack(&p.weapon)), "item {id}: no pack {pack}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (inventory, the carried slots)
                Place::Pocket { body, n } => {
                    assert!(crate::bodies::is_fighter(body), "item {id}");
                    assert!(n < crate::gear::POCKETS, "item {id}");
                    assert!(!crate::gear::is_pack(&row.weapon), "item {id}: a pack carried");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (inventory, slice 2: a quiver with its bow)
                Place::With { item } => {
                    assert_eq!(row.weapon, crate::shot::QUIVER_ITEM, "item {id}");
                    assert!(items.iter().any(|(i, _)| *i == item), "item {id}: no bow {item}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                Place::Stowed { body } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (slice 3a-1: worn armour, on a fighter or a corpse)
                Place::Armour { piece, .. } => {
                    assert!(usize::from(piece) < crate::armour::PIECES, "item {id}");
                    assert!(crate::armour::SUITS.contains(&row.weapon.as_str()), "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (the armour stand, 6d: a piece on its body's own stand)
                Place::Stand { body, suit, piece } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert!(crate::armour::spec(suit, piece).is_some(), "item {id}");
                    assert_eq!(row.weapon, crate::armour::SUITS[suit as usize], "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (the bow, ranged slice 1: an arrow in a quiver, in flight,
                // in the room or in a body)
                Place::Quiver { bow, slot } => {
                    assert!(items.iter().any(|(i, _)| *i == bow), "item {id}: no bow {bow}");
                    // (firearms, slice 1: or a round in its gun, loaded or spare)
                    if crate::gun::is_round(&row.weapon) {
                        assert!(crate::gun::is_gun(&items.iter().find(|(i, _)| *i == bow).unwrap().1.weapon), "item {id}: {bow} no gun");
                    } else {
                        assert!(slot < crate::shot::QUIVER, "item {id}");
                        assert_eq!(row.weapon, crate::shot::ARROW, "item {id}");
                    }
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                Place::OnBack { body } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert!(r.bows.get(&row.weapon)?.is_some(), "item {id}: no bow");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                Place::Stuck { .. } => {
                    assert_eq!(row.weapon, crate::shot::ARROW, "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (throwing, slice 3: an arrow a body carries with no bow)
                Place::Carried { body, .. } => {
                    assert!(matches!(body, PLAYER | CLONE), "item {id}");
                    assert_eq!(row.weapon, crate::shot::ARROW, "item {id}");
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
                // (throwing, slice 1: a thrown thing too)
                Place::Flying { .. } | Place::Lodged { .. } | Place::InShield { .. } => {
                    assert!(rows.is_empty(), "item {id}: {rows:?}");
                }
            }
        }
        for ((body, _), id) in &holds {
            let row = &items
                .iter()
                .find(|(i, _)| i == id)
                .unwrap_or_else(|| panic!("held item {id} has no row"))
                .1;
            assert!(
                matches!(row.at, Place::Held { body: b, .. } | Place::Worn { body: b } if b == *body),
                "{row:?}"
            );
        }
        for (body, piece) in &pieces {
            if piece.kind == Kind::Item {
                let lying = items.iter().filter(|(_, i)| i.at == Place::Floor(*body)).count();
                assert_eq!(lying, 1, "item body {body}");
            }
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use paperdoll::Json;

    use super::*;
    use crate::anatomy::PARTS;
    use crate::schema::{self, Kind, PieceRow, Tissue, memory};
    use crate::tuning;
    use crate::voxels::{fills, tissue_named};

    const EDGE_MM: i32 = crate::pose::MAX_POS_MM as i32;

    fn total_fill() -> usize {
        fills().iter().map(Vec::len).sum()
    }

    fn voxel_count(db: &Db<Arena>, body: BodyId) -> usize {
        db.read(|r| {
            r.voxels
                .iter()
                .map(|row| row.unwrap())
                .filter(|(k, _)| k.body == body)
                .count()
        })
    }

    struct Counts {
        bodies: usize,
        ports: usize,
        elements: usize,
        voxels: usize,
        baseline: usize,
    }

    fn counts(db: &Db<Arena>) -> Counts {
        db.read(|r| Counts {
            bodies: r.bodies.len().unwrap(),
            ports: r.ports.len().unwrap(),
            elements: r.elements.len().unwrap(),
            voxels: r.voxels.len().unwrap(),
            baseline: r.baseline.len().unwrap(),
        })
    }

    fn stances(db: &Db<Arena>) -> Vec<(BodyId, Stance)> {
        db.read(|r| r.stance.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    #[test]
    fn stance_is_stored_checked_and_reset() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let at = |posture| Stance {
            pos_mm: [300, 0, -2500],
            yaw_mrad: 1500,
            pitch_mrad: 0,
            roll_mrad: -10,
            posture,
        };
        assert!(stances(&db).is_empty());
        // (the readout and bodies, slice 2: the player's is checked, not kept)
        set_stance(&db, PLAYER, at(crate::down::DOWN)).unwrap();
        assert!(stances(&db).is_empty());
        for (why, body, s) in [
            ("an unknown body", 17, at(STANDING)),
            ("a piece id", 1000, at(STANDING)),
            ("posture 9", CLONE, at(9)),
            ("the player's posture 9", PLAYER, at(9)),
            (
                "too far",
                CLONE,
                Stance {
                    pos_mm: [0, 0, EDGE_MM + 1],
                    ..at(STANDING)
                },
            ),
        ] {
            assert!(set_stance(&db, body, s).is_err(), "{why}");
            assert!(stances(&db).is_empty(), "{why}");
        }
        set_stance(&db, CLONE, at(crate::down::RISING)).unwrap();
        assert_eq!(stances(&db), vec![(CLONE, at(crate::down::RISING))]);
        set_stance(&db, CLONE, at(KNEELING)).unwrap();
        assert_eq!(stances(&db), vec![(CLONE, at(KNEELING))]);
        // the same again writes nothing
        let sub = db.read(|r| r.stance.subscribe());
        set_stance(&db, CLONE, at(KNEELING)).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
        // angles are wrapped into one turn; the edge positions are fine
        let turned = Stance {
            pos_mm: [-EDGE_MM, 0, EDGE_MM],
            yaw_mrad: 1500 + 6283,
            ..at(CRUMPLED)
        };
        set_stance(&db, CLONE, turned).unwrap();
        let (_, kept) = &stances(&db)[0];
        assert_eq!(kept.yaw_mrad, 1500);
        assert_eq!(kept.posture, CRUMPLED);
        reset(&db).unwrap();
        assert!(stances(&db).is_empty());
    }

    fn holds_of(db: &Db<Arena>) -> Vec<((BodyId, u8), ItemId)> {
        db.read(|r| r.holds.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    /// Every item but the belts' rolls (blood, slice 2: `bandage`'s own
    /// tests count those) and the stands' pieces (the armour stand, 6d:
    /// `armour`'s own tests count those).
    fn items_of(db: &Db<Arena>) -> Vec<(ItemId, ItemRow)> {
        db.read(|r| r.items.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
            .into_iter()
            .filter(|(_, i)| i.weapon != crate::bandage::ROLL && !matches!(i.at, Place::Stand { .. }))
            // (the bow, ranged slice 1: the bows and arrows are `shot`'s)
            .filter(|(id, _)| *id < crate::shot::FIRST)
            .collect()
    }

    fn spawn_items() -> Vec<(ItemId, ItemRow)> {
        SPAWN_ITEMS
            .iter()
            .map(|(id, weapon, home, at)| {
                (
                    *id,
                    ItemRow {
                        weapon: weapon.to_string(),
                        home: *home,
                        at: at.clone(),
                    },
                )
            })
            .collect()
    }

    /// Stage 3D-3: nine items. The clone holds the round shield (item 8)
    /// in its left hand, its place (6) empty; place 7 holds the kite.
    /// Stage 3E-5: nineteen, the clone's rack's nine copies (11..20) on
    /// places 9..18. The second row: thirty-seven, the nine second-row
    /// weapons on places 18..27 (items 20..28) and their copies on 27..36
    /// (items 29..37).
    #[test]
    fn ten_items_after_spawn_and_after_reset() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let rack = |db: &Db<Arena>| -> Vec<(u8, String)> {
            let mut on: Vec<(u8, String)> = items_of(db)
                .into_iter()
                .filter_map(|(_, row)| match row.at {
                    Place::Rack(p) => Some((p, row.weapon)),
                    _ => None,
                })
                .collect();
            on.sort();
            on
        };
        let want_rack: Vec<(u8, String)> = [
            (1, "mace"),
            (2, "morning-star"),
            (3, "spear"),
            (4, "dagger"),
            (5, "gloves"),
            (7, "kite-shield"),
            (8, "buckler"),
            (9, "broadsword"),
            (10, "mace"),
            (11, "morning-star"),
            (12, "spear"),
            (13, "dagger"),
            (14, "gloves"),
            (15, "round-shield"),
            (16, "kite-shield"),
            (17, "buckler"),
            (18, "scimitar"),
            (19, "falchion"),
            (20, "machete"),
            (21, "katana"),
            (22, "rapier"),
            (23, "zweihander"),
            (24, "executioners-sword"),
            (25, "sledgehammer"),
            (26, "axe"),
            (27, "scimitar"),
            (28, "falchion"),
            (29, "machete"),
            (30, "katana"),
            (31, "rapier"),
            (32, "zweihander"),
            (33, "executioners-sword"),
            (34, "sledgehammer"),
            (35, "axe"),
            (48, "epee"),
            (49, "ice-pick"),
            (50, "pickaxe"),
            (51, "glaive"),
            (52, "colossal-sword"),
            (53, "epee"),
            (54, "ice-pick"),
            (55, "pickaxe"),
            (56, "glaive"),
            (57, "colossal-sword"),
        ]
        .map(|(p, w)| (p, w.to_string()))
        .to_vec();
        assert_eq!(items_of(&db), spawn_items());
        assert_eq!(items_of(&db).len(), 47);
        assert_eq!(
            rack(&db),
            want_rack,
            "places 1-5, 7 and 8 filled, 0 and 6 empty; the clone's rack, 9-17, and both second rows, 18-35, full"
        );
        // place 8 holds item 10, the buckler, at home
        let buckler = |db: &Db<Arena>| db.read(|r| r.items.get(&10)).unwrap();
        let at_home = Some(ItemRow {
            weapon: "buckler".into(),
            home: 8,
            at: Place::Rack(8),
        });
        assert_eq!(buckler(&db), at_home);
        let shield = |db: &Db<Arena>| {
            (
                db.read(|r| r.holds.get(&(CLONE, LEFT))).unwrap(),
                db.read(|r| r.items.get(&8)).unwrap(),
            )
        };
        let held = (
            Some(8),
            Some(ItemRow {
                weapon: "round-shield".into(),
                home: 6,
                at: Place::Held {
                    body: CLONE,
                    hand: LEFT,
                },
            }),
        );
        assert_eq!(shield(&db), held);
        each_item_in_one_place(&db);
        // items moved about, a stray one added: reset puts all ten back
        db.write(|tx| {
            tx.holds.remove(&(PLAYER, RIGHT))?;
            tx.items.update(&1, |i| i.at = Place::Rack(0))?;
            tx.items.update(&3, |i| {
                i.at = Place::Held {
                    body: PLAYER,
                    hand: LEFT,
                }
            })?;
            tx.holds.upsert((PLAYER, LEFT), 3)?;
            if tx.read().items.contains(&10)? {
                tx.items.update(&10, |i| i.at = Place::Floor(4000))?;
            }
            tx.items.upsert(
                99,
                ItemRow {
                    weapon: "dagger".into(),
                    home: -1,
                    at: Place::Floor(5000),
                },
            )
        })
        .unwrap();
        // the clone's shield put home, the kite taken in its place
        put_back_clone_shield(&db).unwrap();
        db.write(|tx| {
            tx.items.update(&9, |i| {
                i.at = Place::Held {
                    body: CLONE,
                    hand: LEFT,
                }
            })?;
            tx.holds.upsert((CLONE, LEFT), 9)
        })
        .unwrap();
        assert_ne!(shield(&db), held);
        assert_ne!(buckler(&db), at_home);
        reset(&db).unwrap();
        assert_eq!(items_of(&db), spawn_items());
        assert_eq!(rack(&db), want_rack);
        assert_eq!(shield(&db), held);
        assert_eq!(buckler(&db), at_home);
        each_item_in_one_place(&db);
        // a reset that changes nothing writes nothing to `items`
        let sub = db.read(|r| r.items.subscribe());
        reset(&db).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
    }

    /// `put_back_clone_shield` does what `put 2 0 home` does: the round
    /// shield on its place, 6, the clone's left hand empty, its sword and
    /// everything else as spawned.
    #[test]
    fn put_back_clone_shield_leaves_the_sword_alone() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let before = items_of(&db);
        put_back_clone_shield(&db).unwrap();
        assert_eq!(
            holds_of(&db),
            vec![((PLAYER, RIGHT), 1), ((CLONE, RIGHT), 2)]
        );
        let after = items_of(&db);
        for ((id, a), (_, b)) in after.iter().zip(&before) {
            if *id == 8 {
                assert_eq!(a.at, Place::Rack(6));
                assert_eq!((a.weapon.as_str(), a.home), ("round-shield", 6));
            } else {
                assert_eq!(a, b, "item {id}");
            }
        }
        each_item_in_one_place(&db);
        // the same as the clone's own put-down
        let put = memory();
        ensure_spawned(&put).unwrap();
        crate::arms::seed(&put).unwrap();
        crate::rack::put(&put, CLONE, LEFT, crate::rack::PutTo::Home, 0).unwrap();
        assert_eq!(holds_of(&put), holds_of(&db));
        assert_eq!(items_of(&put), after);
        // twice changes nothing
        put_back_clone_shield(&db).unwrap();
        assert_eq!(items_of(&db), after);
    }

    /// An item body lying loose, holding item `item`.
    fn drop_item(db: &Db<Arena>, item: ItemId) -> BodyId {
        db.write(|tx| {
            let id = new_body(tx)?;
            let weapon = tx.items.get(&item)?.unwrap().weapon;
            for hand in [LEFT, RIGHT] {
                for body in [PLAYER, CLONE] {
                    if tx.holds.get(&(body, hand))? == Some(item) {
                        tx.holds.remove(&(body, hand))?;
                    }
                }
            }
            tx.items.update(&item, |i| i.at = Place::Floor(id))?;
            tx.pieces.upsert(
                id,
                PieceRow {
                    kind: Kind::Item,
                    origin: CLONE,
                    born_ms: 0,
                    item: weapon,
                    frozen: vec![],
                    vel: [0; 6],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: true,
                },
            )?;
            Ok(id)
        })
        .unwrap()
    }

    #[test]
    fn an_evicted_floor_item_goes_home_or_is_removed() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let at = |db: &Db<Arena>, item| db.read(|r| r.items.get(&item)).unwrap().map(|i| i.at);
        // the mace (home 1) goes back to its place
        let mace = drop_item(&db, 3);
        each_item_in_one_place(&db);
        db.write(|tx| remove_piece(tx, mace)).unwrap();
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        db.read(|r| assert!(r.pieces.get(&mace).unwrap().is_none()));
        each_item_in_one_place(&db);
        // the clone's sword has no home: its row goes
        let sword = drop_item(&db, 2);
        db.write(|tx| remove_piece(tx, sword)).unwrap();
        assert_eq!(at(&db, 2), None);
        // the player's sword (home 0, free) goes home
        let sword = drop_item(&db, 1);
        db.write(|tx| remove_piece(tx, sword)).unwrap();
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        // the spear's home taken by the dagger: the spear's row goes
        let spear = drop_item(&db, 5);
        db.write(|tx| tx.items.update(&6, |i| i.at = Place::Rack(3)))
            .unwrap();
        db.write(|tx| remove_piece(tx, spear)).unwrap();
        assert_eq!(at(&db, 5), None);
        assert_eq!(at(&db, 6), Some(Place::Rack(3)));
        // (the dagger on the spear's place is not a state play reaches,
        // so the full check is not run here)
        // two evictions in one transaction: the second sees the first's
        // return (both would go home to place 1; only one fits)
        db.write(|tx| tx.items.update(&6, |i| i.at = Place::Rack(4)))
            .unwrap();
        each_item_in_one_place(&db);
        let (a, b) = (drop_item(&db, 3), drop_item(&db, 4));
        db.write(|tx| tx.items.update(&4, |i| i.home = 1)).unwrap();
        db.write(|tx| {
            remove_piece(tx, a)?;
            remove_piece(tx, b)
        })
        .unwrap();
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(at(&db, 4), None);
        each_item_in_one_place(&db);
        // a piece that is not an item leaves `items` alone
        let before = items_of(&db);
        let piece = db.write(stored_piece).unwrap();
        db.write(|tx| remove_piece(tx, piece)).unwrap();
        assert_eq!(items_of(&db), before);
    }

    /// Stage 3D-3: and the clone its round shield in its left hand.
    #[test]
    fn both_bodies_hold_a_sword_after_spawn_and_reset() {
        let want = vec![
            ((PLAYER, RIGHT), 1),
            ((CLONE, LEFT), 8),
            ((CLONE, RIGHT), 2),
        ];
        let db = memory();
        ensure_spawned(&db).unwrap();
        assert_eq!(holds_of(&db), want);
        // a stray row goes, a lost one comes back
        db.write(|tx| {
            tx.holds.remove(&(CLONE, RIGHT))?;
            tx.holds.upsert((PLAYER, LEFT), 6)
        })
        .unwrap();
        reset(&db).unwrap();
        assert_eq!(holds_of(&db), want);
        // a reset that changes nothing writes nothing to `holds`
        let sub = db.read(|r| r.holds.subscribe());
        reset(&db).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
    }

    #[test]
    fn spawn_writes_everything() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let expected = total_fill();
        assert_eq!(voxel_count(&db, PLAYER), expected);
        db.read(|r| {
            let baseline: Vec<((BodyId, u8, Tissue), u32)> =
                r.baseline.iter().map(|row| row.unwrap()).collect();
            let sum: u32 = baseline.iter().map(|(_, n)| n).sum();
            assert_eq!(sum as usize, expected);
            assert_eq!(r.ports.len().unwrap(), 30);
            for (key, n) in &baseline {
                assert_eq!(r.intact.get(key).unwrap(), Some(i64::from(*n)), "{key:?}");
            }
            assert_eq!(r.intact.iter().count(), baseline.len());
            let row = r.bodies.get(&PLAYER).unwrap().unwrap();
            assert_eq!(row.name, "player");
            assert_eq!(PARTS[row.root as usize].id, "torso");
            assert!(r.elements.len().unwrap() > 0);
        });
    }

    #[test]
    fn spawn_replaces() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let once = counts(&db);
        spawn(&db, PLAYER, "player").unwrap();
        let twice = counts(&db);
        assert_eq!(
            (
                twice.bodies,
                twice.ports,
                twice.elements,
                twice.voxels,
                twice.baseline
            ),
            (
                once.bodies,
                once.ports,
                once.elements,
                once.voxels,
                once.baseline
            )
        );
    }

    #[test]
    fn spawn_leaves_other_bodies_alone() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        spawn(&db, CLONE, "clone").unwrap();
        spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        assert_eq!(voxel_count(&db, PLAYER), total_fill());
    }

    #[test]
    fn ensure_spawned_is_idempotent() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        // damage one voxel: a second spawn would restore it
        let (key, _) = db.read(|r| r.voxels.iter().next().unwrap().unwrap());
        db.write(|tx| tx.voxels.update(&key, |v| v.state = VoxelState::Crushed))
            .unwrap();
        ensure_spawned(&db).unwrap();
        db.read(|r| {
            assert_eq!(r.bodies.len().unwrap(), 2);
            assert_eq!(
                r.voxels.get(&key).unwrap().unwrap().state,
                VoxelState::Crushed
            );
        });
        assert_eq!(counts(&db).voxels, 2 * total_fill());
    }

    /// One commit restores what was damaged, on both bodies, and nothing
    /// else changes.
    #[test]
    fn reset_restores_both_bodies_in_one_commit() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let fresh: Vec<_> = db.read(|r| r.voxels.iter().map(|v| v.unwrap()).collect());
        let (gone, crushed) = (fresh[10].0.clone(), fresh[fresh.len() - 10].0.clone());
        assert_eq!((gone.body, crushed.body), (PLAYER, CLONE));
        db.write(|tx| {
            tx.voxels.remove(&gone)?;
            tx.voxels
                .update(&crushed, |v| v.state = VoxelState::Crushed)?;
            tx.signal.upsert((CLONE, 5), false)
        })
        .unwrap();
        let sub = db.read(|r| r.voxels.subscribe());
        reset(&db).unwrap();
        let commit = sub.try_recv().unwrap().expect("a commit");
        let keys: Vec<_> = commit.changes.iter().map(|(k, _)| k.clone()).collect();
        assert_eq!(keys, vec![gone, crushed]);
        assert!(sub.try_recv().unwrap().is_none());
        let after: Vec<_> = db.read(|r| r.voxels.iter().map(|v| v.unwrap()).collect());
        assert_eq!(after, fresh);
        db.read(|r| assert_eq!(r.signal.get(&(CLONE, 5)).unwrap(), Some(true)));
    }

    #[test]
    fn reset_removes_pieces() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        db.write(|tx| {
            let id = new_body(tx)?;
            tx.pieces.upsert(
                id,
                PieceRow {
                    kind: Kind::Piece,
                    origin: CLONE,
                    born_ms: 0,
                    item: String::new(),
                    frozen: vec![],
                    vel: [0; 6],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: true,
                },
            )?;
            tx.bodies.upsert(
                id,
                BodyRow {
                    name: "piece".into(),
                    root: 0,
                },
            )?;
            for x in 0..3 {
                tx.voxels.upsert(
                    VoxelKey {
                        body: id,
                        part: 0,
                        x,
                        y: 0,
                        z: 0,
                    },
                    VoxelRow {
                        tissue: Tissue::Bone,
                        state: VoxelState::Intact,
                        mark: 0,
                    },
                )?;
            }
            tx.baseline.upsert((id, 0, Tissue::Bone), 3)?;
            tx.signal.upsert((id, 0), true)
        })
        .unwrap();
        reset(&db).unwrap();
        db.read(|r| {
            assert_eq!(r.pieces.len().unwrap(), 0);
            assert_eq!(r.bodies.len().unwrap(), 2);
            assert!(r.voxels.iter().all(|v| v.unwrap().0.body < FIRST_PIECE));
            assert!(r.baseline.iter().all(|v| v.unwrap().0.0 < FIRST_PIECE));
            assert!(r.signal.iter().all(|v| v.unwrap().0.0 < FIRST_PIECE));
        });
        assert_eq!(voxel_count(&db, PLAYER), total_fill());
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        assert_eq!(voxel_count(&db, FIRST_PIECE), 0);
    }

    /// A piece with a `bodies` row, three voxels and a `pieces` row.
    fn stored_piece(tx: &mut ArenaWrite<'_>) -> fold3::Result<BodyId> {
        let id = new_body(tx)?;
        tx.pieces.upsert(
            id,
            PieceRow {
                kind: Kind::Piece,
                origin: CLONE,
                born_ms: 0,
                item: String::new(),
                frozen: vec![],
                vel: [0; 6],
                at: [0, 0, 0, 0, 0, 0, 10000],
                rested: true,
            },
        )?;
        tx.bodies.upsert(
            id,
            BodyRow {
                name: "piece".into(),
                root: 0,
            },
        )?;
        for x in 0..3 {
            tx.voxels.upsert(
                VoxelKey {
                    body: id,
                    part: 0,
                    x,
                    y: 0,
                    z: 0,
                },
                VoxelRow {
                    tissue: Tissue::Bone,
                    state: VoxelState::Intact,
                    mark: 0,
                },
            )?;
        }
        Ok(id)
    }

    #[test]
    fn removing_a_body_removes_its_eye_baselines() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let eyes_of = |db: &Db<Arena>, body: BodyId| -> Vec<((BodyId, u8, Tissue), u32)> {
            db.read(|r| {
                r.baseline
                    .iter()
                    .map(|row| row.unwrap())
                    .filter(|((b, _, t), _)| *b == body && schema::eye_of(*t).is_some())
                    .collect()
            })
        };
        let head = crate::anatomy::HEAD;
        for body in [PLAYER, CLONE] {
            assert_eq!(
                eyes_of(&db, body),
                vec![
                    ((body, head, Tissue::EyeLeft), 2),
                    ((body, head, Tissue::EyeRight), 2)
                ]
            );
        }
        // a piece with eye baselines under the first and the last part
        let piece = db
            .write(|tx| {
                let id = stored_piece(tx)?;
                tx.baseline.upsert((id, 0, Tissue::EyeLeft), 4)?;
                tx.baseline.upsert((id, PartIx::MAX, Tissue::EyeRight), 4)?;
                Ok(id)
            })
            .unwrap();
        assert_eq!(eyes_of(&db, piece).len(), 2);
        db.write(|tx| remove_piece(tx, piece)).unwrap();
        assert_eq!(eyes_of(&db, piece), vec![]);
        // a reset writes the eyes back fresh
        reset(&db).unwrap();
        assert_eq!(eyes_of(&db, CLONE).len(), 2);
    }

    #[test]
    fn remove_piece_removes_only_that_piece() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let (a, b) = db
            .write(|tx| Ok((stored_piece(tx)?, stored_piece(tx)?)))
            .unwrap();
        assert_eq!((a, b), (FIRST_PIECE, FIRST_PIECE + 1));
        db.write(|tx| remove_piece(tx, a)).unwrap();
        db.read(|r| {
            assert_eq!(r.pieces.get(&a).unwrap(), None);
            assert_eq!(r.bodies.get(&a).unwrap(), None);
            assert!(r.pieces.get(&b).unwrap().is_some());
            assert!(r.bodies.get(&b).unwrap().is_some());
        });
        assert_eq!(voxel_count(&db, a), 0);
        assert_eq!(voxel_count(&db, b), 3);
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        // the id is not handed out again
        assert_eq!(db.write(new_body).unwrap(), FIRST_PIECE + 2);
    }

    /// A piece that is moving: not rested, a velocity, at the identity.
    fn moving_piece(db: &Db<Arena>, kind: Kind) -> BodyId {
        db.write(|tx| {
            let id = stored_piece(tx)?;
            tx.pieces.update(&id, |p| {
                p.kind = kind;
                p.rested = false;
                p.vel = [1, 2, 3, 4, 5, 6];
            })?;
            Ok(id)
        })
        .unwrap()
    }

    #[test]
    fn rest_is_stored_and_checked() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let id = moving_piece(&db, Kind::Piece);
        let pieces = |db: &Db<Arena>| {
            db.read(|r| r.pieces.iter().collect::<fold3::Result<Vec<_>>>())
                .unwrap()
        };
        let before = pieces(&db);
        let sub = db.read(|r| r.pieces.subscribe());
        let here = [10, 20, 30, 0, 7071, 0, 7071];
        for (why, body, at) in [
            ("unknown id", 5555, here),
            ("not a piece", CLONE, here),
            ("zero quaternion", id, [10, 20, 30, 0, 0, 0, 0]),
            ("too far", id, [EDGE_MM + 1, 20, 30, 0, 0, 0, 10000]),
            ("too far below", id, [10, -(EDGE_MM + 1), 30, 0, 0, 0, 10000]),
        ] {
            let err = set_rest(&db, body, at).expect_err(why);
            assert!(!err.is_empty() && err.len() < 200, "{why}: {err}");
            assert_eq!(pieces(&db), before, "{why}");
        }
        assert!(
            sub.try_recv().unwrap().is_none(),
            "a refusal writes nothing"
        );

        // the edge of the arena is allowed
        set_rest(&db, id, [EDGE_MM, 20, -EDGE_MM, 0, 7071, 0, 7071]).unwrap();
        set_rest(&db, id, here).unwrap();
        let row = db.read(|r| r.pieces.get(&id)).unwrap().unwrap();
        assert_eq!(row.at, here);
        assert!(row.rested);
        assert_eq!(
            row.vel,
            [1, 2, 3, 4, 5, 6],
            "the velocity is left as it was"
        );
        while sub.try_recv().unwrap().is_some() {}
        // the same rest again writes nothing
        set_rest(&db, id, here).unwrap();
        assert!(sub.try_recv().unwrap().is_none());

        // an item rests the same way
        let item = moving_piece(&db, Kind::Item);
        set_rest(&db, item, here).unwrap();
        let row = db.read(|r| r.pieces.get(&item)).unwrap().unwrap();
        assert!(row.rested && row.at == here);
    }

    /// (Bodies, slice 1) A ragdoll's rest stores its folded pose as the
    /// piece's frozen ints, clamped inside the joints' limits; a pose out of
    /// range, or one for an item, is refused with nothing written; a rest
    /// without a pose keeps the frozen pose it had.
    #[test]
    fn a_rest_keeps_the_folded_pose() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let id = moving_piece(&db, Kind::Piece);
        let here = [10, 20, 30, 0, 0, 0, 10000];
        let mut folded = Pose::rest([100, 200, 300], 500);
        folded.angles_cdeg[0] = 3000;
        folded.angles_cdeg[3] = 99_999; // past its limit: clamped
        set_rest_posed(&db, id, here, Some(&folded)).unwrap();
        let row = db.read(|r| r.pieces.get(&id)).unwrap().unwrap();
        assert_eq!(row.frozen, folded.clamped().ints());
        assert!(row.frozen[7 + 3] < 99_999);
        assert!(row.rested && row.at == here);
        set_rest(&db, id, here).unwrap();
        assert_eq!(db.read(|r| r.pieces.get(&id)).unwrap().unwrap().frozen, folded.clamped().ints());

        let before = db.read(|r| r.pieces.get(&id)).unwrap();
        let far = Pose { pos_mm: [EDGE_MM + 1, 0, 0], ..folded };
        assert!(set_rest_posed(&db, id, here, Some(&far)).is_err());
        assert_eq!(db.read(|r| r.pieces.get(&id)).unwrap(), before);
        let item = moving_piece(&db, Kind::Item);
        assert!(set_rest_posed(&db, item, here, Some(&folded)).is_err());
    }

    #[derive(Debug)]
    struct NotNow;
    impl std::fmt::Display for NotNow {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("not now")
        }
    }
    impl std::error::Error for NotNow {}

    #[test]
    fn an_id_taken_in_a_refused_transaction_is_not_consumed() {
        let db = memory();
        let refused = db.write(|tx| -> fold3::Result<()> {
            assert_eq!(new_body(tx)?, FIRST_PIECE);
            Err(fold3::Error::reject(NotNow))
        });
        assert!(refused.is_err());
        assert_eq!(db.write(new_body).unwrap(), FIRST_PIECE);
    }

    #[test]
    fn ids_run_out_rather_than_wrap() {
        let db = memory();
        db.write(|tx| tx.next_body.set(u32::MAX)).unwrap();
        assert!(db.write(new_body).is_err());
        db.read(|r| assert_eq!(r.next_body.get().unwrap(), Some(u32::MAX)));
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("duel-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn survives_reopen() {
        let dir = temp_dir("reopen");
        let path = dir.to_str().unwrap();
        let db = schema::open(path).unwrap();
        ensure_spawned(&db).unwrap();
        tuning::set(&db, "move.sv_gravity", 20000).unwrap();
        let voxels = counts(&db).voxels;
        db.close().unwrap();

        let db = schema::open(path).unwrap();
        ensure_spawned(&db).unwrap();
        let after = counts(&db);
        assert_eq!(after.bodies, 2);
        assert_eq!(after.voxels, voxels);
        let gravity = tuning::effective(&db)
            .unwrap()
            .into_iter()
            .find(|(k, _)| k == "move.sv_gravity")
            .unwrap()
            .1;
        assert_eq!(gravity, 20000);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_store_is_reported() {
        let dir = temp_dir("stale");
        std::fs::create_dir_all(&dir).unwrap();
        // fold3 reads its manifest first when opening a directory
        std::fs::write(
            dir.join("MANIFEST"),
            [0xff, 0xfe, 0x00, 0x13, 0x37, 0x80, 0x81],
        )
        .unwrap();
        let opened = schema::open(dir.to_str().unwrap());
        assert!(opened.is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn member<'a>(json: &'a Json, key: &str) -> &'a Json {
        let Json::Obj(members) = json else {
            panic!("{key}: not an object")
        };
        &members
            .iter()
            .find(|(k, _)| k == key)
            .unwrap_or_else(|| panic!("no {key}"))
            .1
    }

    #[test]
    fn export_rejects_a_corrupt_body() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        // a one-sided port: torso.top still points at the neck, neck.bottom is gone
        let neck = crate::anatomy::part_ix("neck").unwrap();
        db.write(|tx| tx.ports.remove(&(PLAYER, neck, side_index(Side::Bottom))))
            .unwrap();
        let err = export(&db, PLAYER).unwrap_err();
        let invalid = err
            .rejected::<InvalidBody>()
            .expect("an InvalidBody rejection");
        assert_eq!(invalid.body, PLAYER);
        assert!(!invalid.problems.is_empty());

        // an element in a part that does not exist
        db.write(|tx| {
            let row = ElementRow {
                kind: "tissue".into(),
                ty: "skin".into(),
                id: "skin".into(),
            };
            tx.elements.upsert((CLONE, 99, 0), row)?;
            tx.bodies.upsert(
                CLONE,
                BodyRow {
                    name: "clone".into(),
                    root: 2,
                },
            )
        })
        .unwrap();
        assert!(
            export(&db, CLONE)
                .unwrap_err()
                .rejected::<InvalidBody>()
                .is_some()
        );
    }

    #[test]
    fn export_is_valid_paperdoll() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let doc = export(&db, PLAYER).unwrap().expect("player exists");
        assert_eq!(export(&db, CLONE).unwrap(), None);

        // each tissue element's data is its baseline count, all intact
        let Json::Obj(vessels) = member(member(&doc, "body"), "vessels") else {
            panic!("vessels")
        };
        assert_eq!(vessels.len(), 16);
        let mut seen = 0;
        db.read(|r| {
            for (vessel, v) in vessels {
                let ix = crate::anatomy::part_ix(vessel).unwrap();
                let Json::Arr(contains) = member(v, "contains") else {
                    panic!("contains")
                };
                for e in contains {
                    let Json::Str(ty) = member(e, "type") else {
                        panic!("type")
                    };
                    let tissue = tissue_named(ty).unwrap();
                    let n = r.baseline.get(&(PLAYER, ix, tissue)).unwrap().unwrap();
                    let n = Json::Int(n.into());
                    let want = Json::Obj(vec![("integrity".into(), n.clone()), ("max".into(), n)]);
                    assert_eq!(member(e, "data"), &want, "{vessel}/{ty}");
                    seen += 1;
                }
            }
            assert_eq!(seen, r.baseline.len().unwrap());
        });

        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let schema = root.join(".reference/paperdoll/schema/paper-doll-v3.schema.json");
        if !schema.exists() {
            println!("skipping schema check: .reference/ is absent");
            return;
        }
        let file = std::env::temp_dir().join(format!("duel-export-{}.json", std::process::id()));
        std::fs::write(&file, doc.to_string()).unwrap();
        let output = std::process::Command::new("node")
            .arg(root.join("crates/paperdoll/tests/schema.mjs"))
            .arg(&file)
            .output()
            .expect("node is required for the schema check");
        let _ = std::fs::remove_file(&file);
        assert!(
            output.status.success(),
            "schema check failed: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}
