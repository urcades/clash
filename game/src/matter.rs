//! The arena (project 10), slices 4 and 5: weapons meet matter, and
//! pieces fall.
//!
//! - **A block takes a meeting by its material** (the plan's `matter`
//!   rows, [`crate::place::Matter`]). A weapon's meeting with the place (a
//!   `stone` line naming the block it met, `crate::stone`) or a thrown
//!   thing's (a `meets` line, [`thing_meets`]) brings a force, the force
//!   model's, as a clash's blow is. The block's row says what force takes
//!   it one level for each 100 mm of its depth along the blow (the block's
//!   size across the face it was met on), by an edge, a blunt face or a
//!   point; the meeting takes it `force / that` levels ([`levels`]), up to
//!   the row's most. Level 1 to 3 is marked (chipped, cracked, cut into);
//!   [`BlockState::GONE`] is knocked out or cut through: no longer there.
//!   The ground's columns never go. One transaction per meeting; the
//!   result is the `place_changes` table, which both pages are sent.
//! - **What is left joined to nothing grounded falls** ([`settle`]). When
//!   a block goes, each block that touched it is followed through the
//!   blocks that touch or overlap it; one that reaches a block standing
//!   on the ground (touching a ground column, or built at or under the
//!   floor's level and never fallen) is held. What does not is a loose
//!   piece: it falls straight down, all of it together, until one of its
//!   blocks rests on the top of something under it, and lies there (each
//!   block's `drop_mm`, all with the same `since_ms`). No stress: a piece
//!   joined anywhere to something grounded holds, however it hangs.
//! - **A piece lands as a blow** ([`crush`]): the page that moves the
//!   bodies sees a falling piece land on one and says so (a `crush` line
//!   with the body's pose); the server holds that to what it knows (the
//!   piece fell, lately, and its footprint is over where the body was held,
//!   under where the piece fell from) and strikes the body by the force
//!   model: the piece's mass (its blocks' volumes by their material's
//!   density) × its speed after the drop (real gravity), × `matter.blow_pm`,
//!   met by its face from above, through the strike carving every blow
//!   takes (`strike::apply_landing`, as a fall's).

use std::collections::{HashMap, HashSet, VecDeque};

use fold3::schema::Db;

use crate::damage::Want;
use crate::place::{Built, Matter};
use crate::pose::{Placed, Pose};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BlockState, BodyId, ItemId, Place};
use crate::strike::{Ground, Sample, Struck};

/// A fall's blocks may be named by a `crush` this long after it (ms).
pub const CRUSH_MS: u64 = 4000;
/// The most blocks one search for the ground follows before it counts the
/// blocks it found as held (none of the plan's structures is near it).
const SEARCH_MOST: usize = 30_000;
/// mm: a body's height, for whether a falling piece passed through it.
const BODY_MM: i32 = 1900;

/// What a fight has changed of the place, by block number.
pub type Changes = HashMap<u32, BlockState>;

/// The `place_changes` table as `r` holds it.
pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Changes> {
    r.place_changes.iter().collect()
}

/// Block `id`'s box now (mm: x0 y0 z0 x1 y1 z1), None when it is gone (or
/// there is no such block).
pub fn box_of(b: &Built, ch: &Changes, id: u32) -> Option<[i32; 6]> {
    block_box(b, id, ch.get(&id).copied().unwrap_or_default())
}

pub(crate) fn block_box(b: &Built, id: u32, s: BlockState) -> Option<[i32; 6]> {
    let k = b.block(id)?;
    if s.level >= BlockState::GONE {
        return None;
    }
    Some([k[0], k[1] - s.drop_mm, k[2], k[3], k[4] - s.drop_mm, k[5]])
}

/// Whether two boxes are joined: they meet on every axis, touching on at
/// most one of them (a face shared, or overlapping).
pub fn joined(a: &[i32; 6], b: &[i32; 6]) -> bool {
    let mut flat = 0;
    for k in 0..3 {
        let lo = a[k].max(b[k]);
        let hi = a[3 + k].min(b[3 + k]);
        if hi < lo {
            return false;
        }
        if hi == lo {
            flat += 1;
        }
    }
    flat <= 1
}

