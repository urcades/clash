//! Spawning voxel bodies into the database, and exporting one as a
//! `paper-doll/v3` document.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use fold3::schema::Db;
use paperdoll::{Body, Element, Endpoint, Json, Side, Vessel};

use crate::anatomy::{self, PARTS};
use crate::schema::RACK_PLACES;
use crate::schema::{
    Arena, ArenaWrite, BodyId, BodyRow, ElementRow, FIRST_PIECE, ItemId, ItemRow, PartIx, PieceRow,
    Place, Stance, Tissue, VoxelKey, VoxelRow, VoxelState,
};
use crate::{paint, strike, voxels, wounds};

pub const PLAYER: BodyId = 1;
pub const CLONE: BodyId = 2;

/// The hands of `holds` keys.
pub const LEFT: u8 = 0;
pub const RIGHT: u8 = 1;

/// What the two bodies hold at spawn: a broadsword (items 1 and 2) in
/// each right hand.
pub const SPAWN_HOLDS: [((BodyId, u8), ItemId); 2] = [((PLAYER, RIGHT), 1), ((CLONE, RIGHT), 2)];

/// Every item at spawn, and after a reset: (id, weapon, home rack place or
/// −1, where it is). The player's broadsword lives on rack place 0, which
/// starts empty; the clone's has no home.
pub const SPAWN_ITEMS: [(ItemId, &str, i32, Place); 7] = [
    (
        1,
        "broadsword",
        0,
        Place::Held {
            body: PLAYER,
            hand: RIGHT,
        },
    ),
    (
        2,
        "broadsword",
        -1,
        Place::Held {
            body: CLONE,
            hand: RIGHT,
        },
    ),
    (3, "mace", 1, Place::Rack(1)),
    (4, "morning-star", 2, Place::Rack(2)),
    (5, "spear", 3, Place::Rack(3)),
    (6, "dagger", 4, Place::Rack(4)),
    (7, "gloves", 5, Place::Rack(5)),
];

/// Make `holds` exactly `SPAWN_HOLDS` and `items` exactly `SPAWN_ITEMS`:
/// rows not in them removed, their rows written (over what is there, never
/// removed and written again; a row already right is not written).
fn seed_holds(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    let r = tx.read();
    let stale: Vec<(BodyId, u8)> = r
        .holds
        .iter()
        .map(|row| row.map(|(k, _)| k))
        .filter(|k| !matches!(k, Ok(k) if SPAWN_HOLDS.iter().any(|(s, _)| s == k)))
        .collect::<fold3::Result<_>>()?;
    for k in &stale {
        tx.holds.remove(k)?;
    }
    for (k, item) in SPAWN_HOLDS {
        if r.holds.get(&k)? != Some(item) {
            tx.holds.upsert(k, item)?;
        }
    }
    let stale: Vec<ItemId> = r
        .items
        .iter()
        .map(|row| row.map(|(k, _)| k))
        .filter(|k| !matches!(k, Ok(k) if SPAWN_ITEMS.iter().any(|(s, ..)| s == k)))
        .collect::<fold3::Result<_>>()?;
    for k in &stale {
        tx.items.remove(k)?;
    }
    for (id, weapon, home, at) in SPAWN_ITEMS {
        let row = ItemRow {
            weapon: weapon.to_string(),
            home,
            at,
        };
        if r.items.get(&id)?.as_ref() != Some(&row) {
            tx.items.upsert(id, row)?;
        }
    }
    Ok(())
}

/// Write a fresh body in one transaction, replacing any rows it had.
pub fn spawn(db: &Db<Arena>, body: BodyId, name: &str) -> fold3::Result<()> {
    db.write(|tx| write_body(tx, body, name))
}

/// Spawn `PLAYER` and `CLONE` (in one transaction), with `SPAWN_HOLDS` and
/// `SPAWN_ITEMS`, only if `bodies` is empty.
pub fn ensure_spawned(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        if !tx.read().bodies.is_empty()? {
            return Ok(());
        }
        write_body(tx, PLAYER, "player")?;
        write_body(tx, CLONE, "clone")?;
        seed_holds(tx)
    })
}

/// Allocate a body id for a piece or item: `FIRST_PIECE` the first time,
/// then one more each call. An id is never handed out twice, even after
/// its body is removed. Refused (a rejection) when the ids have run out.
pub fn new_body(tx: &mut ArenaWrite<'_>) -> fold3::Result<BodyId> {
    let id = tx.next_body.get()?.unwrap_or(FIRST_PIECE);
    let Some(next) = id.checked_add(1) else {
        return Err(fold3::Error::reject(NoIdsLeft));
    };
    tx.next_body.set(next)?;
    Ok(id)
}

/// Every body id has been handed out.
#[derive(Debug)]
pub struct NoIdsLeft;

impl std::fmt::Display for NoIdsLeft {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("no body ids are left")
    }
}

impl std::error::Error for NoIdsLeft {}

/// Remove every row `id` has in `bodies`, `pieces`, `voxels`, `ports`,
/// `elements`, `baseline`, `signal`, `breaks`, `wounds` and `paint_body`. An item
/// lying there (`Place::Floor(id)`) goes back to its home rack place when
/// it has one and nothing else is there; otherwise its `items` row goes.
pub fn remove_piece(tx: &mut ArenaWrite<'_>, id: BodyId) -> fold3::Result<()> {
    remove_loose(tx, id)?;
    let mut lying = None;
    let mut taken = [false; RACK_PLACES as usize];
    // the ids as committed, each read with this transaction's writes
    let ids: Vec<ItemId> = tx
        .read()
        .items
        .iter()
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for item in ids {
        let Some(row) = tx.items.get(&item)? else {
            continue;
        };
        match row.at {
            Place::Floor(body) if body == id => lying = Some((item, row.clone())),
            Place::Rack(place) => {
                if let Some(t) = taken.get_mut(place as usize) {
                    *t = true;
                }
            }
            _ => {}
        }
    }
    let Some((item, row)) = lying else {
        return Ok(());
    };
    let home = u8::try_from(row.home)
        .ok()
        .filter(|&h| h < RACK_PLACES && !taken[h as usize]);
    match home {
        Some(place) => tx.items.upsert(
            item,
            ItemRow {
                at: Place::Rack(place),
                ..row
            },
        ),
        None => tx.items.remove(&item).map(|_| ()),
    }
}

