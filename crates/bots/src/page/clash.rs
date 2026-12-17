//! Clashes (main.js handlers.clash, Bout.clashed/showClash/halt/pause,
//! knockLive) and the held weapons' travel (trackHeld, Bout.track): the
//! weapons met, the losing swing halts, both pause, the met weapon's arm
//! gives (Attack.give on the pose), a guard is pushed or a parry throws
//! the attacker back, the live weapon that lost is knocked aside.
//!
//! The bots strike no clicked swings yet (cutFrame), so no clash is a
//! bot's own sent cut (`own` false: no attacker halt, no `at`).

use super::live;
use super::world::World;
use crate::net::Clash;
use clash_core::attack::{self, Stage};
use clash_core::js;
use clash_core::val::Val;

type V = [f64; 3];

/// A clash's give on a fighter: { dir, since, share, hand }.
#[derive(Debug, Clone, Copy)]
pub struct Give {
    pub dir: V,
    pub since: f64,
    pub share: f64,
    /// the met item's hand when it holds two (Some(true): left)
    pub hand: Option<bool>,
}

/// Bout.track's state: last frame's solids and this frame's travels.
#[derive(Debug, Clone, Default)]
pub struct Track {
    pub t: Option<f64>,
    pub solids: Option<Vec<(V, V)>>,
    pub travels: Vec<Option<(V, V)>>,
}

const MAX_TRAVEL_MM_S: f64 = 60000.0;
const MAX_GAP_MS: f64 = 100.0;
const BOUNCE: f64 = 0.3;
pub const GIVE_M: f64 = 0.3;
const GIVE_MOST_DEG: f64 = 45.0;

fn give_share(outcome: char) -> f64 {
    match outcome {
        'T' => 1.0,
        'S' => 0.35,
        _ => 0.5,
    }
}

/// Bout.travel(before, after, dtMs).
fn travel(before: &(V, V), after: &(V, V), dt_ms: f64) -> Option<(V, V)> {
    if !(dt_ms > 0.0) || dt_ms > MAX_GAP_MS {
        return None;
    }
    for e in [before.0, before.1, after.0, after.1] {
        if !e.iter().all(|x| x.is_finite()) {
            return None;
        }
    }
    let v = |a: V, b: V| {
        let mut o = [0.0; 3];
        for k in 0..3 {
            let x = js::round(((b[k] - a[k]) * 1e6) / dt_ms);
            o[k] = if x == 0.0 { 0.0 } else { js::max(-MAX_TRAVEL_MM_S, js::min(MAX_TRAVEL_MM_S, x)) };
        }
        o
    };
    Some((v(before.0, after.0), v(before.1, after.1)))
}

/// Bout.track(state, solids, tMs).
pub fn track(s: &mut Track, list: &[(V, V)], t: f64) {
    if s.t == Some(t) && s.solids.is_some() {
        return;
    }
    let dt = s.t.map_or(0.0, |was| t - was);
    s.travels = match s.solids.as_ref() {
        Some(was) if was.len() == list.len() => list.iter().zip(was).map(|(n, w)| travel(w, n, dt)).collect(),
        _ => list.iter().map(|_| None).collect(),
    };
    s.solids = Some(list.to_vec());
    s.t = Some(t);
}

/// Bout.giving(g, now, ms): how much give is left, 0..1.
pub fn giving(g: Option<&Give>, now: f64, ms: f64) -> f64 {
    let Some(g) = g else { return 0.0 };
    if !(ms > 0.0) {
        return 0.0;
    }
    let e = (now - g.since) / ms;
    if !(e >= 0.0) || e >= 1.0 {
        return 0.0;
    }
    g.share * (1.0 - e) * (1.0 - e)
}

/// Guard.openGive(g, now): (dir, amount, metres).
pub fn open_give(g: &super::guard::Guard, now: f64) -> Option<(V, f64, f64)> {
    const OPEN_EASE_MS: f64 = 150.0;
    let dir = g.open_dir?;
    if now < g.open_at || now >= g.open_until {
        return None;
    }
    let left = g.open_until - now;
    if left >= OPEN_EASE_MS {
        return Some((dir, 1.0, g.open_m));
    }
    let e = left / OPEN_EASE_MS;
    Some((dir, e * e * (3.0 - 2.0 * e), g.open_m))
}

/// Live.exchange({ m, u }, { m, w }): the impulse J.
fn exchange(ma: f64, u: f64, md: f64, w: f64) -> f64 {
    let ma = js::max(1e-6, ma);
    let md = if md == f64::INFINITY { md } else { js::max(1e-6, md) };
    let mu = if md == f64::INFINITY { ma } else { (ma * md) / (ma + md) };
    let closing = js::max(0.0, u - w);
    (1.0 + BOUNCE) * mu * closing
}

