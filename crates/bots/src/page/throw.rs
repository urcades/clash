//! Throwing for the bots (throw.js; main.js throwable, throwWindUp,
//! throwLetDown, throwLaunch, throwFly, throwShot, throwFloor,
//! throwRefused): a bot's wind-up told (`windup`), let down (`letdown`)
//! or thrown (`throw`), and the thing flown here, end over end or point
//! first, against the bodies its thrower fights (`shot <item>`, a strike
//! line along its flight) and the place (`meets`, `land`). Line for line
//! where cheap; close elsewhere: no water, no held weapons met
//! (Bout.weaponTouch), no arrow lodged in a throwing arm (lodged.arm_pm),
//! no sounds or draw.

use super::fly::{Met, int, live_surface};
use super::world::World;
use clash_core::flight;
use clash_core::js;
use clash_core::val::Val;
use crate::rec;

const ARM_PUSH_NMM: f64 = 40000.0;
const TWO_HANDS: f64 = 2.0;
const SHARE_KG: f64 = 0.146;
const REF_KG: f64 = 0.064;
const REF_AREA: f64 = 1e-4;
const WALK_MOST: f64 = 4.0;
const POINT_COS: f64 = 0.8;
const MAX_SPAN_MS: f64 = 2000.0;
const VOXEL_M: f64 = 0.02;

type V3 = [f64; 3];

/// Throw.knobs.
#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub arc_mm: f64,
    pub windup_ms: f64,
    pub least_pm: f64,
    pub drag_pm: f64,
    pub stick_voxels: f64,
}

