//! The weapon rack and the swap: hold E by a weapon on the rack or on the
//! floor, and the weapon in hand changes places with it, in one
//! transaction.

use fold3::schema::Db;

use crate::arms;
use crate::bodies::{self, CLONE, LEFT, PLAYER, RIGHT};
use crate::caps;
use crate::schema::{Arena, ArenaRead, BodyId, ItemId, Place, RACK_PLACES, Weapon};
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

/// [`bodies::has_grip`] read as committed in `r`.
fn has_grip(r: &ArenaRead<'_>, name: &str, weapon: &Weapon, grip: u8) -> fold3::Result<bool> {
    bodies::has_grip(name, Some(weapon), grip, |k| {
        Ok(r.attacks.get(k)?.is_some())
    })
}

/// Where a taken `weapon` (named `name`) goes, given which hands grasp and
/// whether it has its other grip (`other`): `Ok(None)` worn (on both
/// hands; one is enough), `Ok(Some((hand, grip)))` held at `hand` in
/// `grip` hands. A one-handed weapon goes to the right hand if it grasps,
/// else to the left; a two-handed one with both hands grasping is held in
/// both and answers `RIGHT` (as `bodies::move_item` stores it); with one
/// hand grasping, a two-handed one with a one-handed grip (the spear) is
/// held one-handed in that hand, one without needs both. Otherwise the
/// refusal's text.
pub(crate) fn hand_for(
    name: &str,
    weapon: &Weapon,
    other: bool,
    left: bool,
    right: bool,
) -> Result<Option<(u8, u8)>, String> {
    let two = weapon.hands >= 2;
    if is_worn(weapon) {
        if left || right {
            Ok(None)
        } else {
            Err(format!("neither hand can take the {name}"))
        }
    } else if two && left && right {
        Ok(Some((RIGHT, 2)))
    } else if two && !other {
        Err(format!("both hands must grasp to take the {name}"))
    } else if right {
        Ok(Some((RIGHT, 1)))
    } else if left {
        Ok(Some((LEFT, 1)))
    } else {
        Err(format!("neither hand can grasp the {name}"))
    }
}

/// A swap refused, with its reason.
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

