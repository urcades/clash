//! (Crippling) Giving in: a fighter turns what it holds on itself (the
//! owner, 2026-12-17: "hold K, you turn your weapon on yourself"). The
//! page holds K through a short wind-up, then sends `give-in <body>`; the
//! server makes the blow, through the same carving as every other:
//!
//! - **A gun** with a round in it: the round leaves the muzzle held a hand
//!   in front of the mouth, back through the head. Its own round row, at
//!   the gun's own speed, so a cell sears and a rifle round tears.
//! - **A blade or any other weapon** in a hand: drawn hard across the
//!   front of the throat, its heavy attack's blow.
//! - **Nothing to turn** (no hand that grasps, or nothing held, or an
//!   empty gun): the body lets go; its blood runs out where it lies.
//!
//! In any state but dead: a body crawling, legs gone, both arms gone may
//! give in. The death credits whoever last hurt it (`dm::credit`), so a
//! cripple that gives in still scores for its killer.

use fold3::schema::Db;

use crate::anatomy::{HEAD, NECK};
use crate::bodies::{LEFT, RIGHT};
use crate::pose::Pose;
use crate::schema::{Arena, BodyId, Loosed, Place, Tissue};
use crate::strike::{Placement, Request, Sample, Target, Winds};

/// How far before the head's middle the muzzle is held (mm): in the
/// mouth, inside any helmet.
const MOUTH_MM: f64 = 70.0;
/// At most this many rounds are fired into itself.
const SHOTS: usize = 3;

/// What a give-in did: the words for the log.
pub fn give_in(db: &Db<Arena>, body: BodyId, pose: Pose, now_ms: u64) -> Result<&'static str, String> {
    let alive = db
        .read(|r| -> fold3::Result<bool> {
            let (_, caps) = crate::caps::read(r, body)?;
            Ok(caps & (1 << crate::caps::ALIVE) != 0 && r.deaths.get(&body)?.is_none())
        })
        .map_err(|e| e.to_string())?;
    if !alive {
        return Err(format!("body {body} is dead"));
    }
    let frame = db.read(|r| head_frame(r, body, &pose)).map_err(|e| e.to_string())?;
    let held = db.read(|r| holding(r, body)).map_err(|e| e.to_string())?;
    if let Some(frame) = frame {
        match held {
            Some(Held::Gun { rounds, speed }) => {
                // (a round that leaves it living, a seared bolt mostly: the
                // next, up to SHOTS)
                for (round, weapon) in rounds {
                    if shoot(db, body, &pose, &frame, round, &weapon, speed, now_ms).is_ok() && dead(db, body) {
                        return Ok("shot");
                    }
                }
            }
            Some(Held::Blade { weapon, hand, length }) => {
                if cut(db, body, &pose, &frame, &weapon, hand, length, now_ms).is_ok() && dead(db, body) {
                    return Ok("cut");
                }
                // (an axe's or a mace's head is at its end: brought down
                // on the crown)
                if crown(db, body, &pose, &frame, &weapon, hand, length, now_ms).is_ok() && dead(db, body) {
                    return Ok("struck");
                }
            }
            None => {}
        }
    }
    // (nothing to turn on itself, or the blow left it living: it lets go,
    // its blood out where it lies, a surge's grace or not)
    db.write(|tx| {
        if tx.deaths.get(&body)?.is_some() {
            return Ok(());
        }
        if let Some(b) = tx.blood.get(&body)? {
            tx.blood.upsert(body, crate::schema::Blood { left_ul: 0, settled_ms: now_ms.max(b.settled_ms), ..b })?;
        }
        tx.down.upsert(body, crate::blood::DEAD)?;
        crate::blood::let_go(tx, body, now_ms)?;
        let wounds = crate::wounds::of(&tx.read(), body)?;
        let d = crate::blood::bled(crate::blood::worst(wounds.values()), now_ms);
        tx.deaths.upsert(body, d)
    })
    .map_err(|e| e.to_string())?;
    Ok("let go")
}

