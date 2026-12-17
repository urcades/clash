//! live.js: the live weapon (the force model): its trailing turn, its
//! contacts' bookkeeping and momentum, and the walls and floor it meets.
//! Line for line; pure.

use super::place::Built;
use clash_core::js;
use clash_core::val::Val;
use clash_core::vmath;

pub const ARM_PUSH_NM: f64 = 40.0;
pub const TWO_HANDS: f64 = 2.0;
pub const UNITS_PER_NS: f64 = 37.922;
pub const BODY_SHARE_KG: f64 = 2.0;
pub const MIN_SPEED: f64 = 0.6;
pub const REPEAT_MS: f64 = 250.0;
pub const WHIRL: f64 = std::f64::consts::PI;
pub const G: f64 = 9.81;
const EDGE_MOST: f64 = std::f64::consts::PI / 2.0;
const EDGE_RATE: f64 = 12.0;
const EDGE_FULL: f64 = 1.5;
pub const LIFT_MOST: f64 = 0.9;
pub const DROP_MOST: f64 = 0.6;
const STEP: f64 = 1.0 / 120.0;
pub const WARY_M: f64 = 0.1;
pub const CREEP: f64 = 0.45;
const BODY_LOW: f64 = 0.1;
const BODY_HIGH: f64 = 1.9;
pub const BODY_REACH: f64 = 0.35;
pub const SKIN: f64 = 0.01;
pub const WALL_BOUNCE: f64 = 0.2;
pub const STICK_SPEED: f64 = 3.5;
pub const STICK_COS: f64 = 0.82;
pub const EMBED: f64 = 0.03;
const PULL_LEAST: f64 = 0.3;
const PULL_PER: f64 = 0.25;
const PULL_MOST: f64 = 1.2;
pub const NEAR_WALL: f64 = 0.3;
pub const HOLD_MOST: f64 = 0.3;
const CROSS_LOOKS: usize = 8;

type V = [f64; 3];

fn finite(x: f64) -> bool {
    x.is_finite()
}
fn hyp3(a: f64, b: f64, c: f64) -> f64 {
    js::hypot3(a, b, c)
}

fn last_zone(row: &Val) -> Val {
    let z = row.get("zones").items();
    match z.last() {
        Some(l) => l.clone(),
        None => row.clone(),
    }
}

/// handMm(row): where the hand is along the row (mm from its base).
pub fn hand_mm(row: &Val, spear: bool) -> f64 {
    if spear {
        0.0
    } else {
        -js::or0(row.get("grip_mm").num())
    }
}
/// headMm(row): the middle of its head, mm from its base.
pub fn head_mm(row: &Val) -> f64 {
    let z = last_zone(row);
    let len = js::or0(len_of(row));
    let (f, t) = (z.get("from_mm"), z.get("to_mm"));
    if f.finite() && t.finite() {
        return (f.num() + t.num()) / 2.0;
    }
    len / 2.0
}
fn len_of(row: &Val) -> f64 {
    let l = row.get("length_mm");
    if matches!(l, Val::Undef | Val::Null) {
        row.get("blade_mm").num()
    } else {
        l.num()
    }
}
/// lives(row): a weapon with parts, not a plate nor the fists' soft zone.
pub fn lives(row: &Val) -> bool {
    let parts = row.get("parts").items();
    if parts.is_empty() || row.get("plate").truthy() {
        return false;
    }
    !row.get("zones").items().iter().any(|z| z.get("soft").truthy())
}
pub fn meets_walls(row: &Val) -> bool {
    if lives(row) {
        return true;
    }
    row.truthy() && !row.get("plate").truthy() && row.get("zones").items().iter().any(|z| z.get("soft").truthy())
}

/// Live.inertia's figures.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Fig {
    pub mass: f64,
    pub balance: f64,
    pub turn: f64,
    pub hand: f64,
    pub head: f64,
    pub reach: f64,
}

