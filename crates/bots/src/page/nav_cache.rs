//! A replacement helper gets a private copy of the pristine graph. Only
//! the initial place frame can use this path, before doors or lifts move.

use super::place::Built;
use clash_core::nav::{Body, CELL, Nav};
use clash_core::place::GONE;
use std::sync::{Arc, Mutex, TryLockError};
use std::time::Duration;

type Slot = Arc<Mutex<Option<Nav>>>;

struct Entry {
    plan: Box<str>,
    motion: [u64; 4],
    slot: Slot,
}

#[derive(Default)]
struct Cache(Mutex<Vec<Entry>>);

static INITIAL: Cache = Cache(Mutex::new(Vec::new()));

/// The same hull clearance for replay and for live terrain changes.
/// Nav::touch adds a second ring for links into affected columns.
pub(super) fn touch(graph: &mut Nav, [x0, z0, x1, z1]: [f64; 4]) {
    graph.touch(x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5);
}

/// Apply the first snapshot even when this helper is stopping.
pub(super) fn initial(
    plan: &str,
    b: &mut Built,
    changes: &[[i64; 3]],
    body: Body,
    more: impl Fn() -> bool,
) -> Option<Nav> {
    INITIAL.load(plan, b, changes, body, more)
}

impl Cache {
    fn slot(&self, plan: &str, body: Body) -> Slot {
        let motion = [body.hull, body.height, body.step, body.jump].map(f64::to_bits);
        let mut entries = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(e) = entries
            .iter()
            .find(|e| e.motion == motion && &*e.plan == plan)
        {
            return Arc::clone(&e.slot);
        }
        // One slot per active floor (Hall, Crypt and Yard). No graph
        // allocation, growth or copying while holding the directory lock.
        if entries.len() == 3 {
            entries.remove(0);
        }
        let slot = Slot::default();
        entries.push(Entry {
            plan: plan.into(),
            motion,
            slot: Arc::clone(&slot),
        });
        slot
    }

