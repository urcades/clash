//! A creature's own blows: its claws, its weight, whatever its file says
//! strikes (`blow`, docs/creature-format.md).
//!
//! The page plays the attack and sends the way the striking part went as a
//! strike line naming the bare fist, whose row only times it (as
//! `crate::bite` does), with the variant `maul-<attack>`. How hard it falls,
//! and with what edge, is the file's and never the line's.
//!
//! The part must still be there and work, and every part it hangs from; a
//! part cut or cracked away strikes with what is left of it.

use crate::plan::Plan;
use crate::schema::{ArenaRead, Attack, BodyId, Contact, PartIx, Tissue, VoxelKey, VoxelState, Weapon, Zone};

/// What a creature's blow is called on a strike line, before its attack.
pub const MAUL: &str = "maul-";
/// How much longer than sculpted a line's part may be, mm (it is sent in
/// whole ones).
const SLACK_MM: f32 = 8.0;

fn found<'a>(plan: Option<&'static Plan>, variant: &str) -> Option<(&'static Plan, &'a crate::creature_lab::Blow)> {
    let name = variant.strip_prefix(MAUL)?;
    let plan = plan?;
    plan.blows.iter().find(|(n, _)| n == name).map(|(_, b)| (plan, b))
}

/// What a creature of kind `kind` is said to strike with in its blow
/// `variant`: the word for its part ("claw", "tail"), or its weight.
pub fn called(kind: u8, variant: &str) -> Option<String> {
    let (plan, b) = found(crate::plan::of_kind(kind), variant)?;
    let job = plan.parts[b.part].job;
    Some(if job == "trunk" { "weight" } else { job }.into())
}

/// Its bone still there and unbroken, per mille.
fn left_pm(r: &ArenaRead<'_>, body: BodyId, part: PartIx) -> fold3::Result<i64> {
    let at = |c: i16| VoxelKey { body, part, x: c, y: c, z: c };
    let mut now = 0i64;
    for row in r.voxels.range(at(i16::MIN)..=at(i16::MAX)) {
        let (_, v) = row?;
        now += i64::from(v.tissue == Tissue::Bone && v.state == VoxelState::Intact);
    }
    let made = i64::from(r.baseline.get(&(body, part, Tissue::Bone))?.unwrap_or(0));
    Ok(if made > 0 { (now * 1000 / made).min(1000) } else { 1000 })
}

