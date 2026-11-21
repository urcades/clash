//! Blood (blood, pain and the insides, slice 1): each spawned body's blood
//! pool, what its open wounds drain, and what running short does.
//!
//! - The pool is counted from the body's mass at spawn ([`capacity_ul`]),
//!   full at every spawn, `R` and respawn ([`fill`]) and at the test
//!   arena's re-form after a kill ([`stub_heal`]).
//! - A wound drains by what it opened ([`Knobs::drain_of`]): a per-tissue
//!   vascular value times the voxels, plus a fixed rate for the artery it
//!   opened, by run ([`Run`]). The drain is worked out when the wound is
//!   made and kept on its row.
//! - Nothing ticks: [`settle`] drains for the time since the body was
//!   last settled (at most `bleed.max_step_ms`), at the top of a strike and
//!   in the `pulse` line the browser sends while a body bleeds. Closing
//!   the tab pauses the bleeding.
//! - Stages by blood left, thousandths of full: fine, woozy (below
//!   `bleed.woozy_pm`; the browser's alone: slower, no run or dash, less
//!   wind, a sway, the view closing), faint (at `bleed.faint_pm`: a `down`
//!   row, not conscious, lets go; it does not wake) and dead (at 0: a
//!   `down` row and a [`Cause::Bled`] death naming the worst wound).
//!
//! Creature hooks. Today every body is the human one; a body's
//! [`Profile`] holds only the undead switch. A creature would set, here:
//! - whether it has blood at all (a skeleton: no pool, no drain; a slime:
//!   no insides, so no vascular values and no arteries) — today
//!   [`fill`] gives every spawned body a pool;
//! - how much per kilogram (`bleed.ml_per_kg`; a giant or a dragon is
//!   heavier and so already holds more) and its colour (caustic blood is
//!   a look and, later, a hazard: the browser's `blood.js`);
//! - what running out does ([`settle`]: die; for the undead nothing; a
//!   later rule could slow it instead);
//! - its arteries (`sculpt::TRUNK_ARTERY` and the rest, laid by
//!   `voxels::lay_arteries`) and its organs (`voxels::tissue_at`);
//! - pain and adrenaline, which come in slice 3 (an undead body feels
//!   none and gets none).

use crate::anatomy::{
    HIPS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM, NECK, RIGHT_FOOT,
    RIGHT_HAND, RIGHT_LEG, TORSO, UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::schema::{
    ArenaRead, ArenaWrite, Blood, BodyId, Cause, Contact, Death, PartIx, Place, Profile, Tissue,
    Wound,
};

/// A `down` row's level: not conscious from blood loss.
pub const FAINT: u8 = 1;
/// A `down` row's level: dead from blood loss, or cut in half.
pub const DEAD: u8 = 2;

/// An artery's run, by where its wound is: what an opened artery (or a
/// limb's stump, by rule) drains. The upper runs bleed more than the
/// thinner ones below the elbow and the knee.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Run {
    Neck,
    Trunk,
    Arm,
    Forearm,
    Thigh,
    Shin,
}

/// The run of an artery at part-local row `cell_y` of `part`: the neck's,
/// the trunk's (torso and hips), the upper arm's, the forearm's (forearm
/// and hand), the thigh's (a leg above the knee) or the shin's (below it,
/// and the foot); `None` for the head and the fingers, which have none.
pub fn run_of(part: PartIx, cell_y: i16) -> Option<Run> {
    Some(match part {
        NECK => Run::Neck,
        TORSO | HIPS => Run::Trunk,
        UPPER_LEFT_ARM | UPPER_RIGHT_ARM => Run::Arm,
        LOWER_LEFT_ARM | LOWER_RIGHT_ARM | LEFT_HAND | RIGHT_HAND => Run::Forearm,
        LEFT_LEG | RIGHT_LEG if crate::rig::bone_of(part, cell_y) == part as usize => Run::Thigh,
        LEFT_LEG | RIGHT_LEG | LEFT_FOOT | RIGHT_FOOT => Run::Shin,
        _ => return None,
    })
}

/// Is `part` a limb part whose stump bleeds at its artery's rate by rule
/// (owner, 2026-11-21): a hand, a forearm, an upper arm, a foot or a leg.
pub fn is_limb(part: PartIx) -> bool {
    matches!(
        part,
        UPPER_LEFT_ARM
            | UPPER_RIGHT_ARM
            | LOWER_LEFT_ARM
            | LOWER_RIGHT_ARM
            | LEFT_HAND
            | RIGHT_HAND
            | LEFT_LEG
            | RIGHT_LEG
            | LEFT_FOOT
            | RIGHT_FOOT
    )
}

