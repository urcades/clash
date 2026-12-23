//! Bed and board at the Tower town's inn (`game/client/board.js`): what a
//! finished dish and a night's sleep do to the body that had them. Free,
//! as the shops are, and only inside the inn.
//!
//! - **A hot dish** warms from within: it adds to the fires' heat the
//!   warmth tick works out ([`crate::warmth::fed`]) for a while after.
//! - **A bed** mends: the body's wounds stop draining, its blood is made
//!   up, it wakes warm and dry. **A bunk** does less: no more bleeding,
//!   warm and dry, half the lost blood made up. Lost limbs, broken bones
//!   and cut flesh stay as they are: the healer's work.

use std::sync::Arc;

use fold3::schema::Db;

use crate::schema::{Arena, Blood, BodyId};

/// The inn's walls (mm, the plan's x and z), a step outside them allowed.
const INN_MM: [[i32; 2]; 2] = [[-39_000, -16_000], [195_700, 214_800]];

/// What can be had: a dish's heat (as a fire's at the chest) and how long
/// it lasts (ms).
fn heat_of(what: &str) -> Option<(f64, u64)> {
    match what {
        "stew" => Some((1.2, 240_000)),
        "ale" => Some((0.3, 120_000)),
        "bread" => Some((0.4, 90_000)),
        _ => None,
    }
}

/// `body` finished a dish, or slept the night in a `bed` or a `bunk`.
pub fn board(db: &Arc<Db<Arena>>, body: BodyId, what: &str, feet_mm: [i32; 3], now_ms: u64) -> Result<(), String> {
    let inside = |v: i32, [lo, hi]: [i32; 2]| (lo..=hi).contains(&v);
    if !crate::place::is_tower() || !inside(feet_mm[0], INN_MM[0]) || !inside(feet_mm[2], INN_MM[1]) {
        return Err("that is had at the inn".into());
    }
    if let Some((heat, ms)) = heat_of(what) {
        crate::warmth::fed(db, body, heat, now_ms + ms);
        return Ok(());
    }
    let share = match what {
        "bed" => 1000,
        "bunk" => 500,
        _ => return Err(format!("the inn has no {what}")),
    };
    db.write(|tx| -> fold3::Result<()> {
        let Some(was) = tx.blood.get(&body)? else { return Ok(()) };
        crate::blood::stub_heal(tx, body)?;
        if let Some(b) = tx.blood.get(&body)? {
            let left_ul = was.left_ul + (b.left_ul - was.left_ul) * share / 1000;
            tx.blood.upsert(body, Blood { left_ul, ..b })?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not sleep: {e}"))?;
    crate::warmth::dried(db, body);
    crate::cold::set_chill(db, body, 0, now_ms).map(|_| ())
}
