//! Deathmatch, slice 2: extra fighters in one arena, beside the duel's
//! two (`docs/superpowers/specs/2026-12-09-deathmatch-design.md`).
//!
//! Body 1 is the page's own body and body 2 the duel's clone; bodies 3 up
//! to [`bodies::MAX_FIGHTERS`] are extra fighters, each the slight body in
//! a kit drawn at random, made by a `fighter` line (a test aid of the `
//! menu) and driven by the page's clone wiring as the clone is. A dead one
//! is laid down as a corpse (`corpse <body> <pose>`, as the clone's
//! `spawn` lays its own) and its id is free again; for now none is made
//! again. `fighter-off <body>` takes one away whole; `R` takes them all.

use std::collections::HashSet;

use fold3::schema::Db;

use crate::bodies::{self, CLONE, MAX_FIGHTERS};
use crate::pose::{self, Pose};
use crate::schema::{Arena, ArenaWrite, BodyId, Holder, ItemId, Place, Stance};

/// The most `fighter` and `corpse` lines one connection may
/// send in a second.
pub const PER_SECOND: u32 = 4;

/// The most `town` lines one connection may send in a second (a crowded
/// street walked through asks for several at once; the page keeps to about
/// half of this).
pub const TOWN_PER_SECOND: u32 = 12;

/// The most `fighter-off` lines: one refused leaves a body nobody has,
/// standing until the town is left, so there is room to spare.
pub const OFF_PER_SECOND: u32 = 24;

/// Clear height looked for above a spawn: the standing top there.
const STAND_CLEAR_MM: i32 = 2_000;

/// How far apart extra fighters stand round the clone's mark in a place
/// with no spawns (mm).
const ROUND_MM: i32 = 1_500;

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

fn said(e: fold3::Error, what: &str) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not {what}: {e}"),
    }
}

/// Whether `body` is an extra fighter's id (3 up to `MAX_FIGHTERS`).
pub fn is_extra(body: BodyId) -> bool {
    body > CLONE && body <= MAX_FIGHTERS
}

/// The kits an extra fighter is drawn from: every kit but a bow's (the
/// bow is the player's own, with its quiver: `kits::arm`).
fn kits() -> Vec<&'static crate::kits::Kit> {
    crate::kits::KITS.iter().filter(|k| !crate::kits::guns(k) && !k.right.is_some_and(|(w, _)| w == crate::shot::BOW || w == crate::shot::LONGBOW)).collect()
}

/// Where extra fighter `body` stands when made: one of the place's
/// `spawn-1`.. anchors (the hall's twelve), drawn from `seed` among those
/// no fighter stands within 2 m of, or the first; with none, round the
/// clone's mark. Feet mm and yaw mrad.
pub(crate) fn spot(tx: &ArenaWrite<'_>, body: BodyId, seed: u64) -> fold3::Result<([i32; 3], i32)> {
    let b = crate::place::get();
    let spawns: Vec<[i32; 4]> = (1..=99).map_while(|n| b.anchor(&format!("spawn-{n}"))).collect();
    let mut taken: Vec<[i32; 3]> = Vec::new();
    for other in bodies::FIGHTERS {
        if other != body
            && let Some(s) = tx.stance.get(&other)?
        {
            taken.push(s.pos_mm);
        }
    }
    let at = if spawns.is_empty() {
        let c = b.anchor("clone").unwrap_or([0, 0, 0, 0]);
        // round the clone's mark, a sixth of a turn a body
        let turn = f64::from(body as i32 - 2) * std::f64::consts::TAU / 6.0;
        let x = c[0] + (f64::from(ROUND_MM) * turn.cos()) as i32;
        let z = c[2] + (f64::from(ROUND_MM) * turn.sin()) as i32;
        [x, 0, z, c[3]]
    } else {
        let free: Vec<[i32; 4]> = spawns
            .iter()
            .copied()
            .filter(|s| taken.iter().all(|t| (i64::from(t[0] - s[0])).pow(2) + (i64::from(t[2] - s[2])).pow(2) > 2_000 * 2_000))
            .collect();
        let from = if free.is_empty() { &spawns } else { &free };
        from[(seed % from.len() as u64) as usize]
    };
    Ok(stand_at(at))
}

