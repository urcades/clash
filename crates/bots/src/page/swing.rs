//! The bots' swings: main.js's stepSwing, cloneSwing, holdClock,
//! lockSwing, stepBackFrame and the npcThink part that gives its mind's
//! attack as an order; bout.js's give, begin, input, fitPlan and
//! fitReach; attack.js's step, keeps and canSwing. Line for line.

use super::npc::{Order, StepBack, Swung};
use super::world::World;
use clash_core::attack::{self, Def, Move, Opts, Stage, Style};
use clash_core::blade;
use clash_core::js;
use clash_core::val::Val;
use std::collections::HashMap;

/// main.js's `charging`: a held swing's charge.
const CHARGE_MS: f64 = 900.0;
const QUICKEN: f64 = 0.25;
/// Bout's fit: FIT_SAMPLES, FIT_PITCH.
const FIT_SAMPLES: usize = 24;
const FIT_PITCH: f64 = 0.05;

/// fitReaches: per row key and swing, { reach, u } (None: none).
#[derive(Default)]
pub struct Caches {
    fit: HashMap<String, Option<(f64, f64)>>,
}

/// Bout.fitKnobs(tuningValues).
pub struct FitKnobs {
    on: bool,
    at_pm: f64,
    ahead_m: f64,
    back_m: f64,
    cone_deg: f64,
    near_m: f64,
    step_m: f64,
    step_min_m: f64,
    step_delay_ms: f64,
    step_closing_m: f64,
}

impl FitKnobs {
    pub fn of(t: &HashMap<String, f64>) -> FitKnobs {
        let v = |k: &str, d: f64| t.get(k).copied().filter(|x| x.is_finite()).map_or(d, |x| x / 1000.0);
        FitKnobs {
            on: v("swing.fit", 1.0) > 0.0,
            at_pm: v("swing.fit_at_pm", 500.0),
            ahead_m: v("swing.fit_ahead_mm", 300.0) / 1000.0,
            back_m: v("swing.fit_back_mm", 300.0) / 1000.0,
            cone_deg: v("swing.fit_cone_deg", 45.0),
            near_m: v("swing.fit_near_mm", 500.0) / 1000.0,
            step_m: v("swing.step_mm", 250.0) / 1000.0,
            step_min_m: v("swing.step_min_mm", 30.0) / 1000.0,
            step_delay_ms: v("swing.step_delay_ms", 0.0),
            step_closing_m: v("swing.step_closing_mm_s", 500.0) / 1000.0,
        }
    }
}

/// Bout.fitPlan's answer.
struct Plan {
    shift: f64,
    step: f64,
    plant: bool,
    away: Option<[f64; 2]>,
}
const NO_PLAN: Plan = Plan { shift: 0.0, step: 0.0, plant: false, away: None };

/// Attack.canSwing(weapon, kind, grasp, hand, grip, variant).
fn can_swing(row: &attack::Row, grasp: (bool, bool), left: bool, grip: u8, variant: &str) -> bool {
    let fists = attack::style(Some(row), None) == Style::Fists;
    if variant == "stomp" && fists {
        return true;
    }
    if fists {
        return grasp.0 || grasp.1;
    }
    if grip == 2 || (grip != 1 && row.hands >= 2.0) {
        return grasp.0 && grasp.1;
    }
    if left { grasp.0 } else { grasp.1 }
}

/// Crouch.dropFor(variant, drop).
fn drop_for(variant: &str, drop: f64) -> f64 {
    const BLOW_DROP: f64 = 0.45;
    const STOMP_DROP: f64 = 0.1;
    if blade::sinks(variant) {
        js::max(BLOW_DROP, drop)
    } else if variant == "stomp" {
        STOMP_DROP
    } else {
        drop
    }
}

/// Attack.keeps(swing, t).
fn keeps(s: &attack::Swing, t: f64) -> bool {
    if s.held {
        return false;
    }
    matches!(attack::phase(s, t).stage, Stage::Active | Stage::Recover)
}