/// The `bleed.*` tuning values, in their own units.
#[derive(Clone, Debug, PartialEq)]
pub struct Knobs {
    /// Blood per kilogram of the body at spawn, microlitres per gram.
    pub ul_per_g: u64,
    /// Below this, thousandths of full, a body is woozy (the browser's).
    pub woozy_pm: i64,
    /// At or below this a body faints.
    pub faint_pm: i64,
    /// The most time one settle counts, ms.
    pub max_step_ms: u64,
    /// Microlitres a second per opened voxel, by tissue.
    pub muscle: u64,
    pub nerve: u64,
    pub brain: u64,
    pub lung: u64,
    pub gut: u64,
    pub heart: u64,
    /// Microlitres a second for an opened artery, by run.
    pub neck: u64,
    pub trunk: u64,
    pub arm: u64,
    pub forearm: u64,
    pub thigh: u64,
    pub shin: u64,
    /// Crushed flesh bleeds inside at this share of what it would cut
    /// open, per mille.
    pub crush_pm: u64,
}

impl Knobs {
    /// From the effective tuning values (`tuning::effective_in`).
    pub fn from(values: &[(String, i64)]) -> Knobs {
        let v = |key: &str| {
            values
                .iter()
                .find(|(k, _)| k == key)
                .map_or(0, |(_, v)| *v)
                .max(0)
        };
        let u = |key: &str| v(key) as u64;
        Knobs {
            ul_per_g: u("bleed.ml_per_kg") / 1000,
            woozy_pm: v("bleed.woozy_pm") / 1000,
            faint_pm: v("bleed.faint_pm") / 1000,
            max_step_ms: u("bleed.max_step_ms") / 1000,
            muscle: u("bleed.muscle"),
            nerve: u("bleed.nerve"),
            brain: u("bleed.brain"),
            lung: u("bleed.lung"),
            gut: u("bleed.gut"),
            heart: u("bleed.heart"),
            neck: u("bleed.artery_neck"),
            trunk: u("bleed.artery_trunk"),
            arm: u("bleed.artery_arm"),
            forearm: u("bleed.artery_forearm"),
            thigh: u("bleed.artery_thigh"),
            shin: u("bleed.artery_shin"),
            crush_pm: u("bleed.crush_pm") / 1000,
        }
    }

    /// At the knobs' defaults (for tests and tools).
    pub fn defaults() -> Knobs {
        let values: Vec<(String, i64)> = crate::tuning::KNOBS
            .iter()
            .map(|k| (k.key.to_string(), k.default))
            .collect();
        Knobs::from(&values)
    }

    /// As `r` holds them.
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        Ok(Knobs::from(&crate::tuning::effective_in(r)?))
    }

    /// Microlitres a second one opened voxel of `t` lets out: skin, fat,
    /// bone, armour and the eyes none; an artery voxel as the muscle it is
    /// (the artery itself is counted once, by [`Knobs::artery`]).
    pub fn vascular(&self, t: Tissue) -> u64 {
        match t {
            Tissue::Muscle | Tissue::Artery => self.muscle,
            Tissue::Nerve => self.nerve,
            Tissue::Brain => self.brain,
            Tissue::Lung => self.lung,
            Tissue::Gut => self.gut,
            Tissue::Heart => self.heart,
            Tissue::Skin
            | Tissue::Fat
            | Tissue::Bone
            | Tissue::Armor
            | Tissue::EyeLeft
            | Tissue::EyeRight => 0,
        }
    }

    /// Microlitres a second an opened artery of `run` lets out.
    pub fn artery(&self, run: Run) -> u64 {
        match run {
            Run::Neck => self.neck,
            Run::Trunk => self.trunk,
            Run::Arm => self.arm,
            Run::Forearm => self.forearm,
            Run::Thigh => self.thigh,
            Run::Shin => self.shin,
        }
    }

    /// A wound's drain, microlitres a second: each opened voxel's
    /// vascular value, plus the artery of `run` when it opened one.
    pub fn drain_of(&self, tissues: impl IntoIterator<Item = Tissue>, run: Option<Run>) -> u32 {
        let flesh: u64 = tissues.into_iter().map(|t| self.vascular(t)).sum();
        let total = flesh + run.map_or(0, |r| self.artery(r));
        u32::try_from(total).unwrap_or(u32::MAX)
    }
}

