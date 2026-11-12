//! Spawning voxel bodies into the database, and exporting one as a
//! `paper-doll/v3` document.

use std::collections::BTreeMap;

use fold3::schema::Db;
use paperdoll::{Body, Element, Endpoint, Json, Side, Vessel};

use crate::anatomy::{self, PARTS};
use crate::schema::{
    Arena, ArenaWrite, BodyId, BodyRow, ElementRow, PartIx, Tissue, VoxelKey, VoxelRow, VoxelState,
};
use crate::voxels::{self, fill};

pub const PLAYER: BodyId = 1;
pub const CLONE: BodyId = 2;

/// Write a fresh body in one transaction, replacing any rows it had.
pub fn spawn(db: &Db<Arena>, body: BodyId, name: &str) -> fold3::Result<()> {
    db.write(|tx| write_body(tx, body, name))
}

/// Spawn `PLAYER` and `CLONE` (in one transaction) only if `bodies` is empty.
pub fn ensure_spawned(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        if !tx.read().bodies.is_empty()? {
            return Ok(());
        }
        write_body(tx, PLAYER, "player")?;
        write_body(tx, CLONE, "clone")
    })
}

/// Remove every row `body` has, then write it fresh from the anatomy.
fn write_body(tx: &mut ArenaWrite<'_>, body: BodyId, name: &str) -> fold3::Result<()> {
    remove_body(tx, body)?;

    let doll = anatomy::body();
    let root = anatomy::part_ix(&doll.root).expect("the root is a part");
    tx.bodies.upsert(
        body,
        BodyRow {
            name: name.into(),
            root,
        },
    )?;
    for (ix, p) in PARTS.iter().enumerate() {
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
        for ((x, y, z), tissue) in fill(p) {
            *baseline.entry(tissue).or_default() += 1;
            let key = VoxelKey {
                body,
                part: ix,
                x,
                y,
                z,
            };
            tx.voxels.upsert(
                key,
                VoxelRow {
                    tissue,
                    state: VoxelState::Intact,
                },
            )?;
        }
        for (tissue, n) in baseline {
            tx.baseline.upsert((body, ix, tissue), n)?;
        }
    }
    Ok(())
}

/// Remove `body`'s rows from every table, as committed when the
/// transaction began.
fn remove_body(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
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
    for k in &voxels {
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
    tx.bodies.remove(&body)?;
    Ok(())
}

/// A side's position in `Side::ALL`, as stored in `ports`.
fn side_index(side: Side) -> u8 {
    Side::ALL
        .iter()
        .position(|&s| s == side)
        .expect("ALL holds every side") as u8
}

/// The body as a `paper-doll/v3` document, each tissue element carrying
/// `{"integrity": intact voxels, "max": voxels at spawn}`. Rebuilt from
/// `ports` and `elements` and validated; `None` when the body does not
/// exist or its stored rows do not form a valid paperdoll body.
pub fn export(db: &Db<Arena>, body: BodyId) -> Option<Json> {
    db.read(|r| {
        let row = r.bodies.get(&body).expect("bodies read")?;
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
        let part_id = |ix: PartIx| PARTS.get(ix as usize).map(|p| p.id.to_string());

        let ports = r.ports.range((body, 0, 0)..=(body, PartIx::MAX, u8::MAX));
        for row in ports {
            let ((_, ix, side), neighbour) = row.expect("ports read");
            let side = *Side::ALL.get(side as usize)?;
            let endpoint = Endpoint {
                vessel: part_id(neighbour)?,
                side: side.opposite(),
            };
            vessels.get_mut(&part_id(ix)?)?.ports.insert(side, endpoint);
        }

        let elements = r
            .elements
            .range((body, 0, 0)..=(body, PartIx::MAX, u16::MAX));
        for row in elements {
            let ((_, ix, _), e) = row.expect("elements read");
            let data = match voxels::tissue_named(&e.ty).filter(|_| e.kind == "tissue") {
                Some(tissue) => {
                    let key = (body, ix, tissue);
                    let intact = r.intact.get(&key).expect("intact read").unwrap_or(0);
                    let max = r.baseline.get(&key).expect("baseline read").unwrap_or(0);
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
            vessels.get_mut(&part_id(ix)?)?.contains.push(element);
        }

        let doll = Body {
            root: part_id(row.root)?,
            vessels,
        };
        paperdoll::validate(&doll)
            .is_empty()
            .then(|| paperdoll::document_to_json(&doll))
    })
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use paperdoll::Json;

    use super::*;
    use crate::anatomy::PARTS;
    use crate::schema::{self, Tissue, memory};
    use crate::tuning;
    use crate::voxels::{fill, tissue_named};

    fn total_fill() -> usize {
        PARTS.iter().map(|p| fill(p).len()).sum()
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
            .into_iter()
            .find(|(k, _)| k == "move.sv_gravity")
            .unwrap()
            .1;
        assert_eq!(gravity, 20000);
        db.close().unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn stale_data_is_reported() {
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
    fn export_is_valid_paperdoll() {
        let db = memory();
        spawn(&db, PLAYER, "player").unwrap();
        let doc = export(&db, PLAYER).expect("player exists");
        assert_eq!(export(&db, CLONE), None);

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
