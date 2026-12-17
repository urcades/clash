//! The force model, slice 2: a clicked attack on the same footing as the
//! live weapon. The owner's ruling: "Keep the broadsword as the fixed
//! reference, and let physics decide everything that differs between
//! weapons."
//!
//! - The references' rows are the stored rows, untouched: the broadsword's
//!   for every blade (one- and two-handed rows each against its own
//!   grip's), the mace's for every hafted head (follow-up ruling: a compact
//!   head on a haft delivers more than a long blade of its mass, and the
//!   owner's mace rulings were made on the mace's rows), the two-handed
//!   spear's for the spear in one hand.
//! - Every other weapon's clicked `light` or `heavy` (and its other grip's)
//!   is the reference's row of that kind and grip scaled by what the
//!   strength-limited arm gives that weapon's matter over the same keyed
//!   swing (the same arc or travel: "how committed" a kind is stays what
//!   the reference rows say; what differs is the weapon's matter):
//!   - force: `base(w) = base(ref) × P(w) ÷ P(ref)`;
//!   - timing: wind-up, active and recover each `× T(w) ÷ T(ref)`.
//! - A cut ([`Family::Swung`], [`Family::Hafted`]): the arm's push τ turns the weapon about the
//!   hand through the arc θ from rest, `½ I ω² = τ θ`, so `ω ∝ 1/√I` and the
//!   time `∝ √I`; the momentum at the head (`r` from the hand) is
//!   `min(M, I/r²) × ω r` (the live weapon's rule, [`crate::live`]).
//!   `P ∝ min(M r², I) / (r √I)`, `T ∝ √I`. τ and θ are the same for the
//!   weapon and its reference (the same grip's row, the same keys) and
//!   cancel; gravity is left out (the keyed slashes are level).
//! - A thrust ([`Family::Thrust`]): the arm drives the weapon and
//!   [`THRUST_BODY_SHARE_G`] of the body, `m = M + share`, along it with a
//!   force in proportion to the push (two hands twice one) over the stroke
//!   d: `P = √(2 F d m)`, `T = √(2 d m / F)`. d and the lever cancel; the
//!   grip does not (a one-handed thrust is pushed by one arm).
//! - Not derived, stored rows as authored: the fists and the gloves (a
//!   soft zone: a body, not a swung mass), the shields (a plate), the
//!   dagger (follow-up ruling: it keeps its own rows), anything
//!   with no parts, any attack other than `light`/`heavy` and their grip
//!   rows, and any row whose reference is missing.
//!
//! All integer: masses in grams, distances in mm, `I` in g·mm²; square
//! roots by `isqrt` on scaled figures; every quotient rounded half up.
//! The stored rows never change (no save-format bump); this is read time.

use crate::arms;
use crate::schema::{ArenaRead, Attack, Contact, Weapon};

/// The blades' reference (its rows are the stored rows).
pub const SWUNG_REFERENCE: &str = "broadsword";
/// The hafted heads' reference (its rows are the stored rows).
pub const HAFTED_REFERENCE: &str = "mace";
/// Weapons of a derived family that keep their stored rows by the owner's
/// ruling. The morning star (follow-up fallback): derived from the mace it
/// would be light 145, heavy 811 (wind-up 644), and a heavy click at roll
/// 1150 would no longer free the forearm as `a_mace_click_frees_nothing_
/// anywhere_on_the_arm` pins.
pub const KEEPS_ITS_ROWS: [&str; 1] = ["morning-star"];
/// The thrusting weapons' reference, in its own two hands.
pub const THRUST_REFERENCE: &str = "spear";
/// The grip the thrust reference's rows are read in.
pub const THRUST_REFERENCE_GRIP: u8 = 2;
/// What of the body a clicked arm thrust drives with the weapon, grams.
/// Calibrated so that the thrust model, in the units the broadsword sets
/// ([`units_per_kns`]), gives the two-handed spear's stored heavy row
/// exactly: 90 units and 680 ms from click to impact (its wind-up and
/// active stage: the full reach ends it) over its keyed stroke,
/// [`SPEAR_HEAVY_STROKE_MM`]. From `P × T = 2 d m`: `m = 90 / U × 0.68 /
/// (2 × 0.482)` = 1674 g, less the spear's 1528 g. (The lever this
/// implies, about 23 m, says the authored spear is far gentler than an arm
/// could push; it cancels in every ratio, so it is not in code.)
pub const THRUST_BODY_SHARE_G: i64 = 146;
/// The two-handed spear's keyed heavy stroke: the hand's travel along the
/// weapon from the cocked point to the full reach, mm (measured by
/// game/client/tools/swing-physics.mjs: 0.4815 m). Used only to calibrate
/// [`THRUST_BODY_SHARE_G`].
pub const SPEAR_HEAVY_STROKE_MM: i64 = 482;
/// The broadsword's keyed heavy slash's swing arc, from its cocked point
/// to the impact, milliradians (swing-physics.mjs: 2.2485 rad, 129°).
/// With the arm's push it sets the unit conversion ([`units_per_kns`]).
pub const REFERENCE_HEAVY_ARC_MRAD: i64 = 2248;
/// A weapon shorter than this with one pointed zone is a dagger (as the
/// browser's `Attack.style` has it): not derived.
pub use crate::schema::SHORT_MM;

/// How a weapon's clicked blow is driven.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    /// A blade turned about the hand: the broadsword's.
    Swung,
    /// A head on a haft turned about the hand (more than one zone, a blunt
    /// haft first: the mace, the morning star, the sledgehammer, the axe):
    /// the mace's.
    Hafted,
    /// Driven along its length (the spear): the two-handed spear's.
    Thrust,
}

