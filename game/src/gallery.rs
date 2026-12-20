//! The Shooting Gallery (Ed, 2026-12-20): the Scavenger crews' night gun
//! yard in the Tower town's Rag Warren (tools/tower-gallery.py), fought in
//! the town itself as the Pit's bouts are. You walk in with your own body,
//! take a gun off the crews' table, and step into the lane; the opponent
//! (body 2, the Pit's) is brought over and handed one too. Its sword and
//! shield come back when it goes home to the Pit.
//!
//! The page asks: `gallery <body> <gun>` arms the body with a fresh loaded
//! gun of the table's ([`GUNS`]) and its magazines; `gallery 2 sword` puts
//! body 2's gun away and gives it back its sword and shield. The Tower only.

use fold3::schema::Db;

use crate::bodies::{CLONE, LEFT, PLAYER, RIGHT, SPAWN_HOLDS, SPAWN_ITEMS};
use crate::schema::{Arena, ArenaWrite, BodyId, ItemId, ItemRow};

/// The crews' table: what may be taken (the gun range's five).
pub const GUNS: [&str; 5] = [crate::gun::PISTOL, crate::gun::REVOLVER, crate::gun::CARBINE, crate::gun::RIFLE, crate::gun::SHOTGUN];

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<std::io::Error>() {
        Some(r) => r.to_string(),
        None => format!("could not do it: {e}"),
    }
}

/// `body` (you, or body 2) handed `gun` off the crews' table, in its right
/// hand, loaded, its magazines on its rig. What it held: a gun of the
/// table's is handed back (gone); body 2's sword and shield are put away
/// (gone: [`home`] gives them back); anything else of yours is put down
/// at your feet.
pub fn arm(db: &Db<Arena>, body: BodyId, gun: &str, now_ms: u64) -> Result<(), String> {
    if !crate::place::is_tower() {
        return Err("there is no gallery here".into());
    }
    if body != PLAYER && body != CLONE {
        return Err(format!("body {body} is not one of the Gallery's"));
    }
    let Some(gun) = GUNS.iter().copied().find(|g| *g == gun) else {
        return Err(format!("the crews have no {gun}"));
    };
    db.write(|tx| {
        for hand in [RIGHT, LEFT] {
            let Some(item) = tx.holds.get(&(body, hand))? else { continue };
            let Some(row) = tx.items.get(&item)? else { continue };
            if body == CLONE || (crate::gun::is_gun(&row.weapon) && item >= crate::gun::KIT_FIRST) {
                drop_item(tx, body, item)?;
            } else {
                crate::bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?;
            }
        }
        let id = crate::gun::arm(tx, body, gun, RIGHT)?;
        let grip = if gun == crate::gun::PISTOL || gun == crate::gun::REVOLVER { 1 } else { 2 };
        crate::bodies::set_grip(tx, body, id, grip, RIGHT)
    })
    .map_err(refusal)?;
    crate::gun::stock_held(db, body).map_err(|e| format!("could not fill the rig: {e}"))
}

/// Body 2 home from the Gallery: its gun handed back, its sword and shield
/// (the arena's, `bodies::SPAWN_HOLDS`) in its empty hands again.
pub fn home(db: &Db<Arena>) -> Result<(), String> {
    if !crate::place::is_tower() {
        return Err("there is no gallery here".into());
    }
    db.write(|tx| {
        for hand in [RIGHT, LEFT] {
            let Some(item) = tx.holds.get(&(CLONE, hand))? else { continue };
            if tx.items.get(&item)?.is_some_and(|r| crate::gun::is_gun(&r.weapon)) {
                drop_item(tx, CLONE, item)?;
            }
        }
        for ((b, hand), id) in SPAWN_HOLDS {
            if b != CLONE || tx.holds.get(&(b, hand))?.is_some() {
                continue;
            }
            let Some((_, weapon, home, at)) = SPAWN_ITEMS.iter().find(|(i, ..)| *i == id) else { continue };
            if tx.items.get(&id)?.is_none() {
                tx.items.upsert(id, ItemRow { weapon: (*weapon).into(), home: *home, at: at.clone() })?;
                crate::items::restore(tx, id, weapon)?;
            }
            crate::bodies::move_item(tx, id, at.clone())?;
        }
        Ok(())
    })
    .map_err(refusal)
}

/// Item `item` out of `body`'s hands and gone (with a gun's rounds).
fn drop_item(tx: &mut ArenaWrite<'_>, body: BodyId, item: ItemId) -> fold3::Result<()> {
    for hand in [RIGHT, LEFT] {
        if tx.holds.get(&(body, hand))? == Some(item) {
            tx.holds.remove(&(body, hand))?;
        }
    }
    if tx.items.get(&item)?.is_some() {
        tx.items.remove(&item)?;
        crate::items::forget(tx, item)?;
    }
    Ok(())
}
