//! Hand grenades (crippling, round 2): worn on the body as the bandage
//! rolls and the magazines are, thrown or dropped with the pin out, and set
//! off by a shot.
//!
//! - **Worn.** A hand grenade is an item [`FRAG`] (no `weapons` row: the
//!   swap and the rack refuse it, as a roll) at `Place::Belt` slots
//!   [`FIRST`].. ([`WORN`] of them, past the belt's five pouches and before
//!   the chest rig's `gun::RIG_FIRST`), hung on the belt's front at
//!   [`SLOT_MM`] in the hips' frame. Shellshock's fighters spawn with
//!   [`START`] ([`stock`], from `fighters::make_in` when the body holds a
//!   gun).
//! - **Primed** ([`prime`]): the first worn one goes to the hand, pin out:
//!   slot [`PRIMED`], its `loosed` row stamping when (`at_ms`). Primed for
//!   [`COOK_MS`] it bursts where it is ([`cook_off`], said by the page that
//!   holds it).
//! - **Let go** ([`lob`]): thrown, it becomes the launcher's grenade in
//!   flight (`gun::GRENADE`, `Place::Flying`) and bursts where it lands
//!   (`blast::burst`, as that round does); dropped (a body that cannot
//!   throw, or chooses to: "pull the pin and drop it where you lie"), it
//!   stays primed at the feet (its `loosed` row's `from`, speed
//!   [`DROPPED`]) until it cooks off.
//! - **Shot** ([`hit_on_body`], from the strike): a blow that reaches the
//!   hips near a worn grenade, or a hand of a body holding one primed, sets
//!   it off there and then (`blast::explode`) once the blow is written.

use fold3::schema::Db;

use crate::bodies;
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, ItemId, ItemRow, Loosed, Place};

/// A hand grenade's item name.
pub const FRAG: &str = "frag";
/// The belt slots worn grenades hang at, and how many.
pub const FIRST: u8 = 5;
pub const WORN: u8 = 2;
/// The slot of the one in the hand, pin out.
pub const PRIMED: u8 = 7;
/// Grenades at every Shellshock spawn.
pub const START: u8 = 2;
/// Each worn slot's place in the hips' frame (mm, +x the body's left, +z
/// forward): the belt's front, either side of the buckle, low.
pub const SLOT_MM: [[i32; 3]; WORN as usize] = [[-130, -10, 95], [130, -10, 95]];
/// (Loot: Ed 2026-12-21, "16 grenades you can use ... 16 additional
/// points on your body that when struck, basically instantly kill you")
/// Grenades picked up past the belt's two go on a bandolier over the
/// shoulder, front and back: slots [`MORE_FIRST`].. ([`MORE`] of them), at [`MORE_MM`] in
/// the torso's frame. Every one is worn as the belt's are: drawn, primed
/// in turn, and set off by a blow or a round that meets it.
pub const MORE_FIRST: u8 = 32;
pub const MORE: u8 = 14;
/// The most grenades a body wears.
pub const MOST: u8 = WORN + MORE;
/// Each bandolier slot's place in the torso's frame (mm, as [`SLOT_MM`]):
/// one strap over the left shoulder to the right side, seven down its
/// front and seven down its back, where each meets the skin (the torso
/// measured from `voxels::fills`).
#[rustfmt::skip]
pub const MORE_MM: [[i32; 3]; MORE as usize] = [
    [110, 350, 30], [70, 312, 90], [30, 273, 130], [-10, 235, 130], [-50, 197, 130], [-90, 158, 110], [-130, 120, 50],
    [110, 350, -50], [70, 312, -70], [30, 273, -110], [-10, 235, -110], [-50, 197, -110], [-90, 158, -110], [-130, 120, -110],
];
/// Cells (the voxel's) a blow may land from a worn grenade's slot and set
/// it off.
pub const HIT_CELLS: i32 = 3;
/// ms from the pin to the burst.
pub const COOK_MS: u64 = 4000;
/// ms a page's word of a cook-off may come early (its clock and the link).
const EARLY_MS: u64 = 400;
/// mm/s a grenade leaves a throwing hand at (a lob).
pub const LOB_MM_S: i32 = 14_000;
/// A dropped grenade's `loosed` speed: it lies primed where it fell.
pub const DROPPED: i32 = -1;
/// mm a page's hand may be from its body's middle (a throw's or a drop's
/// start).
const REACH_MM: i64 = 1600;
/// mm a body's middle stands over its feet.
const MIDDLE_MM: i32 = 1000;
/// The first item id grenades take (clear of every other kind's ids).
pub const ITEMS_FIRST: ItemId = 1 << 27;

/// Whether belt slot `slot` is one a grenade is worn at (the belt's or a
/// bandolier's), not the hand's.
pub fn is_worn_slot(slot: u8) -> bool {
    (FIRST..FIRST + WORN).contains(&slot) || (MORE_FIRST..MORE_FIRST + MORE).contains(&slot)
}

/// Every slot a grenade is worn at, the belt's first (they are primed
/// first, the bandoliers' after).
pub fn worn_slots() -> impl Iterator<Item = u8> {
    (FIRST..FIRST + WORN).chain(MORE_FIRST..MORE_FIRST + MORE)
}

/// Worn slot `slot`'s part and place in its frame (mm), or none.
pub fn slot_at(slot: u8) -> Option<(crate::schema::PartIx, [i32; 3])> {
    if (FIRST..FIRST + WORN).contains(&slot) {
        Some((crate::anatomy::HIPS, SLOT_MM[usize::from(slot - FIRST)]))
    } else if (MORE_FIRST..MORE_FIRST + MORE).contains(&slot) {
        Some((crate::anatomy::TORSO, MORE_MM[usize::from(slot - MORE_FIRST)]))
    } else {
        None
    }
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::rack::Refused(why)))
}

fn said(e: fold3::Error) -> String {
    match e.rejected::<crate::rack::Refused>() {
        Some(crate::rack::Refused(why)) => why.clone(),
        None => format!("the grenade: {e}"),
    }
}