    fn template(&self, plan: &str, b: &Built, body: Body, more: &impl Fn() -> bool) -> Option<Nav> {
        if !more() {
            return None;
        }
        let slot = self.slot(plan, body);
        // A second cold helper waits for the same graph. Keep checking
        // its own stop flag so shutdown needn't wait for another build.
        let mut ready = loop {
            if !more() {
                return None;
            }
            match slot.try_lock() {
                Ok(g) => break g,
                Err(TryLockError::Poisoned(e)) => break e.into_inner(),
                Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(2)),
            }
        };
        if ready.is_none() {
            let mut graph = Nav::new(&b.core, body);
            if !graph.grow(&b.core, more) || !more() {
                return None;
            }
            *ready = Some(graph);
        }
        ready.clone()
    }

    fn load(
        &self,
        plan: &str,
        b: &mut Built,
        changes: &[[i64; 3]],
        body: Body,
        more: impl Fn() -> bool,
    ) -> Option<Nav> {
        debug_assert!(b.orig.is_none());
        let p = b.core.field;
        let w = (p[3] - p[0]) / CELL;
        let d = (p[5] - p[2]) / CELL;
        // Bound retained bytes. Nav::touch only refreshes links in the
        // outermost columns. Those columns cannot fit the bot's hull on
        // whole-cell fields. Fall back to a fresh build on other grids.
        let cacheable = plan.len() <= 2_000_000
            && w * d <= 200_000.0
            && w.fract() == 0.0
            && d.fract() == 0.0
            && body.hull == 0.4;

        let mut graph = if cacheable {
            let saved = self.template(plan, b, body, &more);
            let edits = b.apply(changes);
            let mut graph = saved?;
            // apply resolves repeated and invalid ids. Partial marks leave
            // collision unchanged. Drops never change a block's footprint.
            let p = &b.core;
            for (id, level, drop, _, _) in edits {
                if level >= GONE || drop != 0 {
                    touch(
                        &mut graph,
                        [p.lo(id, 0), p.lo(id, 2), p.hi(id, 0), p.hi(id, 2)],
                    );
                }
            }
            graph
        } else {
            b.apply(changes);
            Nav::new(&b.core, body)
        };
        (more() && graph.grow(&b.core, &more) && more()).then_some(graph)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::page::place;
    use std::cell::Cell;

    const PLAN: &str = "plan 1
field -2000 -1500 -2000 2000 6000 2000
material floor earth earth 87 92 102 0 1600
ground 500 -1500 4000 0 1 floor floor 4000 0
box wall floor 0 0 0 500 1500 500 500 1500 500 0 0";

    const BODY: Body = Body {
        hull: 0.4,
        height: 1.8,
        step: 0.3,
        jump: 0.9,
    };

    fn place(plan: &str) -> Built {
        place::parse(plan).and_then(place::build).unwrap()
    }

    fn fresh(b: &Built, body: Body) -> Nav {
        let mut graph = Nav::new(&b.core, body);
        assert!(graph.grow(&b.core, || true));
        graph
    }

    fn check(cache: &Cache, plan: &str, body: Body, changes: &[[i64; 3]]) -> Nav {
        let mut b = place(plan);
        let g = cache.load(plan, &mut b, changes, body, || true).unwrap();
        let mut original = place(plan);
        original.apply(changes);
        let cold = fresh(&original, body);
        assert!(g.done);
        assert_eq!(g.count, cold.count);
        assert_eq!(g.links, cold.links);
        assert!(
            g.y.iter()
                .zip(&cold.y)
                .all(|(a, b)| a.to_bits() == b.to_bits())
        );
        g
    }

    #[test]
    fn cold_and_warm_damage_leave_the_pristine_template_intact() {
        let cache = Cache::default();
        let damage = [[18, 4, 0], [19, 0, 200]];
        let damaged = check(&cache, PLAN, BODY, &damage);
        let slot = cache.slot(PLAN, BODY);
        assert_eq!(
            slot.lock().unwrap().as_ref().unwrap().digest(),
            fresh(&place(PLAN), BODY).digest()
        );
        let mut clean = check(&cache, PLAN, BODY, &[[18, 4, 0], [18, 3, 0], [-1, 4, 0]]);
        assert_ne!(clean.digest(), damaged.digest());
        clean.touch(-1., -1., 1., 1.);
        check(&cache, PLAN, BODY, &[]);
        check(&cache, PLAN, BODY, &[[19, 0, 200]]);
        check(&cache, PLAN, BODY, &damage);
        assert!(Arc::ptr_eq(&cache.slot(PLAN, BODY), &slot));
        assert_eq!(cache.0.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_removed_wall_frees_a_neighbouring_hull_outside_its_footprint() {
        let mut b = place(PLAN);
        let mut unpadded = fresh(&b, BODY);
        let damage = [[b.ground_count as i64, 4, 0]];
        b.apply(&damage);
        unpadded.touch(0., 0., 0.5, 0.5);
        assert!(unpadded.grow(&b.core, || true));
        let cache = Cache::default();
        check(&cache, PLAN, BODY, &[]);
        let padded = check(&cache, PLAN, BODY, &damage);
        assert_ne!(unpadded.count, padded.count);
    }

    #[test]
    fn cancellation_while_building_waiting_or_replaying_is_private() {
        let cache = Cache::default();
        let slot = cache.slot(PLAN, BODY);
        let damage = [[18, 4, 0]];
        let mut b = place(PLAN);
        let tries = Cell::new(0);
        assert!(
            cache
                .load(PLAN, &mut b, &damage, BODY, || {
                    tries.set(tries.get() + 1);
                    tries.get() < 3
                })
                .is_none()
        );
        assert_eq!(b.core.level[18], GONE);
        let building = slot.lock().unwrap();
        assert!(building.is_none());
        let tries = Cell::new(0);
        assert!(
            cache
                .load(PLAN, &mut place(PLAN), &[], BODY, || {
                    tries.set(tries.get() + 1);
                    tries.get() < 3
                })
                .is_none()
        );
        drop(building);
        check(&cache, PLAN, BODY, &[]);
        let calls = Cell::new(0);
        assert!(
            cache
                .load(PLAN, &mut place(PLAN), &damage, BODY, || {
                    calls.set(calls.get() + 1);
                    calls.get() < 4
                })
                .is_none()
        );
        check(&cache, PLAN, BODY, &damage);
        check(&cache, PLAN, BODY, &[]);
    }

    #[test]
    fn reuse_is_bounded_and_plan_and_motion_must_match() {
        let cache = Cache::default();
        let first = cache.slot(PLAN, BODY);
        for suffix in ["\n", "\n\n"] {
            check(&cache, &format!("{PLAN}{suffix}"), BODY, &[]);
        }
        assert!(Arc::ptr_eq(&cache.slot(PLAN, BODY), &first));
        check(
            &cache,
            PLAN,
            Body {
                height: 1.9,
                ..BODY
            },
            &[],
        );
        assert_eq!(cache.0.lock().unwrap().len(), 3);
        assert!(!Arc::ptr_eq(&cache.slot(PLAN, BODY), &first));
        let partial = PLAN
            .replace("2000 6000 2000", "2250 6000 2250")
            .replace("ground 500", "ground 250");
        check(&cache, &partial, BODY, &[[15, 4, 0]]);
        assert!(cache.0.lock().unwrap().iter().all(|e| &*e.plan != partial));
    }
}
