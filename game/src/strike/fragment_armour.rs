//! A single target's worn layers for one grenade. Only the armour suffix
//! is reusable. Its offset changes when tissue is removed between strikes.
use super::{ArmourCell, ArmourKnobs, Bones, Placed};
use crate::schema::{ArenaRead, BodyId, ItemId, ItemMaterial, ItemVoxel, VoxelState};
use fold3::schema::{Change, Subscription};
use std::collections::HashSet;

pub(super) struct Layers {
    body: BodyId,
    bones: Bones,
    items: Vec<ItemId>,
    heavy: HashSet<ItemId>,
    knobs: ArmourKnobs,
    rows: Vec<(Placed, ArmourCell)>,
    updates: Subscription<((ItemId, u16), Change<ItemVoxel>)>,
    materials: Vec<(String, Option<ItemMaterial>)>,
}

impl Layers {
    /// Called under the same Fold3 writer as the initial range scan.
    /// An empty slot falls back to a scan, including on the first strike.
    pub(super) fn capture(
        r: &ArenaRead<'_>,
        body: BodyId,
        bones: &Bones,
        items: &[ItemId],
        heavy: &HashSet<ItemId>,
        knobs: ArmourKnobs,
        materials: &std::collections::HashMap<u8, Option<ItemMaterial>>,
        armour: &[Placed],
        cells: &[ArmourCell],
    ) -> Option<Self> {
        // held_by and item_voxels supply increasing item and cell keys.
        // Use the ordinary path if a different ordering ever reaches us.
        if cells.is_empty() || items.windows(2).any(|pair| pair[0] >= pair[1]) {
            return None;
        }
        debug_assert_eq!(armour.len(), cells.len());
        Some(Self {
            body,
            bones: *bones,
            items: items.to_vec(),
            heavy: heavy.clone(),
            knobs,
            rows: armour.iter().cloned().zip(cells.iter().cloned()).collect(),
            updates: r.item_voxels.subscribe(),
            // Material tables seldom change. Checking the handful used here
            // avoids leaving a sender per burst until their next publication.
            materials: materials
                .iter()
                .map(|(&i, value)| {
                    let name = crate::items::MATERIALS
                        .get(usize::from(i))
                        .copied()
                        .unwrap_or("");
                    (name.to_owned(), value.clone())
                })
                .collect(),
        })
    }

    // The caller re-reads ownership, piece type and tuning on every hit.
    // Fold3 publishes in key order before another writer can start. Drain
    // *all* commits, including any made by an inner explosion. On a miss
    // the caller discards this cache, even if a partial update was applied.
    pub(super) fn refresh(
        &mut self,
        r: &ArenaRead<'_>,
        body: BodyId,
        bones: &Bones,
        items: &[ItemId],
        heavy: &HashSet<ItemId>,
        knobs: ArmourKnobs,
    ) -> bool {
        if body != self.body
            || *bones != self.bones
            || items != self.items
            || heavy != &self.heavy
            || knobs != self.knobs
            || self.materials.iter().any(|(name, previous)| {
                !matches!(r.item_materials.get(name), Ok(current) if current == *previous)
            })
        {
            return false;
        }
        loop {
            let commit = match self.updates.try_recv() {
                Ok(Some(commit)) => commit,
                Ok(None) => return true,
                Err(_) => return false,
            };
            let mut changes = commit
                .changes
                .into_iter()
                .filter(|((id, _), _)| items.binary_search(id).is_ok())
                .peekable();
            if changes.peek().is_none() {
                continue;
            }
            // Compact missing cells in a single pass even for shattered
            // ceramic. A new or unrecognised key remains unconsumed and
            // forces a fresh placement, as does a change of geometry.
            let mut valid = true;
            self.rows.retain_mut(|(placed, cell)| {
                if !changes
                    .peek()
                    .is_some_and(|(key, _)| *key == (cell.item, cell.index))
                {
                    return true;
                }
                let (_, change) = changes.next().unwrap();
                let Some(old) = change.before() else {
                    valid = false;
                    return true;
                };
                let Some(new) = change.after() else {
                    return false;
                };
                if (old.part, old.x, old.y, old.z, old.material)
                    != (new.part, new.x, new.y, new.z, new.material)
                {
                    valid = false;
                    return true;
                }
                cell.mark = new.mark;
                cell.pushed = new.state == crate::items::PUSHED;
                placed.row.mark = new.mark;
                placed.row.state = if cell.pushed {
                    VoxelState::Crushed
                } else {
                    VoxelState::Intact
                };
                true
            });
            if !valid || changes.next().is_some() {
                return false;
            }
        }
    }

