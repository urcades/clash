//! Weather, slice 6: cold (design `2026-12-08-weather-design.md`, section
//! 9). Each body's warmth, kept here as its **chill** (a `warmth` row:
//! millionths of a deadly chill; no row is a warm body), one rule for the
//! player and the clone.
//!
//! - **The air**: its temperature from the hour (weather, slice 9: the
//!   run's, `weather::hour_of`; the `warm` line's where none was drawn)
//!   and the grid's weather:
//!   `cold.night_c` at 4 h to `cold.day_c` at 16 h on a cosine, less
//!   `cold.rain_c`, `cold.snow_c` and `cold.fog_c` × their strengths. Under
//!   a roof it is brought `cold.roof_pm` of the way to comfort. A test aid
//!   ([`set_override`]) sets it outright.
//! - **Losing warmth**: by the degrees under `cold.comfort_c`, at
//!   `cold.loss_pm_min` a degree (per mille of a deadly chill a minute),
//!   × (1 + the soak × `cold.wet_pm` + the wind felt × `cold.wind_pm`), ×
//!   what its cover lets through (1 − [`keep_pm`]: worn cloth, mail and
//!   plate by the share of the body each piece covers, cloth less when
//!   soaked, plate colder than nothing when soaked; and its fat), × its
//!   kind's feeling for cold ([`feels_pm`]: the undead, the skeleton and the
//!   automaton none, the orc less).
//! - **Gaining it**: the body's own heat (`cold.rest_pm_min`), its effort
//!   (`cold.effort_pm_min` at full), fire near it (`cold.fire_pm_min` a
//!   unit; a body aflame is several) and a surge of adrenaline.
//! - **What it does**, by stages (the browser's, but for the hands and the
//!   numbing): from `cold.shiver_pm` it shivers (its wind drains, its aim
//!   shakes, its voice) and its hands stiffen ([`hands_pm`]: its push and
//!   grip, `pain::fit_pm`, lose up to `cold.grip_pm` at a deadly chill);
//!   from `cold.tired_pm` it tires and slows; from `cold.numb_pm` it numbs
//!   ([`numb_pm`]: its pain dulled by up to `cold.numb_pain_pm`) and
//!   stumbles. No frostbite and no heat stroke (the design asks for
//!   neither).
//! - **Ticking**: nothing ticks here. The page sends a `warm` line for both
//!   bodies about twice a second (what only it sees: the hour, each body's
//!   soak, the wind at it, fire near it, its effort, a roof over it); each
//!   settles the body's chill to now at its old rate and works out the new
//!   rate (one transaction, [`warm`]). Readers settle by the rate
//!   ([`chill_at`]), so a strike reads a chill as fresh as the last line.

use std::sync::atomic::{AtomicI32, Ordering};

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, BodyId, Place, Warmth};

/// A deadly chill, in the row's units.
pub const FULL: i64 = 1_000_000;

/// What the page says of one body in a `warm` line: its soak (per mille;
/// over 1000 wading deep or swimming), the wind at it after its shelter
/// (per mille of `gale.speed_mm_s`), the fire's heat at it (per mille of
/// one unit: about a torch in the hand, a brazier at arm's length 800;
/// a body aflame is 3000), its
/// effort (per mille) and whether a roof is over it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Facts {
    pub wet: u16,
    pub wind: u16,
    pub fire: u16,
    pub effort: u16,
    pub roof: bool,
}

/// The `cold.*` tuning values, as stored (thousandths of their names'
/// units).
#[derive(Clone, Debug, PartialEq)]
pub struct Knobs {
    pub comfort_c: i64,
    pub day_c: i64,
    pub night_c: i64,
    pub rain_c: i64,
    pub snow_c: i64,
    pub fog_c: i64,
    pub roof_pm: i64,
    pub loss_pm_min: i64,
    pub wet_pm: i64,
    pub wind_pm: i64,
    pub rest_pm_min: i64,
    pub effort_pm_min: i64,
    pub fire_pm_min: i64,
    pub adren_pm_min: i64,
    pub cloth_keep_pm: i64,
    pub mail_keep_pm: i64,
    pub plate_keep_pm: i64,
    pub cloth_wet_pm: i64,
    pub plate_wet_pm: i64,
    pub fat_pm: i64,
    pub keep_most_pm: i64,
    pub orc_pm: i64,
}

