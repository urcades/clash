//! Items as matter, slice 2a: a meeting of weapons marks both of them
//! where they met ([`crate::wear`]'s rule, on [`crate::items`]' voxels).
//!
//! Where on each item: the place along it the clash measured (the struck
//! weapon's `along_pm`, the attacker's `blade_pm`), moved from the shape
//! row it was held in into the item's own model frame (the one-handed
//! spear is the spear moved along); on a shield's plate, the cell nearest
//! the meeting point, worked out from the blade at the meeting and the
//! plate's placed corners. Which voxels: those of that row (or the nearest
//! row that has any) whose purpose leads, as [`Want`] says (of edges, one:
//! a blade is notched at a meeting, not cut through), else every voxel of
//! the row; on a plate, the outermost voxel of that cell.

use crate::items::{self, EDGE, FACE, POINT, PUSHED};
use crate::schema::{ArenaWrite, BodyId, ItemId, ItemMaterial, ItemVoxel, Weapon};
use crate::strike::Sample;
use crate::wear::{self, Fate, Lead};
use crate::wield::PlateAt;

/// Which voxels of a row meet.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Want {
    /// An edge leads (a cut): its edge voxels.
    Edge,
    /// A point leads (a thrust): its point voxels, wherever they are.
    Point,
    /// A blunt zone leads: its faces.
    Face,
    /// Struck: an edge if the row has one, else a face, else any.
    Struck,
}

/// Where on an item a meeting was.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum At {
    /// So far along its length from its own base, mm (its model frame).
    Along(f64),
    /// A plate's cell (across, along), in voxels from the outline's origin.
    Cell(f64, f64),
}

/// The voxels of `voxels` (key index, voxel) that meet at `at`, `want`
/// leading; `centre0_mm` and `voxel_mm` as the item's model gives them.
pub fn pick(voxels: &[(u16, ItemVoxel)], at: At, want: Want, centre0_mm: i32, voxel_mm: i32) -> Vec<u16> {
    if voxels.is_empty() {
        return Vec::new();
    }
    match at {
        At::Cell(x, y) => {
            let d = |v: &ItemVoxel| (f64::from(v.x) - x).powi(2) + (f64::from(v.y) - y).powi(2);
            let best = voxels.iter().map(|(_, v)| d(v)).fold(f64::INFINITY, f64::min);
            let near: Vec<&(u16, ItemVoxel)> = voxels.iter().filter(|(_, v)| d(v) <= best + 1e-9).collect();
            // the outermost of that cell (the face)
            let (cx, cy) = (near[0].1.x, near[0].1.y);
            near.iter()
                .filter(|(_, v)| v.x == cx && v.y == cy)
                .max_by_key(|(_, v)| v.z)
                .map(|(i, _)| vec![*i])
                .unwrap_or_default()
        }
        At::Along(mm) => {
            if want == Want::Point {
                let points: Vec<u16> =
                    voxels.iter().filter(|(_, v)| v.purpose == POINT).map(|(i, _)| *i).collect();
                if !points.is_empty() {
                    return points;
                }
            }
            let y0 = ((mm - f64::from(centre0_mm)) / f64::from(voxel_mm)).round() as i32;
            // the nearest row that has voxels (the lower on a tie)
            let row = (0..=i32::from(i16::MAX))
                .flat_map(|d| [y0 - d, y0 + d])
                .find(|y| voxels.iter().any(|(_, v)| i32::from(v.y) == *y))
                .unwrap_or(y0);
            let in_row: Vec<&(u16, ItemVoxel)> = voxels.iter().filter(|(_, v)| i32::from(v.y) == row).collect();
            let of = |p: u8| -> Vec<u16> { in_row.iter().filter(|(_, v)| v.purpose == p).map(|(i, _)| *i).collect() };
            let order: &[u8] = match want {
                Want::Edge => &[EDGE],
                Want::Point => &[POINT, EDGE],
                Want::Face => &[FACE],
                Want::Struck => &[EDGE, FACE],
            };
            for &p in order {
                let mut got = of(p);
                if !got.is_empty() {
                    // one edge meets (which of a double edge led is not
                    // known: the first): a blade is notched, not cut
                    // through, at one meeting
                    if p == EDGE {
                        got.truncate(1);
                    }
                    return got;
                }
            }
            in_row.iter().map(|(i, _)| *i).collect()
        }
    }
}

/// The meeting point on a plate: the blade along `path` at `sample_pm` of
/// its time, `blade_pm` along it from base to tip, world mm.
pub fn blade_point(path: &[Sample], sample_pm: i32, blade_pm: i32) -> Option<[f64; 3]> {
    if path.is_empty() {
        return None;
    }
    let f = f64::from(sample_pm.clamp(0, 1000)) / 1000.0 * (path.len() - 1) as f64;
    let k = (f.floor() as usize).min(path.len() - 1);
    let (a, b) = (&path[k], &path[(k + 1).min(path.len() - 1)]);
    let t = f - k as f64;
    let at = |p: [f32; 3], q: [f32; 3]| [0, 1, 2].map(|i| f64::from(p[i]) + (f64::from(q[i]) - f64::from(p[i])) * t);
    let (base, tip) = (at(a.base, b.base), at(a.tip, b.tip));
    let s = f64::from(blade_pm.clamp(0, 1000)) / 1000.0;
    Some([0, 1, 2].map(|i| base[i] + (tip[i] - base[i]) * s))
}