/// Attack.give(rig, a, weapon, hand, root, dir, amount, metres): the weapon
/// arm pushed along `dir` so its tip moves `metres × amount`, each joint
/// at most GIVE_MOST_DEG, held to its limits.
#[allow(clippy::too_many_arguments)]
pub fn pose_give(m: &mut clash_core::motion::Motion, pr: &super::rig::Rig, a: &mut clash_core::rig::Angles, row: &attack::Row, left: bool, root: (f64, f64, f64), dir: V, amount: f64, metres: f64) {
    if !(amount > 0.0) || !(metres > 0.0) {
        return;
    }
    let spear = attack::style(Some(row), None) == attack::Style::Spear;
    let keys: &[&str] = if left && !spear { &["upper-left-arm", "lower-left-arm", "left-hand"] } else { &["upper-right-arm", "lower-right-arm", "right-hand"] };
    let joints: Vec<usize> = keys.iter().filter_map(|k| pr.joint_index(k)).collect();
    let rig = &pr.core;
    rig.clamp(a);
    let at = clash_core::rig::Root { pos: [0.0; 3], yaw: root.0, pitch: root.1, roll: root.2 };
    let mut bones = Vec::new();
    let mut tip = |m: &mut clash_core::motion::Motion, a: &clash_core::rig::Angles| {
        rig.matrices(&at, a, &mut bones);
        m.attack().blade(&bones, row, left).1
    };
    let t0 = tip(m, a);
    let mut cols: Vec<(usize, usize, V)> = Vec::new();
    for &j in &joints {
        for i in 0..rig.joints[j].dofs.len() {
            let was = a.v[j][i];
            a.v[j][i] = was + 1.0;
            let t = tip(m, a);
            a.v[j][i] = was;
            cols.push((j, i, [t[0] - t0[0], t[1] - t0[1], t[2] - t0[2]]));
        }
    }
    let dot = |p: V, q: V| p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    let e = [dir[0] * metres * amount, dir[1] * metres * amount, dir[2] * metres * amount];
    let g: Vec<f64> = cols.iter().map(|c| dot(c.2, e)).collect();
    let mut mm3 = [0.0; 3];
    for (c, gn) in cols.iter().zip(&g) {
        for r in 0..3 {
            mm3[r] += c.2[r] * gn;
        }
    }
    let mm = dot(mm3, mm3);
    if !(mm > 0.0) {
        return;
    }
    let step = dot(e, mm3) / mm;
    for (c, gn) in cols.iter().zip(&g) {
        a.v[c.0][c.1] += js::max(-GIVE_MOST_DEG, js::min(GIVE_MOST_DEG, gn * step));
    }
    rig.clamp(a);
}

impl World {
    /// Bout.wielded: each held item that swings (not bare): (row, left, grip, weapon).
    pub fn wielded_rows(&self, id: i64) -> Vec<(Val, bool, u8, String)> {
        let Some(arms) = self.arms.as_ref() else { return vec![] };
        let mut out = vec![];
        for e in super::weapons::items(&self.holds, id, Some(arms)) {
            let Some(h) = super::weapons::swing_for(arms, &self.weps, &self.holds, id, "light", Some(e.left), None) else { continue };
            if h.bare || !h.row.truthy() {
                continue;
            }
            out.push((h.row, e.left, e.grip, e.weapon));
        }
        out
    }

    /// trackHeld(now): each bot's held solids followed (Bout.track).
    pub fn track_held(&mut self, now: f64) {
        for i in 0..self.npcs.len() {
            let id = self.npcs[i].id;
            let list: Vec<(V, V)> = self.solids_of(id).into_iter().map(|s| (s.base, s.tip)).collect();
            let t = self.held_tracks.entry(id).or_default();
            track(t, &list, now);
        }
    }

    /// Bout.swingLive(f, now).
    fn swing_live(&self, id: i64, now: f64) -> bool {
        let Some(s) = self.npc(id).and_then(|n| n.f.swing.as_ref()) else { return false };
        if s.s.stopped_at.is_some() {
            return false;
        }
        matches!(attack::phase(&s.s, now).stage, Stage::Windup | Stage::Hold | Stage::Active)
    }

