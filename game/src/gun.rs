//! Firearms (ranged, part 3, slice 1: the pistol and the round in a body;
//! the design is `docs/superpowers/specs/2026-12-07-ranged-part-3-design.md`,
//! section 6, after the bow's `2026-12-03-ranged-bow-design.md`, whose
//! flight, landing and hit it shares).
//!
//! - **The things.** A gun is an item of a weapon row with a [`GUNS`] row
//!   (its muzzle speed, magazine and cycle; data, not stored). Each gun
//!   carries its rounds as real items at `Place::Quiver { bow: gun, slot }`:
//!   slots `0..mag` are loaded, the slots after them its spare rounds (two
//!   more loads, carried with the gun), so the rounds go wherever the gun
//!   goes. Guns and rounds take ids from [`FIRST`] (above the torches' and
//!   pots'); the guns hang at rack places [`PLACES`].
//! - **Firing** ([`fire`]): the body holds the gun in a hand that grasps,
//!   is able, is not reloading, the gun has cycled (`cycle_ms` since its
//!   last shot) and the round is loaded. It leaves at the gun's speed along
//!   the look, plus the shooter's own motion (held to a run). It is
//!   `Place::Flying` with a `loosed` row, as an arrow: the browser flies
//!   it and reports what it meets; the server judges the hit as a strike
//!   with the round as the weapon (`crate::strike::apply_shot`).
//! - **Reloading** ([`reload_start`], [`reload_done`], [`reload_stop`]):
//!   E held with the gun in hand, `gun.reload_ms`; the spare rounds fill
//!   the empty loaded slots. The start is stamped in the body's `draws`
//!   row (as a draw or a wind-up is: one thing a body is busy with); the
//!   next shot's time is its `ready_ms`.
//! - A round fired is spent: where it comes to rest it stays
//!   (`Place::Stuck`), and is never fetched or fired again. `R` puts both
//!   guns home, loaded, with their spares ([`seed`]).

use fold3::schema::Db;

use crate::bodies::{self, CLONE, LEFT, PLAYER, RIGHT};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Draw, ItemId, ItemRow, Loosed, Place};

/// The pistol's weapon row.
pub const PISTOL: &str = "pistol";
/// The pistol's round's weapon row.
pub const ROUND: &str = "round";
/// The first id a gun or a round takes: the guns, then their rounds.
pub const FIRST: ItemId = 1 << 23;
/// The rack places of the guns: the player's and the clone's.
pub const PLACES: [u8; 2] = [58, 59];
/// The most the shooter's own motion may add to a round, mm/s (a run).
pub const RUN_MOST_MM_S: i64 = 8000;

/// A gun's own data, by its weapon row (data, not stored: [`GUNS`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GunRow {
    /// The round it fires (a weapon row).
    pub round: &'static str,
    /// The speed a round leaves the muzzle at, mm/s.
    pub speed_mm_s: i32,
    /// Rounds loaded.
    pub mag: u8,
    /// Spare rounds carried with it.
    pub spare: u8,
    /// The least time between two shots, ms.
    pub cycle_ms: i32,
    /// How hard a shot kicks the look up, mrad, for the default body
    /// with the gun in one hand (the browser's recoil; the server keeps
    /// it only to send it).
    pub kick_mrad: i32,
}

/// Every gun row: the pistol (a semi-automatic, one hand, fifteen 8 g
/// rounds at 360 m/s, a shot a press).
pub const GUNS: [(&str, GunRow); 1] = [(
    PISTOL,
    GunRow {
        round: ROUND,
        speed_mm_s: 360_000,
        mag: 15,
        spare: 30,
        cycle_ms: 120,
        kick_mrad: 60,
    },
)];

/// The gun row of weapon `weapon`, if it is a gun.
pub fn row(weapon: &str) -> Option<GunRow> {
    GUNS.iter().find(|(w, _)| *w == weapon).map(|(_, g)| *g)
}

/// Whether `weapon` is a gun.
pub fn is_gun(weapon: &str) -> bool {
    row(weapon).is_some()
}

/// Whether `weapon` is a round.
pub fn is_round(weapon: &str) -> bool {
    GUNS.iter().any(|(_, g)| g.round == weapon)
}

/// The `gun.*` knobs the server reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    /// ms to reload.
    pub reload_ms: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs { reload_ms: crate::tuning::value_in(r, "gun.reload_ms")? / 1000 })
    }
}

/// Every gun's and round's row as a fresh arena has them: the player's
/// gun at [`FIRST`] on place 58, the clone's at `FIRST + 1` on place 59,
/// each with its magazine loaded and its spares (the player's rounds
/// first, then the clone's).
pub fn spawn_rows() -> Vec<(ItemId, ItemRow)> {
    let mut out = Vec::new();
    let (weapon, g) = GUNS[0];
    for (i, place) in PLACES.into_iter().enumerate() {
        out.push((FIRST + i as ItemId, ItemRow { weapon: weapon.into(), home: i32::from(place), at: Place::Rack(place) }));
    }
    let per = ItemId::from(g.mag) + ItemId::from(g.spare);
    for i in 0..PLACES.len() {
        for slot in 0..(g.mag + g.spare) {
            out.push((
                FIRST + PLACES.len() as ItemId + i as ItemId * per + ItemId::from(slot),
                ItemRow { weapon: g.round.into(), home: -1, at: Place::Quiver { bow: FIRST + i as ItemId, slot } },
            ));
        }
    }
    out
}

