//! Items as matter, slice 1: every weapon and shield is a voxel object the
//! server holds, at 20 mm (`voxels::VOXEL_MM`).
//!
//! Each weapon's shape is the model the browser drew before (exported once
//! by `game/client/tools/export-models.mjs` into `game/models/items.txt`,
//! this module's seed data; the generators are never ported). An item's
//! voxels are its weapon's model, each a row of `item_voxels` keyed by
//! (item, its index in the model), never in the bodies' `voxels` table.
//! One item has one model in one frame: the one-handed spear's shape row
//! (`spear-1h`) is the spear's model moved along its length (the browser
//! moves it).
//!
//! Each voxel carries its material, purpose (edge, point, face, plain),
//! zone, state and mark, its drawn colour, and its matter: its share of
//! each part it carries, of the part's grams and of its turning resistance,
//! per mille, so that the shares of a part add to exactly 1000. Matter
//! stays the parts list's (`arms::weight_g`, `live::figures`): a whole
//! weapon weighs, balances and turns exactly as before; the shares are
//! there for the weapon damage to come (slice 2) to subtract. Zones,
//! reach and the clash, guard and shield solids stay the authored rows
//! (reach is `length_mm` while the tip's voxels are there: all of them,
//! in this slice).
//!
//! An item's voxels are written when the item is made (`fresh`), dropped
//! when it goes (`forget`), and put back whole by `R` (`restore`, from
//! `bodies::seed_holds`).

use std::sync::OnceLock;

use crate::schema::{ArenaRead, ArenaWrite, Holder, ItemId, ItemRow, ItemVoxel, Part, Share, Weapon};

/// Where the model file lives, for messages.
pub const MODEL_FILE: &str = "game/models/items.txt";
const MODELS: &str = include_str!("../models/items.txt");

/// The materials an item voxel may be of, by index (`ItemVoxel::material`):
/// the names of `item_materials`, in `arms`' seed order (a test ties them).
/// (outfits: then the cosmetics' six, which no item is made of yet)
pub const MATERIALS: [&str; 23] = [
    "steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth", "ceramic", "aramid", "bronze", "scale", "fur", "straw", "polymer", "glass",
    "brass", "high-steel", "star-iron", "mithril", "adamantine", "sawatsa",
];

/// What a voxel is for (`ItemVoxel::purpose`).
pub const PLAIN: u8 = 0;
pub const EDGE: u8 = 1;
pub const POINT: u8 = 2;
pub const FACE: u8 = 3;
/// The purposes by index, as the model file names them.
pub const PURPOSES: [&str; 4] = ["plain", "edge", "point", "face"];

/// An item voxel's state: whole (its `mark` 0..=3 the wear on it,
/// `wear`), or pushed in (a metal face bent or flattened, slice 2a). A
/// voxel that is gone has no row.
pub const WHOLE: u8 = 0;
pub const PUSHED: u8 = 1;
/// Weapon damage, slice 7: an edge or point voxel honed past forged by the
/// whetstone (`hone`): whole, and keener (`wear.honed_pm`) until marked.
pub const HONED: u8 = 2;

/// Items as matter, slice 2a: the weapon name of what broke off an item
/// (and of a stub let go): debris, with no `weapons` row, never taken,
/// struck or wielded, drawn from its voxels.
pub const DEBRIS: &str = "debris";

/// `ItemVoxel::zone` for a voxel behind the base (the grip, a pommel, a
/// spear's butt): in no zone.
pub const NO_ZONE: u8 = u8::MAX;

/// One voxel of a model, as the file gives it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ModelVoxel {
    pub x: i16,
    pub y: i16,
    pub z: i16,
    pub material: u8,
    pub purpose: u8,
    pub zone: u8,
    /// Its own part: an index into the weapon row's `parts` (none for a row
    /// without parts).
    pub part: Option<u8>,
    pub rgb: [u8; 3],
}

/// A weapon's model: its voxels, and how far the centre of row y = 0 lies
/// from the weapon's base (mm along its length; a row's centre is
/// `centre0_mm + y × voxel_mm`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Model {
    pub weapon: String,
    pub centre0_mm: i32,
    pub voxels: Vec<ModelVoxel>,
}

/// The models file, read: its voxel size and each weapon's model.
#[derive(Debug)]
pub struct Models {
    pub voxel_mm: i32,
    pub models: Vec<Model>,
}

/// The seed models (parsed once; a malformed file is a build mistake, and
/// panics with the line).
pub fn models() -> &'static Models {
    static MODELS_READ: OnceLock<Models> = OnceLock::new();
    MODELS_READ.get_or_init(|| {
        let mut m = parse(MODELS).unwrap_or_else(|e| panic!("{MODEL_FILE}: {e}"));
        // (the weapon lab, slice 1: and the shipped lab weapons', after the
        // seed's, on the same grain)
        assert_eq!(m.voxel_mm, crate::lab::VOXEL_MM, "{MODEL_FILE}: the lab's grain differs");
        m.models.extend(crate::lab::shipped().iter().map(|b| b.model.clone()));
        // (slice 5: the game's own melee weapons are their weapon files')
        for model in &mut m.models {
            if let Some(b) = crate::lab::ported(&model.weapon) {
                *model = b.model.clone();
            }
        }
        m
    })
}

