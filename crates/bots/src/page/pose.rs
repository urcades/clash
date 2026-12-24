//! npcPose (main.js 12544-12740) for a bot this host drives: its way over
//! the place (cloneGoal, Nav.route), its step (Clone.step, placeShove,
//! placeClone: Nav.stepBody on the core's walk), its `poise` and `stance`
//! lines, its wind paid, its legs posed (Motion) and its root.
//!
//! Line for line where it is cheap; close elsewhere (Ed's call): no Down
//! states (standing always, TODO(6e)), the way's danger only from
//! the hazard zones, the footing only bare or rained on (no puddles,
//! blood, oil or snow), no water, no falls judged here (the server judges
//! falls from the poses), the arms not yet posed over Motion's
//! (Clone.finish, gunPose: TODO).

use super::down;
use super::npc::Root;
use super::clone;
use super::movement;
use super::world::World;
use clash_core::js;
use clash_core::nav::{self, Waypoint};
use clash_core::val::Val;

/// Nav's route numbers (nav.js).
const REPATH_MS: f64 = 500.0;
const STRAY: f64 = 1.5;
const REFIND_MS: f64 = 100.0;
const GOAL_MOVED: f64 = 1.0;
const ARRIVE: f64 = 0.35;
const ARRIVE_TIGHT: f64 = 0.12;
const LOOK: usize = 8;
const EDGE: f64 = 0.75;
const DIRECT: f64 = 12.0;
/// m up or down from it a goal walked straight to lies at most.
const DIRECT_UP: f64 = 2.0;
const SAFE_PAD: f64 = 0.2;
/// (2026-12-21, Shellshock's wheel) m looked ahead, and the steps between,
/// for a deadly drop on a straight walk with no way found (Nav's EDGE_LOOK)
const EDGE_LOOK: f64 = 2.0;
const EDGE_STEP: f64 = 0.25;
/// m of drop deadly when `fall.lethal_mm` is not set
const LETHAL_M: f64 = 15.0;
/// main.js: the hull (m each side), the poise's numbers, the boost ramp.
pub const HULL: f64 = 0.4;
const POISE_MS: f64 = 100.0;
const POISE_STEP: f64 = 0.5;
const BOOST_RAMP: f64 = 8.0;
const FOOT_NEAR: f64 = 14.0;
const FOOT_KEEP_MS: f64 = 3000.0;
const FOOT_PER_FRAME: usize = 300;
const FOOT_MOST: usize = 20000;
const WALK: u8 = 0;
const JUMP: u8 = 1;

/// Nav.router(): its way.
#[derive(Debug, Clone)]
pub struct Router {
    pub way: Option<Vec<Waypoint>>,
    pub at: usize,
    pub goal: Option<[f64; 3]>,
    pub found_at: f64,
    pub max_drop: f64,
    pub direct: bool,
}

impl Default for Router {
    fn default() -> Self {
        Router { way: None, at: 0, goal: None, found_at: f64::NEG_INFINITY, max_drop: f64::INFINITY, direct: true }
    }
}

/// What the route says this frame: { goal, jump, routed, face }.
#[derive(Debug, Clone, Copy, Default)]
pub struct Routed {
    pub goal: Option<[f64; 2]>,
    pub jump: bool,
    pub routed: bool,
    pub face: Option<f64>,
}

/// tellPoise's memory of a body.
#[derive(Debug, Clone, Copy)]
pub struct Poise {
    pub grip: f64,
    pub flags: i64,
    pub at: f64,
    pub p: [f64; 3],
    pub t: f64,
}

fn yaw_to(a: [f64; 3], c: [f64; 2]) -> f64 {
    use clash_core::js::JsF64;
    (a[0] - c[0]).jatan2(a[2] - c[1])
}