fn num(v: &Val, or: f64) -> f64 {
    let n = v.num();
    if n.is_finite() { n } else { or }
}
fn add(a: V3, b: V3, k: f64) -> V3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn scale(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn unit(a: V3, or: V3) -> V3 {
    let l = js::hypot3(a[0], a[1], a[2]);
    if l > 1e-9 { [a[0] / l, a[1] / l, a[2] / l] } else { or }
}

/// Throw.figures(row, shape).
#[derive(Debug, Clone, Copy)]
pub struct Fig {
    pub kg: f64,
    pub balance: f64,
    pub lo: f64,
    pub hi: f64,
    pub len: f64,
    pub area: f64,
}

pub fn figures(row: &Val, shape: &str) -> Fig {
    let parts: Vec<&Val> = row.get("parts").items().iter().filter(|p| p.get("weight_g").num() > 0.0).collect();
    let l = if row.get("length_mm").nullish() { row.get("blade_mm") } else { row.get("length_mm") };
    let len = js::max(0.01, num(l, 1000.0) / 1000.0);
    let (mut g, mut first, mut lo, mut hi) = (0.0, 0.0, 0.0f64, len);
    for p in &parts {
        let w = p.get("weight_g").num();
        g += w;
        first += (w * (p.get("from_mm").num() + p.get("to_mm").num())) / 2000.0;
        lo = js::min(lo, p.get("from_mm").num() / 1000.0);
        hi = js::max(hi, p.get("to_mm").num() / 1000.0);
    }
    // num(row.weight_g, g) / 1000 || g / 1000 || 0.5
    let w = num(row.get("weight_g"), g) / 1000.0;
    let w = if w != 0.0 && !w.is_nan() { w } else if g / 1000.0 != 0.0 { g / 1000.0 } else { 0.5 };
    let kg = js::max(0.01, w);
    let balance = if g > 0.0 { first / g } else { len / 2.0 };
    let mut area = 0.0f64;
    if shape == "point" {
        for p in &parts {
            area = js::max(area, (p.get("width_mm").num() * p.get("thickness_mm").num()) / 1e6);
        }
    } else if shape == "flat" {
        let mut t = 0.0f64;
        for p in &parts {
            t = js::max(t, p.get("thickness_mm").num() / 1000.0);
        }
        area = (hi - lo) * t;
    } else {
        for p in &parts {
            area += ((p.get("to_mm").num() - p.get("from_mm").num()) * p.get("width_mm").num()) / 2e6;
        }
    }
    Fig { kg, balance, lo, hi, len, area: js::max(REF_AREA, area) }
}

/// Throw.fullSpeed(k, row, hands, pushPm, armPm).
pub fn full_speed(k: &Knobs, row: &Val, hands: f64, push_pm: f64, arm_pm: f64) -> f64 {
    let g = js::max(0.0, js::round(num(row.get("weight_g"), 0.0)));
    let m = js::max(1.0, g + SHARE_KG * 1000.0);
    let h = if hands >= 2.0 { TWO_HANDS } else { 1.0 };
    let v2 = (((2.0 * ARM_PUSH_NMM * h * js::max(0.0, push_pm) * js::min(1000.0, js::max(0.0, arm_pm))) / 1000.0).floor() * js::max(0.0, js::round(k.arc_mm)) / m).floor();
    v2.sqrt().floor() / 1000.0
}

/// Throw.sharePm(k, heldMs).
pub fn share_pm(k: &Knobs, held_ms: f64) -> f64 {
    js::min(1000.0, (js::max(0.0, held_ms) * 1000.0) / k.windup_ms)
}

/// Throw.dragPerM(k, fig).
pub fn drag_per_m(k: &Knobs, fig: &Fig) -> f64 {
    (js::max(0.0, k.drag_pm) / 1e6) * (fig.area / REF_AREA) * (REF_KG / js::max(0.01, fig.kg))
}

/// Throw.leaving(dir, speed, body).
fn leaving(dir: V3, speed: f64, body: V3) -> V3 {
    let mut b = body;
    let bl = js::hypot3(b[0], b[1], b[2]);
    if bl > WALK_MOST {
        b = scale(b, WALK_MOST / bl);
    }
    let d = unit(dir, [0.0, 0.0, -1.0]);
    [0, 1, 2].map(|i| d[i] * speed + b[i])
}

/// A thing's flight (Throw.start's record).
#[derive(Debug, Clone)]
pub struct Flight {
    pub s: flight::State,
    pub t: f64,
    pub shape: String,
    pub fig: Fig,
    pub d0: V3,
    pub u0: V3,
    pub s0: V3,
    pub spin: f64,
    pub hafted: bool,
    pub pointed: bool,
}

/// Throw.start(row, shape, from, vel).
pub fn start(row: &Val, shape: &str, from: V3, vel: V3) -> Flight {
    let fig = figures(row, shape);
    let d0 = unit(vel, [0.0, 0.0, -1.0]);
    let mut u0 = sub([0.0, 1.0, 0.0], scale(d0, d0[1]));
    if js::hypot3(u0[0], u0[1], u0[2]) < 1e-6 {
        u0 = [0.0, 0.0, -1.0];
    }
    let u0 = unit(u0, [0.0, 0.0, -1.0]);
    let s0 = unit(cross(d0, u0), [0.0, 0.0, -1.0]);
    let speed = js::hypot3(vel[0], vel[1], vel[2]);
    let zones = row.get("zones").items();
    let last = zones.last();
    let hafted = zones.len() > 1 && last.is_some_and(|l| l.get("contact").str() == Some("edged"));
    let spin = if shape == "point" { 0.0 } else { speed / js::max(0.1, fig.hi - fig.lo) };
    let pointed = last.is_some_and(|l| l.get("pointed").truthy() || l.get("contact").str() == Some("piercing"));
    Flight { s: flight::State { p: from, v: vel }, t: 0.0, shape: shape.to_string(), fig, d0, u0, s0, spin, hafted, pointed }
}

/// Its attitude: base to tip (unit) and its model's x.
#[derive(Debug, Clone, Copy)]
pub struct At {
    pub a: V3,
    pub e: V3,
}

/// Throw.attitude(f, t, v).
pub fn attitude(f: &Flight, t: f64, v: V3) -> At {
    if f.shape == "point" {
        let a = unit(v, f.d0);
        let mut e = sub(f.s0, scale(a, dot(f.s0, a)));
        if js::hypot3(e[0], e[1], e[2]) < 1e-6 {
            e = unit(cross(a, [0.0, 1.0, 0.0]), [1.0, 0.0, 0.0]);
        }
        return At { a, e: unit(e, [0.0, 0.0, -1.0]) };
    }
    if f.shape == "flat" {
        let th = f.spin * t;
        let a = add(scale(f.d0, js::cos(th)), f.s0, js::sin(th));
        return At { a, e: cross(a, f.u0) };
    }
    let th = std::f64::consts::PI / 2.0 - f.spin * t;
    let a = add(scale(f.d0, js::cos(th)), f.u0, js::sin(th));
    let e = if f.hafted { add(scale(f.d0, js::sin(th)), f.u0, -js::cos(th)) } else { f.s0 };
    At { a, e }
}

/// Throw.blade(f, p, at).
pub fn blade(f: &Flight, p: V3, at: &At) -> clash_core::contact::Blade {
    let base = add(p, at.a, -f.fig.balance);
    clash_core::contact::Blade { base, tip: add(base, at.a, f.fig.len) }
}

/// Throw.variant(f, at, v).
pub fn variant(f: &Flight, at: &At, v: V3) -> &'static str {
    if f.shape == "point" {
        return "point";
    }
    if f.shape == "flat" {
        return "blunt";
    }
    let d = unit(v, [0.0, 0.0, -1.0]);
    if f.pointed && dot(at.a, d) >= POINT_COS {
        return "point";
    }
    if f.hafted && dot(at.e, d) > 0.0 {
        return "edge";
    }
    "blunt"
}