fn dead(db: &Db<Arena>, body: BodyId) -> bool {
    db.read(|r| r.deaths.get(&body)).ok().flatten().is_some()
}

enum Held {
    Gun { rounds: Vec<(u32, String)>, speed: i32 },
    Blade { weapon: String, hand: u8, length: i32 },
}

/// What `body` can turn on itself: a loaded gun in a hand that grasps,
/// else any weapon in a hand that grasps.
fn holding(r: &crate::schema::ArenaRead<'_>, body: BodyId) -> fold3::Result<Option<Held>> {
    let (_, caps) = crate::caps::read(r, body)?;
    let grasps = |hand: u8| caps & (1 << if hand == LEFT { crate::caps::GRASP_LEFT } else { crate::caps::GRASP_RIGHT }) != 0;
    let mut blade = None;
    for hand in [RIGHT, LEFT] {
        if !grasps(hand) {
            continue;
        }
        let Some(item) = r.holds.get(&(body, hand))? else { continue };
        let Some(it) = r.items.get(&item)? else { continue };
        if let Some(g) = crate::gun::row(&it.weapon) {
            let mut rounds = Vec::new();
            for (_, round) in crate::gun::rounds(r, item)?.into_iter().filter(|&(slot, _)| slot < g.mag).take(SHOTS) {
                rounds.push((round, r.items.get(&round)?.map_or_else(|| g.round.to_string(), |i| i.weapon)));
            }
            if !rounds.is_empty() {
                return Ok(Some(Held::Gun { rounds, speed: g.speed_mm_s }));
            }
            continue;
        }
        if blade.is_none()
            && let Some(w) = r.weapons.get(&it.weapon)?
            && r.attacks.get(&(it.weapon.clone(), "heavy".to_string()))?.is_some()
        {
            blade = Some(Held::Blade { weapon: it.weapon.clone(), hand, length: w.length_mm });
        }
    }
    Ok(blade)
}

/// The head as posed: its middle, the neck's middle, which way the face
/// looks and which way is up the neck (unit vectors), world mm.
struct Frame {
    head: [f64; 3],
    neck: [f64; 3],
    fore: [f64; 3],
    up: [f64; 3],
}

fn head_frame(r: &crate::schema::ArenaRead<'_>, body: BodyId, pose: &Pose) -> fold3::Result<Option<Frame>> {
    let placed = crate::pose::place(r, body, pose)?;
    let mid = |f: &dyn Fn(&crate::pose::Placed) -> bool| -> Option<[f64; 3]> {
        let mut s = [0.0; 3];
        let mut n = 0.0;
        for p in placed.iter().filter(|p| f(p)) {
            for k in 0..3 {
                s[k] += f64::from(p.world_mm[k]);
            }
            n += 1.0;
        }
        (n > 0.0).then(|| s.map(|c| c / n))
    };
    let (Some(head), Some(neck)) = (mid(&|p| p.key.part == HEAD), mid(&|p| p.key.part == NECK)) else {
        return Ok(None);
    };
    let up = unit(sub(head, neck));
    // the face's way: toward the eyes, or the nose's side of the head
    // when the eyes are gone
    let eyes = mid(&|p| p.key.part == HEAD && matches!(p.row.tissue, Tissue::EyeLeft | Tissue::EyeRight));
    let yaw = f64::from(pose.yaw_mrad) / 1000.0;
    let toward = eyes.map_or([yaw.sin(), 0.0, yaw.cos()], |e| sub(e, head));
    // only its part across the neck's line
    let along = dot(toward, up);
    let fore = unit(sub(toward, up.map(|c| c * along)));
    Ok(Some(Frame { head, neck, fore, up }))
}