/// inertia(row, materials); `spear` Attack.style's spear or spear1.
pub fn inertia(row: &Val, materials: &Val, spear: bool) -> Option<Fig> {
    if !lives(row) {
        return None;
    }
    let h = hand_mm(row, spear);
    let (mut m_, mut first, mut i_) = (0.0, 0.0, 0.0);
    for p in row.get("parts").items() {
        let Some(g) = super::weapons::part_grams(p, materials) else { continue };
        if !(g > 0.0) {
            continue;
        }
        let m = g / 1000.0;
        let r1 = (p.get("from_mm").num() - h) / 1000.0;
        let r2 = (p.get("to_mm").num() - h) / 1000.0;
        m_ += m;
        first += (m * (r1 + r2)) / 2.0;
        i_ += (m * (r1 * r1 + r1 * r2 + r2 * r2)) / 3.0;
    }
    if !(m_ > 0.0) || !(i_ > 0.0) {
        return None;
    }
    let len = js::or0(len_of(row));
    Some(Fig { mass: m_, balance: first / m_, turn: i_, hand: h, head: (head_mm(row) - h) / 1000.0, reach: (len - h) / 1000.0 })
}

pub fn push(grip: f64, strength: f64, push_pm: f64) -> f64 {
    ARM_PUSH_NM * (if grip >= 2.0 { TWO_HANDS } else { 1.0 }) * js::max(0.0, js::min(1.0, if finite(strength) { strength } else { 1.0 })) * (if push_pm > 0.0 && push_pm != 1000.0 { push_pm / 1000.0 } else { 1.0 })
}
pub fn whirl(f: &Fig, tau: f64) -> f64 {
    js::sqrt((2.0 * (tau + f.mass * G * f.balance.abs()) / f.turn) * WHIRL)
}
pub fn wrap(a: f64) -> f64 {
    a - 2.0 * std::f64::consts::PI * js::round(a / (2.0 * std::f64::consts::PI))
}

/// The trailing state.
#[derive(Debug, Clone, Copy, Default)]
pub struct State {
    pub yaw: f64,
    pub pitch: f64,
    pub wy: f64,
    pub wp: f64,
    pub ty: f64,
    pub tp: f64,
    pub edge: f64,
}
pub fn create(yaw: f64, pitch: f64) -> State {
    State { yaw, pitch, wy: 0.0, wp: 0.0, ty: yaw, tp: pitch, edge: 0.0 }
}
pub fn aim(p: f64) -> f64 {
    js::max(-DROP_MOST, js::min(LIFT_MOST, if finite(p) { p } else { 0.0 }))
}

/// step(s, target, fig, tau, dt, elev).
pub fn step(s: &mut State, target: (f64, f64), fig: Option<&Fig>, tau: f64, dt: f64, elev: f64) {
    let (tyaw, tpitch) = target;
    let Some(fig) = fig.filter(|_| dt > 0.0) else {
        s.yaw = tyaw;
        s.pitch = tpitch;
        s.wy = 0.0;
        s.wp = 0.0;
        s.ty = tyaw;
        s.tp = tpitch;
        return;
    };
    let n = js::max(1.0, (dt / STEP).ceil());
    let h = dt / n;
    let vty = wrap(tyaw - s.ty) / dt;
    let vtp = (tpitch - s.tp) / dt;
    let i_ = fig.turn;
    let alpha = tau / i_;
    let most = whirl(fig, tau);
    let grav = (fig.mass * G * fig.balance * js::cos(elev)) / i_;
    let n = n as usize;
    for i in 1..=n {
        let fi = i as f64;
        let ty = s.ty + vty * h * fi;
        let tp = s.tp + vtp * h * fi;
        let ey = wrap(ty - s.yaw);
        let ep = tp - s.pitch;
        let e = js::hypot(ey, ep);
        let up = if e > 0.0 { js::min(0.0, ep / e) } else { 0.0 };
        let free = js::max(up * grav + js::sqrt(js::max(alpha * alpha - grav * grav * (1.0 - up * up), 0.0)), alpha * 0.2);
        let toward = if e > 0.0 { js::min(js::sqrt(2.0 * free * e), e / h) } else { 0.0 };
        let dy = if e > 0.0 { (ey / e) * toward + vty } else { vty };
        let dp = if e > 0.0 { (ep / e) * toward + vtp } else { vtp };
        let mut ay = (dy - s.wy) / h;
        let mut ap = (dp - s.wp) / h + grav;
        let a = js::hypot(ay, ap);
        if a > alpha {
            ay *= alpha / a;
            ap *= alpha / a;
        }
        s.wy += ay * h;
        s.wp += (ap - grav) * h;
        let w = js::hypot(s.wy, s.wp);
        if w > most {
            s.wy *= most / w;
            s.wp *= most / w;
        }
        s.yaw = wrap(s.yaw + s.wy * h);
        s.pitch += s.wp * h;
        if s.pitch > LIFT_MOST {
            s.pitch = LIFT_MOST;
            s.wp = js::min(0.0, s.wp);
        }
        if s.pitch < -DROP_MOST {
            s.pitch = -DROP_MOST;
            s.wp = js::max(0.0, s.wp);
        }
    }
    s.ty = wrap(tyaw);
    s.tp = tpitch;
}
/// offset(s): how far the arm turns the weapon from its carried pose (yaw, pitch).
pub fn offset(s: &State) -> (f64, f64) {
    (wrap(s.yaw - s.ty), s.pitch)
}