impl World {
    /// npcThink's order of its mind's attack (Bout.give), the gates
    /// around it already checked by the caller but the order's own.
    pub fn npc_give(&mut self, i: usize, now: f64, a: &Val) {
        let id = self.npcs[i].id;
        let kind = a.get("kind").str().unwrap_or("light").to_string();
        let hand = if a.get("hand").is("left") { Some(true) } else if a.get("hand").is("right") { Some(false) } else { None };
        let grasp = self.npcs[i].f.grasp;
        let Some((held, _)) = self.pressed_of(id, &kind, self.hand_for(id, hand), grasp) else { return };
        // (a charge is held past the windup, stretched when tired (R6))
        let wk = self.knobs.wind.clone();
        let strength = super::wind::strength(&self.npcs[i].wind, now, &wk);
        let windup = held.def.get("windup_ms");
        let windup = if windup.is_undef() { f64::NAN } else { windup.num() };
        let windup = super::wind::windup_ms(windup, strength, &wk).unwrap_or(windup);
        let hold_ms = clash_core::mind::charge_hold(held.def.truthy(), windup, js::or0(a.get("holdMs").num()));
        let f = &mut self.npcs[i].f;
        if f.swing.is_some() || f.order.is_some() {
            return;
        }
        let mv = a.get("move");
        f.order = Some(Order {
            kind,
            hold_until: now + hold_ms,
            height: a.get("height").num(),
            hand,
            mv: if mv.truthy() { Some((js::or0(mv.get("fwd").num()), js::or0(mv.get("side").num()))) } else { None },
            pressed: false,
        });
    }

    /// cloneHandFor(hand): the hand its swing is asked of, only while it
    /// holds a weapon that is not the gloves (Some(true): the left).
    pub fn hand_for(&self, id: i64, hand: Option<bool>) -> Option<bool> {
        if self.wears(id) {
            return None;
        }
        let (_, left) = super::view::clone_weapon(&self.holds, id, self.arms.as_ref())?;
        Some(hand.unwrap_or(left))
    }

    /// Weapons.pressed: the swing and the hands it may use.
    fn pressed_of(&self, id: i64, kind: &str, hand: Option<bool>, grasp: (bool, bool)) -> Option<(super::weapons::Swing, (bool, bool))> {
        let arms = self.arms.as_ref()?;
        if self.wears(id) {
            let s = super::weapons::swing_for(arms, &self.weps, &self.holds, id, kind, None, None)?;
            let g = match hand {
                Some(left) => (left && grasp.0, !left && grasp.1),
                None => grasp,
            };
            return Some((s, g));
        }
        let mut s = match hand {
            Some(left) => super::weapons::swing_for(arms, &self.weps, &self.holds, id, kind, Some(left), Some(grasp)),
            None => super::weapons::swing_for(arms, &self.weps, &self.holds, id, kind, None, None),
        }?;
        if super::weapons::pair(&self.holds, id) {
            s.paired = true;
        }
        Some((s, grasp))
    }

    /// This frame of bot `i`'s swing, from npcThink: holdClock, then
    /// lockSwing or stepSwing on its order (Bout.input), the order let go.
    pub fn npc_swing_frame(&mut self, i: usize, now: f64, prev: f64) {
        if let Some(s) = self.npcs[i].f.swing.as_mut() {
            hold_clock(s, prev, now);
        }
        if self.npcs[i].f.locked {
            self.npcs[i].f.order = None;
            self.lock_swing(i, now);
        } else if self.motion.is_some() {
            self.lose_swing(i, now);
            self.step_swing(i, now);
        }
        let f = &mut self.npcs[i].f;
        if f.order.as_ref().is_some_and(|o| o.pressed && now >= o.hold_until) {
            f.order = None; // (taken and let go)
        }
    }

    /// lockSwing: unsent, it is dropped with its cut; done, it ends; a
    /// sent strike's swing runs to its end (Mortal.dropsSwing).
    pub fn lock_swing(&mut self, i: usize, now: f64) {
        let sent = self.swing_sent(i);
        let f = &mut self.npcs[i].f;
        f.early = None;
        let Some(s) = f.swing.as_ref() else { return };
        if attack::phase(&s.s, now).stage == Stage::Done {
            f.swing = None;
        } else if !sent {
            let dropped = f.swing.take().map(|s| s.id);
            if f.cut.as_ref().is_some_and(|c| Some(c.swing.id) == dropped) {
                self.finish_cut(i, now);
            }
        }
    }

