//! The bodies placed and the bots' rounds flown (main.js placeBody,
//! Cut.rigid/place, bowFly, roundMeets, bowShot; bow.js meets, landing;
//! gun.js meetBlock): each body's voxels kept from its snapshot and
//! changes, posed by its bones each frame; each round a bot fired flown
//! against them and the place, and what it met told (`shot`, `meets`,
//! `land`). Line for line where cheap; close elsewhere: no water, no held
//! weapons met (Bout.weaponTouch, TODO(6e)), corpses and pieces not placed
//! (TODO), no sounds, debris or paint (the page's own).

use super::world::World;
use clash_core::contact::{self, Reach};
use clash_core::flight;
use clash_core::js;
use clash_core::val::Val;
use std::collections::HashMap;


const RACK_WALL_Z: f64 = -12.0;
const RACK_X: [f64; 2] = [-3.9, 8.1];
const RACK_Y: [f64; 2] = [0.9, 2.3];
const EARTH_MOST: f64 = 0.3;
const EARTH_PER: f64 = 0.004;
const WOOD_MOST: f64 = 0.08;
const WOOD_PER: f64 = 0.0016;
const VOXEL_M: f64 = 0.02;
const EARTH_SIN: f64 = 0.14;
const WOOD_SIN: f64 = 0.4;
const MAX_SPAN_MS: f64 = 2000.0;

/// A body's voxels (Voxels set: in the order come), and placed (Cut.rigid,
/// Cut.place, placeBody).
#[derive(Debug, Clone, Default)]
pub struct Vox {
    /// (key, part, x, y, z); a removed one's part is u16::MAX until rebuilt
    pub list: Vec<(i32, u16, i8, i8, i8)>,
    pub at: HashMap<i32, usize>,
    pub dirty: bool,
    pub local: Vec<f32>,
    pub body: contact::Body,
    pub placed: bool,
    pub centre: [f64; 3],
    pub radius: f64,
    pub top: f64,
    /// bumped on every change of its voxels (the page's new cuttable entry)
    pub era: u64,
}

fn vkey(part: u8, x: i8, y: i8, z: i8) -> i32 {
    ((i32::from(part) * 256 + i32::from(x) + 128) * 256 + i32::from(y) + 128) * 256 + i32::from(z) + 128
}

