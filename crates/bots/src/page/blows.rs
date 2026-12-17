//! The bots' blows that are not clicked swings, and what a blow does to
//! the body it meets as the page shows it: liveFrame's live contacts
//! (`live` lines, answered by `lived`), contactFelt's flinch at contact,
//! the replies' flinch and Senses.struck, Cut.flinch and Cut.lean. Line
//! for line where cheap; close elsewhere (no Hits.first voxel walk: a body
//! met is felt; no armour turning a blade at contact; no sounds, blood or
//! predicted cuts, the page's own).

use super::live::{self, Blade};
use super::world::World;
use clash_core::contact;
use clash_core::js;
use clash_core::val::Val;

/// Cut's flinch: degrees, degrees per unit absorbed, ms.
const FLINCH_CAP: f64 = 15.0;
const FLINCH_PER_MOMENTUM: f64 = 0.1;
const FLINCH_MS: f64 = 300.0;

/// A blow's lean (Cut.flinch): { t0, bend, side }.
#[derive(Debug, Clone, Copy)]
pub struct Flinch {
    pub t0: f64,
    pub bend: f64,
    pub side: f64,
}

/// Cut.flinch(absorbed, travel, yaw, t).
pub fn flinch(absorbed: f64, travel: [f64; 3], yaw: f64, t: f64) -> Option<Flinch> {
    let len = js::hypot(travel[0], travel[2]);
    let amount = js::min(FLINCH_CAP, js::max(0.0, absorbed) * FLINCH_PER_MOMENTUM);
    if !(len > 0.0) || !(amount > 0.0) {
        return None;
    }
    let (sy, cy) = (js::sin(yaw), js::cos(yaw));
    let left = (-cy * travel[0] + sy * travel[2]) / len;
    let front = (-sy * travel[0] - cy * travel[2]) / len;
    Some(Flinch { t0: t, bend: amount * front, side: -amount * left })
}

/// Cut.lean(f, t, angles): the flinch faded over FLINCH_MS, on the waist.
pub fn lean(f: Option<&Flinch>, t: f64, rig: &clash_core::rig::Rig, a: &mut clash_core::rig::Angles) {
    let (Some(f), Some(j)) = (f, rig.torso) else { return };
    let e = (t - f.t0) / FLINCH_MS;
    if !(0.0..1.0).contains(&e) {
        return;
    }
    let k = (1.0 - e) * (1.0 - e);
    a.v[j][1] += f.bend * k;
    a.v[j][2] += f.side * k;
}

/// Motion.fallOf(f): which way the last blow would fell it.
pub fn fall_of(f: Option<&Flinch>) -> &'static str {
    let Some(f) = f.filter(|f| f.bend.abs() + f.side.abs() > 0.0) else { return "forward" };
    if f.bend.abs() >= f.side.abs() {
        if f.bend >= 0.0 { "forward" } else { "back" }
    } else if f.side > 0.0 {
        "right"
    } else {
        "left"
    }
}

/// A blow sent and not yet answered (liveSent's record): its target, where
/// its head met, its travel, its striker, whether it was felt at contact.
#[derive(Debug, Clone)]
pub struct Blow {
    pub target: i64,
    pub at: [f64; 3],
    pub travel: [f64; 3],
    pub by: i64,
    pub felt: bool,
}

/// The hits.* knobs a contact is felt by: (on, flinch, voxels).
fn hits_knobs(t: &std::collections::HashMap<String, f64>) -> (bool, f64, f64) {
    let v = |k: &str, d: f64| t.get(k).copied().filter(|x| x.is_finite()).unwrap_or(d);
    (v("hits.at_contact", 1000.0) > 0.0, v("hits.flinch_pm", 750.0) / 1000.0, js::max(0.0, js::round(v("hits.predict_voxels", 24000.0) / 1000.0)))
}