/// The blocks still there joined to the box `bx`, other than `not`, each
/// once, with their boxes.
pub fn touching(b: &Built, ch: &Changes, bx: &[i32; 6], not: u32) -> Vec<(u32, [i32; 6])> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    b.near_ids(bx[0] - 1, bx[2] - 1, bx[3] + 1, bx[5] + 1, |id| {
        if id == not || !seen.insert(id) {
            return;
        }
        if let Some(o) = box_of(b, ch, id)
            && joined(bx, &o)
        {
            out.push((id, o));
        }
    });
    out
}

/// Whether block `id` stands on the ground by itself: a ground column, or a
/// block built at or under the floor's level (y 0). (One touching a ground
/// column is held through it.) Such a block never falls (a piece holding
/// one is held), so its drop, if any, is a burst's sinking it (`sink`).
pub fn grounded(b: &Built, id: u32) -> bool {
    (id as usize) < b.ground_count || b.block(id).is_some_and(|k| k[1] <= 0)
}


/// The levels a meeting takes a block of row `m` by: `force` (thousandths
/// of momentum) with `want` leading, the block `depth_mm` deep along the
/// blow. At most [`BlockState::GONE`].
pub fn levels(m: &Matter, want: Want, force: i64, depth_mm: i32) -> u8 {
    let per = match want {
        Want::Edge => m.edge,
        Want::Point => m.point,
        Want::Face | Want::Struck => m.blow,
    };
    if per <= 0 || depth_mm <= 0 {
        return 0;
    }
    let t = (i64::from(per) * 1000 * i64::from(depth_mm) / 100).max(1);
    (force.max(0) / t).min(i64::from(BlockState::GONE)) as u8
}

/// A loose piece that fell: its blocks, how far it fell (mm) and its mass
/// (g).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Piece {
    pub blocks: Vec<u32>,
    pub drop_mm: i32,
    pub mass_g: i64,
}

/// What a meeting did to a block.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Hit {
    /// Its level before and after.
    pub was: u8,
    pub now: u8,
    /// The pieces its going let fall.
    pub pieces: Vec<Piece>,
}

/// The axis a surface number names (`stone::SURFACES`: 0 a top, 5 an
/// underside, 1-4 the sides): the block's depth along the blow is its size
/// on it.
pub fn axis_of(surface: u8) -> usize {
    match surface {
        1 | 2 => 0,
        3 | 4 => 2,
        _ => 1,
    }
}

/// (Grenades, 2026-12-18: craters) A burst's bowl reached block `id`,
/// ground (see [`grounded`]): its top sinks to `top` (mm), cut into (one
/// level short of gone), never further than `most` mm under where it was
/// built. It stays standing in the ground, so nothing it held falls.
pub fn sink(tx: &mut ArenaWrite<'_>, id: u32, top: i32, most: i32, now_ms: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let Some(k) = b.block(id) else { return Ok(()) };
    let cur = tx.read().place_changes.get(&id)?.unwrap_or_default();
    if cur.level >= BlockState::GONE {
        return Ok(());
    }
    let drop = (k[4] - top).clamp(cur.drop_mm, most.max(cur.drop_mm));
    let level = cur.level.max(BlockState::GONE - 1);
    if drop == cur.drop_mm && level == cur.level {
        return Ok(());
    }
    tx.place_changes.upsert(id, BlockState { level, drop_mm: drop, since_ms: now_ms })
}