/// Every gun and round as [`spawn_rows`] has them, and none other in their
/// ids (at the first spawn and at `R`). A row already right is not written
/// again.
pub fn seed(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    let want = spawn_rows();
    let have: Vec<ItemId> = tx.read().items.range(FIRST..).map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<_>>()?;
    for id in have {
        if !want.iter().any(|(w, _)| *w == id) {
            for key in [(PLAYER, LEFT), (PLAYER, RIGHT), (CLONE, LEFT), (CLONE, RIGHT)] {
                if tx.holds.get(&key)? == Some(id) {
                    tx.holds.remove(&key)?;
                }
            }
            tx.items.remove(&id)?;
            crate::items::forget(tx, id)?;
        }
    }
    for (id, row) in want {
        match tx.items.get(&id)? {
            Some(had) if had == row => {}
            Some(had) => {
                if let Place::Held { body, .. } = had.at {
                    for hand in [LEFT, RIGHT] {
                        if tx.holds.get(&(body, hand))? == Some(id) {
                            tx.holds.remove(&(body, hand))?;
                        }
                    }
                }
                tx.items.upsert(id, row.clone())?;
            }
            None => tx.items.upsert(id, row.clone())?,
        }
        crate::items::restore(tx, id, &row.weapon)?;
    }
    Ok(())
}

/// The gun `body` holds (in either hand: the right first), the hand, and
/// its row, read with this transaction's writes.
pub fn held(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<Option<(ItemId, u8, GunRow)>> {
    for hand in [RIGHT, LEFT] {
        if let Some(item) = tx.holds.get(&(body, hand))?
            && let Some(it) = tx.items.get(&item)?
            && let Some(g) = row(&it.weapon)
        {
            return Ok(Some((item, hand, g)));
        }
    }
    Ok(None)
}

/// The rounds in `gun`, (slot, round), by slot, as committed in `r`: the
/// loaded ones are those under its `mag`.
pub fn rounds(r: &ArenaRead<'_>, gun: ItemId) -> fold3::Result<Vec<(u8, ItemId)>> {
    let mut out = Vec::new();
    for row in r.items.range(FIRST..) {
        let (id, i) = row?;
        if let Place::Quiver { bow, slot } = i.at
            && bow == gun
        {
            out.push((slot, id));
        }
    }
    out.sort_unstable();
    Ok(out)
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(Refused(why)))
}

#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not fire: {e}"),
    }
}

/// Why `body` cannot fire or reload now with its gun in `hand`, if it
/// cannot: a fighter, alive and awake, that hand grasps, and it is not
/// knocked open, blocking, clashed, flinched, retching, moving an item or
/// mid-swing.
fn unable(r: &ArenaRead<'_>, body: BodyId, hand: u8, now_ms: u64) -> fold3::Result<Option<String>> {
    if body != PLAYER && body != CLONE {
        return Ok(Some(format!("body {body} is no fighter")));
    }
    let (_, held) = crate::caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(crate::caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(crate::caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    if !has(if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT }) {
        return Ok(Some("the gun's hand does not grasp".into()));
    }
    if let Some(g) = r.guards.get(&body)? {
        if now_ms < g.open_until_ms {
            return Ok(Some("opened".into()));
        }
        if g.since_ms != 0 {
            return Ok(Some("blocking".into()));
        }
    }
    if r.clashes.get(&body)?.is_some_and(|s| now_ms < s.until_ms) {
        return Ok(Some("clashed".into()));
    }
    if crate::pain::flinched(r, body, now_ms)? {
        return Ok(Some("flinched".into()));
    }
    if crate::organs::retching(r, body, now_ms)? {
        return Ok(Some("retching".into()));
    }
    if r.moves.get(&body)?.is_some_and(|m| now_ms < m.until_ms) {
        return Ok(Some("stowing or drawing".into()));
    }
    if crate::strike::recovered_at(r, body, now_ms)?.is_some_and(|t| now_ms < t) {
        return Ok(Some("mid-swing".into()));
    }
    Ok(None)
}

/// A shot as the browser asks it (`fire <body> <round> <from> <dir>
/// <velocity>`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fire {
    pub body: BodyId,
    pub round: ItemId,
    /// Where the round leaves from (the muzzle), mm.
    pub from: [i32; 3],
    /// The way it leaves (the look), a unit vector × 1000.
    pub dir: [i32; 3],
    /// The shooter's own velocity, mm/s.
    pub body_mm_s: [i32; 3],
}

