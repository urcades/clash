//! Clone (game/client/clone.js): a driven body's place and step, its
//! `stance` line, its posture from its caps and legs, and what it holds.
//! Line for line. `finish` (the drawn pose's arms) comes with npcPose.

use super::movement::C as MoveC;
use super::place::Built;
use clash_core::js::{self, JsF64};
use std::f64::consts::PI;

pub const CLONE: i64 = 2;
pub const RIGHT: i64 = 1;
pub const SPEEDS: [f64; 9] = [2.8, 0.45, 0.3, 0.2, 0.0, 0.0, 0.0, 0.25, 0.0];
pub const TURNS: [f64; 9] = [PI, PI / 3.0, PI / 3.0, PI / 3.0, 0.0, 0.0, 0.0, PI / 3.0, 0.0];
pub const ACCEL: f64 = 6.0;
pub const HYSTERESIS: f64 = 0.3;
pub const GOAL_NEAR: f64 = 0.05;
pub const STILL_S: f64 = 0.5;
pub const MIN_GAP_MS: f64 = 250.0;
pub const STANDING: i64 = 0;
pub const KNEELING: i64 = 1;
pub const SITTING: i64 = 2;
pub const DRAGGING: i64 = 3;
pub const CRUMPLED: i64 = 4;
pub const CRAWLING: i64 = 7;
pub const RISING: i64 = 8;
pub const STAND_LEFT: i64 = 2;
pub const STAND_RIGHT: i64 = 3;
pub const CONSCIOUS: i64 = 4;
pub const ALIVE: i64 = 5;
pub const KNEE_STUMP_SHARE: f64 = 0.05;

/// its start: the place's `clone` anchor
pub fn home(place: Option<&Built>) -> [f64; 3] {
    place.and_then(|b| b.anchor("clone")).map_or([0.0, 0.0, 4.0], |a| a.0)
}
pub fn home_yaw(place: Option<&Built>) -> f64 {
    place.and_then(|b| b.anchor("clone")).map_or(0.0, |a| a.1)
}
/// Clone.LIMIT
pub fn limit(place: Option<&Built>) -> f64 {
    limit0(place)
}
fn limit0(place: Option<&Built>) -> f64 {
    place.map_or(12.0, |b| b.half) - 0.6
}
fn z_more(place: Option<&Built>) -> f64 {
    place.map_or(0.0, |b| b.z_more)
}

/// to [−π, π]
pub fn wrap(a: f64) -> f64 {
    a - 2.0 * PI * js::round(a / (2.0 * PI))
}
fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    // Math.max(lo, Math.min(hi, x))
    js::max(lo, js::min(hi, x))
}

#[derive(Debug, Clone)]
pub struct Dash {
    pub elapsed: f64,
    pub dir: [f64; 2],
    pub speed: f64,
    pub prior: f64,
}

/// A clone's state (Clone.create).
#[derive(Debug, Clone)]
pub struct State {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub posture: i64,
    pub v: f64,
    pub speed: f64,
    pub travel: [f64; 2],
    pub stride: f64,
    pub backing: bool,
    pub dash: Option<Dash>,
    pub dashes: i64,
    /// the slide after a dash: its velocity
    pub coast: Option<[f64; 3]>,
    pub still: f64,
    pub known: bool,
    pub sent: Option<String>,
    pub sent_posture: Option<i64>,
    pub sent_at: f64,
    /// `s.body`: its `stance` lines name it (0: none, the clone's)
    pub body: i64,
}

pub fn create(place: Option<&Built>) -> State {
    State {
        pos: home(place),
        yaw: home_yaw(place),
        pitch: 0.0,
        roll: 0.0,
        posture: STANDING,
        v: 0.0,
        speed: 0.0,
        travel: [0.0, 1.0],
        stride: 0.0,
        backing: false,
        dash: None,
        dashes: 0,
        coast: None,
        still: 0.0,
        known: false,
        sent: None,
        sent_posture: Some(STANDING),
        sent_at: f64::NEG_INFINITY,
        body: 0,
    }
}

/// `knobs` of a step: evading the player, or going to a goal (the mind's).
#[derive(Debug, Clone, Default)]
pub struct Knobs {
    pub evade: bool,
    pub range: f64,
    /// Some: `"goal" in knobs` (the goal itself may be None)
    pub goal: Option<Option<[f64; 2]>>,
    pub face: Option<f64>,
    pub walk: Option<f64>,
    pub turn: Option<f64>,
    pub crawl: Option<f64>,
}