/// (Deathmatch, slice 5) Where a body made at anchor `at` (x, y, z, yaw)
/// stands: on the top there, held to the place. Feet mm and yaw mrad.
/// (The Tower's world: a floor of the Tower has a roof, a vault or the
/// floor above over its spawns, so the top is the one at the anchor's
/// height, a step's give either way; the highest a body fits on only when
/// nothing is within 3 m under the anchor.)
pub(crate) fn stand_at(at: [i32; 4]) -> ([i32; 3], i32) {
    let b = crate::place::get();
    let [x, y, z, yaw] = at;
    let top = b.ground_at(x, z, y + crate::place::STEP_MM).filter(|t| y - t <= 3000).unwrap_or_else(|| b.standing_top(x, z, STAND_CLEAR_MM));
    (crate::place::hold(b, [x, top, z], None, 0), yaw)
}

/// A `fighter` line: a new extra fighter on the first free id (3 up to
/// `MAX_FIGHTERS`), in one transaction: the slight body, a kit drawn from
/// `seed` (not the bow's), a full belt, standing at [`spot`]. Returns its
/// id and stance. Refused when every id has a body.
pub fn add(db: &Db<Arena>, seed: u64) -> Result<(BodyId, Stance), String> {
    db.write(|tx| {
        let r = tx.read();
        let mut free = None;
        for body in CLONE + 1..=MAX_FIGHTERS {
            if !r.bodies.contains(&body)? {
                free = Some(body);
                break;
            }
        }
        drop(r);
        let Some(body) = free else {
            return refuse(format!("{MAX_FIGHTERS} bodies already fight"));
        };
        let list = kits();
        let kit = list[(seed % list.len() as u64) as usize];
        let stance = make_in(tx, body, "fighter", &crate::ladder::slight(), kit, seed >> 8, None)?;
        Ok((body, stance))
    })
    .map_err(|e| said(e, "make a fighter"))
}

/// One of the Tower town's people to be made a full body (a `town` line).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Townsperson {
    /// A guard (mail, a spear and a shield) or not (empty-handed, bare
    /// under the clothes of its look).
    pub guard: bool,
    pub form: u8,
    /// Feet (mm) and yaw (mrad): where the page drew it.
    pub at: [i32; 4],
    /// Its look (`build::set_look`'s code), clothes with it.
    pub look: i64,
}

/// What a townsperson wears and holds as a full body: nothing.
const TOWNSFOLK: crate::kits::Kit = crate::kits::Kit { name: "townsfolk", armour: [crate::armour::NONE; crate::armour::PIECES], right: None, left: None, pack: false };

/// A town guard's: mail over head, neck, body and hips, a spear and a shield.
const GUARD: crate::kits::Kit = {
    use crate::armour::{MAIL as M, NONE as N};
    crate::kits::Kit { name: "guard", armour: [M, M, M, M, N, N, N, N, N, N, N, N, N, N, N, N], right: Some(("spear", 1)), left: Some("kite-shield"), pack: false }
};

/// A `town` line: one of the Tower town's people, drawn until now by the
/// page alone, made an extra fighter where it stands, in its own look, in
/// one transaction. Refused anywhere but in the tower, and when every id
/// has a body. The page drives it, as it does every extra fighter.
pub fn add_town(db: &Db<Arena>, who: Townsperson) -> Result<(BodyId, Stance), String> {
    if !crate::place::is_tower() {
        return Err("there is no town here".into());
    }
    if !(0..crate::build::LOOK_MAX).contains(&who.look) {
        return Err(format!("no look {}", who.look));
    }
    db.write(|tx| {
        let r = tx.read();
        let mut free = None;
        for body in CLONE + 1..=MAX_FIGHTERS {
            if !r.bodies.contains(&body)? {
                free = Some(body);
                break;
            }
        }
        drop(r);
        let Some(body) = free else {
            return refuse(format!("{MAX_FIGHTERS} bodies already stand"));
        };
        let (name, kit) = if who.guard { ("guard", &GUARD) } else { ("townsperson", &TOWNSFOLK) };
        let stance = make_in(tx, body, name, &crate::ladder::slight().in_form(who.form), kit, 0, Some(who.at))?;
        crate::build::look_in(tx, body, who.look)?;
        Ok((body, stance))
    })
    .map_err(|e| said(e, "make a townsperson"))
}