    /// loseSwing: the running swing ends unstruck when what it needs is
    /// gone without the lock (Bout.swingLost by what the server last said
    /// is held and grasps; Mortal.losesSwing), its cut with it.
    fn lose_swing(&mut self, i: usize, now: f64) {
        let Some(sw) = self.npcs[i].f.swing.as_ref() else { return };
        let Some(arms) = self.arms.as_ref() else { return };
        let id = self.npcs[i].id;
        let sent = self.swing_sent(i);
        let stage = attack::phase(&sw.s, now).stage;
        let heard = self.held.holds_waiting.as_ref().unwrap_or(&self.holds);
        let worn = super::weapons::held(heard, id).is_some_and(|h| {
            let row = arms.weapons.get(h.weapon.as_str());
            row.truthy() && attack::style(Some(&attack::Row::from_val(&row)), None) == Style::Fists
        });
        let held = super::weapons::swing_for(arms, &self.weps, heard, id, &sw.kind, if worn { None } else { Some(sw.s.left) }, None);
        let grasp = match self.held.caps.get(&id) {
            Some(e) => (e.caps & 1 == 1, (e.caps >> 1) & 1 == 1),
            None => self.npcs[i].f.grasp,
        };
        let same = held.as_ref().is_some_and(|h| h.weapon == sw.weapon);
        let stomp = sw.s.style == Some(Style::Fists) && sw.s.variant == "stomp";
        let can = stomp || if sw.s.style == Some(Style::Fists) {
            if sw.s.left { grasp.0 } else { grasp.1 }
        } else {
            can_swing(&attack::Row::from_val(&sw.row), grasp, sw.s.left, sw.grip, &sw.kind)
        };
        let loses = !sent && stage != Stage::Done && !(held.is_some() && same && can);
        if loses {
            let dropped = self.npcs[i].f.swing.take().map(|s| s.id);
            if self.npcs[i].f.cut.as_ref().is_some_and(|c| Some(c.swing.id) == dropped) {
                self.finish_cut(i, now);
            }
        }
    }

    /// stepSwing(f, now, Bout.input(f.order, now), cloneSwing).
    fn step_swing(&mut self, i: usize, now: f64) {
        // Bout.input
        let pressed = {
            let f = &mut self.npcs[i].f;
            match f.order.as_mut() {
                Some(o) if !o.pressed => {
                    o.pressed = true;
                    Some(o.kind.clone())
                }
                _ => None,
            }
        };
        let down = |w: &World, kind: &str| w.npcs[i].f.order.as_ref().is_some_and(|o| o.kind == kind && now < o.hold_until);
        // Attack.step (never cancelled)
        let mut swing = self.npcs[i].f.swing.take();
        let mut early = self.npcs[i].f.early.take();
        let mut begun = false;
        if swing.as_ref().is_some_and(|s| attack::phase(&s.s, now).stage == Stage::Done) {
            swing = None;
        }
        if early.as_ref().is_some_and(|k| !down(self, k)) {
            early = None;
        }
        if swing.is_none() {
            if let Some(k) = early.take() {
                swing = self.clone_swing(i, &k, now);
                begun = swing.is_some();
            }
        }
        if let Some(k) = pressed {
            if swing.is_none() {
                swing = self.clone_swing(i, &k, now);
                begun = swing.is_some();
            } else if early.is_none() && keeps(&swing.as_ref().unwrap().s, now) {
                early = Some(k);
            }
        }
        if let Some(s) = swing.as_mut() {
            if s.s.held && !down(self, &s.press) {
                attack::release(&mut s.s, now);
            }
        }
        // (deeper cuts: let go, a swing fits its foe's range; too near for
        // the waist alone, the body plants and steps back)
        if let Some(s) = swing.as_mut() {
            if !s.s.held && s.s.fit.is_none() {
                let k = FitKnobs::of(&self.tuning);
                let ground = !self.npcs[i].walker.air;
                let plan = self.fit_plan(i, s, now, &k, ground);
                attack::fit(&mut s.s, plan.shift);
                self.npcs[i].f.step_back = if plan.plant {
                    Some(StepBack { swing: s.id, m: plan.step, away: plan.away.unwrap_or([0.0, 0.0]), at: now + k.step_delay_ms, planted: false, given: false })
                } else {
                    None
                };
            }
        }
        self.npcs[i].f.swing = swing;
        self.npcs[i].f.early = early;
        if begun {
            // beginCut: its number, its cut
            self.begin_cut(i, now);
        }
        let f = &mut self.npcs[i].f;
        if begun {
            if let Some(sb) = f.step_back.as_mut() {
                // (the plan made above named the swing before its number)
                if sb.swing == 0 {
                    sb.swing = f.seq;
                }
            }
            f.heard = true;
        }
        self.step_back_frame(i, now);
    }