pub fn momentum(fig: Option<&Fig>, r: f64, v: V, axis: V) -> f64 {
    let Some(fig) = fig else { return 0.0 };
    let ax = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    let perp = hyp3(v[0] - ax * axis[0], v[1] - ax * axis[1], v[2] - ax * axis[2]);
    let rr = js::max(r.abs(), 1e-3);
    let shown = js::min(fig.mass, fig.turn / (rr * rr));
    ((fig.mass + BODY_SHARE_KG) * js::max(ax, 0.0) + shown * perp) * UNITS_PER_NS
}
pub fn head_at(row: &Val, base: V, tip: V) -> V {
    let len = js::or0(len_of(row));
    let k = if len > 0.0 { head_mm(row) / len } else { 1.0 };
    [0, 1, 2].map(|j| base[j] + (tip[j] - base[j]) * k)
}

/// A blade: base and tip, world.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Blade {
    pub base: V,
    pub tip: V,
}

/// A fighter's live-contact bookkeeping (Live.tracker).
#[derive(Debug, Clone, Default)]
pub struct Tracker {
    pub prev: Option<(Blade, Option<V>, Option<i64>)>,
    pub armed: std::collections::HashMap<i64, bool>,
    pub last: std::collections::HashMap<i64, f64>,
}

/// relative(tr, row, blade, otherAt, dt, other): the path, the head's velocity, its speed.
pub struct Relative {
    pub samples: [Blade; 2],
    pub v: V,
    pub speed: f64,
    pub moved: V,
}
pub fn relative(tr: &Tracker, row: &Val, blade: &Blade, other_at: Option<V>, dt: f64, other: Option<i64>) -> Option<Relative> {
    let (pb, pat, pother) = tr.prev.as_ref()?;
    if !(dt > 0.0) || *pother != other {
        return None;
    }
    let moved = match (other_at, pat) {
        (Some(o), Some(p)) => [o[0] - p[0], o[1] - p[1], o[2] - p[2]],
        _ => [0.0; 3],
    };
    let back = |p: V| [p[0] + moved[0], p[1] + moved[1], p[2] + moved[2]];
    let s0 = Blade { base: back(pb.base), tip: back(pb.tip) };
    let s1 = *blade;
    let (h0, h1) = (head_at(row, s0.base, s0.tip), head_at(row, s1.base, s1.tip));
    let v = [0, 1, 2].map(|k| (h1[k] - h0[k]) / dt);
    Some(Relative { samples: [s0, s1], v, speed: hyp3(v[0], v[1], v[2]), moved })
}
pub fn may(tr: &mut Tracker, id: i64, touching: bool, speed: f64, now: f64) -> bool {
    if !touching {
        tr.armed.insert(id, true);
        return false;
    }
    if tr.armed.get(&id) == Some(&false) {
        return false;
    }
    if let Some(last) = tr.last.get(&id) {
        if now - last < REPEAT_MS {
            return false;
        }
    }
    tr.armed.insert(id, false);
    speed >= MIN_SPEED
}
pub fn sent(tr: &mut Tracker, id: i64, now: f64) {
    tr.armed.insert(id, false);
    tr.last.insert(id, now);
}
pub fn keep(tr: &mut Tracker, blade: Option<&Blade>, other_at: Option<V>, other: Option<i64>) {
    tr.prev = blade.map(|b| (*b, other_at, other));
}
/// line(strikeLine): `live …` for `strike …`.
pub fn line(strike: &str) -> Option<String> {
    strike.strip_prefix("strike ").map(|t| format!("live {t}"))
}
/// contact(row, v, axis): "point", "blunt" or "edge".
pub fn contact(row: &Val, v: V, axis: V) -> &'static str {
    let z = last_zone(row);
    let sp = hyp3(v[0], v[1], v[2]);
    let ax = if sp > 0.0 { (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / sp } else { 0.0 };
    if z.get("pointed").truthy() && ax > 0.7 {
        return "point";
    }
    if z.get("contact").str() == Some("blunt") {
        "blunt"
    } else {
        "edge"
    }
}
pub fn edge_turn(s: &mut State, edge_now: V, axis: V, v: V, dt: f64) -> f64 {
    let ax = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    let p = [v[0] - ax * axis[0], v[1] - ax * axis[1], v[2] - ax * axis[2]];
    let sp = hyp3(p[0], p[1], p[2]);
    let mut want = 0.0;
    if sp > 1e-3 {
        let c = (edge_now[0] * p[0] + edge_now[1] * p[1] + edge_now[2] * p[2]) / sp;
        let x = [edge_now[1] * p[2] - edge_now[2] * p[1], edge_now[2] * p[0] - edge_now[0] * p[2], edge_now[0] * p[1] - edge_now[1] * p[0]];
        let sn = (x[0] * axis[0] + x[1] * axis[1] + x[2] * axis[2]) / sp;
        want = js::max(-EDGE_MOST, js::min(EDGE_MOST, vmath::atan2(sn, c))) * js::min(1.0, sp / EDGE_FULL);
    }
    let most = EDGE_RATE * js::max(0.0, dt);
    s.edge += js::max(-most, js::min(most, want - s.edge));
    s.edge
}
pub fn roll_matrix(m: &mut [f64; 16], turn: f64, side: f64) {
    if turn == 0.0 || turn.is_nan() {
        return;
    }
    let (c, s) = (js::cos(turn), js::sin(turn));
    for r in 0..3 {
        let (x, z) = (m[r], m[8 + r]);
        m[12 + r] -= x * side;
        m[r] = c * x - s * z;
        m[8 + r] = s * x + c * z;
        m[12 + r] += m[r] * side;
    }
}