/// Block `id` met by `want` at `force` (thousandths) across the face
/// `surface` names, at `now_ms`, in `tx` (see the module): its level
/// raised by its material's row, and what its going lets fall, fallen. A
/// block of a material with no row, or gone, takes nothing.
pub fn strike(tx: &mut ArenaWrite<'_>, id: u32, want: Want, force: i64, surface: u8, now_ms: u64) -> fold3::Result<Hit> {
    let b = crate::place::get();
    let Some(k) = b.block(id) else { return Ok(Hit::default()) };
    let Some(m) = b.matter(k[6]) else { return Ok(Hit::default()) };
    let cur = tx.read().place_changes.get(&id)?.unwrap_or_default();
    if cur.level >= BlockState::GONE {
        return Ok(Hit { was: cur.level, now: cur.level, pieces: Vec::new() });
    }
    let axis = axis_of(surface);
    let add = levels(&m, want, force, k[3 + axis] - k[axis]);
    let mut most = m.most.min(BlockState::GONE);
    if (id as usize) < b.ground_count {
        most = most.min(BlockState::GONE - 1);
    }
    raise(tx, b, id, cur, add, most, now_ms)
}

/// Block `id` (now at `cur`) taken `add` levels, to `most` at the highest:
/// written in `tx`, and what is left joined to nothing falls.
fn raise(tx: &mut ArenaWrite<'_>, b: &Built, id: u32, cur: BlockState, add: u8, most: u8, now_ms: u64) -> fold3::Result<Hit> {
    let now = cur.level.saturating_add(add).min(most).max(cur.level);
    if now == cur.level {
        return Ok(Hit { was: cur.level, now, pieces: Vec::new() });
    }
    let state = BlockState { level: now, since_ms: now_ms, ..cur };
    tx.place_changes.upsert(id, state)?;
    // Only a disappearing support can make its neighbours fall. A blast
    // may crack hundreds of blocks, each from the same committed layout.
    // tx.read() still sees that layout even after the upsert. Overlay just
    // this removal for settle, keeping earlier edits in this write isolated.
    let mut pieces = Vec::new();
    if now >= BlockState::GONE && let Some(bx) = block_box(b, id, cur) {
        let mut ch = read(&tx.read())?;
        ch.insert(id, state);
        pieces = settle(tx, b, &mut ch, &bx, id, now_ms)?;
    }
    // (hazards, slice 4: a rope that held a mechanism up, cut through)
    if now >= BlockState::GONE {
        crate::mech::block_gone(tx, id, now_ms)?;
        // (bodies, slice 3: its faces' blood goes with it)
        crate::paint::block_gone(tx, id)?;
    }
    Ok(Hit { was: cur.level, now, pieces })
}

/// (Firearms, slice 2) What a round spends boring a millimetre into
/// material `m` (mJ): its density × the class's knob (`shot.earth_mj`,
/// `shot.timber_mj`, `shot.stone_mj`, mJ for each kg/m³).
pub fn round_mj_per_mm(m: &crate::place::Material, earth: i64, timber: i64, stone: i64) -> i64 {
    let per = match m.class.as_str() {
        "earth" => earth,
        "timber" => timber,
        _ => stone,
    };
    i64::from(m.density.max(0)) * per / 1000
}

/// (Firearms, slice 2) How many levels a round bringing `energy_mj` takes
/// a block `depth_mm` deep along it whose material costs `per_mm` mJ a
/// millimetre, at level `level` now: one for each twice its depth's cost,
/// and an unmarked block is chipped (one) by any round that bores 5 mm
/// into it.
pub fn round_levels(energy_mj: i64, per_mm: i64, depth_mm: i32, level: u8) -> u8 {
    if per_mm <= 0 || depth_mm <= 0 || energy_mj <= 0 {
        return 0;
    }
    let add = (energy_mj / (per_mm * i64::from(depth_mm) * 2).max(1)).min(i64::from(BlockState::GONE)) as u8;
    if level == 0 && energy_mj >= per_mm * 5 { add.max(1) } else { add }
}

