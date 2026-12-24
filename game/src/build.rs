//! Stats and builds, slice 1 (docs/superpowers/specs/2026-11-19-stats-
//! design.md): a body is a handful of figures, and the figures are both how
//! it looks and how it fights.
//!
//! Each figure is per mille of the default body's, which is 1000 for all
//! five and sits at the middle of each range (the geometric middle of the
//! four that scale, the plain middle of fat):
//! - **frame** [`FRAME`]: the cladding's breadth and the limb bones'
//!   thickness ([`crate::sculpt::Shape`]); its weight follows from the
//!   voxels;
//! - **muscle** [`MUSCLE`]: the arm's push ([`Build::push_pm`]; the live
//!   weapon's `ARM_PUSH_NMM` × muscle ÷ 1000, a clicked swing's force ×
//!   that (slice 1d; √ before) and its timing ÷ √ of it) and the legs' drive
//!   ([`Build::drive_pm`]); seen as the muscle layer's thickness, by
//!   [`MUSCLE_LOOK`] of it;
//! - **fat** [`FAT`]: softness over the muscle, weight; no strength;
//! - **endurance** [`ENDURANCE`]: the wind's size and how fast it returns
//!   (the browser's wind);
//! - **speed** [`SPEED`]: step, run and dash pace before the burden.
//!
//! Weight is not a figure: it is the mass of the body's voxels by tissue
//! ([`weight_g`]). Where the force model counted a fixed share of the
//! body (`live::BODY_SHARE_G`, standing behind a thrust or a braced
//! point), the share is × weight ÷ the default body's ([`share_g`]).
//!
//! The server owns each body's figures. They are kept in the `tuning`
//! table under `body.<id>.<figure>` (thousandths, as every row of it) and
//! only for a body that is not default; they are not tuning knobs (not in
//! `tuning::KNOBS`, not counted, not sent as knobs), and no stored row
//! type changes. The browser gets them in the `figures` frame
//! ([`crate::wire::figures`]).

use fold3::schema::Db;

use crate::schema::{Arena, ArenaRead, ArenaWrite, BodyId, Tissue};

/// A body's figures, per mille of the default body's, and (creatures,
/// slice 1a) its make: its `kind` and `form`, the sculpt's other two
/// numbers. The figures are kept in `tuning` (below); the make is the
/// body's `profiles` row's (`Profile::kind`, `Profile::form`), read with
/// them by [`of`] and written with its voxels by `bodies::remake`. So a
/// build passed to [`crate::voxels::fills_for`] is the whole make, and
/// every reader of a body's spawn voxels reads its form.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Build {
    pub frame: i32,
    pub muscle: i32,
    pub fat: i32,
    pub endurance: i32,
    pub speed: i32,
    /// Creatures: the kind (`crate::creature::HUMAN` ...), 0 today's.
    pub kind: u8,
    /// Creatures 1a: the form (`crate::sculpt::MALE`, `FEMALE`).
    pub form: u8,
}

/// The default body: today's body, voxel for voxel, and today's fight.
pub const DEFAULT: Build = Build {
    frame: 1000,
    muscle: 1000,
    fat: 1000,
    endurance: 1000,
    speed: 1000,
    kind: 0,
    form: 0,
};

/// The ranges, per mille, `(least, most)`. The default 1000 is the
/// geometric middle of frame, muscle, endurance and speed (each scales
/// what it drives), and the plain middle of fat (layers laid on).
pub const FRAME: (i32, i32) = (800, 1250);
pub const MUSCLE: (i32, i32) = (91, 11000);
pub const FAT: (i32, i32) = (0, 2000);
pub const ENDURANCE: (i32, i32) = (500, 2000);
pub const SPEED: (i32, i32) = (800, 1250);

/// The figures' names, in [`Build::values`] order (the stored keys' and
/// the `figures` frame's).
pub const NAMES: [&str; 5] = ["frame", "muscle", "fat", "endurance", "speed"];

/// How much of the muscle figure shows as muscle thickness: the muscle
/// radii grow as (muscle ÷ 1000)^this (herculean ×1.54, muscled ×1.13,
/// emaciated ×0.81).
pub const MUSCLE_LOOK: f64 = 0.18;
/// How much of the push the legs' drive takes: the feet's pace × (muscle
/// ÷ 1000)^this (herculean ×1.43, emaciated ×0.83).
pub const LEG_DRIVE: f64 = 0.15;