/// `f.body` fires `f.round` at `now_ms`, as the module says. Returns the
/// round's speed as it leaves, mm/s.
pub fn fire(db: &Db<Arena>, f: &Fire, now_ms: u64) -> Result<i32, String> {
    let dl = f.dir.map(f64::from);
    let len = (dl[0] * dl[0] + dl[1] * dl[1] + dl[2] * dl[2]).sqrt();
    if !(900.0..=1100.0).contains(&len) {
        return Err("a shot's way is a unit vector × 1000".into());
    }
    if !crate::place::get().in_room(f.from, 500) {
        return Err("a shot is from inside the room".into());
    }
    db.write(|tx| {
        let Some((gun, hand, g)) = held(tx, f.body)? else {
            return refuse("not holding a gun".into());
        };
        let r = tx.read();
        if let Some(why) = unable(&r, f.body, hand, now_ms)? {
            return refuse(why);
        }
        let had = r.draws.get(&f.body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if had.since_ms != 0 {
            return refuse("reloading".into());
        }
        if now_ms < had.ready_ms {
            return refuse(format!("the gun fires again in {} ms", had.ready_ms - now_ms));
        }
        if !rounds(&r, gun)?.iter().any(|&(slot, id)| id == f.round && slot < g.mag) {
            return refuse(format!("round {} is not loaded", f.round));
        }
        let speed = f64::from(g.speed_mm_s);
        let mut own = f.body_mm_s.map(f64::from);
        let ol = (own[0] * own[0] + own[1] * own[1] + own[2] * own[2]).sqrt();
        if ol > RUN_MOST_MM_S as f64 {
            own = own.map(|c| c * RUN_MOST_MM_S as f64 / ol);
        }
        let vel: [i32; 3] = std::array::from_fn(|i| (dl[i] / len * speed + own[i]).round() as i32);
        let fv = vel.map(f64::from);
        let total = (fv[0] * fv[0] + fv[1] * fv[1] + fv[2] * fv[2]).sqrt().round() as i32;
        tx.loosed.upsert(f.round, Loosed { by: f.body, at_ms: now_ms, speed_mm_s: total, from: f.from, vel })?;
        bodies::move_item(tx, f.round, Place::Flying { by: f.body })?;
        let cycle = u64::try_from(g.cycle_ms.max(0)).unwrap_or(0);
        tx.draws.upsert(f.body, Draw { since_ms: 0, ready_ms: now_ms.saturating_add(cycle) })?;
        Ok(total)
    })
    .map_err(refusal)
}

/// `body` begins to reload the gun it holds at `now_ms`: it is able, has
/// spare rounds and room for them, and is not already drawing, winding up
/// or reloading.
pub fn reload_start(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some((gun, hand, g)) = held(tx, body)? else {
            return refuse("not holding a gun".into());
        };
        let r = tx.read();
        if let Some(why) = unable(&r, body, hand, now_ms)? {
            return refuse(why);
        }
        let have = rounds(&r, gun)?;
        let loaded = have.iter().filter(|(s, _)| *s < g.mag).count();
        if loaded >= usize::from(g.mag) {
            return refuse("the gun is full".into());
        }
        if !have.iter().any(|(s, _)| *s >= g.mag) {
            return refuse("no rounds left".into());
        }
        let had = r.draws.get(&body)?.unwrap_or(Draw { since_ms: 0, ready_ms: 0 });
        if had.since_ms != 0 {
            return refuse("busy".into());
        }
        tx.draws.upsert(body, Draw { since_ms: now_ms, ..had })
    })
    .map_err(refusal)
}

/// `body`'s reload is done at `now_ms` (`gun.reload_ms` after its start):
/// its spare rounds, by slot, fill the gun's empty loaded slots.
pub fn reload_done(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let Some((gun, _, g)) = held(tx, body)? else {
            return refuse("not holding a gun".into());
        };
        let r = tx.read();
        let Some(d) = r.draws.get(&body)?.filter(|d| d.since_ms != 0) else {
            return refuse("not reloading".into());
        };
        let k = Knobs::read(&r)?;
        let since = i64::try_from(now_ms.saturating_sub(d.since_ms)).unwrap_or(i64::MAX);
        if since < k.reload_ms {
            return refuse(format!("the reload is done in {} ms", k.reload_ms - since));
        }
        let have = rounds(&r, gun)?;
        let mut empty = (0..g.mag).filter(|s| !have.iter().any(|(h, _)| h == s));
        for &(slot, round) in have.iter().filter(|(s, _)| *s >= g.mag) {
            let Some(to) = empty.next() else { break };
            let _ = slot;
            if let Some(row) = tx.items.get(&round)? {
                tx.items.upsert(round, ItemRow { at: Place::Quiver { bow: gun, slot: to }, ..row })?;
            }
        }
        tx.draws.upsert(body, Draw { since_ms: 0, ..d })
    })
    .map_err(refusal)
}

/// `body` stops reloading (a blow, a press, letting E go). Nothing to stop
/// writes nothing.
pub fn reload_stop(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    db.write(|tx| {
        let Some(_) = held(tx, body)? else {
            return Ok(());
        };
        if let Some(d) = tx.read().draws.get(&body)?
            && d.since_ms != 0
        {
            tx.draws.upsert(body, Draw { since_ms: 0, ..d })?;
        }
        Ok(())
    })
    .map_err(refusal)
}

#[cfg(test)]
mod tests;
