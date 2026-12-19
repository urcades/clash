//! (Shellshock) What lies about the yard as a round begins (the owner,
//! 2026-12-17: "more ammo strewn about the level, weapons themselves
//! randomly placed when a new round starts"): [`GUNS`] guns, loaded with
//! their spares, and [`BOXES`] ammo boxes, each at a spot drawn afresh
//! every round, over the wheel (2026-12-19): the field and the sunk garden,
//! the decks 3 m up (gallery, cloister, spokes, plinth) and the keep's
//! first roof. And at each perch's tip (`prize-<n>` anchors) a prize: a
//! sniper rifle or a gatling ([`PRIZES`]), out over the drop. An ammo box taken (`rack::swap`)
//! makes the held gun's spares whole ([`crate::gun::top_up`]).
//!
//! What a round strewed lies as loose item bodies, cleared with the
//! corpses at the next reset; [`strew`] then takes away every item those
//! left behind (a gun, a box or a round whose holder went) before it lays
//! the new round's.

use std::collections::{BTreeMap, BTreeSet};

use fold3::schema::Db;

use crate::bodies;
use crate::gun::{self, KIT_FIRST};
use crate::schema::{Arena, ArenaWrite, BodyId, ItemId, ItemRow, Kind, PieceRow, Place};

/// The ammo box's item name (no weapon row: the page draws its own model
/// and offers it to anyone holding a gun).
pub const AMMO_BOX: &str = "ammo-box";
/// Guns and ammo boxes strewn each round.
pub const GUNS: usize = 10;
pub const BOXES: usize = 28;
/// How far out from the middle a spot is drawn, mm (inside the gallery's
/// arcade: the Tower's wall is 76 m out).
const RADIUS_MM: i32 = 68_000;
/// The heights a spot is dropped from, mm, and the tops it may come to
/// rest on (the field and the sunk garden; the decks 3 m up; the keep's
/// first roof at 33 m): a spot resting anywhere else (a block, a low wall,
/// a step, a rail) is drawn again.
const LEVELS: [(i32, i32, i32); 3] = [(500, -3_600, 300), (3_500, 2_900, 3_300), (34_000, 32_900, 33_300)];
/// The guns laid at the perches' tips (`prize-1` ..), in turn.
pub const PRIZES: [&str; 2] = [gun::SNIPER, gun::GATLING];
/// The nearest two strewn things lie, mm.
const APART_MM: i64 = 3_000;
/// Draws for one spot before it gives up (and lies nearer another).
const TRIES: usize = 80;
/// How high over its top a thing starts, mm: it falls the rest on the pages.
const DROP_MM: i32 = 400;
/// Its turn as it starts: on its side.
const TURN: [i32; 4] = [0, 0, 7071, 7071];

fn splitmix(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// `n` spots drawn with `seed`: (x, top, z) mm, each on one of
/// [`LEVELS`]' tops and [`APART_MM`] from the others where it can be;
/// about a third up high, a third at 4 m (the walkway, the keep).
pub fn spots(n: usize, seed: u64) -> Vec<[i32; 3]> {
    let mut s = seed ^ 0x57e3_57e3;
    let mut out: Vec<[i32; 3]> = Vec::new();
    let span = 2 * i64::from(RADIUS_MM) + 1;
    for i in 0..n {
        // (the court is the most room: half go there)
        let level = match i % 12 {
            0..=5 => 0,
            6..=10 => 1,
            _ => 2,
        };
        let mut best: Option<([i32; 3], i64)> = None;
        for _ in 0..TRIES {
            let x = (splitmix(&mut s) as i64).rem_euclid(span) as i32 - RADIUS_MM;
            let z = (splitmix(&mut s) as i64).rem_euclid(span) as i32 - RADIUS_MM;
            if i64::from(x).pow(2) + i64::from(z).pow(2) > i64::from(RADIUS_MM).pow(2) {
                continue;
            }
            let (from, lo, hi) = LEVELS[level];
            let (x, y, z) = crate::place::rest_on(x, z, from);
            if !(lo..=hi).contains(&y) {
                continue;
            }
            let near = out.iter().map(|o| i64::from(o[0] - x).pow(2) + i64::from(o[2] - z).pow(2) + i64::from(o[1] - y).pow(2)).min().unwrap_or(i64::MAX);
            if best.is_none_or(|(_, d)| near > d) {
                best = Some(([x, y, z], near));
            }
            if near >= APART_MM * APART_MM {
                break;
            }
        }
        if let Some((at, _)) = best {
            out.push(at);
        }
    }
    out
}

/// The guns strewn: those in play, in an order drawn with `seed`, again
/// from the first when [`GUNS`] is more than there are.
/// The perches' tips (`prize-1` ..), where the prizes are laid.
pub fn prize_spots() -> Vec<[i32; 3]> {
    let b = crate::place::get();
    (1..).map_while(|i| b.anchor(&format!("prize-{i}"))).map(|a| [a[0], a[1], a[2]]).collect()
}

fn guns_drawn(seed: u64) -> Vec<&'static str> {
    let mut all: Vec<&'static str> = gun::GUNS.iter().map(|(w, _)| *w).filter(|w| !gun::out_of_play(w)).collect();
    let mut s = seed ^ 0x6a75_6e73;
    for i in (1..all.len()).rev() {
        all.swap(i, (splitmix(&mut s) % (i as u64 + 1)) as usize);
    }
    all.iter().cycle().take(GUNS).copied().collect()
}

