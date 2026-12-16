//! Hazards (arena, part 2), slice 4: mechanisms.
//!
//! - **A mechanism is a set of blocks with a pose** (the plan's `mech`
//!   lines, [`crate::place::MechDef`]): a turn (mrad, without end: the
//!   mill's wheel and gears, the windlass's drum), a slide (mm up or down:
//!   the lift, the portcullis, the sluice's gate, the murder hole's
//!   weight), a hinge (mrad between lo and hi: doors, the trap, levers) or
//!   a swing (a pendulum on its rope: the chandelier, the cage, the
//!   counterweight). The server is the authority for the poses: each is a
//!   function of a stored motion (a `mechs` row, [`MechRow`]) and the time
//!   ([`pose_row`]), as a basin's level is, so nothing ticks. The `mech`
//!   frame ([`frame`]) gives the page each motion, which it moves on at
//!   60 frames a second by the same rule; the page moves the blocks there
//!   (Move, Nav and the weapons meet them where they are) and draws them.
//! - **The mill**: the wheel turns while the race runs: when the sluice
//!   moves ([`sluice_moved`], in the sluice's own transaction) the wheel's
//!   row says when it starts or stops (when the race's level passes
//!   `mech.wheel_mm` over its bed, at `water.fill_mm_s`). The gears turn
//!   with it by their ratio. The lift moves only while the wheel turns, up
//!   or down by the mill's lever or a pull on its rope.
//! - **E** ([`use_thing`]): the plan's `use` lines say what E does at a
//!   thing (a lever, a door, the windlass, a hung thing), from where the
//!   body was last held, within `mech.reach_mm` of its chest.
//! - **The gatehouse**: the windlass winds the portcullis up or lets it
//!   down; its lever trips the pawl, and the portcullis falls; a `hold`
//!   part (the pawl's rope) that goes, cut through or burnt
//!   ([`block_gone`], called where a block goes), drops it too, and the
//!   windlass will not wind it up again. The pressure plate ([`plate`])
//!   opens the murder hole's trap and the weight falls.
//! - **Caught** ([`caught`]): the page, which moves the bodies, says when
//!   a body is caught by a moving part (in the gears' teeth, under the
//!   falling portcullis or weight, by the lift, by a swinging weight, in a
//!   closing door) with its pose, a few times a second while it lasts; the
//!   server holds that to what it knows (the part moved lately, and its
//!   block, posed, is where the body was held) and then: a part whose
//!   drive (`mech.mill_drive`, `mech.hand_drive`; a falling or swinging
//!   thing has no drive to stop) is no more than what holds it
//!   (`mech.body_hold`, `mech.blade_hold` for a weapon jammed in it)
//!   stalls (`mech.stall_ms`, again while it is held); otherwise the body
//!   is struck by it, one transaction per strike, through the strike every
//!   landing takes (`strike::apply_landing`): a falling thing's mass × its
//!   speed (`matter.blow_pm`, as a falling piece's crush), a swinging
//!   thing's likewise, the gears' `mech.grind` and a driven part's
//!   `mech.press`, its face moving through the body the way the part
//!   moves; a jammed weapon is ground by the wear rule (`stone::meet`, at
//!   the teeth's speed).

use fold3::schema::Db;

use crate::place::{Action, Built, Driver, MechDef, MechKind};
use crate::pose::{Placed, Pose};
use crate::schema::{Arena, ArenaRead, ArenaWrite, BlockState, BodyId, MechRow};
use crate::strike::{Ground, Sample, Struck};
use crate::tuning;

/// ms: how often the page says a body is still caught.
pub const STEP_MS: u64 = 250;
/// The most `use`, `plate` and `caught` lines one connection may send in a
/// second (each body's, several mechanisms').
pub const PER_SECOND: u32 = 24;
/// Real gravity, mm/s².
pub const G_MM_S2: f64 = 9810.0;
/// A row's stop when it never stops.
pub const FOREVER: u64 = u64::MAX;
/// mrad in a whole turn.
const TURN: f64 = 6283.185_307;
/// The modes of a row.
pub const LINEAR: u8 = 0;
pub const FALL: u8 = 1;
pub const SWING: u8 = 2;
/// mrad: a swing smaller than this is still.
const STILL_MRAD: f64 = 20.0;
/// mm: a body's height, for what can reach it.
const BODY_MM: f64 = 1900.0;
/// mm: the chest over the feet, where E reaches from.
const CHEST_MM: i32 = 1200;

/// The `mech.*` knobs, natural units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Knobs {
    pub wheel_mrad_s: i64,
    pub wheel_mm: i64,
    pub lift_mm_s: i64,
    pub wind_mm_s: i64,
    pub gate_mm_s: i64,
    pub door_mrad_s: i64,
    pub lever_mrad_s: i64,
    pub reach_mm: i64,
    pub mill_drive: i64,
    pub hand_drive: i64,
    pub body_hold: i64,
    pub blade_hold: i64,
    pub grind: i64,
    pub press: i64,
    pub stall_ms: i64,
    pub swing_ms: i64,
    pub push_mrad: i64,
    pub swing_hit_mm_s: i64,
    pub swing_keep_pm: i64,
    pub late_ms: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs {
            wheel_mrad_s: get("mech.wheel_mrad_s")?,
            wheel_mm: get("mech.wheel_mm")?,
            lift_mm_s: get("mech.lift_mm_s")?,
            wind_mm_s: get("mech.wind_mm_s")?,
            gate_mm_s: get("mech.gate_mm_s")?,
            door_mrad_s: get("mech.door_mrad_s")?,
            lever_mrad_s: get("mech.lever_mrad_s")?,
            reach_mm: get("mech.reach_mm")?,
            mill_drive: get("mech.mill_drive")?,
            hand_drive: get("mech.hand_drive")?,
            body_hold: get("mech.body_hold")?,
            blade_hold: get("mech.blade_hold")?,
            grind: get("mech.grind")?,
            press: get("mech.press")?,
            stall_ms: get("mech.stall_ms")?,
            swing_ms: get("mech.swing_ms")?,
            push_mrad: get("mech.push_mrad")?,
            swing_hit_mm_s: get("mech.swing_hit_mm_s")?,
            swing_keep_pm: get("mech.swing_keep_pm")?,
            late_ms: get("mech.late_ms")?,
        })
    }
}

