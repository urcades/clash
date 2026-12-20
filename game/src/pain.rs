//! Pain and adrenaline (blood, slice 3).
//!
//! - One pain level per body (`pains`), raised by each blow by what it did
//!   ([`Knobs::of_blow`]: per voxel removed or crushed, by tissue, bone most;
//!   a bruise a little; a bone newly broken a lot), fading by half every
//!   `pain.fade_ms` ([`level_at`]); open wounds keep an ache under it.
//! - Flinch: a blow whose pain reaches `pain.flinch`, or that bites or
//!   breaks bone, flinches the body `pain.flinch_ms`: its strikes are
//!   refused meanwhile, and the browser drops its windup and pushes it back
//!   as a parry does (not the parry's opened state).
//! - Wear: pain past the threshold (`pain.threshold` × the body's grit)
//!   weakens its push and grip ([`fit_pm`]: exactly 1000 with no pain, so a
//!   body in no pain strikes as it always did), shakes its aim and slows
//!   its recovery (the browser's). Grit grows by a share of each blow's
//!   pain past the threshold.
//! - Adrenaline: a serious wound on a body that lived through the blow
//!   starts a surge (`adren.surge_ms`) unless one runs or its crash has not
//!   ended: wear and woozy held off, push and grip raised by
//!   `adren.boost_pm`, and no faint from blood until it ends
//!   (`blood::settle`); then the crash (`adren.crash_ms`, the browser's:
//!   wind to nothing).
//! - (Weather, slice 6) A cold body's hands push and grip worse
//!   (`cold::hands_pm` in [`fit_pm`]) and a numb one feels less pain
//!   (`cold::numb_pm` in [`pain_of`]).
//! - Creature hook: an undead body feels no pain and gets no surge; a
//!   creature's own pain values per tissue would replace [`Knobs::per`].

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Pain, Profile, Tissue};

/// The `pain.*` and `adren.*` tuning values, in their own units.
#[derive(Clone, Debug, PartialEq)]
pub struct Knobs {
    pub flesh: i64,
    pub nerve: i64,
    pub bone: i64,
    pub bruise: i64,
    pub broken: i64,
    pub most: i64,
    pub fade_ms: u64,
    pub ache: i64,
    pub flinch: i64,
    pub flinch_ms: u64,
    pub threshold: i64,
    pub wear_span: i64,
    pub push_pm: i64,
    pub grit_grow_ppm: i64,
    pub grit_max: i64,
    pub wrap: i64,
    pub surge_ms: u64,
    pub boost_pm: i64,
    pub crash_ms: u64,
    /// (Fix-ups, call 5) A rib newly broken; the ache each broken rib keeps.
    pub rib: i64,
    pub rib_ache: i64,
}

impl Knobs {
    pub fn from(values: &[(impl AsRef<str>, i64)]) -> Knobs {
        let v = |key: &str| values.iter().find(|(k, _)| k.as_ref() == key).map_or(0, |(_, v)| *v).max(0);
        Knobs {
            flesh: v("pain.flesh") / 1000,
            nerve: v("pain.nerve") / 1000,
            bone: v("pain.bone") / 1000,
            bruise: v("pain.bruise") / 1000,
            broken: v("pain.break") / 1000,
            most: v("pain.most") / 1000,
            fade_ms: (v("pain.fade_ms") / 1000) as u64,
            ache: v("pain.ache"),
            flinch: v("pain.flinch") / 1000,
            flinch_ms: (v("pain.flinch_ms") / 1000) as u64,
            threshold: v("pain.threshold") / 1000,
            wear_span: v("pain.wear_span") / 1000,
            push_pm: v("pain.push_pm") / 1000,
            grit_grow_ppm: v("pain.grit_grow_ppm") / 1000,
            grit_max: v("pain.grit_max_pm") / 1000,
            wrap: v("pain.wrap") / 1000,
            surge_ms: (v("adren.surge_ms") / 1000) as u64,
            boost_pm: v("adren.boost_pm") / 1000,
            crash_ms: (v("adren.crash_ms") / 1000) as u64,
            rib: v("pain.rib") / 1000,
            rib_ache: v("pain.rib_ache") / 1000,
        }
    }

    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs::from(&crate::tuning::snapshot_in(r)?))
    }

    /// At the knobs' defaults (tests and tools).
    pub fn defaults() -> Knobs {
        let values: Vec<(String, i64)> =
            crate::tuning::KNOBS.iter().map(|k| (k.key.to_string(), k.default)).collect();
        Knobs::from(&values)
    }

    /// The pain one voxel of `t` removed or crushed gives. Creature hook: a
    /// creature's pain per tissue.
    pub fn per(&self, t: Tissue) -> i64 {
        match t {
            Tissue::Bone => self.bone,
            Tissue::Nerve | Tissue::Sense => self.nerve,
            Tissue::Armor | Tissue::EyeLeft | Tissue::EyeRight => self.flesh / 2,
            _ => self.flesh,
        }
    }
}