/// cb.spot's kind: the high ground with a bow, cover from the foe's; with
/// a gun, a window or crenel of the keep (`vantage`).
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum SpotKind {
    High,
    Cover,
    Vantage,
}
/// Motion.root(s, a): where a body at `pos` facing `yaw` is drawn, its
/// hips kept over its place under the tilt (pitch, roll).
/// Move.carry(p, dx, dz, height, env): feet carried against the place an
/// axis at a time, a hair off what they meet; already inside, as they like.
fn move_carry(p: &mut [f64; 3], dx: f64, dz: f64, height: f64, place: Option<&super::place::Built>) {
    let Some(b) = place else {
        p[0] += dx;
        p[2] += dz;
        return;
    };
    let hits = |q: [f64; 3]| b.hits(q, height, HULL);
    if hits(*p) {
        p[0] += dx;
        p[2] += dz;
        return;
    }
    for (axis, dist) in [(0, dx), (2, dz)] {
        if dist == 0.0 {
            continue;
        }
        let base = p[axis];
        p[axis] = base + dist;
        if !hits(*p) {
            continue;
        }
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..12 {
            let mid = (lo + hi) / 2.0;
            p[axis] = base + dist * mid;
            if hits(*p) {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        p[axis] = base + dist * lo;
        if hits(*p) {
            p[axis] = base;
        }
    }
}

pub fn motion_root(pos: [f64; 3], yaw: f64, pitch: f64, roll: f64, lift: f64) -> Root {
    const HIP_H: f64 = 0.95;
    let (pitch, roll) = (js::or0(pitch), js::or0(roll));
    let x = -HIP_H * js::sin(roll);
    let y = HIP_H * js::cos(roll);
    let sh = [-x, -(js::sin(pitch) * y)];
    let (sy, cy) = (js::sin(yaw), js::cos(yaw));
    Root { pos: [pos[0] - cy * sh[0] - sy * sh[1], pos[1], pos[2] + sy * sh[0] - cy * sh[1]], yaw, pitch, roll, lift: js::or0(lift) }
}

/// A limp body's ragdoll (limps): made from its voxels of build `era`,
/// its last landing heard, the yaw it lies at.
#[derive(Debug, Clone)]
pub struct Limp {
    pub rd: super::ragdoll::Ragdoll,
    pub era: u64,
    pub last_land: f64,
    pub yaw: f64,
}

/// Crouch.DASH_DROP (m)
const DASH_DROP: f64 = 0.35;
fn smooth(u: f64) -> f64 {
    u * u * (3.0 - 2.0 * u)
}
/// Crouch.dashDrop(elapsedMs, totalMs, depth)
fn dash_drop(t: f64, total: f64, depth: f64) -> f64 {
    let d = js::max(0.0, depth);
    if !(total > 0.0) || !(t >= 0.0 && t <= total) {
        return 0.0;
    }
    let q = total / 4.0;
    let u = if t < q { t / q } else if t > total - q { (total - t) / q } else { 1.0 };
    d * smooth(js::min(1.0, js::max(0.0, u)))
}
/// Crouch.dashFrame(was, { boost, alpha: 1, tickMs: 0, totalMs, depth, travel, frameMs })
fn dash_frame(was: f64, elapsed: Option<f64>, total: f64, depth: f64, travel: [f64; 2], frame_ms: f64) -> f64 {
    let x = js::min(1.0, travel[0].abs());
    let d = js::min(js::max(0.0, depth), 0.24 + (0.4 - 0.24) * (1.0 - x));
    if let Some(e) = elapsed {
        return dash_drop(js::max(0.0, e), total, d);
    }
    let rate = d / js::max(1.0, total / 4.0);
    js::max(0.0, was - rate * js::max(0.0, frame_ms))
}

/// throwOf's lying down: a push toward `dir` with a tip that way (m/s, rad/s).
const LIE_PUSH: f64 = 1.2;
const LIE_TIP: f64 = 2.5;

/// What downFrame is asked: a move (given what it is able to), a crouch, a roll's world direction.
pub struct DownAsk {
    pub moves: Box<dyn Fn(&down::Able) -> bool>,
    pub crouch: bool,
    pub dash_dir: Option<[f64; 2]>,
}

/// cb.spot: the bow's place, when it was looked for, since when it stands there.
#[derive(Clone, Debug)]
pub struct Spot {
    pub at: f64,
    pub spot: Option<[f64; 3]>,
    pub kind: Option<SpotKind>,
    pub since: Option<f64>,
    /// (vantage) no more of the keep until then: it had nobody to shoot at
    pub off: f64,
}
impl Default for Spot {
    fn default() -> Spot {
        Spot { at: f64::NEG_INFINITY, spot: None, kind: None, since: None, off: f64::NEG_INFINITY }
    }
}
const SPOT_MS: f64 = 1000.0;

/// (2026-12-21, Shellshock's wheel; Nav.deadlyAhead) Whether a straight
/// walk from `pos` toward `goal` (x, z) meets, within EDGE_LOOK m, a drop
/// of more than `most` m or nothing under it at all. A wall on the way
/// stops the look: no drop that way.
fn deadly_ahead(b: &clash_core::place::Place, pos: [f64; 3], goal: [f64; 2], step: f64, most: f64) -> bool {
    let (dx, dz) = (goal[0] - pos[0], goal[1] - pos[2]);
    let len = js::hypot(dx, dz);
    if !(len > 1e-6) {
        return false;
    }
    let mut y = pos[1];
    let mut d = EDGE_STEP;
    while d <= js::min(EDGE_LOOK, len) + 1e-9 {
        let (x, z) = (pos[0] + (dx / len) * d, pos[2] + (dz / len) * d);
        if b.hits([x, y + step, z], 1.2, 0.12) {
            return false;
        }
        match b.ground_at(x, z, y, step) {
            None => return true,
            Some(g) if y - g > most => return true,
            Some(g) => y = g,
        }
        d += EDGE_STEP;
    }
    false
}

impl World {
    /// The place's map (Nav.create), grown whole at once (the page grows
    /// it a few ms a frame), and each bot's way forgotten (Place.listen).
    pub fn nav_anew(&mut self) {
        self.initialize_nav(None);
    }

    pub(super) fn initialize_nav(&mut self, initial: Option<(&str, &[[i64; 3]])>) {
        let Some(b) = self.place.as_mut() else { return };
        let o = nav::Body { hull: HULL, height: self.move_c.HEIGHT, step: self.move_c.STEP, jump: self.move_c.JUMP_HEIGHT - 0.1 };
        let more = || !self.stop.as_ref().is_some_and(|s| s.load(std::sync::atomic::Ordering::Relaxed));
        let n = if let Some((plan, changes)) = initial {
            let Some(graph) = super::nav_cache::initial(plan, b, changes, o, more) else { return };
            graph
        } else {
            let mut graph = nav::Nav::new(&b.core, o);
            if !graph.grow(&b.core, more) {
                return;
            }
            graph
        };
        self.nav = Some(Box::new(n));
        self.sky = Some(super::weather::Sky::map(&b.core));
        for n in self.npcs.iter_mut() {
            n.router = Router::default();
        }
    }

    /// The place changed (placeChanged): the sky map and the map told.
    pub fn place_touched(&mut self, changed: &[usize]) {
        let Some(b) = self.place.as_ref() else { return };
        if changed.is_empty() {
            return;
        }
        let orig = b.orig.as_ref().unwrap_or(&b.core.blocks);
        // (Place.redraw's boxes: the changes kept by 4 m squares, so a beam's
        // cut down the place is mapped again round itself, not as one box)
        let mut tiles: Vec<((i32, i32), [f64; 4])> = Vec::new();
        for &id in changed {
            let o = 7 * id;
            let t = (orig[o].div_euclid(4000), orig[o + 2].div_euclid(4000));
            let c = [f64::from(orig[o]) / 1000.0, f64::from(orig[o + 2]) / 1000.0, f64::from(orig[o + 3]) / 1000.0, f64::from(orig[o + 5]) / 1000.0];
            match tiles.iter_mut().find(|(k, _)| *k == t) {
                Some((_, x)) => *x = [js::min(x[0], c[0]), js::min(x[1], c[1]), js::max(x[2], c[2]), js::max(x[3], c[3])],
                None => tiles.push((t, c)),
            }
        }
        for (_, bx) in &tiles {
            if let Some(s) = self.sky.as_mut() {
                s.touch(&b.core, *bx);
            }
            if let Some(n) = self.nav.as_mut() {
                super::nav_cache::touch(n, *bx);
            }
        }
    }

    /// Socket messages update collision and sky immediately. Only bot frames
    /// read the route graph, so all edits between frames can share one pass
    /// over dirty surfaces and their neighbours' links.
    pub(crate) fn refresh_nav(&mut self) {
        if let (Some(n), Some(b)) = (&mut self.nav, &self.place) {
            if !n.done {
                n.grow(&b.core, || true);
            }
        }
    }

    /// The weather this frame (rainFrame, the gale's frame): the grid's on
    /// to the server's clock.
    pub fn weather_frame(&mut self, now: f64) {
        self.grid_w.run(now);
        let dt = self.rain_at.map_or(0.0, |a| (now - a) / 1000.0);
        self.rain_at = Some(now);
        let pm = if self.grid_w.loaded { self.grid_w.rain as f64 } else { 0.0 };
        self.rain.frame(pm, dt, 0.0); // TODO: Fog.damp
        let dt = self.gale_at.map_or(0.0, |a| (now - a) / 1000.0);
        self.gale_at = Some(now);
        let g = &self.grid_w;
        let wind = g.loaded.then_some((g.wind, g.wind_dir, g.gust));
        let t = if g.loaded { g.time_of(now) } else { None };
        self.gale.frame(wind, t, dt, &self.gale_knobs);
    }

    /// windAt(p): the wind at p, or None in a calm.
    pub fn wind_at(&self, p: [f64; 3]) -> Option<[f64; 3]> {
        (self.gale.speed > 0.0).then(|| self.gale.at(self.sky.as_ref(), p))
    }

    /// cloneGale(): the wind at its head, when it leads its throws by it.
    pub fn clone_gale(&self, pos: [f64; 3]) -> Val {
        if self.tuned("clone.wind_lead").is_some_and(|v| !(v / 1000.0 > 0.0)) {
            return Val::Null;
        }
        match self.wind_at([pos[0], pos[1] + 1.5, pos[2]]) {
            Some(w) => Val::Arr(w.iter().map(|&x| Val::Num(x)).collect()),
            None => Val::Null,
        }
    }

    /// The footing's name and pattern under feet at p (Place.footing).
    fn footing_of(&self, p: [f64; 3]) -> Option<(&str, &str)> {
        let b = self.place.as_ref()?;
        let id = b.footing(p, HULL)?;
        let m = b.material(id);
        Some((m.name.as_str(), m.pattern.as_str()))
    }
    /// rainFoot(p) (wetFoot's: no liquids kept)
    fn wet_foot(&self, p: [f64; 3]) -> f64 {
        if !(self.rain.ground > 0.0) {
            return 0.0;
        }
        let Some((_, pat)) = self.footing_of(p) else { return 0.0 };
        self.rain.footing(pat, super::weather::Sky::open(self.sky.as_ref(), [p[0], p[1] + 0.1, p[2]]))
    }
    /// The hold feet at p get (Move.grip of the footing, wet; no snow, oil).
    pub fn grip_at(&self, p: [f64; 3]) -> f64 {
        let name = self.footing_of(p).map(|(n, _)| n.to_string());
        self.move_c.grip(name.as_deref(), self.wet_foot(p), 0.0, 0.0)
    }

    /// The foe's place (`player.p` under asFoe), else the ghost's.
    pub fn you_pos(&self, i: usize) -> [f64; 3] {
        match self.npcs[i].foe.and_then(|f| self.npc(f)) {
            Some(m) => m.state.pos,
            None => clone::home(self.place.as_ref()),
        }
    }

    /// cloneMaxDrop(decision, nk)
    fn clone_max_drop(&self, i: usize, decision: &Val) -> f64 {
        let n = &self.npcs[i];
        let me = n.state.pos;
        let you = self.you_pos(i);
        let legs = match n.caps.as_ref().map(|c| c.caps) {
            None => 2,
            Some(c) => ((c >> 2) & 1) + ((c >> 3) & 1),
        };
        let blood = |id: i64| self.blood.get(&id).map_or(1000.0, |b| b.pm as f64);
        let fleeing = decision.get("mode").str() == Some("flee");
        let below = you[1] < me[1] - 1.0;
        let mine = blood(n.id);
        let yours = n.foe.map_or(1000.0, blood);
        let losing_pm = self.tuned("clone.losing_pm").filter(|v| v.is_finite()).map_or(150.0, |v| v / 1000.0);
        let losing = mine.is_finite() && yours.is_finite() && mine < yours - losing_pm;
        if fleeing || (below && losing) {
            // (2026-12-21) never a deadly drop: fleeing on the wheel, a bot's
            // way went off the gallery's broken spans to the spikes
            return self.lethal_m() - SAFE_PAD;
        }
        // safeDrop(giveMm, legs)
        let give_m = self.tuned("fall.give_mm").unwrap_or(f64::NAN) / 1000.0 / 1000.0;
        js::max(0.0, give_m * legs as f64 / 2.0 - SAFE_PAD)
    }

    /// The drop that kills (m): `fall.lethal_mm`, else LETHAL_M.
    fn lethal_m(&self) -> f64 {
        self.tuned("fall.lethal_mm").map(|v| v / 1e6).filter(|v| v.is_finite() && *v > 0.0).unwrap_or(LETHAL_M)
    }

    /// cloneGoal(decision, now): its goal by its way over the place.
    fn clone_goal(&mut self, i: usize, decision: &Val, now: f64) -> Option<Routed> {
        if self.tuned("clone.nav").is_some_and(|v| v.is_finite() && !(v / 1000.0 > 0.0)) {
            return None;
        }
        let b = self.place.as_ref()?;
        let me = self.npcs[i].state.pos;
        let you = self.you_pos(i);
        let g = [decision.get("goal").n(0), decision.get("goal").n(1)];
        let max_drop = self.clone_max_drop(i, decision);
        let dist = js::hypot(you[0] - me[0], you[2] - me[2]);
        // (the bow: the high ground; against your bow: cover, then the next)
        let id = self.npcs[i].id;
        let foe = self.npcs[i].foe.unwrap_or(super::world::GHOST);
        let bow_mine = super::gun::bow_held(&self.holds, self.arms.as_ref(), id).is_some();
        let bow_yours = super::gun::bow_held(&self.holds, self.arms.as_ref(), foe).is_some();
        let mode = decision.get("mode");
        let kind = if mode.is("regear") || mode.is("flee") {
            None
        } else if bow_mine && dist > 5.0 {
            Some(SpotKind::High)
        } else if bow_yours && !bow_mine && dist > 6.0 {
            Some(SpotKind::Cover)
        } else if self.wants_vantage(i, you, now) {
            Some(SpotKind::Vantage)
        } else {
            None
        };
        if kind != self.npcs[i].spot.kind {
            self.npcs[i].spot = Spot { kind, off: self.npcs[i].spot.off, ..Spot::default() };
        }
        if decision.get("straight").truthy() {
            return Some(Routed { goal: Some(g), jump: false, routed: false, face: None });
        }
        let gy = decision.get("goalY");
        let goal_y = if gy.finite() {
            gy.num()
        } else if js::hypot(g[0] - you[0], g[1] - you[2]) < 4.0 {
            you[1]
        } else {
            // The storey it stands on, or its foe's where the goal lies nearer
            // to them: not the top of the column, which under a Tower floor's
            // ceiling is a roof no way leads to.
            let near_me = js::hypot(g[0] - me[0], g[1] - me[2]) <= js::hypot(g[0] - you[0], g[1] - you[2]);
            let level = if near_me { me[1] } else { you[1] };
            b.ground_at(g[0], g[1], level, self.move_c.STEP).unwrap_or(me[1])
        };
        let mut goal = [g[0], goal_y, g[1]];
        let mut face = None;
        if kind == Some(SpotKind::Vantage) {
            let nest = self.nest_for(i, you, now);
            let s = &mut self.npcs[i].spot;
            if s.spot != nest {
                (s.spot, s.since) = (nest, None);
            }
            if now - s.at >= super::vantage::LOOK_MS {
                s.at = now;
            }
            if let Some(p) = nest {
                goal = p;
            }
            if self.idle_in_nest(i, you, now) {
                self.npcs[i].spot.off = now + super::vantage::OFF_MS;
            }
            if self.at_nest(i).is_some() {
                let s = &mut self.npcs[i].spot;
                s.since = s.since.or(Some(now));
                face = Some(yaw_to(me, [you[0], you[2]]));
            }
        } else if let Some(kind) = kind.filter(|_| self.nav.as_ref().is_some_and(|n| n.done)) {
            let cover_ms = self.tuned("clone.cover_ms").map_or(1500.0, |v| v / 1000.0);
            let high_m = self.tuned("clone.high_mm").map_or(1.5, |v| v / 1000.0 / 1000.0);
            let s = &mut self.npcs[i].spot;
            let at = s.spot.is_some_and(|p| js::hypot(p[0] - me[0], p[2] - me[2]) < 0.6 && (p[1] - me[1]).abs() < 0.4);
            if at && s.since.is_none() {
                s.since = Some(now);
            }
            let done = kind == SpotKind::Cover && at && now - s.since.unwrap_or(now) >= cover_ms;
            if (s.spot.is_none() && now - s.at >= SPOT_MS) || done {
                s.at = now;
                s.since = None;
                let found = self.bow_spot(kind, me, you, max_drop, high_m);
                self.npcs[i].spot.spot = found;
            }
            if let Some(p) = self.npcs[i].spot.spot {
                goal = p;
                face = Some(yaw_to(me, [you[0], you[2]]));
            }
        }
        // (the keep's floors: up and down its stairs, one at a time)
        let goal = self.place.as_ref().and_then(|b| b.marks.leg(me, goal)).unwrap_or(goal);
        let mut r = self.route(i, me, goal, max_drop, now);
        if face.is_none() && r.routed && dist > 6.0 {
            if let Some(rg) = r.goal {
                face = Some(yaw_to(me, rg));
            }
        }
        if face.is_some() {
            r.face = face;
        }
        Some(r)
    }

    /// Nav.highGround / Nav.nextCover: the best place within reach by its way (Nav.spot), or none.
    fn bow_spot(&self, kind: SpotKind, me: [f64; 3], you: [f64; 3], max_drop: f64, high_m: f64) -> Option<[f64; 3]> {
        let b = self.place.as_ref()?;
        let navm = self.nav.as_ref().filter(|n| n.done)?;
        let max_cost = if kind == SpotKind::High { 35.0 } else { 10.0 };
        let mut out = Vec::new();
        if !navm.reachable(&mut self.nav_scratch.borrow_mut(), me, max_cost, max_drop, 12000.0, None, &mut out) {
            return None;
        }
        let d_now = js::hypot(me[0] - you[0], me[2] - you[2]);
        let (near, far) = (5.0, 18.0);
        let mid = (near + far) / 2.0;
        // Score the reachable nodes first. A ray can span many columns of the
        // place, and once a spot works no lower score can change the answer.
        // Reuse the path cost column for the score, keeping traversal order.
        out.retain_mut(|(node, score)| {
            let n = navm.node_xyz(*node);
            let d = js::hypot(n[0] - you[0], n[2] - you[2]);
            let g = *score;
            *score = match kind {
                SpotKind::Vantage => return false,
                SpotKind::High => {
                    let up = n[1] - you[1];
                    if up < high_m || d < near || d > far {
                        return false;
                    }
                    up - 0.15 * g - 0.1 * (d - mid).abs()
                }
                SpotKind::Cover => {
                    if d > d_now - 1.5 || d < 2.0 {
                        return false;
                    }
                    -d - 0.3 * g
                }
            };
            *score > f64::NEG_INFINITY
        });
        // A stable sort preserves the old strict > tie break (including ±0).
        // The comparison above excluded NaNs.
        out.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        out.into_iter().map(|(node, _)| navm.node_xyz(node)).find(|n| match kind {
            SpotKind::High | SpotKind::Vantage => b.segment([n[0], n[1] + 1.5, n[2]], [you[0], you[1] + 1.4, you[2]]).is_none(),
            SpotKind::Cover => {
                let eye = [you[0], you[1] + 1.6, you[2]];
                [1.3, 1.65].iter().all(|h| b.segment(eye, [n[0], n[1] + h, n[2]]).is_some())
            }
        })
    }

    /// What a metre of way weighs at a place (Nav's weigh: the hazard
    /// zones' danger and the footing's, WeatherMind.cost).
    fn weigh(&self, me: [f64; 3]) -> impl Fn(f64, f64, f64) -> f64 + '_ {
        let foot = self.tuned("clone.footing_pm").map_or(1.0, |v| v / 1000.0 / 1000.0);
        let slip = self.tuned("clone.slip_cost").map_or(2.0, |v| v / 1000.0);
        let on = std::env::var("BOTS_NOFOOT").is_err() && self.tuned("clone.weather").is_none_or(|v| v / 1000.0 > 0.0) && foot > 0.0;
        move |x, y, z| {
            let mut d = 0.0;
            // TODO(6e): the hazard zones' danger (Shellshock has none)
            if on && (x - me[0]).abs() <= FOOT_NEAR && (z - me[2]).abs() <= FOOT_NEAR {
                // (cloneFooting: a cell's worked out at most FOOT_PER_FRAME new
                // a bot's frame, kept FOOT_KEEP_MS)
                let key = (js::round(x * 2.0) as i64, js::round(z * 2.0) as i64, js::round(y * 4.0) as i64);
                let t = self.last;
                let mut cache = self.foot_cache.borrow_mut();
                let c = cache.get(&key).copied();
                d += match c {
                    Some((v, at)) if t - at < FOOT_KEEP_MS => v,
                    _ if self.foot_new.get() >= FOOT_PER_FRAME => c.map_or(0.0, |c| c.0),
                    _ => {
                        self.foot_new.set(self.foot_new.get() + 1);
                        let grip = self.grip_at([x, y, z]);
                        let v = clash_core::weather_mind::cost(1.0, 0.0, grip, false, slip, foot);
                        if cache.len() > FOOT_MOST {
                            cache.clear();
                        }
                        cache.insert(key, (v, t));
                        v
                    }
                };
            }
            d
        }
    }

    /// Nav.route(r, nav, pos, goal, opts, now)
    fn route(&mut self, i: usize, pos: [f64; 3], goal: [f64; 3], max_drop: f64, now: f64) -> Routed {
        let mut direct = Routed { goal: Some([goal[0], goal[2]]), jump: false, routed: false, face: None };
        let lethal = self.lethal_m();
        let mut r = std::mem::take(&mut self.npcs[i].router);
        let Some(b) = self.place.as_ref() else {
            self.npcs[i].router = r;
            return direct;
        };
        // (2026-12-21) with no way found it walks straight at its goal: not
        // off a deadly drop (Shellshock's bots walked off the wheel's edge)
        if deadly_ahead(&b.core, pos, [goal[0], goal[2]], self.move_c.STEP, lethal) {
            direct.goal = None;
        }
        let out = {
            let (step, height) = (self.move_c.STEP, self.move_c.HEIGHT);
            let weigh = self.weigh(pos);
            let mut w1 = |x, y, z| weigh(x, y, z);
            let mut w2 = |x, y, z| weigh(x, y, z);
            let far = js::hypot(goal[0] - pos[0], goal[2] - pos[2]);
            let foot_on = true;
            let mut clear = |a: [f64; 3], c: [f64; 3], hull: f64| {
                nav::clear(&b.core, a, c, step, height, hull, None, if foot_on { Some(&mut w1 as &mut dyn FnMut(f64, f64, f64) -> f64) } else { None })
            };
            (|| {
                // (a goal on another storey is not walked at, over or under it)
                if far < DIRECT && !((goal[1] - pos[1]).abs() > DIRECT_UP) && clear(pos, goal, nav::LINE_HULL) {
                    r.way = None;
                    r.direct = true;
                    return direct;
                }
                let Some(navm) = self.nav.as_ref().filter(|n| n.done) else { return direct };
                let moved = r.goal.is_none_or(|rg| js::hypot(rg[0] - goal[0], rg[2] - goal[2]) > GOAL_MOVED);
                // (with no way there is none to stray from: looked for again as
                // it falls due, not every beat)
                let mut stray = r.way.is_some();
                if let Some(w) = r.way.as_ref() {
                    for q in r.at.saturating_sub(1)..w.len().min(r.at + 3) {
                        if js::hypot(w[q].at[0] - pos[0], w[q].at[2] - pos[2]) < STRAY {
                            stray = false;
                        }
                    }
                }
                let due = now - r.found_at >= REFIND_MS;
                if ((r.way.is_none() || moved) && due) || stray || max_drop != r.max_drop || now - r.found_at >= REPATH_MS {
                    let mut way = Vec::new();
                    let found = navm.find(&mut self.nav_scratch.borrow_mut(), pos, goal, max_drop, 20000.0, Some(&mut w2), &mut way);
                    r.at = 1;
                    r.goal = Some(goal);
                    r.found_at = now;
                    r.max_drop = max_drop;
                    r.direct = false;
                    if !found || way.len() < 2 {
                        r.way = None;
                        return direct;
                    }
                    r.way = Some(way);
                }
                let Some(w) = r.way.as_ref() else { return direct };
                let mut near = r.at;
                let mut nd = f64::INFINITY;
                for q in r.at..w.len().min(r.at + LOOK) {
                    if q > r.at && (w[q].kind != WALK || (w[q].at[1] - w[q - 1].at[1]).abs() > 0.1) {
                        break;
                    }
                    let dq = js::hypot(w[q].at[0] - pos[0], w[q].at[2] - pos[2]);
                    if dq < nd && (w[q].at[1] - pos[1]).abs() <= step + 0.1 {
                        nd = dq;
                        near = q;
                    }
                }
                r.at = r.at.max(near.min(w.len() - 1));
                let arrive = |q: usize| if q + 1 < w.len() && ((w[q + 1].at[1] - w[q].at[1]).abs() > 0.1 || w[q + 1].kind != WALK) { ARRIVE_TIGHT } else { ARRIVE };
                while r.at < w.len() - 1 && js::hypot(w[r.at].at[0] - pos[0], w[r.at].at[2] - pos[2]) < arrive(r.at) && (w[r.at].at[1] - pos[1]).abs() <= step + 0.1 {
                    r.at += 1;
                }
                let next = w[r.at];
                if next.kind == JUMP {
                    let edge = js::hypot(next.at[0] - pos[0], next.at[2] - pos[2]);
                    return Routed { goal: Some([next.at[0], next.at[2]]), jump: edge < EDGE && pos[1] < next.at[1] - step, routed: true, face: None };
                }
                let mut k = r.at;
                for q in r.at + 1..w.len().min(r.at + LOOK) {
                    if w[q].kind != WALK {
                        break;
                    }
                    if !clear(pos, w[q].at, HULL) {
                        break;
                    }
                    k = q;
                }
                let last = k == w.len() - 1;
                Routed { goal: Some(if last { [goal[0], goal[2]] } else { [w[k].at[0], w[k].at[2]] }), jump: false, routed: true, face: None }
            })()
        };
        self.npcs[i].router = r;
        out
    }

    /// tellPoise(id, p, { swing, dash, low }, now)
    fn tell_poise(&mut self, id: i64, p: [f64; 3], swinging: bool, dash: bool, low: bool, now: f64) {
        if !self.open {
            return;
        }
        let was = self.poise_sent.get(&id).copied();
        let dt = was.map_or(0.0, |w| (now - w.t) / 1000.0);
        let speed = match was {
            Some(w) if dt > 0.0 => js::hypot(p[0] - w.p[0], p[2] - w.p[2]) / dt,
            _ => 0.0,
        };
        let grip = js::round(js::max(0.0, js::min(1.0, self.grip_at(p))) * 20.0) * 50.0;
        let flags = i64::from(swinging) | if speed > POISE_STEP { 2 } else { 0 } | if dash { 4 } else { 0 } | if low { 8 } else { 0 };
        let mut next = was.unwrap_or(Poise { grip: -1.0, flags: -1, at: f64::NEG_INFINITY, p, t: now });
        next.p = p;
        next.t = now;
        self.poise_sent.insert(id, next);
        if (next.grip == grip && next.flags == flags) || now - next.at < POISE_MS {
            return;
        }
        if self.send(&format!("poise {id} {} {flags}", js::show(grip))) {
            let e = self.poise_sent.get_mut(&id).unwrap();
            e.grip = grip;
            e.flags = flags;
            e.at = now;
        }
    }

    /// npcPose for driven bot `i` (its step, lines, legs posed, root).
    pub fn npc_pose(&mut self, i: usize, now: f64) {
        let id = self.npcs[i].id;
        if self.npcs[i].puppet || !self.sets.contains(&id) || self.rig.is_none() {
            return;
        }
        let dt = js::min(0.1, self.frame_ms / 1000.0);
        let decision = self.npcs[i].decision.clone();
        let fighting = true;
        let locked = self.npcs[i].f.locked;
        // its state on the ground by the player's rule (Down): up whenever
        // it can, a crawl when it cannot and wants to go somewhere; asked to
        // roll, it lies down (crouch and a dash) and then rolls
        let legs_posture = self.posture_for(i);
        {
            let roll_ask = fighting && !locked && decision.get("roll").truthy();
            let g = decision.get("goal");
            let p = self.npcs[i].state.pos;
            let goes = fighting && g.truthy() && js::hypot(g.n(0) - p[0], g.n(1) - p[2]) > 0.3;
            let d = self.npcs[i].down;
            let y = self.npcs[i].state.yaw;
            let roll_due = roll_ask && !(down::rolling(&d) || d.state == down::LIMP);
            let ask = DownAsk { moves: Box::new(move |a: &down::Able| !locked && !roll_ask && (a.rise || goes)), crouch: roll_due && d.state < down::LIMP, dash_dir: roll_due.then(|| [y.cos(), -y.sin()]) };
            self.down_frame(i, if locked { clone::CRUMPLED } else { legs_posture }, ask, now);
        }
        let posture = if locked { clone::CRUMPLED } else { self.npcs[i].down.state };
        let burden = self.burden_of(id, now);
        let walk_k = self.knobs.m("walk") * burden.step;
        let run_k = self.knobs.clone_run_speed.unwrap_or(6.0) * burden.step;
        let woozy = self.woozy_of(id, now);
        let legs = self.npcs[i].legs;
        let wk = self.knobs.wind.clone();
        let ck = self.knobs.crouch;
        let leg_pm = self.tuning.get("lodged.leg_pm").copied().filter(|v| v.is_finite()).unwrap_or(600.0);
        let n = &self.npcs[i];
        let runs = fighting && (decision.get("run").truthy() || self.bound_for_nest(i)) && !super::wind::gasping(&n.wind, now) && run_k > walk_k && !(woozy > 0.0) && !(legs > 0);
        let pace = decision.get("pace");
        let walk00 = if runs {
            walk_k + (run_k - walk_k) * super::wind::strength(&n.wind, now, &wk)
        } else if pace.finite() {
            js::min(walk_k, pace.num())
        } else {
            walk_k
        }; // TODO: coldPace
        let walk0w = if woozy > 0.0 { js::min(walk00, walk_k * (1.0 - (1.0 - 0.55) * js::min(1.0, woozy))) } else { walk00 };
        let walk0 = if legs > 0 { js::min(walk0w, walk_k * leg_pm / 1000.0 * if legs >= 2 { 0.5 } else { 1.0 }) } else { walk0w };
        let walk1 = if n.crouch.1 > 0.0 || super::guard::opened(&n.guard, now) { js::min(walk0, ck.speed) } else { walk0 };
        // Live.wary: near its foe's live blade, held where it would walk onto it, it creeps and does not dash in
        let aid = (self.tuning.get("clone.aid").copied().filter(|v| v.is_finite()).unwrap_or(0.0) / 1000.0).round() as i64;
        let foe_blade = n.foe.and_then(|f| self.npcs.iter().find(|m| m.id == f)).and_then(|m| m.live_tracker.prev.as_ref()).map(|p| &p.0);
        let g = decision.get("goal");
        let wary = fighting && aid != 2 && super::live::wary(n.state.pos, foe_blade, super::live::BODY_REACH, g.truthy().then(|| [g.n(0), 0.0, g.n(1)]));
        let walk = if wary { js::min(walk1, super::live::CREEP) } else { walk1 };
        let order = n.dash_order.filter(|o| !(wary && o.toward)).map(|o| clone::Order { dash: o.dash, boost_scale: Some(o.boost_scale), down: o.down, toward: o.toward });
        let clone_from = n.state.pos;
        // placeShove: a blow stopped on its guard pushes it back
        let prev = now - self.frame_ms;
        let give_ms = self.tuned("clash.give_ms").map_or(250.0, |v| js::max(0.0, v / 1000.0));
        let push = super::guard::push_step(&mut self.npcs[i].guard, prev, now, give_ms);
        self.place_shove(i, push);
        let routed = if fighting && decision.get("goal").truthy() { self.clone_goal(i, &decision, now) } else { None };
        let sensed_pos = {
            let s = &self.npcs[i].sensed;
            if fighting && s.truthy() {
                let p = s.get("other").get("pos");
                Some([p.n(0), p.n(1), p.n(2)])
            } else {
                None
            }
        };
        let player = sensed_pos.unwrap_or_else(|| self.you_pos(i));
        let planted = self.npcs[i].f.step_back.is_some();
        let goal = match routed {
            _ if planted => None,
            Some(r) => r.goal,
            None => {
                let g = decision.get("goal");
                g.truthy().then(|| [g.n(0), g.n(1)])
            }
        };
        let face = routed.and_then(|r| r.face).or_else(|| {
            let f = decision.get("face");
            f.finite().then(|| f.num())
        });
        let over_turn = self.tuned("cam.over_turn").map_or(540.0, |v| v / 1000.0);
        let crawl = self.tuned("crawl.speed_mm_s").map_or(0.25, |v| v / 1e6);
        let knobs = clone::Knobs { evade: false, range: 0.0, goal: Some(goal), face, walk: Some(walk), turn: if self.npcs[i].f.swing.is_some() { None } else { Some(over_turn * std::f64::consts::PI / 180.0) }, crawl: Some(crawl) };
        let place = self.place.as_ref();
        let n = &mut self.npcs[i];
        let moved = clone::step(&mut n.state, dt, Some(player), posture, &knobs, None, order.as_ref(), &self.move_c, place);
        // placeClone: Nav.stepBody on the core's walk
        self.place_clone(i, clone_from, dt, routed.is_some_and(|r| r.jump));
        // its landing by the player's rule (landed); TODO: sendWet, sendHeat
        self.landed(i, now);
        let (pos, dashing, low) = {
            let n = &self.npcs[i];
            (n.state.pos, n.state.dash.is_some(), n.crouch.1 > 0.0)
        };
        let swinging = self.npcs[i].f.swing.as_ref().is_some_and(|s| matches!(clash_core::attack::phase(&s.s, now).stage, clash_core::attack::Stage::Windup | clash_core::attack::Stage::Hold | clash_core::attack::Stage::Active));
        self.tell_poise(id, pos, swinging, dashing, low, now);
        let dash_cost = burden.dash_cost;
        let n = &mut self.npcs[i];
        n.dash_order = None;
        n.ran = runs && moved.speed > walk_k + 0.05;
        n.paid = Some(super::wind::paid(&mut n.wind, n.state.dashes as f64, 0.0, n.paid, now, &wk, dash_cost));
        if n.state.dash.is_none() {
            super::wind::dash_ended(&mut n.wind, now, &wk);
        }
        // Crouch.dashFrame: the dash's duck, posed (along last frame's travel)
        {
            let depth = self.tuning.get("dash.drop_mm").copied().filter(|v| v.is_finite()).map_or(DASH_DROP, |v| js::max(0.0, v / 1000.0));
            let total = self.move_c.BOOST_MS;
            let n = &mut self.npcs[i];
            n.dash_drop = dash_frame(n.dash_drop, n.state.dash.as_ref().map(|d| d.elapsed), total, depth, n.pose.travel, dt * 1000.0);
        }
        let n = &mut self.npcs[i];
        let boost_to = if n.state.dash.is_some() { 1.0 } else { 0.0 };
        let most = BOOST_RAMP * dt;
        n.pose.boost = if n.pose.boost < boost_to { js::min(boost_to, n.pose.boost + most) } else { js::max(boost_to, n.pose.boost - most) };
        n.pose.yaw = moved.yaw;
        n.pose.speed = moved.speed;
        n.pose.stride = n.state.stride;
        n.pose.travel = moved.travel;
        n.pose.t = now / 1000.0;
        // (its head turns toward its foe's: lookAt, from its head as last drawn)
        if fighting {
            self.npc_look(i);
        }
        let drawn = down::motion(&self.npcs[i].down);
        let span = down::span(&self.npcs[i].down).unwrap_or(0.0);
        let n = &mut self.npcs[i];
        // downAndLimp: how long it has been down and each part limp
        n.pose.down_for = if n.pose.down { (now - n.down_at) / 1000.0 } else { 0.0 };
        for k in 0..16 {
            n.pose.limp_for[k] = (now - n.limp_at[k]) / 1000.0;
        }
        // its legs posed (Motion.step, Motion.angles; TODO: crouch posed)
        if let (Some(m), Some(a)) = (self.motion.as_mut(), n.angles.as_mut()) {
            let p = &mut n.pose;
            m.step(&mut p.feet, js::max(0.0, p.speed), p.stride, p.travel, p.boost, dt);
            // its posture, blending (the stumble) from the pose last drawn
            if n.down_lay && self.rig.is_some() {
                // layFrom: a limp ended: down, eased from the ragdoll
                n.down_lay = false;
                if let Some(y) = n.rag.as_ref().map(|l| l.yaw).filter(|y| y.is_finite()) {
                    p.yaw = y;
                    n.state.yaw = y;
                }
                super::posture::lay(p, super::posture::fall_of_tilt(js::or0(a.pitch), js::or0(a.roll)), Some(a));
            }
            p.slope = slope_under(self.place.as_ref(), p, n.state.pos);
            super::posture::posture(p, drawn, dt, Some(a), span);
            let posing = super::posture::posing(p);
            let st = clash_core::motion::State {
                speed: js::max(0.0, p.speed),
                stride: p.stride,
                air: p.air,
                boost: p.boost,
                travel: p.travel,
                t: p.t,
                vy: p.vy,
                lame_leg: [!p.stand[0] && p.stand[1], !p.stand[1] && p.stand[0]],
                down: p.down,
                down_for: p.down_for,
                look_yaw: p.look_yaw,
                look_pitch: p.look_pitch,
                look_waist: f64::NAN,
                breath: p.breath.filter(|b| b[1] > 0.0 || b[2] > 0.0 || b[3] > 0.0),
                shiver: 0.0,
                limp: p.limp as i64,
                limp_for: (p.limp as i64 != 0).then(|| {
                    let mut v = vec![0.0; 32];
                    v[..16].copy_from_slice(&p.limp_for[..16]);
                    v
                }),
                dead: p.dead,
                // Crouch.posed(Crouch.lower(crouch drop, dash drop), swing, now)
                crouch: super::swing::crouch_posed(js::max(n.crouch.1, n.dash_drop), n.f.swing.as_ref().map(|s| &s.s), now),
                posing,
            };
            let feet = if p.feet.ready { Some(&p.feet) } else { None };
            m.angles(&st, feet, a);
            if posing {
                if let (Some(r), Some(c)) = (self.rig.as_ref(), self.posture_cache.as_ref()) {
                    super::posture::postured(r, c, p, a);
                }
            } else if a.pitch != 0.0 || a.roll != 0.0 {
                a.pitch = 0.0;
                a.roll = 0.0;
            }
        }
        // its arms: the carry (Clone.finish), the gun along its look (gunPose)
        self.npc_arms(i, now, dt);
        let n = &mut self.npcs[i];
        // Motion.root: drawn where its posture puts it
        let (pitch, roll, lift) = n.angles.as_ref().map_or((0.0, 0.0, 0.0), |a| (a.pitch, a.roll, a.lift));
        n.root = motion_root(n.state.pos, n.pose.yaw, pitch, roll, lift);
        // (limp, the ragdoll's pose in its place)
        let want = locked || down::limp(&self.npcs[i].down);
        self.limp_frame(i, want, dt, now);
        // the stance keeps the tilt of the posture it is settling into
        let n = &mut self.npcs[i];
        let (cp_to, cp_pitch, cp_roll) = n.pose.posture.as_ref().map_or((0, 0.0, 0.0), |p| (p.to, p.pitch, p.roll));
        n.state.pitch = if cp_to == 0 { 0.0 } else { js::or0(cp_pitch) };
        n.state.roll = if cp_to == 0 { 0.0 } else { js::or0(cp_roll) };
        if let Some(told) = clone::report(&n.state, now) {
            if self.send(&told) {
                clone::sent(&mut self.npcs[i].state, &told, now);
            }
        }
    }

    /// Down's knobs from the tuning.
    pub fn down_knobs(&self) -> down::Knobs {
        let mut k = down::Knobs::default();
        for key in ["down.lie_ms", "down.fall_ms", "rise.ms", "rise.wind_pm", "rise.most_pm", "rise.wind", "roll.ms", "roll.mm", "crawl.speed_mm_s"] {
            if let Some(v) = self.tuning.get(key) {
                k.knob(key, *v);
            }
        }
        k
    }

    /// postureFor(rec, entry, fallback): the posture its damage gives it
    /// (its caps and what is left of its legs), counting its legs again
    /// when its voxels changed.
    fn posture_for(&mut self, i: usize) -> i64 {
        let id = self.npcs[i].id;
        // (its cuttable entry made again from its voxels as they are now: Cut.rigid)
        if let (Some(mm), true) = (self.voxel_mm, self.vox.get(&id).is_some_and(|v| v.era != self.npcs[i].legs_of)) {
            let splits = self.splits();
            self.vox.get_mut(&id).unwrap().rigid(&splits, mm / 1000.0);
        }
        if let Some(v) = self.vox.get(&id) {
            if v.era != self.npcs[i].legs_of && self.rig.is_some() {
                let splits: Vec<(i64, f64)> = self.splits().iter().map(|s| (s.0 as i64, s.2)).collect();
                let ids: Option<Vec<String>> = self.rig.as_ref().map(|r| r.parts.iter().map(|p| p.id.clone()).collect());
                let legs = clone::legs(v.list.iter().filter(|x| x.1 != u16::MAX).map(|x| (i64::from(x.1), i64::from(x.3))), &splits, ids.as_deref());
                let era = v.era;
                // what it rests on (Motion.hull)
                let hull = match (self.rig.as_ref(), self.voxel_mm) {
                    (Some(r), mm) => super::posture::hull(r.bones.len(), v.body.count, &v.body.bone, &v.local, mm.unwrap_or(25.0) / 2000.0),
                    _ => None,
                };
                let n = &mut self.npcs[i];
                n.legs_left = Some(legs);
                n.legs_of = era;
                n.pose.hull = hull.map(std::sync::Arc::new);
            }
        }
        // the hands it can lean on (handWorks), which way a blow would fell it
        let works = [self.hand_works(i, 0), self.hand_works(i, 1)];
        let n = &mut self.npcs[i];
        n.pose.hands = works;
        n.pose.fall = super::blows::fall_of(n.flinch.as_ref()).into();
        let n = &mut self.npcs[i];
        match n.caps.as_ref().map(|c| c.caps) {
            Some(c) => {
                n.pose.lame = clone::lame_side(Some(c), n.legs_left.as_ref());
                clone::posture(Some(c), n.legs_left.as_ref())
            }
            None => n.state.posture,
        }
    }

    /// handWorks(rec, n): its hand free (fists worn: only the left) and its arm working.
    fn hand_works(&self, i: usize, side: usize) -> bool {
        let id = self.npcs[i].id;
        let wears = super::weapons::held(&self.holds, id).is_some_and(|h| {
            self.arms.as_ref().and_then(|ar| ar.row(&h.weapon)).is_some_and(|row| clash_core::attack::style(Some(&clash_core::attack::Row::from_val(row)), None) == clash_core::attack::Style::Fists)
        });
        let busy = if wears { side == 1 } else { super::weapons::items(&self.holds, id, self.arms.as_ref()).iter().any(|e| e.left == (side == 0)) };
        if busy {
            return false;
        }
        self.arm_works(i, side)
    }

    /// armWorks(rec, n): none of its arm's parts limp.
    fn arm_works(&self, i: usize, side: usize) -> bool {
        let Some(r) = self.rig.as_ref() else { return true };
        let s = if side == 0 { "left" } else { "right" };
        let limp = self.npcs[i].pose.limp as i64;
        for id in [format!("upper-{s}-arm"), format!("lower-{s}-arm"), format!("{s}-hand")] {
            if let Some(k) = r.part_index(&id) {
                if (limp >> k) & 1 == 1 {
                    return false;
                }
            }
        }
        true
    }

    /// towardLeft(bones, dir): whether `dir` is toward its own left, as last drawn.
    fn toward_left(&self, i: usize, dir: [f64; 2]) -> bool {
        let Some(r) = self.rig.as_ref() else { return false };
        let b = &self.npcs[i].bones;
        let (Some(l), Some(rt)) = (r.bone_index("upper-left-arm"), r.bone_index("upper-right-arm")) else { return false };
        if b.len() < 16 * (l.max(rt) + 1) {
            return false;
        }
        let g = |k: usize| f64::from(b[k]);
        (g(16 * l + 12) - g(16 * rt + 12)) * dir[0] + (g(16 * l + 14) - g(16 * rt + 14)) * dir[1] > 0.0
    }

    /// throwOf(t, bones): the ragdoll's start for Down's throw.
    fn throw_of(&self, i: usize, kind: down::ThrowKind, dir: [f64; 2]) -> [f64; 6] {
        let n0 = js::hypot(dir[0], dir[1]);
        let n0 = if n0 == 0.0 || n0.is_nan() { 1.0 } else { n0 };
        let (dx, dz) = (dir[0] / n0, dir[1] / n0);
        if kind == down::ThrowKind::Lie {
            return [dx * LIE_PUSH, 0.0, dz * LIE_PUSH, dz * LIE_TIP, 0.0, -dx * LIE_TIP];
        }
        let (mut ax, mut az) = (0.0, 1.0);
        if let Some(r) = self.rig.as_ref() {
            let b = &self.npcs[i].bones;
            if let (Some(h), Some(hd)) = (r.bone_index("hips"), r.bone_index("head")) {
                if b.len() >= 16 * (h.max(hd) + 1) {
                    ax = f64::from(b[16 * hd + 12]) - f64::from(b[16 * h + 12]);
                    az = f64::from(b[16 * hd + 14]) - f64::from(b[16 * h + 14]);
                    let l = js::hypot(ax, az);
                    let l = if l == 0.0 || l.is_nan() { 1.0 } else { l };
                    ax /= l;
                    az /= l;
                }
            }
        }
        let along = dx * ax + dz * az;
        let (mut sx, mut sz) = (dx - along * ax, dz - along * az);
        let sl = js::hypot(sx, sz);
        if sl < 1e-3 {
            sx = -az;
            sz = ax;
        } else {
            sx /= sl;
            sz /= sl;
        }
        let k = self.down_knobs();
        let secs = js::max(0.1, k.roll_ms / 1000.0);
        let (v, spin) = (k.roll_m / secs, std::f64::consts::PI / secs);
        [sx * v, 0.5, sz * v, sz * spin, 0.0, -sx * spin]
    }

    /// downFrame(id, legs, ask, rec, w, lastBones, now): its state on the
    /// ground this frame; pays what it spends, keeps the throw and the lay.
    fn down_frame(&mut self, i: usize, legs: i64, ask: DownAsk, now: f64) -> down::Out {
        let arms = [self.arm_works(i, 0), self.arm_works(i, 1)];
        let stands = self.npcs[i].pose.stand;
        let able = down::able(legs.min(down::DRAGGING), arms, stands);
        let dash = ask.dash_dir.map(|d0| {
            let (mut dir, mut left) = (d0, self.toward_left(i, d0));
            if !able.roll[if left { 0 } else { 1 }] && able.roll[if left { 1 } else { 0 }] {
                dir = [-dir[0], -dir[1]];
                left = !left;
            }
            down::Dash { dir, left }
        });
        let id = self.npcs[i].id;
        let woozy = self.woozy_of(id, now);
        let wk = self.knobs.wind.clone();
        let k = self.down_knobs();
        let n = &mut self.npcs[i];
        let gasp = super::wind::gasping(&n.wind, now) || woozy > 0.0;
        let hit = n.down_hit > n.down.since;
        let fell = std::mem::take(&mut n.down_fell);
        let moves = (ask.moves)(&able);
        let c = down::Ask { legs, fell, moves, crouch: ask.crouch, dash, able, wind_ok: n.wind.wind > 0.0 && !super::wind::gasping(&n.wind, now), hurt: self.pain.wear(id, now, &super::pain::Knobs::of(&self.tuning)), gasp, hit };
        let o = down::step(&mut n.down, &c, &k, now);
        if let Some(sp) = o.spend {
            let cost = if sp == down::Spend::Dash { super::wind::cost(super::wind::Cost::Dash(1.0), &wk) } else { k.rise_wind };
            super::wind::spend(&mut n.wind, cost, now, &wk, false);
        }
        if let Some((kind, dir)) = o.throw {
            let t = self.throw_of(i, kind, dir);
            self.npcs[i].down_throw = Some(t);
        }
        if o.lay {
            self.npcs[i].down_lay = true;
        }
        o
    }

    /// landed(body, s, p, grounded, pushing, stands, poseOf): its fall
    /// tracker; a landing worth it that was bad (off
    /// its feet, or past what its legs give) leaves it limp a while (Down).
    fn landed(&mut self, i: usize, now: f64) {
        let step = self.move_c.STEP;
        let give = self.tuning.get("fall.give_mm").map(|v| v / 1e6);
        let n = &mut self.npcs[i];
        let y = n.state.pos[1];
        if n.rag.is_some() {
            down::fall_step(&mut n.fall, y, true, false);
            return;
        }
        let pushing = n.guard.push.is_some();
        let l = down::fall_step(&mut n.fall, y, !n.walker.air, pushing);
        if !down::worth(l.as_ref(), step) || self.rig.is_none() {
            return;
        }
        // (the server judges a walker's fall from its stances: no line;
        // fall.check's `fallcheck` is a testing aid, not sent)
        let l = l.unwrap();
        let feet = self.npcs[i].clone_stands && !l.pushed;
        let n = &mut self.npcs[i];
        n.down_hit = now;
        if !feet || give.is_some_and(|g| g.is_finite() && l.drop > g) {
            n.down_fell = true;
        }
    }

    /// limpFrame(id, want, p, s, angles, root, entry, lastBones, vel, dt,
    /// now): a living body gone limp is a ragdoll of its own voxels, made
    /// where it was last drawn, moving on with its speed; its pose then the
    /// ragdoll's, its place moved under it, its landings `fall` lines.
    fn limp_frame(&mut self, i: usize, want: bool, dt: f64, now: f64) -> bool {
        let id = self.npcs[i].id;
        if !want {
            self.npcs[i].rag = None;
            return false;
        }
        let (Some(rig), Some(mm)) = (self.rig.as_ref(), self.voxel_mm) else { return false };
        let Some(v) = self.vox.get(&id) else { return false };
        let n = &self.npcs[i];
        if v.body.count == 0 || n.bones.is_empty() || v.local.len() < 3 * v.body.count {
            return false;
        }
        let metres = mm / 1000.0;
        let era = v.era;
        let rk = self.rag_knobs();
        let gravity = self.move_c.sv_gravity;
        let density = self.density.get(&id).map(|d| *d as f64);
        let vel = match (n.was, dt > 0.0) {
            (Some(w), true) => [(n.state.pos[0] - w[0]) / dt, (n.state.pos[1] - w[1]) / dt, (n.state.pos[2] - w[2]) / dt],
            _ => [0.0; 3],
        };
        let n = &mut self.npcs[i];
        if n.rag.as_ref().is_none_or(|l| l.era != era) {
            // (made again when its voxels change: from where it lies, moving on)
            let mut from = n.bones.clone();
            if let Some(l) = n.rag.as_ref() {
                super::ragdoll::bones(&l.rd, &mut from);
            }
            let Some(mut rd) = super::ragdoll::make(rig, &v.body.bone, &v.local, metres / 2.0, &from, density, Some(metres)) else { return false };
            let thrown = n.down_throw.take();
            let old = n.rag.take();
            if old.is_some() {
                super::ragdoll::wake(&mut rd);
            } else {
                super::ragdoll::start(&mut rd, thrown.unwrap_or([vel[0], vel[1], vel[2], 0.0, 0.0, 0.0]));
            }
            n.rag = Some(Limp { rd, era, last_land: old.as_ref().map_or(f64::NEG_INFINITY, |l| l.last_land), yaw: old.as_ref().map_or(n.pose.yaw, |l| l.yaw) });
        } else if let Some(t) = n.down_throw.take() {
            // (a roll begun before the last limp's ragdoll was let go)
            super::ragdoll::start(&mut n.rag.as_mut().unwrap().rd, t);
        }
        let rolling = down::rolling(&n.down);
        let Some(place) = self.place.as_ref() else { return false };
        let n = &mut self.npcs[i];
        let l = n.rag.as_mut().unwrap();
        if l.rd.asleep && rolling {
            super::ragdoll::wake(&mut l.rd);
        }
        let out = super::ragdoll::step(&mut l.rd, dt, gravity, place, &rk);
        let ints = super::ragdoll::pose(&l.rd, rig, None);
        let mut line = None;
        if out.blow.is_some() && !(now - l.last_land < rk.land_ms) {
            // a landing: its top the lowest point now plus how far its mass centre fell since the last
            l.last_land = now;
            let c = super::ragdoll::centre(&l.rd);
            let top = super::ragdoll::lowest(&l.rd) + js::max(0.0, l.rd.top - c[1]);
            l.rd.top = c[1];
            let words: Vec<String> = ints.iter().map(|v| js::show(*v)).collect();
            line = Some(format!("fall {id} {} 0 {}", js::show(js::round(top * 1000.0)), words.join(" ")));
        }
        // Pieces.pose(rig, ints): its angles and root
        let root_pos = [ints[0] / 1000.0, ints[1] / 1000.0, ints[2] / 1000.0];
        let (ryaw, rpitch, rroll) = (ints[3] / 1000.0, ints[5] / 1000.0, ints[6] / 1000.0);
        let a = n.angles.get_or_insert_with(|| rig.zero());
        let mut at = 7;
        for (key, cnt) in super::cut::JOINT_ORDER {
            if let Some(j) = rig.joint_index(key) {
                for d in 0..cnt {
                    if d < rig.joints[j].dofs.len() {
                        a.v[j][d] = js::or0(ints[at + d]) / 100.0;
                    }
                }
            }
            at += cnt;
        }
        a.lift = 0.0;
        a.pitch = rpitch;
        a.roll = rroll;
        // its feet under its hips: its place moved so its posture's root would be the ragdoll's
        // (stuck in walls: carried against the place, Move.carry)
        let lr = motion_root(n.state.pos, n.pose.yaw, rpitch, rroll, 0.0);
        let height = self.move_c.HEIGHT;
        move_carry(&mut n.state.pos, root_pos[0] - lr.pos[0], root_pos[2] - lr.pos[2], height, self.place.as_ref());
        n.root = Root { pos: root_pos, yaw: ryaw, pitch: rpitch, roll: rroll, lift: 0.0 };
        n.rag.as_mut().unwrap().yaw = ryaw;
        if let Some(l) = line {
            self.send(&l);
        }
        true
    }

    /// Ragdoll's knobs from the tuning.
    pub fn rag_knobs(&self) -> super::ragdoll::Knobs {
        let mut k = super::ragdoll::Knobs::default();
        for key in ["rag.blow_speed", "rag.land_ms", "rag.push_share", "rag.blow_share", "rag.awake_max", "rag.joint_damp", "rag.iterations", "rag.step_hz", "rag.water_drag", "rag.freeze_ms"] {
            if let Some(v) = self.tuning.get(key) {
                k.knob(key, *v);
            }
        }
        k
    }

    /// walkerPushes(dt): where each walker was (TODO: Pieces.nudge, the
    /// ragdolls on the floor pushed out of its way).
    pub fn walker_pushes(&mut self, _dt: f64) {
        for i in 0..self.npcs.len() {
            let id = self.npcs[i].id;
            let p = self.sets.contains(&id).then(|| self.npcs[i].state.pos);
            self.npcs[i].was = p;
        }
    }

    /// massKg(id): its build, all it carries and wears at full weight.
    fn mass_kg(&self, id: i64) -> f64 {
        let body = self.figures.get(&id).map(|f| f.weight as f64).filter(|w| *w > 0.0).unwrap_or(movement::DEFAULT_BODY_G);
        let held = self.arms.as_ref().and_then(|a| super::weapons::carried(a, &self.weps, &self.holds, id)).unwrap_or(0.0);
        // armourBurden at armour.burden_pm 1000: the armour's own weight (no rain soaks a bot's cloth)
        let worn = self.armour_sum(id);
        let gpm = self.tv("gear.burden_pm", 250.0);
        let gear = if gpm > 0.0 { (self.gear_burden(id) * 1000.0) / gpm } else { 0.0 };
        (body + held + worn + gear) / 1000.0
    }

    /// solidBodies(dt): every standing body solid to every other (Move.part).
    pub fn solid_bodies(&mut self, dt: f64) {
        let radius = self.tv("body.radius_mm", 250.0) / 1000.0;
        let ease = self.tv("body.ease_mm_s", 1500.0) / 1000.0;
        struct B {
            i: usize,
            id: i64,
            h: f64,
            r: f64,
            heft: f64,
            moves: bool,
        }
        let mut bs = Vec::new();
        for i in 0..self.npcs.len() {
            let n = &self.npcs[i];
            let id = n.id;
            if !self.sets.contains(&id) || self.deaths.contains_key(&id) || n.f.locked {
                continue;
            }
            if if n.puppet { !n.state.known } else { n.top.is_none() } {
                continue; // TODO(6e): lying
            }
            let h = if n.puppet { self.move_c.HEIGHT } else { js::max(0.5, n.top.unwrap()) };
            let moves = !n.puppet;
            let legs = match n.caps.as_ref().map(|c| c.caps) {
                None => 2.0,
                Some(c) => (((c >> 2) & 1) + ((c >> 3) & 1)) as f64,
            };
            let p = n.state.pos;
            let weight = self.figures.get(&id).map(|f| f.weight as f64);
            let muscle = self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64);
            // (its heft is asked for only when two meet: worked out here, it is pure)
            let kg = self.mass_kg(id);
            let heft = movement::heft(Some(kg), Some(legs), Some(muscle), Some(self.grip_at(p)));
            bs.push(B { i, id, h, r: movement::body_radius(weight, radius), heft, moves });
        }
        if bs.len() > 1 {
            let place = self.place.as_ref();
            let (lift, height_hull) = (self.move_c.STEP, HULL);
            let mut list: Vec<movement::Solid> = bs
                .iter()
                .map(|b| {
                    let h = b.h;
                    movement::Solid {
                        p: self.npcs[b.i].state.pos,
                        r: b.r,
                        h,
                        heft: movement::Heft::Known(b.heft),
                        moves: b.moves,
                        was: self.part_was.get(&b.id).copied(),
                        fits: place.map(|pl| Box::new(move |q: [f64; 3]| !pl.hits([q[0], q[1] + lift, q[2]], h - lift, height_hull)) as Box<dyn Fn([f64; 3]) -> bool>),
                    }
                })
                .collect();
            movement::part(&mut list, dt, Some(ease), None);
            let ps: Vec<[f64; 3]> = list.iter().map(|s| s.p).collect();
            drop(list);
            for (b, p) in bs.iter().zip(ps) {
                self.npcs[b.i].state.pos = p;
            }
        }
        self.part_was.clear();
        for b in &bs {
            self.part_was.insert(b.id, self.npcs[b.i].state.pos);
        }
    }

    /// placeShove(p, null, step, Clone.LIMIT)
    fn place_shove(&mut self, i: usize, d: [f64; 2]) {
        if d == [0.0, 0.0] {
            return;
        }
        let place = self.place.as_ref();
        let limit = clone::limit(place);
        let z_more = place.map_or(0.0, |b| b.z_more);
        let (step, height) = (self.move_c.STEP, self.move_c.HEIGHT);
        let p = &mut self.npcs[i].state.pos;
        let was = *p;
        for (k, by) in [(0, d[0]), (2, d[1])] {
            let lim = limit + if k == 2 { z_more } else { 0.0 };
            p[k] = js::max(-lim, js::min(lim, p[k] + by));
        }
        if let Some(b) = place {
            let inside = |q: [f64; 3]| b.hits([q[0], q[1] + step, q[2]], height - step, HULL);
            if inside(*p) && !inside(was) {
                p[0] = was[0];
                p[2] = was[2];
            }
        }
    }

    /// placeClone(from, dt, jump): Nav.stepBody with what is at its feet.
    fn place_clone(&mut self, i: usize, from: [f64; 3], dt: f64, jump: bool) {
        let Some(b) = self.place.as_ref() else { return };
        let id = self.npcs[i].id;
        let mc = &self.move_c;
        let n = &self.npcs[i];
        let air = n.walker.air;
        let hold = if !air { self.grip_at(from) } else { 1.0 };
        let kg = self.figures.get(&id).map(|f| f.weight as f64).filter(|w| *w > 0.0).unwrap_or(76705.0) / 1000.0;
        let nudge = if n.pose.down || n.pose.dead { None } else { self.gale.nudge(self.sky.as_ref(), from, kg, &self.gale_knobs) };
        let at = clash_core::walk::Ground { wet: None, snow_drag: None, hold, nudge, moves: true, sv_accelerate: mc.sv_accelerate, sv_maxspeed: mc.sv_maxspeed, push_drag: mc.PUSH_DRAG };
        let o = clash_core::walk::Frame { hull: HULL, height: mc.HEIGHT, step: mc.STEP, gravity: mc.sv_gravity, jump_speed: mc.JUMP_SPEED };
        let mut s = clash_core::walk::Walker { pos: n.state.pos, vy: n.walker.vy, air, swim: n.walker.swim, slide: n.walker.slide, shove: n.walker.shove };
        let p = clash_core::walk::step_body(&b.core, &mut s, from, dt, jump, &o, &at);
        let n = &mut self.npcs[i];
        n.state.pos = p;
        n.walker.vy = s.vy;
        n.walker.air = s.air;
        n.walker.swim = s.swim;
        n.walker.slide = s.slide;
        n.walker.shove = s.shove;
    }

    /// liveFrame(f, now, dt), each bot's: its live weapon as drawn this
    /// frame: gravity's pull on it next frame (L.elev) and the walls and
    /// floor near it (liveWalls: L.wall for next frame's hold, a meeting's
    /// `stone` line). TODO(6e): live contacts with the other body (`live`
    /// lines), stuck points (stuckBy), snowSweep.
    pub fn live_frame(&mut self, now: f64, dt: f64) {
        if self.rig.is_none() {
            return;
        }
        let gap = self.tuning.get("wall.live_ms").copied().filter(|v| v.is_finite()).unwrap_or(250.0);
        for i in 0..self.npcs.len() {
            if self.npcs[i].live.is_none() || self.npcs[i].bones.is_empty() || self.npcs[i].f.swing.is_some() {
                self.live_contact(i, None, now, dt);
                continue;
            }
            let r = self.rig.as_ref().unwrap();
            let n = &self.npcs[i];
            let l = n.live.as_ref().unwrap();
            let Some(m) = self.motion.as_mut() else { return };
            let row = clash_core::attack::Row::from_val(&l.row);
            let (base, tip) = m.attack().blade(&n.bones, &row, l.left);
            let d = [tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]];
            let len = js::hypot(js::hypot(d[0], d[1]), d[2]);
            if !(len > 0.0) {
                self.live_contact(i, None, now, dt);
                continue;
            }
            let axis = d.map(|x| x / len);
            let blade = super::live::Blade { base, tip };
            let n = &self.npcs[i];
            let l = n.live.as_ref().unwrap();
            // (the shoulder of the arm that carries it)
            let sh = r.core.side[if l.left { 0 } else { 1 }].arm.and_then(|j| r.core.joint_part[j]).filter(|&p| n.bones.len() >= 16 * p + 15).map(|p| [n.bones[16 * p + 12] as f64, n.bones[16 * p + 13] as f64, n.bones[16 * p + 14] as f64]);
            // (page quirk, kept for like-for-like: liveFrame runs outside
            // drive(), so bodyAt() is npc 0's place, whoever's weapon it is)
            let pos = self.npcs.first().map_or(n.state.pos, |m| m.state.pos);
            let id = n.id;
            let place = self.place.as_ref();
            let n = &mut self.npcs[i];
            let l = n.live.as_mut().unwrap();
            l.elev = js::asin(js::max(-1.0, js::min(1.0, axis[1])));
            // liveWalls
            let vel = match l.prev_tip {
                Some(pt) if dt > 0.0 => [0, 1, 2].map(|k| (tip[k] - pt[k]) / dt),
                _ => [0.0; 3],
            };
            let before = l.vel.unwrap_or(vel);
            l.prev_tip = Some(tip);
            l.vel = Some(vel);
            let mut line = None;
            'walls: {
                let (Some(sh), Some(place)) = (sh, place) else {
                    l.wall = None;
                    break 'walls;
                };
                let was = l.wall;
                l.wall = super::live::wall_of(&l.s, &blade, sh, l.s.ty, Some(pos), place);
                let Some(o) = l.wall else { break 'walls };
                let met = l.hit.is_some_and(|h| h.1 > 0.0) || (o.depth > 0.0 && !was.is_some_and(|w| w.depth > 0.0));
                if !met {
                    break 'walls;
                }
                let nn = o.normal;
                let inward = before[0] * nn[0] + before[1] * nn[1] + before[2] * nn[2];
                let speed = js::max(l.hit.map_or(0.0, |h| h.1), inward);
                if !(speed >= super::live::MIN_SPEED) {
                    break 'walls;
                }
                let k = usize::from(!l.left);
                if !(now - n.stone_at[k] < gap) {
                    n.stone_at[k] = now;
                    let block = if o.block >= 0 { Some(o.block) } else { None };
                    line = Some(super::live::stone_line(id, l.left, None, o.tip, before, axis, o.floor, nn, block));
                }
            }
            if let Some(line) = line {
                self.send(&line);
            }
            // (its contacts with the other body)
            self.live_contact(i, Some((blade, axis)), now, dt);
        }
    }
}