#[derive(Debug, Clone, Default)]
pub struct Order {
    pub dash: bool,
    pub boost_scale: Option<f64>,
    pub down: bool,
    pub toward: bool,
}

/// What a step returns: { pos, yaw, speed, travel }.
#[derive(Debug, Clone, Copy)]
pub struct Stepped {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub speed: f64,
    pub travel: [f64; 2],
}

fn fin(v: Option<f64>) -> Option<f64> {
    v.filter(|x| x.is_finite())
}

/// Moves the clone on by `dt` seconds (Clone.step). `limit`: env.limit.
#[allow(clippy::too_many_arguments)]
pub fn step(s: &mut State, dt: f64, player: Option<[f64; 3]>, posture: i64, knobs: &Knobs, limit: Option<f64>, order: Option<&Order>, mc: &MoveC, place: Option<&Built>) -> Stepped {
    let limit = fin(limit).unwrap_or_else(|| limit0(place));
    let zm = z_more(place);
    s.posture = posture;
    if s.dash.is_some() && (posture != STANDING || order.is_some_and(|o| o.down)) {
        end_dash(s, false, mc);
    }
    if let Some(o) = order {
        if o.dash && !o.down && s.dash.is_none() && posture == STANDING {
            start_dash(s, player, o.boost_scale, o.toward, mc);
        }
    }
    if s.dash.is_some() {
        return dashing(s, dt, player, posture, knobs, limit, mc, zm);
    }
    if knobs.goal.is_some() {
        return approach(s, dt, posture, knobs, limit, mc, zm);
    }
    let on = knobs.evade && player.is_some();
    let (mut dx, mut dz, mut dist) = (0.0, 0.0, f64::INFINITY);
    if let Some(p) = player {
        dx = s.pos[0] - p[0];
        dz = s.pos[2] - p[2];
        dist = js::hypot(dx, dz);
    }
    let yaw0 = s.yaw;
    if on && dist > 1e-6 {
        let want = dx.jatan2(dz);
        let most = TURNS[posture as usize] * dt;
        s.yaw = wrap(s.yaw + clamp(wrap(want - s.yaw), -most, most));
    }
    if !on {
        s.backing = false;
    } else if dist < knobs.range {
        s.backing = true;
    } else if dist > knobs.range + HYSTERESIS {
        s.backing = false;
    }
    let target = if s.backing { SPEEDS[posture as usize] } else { 0.0 };
    s.v = js::max(0.0, s.v + clamp(target - s.v, -ACCEL * dt, ACCEL * dt));
    let v0 = s.v;
    let (mut mx, mut mz) = (0.0, 0.0);
    if s.v > 0.0 && dist > 1e-6 && dist.is_finite() {
        let nx = clamp(s.pos[0] + dx / dist * s.v * dt, -limit, limit);
        let nz = clamp(s.pos[2] + dz / dist * s.v * dt, -limit - zm, limit + zm);
        mx = nx - s.pos[0];
        mz = nz - s.pos[2];
        s.pos[0] = nx;
        s.pos[2] = nz;
    }
    if v0 > 0.0 && dt > 0.0 && js::hypot(mx, mz) < 1e-4 * v0 * dt {
        s.v = 0.0;
    }
    if s.coast.is_some() {
        let c = slide(s, dt, limit, mc, zm);
        mx += c[0];
        mz += c[1];
    }
    moved_by(s, dt, mx, mz, yaw0)
}

fn moved_by(s: &mut State, dt: f64, mx: f64, mz: f64, yaw0: f64) -> Stepped {
    let moved = js::hypot(mx, mz);
    s.speed = if dt > 0.0 { moved / dt } else { 0.0 };
    s.stride += moved;
    if moved > 1e-9 {
        let (sy, cy) = (js::sin(s.yaw), js::cos(s.yaw));
        s.travel = [(-cy * mx + sy * mz) / moved, (-sy * mx - cy * mz) / moved];
    }
    if moved > 1e-5 || wrap(s.yaw - yaw0).abs() > 1e-5 {
        s.still = 0.0;
    } else {
        s.still += dt;
    }
    Stepped { pos: s.pos, yaw: s.yaw, speed: s.speed, travel: s.travel }
}