/// Throw.matrix(row, b, e, voxelMetres): the model's matrix (column-major).
fn matrix(row: &Val, b: &clash_core::contact::Blade, e: V3, metres: f64) -> [f64; 16] {
    let y = unit(sub(b.tip, b.base), [0.0, 1.0, 0.0]);
    let mut x = sub(e, scale(y, dot(e, y)));
    if js::hypot3(x[0], x[1], x[2]) < 1e-6 {
        x = unit(cross(y, [0.0, 1.0, 0.0]), [1.0, 0.0, 0.0]);
    }
    let x = unit(x, [0.0, 0.0, -1.0]);
    let z = cross(x, y);
    let plate = clash_core::attack::Row::from_val(row).plate;
    let o = match plate {
        Some(p) => {
            let layers = js::max(1.0, js::round((2.0 * p.half * 1000.0) / (metres * 1000.0)));
            let back = ((layers - 1.0) / 2.0) * metres;
            add(add(b.base, y, -p.low / 1000.0), z, -back)
        }
        None => add(add(b.base, y, metres / 2.0), x, metres / 2.0),
    };
    // (Float32Array: the page's matrix holds f32s)
    let f = |v: f64| v as f32 as f64;
    [x[0], x[1], x[2], 0.0, y[0], y[1], y[2], 0.0, z[0], z[1], z[2], 0.0, o[0], o[1], o[2], 1.0].map(f)
}

/// Throw.quatOf(m).
fn quat_of(m: &[f64; 16]) -> [f64; 4] {
    let (m00, m10, m20, m01, m11, m21, m02, m12, m22) = (m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]);
    let tr = m00 + m11 + m22;
    let q = if tr > 0.0 {
        let s = (tr + 1.0).sqrt() * 2.0;
        [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4.0]
    } else if m00 > m11 && m00 > m22 {
        let s = (1.0 + m00 - m11 - m22).sqrt() * 2.0;
        [s / 4.0, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
    } else if m11 > m22 {
        let s = (1.0 + m11 - m00 - m22).sqrt() * 2.0;
        [(m01 + m10) / s, s / 4.0, (m12 + m21) / s, (m02 - m20) / s]
    } else {
        let s = (1.0 + m22 - m00 - m11).sqrt() * 2.0;
        [(m02 + m20) / s, (m12 + m21) / s, s / 4.0, (m10 - m01) / s]
    };
    let n = js::hypot(js::hypot(q[0], q[1]), js::hypot(q[2], q[3]));
    let n = if n == 0.0 || n.is_nan() { 1.0 } else { n };
    q.map(|c| c / n)
}

/// Throw.pieceAt(m): its `land` transform words.
fn piece_at(m: &[f64; 16]) -> String {
    let q = quat_of(m);
    [m[12], m[13], m[14]].iter().map(|c| int(js::round(c * 1000.0))).chain(q.iter().map(|c| int(js::round(c * 10000.0)))).collect::<Vec<_>>().join(" ")
}

/// A bot's wind-up (throwWinds' record).
#[derive(Debug, Clone)]
pub struct Wind {
    pub item: i64,
    pub weapon: String,
    pub row: Val,
    pub shape: String,
    pub hands: f64,
    pub hand: i64,
    pub since: f64,
}

/// A thing a bot threw, flown here (hurled's record).
#[derive(Debug, Clone)]
pub struct Hurled {
    pub by: i64,
    pub weapon: String,
    pub row: Val,
    pub f: Flight,
    pub born: f64,
    pub done: bool,
    pub confirmed: bool,
}

impl World {
    /// throwKnobs().
    pub fn throw_knobs(&self) -> Knobs {
        let t = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
        Knobs {
            arc_mm: t("throw.arc_mm", 2_000_000.0) / 1000.0,
            windup_ms: js::max(1.0, t("throw.windup_ms", 600_000.0) / 1000.0),
            least_pm: t("throw.least_pm", 250.0),
            drag_pm: t("shot.drag_pm", 1270.0),
            stick_voxels: t("shot.stick_voxels", 2000.0) / 1000.0,
        }
    }

