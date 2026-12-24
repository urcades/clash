//! Creatures (docs/superpowers/specs/2026-12-07-creatures-design.md):
//! a body's kind and form, the kinds' rows, and the draw that makes a new
//! opponent one.
//!
//! Slice 1a (the woman) laid the make down: `Profile::kind` and
//! `Profile::form`, read with a body's figures as its
//! [`crate::build::Build`] (`build::of`), written with its voxels
//! (`bodies::remake`), copied to its corpse (`respawn`), told to the page
//! in the `kind` frame. Slice 1b (the orc) lays the kind tables down
//! ([`ROWS`], design 3.3): one const row per kind, all ints or flags, read
//! by kind number. A kind gives the existing tissue slots its own matter
//! (the `kind_materials` table, seeded from [`KindRow::materials`] by
//! `arms::seed`; the strike judges each body by its own kind) and weight
//! ([`KindRow::densities`], `build::kind_voxel_mg`); its fill is a kind's
//! fill ([`KindRow::fill`]); a new opponent of it is drawn from its builds
//! with its own grit. The rules that judge a blow stay the same rules.
//!
//! Slice 2 (the undead) gives the rows the flags the rules read in place
//! of the old undead switch ([`KindRow::faints`], [`KindRow::dries`],
//! [`KindRow::clots`], [`KindRow::feels`], [`KindRow::breathes`],
//! [`KindRow::halved_ends`]), the vital slots (the `vitals` table,
//! [`write_vitals`]: what keeps a body of the kind alive), the ooze of its
//! wounds and the speed its figures are held to. Slice 3 (the skeleton)
//! gives a kind its own fill (`voxels::skeleton`, its own `shape_key`
//! slot), whether it has a fluid at all ([`KindRow::fluid`]), what its
//! signal floods through ([`KindRow::signal`]), whether its head off ends
//! it, what its voxels hold by in the structural walk and the figures it
//! holds ([`held`]). Slices 4 and 5 add the automaton's row.
//!
//! Every lookup takes a body id ([`of`]), never "the clone" (a seam for
//! mobs).

use crate::build::Build;
use crate::schema::{ArenaRead, ArenaWrite, BodyId, Material, Tissue};

/// The kinds (design 3.2). Built: the human (slice 1a), the orc (1b), the
/// undead (2) and the skeleton (3).
pub const HUMAN: u8 = 0;
pub const ORC: u8 = 1;
pub const UNDEAD: u8 = 2;
/// Slice 3.
pub const SKELETON: u8 = 3;
/// Slice 4.
pub const AUTOMATON: u8 = 4;
/// Beasts, slice 1 (docs/superpowers/specs/2026-12-17-beasts-design.md):
/// a dog on a man's 16 parts, held in its stance (`dog.rs`).
pub const DOG: u8 = 5;
/// Beasts, slice 5: a deer, the dog's way (`dog.rs`).
pub const DEER: u8 = 6;
/// Creature lab, slice 2: the giant crab, a body of its own plan (`plan.rs`,
/// from `game/models/creatures/giant-crab.txt`).
pub const CRAB: u8 = 7;

/// What `spawn.pin` asks for: 0 the mix; 1 a man; 2 a woman; 3 an orc;
/// 4 (slice 2) an undead; 5 (slice 3) a skeleton; 6 (slice 4) an
/// automaton.
pub const PIN_MIX: i64 = 0;
pub const PIN_MAN: i64 = 1;
pub const PIN_WOMAN: i64 = 2;
pub const PIN_ORC: i64 = 3;
pub const PIN_UNDEAD: i64 = 4;
pub const PIN_SKELETON: i64 = 5;
pub const PIN_AUTOMATON: i64 = 6;
/// (beasts, slice 1) a dog: never drawn by the mix, only pinned.
pub const PIN_DOG: i64 = 7;

