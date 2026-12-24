//! The weapon rack, the swap and the put-down: hold E by a weapon on the
//! rack or on the floor and it is taken into a hand, giving up what that
//! hand held; or a hand's item is put down at its home or at the feet. Each
//! in one transaction.

use fold3::schema::Db;

use crate::arms;
use crate::bodies::{self, LEFT, RIGHT};
#[cfg(test)]
use crate::bodies::{CLONE, PLAYER};
use crate::caps;
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, BodyId, ItemId, ItemRow, Moving, Place, RACK_PLACES, Weapon,
};
use crate::strike;

/// The most `swap` messages one connection may send in a second.
pub const SWAPS_PER_SECOND: u32 = 4;

/// What a swap takes: the item on a rack place, or the item lying as a
/// loose item body.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Take {
    Rack(u8),
    Floor(BodyId),
}

/// Is `weapon` worn rather than held (the gloves): it has a soft zone.
pub fn is_worn(weapon: &Weapon) -> bool {
    weapon.zones.iter().any(|z| z.soft)
}

/// The most `grip` messages one connection may send in a second (as
/// `swap`).
pub const GRIPS_PER_SECOND: u32 = SWAPS_PER_SECOND;

/// [`bodies::has_grip`] read as committed in `r`, for `body`: today's
/// grips, and one hand on a great weapon its push unlocks (stats and
/// builds, 1c: [`crate::build::unlocks`]; never for a default body).
fn has_grip(r: &ArenaRead<'_>, body: BodyId, name: &str, weapon: &Weapon, grip: u8) -> fold3::Result<bool> {
    if bodies::has_grip(name, Some(weapon), grip, |k| Ok(r.attacks.get(k)?.is_some()))? {
        return Ok(true);
    }
    Ok(grip == 1 && crate::build::unlocks(r, body, name)?)
}

/// Where a taken `weapon` (named `name`) goes, given whether it has its
/// other grip (`other`), which hands grasp (`left`, `right`), what each
/// hand holds (`held`, indexed by `LEFT` and `RIGHT`) and the hand asked
/// for (`asked`; stage 3D-1, calls 5 and 8):
///
/// - a hand asked for must grasp (whatever is taken);
/// - worn (the gloves): on both hands, giving up everything held; one
///   grasping hand is enough;
/// - the hand it goes to: the one asked for; with none asked, an empty
///   grasping hand, the right first, else the right if it grasps, else the
///   left;
/// - what that hand holds is given up: one weapon in both hands whole,
///   except that a named hand keeps it in the other hand in its one-handed
///   grip when it has one (and that hand grasps); worn gloves whole; what
///   the other hand holds stays;
/// - a two-handed weapon is held in both (at `RIGHT`, as
///   `bodies::move_item` stores it) when both hands grasp and the other
///   hand is free; otherwise one-handed in its hand when it has that grip,
///   else refused: `the other hand is not free` when both grasp, `both
///   hands must grasp to take the <name>` when not.
///
/// Otherwise the refusal's text: `hand <h> cannot grasp the <name>`,
/// `neither hand can take the <name>` (the gloves), `neither hand can
/// grasp the <name>`.
pub(crate) fn hand_for(
    name: &str,
    weapon: &Weapon,
    other: bool,
    left: bool,
    right: bool,
    held: [Option<InHand>; 2],
    asked: Option<u8>,
) -> Result<Placed, String> {
    let two = weapon.hands >= 2;
    let grasps = |hand: u8| if hand == LEFT { left } else { right };
    if let Some(hand) = asked {
        if hand > RIGHT {
            return Err(format!("there is no hand {hand}"));
        }
        if !grasps(hand) {
            return Err(format!("hand {hand} cannot grasp the {name}"));
        }
    }
    if is_worn(weapon) {
        if !(left || right) {
            return Err(format!("neither hand can take the {name}"));
        }
        let mut give_up = Vec::new();
        for item in held.iter().flatten().map(|h| h.item) {
            if !give_up.contains(&item) {
                give_up.push(item);
            }
        }
        return Ok(Placed {
            hand: RIGHT,
            grip: 2,
            worn: true,
            give_up,
            regrip: None,
        });
    }
    let to = match asked {
        Some(hand) => hand,
        None => {
            if two && !other && !(left && right) {
                return Err(format!("both hands must grasp to take the {name}"));
            }
            if !(left || right) {
                return Err(format!("neither hand can grasp the {name}"));
            }
            [RIGHT, LEFT]
                .into_iter()
                .find(|&h| grasps(h) && held[h as usize].is_none())
                .unwrap_or(if right { RIGHT } else { LEFT })
        }
    };
    let o = RIGHT - to;
    let mut give_up = Vec::new();
    let mut regrip = None;
    // whether the other hand still holds something once `to` is cleared
    let other_full = match held[to as usize] {
        Some(h) if h.both => {
            if asked.is_some() && !h.worn && h.one && grasps(o) {
                regrip = Some((h.item, o));
                true
            } else {
                give_up.push(h.item);
                false
            }
        }
        Some(h) => {
            give_up.push(h.item);
            held[o as usize].is_some()
        }
        None => held[o as usize].is_some(),
    };
    let (hand, grip) = if two && left && right && !other_full {
        (RIGHT, 2)
    } else if two && !other {
        return Err(if left && right {
            "the other hand is not free".to_string()
        } else {
            format!("both hands must grasp to take the {name}")
        });
    } else {
        (to, 1)
    };
    Ok(Placed {
        hand,
        grip,
        worn: false,
        give_up,
        regrip,
    })
}

/// What one hand of a body holds, as a take sees it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct InHand {
    pub item: ItemId,
    /// The same item is in the other hand too: a two-handed grip, or worn.
    pub both: bool,
    /// Worn (the gloves).
    pub worn: bool,
    /// Its weapon has a one-handed grip.
    pub one: bool,
}

/// Where a take puts the taken item, and what it does with what the hands
/// held ([`hand_for`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Placed {
    /// The hand it is held at: `RIGHT` for a two-handed grip (as
    /// `bodies::move_item` stores it) and when worn.
    pub hand: u8,
    /// 1 or 2 hands; 2 when worn.
    pub grip: u8,
    /// Worn (the gloves), on both hands.
    pub worn: bool,
    /// The items given up, each once, the left hand's first.
    pub give_up: Vec<ItemId>,
    /// A weapon held in two hands that stays in the other hand, in its
    /// one-handed grip: (item, the hand it stays in).
    pub regrip: Option<(ItemId, u8)>,
}

/// Where a put-down sends the item in a hand: its own rack place (the
/// feet when it has none or it is taken), or the feet.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PutTo {
    Home,
    Feet,
}

/// A swap refused, with its reason.
#[derive(Debug)]
pub(crate) struct Refused(pub(crate) String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

/// `body` takes the item at `take` into its hand `hand` (0 left, 1 right)
/// or, with none named, into an empty hand, the right first (stage 3D-1,
/// calls 5, 7 and 8), in one transaction (`holds`, `items` and `pieces`
/// change together). Which hand, what is given up and what stays is
/// [`hand_for`]'s: in short, only that hand's item is given up (one weapon
/// in both hands whole with no hand named; kept one-handed in the other
/// hand with one named, when it has that grip), the gloves give up both
/// hands, and a two-handed weapon beside a full hand is held one-handed or
/// refused. Taken from the floor, its item body is removed (the item is
/// not sent home).
///
/// Each item given up, taken at the rack, goes to its own home rack place;
/// taken from the floor, or with no home (or its home taken), it is put on
/// the floor as a new item body at the identity transform, which the
/// browser puts at the body's feet and reports the rest of. Neither the
/// guard, the clash record nor the wind is touched.
///
/// Refused, with nothing written, when: `body` is neither the player nor
/// the clone; `body` is dead or unconscious (the texts `grip` uses); the
/// place is not on the rack, or empty; the floor id is not an item body;
/// the body has not recovered from its last strike
/// ([`strike::recovered_at`]); its last stow or draw is still being made
/// (`body <b> is still stowing or drawing for <n> ms`, stage 3D-4: one rule
/// for the whole body, as `stow`, `draw` and `grip` have it); the hands
/// cannot take it ([`hand_for`]'s texts).
///
/// A stowed item (stage 3D-4) is in no hand: a take never gives it up,
/// moves it or counts it; it swaps with a hand exactly as with nothing
/// stowed.
pub fn swap(
    db: &Db<Arena>,
    body: BodyId,
    take: Take,
    hand: Option<u8>,
    now_ms: u64,
) -> Result<(), String> {
    if !bodies::is_fighter(body) {
        return Err(format!(
            "only a fighter swaps, not body {body}"
        ));
    }
    if let Take::Rack(place) = take
        && place >= RACK_PLACES
    {
        return Err(format!("there is no rack place {place}"));
    }
    db.write(|tx| {
        let r = tx.read();
        let (_, alive) = caps::read(&r, body)?;
        if alive & (1 << caps::ALIVE) == 0 {
            return refuse(format!("body {body} is dead"));
        }
        if alive & (1 << caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} is unconscious"));
        }
        let (taken, taken_row) = match take {
            Take::Rack(place) => match bodies::item_at(tx, &Place::Rack(place))? {
                Some(found) => found,
                None => return refuse(format!("rack place {place} is empty")),
            },
            Take::Floor(id) => {
                match r.pieces.get(&id)? {
                    Some(p) if p.kind == crate::schema::Kind::Item => {}
                    Some(_) => return refuse(format!("body {id} is not an item")),
                    None => return refuse(format!("there is no item body {id}")),
                }
                match bodies::item_on_floor(tx, id)? {
                    // (items as matter, slice 2a: what broke off a weapon
                    // is not a weapon)
                    Some((_, row)) if row.weapon == crate::items::DEBRIS => {
                        return refuse(format!("body {id} is debris"));
                    }
                    Some(found) => found,
                    None => return refuse(format!("no item lies as body {id}")),
                }
            }
        };
        if let Some(ready) = strike::recovered_at(&r, body, now_ms)?
            && now_ms < ready
        {
            return refuse(format!(
                "body {body} is still recovering for {} ms",
                ready - now_ms
            ));
        }
        // (stage 3D-4: nor while a stow or draw is being made, as `grip`)
        still_moving(&r, body, now_ms)?;
        // (blood, slice 2: a bandage roll goes on the belt, `pick`)
        if taken_row.weapon == crate::bandage::ROLL {
            return refuse("a roll goes on the belt, not in the hand".into());
        }
        // (the gun range: a magazine or a speedloader goes in the chest
        // rig's first free pouch, its rounds with it; no hand changes)
        if crate::gun::is_mag(&taken_row.weapon) {
            let rig = crate::gun::rig_of(&r, body)?;
            let free = (crate::gun::RIG_FIRST..crate::gun::RIG_FIRST + crate::gun::RIG).find(|s| !rig.iter().any(|(t, ..)| t == s));
            let Some(slot) = free else {
                return refuse("the chest rig is full".into());
            };
            if let Take::Floor(id) = take {
                bodies::remove_loose(tx, id)?;
            }
            return bodies::move_item(tx, taken, Place::Belt { body, slot });
        }
        // (Shellshock: an ammo box lying about the yard makes the held
        // gun's spares whole, and goes; no hand changes)
        if taken_row.weapon == crate::strew::AMMO_BOX {
            let guns = crate::gun::both(tx, body)?;
            if guns.is_empty() {
                return refuse("hold a gun to take rounds for it".into());
            }
            if guns.iter().all(|(.., g)| g.battery) {
                return refuse("that gun charges itself".into());
            }
            let mut n = 0;
            for (gun, ..) in guns {
                n += crate::gun::top_up(tx, gun)?;
            }
            if n == 0 {
                return refuse("your gun's spares are full".into());
            }
            if let Take::Floor(id) = take {
                bodies::remove_loose(tx, id)?;
            }
            tx.items.remove(&taken)?;
            return crate::items::forget(tx, taken);
        }
        let Some(weapon) = r.weapons.get(&taken_row.weapon)? else {
            return refuse(format!("there is no weapon {:?}", taken_row.weapon));
        };
        let (_, held) = caps::read(&r, body)?;
        let grasps = |cap: u8| held & (1 << cap) != 0;
        let (left, right) = (grasps(caps::GRASP_LEFT), grasps(caps::GRASP_RIGHT));
        let other = has_grip(
            &r,
            body,
            &taken_row.weapon,
            &weapon,
            arms::other_grip(weapon.hands),
        )?;
        let in_hands = in_hands(tx, body)?;
        let placed = match hand_for(
            &taken_row.weapon,
            &weapon,
            other,
            left,
            right,
            in_hands,
            hand,
        ) {
            Ok(placed) => placed,
            Err(why) => return refuse(why),
        };
        // Take first: it writes only its own hands' rows, then a weapon kept
        // in the other hand is regripped, then each item given up removes
        // the rows still its own, so no `holds` key is removed and written
        // again (a left-hand take leaves the old item's RIGHT row to be
        // removed with it).
        if let Take::Floor(id) = take {
            bodies::remove_loose(tx, id)?;
        }
        if placed.worn {
            bodies::move_item(tx, taken, Place::Worn { body })?;
        } else {
            bodies::set_grip(tx, body, taken, placed.grip, placed.hand)?;
        }
        if let Some((item, hand)) = placed.regrip {
            bodies::set_grip(tx, body, item, 1, hand)?;
        }
        for item in placed.give_up {
            let to = match take {
                Take::Rack(_) => PutTo::Home,
                Take::Floor(_) => PutTo::Feet,
            };
            give_up(tx, body, item, to, now_ms)?;
        }
        Ok(())
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not swap: {e}"),
    })
}