/// `weapon`'s family, or `None` when its clicked attacks are not derived
/// (a plate, a soft zone, no parts, a dagger).
pub fn family(weapon: &Weapon) -> Option<Family> {
    if weapon.plate.is_some() || weapon.zones.iter().any(|z| z.soft) || weapon.parts.is_empty() {
        return None;
    }
    if weapon.is_short_point() {
        return None;
    }
    if weapon.is_spear_point() {
        return Some(Family::Thrust);
    }
    if weapon.zones.len() > 1 && weapon.zones[0].contact == Contact::Blunt {
        return Some(Family::Hafted);
    }
    Some(Family::Swung)
}

/// A weapon's matter about its hand ([`crate::live::hand_mm`]), integer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Matter {
    /// grams.
    pub mass_g: i64,
    /// Resistance to turning about the hand, g·mm².
    pub turn: i64,
    /// The head (the struck point, [`crate::live::head_mm`]) from the
    /// hand, mm.
    pub head_mm: i64,
}

/// `weapon`'s matter, each part a uniform rod weighed at `density`
/// (kg/m³; none weighs nothing), or `None` with no mass.
pub fn matter(weapon: &Weapon, density: &impl Fn(&str) -> Option<i32>) -> Option<Matter> {
    let h = i64::from(crate::live::hand_mm(weapon));
    let (mut mass, mut turn3) = (0i64, 0i64);
    for p in &weapon.parts {
        let Some(d) = density(&p.material) else {
            continue;
        };
        let g = arms::part_g(p, d);
        if g <= 0 {
            continue;
        }
        let (r1, r2) = (i64::from(p.from_mm) - h, i64::from(p.to_mm) - h);
        mass += g;
        turn3 += g * (r1 * r1 + r1 * r2 + r2 * r2);
    }
    let turn = turn3 / 3;
    let head_mm = i64::from(crate::live::head_mm(weapon)) - h;
    (mass > 0 && turn > 0 && head_mm > 0).then_some(Matter { mass_g: mass, turn, head_mm })
}

/// `n / d` rounded half up (`d > 0`, `n ≥ 0`).
fn div_round(n: u128, d: u128) -> u128 {
    (n + d / 2) / d
}

/// `t × num / den`, rounded, for a stored figure (negative held to 0).
fn scaled(t: i32, num: u128, den: u128) -> i32 {
    let t = u128::from(t.max(0).unsigned_abs());
    i32::try_from(div_round(t * num, den.max(1))).unwrap_or(i32::MAX)
}

/// A cut's `√I` on a scale fine enough to divide by (`√(I × 10⁶)`).
fn root_turn(m: &Matter) -> u128 {
    (m.turn.max(0).unsigned_abs() as u128 * 1_000_000).isqrt().max(1)
}

/// What the head presents times `r²`: `min(M r², I)`, g·mm².
fn shown_x(m: &Matter) -> u128 {
    let r2 = (m.head_mm * m.head_mm).unsigned_abs() as u128;
    (m.mass_g.unsigned_abs() as u128 * r2).min(m.turn.unsigned_abs() as u128)
}

/// The arm's push, relative: one hand 1, two hands [`crate::live::TWO_HANDS`].
fn push(grip: u8) -> u128 {
    if grip >= 2 { crate::live::TWO_HANDS as u128 } else { 1 }
}

/// A thrust's moving mass, g: the weapon and the body's share.
fn thrust_mass(m: &Matter) -> u128 {
    (m.mass_g + THRUST_BODY_SHARE_G).unsigned_abs() as u128
}

/// `stored` (the weapon's own row, only for its existence) re-made from
/// the reference row `reference` (of the same kind; its grip's row) by the
/// matter `w` held in `grip` hands against the reference's `rm` in
/// `ref_grip` hands (see the module).
pub fn derive(family: Family, w: &Matter, grip: u8, reference: &Attack, rm: &Matter, ref_grip: u8) -> Attack {
    let (force_num, force_den, time_num, time_den) = match family {
        Family::Swung | Family::Hafted => {
            // P ∝ min(M r², I) / (r √I); T ∝ √I
            let (sw, sr) = (root_turn(w), root_turn(rm));
            (
                shown_x(w) * rm.head_mm.unsigned_abs() as u128 * sr,
                shown_x(rm) * w.head_mm.unsigned_abs() as u128 * sw,
                sw,
                sr,
            )
        }
        Family::Thrust => {
            // P ∝ √(τ m); T ∝ √(m / τ)
            const S: u128 = 1_000_000_000_000;
            let (mw, mr) = (thrust_mass(w), thrust_mass(rm));
            let (pw, pr) = (push(grip), push(ref_grip));
            (
                (pw * mw * S).isqrt(),
                (pr * mr * S).isqrt().max(1),
                (mw * pr * S).isqrt(),
                (mr * pw * S).isqrt().max(1),
            )
        }
    };
    Attack {
        base_momentum: scaled(reference.base_momentum, force_num, force_den),
        windup_ms: scaled(reference.windup_ms, time_num, time_den),
        active_ms: scaled(reference.active_ms, time_num, time_den),
        recover_ms: scaled(reference.recover_ms, time_num, time_den),
    }
}

/// The grip an attack row is for: its `-1h`/`-2h` suffix, else `default`.
fn grip_of(attack: &str, default: u8) -> u8 {
    if attack.ends_with("-2h") {
        2
    } else if attack.ends_with("-1h") {
        1
    } else {
        default
    }
}

/// How an attack row is read: as stored, or derived from a reference.
enum Derivation {
    Stored(Attack),
    Derived {
        family: Family,
        w: Matter,
        grip: u8,
        reference: Attack,
        rm: Matter,
        ref_grip: u8,
    },
}

/// The attack `weapon` makes with `attack` (a row name such as `"heavy"`
/// or `"light-2h"`), as every reader of its force or timing must see it:
/// the stored row for the references and the rows not derived, else the
/// derived one (see the module). `None` when there is no such stored row.
pub fn effective(r: &ArenaRead<'_>, weapon: &str, attack: &str) -> fold3::Result<Option<Attack>> {
    Ok(derivation(r, weapon, attack)?.map(|d| match d {
        Derivation::Stored(a) => a,
        Derivation::Derived {
            family,
            w,
            grip,
            reference,
            rm,
            ref_grip,
        } => derive(family, &w, grip, &reference, &rm, ref_grip),
    }))
}