    /// cloneSwing(kind, now): the swing its order begins, or None.
    fn clone_swing(&mut self, i: usize, kind: &str, now: f64) -> Option<Swung> {
        let id = self.npcs[i].id;
        let order = self.npcs[i].f.order.clone()?;
        let grasp0 = self.npcs[i].f.grasp;
        let (held, grasp) = self.pressed_of(id, kind, self.hand_for(id, order.hand), grasp0)?;
        let n = &self.npcs[i];
        if !super::down::allows(n.down.state, if kind == "heavy" { "heavy" } else { "swing" }) {
            return None;
        }
        let (fwd, side) = order.mv.unwrap_or((0.0, 0.0));
        let row = attack::Row::from_val(&held.row);
        let style = attack::style(Some(&row), Some(f64::from(held.grip)));
        let crouched = n.aim_drop > 0.0;
        let variant = attack::variant(&Move { fwd, side, ground: Some(true), crouch: crouched, down: n.down.state == super::down::DOWN, boost: None }, style, kind == "heavy").to_string();
        // Water.slowed (TODO: water), Wind.tired; Pain.tired changes only a
        // `recovery_ms` the swing never reads
        let wk = self.knobs.wind.clone();
        let strength = super::wind::strength(&n.wind, now, &wk);
        let num = |k: &str| {
            let v = held.def.get(k);
            if v.is_undef() { f64::NAN } else { v.num() }
        };
        let windup = num("windup_ms");
        let def = Def { windup_ms: super::wind::windup_ms(windup, strength, &wk).unwrap_or(windup), active_ms: num("active_ms"), recover_ms: num("recover_ms") };
        // Bout.begin: aimed at the order's height (crouched, plus its drop)
        let pk = super::pain::Knobs::of(&self.tuning);
        let shake = if self.pain.wear(id, now, &pk) > 0.0 {
            let w = self.pain.wear(id, now, &pk);
            let rng = self.rng.as_mut().expect("the world's rng");
            (rng.next("cloneAimShake<cloneSwing<?<pressed<Object.step<stepSwing<npcThink<asFoe<drive<frameOnce<frame<?") - 0.5) * 0.3 * js::min(1.0, w)
        } else {
            0.0
        };
        let n = &self.npcs[i];
        let height = order.height + shake + if crouched { drop_for(&variant, n.aim_drop) } else { 0.0 };
        let feet = n.state.pos[1];
        if n.f.crumpled || !can_swing(&row, grasp, held.left, held.grip, &variant) {
            return None;
        }
        // Overhead.beginSwing
        let mut s = attack::start(&def, kind == "heavy", &variant, now, Some(0.0), Some(feet), Some((CHARGE_MS, QUICKEN)));
        attack::wield(&mut s, Some(&row), &Opts { left: held.left, grasp: Some(grasp), grip: Some(f64::from(held.grip)), one_arm: held.one_arm, paired: held.paired });
        let key = self.reach.key_of(&held.row);
        let m = self.motion.as_mut()?;
        m.attack();
        let clash_core::motion::Motion { rig, attack: c, .. } = &mut **m;
        let c = c.as_mut().unwrap();
        let st = c.stances.clone();
        let pitch = c.aim_pitch(rig, &st, key, &row, &s, height);
        if pitch.is_finite() {
            s.pitch = pitch;
        }
        let wpm = held.def.get("wind_pm");
        Some(Swung {
            s,
            press: kind.to_string(),
            kind: kind.to_string(),
            weapon: held.weapon.clone(),
            row: held.row.clone(),
            grip: held.grip,
            attack: held.attack.clone(),
            wind_pm: if held.def.truthy() && matches!(wpm, Val::Num(_)) { Some(wpm.num()) } else { None },
            item: held.item,
            model: if held.bare { None } else { Some(held.weapon.clone()) },
            id: 0,
            pause: None,
        })
    }

