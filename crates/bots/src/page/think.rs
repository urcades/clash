//! npcThink (main.js 11735): a bot's mind run for a frame, as the page
//! runs it under the plain view (`window.duelPlainView`: what the server's
//! own bots can know; game/client/tools/bots-replay.mjs --plain is the
//! reference). Its arguments are gathered here as the page gathers them,
//! the whole mind crosses to the core in one call (ffi::think_vals), and
//! what each layer answers is acted on after, in the page's order.

use clash_core::js;
use clash_core::val::Val;

use super::minds::{self, FeetExtra};
use super::movement::{self, Burden};
use super::view::{self, Ctx, FloorItem, Me, You};
use super::weapons;
use super::wind::{self, SwingCostOf};
use super::world::{World, GHOST};
use crate::rec;

/// The key of npcThink's draws of Math.random (its own and its layers').
pub const RNG_KEY: &str = "npcThink<asFoe<drive<frameOnce<frame<?";

const GRASP_LEFT: i64 = 0;
const GRASP_RIGHT: i64 = 1;
const CONSCIOUS: i64 = 4;
const ALIVE: i64 = 5;
const EYE_BITS: [i64; 2] = [6, 7];
const MAIL: u8 = 7;
const CLOTH: u8 = 8;
const PACK_SPOT: i64 = 3;

fn has(caps: Option<i64>, bit: i64) -> bool {
    caps.is_none_or(|c| (c >> bit) & 1 == 1)
}

/// What the page works out for the bot before its mind runs.
pub struct Front {
    pub told: bool,
    pub first: Val,
    pub steer: Val,
    pub ward: Val,
    pub pace: Val,
    pub seen: Val,
    pub pace_ctx: Val,
}

const SWAP_MS: f64 = 1000.0;
const SWAP_FORGET_MS: f64 = 3000.0;
const KIT_LINE_MS: f64 = 600.0;

impl World {
    pub(crate) fn tv(&self, key: &str, d: f64) -> f64 {
        self.tuning.get(key).copied().filter(|v| v.is_finite()).unwrap_or(d)
    }

    /// The grams of the armour body `id` wears, voxel by voxel in their
    /// order (armourBurden's sum, before its burden share).
    pub(crate) fn armour_sum(&self, id: i64) -> f64 {
        let (plate, mail, cloth) = (self.tv("armour.plate_g", 4600.0) / 1000.0, self.tv("armour.mail_g", 5000.0) / 1000.0, self.tv("armour.cloth_g", 1250.0) / 1000.0);
        let mut sum = 0.0;
        for p in self.armour.get(&id).map_or(&[][..], |v| &v[..]) {
            // (voxel by voxel, in their order, as the page sums them)
            for &m in self.cells.get(&p.item).map_or(&[][..], |v| &v[..]) {
                sum += if m == MAIL { mail } else if m == CLOTH { cloth } else { plate };
            }
        }
        sum
    }

    /// Weapons.armourBurden over what body `id` wears, kept 250 ms
    /// (armourWeight).
    pub(crate) fn armour_weight(&mut self, id: i64, now: f64) -> f64 {
        if let Some(&(at, w)) = self.armour_weights.get(&id) {
            if now - at < 250.0 {
                return w;
            }
        }
        let sum = self.armour_sum(id);
        let w = (sum * self.tv("armour.burden_pm", 250.0)) / 1000.0;
        self.armour_weights.insert(id, (now, w));
        w
    }

    /// gearBurden: what body `id` carries off its hands.
    pub(crate) fn gear_burden(&self, id: i64) -> f64 {
        let Some(arms) = self.arms.as_ref() else { return 0.0 };
        let h = &self.held_rest;
        let mut things: Vec<&crate::net::Held> = vec![];
        things.extend(h.stowed.get(&id));
        things.extend(h.backs.as_ref().and_then(|b| b.get(&id)));
        if let Some(l) = h.hung.as_ref().and_then(|m| m.get(&id)) {
            things.extend(l.iter().map(|(_, x)| x));
        }
        if let Some(l) = h.pouches.as_ref().and_then(|m| m.get(&id)) {
            things.extend(l.iter().map(|(_, x)| x));
        }
        let pack = h.hung.as_ref().and_then(|m| m.get(&id)).and_then(|l| l.iter().find(|(s, _)| *s == PACK_SPOT)).map(|(_, x)| x.item);
        if let Some(p) = pack {
            if let Some(l) = h.packs.get(&p) {
                things.extend(l.iter().map(|(_, x)| x));
            }
        }
        let mut sum = 0.0;
        for t in things {
            let Some(w) = t.weapon.as_deref().filter(|w| !w.is_empty()) else { continue };
            let g = if arms.row(w).is_some() { weapons::item_grams(arms, &self.weps, w, t.item) } else { None };
            sum += g.unwrap_or(match w {
                "roll" => 60.0,
                "quiver" => 450.0,
                "pack" => 900.0,
                _ => 0.0,
            });
        }
        (sum * self.tv("gear.burden_pm", 250.0)) / 1000.0
    }

    /// burdenOf (kept for the frame). TODO(6e): Pain.pace.
    /// woozyOf(id): how deep its blood loss has it (Stage.depth), none while it surges.
    pub fn woozy_of(&self, id: i64, now: f64) -> f64 {
        if self.pain.surging(id, now) {
            return 0.0;
        }
        self.blood.get(&id).map_or(0.0, |b| {
            let pm = b.pm as f64;
            if b.undead || pm >= 600.0 { 0.0 } else { js::min(1.0, js::max(0.0, (600.0 - pm) / 350.0)) }
        })
    }

    /// burdenOf(id): burdenOf0's, a surging body stepping quicker (Pain.pace).
    pub fn burden_of(&mut self, id: i64, now: f64) -> Burden {
        let mut b = self.burden_of0(id, now);
        let k = self.pain.pace(id, now, &super::pain::Knobs::of(&self.tuning));
        if k != 1.0 {
            b.step *= k;
        }
        b
    }

    fn burden_of0(&mut self, id: i64, now: f64) -> Burden {
        if let Some(b) = self.burden_memo.get(&id) {
            return *b;
        }
        let held = self.arms.as_ref().and_then(|a| weapons::carried(a, &self.weps, &self.holds, id));
        let worn = self.armour_weight(id, now) + self.gear_burden(id);
        let body = self.figures.get(&id).map(|f| movement::Body { weight: Some(f.weight as f64), speed: Some(f.speed as f64), muscle: Some(f.muscle as f64) });
        let b = movement::burden(held.map(|h| h + worn), self.arms.as_ref().and_then(|a| weapons::weight(a, "broadsword")), body.as_ref());
        self.burden_memo.insert(id, b);
        b
    }
}

/// Creature.mind for a human (TODO: the kinds frame's other kinds).
fn kind_mind() -> Val {
    rec! { "kind" => 0.0, "fears" => true, "bandages" => true, "dresses" => true, "breathes" => true, "fire" => "save", "water" => "save" }
}

fn num_list(xs: &[f64]) -> Val {
    Val::Arr(xs.iter().map(|&x| Val::Num(x)).collect())
}

impl World {
    /// The anatomy's part names (anatomyParts' ids).
    fn part_names(&self) -> Vec<String> {
        self.anatomy.as_ref().map_or(vec![], |a| a.items().iter().map(|p| p.get("id").str().unwrap_or("").to_string()).collect())
    }

    fn breaks_of(&self, body: i64) -> Val {
        Val::Arr(
            self.breaks
                .iter()
                .filter(|b| b.body == body)
                .map(|b| rec! { "body" => b.body as f64, "part" => b.part as f64, "segment" => b.segment as f64, "level" => b.level as f64, "y" => b.y as f64 })
                .collect(),
        )
    }

    /// cloneBody under the plain view (no wounds, no pain).
    fn clone_body(&self, id: i64) -> Val {
        let n = self.npc(id);
        let caps = n.and_then(|n| n.caps.as_ref());
        rec! {
            "caps" => caps.map_or(Val::Null, |c| (c.caps as f64).into()),
            "parts" => caps.map_or(Val::Null, |c| (c.parts as f64).into()),
            "names" => Val::Arr(self.part_names().into_iter().map(Val::from).collect()),
            "breaks" => self.breaks_of(id),
            "wounds" => Val::Arr(vec![]),
            "lungsPm" => self.lungs.get(&id).copied().unwrap_or(1000.0),
            "bloodPm" => self.blood.get(&id).map_or(Val::Undef, |b| (b.pm as f64).into()),
        }
    }

    /// plainLook(playerLook()): what the plain view tells of the foe.
    fn plain_look(&self, body: i64, caps: Option<i64>) -> Val {
        let names = self.part_names();
        let leg_broken = |side: &str| {
            self.breaks.iter().any(|b| {
                b.body == body && b.level >= 2 && names.get(b.part as usize).is_some_and(|n| *n == format!("{side}-leg") || *n == format!("{side}-foot"))
            })
        };
        let limp: Val = if !has(caps, 2) || leg_broken("left") {
            "left".into()
        } else if !has(caps, 3) || leg_broken("right") {
            "right".into()
        } else {
            Val::Null
        };
        let eye: Val = if !has(caps, 6) {
            "left".into()
        } else if !has(caps, 7) {
            "right".into()
        } else {
            Val::Null
        };
        rec! { "guard" => Val::Null, "opened" => false, "recovering" => false, "wounds" => Val::Arr(vec![]), "limp" => limp, "eyeGone" => eye, "breath" => "easy" }
    }

    /// cloneGear (Ward's gear).
    fn clone_gear(&self, id: i64, seen: &Val, now: f64, guard_up: bool, guard_t0: f64) -> Val {
        let Some(arms) = self.arms.as_ref() else { return Val::Null };
        let hs = super::guard::hands(Some(arms), &self.holds, id);
        let entries: Vec<weapons::Item> = weapons::items(&self.holds, id, Some(arms)).into_iter().filter(|e| hs.contains(&e.left)).collect();
        let rows: Vec<&Val> = entries.iter().filter_map(|e| arms.row(&e.weapon)).collect();
        let pw = self.knobs.parry_window_ms;
        let window = rows.iter().fold(0.0, |m: f64, r| js::max(m, if r.get("parry_ms").num() > 0.0 { r.get("parry_ms").num() } else { pw }));
        let window = if window != 0.0 { window } else { pw };
        let hand_left = seen.get("self").truthy() && seen.get("self").get("hand").is("left");
        let light = weapons::swing_for(arms, &self.weps, &self.holds, id, "light", Some(hand_left), None).or_else(|| weapons::swing_for(arms, &self.weps, &self.holds, id, "light", None, None));
        let worn = self.wears(id);
        let n = self.npc(id).unwrap();
        let rise = {
            let base = super::guard::raise_ms(self.knobs.raise_ms, super::guard::grams(Some(arms), &self.holds, id), self.knobs.raise_g);
            wind::raise(base, wind::strength(&n.wind, now, &self.knobs.wind), &self.knobs.wind)
        };
        rec! {
            "guards" => !hs.is_empty(),
            "shield" => rows.iter().any(|r| view::style_name(view::style_of(r, None)) == "shield"),
            "lowers" => super::guard::swing_lowers(Some(arms), &self.holds, id, Some(hand_left), worn),
            "riseMs" => rise, "windowMs" => window, "restMs" => self.knobs.parry_rest_ms, "up" => guard_up,
            "downAt" => if guard_up { f64::NEG_INFINITY } else { guard_t0 },
            "own" => light.as_ref().filter(|l| l.def.truthy()).map_or(Val::Null, |l| rec! { "windup" => num0(l.def.get("windup_ms")), "active" => num0(l.def.get("active_ms")) }),
        }
    }

    /// wears(id): what it holds is the gloves.
    pub fn wears(&self, id: i64) -> bool {
        let Some(arms) = self.arms.as_ref() else { return false };
        weapons::held(&self.holds, id).and_then(|h| arms.row(&h.weapon)).is_some_and(|r| view::style_name(view::style_of(r, None)) == "fists")
    }