/// `body`'s worn grenades as committed in `r`: (slot, item), by slot.
pub fn worn(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(u8, ItemId)>> {
    Ok(Belt::read(r, body)?.worn)
}

/// Grenades from the same committed inventory used to place the armour.
/// Look up the fuse only when a primed grenade matters.
#[derive(Default)]
pub(crate) struct Belt {
    worn: Vec<(u8, ItemId)>,
    primed: Option<ItemId>,
}

impl Belt {
    fn read(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Self> {
        Ok(Self::from_items(body, &crate::items::held(r, crate::schema::Holder::Body(body))?))
    }

    pub(crate) fn from_items(body: BodyId, items: &[(ItemId, ItemRow)]) -> Self {
        let mut belt = Self::default();
        for (id, item) in items {
            let Place::Belt { body: b, slot } = item.at else { continue };
            if b != body || item.weapon != FRAG {
                continue;
            }
            if is_worn_slot(slot) {
                belt.worn.push((slot, *id));
            } else if slot == PRIMED && belt.primed.is_none() {
                belt.primed = Some(*id);
            }
        }
        belt.worn.sort_unstable();
        belt
    }

    fn fuse(&self, r: &ArenaRead<'_>) -> fold3::Result<Option<(ItemId, Loosed)>> {
        let Some(id) = self.primed else { return Ok(None) };
        Ok(r.loosed.get(&id)?.map(|l| (id, l)))
    }
}

/// `body`'s primed grenade, in its hand or dropped (its `loosed` speed
/// [`DROPPED`]), as committed in `r`: the item and its `loosed` row.
pub fn primed(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, Loosed)>> {
    Belt::read(r, body)?.fuse(r)
}

/// `body`'s worn grenades are `n` (up to [`WORN`]): one it has stays, one
/// missing is made, one primed is gone; at every Shellshock spawn.
pub fn stock(tx: &mut ArenaWrite<'_>, body: BodyId, n: u8) -> fold3::Result<()> {
    let r = tx.read();
    let have = worn(&r, body)?;
    let stale = primed(&r, body)?.map(|(id, _)| id);
    drop(r);
    if let Some(id) = stale {
        tx.items.remove(&id)?;
        tx.loosed.remove(&id)?;
        crate::items::forget(tx, id)?;
    }
    for &(slot, id) in &have {
        if slot >= FIRST + n {
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    let mut next = ITEMS_FIRST;
    for slot in FIRST..FIRST + n.min(WORN) {
        if have.iter().any(|(s, _)| *s == slot) {
            continue;
        }
        while tx.items.get(&next)?.is_some() {
            next += 1;
        }
        tx.items.upsert(next, ItemRow { weapon: FRAG.into(), home: -1, at: Place::Belt { body, slot } })?;
        next += 1;
    }
    Ok(())
}

fn middle(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<[i32; 3]>> {
    Ok(r.stance.get(&body)?.map(|s| [s.pos_mm[0], s.pos_mm[1] + MIDDLE_MM, s.pos_mm[2]]))
}

fn dist(a: [i32; 3], b: [i32; 3]) -> i64 {
    ((0..3).map(|k| i64::from(a[k] - b[k]).pow(2)).sum::<i64>() as f64).sqrt() as i64
}

/// Body `body` pulls the pin on its first worn grenade: it is in the hand
/// ([`PRIMED`]), its fuse running from `now_ms`. Refused with none worn,
/// one already primed, or no hand that grasps; dead or out cold.
pub fn prime(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<ItemId, String> {
    db.write(|tx| {
        let r = tx.read();
        let (_, caps) = crate::caps::read(&r, body)?;
        let has = |c: u8| caps & (1 << c) != 0;
        if !has(crate::caps::ALIVE) || !has(crate::caps::CONSCIOUS) {
            return refuse(format!("body {body} cannot pull a pin"));
        }
        if !has(crate::caps::GRASP_LEFT) && !has(crate::caps::GRASP_RIGHT) {
            return refuse(format!("body {body} has no hand to pull a pin with"));
        }
        if primed(&r, body)?.is_some() {
            return refuse(format!("body {body} already has a grenade with its pin out"));
        }
        let Some(&(_, item)) = worn(&r, body)?.first() else { return refuse(format!("body {body} wears no grenade")) };
        let from = middle(&r, body)?.unwrap_or_default();
        drop(r);
        bodies::move_item(tx, item, Place::Belt { body, slot: PRIMED })?;
        tx.loosed.upsert(item, Loosed { by: body, at_ms: now_ms, speed_mm_s: 0, from, vel: [0, 0, 0] })?;
        Ok(item)
    })
    .map_err(said)
}

/// Body `body` lets its primed grenade `item` go from `from` (mm, its
/// hand as its page has it): thrown along `dir` (× 1000) with its own
/// motion `vel` (mm/s), it flies as the launcher's grenade and bursts where
/// it lands; `drop`ped, it lies at `from` and cooks off there. The speed
/// it left at (0 dropped).
pub fn lob(db: &Db<Arena>, body: BodyId, item: ItemId, from: [i32; 3], dir: [i32; 3], vel: [i32; 3], drop_it: bool, now_ms: u64) -> Result<i32, String> {
    let mut pinned = now_ms;
    db.write(|tx| {
        let r = tx.read();
        let Some((held, l)) = primed(&r, body)?.filter(|(_, l)| l.speed_mm_s != DROPPED) else { return refuse(format!("body {body} holds no grenade with its pin out")) };
        pinned = l.at_ms;
        if held != item {
            return refuse(format!("item {item} is not body {body}'s grenade"));
        }
        let mid = middle(&r, body)?.unwrap_or(from);
        let from = if dist(mid, from) > REACH_MM { mid } else { from };
        drop(r);
        if drop_it {
            tx.loosed.upsert(item, Loosed { from, speed_mm_s: DROPPED, vel: [0, 0, 0], ..l })?;
            return Ok(0);
        }
        let n = ((0..3).map(|k| f64::from(dir[k]).powi(2)).sum::<f64>()).sqrt().max(1.0);
        let d = dir.map(|c| f64::from(c) / n);
        // (its own motion held to a walk, as a throw's)
        let walk = 2500.0;
        let own = vel.map(|c| f64::from(c).clamp(-walk, walk));
        let v = [0, 1, 2].map(|k| d[k] * f64::from(LOB_MM_S) + own[k]);
        let speed = (v.iter().map(|c| c * c).sum::<f64>()).sqrt() as i32;
        let row = tx.items.get(&item)?.unwrap_or_else(|| ItemRow { weapon: FRAG.into(), home: -1, at: Place::Flying { by: body } });
        tx.items.upsert(item, ItemRow { weapon: crate::gun::GRENADE.into(), at: Place::Flying { by: body }, ..row })?;
        tx.loosed.upsert(item, Loosed { by: body, at_ms: now_ms, speed_mm_s: speed, from, vel: v.map(|c| c as i32) })?;
        Ok(speed)
    })
    .map_err(said)
    .inspect(|_| {
        if !drop_it && let Ok(mut t) = THROWN.lock() {
            t.insert(item, (body, pinned + COOK_MS));
        }
    })
}

/// Where body `body`'s primed grenade `item` is: dropped, where it lies;
/// in the hand, before its middle.
fn where_primed(r: &ArenaRead<'_>, body: BodyId, item: ItemId) -> fold3::Result<Option<[i32; 3]>> {
    let Some(l) = r.loosed.get(&item)? else { return Ok(None) };
    if l.speed_mm_s == DROPPED {
        return Ok(Some(l.from));
    }
    let Some(s) = r.stance.get(&body)? else { return Ok(Some(l.from)) };
    let yaw = f64::from(s.yaw_mrad) / 1000.0;
    let fore = [-yaw.sin(), -yaw.cos()];
    Ok(Some([s.pos_mm[0] + (fore[0] * 300.0) as i32, s.pos_mm[1] + MIDDLE_MM, s.pos_mm[2] + (fore[1] * 300.0) as i32]))
}

/// Body `body`'s primed grenade (in the hand or dropped) has cooked: it
/// bursts where it is. Refused before its time.
pub fn cook_off(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(usize, usize), String> {
    let found = db
        .read(|r| -> fold3::Result<_> {
            let Some((item, fuse)) = primed(r, body)? else { return Ok(None) };
            let Some(at) = where_primed(r, body, item)? else { return Ok(None) };
            let life = r.dm_seats.get(&body)?.map(|s| (s.who, s.life_ms));
            Ok(Some((Trigger { item, at, body, slot: PRIMED, life, fuse: Some(fuse) }, fuse.at_ms)))
        })
        .map_err(|e| e.to_string())?;
    let Some((hit, pinned)) = found else { return Err(format!("body {body} has no grenade with its pin out")) };
    if now_ms + EARLY_MS < pinned + COOK_MS {
        return Err(format!("grenade {} has not cooked yet", hit.item));
    }
    set_off_in(&mut crate::strike::FragmentBatch::new(db), hit.item, hit.at, now_ms, Some(&hit))
}

/// A hand grenade breaks the level, then sends fragments followed by pressure.
pub fn set_off(db: &Db<Arena>, item: ItemId, at: [i32; 3], now_ms: u64) -> Result<(usize, usize), String> {
    set_off_in(&mut crate::strike::FragmentBatch::new(db), item, at, now_ms, None)
}

// The caller records this identity with the contact. The writer which
// consumes it checks again, since a child blast or another session can
// remove, reassign or reissue the same item number before we get there.
pub(crate) struct Trigger {
    pub(crate) item: ItemId,
    at: [i32; 3],
    body: BodyId,
    slot: u8,
    life: Option<(String, u64)>,
    fuse: Option<Loosed>,
}

impl Trigger {
    pub(crate) fn capture(r: &ArenaRead<'_>, (item, at): (ItemId, [i32; 3])) -> fold3::Result<Option<Self>> {
        let Some(row) = r.items.get(&item)? else { return Ok(None) };
        let Place::Belt { body, slot } = row.at else { return Ok(None) };
        if row.weapon != FRAG || !(is_worn_slot(slot) || slot == PRIMED) {
            return Ok(None);
        }
        let fuse = if slot == PRIMED {
            let Some(l) = r.loosed.get(&item)? else { return Ok(None) };
            if l.speed_mm_s == DROPPED {
                return Ok(None);
            }
            Some(l)
        } else {
            None
        };
        let life = r.dm_seats.get(&body)?.map(|s| (s.who, s.life_ms));
        Ok(Some(Self { item, at, body, slot, life, fuse }))
    }

    fn matches(&self, r: &ArenaRead<'_>, place: &Place) -> fold3::Result<bool> {
        Ok(*place == Place::Belt { body: self.body, slot: self.slot }
            && self.life == r.dm_seats.get(&self.body)?.map(|s| (s.who, s.life_ms))
            && (self.slot != PRIMED || self.fuse == r.loosed.get(&self.item)?))
    }
}

// Nested calls drain their own triggers (including pressure) before
// returning to this list. No lock or transaction spans two detonations.
pub(crate) fn chain(db: &Db<Arena>, batch: Option<&mut crate::strike::FragmentBatch<'_>>, grenades: Vec<Trigger>, now_ms: u64) {
    let run = |batch: &mut crate::strike::FragmentBatch<'_>| {
        for hit in grenades {
            let _ = set_off_in(batch, hit.item, hit.at, now_ms, Some(&hit));
        }
    };
    match batch {
        Some(batch) => run(batch),
        None => run(&mut crate::strike::FragmentBatch::new(db)),
    }
}

fn set_off_in(
    batch: &mut crate::strike::FragmentBatch<'_>,
    item: ItemId,
    at: [i32; 3],
    now_ms: u64,
    trigger: Option<&Trigger>,
) -> Result<(usize, usize), String> {
    let db = batch.db();
    let by = std::cell::Cell::new(0);
    let (blocks, near) = crate::blast::break_place(db, item, at, now_ms, |r| {
        let Some(row) = r.items.get(&item)?.filter(|row| row.weapon == FRAG) else {
            return Ok(Some(format!("item {item} is no hand grenade")));
        };
        if let Some(hit) = trigger
            && !hit.matches(r, &row.at)?
        {
            return Ok(Some(format!("grenade {item} changed hands or fuse")));
        }
        by.set(match row.at {
            Place::Belt { body, .. } => body,
            _ => r.loosed.get(&item)?.map_or(0, |l| l.by),
        });
        Ok(None)
    })?;
    if let Ok(mut b) = BOOMS.lock()
        && b.len() < 64
    {
        b.push(at);
    }
    Ok((blocks, strike_round(batch, by.get(), item, at, &near, now_ms)))
}

/// A hand grenade `item` (thrown by `by`) has burst at `at` and broken the
/// place: its fragment fields settle first, then the blast
/// pushes the bodies `near` (a slow, wide one): Ed, 2026-12-18, "a pretty
/// long delay between them exploding near an enemy and the enemy
/// reflecting the damage". The bodies the blast struck.
fn strike_round(batch: &mut crate::strike::FragmentBatch<'_>, by: BodyId, item: ItemId, at: [i32; 3], near: &crate::blast::Near, now_ms: u64) -> usize {
    let t = std::time::Instant::now();
    let hits = fragments_in(batch, by, at, u64::from(item) ^ now_ms, now_ms);
    let frags_ms = t.elapsed().as_millis();
    let struck = crate::blast::blows_in(batch.db(), near, at, now_ms, Some(batch));
    println!("grenade: {item} burst at {} {} {}: {hits} fragments struck in {frags_ms} ms, the blast {struck} bodies in {} ms more", at[0], at[1], at[2], t.elapsed().as_millis() - frags_ms);
    struck
}

/// A grenade in flight `item` bursts at `at` (its page says so): a hand
/// grenade thrown (`gun::GRENADE` items that were [`FRAG`]s) breaks the
/// place, its fragments strike, then its blast ([`strike_round`]); the
/// launcher's, as `blast::burst`.
pub fn burst(db: &Db<Arena>, item: ItemId, at: [i32; 3], now_ms: u64) -> Result<(usize, usize), String> {
    let Some((by, _)) = THROWN.lock().ok().and_then(|t| t.get(&item).copied()) else {
        return crate::blast::burst(db, item, at, now_ms);
    };
    let (blocks, near) = crate::blast::burst_place(db, item, at, now_ms)?;
    if let Ok(mut t) = THROWN.lock() {
        t.remove(&item);
    }
    Ok((blocks, strike_round(&mut crate::strike::FragmentBatch::new(db), by, item, at, &near, now_ms)))
}

/// (Ed, 2026-12-18: a thrown hand grenade bounces and rolls, and bursts
/// when its fuse is out, not where it lands) The ms left at `now_ms` on
/// thrown grenade `item`'s fuse (lit when its pin came out), or `None`
/// when it is no hand grenade thrown.
pub fn fuse_left(item: ItemId, now_ms: u64) -> Option<u64> {
    THROWN.lock().ok().and_then(|t| t.get(&item).map(|&(_, at)| at.saturating_sub(now_ms)))
}

/// Whether a burst said of thrown grenade `item` at `now_ms` comes before
/// its fuse could be out (the page's clock and the link given
/// `EARLY_MS`).
pub fn too_early(item: ItemId, now_ms: u64) -> bool {
    fuse_left(item, now_ms).is_some_and(|left| left > EARLY_MS)
}

/// The bursts set off here (on a body, in a hand, dropped) not yet told
/// the match's pages (`dm-boom`): a thrown one's page and the others see
/// it land as a grenade's.
static BOOMS: std::sync::Mutex<Vec<[i32; 3]>> = std::sync::Mutex::new(Vec::new());

/// The bursts since last taken.
pub fn take_booms() -> Vec<[i32; 3]> {
    BOOMS.lock().map(|mut b| std::mem::take(&mut *b)).unwrap_or_default()
}

/// The hand grenades thrown and in flight (their items are the launcher's
/// grenade's while they fly).
static THROWN: std::sync::Mutex<std::collections::BTreeMap<ItemId, (BodyId, u64)>> = std::sync::Mutex::new(std::collections::BTreeMap::new());

// ---- fragments ----
//
// A hand grenade's case breaks into [`FRAGMENTS`] fragments flung every
// way at [`FRAG_MM_S`], each as heavy as the slug gun's slug ([`FRAG_ROUND`]:
// Ed, 2026-12-18, "like the slugger shotgun but pointed in every
// direction"; the shotgun's pellets they were before never got through
// power armour's ceramic), slowing as they go ([`FRAG_FADE_MM`]); those that go down meet the ground at once, so
// from a grenade lying on the floor they fill a near hemisphere. Each that
// passes through a body within [`FRAG_REACH_MM`] strikes it as a pellet
// does (its line through the body as the page last showed it posed: a
// body lying flat offers far less to them than one standing), at most
// [`FRAG_HITS`] a body.

/// Fragments a grenade breaks into.
pub const FRAGMENTS: usize = 3000;
/// The round a fragment strikes as.
pub const FRAG_ROUND: &str = crate::gun::SLUG;
/// mm/s a fragment flies at, leaving the burst (the slug gun's slug's).
pub const FRAG_MM_S: i32 = 480_000;
/// mm a fragment flies over which its speed falls to 1/e of it (at 3 m it
/// keeps ~70%, at 8 m ~37%, at 15 m ~15%).
pub const FRAG_FADE_MM: f64 = 8000.0;
/// mm a fragment may still wound at.
pub const FRAG_REACH_MM: f64 = 20_000.0;
/// Fragments that strike one body at most (the rest pass through what
/// they already tore), and within [`POINT_BLANK_MM`] of the burst.
pub const FRAG_HITS: usize = 12;
pub const FRAG_HITS_CLOSE: usize = 60;
pub const POINT_BLANK_MM: f64 = 1500.0;
/// mm a fragment passes a voxel's middle and meets it.
const FRAG_MEET_MM: f64 = 16.0;

/// (The match) the pose each body was last seen in: what the fragments
/// meet (held to one near its stance, so another arena's body of the same
/// id is not taken for it).
static SEEN: std::sync::Mutex<Vec<(BodyId, crate::pose::Pose)>> = std::sync::Mutex::new(Vec::new());

/// Body `body` was seen posed `pose` (the match's pages).
pub fn seen(body: BodyId, pose: &crate::pose::Pose) {
    if let Ok(mut s) = SEEN.lock() {
        match s.iter_mut().find(|(b, _)| *b == body) {
            Some(e) => e.1 = *pose,
            None => s.push((body, *pose)),
        }
    }
}

fn pose_of(body: BodyId, s: &crate::schema::Stance) -> crate::pose::Pose {
    SEEN.lock()
        .ok()
        .and_then(|v| v.iter().find(|(b, _)| *b == body).map(|e| e.1))
        .filter(|p| ((p.pos_mm[0] - s.pos_mm[0]).abs() as i64) < 3000 && ((p.pos_mm[2] - s.pos_mm[2]).abs() as i64) < 3000)
        .unwrap_or_else(|| crate::pose::Pose::rest(s.pos_mm, s.yaw_mrad))
}

fn splitmix(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// The fragment directions (unit) of a burst seeded `seed`, every way.
pub fn directions(seed: u64) -> Vec<[f64; 3]> {
    let mut x = seed;
    (0..FRAGMENTS)
        .map(|_| {
            let u = (splitmix(&mut x) >> 11) as f64 / (1u64 << 53) as f64;
            let v = (splitmix(&mut x) >> 11) as f64 / (1u64 << 53) as f64;
            let y = 2.0 * u - 1.0;
            let r = (1.0 - y * y).max(0.0).sqrt();
            let a = std::f64::consts::TAU * v;
            [r * a.cos(), y, r * a.sin()]
        })
        .collect()
}

// Posed voxels arrive in part and cell order. Consecutive groups often
// fit a small box even for a moving limb. Two levels of boxes skip most
// of the 3,000 × voxel tests. Points stay in their original order.
const LEAF: usize = 8;
const GROUP: usize = 16;
struct Bounds {
    nearest2: f64,
    lo: [f64; 3],
    hi: [f64; 3],
}

impl Bounds {
    fn empty() -> Self {
        Self { nearest2: f64::MAX, lo: [f64::MAX; 3], hi: [f64::MIN; 3] }
    }

    fn include(&mut self, other: &Bounds) {
        self.nearest2 = self.nearest2.min(other.nearest2);
        for k in 0..3 {
            self.lo[k] = self.lo[k].min(other.lo[k]);
            self.hi[k] = self.hi[k].max(other.hi[k]);
        }
    }

    fn crosses(&self, inv: [f64; 3], limit: f64) -> bool {
        let (mut enter, mut leave) = (0.0f64, limit);
        for k in 0..3 {
            let a = self.lo[k] * inv[k];
            let b = self.hi[k] * inv[k];
            enter = enter.max(a.min(b));
            leave = leave.min(a.max(b));
            if enter > leave {
                return false;
            }
        }
        true
    }
}

/// Which fragments of `dirs` from `at` meet the voxels `placed` (world
/// mm), nearest first along each: (direction, how far it meets, mm). A
/// fragment going down meets the floor under `at` first (`floor_mm`
/// below it) and is spent.
pub fn meets(at: [f64; 3], dirs: &[[f64; 3]], placed: &[[f32; 3]], floor_mm: f64) -> Vec<([f64; 3], f64)> {
    trace::<false>(at, dirs, placed, floor_mm, |_, _| true)
}

// For a live burst, keep the nearest unblocked hits as we go. The last
// direction might be the first point-blank one, so retain the larger cap
// until every direction has been checked. Unlimited queries still return
// every hit in stable distance order.
fn trace<const CAPPED: bool>(
    at: [f64; 3],
    dirs: &[[f64; 3]],
    placed: &[[f32; 3]],
    floor_mm: f64,
    mut clear: impl FnMut([f64; 3], f64) -> bool,
) -> Vec<([f64; 3], f64)> {
    if placed.is_empty() {
        return Vec::new();
    }
    // the body's bounds, to skip the fragments that miss it whole
    let mut lo = [f64::MAX; 3];
    let mut hi = [f64::MIN; 3];
    for p in placed {
        for k in 0..3 {
            lo[k] = lo[k].min(f64::from(p[k]) - FRAG_MEET_MM);
            hi[k] = hi[k].max(f64::from(p[k]) + FRAG_MEET_MM);
        }
    }
    let near = [0, 1, 2].map(|k| ((lo[k] - at[k]).powi(2)).min((hi[k] - at[k]).powi(2))).iter().sum::<f64>().sqrt();
    // Boxes relative to the blast. The extra 0.01 mm conservatively pads
    // the broad phase against reciprocal rounding near a tangent.
    let pad = FRAG_MEET_MM + 0.01;
    let leaves: Vec<_> = placed
        .chunks(LEAF)
        .map(|points| {
            let mut bounds = Bounds::empty();
            for p in points {
                let mut d2 = 0.0;
                for k in 0..3 {
                    let v = f64::from(p[k]) - at[k];
                    d2 += v * v;
                    bounds.lo[k] = bounds.lo[k].min(v - pad);
                    bounds.hi[k] = bounds.hi[k].max(v + pad);
                }
                bounds.nearest2 = bounds.nearest2.min(d2);
            }
            bounds
        })
        .collect();
    let mut groups: Vec<_> = leaves
        .chunks(GROUP)
        .enumerate()
        .map(|(i, chunk)| {
            let mut bounds = Bounds::empty();
            for child in chunk {
                bounds.include(child);
            }
            (i, bounds)
        })
        .collect();
    // Visiting the nearest groups first usually finds a close hit early
    // when a grenade bursts on a belt. Only the minimum t is observed,
    // never which cell gave it. Directions and tied hits stay in order.
    groups.sort_unstable_by(|a, b| a.1.nearest2.total_cmp(&b.1.nearest2));
    let mut out: Vec<([f64; 3], f64)> = Vec::new();
    let mut cutoff = f64::MAX;
    for d in dirs {
        // (spent in the floor before it gets anywhere: down further than
        // the burst is above the floor)
        if d[1] < 0.0 {
            let to_floor = floor_mm / -d[1];
            if to_floor < near.min(FRAG_REACH_MM) * 0.5 {
                continue;
            }
        }
        // slab test against the bounds
        let (mut t0, mut t1) = (0.0f64, FRAG_REACH_MM);
        for k in 0..3 {
            if d[k].abs() < 1e-9 {
                if at[k] < lo[k] || at[k] > hi[k] {
                    t0 = f64::MAX;
                }
                continue;
            }
            let (a, b) = ((lo[k] - at[k]) / d[k], (hi[k] - at[k]) / d[k]);
            t0 = t0.max(a.min(b));
            t1 = t1.min(a.max(b));
        }
        if t0 > t1 {
            continue;
        }
        // An equal distance loses to an earlier direction. Reuse the
        // same conservative radius and slab tests as for an earlier cell.
        let mut best = cutoff;
        // Keep reciprocals finite even on a parallel axis. The largest
        // possible shift over 20 m is 2e-8 mm, well within the padding.
        let inv = d.map(|v| 1.0 / v.abs().max(1e-12).copysign(v));
        // t = w·d, q = w - d*t, so |w|² = |q|² + (2 - |d|²)*t².
        // For an earlier hit the centre must lie inside this squared
        // radius. Keep the padding and allow non-unit test directions.
        let factor = (2.0 - d.iter().map(|c| c * c).sum::<f64>()).max(0.0);
        let reach = best.min(FRAG_REACH_MM);
        let mut limit = reach * reach * factor + pad * pad;
        for &(i, ref group) in &groups {
            if group.nearest2 > limit {
                break;
            }
            if !group.crosses(inv, best.min(FRAG_REACH_MM)) {
                continue;
            }
            for (j, leaf) in leaves[i * GROUP..].iter().take(GROUP).enumerate() {
                if leaf.nearest2 > limit || !leaf.crosses(inv, best.min(FRAG_REACH_MM)) {
                    continue;
                }
                let start = (i * GROUP + j) * LEAF;
                for p in placed[start..].iter().take(LEAF) {
                    let w = [0, 1, 2].map(|k| f64::from(p[k]) - at[k]);
                    let t = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
                    if t <= 0.0 || t >= best || t > FRAG_REACH_MM {
                        continue;
                    }
                    let q = [0, 1, 2].map(|k| w[k] - d[k] * t);
                    if q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < FRAG_MEET_MM * FRAG_MEET_MM {
                        best = t;
                        limit = best * best * factor + pad * pad;
                    }
                }
            }
        }
        if best < cutoff && clear(*d, best) {
            if CAPPED {
                if out.len() == FRAG_HITS_CLOSE {
                    out.pop();
                }
                let pos = out.partition_point(|hit| hit.1 <= best);
                out.insert(pos, (*d, best));
                if out.len() == FRAG_HITS_CLOSE {
                    cutoff = out[FRAG_HITS_CLOSE - 1].1;
                }
            } else {
                out.push((*d, best));
            }
        }
    }
    if !CAPPED {
        out.sort_by(|a, b| a.1.total_cmp(&b.1));
    } else if out.first().is_some_and(|hit| hit.1 >= POINT_BLANK_MM) {
        out.truncate(FRAG_HITS);
    }
    out
}

/// A grenade's fragments from `at` (mm), thrown by `by` (0: none), strike
/// every body they meet. Returns the number of selected contacts settled.
pub fn fragments(db: &Db<Arena>, by: BodyId, at: [i32; 3], seed: u64, now_ms: u64) -> usize {
    fragments_in(&mut crate::strike::FragmentBatch::new(db), by, at, seed, now_ms)
}

fn fragments_in(batch: &mut crate::strike::FragmentBatch<'_>, by: BodyId, at: [i32; 3], seed: u64, now_ms: u64) -> usize {
    let db = batch.db();
    let dirs = directions(seed);
    let a = at.map(f64::from);
    // how far over the floor it burst (a ground column under it, else its own height)
    let floor_mm = {
        let b = crate::place::get();
        let mut top: Option<i32> = None;
        b.near_ids(at[0], at[2], at[0], at[2], |i| {
            if let Some(k) = b.block(i)
                && k[1] <= at[1] + 50
                && (0..3).step_by(2).all(|ax| at[ax] >= k[ax] && at[ax] < k[3 + ax])
            {
                top = Some(top.map_or(k[4], |t| t.max(k[4])));
            }
        });
        f64::from(at[1] - top.unwrap_or(at[1] - 60)).max(10.0)
    };
    let near: Vec<(BodyId, crate::schema::Stance)> = db
        .read(|r| -> fold3::Result<_> {
            let mut out = Vec::new();
            for body in crate::bodies::FIGHTERS {
                let Some(s) = r.stance.get(&body)? else { continue };
                if !r.bodies.contains(&body)? {
                    continue;
                }
                let d = ((0..3).map(|k| f64::from(s.pos_mm[k] - at[k]).powi(2)).sum::<f64>()).sqrt();
                if d < FRAG_REACH_MM + 2000.0 {
                    out.push((body, s));
                }
            }
            Ok(out)
        })
        .unwrap_or_default();
    let mut struck = 0;
    for (body, s) in near {
        if batch.spent(body, Wave::Fragments) {
            continue;
        }
        let pose = pose_of(body, &s);
        let Ok(placed) = db.read(|r| crate::pose::place(r, body, &pose)) else { continue };
        let pts: Vec<[f32; 3]> = placed.iter().map(|p| p.world_mm).collect();
        // (walls, floors and cover stop them: a room holds its grenade's fragments)
        let plan = crate::place::get();
        let hits = trace::<true>(a, &dirs, &pts, floor_mm, |d, t| {
            let n = ((t - 120.0) / 100.0).max(0.0) as usize;
            (0..n).all(|i| {
                let u = 60.0 + 100.0 * i as f64;
                !plan.solid([0, 1, 2].map(|k| (a[k] + d[k] * u) as i32))
            })
        });
        let n = hits.len();
        if n == 0 {
            continue;
        }
        // The count still denotes selected fragment contacts. They now
        // settle together, with one set of anatomy and armour per fighter.
        let shooter = if by == 0 { body } else { by };
        batch.series(|batch| match batch.field(shooter, body, pose, at, &hits, now_ms) {
            Ok(()) => struck += n,
            Err(e) => eprintln!("grenade: body {body} fragment field refused: {e}"),
        });
        println!("grenade: {n} fragments selected for body {body}");
    }
    struck
}

/// (The strike) A blow on body `body` written in `tx`: the grenades it sets
/// off, (item, where, mm): a worn one whose slot a contact on the hips
/// lands within [`HIT_CELLS`] of, and one primed in the hand when a hand
/// is reached. `contacts` are the voxels it reached (part, cell) with
/// where each lies in the world (mm).
pub fn hit_on_body(r: &ArenaRead<'_>, body: BodyId, contacts: &[(crate::schema::PartIx, [i16; 3], [f32; 3])]) -> fold3::Result<Vec<(ItemId, [i32; 3])>> {
    hit_on_belt(r, &Belt::read(r, body)?, contacts)
}

pub(crate) fn hit_on_belt(r: &ArenaRead<'_>, belt: &Belt, contacts: &[(crate::schema::PartIx, [i16; 3], [f32; 3])]) -> fold3::Result<Vec<(ItemId, [i32; 3])>> {
    use crate::anatomy::{LEFT_FINGERS, LEFT_HAND, RIGHT_FINGERS, RIGHT_HAND};
    let mut out = Vec::new();
    let v = f64::from(crate::voxels::VOXEL_MM);
    for &(slot, item) in &belt.worn {
        let Some((part, mm)) = slot_at(slot) else { continue };
        let at = mm.map(|c| (f64::from(c) / v).round() as i32);
        if let Some((_, _, w)) = contacts.iter().find(|(p, c, _)| {
            *p == part && (0..3).all(|k| (i32::from(c[k]) - at[k]).abs() <= HIT_CELLS)
        }) {
            out.push((item, w.map(|c| c as i32)));
        }
    }
    if let Some((item, l)) = belt.fuse(r)?
        && l.speed_mm_s != DROPPED
        && let Some((_, _, w)) = contacts.iter().find(|(p, _, _)| matches!(*p, LEFT_HAND | LEFT_FINGERS | RIGHT_HAND | RIGHT_FINGERS))
    {
        out.push((item, w.map(|c| c as i32)));
    }
    Ok(out)
}

/// mm a round's line may pass a worn grenade and hit it.
pub const GRAZE_MM: f64 = 45.0;

/// (The strike) A shot's line `path` (its tips, mm, as far as it went)
/// past body `body` posed by `bones`: the worn grenades it passes within
/// [`GRAZE_MM`] of (over armour or not), (item, where, mm).
pub fn grazed(r: &ArenaRead<'_>, body: BodyId, bones: &crate::strike::Bones, path: &[[f64; 3]]) -> fold3::Result<Vec<(ItemId, [i32; 3])>> {
    if path.len() < 2 {
        return Ok(Vec::new());
    }
    Ok(grazed_on_belt(&Belt::read(r, body)?, bones, path))
}

fn slot_world(slot: u8, bones: &crate::strike::Bones) -> Option<[f64; 3]> {
    let (part, mm) = slot_at(slot)?;
    let m = &bones[crate::rig::bone_of(part, 0)];
    let l = mm.map(f64::from);
    Some([0, 1, 2].map(|i| f64::from(m[i]) * l[0] + f64::from(m[4 + i]) * l[1] + f64::from(m[8 + i]) * l[2] + f64::from(m[12 + i])))
}

pub(crate) fn grazed_on_belt(belt: &Belt, bones: &crate::strike::Bones, path: &[[f64; 3]]) -> Vec<(ItemId, [i32; 3])> {
    let mut out = Vec::new();
    if path.len() < 2 || belt.worn.is_empty() {
        return out;
    }
    for &(slot, item) in &belt.worn {
        let Some(w) = slot_world(slot, bones) else { continue };
        let near = path.windows(2).any(|s| {
            let d = [0, 1, 2].map(|k| s[1][k] - s[0][k]);
            let dd = d.iter().map(|c| c * c).sum::<f64>();
            let t = if dd > 0.0 { ([0, 1, 2].map(|k| (w[k] - s[0][k]) * d[k]).iter().sum::<f64>() / dd).clamp(0.0, 1.0) } else { 0.0 };
            let q = [0, 1, 2].map(|k| s[0][k] + d[k] * t - w[k]);
            q.iter().map(|c| c * c).sum::<f64>().sqrt() < GRAZE_MM
        });
        if near {
            out.push((item, w.map(|c| c as i32)));
        }
    }
    out
}

/// Diminishing returns on repeatedly tearing apart the same corpse. This
/// lives in one fighter's scratch space for one chain, never on the body.
/// The crossing blow finishes in full, so this is a threshold, not a cap.
const BREAKUP_PIECES: usize = 12;

pub(crate) enum Wave {
    Fragments,
    Pressure,
}

#[derive(Default)]
pub(crate) struct Breakup {
    life: Option<(String, u64)>,
    pieces: usize,
    fragments: bool,
    pressure: bool,
}

impl Breakup {
    pub(crate) fn record(&mut self, life: Option<(String, u64)>, wave: Wave, pieces: usize) {
        if self.life != life {
            *self = Self { life, ..Self::default() };
        }
        self.pieces += pieces;
        match wave {
            Wave::Fragments => self.fragments = true,
            Wave::Pressure => self.pressure = true,
        }
    }

    pub(crate) fn spent(&self, db: &Db<Arena>, body: BodyId, wave: Wave) -> bool {
        // Always allow the first field and the first pressure blow, even
        // on an already dead fighter. Never suppress a possible cook-off.
        let repeated = match wave {
            Wave::Fragments => self.fragments,
            Wave::Pressure => self.pressure,
        };
        if !repeated || self.pieces < BREAKUP_PIECES {
            return false;
        }
        db.read(|r| -> fold3::Result<bool> {
            Ok(r.deaths.contains(&body)?
                && self.life == r.dm_seats.get(&body)?.map(|s| (s.who, s.life_ms))
                && !exposed(r, &Belt::read(r, body)?)?)
        }).unwrap_or(false)
    }
}

// A fainted fighter still takes full damage. A dropped fuse is no longer
// on the body, but remains eligible for its own cook-off.
fn exposed(r: &ArenaRead<'_>, belt: &Belt) -> fold3::Result<bool> {
    Ok(!belt.worn.is_empty() || belt.fuse(r)?.is_some_and(|(_, fuse)| fuse.speed_mm_s != DROPPED))
}

/// Capture working explosives on a dead fighter before the strike
/// detaches their supports. None means the fighter is alive and the
/// ordinary strike contacts will check the belt. Both use the same
/// tissue and armour solver.
pub(crate) fn corpse(
    r: &ArenaRead<'_>,
    body: BodyId,
    pose: &crate::pose::Pose,
    at: [i32; 3],
    hits: Option<&[([f64; 3], f64)]>,
) -> fold3::Result<Option<Vec<Trigger>>> {
    use crate::anatomy::{HIPS, LEFT_FINGERS, LEFT_HAND, RIGHT_FINGERS, RIGHT_HAND, TORSO};
    if r.deaths.get(&body)?.is_none() {
        return Ok(None);
    }
    let held = crate::items::held(r, crate::schema::Holder::Body(body))?;
    let belt = Belt::from_items(body, &held);
    if !exposed(r, &belt)? {
        return Ok(Some(Vec::new()));
    }
    let bones = crate::rig::matrices(pose);
    let placed = crate::pose::place_with(r, body, &bones)?;
    let cells = placed.iter().filter(|p| matches!(p.key.part, HIPS | TORSO | LEFT_FINGERS | LEFT_HAND | RIGHT_FINGERS | RIGHT_HAND));
    let contact = |p: &crate::pose::Placed| (p.key.part, [p.key.x, p.key.y, p.key.z], p.world_mm);
    let mut triggers: Vec<Trigger> = Vec::new();
    let mut record = |hit: (ItemId, [i32; 3])| -> fold3::Result<()> {
        if !triggers.iter().any(|t| t.item == hit.0)
            && let Some(t) = Trigger::capture(r, hit)?
        {
            triggers.push(t);
        }
        Ok(())
    };
    if let Some(hits) = hits {
        let start = at.map(f64::from);
        // The ordinary cover and first-body tests have already run. Intact
        // plates may shorten a graze, never extend one behind that hit.
        let mut stops: Vec<_> = hits.iter().map(|&(_, t)| t).collect();
        for (item, row) in held {
            if !matches!(row.at, Place::Armour { body: b, .. } if b == body) {
                continue;
            }
            for voxel in r.item_voxels.range((item, 0)..=(item, u16::MAX)) {
                let (_, v) = voxel?;
                let bone = crate::rig::bone_of(v.part, v.y);
                let w = crate::pose::cell_world(&bones[bone], v.x, v.y, v.z);
                let q = [0, 1, 2].map(|i| f64::from(w[i]) - start[i]);
                let norm = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
                for (&(d, _), stop) in hits.iter().zip(&mut stops) {
                    let t = q[0] * d[0] + q[1] * d[1] + q[2] * d[2];
                    if t > 0.0 && t < *stop && norm - t * t < FRAG_MEET_MM * FRAG_MEET_MM {
                        *stop = t;
                    }
                }
            }
        }
        for (&(d, t), stop) in hits.iter().zip(stops) {
            let end = [0, 1, 2].map(|i| start[i] + d[i] * stop);
            if stop == t {
                let contacts: Vec<_> = cells
                    .clone()
                    .filter(|p| {
                        let q = [0, 1, 2].map(|i| f64::from(p.world_mm[i]) - end[i]);
                        q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < FRAG_MEET_MM * FRAG_MEET_MM
                    })
                    .map(contact)
                    .collect();
                for hit in hit_on_belt(r, &belt, &contacts)? {
                    record(hit)?;
                }
            }
            for hit in grazed_on_belt(&belt, &bones, &[start, end]) {
                record(hit)?;
            }
        }
    } else if !placed.is_empty() {
        let c = [0, 1, 2].map(|i| placed.iter().map(|p| p.world_mm[i]).sum::<f32>() / placed.len() as f32);
        let (dx, dz) = (c[0] - at[0] as f32, c[2] - at[2] as f32);
        let len = dx.hypot(dz);
        let (x, z) = if len < 1.0 { (0.0, 1.0) } else { (dx / len, dz / len) };
        let depth = |w: [f32; 3]| (w[0] - c[0]) * x + (w[2] - c[2]) * z;
        let near = placed.iter().map(|p| depth(p.world_mm)).fold(0.0f32, f32::min);
        let half = (crate::fall::SLAB_HALF_MM + crate::voxels::VOXEL_MM / 2) as f32;
        let contacts: Vec<_> = cells
            .filter(|p| (p.world_mm[1] - c[1]).abs() <= half && depth(p.world_mm) - near <= crate::fall::DEPTH_MM as f32 - 5.0)
            .map(contact)
            .collect();
        for hit in hit_on_belt(r, &belt, &contacts)? {
            record(hit)?;
        }
    }
    if hits.is_none() {
        // The killing blow may have severed the very cells underneath
        // a still-equipped grenade. At contact range the pressure front
        // can strike the equipment itself, even on a missing hip.
        for &(slot, item) in &belt.worn {
            let Some(w) = slot_world(slot, &bones) else { continue };
            let distance2 = (0..3).map(|k| (w[k] - f64::from(at[k])).powi(2)).sum::<f64>();
            if distance2 <= f64::from(crate::fall::DEPTH_MM).powi(2) {
                record((item, w.map(|c| c as i32)))?;
            }
        }
    }
    Ok(Some(triggers))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};

    const T0: u64 = 1_000_000;

    #[test]
    fn belt_keeps_slot_then_item_order_and_the_first_primed_grenade() {
        let item = |weapon: &str, body, slot| ItemRow {
            weapon: weapon.into(),
            home: -1,
            at: Place::Belt { body, slot },
        };
        let belt = Belt::from_items(CLONE, &[
            (1, item(FRAG, CLONE, FIRST + 1)),
            (2, item(FRAG, CLONE, FIRST)),
            (3, item(FRAG, CLONE, FIRST)),
            (4, item(FRAG, PLAYER, FIRST)),
            (5, item(crate::bandage::ROLL, CLONE, FIRST)),
            (6, item(FRAG, CLONE, PRIMED)),
            (7, item(FRAG, CLONE, PRIMED)),
        ]);
        assert_eq!(belt.worn, vec![(FIRST, 2), (FIRST, 3), (FIRST + 1, 1)]);
        assert_eq!(belt.primed, Some(6));
    }

    fn mark_dead(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
        use crate::schema::{Cause, Contact, Death, NO_PART};
        tx.deaths.upsert(body, Death {
            attacker: PLAYER, weapon: FRAG_ROUND.into(), attack: "shot".into(),
            variant: "point".into(), cause: Cause::Heart, contact: Contact::Piercing,
            eye: false, at_ms: T0, part: NO_PART, inner: false, how: 0,
        })
    }

    #[test]
    fn breakup_only_skips_repeat_waves_on_the_same_dead_fighter() {
        use crate::schema::DmSeat;
        let db = crate::schema::memory();
        let seat = DmSeat { who: "first".into(), life_ms: 1, ..Default::default() };
        let life = Some((seat.who.clone(), seat.life_ms));
        db.write(|tx| tx.dm_seats.upsert(CLONE, seat.clone())).unwrap();
        let mut b = Breakup::default();
        b.record(life.clone(), Wave::Fragments, BREAKUP_PIECES - 1);
        db.write(|tx| mark_dead(tx, CLONE)).unwrap();
        assert!(!b.spent(&db, CLONE, Wave::Fragments));
        b.record(life.clone(), Wave::Fragments, 1);
        assert!(b.spent(&db, CLONE, Wave::Fragments));
        assert!(!b.spent(&db, CLONE, Wave::Pressure));
        b.record(life, Wave::Pressure, 0);
        assert!(b.spent(&db, CLONE, Wave::Pressure));
        assert!(!Breakup::default().spent(&db, CLONE, Wave::Fragments));

        db.write(|tx| { tx.deaths.remove(&CLONE)?; Ok(()) }).unwrap();
        assert!(!b.spent(&db, CLONE, Wave::Fragments));
        for next in [DmSeat { life_ms: 2, ..seat.clone() }, DmSeat { who: "other".into(), ..seat }] {
            db.write(|tx| {
                mark_dead(tx, CLONE)?;
                tx.dm_seats.upsert(CLONE, next.clone())
            }).unwrap();
            assert!(!b.spent(&db, CLONE, Wave::Pressure));
        }
        b.record(Some(("other".into(), 1)), Wave::Pressure, 1);
        assert!(!b.spent(&db, CLONE, Wave::Pressure));
    }

    #[test]
    fn a_shattered_corpse_still_checks_belt_and_primed_grenades() {
        let db = crate::schema::memory();
        db.write(|tx| {
            stock(tx, CLONE, 1)?;
            mark_dead(tx, CLONE)
        }).unwrap();
        let mut b = Breakup::default();
        b.record(None, Wave::Pressure, BREAKUP_PIECES);
        b.record(None, Wave::Fragments, 0);
        assert!(!b.spent(&db, CLONE, Wave::Pressure));
        let fuse = Loosed { by: CLONE, at_ms: T0, speed_mm_s: 0, from: [0; 3], vel: [0; 3] };
        db.write(|tx| {
            let mut item = tx.items.get(&ITEMS_FIRST)?.unwrap();
            item.at = Place::Belt { body: CLONE, slot: PRIMED };
            tx.items.upsert(ITEMS_FIRST, item)?;
            tx.loosed.upsert(ITEMS_FIRST, fuse)
        }).unwrap();
        assert!(!b.spent(&db, CLONE, Wave::Fragments));
        db.write(|tx| tx.loosed.upsert(ITEMS_FIRST, Loosed { speed_mm_s: DROPPED, ..fuse })).unwrap();
        assert!(b.spent(&db, CLONE, Wave::Fragments));
    }

    #[test]
    fn pressure_reaches_exposed_gear_on_a_missing_hip_only_at_contact_range() {
        let db = crate::schema::memory();
        let pose = crate::pose::Pose::rest([0; 3], 0);
        db.write(|tx| {
            stock(tx, CLONE, 1)?;
            mark_dead(tx, CLONE)
        }).unwrap();
        let w = slot_world(FIRST, &crate::rig::matrices(&pose)).unwrap().map(|x| x.round() as i32);
        let trigger = |d| db.read(|r| corpse(r, CLONE, &pose, [w[0] + d, w[1], w[2]], None)).unwrap().unwrap();
        assert_eq!(trigger(crate::fall::DEPTH_MM - 1)[0].item, ITEMS_FIRST);
        assert!(trigger(crate::fall::DEPTH_MM + 1).is_empty());

        // The parent sampled a living fighter. A child has killed
        // them and removed the entire body before pressure arrives.
        let s = crate::schema::Stance {
            pos_mm: [0; 3], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: crate::bodies::STANDING,
        };
        let mut batch = crate::strike::FragmentBatch::new(&db);
        let near = vec![(CLONE, s, 0)];
        assert_eq!(crate::blast::blows_in(&db, &near, w, T0, Some(&mut batch)), 1);
        assert!(db.read(|r| worn(r, CLONE)).unwrap().is_empty());
    }

    #[test]
    fn corpse_belt_has_a_pressure_contact_and_a_graze_stops_at_armour() {
        use crate::schema::{ItemVoxel, Tissue, VoxelKey, VoxelRow, VoxelState};
        let db = crate::schema::memory();
        let pose = crate::pose::Pose::rest([0; 3], 0);
        let part = crate::anatomy::HIPS;
        let key = VoxelKey { body: CLONE, part, x: -7, y: -1, z: 5 };
        db.write(|tx| {
            tx.voxels.upsert(key, VoxelRow { tissue: Tissue::Skin, state: VoxelState::Intact, mark: 0 })?;
            tx.down.upsert(CLONE, crate::blood::FAINT)?;
            stock(tx, CLONE, 1)
        }).unwrap();
        assert!(db.read(|r| corpse(r, CLONE, &pose, [0; 3], None)).unwrap().is_none());
        let w = db.read(|r| crate::pose::place(r, CLONE, &pose)).unwrap()[0].world_mm.map(|x| x.round() as i32);
        let at = [w[0], w[1], w[2] - 200];
        db.write(|tx| mark_dead(tx, CLONE)).unwrap();
        let sweep = |hits: Option<&[([f64; 3], f64)]>| db.read(|r| corpse(r, CLONE, &pose, at, hits)).unwrap().unwrap();
        let hits = [([0.0, 0.0, 1.0], 200.0); 2];
        assert_eq!(sweep(None)[0].item, ITEMS_FIRST);
        assert_eq!(sweep(Some(&hits)).len(), 1, "one contact despite a graze and two fragments");
        assert!(sweep(Some(&[([0.0, 0.0, 1.0], 100.0)])).is_empty(), "no graze beyond a nearer hit");
        db.write(|tx| {
            tx.items.upsert(10, ItemRow { weapon: "plate".into(), home: -1, at: Place::Armour { body: CLONE, piece: 0 } })?;
            tx.item_voxels.upsert((10, 0), ItemVoxel {
                part, x: -7, y: -1, z: 10, material: 0, purpose: 0, zone: 0, state: crate::items::WHOLE,
                mark: 0, rgb: [0; 3], matter: Vec::new(),
            })
        }).unwrap();
        assert!(sweep(Some(&hits)).is_empty(), "plate still screens the belt after death");
    }

    #[test]
    fn a_primed_hand_remains_exposed_only_until_the_grenade_drops() {
        use crate::schema::{Tissue, VoxelKey, VoxelRow, VoxelState};
        let db = crate::schema::memory();
        let pose = crate::pose::Pose::rest([0; 3], 0);
        let item = ITEMS_FIRST;
        let fuse = Loosed { by: CLONE, at_ms: T0, speed_mm_s: 0, from: [0; 3], vel: [0; 3] };
        db.write(|tx| {
            mark_dead(tx, CLONE)?;
            let hand = VoxelKey { body: CLONE, part: crate::anatomy::LEFT_HAND, x: 0, y: 0, z: 0 };
            tx.voxels.upsert(hand, VoxelRow { tissue: Tissue::Skin, state: VoxelState::Intact, mark: 0 })?;
            tx.items.upsert(item, ItemRow { weapon: FRAG.into(), home: -1, at: Place::Belt { body: CLONE, slot: PRIMED } })?;
            tx.loosed.upsert(item, fuse)
        }).unwrap();
        let hits = db.read(|r| corpse(r, CLONE, &pose, [0; 3], None)).unwrap().unwrap();
        assert_eq!(hits[0].item, item);
        db.write(|tx| tx.loosed.upsert(item, Loosed { speed_mm_s: DROPPED, ..fuse })).unwrap();
        assert!(db.read(|r| corpse(r, CLONE, &pose, [0; 3], None)).unwrap().unwrap().is_empty());
        let epoch = db.snapshot().epoch();
        chain(&db, None, hits, T0);
        assert_eq!(db.snapshot().epoch(), epoch);
        assert_eq!(db.read(|r| primed(r, CLONE)).unwrap().unwrap().1.speed_mm_s, DROPPED);
    }

    #[test]
    fn queued_contacts_cannot_consume_reassigned_or_restocked_items() {
        use crate::schema::DmSeat;
        let db = crate::schema::memory();
        let item = ITEMS_FIRST;
        let equip = |body, slot, life_ms| {
            db.write(|tx| {
                tx.dm_seats.upsert(body, DmSeat { who: "fighter".into(), life_ms, ..Default::default() })?;
                tx.items.upsert(item, ItemRow { weapon: FRAG.into(), home: -1, at: Place::Belt { body, slot } })
            }).unwrap();
        };
        equip(CLONE, FIRST, T0);
        for (body, slot, life) in [(CLONE, FIRST, T0 + 1), (CLONE, MORE_FIRST + MORE - 1, T0 + 1), (PLAYER, MORE_FIRST + MORE - 1, T0 + 1)] {
            let hit = db.read(|r| Trigger::capture(r, (item, [0; 3]))).unwrap().unwrap();
            equip(body, slot, life);
            let before = db.snapshot().epoch();
            chain(&db, None, vec![hit], T0 + 2);
            assert_eq!(db.snapshot().epoch(), before);
            assert_eq!(db.read(|r| worn(r, body)).unwrap(), [(slot, item)]);
        }
    }

    fn alive(db: &Db<Arena>, body: BodyId) -> bool {
        db.read(|r| crate::caps::read(r, body)).map(|(_, c)| c & (1 << crate::caps::ALIVE) != 0).unwrap()
    }

    #[test]
    fn a_grenade_worn_or_primed_bursts_and_kills() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db.write(|tx| {
            for (body, x) in [(PLAYER, 0), (CLONE, 8000)] {
                tx.stance.upsert(body, crate::schema::Stance { pos_mm: [x, 0, 3000], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })?;
            }
            stock(tx, PLAYER, START)
        })
        .unwrap();
        let w = db.read(|r| worn(r, PLAYER)).unwrap();
        assert_eq!(w.len(), 2);
        // pin out: it is in the hand; early, it will not cook off
        let item = prime(&db, PLAYER, T0).unwrap();
        assert!(db.read(|r| primed(r, PLAYER)).unwrap().is_some());
        assert!(cook_off(&db, PLAYER, T0 + 1000).is_err());
        let (_, struck) = cook_off(&db, PLAYER, T0 + COOK_MS).unwrap();
        assert!(struck >= 1, "the blast struck no one");
        assert!(db.read(|r| r.items.get(&item)).unwrap().is_none(), "the grenade is gone");
        println!("cooked off in the hand: alive {}", alive(&db, PLAYER));
        // a worn one set off on the clone's belt
        db.write(|tx| stock(tx, CLONE, START)).unwrap();
        let (_, on) = db.read(|r| worn(r, CLONE)).unwrap()[0];
        let at = db.read(|r| middle(r, CLONE)).unwrap().unwrap();
        set_off(&db, on, [at[0], at[1] - 100, at[2]], T0 + 5000).unwrap();
        println!("worn one burst: clone alive {}", alive(&db, CLONE));
    }

    /// What a burst does to a power-armoured fighter standing at `off` (mm
    /// from its feet, the burst `up` mm over the floor): alive, conscious,
    /// bodies the blast struck.
    fn burst_on_armoured(off: i32, up: i32) -> (bool, bool, usize) {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let kit = crate::kits::KITS.iter().find(|k| k.name == "slugger").unwrap();
        db.write(|tx| {
            crate::kits::arm(tx, CLONE, kit, &crate::build::DEFAULT)?;
            tx.stance.upsert(PLAYER, crate::schema::Stance { pos_mm: [-9000, 0, 3000], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })?;
            tx.stance.upsert(CLONE, crate::schema::Stance { pos_mm: [0, 0, 3000], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })?;
            stock(tx, PLAYER, START)
        })
        .unwrap();
        let (_, on) = db.read(|r| worn(r, PLAYER)).unwrap()[0];
        let t = std::time::Instant::now();
        let (_, struck) = set_off(&db, on, [off, up, 3000], T0).unwrap();
        println!("TIME burst {off} {up}: {:?}", t.elapsed());
        let (_, c) = db.read(|r| crate::caps::read(r, CLONE)).unwrap();
        (c & (1 << crate::caps::ALIVE) != 0, c & (1 << crate::caps::CONSCIOUS) != 0, struck)
    }

    /// (Ed, 2026-12-18: "when I throw one directly on an opponent,
    /// literally nothing happens") Burst against a power-armoured fighter's
    /// chest, it kills (the pellets the fragments were never got through).
    #[test]
    fn a_burst_on_power_armour_kills() {
        let (alive, _, _) = burst_on_armoured(0, 1200);
        assert!(!alive, "a grenade on the chest of power armour kills");
    }

    /// (A timing to read, not a check) A burst at a power-armoured
    /// fighter's feet on the Shellshock yard: how long the server takes.
    #[test]
    #[ignore]
    fn time_a_burst_on_the_yard() {
        let _here = crate::place::Here::set(crate::place::index_of("yard").unwrap());
        let b = crate::place::get();
        let (x, z) = (0, 0);
        let mut top = i32::MIN;
        b.near_ids(x, z, x, z, |i| {
            if let Some(k) = b.block(i) && k[4] < 3000 && (0..3).step_by(2).all(|ax| [x, 0, z][ax] >= k[ax] && [x, 0, z][ax] < k[3 + ax]) {
                top = top.max(k[4]);
            }
        });
        println!("yard floor at {top}");
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let kit = crate::kits::KITS.iter().find(|k| k.name == "slugger").unwrap();
        db.write(|tx| {
            crate::kits::arm(tx, CLONE, kit, &crate::build::DEFAULT)?;
            tx.stance.upsert(PLAYER, crate::schema::Stance { pos_mm: [-9000, top, 0], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })?;
            tx.stance.upsert(CLONE, crate::schema::Stance { pos_mm: [x, top, z + 500], yaw_mrad: 0, pitch_mrad: 0, roll_mrad: 0, posture: 0 })?;
            stock(tx, PLAYER, START)
        })
        .unwrap();
        let (_, on) = db.read(|r| worn(r, PLAYER)).unwrap()[0];
        let t = std::time::Instant::now();
        set_off(&db, on, [x, top + 100, z], T0).unwrap();
        println!("TIME yard burst: {:?}", t.elapsed());
    }

    #[test]
    fn grouped_fragments_match_an_exhaustive_scan() {
        // Symmetric cloud around the origin, with the floor beyond reach.
        // No ray can fail the original floor or whole-body bounds tests.
        let mut points = Vec::new();
        for x in -5..=5 {
            for y in -4..=4 {
                for z in -4..=4 {
                    points.push([(x * 20) as f32, (y * 20) as f32, (z * 20) as f32]);
                }
            }
        }
        // Include a partial group with the nearest2 hit for several rays.
        points.extend([[2.0, 0.0, 0.0], [0.0, -2.0, 0.0], [0.0, 2.0, 0.0]]);
        let mut dirs = directions(42);
        dirs.truncate(256);
        dirs.extend([[1.0, 0.0, -0.0], [0.0, -1.0, 0.0], [1e-15, 1.0, 0.0]]);
        let mut expected = Vec::new();
        for d in &dirs {
            let mut best = f64::MAX;
            for p in &points {
                let w = p.map(f64::from);
                let t = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
                if t <= 0.0 || t >= best || t > FRAG_REACH_MM {
                    continue;
                }
                let q = [0, 1, 2].map(|k| w[k] - d[k] * t);
                if q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < FRAG_MEET_MM * FRAG_MEET_MM {
                    best = t;
                }
            }
            if best < f64::MAX {
                expected.push((*d, best));
            }
        }
        expected.sort_by(|a, b| a.1.total_cmp(&b.1));
        for _ in 0..2 {
            assert_eq!(meets([0.0; 3], &dirs, &points, FRAG_REACH_MM), expected);
            points.reverse();
        }
    }

    #[test]
    fn capped_fragments_match_sort_then_cover_then_cap() {
        let at = [31000.0, 1200.0, -42000.0];
        let mut points = Vec::new();
        for x in -5..=5 {
            for y in -4..=4 {
                for z in -4..=4 {
                    points.push([31000.0 + (x * 20) as f32, 1200.0 + (y * 20) as f32, -42000.0 + (z * 20) as f32]);
                }
            }
        }
        let dirs = directions(69);
        let clear = |d: [f64; 3], t: f64| d[0] > 0.0 && t > 2.0;
        let all = meets(at, &dirs, &points, 60.0);
        let mut expected: Vec<_> = all.into_iter().filter(|&(d, t)| clear(d, t)).collect();
        assert!(expected.len() > FRAG_HITS_CLOSE);
        expected.truncate(FRAG_HITS_CLOSE);
        assert_eq!(trace::<true>(at, &dirs, &points, 60.0, clear), expected);
    }

    #[test]
    fn last_unblocked_ray_can_raise_the_cap_and_preserves_earlier_ties() {
        let x = [1.0, 0.0, 0.0];
        let z = [0.0, 0.0, 1.0];
        let close = [-1.0, 0.0, 0.0];
        let far = FRAG_REACH_MM as f32;
        let mut dirs: Vec<_> = [x, z].into_iter().cycle().take(FRAG_HITS_CLOSE * 2).collect();
        dirs.push(close);
        // All the initial rays tie at the inclusive maximum range. The
        // last ray can displace only the latest of the retained ties.
        let points = |d| [[far, 0.0, 0.0], [0.0, 0.0, far], [d, 0.0, 0.0]];
        let mut checked = 0;
        let hits = trace::<true>([0.0; 3], &dirs, &points(-1499.0), 60.0, |_, _| {
            checked += 1;
            true
        });
        assert_eq!(checked, FRAG_HITS_CLOSE + 1);
        assert_eq!(hits.len(), FRAG_HITS_CLOSE);
        assert_eq!(hits[0], (close, 1499.0));
        for (i, hit) in hits[1..].iter().enumerate() {
            assert_eq!(*hit, (dirs[i], FRAG_REACH_MM));
        }
        let edge = trace::<true>([0.0; 3], &dirs, &points(-1500.0), 60.0, |_, _| true);
        assert_eq!(edge.len(), FRAG_HITS);
        assert_eq!(edge[0], (close, POINT_BLANK_MM));
        let blocked = trace::<true>([0.0; 3], &dirs, &points(-1499.0), 60.0, |d, _| d != close);
        assert_eq!(blocked, hits[1..=FRAG_HITS]);
    }

    #[test]
    fn closer_projected_hits_can_come_from_farther_groups() {
        // The first group gives t=100. The next radii exceed 100,
        // but the voxels pass just inside the hit cylinder at t=99.
        let mut points = vec![[100.0, 0.0, 0.0]; LEAF * GROUP];
        points.extend(vec![[0.0, 0.0, 100.0]; LEAF * GROUP]);
        points.extend([[99.0, 15.99, 0.0], [0.0, 15.99, 99.0]]);
        let x = [1.0, 0.0, 0.0];
        let z = [0.0, 0.0, 1.0];
        for dirs in [[x, z], [z, x]] {
            assert_eq!(meets([0.0; 3], &dirs, &points, 60.0), vec![(dirs[0], 99.0), (dirs[1], 99.0)]);
        }
    }

    #[test]
    fn fragment_bounds_keep_strict_tangency_and_inclusive_reach() {
        let d = [0.0, 0.0, 1.0];
        let mut points = vec![[16.0, 0.0, 12.0]; LEAF * GROUP];
        points.push([0.0, 0.0, 20001.0]);
        assert!(meets([0.0; 3], &[d], &points, 60.0).is_empty());
        points.push([15.999, 0.0, 20000.0]);
        assert_eq!(meets([0.0; 3], &[d], &points, 60.0), vec![(d, FRAG_REACH_MM)]);
    }

    #[test]
    fn lying_flat_five_metres_off_dodges_most_fragments() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        let standing: Vec<[f32; 3]> = db
            .read(|r| crate::pose::place(r, CLONE, &crate::pose::Pose::rest([0, 0, 5000], 0)))
            .unwrap()
            .iter()
            .map(|p| p.world_mm)
            .collect();
        // the same body face down, its feet toward the burst, head away
        let z0 = standing.iter().map(|p| p[2]).fold(f32::MAX, f32::min);
        let prone: Vec<[f32; 3]> = standing.iter().map(|p| [p[0], p[2] - z0, 5000.0 + p[1]]).collect();
        let at = [0.0, 60.0, 0.0];
        let (mut up, mut down) = (0, 0);
        for seed in 0..20 {
            let dirs = directions(seed);
            up += meets(at, &dirs, &standing, 60.0).len();
            down += meets(at, &dirs, &prone, 60.0).len();
        }
        println!("fragments a burst at 5 m: standing {:.1}, prone {:.1}", up as f64 / 20.0, down as f64 / 20.0);
        assert!(down * 3 < up, "prone takes far fewer");
    }
}