/// (Deathmatch, slice 3) Body `body` made in this transaction as `build`
/// named `name`, in kit `kit`, with a full belt, standing at [`spot`]
/// (drawn from `seed`), or at anchor `at` when given (deathmatch, slice 5:
/// the match's safest spawn): its stance. A human's body in the
/// deathmatch, or an extra fighter.
pub(crate) fn make_in(tx: &mut ArenaWrite<'_>, body: BodyId, name: &str, build: &crate::build::Build, kit: &crate::kits::Kit, seed: u64, at: Option<[i32; 4]>) -> fold3::Result<Stance> {
    bodies::remake(tx, body, name, build)?;
    crate::kits::arm(tx, body, kit, build)?;
    crate::bandage::stock(tx, body, crate::bandage::START)?;
    let (pos_mm, yaw_mrad) = match at {
        Some(a) => stand_at(a),
        None => spot(tx, body, seed)?,
    };
    let stance = Stance { pos_mm, yaw_mrad: Pose::rest(pos_mm, yaw_mrad).clamped().yaw_mrad, pitch_mrad: 0, roll_mrad: 0, posture: bodies::STANDING };
    tx.stance.upsert(body, stance.clone())?;
    Ok(stance)
}

/// Whether item place `at` is on `body` (held, worn, stowed, hung, on its
/// belt or back, its armour, lodged in it or carried by it).
fn on(at: &Place, body: BodyId) -> bool {
    match at {
        Place::Held { body: b, .. }
        | Place::Worn { body: b }
        | Place::Stowed { body: b }
        | Place::Belt { body: b, .. }
        | Place::Armour { body: b, .. }
        | Place::Lodged { body: b, .. }
        | Place::OnBack { body: b }
        | Place::Carried { body: b, .. }
        | Place::Hung { body: b, .. }
        | Place::Pocket { body: b, .. }
        // (its armour stand: `armour::dress` dresses it from one)
        | Place::Stand { body: b, .. } => *b == body,
        _ => false,
    }
}

/// Whether item place `at` is inside or with an item of `of` (in a pack,
/// a bow's quiver, a quiver with its bow, an arrow in a shield).
fn within(at: &Place, of: &HashSet<ItemId>) -> bool {
    match at {
        Place::InPack { pack: i, .. } | Place::Quiver { bow: i, .. } | Place::With { item: i } | Place::InShield { item: i, .. } => of.contains(i),
        _ => false,
    }
}

/// The items on `body` (and what is inside those), of `items`.
fn on_body(items: &[(ItemId, Place)], body: BodyId) -> HashSet<ItemId> {
    let mut gone: HashSet<ItemId> = items.iter().filter(|(_, at)| on(at, body)).map(|(k, _)| *k).collect();
    loop {
        let more: Vec<ItemId> = items.iter().filter(|(k, at)| !gone.contains(k) && within(at, &gone)).map(|(k, _)| *k).collect();
        if more.is_empty() {
            break;
        }
        gone.extend(more);
    }
    gone
}

/// Every row extra fighter `body` has, gone, with every item on it (and
/// what is inside those): its id free for the next. Nothing for a body
/// with no row.
///
/// (Deathmatch, corpse gear) The items are the ones on it with this
/// transaction's writes: `tx.read()` is the store as the transaction
/// began, so after [`lay_in`] moved the dead body's armour to its corpse
/// and its belongings to the floor, it still saw them on the body and
/// took them away. Found from the committed rows (nothing is put on a
/// body by a laying), then each looked at again as written now.
pub(crate) fn unmake(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let r = tx.read();
    if !r.bodies.contains(&body)? {
        return Ok(());
    }
    // (performance pass, slice 4: the committed items on it and inside
    // those, from the `held_by` view, not every item)
    let mut items: Vec<(ItemId, Place)> = crate::items::held(&r, Holder::Body(body))?.into_iter().map(|(k, i)| (k, i.at)).filter(|(_, at)| on(at, body)).collect();
    let mut next = 0;
    while next < items.len() {
        let of = items[next].0;
        for (k, i) in crate::items::held(&r, Holder::Item(of))? {
            if !items.iter().any(|(m, _)| *m == k) {
                items.push((k, i.at));
            }
        }
        next += 1;
    }
    let mut now = Vec::new();
    for id in on_body(&items, body) {
        if let Some(row) = tx.items.get(&id)? {
            now.push((id, row.at));
        }
    }
    // Each forget removes (item, voxel) keys in ascending order. Visit
    // the items in that order too. A lower key after a higher one makes
    // Fold3 remerge the growing pending run on each subsequent removal,
    // while a retiring bot still holds the match lock.
    let mut gone: Vec<_> = on_body(&now, body).into_iter().collect();
    gone.sort_unstable();
    for hand in [bodies::LEFT, bodies::RIGHT] {
        if r.holds.get(&(body, hand))?.is_some() {
            tx.holds.remove(&(body, hand))?;
        }
    }
    for id in gone {
        tx.items.remove(&id)?;
        crate::items::forget(tx, id)?;
    }
    clear_rows(tx, body)
}