/// One kind's row (design 3.3).
#[derive(Clone, Copy, Debug)]
pub struct KindRow {
    pub kind: u8,
    /// Its name in words ("orc"), for the logs and the report.
    pub name: &'static str,
    /// The kind whose fill its voxels are (design 3.4): the human's for
    /// the human and the orc (the orc differs by matter, weight, colour
    /// and grit only). Slices 3 and 4 give the skeleton's and the
    /// automaton's steps their own.
    pub fill: u8,
    /// Whether it may take the female form (design 3.2 call: only humans
    /// and, in slice 2, the undead).
    pub forms: bool,
    /// The named builds (`build::NAMED`) a new opponent of this kind is
    /// drawn from, one by the draw, each figure then moved by up to
    /// `<name>.spread_pm` of itself; empty: rolled over the whole ranges
    /// (`build::roll`), as a man's.
    pub builds: &'static [&'static str],
    /// The knobs its grit is rolled between at spawn (min, top).
    pub grit: (&'static str, &'static str),
    /// Its matter where it differs from the human's `materials` (design
    /// 3.5): the rows of `kind_materials` under this kind.
    pub materials: &'static [(Tissue, Material)],
    /// Its tissues' densities (kg/m³) where they differ from the human's
    /// (`build::voxel_mg`).
    pub densities: &'static [(Tissue, i64)],
    /// Slice 2 (design 3.3): whether running short of its fluid fells it
    /// (`blood::settle`'s faint line) ...
    pub faints: bool,
    /// ... and whether running dry ends it (a `Bled` death).
    pub dries: bool,
    /// Whether its wounds clot and it takes bandages (its belt's rolls at
    /// spawn, a wrap).
    pub clots: bool,
    /// Whether it feels pain: pain, the surge and the flinch (`pain.rs`).
    pub feels: bool,
    /// Whether it breathes: it can drown (`water.rs`), choke (`fire.rs`),
    /// retch or suffocate (`organs.rs`) and be knocked out
    /// (`blood::knock_out`).
    pub breathes: bool,
    /// Its vital slots (design 3.6): of the Brain and the Heart, those it
    /// dies without (`vitals`, [`write_vitals`]); a slot not named here
    /// owes nothing.
    pub vitals: &'static [Tissue],
    /// Whether being cut in two ends it (`strike`'s `record_deaths`,
    /// `Halved`).
    pub halved_ends: bool,
    /// The knob (per mille) its wounds drain at, of a man's, while it has
    /// fluid left (design 6.2: the undead's ooze); none: a man's.
    pub ooze: Option<&'static str>,
    /// The range its speed figure is held to at spawn (per mille); none:
    /// as rolled.
    pub speed: Option<(i32, i32)>,
    /// Slice 3: whether its head off is how it ended (`record_deaths`'
    /// `Head`): a kind whose brain is in its head; not the skeleton, whose
    /// core is in its chest (beheaded, it fights on).
    pub head_ends: bool,
    /// Slice 3 (design 3.3, 7.3): whether it has a fluid at all: a pool
    /// (its `blood` row, filled at spawn) and wounds that drain. None: no
    /// row, so `blood::settle` leaves it alone, and its wounds drain
    /// nothing (the skeleton).
    pub fluid: bool,
    /// The tissue its signal floods through from the Brain slot (design
    /// 3.7): Nerve, or Bone for the skeleton (`strike::signal_through`).
    pub signal: Tissue,
    /// The knob (whole neighbours, in thousandths) a voxel of it holds by
    /// in the structural walk (`sever::split_with`'s `bridge_min`): none,
    /// `sever.bridge_min`. (Slice 3: the skeleton's bone is held by bone
    /// alone, with no flesh round it, so one bone neighbour holds it,
    /// `skeleton.bridge_min`; else its thin bones and the bridges at its
    /// joints would fall apart at the first blow.)
    pub holds_by: Option<&'static str>,
    /// The muscle and fat figures it is held to at spawn, whatever was
    /// rolled (design 7.3: the skeleton's push is "magic", 1000; it has no
    /// fat, 0); none: as rolled.
    pub muscle: Option<i32>,
    pub fat: Option<i32>,
    /// Slice 4: the frame and speed figures it is held to at spawn (the
    /// automaton's, design 8.2); none: as rolled.
    pub frame: Option<i32>,
    pub held_speed: Option<i32>,
    /// Slice 4 (design 8.3): the knob (ml, in thousandths) its pool is
    /// filled to at spawn whatever its weight (the automaton's oil); none:
    /// `bleed.ml_per_kg` of its weight.
    pub pool: Option<&'static str>,
    /// Whether its pool comes back once nothing drains (a living body's
    /// blood; not a machine's oil).
    pub refills: bool,
    /// Whether fire chars it (skin, fat and muscle: `fire::char_part`);
    /// the automaton's works do not char: its oil burns instead.
    pub chars: bool,
    /// Slice 4 (design 8.3, 8.6): its fluid is oil: what it leaks lies on
    /// the place it stands on (`fire.rs`'s oil on a top), an open wound
    /// keeps it oiled (it catches from any flame), and aflame it burns its
    /// own oil (`auto.burn_ul`).
    pub oily: bool,
    /// The knob (per mille of full) below which it slows as its fluid runs
    /// low (design 8.3: its push and pace fall in step with what is left);
    /// none: it does not.
    pub slows: Option<&'static str>,
    /// The suit it is always dressed in, made from its own fills (design
    /// 8.4: the automaton's works plate, `armour::WORKS`); none: a suit as
    /// its kind wears one ([`suited`]).
    pub suit: Option<u8>,
    /// Whether its plates are bolted on (design 8.4): it cannot take them
    /// off or take from a stand; they are knocked off or pried.
    pub bolted: bool,
    /// Whether a blunt blow that crushes its frame at a joint jams the
    /// segment that joint turns (design 8.5, `breaks::JAMMED`).
    pub jams: bool,
    /// Fix-ups, call 2: the row its bare foot stomps with
    /// ([`crate::stomp::FEET`]): flesh over the heel bone for the living
    /// and the undead, bare bone for the skeleton, the iron frame for the
    /// automaton. A worn boot's row takes its place.
    pub foot: &'static str,
}

const fn material(shear_y: i32, shear_f: i32, impact_y: i32, impact_f: i32, absorb_pm: i32) -> Material {
    Material { shear_y, shear_f, impact_y, impact_f, absorb_pm }
}

/// The orc's hide (design 5.2): skin's shear yield and fail × 1.6, impact
/// × 1.5, absorb as skin's (human skin: 20, 40, 15, 50, 100).
pub const ORC_HIDE: Material = material(32, 64, 22, 75, 100);
/// The orc's denser muscle, and its arteries (a relabelled muscle cell is
/// its muscle's matter exactly, as a man's is). Human muscle: 35, 60, 30,
/// 70, 250.
pub const ORC_MUSCLE: Material = material(40, 68, 34, 78, 250);

/// (beasts, slice 1) The dog's hide under its coat: a little tougher
/// than a man's skin to cut (shear × 1.25), as tough to bruise.
pub const DOG_HIDE: Material = material(25, 50, 15, 50, 100);

/// The automaton's frame (design 8.2: iron tubes), its works (gears,
/// springs, cable; its linkage, pump, tank, lines and lenses too) and its
/// core.
pub const AUTO_FRAME: Material = material(300, 450, 200, 380, 60);
pub const AUTO_WORKS: Material = material(90, 140, 70, 120, 150);
pub const AUTO_CORE: Material = material(80, 120, 60, 110, 100);

/// A living body's flags (the human's and the orc's): it faints and dies
/// of blood loss, clots and takes bandages, feels, breathes, dies without
/// its brain or its heart and of being cut in two.
const LIVING: (bool, bool, bool, bool, bool, &[Tissue], bool) =
    (true, true, true, true, true, &[Tissue::Brain, Tissue::Heart], true);

