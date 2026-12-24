//! The ladder, slice 2 (docs/superpowers/specs/2026-12-08-ladder-design.md):
//! the loop in the ring. A bout ends when the opponent dies; the page
//! then asks to open your gate (`open`: the reprieve, and your body
//! regrows with its scars at once). E at the bell inside the square, by
//! your gate (the plan's `use bell bell gate-s`, `mech::use_thing`),
//! lowers your gate behind you; the page asks for the next opponent
//! (`spawn`, refused in the ring until the bell has rung), who stands in
//! its half behind its gate, which rises; once the page sees it inside the
//! square it asks to shut that gate (`shut`). The rung is how many
//! opponents have fallen, plus one, and each rung's opponent is made by
//! [`opponent`]: its kind, its figures, its suit.
//!
//! Only in the ring (`place::is_ring`): the field's respawn is as before.

use fold3::schema::Db;

use crate::build::Build;
use crate::schema::{Arena, ArenaRead, MechRow};

/// The gates' mechanisms in the ring's plan: yours (south) and the
/// opponent's (north).
pub const GATE_S: &str = "gate-s";
pub const GATE_N: &str = "gate-n";
/// mm/s a gate rises or lowers.
pub const GATE_MM_S: i64 = 1_500;
/// mm: the square's inner faces (inside is nearer the middle than this).
pub const SQUARE_MM: i32 = 12_000;
/// mm: a body is inside once its centre is this far in from the faces
/// (its hull clear of the gate).
const IN_MM: i32 = 600;
/// Points a win awards (spent by the opponent at once, by its kind's lean;
/// the player's terminal is slice 3).
pub const POINTS_PER_WIN: i32 = 3;
/// What one point buys: this share (per mille) of the slight body's
/// figure, on muscle, endurance or speed.
pub const STEP_PM: i32 = 40;

/// Whether feet at `p` (mm) are inside the square, clear of its gates.
/// (The gun range: the square's faces are the plan's, `place::square_mm`;
/// the range's lane is long in z.)
pub fn inside(p: [i32; 3]) -> bool {
    let [sx, sz] = crate::place::square_mm();
    let [mx, mz] = crate::place::ladder_middle_mm(); // (the Pit's, in the tower)
    (p[0] - mx).abs() < sx - IN_MM && (p[2] - mz).abs() < sz - IN_MM
}

/// Whether your gate's motion `row` says the bell has rung since the
/// opponent died at `died_ms`: the gate lowering, set after the death.
pub fn rung_for(row: &MechRow, died_ms: u64) -> bool {
    row.rate < 0 && row.since_ms >= died_ms
}

/// The rung the next (or the standing) opponent is on: the bouts behind
/// you, plus one. Each bout leaves a body piece (a corpse, or a spared
/// opponent waiting in its half: slice 5); one that came back took its
/// piece away, so the returns are counted with them.
pub fn rung(r: &ArenaRead<'_>) -> fold3::Result<u32> {
    let back = u32::try_from(r.tuning.get(&RETURNED.to_string())?.unwrap_or(0)).unwrap_or(0);
    Ok(crate::respawn::enemy_count(r)? + back + 1)
}

// The ladder, slice 5: mercy. A pleading opponent you leave alone for
// `SPARE_MS` (the page's watch) yields (`yield`): its gate rises and it
// walks out; once it is through (`spared`, from where it was last held)
// its gate lowers and the bout is over, a win as a kill is. At the next
// spawn it stays in its half, still (a body piece, as a corpse is), and
// waits; after 1 to 3 more rungs it comes back as that rung's opponent,
// the same body with its scars and lost parts, raised to the rung's
// figures and kit ([`returner`], [`bring_back`]).

/// ms the opponent yielded (its gate up for it), absent while it fights.
pub const YIELD: &str = "ladder.yield";
/// ms it went through its gate, spared; absent otherwise.
pub const SPARED: &str = "ladder.spared";
/// How many spared opponents have come back (their pieces gone).
pub const RETURNED: &str = "ladder.returned";
/// `ladder.wait.<piece>`: the rung a waiting spared body comes back on.
pub const WAIT: &str = "ladder.wait.";
/// A waiting piece's look (`ladder.look.<piece>`), kept from the clone
/// it was, so it comes back wearing it.
pub const LOOK: &str = "ladder.look.";
/// At most this many wait; one more and the longest waiting comes back next.
pub const WAITING_MAX: usize = 3;
/// mm past the square's face (north) a spared opponent is through its gate.
const THROUGH_MM: i32 = 1_500;

