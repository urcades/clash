//! What main.js keeps in its closures, as the bots' host needs it, and
//! its socket's handlers (main.js `handlers`): each message heard made so.

use super::clone;
use super::movement;
use super::npc::Npc;
use super::place::{self, Built};
use super::target;
use clash_core::js;
use crate::net::Msg;
use super::dm;
use super::cut;
use super::rig::{self, Rig};
use clash_core::val::Val;
use std::collections::{BTreeMap, HashMap, HashSet};

/// The host's player: a ghost, a body the server never has.
pub const GHOST: i64 = 7;
/// The clone's id in the match (none: 0).
pub const CLONE: i64 = 0;
pub const MAX_FIGHTERS: i64 = 6;

pub use super::weapons::Arms;
use super::weapons::{HoldMap, Weps};

/// A round or arrow flown here (`flying`'s record), as far as ported.
#[derive(Debug, Clone, Default)]
pub struct Flying {
    pub confirmed: bool,
    pub by: i64,
    pub round: bool,
    /// where it is and its velocity (m, m/s: `s`), when flown, flown out
    pub p: [f64; 3],
    pub v: [f64; 3],
    pub born: f64,
    pub done: bool,
    /// its row's name, kg, drag a metre, length
    pub weapon: String,
    pub kg: f64,
    pub c: f64,
    pub len: f64,
    /// the blocks it met (roundMeets' `f.met`)
    pub met: Vec<usize>,
}

/// `flying` as the page's Map keeps it: in the order first put (round ids
/// are not in firing order), so they fly in the page's order.
#[derive(Debug, Default)]
pub struct Flights {
    order: Vec<i64>,
    map: std::collections::HashMap<i64, Flying>,
}

impl Flights {
    pub fn is_empty(&self) -> bool {
        self.order.is_empty()
    }
    pub fn contains_key(&self, id: &i64) -> bool {
        self.map.contains_key(id)
    }
    pub fn insert(&mut self, id: i64, f: Flying) {
        if self.map.insert(id, f).is_none() {
            self.order.push(id);
        }
    }
    pub fn remove(&mut self, id: &i64) {
        if self.map.remove(id).is_some() {
            self.order.retain(|x| x != id);
        }
    }
    pub fn get_mut(&mut self, id: &i64) -> Option<&mut Flying> {
        self.map.get_mut(id)
    }
    pub fn keys(&self) -> impl Iterator<Item = &i64> {
        self.order.iter()
    }
}

impl std::ops::Index<&i64> for Flights {
    type Output = Flying;
    fn index(&self, id: &i64) -> &Flying {
        &self.map[id]
    }
}