/// [`unmake`]'s rows but not its items (for `R`, whose seed takes the
/// items back): its body's rows, its suit, stance, guard, clash, move,
/// make and figures.
pub(crate) fn clear_rows(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let r = tx.read();
    if r.suits.get(&body)?.is_some() {
        tx.suits.remove(&body)?;
    }
    if r.stance.get(&body)?.is_some() {
        tx.stance.remove(&body)?;
    }
    if r.guards.get(&body)?.is_some() {
        tx.guards.remove(&body)?;
    }
    if r.clashes.get(&body)?.is_some() {
        tx.clashes.remove(&body)?;
    }
    if r.moves.get(&body)?.is_some() {
        tx.moves.remove(&body)?;
    }
    drop(r);
    crate::growth::reset_life(tx, body)?;
    crate::build::write(tx, body, &crate::build::DEFAULT)?;
    bodies::unmake_rows(tx, body)?;
    if tx.profiles.get(&body)?.is_some() {
        tx.profiles.remove(&body)?;
    }
    Ok(())
}

/// A `fighter-off <body>` line: extra fighter `body` taken away whole
/// ([`unmake`]), in one transaction.
pub fn remove(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    if !is_extra(body) {
        return Err(format!("body {body} is no extra fighter"));
    }
    db.write(|tx| unmake(tx, body)).map_err(|e| said(e, "take the fighter away"))
}

/// A `corpse <body> <pose>` line: dead extra fighter `body` laid down
/// where it lies, as the clone's `spawn` lays its corpse: its voxels,
/// wounds, armour and arrows a loose body of kind `Body` drawn in `corpse`
/// (its pose as the page drew it), what it held, stowed or hung on the
/// floor beside it, its belt's rolls too; then [`unmake`]. One
/// transaction. Refused while it lives.
pub fn lay_down(db: &Db<Arena>, body: BodyId, corpse: &Pose, now_ms: u64) -> Result<(), String> {
    if !is_extra(body) {
        return Err(format!("body {body} is no extra fighter"));
    }
    pose::check(corpse)?;
    let corpse = corpse.clone().clamped();
    db.write(|tx| {
        let r = tx.read();
        if !r.bodies.contains(&body)? {
            return refuse(format!("body {body} is not here"));
        }
        if r.deaths.get(&body)?.is_none() {
            return refuse(format!("body {body} is alive"));
        }
        drop(r);
        lay_in(tx, body, &corpse, now_ms)
    })
    .map_err(|e| said(e, "lay the fighter down"))
}

/// Lay a corpse in the settled pose supplied by the page or the test aid.
pub(crate) fn lay_in(tx: &mut ArenaWrite<'_>, body: BodyId, corpse: &Pose, now_ms: u64) -> fold3::Result<()> {
    lay_with_rest(tx, body, corpse, now_ms, true)
}

/// A match can retire a fighter before its fall, including a bot at the
/// instant of death or a disconnected player. The last pose is the start
/// of that fall when its root is closer to vertical than horizontal.
/// Yaw leaves the vertical component of the root's up vector unchanged.
pub(crate) fn lay_in_match(tx: &mut ArenaWrite<'_>, body: BodyId, corpse: &Pose, now_ms: u64) -> fold3::Result<()> {
    let up = (f64::from(corpse.pitch_mrad) / 1000.0).cos() * (f64::from(corpse.roll_mrad) / 1000.0).cos();
    lay_with_rest(tx, body, corpse, now_ms, up.abs() <= std::f64::consts::FRAC_1_SQRT_2)
}

fn lay_with_rest(tx: &mut ArenaWrite<'_>, body: BodyId, corpse: &Pose, now_ms: u64, rested: bool) -> fold3::Result<()> {
    let corpse = corpse.clamped();
    let id = bodies::new_body(tx)?;
    crate::respawn::lay_corpse(tx, body, id, &corpse, now_ms, rested)?;
    crate::harms::move_to(tx, body, id)?;
    crate::armour::to_corpse(tx, body, id)?;
    crate::shot::to_corpse(tx, body, id)?;
    crate::respawn::drop_belongings(tx, body, &corpse, now_ms)?;
    unmake(tx, body)
}

