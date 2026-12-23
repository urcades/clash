//! Weapon damage, slice 7: the whetstone and the anvil (owner, 2026-12-08:
//! "a belt whetstone hones the held edge in about 3 s, anywhere; an anvil
//! by the rack beats out dents; lost voxels stay lost").
//!
//! - **The whetstone** (`hone <body> <hand>`, sent once the page has held
//!   U for `wear.hone_ms`): every edge and point voxel of the item in that
//!   hand is honed one step: a marked one loses a mark level; an unmarked
//!   whole one is honed past forged (`items::HONED`), and then cuts at
//!   `wear.honed_pm` of its material's keenness (sharpness that differs
//!   within one material). A mark taken afterwards ends the honing. A
//!   pushed-in voxel is the anvil's.
//! - **The anvil** (`mend <body> <hand>`, after `wear.mend_ms` of E at the
//!   anvil): within `wear.anvil_reach_mm` of it, every pushed-in voxel of
//!   the item is beaten out whole and every face or plain voxel's marks
//!   go. Edges are the whetstone's. The anvil stands 7.5 m along the
//!   player's rack's wall from its middle, 1 m out from it.
//!
//! Neither brings back a lost voxel. Each refuses when it does nothing.

use fold3::schema::Db;

use crate::items::{EDGE, HONED, POINT, PUSHED, WHOLE};
use crate::schema::{Arena, BodyId, ItemVoxel};

/// Where the anvil stands, mm (feet): at the place's `anvil` anchor, else
/// along the rack anchor's wall.
pub fn anvil() -> [i32; 3] {
    if let Some(a) = crate::place::get().anchor("anvil") {
        return [a[0], a[1], a[2]];
    }
    let z = crate::place::get().anchor("rack").map_or(-12_000, |a| a[2]);
    [7_500, 0, z + if z < 0 { 1_000 } else { -1_000 }]
}

/// The item in `hand` of `body`, with its voxels and keys.
fn held(tx: &crate::schema::ArenaWrite<'_>, body: BodyId, hand: u8) -> fold3::Result<Option<(crate::schema::ItemId, Vec<(u16, ItemVoxel)>)>> {
    let Some(item) = tx.holds.get(&(body, hand))? else { return Ok(None) };
    Ok(Some((item, crate::damage::indexed(&tx.read(), item)?)))
}

/// What a whetstone does to one voxel: the voxel after, when it changes.
pub fn honed(v: &ItemVoxel) -> Option<ItemVoxel> {
    if !matches!(v.purpose, EDGE | POINT) || v.state == PUSHED {
        return None;
    }
    if v.mark > 0 {
        return Some(ItemVoxel { mark: v.mark - 1, state: WHOLE, ..v.clone() });
    }
    (v.state == WHOLE).then(|| ItemVoxel { state: HONED, ..v.clone() })
}

/// What an anvil does to one voxel.
pub fn mended(v: &ItemVoxel) -> Option<ItemVoxel> {
    if v.state == PUSHED {
        return Some(ItemVoxel { state: WHOLE, mark: if matches!(v.purpose, EDGE | POINT) { v.mark } else { 0 }, ..v.clone() });
    }
    (!matches!(v.purpose, EDGE | POINT) && v.mark > 0).then(|| ItemVoxel { mark: 0, ..v.clone() })
}

fn work(db: &Db<Arena>, body: BodyId, hand: u8, what: &str, f: fn(&ItemVoxel) -> Option<ItemVoxel>) -> Result<u32, String> {
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter tends a weapon, not body {body}"));
    }
    if hand > 1 {
        return Err(format!("there is no hand {hand}"));
    }
    let mut changed = 0;
    db.write(|tx| {
        changed = 0;
        let Some((item, voxels)) = held(tx, body, hand)? else { return Ok(()) };
        for (i, v) in voxels {
            if let Some(after) = f(&v) {
                tx.item_voxels.upsert((item, i), after)?;
                changed += 1;
            }
        }
        Ok(())
    })
    .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err(format!("the {what} has nothing to do to what that hand holds"));
    }
    Ok(changed)
}

/// The whetstone on what `body` holds in `hand` (see the module): how many
/// voxels it changed.
pub fn hone(db: &Db<Arena>, body: BodyId, hand: u8) -> Result<u32, String> {
    work(db, body, hand, "whetstone", honed)
}

/// The anvil on what `body` holds in `hand`, `at` where the body was last
/// held (mm; none: not seen, refused).
pub fn mend(db: &Db<Arena>, body: BodyId, hand: u8, at: Option<[i32; 3]>) -> Result<u32, String> {
    let reach = db
        .read(|r| crate::tuning::value_in(r, "wear.anvil_reach_mm"))
        .map_err(|e| e.to_string())?;
    let a = anvil();
    let near = at.is_some_and(|p| {
        let (dx, dz) = (i64::from(p[0] - a[0]), i64::from(p[2] - a[2]));
        dx * dx + dz * dz <= reach * reach
    });
    if !near {
        return Err("the anvil is not within reach".into());
    }
    work(db, body, hand, "anvil", mended)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, PLAYER};

    #[test]
    fn the_whetstone_hones_an_edge_past_forged_and_the_anvil_beats_out_a_dent() {
        let db = crate::schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        // the broadsword (item 1, the player's right hand): one edge voxel
        // nicked, and (for the test) a plain voxel pushed in
        let (edge, plain) = db
            .read(|r| {
                let v = crate::damage::indexed(r, 1)?;
                let e = v.iter().find(|(_, v)| v.purpose == EDGE).unwrap().0;
                let p = v.iter().find(|(_, v)| v.purpose == crate::items::PLAIN).unwrap().0;
                Ok::<_, fold3::Error>((e, p))
            })
            .unwrap();
        db.write(|tx| {
            tx.item_voxels.update(&(1, edge), |v| v.mark = 2)?;
            tx.item_voxels.update(&(1, plain), |v| v.state = PUSHED)
        })
        .unwrap();
        let get = |i: u16| db.read(|r| r.item_voxels.get(&(1, i))).unwrap().unwrap();
        hone(&db, PLAYER, bodies::RIGHT).unwrap();
        assert_eq!(get(edge).mark, 1);
        hone(&db, PLAYER, bodies::RIGHT).unwrap();
        hone(&db, PLAYER, bodies::RIGHT).unwrap();
        assert_eq!((get(edge).mark, get(edge).state), (0, HONED));
        // every edge honed now: a fourth pass does nothing
        assert!(hone(&db, PLAYER, bodies::RIGHT).is_err());
        // a honed steel edge cuts keener than forged
        let k = crate::wear::Knobs::defaults();
        let steel = db.read(|r| r.item_materials.get(&"steel".to_string())).unwrap().unwrap();
        assert!(crate::wear::keen(&steel, 0, HONED, &k) > crate::wear::keen(&steel, 0, WHOLE, &k));
        // the anvil, only within reach
        assert!(mend(&db, PLAYER, bodies::RIGHT, Some([0, 0, 0])).is_err());
        mend(&db, PLAYER, bodies::RIGHT, Some(anvil())).unwrap();
        assert_eq!(get(plain).state, WHOLE);
    }
}
