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

impl World {
    fn tv(&self, key: &str, d: f64) -> f64 {
        self.tuning.get(key).copied().filter(|v| v.is_finite()).unwrap_or(d)
    }

    /// Weapons.armourBurden over what body `id` wears, kept 250 ms
    /// (armourWeight).
    fn armour_weight(&mut self, id: i64, now: f64) -> f64 {
        if let Some(&(at, w)) = self.armour_weights.get(&id) {
            if now - at < 250.0 {
                return w;
            }
        }
        let (plate, mail, cloth) = (self.tv("armour.plate_g", 4600.0) / 1000.0, self.tv("armour.mail_g", 5000.0) / 1000.0, self.tv("armour.cloth_g", 1250.0) / 1000.0);
        let mut sum = 0.0;
        for p in self.armour.get(&id).map_or(&[][..], |v| &v[..]) {
            // (voxel by voxel, in their order, as the page sums them)
            for &m in self.cells.get(&p.item).map_or(&[][..], |v| &v[..]) {
                sum += if m == MAIL { mail } else if m == CLOTH { cloth } else { plate };
            }
        }
        let w = (sum * self.tv("armour.burden_pm", 250.0)) / 1000.0;
        self.armour_weights.insert(id, (now, w));
        w
    }

    /// gearBurden: what body `id` carries off its hands.
    fn gear_burden(&self, id: i64) -> f64 {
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
    pub fn burden_of(&mut self, id: i64, now: f64) -> Burden {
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

    /// Feet.roomOf(): [LIMIT − 0.5, −3, 3, Rack.WALL_Z, zMore].
    pub fn room_of(&self) -> Val {
        let b = self.place.as_ref();
        let limit = b.map_or(12.0, |b| b.half) - 0.6;
        let wall = b.and_then(|b| b.anchor("rack")).map_or(-3.4, |a| a.0[2]);
        num_list(&[limit - 0.5, -3.0, 3.0, wall, b.map_or(0.0, |b| b.z_more)])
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
            n.f.crumpled = locked; // TODO(6e): Down.limp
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
                You {
                    pos: m.state.pos,
                    posture: if standing { super::clone::STANDING as f64 } else { m.pose.posture.as_ref().unwrap().to as f64 },
                    caps: fcaps,
                    id: m.id,
                    yaw: m.pose.yaw,
                    swinging: false, // TODO(6e): fp.swing
                    swing: Val::Null,
                    radius: movement::BODY_RADIUS,
                    chest: None,
                    top: None,
                    centre: None,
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
        let fighter = view::Fighter { id, grasp, swing: None, order: false };
        let truth = {
            let rig_handle = self.motion.as_deref_mut().map_or(0.0, |m| clash_core::ffi::handle(m));
            let mut c = Ctx { arms: self.arms.as_ref(), weps: &self.weps, holds: &self.holds, motion: self.motion.as_deref_mut(), reach: &mut self.reach, rig_handle };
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
            minds::feet_args(&n.minds.feet, &n.minds.mind, &seen, &feet_knobs, now, true, FeetExtra { blade_view: bv, env, room: self.room_of(), stands: Val::Arr(vec![]) })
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
            false.into(), // TODO: atRack (Shellshock has no rack)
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

impl World {
    /// npcThink for the bot at `i`.
    pub fn npc_think(&mut self, i: usize, now: f64) {
        let f = self.think_front(i, now);
        let senses = clash_core::ffi::handle(&mut *self.npcs[i].minds.senses);
        let b = self.think_back(i, &f.seen, now);
        if let Some(log) = self.think_log.as_mut() {
            let front = rec! { "told" => f.told, "first" => f.first.clone(), "senses" => senses, "steer" => f.steer.clone(), "ward" => f.ward.clone(), "pace" => f.pace.clone() };
            log.push(format!("[{},{},{}]", self.frame_no, crate::json::stringify(&front), crate::json::stringify(&b.to_val())));
        }
    }
}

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

    fn you_seen_speed(&self, i: usize) -> f64 {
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
            "gale" => Val::Null, // TODO: windAt (Shellshock has no wind)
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
            "swinging" => n.take.is_some(), "wrapping" => n.wrapping, "locked" => n.f.locked, "struck" => struck,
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
        let Some(gun) = super::gun::held(&self.holds, Some(arms), id) else { return Val::Null };
        let r = self.gun_rounds(id, &gun);
        let kg = super::gun::round_kg(Some(arms), gun.row.get("round"));
        let you_reach = view.get("other").get("reach");
        rec! {
            "guard" => false,
            "gun" => rec! { "item" => gun.item as f64, "weapon" => gun.weapon.as_str(), "hand" => gun.hand as f64, "row" => gun.row.clone() },
            "hands" => super::gun::hands(&self.holds, id, &gun) as f64,
            "loaded" => Val::Arr(r.loaded.iter().map(|q| q.round).filter(|q| !self.flying.contains_key(q)).map(|q| Val::Num(q as f64)).collect()),
            "spare" => r.spare.len() as f64,
            "reloadMs" => super::gun::knobs(&self.tuning).reload_ms,
            "recoil" => rec! { "up" => n.recoil.up, "aside" => n.recoil.aside },
            "vel" => num_list(&n.vel),
            "dragC" => super::gun::drag_per_m(&self.bow_knobs(), kg),
            "sees" => self.sees(i, false),
            "youReach" => if you_reach.finite() { you_reach.clone() } else { 1.0.into() },
            "putLine" => format!("put {id} {} feet", if gun.hand != 0 { "right" } else { "left" }).as_str(),
        }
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
            "gale" => Val::Null, // TODO: windAt
            "guard" => false,
            "bow" => super::gun::bow_held(&self.holds, Some(arms), id).is_some(),
            "winding" => Val::Null, // TODO(6e): throwWinds
            "mine" => rec! { "right" => hd(1), "left" => hd(0) },
            "stowed" => st.and_then(|s| s.weapon.as_deref()).map_or(Val::Null, |w| rec! { "weapon" => w, "shape" => shape(w) }),
            "throwK" => throw_k,
            "muscle" => self.figures.get(&id).map_or(1000.0, |f| f.muscle as f64),
            "wind" => n.wind.wind, "sees" => self.sees(i, true),
            "swinging" => n.take.is_some(), "wrapping" => n.wrapping, "locked" => n.f.locked, "struck" => n.hit_at > n.thrower_seen_at,
            "pulling" => n.minds.arch.get("pull").truthy(), "shield" => self.shield_held(id),
            "incoming" => false, // TODO(6e): hurled things in flight
            "bowThrow" => bow_throw,
        }
    }

    /// The back of npcThink's arguments.
    pub fn think_back(&mut self, i: usize, seen: &Val, now: f64) -> Back {
        let id = self.npcs[i].id;
        let caps = self.npcs[i].caps.as_ref().map(|c| c.caps);
        let on_feet = true; // TODO(6e): downOf(id).state < Down.LIMP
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
        }
        let b = self.place.as_ref();
        let limit = b.map_or(12.0, |b| b.half) - 1.5;
        let zm = b.map_or(0.0, |b| b.z_more);
        let mk = self.knobs.mind.clone();
        // Mend
        let mend = if true /* TODO(6e): fighting && !cb.f.swing */ {
            let hands = caps.map_or(2.0, |c| (if c & 1 != 0 { 1.0 } else { 0.0 }) + (if c & 2 != 0 { 1.0 } else { 0.0 }));
            let n = &self.npcs[i];
            let struck = n.hit_at > n.mend_seen_at || n.struck_at > n.mend_seen_at;
            let tv = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).map_or(d, |v| v / 1000.0);
            let wrap_ms = { let ms = tv("bandage.wrap_ms", 2500.0); let one = tv("bandage.one_hand_pm", 1600.0); if hands >= 2.0 { ms } else { ms * one / 1000.0 } };
            let woozy = self.blood.get(&id).map_or(0.0, |b| {
                // TODO(6e): Pain.surging
                let pm = b.pm as f64;
                if b.undead || pm >= 600.0 { 0.0 } else { js::min(1.0, js::max(0.0, (600.0 - pm) / 350.0)) }
            });
            let ctx = rec! {
                "wounds" => Val::Arr(self.wounds.iter().filter(|(_, w)| w.body == id).map(|(_, w)| wound_val(w)).collect()),
                "rolls" => self.held_rest.belts.get(&id).map_or(0.0, |b| b.len() as f64),
                "hands" => hands, "woozy" => woozy, "wrapMs" => wrap_ms, "struck" => struck, "force" => n.wrap_asked,
                "down" => n.f.locked, // TODO(6e): Down.allows(state, "wrap")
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
        let gctx = if asks { self.gunner_ctx(i, seen) } else { Val::Null };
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
                "shovedMe" => f64::INFINITY, "shovedYou" => f64::INFINITY, // TODO(6e): shovedAt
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
        Back { retches, mend, archer, gunner, thrower, brink, asks, on_feet }
    }
}


impl Back {
    /// The record npcThink hands Core.think (as dumped).
    pub fn to_val(&self) -> Val {
        rec! {
            "retches" => self.retches, "dress" => Val::Null, "gear" => Val::Null, "mend" => self.mend.clone(), "archer" => self.archer.clone(), "gunner" => self.gunner.clone(),
            "thrower" => Val::Arr(self.thrower.to_vec()), "weather" => Val::Null, "brink" => self.brink.clone(), "hazard" => Val::Null, "kit" => Val::Null,
            "flight" => Val::Arr(vec![Val::Null, Val::Null]), "world" => Val::Null,
        }
    }
}
