//! pain.js: each body's pain and adrenaline from the server's `pain`
//! frame. Line for line with the JavaScript (no shake or strain: the
//! page's view and sound).

use clash_core::{js, vmath};
use std::collections::HashMap;

/// Pain.knobs(values), natural units.
#[derive(Debug, Clone, Copy)]
pub struct Knobs {
    pub fade_ms: f64,
    pub threshold: f64,
    pub span: f64,
    pub recovery_pm: f64,
    pub boost_pm: f64,
}
impl Knobs {
    pub fn of(t: &HashMap<String, f64>) -> Knobs {
        let v = |k: &str, d: f64| t.get(k).copied().filter(|x| x.is_finite()).map_or(d, |x| x / 1000.0);
        Knobs { fade_ms: v("pain.fade_ms", 8000.0), threshold: v("pain.threshold", 300.0), span: v("pain.wear_span", 600.0), recovery_pm: v("pain.recovery_pm", 500.0), boost_pm: v("adren.boost_pm", 150.0) }
    }
}

#[derive(Debug, Clone, Copy)]
struct Rec {
    pain: f64,
    at: f64,
    grit: f64,
    flinch_until: f64,
    surge_until: f64,
    crash_until: f64,
}

/// Pain.create()
#[derive(Debug, Clone, Default)]
pub struct State {
    bodies: HashMap<i64, Rec>,
    /// the bodies newly flinched, in the order they came (a Set)
    flinched: Vec<i64>,
    /// the surges whose crash was taken (body, surgeUntil)
    crashed: std::collections::HashSet<(i64, u64)>,
}

impl State {
    /// Pain.take(state, rows, now)
    pub fn take(&mut self, rows: &std::collections::BTreeMap<i64, crate::net::Pain>, now: f64) {
        for (&body, r) in rows {
            let was = self.bodies.get(&body).copied();
            let rec = Rec { pain: r.pain as f64, at: now, grit: r.grit as f64, flinch_until: now + r.flinch_ms as f64, surge_until: now + r.surge_ms as f64, crash_until: now + (r.surge_ms + r.crash_ms) as f64 };
            if r.flinch_ms > 0 && was.is_none_or(|w| rec.flinch_until > w.flinch_until + 50.0) && !self.flinched.contains(&body) {
                self.flinched.push(body);
            }
            self.bodies.insert(body, rec);
        }
    }
    pub fn level(&self, body: i64, now: f64, k: &Knobs) -> f64 {
        let Some(r) = self.bodies.get(&body) else { return 0.0 };
        if k.fade_ms > 0.0 { r.pain * vmath::pow(0.5, js::max(0.0, now - r.at) / k.fade_ms) } else { r.pain }
    }
    pub fn surging(&self, body: i64, now: f64) -> bool {
        self.bodies.get(&body).is_some_and(|r| now < r.surge_until)
    }
    /// Pain.wear: 0..1 past grit's threshold (0 surging).
    pub fn wear(&self, body: i64, now: f64, k: &Knobs) -> f64 {
        let Some(r) = self.bodies.get(&body) else { return 0.0 };
        if self.surging(body, now) {
            return 0.0;
        }
        let threshold = (k.threshold * if r.grit != 0.0 { r.grit } else { 1000.0 }) / 1000.0;
        js::min(1.0, js::max(0.0, (self.level(body, now, k) - threshold) / js::max(1.0, k.span)))
    }
    /// Pain.crashing: past its surge, crashing.
    pub fn crashing(&self, body: i64, now: f64) -> bool {
        self.bodies.get(&body).is_some_and(|r| now >= r.surge_until && now < r.crash_until)
    }
    /// Pain.crashes: the bodies whose surge's crash starts now (each once).
    pub fn crashes(&mut self, now: f64) -> Vec<i64> {
        let mut out = Vec::new();
        for (&body, r) in &self.bodies {
            if now >= r.surge_until && now < r.crash_until && r.surge_until > r.at && self.crashed.insert((body, r.surge_until.to_bits())) {
                out.push(body);
            }
        }
        out
    }
    /// Pain.flinches: the bodies newly flinched since the last call.
    pub fn flinches(&mut self) -> Vec<i64> {
        std::mem::take(&mut self.flinched)
    }
    /// Pain.pace: a step's pace while surging.
    pub fn pace(&self, body: i64, now: f64, k: &Knobs) -> f64 {
        if self.surging(body, now) { 1.0 + k.boost_pm / 1000.0 } else { 1.0 }
    }
}
