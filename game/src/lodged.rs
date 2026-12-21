//! Lodged (the bow, slice 3; the design's section 14, after the first
//! design's section 7, the owner's own): an arrow in a body stays, plugs,
//! hinders, can be pulled, and is torn by a blow across its shaft.
//!
//! - **Plugs** ([`plugged`]): the wound an arrow made (the wound of its
//!   part nearest its track, within [`TRACK_CELLS`]) drains a step lower
//!   while it is in, as one roll more would make it
//!   (`bandage::open_drain_as`), and cannot be wrapped.
//! - **Hinders**: in a hand (or its fingers) that hand cannot grasp (the
//!   `caps` view reads it, [`hand_of`]); in an upper arm or forearm that
//!   hand's blows start at `lodged.arm_pm` of their force and its guard
//!   holds `lodged.arm_pm` of its load ([`arm_pm`]), and no bow is drawn
//!   ([`arm_hindered`]); in a leg the browser limps (`lodged.leg_pm`).
//! - **Pulling** ([`start`], [`finish`], [`stop`]): held for
//!   `lodged.pull_ms` with a working hand that reaches the part (not one on
//!   the same arm, `bandage::reaches`); the arrow that hinders most first
//!   (a hand, then a leg, then an arm), then the worst wound. It goes to
//!   the quiver of the bow the body carries, else it lies where the browser
//!   says; a snapped head never goes back in a quiver. A blow ends a pull
//!   as it ends a wrap (`bandage::interrupt`). [`pull_from`]: one out of a
//!   fallen body (dead, out, or a piece), at once.
//! - **Torn** ([`crossings`], [`tear`], [`snap`]): a blow whose path crosses
//!   a lodged shaft raises its wound to grave (an artery's class, at most)
//!   and snaps the arrow where it crossed: the head stays in, the shaft
//!   falls as debris.

use std::collections::{BTreeMap, BTreeSet};

use fold3::schema::Db;

use crate::anatomy::{
    LEFT_FINGERS, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, NECK, RIGHT_FINGERS,
    RIGHT_HAND, RIGHT_LEG, UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::schema::{
    Arena, ArenaRead, ArenaWrite, BodyId, ItemId, ItemRow, ItemVoxel, Kind, PartIx, PieceRow,
    Place, Wound,
};
use crate::shot::ARROW;

/// A wound whose middle lies this near an arrow's track (cells, straight
/// line; as near as a new wound merges into an old one) is the wound it
/// made.
pub const TRACK_CELLS: f64 = 3.0;
/// How far back from its tip an arrow's track runs, cells: its length.
pub const TRACK_LEN_CELLS: f64 = 37.0;
/// An arrow's length, mm, tip to nock (the browser's `Bow.LENGTH_M`).
pub const ARROW_MM: f64 = 730.0;
/// The arrow model's tip row (its steel point) and the rows a snapped
/// arrow always keeps: its head.
pub const TIP_ROW: i16 = 36;
pub const HEAD_ROWS: i16 = 2;

/// The `lodged.*` knobs the server reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub arm_pm: i64,
    pub pull_ms: u64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |key: &str| crate::tuning::value_in(r, key);
        Ok(Knobs {
            arm_pm: get("lodged.arm_pm")?.clamp(0, 1000),
            pull_ms: (get("lodged.pull_ms")?.max(0) / 1000) as u64,
        })
    }
}

/// The hand an arrow in `part` stops grasping: 0 the left, 1 the right
/// (a hand or its fingers).
pub fn hand_of(part: PartIx) -> Option<u8> {
    match part {
        LEFT_HAND | LEFT_FINGERS => Some(0),
        RIGHT_HAND | RIGHT_FINGERS => Some(1),
        _ => None,
    }
}

/// The arm whose blows and guard an arrow in `part` weakens: an upper arm
/// or a forearm.
pub fn arm_of(part: PartIx) -> Option<u8> {
    match part {
        UPPER_LEFT_ARM | LOWER_LEFT_ARM => Some(0),
        UPPER_RIGHT_ARM | LOWER_RIGHT_ARM => Some(1),
        _ => None,
    }
}

/// The leg an arrow in `part` lames: a thigh or a shin.
pub fn leg_of(part: PartIx) -> Option<u8> {
    match part {
        LEFT_LEG => Some(0),
        RIGHT_LEG => Some(1),
        _ => None,
    }
}

/// How much an arrow in `part` hinders, for the order it is pulled in:
/// 0 a hand, 1 a leg, 2 an arm, 3 nothing of its own.
pub fn rank(part: PartIx) -> u8 {
    if hand_of(part).is_some() {
        0
    } else if leg_of(part).is_some() {
        1
    } else if arm_of(part).is_some() {
        2
    } else {
        3
    }
}

/// An arrow lodged: its part, tip cell and way (tail to tip, × 1000, in
/// the part's bone frame).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct In {
    pub arrow: ItemId,
    pub part: PartIx,
    pub cell: [i16; 3],
    pub dir: [i16; 3],
}