/// The round from a hand before the mouth, back and up through the head.
#[allow(clippy::too_many_arguments)]
fn shoot(db: &Db<Arena>, body: BodyId, pose: &Pose, f: &Frame, round: u32, weapon: &str, speed: i32, now_ms: u64) -> Result<crate::strike::Struck, String> {
    // (in the mouth: inside a helmet's visor, so the shell does not turn it)
    let muzzle = add(add(f.head, f.fore.map(|c| c * MOUTH_MM)), f.up.map(|c| c * -40.0));
    let aim = unit(sub(add(f.head, f.up.map(|c| c * 30.0)), muzzle));
    let speed = i64::from(speed.max(1));
    db.write(|tx| {
        crate::bodies::move_item(tx, round, Place::Flying { by: body })?;
        tx.loosed.upsert(
            round,
            Loosed {
                by: body,
                at_ms: now_ms.saturating_sub(1),
                speed_mm_s: speed as i32,
                from: muzzle.map(|c| c as i32),
                vel: aim.map(|c| (c * speed as f64) as i32),
            },
        )
    })
    .map_err(|e| e.to_string())?;
    // its tip from the muzzle on 600 mm, through the head and out
    let (before, after) = (0.0, 600.0);
    let path = line(muzzle, aim, before, after, |tip| {
        let base = [0, 1, 2].map(|k| tip[k] - (aim[k] * 13.0) as f32);
        Sample { base, tip }
    });
    let span_ms = (((before + after) / speed as f64) * 1000.0).ceil() as i32 + 1;
    let req = Request {
        attacker: body,
        weapon: weapon.into(),
        attack: crate::shot::ATTACK.into(),
        variant: crate::shot::VARIANT.into(),
        speed_mm_s: 0,
        charge_pm: 0,
        span_ms,
        path,
        targets: vec![Target { body, at: Placement::Posed(*pose) }],
        weapons: Vec::new(),
        hand: None,
    };
    crate::strike::apply_give_in(db, Some(round), &req, now_ms)
}

/// The weapon drawn hard across the front of the throat: its blade
/// level across the neck, pulled back through it.
#[allow(clippy::too_many_arguments)]
fn cut(db: &Db<Arena>, body: BodyId, pose: &Pose, f: &Frame, weapon: &str, hand: u8, length: i32, now_ms: u64) -> Result<(), String> {
    let side = unit(cross(f.up, f.fore));
    let len = f64::from(length.max(100));
    // the point of the blade that meets the throat: most of the way out
    let meet = len * 0.7;
    let throat = add(f.neck, f.up.map(|c| c * 10.0));
    let n = 13;
    let path: Vec<Sample> = (0..n)
        .map(|i| {
            let depth = 140.0 - 200.0 * i as f64 / (n - 1) as f64;
            let at = add(throat, f.fore.map(|c| c * depth));
            let base = add(at, side.map(|c| c * -meet));
            let tip = add(at, side.map(|c| c * (len - meet)));
            Sample { base: base.map(|c| c as f32), tip: tip.map(|c| c as f32) }
        })
        .collect();
    let req = Request {
        attacker: body,
        weapon: weapon.into(),
        attack: "heavy".into(),
        variant: "edge".into(),
        speed_mm_s: 0,
        charge_pm: 1000,
        span_ms: 120,
        path,
        targets: vec![Target { body, at: Placement::Posed(*pose) }],
        weapons: Vec::new(),
        hand: Some(hand),
    };
    crate::strike::apply_give_in(db, None, &req, now_ms).map(|_| ())
}

/// The weapon's end brought down hard on the crown, its haft held out
/// before the face.
#[allow(clippy::too_many_arguments)]
fn crown(db: &Db<Arena>, body: BodyId, pose: &Pose, f: &Frame, weapon: &str, hand: u8, length: i32, now_ms: u64) -> Result<(), String> {
    let len = f64::from(length.max(100));
    let n = 13;
    let path: Vec<Sample> = (0..n)
        .map(|i| {
            let drop = 260.0 - 360.0 * i as f64 / (n - 1) as f64;
            let tip = add(f.head, f.up.map(|c| c * drop));
            let base = add(tip, f.fore.map(|c| c * len));
            Sample { base: base.map(|c| c as f32), tip: tip.map(|c| c as f32) }
        })
        .collect();
    let req = Request {
        attacker: body,
        weapon: weapon.into(),
        attack: "heavy".into(),
        variant: "blunt".into(),
        speed_mm_s: 0,
        charge_pm: 1000,
        span_ms: 120,
        path,
        targets: vec![Target { body, at: Placement::Posed(*pose) }],
        weapons: Vec::new(),
        hand: Some(hand),
    };
    crate::strike::apply_give_in(db, None, &req, now_ms).map(|_| ())
}

