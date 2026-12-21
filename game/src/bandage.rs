//! Bandages (blood, slice 2): the belt and its rolls, wrapping a wound, the
//! bands, clotting and blood returning.
//!
//! - Rolls are items of weapon id [`ROLL`] (no `weapons` row: the swap and
//!   the rack refuse them) at `Place::Belt { body, slot }`, [`START`] of them
//!   at every spawn ([`stock`]), up to [`SLOTS`]. The belt's slots sit clear
//!   of the sheaths (a hip item at the left hip, a long item or shield on
//!   the back): right hip, front right, front left, small of the back, back
//!   right ([`SLOT_MM`]). A roll on the floor is picked up to the first free
//!   slot ([`pick`]).
//! - A wrap (hold O): [`start`] stamps it, [`finish`] completes it once
//!   `bandage.wrap_ms` has passed (× `bandage.one_hand_pm` with one working
//!   hand) and nothing interrupted it: one roll tied on the worst wound the
//!   body can reach. A wound needs [`need`] rolls (1 muscle, 2 a limb's
//!   artery or a stump, 3 the neck's artery); each takes a step of its
//!   drain away ([`open_drain`]). The heart cannot be wrapped.
//! - Clotting ([`clot`]): a muscle wound's drain closes by itself at
//!   `bleed.clot_ul_s2` × the body's clotting figure a second; arteries, the
//!   heart, the neck and stumps never clot.
//! - Once nothing drains, blood returns over `bleed.refill_ms` for a whole
//!   body (`blood::settle`).

use fold3::schema::Db;

use crate::anatomy::{
    LEFT_FINGERS, LEFT_HAND, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, NECK, RIGHT_FINGERS, RIGHT_HAND,
    UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, BodyId, ItemId, ItemRow, Kind, PartIx, Place, Profile, Wound,
};

/// A bandage roll's weapon id.
pub const ROLL: &str = "roll";
/// Belt slots.
pub const SLOTS: u8 = 5;
/// Rolls at every spawn.
pub const START: u8 = 3;
/// Each slot's place in the hips' frame (mm, +x the body's left, +z
/// forward): right hip, front right, front left, small of the back, back
/// right; the browser draws the rolls there (`belt.js`) and a blow near one
/// hits it.
pub const SLOT_MM: [[i32; 3]; SLOTS as usize] =
    [[-160, 20, 0], [-90, 20, 105], [90, 20, 105], [0, 30, -115], [-110, 20, -95]];

/// (Loot: Ed 2026-12-21, healing items "actually occupy physical space on
/// the player") Rolls picked up past the belt's five go in a band of loops
/// round the waist, above the belt: slots [`MORE_FIRST`].. ([`MORE`] of them),
/// at [`MORE_MM`] in the torso's frame. Each is worn as the belt's are:
/// drawn, wrapped from, and knocked off or ruined by a blow near it.
pub const MORE_FIRST: u8 = 48;
pub const MORE: u8 = 11;
/// The most rolls a body wears.
pub const MOST: u8 = SLOTS + MORE;
/// Each waist loop's place in the torso's frame (mm, +x the body's left,
/// +z forward): round from the front left, where it meets the skin.
#[rustfmt::skip]
pub const MORE_MM: [[i32; 3]; MORE as usize] = [
    [35, 40, 110], [94, 40, 90], [124, 40, 50], [114, 40, -50], [68, 40, -70], [0, 40, -90],
    [-68, 40, -70], [-114, 40, -50], [-124, 40, 50], [-94, 40, 90], [-35, 40, 110],
];

/// Whether belt slot `slot` is one a roll may be worn at.
pub fn is_roll_slot(slot: u8) -> bool {
    slot < SLOTS || (MORE_FIRST..MORE_FIRST + MORE).contains(&slot)
}

/// Every slot a roll may be worn at, the belt's first.
pub fn roll_slots() -> impl Iterator<Item = u8> {
    (0..SLOTS).chain(MORE_FIRST..MORE_FIRST + MORE)
}

/// Roll slot `slot`'s part and place in its frame (mm), or none.
pub fn slot_at(slot: u8) -> Option<(PartIx, [i32; 3])> {
    if slot < SLOTS {
        Some((crate::anatomy::HIPS, SLOT_MM[usize::from(slot)]))
    } else if (MORE_FIRST..MORE_FIRST + MORE).contains(&slot) {
        Some((crate::anatomy::TORSO, MORE_MM[usize::from(slot - MORE_FIRST)]))
    } else {
        None
    }
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::rack::Refused(why)))
}