impl Vox {
    pub fn put(&mut self, part: u8, x: i8, y: i8, z: i8) {
        let k = vkey(part, x, y, z);
        if let std::collections::hash_map::Entry::Vacant(slot) = self.at.entry(k) {
            slot.insert(self.list.len());
            self.list.push((k, u16::from(part), x, y, z));
        }
        self.dirty = true;
        self.era += 1;
    }
    pub fn remove(&mut self, part: u8, x: i8, y: i8, z: i8) {
        if let Some(i) = self.at.remove(&vkey(part, x, y, z)) {
            self.list[i].1 = u16::MAX;
        }
        self.dirty = true;
        self.era += 1;
    }
    /// Cut.rigid(set, skin, voxelMetres), made again when the set changed.
    pub fn rigid(&mut self, splits: &[(usize, usize, f64)], m: f64) {
        if !self.dirty {
            return;
        }
        self.dirty = false;
        // put/remove already maintain the key index. A crush, mark or
        // append leaves it intact. Only a deletion shifts existing rows,
        // and then only the suffix past the first tombstone needs repair.
        if self.list.len() != self.at.len() {
            let first = self.list.iter().position(|v| v.1 == u16::MAX).expect("removed voxel");
            self.list.retain(|v| v.1 != u16::MAX);
            for (i, v) in self.list.iter().enumerate().skip(first) {
                *self.at.get_mut(&v.0).expect("surviving voxel") = i;
            }
        }
        let n = self.list.len();
        self.body.count = n;
        self.body.bone.clear();
        self.body.bone.reserve(n);
        self.local.clear();
        self.local.reserve(3 * n);
        for &(_, part, x, y, z) in &self.list {
            let (part, y0) = (usize::from(part), f64::from(y));
            let bone = splits.iter().find(|s| s.0 == part && y0 < s.2).map_or(part, |s| s.1);
            self.body.bone.push(bone as u16);
            self.local.extend_from_slice(&[(f64::from(x) * m) as f32, (y0 * m) as f32, (f64::from(z) * m) as f32]);
        }
        self.body.world.clear();
        self.body.world.resize(3 * n, 0.0);
    }
    /// Cut.place(rigid, bones) and placeBody's bounds.
    fn place(&mut self, bones: &[f32], voxel_mm: f64) {
        let nb = bones.len() / 16;
        let b = &mut self.body;
        b.axes.resize(9 * nb, 0.0);
        for k in 0..nb {
            for c in 0..3 {
                for r in 0..3 {
                    b.axes[9 * k + 3 * c + r] = f64::from(bones[16 * k + 4 * c + r]);
                }
            }
        }
        let (mut x0, mut y0, mut z0, mut x1, mut y1, mut z1) = (f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for i in 0..b.count {
            let bo = usize::from(b.bone[i]);
            let j = 3 * i;
            if bo >= nb {
                b.world[j] = f32::INFINITY;
                b.world[j + 1] = f32::INFINITY;
                b.world[j + 2] = f32::INFINITY;
            } else {
                let o = 16 * bo;
                let m = |k: usize| f64::from(bones[o + k]);
                let (x, y, z) = (f64::from(self.local[j]), f64::from(self.local[j + 1]), f64::from(self.local[j + 2]));
                b.world[j] = (m(0) * x + m(4) * y + m(8) * z + m(12)) as f32;
                b.world[j + 1] = (m(1) * x + m(5) * y + m(9) * z + m(13)) as f32;
                b.world[j + 2] = (m(2) * x + m(6) * y + m(10) * z + m(14)) as f32;
            }
            let (x, y, z) = (f64::from(b.world[j]), f64::from(b.world[j + 1]), f64::from(b.world[j + 2]));
            if x < x0 {
                x0 = x;
            }
            if x > x1 {
                x1 = x;
            }
            if y < y0 {
                y0 = y;
            }
            if y > y1 {
                y1 = y;
            }
            if z < z0 {
                z0 = z;
            }
            if z > z1 {
                z1 = z;
            }
        }
        let half = voxel_mm / 2000.0;
        self.centre = [(x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0];
        self.radius = js::hypot3(x1 - x0, y1 - y0, z1 - z0) / 2.0 + half * 3f64.sqrt();
        self.top = y1 + half;
        self.placed = b.count > 0 && self.radius.is_finite();
    }
}

/// `Number(x) || 0`
fn num0(v: &Val) -> f64 {
    let x = v.num();
    if x.is_nan() { 0.0 } else { x }
}

/// Cut.reach(row, voxelMm, thrusting)
pub fn reach_of(row: Option<&Val>, voxel_mm: f64, thrusting: bool) -> Reach {
    let r_of = |half: &Val| ((voxel_mm / 2.0 + js::max(0.0, num0(half))) * 3f64.sqrt()) / 1000.0;
    let zones: Option<&[Val]> = row.map(|r| r.get("zones")).filter(|z| matches!(z.inner(), Val::Arr(_)) && !z.is_empty()).map(|z| z.items());
    let len_of = |r: &Val| {
        let l = r.get("length_mm");
        num0(if l.nullish() { r.get("blade_mm") } else { l })
    };
    let shortened = match (row, zones) {
        (Some(r), Some(z)) => r.get("worn").truthy() && len_of(r) > 0.0 && z[z.len() - 1].get("to_mm").num() < len_of(r),
        _ => false,
    };
    let sphere = !shortened && zones.is_none_or(|z| z.len() == 1 && z[0].get("contact").is("edged") && !z[0].get("pointed").truthy() && !z[0].get("soft").truthy());
    let Some(row) = row else { return Reach::Sphere(r_of(&Val::Num(0.0))) };
    if sphere {
        return Reach::Sphere(r_of(match zones {
            Some(z) => z[0].get("half_thickness_mm"),
            None => row.get("half_thickness_mm"),
        }));
    }
    let zones = zones.unwrap();
    let mut len = len_of(row);
    if len == 0.0 {
        len = zones[zones.len() - 1].get("to_mm").num();
        if len == 0.0 || len.is_nan() {
            len = 1.0;
        }
    }
    let zs: Vec<contact::Zone> = zones
        .iter()
        .map(|z| contact::Zone { from_mm: z.get("from_mm").num(), to_mm: z.get("to_mm").num(), g: (voxel_mm / 2.0 + js::max(0.0, num0(z.get("half_thickness_mm")))) / 1000.0, point: z.get("contact").is("piercing") || z.get("pointed").truthy() })
        .collect();
    let grow = zs.iter().fold(voxel_mm / 2000.0, |a, z| js::max(a, z.g));
    let step = zs.iter().fold(voxel_mm / 2000.0, |a, z| js::min(a, z.g));
    Reach::Box(contact::Profile { thrust: thrusting, length_mm: len, zones: zs, grow, max: grow * 3f64.sqrt(), step })
}

/// Where a segment meets the place (Bow.meets): kind, at, u, normal, block.
pub(super) struct Met {
    pub kind: &'static str,
    pub at: [f64; 3],
    pub u: f64,
    pub normal: [f64; 3],
    pub block: usize,
}

fn unit(v: [f64; 3]) -> ([f64; 3], f64) {
    let sp = js::hypot3(v[0], v[1], v[2]);
    let sp = if sp == 0.0 || sp.is_nan() { 1.0 } else { sp };
    ([v[0] / sp, v[1] / sp, v[2] / sp], sp)
}

/// Bow.quatTo(d)
fn quat_to(d: [f64; 3]) -> [f64; 4] {
    let l = js::hypot3(d[0], d[1], d[2]);
    if !(l > 0.0) {
        return [0.0, 0.0, 0.0, 1.0];
    }
    let u = [d[0] / l, d[1] / l, d[2] / l];
    let mut q = [u[2], 0.0, -u[0], 1.0 + u[1]];
    if q[3] < 1e-6 {
        q = [1.0, 0.0, 0.0, 0.0];
    }
    let n = js::hypot_n(&q);
    [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}
/// Bow's transform(tip, dir): ints, mm and the quaternion × 10000
fn transform(tip: [f64; 3], dir: [f64; 3]) -> String {
    let q = quat_to(dir);
    format!("{} {} {} {} {} {} {}", int(tip[0] * 1000.0), int(tip[1] * 1000.0), int(tip[2] * 1000.0), int(q[0] * 10000.0), int(q[1] * 10000.0), int(q[2] * 10000.0), int(q[3] * 10000.0))
}

pub(super) fn int(x: f64) -> String {
    let r = js::round(x);
    js::show(if r == 0.0 { 0.0 } else { r })
}

impl World {
    /// The skin's splits (Rig.skin): (part, bone, below) for each knee.
    pub(crate) fn splits(&self) -> Vec<(usize, usize, f64)> {
        let (Some(r), Some(mm)) = (self.rig.as_ref(), self.voxel_mm) else { return vec![] };
        r.core.bones.iter().enumerate().filter_map(|(i, b)| b.knee.map(|k| (b.part, i, js::round((k[1] * 1000.0) / mm * 2.0) / 2.0))).collect()
    }

    /// A body's snapshot: its voxels anew.
    pub fn vox_snapshot(&mut self, body: i64, voxels: &[crate::net::Voxel]) {
        let v = self.vox.entry(body).or_default();
        v.list.clear();
        v.at.clear();
        v.at.reserve(voxels.len());
        v.list.reserve(voxels.len());
        for x in voxels {
            v.put(x.part, x.x, x.y, x.z);
        }
        v.dirty = true;
    }
    /// A body's changes (applyChanges): removed, or put.
    pub fn vox_changes(&mut self, body: i64, changes: &[(crate::net::Voxel, bool)]) {
        let v = self.vox.entry(body).or_default();
        for (x, removed) in changes {
            if *removed {
                v.remove(x.part, x.x, x.y, x.z);
            } else {
                v.put(x.part, x.x, x.y, x.z);
            }
        }
    }

    /// The pose loop's end for npc `i` (main.js 12721-12740): its bones
    /// (Rig.matrices of its angles, clamped in place, at its root) and its
    /// voxels placed by them (placeBody); its drawn top.
    pub fn place_npc(&mut self, i: usize) {
        let (Some(r), Some(mm)) = (self.rig.as_ref(), self.voxel_mm) else { return };
        let splits = self.splits();
        let n = &mut self.npcs[i];
        let Some(a) = n.angles.as_mut() else { return };
        r.core.clamp(a);
        let root = clash_core::rig::Root { pos: n.root.pos, yaw: n.root.yaw, pitch: n.root.pitch, roll: n.root.roll };
        r.core.matrices(&root, a, &mut n.bones);
        if let Some(v) = self.vox.get_mut(&n.id) {
            v.rigid(&splits, mm / 1000.0);
            v.place(&n.bones, mm);
            if v.placed {
                n.top = Some(v.top - n.state.pos[1]);
            }
        }
    }

    /// Bow.meets(a, b): where a segment meets the place.
    pub(super) fn meets(&self, a: [f64; 3], b: [f64; 3]) -> Option<Met> {
        let place = self.place.as_ref()?;
        let m = place.segment(a, b)?;
        let mut kind = match place.class_of(Some(m.block)) {
            Some("earth") => "floor",
            Some("timber") => "wood",
            _ => "wall",
        };
        let wz = RACK_WALL_Z.abs();
        if m.normal[2].abs() > 0.5 && (m.at[2].abs() - wz).abs() < 1e-6 {
            let x = if m.at[2] < 0.0 { m.at[0] } else { -m.at[0] };
            if x >= RACK_X[0] && x <= RACK_X[1] && m.at[1] >= RACK_Y[0] && m.at[1] <= RACK_Y[1] {
                kind = "wood";
            }
        }
        Some(Met { kind, at: m.at, u: m.t, normal: m.normal, block: m.block })
    }

    /// Bow.lying(at, dir): lying flat on the highest top there.
    fn lying(&self, at: [f64; 3], dir: [f64; 3]) -> String {
        let mut d = [dir[0], 0.0, dir[2]];
        if !(d[0].abs() + d[2].abs() > 0.0) {
            d = [0.0, 0.0, 1.0];
        }
        let Some(place) = self.place.as_ref() else { return transform(at, d) };
        let f = place.core.field;
        let x = js::max(f[0] + 0.1, js::min(f[3] - 0.1, at[0]));
        let z = js::max(f[2] + 0.1, js::min(f[5] - 0.1, at[2]));
        let g = place.ground_at(x, z, at[1], 0.05);
        transform([x, g.unwrap_or(0.0) + 0.006, z], d)
    }

    /// Bow.landing(m, v, k): where it comes to rest (its `land` transform).
    fn landing(&self, m: &Met, v: [f64; 3]) -> String {
        let sp = js::hypot3(v[0], v[1], v[2]);
        let d = if sp > 0.0 { [v[0] / sp, v[1] / sp, v[2] / sp] } else { [0.0, -1.0, 0.0] };
        let into = -(d[0] * m.normal[0] + d[1] * m.normal[1] + d[2] * m.normal[2]);
        let stick = self.tuned("shot.stick_voxels").unwrap_or(2000.0) / 1000.0;
        let least = js::max(1.0, stick) * VOXEL_M;
        if m.kind == "floor" || m.kind == "wood" {
            let earth = m.kind == "floor";
            let sunk = js::min(if earth { EARTH_MOST } else { WOOD_MOST }, sp * if earth { EARTH_PER } else { WOOD_PER });
            if sunk >= least && into >= if earth { EARTH_SIN } else { WOOD_SIN } {
                return transform([m.at[0] + d[0] * sunk, m.at[1] + d[1] * sunk, m.at[2] + d[2] * sunk], d);
            }
        }
        let foot = [m.at[0] + m.normal[0] * 0.1, m.at[1] + m.normal[1] * 0.1, m.at[2] + m.normal[2] * 0.1];
        self.lying(foot, d)
    }

    /// bowFly(now, dt) for the rounds flown here (the bots').
    pub fn bow_fly(&mut self, now: f64, dt: f64) {
        if self.flying.is_empty() || self.arms.is_none() {
            return;
        }
        let mm = self.voxel_mm.unwrap_or(25.0);
        let ids: Vec<i64> = self.flying.keys().copied().collect();
        let mut steps = Vec::new();
        let mut hits = Vec::new();
        for arrow in ids {
            let f = &self.flying[&arrow];
            if f.done {
                continue;
            }
            if now - f.born > 15000.0 {
                self.flying.get_mut(&arrow).unwrap().done = true;
                continue;
            }
            let (by, len, round) = (f.by, f.len, f.round);
            let reach = reach_of(self.arms.as_ref().unwrap().row(if f.weapon.is_empty() { "arrow" } else { &f.weapon }), mm, true);
            // (Bow.flyTouching: the flight, carried by the wind, and each
            // step's first touch on the bodies its archer may hit)
            flight::fly(flight::State { p: f.p, v: f.v }, dt, f.c, None, 1.0, self.wind_at(f.p), &mut steps);
            let list: Vec<i64> = self.npcs.iter().filter(|n| n.id != by && self.sets.contains(&n.id) && self.vox.get(&n.id).is_some_and(|v| v.placed && v.body.count > 0)).map(|n| n.id).collect();
            {
                let bodies: Vec<([f64; 3], f64, &contact::Body)> = list.iter().map(|id| { let v = &self.vox[id]; (v.centre, v.radius, &v.body) }).collect();
                flight::touches(&steps, len, &bodies, &reach, &mut hits);
            }
            // TODO(6e): Bout.weaponTouch, the held weapons of its foe met first
            for (k, (from, to)) in steps.iter().enumerate() {
                let hit = hits.get(k).copied().flatten();
                let m = self.meets(from.p, to.p);
                if let Some((u, bi)) = hit {
                    if m.as_ref().is_none_or(|m| u <= m.u) {
                        self.bow_shot(arrow, list[bi], from, to, u);
                        break;
                    }
                }
                if let Some(m) = m {
                    if round {
                        if self.round_meets(arrow, to, &m) {
                            break;
                        }
                    } else {
                        let surface = live_surface([-m.normal[0], -m.normal[1], -m.normal[2]]);
                        self.send(&format!("meets {arrow} {} {surface} point", m.block));
                    }
                    let l = self.landing(&m, to.v);
                    self.send(&format!("land {arrow} {l}"));
                    self.flying.get_mut(&arrow).unwrap().done = true;
                    break;
                }
                let f = self.flying.get_mut(&arrow).unwrap();
                f.p = to.p;
                f.v = to.v;
            }
        }
    }

    /// roundMeets: a round meets the place's matter (Gun.meetBlock): off
    /// it or on through (true: it flies on from there), or stopped in it
    /// (false); the block told it met it, once.
    fn round_meets(&mut self, arrow: i64, to: &flight::State, m: &Met) -> bool {
        let Some(place) = self.place.as_ref() else { return false };
        let id = m.block;
        let v = to.v;
        let (d, sp) = unit(v);
        let mat = place.material(id);
        let cls = if mat.cls.is_empty() { "stone" } else { mat.cls.as_str() };
        let density = mat.density as f64;
        let lo = [place.lo(id, 0), place.lo(id, 1), place.lo(id, 2)];
        let hi = [place.hi(id, 0), place.hi(id, 1), place.hi(id, 2)];
        let tv = |k: &str, dflt: f64| self.tuned(k).unwrap_or(dflt);
        let per_mm = match cls {
            "earth" => tv("shot.earth_mj", 6000.0),
            "timber" => tv("shot.timber_mj", 6000.0),
            _ => tv("shot.stone_mj", 20000.0),
        } / 1e6;
        let ric_cos = tv("shot.ricochet_cos_pm", 340.0) / 1000.0;
        let ric_keep = tv("shot.ricochet_keep_pm", 600.0) / 1000.0;
        let timber_or_earth = cls == "timber" || cls == "earth";
        let f = &self.flying[&arrow];
        let kg = if f.kg != 0.0 && !f.kg.is_nan() { f.kg } else { 0.008 };
        if !f.met.contains(&id) {
            let surface = live_surface([-m.normal[0], -m.normal[1], -m.normal[2]]);
            self.flying.get_mut(&arrow).unwrap().met.push(id);
            self.send(&format!("meets {arrow} {id} {surface} point"));
        }
        let n = m.normal;
        let cos = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
        let f = self.flying.get_mut(&arrow).unwrap();
        if !timber_or_earth && cos <= ric_cos {
            let dn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
            f.p = [m.at[0] + n[0] * 0.01, m.at[1] + n[1] * 0.01, m.at[2] + n[2] * 0.01];
            f.v = [0, 1, 2].map(|i| (v[i] - 2.0 * dn * n[i]) * ric_keep);
            return true;
        }
        let per_m = per_mm * js::max(0.0, density) * 1000.0;
        let energy = 0.5 * kg * sp * sp;
        let mut far = f64::INFINITY;
        for a in 0..3 {
            if d[a].abs() < 1e-9 {
                continue;
            }
            let t = ((if d[a] > 0.0 { hi[a] } else { lo[a] }) - m.at[a]) / d[a];
            if t < far {
                far = t;
            }
        }
        let far = js::max(0.0, far);
        if !(per_m > 0.0) || energy / per_m <= far {
            return false;
        }
        let left = js::max(0.0, 1.0 - (far * per_m) / energy).sqrt();
        f.p = [0, 1, 2].map(|i| m.at[i] + d[i] * far + d[i] * 0.01);
        f.v = [v[0] * left, v[1] * left, v[2] * left];
        true
    }

    /// bowShot: the round met body `body` at `u` of the step: its `shot`
    /// line (Cut.request), the tip from a little before there on through
    /// 0.8 m, against the body as it is drawn (strikeTarget).
    fn bow_shot(&mut self, arrow: i64, body: i64, from: &flight::State, to: &flight::State, u: f64) {
        let p0 = [0, 1, 2].map(|i| from.p[i] + (to.p[i] - from.p[i]) * u);
        let v = to.v;
        let (d, sp) = unit(v);
        let (back, ahead, n) = (0.1, 0.8, 9usize);
        let f = self.flying.get_mut(&arrow).unwrap();
        f.done = true;
        f.p = p0;
        f.v = v;
        let (by, len) = (f.by, f.len);
        let weapon = if f.weapon.is_empty() { "arrow".to_string() } else { f.weapon.clone() };
        let Some(t) = self.npc(body) else { return };
        let Some(angles) = t.angles.as_ref() else { return };
        let pose = super::cut::Pose { pos: t.root.pos, yaw: t.root.yaw, pitch: t.root.pitch, roll: t.root.roll, angles };
        let Some(pw) = super::cut::pose_words(self.rig.as_ref().unwrap(), &pose) else { return };
        let mut w = vec![by.to_string(), weapon, "shot".into(), "point".into(), "0".into(), "0".into(), int(js::min(MAX_SPAN_MS, js::max(1.0, js::round(((back + ahead) / sp) * 1000.0)))), n.to_string()];
        for i in 0..n {
            let t = -back + ((back + ahead) * i as f64) / (n - 1) as f64;
            let b = flight::blade([0, 1, 2].map(|k| p0[k] + d[k] * t), v, len);
            for end in [b.base, b.tip] {
                for k in 0..3 {
                    w.push(int(end[k] * 1000.0));
                }
            }
        }
        // (Respawn.tail: the host fights no enemy of its own)
        let line = format!("shot {arrow} {} 1 {body} A {pw} e 0", w.join(" "));
        self.send(&line);
    }
}

/// Live.surfaceOf(normal)
pub(super) fn live_surface(n: [f64; 3]) -> u8 {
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

#[cfg(test)]
mod voxel_tests {
    use super::*;

    #[test]
    fn voxel_indices_follow_deletions_and_reused_keys() {
        let mut v = Vox::default();
        let mut expected = Vec::new();
        for z in -12..=12 {
            v.put(1, 2, 3, z);
            expected.push(z);
        }
        v.rigid(&[], 0.02);
        let mut era = v.era;
        for (remove, z) in [(true, 3), (true, 3), (false, 3), (true, -12), (true, 12), (false, 9), (true, 3), (false, 3)] {
            if remove {
                v.remove(1, 2, 3, z);
                expected.retain(|&old| old != z);
            } else {
                v.put(1, 2, 3, z);
                if !expected.contains(&z) { expected.push(z); }
            }
            era += 1;
            v.rigid(&[], 0.02);
            assert_eq!(v.era, era);
            assert_eq!(v.at.len(), expected.len());
            assert_eq!(v.body.count, expected.len());
            for (i, &z) in expected.iter().enumerate() {
                assert_eq!(v.at[&vkey(1, 2, 3, z)], i);
                assert_eq!(v.list[i].4, z);
                assert_eq!(v.local[3 * i + 2], (f64::from(z) * 0.02) as f32);
            }
        }
        v.remove(1, 2, 3, -1);
        v.put(1, 2, 3, -1);
        v.rigid(&[], 0.02);
        assert_eq!(v.at[&vkey(1, 2, 3, -1)], expected.len() - 1);
    }
}