/// The kinds' rows, by kind number.
pub const ROWS: [KindRow; 7] = [
    KindRow {
        kind: HUMAN,
        name: "man",
        fill: HUMAN,
        forms: true,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[],
        densities: &[],
        faints: LIVING.0,
        dries: LIVING.1,
        clots: LIVING.2,
        feels: LIVING.3,
        breathes: LIVING.4,
        vitals: LIVING.5,
        halved_ends: LIVING.6,
        ooze: None,
        speed: None,
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: None,
        fat: None,
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot",
    },
    KindRow {
        kind: ORC,
        name: "orc",
        fill: HUMAN,
        forms: false,
        // (owner: "the muscled or herculean or pudgy specification of
        // humanoid, but with tougher skin + more muscle density + more
        // grit")
        builds: &["muscled", "herculean", "pudgy"],
        grit: ("orc.grit_min_pm", "orc.grit_max_pm"),
        materials: &[(Tissue::Skin, ORC_HIDE), (Tissue::Muscle, ORC_MUSCLE), (Tissue::Artery, ORC_MUSCLE)],
        densities: &[(Tissue::Muscle, 1150), (Tissue::Artery, 1150)],
        faints: LIVING.0,
        dries: LIVING.1,
        clots: LIVING.2,
        feels: LIVING.3,
        breathes: LIVING.4,
        vitals: LIVING.5,
        halved_ends: LIVING.6,
        ooze: None,
        speed: None,
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: None,
        fat: None,
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot",
    },
    // (design 6; owner: "it ends only when the brain is destroyed or the
    // head comes off") a dead man's body, his sculpt and matter: it bleeds
    // dark and slow but never faints or dies of it, feels nothing, does
    // not breathe, takes no bandage, owes nothing for its heart and fights
    // on cut in two; it comes on, but not quickly
    KindRow {
        kind: UNDEAD,
        name: "undead",
        fill: HUMAN,
        forms: true,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[],
        densities: &[],
        faints: false,
        dries: false,
        clots: false,
        feels: false,
        breathes: false,
        vitals: &[Tissue::Brain],
        halved_ends: false,
        ooze: Some("undead.ooze_pm"),
        speed: Some((800, 950)),
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: None,
        fat: None,
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot",
    },
    // (design 7; owner: "ended by destroying a chest core") bone alone,
    // its own fill (`voxels::skeleton`): the core in its chest is its only
    // vital (the Brain slot), its signal runs through its bone, it has no
    // fluid, feels nothing, does not breathe or tire, takes no bandage and
    // fights on cut in two or beheaded; frame and speed rolled as a man's,
    // its push 1000 ("magic stands in for strength"), no fat; a man's
    // bone, at bone's weight, so it is light
    KindRow {
        kind: SKELETON,
        name: "skeleton",
        fill: SKELETON,
        forms: false,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[],
        densities: &[],
        faints: false,
        dries: false,
        clots: false,
        feels: false,
        breathes: false,
        vitals: &[Tissue::Brain],
        halved_ends: false,
        ooze: None,
        speed: None,
        head_ends: false,
        fluid: false,
        signal: Tissue::Bone,
        holds_by: Some("skeleton.bridge_min"),
        muscle: Some(1000),
        fat: Some(0),
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot-bone",
    },
    // (design 8; owner: "a machine all through, and it can be taken
    // apart") the human fill without skin or fat, its slots renamed: a
    // frame (Bone) of iron tubes, works (Muscle) of gears and springs, its
    // linkage (Nerve) carrying the core's drive, the core (Brain, in its
    // head), the pump (Heart), the oil tank (Lung), oil lines (Artery), a
    // gear train (Gut), lenses (eyes). Oil for blood (`auto.oil_ml`
    // whatever its weight): it does not faint, but dry it seizes; it
    // slows below `auto.slow_pm`; no clotting, pain or breath; its core
    // its only vital; not ended cut in two (its oil pours out); its works
    // plate bolted on (suit 5); blunt blows jam its joints
    KindRow {
        kind: AUTOMATON,
        name: "automaton",
        fill: AUTOMATON,
        forms: false,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[
            (Tissue::Bone, AUTO_FRAME),
            (Tissue::Muscle, AUTO_WORKS),
            (Tissue::Artery, AUTO_WORKS),
            (Tissue::Nerve, AUTO_WORKS),
            (Tissue::Heart, AUTO_WORKS),
            (Tissue::Lung, AUTO_WORKS),
            (Tissue::Gut, AUTO_WORKS),
            (Tissue::EyeLeft, AUTO_WORKS),
            (Tissue::EyeRight, AUTO_WORKS),
            (Tissue::Brain, AUTO_CORE),
        ],
        densities: &[
            (Tissue::Bone, 4000),
            (Tissue::Muscle, 2500),
            (Tissue::Artery, 2500),
            (Tissue::Nerve, 2500),
            (Tissue::Heart, 2500),
            (Tissue::Lung, 2500),
            (Tissue::Gut, 2500),
            (Tissue::Brain, 2500),
            (Tissue::EyeLeft, 2500),
            (Tissue::EyeRight, 2500),
        ],
        faints: false,
        dries: true,
        clots: false,
        feels: false,
        breathes: false,
        vitals: &[Tissue::Brain],
        halved_ends: false,
        ooze: None,
        speed: None,
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: Some(2000),
        fat: Some(0),
        frame: Some(1100),
        held_speed: Some(900),
        pool: Some("auto.oil_ml"),
        refills: false,
        chars: false,
        oily: true,
        slows: Some("auto.slow_pm"),
        suit: Some(crate::armour::WORKS),
        bolted: true,
        jams: true,
        foot: "foot-frame",
    },
    // (beasts, slice 1) a dog, its own sculpt on a man's parts (`dog.rs`):
    // a living body as a man is (it faints and bleeds out, clots, feels,
    // breathes, dies without its brain or its heart), with a tougher hide
    // under its coat; it takes no bandage (no hands to wrap with) and
    // wears nothing made for a man (`suited`: its fill is its own)
    KindRow {
        kind: DOG,
        name: "dog",
        fill: DOG,
        forms: false,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[(Tissue::Skin, DOG_HIDE)],
        densities: &[],
        faints: LIVING.0,
        dries: LIVING.1,
        clots: true,
        feels: LIVING.3,
        breathes: LIVING.4,
        vitals: LIVING.5,
        halved_ends: LIVING.6,
        ooze: None,
        speed: None,
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: None,
        fat: None,
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot",
    },
    // (beasts, slice 5) a deer: the dog's way (`dog.rs`, its own sculpt
    // on the same stance: slight, long-legged, antlered), prey, no jaw to
    // bite with (`bite::bites`)
    KindRow {
        kind: DEER,
        name: "deer",
        fill: DEER,
        forms: false,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[(Tissue::Skin, DOG_HIDE)],
        densities: &[],
        faints: LIVING.0,
        dries: LIVING.1,
        clots: true,
        feels: LIVING.3,
        breathes: LIVING.4,
        vitals: LIVING.5,
        halved_ends: LIVING.6,
        ooze: None,
        speed: None,
        head_ends: true,
        fluid: true,
        signal: Tissue::Nerve,
        holds_by: None,
        muscle: None,
        fat: None,
        frame: None,
        held_speed: None,
        pool: None,
        refills: true,
        chars: true,
        oily: false,
        slows: None,
        suit: None,
        bolted: false,
        jams: false,
        foot: "foot",
    },
];