/// slopeUnder (main.js, prone slice 2): the ground's fall along a down body's
/// length, front to back, from the place's ground under it.
const SLOPE_REACH: f64 = 0.7;
const SLOPE_UP: f64 = 0.35;
const SLOPE_DROP: f64 = 0.6;
fn slope_under(place: Option<&super::place::Built>, s: &super::npc::Pose, pos: [f64; 3]) -> f64 {
    let Some(place) = place else { return 0.0 };
    let Some(p) = s.posture.as_ref() else { return 0.0 };
    if p.to == 0 && p.u >= 1.0 {
        return 0.0;
    }
    let (fx, fz, y) = (-js::sin(s.yaw), -js::cos(s.yaw), pos[1]);
    let at = |d: f64| match place.ground_at(pos[0] + fx * d, pos[2] + fz * d, y + SLOPE_UP, 0.0) {
        Some(g) => js::max(y - SLOPE_DROP, g),
        None => y - SLOPE_DROP,
    };
    js::JsF64::jatan2(at(-SLOPE_REACH) - at(SLOPE_REACH), 2.0 * SLOPE_REACH)
}

#[cfg(test)]
mod bow_spot_tests {
    use super::*;
    use crate::page::place;

    fn court(wall_mm: i32) -> World {
        let plan = format!("plan 1
field -8000 -1000 -3000 8000 5000 3000
material brick stone flag 184 180 171 5 2300
ground 500 -1000 4000 0 1 brick brick 4000 0
box wall brick 1000 0 -3000 1500 {wall_mm} 3000 500 {wall_mm} 1000 0 0");
        let mut world = World::default();
        world.place = Some(place::parse(&plan).and_then(place::build).unwrap());
        world.nav_anew();
        world
    }

    #[test]
    fn cover_needs_both_heights_but_high_ground_needs_a_clear_shot() {
        let me = [-6.25, 0.0, 0.25];
        let you = [6.25, 0.0, 0.25];
        // A low wall stops the lower ray but leaves the upper one clear.
        assert_eq!(court(1550).bow_spot(SpotKind::Cover, me, you, 2.2, 0.0), None);
        let w = court(2500);
        assert_eq!(w.bow_spot(SpotKind::Cover, me, you, 2.2, 0.0), Some([0.25, 0.0, 0.25]));
        assert_eq!(w.bow_spot(SpotKind::High, me, you, 2.2, 0.0), None);
        // Turning to shoot at someone on the near side leaves the start visible.
        assert_eq!(w.bow_spot(SpotKind::High, me, [0.25, 0.0, 0.25], 2.2, 0.0), Some(me));
    }

    #[test]
    fn tied_high_spots_keep_the_first_in_reachability_order() {
        let w = court(2500);
        let map = w.nav.as_ref().unwrap();
        // Just inside the 5 m minimum, with the edge behind us, stepping
        // sideways either way gives the same score and a clear shot.
        let me = [-7.25, 0.0, 0.25];
        let you = [-2.26, 0.0, 0.25];
        let mut out = Vec::new();
        assert!(map.reachable(&mut nav::Scratch::default(), me, 35.0, 2.2, 12000.0, None, &mut out));
        let tied: Vec<_> = out.iter().map(|&(i, _)| map.node_xyz(i))
            .filter(|n| n[0] == me[0] && (n[2] - me[2]).abs() == 0.5).collect();
        assert_eq!(tied.len(), 2);
        assert_eq!(w.bow_spot(SpotKind::High, me, you, 2.2, 0.0), Some(tied[0]));
    }
}