/// The arrows lodged in `body`, as committed in `r`.
pub fn arrows_in(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<In>> {
    Ok(arrows_from(&crate::shot::lodged_in(r, body)?))
}

pub(crate) fn arrows_from(lodged: &[(ItemId, ItemRow)]) -> Vec<In> {
    lodged.iter()
        .filter_map(|(arrow, row)| match row.at {
            Place::Lodged { part, cell, dir, .. } => Some(In { arrow: *arrow, part, cell, dir }),
            _ => None,
        })
        .collect()
}

/// The distance, cells, from `p` to the track of an arrow whose tip is
/// at `tip` pointing `dir` (× 1000): the segment from its tip back
/// [`TRACK_LEN_CELLS`].
fn to_track(p: [i16; 3], tip: [i16; 3], dir: [i16; 3]) -> f64 {
    let d = dir.map(f64::from);
    let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-9);
    let d = d.map(|c| c / l);
    let v = [0, 1, 2].map(|i| f64::from(p[i]) - f64::from(tip[i]));
    // along the way back from the tip, held to the track
    let back = (-(v[0] * d[0] + v[1] * d[1] + v[2] * d[2])).clamp(0.0, TRACK_LEN_CELLS);
    let q = [0, 1, 2].map(|i| v[i] + d[i] * back);
    (q[0] * q[0] + q[1] * q[1] + q[2] * q[2]).sqrt()
}

/// The wound arrow `a` made, of `wounds` (its body's): of its part, the
/// one whose middle is nearest its track, within [`TRACK_CELLS`].
pub fn plug_of(wounds: &BTreeMap<u32, Wound>, a: &In) -> Option<u32> {
    plug_in(wounds.iter(), a)
}

// A feed can already have this body's wounds in wire order.
pub(crate) fn plug_in<'a>(wounds: impl Iterator<Item = (&'a u32, &'a Wound)>, a: &In) -> Option<u32> {
    wounds
        .filter(|(_, w)| w.part == a.part)
        .map(|(seq, w)| (*seq, to_track(w.cell, a.cell, a.dir)))
        .filter(|(_, d)| *d <= TRACK_CELLS)
        .min_by(|x, y| x.1.total_cmp(&y.1).then(y.0.cmp(&x.0)))
        .map(|(seq, _)| seq)
}

/// The wounds of `body` (`wounds`, its own) an arrow lodged in it plugs.
pub fn plugged(r: &ArenaRead<'_>, body: BodyId, wounds: &BTreeMap<u32, Wound>) -> fold3::Result<BTreeSet<u32>> {
    if wounds.is_empty() {
        return Ok(BTreeSet::new());
    }
    Ok(arrows_in(r, body)?.iter().filter_map(|a| plug_of(wounds, a)).collect())
}

/// Is an arrow lodged in `body`'s arm `arm` (0 left, 1 right: its upper
/// arm or forearm).
pub fn arm_hindered(r: &ArenaRead<'_>, body: BodyId, arm: u8) -> fold3::Result<bool> {
    Ok(arrows_in(r, body)?.iter().any(|a| arm_of(a.part) == Some(arm)))
}

/// What `body`'s blow with `hands` (0 left, 1 right) starts with, or the
/// guard those hands hold, per mille: `lodged.arm_pm` with an arrow in
/// one of their arms, else exactly 1000.
pub fn arm_pm(r: &ArenaRead<'_>, body: BodyId, hands: &[u8]) -> fold3::Result<i64> {
    let ins = arrows_in(r, body)?;
    if ins.iter().any(|a| arm_of(a.part).is_some_and(|arm| hands.contains(&arm))) {
        Ok(Knobs::read(r)?.arm_pm)
    } else {
        Ok(1000)
    }
}

/// Has arrow `arrow` snapped (its voxels keep no nock: the shaft broke off).
/// (Throwing, slice 1: a thrown thing never snaps.)
pub fn snapped(r: &ArenaRead<'_>, arrow: ItemId) -> fold3::Result<bool> {
    if r.items.get(&arrow)?.is_some_and(|i| i.weapon != ARROW) {
        return Ok(false);
    }
    let v = crate::items::voxels_of(r, arrow)?;
    Ok(!v.is_empty() && !v.iter().any(|x| x.y == 0))
}

fn refuse<T>(why: String) -> fold3::Result<T> {
    Err(fold3::Error::reject(crate::rack::Refused(why)))
}

fn refusal(e: fold3::Error) -> String {
    match e.rejected::<crate::rack::Refused>() {
        Some(crate::rack::Refused(why)) => why.clone(),
        None => format!("could not pull: {e}"),
    }
}

