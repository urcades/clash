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
//! Slices 2 to 5 add their rows here (the undead, the skeleton, the
//! automaton) and the fields their rules read: the fluid and its pool, the
//! vital slots (`vitals`), what the signal floods through, the flags the
//! page's mind reads (fears, bandages). Their numbers are reserved below.
//!
//! Every lookup takes a body id ([`of`]), never "the clone" (a seam for
//! mobs).

use crate::build::Build;
use crate::schema::{ArenaRead, BodyId, Material, Tissue};

/// The kinds (design 3.2). Built: the human (slice 1a) and the orc (1b).
pub const HUMAN: u8 = 0;
pub const ORC: u8 = 1;
/// Reserved for slices 2 to 4: no row yet ([`row`] reads them as human).
pub const UNDEAD: u8 = 2;
pub const SKELETON: u8 = 3;
pub const AUTOMATON: u8 = 4;

/// What `spawn.pin` asks for: 0 the mix; 1 a man; 2 a woman; 3 an orc
/// (slice 5 adds 4 an undead, 5 a skeleton, 6 an automaton).
pub const PIN_MIX: i64 = 0;
pub const PIN_MAN: i64 = 1;
pub const PIN_WOMAN: i64 = 2;
pub const PIN_ORC: i64 = 3;

/// One kind's row (design 3.3).
#[derive(Debug)]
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

/// The kinds' rows, by kind number.
pub const ROWS: [KindRow; 2] = [
    KindRow {
        kind: HUMAN,
        name: "man",
        fill: HUMAN,
        forms: true,
        builds: &[],
        grit: ("pain.grit_min_pm", "pain.grit_top_pm"),
        materials: &[],
        densities: &[],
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
    },
];

/// Kind `kind`'s row: the human's for a kind with none (yet).
pub fn row(kind: u8) -> &'static KindRow {
    ROWS.iter().find(|r| r.kind == kind).unwrap_or(&ROWS[0])
}

/// Body `body`'s kind as `r` holds it (its `profiles` row; none: human).
pub fn of(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<u8> {
    Ok(r.profiles.get(&body)?.map_or(HUMAN, |p| p.kind))
}

/// The draw's weights by kind (design 9.2), each a knob: slice 5 adds the
/// undead's, the skeleton's and the automaton's.
pub const WEIGHTS: [(u8, &str); 2] = [(HUMAN, "spawn.human"), (ORC, "spawn.orc")];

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
    let figures = match row.builds {
        [] => *build,
        names => {
            let spread = crate::tuning::value_in(r, &format!("{}.spread_pm", row.name))? / 1000;
            figures_of(seed, names, spread).unwrap_or(*build)
        }
    };
    Ok(Build { kind, form, ..figures })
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

    /// The rows: the human's is today's (no matter or weight of its own,
    /// the pain knobs' grit); every row's fill is a kind with a row; the
    /// orc's hide and muscle are tougher than a man's, its muscle denser.
    #[test]
    fn the_kind_rows_hold_together() {
        let h = row(HUMAN);
        assert!(h.materials.is_empty() && h.densities.is_empty() && h.builds.is_empty());
        assert_eq!(h.grit, ("pain.grit_min_pm", "pain.grit_top_pm"));
        assert_eq!(row(UNDEAD).kind, HUMAN, "no row yet: as a human");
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