fn row(r: &ArenaRead<'_>, k: &str) -> fold3::Result<Option<i64>> {
    r.tuning.get(&k.to_string())
}

fn unset(tx: &mut crate::schema::ArenaWrite<'_>, k: &str) -> fold3::Result<()> {
    if tx.read().tuning.get(&k.to_string())?.is_some() {
        tx.tuning.remove(&k.to_string())?;
    }
    Ok(())
}

/// When the bout ended: the opponent's death, else when it was spared.
pub fn ended_at(r: &ArenaRead<'_>) -> fold3::Result<Option<u64>> {
    if let Some(d) = r.deaths.get(&crate::bodies::CLONE)? {
        return Ok(Some(d.at_ms));
    }
    Ok(row(r, SPARED)?.and_then(|ms| u64::try_from(ms).ok()))
}

/// The ladder's state for the page: 0 a bout on (or over by a death), 1
/// the opponent yielding, 2 spared.
pub fn state(r: &ArenaRead<'_>) -> fold3::Result<u8> {
    if r.deaths.get(&crate::bodies::CLONE)?.is_some() {
        return Ok(0);
    }
    Ok(if row(r, SPARED)?.is_some() { 2 } else if row(r, YIELD)?.is_some() { 1 } else { 0 })
}

/// `yield`: the opponent pleads and you have left it alone (the page
/// watched), so its gate rises for it.
pub fn yield_now(db: &Db<Arena>, now: u64) -> Result<(), String> {
    if !crate::place::has_ladder() {
        return Err("there are no gates here".into());
    }
    db.write(|tx| {
        let r = tx.read();
        if r.deaths.get(&crate::bodies::CLONE)?.is_some() || r.deaths.get(&crate::bodies::PLAYER)?.is_some() {
            return refuse("the bout is over".into());
        }
        if row(&r, YIELD)?.is_some() || row(&r, SPARED)?.is_some() {
            return refuse("it has yielded".into());
        }
        drop(r);
        tx.tuning.upsert(YIELD.to_string(), now as i64)?;
        crate::mech::drive(tx, GATE_N, true, GATE_MM_S, now)
    })
    .map_err(crate::matter::refusal)
}

/// `spared`: the yielded opponent, held last at `at`, is through its
/// gate, which lowers behind it: the bout is won.
pub fn spared(db: &Db<Arena>, at: Option<[i32; 3]>, now: u64) -> Result<(), String> {
    if !crate::place::has_ladder() {
        return Err("there are no gates here".into());
    }
    let Some(p) = at else { return Err("the opponent has not been seen".into()) };
    if p[2] - crate::place::ladder_middle_mm()[1] < crate::place::square_mm()[1] + THROUGH_MM {
        return Err("the opponent is not through its gate yet".into());
    }
    db.write(|tx| {
        let r = tx.read();
        if r.deaths.get(&crate::bodies::CLONE)?.is_some() {
            return refuse("the opponent is dead".into());
        }
        if row(&r, YIELD)?.is_none() {
            return refuse("it has not yielded".into());
        }
        drop(r);
        unset(tx, YIELD)?;
        tx.tuning.upsert(SPARED.to_string(), now as i64)?;
        crate::mech::drive(tx, GATE_N, false, GATE_MM_S, now)
    })
    .map_err(crate::matter::refusal)
}

/// The waiting spared bodies: (piece, the rung each comes back on), the
/// longest waiting (lowest id) first.
pub fn waiting(r: &ArenaRead<'_>) -> fold3::Result<Vec<(crate::schema::BodyId, u32)>> {
    let mut out = Vec::new();
    for row in r.tuning.iter() {
        let (k, v) = row?;
        if let Some(id) = k.strip_prefix(WAIT).and_then(|s| s.parse().ok()) {
            if r.pieces.get(&id)?.is_some() {
                out.push((id, u32::try_from(v).unwrap_or(0)));
            }
        }
    }
    out.sort_unstable();
    Ok(out)
}