/// Kind `kind`'s row: the human's for a kind with none (yet).
pub fn row(kind: u8) -> &'static KindRow {
    ROWS.iter().find(|r| r.kind == kind).or_else(|| crate::plan::of_kind(kind).map(|p| &p.row)).unwrap_or(&ROWS[0])
}

/// Body `body`'s kind as `r` holds it (its `profiles` row; none: human).
pub fn of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<u8> {
    Ok(r.profiles.get(&body)?.map_or(HUMAN, |p| p.kind))
}

/// Body `body`'s kind row as `r` holds it.
pub fn row_of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<&'static KindRow> {
    Ok(row(of(r, body)?))
}

/// Body `body`'s kind row as this transaction has it (its own writes
/// included).
pub fn row_in(tx: &ArenaWrite<'_>, body: BodyId) -> fold3::Result<&'static KindRow> {
    Ok(row(tx.profiles.get(&body)?.map_or(HUMAN, |p| p.kind)))
}

/// The share a share of fluid `ul` comes to for a kind of `row` (its ooze
/// knob, per mille, as `r` holds it): `ul` itself for a kind with none.
pub fn oozed(r: &ArenaRead<'_>, row: &KindRow, ul: u64) -> fold3::Result<u64> {
    Ok(match row.ooze {
        None => ul,
        Some(key) => {
            let pm = (crate::tuning::value_in(r, key)? / 1000).clamp(0, 1000) as u64;
            ul.saturating_mul(pm) / 1000
        }
    })
}

/// (Slice 4, design 8.3) How much of its pace and push body `body` keeps
/// as its fluid runs low, per mille: 1000 for a kind that does not slow
/// ([`KindRow::slows`]) or above its line; below it, in step with what is
/// left (the line's share of full is 1000, none left is 0).
pub fn slowed_pm(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let Some(key) = row_of(r, body)?.slows else {
        return Ok(1000);
    };
    let Some(b) = r.blood.get(&body)? else {
        return Ok(1000);
    };
    let line = (crate::tuning::value_in(r, key)? / 1000).clamp(0, 1000);
    Ok(slowed_at(crate::blood::left_pm(&b), line))
}

/// What a body with `left` (per mille of full) keeps of its pace and push
/// under a slowing line of `line` (pure).
pub fn slowed_at(left: i64, line: i64) -> i64 {
    if line <= 0 || left >= line {
        1000
    } else {
        (left.max(0) * 1000 / line).clamp(0, 1000)
    }
}

/// What a body of kind `kind` owes of its Brain and its Heart to stay
/// alive (design 3.6), from how many of each it had at spawn (`brain`,
/// `heart`): `−alive_pm × count` for a vital slot, 0 for one that is not.
pub fn vitals_of(kind: u8, brain: u32, heart: u32) -> [(Tissue, i64); 2] {
    let r = row(kind);
    let owed = |t: Tissue, n: u32| if r.vitals.contains(&t) { -crate::schema::alive_pm(t) * i64::from(n) } else { 0 };
    [(Tissue::Brain, owed(Tissue::Brain, brain)), (Tissue::Heart, owed(Tissue::Heart, heart))]
}

/// Write `body`'s `vitals` rows for a body of kind `kind` with `brain`
/// and `heart` voxels at spawn ([`vitals_of`]). Every spawned body has
/// both rows, so its organ conditions always have a key.
pub fn write_vitals(tx: &mut ArenaWrite<'_>, body: BodyId, kind: u8, brain: u32, heart: u32) -> fold3::Result<()> {
    for (t, owed) in vitals_of(kind, brain, heart) {
        if tx.vitals.get(&(body, t))? != Some(owed) {
            tx.vitals.upsert((body, t), owed)?;
        }
    }
    Ok(())
}

/// [`write_vitals`] for `body` as kind `kind`, from its spawn counts as
/// committed (`baseline`): a kind changed on a standing body.
pub fn rewrite_vitals(tx: &mut ArenaWrite<'_>, body: BodyId, kind: u8) -> fold3::Result<()> {
    let r = tx.read();
    let mut n = [0u32; 2];
    for row in r.baseline.range((body, 0, Tissue::Skin)..=(body, crate::schema::PartIx::MAX, Tissue::LAST)) {
        let ((_, _, t), c) = row?;
        match t {
            Tissue::Brain => n[0] += c,
            Tissue::Heart => n[1] += c,
            _ => {}
        }
    }
    write_vitals(tx, body, kind, n[0], n[1])
}

/// The kinds a `kind` line may set on a standing body (a test aid, the `
/// menu): every kind with a row.
pub fn settable(kind: u8) -> bool {
    row(kind).kind == kind
}

/// Make standing body `body` (1 or 2) kind `kind` (a test aid: the `
/// menu's kind pin, the `kind` and `undead` lines). A kind of the same
/// fill (a man's, an orc's, an undead's voxels): its profile's kind, its
/// form kept, and its `vitals` rewritten for the kind; its voxels, blood
/// and wounds stay as they are. (Slice 3) A kind of another fill (to or
/// from a skeleton): the body made anew of the kind, whole, in its figures
/// (those the kind holds held, [`held`]; its form kept if the kind takes
/// one), with the belt and the suit a body of the kind spawns with.
pub fn set_kind(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, kind: u8) -> Result<(), String> {
    if !settable(kind) {
        return Err(format!("no kind {kind} to set"));
    }
    db.write(|tx| {
        let p = tx.profiles.get(&body)?.unwrap_or_default();
        if tx.read().bodies.contains(&body)? && row(p.kind).fill != row(kind).fill {
            let was = crate::growth::formed(&tx.read(), body)?;
            let form = if row(kind).forms { was.form } else { crate::sculpt::MALE };
            let build = held(Build { kind, form, ..was });
            let name = tx.read().bodies.get(&body)?.map_or_else(|| "body".to_string(), |b| b.name);
            crate::bodies::remake(tx, body, &name, &build)?;
            crate::bandage::stock(tx, body, if row(kind).clots { crate::bandage::START } else { 0 })?;
            return dress(tx, body, &build);
        }
        if p.kind != kind {
            tx.profiles.upsert(body, crate::schema::Profile { kind, ..p })?;
        }
        if tx.read().bodies.contains(&body)? {
            rewrite_vitals(tx, body, kind)?;
        }
        Ok(())
    })
    .map_err(|e| format!("could not set the kind: {e}"))
}

/// Whether a body of kind `kind` wears a suit made for it (slice 3: only a
/// kind of a man's fill; plate made for a skeleton is on the side list).
pub fn suited(kind: u8) -> bool {
    row(kind).fill == HUMAN
}

/// Dress `body` made of `build` in its suit (`armour::dress`), or (a kind
/// that wears none, [`suited`]) in nothing; (slice 4) a kind with a suit
/// of its own (the automaton's works plate) in that, whole.
pub fn dress(tx: &mut ArenaWrite<'_>, body: BodyId, build: &Build) -> fold3::Result<()> {
    if let Some(suit) = row(build.kind).suit {
        crate::armour::set_suit_built(tx, body, crate::armour::whole(suit), build)
    } else if suited(build.kind) {
        crate::armour::dress(tx, body, build)
    } else {
        crate::armour::set_suit_built(tx, body, [crate::armour::NONE; crate::armour::PIECES], build)
    }
}

/// The draw's weights by kind (design 9.2), each a knob: (slice 5) the
/// undead's, the skeleton's and the automaton's with the human's and the
/// orc's. At the defaults (50, 26, 8, 8, 8) half are human (half of them
/// women, `spawn.female_pm`), a quarter orcs, and one in twelve or so each
/// of the rarer three; the undead a woman by the same share.
pub const WEIGHTS: [(u8, &str); 5] = [
    (HUMAN, "spawn.human"),
    (ORC, "spawn.orc"),
    (UNDEAD, "spawn.undead"),
    (SKELETON, "spawn.skeleton"),
    (AUTOMATON, "spawn.automaton"),
];

/// A xorshift step of its own (as `build`'s), so the draw takes nothing
/// from the session's rolls.
fn next(seed: &mut u64) -> u64 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *seed = x;
    x
}