/// The seed model of weapon `weapon`, if it has one (the bare fist and the
/// one-handed spear's shape row have none; the gloves' has no voxels).
pub fn model(weapon: &str) -> Option<&'static Model> {
    models()
        .models
        .iter()
        .find(|m| m.weapon == weapon)
        // (the weapon lab, slice 2: and the designs saved from the lab)
        .or_else(|| crate::lab::bench::model_under_test(weapon))
        .or_else(|| crate::lab::saved_model(weapon))
        // (and any melee weapon made of another metal)
        .or_else(|| crate::forge::built(weapon).map(|b| &b.model))
}

/// Parse a models file (see `export-models.mjs` for the format).
pub fn parse(text: &str) -> Result<Models, String> {
    let mut voxel_mm = None;
    let mut models: Vec<Model> = Vec::new();
    let mut left = 0usize;
    for (n, line) in text.lines().enumerate() {
        let at = |why: String| format!("line {}: {why}", n + 1);
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let w: Vec<&str> = line.split_whitespace().collect();
        let int = |s: &str| s.parse::<i32>().map_err(|_| at(format!("not a number: {s}")));
        match w.as_slice() {
            ["voxel_mm", mm] => voxel_mm = Some(int(mm)?),
            ["model", weapon, count, centre0] => {
                if left != 0 {
                    return Err(at(format!("{left} voxels missing before it")));
                }
                left = usize::try_from(int(count)?).map_err(|_| at("a negative count".into()))?;
                models.push(Model {
                    weapon: weapon.to_string(),
                    centre0_mm: int(centre0)?,
                    voxels: Vec::with_capacity(left),
                });
            }
            [x, y, z, material, purpose, zone, part, rgb] => {
                let m = models.last_mut().ok_or_else(|| at("a voxel before any model".into()))?;
                if left == 0 {
                    return Err(at("more voxels than its model's count".into()));
                }
                left -= 1;
                let coord = |s: &str| i16::try_from(int(s)?).map_err(|_| at(format!("out of range: {s}")));
                let material = if *material == "-" {
                    u8::MAX
                } else {
                    MATERIALS
                        .iter()
                        .position(|m| m == material)
                        .ok_or_else(|| at(format!("no such material: {material}")))? as u8
                };
                let purpose = PURPOSES
                    .iter()
                    .position(|p| p == purpose)
                    .ok_or_else(|| at(format!("no such purpose: {purpose}")))? as u8;
                let zone = if *zone == "-" {
                    NO_ZONE
                } else {
                    u8::try_from(int(zone)?).map_err(|_| at(format!("no such zone: {zone}")))?
                };
                let part = match int(part)? {
                    -1 => None,
                    p => Some(u8::try_from(p).map_err(|_| at(format!("no such part: {p}")))?),
                };
                let rgb = u32::from_str_radix(rgb, 16)
                    .ok()
                    .filter(|_| rgb.len() == 6)
                    .ok_or_else(|| at(format!("not a colour: {rgb}")))?;
                m.voxels.push(ModelVoxel {
                    x: coord(x)?,
                    y: coord(y)?,
                    z: coord(z)?,
                    material,
                    purpose,
                    zone,
                    part,
                    rgb: [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8],
                });
            }
            _ => return Err(at(format!("not understood: {line}"))),
        }
    }
    if left != 0 {
        return Err(format!("the last model is {left} voxels short"));
    }
    let voxel_mm = voxel_mm.ok_or("no voxel_mm line")?;
    Ok(Models { voxel_mm, models })
}

/// Where the hand holds `weapon`, mm from its base along its length (what
/// its turning resistance is taken about): a shield's hold; any other
/// row's hand as the force model has it (`live::hand_mm`).
pub fn hand_mm(weapon: &Weapon) -> i32 {
    match weapon.plate() {
        Some(p) => {
            let low = p.outline.iter().map(|q| q[1]).min().unwrap_or(0);
            p.hold[1] - low
        }
        None => crate::live::hand_mm(weapon),
    }
}

/// `total` shared out in proportion to `weights`, each rounded down and the
/// remainder given one by one to the largest fractions (the earliest on a
/// tie), so the shares add to exactly `total`. All-zero weights share
/// equally.
pub fn allot(total: u32, weights: &[u64]) -> Vec<u32> {
    if weights.is_empty() {
        return Vec::new();
    }
    let ones = vec![1u64; weights.len()];
    let w: &[u64] = if weights.iter().all(|&x| x == 0) { &ones } else { weights };
    let sum: u128 = w.iter().map(|&x| u128::from(x)).sum();
    let mut out = Vec::with_capacity(w.len());
    let mut rest = Vec::with_capacity(w.len());
    for (i, &x) in w.iter().enumerate() {
        let scaled = u128::from(total) * u128::from(x);
        out.push((scaled / sum) as u32);
        rest.push((scaled % sum, i));
    }
    let given: u32 = out.iter().sum();
    rest.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    for &(_, i) in rest.iter().take((total - given) as usize) {
        out[i] += 1;
    }
    out
}