/// Called by the spawn that leaves a spared opponent behind as piece
/// `id` on `rung`'s close: it waits, to come back 1 to 3 rungs on (from
/// `seed`); with more than [`WAITING_MAX`] waiting, the longest waiting
/// comes back on the very next rung.
pub fn wait(tx: &mut crate::schema::ArenaWrite<'_>, id: crate::schema::BodyId, rung: u32, seed: u64) -> fold3::Result<()> {
    let back = rung + 1 + (seed % 3) as u32;
    tx.tuning.upsert(format!("{WAIT}{id}"), i64::from(back))?;
    if let Some(look) = tx.read().tuning.get(&format!("body.{}.look", crate::bodies::CLONE))? {
        tx.tuning.upsert(format!("{LOOK}{id}"), look)?;
    }
    let all = waiting(&tx.read())?;
    if all.len() > WAITING_MAX
        && let Some(&(old, _)) = all.first()
    {
        tx.tuning.upsert(format!("{WAIT}{old}"), i64::from(rung + 1))?;
    }
    unset(tx, SPARED)?;
    unset(tx, YIELD)
}

/// (Slice 6) the run's kills and spares so far: every spare left a piece
/// that waits or came back (and a returner killed is a kill); a death not
/// yet laid as a corpse (the reprieve after a kill) is a kill too, and a
/// spare not yet laid a spare.
pub fn tally(r: &ArenaRead<'_>) -> fold3::Result<(u32, u32)> {
    let waits = waiting(r)?.len() as u32;
    let back = u32::try_from(row(r, RETURNED)?.unwrap_or(0)).unwrap_or(0);
    let pieces = crate::respawn::enemy_count(r)?;
    let dead = r.deaths.get(&crate::bodies::CLONE)?.is_some();
    let spared = !dead && row(r, SPARED)?.is_some();
    Ok((pieces.saturating_sub(waits) + u32::from(dead), waits + back + u32::from(spared)))
}

/// A spawn after a kill: any yield or spare left over is done with.
pub fn settle(tx: &mut crate::schema::ArenaWrite<'_>) -> fold3::Result<()> {
    unset(tx, SPARED)?;
    unset(tx, YIELD)
}

/// The spared body that comes back on `rung`, if one is due: the longest
/// waiting of those due; its kind and form.
pub fn returner(r: &ArenaRead<'_>, rung: u32) -> fold3::Result<Option<(crate::schema::BodyId, u8, u8)>> {
    for (id, back) in waiting(r)? {
        if back <= rung {
            let b = crate::build::of(r, id)?;
            return Ok(Some((id, b.kind, b.form)));
        }
    }
    Ok(None)
}

/// After the spawn of a returner: the new opponent takes on waiting piece
/// `id`'s body (its cells, paint, wounds: scars and lost parts), regrown
/// to its new figures; the piece goes.
pub fn bring_back(db: &Db<Arena>, id: crate::schema::BodyId) -> Result<(), String> {
    db.write(|tx| {
        crate::respawn::take_body(tx, id)?;
        unset(tx, &format!("{WAIT}{id}"))?;
        // (its look, as it left)
        if let Some(look) = tx.read().tuning.get(&format!("{LOOK}{id}"))? {
            tx.tuning.upsert(format!("body.{}.look", crate::bodies::CLONE), look)?;
            unset(tx, &format!("{LOOK}{id}"))?;
        }
        let n = tx.read().tuning.get(&RETURNED.to_string())?.unwrap_or(0);
        tx.tuning.upsert(RETURNED.to_string(), n + 1)
    })
    .map_err(crate::matter::refusal)
}

/// Whether the bell has rung for the dead opponent (the ring's spawn waits
/// for it). Off the ring, always.
pub fn ready(r: &ArenaRead<'_>) -> fold3::Result<bool> {
    if !crate::place::has_ladder() {
        return Ok(true);
    }
    let Some(ended) = ended_at(r)? else { return Ok(false) };
    Ok(crate::mech::row_named(r, GATE_S)?.is_some_and(|row| rung_for(&row, ended)))
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::matter::Refused(why)))
}