/// Hits.HARD: the materials whose shells turn a blade; Hits.ITEM's rows
/// (shear yield, .., .., point pm).
const HARD: [u8; 10] = [0, 1, 2, 5, 6, 7, 9, 11, 12, 16];
const ITEM: [[f64; 4]; 17] = [
    [400.0, 600.0, 50.0, 4000.0], [320.0, 480.0, 60.0, 4000.0], [60.0, 95.0, 300.0, 1000.0], [30.0, 55.0, 400.0, 1000.0], [12.0, 28.0, 700.0, 1000.0], [120.0, 60.0, 30.0, 1000.0], [900.0, 1200.0, 20.0, 4000.0], [360.0, 520.0, 40.0, 200.0], [25.0, 45.0, 250.0, 600.0],
    [2600.0, 900.0, 120.0, 4000.0], [300.0, 520.0, 450.0, 9000.0], [300.0, 480.0, 60.0, 4000.0], [340.0, 500.0, 80.0, 2500.0], [18.0, 35.0, 500.0, 500.0], [6.0, 12.0, 300.0, 200.0], [60.0, 90.0, 200.0, 1000.0], [70.0, 50.0, 20.0, 1000.0],
];

impl World {
    /// The held weapons of body `id` as solids posed now (Bout.solids of
    /// Bout.wielded; TODO(6e): a shield's plate, the stowed item).
    pub fn solids_of(&mut self, id: i64) -> Vec<contact::Solid> {
        let Some(arms) = self.arms.as_ref() else { return vec![] };
        let Some(bones) = self.npc(id).map(|n| n.bones.clone()) else { return vec![] };
        if bones.is_empty() {
            return vec![];
        }
        let mut out = vec![];
        for e in super::weapons::items(&self.holds, id, Some(arms)) {
            let Some(h) = super::weapons::swing_for(arms, &self.weps, &self.holds, id, "light", Some(e.left), None) else { continue };
            if h.bare {
                continue;
            }
            let zones = solid_zones(&h.row);
            let row = clash_core::attack::Row::from_val(&h.row);
            let Some(m) = self.motion.as_mut() else { return out };
            let (base, tip) = m.attack().blade(&bones, &row, e.left);
            out.push(contact::Solid { base, tip, zones, plate: None });
        }
        out
    }