/// (Firearms, slice 2) A round met block `id` on `surface` bringing
/// `energy_mj`: timber takes [`round_levels`] each round, to its row's
/// most (rounds shred it); stone and earth are raised to a level by how
/// far the round bores (5 mm chips, each 40 mm more one level), never past
/// 3: rounds chip and crack stone, never knock it out. A block with no matter row (iron) takes nothing.
pub fn round_strike(tx: &mut ArenaWrite<'_>, id: u32, energy_mj: i64, surface: u8, now_ms: u64) -> fold3::Result<Hit> {
    let b = crate::place::get();
    let Some(k) = b.block(id) else { return Ok(Hit::default()) };
    let Some(m) = b.matter(k[6]) else { return Ok(Hit::default()) };
    let Some(mat) = usize::try_from(k[6]).ok().and_then(|i| b.plan.materials.get(i)) else { return Ok(Hit::default()) };
    let r = tx.read();
    let get = |key: &str| crate::tuning::value_in(&r, key);
    let per_mm = round_mj_per_mm(mat, get("shot.earth_mj")?, get("shot.timber_mj")?, get("shot.stone_mj")?);
    let cur = r.place_changes.get(&id)?.unwrap_or_default();
    drop(r);
    if m.point <= 0 && m.blow <= 0 && m.edge <= 0 {
        return Ok(Hit::default());
    }
    if cur.level >= BlockState::GONE {
        return Ok(Hit { was: cur.level, now: cur.level, pieces: Vec::new() });
    }
    let axis = axis_of(surface);
    let mut most = m.most.min(BlockState::GONE);
    let add = if mat.class == "timber" {
        round_levels(energy_mj, per_mm, k[3 + axis] - k[axis], cur.level)
    } else {
        // (stone and earth: a round raises the block to a level by how far
        // it bores, not a level more each round: chipped, then cracked by
        // one that bores 40 mm more, never knocked out)
        most = most.min(BlockState::GONE - 1);
        let bored = energy_mj / per_mm.max(1);
        let to = if bored >= 5 { (1 + bored / 40).min(i64::from(BlockState::GONE - 1)) as u8 } else { 0 };
        to.saturating_sub(cur.level)
    };
    if (id as usize) < b.ground_count {
        most = most.min(BlockState::GONE - 1);
    }
    raise(tx, b, id, cur, add, most, now_ms)
}

/// (Modern guns, slice 2b, after Blocks' Beam) A beam's pulse crossed
/// block `id`: it is cut out whatever it is made of (gone), but a ground
/// column, which never goes, is only cut into; what it held falls, and
/// each block round the cut that burns is kindled (its edges sear).
pub fn beam_cut(tx: &mut ArenaWrite<'_>, id: u32, now_ms: u64) -> fold3::Result<Hit> {
    let b = crate::place::get();
    if b.block(id).is_none() {
        return Ok(Hit::default());
    }
    let cur = tx.read().place_changes.get(&id)?.unwrap_or_default();
    if cur.level >= BlockState::GONE {
        return Ok(Hit { was: cur.level, now: cur.level, pieces: Vec::new() });
    }
    let most = if (id as usize) < b.ground_count { BlockState::GONE - 1 } else { BlockState::GONE };
    let bx = block_box(b, id, cur);
    let hit = raise(tx, b, id, cur, BlockState::GONE, most, now_ms)?;
    if hit.now < BlockState::GONE {
        crate::fire::kindle(tx, id, now_ms)?;
    }
    if let Some(bx) = bx {
        let ch = read(&tx.read())?;
        for (n, _) in touching(b, &ch, &bx, id) {
            crate::fire::kindle(tx, n, now_ms)?;
        }
    }
    Ok(hit)
}