/// `open`: the opponent is down, so your gate rises for the reprieve and
/// your body re-forms and regrows (as the pause after a kill did when
/// the next one walked in). Refused off the ring and while it stands.
pub fn open(db: &Db<Arena>, now: u64) -> Result<(), String> {
    if !crate::place::has_ladder() {
        return Err("there are no gates here".into());
    }
    db.write(|tx| {
        if ended_at(&tx.read())?.is_none() {
            return refuse("the opponent still stands".into());
        }
        if tx.read().deaths.get(&crate::bodies::PLAYER)?.is_some() {
            return refuse("you are dead".into());
        }
        crate::mech::drive(tx, GATE_S, true, GATE_MM_S, now)?;
        // (slice 3: the win's points banked, once)
        award(tx)?;
        crate::growth::reform(tx, crate::bodies::PLAYER)?;
        crate::blood::stub_heal(tx, crate::bodies::PLAYER)?;
        Ok(())
    })
    .map_err(crate::matter::refusal)
}

/// `shut`: the opponent, held last at `at` (feet, mm), is inside the
/// square, so its gate lowers behind it.
pub fn shut(db: &Db<Arena>, at: Option<[i32; 3]>, now: u64) -> Result<(), String> {
    if !crate::place::has_ladder() {
        return Err("there are no gates here".into());
    }
    let Some(p) = at else { return Err("the opponent has not been seen".into()) };
    if !inside(p) {
        return Err("the opponent is not in the square yet".into());
    }
    db.write(|tx| {
        if tx.read().deaths.get(&crate::bodies::CLONE)?.is_some() {
            return refuse("the opponent is dead".into());
        }
        // (slice 5: its gate stays up for it while it walks out)
        if row(&tx.read(), YIELD)?.is_some() {
            return refuse("it has yielded".into());
        }
        crate::mech::drive(tx, GATE_N, false, GATE_MM_S, now)
    })
    .map_err(crate::matter::refusal)
}

/// The rows of your bank (the ladder, slice 3): the points banked and the
/// last win paid (the fallen count when it was).
pub const BANK: &str = "ladder.bank";
pub const PAID: &str = "ladder.paid";
/// mm: how near the terminal (its anchor) you spend from.
pub const TERMINAL_REACH_MM: i32 = 2_500;

/// Your banked points.
pub fn bank(r: &ArenaRead<'_>) -> fold3::Result<i64> {
    Ok(r.tuning.get(&BANK.to_string())?.unwrap_or(0))
}

/// The win the dead opponent was (its rung): its points banked once.
fn award(tx: &mut crate::schema::ArenaWrite<'_>) -> fold3::Result<()> {
    let r = tx.read();
    let win = i64::from(rung(&r)?);
    let paid = r.tuning.get(&PAID.to_string())?.unwrap_or(0);
    if win > paid {
        let b = bank(&r)?;
        tx.tuning.upsert(BANK.to_string(), b + i64::from(POINTS_PER_WIN) * (win - paid))?;
        tx.tuning.upsert(PAID.to_string(), win)?;
    }
    Ok(())
}

/// `R`: the bank emptied (a new run).
pub fn clear(tx: &mut crate::schema::ArenaWrite<'_>) -> fold3::Result<()> {
    for k in [BANK, PAID, YIELD, SPARED, RETURNED] {
        unset(tx, k)?;
    }
    let waits: Vec<String> = tx
        .read()
        .tuning
        .iter()
        .filter_map(|row| match row {
            Ok((k, _)) if k.starts_with(WAIT) || k.starts_with(LOOK) => Some(Ok(k)),
            Ok(_) => None,
            Err(e) => Some(Err(e)),
        })
        .collect::<fold3::Result<_>>()?;
    for k in waits {
        tx.tuning.remove(&k)?;
    }
    Ok(())
}