#[allow(clippy::too_many_arguments)]
fn approach(s: &mut State, dt: f64, posture: i64, knobs: &Knobs, limit: f64, mc: &MoveC, zm: f64) -> Stepped {
    let yaw0 = s.yaw;
    if let Some(face) = fin(knobs.face) {
        let most = (if posture == STANDING && fin(knobs.turn).is_some() { knobs.turn.unwrap() } else { TURNS[posture as usize] }) * dt;
        s.yaw = wrap(s.yaw + clamp(wrap(face - s.yaw), -most, most));
    }
    s.backing = false;
    let g = knobs.goal.flatten();
    let (gx, gz) = g.map_or((0.0, 0.0), |g| (g[0] - s.pos[0], g[1] - s.pos[2]));
    let left = js::hypot(gx, gz);
    let top = if posture == STANDING {
        fin(knobs.walk).unwrap_or(SPEEDS[STANDING as usize])
    } else if posture == CRAWLING && fin(knobs.crawl).is_some() {
        knobs.crawl.unwrap()
    } else {
        SPEEDS.get(posture as usize).copied().unwrap_or(0.0)
    };
    let target = if g.is_some() && left > GOAL_NEAR { js::min(top, (2.0 * ACCEL * (left - GOAL_NEAR / 2.0)).sqrt()) } else { 0.0 };
    s.v = js::max(0.0, s.v + clamp(target - s.v, -ACCEL * dt, ACCEL * dt));
    let v0 = s.v;
    let (mut mx, mut mz) = (0.0, 0.0);
    if s.v > 0.0 && left > 1e-9 {
        let run = js::min(s.v * dt, left);
        let nx = clamp(s.pos[0] + gx / left * run, -limit, limit);
        let nz = clamp(s.pos[2] + gz / left * run, -limit - zm, limit + zm);
        mx = nx - s.pos[0];
        mz = nz - s.pos[2];
        s.pos[0] = nx;
        s.pos[2] = nz;
    }
    if v0 > 0.0 && dt > 0.0 && js::hypot(mx, mz) < 1e-4 * v0 * dt {
        s.v = 0.0;
    }
    if s.coast.is_some() {
        let c = slide(s, dt, limit, mc, zm);
        mx += c[0];
        mz += c[1];
    }
    moved_by(s, dt, mx, mz, yaw0)
}

const SLID: f64 = 0.01;

fn start_dash(s: &mut State, player: Option<[f64; 3]>, boost_scale: Option<f64>, toward: bool, mc: &MoveC) {
    let (px, pz) = player.map_or((0.0, 0.0), |p| (s.pos[0] - p[0], s.pos[2] - p[2]));
    let d = js::hypot(px, pz);
    let k = if toward && d > 1e-6 { -1.0 } else { 1.0 };
    let dir = if d > 1e-6 { [k * px / d, k * pz / d] } else { [js::sin(s.yaw), js::cos(s.yaw)] };
    s.dash = Some(Dash { elapsed: 0.0, dir, speed: mc.dash_speed(boost_scale), prior: if s.speed.is_finite() { s.speed } else { 0.0 } });
    s.dashes += 1;
    s.v = 0.0;
    s.backing = false;
    s.coast = None;
}

fn end_dash(s: &mut State, whole: bool, mc: &MoveC) {
    let d = s.dash.take().unwrap();
    let out = if whole { mc.dash_exit(d.speed, d.prior) } else { 0.0 };
    s.coast = if out > SLID { Some([d.dir[0] * out, 0.0, d.dir[1] * out]) } else { None };
}

fn slide(s: &mut State, dt: f64, limit: f64, mc: &MoveC, zm: f64) -> [f64; 2] {
    let c = s.coast.as_mut().unwrap();
    mc.friction(c, dt, None);
    if !(js::hypot(c[0], c[2]) > SLID) {
        s.coast = None;
        return [0.0, 0.0];
    }
    let (wx, wz) = (s.pos[0] + c[0] * dt, s.pos[2] + c[2] * dt);
    let (nx, nz) = (clamp(wx, -limit, limit), clamp(wz, -limit - zm, limit + zm));
    if nx != wx {
        c[0] = 0.0;
    }
    if nz != wz {
        c[2] = 0.0;
    }
    let m = [nx - s.pos[0], nz - s.pos[2]];
    s.pos[0] = nx;
    s.pos[2] = nz;
    m
}