/// ms of [a0, a1) inside [b0, b1).
fn overlap(a0: u64, a1: u64, b0: u64, b1: u64) -> u64 {
    a1.min(b1).saturating_sub(a0.max(b0))
}

/// Mechanism `i`'s blocks' middle (mm), as the plan built them.
fn middle(b: &Built, i: usize) -> [f64; 3] {
    let ids = &b.mech_blocks[i];
    let mut c = [0.0; 3];
    for &id in ids {
        if let Some(k) = b.block(id) {
            for a in 0..3 {
                c[a] += f64::from(k[a] + k[3 + a]) / 2.0;
            }
        }
    }
    let n = ids.len().max(1) as f64;
    c.map(|v| v / n)
}

/// A swing's length (mm): its pivot over its blocks' middle.
pub fn swing_len(b: &Built, i: usize) -> f64 {
    (f64::from(b.plan.mechs[i].pivot[1]) - middle(b, i)[1]).max(100.0)
}

/// A swing's pace (radians a second).
fn omega(b: &Built, i: usize) -> f64 {
    (G_MM_S2 / swing_len(b, i)).sqrt()
}

/// Mechanism `i`'s pose at `t` by `row` (mm or mrad; see [`MechRow`]).
pub fn pose_row(b: &Built, i: usize, row: &MechRow, t: u64, k: &Knobs) -> f64 {
    let d = &b.plan.mechs[i];
    let (lo, hi) = (f64::from(d.lo.min(d.hi)), f64::from(d.lo.max(d.hi)));
    match row.mode {
        FALL => {
            let dt = t.saturating_sub(row.start_ms) as f64 / 1000.0;
            (f64::from(row.from) - 0.5 * G_MM_S2 * dt * dt).max(lo)
        }
        SWING => {
            let dt = t.saturating_sub(row.start_ms) as f64 / 1000.0;
            let amp = f64::from(row.from) * (-dt * 1000.0 / k.swing_ms.max(1) as f64).exp();
            amp * (omega(b, i) * dt).sin()
        }
        _ => {
            let run = overlap(row.since_ms, t.max(row.since_ms), row.start_ms, row.stop_ms) as f64;
            let p = f64::from(row.from) + f64::from(row.rate) * run / 1000.0;
            if d.kind == MechKind::Turn { p } else { p.clamp(lo, hi) }
        }
    }
}

/// Mechanism `i`'s row as `r` holds it, or what it does with none: the
/// wheel turns (the sluice open), anything else stands at its start.
pub fn row_now(r: &ArenaRead<'_>, b: &Built, i: usize, k: &Knobs) -> fold3::Result<MechRow> {
    if let Some(row) = r.mechs.get(&(i as u32))? {
        return Ok(row);
    }
    let d = &b.plan.mechs[i];
    let rate = if d.driver == Driver::Water { i32::try_from(k.wheel_mrad_s).unwrap_or(0) } else { 0 };
    Ok(MechRow { from: d.start, since_ms: 0, rate, start_ms: 0, stop_ms: FOREVER, mode: LINEAR })
}

/// The mechanism whose motion moves `i`: a turn driven by another, that
/// one (and on up); else `i` itself.
pub fn root(b: &Built, i: usize) -> usize {
    let mut at = i;
    for _ in 0..8 {
        match b.plan.mechs[at] {
            MechDef { kind: MechKind::Turn, driver: Driver::Mech(j), .. } => at = j,
            _ => break,
        }
    }
    at
}

/// Mechanism `i`'s pose at `t` (mm or mrad): a driven turn's by its
/// driver's.
pub fn pose(r: &ArenaRead<'_>, b: &Built, i: usize, t: u64, k: &Knobs) -> fold3::Result<f64> {
    let d = &b.plan.mechs[i];
    if let (MechKind::Turn, Driver::Mech(j)) = (d.kind, d.driver) {
        return Ok(pose(r, b, j, t, k)? * f64::from(d.ratio_pm) / 1000.0);
    }
    Ok(pose_row(b, i, &row_now(r, b, i, k)?, t, k))
}

/// Whether mechanism `i` (by `row`) moves at `t`.
fn moving_row(b: &Built, i: usize, row: &MechRow, t: u64, k: &Knobs) -> bool {
    let d = &b.plan.mechs[i];
    match row.mode {
        FALL => t >= row.start_ms && pose_row(b, i, row, t, k) > f64::from(d.lo.min(d.hi)) + 0.5,
        SWING => {
            let dt = t.saturating_sub(row.start_ms) as f64;
            f64::from(row.from) * (-dt / k.swing_ms.max(1) as f64).exp() > STILL_MRAD
        }
        _ => {
            if row.rate == 0 || t < row.start_ms || t >= row.stop_ms {
                return false;
            }
            if d.kind == MechKind::Turn {
                return true;
            }
            let p = pose_row(b, i, row, t, k);
            let (lo, hi) = (f64::from(d.lo.min(d.hi)), f64::from(d.lo.max(d.hi)));
            if row.rate > 0 { p < hi - 0.5 } else { p > lo + 0.5 }
        }
    }
}

/// Whether mechanism `i`'s motion (its root's) moved at any time within
/// `late` ms before `now` (a caught line comes a moment after).
fn moved_lately(r: &ArenaRead<'_>, b: &Built, i: usize, now: u64, k: &Knobs) -> fold3::Result<bool> {
    let ro = root(b, i);
    let row = row_now(r, b, ro, k)?;
    let late = u64::try_from(k.late_ms.max(0)).unwrap_or(0);
    Ok((0..=4).any(|s| moving_row(b, ro, &row, now.saturating_sub(late * s / 4), k)))
}

/// Mechanism `i`'s speed at `t` (mm/s or mrad/s), its root's motion's.
fn speed(b: &Built, i: usize, row: &MechRow, t: u64, k: &Knobs) -> f64 {
    match row.mode {
        FALL => G_MM_S2 * t.saturating_sub(row.start_ms) as f64 / 1000.0,
        SWING => {
            let dt = t.saturating_sub(row.start_ms) as f64 / 1000.0;
            let w = omega(b, i);
            f64::from(row.from) * (-dt * 1000.0 / k.swing_ms.max(1) as f64).exp() * w * (w * dt).cos().abs()
        }
        _ => {
            if moving_row(b, i, row, t, k) {
                f64::from(row.rate.unsigned_abs())
            } else {
                0.0
            }
        }
    }
}