/// `spend <muscle> <endurance> <speed>`: points from your bank, each a
/// [`STEP_PM`] step of the slight body's figure on your base (outside
/// growth's caps), the body re-formed at once. From within
/// [`TERMINAL_REACH_MM`] of the terminal (`at`, where you were last held).
pub fn spend(db: &Db<Arena>, at: Option<[i32; 3]>, steps: [i32; 3]) -> Result<i64, String> {
    if !crate::place::has_ladder() {
        return Err("there is no terminal here".into());
    }
    let Some(t) = crate::place::get().anchor("terminal") else { return Err("there is no terminal here".into()) };
    let Some(p) = at else { return Err("you have not been seen".into()) };
    if (p[0] - t[0]).abs().max((p[2] - t[2]).abs()) > TERMINAL_REACH_MM {
        return Err("the terminal is out of reach".into());
    }
    if steps.iter().any(|&s| s < 0) || steps.iter().all(|&s| s == 0) {
        return Err("spend at least one point".into());
    }
    let want: i64 = steps.iter().map(|&s| i64::from(s)).sum();
    db.write(|tx| {
        let r = tx.read();
        if r.deaths.get(&crate::bodies::PLAYER)?.is_some() {
            return refuse("you are dead".into());
        }
        let have = bank(&r)?;
        if want > have {
            return refuse(format!("{want} points asked, {have} banked"));
        }
        drop(r);
        let s0 = slight();
        let add = [0, s0.muscle * STEP_PM / 1000 * steps[0], 0, s0.endurance * STEP_PM / 1000 * steps[1], s0.speed * STEP_PM / 1000 * steps[2]];
        crate::growth::raise_base(tx, crate::bodies::PLAYER, add)?;
        tx.tuning.upsert(BANK.to_string(), have - want)?;
        Ok(have - want)
    })
    .map_err(crate::matter::refusal)
}

/// Raises the opponent's gate (after a spawn in the ring).
pub fn let_in(db: &Db<Arena>, now: u64) -> Result<(), String> {
    db.write(|tx| crate::mech::drive(tx, GATE_N, true, GATE_MM_S, now)).map_err(crate::matter::refusal)
}

fn splitmix(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// The kinds a rung draws from (design 6): humans (men and women) on
/// rungs 1 to 3, orcs join from 4, the rest from 6; each at its
/// `spawn.<kind>` weight, as the field's draw.
pub fn kinds_at(rung: u32) -> &'static [u8] {
    use crate::creature::{AUTOMATON, HUMAN, ORC, SKELETON, UNDEAD};
    match rung {
        0..=3 => &[HUMAN],
        4..=5 => &[HUMAN, ORC],
        _ => &[HUMAN, ORC, UNDEAD, SKELETON, AUTOMATON],
    }
}

/// How a kind spends its points (design 7): (muscle, endurance, speed)
/// weights.
fn lean(kind: u8) -> [u64; 3] {
    use crate::creature::{AUTOMATON, ORC, SKELETON, UNDEAD};
    match kind {
        ORC | AUTOMATON => [2, 1, 1],
        SKELETON | UNDEAD => [1, 1, 2],
        _ => [1, 1, 1],
    }
}

/// The slight body's figures, which every run starts from.
pub fn slight() -> Build {
    crate::build::NAMED.iter().find(|(n, _)| *n == "slight").map(|(_, b)| *b).unwrap_or(crate::build::DEFAULT)
}

/// `base` with `points` spent by `kind`'s lean, each a [`STEP_PM`] step
/// of the slight body's figure, drawn from `seed`.
pub fn spent(base: Build, kind: u8, points: i32, seed: u64) -> Build {
    let s0 = slight();
    let w = lean(kind);
    let total: u64 = w.iter().sum();
    let mut s = seed ^ 0x4c41_4444_4552_0002;
    let mut b = base;
    for _ in 0..points.max(0) {
        let mut roll = splitmix(&mut s) % total;
        let mut pick = 0;
        for (i, wi) in w.iter().enumerate() {
            if roll < *wi {
                pick = i;
                break;
            }
            roll -= wi;
        }
        match pick {
            0 => b.muscle += s0.muscle * STEP_PM / 1000,
            1 => b.endurance += s0.endurance * STEP_PM / 1000,
            _ => b.speed += s0.speed * STEP_PM / 1000,
        }
    }
    b
}