    /// cloneOrderSwing(a): what its order's swing costs are worked from.
    fn order_swing(&self, id: i64, kind: &str, hand: Val, grasp: (bool, bool), crouch: bool) -> Option<(String, &'static str, Option<f64>)> {
        let arms = self.arms.as_ref()?;
        let hand_for = if self.wears(id) {
            None
        } else {
            let w = view::clone_weapon(&self.holds, id, Some(arms));
            w.map(|(_, left)| if hand.is("left") { true } else if hand.is("right") { false } else { left })
        };
        let held = self.pressed(id, kind, hand_for, grasp)?;
        let style = view::style_of(&held.row, Some(held.grip as f64));
        let mv = clash_core::attack::Move { fwd: 0.0, side: 0.0, ground: Some(true), crouch, down: false, boost: None };
        let variant = clash_core::attack::variant(&mv, style, kind == "heavy");
        let wpm = held.def.get("wind_pm");
        Some((view::style_name(style).to_string(), variant, if held.def.truthy() && !wpm.is_undef() { Some(wpm.num()) } else { None }))
    }

    /// Weapons.pressed's swing.
    fn pressed(&self, id: i64, kind: &str, hand: Option<bool>, grasp: (bool, bool)) -> Option<weapons::Swing> {
        let arms = self.arms.as_ref()?;
        if self.wears(id) {
            return weapons::swing_for(arms, &self.weps, &self.holds, id, kind, None, None);
        }
        let mut s = match hand {
            Some(left) => weapons::swing_for(arms, &self.weps, &self.holds, id, kind, Some(left), Some(grasp)),
            None => weapons::swing_for(arms, &self.weps, &self.holds, id, kind, None, None),
        }?;
        if weapons::pair(&self.holds, id) {
            s.paired = true;
        }
        Some(s)
    }

    /// Pace.atRack(you): the foe within RACK_NEAR of either rack's wall and along its places.
    fn at_rack(&self, you: &Val) -> bool {
        const RACK_NEAR: f64 = 2.5;
        const RACK_SIDE: f64 = 0.6;
        let p = you.get("pos");
        if !you.truthy() || !p.truthy() {
            return false;
        }
        let (x, z) = (p.at(0).num(), p.at(2).num());
        let anchors = self.place.as_ref().map(|b| b.anchors.as_slice());
        if crate::page::rack::shop_mode(anchors) {
            return false; // (its weapons hang about the place, on no rack's wall)
        }
        let xs: Vec<f64> = crate::page::rack::places(anchors).iter().filter(|q| !crate::page::rack::is_fire(q.place)).map(|q| q.pos[0]).collect();
        let lo = xs.iter().fold(f64::INFINITY, |m, &x| js::min(m, x));
        let hi = xs.iter().fold(f64::NEG_INFINITY, |m, &x| js::max(m, x));
        z.abs() > -crate::page::rack::wall_z(anchors) - RACK_NEAR && x >= lo - RACK_SIDE && x <= hi + RACK_SIDE
    }

    /// Feet's stands(view): each rack place's Rack.stand(place, RACK_KEEP).
    pub fn rack_stands(&self, rack: &Val) -> Val {
        const RACK_KEEP: f64 = 1.5;
        let anchors = self.place.as_ref().map(|b| b.anchors.as_slice());
        let places = crate::page::rack::places(anchors);
        let wall = crate::page::rack::wall_z(anchors);
        let Val::Arr(list) = rack else { return Val::Arr(vec![]) };
        Val::Arr(list.iter().map(|r| crate::page::rack::stand(&places, wall, r.get("place").num() as i64, RACK_KEEP).map_or(Val::Null, |p| num_list(&p))).collect())
    }

    /// Feet.roomOf(): [LIMIT − 0.5, −3, 3, Rack.WALL_Z, zMore].
    pub fn room_of(&self) -> Val {
        let b = self.place.as_ref();
        let limit = b.map_or(12.0, |b| b.half) - 0.6;
        let wall = b.and_then(|b| b.anchor("rack")).map_or(-3.4, |a| a.0[2]);
        // (rackSpan: no rack to keep off where the weapons hang about the place)
        let (x0, x1) = if crate::page::rack::shop_mode(b.map(|b| b.anchors.as_slice())) { (1e9, -1e9) } else { (-3.0, 3.0) };
        num_list(&[limit - 0.5, x0, x1, wall, b.map_or(0.0, |b| b.z_more)])
    }

    /// The front of npcThink for the bot at `i` (its view, what it
    /// perceives, the arguments of Feet/Mind, steer, Ward and Pace).
    pub fn think_front(&mut self, i: usize, now: f64) -> Front {
        let id = self.npcs[i].id;
        let caps = self.npcs[i].caps.as_ref().map(|c| c.caps);
        let grasp = (caps.is_none_or(|c| (c >> GRASP_LEFT) & 1 == 1), caps.is_none_or(|c| (c >> GRASP_RIGHT) & 1 == 1));
        let mstate = view::mortal_state(caps);
        let locked = mstate == "dead" || mstate == "unconscious";
        {
            let n = &mut self.npcs[i];
            n.f.locked = locked;
            n.f.grasp = grasp;
            n.f.crumpled = locked || super::down::limp(&n.down);
        }
        // mindView
        let n = &self.npcs[i];
        let foe = n.foe.and_then(|f| self.npc(f));
        let me = Me {
            pos: n.state.pos,
            yaw: n.state.yaw,
            posture: n.state.posture as f64,
            caps,
            radius: movement::BODY_RADIUS,
            wind: n.wind.wind,
            capacity: n.wind.capacity,
            body: self.clone_body(id),
            kind: kind_mind(),
        };
        let you = match foe {
            Some(m) => {
                let standing = m.pose.posture.as_ref().is_none_or(|p| p.to == super::clone::STANDING);
                let fcaps = m.caps.as_ref().map(|c| c.caps);
                let posture = if standing { super::clone::STANDING as f64 } else { m.pose.posture.as_ref().unwrap().to as f64 };
                // (crippling: a foe down is aimed at where its body lies,
                // not at a standing chest over it; close, by its posture,
                // where the page has its placed body)
                let low = (!standing).then(|| m.state.pos[1] + down_middle(posture));
                You {
                    pos: m.state.pos,
                    posture,
                    caps: fcaps,
                    id: m.id,
                    yaw: m.pose.yaw,
                    swinging: m.f.swing.is_some(),
                    swing: m.f.swing.as_ref().map_or(Val::Null, |s| super::swing::seen(&s.s, now)),
                    radius: movement::BODY_RADIUS,
                    chest: low,
                    top: low,
                    centre: low.map(|y| [m.state.pos[0], y, m.state.pos[2]]),
                    head: None,
                    parts: Val::Null,
                    joints: Val::Null,
                    look: self.plain_look(m.id, fcaps),
                }
            }
            // TODO: the ghost as the foe (no foe yet)
            None => You {
                pos: [0.0; 3],
                posture: 0.0,
                caps: None,
                id: GHOST,
                yaw: 0.0,
                swinging: false,
                swing: Val::Null,
                radius: movement::BODY_RADIUS,
                chest: None,
                top: None,
                centre: None,
                head: None,
                parts: Val::Null,
                joints: Val::Null,
                look: self.plain_look(GHOST, None),
            },
        };
        let items: Vec<FloorItem> = vec![]; // TODO: floorItems() not moving
        let fighter = {
            let f = &self.npcs[i].f;
            view::Fighter { id, grasp, swing: f.swing.as_ref().map(|s| (clash_core::attack::active_end(&s.s), s.s.recover)), order: f.order.is_some() }
        };
        let truth = {
            let rig_handle = self.motion.as_deref_mut().map_or(0.0, |m| clash_core::ffi::handle(m));
            let places = crate::page::rack::places(self.place.as_ref().map(|b| b.anchors.as_slice()));
            let rack = view::rack_view(self.arms.as_ref(), &self.weps, &self.holds, &self.rack, &places);
            let mut c = Ctx { arms: self.arms.as_ref(), weps: &self.weps, holds: &self.holds, motion: self.motion.as_deref_mut(), reach: &mut self.reach, rig_handle, rack };
            view::view(&mut c, &fighter, true, &me, &you, &items)
        };
        let mk = self.knobs.mind.clone();
        // a new body's minds primed
        if self.npcs[i].senses_prime {
            let n = &mut self.npcs[i];
            clash_core::senses::prime(&mut n.minds.senses, truth.get("other"), now);
            n.minds.prime();
            n.pushy = 0.0;
            n.press = false;
            n.senses_prime = false;
            // TODO: throwWinds, dressWounds, donRefused
        }
        let eyes = rec! { "left" => self.blind(id, caps, 0), "right" => self.blind(id, caps, 1) };
        let seen = {
            let rng = self.rng.as_mut().expect("the world's rng");
            let mut draw = || rng.next(RNG_KEY);
            let b = self.place.as_ref();
            let lim = b.map_or(12.0, |b| b.half) - 0.6;
            let zm = b.map_or(0.0, |b| b.z_more);
            minds::perceive(&mut self.npcs[i].minds.senses, &truth, &eyes, &mk, now, &mut draw, 1.0, lim, lim + zm)
        };
        let n = &self.npcs[i];
        let pace_on = pace_on(&mk);
        let mut feet_knobs = if pace_on { let mut k = mk.spread(); k.set("cloneRest", 0.0.into()); k } else { mk.clone() };
        if n.pushy > 0.0 || n.press {
            feet_knobs.set("pushy", n.pushy.into());
            feet_knobs.set("press", n.press.into());
        }
        let burden = self.burden_of(id, now);
        let n = &self.npcs[i];
        let pace_ctx = rec! {
            "gasping" => wind::gasping(&n.wind, now), "ready" => now >= n.minds.mind.next_at, "crouchDrop" => self.knobs.crouch.drop, "crouchMs" => self.knobs.crouch.ms,
            "chargeMs" => mk.get("chargeMs").clone(),
        };
        let told = minds::feet_told(&feet_knobs);
        let blade_on = minds::blade_on(&feet_knobs);
        let bv = if told && blade_on && seen.truthy() && seen.get("self").truthy() && seen.get("other").truthy() { self.blade_view(&seen) } else { Val::Null };
        let n = &self.npcs[i];
        let first = if told {
            let env = rec! { "muscle" => self.weps.muscle_pm(2), "crouch" => true };
            let stands = self.rack_stands(seen.get("rack"));
            minds::feet_args(&n.minds.feet, &n.minds.mind, &seen, &feet_knobs, now, true, FeetExtra { blade_view: bv, env, room: self.room_of(), stands })
        } else {
            minds::mind_args(&n.minds.mind, &seen, &feet_knobs, now)
        };
        let mm = { let m = &n.minds.mind; rec! { "nextAt" => m.next_at, "order" => Val::Null, "tookAt" => m.took_at.clone(), "resting" => m.resting } };
        let steer = minds::steer_args(&seen, &mm, now);
        let gear = self.clone_gear(id, &seen, now, n.guard.up, n.guard.t0);
        let hurt = if seen.truthy() && seen.get("self").truthy() && ward_on(&mk) { self.hurt_of(seen.get("self").get("body")) } else { num_list_v(&[Val::Null, 0.0.into(), 0.0.into(), 0.0.into()]) };
        let ward = minds::ward_args(&n.minds.ward, &seen, &Val::Null, &n.minds.senses.belief, &gear, &mk, now, hurt);
        let pre = if !pace_on || !seen.truthy() || !seen.get("self").truthy() || !seen.get("other").truthy() { Val::Null } else { self.pace_pre(i, &seen, &burden, &mk, &self.knobs.wind) };
        let n = &self.npcs[i];
        let pace = minds::pace_args(&n.minds.pace, &seen, &n.minds.senses.belief, &pace_ctx, &mk, now, pre);
        Front { told, first, steer, ward, pace, seen, pace_ctx }
    }