/// (Modern guns, slice 3) A grenade's blast reached block `id` `near`ly
/// (within its cutting reach: knocked out, a ground column only cratered)
/// or further off (two levels: stone cracked, timber split); what its going
/// lets fall, falls, and what burns round it is kindled (its edges sear).
pub fn blast_block(tx: &mut ArenaWrite<'_>, id: u32, near: bool, now_ms: u64) -> fold3::Result<Hit> {
    let b = crate::place::get();
    if b.block(id).is_none() {
        return Ok(Hit::default());
    }
    let cur = tx.read().place_changes.get(&id)?.unwrap_or_default();
    if cur.level >= BlockState::GONE {
        return Ok(Hit { was: cur.level, now: cur.level, pieces: Vec::new() });
    }
    // (2026-12-18) what no blow marks (iron: a row whose most is 0) the
    // blast's reach does not crack either: a chain is not worn away link by
    // link by bursts round it
    if !near && b.block(id).and_then(|k| b.matter(k[6])).is_some_and(|m| m.most == 0) {
        return Ok(Hit { was: cur.level, now: cur.level, pieces: Vec::new() });
    }
    // (2026-12-18) the blast's reach past its bowl cracks (never past the
    // material's most, never knocking out: only the bowl does), so bursts
    // near one another no longer wear away every block within 3.5 m of each
    let most = if (id as usize) < b.ground_count {
        BlockState::GONE - 1
    } else if near {
        BlockState::GONE
    } else {
        b.block(id).and_then(|k| b.matter(k[6])).map_or(BlockState::GONE - 1, |m| m.most.min(BlockState::GONE - 1))
    };
    let add = if near { BlockState::GONE } else { 2 };
    let hit = raise(tx, b, id, cur, add, most, now_ms)?;
    if hit.now < BlockState::GONE {
        crate::fire::kindle(tx, id, now_ms)?;
    }
    Ok(hit)
}

/// The block `gone` (its box `bx`, now gone) let go of what it held: each
/// block that touched it followed to the ground; what reaches none falls
/// (see the module), lowest first, each piece written in `tx`.
pub fn settle(tx: &mut ArenaWrite<'_>, b: &Built, ch: &mut Changes, bx: &[i32; 6], gone: u32, now_ms: u64) -> fold3::Result<Vec<Piece>> {
    let mut held: HashSet<u32> = HashSet::new();
    let mut loose: Vec<Vec<(u32, [i32; 6])>> = Vec::new();
    let mut done: HashSet<u32> = HashSet::new();
    for (start, sb) in touching(b, ch, bx, gone) {
        if done.contains(&start) || held.contains(&start) {
            continue;
        }
        // (follow it through what it touches until something stands)
        let mut seen: HashMap<u32, [i32; 6]> = HashMap::from([(start, sb)]);
        let mut queue = VecDeque::from([(start, sb)]);
        let mut grounded = false;
        while let Some((id, at)) = queue.pop_front() {
            if self::grounded(b, id) || held.contains(&id) || seen.len() > SEARCH_MOST {
                grounded = true;
                break;
            }
            for (n, nb) in touching(b, ch, &at, id) {
                if let std::collections::hash_map::Entry::Vacant(e) = seen.entry(n) {
                    e.insert(nb);
                    queue.push_back((n, nb));
                }
            }
        }
        if grounded {
            held.extend(seen.keys());
        } else {
            done.extend(seen.keys());
            let mut piece: Vec<(u32, [i32; 6])> = seen.into_iter().collect();
            piece.sort_unstable_by_key(|(id, _)| *id);
            loose.push(piece);
        }
    }
    loose.sort_by_key(|p| p.iter().map(|(_, bx)| bx[1]).min().unwrap_or(0));
    let mut out = Vec::new();
    for piece in loose {
        let ids: HashSet<u32> = piece.iter().map(|(id, _)| *id).collect();
        // how far it falls: the least gap under any of its blocks to the
        // top of something not of it
        let mut fall = i64::MAX;
        for (_, pb) in &piece {
            let mut under = b.plan.field[1];
            b.near_ids(pb[0], pb[2], pb[3] - 1, pb[5] - 1, |n| {
                if ids.contains(&n) {
                    return;
                }
                if let Some(o) = box_of(b, ch, n)
                    && o[0] < pb[3]
                    && o[3] > pb[0]
                    && o[2] < pb[5]
                    && o[5] > pb[2]
                    && o[4] <= pb[1]
                {
                    under = under.max(o[4]);
                }
            });
            fall = fall.min(i64::from(pb[1] - under));
        }
        let fall = i32::try_from(fall.max(0)).unwrap_or(0);
        let mut mass_g = 0i64;
        for (id, pb) in &piece {
            let s = ch.get(id).copied().unwrap_or_default();
            let state = BlockState { drop_mm: s.drop_mm + fall, since_ms: now_ms, ..s };
            ch.insert(*id, state);
            tx.place_changes.upsert(*id, state)?;
            let density = b.block(*id).and_then(|k| b.plan.materials.get(k[6] as usize)).map_or(0, |m| m.density);
            let vol = i64::from(pb[3] - pb[0]) * i64::from(pb[4] - pb[1]) * i64::from(pb[5] - pb[2]);
            mass_g += vol * i64::from(density) / 1_000_000;
        }
        out.push(Piece { blocks: piece.iter().map(|(id, _)| *id).collect(), drop_mm: fall, mass_g });
    }
    Ok(out)
}

