//! The knobs main.js keeps from the tuning frame (its `tuning` handler,
//! main.js 5293), those the bots' frame reads: `mindKnobs` (a record, as
//! the minds take it), `windKnobs`, `crouchKnobs`, `sight`, `cloneKnobs`.

use std::collections::HashMap;

use clash_core::js;
use clash_core::val::Val;

use super::wind;

#[derive(Debug, Clone, Copy)]
pub struct Crouch {
    pub drop: f64,
    pub speed: f64,
    pub ms: f64,
}
impl Default for Crouch {
    fn default() -> Crouch {
        Crouch { drop: 0.3, speed: 0.8, ms: 150.0 }
    }
}
impl Crouch {
    pub fn knob(&mut self, key: &str, value: f64) -> bool {
        let (slot, per) = match key {
            "crouch.drop_mm" => (&mut self.drop, 1000.0),
            "crouch.speed_mm_s" => (&mut self.speed, 1e6),
            "crouch.ms" => (&mut self.ms, 1000.0),
            _ => return false,
        };
        let v = value / per;
        if v.is_finite() {
            *slot = js::max(0.0, v);
        }
        true
    }
}

pub struct Knobs {
    /// `mindKnobs`.
    pub mind: Val,
    pub wind: wind::Knobs,
    pub crouch: Crouch,
    /// `sight` (Sight.DEFAULTS until told), by knob name.
    pub sight: HashMap<String, f64>,
    /// `cloneKnobs`: { evade, range }.
    pub evade: bool,
    pub evade_range: f64,
    /// `cloneRunSpeed` (none until told), `regearMs`, `dashDropM`.
    pub clone_run_speed: Option<f64>,
    pub regear_ms: Option<f64>,
    pub dash_drop_m: Option<f64>,
    /// `parryWindowMs`, `parryRestMs`, `raiseMs`, `guardWeights`.
    pub parry_window_ms: f64,
    pub parry_rest_ms: f64,
    pub raise_ms: f64,
    pub raise_g: Option<f64>,
    pub walk_g: Option<f64>,
}

impl Default for Knobs {
    fn default() -> Knobs {
        let w = wind::Knobs::default();
        let mut mind = Val::obj();
        for (k, v) in [("light", 0.6), ("heavy", 0.25), ("charged", 0.15), ("pauseMin", 600.0), ("pauseMax", 1200.0), ("chargeMs", 900.0), ("walk", 2.8), ("cloneRest", w.clone_rest), ("cloneReady", w.clone_ready)] {
            mind.set(k, v.into());
        }
        Knobs { mind, wind: w, crouch: Crouch::default(), sight: HashMap::new(), evade: true, evade_range: 1.8, clone_run_speed: None, regear_ms: None, dash_drop_m: None, parry_window_ms: 240.0, parry_rest_ms: 300.0, raise_ms: super::guard::RAISE_MS, raise_g: None, walk_g: None }
    }
}

impl Knobs {
    /// `mindKnobs[key]` as a number.
    pub fn m(&self, key: &str) -> f64 {
        self.mind.get(key).num()
    }

    /// One tuning value (×1000 as the frame has it), where the bots' frame
    /// reads it. TODO: the drawing's knobs and the rest as their users come.
    pub fn tuning(&mut self, key: &str, value: f64) {
        let mk = &mut self.mind;
        let max0 = |v: f64| js::max(0.0, v);
        match key {
            "strike.charge_ms" => mk.set("chargeMs", js::max(1.0, value / 1000.0).into()),
            "clone.evade" => self.evade = value > 0.0,
            "clone.evade_range_mm" => self.evade_range = max0(value / 1e6),
            "clone.light" | "clone.heavy" | "clone.charged" => mk.set(&key[6..], max0(value / 1000.0).into()),
            "clone.pause_min_ms" => mk.set("pauseMin", max0(value / 1000.0).into()),
            "clone.pause_max_ms" => mk.set("pauseMax", max0(value / 1000.0).into()),
            "clone.walk_mm_s" => mk.set("walk", max0(value / 1e6).into()),
            "clone.mind" => mk.set("mind", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.skill" => mk.set("skill", (value / 1000.0).into()),
            "clone.bold_pm" => mk.set("bold", (value / 1000.0).into()),
            "clone.fear_pm" => mk.set("fear", (value / 1000.0).into()),
            "clone.flee_mm" => mk.set("fleeRun", max0(value / 1000.0).into()),
            "clone.senses" => mk.set("senses", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.react_pm" => mk.set("react", max0(value / 1000.0).into()),
            "clone.eye_out_deg" => mk.set("eyeOut", (max0(value / 1000.0) * std::f64::consts::PI / 180.0).into()),
            "clone.eye_in_deg" => mk.set("eyeIn", (max0(value / 1000.0) * std::f64::consts::PI / 180.0).into()),
            "clone.memory_ms" => mk.set("memoryMs", max0(value / 1000.0).into()),
            "clone.hear_pm" => mk.set("hear", max0(value / 1000.0).into()),
            "clone.blade" => mk.set("blade", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.read_pm" => mk.set("read", max0(value / 1000.0).into()),
            "clone.guard" => mk.set("guard", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.parry_pm" => mk.set("parry", max0(value / 1000.0).into()),
            "clone.pace" => mk.set("pace", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.run_mm_s" => self.clone_run_speed = Some(max0(value / 1e6)),
            "clone.gear" => mk.set("gear", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.regear_ms" => self.regear_ms = Some(max0(value)),
            "clone.armour" => mk.set("armour", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "clone.unfit_pm" => mk.set("unfitPm", js::max(0.0, js::min(1000.0, value)).into()),
            "gear.pick_margin_pm" => mk.set("pickMargin", (max0(value) / 1000.0).into()),
            "gear.follow_ms" => mk.set("followMs", max0(value).into()),
            "clone.stand" => mk.set("stand", (if value > 0.0 { 1.0 } else { 0.0 }).into()),
            "parry.window_ms" => self.parry_window_ms = max0(value / 1000.0),
            "parry.rest_ms" => self.parry_rest_ms = max0(value / 1000.0),
            "guard.raise_ms" => self.raise_ms = max0(value / 1000.0),
            "guard.raise_g" => self.raise_g = Some(max0(value)),
            "guard.walk_g" => self.walk_g = Some(max0(value)),
            "dash.drop_mm" => self.dash_drop_m = Some(max0(value / 1000.0)),
            _ if key.starts_with("sight.") => {
                let v = value / 1000.0;
                self.sight.insert(key[6..].to_string(), v);
                if key == "sight.seen_pm" {
                    mk.set("seenAt", v.into());
                }
            }
            _ if key.starts_with("crouch.") => {
                self.crouch.knob(key, value);
            }
            _ if key.starts_with("wind.") => {
                self.wind.knob(key, value);
                mk.set("cloneRest", self.wind.clone_rest.into());
                mk.set("cloneReady", self.wind.clone_ready.into());
            }
            _ => {}
        }
    }
}