    /// Sight.blind (TODO: eyes shut by sand, the eyes frame).
    fn blind(&self, _id: i64, caps: Option<i64>, eye: usize) -> f64 {
        if !has(caps, EYE_BITS[eye]) || !has(caps, CONSCIOUS) || !has(caps, ALIVE) {
            1.0
        } else {
            0.0
        }
    }

    /// Ward.hurtOf(body): [level, side, hurt, blindSide].
    fn hurt_of(&self, body: &Val) -> Val {
        if !body.truthy() {
            return num_list_v(&[Val::Null, 0.0.into(), 0.0.into(), 0.0.into()]);
        }
        let (hurt, side) = clash_core::feet::hurt(body);
        let c = body.get("caps");
        let caps = if c.finite() && c.num().fract() == 0.0 { Some(c.num() as i64) } else { None };
        let lost = |bit: i64| caps.is_some_and(|c| c & (1 << bit) == 0);
        let names: Vec<&str> = body.get("names").items().iter().map(|v| v.str().unwrap_or("")).collect();
        let legs: Vec<f64> = ["left-leg", "left-foot", "right-leg", "right-foot"].iter().filter_map(|n| names.iter().position(|x| x == n)).map(|i| i as f64).collect();
        let leg_hurt = lost(2) || lost(3) || body.get("breaks").items().iter().any(|b| legs.contains(&b.get("part").num()) && (b.get("level").num() as i64) >= 1);
        let level: Val = if leg_hurt { (-1.0).into() } else if lost(6) || lost(7) { 1.0.into() } else { Val::Null };
        let side = match side {
            Some("left") => 1.0,
            Some("right") => -1.0,
            _ => 0.0,
        };
        let blind_side = if lost(6) && !lost(7) { 1.0 } else if lost(7) && !lost(6) { -1.0 } else { 0.0 };
        num_list_v(&[level, side.into(), hurt.into(), blind_side.into()])
    }

    /// Blade.viewOf(view), its blades as the core takes them (wielded).
    fn blade_view(&mut self, v: &Val) -> Val {
        let me = v.get("self");
        let you = v.get("other");
        let look = you.get("look");
        let blade = self.wielded(me.get("blade"));
        let look_v = super::minds::and(look, |l| {
            let mut o = Val::obj();
            for k in ["guard", "opened", "recovering", "wounds", "limp", "eyeGone", "healing", "staggered", "blinded", "suit", "wear"] {
                o.set(k, l.get(k).clone());
            }
            o
        });
        let mut other = Val::obj();
        for k in ["pos", "radius", "yaw", "top", "chest", "down", "joints", "hands", "centre", "head", "parts"] {
            other.set(k, you.get(k).clone());
        }
        other.set("look", look_v);
        rec! {
            "self" => rec! { "pos" => me.get("pos").clone(), "radius" => me.get("radius").clone(), "reach" => me.get("reach").clone(), "wind" => me.get("wind").clone(), "blade" => blade },
            "other" => other,
        }
    }

    /// Blade's `wielded(b)`: { key, rig, style, grip, hand, head }.
    fn wielded(&mut self, b: &Val) -> Val {
        if !b.truthy() || !b.get("row").truthy() || !b.get("rig").truthy() {
            return Val::Null;
        }
        let row = b.get("row");
        let key = self.reach.key_of(row);
        let zs = weapons::zones(row);
        let head = zs.last().map_or(Val::from("edged"), |z| z.get("contact").clone());
        rec! { "key" => key as f64, "rig" => b.get("rig").clone(), "style" => b.get("style").clone(), "grip" => b.get("grip").clone(), "hand" => b.get("hand").clone(), "head" => head }
    }

    /// Pace.preOf(view, {}, ctx, k).
    fn pace_pre(&self, i: usize, view: &Val, bd: &Burden, k: &Val, wk: &wind::Knobs) -> Val {
        let n = &self.npcs[i];
        let me = view.get("self");
        let you = view.get("other");
        let dash_by = if bd.dash > 0.0 { bd.dash } else { 1.0 };
        let radii = num0(me.get("radius")) + num0(you.get("radius"));
        let reach = num_or(me.get("reach"), 1.0);
        let strike_at = clash_core::feet::strike(reach, radii);
        let s = if minds::blade_on(k) { clash_core::blade::seen(&self.blade_view_ro(view)) } else { Val::Null };
        let light = self.order_swing(n.id, "light", Val::Undef, (true, true), false);
        let light_cost = match &light {
            Some((style, variant, wpm)) => wind::swing_cost(&SwingCostOf { kind: "light", charge: 0.0, wind_pm: *wpm, style, variant }, wk),
            None => wind::swing_cost(&SwingCostOf { kind: "light", charge: 0.0, wind_pm: None, style: "", variant: "" }, wk),
        };
        let your_reach = num_or(you.get("reach"), 1.3);
        let hold = clash_core::feet::hold(if your_reach != 0.0 { your_reach } else { reach }, strike_at, k);
        list_v(vec![
            true.into(),
            wk.fresh.into(),
            wind::cost(wind::Cost::Dash(bd.dash_cost), wk).into(),
            light_cost.into(),
            0.0.into(),
            super::minds::and(&s, |s| rec! { "opened" => s.get("opened").clone(), "busy" => s.get("busy").clone(), "turned" => s.get("turned").clone() }),
            strike_at.into(),
            hold.into(),
            self.at_rack(you).into(),
            self.move_c.dash_speed(Some(1.0)).into(),
            dash_by.into(),
            self.room_of(),
        ])
    }

    /// blade_view without keeping a new row key (the row was kept by Feet's).
    fn blade_view_ro(&self, v: &Val) -> Val {
        // (the same record: its row's key is known by now)
        let me = v.get("self");
        let b = me.get("blade");
        let mut out = Val::obj();
        let mut s = Val::obj();
        for k in ["pos", "radius", "reach", "wind"] {
            s.set(k, me.get(k).clone());
        }
        let w = if !b.truthy() || !b.get("row").truthy() || !b.get("rig").truthy() {
            Val::Null
        } else {
            let row = b.get("row");
            let key = self.reach.known_key(row).map_or(Val::Null, |k| (k as f64).into());
            let zs = weapons::zones(row);
            let head = zs.last().map_or(Val::from("edged"), |z| z.get("contact").clone());
            rec! { "key" => key, "rig" => b.get("rig").clone(), "style" => b.get("style").clone(), "grip" => b.get("grip").clone(), "hand" => b.get("hand").clone(), "head" => head }
        };
        s.set("blade", w);
        out.set("self", s);
        let you = v.get("other");
        let mut other = Val::obj();
        for k in ["pos", "radius", "yaw", "top", "chest", "down", "joints", "hands", "centre", "head", "parts"] {
            other.set(k, you.get(k).clone());
        }
        other.set(
            "look",
            super::minds::and(you.get("look"), |l| {
                let mut o = Val::obj();
                for k in ["guard", "opened", "recovering", "wounds", "limp", "eyeGone", "healing", "staggered", "blinded", "suit", "wear"] {
                    o.set(k, l.get(k).clone());
                }
                o
            }),
        );
        out.set("other", other);
        out
    }
}

fn num0(v: &Val) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { 0.0 }
}
/// The page's `num(v, d)`: v as a number when finite, else d.
fn num_or(v: &Val, d: f64) -> f64 {
    let x = v.num();
    if x.is_finite() { x } else { d }
}
fn list_v(v: Vec<Val>) -> Val {
    Val::Arr(v)
}
fn num_list_v(v: &[Val]) -> Val {
    Val::Arr(v.to_vec())
}
fn pace_on(k: &Val) -> bool {
    k.truthy() && k.get("pace").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}
fn ward_on(k: &Val) -> bool {
    k.truthy() && k.get("guard").num() > 0.0 && k.get("mind").num() > 0.0 && k.get("skill").num().is_finite() && k.get("bold").num().is_finite()
}

/// (Crippling) main.js's SWAY_RAD, DESPERATE and DESPERATE_RAD: a wounded
/// arm's wander (rad), and a desperate shot's cone (× and + rad).
/// how long a bot lies hopeless before it may give in, and how likely
const HOPELESS_MS: f64 = 6000.0;
const GIVE_IN_CHANCE: f64 = 0.5;
const SWAY_RAD: f64 = 0.012;
const DESPERATE: f64 = 3.0;
const DESPERATE_RAD: f64 = 0.06;

fn wound_val(w: &crate::net::Wound) -> Val {
    let v3 = |a: [i64; 3]| Val::Arr(a.iter().map(|&x| Val::Num(x as f64)).collect());
    let mut o = rec! {
        "body" => w.body as f64, "seq" => w.seq as f64, "part" => w.part as f64, "cell" => v3(w.cell), "out" => v3(w.out),
        "size" => w.size as f64, "cls" => w.cls as f64, "severed" => w.severed, "atMs" => w.at_ms as f64,
    };
    if let Some((drain, artery, inner, core)) = w.blood {
        o.set("drain", (drain as f64).into());
        o.set("artery", artery.into());
        o.set("inner", inner.into());
        o.set("core", core.into());
    }
    if let Some(r) = w.rolls {
        o.set("rolls", (r as f64).into());
    }
    if let Some(s) = w.spilled {
        o.set("spilled", s.into());
    }
    if let Some(p) = w.plugged {
        o.set("plugged", p.into());
    }
    o
}

/// Lodged's arm of a part (0 left, 1 right; None off the arms), its hand.
fn arm_of(p: i64) -> Option<usize> {
    match p {
        4 | 5 => Some(0),
        8 | 9 => Some(1),
        _ => None,
    }
}
fn hand_of(p: i64) -> Option<usize> {
    match p {
        6 | 7 => Some(0),
        10 | 11 => Some(1),
        _ => None,
    }
}

/// What the page works out for the layers after Pace.
pub struct Back {
    pub retches: bool,
    /// Gear.args's args (null: off), and its kit's weapons
    pub gear: Val,
    pub kit: Option<super::gear::Kit>,
    pub mend: Val,
    pub archer: Val,
    pub gunner: Val,
    pub thrower: [Val; 2],
    pub brink: Val,
    pub asks: bool,
    pub on_feet: bool,
}

impl World {
    fn retching(&self, id: i64, now: f64) -> bool {
        let Some(&(since, every)) = self.organs.get(&id) else { return false };
        let Some(since) = since else { return false };
        if !(every > 0.0) || now < since {
            return false;
        }
        let ms = self.tuning.get("retch.ms").copied().filter(|v| v.is_finite()).map_or(1500.0, |v| v / 1000.0);
        (now - since) % every < ms
    }

    /// (Crippling, felt wounds; main.js woundedLimbs) The legs (0 left, 1
    /// right) and the arms (hand and fingers too) of `body` a wound or a
    /// lodged arrow is in.
    pub fn wounded_limbs(&self, body: i64) -> (std::collections::BTreeSet<i64>, std::collections::BTreeSet<i64>) {
        let (mut legs, mut arms) = (std::collections::BTreeSet::new(), std::collections::BTreeSet::new());
        let parts = self.wounds.iter().filter(|(_, w)| w.body == body).map(|(_, w)| w.part).chain(self.lodged_in(body).into_iter().map(|(_, p)| p));
        for p in parts {
            match p {
                12 => { legs.insert(0); }
                14 => { legs.insert(1); }
                4..=7 => { arms.insert(0); }
                8..=11 => { arms.insert(1); }
                _ => {}
            }
        }
        (legs, arms)
    }

    /// Lodged.inBody: the arrows lodged in `body`, as (arrow, part).
    fn lodged_in(&self, body: i64) -> Vec<(i64, i64)> {
        self.arrows
            .iter()
            .filter_map(|(&id, a)| match a {
                crate::net::Arrow::Lodged { body: b, part, .. } if *b == body => Some((id, *part)),
                _ => None,
            })
            .collect()
    }

