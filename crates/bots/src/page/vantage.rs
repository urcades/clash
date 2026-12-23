//! The keep as a place to fight from (Shellshock): the plan's marks for it
//! (`vantage-<n>`: a window nest or a crenel to shoot from; `climb-<n>`: the
//! stairs' landings, floor by floor), which bots go up, where each stands,
//! and the way there a floor at a time.

use clash_core::js;

use super::place::Built;
use super::pose::SpotKind;
use super::world::World;

/// m out from the keep's middle its walls reach.
const KEEP_R: f64 = 15.2;
/// m over a landing's level a body on the next stair stands at least.
const ON_STAIR: f64 = 0.4;
/// m from a landing it has reached it (the next stair's foot by it).
const LANDED: f64 = 2.0;
/// m: a foe this near on its own floor is fought there, not from a window.
const CLOSE: f64 = 10.0;
/// ms a bot keeps one mind, up the keep or about the field.
const MIND_MS: f64 = 75_000.0;
/// per mille of them who go up from below, and who stay once up.
const GO_PM: u64 = 650;
const STAY_PM: u64 = 950;
/// ms: a place no longer in sight of its foe is looked over again; a place
/// shot from this long is left for another.
pub const LOOK_MS: f64 = 4_000.0;
const HOLD_MS: f64 = 22_000.0;
/// ms at a window with nobody to shoot at before it goes down to find
/// somebody, and how long it stays away. (A sniper tries another window.)
const IDLE_MS: f64 = 10_000.0;
pub const OFF_MS: f64 = 30_000.0;

/// How a gun shoots from a height: how far (m), and its aim's spread as a
/// share of the clone's own. None: a gun for close quarters, kept below.
pub fn carry(weapon: &str) -> Option<(f64, f64)> {
    match weapon {
        "sniper" => Some((100.0, 0.3)),
        "rifle" | "burst-rifle" | "lmg" | "gatling" | "carbine" => Some((60.0, 0.6)),
        "slug-gun" | "hand-cannon" | "charge-pistol" | "pistol" | "revolver" => Some((45.0, 0.8)),
        _ => None,
    }
}

/// The plan's marks, in order.
#[derive(Debug, Clone, Default)]
pub struct Marks {
    pub nests: Vec<[f64; 3]>,
    pub climbs: Vec<[f64; 3]>,
}

impl Marks {
    pub fn of(anchors: &[(String, [i64; 4])]) -> Marks {
        let named = |prefix: &str| -> Vec<[f64; 3]> {
            let mut out: Vec<(usize, [f64; 3])> = anchors
                .iter()
                .filter_map(|(k, a)| Some((k.strip_prefix(prefix)?.parse().ok()?, [0, 1, 2].map(|i| a[i] as f64 / 1000.0))))
                .collect();
            out.sort_by_key(|e| e.0);
            out.into_iter().map(|e| e.1).collect()
        };
        Marks { nests: named("vantage-"), climbs: named("climb-") }
    }

    fn within(p: [f64; 3]) -> bool {
        js::hypot(p[0], p[2]) < KEEP_R
    }

    /// The keep's floor `p` is on or over (0: its lowest, or outside it).
    fn floor(&self, p: [f64; 3]) -> usize {
        if !Self::within(p) {
            return 0;
        }
        self.climbs.iter().rposition(|c| c[1] <= p[1] + 0.3).unwrap_or(0)
    }

    /// Whether `p` is up the keep: over its lowest floor, inside.
    pub fn up(&self, p: [f64; 3]) -> bool {
        self.floor(p) > 0
    }

    /// The next place to make for from `me` to `goal` where they are on
    /// different floors of the keep: a landing at a time (one search over
    /// the lot looks through the whole wheel before it takes a stair).
    pub fn leg(&self, me: [f64; 3], goal: [f64; 3]) -> Option<[f64; 3]> {
        let (from, to) = (self.floor(me), self.floor(goal));
        if from == to {
            return None;
        }
        let at = *self.climbs.get(from)?;
        let on_stair = Self::within(me) && me[1] > at[1] + ON_STAIR;
        if to > from {
            let there = on_stair || js::hypot(me[0] - at[0], me[2] - at[2]) <= LANDED;
            return if there { self.climbs.get(from + 1).copied() } else { Some(at) };
        }
        if on_stair { Some(at) } else { self.climbs.get(from - 1).copied() }
    }
}