#[allow(clippy::too_many_arguments)]
fn dashing(s: &mut State, dt: f64, player: Option<[f64; 3]>, posture: i64, knobs: &Knobs, limit: f64, mc: &MoveC, zm: f64) -> Stepped {
    let yaw0 = s.yaw;
    let most = (if knobs.goal.is_some() && posture == STANDING && fin(knobs.turn).is_some() { knobs.turn.unwrap() } else { TURNS[posture as usize] }) * dt;
    let mut want = None;
    if knobs.goal.is_some() {
        want = fin(knobs.face);
    } else if let Some(p) = player {
        if knobs.evade && js::hypot(s.pos[0] - p[0], s.pos[2] - p[2]) > 1e-6 {
            want = Some((s.pos[0] - p[0]).jatan2(s.pos[2] - p[2]));
        }
    }
    if let Some(w) = want {
        s.yaw = wrap(s.yaw + clamp(wrap(w - s.yaw), -most, most));
    }
    let d = s.dash.as_mut().unwrap();
    let travel = mc.dash_left(d.elapsed, dt);
    let nx = clamp(s.pos[0] + d.dir[0] * d.speed * travel, -limit, limit);
    let nz = clamp(s.pos[2] + d.dir[1] * d.speed * travel, -limit - zm, limit + zm);
    let (mx, mz) = (nx - s.pos[0], nz - s.pos[2]);
    s.pos[0] = nx;
    s.pos[2] = nz;
    d.elapsed += travel * 1000.0;
    if mc.dash_over(d.elapsed) {
        end_dash(s, true, mc);
    }
    moved_by(s, dt, mx, mz, yaw0)
}

/// `Math.round(v) || 0` as a string (−0 shown as 0).
fn int(v: f64) -> String {
    let r = js::round(v);
    if r == 0.0 || r.is_nan() { "0".into() } else { js::show(r) }
}

/// The `stance` line for where the clone is now.
pub fn line(s: &State) -> String {
    let body = if s.body != 0 { s.body } else { CLONE };
    format!(
        "stance {} {} {} {} {} {} {} {}",
        body,
        int(s.pos[0] * 1000.0),
        int(s.pos[1] * 1000.0),
        int(s.pos[2] * 1000.0),
        int(wrap(s.yaw) * 1000.0),
        int(wrap(s.pitch) * 1000.0),
        int(wrap(s.roll) * 1000.0),
        s.posture
    )
}

/// The `stance` line to send now, or None.
pub fn report(s: &State, now: f64) -> Option<String> {
    if !s.known {
        return None;
    }
    if Some(s.posture) == s.sent_posture && s.still < STILL_S - 1e-9 {
        return None;
    }
    if now - s.sent_at < MIN_GAP_MS {
        return None;
    }
    let l = line(s);
    if s.sent.as_deref() == Some(l.as_str()) { None } else { Some(l) }
}

/// `l` (from report) went at `now` (ms).
pub fn sent(s: &mut State, l: &str, now: f64) {
    s.sent = Some(l.to_string());
    s.sent_posture = l.split(' ').nth(8).and_then(|w| w.parse().ok());
    s.sent_at = now;
}

/// A stored stance ({ pos (mm), yaw (mrad), pitch, roll, posture }).
#[derive(Debug, Clone, Copy)]
pub struct Entry {
    pub pos: [f64; 3],
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub posture: i64,
}

/// Back to the stored stance `entry`, or home standing when None.
pub fn restore(s: &mut State, entry: Option<&Entry>, place: Option<&Built>) {
    if let Some(e) = entry {
        for k in 0..3 {
            s.pos[k] = e.pos[k] / 1000.0;
        }
        s.yaw = wrap(e.yaw / 1000.0);
        s.pitch = wrap(e.pitch / 1000.0);
        s.roll = wrap(e.roll / 1000.0);
        s.posture = if e.posture >= STANDING && e.posture <= RISING { e.posture } else { STANDING };
    } else {
        s.pos = home(place);
        s.yaw = home_yaw(place);
        s.pitch = 0.0;
        s.roll = 0.0;
        s.posture = STANDING;
    }
    s.v = 0.0;
    s.speed = 0.0;
    s.backing = false;
    s.dash = None;
    s.coast = None;
    s.still = 0.0;
    s.known = true;
    s.sent = Some(line(s));
    s.sent_posture = Some(s.posture);
}

