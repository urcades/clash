//! The bots' clicked swings striking (main.js beginCut, cutFrame,
//! sendStrike, finishCut, swingWall; Bout.strikeLine, firstTouch,
//! lastTouch, answer; Cut.request, markThrust, thrustAt, whole, nearby,
//! fromSkin): each frame of the active stage, the blade's sweep since the
//! last frame is tested against the bodies placed this frame and the
//! other fighter's held weapons; the first touch sends the `strike` line
//! (once a swing), felt at once (contactFelt), its `struck` reply stops
//! the swing where the server says and the struck body leans.
//!
//! Not here (TODO(6e)): pieces and corpses as targets, held changes and
//! their reveal (Cut.release: the page's drawing), paint, the snow, a
//! point stuck in a wall (stuckBy), fromSkin's head-zone-only preview.

use super::live::{self, Blade};
use super::npc::Swung;
use super::world::World;
use clash_core::attack::{self, Stage};
use clash_core::contact::{self, Reach};
use clash_core::js;
use clash_core::val::Val;

type V = [f64; 3];

const PATH_SAMPLES: usize = 12;
const MAX_SAMPLES: usize = 64;
const MAX_TARGETS: usize = 8;
const MAX_SPAN_MS: f64 = 2000.0;
const REVEAL_AFTER_MS: f64 = 400.0;
const AFTER_REPLY_MS: f64 = 50.0;
const THRUST_COS: f64 = 0.82;

/// A sample of the blade with its thrust flag (markThrust's, thrustAt's).
#[derive(Debug, Clone, Copy)]
pub struct SBlade {
    pub base: V,
    pub tip: V,
    pub thrust: Option<bool>,
}

impl SBlade {
    fn of(b: (V, V)) -> SBlade {
        SBlade { base: b.0, tip: b.1, thrust: None }
    }
    fn c(&self) -> contact::Blade {
        contact::Blade { base: self.base, tip: self.tip }
    }
    fn l(&self) -> Blade {
        Blade { base: self.base, tip: self.tip }
    }
}

/// A fighter's cut (beginCut's record).
#[derive(Debug, Clone)]
pub struct Cut {
    pub swing: Swung,
    pub active_end: f64,
    pub prev_blade: Option<SBlade>,
    pub prev_u: f64,
    pub prev_at: f64,
    pub prev_arm: Option<SBlade>,
    pub sent_at: Option<f64>,
    pub reply_at: Option<f64>,
    pub u_at: f64,
    pub u_end: f64,
    pub travel: Option<V>,
    pub targets: Vec<i64>,
    pub pending: bool,
    /// thrustAt's state: where the point last was, its last flag
    pub thrust: Option<(Option<V>, Option<bool>)>,
    pub at: Option<V>,
    pub charge: f64,
    pub blunt: bool,
    pub span_ms: f64,
    pub met: Option<usize>,
    pub contact: &'static str,
    pub felt: bool,
    /// `other`: the body it was begun at; `q`: the voxel changes it holds (Cut.pending)
    pub other: Option<i64>,
    pub q: Vec<(i64, Vec<(crate::net::Voxel, bool)>)>,
}

/// A strike's tag (Bout.tag): its owner and its swing's number.
pub type Tag = (i64, i64);

/// Cut.finishAt(c).
fn finish_at(c: &Cut) -> f64 {
    if let Some(r) = c.reply_at {
        return js::max(c.active_end, r + AFTER_REPLY_MS);
    }
    js::max(c.active_end, c.sent_at.map_or(f64::NEG_INFINITY, |s| s + REVEAL_AFTER_MS))
}

/// Cut.stopAt(uAt, stoppedPm, uNow, uEnd).
pub fn stop_at(u_at: f64, stopped_pm: f64, u_now: f64, u_end: f64) -> f64 {
    js::max(u_now, u_at + ((u_end - u_at) * js::min(1000.0, stopped_pm)) / 1000.0)
}

fn zones_of(row: &Val) -> &[Val] {
    let z = row.get("zones");
    if matches!(z.inner(), Val::Arr(_)) { z.items() } else { &[] }
}

fn length_of(row: &Val) -> f64 {
    let l = row.get("length_mm");
    let v = if l.is_undef() || matches!(l.inner(), Val::Null) { row.get("blade_mm").num() } else { l.num() };
    if v.is_nan() { 0.0 } else { v }
}

/// Attack.drivesIn(swing, weapon).
fn drives_in(s: &attack::Swing, row: &Val) -> bool {
    let st = attack::style(Some(&attack::Row::from_val(row)), None);
    if matches!(st, attack::Style::Spear | attack::Style::Spear1 | attack::Style::Fists | attack::Style::Dagger) {
        return true;
    }
    let z = zones_of(row);
    z.last().is_some_and(|l| l.get("pointed").truthy()) && (s.variant == "stab" || s.variant == "lunge")
}

/// Cut's pointT(reach): the middle of its last pointed zone (fraction), or −1.
fn point_t(reach: &Reach) -> f64 {
    let Reach::Box(p) = reach else { return -1.0 };
    for z in p.zones.iter().rev() {
        if z.point {
            let len = p.length_mm;
            return (z.from_mm / len + z.to_mm / len) / 2.0;
        }
    }
    -1.0
}

fn point_on(b: &SBlade, t: f64) -> V {
    [0, 1, 2].map(|k| b.base[k] + (b.tip[k] - b.base[k]) * t)
}

fn hyp(v: V) -> f64 {
    js::hypot(js::hypot(v[0], v[1]), v[2])
}

fn travel_cos(b: &SBlade, d: V, still: f64) -> f64 {
    let ax = [b.tip[0] - b.base[0], b.tip[1] - b.base[1], b.tip[2] - b.base[2]];
    let (dd, aa) = (hyp(d), hyp(ax));
    if dd < still || aa == 0.0 {
        return 0.0;
    }
    (d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]).abs() / (dd * aa)
}

/// Cut.markThrust(samples, reach, thrustCos, voxelMm).
fn mark_thrust(samples: &mut [SBlade], reach: &Reach, cos: f64, mm: f64) {
    let t = point_t(reach);
    if t < 0.0 || samples.is_empty() {
        return;
    }
    let still = mm / 4000.0;
    let pts: Vec<V> = samples.iter().map(|s| point_on(s, t)).collect();
    for k in 0..samples.len() {
        let mut d = [0.0; 3];
        for j in (0..k).rev() {
            d = [0, 1, 2].map(|i| pts[k][i] - pts[j][i]);
            if hyp(d) >= still {
                break;
            }
        }
        if !(hyp(d) >= still) {
            for j in k + 1..samples.len() {
                d = [0, 1, 2].map(|i| pts[j][i] - pts[k][i]);
                if hyp(d) >= still {
                    break;
                }
            }
        }
        samples[k].thrust = Some(travel_cos(&samples[k], d, still) >= cos);
    }
}