    /// throwable(body, hand): what that hand would throw.
    fn throwable(&self, body: i64, hand: i64) -> Option<Wind> {
        let arms = self.arms.as_ref()?;
        let h = self.holds.get(&(body, hand))?;
        let w = h.weapon.as_deref()?;
        let shape = arms.throws.get(w).str()?.to_string();
        let row = arms.row(w)?.clone();
        let o = self.holds.get(&(body, 1 - hand));
        Some(Wind { item: h.item, weapon: w.to_string(), row, shape, hands: if o.is_some_and(|o| o.item == h.item) { 2.0 } else { 1.0 }, hand, since: 0.0 })
    }

    /// The wind-up as Thrower's ctx has it.
    pub fn winding_of(&self, body: i64) -> Val {
        match self.throw_winds.get(&body) {
            Some(w) => rec! { "hand" => w.hand as f64, "item" => w.item as f64, "since" => w.since },
            None => Val::Null,
        }
    }

    /// The `flight` question of Thrower (cb 8): the thing in `hand`'s full
    /// speed (`which` 0) or its drag a metre (1).
    pub fn throw_flight(&self, body: i64, hand: f64, hands: f64, which: f64) -> f64 {
        let Some(t) = self.throwable(body, hand as i64) else { return f64::NAN };
        let k = self.throw_knobs();
        if which == 0.0 {
            let muscle = self.figures.get(&body).map_or(1000.0, |f| f.muscle as f64);
            full_speed(&k, &t.row, hands, muscle, 1000.0)
        } else {
            drag_per_m(&k, &figures(&t.row, &t.shape))
        }
    }

    /// throwWindUp(body, hand, now): its `windup` line, or None.
    pub fn throw_wind_up(&mut self, i: usize, hand: i64, now: f64) -> Option<String> {
        let body = self.npcs[i].id;
        let mut t = self.throwable(body, hand)?;
        if self.throw_winds.contains_key(&body) || !super::down::allows(self.npcs[i].down.state, "throw") {
            return None;
        }
        t.since = now;
        self.throw_winds.insert(body, t);
        Some(format!("windup {body} {hand}"))
    }

    /// throwLetDown(body): its `letdown` line, or None.
    pub fn throw_let_down(&mut self, body: i64) -> Option<String> {
        self.throw_winds.remove(&body)?;
        Some(format!("letdown {body}"))
    }

    /// throwLaunch(body, from, dir, bodyV, now): its `throw` line (or a
    /// `letdown` under throw.least_pm), and the thing flown here.
    pub fn throw_launch(&mut self, i: usize, from: V3, dir: V3, now: f64) -> Option<String> {
        let body = self.npcs[i].id;
        let wound = self.toss_wind(body, now);
        let w = self.throw_winds.remove(&body)?;
        let k = self.throw_knobs();
        let share = share_pm(&k, now - w.since);
        if share < k.least_pm {
            return Some(format!("letdown {body}"));
        }
        let muscle = self.figures.get(&body).map_or(1000.0, |f| f.muscle as f64);
        let speed = full_speed(&k, &w.row, w.hands, muscle, 1000.0) * (share.floor() / 1000.0);
        let body_v = self.npcs[i].vel;
        let v = leaving(dir, speed, body_v);
        let mm = |a: V3| a.iter().map(|c| int(js::round(c * 1000.0))).collect::<Vec<_>>().join(" ");
        let line = format!("throw {body} {} {} {} {} {}", w.hand, int(share.floor()), mm(from), mm(dir), mm(body_v));
        let f = start(&w.row, &w.shape, from, v);
        self.npcs[i].tossed = wound;
        self.hurled.retain(|(id, _)| *id != w.item);
        self.hurled.push((w.item, Hurled { by: body, weapon: w.weapon, row: w.row, f, born: now, done: false, confirmed: false }));
        Some(line)
    }

    /// throwFloor: a thing the server has put down is no longer flown here.
    pub fn throw_floor(&mut self, arrows: &std::collections::BTreeMap<i64, crate::net::Arrow>) {
        self.hurled.retain_mut(|(item, h)| {
            let a = arrows.get(item);
            if matches!(a, Some(crate::net::Arrow::Flying { .. })) {
                h.confirmed = true;
                true
            } else {
                !(h.confirmed || a.is_some())
            }
        });
    }