/// Whether one of this round's ammo boxes still lies about (a match that
/// goes on, after a restart, has its round's).
pub fn strewn(db: &Db<Arena>) -> fold3::Result<bool> {
    db.read(|r| {
        for row in r.pieces.iter() {
            let (_, p) = row?;
            if p.kind == Kind::Item && p.item == AMMO_BOX {
                return Ok(true);
            }
        }
        Ok(false)
    })
}

/// The kit items left behind (ids [`KIT_FIRST`].. below the knives'):
/// one lying as a loose body that is gone, and a round in a gun or a
/// magazine that is gone, or itself left behind.
fn left_behind(db: &Db<Arena>) -> fold3::Result<Vec<ItemId>> {
    db.read(|r| {
        let mut rows: BTreeMap<ItemId, Place> = BTreeMap::new();
        for row in r.items.range(KIT_FIRST..crate::hurl::FIRST) {
            let (id, i) = row?;
            rows.insert(id, i.at);
        }
        let mut gone: BTreeSet<ItemId> = BTreeSet::new();
        for (id, at) in &rows {
            if let Place::Floor(body) = at
                && r.pieces.get(body)?.is_none()
            {
                gone.insert(*id);
            }
        }
        for (id, at) in &rows {
            if let Place::Quiver { bow, .. } = at
                && (bow >= &KIT_FIRST && bow < &crate::hurl::FIRST)
                && (gone.contains(bow) || !rows.contains_key(bow))
            {
                gone.insert(*id);
            }
        }
        // (a round in a magazine in a gun: once more)
        for (id, at) in &rows {
            if let Place::Quiver { bow, .. } = at
                && gone.contains(bow)
            {
                gone.insert(*id);
            }
        }
        Ok(gone.into_iter().collect())
    })
}

/// Items [`strew`] takes away in one transaction.
const GONE_PER_WRITE: usize = 2_000;

/// A new round's things laid about the yard, drawn with `seed` at `now_ms`
/// (in the yard's place: the caller holds it), after what the last round
/// left behind is taken away. Returns how many were laid.
pub fn strew(db: &Db<Arena>, seed: u64, now_ms: u64) -> fold3::Result<usize> {
    let gone = left_behind(db)?;
    for chunk in gone.chunks(GONE_PER_WRITE) {
        db.write(|tx| {
            for id in chunk {
                tx.items.remove(id)?;
                crate::items::forget(tx, *id)?;
            }
            Ok(())
        })?;
    }
    let mut at = spots(GUNS + BOXES, seed);
    let mut guns = guns_drawn(seed);
    // the prizes first, at the perches' tips
    for (i, p) in prize_spots().iter().enumerate().rev() {
        at.insert(0, *p);
        guns.insert(0, PRIZES[i % PRIZES.len()]);
    }
    db.write(|tx| {
        let last = tx.read().items.range(KIT_FIRST..crate::hurl::FIRST).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>()?.into_iter().max();
        let mut next = last.map_or(KIT_FIRST, |l| l + 1);
        let mut laid = 0;
        for (i, spot) in at.iter().enumerate() {
            let what = guns.get(i).copied().unwrap_or(AMMO_BOX);
            let body = lay(tx, what, *spot, now_ms)?;
            match gun::row(what) {
                Some(g) => {
                    let need = 1 + ItemId::from(g.mag) + ItemId::from(g.spare);
                    if next + need >= crate::hurl::FIRST {
                        break;
                    }
                    gun::make_loaded(tx, next, what, g, Place::Floor(body))?;
                    next += need;
                }
                None => {
                    if next + 1 >= crate::hurl::FIRST {
                        break;
                    }
                    tx.items.upsert(next, ItemRow { weapon: what.into(), home: -1, at: Place::Floor(body) })?;
                    next += 1;
                }
            }
            laid += 1;
        }
        Ok(laid)
    })
}

/// A loose item body for `what` starting [`DROP_MM`] over `spot`, on its
/// side, still: the pages let it fall and report its rest.
fn lay(tx: &mut ArenaWrite<'_>, what: &str, spot: [i32; 3], now_ms: u64) -> fold3::Result<BodyId> {
    let id = bodies::new_body(tx)?;
    let [qx, qy, qz, qw] = TURN;
    tx.pieces.upsert(
        id,
        PieceRow {
            kind: Kind::Item,
            origin: 0,
            born_ms: now_ms,
            item: what.into(),
            frozen: Vec::new(),
            vel: [0; 6],
            at: [spot[0], spot[1].saturating_add(DROP_MM), spot[2], qx, qy, qz, qw],
            rested: false,
        },
    )?;
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The yard's spots: as many as asked, each on a top one can stand on,
    /// and a new round's elsewhere.
    #[test]
    fn spots_lie_on_the_yards_tops_and_move_each_round() {
        let yard = crate::place::index_of(crate::dm::GUNS_PLACE).unwrap();
        let _here = crate::place::Here::set(yard);
        let a = spots(GUNS + BOXES, 1);
        assert_eq!(a.len(), GUNS + BOXES);
        assert!(a.iter().all(|p| LEVELS.iter().any(|(_, lo, hi)| (*lo..=*hi).contains(&p[1]))), "{a:?}");
        assert!(a.iter().any(|p| p[1] > 30_000), "some up on the keep: {a:?}");
        assert!(a.iter().all(|p| i64::from(p[0]).pow(2) + i64::from(p[2]).pow(2) <= i64::from(RADIUS_MM).pow(2)), "{a:?}");
        assert_eq!(prize_spots().len(), 4, "a prize at each perch's tip");
        assert_ne!(a, spots(GUNS + BOXES, 2));
        let guns = guns_drawn(3);
        assert_eq!(guns.len(), GUNS);
        assert!(guns.iter().all(|g| !gun::out_of_play(g)));
    }
}
