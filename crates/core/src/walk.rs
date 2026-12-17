//! The walker's feet (`Nav.stepBody`, nav.js): the clone's, the extras' and
//! the deathmatch's bots' step on the place, after their horizontal move.
//!
//! What its surroundings say at the feet (the water, the snow, the hold on
//! ice, wet ground or oil, a gust's nudge) the page asks before the step
//! and hands in as [`Ground`]; the server will ask its own. A blow's shove
//! is carried here (`Move.shoveStep`'s rule).

use crate::js::hypot;
use crate::place::{Place, FREE_REACH};

/// The walker as it steps (`walker`: Nav's `s`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Walker {
    /// Its feet (m): in, where its move would take it; out, where it is.
    pub pos: [f64; 3],
    /// Its speed up (m/s).
    pub vy: f64,
    pub air: bool,
    /// Afloat.
    pub swim: bool,
    /// Its velocity on ice (m/s, x and z).
    pub slide: Option<[f64; 2]>,
    /// A blow's shove carrying it (m/s, x and z).
    pub shove: Option<[f64; 2]>,
}

/// A body of water at the feet (`Water.body`'s).
#[derive(Clone, Copy, Debug, Default)]
pub struct Wet {
    pub depth: f64,
    pub afloat: bool,
    pub wade: f64,
    pub swim: f64,
    pub flow: [f64; 2],
    pub level: f64,
    pub float_y: f64,
    pub sink: f64,
}

/// What is at the walker's feet, and Move's numbers.
#[derive(Clone, Copy, Debug)]
pub struct Ground {
    /// In water (depth over 0).
    pub wet: Option<Wet>,
    /// Loose snow's drag on the step (on the ground), when there is snow.
    pub snow_drag: Option<f64>,
    /// The feet's hold (Move.grip: 1 sure footing).
    pub hold: f64,
    /// A strong gust's nudge (m/s).
    pub nudge: Option<[f64; 2]>,
    /// Move is there (its grip, its push, its shove).
    pub moves: bool,
    pub sv_accelerate: f64,
    pub sv_maxspeed: f64,
    /// Move's PUSH_DRAG (m/s²).
    pub push_drag: f64,
}

/// The body (m, m/s²).
#[derive(Clone, Copy, Debug)]
pub struct Frame {
    pub hull: f64,
    pub height: f64,
    pub step: f64,
    pub gravity: f64,
    pub jump_speed: f64,
}

/// How far the shove carries `s` over `dt` (`Move.shoveStep`), the shove
/// slowed for it; None when none is left.
pub fn shove_step(s: &mut Walker, dt: f64, hold: f64, air: bool, push_drag: f64) -> Option<[f64; 2]> {
    let v = s.shove?;
    let n = hypot(v[0], v[1]);
    if !(n >= 1e-3) {
        s.shove = None;
        return None;
    }
    let a = if air { 0.0 } else { push_drag.max(0.0) * hold.min(1.0).max(0.0) };
    let drop = a * dt;
    let left = (n - drop).max(0.0);
    let travel = if left > 0.0 { ((n + left) / 2.0) * dt } else { (n * n) / (2.0 * a) };
    s.shove = if left > 0.0 { Some([(v[0] / n) * left, (v[1] / n) * left]) } else { None };
    Some([(v[0] / n) * travel, (v[1] / n) * travel])
}

const CORNERS: [(f64, f64); 5] = [(0.0, 0.0), (-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)];

fn ground_under(p: &Place, at: [f64; 3], hull: f64, y: f64) -> Option<f64> {
    let mut g: Option<f64> = None;
    for (dx, dz) in CORNERS {
        if let Some(t) = p.ground_at(at[0] + dx * (hull - 0.01), at[2] + dz * (hull - 0.01), y, 0.0) {
            if g.is_none_or(|g| t > g) {
                g = Some(t);
            }
        }
    }
    g
}