/// A body's blood when full, microlitres, from its weight at spawn.
pub fn capacity_ul(weight_g: i64, k: &Knobs) -> u64 {
    (weight_g.max(0) as u64).saturating_mul(k.ul_per_g).max(1)
}

/// Blood left, thousandths of full (0..=1000).
pub fn left_pm(b: &Blood) -> i64 {
    (u128::from(b.left_ul) * 1000 / u128::from(b.full_ul.max(1))).min(1000) as i64
}

/// The `down` level blood left at `pm` thousandths of full calls for: 0
/// (fine or woozy), [`FAINT`] or [`DEAD`].
pub fn level_at(left_ul: u64, pm: i64, k: &Knobs) -> u8 {
    if left_ul == 0 {
        DEAD
    } else if pm <= k.faint_pm {
        FAINT
    } else {
        0
    }
}

/// Is `body` undead (its profile's switch)?
pub fn undead(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    Ok(r.profiles.get(&body)?.is_some_and(|p| p.undead))
}

/// Fill `body`'s blood: full, from its weight at spawn (its `baseline`
/// counts, written first); any `down` row goes. Every spawn calls it
/// (`bodies::fill_body`). It is settled at 0: a spawned body has no open
/// wound, and its first strike or pulse settles it to the clock.
pub fn fill(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let now_ms = 0;
    let r = tx.read();
    let k = Knobs::read(&r)?;
    let full = capacity_ul(crate::build::spawn_weight_g(&r, body)?, &k);
    tx.blood.upsert(
        body,
        Blood {
            full_ul: full,
            left_ul: full,
            settled_ms: now_ms,
        },
    )?;
    if tx.down.get(&body)?.is_some() {
        tx.down.remove(&body)?;
    }
    Ok(())
}

/// The test arena's stub (owner: "a debug arena style mechanic", not a
/// game rule): at the re-form after a kill the killer's blood is full
/// again and every wound it has stops draining (a stump included: the
/// limb stays lost, its face no longer bleeds), so the arena can be played
/// through. Bandages (slice 2) are the game's cure.
pub fn stub_heal(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let r = tx.read();
    let Some(b) = r.blood.get(&body)? else {
        return Ok(());
    };
    if r.deaths.get(&body)?.is_some() {
        return Ok(());
    }
    tx.blood.upsert(
        body,
        Blood {
            left_ul: b.full_ul,
            ..b
        },
    )?;
    if tx.down.get(&body)?.is_some() {
        tx.down.remove(&body)?;
    }
    for (seq, w) in crate::wounds::of(&r, body)? {
        if w.drain > 0 {
            tx.wounds.upsert((body, seq), Wound { drain: 0, ..w })?;
        }
    }
    Ok(())
}

/// The worst of `wounds` for a bled-out death's words: the largest drain,
/// then the largest, then the newest.
pub fn worst<'a>(wounds: impl IntoIterator<Item = &'a Wound>) -> Option<&'a Wound> {
    wounds
        .into_iter()
        .max_by_key(|w| (w.drain, w.size, w.at_ms))
}

/// Bring `body`'s blood up to `now_ms`: its open wounds drain for the
/// time since it was last settled, at most `k.max_step_ms`. A body with no
/// blood row (a piece, an item), or already dead, is left alone. Then,
/// unless it is undead: at the faint line it writes a `down` row and lets
/// go of what it holds; at 0 it is dead (a `down` row and a
/// [`Cause::Bled`] death naming its worst wound). A faint does not wake.
pub fn settle(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64, k: &Knobs) -> fold3::Result<()> {
    let r = tx.read();
    let Some(b) = r.blood.get(&body)? else {
        return Ok(());
    };
    if r.deaths.get(&body)?.is_some() {
        return Ok(());
    }
    let wounds = crate::wounds::of(&r, body)?;
    let dt = now_ms.saturating_sub(b.settled_ms).min(k.max_step_ms);
    let drain: u64 = wounds.values().map(|w| u64::from(w.drain)).sum();
    let lost = drain.saturating_mul(dt) / 1000;
    let now = Blood {
        left_ul: b.left_ul.saturating_sub(lost),
        settled_ms: b.settled_ms.max(now_ms),
        ..b
    };
    if now != b {
        tx.blood.upsert(body, now)?;
    }
    if undead(&r, body)? {
        return Ok(());
    }
    let level = level_at(now.left_ul, left_pm(&now), k);
    let had = r.down.get(&body)?.unwrap_or(0);
    if level <= had {
        return Ok(());
    }
    tx.down.upsert(body, level)?;
    let_go(tx, body, now_ms)?;
    if level >= DEAD {
        let w = worst(wounds.values());
        tx.deaths.upsert(body, bled(w, now_ms))?;
    }
    Ok(())
}

