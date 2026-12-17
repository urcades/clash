//! What a struck body's frames wait for (bout.js Bout.held, keepCaps,
//! holdWhole, staleWhole, release, heldBodies; clone.js holdsArrive and
//! holdsReveal; main.js finishCut, releaseHeld): a body a running cut
//! strikes has its caps, its hands and its voxel changes shown with the
//! cut's reveal, and the whole arena's wounds and breaks once no cut runs
//! (or once they have waited WHOLE_WAIT_MS).

use std::collections::{BTreeMap, BTreeSet};

use super::world::World;
use clash_core::js;
use crate::net::{Break, Caps, Voxel, Wound};

/// Ids from here on are loose pieces (Pieces.FIRST_LOOSE).
pub const FIRST_LOOSE: i64 = 1000;
/// How long a whole-arena frame waits for overlapping cuts (ms).
pub const WHOLE_WAIT_MS: f64 = 1000.0;

#[derive(Default)]
pub struct Held {
    pub caps: BTreeMap<i64, Caps>,
    pub wounds: Option<Vec<Wound>>,
    pub breaks: Option<Vec<Break>>,
    pub whole_at: Option<f64>,
    /// the hands frame that waits for the reveal (Clone.holdsGate's `waiting`)
    pub holds_waiting: Option<super::weapons::HoldMap>,
}

impl World {
    /// The bodies (not pieces) the running cuts strike (Bout.heldBodies).
    pub fn held_bodies(&self) -> BTreeSet<i64> {
        let mut out = BTreeSet::new();
        for n in &self.npcs {
            if let Some(c) = n.f.cut.as_ref() {
                if let Some(o) = c.other {
                    out.insert(o);
                }
                out.extend(c.targets.iter().copied().filter(|&b| b < FIRST_LOOSE));
            }
        }
        out
    }

    pub fn cuts_running(&self) -> bool {
        self.npcs.iter().any(|n| n.f.cut.is_some())
    }

    /// holderOf(cuts, body): the npc whose running cut strikes body `body`.
    fn holder_of(&self, body: i64) -> Option<usize> {
        self.npcs.iter().position(|n| n.f.cut.as_ref().is_some_and(|c| c.other == Some(body) || c.targets.contains(&body)))
    }

    /// The `caps` frame: a body a cut strikes keeps its line for the reveal.
    pub fn caps_heard(&mut self, bodies: BTreeMap<i64, Caps>, now: f64) {
        let held = self.held_bodies();
        for (body, entry) in bodies {
            if held.contains(&body) {
                self.held.caps.insert(body, entry);
            } else {
                self.apply_caps(body, entry, now);
            }
        }
    }

    /// The `wounds` frame: held while any cut runs.
    pub fn wounds_heard(&mut self, list: Vec<Wound>, now: f64) {
        if self.cuts_running() {
            self.held.wounds = Some(list);
            self.held.whole_at.get_or_insert(now);
        } else {
            self.apply_wounds(list);
        }
    }

    /// The `breaks` frame: held while any cut runs.
    pub fn breaks_heard(&mut self, b: Vec<Break>, now: f64) {
        if self.cuts_running() {
            self.held.breaks = Some(b);
            self.held.whole_at.get_or_insert(now);
        } else {
            self.breaks = b;
        }
    }

    /// The hands frame (Clone.holdsArrive): the hands of a body a cut
    /// strikes stay as shown until the reveal.
    pub fn holds_arrive(&mut self, next: super::weapons::HoldMap) {
        let gated = self.held_bodies();
        if gated.is_empty() {
            self.holds = next;
            self.held.holds_waiting = None;
            return;
        }
        self.gate_holds(next, &gated);
    }

    pub fn holds_arrive_gated(&mut self, next: super::weapons::HoldMap, gated: &BTreeSet<i64>) {
        self.gate_holds(next, gated);
    }

    fn gate_holds(&mut self, next: super::weapons::HoldMap, gated: &BTreeSet<i64>) {
        let mut shown: super::weapons::HoldMap = next.iter().filter(|((b, _), _)| !gated.contains(b)).map(|(k, v)| (*k, v.clone())).collect();
        for (k, v) in &self.holds {
            if gated.contains(&k.0) {
                shown.insert(*k, v.clone());
            }
        }
        self.holds = shown;
        self.held.holds_waiting = Some(next);
    }

    /// The `changes` of body `body`: held in the cut that strikes it.
    pub fn changes_heard(&mut self, body: i64, changes: Vec<(Voxel, bool)>, now: f64) {
        if let Some(i) = self.holder_of(body) {
            if let Some(c) = self.npcs[i].f.cut.as_mut() {
                c.q.push((body, changes));
            }
            return;
        }
        self.apply_changes(body, &changes, now);
    }