/// (Deathmatch, slice 5) Body `body` laid down as a corpse in `corpse`
/// (when it stands) and made anew as [`make_in`] makes it: two
/// transactions, since in one the new body's views (its caps, its intact
/// counts) kept what was done to the old one. Its stance. (Rules as data,
/// slice 5: the match does this with its seat's rows,
/// `dm::lay_and_seat`; this one is its tests'.)
#[cfg(test)]
#[allow(clippy::too_many_arguments)]
pub(crate) fn lay_and_make(db: &Db<Arena>, body: BodyId, corpse: &Pose, now_ms: u64, name: &str, build: &crate::build::Build, kit: &crate::kits::Kit, seed: u64, at: Option<[i32; 4]>) -> fold3::Result<Stance> {
    db.write(|tx| if tx.read().bodies.contains(&body)? { lay_in(tx, body, corpse, now_ms) } else { Ok(()) })?;
    db.write(|tx| make_in(tx, body, name, build, kit, seed, at))
}

/// The most corpses one `corpses` line lays down.
pub const STREW_MAX: u32 = 60;

/// The id a strewn corpse is made on before it is laid down: past every
/// fighter's (up to 16) and the bots' host's own ghost (99), never a seat's.
const STREW_BODY: BodyId = 98;

/// (Deathmatch, slice 6) A `corpses <n>` line, a test aid to measure what
/// lying bodies cost: `n` corpses (at most [`STREW_MAX`]) strewn over the
/// place within 15 m of its middle, each a slight body in a kit drawn from
/// `seed`, made on a spare id and laid down at once lying (it settles
/// where it lies), as [`lay_in`] lays one. Two transactions per corpse,
/// [`STREW_GAP`] after each.
pub fn strew(db: &Db<Arena>, n: u32, seed: u64) -> Result<u32, String> {
    let b = crate::place::get();
    let list = kits();
    let mut s = seed;
    let mut made = 0;
    for _ in 0..n.min(STREW_MAX) {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let x = ((s >> 33) % 30_000) as i32 - 15_000;
        let z = ((s >> 13) % 30_000) as i32 - 15_000;
        let yaw = ((s >> 45) % 6_283) as i32 - 3_141;
        let kit = list[((s >> 7) % list.len() as u64) as usize];
        let at = [x, b.standing_top(x, z, STAND_CLEAR_MM), z, yaw];
        // made, then laid down, in two transactions: a transaction reads
        // what was committed before it, so in one the corpse found no voxels
        let stance = db.write(|tx| make_in(tx, STREW_BODY, "corpse", &crate::ladder::slight(), kit, s >> 8, Some(at))).map_err(|e| said(e, "make a corpse"))?;
        // lying on its back or its front (turned about its feet, a little
        // over the floor), as a body falls dead, not standing
        let lying = Pose { lift_mm: 150, pitch_mrad: if s & 1 == 0 { 1571 } else { -1571 }, ..Pose::rest(stance.pos_mm, stance.yaw_mrad) };
        std::thread::sleep(STREW_GAP);
        db.write(|tx| lay_in(tx, STREW_BODY, &lying, crate::dm::now_ms())).map_err(|e| said(e, "lay a corpse down"))?;
        std::thread::sleep(STREW_GAP);
        made += 1;
    }
    Ok(made)
}

/// (Deathmatch fix-ups 2) How long [`strew`] lets the store go between
/// its transactions. Each holds the store's one writer for most of a
/// second; taken back at once, the next was had before any other
/// connection's write, and the pages waited the whole strew (16 s for 25):
/// the bots' lines then came in a heap and were told "slow down".
const STREW_GAP: std::time::Duration = std::time::Duration::from_millis(15);

/// (Deathmatch fix-ups 2) [`strew`] on a thread of its own, so the page
/// that asked goes on being heard while the corpses are laid; one strew
/// at a time (each makes its corpses on the one spare id). What failed
/// is said in the server's log.
pub fn strew_apart(db: std::sync::Arc<Db<Arena>>, n: u32, seed: u64) {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    crate::place::spawn(move || {
        let _one = ONE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Err(e) = strew(&db, n, seed) {
            eprintln!("corpses: {e}");
        }
    });
}