/// Where world point `p` lies on a placed plate, in its outline's own
/// coordinates (across, along mm): the affine map that takes the first
/// three placed corners to the outline's first three points, `p` taken to
/// the plate's plane (least squares).
pub fn on_plate(plate: &PlateAt, outline: &[[i32; 2]], p: [f64; 3]) -> Option<(f64, f64)> {
    if plate.corners.len() < 3 || outline.len() < 3 {
        return None;
    }
    let c = |i: usize| plate.corners[i].map(f64::from);
    let (c0, c1, c2) = (c(0), c(1), c(2));
    let sub = |a: [f64; 3], b: [f64; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let (u, v, w) = (sub(c1, c0), sub(c2, c0), sub(p, c0));
    let (uu, uv, vv, wu, wv) = (dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v));
    let det = uu * vv - uv * uv;
    if det.abs() < 1e-9 {
        return None;
    }
    let a = (wu * vv - wv * uv) / det;
    let b = (wv * uu - wu * uv) / det;
    let o = |i: usize| [f64::from(outline[i][0]), f64::from(outline[i][1])];
    let (o0, o1, o2) = (o(0), o(1), o(2));
    Some((
        o0[0] + a * (o1[0] - o0[0]) + b * (o2[0] - o0[0]),
        o0[1] + a * (o1[1] - o0[1]) + b * (o2[1] - o0[1]),
    ))
}

/// One side of a meeting: the item, where on it, what of it leads, the
/// force it felt (thousandths of momentum) and what led the other side.
#[derive(Clone, Debug)]
pub struct Side {
    pub item: ItemId,
    /// Who holds it (what breaks off it comes off them).
    pub holder: BodyId,
    /// The blow's travel at the meeting, a unit vector × 1000 (what breaks
    /// off flies that way).
    pub dir: [i32; 3],
    pub at: At,
    pub want: Want,
    pub force: i64,
    pub lead: Lead,
}

/// Where along item `own` a place `along_mm` along shape row `shape` (the
/// row it was held as) is, in the item's own frame: the shape's base sits
/// `shape.grip_mm - own.grip_mm` further along (the one-handed spear's).
pub fn own_along(shape: &Weapon, own: &Weapon, along_mm: f64) -> f64 {
    along_mm + f64::from(shape.grip_mm - own.grip_mm)
}

/// What the rule ([`wear::meet`]) does to `side`'s item, voxel by voxel,
/// without writing: (key index, fate) for each voxel met that changes.
pub fn plan(
    r: &crate::schema::ArenaRead<'_>,
    side: &Side,
    materials: &impl Fn(u8) -> Option<ItemMaterial>,
    k: &wear::Knobs,
) -> fold3::Result<Vec<(u16, Fate)>> {
    if side.force < k.floor {
        return Ok(Vec::new());
    }
    let Some(row) = r.items.get(&side.item)? else {
        return Ok(Vec::new());
    };
    let Some(model) = items::model(&row.weapon) else {
        return Ok(Vec::new());
    };
    let voxels = indexed(r, side.item)?;
    // (voxels not its weapon's model's are not marked by its rules)
    if !items::fits(model, voxels.iter().map(|(i, v)| (*i, v))) {
        return Ok(Vec::new());
    }
    let picked = pick(&voxels, side.at, side.want, model.centre0_mm, items::models().voxel_mm);
    let mut out = Vec::new();
    // (weapon damage, slice 4: a blade struck blunt may snap across at the
    // row met, every voxel of it gone: a thin blade's bending strength,
    // from its metal voxels' thicknesses, its parts' as the weapon file
    // gives them)
    if side.want == Want::Struck
        && let Some(&first) = picked.first()
        && let Some((_, v)) = voxels.iter().find(|(j, _)| *j == first)
        && v.purpose == EDGE
        && let Some(own) = r.weapons.get(&row.weapon)?
    {
        let in_row: Vec<&(u16, ItemVoxel)> = voxels.iter().filter(|(_, w)| w.y == v.y).collect();
        let metal: Vec<&&(u16, ItemVoxel)> = in_row.iter().filter(|(_, w)| wear::metal(w.material)).collect();
        let fills: Vec<i64> = metal
            .iter()
            .filter_map(|(j, _)| model.voxels.get(usize::from(*j)).and_then(|m| m.part))
            .filter_map(|p| own.parts.get(usize::from(p)).map(|p| i64::from(p.thickness_mm)))
            .collect();
        let mark = metal.iter().map(|(_, w)| w.mark).max().unwrap_or(0);
        let tough = metal.first().and_then(|(_, w)| materials(w.material)).map_or(1000, |m| crate::forge::blunt_pm(&m));
        if fills.len() == metal.len() && metal.len() == in_row.len() && wear::snaps(side.force, &fills, tough, mark, side.lead, k) {
            return Ok(in_row.iter().map(|(j, _)| (*j, Fate::Gone)).collect());
        }
    }
    for i in picked {
        let Some((_, v)) = voxels.iter().find(|(j, _)| *j == i) else { continue };
        let Some(m) = materials(v.material) else { continue };
        let thin = matches!(v.purpose, EDGE | POINT);
        let fate = wear::meet(side.force, &m, wear::metal(v.material), thin, v.purpose == FACE, v.state, v.mark, side.lead, k);
        // (slice 2b) a brittle voxel struck blunt hard enough shatters
        // across: every voxel of its material in its row goes
        if wear::shatters(side.force, &m, thin, v.mark, side.lead, k) {
            for (j, w) in &voxels {
                if w.y == v.y && w.material == v.material && !out.iter().any(|(o, _)| o == j) {
                    out.push((*j, Fate::Gone));
                }
            }
            continue;
        }
        if fate != Fate::Nothing && !out.iter().any(|(o, _)| *o == i) {
            out.push((i, fate));
        }
    }
    Ok(out)
}