fn gap(pos: V, b: &Blade) -> f64 {
    let (a, t) = (b.base, b.tip);
    let (dx, dz) = (t[0] - a[0], t[2] - a[2]);
    let dd = dx * dx + dz * dz;
    let u = if dd > 0.0 { js::max(0.0, js::min(1.0, ((pos[0] - a[0]) * dx + (pos[2] - a[2]) * dz) / dd)) } else { 0.0 };
    js::hypot(pos[0] - (a[0] + dx * u), pos[2] - (a[2] + dz * u))
}
/// wary(pos, blade, radius, goal).
pub fn wary(pos: V, blade: Option<&Blade>, radius: f64, goal: Option<V>) -> bool {
    let Some(b) = blade else { return false };
    let (a, t) = (b.base, b.tip);
    if js::max(a[1], t[1]) < BODY_LOW || js::min(a[1], t[1]) > BODY_HIGH {
        return false;
    }
    let now = gap(pos, b);
    if !(now < radius + WARY_M) || now < radius {
        return false;
    }
    let to_base = |p: V| js::hypot(p[0] - a[0], p[2] - a[2]);
    goal.is_none_or(|g| to_base(g) < to_base(pos) - 1e-3)
}

pub fn presented(fig: Option<&Fig>, r: f64) -> f64 {
    let Some(f) = fig else { return 0.0 };
    let rr = js::max(r.abs(), 1e-3);
    js::min(f.mass, f.turn / (rr * rr))
}
pub fn knock(s: &mut State, fig: &Fig, r: f64, dir: V, j: f64, axis: V) {
    if j == 0.0 || !j.is_finite() {
        return;
    }
    let h = js::hypot(axis[0], axis[2]);
    let across = if h > 1e-6 { (dir[0] * axis[2] - dir[2] * axis[0]) / h } else { 0.0 };
    let k = (j * r) / fig.turn;
    s.wy += k * across;
    s.wp += k * dir[1];
}
/// closest(a0, a1, b0, b1): (ta, tb, d).
pub fn closest(a0: V, a1: V, b0: V, b1: V) -> (f64, f64, f64) {
    let sub = |p: V, q: V| [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    let dot = |p: V, q: V| p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    let (u, v, w) = (sub(a1, a0), sub(b1, b0), sub(a0, b0));
    let (aa, bb, cc, dd, ee) = (dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w));
    let den = aa * cc - bb * bb;
    let clamp = |x: f64| js::max(0.0, js::min(1.0, x));
    let mut ta = if den > 1e-12 { clamp((bb * ee - cc * dd) / den) } else { 0.0 };
    let tb = if cc > 1e-12 { clamp((bb * ta + ee) / cc) } else { 0.0 };
    ta = if aa > 1e-12 { clamp((bb * tb - dd) / aa) } else { 0.0 };
    let p = [0, 1, 2].map(|k| a0[k] + u[k] * ta);
    let q = [0, 1, 2].map(|k| b0[k] + v[k] * tb);
    (ta, tb, hyp3(p[0] - q[0], p[1] - q[1], p[2] - q[2]))
}