/// A stream of the draw `seed` under constant `salt` (each choice its own,
/// so adding one moves none of the others).
fn stream(seed: u64, salt: u64) -> u64 {
    (seed ^ salt).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1
}

/// A new opponent's make (kind, form) from the spawn's own draw `seed`
/// (`seed ^` constants of its own: no second `rolls.next_u64()`, so every
/// later strike roll is as before): a kind by the `spawn.<kind>` weights,
/// a human a woman `spawn.female_pm` of the time, unless `spawn.pin` names
/// one.
pub fn draw(r: &ArenaRead<'_>, seed: u64) -> fold3::Result<(u8, u8)> {
    let pin = crate::tuning::value_in(r, "spawn.pin")? / 1000;
    let female_pm = crate::tuning::value_in(r, "spawn.female_pm")? / 1000;
    let mut weights = [(HUMAN, 0i64); WEIGHTS.len()];
    for (w, (kind, key)) in weights.iter_mut().zip(WEIGHTS) {
        *w = (kind, crate::tuning::value_in(r, key)? / 1000);
    }
    let kind = kind_of(seed, pin, &weights);
    let form = if row(kind).forms { form_of(seed, pin, female_pm) } else { crate::sculpt::MALE };
    Ok((kind, form))
}

/// The kind of a draw `seed` under `pin` and the `weights` (pure): the
/// pinned kind, else one by weight (all 0: a human).
pub fn kind_of(seed: u64, pin: i64, weights: &[(u8, i64)]) -> u8 {
    match pin {
        PIN_MAN | PIN_WOMAN => HUMAN,
        PIN_ORC => ORC,
        PIN_UNDEAD => UNDEAD,
        PIN_SKELETON => SKELETON,
        PIN_AUTOMATON => AUTOMATON,
        PIN_DOG => DOG,
        _ => {
            let total: i64 = weights.iter().map(|(_, w)| (*w).max(0)).sum();
            if total <= 0 {
                return HUMAN;
            }
            let mut s = stream(seed, 0x4B49_4E44_0000_0002);
            let mut roll = ((next(&mut s) >> 11) % total as u64) as i64;
            for &(kind, w) in weights {
                let w = w.max(0);
                if roll < w {
                    return kind;
                }
                roll -= w;
            }
            HUMAN
        }
    }
}

/// The form of a draw `seed` under `pin` and `female_pm` (pure).
pub fn form_of(seed: u64, pin: i64, female_pm: i64) -> u8 {
    match pin {
        PIN_MAN => crate::sculpt::MALE,
        PIN_WOMAN => crate::sculpt::FEMALE,
        _ => {
            let mut s = stream(seed, 0x4B49_4E44_0000_0001);
            let roll = (next(&mut s) >> 11) % 1000;
            if (roll as i64) < female_pm.clamp(0, 1000) { crate::sculpt::FEMALE } else { crate::sculpt::MALE }
        }
    }
}

/// The figures of a new opponent drawn from `names` (named builds) by the
/// draw `seed` (pure): one of them, each figure then moved by up to
/// `spread_pm` of itself (held to the ranges). The man's figures for an
/// empty list.
pub fn figures_of(seed: u64, names: &[&str], spread_pm: i64) -> Option<Build> {
    if names.is_empty() {
        return None;
    }
    let mut s = stream(seed, 0x4B49_4E44_0000_0003);
    let base = crate::build::named(names[((next(&mut s) >> 11) % names.len() as u64) as usize])?;
    let spread = spread_pm.clamp(0, 1000);
    let v = base.values().map(|x| {
        // (-1000..=1000 thousandths of the spread)
        let r = ((next(&mut s) >> 11) % 2001) as i64 - 1000;
        let x = i64::from(x);
        i32::try_from(x + x * spread * r / 1_000_000).unwrap_or(i32::MAX)
    });
    Some(base.with_values(v).clamped())
}