/// Cut.thrustAt(state, blade, reach, thrustCos, voxelMm, ahead).
fn thrust_at(state: &mut (Option<V>, Option<bool>), blade: &mut SBlade, reach: &Reach, cos: f64, mm: f64, ahead: Option<&SBlade>) {
    let t = point_t(reach);
    if t < 0.0 {
        return;
    }
    let still = mm / 4000.0;
    let p = point_on(blade, t);
    let mut d = None;
    if let Some(at) = state.0 {
        let back = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
        if hyp(back) >= still {
            d = Some(back);
            state.0 = Some(p);
        }
    } else {
        state.0 = Some(p);
    }
    if d.is_none() {
        if let Some(a) = ahead {
            let q = point_on(a, t);
            d = Some([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
        }
    }
    let flag = match d {
        Some(d) => travel_cos(blade, d, still) >= cos,
        None => state.1.unwrap_or(matches!(reach, Reach::Box(p) if p.thrust)),
    };
    blade.thrust = Some(flag);
    state.1 = Some(flag);
}

/// Cut's thrustOf(blade, reach).
fn thrust_of(b: &SBlade, reach: &Reach) -> bool {
    b.thrust.unwrap_or(match reach {
        Reach::Box(p) => p.thrust,
        Reach::Sphere(_) => false,
    })
}

/// Cut.head(weapon, voxelMm): (from, to, contact).
fn head(row: &Val) -> Option<(f64, f64, String)> {
    let z = zones_of(row);
    let len = length_of(row);
    let last = z.last()?;
    if !(len > 0.0) {
        return None;
    }
    let c = |x: f64| js::max(0.0, js::min(1.0, x));
    Some((c(last.get("from_mm").num() / len), c(last.get("to_mm").num() / len), last.get("contact").str().unwrap_or("").to_string()))
}

/// The meet.* knobs (meetKnobs): forearm, forearm half, grip half (mm).
struct Meet {
    fore: f64,
    fore_half: f64,
    grip_half: f64,
}

/// Cut.whole(weapon, meet) as wholeOf takes it: the row with its grip
/// (the zones moved on), backMm, handMm, the forearm's row.
struct Whole {
    row: Val,
    reach: Reach,
    len: f64,
    back_mm: f64,
    hand_mm: f64,
    arm_reach: Option<Reach>,
    fore: f64,
}

fn whole_of(row: &Val, s: &attack::Swing, k: &Meet, mm: f64) -> Option<Whole> {
    let zones = zones_of(row);
    let len = length_of(row);
    if zones.is_empty() || !(len > 0.0) || row.get("plate").truthy() {
        return None;
    }
    let last = zones.last().unwrap();
    let contact = last.get("contact").str().unwrap_or("");
    let pointed = last.get("pointed").truthy();
    let short = zones.len() == 1 && pointed && (contact == "edged" || contact == "piercing") && len < 400.0;
    let spear = pointed && contact == "piercing" && !(last.get("spikes").or(0.0) > 0.0) && !short;
    let grip = js::max(0.0, row.get("grip_mm").or(0.0));
    let fore = js::max(0.0, k.fore);
    if !(grip > 0.0) && !(fore > 0.0) {
        return None;
    }
    let blunt = |from: f64, to: f64, half: f64, soft: bool| {
        let mut z = Val::obj();
        z.set("from_mm", from.into());
        z.set("to_mm", to.into());
        z.set("contact", "blunt".into());
        z.set("half_thickness_mm", js::max(0.0, half).into());
        z.set("contact_area", 1900.0.into());
        z.set("pointed", false.into());
        z.set("soft", soft.into());
        z.set("spikes", 0.0.into());
        z
    };
    let whole_row = if grip > 0.0 {
        let mut r = row.clone();
        let mut zs = vec![blunt(0.0, grip, k.grip_half, false)];
        for z in zones {
            let mut z = z.clone();
            z.set("from_mm", (z.get("from_mm").num() + grip).into());
            z.set("to_mm", (z.get("to_mm").num() + grip).into());
            zs.push(z);
        }
        r.set("zones", Val::Arr(zs));
        r.set("length_mm", (len + grip).into());
        r.set("blade_mm", Val::Undef);
        r
    } else {
        row.clone()
    };
    let arm_reach = (fore > 0.0).then(|| {
        let mut a = Val::obj();
        a.set("zones", Val::Arr(vec![blunt(0.0, fore, k.fore_half, true)]));
        a.set("length_mm", fore.into());
        a.set("grip_mm", 0.0.into());
        super::fly::reach_of(Some(&a), mm, false)
    });
    let reach = super::fly::reach_of(Some(&whole_row), mm, drives_in(s, row));
    Some(Whole { row: whole_row, reach, len, back_mm: grip, hand_mm: if spear { 0.0 } else { grip }, arm_reach, fore })
}

impl Whole {
    /// Cut.wholeBlade(b, len, backMm).
    fn blade(&self, b: &SBlade) -> SBlade {
        if !(self.back_mm > 0.0) || !(self.len > 0.0) {
            return *b;
        }
        let k = self.back_mm / self.len;
        SBlade { base: [0, 1, 2].map(|i| b.base[i] + (b.base[i] - b.tip[i]) * k), ..*b }
    }
    /// Cut.armBlade(b, len, handMm, foreMm, edge).
    fn arm(&self, b: &SBlade, edge: Option<V>) -> Option<SBlade> {
        if self.arm_reach.is_none() || !(self.len > 0.0) || !(self.fore > 0.0) {
            return None;
        }
        let d = [b.tip[0] - b.base[0], b.tip[1] - b.base[1], b.tip[2] - b.base[2]];
        let l = hyp(d);
        if !(l > 0.0) {
            return None;
        }
        let a = d.map(|x| x / l);
        let m = 1.0 / 1000.0;
        let palm = [0, 1, 2].map(|i| b.base[i] - a[i] * self.hand_mm * m);
        let (c15, s15) = (js::cos(15.0 * std::f64::consts::PI / 180.0), js::sin(15.0 * std::f64::consts::PI / 180.0));
        let way = match edge {
            Some(e) => [0, 1, 2].map(|i| e[i] * c15 + a[i] * s15),
            None => a.map(|x| -x),
        };
        Some(SBlade { base: [0, 1, 2].map(|i| palm[i] + way[i] * self.fore * m), tip: palm, thrust: None })
    }
}

/// A placed body a blade may meet: id, centre, radius.
struct Near {
    id: i64,
    centre: V,
    radius: f64,
}

/// Cut.nearby(samples, bodies, reach, max).
fn nearby(samples: &[SBlade], bodies: &[Near], reach: &Reach, max: usize) -> Vec<usize> {
    let cs: Vec<contact::Blade> = samples.iter().map(|s| s.c()).collect();
    let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for s in &cs {
        for p in [s.base, s.tip] {
            for k in 0..3 {
                lo[k] = if p[k] < lo[k] { p[k] } else { lo[k] };
                hi[k] = if p[k] > hi[k] { p[k] } else { hi[k] };
            }
        }
    }
    let mut near: Vec<(usize, f64)> = vec![];
    for (i, b) in bodies.iter().enumerate() {
        let (c, g) = (b.centre, b.radius + reach.most());
        if c[0] < lo[0] - g || c[0] > hi[0] + g || c[1] < lo[1] - g || c[1] > hi[1] + g || c[2] < lo[2] - g || c[2] > hi[2] + g {
            continue;
        }
        let d = contact::path_distance(&cs, c) - b.radius;
        if d < reach.most() {
            near.push((i, d));
        }
    }
    near.sort_by(|p, q| p.1.partial_cmp(&q.1).unwrap_or(std::cmp::Ordering::Equal));
    near.into_iter().take(max).map(|x| x.0).collect()
}

/// Mortal.dropsSwing-free part of a fighter's swing (Bout.swingLive's).
fn live_stage(s: &Swung, now: f64) -> bool {
    s.s.stopped_at.is_none() && matches!(attack::phase(&s.s, now).stage, Stage::Windup | Stage::Hold | Stage::Active)
}

impl World {
    fn meet_knobs(&self) -> Meet {
        let k = |key: &str, d: f64| self.tuning.get(key).copied().filter(|v| v.is_finite()).unwrap_or(d);
        Meet { fore: k("meet.forearm_mm", 260.0), fore_half: k("meet.forearm_half_mm", 40.0), grip_half: k("meet.grip_half_mm", 15.0) }
    }

    /// placedBodies(f): every placed body but its own (no pieces or corpses yet).
    fn placed_for(&self, id: i64) -> Vec<Near> {
        self.npcs
            .iter()
            .filter(|n| n.id != id && self.sets.contains(&n.id) && self.vox.get(&n.id).is_some_and(|v| v.placed && v.body.count > 0))
            .map(|n| {
                let v = &self.vox[&n.id];
                Near { id: n.id, centre: v.centre, radius: v.radius }
            })
            .collect()
    }

    /// Cut.firstTouchAny(prev, blade, bodies, reach).
    fn first_touch_any(&self, prev: Option<&SBlade>, blade: &SBlade, bodies: &[Near], reach: &Reach) -> f64 {
        let samples: Vec<contact::Blade> = prev.iter().map(|p| p.c()).chain(std::iter::once(blade.c())).collect();
        let thrust = thrust_of(blade, reach);
        let mut g0 = -1.0;
        for b in bodies {
            if !contact::is_near(&samples, b.centre, b.radius, reach) {
                continue;
            }
            let body = &self.vox[&b.id].body;
            let g = contact::first_touch(prev.map(|p| p.c()).as_ref(), &blade.c(), body, reach, thrust);
            if g >= 0.0 && (g0 < 0.0 || g < g0) {
                g0 = g;
            }
        }
        g0
    }

    /// Bout.weaponTouch over the foe's solids.
    fn weapon_touch(prev: Option<&SBlade>, blade: &SBlade, solids: &[contact::Solid], row: &Val) -> Option<(f64, f64, usize)> {
        if solids.is_empty() {
            return None;
        }
        let zb = super::blows::solid_zones(row);
        if zb.is_empty() {
            return None;
        }
        contact::weapon_touch(prev.map(|p| p.c()).as_ref(), &blade.c(), solids, &zb)
    }

    /// Bout.pathMeets(samples, solids, weapon).
    fn path_meets(samples: &[SBlade], solids: &[contact::Solid], row: &Val) -> bool {
        if samples.is_empty() || solids.is_empty() {
            return false;
        }
        if Self::weapon_touch(None, &samples[0], solids, row).is_some() {
            return true;
        }
        (1..samples.len()).any(|k| Self::weapon_touch(Some(&samples[k - 1]), &samples[k], solids, row).is_some())
    }

    /// Bout.metWhere(samples, solids, weapon): (solid, along).
    fn met_where(samples: &[SBlade], solids: &[contact::Solid], row: &Val) -> Option<(usize, f64)> {
        if samples.is_empty() || solids.is_empty() {
            return None;
        }
        if let Some(w) = Self::weapon_touch(None, &samples[0], solids, row) {
            return Some((w.2, w.1));
        }
        for k in 1..samples.len() {
            if let Some(w) = Self::weapon_touch(Some(&samples[k - 1]), &samples[k], solids, row) {
                return Some((w.2, w.1));
            }
        }
        None
    }

    /// Attack.path for bot `i` as posed now (its root and angles).
    fn path_of(&mut self, i: usize, row: &Val, s: &attack::Swing, from_u: f64, n: usize) -> Vec<SBlade> {
        let (Some(r), Some(m)) = (self.rig.as_ref(), self.motion.as_mut()) else { return vec![] };
        let npc = &self.npcs[i];
        let Some(a) = npc.angles.as_ref() else { return vec![] };
        let root = clash_core::rig::Root { pos: npc.root.pos, yaw: npc.root.yaw, pitch: npc.root.pitch, roll: npc.root.roll };
        let w = attack::Row::from_val(row);
        m.attack().path(&r.core, &root, a, &w, s, from_u, n).into_iter().map(SBlade::of).collect()
    }

    /// Attack.blade for bot `i` as posed now.
    fn blade_now(&mut self, i: usize, row: &Val, left: bool) -> Option<SBlade> {
        let m = self.motion.as_mut()?;
        let bones = &self.npcs[i].bones;
        if bones.is_empty() {
            return None;
        }
        let w = attack::Row::from_val(row);
        Some(SBlade::of(m.attack().blade(bones, &w, left)))
    }

    /// Attack.edge(rig, bones, weapon, hand): which way its edge faces.
    fn edge_now(&self, i: usize, row: &Val, left: bool) -> Option<V> {
        let w = attack::Row::from_val(row);
        let st = attack::style(Some(&w), None);
        if row.get("plate").truthy() || st == attack::Style::Fists {
            return None;
        }
        let r = self.rig.as_ref()?;
        let left = left && st != attack::Style::Spear;
        let joint = if left { r.core.side[0].hand } else { r.core.side[1].hand }?;
        let bone = r.core.joint_part[joint]?;
        let bones = &self.npcs[i].bones;
        if bones.len() < 16 * (bone + 1) {
            return None;
        }
        let deg = std::f64::consts::PI / 180.0;
        let e = [if left { -0.0 } else { 0.0 }, js::cos(15.0 * deg), -js::sin(15.0 * deg)];
        let o = 16 * bone;
        let b = |k: usize| f64::from(bones[o + k]);
        let v = [0, 1, 2].map(|rr| b(rr) * e[0] + b(4 + rr) * e[1] + b(8 + rr) * e[2]);
        let l = hyp(v);
        (l > 0.0).then(|| v.map(|x| x / l))
    }

    /// beginCut(f, s): its number, its cut (any running one finished).
    pub fn begin_cut(&mut self, i: usize, now: f64) {
        self.finish_cut(i, now);
        let f = &mut self.npcs[i].f;
        let other = (f.other > 0).then_some(f.other);
        f.seq += 1;
        let Some(s) = f.swing.as_mut() else { return };
        s.id = f.seq;
        f.cut = Some(Cut {
            swing: s.clone(),
            active_end: f64::INFINITY,
            prev_blade: None,
            prev_u: 0.0,
            prev_at: f64::NAN,
            prev_arm: None,
            sent_at: None,
            reply_at: None,
            u_at: 0.0,
            u_end: 1.0,
            travel: None,
            targets: vec![],
            pending: false,
            thrust: None,
            at: None,
            charge: 0.0,
            blunt: false,
            span_ms: 0.0,
            met: None,
            contact: "edge",
            felt: false,
            other,
            q: vec![],
        });
    }

    /// Whether bot `i`'s running swing's strike was sent (swingSent).
    pub fn swing_sent(&self, i: usize) -> bool {
        let f = &self.npcs[i].f;
        matches!((f.cut.as_ref(), f.swing.as_ref()), (Some(c), Some(s)) if c.swing.id == s.id && c.sent_at.is_some())
    }

    /// cutFrame for every bot with a cut (after trackHeld).
    pub fn cut_frames(&mut self, now: f64) {
        if self.rig.is_none() || self.motion.is_none() {
            return;
        }
        for i in 0..self.npcs.len() {
            if self.npcs[i].f.cut.is_some() {
                self.cut_frame(i, now);
            }
        }
    }

    fn cut_frame(&mut self, i: usize, now: f64) {
        let mm = self.voxel_mm.unwrap_or(25.0);
        let Some(cut) = self.npcs[i].f.cut.clone() else { return };
        let row = cut.swing.row.clone();
        let reach = super::fly::reach_of(Some(&row), mm, drives_in(&cut.swing.s, &row));
        let swing = self.npcs[i].f.swing.clone();
        let ours = swing.as_ref().filter(|s| s.id == cut.swing.id);
        let ph = ours.map(|s| attack::phase(&s.s, now));
        let posed = !self.npcs[i].bones.is_empty() && self.npcs[i].angles.is_some();
        let thrust_cos = self.tuning.get("strike.thrust_cos").map_or(THRUST_COS, |v| v / 1000.0);
        let mut c = cut;
        if let Some(s) = ours {
            c.active_end = attack::active_end(&s.s);
        }
        let weapon_ok = row.truthy();
        match (ours, ph) {
            (Some(s), Some(ph)) if ph.stage == Stage::Active && posed && weapon_ok => {
                let s = s.clone();
                let Some(mut blade) = self.blade_now(i, &row, s.s.left) else { return };
                let mut ts = c.thrust.unwrap_or((None, None));
                let ahead = if ts.0.is_some() { None } else { self.path_of(i, &row, &s.s, ph.u, 21).get(1).copied() };
                thrust_at(&mut ts, &mut blade, &reach, thrust_cos, mm, ahead.as_ref());
                c.thrust = Some(ts);
                let gw = if s.s.stopped_at.is_none() { self.swing_wall(i, &mut c, &blade, ph.u, now) } else { -1.0 };
                let stopped = self.npcs[i].f.swing.as_ref().is_some_and(|x| x.s.stopped_at.is_some());
                if c.sent_at.is_none() && (!stopped || gw >= 0.0) {
                    let bodies = self.placed_for(self.npcs[i].id);
                    let solids = self.foe_solids(i);
                    let mut g0 = self.first_touch_any(c.prev_blade.as_ref(), &blade, &bodies, &reach);
                    // (slice 7b: a weapon met only if the path the strike sends meets it too)
                    if let Some(w) = Self::weapon_touch(c.prev_blade.as_ref(), &blade, &solids, &row) {
                        let u_at = if c.prev_blade.is_some() { c.prev_u + (ph.u - c.prev_u) * w.0 } else { ph.u };
                        let arc = self.path_of(i, &row, &s.s, u_at, PATH_SAMPLES);
                        if Self::path_meets(&arc, &solids, &row) && (g0 < 0.0 || w.0 < g0) {
                            g0 = w.0;
                        }
                    }
                    // (its grip and the forearm behind it meet bodies too)
                    let wh = whole_of(&row, &s.s, &self.meet_knobs(), mm);
                    let arm_now = wh.as_ref().and_then(|wh| wh.arm(&blade, self.edge_now(i, &row, s.s.left)));
                    if let Some(wh) = wh.as_ref() {
                        let pb = c.prev_blade.as_ref().map(|b| wh.blade(b));
                        let g1 = self.first_touch_any(pb.as_ref(), &wh.blade(&blade), &bodies, &wh.reach);
                        if g1 >= 0.0 && (g0 < 0.0 || g1 < g0) {
                            g0 = g1;
                        }
                        if let (Some(an), Some(ar)) = (arm_now.as_ref(), wh.arm_reach.as_ref()) {
                            let g2 = self.first_touch_any(c.prev_arm.as_ref(), an, &bodies, ar);
                            if g2 >= 0.0 && (g0 < 0.0 || g2 < g0) {
                                g0 = g2;
                            }
                        }
                    }
                    c.prev_arm = arm_now;
                    if g0 >= 0.0 && (gw < 0.0 || g0 < gw) {
                        let u = if c.prev_blade.is_some() { c.prev_u + (ph.u - c.prev_u) * g0 } else { ph.u };
                        let first = c.prev_blade.is_none();
                        self.npcs[i].f.cut = Some(c.clone());
                        self.send_strike(i, now, u, first);
                        c = self.npcs[i].f.cut.clone().unwrap_or(c);
                    }
                }
                c.prev_blade = Some(blade);
                c.prev_u = ph.u;
                c.prev_at = now;
            }
            _ => {
                // the active stage ended between two frames: the last stretch
                if let (Some(s), Some(ph)) = (ours, ph) {
                    let stopped = s.s.stopped_at.is_some();
                    if ph.stage == Stage::Recover && c.prev_blade.is_some() && c.sent_at.is_none() && !stopped && posed && weapon_ok {
                        let s = s.clone();
                        let prev = c.prev_blade.unwrap();
                        let mut end = match self.path_of(i, &row, &s.s, 1.0, 1).first() {
                            Some(e) => *e,
                            None => return,
                        };
                        if let Some(ts) = c.thrust.as_mut() {
                            thrust_at(ts, &mut end, &reach, thrust_cos, mm, None);
                        }
                        let bodies = self.placed_for(self.npcs[i].id);
                        let solids = self.foe_solids(i);
                        let mut u = self.last_stretch(&prev, c.prev_u, &end, &bodies, &reach);
                        if c.prev_u < 1.0 {
                            if let Some(w) = Self::weapon_touch(Some(&prev), &end, &solids, &row) {
                                let arc = self.path_of(i, &row, &s.s, c.prev_u + (1.0 - c.prev_u) * w.0, PATH_SAMPLES);
                                if Self::path_meets(&arc, &solids, &row) {
                                    let uw = c.prev_u + (1.0 - c.prev_u) * w.0;
                                    if u < 0.0 || uw < u {
                                        u = uw;
                                    }
                                }
                            }
                        }
                        if let Some(wh) = whole_of(&row, &s.s, &self.meet_knobs(), mm) {
                            let u1 = self.last_stretch(&wh.blade(&prev), c.prev_u, &wh.blade(&end), &bodies, &wh.reach);
                            if u1 >= 0.0 && (u < 0.0 || u1 < u) {
                                u = u1;
                            }
                        }
                        // (a wall or the floor met in it stops the swing, as in the frames before)
                        let gw = self.swing_wall(i, &mut c, &end, 1.0, now);
                        if u >= 0.0 && (gw < 0.0 || u < c.prev_u + (1.0 - c.prev_u) * gw) {
                            self.npcs[i].f.cut = Some(c.clone());
                            self.send_strike(i, now, u, false);
                            c = self.npcs[i].f.cut.clone().unwrap_or(c);
                        }
                    } else if ph.stage == Stage::Recover && c.prev_blade.is_some() && !stopped && posed && weapon_ok {
                        // (a body struck on the way: the floor behind it still stops the blow)
                        let end = self.path_of(i, &row, &s.s, 1.0, 1).first().copied();
                        if let Some(end) = end {
                            self.swing_wall(i, &mut c, &end, 1.0, now);
                        }
                    }
                }
                c.prev_blade = None;
                c.prev_arm = None;
            }
        }
        let done = now >= finish_at(&c);
        self.npcs[i].f.cut = Some(c);
        if done {
            self.finish_cut(i, now);
        }
    }

    fn glance_pm(&self) -> f64 {
        self.tuning.get("wall.glance_pm").map_or(0.35, |v| js::max(0.0, v / 1000.0))
    }

    /// Cut.lastStretch(prev, prevU, end, nearby bodies, reach).
    fn last_stretch(&self, prev: &SBlade, prev_u: f64, end: &SBlade, bodies: &[Near], reach: &Reach) -> f64 {
        if matches!(reach, Reach::Sphere(_)) || !(prev_u < 1.0) {
            return -1.0;
        }
        let mut f = -1.0;
        for k in nearby(&[*prev, *end], bodies, reach, usize::MAX) {
            let body = &self.vox[&bodies[k].id].body;
            let g = contact::first_touch(Some(&prev.c()), &end.c(), body, reach, thrust_of(end, reach));
            if g >= 0.0 && (f < 0.0 || g < f) {
                f = g;
            }
        }
        if f < 0.0 { -1.0 } else { prev_u + (1.0 - prev_u) * f }
    }

    /// foeSolids(f): the held weapons of the body bot `i` fights.
    fn foe_solids(&mut self, i: usize) -> Vec<contact::Solid> {
        let other = self.npcs[i].f.other;
        self.solids_of(other)
    }

    /// swingWall: a wall or the floor met on this frame's sweep stops the
    /// swing there (or it glances along it), the stone line sent; returns
    /// where (0..1 of the sweep), or −1.
    fn swing_wall(&mut self, i: usize, c: &mut Cut, blade: &SBlade, u: f64, now: f64) -> f64 {
        let row = c.swing.row.clone();
        let Some(prev) = c.prev_blade else { return -1.0 };
        if !live::meets_walls(&row) {
            return -1.0;
        }
        let glance_pm = self.glance_pm();
        let Some(place) = self.place.as_ref() else { return -1.0 };
        // (floorBlade: a short weapon's crouched plunge a little past its point)
        let give = self.npcs[i].f.swing.as_ref().map_or(0.0, |s| attack::floor_give(&s.s));
        let past = |b: &SBlade| -> SBlade {
            let mut b = *b;
            if give > 0.0 {
                let d = [0, 1, 2].map(|k| b.tip[k] - b.base[k]);
                let l = hyp(d);
                if l > 0.0 {
                    b.tip = [0, 1, 2].map(|k| b.tip[k] + (d[k] / l) * give);
                }
            }
            b
        };
        let (prev, blade) = (past(&prev), past(blade));
        let blade = &blade;
        let g = live::crossing(&prev.l(), &blade.l(), place);
        if g < 0.0 {
            return -1.0;
        }
        let mt = live::meeting(&prev.l(), &blade.l(), g, place, glance_pm);
        if !mt.glance {
            if let Some(s) = self.npcs[i].f.swing.as_mut() {
                s.s.stopped_at = Some(c.prev_u + (u - c.prev_u) * g);
            }
        }
        let dt = if c.prev_at.is_finite() && now > c.prev_at { (now - c.prev_at) / 1000.0 } else { 1.0 / 60.0 };
        let v = mt.v.map(|x| x / dt);
        let d = [blade.tip[0] - blade.base[0], blade.tip[1] - blade.base[1], blade.tip[2] - blade.base[2]];
        let len = { let l = hyp(d); if l == 0.0 || l.is_nan() { 1.0 } else { l } };
        let axis = d.map(|x| x / len);
        let id = self.npcs[i].id;
        let attack = if c.swing.attack.is_empty() { c.swing.kind.clone() } else { c.swing.attack.clone() };
        let block = if mt.block >= 0 { Some(mt.block) } else { None };
        let line = live::stone_line(id, c.swing.s.left, Some(&attack), mt.tip, v, axis, mt.floor, mt.normal, block);
        self.send(&line);
        if mt.glance {
            return -1.0;
        }
        // TODO(6e): shy (Live.SHY_MS) and a point stuck or an edge bitten (stuckBy)
        g
    }

    /// sendStrike(f, now, weapon, u, first): Bout.strikeLine sent, felt now.
    fn send_strike(&mut self, i: usize, now: f64, u: f64, first: bool) {
        let mm = self.voxel_mm.unwrap_or(25.0);
        let Some(swing) = self.npcs[i].f.swing.clone() else { return };
        let row = swing.row.clone();
        let id = self.npcs[i].id;
        let other = self.npcs[i].f.other;
        let thrust_cos = self.tuning.get("strike.thrust_cos").map_or(THRUST_COS, |v| v / 1000.0);
        // Bout.strikeLine
        let reach = super::fly::reach_of(Some(&row), mm, drives_in(&swing.s, &row));
        let stroke = self.path_of(i, &row, &swing.s, u, PATH_SAMPLES);
        if stroke.len() < 2 {
            return;
        }
        let fists = attack::style(Some(&attack::Row::from_val(&row)), None) == attack::Style::Fists;
        let mut samples = if fists {
            let et = {
                let p = self.path_of(i, &row, &swing.s, 1.0 - 0.15, 2);
                if p.len() == 2 { Some([p[1].tip[0] - p[0].tip[0], p[1].tip[1] - p[0].tip[1], p[1].tip[2] - p[0].tip[2]]) } else { None }
            };
            carry_through(&stroke, et)
        } else {
            stroke.clone()
        };
        mark_thrust(&mut samples, &reach, thrust_cos, mm);
        let after = samples.len() - stroke.len();
        let mk = self.meet_knobs();
        let wh = whole_of(&row, &swing.s, &mk, mm);
        let bodies = self.placed_for(id);
        let arm = wh.as_ref().and_then(|w| {
            let b = self.blade_now(i, &row, swing.s.left)?;
            let a = w.arm(&b, self.edge_now(i, &row, swing.s.left))?;
            Some((a, w.arm_reach.clone()?))
        });
        let near_of = |w: &World, ss: &[SBlade]| -> Vec<usize> {
            let mut out = match wh.as_ref() {
                Some(wh) => nearby(&ss.iter().map(|s| wh.blade(s)).collect::<Vec<_>>(), &bodies, &wh.reach, MAX_TARGETS),
                None => nearby(ss, &bodies, &reach, MAX_TARGETS),
            };
            if let Some((a, ar)) = arm.as_ref() {
                for v in nearby(&[*a], &bodies, ar, MAX_TARGETS) {
                    if !out.contains(&v) && out.len() < MAX_TARGETS {
                        out.push(v);
                    }
                }
            }
            let _ = w;
            out
        };
        let mut near = near_of(self, &samples);
        if first && drives_in(&swing.s, &row) {
            samples = self.from_skin(&samples, &near.iter().map(|&k| bodies[k].id).collect::<Vec<_>>(), &reach);
        }
        let before = samples.len() - stroke.len() - after;
        if before > 0 {
            near = near_of(self, &samples);
        }
        // (a live weapon's path cut where it meets a wall or the floor)
        let mut walls_cut = false;
        if live::meets_walls(&row) {
            if let Some(place) = self.place.as_ref() {
                let gp = self.glance_pm();
                for k in 1..samples.len() {
                    let g = live::crossing(&samples[k - 1].l(), &samples[k].l(), place);
                    if g < 0.0 || live::meeting(&samples[k - 1].l(), &samples[k].l(), g, place, gp).glance {
                        continue;
                    }
                    let at = live::blend(&samples[k - 1].l(), &samples[k].l(), g);
                    let mut out: Vec<SBlade> = samples[..k].to_vec();
                    out.push(SBlade { base: at.base, tip: at.tip, thrust: samples[k].thrust });
                    samples = out;
                    walls_cut = true;
                    break;
                }
            }
            if walls_cut {
                near = near_of(self, &samples);
            }
        }
        // the other fighter is struck whenever its weapon is met on the path
        let solids = self.solids_of(other);
        let foe_placed = bodies.iter().position(|b| b.id == other);
        if let Some(fk) = foe_placed {
            if !near.contains(&fk) && near.len() < MAX_TARGETS && Self::path_meets(&samples, &solids, &row) {
                near.push(fk);
            }
        }
        // the targets, as drawn now (strikeTarget)
        let mut targets: Vec<(i64, String)> = vec![];
        for &k in &near {
            let tid = bodies[k].id;
            let Some(o) = self.npc(tid) else { continue };
            let Some(angles) = o.angles.as_ref() else { continue };
            let pose = super::cut::Pose { pos: o.root.pos, yaw: o.root.yaw, pitch: o.root.pitch, roll: o.root.roll, angles };
            if let Some(pw) = super::cut::pose_words(self.rig.as_ref().unwrap(), &pose) {
                targets.push((tid, pw));
            }
        }
        if targets.is_empty() {
            return;
        }
        let mid = |s: &SBlade| [0, 1, 2].map(|k| (s.base[k] + s.tip[k]) / 2.0);
        let (a, b) = (mid(&samples[0]), mid(&samples[1.min(samples.len() - 1)]));
        let travel = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let hd = head(&row);
        let kk = hd.as_ref().map_or(1.0, |h| (h.0 + h.1) / 2.0);
        let s0 = samples[0];
        let at = [0, 1, 2].map(|j| s0.base[j] + (s0.tip[j] - s0.base[j]) * kk);
        let charge = if swing.s.held { js::max(0.0, js::min(1.0, (now - swing.s.t0 - swing.s.windup) / swing.s.charge_ms)) } else { swing.s.charge };
        let blunt = hd.as_ref().is_some_and(|h| h.2 == "blunt");
        let per = (1.0 - u) / (stroke.len() as f64 - 1.0);
        let u_at = u - before as f64 * per;
        let u_end = if walls_cut { u_at + (samples.len() as f64 - 1.0) * per } else { 1.0 + after as f64 * per };
        let span_ms = js::max(1.0, (1.0 - u) * swing.s.active * (samples.len() as f64 - 1.0) / (stroke.len() as f64 - 1.0));
        // (the other's weapon in a swing: the tail)
        let foe_state = if foe_placed.is_some() {
            match self.weapon_state_of(other, now) {
                Some(st) => Some(super::blows::WeaponTail::Swing(st)),
                None => self.live_tail_of(other),
            }
        } else {
            None
        };
        let wk = self.knobs.wind.clone();
        let claim = |w: &World, b: i64| w.npc(b).and_then(|n| super::wind::claim(&n.wind, now, &wk));
        let attacker_wind = claim(self, id);
        let winds: Vec<(i64, Option<f64>)> = targets.iter().map(|t| (t.0, claim(self, t.0))).collect();
        let hand = self.strike_hand(i, &swing);
        let speed = {
            let f = &self.npcs[i].f;
            let p = f.position.unwrap_or([0.0; 3]);
            let c = bodies[near[0]].centre;
            let (dx, dz) = (c[0] - p[0], c[2] - p[2]);
            let d = js::hypot(dx, dz);
            if d > 0.0 { js::max(0.0, (f.velocity[0] * dx + f.velocity[2] * dz) / d) } else { 0.0 }
        };
        let attack_word = if swing.attack.is_empty() { swing.kind.clone() } else { swing.attack.clone() };
        let int = |x: f64| {
            let r = js::round(x);
            js::show(if r == 0.0 { 0.0 } else { r })
        };
        // Cut.request
        let mut w: Vec<String> = vec![
            "strike".into(),
            id.to_string(),
            swing.weapon.clone(),
            attack_word,
            swing.s.variant.clone(),
            int(js::max(0.0, js::round(speed * 1000.0))),
            int(js::min(1000.0, js::max(0.0, js::round(charge * 1000.0)))),
            int(js::min(MAX_SPAN_MS, js::max(1.0, js::round(span_ms)))),
        ];
        let path: Vec<SBlade> = if samples.len() > MAX_SAMPLES {
            (0..MAX_SAMPLES).map(|k| samples[js::round((k * (samples.len() - 1)) as f64 / (MAX_SAMPLES - 1) as f64) as usize]).collect()
        } else {
            samples.clone()
        };
        w.push(path.len().to_string());
        for s in &path {
            for end in [s.base, s.tip] {
                for k in 0..3 {
                    w.push(int(end[k] * 1000.0));
                }
            }
        }
        w.push(targets.len().to_string());
        for (tid, pw) in &targets {
            w.push(tid.to_string());
            w.push("A".into());
            w.push(pw.clone());
        }
        if let Some(st) = foe_state.as_ref() {
            if targets.iter().any(|t| t.0 == other) {
                w.push(format!("w 1 {other} {}", st.words()));
            }
        }
        if attacker_wind.is_some() || winds.iter().any(|x| x.1.is_some()) {
            let fig = |v: Option<f64>| v.map_or("1000".to_string(), |v| int(js::min(1000.0, js::max(0.0, v))));
            let mut b = format!("b {} {}", fig(attacker_wind), winds.len());
            for (body, wv) in &winds {
                b.push_str(&format!(" {body} {}", fig(*wv)));
            }
            w.push(b);
        }
        if let Some(left) = hand {
            w.push(format!("h {}", if left { 0 } else { 1 }));
        }
        // (which way its edge faces: the ` x` tail)
        let ed = self.edge_now(i, &row, swing.s.left).unwrap_or([0.0; 3]);
        let line = format!("{} x {} e 0", w.join(" "), ed.iter().map(|&x| int(x * 1000.0)).collect::<Vec<_>>().join(" "));
        let met = Self::met_where(&samples, &solids, &row);
        let contact_word = if blunt { "blunt" } else if samples[0].thrust == Some(true) { "point" } else { "edge" };
        let sent = self.send(&line);
        {
            let Some(c) = self.npcs[i].f.cut.as_mut() else { return };
            c.travel = Some(travel);
            c.at = Some(at);
            c.charge = charge;
            c.blunt = blunt;
            c.sent_at = Some(now);
            c.u_at = u_at;
            c.u_end = u_end;
            c.span_ms = span_ms;
            c.met = met.map(|m| m.0);
            c.targets = targets.iter().map(|t| t.0).collect();
            c.contact = contact_word;
            c.pending = sent;
        }
        if sent {
            self.strike_replies.push_back((id, swing.id));
            // (instant hits: felt now, from what is drawn)
            self.strike_felt(i, &samples, &reach, travel, charge, now);
            // (the server lowers a striking body's guard when the striking
            // item is a guarding one)
            if self.swing_lowers(id, Some(swing.s.left)) {
                super::guard::struck(&mut self.npcs[i].guard);
            }
        }
    }

    /// contactFelt for a clicked swing's strike: what it meets first is
    /// felt; turned by hard armour, the swing stops there and springs back;
    /// else the hit-pause and the struck bodies lean.
    fn strike_felt(&mut self, i: usize, samples: &[SBlade], reach: &Reach, travel: V, charge: f64, now: f64) {
        let (on, k_flinch, k_voxels) = super::blows::hits_knobs_pub(&self.tuning);
        let Some(c) = self.npcs[i].f.cut.clone() else { return };
        let id = self.npcs[i].id;
        let swing = self.npcs[i].f.swing.clone();
        let st = swing.as_ref().map(|s| attack::phase(&s.s, now).stage);
        let swinging = matches!(st, Some(Stage::Windup | Stage::Active));
        if !on {
            return;
        }
        // Hits.first over the struck bodies, the solids first (a weapon met: not felt)
        let solids = self.foe_solids(i);
        let row = c.swing.row.clone();
        if Self::met_where(samples, &solids, &row).is_some() {
            // TODO(6e): Hits.first orders a weapon against the bodies by where it meets
        }
        let lsamples: Vec<Blade> = samples.iter().map(|s| s.l()).collect();
        let cap = js::max(1.0, 4.0 * k_voxels) as usize;
        let mut met: Option<(i64, (u16, i8, i8, i8))> = None;
        for &t in &c.targets {
            if let Some(v) = self.first_met(t, &lsamples, reach, cap) {
                met = Some((t, v));
                break;
            }
        }
        let Some((body, voxel)) = met else { return };
        if let Some(cc) = self.npcs[i].f.cut.as_mut() {
            cc.felt = true;
        }
        let def = self.arms.as_ref().map(|a| a.attacks.get(&format!("{}/{}", c.swing.weapon, if c.swing.attack.is_empty() { &c.swing.kind } else { &c.swing.attack })).clone());
        let base = def.as_ref().map_or(0.0, |d| js::max(0.0, d.get("base_momentum").or(0.0)));
        let gain = self.tuning.get("strike.charge_gain").copied().filter(|v| v.is_finite()).unwrap_or(1500.0);
        let momentum = (base * (1000.0 + js::max(0.0, gain) * js::max(0.0, js::min(1.0, charge)))) / 1000.0;
        let point = c.contact == "point";
        let turned = self.turned_at(body, voxel, momentum, point, c.blunt);
        let pause_ms = self.tuned("strike.hit_pause_ms").map_or(60.0, |v| js::max(0.0, v / 1000.0));
        if turned {
            // glanceStop: stopped where it is, springing back
            if swinging && c.sent_at.is_some() {
                if let Some(s) = self.npcs[i].f.swing.as_mut().filter(|s| s.id == c.swing.id) {
                    let ph = attack::phase(&s.s, now);
                    if matches!(ph.stage, Stage::Windup | Stage::Active) {
                        if s.s.stopped_at.is_none() {
                            s.s.stopped_at = Some(stop_at(c.u_at, 0.0, if ph.stage == Stage::Active { ph.u } else { 0.0 }, c.u_end));
                        }
                        self.glance(i, travel, now);
                    }
                }
            }
            if swinging && pause_ms > 0.0 {
                if let Some(s) = self.npcs[i].f.swing.as_mut() {
                    pause(s, now, pause_ms);
                }
            }
            return;
        }
        if swinging && pause_ms > 0.0 {
            if let Some(s) = self.npcs[i].f.swing.as_mut() {
                pause(s, now, pause_ms);
            }
        }
        if momentum > 0.0 {
            let absorbed = momentum * k_flinch;
            for t in c.targets.clone() {
                if let Some(n) = self.npc_mut(t) {
                    let yaw = n.pose.yaw;
                    n.flinch = super::blows::flinch(absorbed, travel, yaw, now).or(n.flinch);
                }
            }
        }
        let _ = id;
    }

    /// Bout.glance(f, travel, now): its blade springs back.
    fn glance(&mut self, i: usize, travel: V, now: f64) {
        let l = hyp(travel);
        if !(l > 1e-6) {
            return;
        }
        self.npcs[i].f.give = Some(super::clash::Give { dir: travel.map(|x| -x / l), since: now, share: 0.45, hand: None });
    }

    /// Bout.strikeHand(f, holds): the swing's hand when what is held leaves it in doubt.
    fn strike_hand(&self, i: usize, s: &Swung) -> Option<bool> {
        let id = self.npcs[i].id;
        let left = s.s.left;
        if super::weapons::pair(&self.holds, id) {
            return Some(left);
        }
        let held_in = |l: bool| self.holds.contains_key(&(id, if l { 0 } else { 1 }));
        if s.weapon == super::weapons::BARE && !held_in(left) && held_in(!left) {
            return Some(left);
        }
        None
    }

    /// Bout.weaponState for another fighter.
    fn weapon_state_of(&self, id: i64, now: f64) -> Option<super::blows::WeaponState> {
        self.weapon_state_pub(id, now)
    }

    /// Cut.fromSkin(samples, bodies, reach): a thrust whose head starts
    /// inside a body is backed out along its axis first.
    fn from_skin(&self, samples: &[SBlade], bodies: &[i64], reach: &Reach) -> Vec<SBlade> {
        const SKIN_MARGIN: f64 = 0.04;
        const BACK_MOST: f64 = 1.5;
        const BACK_STEP: f64 = 0.01;
        if samples.is_empty() || bodies.is_empty() {
            return samples.to_vec();
        }
        let s0 = samples[0];
        if s0.thrust == Some(false) {
            return samples.to_vec();
        }
        let d = [s0.tip[0] - s0.base[0], s0.tip[1] - s0.base[1], s0.tip[2] - s0.base[2]];
        let len = hyp(d);
        if !(len > 0.0) {
            return samples.to_vec();
        }
        let axis = d.map(|x| x / len);
        let back = |dd: f64| SBlade { base: [0, 1, 2].map(|k| s0.base[k] - axis[k] * dd), tip: [0, 1, 2].map(|k| s0.tip[k] - axis[k] * dd), thrust: s0.thrust };
        let inside = |dd: f64| {
            let one = [back(dd).c()];
            let th = [s0.thrust.unwrap_or(false)];
            bodies.iter().any(|b| self.vox.get(b).is_some_and(|v| contact::preview(&one, &v.body, reach, 1, &th).first >= 0))
        };
        if !inside(0.0) {
            return samples.to_vec();
        }
        let (mut lo, mut hi) = (0.0, BACK_STEP);
        while inside(hi) {
            lo = hi;
            hi += BACK_STEP;
            if hi > BACK_MOST {
                return samples.to_vec();
            }
        }
        for _ in 0..10 {
            let m = (lo + hi) / 2.0;
            if inside(m) {
                lo = m;
            } else {
                hi = m;
            }
        }
        let mut out = vec![back(hi + SKIN_MARGIN)];
        out.extend_from_slice(samples);
        out
    }

    /// A `struck` reply: its strike's tag (the oldest sent), Bout.answer,
    /// the struck bodies lean (unless felt already) and feel it.
    pub fn strike_answered(&mut self, st: &crate::net::Struck, now: f64) {
        let Some((owner, sid)) = self.strike_replies.pop_front() else { return };
        let Some(i) = self.npcs.iter().position(|n| n.id == owner) else { return };
        let ok = self.npcs[i].f.cut.as_ref().is_some_and(|c| c.pending && c.swing.id == sid);
        if !ok {
            return;
        }
        let felt = self.npcs[i].f.cut.as_ref().is_some_and(|c| c.felt);
        let pause_ms = if felt { 0.0 } else { self.tuned("strike.hit_pause_ms").map_or(60.0, |v| js::max(0.0, v / 1000.0)) };
        // Bout.answer
        let c = {
            let c = self.npcs[i].f.cut.as_mut().unwrap();
            c.pending = false;
            c.reply_at = Some(now);
            c.clone()
        };
        let turned = st.turned_pm.map_or(-1.0, |t| t as f64);
        let stopped = st.stopped_pm as f64;
        let stop_pm = if turned >= 0.0 && !(stopped >= 0.0 && stopped < turned) { turned } else { stopped };
        if stop_pm >= 0.0 {
            let mut glanced = false;
            if let Some(s) = self.npcs[i].f.swing.as_mut().filter(|s| s.id == c.swing.id && s.s.stopped_at.is_none()) {
                let ph = attack::phase(&s.s, now);
                if matches!(ph.stage, Stage::Windup | Stage::Active) {
                    s.s.stopped_at = Some(stop_at(c.u_at, stop_pm, if ph.stage == Stage::Active { ph.u } else { 0.0 }, c.u_end));
                    pause(s, now, pause_ms);
                    glanced = turned >= 0.0 && stop_pm == turned;
                }
            }
            if glanced {
                if let Some(t) = c.travel {
                    self.glance(i, t, now);
                }
            }
        }
        // the struck lean from the blow (felt at contact: they lean already)
        let (Some(travel), Some(at)) = (c.travel, c.at) else { return };
        for t in c.targets.clone() {
            let Some(n) = self.npc_mut(t) else { continue };
            let leans = super::blows::flinch(st.absorbed as f64, travel, n.pose.yaw, now);
            if !c.felt {
                n.flinch = leans.or(n.flinch);
            }
            if leans.is_some() && owner != t {
                let mut me = Val::obj();
                me.set("pos", Val::Arr(n.state.pos.iter().map(|&x| Val::Num(x)).collect()));
                me.set("yaw", n.state.yaw.into());
                let atv = Val::Arr(at.iter().map(|&x| Val::Num(x)).collect());
                clash_core::senses::struck(&mut n.minds.senses, &atv, &me, now);
            }
        }
    }

    /// An `error` refusing a strike: its cut awaits no reply.
    pub fn strike_refused(&mut self) {
        let Some((owner, sid)) = self.strike_replies.pop_front() else { return };
        if let Some(c) = self.npc_mut(owner).and_then(|n| n.f.cut.as_mut()).filter(|c| c.pending && c.swing.id == sid) {
            c.pending = false;
        }
    }
}

/// Attack.carryThrough(samples, weapon, toward) for a punch.
fn carry_through(samples: &[SBlade], toward: Option<V>) -> Vec<SBlade> {
    const CARRY: f64 = 0.1;
    const CARRY_STEPS: usize = 3;
    let n = samples.len();
    if n < 2 {
        return samples.to_vec();
    }
    let last = samples[n - 1];
    let mut d = match toward {
        Some(t) if hyp(t) > 0.0 => t,
        _ => {
            let p = samples[n.saturating_sub(3)].tip;
            [last.tip[0] - p[0], last.tip[1] - p[1], last.tip[2] - p[2]]
        }
    };
    if hyp(d) < 0.005 {
        d = [last.tip[0] - last.base[0], last.tip[1] - last.base[1], last.tip[2] - last.base[2]];
    }
    let l = hyp(d);
    if !(l > 0.0) {
        return samples.to_vec();
    }
    let mut out = samples.to_vec();
    for k in 1..=CARRY_STEPS {
        let kk = (CARRY * k as f64) / CARRY_STEPS as f64 / l;
        out.push(SBlade { base: [0, 1, 2].map(|j| last.base[j] + d[j] * kk), tip: [0, 1, 2].map(|j| last.tip[j] + d[j] * kk), thrust: None });
    }
    out
}

/// Bout.pause(swing, now, pauseMs).
fn pause(s: &mut Swung, now: f64, ms: f64) {
    let until = now + ms;
    s.pause = Some(match s.pause {
        Some((from, u)) => (from, js::max(u, until)),
        None => (now, until),
    });
}

#[allow(dead_code)]
fn unused(_: &Swung, now: f64) -> bool {
    let _ = live_stage;
    now > 0.0
}