    /// handlers.clash(msg): Bout.showClash, the guard pushed or the
    /// parried attacker thrown back, Wind.blocked, kitStopped, the give's
    /// hand of two, knockLive.
    pub fn clash_shown(&mut self, c: &Clash, now: f64) {
        let pause_ms = self.tuned("strike.hit_pause_ms").map_or(60.0, |v| js::max(0.0, v / 1000.0));
        // Bout.clashed (no cut of a bot's own: `own` is false)
        let n = js::hypot(js::hypot(c.dir[0] as f64, c.dir[1] as f64), c.dir[2] as f64);
        let dir: V = if n > 0.0 { [c.dir[0] as f64 / n, c.dir[1] as f64 / n, c.dir[2] as f64 / n] } else { [0.0; 3] };
        let def = self.swing_live(c.defender, now);
        let mut halts = vec![];
        let mut gives: Vec<(i64, V)> = vec![];
        let d_is = self.npc(c.defender).is_some();
        match c.outcome {
            'T' => {
                if def {
                    halts.push(c.defender);
                }
                if d_is {
                    gives.push((c.defender, dir));
                }
            }
            'S' => {
                if c.parry.is_none() && d_is {
                    gives.push((c.defender, dir));
                }
            }
            _ => {
                if def {
                    halts.push(c.defender);
                }
                if d_is {
                    gives.push((c.defender, dir));
                }
            }
        }
        let pa = self.npc(c.attacker).and_then(|f| f.f.position);
        let pd = self.npc(c.defender).and_then(|f| f.f.position);
        let (ax, az) = match (pa, pd) {
            (Some(a), Some(d)) => (d[0] - a[0], d[2] - a[2]),
            _ => (0.0, 0.0),
        };
        let al = js::hypot(ax, az);
        let hl = js::hypot(dir[0], dir[2]);
        let away: V = if al > 1e-6 { [ax / al, 0.0, az / al] } else if hl > 0.0 { [dir[0] / hl, 0.0, dir[2] / hl] } else { [0.0; 3] };
        // showClash: halts, pauses, gives
        for &id in &halts {
            if let Some(f) = self.npc_mut(id) {
                if let Some(s) = f.f.swing.as_mut() {
                    let ph = attack::phase(&s.s, now);
                    s.s.stopped_at = Some(if ph.stage == Stage::Active { ph.u } else { 0.0 });
                    if s.s.held {
                        attack::release(&mut s.s, now);
                    }
                    pause(s, now, pause_ms);
                }
            }
        }
        if def && !halts.contains(&c.defender) {
            if let Some(s) = self.npc_mut(c.defender).and_then(|f| f.f.swing.as_mut()) {
                pause(s, now, pause_ms);
            }
        }
        let share = give_share(c.outcome);
        for (id, way) in gives {
            if let Some(f) = self.npc_mut(id) {
                f.f.give = Some(Give { dir: way, since: now, share, hand: None });
            }
        }
        // the blocker pushed back and, knocked open, opened; parried, the
        // attacker knocked back from the parrier and opened
        if let (Some((push_mm, open_ms, taken)), None) = (c.guard, c.parry) {
            // (page quirk, kept for like-for-like: main.js pushes `cb.guard`,
            // and outside drive() `cb` is npc 0, whoever the defender is)
            if let Some(f) = self.npcs.first_mut() {
                super::guard::hit(&mut f.guard, push_mm as f64, open_ms as f64, away, now, dir);
            }
            let wk = self.knobs.wind.clone();
            if let Some(f) = self.npc_mut(c.defender) {
                super::wind::blocked(&mut f.wind, js::max(0.0, taken.unwrap_or(0) as f64), now, &wk);
            }
        } else if let Some((_, _, taken)) = c.guard {
            let wk = self.knobs.wind.clone();
            if let Some(f) = self.npc_mut(c.defender) {
                super::wind::blocked(&mut f.wind, js::max(0.0, taken.unwrap_or(0) as f64), now, &wk);
            }
        }
        if let Some((back_mm, open_ms)) = c.parry {
            let back_ms = self.tuned("parry.back_ms").map_or(400.0, |v| js::max(0.0, v / 1000.0));
            let yaw = self.npc(c.attacker).map_or(f64::NAN, |f| f.root.yaw);
            let swung = self.parried_hand(c.attacker);
            let wide = if yaw.is_finite() { super::guard::wide(Some([-js::sin(yaw), 0.0, -js::cos(yaw)]), swung) } else { None };
            let back_away = [if away[0] == 0.0 { 0.0 } else { -away[0] }, 0.0, if away[2] == 0.0 { 0.0 } else { -away[2] }];
            if let Some(f) = self.npcs.first_mut() {
                super::guard::parried(&mut f.guard, back_mm as f64, open_ms as f64, Some(back_away), now, wide, back_ms);
            }
        }
        // (else at the hand that holds the struck weapon: of two, its give)
        let two = d_is && super::weapons::pair(&self.holds, c.defender);
        if two {
            let w = self.wielded_rows(c.defender);
            let hand = if w.iter().any(|h| !h.1) { Some(false) } else { w.first().map(|h| h.1) };
            if let (Some(h), Some(f)) = (hand, self.npc_mut(c.defender)) {
                if let Some(g) = f.f.give.as_mut().filter(|g| g.since == now) {
                    g.hand = Some(h);
                }
            }
        }
        self.knock_live(c);
    }

