//! The readout and bodies, slice 5 (the TAB paper doll): armour taken off
//! and put on anywhere, and rolls moved between the belt and a hand. One
//! rule for both bodies; the player's TAB screen and the clone's mind send
//! the same lines.
//!
//! - **Taking a piece off** ([`start`], [`finish`], [`stop`] with
//!   [`STRIP`]): held for `armour.strap_ms` (× `bandage.one_hand_pm` with
//!   one working hand, as a one-handed wrap; refused with none). A pair
//!   (both gauntlets, both boots, ...) comes off together, as the stand
//!   takes a kind together. Each piece lies at the body's feet as a loose
//!   item (a `pieces` row of kind `Item`, its voxels as they were), its
//!   piece kept in `shed`.
//! - **Putting one on** ([`WEAR`]): a loose piece, the same time; refused
//!   when the body wears that piece already. It keeps its voxels (made for
//!   the body it was first made for, damage and all). (Creatures 1a: and
//!   refused when it does not fit, [`fits`]: too big hangs loose, too small
//!   is "It doesn't fit.")
//! - A blow, or a strike of its own, ends either as it ends a wrap
//!   (`bandage::interrupt`).
//! - **The belt** ([`belt`], [`unbelt`]): a roll from a hand to the belt's
//!   first free slot, or from a slot into an empty hand that grasps, at
//!   once, the hand then busy for `stow.move_ms` as after a stow.

use fold3::schema::Db;

use crate::armour::{self, NONE, PIECES, PIECE_NAMES, SUITS};
use crate::bandage::{pouches_of, SLOTS};
use crate::caps;
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, ItemId, Kind, Place, Strap, Suit};

/// What a `straps` row is doing.
pub const STRIP: u8 = 0;
pub const WEAR: u8 = 1;
/// (Creatures, slice 4, design 8.4) prying a bolted plate off another
/// body: the row's target is [`pry_target`] (the body and the piece).
pub const PRY: u8 = 2;

/// A pry's target in a `straps` row: body `body`'s piece `piece` (the
/// body in the high bits, the piece in the low four).
pub fn pry_target(body: BodyId, piece: u8) -> u32 {
    (body << 4) | u32::from(piece & 0xF)
}

/// The body and piece of a pry's target ([`pry_target`]).
pub fn pry_of(target: u32) -> (BodyId, u8) {
    (target >> 4, (target & 0xF) as u8)
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::rack::Refused(why)))
}

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<crate::rack::Refused>() {
        Some(crate::rack::Refused(why)) => why.clone(),
        None => format!("could not strap: {e}"),
    }
}