/// Item `item`'s voxels with their key indices.
pub fn indexed(r: &crate::schema::ArenaRead<'_>, item: ItemId) -> fold3::Result<Vec<(u16, ItemVoxel)>> {
    r.item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .map(|row| row.map(|((_, i), v)| (i, v)))
        .collect()
}

/// The owner's spear through plate: whether item `item`'s point is fresh:
/// its model has point voxels and every one is there, unmarked and whole.
pub fn point_fresh(r: &crate::schema::ArenaRead<'_>, item: ItemId, weapon: &str) -> fold3::Result<bool> {
    let Some(model) = items::model(weapon) else {
        return Ok(false);
    };
    let want = model.voxels.iter().filter(|v| v.purpose == POINT).count();
    let fresh = indexed(r, item)?
        .iter()
        .filter(|(_, v)| v.purpose == POINT && v.mark == 0 && v.state == items::WHOLE)
        .count();
    Ok(want > 0 && fresh == want)
}

/// Item `item`'s voxels with their key indices as this transaction has
/// left them (its removals and changes; a voxel it added is not seen).
pub fn indexed_now(tx: &ArenaWrite<'_>, item: ItemId) -> fold3::Result<Vec<(u16, ItemVoxel)>> {
    let mut out = Vec::new();
    for (i, _) in indexed(&tx.read(), item)? {
        if let Some(v) = tx.item_voxels.get(&(item, i))? {
            out.push((i, v));
        }
    }
    Ok(out)
}

/// What of its yield in shear a board's voxel costs an edge that cuts right
/// through it, per mille (see [`cleave`]).
const CLEAVE_PM: i64 = 100;

/// What an edge or a point harder than steel does to a shield's board.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cleft {
    /// The voxels it cuts out (key indices).
    pub gone: Vec<u16>,
    /// The share of the blow left when it cut the whole of its line, and so
    /// goes on through (per mille); `None` when the board held it.
    pub left_pm: Option<i64>,
}

