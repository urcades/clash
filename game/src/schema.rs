//! The fold3 database for the arena: voxel bodies, the part graph, and
//! live-editable tuning values. fold3 stores no floats, so everything is
//! an integer (tuning values are thousandths).

use fold3::schema::{Codec, Db, Declare, MapView, Schema, Table};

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
    /// Count of voxels with state `Intact`, by (body, part, tissue).
    #[view]
    pub intact: MapView<(BodyId, PartIx, Tissue), i64>,
}

impl Declare for Arena {
    fn declare(b: &mut ArenaBuilder) {
        b.intact.define(
            &b.voxels
                .filter(|_, v| v.state == VoxelState::Intact)
                .key_by_with(|k, v| (k.body, k.part, v.tissue))
                .count(),
        );
    }
}

pub const SCHEMA_VERSION: u64 = 1;

pub fn open(dir: &str) -> fold3::Result<Db<Arena>> {
    Arena::open(dir).version(SCHEMA_VERSION).build()
}

pub fn memory() -> Db<Arena> {
    Arena::memory()
        .version(SCHEMA_VERSION)
        .build()
        .expect("in-memory arena schema builds")
}

#[cfg(test)]
mod tests {
    use super::*;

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