/// A swing's way (a unit vector, x z) from its row's yaw.
fn swing_dir(row: &MechRow) -> [f64; 2] {
    let yaw = f64::from(row.rate) / 1000.0;
    [yaw.sin(), yaw.cos()]
}

/// `v` turned `angle` radians about unit axis `k` (right-handed).
fn rotate(v: [f64; 3], k: [f64; 3], angle: f64) -> [f64; 3] {
    let (c, s) = (angle.cos(), angle.sin());
    let dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    let cross = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    [0, 1, 2].map(|a| v[a] * c + cross[a] * s + k[a] * dot * (1.0 - c))
}

/// Where block `id` of mechanism `i` is at pose `p` (by `row`, for a
/// swing's way): its middle (mm) and its half size each way.
pub fn posed(b: &Built, i: usize, id: u32, p: f64, row: &MechRow) -> Option<([f64; 3], [f64; 3])> {
    let k = b.block(id)?;
    let d = &b.plan.mechs[i];
    let mid = [0, 1, 2].map(|a| f64::from(k[a] + k[3 + a]) / 2.0);
    let half = [0, 1, 2].map(|a| f64::from(k[3 + a] - k[a]) / 2.0);
    let pv = d.pivot.map(f64::from);
    let turned = |axis: [f64; 3], angle: f64| {
        let rel = [mid[0] - pv[0], mid[1] - pv[1], mid[2] - pv[2]];
        let t = rotate(rel, axis, angle);
        let r = half.iter().map(|h| h * h).sum::<f64>().sqrt();
        ([t[0] + pv[0], t[1] + pv[1], t[2] + pv[2]], [r, r, r])
    };
    Some(match d.kind {
        MechKind::Slide => ([mid[0], mid[1] + p, mid[2]], half),
        MechKind::Turn => (mid, half),
        MechKind::Hinge => {
            let mut axis = [0.0; 3];
            axis[d.axis] = 1.0;
            turned(axis, p / 1000.0)
        }
        MechKind::Swing => {
            let w = swing_dir(row);
            // (the way it swings × up: the bob goes that way for a swing over 0)
            turned([-w[1], 0.0, w[0]], p / 1000.0)
        }
    })
}