/// The suit of a rung (design 6): none on rung 1; then about one more
/// kind of piece a rung, chosen by `seed`, up to all ten by rung 11; the
/// stuff climbing with the rung (cloth, mail from 4, light plate from 6,
/// heavy plate from 8), each kind at the rung's stuff or one below.
pub fn suit_at(rung: u32, seed: u64) -> [u8; crate::armour::PIECES] {
    use crate::armour::{CLOTH, HEAVY_PLATE, KINDS, LIGHT_PLATE, MAIL, NONE, PIECES};
    let mut out = [NONE; PIECES];
    let n = (rung.saturating_sub(1) as usize).min(KINDS.len());
    let top = match rung {
        0..=3 => CLOTH,
        4..=5 => MAIL,
        6..=7 => LIGHT_PLATE,
        _ => HEAVY_PLATE,
    };
    let mut s = seed ^ 0x4c41_4444_4552_0003;
    let mut order: Vec<usize> = (0..KINDS.len()).collect();
    for i in (1..order.len()).rev() {
        let j = (splitmix(&mut s) % (i as u64 + 1)) as usize;
        order.swap(i, j);
    }
    for &k in order.iter().take(n) {
        let stuff = if top > CLOTH && splitmix(&mut s) % 2 == 0 { top - 1 } else { top };
        for &piece in KINDS[k] {
            if crate::armour::spec(stuff, piece).is_some() {
                out[piece as usize] = stuff;
            }
        }
    }
    out
}

/// (The gun range, slice 1) The opponent's gun, the hand it is held in
/// grip (1 or 2 hands, at the right) and its suit, for `rung`
/// and the spawn's draw `seed`: a pistol on rung 1, a revolver on 2, then
/// any gun (the rifle, the carbine and the shotgun from rung 3); its suit
/// climbs as the ring's does ([`suit_at`]) and from rung 7 the stuff may
/// be power armour (always from rung 10), so the ceramic is met late.
pub fn range_kit(rung: u32, seed: u64) -> (&'static str, u8, [u8; crate::armour::PIECES], Option<&'static str>) {
    use crate::gun::{CARBINE, PISTOL, REVOLVER, RIFLE, SHOTGUN};
    let mut s = seed ^ 0x5241_4e47_4500_0001;
    let gun = match rung {
        0..=1 => PISTOL,
        2 => REVOLVER,
        _ => [PISTOL, REVOLVER, RIFLE, CARBINE, SHOTGUN][(splitmix(&mut s) % 5) as usize],
    };
    let grip = if gun == PISTOL || gun == REVOLVER { 1 } else { 2 };
    let mut suit = suit_at(rung, seed);
    let power = rung >= 10 || (rung >= 7 && splitmix(&mut s) % 3 == 0);
    // (shellshock's modern armour: where it would wear power armour, it
    // draws as a Shellshock bot does, tactical, response team or powered;
    // an outfit is worn in place of the suit)
    let mut outfit = None;
    if power {
        suit = [crate::armour::POWER; crate::armour::PIECES];
        outfit = crate::dm::bot_outfit(splitmix(&mut s));
        if outfit.is_some() {
            suit = [crate::armour::NONE; crate::armour::PIECES];
        }
    }
    (gun, grip, suit, outfit)
}

