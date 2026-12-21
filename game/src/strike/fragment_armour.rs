//! A single target's worn layers for a grenade chain. Only the armour suffix
//! is reusable. Its offset changes when tissue is removed between strikes.
use super::{ArmourCell, ArmourKnobs, Bones, Placed, TargetItems, Worn, summarize_items};
use crate::fxhash::FxMap;
use crate::schema::{
    ArenaRead, BodyId, Holder, ItemId, ItemMaterial, ItemRow, ItemVoxel, VoxelState, holder_of,
};
use fold3::schema::{Change, Subscription};
use std::collections::HashSet;

/// One subscription across every target in a chain. The held_by view is
/// derived solely from (item ID, holder_of(row.at)). Keep its item-ID order
/// so equal belt slots and overlapping plates still resolve in the same order.
pub(super) struct Inventory {
    updates: Subscription<(ItemId, Change<ItemRow>)>,
    held: FxMap<BodyId, Vec<(ItemId, ItemRow)>>,
    summaries: FxMap<BodyId, TargetItems>,
}

impl Inventory {
    /// Called under the writer, before picking armour or testing a belt hit.
    /// Only committed item changes can reach this subscription. A nested
    /// detonation can remove gear or move it between two cached fighters.
    pub(super) fn get<'a>(
        slot: &'a mut Option<Self>,
        r: &ArenaRead<'_>,
        body: BodyId,
    ) -> fold3::Result<&'a FxMap<BodyId, TargetItems>> {
        if slot.as_mut().and_then(Self::refresh).is_none() {
            *slot = Some(Self {
                updates: r.items.subscribe(),
                held: FxMap::default(),
                summaries: FxMap::default(),
            });
        }
        let cache = slot.as_mut().expect("subscribed under writer");
        if let std::collections::hash_map::Entry::Vacant(entry) = cache.summaries.entry(body) {
            let held = match cache.held.entry(body) {
                std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert(crate::items::held(r, Holder::Body(body))?)
                }
            };
            entry.insert(summarize_items(body, held));
        }
        Ok(&cache.summaries)
    }

    // Rebuild from the database on a closed subscription or inconsistent
    // key. Otherwise, even a newly lodged projectile costs no range scan.
    fn refresh(&mut self) -> Option<()> {
        while let Some(commit) = self.updates.try_recv().ok()? {
            for (id, change) in commit.changes {
                if let Some(old) = change.before()
                    && let Holder::Body(body) = holder_of(&old.at)
                    && let Some(rows) = self.held.get_mut(&body)
                {
                    let i = rows.binary_search_by_key(&id, |r| r.0).ok()?;
                    if rows[i].1 != *old {
                        return None;
                    }
                    rows.remove(i);
                    self.summaries.remove(&body);
                }
                if let Change::Insert(new) | Change::Replace(_, new) = change
                    && let Holder::Body(body) = holder_of(&new.at)
                    && let Some(rows) = self.held.get_mut(&body)
                {
                    let i = rows.binary_search_by_key(&id, |r| r.0).err()?;
                    rows.insert(i, (id, new));
                    self.summaries.remove(&body);
                }
            }
        }
        Some(())
    }
}