    /// Bout.fitReach(rig, swing, atPm): the swing's own range { reach, u }.
    fn fit_reach(&mut self, s: &Swung, at_pm: f64) -> Option<(f64, f64)> {
        let row = attack::Row::from_val(&s.row);
        let pitch = js::round(s.s.pitch / FIT_PITCH) * FIT_PITCH;
        let rk = self.reach.key_of(&s.row);
        let key = format!("{rk}|{:?}|{}|{}|{}|{}|{:.2}|{}", s.s.style, s.grip, s.s.left, s.s.heavy, s.s.variant, pitch, at_pm);
        if let Some(r) = self.swing_caches.fit.get(&key) {
            return *r;
        }
        let mut copy = s.s.clone();
        copy.pitch = pitch;
        copy.fit = None;
        copy.fit_ease = false;
        copy.stopped_at = None;
        let m = self.motion.as_mut()?;
        m.attack();
        let clash_core::motion::Motion { rig, attack: c, .. } = &mut **m;
        let c = c.as_mut().unwrap();
        let st = c.stances.clone();
        let at = at_pm / 1000.0;
        let mut out: Option<(f64, f64)> = None;
        for (i, (b, t)) in c.path(rig, &clash_core::rig::Root::default(), &st.t1, &row, &copy, 0.0, FIT_SAMPLES).iter().enumerate() {
            let fwd = -(b[2] + (t[2] - b[2]) * at);
            if out.is_none_or(|o| fwd > o.0) {
                out = Some((fwd, i as f64 / (FIT_SAMPLES - 1) as f64));
            }
        }
        self.swing_caches.fit.insert(key, out);
        out
    }

    /// Bout.fitPlan(rig, f, foeOf(f), swing, now, k, grounded).
    fn fit_plan(&mut self, i: usize, s: &Swung, now: f64, k: &FitKnobs, grounded: bool) -> Plan {
        let f = &self.npcs[i].f;
        if !k.on || s.s.held || !attack::fits(&s.s) {
            return NO_PLAN;
        }
        let Some(foe) = self.npc(f.other) else { return NO_PLAN };
        let (Some(p), Some(q)) = (f.position, foe.f.position) else { return NO_PLAN };
        let (v, w) = (f.velocity, foe.f.velocity);
        let yaw = self.npcs[i].root.yaw;
        let (dx, dz) = (q[0] - p[0], q[2] - p[2]);
        let d = js::hypot(dx, dz);
        if !(d > 0.0) {
            return NO_PLAN;
        }
        let front = [-js::sin(yaw), -js::cos(yaw)];
        if (front[0] * dx + front[1] * dz) / d < js::cos((k.cone_deg * std::f64::consts::PI) / 180.0) {
            return NO_PLAN;
        }
        let Some(own) = self.fit_reach(s, k.at_pm) else { return NO_PLAN };
        let mine = (v[0] * dx + v[2] * dz) / d;
        let theirs = -(w[0] * dx + w[2] * dz) / d;
        let when = js::max(0.0, s.s.t0 + s.s.windup + s.s.hold_ms + own.1 * s.s.active - now) / 1000.0;
        let shift = js::max(k.near_m, d - (mine + theirs) * when) - own.0;
        if shift > k.ahead_m {
            return NO_PLAN;
        }
        let range = self.motion.as_mut().map(|m| m.attack().fit_range(&s.s)).flatten();
        let back = js::max(-k.back_m, range.map_or(-k.back_m, |r| r[0]));
        if shift >= back || !grounded || !(k.step_m > 0.0) {
            return Plan { shift: js::max(-k.back_m, shift), ..NO_PLAN };
        }
        let planted = js::max(k.near_m, d - theirs * when) - own.0;
        let away = [-dx / d, -dz / d];
        if planted > k.ahead_m {
            return Plan { shift: js::max(-k.back_m, shift), ..NO_PLAN };
        }
        let need = back - planted;
        let step = if need > k.step_min_m && mine >= k.step_closing_m { js::min(k.step_m, need) } else { 0.0 };
        Plan { shift: js::max(-k.back_m, js::min(k.ahead_m, planted + step)), step, plant: true, away: Some(away) }
    }

