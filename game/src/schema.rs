//! The fold3 database for the arena: voxel bodies, the part graph, and
//! live-editable tuning values. fold3 stores no floats, so everything is
//! an integer (tuning values are thousandths).

use std::fmt;

use fold3::schema::{Cell, Codec, Db, Declare, Events, MapView, Retain, Schema, Table};

pub type BodyId = u32; // 1 = player, 2 = clone
pub type PartIx = u8; // index into anatomy::PARTS

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Tissue {
    Skin,
    Fat,
    Muscle,
    Bone,
    Nerve,
    Brain,
    Heart,
    Lung,
    Gut,
    Armor,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum VoxelState {
    Intact,
    Crushed,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct VoxelKey {
    pub body: BodyId,
    pub part: PartIx,
    pub x: i16,
    pub y: i16,
    pub z: i16,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct VoxelRow {
    pub tissue: Tissue,
    pub state: VoxelState,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct BodyRow {
    pub name: String,
    pub root: PartIx,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct ElementRow {
    pub kind: String,
    pub ty: String,
    pub id: String,
}

/// How a tissue yields, in the viewer demo's units (`absorb_pm` is per mille).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Material {
    pub shear_y: i32,
    pub shear_f: i32,
    pub impact_y: i32,
    pub impact_f: i32,
    pub absorb_pm: i32,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub enum Contact {
    Edged,
    Blunt,
    Piercing,
}

/// A weapon's geometry, in millimetres.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Weapon {
    pub contact: Contact,
    pub grip_mm: i32,
    pub blade_mm: i32,
    pub half_thickness_mm: i32,
    pub contact_area: i32,
}

/// One way to swing a weapon; times in milliseconds.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Attack {
    pub base_momentum: i32,
    pub windup_ms: i32,
    pub active_ms: i32,
    pub recover_ms: i32,
}

/// One resolved strike. `stopped_pm` is -1 when the blade was not stopped,
/// else the fraction of the path at which it stopped, per mille.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Strike {
    pub attacker: BodyId,
    pub target: BodyId,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub speed_mm_s: i32,
    pub momentum: i32,
    pub removed: u32,
    pub crushed: u32,
    pub stopped_pm: i32,
    pub at_ms: u64,
}

#[derive(Schema)]
pub struct Arena {
    pub bodies: Table<BodyId, BodyRow>,
    /// (body, part, side 0..4 in `Side::ALL` order) -> neighbour; both
    /// directions are stored.
    pub ports: Table<(BodyId, PartIx, u8), PartIx>,
    /// (body, part, position in `contains`).
    pub elements: Table<(BodyId, PartIx, u16), ElementRow>,
    pub voxels: Table<VoxelKey, VoxelRow>,
    /// Voxel count at spawn.
    pub baseline: Table<(BodyId, PartIx, Tissue), u32>,
    /// Thousandths.
    pub tuning: Table<String, i64>,
    /// The stored-format marker; see `FORMAT_VERSION`.
    pub format: Cell<u64>,
    pub materials: Table<Tissue, Material>,
    pub weapons: Table<String, Weapon>,
    /// (weapon, attack).
    pub attacks: Table<(String, String), Attack>,
    /// The last 256 strikes.
    pub strikes: Events<Strike>,
    /// Does this part's nerve still reach the brain.
    pub signal: Table<(BodyId, PartIx), bool>,
    /// Count of voxels with state `Intact`, by (body, part, tissue).
    #[view]
    pub intact: MapView<(BodyId, PartIx, Tissue), i64>,
}

impl Declare for Arena {
    fn declare(b: &mut ArenaBuilder) {
        b.strikes.retain(Retain::Count(256));
        b.intact.define(
            &b.voxels
                .filter(|_, v| v.state == VoxelState::Intact)
                .key_by_with(|k, v| (k.body, k.part, v.tissue))
                .count(),
        );
    }
}

/// Version of the derived views; fold3 rebuilds them when it changes.
pub const SCHEMA_VERSION: u64 = 1;

/// The stored format. Bump whenever any stored row type or key changes:
/// fold3 does not detect that, and old rows would be misread.
pub const FORMAT_VERSION: u64 = 6;

/// The store was written by a different format than this code reads.
#[derive(Debug)]
pub struct FormatMismatch {
    pub stored: Option<u64>,
}

impl fmt::Display for FormatMismatch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.stored {
            Some(v) => write!(
                f,
                "stored format is {v}, this server reads {FORMAT_VERSION}"
            ),
            None => write!(
                f,
                "stored data has no format marker, this server reads {FORMAT_VERSION}"
            ),
        }
    }
}

