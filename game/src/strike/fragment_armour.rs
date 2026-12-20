//! A single target's worn layers for a grenade chain. Only the armour suffix
//! is reusable. Its offset changes when tissue is removed between strikes.
use super::fragment_rules::Armour;
use super::{ArmourCell, ArmourKnobs, Bones, Placed, Worn};
use crate::schema::{ArenaRead, BodyId, ItemId, ItemMaterial, ItemVoxel, VoxelState};
use fold3::schema::{Change, Subscription};
use std::collections::HashSet;

pub(super) struct Layers {
    // Like the tissue projection, positions can disappear but cannot
    // move or gain neighbours without a fresh capture.
    pub(super) source: std::sync::Arc<()>,
    body: BodyId,
    bones: Bones,
    items: Vec<ItemId>,
    heavy: HashSet<ItemId>,
    knobs: ArmourKnobs,
    materials_since: u64,
    // Reclaim the two exact vectors read by the previous strike. The first
    // contains the body and the armour suffix, the second only armour.
    assembly: Option<(Vec<Placed>, Vec<ArmourCell>)>,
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
        rules: &Armour,
        materials: &[Option<super::ArmourMaterial>],
    ) -> Option<Self> {
        // held_by and item_voxels supply increasing item and cell keys.
        // Use the ordinary path if a different ordering ever reaches us.
        if items.windows(2).any(|pair| pair[0] >= pair[1]) {
            return None;
        }
        Some(Self {
            source: std::sync::Arc::new(()),
            body,
            bones: *bones,
            items: items.to_vec(),
            heavy: heavy.clone(),
            knobs: rules.knobs,
            materials_since: rules.since,
            assembly: None,
            updates: r.item_voxels.subscribe(),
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
    pub(super) fn recycle(&mut self, mut armoured: Vec<Option<Vec<Placed>>>, worn: Option<Worn>) {
        if armoured.len() == 1
            && let Some(mut w) = worn
            && let Some(Some(all)) = armoured.pop()
            && let Some(cells) = w.cells.pop()
        {
            debug_assert_eq!(all.len(), w.start[0] + cells.len());
            self.assembly = Some((all, cells));
        }
    }

    // Revalidate materials after any gap in committed strikes. No strike
    // changes item_materials, even when intervening strikes hit other bodies.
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
        rules: &Armour,
        tissue: &[Placed],
    ) -> Option<(Vec<Placed>, Vec<ArmourCell>)> {
        if body != self.body
            || items != self.items
            || heavy != &self.heavy
            || rules.knobs != self.knobs
            || (self.materials_since != rules.since && self.materials.iter().any(|(name, previous)| {
                !matches!(r.item_materials.get(name), Ok(current) if current == *previous)
            }))
        {
            return None;
        }
        self.materials_since = rules.since;
        let (mut all, mut cells) = self.assembly.take()?;
        let start = all.len() - cells.len();
        while let Some(commit) = self.updates.try_recv().ok()? {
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
        let mut rules = None;
        let mut compare = |slot: &mut Option<Layers>, pose: Pose| {
            db.write(|tx| {
                // Spend the epoch like an actual committed strike without
                // changing a declared knob or the fighter's equipment.
                let epoch = tx.epoch();
                tx.tuning.upsert("body.test".into(), epoch as i64)?;
                let armour =
                    &crate::strike::fragment_rules::Rules::for_strike(&mut rules, tx)?.armour;
                let r = tx.read();
                assert_eq!(armour.knobs, ArmourKnobs::read(&r)?);
                let tissue = pose::place(&r, CLONE, &pose)?;
                let origin = Origin {
                    frozen: pose.ints(),
                    at: STILL,
                    anchor: Anchor::Part(anatomy::TORSO),
                };
                let target = [(CLONE, tissue, rig::matrices(&pose), origin)];
                let inventories = target_items(&r, &target)?;
                let (want, expected) = place_armour(&r, &target, &inventories, armour, None)?;
                let (got, actual) = place_armour(&r, &target, &inventories, armour, Some(slot))?;
                assert_eq!(actual.is_some(), expected.is_some());
                assert_eq!(got, want);
                if let Some(expected) = expected {
                    let actual = actual.as_ref().unwrap();
                    assert_eq!(actual.start, expected.start);
                    assert_eq!(actual.knobs, expected.knobs);
                    assert_eq!(actual.cells, expected.cells);
                }
                if let Some(layers) = slot {
                    assert_eq!(layers.materials_since, armour.since);
                    layers.recycle(got, actual);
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
        let missing_since = cache.as_ref().unwrap().materials_since;
        compare(&mut cache, pose);
        assert!(!present(&cache));
        assert_eq!(cache.as_ref().unwrap().materials_since, missing_since);
        db.write(|tx| {
            let key = items::MATERIALS[saved.material as usize].to_owned();
            let mat = tx.item_materials.get(&key)?.unwrap();
            tx.item_materials.upsert(String::new(), mat)
        })
        .unwrap();
        compare(&mut cache, pose);
        assert!(present(&cache));
        assert_ne!(cache.as_ref().unwrap().materials_since, missing_since);
        db.write(|tx| tx.item_materials.remove(&String::new()))
            .unwrap();
        compare(&mut cache, pose);
        assert!(!present(&cache));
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