/// The fallen piece block `block` is of, as `ch` holds it: the fallen
/// blocks joined to it that fell with it (the same `since_ms`), with
/// their boxes now.
pub fn piece_of(b: &Built, ch: &Changes, block: u32) -> Vec<(u32, [i32; 6])> {
    let Some(s) = ch.get(&block).copied().filter(|s| s.drop_mm > 0 && s.level < BlockState::GONE) else {
        return Vec::new();
    };
    let Some(start) = box_of(b, ch, block) else { return Vec::new() };
    let mut seen: HashMap<u32, [i32; 6]> = HashMap::from([(block, start)]);
    let mut queue = VecDeque::from([(block, start)]);
    while let Some((id, at)) = queue.pop_front() {
        for (n, nb) in touching(b, ch, &at, id) {
            let same = ch.get(&n).is_some_and(|t| t.drop_mm > 0 && t.since_ms == s.since_ms);
            if same && !seen.contains_key(&n) {
                seen.insert(n, nb);
                queue.push_back((n, nb));
            }
        }
    }
    let mut out: Vec<(u32, [i32; 6])> = seen.into_iter().collect();
    out.sort_unstable_by_key(|(id, _)| *id);
    out
}

/// A falling piece landing on a body, as the page says it: the body, a
/// block of the piece, and the body's pose there (its place already held
/// by the session, `place::Held`).
#[derive(Clone, Debug, PartialEq)]
pub struct Crush {
    pub body: BodyId,
    pub block: u32,
    pub pose: Pose,
}

/// The `matter.*` knobs, natural units.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub blow_pm: i64,
    pub reach_mm: i64,
    pub area: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| crate::tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs { blow_pm: get("matter.blow_pm")?, reach_mm: get("matter.reach_mm")?, area: get("fall.area")? })
    }
}