/// The walker's feet after its horizontal step from `from` (`Nav.stepBody`).
pub fn step_body(pl: &Place, s: &mut Walker, from: [f64; 3], dt: f64, jump: bool, o: &Frame, at: &Ground) -> [f64; 3] {
    if let Some(wet) = at.wet {
        if wet.depth > 0.0 {
            s.shove = None;
            return wade(pl, s, from, dt, jump, o, &wet);
        }
    }
    s.swim = false;
    let up = if s.air { 0.0 } else { o.step };
    let h = o.height;
    // (stuck in walls) feet already in something (knocked, thrown or built
    // into the place: a fallen block, a door) are put at the nearest free
    // spot first, this frame's step carried with them (Place::free)
    let mut from = from;
    if pl.hits([from[0], from[1] + up, from[2]], h - up, o.hull) {
        if let Some(q) = pl.free(from, h, o.hull, FREE_REACH) {
            for k in 0..3 {
                s.pos[k] += q[k] - from[k];
            }
            from = q;
        }
    }
    let mut p = s.pos;
    if !s.air {
        if let Some(drag) = at.snow_drag {
            if drag < 1.0 {
                p[0] = from[0] + (p[0] - from[0]) * drag.max(0.0);
                p[2] = from[2] + (p[2] - from[2]) * drag.max(0.0);
            }
        }
    }
    let hold = at.hold;
    if hold < 1.0 && dt > 0.0 {
        let want = [(p[0] - from[0]) / dt, (p[2] - from[2]) / dt];
        let v = s.slide.unwrap_or(want);
        let most = at.sv_accelerate * at.sv_maxspeed * hold * dt;
        let dv = [want[0] - v[0], want[1] - v[1]];
        let n = hypot(dv[0], dv[1]);
        let k = if n > most { most / n } else { 1.0 };
        p[0] = from[0] + (v[0] + dv[0] * k) * dt;
        p[2] = from[2] + (v[1] + dv[1] * k) * dt;
    }
    if let Some(nd) = at.nudge {
        if dt > 0.0 {
            p[0] += nd[0] * dt;
            p[2] += nd[1] * dt;
        }
    }
    let sh = if at.moves && dt > 0.0 { shove_step(s, dt, hold, s.air, at.push_drag) } else { None };
    if let Some(sh) = sh {
        p[0] += sh[0];
        p[2] += sh[1];
    }
    let fits_at = |x: f64, z: f64, y: f64| !pl.hits([x, y + up, z], h - up, o.hull);
    if !fits_at(from[0], from[2], from[1]) {
        // (already in something: it walks out as it likes)
    } else if !fits_at(p[0], p[2], from[1]) {
        if fits_at(p[0], from[2], from[1]) {
            p[2] = from[2];
        } else if fits_at(from[0], p[2], from[1]) {
            p[0] = from[0];
        } else {
            p[0] = from[0];
            p[2] = from[2];
        }
    }
    if sh.is_some() {
        if let Some(shove) = s.shove.as_mut() {
            if p[0] == from[0] {
                shove[0] = 0.0;
            }
            if p[2] == from[2] {
                shove[1] = 0.0;
            }
        }
    }
    if dt > 0.0 {
        let (sx, sz) = sh.map_or((0.0, 0.0), |sh| (sh[0], sh[1]));
        s.slide = Some([(p[0] - from[0] - sx) / dt, (p[2] - from[2] - sz) / dt]);
    }
    if jump && !s.air {
        s.air = true;
        s.vy = o.jump_speed;
    }
    if !s.air {
        let ground = ground_under(pl, p, o.hull, from[1] + o.step).unwrap_or(from[1]);
        if ground >= from[1] - 1e-6 {
            p[1] = ground;
            s.vy = 0.0;
            s.pos = p;
            return p;
        }
        s.air = true;
        s.vy = 0.0;
    }
    s.vy -= o.gravity * dt;
    let mut y = from[1] + s.vy * dt;
    if s.vy > 0.0 && pl.hits([p[0], y, p[2]], h, o.hull) {
        s.vy = 0.0;
        y = from[1];
    }
    let ground = ground_under(pl, p, o.hull, from[1].max(y));
    if s.vy <= 0.0 {
        if let Some(g) = ground {
            if y <= g + 1e-6 {
                y = g;
                s.vy = 0.0;
                s.air = false;
            }
        }
    }
    p[1] = y;
    s.pos = p;
    p
}

/// The walker's feet in water (`wet`), by Move's water rule (nav.js's `wade`).
fn wade(pl: &Place, s: &mut Walker, from: [f64; 3], dt: f64, jump: bool, o: &Frame, wet: &Wet) -> [f64; 3] {
    let h = o.height;
    let mut p = s.pos;
    let (dx, dz) = (p[0] - from[0], p[2] - from[2]);
    let sp = if dt > 0.0 { hypot(dx, dz) / dt } else { 0.0 };
    let k = if wet.afloat { if sp > wet.swim { wet.swim / sp } else { 1.0 } } else { wet.wade };
    p[0] = from[0] + dx * k + wet.flow[0] * dt;
    p[2] = from[2] + dz * k + wet.flow[1] * dt;
    s.slide = None;
    let up = if wet.afloat { o.step.max(wet.level + o.step - from[1]) } else if s.air { 0.0 } else { o.step };
    let fits_at = |x: f64, z: f64, y: f64| !pl.hits([x, y + up, z], h - up, o.hull);
    if fits_at(from[0], from[2], from[1]) && !fits_at(p[0], p[2], from[1]) {
        if fits_at(p[0], from[2], from[1]) {
            p[2] = from[2];
        } else if fits_at(from[0], p[2], from[1]) {
            p[0] = from[0];
        } else {
            p[0] = from[0];
            p[2] = from[2];
        }
    }
    let g = ground_under(pl, p, o.hull, from[1] + up);
    if wet.afloat {
        let vy = (-wet.sink).max(1.5f64.min((wet.float_y - from[1]) * 4.0));
        let mut y = from[1] + vy * dt;
        s.air = false;
        s.vy = 0.0;
        match g {
            Some(g) if g >= y - 1e-6 => {
                y = g;
                s.swim = false;
            }
            _ => s.swim = true,
        }
        p[1] = y;
        s.pos = p;
        return p;
    }
    s.swim = false;
    if jump && !s.air && wet.depth < 1.0 {
        s.air = true;
        s.vy = o.jump_speed * wet.wade;
    }
    if !s.air {
        let ground = g.unwrap_or(from[1]);
        let low = g.is_some_and(|g| g < from[1] - 1e-6 && from[1] - g <= o.step + 1e-6);
        if low || (ground >= from[1] - 1e-6 && ground <= from[1] + o.step + 1e-6) {
            p[1] = ground;
            s.vy = 0.0;
            s.pos = p;
            return p;
        }
        s.air = true;
        s.vy = 0.0;
    }
    s.vy = (-wet.sink).max(s.vy - o.gravity * dt);
    let mut y = from[1] + s.vy * dt;
    if s.vy > 0.0 && pl.hits([p[0], y, p[2]], h, o.hull) {
        s.vy = 0.0;
        y = from[1];
    }
    let under = ground_under(pl, p, o.hull, from[1].max(y));
    if s.vy <= 0.0 {
        if let Some(u) = under {
            if y <= u + 1e-6 {
                y = u;
                s.vy = 0.0;
                s.air = false;
            }
        }
    }
    p[1] = y;
    s.pos = p;
    p
}
