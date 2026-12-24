//! Beasts, slice 1 (docs/superpowers/specs/2026-12-17-beasts-design.md):
//! the meadow, an open field to walk out into and look at the creatures.
//!
//! Its arenas are the duel's (a page's own store, `{data}/arenas-meadow`,
//! played in `game/models/meadow.txt`), with body 2 a dog: [`ready`] makes
//! it one, empty-handed, at the arena's setup and after `R`. The page
//! holds it in its stance where the plan's `clone` mark puts it.

use fold3::schema::Db;

use crate::bodies::{CLONE, LEFT, RIGHT};
use crate::schema::{Arena, BodyId};

/// (Slice 5) The pack: the dogs the meadow keeps, body 2 and the extra
/// fighters' ids after it (`fighters::add`, round the clone's mark).
pub const PACK: BodyId = 4;
/// (Creature lab, slice 2) The giant crab's id, after the deer's.
pub const CRAB: BodyId = CLONE + PACK + 1;

/// In the meadow, body 2 made a dog (`creature::set_kind`, which makes it
/// anew of the dog's fill, bare) holding nothing: the sword and shield a
/// fresh arena gives it go (as the range's do, `ladder::range_arm`; `R`
/// makes them again, and this takes them again). (Slice 5) And the rest
/// of the pack made (extra fighters, each then a dog: [`beast`]), and a deer. Elsewhere
/// nothing.
pub fn ready(db: &Db<Arena>) -> fold3::Result<()> {
    // (the Tower's world, 2026-12-19: the tower's body 2 is no longer a dog
    // at the gate but your opponent in the Pit, with the arena's sword and shield)
    if !crate::place::is_meadow() {
        return Ok(());
    }
    beast(db, CLONE)?;
    // (the pack stays at four dogs, ids 3 to 6, now fighters go to 16)
    for body in CLONE + 1..=CRAB {
        if !db.read(|r| r.bodies.contains(&body))? {
            let (made, _) = crate::fighters::add(db, u64::from(body) * 7919).map_err(|e| fold3::Error::reject(std::io::Error::other(e)))?;
            beast(db, made)?;
        }
    }
    Ok(())
}

/// The kind body `body` is in the meadow: a dog of the pack, or (slice 5:
/// the id past the pack) a deer, and past it the giant crab.
pub fn kind_at(body: BodyId) -> u8 {
    if body == CRAB && crate::place::is_meadow() {
        crate::creature::CRAB
    } else if body >= CLONE + PACK && crate::place::is_meadow() {
        crate::creature::DEER
    } else {
        crate::creature::DOG
    }
}

/// Body `body` made a beast of the meadow (as [`ready`] makes body 2: a
/// dog; [`kind_at`]), empty-handed. A
/// fighter added in the meadow (the page keeps its pack: `fighter`) is
/// one. Elsewhere nothing.
pub fn beast(db: &Db<Arena>, body: BodyId) -> fold3::Result<()> {
    if !crate::place::is_meadow() {
        return Ok(());
    }
    let kind = kind_at(body);
    if db.read(|r| crate::creature::of(r, body))? != kind {
        crate::creature::set_kind(db, body, kind).map_err(|e| fold3::Error::reject(std::io::Error::other(e)))?;
    }
    db.write(|tx| {
        for hand in [RIGHT, LEFT] {
            let Some(item) = tx.holds.get(&(body, hand))? else { continue };
            tx.holds.remove(&(body, hand))?;
            if tx.items.get(&item)?.is_some() {
                tx.items.remove(&item)?;
                crate::items::forget(tx, item)?;
            }
        }
        Ok(())
    })
}
