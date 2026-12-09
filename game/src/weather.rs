//! Weather, slice 9 (docs/superpowers/specs/2026-12-08-weather-design.md,
//! section 11): the run's weather. When a run starts (`R`: `bodies::reset`,
//! or a new arena) the server draws its weather and its starting hour by
//! the odds (`weather.*` knobs) from a seeded draw ([`draw`]) and keeps
//! them with the run (the `run_weather` row). The weather's kind lasts the
//! whole run; bout to bout its strength wanders within its range, the wind
//! turns and gusts more or less, and the hour moves on about an hour
//! ([`wander`], at each spawn). The run's row is the one source of the
//! grid's rain, snow, wind and fog (`grid::set_*`, as the test aids set
//! them) and of the hour (the cold's air, the page's sky and torches).
//!
//! A store with no row (the tests' arenas) has no drawn weather: `R`
//! leaves the grid's weather as it was. The server's arenas draw one as a
//! page first enters ([`ensure`]).

use std::sync::Arc;

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, ArenaWrite, RunWeather};

/// The weathers a run draws (`RunWeather::kind`).
pub const CLEAR: u8 = 0;
pub const RAIN: u8 = 1;
pub const SNOW: u8 = 2;
pub const FOG: u8 = 3;
pub const WIND: u8 = 4;
pub const KINDS: [&str; 5] = ["clear", "rain", "snow", "fog", "wind"];
/// The starting times a run draws, and each one's window of hours
/// (hundredths; night runs past midnight and is wrapped).
pub const TIMES: [&str; 4] = ["dawn", "day", "dusk", "night"];
const WINDOWS: [(u64, u64); 4] = [(500, 700), (750, 1600), (1700, 1900), (2000, 2800)];
/// The wind that drifts a fog (per mille, at most: more would thin it).
const FOG_WIND: u64 = 100;
/// The most the wind with rain or snow blows (per mille).
const WINDY_MOST: u64 = 900;
/// Degrees the wind's bearing turns a bout, at most; and the gusts' range
/// (per mille) and step.
const TURN_DEG: u64 = 30;
const GUST: (u64, u64) = (150, 850);
const GUST_STEP: u64 = 100;

/// The draw's knobs (`weather.*`).
#[derive(Clone, Copy, Debug)]
pub struct Odds {
    /// weights: clear, rain, snow, fog, wind alone
    pub kinds: [u64; 5],
    /// per mille of rainy or snowy runs the wind blows with
    pub windy_pm: u64,
    /// weights: dawn, day, dusk, night
    pub times: [u64; 4],
    /// the weakest a drawn weather is (per mille)
    pub least_pm: u64,
    /// how far its strength wanders a bout (per mille, at most)
    pub wander_pm: u64,
    /// hundredths of an hour a bout moves the place's time on
    pub bout_cm: u64,
}

impl Odds {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Odds> {
        let v = |k: &str| -> fold3::Result<u64> { Ok(u64::try_from(crate::tuning::value_in(r, k)? / 1000).unwrap_or(0)) };
        Ok(Odds {
            kinds: [v("weather.clear_pm")?, v("weather.rain_pm")?, v("weather.snow_pm")?, v("weather.fog_pm")?, v("weather.wind_pm")?],
            windy_pm: v("weather.windy_pm")?,
            times: [v("weather.dawn_pm")?, v("weather.day_pm")?, v("weather.dusk_pm")?, v("weather.night_pm")?],
            least_pm: v("weather.least_pm")?.min(1000),
            wander_pm: v("weather.wander_pm")?,
            bout_cm: v("weather.bout_cm")?,
        })
    }

    pub fn defaults() -> Odds {
        Odds { kinds: [200, 250, 250, 150, 150], windy_pm: 500, times: [150, 400, 200, 250], least_pm: 200, wander_pm: 150, bout_cm: 100 }
    }
}

