//! The weapon rack and the swap: hold E by a weapon on the rack or on the
//! floor, and the weapon in hand changes places with it, in one
//! transaction.

use fold3::schema::Db;

use crate::bodies::{self, LEFT, PLAYER, RIGHT};
use crate::caps;
use crate::schema::{Arena, BodyId, ItemId, Place, RACK_PLACES, Weapon};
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

/// Where a taken `weapon` (named `name`) goes, given which hands grasp:
/// `Ok(None)` worn (on both hands; one is enough), `Ok(Some(hand))` held at
/// `hand`. A one-handed weapon goes to the right hand if it grasps, else to
/// the left; a two-handed one needs both and answers `RIGHT` (as
/// `bodies::move_item` stores it). Otherwise the refusal's text.
pub(crate) fn hand_for(
    name: &str,
    weapon: &Weapon,
    left: bool,
    right: bool,
) -> Result<Option<u8>, String> {
    if is_worn(weapon) {
        if left || right {
            Ok(None)
        } else {
            Err(format!("neither hand can take the {name}"))
        }
    } else if weapon.hands >= 2 {
        if left && right {
            Ok(Some(RIGHT))
        } else {
            Err(format!("both hands must grasp to take the {name}"))
        }
    } else if right {
        Ok(Some(RIGHT))
    } else if left {
        Ok(Some(LEFT))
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
///   (`Held { hand: RIGHT }`, a `holds` row for each hand), worn ones (the
///   gloves) on both (`Worn`, a row for each hand); taken from the floor,
///   its item body is removed (the item is not sent home);
/// - each item given up goes to its own home rack place; one with no home
///   (or whose home is somehow taken) is put on the floor as a new item
///   body at the identity transform, which the browser puts at the
///   player's feet and reports the rest of;
/// - holding nothing, the item is just taken.
///
/// Refused, with nothing written, when: `body` is not the player; the
/// place is not on the rack, or empty; the floor id is not an item body;
/// the player has not recovered from its last strike
/// ([`strike::recovered_at`]); the hands cannot take it: one hand
/// must grasp for a one-handed weapon (the right first, else the left),
/// both for a two-handed one, at least one for the gloves.
pub fn swap(db: &Db<Arena>, body: BodyId, take: Take, now_ms: u64) -> Result<(), String> {
    if body != PLAYER {
        return Err(format!("only the player swaps, not body {body}"));
    }
    if let Take::Rack(place) = take
        && place >= RACK_PLACES
    {
        return Err(format!("there is no rack place {place}"));
    }
    db.write(|tx| {
        let r = tx.read();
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
        let to = match hand_for(&taken_row.weapon, &weapon, left, right) {
            Ok(None) => Place::Worn { body },
            Ok(Some(hand)) => Place::Held { body, hand },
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
        bodies::move_item(tx, taken, to)?;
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

#[cfg(test)]
mod tests {
    use fold3::schema::Change;

    use super::*;
    use crate::anatomy::{LEFT_HAND, RIGHT_HAND};
    use crate::arms;
    use crate::bodies::{CLONE, STILL, each_item_in_one_place};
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
            CLONE,
            Take::Rack(1),
            T0,
            "only the player swaps, not body 2",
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
        assert_eq!(hand_for(n, &sword, true, true), Ok(Some(RIGHT)));
        assert_eq!(hand_for(n, &sword, false, true), Ok(Some(RIGHT)));
        assert_eq!(hand_for(n, &sword, true, false), Ok(Some(LEFT)));
        assert_eq!(
            hand_for(n, &sword, false, false),
            Err("neither hand can grasp the broadsword".into())
        );
        let spear = weapon("spear");
        assert_eq!(hand_for("spear", &spear, true, true), Ok(Some(RIGHT)));
        assert_eq!(
            hand_for("spear", &spear, true, false),
            Err("both hands must grasp to take the spear".into())
        );
        assert_eq!(
            hand_for("spear", &spear, false, true),
            Err("both hands must grasp to take the spear".into())
        );
        assert_eq!(
            hand_for("spear", &spear, false, false),
            Err("both hands must grasp to take the spear".into())
        );
        let gloves = weapon("gloves");
        assert_eq!(hand_for("gloves", &gloves, true, false), Ok(None));
        assert_eq!(
            hand_for("gloves", &gloves, false, false),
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

    #[test]
    fn the_spear_still_needs_both_hands() {
        let db = arena();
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
    /// for a one-handed weapon, both for the spear, either for the gloves.
    /// (The player keeps its hands in play for now; the arena is doctored.)
    #[test]
    fn the_hands_must_be_able_to_take_it() {
        let db = arena();
        signal(&db, RIGHT_HAND, false);
        // the left hand alone takes a one-handed weapon, not the spear
        refused(
            &db,
            PLAYER,
            Take::Rack(3),
            T0,
            "both hands must grasp to take the spear",
        );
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
        refused(
            &db,
            PLAYER,
            Take::Rack(3),
            T0,
            "both hands must grasp to take the spear",
        );
        signal(&db, RIGHT_HAND, false);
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