/// The force model, slice 4: what a swing of `weapon`'s `attack` costs in
/// wind against the reference's row of that kind, per mille: the arm's
/// push held for the swing's derived duration, `push(w) × T(w) ÷
/// (push(ref) × T(ref))` (the same time ratio [`derive`] uses). 1000 for
/// the references, the rows not derived, and a missing row: those swings
/// cost what they cost before. A cut's push is the same grip's on both
/// sides, so its figure is `√I ÷ √I_ref`; a thrust's grip counts (one arm
/// pushes half as hard, for longer). The browser's `wind_pm` on each
/// attack row ([`crate::arms::arms_json`]) is this; `Wind.swingCost`
/// multiplies the kind's `wind.*` cost by it (and a thrust's share,
/// [`THRUST_WIND_PM`]).
pub fn wind_pm(r: &ArenaRead<'_>, weapon: &str, attack: &str) -> fold3::Result<i64> {
    Ok(match derivation(r, weapon, attack)? {
        Some(Derivation::Derived {
            family, w, grip, rm, ref_grip, ..
        }) => wind_ratio(family, &w, grip, &rm, ref_grip),
        _ => 1000,
    })
}

/// [`wind_pm`]'s figure for the matter `w` in `grip` hands against the
/// reference's `rm` in `ref_grip` hands, per mille, rounded half up.
pub fn wind_ratio(family: Family, w: &Matter, grip: u8, rm: &Matter, ref_grip: u8) -> i64 {
    let (num, den) = match family {
        Family::Swung | Family::Hafted => (root_turn(w), root_turn(rm)),
        Family::Thrust => {
            // push × T, T ∝ √(m / push)
            const S: u128 = 1_000_000_000_000;
            let (mw, mr) = (thrust_mass(w), thrust_mass(rm));
            let (pw, pr) = (push(grip), push(ref_grip));
            (pw * (mw * pr * S).isqrt(), pr * (mr * pw * S).isqrt().max(1))
        }
    };
    i64::try_from(div_round(1000 * num, den.max(1))).unwrap_or(i64::MAX)
}

/// A thrust (a stab or a lunge of any weapon; every attack of the spear
/// and the dagger) is driven by the legs, not swung by the arm: it costs
/// this share of the wind a cut of the same weapon and kind costs, per
/// mille (slice 4; the same for every weapon). The browser's
/// `Wind.THRUST_WIND` holds the same figure.
pub const THRUST_WIND_PM: i64 = 400;
/// A thrust keeps most of its force tired: it loses this share of what
/// tiredness takes from a cut, per mille (slice 4; the same for every
/// weapon): `1000 − (1000 − strength) × share`, [`thrust_strength_pm`].
pub const THRUST_TIRED_PM: i64 = 300;

/// The strength a tired thrust keeps from a cut's `strength_pm` (the
/// attacker's, [`crate::strike::strength_pm`]): it loses only
/// [`THRUST_TIRED_PM`] of what the cut loses, rounded toward the stronger.
/// Exactly 1000 at 1000.
pub fn thrust_strength_pm(strength_pm: i64) -> i64 {
    let lost = (1000 - strength_pm.clamp(0, 1000)) * THRUST_TIRED_PM / 1000;
    1000 - lost
}

/// Whether a strike of `weapon` (the grip's shape row) with `variant` is a
/// thrust ([`THRUST_WIND_PM`], [`THRUST_TIRED_PM`]): a `stab` or `lunge` of
/// any weapon, or any attack of a pointed piercing weapon (the spear) or
/// of the dagger's shape (as the browser's `Attack.style` has them:
/// "spear", "spear1", "dagger"). The fists, the gloves and the shields
/// never thrust.
pub fn is_thrust(weapon: &Weapon, variant: &str) -> bool {
    if weapon.plate.is_some() || weapon.zones.iter().any(|z| z.soft) {
        return false;
    }
    if variant == "stab" || variant == "lunge" {
        return true;
    }
    weapon.is_spear_point() || weapon.is_short_point()
}

/// How `weapon`'s `attack` row is read (see [`effective`]).
fn derivation(r: &ArenaRead<'_>, weapon: &str, attack: &str) -> fold3::Result<Option<Derivation>> {
    let Some(stored) = r.attacks.get(&(weapon.to_string(), attack.to_string()))? else {
        // (stats and builds, 1c: a great weapon's one-handed row, which no
        // weapon stores, derived for the bodies strong enough to hold it
        // so: `crate::build::unlocks`)
        return one_handed(r, weapon, attack);
    };
    let kept = Ok(Some(Derivation::Stored(stored)));
    let kind = arms::base_kind(attack);
    if kind != "light" && kind != "heavy" {
        return kept;
    }
    let Some(row) = r.weapons.get(&weapon.to_string())? else {
        return kept;
    };
    let Some(fam) = family(&row) else {
        return kept;
    };
    if KEEPS_ITS_ROWS.contains(&weapon) {
        return kept;
    }
    let default = if row.hands >= 2 { 2 } else { 1 };
    let grip = grip_of(attack, default);
    let (reference, ref_grip) = match fam {
        Family::Swung => (SWUNG_REFERENCE, grip),
        Family::Hafted => (HAFTED_REFERENCE, grip),
        Family::Thrust => (THRUST_REFERENCE, THRUST_REFERENCE_GRIP),
    };
    if weapon == reference && grip == ref_grip {
        return kept;
    }
    let Some(ref_row) = r.weapons.get(&reference.to_string())? else {
        return kept;
    };
    let ref_default = if ref_row.hands >= 2 { 2 } else { 1 };
    let ref_attack = arms::grip_attack(kind, ref_grip, ref_default);
    let Some(ref_stored) = r.attacks.get(&(reference.to_string(), ref_attack))? else {
        return kept;
    };
    let shape = |name: &str, w: Weapon, g: u8, d: u8| -> fold3::Result<Weapon> {
        Ok(r.weapons.get(&arms::grip_shape(name, g, d))?.unwrap_or(w))
    };
    let shape_w = shape(weapon, row, grip, default)?;
    let shape_r = shape(reference, ref_row, ref_grip, ref_default)?;
    let mut densities = std::collections::BTreeMap::new();
    for p in shape_w.parts.iter().chain(shape_r.parts.iter()) {
        if !densities.contains_key(&p.material)
            && let Some(m) = r.item_materials.get(&p.material)?
        {
            densities.insert(p.material.clone(), m.density);
        }
    }
    let density = |name: &str| densities.get(name).copied();
    let (Some(w), Some(rm)) = (matter(&shape_w, &density), matter(&shape_r, &density)) else {
        return kept;
    };
    Ok(Some(Derivation::Derived {
        family: fam,
        w,
        grip,
        reference: ref_stored,
        rm,
        ref_grip,
    }))
}