/// A bot's draw for its present mind, 0..1000.
fn draw(id: i64, now: f64) -> u64 {
    let turn = ((now + id as f64 * 13_700.0) / MIND_MS).floor() as u64;
    let mut z = (id as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ turn.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 30)).wrapping_mul(0x94d0_49bb_1331_11eb);
    (z ^ (z >> 31)) % 1000
}

/// Whether a chest at `you` is within `far` of a gun at `nest` and open to it.
fn shot(b: &Built, nest: [f64; 3], you: [f64; 3], far: f64) -> bool {
    js::hypot(you[0] - nest[0], you[2] - nest[2]) <= far && b.segment([nest[0], nest[1] + 1.5, nest[2]], [you[0], you[1] + 1.2, you[2]]).is_none()
}

impl World {
    /// How far its gun shoots from a height and how closely, while it is
    /// one that does.
    fn carry_of(&self, id: i64) -> Option<(f64, f64)> {
        super::gun::held(&self.holds, self.arms.as_ref(), id).and_then(|g| carry(&g.weapon))
    }

    fn sniper(&self, id: i64) -> bool {
        super::gun::held(&self.holds, self.arms.as_ref(), id).is_some_and(|g| g.weapon == "sniper")
    }

    /// Whether bot `i` has stood in its nest a while with no shot at `you`.
    pub(crate) fn idle_in_nest(&self, i: usize, you: [f64; 3], now: f64) -> bool {
        let n = &self.npcs[i];
        let (Some(b), Some((far, _)), Some(p)) = (self.place.as_ref(), self.at_nest(i), n.spot.spot) else { return false };
        !self.sniper(n.id) && n.spot.since.is_some_and(|t| now - t >= IDLE_MS) && !shot(b, p, you, far)
    }

    /// Whether bot `i` fights from the keep now.
    pub(crate) fn wants_vantage(&self, i: usize, you: [f64; 3], now: f64) -> bool {
        let Some(b) = self.place.as_ref() else { return false };
        if b.marks.nests.is_empty() || b.marks.climbs.is_empty() || !self.tuned("clone.vantage").is_none_or(|v| v > 0.0) {
            return false;
        }
        let n = &self.npcs[i];
        let me = n.state.pos;
        // (a leg gone or hit, or down: no climbing)
        let lame = n.legs > 0 || n.state.posture != super::clone::STANDING || n.caps.as_ref().is_some_and(|c| c.caps & 0b1100 != 0b1100);
        if lame || self.carry_of(n.id).is_none() || (js::hypot(you[0] - me[0], you[2] - me[2]) < CLOSE && (you[1] - me[1]).abs() < 3.0) {
            return false;
        }
        let going = |n: &super::npc::Npc| n.spot.kind == Some(SpotKind::Vantage);
        // (never more than half of them: the field is fought over too)
        if !going(n) && 2 * (self.npcs.iter().filter(|o| !o.puppet && going(o)).count() + 1) > self.npcs.len().max(2) {
            return false;
        }
        self.sniper(n.id) || now >= n.spot.off && draw(n.id, now) < if b.marks.up(me) { STAY_PM } else { GO_PM }
    }

