//! Stats and builds, slice 3: growth through use (docs/superpowers/specs/
//! 2026-11-19-stats-design.md, "Growth through use").
//!
//! Each figure has a tally that rises with matching effort against
//! resistance, during a life (only while one is in progress:
//! [`crate::build::life_in_progress`]; an arena nobody has chosen a body
//! in, every test's, never grows):
//! - **muscle**: a clicked or live blow that lands (the body absorbs some
//!   of it) or meets a weapon (a guard, a parry, any meeting), for the
//!   striker, and for the body whose weapon met it ([`blow`]);
//! - **endurance**: wind spent, and time held at full charge (the
//!   browser keeps the wind; it reports both, [`effort`]);
//! - **speed**: distance run and dashes made while the other body is alive
//!   (the browser reports both, [`effort`]).
//!
//! Frame never grows; fat does not grow by use.
//!
//! A tally is in millionths of the figure the body began its life with
//! (its `base`): the figure is `base × (1 + min(tally, cap))`, held to its
//! range, written to the body's figures at once, so it takes effect at
//! once (force, timing, wind, feet: everything reads the figures). The
//! caps ([`CAP_PPM`]) keep a life's growth to some way toward a
//! neighbouring build. The body's SHAPE does not change until it is
//! re-formed ([`reform`]), in the pause after a kill: until then the
//! voxels are the shape it was made in, its `formed` figures ([`formed`]),
//! which every reader of the body's shape (its spawn rows, its pieces,
//! its corpse) uses.
//!
//! Stored, as the figures are, in the `tuning` table, not knobs:
//! `body.<id>.base.<figure>` (the life's starting figures, written at the
//! first growth), `body.<id>.tally.<figure>` (millionths), and
//! `body.<id>.formed.<frame|muscle|fat>` (the shape the voxels were made
//! in, while it differs from the figures). A fresh life
//! ([`crate::bodies::remake`]) or `R` clears them all. No stored row type
//! changes.

use fold3::schema::Db;

use crate::build::{self, Build, NAMES};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, PartIx, Tissue, VoxelKey, VoxelRow};

/// What one blow that lands or meets a weapon adds to muscle, millionths
/// of the base (0.5%).
pub const MUSCLE_PER_BLOW_PPM: i64 = 5_000;
/// What 1000 thousandths of wind spent (a whole body's store) adds to
/// endurance, millionths (2%).
pub const ENDURANCE_PER_WIND_PPM: i64 = 20_000;
/// What a second held at full charge adds to endurance, millionths (0.5%).
pub const ENDURANCE_PER_FULL_S_PPM: i64 = 5_000;
/// What a metre run adds to speed, millionths (0.02%: 2% per 100 m).
pub const SPEED_PER_M_PPM: i64 = 200;
/// What a dash adds to speed, millionths (0.2%).
pub const SPEED_PER_DASH_PPM: i64 = 2_000;
/// The most a life's tally may add to each figure, millionths of its base,
/// in [`NAMES`] order: frame and fat never; muscle +60% (default toward
/// muscled's 2000 by 1600), endurance +50%, speed +15%.
pub const CAP_PPM: [i64; 5] = [0, 600_000, 0, 500_000, 150_000];

/// The most one `grow` line may report (a browser's report every couple
/// of seconds): wind (thousandths), full-charge time (ms), distance run
/// (mm) and dashes.
pub const MOST_PER_LINE: [i64; 4] = [3_000, 4_000, 40_000, 6];

fn key(body: BodyId, what: &str, name: &str) -> String {
    format!("body.{body}.{what}.{name}")
}

fn get(r: &ArenaRead<'_>, k: &str) -> fold3::Result<Option<i64>> {
    r.tuning.get(&k.to_string())
}