/// The cells of a placed plate (voxels from the outline's origin, of
/// `voxel_mm`) that the blade along `path` passes through from `sample_pm`
/// of its time on, in the order it comes to them: where the blade crosses
/// the board at an instant (it stands across it), and where a point of the
/// blade goes from one side to the other (it lies along it).
pub fn swept_cells(path: &[Sample], sample_pm: i32, plate: &PlateAt, outline: &[[i32; 2]], voxel_mm: f64) -> Vec<(i16, i16)> {
    let (Some(first), Some(last)) = (path.first(), path.last()) else { return Vec::new() };
    if plate.corners.len() < 3 {
        return Vec::new();
    }
    let c = |i: usize| plate.corners[i].map(f64::from);
    let (c0, c1, c2) = (c(0), c(1), c(2));
    let sub = |a: [f64; 3], b: [f64; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let (u, v) = (sub(c1, c0), sub(c2, c0));
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let side = |p: [f64; 3]| {
        let w = sub(p, c0);
        w[0] * n[0] + w[1] * n[1] + w[2] * n[2]
    };
    // (points half a cell apart, in time and along the blade)
    let far = |a: [f32; 3], b: [f32; 3]| (0..3).map(|k| f64::from(a[k] - b[k]).powi(2)).sum::<f64>().sqrt();
    let travel: f64 = path.windows(2).map(|w| far(w[0].tip, w[1].tip).max(far(w[0].base, w[1].base))).sum();
    let count = |mm: f64| ((mm / (voxel_mm / 2.0)).ceil() as i32).clamp(1, 400);
    let (times, along) = (count(travel), count(far(first.base, first.tip).max(far(last.base, last.tip))));
    let row = |t: i32| -> Vec<([f64; 3], f64)> {
        let at = sample_pm + (1000 - sample_pm) * t / times;
        (0..=along).filter_map(|s| blade_point(path, at, 1000 * s / along)).map(|p| (p, side(p))).collect()
    };
    let mut cells = Vec::new();
    let mut cross = |a: &([f64; 3], f64), b: &([f64; 3], f64)| {
        if (a.1 < 0.0) == (b.1 < 0.0) {
            return;
        }
        let f = a.1 / (a.1 - b.1);
        let p = [0, 1, 2].map(|k| a.0[k] + (b.0[k] - a.0[k]) * f);
        if let Some((x, y)) = on_plate(plate, outline, p) {
            let cell = ((x / voxel_mm).round() as i16, (y / voxel_mm).round() as i16);
            if !cells.contains(&cell) {
                cells.push(cell);
            }
        }
    };
    let mut before: Vec<([f64; 3], f64)> = Vec::new();
    for t in 0..=times {
        let now = row(t);
        for (a, b) in before.iter().zip(&now) {
            cross(a, b);
        }
        for w in now.windows(2) {
            cross(&w[0], &w[1]);
        }
        before = now;
    }
    cells
}

/// The cut an edge or a point makes in a shield's `voxels` along `cells`
/// ([`swept_cells`]): cell by cell, each for [`CLEAVE_PM`] of what its
/// materials take to be sheared through, while `spare` (thousandths of
/// momentum) pays for it. `spare` is what the blow bites by beyond steel's,
/// so a steel edge cuts nothing out and is stopped as ever. A cell already
/// gone costs nothing: a second blow in the same cut goes on from it.
pub fn cleave(voxels: &[(u16, ItemVoxel)], cells: &[(i16, i16)], spare: i64, materials: &impl Fn(u8) -> Option<ItemMaterial>) -> Cleft {
    let mut left = spare.max(0);
    let mut gone = Vec::new();
    for cell in cells {
        let here = || voxels.iter().filter(|(_, v)| (v.x, v.y) == *cell);
        let cost: i64 = here().filter_map(|(_, v)| materials(v.material)).map(|m| i64::from(m.shear_f.max(0)) * CLEAVE_PM).sum();
        if cost > left {
            return Cleft { gone, left_pm: None };
        }
        left -= cost;
        gone.extend(here().map(|(i, _)| *i));
    }
    let left_pm = (spare > 0 && !cells.is_empty()).then(|| (i128::from(left) * 1000 / i128::from(spare)) as i64);
    Cleft { gone, left_pm }
}

/// Mark `side`'s item by the rule ([`plan`]); the number of its voxels
/// that went.
pub fn mark(
    tx: &ArenaWrite<'_>,
    side: &Side,
    materials: &impl Fn(u8) -> Option<ItemMaterial>,
    k: &wear::Knobs,
) -> fold3::Result<u32> {
    let r = tx.read();
    let fates = plan(&r, side, materials, k)?;
    let voxels = indexed(&r, side.item)?;
    let mut gone = 0;
    for (i, fate) in fates {
        let Some((_, v)) = voxels.iter().find(|(j, _)| *j == i) else { continue };
        let key = (side.item, i);
        match fate {
            Fate::Nothing => {}
            // (weapon damage, slice 7: a mark ends a honing)
            Fate::Marked(level) => tx.item_voxels.upsert(
                key,
                ItemVoxel { mark: level, state: if v.state == items::HONED { items::WHOLE } else { v.state }, ..v.clone() },
            )?,
            Fate::Pushed => tx.item_voxels.upsert(key, ItemVoxel { state: PUSHED, ..v.clone() })?,
            Fate::Gone => {
                tx.item_voxels.remove(&key)?;
                gone += 1;
            }
        }
    }
    Ok(gone)
}

/// The voxels of `voxels` (key index, voxel) still joined to the grip
/// through shared faces: walked from the grip's voxels (behind the base,
/// along the model's rows) or, on a plate, from the voxel nearest its hold
/// (`hold_cell`, in voxels). Whole, marked and pushed-in voxels all hold.
pub fn joined(voxels: &[(u16, ItemVoxel)], centre0_mm: i32, voxel_mm: i32, hold_cell: Option<(f64, f64)>) -> std::collections::HashSet<u16> {
    use std::collections::{HashMap, HashSet, VecDeque};
    let at: HashMap<(i16, i16, i16), u16> = voxels.iter().map(|(i, v)| ((v.x, v.y, v.z), *i)).collect();
    let mut seen: HashSet<u16> = HashSet::new();
    let mut queue: VecDeque<(i16, i16, i16)> = VecDeque::new();
    match hold_cell {
        Some((hx, hy)) => {
            let d = |v: &ItemVoxel| (f64::from(v.x) - hx).powi(2) + (f64::from(v.y) - hy).powi(2);
            if let Some((_, v)) = voxels.iter().min_by(|a, b| d(&a.1).total_cmp(&d(&b.1))) {
                queue.push_back((v.x, v.y, v.z));
            }
        }
        None => {
            for (_, v) in voxels {
                if centre0_mm + i32::from(v.y) * voxel_mm < 0 {
                    queue.push_back((v.x, v.y, v.z));
                }
            }
        }
    }
    while let Some(c) = queue.pop_front() {
        let Some(&i) = at.get(&c) else { continue };
        if !seen.insert(i) {
            continue;
        }
        for (dx, dy, dz) in [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)] {
            let n = (c.0 + dx, c.1 + dy, c.2 + dz);
            if at.contains_key(&n) {
                queue.push_back(n);
            }
        }
    }
    seen
}