/// What each hand of `body` holds (indexed by `LEFT` and `RIGHT`), read
/// with this transaction's writes. A hold whose item row is missing counts
/// as a one-handed item in that hand alone.
fn in_hands(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<[Option<InHand>; 2]> {
    let left = tx.holds.get(&(body, LEFT))?;
    let right = tx.holds.get(&(body, RIGHT))?;
    let mut out = [None; 2];
    for (hand, item) in [(LEFT, left), (RIGHT, right)] {
        let Some(item) = item else { continue };
        let row = tx.items.get(&item)?;
        let worn = matches!(
            row,
            Some(ItemRow {
                at: Place::Worn { .. },
                ..
            })
        );
        let one = match &row {
            Some(row) => {
                let weapon = tx.weapons.get(&row.weapon)?;
                bodies::has_grip(&row.weapon, weapon.as_ref(), 1, |k| {
                    Ok(tx.attacks.get(k)?.is_some())
                })? || crate::build::unlocks(&tx.read(), body, &row.weapon)?
            }
            None => true,
        };
        out[hand as usize] = Some(InHand {
            item,
            both: left.is_some() && left == right,
            worn,
            one,
        });
    }
    Ok(out)
}

/// Give up `item`, held or worn by `body`: to its own rack place
/// (`PutTo::Home`; the feet when it has none or the place is taken) or to
/// the feet (`PutTo::Feet`): a new item body at the identity transform,
/// which the browser places and reports the rest of. Every `holds` row of
/// `body` still naming it goes. A stale hold (no item row, or the row says
/// it is elsewhere) just has its rows removed.
pub(crate) fn give_up(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    item: ItemId,
    to: PutTo,
    now_ms: u64,
) -> fold3::Result<()> {
    let row = tx.items.get(&item)?.filter(
        |row| matches!(row.at, Place::Held { body: b, .. } | Place::Worn { body: b } if b == body),
    );
    let Some(row) = row else {
        for hand in [LEFT, RIGHT] {
            if tx.holds.get(&(body, hand))? == Some(item) {
                tx.holds.remove(&(body, hand))?;
            }
        }
        return Ok(());
    };
    let home = match to {
        PutTo::Home => bodies::free_home(&row, &bodies::rack_taken(tx)?),
        PutTo::Feet => None,
    };
    match home {
        Some(place) => bodies::move_item(tx, item, Place::Rack(place)),
        None => bodies::put_on_floor(tx, item, body, now_ms, [0; 6]).map(|_| ()),
    }
}

/// `body` puts down what its hand `hand` holds (stage 3D-1, call 6), in
/// one transaction: `PutTo::Home` to its own rack place, or the feet when
/// it has none or the place is taken; `PutTo::Feet` to the feet. The
/// gloves are put down from either hand (both of them); a weapon held in
/// two hands is put down whole from either hand. The guard, the clash
/// record and the wind are not touched.
///
/// Refused, with nothing written, in this order: `body` is neither the
/// player nor the clone; `hand` is not 0 or 1; `body` is dead or
/// unconscious (`swap`'s texts); the hand holds nothing; the body has not
/// recovered from its last strike ([`strike::recovered_at`]); its last stow
/// or draw is still being made (stage 3D-4, `swap`'s text). A stowed item
/// is in no hand and is never put down.
pub fn put(db: &Db<Arena>, body: BodyId, hand: u8, to: PutTo, now_ms: u64) -> Result<(), String> {
    if !bodies::is_fighter(body) {
        return Err(format!(
            "only a fighter puts down, not body {body}"
        ));
    }
    if hand > RIGHT {
        return Err(format!("there is no hand {hand}"));
    }
    db.write(|tx| {
        let r = tx.read();
        let (_, alive) = caps::read(&r, body)?;
        if alive & (1 << caps::ALIVE) == 0 {
            return refuse(format!("body {body} is dead"));
        }
        if alive & (1 << caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} is unconscious"));
        }
        let Some(item) = tx.holds.get(&(body, hand))? else {
            return refuse(format!("hand {hand} holds nothing"));
        };
        if let Some(ready) = strike::recovered_at(&r, body, now_ms)?
            && now_ms < ready
        {
            return refuse(format!(
                "body {body} is still recovering for {} ms",
                ready - now_ms
            ));
        }
        still_moving(&r, body, now_ms)?;
        give_up(tx, body, item, to, now_ms)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not put down: {e}"),
    })
}

/// The item `body` has stowed (stage 3D-4), read with this transaction's
/// writes.
fn stowed_of(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    bodies::item_at(tx, &Place::Stowed { body })
}

/// The bow on `body`'s back (the bow, the change-over), read with this
/// transaction's writes.
fn back_of(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, ItemRow)>> {
    bodies::item_at(tx, &Place::OnBack { body })
}

/// The bow on the back taken into both of `body`'s hands (the change-over):
/// both must grasp and be empty.
fn bow_to_hands(tx: &mut ArenaWrite<'_>, body: BodyId, bow: ItemId) -> fold3::Result<()> {
    let (_, held) = caps::read(&tx.read(), body)?;
    if held & (1 << caps::GRASP_LEFT) == 0 || held & (1 << caps::GRASP_RIGHT) == 0 {
        return refuse("the bow needs both hands".into());
    }
    if tx.holds.get(&(body, LEFT))?.is_some() || tx.holds.get(&(body, RIGHT))?.is_some() {
        return refuse("the other hand is not free".into());
    }
    bodies::set_grip(tx, body, bow, 2, RIGHT)
}

/// `body`'s stowed `item` (of `row`) drawn into its empty hand `hand`, as a
/// take into that hand holds it ([`hand_for`]). Returns the hand busy with
/// it (2 for both).
pub(crate) fn draw_into(tx: &mut ArenaWrite<'_>, body: BodyId, hand: u8, item: ItemId, row: &ItemRow) -> fold3::Result<u8> {
    let r = tx.read();
    let Some(weapon) = r.weapons.get(&row.weapon)? else {
        return refuse(format!("there is no weapon {:?}", row.weapon));
    };
    let (_, held) = caps::read(&r, body)?;
    let grasps = |cap: u8| held & (1 << cap) != 0;
    let (left, right) = (grasps(caps::GRASP_LEFT), grasps(caps::GRASP_RIGHT));
    let other = has_grip(&r, body, &row.weapon, &weapon, arms::other_grip(weapon.hands))?;
    let placed = match hand_for(&row.weapon, &weapon, other, left, right, in_hands(tx, body)?, Some(hand)) {
        Ok(placed) => placed,
        Err(why) => return refuse(why),
    };
    // (the hand is empty, so nothing is given up or regripped; the gloves
    // are never stowed)
    if placed.worn {
        return refuse(format!("the {} are worn, not stowed", row.weapon));
    }
    bodies::set_grip(tx, body, item, placed.grip, placed.hand)?;
    Ok(if placed.grip >= 2 { 2 } else { placed.hand })
}

/// The refusals `stow` and `draw` share, in order: `body` is neither the
/// player nor the clone; `hand` is not 0 or 1 (both before the
/// transaction); then, in it, dead or unconscious (`swap`'s texts).
fn sheathe_checks(body: BodyId, hand: u8, verb: &str) -> Result<(), String> {
    if !bodies::is_fighter(body) {
        return Err(format!(
            "only a fighter {verb}s, not body {body}"
        ));
    }
    if hand > RIGHT {
        return Err(format!("there is no hand {hand}"));
    }
    Ok(())
}

/// [`strike::recovered_at`]'s refusal, as `swap` words it.
pub(crate) fn recovered(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    if let Some(ready) = strike::recovered_at(r, body, now_ms)?
        && now_ms < ready
    {
        return refuse(format!(
            "body {body} is still recovering for {} ms",
            ready - now_ms
        ));
    }
    Ok(())
}

/// Refused while `body`'s last stow or draw is still being made (its live
/// `moves` row, stage 3D-4).
pub(crate) fn still_moving(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    if let Some(m) = r.moves.get(&body)?
        && now_ms < m.until_ms
    {
        return refuse(format!(
            "body {body} is still stowing or drawing for {} ms",
            m.until_ms - now_ms
        ));
    }
    Ok(())
}

/// Record that `hand` of `body` (0, 1, or 2 for both) is busy with a stow
/// or a draw made at `now_ms`, for `stow.move_ms` (stage 3D-4): it neither
/// strikes nor guards until then.
pub(crate) fn start_move(tx: &mut ArenaWrite<'_>, body: BodyId, hand: u8, now_ms: u64) -> fold3::Result<()> {
    let ms = crate::tuning::value_in(&tx.read(), "stow.move_ms")?.max(0) / 1000;
    start_move_ms(tx, body, hand, now_ms, ms.unsigned_abs())
}

/// Inventory, slice 3: [`start_move`] taking `ms` (a reach into a pack, a
/// pack put on).
pub(crate) fn start_move_ms(tx: &mut ArenaWrite<'_>, body: BodyId, hand: u8, now_ms: u64, ms: u64) -> fold3::Result<()> {
    tx.moves.upsert(
        body,
        Moving {
            until_ms: now_ms.saturating_add(ms),
            hand,
        },
    )
}

/// Whether `body` is alive and conscious, or the refusal `swap` gives.
pub(crate) fn awake(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<()> {
    let (_, alive) = caps::read(r, body)?;
    if alive & (1 << caps::ALIVE) == 0 {
        return refuse(format!("body {body} is dead"));
    }
    if alive & (1 << caps::CONSCIOUS) == 0 {
        return refuse(format!("body {body} is unconscious"));
    }
    Ok(())
}

/// `body` puts away what its hand `hand` holds (stage 3D-4): the item goes
/// to `Place::Stowed { body }` (the hip or the back, as the browser draws
/// it), in one transaction. A weapon held in two hands is put away whole
/// from either hand. Nothing else moves; the guard, the clash record and
/// the wind are not touched.
///
/// Refused, with nothing written, in this order: `body` is neither the
/// player nor the clone; `hand` is not 0 or 1; dead or unconscious; the
/// hand holds nothing; the item is worn (the gloves: `the gloves are worn,
/// not stowed`); something is stowed already (`the <name> is stowed
/// already`); the body has not recovered from its last strike; its last
/// stow or draw is still being made (`body <b> is still stowing or drawing
/// for <n> ms`). Accepted, the hand (both, for an item in two) is busy for
/// `stow.move_ms` (a `moves` row): it neither strikes nor guards.
pub fn stow(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    sheathe_checks(body, hand, "stow")?;
    db.write(|tx| {
        let r = tx.read();
        awake(&r, body)?;
        let Some(item) = tx.holds.get(&(body, hand))? else {
            return refuse(format!("hand {hand} holds nothing"));
        };
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if matches!(row.at, Place::Worn { .. }) {
            return refuse(format!("the {} are worn, not stowed", row.weapon));
        }
        // (the bow, the change-over: a bow goes to its own place on the
        // back, and what is stowed comes to the hand, in one move)
        if r.bows.get(&row.weapon)?.is_some() {
            if back_of(tx, body)?.is_some() {
                return refuse("a bow is on the back already".into());
            }
            recovered(&r, body, now_ms)?;
            still_moving(&r, body, now_ms)?;
            bodies::move_item(tx, item, Place::OnBack { body })?;
            if let Some((there, there_row)) = stowed_of(tx, body)? {
                draw_into(tx, body, hand, there, &there_row)?;
            }
            return start_move(tx, body, 2, now_ms);
        }
        if let Some((_, there)) = stowed_of(tx, body)? {
            // (inventory, slice 1: the stowed place full, it hangs at the
            // first free place it fits, the right hip then the back)
            let Some(spot) = crate::gear::spot_for(tx, body, &row.weapon)? else {
                return refuse(format!("the {} is stowed already", there.weapon));
            };
            recovered(&r, body, now_ms)?;
            still_moving(&r, body, now_ms)?;
            let busy = crate::gear::hang_in(tx, body, hand, spot)?;
            return start_move(tx, body, busy, now_ms);
        }
        recovered(&r, body, now_ms)?;
        still_moving(&r, body, now_ms)?;
        // (the change-over back: with a bow on the back, the item goes to
        // the stowed place and the bow to both hands, in one move)
        if let Some((bow, _)) = back_of(tx, body)? {
            if tx.holds.get(&(body, RIGHT - hand))?.is_some_and(|other| other != item) {
                return refuse("the other hand is not free".into());
            }
            bodies::move_item(tx, item, Place::Stowed { body })?;
            bow_to_hands(tx, body, bow)?;
            return start_move(tx, body, 2, now_ms);
        }
        // (an item in two hands: both hands are busy with it)
        let both = tx.holds.get(&(body, RIGHT - hand))? == Some(item);
        bodies::move_item(tx, item, Place::Stowed { body })?;
        start_move(tx, body, if both { 2 } else { hand }, now_ms)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not stow: {e}"),
    })
}

/// `body` draws its stowed item into its hand `hand` (stage 3D-4), in one
/// transaction: held as a take into that hand holds it ([`hand_for`]: a
/// two-handed weapon in both hands when both grasp and the other is free,
/// else one-handed when it has that grip).
///
/// Refused, with nothing written, in this order: `body` is neither the
/// player nor the clone; `hand` is not 0 or 1; dead or unconscious;
/// nothing is stowed (`nothing is stowed`); the hand is full (`hand <h> is
/// full`); the body has not recovered from its last strike; its last
/// stow or draw is still being made; the hands cannot take it
/// ([`hand_for`]'s texts, `hand <h> cannot grasp the <name>` first).
/// Accepted, the hand it is drawn into (both, for two) is busy for
/// `stow.move_ms` (a `moves` row): it neither strikes nor guards.
pub fn draw(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    sheathe_checks(body, hand, "draw")?;
    db.write(|tx| {
        let r = tx.read();
        awake(&r, body)?;
        // (inventory, slice 1: nothing stowed, what hangs is drawn, the
        // right hip then the back, before a bow on the back)
        let stowed = match stowed_of(tx, body)? {
            Some(s) => Some(s),
            None => crate::gear::next_hung(tx, body)?,
        };
        // (the bow, the change-over: nothing stowed and the bow on the back,
        // it is drawn into both hands)
        let back = if stowed.is_none() { back_of(tx, body)? } else { None };
        if stowed.is_none() && back.is_none() {
            return refuse("nothing is stowed".into());
        }
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse(format!("hand {hand} is full"));
        }
        recovered(&r, body, now_ms)?;
        still_moving(&r, body, now_ms)?;
        if let Some((bow, _)) = back {
            bow_to_hands(tx, body, bow)?;
            return start_move(tx, body, 2, now_ms);
        }
        let Some((item, row)) = stowed else {
            return refuse("nothing is stowed".into());
        };
        let busy = draw_into(tx, body, hand, item, &row)?;
        start_move(tx, body, busy, now_ms)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not draw: {e}"),
    })
}