fn splitmix(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// An index into `weights` drawn by them (all zero: the first).
fn pick(s: &mut u64, weights: &[u64]) -> usize {
    let total: u64 = weights.iter().sum();
    if total == 0 {
        return 0;
    }
    let mut roll = splitmix(s) % total;
    for (i, w) in weights.iter().enumerate() {
        if roll < *w {
            return i;
        }
        roll -= w;
    }
    0
}

/// A number drawn evenly in `lo..=hi`.
fn between(s: &mut u64, lo: u64, hi: u64) -> u64 {
    if hi <= lo { lo } else { lo + splitmix(s) % (hi - lo + 1) }
}

/// One step of a random walk: `v` moved by at most `step` either way,
/// held to `lo..=hi`.
fn walk(s: &mut u64, v: u16, step: u64, lo: u64, hi: u64) -> u16 {
    let d = between(s, 0, 2 * step) as i64 - step as i64;
    (i64::from(v) + d).clamp(lo as i64, hi.max(lo) as i64) as u16
}

/// The wind's range for a run of `kind` (per mille).
fn wind_range(kind: u8, windy: bool, o: &Odds) -> (u64, u64) {
    match kind {
        WIND => (o.least_pm.max(300), 1000),
        RAIN | SNOW if windy => (o.least_pm, WINDY_MOST),
        FOG => (0, FOG_WIND),
        // (clear, and rain or snow without wind: light airs at most)
        _ => (0, o.least_pm),
    }
}

/// A run's weather drawn from `seed` by the odds: its kind, the wind with
/// rain or snow half the time (`windy_pm`), a starting strength within the
/// kind's range, the wind's bearing and gusts, the starting hour within
/// the drawn time's window.
pub fn draw(seed: u64, o: &Odds) -> RunWeather {
    let mut s = seed ^ 0x5745_4154_4845_5209;
    let kind = pick(&mut s, &o.kinds) as u8;
    let windy = matches!(kind, RAIN | SNOW) && splitmix(&mut s) % 1000 < o.windy_pm;
    let strength = between(&mut s, o.least_pm, 1000) as u16;
    let (wlo, whi) = wind_range(kind, windy, o);
    let wind = between(&mut s, wlo, whi) as u16;
    let wind_dir = (splitmix(&mut s) % 360) as u16;
    let gust = between(&mut s, GUST.0, GUST.1) as u16;
    let (hlo, hhi) = WINDOWS[pick(&mut s, &o.times)];
    let hour = (between(&mut s, hlo, hhi) % 2400) as u16;
    RunWeather {
        seed,
        kind,
        windy: u8::from(windy),
        rain: if kind == RAIN { strength } else { 0 },
        snow: if kind == SNOW { strength } else { 0 },
        fog: if kind == FOG { strength } else { 0 },
        wind,
        wind_dir,
        gust,
        hour_cm: hour,
        start_cm: hour,
        bouts: 0,
        forced: 0,
    }
}

/// The time a drawn hour is in (an index into [`TIMES`]).
pub fn time_of(hour_cm: u16) -> usize {
    let h = u64::from(hour_cm % 2400);
    WINDOWS.iter().position(|&(lo, hi)| (lo..=hi).contains(&h) || (lo..=hi).contains(&(h + 2400))).unwrap_or(match h {
        701..=749 => 0,
        1601..=1699 => 1,
        _ => 2,
    })
}

/// The next bout's weather: the kind kept; its strength wandered by at
/// most `wander_pm` within its range, the wind's too, the bearing turned
/// and the gusts moved a little; the hour on by `bout_cm`. A forced run
/// (the test aid) stands as it is, but for its count of bouts.
pub fn wander(w: &RunWeather, o: &Odds) -> RunWeather {
    let bouts = w.bouts.saturating_add(1);
    if w.forced != 0 {
        return RunWeather { bouts, ..*w };
    }
    let mut s = w.seed ^ u64::from(bouts).wrapping_mul(0xd1b5_4a32_d192_ed03) ^ 0x5745_4154_4845_520a;
    let mut n = *w;
    let (lo, hi) = (o.least_pm, 1000);
    match w.kind {
        RAIN => n.rain = walk(&mut s, w.rain, o.wander_pm, lo, hi),
        SNOW => n.snow = walk(&mut s, w.snow, o.wander_pm, lo, hi),
        FOG => n.fog = walk(&mut s, w.fog, o.wander_pm, lo, hi),
        _ => {}
    }
    let (wlo, whi) = wind_range(w.kind, w.windy != 0, o);
    n.wind = walk(&mut s, w.wind, o.wander_pm, wlo, whi);
    let turn = between(&mut s, 0, 2 * TURN_DEG) as i64 - TURN_DEG as i64;
    n.wind_dir = (i64::from(w.wind_dir) + turn).rem_euclid(360) as u16;
    n.gust = walk(&mut s, w.gust, GUST_STEP, GUST.0, GUST.1);
    n.hour_cm = ((u64::from(w.hour_cm) + o.bout_cm) % 2400) as u16;
    n.bouts = bouts;
    n
}

/// The run's weather, if one was drawn.
pub fn of(r: &ArenaRead<'_>) -> fold3::Result<Option<RunWeather>> {
    r.run_weather.get(&0)
}

/// The run's hour now (hundredths), if a weather was drawn.
pub fn hour_of(r: &ArenaRead<'_>) -> fold3::Result<Option<u16>> {
    Ok(of(r)?.map(|w| w.hour_cm % 2400))
}

/// `R` (inside `bodies::reset`'s transaction, before `grid::clear`, which
/// puts it in the grid's clock): a new run draws again, from a seed drawn
/// from the last; the new weather. No row (the tests' arenas): nothing.
pub fn new_run(tx: &mut ArenaWrite<'_>) -> fold3::Result<Option<RunWeather>> {
    let Some(old) = of(&tx.read())? else { return Ok(None) };
    let mut s = old.seed ^ 0x5745_4154_4845_520b;
    let seed = splitmix(&mut s);
    let w = draw(seed, &Odds::read(&tx.read())?);
    tx.run_weather.upsert(0, w)?;
    Ok(Some(w))
}

/// The grid set to `w`'s weather where it differs from `was` (each part a
/// change at the grid's next step, sent to every page).
fn apply(db: &Arc<Db<Arena>>, w: &RunWeather) -> Result<(), String> {
    let clock = db.read(|r| r.grid_clock.get(&0)).map_err(|e| e.to_string())?.unwrap_or_default();
    if clock.rain != w.rain {
        crate::grid::set_rain(db, w.rain.min(1000))?;
    }
    if clock.snow != w.snow {
        crate::grid::set_snow(db, w.snow.min(1000))?;
    }
    if (clock.wind, clock.wind_dir, clock.gust) != (w.wind, w.wind_dir, w.gust) {
        crate::grid::set_wind(db, w.wind.min(1000), w.wind_dir % 360, w.gust.min(1000))?;
    }
    if clock.fog != w.fog {
        crate::grid::set_fog(db, w.fog.min(1000))?;
    }
    Ok(())
}

fn keep(db: &Arc<Db<Arena>>, w: RunWeather) -> Result<(), String> {
    db.write(|tx| tx.run_weather.upsert(0, w)).map_err(|e| format!("could not keep the run's weather: {e}"))
}

/// A server's arena as a page enters: a weather drawn from `seed` if the
/// run has none yet, and the grid set to it.
pub fn ensure(db: &Arc<Db<Arena>>, seed: u64) -> Result<(), String> {
    let had = db.read(of).map_err(|e| e.to_string())?;
    if had.is_some() {
        return Ok(());
    }
    let o = db.read(Odds::read).map_err(|e| e.to_string())?;
    let w = draw(seed, &o);
    keep(db, w)?;
    apply(db, &w)
}

/// A new bout (a spawn): the run's weather wanders ([`wander`]) and the
/// grid follows. No row: nothing.
pub fn next_bout(db: &Arc<Db<Arena>>) -> Result<(), String> {
    let (had, o) = db.read(|r| -> fold3::Result<_> { Ok((of(r)?, Odds::read(r)?)) }).map_err(|e| e.to_string())?;
    let Some(w) = had else { return Ok(()) };
    let n = wander(&w, &o);
    keep(db, n)?;
    apply(db, &n)
}

/// The test aid: `weather draw` (drawn again from `seed`, the grid kept),
/// `weather set <kind> <strength> <wind>` (that weather at that strength
/// and wind, held), `weather hour <cm>` (the hour set, held), `weather
/// free` (it wanders again from the next bout).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Aid {
    Draw,
    Set(u8, u16, u16),
    Hour(u16),
    Free,
}