    /// liveFrame's contact part for bot `i` (its live weapon not in a
    /// swing, posed, its blade `blade` along `axis`): its tracker kept; a
    /// meeting with the other body with real speed, once a pass, sends a
    /// `live` line, awaited, and felt at once.
    pub fn live_contact(&mut self, i: usize, blade: Option<(Blade, [f64; 3])>, now: f64, dt: f64) {
        let other = self.npcs[i].f.other;
        let Some((blade, axis)) = blade else {
            live::keep(&mut self.npcs[i].live_tracker, None, None, None);
            return;
        };
        let other_at = self.npc(other).map(|o| o.root.pos);
        let n = &self.npcs[i];
        let Some(l) = n.live.as_ref() else { return };
        let row = l.row.clone();
        let rel = live::relative(&n.live_tracker, &row, &blade, other_at, dt, Some(other));
        live::keep(&mut self.npcs[i].live_tracker, Some(&blade), other_at, Some(other));
        let Some(rel) = rel else { return };
        if !self.open {
            return;
        }
        let mm = self.voxel_mm.unwrap_or(25.0);
        if !self.sets.contains(&other) || !self.vox.get(&other).is_some_and(|v| v.placed && v.body.count > 0) {
            return;
        }
        let reach = super::fly::reach_of(Some(&row), mm, false);
        let touching = {
            let v = &self.vox[&other];
            let s0 = contact::Blade { base: rel.samples[0].base, tip: rel.samples[0].tip };
            let s1 = contact::Blade { base: rel.samples[1].base, tip: rel.samples[1].tip };
            contact::first_touch(Some(&s0), &s1, &v.body, &reach, false) >= 0.0
        };
        // (its path meeting the other's held weapon: a meeting of weapons)
        let solids = self.solids_of(other);
        let zb = solid_zones(&row);
        let met = if zb.is_empty() || solids.is_empty() {
            None
        } else {
            let s0 = contact::Blade { base: rel.samples[0].base, tip: rel.samples[0].tip };
            let s1 = contact::Blade { base: rel.samples[1].base, tip: rel.samples[1].tip };
            contact::weapon_touch(Some(&s0), &s1, &solids, &zb)
        };
        let wkey = -1 - other; // (`w${id}`: its weapon's own key)
        let tr = &mut self.npcs[i].live_tracker;
        if met.is_some() {
            // TODO(6e): the meeting of weapons (the faster closer sends it,
            // with the other's weapon's travel in the `L` tail): not sent
            let _ = live::may(tr, wkey, true, rel.speed, now);
            return;
        }
        let _ = live::may(tr, wkey, false, 0.0, now);
        if !live::may(tr, other, touching, rel.speed, now) {
            return;
        }
        // strikeTarget: the other as drawn
        let Some(o) = self.npc(other) else { return };
        let Some(angles) = o.angles.as_ref() else { return };
        let pose = super::cut::Pose { pos: o.root.pos, yaw: o.root.yaw, pitch: o.root.pitch, roll: o.root.roll, angles };
        let Some(pw) = super::cut::pose_words(self.rig.as_ref().unwrap(), &pose) else { return };
        let id = self.npcs[i].id;
        let l = self.npcs[i].live.as_ref().unwrap();
        let kind = live::contact(&row, rel.v, axis);
        let hand = if super::weapons::pair(&self.holds, id) { Some(l.left) } else { None };
        let weapon = l.weapon.clone();
        let head = live::head_at(&row, blade.base, blade.tip);
        let wk = self.knobs.wind.clone();
        let mine = super::wind::claim(&self.npcs[i].wind, now, &wk);
        let theirs = self.npc(other).and_then(|o| super::wind::claim(&o.wind, now, &wk));
        // Cut.request (one target, posed), Live.line, Respawn.tail
        let int = |x: f64| {
            let r = js::round(x);
            js::show(if r == 0.0 { 0.0 } else { r })
        };
        let mut w = vec![
            "live".to_string(),
            id.to_string(),
            weapon.clone(),
            "live".into(),
            kind.into(),
            int(js::max(0.0, js::round(rel.speed * 1000.0))),
            "0".into(),
            int(js::min(2000.0, js::max(1.0, js::round(dt * 1000.0)))),
            "2".into(),
        ];
        for s in &rel.samples {
            for end in [s.base, s.tip] {
                for k in 0..3 {
                    w.push(int(end[k] * 1000.0));
                }
            }
        }
        w.push("1".into());
        w.push(other.to_string());
        w.push("A".into());
        w.push(pw);
        if mine.is_some() || theirs.is_some() {
            let fig = |v: Option<f64>| v.map_or("1000".to_string(), |v| int(js::min(1000.0, js::max(0.0, v))));
            w.push(format!("b {} 1 {other} {}", fig(mine), fig(theirs)));
        }
        if let Some(left) = hand {
            w.push(format!("h {}", if left { 0 } else { 1 }));
        }
        let line = format!("{} e 0", w.join(" "));
        if !self.send(&line) {
            return;
        }
        let n = &mut self.npcs[i];
        n.struck_at = now;
        live::sent(&mut n.live_tracker, other, now);
        // (felt now: the struck body flinches, as the reply's absorbed would have it)
        let (on, k_flinch, k_voxels) = hits_knobs(&self.tuning);
        let grams = self.arms.as_ref().and_then(|a| super::weapons::weight(a, &weapon)).unwrap_or(0.0);
        let momentum = live::momentum(Some(&live::Fig { mass: grams / 1000.0, balance: 0.0, turn: f64::INFINITY, hand: 0.0, head: 0.0, reach: 0.0 }), 1.0, rel.v, axis);
        // contactFelt: what it meets first (Hits.first), felt; turned by
        // hard armour it cannot cut, it does not lean (turnedAtContact)
        let met = if on { self.first_met(other, &rel.samples, &reach, js::max(1.0, 4.0 * k_voxels) as usize) } else { None };
        let felt = met.is_some();
        let turned = met.is_some_and(|v| self.turned_at(other, v, momentum, kind == "point", kind == "blunt"));
        if felt && !turned && momentum > 0.0 {
            if let Some(o) = self.npc_mut(other) {
                let yaw = o.pose.yaw;
                o.flinch = flinch(momentum * k_flinch, rel.v, yaw, now).or(o.flinch);
            }
        }
        self.live_sent.push_back(Blow { target: other, at: head, travel: rel.v, by: id, felt });
    }