/// `body` holds the weapon in its hands in `grip` hands (1 or 2), in one
/// write transaction: in two, both hands' `holds` rows at `Held { hand:
/// RIGHT }`; in one, the row of the right hand if it grasps, else the
/// left's if it does, else the right's (see [`bodies::set_grip`]).
///
/// Refused, with nothing written, in this order: `grip` is not 1 or 2; the
/// body is dead or unconscious (the strike path's texts); it holds no
/// weapon (bare hands, or the gloves, which are worn); the
/// weapon has no such grip (`arms`' naming rule: its default `hands`, or
/// its `light-<grip>h` attack row); then, already in that grip, `Ok` with
/// nothing written; it has not recovered from its last strike
/// ([`strike::recovered_at`]); two hands are asked for and one cannot
/// grasp; the other hand holds a different item (two hands are asked
/// for).
pub fn grip(db: &Db<Arena>, body: BodyId, grip: u8, now_ms: u64) -> Result<(), String> {
    if !matches!(grip, 1 | 2) {
        return Err("a grip is 1 or 2".into());
    }
    db.write(|tx| {
        let r = tx.read();
        let (_, held) = caps::read(&r, body)?;
        if held & (1 << caps::ALIVE) == 0 {
            return refuse(format!("body {body} is dead"));
        }
        if held & (1 << caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} is unconscious"));
        }
        // the right hand's item if it has both grips, else the left's,
        // else the right's (stage 3D-1, call 17)
        let mut found = Vec::new();
        for hand in [RIGHT, LEFT] {
            if let Some(item) = tx.holds.get(&(body, hand))?
                && let Some(row) = tx.items.get(&item)?
                && matches!(row.at, Place::Held { body: b, .. } if b == body)
                && !found.iter().any(|(i, _)| *i == item)
            {
                found.push((item, row));
            }
        }
        let first_has_both = match found.first() {
            Some((_, row)) => match r.weapons.get(&row.weapon)? {
                Some(w) => has_grip(&r, body, &row.weapon, &w, 1)? && has_grip(&r, body, &row.weapon, &w, 2)?,
                None => false,
            },
            None => false,
        };
        let pick = if first_has_both || found.len() < 2 {
            found.into_iter().next()
        } else {
            found.into_iter().nth(1)
        };
        let Some((item, row)) = pick else {
            return refuse("nothing held to grip".into());
        };
        let Some(weapon) = r.weapons.get(&row.weapon)? else {
            return refuse(format!("there is no weapon {:?}", row.weapon));
        };
        if !has_grip(&r, body, &row.weapon, &weapon, grip)? {
            let n = if grip == 1 { "one" } else { "two" };
            return refuse(format!("the {} has no {n}-handed grip", row.weapon));
        }
        if bodies::grip_of(tx, body, item)? == grip {
            return Ok(());
        }
        if let Some(ready) = strike::recovered_at(&r, body, now_ms)?
            && now_ms < ready
        {
            return refuse(format!(
                "body {body} is still recovering for {} ms",
                ready - now_ms
            ));
        }
        // (stage 3D-4: nor while a stow or draw is being made, so `Q` with
        // both hands full is a stow, then this, each its own transaction)
        still_moving(&r, body, now_ms)?;
        let grasps = |cap: u8| held & (1 << cap) != 0;
        let (left, right) = (grasps(caps::GRASP_LEFT), grasps(caps::GRASP_RIGHT));
        if grip == 2 && !(left && right) {
            return refuse(format!(
                "both hands must grasp to hold the {} in two",
                row.weapon
            ));
        }
        if grip == 2 {
            for hand in [LEFT, RIGHT] {
                if tx
                    .holds
                    .get(&(body, hand))?
                    .is_some_and(|other| other != item)
                {
                    return refuse("the other hand is not free".into());
                }
            }
        }
        let hand = if right || !left { RIGHT } else { LEFT };
        bodies::set_grip(tx, body, item, grip, hand)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not change the grip: {e}"),
    })
}

/// (Gun stances, Ed 2026-12-24: a pistol "should be able to fit in either
/// hand") `body` passes what it holds in one hand alone to its other hand,
/// `hand` (`pass`). Refused, with nothing written: not awake, that hand not
/// grasping, not free, or the other one empty (or holding it in both hands,
/// or worn); still recovering or stowing.
pub fn pass(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    if !matches!(hand, LEFT | RIGHT) {
        return Err("a hand is 0 or 1".into());
    }
    db.write(|tx| {
        let r = tx.read();
        awake(&r, body)?;
        let (_, held) = caps::read(&r, body)?;
        if held & (1 << if hand == LEFT { caps::GRASP_LEFT } else { caps::GRASP_RIGHT }) == 0 {
            return refuse("that hand cannot grasp".into());
        }
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse("the other hand is not free".into());
        }
        let Some(item) = tx.holds.get(&(body, RIGHT - hand))? else {
            return refuse("nothing held to pass".into());
        };
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if !matches!(row.at, Place::Held { .. }) {
            return refuse(format!("the {} are worn, not held", row.weapon));
        }
        recovered(&r, body, now_ms)?;
        still_moving(&r, body, now_ms)?;
        bodies::set_grip(tx, body, item, 1, hand)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not pass it over: {e}"),
    })
}

#[cfg(test)]
mod tests {
    use fold3::schema::Change;

    use super::*;
    use crate::anatomy::{LEFT_HAND, RIGHT_HAND};
    use crate::arms;
    use crate::bodies::{STILL, each_item_in_one_place};
    use crate::schema::{self, ItemRow, Kind, PieceRow, Strike};

    const T0: u64 = 1_000_000;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    type Holds = Vec<((BodyId, u8), ItemId)>;

    #[derive(Debug, PartialEq)]
    struct Places {
        holds: Holds,
        items: Vec<(ItemId, ItemRow)>,
        pieces: Vec<(BodyId, PieceRow)>,
    }

    fn places(db: &Db<Arena>) -> Places {
        db.read(|r| -> fold3::Result<Places> {
            Ok(Places {
                holds: r.holds.iter().collect::<fold3::Result<_>>()?,
                items: r.items.iter().collect::<fold3::Result<_>>()?,
                pieces: r.pieces.iter().collect::<fold3::Result<_>>()?,
            })
        })
        .unwrap()
    }

    fn at(db: &Db<Arena>, item: ItemId) -> Option<Place> {
        db.read(|r| r.items.get(&item)).unwrap().map(|i| i.at)
    }

    fn held(body: BodyId) -> Place {
        Place::Held { body, hand: RIGHT }
    }

    fn holds(db: &Db<Arena>) -> Holds {
        places(db).holds
    }

    /// The clone's sword (item 2) lying on the floor as a new item body.
    fn drop_clone_sword(db: &Db<Arena>) -> BodyId {
        db.write(|tx| bodies::put_on_floor(tx, 2, CLONE, T0, [0; 6]))
            .unwrap()
    }

    fn swap_ok(db: &Db<Arena>, take: Take, hand: Option<u8>) {
        swap(db, PLAYER, take, hand, T0).unwrap();
        each_item_in_one_place(db);
    }