/// outOf's answer.
#[derive(Debug, Clone, Copy)]
pub struct Out {
    pub depth: f64,
    pub normal: V,
    pub floor: bool,
    pub tip: bool,
    pub at: V,
    pub block: i64,
}
pub fn out_of(b: &Blade, place: &Built) -> Out {
    let a = place.out_point(b.tip);
    let c = place.out_point(b.base);
    let o = if a.depth >= c.depth { Out { depth: a.depth, normal: a.normal, floor: a.floor, tip: true, at: b.tip, block: a.block } } else { Out { depth: c.depth, normal: c.normal, floor: c.floor, tip: false, at: b.base, block: c.block } };
    if o.depth > 0.0 {
        return o;
    }
    let Some(m) = place.segment(b.base, b.tip) else { return o };
    let n = m.normal.map(|v| if v == 0.0 { 0.0 } else { -v });
    Out { depth: SKIN, normal: n, floor: n[1] < -0.5, tip: true, at: m.at, block: m.block as i64 }
}
pub fn blend(b0: &Blade, b1: &Blade, g: f64) -> Blade {
    Blade { base: [0, 1, 2].map(|k| b0.base[k] + (b1.base[k] - b0.base[k]) * g), tip: [0, 1, 2].map(|k| b0.tip[k] + (b1.tip[k] - b0.tip[k]) * g) }
}
/// crossing(b0, b1): the share where it first goes out, or −1.
pub fn crossing(b0: &Blade, b1: &Blade, place: &Built) -> f64 {
    if out_of(b0, place).depth > 0.0 {
        return -1.0;
    }
    let mut g = f64::INFINITY;
    for tip in [true, false] {
        let (p0, p1) = if tip { (b0.tip, b1.tip) } else { (b0.base, b1.base) };
        if place.out_point(p1).depth <= 0.0 {
            continue;
        }
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..20 {
            let m = (lo + hi) / 2.0;
            let q = [0, 1, 2].map(|k| p0[k] + (p1[k] - p0[k]) * m);
            if place.out_point(q).depth > 0.0 {
                hi = m;
            } else {
                lo = m;
            }
        }
        g = js::min(g, hi);
    }
    if g != f64::INFINITY {
        return g;
    }
    for tip in [true, false] {
        let (p0, p1) = if tip { (b0.tip, b1.tip) } else { (b0.base, b1.base) };
        if let Some(m) = place.segment(p0, p1) {
            g = js::min(g, m.t);
        }
    }
    if g == f64::INFINITY {
        let mut k = 1;
        while k <= CROSS_LOOKS && g == f64::INFINITY {
            let n = CROSS_LOOKS as f64;
            if out_of(&blend(b0, b1, k as f64 / n), place).depth > 0.0 {
                let (mut lo, mut hi) = ((k - 1) as f64 / n, k as f64 / n);
                for _ in 0..16 {
                    let m = (lo + hi) / 2.0;
                    if out_of(&blend(b0, b1, m), place).depth > 0.0 {
                        hi = m;
                    } else {
                        lo = m;
                    }
                }
                g = hi;
            }
            k += 1;
        }
    }
    if g == f64::INFINITY {
        -1.0
    } else {
        g
    }
}