    /// The nest bot `i` fights `you` from: in sight and within its gun's
    /// carry, near by the way there, on the side that looks to `you`, and
    /// none that another has. It keeps the one it has while that serves.
    pub(crate) fn nest_for(&self, i: usize, you: [f64; 3], now: f64) -> Option<[f64; 3]> {
        let b = self.place.as_ref()?;
        let n = &self.npcs[i];
        let (far, _) = self.carry_of(n.id)?;
        let me = n.state.pos;
        let left = n.spot.since.is_some_and(|t| now - t >= HOLD_MS);
        if let Some(p) = n.spot.spot
            && !left
            && (now - n.spot.at < LOOK_MS || shot(b, p, you, far))
        {
            return Some(p);
        }
        let same = |a: [f64; 3], c: [f64; 3]| js::hypot3(a[0] - c[0], a[1] - c[1], a[2] - c[2]) < 0.5;
        let taken: Vec<[f64; 3]> = self.npcs.iter().filter(|o| o.id != n.id && o.spot.kind == Some(SpotKind::Vantage)).filter_map(|o| o.spot.spot).collect();
        let mut best: Option<([f64; 3], f64)> = None;
        for &p in &b.marks.nests {
            if taken.iter().any(|t| same(*t, p)) || (left && n.spot.spot.is_some_and(|s| same(s, p))) {
                continue;
            }
            let way = js::hypot(p[0] - me[0], p[2] - me[2]) + 2.5 * (p[1] - me[1]).abs();
            // (how squarely it looks out to `you`: 1 straight, -1 the far side)
            let side = (p[0] * you[0] + p[2] * you[2]) / js::max(1.0, js::hypot(p[0], p[2]) * js::hypot(you[0], you[2]));
            let shot = if shot(b, p, you, far) { 40.0 } else { 0.0 };
            let score = shot + 12.0 * side - 0.6 * way;
            if best.is_none_or(|(_, s)| score > s) {
                best = Some((p, score));
            }
        }
        best.map(|(p, _)| p)
    }

    /// Whether nothing of the place stands between bot `i`'s gun and its
    /// foe: their chest, their head, or their legs (or them, lying down).
    pub(crate) fn open_line(&self, i: usize) -> bool {
        let Some(b) = self.place.as_ref() else { return true };
        let (me, you) = (self.npcs[i].state.pos, self.you_pos(i));
        [1.2, 1.6, 0.4].iter().any(|h| b.segment([me[0], me[1] + 1.5, me[2]], [you[0], you[1] + h, you[2]]).is_none())
    }

    /// Whether bot `i` stands in its nest: (how far it shoots from there,
    /// its aim's share), None while it does not.
    pub(crate) fn at_nest(&self, i: usize) -> Option<(f64, f64)> {
        let n = &self.npcs[i];
        let p = n.spot.spot.filter(|_| n.spot.kind == Some(SpotKind::Vantage))?;
        let me = n.state.pos;
        if js::hypot(p[0] - me[0], p[2] - me[2]) > 1.0 || (p[1] - me[1]).abs() > 0.5 {
            return None;
        }
        self.carry_of(n.id)
    }

    /// Whether bot `i` is on its way to a nest (it runs).
    pub(crate) fn bound_for_nest(&self, i: usize) -> bool {
        let s = &self.npcs[i].spot;
        s.kind == Some(SpotKind::Vantage) && s.spot.is_some() && self.at_nest(i).is_none()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_up_the_keep_goes_a_landing_at_a_time() {
        let m = Marks { nests: vec![], climbs: vec![[-7.0, 3.0, 0.0], [7.0, 9.0, 0.0], [-7.0, 15.0, 0.0]] };
        let nest = [0.0, 15.0, 13.0];
        assert_eq!(m.leg([60.0, 3.0, 0.0], nest), Some(m.climbs[0]), "from the field to the first stair");
        assert_eq!(m.leg([-7.0, 3.0, 0.5], nest), Some(m.climbs[1]));
        assert_eq!(m.leg([0.0, 6.0, -1.5], nest), Some(m.climbs[1]), "on the stair, on up it");
        assert_eq!(m.leg([7.0, 9.0, 0.0], nest), Some(m.climbs[2]));
        assert_eq!(m.leg([3.0, 15.0, 5.0], nest), None, "on its floor, straight there");
        assert_eq!(m.leg(nest, [60.0, 0.0, 0.0]), Some(m.climbs[1]), "and down again");
        assert_eq!(m.leg([0.0, 12.0, 1.5], [60.0, 0.0, 0.0]), Some(m.climbs[1]));
        assert_eq!(m.leg([0.0, 6.0, -1.5], [60.0, 0.0, 0.0]), None, "the last stair, straight off it");
    }
}