/// The six named bodies (the design's table; endurance and speed the
/// builder's, so each has a cost and a use: the herculean body tires
/// sooner than the muscled one and is a little slower; the emaciated body
/// is quick, light and easily knocked back, with little wind; the slight
/// body is quick and long-winded but weak; the pudgy body is heavy, slow
/// and short of wind, and stands its ground).
pub const NAMED: [(&str, Build); 6] = [
    ("default", DEFAULT),
    (
        "slight",
        Build {
            frame: 850,
            muscle: 600,
            fat: 500,
            endurance: 1300,
            speed: 1120,
            kind: 0,
            form: 0,
        },
    ),
    (
        "emaciated",
        Build {
            frame: 1000,
            muscle: 300,
            fat: 50,
            endurance: 700,
            speed: 1150,
            kind: 0,
            form: 0,
        },
    ),
    (
        "muscled",
        Build {
            frame: 1000,
            muscle: 2000,
            fat: 500,
            endurance: 1150,
            speed: 1060,
            kind: 0,
            form: 0,
        },
    ),
    (
        "herculean",
        Build {
            frame: 1200,
            muscle: 11000,
            fat: 500,
            endurance: 800,
            speed: 950,
            kind: 0,
            form: 0,
        },
    ),
    (
        "pudgy",
        Build {
            frame: 1200,
            muscle: 1000,
            fat: 2000,
            endurance: 750,
            speed: 880,
            kind: 0,
            form: 0,
        },
    ),
];

/// A named body's figures.
pub fn named(name: &str) -> Option<Build> {
    NAMED.iter().find(|(n, _)| *n == name).map(|(_, b)| *b)
}

impl Build {
    /// The figures in [`NAMES`] order.
    pub fn values(&self) -> [i32; 5] {
        [self.frame, self.muscle, self.fat, self.endurance, self.speed]
    }

    /// Figures `v` of the default make (a man). [`Build::with_values`]
    /// keeps a body's make.
    pub fn from_values(v: [i32; 5]) -> Build {
        DEFAULT.with_values(v)
    }

    /// Figures `v`, this build's make kept.
    pub fn with_values(&self, v: [i32; 5]) -> Build {
        Build {
            frame: v[0],
            muscle: v[1],
            fat: v[2],
            endurance: v[3],
            speed: v[4],
            ..*self
        }
    }

    /// This build in form `form` (creatures 1a).
    pub fn in_form(&self, form: u8) -> Build {
        Build { form, ..*self }
    }

    /// Whether the figures are the default body's, whatever the make.
    pub fn default_figures(&self) -> bool {
        self.values() == DEFAULT.values()
    }

    /// Each figure held to its range (the make kept).
    pub fn clamped(&self) -> Build {
        let c = |v: i32, (lo, hi): (i32, i32)| v.clamp(lo, hi);
        Build {
            frame: c(self.frame, FRAME),
            muscle: c(self.muscle, MUSCLE),
            fat: c(self.fat, FAT),
            endurance: c(self.endurance, ENDURANCE),
            speed: c(self.speed, SPEED),
            ..*self
        }
    }

    /// What shapes the body: its make (kind, form) and the figures that
    /// shape it (frame, muscle, fat).
    ///
    /// (creatures, slice 1b) The kind there is the kind whose fill it is
    /// (`creature::KindRow::fill`): an orc is shaped as a man of its
    /// figures, so it shares his voxels, his suits and his spawn rows.
    pub fn shape_key(&self) -> [i32; 5] {
        let fill = crate::creature::row(self.kind).fill;
        [i32::from(fill), i32::from(self.form), self.frame, self.muscle, self.fat]
    }

    pub fn is_default_shape(&self) -> bool {
        self.shape_key() == DEFAULT.shape_key()
    }

    /// The sculpt's factors: exactly 1 each for the default body.
    pub fn shape(&self) -> crate::sculpt::Shape {
        if self.is_default_shape() {
            return crate::sculpt::Shape::DEFAULT;
        }
        crate::sculpt::Shape {
            frame: f64::from(self.frame) / 1000.0,
            muscle: (f64::from(self.muscle.max(1)) / 1000.0).powf(MUSCLE_LOOK),
            fat: f64::from(self.fat) / 1000.0,
            // (creatures 6: the automaton is a smooth doll, not a man)
            form: if self.kind == crate::creature::AUTOMATON { crate::sculpt::DOLL } else { self.form },
        }
    }

    /// The arm's push, per mille of the default body's: the muscle figure.
    pub fn push_pm(&self) -> i64 {
        i64::from(self.muscle.max(1))
    }

    /// What the push does to a clicked swing, per mille: its force ×
    /// √(push) and its timing ÷ √(push) (the force model: a cut turned
    /// through the same arc by τ has `ω ∝ √τ`; a thrust driven over the
    /// same stroke has `P ∝ √F`, `T ∝ 1/√F`). Exactly 1000 by default.
    pub fn swing_pm(&self) -> i64 {
        ((self.push_pm() * 1000) as u64).isqrt() as i64
    }

    /// What the arm puts into a clicked blow's force, per mille (slice 1d,
    /// the owner's demigod; deeper cuts, slice 4): at or above the default
    /// muscle, its push itself (a strong arm keeps driving the weapon
    /// through the cut); below it, the push raised to `exp_pm` / 1000
    /// (`build.blow_exp_pm`: 500 = √, as the swing's timing takes it,
    /// [`Build::swing_pm`]): a slight arm (600) swings at about 775, not
    /// 600. The two meet at 1000. A thrust keeps the push itself (`exp_pm`
    /// 1000). Exactly 1000 by default.
    pub fn drive_blow_pm(&self, exp_pm: i64) -> i64 {
        if self.muscle >= 1000 || exp_pm == 1000 {
            return self.push_pm();
        }
        ((f64::from(self.muscle.max(1)) / 1000.0).powf(exp_pm as f64 / 1000.0) * 1000.0).round() as i64
    }