/// Each voxel's matter in `model` for `weapon` (its parts): the parts it
/// carries, with its share of each one's grams and turning resistance, per
/// mille. A voxel carries its own part. A part with no voxel of its own
/// (the kite shield's board under its iron face) is carried by the voxels
/// whose rows it overlaps along the length (by every voxel when none
/// does). A part's grams are shared equally among the voxels that carry
/// it; its turning resistance by the square of each one's distance from
/// the hand along the length (`hand_mm`), the voxel taken at its row's
/// centre held within the part (a uniform rod's, as the force model's).
pub fn matter(model: &Model, weapon: &Weapon, voxel_mm: i32) -> Vec<Vec<Share>> {
    let mut out: Vec<Vec<Share>> = vec![Vec::new(); model.voxels.len()];
    let centre = |v: &ModelVoxel| model.centre0_mm + i32::from(v.y) * voxel_mm;
    let hand = i64::from(hand_mm(weapon));
    for (p, part) in weapon.parts.iter().enumerate() {
        let Ok(p8) = u8::try_from(p) else { break };
        let mut carriers: Vec<usize> = (0..model.voxels.len())
            .filter(|&i| model.voxels[i].part == Some(p8))
            .collect();
        if carriers.is_empty() {
            carriers = (0..model.voxels.len())
                .filter(|&i| {
                    let c = centre(&model.voxels[i]);
                    let (lo, hi) = (c - voxel_mm / 2, c + voxel_mm / 2);
                    hi.min(part.to_mm) - lo.max(part.from_mm) > 0
                })
                .collect();
        }
        if carriers.is_empty() {
            carriers = (0..model.voxels.len()).collect();
        }
        let grams = allot(1000, &vec![1; carriers.len()]);
        let turns: Vec<u64> = carriers
            .iter()
            .map(|&i| {
                let at = i64::from(centre(&model.voxels[i]).clamp(part.from_mm, part.to_mm.max(part.from_mm)));
                let r = (at - hand).unsigned_abs();
                r * r
            })
            .collect();
        let turn = allot(1000, &turns);
        for (k, &i) in carriers.iter().enumerate() {
            out[i].push(Share {
                part: p8,
                grams_pm: grams[k] as u16,
                turn_pm: turn[k] as u16,
            });
        }
    }
    out
}

/// A whole item of weapon `weapon` (its row `row`): its model's voxels,
/// in model order, each whole and unmarked; none when it has no model.
pub fn whole(weapon: &str, row: &Weapon) -> Vec<ItemVoxel> {
    let Some(m) = model(weapon) else {
        return Vec::new();
    };
    from_model(m, row)
}

fn from_model(m: &Model, row: &Weapon) -> Vec<ItemVoxel> {
    let shares = matter(m, row, models().voxel_mm);
    m.voxels
        .iter()
        .zip(shares)
        .map(|(v, matter)| ItemVoxel {
            x: v.x,
            y: v.y,
            z: v.z,
            material: v.material,
            purpose: v.purpose,
            zone: v.zone,
            state: WHOLE,
            mark: 0,
            rgb: v.rgb,
            matter,
            part: 0,
        })
        .collect()
}

/// The weapon row `weapon` as this transaction sees it, or its seed row
/// (the seed writes the rows after the first spawn's items).
fn row_of(r: &ArenaRead<'_>, weapon: &str) -> fold3::Result<Option<Weapon>> {
    Ok(r.weapons
        .get(&weapon.to_string())?
        .or_else(|| crate::arms::seed_row(weapon)))
}

