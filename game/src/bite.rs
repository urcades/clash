//! Beasts, slice 3: the bite, the jaw's own blow.
//!
//! A beast's bite (the page's `bite` variant, `crate::stomp`'s way: a
//! strike line naming the bare fist, whose row only times it) is judged
//! by its teeth, a row of its own ([`TEETH`]): a blunt crush with many
//! short points in it, a morning star's head in small. The segment the
//! page sends runs along the jaw, from the back of the mouth to the
//! front teeth, as long as the fist's row.
//!
//! Only a kind with a jaw bites (the dog); it must be alive, awake and
//! have its head. A head partly cut or crushed bites with what is left of
//! it: its blow × the share of the head's bone and muscle still intact.
//! Every blow is then × `bite.force_pm` (a knob).

use crate::anatomy::HEAD;
use crate::schema::{ArenaRead, Attack, BodyId, Contact, Tissue, VoxelKey, VoxelState, Weapon, Zone};

/// The variant name of the bite (the page's).
pub const BITE: &str = "bite";

/// The teeth: (light, heavy) blow in the strike's momentum units (a
/// bare fist's heavy is 120, a stomp's 260), and the zone they meet with.
pub const TEETH: (i32, i32) = (240, 400);

/// The teeth as a weapon row `length_mm` long: one blunt zone, hard,
/// narrow, with six points that go in easily.
pub fn weapon(length_mm: i32) -> Weapon {
    let length_mm = length_mm.max(1);
    Weapon {
        grip_mm: 0,
        length_mm,
        hands: 1,
        speed_pm: 150,
        zones: vec![Zone {
            from_mm: 0,
            to_mm: length_mm,
            contact: Contact::Blunt,
            half_thickness_mm: 20,
            contact_area: 900,
            pointed: false,
            soft: false,
            spikes: 6,
            pierce_pm: 500,
        }],
        parts: vec![],
        plate: None,
        parry_ms: 0,
    }
}

/// Whether bodies of `kind` have a jaw to bite with.
pub fn bites(kind: u8) -> bool {
    kind == crate::creature::DOG
}

/// Why `body` cannot bite (as committed in `r`), if it cannot: no jaw,
/// dead, unconscious or its head gone.
pub fn cannot(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<String>> {
    use crate::caps;
    if !bites(crate::creature::of(r, body)?) {
        return Ok(Some(format!("body {body} has no jaw to bite with")));
    }
    let (parts, held) = caps::read(r, body)?;
    let has = |cap: u8| held & (1 << cap) != 0;
    if !has(caps::ALIVE) {
        return Ok(Some(format!("body {body} is dead")));
    }
    if !has(caps::CONSCIOUS) {
        return Ok(Some(format!("body {body} is unconscious")));
    }
    if parts & (1 << HEAD) == 0 {
        return Ok(Some(format!("body {body} has no head to bite with")));
    }
    Ok(None)
}

/// What is left of `body`'s head, per mille: its bone and muscle voxels
/// still intact over those it was made with; 1000 with no baseline.
pub fn left_pm(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<i64> {
    let at = |c: i16| VoxelKey { body, part: HEAD, x: c, y: c, z: c };
    let kept = |t: Tissue| t == Tissue::Bone || t == Tissue::Muscle;
    let mut now = 0i64;
    for row in r.voxels.range(at(i16::MIN)..=at(i16::MAX)) {
        let (_, v) = row?;
        if kept(v.tissue) && v.state == VoxelState::Intact {
            now += 1;
        }
    }
    let mut made = 0i64;
    for t in [Tissue::Bone, Tissue::Muscle] {
        made += i64::from(r.baseline.get(&(body, HEAD, t))?.unwrap_or(0));
    }
    Ok(if made > 0 { (now * 1000 / made).min(1000) } else { 1000 })
}

/// The bite of `body`, `attack` ("light" or "heavy") timed as `timing`
/// (the fist's row): the weapon row it strikes as (`length_mm` long) and
/// its attack row, its blow × what is left of the head × `bite.force_pm`.
pub fn blow(r: &ArenaRead<'_>, body: BodyId, attack: &str, timing: Attack, length_mm: i32) -> fold3::Result<(Weapon, Attack)> {
    let base = if crate::arms::base_kind(attack) == "heavy" { TEETH.1 } else { TEETH.0 };
    let knob = crate::tuning::value_in(r, "bite.force_pm")?;
    let left = left_pm(r, body)?;
    let m = i64::from(base) * knob / 1000 * left / 1000;
    Ok((weapon(length_mm), Attack { base_momentum: i32::try_from(m).unwrap_or(i32::MAX), ..timing }))
}

/// (Beasts, slice 4) `body`'s jaw takes hold of `target`'s part `part` at
/// `now_ms`: a grappling hold ([`crate::grapple::grab`]) whose holding
/// part is its head, when it can bite ([`cannot`]). The hold stands as any
/// does (its head working, it alive and awake, the part still there) and
/// is pulled against the same way (`struggle`).
pub fn latch(db: &fold3::schema::Db<crate::schema::Arena>, body: BodyId, target: BodyId, part: crate::schema::PartIx, now_ms: u64) -> Result<(), String> {
    if let Some(why) = db.read(|r| cannot(r, body)).map_err(|e| format!("could not latch: {e}"))? {
        return Err(why);
    }
    crate::grapple::grab(db, body, HEAD, target, part, now_ms)
}