/// Whether the struck `side`, marked by the rule, would come apart (some
/// voxel left unjoined to its grip, or too short a stub to hold): what the
/// strike asks before deciding a blow stopped (a broken item does not stop
/// it); and how many of its voxels would go.
pub fn would_break(
    r: &crate::schema::ArenaRead<'_>,
    side: &Side,
    materials: &impl Fn(u8) -> Option<ItemMaterial>,
    k: &wear::Knobs,
) -> fold3::Result<Option<u32>> {
    let fates = plan(r, side, materials, k)?;
    let gone: Vec<u16> = fates.iter().filter(|(_, f)| *f == Fate::Gone).map(|(i, _)| *i).collect();
    if gone.is_empty() {
        return Ok(None);
    }
    let Some(row) = r.items.get(&side.item)? else { return Ok(None) };
    let Some(model) = items::model(&row.weapon) else { return Ok(None) };
    let left: Vec<(u16, ItemVoxel)> = indexed(r, side.item)?.into_iter().filter(|(i, _)| !gone.contains(i)).collect();
    let weapon = r.weapons.get(&row.weapon)?;
    let (parts, _) = split(&left, model.centre0_mm, weapon.as_ref(), k);
    Ok((parts.len() < left.len() || left.is_empty()).then_some(gone.len() as u32))
}

/// Of `left` (an item's voxels), those it keeps in the hand and whether
/// what is kept is a stub too short to hold (shorter than `wear.hold_mm`
/// past the grip; never for a plate).
fn split(left: &[(u16, ItemVoxel)], centre0_mm: i32, weapon: Option<&Weapon>, k: &wear::Knobs) -> (std::collections::HashSet<u16>, bool) {
    let v = items::models().voxel_mm;
    // (a plate's model is in its outline's own coordinates, as its hold)
    let hold = weapon
        .and_then(Weapon::plate)
        .map(|p| (f64::from(p.hold[0]) / f64::from(v), f64::from(p.hold[1]) / f64::from(v)));
    let kept = joined(left, centre0_mm, v, hold);
    let stub = hold.is_none()
        && left
            .iter()
            .filter(|(i, _)| kept.contains(i))
            .map(|(_, x)| i64::from(centre0_mm + i32::from(x.y) * v))
            .max()
            .is_none_or(|far| far * 1000 < k.hold_mm);
    (kept, stub)
}

/// After a meeting took voxels off item `item` (held by `holder`): what is
/// no longer joined to its grip comes off as debris, a new item lying loose
/// as a new piece body moving at `vel`; a stub too short to hold is let
/// go, the whole item debris. The new loose bodies.
pub fn come_apart(
    tx: &mut ArenaWrite<'_>,
    item: ItemId,
    holder: BodyId,
    now_ms: u64,
    vel: [i32; 6],
    k: &wear::Knobs,
) -> fold3::Result<Vec<BodyId>> {
    let r = tx.read();
    let Some(row) = tx.items.get(&item)? else { return Ok(Vec::new()) };
    let Some(model) = items::model(&row.weapon) else { return Ok(Vec::new()) };
    let left = indexed_now(tx, item)?;
    let weapon = r.weapons.get(&row.weapon)?;
    let (kept, stub) = split(&left, model.centre0_mm, weapon.as_ref(), k);
    let off: Vec<(u16, ItemVoxel)> = left.iter().filter(|(i, _)| !kept.contains(i)).cloned().collect();
    let mut made = Vec::new();
    if !off.is_empty() {
        // (the armour stand, 6d: below the stand's ids)
        let id = crate::items::top_id(&r)?;
        // (past every item, this transaction's too: two may break in one)
        let mut debris = id.saturating_add(1);
        while tx.items.get(&debris)?.is_some() {
            debris = debris.saturating_add(1);
        }
        let body = crate::bodies::new_body(tx)?;
        tx.pieces.upsert(
            body,
            crate::schema::PieceRow {
                kind: crate::schema::Kind::Item,
                origin: holder,
                born_ms: now_ms,
                item: items::DEBRIS.to_string(),
                frozen: Vec::new(),
                vel,
                at: crate::bodies::STILL,
                rested: false,
            },
        )?;
        tx.items.upsert(
            debris,
            crate::schema::ItemRow { weapon: items::DEBRIS.to_string(), home: -1, at: crate::schema::Place::Floor(body) },
        )?;
        for (j, (i, v)) in off.into_iter().enumerate() {
            tx.item_voxels.remove(&(item, i))?;
            tx.item_voxels.upsert((debris, j as u16), v)?;
        }
        made.push(body);
    }
    let let_go = |tx: &mut ArenaWrite<'_>| -> fold3::Result<()> {
        for hand in [crate::bodies::LEFT, crate::bodies::RIGHT] {
            if tx.holds.get(&(holder, hand))? == Some(item) {
                tx.holds.remove(&(holder, hand))?;
            }
        }
        Ok(())
    };
    if kept.is_empty() {
        // nothing of it joined to the grip: all of it went as debris
        let_go(tx)?;
        tx.items.remove(&item)?;
    } else if stub {
        // too short to hold: let go, the whole of it debris
        let_go(tx)?;
        tx.items.upsert(item, crate::schema::ItemRow { weapon: items::DEBRIS.to_string(), home: -1, ..row })?;
        made.push(crate::bodies::put_on_floor(tx, item, holder, now_ms, vel)?);
    }
    Ok(made)
}