/// meeting(b0, b1, g).
#[derive(Debug, Clone, Copy)]
pub struct Meeting {
    pub tip: bool,
    pub normal: V,
    pub floor: bool,
    pub block: i64,
    pub v: V,
    pub into: f64,
    pub glance: bool,
}
pub fn meeting(b0: &Blade, b1: &Blade, g: f64, place: &Built, glance_pm: f64) -> Meeting {
    let deeper = out_of(&blend(b0, b1, js::min(1.0, g + 1e-3)), place);
    let n = deeper.normal;
    let (e0, e1) = if deeper.tip { (b0.tip, b1.tip) } else { (b0.base, b1.base) };
    let v = [0, 1, 2].map(|k| e1[k] - e0[k]);
    let sp = hyp3(v[0], v[1], v[2]);
    let into = if sp > 0.0 { js::max(0.0, v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / sp } else { 1.0 };
    Meeting { tip: deeper.tip, normal: n, floor: deeper.floor, block: deeper.block, v, into, glance: into < glance_pm }
}

pub fn sticks(row: &Val, tip: bool, v: V, axis: V, normal: V, matter_bite: Option<f64>) -> bool {
    let z = last_zone(row);
    if !z.get("pointed").truthy() || !tip {
        return false;
    }
    if let Some(b) = matter_bite {
        if !(b > 0.0) {
            return false;
        }
    }
    let sp = hyp3(v[0], v[1], v[2]);
    let along = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
    let into = axis[0] * normal[0] + axis[1] * normal[1] + axis[2] * normal[2];
    along >= STICK_SPEED && sp > 0.0 && along / sp >= STICK_COS && into >= STICK_COS
}
pub fn bites(row: &Val, v: V, axis: V, normal: V, matter_bite: Option<f64>) -> bool {
    let Some(bite) = matter_bite.filter(|b| *b > 0.0) else { return false };
    let z = last_zone(row);
    if z.get("contact").str() != Some("edged") {
        return false;
    }
    let sp = hyp3(v[0], v[1], v[2]);
    let into = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
    let along = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]).abs();
    sp > 0.0 && into >= bite && along < into
}
pub fn pull_ms(speed: f64, tau: f64) -> f64 {
    let t = PULL_LEAST + (PULL_PER * js::max(0.0, speed) / STICK_SPEED) * (ARM_PUSH_NM / js::max(1e-6, tau));
    js::round(1000.0 * js::max(PULL_LEAST, js::min(PULL_MOST, t)))
}
fn turn_grad(p: V, sh: V, yaw: f64) -> (V, V) {
    let r = [p[0] - sh[0], p[1] - sh[1], p[2] - sh[2]];
    let a = [js::cos(yaw), 0.0, -js::sin(yaw)];
    ([r[2], 0.0, -r[0]], [-a[2] * r[1], a[2] * r[0] - a[0] * r[2], a[0] * r[1]])
}