    /// The legs' drive, per mille: (muscle ÷ 1000)^[`LEG_DRIVE`].
    pub fn drive_pm(&self) -> i64 {
        if self.muscle == 1000 {
            return 1000;
        }
        ((f64::from(self.muscle.max(1)) / 1000.0).powf(LEG_DRIVE) * 1000.0).round() as i64
    }
}

/// Whether a body of `build` may swing in one hand a weapon whose
/// resistance to turning about the hand is `turn` (g·mm², the one-handed
/// grip's; [`crate::force::Matter::turn`]): its one arm's push turns it at
/// least as quickly as the default body's one arm turns the heaviest
/// weapon it holds in one hand by default, `reference_turn` (the
/// one-handed rows' most). The force model: `ω ∝ √(τ ÷ I)`, so the rule is
/// `push_pm × reference_turn ≥ 1000 × turn`. The default body may one-hand
/// exactly what it may today.
pub fn one_hands(build: &Build, turn: i64, reference_turn: i64) -> bool {
    i128::from(build.push_pm()) * i128::from(reference_turn) >= 1000 * i128::from(turn)
}

/// Stats and builds, 1c: the push (per mille of the default body's) at
/// which a body may hold great weapon `weapon` in one hand
/// ([`crate::force::one_handable`]), or `None` when it is not one: the
/// push that turns it in one hand as quickly as the default body's one arm
/// turns the broadsword ([`one_hands`]: `1000 × I ÷ I_broadsword`, rounded
/// up). Today's grips are the baseline; this only adds.
pub fn one_hand_push_pm(r: &ArenaRead<'_>, weapon: &str) -> fold3::Result<Option<i64>> {
    let Some((_, w)) = crate::force::one_handable(r, weapon)? else {
        return Ok(None);
    };
    let Some(sword) = r.weapons.get(&crate::force::SWUNG_REFERENCE.to_string())? else {
        return Ok(None);
    };
    let Some(reference) = crate::force::matter_in(r, &sword)? else {
        return Ok(None);
    };
    let i_ref = reference.turn.max(1);
    Ok(Some((1000 * w.turn + i_ref - 1) / i_ref))
}

/// Whether a body of `build` may hold `weapon` in one hand beyond today's
/// grips ([`unlocks`] for figures not yet stored: a new clone's).
pub fn unlocks_with(r: &ArenaRead<'_>, build: &Build, weapon: &str) -> fold3::Result<bool> {
    if build.muscle <= DEFAULT.muscle {
        return Ok(false);
    }
    Ok(one_hand_push_pm(r, weapon)?.is_some_and(|need| build.push_pm() >= need))
}

/// Whether `body` may hold `weapon` in one hand beyond today's grips (a
/// great weapon its push unlocks, [`one_hand_push_pm`]). Never for a
/// default body.
pub fn unlocks(r: &ArenaRead<'_>, body: BodyId, weapon: &str) -> fold3::Result<bool> {
    unlocks_with(r, &of(r, body)?, weapon)
}

/// A xorshift64 step (as the strike rolls and `respawn`'s loadout).
fn next(seed: &mut u64) -> u64 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *seed = x;
    x
}

/// A figure anywhere in `(lo, hi)`: evenly on a log scale for the figures
/// that scale (so the default is as likely below as above), evenly for
/// fat.
fn draw(seed: &mut u64, (lo, hi): (i32, i32), log: bool) -> i32 {
    let u = (next(seed) >> 11) as f64 / (1u64 << 53) as f64;
    let v = if log {
        let (a, b) = (f64::from(lo).ln(), f64::from(hi).ln());
        (a + (b - a) * u).exp()
    } else {
        f64::from(lo) + f64::from(hi - lo) * u
    };
    (v.round() as i32).clamp(lo, hi)
}

/// A new opponent's figures, rolled by `seed` (the session's rolls; a
/// test's own): each anywhere in its whole range, independently.
pub fn roll(seed: u64) -> Build {
    let mut seed = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    Build {
        frame: draw(&mut seed, FRAME, true),
        muscle: draw(&mut seed, MUSCLE, true),
        fat: draw(&mut seed, FAT, false),
        endurance: draw(&mut seed, ENDURANCE, true),
        speed: draw(&mut seed, SPEED, true),
        ..DEFAULT
    }
}

fn key(body: BodyId, name: &str) -> String {
    format!("body.{body}.{name}")
}

/// Whether a `tuning` row's key is a body's figure (kept by
/// `tuning::reset`, which drops only the knobs' overrides).
pub fn is_figure_key(k: &str) -> bool {
    k.starts_with("body.")
}