/// `body` takes the item at `take` and gives up what it holds or wears,
/// in one transaction (`holds`, `items` and `pieces` change together):
///
/// - the taken item goes to the hands: a one-handed weapon to the right
///   hand (`Held { hand: RIGHT }`), or to the left (`Held { hand: LEFT }`)
///   when only the left can grasp ([`hand_for`]), a two-handed one to both
///   (`Held { hand: RIGHT }`, a `holds` row for each hand), or, when only
///   one hand grasps and it has a one-handed grip (the spear), one-handed
///   to that hand; worn ones (the gloves) on both (`Worn`, a row for each
///   hand); taken from the floor,
///   its item body is removed (the item is not sent home);
/// - each item given up goes to its own home rack place; one with no home
///   (or whose home is somehow taken) is put on the floor as a new item
///   body at the identity transform, which the browser puts at the
///   player's feet and reports the rest of;
/// - holding nothing, the item is just taken.
///
/// Refused, with nothing written, when: `body` is neither the player nor
/// the clone; `body` is dead or unconscious (the texts `grip` uses); the
/// place is not on the rack, or empty; the floor id is not an item body;
/// the player has not recovered from its last strike
/// ([`strike::recovered_at`]); the hands cannot take it: one hand
/// must grasp for a one-handed weapon (the right first, else the left)
/// or a two-handed one with a one-handed grip, both for a two-handed one
/// without, at least one for the gloves.
pub fn swap(db: &Db<Arena>, body: BodyId, take: Take, now_ms: u64) -> Result<(), String> {
    if body != PLAYER && body != CLONE {
        return Err(format!(
            "only the player or the clone swaps, not body {body}"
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
        let Some(weapon) = r.weapons.get(&taken_row.weapon)? else {
            return refuse(format!("there is no weapon {:?}", taken_row.weapon));
        };
        let (_, held) = caps::read(&r, body)?;
        let grasps = |cap: u8| held & (1 << cap) != 0;
        let (left, right) = (grasps(caps::GRASP_LEFT), grasps(caps::GRASP_RIGHT));
        let other = has_grip(
            &r,
            &taken_row.weapon,
            &weapon,
            arms::other_grip(weapon.hands),
        )?;
        let to = match hand_for(&taken_row.weapon, &weapon, other, left, right) {
            Ok(to) => to,
            Err(why) => return refuse(why),
        };
        // what it holds or wears now, each item once
        let mut given: Vec<ItemId> = Vec::new();
        for hand in [LEFT, RIGHT] {
            if let Some(item) = r.holds.get(&(body, hand))?
                && !given.contains(&item)
            {
                given.push(item);
            }
        }
        // Take first: it writes only its own hand's row, then the item given
        // up removes the rows still its own, so no `holds` key is removed
        // and written again (a left-hand take leaves the old item's RIGHT
        // row to be removed with it).
        if let Take::Floor(id) = take {
            bodies::remove_loose(tx, id)?;
        }
        match to {
            None => bodies::move_item(tx, taken, Place::Worn { body })?,
            Some((hand, grip)) => bodies::set_grip(tx, body, taken, grip, hand)?,
        }
        for item in given {
            let row = tx.items.get(&item)?.filter(|row| {
                matches!(row.at, Place::Held { body: b, .. } | Place::Worn { body: b } if b == body)
            });
            let Some(row) = row else {
                // a stale hold (no item row, or the row says it is
                // elsewhere): the hand is free now; drop what is left of it
                for hand in [LEFT, RIGHT] {
                    if tx.holds.get(&(body, hand))? == Some(item) {
                        tx.holds.remove(&(body, hand))?;
                    }
                }
                continue;
            };
            match bodies::free_home(&row, &bodies::rack_taken(tx)?) {
                Some(place) => bodies::move_item(tx, item, Place::Rack(place))?,
                None => {
                    bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?;
                }
            }
        }
        Ok(())
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not swap: {e}"),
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
        let mut found = None;
        for hand in [RIGHT, LEFT] {
            if let Some(item) = tx.holds.get(&(body, hand))?
                && let Some(row) = tx.items.get(&item)?
                && matches!(row.at, Place::Held { body: b, .. } if b == body)
            {
                found = Some((item, row));
                break;
            }
        }
        let Some((item, row)) = found else {
            return refuse("nothing held to grip".into());
        };
        let Some(weapon) = r.weapons.get(&row.weapon)? else {
            return refuse(format!("there is no weapon {:?}", row.weapon));
        };
        if !has_grip(&r, &row.weapon, &weapon, grip)? {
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
        bodies::ensure_spawned(&db).unwrap();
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

    fn swap_ok(db: &Db<Arena>, take: Take) {
        swap(db, PLAYER, take, T0).unwrap();
        each_item_in_one_place(db);
    }

    #[test]
    fn taking_the_mace_puts_the_sword_on_its_own_place() {
        let db = arena();
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Rack(1));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 3), ((CLONE, RIGHT), 2)]);
        db.write(|tx| bodies::item_at(tx, &Place::Rack(1)))
            .map(|found| assert!(found.is_none(), "place 1 is empty"))
            .unwrap();
        // the sword back from place 0
        swap_ok(&db, Take::Rack(0));
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
    }

    /// The spear fills both hands; giving it up for the dagger sends it
    /// home and leaves one row, and no `holds` key is removed and written
    /// again in that commit (the right hand's row is written over).
    #[test]
    fn taking_the_spear_fills_both_hands() {
        let db = arena();
        swap_ok(&db, Take::Rack(3));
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
        swap_ok(&db, Take::Rack(4));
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
        swap_ok(&db, Take::Rack(5));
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
        swap_ok(&db, Take::Rack(1));
        assert_eq!(at(&db, 7), Some(Place::Rack(5)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 3), ((CLONE, RIGHT), 2)]);
        // from the spear to the gloves and back to the spear
        swap_ok(&db, Take::Rack(3));
        swap_ok(&db, Take::Rack(5));
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(at(&db, 7), Some(Place::Worn { body: PLAYER }));
        swap_ok(&db, Take::Rack(3));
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
    /// itself is held, not sent home or deleted. The player's own sword
    /// goes home.
    #[test]
    fn picking_up_from_the_floor_removes_the_item_body() {
        let db = arena();
        let lying = drop_clone_sword(&db);
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Floor(lying));
        let now = places(&db);
        assert!(now.pieces.is_empty(), "{:?}", now.pieces);
        assert_eq!(at(&db, 2), Some(held(PLAYER)));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(now.holds, vec![((PLAYER, RIGHT), 2)]);
    }

    /// The homeless sword given up for the mace is put on the floor again
    /// as a new item body at the identity transform, which the browser
    /// places and reports the rest of; the player's own sword stays on
    /// place 0.
    #[test]
    fn a_homeless_weapon_is_put_on_the_floor() {
        let db = arena();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Floor(lying));
        swap(&db, PLAYER, Take::Rack(1), T0 + 7).unwrap();
        each_item_in_one_place(&db);
        let now = places(&db);
        assert_eq!(now.pieces.len(), 1, "{:?}", now.pieces);
        let (id, row) = &now.pieces[0];
        assert!(*id > lying, "a new body");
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
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        // and it can be picked up again: the mace goes home
        swap_ok(&db, Take::Floor(*id));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert!(places(&db).pieces.is_empty());
    }

    /// Holding nothing (not reached in play yet), the item is just taken.
    #[test]
    fn holding_nothing_just_takes() {
        let db = arena();
        db.write(|tx| bodies::move_item(tx, 1, Place::Rack(0)))
            .unwrap();
        each_item_in_one_place(&db);
        assert_eq!(holds(&db), vec![((CLONE, RIGHT), 2)]);
        swap_ok(&db, Take::Rack(3));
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

    /// Refuse `take` with exactly `why`, writing nothing at all.
    fn refused(db: &Db<Arena>, body: BodyId, take: Take, now_ms: u64, why: &str) {
        let before = places(db);
        let subs = db.read(|r| {
            (
                r.holds.subscribe(),
                r.items.subscribe(),
                r.pieces.subscribe(),
            )
        });
        assert_eq!(
            swap(db, body, take, now_ms),
            Err(why.to_string()),
            "{take:?}"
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
            3,
            Take::Rack(1),
            T0,
            "only the player or the clone swaps, not body 3",
        );
        refused(&db, PLAYER, Take::Rack(6), T0, "there is no rack place 6");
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
        swap(&db, PLAYER, Take::Rack(1), T0 + 480).unwrap();
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        // a strike from a clock that ran ahead does not hold it up
        strike(PLAYER, T0 + 100_000);
        swap(&db, PLAYER, Take::Rack(0), T0 + 1000).unwrap();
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
        swap_ok(&db, Take::Rack(1));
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
        swap_ok(&db, Take::Rack(1));
        swap_ok(&db, Take::Rack(2));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(at(&db, 4), Some(left_held(PLAYER)));
        assert_eq!(holds(&db), vec![((PLAYER, LEFT), 4), ((CLONE, RIGHT), 2)]);
    }

    /// The old weapon in the LEFT hand while the right can grasp: the new
    /// one goes to the right hand, the old one goes home, one row is left.
    #[test]
    fn a_left_held_weapon_gives_way_to_the_right_hand() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(1));
        assert_eq!(at(&db, 3), Some(left_held(PLAYER)));
        signal(&db, RIGHT_HAND, true);
        swap_ok(&db, Take::Rack(2));
        assert_eq!(at(&db, 4), Some(held(PLAYER)));
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(holds(&db), vec![((PLAYER, RIGHT), 4), ((CLONE, RIGHT), 2)]);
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
        swap_ok(&db, Take::Rack(5));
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
        swap_ok(&db, Take::Rack(4));
        assert_eq!(at(&db, 6), Some(held(PLAYER)));
        // the right hand alone takes the spear one-handed
        swap_ok(&db, Take::Rack(3));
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
        let spawn = places(&db);
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Rack(3));
        swap_ok(&db, Take::Floor(lying));
        swap_ok(&db, Take::Rack(5));
        assert!(!places(&db).pieces.is_empty());
        bodies::reset(&db).unwrap();
        assert_eq!(places(&db), spawn);
        each_item_in_one_place(&db);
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
        swap_ok(&db, Take::Rack(3));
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
        swap_ok(&db, Take::Rack(3));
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
            swap_ok(&db, Take::Rack(3));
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

    /// The clone's right hand cannot grasp: a mace lying on the floor goes
    /// to its left hand, and the clone's sword gives way.
    #[test]
    fn the_clone_takes_a_floor_item_in_its_able_hand() {
        let db = arena();
        db.write(|tx| tx.signal.upsert((CLONE, RIGHT_HAND), false))
            .unwrap();
        let lying = db
            .write(|tx| bodies::put_on_floor(tx, 3, CLONE, T0, [0; 6]))
            .unwrap();
        each_item_in_one_place(&db);
        swap(&db, CLONE, Take::Floor(lying), T0).unwrap();
        each_item_in_one_place(&db);
        assert_eq!(at(&db, 3), Some(left_held(CLONE)));
        assert_eq!(
            holds(&db)
                .into_iter()
                .filter(|((b, _), _)| *b == CLONE)
                .collect::<Holds>(),
            vec![((CLONE, LEFT), 3)]
        );
        // the player's hand is untouched
        assert_eq!(at(&db, 1), Some(held(PLAYER)));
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
        swap_ok(&db, Take::Rack(4));
        grip_refused(&db, 2, T0, "the dagger has no two-handed grip");
        // already in its one grip: nothing to do
        grip_refused_not(&db, 1);
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 6)]);
    }

    #[test]
    fn gloves_and_bare_hands_have_nothing_to_grip() {
        let db = arena();
        swap_ok(&db, Take::Rack(5));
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
        swap_ok(&db, Take::Rack(3));
        grip_refused_not(&db, 2);
        grip_ok(&db, 1);
        grip_refused_not(&db, 1);
    }

    #[test]
    fn one_hand_takes_the_spear_one_handed() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        sword_home(&db);
        swap_ok(&db, Take::Rack(3));
        assert_eq!(at(&db, 5), Some(left_held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, LEFT), 5)]);
        assert_eq!(grip_of(&db, 5), 1);
        // the left hand out instead: the right takes it
        let db = arena();
        signal(&db, LEFT_HAND, false);
        swap_ok(&db, Take::Rack(3));
        assert_eq!(at(&db, 5), Some(held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 5)]);
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
    }

    #[test]
    fn both_hands_take_each_weapon_in_its_default_grip() {
        let db = arena();
        for (place, item, weapon, grip) in [
            (1, 3, "mace", 1),
            (2, 4, "morning-star", 1),
            (3, 5, "spear", 2),
            (4, 6, "dagger", 1),
            (0, 1, "broadsword", 1),
        ] {
            swap_ok(&db, Take::Rack(place));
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
        swap_ok(&db, Take::Rack(1));
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        assert_eq!(at(&db, 3), Some(held(PLAYER)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 3)]);
        // the spear held one-handed given up for the dagger
        swap_ok(&db, Take::Rack(3));
        grip_ok(&db, 1);
        swap_ok(&db, Take::Rack(4));
        assert_eq!(at(&db, 5), Some(Place::Rack(3)));
        assert_eq!(player_holds(&db), vec![((PLAYER, RIGHT), 6)]);
    }

    #[test]
    fn a_reset_gives_default_grips() {
        let db = arena();
        let spawn = places(&db);
        grip_ok(&db, 2);
        bodies::reset(&db).unwrap();
        assert_eq!(places(&db), spawn);
        each_item_in_one_place(&db);
        swap_ok(&db, Take::Rack(3));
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
            bodies::ensure_spawned(&db).unwrap();
            arms::seed(&db).unwrap();
            db
        };
        let db = open();
        let lying = drop_clone_sword(&db);
        swap_ok(&db, Take::Rack(3));
        swap_ok(&db, Take::Floor(lying));
        swap_ok(&db, Take::Rack(5));
        let before = places(&db);
        assert_eq!(before.pieces.len(), 1);
        db.close().unwrap();
        let db = open();
        assert_eq!(places(&db), before);
        each_item_in_one_place(&db);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&parent);
    }
}
