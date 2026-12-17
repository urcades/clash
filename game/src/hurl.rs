//! Ranged part 3, slice 6: throwing knives and javelins, things made to be
//! thrown (the design's section 5). Each is a real item on the rack wall
//! past the crossbows, three of each for the player and three for the
//! clone, thrown by the throw as built (Y and a hand's button), point
//! first (a `throws` row), fetched, lodged and pulled as thrown things are.
//! A knife can also go on the belt, as a roll does (`strap::belt`).
//!
//! Ids from [`FIRST`] (above the guns' block), places [`PLACES`]: the
//! knives' pairs (the player's, the clone's) then the javelins'.

use crate::schema::{ArenaWrite, ItemId, ItemRow, Place};

/// The throwing knife's weapon row: a small balanced steel blade, about
/// 22 cm and 100 g.
pub const KNIFE: &str = "throwing-knife";
/// The javelin's weapon row: a light spear about 2 m and 850 g.
pub const JAVELIN: &str = "javelin";
/// The first id a knife or a javelin takes.
pub const FIRST: ItemId = 1 << 24;
/// Each of each body's own (three knives, three javelins).
pub const EACH: u8 = 3;
/// Their rack places: the knives 68..73 then the javelins 74..79, each pair
/// the player's then the clone's.
pub const PLACES: [u8; 12] = [68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79];

/// Every knife's and javelin's row as a fresh arena has them, at home.
pub fn spawn_rows() -> Vec<(ItemId, ItemRow)> {
    PLACES
        .iter()
        .enumerate()
        .map(|(i, &place)| {
            let weapon = if i < 2 * usize::from(EACH) { KNIFE } else { JAVELIN };
            (FIRST + i as ItemId, ItemRow { weapon: weapon.into(), home: i32::from(place), at: Place::Rack(place) })
        })
        .collect()
}

/// Every knife and javelin home and whole, none other in their ids (at the
/// first spawn and at `R`), as `gun::seed` does for the guns.
pub fn seed(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    // (the gun range: its racks hang guns, no knives or javelins)
    let want = if crate::place::is_range() { Vec::new() } else { spawn_rows() };
    crate::gun::seed_block(tx, FIRST, crate::gear::PACK_FIRST, want)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_knives_and_three_javelins_each() {
        let rows = spawn_rows();
        assert_eq!(rows.len(), 12);
        assert_eq!(rows[0], (FIRST, ItemRow { weapon: KNIFE.into(), home: 68, at: Place::Rack(68) }));
        assert_eq!(rows[11].1.weapon, JAVELIN);
        assert!(FIRST > crate::gun::FIRST + 1000);
    }
}