/// A worn item's edge, row by row (see [`keen_rows`]).
#[derive(Clone, Debug)]
pub struct WornEdge {
    /// Model row → how keen its edge is, per mille (rows of the model
    /// with an edge only).
    rows: std::collections::HashMap<i32, i64>,
    /// What to add to a place along the shape row to have it along the
    /// item's own model, mm.
    offset_mm: f64,
    centre0_mm: i32,
    voxel_mm: i32,
}

impl WornEdge {
    /// How keen the edge is `along_mm` along the shape row it is held as:
    /// its row's, 1000 on a row with no edge in the model.
    pub fn at(&self, along_mm: i32) -> i64 {
        let mm = f64::from(along_mm) + self.offset_mm;
        let y = ((mm - f64::from(self.centre0_mm)) / f64::from(self.voxel_mm)).round() as i32;
        self.rows.get(&y).copied().unwrap_or(1000)
    }
}

/// Item `item`'s edge as worn, held as shape row `shape` of weapon
/// `weapon`: each model row with an edge, the mean keenness of the edge
/// voxels its model has there ([`wear::keen`], a gone one 0: a notch on one
/// side of a double edge halves it). `None` while every voxel of the item
/// is whole and its edge's material is 1000 keen (it cuts exactly as
/// before); an obsidian edge (1600) counts whole too. `None` while every
/// voxel of the item is whole (it cuts exactly as before).
pub fn keen_rows(
    r: &crate::schema::ArenaRead<'_>,
    item: ItemId,
    weapon: &str,
    shape: &Weapon,
) -> fold3::Result<Option<WornEdge>> {
    let Some(model) = items::model(weapon) else {
        return Ok(None);
    };
    let stored = indexed(r, item)?;
    let whole = stored.len() == model.voxels.len() && stored.iter().all(|(_, v)| v.mark == 0 && v.state == items::WHOLE);
    // (slice 2b: an edge of a material keener or duller than 1000 whole,
    // the obsidian's, counts even whole)
    let mut plain_keen = true;
    let edge_materials: std::collections::BTreeSet<u8> =
        model.voxels.iter().filter(|v| v.purpose == EDGE).map(|v| v.material).collect();
    for i in edge_materials {
        let Some(name) = items::MATERIALS.get(usize::from(i)) else { continue };
        if r.item_materials.get(&name.to_string())?.is_some_and(|m| m.keen_pm != 1000) {
            plain_keen = false;
        }
    }
    // (whole with a plain edge, or voxels not its weapon's model's: as before)
    if whole && plain_keen || !items::fits(model, stored.iter().map(|(i, v)| (*i, v))) {
        return Ok(None);
    }
    let voxels: Vec<ItemVoxel> = stored.into_iter().map(|(_, v)| v).collect();
    let Some(own) = r.weapons.get(&weapon.to_string())? else {
        return Ok(None);
    };
    let k = wear::Knobs::read(r)?;
    // (row → (sum of its edge voxels' keenness, how many the model has))
    let mut sums: std::collections::HashMap<i32, (i64, i64)> = std::collections::HashMap::new();
    for v in model.voxels.iter().filter(|v| v.purpose == EDGE) {
        sums.entry(i32::from(v.y)).or_insert((0, 0)).1 += 1;
    }
    for v in voxels.iter().filter(|v| v.purpose == EDGE) {
        let Some(name) = items::MATERIALS.get(usize::from(v.material)) else { continue };
        let Some(m) = r.item_materials.get(&name.to_string())? else { continue };
        if let Some(e) = sums.get_mut(&i32::from(v.y)) {
            e.0 += wear::keen(&m, v.mark, v.state, &k);
        }
    }
    let rows = sums.into_iter().map(|(y, (sum, n))| (y, sum / n.max(1))).collect();
    Ok(Some(WornEdge {
        rows,
        offset_mm: own_along(shape, &own, 0.0),
        centre0_mm: model.centre0_mm,
        voxel_mm: items::models().voxel_mm,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::items::{PLAIN, WHOLE};

    fn vox(x: i16, y: i16, z: i16, purpose: u8) -> ItemVoxel {
        ItemVoxel { x, y, z, material: 0, purpose, zone: 0, state: WHOLE, mark: 0, rgb: [0; 3], matter: vec![], part: 0 }
    }

    #[test]
    fn a_cut_meets_the_edges_of_its_row() {
        let v: Vec<(u16, ItemVoxel)> = vec![
            (0, vox(-1, 4, 0, EDGE)),
            (1, vox(0, 4, 0, EDGE)),
            (2, vox(-1, 5, 0, EDGE)),
            (3, vox(0, -2, 0, PLAIN)),
        ];
        // row 4 is 80..100 mm along (centre 90)
        assert_eq!(pick(&v, At::Along(92.0), Want::Edge, 10, 20), vec![0]);
        // a row past the tip: the nearest row with voxels
        assert_eq!(pick(&v, At::Along(500.0), Want::Edge, 10, 20), vec![2]);
        // a shaft row: every voxel of it
        assert_eq!(pick(&v, At::Along(-30.0), Want::Edge, 10, 20), vec![3]);
    }

    #[test]
    fn a_thrust_meets_the_point() {
        let v: Vec<(u16, ItemVoxel)> = vec![(0, vox(0, 0, 0, PLAIN)), (1, vox(0, 9, 0, POINT))];
        assert_eq!(pick(&v, At::Along(0.0), Want::Point, 10, 20), vec![1]);
    }

    #[test]
    fn a_plate_meets_the_outer_voxel_of_its_cell() {
        let v: Vec<(u16, ItemVoxel)> = vec![(0, vox(2, 3, 0, PLAIN)), (1, vox(2, 3, 1, FACE)), (2, vox(5, 5, 1, FACE))];
        assert_eq!(pick(&v, At::Cell(2.2, 2.9), Want::Struck, 0, 20), vec![1]);
    }

    #[test]
    fn a_point_on_a_plate_is_in_its_outline_coordinates() {
        // a square plate laid flat, its outline (0,0) (100,0) (100,100)
        let plate = PlateAt { corners: vec![[10, 0, 0], [110, 0, 0], [110, 0, 100]], half_mm: 5 };
        let outline = [[0, 0], [100, 0], [100, 100]];
        let (a, l) = on_plate(&plate, &outline, [60.0, 7.0, 30.0]).unwrap();
        assert!((a - 50.0).abs() < 1e-6 && (l - 30.0).abs() < 1e-6, "{a} {l}");
    }

    fn arena() -> fold3::schema::Db<crate::schema::Arena> {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn item_of(db: &fold3::schema::Db<crate::schema::Arena>, weapon: &str) -> ItemId {
        db.read(|r| -> fold3::Result<ItemId> {
            for row in r.items.iter() {
                let (id, i) = row?;
                if i.weapon == weapon {
                    return Ok(id);
                }
            }
            panic!("no {weapon}")
        })
        .unwrap()
    }

    fn materials(db: &fold3::schema::Db<crate::schema::Arena>) -> Vec<Option<ItemMaterial>> {
        db.read(|r| items::MATERIALS.iter().map(|n| r.item_materials.get(&n.to_string())).collect::<fold3::Result<Vec<_>>>()).unwrap()
    }

    /// A heavy edge through a spear's shaft: the shaft's row goes, the head
    /// end comes off as debris lying loose, and the spear in hand is as
    /// long as what is left (its point gone, so it no longer pierces).
    #[test]
    fn a_shaft_cut_through_comes_apart() {
        let db = arena();
        let spear = item_of(&db, "spear");
        let mats = materials(&db);
        let material = |i: u8| mats.get(usize::from(i)).cloned().flatten();
        let k = db.read(|r| wear::Knobs::read(r)).unwrap();
        let side = Side { item: spear, holder: crate::bodies::PLAYER, dir: [1000, 0, 0], at: At::Along(600.0), want: Want::Struck, force: 1_000_000, lead: Lead::Sharp };
        assert_eq!(db.read(|r| would_break(r, &side, &material, &k)).unwrap(), Some(2));
        let before = db.read(|r| items::voxels_of(r, spear)).unwrap().len();
        let made = db
            .write(|tx| {
                let gone = mark(tx, &side, &material, &k)?;
                assert_eq!(gone, 2);
                come_apart(tx, spear, crate::bodies::PLAYER, 1000, [2000, 0, 0, 0, 0, 0], &k)
            })
            .unwrap();
        assert_eq!(made.len(), 1);
        db.read(|r| -> fold3::Result<()> {
            let piece = r.pieces.get(&made[0])?.unwrap();
            assert_eq!(piece.item, items::DEBRIS);
            let (debris, row) = r.items.iter().map(|x| x.unwrap()).find(|(_, i)| i.at == crate::schema::Place::Floor(made[0])).unwrap();
            assert_eq!(row.weapon, items::DEBRIS);
            let kept = items::voxels_of(r, spear)?.len();
            let off = items::voxels_of(r, debris)?.len();
            assert_eq!(kept + off + 2, before);
            assert!(kept > 0 && off > 0);
            let row = r.weapons.get(&"spear".to_string())?.unwrap();
            let worn = items::worn_row(r, spear, "spear", row.clone())?;
            assert!(worn.zones.last().unwrap().to_mm <= 600, "{:?}", worn.zones);
            assert!(worn.zones.iter().all(|z| z.contact != crate::schema::Contact::Piercing));
            Ok(())
        })
        .unwrap();
    }

    /// A light blow marks an edge; a whole item cuts exactly as before
    /// (no worn edge), a marked one less keenly there.
    #[test]
    fn a_marked_edge_cuts_less_keenly_there() {
        let db = arena();
        let sword = item_of(&db, "broadsword");
        let row = db.read(|r| r.weapons.get(&"broadsword".to_string())).unwrap().unwrap();
        assert!(db.read(|r| keen_rows(r, sword, "broadsword", &row)).unwrap().is_none());
        let mats = materials(&db);
        let material = |i: u8| mats.get(usize::from(i)).cloned().flatten();
        let k = db.read(|r| wear::Knobs::read(r)).unwrap();
        let t = wear::threshold(&material(0).unwrap(), true, 0, Lead::Blunt, &k);
        let side = Side { item: sword, holder: crate::bodies::PLAYER, dir: [0; 3], at: At::Along(410.0), want: Want::Edge, force: t * k.mark_pm / 1000, lead: Lead::Blunt };
        assert_eq!(db.write(|tx| mark(tx, &side, &material, &k)).unwrap(), 0);
        let worn = db.read(|r| keen_rows(r, sword, "broadsword", &row)).unwrap().unwrap();
        // (a double edge, one side scuffed: the mean of the two)
        assert_eq!(worn.at(410), (1000 + k.keen_pm[0]) / 2);
        assert_eq!(worn.at(100), 1000);
        // R puts it back whole
        crate::bodies::reset(&db).unwrap();
        assert!(db.read(|r| keen_rows(r, sword, "broadsword", &row)).unwrap().is_none());
    }

    /// Debris cannot be taken.
    #[test]
    fn debris_cannot_be_taken() {
        let db = arena();
        let spear = item_of(&db, "spear");
        let mats = materials(&db);
        let material = |i: u8| mats.get(usize::from(i)).cloned().flatten();
        let k = db.read(|r| wear::Knobs::read(r)).unwrap();
        let side = Side { item: spear, holder: crate::bodies::PLAYER, dir: [0; 3], at: At::Along(600.0), want: Want::Struck, force: 1_000_000, lead: Lead::Sharp };
        let made = db
            .write(|tx| {
                mark(tx, &side, &material, &k)?;
                come_apart(tx, spear, crate::bodies::PLAYER, 1000, [0; 6], &k)
            })
            .unwrap();
        let why = crate::rack::swap(&db, crate::bodies::PLAYER, crate::rack::Take::Floor(made[0]), None, 5000).unwrap_err();
        assert!(why.contains("debris"), "{why}");
    }

    /// Slice 2b: the ` menu's obsidian blade, in the player's right hand
    /// (the sword it held at its feet): whole, it cuts at 1600; a blade's
    /// edge meeting it chips it; a hard blunt blow on it shatters it across
    /// and the end comes off.
    #[test]
    fn the_obsidian_blade_is_keen_chips_and_shatters() {
        let db = arena();
        crate::items::give(&db, crate::bodies::PLAYER, crate::bodies::RIGHT, "obsidian", 1000).unwrap();
        let ob = db.read(|r| r.holds.get(&(crate::bodies::PLAYER, crate::bodies::RIGHT))).unwrap().unwrap();
        db.read(|r| -> fold3::Result<()> {
            assert_eq!(r.items.get(&ob)?.unwrap().weapon, "obsidian");
            assert_eq!(items::voxels_of(r, ob)?.len(), items::model("obsidian").unwrap().voxels.len());
            // the sword it held lies at its feet
            assert!(matches!(r.items.get(&1)?.unwrap().at, crate::schema::Place::Floor(_)));
            let row = r.weapons.get(&"obsidian".to_string())?.unwrap();
            let worn = keen_rows(r, ob, "obsidian", &row)?.expect("obsidian counts whole");
            assert_eq!(worn.at(300), 1600);
            Ok(())
        })
        .unwrap();
        crate::bodies::each_item_in_one_place(&db);
        let mats = materials(&db);
        let material = |i: u8| mats.get(usize::from(i)).cloned().flatten();
        let k = db.read(|r| wear::Knobs::read(r)).unwrap();
        // a sword's edge on it, an ordinary guard blow: it chips (marked or
        // a bite) where steel would not be touched
        let chip = Side { item: ob, holder: crate::bodies::PLAYER, dir: [0; 3], at: At::Along(300.0), want: Want::Struck, force: 400_000, lead: Lead::Sharp };
        let fates = db.read(|r| plan(r, &chip, &material, &k)).unwrap();
        assert!(!fates.is_empty(), "obsidian chips");
        let sword = item_of(&db, "broadsword");
        let steel = Side { item: sword, ..chip.clone() };
        assert!(db.read(|r| plan(r, &steel, &material, &k)).unwrap().is_empty(), "steel is not touched");
        // a mace heavy on its flat: it shatters across there
        let blow = Side { force: 800_000, lead: Lead::Blunt, ..chip };
        let gone = db.read(|r| plan(r, &blow, &material, &k)).unwrap();
        assert!(gone.len() >= 4 && gone.iter().all(|(_, f)| *f == Fate::Gone), "{gone:?}");
        assert!(db.read(|r| would_break(r, &blow, &material, &k)).unwrap().is_some());
        let made = db
            .write(|tx| {
                mark(tx, &blow, &material, &k)?;
                come_apart(tx, ob, crate::bodies::PLAYER, 1000, [0; 6], &k)
            })
            .unwrap();
        assert_eq!(made.len(), 1, "the end comes off");
    }

    #[test]
    fn the_one_handed_spear_meets_the_spear_further_along() {
        let own = crate::arms::seed_row("spear").unwrap();
        let shape = crate::arms::seed_row("spear-1h").unwrap();
        assert_eq!(own_along(&shape, &own, 100.0), 500.0);
    }
}