    /// Hits.first's voxel for one body: the first of its voxels the blade
    /// moving along `samples` meets (part, x, y, z), None for none.
    pub fn first_met(&self, body: i64, samples: &[Blade], reach: &contact::Reach, cap: usize) -> Option<(u16, i8, i8, i8)> {
        let v = self.vox.get(&body).filter(|v| v.placed && v.body.count > 0)?;
        let s: Vec<contact::Blade> = samples.iter().map(|b| contact::Blade { base: b.base, tip: b.tip }).collect();
        let thrust = match reach {
            contact::Reach::Box(p) => p.thrust,
            _ => false,
        };
        let m = contact::preview(&s, &v.body, reach, cap, &vec![thrust; s.len()]);
        if m.first < 0 {
            return None;
        }
        let e = v.list.get(m.first as usize)?;
        Some((e.1, e.2, e.3, e.4))
    }

    /// turnedAtContact: an edge or point on hard armour (within 2 voxels of
    /// the voxel met) whose yield its momentum is under.
    fn turned_at(&self, body: i64, v: (u16, i8, i8, i8), momentum: f64, point: bool, blunt: bool) -> bool {
        if blunt || !(momentum > 0.0) {
            return false;
        }
        let Some(worn) = self.armour.get(&body).filter(|w| !w.is_empty()) else { return false };
        let mut material = None;
        'found: for dx in -2i16..=2 {
            for dy in -2i16..=2 {
                for dz in -2i16..=2 {
                    let (x, y, z) = (i16::from(v.1) + dx, i16::from(v.2) + dy, i16::from(v.3) + dz);
                    for a in worn {
                        for c in self.item_cells.get(&a.item).map_or(&[][..], |c| &c[..]) {
                            if u16::from(c.0) == v.0 && c.1 == x && c.2 == y && c.3 == z && HARD.contains(&c.4) {
                                material = Some(c.4);
                                break 'found;
                            }
                        }
                    }
                }
            }
        }
        let Some(row) = material.and_then(|m| ITEM.get(m as usize)) else { return false };
        let edge_pm = self.tuning.get("armour.edge_pm").copied().filter(|x| x.is_finite()).unwrap_or(5500.0);
        let yield_at = if point { (row[0] * row[3]) / 1000.0 } else { (row[0] * edge_pm) / 1000.0 };
        momentum < yield_at
    }

    /// A blow's reply (`lived`; TODO(6e): `struck` for the clicked swings'):
    /// the struck body leans from it unless it was felt at contact, and
    /// feels it on that side (Senses.struck).
    pub fn blow_answered(&mut self, c: Option<Blow>, absorbed: f64, now: f64) {
        let Some(c) = c else { return };
        let Some(n) = self.npc_mut(c.target) else { return };
        let leans = flinch(absorbed, c.travel, n.pose.yaw, now);
        if !c.felt {
            n.flinch = leans.or(n.flinch);
        }
        if leans.is_some() && c.by != n.id {
            let mut me = Val::obj();
            me.set("pos", Val::Arr(n.state.pos.iter().map(|&x| Val::Num(x)).collect()));
            me.set("yaw", n.state.yaw.into());
            let at = Val::Arr(c.at.iter().map(|&x| Val::Num(x)).collect());
            clash_core::senses::struck(&mut n.minds.senses, &at, &me, now);
        }
    }
}

/// Bout.solidZones(row): each zone along the weapon (0..1) and its half
/// thickness (m).
pub fn solid_zones(row: &Val) -> Vec<contact::SZone> {
    let own = row.get("zones").items();
    let one;
    let zones: &[Val] = if own.is_empty() {
        let mut z = Val::obj();
        z.set("from_mm", 0.0.into());
        z.set("to_mm", super::weapons::length_of(row).into());
        z.set("half_thickness_mm", js::or0(row.get("half_thickness_mm").num()).into());
        one = [z];
        &one
    } else {
        own
    };
    let len = zones.iter().fold(0.0, |m, z| js::max(m, js::or0(z.get("to_mm").num())));
    if !(len > 0.0) {
        return vec![];
    }
    zones.iter().map(|z| contact::SZone { from: z.get("from_mm").num() / len, to: z.get("to_mm").num() / len, half: js::max(0.0, js::or0(z.get("half_thickness_mm").num())) / 1000.0 }).collect()
}