/// Whether any block of mechanism `i` is gone or has fallen (a hung thing
/// cut down: it no longer swings; it is the place's).
fn loose(r: &ArenaRead<'_>, b: &Built, i: usize) -> fold3::Result<bool> {
    for &id in &b.mech_blocks[i] {
        if let Some(s) = r.place_changes.get(&id)?
            && (s.level >= BlockState::GONE || s.drop_mm != 0)
        {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Mechanism `i`'s row moved on to `now` (a linear one's pose now, its
/// window from now): the same motion, so it is rewritten without a jump.
fn rebased(b: &Built, i: usize, row: &MechRow, now: u64, k: &Knobs) -> MechRow {
    if row.mode != LINEAR {
        return *row;
    }
    let mut p = pose_row(b, i, row, now, k);
    if b.plan.mechs[i].kind == MechKind::Turn {
        p = p.rem_euclid(TURN);
    }
    MechRow { from: p.round() as i32, since_ms: now, start_ms: row.start_ms.max(now), ..*row }
}

/// The `mech` frame at `now_ms`: one line per mechanism with a motion of
/// its own (a turn driven by another is the page's to work out), in the
/// plan's order: `<mech> <from> <rate> <start_rel_ms> <stop_rel_ms>
/// <mode>`, times from now (stop −1: never); a linear motion moved on to
/// now (`from` its pose now).
pub fn frame(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<String> {
    let b = crate::place::get();
    let k = Knobs::read(r)?;
    let mut out = String::from("mech\n");
    for (i, d) in b.plan.mechs.iter().enumerate() {
        if let (MechKind::Turn, Driver::Mech(_)) = (d.kind, d.driver) {
            continue;
        }
        let row = rebased(b, i, &row_now(r, b, i, &k)?, now_ms, &k);
        let rel = |t: u64| i128::from(t) - i128::from(now_ms);
        let stop = if row.stop_ms == FOREVER { -1 } else { rel(row.stop_ms).max(0) };
        out.push_str(&format!("{i} {} {} {} {stop} {}\n", row.from, row.rate, rel(row.start_ms), row.mode));
    }
    Ok(out)
}

fn write(tx: &mut ArenaWrite<'_>, i: usize, row: MechRow) -> fold3::Result<()> {
    tx.mechs.upsert(i as u32, row)
}

/// A linear motion for mechanism `i` from its pose at `now`: `rate` a
/// second within `window`.
fn set_linear(tx: &mut ArenaWrite<'_>, b: &Built, i: usize, rate: i64, window: (u64, u64), now: u64, k: &Knobs) -> fold3::Result<()> {
    let r = tx.read();
    let p = pose(&r, b, i, now, k)?;
    drop(r);
    let p = if b.plan.mechs[i].kind == MechKind::Turn { p.rem_euclid(TURN) } else { p };
    let rate = i32::try_from(rate).unwrap_or(0);
    write(tx, i, MechRow { from: p.round() as i32, since_ms: now, rate, start_ms: window.0.max(now), stop_ms: window.1, mode: LINEAR })
}

/// (The ladder, slice 2) the slide named `name` sent up (`open`) or down
/// at `rate` mm/s, from where it is at `now`; nothing when the plan has
/// none. Its own writes, in the caller's transaction.
pub fn drive(tx: &mut ArenaWrite<'_>, name: &str, open: bool, rate: i64, now: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let Some(i) = b.plan.mechs.iter().position(|d| d.name == name) else { return Ok(()) };
    let k = Knobs::read(&tx.read())?;
    set_linear(tx, b, i, if open { rate } else { -rate }, (now, FOREVER), now, &k)
}

/// (The ladder, slice 2) The stored motion of the mechanism named
/// `name` (its start, as built, when it has none), or None when the plan
/// has none.
pub fn row_named(r: &ArenaRead<'_>, name: &str) -> fold3::Result<Option<MechRow>> {
    let b = crate::place::get();
    let Some(i) = b.plan.mechs.iter().position(|d| d.name == name) else { return Ok(None) };
    let k = Knobs::read(r)?;
    row_now(r, b, i, &k).map(Some)
}

/// When mechanism `i`'s driver turns, from `now` (its window rebased);
/// always for one with no driver.
fn window_of(r: &ArenaRead<'_>, b: &Built, i: usize, now: u64, k: &Knobs) -> fold3::Result<(u64, u64)> {
    match b.plan.mechs[i].driver {
        Driver::Mech(j) => {
            let row = row_now(r, b, j, k)?;
            Ok((row.start_ms.max(now), row.stop_ms))
        }
        _ => Ok((now, FOREVER)),
    }
}

/// Each slide or hinge that moves with mechanism `w` (the wheel), moved
/// on to its new window: `wrow`, the wheel's row just written (a
/// transaction's `read` is of its start: it does not see that write).
fn retime_driven(tx: &mut ArenaWrite<'_>, b: &Built, w: usize, wrow: &MechRow, now: u64, k: &Knobs) -> fold3::Result<()> {
    for (i, d) in b.plan.mechs.iter().enumerate() {
        if d.driver != Driver::Mech(w) || d.kind == MechKind::Turn {
            continue;
        }
        let Some(row) = tx.mechs.get(&(i as u32))? else { continue };
        let window = (wrow.start_ms.max(now), wrow.stop_ms);
        set_linear(tx, b, i, i64::from(row.rate), window, now, k)?;
    }
    Ok(())
}

/// A hinge `i` (a lever) sent toward its hi (`up`) or its lo.
fn throw_lever(tx: &mut ArenaWrite<'_>, b: &Built, i: usize, up: bool, now: u64, k: &Knobs) -> fold3::Result<()> {
    let d = &b.plan.mechs[i];
    if d.kind != MechKind::Hinge {
        return Ok(());
    }
    let sign = if (d.hi >= d.lo) == up { 1 } else { -1 };
    set_linear(tx, b, i, sign * k.lever_mrad_s, (now, FOREVER), now, k)
}

/// (Called in the sluice's transaction, after the levels' rows.) The
/// sluice shut (or opened) at `now`: the wheel stops when the race runs
/// below `mech.wheel_mm` over its bed (or starts when it rises past it),
/// what moves with the wheel follows, the sluice's gate goes down (or up)
/// at `mech.gate_mm_s` and its lever over.
pub fn sluice_moved(tx: &mut ArenaWrite<'_>, shut: bool, now: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let r = tx.read();
    let k = Knobs::read(&r)?;
    let wk = crate::water::Knobs::read(&r)?;
    let fill = wk.fill_mm_s.max(1);
    let wheels: Vec<usize> = b.plan.mechs.iter().enumerate().filter(|(_, d)| d.driver == Driver::Water).map(|(i, _)| i).collect();
    let mut rows = Vec::new();
    for &w in &wheels {
        let d = &b.plan.mechs[w];
        let Some(basin_i) = crate::water::basin_at(b, d.pivot[0], d.pivot[2]) else { continue };
        let basin = &b.plan.basins[basin_i];
        let level = i64::from(crate::water::level_now(basin, r.water.get(&(basin_i as u32))?, now, fill));
        let threshold = i64::from(basin.bottom) + k.wheel_mm;
        let ms = |mm: i64| now + u64::try_from(mm.max(0) * 1000 / fill).unwrap_or(0);
        let (start, stop) = if shut { (now, if level > threshold { ms(level - threshold) } else { now }) } else { (if level >= threshold { now } else { ms(threshold - level) }, FOREVER) };
        let p = pose(&r, b, w, now, &k)?.rem_euclid(TURN);
        rows.push((w, MechRow { from: p.round() as i32, since_ms: now, rate: i32::try_from(k.wheel_mrad_s).unwrap_or(0), start_ms: start, stop_ms: stop, mode: LINEAR }));
    }
    drop(r);
    for (w, row) in rows {
        write(tx, w, row)?;
        retime_driven(tx, b, w, &row, now, &k)?;
    }
    for (u, def) in b.plan.uses.iter().enumerate() {
        if def.action != Action::Sluice {
            continue;
        }
        let gate = def.target;
        let g = &b.plan.mechs[gate];
        // (shut: the gate toward its lo, down)
        let toward_lo = if g.lo <= g.hi { -1 } else { 1 };
        let rate = if shut { toward_lo } else { -toward_lo } * k.gate_mm_s;
        set_linear(tx, b, gate, rate, (now, FOREVER), now, &k)?;
        if let Some(lever) = use_mech(b, u) {
            throw_lever(tx, b, lever, shut, now, &k)?;
        }
    }
    Ok(())
}

/// The mechanism a `use` line's thing is, if it is one.
fn use_mech(b: &Built, u: usize) -> Option<usize> {
    b.plan.mechs.iter().position(|m| m.name == b.plan.uses[u].thing)
}

/// The least distance (mm) from `p` to the blocks of `use` thing `u` where
/// they are now (gone blocks left out); None when all are gone.
fn reach_to(r: &ArenaRead<'_>, b: &Built, u: usize, p: [i32; 3], now: u64, k: &Knobs) -> fold3::Result<Option<f64>> {
    let mut best: Option<f64> = None;
    for &id in &b.use_blocks[u] {
        if r.place_changes.get(&id)?.is_some_and(|s| s.level >= BlockState::GONE) {
            continue;
        }
        let at = match b.mech_of.get(id as usize).copied().flatten() {
            Some(m) => {
                let m = usize::from(m);
                let row = row_now(r, b, m, k)?;
                posed(b, m, id, pose(r, b, m, now, k)?, &row)
            }
            None => b.block(id).map(|k| ([0, 1, 2].map(|a| f64::from(k[a] + k[3 + a]) / 2.0), [0, 1, 2].map(|a| f64::from(k[3 + a] - k[a]) / 2.0))),
        };
        let Some((mid, half)) = at else { continue };
        let d2: f64 = (0..3).map(|a| ((mid[a] - f64::from(p[a])).abs() - half[a]).max(0.0).powi(2)).sum();
        let d = d2.sqrt();
        best = Some(best.map_or(d, |b: f64| b.min(d)));
    }
    Ok(best)
}

/// Why something done to a mechanism was refused, as the page is told.
fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::matter::Refused(why)))
}

/// What E did (the page's offer follows the frame; this is for a test).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Done {
    Sluice(bool),
    Lift(bool),
    Dropped,
    Lever,
    Wind(bool),
    Door(bool),
    Pushed,
    /// (The ladder, slice 2) the bell rung: your gate lowering.
    Bell,
    /// (The ladder, slice 3) the terminal: nothing here (the page's panel).
    Terminal,
    /// (The gun range, slice 2) the ammo crate: the rig filled.
    Ammo,
}