impl Knobs {
    pub fn from(values: &[(String, i64)]) -> Knobs {
        let v = |key: &str| values.iter().find(|(k, _)| k == key).map_or(0, |(_, v)| *v);
        Knobs {
            comfort_c: v("cold.comfort_c"),
            day_c: v("cold.day_c"),
            night_c: v("cold.night_c"),
            rain_c: v("cold.rain_c"),
            snow_c: v("cold.snow_c"),
            fog_c: v("cold.fog_c"),
            roof_pm: v("cold.roof_pm"),
            loss_pm_min: v("cold.loss_pm_min"),
            wet_pm: v("cold.wet_pm"),
            wind_pm: v("cold.wind_pm"),
            rest_pm_min: v("cold.rest_pm_min"),
            effort_pm_min: v("cold.effort_pm_min"),
            fire_pm_min: v("cold.fire_pm_min"),
            adren_pm_min: v("cold.adren_pm_min"),
            cloth_keep_pm: v("cold.cloth_keep_pm"),
            mail_keep_pm: v("cold.mail_keep_pm"),
            plate_keep_pm: v("cold.plate_keep_pm"),
            cloth_wet_pm: v("cold.cloth_wet_pm"),
            plate_wet_pm: v("cold.plate_wet_pm"),
            fat_pm: v("cold.fat_pm"),
            keep_most_pm: v("cold.keep_most_pm"),
            orc_pm: v("cold.orc_pm"),
        }
    }
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs::from(&crate::tuning::effective_in(r)?))
    }
    /// At the knobs' defaults (tests and tools).
    pub fn defaults() -> Knobs {
        let values: Vec<(String, i64)> = crate::tuning::KNOBS.iter().map(|k| (k.key.to_string(), k.default)).collect();
        Knobs::from(&values)
    }
}

/// The test aid's air (milli-°C), `i32::MIN` for none: the backtick
/// panel's place-temperature override. Kept by this server process only.
static OVERRIDE_MC: AtomicI32 = AtomicI32::new(i32::MIN);

/// A `coldair` line: the air set to `mc` milli-°C everywhere (roof or not),
/// or (None) back to the weather's.
pub fn set_override(mc: Option<i32>) {
    OVERRIDE_MC.store(mc.unwrap_or(i32::MIN), Ordering::Relaxed);
}

/// The override, if set.
pub fn override_mc() -> Option<i32> {
    let v = OVERRIDE_MC.load(Ordering::Relaxed);
    (v != i32::MIN).then_some(v)
}

/// The air (milli-°C) at hour `hour_cm` (hundredths of an hour) under the
/// grid's `rain`, `snow` and `fog` (per mille), under a roof or not.
pub fn air_mc(hour_cm: u16, rain: i64, snow: i64, fog: i64, roof: bool, k: &Knobs) -> i64 {
    if let Some(mc) = override_mc() {
        return i64::from(mc);
    }
    // warmest at 16 h, coldest at 4 h (a cosine through the day)
    let h = f64::from(hour_cm.min(2400)) / 100.0;
    let up = 0.5 + 0.5 * ((h - 16.0) / 24.0 * std::f64::consts::TAU).cos();
    let base = k.night_c + ((k.day_c - k.night_c) as f64 * up).round() as i64;
    let air = base - k.rain_c * rain.clamp(0, 1000) / 1000 - k.snow_c * snow.clamp(0, 1000) / 1000 - k.fog_c * fog.clamp(0, 1000) / 1000;
    if roof && air < k.comfort_c {
        air + (k.comfort_c - air) * k.roof_pm / 1_000_000
    } else {
        air
    }
}

/// How much a kind feels the cold, per mille: a man or a woman all of it,
/// the orc `cold.orc_pm` (its hide), the undead, the skeleton and the
/// automaton none.
pub fn feels_pm(kind: u8, k: &Knobs) -> i64 {
    use crate::creature::{AUTOMATON, ORC, SKELETON, UNDEAD};
    match kind {
        UNDEAD | SKELETON | AUTOMATON => 0,
        ORC => (k.orc_pm / 1000).clamp(0, 2000),
        _ => 1000,
    }
}

/// The share of the body each armour piece covers, per cent (by
/// `armour::PIECE_NAMES`' order; they add to 100).
const COVERS: [i64; crate::armour::PIECES] = [8, 3, 25, 10, 4, 4, 3, 3, 3, 3, 8, 8, 5, 5, 4, 4];