/// `body`'s belt as committed in `r`: (slot, roll item) in slot order.
/// (Inventory, slice 1: the rolls only; [`pouches_of`] for every thing on
/// the belt.)
pub fn belt_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId)>> {
    Ok(belt_items(r, body)?.into_iter().filter(|(_, _, w)| w == ROLL).map(|(s, i, _)| (s, i)).collect())
}

/// Inventory, slice 1: every thing in `body`'s belt pouches, rolls and
/// small things alike: (slot, item) in slot order.
pub fn pouches_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId)>> {
    Ok(belt_items(r, body)?.into_iter().map(|(s, i, _)| (s, i)).collect())
}

fn belt_items(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId, String)>> {
    let mut out = Vec::new();
    // (performance pass, slice 4: the items on it, not every item)
    for (id, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        if let Place::Belt { body: b, slot } = item.at
            && b == body
        {
            out.push((slot, id, item.weapon));
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// The next item id for a roll: the first past the seed's items and
/// `taken` that no item has, as this transaction leaves the items (so a
/// reset, which removed every other item, hands out the same ids as a
/// fresh spawn).
fn next_item(tx: &ArenaWrite<'_>, taken: &[ItemId]) -> fold3::Result<ItemId> {
    let mut id = crate::bodies::SPAWN_ITEMS.iter().map(|(id, ..)| *id).max().unwrap_or(0) + 1;
    while taken.contains(&id) || tx.items.get(&id)?.is_some() {
        id += 1;
    }
    Ok(id)
}

/// `body`'s belt holds rolls in slots 0..`n` and none past them: a roll it
/// has stays, one missing is made; at every spawn ([`START`]) and the `
/// menu's roll count. Call it after the transaction's other item writes for
/// the body.
pub fn stock(tx: &mut ArenaWrite<'_>, body: BodyId, n: u8) -> fold3::Result<()> {
    let r = tx.read();
    // (the rolls still on this belt as this transaction left them: a dead
    // body's rolls may have just been dropped, a reset's kept)
    let mut have = Vec::new();
    for (slot, id) in belt_of(&r, body)? {
        if tx.items.get(&id)?.is_some_and(|i| i.at == (Place::Belt { body, slot })) {
            have.push((slot, id));
        }
    }
    // (a belt already as wanted writes nothing)
    for &(slot, id) in &have {
        if slot >= n {
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    let mut made = Vec::new();
    for slot in 0..n.min(SLOTS) {
        if have.iter().any(|(s, _)| *s == slot) {
            continue;
        }
        let id = next_item(tx, &made)?;
        tx.items.upsert(
            id,
            ItemRow {
                weapon: ROLL.into(),
                home: -1,
                at: Place::Belt { body, slot },
            },
        )?;
        made.push(id);
    }
    Ok(())
}

/// `body`'s belt as a fresh arena has it (at the first spawn and at `R`):
/// [`START`] rolls with fixed ids past the seed's items (5 a body), any
/// other roll on its belt gone; a belt already so writes nothing.
pub fn stock_fresh(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let base = crate::bodies::SPAWN_ITEMS.iter().map(|(id, ..)| *id).max().unwrap_or(0) + 1;
    let first = base + ItemId::from(SLOTS) * ItemId::from(body.saturating_sub(1).min(1));
    // (creatures, slice 2: none for a kind that takes no bandage, the
    // undead, which keeps its kind through `R`)
    let n = if crate::creature::row_in(tx, body)?.clots { START } else { 0 };
    let r = tx.read();
    for (_, id) in belt_of(&r, body)? {
        if !(first..first + ItemId::from(n)).contains(&id) && tx.items.get(&id)?.is_some() {
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    for slot in 0..n {
        let row = ItemRow {
            weapon: ROLL.into(),
            home: -1,
            at: Place::Belt { body, slot },
        };
        let id = first + ItemId::from(slot);
        if tx.items.get(&id)?.as_ref() != Some(&row) {
            tx.items.upsert(id, row)?;
        }
    }
    Ok(())
}

/// A test aid (the ` menu): `body`'s belt holds `n` rolls.
pub fn set_rolls(db: &Db<Arena>, body: BodyId, n: u8) -> Result<(), String> {
    if n > SLOTS {
        return Err(format!("a belt holds at most {SLOTS} rolls"));
    }
    db.write(|tx| stock(tx, body, n)).map_err(|e| format!("could not stock the belt: {e}"))
}

/// `body` (alive, conscious, a hand that grasps) picks up the roll lying
/// as item body `id`, to its first free slot.
pub fn pick(db: &Db<Arena>, body: BodyId, id: BodyId) -> Result<(), String> {
    db.write(|tx| {
        let r = tx.read();
        let (_, held) = crate::caps::read(&r, body)?;
        if held & (1 << crate::caps::CONSCIOUS) == 0 || held & (1 << crate::caps::ALIVE) == 0 {
            return refuse(format!("body {body} cannot pick anything up"));
        }
        if held & (1 << crate::caps::GRASP_LEFT | 1 << crate::caps::GRASP_RIGHT) == 0 {
            return refuse(format!("body {body} has no hand to pick up with"));
        }
        match r.pieces.get(&id)? {
            Some(p) if p.kind == Kind::Item && p.item == ROLL => {}
            _ => return refuse(format!("no roll lies as body {id}")),
        }
        let Some((item, _)) = crate::bodies::item_on_floor(tx, id)? else {
            return refuse(format!("no roll lies as body {id}"));
        };
        let used: Vec<u8> = pouches_of(&r, body)?.into_iter().map(|(s, _)| s).collect();
        let Some(slot) = roll_slots().find(|s| !used.contains(s)) else {
            return refuse("the belt is full".into());
        };
        crate::bodies::move_item(tx, item, Place::Belt { body, slot })?;
        // (the item's loose body goes, as a swap's take from the floor)
        crate::bodies::remove_loose(tx, id)
    })
    .map_err(|e| match e.rejected::<crate::rack::Refused>() {
        Some(crate::rack::Refused(why)) => why.clone(),
        None => format!("could not pick up: {e}"),
    })
}

/// How many rolls wound `w` takes to close: 0 for the heart (it cannot be
/// wrapped), 3 for the neck's artery, 2 for a limb's artery or a stump, 1
/// for anything else (muscle).
pub fn need(w: &Wound) -> u8 {
    if w.core {
        0
    } else if w.part == NECK && w.artery {
        3
    } else if w.artery || (w.severed && crate::blood::is_limb(w.part)) || w.spilled {
        // (slice 4: spilled intestines take a roll more)
        2
    } else {
        1
    }
}

/// What wound `w` drains now, µl/s: its drain less a step for each roll
/// tied on it (0 once it has all it needs).
pub fn open_drain(w: &Wound) -> u64 {
    open_drain_as(w, false)
}

/// [`open_drain`], `plugged` by an arrow lodged in it (the bow, slice 3):
/// a step lower, as one roll more would make it.
pub fn open_drain_as(w: &Wound, plugged: bool) -> u64 {
    let need = u64::from(need(w));
    if need == 0 {
        return u64::from(w.drain);
    }
    let left = need.saturating_sub(u64::from(w.rolls) + u64::from(plugged));
    u64::from(w.drain) * left / need
}

/// Does wound `w` clot by itself: muscle, not an artery, the heart, the
/// neck or a stump.
pub fn clots(w: &Wound) -> bool {
    !w.artery && !w.core && !w.severed && w.part != NECK
}

/// `body`'s clotting figure, per mille (1000 with no profile).
pub fn clotting(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<u16> {
    Ok(r.profiles.get(&body)?.unwrap_or_default().clotting)
}

/// Wound `w` clotting for `dt_ms` at `rate` µl/s per second: its drain
/// after, and the blood it let out over that time (µl, its open drain's
/// share).
pub fn clot(w: &Wound, dt_ms: u64, rate: u64) -> (u32, u64) {
    clot_as(w, dt_ms, rate, false)
}

/// [`clot`] for a wound `plugged` by an arrow (the bow, slice 3): it lets
/// out its plugged open drain's share.
pub fn clot_as(w: &Wound, dt_ms: u64, rate: u64, plugged: bool) -> (u32, u64) {
    let d = u64::from(w.drain);
    let open = open_drain_as(w, plugged);
    if !clots(w) || rate == 0 || d == 0 {
        return (w.drain, open * dt_ms / 1000);
    }
    // the drain falls linearly at `rate` a second, to 0
    let fall = rate * dt_ms / 1000;
    let (after, base_lost) = if fall <= d {
        (d - fall, (d + (d - fall)) * dt_ms / 2000)
    } else {
        (0, d * d / (2 * rate))
    };
    (after as u32, base_lost * open / d)
}

/// The arm a part belongs to: 0 the left, 1 the right, `None` off the arms.
pub fn arm_of(part: PartIx) -> Option<u8> {
    match part {
        UPPER_LEFT_ARM | LOWER_LEFT_ARM | LEFT_HAND | LEFT_FINGERS => Some(0),
        UPPER_RIGHT_ARM | LOWER_RIGHT_ARM | RIGHT_HAND | RIGHT_FINGERS => Some(1),
        _ => None,
    }
}

/// The wound `body` can wrap next, of `wounds` (seq, wound): the largest
/// open drain among those that still need a roll, not the heart, reached by
/// a working hand (`grasps`: left, right) that is not on the wound's own
/// arm; and how many hands work.
pub fn reachable<'a>(wounds: impl IntoIterator<Item = (u32, &'a Wound)>, grasps: [bool; 2]) -> Option<u32> {
    reachable_unplugged(wounds, grasps, &std::collections::BTreeSet::new())
}

/// [`reachable`] of the wounds no arrow plugs (the bow, slice 3: a wound
/// with an arrow in it cannot be wrapped); `plugged` their seqs.
pub fn reachable_unplugged<'a>(
    wounds: impl IntoIterator<Item = (u32, &'a Wound)>,
    grasps: [bool; 2],
    plugged: &std::collections::BTreeSet<u32>,
) -> Option<u32> {
    wounds
        .into_iter()
        .filter(|(seq, _)| !plugged.contains(seq))
        .filter(|(_, w)| need(w) > w.rolls && open_drain(w) > 0)
        .filter(|(_, w)| reaches(w.part, grasps))
        .max_by_key(|(seq, w)| (open_drain(w), w.size, *seq))
        .map(|(seq, _)| seq)
}

/// Does a working hand (`grasps`: left, right) reach `part`: any hand
/// but one on the part's own arm.
pub fn reaches(part: PartIx, grasps: [bool; 2]) -> bool {
    match arm_of(part) {
        Some(arm) => grasps[1 - arm as usize],
        None => grasps[0] || grasps[1],
    }
}

/// Can `body` wrap now: alive, conscious, a roll on its belt and a wound
/// it can reach. Its wound's seq and its working hands.
///
/// Of wound `pick` when one is named (bodies, slice 5: the
/// TAB screen's choice), by the same checks as the server's own pick: it
/// is open, needs a roll, is not the heart, no arrow plugs it, and a
/// working hand not on its own arm reaches it.
fn can_wrap_at(tx: &ArenaWrite<'_>, body: BodyId, pick: Option<u32>) -> fold3::Result<(u32, [bool; 2], ItemId)> {
    let r = tx.read();
    let (_, held) = crate::caps::read(&r, body)?;
    if held & (1 << crate::caps::ALIVE) == 0 || held & (1 << crate::caps::CONSCIOUS) == 0 {
        return refuse(format!("body {body} cannot wrap"));
    }
    // (creatures, slice 2: a kind whose wounds do not clot takes no
    // bandage, the undead)
    if !crate::creature::row_of(&r, body)?.clots {
        return refuse(format!("body {body} takes no bandage"));
    }
    let grasps = [
        held & (1 << crate::caps::GRASP_LEFT) != 0,
        held & (1 << crate::caps::GRASP_RIGHT) != 0,
    ];
    let Some(&(_, roll)) = belt_of(&r, body)?.last() else {
        return refuse("no roll on the belt".into());
    };
    let wounds = crate::wounds::of(&r, body)?;
    let plugged = crate::lodged::plugged(&r, body, &wounds)?;
    let chosen = wounds.iter().filter(|(s, _)| pick.is_none_or(|p| p == **s)).map(|(s, w)| (*s, w));
    let Some(seq) = reachable_unplugged(chosen, grasps, &plugged) else {
        return refuse(if pick.is_some() { "that wound cannot be wrapped".into() } else { "no wound it can wrap".into() });
    };
    Ok((seq, grasps, roll))
}

/// The wrap's length for `hands` working hands, ms.
pub fn wrap_ms(r: &ArenaRead<'_>, hands: usize) -> fold3::Result<u64> {
    let ms = crate::tuning::value_in(r, "bandage.wrap_ms")?.max(0) as u64 / 1000;
    let one = crate::tuning::value_in(r, "bandage.one_hand_pm")?.max(0) as u64 / 1000;
    Ok(if hands >= 2 { ms } else { ms * one / 1000 })
}

/// `body` starts wrapping at `now_ms` (hold O): refused when it cannot.
pub fn start(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    start_at(db, body, None, now_ms)
}

/// [`start`] on wound `pick` when one is named (bodies, slice 5).
pub fn start_at(db: &Db<Arena>, body: BodyId, pick: Option<u32>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        can_wrap_at(tx, body, pick)?;
        tx.wraps.upsert(body, now_ms)
    })
    .map_err(refusal)
}

/// `body` stops wrapping (O let go): nothing is used.
pub fn stop(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    db.write(|tx| tx.wraps.remove(&body).map(|_| ())).map_err(refusal)
}

/// `body` finishes its wrap at `now_ms`: refused unless it started one, the
/// time has passed on the server's clock and it still can. One roll leaves
/// its belt and is tied on the worst wound it can reach.
pub fn finish(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    finish_at(db, body, None, now_ms)
}

/// [`finish`] on wound `pick` when one is named (bodies, slice 5): the
/// same time, the same checks on that wound.
pub fn finish_at(db: &Db<Arena>, body: BodyId, pick: Option<u32>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some(since) = tx.wraps.get(&body)? else {
            return refuse("no wrap was started (or a blow ended it)".into());
        };
        let (seq, grasps, roll) = can_wrap_at(tx, body, pick)?;
        let hands = grasps.iter().filter(|g| **g).count();
        let need_ms = wrap_ms(&tx.read(), hands)?;
        if now_ms.saturating_sub(since) < need_ms {
            return refuse(format!("the wrap takes {need_ms} ms"));
        }
        tx.wraps.remove(&body)?;
        tx.items.remove(&roll)?;
        crate::items::forget(tx, roll)?;
        let w = crate::wounds::of(&tx.read(), body)?.remove(&seq).expect("can_wrap found it");
        tx.wounds.upsert((body, seq), Wound { rolls: w.rolls + 1, ..w })?;
        // (slice 3: a wrap eases the body's pain a little)
        crate::pain::eased(tx, body, now_ms)
    })
    .map_err(refusal)
}

/// The words of a refused bandage request.
fn refusal(e: fold3::Error) -> String {
    match e.rejected::<crate::rack::Refused>() {
        Some(crate::rack::Refused(why)) => why.clone(),
        None => format!("could not wrap: {e}"),
    }
}

/// End `body`'s wrap, if any (a blow landed on it, or it struck); and
/// its pull of an arrow (the bow, slice 3: the same costs).
pub fn interrupt(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    if tx.wraps.get(&body)?.is_some() {
        tx.wraps.remove(&body)?;
    }
    if tx.pulls.get(&body)?.is_some() {
        tx.pulls.remove(&body)?;
    }
    // (bodies, slice 5: and its strapping of an armour piece)
    if tx.straps.get(&body)?.is_some() {
        tx.straps.remove(&body)?;
    }
    Ok(())
}

/// The ` menu's clotting figure for `body` (500..=2000 per mille).
pub fn set_clotting(db: &Db<Arena>, body: BodyId, pm: u16) -> Result<(), String> {
    if !(500..=2000).contains(&pm) {
        return Err("clotting is 500..=2000".into());
    }
    db.write(|tx| {
        let p = tx.profiles.get(&body)?.unwrap_or_default();
        tx.profiles.upsert(body, Profile { clotting: pm, ..p })
    })
    .map_err(|e| format!("could not set clotting: {e}"))
}

/// A clotting figure rolled from `seed` within `lo..=hi` per mille (the
/// clone's at each spawn).
pub fn roll_clotting(seed: u64, lo: u16, hi: u16) -> u16 {
    let (lo, hi) = (lo.min(hi), lo.max(hi));
    let mut x = seed ^ 0x9e37_79b9_7f4a_7c15;
    x ^= x >> 33;
    x = x.wrapping_mul(0xff51_afd7_ed55_8ccd);
    x ^= x >> 33;
    lo + (x % (u64::from(hi - lo) + 1)) as u16
}

/// The rolls a strike hit on `body`'s belt: each slot within `CELLS` cells
/// of a hips voxel this strike touched; `blunt` when every such touch was
/// blunt (the roll is knocked off), else it is ruined.
pub const HIT_CELLS: i32 = 3;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{LOWER_LEFT_ARM, TORSO, UPPER_LEFT_ARM};
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::memory;

    fn spawned() -> Db<Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn wound(part: PartIx, drain: u32) -> Wound {
        Wound {
            part,
            cell: [0, 0, 0],
            out: [0, 0, 1000],
            size: 5,
            class: 0,
            severed: false,
            at_ms: 0,
            drain,
            artery: false,
            core: false,
            inner: false,
            by: CLONE,
            weapon: "broadsword".into(),
            rolls: 0,
            spilled: false,
        }
    }

    fn open(db: &Db<Arena>, body: BodyId, seq: u32, w: Wound) {
        db.write(|tx| tx.wounds.upsert((body, seq), w)).unwrap();
    }

    fn belt(db: &Db<Arena>, body: BodyId) -> Vec<(u8, ItemId)> {
        db.read(|r| belt_of(r, body)).unwrap()
    }

    fn wounds(db: &Db<Arena>, body: BodyId) -> std::collections::BTreeMap<u32, Wound> {
        db.read(|r| crate::wounds::of(r, body)).unwrap()
    }

    #[test]
    fn every_spawn_has_three_rolls() {
        let db = spawned();
        for body in [PLAYER, CLONE] {
            assert_eq!(belt(&db, body).iter().map(|(s, _)| *s).collect::<Vec<_>>(), vec![0, 1, 2]);
        }
        crate::bodies::each_item_in_one_place(&db);
        set_rolls(&db, PLAYER, 0).unwrap();
        assert!(belt(&db, PLAYER).is_empty());
        crate::bodies::reset(&db).unwrap();
        assert_eq!(belt(&db, PLAYER).len(), 3);
        assert_eq!(belt(&db, CLONE).len(), 3);
        crate::bodies::each_item_in_one_place(&db);
    }

    #[test]
    fn the_swap_refuses_a_roll_and_pick_takes_it_to_the_belt() {
        let db = spawned();
        let (_, roll) = belt(&db, PLAYER)[2];
        let id = db.write(|tx| crate::bodies::put_on_floor(tx, roll, PLAYER, 0, [0; 6])).unwrap();
        assert_eq!(belt(&db, PLAYER).len(), 2);
        let err = crate::rack::swap(&db, PLAYER, crate::rack::Take::Floor(id), None, 10_000).unwrap_err();
        assert!(err.contains("belt"), "{err}");
        pick(&db, PLAYER, id).unwrap();
        assert_eq!(belt(&db, PLAYER), vec![(0, belt(&db, PLAYER)[0].1), (1, belt(&db, PLAYER)[1].1), (2, roll)]);
        assert!(pick(&db, PLAYER, id).is_err(), "picked up once");
        crate::bodies::each_item_in_one_place(&db);
    }

    #[test]
    fn a_wrap_closes_a_wound_a_step_on_the_servers_clock() {
        let db = spawned();
        open(&db, PLAYER, 0, wound(TORSO, 30_000));
        assert!(finish(&db, PLAYER, 5000).is_err(), "never started");
        start(&db, PLAYER, 10_000).unwrap();
        assert!(finish(&db, PLAYER, 11_000).unwrap_err().contains("takes"));
        finish(&db, PLAYER, 12_500).unwrap();
        let w = &wounds(&db, PLAYER)[&0];
        assert_eq!((w.rolls, open_drain(w)), (1, 0));
        assert_eq!(belt(&db, PLAYER).len(), 2);
        // nothing left to wrap
        assert!(start(&db, PLAYER, 13_000).is_err());
    }

    /// Creatures, slice 2: an undead takes no bandage (its wounds do not
    /// clot); made a man again, it wraps.
    #[test]
    fn an_undead_takes_no_bandage() {
        let db = spawned();
        open(&db, PLAYER, 0, wound(TORSO, 30_000));
        crate::creature::set_kind(&db, PLAYER, crate::creature::UNDEAD).unwrap();
        assert!(start(&db, PLAYER, 10_000).unwrap_err().contains("no bandage"));
        crate::creature::set_kind(&db, PLAYER, crate::creature::HUMAN).unwrap();
        start(&db, PLAYER, 10_000).unwrap();
        // (`R` gives an undead no rolls, a man his three)
        crate::creature::set_kind(&db, CLONE, crate::creature::UNDEAD).unwrap();
        crate::bodies::reset(&db).unwrap();
        assert!(belt(&db, CLONE).is_empty());
        assert_eq!(belt(&db, PLAYER).len(), usize::from(START));
    }

    /// Bodies, slice 5: a chosen wound is wrapped by the same rules, not
    /// the worst one; a hand does not wrap its own arm.
    #[test]
    fn a_chosen_wound_is_wrapped() {
        let db = spawned();
        open(&db, PLAYER, 0, wound(TORSO, 30_000));
        open(&db, PLAYER, 1, wound(crate::anatomy::HIPS, 10_000));
        start_at(&db, PLAYER, Some(1), 0).unwrap();
        assert!(finish_at(&db, PLAYER, Some(1), 1000).unwrap_err().contains("takes"));
        finish_at(&db, PLAYER, Some(1), 2500).unwrap();
        let w = wounds(&db, PLAYER);
        assert_eq!((w[&0].rolls, w[&1].rolls), (0, 1), "the chosen one, not the worst");
        assert!(start_at(&db, PLAYER, Some(1), 3000).unwrap_err().contains("cannot be wrapped"), "it has what it needs");
        assert!(start_at(&db, PLAYER, Some(9), 3000).is_err(), "no such wound");
        open(&db, PLAYER, 2, Wound { core: true, ..wound(TORSO, 1_400_000) });
        assert!(start_at(&db, PLAYER, Some(2), 3000).is_err(), "not the heart");
    }

    #[test]
    fn a_blow_or_letting_go_ends_a_wrap() {
        let db = spawned();
        open(&db, PLAYER, 0, wound(TORSO, 30_000));
        start(&db, PLAYER, 0).unwrap();
        db.write(|tx| interrupt(tx, PLAYER)).unwrap();
        assert!(finish(&db, PLAYER, 5000).is_err());
        start(&db, PLAYER, 5000).unwrap();
        stop(&db, PLAYER).unwrap();
        assert!(finish(&db, PLAYER, 9000).is_err());
        assert_eq!(belt(&db, PLAYER).len(), 3, "nothing used");
    }

    #[test]
    fn the_heart_cannot_be_wrapped_and_arteries_take_more_rolls() {
        let db = spawned();
        open(&db, PLAYER, 0, Wound { core: true, ..wound(TORSO, 1_400_000) });
        assert!(start(&db, PLAYER, 0).is_err());
        assert_eq!(need(&Wound { artery: true, ..wound(UPPER_LEFT_ARM, 1) }), 2);
        assert_eq!(need(&Wound { severed: true, ..wound(LOWER_LEFT_ARM, 1) }), 2);
        assert_eq!(need(&Wound { artery: true, ..wound(crate::anatomy::NECK, 1) }), 3);
        let neck = Wound { artery: true, rolls: 1, ..wound(crate::anatomy::NECK, 300_000) };
        assert_eq!(open_drain(&neck), 200_000);
        // a hand does not wrap its own arm
        let arm = [(0, &wound(LOWER_LEFT_ARM, 10_000))];
        assert_eq!(reachable(arm, [true, false]), None);
        assert_eq!(reachable(arm, [false, true]), Some(0));
    }

    #[test]
    fn one_slash_clots_before_it_kills_and_arteries_never_clot() {
        let db = spawned();
        // a surface slash: 5 muscle voxels at the default knobs
        open(&db, CLONE, 0, wound(TORSO, 32_500));
        open(&db, CLONE, 1, Wound { artery: true, ..wound(UPPER_LEFT_ARM, 1000) });
        let mut t = 0;
        while wounds(&db, CLONE)[&0].drain > 0 && t < 600_000 {
            t += 250;
            crate::blood::pulse(&db, &[CLONE], t).unwrap();
        }
        assert!(t < 120_000, "clotted at {t} ms");
        let b = db.read(|r| r.blood.get(&CLONE)).unwrap().unwrap();
        assert!(crate::blood::left_pm(&b) > 750, "{}", crate::blood::left_pm(&b));
        assert_eq!(wounds(&db, CLONE)[&1].drain, 1000, "an artery never clots");
        // several slashes drain faster than they clot
        let db = spawned();
        for seq in 0..6 {
            open(&db, CLONE, seq, wound(TORSO, 40_000));
        }
        let mut t = 0;
        while db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none() && t < 300_000 {
            t += 250;
            crate::blood::pulse(&db, &[CLONE], t).unwrap();
        }
        assert!(t < 300_000, "six slashes bleed it out");
    }

    #[test]
    fn blood_returns_once_nothing_drains() {
        let db = spawned();
        crate::blood::set_left(&db, PLAYER, 500, 0).unwrap();
        for i in 1..=60 {
            crate::blood::pulse(&db, &[PLAYER], i * 1000).unwrap();
        }
        let b = db.read(|r| r.blood.get(&PLAYER)).unwrap().unwrap();
        assert!((749..=750).contains(&crate::blood::left_pm(&b)), "a quarter of the whole in 60 s");
        open(&db, PLAYER, 0, wound(TORSO, 10_000));
        crate::blood::pulse(&db, &[PLAYER], 61_000).unwrap();
        let after = db.read(|r| r.blood.get(&PLAYER)).unwrap().unwrap();
        assert!(after.left_ul < b.left_ul, "it stops when a wound bleeds");
    }

    #[test]
    fn an_edge_cuts_the_bands() {
        let db = spawned();
        open(&db, PLAYER, 0, Wound { rolls: 1, ..wound(TORSO, 30_000) });
        db.write(|tx| {
            let mut l = crate::wounds::Ledger::new(16);
            l.cut_bands(&tx.read(), PLAYER, TORSO, 5)?; // far: kept
            l.cut_bands(&tx.read(), PLAYER, crate::anatomy::HIPS, 0)?; // another part: kept
            l.write(tx)
        })
        .unwrap();
        assert_eq!(wounds(&db, PLAYER)[&0].rolls, 1);
        db.write(|tx| {
            let mut l = crate::wounds::Ledger::new(16);
            l.cut_bands(&tx.read(), PLAYER, TORSO, 2)?;
            l.write(tx)
        })
        .unwrap();
        assert_eq!(wounds(&db, PLAYER)[&0].rolls, 0);
    }

    #[test]
    fn clotting_is_rolled_within_bounds() {
        for seed in 0..200 {
            assert!((700..=1400).contains(&roll_clotting(seed, 700, 1400)));
        }
        let db = spawned();
        set_clotting(&db, CLONE, 1800).unwrap();
        assert_eq!(db.read(|r| clotting(r, CLONE)).unwrap(), 1800);
        assert!(set_clotting(&db, CLONE, 100).is_err());
    }

    #[test]
    fn the_bandage_lines_parse() {
        use crate::wire::{ClientMsg, WRAP_DONE, WRAP_START, WRAP_STOP, parse};
        assert_eq!(parse("wrap 1"), Ok(ClientMsg::Wrap(PLAYER, WRAP_START)));
        assert_eq!(parse("wrap-done 2"), Ok(ClientMsg::Wrap(CLONE, WRAP_DONE)));
        assert_eq!(parse("wrap-stop 1"), Ok(ClientMsg::Wrap(PLAYER, WRAP_STOP)));
        assert_eq!(parse("pick 1 1004"), Ok(ClientMsg::Pick(PLAYER, 1004)));
        assert_eq!(parse("rolls 2 5"), Ok(ClientMsg::Rolls(CLONE, 5)));
        // (bodies, slice 5: a chosen wound; armour; the belt)
        assert_eq!(parse("wrap 1 7"), Ok(ClientMsg::WrapAt(PLAYER, WRAP_START, 7)));
        assert_eq!(parse("wrap-done 2 7"), Ok(ClientMsg::WrapAt(CLONE, WRAP_DONE, 7)));
        assert_eq!(parse("strip 1 2"), Ok(ClientMsg::Strap(PLAYER, WRAP_START, crate::strap::STRIP, 2)));
        assert_eq!(parse("strip-done 2 15"), Ok(ClientMsg::Strap(CLONE, WRAP_DONE, crate::strap::STRIP, 15)));
        assert_eq!(parse("strip-stop 1"), Ok(ClientMsg::Strap(PLAYER, WRAP_STOP, crate::strap::STRIP, 0)));
        assert_eq!(parse("wear 1 1000004"), Ok(ClientMsg::Strap(PLAYER, WRAP_START, crate::strap::WEAR, 1_000_004)));
        assert_eq!(parse("wear-stop 2"), Ok(ClientMsg::Strap(CLONE, WRAP_STOP, crate::strap::WEAR, 0)));
        // (creatures, slice 4: prying an automaton's plate)
        let pry = crate::strap::PRY;
        assert_eq!(parse("pry 1 2 2"), Ok(ClientMsg::Strap(PLAYER, WRAP_START, pry, crate::strap::pry_target(CLONE, 2))));
        assert_eq!(parse("pry-done 1 2 15"), Ok(ClientMsg::Strap(PLAYER, WRAP_DONE, pry, crate::strap::pry_target(CLONE, 15))));
        assert_eq!(parse("pry-stop 2"), Ok(ClientMsg::Strap(CLONE, WRAP_STOP, pry, 0)));
        for bad in ["pry 1 2 16", "pry 1 2", "pry 1 x 2", "pry 17 2 2", "pry-stop"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert_eq!(parse("belt 1 0"), Ok(ClientMsg::Belt(PLAYER, 0)));
        assert_eq!(parse("unbelt 2 4 1"), Ok(ClientMsg::Unbelt(CLONE, 4, 1)));
        for bad in ["strip 1 16", "strip 17 0", "strip 1", "wear 1 x", "belt 1 2", "unbelt 1 5 0", "unbelt 1 0", "wrap 1 x"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert_eq!(parse("clotting 2 1300"), Ok(ClientMsg::Clotting(CLONE, 1300)));
        for bad in ["wrap 17", "rolls 1 6", "clotting 1 100", "pick 1 x"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