    /// Bout.parriedHand: the hand that swung, else its weapon hand (true: left).
    fn parried_hand(&self, id: i64) -> bool {
        if let Some(s) = self.npc(id).and_then(|n| n.f.swing.as_ref()) {
            if super::weapons::pair(&self.holds, id) {
                return s.s.left;
            }
        }
        super::weapons::held(&self.holds, id).is_some_and(|h| h.left)
    }

    /// knockLive(msg): the two weapons nearest each other exchange
    /// momentum; each one caught live takes its share on its trailing state.
    fn knock_live(&mut self, c: &Clash) {
        if c.parry.is_some() || self.arms.is_none() {
            return;
        }
        let sa: Vec<(V, V)> = self.solids_of(c.attacker).into_iter().map(|s| (s.base, s.tip)).collect();
        let sd: Vec<(V, V)> = self.solids_of(c.defender).into_iter().map(|s| (s.base, s.tip)).collect();
        let (wa, wd) = (self.wielded_rows(c.attacker), self.wielded_rows(c.defender));
        let mut best: Option<(usize, usize, (f64, f64, f64))> = None;
        for (i, a) in sa.iter().enumerate() {
            for (j, d) in sd.iter().enumerate() {
                let cl = live::closest(a.0, a.1, d.0, d.1);
                if best.is_none_or(|b| cl.2 < b.2 .2) {
                    best = Some((i, j, cl));
                }
            }
        }
        let n = js::hypot(js::hypot(c.dir[0] as f64, c.dir[1] as f64), c.dir[2] as f64);
        let Some((bi, bj, cl)) = best else { return };
        if !(n > 0.0) || bi >= wa.len() || bj >= wd.len() {
            return;
        }
        let dir: V = [c.dir[0] as f64 / n, c.dir[1] as f64 / n, c.dir[2] as f64 / n];
        let mats = self.arms.as_ref().unwrap().materials.clone();
        let side = |w: &World, id: i64, s: &(V, V), wr: &(Val, bool, u8, String), t: f64, list: usize| {
            let spear = matches!(attack::style(Some(&attack::Row::from_val(&wr.0)), None), attack::Style::Spear | attack::Style::Spear1);
            let fig = live::inertia(&wr.0, &mats, spear);
            let len = {
                let l = wr.0.get("length_mm");
                if l.finite() { l.num() } else { wr.0.get("blade_mm").or(0.0) }
            };
            let r = (t * len - live::hand_mm(&wr.0, spear)) / 1000.0;
            let v = w.held_tracks.get(&id).and_then(|tr| tr.travels.get(list).copied().flatten());
            let at = v.map_or([0.0; 3], |(b, tp)| [(b[0] + (tp[0] - b[0]) * t) / 1000.0, (b[1] + (tp[1] - b[1]) * t) / 1000.0, (b[2] + (tp[2] - b[2]) * t) / 1000.0]);
            let ax = [s.1[0] - s.0[0], s.1[1] - s.0[1], s.1[2] - s.0[2]];
            let al = js::hypot(js::hypot(ax[0], ax[1]), ax[2]);
            let al = if al == 0.0 || al.is_nan() { 1.0 } else { al };
            (fig, r, at[0] * dir[0] + at[1] * dir[1] + at[2] * dir[2], [ax[0] / al, ax[1] / al, ax[2] / al])
        };
        let a = side(self, c.attacker, &sa[bi], &wa[bi], cl.0, bi);
        let d = side(self, c.defender, &sd[bj], &wd[bj], cl.1, bj);
        let (Some(fa), Some(fd)) = (a.0, d.0) else { return };
        let md = if c.guard.is_some() { f64::INFINITY } else { live::presented(Some(&fd), d.1) };
        let j = exchange(live::presented(Some(&fa), a.1), a.2, md, d.2);
        let is_live = |w: &World, id: i64, e: &(Val, bool, u8, String)| w.npc(id).and_then(|n| n.live.as_ref()).is_some_and(|l| l.row.truthy() && (e.2 >= 2 || e.1 == l.left));
        if c.guard.is_none() && is_live(self, c.defender, &wd[bj]) {
            if let Some(l) = self.npc_mut(c.defender).and_then(|n| n.live.as_mut()) {
                live::knock(&mut l.s, &fd, d.1, dir, j, d.3);
            }
        }
        if is_live(self, c.attacker, &wa[bi]) {
            if let Some(l) = self.npc_mut(c.attacker).and_then(|n| n.live.as_mut()) {
                live::knock(&mut l.s, &fa, a.1, dir, -j, a.3);
            }
        }
    }
}

/// Bout.pause(swing, now, pauseMs).
fn pause(s: &mut super::npc::Swung, now: f64, ms: f64) {
    let until = now + ms;
    s.pause = Some(match s.pause {
        Some((from, u)) => (from, js::max(u, until)),
        None => (now, until),
    });
}