pub fn aid(db: &Arc<Db<Arena>>, a: Aid, seed: u64) -> Result<(), String> {
    let (had, o) = db.read(|r| -> fold3::Result<_> { Ok((of(r)?, Odds::read(r)?)) }).map_err(|e| e.to_string())?;
    let w = had.unwrap_or_else(|| draw(seed, &o));
    let n = match a {
        Aid::Draw => draw(seed, &o),
        Aid::Set(kind, pm, wind) => {
            if usize::from(kind) >= KINDS.len() || pm > 1000 || wind > 1000 {
                return Err("a weather is `weather set <0..=4> <0..=1000> <0..=1000>`".into());
            }
            RunWeather {
                kind,
                windy: u8::from(matches!(kind, RAIN | SNOW) && wind >= 300),
                rain: if kind == RAIN { pm } else { 0 },
                snow: if kind == SNOW { pm } else { 0 },
                fog: if kind == FOG { pm } else { 0 },
                wind: if kind == WIND { pm.max(wind) } else { wind },
                forced: 1,
                ..w
            }
        }
        Aid::Hour(cm) => {
            if cm > 2400 {
                return Err("an hour is 0 to 2400 hundredths".into());
            }
            RunWeather { hour_cm: cm % 2400, forced: 1, ..w }
        }
        Aid::Free => RunWeather { forced: 0, ..w },
    };
    keep(db, n)?;
    apply(db, &n)
}