/// How much of its warmth what `body` wears and its fat keep in, per mille
/// (soaked `wet` per mille): each worn piece by its share of the body and
/// its stuff (cloth `cold.cloth_keep_pm`, less soaked by `cold.cloth_wet_pm`
/// of it; mail `cold.mail_keep_pm`; plate `cold.plate_keep_pm`, less soaked
/// by `cold.plate_wet_pm` of it, so colder than bare skin when wet); fat
/// over the default's `cold.fat_pm` a 1000 more (less under it); at most
/// `cold.keep_most_pm`, at least −500.
pub fn keep_pm(r: &ArenaRead<'_>, body: BodyId, wet: i64, fat: i64, k: &Knobs) -> fold3::Result<i64> {
    let wet = wet.clamp(0, 1000);
    let mut keep = 0i64;
    // (performance pass, slice 4: the items on it, not every item)
    for (_, item) in crate::items::held(r, crate::schema::Holder::Body(body))? {
        let Place::Armour { body: b, piece } = item.at else { continue };
        if b != body || usize::from(piece) >= COVERS.len() {
            continue;
        }
        let suit = crate::armour::SUITS.iter().position(|s| *s == item.weapon).unwrap_or(0) as u8;
        let Some((stuff, _)) = crate::armour::spec(suit, piece) else { continue };
        use crate::armour::Stuff;
        let pm = match stuff {
            Stuff::Cloth => k.cloth_keep_pm / 1000 * (1000 - wet * k.cloth_wet_pm / 1_000_000) / 1000,
            Stuff::Mail => k.mail_keep_pm / 1000,
            // (shellshock: a sealed, lined suit keeps warmth as padding does)
            Stuff::Ceramic => k.cloth_keep_pm / 1000,
            Stuff::Plate | Stuff::Iron => k.plate_keep_pm / 1000 * (1000 - wet * k.plate_wet_pm / 1_000_000) / 1000,
        };
        keep += pm * COVERS[usize::from(piece)] / 100;
    }
    keep += (fat - 1000) * k.fat_pm / 1_000_000;
    Ok(keep.clamp(-500, k.keep_most_pm / 1000))
}

/// The chill (millionths) of `row` at `now_ms`: its chill then moved by
/// its rate since, held to 0..[`FULL`].
pub fn chill_at(row: &Warmth, now_ms: u64) -> i64 {
    let dt = i64::try_from(now_ms.saturating_sub(row.at_ms)).unwrap_or(i64::MAX / 2).min(600_000);
    (i64::from(row.chill) + i64::from(row.rate) * dt / 1000).clamp(0, FULL)
}

/// `body`'s chill now (millionths), as `r` holds it; 0 with no row.
pub fn chill_of(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    Ok(r.warmth.get(&body)?.map_or(0, |w| chill_at(&w, now_ms)))
}

/// How deep into a stage a chill is, per mille: 0 at its `line` (per mille
/// of a deadly chill, a knob as stored: thousandths) and under, 1000 at a
/// deadly chill.
pub fn depth_pm(chill: i64, line_k: i64) -> i64 {
    let line = (line_k / 1000).clamp(0, 999) * 1000;
    if chill <= line {
        return 0;
    }
    ((chill - line) * 1000 / (FULL - line)).min(1000)
}

/// The rate (millionths a second) a body's chill changes at, by the air
/// (`air` milli-°C), what it wears (`keep` per mille), its kind (`feels`
/// per mille), what the page says of it and whether it surges.
pub fn rate_of(air: i64, keep: i64, feels: i64, f: &Facts, surging: bool, k: &Knobs) -> i64 {
    if feels <= 0 {
        return 0;
    }
    let below = (k.comfort_c - air).max(0);
    // the loss, millionths a minute: degrees × the rate a degree, × wet and
    // wind, × what the cover lets through, × how much the kind feels
    let mult = 1000 + i64::from(f.wet) * k.wet_pm / 1_000_000 + i64::from(f.wind.min(1500)) * k.wind_pm / 1_000_000;
    let loss = below * k.loss_pm_min / 1000 * mult / 1000 * (1000 - keep) / 1000 * feels / 1000;
    // the gain, millionths a minute
    let gain = k.rest_pm_min
        + i64::from(f.effort.min(1000)) * k.effort_pm_min / 1000
        + i64::from(f.fire.min(5000)) * k.fire_pm_min / 1000
        + if surging { k.adren_pm_min } else { 0 };
    (loss - gain) / 60
}