#[derive(Default)]
pub struct World {
    /// The place the page plays in (`Place.current()`), as the server's
    /// `place` frame built it (`serverPlace`).
    pub place: Option<Built>,
    /// `Move.C`.
    pub move_c: movement::C,
    /// The fighters (`npcs`), in the order made (a Map).
    pub npcs: Vec<Npc>,
    /// `dmBots`: the bots this host drives.
    pub dm_bots: HashSet<i64>,
    /// `dmNames`: the match's roster.
    pub dm_names: BTreeMap<i64, String>,
    /// `botsDue`: a bot made anew before its body came here.
    pub bots_due: HashMap<i64, ([f64; 3], f64)>,
    /// `tuningValues`: each knob's value as the server sent it (×1000).
    pub tuning: HashMap<String, f64>,
    /// `deaths`: the death rows, by body.
    pub deaths: BTreeMap<i64, crate::net::Death>,
    /// The socket is open.
    pub open: bool,
    /// The lines sent, waiting for the socket.
    pub out: Vec<String>,
    /// `driving`: the bot driven now.
    pub driving: Option<i64>,
    /// `arms`: the arms rows (null until the frame comes).
    pub arms: Option<Arms>,
    /// `pieces.connected`: the pieces frame has come since the socket opened.
    pub pieces_connected: bool,
    /// `voxelMm`, `anatomyParts` and the rig built of them (placeParts).
    pub voxel_mm: Option<f64>,
    pub anatomy: Option<Val>,
    pub rig: Option<Rig>,
    /// `dmDue`: when the next `dm-at` is due.
    pub dm_due: f64,
    /// `sets`: the bodies whose voxels are here (by id; the voxels come later).
    pub sets: HashSet<i64>,
    /// `holds` (as shown: no cut runs on the host, Shellshock has none) and
    /// the rest of the holds frame (stowed, backs, belts, hung, pouches,
    /// withs, packs).
    pub holds: HoldMap,
    pub held_rest: crate::net::Holds,
    /// `itemWeapon`: what each item held once is.
    pub item_weapon: HashMap<i64, String>,
    /// `rack`: the rack's places.
    pub rack: BTreeMap<i64, Option<crate::net::Held>>,
    /// `swaps`: the takes sent and not yet answered: (owner, item, at).
    pub swaps: Vec<(i64, i64, f64)>,
    /// `arrowsBy`: where each arrow and round is (the floor frame's), and
    /// `floorItem`, the floor's items; `armourBy`, `standBy`, `shedBy`.
    pub arrows: BTreeMap<i64, crate::net::Arrow>,
    pub floor_items: BTreeMap<i64, i64>,
    pub armour: BTreeMap<i64, Vec<crate::net::WornPiece>>,
    /// `flying`: the rounds flown here, by id: confirmed by the floor frame.
    pub flying: Flights,
    /// Bow.armsOf(rig)
    pub arms_of: Option<super::arms::ArmsOf>,
    /// each body's voxels, placed (cuttable's rigid, placeBody)
    pub vox: std::collections::HashMap<i64, super::fly::Vox>,
    /// each body's density (kg/m³: the `float` frame, densityOf)
    pub density: HashMap<i64, i64>,
    /// Attack's leftCache for the rig (None until asked; Some(None) without a left arm)
    pub left_hold: Option<Option<clash_core::hold::Left>>,
    /// `bodyFigures`: each body's figures, as the server last said.
    pub figures: BTreeMap<i64, crate::net::Figures>,
    /// `Math.random` (the host's: keyed by the page's callers in a replay).
    pub rng: Option<Box<dyn crate::rng::Random>>,
    /// The knobs the tuning frame sets.
    pub knobs: super::knobs::Knobs,
    /// The weapons module's state (muscle, swing timing, worn items).
    pub weps: Weps,
    /// `itemCells`: each item's voxels' materials, in order (what armour weighs).
    pub cells: HashMap<i64, Vec<u8>>,
    /// itemCells' places: (part, x, y, z, material) of each item's voxels
    pub item_cells: HashMap<i64, Vec<(u8, i16, i16, i16, u8)>>,
    /// armourWeight's 250 ms memory and burdenOf's for the frame.
    pub armour_weights: HashMap<i64, (f64, f64)>,
    pub burden_memo: HashMap<i64, movement::Burden>,
    /// `lungsOf`, `bloodOf`, `breaks`.
    pub lungs: HashMap<i64, f64>,
    pub blood: BTreeMap<i64, crate::net::Blood>,
    /// painState (Pain)
    pub pain: super::pain::State,
    pub breaks: Vec<crate::net::Break>,
    /// `blood.wounds`: the open wounds, by `body:seq`, in the order come
    /// (Blood.wounds keeps a wound where it was).
    pub wounds: Vec<((i64, i64), crate::net::Wound)>,
    /// `organsState`: each body's retching (since, every).
    pub organs: HashMap<i64, (Option<f64>, f64)>,
    /// Hazard.make(place)'s zones (for Brink), made with the place.
    pub zones: Option<Val>,
    /// The rig's posing (Motion), made with the rig, and the reaches
    /// measured on it.
    pub motion: Option<Box<clash_core::motion::Motion>>,
    pub reach: super::view::Reach,
    /// The frame's number and each Core.think's arguments as JSON
    /// (replay --think), when kept.
    pub frame_no: u64,
    pub think_count: usize,
    /// `last` and the frame's `frameMs` (frameOnce's).
    pub last: f64,
    pub frame_ms: f64,
    pub think_log: Option<Vec<String>>,
    /// The place's map (Nav, grown whole), its search's scratch, the sky
    /// map; the grid's weather, the rain and the wind (rainFrame, gale);
    /// each body's poise told (tellPoise's poiseSent).
    pub nav: Option<Box<clash_core::nav::Nav>>,
    pub nav_scratch: std::cell::RefCell<clash_core::nav::Scratch>,
    pub sky: Option<super::weather::Sky>,
    pub grid_w: super::weather::GridWeather,
    pub rain: super::weather::Rain,
    pub rain_at: Option<f64>,
    pub gale: super::weather::Gale,
    pub gale_at: Option<f64>,
    pub gale_knobs: super::weather::GaleKnobs,
    pub poise_sent: HashMap<i64, super::pose::Poise>,
    /// solidBodies' partWas: each body's feet when last parted
    pub part_was: HashMap<i64, [f64; 3]>,
    /// cloneFooting's cells (footCache: cost, when) and how many new this bot's frame
    /// postureCache: what the postures keep for the rig.
    pub posture_cache: Option<super::posture::Cache>,
    pub foot_cache: std::cell::RefCell<HashMap<(i64, i64, i64), (f64, f64)>>,
    pub foot_new: std::cell::Cell<usize>,
    /// shovedAt: when each body last took a shove
    pub shoved_at: HashMap<i64, f64>,
    /// the swings' caches (Bout.fitReach's)
    pub swing_caches: super::swing::Caches,
    /// liveSent: the live contacts sent, oldest first, each answered in
    /// order by a `lived` frame or a `live:` refusal
    pub live_sent: std::collections::VecDeque<super::blows::Blow>,
    /// trackHeld's: each bot's held solids followed (Bout.track)
    pub held_tracks: HashMap<i64, super::clash::Track>,
    /// the strikes awaiting their reply, oldest first: (owner, swing number)
    pub strike_replies: std::collections::VecDeque<(i64, i64)>,
}