/// Item `item`'s voxels as stored, in model order.
pub fn voxels_of(r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<Vec<ItemVoxel>> {
    r.item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .map(|row| row.map(|(_, v)| v))
        .collect()
}

/// Every stored voxel counts once, including marked or pushed cells and
/// every material in a mixed piece. Read the counts in the same snapshot
/// as the weapon or armour being checked.
pub(crate) fn voxel_count(r: &ArenaRead<'_>, item: ItemId) -> fold3::Result<usize> {
    let mut size = 0;
    for row in r.material_cells.range((item, 0)..=(item, u8::MAX)) {
        let (_, count) = row?;
        size += count as usize;
    }
    Ok(size)
}

/// The highest item id below the stand's (`armour::STAND_FIRST`; 0 when
/// there is none), as committed in `r`: a new item takes the next, so the
/// stand's pieces (the armour stand, 6d) move no other item's id.
pub fn top_id(r: &ArenaRead<'_>) -> fold3::Result<ItemId> {
    // (performance pass, slice 4: the last below it, not every one)
    Ok(r.items.range_rev(..crate::armour::STAND_FIRST).next().transpose()?.map_or(0, |(id, _)| id))
}

/// (Performance pass, slice 4) The items `holder` holds, as `r` has them,
/// in id order (the `held_by` view, not a read of every item).
pub fn held(r: &ArenaRead<'_>, holder: Holder) -> fold3::Result<Vec<(ItemId, ItemRow)>> {
    let mut out = Vec::new();
    for row in r.held_by.values(&holder) {
        let (id, _) = row?;
        if let Some(item) = r.items.get(&id)? {
            out.push((id, item));
        }
    }
    Ok(out)
}

/// (Performance pass, slice 4) The items `holder` holds with this
/// transaction's writes, of the items there were as it began (one made in
/// it is not found), in id order: what reading every committed item again
/// with this transaction's writes found, from the `held_by` view as this
/// transaction has it.
pub fn held_now(tx: &ArenaWrite<'_>, holder: Holder) -> fold3::Result<Vec<(ItemId, ItemRow)>> {
    let ids: Vec<ItemId> = tx.held_by.values(&holder).map(|row| row.map(|(id, _)| id)).collect::<fold3::Result<_>>()?;
    let before = tx.read();
    let mut out = Vec::new();
    for id in ids {
        if before.items.contains(&id)?
            && let Some(item) = tx.items.get(&id)?
        {
            out.push((id, item));
        }
    }
    Ok(out)
}

/// Every item that has voxels, with them (for a browser that asks).
pub fn all(r: &ArenaRead<'_>) -> fold3::Result<Vec<(ItemId, Vec<ItemVoxel>)>> {
    let mut out: Vec<(ItemId, Vec<ItemVoxel>)> = Vec::new();
    for row in r.item_voxels.iter() {
        let ((item, _), v) = row?;
        match out.last_mut() {
            Some((at, list)) if *at == item => list.push(v),
            _ => out.push((item, vec![v])),
        }
    }
    Ok(out)
}

/// Drop every voxel item `item` has (it is gone).
pub fn forget(tx: &mut ArenaWrite<'_>, item: ItemId) -> fold3::Result<()> {
    let keys: Vec<(ItemId, u16)> = tx
        .read()
        .item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for k in keys {
        tx.item_voxels.remove(&k)?;
    }
    // (bodies, slice 5: a loose armour piece's own row goes with it)
    if tx.shed.get(&item)?.is_some() {
        tx.shed.remove(&item)?;
    }
    Ok(())
}

/// Item `item`, of weapon `weapon`, made new: its voxels written whole,
/// replacing any it had.
pub fn fresh(tx: &mut ArenaWrite<'_>, item: ItemId, weapon: &str) -> fold3::Result<()> {
    let Some(row) = row_of(&tx.read(), weapon)? else {
        return forget(tx, item);
    };
    write_whole(tx, item, whole(weapon, &row))
}

/// Item `item`'s voxels made `voxels`, whatever it had: written over in
/// key order, each key once, and only those past the new ones removed.
/// (Save freezes) fold3 sorts a transaction's writes to a table again at
/// each one made out of key order. Cleared first and then written, an item
/// cost that for every voxel, over all the transaction had written: the
/// first match after a restart held the store for 10 s and more.
fn write_whole(tx: &mut ArenaWrite<'_>, item: ItemId, voxels: Vec<ItemVoxel>) -> fold3::Result<()> {
    let had: Vec<u16> = tx
        .read()
        .item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .map(|row| row.map(|((_, i), _)| i))
        .collect::<fold3::Result<_>>()?;
    let n = voxels.len();
    for (i, v) in voxels.into_iter().enumerate() {
        let Ok(i) = u16::try_from(i) else { break };
        tx.item_voxels.upsert((item, i), v)?;
    }
    for i in had {
        if usize::from(i) >= n {
            tx.item_voxels.remove(&(item, i))?;
        }
    }
    // (a loose armour piece's own row goes, as in [`forget`])
    if tx.shed.get(&item)?.is_some() {
        tx.shed.remove(&item)?;
    }
    Ok(())
}

/// Item `item`, of weapon `weapon`, put back whole (`R`): its voxels
/// rewritten only when they differ from a whole item's, so an item already
/// whole writes nothing.
pub fn restore(tx: &mut ArenaWrite<'_>, item: ItemId, weapon: &str) -> fold3::Result<()> {
    let r = tx.read();
    // A burst can create sixty model-less slugs. They have no voxel
    // matter regardless of their weapon row. Still check for stale
    // voxels in case an old item id has been reused.
    let want = match model(weapon) {
        Some(m) => row_of(&r, weapon)?.map(|row| from_model(m, &row)).unwrap_or_default(),
        None => Vec::new(),
    };
    if voxels_of(&r, item)? == want {
        return Ok(());
    }
    write_whole(tx, item, want)
}

/// The outline of what is left of a plate: the hull of its cells `cells`
/// (voxels of `voxel_mm` from the outline's origin), wound counter-clockwise
/// as an outline is, and no further out than `whole` reached. `None` when
/// they span no area.
fn left_of(whole: &[[i32; 2]], cells: impl Iterator<Item = (i16, i16)>, voxel_mm: i32) -> Option<Vec<[i32; 2]>> {
    let h = voxel_mm / 2;
    let bound = |k: usize| (whole.iter().map(|q| q[k]).min().unwrap_or(0), whole.iter().map(|q| q[k]).max().unwrap_or(0));
    let ((x0, x1), (y0, y1)) = (bound(0), bound(1));
    let mut points: Vec<[i32; 2]> = cells
        .flat_map(|(x, y)| {
            let (x, y) = (i32::from(x) * voxel_mm, i32::from(y) * voxel_mm);
            [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]
        })
        .map(|[x, y]| [x.clamp(x0, x1), y.clamp(y0, y1)])
        .collect();
    points.sort_unstable();
    points.dedup();
    // (Andrew's monotone chain: the lower side left to right, then the upper)
    let half = |points: &mut dyn Iterator<Item = [i32; 2]>| {
        let mut side: Vec<[i32; 2]> = Vec::new();
        for p in points {
            while let [.., a, b] = side[..] {
                let turn = i64::from(b[0] - a[0]) * i64::from(p[1] - a[1]) - i64::from(b[1] - a[1]) * i64::from(p[0] - a[0]);
                if turn > 0 {
                    break;
                }
                side.pop();
            }
            side.push(p);
        }
        side.pop();
        side
    };
    let mut hull = half(&mut points.iter().copied());
    hull.extend(half(&mut points.iter().rev().copied()));
    (hull.len() >= 3).then_some(hull)
}

/// Items as matter, slice 2a: shape row `shape` of item `item` (of weapon
/// `weapon`) as long as what is left of it: its row as it is while the
/// item keeps a voxel on its model's last row (reach is `length_mm` while
/// the tip's voxels are there); else its zones cut at the end of the
/// farthest row it keeps (in the shape's own frame), a zone wholly past it
/// gone.
///
/// Weapon damage, slice 1: and as heavy as what is left of it. A part
/// that lost voxels is weighed again from those it keeps ([`worn_parts`]),
/// so the force model swings, balances and turns the lighter weapon; a
/// part with all its voxels is as it was, so a whole item's row is
/// exactly its weapon's.
///
/// Weapon metals: a shield with a piece cut off it covers what is left:
/// its plate's outline is drawn in round the voxels it keeps ([`left_of`]).
pub fn worn_row(r: &ArenaRead<'_>, item: ItemId, weapon: &str, shape: Weapon) -> fold3::Result<Weapon> {
    let Some(m) = model(weapon).filter(|m| !m.voxels.is_empty()) else {
        return Ok(shape);
    };
    // Only a partial model can change the shape. Indices are unique, so
    // at full count either every model cell is present (including the tip)
    // or fits() would reject the set. Extra cells also cannot fit.
    let count = voxel_count(r, item)?;
    if count == 0 || count >= m.voxels.len() {
        return Ok(shape);
    }
    let stored: Vec<((ItemId, u16), ItemVoxel)> = r
        .item_voxels
        .range((item, 0)..=(item, u16::MAX))
        .collect::<fold3::Result<_>>()?;
    debug_assert_eq!(stored.len(), count);
    // (voxels that are not its weapon's model's say nothing of it: an item
    // whose row was rewritten to another weapon keeps its own reach)
    if !fits(m, stored.iter().map(|((_, i), v)| (*i, v))) {
        return Ok(shape);
    }
    let Some(top) = m.voxels.iter().map(|v| v.y).max() else {
        return Ok(shape);
    };
    let Some(far) = stored.iter().map(|(_, v)| v.y).max() else {
        return Ok(shape);
    };
    let Some(own) = r.weapons.get(&weapon.to_string())? else {
        return Ok(shape);
    };
    let v = models().voxel_mm;
    let shift = shape.grip_mm - own.grip_mm;
    let mut row = shape;
    if far < top {
        let end_own = m.centre0_mm + i32::from(far) * v + v / 2;
        let end = end_own - shift;
        row.zones.retain(|z| z.from_mm < end);
        if let Some(last) = row.zones.last_mut() {
            last.to_mm = last.to_mm.min(end);
        }
    }
    if let Some(p) = row.plate.as_mut()
        && count * 10 < m.voxels.len() * 9
        && let Some(outline) = left_of(&p.outline, stored.iter().map(|(_, x)| (x.x, x.y)), v)
    {
        p.outline = outline;
    }
    if row.parts.len() == own.parts.len() {
        let kept: Vec<Option<&ItemVoxel>> = {
            let mut k = vec![None; m.voxels.len()];
            for ((_, i), x) in &stored {
                k[usize::from(*i)] = Some(x);
            }
            k
        };
        row.parts = worn_parts(m, &own, &kept, v)
            .into_iter()
            .map(|p| Part {
                from_mm: p.from_mm - shift,
                to_mm: p.to_mm - shift,
                ..p
            })
            .collect();
    }
    Ok(row)
}

/// Weapon damage, slice 1: `own`'s parts (its weapon's row, in its own
/// frame) as heavy as what is left of an item of model `m`, `kept` its
/// voxels by model index (`None` gone). A part whose voxels' grams shares
/// are all kept is as it was; one that lost some is made a rod per model
/// row it lies over (that row's stretch of it), each as wide as the share
/// of the part's grams the row's kept voxels carry over the row's whole
/// share: a weapon file's part (a run of equal rows, its voxels equal
/// shares) weighs exactly its kept voxels, a row with none left goes.
pub fn worn_parts(m: &Model, own: &Weapon, kept: &[Option<&ItemVoxel>], voxel_mm: i32) -> Vec<Part> {
    let whole = matter(m, own, voxel_mm);
    let mut out = Vec::with_capacity(own.parts.len());
    for (p, part) in own.parts.iter().enumerate() {
        let Ok(p8) = u8::try_from(p) else {
            out.push(part.clone());
            continue;
        };
        // per model row: (the part's whole share there, what is kept)
        let mut rows: std::collections::BTreeMap<i16, (u32, u32)> = std::collections::BTreeMap::new();
        for (i, shares) in whole.iter().enumerate() {
            for s in shares.iter().filter(|s| s.part == p8) {
                let e = rows.entry(m.voxels[i].y).or_insert((0, 0));
                e.0 += u32::from(s.grams_pm);
                if kept.get(i).copied().flatten().is_some() {
                    e.1 += u32::from(s.grams_pm);
                }
            }
        }
        if rows.values().all(|&(w, k)| w == k) {
            out.push(part.clone());
            continue;
        }
        // (a part carried by rows it does not lie on: one rod, its own
        // stretch, as wide as the share kept)
        let stretch = |y: i16| {
            let c = m.centre0_mm + i32::from(y) * voxel_mm;
            ((c - voxel_mm / 2).max(part.from_mm), (c + voxel_mm / 2).min(part.to_mm))
        };
        if rows.keys().any(|&y| stretch(y).1 <= stretch(y).0) {
            let (w, k) = rows.values().fold((0u64, 0u64), |a, &(w, k)| (a.0 + u64::from(w), a.1 + u64::from(k)));
            let width = (i64::from(part.width_mm) * k as i64 / (w as i64).max(1)) as i32;
            if width > 0 {
                out.push(Part { width_mm: width, ..part.clone() });
            }
            continue;
        }
        for (&y, &(w, k)) in &rows {
            if k == 0 || w == 0 {
                continue;
            }
            let (from, to) = stretch(y);
            let width = (i64::from(part.width_mm) * i64::from(k) / i64::from(w)) as i32;
            if width <= 0 {
                continue;
            }
            out.push(Part {
                name: format!("{}@{y}", part.name),
                from_mm: from,
                to_mm: to,
                width_mm: width,
                ..part.clone()
            });
        }
    }
    out
}

/// Whether every voxel of `voxels` (key index, voxel) sits where model
/// `m` has its voxel of that index: they are that model's (whole or
/// worn), not another weapon's.
pub fn fits<'a>(m: &Model, mut voxels: impl Iterator<Item = (u16, &'a ItemVoxel)>) -> bool {
    voxels.all(|(i, v)| m.voxels.get(usize::from(i)).is_some_and(|w| (w.x, w.y, w.z) == (v.x, v.y, v.z)))
}