/// `body`, held last at `at` (feet, mm), does `use` line `u` at `now`
/// (see the module): refused when it is not within `mech.reach_mm` of
/// the thing (from its chest), or the thing cannot do it now. One
/// transaction.
pub fn use_thing(db: &Db<Arena>, body: BodyId, u: usize, at: Option<[i32; 3]>, now: u64) -> Result<Done, String> {
    let b = crate::place::get();
    let Some(def) = b.plan.uses.get(u).cloned() else {
        return Err(format!("there is no thing {u} to use"));
    };
    db.write(|tx| {
        let r = tx.read();
        let k = Knobs::read(&r)?;
        let Some(p) = at else { return refuse(format!("body {body} has not been seen")) };
        let chest = [p[0], p[1] + CHEST_MM, p[2]];
        match reach_to(&r, b, u, chest, now, &k)? {
            None => return refuse(format!("the {} is gone", def.thing)),
            Some(d) if d > k.reach_mm as f64 => return refuse(format!("the {} is out of reach ({d:.0} mm from {p:?}, reach {})", def.thing, k.reach_mm)),
            _ => {}
        }
        let t = def.target;
        let td = &b.plan.mechs[t];
        let row = row_now(&r, b, t, &k)?;
        let pz = pose_row(b, t, &row, now, &k);
        let (lo, hi) = (f64::from(td.lo.min(td.hi)), f64::from(td.lo.max(td.hi)));
        let lever = use_mech(b, u).filter(|&m| m != t);
        match def.action {
            Action::Sluice => {
                let shut = !crate::water::shut(&r)?;
                drop(r);
                crate::water::sluice_in(tx, shut, now)?;
                Ok(Done::Sluice(shut))
            }
            Action::Lift => {
                let up = !((row.rate > 0 && pz < hi - 0.5) || pz >= hi - 0.5);
                let window = window_of(&r, b, t, now, &k)?;
                drop(r);
                set_linear(tx, b, t, if up { k.lift_mm_s } else { -k.lift_mm_s }, window, now, &k)?;
                if let Some(l) = lever {
                    throw_lever(tx, b, l, up, now, &k)?;
                }
                Ok(Done::Lift(up))
            }
            Action::Drop => {
                let lever_up = lever.map(|l| pose(&r, b, l, now, &k)).transpose()?.map(|lp| {
                    let ld = &b.plan.mechs[lever.unwrap_or(0)];
                    (lp - f64::from(ld.lo)).abs() * 2.0 > f64::from((ld.hi - ld.lo).abs())
                });
                drop(r);
                if lever_up == Some(true) {
                    // (pulled back: it resets, nothing more)
                    if let Some(l) = lever {
                        throw_lever(tx, b, l, false, now, &k)?;
                    }
                    return Ok(Done::Lever);
                }
                if let Some(l) = lever {
                    throw_lever(tx, b, l, true, now, &k)?;
                }
                fall(tx, b, t, now, &k)?;
                Ok(Done::Dropped)
            }
            Action::Wind => {
                if row.mode == FALL && pz > lo + 0.5 {
                    return refuse(format!("the {} is falling", td.name));
                }
                let lower = (row.mode == LINEAR && row.rate > 0 && pz < hi - 0.5) || pz >= hi - 0.5;
                if !lower && held_down(&r, b, t)? {
                    return refuse(format!("what held the {} is gone: the windlass will not hold it", td.name));
                }
                drop(r);
                set_linear(tx, b, t, if lower { -k.wind_mm_s } else { k.wind_mm_s }, (now, FOREVER), now, &k)?;
                Ok(Done::Wind(!lower))
            }
            Action::Door => {
                let sign: i64 = if td.hi >= td.lo { 1 } else { -1 };
                let heading_open = row.mode == LINEAR && i64::from(row.rate) * sign > 0;
                let at_open = (pz - f64::from(td.hi)).abs() < 1.0;
                let close = (heading_open && !at_open) || at_open || (row.rate == 0 && crate::place::hinge_open(td, pz));
                drop(r);
                set_linear(tx, b, t, if close { -sign * k.door_mrad_s } else { sign * k.door_mrad_s }, (now, FOREVER), now, &k)?;
                Ok(Done::Door(!close))
            }
            Action::Bell => {
                // (slice 5: or it was spared, through its gate)
                let Some(ended) = crate::ladder::ended_at(&r)? else {
                    return refuse("the opponent still stands: the bell rings between bouts".into());
                };
                if body != crate::bodies::PLAYER {
                    return refuse("only you ring the bell".into());
                }
                if !crate::ladder::inside(p) {
                    return refuse("ring the bell from inside the square".into());
                }
                if crate::ladder::rung_for(&row, ended) {
                    return refuse("the bell has rung".into());
                }
                drop(r);
                set_linear(tx, b, t, -crate::ladder::GATE_MM_S, (now, FOREVER), now, &k)?;
                Ok(Done::Bell)
            }
            Action::Terminal => Ok(Done::Terminal),
            Action::Ammo => {
                drop(r);
                crate::gun::restock(tx, body)?;
                Ok(Done::Ammo)
            }
            Action::Push => {
                if td.kind != MechKind::Swing || loose(&r, b, t)? {
                    return refuse(format!("the {} does not swing", td.name));
                }
                let c = middle(b, t);
                let dir = [c[0] - f64::from(p[0]), c[2] - f64::from(p[2])];
                let yaw = dir[0].atan2(dir[1]);
                let amp = if row.mode == SWING { f64::from(row.from) * (-(now.saturating_sub(row.start_ms) as f64) / k.swing_ms.max(1) as f64).exp() } else { 0.0 };
                let amp = (amp + k.push_mrad as f64).min(f64::from(td.hi));
                drop(r);
                write(tx, t, MechRow { from: amp.round() as i32, since_ms: now, rate: (yaw * 1000.0).round() as i32, start_ms: now, stop_ms: FOREVER, mode: SWING })?;
                Ok(Done::Pushed)
            }
        }
    })
    .map_err(crate::matter::refusal)
}

