//! Bed and board in the Tower's town (`game/client/board.js`): what a
//! finished dish and a night's sleep do to the body that had them, at the
//! inn and at the healer's; the Shooting Gallery's bar and kitchen serve
//! dishes too. Free, as the shops are, and only in the house that gives it.
//!
//! - **A hot dish** warms from within: it adds to the fires' heat the
//!   warmth tick works out ([`crate::warmth::fed`]) for a while after.
//! - **A bed** mends: the body's wounds stop draining, its blood is made
//!   up, it wakes warm and dry. **A bunk** does less: no more bleeding,
//!   warm and dry, half the lost blood made up. Lost limbs, broken bones
//!   and cut flesh stay as they are: the healer's work.
//! - **The healer's stitches** ([`stitch`](board)) stop every wound's
//!   draining, there at the counter, and no more. **Her cot**, till
//!   morning, does what the bed does and grows cut flesh back as scar and
//!   knits bones ([`crate::growth::reform`]). A limb or an eye once gone
//!   stays gone.

use std::sync::Arc;

use fold3::schema::Db;

use crate::schema::{Arena, Blood, BodyId};

/// The inn's walls (mm, the plan's x and z), a step outside them allowed.
const INN_MM: [[i32; 2]; 2] = [[-39_000, -16_000], [195_700, 214_800]];
/// The healer's house with its arcade and garden, the same.
const HEALER_MM: [[i32; 2]; 2] = [[4_300, 21_700], [148_000, 167_500]];

/// The crews' house at the Shooting Gallery, its gun yard and its graves.
const GALLERY_MM: [[i32; 2]; 2] = [[-233_000, -142_000], [-263_000, -204_000]];

/// What can be had: a dish's heat (as a fire's at the chest) and how long
/// it lasts (ms).
fn heat_of(what: &str) -> Option<(f64, u64)> {
    match what {
        "stew" => Some((1.2, 240_000)),
        "ale" => Some((0.3, 120_000)),
        "bread" => Some((0.4, 90_000)),
        "tea" => Some((0.6, 150_000)),
        _ => None,
    }
}

/// `body` finished a dish, slept the night in a `bed`, a `bunk` or the
/// healer's `cot`, or had its wounds sewn (`stitch`).
pub fn board(db: &Arc<Db<Arena>>, body: BodyId, what: &str, feet_mm: [i32; 3], now_ms: u64) -> Result<(), String> {
    let inside = |v: i32, [lo, hi]: [i32; 2]| (lo..=hi).contains(&v);
    let within = |house: [[i32; 2]; 2]| crate::place::is_tower() && inside(feet_mm[0], house[0]) && inside(feet_mm[2], house[1]);
    let (house, name) = match what {
        "tea" | "stitch" | "cot" => (HEALER_MM, "the healer's"),
        _ => (INN_MM, "the inn"),
    };
    let crews = matches!(what, "ale" | "stew" | "bread") && within(GALLERY_MM);
    if !within(house) && !crews {
        return Err(format!("that is had at {name}"));
    }
    if let Some((heat, ms)) = heat_of(what) {
        crate::warmth::fed(db, body, heat, now_ms + ms);
        return Ok(());
    }
    let share = match what {
        "bed" | "cot" => 1000,
        "bunk" => 500,
        "stitch" => 0,
        _ => return Err(format!("the inn has no {what}")),
    };
    db.write(|tx| -> fold3::Result<()> {
        let Some(was) = tx.blood.get(&body)? else { return Ok(()) };
        if what == "cot" && tx.deaths.get(&body)?.is_none() {
            crate::growth::reform(tx, body)?;
        }
        crate::blood::stub_heal(tx, body)?;
        if let Some(b) = tx.blood.get(&body)? {
            let left_ul = was.left_ul + (b.left_ul - was.left_ul) * share / 1000;
            tx.blood.upsert(body, Blood { left_ul, ..b })?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not be mended: {e}"))?;
    if what == "stitch" {
        return Ok(());
    }
    crate::warmth::dried(db, body);
    crate::cold::set_chill(db, body, 0, now_ms).map(|_| ())
}