/// A bled-out death naming wound `w` (its maker, weapon and part), or no
/// one when there is none to name.
pub fn bled(w: Option<&Wound>, now_ms: u64) -> Death {
    let word = |s: &str| if s.is_empty() { "-".to_string() } else { s.to_string() };
    Death {
        attacker: w.map_or(0, |w| w.by),
        weapon: word(w.map_or("", |w| w.weapon.as_str())),
        attack: "-".into(),
        variant: "-".into(),
        cause: Cause::Bled,
        contact: if w.is_some_and(|w| w.inner) {
            Contact::Blunt
        } else {
            Contact::Edged
        },
        eye: false,
        at_ms: now_ms,
        part: w.map_or(crate::schema::NO_PART, |w| w.part),
        inner: w.is_some_and(|w| w.inner),
    }
}

/// `body` lets go of what its hands hold (not what it wears): each held
/// item falls to the floor where it is, as an unconscious body's does.
pub fn let_go(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64) -> fold3::Result<()> {
    use crate::bodies::{LEFT, RIGHT};
    for hand in [LEFT, RIGHT] {
        let Some(item) = tx.holds.get(&(body, hand))? else {
            continue;
        };
        let held = tx
            .items
            .get(&item)?
            .is_some_and(|row| matches!(row.at, Place::Held { body: b, .. } if b == body));
        if !held {
            continue;
        }
        crate::bodies::put_on_floor(tx, item, body, now_ms, [0; 6])?;
        for h in [LEFT, RIGHT] {
            if tx.holds.get(&(body, h))? == Some(item) {
                tx.holds.remove(&(body, h))?;
            }
        }
    }
    Ok(())
}

/// Settle each of `bodies` (see [`settle`]) in one transaction: the
/// browser's `pulse` line.
pub fn pulse(db: &fold3::schema::Db<crate::schema::Arena>, bodies: &[BodyId], now_ms: u64) -> Result<(), String> {
    db.write(|tx| {
        let k = Knobs::read(&tx.read())?;
        for &body in bodies {
            settle(tx, body, now_ms, &k)?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not settle: {e}"))
}

/// A test aid (the ` menu): set `body`'s blood to `pm` thousandths of
/// full, settled now; a fresh faint or death follows as [`settle`] says.
pub fn set_left(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, pm: i64, now_ms: u64) -> Result<(), String> {
    if !(0..=1000).contains(&pm) {
        return Err("blood is 0..=1000 thousandths of full".into());
    }
    db.write(|tx| {
        let r = tx.read();
        let Some(b) = r.blood.get(&body)? else {
            return Ok(());
        };
        let left = (u128::from(b.full_ul) * pm as u128 / 1000) as u64;
        tx.blood.upsert(
            body,
            Blood {
                left_ul: left,
                settled_ms: now_ms,
                ..b
            },
        )?;
        settle(tx, body, now_ms, &Knobs::read(&tx.read())?)
    })
    .map_err(|e| format!("could not set the blood: {e}"))
}

/// The undead switch (the ` menu): `body` (1 or 2) is undead or not.
pub fn set_undead(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, on: bool) -> Result<(), String> {
    db.write(|tx| {
        if on {
            tx.profiles.upsert(body, Profile { undead: true })
        } else if tx.profiles.get(&body)?.is_some() {
            tx.profiles.remove(&body).map(|_| ())
        } else {
            Ok(())
        }
    })
    .map_err(|e| format!("could not set the profile: {e}"))
}

/// The `blood` frame's rows: per spawned body with blood, its blood left
/// (thousandths of full) and whether it is undead.
pub fn frame_rows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(BodyId, i64, bool)>> {
    let mut out = Vec::new();
    for row in r.blood.iter() {
        let (body, b) = row?;
        out.push((body, left_pm(&b), undead(r, body)?));
    }
    Ok(out)
}