    fn shield_held(&self, id: i64) -> bool {
        let Some(arms) = self.arms.as_ref() else { return false };
        weapons::items(&self.holds, id, Some(arms)).iter().any(|e| arms.row(&e.weapon).is_some_and(|r| view::style_name(view::style_of(r, None)) == "shield"))
    }

    fn sees(&self, i: usize, memory: bool) -> bool {
        let b = &self.npcs[i].minds.senses.belief;
        !b.truthy() || b.get("kind").is("sees") || (memory && b.get("kind").is("memory"))
    }

    pub(crate) fn you_seen_speed(&self, i: usize) -> f64 {
        let v = self.npcs[i].minds.senses.vel;
        js::max(self.move_c.sv_maxspeed * self.move_c.WALK, js::hypot(v[0], v[1]))
    }

    fn bow_knobs(&self) -> super::gun::BowKnobs {
        super::gun::bow_knobs(&self.tuning)
    }

    /// archerCtx(view, { guard: false }, now).
    fn archer_ctx(&mut self, i: usize, view: &Val, now: f64) -> Val {
        let Some(arms) = self.arms.as_ref() else { return Val::Null };
        let n = &self.npcs[i];
        let id = n.id;
        let h = &self.held_rest;
        let bow = super::gun::bow_held(&self.holds, Some(arms), id);
        let carried = super::gun::bow_carried(&self.holds, &h.stowed, Some(arms), id, h.backs.as_ref());
        let st = h.stowed.get(&id);
        let worn_q = h.hung.as_ref().and_then(|m| m.get(&id)).and_then(|l| l.iter().find(|(s, _)| *s == 2)).map(|(_, x)| x.item);
        let cq = worn_q.or_else(|| carried.and_then(|b| h.withs.get(&b).copied()));
        let quiver: Vec<Val> = cq.map_or(vec![], |q| super::gun::quiver(&self.arrows, q).into_iter().map(|(a, _)| a).filter(|a| !self.flying.contains_key(a)).map(|a| Val::Num(a as f64)).collect());
        let back = h.backs.as_ref().and_then(|b| b.get(&id));
        let k = self.bow_knobs();
        let struck = n.hit_at > n.archer_seen_at;
        let lodged = self.lodged_in(id);
        let g = [n.f.grasp.0, n.f.grasp.1];
        let pullable = lodged.iter().any(|&(_, p)| match hand_of(p).or(arm_of(p)) {
            None => g[0] || g[1],
            Some(side) => g[1 - side],
        });
        let hindered = lodged.iter().any(|&(_, p)| arm_of(p).is_some());
        let muscle = self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64);
        let pull_ms = self.tuning.get("lodged.pull_ms").copied().filter(|v| v.is_finite()).unwrap_or(1_500_000.0) / 1000.0;
        let foe = n.foe.unwrap_or(GHOST);
        let you_bow = super::gun::bow_held(&self.holds, Some(arms), foe).is_some() || (super::gun::held(&self.holds, Some(arms), id).is_none() && super::gun::held(&self.holds, Some(arms), foe).is_some());
        let you_reach = view.get("other").get("reach");
        let thrower_on = self.tuning.get("clone.throw").copied().filter(|v| v.is_finite()).unwrap_or(1000.0) > 0.0;
        let shape = |w: &str| arms.throws.get(w).str().map(|s| s.to_string());
        let throw_bow = bow.is_some() && thrower_on && shape(&bow.as_ref().unwrap().1).is_some() && st.is_some_and(|s| s.weapon.as_deref().and_then(shape).is_some_and(|x| x == "point" || x == "tumble"));
        let ctx = rec! {
            "gale" => self.clone_gale(n.state.pos),
            "guard" => false,
            "bow" => bow.as_ref().map_or(Val::Null, |(item, w, row)| rec! { "item" => *item as f64, "weapon" => w.as_str(), "row" => row.clone() }),
            "onBack" => back.is_some_and(|b| b.weapon.as_deref().is_some_and(|w| arms.bows.get(w).truthy())),
            "stowed" => st.and_then(|s| s.weapon.as_deref()).map_or(Val::Null, Val::from),
            "changeOver" => super::gun::change_over(&self.holds, &h.stowed, h.backs.as_ref(), Some(arms), id, false).map_or(Val::Null, |s| Val::from(s.as_str())),
            "quiver" => Val::Arr(quiver.clone()),
            "lying" => Val::Arr(vec![]), // TODO: lyingArrows (only read when it fetches: a bow and no arrows)
            "pullable" => pullable, "hindered" => hindered, "muscle" => muscle, "bowK" => k.to_val(),
            "dragC" => super::gun::bow_drag_per_m(&k, super::gun::mass_kg(Some(arms))),
            "pullMs" => pull_ms, "wind" => n.wind.wind, "vel" => num_list(&n.vel), "youBow" => you_bow, "shield" => self.shield_held(id),
            "youSpeed" => self.you_seen_speed(i),
            "youReach" => if you_reach.finite() { you_reach.clone() } else { 1.0.into() },
            "sees" => self.sees(i, true),
            "swinging" => n.f.swing.is_some() || n.take.is_some(), "wrapping" => n.wrapping, "locked" => n.f.locked, "struck" => struck,
            "throwBow" => throw_bow,
        };
        self.npcs[i].archer_seen_at = now;
        ctx
    }

    /// gunnerCtx(view, { guard: false }, now).
    fn gunner_ctx(&self, i: usize, view: &Val) -> Val {
        let Some(arms) = self.arms.as_ref() else { return Val::Null };
        if self.arrows.is_empty() {
            return Val::Null;
        }
        let n = &self.npcs[i];
        let id = n.id;
        let (Some(gun), off) = self.gun_in_use(i) else { return Val::Null };
        let recoil = if off { n.off_recoil } else { n.recoil };
        let r = self.gun_rounds(id, &gun);
        let kg = super::gun::round_kg(Some(arms), gun.row.get("round"));
        let you_reach = view.get("other").get("reach");
        rec! {
            "guard" => false,
            "gun" => rec! { "item" => gun.item as f64, "weapon" => gun.weapon.as_str(), "hand" => gun.hand as f64, "row" => gun.row.clone() },
            "hands" => super::gun::hands(&self.holds, id, &gun) as f64,
            "loaded" => Val::Arr(r.loaded.iter().map(|q| q.round).filter(|q| !self.flying.contains_key(q)).map(|q| Val::Num(q as f64)).collect()),
            "spare" => r.spare.len() as f64,
            "reloadMs" => if gun.row.get("reload_ms").num() > 0.0 { gun.row.get("reload_ms").num() } else { super::gun::knobs(&self.tuning).reload_ms }, // (modern guns: its own)
            "recoil" => rec! { "up" => recoil.up, "aside" => recoil.aside },
            "vel" => num_list(&n.vel),
            "dragC" => super::gun::drag_per_m(&self.bow_knobs(), kg),
            // (its senses look through walls: with a gun, no wall or floor
            // between, or it stands and shoots at those)
            "sees" => self.sees(i, false) && self.open_line(i),
            "youReach" => if you_reach.finite() { you_reach.clone() } else { 1.0.into() },
            "putLine" => format!("put {id} {} feet", if gun.hand != 0 { 1 } else { 0 }).as_str(),
        }
    }

    /// cloneGun: the gun npc `i` uses now (Gun.pick), and whether it is the
    /// second of two. Two with rounds in them fire by turns, so twice as
    /// often as one.
    pub fn gun_in_use(&self, i: usize) -> (Option<super::gun::GunHeld>, bool) {
        let (id, mut two) = (self.npcs[i].id, self.npcs[i].two);
        let mut guns = super::gun::both(&self.holds, self.arms.as_ref(), id);
        if guns.is_empty() {
            return (None, false);
        }
        let n = self.gun_counts(id, &guns);
        let k = super::gun::pick(&mut two, &n);
        let mut gun = guns.swap_remove(k);
        if n.len() > 1 && n.iter().all(|g| g.1 > 0) {
            let cycle = gun.row.get("cycle_ms").num();
            gun.row = gun.row.spread(); // (its own copy: the arms frame's is shared)
            gun.row.set("cycle_ms", Val::Num(cycle / 2.0));
        }
        (Some(gun), k > 0)
    }
    /// Each of `guns` (body `id`'s): its item, its rounds loaded and spare.
    fn gun_counts(&self, id: i64, guns: &[super::gun::GunHeld]) -> Vec<(i64, usize, usize)> {
        guns.iter()
            .map(|g| {
                let r = self.gun_rounds(id, g);
                (g.item, r.loaded.iter().filter(|q| !self.flying.contains_key(&q.round)).count(), r.spare.len())
            })
            .collect()
    }
    /// cloneReload(line): a reload line of npc `i`'s, said of the gun it
    /// uses when it holds two.
    fn gun_reload(&mut self, i: usize, l: &str) -> String {
        let step = match l {
            "reload 2 0" => 0,
            "reload 2 1" => 1,
            "reload 2 2" => 2,
            _ => return l.to_string(),
        };
        if super::gun::both(&self.holds, self.arms.as_ref(), self.npcs[i].id).len() < 2 {
            return l.to_string();
        }
        let Some(gun) = self.gun_in_use(i).0 else { return l.to_string() };
        super::gun::picked(&mut self.npcs[i].two, step, gun.item);
        format!("{l} {}", gun.hand)
    }

    /// gunRounds(body, gun).
    pub fn gun_rounds(&self, body: i64, gun: &super::gun::GunHeld) -> super::gun::Rounds {
        let mags: Vec<i64> = match super::gun::mag_of(&gun.weapon) {
            Some(name) => self.held_rest.pouches.as_ref().and_then(|m| m.get(&body)).map_or(vec![], |l| l.iter().filter(|(_, p)| p.weapon.as_deref() == Some(name)).map(|(_, p)| p.item).collect()),
            None => vec![],
        };
        super::gun::rounds(&self.arrows, gun.item, gun.row.get("mag").num() as i64, &mags)
    }

    /// throwerCtx(view, { guard: false }, now, bowThrow).
    fn thrower_ctx(&self, i: usize, bow_throw: bool) -> Val {
        let Some(arms) = self.arms.as_ref() else { return Val::Null };
        let n = &self.npcs[i];
        let id = n.id;
        let shape = |w: &str| arms.throws.get(w).str().map_or(Val::Null, Val::from);
        let hd = |hand: i64| -> Val {
            let Some(h) = self.holds.get(&(id, hand)) else { return Val::Null };
            let Some(w) = h.weapon.as_deref().filter(|w| arms.row(w).is_some()) else { return Val::Null };
            let o = self.holds.get(&(id, 1 - hand));
            let mut v = rec! { "item" => h.item as f64, "weapon" => w, "row" => arms.row(w).unwrap().clone(), "shape" => shape(w), "hands" => if o.is_some_and(|o| o.item == h.item) { 2.0 } else { 1.0 } };
            if arms.bows.get(w).truthy() {
                v.set("bow", true.into());
            }
            v
        };
        let hr = &self.held_rest;
        let st = hr.stowed.get(&id).or_else(|| hr.hung.as_ref().and_then(|m| m.get(&id)).and_then(|l| l.iter().find(|(s, _)| *s == 0).or_else(|| l.iter().find(|(s, _)| *s == 1))).map(|(_, x)| x));
        let tk = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
        let throw_k = rec! { "arcMm" => tk("throw.arc_mm", 2_000_000.0) / 1000.0, "windupMs" => js::max(1.0, tk("throw.windup_ms", 600_000.0) / 1000.0), "leastPm" => tk("throw.least_pm", 250.0), "dragPm" => tk("shot.drag_pm", 1270.0), "stickVoxels" => tk("shot.stick_voxels", 2000.0) / 1000.0, "armPm" => tk("lodged.arm_pm", 600.0) };
        rec! {
            "gale" => self.clone_gale(self.npcs[i].state.pos),
            "guard" => false,
            "bow" => super::gun::bow_held(&self.holds, Some(arms), id).is_some(),
            "winding" => self.winding_of(id),
            "mine" => rec! { "right" => hd(1), "left" => hd(0) },
            "stowed" => st.and_then(|s| s.weapon.as_deref()).map_or(Val::Null, |w| rec! { "weapon" => w, "shape" => shape(w) }),
            "throwK" => throw_k,
            "muscle" => self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64),
            "wind" => n.wind.wind, "sees" => self.sees(i, true),
            "swinging" => n.f.swing.is_some() || n.take.is_some(), "wrapping" => n.wrapping, "locked" => n.f.locked, "struck" => n.hit_at > n.thrower_seen_at,
            "pulling" => n.minds.arch.get("pull").truthy(), "shield" => self.shield_held(id),
            // (a thing of the ghost player's in flight: none)
            "incoming" => false,
            "bowThrow" => bow_throw,
        }
    }

    /// The back of npcThink's arguments.
    pub fn think_back(&mut self, i: usize, seen: &Val, now: f64) -> Back {
        let id = self.npcs[i].id;
        let caps = self.npcs[i].caps.as_ref().map(|c| c.caps);
        let on_feet = self.npcs[i].down.state < super::down::LIMP;
        let retches = self.retching(id, now);
        {
            let n = &mut self.npcs[i];
            if let Some((at, p)) = n.prev_at {
                if now > at {
                    let dts = (now - at) / 1000.0;
                    n.vel = [(n.state.pos[0] - p[0]) / dts, 0.0, (n.state.pos[2] - p[2]) / dts];
                }
            }
            n.prev_at = Some((now, n.state.pos));
        }
        let aid_on = js::round(self.tuning.get("clone.aid").copied().filter(|v| v.is_finite()).unwrap_or(0.0) / 1000.0) != 0.0;
        let asks = !retches && !aid_on;
        // Gun.settle of its recoil
        if let Some(arms) = self.arms.as_ref() {
            let cg = super::gun::held(&self.holds, Some(arms), id);
            let hands = cg.as_ref().map_or(1, |g| super::gun::hands(&self.holds, id, g));
            let muscle = self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64);
            super::gun::settle(&mut self.npcs[i].recoil, muscle, hands, self.frame_ms);
            super::gun::settle(&mut self.npcs[i].off_recoil, muscle, hands, self.frame_ms);
        }
        // (Gun.pick's own keeping: whether it is done reloading both)
        if self.npcs[i].two.refill {
            let n = self.gun_counts(id, &super::gun::both(&self.holds, self.arms.as_ref(), id));
            super::gun::pick(&mut self.npcs[i].two, &n);
        }
        self.foot_new.set(0);
        let b = self.place.as_ref();
        let limit = b.map_or(12.0, |b| b.half) - 1.5;
        let zm = b.map_or(0.0, |b| b.z_more);
        // Mend
        let mend = if self.npcs[i].f.swing.is_none() {
            let hands = caps.map_or(2.0, |c| (if c & 1 != 0 { 1.0 } else { 0.0 }) + (if c & 2 != 0 { 1.0 } else { 0.0 }));
            let n = &self.npcs[i];
            let struck = n.hit_at > n.mend_seen_at || n.struck_at > n.mend_seen_at;
            let tv = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).map_or(d, |v| v / 1000.0);
            let wrap_ms = { let ms = tv("bandage.wrap_ms", 2500.0); let one = tv("bandage.one_hand_pm", 1600.0); if hands >= 2.0 { ms } else { ms * one / 1000.0 } };
            let woozy = self.woozy_of(id, now);
            let ctx = rec! {
                "wounds" => Val::Arr(self.wounds.iter().filter(|(_, w)| w.body == id).map(|(_, w)| wound_val(w)).collect()),
                "rolls" => self.held_rest.belts.get(&id).map_or(0.0, |b| b.len() as f64),
                "hands" => hands, "woozy" => woozy, "wrapMs" => wrap_ms, "struck" => struck, "force" => n.wrap_asked,
                "down" => n.f.locked || !super::down::allows(n.down.state, "wrap"),
                "bandages" => true,
            };
            let tvk = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
            let knobs = rec! { "wrapUl" => tvk("clone.wrap_ul_s", 20_000_000.0) / 1000.0, "range" => tvk("clone.wrap_range_mm", 3_000_000.0) / 1e6, "retryMs" => tvk("clone.wrap_retry_ms", 2_000_000.0) / 1000.0 };
            let a = minds::mend_args(&n.minds.mend, seen, &ctx, &knobs, now, limit, zm);
            self.npcs[i].mend_seen_at = now;
            a
        } else {
            Val::Null
        };
        let tvk = |w: &World, k: &str, d: f64| w.tuning.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
        let ak = rec! {
            "on" => tvk(self, "clone.archer", 1000.0) > 0.0,
            "aimRad" => js::max(0.0, tvk(self, "clone.aim_mrad", 25000.0)) / 1e6,
            "nearM" => js::max(0.0, tvk(self, "clone.bow_near_mm", 5_000_000.0)) / 1e6,
            "farM" => js::max(0.0, tvk(self, "clone.bow_far_mm", 12_000_000.0)) / 1e6,
            "weaveM" => js::max(0.0, tvk(self, "clone.weave_mm", 1_500_000.0)) / 1e6,
        };
        let actx = if asks { self.archer_ctx(i, seen, now) } else { Val::Null };
        let n = &self.npcs[i];
        let mut arch = n.minds.arch.clone();
        let archer = minds::archer_args(&arch, seen, &actx, &ak, now, limit, zm);
        let mut gctx = if asks { self.gunner_ctx(i, seen) } else { Val::Null };
        // (in a nest of the keep: as far as its gun carries, its aim steadied)
        if gctx.truthy()
            && let Some((far, share)) = self.at_nest(i)
        {
            gctx.set("fireM", far.into());
            gctx.set("aimRad", (ak.get("aimRad").num() * share).into());
        }
        let gunner = minds::gunner_args(&n.minds.gnr, seen, &gctx, &ak, now, limit, zm);
        let trk = rec! {
            "on" => tvk(self, "clone.throw", 1000.0) > 0.0,
            "nearM" => js::max(0.0, tvk(self, "clone.throw_near_mm", 4_000_000.0)) / 1e6,
            "farM" => js::max(0.0, tvk(self, "clone.throw_far_mm", 10_000_000.0)) / 1e6,
            "waitMs" => js::max(0.0, tvk(self, "clone.throw_wait_ms", 1_500_000.0)) / 1000.0,
        };
        let thrower = [false, true].map(|bt| {
            let ctx = if asks { self.thrower_ctx(i, bt) } else { Val::Null };
            minds::thrower_args(&self.npcs[i].minds.thr, seen, &ctx, &trk, &ak, now, limit, zm)
        });
        self.npcs[i].thrower_seen_at = now;
        let _ = &mut arch;
        // Brink
        let n = &self.npcs[i];
        let brink = if asks && on_feet {
            let me = seen.get("self");
            let you = seen.get("other");
            let you_p = if you.truthy() && you.get("pos").truthy() { you.get("pos").clone() } else { Val::Null };
            let sr = if me.truthy() && me.get("radius").truthy() { me.get("radius").num() } else { movement::BODY_RADIUS };
            let yr = if you.truthy() && you.get("radius").truthy() { you.get("radius").num() } else { movement::BODY_RADIUS };
            let reach = me.get("reach").num();
            let ctx = rec! {
                "me" => num_list(&n.state.pos), "you" => you_p, "youDown" => you.get("down").truthy(), "youAlive" => !(you.truthy() && matches!(you.get("alive"), Val::Bool(false))),
                "radii" => sr + yr, "stand" => clash_core::feet::strike(if reach != 0.0 && !reach.is_nan() { reach } else { 1.0 }, sr + yr),
                "shovedMe" => now - self.shoved_at.get(&n.id).copied().unwrap_or(f64::NEG_INFINITY), "shovedYou" => now - n.foe.and_then(|f| self.shoved_at.get(&f).copied()).unwrap_or(f64::NEG_INFINITY),
                "take" => n.take.is_some(),
            };
            let bk = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).map_or(d, |v| v / 1000.0);
            let want = js::max(0.0, js::min(1.0, bk("clone.edge_pm", 1000.0) / 1000.0));
            let knobs = rec! {
                "on" => want > 0.0, "want" => want, "dropM" => bk("clone.edge_drop_mm", 1500.0) / 1000.0, "deadM" => js::max(0.1, bk("clone.edge_dead_mm", 6000.0) / 1000.0),
                "lookM" => bk("clone.edge_look_mm", 4000.0) / 1000.0, "driveM" => bk("clone.edge_drive_mm", 3000.0) / 1000.0, "backM" => bk("clone.edge_back_mm", 1500.0) / 1000.0,
                "pressMs" => bk("clone.edge_press_ms", 1500.0),
            };
            let place = self.place.as_mut().map_or(Val::Null, |b| clash_core::ffi::handle(&mut b.core).into());
            let zones = self.zones.as_ref().map_or(Val::Null, |z| rec! { "zones" => z.clone() });
            minds::brink_args(&self.npcs[i].minds.brink, &ctx, place, zones, &knobs, now)
        } else {
            Val::Null
        };
        let (gear, kit) = match self.gear_args(i, seen, now) {
            Some((a, k)) => (a, Some(k)),
            None => (Val::Null, None),
        };
        Back { retches, gear, kit, mend, archer, gunner, thrower, brink, asks, on_feet }
    }
}