/// What is left of a leg: thigh, shin and foot voxel counts.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Leg {
    pub thigh: i64,
    pub shin: i64,
    pub foot: i64,
}

pub const DEFAULT_IDS: [&str; 16] = [
    "head", "neck", "torso", "hips", "upper-left-arm", "lower-left-arm", "left-hand", "left-fingers", "upper-right-arm", "lower-right-arm", "right-hand", "right-fingers", "left-leg", "left-foot", "right-leg", "right-foot",
];

/// Clone.legs: `voxels` as (part, y); `splits` the skin's (part, below);
/// `ids` the anatomy's part names (None: DEFAULT_IDS).
pub fn legs(voxels: impl Iterator<Item = (i64, i64)>, splits: &[(i64, f64)], ids: Option<&[String]>) -> [Leg; 2] {
    let index = |name: &str| -> i64 {
        match ids {
            Some(ids) => ids.iter().position(|s| s == name).map_or(-1, |i| i as i64),
            None => DEFAULT_IDS.iter().position(|s| *s == name).map_or(-1, |i| i as i64),
        }
    };
    let mut out = [Leg::default(); 2];
    // by part: (side, below, leg); a later side's entry wins for one part (a Map)
    let mut by: Vec<(i64, usize, f64, bool)> = Vec::new();
    for (si, side) in ["left", "right"].iter().enumerate() {
        let leg = index(&format!("{side}-leg"));
        let foot = index(&format!("{side}-foot"));
        let below = splits.iter().find(|sp| sp.0 == leg).map_or(f64::NEG_INFINITY, |sp| sp.1);
        for (part, b) in [(leg, (si, below, true)), (foot, (si, 0.0, false))] {
            match by.iter_mut().find(|e| e.0 == part) {
                Some(e) => *e = (part, b.0, b.1, b.2),
                None => by.push((part, b.0, b.1, b.2)),
            }
        }
    }
    for (part, y) in voxels {
        let Some(&(_, si, below, leg)) = by.iter().find(|e| e.0 == part) else { continue };
        let c = &mut out[si];
        if !leg {
            c.foot += 1;
        } else if (y as f64) < below {
            c.shin += 1;
        } else {
            c.thigh += 1;
        }
    }
    out
}

/// A leg side: { usable, above }.
#[derive(Debug, Clone, Copy)]
pub struct Side {
    pub usable: bool,
    pub above: bool,
}

/// `caps`: the caps bits (None: all able); `legs_left` (None: whole).
pub fn leg_sides(caps: Option<i64>, legs_left: Option<&[Leg; 2]>) -> [Side; 2] {
    let has = |bit: i64| caps.is_none_or(|c| (c >> bit) & 1 == 1);
    let side = |i: usize, bit: i64| {
        let l = legs_left.map(|l| l[i]);
        let lost = l.is_some_and(|l| l.foot == 0);
        let knee = l.is_none_or(|l| (l.shin as f64) >= KNEE_STUMP_SHARE * (l.shin + l.thigh) as f64 && l.shin > 0);
        Side { usable: has(bit) && !lost, above: lost && !knee }
    };
    [side(0, STAND_LEFT), side(1, STAND_RIGHT)]
}

pub fn posture(caps: Option<i64>, legs_left: Option<&[Leg; 2]>) -> i64 {
    let has = |bit: i64| caps.is_none_or(|c| (c >> bit) & 1 == 1);
    if !has(ALIVE) || !has(CONSCIOUS) {
        return CRUMPLED;
    }
    let [left, right] = leg_sides(caps, legs_left);
    if left.usable && right.usable {
        return STANDING;
    }
    if !left.usable && !right.usable {
        return DRAGGING;
    }
    if (if left.usable { right } else { left }).above { SITTING } else { KNEELING }
}

pub fn lame_side(caps: Option<i64>, legs_left: Option<&[Leg; 2]>) -> i64 {
    let [left, right] = leg_sides(caps, legs_left);
    if left.usable && !right.usable { 1 } else { 0 }
}