/// Whether a `hold` part of mechanism `i` has gone (it no longer holds).
fn held_down(r: &ArenaRead<'_>, b: &Built, i: usize) -> fold3::Result<bool> {
    for (h, def) in b.plan.holds.iter().enumerate() {
        if def.mech != i {
            continue;
        }
        for &id in &b.hold_blocks[h] {
            if r.place_changes.get(&id)?.is_some_and(|s| s.level >= BlockState::GONE) {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// Slide `i` lets go at `now`: it falls from where it is to its lo (not
/// when it is already falling or down).
fn fall(tx: &mut ArenaWrite<'_>, b: &Built, i: usize, now: u64, k: &Knobs) -> fold3::Result<()> {
    let d = &b.plan.mechs[i];
    if d.kind != MechKind::Slide {
        return Ok(());
    }
    let r = tx.read();
    let row = row_now(&r, b, i, k)?;
    let p = pose_row(b, i, &row, now, k);
    drop(r);
    if row.mode == FALL || p <= f64::from(d.lo.min(d.hi)) + 0.5 {
        return Ok(());
    }
    write(tx, i, MechRow { from: p.round() as i32, since_ms: now, rate: 0, start_ms: now, stop_ms: FOREVER, mode: FALL })
}

/// (Called where a block goes: cut through, knocked out, burnt.) Block
/// `id` gone at `now`: a mechanism it held up (a `hold` part) falls.
pub fn block_gone(tx: &mut ArenaWrite<'_>, id: u32, now: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let hit: Vec<usize> = b.plan.holds.iter().enumerate().filter(|(h, _)| b.hold_blocks[*h].contains(&id)).map(|(_, d)| d.mech).collect();
    if hit.is_empty() {
        return Ok(());
    }
    let k = Knobs::read(&tx.read())?;
    for m in hit {
        fall(tx, b, m, now, &k)?;
    }
    Ok(())
}

/// `body`, held at `pos` (feet, mm), stands on a pressure plate at `now`:
/// what it trips is tripped (a hinge opens, a slide falls), once. Refused
/// when it does not stand on one. One transaction.
pub fn plate(db: &Db<Arena>, body: BodyId, pos: [i32; 3], now: u64) -> Result<(), String> {
    let b = crate::place::get();
    let on = b.plan.plates.iter().enumerate().position(|(i, _)| {
        b.plate_blocks[i].iter().any(|&id| {
            b.block(id).is_some_and(|k| pos[0] >= k[0] - 100 && pos[0] < k[3] + 100 && pos[2] >= k[2] - 100 && pos[2] < k[5] + 100 && (pos[1] - k[4]).abs() <= 150)
        })
    });
    let Some(p) = on else { return Err(format!("body {body} is not on a plate")) };
    db.write(|tx| {
        let k = Knobs::read(&tx.read())?;
        for &t in &b.plan.plates[p].targets {
            let d = &b.plan.mechs[t];
            match d.kind {
                MechKind::Hinge => {
                    let r = tx.read();
                    let row = row_now(&r, b, t, &k)?;
                    drop(r);
                    let sign: i32 = if d.hi >= d.lo { 1 } else { -1 };
                    if row.rate * sign <= 0 {
                        set_linear(tx, b, t, i64::from(sign) * k.lever_mrad_s, (now, FOREVER), now, &k)?;
                    }
                }
                MechKind::Slide => fall(tx, b, t, now, &k)?,
                _ => {}
            }
        }
        Ok(())
    })
    .map_err(|e: fold3::Error| e.to_string())
}

/// A body caught by a moving part, as the page says it: the body, the
/// mechanism, the block of it that caught it, what was caught (0 the body,
/// 1 the weapon in its left hand, 2 its right's, jammed in the part) and
/// the body's pose (held by the session, `place::Held`).
#[derive(Clone, Debug, PartialEq)]
pub struct Caught {
    pub body: BodyId,
    pub mech: u16,
    pub block: u32,
    pub what: u8,
    pub pose: Pose,
}

/// What a caught line came to.
#[derive(Clone, Debug, PartialEq)]
pub enum Outcome {
    /// The part stalled on it.
    Stalled,
    /// A jammed weapon was ground (the wear rule's answer).
    Ground,
    /// The body was struck.
    Struck(Struck),
    /// Nothing landed (a blow of no force).
    Nothing,
}

/// Mechanism `i`'s mass (g): its blocks' volumes by their materials'.
fn mass_g(b: &Built, i: usize) -> i64 {
    b.mech_blocks[i]
        .iter()
        .filter_map(|&id| b.block(id))
        .map(|k| {
            let density = b.plan.materials.get(k[6] as usize).map_or(0, |m| m.density);
            i64::from(k[3] - k[0]) * i64::from(k[4] - k[1]) * i64::from(k[5] - k[2]) * i64::from(density) / 1_000_000
        })
        .sum()
}

/// A part's face moving through `placed` (a body as posed) along unit
/// `dir`, where it meets the body: the voxels within 150 mm of `near`
/// (the part's box, mm). Down: a level face coming down onto them (a
/// falling piece's, `matter::crush_path`); up: rising under them (a
/// fall's slab, `fall::slab_path`); else a level segment across them,
/// square to `dir`, moving `fall::DEPTH_MM` through them from their near
/// side. With its length.
pub fn path(placed: &[Placed], dir: [f64; 3], near: ([f64; 3], [f64; 3]), yaw_mrad: i32) -> Option<(Vec<Sample>, i32)> {
    let (mid, half) = near;
    let m = 150.0;
    let patch: Vec<Placed> = placed
        .iter()
        .filter(|p| (0..3).all(|a| (f64::from(p.world_mm[a]) - mid[a]).abs() <= half[a] + m))
        .cloned()
        .collect();
    if patch.is_empty() {
        return None;
    }
    if dir[1] < -0.7 {
        return crate::matter::crush_path(&patch, yaw_mrad);
    }
    if dir[1] > 0.7 {
        return crate::fall::slab_path(&patch, yaw_mrad);
    }
    let len = (dir[0] * dir[0] + dir[2] * dir[2]).sqrt().max(1e-6);
    let d = [dir[0] / len, dir[2] / len];
    let a = [-d[1], d[0]];
    let n = patch.len() as f64;
    let c = [0, 1, 2].map(|k| patch.iter().map(|p| f64::from(p.world_mm[k])).sum::<f64>() / n);
    let along = |p: &Placed| f64::from(p.world_mm[0]) * d[0] + f64::from(p.world_mm[2]) * d[1];
    let spread = patch.iter().map(|p| ((f64::from(p.world_mm[0]) - c[0]) * a[0] + (f64::from(p.world_mm[2]) - c[2]) * a[1]).abs()).fold(0.0, f64::max);
    let v = f64::from(crate::voxels::VOXEL_MM);
    let slab = f64::from(crate::fall::SLAB_HALF_MM);
    let half_len = spread + slab;
    let lead = patch.iter().map(along).fold(f64::INFINITY, f64::min) - v / 2.0 - slab - 5.0;
    let c_along = c[0] * d[0] + c[2] * d[1];
    const SAMPLES: usize = 9;
    let path = (0..SAMPLES)
        .map(|i| {
            let s = lead + f64::from(crate::fall::DEPTH_MM) * i as f64 / (SAMPLES - 1) as f64;
            let o = [c[0] + d[0] * (s - c_along), c[2] + d[1] * (s - c_along)];
            Sample {
                base: [(o[0] - a[0] * half_len) as f32, c[1] as f32, (o[1] - a[1] * half_len) as f32],
                tip: [(o[0] + a[0] * half_len) as f32, c[1] as f32, (o[1] + a[1] * half_len) as f32],
            }
        })
        .collect();
    Some((path, (2.0 * half_len).ceil() as i32))
}

/// What a caught line comes to, judged (see the module) and done: a stall
/// (one transaction), a jammed weapon ground (`stone::meet`'s), or a
/// strike (`strike::apply_landing`'s, then a swing's swing lessened).
pub fn caught(db: &Db<Arena>, c: &Caught, now: u64) -> Result<Outcome, String> {
    let b = crate::place::get();
    let i = usize::from(c.mech);
    if i >= b.plan.mechs.len() || !b.mech_blocks[i].contains(&c.block) {
        return Err(format!("block {} is not of mechanism {}", c.block, c.mech));
    }
    if c.what > 2 {
        return Err("caught: what is 0 (the body), 1 or 2 (a hand's weapon)".into());
    }
    let p = c.pose.clamped().pos_mm;
    // (judged as `r` holds it)
    let judged = db
        .read(|r| -> fold3::Result<Result<(Knobs, usize, MechRow, f64, ([f64; 3], [f64; 3])), String>> {
            if !r.bodies.contains(&c.body)? || r.pieces.get(&c.body)?.is_some() {
                return Ok(Err(format!("body {} cannot be caught", c.body)));
            }
            if r.place_changes.get(&c.block)?.is_some_and(|s| s.level >= BlockState::GONE) {
                return Ok(Err(format!("block {} is gone", c.block)));
            }
            let k = Knobs::read(r)?;
            if !moved_lately(r, b, i, now, &k)? {
                return Ok(Err(format!("mechanism {} is still", b.plan.mechs[i].name)));
            }
            let ro = root(b, i);
            let row_root = row_now(r, b, ro, &k)?;
            let row_i = row_now(r, b, i, &k)?;
            let Some(at) = posed(b, i, c.block, pose(r, b, i, now, &k)?, &row_i) else {
                return Ok(Err(format!("there is no block {}", c.block)));
            };
            let (mid, half) = at;
            let reach_xz = f64::from(crate::place::HULL_MM) + half[0].max(half[2]) + 400.0;
            let dxz = ((mid[0] - f64::from(p[0])).powi(2) + (mid[2] - f64::from(p[2])).powi(2)).sqrt();
            let y = f64::from(p[1]);
            if dxz > reach_xz || mid[1] + half[1] < y - 400.0 || mid[1] - half[1] > y + BODY_MM + 400.0 {
                return Ok(Err(format!("block {} is not where body {} was held", c.block, c.body)));
            }
            Ok(Ok((k, ro, row_root, speed(b, ro, &row_root, now, &k), at)))
        })
        .map_err(|e| format!("could not judge the catch: {e}"))??;
    let (k, ro, row, spd, at) = judged;
    let rd = &b.plan.mechs[ro];
    // (what drives it: the mill's water, a hand; nothing stops a fall or a swing)
    let drive = if row.mode != LINEAR {
        i64::MAX
    } else if rd.driver == Driver::Water || matches!(rd.driver, Driver::Mech(j) if b.plan.mechs[j].driver == Driver::Water) {
        k.mill_drive
    } else {
        k.hand_drive
    };
    let hold = if c.what == 0 { k.body_hold } else { k.blade_hold };
    if hold >= drive {
        db.write(|tx| {
            let r = tx.read();
            let row = row_now(&r, b, ro, &k)?;
            drop(r);
            let stall = u64::try_from(k.stall_ms.max(0)).unwrap_or(0);
            let r2 = tx.read();
            let p = pose(&r2, b, ro, now, &k)?;
            drop(r2);
            let p = if rd.kind == MechKind::Turn { p.rem_euclid(TURN) } else { p };
            let stalled = MechRow { from: p.round() as i32, since_ms: now, start_ms: now + stall, ..row };
            write(tx, ro, stalled)?;
            if rd.driver == Driver::Water {
                retime_driven(tx, b, ro, &stalled, now, &k)?;
            }
            Ok(())
        })
        .map_err(|e: fold3::Error| e.to_string())?;
        return Ok(Outcome::Stalled);
    }
    let d = &b.plan.mechs[i];
    let rel = [at.0[0] - f64::from(d.pivot[0]), at.0[1] - f64::from(d.pivot[1]), at.0[2] - f64::from(d.pivot[2])];
    // (a turning part's teeth: its speed at the block, its pose's rate × the reach from its axis)
    let ratio = if ro == i { 1.0 } else { f64::from(d.ratio_pm).abs() / 1000.0 };
    let radius = {
        let mut r2 = 0.0;
        for a in 0..3 {
            if a != d.axis {
                r2 += rel[a] * rel[a];
            }
        }
        r2.sqrt()
    };
    if c.what != 0 {
        let teeth = if d.kind == MechKind::Turn { spd * ratio * radius / 1000.0 } else { spd };
        let m = crate::stone::Meeting {
            body: c.body,
            hand: c.what - 1,
            attack: None,
            along_pm: 800,
            axis_cos_pm: 0,
            speed_mm_s: i32::try_from(teeth.round() as i64).unwrap_or(i32::MAX).max(1),
            surface: 0,
            block: Some(c.block),
        };
        crate::stone::meet(db, &m, Some(p), now)?;
        return Ok(Outcome::Ground);
    }
    let mk = db.read(|r| crate::matter::Knobs::read(r)).map_err(|e| e.to_string())?;
    let (units, dir, face_speed) = match (row.mode, rd.kind) {
        (FALL, _) => {
            let dropped = (f64::from(row.from) - pose_row(b, ro, &row, now, &k)).max(0.0);
            (crate::fall::units(mass_g(b, ro), dropped as i64, 0, mk.blow_pm), [0.0, -1.0, 0.0], spd)
        }
        (SWING, _) => {
            // (the bob's speed, mm/s: too slow, it nudges and does not strike)
            let v = spd * swing_len(b, ro) / 1000.0;
            if v < k.swing_hit_mm_s as f64 {
                return Err(format!("the {} swings too slowly to strike", rd.name));
            }
            let drop_eq = v * v / (2.0 * G_MM_S2);
            let dt = now.saturating_sub(row.start_ms) as f64 / 1000.0;
            let sign = (omega(b, ro) * dt).cos().signum();
            let w = swing_dir(&row);
            (crate::fall::units(mass_g(b, ro), drop_eq as i64, 0, mk.blow_pm), [w[0] * sign, 0.0, w[1] * sign], v)
        }
        (_, MechKind::Turn) => {
            // (the teeth's way at the body: about the axis, by the turn's sign)
            let mut axis = [0.0; 3];
            let sign = if ro == i { 1.0 } else { f64::from(d.ratio_pm.signum()) };
            axis[d.axis] = f64::from(row.rate.signum()) * sign;
            let body_rel = [f64::from(p[0]) - f64::from(d.pivot[0]), f64::from(p[1]) + 1000.0 - f64::from(d.pivot[1]), f64::from(p[2]) - f64::from(d.pivot[2])];
            let t = [axis[1] * body_rel[2] - axis[2] * body_rel[1], axis[2] * body_rel[0] - axis[0] * body_rel[2], axis[0] * body_rel[1] - axis[1] * body_rel[0]];
            (i32::try_from(k.grind).unwrap_or(0), t, spd * ratio * radius / 1000.0)
        }
        (_, MechKind::Slide) => (i32::try_from(k.press).unwrap_or(0), [0.0, f64::from(row.rate.signum()), 0.0], spd),
        _ => {
            let away = [f64::from(p[0]) - at.0[0], 0.0, f64::from(p[2]) - at.0[2]];
            (i32::try_from(k.press).unwrap_or(0), away, spd)
        }
    };
    if units <= 0 {
        return Ok(Outcome::Nothing);
    }
    let pose_c = c.pose.clamped();
    let placed = db.read(|r| crate::pose::place(r, c.body, &pose_c)).map_err(|e| e.to_string())?;
    let Some((path, length)) = path(&placed, dir, at, pose_c.yaw_mrad) else {
        return Err(format!("the {} did not meet body {}", d.name, c.body));
    };
    let span_ms = i32::try_from(i64::from(crate::fall::DEPTH_MM) * 1000 / (face_speed.max(1.0) as i64).max(1)).unwrap_or(1).clamp(1, crate::strike::MAX_SPAN_MS);
    let g = Ground { weapon: crate::fall::ground(length, mk.area), units };
    let struck = crate::strike::apply_landing(db, c.body, pose_c, path, span_ms, &g, now)?;
    if row.mode == SWING {
        db.write(|tx| {
            let r = tx.read();
            let row = row_now(&r, b, ro, &k)?;
            drop(r);
            let from = (i64::from(row.from) * k.swing_keep_pm / 1000) as i32;
            write(tx, ro, MechRow { from, ..row })
        })
        .map_err(|e: fold3::Error| e.to_string())?;
    }
    Ok(Outcome::Struck(struck))
}

/// (Called where a weapon meets a block, `stone::meet`.) Block `id` struck
/// across `surface` (`stone::SURFACES`: 1..4 the sides): a hung thing it
/// is part of is pushed swinging away from the face met, as E pushes it.
pub fn pushed(tx: &mut ArenaWrite<'_>, id: u32, surface: u8, now: u64) -> fold3::Result<()> {
    let b = crate::place::get();
    let Some(m) = b.mech_of.get(id as usize).copied().flatten() else { return Ok(()) };
    let i = usize::from(m);
    let d = &b.plan.mechs[i];
    if d.kind != MechKind::Swing || !(1..=4).contains(&surface) {
        return Ok(());
    }
    let r = tx.read();
    if loose(&r, b, i)? {
        return Ok(());
    }
    let k = Knobs::read(&r)?;
    let row = row_now(&r, b, i, &k)?;
    drop(r);
    // (a side's face looks out along −x, +x, −z, +z: the push goes in)
    let dir = match surface {
        1 => [1.0, 0.0],
        2 => [-1.0, 0.0],
        3 => [0.0, 1.0],
        _ => [0.0, -1.0],
    };
    let yaw = f64::atan2(dir[0], dir[1]);
    let amp = if row.mode == SWING { f64::from(row.from) * (-(now.saturating_sub(row.start_ms) as f64) / k.swing_ms.max(1) as f64).exp() } else { 0.0 };
    let amp = (amp + k.push_mrad as f64).min(f64::from(d.hi));
    write(tx, i, MechRow { from: amp.round() as i32, since_ms: now, rate: (yaw * 1000.0).round() as i32, start_ms: now, stop_ms: FOREVER, mode: SWING })
}

/// `R`: every mechanism back at its start.
pub fn clear(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    tx.mechs.clear()
}

#[cfg(test)]
mod tests;