/// What a falling piece's landing on a body comes to: the blow (whole
/// units) and the face's descent (path, length, ms); an error when the
/// server does not hold it (see the module).
#[allow(clippy::type_complexity)]
pub fn judge_crush(r: &ArenaRead<'_>, c: &Crush, now_ms: u64) -> fold3::Result<Result<(i32, Vec<Sample>, i32, i32), String>> {
    if !r.bodies.contains(&c.body)? || r.pieces.get(&c.body)?.is_some() {
        return Ok(Err(format!("body {} cannot be struck by a piece", c.body)));
    }
    let b = crate::place::get();
    let ch = read(r)?;
    let Some(s) = ch.get(&c.block).copied().filter(|s| s.drop_mm > 0 && s.level < BlockState::GONE) else {
        return Ok(Err(format!("block {} has not fallen", c.block)));
    };
    if now_ms.saturating_sub(s.since_ms) > CRUSH_MS {
        return Ok(Err(format!("block {} fell too long ago", c.block)));
    }
    let piece = piece_of(b, &ch, c.block);
    let p = c.pose.clamped().pos_mm;
    let h = crate::place::HULL_MM;
    // (over where the body was held, under where it fell from)
    let over = piece.iter().any(|(id, bx)| {
        let from = bx[1] + ch.get(id).map_or(0, |t| t.drop_mm);
        bx[0] < p[0] + h && bx[3] > p[0] - h && bx[2] < p[2] + h && bx[5] > p[2] - h && p[1] <= from && p[1] + BODY_MM >= bx[1]
    });
    if !over {
        return Ok(Err(format!("block {}'s piece did not fall on body {}", c.block, c.body)));
    }
    let mut mass_g = 0i64;
    for (id, bx) in &piece {
        let density = b.block(*id).and_then(|k| b.plan.materials.get(k[6] as usize)).map_or(0, |m| m.density);
        mass_g += i64::from(bx[3] - bx[0]) * i64::from(bx[4] - bx[1]) * i64::from(bx[5] - bx[2]) * i64::from(density) / 1_000_000;
    }
    let k = Knobs::read(r)?;
    let units = crate::fall::units(mass_g, i64::from(s.drop_mm), 0, k.blow_pm);
    let placed = crate::pose::place(r, c.body, &c.pose.clamped())?;
    let Some((path, length)) = crush_path(&placed, c.pose.yaw_mrad) else {
        return Ok(Err(format!("body {} has nothing to be struck", c.body)));
    };
    let speed = crate::fall::speed_mm_s(i64::from(s.drop_mm), 0).max(1);
    let span_ms = i32::try_from(i64::from(crate::fall::DEPTH_MM) * 1000 / speed).unwrap_or(1).clamp(1, crate::strike::MAX_SPAN_MS);
    Ok(Ok((units, path, length, span_ms)))
}

/// The piece's face coming down onto `placed` (a body as posed): a level
/// segment just over its highest voxels, across them as a fall's slab is
/// under them (`fall::slab_path`), coming down `fall::DEPTH_MM`.
pub fn crush_path(placed: &[Placed], yaw_mrad: i32) -> Option<(Vec<Sample>, i32)> {
    let (path, length) = crate::fall::slab_path(placed, yaw_mrad)?;
    let low = path.first()?.base[1];
    let high = placed.iter().map(|p| p.world_mm[1]).fold(f32::NEG_INFINITY, f32::max);
    // (the slab's own rise, turned over: from just over the top, down)
    let v = crate::voxels::VOXEL_MM as f32;
    let top = high + v / 2.0 + crate::fall::SLAB_HALF_MM as f32 + 5.0;
    let path = path
        .iter()
        .map(|s| Sample { base: [s.base[0], top - (s.base[1] - low), s.base[2]], tip: [s.tip[0], top - (s.tip[1] - low), s.tip[2]] })
        .collect();
    Some((path, length))
}

/// `c` lands: judged ([`judge_crush`]) and, when anything lands, struck
/// (`strike::apply_landing`, as a fall's) in one transaction.
pub fn crush(db: &Db<Arena>, c: &Crush, now_ms: u64) -> Result<Option<Struck>, String> {
    let (units, path, length, span_ms) = db.read(|r| judge_crush(r, c, now_ms)).map_err(|e| format!("could not judge the crush: {e}"))??;
    if units <= 0 {
        return Ok(None);
    }
    let area = db.read(|r| Knobs::read(r)).map_err(|e| e.to_string())?.area;
    let g = Ground { weapon: crate::fall::ground(length, area), units };
    crate::strike::apply_landing(db, c.body, c.pose.clamped(), path, span_ms, &g, now_ms).map(Some)
}