/// The figures `body` began this life with: its stored base, else its
/// figures now (nothing has grown yet).
pub fn base(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Build> {
    let now = build::of(r, body)?;
    let mut v = now.values();
    for (i, name) in NAMES.iter().enumerate() {
        if let Some(x) = get(r, &key(body, "base", name))? {
            v[i] = i32::try_from(x).unwrap_or(v[i]);
        }
    }
    Ok(Build::from_values(v))
}

/// `body`'s tallies this life, millionths of its base, [`NAMES`] order.
pub fn tally(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<[i64; 5]> {
    let mut t = [0; 5];
    for (i, name) in NAMES.iter().enumerate() {
        t[i] = get(r, &key(body, "tally", name))?.unwrap_or(0);
    }
    Ok(t)
}

/// The figures `body`'s voxels were made in: its figures, with the shape's
/// three (frame, muscle, fat) as they were when it was last made or
/// re-formed. Every reader of the body's shape uses this, not
/// [`build::of`].
pub fn formed(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Build> {
    let mut b = build::of(r, body)?;
    for (name, slot) in [("frame", &mut b.frame), ("muscle", &mut b.muscle), ("fat", &mut b.fat)] {
        if let Some(x) = get(r, &key(body, "formed", name))? {
            *slot = i32::try_from(x).unwrap_or(*slot);
        }
    }
    // (creatures, slice 3: as its kind holds them)
    Ok(crate::creature::held(b))
}

/// (The ladder, slice 5) `body`'s voxels were made in `shape`'s frame,
/// muscle and fat (a returner's, taken from its waiting piece).
pub fn set_formed(tx: &mut ArenaWrite<'_>, body: BodyId, shape: &Build) -> fold3::Result<()> {
    for (name, x) in [("frame", shape.frame), ("muscle", shape.muscle), ("fat", shape.fat)] {
        tx.tuning.upsert(key(body, "formed", name), i64::from(x))?;
    }
    Ok(())
}

/// The rows of `body`'s life: its base, tallies and formed shape.
fn life_keys(body: BodyId) -> Vec<String> {
    let mut out = Vec::new();
    for what in ["base", "tally", "formed"] {
        for name in NAMES {
            out.push(key(body, what, name));
        }
    }
    out
}

/// A fresh life for `body` (made anew: chosen, respawned, set from the `
/// menu): no growth, its shape its figures. Removes rows committed before
/// this transaction.
pub fn reset_life(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    for k in life_keys(body) {
        if tx.read().tuning.get(&k)?.is_some() {
            tx.tuning.remove(&k)?;
        }
    }
    Ok(())
}

/// Adds `add` (millionths of the base, [`NAMES`] order; frame and fat are
/// ignored) to `body`'s tallies, held to [`CAP_PPM`], and writes the
/// figures that follow, at once. Nothing while no life is in progress, or
/// for a body with no row. The first growth keeps the base and the shape
/// the voxels were made in.
pub fn grow(tx: &mut ArenaWrite<'_>, body: BodyId, add: [i64; 5]) -> fold3::Result<()> {
    let r = tx.read();
    if !build::life_in_progress(&r)? || !r.bodies.contains(&body)? || add.iter().all(|&a| a <= 0) {
        return Ok(());
    }
    let base = base(&r, body)?;
    let was = tally(&r, body)?;
    let shape = formed(&r, body)?;
    let mut t = was;
    for i in 0..5 {
        t[i] = (t[i] + add[i].max(0)).min(CAP_PPM[i]);
    }
    if t == was {
        return Ok(());
    }
    // the base and the shape, kept at the first growth
    for (name, v) in NAMES.iter().zip(base.values()) {
        let k = key(body, "base", name);
        if get(&r, &k)?.is_none() {
            tx.tuning.upsert(k, i64::from(v))?;
        }
    }
    for (name, v) in [("frame", shape.frame), ("muscle", shape.muscle), ("fat", shape.fat)] {
        let k = key(body, "formed", name);
        if get(&r, &k)?.is_none() {
            tx.tuning.upsert(k, i64::from(v))?;
        }
    }
    for (i, name) in NAMES.iter().enumerate() {
        if t[i] != was[i] {
            tx.tuning.upsert(key(body, "tally", name), t[i])?;
        }
    }
    let grown = grown(&base, &t);
    for (name, v) in NAMES.iter().zip(grown.values()) {
        tx.tuning.upsert(format!("body.{body}.{name}"), i64::from(v))?;
    }
    Ok(())
}

/// (The ladder, slice 3) `add` (thousandths, [`NAMES`] order) added to
/// `body`'s base, outside the tallies' caps: the figures that follow are
/// written at once, held to their range, and the body re-forms to them.
pub fn raise_base(tx: &mut ArenaWrite<'_>, body: BodyId, add: [i32; 5]) -> fold3::Result<()> {
    let r = tx.read();
    let b = base(&r, body)?;
    let t = tally(&r, body)?;
    let shape = formed(&r, body)?;
    let mut v = b.values();
    for i in 0..5 {
        v[i] += add[i].max(0);
    }
    let raised = b.with_values(v).clamped();
    for (name, x) in NAMES.iter().zip(raised.values()) {
        tx.tuning.upsert(key(body, "base", name), i64::from(x))?;
    }
    for (name, x) in [("frame", shape.frame), ("muscle", shape.muscle), ("fat", shape.fat)] {
        let k = key(body, "formed", name);
        if get(&r, &k)?.is_none() {
            tx.tuning.upsert(k, i64::from(x))?;
        }
    }
    let grown = grown(&raised, &t);
    for (name, x) in NAMES.iter().zip(grown.values()) {
        tx.tuning.upsert(format!("body.{body}.{name}"), i64::from(x))?;
    }
    reform(tx, body)?;
    Ok(())
}

/// The figures `base` with tallies `t` (millionths, held to the caps),
/// each held to its range.
pub fn grown(base: &Build, t: &[i64; 5]) -> Build {
    let v = base.values();
    let mut out = [0; 5];
    for i in 0..5 {
        let add = i64::from(v[i]) * t[i].clamp(0, CAP_PPM[i]) / 1_000_000;
        out[i] = i32::try_from(i64::from(v[i]) + add).unwrap_or(v[i]);
    }
    Build::from_values(out).clamped()
}

/// A blow that landed or met a weapon: muscle for `body`.
pub fn blow(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    grow(tx, body, [0, MUSCLE_PER_BLOW_PPM, 0, 0, 0])
}

/// What a browser's `grow` line reports for `body` since its last:
/// `wind` thousandths spent, `full_ms` held at full charge, `run_mm` run
/// and `dashes` made while the other body was alive; each held to
/// [`MOST_PER_LINE`].
pub fn effort(db: &Db<Arena>, body: BodyId, report: [i64; 4]) -> Result<(), String> {
    let [wind, full_ms, run_mm, dashes] =
        std::array::from_fn::<i64, 4, _>(|i| report[i].clamp(0, MOST_PER_LINE[i]));
    let endurance = wind * ENDURANCE_PER_WIND_PPM / 1000 + full_ms * ENDURANCE_PER_FULL_S_PPM / 1000;
    let speed = run_mm * SPEED_PER_M_PPM / 1000 + dashes * SPEED_PER_DASH_PPM;
    db.write(|tx| grow(tx, body, [0, 0, 0, endurance, speed]))
        .map_err(|e| e.to_string())
}

/// What `body` has lost against the shape it was made in: every cell of
/// its formed shape's fills ([`formed`]) that it no longer has, with the
/// tissue it was made with (cut, burst or torn away; a crushed voxel is
/// still there). The one record of damage the re-form maps onto a new
/// shape (and that scars, later, are drawn from), always worked out from
/// what is stored; nothing extra is kept.
pub fn lost(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(PartIx, (i16, i16, i16), Tissue)>> {
    let fills = crate::voxels::fills_for(&formed(r, body)?);
    let have = voxels_of(r, body)?;
    let mut out = Vec::new();
    for (part, fill) in fills.iter().enumerate() {
        let part = part as PartIx;
        for &((x, y, z), t) in fill {
            let k = VoxelKey { body, part, x, y, z };
            if !have.contains_key(&k) {
                out.push((part, (x, y, z), t));
            }
        }
    }
    Ok(out)
}

fn voxels_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<std::collections::HashMap<VoxelKey, VoxelRow>> {
    let at = |part: PartIx, c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    r.voxels.range(at(0, i16::MIN)..=at(PartIx::MAX, i16::MAX)).collect()
}

/// Re-forms `body` in the pause after a kill (slices 3 and 4): to its
/// grown figures, with what it has lost ([`lost`]) mapped onto the new
/// shape, and the flesh that was cut away grown back as scar:
/// - a cell the old shape had is kept as it is now (tissue, crushed state,
///   mark, paint); if it was lost it grows back, of the new shape's tissue
///   there, intact, marked [`crate::schema::SCAR`] (slice 4), unless the
///   old shape's row of that part (the same part-local y) lost every cell
///   (a severed limb's rows stay lost) or it was an eye (an eye lost stays
///   lost);
/// - a cell only the new shape has (where it grew) is gone on such a
///   severed row; else it comes intact, as scar where it touches a cell
///   growing back (it fills the wound) and as plain flesh elsewhere;
/// - a cell only the old shape had (the body thinned there) goes with its
///   paint.
///
/// A wound whose cell, or a cell next to it, grew back has closed (its row
/// goes: it bleeds no more). Its other wounds, held items, eyes and death
/// are kept; its signal (a regrown nerve conducts again) and breaks (a
/// regrown bone is whole again) are worked out anew; its spawn counts,
/// elements and formed shape become the new shape's. Nothing when it has
/// neither grown nor lost a cell that can grow back: a whole body that has
/// not grown is not touched, and nothing is outside a life
/// ([`build::life_in_progress`]). Returns whether it re-formed.
pub fn reform(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<bool> {
    use std::collections::{BTreeMap, HashMap, HashSet};
    use crate::schema::{SCAR, VoxelState};
    let r = tx.read();
    // (only in a life, as growth: an arena nobody chose a body in heals
    // nothing at a respawn, as before)
    if !r.bodies.contains(&body)? || !build::life_in_progress(&r)? {
        return Ok(false);
    }
    let now = build::of(&r, body)?;
    let old = formed(&r, body)?;
    let old_fills = crate::voxels::fills_for(&old);
    let new_fills = crate::voxels::fills_for(&now);
    let have = voxels_of(&r, body)?;
    // per (part, row): how many cells the old shape had there, and how
    // many it still has
    let mut rows: HashMap<(PartIx, i16), (u32, u32)> = HashMap::new();
    let mut old_cells: HashSet<VoxelKey> = HashSet::new();
    for (part, fill) in old_fills.iter().enumerate() {
        let part = part as PartIx;
        for &((x, y, z), _) in fill {
            let k = VoxelKey { body, part, x, y, z };
            let e = rows.entry((part, y)).or_insert((0, 0));
            e.0 += 1;
            if have.contains_key(&k) {
                e.1 += 1;
            }
            old_cells.insert(k);
        }
    }
    let severed = |part: PartIx, y: i16| rows.get(&(part, y)).is_some_and(|&(n, left)| n > 0 && left == 0);
    let is_eye = |t: Tissue| matches!(t, Tissue::EyeLeft | Tissue::EyeRight);
    // the old shape's lost cells that grow back
    let mut regrows: HashSet<VoxelKey> = HashSet::new();
    for (part, fill) in old_fills.iter().enumerate() {
        let part = part as PartIx;
        for &((x, y, z), t) in fill {
            let k = VoxelKey { body, part, x, y, z };
            if !have.contains_key(&k) && !severed(part, y) && !is_eye(t) {
                regrows.insert(k);
            }
        }
    }
    if now.shape_key() == old.shape_key() && regrows.is_empty() {
        return Ok(false);
    }
    let touches_regrowth = |k: &VoxelKey| {
        (-1i16..=1).any(|dx| {
            (-1i16..=1).any(|dy| {
                (-1i16..=1).any(|dz| {
                    regrows.contains(&VoxelKey { x: k.x + dx, y: k.y + dy, z: k.z + dz, ..k.clone() })
                })
            })
        })
    };
    let mut keep: HashMap<VoxelKey, VoxelRow> = HashMap::new();
    let mut counts: Vec<BTreeMap<Tissue, u32>> = vec![BTreeMap::new(); 16];
    let fresh = |t: Tissue, scar: bool| VoxelRow {
        tissue: t,
        state: VoxelState::Intact,
        mark: if scar { SCAR } else { 0 },
    };
    for (part, fill) in new_fills.iter().enumerate() {
        let ix = part as PartIx;
        for &((x, y, z), t) in fill {
            *counts[part].entry(t).or_default() += 1;
            let k = VoxelKey { body, part: ix, x, y, z };
            if old_cells.contains(&k) {
                if let Some(row) = have.get(&k) {
                    keep.insert(k, row.clone());
                } else if regrows.contains(&k) && !is_eye(t) {
                    keep.insert(k, fresh(t, true));
                }
            } else if !severed(ix, y) && !is_eye(t) {
                let scar = touches_regrowth(&k);
                keep.insert(k, fresh(t, scar));
            }
        }
    }
    // wounds on flesh that grew back close
    let closed: Vec<u32> = crate::wounds::of(&r, body)?
        .into_iter()
        .filter(|(_, w)| {
            let k = VoxelKey { body, part: w.part, x: w.cell[0], y: w.cell[1], z: w.cell[2] };
            regrows.contains(&k) || touches_regrowth(&k)
        })
        .map(|(seq, _)| seq)
        .collect();
    // voxels and paint: what goes, then what comes
    for k in have.keys() {
        if !keep.contains_key(k) {
            tx.voxels.remove(k)?;
            if tx.read().paint_body.get(k)?.is_some() {
                tx.paint_body.remove(k)?;
            }
        }
    }
    for (k, row) in &keep {
        if have.get(k) != Some(row) {
            tx.voxels.upsert(k.clone(), row.clone())?;
        }
    }
    // spawn counts and elements: the new shape's
    let old_baseline: Vec<_> = r
        .baseline
        .range((body, 0, Tissue::Skin)..=(body, PartIx::MAX, Tissue::LAST))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for k in old_baseline {
        tx.baseline.remove(&k)?;
    }
    let mut organs = [0u32; 2];
    for (part, c) in counts.iter().enumerate() {
        for (&t, &n) in c {
            match t {
                Tissue::Brain => organs[0] += n,
                Tissue::Heart => organs[1] += n,
                _ => {}
            }
            tx.baseline.upsert((body, part as PartIx, t), n)?;
        }
    }
    // (creatures, slice 2) and what it owes of its organs, by its kind
    let kind = crate::creature::of(&r, body)?;
    for (t, owed) in crate::creature::vitals_of(kind, organs[0], organs[1]) {
        if r.vitals.get(&(body, t))? != Some(owed) {
            tx.vitals.upsert((body, t), owed)?;
        }
    }
    // the shape is the figures again
    let mut formed_keys = Vec::new();
    for name in ["frame", "muscle", "fat"] {
        let k = key(body, "formed", name);
        if r.tuning.get(&k)?.is_some() {
            formed_keys.push(k);
        }
    }
    let partly = crate::breaks::partly_pm(&crate::tuning::effective_in(&r)?);
    for k in formed_keys {
        tx.tuning.remove(&k)?;
    }
    crate::bodies::rewrite_elements(tx, body, &new_fills)?;
    // (those wounds have closed)
    for seq in closed {
        tx.wounds.remove(&(body, seq))?;
    }
    // signal: a regrown nerve conducts again
    let origins: [[i32; 3]; 16] =
        std::array::from_fn(|ix| crate::voxels::cell_of(crate::anatomy::body_pivot(ix as PartIx)));
    let placed: Vec<(VoxelKey, VoxelRow, [i32; 3])> = keep
        .iter()
        .map(|(k, row)| {
            let o = origins[k.part as usize];
            (k.clone(), row.clone(), [o[0] + i32::from(k.x), o[1] + i32::from(k.y), o[2] + i32::from(k.z)])
        })
        .collect();
    let through = crate::creature::row_in(tx, body)?.signal;
    crate::strike::write_signal(tx, body, crate::strike::signal_through(&placed, through))?;
    // breaks against the new shape's bones
    let cells: Vec<(VoxelKey, VoxelRow)> = keep.into_iter().collect();
    crate::breaks::recompute_from_as(tx, body, 0..16u8, &cells, partly, true, &now)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};

    fn arena() -> Db<Arena> {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn figures(db: &Db<Arena>, body: BodyId) -> Build {
        build::read(db, body).unwrap()
    }

    /// No life in progress (every test's arena): nothing grows.
    #[test]
    fn nothing_grows_without_a_life() {
        let db = arena();
        db.write(|tx| blow(tx, PLAYER)).unwrap();
        effort(&db, PLAYER, [3000, 4000, 40_000, 6]).unwrap();
        assert_eq!(figures(&db, PLAYER), build::DEFAULT);
        db.read(|r| assert_eq!(r.tuning.len().unwrap(), 0));
    }

    /// In a life: each effort raises its figure at once, frame and fat
    /// never; the shape the body was made in is kept until it re-forms;
    /// the caps hold; a fresh life starts again.
    #[test]
    fn effort_raises_its_figure_at_once_within_the_caps() {
        let db = arena();
        build::choose(&db, "default", 0).unwrap();
        for _ in 0..10 {
            db.write(|tx| blow(tx, PLAYER)).unwrap();
        }
        effort(&db, PLAYER, [2000, 2000, 20_000, 3]).unwrap();
        let f = figures(&db, PLAYER);
        // muscle +5% (10 blows), endurance +4% + 1%, speed +0.4% + 0.6%
        assert_eq!((f.frame, f.muscle, f.fat, f.endurance, f.speed), (1000, 1050, 1000, 1050, 1010), "{f:?}");
        let shape = db.read(|r| formed(r, PLAYER)).unwrap();
        assert_eq!(shape.shape_key(), [0, 0, 1000, 1000, 1000]);
        // the caps: muscle at most +60%, speed +15%
        for _ in 0..200 {
            db.write(|tx| blow(tx, PLAYER)).unwrap();
            effort(&db, PLAYER, [3000, 4000, 40_000, 6]).unwrap();
        }
        let f = figures(&db, PLAYER);
        assert_eq!((f.muscle, f.endurance, f.speed), (1600, 1500, 1150), "{f:?}");
        // the opponent grows by the same rules
        db.write(|tx| blow(tx, CLONE)).unwrap();
        assert_eq!(figures(&db, CLONE).muscle, 1005);
        // a fresh life: none of it
        build::choose(&db, "slight", 0).unwrap();
        assert_eq!(figures(&db, PLAYER), build::named("slight").unwrap());
        db.read(|r| assert_eq!(tally(r, PLAYER).unwrap(), [0; 5]));
    }

    /// The re-form keeps what the body has lost: a cut-off hand stays
    /// off, a cut and a crushed voxel stay so, its held sword stays held,
    /// its wounds stay; the new shape is the grown one.
    #[test]
    fn the_reform_keeps_wounds_lost_limbs_and_held_items() {
        let db = arena();
        build::choose(&db, "default", 0).unwrap();
        // the player's left hand and fingers gone, a crushed torso voxel
        let (hand, fingers, torso) = (crate::anatomy::LEFT_HAND, crate::anatomy::LEFT_FINGERS, crate::anatomy::TORSO);
        let mut crushed_key = None;
        db.write(|tx| {
            let r = tx.read();
            let all: Vec<(VoxelKey, VoxelRow)> = voxels_of(&r, PLAYER)?.into_iter().collect();
            for (k, row) in &all {
                if k.part == hand || k.part == fingers {
                    tx.voxels.remove(k)?;
                } else if crushed_key.is_none() && k.part == torso && row.tissue == Tissue::Skin && k.z > 4 {
                    tx.voxels.upsert(k.clone(), VoxelRow { state: crate::schema::VoxelState::Crushed, ..row.clone() })?;
                    crushed_key = Some(k.clone());
                }
            }
            Ok(())
        })
        .unwrap();
        let wounds_before = db.read(|r| crate::wounds::of(r, PLAYER)).unwrap().len();
        let lost_before = db.read(|r| lost(r, PLAYER)).unwrap().len();
        assert!(lost_before > 50, "{lost_before}");
        // a life's worth of blows: muscle 1600
        for _ in 0..120 {
            db.write(|tx| blow(tx, PLAYER)).unwrap();
        }
        let before = db.read(|r| voxels_of(r, PLAYER)).unwrap().len();
        assert!(db.write(|tx| reform(tx, PLAYER)).unwrap());
        db.read(|r| {
            let after = voxels_of(r, PLAYER)?;
            assert!(after.len() > before, "{} {before}", after.len());
            assert!(after.keys().all(|k| k.part != hand && k.part != fingers), "the hand stays off");
            let k = crushed_key.clone().unwrap();
            assert_eq!(after.get(&k).map(|r| r.state), Some(crate::schema::VoxelState::Crushed));
            assert_eq!(formed(r, PLAYER)?.muscle, 1600);
            assert_eq!(crate::wounds::of(r, PLAYER)?.len(), wounds_before);
            // what it has lost against the new shape is still the hand
            let lost_now = lost(r, PLAYER)?;
            assert!(lost_now.iter().all(|(p, ..)| *p == hand || *p == fingers), "{:?}", &lost_now[..3.min(lost_now.len())]);
            // the sword is still in its right hand
            assert!(r.holds.get(&(PLAYER, crate::bodies::RIGHT))?.is_some());
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        // nothing more to do
        assert!(!db.write(|tx| reform(tx, PLAYER)).unwrap());
    }

    /// Slice 4: flesh cut away grows back as scar in the re-form after a
    /// kill (no growth needed), of the tissue it was; a whole row lost (a
    /// severed limb's) stays lost; a wound on it closes; the scars stay
    /// through a later re-form; a body not cut is not touched; R clears
    /// them.
    #[test]
    fn cut_flesh_grows_back_as_scar() {
        use crate::schema::{SCAR, Wound};
        let db = arena();
        build::choose(&db, "default", 0).unwrap();
        // nothing lost, nothing grown: not touched
        assert!(!db.write(|tx| reform(tx, PLAYER)).unwrap());
        let (torso, hand) = (crate::anatomy::TORSO, crate::anatomy::LEFT_HAND);
        let whole = db.read(|r| voxels_of(r, PLAYER)).unwrap();
        // a gash in the torso's front: the cells with z ≥ 4 on rows 6..=8
        // and x in -2..=2; and the whole left hand
        let gash: Vec<VoxelKey> = whole
            .keys()
            .filter(|k| k.part == torso && (6..=8).contains(&k.y) && (-2..=2).contains(&k.x) && k.z >= 4)
            .cloned()
            .collect();
        assert!(gash.len() > 10, "{}", gash.len());
        let deepest = gash.iter().min_by_key(|k| k.z).unwrap().clone();
        db.write(|tx| {
            for k in &gash {
                tx.voxels.remove(k)?;
            }
            for k in whole.keys().filter(|k| k.part == hand) {
                tx.voxels.remove(k)?;
            }
            // a wound where the gash opened, and one far from it
            for (seq, cell) in [(0, [deepest.x, deepest.y, deepest.z - 1]), (1, [0, -20, 0])] {
                tx.wounds.upsert(
                    (PLAYER, seq),
                    Wound { part: torso, cell, out: [0, 0, 1000], size: 3, class: 1, severed: false, at_ms: 1, drain: 0, artery: false, core: false, inner: false, by: 0, weapon: String::new(), rolls: 0, spilled: false },
                )?;
            }
            Ok(())
        })
        .unwrap();
        assert!(db.write(|tx| reform(tx, PLAYER)).unwrap());
        db.read(|r| {
            let now = voxels_of(r, PLAYER)?;
            for k in &gash {
                let row = now.get(k).unwrap_or_else(|| panic!("{k:?} grew back"));
                assert_eq!(row.mark & SCAR, SCAR, "{k:?} is scar");
                assert_eq!(row.tissue, whole[k].tissue, "{k:?} the tissue it was");
            }
            assert!(now.keys().all(|k| k.part != hand), "the hand stays lost");
            assert_eq!(now.values().filter(|v| v.mark & SCAR != 0).count(), gash.len(), "nothing else is scar");
            let wounds = crate::wounds::of(r, PLAYER)?;
            assert!(!wounds.contains_key(&0) && wounds.contains_key(&1), "{wounds:?}");
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        // the scars stay through a later re-form (here with growth)
        for _ in 0..60 {
            db.write(|tx| blow(tx, PLAYER)).unwrap();
        }
        assert!(db.write(|tx| reform(tx, PLAYER)).unwrap());
        db.read(|r| {
            let now = voxels_of(r, PLAYER)?;
            assert!(gash.iter().all(|k| now.get(k).is_some_and(|v| v.mark & SCAR == SCAR)));
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        // R: whole and unscarred
        crate::bodies::reset(&db).unwrap();
        db.read(|r| {
            assert!(voxels_of(r, PLAYER)?.values().all(|v| v.mark & SCAR == 0));
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// A scar is only a look: a bruise on it rises as on skin, keeping the
    /// scar.
    #[test]
    fn a_bruise_on_scar_is_still_scar() {
        use crate::schema::{SCAR, VoxelState, bruise_of};
        let row = VoxelRow { tissue: Tissue::Skin, state: VoxelState::Intact, mark: SCAR | 1 };
        let after = crate::strike::Effect::Bruised(2).after(&row).unwrap();
        assert_eq!((after.mark & SCAR, bruise_of(after.mark)), (SCAR, 2));
        // crushed, it is no longer scar: its mark is a dent
        let crushed = crate::strike::Effect::Dented(5).after(&row).unwrap();
        assert_eq!(crushed.mark, 5);
    }
}