/// The arrow `body` (alive, conscious) pulls next: of those in it a
/// working hand reaches, the one that hinders most ([`rank`]), then the
/// one whose wound drains most, then the first.
///
/// Of arrow `pick` when one is named (bodies, slice 5: the
/// TAB screen's choice): in `body`, and reached by a working hand.
fn pull_at(r: &ArenaRead<'_>, body: BodyId, pick: Option<ItemId>) -> fold3::Result<ItemId> {
    let (_, held) = crate::caps::read(r, body)?;
    if held & (1 << crate::caps::ALIVE) == 0 || held & (1 << crate::caps::CONSCIOUS) == 0 {
        return refuse(format!("body {body} cannot pull"));
    }
    let grasps = [
        held & (1 << crate::caps::GRASP_LEFT) != 0,
        held & (1 << crate::caps::GRASP_RIGHT) != 0,
    ];
    let ins = arrows_in(r, body)?;
    if ins.is_empty() {
        return refuse("no arrow in it".into());
    }
    let wounds = crate::wounds::of(r, body)?;
    let drain = |a: &In| plug_of(&wounds, a).and_then(|s| wounds.get(&s)).map_or(0, |w| u64::from(w.drain));
    if let Some(p) = pick
        && !ins.iter().any(|a| a.arrow == p)
    {
        return refuse(format!("arrow {p} is not in it"));
    }
    ins.iter()
        .filter(|a| pick.is_none_or(|p| p == a.arrow))
        .filter(|a| crate::bandage::reaches(a.part, grasps))
        .min_by_key(|a| (rank(a.part), std::cmp::Reverse(drain(a)), a.arrow))
        .map(|a| a.arrow)
        .map_or_else(|| refuse("no hand reaches the arrow".into()), Ok)
}

/// `body` starts pulling an arrow out of itself at `now_ms` (E held):
/// refused when it cannot.
pub fn start(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    start_at(db, body, None, now_ms)
}

/// [`start`] on arrow `pick` when one is named (bodies, slice 5).
pub fn start_at(db: &Db<Arena>, body: BodyId, pick: Option<ItemId>, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        pull_at(&tx.read(), body, pick)?;
        tx.pulls.upsert(body, now_ms)
    })
    .map_err(refusal)
}

/// `body` stops pulling (E let go): nothing comes out.
pub fn stop(db: &Db<Arena>, body: BodyId) -> Result<(), String> {
    db.write(|tx| tx.pulls.remove(&body).map(|_| ())).map_err(refusal)
}

/// `body` finishes its pull at `now_ms`: refused unless it started one,
/// `lodged.pull_ms` has passed on the server's clock, nothing ended it and
/// it still can. The arrow comes out ([`take_out`]; `drop` where it lies
/// if no quiver takes it, mm).
pub fn finish(db: &Db<Arena>, body: BodyId, now_ms: u64, drop: [i32; 2]) -> Result<(), String> {
    finish_at(db, body, None, now_ms, drop)
}

/// [`finish`] on arrow `pick` when one is named (bodies, slice 5).
pub fn finish_at(db: &Db<Arena>, body: BodyId, pick: Option<ItemId>, now_ms: u64, drop: [i32; 2]) -> Result<(), String> {
    db.write(|tx| {
        let Some(since) = tx.pulls.get(&body)? else {
            return refuse("no pull was started (or a blow ended it)".into());
        };
        let r = tx.read();
        let arrow = pull_at(&r, body, pick)?;
        let need = Knobs::read(&r)?.pull_ms;
        if now_ms.saturating_sub(since) < need {
            return refuse(format!("the pull takes {need} ms"));
        }
        tx.pulls.remove(&body)?;
        take_out(tx, body, arrow, drop)
    })
    .map_err(refusal)
}

/// `body` (alive, conscious, a hand that grasps) pulls `arrow` out of a
/// fallen body: a dead or senseless fighter, a corpse or a piece, not
/// itself. At once, as it takes a roll; it goes as [`take_out`] says.
pub fn pull_from(db: &Db<Arena>, body: BodyId, arrow: ItemId, drop: [i32; 2]) -> Result<(), String> {
    db.write(|tx| {
        let r = tx.read();
        let (_, held) = crate::caps::read(&r, body)?;
        if held & (1 << crate::caps::ALIVE) == 0 || held & (1 << crate::caps::CONSCIOUS) == 0 {
            return refuse(format!("body {body} cannot pull"));
        }
        if held & (1 << crate::caps::GRASP_LEFT | 1 << crate::caps::GRASP_RIGHT) == 0 {
            return refuse(format!("body {body} has no hand to pull with"));
        }
        let Some(Place::Lodged { body: from, .. }) = r.items.get(&arrow)?.map(|i| i.at) else {
            return refuse(format!("arrow {arrow} is in no body"));
        };
        if from == body {
            return refuse("that one is in itself: hold E alone".into());
        }
        if !crate::schema::is_loose(from) {
            let (_, theirs) = crate::caps::read(&r, from)?;
            if theirs & (1 << crate::caps::ALIVE) != 0 && theirs & (1 << crate::caps::CONSCIOUS) != 0 {
                return refuse(format!("body {from} has not fallen"));
            }
        }
        take_out(tx, body, arrow, drop)
    })
    .map_err(refusal)
}