/// Whether block `id` is near enough a body held at `at` (feet, mm) for
/// its weapon to have met it: its box within `reach_mm` of the body's
/// middle.
pub fn within_reach(b: &Built, id: u32, at: [i32; 3], reach_mm: i64) -> bool {
    let Some(k) = b.block(id) else { return false };
    let mid = [at[0], at[1] + 1000, at[2]];
    let d2: i64 = (0..3)
        .map(|i| {
            let d = i64::from((k[i] - mid[i]).max(0).max(mid[i] - k[3 + i]));
            d * d
        })
        .sum();
    // (a fall may have lowered it: its column counts down to the ground)
    d2 <= reach_mm.max(0).saturating_mul(reach_mm.max(0)) || {
        let dxz: i64 = [0usize, 2]
            .iter()
            .map(|&i| {
                let d = i64::from((k[i] - mid[i]).max(0).max(mid[i] - k[3 + i]));
                d * d
            })
            .sum();
        dxz <= reach_mm.max(0).saturating_mul(reach_mm.max(0))
    }
}

/// A thing in flight (an arrow or a thrown thing) meeting block `block`
/// across `surface`, `variant` leading (`throw::VARIANTS`: edge, point,
/// blunt), as the page says it before it lands (a `meets` line): its
/// force is its weight × its speed as it left (its `loosed` row), a
/// thrown thing's × its throw row's `blow_pm`; the block takes it by its
/// material (see the module). The thing itself is not marked. One
/// transaction; a thing not in flight, or a block too far from where it
/// left, is refused.
pub fn thing_meets(db: &Db<Arena>, item: ItemId, block: u32, surface: u8, variant: &str, now_ms: u64) -> Result<Hit, String> {
    let want = match variant {
        "edge" => Want::Edge,
        "point" => Want::Point,
        _ => Want::Face,
    };
    db.write(|tx| {
        let r = tx.read();
        let refuse = |why: String| Err(fold3::Error::reject(Refused(why)));
        let Some(row) = r.items.get(&item)? else {
            return refuse(format!("there is no item {item}"));
        };
        if !matches!(row.at, Place::Flying { .. }) {
            return refuse(format!("item {item} is not in flight"));
        }
        let Some(l) = r.loosed.get(&item)? else {
            return refuse(format!("item {item} is not in flight"));
        };
        let b = crate::place::get();
        // (it flew from where it left: no further than the field)
        if b.block(block).is_none() {
            return refuse(format!("there is no block {block}"));
        }
        let Some(w) = r.weapons.get(&row.weapon)? else {
            return refuse(format!("item {item} has no weapon row"));
        };
        // (weapon damage, slice 1: as heavy as what is left of it)
        let w = crate::items::worn_row(&r, item, &row.weapon, w)?;
        let grams = crate::arms::weight_in(&r, &w)?;
        // (firearms, slice 2) a round brings its energy, at the speed it left at
        // (modern guns, slice 2b) a beam's pulse cuts out what it crosses
        if row.weapon == crate::gun::BEAM_PULSE {
            drop(r);
            return beam_cut(tx, block, now_ms);
        }
        if crate::gun::is_round(&row.weapon) {
            let v = i64::from(l.speed_mm_s.max(0));
            let energy_mj = grams * v / 1000 * v / 1000 / 2;
            drop(r);
            return round_strike(tx, block, energy_mj, surface, now_ms);
        }
        let share = r.throws.get(&row.weapon)?.map_or(1000, |t| i64::from(t.blow_pm));
        let force = crate::clash::swung(grams, i64::from(l.speed_mm_s), i64::MAX, 1000) * share / 1000;
        drop(r);
        // (hazards, slice 3: a lit thing kindles what it meets)
        crate::fire::thing_met(tx, item, block, now_ms)?;
        strike(tx, block, want, force, surface, now_ms)
    })
    .map_err(refusal)
}

/// Why a line about the place was refused, as the page is told.
#[derive(Debug)]
pub struct Refused(pub String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

/// A write's error as the page is told it.
pub fn refusal(e: fold3::Error) -> String {
    match e.rejected::<Refused>() {
        Some(Refused(why)) => why.clone(),
        None => format!("could not change the place: {e}"),
    }
}

#[cfg(test)]
mod tests;
