//! The clone's gear (gear.js's args and its kit's questions, main.js's
//! gearCtx): what each hand holds, what is stowed, the rack's filled places
//! it may go to, its trip speed; the core decides (crates/core/src/gear.rs).

use clash_core::js;
use clash_core::val::Val;

use super::view;
use super::weapons;
use super::world::World;
use crate::rec;

/// gear.js's STYLES, by index (the kit's field 0).
const STYLES: [&str; 7] = ["blade", "blade2", "spear", "spear1", "dagger", "fists", "shield"];
const KIT_LINE_MS: f64 = 600.0;
const RACK_KEEP: f64 = 1.5;
/// gear.js's CLONE_BODY (its muscle is body 2's, whoever thinks)
const CLONE_BODY: i64 = 2;

/// What Gear's kit asks of a frame: the weapons by index, and each blade
/// handed out ({ row, style, grip, left }).
#[derive(Default)]
pub struct Kit {
    pub weapons: Vec<String>,
    pub blades: Vec<(Val, String, f64, bool)>,
}

fn num_list(a: &[f64]) -> Val {
    Val::Arr(a.iter().map(|&x| x.into()).collect())
}

impl World {
    /// gearCtx(view, false, now) through Gear.args: the args record and the kit's weapons (None: Gear off).
    pub fn gear_args(&mut self, i: usize, seen: &Val, now: f64) -> Option<(Val, Kit)> {
        let knobs = self.knobs.mind.clone();
        if !(knobs.truthy() && knobs.get("gear").num() > 0.0) || !seen.truthy() || !seen.get("self").truthy() || !seen.get("other").truthy() {
            return None;
        }
        self.arms.as_ref()?;
        let id = self.npcs[i].id;
        let burden = self.burden_of(id, now);
        let arms = self.arms.as_ref()?;
        let n = &self.npcs[i];
        let mut kit = Kit::default();
        let mut wi = |w: &str, kit: &mut Kit| {
            if !kit.weapons.iter().any(|x| x == w) {
                kit.weapons.push(w.to_string());
            }
        };
        let style_of = |row: Option<&Val>| row.map_or(Val::Null, |r| view::style_name(view::style_of(r, None)).into());
        let mut held = |h: i64, kit: &mut Kit| -> Val {
            let Some(e) = self.holds.get(&(id, h)) else { return Val::Null };
            let w = e.weapon.clone().unwrap_or_default();
            wi(&w, kit);
            rec! { "item" => e.item as f64, "weapon" => w.as_str(), "style" => style_of(arms.row(&w)) }
        };
        let right = held(1, &mut kit);
        let left = held(0, &mut kit);
        let (r, l) = (self.holds.get(&(id, 1)), self.holds.get(&(id, 0)));
        let grip = if r.is_some() && l.is_some() && r.map(|x| x.item) == l.map(|x| x.item) { 2.0 } else { 1.0 };
        let hr = &self.held_rest;
        let st = hr.stowed.get(&id).or_else(|| hr.hung.as_ref().and_then(|m| m.get(&id)).and_then(|l| l.iter().find(|(s, _)| *s == 0).or_else(|| l.iter().find(|(s, _)| *s == 1))).map(|(_, x)| x));
        // the rack: its own row (the clone's only), its guns (each pair's second)
        let anchors = self.place.as_ref().map(|b| b.anchors.as_slice());
        let places = super::rack::places(anchors);
        let wall = super::rack::wall_z(anchors);
        let shown = super::rack::shown(&places, &self.rack, &self.holds);
        let clone_bow = 2 * super::rack::ROW + 1;
        let mut rack: Vec<Val> = vec![];
        let pos_of = |p: i64| places.iter().find(|q| q.place == p).map_or(Val::Undef, |q| num_list(&q.pos));
        let entry = |p: i64, item: i64, w: &str, extra: Option<&str>, kit: &mut Kit| -> Val {
            wi(w, kit);
            let pos = pos_of(p);
            let stand = super::rack::stand(&places, wall, p, RACK_KEEP).map_or(Val::Null, |s| num_list(&s));
            let mut o = rec! {
                "place" => p as f64, "item" => item as f64, "weapon" => w, "style" => style_of(arms.row(w)), "pos" => pos,
                "bow" => Val::Undef, "gun" => Val::Undef, "floor" => Val::Undef, "stand" => stand, "reachR" => super::rack::REACH,
            };
            if let Some(k) = extra {
                o.set(k, true.into());
            }
            o
        };
        // (main.js's CLONE is 0 in a deathmatch: no bot goes to its own row)
        if false {
            for &(p, w, item) in &shown {
                if p < super::rack::ROW || p == clone_bow || p == super::rack::LONG_FIRST + 1 || p == super::rack::XBOW_FIRST + 1 {
                    let bow = (p == clone_bow || p == super::rack::LONG_FIRST + 1 || p == super::rack::XBOW_FIRST + 1) && arms.bows.get(w).truthy();
                    rack.push(entry(p, item, w, bow.then_some("bow"), &mut kit));
                }
            }
        }
        if arms.guns.truthy() {
            for &(p, w, item) in &shown {
                if super::rack::is_gun(p) && (p - super::rack::GUN_FIRST) % 2 == 1 && arms.guns.get(w).truthy() {
                    rack.push(entry(p, item, w, Some("gun"), &mut kit));
                }
            }
        }
        // TODO(6e): a bow lying on the floor (throwing, slice 3)
        let wk = &self.knobs.wind;
        let walk = self.knobs.m("walk");
        let run = self.knobs.clone_run_speed.unwrap_or(6.0);
        let trip = burden.step * if super::wind::gasping(&n.wind, now) { walk } else { js::max(walk, run * super::wind::strength(&n.wind, now, wk)) };
        let foe = n.foe.unwrap_or(super::world::GHOST);
        let you = self.holds.get(&(foe, 1)).and_then(|h| h.weapon.clone());
        let tvk = |k: &str, d: f64| self.tuning.get(k).copied().filter(|v| v.is_finite()).unwrap_or(d);
        let (bow_near, bow_far) = (js::max(0.0, tvk("clone.bow_near_mm", 5_000_000.0)) / 1e6, js::max(0.0, tvk("clone.bow_far_mm", 12_000_000.0)) / 1e6);
        // (Place.current() is never the flat room on a server's place)
        let flat = self.place.is_none();
        let mc = &self.move_c;
        let muscle = self.weps.muscle_pm(CLONE_BODY);
        let out = rec! {
            "guard" => false,
            "mine" => rec! { "right" => right, "left" => left },
            "grip" => grip,
            "stowed" => st.and_then(|s| s.weapon.as_deref()).map_or(Val::Null, Val::from),
            "rack" => Val::Arr(rack),
            "weapons" => Val::Arr(kit.weapons.iter().map(|w| Val::from(w.as_str())).collect()),
            "speed" => trip,
            "youSpeed" => self.you_seen_speed(i),
            "you" => you.as_deref().map_or(Val::Null, Val::from),
            "swinging" => false, // TODO(6e): !!cb.f.swing (swings)
            "pending" => n.take.is_some() || now - n.kit_line_at < KIT_LINE_MS,
            "regearMs" => self.knobs.regear_ms.unwrap_or(20000.0),
            "pushy" => n.pushy,
            "walkIn" => !flat,
            "bowHeld" => super::gun::bow_held(&self.holds, Some(arms), id).is_some() || super::gun::held(&self.holds, Some(arms), id).is_some(),
            "youBow" => super::gun::bow_held(&self.holds, Some(arms), foe).is_some(),
            "bowNear" => bow_near, "bowFar" => bow_far,
            "muscle" => muscle, "feet" => true,
            "run" => mc.sv_maxspeed, "walk" => mc.sv_maxspeed * mc.WALK, "gunNear" => 3.0,
        };
        let me = seen.get("self");
        let yo = seen.get("other");
        let look = yo.get("look");
        let hands = yo.get("hands");
        let view_of = rec! {
            "self" => rec! { "pos" => me.get("pos").clone(), "radius" => me.get("radius").clone(), "reach" => me.get("reach").clone() },
            "other" => rec! {
                "pos" => yo.get("pos").clone(), "radius" => yo.get("radius").clone(), "reach" => yo.get("reach").clone(), "down" => yo.get("down").clone(),
                "look" => super::minds::and(look, |l| rec! { "guard" => l.get("guard").clone(), "opened" => l.get("opened").clone(), "suit" => l.get("suit").clone() }),
                "hands" => super::minds::and(hands, |h| rec! { "shield" => h.get("shield").clone(), "family" => h.get("family").clone(), "plate" => h.get("plate").clone(), "hand" => h.get("hand").clone() }),
            },
        };
        let args = Val::Arr(vec![self.npcs[i].minds.kit.clone(), view_of, Val::Null, out, knobs, now.into(), true.into()]);
        // (the core asks each kit weapon's row key: keep them first)
        for w in &kit.weapons {
            if let Some(row) = self.arms.as_ref().and_then(|a| a.row(w)).cloned() {
                self.reach.key_of(&row);
            }
        }
        Some((args, kit))
    }