impl World {
    /// `net.send(line)` on the host: worded for the ghost when no bot is
    /// driven, said only when it names no body or the bot driven.
    pub fn send(&mut self, line: &str) -> bool {
        let l = if self.driving.is_none() { dm::mine(line, GHOST) } else { line.to_string() };
        if !dm::host_line(&l, &self.dm_bots, self.driving) || !self.open {
            return false;
        }
        self.out.push(l);
        true
    }

    /// `Number(tuningValues[key])`, None when not there.
    pub fn tuned(&self, key: &str) -> Option<f64> {
        self.tuning.get(key).copied()
    }

    pub fn npc(&self, id: i64) -> Option<&Npc> {
        self.npcs.iter().find(|n| n.id == id)
    }
    pub fn npc_mut(&mut self, id: i64) -> Option<&mut Npc> {
        self.npcs.iter_mut().find(|n| n.id == id)
    }

    /// A message heard (main.js's `handlers[msg.type](msg)`).
    pub fn heard(&mut self, now: f64, msg: Msg) {
        match msg {
            Msg::Place { blocks, digest, plan, changes, .. } => self.on_place(blocks, digest, &plan, &changes),
            Msg::Tuning(values) => {
                for (key, value) in &values {
                    self.tuning.insert(key.clone(), *value);
                }
                // TODO(6c): the rest of main.js's tuning handler (5293-5400), knob by knob as their users come over
                for (key, value) in &values {
                    if let Some(k) = key.strip_prefix("move.") {
                        self.move_c.apply_tuning(k, value / 1000.0);
                    } else {
                        self.knobs.tuning(key, *value);
                        self.gale_knobs.knob(key, *value);
                    }
                }
            }
            Msg::Caps(bodies) => {
                // TODO(6c): Bout.holding (held with a running cut), lungs (Wind.setLungs), showCaps
                for (body, entry) in bodies {
                    self.lungs.insert(body, entry.lungs_pm as f64);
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
            }
            Msg::Death(deaths) => self.deaths = deaths,
            Msg::Pain(rows) => {
                // each body's pain: a flinch puts a rise back down (painFlinch;
                // TODO(6e): it breaks a windup). (The page's flinch knock
                // goes to its clone's guard, not a bot's: none here.)
                self.pain.take(&rows, now);
                for id in self.pain.flinches() {
                    if let Some(n) = self.npc_mut(id) {
                        n.down_hit = now;
                    }
                }
                // TODO(6e): setLungsOf (Wind.setLungs, Cold.shrink)
            }
            Msg::Float(f) => self.density.extend(f),
            Msg::Blood(b) => self.blood = b,
            Msg::Organs(rows) => {
                self.organs = rows.iter().map(|(&b, r)| (b, (if r.every_ms > 0 { Some(now - r.retch_ago_ms as f64) } else { None }, r.every_ms as f64))).collect();
            }
            // TODO(6e): Bout.holdWhole while a cut runs (melee)
            Msg::Wounds(list) => {
                let key = |w: &crate::net::Wound| (w.body, w.seq);
                self.wounds.retain(|(k, _)| list.iter().any(|w| key(w) == *k));
                for w in list {
                    match self.wounds.iter_mut().find(|(k, _)| *k == key(&w)) {
                        Some(e) => e.1 = w,
                        None => self.wounds.push((key(&w), w)),
                    }
                }
            }
            // TODO(6e): Bout.holdWhole while a cut runs (melee)
            Msg::Breaks(b) => self.breaks = b,
            Msg::ItemVoxels { item, voxels } => {
                if voxels.is_empty() {
                    self.cells.remove(&(item as i64));
                    self.item_cells.remove(&(item as i64));
                } else {
                    self.cells.insert(item as i64, voxels.iter().map(|v| v.material).collect());
                    self.item_cells.insert(item as i64, voxels.iter().map(|v| (v.part, v.x, v.y, v.z, v.material)).collect());
                }
                // (its wearer is dressed anew: wearerOf, `ws.dirty`)
                let wearer = self.armour.iter().find(|(_, l)| l.iter().any(|a| a.item == item as i64)).map(|(b, _)| *b);
                if let Some(b) = wearer {
                    self.dirty(b);
                }
            }
            Msg::Holds(mut h) => {
                // TODO(6e): Clone.holdsArrive's gate while a cut runs (melee), handlingHeard's sounds, Rack.swapHeld
                let holds = std::mem::take(&mut h.holds);
                for v in holds.values() {
                    if let Some(w) = v.weapon.as_ref().filter(|w| !w.is_empty()) {
                        self.item_weapon.insert(v.item, w.clone());
                    }
                }
                self.holds = holds;
                self.held_rest = h;
                // (the swaps it answers: the newest whose body now holds its item, and every older one)
                let last = self.swaps.iter().rposition(|&(owner, item, _)| self.holds.iter().any(|(&(b, _), v)| b == owner && v.item == item));
                if let Some(last) = last {
                    let done: Vec<i64> = self.swaps.drain(..=last).map(|s| s.0).collect();
                    for o in done {
                        if let Some(n) = self.npcs.iter_mut().find(|n| n.id == o) {
                            n.take = None;
                        }
                    }
                }
            }
            Msg::Rack(places) => self.rack = places,
            Msg::Floor(f) => {
                // TODO: throwFloor, the stand and shed armour, the sounds
                self.floor_items = f.items;
                // (bowFloor)
                let ids: Vec<i64> = self.flying.keys().copied().collect();
                for id in ids {
                    let a = f.arrows.get(&id);
                    if matches!(a, Some(crate::net::Arrow::Flying { .. })) {
                        self.flying.get_mut(&id).unwrap().confirmed = true;
                    } else if self.flying[&id].confirmed || a.is_some_and(|a| !matches!(a, crate::net::Arrow::Quiver { .. })) {
                        self.flying.remove(&id);
                    }
                }
                self.arrows = f.arrows;
                // (a body whose armour changed is dressed anew)
                let changed: Vec<i64> = self.armour.keys().chain(f.armour.keys()).copied().filter(|id| self.armour.get(id).map(|l| l.as_slice()) != f.armour.get(id).map(|l| l.as_slice())).collect();
                self.armour = f.armour;
                for id in changed {
                    self.dirty(id);
                }
            }
            Msg::Figures(figures) => {
                // TODO: Panel/showStats/shading are the page's drawing
                let ids: Vec<i64> = std::iter::once(GHOST).chain(self.npcs.iter().map(|n| n.id)).collect();
                for id in ids {
                    let f = figures.get(&id);
                    let muscle = f.map_or(1000.0, |f| f.muscle as f64);
                    if let Some(n) = self.npc_mut(id) {
                        super::wind::set_endurance(&mut n.wind, f.map_or(1000.0, |f| f.endurance as f64));
                    }
                    self.weps.set_swing(id, (muscle * 1000.0).sqrt().floor());
                    self.weps.set_muscle(id, muscle);
                }
                self.figures = figures;
            }
            Msg::Worn { item, worn } => self.weps.set_worn(item, worn),
            Msg::Scale(mm) => {
                self.voxel_mm = Some(mm);
                self.place_parts();
            }
            Msg::Anatomy(parts) => {
                self.anatomy = Some(parts);
                self.place_parts();
            }
            Msg::Arms { weapons, attacks, materials, bows, throws, guns } => {
                // TODO(6c): Net.usableArms (the player's held weapon in it): the ghost holds none
                let or_obj = |v: Option<Val>| v.filter(|v| v.truthy()).unwrap_or_else(Val::obj);
                self.arms = Some(Arms { weapons, attacks, materials, bows: or_obj(bows), throws: or_obj(throws), guns: or_obj(guns) });
                self.send("items");
            }
            Msg::Pieces { .. } => {
                // TODO(6c): the pieces themselves (Pieces.sync, the floor's items)
                let connecting = !self.pieces_connected;
                self.pieces_connected = true;
                if connecting {
                    self.send("life");
                }
            }
            Msg::Blocks(changes) => {
                if let Some(b) = self.place.as_mut() {
                    let ch: Vec<usize> = b.apply(&changes).iter().map(|c| c.0).collect();
                    self.place_touched(&ch);
                }
            }
            Msg::Changes { body, changes } => {
                // (applyChanges: no cut runs on the host; the voxels are not kept)
                let body = i64::from(body);
                if !self.sets.contains(&body) {
                    if !(body > CLONE && body <= MAX_FIGHTERS) {
                        return;
                    }
                    self.sets.insert(body);
                }
                self.vox_changes(body, &changes);
                if !changes.is_empty() {
                    if let Some(n) = self.npc_mut(body) {
                        n.hit_at = now; // (a blow ends its wrap; Target.hurt)
                    }
                }
            }
            Msg::Poses(rows) => {
                for b in rows {
                    let body = i64::from(b.body);
                    if body == GHOST {
                        continue;
                    }
                    if self.npc(body).is_none() && !(self.sets.contains(&body) && self.add_npc(now, "poses", body, None)) {
                        continue;
                    }
                    let pose = dm::Pose { pos: b.pos, yaw: b.yaw, lift: b.lift, pitch: b.pitch, roll: b.roll, cdeg: b.cdeg.iter().map(|&c| f64::from(c)).collect() };
                    if let Some(n) = self.npc_mut(body).filter(|n| n.puppet) {
                        dm::push(&mut n.track, f64::from(b.t), pose, now);
                    }
                }
            }
            Msg::Shove(rows) => {
                for (body, v, down) in rows {
                    self.shoved_at.insert(body, now);
                    let Some(n) = self.npcs.iter_mut().find(|n| n.id == body && !n.puppet) else { continue };
                    if down && !super::down::lying(&n.down) {
                        // a shove past its balance: a bad fall's limp, its ragdoll thrown that way
                        let sp = js::hypot(v[0], v[1]);
                        let sp = if sp == 0.0 || sp.is_nan() { 1.0 } else { sp };
                        let (dx, dz) = (v[0] / sp, v[1] / sp);
                        n.down_fell = true;
                        n.down_throw = Some([v[0], 0.0, v[1], dz * 2.5, 0.0, -dx * 2.5]);
                        n.walker.shove = None;
                        continue;
                    }
                    movement::shove(&mut n.walker.shove, v);
                }
            }
            Msg::Grid(g) => self.grid_w.load(&g),
            Msg::GridChange(c) => self.grid_w.change(c),
            Msg::GridClock(s) => self.grid_w.server = Some((s, now)),
            Msg::Snapshot { body, voxels } => {
                let body = i64::from(body);
                self.vox_snapshot(body, &voxels);
                if body > CLONE && body <= MAX_FIGHTERS {
                    self.add_npc(now, "snapshot", body, None);
                }
                self.sets.insert(body);
            }
            Msg::Dm(roster) => {
                let gone: Vec<i64> = self.npcs.iter().filter(|n| !roster.contains_key(&n.id)).map(|n| n.id).collect();
                for id in gone {
                    self.drop_npc(id);
                }
                for (id, name) in &roster {
                    if let Some(n) = self.npc_mut(*id) {
                        n.name = Some(name.clone());
                    }
                }
                self.dm_names = roster;
            }
            Msg::DmBack { pos, body: Some(body) } => {
                if let Some(n) = self.npc_mut(body) {
                    if !n.puppet {
                        n.state.pos = pos;
                        n.walker.vy = 0.0;
                    }
                }
            }
            Msg::DmRespawn(Some((body, pos, yaw))) => self.bot_anew(body, pos, yaw),
            Msg::DmBots(ids) => {
                self.dm_bots = ids.into_iter().collect();
                for n in self.npcs.iter_mut() {
                    let bot = self.dm_bots.contains(&n.id);
                    if bot == !n.puppet {
                        continue;
                    }
                    n.puppet = !bot;
                    if bot {
                        n.senses_prime = true;
                    }
                }
            }
            Msg::Fighter { body, pos, yaw } => {
                let e = clone::Entry { pos: pos.map(|v| v as f64), yaw: yaw as f64, pitch: 0.0, roll: 0.0, posture: clone::STANDING };
                self.add_npc(now, "fighter", body, Some(e));
            }
            Msg::Stance(stances) => {
                for (id, st) in &stances {
                    if !(*id > CLONE && *id <= MAX_FIGHTERS) {
                        continue;
                    }
                    if !self.add_npc(now, "stance", *id, None) {
                        continue;
                    }
                    let e = clone::Entry { pos: st.pos.map(|v| v as f64), yaw: st.yaw as f64, pitch: st.pitch as f64, roll: st.roll as f64, posture: st.posture };
                    let place = self.place.as_ref();
                    let n = self.npcs.iter_mut().find(|n| n.id == *id).unwrap();
                    clone::restore(&mut n.state, Some(&e), place);
                    n.state.known = true;
                    n.pose.yaw = n.state.yaw;
                    n.pose.settle(0, None);
                }
            }
            Msg::Struck(st) if st.kind == "lived" => {
                let c = self.live_sent.pop_front();
                self.blow_answered(c, st.absorbed as f64, now);
            }
            Msg::Clash(c) => self.clash_shown(&c, now),
            Msg::Struck(st) if st.kind == "struck" => self.strike_answered(&st, now),
            Msg::Error(m) if m.starts_with("strike: ") => self.strike_refused(),
            Msg::Error(m) if m.starts_with("live:") => {
                self.live_sent.pop_front();
            }
            _ => {}
        }
    }

    /// placeParts(): the rig, once both the scale and the anatomy have come.
    fn place_parts(&mut self) {
        let (Some(mm), Some(a)) = (self.voxel_mm, self.anatomy.as_ref()) else { return };
        match rig::build(a, Some(mm)) {
            Ok(r) => {
                for n in self.npcs.iter_mut() {
                    n.angles = Some(r.zero());
                }
                self.motion = Some(Box::new(clash_core::motion::Motion::new(r.core.clone())));
                self.arms_of = super::arms::arms_of(&r);
                self.posture_cache = super::posture::Cache::new(&r);
                self.rig = Some(r);
            }
            Err(e) => eprintln!("anatomy: {e}"),
        }
        // TODO(6c): skin, rest, the bones' indices, origins
    }

    /// dmTimeToSend(now): every 33 ms on a fixed beat, up to 6 ms early.
    fn dm_time_to_send(&mut self, now: f64) -> bool {
        if now < self.dm_due - 6.0 {
            return false;
        }
        self.dm_due = if now - self.dm_due > 33.0 { now + 33.0 } else { self.dm_due + 33.0 };
        true
    }

    /// dmFrame(now) on the host: each bot's pose reported, `dm-at`.
    pub fn dm_frame(&mut self, now: f64) {
        // TODO(6d): fp.other (the ghost's: nothing for the host)
        if !self.open || self.rig.is_none() || !self.dm_time_to_send(now) {
            return;
        }
        let mut lines = Vec::new();
        for n in &self.npcs {
            let Some(angles) = n.angles.as_ref() else { continue };
            if n.puppet || !self.sets.contains(&n.id) || !n.state.known {
                continue;
            }
            // Clone.target(n.state, n.angles, n.root, n.id).pose: by its root
            let pose = cut::Pose { pos: n.root.pos, yaw: n.root.yaw, pitch: n.root.pitch, roll: n.root.roll, angles };
            if let Some(w) = cut::pose_words(self.rig.as_ref().unwrap(), &pose) {
                lines.push((n.id, format!("dm-at {} {}", n.id, w)));
            }
        }
        for (_, l) in lines {
            self.send(&l);
        }
    }

    /// puppetSet(n, now): another page's body as its page posed it, a
    /// moment ago.
    pub fn puppet_set(&mut self, i: usize, now: f64) -> bool {
        let interp = self.tuned("dm.interp_ms").unwrap_or(100_000.0) / 1000.0;
        let floor = self.tuned("dm.interp_min_ms").unwrap_or(100_000.0) / 1000.0;
        let Some(r) = self.rig.as_ref() else { return false };
        let n = &mut self.npcs[i];
        let Some(p) = dm::at(&mut n.track, now, interp, Some(floor)) else { return false };
        let a = n.angles.get_or_insert_with(|| r.zero());
        dm::angles(&p, r, a);
        n.root.pos = p.pos;
        n.state.pos = p.pos;
        n.root.yaw = p.yaw;
        n.state.yaw = p.yaw;
        n.pose.yaw = p.yaw;
        n.root.pitch = p.pitch;
        n.root.roll = p.roll;
        n.state.known = true;
        let ms = super::view::mortal_state(n.caps.as_ref().map(|c| c.caps));
        n.f.locked = ms == "dead" || ms == "unconscious";
        n.f.crumpled = n.f.locked;
        true
    }

    /// chooseFoes(now): each bot's foe this frame.
    pub fn choose_foes(&mut self, now: f64) {
        let tk = target::knobs(|k| self.tuned(k));
        let bodies: Vec<target::Body> = self
            .npcs
            .iter()
            .filter(|n| self.sets.contains(&n.id) && n.state.known)
            .map(|n| target::Body { id: n.id, pos: n.state.pos, yaw: n.state.yaw, alive: !self.deaths.contains_key(&n.id) && !n.f.locked, target: if n.puppet { None } else { Some(n.foe) } })
            .collect();
        let place = self.place.as_ref();
        for n in self.npcs.iter_mut() {
            if n.puppet {
                continue;
            }
            let aim = n.aim.get_or_insert_with(target::create);
            if n.hit_at > n.hit_seen {
                n.hit_seen = n.hit_at;
                let (mut by, mut near) = (None, target::FIGHT_M);
                for o in &bodies {
                    if o.id == n.id || !o.alive {
                        continue;
                    }
                    let d = js::hypot(o.pos[0] - n.state.pos[0], o.pos[2] - n.state.pos[2]);
                    if d < near && target::fighting(n.id, n.state.pos, std::slice::from_ref(o), -1) > 0 {
                        near = d;
                        by = Some(o.id);
                    }
                }
                if let Some(by) = by {
                    target::hurt(aim, by, now);
                }
            }
            let eye = [n.state.pos[0], n.state.pos[1] + 1.6, n.state.pos[2]];
            let sees = |o: &target::Body| {
                let c = [o.pos[0], o.pos[1] + 1.2, o.pos[2]];
                let d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
                let len = js::hypot3(d[0], d[1], d[2]);
                let Some(b) = place else { return true };
                if len < 0.01 {
                    return true;
                }
                match b.ray(eye, d.map(|v| v / len), len, 1.0) {
                    None => true,
                    Some(hit) => hit.t >= len - 0.3,
                }
            };
            n.foe = target::choose(aim, n.id, n.state.pos, &bodies, now, &tk, sees);
            n.f.other = n.foe.unwrap_or(GHOST);
        }
    }

    /// addNpc(id, stance): true when it is (or now is) here.
    fn add_npc(&mut self, now: f64, by: &str, id: i64, stance: Option<clone::Entry>) -> bool {
        if self.npc(id).is_some() {
            return true;
        }
        if !(id > CLONE && id <= MAX_FIGHTERS) || id == GHOST {
            return false;
        }
        let minds = {
            let rng = self.rng.as_mut().expect("the world's rng");
            let key = format!("makeNpc<addNpc<{by}<socket.onmessage<Socket.fire<?");
            let mut draw = || rng.next(&key);
            super::minds::State::new(now, &self.knobs.mind, &mut draw)
        };
        let mut n = Npc::new(id, self.place.as_ref(), minds);
        if let Some(r) = &self.rig {
            n.angles = Some(r.zero());
        }
        n.puppet = !self.dm_bots.contains(&id);
        n.name = self.dm_names.get(&id).cloned();
        n.state.body = id;
        let mut stance = stance;
        if let Some((pos, yaw)) = self.bots_due.remove(&id) {
            stance = Some(clone::Entry { pos: pos.map(|v| v * 1000.0), yaw: yaw * 1000.0, pitch: 0.0, roll: 0.0, posture: clone::STANDING });
        }
        if let Some(e) = stance {
            clone::restore(&mut n.state, Some(&e), self.place.as_ref());
            n.state.known = true;
            n.pose.yaw = n.state.yaw;
            n.pose.settle(0, None);
        }
        self.npcs.push(n);
        true
    }

    /// `set.dirty`: body `id` drawn anew from its voxels (what was made of
    /// them, its legs and its ragdoll, made again).
    pub fn dirty(&mut self, id: i64) {
        if let Some(v) = self.vox.get_mut(&id) {
            v.era += 1;
        }
    }

    fn drop_npc(&mut self, id: i64) {
        if id == CLONE {
            return;
        }
        self.npcs.retain(|n| n.id != id);
        self.sets.remove(&id);
    }

    /// botAnew(id, pos, yaw): a bot made anew (cloneReborn: to port).
    fn bot_anew(&mut self, id: i64, pos: [f64; 3], yaw: f64) {
        let Some(n) = self.npc_mut(id) else {
            self.bots_due.insert(id, (pos, yaw));
            return;
        };
        // TODO(6c): cloneReborn({ pos, yaw }) whole
        n.state.pos = pos;
        n.state.yaw = yaw;
        n.state.sent = None;
        n.state.sent_posture = None;
        n.foe = None;
        n.hit_seen = n.hit_at;
        // the new one stands, its feet and fall tracker afresh
        n.limp_at = [0.0; 16];
        n.down_at = 0.0;
        n.rag = None;
        n.down = Default::default();
        n.down_fell = false;
        n.down_hit = f64::NEG_INFINITY;
        n.down_throw = None;
        n.down_lay = false;
        n.fall = Default::default();
        n.walker.vy = 0.0;
        n.walker.air = false;
        n.dash_drop = 0.0;
        // (its swing, early press, order and step back gone; its mind's
        // swing and the swing paid for)
        n.f.swing = None;
        n.f.early = None;
        n.f.order = None;
        n.f.step_back = None;
        n.mind_swing = None;
        n.mind_swing_end = None;
        n.swing_paid = None;
        n.flinch = None;
        n.f.give = None;
        n.f.cut = None;
        n.live_tracker = Default::default();
    }

    fn on_place(&mut self, blocks: i64, digest: i64, plan: &str, changes: &[[i64; 3]]) {
        let b = match place::parse(plan).and_then(place::build) {
            Ok(b) => b,
            Err(e) => {
                eprintln!("place: the plan does not build {e}");
                return;
            }
        };
        if b.count as i64 != blocks || i64::from(b.digest) != digest {
            eprintln!("place: built {} blocks (digest {}), the server {} ({})", b.count, b.digest, blocks, digest);
        }
        if let Some(p) = &self.place {
            if p.digest == b.digest && p.count == b.count {
                self.place.as_mut().unwrap().apply(changes);
                return;
            }
        }
        self.place = Some(b);
        self.place.as_mut().unwrap().apply(changes);
        // (Place.listen: the hazards made anew, each bot's hazard mind afresh)
        self.zones = Some(super::hazard::zones(self.place.as_ref().unwrap()));
        for n in self.npcs.iter_mut() {
            n.minds.hazard = super::minds::hazard_create();
        }
        self.nav_anew();
    }

    /// One JSON line of the bots' state (bots-replay.mjs --dump's).
    pub fn dump(&self, frame: u64) -> String {
        let r6 = |v: f64| if v.is_finite() { clash_core::js::show(format!("{:.11e}", v).parse::<f64>().map(|x| x).unwrap_or(v)) } else { format!("\"{}\"", clash_core::js::show(v)) };
        let mut s = format!("{{\"f\":{frame},\"n\":[");
        let mut first = true;
        for n in self.npcs.iter().filter(|n| !n.puppet) {
            if !first {
                s.push(',');
            }
            first = false;
            s.push_str(&format!(
                "{{\"id\":{},\"pos\":[{},{},{}],\"yaw\":{},\"known\":{},\"foe\":{},\"v\":{},\"speed\":{},\"posture\":{},\"dash\":{},\"drop\":{},\"wind\":{}}}",
                n.id,
                r6(n.state.pos[0]),
                r6(n.state.pos[1]),
                r6(n.state.pos[2]),
                r6(n.state.yaw),
                n.state.known,
                n.foe.map_or("null".to_string(), |f| f.to_string()),
                r6(n.state.v),
                r6(n.state.speed),
                n.state.posture,
                n.state.dash.is_some(),
                r6(n.crouch.1),
                r6(n.wind.wind)
            ));
        }
        s.push_str("]}");
        s
    }
}
