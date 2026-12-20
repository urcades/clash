//! One subscription shared by all fighters in a synchronous grenade chain.
//! The item table is the only input to held_by and the inventory projection.
use super::{TargetItems, read_inventory};
use crate::fxhash::FxMap;
use crate::schema::{ArenaRead, BodyId, Holder, ItemId, ItemRow, holder_of};
use fold3::schema::{Change, Subscription};

pub(super) struct Cache {
    bodies: FxMap<BodyId, TargetItems>,
    updates: Subscription<(ItemId, Change<ItemRow>)>,
}

impl Cache {
    // Both the subscription and the reads use the start of a strike under
    // the Fold3 writer lock. Another fighter's nested explosion can change
    // any of these entries. Drain all intervening commits before using one.
    pub(super) fn for_strike<'a>(
        slot: &'a mut Option<Self>,
        r: &ArenaRead<'_>,
        body: BodyId,
    ) -> fold3::Result<&'a FxMap<BodyId, TargetItems>> {
        if slot.as_mut().and_then(Self::refresh).is_none() {
            *slot = Some(Self { bodies: FxMap::default(), updates: r.items.subscribe() });
        }
        let cache = slot.as_mut().expect("subscribed for this batch");
        if let std::collections::hash_map::Entry::Vacant(entry) = cache.bodies.entry(body) {
            entry.insert(read_inventory(r, body)?);
        }
        Ok(&cache.bodies)
    }

    fn refresh(&mut self) -> Option<()> {
        while let Some(commit) = self.updates.try_recv().ok()? {
            for (_, change) in commit.changes {
                // A transfer affects both owners. Even with the same owner
                // and item ID, a slot, weapon type or lodged cell can change.
                for row in [change.before(), change.after()].into_iter().flatten() {
                    if let Holder::Body(body) = holder_of(&row.at) {
                        self.bodies.remove(&body);
                    }
                }
            }
        }
        Some(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::{self, Loosed, Place};
    use crate::{armour, bandage, grenade};

    fn item(weapon: &str, at: Place) -> ItemRow {
        ItemRow { weapon: weapon.into(), home: -1, at }
    }

    #[test]
    fn fragment_inventories_follow_transfers_slots_and_lodged_rows() {
        let db = schema::memory();
        let mut slot = None;
        let mut check = |body| {
            db.write(|tx| {
                let r = tx.read();
                let all = Cache::for_strike(&mut slot, &r, body)?;
                assert_eq!(all[&body], read_inventory(&r, body)?);
                for (&id, cached) in all {
                    assert_eq!(cached, &read_inventory(&r, id)?);
                }
                Ok(())
            }).unwrap();
        };
        let belt = |n| Place::Belt { body: PLAYER, slot: n };
        let lodged = |cell| Place::Lodged { body: PLAYER, part: crate::anatomy::HIPS, cell, dir: [0, 1, 0] };
        let suit = Place::Armour { body: PLAYER, piece: 1 };
        let heavy = armour::SUITS[armour::HEAVY_PLATE as usize];
        db.write(|tx| {
            tx.items.upsert(1, item(heavy, suit.clone()))?;
            tx.items.upsert(2, item(bandage::ROLL, belt(1)))?;
            tx.items.upsert(3, item(bandage::ROLL, belt(1)))?;
            tx.items.upsert(4, item(grenade::FRAG, belt(grenade::FIRST)))?;
            tx.items.upsert(5, item("arrow", lodged([1, 2, 3])))?;
            tx.items.upsert(6, item("sword", Place::Held { body: CLONE, hand: 0 }))
        }).unwrap();
        check(PLAYER);
        check(CLONE);
        // Neither the holder nor the item ID changes in these writes.
        db.write(|tx| tx.items.upsert(1, item("cloth", suit.clone()))).unwrap();
        check(PLAYER);
        db.write(|tx| tx.items.upsert(2, item(bandage::ROLL, belt(0)))).unwrap();
        check(PLAYER);
        db.write(|tx| tx.items.upsert(4, item(grenade::FRAG, belt(grenade::PRIMED)))).unwrap();
        check(PLAYER);
        db.write(|tx| tx.items.upsert(5, item("arrow", lodged([3, 2, 1])))).unwrap();
        check(PLAYER);
        db.write(|tx| tx.items.upsert(6, item("sword", Place::Stowed { body: CLONE }))).unwrap();
        check(CLONE);

        // An inner explosion can remove an item from one target, move
        // another to a second fighter and come back several commits later.
        db.write(|tx| tx.items.remove(&2).map(|_| ())).unwrap();
        db.write(|tx| tx.items.upsert(1, item(heavy, Place::Armour { body: CLONE, piece: 2 }))).unwrap();
        check(CLONE);
        check(PLAYER);
        db.write(|tx| tx.items.upsert(6, item("sword", Place::Stowed { body: PLAYER }))).unwrap();
        check(CLONE);
        check(PLAYER);
    }

    #[test]
    fn fragment_inventory_keeps_live_fuses_and_ignores_uncommitted_changes() {
        let db = schema::memory();
        let mut slot = None;
        db.write(|tx| {
            tx.items.upsert(1, item(grenade::FRAG, Place::Belt { body: PLAYER, slot: grenade::PRIMED }))?;
            tx.items.upsert(2, item(bandage::ROLL, Place::Belt { body: PLAYER, slot: 0 }))
        }).unwrap();
        let check = |slot: &mut Option<Cache>, expected| db.write(|tx| {
            let r = tx.read();
            let cached = &Cache::for_strike(slot, &r, PLAYER)?[&PLAYER];
            let hand = [(crate::anatomy::LEFT_HAND, [0; 3], [0.; 3])];
            let hits = grenade::hit_on_belt(&r, &cached.grenades, &hand)?;
            assert_eq!(hits.len(), expected);
            assert_eq!(*cached, read_inventory(&r, PLAYER)?);
            Ok(cached.rolls.as_ptr())
        }).unwrap();
        let rolls = check(&mut slot, 0);
        let bad: fold3::Result<()> = db.write(|tx| {
            tx.items.remove(&2)?;
            assert_eq!(Cache::for_strike(&mut slot, &tx.read(), PLAYER)?[&PLAYER].rolls, [(0, 2)]);
            super::super::refuse("inventory rollback".into())
        });
        assert!(bad.is_err());
        let fuse = |speed_mm_s| Loosed { by: PLAYER, at_ms: 1, speed_mm_s, from: [0; 3], vel: [0; 3] };
        db.write(|tx| tx.loosed.upsert(1, fuse(0))).unwrap();
        assert_eq!(rolls, check(&mut slot, 1));
        db.write(|tx| tx.loosed.upsert(1, fuse(grenade::DROPPED))).unwrap();
        assert_eq!(rolls, check(&mut slot, 0));

        // A disconnected stream cannot prove freshness.
        drop(db);
        schema::memory().write(|tx| {
            let cached = Cache::for_strike(&mut slot, &tx.read(), PLAYER)?;
            assert_eq!(cached[&PLAYER], TargetItems::default());
            Ok(())
        }).unwrap();
    }
}