fn line(from: [f64; 3], d: [f64; 3], before: f64, after: f64, sample: impl Fn([f32; 3]) -> Sample) -> Vec<Sample> {
    let n = 41;
    (0..n)
        .map(|i| {
            let s = -before + (before + after) * i as f64 / (n - 1) as f64;
            sample([0, 1, 2].map(|k| (from[k] + d[k] * s) as f32))
        })
        .collect()
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn unit(a: [f64; 3]) -> [f64; 3] {
    let l = dot(a, a).sqrt().max(1e-9);
    a.map(|c| c / l)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bodies::{self, CLONE};

    fn arena() -> Db<Arena> {
        let db = crate::schema::memory();
        bodies::ensure_spawned_without_shield(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        db.write(|tx| bodies::put_on_floor(tx, 2, CLONE, 0, [0; 6]).map(|_| ())).unwrap();
        db
    }

    fn death(db: &Db<Arena>) -> Option<crate::schema::Death> {
        db.read(|r| r.deaths.get(&CLONE)).unwrap()
    }

    /// A pistol turned on itself kills at once, through the head.
    #[test]
    fn a_gun_turned_on_itself_kills() {
        for gun in [crate::gun::PISTOL, crate::gun::RIFLE, crate::gun::CHARGE_PISTOL] {
            let db = arena();
            crate::armour::choose(&db, CLONE, crate::armour::POWER).unwrap();
            db.write(|tx| {
                for hand in [LEFT, RIGHT] {
                    tx.holds.remove(&(CLONE, hand))?;
                }
                let id = crate::gun::arm(tx, CLONE, gun, RIGHT)?;
                tx.holds.upsert((CLONE, RIGHT), id)
            })
            .unwrap();
            let how = give_in(&db, CLONE, Pose::rest([0, 0, -1500], 0), 1_000_000).unwrap();
            let d = death(&db).expect("dead");
            println!("{gun}: {how} {:?}", d.cause);
            assert_eq!(how, "shot", "{gun}");
        }
    }

    /// Nothing held: it lets go and bleeds out where it lies.
    #[test]
    fn with_nothing_held_it_lets_go() {
        let db = arena();
        db.write(|tx| {
            for hand in [LEFT, RIGHT] {
                tx.holds.remove(&(CLONE, hand))?;
            }
            Ok(())
        })
        .unwrap();
        let how = give_in(&db, CLONE, Pose::rest([0, 0, -1500], 0), 1_000_000).unwrap();
        assert_eq!(how, "let go");
        assert_eq!(death(&db).expect("dead").cause, crate::schema::Cause::Bled);
    }

    /// A blade drawn across its own throat kills it.
    #[test]
    fn a_blade_across_the_throat_kills() {
        for weapon in ["broadsword", "dagger", "axe", "mace"] {
            let db = arena();
            let item = db.read(|r| -> fold3::Result<Option<u32>> {
                Ok(r.items.iter().filter_map(Result::ok).find(|(_, i)| i.weapon == weapon).map(|(id, _)| id))
            })
            .unwrap();
            let Some(item) = item else {
                println!("{weapon}: none in the arena");
                continue;
            };
            db.write(|tx| {
                for hand in [LEFT, RIGHT] {
                    tx.holds.remove(&(CLONE, hand))?;
                }
                bodies::move_item(tx, item, Place::Held { body: CLONE, hand: RIGHT })
            })
            .unwrap();
            let how = give_in(&db, CLONE, Pose::rest([0, 0, -1500], 0), 1_000_000).unwrap();
            println!("{weapon}: {how} {:?}", death(&db).map(|d| d.cause));
            assert!(death(&db).is_some(), "{weapon}");
        }
    }
}