/// `arrow` comes out of whatever it is lodged in, into `body`'s hand: to
/// the quiver of the bow `body` carries, at its first free slot, unless it
/// snapped or the quiver is full; else it lies at `drop` (mm). (Throwing,
/// slice 3: with no bow, to the body's own carried quiver.)
fn take_out(tx: &mut ArenaWrite<'_>, body: BodyId, arrow: ItemId, drop: [i32; 2]) -> fold3::Result<()> {
    let Some(row) = tx.items.get(&arrow)? else {
        return refuse(format!("there is no item {arrow}"));
    };
    let r = tx.read();
    // (throwing, slice 1: a thrown thing goes to a free hand of the puller
    // that grasps and reaches it, both for a two-handed one, else it lies
    // at `drop`)
    if row.weapon != ARROW {
        return out_to_hand(tx, body, arrow, &row, drop);
    }
    let mut at = Place::Stuck { at: crate::shot::lying(drop, [0.0, 0.0, 1.0], drop_y(tx, body)?) };
    // (throwing, slice 3: with no bow, to its own carried quiver)
    if row.weapon == ARROW
        && !snapped(&r, arrow)?
        && let Some(place) = crate::shot::quiver_place(tx, body)?
    {
        at = place;
    }
    tx.items.upsert(arrow, ItemRow { at, ..row })
}

/// A thrown thing pulled out of a body by `body` (throwing, slice 1): into
/// `body`'s free hand that grasps and does not lie on the arm it is in
/// (the right first), or both free hands for a two-handed one; else it
/// lies at `drop` (mm), falling from a little above the floor.
fn out_to_hand(tx: &mut ArenaWrite<'_>, body: BodyId, item: ItemId, row: &ItemRow, drop: [i32; 2]) -> fold3::Result<()> {
    let r = tx.read();
    let side = match row.at {
        Place::Lodged { part, .. } if body_of(&row.at) == Some(body) => hand_of(part).or(arm_of(part)),
        _ => None,
    };
    let (_, held) = crate::caps::read(&r, body)?;
    let mut free = Vec::new();
    for h in [1u8, 0u8] {
        let grasps = held & (1 << (crate::caps::GRASP_LEFT + h)) != 0;
        if grasps && side != Some(h) && r.holds.get(&(body, h))?.is_none() && !worn_on(&r, body)? {
            free.push(h);
        }
    }
    let two = crate::bodies::default_grip(r.weapons.get(&row.weapon)?.as_ref()) >= 2;
    if two && free.len() == 2 {
        return crate::bodies::move_item(tx, item, Place::Held { body, hand: 1 });
    }
    if !two && let Some(&h) = free.first() {
        return crate::bodies::set_grip(tx, body, item, 1, h);
    }
    let floor = crate::bodies::put_on_floor(tx, item, body, 0, [0; 6])?;
    if let Some(p) = tx.pieces.get(&floor)? {
        // (the arena, slice 1: above the place under the puller)
        let (x, y, z) = crate::place::rest_on(drop[0], drop[1], drop_y(tx, body)?);
        tx.pieces.upsert(floor, PieceRow { at: [x, y + 300, z, 0, 0, 0, 10000], ..p })?;
    }
    Ok(())
}

/// Where a thing `body` lets go of falls from, mm up (the arena, slice 1):
/// a metre over the clone's kept stance; the player's place is not kept,
/// so over the highest top at the drop (`place::rest_on`).
fn drop_y(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<i32> {
    Ok(match tx.read().stance.get(&body)? {
        Some(s) => s.pos_mm[1].saturating_add(1000),
        None => i32::MAX,
    })
}

/// The body a place is in, for a lodged thing.
fn body_of(at: &Place) -> Option<BodyId> {
    match *at {
        Place::Lodged { body, .. } => Some(body),
        _ => None,
    }
}

/// Does `body` wear the gloves (its hands are not free).
fn worn_on(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    // (performance pass, slice 4: the items on it, not every item)
    Ok(crate::items::held(r, crate::schema::Holder::Body(body))?.iter().any(|(_, i)| i.at == (Place::Worn { body })))
}

// ---- torn ----

type V3 = [f64; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Where the segment `p + t·d` (t in 0..=1) meets triangle `a b c`: its t.
fn seg_tri(p: V3, d: V3, a: V3, b: V3, c: V3) -> Option<f64> {
    let (e1, e2) = (sub(b, a), sub(c, a));
    let h = cross(d, e2);
    let det = dot(e1, h);
    if det.abs() < 1e-9 {
        return None;
    }
    let s = sub(p, a);
    let u = dot(s, h) / det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }
    let q = cross(s, e1);
    let v = dot(d, q) / det;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let t = dot(e2, q) / det;
    (0.0..=1.0).contains(&t).then_some(t)
}

/// A shaft placed for a blow: the arrow, its tip and way (unit, world mm)
/// and how far back from the tip it runs, mm.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shaft {
    pub arrow: ItemId,
    pub tip: V3,
    pub dir: V3,
    pub len_mm: f64,
}

/// Which of `shafts` the blade sweeping `path` (each step's base and tip,
/// world mm) crosses, and where: how far back from its tip, mm (the first
/// crossing along the path).
pub fn crossings(path: &[(V3, V3)], shafts: &[Shaft]) -> Vec<(ItemId, f64)> {
    let mut out = Vec::new();
    for s in shafts {
        let back = s.dir.map(|c| -c * s.len_mm);
        let hit = path.windows(2).find_map(|w| {
            let ((b0, t0), (b1, t1)) = (w[0], w[1]);
            seg_tri(s.tip, back, b0, t0, t1).or_else(|| seg_tri(s.tip, back, b0, t1, b1))
        });
        if let Some(t) = hit {
            out.push((s.arrow, t * s.len_mm));
        }
    }
    out
}