/// `row`'s pain at `now_ms`: its level halved every `fade_ms` since.
pub fn level_at(row: &Pain, now_ms: u64, k: &Knobs) -> i64 {
    let dt = now_ms.saturating_sub(row.at_ms) as f64;
    if row.level <= 0 || k.fade_ms == 0 {
        return row.level.max(0);
    }
    (row.level as f64 * 0.5f64.powf(dt / k.fade_ms as f64)).round() as i64
}

/// `body`'s pain now, with the ache its open wounds keep (µl/s × `ache`
/// per million) and its broken ribs (`rib_ache` each, fix-ups call 5), as
/// `r` holds it; 0 for the undead.
pub fn pain_of(r: &ArenaRead<'_>, body: BodyId, now_ms: u64, k: &Knobs) -> fold3::Result<i64> {
    if !crate::creature::row_of(r, body)?.feels {
        return Ok(0);
    }
    let level = r.pains.get(&body)?.map_or(0, |p| level_at(&p, now_ms, k));
    let ribs = crate::breaks::ribs_broken(r, body)? as i64 * k.rib_ache;
    if level == 0 && ribs == 0 && r.wounds.range((body, 0)..=(body, u32::MAX)).next().is_none() {
        return Ok(0);
    }
    let wounds = crate::wounds::of(r, body)?;
    // (the bow, slice 3: a wound an arrow plugs drains a step less)
    let plugged = crate::lodged::plugged(r, body, &wounds)?;
    // (cords: a wound in a numb part does not ache)
    let numb = crate::cords::numb(r, body)?;
    let open: u64 = wounds
        .iter()
        .filter(|(_, w)| !crate::cords::is_numb(numb, w.part))
        .map(|(seq, w)| crate::bandage::open_drain_as(w, plugged.contains(seq)))
        .sum();
    let ache = (open as i64).saturating_mul(k.ache) / 1_000_000 + ribs;
    // (weather, slice 6: a numb body feels less of it)
    let numb = crate::cold::numb_pm(r, body, now_ms)?;
    Ok(if numb < 1000 { level.max(ache) * numb / 1000 } else { level.max(ache) })
}

/// How worn `pain` makes a body of `grit`, per mille (0 below the
/// threshold, 1000 at `wear_span` past it).
pub fn wear_pm(pain: i64, grit: u16, k: &Knobs) -> i64 {
    let threshold = k.threshold * i64::from(grit) / 1000;
    if pain <= threshold || k.wear_span <= 0 {
        return 0;
    }
    ((pain - threshold) * 1000 / k.wear_span).min(1000)
}

/// Is `row` surging at `now_ms`?
pub fn surging(row: &Pain, now_ms: u64) -> bool {
    now_ms < row.surge_until
}

/// `body`'s push and grip, per mille, as `r` holds it at `now_ms`: 1000 +
/// the surge's boost while it surges, else 1000 less its wear's share of
/// `push_pm`. Exactly 1000 for a body in no pain (and for the undead), so
/// a strike by or on it is resolved as it always was.
pub fn fit_pm(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    // (weather, slice 6: cold hands push and grip worse; exactly 1000 warm)
    let hands = crate::cold::hands_pm(r, body, now_ms)?;
    let fit = fit_pm_uncold(r, body, now_ms)?;
    Ok(if hands < 1000 { fit * hands / 1000 } else { fit })
}