    /// stepBackFrame(f, now): its feet planted, then its push back.
    fn step_back_frame(&mut self, i: usize, now: f64) {
        let push_drag = self.move_c.PUSH_DRAG;
        let n = &mut self.npcs[i];
        let Some(sb) = n.f.step_back.as_mut() else { return };
        let stage = match n.f.swing.as_ref() {
            Some(s) if s.id == sb.swing => attack::phase(&s.s, now).stage,
            _ => Stage::Done,
        };
        if !matches!(stage, Stage::Windup | Stage::Hold | Stage::Active) || n.puppet {
            n.f.step_back = None;
            return;
        }
        if !sb.planted {
            sb.planted = true;
            n.state.v = 0.0;
        }
        if !sb.given && now >= sb.at {
            sb.given = true;
            if sb.m > 0.0 && !n.walker.air {
                let sp = (2.0 * js::max(0.1, push_drag) * sb.m).sqrt();
                super::movement::shove(&mut n.walker.shove, [sb.away[0] * sp, sb.away[1] * sp]);
            }
        }
    }

    /// The bots' swing over at the end of npcThink: Gear.blow, Mind.swung,
    /// and its wind paid (Wind.swung): (holding, swinging).
    pub fn npc_swung(&mut self, i: usize, now: f64) -> (bool, bool) {
        let wk = self.knobs.wind.clone();
        let n = &mut self.npcs[i];
        let (holding, swinging) = match n.f.swing.as_ref() {
            Some(s) => {
                let stage = attack::phase(&s.s, now).stage;
                if n.swing_paid != Some(s.id) && matches!(stage, Stage::Active | Stage::Recover | Stage::Done) {
                    n.swing_paid = Some(s.id);
                    let style = super::view::style_name(s.s.style.unwrap_or(Style::Blade));
                    let cost = super::wind::swing_cost(&super::wind::SwingCostOf { kind: &s.kind, charge: s.s.charge, wind_pm: s.wind_pm, style, variant: &s.s.variant }, &wk);
                    super::wind::spend(&mut n.wind, cost, now, &wk, false);
                }
                (stage == Stage::Hold, stage != Stage::Hold && stage != Stage::Done)
            }
            None => (false, false),
        };
        (holding, swinging)
    }

    /// A swing of its mind's over (recovered or dropped): Gear.blow, then
    /// Mind.swung (its pause from then).
    pub fn npc_mind_swung(&mut self, i: usize, now: f64, last: Option<(f64, f64)>) {
        let cur = self.npcs[i].f.swing.as_ref().map(|s| s.id);
        let n = &mut self.npcs[i];
        if n.mind_swing.is_some() && cur != n.mind_swing {
            let result = if n.kit_stopped { "guarded" } else { "landed" };
            clash_core::gear::blow(&mut n.minds.kit, result);
            n.kit_stopped = false;
            if let Some((end, recover)) = last {
                let mk = self.knobs.mind.clone();
                let rng = self.rng.as_mut().expect("the world's rng");
                let mut draw = || rng.next(super::think::RNG_KEY);
                let n = &mut self.npcs[i];
                n.minds.mind.next_at = clash_core::mind::swung(js::min(now, end + recover), mk.get("pauseMin").num(), mk.get("pauseMax").num(), &mut draw);
            }
        }
        self.npcs[i].mind_swing = cur;
    }
}

/// holdClock(s, prev, now): a hit-pause's part of this frame moves its start on.
fn hold_clock(s: &mut Swung, prev: f64, now: f64) {
    let Some((from, until)) = s.pause else { return };
    let paused = js::min(now, until) - js::max(prev, from);
    if paused > 0.0 {
        s.s.t0 += paused;
    }
    if now >= until {
        s.pause = None;
    }
}