/// The `fighter` reply: `fighter <body> <x> <y> <z> <yaw>` (feet mm, yaw
/// mrad), to the page that asked.
pub fn line(body: BodyId, s: &Stance) -> String {
    format!("fighter\n{body} {} {} {} {}", s.pos_mm[0], s.pos_mm[1], s.pos_mm[2], s.yaw_mrad)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema;

    #[test]
    fn removing_a_dressed_fighter_publishes_just_its_gear_in_one_commit() {
        use crate::armour;
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let gear = || db.read(|r| (
            r.items.iter().map(Result::unwrap).collect::<Vec<_>>(),
            r.item_voxels.iter().map(Result::unwrap).collect::<Vec<_>>(),
        ));
        let before = gear();
        let (body, _) = add(&db, 7).unwrap();
        db.write(|tx| {
            armour::set_suit(tx, body, armour::whole(armour::POWER))?;
            Ok(())
        }).unwrap();
        let dressed = gear();
        let (items, cells) = db.read(|r| (r.items.subscribe(), r.item_voxels.subscribe()));
        remove(&db, body).unwrap();
        assert!(gear() == before, "another fighter's gear changed");
        let lost = items.try_recv().unwrap().unwrap();
        let edits = cells.try_recv().unwrap().unwrap();
        assert_eq!(lost.epoch, edits.epoch);
        assert_eq!(edits.epoch, db.snapshot().epoch());
        assert!(items.try_recv().unwrap().is_none() && cells.try_recv().unwrap().is_none());
        assert!(lost.changes.len() > 1 && !edits.changes.is_empty());
        assert_eq!(lost.changes.len(), dressed.0.len() - before.0.len());
        assert_eq!(edits.changes.len(), dressed.1.len() - before.1.len());
        assert!(lost.changes.windows(2).all(|w| w[0].0 < w[1].0));
        assert!(edits.changes.windows(2).all(|w| w[0].0 < w[1].0));
        for ((item, _), change) in edits.changes {
            assert!(change.before().is_some() && change.after().is_none());
            assert!(lost.changes.binary_search_by_key(&item, |(id, _)| *id).is_ok());
        }
    }

    #[test]
    fn extra_fighters_come_on_free_ids_and_go_whole() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let before = db.read(|r| r.items.iter().count());
        let (a, _) = add(&db, 7).unwrap();
        let (b, _) = add(&db, 8).unwrap();
        assert_eq!((a, b), (3, 4));
        db.read(|r| -> fold3::Result<()> {
            assert_eq!(bodies::fighters(r)?, vec![bodies::PLAYER, CLONE, 3, 4]);
            assert!(r.holds.get(&(3, bodies::RIGHT))?.is_some(), "it holds its kit's weapon");
            Ok(())
        })
        .unwrap();
        for _ in 5..=MAX_FIGHTERS {
            add(&db, 1).unwrap();
        }
        assert!(add(&db, 1).is_err(), "MAX_FIGHTERS at most");
        for body in 3..=MAX_FIGHTERS {
            remove(&db, body).unwrap();
        }
        db.read(|r| -> fold3::Result<()> {
            assert_eq!(bodies::fighters(r)?, vec![bodies::PLAYER, CLONE]);
            assert_eq!(r.items.iter().count(), before, "its items went with it");
            assert!(r.voxels.iter().all(|row| row.is_ok_and(|(k, _)| k.body != 3)));
            Ok(())
        })
        .unwrap();
        assert_eq!(add(&db, 2).unwrap().0, 3, "its id is free again");
        assert!(remove(&db, CLONE).is_err(), "the clone is the duel's");
    }

    #[test]
    fn a_body_laid_down_and_made_anew_is_whole() {
        // (deathmatch, slice 5: a respawn. In one transaction the new body's
        // views kept the old one's harm: fold3 reported to the owner)
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let (a, _) = add(&db, 7).unwrap();
        let whole = db.read(|r| crate::caps::read(r, a)).unwrap();
        db.write(|tx| {
            let keys: Vec<_> = tx.read().voxels.iter().filter_map(|r| r.ok()).filter(|(k, _)| k.body == a).collect();
            for (k, mut v) in keys.into_iter().step_by(2) {
                v.state = crate::schema::VoxelState::Crushed;
                tx.voxels.upsert(k, v)?;
            }
            tx.down.upsert(a, crate::blood::DEAD)
        })
        .unwrap();
        let kit = crate::kits::KITS[0];
        lay_and_make(&db, a, &Pose::rest([0, 0, 0], 0), 5, "again", &crate::ladder::slight(), &kit, 3, None).unwrap();
        let after = db.read(|r| crate::caps::read(r, a)).unwrap();
        let lungs = db.read(|r| crate::session::lungs_pm(r, a)).unwrap();
        assert_eq!((after, lungs), (whole, 1000));
    }

    #[test]
    fn a_laid_fighters_items_survive() {
        // (corpse gear: as the duel's corpse, its armour stays on it and
        // its other gear lies by it; none of it is taken away)
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let (a, _) = add(&db, 7).unwrap();
        // (the pieces on its armour stand are the stand's, not its gear:
        // they go with the body, as before)
        let (count, mine, stand, worn, shaped) = db
            .read(|r| -> fold3::Result<_> {
                let all: Vec<(ItemId, Place)> = r.items.iter().map(|row| row.map(|(k, i)| (k, i.at))).collect::<fold3::Result<_>>()?;
                let worn = all.iter().filter(|(_, at)| matches!(at, Place::Armour { body, .. } if *body == a)).count();
                let stand: HashSet<ItemId> = all.iter().filter(|(_, at)| matches!(at, Place::Stand { body, .. } if *body == a)).map(|(k, _)| *k).collect();
                let mine: Vec<ItemId> = on_body(&all, a).into_iter().filter(|k| !stand.contains(k)).collect();
                let shaped: HashSet<ItemId> = mine.iter().copied().filter(|id| r.item_voxels.range((*id, 0)..=(*id, u16::MAX)).next().is_some()).collect();
                Ok((all.len(), mine, stand, worn, shaped))
            })
            .unwrap();
        assert!(worn > 0 && mine.len() > worn, "a kit with armour and gear: {worn} of {}", mine.len());
        db.write(|tx| lay_in(tx, a, &Pose::rest([1500, 200, 2500], 700), 5)).unwrap();
        db.read(|r| -> fold3::Result<()> {
            assert_eq!(r.items.iter().count(), count - stand.len(), "no item went but its stand's");
            let corpse = r.pieces.iter().filter_map(|row| row.ok()).find(|(_, p)| p.origin == a && p.kind == crate::schema::Kind::Body).unwrap().0;
            let mut on_corpse = 0;
            for id in &mine {
                let at = r.items.get(id)?.unwrap().at;
                assert!(!on(&at, a), "item {id} left on the gone body: {at:?}");
                if matches!(at, Place::Armour { body, .. } if body == corpse) {
                    on_corpse += 1;
                }
                assert_eq!(r.item_voxels.range((*id, 0)..=(*id, u16::MAX)).next().is_some(), shaped.contains(id), "item {id} keeps its voxels");
            }
            assert_eq!(on_corpse, worn, "its armour is on its corpse");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn a_dead_extra_fighter_is_laid_down_as_a_corpse() {
        use crate::schema::{Cause, Contact, Death};
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let (a, _) = add(&db, 7).unwrap();
        let pose = Pose::rest([1500, 200, 2500], 700);
        assert!(lay_down(&db, a, &pose, 5).is_err(), "only a dead one");
        db.write(|tx| {
            tx.deaths.upsert(
                a,
                Death {
                    attacker: bodies::PLAYER,
                    weapon: "broadsword".into(),
                    attack: "heavy".into(),
                    variant: "stab".into(),
                    cause: Cause::Heart,
                    contact: Contact::Edged,
                    eye: false,
                    at_ms: 1,
                    part: crate::schema::NO_PART,
                    inner: false,
                    how: 0,
                },
            )
        })
        .unwrap();
        lay_down(&db, a, &pose, 5).unwrap();
        db.read(|r| -> fold3::Result<()> {
            assert!(!r.bodies.contains(&a)?, "its body is gone");
            assert!(r.deaths.get(&a)?.is_none());
            let corpses: Vec<_> = r.pieces.iter().filter_map(|row| row.ok()).filter(|(_, p)| p.origin == a && p.kind == crate::schema::Kind::Body).collect();
            assert_eq!(corpses.len(), 1, "one corpse of it");
            assert!(r.bodies.contains(&corpses[0].0)?, "the corpse is a body");
            Ok(())
        })
        .unwrap();
    }
}