/// `body`'s figures as `r` holds them: the default for a body with none;
/// with its make (creatures 1a), from its `profiles` row.
pub fn of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Build> {
    let mut v = DEFAULT.values();
    for (i, name) in NAMES.iter().enumerate() {
        if let Some(x) = r.tuning.get(&key(body, name))? {
            v[i] = i32::try_from(x).unwrap_or(v[i]);
        }
    }
    let p = r.profiles.get(&body)?.unwrap_or_default();
    // (creatures, slice 3: the figures its kind holds, held: a skeleton's
    // muscle and fat, whatever is stored)
    Ok(crate::creature::held(Build { kind: p.kind, form: p.form, ..DEFAULT }.with_values(v)))
}

/// [`of`], in its own read.
pub fn read(db: &Db<Arena>, body: BodyId) -> fold3::Result<Build> {
    db.read(|r| of(r, body))
}

/// Keep `build` as `body`'s figures (nothing stored for the default).
/// Only the figures: its make is kept with its voxels ([`write_make`]).
pub fn write(tx: &mut ArenaWrite<'_>, body: BodyId, build: &Build) -> fold3::Result<()> {
    for (name, v) in NAMES.iter().zip(build.values()) {
        let k = key(body, name);
        if build.default_figures() {
            if tx.read().tuning.get(&k)?.is_some() {
                tx.tuning.remove(&k)?;
            }
        } else {
            tx.tuning.upsert(k, i64::from(v))?;
        }
    }
    Ok(())
}

/// Keep `build`'s make (creatures 1a: its kind and form) as `body`'s, in
/// its `profiles` row, read with this transaction's writes: no row is
/// written for a man with none (no row is the ordinary body).
pub fn write_make(tx: &mut ArenaWrite<'_>, body: BodyId, build: &Build) -> fold3::Result<()> {
    let had = tx.profiles.get(&body)?;
    let p = had.unwrap_or_default();
    if (p.kind, p.form) == (build.kind, build.form) {
        return Ok(());
    }
    tx.profiles.upsert(body, crate::schema::Profile { kind: build.kind, form: build.form, ..p })
}

/// Every body back to the default figures (`R`: `bodies::reset`).
pub fn clear_all(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    let keys: Vec<String> = tx
        .read()
        .tuning
        .iter()
        .filter_map(|row| match row {
            Ok((k, _)) if is_figure_key(&k) => Some(Ok(k)),
            Ok(_) => None,
            Err(e) => Some(Err(e)),
        })
        .collect::<fold3::Result<_>>()?;
    for k in keys {
        tx.tuning.remove(&k)?;
    }
    Ok(())
}

/// Stats and builds, slice 2: the `tuning` row that says the player has
/// chosen a body for the life in progress (1). `R` (`bodies::reset`,
/// [`clear_all`]) takes it away with the figures: a fresh start, chosen
/// again. Not a knob, as the figures are not.
pub const CHOSEN_KEY: &str = "body.1.chosen";

/// Whether a life is in progress: the player has chosen its body since
/// the arena was last made fresh.
pub fn life_in_progress(r: &ArenaRead<'_>) -> fold3::Result<bool> {
    Ok(r.tuning.get(&CHOSEN_KEY.to_string())?.is_some())
}

/// `body` given `build` (its figures held to their ranges), in one
/// transaction: when the figures that shape it change, it is re-made in
/// the new shape (a debugging re-form: whole again, its wounds, breaks
/// and paint gone; what it holds stays held); endurance and speed alone
/// only change its figures.
pub fn set_body(db: &Db<Arena>, body: BodyId, build: &Build) -> Result<(), String> {
    db.write(|tx| {
        // (the shape it was made in: slice 3's growth may have moved its
        // figures ahead of its voxels)
        let was = crate::growth::formed(&tx.read(), body)?;
        // (creatures 1a: the figures change, never the make)
        let build = was.with_values(build.clamped().values());
        if was.shape_key() == build.shape_key() {
            return write(tx, body, &build);
        }
        let name = tx.read().bodies.get(&body)?.map_or_else(|| "body".to_string(), |b| b.name);
        crate::bodies::remake(tx, body, &name, &build)?;
        // (blood, slice 2: made anew, with a full belt)
        crate::bandage::stock(tx, body, crate::bandage::START)?;
        // (items as matter, slice 3a-2: its suit made anew for the new shape)
        crate::armour::dress(tx, body, &build)
    })
    .map_err(|e| e.to_string())
}

/// The player chooses the named body `name` in form `form` (creatures 1a:
/// `sculpt::MALE` or `FEMALE`) for this life: it is made in that build
/// (whole: a fresh life) and the life is marked in progress.
pub fn choose(db: &Db<Arena>, name: &str, form: u8) -> Result<(), String> {
    let Some(build) = named(name) else {
        return Err(format!("there is no body {name:?}"));
    };
    if form > crate::sculpt::FEMALE {
        return Err(format!("there is no form {form}"));
    }
    let build = build.in_form(form);
    let player = crate::bodies::PLAYER;
    db.write(|tx| {
        let pname = tx.read().bodies.get(&player)?.map_or_else(|| "player".to_string(), |b| b.name);
        crate::bodies::remake(tx, player, &pname, &build)?;
        // (items as matter, slice 3a-1: its suit, made for this body)
        crate::armour::dress(tx, player, &build)?;
        // (blood, slice 2: a full belt, and the named bodies clot as an
        // ordinary body does)
        crate::bandage::stock(tx, player, crate::bandage::START)?;
        let p = tx.profiles.get(&player)?.unwrap_or_default();
        tx.profiles.upsert(player, crate::schema::Profile { clotting: 1000, grit: 1000, ..p })?;
        tx.tuning.upsert(CHOSEN_KEY.to_string(), 1)
    })
    .map_err(|e| e.to_string())
}