    pub(super) fn assemble(&self, body: &[Placed]) -> (Option<Vec<Placed>>, Vec<ArmourCell>) {
        if self.rows.is_empty() {
            return (None, Vec::new());
        }
        let mut all = Vec::with_capacity(body.len() + self.rows.len());
        all.extend_from_slice(body);
        let mut cells = Vec::with_capacity(self.rows.len());
        for (p, cell) in &self.rows {
            all.push(p.clone());
            cells.push(cell.clone());
        }
        (Some(all), cells)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::CLONE;
    use crate::pose::Pose;
    use crate::strike::{Anchor, Origin, STILL, place_armour};
    use crate::{anatomy, armour, arms, bodies, items, pose, rig, schema};

    #[test]
    fn worn_layers_match_a_full_scan_after_each_commit() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        let dress = |suit| {
            db.write(|tx| armour::set_suit(tx, CLONE, armour::whole(suit)))
                .unwrap();
        };
        dress(armour::POWER);
        let mut cache = None;
        let compare = |slot: &mut Option<Layers>, pose: Pose| {
            db.write(|tx| {
                let r = tx.read();
                let tissue = pose::place(&r, CLONE, &pose)?;
                let origin = Origin {
                    frozen: pose.ints(),
                    at: STILL,
                    anchor: Anchor::Part(anatomy::TORSO),
                };
                let target = [(CLONE, tissue, rig::matrices(&pose), origin)];
                let (want, expected) = place_armour(&r, &target, None)?;
                let (got, actual) = place_armour(&r, &target, Some(slot))?;
                assert_eq!(actual.is_some(), expected.is_some());
                assert_eq!(got, want);
                if let Some(expected) = expected {
                    let actual = actual.unwrap();
                    assert_eq!(actual.start, expected.start);
                    assert_eq!(actual.knobs, expected.knobs);
                    assert_eq!(actual.cells, expected.cells);
                }
                Ok(())
            })
            .unwrap();
        };
        let pose = Pose::rest([14, 500, 19], 581);
        compare(&mut cache, pose);
        let id = |i: usize| {
            let c = &cache.as_ref().unwrap().rows[i].1;
            (c.item, c.index)
        };
        let (a, b, c) = (id(0), id(70), id(137));
        let saved = db.read(|r| r.item_voxels.get(&a).unwrap().unwrap());
        // Multiple commits, including lost tissue, before the next hit.
        db.write(|tx| {
            let first = tx
                .read()
                .voxels
                .iter()
                .map(Result::unwrap)
                .find(|(k, _)| k.body == CLONE)
                .unwrap()
                .0;
            tx.voxels.remove(&first)?;
            tx.item_voxels.remove(&a)?;
            let mut v = tx.item_voxels.get(&b)?.unwrap();
            v.state = items::PUSHED;
            v.mark = 2;
            tx.item_voxels.upsert(b, v)
        })
        .unwrap();
        db.write(|tx| tx.item_voxels.remove(&c)).unwrap();
        let rejected = db.write(|tx| {
            tx.item_voxels.remove(&b)?;
            Err::<(), _>(fold3::Error::reject(std::io::Error::other(
                "discard this fragment",
            )))
        });
        assert!(rejected.is_err());
        compare(&mut cache, pose);
        // A reinserted voxel, geometry edit, changed material table, a new
        // pose and changed suit must each invalidate the previous projection.
        db.write(|tx| tx.item_voxels.upsert(a, saved.clone()))
            .unwrap();
        compare(&mut cache, pose);
        db.write(|tx| {
            let mut v = saved.clone();
            v.y += 1;
            tx.item_voxels.upsert(a, v)
        })
        .unwrap();
        compare(&mut cache, pose);
        db.write(|tx| {
            let key = items::MATERIALS[saved.material as usize].to_owned();
            let mut mat = tx.item_materials.get(&key)?.unwrap();
            mat.point_pm += 1;
            tx.item_materials.upsert(key, mat)
        })
        .unwrap();
        compare(&mut cache, pose);
        let rotated = Pose::rest([14, 500, 19], 1130);
        compare(&mut cache, rotated);
        dress(armour::HEAVY_PLATE);
        compare(&mut cache, rotated);
        db.write(|tx| tx.tuning.upsert("armour.heavy_pm".to_owned(), 1729))
            .unwrap();
        compare(&mut cache, rotated);
        dress(armour::NONE);
        compare(&mut cache, rotated);
        assert!(cache.is_none());
    }
}