/// [`remove_piece`] without touching `items`.
fn remove_loose(tx: &mut ArenaWrite<'_>, id: BodyId) -> fold3::Result<()> {
    remove_body(tx, id, &HashSet::new())?;
    if tx.read().pieces.get(&id)?.is_some() {
        tx.pieces.remove(&id)?;
    }
    Ok(())
}

/// Store where loose body `id` (a piece or an item) came to rest: position
/// mm, quaternion × 10000 (see [`strike::check_rigid`]). Its velocity is
/// left as it was. Refused, with nothing written, for an id with no
/// `pieces` row, a zero quaternion or a position beyond
/// `pose::MAX_POS_MM`. A rest already stored is not written again.
pub fn set_rest(db: &Db<Arena>, id: BodyId, at: [i32; 7]) -> Result<(), String> {
    strike::check_rigid(&at)?;
    db.write(|tx| {
        let Some(row) = tx.pieces.get(&id)? else {
            return Err(fold3::Error::reject(NotLoose(id)));
        };
        if row.rested && row.at == at {
            return Ok(());
        }
        tx.pieces.upsert(
            id,
            PieceRow {
                at,
                rested: true,
                ..row
            },
        )
    })
    .map_err(|e| match e.rejected::<NotLoose>() {
        Some(why) => why.to_string(),
        None => format!("could not store the rest: {e}"),
    })
}

/// Postures a stance may hold.
pub const STANDING: u8 = 0;
pub const KNEELING: u8 = 1;
pub const SITTING: u8 = 2;
pub const DRAGGING: u8 = 3;
pub const CRUMPLED: u8 = 4;

/// The most `stance` messages one connection may send in a second.
pub const STANCES_PER_SECOND: u32 = 5;

/// Store where `body` stands. Only the clone's stance is kept. The
/// position is checked as a pose's is (each coordinate within
/// ±`pose::MAX_POS_MM`); the angles, any `i32`, are wrapped into one turn
/// about 0, as a pose's are; the posture must be `STANDING..=CRUMPLED`.
/// Refused, with nothing written, otherwise. A stance already stored is
/// not written again.
pub fn set_stance(db: &Db<Arena>, body: BodyId, stance: Stance) -> Result<(), String> {
    if body != CLONE {
        return Err(format!(
            "only the clone's stance is kept, not body {body}'s"
        ));
    }
    if stance.posture > CRUMPLED {
        return Err(format!("posture {} is not 0..={CRUMPLED}", stance.posture));
    }
    let mut pose = crate::pose::Pose::rest(stance.pos_mm, stance.yaw_mrad);
    (pose.pitch_mrad, pose.roll_mrad) = (stance.pitch_mrad, stance.roll_mrad);
    crate::pose::check(&pose)?;
    let pose = pose.clamped();
    let stance = Stance {
        yaw_mrad: pose.yaw_mrad,
        pitch_mrad: pose.pitch_mrad,
        roll_mrad: pose.roll_mrad,
        ..stance
    };
    db.write(|tx| {
        if tx.stance.get(&body)?.as_ref() == Some(&stance) {
            return Ok(());
        }
        tx.stance.upsert(body, stance)
    })
    .map_err(|e| format!("could not store the stance: {e}"))
}

/// A body that has no `pieces` row, so it cannot be put at rest.
#[derive(Debug)]
struct NotLoose(BodyId);

impl std::fmt::Display for NotLoose {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "body {} is not a loose piece or item", self.0)
    }
}

impl std::error::Error for NotLoose {}

/// Respawn `PLAYER` and `CLONE` in one transaction: every voxel whole and
/// intact, signal everywhere, each holding what it held at spawn
/// (`SPAWN_HOLDS`), every item back where it started (`SPAWN_ITEMS`).
/// Every piece and item body is removed, and all paint on
/// bodies and on the arena, and every stance (the clone goes back to its
/// spawn place). Strikes are kept.
pub fn reset(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let r = tx.read();
        let mut loose: BTreeSet<BodyId> = BTreeSet::new();
        for row in r.pieces.iter() {
            loose.insert(row?.0);
        }
        for row in r.bodies.range(FIRST_PIECE..) {
            loose.insert(row?.0);
        }
        // The two bodies are written before the pieces are removed. In a
        // fold3 transaction, writing a key that sorts before many keys
        // already removed in it costs time that grows with their number
        // (about 180 ms to put back the 4300 voxels of a cut-off lower
        // body after removing the piece's, against 2 ms the other way
        // round); piece ids sort after both bodies.
        clear_body(tx, PLAYER)?;
        clear_body(tx, CLONE)?;
        fill_body(tx, PLAYER, "player")?;
        fill_body(tx, CLONE, "clone")?;
        // items are put back whole by `seed_holds` below
        for id in loose {
            remove_loose(tx, id)?;
        }
        tx.paint_arena.clear()?;
        tx.stance.clear()?;
        seed_holds(tx)
    })
}

/// Remove every row `body` has, then write it fresh from the anatomy.
///
/// Voxels the fresh body also has are not removed but written over: in
/// fold3, removing a row and writing it again in one transaction costs
/// hundreds of times more than writing it over itself (about 460 ms
/// against 1 ms for a body, release build), and the net change is the
/// same.
fn write_body(tx: &mut ArenaWrite<'_>, body: BodyId, name: &str) -> fold3::Result<()> {
    clear_body(tx, body)?;
    fill_body(tx, body, name)
}