/// wallOf's answer.
#[derive(Debug, Clone, Copy)]
pub struct Wall {
    pub depth: f64,
    pub g: [f64; 2],
    pub normal: V,
    pub floor: bool,
    pub tip: bool,
    pub at: V,
    pub yaw: f64,
    pub pitch: f64,
    pub pos: Option<V>,
    pub block: i64,
}
pub fn wall_of(s: &State, blade: &Blade, sh: V, yaw: f64, pos: Option<V>, place: &Built) -> Option<Wall> {
    let o = out_of(blade, place);
    if !(o.depth > -NEAR_WALL) {
        return None;
    }
    let (dy, dp) = turn_grad(o.at, sh, yaw);
    let n = o.normal;
    let g = [dy[0] * n[0] + dy[1] * n[1] + dy[2] * n[2], dp[0] * n[0] + dp[1] * n[1] + dp[2] * n[2]];
    Some(Wall { depth: o.depth, g, normal: n, floor: o.floor, tip: o.tip, at: o.at, yaw: s.yaw, pitch: s.pitch, pos, block: o.block })
}
/// against(s, wall, pos): (depth, speed) when held.
pub fn against(s: &mut State, wall: &Wall, pos: Option<V>) -> Option<(f64, f64)> {
    let [gy, gp] = wall.g;
    let g2 = gy * gy + gp * gp;
    let n = wall.normal;
    let moved = match (pos, wall.pos) {
        (Some(p), Some(w)) => (p[0] - w[0]) * n[0] + (p[1] - w[1]) * n[1] + (p[2] - w[2]) * n[2],
        _ => 0.0,
    };
    let d = wall.depth + moved + gy * wrap(s.yaw - wall.yaw) + gp * (s.pitch - wall.pitch);
    if !(d > 0.0) || !(g2 > 1e-6) {
        return None;
    }
    let (mut ty, mut tp) = ((gy * d) / g2, (gp * d) / g2);
    let t = js::hypot(ty, tp);
    if t > HOLD_MOST {
        ty *= HOLD_MOST / t;
        tp *= HOLD_MOST / t;
    }
    s.yaw = wrap(s.yaw - ty);
    s.pitch -= tp;
    let vin = s.wy * gy + s.wp * gp;
    if vin > 0.0 {
        let k = ((1.0 + WALL_BOUNCE) * vin) / g2;
        s.wy -= k * gy;
        s.wp -= k * gp;
    }
    Some((d, js::max(0.0, vin)))
}
pub fn hold_at(p: V, want: V, sh: V, yaw: f64) -> (f64, f64) {
    let (dy, dp) = turn_grad(p, sh, yaw);
    let e = [want[0] - p[0], want[1] - p[1], want[2] - p[2]];
    let dot = |u: V, v: V| u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    let (a, b, c, u, v) = (dot(dy, dy), dot(dy, dp), dot(dp, dp), dot(dy, e), dot(dp, e));
    let det = a * c - b * b;
    if !(det.abs() > 1e-9) {
        return (0.0, 0.0);
    }
    let (mut y, mut q) = ((c * u - b * v) / det, (a * v - b * u) / det);
    let t = js::hypot(y, q);
    if t > HOLD_MOST {
        y *= HOLD_MOST / t;
        q *= HOLD_MOST / t;
    }
    (y, q)
}
pub fn embed_at(at: V, axis: V) -> V {
    [0, 1, 2].map(|k| at[k] + axis[k] * EMBED)
}
/// surfaceOf(normal).
pub fn surface_of(n: V) -> i64 {
    if n[1] < -0.5 {
        0
    } else if n[1] > 0.5 {
        5
    } else if n[0] > 0.0 {
        1
    } else if n[0] < 0.0 {
        2
    } else if n[2] > 0.0 {
        3
    } else {
        4
    }
}
/// stoneLine(id, hand, attack, end, v, axis, surface, normal, block).
#[allow(clippy::too_many_arguments)]
pub fn stone_line(id: i64, left: bool, attack: Option<&str>, tip: bool, v: V, axis: V, floor: bool, normal: V, block: Option<i64>) -> String {
    let speed = hyp3(v[0], v[1], v[2]);
    let cos = if speed > 0.0 { (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]).abs() / speed } else { 0.0 };
    let s = if floor {
        0
    } else if normal[1] > 0.5 {
        5
    } else if normal[0] > 0.0 {
        1
    } else if normal[0] < 0.0 {
        2
    } else if normal[2] > 0.0 {
        3
    } else {
        4
    };
    let tail = match block {
        Some(b) if b >= 0 => format!(" {b}"),
        _ => String::new(),
    };
    format!(
        "stone {id} {} {} {} {} {} {s}{tail}",
        if left { 0 } else { 1 },
        attack.unwrap_or("-"),
        if tip { 1000 } else { 0 },
        js::show(js::min(1000.0, js::round(cos * 1000.0))),
        js::show(js::min(1_000_000.0, js::round(speed * 1000.0)))
    )
}

/// A fighter's live weapon (main.js liveStates' record): its trailing
/// state, what it carries, and what its frame (liveFrame, liveWalls) last
/// found of it.
#[derive(Debug, Clone)]
pub struct Lag {
    pub s: State,
    pub row: Val,
    pub grip: f64,
    pub left: bool,
    pub weapon: String,
    pub elev: f64,
    pub wall: Option<Wall>,
    pub hit: Option<(f64, f64)>,
    pub prev_tip: Option<V>,
    pub vel: Option<V>,
}