impl World {
    /// Both fighters placed as the frame left them (Bout.place, every
    /// npc): its velocity from how far it moved over `dt` s, no faster
    /// than it walks now (a jump is none: Bout.velocity).
    pub fn fighters_placed(&mut self, dt: f64) {
        const JUMP_FACTOR: f64 = 2.0;
        let walk = self.knobs.m("walk");
        for n in self.npcs.iter_mut() {
            let cp = n.state.posture;
            let top = if cp == super::clone::STANDING { walk } else { super::clone::SPEEDS.get(cp as usize).copied().unwrap_or(0.0) };
            let pos = n.state.pos;
            n.f.velocity = match n.f.position {
                Some(was) if dt > 0.0 => {
                    let v = [0, 1, 2].map(|k| (pos[k] - was[k]) / dt);
                    let s = js::hypot3(v[0], v[1], v[2]);
                    let most = js::max(0.0, js::or0(top));
                    if !(s > 0.0) || s > JUMP_FACTOR * most {
                        [0.0; 3]
                    } else if s > most {
                        v.map(|x| (x * most) / s)
                    } else {
                        v
                    }
                }
                _ => [0.0; 3],
            };
            n.f.position = Some(pos);
        }
    }
}

/// Crouch.blowWeight(swing, t): how far into a finishing blow it is.
fn blow_weight(s: &attack::Swing, t: f64) -> f64 {
    if !blade::sinks(&s.variant) && s.variant != "stomp" {
        return 0.0;
    }
    let smooth = |u: f64| u * u * (3.0 - 2.0 * u);
    let (w, a, r) = (js::max(1.0, s.windup), js::max(1.0, s.active), js::max(1.0, s.recover));
    let mut e = js::max(0.0, t - s.t0);
    if e < w {
        return smooth(e / w);
    }
    e -= w;
    if s.held || e < s.hold_ms {
        return 1.0;
    }
    e -= s.hold_ms;
    if e < a {
        return 1.0;
    }
    e -= a;
    if e < r { 1.0 - smooth(e / r) } else { 0.0 }
}

/// Crouch.posed(drop, swing, t): the drop posed while `swing` runs.
pub fn crouch_posed(drop: f64, s: Option<&attack::Swing>, t: f64) -> f64 {
    const BLOW_DROP: f64 = 0.45;
    const STOMP_DROP: f64 = 0.1;
    let Some(s) = s else { return drop };
    if s.variant == "stomp" {
        return drop + (STOMP_DROP - drop) * blow_weight(s, t);
    }
    let sink = if blade::sinks(&s.variant) { BLOW_DROP * blow_weight(s, t) } else { 0.0 };
    js::max(drop + heft(s, t), sink)
}
/// Crouch's heft(swing, t): the knees giving under a heavy blow.
fn heft(s: &attack::Swing, t: f64) -> f64 {
    const HEFT: f64 = 0.09;
    if !s.heavy || s.held || matches!(s.style, Some(Style::Shield | Style::Fists)) || s.variant == "ground" || !(s.active > 0.0) {
        return 0.0;
    }
    let smooth = |u: f64| u * u * (3.0 - 2.0 * u);
    let e = t - s.t0 - s.windup - s.hold_ms;
    if !(e > 0.0) {
        return 0.0;
    }
    let (u, r) = (e / s.active, (e - s.active) / js::max(1.0, s.recover));
    HEFT * if u < 1.0 { smooth(js::max(0.0, (u - 0.4) / 0.6)) } else if r < 1.0 { 1.0 - smooth(r) } else { 0.0 }
}

/// `Ward.seen(f.swing, now)`: what can be seen of a running swing (the
/// page's swing record, as far as Ward.seen reads it).
pub fn seen(s: &clash_core::attack::Swing, now: f64) -> Val {
    if !now.is_finite() {
        return Val::Null;
    }
    let mut aim = Val::obj();
    aim.set("pitch", s.pitch.into());
    if let Some(h) = s.height {
        aim.set("height", h.into());
    }
    let mut r = Val::obj();
    r.set("t0", s.t0.into());
    r.set("kind", if s.heavy { "heavy" } else { "light" }.into());
    r.set("variant", s.variant.as_str().into());
    r.set("hand", if s.left { "left" } else { "right" }.into());
    r.set("windup", s.windup.into());
    r.set("active", s.active.into());
    r.set("recover", s.recover.into());
    r.set("held", s.held.into());
    r.set("holdMs", s.hold_ms.into());
    r.set("baseActive", s.base_active.into());
    r.set("aim", aim);
    clash_core::ward::seen(&r, now)
}