    /// Stage 3E-5: the clone's rack (places 9..18, a copy of each of the
    /// player's rack's items) is taken from as the player's is, by either
    /// body; what goes home goes to its own rack.
    #[test]
    fn either_body_takes_from_either_rack() {
        let db = arena();
        // the player at the clone's rack: the mace copy (item 12, place 10)
        swap_ok(&db, Take::Rack(10), Some(RIGHT));
        assert_eq!(at(&db, 12), Some(held(PLAYER)));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)), "its own sword home, on its own rack");
        // put home: the copy back on its place on the clone's rack
        put(&db, PLAYER, RIGHT, PutTo::Home, T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 12), Some(Place::Rack(10)));
        // the clone at the player's rack: the mace (item 3, place 1)
        swap(&db, CLONE, Take::Rack(1), Some(RIGHT), T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 3), Some(Place::Held { body: CLONE, hand: RIGHT }));
        // and at its own: the dagger copy (item 15, place 13) for the mace, which goes home
        swap(&db, CLONE, Take::Rack(13), Some(RIGHT), T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 15), Some(Place::Held { body: CLONE, hand: RIGHT }));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
    }

    /// The second row: its weapons are taken as the first row's are. The
    /// katana (item 23, place 21) in one hand, the sword going home; then
    /// the zweihander (item 25, place 23) fills both hands and the katana
    /// goes home; and the clone's copy of the axe (item 37, place 35).
    #[test]
    fn the_second_row_is_taken_from() {
        let db = arena();
        swap_ok(&db, Take::Rack(21), Some(RIGHT));
        assert_eq!(at(&db, 23), Some(held(PLAYER)));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        swap_ok(&db, Take::Rack(23), Some(RIGHT));
        assert_eq!(at(&db, 23), Some(Place::Rack(21)));
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 25),
                ((PLAYER, RIGHT), 25),
                ((CLONE, RIGHT), 2)
            ]
        );
        swap_ok(&db, Take::Rack(35), Some(RIGHT));
        assert_eq!(at(&db, 37), Some(held(PLAYER)));
        assert_eq!(at(&db, 25), Some(Place::Rack(23)));
        // home again: the axe copy back on the clone's second row
        put(&db, PLAYER, RIGHT, PutTo::Home, T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 37), Some(Place::Rack(35)));
    }

    #[test]
    fn taking_the_mace_puts_the_sword_on_its_own_place() {
        let db = arena();
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Rack(1), Some(RIGHT));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 3), ((CLONE, RIGHT), 2)]);
        db.write(|tx| bodies::item_at(tx, &Place::Rack(1)))
            .map(|found| assert!(found.is_none(), "place 1 is empty"))
            .unwrap();
        // the sword back from place 0
        swap_ok(&db, Take::Rack(0), Some(RIGHT));
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
    }

    /// The spear fills both hands; giving it up for the dagger sends it
    /// home and leaves one row, and no `holds` key is removed and written
    /// again in that commit (the right hand's row is written over).
    #[test]
    fn taking_the_spear_fills_both_hands() {
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 5),
                ((PLAYER, RIGHT), 5),
                ((CLONE, RIGHT), 2)
            ]
        );
        let sub = db.read(|r| r.holds.subscribe());
        swap_ok(&db, Take::Rack(4), None);
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(at(&db, 6), Some(held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 6), ((CLONE, RIGHT), 2)]);
        let commit = sub.try_recv().unwrap().expect("a holds commit");
        assert_eq!(commit.changes.len(), 2, "{:?}", commit.changes);
        for (key, change) in &commit.changes {
            match key {
                (PLAYER, LEFT) => assert!(matches!(change, Change::Delete(5))),
                (PLAYER, RIGHT) => assert!(matches!(change, Change::Replace(5, 6))),
                k => panic!("{k:?} changed"),
            }
        }
    }

    #[test]
    fn gloves_are_worn_and_the_weapon_goes_home() {
        let db = arena();
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 7),
                ((PLAYER, RIGHT), 7),
                ((CLONE, RIGHT), 2)
            ]
        );
        // wearing gloves, take the mace: the gloves go home
        swap_ok(&db, Take::Rack(1), Some(RIGHT));
        assert_eq!(at(&db, 7), Some(Place::Rack(5)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 3), ((CLONE, RIGHT), 2)]);
        // from the spear to the gloves and back to the spear
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }));
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(at(&db, 7), Some(Place::Rack(5)));
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 5),
                ((PLAYER, RIGHT), 5),
                ((CLONE, RIGHT), 2)
            ]
        );
    }

    /// Taking the clone's dropped sword removes its item body; the item
    /// itself is held, not sent home or deleted. The player's own sword,
    /// given up by a take from the floor, is put at the feet (stage 3D-1,
    /// call 7; it went home before).
    #[test]
    fn picking_up_from_the_floor_removes_the_item_body() {
        let db = arena();
        let lying = drop_clone_sword(&db);
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Floor(lying), Some(RIGHT));
        let now = places(&db);
        assert_eq!(now.pieces.len(), 1, "{:?}", now.pieces);
        let (feet, _) = now.pieces[0];
        assert_ne!(feet, lying, "the lying body is gone");
        assert_eq!(at(&db, 2), Some(held(PLAYER)));
        assert_eq!(at(&db, 1), Some(Place::Floor(feet)));
        assert_eq!(now.holds, vec![((PLAYER, RIGHT), 2)]);
    }

    /// The homeless sword given up for the mace is put on the floor again
    /// as a new item body at the identity transform, which the browser
    /// places and reports the rest of. (The player's own sword, given up by
    /// the take from the floor, lies at the feet: call 7.)
    #[test]
    fn a_homeless_weapon_is_put_on_the_floor() {
        let db = arena();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Floor(lying), Some(RIGHT));
        let own = places(&db).pieces[0].0;
        assert_eq!(at(&db, 1), Some(Place::Floor(own)));
        swap(&db, PLAYER, Take::Rack(1), Some(RIGHT), T0 + 7).unwrap();
        each_item_in_one_place(&db);
        let now = places(&db);
        assert_eq!(now.pieces.len(), 2, "{:?}", now.pieces);
        let (id, row) = &now.pieces[1];
        assert!(*id > own, "a new body");
        assert_eq!(
            row,
            &PieceRow {
                kind: Kind::Item,
                origin: PLAYER,
                born_ms: T0 + 7,
                item: "broadsword".into(),
                frozen: vec![],
                vel: [0; 6],
                at: STILL,
                rested: false,
            }
        );
        assert_eq!(at(&db, 2), Some(Place::Floor(*id)));
        assert_eq!(at(&db, 1), Some(Place::Floor(own)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        // and it can be picked up again: the mace is put at the feet
        swap_ok(&db, Take::Floor(*id), Some(RIGHT));
        assert_eq!(at(&db, 2), Some(held(PLAYER)));
        let now = places(&db);
        assert_eq!(now.pieces.len(), 2, "{:?}", now.pieces);
        assert_eq!(at(&db, 3), Some(Place::Floor(now.pieces[1].0)));
    }

    /// Holding nothing (not reached in play yet), the item is just taken.
    #[test]
    fn holding_nothing_just_takes() {
        let db = arena();
        db.write(|tx| bodies::move_item(tx, 1, Place::Rack(0)))
            .unwrap();
        each_item_in_one_place(&db);
        assert_eq!(holds(&db), vec![((CLONE, RIGHT), 2)]);
        swap_ok(&db, Take::Rack(3), None);
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 5),
                ((PLAYER, RIGHT), 5),
                ((CLONE, RIGHT), 2)
            ]
        );
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
    }

    /// Refuse `take` with no hand named with exactly `why`, writing
    /// nothing at all.
    fn refused(db: &Db<Arena>, body: BodyId, take: Take, now_ms: u64, why: &str) {
        refused_in(db, body, take, None, now_ms, why)
    }

    /// Refuse `take` into `hand` with exactly `why`, writing nothing at all.
    fn refused_in(
        db: &Db<Arena>,
        body: BodyId,
        take: Take,
        hand: Option<u8>,
        now_ms: u64,
        why: &str,
    ) {
        let before = places(db);
        let subs = db.read(|r| {
            (
                r.holds.subscribe(),
                r.items.subscribe(),
                r.pieces.subscribe(),
            )
        });
        assert_eq!(
            swap(db, body, take, hand, now_ms),
            Err(why.to_string()),
            "{take:?} {hand:?}"
        );
        assert_eq!(places(db), before, "{take:?}");
        assert!(subs.0.try_recv().unwrap().is_none());
        assert!(subs.1.try_recv().unwrap().is_none());
        assert!(subs.2.try_recv().unwrap().is_none());
    }

    #[test]
    fn refusals_write_nothing() {
        let db = arena();
        refused(
            &db,
            17,
            Take::Rack(1),
            T0,
            "only a fighter swaps, not body 17",
        );
        // (the bow, ranged slice 1: 36 and 37 are the bows')
        refused(&db, PLAYER, Take::Rack(80), T0, "there is no rack place 80"); // (firearms, slice 1: 58, 59 the guns; slice 3: 60..63; the longbows 64, 65)
        refused(
            &db,
            PLAYER,
            Take::Rack(255),
            T0,
            "there is no rack place 255",
        );
        // place 0 is the sword's own, empty while it is held
        refused(&db, PLAYER, Take::Rack(0), T0, "rack place 0 is empty");
        refused(&db, PLAYER, Take::Floor(2), T0, "there is no item body 2");
        refused(&db, PLAYER, Take::Floor(1), T0, "there is no item body 1");
        refused(
            &db,
            PLAYER,
            Take::Floor(99_999),
            T0,
            "there is no item body 99999",
        );
        // a piece is not an item; an item body with no item lying there
        let (piece, orphan) = db
            .write(|tx| {
                let piece = bodies::new_body(tx)?;
                let row = PieceRow {
                    kind: Kind::Piece,
                    origin: CLONE,
                    born_ms: 0,
                    item: String::new(),
                    frozen: vec![],
                    vel: [0; 6],
                    at: STILL,
                    rested: true,
                };
                tx.pieces.upsert(piece, row.clone())?;
                let orphan = bodies::new_body(tx)?;
                tx.pieces.upsert(
                    orphan,
                    PieceRow {
                        kind: Kind::Item,
                        item: "mace".into(),
                        ..row
                    },
                )?;
                Ok((piece, orphan))
            })
            .unwrap();
        refused(
            &db,
            PLAYER,
            Take::Floor(piece),
            T0,
            &format!("body {piece} is not an item"),
        );
        refused(
            &db,
            PLAYER,
            Take::Floor(orphan),
            T0,
            &format!("no item lies as body {orphan}"),
        );
    }

    /// A swap is allowed once the player has recovered from its last
    /// strike: its `recover_ms` after it (the broadsword heavy: 480 ms),
    /// with no wind-up added; the clone's strikes do not count.
    #[test]
    fn not_before_the_last_strike_is_recovered() {
        let db = arena();
        let strike = |attacker: BodyId, at_ms: u64| {
            db.write(|tx| {
                tx.strikes
                    .push(Strike {
                        attacker,
                        targets: vec![CLONE],
                        weapon: "broadsword".into(),
                        attack: "heavy".into(),
                        variant: "sweep".into(),
                        speed_mm_s: 0,
                        charge_pm: 0,
                        momentum: 500,
                        removed: 0,
                        crushed: 0,
                        stopped_pm: -1,
                        at_ms,
                    })
                    .map(|_| ())
            })
            .unwrap()
        };
        strike(PLAYER, T0);
        refused(
            &db,
            PLAYER,
            Take::Rack(1),
            T0,
            "body 1 is still recovering for 480 ms",
        );
        refused(
            &db,
            PLAYER,
            Take::Rack(1),
            T0 + 479,
            "body 1 is still recovering for 1 ms",
        );
        strike(CLONE, T0 + 400);
        swap(&db, PLAYER, Take::Rack(1), Some(RIGHT), T0 + 480).unwrap();
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        // a strike from a clock that ran ahead does not hold it up
        strike(PLAYER, T0 + 100_000);
        swap(&db, PLAYER, Take::Rack(0), Some(RIGHT), T0 + 1000).unwrap();
    }

    fn signal(db: &Db<Arena>, part: crate::schema::PartIx, on: bool) {
        db.write(|tx| tx.signal.upsert((PLAYER, part), on)).unwrap();
    }

    fn weapon(name: &str) -> Weapon {
        let db = arena();
        db.read(|r| r.weapons.get(&name.to_string()))
            .unwrap()
            .expect("a seeded weapon")
    }

    fn left_held(body: BodyId) -> Place {
        Place::Held { body, hand: LEFT }
    }

    /// The player's sword sent home, so the hands are empty (a hand that
    /// cannot grasp does not itself move the item in a rack test).
    fn sword_home(db: &Db<Arena>) {
        db.write(|tx| bodies::move_item(tx, 1, Place::Rack(0)))
            .unwrap();
    }

    #[test]
    fn a_one_handed_weapon_goes_to_the_able_hand_right_first() {
        // empty hands, no hand asked: where it goes, as before 3D-1
        let hand_for = |n: &str, w: &Weapon, other: bool, left: bool, right: bool| {
            hand_for(n, w, other, left, right, [None; 2], None).map(|p| {
                assert!(p.give_up.is_empty() && p.regrip.is_none(), "{p:?}");
                (!p.worn).then_some((p.hand, p.grip))
            })
        };
        let sword = weapon("broadsword");
        let n = "broadsword";
        assert_eq!(hand_for(n, &sword, true, true, true), Ok(Some((RIGHT, 1))));
        assert_eq!(hand_for(n, &sword, true, false, true), Ok(Some((RIGHT, 1))));
        assert_eq!(hand_for(n, &sword, true, true, false), Ok(Some((LEFT, 1))));
        assert_eq!(
            hand_for(n, &sword, true, false, false),
            Err("neither hand can grasp the broadsword".into())
        );
        // the spear has a one-handed grip: one hand takes it so
        let spear = weapon("spear");
        assert_eq!(
            hand_for("spear", &spear, true, true, true),
            Ok(Some((RIGHT, 2)))
        );
        assert_eq!(
            hand_for("spear", &spear, true, true, false),
            Ok(Some((LEFT, 1)))
        );
        assert_eq!(
            hand_for("spear", &spear, true, false, true),
            Ok(Some((RIGHT, 1)))
        );
        assert_eq!(
            hand_for("spear", &spear, true, false, false),
            Err("neither hand can grasp the spear".into())
        );
        // a two-handed weapon without a one-handed grip needs both
        assert_eq!(
            hand_for("spear", &spear, false, true, true),
            Ok(Some((RIGHT, 2)))
        );
        for (left, right) in [(true, false), (false, true), (false, false)] {
            assert_eq!(
                hand_for("spear", &spear, false, left, right),
                Err("both hands must grasp to take the spear".into())
            );
        }
        let gloves = weapon("gloves");
        assert_eq!(hand_for("gloves", &gloves, false, true, false), Ok(None));
        assert_eq!(
            hand_for("gloves", &gloves, false, false, false),
            Err("neither hand can take the gloves".into())
        );
    }

    #[test]
    fn the_left_hand_takes_the_mace_when_the_right_cannot() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(1), None);
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        assert_eq!(
            holds(&db)
                .into_iter()
                .filter(|((b, _), _)| *b == PLAYER)
                .collect::<Holds>(),
            vec![((PLAYER, LEFT), 3)]
        );
        assert_eq!(holds(&db), vec![((PLAYER, LEFT), 3), ((CLONE, RIGHT), 2)]);
    }

    #[test]
    fn a_left_handed_swap_sends_the_old_weapon_home() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(1), None);
        swap_ok(&db, Take::Rack(2), Some(LEFT));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(at(&db, 4), Some(left_held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, LEFT), 4), ((CLONE, RIGHT), 2)]);
    }

    /// The old weapon in the LEFT hand while the right can grasp: a take
    /// with no hand goes to the empty right hand and the left keeps its
    /// mace (stage 3D-1, call 5; before, the mace went home). Named, the
    /// left hand's mace gives way.
    #[test]
    fn a_left_held_weapon_stays_while_the_free_right_hand_takes() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(1), None);
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        signal(&db, RIGHT_HAND, true);
        swap_ok(&db, Take::Rack(2), None);
        assert_eq!(at(&db, 4), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        assert_eq!(
            holds(&db),
            vec![
                ((PLAYER, LEFT), 3),
                ((PLAYER, RIGHT), 4),
                ((CLONE, RIGHT), 2)
            ]
        );
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(at(&db, 6), Some(left_held(PLAYER)));
        assert_eq!(at(&db, 4), Some(held(PLAYER)));
    }

    /// A two-handed weapon with no one-handed grip (the spear's
    /// `light-1h` row removed) still needs both hands.
    #[test]
    fn a_two_handed_weapon_without_a_one_handed_grip_needs_both_hands() {
        let db = arena();
        db.write(|tx| {
            tx.attacks
                .remove(&("spear".to_string(), "light-1h".to_string()))
                .map(|_| ())
        })
        .unwrap();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        refused(
            &db,
            PLAYER,
            Take::Rack(3),
            T0,
            "both hands must grasp to take the spear",
        );
    }

    /// Hands that cannot grasp refuse what they cannot take: neither hand
    /// for a one-handed weapon or the spear (one is enough for it, taken
    /// one-handed), either for the gloves.
    /// (The player keeps its hands in play for now; the arena is doctored.)
    #[test]
    fn the_hands_must_be_able_to_take_it() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        // one hand is enough for the gloves
        swap_ok(&db, Take::Rack(5), None);
        assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }));
        signal(&db, LEFT_HAND, false);
        refused(
            &db,
            PLAYER,
            Take::Rack(0),
            T0,
            "neither hand can grasp the broadsword",
        );
        signal(&db, RIGHT_HAND, true);
        // the left hand alone does not matter when the right can grasp
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        assert_eq!(at(&db, 6), Some(held(PLAYER)));
        // the right hand alone takes the spear one-handed
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        assert_eq!(grip_of(&db, 5), 1);
        signal(&db, RIGHT_HAND, false);
        refused(
            &db,
            PLAYER,
            Take::Rack(4),
            T0,
            "neither hand can grasp the dagger",
        );
        refused(
            &db,
            PLAYER,
            Take::Rack(5),
            T0,
            "neither hand can take the gloves",
        );
    }

    /// A reset after swaps, the floor included, leaves `holds`, `items` and
    /// the rack exactly as at spawn, and no item body.
    #[test]
    fn a_reset_after_swaps_is_as_at_spawn() {
        let db = arena();
        let spawn = spawn_places();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        swap_ok(&db, Take::Floor(lying), None);
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        assert!(!places(&db).pieces.is_empty());
        bodies::reset(&db).unwrap();
        assert_eq!(places(&db), spawn);
        each_item_in_one_place(&db);
    }

    /// The places at spawn itself, the clone's round shield in its left
    /// hand (what a reset restores; [`arena`] puts the shield back).
    fn spawn_places() -> Places {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        places(&db)
    }

    fn grip_of(db: &Db<Arena>, item: ItemId) -> u8 {
        db.write(|tx| bodies::grip_of(tx, PLAYER, item)).unwrap()
    }

    fn grip_ok(db: &Db<Arena>, g: u8) {
        grip(db, PLAYER, g, T0).unwrap();
        each_item_in_one_place(db);
    }

    /// Refuse `grip(g)` with exactly `why`, writing nothing at all.
    fn grip_refused(db: &Db<Arena>, g: u8, now_ms: u64, why: &str) {
        let before = places(db);
        let subs = db.read(|r| (r.holds.subscribe(), r.items.subscribe()));
        assert_eq!(
            grip(db, PLAYER, g, now_ms),
            Err(why.to_string()),
            "grip {g}"
        );
        assert_eq!(places(db), before, "grip {g}");
        assert!(subs.0.try_recv().unwrap().is_none());
        assert!(subs.1.try_recv().unwrap().is_none());
    }

    fn player_holds(db: &Db<Arena>) -> Holds {
        holds(db)
            .into_iter()
            .filter(|((b, _), _)| *b == PLAYER)
            .collect()
    }

    /// The sword goes to two hands (the LEFT row written, the RIGHT kept)
    /// and back (the LEFT row removed, the RIGHT kept); it stays at
    /// `Held { hand: RIGHT }`.
    #[test]
    fn the_sword_goes_to_two_hands_and_back() {
        let db = arena();
        assert_eq!(grip_of(&db, 1), 1);
        let sub = db.read(|r| r.holds.subscribe());
        grip_ok(&db, 2);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 1), ((PLAYER, RIGHT), 1)]
        );
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(grip_of(&db, 1), 2);
        let commit = sub.try_recv().unwrap().expect("a holds commit");
        assert_eq!(commit.changes.len(), 1, "{:?}", commit.changes);
        assert!(matches!(
            commit.changes[0],
            ((PLAYER, LEFT), Change::Insert(1))
        ));
        grip_ok(&db, 1);
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(grip_of(&db, 1), 1);
        let commit = sub.try_recv().unwrap().expect("a holds commit");
        assert_eq!(commit.changes.len(), 1, "{:?}", commit.changes);
        assert!(matches!(
            commit.changes[0],
            ((PLAYER, LEFT), Change::Delete(1))
        ));
        assert_eq!(holds(&db), places(&arena()).holds);
    }

    #[test]
    fn the_spear_goes_to_one_hand_and_back() {
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(grip_of(&db, 5), 2);
        grip_ok(&db, 1);
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 5)]);
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        assert_eq!(grip_of(&db, 5), 1);
        grip_ok(&db, 2);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 5), ((PLAYER, RIGHT), 5)]
        );
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        // one-handed, the left hand keeps it when the right cannot grasp
        signal(&db, RIGHT_HAND, false);
        grip_ok(&db, 1);
        assert_eq!(player_holds(&db), vec![((PLAYER, LEFT), 5)]);
        assert_eq!(at(&db, 5), Some(left_held(PLAYER)));
        // and back to two from the left hand: at RIGHT again
        signal(&db, RIGHT_HAND, true);
        grip_ok(&db, 2);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 5), ((PLAYER, RIGHT), 5)]
        );
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
    }

    /// The spear one-handed in the right hand and the sword one-handed in
    /// the left (a state no request makes): going to two hands is refused,
    /// and nothing changes.
    #[test]
    fn two_hands_are_refused_when_the_other_holds_another_item() {
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        grip_ok(&db, 1);
        db.write(|tx| bodies::set_grip(tx, PLAYER, 1, 1, LEFT))
            .unwrap();
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 1), ((PLAYER, RIGHT), 5)]
        );
        bodies::each_item_in_one_place(&db);
        grip_refused(&db, 2, T0, "the other hand is not free");
        // the one-handed grip it is in already is still a no-op
        grip_refused_not(&db, 1);
    }

    /// The player's brain voxels: removed (dead), or `crushed_pm` per
    /// mille of them blunt-crushed (alive, not conscious at 600).
    fn hurt_brain(db: &Db<Arena>, crushed_pm: Option<usize>) {
        hurt_brain_of(db, PLAYER, crushed_pm);
    }

    fn hurt_brain_of(db: &Db<Arena>, body: BodyId, crushed_pm: Option<usize>) {
        let brain: Vec<(schema::VoxelKey, schema::VoxelRow)> = db
            .read(|r| r.voxels.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
            .into_iter()
            .filter(|(k, v)| k.body == body && v.tissue == schema::Tissue::Brain)
            .collect();
        assert!(!brain.is_empty());
        db.write(|tx| {
            match crushed_pm {
                None => {
                    for (k, _) in &brain {
                        tx.voxels.remove(k)?;
                    }
                }
                Some(pm) => {
                    for (k, v) in &brain[..brain.len() * pm / 1000] {
                        tx.voxels.upsert(
                            k.clone(),
                            schema::VoxelRow {
                                state: schema::VoxelState::Crushed,
                                mark: 1,
                                ..v.clone()
                            },
                        )?;
                    }
                }
            }
            Ok(())
        })
        .unwrap();
    }

    /// A dead or unconscious body cannot change its grip, whatever the
    /// grip: the strike path's texts, and only a bad grip number comes
    /// first.
    #[test]
    fn a_dead_or_unconscious_body_cannot_change_its_grip() {
        for (pm, why) in [
            (None, "body 1 is dead"),
            (Some(600), "body 1 is unconscious"),
        ] {
            let db = arena();
            swap_ok(&db, Take::Rack(3), Some(RIGHT));
            hurt_brain(&db, pm);
            for g in [1, 2] {
                grip_refused(&db, g, T0, why);
            }
            grip_refused(&db, 3, T0, "a grip is 1 or 2");
            // refused before "nothing held to grip"
            let db = arena();
            sword_home(&db);
            hurt_brain(&db, pm);
            grip_refused(&db, 1, T0, why);
        }
    }

    /// The clone's right hand cannot grasp but still holds its sword (a
    /// doctored state: in play a hand that lets go drops what it holds): a
    /// mace lying on the floor goes to its able, empty left hand, and the
    /// sword stays where it is (stage 3D-1, call 5: a take with no hand
    /// goes to an empty grasping hand and leaves the other hand's item
    /// alone; before, the sword gave way).
    #[test]
    fn the_clone_takes_a_floor_item_in_its_able_hand() {
        let db = arena();
        db.write(|tx| tx.signal.upsert((CLONE, RIGHT_HAND), false))
            .unwrap();
        let lying = db
            .write(|tx| bodies::put_on_floor(tx, 3, CLONE, T0, [0; 6]))
            .unwrap();
        each_item_in_one_place(&db);
        swap(&db, CLONE, Take::Floor(lying), None, T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 3), Some(left_held(CLONE)));
        assert_eq!(at(&db, 2), Some(held(CLONE)));
        assert_eq!(
            holds(&db)
                .into_iter()
                .filter(|((b, _), _)| *b == CLONE)
                .collect::<Holds>(),
            vec![((CLONE, LEFT), 3), ((CLONE, RIGHT), 2)]
        );
        // the player's hand is untouched
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        // naming the hand that cannot grasp is refused
        let lying = db
            .write(|tx| bodies::put_on_floor(tx, 6, CLONE, T0, [0; 6]))
            .unwrap();
        refused_in(
            &db,
            CLONE,
            Take::Floor(lying),
            Some(RIGHT),
            T0,
            "hand 1 cannot grasp the dagger",
        );
    }

    /// A dead or unconscious body cannot swap, in `grip`'s words, whichever
    /// body it is.
    fn swap_of_hurt_body(body: BodyId, pm: Option<usize>, why: &str) {
        let db = arena();
        hurt_brain_of(&db, body, pm);
        refused(&db, body, Take::Rack(1), T0, why);
    }

    #[test]
    fn a_dead_body_cannot_swap() {
        swap_of_hurt_body(PLAYER, None, "body 1 is dead");
        swap_of_hurt_body(CLONE, None, "body 2 is dead");
    }

    #[test]
    fn an_unconscious_body_cannot_swap() {
        swap_of_hurt_body(PLAYER, Some(600), "body 1 is unconscious");
        swap_of_hurt_body(CLONE, Some(600), "body 2 is unconscious");
    }

    #[test]
    fn the_dagger_has_one_grip() {
        let db = arena();
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        grip_refused(&db, 2, T0, "the dagger has no two-handed grip");
        // already in its one grip: nothing to do
        grip_refused_not(&db, 1);
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 6)]);
    }

    #[test]
    fn gloves_and_bare_hands_have_nothing_to_grip() {
        let db = arena();
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        grip_refused(&db, 1, T0, "nothing held to grip");
        grip_refused(&db, 2, T0, "nothing held to grip");
        grip_refused(&db, 0, T0, "a grip is 1 or 2");
        grip_refused(&db, 3, T0, "a grip is 1 or 2");
        let db = arena();
        sword_home(&db);
        grip_refused(&db, 2, T0, "nothing held to grip");
        grip_refused(&db, 1, T0, "nothing held to grip");
    }

    #[test]
    fn two_hands_need_two_grasps() {
        let db = arena();
        signal(&db, LEFT_HAND, false);
        grip_refused(
            &db,
            2,
            T0,
            "both hands must grasp to hold the broadsword in two",
        );
        signal(&db, LEFT_HAND, true);
        signal(&db, RIGHT_HAND, false);
        grip_refused(
            &db,
            2,
            T0,
            "both hands must grasp to hold the broadsword in two",
        );
        signal(&db, RIGHT_HAND, true);
        grip_ok(&db, 2);
    }

    #[test]
    fn a_grip_waits_for_recovery() {
        let db = arena();
        db.write(|tx| {
            tx.strikes
                .push(Strike {
                    attacker: PLAYER,
                    targets: vec![CLONE],
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "sweep".into(),
                    speed_mm_s: 0,
                    charge_pm: 0,
                    momentum: 500,
                    removed: 0,
                    crushed: 0,
                    stopped_pm: -1,
                    at_ms: T0,
                })
                .map(|_| ())
        })
        .unwrap();
        grip_refused(&db, 2, T0, "body 1 is still recovering for 480 ms");
        grip_refused(&db, 2, T0 + 479, "body 1 is still recovering for 1 ms");
        // the grip it already has is no change, recovering or not
        assert_eq!(grip(&db, PLAYER, 1, T0), Ok(()));
        grip(&db, PLAYER, 2, T0 + 480).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(grip_of(&db, 1), 2);
    }

    /// `grip(g)` answers `Ok` and writes nothing.
    fn grip_refused_not(db: &Db<Arena>, g: u8) {
        let before = places(db);
        let subs = db.read(|r| (r.holds.subscribe(), r.items.subscribe()));
        assert_eq!(grip(db, PLAYER, g, T0), Ok(()));
        assert_eq!(places(db), before);
        assert!(subs.0.try_recv().unwrap().is_none());
        assert!(subs.1.try_recv().unwrap().is_none());
    }

    #[test]
    fn the_same_grip_writes_nothing() {
        let db = arena();
        grip_refused_not(&db, 1);
        grip_ok(&db, 2);
        grip_refused_not(&db, 2);
        swap_ok(&db, Take::Rack(3), None);
        grip_refused_not(&db, 2);
        grip_ok(&db, 1);
        grip_refused_not(&db, 1);
    }

    #[test]
    fn one_hand_takes_the_spear_one_handed() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(3), None);
        assert_eq!(at(&db, 5), Some(left_held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, LEFT), 5)]);
        assert_eq!(grip_of(&db, 5), 1);
        // the left hand out instead: the right takes it
        let db = arena();
        signal(&db, LEFT_HAND, false);
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 5)]);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
    }

    #[test]
    fn both_hands_take_each_weapon_in_its_default_grip() {
        let db = arena();
        // each named for the hand that holds, but out of the spear in two
        // hands, which only a take with no hand gives up whole
        for (place, hand, item, weapon, grip) in [
            (1, Some(RIGHT), 3, "mace", 1),
            (2, Some(RIGHT), 4, "morning-star", 1),
            (3, Some(RIGHT), 5, "spear", 2),
            (4, None, 6, "dagger", 1),
            (0, Some(RIGHT), 1, "broadsword", 1),
        ] {
            swap_ok(&db, Take::Rack(place), hand);
            assert_eq!(at(&db, item), Some(held(PLAYER)), "{weapon}");
            assert_eq!(grip_of(&db, item), grip, "{weapon}");
        }
    }

    /// The sword in two hands given up for the mace: the sword goes home,
    /// both its rows go, the mace has its one row.
    #[test]
    fn a_swap_out_of_two_hands_frees_both() {
        let db = arena();
        grip_ok(&db, 2);
        swap_ok(&db, Take::Rack(1), None);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 3)]);
        // the spear held one-handed given up for the dagger
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        grip_ok(&db, 1);
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 6)]);
    }

    #[test]
    fn a_reset_gives_default_grips() {
        let db = arena();
        let spawn = spawn_places();
        grip_ok(&db, 2);
        bodies::reset(&db).unwrap();
        assert_eq!(places(&db), spawn);
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        grip_ok(&db, 1);
        bodies::reset(&db).unwrap();
        assert_eq!(places(&db), spawn);
        each_item_in_one_place(&db);
    }

    /// Where every weapon is survives a restart on the same store.
    #[test]
    fn a_restart_keeps_the_places() {
        let parent = std::env::temp_dir().join(format!("duel-rack-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&parent);
        std::fs::create_dir_all(&parent).unwrap();
        let dir = parent.join("arena");
        let dir = dir.to_str().unwrap();
        let open = || {
            let (db, moved) = schema::open_store(dir, 1234).unwrap();
            assert!(moved.is_none(), "{moved:?}");
            bodies::ensure_spawned_without_shield(&db).unwrap();
            arms::seed(&db).unwrap();
            db
        };
        let db = open();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        swap_ok(&db, Take::Floor(lying), None);
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        let before = places(&db);
        // the spear given up by the take from the floor, at the feet (call
        // 7), and the clone's homeless sword given up for the gloves
        assert_eq!(before.pieces.len(), 2);
        db.close().unwrap();
        let db = open();
        assert_eq!(places(&db), before);
        each_item_in_one_place(&db);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }

    // ---- stage 3D-1: takes and put-downs per hand ----

    fn put_ok(db: &Db<Arena>, hand: u8, to: PutTo) {
        put(db, PLAYER, hand, to, T0).unwrap();
        each_item_in_one_place(db);
    }

    /// Refuse a put-down with exactly `why`, writing nothing at all.
    fn put_refused(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64, why: &str) {
        let before = places(db);
        let subs = db.read(|r| {
            (
                r.holds.subscribe(),
                r.items.subscribe(),
                r.pieces.subscribe(),
            )
        });
        for to in [PutTo::Home, PutTo::Feet] {
            assert_eq!(
                put(db, body, hand, to, now_ms),
                Err(why.to_string()),
                "{hand} {to:?}"
            );
        }
        assert_eq!(places(db), before);
        assert!(subs.0.try_recv().unwrap().is_none());
        assert!(subs.1.try_recv().unwrap().is_none());
        assert!(subs.2.try_recv().unwrap().is_none());
    }

    /// The loose item bodies, oldest first.
    fn loose(db: &Db<Arena>) -> Vec<BodyId> {
        places(db).pieces.into_iter().map(|(id, _)| id).collect()
    }

    fn remove_one_handed_spear(db: &Db<Arena>) {
        db.write(|tx| {
            tx.attacks
                .remove(&("spear".to_string(), "light-1h".to_string()))
                .map(|_| ())
        })
        .unwrap();
    }

    #[test]
    fn a_take_with_no_hand_goes_to_the_empty_hand_right_first() {
        // the spawn sword in the right: the mace goes to the empty left
        let db = arena();
        swap_ok(&db, Take::Rack(1), None);
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 3), ((PLAYER, RIGHT), 1)]
        );
        // both empty: the right
        let db = arena();
        sword_home(&db);
        swap_ok(&db, Take::Rack(1), None);
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 3)]);
        // the sword in the left: the right
        let db = arena();
        db.write(|tx| bodies::set_grip(tx, PLAYER, 1, 1, LEFT))
            .unwrap();
        swap_ok(&db, Take::Rack(4), None);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 1), ((PLAYER, RIGHT), 6)]
        );
    }

    #[test]
    fn a_take_with_no_hand_and_both_full_swaps_the_right() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), None);
        swap_ok(&db, Take::Rack(4), None);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 3), ((PLAYER, RIGHT), 6)]
        );
    }

    #[test]
    fn a_take_with_no_hand_gives_up_a_two_handed_weapon_whole() {
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        assert_eq!(grip_of(&db, 5), 2);
        swap_ok(&db, Take::Rack(4), None);
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 6)]);
        // the sword in two hands too
        let db = arena();
        grip_ok(&db, 2);
        swap_ok(&db, Take::Rack(2), None);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 4)]);
    }

    #[test]
    fn a_named_hand_takes_and_leaves_the_other_hand_alone() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        // the right hand empty, named: the left keeps its mace
        db.write(|tx| bodies::move_item(tx, 1, Place::Rack(0)))
            .unwrap();
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 3), ((PLAYER, RIGHT), 6)]
        );
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
    }

    #[test]
    fn a_named_hand_swaps_only_that_hands_item() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 6), ((PLAYER, RIGHT), 1)]
        );
        swap_ok(&db, Take::Rack(2), Some(RIGHT));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 6), ((PLAYER, RIGHT), 4)]
        );
    }

    #[test]
    fn an_item_given_up_goes_home_or_to_the_feet_when_it_has_no_home() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert!(loose(&db).is_empty());
        // one with no home goes to the feet: the sword put home, the
        // clone's sword (no home) taken from the floor into the free right
        put_ok(&db, RIGHT, PutTo::Home);
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Floor(lying), None);
        assert!(loose(&db).is_empty());
        assert_eq!(at(&db, 2), Some(held(PLAYER)));
        swap_ok(&db, Take::Rack(2), Some(RIGHT));
        let feet = loose(&db);
        assert_eq!(feet.len(), 1);
        assert_eq!(at(&db, 2), Some(Place::Floor(feet[0])));
    }

    #[test]
    fn a_take_from_the_floor_puts_the_item_given_up_at_the_feet() {
        let db = arena();
        let lying = drop_clone_sword(&db);
        swap(&db, PLAYER, Take::Floor(lying), Some(RIGHT), T0 + 3).unwrap();
        each_item_in_one_place(&db);
        let now = places(&db);
        assert_eq!(now.pieces.len(), 1);
        let (feet, row) = &now.pieces[0];
        assert_eq!(
            row,
            &PieceRow {
                kind: Kind::Item,
                origin: PLAYER,
                born_ms: T0 + 3,
                item: "broadsword".into(),
                frozen: vec![],
                vel: [0; 6],
                at: STILL,
                rested: false,
            }
        );
        assert_eq!(at(&db, 1), Some(Place::Floor(*feet)));
        assert_eq!(at(&db, 2), Some(held(PLAYER)));
        // rack place 0 stays empty
        db.write(|tx| bodies::item_at(tx, &Place::Rack(0)))
            .map(|found| assert!(found.is_none()))
            .unwrap();
    }

    #[test]
    fn a_named_take_beside_a_two_handed_spear_leaves_it_one_handed() {
        for (hand, stays) in [(LEFT, RIGHT), (RIGHT, LEFT)] {
            let db = arena();
            swap_ok(&db, Take::Rack(3), Some(RIGHT));
            assert_eq!(grip_of(&db, 5), 2);
            swap_ok(&db, Take::Rack(4), Some(hand));
            assert_eq!(
                at(&db, 5),
                Some(Place::Held {
                    body: PLAYER,
                    hand: stays
                })
            );
            assert_eq!(grip_of(&db, 5), 1);
            assert_eq!(at(&db, 6), Some(Place::Held { body: PLAYER, hand }));
        }
        // with no one-handed grip it is given up
        let db = arena();
        remove_one_handed_spear(&db);
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(player_holds(&db), vec![((PLAYER, LEFT), 6)]);
    }

    #[test]
    fn a_named_take_beside_a_two_handed_sword_leaves_it_one_handed() {
        let db = arena();
        grip_ok(&db, 2);
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 3), ((PLAYER, RIGHT), 1)]
        );
        assert_eq!(grip_of(&db, 1), 1);
        let db = arena();
        grip_ok(&db, 2);
        swap_ok(&db, Take::Rack(1), Some(RIGHT));
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 1), ((PLAYER, RIGHT), 3)]
        );
        assert_eq!(at(&db, 1), Some(left_held(PLAYER)));
    }

    #[test]
    fn a_spear_taken_beside_a_full_hand_is_held_one_handed() {
        for hand in [None, Some(LEFT)] {
            let db = arena();
            swap_ok(&db, Take::Rack(3), hand);
            assert_eq!(at(&db, 5), Some(left_held(PLAYER)), "{hand:?}");
            assert_eq!(grip_of(&db, 5), 1);
            assert_eq!(at(&db, 1), Some(held(PLAYER)));
        }
        // with no one-handed grip: refused, nothing written
        let db = arena();
        remove_one_handed_spear(&db);
        for hand in [None, Some(LEFT)] {
            refused_in(
                &db,
                PLAYER,
                Take::Rack(3),
                hand,
                T0,
                "the other hand is not free",
            );
        }
    }

    /// Stage 3D-3: a shield is an item like any other one-handed one. It
    /// goes into either named hand (beside the sword, or in its place);
    /// the gloves give it up with the other hand's item; a spear taken
    /// beside it is held one-handed; and it has no two-handed grip, as the
    /// dagger has none. All three shields alike (the buckler, stage 3D-3b).
    #[test]
    fn a_shield_is_taken_and_given_up_like_any_one_handed_item() {
        for (place, item, name) in [
            (6, 8, "round-shield"),
            (7, 9, "kite-shield"),
            (8, 10, "buckler"),
        ] {
            // into the left hand, beside the sword
            let db = arena();
            swap_ok(&db, Take::Rack(place), Some(LEFT));
            assert_eq!(at(&db, item), Some(left_held(PLAYER)), "{name}");
            assert_eq!(at(&db, 1), Some(held(PLAYER)), "{name}");
            assert_eq!(
                player_holds(&db),
                vec![((PLAYER, LEFT), item), ((PLAYER, RIGHT), 1)],
                "{name}"
            );
            assert_eq!(grip_of(&db, item), 1, "{name}");
            // the gloves give both up: each item to its own place
            swap_ok(&db, Take::Rack(5), None);
            assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }), "{name}");
            assert_eq!(at(&db, item), Some(Place::Rack(place)), "{name}");
            assert_eq!(at(&db, 1), Some(Place::Rack(0)), "{name}");
            // into the right hand: the sword goes to its own place
            let db = arena();
            swap_ok(&db, Take::Rack(place), Some(RIGHT));
            assert_eq!(at(&db, item), Some(held(PLAYER)), "{name}");
            assert_eq!(at(&db, 1), Some(Place::Rack(0)), "{name}");
            assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), item)], "{name}");
            // no two-handed grip, as for the dagger; its one grip is a no-op
            grip_refused(&db, 2, T0, &format!("the {name} has no two-handed grip"));
            grip_refused_not(&db, 1);
            // the spear taken beside it is held one-handed
            swap_ok(&db, Take::Rack(3), Some(LEFT));
            assert_eq!(at(&db, 5), Some(left_held(PLAYER)), "{name}");
            assert_eq!(grip_of(&db, 5), 1, "{name}");
            assert_eq!(at(&db, item), Some(held(PLAYER)), "{name}");
            // put down at the rack, it goes home
            put(&db, PLAYER, RIGHT, PutTo::Home, T0).unwrap();
            each_item_in_one_place(&db);
            assert_eq!(at(&db, item), Some(Place::Rack(place)), "{name}");
        }
    }

    #[test]
    fn the_gloves_give_up_both_hands() {
        for hand in [None, Some(LEFT), Some(RIGHT)] {
            let db = arena();
            swap_ok(&db, Take::Rack(1), Some(LEFT));
            swap_ok(&db, Take::Rack(5), hand);
            assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }));
            assert_eq!(at(&db, 1), Some(Place::Rack(0)));
            assert_eq!(at(&db, 3), Some(Place::Rack(1)));
            assert_eq!(
                player_holds(&db),
                vec![((PLAYER, LEFT), 7), ((PLAYER, RIGHT), 7)]
            );
        }
    }

    #[test]
    fn taking_another_item_while_gloved_gives_up_the_gloves() {
        for hand in [None, Some(LEFT), Some(RIGHT)] {
            let db = arena();
            swap_ok(&db, Take::Rack(5), None);
            swap_ok(&db, Take::Rack(4), hand);
            assert_eq!(at(&db, 7), Some(Place::Rack(5)), "{hand:?}");
            let h = hand.unwrap_or(RIGHT);
            assert_eq!(player_holds(&db), vec![((PLAYER, h), 6)]);
        }
    }

    #[test]
    fn a_hand_that_cannot_grasp_takes_nothing() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        for place in [1, 3, 5] {
            let name = ["", "mace", "", "spear", "", "gloves"][place as usize];
            refused_in(
                &db,
                PLAYER,
                Take::Rack(place),
                Some(RIGHT),
                T0,
                &format!("hand 1 cannot grasp the {name}"),
            );
        }
        signal(&db, RIGHT_HAND, true);
        signal(&db, LEFT_HAND, false);
        refused_in(
            &db,
            PLAYER,
            Take::Rack(1),
            Some(LEFT),
            T0,
            "hand 0 cannot grasp the mace",
        );
        // the able hand still takes
        swap_ok(&db, Take::Rack(1), Some(RIGHT));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 3)]);
    }

    #[test]
    fn put_down_at_the_rack_goes_home() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        put_ok(&db, LEFT, PutTo::Home);
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
        put_ok(&db, RIGHT, PutTo::Home);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert!(player_holds(&db).is_empty());
        assert!(loose(&db).is_empty());
        // the gloves from either hand: both
        for hand in [LEFT, RIGHT] {
            swap_ok(&db, Take::Rack(5), None);
            put_ok(&db, hand, PutTo::Home);
            assert_eq!(at(&db, 7), Some(Place::Rack(5)));
            assert!(player_holds(&db).is_empty());
        }
        // a weapon in two hands, whole, from either hand
        for hand in [LEFT, RIGHT] {
            swap_ok(&db, Take::Rack(3), None);
            assert_eq!(grip_of(&db, 5), 2);
            put_ok(&db, hand, PutTo::Home);
            assert_eq!(at(&db, 5), Some(Place::Rack(3)));
            assert!(player_holds(&db).is_empty());
        }
    }

    #[test]
    fn put_down_away_goes_to_the_feet() {
        let db = arena();
        put(&db, PLAYER, RIGHT, PutTo::Feet, T0 + 9).unwrap();
        each_item_in_one_place(&db);
        let now = places(&db);
        assert_eq!(now.pieces.len(), 1);
        let (feet, row) = &now.pieces[0];
        assert_eq!(
            row,
            &PieceRow {
                kind: Kind::Item,
                origin: PLAYER,
                born_ms: T0 + 9,
                item: "broadsword".into(),
                frozen: vec![],
                vel: [0; 6],
                at: STILL,
                rested: false,
            }
        );
        assert_eq!(at(&db, 1), Some(Place::Floor(*feet)));
        assert!(player_holds(&db).is_empty());
        // and taken back from there
        swap_ok(&db, Take::Floor(*feet), None);
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        // the gloves at the feet: both hands
        swap_ok(&db, Take::Rack(5), None);
        put_ok(&db, LEFT, PutTo::Feet);
        assert!(player_holds(&db).is_empty());
        assert!(matches!(at(&db, 7), Some(Place::Floor(_))));
    }

    #[test]
    fn put_down_home_falls_to_the_feet_when_the_place_is_taken() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        // the dagger made to live on the mace's place 1
        db.write(|tx| {
            let row = tx.items.get(&6)?.unwrap();
            tx.items.upsert(
                6,
                ItemRow {
                    at: Place::Rack(1),
                    home: 1,
                    ..row
                },
            )
        })
        .unwrap();
        each_item_in_one_place(&db);
        put_ok(&db, LEFT, PutTo::Home);
        assert!(matches!(at(&db, 3), Some(Place::Floor(_))));
        // with no home at all (the clone's sword): the feet
        let db = arena();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Floor(lying), Some(LEFT));
        put_ok(&db, LEFT, PutTo::Home);
        assert!(matches!(at(&db, 2), Some(Place::Floor(_))));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
    }

    #[test]
    fn put_down_of_an_empty_hand_is_refused() {
        let db = arena();
        put_refused(&db, PLAYER, LEFT, T0, "hand 0 holds nothing");
        put_refused(&db, CLONE, LEFT, T0, "hand 0 holds nothing");
        sword_home(&db);
        put_refused(&db, PLAYER, RIGHT, T0, "hand 1 holds nothing");
        // and the other refusals, in swap's words
        let db = arena();
        put_refused(
            &db,
            17,
            RIGHT,
            T0,
            "only a fighter puts down, not body 17",
        );
        put_refused(&db, PLAYER, 2, T0, "there is no hand 2");
        db.write(|tx| {
            tx.strikes
                .push(Strike {
                    attacker: PLAYER,
                    targets: vec![CLONE],
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "sweep".into(),
                    speed_mm_s: 0,
                    charge_pm: 0,
                    momentum: 500,
                    removed: 0,
                    crushed: 0,
                    stopped_pm: -1,
                    at_ms: T0,
                })
                .map(|_| ())
        })
        .unwrap();
        put_refused(
            &db,
            PLAYER,
            RIGHT,
            T0,
            "body 1 is still recovering for 480 ms",
        );
        put(&db, PLAYER, RIGHT, PutTo::Home, T0 + 480).unwrap();
        for (pm, why) in [
            (None, "body 1 is dead"),
            (Some(600), "body 1 is unconscious"),
        ] {
            let db = arena();
            hurt_brain(&db, pm);
            put_refused(&db, PLAYER, RIGHT, T0, why);
        }
    }

    #[test]
    fn q_acts_on_the_right_hands_weapon_else_the_left() {
        // the right's sword has two grips: it, refused beside the dagger
        let db = arena();
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        grip_refused(&db, 2, T0, "the other hand is not free");
        // the right's dagger has one: the left's spear, refused beside it
        // (before 3D-1 this was the dagger's "no two-handed grip")
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(LEFT));
        assert_eq!(at(&db, 5), Some(left_held(PLAYER)));
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        grip_refused(&db, 2, T0, "the other hand is not free");
        // the right hand freed: the left's spear goes to two hands
        put_ok(&db, RIGHT, PutTo::Home);
        grip_ok(&db, 2);
        assert_eq!(grip_of(&db, 5), 2);
        // a lone dagger in the right: its own refusal, as before
        let db = arena();
        swap_ok(&db, Take::Rack(4), Some(RIGHT));
        grip_refused(&db, 2, T0, "the dagger has no two-handed grip");
    }

    /// One step of a sequence: a take from the rack, a take of the newest
    /// loose item body, a put-down, or a grip.
    #[derive(Clone, Copy, Debug)]
    enum Op {
        Rack(u8, Option<u8>),
        Floor(Option<u8>),
        Put(u8, PutTo),
        Grip(u8),
        Stow(u8),
        Draw(u8),
    }

    #[test]
    fn every_take_and_put_leaves_each_item_in_one_place() {
        use Op::*;
        const L: Option<u8> = Some(LEFT);
        const R: Option<u8> = Some(RIGHT);
        const H: PutTo = PutTo::Home;
        const F: PutTo = PutTo::Feet;
        // sword 0, mace 1, spear 3, dagger 4, gloves 5, kite 7; each step
        // half a second after the last (a stow or draw is made by then)
        let table: [&[Op]; 26] = [
            // stage 3D-4: with something stowed, takes and put-downs of
            // every kind; the stowed item stays where it is
            &[Stow(1), Rack(1, L), Rack(4, R), Rack(3, None), Rack(5, L), Draw(0)],
            &[Stow(1), Rack(3, None), Rack(4, L), Rack(1, None), Put(1, F), Floor(R), Draw(1)],
            &[Rack(7, L), Stow(0), Rack(4, L), Rack(5, None), Put(0, H), Draw(0), Draw(1)],
            &[Rack(3, R), Stow(1), Rack(1, L), Rack(4, R), Put(0, F), Floor(None), Rack(5, R)],
            &[Stow(1), Rack(5, None), Rack(1, R), Put(1, F), Floor(L), Grip(2), Put(0, H)],
            &[Rack(4, L), Stow(1), Stow(0), Draw(1), Rack(7, L), Put(1, F), Floor(None), Draw(0)],
            &[Rack(4, None), Rack(1, None), Rack(3, None), Rack(5, None)],
            &[Rack(4, L), Rack(3, R), Put(1, F), Floor(L), Put(0, H)],
            &[Rack(3, None), Rack(4, L), Rack(1, R), Rack(0, None)],
            &[Grip(2), Rack(4, L), Rack(3, R), Grip(2), Put(0, H), Grip(2)],
            &[Rack(5, R), Rack(4, L), Rack(1, None), Rack(5, L), Put(1, F)],
            &[Put(1, F), Rack(4, None), Floor(None), Rack(3, None)],
            &[
                Put(1, F),
                Rack(1, L),
                Floor(R),
                Put(0, F),
                Floor(L),
                Rack(5, None),
            ],
            &[Rack(3, R), Rack(5, None), Put(0, F), Floor(L), Rack(3, L)],
            &[Rack(4, None), Put(1, H), Put(0, H), Put(0, H), Rack(0, L)],
            &[Rack(1, L), Rack(4, L), Rack(3, L), Rack(5, R), Rack(0, R)],
            &[
                Rack(3, None),
                Grip(1),
                Rack(4, L),
                Grip(2),
                Put(1, F),
                Grip(2),
            ],
            &[Put(1, F), Put(1, F), Floor(None), Floor(None), Floor(L)],
            &[
                Rack(5, None),
                Put(0, F),
                Rack(5, None),
                Floor(None),
                Rack(3, R),
            ],
            &[
                Rack(1, None),
                Rack(4, None),
                Rack(3, None),
                Rack(0, None),
                Rack(5, L),
            ],
            &[
                Grip(2),
                Rack(3, L),
                Rack(4, R),
                Put(0, H),
                Put(1, H),
                Rack(0, L),
            ],
            &[
                Rack(3, R),
                Rack(3, R),
                Rack(4, R),
                Rack(3, L),
                Put(0, F),
                Floor(R),
            ],
            &[
                Rack(4, L),
                Put(1, F),
                Rack(3, None),
                Rack(5, R),
                Floor(None),
            ],
            &[
                Rack(1, L),
                Put(0, F),
                Floor(R),
                Floor(R),
                Put(1, H),
                Floor(None),
            ],
            &[
                Rack(5, L),
                Rack(1, R),
                Rack(4, L),
                Rack(3, None),
                Put(0, H),
                Put(1, F),
            ],
            &[
                Grip(2),
                Rack(5, R),
                Put(1, H),
                Rack(3, R),
                Rack(1, L),
                Rack(0, R),
            ],
        ];
        let (mut ok, mut no) = (0, 0);
        for (n, ops) in table.iter().enumerate() {
            let db = arena();
            let count = places(&db).items.len();
            for (i, op) in ops.iter().enumerate() {
                let before = places(&db);
                let now = T0 + 500 * i as u64;
                let stowed_before = db.write(|tx| stowed_of(tx, PLAYER)).unwrap();
                let got = match *op {
                    Rack(p, h) => swap(&db, PLAYER, Take::Rack(p), h, now),
                    Floor(h) => match loose(&db).last() {
                        Some(&id) => swap(&db, PLAYER, Take::Floor(id), h, now),
                        None => Err("nothing lies".into()),
                    },
                    Put(h, to) => put(&db, PLAYER, h, to, now),
                    Grip(g) => grip(&db, PLAYER, g, now),
                    Stow(h) => stow(&db, PLAYER, h, now),
                    Draw(h) => draw(&db, PLAYER, h, now),
                };
                // (no take, put-down or grip moves the stowed item)
                if !matches!(op, Stow(_) | Draw(_)) {
                    let after = db.write(|tx| stowed_of(tx, PLAYER)).unwrap();
                    assert_eq!(after, stowed_before, "sequence {n} step {i} {op:?}");
                }
                match got {
                    Ok(()) => ok += 1,
                    Err(_) => {
                        no += 1;
                        assert_eq!(places(&db), before, "sequence {n} step {i} {op:?}");
                    }
                }
                each_item_in_one_place(&db);
                assert_eq!(places(&db).items.len(), count, "sequence {n} step {i}");
            }
        }
        // the table goes through more than refusals
        assert!(ok > 110 && no > 5, "{ok} ok, {no} refused");
    }

    // ---- stage 3D-4: stow and draw ----

    fn stowed(body: BodyId) -> Place {
        Place::Stowed { body }
    }

    /// Refuse a stow (`draw` false) or a draw with exactly `why`, writing
    /// nothing at all.
    fn sheathe_refused(
        db: &Db<Arena>,
        draw_it: bool,
        body: BodyId,
        hand: u8,
        now_ms: u64,
        why: &str,
    ) {
        let before = places(db);
        let subs = db.read(|r| (r.holds.subscribe(), r.items.subscribe()));
        let got = if draw_it {
            draw(db, body, hand, now_ms)
        } else {
            stow(db, body, hand, now_ms)
        };
        assert_eq!(got, Err(why.to_string()));
        assert_eq!(places(db), before, "{why}");
        assert!(subs.0.try_recv().unwrap().is_none(), "{why}");
        assert!(subs.1.try_recv().unwrap().is_none(), "{why}");
    }

    /// Each hand: stow the sword, draw it back into that hand; one commit
    /// each.
    #[test]
    fn stow_and_draw_round_trip_in_each_hand() {
        for hand in [LEFT, RIGHT] {
            let db = arena();
            if hand == LEFT {
                db.write(|tx| bodies::set_grip(tx, PLAYER, 1, 1, LEFT))
                    .unwrap();
            }
            let sub = db.read(|r| r.items.subscribe());
            stow(&db, PLAYER, hand, T0).unwrap();
            each_item_in_one_place(&db);
            assert_eq!(at(&db, 1), Some(stowed(PLAYER)));
            assert_eq!(player_holds(&db), vec![]);
            assert!(sub.try_recv().unwrap().is_some());
            assert!(sub.try_recv().unwrap().is_none(), "one commit");
            // (stage 3D-4: once the stow is made)
            draw(&db, PLAYER, hand, T0 + 500).unwrap();
            each_item_in_one_place(&db);
            assert_eq!(at(&db, 1), Some(Place::Held { body: PLAYER, hand }));
            assert_eq!(player_holds(&db), vec![((PLAYER, hand), 1)]);
            assert!(sub.try_recv().unwrap().is_some());
            assert!(sub.try_recv().unwrap().is_none(), "one commit");
            // and drawn into the other hand
            stow(&db, PLAYER, hand, T0 + 1000).unwrap();
            draw(&db, PLAYER, RIGHT - hand, T0 + 1500).unwrap();
            assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT - hand), 1)]);
            each_item_in_one_place(&db);
        }
    }

    /// A shield stowed from the left beside the sword in the right, and the
    /// spear (two hands) stowed from either hand, drawn into both again.
    #[test]
    fn a_shield_and_the_spear_stow_and_draw() {
        let db = arena();
        swap_ok(&db, Take::Rack(7), Some(LEFT));
        stow(&db, PLAYER, LEFT, T0).unwrap();
        assert_eq!(at(&db, 9), Some(stowed(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
        draw(&db, PLAYER, LEFT, T0 + 500).unwrap();
        assert_eq!(at(&db, 9), Some(left_held(PLAYER)));
        each_item_in_one_place(&db);
        for hand in [LEFT, RIGHT] {
            let db = arena();
            swap_ok(&db, Take::Rack(3), Some(RIGHT));
            assert_eq!(grip_of(&db, 5), 2);
            stow(&db, PLAYER, hand, T0).unwrap();
            assert_eq!(at(&db, 5), Some(stowed(PLAYER)));
            assert_eq!(player_holds(&db), vec![]);
            each_item_in_one_place(&db);
            draw(&db, PLAYER, hand, T0 + 500).unwrap();
            assert_eq!(grip_of(&db, 5), 2, "both hands free: two");
            each_item_in_one_place(&db);
        }
        // the spear drawn beside the dagger: one-handed
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        // (a take waits for the stow to be made)
        swap(&db, PLAYER, Take::Rack(4), Some(LEFT), T0 + 500).unwrap();
        draw(&db, PLAYER, RIGHT, T0 + 500).unwrap();
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 6), ((PLAYER, RIGHT), 5)]
        );
        each_item_in_one_place(&db);
    }

    #[test]
    fn stow_refusals() {
        let db = arena();
        sheathe_refused(
            &db,
            false,
            17,
            RIGHT,
            T0,
            "only a fighter stows, not body 17",
        );
        sheathe_refused(&db, false, PLAYER, 2, T0, "there is no hand 2");
        sheathe_refused(&db, false, PLAYER, LEFT, T0, "hand 0 holds nothing");
        // the gloves are worn as a pair
        swap_ok(&db, Take::Rack(5), Some(RIGHT));
        for hand in [LEFT, RIGHT] {
            sheathe_refused(
                &db,
                false,
                PLAYER,
                hand,
                T0,
                "the gloves are worn, not stowed",
            );
        }
        // one stowed already
        let db = arena();
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        swap(&db, PLAYER, Take::Rack(1), Some(RIGHT), T0 + 500).unwrap();
        // (inventory, slice 1: and the right hip and the back full, else
        // it hangs there)
        db.write(|tx| {
            bodies::move_item(tx, 21, Place::Hung { body: PLAYER, spot: crate::gear::HIP_R })?;
            bodies::move_item(tx, 25, Place::Hung { body: PLAYER, spot: crate::gear::BACK })
        })
        .unwrap();
        sheathe_refused(
            &db,
            false,
            PLAYER,
            RIGHT,
            T0,
            "the broadsword is stowed already",
        );
        // dead, unconscious
        for (pm, why) in [
            (None, "body 1 is dead"),
            (Some(600), "body 1 is unconscious"),
        ] {
            let db = arena();
            hurt_brain(&db, pm);
            sheathe_refused(&db, false, PLAYER, RIGHT, T0, why);
        }
    }

    #[test]
    fn draw_refusals() {
        let db = arena();
        sheathe_refused(
            &db,
            true,
            17,
            RIGHT,
            T0,
            "only a fighter draws, not body 17",
        );
        sheathe_refused(&db, true, PLAYER, 2, T0, "there is no hand 2");
        sheathe_refused(&db, true, PLAYER, LEFT, T0, "nothing is stowed");
        // the hand full
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        sheathe_refused(&db, true, PLAYER, LEFT, T0, "hand 0 is full");
        // a hand that cannot grasp
        signal(&db, RIGHT_HAND, false);
        sheathe_refused(
            &db,
            true,
            PLAYER,
            RIGHT,
            T0 + 500,
            "hand 1 cannot grasp the broadsword",
        );
        // dead, unconscious
        for (pm, why) in [
            (None, "body 1 is dead"),
            (Some(600), "body 1 is unconscious"),
        ] {
            let db = arena();
            stow(&db, PLAYER, RIGHT, T0).unwrap();
            hurt_brain(&db, pm);
            sheathe_refused(&db, true, PLAYER, RIGHT, T0, why);
        }
    }

    /// Stage 3D-4, `Q` with both hands full: the browser stows the other
    /// hand's item, then asks for the two-handed grip once the move is
    /// made (refused while it is); `Q` again is the one-handed grip, then
    /// the draw into the freed hand. Each is its own transaction, and the
    /// body is whole after each (stowed, one-handed, if the grip never
    /// comes).
    #[test]
    fn q_with_both_hands_full_is_a_stow_then_a_grip() {
        let db = arena();
        swap_ok(&db, Take::Rack(1), Some(LEFT));
        let left = db.read(|r| r.holds.get(&(PLAYER, LEFT))).unwrap().unwrap();
        grip_refused(&db, 2, T0, "the other hand is not free");
        stow(&db, PLAYER, LEFT, T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, left), Some(Place::Stowed { body: PLAYER }));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
        grip_refused(&db, 2, T0 + 499, "body 1 is still stowing or drawing for 1 ms");
        grip(&db, PLAYER, 2, T0 + 500).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), 1), ((PLAYER, RIGHT), 1)]
        );
        // and back: one hand, then the draw into the hand let go
        grip(&db, PLAYER, 1, T0 + 600).unwrap();
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 1)]);
        draw(&db, PLAYER, LEFT, T0 + 600).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(
            player_holds(&db),
            vec![((PLAYER, LEFT), left), ((PLAYER, RIGHT), 1)]
        );
    }

    /// Stage 3D-4: an accepted stow or draw makes that hand busy for
    /// `stow.move_ms` (a `moves` row, in the same commit); a second stow or
    /// draw by the same body is refused until then, with nothing written.
    #[test]
    fn a_stow_or_draw_takes_a_moment() {
        let moving = |db: &Db<Arena>| db.read(|r| r.moves.get(&PLAYER)).unwrap();
        let db = arena();
        let sub = db.read(|r| r.items.subscribe());
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        assert_eq!(moving(&db), Some(Moving { until_ms: T0 + 500, hand: RIGHT }));
        assert!(sub.try_recv().unwrap().is_some());
        assert!(sub.try_recv().unwrap().is_none(), "one commit");
        for (draw_it, hand) in [(true, RIGHT), (true, LEFT)] {
            sheathe_refused(
                &db,
                draw_it,
                PLAYER,
                hand,
                T0 + 499,
                "body 1 is still stowing or drawing for 1 ms",
            );
        }
        draw(&db, PLAYER, LEFT, T0 + 500).unwrap();
        assert_eq!(moving(&db), Some(Moving { until_ms: T0 + 1000, hand: LEFT }));
        sheathe_refused(
            &db,
            false,
            PLAYER,
            LEFT,
            T0 + 600,
            "body 1 is still stowing or drawing for 400 ms",
        );
        stow(&db, PLAYER, LEFT, T0 + 1000).unwrap();
        // the other body is not held up
        stow(&db, CLONE, RIGHT, T0 + 1000).unwrap();
        // the spear in two hands: both hands busy, stowed and drawn
        let db = arena();
        swap_ok(&db, Take::Rack(3), Some(RIGHT));
        stow(&db, PLAYER, LEFT, T0).unwrap();
        assert_eq!(moving(&db), Some(Moving { until_ms: T0 + 500, hand: 2 }));
        draw(&db, PLAYER, RIGHT, T0 + 500).unwrap();
        assert_eq!(moving(&db), Some(Moving { until_ms: T0 + 1000, hand: 2 }));
        // the knob sets how long; `R` clears the row
        crate::tuning::set(&db, "stow.move_ms", 250_000).unwrap();
        stow(&db, PLAYER, RIGHT, T0 + 1000).unwrap();
        assert_eq!(moving(&db), Some(Moving { until_ms: T0 + 1250, hand: 2 }));
        bodies::reset(&db).unwrap();
        assert_eq!(moving(&db), None);
    }

    /// As takes are: refused until the last strike is recovered.
    #[test]
    fn stow_and_draw_wait_for_recovery() {
        let db = arena();
        let strike_at = |db: &Db<Arena>, at_ms: u64| {
            db.write(|tx| {
                tx.strikes
                    .push(Strike {
                        attacker: PLAYER,
                        targets: vec![CLONE],
                        weapon: "broadsword".into(),
                        attack: "heavy".into(),
                        variant: "sweep".into(),
                        speed_mm_s: 0,
                        charge_pm: 0,
                        momentum: 500,
                        removed: 0,
                        crushed: 0,
                        stopped_pm: -1,
                        at_ms,
                    })
                    .map(|_| ())
            })
            .unwrap()
        };
        strike_at(&db, T0);
        sheathe_refused(
            &db,
            false,
            PLAYER,
            RIGHT,
            T0 + 479,
            "body 1 is still recovering for 1 ms",
        );
        stow(&db, PLAYER, RIGHT, T0 + 480).unwrap();
        strike_at(&db, T0 + 1000);
        sheathe_refused(
            &db,
            true,
            PLAYER,
            RIGHT,
            T0 + 1000,
            "body 1 is still recovering for 480 ms",
        );
        draw(&db, PLAYER, RIGHT, T0 + 1480).unwrap();
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
    }

    /// `R` puts a stowed item back where it started; a put-down or a take
    /// leaves it stowed.
    #[test]
    fn reset_puts_a_stowed_item_back() {
        let db = arena();
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        stow(&db, PLAYER, LEFT, T0).unwrap();
        // (once the stow is made)
        swap(&db, PLAYER, Take::Rack(1), Some(LEFT), T0 + 500).unwrap();
        put(&db, PLAYER, LEFT, PutTo::Feet, T0 + 500).unwrap();
        put(&db, PLAYER, RIGHT, PutTo::Home, T0 + 500).unwrap();
        assert_eq!(at(&db, 6), Some(stowed(PLAYER)));
        // the clone stows too (by the wire alone)
        stow(&db, CLONE, RIGHT, T0).unwrap();
        assert_eq!(at(&db, 2), Some(stowed(CLONE)));
        each_item_in_one_place(&db);
        bodies::reset(&db).unwrap();
        assert_eq!(at(&db, 6), Some(Place::Rack(4)));
        assert_eq!(at(&db, 2), Some(held(CLONE)));
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        each_item_in_one_place(&db);
    }

    /// Stage 3D-4, design section 8's call: a third item taken with
    /// something stowed swaps with a hand exactly as with nothing stowed,
    /// and the stowed item is never displaced. Each case is made twice from
    /// the spawn: once with the sword stowed, once with it put back on its
    /// rack place instead; then the same hands are filled (both, one, none,
    /// the spear in two, the gloves) and the same take made (the rack, the
    /// floor, the gloves' pair; no hand, the left, the right). The answer,
    /// the holds, every other item's place and the floor are the same both
    /// ways, and the sword is still stowed.
    #[test]
    fn a_take_never_displaces_the_stowed_item() {
        const L: Option<u8> = Some(LEFT);
        const R: Option<u8> = Some(RIGHT);
        // mace 1, spear 3, dagger 4, gloves 5, kite 7
        let hands: [(&str, &[(u8, Option<u8>)]); 7] = [
            ("both full", &[(1, R), (4, L)]),
            ("a shield and a weapon", &[(1, R), (7, L)]),
            ("the right full", &[(1, R)]),
            ("the left full", &[(4, L)]),
            ("both empty", &[]),
            ("the spear in two", &[(3, R)]),
            ("the gloves", &[(5, None)]),
        ];
        let takes: [Option<u8>; 6] = [Some(1), Some(3), Some(4), Some(5), Some(7), None];
        let mut cases = 0;
        for (what, setup) in hands {
            for take in takes {
                for hand in [None, L, R] {
                    let made = |stowing: bool| {
                        let db = arena();
                        let floor = drop_clone_sword(&db);
                        if stowing {
                            stow(&db, PLAYER, RIGHT, T0).unwrap();
                        } else {
                            put(&db, PLAYER, RIGHT, PutTo::Home, T0).unwrap();
                        }
                        for &(place, h) in setup {
                            swap(&db, PLAYER, Take::Rack(place), h, T0 + 500).unwrap();
                        }
                        let t = match take {
                            Some(place) => Take::Rack(place),
                            None => Take::Floor(floor),
                        };
                        let got = swap(&db, PLAYER, t, hand, T0 + 1000);
                        each_item_in_one_place(&db);
                        (got, places(&db), db)
                    };
                    let (got, with, db) = made(true);
                    let (want, without, _) = made(false);
                    let case = format!("{what}, take {take:?} into {hand:?}");
                    assert_eq!(got, want, "{case}");
                    assert_eq!(at(&db, 1), Some(stowed(PLAYER)), "{case}");
                    assert_eq!(with.holds, without.holds, "{case}");
                    assert_eq!(with.pieces, without.pieces, "{case}");
                    let others = |p: &Places| -> Vec<(ItemId, ItemRow)> {
                        p.items.iter().filter(|(i, _)| *i != 1).cloned().collect()
                    };
                    assert_eq!(others(&with), others(&without), "{case}");
                    cases += usize::from(got.is_ok());
                }
            }
        }
        assert!(cases > 60, "{cases} takes made");
    }

    /// Stage 3D-4: while a body's stow or draw is being made, neither a take
    /// nor a put-down is made by it (one rule for the whole body, as for a
    /// second stow, a draw and a grip change), with nothing written; the
    /// other body is not held up, and once the move is made both go.
    #[test]
    fn a_take_or_put_down_waits_for_a_stow_or_draw() {
        let db = arena();
        swap_ok(&db, Take::Rack(4), Some(LEFT));
        stow(&db, PLAYER, RIGHT, T0).unwrap();
        let why = "body 1 is still stowing or drawing for 1 ms";
        for hand in [None, Some(LEFT), Some(RIGHT)] {
            refused(&db, PLAYER, Take::Rack(1), T0 + 499, why);
            refused_in(&db, PLAYER, Take::Rack(1), hand, T0 + 499, why);
        }
        put_refused(&db, PLAYER, LEFT, T0 + 499, why);
        // the clone is not held up
        swap(&db, CLONE, Take::Rack(1), Some(LEFT), T0 + 499).unwrap();
        swap(&db, PLAYER, Take::Rack(7), Some(RIGHT), T0 + 500).unwrap();
        assert_eq!(at(&db, 1), Some(stowed(PLAYER)));
        // a draw: the same
        put(&db, PLAYER, RIGHT, PutTo::Home, T0 + 500).unwrap();
        draw(&db, PLAYER, RIGHT, T0 + 600).unwrap();
        put_refused(&db, PLAYER, RIGHT, T0 + 1000, "body 1 is still stowing or drawing for 100 ms");
        refused(&db, PLAYER, Take::Rack(7), T0 + 1000, "body 1 is still stowing or drawing for 100 ms");
        put(&db, PLAYER, RIGHT, PutTo::Home, T0 + 1100).unwrap();
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        each_item_in_one_place(&db);
    }
}