/// The grams one voxel (20 mm a side, 8 cm³) of `tissue` weighs, in
/// thousandths: its density (kg/m³) × 8. Armour is not body.
pub fn voxel_mg(tissue: Tissue) -> i64 {
    let density = match tissue {
        Tissue::Skin => 1100,
        Tissue::Fat => 900,
        // an artery is a relabelled muscle cell and weighs as one
        Tissue::Muscle | Tissue::Artery => 1060,
        Tissue::Bone => 1850,
        Tissue::Nerve => 1040,
        // (cords: a tendon and the feeling nerve are relabelled muscle
        // cells and weigh as one, so no body's weight moves)
        Tissue::Tendon | Tissue::Sense => 1060,
        Tissue::Brain => 1040,
        Tissue::Heart => 1060,
        Tissue::Lung => 400,
        // (the gut's organs are relabelled gut cells and weigh as one)
        Tissue::Gut | Tissue::Stomach | Tissue::Intestine | Tissue::Liver | Tissue::Spleen => 1040,
        Tissue::Armor => 0,
        Tissue::EyeLeft | Tissue::EyeRight => 1000,
    };
    density * 8
}

/// [`voxel_mg`] for a body of kind `kind` (creatures, slice 1b): its
/// row's own density where it has one (the orc's denser muscle), else the
/// human's. Exactly [`voxel_mg`] for a human.
pub fn kind_voxel_mg(kind: u8, tissue: Tissue) -> i64 {
    match crate::creature::row(kind).densities.iter().find(|(t, _)| *t == tissue) {
        Some((_, density)) => density * 8,
        None => voxel_mg(tissue),
    }
}

/// The weight of a body of these voxels, grams.
pub fn weight_g(tissues: impl IntoIterator<Item = Tissue>) -> i64 {
    kind_weight_g(crate::creature::HUMAN, tissues)
}

/// [`weight_g`] for a body of kind `kind` (creatures, slice 1b).
pub fn kind_weight_g(kind: u8, tissues: impl IntoIterator<Item = Tissue>) -> i64 {
    tissues.into_iter().map(|t| kind_voxel_mg(kind, t)).sum::<i64>() / 1000
}

/// The weight of a body of `build`'s make, whole, grams (its kind's
/// densities: creatures, slice 1b).
pub fn build_weight_g(build: &Build) -> i64 {
    kind_weight_g(build.kind, crate::voxels::fills_for(build).iter().flatten().map(|(_, t)| *t))
}

/// The default body's weight, whole, grams.
pub fn default_weight_g() -> i64 {
    use std::sync::OnceLock;
    static W: OnceLock<i64> = OnceLock::new();
    *W.get_or_init(|| weight_g(crate::voxels::fills().iter().flatten().map(|(_, t)| *t)))
}

/// `body`'s weight now: its voxels as `r` holds them, grams.
pub fn body_weight_g(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    Ok(body_mass_and_cells(r, body)?.0)
}

