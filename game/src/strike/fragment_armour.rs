//! A single target's worn layers for a grenade chain. Only the armour suffix
//! is reusable. Its offset changes when tissue is removed between strikes.
use super::{ArmourCell, ArmourKnobs, Bones, Placed, Worn};
use crate::schema::{ArenaRead, BodyId, ItemId, ItemMaterial, ItemVoxel, VoxelState};
use fold3::schema::{Change, Subscription};
use std::collections::HashSet;

pub(super) struct Layers {
    body: BodyId,
    bones: Bones,
    items: Vec<ItemId>,
    heavy: HashSet<ItemId>,
    knobs: ArmourKnobs,
    // Reclaim the two exact vectors read by the previous strike. The first
    // contains the body and the armour suffix, the second only armour.
    assembly: Option<(Vec<Placed>, Vec<ArmourCell>)>,
    updates: Option<Subscription<((ItemId, u16), Change<ItemVoxel>)>>,
    materials: Vec<(String, Option<ItemMaterial>)>,
}

impl Layers {
    /// Called under the same Fold3 writer as the initial range scan.
    /// An empty slot falls back to a scan, including on the first strike.
    pub(super) fn capture(
        body: BodyId,
        bones: &Bones,
        items: &[ItemId],
        heavy: &HashSet<ItemId>,
        knobs: ArmourKnobs,
        materials: &[Option<super::ArmourMaterial>],
    ) -> Option<Self> {
        // held_by and item_voxels supply increasing item and cell keys.
        // Use the ordinary path if a different ordering ever reaches us.
        if items.windows(2).any(|pair| pair[0] >= pair[1]) {
            return None;
        }
        Some(Self {
            body,
            bones: *bones,
            items: items.to_vec(),
            heavy: heavy.clone(),
            knobs,
            assembly: None,
            updates: None,
            // Material tables seldom change. Checking the handful used here
            // avoids leaving a sender per burst until their next publication.
            materials: materials
                .iter()
                .enumerate()
                .filter_map(|(i, material)| {
                    let entry = material.as_ref()?;
                    let name = crate::items::MATERIALS.get(i).copied().unwrap_or("");
                    Some((name.to_owned(), entry.value.clone()))
                })
                .collect(),
        })
    }

    // A rejected strike can return without recycling. In that case refresh
    // misses and the next strike starts with an authoritative range scan.
    pub(super) fn recycle(&mut self, r: &ArenaRead<'_>, mut armoured: Vec<Option<Vec<Placed>>>, worn: Option<Worn>) {
        if armoured.len() == 1
            && let Some(mut w) = worn
            && let Some(Some(all)) = armoured.pop()
            && let Some(cells) = w.cells.pop()
        {
            debug_assert_eq!(all.len(), w.start[0] + cells.len());
            // Still under the writer, before this strike commits. Waiting
            // until now avoids a subscription for shots that didn't detonate.
            self.updates.get_or_insert_with(|| r.item_voxels.subscribe());
            self.assembly = Some((all, cells));
        }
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
        tissue: &[Placed],
    ) -> Option<(Vec<Placed>, Vec<ArmourCell>)> {
        if body != self.body
            || items != self.items
            || heavy != &self.heavy
            || knobs != self.knobs
            || self.materials.iter().any(|(name, previous)| {
                !matches!(r.item_materials.get(name), Ok(current) if current == *previous)
            })
        {
            return None;
        }
        let (mut all, mut cells) = self.assembly.take()?;
        let start = all.len() - cells.len();
        while let Some(commit) = self.updates.as_ref()?.try_recv().ok()? {
            // Most fragments mark or remove just a couple of cells. Update
            // in place by item and voxel index, compacting only on removal.
            let mut removed = Vec::new();
            for (key, change) in commit.changes {
                if items.binary_search(&key.0).is_err() {
                    continue;
                }
                let i = cells
                    .binary_search_by_key(&key, |c| (c.item, c.index))
                    .ok()?;
                let old = change.before()?;
                let Some(new) = change.after() else {
                    removed.push(i);
                    continue;
                };
                if (old.part, old.x, old.y, old.z, old.material)
                    != (new.part, new.x, new.y, new.z, new.material)
                {
                    return None;
                }
                let cell = &mut cells[i];
                cell.mark = new.mark;
                cell.pushed = new.state == crate::items::PUSHED;
                let placed = &mut all[start + i];
                placed.row.mark = new.mark;
                placed.row.state = if cell.pushed {
                    VoxelState::Crushed
                } else {
                    VoxelState::Intact
                };
            }
            // Both vectors must lose exactly the same suffix entries.
            compact(&mut cells, 0, &removed);
            compact(&mut all, start, &removed);
        }
        // Pressure uses a resting pose, while fragments can use the most
        // recent moving pose. Material and cell addresses are pose-independent.
        if *bones != self.bones {
            crate::pose::reposition(&mut all[start..], bones);
            self.bones = *bones;
        }
        // The body can shrink (severing), grow (respawn) or change state
        // without changing length. Always use the current tissue projection.
        if start == tissue.len() {
            all[..start].clone_from_slice(tissue);
        } else {
            all.splice(..start, tissue.iter().cloned());
        }
        Some((all, cells))
    }
}