pub(super) struct Layers {
    // A new item, insertion or change of cell address requires a new
    // capture. This identity can survive marks, pose changes and holes.
    pub(super) source: std::sync::Arc<()>,
    body: BodyId,
    bones: Bones,
    items: Vec<ItemId>,
    heavy: HashSet<ItemId>,
    knobs: ArmourKnobs,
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
        knobs: ArmourKnobs,
        materials: &[Option<super::ArmourMaterial>],
    ) -> Option<Self> {
        // held_by and item_voxels supply increasing item and cell keys.
        // Use the ordinary path if a different ordering ever reaches us.
        if items.windows(2).any(|pair| pair[0] >= pair[1]) {
            return None;
        }
        Some(Self {
            source: Default::default(),
            body,
            bones: *bones,
            items: items.to_vec(),
            heavy: heavy.clone(),
            knobs,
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

/// Fold3 publishes in increasing key order. Visit only the damaged span,
/// leaving the tissue prefix and all earlier pieces alone. The iterator
/// closes the last hole by moving the untouched tail in one operation.
fn compact<T>(rows: &mut Vec<T>, start: usize, removed: &[usize]) {
    let Some(&first) = removed.first() else {
        return;
    };
    let last = removed[removed.len() - 1];
    let span = start + first..=start + last;
    if last - first + 1 == removed.len() {
        rows.drain(span);
    } else {
        let mut index = first;
        let mut next = removed.iter().copied().peekable();
        rows.extract_if(span, |_| {
            let remove = next.next_if_eq(&index).is_some();
            index += 1;
            remove
        })
        .for_each(drop);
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
    fn compact_preserves_prefix_and_cell_order_for_every_damage_pattern() {
        for prefix in [0usize, 9] {
            for mask in 0..256 {
                let removed: Vec<_> = (0..8).filter(|i| mask & (1 << i) != 0).collect();
                let mut rows: Vec<_> = (0..prefix + 8).collect();
                let expected: Vec<_> = rows
                    .iter()
                    .copied()
                    .filter(|&i| i < prefix || !removed.contains(&(i - prefix)))
                    .collect();
                compact(&mut rows, prefix, &removed);
                assert_eq!(rows, expected);
            }
        }
    }

    #[test]
    fn fragment_gear_follows_committed_transfers_and_ignores_aborts() {
        use crate::bodies::PLAYER;
        use crate::grenade;
        use crate::schema::Place;

        let db = schema::memory();
        let mut slot = None;
        let item = |kind: &str, at| ItemRow {
            weapon: kind.to_owned(),
            home: -1,
            at,
        };
        let plate = |body| Place::Armour { body, piece: 1 };
        let belt = |body, slot| Place::Belt { body, slot };
        let heavy = armour::SUITS[armour::HEAVY_PLATE as usize];
        let check = |slot: &mut Option<Inventory>, body| {
            db.write(|tx| {
                let r = tx.read();
                let rows = items::held(&r, Holder::Body(body))?;
                let expected = summarize_items(body, &rows);
                let got = &Inventory::get(slot, &r, body)?[&body];
                assert_eq!(got.armour, expected.armour);
                assert_eq!(got.heavy, expected.heavy);
                assert_eq!(got.stowed, expected.stowed);
                assert_eq!(got.rolls, expected.rolls);
                assert_eq!(got.lodged, expected.lodged);
                let contacts = grenade::SLOT_MM.map(|mm| {
                    let cell =
                        mm.map(|x| (x as f64 / f64::from(crate::voxels::VOXEL_MM)).round() as i16);
                    (anatomy::HIPS, cell, mm.map(|x| x as f32))
                });
                assert_eq!(
                    grenade::hit_on_belt(&r, &got.grenades, &contacts)?,
                    grenade::hit_on_body(&r, body, &contacts)?
                );
                assert_eq!(slot.as_ref().unwrap().held[&body], rows);
                Ok(())
            })
            .unwrap();
        };
        db.write(|tx| {
            tx.items.upsert(4, item(heavy, plate(PLAYER)))?;
            tx.items
                .upsert(2, item(grenade::FRAG, belt(CLONE, grenade::FIRST)))?;
            tx.items
                .upsert(8, item("sword", Place::Stowed { body: CLONE }))
        })
        .unwrap();
        check(&mut slot, PLAYER);
        check(&mut slot, CLONE);
        // An intervening burst transfers equipment. A subsequent hit
        // changes one item in place before the outer shooter resumes.
        db.write(|tx| {
            tx.items.upsert(4, item(heavy, plate(CLONE)))?;
            tx.items
                .upsert(2, item(grenade::FRAG, belt(PLAYER, grenade::FIRST)))?;
            tx.items
                .upsert(7, item(grenade::FRAG, belt(PLAYER, grenade::FIRST)))?;
            tx.items
                .upsert(3, item(crate::bandage::ROLL, belt(CLONE, 0)))?;
            tx.items.remove(&8)
        })
        .unwrap();
        db.write(|tx| {
            tx.items.upsert(4, item("mail", plate(CLONE)))?;
            tx.items.upsert(
                1,
                item(
                    "arrow",
                    Place::Lodged {
                        body: PLAYER,
                        part: anatomy::HIPS,
                        cell: [1, 0, 0],
                        dir: [0, 0, 1000],
                    },
                ),
            )
        })
        .unwrap();
        check(&mut slot, CLONE);
        check(&mut slot, PLAYER);
        let aborted = db.write(|tx| {
            tx.items.remove(&1)?;
            tx.items.remove(&7)?;
            Err::<(), _>(fold3::Error::reject(std::io::Error::other("rollback")))
        });
        assert!(aborted.is_err());
        check(&mut slot, PLAYER);
        // A change whose old row cannot be matched forces a fresh read.
        slot.as_mut()
            .unwrap()
            .held
            .get_mut(&PLAYER)
            .unwrap()
            .clear();
        db.write(|tx| tx.items.remove(&7)).unwrap();
        check(&mut slot, PLAYER);
        check(&mut slot, CLONE);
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