/// (The gun range, slice 1) In the range, a body still holding what a
/// fresh arena gives it (the player's broadsword, the clone's sword and
/// round shield: `bodies::SPAWN_HOLDS`) has them taken away (its racks
/// hang guns where they would go) and takes a loaded pistol instead, so every run starts with guns; anything
/// else held is left be. At the arena's setup and after `R`.
pub fn range_arm(db: &Db<Arena>) -> fold3::Result<()> {
    use crate::bodies::{CLONE, LEFT, PLAYER, RIGHT, SPAWN_HOLDS};
    if !crate::place::is_range() {
        return Ok(());
    }
    // (a transaction a body: `gun::arm` finds its next ids in what was
    // committed, so two guns in one would take the same)
    for body in [PLAYER, CLONE] {
        db.write(|tx| {
            let mut took = false;
            for hand in [RIGHT, LEFT] {
                let Some(item) = tx.holds.get(&(body, hand))? else { continue };
                if !SPAWN_HOLDS.iter().any(|((b, h), id)| *b == body && *h == hand && *id == item) {
                    continue;
                }
                if tx.items.get(&item)?.is_none() {
                    continue;
                }
                // (it goes: the range's racks hang guns in its home place,
                // and `R` makes it again)
                tx.holds.remove(&(body, hand))?;
                tx.items.remove(&item)?;
                crate::items::forget(tx, item)?;
                took = true;
            }
            let holds_gun = |tx: &crate::schema::ArenaWrite<'_>| -> fold3::Result<bool> {
                for hand in [LEFT, RIGHT] {
                    if let Some(item) = tx.holds.get(&(body, hand))? {
                        if tx.items.get(&item)?.is_some_and(|r| crate::gun::is_gun(&r.weapon)) {
                            return Ok(true);
                        }
                    }
                }
                Ok(false)
            };
            if took && !holds_gun(tx)? && tx.holds.get(&(body, RIGHT))?.is_none() {
                let gun = crate::gun::arm(tx, body, crate::gun::PISTOL, RIGHT)?;
                crate::bodies::set_grip(tx, body, gun, 1, RIGHT)?;
            }
            Ok(())
        })?;
        // (slice 2: its magazines, in a write of their own past the gun's ids)
        crate::gun::stock_held(db, body)?;
    }
    Ok(())
}

/// The opponent of `rung`, from the spawn's draw `seed`: its kind (from
/// [`kinds_at`], at their weights; `spawn.pin` still wins) and form (a
/// woman by `spawn.female_pm`), the slight body with the points of
/// `rung − 1` wins spent by its kind's lean ([`spent`]), held to what its
/// kind holds; and its suit ([`suit_at`]).
pub fn opponent(r: &ArenaRead<'_>, seed: u64, rung: u32) -> fold3::Result<(Build, [u8; crate::armour::PIECES])> {
    opponent_as(r, seed, rung, None)
}