/// [`fit_pm`] but for the cold.
fn fit_pm_uncold(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    // (creatures, slice 4: a kind that slows as its fluid runs low, the
    // automaton, pushes at its share of what is left below its line)
    let slow = crate::creature::slowed_pm(r, body)?;
    if slow < 1000 {
        return Ok(slow * fit_pm_of_pain(r, body, now_ms)? / 1000);
    }
    fit_pm_of_pain(r, body, now_ms)
}

/// [`fit_pm`] by pain alone.
fn fit_pm_of_pain(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<i64> {
    let row = r.pains.get(&body)?;
    if row.is_none()
        && r.wounds.range((body, 0)..=(body, u32::MAX)).next().is_none()
        && crate::breaks::ribs_broken(r, body)? == 0
    {
        return Ok(1000);
    }
    let k = Knobs::read(r)?;
    if row.is_some_and(|p| surging(&p, now_ms)) {
        return Ok(1000 + k.boost_pm);
    }
    let grit = r.profiles.get(&body)?.unwrap_or_default().grit;
    let wear = wear_pm(pain_of(r, body, now_ms, &k)?, grit, &k);
    Ok(1000 - wear * k.push_pm / 1000)
}

/// Is `body` flinched at `now_ms`?
pub fn flinched(r: &ArenaRead<'_>, body: BodyId, now_ms: u64) -> fold3::Result<bool> {
    Ok(r.pains.get(&body)?.is_some_and(|p| now_ms < p.flinch_until))
}

/// What a blow did to one body, for its pain.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Blow {
    /// The pain it gives ([`Knobs::per`] summed, bruises, breaks).
    pub pain: i64,
    /// It bit or broke bone.
    pub bone: bool,
    /// A serious wound: an artery, a bleeding neck, a limb part cut free, a
    /// bone broken through, the heart or a lung opened.
    pub serious: bool,
}

/// `body` takes `blow` at `now_ms` (read with this transaction's writes):
/// its pain rises (to `most`), a hard enough blow or bone flinches it, a
/// serious wound starts a surge unless one runs or its crash has not
/// ended, and grit grows by a share of the pain past its threshold. The
/// undead feel none of it; a dead body is left alone.
pub fn take(tx: &mut ArenaWrite<'_>, body: BodyId, blow: Blow, now_ms: u64, k: &Knobs) -> fold3::Result<()> {
    let profile = tx.profiles.get(&body)?.unwrap_or_default();
    if !crate::creature::row(profile.kind).feels || tx.deaths.get(&body)?.is_some() || (blow.pain <= 0 && !blow.serious) {
        return Ok(());
    }
    let mut row = tx.pains.get(&body)?.unwrap_or_default();
    let before = level_at(&row, now_ms, k);
    let level = (before + blow.pain).min(k.most);
    row.level = level;
    row.at_ms = now_ms;
    if blow.pain >= k.flinch || blow.bone {
        row.flinch_until = row.flinch_until.max(now_ms + k.flinch_ms);
    }
    if blow.serious && !surging(&row, now_ms) && now_ms >= row.crash_until {
        row.surge_until = now_ms + k.surge_ms;
        row.crash_until = row.surge_until + k.crash_ms;
    }
    tx.pains.upsert(body, row)?;
    // (grit grows through use: the pain taken past its threshold)
    let threshold = k.threshold * i64::from(profile.grit) / 1000;
    let past = level - threshold.max(before);
    if past > 0 && k.grit_grow_ppm > 0 {
        let grown = (i64::from(profile.grit) + past * k.grit_grow_ppm / 1000).min(k.grit_max);
        if grown > i64::from(profile.grit) {
            tx.profiles.upsert(body, Profile { grit: grown as u16, ..profile })?;
        }
    }
    Ok(())
}

/// A wrap eases `body`'s pain a little (`pain.wrap`).
pub fn eased(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    let Some(mut row) = tx.pains.get(&body)? else {
        return Ok(());
    };
    let k = Knobs::read(&tx.read())?;
    row.level = (level_at(&row, now_ms, &k) - k.wrap).max(0);
    row.at_ms = now_ms;
    tx.pains.upsert(body, row)
}

/// A test aid (the ` menu): `body`'s pain is `level` now.
pub fn set_pain(db: &Db<Arena>, body: BodyId, level: i64, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let row = tx.pains.get(&body)?.unwrap_or_default();
        tx.pains.upsert(body, Pain { level: level.max(0), at_ms: now_ms, ..row })
    })
    .map_err(|e| format!("could not set the pain: {e}"))
}