/// The blow `variant` of `body`, timed as `timing`: the row it strikes as
/// and its attack; or why it cannot strike so. `long`: the longest its part
/// is on the line, mm.
pub fn blow(r: &ArenaRead<'_>, body: BodyId, variant: &str, timing: Attack, long: f32) -> fold3::Result<Result<(Weapon, Attack), String>> {
    use crate::caps;
    let Some((plan, b)) = found(crate::plan::of_kind(crate::creature::of(r, body)?), variant) else {
        return Ok(Err(format!("body {body} has no blow {variant:?}")));
    };
    let (_, held) = caps::read(r, body)?;
    if held & (1 << caps::ALIVE) == 0 || held & (1 << caps::CONSCIOUS) == 0 {
        return Ok(Err(format!("body {body} is dead or unconscious")));
    }
    let part = plan.first + b.part as PartIx;
    let mut up = Some(part);
    while let Some(p) = up {
        let row = plan.part(p).expect("a plan's parts hang from its own");
        if !r.part_works.get(&(body, p))?.unwrap_or(false) {
            return Ok(Err(format!("body {body} cannot move its {}", row.name)));
        }
        up = row.parent;
    }
    let sculpted = (0..3).map(|k| (b.ends[1][k] - b.ends[0][k]).powi(2)).sum::<f64>().sqrt() as f32;
    if long > sculpted + SLACK_MM {
        return Ok(Err(format!("body {body}'s blow is {long:.0} mm long, not {sculpted:.0}")));
    }
    let length_mm = sculpted.round() as i32;
    let weapon = Weapon {
        grip_mm: 0,
        length_mm,
        hands: 1,
        speed_pm: 150,
        zones: vec![Zone {
            from_mm: 0,
            to_mm: length_mm,
            contact: b.contact,
            half_thickness_mm: b.half.round() as i32,
            contact_area: if b.contact == Contact::Blunt { 1900 } else { 45 },
            pointed: b.contact == Contact::Piercing,
            soft: false,
            spikes: 0,
            pierce_pm: 1000,
        }],
        parts: vec![],
        plate: None,
        parry_ms: 0,
    };
    let units = b.force as i64 * left_pm(r, body, part)? / 1000;
    Ok(Ok((weapon, Attack { base_momentum: i32::try_from(units).unwrap_or(i32::MAX), ..timing })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{bodies, creature, schema};

    /// The crab strikes with what it has, as long as it was sculpted; not
    /// with a claw that is gone, and not with a blow no file gives it.
    #[test]
    fn a_claw_cut_off_does_not_strike() {
        let db = schema::memory();
        bodies::ensure_spawned(&db).unwrap();
        let c = bodies::CLONE;
        creature::set_kind(&db, c, creature::CRAB).unwrap();
        let plan = crate::plan::of_kind(creature::CRAB).unwrap();
        let timing = Attack { base_momentum: 1, windup_ms: 1, active_ms: 1, recover_ms: 1 };
        let ask = |body, name: &str, long: f32| db.read(|r| blow(r, body, name, timing.clone(), long)).unwrap();
        for (name, b) in &plan.blows {
            let (_, a) = ask(c, &format!("maul-{name}"), 100.0).unwrap();
            assert_eq!(a.base_momentum, b.force as i32, "{name}");
        }
        assert!(ask(c, "maul-crush", 5000.0).is_err());
        assert!(ask(c, "maul-kick", 100.0).is_err());
        assert!(ask(bodies::PLAYER, "maul-crush", 100.0).is_err());
        // its right claw gone from the wrist
        let palm = plan.first + plan.parts.iter().position(|p| p.name == "crusher-palm").unwrap() as PartIx;
        db.write(|tx| {
            let at = |v: i16| VoxelKey { body: c, part: palm, x: v, y: v, z: v };
            let keys: Vec<_> = tx.read().voxels.range(at(i16::MIN)..=at(i16::MAX)).map(|row| row.map(|(k, _)| k)).collect::<Result<_, _>>()?;
            keys.iter().try_for_each(|k| tx.voxels.remove(k).map(|_| ()))
        }).unwrap();
        assert!(ask(c, "maul-crush", 100.0).is_err());
        assert!(ask(c, "maul-scissor", 100.0).is_ok());
    }

    /// A mace's heavy swing breaks its shell open; its quick one only
    /// cracks it, wound up.
    #[test]
    fn a_shell_cracks_under_a_heavy_head() {
        use crate::{arms, items, pose, strike};
        let lost = |weapon: &str, kind: &str, variant: &str| {
            let db = schema::memory();
            bodies::ensure_spawned(&db).unwrap();
            arms::seed(&db).unwrap();
            let c = bodies::CLONE;
            creature::set_kind(&db, c, creature::CRAB).unwrap();
            db.write(|tx| tx.holds.remove(&(bodies::PLAYER, bodies::RIGHT)).map(|_| ())).unwrap();
            items::give(&db, bodies::PLAYER, bodies::RIGHT, weapon, 1_000_000).unwrap();
            let mut at = pose::Pose::rest([0, 0, -1500], 0);
            at.plan = creature::CRAB;
            let shell = |r: &crate::schema::ArenaRead<'_>| pose::place(r, c, &at).unwrap().into_iter().filter(|v| v.row.tissue == crate::schema::Tissue::Bone).collect::<Vec<_>>();
            let was = db.read(|r| Ok::<_, fold3::Error>(shell(r))).unwrap();
            let top = was.iter().filter(|v| v.world_mm[0].abs() < 30.0 && (v.world_mm[2] + 1500.0).abs() < 30.0).map(|v| v.world_mm[1]).fold(f32::MIN, f32::max);
            let path = (0..17).map(|i| top + 120.0 - 420.0 * i as f32 / 16.0).map(|y| strike::Sample { base: [0.0, y, -890.0], tip: [0.0, y, -1590.0] }).collect();
            let req = strike::Request {
                attacker: bodies::PLAYER, weapon: weapon.into(), attack: kind.into(), variant: variant.into(), speed_mm_s: 0,
                charge_pm: 1000, span_ms: 200, path, targets: vec![strike::Target { body: c, at: strike::Placement::Posed(at) }], weapons: vec![], hand: None,
            };
            strike::apply(&db, &req, 1_000_000, 1000).unwrap();
            was.len() - db.read(|r| Ok::<_, fold3::Error>(shell(r))).unwrap().len()
        };
        assert!(lost("mace", "heavy", "sweep") > 50);
        assert_eq!(lost("mace", "light", "sweep"), 0);
    }
}
