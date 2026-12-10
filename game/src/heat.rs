//! Rules as data, slice 6: spawn heat
//! (`docs/superpowers/specs/2026-12-10-rules-as-data-design.md`, sections
//! 4 and 10).
//!
//! Each of the match's spawn points (`spawn-<n>`) has a row of `heat` in
//! the motion store (Blocks' spawn heat, kept per point as the owner's
//! brief asked): how much fighting and dying it has seen lately, in the
//! spawn choice's points (thousandths kept), and when it was last worked
//! out. Every [`EVERY_MS`] the referee warms the rows ([`warm`]):
//!
//! - **Bodies near.** Each living body (its newest pose in `latest`)
//!   within `NEAR_MM` of a point adds what the spawn choice gives a body
//!   standing there, more for a body swinging (`dm.heat_fight`): the
//!   point's `near` follows that, eased over the half-life, so a point
//!   where bodies have fought for a while stays warm after they move on.
//! - **Deaths.** Each new `dm_deaths` row (the durable store's) within
//!   `DEATH_NEAR_MM` adds `dm.heat_death` times what the spawn choice gave
//!   a death there, cooled by its age.
//! - **Cooling.** Both halve every `dm.heat_half_s`.
//!
//! The respawn's choice (`dm::Match::safest`) adds each point's heat to
//! what the living do there now (near, in sight, within 2 m) and draws
//! among the coolest. One rule for every body, players and bots alike.
//! A restart starts the motion store empty: its first warming reads the
//! durable store's deaths of the last few half-lives again.

use std::collections::BTreeMap;

use fold3::schema::Codec;

/// How often the heat is worked out (ms).
pub const EVERY_MS: u64 = 500;

/// A spawn point's heat: what the bodies near it have made of it (`near`)
/// and what its deaths have (`died`), each in thousandths of the spawn
/// choice's points, as of `at_ms` (server ms).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Codec)]
pub struct Heat {
    pub near: i64,
    pub died: i64,
    pub at_ms: u64,
}

impl Heat {
    /// Its points (the spawn choice's scale), rounded.
    pub fn points(&self) -> i64 {
        (self.near + self.died + 500).div_euclid(1000)
    }
}

/// The numbers [`warm`] works by: a body's reach and a death's (mm), the
/// half-life (ms), what a death weighs against the spawn choice's, and a
/// swinging body against a still one.
#[derive(Clone, Copy, Debug)]
pub struct Rules {
    pub near_mm: i64,
    pub death_near_mm: i64,
    pub half_ms: u64,
    pub death: f64,
    pub fight: f64,
}

fn dist(a: [i32; 3], b: [i32; 3]) -> i64 {
    let d = [0, 1, 2].map(|k| i64::from(a[k]) - i64::from(b[k]));
    ((d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) as f64).sqrt() as i64
}

/// What is left after `ms` of cooling at half-life `half_ms`.
pub fn kept(ms: u64, half_ms: u64) -> f64 {
    if half_ms == 0 {
        return 0.0;
    }
    0.5f64.powf(ms as f64 / half_ms as f64)
}

/// What a body at `p` (swinging or not) makes of spawn point `at` now, in
/// the spawn choice's points: as `dm::spawn_scores` gives a body standing
/// there.
pub fn body_points(r: &Rules, at: [i32; 3], p: [i32; 3], swinging: bool) -> f64 {
    let base = ((r.near_mm - dist(at, p)).max(0) / 100) as f64;
    if swinging { base * r.fight } else { base }
}

/// What a death at `p` makes of spawn point `at` when it happens, in the
/// spawn choice's points.
pub fn death_points(r: &Rules, at: [i32; 3], p: [i32; 3]) -> f64 {
    ((r.death_near_mm - dist(at, p)).max(0) / 100) as f64 * r.death
}

/// Every spawn point's heat at `now`: `was` (by point number) cooled from
/// when it was worked out, its `near` eased toward what `living` (feet,
/// swinging) make of it now, `deaths` (when, where; those not yet counted)
/// added, each cooled by its age.
pub fn warm(r: &Rules, spawns: &[(u16, [i32; 3])], was: &BTreeMap<u16, Heat>, living: &[([i32; 3], bool)], deaths: &[(u64, [i32; 3])], now: u64) -> BTreeMap<u16, Heat> {
    spawns
        .iter()
        .map(|(n, at)| {
            let h = was.get(n).copied().unwrap_or(Heat { near: 0, died: 0, at_ms: now });
            let k = kept(now.saturating_sub(h.at_ms), r.half_ms);
            let here: f64 = living.iter().map(|(p, s)| body_points(r, *at, *p, *s)).sum();
            let near = h.near as f64 * k + here * 1000.0 * (1.0 - k);
            let fresh: f64 = deaths.iter().map(|(t, p)| death_points(r, *at, *p) * kept(now.saturating_sub(*t), r.half_ms)).sum();
            let died = h.died as f64 * k + fresh * 1000.0;
            (*n, Heat { near: near.round() as i64, died: died.round() as i64, at_ms: now })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: Rules = Rules { near_mm: 20_000, death_near_mm: 12_000, half_ms: 8_000, death: 2.0, fight: 2.0 };

    fn step(was: &BTreeMap<u16, Heat>, living: &[([i32; 3], bool)], deaths: &[(u64, [i32; 3])], now: u64) -> BTreeMap<u16, Heat> {
        warm(&R, &[(1, [0, 0, 0]), (2, [30_000, 0, 0])], was, living, deaths, now)
    }

    #[test]
    fn a_body_standing_near_warms_a_point_toward_what_it_makes_of_it_now() {
        let mut h = BTreeMap::new();
        let mut t = 1_000;
        h = step(&h, &[([5_000, 0, 0], false)], &[], t);
        assert_eq!(h[&1].points(), 0, "nothing yet: it eases in");
        for _ in 0..200 {
            t += 500;
            h = step(&h, &[([5_000, 0, 0], false)], &[], t);
        }
        // (20 m less 5 m, by 100: 150 points, as the spawn choice gives it)
        assert_eq!(h[&1].points(), 150);
        assert_eq!(h[&2].points(), 0, "30 m off, past its reach");
        // one half-life after it left, half
        for _ in 0..16 {
            t += 500;
            h = step(&h, &[], &[], t);
        }
        assert_eq!(h[&1].points(), 75);
        // a swinging body counts twice
        let mut s = BTreeMap::new();
        for i in 0..200 {
            s = step(&s, &[([5_000, 0, 0], true)], &[], 1_000 + 500 * i);
        }
        assert_eq!(s[&1].points(), 300);
    }

    #[test]
    fn a_death_heats_a_point_at_once_and_cools_by_its_age() {
        let h = step(&BTreeMap::new(), &[], &[(10_000, [2_000, 0, 0])], 10_000);
        // (12 m less 2 m, by 100, twice)
        assert_eq!(h[&1].points(), 200);
        assert_eq!(h[&2].points(), 0);
        let later = step(&h, &[], &[], 18_000);
        assert_eq!(later[&1].points(), 100);
        // a death counted late (a restart reading the store's deaths) is
        // cooled by how long ago it was
        let late = step(&BTreeMap::new(), &[], &[(10_000, [2_000, 0, 0])], 18_000);
        assert_eq!(late[&1].points(), 100);
    }
}