/// A `warm` line: each body's chill settled to now at its old rate, and its
/// new rate from the air (the hour `hour_cm`, the grid's weather), what it
/// wears, its kind and `facts`. A body that is dead or gone is skipped; a
/// kind that feels no cold has no row. One transaction; the `warmth`
/// frame's rows after.
pub fn warm(db: &Db<Arena>, hour_cm: u16, facts: &[(BodyId, Facts)], now_ms: u64) -> Result<Vec<FrameRow>, String> {
    db.write(|tx| -> fold3::Result<Vec<FrameRow>> {
        let r = tx.read();
        let k = Knobs::read(&r)?;
        let clock = r.grid_clock.get(&0)?.unwrap_or_default();
        // (weather, slice 9: the run's hour is the one hour; the page's
        // only where no weather was drawn)
        let hour_cm = crate::weather::hour_of(&r)?.unwrap_or(hour_cm);
        let mut writes = Vec::new();
        for (body, f) in facts {
            if !r.bodies.contains(body)? || r.deaths.get(body)?.is_some() {
                continue;
            }
            let build = crate::build::of(&r, *body)?;
            let feels = feels_pm(build.kind, &k);
            let had = r.warmth.get(body)?;
            if feels == 0 {
                if had.is_some() {
                    writes.push((*body, None));
                }
                continue;
            }
            let chill = had.map_or(0, |w| chill_at(&w, now_ms));
            let air = air_mc(hour_cm, i64::from(clock.rain), i64::from(clock.snow), i64::from(clock.fog), f.roof, &k);
            let keep = keep_pm(&r, *body, i64::from(f.wet), i64::from(build.fat), &k)?;
            let surging = r.pains.get(body)?.is_some_and(|p| crate::pain::surging(&p, now_ms));
            let mut rate = rate_of(air, keep, feels, f, surging, &k);
            // a warm body warming stays warm (the rate kept 0, so a strike
            // reads 0 and no frame says it is changing)
            if chill == 0 && rate < 0 {
                rate = 0;
            }
            let row = Warmth {
                chill: chill as i32,
                at_ms: now_ms,
                rate: rate.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
                air_mc: air.clamp(-100_000, 100_000) as i32,
            };
            if had != Some(row) {
                writes.push((*body, Some(row)));
            }
        }
        for (body, row) in writes {
            match row {
                Some(w) => tx.warmth.upsert(body, w)?,
                None => {
                    tx.warmth.remove(&body)?;
                }
            }
        }
        frame_rows(&tx.read(), now_ms)
    })
    .map_err(|e| format!("could not warm: {e}"))
}

/// A test aid (the ` menu's "chill me" / "warm me"): `body`'s chill set to
/// `pm` per mille of a deadly chill now, its rate kept. The frame's rows
/// after.
pub fn set_chill(db: &Db<Arena>, body: BodyId, pm: i64, now_ms: u64) -> Result<Vec<FrameRow>, String> {
    if !(0..=1000).contains(&pm) {
        return Err("a chill is 0..=1000 per mille".into());
    }
    db.write(|tx| -> fold3::Result<Vec<FrameRow>> {
        if tx.read().bodies.contains(&body)? {
            let had = tx.read().warmth.get(&body)?;
            tx.warmth.upsert(
                body,
                Warmth {
                    chill: (pm * 1000) as i32,
                    at_ms: now_ms,
                    rate: if pm == 0 { 0 } else { had.map_or(0, |w| w.rate) },
                    air_mc: had.map_or(15_000, |w| w.air_mc),
                },
            )?;
        }
        frame_rows(&tx.read(), now_ms)
    })
    .map_err(|e| format!("could not set the chill: {e}"))
}

/// `body`'s hands, per mille: 1000 less `cold.grip_pm` × how deep past the
/// shiver line its chill is (exactly 1000 for a warm body), for its push and
/// grip (`pain::fit_pm`).
pub fn hands_pm(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    let chill = chill_of(r, body, now_ms)?;
    if chill == 0 {
        return Ok(1000);
    }
    let d = depth_pm(chill, crate::tuning::value_in(r, "cold.shiver_pm")?);
    Ok(1000 - d * (crate::tuning::value_in(r, "cold.grip_pm")? / 1000).clamp(0, 1000) / 1000)
}

/// How much of its pain `body` feels, per mille: 1000 less
/// `cold.numb_pain_pm` × how deep past the numb line its chill is (exactly
/// 1000 for a warm body).
pub fn numb_pm(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    let chill = chill_of(r, body, now_ms)?;
    if chill == 0 {
        return Ok(1000);
    }
    let d = depth_pm(chill, crate::tuning::value_in(r, "cold.numb_pm")?);
    Ok(1000 - d * (crate::tuning::value_in(r, "cold.numb_pain_pm")? / 1000).clamp(0, 1000) / 1000)
}

/// One `warmth` frame row: the body, its chill (per mille), the rate it is
/// changing at (per mille a minute, signed) and its air (tenths of a °C).
pub type FrameRow = (BodyId, i64, i64, i64);

/// The `warmth` frame's rows at `now_ms`.
pub fn frame_rows(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<FrameRow>> {
    let mut out = Vec::new();
    for row in r.warmth.iter() {
        let (body, w) = row?;
        out.push((body, chill_at(&w, now_ms) / 1000, i64::from(w.rate) * 60 / 1000, i64::from(w.air_mc) / 100));
    }
    Ok(out)
}