/// The voxel keys a freshly spawned `body` has.
fn fresh_keys(body: BodyId) -> HashSet<VoxelKey> {
    voxels::fills()
        .iter()
        .enumerate()
        .flat_map(|(ix, fill)| {
            fill.iter().map(move |&((x, y, z), _)| VoxelKey {
                body,
                part: ix as PartIx,
                x,
                y,
                z,
            })
        })
        .collect()
}

/// The first half of [`write_body`]: remove every row of `body` that the
/// fresh body will not write over.
fn clear_body(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    remove_body(tx, body, &fresh_keys(body))
}

/// The second half of [`write_body`]: write `body` fresh from the anatomy.
fn fill_body(tx: &mut ArenaWrite<'_>, body: BodyId, name: &str) -> fold3::Result<()> {
    let fills = voxels::fills();
    // the voxels it has now, as committed: a voxel already as it should be
    // is not written again
    let lo = VoxelKey {
        body,
        part: 0,
        x: i16::MIN,
        y: i16::MIN,
        z: i16::MIN,
    };
    let hi = VoxelKey {
        body,
        part: PartIx::MAX,
        x: i16::MAX,
        y: i16::MAX,
        z: i16::MAX,
    };
    let had: HashMap<VoxelKey, VoxelRow> = tx
        .read()
        .voxels
        .range(lo..=hi)
        .collect::<fold3::Result<_>>()?;
    let doll = anatomy::body_of(fills);
    let root = anatomy::part_ix(&doll.root).expect("the root is a part");
    tx.bodies.upsert(
        body,
        BodyRow {
            name: name.into(),
            root,
        },
    )?;
    for (ix, (p, fill)) in PARTS.iter().zip(fills).enumerate() {
        let ix = ix as PartIx;
        let vessel = &doll.vessels[p.id];
        for (side, to) in &vessel.ports {
            let neighbour = anatomy::part_ix(&to.vessel).expect("ports join parts");
            tx.ports.upsert((body, ix, side_index(*side)), neighbour)?;
        }
        for (pos, e) in vessel.contains.iter().enumerate() {
            let row = ElementRow {
                kind: e.kind.clone(),
                ty: e.ty.clone().unwrap_or_default(),
                id: e.id.clone().unwrap_or_default(),
            };
            tx.elements.upsert((body, ix, pos as u16), row)?;
        }
        let mut baseline: BTreeMap<Tissue, u32> = BTreeMap::new();
        for &((x, y, z), tissue) in fill {
            *baseline.entry(tissue).or_default() += 1;
            let key = VoxelKey {
                body,
                part: ix,
                x,
                y,
                z,
            };
            let row = VoxelRow {
                tissue,
                state: VoxelState::Intact,
                mark: 0,
            };
            if had.get(&key) != Some(&row) {
                tx.voxels.upsert(key, row)?;
            }
        }
        for (tissue, n) in baseline {
            tx.baseline.upsert((body, ix, tissue), n)?;
        }
    }
    strike::write_signal(tx, body, [true; 16])
}

/// Remove `body`'s rows from every table (its wounds and paint too), as
/// committed when the transaction began, except the voxels in `keep`
/// (their paint goes all the same).
fn remove_body(
    tx: &mut ArenaWrite<'_>,
    body: BodyId,
    keep: &HashSet<VoxelKey>,
) -> fold3::Result<()> {
    let r = tx.read();
    let lo = VoxelKey {
        body,
        part: 0,
        x: i16::MIN,
        y: i16::MIN,
        z: i16::MIN,
    };
    let hi = VoxelKey {
        body,
        part: PartIx::MAX,
        x: i16::MAX,
        y: i16::MAX,
        z: i16::MAX,
    };
    let voxels: Vec<VoxelKey> = r
        .voxels
        .range(lo..=hi)
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let ports: Vec<_> = r
        .ports
        .range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let elements: Vec<_> = r
        .elements
        .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let baseline: Vec<_> = r
        .baseline
        .range((body, 0, Tissue::Skin)..=(body, PartIx::MAX, Tissue::Armor))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let signal: Vec<_> = r
        .signal
        .range((body, 0)..=(body, PartIx::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    let broken: Vec<_> = r
        .breaks
        .range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX))
        .map(|row| row.map(|(k, _)| k))
        .collect::<fold3::Result<_>>()?;
    for k in voxels.iter().filter(|k| !keep.contains(k)) {
        tx.voxels.remove(k)?;
    }
    for k in &ports {
        tx.ports.remove(k)?;
    }
    for k in &elements {
        tx.elements.remove(k)?;
    }
    for k in &baseline {
        tx.baseline.remove(k)?;
    }
    for k in &signal {
        tx.signal.remove(k)?;
    }
    for k in &broken {
        tx.breaks.remove(k)?;
    }
    tx.bodies.remove(&body)?;
    wounds::remove_all(tx, body)?;
    paint::remove_all(tx, body)
}

/// A side's position in `Side::ALL`, as stored in `ports`.
fn side_index(side: Side) -> u8 {
    Side::ALL
        .iter()
        .position(|&s| s == side)
        .expect("ALL holds every side") as u8
}

/// A stored body that does not form a valid paperdoll body: an
/// out-of-range part or side, or a paperdoll law broken.
#[derive(Debug, Clone, PartialEq)]
pub struct InvalidBody {
    pub body: BodyId,
    pub problems: Vec<String>,
}

impl std::fmt::Display for InvalidBody {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "body {} is not a valid paperdoll body: {}",
            self.body,
            self.problems.join("; ")
        )
    }
}

impl std::error::Error for InvalidBody {}