/// `body`'s working hands (left, right), refused unless it is alive,
/// conscious and has one.
fn hands(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<[bool; 2]> {
    let (_, held) = caps::read(r, body)?;
    if held & (1 << caps::ALIVE) == 0 || held & (1 << caps::CONSCIOUS) == 0 {
        return refuse(format!("body {body} cannot strap"));
    }
    let g = [held & (1 << caps::GRASP_LEFT) != 0, held & (1 << caps::GRASP_RIGHT) != 0];
    if !g[0] && !g[1] {
        return refuse("no hand will close".into());
    }
    Ok(g)
}

/// Armour, finished: each kind's strap time against `armour.strap_ms`,
/// per mille, head to feet as [`armour::KINDS`]: a helmet's buckle is
/// quick, a cuirass's straps and side laces slow (the browser's
/// `Doll.KIND_PM` the same).
pub const KIND_PM: [u64; 10] = [500, 500, 1500, 1000, 1000, 750, 500, 1250, 750, 750];

/// The strap time of piece `piece`'s kind, per mille of `armour.strap_ms`.
pub fn kind_pm(piece: u8) -> u64 {
    armour::KINDS.iter().position(|k| k.contains(&piece)).map_or(1000, |k| KIND_PM[k])
}

/// A piece's time with `hands` working hands, ms (a whole kind's at
/// `armour.strap_ms`; [`piece_ms`] by its kind).
pub fn strap_ms(r: &ArenaRead<'_>, hands: usize) -> fold3::Result<u64> {
    let ms = crate::tuning::value_in(r, "armour.strap_ms")?.max(0) as u64 / 1000;
    let one = crate::tuning::value_in(r, "bandage.one_hand_pm")?.max(0) as u64 / 1000;
    Ok(if hands >= 2 { ms } else { ms * one / 1000 })
}

/// Piece `piece`'s time with `hands` working hands, ms: [`strap_ms`] ×
/// its kind's [`KIND_PM`].
pub fn piece_ms(r: &ArenaRead<'_>, hands: usize, piece: u8) -> fold3::Result<u64> {
    Ok(strap_ms(r, hands)? * kind_pm(piece) / 1000)
}

/// The pieces of `piece`'s kind (it and its pair) that `body` wears, read
/// with this transaction's writes: (item, piece). Refused when it wears
/// none of them.
fn strippable(tx: &ArenaWrite<'_>, body: BodyId, piece: u8) -> fold3::Result<Vec<(ItemId, u8)>> {
    if usize::from(piece) >= PIECES {
        return refuse(format!("there is no piece {piece}"));
    }
    // (creatures, slice 4: an automaton's plates are bolted on)
    if crate::creature::row_in(tx, body)?.bolted {
        return refuse("Its plates are bolted on.".into());
    }
    let kind = armour::kind_of(piece);
    let worn: Vec<(ItemId, u8)> = armour::worn(tx, body)?.into_iter().filter(|(_, p)| kind.contains(p)).collect();
    if !worn.iter().any(|(_, p)| *p == piece) {
        return refuse(format!("body {body} wears no {}", PIECE_NAMES[piece as usize]));
    }
    Ok(worn)
}

/// The loose armour piece lying as item body `id`: (item, piece). Refused
/// when none lies there, or `body` wears that piece already.
fn wearable(tx: &ArenaWrite<'_>, body: BodyId, id: BodyId) -> fold3::Result<(ItemId, u8)> {
    let r = tx.read();
    if !r.pieces.get(&id)?.is_some_and(|p| p.kind == Kind::Item) {
        return refuse(format!("no armour lies as body {id}"));
    }
    let Some((item, row)) = crate::bodies::item_on_floor(tx, id)? else {
        return refuse(format!("no armour lies as body {id}"));
    };
    let Some(piece) = tx.shed.get(&item)? else {
        return refuse(format!("body {id} is not armour"));
    };
    if !SUITS[1..].contains(&row.weapon.as_str()) || usize::from(piece) >= PIECES {
        return refuse(format!("body {id} is not armour"));
    }
    if armour::worn(tx, body)?.iter().any(|(_, p)| *p == piece) {
        return refuse(format!("body {body} wears a {} already", PIECE_NAMES[piece as usize]));
    }
    if !fits(&r, body, item)? {
        return refuse(format!("the {} doesn't fit body {body}", PIECE_NAMES[piece as usize]));
    }
    Ok((item, piece))
}

/// Armour, finished: the other side of loose piece `item` (piece
/// `piece`, lying as body `id`) that goes on with it: a loose piece of the
/// same suit lying within [`PAIR_MM`] of it, the other side of its kind,
/// that `body` does not wear and that fits it; the nearest. (its body,
/// item, piece)
fn partner(tx: &ArenaWrite<'_>, body: BodyId, id: BodyId, item: ItemId, piece: u8) -> fold3::Result<Option<(BodyId, ItemId, u8)>> {
    let r = tx.read();
    let Some(other) = armour::kind_of(piece).iter().copied().find(|p| *p != piece) else {
        return Ok(None);
    };
    if armour::worn(tx, body)?.iter().any(|(_, p)| *p == other) {
        return Ok(None);
    }
    let suit = armour::suit_of(tx, item)?;
    let Some(here) = r.pieces.get(&id)? else { return Ok(None) };
    let mut best: Option<(i64, BodyId, ItemId)> = None;
    for row in r.shed.iter() {
        let (o, p) = row?;
        if p != other || armour::suit_of(tx, o)? != suit {
            continue;
        }
        let Some(crate::schema::ItemRow { at: Place::Floor(lies), .. }) = tx.items.get(&o)? else { continue };
        let Some(there) = r.pieces.get(&lies)? else { continue };
        let d2: i64 = (0..3).map(|i| (i64::from(here.at[i]) - i64::from(there.at[i])).pow(2)).sum();
        if d2 > PAIR_MM * PAIR_MM || !fits(&r, body, o)? {
            continue;
        }
        if best.is_none_or(|(b, ..)| d2 < b) {
            best = Some((d2, lies, o));
        }
    }
    Ok(best.map(|(_, lies, o)| (lies, o, other)))
}

/// How near the other side of a loose pair must lie to go on with it, mm.
pub const PAIR_MM: i64 = 1500;

/// Creatures 1a (design 4.5): whether armour item `item`, put on `body`,
/// fits: none of its voxels takes the place of one of the body's own as
/// it is now. Cloth and mail lie in place of the skin, so theirs may lie
/// on its skin and nowhere else of it; plate lies outside the skin, so
/// on nothing of it. Too big is allowed (it hangs loose); too small is
/// not: a man's cuirass on a woman puts her breast inside its plate. A
/// piece with no voxels of its own (never worn) fits. The same check for
/// every body and every piece.
pub fn fits(r: &ArenaRead<'_>, body: BodyId, item: ItemId) -> fold3::Result<bool> {
    use crate::schema::{Tissue, VoxelKey};
    let piece = crate::items::voxels_of(r, item)?;
    if piece.is_empty() {
        return Ok(true);
    }
    let og = armour::origins();
    let world = |part: usize, c: [i16; 3]| -> [i32; 3] { [0, 1, 2].map(|i| og[part][i] + i32::from(c[i])) };
    let at = |part: crate::schema::PartIx, c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    let mut own: std::collections::HashMap<[i32; 3], Tissue> = std::collections::HashMap::new();
    for row in r.voxels.range(at(0, i16::MIN)..=at(crate::schema::PartIx::MAX, i16::MAX)) {
        let (k, v) = row?;
        own.insert(world(k.part as usize, [k.x, k.y, k.z]), v.tissue);
    }
    let flush = |material: u8| matches!(crate::items::MATERIALS.get(material as usize), Some(&"mail") | Some(&"cloth"));
    for v in &piece {
        if usize::from(v.part) >= og.len() {
            continue;
        }
        if let Some(t) = own.get(&world(v.part as usize, [v.x, v.y, v.z]))
            && !(flush(v.material) && *t == Tissue::Skin)
        {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Whether `body` can do `what` at `target` now; its working hands.
fn can(tx: &ArenaWrite<'_>, body: BodyId, what: u8, target: u32) -> fold3::Result<[bool; 2]> {
    let g = hands(&tx.read(), body)?;
    match what {
        STRIP => {
            let piece = u8::try_from(target).unwrap_or(u8::MAX);
            strippable(tx, body, piece)?;
        }
        PRY => {
            let (on, piece) = pry_of(target);
            pryable(tx, body, on, piece)?;
        }
        _ => {
            wearable(tx, body, target)?;
        }
    }
    Ok(g)
}

/// (Creatures, slice 4) The plate item body `on` wears as piece `piece`
/// that `body` can pry off: refused unless `on` is another standing body
/// of a kind whose plates are bolted on (the automaton) and wears that
/// piece. Its pair is not taken with it: a plate is pried one at a time.
fn pryable(tx: &ArenaWrite<'_>, body: BodyId, on: BodyId, piece: u8) -> fold3::Result<ItemId> {
    if on == body {
        return refuse("a body cannot pry its own plates".into());
    }
    if usize::from(piece) >= PIECES {
        return refuse(format!("there is no piece {piece}"));
    }
    if !tx.read().bodies.contains(&on)? || !crate::creature::row_in(tx, on)?.bolted {
        return refuse(format!("body {on} has no plates bolted on"));
    }
    match armour::worn(tx, on)?.into_iter().find(|(_, p)| *p == piece) {
        Some((item, _)) => Ok(item),
        None => refuse(format!("body {on} wears no {}", PIECE_NAMES[piece as usize])),
    }
}

/// How long prying takes `body` with `hands` working hands, ms:
/// `auto.pry_ms`, half that with a blade or dagger in a hand to lever with
/// (an edged or pointed zone on what it holds), as a strip's time with
/// one hand.
pub fn pry_ms(r: &ArenaRead<'_>, body: BodyId, hands: usize) -> fold3::Result<u64> {
    let ms = crate::tuning::value_in(r, "auto.pry_ms")?.max(0) as u64 / 1000;
    let one = crate::tuning::value_in(r, "bandage.one_hand_pm")?.max(0) as u64 / 1000;
    let mut blade = false;
    for hand in [crate::bodies::LEFT, crate::bodies::RIGHT] {
        let Some(item) = r.holds.get(&(body, hand))? else { continue };
        let Some(row) = r.items.get(&item)? else { continue };
        if let Some(w) = r.weapons.get(&row.weapon)?
            && w.zones.iter().any(|z| z.contact == crate::schema::Contact::Edged || z.pointed)
        {
            blade = true;
        }
    }
    let ms = if blade { ms / 2 } else { ms };
    Ok(if hands >= 2 { ms } else { ms * one / 1000 })
}

/// `body` starts taking piece `target` off ([`STRIP`]) or putting on the
/// loose piece lying as body `target` ([`WEAR`]) at `now_ms`: refused when
/// it cannot.
pub fn start(db: &Db<Arena>, body: BodyId, what: u8, target: u32, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        can(tx, body, what, target)?;
        tx.straps.upsert(body, Strap { since_ms: now_ms, what, target })
    })
    .map_err(refusal)
}

/// `body` stops (the mouse let go): nothing moves.
pub fn stop(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    db.write(|tx| tx.straps.remove(&body).map(|_| ())).map_err(refusal)
}

/// `body`'s suit row as it wears now: the piece `piece` of suit `suit`
/// (NONE: taken off).
pub(crate) fn set_piece(tx: &mut ArenaWrite<'_>, body: BodyId, piece: u8, suit: u8) -> fold3::Result<()> {
    let mut pieces = tx.suits.get(&body)?.map_or([NONE; PIECES], |s| s.pieces);
    pieces[piece as usize] = suit;
    if pieces.iter().all(|&s| s == NONE) {
        if tx.suits.get(&body)?.is_some() {
            tx.suits.remove(&body)?;
        }
        Ok(())
    } else {
        tx.suits.upsert(body, Suit { pieces })
    }
}

/// `body` finishes what it started (`what` at `target`) at `now_ms`:
/// refused unless it started that, the time has passed on the server's
/// clock, nothing ended it and it still can. A strip lays the piece (and
/// its pair) at its feet; a wear puts the loose piece on.
pub fn finish(db: &Db<Arena>, body: BodyId, what: u8, target: u32, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some(s) = tx.straps.get(&body)? else {
            return refuse("nothing was being strapped (or a blow ended it)".into());
        };
        if s.what != what || s.target != target {
            return refuse("that is not what was being strapped".into());
        }
        let g = can(tx, body, what, target)?;
        let n = g.iter().filter(|h| **h).count();
        let need = match what {
            PRY => pry_ms(&tx.read(), body, n)?,
            STRIP => piece_ms(&tx.read(), n, target as u8)?,
            _ => piece_ms(&tx.read(), n, wearable(tx, body, target)?.1)?,
        };
        if now_ms.saturating_sub(s.since_ms) < need {
            return refuse(format!("it takes {need} ms"));
        }
        tx.straps.remove(&body)?;
        if what == STRIP {
            for (item, piece) in strippable(tx, body, target as u8)? {
                crate::bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?;
                tx.shed.upsert(item, piece)?;
                set_piece(tx, body, piece, NONE)?;
            }
            Ok(())
        } else if what == PRY {
            // (creatures, slice 4) the plate comes away and lies at the
            // feet of the body it was bolted to
            let (on, piece) = pry_of(target);
            let item = pryable(tx, body, on, piece)?;
            crate::bodies::put_on_floor(tx, item, on, now_ms, [0; 6])?;
            tx.shed.upsert(item, piece)?;
            set_piece(tx, on, piece, NONE)
        } else {
            let (item, piece) = wearable(tx, body, target)?;
            let suit = armour::suit_of(tx, item)?;
            // (armour, finished: its other side, lying near it, goes on with it)
            let pair = partner(tx, body, target, item, piece)?;
            crate::bodies::remove_loose(tx, target)?;
            crate::bodies::move_item(tx, item, Place::Armour { body, piece })?;
            tx.shed.remove(&item)?;
            set_piece(tx, body, piece, suit)?;
            if let Some((id, other, p)) = pair {
                crate::bodies::remove_loose(tx, id)?;
                crate::bodies::move_item(tx, other, Place::Armour { body, piece: p })?;
                tx.shed.remove(&other)?;
                set_piece(tx, body, p, suit)?;
            }
            Ok(())
        }
    })
    .map_err(refusal)
}