impl Back {
    /// The record npcThink hands Core.think (as dumped).
    pub fn to_val(&self) -> Val {
        rec! {
            "retches" => self.retches, "dress" => Val::Null, "gear" => self.gear.clone(), "mend" => self.mend.clone(), "archer" => self.archer.clone(), "gunner" => self.gunner.clone(),
            "thrower" => Val::Arr(self.thrower.to_vec()), "weather" => Val::Null, "brink" => self.brink.clone(), "hazard" => Val::Null, "kit" => if self.kit.is_some() { Val::Arr(vec![Val::Null; 4]) } else { Val::Null },
            "flight" => Val::Arr(vec![Val::Null, Val::Null]), "world" => Val::Null,
        }
    }
}

/// The page's side of Core.think for one bot: Math.random, Feet.inside,
/// Pace's duck and dash scale, the attack's cost.
struct ThinkHost<'a> {
    w: &'a mut World,
    kit: super::gear::Kit,
    rig: f64,
    rng: &'a mut dyn crate::rng::Random,
    id: i64,
    grasp: (bool, bool),
    crouch: bool,
    room: clash_core::room::Room,
    now: f64,
}

impl ThinkHost<'_> {
    /// Pace.dashLength(scale, dash).
    fn dash_length(&self, scale: f64, dash: f64) -> f64 {
        let m = &self.w.move_c;
        let speed = m.dash_speed(Some(scale * if dash > 0.0 { dash } else { 1.0 }));
        let run = speed * m.BOOST_MS / 1000.0;
        let mut v = [m.dash_exit(speed, 0.0), 0.0, 0.0];
        let mut slid = 0.0;
        let mut i = 0;
        while i < 300 && js::hypot(v[0], v[2]) > 0.01 {
            m.friction(&mut v, 1.0 / 60.0, None);
            slid += js::hypot(v[0], v[2]) * (1.0 / 60.0);
            i += 1;
        }
        run + slid
    }
    /// Pace.dashScale(gap, dash): NaN for none.
    fn dash_scale(&self, gap: f64, dash: f64) -> f64 {
        if !(gap > 0.0) || gap > self.dash_length(1.0, dash) {
            return f64::NAN;
        }
        let (mut lo, mut hi) = (0.0, 1.0);
        for _ in 0..20 {
            let mid = (lo + hi) / 2.0;
            if self.dash_length(mid, dash) < gap {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        lo
    }
    /// Pace.costOf(paceCtx)(a).
    fn attack_cost(&self, heavy: bool, hold_ms: f64, hand: Val, mv: Option<(f64, f64)>) -> f64 {
        let wk = &self.w.knobs.wind;
        let kind = if heavy { "heavy" } else { "light" };
        let charge_ms = num_or(self.w.knobs.mind.get("chargeMs"), 900.0);
        let charge = if heavy && charge_ms > 0.0 { js::min(1.0, (if hold_ms.is_finite() { hold_ms } else { 0.0 }) / charge_ms) } else { 0.0 };
        match self.w.order_swing_mv(self.id, kind, hand, self.grasp, self.crouch, mv.unwrap_or((0.0, 0.0))) {
            Some((style, variant, wpm)) => wind::swing_cost(&SwingCostOf { kind, charge, wind_pm: wpm, style: &style, variant }, wk),
            None => wind::swing_cost(&SwingCostOf { kind, charge, wind_pm: None, style: "", variant: "" }, wk),
        }
    }
}

impl clash_core::ffi::host::Host for ThinkHost<'_> {
    fn cb(&mut self, kind: u32, x: f64, y: f64, _z: f64) -> f64 {
        match kind {
            4 => self.rng.next(RNG_KEY),
            5 => self.room.inside([x, y]) as u8 as f64,
            6 => 0.0, // TODO(6e): Pace.ducker (a seen swing's trial)
            7 => self.dash_scale(x, y),
            9 => self.w.kit_blade(&mut self.kit, x, y, _z),
            10 => self.w.kit_field(&self.kit, x, y, self.rig),
            11 => self.w.kit_reach(&self.kit, x, y, _z),
            12 => self.w.kit_grips(&self.kit, self.id, x),
            8 => self.w.throw_flight(self.id, x, y, _z),
            _ => f64::NAN,
        }
    }
    fn now(&mut self) -> f64 {
        self.now
    }
    fn world(&mut self, op: u32, a: f64, b: f64, c: f64, d: f64, e: f64) -> f64 {
        match op {
            20 => {
                let hand: Val = match c as i64 {
                    1 => Val::Null,
                    2 => "left".into(),
                    3 => "right".into(),
                    _ => Val::Undef,
                };
                self.attack_cost(a != 0.0, b, hand, if d.is_nan() && e.is_nan() { None } else { Some((d, e)) })
            }
            _ => 0.0, // 21: which throw (the flight is asked by hand); TODO hazard's
        }
    }
}