/// Mass in grams and the cell count for displaced water. Armour tissue
/// contributes weight but no volume. Round once for the whole body.
pub(crate) fn body_mass_and_cells(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<(i64, i64)> {
    let kind = crate::creature::of(r, body)?;
    let (mut mg, mut cells) = (0i64, 0i64);
    for row in r.tissue_cells.range((body, Tissue::Skin)..=(body, Tissue::LAST)) {
        let ((_, tissue), n) = row?;
        mg += kind_voxel_mg(kind, tissue) * n;
        if tissue != Tissue::Armor {
            cells += n;
        }
    }
    Ok((mg / 1000, cells))
}

/// `body`'s weight whole, at its spawn: its `baseline` counts (the voxels
/// it was made of) by tissue, grams. The default body's weight with none.
pub fn spawn_weight_g(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    use crate::schema::PartIx;
    let kind = crate::creature::of(r, body)?;
    let mut mg = 0i64;
    let mut any = false;
    for row in r.baseline.range((body, 0, Tissue::Skin)..=(body, PartIx::MAX, Tissue::LAST)) {
        let ((_, _, t), n) = row?;
        mg += kind_voxel_mg(kind, t) * i64::from(n);
        any = true;
    }
    Ok(if any { mg / 1000 } else { default_weight_g() })
}

/// The `figures` frame's rows: the player's and the clone's figures and
/// weights, as `r` holds them.
pub fn frame_rows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(BodyId, Build, i64)>> {
    let mut out = Vec::new();
    for body in crate::bodies::FIGHTERS {
        if r.bodies.contains(&body)? {
            out.push((body, of(r, body)?, spawn_weight_g(r, body)?));
        }
    }
    Ok(out)
}

/// The `kind` frame's rows (creatures 1a): every body that has a body row
/// and is not a male human, with its kind and form.
pub fn kind_rows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(BodyId, u8, u8)>> {
    let mut out = Vec::new();
    for row in r.profiles.iter() {
        let (body, p) = row?;
        if (p.kind, p.form) != (0, 0) && r.bodies.contains(&body)? {
            out.push((body, p.kind, p.form));
        }
    }
    Ok(out)
}

/// Body cosmetics: a look code is under this (the browser packs it,
/// `groom.js`: the body's 20 bits, then (outfits) the outfit's 14; room
/// to 40).
pub const LOOK_MAX: i64 = 1 << 40;

/// Keep `code` as `body`'s look (the `tuning` row `body.<id>.look`, as
/// the figures are kept: `R` takes it away with them, and the page sends
/// it again with its next choice of body).
pub fn set_look(db: &Db<Arena>, body: BodyId, code: i64) -> Result<(), String> {
    if !(0..LOOK_MAX).contains(&code) {
        return Err(format!("no look {code}"));
    }
    db.write(|tx| look_in(tx, body, code)).map_err(|e| e.to_string())
}

/// [`set_look`]'s write, in a transaction already open (its code checked).
pub(crate) fn look_in(tx: &mut ArenaWrite<'_>, body: BodyId, code: i64) -> fold3::Result<()> {
    tx.tuning.upsert(key(body, "look"), code)
}

/// A look code at or above this is not a chosen look but a draw: the
/// browser rolls the body's look from its low 32 bits (`Groom.roll`, as
/// it rolls an unchosen body's look from its id), so each new opponent
/// can wear a face and hair of its own.
pub const DRAWN_LOOK: i64 = 1 << 39;

/// Give a new `body` a look drawn from `seed` (each opponent its own
/// look: before, the clone's was rolled from its id and form only, so
/// every man it came as wore the one face and hair, and every woman
/// the other).
pub fn draw_look(db: &Db<Arena>, body: BodyId, seed: u64) -> Result<(), String> {
    set_look(db, body, DRAWN_LOOK | ((seed >> 32) & 0xffff_ffff) as i64)
}

/// Every fighter's kept look (body cosmetics), in body order.
pub fn look_rows(r: &ArenaRead<'_>) -> fold3::Result<Vec<(BodyId, i64)>> {
    let mut out = Vec::new();
    for body in crate::bodies::FIGHTERS {
        if let Some(c) = r.tuning.get(&key(body, "look"))? {
            if r.bodies.contains(&body)? {
                out.push((body, c));
            }
        }
    }
    Ok(out)
}

/// Whether a `figures` frame names only default bodies (or none).
pub fn frame_rows_all_default(frame: &str) -> bool {
    let w0 = default_weight_g();
    frame.lines().skip(1).all(|line| {
        let n: Vec<i64> = line.split_whitespace().filter_map(|w| w.parse().ok()).collect();
        n.len() == 7 && n[1..6].iter().all(|&v| v == 1000) && n[6] == w0
    })
}

/// What of a body of `weight_g` stands behind a weapon driven along its
/// length, from the default body's `share_g`: × weight ÷ the default
/// body's whole weight. Exactly `share_g` at the default weight.
pub fn share_g(share: i64, weight_g: i64) -> i64 {
    let w0 = default_weight_g();
    if weight_g == w0 {
        return share;
    }
    (share * weight_g + w0 / 2) / w0.max(1)
}

#[cfg(test)]
mod tests {
    use super::*;


    /// Deeper cuts, slice 4 (the owner: √ only for bodies weaker than
    /// normal): a slight arm's blow loses less (√), a strong one's is its
    /// figure as before, the two meet at 1000, and the exponent knob at
    /// 1000 (a thrust's) is the figure throughout.
    #[test]
    fn a_slight_arm_loses_less_and_a_strong_one_is_as_before() {
        let at = |muscle: i32, exp: i64| Build { muscle, ..DEFAULT }.drive_blow_pm(exp);
        assert_eq!(at(600, 500), 775);
        assert_eq!(at(1000, 500), 1000);
        assert_eq!((at(999, 500), at(1001, 500)), (999, 1001));
        assert_eq!((at(2000, 500), at(11000, 500)), (2000, 11000));
        assert_eq!(at(600, 1000), 600);
    }
    #[test]
    fn the_default_is_the_middle_of_every_range() {
        for (lo, hi) in [FRAME, MUSCLE, ENDURANCE, SPEED] {
            let mid = (f64::from(lo) * f64::from(hi)).sqrt();
            assert!((mid - 1000.0).abs() < 1.0, "{lo}..{hi}: {mid}");
        }
        assert_eq!((FAT.0 + FAT.1) / 2, 1000);
        assert_eq!(DEFAULT.swing_pm(), 1000);
        assert_eq!(DEFAULT.drive_pm(), 1000);
        assert_eq!(DEFAULT.push_pm(), 1000);
        assert_eq!(DEFAULT.shape(), crate::sculpt::Shape::DEFAULT);
        assert_eq!(share_g(2000, default_weight_g()), 2000);
    }

    /// Creatures, slice 1b: an orc is shaped as a man of its figures (the
    /// same voxels, the same cached fill) and weighs more by its denser
    /// muscle; a body's weight now reads its kind from its profile; a
    /// man's is as before. (`--nocapture` prints the orc's builds' weights.)
    #[test]
    fn an_orc_is_a_man_s_shape_at_its_own_densities() {
        use crate::creature::ORC;
        for (name, b) in NAMED {
            let orc = Build { kind: ORC, ..b };
            assert_eq!(orc.shape_key(), b.shape_key(), "{name}");
            assert!(std::sync::Arc::ptr_eq(&crate::voxels::fills_for(&orc), &crate::voxels::fills_for(&b)));
            let (wm, wo) = (build_weight_g(&b), build_weight_g(&orc));
            assert!(wo > wm, "{name}: {wo} {wm}");
            eprintln!("{name}: a man {wm} g, an orc {wo} g");
        }
        assert_eq!(kind_voxel_mg(ORC, Tissue::Muscle), 1150 * 8);
        assert_eq!(kind_voxel_mg(ORC, Tissue::Bone), voxel_mg(Tissue::Bone));
        assert_eq!(kind_voxel_mg(crate::creature::HUMAN, Tissue::Muscle), voxel_mg(Tissue::Muscle));
        assert!(DEFAULT.in_form(0).is_default_shape() && Build { kind: ORC, ..DEFAULT }.is_default_shape());
        // (a body's weight by its profile's kind)
        let db = crate::schema::memory();
        let clone = crate::bodies::CLONE;
        crate::bodies::spawn(&db, clone, "clone").unwrap();
        let w = |db: &Db<Arena>| db.read(|r| Ok::<_, fold3::Error>((body_weight_g(r, clone)?, spawn_weight_g(r, clone)?))).unwrap();
        let man = w(&db);
        assert_eq!(man.1, default_weight_g());
        db.write(|tx| tx.profiles.upsert(clone, crate::schema::Profile { kind: ORC, ..Default::default() })).unwrap();
        let orc = w(&db);
        assert!(orc.0 > man.0 && orc.1 > man.1, "{orc:?} {man:?}");
        assert_eq!(orc.1, build_weight_g(&Build { kind: ORC, ..DEFAULT }));
    }

    /// The browser holds the default body's weight (movement.js
    /// `DEFAULT_BODY_G`) and the legs' drive as here.
    #[test]
    fn the_browser_holds_the_default_weight() {
        let js = include_str!("../client/movement.js");
        let want = format!("const DEFAULT_BODY_G = {}, BODY_BURDEN = 0.05, LEG_DRIVE = {LEG_DRIVE};", default_weight_g());
        assert!(js.contains(&want), "{want}");
    }

    /// Slice 2: the ` menu (panel.js) holds the named bodies and the
    /// ranges as here.
    #[test]
    fn the_menu_holds_the_named_bodies_and_ranges() {
        let js = include_str!("../client/panel.js");
        for (name, b) in NAMED {
            let [f, m, fat, e, s] = b.values();
            let want = format!("[\"{name}\", [{f}, {m}, {fat}, {e}, {s}]]");
            assert!(js.contains(&want), "{want}");
        }
        for (name, (lo, hi)) in NAMES.iter().zip([FRAME, MUSCLE, FAT, ENDURANCE, SPEED]) {
            let want = format!("{name}: [{lo}, {hi}]");
            assert!(js.contains(&want), "{want}");
        }
    }

    #[test]
    fn the_named_bodies_are_in_range() {
        for (name, b) in NAMED {
            assert_eq!(b, b.clamped(), "{name}");
            assert_eq!(named(name), Some(b));
        }
        assert_eq!(named("default"), Some(DEFAULT));
    }

    /// The roll: every figure anywhere in its range, plainly varied, the
    /// same seed the same body.
    #[test]
    fn the_roll_covers_the_ranges() {
        let mut lo = [i32::MAX; 5];
        let mut hi = [i32::MIN; 5];
        let mut below = [0; 5];
        for s in 0..4000u64 {
            let b = roll(s);
            assert_eq!(b, roll(s));
            assert_eq!(b, b.clamped(), "seed {s}");
            for (i, v) in b.values().into_iter().enumerate() {
                lo[i] = lo[i].min(v);
                hi[i] = hi[i].max(v);
                below[i] += i32::from(v < 1000);
            }
        }
        for (i, (l, h)) in [FRAME, MUSCLE, FAT, ENDURANCE, SPEED].into_iter().enumerate() {
            // within 3% of each end of the range
            let span = h - l;
            assert!(lo[i] - l < span * 3 / 100 && h - hi[i] < span * 3 / 100, "{}: {}..{}", NAMES[i], lo[i], hi[i]);
            // about half below the default
            assert!((1700..2300).contains(&below[i]), "{}: {}", NAMES[i], below[i]);
        }
    }

    /// One-handing (the owner's ruling, 1c): today's grips are the
    /// baseline, and a push that turns a great weapon in one hand as
    /// quickly as the default body's one arm turns the broadsword unlocks
    /// it. The default body unlocks nothing; the herculean body unlocks
    /// the Zweihänder and the executioner's sword; the thresholds and
    /// what each named body unlocks are printed (and pinned below).
    #[test]
    fn one_handing_follows_from_the_push() {
        let db = crate::schema::memory();
        crate::arms::seed(&db).unwrap();
        db.read(|r| {
            let mut great = Vec::new();
            for row in r.weapons.iter() {
                let (id, _) = row?;
                if let Some(need) = one_hand_push_pm(r, &id)? {
                    great.push((id, need));
                }
            }
            eprintln!("thresholds: {great:?}");
            let ids: Vec<&str> = great.iter().map(|(id, _)| id.as_str()).collect();
            assert!(ids.contains(&"zweihander") && ids.contains(&"executioners-sword"), "{ids:?}");
            // never a weapon one-handed today, nor the spear (its own rows)
            for (id, _) in &great {
                let w = r.weapons.get(id)?.unwrap();
                assert!(w.hands >= 2 && id != "spear" && id != "gloves", "{id}");
            }
            for (name, b) in NAMED {
                let got: Vec<&str> = great
                    .iter()
                    .filter(|(id, _)| unlocks_with(r, &b, id).unwrap())
                    .map(|(id, _)| id.as_str())
                    .collect();
                eprintln!("{name}: {got:?}");
                match name {
                    "herculean" => {
                        assert!(got.contains(&"zweihander") && got.contains(&"executioners-sword"), "{got:?}")
                    }
                    "default" | "slight" | "emaciated" | "pudgy" => assert!(got.is_empty(), "{name}: {got:?}"),
                    _ => {}
                }
            }
            // in one hand the herculean arm turns each at least as quickly
            // as the default arm turns the broadsword: push ÷ I ≥ 1 ÷ I_ref
            let herc = named("herculean").unwrap();
            for id in ["zweihander", "executioners-sword"] {
                let need = great.iter().find(|(g, _)| g == id).unwrap().1;
                assert!(herc.push_pm() >= need, "{id}: {need}");
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// Slice 2: a fresh arena has no life in progress; choosing a body
    /// makes the player in it and starts the life; `R` makes it fresh
    /// again (default figures, a choice to make); the ` menu's figures
    /// re-form a body when its shape changes, keeping what it holds.
    #[test]
    fn choosing_a_body_starts_a_life_and_r_ends_it() {
        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let player = crate::bodies::PLAYER;
        let voxels = |body| db.read(|r| Ok::<_, fold3::Error>(r.voxels.iter().filter(|v| v.as_ref().unwrap().0.body == body).count())).unwrap();
        let before = voxels(player);
        assert!(!db.read(life_in_progress).unwrap());
        assert!(choose(&db, "nobody", 0).is_err());
        choose(&db, "herculean", 0).unwrap();
        assert!(db.read(life_in_progress).unwrap());
        assert_eq!(read(&db, player).unwrap(), named("herculean").unwrap());
        assert_eq!(voxels(player), 16900);
        crate::bodies::reset(&db).unwrap();
        assert!(!db.read(life_in_progress).unwrap());
        assert_eq!(read(&db, player).unwrap(), DEFAULT);
        assert_eq!(voxels(player), before);
        // choosing the default body is today's body
        choose(&db, "default", 0).unwrap();
        assert_eq!(voxels(player), before);
        // the ` menu: the clone made pudgy keeps its sword; its speed alone
        // changes no voxel
        let clone = crate::bodies::CLONE;
        let held = |db: &Db<Arena>| db.read(|r| r.holds.range((clone, 0)..=(clone, 1)).count());
        let had = held(&db);
        set_body(&db, clone, &named("pudgy").unwrap()).unwrap();
        assert_eq!(voxels(clone), 12876);
        assert_eq!(held(&db), had);
        set_body(&db, clone, &Build { speed: 1200, ..named("pudgy").unwrap() }).unwrap();
        assert_eq!(voxels(clone), 12876);
        assert_eq!(read(&db, clone).unwrap().speed, 1200);
        // held to the ranges
        set_body(&db, clone, &Build { muscle: 99_999, ..DEFAULT }).unwrap();
        assert_eq!(read(&db, clone).unwrap().muscle, MUSCLE.1);
    }

    #[test]
    fn figures_are_kept_per_body_and_only_when_not_default() {
        let db = crate::schema::memory();
        let herc = named("herculean").unwrap();
        db.write(|tx| write(tx, 2, &herc)).unwrap();
        assert_eq!(read(&db, 2).unwrap(), herc);
        assert_eq!(read(&db, 1).unwrap(), DEFAULT);
        // the knobs are not touched, and a tuning reset keeps the figures
        crate::tuning::reset(&db).unwrap();
        assert_eq!(read(&db, 2).unwrap(), herc);
        db.write(|tx| write(tx, 2, &DEFAULT)).unwrap();
        db.read(|r| assert_eq!(r.tuning.len().unwrap(), 0));
    }
}
