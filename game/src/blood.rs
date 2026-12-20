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
//! Creature hooks. A body's kind (creatures, slice 2: its
//! `creature::KindRow`) says whether it faints and dies of blood loss,
//! whether its wounds clot and how much they ooze (the undead's, at
//! `undead.ooze_pm`). A creature would set, here:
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
    ArenaRead, ArenaWrite, Blood, BodyId, Cause, Contact, Death, PartIx, Place, Tissue,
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
    pub liver: u64,
    pub spleen: u64,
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
    /// Slice 2: how fast a muscle wound's drain falls by clotting at an
    /// ordinary clotting figure, µl/s a second.
    pub clot_ul_s2: u64,
    /// Slice 2: blood returns over this long for a whole body, ms, once no
    /// wound drains.
    pub refill_ms: u64,
}

impl Knobs {
    /// From the effective tuning values (`tuning::effective_in`).
    pub fn from(values: &[(impl AsRef<str>, i64)]) -> Knobs {
        let v = |key: &str| {
            values
                .iter()
                .find(|(k, _)| k.as_ref() == key)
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
            liver: u("bleed.liver"),
            spleen: u("bleed.spleen"),
            heart: u("bleed.heart"),
            neck: u("bleed.artery_neck"),
            trunk: u("bleed.artery_trunk"),
            arm: u("bleed.artery_arm"),
            forearm: u("bleed.artery_forearm"),
            thigh: u("bleed.artery_thigh"),
            shin: u("bleed.artery_shin"),
            crush_pm: u("bleed.crush_pm") / 1000,
            clot_ul_s2: u("bleed.clot_ul_s2") / 1000,
            refill_ms: u("bleed.refill_ms") / 1000,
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
        Ok(Knobs::from(&crate::tuning::snapshot_in(r)?))
    }

    /// Microlitres a second one opened voxel of `t` lets out: skin, fat,
    /// bone, armour and the eyes none; an artery voxel as the muscle it is
    /// (the artery itself is counted once, by [`Knobs::artery`]).
    pub fn vascular(&self, t: Tissue) -> u64 {
        match t {
            Tissue::Muscle | Tissue::Artery => self.muscle,
            Tissue::Nerve | Tissue::Sense => self.nerve,
            Tissue::Brain => self.brain,
            Tissue::Lung => self.lung,
            Tissue::Gut | Tissue::Stomach | Tissue::Intestine => self.gut,
            // (slice 4: the liver and the spleen bleed heavily)
            Tissue::Liver => self.liver,
            Tissue::Spleen => self.spleen,
            // (the heart itself is counted once, by `drain_of`'s core rate)
            Tissue::Heart => self.muscle,
            Tissue::Skin
            | Tissue::Fat
            | Tissue::Tendon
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
    /// vascular value, plus the artery of `run` when it opened one, plus
    /// `bleed.heart` once when it opened the heart at all (any heart voxel
    /// removed is the fastest clock).
    pub fn drain_of(&self, tissues: impl IntoIterator<Item = Tissue>, run: Option<Run>) -> u32 {
        let mut heart = false;
        let flesh: u64 = tissues
            .into_iter()
            .inspect(|t| heart |= *t == Tissue::Heart)
            .map(|t| self.vascular(t))
            .sum();
        let total = flesh + run.map_or(0, |r| self.artery(r)) + if heart { self.heart } else { 0 };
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

/// Does `body` not bleed out (creatures, slice 2: its kind neither
/// faints nor dies of blood loss; the undead)? The `blood` frame's
/// "undead" field, so the page gives it no woozy stage.
pub fn undead(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<bool> {
    Ok(!crate::creature::row_of(r, body)?.faints)
}

/// Fill `body`'s blood: full, from its weight at spawn (`weight_g`, its
/// build's whole weight); any `down` row goes. Every spawn calls it
/// (`bodies::fill_body`). It is settled at 0: a spawned body has no open
/// wound, and its first strike or pulse settles it to the clock.
pub fn fill(tx: &mut ArenaWrite<'_>, body: BodyId, weight_g: i64) -> fold3::Result<()> {
    let now_ms = 0;
    let k = Knobs::read(&tx.read())?;
    // (creatures, slice 4: a kind whose pool is a knob, the automaton's
    // oil, has that whatever its weight)
    let full = match crate::creature::row_in(tx, body)?.pool {
        Some(key) => (crate::tuning::value_in(&tx.read(), key)?.max(1000) as u64).max(1),
        None => capacity_ul(weight_g, &k),
    };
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
    if tx.wakes.get(&body)?.is_some() {
        tx.wakes.remove(&body)?;
    }
    Ok(())
}

/// (Creatures, slice 3) `body` spawned of a kind without a fluid (the
/// skeleton): no `blood` row (so [`settle`] leaves it alone and the `blood`
/// frame does not name it), standing and awake, as [`fill`] leaves a body.
pub fn none(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    if tx.blood.get(&body)?.is_some() {
        tx.blood.remove(&body)?;
    }
    if tx.down.get(&body)?.is_some() {
        tx.down.remove(&body)?;
    }
    if tx.wakes.get(&body)?.is_some() {
        tx.wakes.remove(&body)?;
    }
    Ok(())
}

/// The test arena's stub (owner: "a debug arena style mechanic", not a
/// game rule): at the re-form after a kill the killer's blood is full
/// again and every wound it has stops draining (a stump included: the
/// limb stays lost, its face no longer bleeds), so the arena can be played
/// through. Bandages (slice 2) are the game's cure.
pub fn stub_heal(tx: &mut ArenaWrite<'_>, body: BodyId) -> fold3::Result<()> {
    let Some(b) = tx.blood.get(&body)? else {
        return Ok(());
    };
    if tx.deaths.get(&body)?.is_some() {
        return Ok(());
    }
    let r = tx.read();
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
    if tx.wakes.get(&body)?.is_some() {
        tx.wakes.remove(&body)?;
    }
    // (the wounds as this transaction left them: a re-form may have closed some)
    for seq in crate::wounds::of(&r, body)?.into_keys() {
        let Some(w) = tx.wounds.get(&(body, seq))? else {
            continue;
        };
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
        .max_by_key(|w| (crate::bandage::open_drain(w), w.drain, w.size, w.at_ms))
}

/// Bring `body`'s blood up to `now_ms`: its open wounds drain for the
/// time since it was last settled, at most `k.max_step_ms`. A body with no
/// blood row (a piece, an item), or already dead, is left alone. Then,
/// unless it is undead: at the faint line it writes a `down` row and lets
/// go of what it holds; at 0 it is dead (a `down` row and a
/// [`Cause::Bled`] death naming its worst wound). A faint does not wake.
pub fn settle(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64, k: &Knobs) -> fold3::Result<()> {
    // (read with this transaction's writes: `tx.read()` is what was
    // committed before it)
    let Some(b) = tx.blood.get(&body)? else {
        return Ok(());
    };
    if tx.deaths.get(&body)?.is_some() {
        return Ok(());
    }
    // All fragments in a burst share a timestamp. With no elapsed time
    // neither drainage, clotting, oil burn nor refill can change a row.
    // Still clamp overfull pools and check a possible faint or death,
    // even if another strike or a pulse has already advanced the clock.
    if now_ms <= b.settled_ms && b.left_ul <= b.full_ul && level_at(b.left_ul, left_pm(&b), k) == 0 {
        return Ok(());
    }
    let r = tx.read();
    let mut wounds = crate::wounds::of(&r, body)?;
    let dt = now_ms.saturating_sub(b.settled_ms).min(k.max_step_ms);
    // (slice 2) each wound drains its open drain (less its bands' steps),
    // and a muscle wound clots meanwhile, at the body's clotting figure
    // (creatures, slice 2: unless its kind does not clot, the undead)
    let kind = crate::creature::row_in(tx, body)?;
    let rate = if kind.clots { k.clot_ul_s2 * u64::from(crate::bandage::clotting(&r, body)?) / 1000 } else { 0 };
    // (the bow, slice 3: a wound an arrow is lodged in drains a step less)
    let plugged = crate::lodged::plugged(&r, body, &wounds)?;
    let mut lost = 0u64;
    for (seq, w) in wounds.iter_mut() {
        let (after, out) = crate::bandage::clot_as(w, dt, rate, plugged.contains(seq));
        // (creatures, slice 2: an undead's wounds ooze, at its kind's share)
        lost = lost.saturating_add(crate::creature::oozed(&r, kind, out)?);
        if after != w.drain {
            w.drain = after;
            tx.wounds.upsert((body, *seq), w.clone())?;
        }
    }
    // (creatures, slice 4: a kind that burns its own oil while aflame, the
    // automaton, loses that too, `auto.burn_ul` a second)
    if kind.oily && r.burning.get(&body)?.is_some_and(|f| f.aflame != 0) {
        let per_s = (crate::tuning::value_in(&r, "auto.burn_ul")? / 1000).max(0) as u64;
        lost = lost.saturating_add(per_s.saturating_mul(dt) / 1000);
    }
    // (slice 2) once nothing drains, blood slowly returns (creatures,
    // slice 4: not a machine's oil)
    let open: u64 = wounds.iter().map(|(seq, w)| crate::bandage::open_drain_as(w, plugged.contains(seq))).sum();
    let back = if kind.refills && open == 0 && k.refill_ms > 0 {
        u64::try_from(u128::from(b.full_ul) * u128::from(dt) / u128::from(k.refill_ms)).unwrap_or(u64::MAX)
    } else {
        0
    };
    let now = Blood {
        left_ul: b.left_ul.saturating_sub(lost).saturating_add(back).min(b.full_ul),
        settled_ms: b.settled_ms.max(now_ms),
        ..b
    };
    if now != b {
        tx.blood.upsert(body, now)?;
    }
    // (creatures, slice 4: an oily kind's leak lies on the place it stands
    // on, `fire.rs`'s oil on a top, so it leaves a trail that burns)
    let leaked = b.left_ul.saturating_sub(now.left_ul);
    if kind.oily && leaked > 0 {
        leak(tx, body, leaked, now_ms)?;
    }
    // (creatures, slice 2: a kind that does not faint does not die of it
    // either: the undead; slice 4: one that does not faint but dries, the
    // automaton, seizes at none left, a `Bled` death)
    if !kind.faints && !(kind.dries && now.left_ul == 0) {
        return Ok(());
    }
    // (slice 3) the grace: while it surges a body does not faint or die
    // of blood loss; if its blood ran out it drops when the surge ends
    if tx.pains.get(&body)?.is_some_and(|p| crate::pain::surging(&p, now_ms)) {
        return Ok(());
    }
    let level = level_at(now.left_ul, left_pm(&now), k);
    let had = tx.down.get(&body)?.unwrap_or(0);
    if level <= had {
        return Ok(());
    }
    tx.down.upsert(body, level)?;
    let_go(tx, body, now_ms)?;
    // (bodies, slice 4) the blood lost felled it: a harm, its waking stopped
    if had < FAINT {
        let mut h = crate::harms::new(now_ms, 0, "-", crate::harms::BLOOD);
        h.stopped = 1 << crate::caps::CONSCIOUS;
        crate::harms::push(tx, body, h)?;
    }
    if level >= DEAD {
        let w = worst(wounds.values());
        tx.deaths.upsert(body, bled(w, now_ms))?;
    }
    Ok(())
}

/// (Creatures, slice 4) `ul` of oil leaked from `body` lies on the top it
/// stands on (its stored stance; the player's is not stored, so its leak
/// is lost), in whole millilitres (less than one a settle is lost):
/// `fire::spill` over a hand's breadth.
fn leak(tx: &mut ArenaWrite<'_>, body: BodyId, ul: u64, now_ms: u64) -> fold3::Result<()> {
    let Some(at) = tx.read().stance.get(&body)? else {
        return Ok(());
    };
    let ml = i64::try_from(ul / 1000).unwrap_or(i64::MAX);
    if ml > 0 {
        crate::fire::spill(tx, at.pos_mm, ml, 150, now_ms)?;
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
        how: 0,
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
        let values = crate::tuning::snapshot_in(&tx.read())?;
        let k = Knobs::from(&values);
        let ok = crate::organs::Knobs::from(&values);
        let wake_ms = (crate::tuning::snapshot_value(&values, "down.wake_ms") / 1000).max(0) as u64;
        for &body in bodies {
            settle(tx, body, now_ms, &k)?;
            // (slice 4: and its breath)
            crate::organs::settle(tx, body, now_ms, &ok)?;
            // (bodies, slice 1: and a faint that ends)
            wake(tx, body, now_ms, wake_ms, &k)?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not settle: {e}"))
}

/// (Bodies, slice 1) A faint that ends. A body down at [`FAINT`] whose
/// blood is over the faint line and that breathes wakes at its `wakes`
/// row's time: the `down` row goes, and it is conscious again. A breath
/// faint (no `wakes` row, breathing again, its blood fine) is given one
/// `wake_ms` from now. A blood faint, a body not breathing, or a death
/// does not wake (its `wakes` row goes; a breath faint gets a new one when
/// its breath is back).
pub fn wake(tx: &mut ArenaWrite<'_>, body: BodyId, now_ms: u64, wake_ms: u64, k: &Knobs) -> fold3::Result<()> {
    let down = tx.down.get(&body)?;
    let at = tx.wakes.get(&body)?;
    let blood_faint = tx.blood.get(&body)?.is_some_and(|b| level_at(b.left_ul, left_pm(&b), k) >= FAINT);
    let held = down != Some(FAINT) || blood_faint || tx.breaths.get(&body)?.is_some() || tx.deaths.get(&body)?.is_some();
    match (held, at) {
        (true, Some(_)) => tx.wakes.remove(&body).map(|_| ()),
        (true, None) => Ok(()),
        (false, None) => tx.wakes.upsert(body, now_ms + wake_ms),
        (false, Some(t)) if now_ms >= t => {
            tx.wakes.remove(&body)?;
            tx.down.remove(&body).map(|_| ())
        }
        (false, Some(_)) => Ok(()),
    }
}

/// (Bodies, slice 1) `body` is knocked out until `until_ms`: down at
/// [`FAINT`] (unless it is already down), letting go of what it holds, its
/// `wakes` row the later of what it had and this.
pub fn knock_out(tx: &mut ArenaWrite<'_>, body: BodyId, until_ms: u64, now_ms: u64) -> fold3::Result<()> {
    if !crate::creature::row_in(tx, body)?.breathes || tx.deaths.get(&body)?.is_some() {
        return Ok(());
    }
    match tx.down.get(&body)? {
        Some(level) if level >= DEAD => return Ok(()),
        Some(_) => {}
        None => {
            tx.down.upsert(body, FAINT)?;
            let_go(tx, body, now_ms)?;
        }
    }
    let had = tx.wakes.get(&body)?.unwrap_or(0);
    tx.wakes.upsert(body, had.max(until_ms))
}

/// A test aid (the ` menu): set `body`'s blood to `pm` thousandths of
/// full, settled now; a fresh faint or death follows as [`settle`] says.
pub fn set_left(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, pm: i64, now_ms: u64) -> Result<(), String> {
    if !(0..=1000).contains(&pm) {
        return Err("blood is 0..=1000 thousandths of full".into());
    }
    db.write(|tx| {
        let Some(b) = tx.blood.get(&body)? else {
            return Ok(());
        };
        let left = (u128::from(b.full_ul) * pm as u128).div_ceil(1000) as u64;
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

/// The undead switch (the ` menu's old aid, the `undead` line): `body`
/// (1 or 2) is undead or a human (creatures, slice 2: its kind,
/// `creature::set_kind`).
pub fn set_undead(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, on: bool) -> Result<(), String> {
    crate::creature::set_kind(db, body, if on { crate::creature::UNDEAD } else { crate::creature::HUMAN })
}

/// The `blood` frame's rows: per spawned body with blood, its blood left
/// (thousandths of full), whether it is undead, and (slice 2) its clotting
/// figure (for the ` menu).
pub fn frame_rows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(BodyId, i64, bool, u16)>> {
    let mut out = Vec::new();
    for row in r.blood.iter() {
        let (body, b) = row?;
        out.push((body, left_pm(&b), undead(r, body)?, crate::bandage::clotting(r, body)?));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{CLONE, PLAYER};
    use crate::schema::{memory, BodyFire, NO_PART};

    fn spawned() -> fold3::schema::Db<crate::schema::Arena> {
        let db = memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db
    }

    fn blood(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId) -> Blood {
        db.read(|r| r.blood.get(&body)).unwrap().unwrap()
    }

    fn wound(drain: u32, part: PartIx) -> Wound {
        Wound {
            part,
            cell: [0, 0, 0],
            out: [0, 0, 1000],
            size: 5,
            class: 0,
            severed: false,
            at_ms: 0,
            drain,
            artery: false,
            core: false,
            inner: false,
            by: PLAYER,
            weapon: "spear".into(),
            rolls: 0,
            spilled: false,
        }
    }

    fn open(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, w: Wound) {
        db.write(|tx| tx.wounds.upsert((body, 0), w)).unwrap();
    }

    #[test]
    fn capacity_follows_mass() {
        let db = spawned();
        let b = blood(&db, CLONE);
        let k = Knobs::defaults();
        assert_eq!(b.full_ul, b.left_ul);
        let g = db.read(|r| crate::build::spawn_weight_g(r, CLONE)).unwrap();
        assert_eq!(b.full_ul, capacity_ul(g, &k));
        // about 5.75 litres on the default body
        assert!((5_500_000..6_000_000).contains(&b.full_ul), "{}", b.full_ul);
        assert!(capacity_ul(2 * g, &k) > b.full_ul);
    }

    #[test]
    fn settle_drains_for_the_time_since_a_second_at_most() {
        let db = spawned();
        // (an artery: it does not clot, slice 2)
        open(&db, CLONE, Wound { artery: true, ..wound(100_000, crate::anatomy::LEFT_LEG) });
        pulse(&db, &[CLONE], 10_000).unwrap(); // (from 0: a second counted)
        let full = blood(&db, CLONE).full_ul;
        assert_eq!(blood(&db, CLONE).left_ul, full - 100_000);
        pulse(&db, &[CLONE], 10_500).unwrap();
        assert_eq!(blood(&db, CLONE).left_ul, full - 150_000);
        pulse(&db, &[CLONE], 60_000).unwrap(); // the tab was closed: one second
        assert_eq!(blood(&db, CLONE).left_ul, full - 250_000);
        assert_eq!(blood(&db, CLONE).settled_ms, 60_000);
    }

    #[test]
    fn same_or_earlier_stamp_preserves_open_wounds_and_still_clamps_blood() {
        let db = spawned();
        let k = Knobs::defaults();
        open(&db, CLONE, wound(100_000, crate::anatomy::LEFT_LEG));
        db.write(|tx| settle(tx, CLONE, 1000, &k)).unwrap();
        let b = blood(&db, CLONE);
        let wounds = || db.read(|r| crate::wounds::of(r, CLONE)).unwrap();
        let before = wounds();
        assert!(b.left_ul < b.full_ul && before[&0].drain > 0);
        for t in [1000, 999] {
            db.write(|tx| settle(tx, CLONE, t, &k)).unwrap();
            assert_eq!(blood(&db, CLONE), b);
            assert_eq!(wounds(), before);
        }
        db.write(|tx| {
            tx.blood.upsert(CLONE, Blood { left_ul: b.full_ul + 1, ..b })?;
            settle(tx, CLONE, 1000, &k)
        }).unwrap();
        assert_eq!(blood(&db, CLONE).left_ul, b.full_ul);
    }

    #[test]
    fn same_stamp_after_surge_still_records_the_fatal_wound() {
        let db = spawned();
        open(&db, CLONE, wound(100_000, crate::anatomy::LEFT_LEG));
        db.write(|tx| tx.pains.upsert(CLONE, crate::schema::Pain {
            surge_until: 1001, ..Default::default()
        })).unwrap();
        set_left(&db, CLONE, 0, 1000).unwrap();
        assert!(db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none());
        db.write(|tx| {
            tx.pains.remove(&CLONE)?;
            settle(tx, CLONE, 1000, &Knobs::defaults())
        }).unwrap();
        let d = db.read(|r| r.deaths.get(&CLONE)).unwrap().unwrap();
        assert_eq!((d.cause, d.attacker, d.part), (Cause::Bled, PLAYER, crate::anatomy::LEFT_LEG));
    }

    #[test]
    fn stages_cross_their_lines_and_the_bled_death_names_the_wound() {
        let db = spawned();
        open(&db, CLONE, wound(1_000_000, crate::anatomy::LEFT_LEG));
        let mut t = 0;
        let mut fainted = None;
        while db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none() {
            t += 250;
            pulse(&db, &[CLONE], t).unwrap();
            let (_, held) = db.read(|r| crate::caps::read(r, CLONE)).unwrap();
            if fainted.is_none() && held & (1 << crate::caps::CONSCIOUS) == 0 {
                fainted = Some(t);
                assert!(held & (1 << crate::caps::ALIVE) != 0, "fainted, not dead");
            }
        }
        let full_s = blood(&db, CLONE).full_ul as f64 / 1_000_000.0;
        assert!((t as f64 / 1000.0 - full_s).abs() < 0.5, "dead at {t} ms");
        assert!(fainted.is_some_and(|f| f < t));
        let (_, held) = db.read(|r| crate::caps::read(r, CLONE)).unwrap();
        assert_eq!(held & (1 << crate::caps::ALIVE), 0);
        let d = db.read(|r| r.deaths.get(&CLONE)).unwrap().unwrap();
        assert_eq!((d.cause, d.attacker, d.weapon.as_str(), d.part), (Cause::Bled, PLAYER, "spear", crate::anatomy::LEFT_LEG));
        // a death with no wound names nothing
        assert_eq!(bled(None, 5).part, NO_PART);
    }

    /// Creatures, slice 4 (design 8.3): an automaton's pool is
    /// `auto.oil_ml`; it leaks at a man's rates, never fills back, burns
    /// `auto.burn_ul` a second while aflame, and seizes at none left (a
    /// `Bled` death) without fainting first.
    #[test]
    fn an_automatons_oil_never_comes_back_and_burns() {
        let db = spawned();
        crate::creature::set_kind(&db, CLONE, crate::creature::AUTOMATON).unwrap();
        assert_eq!(blood(&db, CLONE).full_ul, 4_000_000);
        open(&db, CLONE, Wound { artery: true, ..wound(100_000, crate::anatomy::LEFT_LEG) });
        pulse(&db, &[CLONE], 10_000).unwrap();
        assert_eq!(blood(&db, CLONE).left_ul, 3_900_000);
        db.write(|tx| tx.wounds.remove(&(CLONE, 0)).map(|_| ())).unwrap();
        for t in [11_000, 12_000, 13_000] {
            pulse(&db, &[CLONE], t).unwrap();
        }
        assert_eq!(blood(&db, CLONE).left_ul, 3_900_000, "no refill");
        db.write(|tx| tx.burning.upsert(CLONE, BodyFire { aflame: 1, ..BodyFire::default() })).unwrap();
        pulse(&db, &[CLONE], 14_000).unwrap();
        assert_eq!(blood(&db, CLONE).left_ul, 3_860_000, "40 ml burnt in a second");
        db.write(|tx| tx.blood.upsert(CLONE, Blood { left_ul: 20_000, ..blood(&db, CLONE) })).unwrap();
        pulse(&db, &[CLONE], 14_400).unwrap();
        assert!(db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none(), "no faint, no death with oil left");
        assert_eq!(db.read(|r| r.down.get(&CLONE)).unwrap().unwrap_or(0), 0);
        pulse(&db, &[CLONE], 15_000).unwrap();
        assert_eq!(blood(&db, CLONE).left_ul, 0);
        assert_eq!(db.read(|r| r.deaths.get(&CLONE)).unwrap().unwrap().cause, Cause::Bled);
    }

    #[test]
    fn the_undead_never_bleed_out() {
        let db = spawned();
        set_undead(&db, CLONE, true).unwrap();
        open(&db, CLONE, wound(5_000_000, crate::anatomy::NECK));
        for i in 1..=20 {
            pulse(&db, &[CLONE], i * 1000).unwrap();
        }
        assert_eq!(blood(&db, CLONE).left_ul, 0);
        assert!(db.read(|r| r.deaths.get(&CLONE)).unwrap().is_none());
        assert!(db.read(|r| r.down.get(&CLONE)).unwrap().is_none());
        let (_, held) = db.read(|r| crate::caps::read(r, CLONE)).unwrap();
        assert!(held & (1 << crate::caps::CONSCIOUS) != 0);
    }

    /// Creatures, slice 2 (design 6.2): an undead's wounds ooze, at
    /// `undead.ooze_pm` of a man's, and never clot; a man's muscle wound
    /// clots.
    #[test]
    fn an_undead_oozes_and_never_clots() {
        let db = spawned();
        crate::creature::set_kind(&db, CLONE, crate::creature::UNDEAD).unwrap();
        for body in [PLAYER, CLONE] {
            open(&db, body, wound(100_000, crate::anatomy::UPPER_LEFT_ARM));
        }
        pulse(&db, &[PLAYER, CLONE], 1000).unwrap();
        let lost = |body| { let b = blood(&db, body); b.full_ul - b.left_ul };
        let (man, dead) = (lost(PLAYER), lost(CLONE));
        assert!(man > 0, "{man}");
        // (the man's clots a little over the second; the undead's does not)
        assert!(dead * 1000 >= man * 300 && dead * 1000 < man * 330, "{dead} of {man}");
        for i in 2..=10 {
            pulse(&db, &[PLAYER, CLONE], i * 1000).unwrap();
        }
        let drain = |body| db.read(|r| crate::wounds::of(r, body)).unwrap().values().map(|w| w.drain).sum::<u32>();
        assert!(drain(PLAYER) < 100_000);
        assert_eq!(drain(CLONE), 100_000);
        let deathless = |body| db.read(|r| super::undead(r, body)).unwrap();
        assert!(deathless(CLONE) && !deathless(PLAYER));
    }

    #[test]
    fn the_stub_refills_and_stops_every_drain() {
        let db = spawned();
        open(&db, PLAYER, Wound { severed: true, artery: true, ..wound(200_000, crate::anatomy::LOWER_LEFT_ARM) });
        pulse(&db, &[PLAYER], 1000).unwrap();
        assert!(blood(&db, PLAYER).left_ul < blood(&db, PLAYER).full_ul);
        db.write(|tx| stub_heal(tx, PLAYER)).unwrap();
        let b = blood(&db, PLAYER);
        assert_eq!(b.left_ul, b.full_ul);
        let w = db.read(|r| crate::wounds::of(r, PLAYER)).unwrap();
        assert!(w.values().all(|w| w.drain == 0) && !w.is_empty());
    }

    #[test]
    fn the_test_aid_sets_the_blood_and_a_faint_follows() {
        let db = spawned();
        set_left(&db, PLAYER, 420, 5).unwrap();
        assert_eq!(left_pm(&blood(&db, PLAYER)), 420);
        assert!(db.read(|r| r.down.get(&PLAYER)).unwrap().is_none());
        set_left(&db, PLAYER, 200, 6).unwrap();
        assert_eq!(db.read(|r| r.down.get(&PLAYER)).unwrap(), Some(FAINT));
    }

    #[test]
    fn a_stump_bleeds_by_rule_and_heart_wounds_are_fastest() {
        let k = Knobs::defaults();
        assert_eq!(run_of(crate::anatomy::LEFT_HAND, 0), Some(Run::Forearm));
        assert_eq!(run_of(crate::anatomy::LEFT_FINGERS, 0), None);
        assert!(is_limb(crate::anatomy::LEFT_FOOT) && !is_limb(crate::anatomy::NECK));
        let heart = k.drain_of([Tissue::Heart], None);
        assert!(u64::from(heart) >= k.heart);
        assert!(heart > k.drain_of([Tissue::Muscle], Some(Run::Neck)));
        assert_eq!(k.drain_of([Tissue::Skin, Tissue::Fat, Tissue::Bone], None), 0);
    }
}
