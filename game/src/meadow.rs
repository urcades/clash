//! Beasts, slice 1 (docs/superpowers/specs/2026-12-17-beasts-design.md):
//! the meadow, an open field to walk out into and look at the creatures.
//!
//! Its arenas are the duel's (a page's own store, `{data}/arenas-meadow`,
//! played in `game/models/meadow.txt`), with body 2 a dog: [`ready`] makes
//! it one, empty-handed, at the arena's setup and after `R`. The page
//! holds it in its stance where the plan's `clone` mark puts it.

use fold3::schema::Db;

use crate::bodies::{CLONE, LEFT, RIGHT};
use crate::schema::Arena;

/// In the meadow, body 2 made a dog (`creature::set_kind`, which makes it
/// anew of the dog's fill, bare) holding nothing: the sword and shield a
/// fresh arena gives it go (as the range's do, `ladder::range_arm`; `R`
/// makes them again, and this takes them again). Elsewhere nothing.
pub fn ready(db: &Db<Arena>) -> fold3::Result<()> {
    // (the tower greybox: its body 2 a dog at the gate too)
    if !crate::place::is_meadow() && !crate::place::is_tower() {
        return Ok(());
    }
    if db.read(|r| crate::creature::of(r, CLONE))? != crate::creature::DOG {
        crate::creature::set_kind(db, CLONE, crate::creature::DOG).map_err(|e| fold3::Error::reject(std::io::Error::other(e)))?;
    }
    db.write(|tx| {
        for hand in [RIGHT, LEFT] {
            let Some(item) = tx.holds.get(&(CLONE, hand))? else { continue };
            tx.holds.remove(&(CLONE, hand))?;
            if tx.items.get(&item)?.is_some() {
                tx.items.remove(&item)?;
                crate::items::forget(tx, item)?;
            }
        }
        Ok(())
    })
}