/// Wound `w` torn: its bleed raised a level, to grave at most (an
/// artery's class: it never clots and takes two rolls, draining at least
/// its part's artery run, the upper arm's for a part with none). `None`
/// when it is grave or worse already (an artery, a stump, the neck, the
/// heart).
pub fn tear(w: &Wound, k: &crate::blood::Knobs) -> Option<Wound> {
    if w.artery || w.core || w.part == NECK || (w.severed && crate::blood::is_limb(w.part)) {
        return None;
    }
    use crate::blood::Run;
    let grave = match crate::blood::run_of(w.part, w.cell[1]) {
        Some(Run::Forearm) => k.forearm,
        Some(Run::Thigh) => k.thigh,
        Some(Run::Shin) => k.shin,
        _ => k.arm,
    };
    let drain = u64::from(w.drain).max(grave).min(u64::from(u32::MAX)) as u32;
    Some(Wound { artery: true, drain, ..w.clone() })
}

/// Snap `arrow` (lodged, whole, its tip at `tip` pointing `dir`, world mm)
/// where a blow crossed it, `at_mm` back from its tip: the voxels of the
/// rows behind it come off as debris (a new item lying loose, falling from
/// where the shaft was, `origin` the body it was in); the head keeps the
/// rest (at least [`HEAD_ROWS`]). The new loose body.
pub fn snap(
    tx: &mut ArenaWrite<'_>,
    arrow: ItemId,
    at_mm: f64,
    tip: V3,
    dir: V3,
    origin: BodyId,
    now_ms: u64,
) -> fold3::Result<Option<BodyId>> {
    let r = tx.read();
    let vmm = f64::from(crate::items::models().voxel_mm);
    // the arrow's voxels by index, as stored (or whole, if it has none)
    let mut have: Vec<(u16, ItemVoxel)> = r
        .item_voxels
        .range((arrow, 0)..=(arrow, u16::MAX))
        .map(|row| row.map(|((_, i), v)| (i, v)))
        .collect::<fold3::Result<_>>()?;
    if have.is_empty() {
        let Some(w) = r.weapons.get(&ARROW.to_string())? else {
            return Ok(None);
        };
        have = crate::items::whole(ARROW, &w).into_iter().enumerate().map(|(i, v)| (i as u16, v)).collect();
        for (i, v) in &have {
            tx.item_voxels.upsert((arrow, *i), v.clone())?;
        }
    }
    let cut = (TIP_ROW - (at_mm / vmm).floor() as i16).min(TIP_ROW - HEAD_ROWS);
    let off: Vec<(u16, ItemVoxel)> = have.iter().filter(|(_, v)| v.y <= cut).cloned().collect();
    if off.is_empty() {
        return Ok(None);
    }
    let mut debris = crate::items::top_id(&r)?.saturating_add(1);
    while tx.items.get(&debris)?.is_some() {
        debris = debris.saturating_add(1);
    }
    let body = crate::bodies::new_body(tx)?;
    // (it falls from where the shaft was: the arrow model's frame, its
    // tail at the origin, turned from +y to the arrow's way)
    let l = dot(dir, dir).sqrt().max(1e-9);
    let d = dir.map(|c| c / l);
    let q = crate::shot::quat_to(d);
    let o = [0, 1, 2].map(|i| (tip[i] - d[i] * ARROW_MM).round() as i32);
    tx.pieces.upsert(
        body,
        PieceRow {
            kind: Kind::Item,
            origin,
            born_ms: now_ms,
            item: crate::items::DEBRIS.to_string(),
            frozen: Vec::new(),
            vel: [0; 6],
            at: [o[0], o[1], o[2], q[0], q[1], q[2], q[3]],
            rested: false,
        },
    )?;
    tx.items.upsert(debris, ItemRow { weapon: crate::items::DEBRIS.to_string(), home: -1, at: Place::Floor(body) })?;
    for (j, (i, v)) in off.into_iter().enumerate() {
        tx.item_voxels.remove(&(arrow, i))?;
        tx.item_voxels.upsert((debris, j as u16), v)?;
    }
    Ok(Some(body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::anatomy::{LEFT_HAND, LEFT_LEG, TORSO, UPPER_RIGHT_ARM};
    use crate::bodies::{self, CLONE, PLAYER};
    use crate::shot::FIRST;

    fn spawned() -> Db<Arena> {
        let db = crate::schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn wound(part: PartIx, cell: [i16; 3], drain: u32) -> Wound {
        Wound {
            part,
            cell,
            out: [0, 0, 1000],
            size: 5,
            class: 0,
            severed: false,
            at_ms: 0,
            drain,
            artery: false,
            core: false,
            inner: false,
            by: PLAYER,
            weapon: ARROW.into(),
            rolls: 0,
            spilled: false,
        }
    }

    /// The player's arrow `n` lodged in `body`'s `part`, its tip at `cell`
    /// pointing −z (in from the front of a body facing +z… any way: the
    /// track runs back along +z from the tip).
    fn lodge(db: &Db<Arena>, n: ItemId, body: BodyId, part: PartIx, cell: [i16; 3]) -> ItemId {
        let arrow = FIRST + 2 + n;
        db.write(|tx| bodies::move_item(tx, arrow, Place::Lodged { body, part, cell, dir: [0, 0, -1000] })).unwrap();
        arrow
    }

    fn open(db: &Db<Arena>, body: BodyId, seq: u32, w: Wound) {
        db.write(|tx| tx.wounds.upsert((body, seq), w)).unwrap();
    }

    fn caps(db: &Db<Arena>, body: BodyId) -> u8 {
        db.read(|r| crate::caps::read(r, body)).unwrap().1
    }

    fn place(db: &Db<Arena>, arrow: ItemId) -> Place {
        db.read(|r| r.items.get(&arrow)).unwrap().unwrap().at
    }

    #[test]
    fn an_arrow_plugs_the_wound_on_its_track_and_it_cannot_be_wrapped() {
        let db = spawned();
        // a wound 3 cells back along the track, and one off it
        open(&db, CLONE, 0, wound(TORSO, [0, 2, 4], 30_000));
        open(&db, CLONE, 1, wound(TORSO, [8, 2, 4], 30_000));
        lodge(&db, 0, CLONE, TORSO, [0, 2, 1]);
        let wounds = db.read(|r| crate::wounds::of(r, CLONE)).unwrap();
        assert_eq!(db.read(|r| plugged(r, CLONE, &wounds)).unwrap(), BTreeSet::from([0]));
        // a step lower: a muscle wound (one roll) drains nothing while in
        assert_eq!(crate::bandage::open_drain_as(&wounds[&0], true), 0);
        // the wrap takes the other one; with that closed, none is left
        crate::bandage::start(&db, CLONE, 0).unwrap();
        crate::bandage::finish(&db, CLONE, 3000).unwrap();
        let after = db.read(|r| crate::wounds::of(r, CLONE)).unwrap();
        assert_eq!((after[&0].rolls, after[&1].rolls), (0, 1));
        assert!(crate::bandage::start(&db, CLONE, 4000).is_err(), "the plugged wound is not wrapped");
        // and its drain on the wire is the plugged one
        let text: fold3::Result<String> = db.read(|r| {
            let rows = r.wounds.iter().collect::<fold3::Result<Vec<_>>>()?;
            Ok(crate::wire::wounds_plugged(&rows, &BTreeSet::from([(CLONE, 0)])))
        });
        let text = text.unwrap();
        assert_eq!(db.read(crate::session::wounds_frame).unwrap(), text);
        let line = text.lines().nth(1).unwrap();
        assert!(line.ends_with(" 0 0 0 0 0 1"), "{line}");
    }

    #[test]
    fn a_plugged_wound_bleeds_less_until_the_arrow_comes_out() {
        let k = |db: &Db<Arena>| db.read(|r| r.blood.get(&PLAYER)).unwrap().unwrap().left_ul;
        let run = |plug: bool| {
            let db = spawned();
            open(&db, PLAYER, 0, Wound { artery: true, ..wound(LEFT_LEG, [0, -10, 2], 200_000) });
            if plug {
                lodge(&db, 0, PLAYER, LEFT_LEG, [0, -10, -1]);
            }
            let full = k(&db);
            for t in 1..=10 {
                crate::blood::pulse(&db, &[PLAYER], t * 1000).unwrap();
            }
            full - k(&db)
        };
        let (open_lost, plugged_lost) = (run(false), run(true));
        assert!(open_lost > 0);
        // an artery takes two rolls: plugged, half of it
        assert_eq!(plugged_lost * 2, open_lost);
    }

    #[test]
    fn an_arrow_in_a_hand_stops_it_grasping_until_pulled() {
        let db = spawned();
        assert_ne!(caps(&db, CLONE) & (1 << crate::caps::GRASP_LEFT), 0);
        let arrow = lodge(&db, 0, CLONE, LEFT_HAND, [0, -2, 0]);
        let c = caps(&db, CLONE);
        assert_eq!(c & (1 << crate::caps::GRASP_LEFT), 0, "the left hand cannot grasp");
        assert_ne!(c & (1 << crate::caps::GRASP_RIGHT), 0, "the right still can");
        assert_ne!(c & (1 << crate::caps::ALIVE), 0);
        // pulled with the other hand: it grasps again
        start(&db, CLONE, 10_000).unwrap();
        assert!(finish(&db, CLONE, 11_000, [0, 0]).unwrap_err().contains("takes"));
        finish(&db, CLONE, 11_500, [100, -200]).unwrap();
        assert_ne!(caps(&db, CLONE) & (1 << crate::caps::GRASP_LEFT), 0);
        // the clone carries no bow (throwing, slice 3): it carries the arrow
        assert_eq!(place(&db, arrow), Place::Carried { body: CLONE, slot: 0 });
    }

    #[test]
    fn a_hand_does_not_pull_from_its_own_arm_and_the_worst_comes_first() {
        let db = spawned();
        // an arrow in the right upper arm and one in the left leg
        let arm = lodge(&db, 0, PLAYER, UPPER_RIGHT_ARM, [0, -4, 0]);
        let leg = lodge(&db, 1, PLAYER, LEFT_LEG, [0, -10, 0]);
        // the leg first (it hinders more); it goes back in the quiver of
        // the bow the player holds
        db.write(|tx| bodies::move_item(tx, FIRST, Place::Held { body: PLAYER, hand: 1 })).unwrap();
        start(&db, PLAYER, 0).unwrap();
        finish(&db, PLAYER, 1500, [0, 0]).unwrap();
        assert!(matches!(place(&db, leg), Place::Quiver { bow, .. } if bow == crate::shot::QUIVERS_FIRST), "{:?}", place(&db, leg));
        assert!(matches!(place(&db, arm), Place::Lodged { .. }));
        // an arrow in the left hand comes before the arm (the right hand
        // pulls it)
        let hand = lodge(&db, 2, PLAYER, LEFT_HAND, [0, -2, 0]);
        start(&db, PLAYER, 2000).unwrap();
        finish(&db, PLAYER, 3500, [0, 0]).unwrap();
        assert!(!matches!(place(&db, hand), Place::Lodged { .. }));
        assert!(matches!(place(&db, arm), Place::Lodged { .. }));
        // with an arrow in each hand, neither grasps: nothing reaches
        // anything (the right arm's needs the left hand)
        lodge(&db, 3, PLAYER, LEFT_HAND, [0, -2, 0]);
        lodge(&db, 4, PLAYER, crate::anatomy::RIGHT_HAND, [0, -2, 0]);
        assert!(start(&db, PLAYER, 4000).unwrap_err().contains("reaches"));
    }

    #[test]
    fn a_pull_needs_its_time_and_a_blow_ends_it() {
        let db = spawned();
        lodge(&db, 0, PLAYER, TORSO, [0, 2, 1]);
        assert!(finish(&db, PLAYER, 5000, [0, 0]).is_err(), "never started");
        start(&db, PLAYER, 0).unwrap();
        db.write(|tx| crate::bandage::interrupt(tx, PLAYER)).unwrap();
        assert!(finish(&db, PLAYER, 5000, [0, 0]).unwrap_err().contains("started"));
        start(&db, PLAYER, 6000).unwrap();
        stop(&db, PLAYER).unwrap();
        assert!(finish(&db, PLAYER, 9000, [0, 0]).is_err());
        // a living, standing body's arrow is its own to pull
        let arrow = FIRST + 2;
        assert!(pull_from(&db, CLONE, arrow, [0, 0]).unwrap_err().contains("fallen"));
    }

    #[test]
    fn one_is_pulled_from_a_fallen_body_at_once() {
        let db = spawned();
        let arrow = lodge(&db, 0, CLONE, TORSO, [0, 2, 1]);
        // the clone dead (its corpse keeps the arrows): a piece
        db.write(|tx| {
            let corpse = bodies::new_body(tx)?;
            crate::shot::to_corpse(tx, CLONE, corpse)
        })
        .unwrap();
        db.write(|tx| bodies::move_item(tx, FIRST, Place::OnBack { body: PLAYER })).unwrap();
        pull_from(&db, PLAYER, arrow, [0, 0]).unwrap();
        assert!(matches!(place(&db, arrow), Place::Quiver { bow, .. } if bow == crate::shot::QUIVERS_FIRST));
        assert!(pull_from(&db, PLAYER, arrow, [0, 0]).is_err(), "once");
    }

    #[test]
    fn a_blade_across_the_shaft_crosses_it_where_it_passes() {
        // a shaft from the origin back 730 mm along +z (pointing −z)
        let s = Shaft { arrow: 7, tip: [0.0, 1000.0, 0.0], dir: [0.0, 0.0, -1.0], len_mm: ARROW_MM };
        // a blade sweeping down across it 300 mm behind the tip
        let path: Vec<(V3, V3)> = (0..5)
            .map(|i| {
                let y = 1300.0 - 150.0 * f64::from(i);
                ([-400.0, y, 300.0], [400.0, y, 300.0])
            })
            .collect();
        let c = crossings(&path, &[s]);
        assert_eq!(c.len(), 1);
        assert!((c[0].1 - 300.0).abs() < 1e-6, "{c:?}");
        // one that passes above it does not
        let above: Vec<(V3, V3)> = path.iter().map(|(b, t)| ([b[0], b[1] + 800.0, b[2]], [t[0], t[1] + 800.0, t[2]])).collect();
        assert!(crossings(&above, &[s]).is_empty());
        // nor one behind its nock
        let behind: Vec<(V3, V3)> = path.iter().map(|(b, t)| ([b[0], b[1], 900.0], [t[0], t[1], 900.0])).collect();
        assert!(crossings(&behind, &[s]).is_empty());
    }

    #[test]
    fn a_tear_raises_a_wound_to_grave_at_most() {
        let k = crate::blood::Knobs::from(&crate::tuning::KNOBS.iter().map(|k| (k.key.to_string(), k.default)).collect::<Vec<_>>());
        let w = wound(TORSO, [0, 2, 4], 30_000);
        let t = tear(&w, &k).unwrap();
        assert!(t.artery && u64::from(t.drain) == k.arm.max(30_000));
        assert_eq!(crate::bandage::need(&t), 2);
        // plugged, it drains a step less: half
        assert_eq!(crate::bandage::open_drain_as(&t, true) * 2, u64::from(t.drain));
        assert!(tear(&t, &k).is_none(), "grave at most");
        assert!(tear(&Wound { part: NECK, ..w.clone() }, &k).is_none());
        let thigh = tear(&wound(LEFT_LEG, [0, -10, 0], 1), &k).unwrap();
        assert_eq!(u64::from(thigh.drain), k.thigh);
    }

    #[test]
    fn a_snapped_arrow_keeps_its_head_and_its_shaft_falls() {
        let db = spawned();
        let arrow = lodge(&db, 0, CLONE, TORSO, [0, 2, 1]);
        db.write(|tx| crate::items::fresh(tx, arrow, ARROW)).unwrap();
        let whole = db.read(|r| crate::items::voxels_of(r, arrow)).unwrap().len();
        assert!(!db.read(|r| snapped(r, arrow)).unwrap());
        let piece = db
            .write(|tx| snap(tx, arrow, 200.0, [0.0, 1200.0, 0.0], [0.0, 0.0, -1.0], CLONE, 5))
            .unwrap()
            .unwrap();
        let kept = db.read(|r| crate::items::voxels_of(r, arrow)).unwrap();
        assert!(db.read(|r| snapped(r, arrow)).unwrap());
        assert!(kept.iter().all(|v| v.y > TIP_ROW - 10) && kept.iter().any(|v| v.y == TIP_ROW), "{kept:?}");
        let (debris, row) = db
            .read(|r| -> fold3::Result<(ItemId, ItemRow)> {
                r.items.iter().find(|x| matches!(x, Ok((_, i)) if i.at == Place::Floor(piece))).unwrap()
            })
            .unwrap();
        assert_eq!(row.weapon, crate::items::DEBRIS);
        let fell = db.read(|r| crate::items::voxels_of(r, debris)).unwrap();
        assert_eq!(fell.len() + kept.len(), whole);
        let p = db.read(|r| r.pieces.get(&piece)).unwrap().unwrap();
        assert_eq!((p.at[0], p.at[1], p.at[2]), (0, 1200, 730), "from where the shaft was");
        // it still plugs and hinders, can be pulled, and never goes back
        // in a quiver
        db.write(|tx| bodies::move_item(tx, FIRST, Place::OnBack { body: PLAYER })).unwrap();
        let corpse = db.write(|tx| {
            let c = bodies::new_body(tx)?;
            crate::shot::to_corpse(tx, CLONE, c)?;
            Ok(c)
        });
        corpse.unwrap();
        pull_from(&db, PLAYER, arrow, [10, 20]).unwrap();
        assert!(matches!(place(&db, arrow), Place::Stuck { .. }));
        assert!(crate::shot::fetch(&db, PLAYER, arrow).is_err(), "a head is not shot again");
    }

    /// Bodies, slice 5: the TAB screen pulls a chosen arrow (the thigh's,
    /// not the hand's that would go first), by the same rules.
    #[test]
    fn a_chosen_arrow_is_pulled() {
        let db = spawned();
        let hand = lodge(&db, 0, CLONE, LEFT_HAND, [0, -2, 0]);
        let thigh = lodge(&db, 1, CLONE, LEFT_LEG, [0, -10, 2]);
        start_at(&db, CLONE, Some(thigh), 0).unwrap();
        finish_at(&db, CLONE, Some(thigh), 1500, [0, 0]).unwrap();
        assert!(!matches!(place(&db, thigh), Place::Lodged { .. }), "the thigh's is out");
        assert!(matches!(place(&db, hand), Place::Lodged { .. }), "the hand's stays");
        assert!(start_at(&db, CLONE, Some(thigh), 2000).unwrap_err().contains("not in it"));
        // the left hand's arrow: only the right hand reaches it, and it can
        start_at(&db, CLONE, Some(hand), 2000).unwrap();
    }

    #[test]
    fn the_pull_lines_parse() {
        use crate::wire::{ClientMsg, WRAP_DONE, WRAP_START, WRAP_STOP, parse};
        assert_eq!(parse("pull 1"), Ok(ClientMsg::Pull(PLAYER, WRAP_START, [0, 0])));
        assert_eq!(parse("pull-stop 2"), Ok(ClientMsg::Pull(CLONE, WRAP_STOP, [0, 0])));
        assert_eq!(parse("pull-done 1 -1200 3400"), Ok(ClientMsg::Pull(PLAYER, WRAP_DONE, [-1200, 3400])));
        assert_eq!(parse("pull-from 1 2097154 5 -6"), Ok(ClientMsg::PullFrom(PLAYER, 2_097_154, [5, -6])));
        // (bodies, slice 5: a chosen arrow)
        assert_eq!(parse("pull 1 2097154"), Ok(ClientMsg::PullAt(PLAYER, WRAP_START, [0, 0], 2_097_154)));
        assert_eq!(parse("pull-done 2 5 -6 7"), Ok(ClientMsg::PullAt(CLONE, WRAP_DONE, [5, -6], 7)));
        for bad in ["pull 17", "pull-done 1 0", "pull-done 1 0 99999", "pull-from 1 x 0 0"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