/// Fold3 publishes a commit in increasing key order. Handle an isolated
/// hole with one memmove and a shattered plate in a single linear pass.
fn compact<T>(rows: &mut Vec<T>, start: usize, removed: &[usize]) {
    match removed {
        [] => {}
        &[i] => {
            rows.remove(start + i);
        }
        indices => {
            let mut i = 0;
            let mut next = indices.iter().map(|k| start + k).peekable();
            rows.retain(|_| {
                let keep = next.next_if_eq(&i).is_none();
                i += 1;
                keep
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::CLONE;
    use crate::pose::Pose;
    use crate::strike::{Anchor, Origin, STILL, place_armour, target_items};
    use crate::{anatomy, armour, arms, bodies, items, pose, rig, schema};

    #[test]
    fn first_fragment_sees_damage_from_the_shot_that_started_the_chain() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        arms::seed(&db).unwrap();
        db.write(|tx| armour::set_suit(tx, CLONE, armour::whole(armour::POWER)))
            .unwrap();
        let pose = Pose::rest([0; 3], 0);
        let bones = rig::matrices(&pose);
        let mut slot = None;
        let mut placement = pose::FragmentPlacement::new(&db);
        let origin = || Origin {
            frozen: pose.ints(),
            at: STILL,
            anchor: Anchor::Part(anatomy::TORSO),
        };
        db.write(|tx| {
            let r = tx.read();
            let target = [(CLONE, pose::place(&r, CLONE, &pose)?, bones, origin())];
            let inventory = target_items(&r, &target)?;
            let (all, worn) = place_armour(&r, &target, &inventory, Some(&mut slot))?;
            let layer = slot.as_mut().unwrap();
            assert!(layer.updates.is_none());
            let [(_, tissue, ..)] = target;
            let hit = &worn.as_ref().unwrap().cells[0][0];
            tx.item_voxels.remove(&(hit.item, hit.index))?;
            tx.voxels.remove(&tissue[0].key)?;
            // Only now is it known that the belt was struck.
            placement.capture(&tx.read(), CLONE, &pose);
            placement.recycle(CLONE, &pose, tissue);
            layer.recycle(&tx.read(), all, worn);
            Ok(())
        }).unwrap();
        db.write(|tx| {
            let r = tx.read();
            let tissue = placement.place(&db, tx, CLONE, &pose, &bones)?;
            assert_eq!(tissue, pose::place(&r, CLONE, &pose)?);
            let target = [(CLONE, tissue, bones, origin())];
            let inventory = target_items(&r, &target)?;
            let (expected, worn) = place_armour(&r, &target, &inventory, None)?;
            let previous = slot.as_ref().unwrap().assembly.as_ref().unwrap().1.as_ptr();
            let (all, actual) = place_armour(&r, &target, &inventory, Some(&mut slot))?;
            assert_eq!(all, expected);
            let cells = actual.unwrap().cells;
            assert_eq!(cells, worn.unwrap().cells);
            assert_eq!(cells[0].as_ptr(), previous);
            Ok(())
        }).unwrap();
    }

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
                let inventories = target_items(&r, &target)?;
                let (want, expected) = place_armour(&r, &target, &inventories, None)?;
                let (got, actual) = place_armour(&r, &target, &inventories, Some(slot))?;
                assert_eq!(actual.is_some(), expected.is_some());
                assert_eq!(got, want);
                if let Some(expected) = expected {
                    let actual = actual.as_ref().unwrap();
                    assert_eq!(actual.start, expected.start);
                    assert_eq!(actual.knobs, expected.knobs);
                    assert_eq!(actual.cells, expected.cells);
                }
                if let Some(layers) = slot {
                    layers.recycle(&r, got, actual);
                }
                Ok(())
            })
            .unwrap();
        };
        let pose = Pose::rest([14, 500, 19], 581);
        compare(&mut cache, pose);
        // Simulate an early return after placement. The cache misses
        // once, then both buffers should be reused on the following hit.
        cache.as_mut().unwrap().assembly = None;
        compare(&mut cache, pose);
        fn buffers(slot: &Option<Layers>) -> (*const Placed, *const ArmourCell) {
            let (all, cells) = slot.as_ref().unwrap().assembly.as_ref().unwrap();
            (all.as_ptr(), cells.as_ptr())
        }
        let previous = buffers(&cache);
        compare(&mut cache, pose);
        assert_eq!(buffers(&cache), previous);
        let id = |i: usize| {
            let c = &cache.as_ref().unwrap().assembly.as_ref().unwrap().1[i];
            (c.item, c.index)
        };
        let (a, b, c, d) = (id(0), id(70), id(137), id(152));
        let saved = db.read(|r| r.item_voxels.get(&a).unwrap().unwrap());
        // Multiple commits, including lost tissue, before the next hit.
        let (first, tissue) = db
            .write(|tx| {
                let (first, tissue) = tx
                    .read()
                    .voxels
                    .iter()
                    .map(Result::unwrap)
                    .find(|(k, _)| k.body == CLONE)
                    .unwrap();
                tx.voxels.remove(&first)?;
                tx.item_voxels.remove(&a)?;
                tx.item_voxels.remove(&d)?;
                let mut v = tx.item_voxels.get(&b)?.unwrap();
                v.state = items::PUSHED;
                v.mark = 2;
                tx.item_voxels.upsert(b, v)?;
                Ok((first, tissue))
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
        // A growing body must also move the armour suffix.
        db.write(|tx| tx.voxels.upsert(first.clone(), tissue.clone()))
            .unwrap();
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
        // Unknown material IDs share the empty key. A missing row skips the
        // cell, but adding that row must still invalidate the cached layers.
        let mut unknown = saved.clone();
        unknown.material = u8::MAX;
        db.write(|tx| tx.item_voxels.upsert(a, unknown.clone()))
            .unwrap();
        compare(&mut cache, pose);
        let present = |slot: &Option<Layers>| {
            let (_, cells) = slot.as_ref().unwrap().assembly.as_ref().unwrap();
            cells.iter().any(|c| (c.item, c.index) == a)
        };
        assert!(!present(&cache));
        db.write(|tx| {
            let key = items::MATERIALS[saved.material as usize].to_owned();
            let mat = tx.item_materials.get(&key)?.unwrap();
            tx.item_materials.upsert(String::new(), mat)
        })
        .unwrap();
        compare(&mut cache, pose);
        assert!(present(&cache));
        let mut rotated = Pose::rest([-23, 452, 117], 1130);
        rotated.angles_cdeg[0] = 2100;
        let previous = buffers(&cache);
        for next in [rotated, pose, rotated] {
            compare(&mut cache, next);
            assert_eq!(buffers(&cache), previous);
        }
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