    /// The kit's blade(w, hand, grip): a blade handed out (its index), or −1.
    pub fn kit_blade(&self, kit: &mut Kit, w: f64, h: f64, g: f64) -> f64 {
        let Some(name) = kit.weapons.get(w as usize) else { return -1.0 };
        let Some(row) = self.arms.as_ref().and_then(|a| a.row(name)) else { return -1.0 };
        if self.motion.is_none() {
            return -1.0;
        }
        let style = view::style_name(view::style_of(row, Some(g))).to_string();
        kit.blades.push((row.clone(), style, g, h == 0.0));
        (kit.blades.len() - 1) as f64
    }

    /// The kit's field(b, f): 0 its style's index, 1 its row's key, 2 the rig, 3 its head.
    pub fn kit_field(&self, kit: &Kit, b: f64, f: f64, rig: f64) -> f64 {
        let Some((row, style, ..)) = kit.blades.get(b as usize) else { return f64::NAN };
        match f as i64 {
            0 => STYLES.iter().position(|s| s == style).map_or(-1.0, |p| p as f64),
            1 => self.reach.known_key(row).map_or(-1.0, |k| k as f64),
            2 => rig,
            _ => {
                let zs = weapons::zones(row);
                match zs.last().and_then(|z| z.get("contact").str()) {
                    Some("blunt") => 1.0,
                    Some("piercing") => 2.0,
                    Some("edged") | None => 0.0,
                    _ => 3.0,
                }
            }
        }
    }

    /// The kit's grips(w): 1 for one hand, 2 for two, as bits.
    pub fn kit_grips(&self, kit: &Kit, id: i64, w: f64) -> f64 {
        let (Some(name), Some(arms)) = (kit.weapons.get(w as usize), self.arms.as_ref()) else { return 0.0 };
        let gs = weapons::grips(arms, &self.weps, name, Some(id));
        (if gs.contains(&1) { 1.0 } else { 0.0 }) + (if gs.contains(&2) { 2.0 } else { 0.0 })
    }

    /// The kit's reach(w, hand, grip): Bout.reach.
    pub fn kit_reach(&mut self, kit: &Kit, w: f64, h: f64, g: f64) -> f64 {
        let Some(name) = kit.weapons.get(w as usize) else { return 0.0 };
        let Some(row) = self.arms.as_ref().and_then(|a| a.row(name)).cloned() else { return 0.0 };
        let Some(m) = self.motion.as_deref_mut() else { return 0.0 };
        let st = view::style_of(&row, Some(g));
        self.reach.reach(m, &row, st, g as u8, h == 0.0)
    }
}
