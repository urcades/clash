//! State shared only by adjacent committed strikes in one batch. A strike
//! may write body.* growth entries in tuning, but never the knob overrides
//! selected by snapshot_in, materials or kind_materials. Keep reading every
//! body's build, kind, equipment and injuries from its current transaction.

use super::{Knobs, SeverKnobs, WindKnobs, knobs_from, max_wounds};
use crate::schema::{ArenaRead, ArenaWrite, BodyId, Material, Tissue, VoxelKey, VoxelRow};
use crate::{blood, breaks, organs, pain, parry, tuning};
use std::collections::HashMap;

pub(super) struct Rules {
    epoch: u64,
    pub(super) values: Vec<(&'static str, i64)>,
    pub(super) bleed: blood::Knobs,
    pub(super) breath: organs::Knobs,
    pub(super) pain: pain::Knobs,
    pub(super) strike: Knobs,
    pub(super) sever: SeverKnobs,
    pub(super) partly: i64,
    pub(super) max_wounds: usize,
    pub(super) tables: Option<Tables>,
    pub(super) signals: Signals,
}

impl Rules {
    // Fold3 assigns snapshot.epoch + 1 under the writer lock. A successful
    // strike always pushes an event, so any gap means some other transaction
    // committed, including a nested explosion. Discard everything on a gap.
    pub(super) fn for_strike<'a>(
        slot: &'a mut Option<Self>,
        tx: &ArenaWrite<'_>,
    ) -> fold3::Result<&'a mut Self> {
        let epoch = tx.epoch();
        if slot.as_ref().and_then(|r| r.epoch.checked_add(1)) != Some(epoch) {
            let values = tuning::snapshot_in(&tx.read())?;
            *slot = Some(Self {
                epoch,
                bleed: blood::Knobs::from(&values),
                breath: organs::Knobs::from(&values),
                pain: pain::Knobs::from(&values),
                strike: knobs_from(&values),
                sever: SeverKnobs::from(&values),
                partly: breaks::partly_pm(&values),
                max_wounds: max_wounds(&values),
                values,
                tables: None,
                signals: Signals::default(),
            });
        }
        let rules = slot.as_mut().expect("loaded for this strike");
        rules.epoch = epoch;
        Ok(rules)
    }
}

struct Signal {
    body: BodyId,
    through: Tissue,
    cells: Vec<(VoxelKey, VoxelRow, [i32; 3])>,
}

#[derive(Default)]
pub(super) struct Signals(Vec<Signal>);

impl Signals {
    // A strike writes a fighter's signal only here. Keep the exact ordered
    // inputs to signal_through, including the representative of each part
    // and the order at overlapping joints. On a match all 16 rows have
    // already committed. Rules drops this list on an epoch gap or rejection.
    pub(super) fn refresh(
        &mut self,
        tx: &mut ArenaWrite<'_>,
        body: BodyId,
        through: Tissue,
        cells: Vec<(VoxelKey, VoxelRow, [i32; 3])>,
    ) -> fold3::Result<()> {
        let last = self.0.iter_mut().find(|entry| entry.body == body);
        if last
            .as_ref()
            .is_some_and(|entry| entry.through == through && entry.cells == cells)
        {
            return Ok(());
        }
        super::write_signal(tx, body, super::signal_through(&cells, through))?;
        let updated = Signal {
            body,
            through,
            cells,
        };
        if let Some(previous) = last {
            *previous = updated;
        } else {
            self.0.push(updated);
        }
        Ok(())
    }
}

/// Leave these reads until the request has passed the usual strike checks.
pub(super) struct Tables {
    pub(super) materials: HashMap<Tissue, Material>,
    pub(super) kind_materials: HashMap<(u8, Tissue), Material>,
    pub(super) parry: parry::Knobs,
    pub(super) wind: WindKnobs,
}