/// `body` puts the roll (inventory, slice 1: or the small thing) its hand
/// `hand` holds on its belt, at the first free slot; the hand is busy for `stow.move_ms`.
pub fn belt(db: &Db<Arena>, body: BodyId, hand: u8, now_ms: u64) -> Result<(), String> {
    if hand > 1 {
        return Err(format!("there is no hand {hand}"));
    }
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let Some(item) = tx.holds.get(&(body, hand))? else {
            return refuse(format!("hand {hand} holds nothing"));
        };
        // (inventory, slice 1: a roll or any small thing, a pouch's)
        let Some(row) = tx.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if !crate::gear::fits_pouch(&r, &row.weapon)? || matches!(row.at, Place::Worn { .. }) {
            return refuse(format!("the {} does not fit in a pouch", row.weapon));
        }
        if tx.holds.get(&(body, 1 - hand))? == Some(item) {
            return refuse(format!("the {} is held in both hands", row.weapon));
        }
        let used: Vec<u8> = pouches_of(&r, body)?.into_iter().map(|(s, _)| s).collect();
        // (loot: a roll to the belt, then the back's loops)
        let free = if row.weapon == crate::bandage::ROLL { crate::bandage::roll_slots().find(|s| !used.contains(s)) } else { (0..SLOTS).find(|s| !used.contains(s)) };
        let Some(slot) = free else {
            return refuse("the belt is full".into());
        };
        crate::rack::still_moving(&r, body, now_ms)?;
        crate::bodies::move_item(tx, item, Place::Belt { body, slot })?;
        crate::rack::start_move(tx, body, hand, now_ms)
    })
    .map_err(refusal)
}