/// Stats and builds, 1c: whether `weapon` is a great weapon a strong
/// enough arm may hold in one hand: two-handed by default, cut with
/// ([`Family::Swung`] or [`Family::Hafted`]; not the thrust family, whose
/// spear has its own one-handed rows), not kept to its stored rows, with
/// no stored `light-1h` row (its grips are then today's), and matter.
pub fn one_handable(r: &ArenaRead<'_>, weapon: &str) -> fold3::Result<Option<(Weapon, Matter)>> {
    let Some(row) = r.weapons.get(&weapon.to_string())? else {
        return Ok(None);
    };
    if row.hands < 2 || KEEPS_ITS_ROWS.contains(&weapon) {
        return Ok(None);
    }
    // (the bow, ranged slice 1: a bow is drawn with two hands, whatever
    // the body)
    if r.bows.get(&weapon.to_string())?.is_some() {
        return Ok(None);
    }
    // (firearms, slice 3: a rifle is shouldered with two hands, whatever
    // the body)
    if crate::gun::is_gun(weapon) {
        return Ok(None);
    }
    if !matches!(family(&row), Some(Family::Swung | Family::Hafted)) {
        return Ok(None);
    }
    if r.attacks.get(&(weapon.to_string(), "light-1h".to_string()))?.is_some() {
        return Ok(None);
    }
    Ok(matter_in(r, &row)?.map(|m| (row, m)))
}

/// `weapon`'s matter at the densities committed in `r`.
pub fn matter_in(r: &ArenaRead<'_>, weapon: &Weapon) -> fold3::Result<Option<Matter>> {
    let mut densities = std::collections::BTreeMap::new();
    for p in &weapon.parts {
        if !densities.contains_key(&p.material)
            && let Some(m) = r.item_materials.get(&p.material)?
        {
            densities.insert(p.material.clone(), m.density);
        }
    }
    Ok(matter(weapon, &|n: &str| densities.get(n).copied()))
}

/// A great weapon's `light-1h` / `heavy-1h` row ([`one_handable`]): the
/// one-handed reference's row of that kind (the broadsword's or the
/// mace's, in one hand) scaled by the weapon's matter, as every derived
/// row is. `None` for any other name or weapon.
fn one_handed(r: &ArenaRead<'_>, weapon: &str, attack: &str) -> fold3::Result<Option<Derivation>> {
    if !attack.ends_with("-1h") {
        return Ok(None);
    }
    let kind = arms::base_kind(attack);
    if kind != "light" && kind != "heavy" {
        return Ok(None);
    }
    let Some((row, w)) = one_handable(r, weapon)? else {
        return Ok(None);
    };
    let reference = match family(&row) {
        Some(Family::Hafted) => HAFTED_REFERENCE,
        _ => SWUNG_REFERENCE,
    };
    let Some(ref_row) = r.weapons.get(&reference.to_string())? else {
        return Ok(None);
    };
    let ref_default = if ref_row.hands >= 2 { 2 } else { 1 };
    let ref_attack = arms::grip_attack(kind, 1, ref_default);
    let Some(ref_stored) = r.attacks.get(&(reference.to_string(), ref_attack))? else {
        return Ok(None);
    };
    let shape_r = r.weapons.get(&arms::grip_shape(reference, 1, ref_default))?.unwrap_or(ref_row);
    let Some(rm) = matter_in(r, &shape_r)? else {
        return Ok(None);
    };
    Ok(Some(Derivation::Derived {
        family: family(&row).unwrap_or(Family::Swung),
        w,
        grip: 1,
        reference: ref_stored,
        rm,
        ref_grip: 1,
    }))
}

/// The one unit conversion of the game: momentum units (thousandths) per
/// kg·m/s, so that the broadsword's keyed heavy slash, by the swung model
/// at full strength (one hand's push, [`REFERENCE_HEAVY_ARC_MRAD`], from
/// rest), carries its stored 500 at the head. From the seed's broadsword
/// and its heavy row (the stored rows never change): 37 699, i.e. 37.7
/// units per kg·m/s (slice 1 had 42). The live weapon ([`crate::live`])
/// uses it, and the browser's `Live.UNITS_PER_NS` holds the same figure.
pub fn units_per_kns() -> i64 {
    use std::sync::OnceLock;
    static U: OnceLock<i64> = OnceLock::new();
    *U.get_or_init(|| {
        let sword = arms::seed_row(SWUNG_REFERENCE).expect("the broadsword is seeded");
        let heavy = arms::seed_attack(SWUNG_REFERENCE, "heavy").expect("its heavy is seeded");
        let m = matter(&sword, &arms::seed_density).expect("the broadsword has matter");
        units_for(&m, crate::live::ARM_PUSH_NMM, heavy.base_momentum)
    })
}

