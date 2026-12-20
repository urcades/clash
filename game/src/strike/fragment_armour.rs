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
    materials: Subscription<(String, Change<ItemMaterial>)>,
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
            materials: r.item_materials.subscribe(),
        })
    }

    // The caller re-reads ownership, piece type and tuning on every hit.
    // Fold3 publishes in key order before another writer can start. Drain
    // *all* commits, including any made by an inner explosion. On a miss
    // the caller discards this cache, even if a partial update was applied.
    pub(super) fn refresh(
        &mut self,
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
            || !matches!(self.materials.try_recv(), Ok(None))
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