/// Items as matter, slice 2b: a new item of weapon `weapon` (the ` menu's
/// obsidian blade) put in `hand` (0 left, 1 right) of `body` (1 the player,
/// 2 the clone), whole, past every item there is, with no home; what that
/// hand held is put at the body's feet (an item in both hands, or the worn
/// gloves, leaves both). One transaction.
pub fn give(
    db: &fold3::schema::Db<crate::schema::Arena>,
    body: crate::schema::BodyId,
    hand: u8,
    weapon: &str,
    now_ms: u64,
) -> Result<(), String> {
    if !crate::bodies::is_fighter(body) {
        return Err(format!("only a fighter is given an item, not body {body}"));
    }
    if hand > 1 {
        return Err(format!("there is no hand {hand}"));
    }
    if model(weapon).is_none_or(|m| m.voxels.is_empty()) {
        return Err(format!("there is no weapon {weapon:?} to give"));
    }
    db.write(|tx| {
        if tx.weapons.get(&weapon.to_string())?.is_none() {
            return Err(fold3::Error::reject(Refused(format!("there is no weapon {weapon:?}"))));
        }
        if let Some(old) = tx.holds.get(&(body, hand))? {
            crate::bodies::put_on_floor(tx, old, body, now_ms, [0; 6])?;
        }
        let mut id = top_id(&tx.read())?.saturating_add(1);
        while tx.items.get(&id)?.is_some() {
            id = id.saturating_add(1);
        }
        tx.items.upsert(
            id,
            crate::schema::ItemRow {
                weapon: weapon.to_string(),
                home: -1,
                at: crate::schema::Place::Held { body, hand },
            },
        )?;
        tx.holds.upsert((body, hand), id)?;
        fresh(tx, id, weapon)
    })
    .map_err(|e| match e.rejected::<Refused>() {
        Some(r) => r.0.clone(),
        None => e.to_string(),
    })
}