    /// throwRefused: a refused throw's thing not flown; a refused wind-up none.
    pub fn throw_refused(&mut self, m: &str) -> bool {
        let (kind, rest) = if let Some(r) = m.strip_prefix("throw: ") { ("throw", r) } else if let Some(r) = m.strip_prefix("windup: ") { ("windup", r) } else { return false };
        let Some(body) = rest.strip_prefix("body ").and_then(|r| r.split(':').next()).and_then(|b| b.trim().parse::<i64>().ok()) else { return true };
        if kind == "throw" {
            self.hurled.retain(|(_, h)| h.confirmed || h.by != body);
        } else {
            self.throw_winds.remove(&body);
        }
        true
    }

    /// throwFly(now, dt): each thing flown here, a frame on.
    pub fn throw_fly(&mut self, now: f64, dt: f64) {
        if self.hurled.is_empty() || self.arms.is_none() {
            return;
        }
        let k = self.throw_knobs();
        let mm = self.voxel_mm.unwrap_or(25.0);
        let metres = mm / 1000.0;
        let mut steps = Vec::new();
        for hi in 0..self.hurled.len() {
            let (item, h) = (&self.hurled[hi].0, &self.hurled[hi].1);
            let item = *item;
            if h.done {
                continue;
            }
            if now - h.born > 15000.0 {
                self.hurled[hi].1.done = true;
                continue;
            }
            let by = h.by;
            let point = h.f.shape == "point";
            let reach = super::fly::reach_of(Some(&h.row), mm, point);
            let c = drag_per_m(&k, &h.f.fig);
            let mut t = h.f.t;
            let s = h.f.s;
            flight::fly(s, dt, c, None, 1.0, self.wind_at(s.p), &mut steps);
            let list: Vec<i64> = self.npcs.iter().filter(|n| n.id != by && self.sets.contains(&n.id) && self.vox.get(&n.id).is_some_and(|v| v.placed && v.body.count > 0)).map(|n| n.id).collect();
            for (from, to) in steps.clone() {
                let h = &self.hurled[hi].1;
                let sp = js::hypot3(h.f.s.v[0], h.f.s.v[1], h.f.s.v[2]);
                let step = dt / js::max(1.0, ((js::max(1.0, sp + 9.81 * dt) * dt) / flight::STEP_M).ceil());
                let at_a = attitude(&h.f, t, from.v);
                let at_b = attitude(&h.f, t + step, to.v);
                let (a, b) = (blade(&h.f, from.p, &at_a), blade(&h.f, to.p, &at_b));
                let mut hit: Option<(f64, i64)> = None;
                for id in &list {
                    let v = &self.vox[id];
                    if !clash_core::contact::is_near(&[a, b], v.centre, v.radius, &reach) {
                        continue;
                    }
                    let u = clash_core::contact::first_touch(Some(&a), &b, &v.body, &reach, point);
                    if u >= 0.0 && hit.is_none_or(|x| u < x.0) {
                        hit = Some((u, *id));
                    }
                }
                let m = self.throw_meets(&a, &b);
                if let Some((u, body)) = hit {
                    if m.as_ref().is_none_or(|m| u <= m.0.u) {
                        self.throw_shot(hi, item, &from, &to, t, step, u, body);
                        break;
                    }
                }
                if let Some((m, end)) = m {
                    let h = &self.hurled[hi].1;
                    let (atm, bm) = if m.u > 0.0 {
                        let p = [0, 1, 2].map(|i| from.p[i] + (to.p[i] - from.p[i]) * m.u);
                        let at = attitude(&h.f, t + step * m.u, to.v);
                        (at, blade(&h.f, p, &at))
                    } else {
                        (at_a, a)
                    };
                    let sunk = self.throw_sticks(&h.f, &atm, &m, end, to.v, &k);
                    let p0 = if sunk > 0.0 { add(bm.base, atm.a, sunk) } else { bm.base };
                    let bl = clash_core::contact::Blade { base: p0, tip: add(p0, atm.a, h.f.fig.len) };
                    let mx = matrix(&h.row, &bl, atm.e, metres);
                    let surface = live_surface([-m.normal[0], -m.normal[1], -m.normal[2]]);
                    let var = variant(&h.f, &atm, to.v);
                    self.send(&format!("meets {item} {} {surface} {var}", m.block));
                    self.send(&format!("land {item} {} {}", piece_at(&mx), if sunk > 0.0 { 1 } else { 0 }));
                    self.hurled[hi].1.done = true;
                    break;
                }
                let h = &mut self.hurled[hi].1;
                h.f.s = to;
                t += step;
                h.f.t = t;
            }
        }
    }