fn room_of_val(r: &Val) -> clash_core::room::Room {
    clash_core::room::Room { r: r.n(0), x0: r.n(1), x1: r.n(2), wz: r.n(3), z_more: r.n(4) }
}

impl World {
    /// cloneOrderSwing with its move.
    pub fn order_swing_mv(&self, id: i64, kind: &str, hand: Val, grasp: (bool, bool), crouch: bool, mv: (f64, f64)) -> Option<(String, &'static str, Option<f64>)> {
        let arms = self.arms.as_ref()?;
        let hand_for = if self.wears(id) {
            None
        } else {
            let w = view::clone_weapon(&self.holds, id, Some(arms));
            w.map(|(_, left)| if hand.is("left") { true } else if hand.is("right") { false } else { left })
        };
        let held = self.pressed(id, kind, hand_for, grasp)?;
        let style = view::style_of(&held.row, Some(held.grip as f64));
        let m = clash_core::attack::Move { fwd: mv.0, side: mv.1, ground: Some(true), crouch, down: false, boost: None };
        let variant = clash_core::attack::variant(&m, style, kind == "heavy");
        let wpm = held.def.get("wind_pm");
        Some((view::style_name(style).to_string(), variant, if held.def.truthy() && !wpm.is_undef() { Some(wpm.num()) } else { None }))
    }

    /// npcThink for the bot at `i`.
    pub fn npc_think(&mut self, i: usize, now: f64) {
        let f = self.think_front(i, now);
        let senses = clash_core::ffi::handle(&mut *self.npcs[i].minds.senses);
        let b = self.think_back(i, &f.seen, now);
        let logged = self.think_log.as_ref().map(|_| {
            let front = rec! { "told" => f.told, "first" => f.first.clone(), "senses" => senses, "steer" => f.steer.clone(), "ward" => f.ward.clone(), "pace" => f.pace.clone() };
            format!("[{},{},{}", self.frame_no, crate::json::stringify(&front), crate::json::stringify(&b.to_val()))
        });
        let id = self.npcs[i].id;
        // Core.think
        let mut front = vec![f.told.into(), f.first.clone(), senses.into(), f.steer.clone(), f.ward.clone(), f.pace.clone()];
        let mut back = vec![
            Val::Null, Val::Null, b.retches.into(), Val::Null, b.gear.clone(), b.mend.clone(), b.archer.clone(), b.gunner.clone(),
            b.thrower[0].clone(), b.thrower[1].clone(), Val::Null, b.brink.clone(), Val::Null,
        ];
        // (debugging: BOTS_JS_ARGS=<think dump>:<line> thinks on the page's
        // arguments of that line in place of ours, its handles ours)
        if let Some((p, at)) = std::env::var("BOTS_JS_ARGS").ok().and_then(|v| v.split_once(':').map(|(a, b)| (a.to_string(), b.parse::<usize>().unwrap_or(1)))) {
            self.think_count += 1;
            if self.think_count == at {
                let line = std::fs::read_to_string(p).unwrap().lines().nth(at - 1).unwrap().to_string();
                let v = crate::json::parse(&line).unwrap();
                let rig = self.motion.as_deref_mut().map_or(0.0, |m| clash_core::ffi::handle(m));
                fn fix(v: &Val, rig: f64) -> Val {
                    match v {
                        Val::Obj(_) => {
                            let mut o = v.spread();
                            let keys: Vec<String> = if let Val::Obj(kv) = v { kv.iter().map(|(k, _)| k.as_str().to_string()).collect() } else { vec![] };
                            for k in keys {
                                let x = if k == "rig" { rig.into() } else { fix(v.get(&k), rig) };
                                o.set(&k, x);
                            }
                            o
                        }
                        Val::Arr(a) => Val::Arr(a.iter().map(|x| fix(x, rig)).collect()),
                        Val::Str(s) if s.as_str() == "-Infinity" => f64::NEG_INFINITY.into(),
                        Val::Str(s) if s.as_str() == "Infinity" => f64::INFINITY.into(),
                        _ => v.clone(),
                    }
                }
                let (jf, jb) = (fix(v.at(1), rig), fix(v.at(2), rig));
                front = vec![jf.get("told").clone(), jf.get("first").clone(), senses.into(), jf.get("steer").clone(), jf.get("ward").clone(), jf.get("pace").clone()];
                let mut br = jb.get("brink").clone();
                if br.truthy() {
                    let mut a = br.items().to_vec();
                    a[3] = back[11].at(3).clone();
                    br = Val::Arr(a);
                }
                back = vec![Val::Null, Val::Null, jb.get("retches").clone(), Val::Null, Val::Null, jb.get("mend").clone(), jb.get("archer").clone(), jb.get("gunner").clone(), jb.get("thrower").at(0).clone(), jb.get("thrower").at(1).clone(), Val::Null, br, Val::Null];
                eprintln!("think on the page's arguments of line {at}");
            }
        }
        let mut rng = self.rng.take().expect("the world's rng");
        if std::env::var_os("BOTS_KEYS").is_some() {
            eprintln!("think");
        }
        let mut b = b;
        let out = {
            let (grasp, crouch) = (self.npcs[i].f.grasp, self.npcs[i].aim_drop > 0.0);
            let room = room_of_val(&self.room_of());
            let rig = self.motion.as_deref_mut().map_or(-1.0, |m| clash_core::ffi::handle(m));
            let kit = b.kit.take().unwrap_or_default();
            let mut h = ThinkHost { w: self, kit, rig, rng: &mut *rng, id, grasp, crouch, room, now };
            clash_core::ffi::host::with(&mut h, || clash_core::ffi::think_vals(front, back))
        };
        self.rng = Some(rng);
        if let (Some(l), Some(log)) = (logged, self.think_log.as_mut()) {
            log.push(format!("{l},{}]", crate::json::stringify(&out)));
        }
        let (fr, br) = (out.at(0), out.at(1));
        self.npc_took(i, now, &f, &b, fr, br);
    }

    /// What each layer answered, acted on (npcThink after Core.think).
    fn npc_took(&mut self, i: usize, now: f64, f: &Front, b: &Back, fr: &Val, br: &Val) {
        let id = self.npcs[i].id;
        let n = &mut self.npcs[i];
        let m = &mut n.minds;
        let _d0 = if f.told { minds::feet_took(&mut m.feet, &mut m.mind, fr.at(0)) } else { minds::mind_took(&mut m.mind, fr.at(0)) };
        let warded = minds::ward_took(&mut m.ward, fr.at(1), fr.at(2));
        let paced = minds::pace_took(&mut m.pace, warded.get("decision"), fr.at(3));
        // (no Dress but for the ring's clone)
        let mut lines: Vec<String> = vec![];
        // its gear: a change of weapon at the rack, its shield used, each hand's blow
        let gr = br.at(1);
        let geared0 = if b.gear.truthy() && gr.truthy() { minds::took2(&mut m.kit, gr) } else { rec! { "decision" => paced.get("decision").clone(), "guard" => paced.get("guard").truthy(), "line" => Val::Null } };
        if let Some(l) = geared0.get("line").str() {
            // (fighting, on its feet, no take waited on, no swing running)
            if b.on_feet && n.take.is_none() && n.f.swing.is_none() {
                lines.push(l.to_string());
                n.kit_line_at = now;
            }
        }
        let mut decision = geared0.get("decision").clone();
        let mut guard = geared0.get("guard").truthy();
        let mended = if b.mend.truthy() { minds::took2(&mut m.mend, br.at(2)) } else { rec! { "decision" => decision.clone(), "line" => Val::Null, "say" => Val::Null, "wrapping" => false } };
        n.wrap_asked = false;
        n.wrapping = mended.get("wrapping").truthy();
        if let Some(l) = mended.get("line").str() {
            lines.push(l.to_string());
        }
        decision = mended.get("decision").clone();
        if b.retches {
            let mut o = decision.spread();
            o.set("attack", Val::Null);
            o.set("dash", false.into());
            o.set("run", false.into());
            decision = o;
        }
        if n.wrapping || b.retches {
            guard = false;
        }
        let _ = guard;
        // the bow
        let archered = minds::took2(&mut m.arch, br.at(3));
        for l in archered.get("lines").items() {
            if let Some(l) = l.str() {
                lines.push(l.to_string());
            }
        }
        // TODO(6e): cloneLoose (a bot's bow), the draw's wind
        decision = archered.get("decision").clone();
        // the gun
        let gunned = minds::took2(&mut m.gnr, br.at(4));
        for l in gunned.get("lines").items() {
            if let Some(l) = l.str() {
                lines.push(l.to_string());
            }
        }
        let fire = gunned.get("fire").clone();
        let fire_at = lines.len();
        decision = gunned.get("decision").clone();
        let mut guard = gunned.get("guard").truthy();
        let thrown = minds::took2(&mut m.thr, br.at(5));
        decision = thrown.get("decision").clone();
        guard = thrown.get("guard").truthy();
        // (throwing: its wind-up let down, begun or thrown, then its line;
        // done below, once the npc is let go, its lines put back here)
        let throw_at = lines.len();
        let throw_acts = (thrown.get("letDown").truthy(), thrown.get("windup").clone(), thrown.get("throw").clone());
        if let Some(l) = thrown.get("line").str() {
            lines.push(l.to_string());
        }
        // the edges
        let brr = br.at(7);
        if brr.truthy() {
            let r = minds::took2(&mut m.brink, brr);
            n.pushy = num0(r.get("pushy"));
            n.press = r.get("press").truthy();
            if r.get("kind").truthy() {
                decision = r.get("decision").clone();
            }
        } else {
            n.pushy = 0.0;
            n.press = false;
        }
        let mut tl = Vec::new();
        if throw_acts.0 {
            tl.extend(self.throw_let_down(id));
        }
        if !throw_acts.1.nullish() {
            tl.extend(self.throw_wind_up(i, throw_acts.1.num() as i64, now));
        }
        if throw_acts.2.truthy() {
            let (fr, dr) = (throw_acts.2.get("from"), throw_acts.2.get("dir"));
            tl.extend(self.throw_launch(i, [fr.n(0), fr.n(1), fr.n(2)], [dr.n(0), dr.n(1), dr.n(2)], now));
        }
        let fire_at = if fire_at > throw_at { fire_at + tl.len() } else { fire_at };
        lines.splice(throw_at..throw_at, tl);
        // what the layers said, in their order (the gun's fire after its lines)
        for (k, l) in lines.iter().enumerate() {
            if k == fire_at && fire.truthy() {
                self.clone_fire(i, &fire, now);
            }
            let l = self.gun_reload(i, l);
            self.npc_send(id, &l);
            self.reload_said(i, &l, now);
        }
        if fire_at == lines.len() && fire.truthy() {
            self.clone_fire(i, &fire, now);
        }
        self.npc_act(i, now, decision, guard, &f.seen, warded.get("aim"));
    }