    pub fn apply_changes(&mut self, body: i64, changes: &[(Voxel, bool)], now: f64) {
        self.vox_changes(body, changes);
        if !changes.is_empty() {
            if let Some(n) = self.npc_mut(body) {
                n.hit_at = now; // (a blow ends its wrap; Target.hurt)
            }
        }
    }

    pub fn apply_wounds(&mut self, list: Vec<Wound>) {
        let key = |w: &Wound| (w.body, w.seq);
        self.wounds.retain(|(k, _)| list.iter().any(|w| key(w) == *k));
        for w in list {
            match self.wounds.iter_mut().find(|(k, _)| *k == key(&w)) {
                Some(e) => e.1 = w,
                None => self.wounds.push((key(&w), w)),
            }
        }
    }

    /// finishCut: bot `i`'s cut is over; what it held is applied, and what
    /// of the bodies it struck waited is shown (releaseHeld).
    pub fn finish_cut(&mut self, i: usize, now: f64) {
        let Some(done) = self.npcs[i].f.cut.take() else { return };
        for (body, ch) in &done.q {
            self.apply_changes(*body, ch, now);
        }
        let still = self.held_bodies();
        let mut struck: BTreeSet<i64> = done.targets.iter().copied().filter(|&b| b < FIRST_LOOSE).collect();
        if let Some(o) = done.other {
            struck.insert(o);
        }
        for body in struck {
            if still.contains(&body) {
                continue;
            }
            if let Some(e) = self.held.caps.remove(&body) {
                self.apply_caps(body, e, now);
            }
        }
        // revealHolds: what waited, but still gated for a running cut's bodies
        if let Some(w) = self.held.holds_waiting.take() {
            if still.is_empty() {
                self.holds = w;
            } else {
                self.gate_holds(w, &still);
            }
        }
        if !self.cuts_running() {
            if let Some(b) = self.held.breaks.take() {
                self.breaks = b;
            }
            if let Some(w) = self.held.wounds.take() {
                self.apply_wounds(w);
            }
            self.held.whole_at = None;
        }
    }

    /// applyCaps(body, entry): its lungs, and Mortal.showCaps.
    pub fn apply_caps(&mut self, body: i64, entry: crate::net::Caps, now: f64) {
        self.lungs.insert(body, entry.lungs_pm as f64);
        self.set_lungs_of(body, now);
        if let Some(n) = self.npc_mut(body) {
            // Mortal.showCaps: its limp parts, stands, dead, down
            let (parts, caps) = (entry.parts, entry.caps);
            let has = |bit: i64| caps & (1 << bit) != 0;
            let limp = !parts & 0xffff;
            for k in 0..16 {
                if (limp >> k) & 1 == 1 && (n.pose.limp as i64 >> k) & 1 == 0 {
                    n.limp_at[k] = now;
                }
            }
            n.pose.limp = limp as f64;
            n.pose.stand = [has(2), has(3)];
            n.pose.dead = !has(5);
            let aware = has(4) && !n.pose.dead;
            let down = (!n.pose.stand[0] && !n.pose.stand[1]) || !aware;
            if down && !n.pose.down {
                n.down_at = now;
            }
            n.pose.down = down;
            n.caps = Some(entry);
        }
    }

    /// setLungsOf(id): its wind store from its lungs, less while woozy
    /// (Stage.lungs). TODO(6e): Cold.shrink (a chilled body's store; the
    /// arena's chill is next to nothing).
    pub fn set_lungs_of(&mut self, id: i64, now: f64) {
        const WIND: f64 = 0.45;
        let lungs = self.lungs.get(&id).copied().unwrap_or(1000.0);
        let d = self.woozy_of(id, now);
        let pm = js::round(lungs * (1.0 - (1.0 - WIND) * js::min(1.0, js::max(0.0, d))));
        let wk = self.knobs.wind.clone();
        if let Some(n) = self.npc_mut(id) {
            super::wind::set_lungs(&mut n.wind, pm, &wk);
        }
    }

    /// staleWhole: the whole-arena frames held too long by overlapping cuts.
    pub fn stale_whole(&mut self, now: f64) {
        let Some(at) = self.held.whole_at else { return };
        if now - at < WHOLE_WAIT_MS {
            return;
        }
        if let Some(b) = self.held.breaks.take() {
            self.breaks = b;
        }
        if let Some(w) = self.held.wounds.take() {
            self.apply_wounds(w);
        }
        self.held.whole_at = None;
    }
}