/// [`opponent`], of the kind and form `make` when given (a returner's).
pub fn opponent_as(r: &ArenaRead<'_>, seed: u64, rung: u32, make: Option<(u8, u8)>) -> fold3::Result<(Build, [u8; crate::armour::PIECES])> {
    let pin = crate::tuning::value_in(r, "spawn.pin")? / 1000;
    let female_pm = crate::tuning::value_in(r, "spawn.female_pm")? / 1000;
    let allowed = kinds_at(rung);
    let mut weights = Vec::new();
    for (kind, key) in crate::creature::WEIGHTS {
        let w = if allowed.contains(&kind) { crate::tuning::value_in(r, key)? / 1000 } else { 0 };
        weights.push((kind, w));
    }
    let (kind, form) = match make {
        Some(m) => m,
        None => {
            let kind = crate::creature::kind_of(seed, pin, &weights);
            (kind, if crate::creature::row(kind).forms { crate::creature::form_of(seed, pin, female_pm) } else { crate::sculpt::MALE })
        }
    };
    let base = Build { kind, form, ..slight() };
    let build = crate::creature::held(spent(base, kind, POINTS_PER_WIN * rung.saturating_sub(1) as i32, seed));
    Ok((build, suit_at(rung, seed)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_range_arms_both_with_pistols_and_a_kit_keeps_the_clones() {
        let _here = crate::place::Here::set(crate::place::index_of("range").unwrap());
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        range_arm(&db).unwrap();
        let held = |body| db.read(|r| -> fold3::Result<Option<String>> {
            Ok(match r.holds.get(&(body, crate::bodies::RIGHT))? { Some(id) => r.items.get(&id)?.map(|i| i.weapon), None => None })
        }).unwrap();
        assert_eq!(held(crate::bodies::CLONE).as_deref(), Some(crate::gun::PISTOL));
        assert_eq!(held(crate::bodies::PLAYER).as_deref(), Some(crate::gun::PISTOL));
        crate::build::choose(&db, "slight", 0).unwrap();
        assert_eq!(held(crate::bodies::CLONE).as_deref(), Some(crate::gun::PISTOL), "after choose");
        crate::kits::choose(&db, 5, 1_000).unwrap();
        assert_eq!(held(crate::bodies::PLAYER).as_deref(), Some(crate::gun::RIFLE));
        assert_eq!(held(crate::bodies::CLONE).as_deref(), Some(crate::gun::PISTOL));
        // (slice 2: a rig of magazines; a reload empties nothing but changes one)
        crate::gun::stock_held(&db, crate::bodies::PLAYER).unwrap();
        let rig = |body| db.read(|r| crate::gun::rig_of(r, body)).unwrap();
        assert_eq!(rig(crate::bodies::CLONE).len(), usize::from(crate::gun::RIG_START));
        assert_eq!(rig(crate::bodies::PLAYER).len(), usize::from(crate::gun::RIG_START));
        let gun = db.read(|r| r.holds.get(&(crate::bodies::PLAYER, crate::bodies::RIGHT))).unwrap().unwrap();
        let rounds = |item| db.read(|r| crate::gun::rounds(r, item)).unwrap();
        let mag = usize::from(crate::gun::row(crate::gun::RIFLE).unwrap().mag);
        assert_eq!(rounds(gun).len(), mag, "the rifle's spares went to the rig");
        let shot: Vec<_> = rounds(gun).into_iter().take(3).map(|(_, id)| id).collect();
        db.write(|tx| { for id in &shot { tx.items.remove(id)?; } Ok(()) }).unwrap();
        crate::gun::reload_start(&db, crate::bodies::PLAYER, None, 100_000).unwrap();
        crate::gun::reload_done(&db, crate::bodies::PLAYER, None, 200_000).unwrap();
        assert_eq!(rounds(gun).len(), mag, "a full magazine in");
        let left: Vec<usize> = rig(crate::bodies::PLAYER).iter().map(|(_, id, _)| rounds(*id).len()).collect();
        assert_eq!(left.iter().filter(|&&n| n == mag - 3).count(), 1, "the old one back in its pouch: {left:?}");
        // (the range's racks: guns and magazines, no blades; a magazine
        // taken goes in the rig, and goes home when the crate changes the rig)
        let on = |place| db.write(|tx| crate::bodies::item_at(tx, &crate::schema::Place::Rack(place))).unwrap().map(|(id, row)| (id, row.weapon));
        assert_eq!(on(0).map(|(_, w)| w).as_deref(), Some(crate::gun::PISTOL));
        assert_eq!(on(4).map(|(_, w)| w).as_deref(), Some(crate::gun::SHOTGUN));
        assert_eq!(on(13).map(|(_, w)| w).as_deref(), Some(crate::gun::SHOTGUN), "mirrored");
        assert!(db.read(|r| r.items.iter().map(|row| row.map(|(_, i)| i.weapon)).collect::<fold3::Result<Vec<_>>>()).unwrap().iter().all(|w| w != "broadsword" && w != "bow"));
        let (loader, _) = on(68).unwrap();
        crate::rack::swap(&db, crate::bodies::PLAYER, crate::rack::Take::Rack(68), None, 300_000).unwrap();
        assert!(rig(crate::bodies::PLAYER).iter().any(|(_, id, w)| *id == loader && w == "speedloader"));
        assert_eq!(rounds(loader).len(), 6);
        db.write(|tx| crate::gun::restock(tx, crate::bodies::PLAYER)).unwrap();
        assert_eq!(on(68).map(|(id, _)| id), Some(loader), "home again with the rifle in hand");
    }

    #[test]
    fn rung_one_is_slight_and_bare_and_the_ladder_climbs() {
        let s = slight();
        assert_eq!(spent(s, 0, 0, 7), s);
        let up = spent(s, 0, 30, 7);
        assert!(up.muscle + up.endurance + up.speed > s.muscle + s.endurance + s.speed);
        assert!(suit_at(1, 7).iter().all(|&p| p == crate::armour::NONE));
        let worn = |rung| suit_at(rung, 7).iter().filter(|&&p| p != crate::armour::NONE).count();
        assert!(worn(4) > 0 && worn(10) > worn(4));
        assert_eq!(kinds_at(2), &[crate::creature::HUMAN]);
    }
}