/// `body` takes the roll at its belt's slot `slot` into its empty hand
/// `hand`, which grasps; the hand is busy for `stow.move_ms`.
pub fn unbelt(db: &Db<Arena>, body: BodyId, slot: u8, hand: u8, now_ms: u64) -> Result<(), String> {
    if hand > 1 {
        return Err(format!("there is no hand {hand}"));
    }
    db.write(|tx| {
        let r = tx.read();
        crate::rack::awake(&r, body)?;
        let g = hands(&r, body)?;
        if !g[hand as usize] {
            return refuse(format!("hand {hand} will not close"));
        }
        if tx.holds.get(&(body, hand))?.is_some() {
            return refuse(format!("hand {hand} is full"));
        }
        let Some(&(_, roll)) = pouches_of(&r, body)?.iter().find(|(s, _)| *s == slot) else {
            return refuse(format!("no roll at slot {slot}"));
        };
        crate::rack::still_moving(&r, body, now_ms)?;
        crate::bodies::move_item(tx, roll, Place::Held { body, hand })?;
        crate::rack::start_move(tx, body, hand, now_ms)
    })
    .map_err(refusal)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::armour::{BOOT_LEFT, BOOT_RIGHT, CUIRASS, HEAVY_PLATE, HELMET, LIGHT_PLATE};
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::memory;

    fn spawned() -> Db<Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn worn(db: &Db<Arena>, body: BodyId) -> Vec<u8> {
        let mut v: Vec<u8> = db.read(|r| -> fold3::Result<_> {
            let mut out = Vec::new();
            for row in r.items.iter() {
                let (_, i) = row?;
                if let Place::Armour { body: b, piece } = i.at
                    && b == body
                {
                    out.push(piece);
                }
            }
            Ok(out)
        })
        .unwrap();
        v.sort_unstable();
        v
    }

    /// The loose armour lying about: (item body, item, piece).
    fn loose(db: &Db<Arena>) -> Vec<(BodyId, ItemId, u8)> {
        db.read(|r| -> fold3::Result<_> {
            let mut out = Vec::new();
            for row in r.items.iter() {
                let (item, i) = row?;
                if let Place::Floor(id) = i.at
                    && let Some(p) = r.shed.get(&item)?
                {
                    out.push((id, item, p));
                }
            }
            Ok(out)
        })
        .unwrap()
    }

    #[test]
    fn a_piece_comes_off_in_its_time_and_lies_at_the_feet() {
        let db = spawned();
        armour::choose(&db, CLONE, HEAVY_PLATE).unwrap();
        let before = worn(&db, CLONE).len();
        assert!(finish(&db, CLONE, STRIP, u32::from(CUIRASS), 5000).is_err(), "never started");
        start(&db, CLONE, STRIP, u32::from(CUIRASS), 10_000).unwrap();
        assert!(finish(&db, CLONE, STRIP, u32::from(CUIRASS), 11_000).unwrap_err().contains("takes"));
        assert!(finish(&db, CLONE, STRIP, u32::from(HELMET), 12_500).unwrap_err().contains("not what"));
        // (armour, finished: a cuirass takes 1.5 × armour.strap_ms)
        assert!(finish(&db, CLONE, STRIP, u32::from(CUIRASS), 12_000).unwrap_err().contains("takes"));
        finish(&db, CLONE, STRIP, u32::from(CUIRASS), 13_000).unwrap();
        assert_eq!(worn(&db, CLONE).len(), before - 1);
        assert!(!worn(&db, CLONE).contains(&CUIRASS));
        let l = loose(&db);
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].2, CUIRASS);
        // its voxels kept, and the suit row follows
        assert!(!db.read(|r| crate::items::voxels_of(r, l[0].1)).unwrap().is_empty());
        let s = db.read(|r| r.suits.get(&CLONE)).unwrap().unwrap();
        assert_eq!(s.pieces[CUIRASS as usize], NONE);
        crate::bodies::each_item_in_one_place(&db);
    }

    #[test]
    fn a_pair_comes_off_together_and_either_body_puts_a_piece_on() {
        let db = spawned();
        armour::choose(&db, PLAYER, LIGHT_PLATE).unwrap();
        start(&db, PLAYER, STRIP, u32::from(BOOT_LEFT), 0).unwrap();
        finish(&db, PLAYER, STRIP, u32::from(BOOT_LEFT), 2000).unwrap();
        let w = worn(&db, PLAYER);
        assert!(!w.contains(&BOOT_LEFT) && !w.contains(&BOOT_RIGHT));
        let l = loose(&db);
        assert_eq!(l.len(), 2);
        // the clone wears them (it wears nothing there): one drag puts on
        // the pair lying together (armour, finished)
        let (id, item, piece) = l[0];
        start(&db, CLONE, WEAR, id, 3000).unwrap();
        finish(&db, CLONE, WEAR, id, 5000).unwrap();
        assert_eq!(worn(&db, CLONE), vec![BOOT_LEFT, BOOT_RIGHT]);
        assert!(db.read(|r| r.shed.get(&item)).unwrap().is_none());
        assert!(db.read(|r| r.pieces.get(&id)).unwrap().is_none(), "its loose body goes");
        assert!(loose(&db).is_empty(), "both went on");
        let s = db.read(|r| r.suits.get(&CLONE)).unwrap().unwrap();
        assert_eq!(s.pieces[piece as usize], LIGHT_PLATE);
        // the clone takes one off again; the player puts it on alone
        start(&db, CLONE, STRIP, u32::from(BOOT_LEFT), 6000).unwrap();
        finish(&db, CLONE, STRIP, u32::from(BOOT_LEFT), 8000).unwrap();
        let (id2, _, p2) = loose(&db)[0];
        start(&db, PLAYER, WEAR, id2, 9000).unwrap();
        finish(&db, PLAYER, WEAR, id2, 11000).unwrap();
        assert!(worn(&db, PLAYER).contains(&p2));
        crate::bodies::each_item_in_one_place(&db);
    }

    /// Creatures 1a: a woman's own cuirass goes back on; a man's does not
    /// fit her (her breast inside its plate), nor his cloth jack (her
    /// breast and hips inside it); hers hangs loose on him.
    #[test]
    fn a_piece_too_small_does_not_fit() {
        let db = spawned();
        crate::build::choose(&db, "default", crate::sculpt::FEMALE).unwrap();
        armour::choose(&db, PLAYER, LIGHT_PLATE).unwrap();
        armour::choose(&db, CLONE, LIGHT_PLATE).unwrap();
        let strip = |body, at| {
            start(&db, body, STRIP, u32::from(CUIRASS), at).unwrap();
            finish(&db, body, STRIP, u32::from(CUIRASS), at + 3000).unwrap();
            let l = loose(&db);
            l.iter().find(|(id, ..)| db.read(|r| r.pieces.get(id)).unwrap().is_some_and(|p| p.origin == body)).map(|(id, ..)| *id)
        };
        let hers = strip(PLAYER, 0);
        let his = strip(CLONE, 0);
        let (Some(hers), Some(his)) = (hers, his) else {
            // (the loose piece's origin is the body it was shed by)
            panic!("{:?}", loose(&db));
        };
        let refused = start(&db, PLAYER, WEAR, his, 3000).unwrap_err();
        assert!(refused.contains("doesn't fit"), "{refused}");
        start(&db, PLAYER, WEAR, hers, 3000).unwrap();
        finish(&db, PLAYER, WEAR, hers, 6000).unwrap();
        assert!(worn(&db, PLAYER).contains(&CUIRASS));
        // and a man's own goes back on him
        start(&db, CLONE, WEAR, his, 6000).unwrap();
        finish(&db, CLONE, WEAR, his, 9000).unwrap();
        assert!(worn(&db, CLONE).contains(&CUIRASS));
        // cloth: a man's jack does not fit her either
        armour::choose(&db, PLAYER, crate::armour::CLOTH).unwrap();
        armour::choose(&db, CLONE, crate::armour::CLOTH).unwrap();
        let hers = strip(PLAYER, 10_000).unwrap();
        let his = strip(CLONE, 10_000).unwrap();
        assert!(start(&db, PLAYER, WEAR, his, 13_000).unwrap_err().contains("doesn't fit"));
        start(&db, PLAYER, WEAR, hers, 13_000).unwrap();
        finish(&db, PLAYER, WEAR, hers, 16_000).unwrap();
        crate::bodies::each_item_in_one_place(&db);
    }

    #[test]
    fn one_hand_is_slower_none_is_refused_and_a_blow_ends_it() {
        let db = spawned();
        armour::choose(&db, PLAYER, HEAVY_PLATE).unwrap();
        let ms = |hands| db.read(|r| strap_ms(r, hands)).unwrap();
        assert_eq!((ms(2), ms(1)), (2000, 3200));
        start(&db, PLAYER, STRIP, u32::from(HELMET), 0).unwrap();
        db.write(|tx| crate::bandage::interrupt(tx, PLAYER)).unwrap();
        assert!(finish(&db, PLAYER, STRIP, u32::from(HELMET), 5000).is_err());
        start(&db, PLAYER, STRIP, u32::from(HELMET), 5000).unwrap();
        stop(&db, PLAYER).unwrap();
        assert!(finish(&db, PLAYER, STRIP, u32::from(HELMET), 9000).is_err());
        assert!(worn(&db, PLAYER).contains(&HELMET));
        // nothing worn there
        armour::choose(&db, CLONE, NONE).unwrap();
        assert!(start(&db, CLONE, STRIP, u32::from(HELMET), 0).unwrap_err().contains("wears no"));
        assert!(start(&db, CLONE, STRIP, 99, 0).is_err());
    }

    #[test]
    fn a_roll_goes_from_the_belt_to_a_hand_and_back() {
        let db = spawned();
        let on_belt = |db: &Db<Arena>| db.read(|r| crate::bandage::belt_of(r, PLAYER)).unwrap();
        let had = on_belt(&db).len();
        // the player's right hand holds its sword: the left is free
        let left_free = db.read(|r| r.holds.get(&(PLAYER, 0))).unwrap().is_none();
        let hand = if left_free { 0 } else { 1 };
        if !left_free {
            crate::rack::put(&db, PLAYER, 1, crate::rack::PutTo::Feet, 0).unwrap();
        }
        let roll = on_belt(&db)[0].1;
        unbelt(&db, PLAYER, 0, hand, 10_000).unwrap();
        assert_eq!(db.read(|r| r.holds.get(&(PLAYER, hand))).unwrap(), Some(roll));
        assert_eq!(on_belt(&db).len(), had - 1);
        assert!(on_belt(&db).iter().all(|(s, _)| *s != 0));
        assert!(belt_(&db, hand, 10_100).unwrap_err().contains("still"), "busy for the move");
        belt_(&db, hand, 11_000).unwrap();
        assert_eq!(on_belt(&db).len(), had);
        assert!(db.read(|r| r.holds.get(&(PLAYER, hand))).unwrap().is_none());
        assert!(unbelt(&db, PLAYER, 4, hand, 12_000).unwrap_err().contains("no roll"));
        crate::bodies::each_item_in_one_place(&db);
    }

    /// The clone in heavy plate sinks; shedding its heaviest pieces one
    /// kind at a time, it floats again before it is bare (hazards: it can
    /// come up out of the cistern). Prints each kind's share for the duel
    /// simulator's stand-in.
    #[test]
    fn shedding_plate_heaviest_first_floats_the_clone() {
        for suit in [LIGHT_PLATE, HEAVY_PLATE] {
            shed_until_afloat(suit);
        }
    }

    fn shed_until_afloat(suit: u8) {
        let db = spawned();
        armour::choose(&db, CLONE, suit).unwrap();
        // (its hands empty, as the hazard layer has it put down first)
        for hand in [1, 0] {
            let _ = crate::rack::put(&db, CLONE, hand, crate::rack::PutTo::Feet, 0);
        }
        let density = |db: &Db<Arena>| db.read(|r| crate::water::density(r, CLONE)).unwrap().unwrap();
        let mut d = density(&db);
        println!("{}, hands empty: {d} kg/m³", SUITS[suit as usize]);
        assert!(d >= 1000, "{d}");
        let mut t = 10_000;
        let mut shed = 0;
        while d >= 1000 {
            // the heaviest kind it still wears, by its voxels
            let heaviest = db
                .read(|r| -> fold3::Result<Option<(usize, u8)>> {
                    let mut best: Option<(usize, u8)> = None;
                    for row in r.items.iter() {
                        let (id, i) = row?;
                        if let Place::Armour { body, piece } = i.at
                            && body == CLONE
                        {
                            let n: usize = armour::kind_of(piece)
                                .iter()
                                .map(|_| crate::items::voxels_of(r, id).map(|v| v.len()).unwrap_or(0))
                                .sum();
                            if best.is_none_or(|(m, _)| n > m) {
                                best = Some((n, piece));
                            }
                        }
                    }
                    Ok(best)
                })
                .unwrap();
            let Some((_, piece)) = heaviest else { break };
            start(&db, CLONE, STRIP, u32::from(piece), t).unwrap();
            t += 3000;
            finish(&db, CLONE, STRIP, u32::from(piece), t).unwrap();
            shed += 1;
            let was = d;
            d = density(&db);
            println!("off {}: {d} kg/m³ ({} less)", PIECE_NAMES[piece as usize], was - d);
        }
        assert!(d < 1000, "it floats once shed: {d}");
        assert!(!worn(&db, CLONE).is_empty(), "before it is bare ({shed} kinds off)");
    }

    fn belt_(db: &Db<Arena>, hand: u8, now: u64) -> Result<(), String> {
        belt(db, PLAYER, hand, now)
    }

    /// Creatures, slice 4 (design 8.4): an automaton's plates are bolted
    /// on: it cannot take them off, nor can a body strip them as its own;
    /// another body pries one off in `auto.pry_ms` (half that with a blade
    /// in hand), one piece at a time, and it lies at the automaton's feet.
    #[test]
    fn a_bolted_plate_is_pried_off_by_another_body_in_its_time() {
        let db = spawned();
        crate::creature::set_kind(&db, CLONE, crate::creature::AUTOMATON).unwrap();
        let all = worn(&db, CLONE);
        assert_eq!(all.len(), PIECES);
        assert!(start(&db, CLONE, STRIP, u32::from(CUIRASS), 0).unwrap_err().contains("bolted"));
        let t = pry_target(CLONE, CUIRASS);
        assert_eq!(pry_of(t), (CLONE, CUIRASS));
        assert!(start(&db, CLONE, PRY, pry_target(CLONE, CUIRASS), 0).is_err(), "not its own");
        assert!(start(&db, CLONE, PRY, pry_target(PLAYER, CUIRASS), 0).is_err(), "the player is not bolted");
        // its time: with a blade in hand half `auto.pry_ms`, bare-handed all of it
        let bladed = db.read(|r| pry_ms(r, PLAYER, 2)).unwrap();
        assert_eq!(bladed, 1500, "the player holds its sword");
        let held = db
            .write(|tx| {
                let mut held = Vec::new();
                for hand in [crate::bodies::LEFT, crate::bodies::RIGHT] {
                    if let Some(item) = tx.holds.get(&(PLAYER, hand))? {
                        tx.holds.remove(&(PLAYER, hand))?;
                        held.push((hand, item));
                    }
                }
                Ok::<_, fold3::Error>(held)
            })
            .unwrap();
        assert_eq!(db.read(|r| pry_ms(r, PLAYER, 2)).unwrap(), 3000, "bare-handed");
        db.write(|tx| {
            for (hand, item) in &held {
                tx.holds.upsert((PLAYER, *hand), *item)?;
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        start(&db, PLAYER, PRY, t, 10_000).unwrap();
        assert!(finish(&db, PLAYER, PRY, t, 11_000).unwrap_err().contains("takes"));
        finish(&db, PLAYER, PRY, t, 11_500).unwrap();
        let w = worn(&db, CLONE);
        assert_eq!(w.len(), PIECES - 1);
        assert!(!w.contains(&CUIRASS));
        let l = loose(&db);
        assert_eq!(l.len(), 1, "one piece, not its pair");
        assert_eq!(l[0].2, CUIRASS);
        assert_eq!(db.read(|r| r.suits.get(&CLONE)).unwrap().unwrap().pieces[CUIRASS as usize], NONE);
        // gone: nothing to pry there now
        assert!(start(&db, PLAYER, PRY, t, 14_000).unwrap_err().contains("wears no"));
        crate::bodies::each_item_in_one_place(&db);
    }
}