/// A fine test aid (`rain`, `snow`, `gale`, `fog`) changed the grid: the
/// run's row takes it too, held (so the next bout keeps it). No row:
/// nothing.
pub fn note(db: &Arc<Db<Arena>>, f: impl FnOnce(&mut RunWeather)) -> Result<(), String> {
    let Some(mut w) = db.read(of).map_err(|e| e.to_string())? else { return Ok(()) };
    f(&mut w);
    w.forced = 1;
    keep(db, w)
}

/// The `weather` text frame: `weather\n<kind> <windy> <rain> <snow> <fog>
/// <wind> <wind_dir> <gust> <hour_cm> <start_cm> <bouts> <forced>` (no row:
/// `weather\n-`). Sent whenever the row changes.
pub fn frame(r: &ArenaRead<'_>) -> fold3::Result<String> {
    Ok(match of(r)? {
        Some(w) => format!(
            "weather\n{} {} {} {} {} {} {} {} {} {} {} {}",
            w.kind, w.windy, w.rain, w.snow, w.fog, w.wind, w.wind_dir, w.gust, w.hour_cm, w.start_cm, w.bouts, w.forced
        ),
        None => "weather\n-".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema;

    /// The draw follows the odds over many seeds: each weather and each
    /// time near its share, the wind with rain or snow about half the
    /// time, every strength and hour in range.
    #[test]
    fn the_draw_follows_the_odds() {
        let o = Odds::defaults();
        let n = 20_000u64;
        let (mut kinds, mut times, mut windy, mut wet) = ([0u64; 5], [0u64; 4], 0u64, 0u64);
        for seed in 0..n {
            let w = draw(seed.wrapping_mul(7919).wrapping_add(13), &o);
            kinds[usize::from(w.kind)] += 1;
            times[time_of(w.hour_cm)] += 1;
            assert!(w.hour_cm < 2400);
            let main = [0, w.rain, w.snow, w.fog, w.wind][usize::from(w.kind)];
            if w.kind != CLEAR {
                assert!((200..=1000).contains(&main), "{w:?}");
            } else {
                assert!(w.wind <= 200 && w.rain + w.snow + w.fog == 0, "{w:?}");
            }
            if matches!(w.kind, RAIN | SNOW) {
                wet += 1;
                windy += u64::from(w.windy);
            }
        }
        let share = |c: u64| c * 1000 / n;
        println!("kinds {:?} times {:?} windy {} of {}", kinds.map(share), times.map(share), windy, wet);
        for (i, want) in o.kinds.iter().enumerate() {
            assert!(share(kinds[i]).abs_diff(*want) <= 15, "{} drawn {} per mille, want {want}", KINDS[i], share(kinds[i]));
        }
        for (i, want) in o.times.iter().enumerate() {
            assert!(share(times[i]).abs_diff(*want) <= 15, "{} drawn {} per mille, want {want}", TIMES[i], share(times[i]));
        }
        assert!((windy * 1000 / wet).abs_diff(o.windy_pm) <= 25);
        // the same seed, the same draw
        assert_eq!(draw(42, &o), draw(42, &o));
    }

    /// The run's weather is kept by the store (read back after the store
    /// is opened again), lasts through the bouts (its kind kept, the hour
    /// on an hour a bout, the grid following), and `R` draws again.
    #[test]
    fn the_runs_weather_is_kept_lasts_the_run_and_r_draws_again() {
        let dir = std::env::temp_dir().join(format!("duel-weather-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.to_str().unwrap().to_string();
        let drawn = {
            let db = Arc::new(schema::open(&path).unwrap());
            ensure(&db, 7).unwrap();
            let w = db.read(of).unwrap().expect("drawn");
            assert_eq!(w, draw(7, &Odds::defaults()));
            // a second page entering does not draw again
            ensure(&db, 8).unwrap();
            assert_eq!(db.read(of).unwrap(), Some(w));
            w
        };
        let db = Arc::new(schema::open(&path).unwrap());
        assert_eq!(db.read(of).unwrap(), Some(drawn), "read back after a reload");
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let mut was = drawn;
        for bout in 1..=30u32 {
            next_bout(&db).unwrap();
            let w = db.read(of).unwrap().unwrap();
            assert_eq!((w.kind, w.windy, w.seed, w.bouts), (drawn.kind, drawn.windy, drawn.seed, bout), "the kind lasts");
            assert_eq!(w.hour_cm, (was.hour_cm + 100) % 2400, "an hour a bout");
            let main = [w.wind, w.rain, w.snow, w.fog, w.wind][usize::from(w.kind)];
            if w.kind != CLEAR {
                assert!((200..=1000).contains(&main));
            }
            let c = db.read(|r| r.grid_clock.get(&0)).unwrap().unwrap();
            assert_eq!((c.rain, c.snow, c.fog, c.wind, c.wind_dir, c.gust), (w.rain, w.snow, w.fog, w.wind, w.wind_dir, w.gust), "the grid follows");
            was = w;
        }
        // `R` draws again, from the run's seed, and the grid follows
        crate::bodies::reset(&db).unwrap();
        let w = db.read(of).unwrap().unwrap();
        assert_ne!(w.seed, drawn.seed);
        assert_eq!(w.bouts, 0);
        let c = db.read(|r| r.grid_clock.get(&0)).unwrap().unwrap();
        assert_eq!((c.rain, c.snow, c.fog, c.wind), (w.rain, w.snow, w.fog, w.wind));
        // (and the grid in memory, read again with the new run)
        crate::grid::tick(&db, 1000).unwrap();
        crate::grid::tick(&db, 2000).unwrap();
        {
            let h = crate::grid::host(&db).unwrap();
            let g = &h.lock().unwrap().grid;
            assert_eq!((g.rain, g.snow, g.fog, g.wind, g.epoch), (w.rain, w.snow, w.fog, w.wind, c.epoch));
        }
        drop(db);
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_file(schema::marker_path(&path));
    }
}

