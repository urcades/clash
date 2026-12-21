//! A replacement helper gets its own socket, world and navigation graph.
//! Only a completed graph from the first place frame is reusable. An
//! ordinary rebuild on a running world may include lifts and open doors.

use super::place::Built;
use clash_core::nav::{Body, Nav};
use std::sync::{Arc, Mutex};

struct Entry {
    plan: Box<str>,
    motion: [u64; 4],
    terrain: Vec<(usize, bool, i32)>,
    graph: Arc<Nav>,
}

#[derive(Default)]
struct Cache(Mutex<Vec<Entry>>);

static INITIAL: Cache = Cache(Mutex::new(Vec::new()));

/// Called only after parsing the exact plan and applying the initial
/// changes, before any mechanism or other message has run on this place.
pub(super) fn initial(plan: &str, b: &Built, body: Body, more: impl Fn() -> bool) -> Option<Nav> {
    INITIAL.load(plan, b, body, more)
}

impl Cache {
    fn load(&self, plan: &str, b: &Built, body: Body, more: impl Fn() -> bool) -> Option<Nav> {
        if !more() {
            return None;
        }
        let motion = [body.hull, body.height, body.step, body.jump].map(f64::to_bits);
        // Built::apply changes only levels and vertical offsets. Navigation
        // tests levels solely against GONE. Use the resulting sorted state,
        // including removals and drops, irrespective of wire order.
        let terrain: Vec<_> = b
            .changed_ids
            .iter()
            .filter_map(|&id| {
                let gone = b.core.level[id] >= clash_core::place::GONE;
                (gone || b.drop[id] != 0).then_some((id, gone, b.drop[id]))
            })
            .collect();
        let hit = {
            let entries = self.0.lock().unwrap_or_else(|e| e.into_inner());
            entries
                .iter()
                .find(|e| e.motion == motion && e.terrain == terrain && &*e.plan == plan)
                .map(|e| Arc::clone(&e.graph))
        };
        // Clone or build outside the lock. Two cold helpers may each build
        // the same map, so neither depends on the other's cancellation.
        if let Some(graph) = hit {
            return Some((*graph).clone());
        }
        let mut graph = Nav::new(&b.core, body);
        if !graph.grow(&b.core, &more) || !more() {
            return None;
        }
        // Bound retention independently of the number of matches and edits.
        // Two slots cover simultaneous Hall and Yard matches. Larger custom
        // maps still build normally without keeping an extra copy.
        if graph.count.len() <= 200_000 && plan.len() <= 2_000_000 && terrain.len() <= 4096 {
            let entry = Entry {
                plan: plan.into(),
                motion,
                terrain,
                graph: Arc::new(graph.clone()),
            };
            let mut entries = self.0.lock().unwrap_or_else(|e| e.into_inner());
            entries.retain(|e| &*e.plan != plan);
            if entries.len() == 2 {
                entries.remove(0);
            }
            entries.push(entry);
        }
        Some(graph)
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
ground 500 -1500 4000 0 1 floor floor 4000 0";
    const BODY: Body = Body {
        hull: 0.4,
        height: 1.8,
        step: 0.3,
        jump: 0.9,
    };

    fn place() -> Built {
        place::parse(PLAN).and_then(place::build).unwrap()
    }

    fn load(cache: &Cache, plan: &str, b: &Built, body: Body, hit: bool) -> Nav {
        let checks = Cell::new(0);
        let graph = cache
            .load(plan, b, body, || {
                checks.set(checks.get() + 1);
                true
            })
            .unwrap();
        // Lookup checks for cancellation once. A cold grow checks again.
        assert_eq!(checks.get() == 1, hit);
        let mut cold = Nav::new(&b.core, body);
        assert!(cold.grow(&b.core, || true));
        assert_eq!(graph.count, cold.count);
        assert_eq!(graph.links, cold.links);
        assert!(
            graph
                .y
                .iter()
                .zip(&cold.y)
                .all(|(a, b)| a.to_bits() == b.to_bits())
        );
        graph
    }

    #[test]
    fn a_cached_graph_is_private_and_matches_the_effective_terrain() {
        let cache = Cache::default();
        let mut b = place();
        let mut first = load(&cache, PLAN, &b, BODY, false);
        b.apply(&[[27, 4, 0]]);
        first.touch(-1., -1., 1., 1.);
        assert!(first.grow(&b.core, || true));

        // A replacement helper sees only a scratch on this block.
        b.apply(&[[27, 3, 0]]);
        let mut next = load(&cache, PLAN, &b, BODY, true);
        assert_ne!(first.digest(), next.digest());
        // Mutating a hit must also leave the template unchanged.
        next.touch(-1., -1., 1., 1.);
        assert!(load(&cache, PLAN, &b, BODY, true).done);

        b.apply(&[[27, 4, 0]]);
        load(&cache, PLAN, &b, BODY, false);
        b.apply(&[[27, 4, 0], [28, 0, 200]]);
        load(&cache, PLAN, &b, BODY, false);
        b.apply(&[[28, 0, 200], [27, 4, 0], [11, 1, 0]]);
        load(&cache, PLAN, &b, BODY, true);
        b.apply(&[]);
        load(&cache, PLAN, &b, BODY, false);
    }

    #[test]
    fn cancellation_plan_and_dimensions_guard_reuse() {
        let cache = Cache::default();
        let b = place();
        let started = Cell::new(false);
        assert!(
            cache
                .load(PLAN, &b, BODY, || !started.replace(true))
                .is_none()
        );
        assert!(cache.0.lock().unwrap().is_empty());
        load(&cache, PLAN, &b, BODY, false);
        assert!(cache.load(PLAN, &b, BODY, || false).is_none());
        load(
            &cache,
            PLAN,
            &b,
            Body {
                height: 1.9,
                ..BODY
            },
            false,
        );
        for suffix in ["\n", "\n\n", "\n\n\n"] {
            load(&cache, &format!("{PLAN}{suffix}"), &b, BODY, false);
        }
        assert_eq!(cache.0.lock().unwrap().len(), 2);
        load(&cache, PLAN, &b, BODY, false);
    }
}