/// A refusal inside a transaction.
#[derive(Debug)]
struct Refused(String);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

/// Tests: every item has exactly a whole item's voxels, and no voxel
/// belongs to an item that is not there.
#[cfg(test)]
pub(crate) fn each_item_whole(db: &fold3::schema::Db<crate::schema::Arena>) {
    db.read(|r| -> fold3::Result<()> {
        let mut ids = std::collections::BTreeSet::new();
        for row in r.items.iter() {
            let (id, item) = row?;
            // (slice 3a-1: worn armour is built per body, not from a model)
            // (the armour stand, 6d: and so is a piece on a stand)
            if matches!(item.at, crate::schema::Place::Armour { .. } | crate::schema::Place::Stand { .. }) {
                ids.insert(id);
                continue;
            }
            let want = row_of(r, &item.weapon)?.map_or(Vec::new(), |w| whole(&item.weapon, &w));
            assert_eq!(voxels_of(r, id)?, want, "item {id} ({})", item.weapon);
            ids.insert(id);
        }
        for (id, _) in all(r)? {
            assert!(ids.contains(&id), "voxels of item {id}, which is not there");
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::arms;
    use crate::bodies;
    use crate::schema;

    fn arena() -> fold3::schema::Db<crate::schema::Arena> {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db
    }

    #[test]
    fn a_fresh_arena_has_every_item_whole() {
        let db = arena();
        each_item_whole(&db);
        // the broadsword (item 1) has its model's voxels; the gloves none
        let n = db.read(|r| voxels_of(r, 1)).unwrap().len();
        assert_eq!(n, model("broadsword").unwrap().voxels.len());
        let gloves = crate::bodies::SPAWN_ITEMS.iter().find(|(_, w, ..)| *w == "gloves").unwrap().0;
        assert!(db.read(|r| voxels_of(r, gloves)).unwrap().is_empty());
    }

    #[test]
    fn r_restores_every_item() {
        let db = arena();
        db.write(|tx| {
            tx.item_voxels.remove(&(1, 0))?;
            tx.item_voxels.update(&(2, 3), |v| {
                v.state = 3;
                v.mark = 7;
            })?;
            // a stray item's voxels, as a respawned clone's are
            tx.items.upsert(
                500,
                crate::schema::ItemRow {
                    weapon: "dagger".into(),
                    home: -1,
                    at: crate::schema::Place::Floor(5000),
                },
            )?;
            fresh(tx, 500, "dagger")
        })
        .unwrap();
        assert_eq!(db.read(|r| voxels_of(r, 500)).unwrap().len(), model("dagger").unwrap().voxels.len());
        bodies::reset(&db).unwrap();
        each_item_whole(&db);
        assert!(db.read(|r| voxels_of(r, 500)).unwrap().is_empty());
    }

    #[test]
    fn restoring_a_fragment_drops_stale_voxels_when_reusing_an_item_id() {
        let db = arena();
        assert!(model(crate::grenade::FRAG_ROUND).is_none());
        assert!(!db.read(|r| voxels_of(r, 1)).unwrap().is_empty());
        db.write(|tx| restore(tx, 1, crate::grenade::FRAG_ROUND)).unwrap();
        assert!(db.read(|r| voxels_of(r, 1)).unwrap().is_empty());
        db.write(|tx| restore(tx, 1, "broadsword")).unwrap();
        each_item_whole(&db);
    }

    #[test]
    fn an_item_already_whole_writes_nothing_at_r() {
        let db = arena();
        let sub = db.read(|r| r.item_voxels.subscribe());
        bodies::reset(&db).unwrap();
        while let Ok(Some(c)) = sub.try_recv() {
            assert!(c.changes.is_empty(), "{} item voxel rows written", c.changes.len());
        }
    }

    /// Every item weapon of the seed (every row but the bare fist and the
    /// one-handed spear's shape row).
    fn item_weapons() -> Vec<&'static str> {
        crate::bodies::SPAWN_ITEMS
            .iter()
            .map(|(_, w, ..)| *w)
            // (slice 2b: and the ` menu's obsidian blade)
            .chain(["obsidian"])
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect()
    }

    #[test]
    fn the_model_file_reads_and_is_at_the_body_grain() {
        let m = models();
        assert_eq!(m.voxel_mm, crate::voxels::VOXEL_MM);
        for w in item_weapons() {
            assert!(model(w).is_some(), "no model for {w}");
        }
        assert!(model(arms::BARE).is_none());
        assert!(model("spear-1h").is_none());
        // the gloves are drawn on the hands: no voxels
        assert!(model("gloves").unwrap().voxels.is_empty());
    }

    #[test]
    fn materials_are_the_item_materials_in_seed_order() {
        for (i, name) in MATERIALS.iter().enumerate() {
            assert!(arms::seed_density(name).is_some(), "{name}");
            assert_eq!(arms::item_material_name(i), Some(*name));
        }
    }

    #[test]
    fn each_voxel_is_of_its_parts_material_and_zone() {
        for w in item_weapons() {
            let row = arms::seed_row(w).unwrap();
            let m = model(w).unwrap();
            for v in &m.voxels {
                let part = &row.parts[usize::from(v.part.unwrap())];
                assert_eq!(MATERIALS[usize::from(v.material)], part.material, "{w} {v:?}");
                let c = m.centre0_mm + i32::from(v.y) * models().voxel_mm;
                let zone = if c < 0 { NO_ZONE } else { row.zone_index_at(c).map_or(NO_ZONE, |z| z as u8) };
                assert_eq!(v.zone, zone, "{w} {v:?}");
            }
        }
    }

    #[test]
    fn the_shares_of_each_part_add_to_exactly_a_thousand() {
        for w in item_weapons() {
            let row = arms::seed_row(w).unwrap();
            let m = model(w).unwrap();
            if m.voxels.is_empty() {
                continue;
            }
            let shares = matter(m, &row, models().voxel_mm);
            for p in 0..row.parts.len() {
                let of = |f: fn(&Share) -> u16| -> u32 {
                    shares.iter().flatten().filter(|s| usize::from(s.part) == p).map(|s| u32::from(f(s))).sum()
                };
                assert_eq!(of(|s| s.grams_pm), 1000, "{w} part {p} grams");
                assert_eq!(of(|s| s.turn_pm), 1000, "{w} part {p} turn");
            }
            // every voxel carries its own part
            for (v, s) in m.voxels.iter().zip(&shares) {
                assert!(s.iter().any(|s| Some(s.part) == v.part), "{w} {v:?}");
            }
        }
    }

    #[test]
    fn a_part_with_no_voxel_is_carried_by_the_voxels_over_it() {
        // the kite shield's board, under its one layer of iron face
        let row = arms::seed_row("kite-shield").unwrap();
        let m = model("kite-shield").unwrap();
        assert!(m.voxels.iter().all(|v| v.part == Some(1)));
        let shares = matter(m, &row, models().voxel_mm);
        assert!(shares.iter().all(|s| s.len() == 2));
    }

    #[test]
    fn edges_are_steel_and_heads_iron() {
        for w in item_weapons() {
            for v in &model(w).unwrap().voxels {
                if v.purpose == EDGE {
                    // (slice 2b: but the obsidian blade's, of obsidian;
                    // weapons, batch 2: the colossal sword's, of iron)
                    let want = match w {
                        "obsidian" => "obsidian",
                        "colossal-sword" => "iron",
                        _ => "steel",
                    };
                    assert_eq!(MATERIALS[usize::from(v.material)], want, "{w} {v:?}");
                }
            }
        }
        for w in ["mace", "morning-star", "sledgehammer"] {
            assert!(model(w).unwrap().voxels.iter().any(|v| v.purpose == FACE && MATERIALS[usize::from(v.material)] == "iron"), "{w}");
        }
    }

    #[test]
    fn allot_is_exact() {
        assert_eq!(allot(1000, &[1, 1, 1]), vec![334, 333, 333]);
        assert_eq!(allot(1000, &[0, 0]), vec![500, 500]);
        assert_eq!(allot(1000, &[3, 1]), vec![750, 250]);
        assert_eq!(allot(1000, &[1; 3000]).iter().sum::<u32>(), 1000);
        assert!(allot(1000, &[]).is_empty());
    }

    #[test]
    fn worn_rifle_uses_the_committed_count_across_damage_and_repair() {
        use crate::gun::RIFLE;
        let db = schema::memory();
        let item = 500;
        let rifle = arms::seed_row(RIFLE).unwrap();
        db.write(|tx| tx.weapons.upsert(RIFLE.into(), rifle.clone())).unwrap();
        let read = || {
            db.read(|r| {
                let n = voxel_count(r, item)?;
                assert_eq!(n, voxels_of(r, item)?.len());
                Ok::<_, fold3::Error>((n, worn_row(r, item, RIFLE, rifle.clone())?))
            }).unwrap()
        };
        assert_eq!(read(), (0, rifle.clone()));
        db.write(|tx| fresh(tx, item, RIFLE)).unwrap();
        let model = model(RIFLE).unwrap();
        let full = model.voxels.len();
        assert_eq!(read(), (full, rifle.clone()));

        // The stock and barrel are different materials. Take the tip off
        // the barrel without changing what the strike's snapshot sees.
        let top = model.voxels.iter().map(|v| v.y).max().unwrap();
        db.write(|tx| {
            for (i, v) in model.voxels.iter().enumerate() {
                if v.y == top {
                    tx.item_voxels.remove(&(item, i as u16))?;
                }
            }
            assert_eq!(voxel_count(&tx.read(), item)?, full);
            assert_eq!(worn_row(&tx.read(), item, RIFLE, rifle.clone())?, rifle);
            Ok(())
        }).unwrap();
        let (remaining, short) = read();
        assert!(remaining > 0 && remaining < full);
        assert!(short.zones.last().unwrap().to_mm < rifle.zones.last().unwrap().to_mm);
        db.write(|tx| restore(tx, item, RIFLE)).unwrap();
        assert_eq!(read(), (full, rifle));
    }

    #[test]
    fn foreign_voxels_do_not_shorten_a_weapon_at_any_count() {
        use crate::gun::RIFLE;
        let db = schema::memory();
        let rifle = arms::seed_row(RIFLE).unwrap();
        let item = 500;
        db.write(|tx| {
            tx.weapons.upsert(RIFLE.into(), rifle.clone())?;
            // An item whose weapon changed but whose old model remains.
            fresh(tx, item, "pistol")
        }).unwrap();
        let check = || {
            let got = db.read(|r| worn_row(r, item, RIFLE, rifle.clone())).unwrap();
            assert_eq!(got, rifle);
        };
        assert!(model("pistol").unwrap().voxels.len() < model(RIFLE).unwrap().voxels.len());
        check();
        // Even at full size, a cell out of place cannot change the shape.
        db.write(|tx| restore(tx, item, RIFLE)).unwrap();
        let foreign = db.read(|r| r.item_voxels.get(&(item, 0))).unwrap().unwrap();
        db.write(|tx| tx.item_voxels.upsert((item, 1), foreign.clone())).unwrap();
        check();
        db.write(|tx| tx.item_voxels.upsert((item, u16::MAX), foreign)).unwrap();
        check();
    }

    #[test]
    fn lost_voxels_make_a_weapon_lighter() {
        // weapon damage, slice 1: the broadsword's last 10 rows broken off
        let db = arena();
        let m = model("broadsword").unwrap();
        let top = m.voxels.iter().map(|v| v.y).max().unwrap();
        let cut = db
            .write(|tx| {
                let mut cut = 0i64;
                for (i, v) in m.voxels.iter().enumerate() {
                    if v.y > top - 10 {
                        tx.item_voxels.remove(&(1, i as u16))?;
                        cut += 1;
                    }
                }
                Ok(cut)
            })
            .unwrap();
        let (whole_g, worn_g, whole_turn, worn_turn) = db
            .read(|r| {
                let own = r.weapons.get(&"broadsword".to_string())?.unwrap();
                let worn = worn_row(r, 1, "broadsword", own.clone())?;
                let d = |k: &str| arms::seed_density(k);
                let turn = |w: &Weapon| crate::live::figures(w, &d).unwrap().turn;
                Ok::<_, fold3::Error>((arms::weight_in(r, &own)?, arms::weight_in(r, &worn)?, turn(&own), turn(&worn)))
            })
            .unwrap();
        assert!(cut > 0);
        assert!(worn_g < whole_g, "{worn_g} of {whole_g}");
        // the tip's share: no more than its rows of the blade, and some
        assert!(whole_g - worn_g >= cut, "{} g for {cut} voxels", whole_g - worn_g);
        assert!(worn_turn < whole_turn * 0.95, "{worn_turn} of {whole_turn}");
        // and a whole item is exactly its row
        db.read(|r| {
            let own = r.weapons.get(&"dagger".to_string())?.unwrap();
            let id = crate::bodies::SPAWN_ITEMS.iter().find(|(_, w, ..)| *w == "dagger").unwrap().0;
            assert_eq!(worn_row(r, id, "dagger", own.clone())?, own);
            Ok::<(), fold3::Error>(())
        })
        .unwrap();
    }

    #[test]
    fn a_whole_item_keeps_its_model_order() {
        let row = arms::seed_row("broadsword").unwrap();
        let v = whole("broadsword", &row);
        let m = model("broadsword").unwrap();
        assert_eq!(v.len(), m.voxels.len());
        assert!(v.iter().zip(&m.voxels).all(|(a, b)| (a.x, a.y, a.z, a.rgb) == (b.x, b.y, b.z, b.rgb)));
        assert!(v.iter().all(|a| a.state == WHOLE && a.mark == 0));
    }
}