/// `build` made as a new opponent of `seed`'s draw ([`draw`]): its kind
/// and form, and (a kind with builds of its own, the orc) its figures
/// drawn from them ([`figures_of`], `<kind>.spread_pm`).
pub fn drawn(r: &ArenaRead<'_>, seed: u64, build: &Build) -> fold3::Result<Build> {
    let (kind, form) = draw(r, seed)?;
    let row = row(kind);
    let mut figures = match row.builds {
        [] => *build,
        names => {
            let spread = crate::tuning::value_in(r, &format!("{}.spread_pm", row.name))? / 1000;
            figures_of(seed, names, spread).unwrap_or(*build)
        }
    };
    // (slice 2: the undead's speed held to its row's range)
    if let Some((lo, hi)) = row.speed {
        figures.speed = figures.speed.clamp(lo, hi);
    }
    Ok(held(Build { kind, form, ..figures }))
}

/// `build` with the figures its kind holds (slice 3: the skeleton's muscle
/// and fat, [`KindRow::muscle`], [`KindRow::fat`]; slice 4: the
/// automaton's frame and speed too).
pub fn held(build: Build) -> Build {
    let r = row(build.kind);
    Build {
        muscle: r.muscle.unwrap_or(build.muscle),
        fat: r.fat.unwrap_or(build.fat),
        frame: r.frame.unwrap_or(build.frame),
        speed: r.held_speed.unwrap_or(build.speed),
        ..build
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// About half of the drawn are women at the default share; the pin
    /// gives the one it names; the same seed the same make.
    #[test]
    fn the_draw_makes_women_by_the_share_and_the_pin() {
        let women = (0..4000u64).filter(|&s| form_of(s, PIN_MIX, 500) == crate::sculpt::FEMALE).count();
        assert!((1800..2200).contains(&women), "{women}");
        assert!((0..500u64).all(|s| form_of(s, PIN_MIX, 0) == crate::sculpt::MALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_MIX, 1000) == crate::sculpt::FEMALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_MAN, 1000) == crate::sculpt::MALE));
        assert!((0..500u64).all(|s| form_of(s, PIN_WOMAN, 0) == crate::sculpt::FEMALE));
        assert_eq!(form_of(77, PIN_MIX, 500), form_of(77, PIN_MIX, 500));
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 1000).unwrap();
        db.read(|r| {
            assert_eq!(draw(r, 5)?, (HUMAN, crate::sculpt::MALE));
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// The kind by its weights: at the defaults (50 human, 26 orc) about a
    /// third are orcs; an orc is always male; the pin gives the one it
    /// names; no weight at all is a human.
    #[test]
    fn the_draw_makes_orcs_by_their_weight_and_the_pin() {
        let w = [(HUMAN, 50), (ORC, 26)];
        let orcs = (0..7600u64).filter(|&s| kind_of(s, PIN_MIX, &w) == ORC).count();
        assert!((2400..2800).contains(&orcs), "{orcs}");
        assert!((0..500u64).all(|s| kind_of(s, PIN_ORC, &[(HUMAN, 1), (ORC, 0)]) == ORC));
        assert!((0..500u64).all(|s| kind_of(s, PIN_MAN, &[(HUMAN, 0), (ORC, 1)]) == HUMAN));
        assert!((0..500u64).all(|s| kind_of(s, PIN_WOMAN, &[(HUMAN, 0), (ORC, 1)]) == HUMAN));
        assert!((0..500u64).all(|s| kind_of(s, PIN_MIX, &[(HUMAN, 0), (ORC, 0)]) == HUMAN));
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 3000).unwrap();
        crate::tuning::set(&db, "spawn.female_pm", 1_000_000).unwrap();
        db.read(|r| {
            for seed in 0..50 {
                assert_eq!(draw(r, seed)?, (ORC, crate::sculpt::MALE));
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// An orc's figures are one of its three builds, each figure within
    /// its spread of that build's; all three come up; a man's are his
    /// roll's, untouched.
    #[test]
    fn an_orc_is_drawn_muscled_herculean_or_pudgy() {
        let names = row(ORC).builds;
        let mut seen = [false; 3];
        for seed in 0..300u64 {
            let b = figures_of(seed, names, 100).unwrap();
            let near = names
                .iter()
                .position(|n| {
                    let base = crate::build::named(n).unwrap();
                    let lo = base.with_values(base.values().map(|x| x - x / 10 - 1)).clamped().values();
                    let hi = base.with_values(base.values().map(|x| x + x / 10 + 1)).clamped().values();
                    (0..5).all(|i| (lo[i]..=hi[i]).contains(&b.values()[i]))
                })
                .unwrap_or_else(|| panic!("{b:?}"));
            seen[near] = true;
            assert_eq!(b, b.clamped(), "held to the ranges");
        }
        assert_eq!(seen, [true; 3]);
        assert_eq!(figures_of(7, &[], 100), None);
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 3000).unwrap();
        let man = crate::build::roll(9);
        db.read(|r| {
            let orc = drawn(r, 9, &man)?;
            assert_eq!(orc.kind, ORC);
            assert_ne!(orc.values(), man.values());
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        crate::tuning::set(&db, "spawn.pin", 1000).unwrap();
        db.read(|r| {
            assert_eq!(drawn(r, 9, &man)?, man);
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// Slice 2: the pin 4000 gives an undead, a man or a woman by the
    /// share; its speed held to 800..950, its other figures a man's roll.
    /// Its row: dark ooze, no faint, no death by blood, no clotting, no
    /// pain, no breath, only its brain vital, not ended cut in two.
    #[test]
    fn the_pin_draws_an_undead_slow_and_deathless_but_for_its_brain() {
        assert!((0..500u64).all(|s| kind_of(s, PIN_UNDEAD, &[(HUMAN, 1), (ORC, 1)]) == UNDEAD));
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 4000).unwrap();
        let mut forms = [0; 2];
        db.read(|r| {
            for seed in 0..200u64 {
                let man = crate::build::roll(seed);
                let u = drawn(r, seed, &man)?;
                assert_eq!(u.kind, UNDEAD);
                assert!((800..=950).contains(&u.speed), "{u:?}");
                assert_eq!((u.frame, u.muscle, u.fat, u.endurance), (man.frame, man.muscle, man.fat, man.endurance));
                forms[usize::from(u.form)] += 1;
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        assert!(forms[0] > 50 && forms[1] > 50, "{forms:?}");
        let u = row(UNDEAD);
        assert!(!u.faints && !u.dries && !u.clots && !u.feels && !u.breathes && !u.halved_ends);
        assert_eq!(u.vitals, &[Tissue::Brain]);
        assert_eq!(u.fill, HUMAN);
        assert!(crate::tuning::KNOBS.iter().any(|k| Some(k.key) == u.ooze));
        let h = row(HUMAN);
        assert!(h.faints && h.dries && h.clots && h.feels && h.breathes && h.halved_ends && h.ooze.is_none());
        assert_eq!(vitals_of(HUMAN, 100, 40), [(Tissue::Brain, -95_000), (Tissue::Heart, -20_000)]);
        assert_eq!(vitals_of(UNDEAD, 100, 40), [(Tissue::Brain, -95_000), (Tissue::Heart, 0)]);
        assert!(settable(UNDEAD) && settable(ORC) && settable(SKELETON) && settable(AUTOMATON) && !settable(9));
    }

    /// Slice 3: the pin 5000 gives a skeleton, always male, its frame,
    /// endurance and speed a man's roll, its muscle 1000 and fat 0; its
    /// row: no fluid, its signal through bone, its core (the Brain slot)
    /// its only vital, not ended cut in two or beheaded, its own fill.
    /// Set on a standing man (the ` menu's pin), it is made anew as a
    /// skeleton: no blood row, no belt, no suit, its vitals its core's;
    /// set back, a man again with his blood.
    #[test]
    fn the_pin_draws_a_skeleton_of_bone_and_a_core() {
        assert!((0..500u64).all(|s| kind_of(s, PIN_SKELETON, &[(HUMAN, 1), (ORC, 1)]) == SKELETON));
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 5000).unwrap();
        crate::tuning::set(&db, "spawn.female_pm", 1_000_000).unwrap();
        db.read(|r| {
            for seed in 0..100u64 {
                let man = crate::build::roll(seed);
                let s = drawn(r, seed, &man)?;
                assert_eq!((s.kind, s.form), (SKELETON, crate::sculpt::MALE));
                assert_eq!((s.frame, s.endurance, s.speed), (man.frame, man.endurance, man.speed));
                assert_eq!((s.muscle, s.fat), (1000, 0));
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        let k = row(SKELETON);
        assert!(!k.fluid && !k.faints && !k.dries && !k.clots && !k.feels && !k.breathes && !k.halved_ends && !k.head_ends);
        assert_eq!((k.signal, k.fill, k.vitals), (Tissue::Bone, SKELETON, &[Tissue::Brain][..]));
        assert!(crate::tuning::KNOBS.iter().any(|x| Some(x.key) == k.holds_by));
        assert!(!suited(SKELETON) && suited(UNDEAD) && suited(ORC));
        for r in &ROWS[..3] {
            assert!(r.fluid && r.head_ends && r.signal == Tissue::Nerve && r.holds_by.is_none() && r.muscle.is_none(), "{}", r.name);
        }
        assert_eq!(vitals_of(SKELETON, 40, 0), [(Tissue::Brain, -38_000), (Tissue::Heart, 0)]);

        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        let clone = crate::bodies::CLONE;
        let man_voxels = db.read(|r| Ok::<_, fold3::Error>(r.voxels.iter().filter(|v| v.as_ref().unwrap().0.body == clone).count())).unwrap();
        set_kind(&db, clone, SKELETON).unwrap();
        db.read(|r| {
            assert_eq!(of(r, clone)?, SKELETON);
            assert_eq!(r.blood.get(&clone)?, None);
            assert_eq!(r.suits.get(&clone)?, None);
            assert!(crate::bandage::belt_of(r, clone)?.is_empty());
            assert_eq!(r.vitals.get(&(clone, Tissue::Heart))?, Some(0));
            let b = crate::build::of(r, clone)?;
            assert_eq!((b.kind, b.muscle, b.fat), (SKELETON, 1000, 0));
            let n = r.voxels.iter().filter(|v| v.as_ref().unwrap().0.body == clone).count();
            assert_eq!(n, crate::voxels::fills_for(&b).iter().map(Vec::len).sum::<usize>());
            assert!(n * 5 < man_voxels, "{n} of {man_voxels}");
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        // (`R` keeps its kind, so it is made of its own voxels)
        crate::bodies::reset(&db).unwrap();
        db.read(|r| {
            assert_eq!(of(r, clone)?, SKELETON);
            assert_eq!(r.blood.get(&clone)?, None);
            let b = crate::build::of(r, clone)?;
            assert_eq!(b, crate::growth::formed(r, clone)?);
            let n = r.voxels.iter().filter(|v| v.as_ref().unwrap().0.body == clone).count();
            assert_eq!(n, crate::voxels::fills_for(&b).iter().map(Vec::len).sum::<usize>());
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        set_kind(&db, clone, HUMAN).unwrap();
        db.read(|r| {
            assert_eq!(of(r, clone)?, HUMAN);
            assert!(r.blood.get(&clone)?.is_some());
            assert!(r.vitals.get(&(clone, Tissue::Heart))? < Some(0));
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// Slice 4: the pin 6000 gives an automaton, always male, its frame
    /// 1100, muscle 2000, fat 0 and speed 900 whatever was rolled; its row:
    /// oil (a pool of `auto.oil_ml` whatever its weight, no refill), no
    /// faint but it seizes dry, no clotting, pain or breath, its core its
    /// only vital, not ended cut in two, its own fill, the works plate
    /// bolted on, jams. Set on a standing man it is made anew: 4 litres of
    /// oil, the works plate worn whole, its strip and the stand refused.
    #[test]
    fn the_pin_draws_an_automaton_of_iron_and_oil() {
        assert!((0..500u64).all(|s| kind_of(s, PIN_AUTOMATON, &[(HUMAN, 1), (ORC, 1)]) == AUTOMATON));
        let db = crate::schema::memory();
        crate::tuning::set(&db, "spawn.pin", 6000).unwrap();
        crate::tuning::set(&db, "spawn.female_pm", 1_000_000).unwrap();
        db.read(|r| {
            for seed in 0..60u64 {
                let a = drawn(r, seed, &crate::build::roll(seed))?;
                assert_eq!((a.kind, a.form), (AUTOMATON, crate::sculpt::MALE));
                assert_eq!((a.frame, a.muscle, a.fat, a.speed), (1100, 2000, 0, 900));
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        let k = row(AUTOMATON);
        assert!(k.fluid && k.dries && !k.faints && !k.clots && !k.feels && !k.breathes && !k.halved_ends && k.head_ends);
        assert!(k.oily && !k.refills && !k.chars && k.bolted && k.jams);
        assert_eq!((k.signal, k.fill, k.vitals, k.suit), (Tissue::Nerve, AUTOMATON, &[Tissue::Brain][..], Some(crate::armour::WORKS)));
        for key in [k.pool, k.slows] {
            assert!(crate::tuning::KNOBS.iter().any(|x| Some(x.key) == key), "{key:?}");
        }
        for r in &ROWS[..4] {
            assert!(r.refills && r.chars && !r.oily && !r.bolted && !r.jams && r.suit.is_none() && r.pool.is_none(), "{}", r.name);
        }
        assert_eq!(slowed_at(1000, 500), 1000);
        assert_eq!(slowed_at(500, 500), 1000);
        assert_eq!(slowed_at(250, 500), 500);
        assert_eq!(slowed_at(0, 500), 0);
        assert_eq!(slowed_at(100, 0), 1000);

        let db = crate::schema::memory();
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let clone = crate::bodies::CLONE;
        set_kind(&db, clone, AUTOMATON).unwrap();
        let worn = db
            .read(|r| {
                assert_eq!(of(r, clone)?, AUTOMATON);
                let b = r.blood.get(&clone)?.unwrap();
                assert_eq!((b.full_ul, b.left_ul), (4_000_000, 4_000_000));
                assert_eq!(r.vitals.get(&(clone, Tissue::Heart))?, Some(0));
                assert!(r.vitals.get(&(clone, Tissue::Brain))? < Some(0));
                assert!(crate::bandage::belt_of(r, clone)?.is_empty());
                assert_eq!(r.suits.get(&clone)?.map(|s| s.pieces), Some(crate::armour::whole(crate::armour::WORKS)));
                let mut worn = 0;
                for row in r.items.iter() {
                    let (_, i) = row?;
                    if matches!(i.at, crate::schema::Place::Armour { body, .. } if body == clone) {
                        assert_eq!(i.weapon, "works-plate");
                        worn += 1;
                    }
                    if let crate::schema::Place::Stand { suit, .. } = i.at {
                        assert_ne!(suit, crate::armour::WORKS, "none left hanging");
                    }
                }
                let w = crate::build::body_weight_g(r, clone)?;
                eprintln!("automaton: {w} g bare, {worn} plates");
                Ok::<_, fold3::Error>(worn)
            })
            .unwrap();
        assert!(worn >= 14, "{worn}");
        let e = crate::strap::start(&db, clone, crate::strap::STRIP, u32::from(crate::armour::CUIRASS), 0).unwrap_err();
        assert!(e.contains("bolted"), "{e}");
        let e = crate::armour::don(&db, clone, crate::armour::LIGHT_PLATE, crate::armour::HELMET).unwrap_err();
        assert!(e.contains("bolted"), "{e}");
        // (dry, it seizes: a `Bled` death)
        crate::blood::set_left(&db, clone, 0, 1000).unwrap();
        db.read(|r| {
            assert_eq!(r.deaths.get(&clone)?.map(|d| d.cause), Some(crate::schema::Cause::Bled));
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// Slice 5: the mix at its default weights (50, 26, 8, 8, 8): about
    /// half human, a quarter orcs, one in twelve each of the undead, the
    /// skeleton and the automaton; the undead a woman half the time, the
    /// others always male; every kind drawn; a weight of 0 never.
    #[test]
    fn the_mix_draws_every_kind_by_its_weight() {
        let db = crate::schema::memory();
        let mut n = [0usize; 5];
        let mut undead_women = 0;
        db.read(|r| {
            for seed in 0..10_000u64 {
                let (kind, form) = draw(r, seed.wrapping_mul(0x9E37_79B9) ^ 0x51)?;
                n[usize::from(kind)] += 1;
                if kind == UNDEAD && form == crate::sculpt::FEMALE {
                    undead_women += 1;
                }
                if !row(kind).forms {
                    assert_eq!(form, crate::sculpt::MALE, "{kind}");
                }
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
        eprintln!("the mix of 10000: {n:?}, undead women {undead_women}");
        assert!((4700..5300).contains(&n[0]), "{n:?}");
        assert!((2400..2800).contains(&n[1]), "{n:?}");
        for k in 2..5 {
            assert!((650..950).contains(&n[k]), "{n:?}");
        }
        assert!(undead_women * 10 > n[2] * 4 && undead_women * 10 < n[2] * 6, "{undead_women} of {}", n[2]);
        crate::tuning::set(&db, "spawn.skeleton", 0).unwrap();
        db.read(|r| {
            for seed in 0..2000u64 {
                assert_ne!(draw(r, seed)?.0, SKELETON);
            }
            Ok::<_, fold3::Error>(())
        })
        .unwrap();
    }

    /// The rows: the human's is today's (no matter or weight of its own,
    /// the pain knobs' grit); every row's fill is a kind with a row; the
    /// orc's hide and muscle are tougher than a man's, its muscle denser.
    #[test]
    fn the_kind_rows_hold_together() {
        let h = row(HUMAN);
        assert!(h.materials.is_empty() && h.densities.is_empty() && h.builds.is_empty());
        assert_eq!(h.grit, ("pain.grit_min_pm", "pain.grit_top_pm"));
        assert_eq!(row(9).kind, HUMAN, "no row: as a human");
        for r in &ROWS {
            assert_eq!(row(r.fill).kind, r.fill);
            for n in r.builds {
                assert!(crate::build::named(n).is_some(), "{n}");
            }
            for key in [r.grit.0, r.grit.1] {
                assert!(crate::tuning::KNOBS.iter().any(|k| k.key == key), "{key}");
            }
        }
        for (kind, key) in WEIGHTS {
            assert!(crate::tuning::KNOBS.iter().any(|k| k.key == key), "{key}");
            assert_eq!(row(kind).kind, kind);
        }
        let o = row(ORC);
        assert!(!o.forms);
        let m = |t| o.materials.iter().find(|(x, _)| *x == t).map(|(_, m)| m.clone()).unwrap();
        assert!(m(Tissue::Skin).shear_y > 20 && m(Tissue::Skin).impact_y > 15);
        assert!(m(Tissue::Muscle).shear_y > 35);
        assert_eq!(m(Tissue::Muscle), m(Tissue::Artery));
        assert!(crate::tuning::KNOBS.iter().any(|k| k.key == "orc.spread_pm"));
    }
}