    /// Throw.meets(a, b): where its blade first leaves the room (tip, base,
    /// middle: the earliest), with the end that met.
    fn throw_meets(&self, a: &clash_core::contact::Blade, b: &clash_core::contact::Blade) -> Option<(Met, &'static str)> {
        let mid = |x: &clash_core::contact::Blade| [0, 1, 2].map(|i| (x.base[i] + x.tip[i]) / 2.0);
        let mut best: Option<(Met, &'static str)> = None;
        for (end, pa, pb) in [("tip", a.tip, b.tip), ("base", a.base, b.base), ("mid", mid(a), mid(b))] {
            if let Some(m) = self.meets(pa, pb) {
                if best.as_ref().is_none_or(|x| m.u < x.0.u) {
                    best = Some((m, end));
                }
            }
        }
        best
    }

    /// Throw.sticks(f, at, m, v, k): how deep a point meeting the room
    /// by its tip sinks in (Bow.landing's rule), 0 when it does not stick.
    fn throw_sticks(&self, f: &Flight, at: &At, m: &Met, end: &str, v: V3, k: &Knobs) -> f64 {
        if end != "tip" || variant(f, at, v) != "point" {
            return 0.0;
        }
        let sp = js::hypot3(v[0], v[1], v[2]);
        let d = if sp > 0.0 { scale(v, 1.0 / sp) } else { [0.0, -1.0, 0.0] };
        let into = -dot(d, m.normal);
        let least = js::max(1.0, k.stick_voxels) * VOXEL_M;
        if m.kind != "floor" && m.kind != "wood" {
            return 0.0;
        }
        let earth = m.kind == "floor";
        let sunk = js::min(if earth { 0.3 } else { 0.08 }, sp * if earth { 0.004 } else { 0.0016 });
        if !(sunk >= least && into >= if earth { 0.14 } else { 0.4 }) {
            return 0.0;
        }
        js::min(if earth { 0.3 } else { 0.08 }, sp * if earth { 0.004 } else { 0.0016 })
    }

    /// throwShot: the thing met `body` at `u` of the step: a `shot <item>`
    /// strike line from a little before there on through 0.6 m, turning as
    /// it flies, what leads it at the meeting named.
    #[allow(clippy::too_many_arguments)]
    fn throw_shot(&mut self, hi: usize, item: i64, from: &flight::State, to: &flight::State, t: f64, step: f64, u: f64, body: i64) {
        let p0 = [0, 1, 2].map(|i| from.p[i] + (to.p[i] - from.p[i]) * u);
        let v = to.v;
        let sp = js::hypot3(v[0], v[1], v[2]);
        let sp = if sp == 0.0 || sp.is_nan() { 1.0 } else { sp };
        let d = scale(v, 1.0 / sp);
        let t0 = t + step * u;
        let (back, ahead, n) = (0.1, 0.6, 9usize);
        let h = &self.hurled[hi].1;
        let mut samples = Vec::with_capacity(n);
        for i in 0..n {
            let s0 = -back + ((back + ahead) * i as f64) / (n - 1) as f64;
            let at = attitude(&h.f, t0 + s0 / sp, v);
            samples.push(blade(&h.f, add(p0, d, s0), &at));
        }
        let at = attitude(&h.f, t0, v);
        let var = variant(&h.f, &at, v);
        let (by, weapon) = (h.by, h.weapon.clone());
        let h = &mut self.hurled[hi].1;
        h.done = true;
        h.f.s = flight::State { p: p0, v };
        h.f.t = t0;
        let Some(tn) = self.npc(body) else { return };
        let Some(angles) = tn.angles.as_ref() else { return };
        let pose = super::cut::Pose { pos: tn.root.pos, yaw: tn.root.yaw, pitch: tn.root.pitch, roll: tn.root.roll, angles };
        let Some(pw) = super::cut::pose_words(self.rig.as_ref().unwrap(), &pose) else { return };
        let mut w = vec![by.to_string(), weapon, "throw".into(), var.into(), "0".into(), "0".into(), int(js::min(MAX_SPAN_MS, js::max(1.0, js::round(((back + ahead) / sp) * 1000.0)))), n.to_string()];
        for b in &samples {
            for end in [b.base, b.tip] {
                for k in 0..3 {
                    w.push(int(end[k] * 1000.0));
                }
            }
        }
        let line = format!("shot {item} {} 1 {body} A {pw} e 0", w.join(" "));
        self.send(&line);
    }
}