/// [`units_per_kns`] for the matter `m`, a push of `push_nmm` N·mm and the
/// stored force `base` (units).
pub fn units_for(m: &Matter, push_nmm: i64, base: i32) -> i64 {
    // ω² (rad²/s²) = 2 τ θ / I = 2 τ[N·mm] θ[mrad] × 1000 / I[g·mm²];
    // ω in mrad/s: √(ω² × 10⁶)
    let w2 = 2 * push_nmm as u128 * REFERENCE_HEAVY_ARC_MRAD as u128 * 1000 * 1_000_000;
    let omega_m = (w2 / m.turn.unsigned_abs() as u128).isqrt().max(1);
    // p (kg·m/s) = shown × r² [g·mm²] × ω[mrad/s] / (r[mm] × 10⁹);
    // units per kg·m/s × 1000 = base × 1000 / p
    let num = u128::from(base.max(0).unsigned_abs()) * 1000 * m.head_mm.unsigned_abs() as u128 * 1_000_000_000;
    div_round(num, shown_x(m) * omega_m) as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{self, Arena};
    use fold3::schema::Db;

    fn arena() -> Db<Arena> {
        let db = schema::memory();
        arms::seed(&db).unwrap();
        db
    }

    fn eff(db: &Db<Arena>, w: &str, a: &str) -> Attack {
        db.read(|r| effective(r, w, a)).unwrap().unwrap_or_else(|| panic!("{w}/{a}"))
    }

    fn stored(db: &Db<Arena>, w: &str, a: &str) -> Attack {
        db.read(|r| r.attacks.get(&(w.to_string(), a.to_string()))).unwrap().unwrap()
    }

    fn mat(id: &str) -> Matter {
        matter(&arms::seed_row(id).unwrap(), &arms::seed_density).unwrap()
    }

    /// Click to impact, as swing-physics.mjs counts today's: the wind-up
    /// and the active stage up to the impact (`share` of it, per mille).
    fn click(a: &Attack, share_pm: i32) -> i32 {
        a.windup_ms + a.active_ms * share_pm / 1000
    }

    #[test]
    fn the_references_rows_are_the_stored_rows() {
        let db = arena();
        for a in ["light", "heavy", "light-2h", "heavy-2h"] {
            assert_eq!(eff(&db, "broadsword", a), stored(&db, "broadsword", a), "broadsword/{a}");
        }
        for a in ["light", "heavy", "light-2h", "heavy-2h"] {
            assert_eq!(eff(&db, "mace", a), stored(&db, "mace", a), "mace/{a}");
        }
        for a in ["light", "heavy"] {
            assert_eq!(eff(&db, "spear", a), stored(&db, "spear", a), "spear/{a}");
        }
        assert_eq!(stored(&db, "broadsword", "heavy").base_momentum, 500);
        assert_eq!(stored(&db, "broadsword", "light").base_momentum, 88);
    }

    #[test]
    fn fists_gloves_shields_the_dagger_and_the_morning_star_are_untouched() {
        let db = arena();
        for w in [arms::BARE, "gloves", "round-shield", "kite-shield", "buckler", "dagger", "morning-star"] {
            for a in ["light", "heavy"] {
                assert_eq!(eff(&db, w, a), stored(&db, w, a), "{w}/{a}");
            }
        }
    }

    /// Every other weapon's row is the formula's, written out here in
    /// floating point from the matter, against the integer derivation.
    #[test]
    fn every_other_row_is_the_formula() {
        let db = arena();
        let all: Vec<(String, String)> = db
            .read(|r| r.attacks.iter().map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>())
            .unwrap();
        let mut seen = 0;
        for (w, a) in all {
            let row = arms::seed_row(&w).unwrap();
            let Some(fam) = family(&row) else { continue };
            if KEEPS_ITS_ROWS.contains(&w.as_str()) {
                assert_eq!(eff(&db, &w, &a), stored(&db, &w, &a), "{w}/{a}");
                continue;
            }
            let default = if row.hands >= 2 { 2 } else { 1 };
            let grip = grip_of(&a, default);
            let kind = arms::base_kind(&a);
            let (rname, rgrip) = match fam {
                Family::Swung => ("broadsword", grip),
                Family::Hafted => ("mace", grip),
                Family::Thrust => ("spear", 2),
            };
            if w == rname && grip == rgrip {
                continue;
            }
            let rattack = arms::grip_attack(kind, rgrip, if rname == "spear" { 2 } else { 1 });
            let reference = stored(&db, rname, &rattack);
            let shape = |n: &str, g: u8, d: u8| arms::seed_row(&arms::grip_shape(n, g, d)).unwrap_or_else(|| arms::seed_row(n).unwrap());
            let mw = matter(&shape(&w, grip, default), &arms::seed_density).unwrap();
            let mr = matter(&shape(rname, rgrip, if rname == "spear" { 2 } else { 1 }), &arms::seed_density).unwrap();
            let (pf, tf) = match fam {
                Family::Swung | Family::Hafted => {
                    let p = |m: &Matter| {
                        let (mm, i, r) = (m.mass_g as f64, m.turn as f64, m.head_mm as f64);
                        (mm * r * r).min(i) / (r * i.sqrt())
                    };
                    (p(&mw) / p(&mr), (mw.turn as f64 / mr.turn as f64).sqrt())
                }
                Family::Thrust => {
                    let m = |x: &Matter| (x.mass_g + THRUST_BODY_SHARE_G) as f64;
                    let t = |g: u8| if g >= 2 { 2.0 } else { 1.0 };
                    (
                        (t(grip) * m(&mw) / (t(rgrip) * m(&mr))).sqrt(),
                        (m(&mw) * t(rgrip) / (m(&mr) * t(grip))).sqrt(),
                    )
                }
            };
            let got = eff(&db, &w, &a);
            let near = |x: i32, want: f64| (f64::from(x) - want).abs() <= 0.5 + want * 1e-6;
            assert!(near(got.base_momentum, f64::from(reference.base_momentum) * pf), "{w}/{a} force {got:?}");
            assert!(near(got.windup_ms, f64::from(reference.windup_ms) * tf), "{w}/{a} {got:?}");
            assert!(near(got.active_ms, f64::from(reference.active_ms) * tf), "{w}/{a} {got:?}");
            assert!(near(got.recover_ms, f64::from(reference.recover_ms) * tf), "{w}/{a} {got:?}");
            seen += 1;
        }
        // the blades' and hafted heads' rows and the spear's one-handed
        // (slice 2b: and the obsidian blade's two; the bow, ranged slice
        // 1: and the bow's two; hazards, slice 3: the torch's two and the
        // oil pot's two; weapons, batch 2: the épée's, the pickaxe's, the
        // glaive's and the colossal sword's two; firearms, slice 1: the
        // pistol's two; slice 3: the revolver's and the rifle's two; the longbow's two)
        assert_eq!(seen, 80, "{seen}"); // (modern guns: the seven guns' two and the two two-handed grips' two) // (Shellshock: the shotgun's and the carbine's two) // (slice 6: the javelin's two; the knife is a dagger's shape, none) // (and the crossbow's two)
    }

    #[test]
    fn the_ordering_follows_the_matter() {
        let db = arena();
        let sword = eff(&db, "broadsword", "heavy");
        let sword2 = eff(&db, "broadsword", "heavy-2h");
        // the sledgehammer (two hands) slower and harder than the sword in two
        let hammer = eff(&db, "sledgehammer", "heavy");
        assert!(hammer.base_momentum > sword2.base_momentum && hammer.windup_ms > sword2.windup_ms, "{hammer:?}");
        // the zweihander slower than the sword in two hands
        let zwei = eff(&db, "zweihander", "heavy");
        assert!(zwei.windup_ms > sword2.windup_ms && zwei.active_ms > sword2.active_ms, "{zwei:?}");
        // the machete and the katana quicker than the sword
        for w in ["machete", "katana"] {
            for (a, s) in [("light", eff(&db, "broadsword", "light")), ("heavy", sword.clone())] {
                let x = eff(&db, w, a);
                assert!(x.windup_ms < s.windup_ms && click(&x, 600) < click(&s, 600), "{w}/{a} {x:?}");
            }
        }
        // the same keys: light still the lesser blow for every weapon
        for w in ["mace", "morning-star", "sledgehammer", "axe", "rapier"] {
            assert!(eff(&db, w, "light").base_momentum < eff(&db, w, "heavy").base_momentum, "{w}");
        }
        // the one-handed spear: one arm drives it, weaker and slower
        let (s1, s2) = (eff(&db, "spear", "heavy-1h"), eff(&db, "spear", "heavy"));
        assert!(s1.base_momentum < s2.base_momentum && s1.windup_ms > s2.windup_ms);
    }

    /// The follow-up's shape rule: a hafted head is more than one zone with
    /// a blunt haft first (and not a spear's piercing point last). Exactly
    /// the mace, the morning star, the sledgehammer and the axe; the
    /// dagger, the fists, the gloves and the shields are not derived.
    #[test]
    fn the_families_by_shape() {
        let db = arena();
        let ids: Vec<String> = db
            .read(|r| r.weapons.iter().map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>())
            .unwrap();
        let mut hafted = vec![];
        let mut none = vec![];
        let mut thrust = vec![];
        for id in &ids {
            match family(&arms::seed_row(id).unwrap()) {
                Some(Family::Hafted) => hafted.push(id.as_str()),
                Some(Family::Thrust) => thrust.push(id.as_str()),
                None => none.push(id.as_str()),
                Some(Family::Swung) => {}
            }
        }
        hafted.sort();
        none.sort();
        thrust.sort();
        // (weapons, batch 2: the glaive's blade and the pickaxe's pick head
        // on their hafts; the ice pick a dagger's shape, a short point)
        assert_eq!(hafted, ["axe", "glaive", "mace", "morning-star", "pickaxe", "sledgehammer", "torch"]);
        // (firearms, slice 1: the round, a short point; slice 3: the heavy
        // and the rifle round)
        assert_eq!(none, ["beam-pulse", "buckler", "cannon-round", "carbine-round", "cell", "dagger", "fist", "gloves", "heavy-round", "ice-pick", "kite-shield", "overcharge", "pellet", "rifle-round", "round", "round-shield", "slug", "sniper-round", "throwing-knife"]); // (modern guns: three rounds)
        // (the bow, ranged slice 1: the arrow's point leads it, as the
        // spear's; it is never clicked)
        assert_eq!(thrust, ["arrow", "javelin", "spear", "spear-1h"]); // (slice 6: the javelin, a spear)
    }

    #[test]
    fn the_unit_conversion_is_the_broadswords() {
        // the broadsword's heavy by the model at full strength, back in
        // units, is its 500
        let u = units_per_kns();
        assert_eq!(u, 37_922);
        let m = mat("broadsword");
        assert_eq!((m.mass_g, m.head_mm), (1169, 570));
        let omega = (2.0 * 40.0 * 2.248 / (m.turn as f64 / 1e9)).sqrt();
        let p = (m.turn as f64 / (570.0 * 570.0)).min(1169.0) / 1000.0 * omega * 0.57;
        assert!((p * u as f64 / 1000.0 - 500.0).abs() < 0.5, "{p}");
        // the live weapon judges with it (live.rs) and the browser holds
        // the same figure (live.js)
        let js = include_str!("../client/live.js");
        assert!(js.contains("const UNITS_PER_NS = 37.922;"), "live.js's UNITS_PER_NS");
    }

    #[test]
    fn the_thrust_share_is_calibrated_on_the_spear() {
        // P × T = 2 d m, P in kg·m/s (units over U), T click to impact
        let db = arena();
        let heavy = stored(&db, "spear", "heavy");
        let p = f64::from(heavy.base_momentum) / (units_per_kns() as f64 / 1000.0);
        let t = f64::from(heavy.windup_ms + heavy.active_ms) / 1000.0;
        let m = p * t / (2.0 * SPEAR_HEAVY_STROKE_MM as f64 / 1000.0);
        let share = m * 1000.0 - mat("spear").mass_g as f64;
        assert!((share - THRUST_BODY_SHARE_G as f64).abs() < 1.0, "{share}");
    }

    /// The whole table, as built (game/client/test/force-rows.test.mjs pins
    /// the same rows from the tools' copy, force-rows.mjs, over
    /// swing-physics.mjs's arms: the two agree to the unit and the ms).
    #[test]
    fn the_whole_table_is_pinned() {
        let db = arena();
        let table: [(&str, &str, [i32; 4]); 38] = [
            ("broadsword", "light", [88, 180, 160, 260]),
            ("broadsword", "light-2h", [117, 150, 133, 433]),
            ("broadsword", "heavy", [500, 420, 200, 480]),
            ("broadsword", "heavy-2h", [667, 350, 167, 800]),
            ("dagger", "light", [80, 120, 110, 180]),
            ("dagger", "heavy", [220, 280, 140, 320]),
            ("spear", "light", [80, 220, 180, 300]),
            ("spear", "light-1h", [57, 311, 255, 424]),
            ("spear", "heavy", [90, 460, 220, 520]),
            ("spear", "heavy-1h", [64, 651, 311, 735]),
            ("mace", "light", [140, 260, 180, 340]),
            ("mace", "light-2h", [187, 217, 150, 567]),
            ("mace", "heavy", [785, 520, 220, 600]),
            ("mace", "heavy-2h", [1047, 433, 183, 1000]),
            ("morning-star", "light", [160, 300, 190, 380]),
            ("morning-star", "light-2h", [213, 250, 158, 633]),
            ("morning-star", "heavy", [780, 580, 230, 660]),
            ("morning-star", "heavy-2h", [1040, 483, 192, 1100]),
            ("scimitar", "light", [78, 145, 129, 210]),
            ("scimitar", "heavy", [442, 339, 161, 387]),
            ("falchion", "light", [81, 140, 125, 202]),
            ("falchion", "heavy", [462, 327, 156, 374]),
            ("machete", "light", [65, 85, 76, 123]),
            ("machete", "heavy", [367, 199, 95, 227]),
            ("katana", "light", [81, 136, 121, 197]),
            ("katana", "light-2h", [107, 114, 101, 328]),
            ("katana", "heavy", [459, 318, 151, 363]),
            ("katana", "heavy-2h", [612, 265, 126, 606]),
            ("rapier", "light", [57, 132, 117, 191]),
            ("rapier", "heavy", [326, 308, 147, 352]),
            ("zweihander", "light", [160, 343, 304, 990]),
            ("zweihander", "heavy", [915, 800, 382, 1828]),
            ("executioners-sword", "light", [145, 231, 205, 666]),
            ("executioners-sword", "heavy", [824, 539, 257, 1231]),
            ("sledgehammer", "light", [301, 473, 327, 1237]),
            ("sledgehammer", "heavy", [1684, 945, 399, 2182]),
            ("axe", "light", [98, 170, 117, 222]),
            ("axe", "heavy", [550, 339, 144, 392]),
        ];
        for (w, a, [b, wu, ac, re]) in table {
            let got = eff(&db, w, a);
            assert_eq!(
                (got.base_momentum, got.windup_ms, got.active_ms, got.recover_ms),
                (b, wu, ac, re),
                "{w}/{a}"
            );
        }
    }

    fn wind(db: &Db<Arena>, w: &str, a: &str) -> i64 {
        db.read(|r| wind_pm(r, w, a)).unwrap()
    }

    /// Slice 4: the references and every row not derived cost what they
    /// cost before (1000), and so does a row that is not there.
    #[test]
    fn the_references_swings_cost_what_they_did() {
        let db = arena();
        for a in ["light", "heavy", "light-2h", "heavy-2h"] {
            assert_eq!(wind(&db, "broadsword", a), 1000, "broadsword/{a}");
            assert_eq!(wind(&db, "mace", a), 1000, "mace/{a}");
            assert_eq!(wind(&db, "morning-star", a), 1000, "morning-star/{a}");
        }
        for a in ["light", "heavy"] {
            assert_eq!(wind(&db, "spear", a), 1000, "spear/{a}");
            for w in [arms::BARE, "gloves", "round-shield", "kite-shield", "buckler", "dagger"] {
                assert_eq!(wind(&db, w, a), 1000, "{w}/{a}");
            }
        }
        assert_eq!(wind(&db, "broadsword", "no-such"), 1000);
    }

    /// Every derived row's wind is the arm's push held for its derived
    /// time against the reference's, in floating point: a cut's √I ÷ √I_ref
    /// (the same grip both sides), a thrust's push × √(m / push).
    #[test]
    fn a_derived_swings_wind_is_its_push_held_for_its_time() {
        let db = arena();
        let all: Vec<(String, String)> = db
            .read(|r| r.attacks.iter().map(|row| row.map(|(k, _)| k)).collect::<fold3::Result<Vec<_>>>())
            .unwrap();
        let mut seen = 0;
        for (w, a) in all {
            let row = arms::seed_row(&w).unwrap();
            let kind = arms::base_kind(&a);
            let Some(fam) = family(&row) else { continue };
            if KEEPS_ITS_ROWS.contains(&w.as_str()) || (kind != "light" && kind != "heavy") {
                continue;
            }
            let default = if row.hands >= 2 { 2 } else { 1 };
            let grip = grip_of(&a, default);
            let (rname, rgrip, rdefault) = match fam {
                Family::Swung => ("broadsword", grip, 1),
                Family::Hafted => ("mace", grip, 1),
                Family::Thrust => ("spear", 2, 2),
            };
            if w == rname && grip == rgrip {
                continue;
            }
            let shape = |n: &str, g: u8, d: u8| arms::seed_row(&arms::grip_shape(n, g, d)).unwrap_or_else(|| arms::seed_row(n).unwrap());
            let mw = matter(&shape(&w, grip, default), &arms::seed_density).unwrap();
            let mr = matter(&shape(rname, rgrip, rdefault), &arms::seed_density).unwrap();
            let want = match fam {
                Family::Swung | Family::Hafted => (mw.turn as f64 / mr.turn as f64).sqrt(),
                Family::Thrust => {
                    let p = |g: u8| if g >= 2 { crate::live::TWO_HANDS as f64 } else { 1.0 };
                    let m = |x: &Matter| (x.mass_g + THRUST_BODY_SHARE_G) as f64;
                    p(grip) * (m(&mw) / p(grip)).sqrt() / (p(rgrip) * (m(&mr) / p(rgrip)).sqrt())
                }
            } * 1000.0;
            let got = wind(&db, &w, &a);
            assert!((got as f64 - want).abs() <= 1.0, "{w}/{a}: {got} against {want:.1}");
            // a cut's wind follows its derived time exactly as its wind-up does
            if fam != Family::Thrust {
                let (d, rr) = (eff(&db, &w, &a), stored(&db, rname, &arms::grip_attack(kind, rgrip, rdefault)));
                let t = f64::from(d.windup_ms) / f64::from(rr.windup_ms) * 1000.0;
                assert!((got as f64 - t).abs() <= 6.0, "{w}/{a}: {got} against the wind-up's {t:.0}");
            }
            seen += 1;
        }
        assert!(seen >= 20, "{seen}");
    }

    /// The heavy weapons cost clearly more a swing than the broadsword, the
    /// machete and the katana less; the whole table pinned.
    #[test]
    fn the_wind_follows_the_matter() {
        let db = arena();
        let table: &[(&str, &str, i64)] = &[
            ("machete", "light", 474),
            ("machete", "heavy", 474),
            ("katana", "light", 757),
            ("katana", "heavy", 757),
            ("katana", "light-2h", 757),
            ("katana", "heavy-2h", 757),
            ("scimitar", "light", 807),
            ("falchion", "light", 778),
            ("rapier", "light", 733),
            ("zweihander", "light", 2285),
            ("zweihander", "heavy", 2285),
            ("executioners-sword", "heavy", 1539),
            ("sledgehammer", "light", 2182),
            ("sledgehammer", "heavy", 2182),
            ("axe", "light", 653),
            ("spear", "light-1h", 707),
            ("spear", "heavy-1h", 707),
        ];
        let mut got = Vec::new();
        for &(w, a, _) in table {
            got.push((w, a, wind(&db, w, a)));
        }
        println!("{got:?}");
        for (&(w, a, want), &(_, _, g)) in table.iter().zip(&got) {
            assert_eq!(g, want, "{w}/{a}");
        }
        for (w, a) in [("sledgehammer", "heavy"), ("zweihander", "heavy"), ("zweihander", "light")] {
            assert!(wind(&db, w, a) >= 1500, "{w}/{a}");
        }
        for (w, a) in [("machete", "light"), ("machete", "heavy"), ("katana", "light"), ("katana", "heavy")] {
            assert!(wind(&db, w, a) < 900, "{w}/{a}");
        }
    }

    /// A tired thrust loses only THRUST_TIRED_PM of what a tired cut loses.
    #[test]
    fn a_tired_thrust_keeps_most_of_its_force() {
        assert_eq!(thrust_strength_pm(1000), 1000);
        assert_eq!(thrust_strength_pm(600), 880);
        assert_eq!(thrust_strength_pm(800), 940);
        assert_eq!(thrust_strength_pm(0), 700);
        assert_eq!(thrust_strength_pm(-5), 700);
        assert_eq!(thrust_strength_pm(5000), 1000);
        for s in 0..=1000 {
            let t = thrust_strength_pm(s);
            assert!(t >= s && t <= 1000, "{s} {t}");
            assert_eq!(1000 - t, (1000 - s) * THRUST_TIRED_PM / 1000, "{s}");
        }
    }

    /// What is a thrust: the stab and the lunge of any weapon, every attack
    /// of the spear and the dagger; never a fist, a glove or a shield.
    #[test]
    fn the_thrusts_by_shape_and_variant() {
        let row = |w: &str| arms::seed_row(w).unwrap();
        for w in ["broadsword", "mace", "katana", "zweihander", "sledgehammer"] {
            assert!(is_thrust(&row(w), "stab"), "{w}");
            assert!(is_thrust(&row(w), "lunge"), "{w}");
            for v in ["slash", "sweep", "backhand", "chop", "cleave"] {
                assert!(!is_thrust(&row(w), v), "{w} {v}");
            }
        }
        for v in ["thrust", "lunge", "jab-left", "plunge", "crouch-plunge"] {
            assert!(is_thrust(&row("spear"), v), "spear {v}");
            assert!(is_thrust(&row("spear-1h"), v), "spear-1h {v}");
        }
        for v in ["stab", "hook-stab-left", "draw-stab", "plunge"] {
            assert!(is_thrust(&row("dagger"), v), "dagger {v}");
        }
        for w in [arms::BARE, "gloves", "round-shield", "kite-shield", "buckler"] {
            for v in ["stab", "lunge", "jab", "shove", "lunging-straight"] {
                assert!(!is_thrust(&row(w), v), "{w} {v}");
            }
        }
    }

    /// The browser holds the same two thrust figures (wind.js).
    #[test]
    fn the_browser_holds_the_thrust_figures() {
        let js = include_str!("../client/wind.js");
        assert_eq!((THRUST_WIND_PM, THRUST_TIRED_PM), (400, 300));
        assert!(js.contains("const THRUST_WIND = 0.4;"), "wind.js's THRUST_WIND");
    }
}