    /// npcSend: a line of body 2's said for the bot driven.
    pub fn npc_send(&mut self, id: i64, l: &str) -> bool {
        let line = match l.split_once(' ') {
            Some((k, rest)) if rest == "2" || rest.starts_with("2 ") => format!("{k} {id}{}", &rest[1..]),
            _ => l.to_string(),
        };
        self.send(&line)
    }
}

impl World {
    /// cloneFire(f, now): the gun's volley said and flown, its recoil kicked.
    fn clone_fire(&mut self, i: usize, f: &Val, now: f64) {
        let id = self.npcs[i].id;
        let Some(arms) = self.arms.as_ref() else { return };
        let (Some(gun), off) = self.gun_in_use(i) else { return };
        let recoil = if off { self.npcs[i].off_recoil } else { self.npcs[i].recoil };
        let r = self.gun_rounds(id, &gun);
        let round = f.get("round").num();
        let mut loaded: Vec<i64> = r.loaded.iter().filter(|q| q.round as f64 == round).map(|q| q.round).collect();
        loaded.extend(r.loaded.iter().filter(|q| q.round as f64 != round).map(|q| q.round));
        let vel = self.npcs[i].vel;
        let still = if js::hypot(vel[0], vel[2]) < 0.5 { 1.0 } else { 0.0 };
        let from = [f.get("from").n(0), f.get("from").n(1), f.get("from").n(2)];
        let dir = [f.get("dir").n(0), f.get("dir").n(1), f.get("dir").n(2)];
        // gunVolley
        let row = gun.row.clone();
        let pellets = row.get("pellets").num();
        let np = js::max(1.0, if pellets.is_finite() && pellets != 0.0 { pellets } else { 1.0 }) as usize;
        let ready: Vec<i64> = loaded.into_iter().filter(|q| !self.flying.contains_key(q)).take(np).collect();
        if ready.is_empty() {
            return;
        }
        let hands = super::gun::hands(&self.holds, id, &gun);
        let cone = super::gun::cone(&recoil, &row, vel, hands, still, now);
        // (crippling, felt wounds and desperate fire, as the player's: a
        // wounded arm throws its rounds wider; lying, legless or one-handing
        // a two-handed gun, every round goes wild)
        let (legs_hurt, arms_hurt) = self.wounded_limbs(id);
        let _ = legs_hurt;
        let cone = cone + SWAY_RAD * arms_hurt.len() as f64;
        let ds = self.npcs[i].down.state;
        let legless = self.npcs[i].caps.as_ref().is_some_and(|c| (c.caps >> 2) & 1 == 0 || (c.caps >> 3) & 1 == 0);
        let two_one = row.get("two_hand").truthy() && hands < 2;
        let cone = if legless || ds == super::down::DOWN || ds == super::down::CRAWLING || two_one { cone * DESPERATE + DESPERATE_RAD } else { cone };
        let mm = |a: [f64; 3]| a.iter().map(|c| js::show(js::round(c * 1000.0))).collect::<Vec<_>>().join(" ");
        let k = self.bow_knobs();
        let kg = super::gun::round_kg(Some(arms), row.get("round"));
        let round_name = row.get("round").str().unwrap_or("").to_string();
        let speed = row.get("speed_mm_s").num() / 1000.0;
        let mut any = false;
        for q in ready {
            let d = {
                let rng = self.rng.as_mut().expect("the world's rng");
                let mut draw = || rng.next("Object.scatter<gunVolley<cloneFire<npcThink<asFoe<drive<frameOnce<frame<?");
                super::gun::scatter(dir, cone, &mut draw)
            };
            let line = format!("fire 2 {q} {} {} {}", mm(from), mm(d), mm(vel));
            if !self.npc_send(id, &line) {
                break;
            }
            any = true;
            let v = super::gun::leaving(d, speed, Some(vel));
            self.flying.insert(q, super::world::Flying { confirmed: false, by: id, round: true, p: from, v, born: now, done: false, weapon: round_name.clone(), kg, c: super::gun::drag_per_m(&k, kg), len: 0.015, met: vec![] });
        }
        if !any {
            return;
        }
        let muscle = self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64);
        let n = &mut self.npcs[i];
        n.two.last = Some(gun.item);
        let recoil = if off { &mut n.off_recoil } else { &mut n.recoil };
        super::gun::heat(recoil, &row, now);
        super::gun::shot(recoil, &row, muscle, hands, now);
    }

    /// npcThink after its layers: its order of the decision, its guard,
    /// crouch, dash, take, wind.
    fn npc_act(&mut self, i: usize, now: f64, decision: Val, guard_wanted: bool, seen: &Val, ward_aim: &Val) {
        let id = self.npcs[i].id;
        let frame_ms = self.frame_ms;
        let wk = self.knobs.wind.clone();
        let ck = self.knobs.crouch;
        let walk = self.knobs.m("walk");
        // (crippling, felt wounds: a leg a wound is in limps as one an arrow is in)
        let legs = self.wounded_limbs(id).0.len();
        let leg_pm = self.tuning.get("lodged.leg_pm").copied().filter(|v| v.is_finite()).unwrap_or(600.0);
        let retching = self.retching(id, now);
        let woozy = self.woozy_of(id, now);
        let burden = self.burden_of(id, now);
        let speeds = wind::Speeds { run: self.move_c.sv_maxspeed, walk: self.move_c.sv_maxspeed * self.move_c.WALK, slow: ck.speed };
        let held_key = self.held_key(id);
        let n = &mut self.npcs[i];
        n.sensed = if n.minds.senses.belief.truthy() { seen.clone() } else { Val::Null };
        if let Some(mode) = decision.get("mode").str() {
            if n.mode.as_deref() != Some(mode) {
                n.mode = Some(mode.to_string());
            }
        }
        let cmode = match decision.get("mode").str() {
            Some("cower") => clash_core::cower::Mode::Cower,
            Some("plead") => clash_core::cower::Mode::Plead,
            _ => clash_core::cower::Mode::None,
        };
        clash_core::cower::step(&mut n.minds.cower, cmode, num0(decision.get("flinch")), frame_ms);
        // its guard, as its posture allows (TODO(6e): stuck)
        let mind_guard = guard_wanted && super::down::allows(n.down.state, "guard");
        if mind_guard {
            n.ward_aim = ward_aim.clone();
        }
        super::guard::key(&mut n.guard, mind_guard, now);
        let opened = super::guard::opened(&n.guard, now);
        let guard_key = super::guard::test_key(&mut n.guard, false, now) || mind_guard;
        if opened {
            n.f.order = None;
        }
        let _ = n;
        // the attack's order (Bout.give): not knocked open, not while a
        // guard it wants stays up for a swing that lowers it, no order or
        // swing already, not locked
        let mut decision = decision;
        {
            let st = self.npcs[i].down.state;
            let a = decision.get("attack");
            if a.truthy() && !super::down::allows(st, "swing") {
                let mut o = decision.spread();
                o.set("attack", Val::Null);
                decision = o;
            } else if a.truthy() && a.get("kind").is("heavy") && !super::down::allows(st, "heavy") {
                let mut aa = a.spread();
                aa.set("kind", "light".into());
                let mut o = decision.spread();
                o.set("attack", aa);
                decision = o;
            }
        }
        let a = decision.get("attack").clone();
        if a.truthy() && !opened {
            let hand = if a.get("hand").is("left") { Some(true) } else if a.get("hand").is("right") { Some(false) } else { None };
            let lowers = self.swing_lowers(id, self.hand_for(id, hand));
            let f = &self.npcs[i].f;
            if !(self.npc_wants_guard(i, guard_key, now) && lowers) && f.order.is_none() && f.swing.is_none() && !f.locked && self.motion.is_some() {
                self.npc_give(i, now, &a);
            }
        }
        let n = &mut self.npcs[i];
        // its crouch
        let cp0 = n.pose.posture.as_ref();
        let stands = n.state.posture == super::clone::STANDING && cp0.is_none_or(|p| p.to == super::clone::STANDING && p.u >= 1.0);
        let you_down = seen.get("other").get("down").truthy();
        let clone_wants = decision.get("crouch").truthy() || (you_down && (n.f.order.is_some() || n.f.swing.is_some()));
        let crouching = (clone_wants || n.wrapping || retching) && stands && !n.f.locked && !opened;
        if n.f.locked {
            n.crouch = (0.0, 0.0);
        } else {
            let by = if ck.ms > 0.0 { js::max(0.0, frame_ms) / ck.ms } else { f64::INFINITY };
            let u = if crouching { n.crouch.0 + by } else { n.crouch.0 - by };
            let u = if u >= 1.0 - 1e-6 { 1.0 } else if u <= 1e-6 { 0.0 } else { u };
            let depth = js::max(0.0, ck.drop);
            n.crouch = (u, if u <= 0.0 { 0.0 } else if u >= 1.0 { depth } else { depth * u * u * (3.0 - 2.0 * u) });
        }
        n.aim_drop = if crouching { ck.drop } else { n.crouch.1 };
        // its dash asked, through the refusals (Crouch, Guard, Mortal, Stage, Lodged, Wind)
        let mut sm = DashSample { boost: decision.get("dash").truthy(), down: false, walk: true, cap: None, boost_scale: None };
        if n.crouch.1 > 0.0 {
            sm = DashSample { boost: false, down: true, walk: true, cap: Some(js::max(0.0, ck.speed)), boost_scale: sm.boost_scale };
        }
        if opened {
            sm = DashSample { boost: false, down: true, walk: true, cap: Some(js::max(0.0, ck.speed)), boost_scale: sm.boost_scale };
        } else if n.guard.up {
            sm.boost = false; // TODO: walkPm's cap (guard.walk_g)
        }
        let posture = if n.f.locked { super::clone::CRUMPLED } else if stands { super::clone::STANDING } else { js::max(super::clone::KNEELING as f64, n.state.posture as f64) as i64 };
        if posture != 0 {
            sm.boost = false;
            sm.down = true;
            sm.cap = Some(super::clone::SPEEDS.get(posture as usize).copied().unwrap_or(0.0));
        }
        if woozy > 0.0 {
            let cap = walk * (1.0 - (1.0 - 0.55) * js::min(1.0, woozy));
            sm.boost = false;
            sm.cap = Some(sm.cap.map_or(cap, |c| js::min(c, cap)));
        }
        if legs > 0 {
            let cap = walk * leg_pm / 1000.0 * if legs >= 2 { 0.5 } else { 1.0 };
            sm.boost = false;
            sm.cap = Some(sm.cap.map_or(cap, |c| js::min(c, cap)));
        }
        let sm = wind::move_input(sm, &n.wind, now, &wk, speeds);
        let pace_dash = decision.get("dash").truthy() && decision.get("dashScale").finite();
        let tired = sm.boost_scale.filter(|x| x.is_finite()).unwrap_or(1.0);
        let scale = (if pace_dash { tired * decision.get("dashScale").num() } else { tired }) * burden.dash;
        n.dash_order = Some(super::npc::DashOrder { dash: sm.boost && !sm.down, boost_scale: scale, down: sm.down, toward: decision.get("dashIn").truthy() });
        if n.take.is_some_and(|(_, at)| now - at > SWAP_MS) {
            n.take = None; // (its answer lost or never coming)
        }
        let _ = n;
        self.swaps.retain(|s| now - s.2 <= SWAP_FORGET_MS);
        let take_lines = self.take_ask(i, &decision, now);
        self.npc_swing_frame(i, now, now - frame_ms);
        let wants = self.npc_wants_guard(i, guard_key, now);
        let n = &mut self.npcs[i];
        super::guard::holding(&mut n.guard, held_key, now);
        let gline = super::guard::step(&mut n.guard, wants, now);
        // its wind (TODO(6e): Cold, fire, water)
        let _ = n;
        let (holding, swinging) = self.npc_swung(i, now);
        let n = &mut self.npcs[i];
        if n.f.locked {
            let lungs = 1000.0;
            wind::refill(&mut n.wind, lungs, &wk);
        } else {
            let doing = wind::Doing { running: n.ran, air: false, dashing: n.state.dash.is_some(), holding, swinging, guarding: n.guard.up, swimming: false, under: false, smoky: false, aflame: false, chill: None };
            wind::step(&mut n.wind, frame_ms, &doing, now, &wk);
        }
        n.clone_stands = stands;
        n.legs = legs;
        n.decision = decision;
        for l in take_lines {
            self.send(&l);
        }
        // (grappling, slice 3: it grapples too, Grapple.mind)
        if let Some(l) = self.grapple_line(i, now) {
            self.send(&l);
        }
        // (crippling: a bot lying hopeless a while may turn its weapon on itself)
        if let Some(l) = self.give_in_line(i, now) {
            self.send(&l);
        }
        if let Some(l) = gline {
            if self.send(&l) {
                super::guard::sent(&mut self.npcs[i].guard);
            }
        }
        // its breath, drawn (as the player's)
        {
            let wk = self.knobs.wind.clone();
            let frame_ms = self.frame_ms;
            let n = &mut self.npcs[i];
            n.pose.breath = if n.f.locked {
                None
            } else {
                let b = wind::breath(&mut n.wind, frame_ms, now, &wk);
                Some([b.phase, b.depth, b.sag, b.gasp])
            };
        }
        // a swing of its mind's over: its pause runs from then
        let last = self.npcs[i].mind_swing_end;
        self.npc_mind_swung(i, now, last);
        self.npcs[i].mind_swing_end = self.npcs[i].f.swing.as_ref().map(|s| (clash_core::attack::active_end(&s.s), s.s.recover));
    }

    /// Give in (hold K) when hopeless: down or legless, no hand that grasps
    /// or both arms hurt, bleeding, and still so after HOPELESS_MS; then a
    /// GIVE_IN_CHANCE roll, once a life.
    fn give_in_line(&mut self, i: usize, now: f64) -> Option<String> {
        let id = self.npcs[i].id;
        let Some(caps) = self.npcs[i].caps.as_ref().map(|c| c.caps) else { return None };
        let bit = |b: u32| (caps >> b) & 1 == 1;
        if !bit(5) {
            // dead: the next life starts afresh
            self.npcs[i].hopeless = None;
            self.npcs[i].gave_in = false;
            return None;
        }
        let ds = self.npcs[i].down.state;
        let (legs, arms) = self.wounded_limbs(id);
        let grounded = !bit(2) || !bit(3) || ds == super::down::DOWN || ds == super::down::CRAWLING || legs.len() >= 2;
        let handless = (!bit(0) && !bit(1)) || arms.len() >= 2;
        let bleeding = self.wounds.iter().any(|(_, w)| w.body == id);
        if self.npcs[i].gave_in || !bit(4) || !(grounded && handless && bleeding) {
            self.npcs[i].hopeless = None;
            return None;
        }
        let since = *self.npcs[i].hopeless.get_or_insert(now);
        if now - since < HOPELESS_MS {
            return None;
        }
        self.npcs[i].gave_in = true;
        let rng = self.rng.as_mut().expect("the world's rng");
        (rng.next("give-in") < GIVE_IN_CHANCE).then(|| format!("give-in {id}"))
    }

    /// Guard.swingLowers(arms, holds, id, hand, wears(id)).
    pub fn swing_lowers(&self, id: i64, left: Option<bool>) -> bool {
        super::guard::swing_lowers(self.arms.as_ref(), &self.holds, id, left, self.wears(id))
    }

    /// cloneWantsGuard(): Guard.wants with its swing and order.
    fn npc_wants_guard(&self, i: usize, held: bool, now: f64) -> bool {
        let n = &self.npcs[i];
        let swinging = n.f.swing.as_ref().is_some_and(|s| self.swing_lowers(n.id, Some(s.s.left)));
        let pressed = n.f.order.as_ref().is_some_and(|o| self.swing_lowers(n.id, self.hand_for(n.id, o.hand)));
        super::guard::wants(&n.guard, &super::guard::Wants { held, swinging, pressed, locked: n.f.locked, crumpled: n.f.crumpled }, now)
    }

    /// Bout.takeLine and its hip (a one-handed weapon in the hand the take
    /// would empty hung on the right hip first): the lines to send, and the
    /// take and swap kept.
    /// main.js's Grapple.mind call: what it asks about holds this frame.
    fn grapple_line(&mut self, i: usize, now: f64) -> Option<String> {
        use super::grapple::{Foe, Mine, View};
        let n = &self.npcs[i];
        if n.puppet {
            return None;
        }
        let id = n.id;
        let arms = self.arms.as_ref();
        let part_of = |hand: u8| if hand == 0 { 6 } else { 10 };
        let mine: Vec<Mine> = self.grabs.iter().filter(|g| g[0] == id).map(|g| Mine { by: g[1], target: g[2], part: g[3], act: g[5] }).collect();
        let grasp = [n.f.grasp.0, n.f.grasp.1];
        let free: Vec<u8> = [0u8, 1].into_iter().filter(|&h| grasp[h as usize] && super::weapons::held_in(&self.holds, id, h == 0, arms).is_none() && !mine.iter().any(|g| g.by == part_of(h))).collect();
        let foe = n.foe.and_then(|fid| {
            let other = self.npcs.iter().find(|o| o.id == fid)?;
            let (a, b) = (other.state.pos, n.state.pos);
            Some(Foe {
                id: fid,
                dist: (a[0] - b[0]).hypot(a[2] - b[2]),
                down: other.down.state >= super::down::LIMP,
                alive: !self.deaths.contains_key(&fid),
                armed: [0u8, 1].into_iter().filter(|&h| super::weapons::held_in(&self.holds, fid, h == 0, arms).is_some()).collect(),
            })
        });
        let v = View {
            id,
            yaw: n.state.yaw,
            awake: !n.f.locked && !n.f.crumpled && !self.deaths.contains_key(&id),
            swinging: n.f.swing.is_some(),
            fighting: true,
            held: self.grabs.iter().any(|g| g[2] == id),
            mine,
            free,
            foe,
        };
        let mut grip = self.npcs[i].grip;
        let rng = self.rng.as_mut().expect("the world's rng");
        let mut draw = || rng.next("grapple");
        let line = super::grapple::mind(&mut grip, &v, now, &mut draw);
        self.npcs[i].grip = grip;
        line
    }

    fn take_ask(&mut self, i: usize, decision: &Val, now: f64) -> Vec<String> {
        let id = self.npcs[i].id;
        let take = decision.get("take");
        // (TODO(6e): heldBodies of the running cuts)
        if !take.finite() || self.npcs[i].take.is_some() {
            return vec![];
        }
        let hand_v = decision.get("takeHand");
        let hand: Option<i64> = if hand_v.is("left") { Some(0) } else if hand_v.is("right") { Some(1) } else if hand_v.finite() { Some(hand_v.num() as i64) } else { None };
        let what = if decision.get("takeFrom").is("rack") { format!("rack {}", take.num() as i64) } else { format!("floor {}", take.num() as i64) };
        let head = if id == 1 { format!("swap {what}") } else { format!("swap {id} {what}") };
        let ask = match hand {
            Some(h) => format!("{head} {h}"),
            None => head,
        };
        let mut out = vec![];
        let hung0 = self.held_rest.hung.as_ref().and_then(|m| m.get(&id)).is_some_and(|l| l.iter().any(|(s, _)| *s == 0));
        if now - self.npcs[i].hazard_line_at >= KIT_LINE_MS && !hung0 {
            let h = hand.unwrap_or(0);
            let held = self.holds.get(&(id, h));
            let other = self.holds.get(&(id, 1 - h));
            let row = held.and_then(|x| x.weapon.as_deref()).and_then(|w| self.arms.as_ref().and_then(|a| a.row(w)));
            if let (Some(held), Some(row)) = (held, row) {
                if !row.get("plate").truthy() && !other.is_some_and(|o| o.item == held.item) && !self.npcs[i].hip_tried.contains(&held.item) {
                    let item = held.item;
                    self.npcs[i].hip_tried.insert(item);
                    out.push(format!("hang {id} {h} 0"));
                    self.npcs[i].hazard_line_at = now;
                    return out;
                }
            }
        }
        // (off its feet, Down.LIMP and over, no take)
        if self.npcs[i].down.state >= super::down::LIMP {
            return out;
        }
        out.push(ask);
        self.npcs[i].take = Some((take.num() as i64, now));
        let item = decision.get("takeItem");
        let item = if matches!(item, Val::Undef | Val::Null) { take.num() as i64 } else { item.num() as i64 };
        self.swaps.push((id, item, now));
        out
    }

    /// heldKey(body).
    fn held_key(&self, body: i64) -> Option<String> {
        let list = weapons::items(&self.holds, body, self.arms.as_ref());
        if list.is_empty() {
            return None;
        }
        let hs = super::guard::hands(self.arms.as_ref(), &self.holds, body);
        let hw = |left: bool| if left { "left" } else { "right" };
        Some(format!(
            "{}|{}",
            list.iter().map(|e| format!("{}:{}:{}:{}", e.item, e.weapon, hw(e.left), e.grip)).collect::<Vec<_>>().join(","),
            hs.iter().map(|&l| hw(l)).collect::<Vec<_>>().join(",")
        ))
    }
}

/// The movement sample the dash is asked through.
#[derive(Debug, Clone, Copy)]
struct DashSample {
    boost: bool,
    down: bool,
    walk: bool,
    cap: Option<f64>,
    boost_scale: Option<f64>,
}
impl wind::Sample for DashSample {
    fn walk(&self) -> bool {
        self.walk
    }
    fn cap(&self) -> Option<f64> {
        self.cap
    }
    fn set_tired(&mut self, boost_scale: f64, _jump_scale: f64) {
        self.boost_scale = Some(boost_scale);
    }
    fn set_gasping(&mut self, cap: f64) {
        self.walk = true;
        self.boost = false;
        self.cap = Some(cap);
    }
    fn set_cap(&mut self, cap: f64) {
        self.cap = Some(cap);
    }
}

/// (Crippling) How high the middle of a body not standing is over its
/// place (m), by its posture: kneeling, sitting, dragging itself by the
/// legs, else lying (down, crawling, limp, rolling, rising).
fn down_middle(posture: f64) -> f64 {
    match posture as i64 {
        1 => 0.9,
        2 => 0.7,
        3 => 0.45,
        _ => 0.25,
    }
}