impl Tables {
    pub(super) fn load<'a>(
        slot: &'a mut Option<Self>,
        r: &ArenaRead<'_>,
    ) -> fold3::Result<&'a Self> {
        if slot.is_none() {
            *slot = Some(Self {
                materials: r.materials.iter().collect::<fold3::Result<_>>()?,
                kind_materials: r.kind_materials.iter().collect::<fold3::Result<_>>()?,
                parry: parry::Knobs::read(r)?,
                wind: WindKnobs::read(r)?,
            });
        }
        Ok(slot.as_ref().expect("loaded after strike checks"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::grenade::{FRAG_MM_S, FRAG_ROUND};
    use crate::pose::Pose;
    use crate::schema::{ItemRow, Loosed, Place};
    use crate::strike::{FragmentBatch, Placement, Request, Sample, Target};

    #[test]
    fn signal_reuse_matches_fresh_floods_across_damage_and_intervening_writes() {
        use crate::anatomy::{HEAD, LEFT_FINGERS, LEFT_HAND, NECK};
        use crate::schema::VoxelState;

        let db = crate::schema::memory();
        let cell = |part, tissue, x| {
            (
                VoxelKey {
                    body: CLONE,
                    part,
                    x,
                    y: 0,
                    z: 0,
                },
                VoxelRow {
                    tissue,
                    state: VoxelState::Intact,
                    mark: 0,
                },
                [i32::from(x), 0, 0],
            )
        };
        let mut cells = vec![
            cell(HEAD, Tissue::Brain, 0),
            cell(NECK, Tissue::Nerve, 1),
            cell(LEFT_HAND, Tissue::Nerve, 2),
            cell(LEFT_FINGERS, Tissue::Skin, 3),
        ];
        let mut cache = None;
        let mut step = |body, through, input: &[(VoxelKey, VoxelRow, [i32; 3])], reused| {
            db.write(|tx| {
                let rules = Rules::for_strike(&mut cache, tx)?;
                let mut projection = input.to_vec();
                for (key, ..) in &mut projection {
                    key.body = body;
                }
                let expected = crate::strike::signal_through(&projection, through);
                let incoming = projection.as_ptr();
                rules.signals.refresh(tx, body, through, projection)?;
                let stored = rules.signals.0.iter().find(|s| s.body == body).unwrap();
                assert_eq!(stored.cells.as_ptr() != incoming, reused);
                for (part, on) in expected.into_iter().enumerate() {
                    assert_eq!(tx.signal.get(&(body, part as u8))?, Some(on));
                }
                // Advance the epoch even when signal stayed the same, as the strike event does.
                crate::bodies::new_body(tx)?;
                Ok(())
            })
            .unwrap();
        };
        step(CLONE, Tissue::Nerve, &cells, false);
        step(PLAYER, Tissue::Nerve, &cells, false);
        step(CLONE, Tissue::Nerve, &cells, true);

        // Identical geometry after another writer damaged or removed signal rows.
        db.write(|tx| {
            tx.signal.upsert((CLONE, LEFT_HAND), false)?;
            tx.signal.remove(&(CLONE, LEFT_FINGERS))?;
            Ok(())
        })
        .unwrap();
        step(CLONE, Tissue::Nerve, &cells, false);
        cells.pop(); // loss of the fingers' last nonconducting representative
        step(CLONE, Tissue::Nerve, &cells, false);
        cells[1].1.state = VoxelState::Crushed;
        step(CLONE, Tissue::Nerve, &cells, false);
        step(CLONE, Tissue::Nerve, &cells, true);
        cells[1] = cell(NECK, Tissue::Bone, 1);
        step(CLONE, Tissue::Nerve, &cells, false);
        step(CLONE, Tissue::Bone, &cells, false);
        step(CLONE, Tissue::Bone, &cells, true);
        // Both conductors occupy the same slot. The last one in the projection wins.
        cells[2] = cell(LEFT_HAND, Tissue::Bone, 1);
        step(CLONE, Tissue::Bone, &cells, false);
        cells.swap(1, 2);
        step(CLONE, Tissue::Bone, &cells, false);
    }

    #[test]
    fn adjacent_fragments_share_rules_until_a_commit_or_rejection() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        // Four rounds deliberately above the target, to isolate rule reads.
        let shot = Request {
            attacker: PLAYER,
            weapon: FRAG_ROUND.into(),
            attack: crate::shot::ATTACK.into(),
            variant: crate::shot::VARIANT.into(),
            speed_mm_s: 0,
            charge_pm: 0,
            span_ms: 1,
            path: (0..=40)
                .map(|i| {
                    let z = (12 * i) as f32;
                    Sample {
                        base: [0., 4000., z - 13.],
                        tip: [0., 4000., z],
                    }
                })
                .collect(),
            targets: vec![Target {
                body: CLONE,
                at: Placement::Posed(Pose::rest([0; 3], 0)),
            }],
            weapons: Vec::new(),
            hand: None,
        };
        db.write(|tx| {
            for id in 10001..=10004 {
                tx.items.upsert(
                    id,
                    ItemRow {
                        weapon: FRAG_ROUND.into(),
                        home: -1,
                        at: Place::Flying { by: PLAYER },
                    },
                )?;
                tx.loosed.upsert(
                    id,
                    Loosed {
                        by: PLAYER,
                        at_ms: 999,
                        speed_mm_s: FRAG_MM_S,
                        from: [0, 4000, 0],
                        vel: [0, 0, FRAG_MM_S],
                    },
                )?;
            }
            Ok(())
        })
        .unwrap();
        let mut batch = FragmentBatch::new(&db);
        batch.strike(10001, &shot, 1000).unwrap();
        let first = batch.rules.as_ref().unwrap();
        let allocation = first.values.as_ptr();
        let mut skin = first.tables.as_ref().unwrap().materials[&Tissue::Skin].clone();
        batch.strike(10002, &shot, 1000).unwrap();
        assert_eq!(batch.rules.as_ref().unwrap().values.as_ptr(), allocation);

        skin.shear_y += 1;
        db.write(|tx| {
            tx.materials.upsert(Tissue::Skin, skin.clone())?;
            tx.kind_materials.upsert((9, Tissue::Skin), skin.clone())?;
            tx.tuning.upsert("strike.cut_cost".into(), 222)?;
            tx.tuning.upsert("parry.force_pm".into(), 1700)
        })
        .unwrap();
        batch.strike(10003, &shot, 1000).unwrap();
        let changed = batch.rules.as_ref().unwrap();
        let tables = changed.tables.as_ref().unwrap();
        assert_eq!(changed.strike.cut_cost, 222);
        assert_eq!(tables.parry.force_pm, 1700);
        assert_eq!(tables.materials[&Tissue::Skin], skin);
        assert_eq!(tables.kind_materials[&(9, Tissue::Skin)], skin);

        // A rejected hit and the subsequent override share an epoch number.
        // Storing a predicted commit before write returns would mask the edit.
        let epoch = db.snapshot().epoch();
        assert!(batch.strike(10005, &shot, 1000).is_err());
        assert_eq!(db.snapshot().epoch(), epoch);
        assert!(batch.rules.is_none());
        db.write(|tx| tx.tuning.upsert("strike.cut_cost".into(), 333))
            .unwrap();
        batch.strike(10004, &shot, 1000).unwrap();
        assert_eq!(batch.rules.as_ref().unwrap().strike.cut_cost, 333);
    }
}