impl std::error::Error for FormatMismatch {}

/// Stamp an empty database with `FORMAT_VERSION`; refuse one stamped
/// otherwise, or holding data but no stamp.
fn check_format(db: &Db<Arena>) -> fold3::Result<()> {
    db.write(|tx| {
        let stored = tx.read().format.get()?;
        match stored {
            Some(FORMAT_VERSION) => Ok(()),
            None if tx.read().bodies.is_empty()? && tx.read().tuning.is_empty()? => {
                tx.format.set(FORMAT_VERSION)
            }
            stored => Err(fold3::Error::reject(FormatMismatch { stored })),
        }
    })
}

pub fn open(dir: &str) -> fold3::Result<Db<Arena>> {
    let db = Arena::open(dir).version(SCHEMA_VERSION).build()?;
    check_format(&db)?;
    Ok(db)
}

pub fn memory() -> Db<Arena> {
    let db = Arena::memory()
        .version(SCHEMA_VERSION)
        .build()
        .expect("in-memory arena schema builds");
    check_format(&db).expect("a fresh in-memory arena takes the format marker");
    db
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("duel-schema-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    fn stored_format(db: &Db<Arena>) -> Option<u64> {
        db.read(|r| r.format.get().unwrap())
    }

    #[test]
    fn fresh_database_gets_the_format() {
        let dir = temp_dir("fresh");
        let db = open(dir.to_str().unwrap()).unwrap();
        assert_eq!(stored_format(&db), Some(FORMAT_VERSION));
        db.close().unwrap();
        // and it reopens
        let db = open(dir.to_str().unwrap()).unwrap();
        assert_eq!(stored_format(&db), Some(FORMAT_VERSION));
        db.close().unwrap();
        assert_eq!(stored_format(&memory()), Some(FORMAT_VERSION));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn format_mismatch_is_refused() {
        let dir = temp_dir("mismatch");
        let path = dir.to_str().unwrap();
        let db = open(path).unwrap();
        crate::bodies::ensure_spawned(&db).unwrap();
        db.write(|tx| tx.format.set(FORMAT_VERSION + 1)).unwrap();
        db.close().unwrap();

        let err = open(path).err().expect("a different format is refused");
        let text = err.to_string();
        assert!(text.contains(&(FORMAT_VERSION + 1).to_string()), "{text}");
        assert!(text.contains(&FORMAT_VERSION.to_string()), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unmarked_nonempty_database_is_refused() {
        let dir = temp_dir("unmarked");
        let path = dir.to_str().unwrap();
        let db = open(path).unwrap();
        crate::bodies::ensure_spawned(&db).unwrap();
        db.write(|tx| tx.format.clear()).unwrap();
        db.close().unwrap();

        let err = open(path).err().expect("data without a marker is refused");
        assert!(err.to_string().contains("no format marker"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn voxel(x: i16, state: VoxelState) -> (VoxelKey, VoxelRow) {
        (
            VoxelKey {
                body: 1,
                part: 0,
                x,
                y: 0,
                z: 0,
            },
            VoxelRow {
                tissue: Tissue::Bone,
                state,
            },
        )
    }

    #[test]
    fn intact_counts_follow_voxels() {
        let db = memory();
        db.write(|tx| {
            tx.voxels.extend([
                voxel(0, VoxelState::Intact),
                voxel(1, VoxelState::Intact),
                voxel(2, VoxelState::Intact),
                voxel(3, VoxelState::Crushed),
            ])
        })
        .unwrap();
        let key = (1, 0, Tissue::Bone);
        db.read(|r| assert_eq!(r.intact.get(&key).unwrap(), Some(3)));
        db.write(|tx| tx.voxels.remove(&voxel(0, VoxelState::Intact).0))
            .unwrap();
        db.read(|r| assert_eq!(r.intact.get(&key).unwrap(), Some(2)));
    }
}