/// A test aid (the ` menu): `body` surges now, as a serious wound would.
pub fn surge(db: &Db<Arena>, body: BodyId, now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let k = Knobs::read(&tx.read())?;
        let mut row = tx.pains.get(&body)?.unwrap_or_default();
        if row.at_ms == 0 && row.level == 0 {
            row.at_ms = now_ms;
        }
        row.surge_until = now_ms + k.surge_ms;
        row.crash_until = row.surge_until + k.crash_ms;
        tx.pains.upsert(body, row)
    })
    .map_err(|e| format!("could not start a surge: {e}"))
}

/// The ` menu's grit for `body` (500..=3000 per mille).
pub fn set_grit(db: &Db<Arena>, body: BodyId, pm: u16) -> Result<(), String> {
    if !(500..=3000).contains(&pm) {
        return Err("grit is 500..=3000".into());
    }
    db.write(|tx| {
        let p = tx.profiles.get(&body)?.unwrap_or_default();
        tx.profiles.upsert(body, Profile { grit: pm, ..p })
    })
    .map_err(|e| format!("could not set grit: {e}"))
}

/// The `pain` frame's rows at `now_ms`: per body with blood, its pain
/// now, its wear (per mille), and the milliseconds left of its flinch,
/// surge and crash, and its grit.
#[allow(clippy::type_complexity)]
pub fn frame_rows(r: &ArenaRead<'_>, now_ms: u64) -> fold3::Result<Vec<(BodyId, i64, i64, u64, u64, u64, u16)>> {
    let k = Knobs::read(r)?;
    let mut out = Vec::new();
    for row in r.blood.iter() {
        let (body, _) = row?;
        let p = r.pains.get(&body)?.unwrap_or_default();
        let grit = r.profiles.get(&body)?.unwrap_or_default().grit;
        let pain = pain_of(r, body, now_ms, &k)?;
        let left = |until: u64| until.saturating_sub(now_ms);
        out.push((body, pain, wear_pm(pain, grit, &k), left(p.flinch_until), left(p.surge_until), left(p.crash_until).saturating_sub(left(p.surge_until)), grit));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::memory;

    fn spawned() -> Db<Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn take_now(db: &Db<Arena>, body: BodyId, blow: Blow, now: u64) {
        let k = Knobs::defaults();
        db.write(|tx| take(tx, body, blow, now, &k)).unwrap();
    }

    fn row(db: &Db<Arena>, body: BodyId) -> Pain {
        db.read(|r| r.pains.get(&body)).unwrap().unwrap_or_default()
    }

    #[test]
    fn pain_fades_by_half_each_fade() {
        let k = Knobs::defaults();
        let p = Pain { level: 800, at_ms: 1000, ..Pain::default() };
        assert_eq!(level_at(&p, 1000, &k), 800);
        assert_eq!(level_at(&p, 1000 + k.fade_ms, &k), 400);
        assert_eq!(level_at(&p, 1000 + 2 * k.fade_ms, &k), 200);
    }

    #[test]
    fn bone_hurts_most() {
        let k = Knobs::defaults();
        assert!(k.per(Tissue::Bone) > k.per(Tissue::Nerve));
        assert!(k.per(Tissue::Nerve) > k.per(Tissue::Muscle));
        assert!(k.per(Tissue::Muscle) > k.bruise);
    }

    #[test]
    fn no_pain_is_exactly_1000_and_wear_weakens_the_push() {
        let db = spawned();
        assert_eq!(db.read(|r| fit_pm(r, PLAYER, 5000)).unwrap(), 1000);
        set_pain(&db, PLAYER, 200, 5000).unwrap(); // under the threshold
        assert_eq!(db.read(|r| fit_pm(r, PLAYER, 5000)).unwrap(), 1000);
        set_pain(&db, PLAYER, 900, 5000).unwrap(); // a whole wear_span past it
        assert_eq!(db.read(|r| fit_pm(r, PLAYER, 5000)).unwrap(), 650);
        // more grit, less wear
        set_grit(&db, PLAYER, 2000).unwrap();
        assert!(db.read(|r| fit_pm(r, PLAYER, 5000)).unwrap() > 650);
    }

    #[test]
    fn a_hard_blow_or_bone_flinches() {
        let db = spawned();
        take_now(&db, CLONE, Blow { pain: 50, ..Blow::default() }, 1000);
        assert!(!db.read(|r| flinched(r, CLONE, 1000)).unwrap());
        take_now(&db, CLONE, Blow { pain: 50, bone: true, ..Blow::default() }, 2000);
        assert!(db.read(|r| flinched(r, CLONE, 2100)).unwrap());
        assert!(!db.read(|r| flinched(r, CLONE, 2500)).unwrap());
        take_now(&db, CLONE, Blow { pain: 300, ..Blow::default() }, 3000);
        assert!(db.read(|r| flinched(r, CLONE, 3100)).unwrap());
    }

    #[test]
    fn a_serious_wound_surges_once_then_crashes() {
        let db = spawned();
        let k = Knobs::defaults();
        take_now(&db, CLONE, Blow { pain: 100, serious: true, ..Blow::default() }, 1000);
        let p = row(&db, CLONE);
        assert_eq!((p.surge_until, p.crash_until), (1000 + k.surge_ms, 1000 + k.surge_ms + k.crash_ms));
        assert_eq!(db.read(|r| fit_pm(r, CLONE, 2000)).unwrap(), 1000 + k.boost_pm);
        // a second during the surge does not stack, nor one in the crash
        take_now(&db, CLONE, Blow { pain: 100, serious: true, ..Blow::default() }, 3000);
        assert_eq!(row(&db, CLONE).surge_until, p.surge_until);
        take_now(&db, CLONE, Blow { pain: 100, serious: true, ..Blow::default() }, p.surge_until + 100);
        assert_eq!(row(&db, CLONE).surge_until, p.surge_until);
        // after the crash, a new one
        take_now(&db, CLONE, Blow { pain: 100, serious: true, ..Blow::default() }, p.crash_until + 1);
        assert_eq!(row(&db, CLONE).surge_until, p.crash_until + 1 + k.surge_ms);
    }

    #[test]
    fn the_surge_holds_off_a_faint_until_it_ends() {
        let db = spawned();
        surge(&db, CLONE, 1000).unwrap();
        crate::blood::set_left(&db, CLONE, 100, 1000).unwrap();
        assert!(db.read(|r| r.down.get(&CLONE)).unwrap().is_none(), "grace");
        let end = row(&db, CLONE).surge_until;
        crate::blood::pulse(&db, &[CLONE], end + 10).unwrap();
        assert_eq!(db.read(|r| r.down.get(&CLONE)).unwrap(), Some(crate::blood::FAINT));
    }

    #[test]
    fn grit_grows_through_pain_survived_and_the_undead_feel_none() {
        let db = spawned();
        take_now(&db, PLAYER, Blow { pain: 800, ..Blow::default() }, 1000);
        let grit = db.read(|r| r.profiles.get(&PLAYER)).unwrap().unwrap().grit;
        assert!(grit > 1000, "{grit}");
        crate::blood::set_undead(&db, CLONE, true).unwrap();
        take_now(&db, CLONE, Blow { pain: 800, serious: true, bone: true }, 1000);
        assert_eq!(row(&db, CLONE), Pain::default());
        assert_eq!(db.read(|r| fit_pm(r, CLONE, 1000)).unwrap(), 1000);
    }

    #[test]
    fn a_wrap_eases_pain() {
        let db = spawned();
        set_pain(&db, PLAYER, 500, 1000).unwrap();
        db.write(|tx| eased(tx, PLAYER, 1000)).unwrap();
        assert_eq!(row(&db, PLAYER).level, 500 - Knobs::defaults().wrap);
    }

    #[test]
    fn the_pain_lines_parse() {
        use crate::wire::{ClientMsg, parse};
        assert_eq!(parse("pain 1 600"), Ok(ClientMsg::PainTo(PLAYER, 600)));
        assert_eq!(parse("surge 2"), Ok(ClientMsg::Surge(CLONE)));
        assert_eq!(parse("grit 2 1500"), Ok(ClientMsg::Grit(CLONE, 1500)));
        assert!(parse("grit 2 10").is_err());
    }
}