/// The body as a `paper-doll/v3` document, each tissue element carrying
/// `{"integrity": intact voxels, "max": voxels at spawn}`, rebuilt from
/// `ports` and `elements` and validated. `Ok(None)` when the body does not
/// exist; `Err` for a storage error, or for stored rows that do not form a
/// valid body (an [`InvalidBody`] inside `fold3::Error::Rejected`).
pub fn export(db: &Db<Arena>, body: BodyId) -> fold3::Result<Option<Json>> {
    let invalid = |problem: String| {
        fold3::Error::reject(InvalidBody {
            body,
            problems: vec![problem],
        })
    };
    let part_id = |ix: PartIx| {
        PARTS
            .get(ix as usize)
            .map(|p| p.id.to_string())
            .ok_or_else(|| invalid(format!("no part {ix}")))
    };
    db.read(|r| {
        let Some(row) = r.bodies.get(&body)? else {
            return Ok(None);
        };
        let mut vessels: BTreeMap<String, Vessel> = PARTS
            .iter()
            .map(|p| {
                let vessel = Vessel {
                    accepts: Some(anatomy::accepts()),
                    contains: vec![],
                    ports: BTreeMap::new(),
                };
                (p.id.to_string(), vessel)
            })
            .collect();

        for row in r.ports.range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX)) {
            let ((_, ix, side), neighbour) = row?;
            let side = *Side::ALL
                .get(side as usize)
                .ok_or_else(|| invalid(format!("no side {side}")))?;
            let endpoint = Endpoint {
                vessel: part_id(neighbour)?,
                side: side.opposite(),
            };
            vessels
                .get_mut(&part_id(ix)?)
                .expect("every part has a vessel")
                .ports
                .insert(side, endpoint);
        }

        for row in r
            .elements
            .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX))
        {
            let ((_, ix, _), e) = row?;
            let data = match voxels::tissue_named(&e.ty).filter(|_| e.kind == "tissue") {
                Some(tissue) => {
                    let key = (body, ix, tissue);
                    let intact = r.intact.get(&key)?.unwrap_or(0);
                    let max = r.baseline.get(&key)?.unwrap_or(0);
                    Some(Json::Obj(vec![
                        ("integrity".into(), Json::Int(intact)),
                        ("max".into(), Json::Int(max.into())),
                    ]))
                }
                None => None,
            };
            let element = Element {
                kind: e.kind,
                ty: Some(e.ty).filter(|t| !t.is_empty()),
                id: Some(e.id).filter(|i| !i.is_empty()),
                data,
                body: None,
            };
            vessels
                .get_mut(&part_id(ix)?)
                .expect("every part has a vessel")
                .contains
                .push(element);
        }

        let doll = Body {
            root: part_id(row.root)?,
            vessels,
        };
        let problems = paperdoll::validate(&doll);
        if !problems.is_empty() {
            return Err(fold3::Error::reject(InvalidBody {
                body,
                problems: problems
                    .into_iter()
                    .map(|p| format!("{}: {}", p.path, p.message))
                    .collect(),
            }));
        }
        Ok(Some(paperdoll::document_to_json(&doll)))
    })
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use paperdoll::Json;

    use super::*;
    use crate::anatomy::PARTS;
    use crate::schema::{self, Kind, PieceRow, Tissue, memory};
    use crate::tuning;
    use crate::voxels::{fills, tissue_named};

    fn total_fill() -> usize {
        fills().iter().map(Vec::len).sum()
    }

    fn voxel_count(db: &Db<Arena>, body: BodyId) -> usize {
        db.read(|r| {
            r.voxels
                .iter()
                .map(|row| row.unwrap())
                .filter(|(k, _)| k.body == body)
                .count()
        })
    }

    struct Counts {
        bodies: usize,
        ports: usize,
        elements: usize,
        voxels: usize,
        baseline: usize,
    }

    fn counts(db: &Db<Arena>) -> Counts {
        db.read(|r| Counts {
            bodies: r.bodies.len().unwrap(),
            ports: r.ports.len().unwrap(),
            elements: r.elements.len().unwrap(),
            voxels: r.voxels.len().unwrap(),
            baseline: r.baseline.len().unwrap(),
        })
    }

    fn stances(db: &Db<Arena>) -> Vec<(BodyId, Stance)> {
        db.read(|r| r.stance.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    #[test]
    fn stance_is_stored_checked_and_reset() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let at = |posture| Stance {
            pos_mm: [300, 0, -2500],
            yaw_mrad: 1500,
            pitch_mrad: 0,
            roll_mrad: -10,
            posture,
        };
        assert!(stances(&db).is_empty());
        for (why, body, s) in [
            ("the player", PLAYER, at(STANDING)),
            ("an unknown body", 7, at(STANDING)),
            ("a piece id", 1000, at(STANDING)),
            ("posture 5", CLONE, at(5)),
            (
                "too far",
                CLONE,
                Stance {
                    pos_mm: [0, 0, 100_001],
                    ..at(STANDING)
                },
            ),
        ] {
            assert!(set_stance(&db, body, s).is_err(), "{why}");
            assert!(stances(&db).is_empty(), "{why}");
        }
        set_stance(&db, CLONE, at(KNEELING)).unwrap();
        assert_eq!(stances(&db), vec![(CLONE, at(KNEELING))]);
        // the same again writes nothing
        let sub = db.read(|r| r.stance.subscribe());
        set_stance(&db, CLONE, at(KNEELING)).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
        // angles are wrapped into one turn; the edge positions are fine
        let turned = Stance {
            pos_mm: [-100_000, 0, 100_000],
            yaw_mrad: 1500 + 6283,
            ..at(CRUMPLED)
        };
        set_stance(&db, CLONE, turned).unwrap();
        let (_, kept) = &stances(&db)[0];
        assert_eq!(kept.yaw_mrad, 1500);
        assert_eq!(kept.posture, CRUMPLED);
        reset(&db).unwrap();
        assert!(stances(&db).is_empty());
    }

    fn holds_of(db: &Db<Arena>) -> Vec<((BodyId, u8), ItemId)> {
        db.read(|r| r.holds.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    fn items_of(db: &Db<Arena>) -> Vec<(ItemId, ItemRow)> {
        db.read(|r| r.items.iter().collect::<fold3::Result<Vec<_>>>())
            .unwrap()
    }

    /// Each item is in exactly one place: a hand matches its `holds` row
    /// both ways, no two items share a rack place or a floor body, and a
    /// floor body is an item body.
    fn each_item_in_one_place(db: &Db<Arena>) {
        let items = items_of(db);
        let holds = holds_of(db);
        let mut seen = HashSet::new();
        for (id, row) in &items {
            assert!(seen.insert(row.at.clone()), "item {id} shares {:?}", row.at);
            match row.at {
                Place::Held { body, hand } => {
                    assert!(holds.contains(&((body, hand), *id)), "item {id}")
                }
                Place::Rack(p) => assert!(p < RACK_PLACES, "item {id}"),
                Place::Floor(body) => db.read(|r| {
                    let piece = r.pieces.get(&body).unwrap().expect("an item body");
                    assert_eq!(piece.kind, Kind::Item);
                    assert_eq!(piece.item, row.weapon);
                }),
                Place::Worn { .. } => {}
            }
        }
        for ((body, hand), id) in &holds {
            let row = &items.iter().find(|(i, _)| i == id).expect("held item").1;
            assert!(
                row.at
                    == Place::Held {
                        body: *body,
                        hand: *hand
                    }
                    || row.at == Place::Worn { body: *body },
                "{row:?}"
            );
        }
    }

    fn spawn_items() -> Vec<(ItemId, ItemRow)> {
        SPAWN_ITEMS
            .iter()
            .map(|(id, weapon, home, at)| {
                (
                    *id,
                    ItemRow {
                        weapon: weapon.to_string(),
                        home: *home,
                        at: at.clone(),
                    },
                )
            })
            .collect()
    }

    #[test]
    fn seven_items_after_spawn_and_after_reset() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let rack = |db: &Db<Arena>| -> Vec<(u8, String)> {
            let mut on: Vec<(u8, String)> = items_of(db)
                .into_iter()
                .filter_map(|(_, row)| match row.at {
                    Place::Rack(p) => Some((p, row.weapon)),
                    _ => None,
                })
                .collect();
            on.sort();
            on
        };
        let want_rack: Vec<(u8, String)> = [
            (1, "mace"),
            (2, "morning-star"),
            (3, "spear"),
            (4, "dagger"),
            (5, "gloves"),
        ]
        .map(|(p, w)| (p, w.to_string()))
        .to_vec();
        assert_eq!(items_of(&db), spawn_items());
        assert_eq!(rack(&db), want_rack, "places 1-5 filled, 0 empty");
        each_item_in_one_place(&db);
        // items moved about, a stray one added: reset puts all seven back
        db.write(|tx| {
            tx.holds.remove(&(PLAYER, RIGHT))?;
            tx.items.update(&1, |i| i.at = Place::Rack(0))?;
            tx.items.update(&3, |i| {
                i.at = Place::Held {
                    body: PLAYER,
                    hand: LEFT,
                }
            })?;
            tx.holds.upsert((PLAYER, LEFT), 3)?;
            tx.items.upsert(
                9,
                ItemRow {
                    weapon: "dagger".into(),
                    home: -1,
                    at: Place::Floor(5000),
                },
            )
        })
        .unwrap();
        reset(&db).unwrap();
        assert_eq!(items_of(&db), spawn_items());
        assert_eq!(rack(&db), want_rack);
        each_item_in_one_place(&db);
        // a reset that changes nothing writes nothing to `items`
        let sub = db.read(|r| r.items.subscribe());
        reset(&db).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
    }

    /// An item body lying loose, holding item `item`.
    fn drop_item(db: &Db<Arena>, item: ItemId) -> BodyId {
        db.write(|tx| {
            let id = new_body(tx)?;
            let weapon = tx.items.get(&item)?.unwrap().weapon;
            for hand in [LEFT, RIGHT] {
                for body in [PLAYER, CLONE] {
                    if tx.holds.get(&(body, hand))? == Some(item) {
                        tx.holds.remove(&(body, hand))?;
                    }
                }
            }
            tx.items.update(&item, |i| i.at = Place::Floor(id))?;
            tx.pieces.upsert(
                id,
                PieceRow {
                    kind: Kind::Item,
                    origin: CLONE,
                    born_ms: 0,
                    item: weapon,
                    frozen: vec![],
                    vel: [0; 6],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: true,
                },
            )?;
            Ok(id)
        })
        .unwrap()
    }

    #[test]
    fn an_evicted_floor_item_goes_home_or_is_removed() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let at = |db: &Db<Arena>, item| db.read(|r| r.items.get(&item)).unwrap().map(|i| i.at);
        // the mace (home 1) goes back to its place
        let mace = drop_item(&db, 3);
        each_item_in_one_place(&db);
        db.write(|tx| remove_piece(tx, mace)).unwrap();
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        db.read(|r| assert!(r.pieces.get(&mace).unwrap().is_none()));
        each_item_in_one_place(&db);
        // the clone's sword has no home: its row goes
        let sword = drop_item(&db, 2);
        db.write(|tx| remove_piece(tx, sword)).unwrap();
        assert_eq!(at(&db, 2), None);
        // the player's sword (home 0, free) goes home
        let sword = drop_item(&db, 1);
        db.write(|tx| remove_piece(tx, sword)).unwrap();
        assert_eq!(at(&db, 1), Some(Place::Rack(0)));
        // the spear's home taken by the dagger: the spear's row goes
        let spear = drop_item(&db, 5);
        db.write(|tx| tx.items.update(&6, |i| i.at = Place::Rack(3)))
            .unwrap();
        db.write(|tx| remove_piece(tx, spear)).unwrap();
        assert_eq!(at(&db, 5), None);
        assert_eq!(at(&db, 6), Some(Place::Rack(3)));
        each_item_in_one_place(&db);
        // two evictions in one transaction: the second sees the first's
        // return (both would go home to place 1; only one fits)
        let (a, b) = (drop_item(&db, 3), drop_item(&db, 4));
        db.write(|tx| tx.items.update(&4, |i| i.home = 1)).unwrap();
        db.write(|tx| {
            remove_piece(tx, a)?;
            remove_piece(tx, b)
        })
        .unwrap();
        assert_eq!(at(&db, 3), Some(Place::Rack(1)));
        assert_eq!(at(&db, 4), None);
        each_item_in_one_place(&db);
        // a piece that is not an item leaves `items` alone
        let before = items_of(&db);
        let piece = db.write(stored_piece).unwrap();
        db.write(|tx| remove_piece(tx, piece)).unwrap();
        assert_eq!(items_of(&db), before);
    }

    #[test]
    fn both_bodies_hold_a_sword_after_spawn_and_reset() {
        let want = vec![((PLAYER, RIGHT), 1), ((CLONE, RIGHT), 2)];
        let db = memory();
        ensure_spawned(&db).unwrap();
        assert_eq!(holds_of(&db), want);
        // a stray row goes, a lost one comes back
        db.write(|tx| {
            tx.holds.remove(&(CLONE, RIGHT))?;
            tx.holds.upsert((PLAYER, LEFT), 6)
        })
        .unwrap();
        reset(&db).unwrap();
        assert_eq!(holds_of(&db), want);
        // a reset that changes nothing writes nothing to `holds`
        let sub = db.read(|r| r.holds.subscribe());
        reset(&db).unwrap();
        assert!(sub.try_recv().unwrap().is_none());
    }

    #[test]
    fn spawn_writes_everything() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let expected = total_fill();
        assert_eq!(voxel_count(&db, PLAYER), expected);
        db.read(|r| {
            let baseline: Vec<((BodyId, u8, Tissue), u32)> =
                r.baseline.iter().map(|row| row.unwrap()).collect();
            let sum: u32 = baseline.iter().map(|(_, n)| n).sum();
            assert_eq!(sum as usize, expected);
            assert_eq!(r.ports.len().unwrap(), 30);
            for (key, n) in &baseline {
                assert_eq!(r.intact.get(key).unwrap(), Some(i64::from(*n)), "{key:?}");
            }
            assert_eq!(r.intact.iter().count(), baseline.len());
            let row = r.bodies.get(&PLAYER).unwrap().unwrap();
            assert_eq!(row.name, "player");
            assert_eq!(PARTS[row.root as usize].id, "torso");
            assert!(r.elements.len().unwrap() > 0);
        });
    }

    #[test]
    fn spawn_replaces() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let once = counts(&db);
        spawn(&db, PLAYER, "player").unwrap();
        let twice = counts(&db);
        assert_eq!(
            (
                twice.bodies,
                twice.ports,
                twice.elements,
                twice.voxels,
                twice.baseline
            ),
            (
                once.bodies,
                once.ports,
                once.elements,
                once.voxels,
                once.baseline
            )
        );
    }

    #[test]
    fn spawn_leaves_other_bodies_alone() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        spawn(&db, CLONE, "clone").unwrap();
        spawn(&db, PLAYER, "player").unwrap();
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        assert_eq!(voxel_count(&db, PLAYER), total_fill());
    }

    #[test]
    fn ensure_spawned_is_idempotent() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        // damage one voxel: a second spawn would restore it
        let (key, _) = db.read(|r| r.voxels.iter().next().unwrap().unwrap());
        db.write(|tx| tx.voxels.update(&key, |v| v.state = VoxelState::Crushed))
            .unwrap();
        ensure_spawned(&db).unwrap();
        db.read(|r| {
            assert_eq!(r.bodies.len().unwrap(), 2);
            assert_eq!(
                r.voxels.get(&key).unwrap().unwrap().state,
                VoxelState::Crushed
            );
        });
        assert_eq!(counts(&db).voxels, 2 * total_fill());
    }

    /// One commit restores what was damaged, on both bodies, and nothing
    /// else changes.
    #[test]
    fn reset_restores_both_bodies_in_one_commit() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let fresh: Vec<_> = db.read(|r| r.voxels.iter().map(|v| v.unwrap()).collect());
        let (gone, crushed) = (fresh[10].0.clone(), fresh[fresh.len() - 10].0.clone());
        assert_eq!((gone.body, crushed.body), (PLAYER, CLONE));
        db.write(|tx| {
            tx.voxels.remove(&gone)?;
            tx.voxels
                .update(&crushed, |v| v.state = VoxelState::Crushed)?;
            tx.signal.upsert((CLONE, 5), false)
        })
        .unwrap();
        let sub = db.read(|r| r.voxels.subscribe());
        reset(&db).unwrap();
        let commit = sub.try_recv().unwrap().expect("a commit");
        let keys: Vec<_> = commit.changes.iter().map(|(k, _)| k.clone()).collect();
        assert_eq!(keys, vec![gone, crushed]);
        assert!(sub.try_recv().unwrap().is_none());
        let after: Vec<_> = db.read(|r| r.voxels.iter().map(|v| v.unwrap()).collect());
        assert_eq!(after, fresh);
        db.read(|r| assert_eq!(r.signal.get(&(CLONE, 5)).unwrap(), Some(true)));
    }

    #[test]
    fn reset_removes_pieces() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        db.write(|tx| {
            let id = new_body(tx)?;
            tx.pieces.upsert(
                id,
                PieceRow {
                    kind: Kind::Piece,
                    origin: CLONE,
                    born_ms: 0,
                    item: String::new(),
                    frozen: vec![],
                    vel: [0; 6],
                    at: [0, 0, 0, 0, 0, 0, 10000],
                    rested: true,
                },
            )?;
            tx.bodies.upsert(
                id,
                BodyRow {
                    name: "piece".into(),
                    root: 0,
                },
            )?;
            for x in 0..3 {
                tx.voxels.upsert(
                    VoxelKey {
                        body: id,
                        part: 0,
                        x,
                        y: 0,
                        z: 0,
                    },
                    VoxelRow {
                        tissue: Tissue::Bone,
                        state: VoxelState::Intact,
                        mark: 0,
                    },
                )?;
            }
            tx.baseline.upsert((id, 0, Tissue::Bone), 3)?;
            tx.signal.upsert((id, 0), true)
        })
        .unwrap();
        reset(&db).unwrap();
        db.read(|r| {
            assert_eq!(r.pieces.len().unwrap(), 0);
            assert_eq!(r.bodies.len().unwrap(), 2);
            assert!(r.voxels.iter().all(|v| v.unwrap().0.body < FIRST_PIECE));
            assert!(r.baseline.iter().all(|v| v.unwrap().0.0 < FIRST_PIECE));
            assert!(r.signal.iter().all(|v| v.unwrap().0.0 < FIRST_PIECE));
        });
        assert_eq!(voxel_count(&db, PLAYER), total_fill());
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        assert_eq!(voxel_count(&db, FIRST_PIECE), 0);
    }

    /// A piece with a `bodies` row, three voxels and a `pieces` row.
    fn stored_piece(tx: &mut ArenaWrite<'_>) -> fold3::Result<BodyId> {
        let id = new_body(tx)?;
        tx.pieces.upsert(
            id,
            PieceRow {
                kind: Kind::Piece,
                origin: CLONE,
                born_ms: 0,
                item: String::new(),
                frozen: vec![],
                vel: [0; 6],
                at: [0, 0, 0, 0, 0, 0, 10000],
                rested: true,
            },
        )?;
        tx.bodies.upsert(
            id,
            BodyRow {
                name: "piece".into(),
                root: 0,
            },
        )?;
        for x in 0..3 {
            tx.voxels.upsert(
                VoxelKey {
                    body: id,
                    part: 0,
                    x,
                    y: 0,
                    z: 0,
                },
                VoxelRow {
                    tissue: Tissue::Bone,
                    state: VoxelState::Intact,
                    mark: 0,
                },
            )?;
        }
        Ok(id)
    }

    #[test]
    fn remove_piece_removes_only_that_piece() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let (a, b) = db
            .write(|tx| Ok((stored_piece(tx)?, stored_piece(tx)?)))
            .unwrap();
        assert_eq!((a, b), (FIRST_PIECE, FIRST_PIECE + 1));
        db.write(|tx| remove_piece(tx, a)).unwrap();
        db.read(|r| {
            assert_eq!(r.pieces.get(&a).unwrap(), None);
            assert_eq!(r.bodies.get(&a).unwrap(), None);
            assert!(r.pieces.get(&b).unwrap().is_some());
            assert!(r.bodies.get(&b).unwrap().is_some());
        });
        assert_eq!(voxel_count(&db, a), 0);
        assert_eq!(voxel_count(&db, b), 3);
        assert_eq!(voxel_count(&db, CLONE), total_fill());
        // the id is not handed out again
        assert_eq!(db.write(new_body).unwrap(), FIRST_PIECE + 2);
    }

    /// A piece that is moving: not rested, a velocity, at the identity.
    fn moving_piece(db: &Db<Arena>, kind: Kind) -> BodyId {
        db.write(|tx| {
            let id = stored_piece(tx)?;
            tx.pieces.update(&id, |p| {
                p.kind = kind;
                p.rested = false;
                p.vel = [1, 2, 3, 4, 5, 6];
            })?;
            Ok(id)
        })
        .unwrap()
    }

    #[test]
    fn rest_is_stored_and_checked() {
        let db = memory();
        ensure_spawned(&db).unwrap();
        let id = moving_piece(&db, Kind::Piece);
        let pieces = |db: &Db<Arena>| {
            db.read(|r| r.pieces.iter().collect::<fold3::Result<Vec<_>>>())
                .unwrap()
        };
        let before = pieces(&db);
        let sub = db.read(|r| r.pieces.subscribe());
        let here = [10, 20, 30, 0, 7071, 0, 7071];
        for (why, body, at) in [
            ("unknown id", 5555, here),
            ("not a piece", CLONE, here),
            ("zero quaternion", id, [10, 20, 30, 0, 0, 0, 0]),
            ("too far", id, [100_001, 20, 30, 0, 0, 0, 10000]),
            ("too far below", id, [10, -100_001, 30, 0, 0, 0, 10000]),
        ] {
            let err = set_rest(&db, body, at).expect_err(why);
            assert!(!err.is_empty() && err.len() < 200, "{why}: {err}");
            assert_eq!(pieces(&db), before, "{why}");
        }
        assert!(
            sub.try_recv().unwrap().is_none(),
            "a refusal writes nothing"
        );

        // the edge of the arena is allowed
        set_rest(&db, id, [100_000, 20, -100_000, 0, 7071, 0, 7071]).unwrap();
        set_rest(&db, id, here).unwrap();
        let row = db.read(|r| r.pieces.get(&id)).unwrap().unwrap();
        assert_eq!(row.at, here);
        assert!(row.rested);
        assert_eq!(
            row.vel,
            [1, 2, 3, 4, 5, 6],
            "the velocity is left as it was"
        );
        while sub.try_recv().unwrap().is_some() {}
        // the same rest again writes nothing
        set_rest(&db, id, here).unwrap();
        assert!(sub.try_recv().unwrap().is_none());

        // an item rests the same way
        let item = moving_piece(&db, Kind::Item);
        set_rest(&db, item, here).unwrap();
        let row = db.read(|r| r.pieces.get(&item)).unwrap().unwrap();
        assert!(row.rested && row.at == here);
    }

    #[derive(Debug)]
    struct NotNow;
    impl std::fmt::Display for NotNow {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("not now")
        }
    }
    impl std::error::Error for NotNow {}

    #[test]
    fn an_id_taken_in_a_refused_transaction_is_not_consumed() {
        let db = memory();
        let refused = db.write(|tx| -> fold3::Result<()> {
            assert_eq!(new_body(tx)?, FIRST_PIECE);
            Err(fold3::Error::reject(NotNow))
        });
        assert!(refused.is_err());
        assert_eq!(db.write(new_body).unwrap(), FIRST_PIECE);
    }

    #[test]
    fn ids_run_out_rather_than_wrap() {
        let db = memory();
        db.write(|tx| tx.next_body.set(u32::MAX)).unwrap();
        assert!(db.write(new_body).is_err());
        db.read(|r| assert_eq!(r.next_body.get().unwrap(), Some(u32::MAX)));
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("duel-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn survives_reopen() {
        let dir = temp_dir("reopen");
        let path = dir.to_str().unwrap();
        let db = schema::open(path).unwrap();
        ensure_spawned(&db).unwrap();
        tuning::set(&db, "move.sv_gravity", 20000).unwrap();
        let voxels = counts(&db).voxels;
        db.close().unwrap();

        let db = schema::open(path).unwrap();
        ensure_spawned(&db).unwrap();
        let after = counts(&db);
        assert_eq!(after.bodies, 2);
        assert_eq!(after.voxels, voxels);
        let gravity = tuning::effective(&db)
            .unwrap()
            .into_iter()
            .find(|(k, _)| k == "move.sv_gravity")
            .unwrap()
            .1;
        assert_eq!(gravity, 20000);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_store_is_reported() {
        let dir = temp_dir("stale");
        std::fs::create_dir_all(&dir).unwrap();
        // fold3 reads its manifest first when opening a directory
        std::fs::write(
            dir.join("MANIFEST"),
            [0xff, 0xfe, 0x00, 0x13, 0x37, 0x80, 0x81],
        )
        .unwrap();
        let opened = schema::open(dir.to_str().unwrap());
        assert!(opened.is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn member<'a>(json: &'a Json, key: &str) -> &'a Json {
        let Json::Obj(members) = json else {
            panic!("{key}: not an object")
        };
        &members
            .iter()
            .find(|(k, _)| k == key)
            .unwrap_or_else(|| panic!("no {key}"))
            .1
    }

    #[test]
    fn export_rejects_a_corrupt_body() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        // a one-sided port: torso.top still points at the neck, neck.bottom is gone
        let neck = crate::anatomy::part_ix("neck").unwrap();
        db.write(|tx| tx.ports.remove(&(PLAYER, neck, side_index(Side::Bottom))))
            .unwrap();
        let err = export(&db, PLAYER).unwrap_err();
        let invalid = err
            .rejected::<InvalidBody>()
            .expect("an InvalidBody rejection");
        assert_eq!(invalid.body, PLAYER);
        assert!(!invalid.problems.is_empty());

        // an element in a part that does not exist
        db.write(|tx| {
            let row = ElementRow {
                kind: "tissue".into(),
                ty: "skin".into(),
                id: "skin".into(),
            };
            tx.elements.upsert((CLONE, 99, 0), row)?;
            tx.bodies.upsert(
                CLONE,
                BodyRow {
                    name: "clone".into(),
                    root: 2,
                },
            )
        })
        .unwrap();
        assert!(
            export(&db, CLONE)
                .unwrap_err()
                .rejected::<InvalidBody>()
                .is_some()
        );
    }

    #[test]
    fn export_is_valid_paperdoll() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let doc = export(&db, PLAYER).unwrap().expect("player exists");
        assert_eq!(export(&db, CLONE).unwrap(), None);

        // each tissue element's data is its baseline count, all intact
        let Json::Obj(vessels) = member(member(&doc, "body"), "vessels") else {
            panic!("vessels")
        };
        assert_eq!(vessels.len(), 16);
        let mut seen = 0;
        db.read(|r| {
            for (vessel, v) in vessels {
                let ix = crate::anatomy::part_ix(vessel).unwrap();
                let Json::Arr(contains) = member(v, "contains") else {
                    panic!("contains")
                };
                for e in contains {
                    let Json::Str(ty) = member(e, "type") else {
                        panic!("type")
                    };
                    let tissue = tissue_named(ty).unwrap();
                    let n = r.baseline.get(&(PLAYER, ix, tissue)).unwrap().unwrap();
                    let n = Json::Int(n.into());
                    let want = Json::Obj(vec![("integrity".into(), n.clone()), ("max".into(), n)]);
                    assert_eq!(member(e, "data"), &want, "{vessel}/{ty}");
                    seen += 1;
                }
            }
            assert_eq!(seen, r.baseline.len().unwrap());
        });

        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let schema = root.join(".reference/paperdoll/schema/paper-doll-v3.schema.json");
        if !schema.exists() {
            println!("skipping schema check: .reference/ is absent");
            return;
        }
        let file = std::env::temp_dir().join(format!("duel-export-{}.json", std::process::id()));
        std::fs::write(&file, doc.to_string()).unwrap();
        let output = std::process::Command::new("node")
            .arg(root.join("crates/paperdoll/tests/schema.mjs"))
            .arg(&file)
            .output()
            .expect("node is required for the schema check");
        let _ = std::fs::remove_file(&file);
        assert!(
            output.status.success(),
            "schema check failed: {}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}
