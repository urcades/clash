//! The weapon lab, slice 4: the test bench. A design is tried on still
//! targets in an arena of its own (a memory database, made for the test and
//! dropped after it): the clone standing on its post, bare or in a suit; a
//! stone block (the arena's floor); a wooden post (one of the plan's timber
//! posts). Each test is one blow of the design's template, at a strength and
//! a place, by the same code a fight uses (`strike::apply` for a body,
//! `stone::meet` for stone and timber). What it did to the target and to the
//! weapon is said as text; nothing outlives the test.
//!
//! The flail, slice 5: a flail's spun blow (`test body chest spun`): the
//! head swept through the target at the fastest a full spin gives the
//! striking body ([`crate::lab::flail_figures`]'s bound), its chain
//! straight out from it to the haft, by the line a fight sends for a
//! flail's head (`strike::apply_flail`, judged by `crate::flail`); on stone
//! or timber, the head met at that speed (`stone::meet`, attack `flail`).

use std::cell::RefCell;
use std::collections::BTreeMap;

use crate::anatomy;
use crate::schema::PartIx;
use crate::bodies::{CLONE, PLAYER, RIGHT};
use crate::items::Model;
use crate::pose::Pose;
use crate::schema::{Arena, BodyId, ItemVoxel};
use crate::strike::{Placement, Request, Sample, Target};
use fold3::schema::Db;

/// What a test may strike.
pub const TARGETS: [&str; 7] = ["body", "cloth", "mail", "light-plate", "heavy-plate", "stone", "post"];

/// Where on the body a test may strike: a name, the part, and the body
/// height (mm) of the row it crosses.
pub fn places() -> [(&'static str, PartIx, i32); 6] {
    use anatomy::*;
    let mid = |a: PartIx, b: PartIx| (body_pivot(a)[1] + body_pivot(b)[1]) / 2;
    [
        ("forearm", LOWER_LEFT_ARM, mid(LOWER_LEFT_ARM, LEFT_HAND)),
        ("upper-arm", UPPER_LEFT_ARM, mid(UPPER_LEFT_ARM, LOWER_LEFT_ARM)),
        ("chest", TORSO, 1310),
        ("belly", TORSO, 1080),
        ("thigh", LEFT_LEG, 700),
        ("neck", NECK, mid(NECK, HEAD)),
    ]
}

/// One test: which target, which of the template's attacks, where on a
/// body, a cut or a stab, and how strong (per mille of the default build's
/// muscle; on stone and timber, of the attack's usual speed).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Test {
    pub target: String,
    pub attack: String,
    pub place: String,
    /// "cut", "stab", or "" for the design's own (a stab for a point the
    /// game thrusts, else a cut); "spun" for a flail's head at full spin.
    pub way: String,
    pub strength_pm: i32,
}

impl Default for Test {
    fn default() -> Self {
        Test { target: "body".into(), attack: "heavy".into(), place: "chest".into(), way: String::new(), strength_pm: 1000 }
    }
}

/// The clone stands here, at rest, facing −z.
const AT: [i32; 3] = [0, 0, -1500];
const T0: u64 = 1_000_000;

thread_local! {
    /// The design under test, for `items::model` while the test runs on
    /// this thread.
    static UNDER_TEST: RefCell<Option<(String, &'static Model)>> = const { RefCell::new(None) };
    /// (The flail, slice 5) its head and chain, for `lab::flail_of`.
    static FLAIL_UNDER_TEST: RefCell<Option<(String, super::Flail)>> = const { RefCell::new(None) };
}

/// The head and chain of the design under test on this thread, if it is
/// `weapon` and a flail.
pub fn flail_under_test(weapon: &str) -> Option<super::Flail> {
    FLAIL_UNDER_TEST.with(|u| u.borrow().as_ref().filter(|(n, _)| n == weapon).map(|(_, f)| f.clone()))
}

/// The model of the design under test on this thread, if it is `weapon`.
pub fn model_under_test(weapon: &str) -> Option<&'static Model> {
    UNDER_TEST.with(|u| u.borrow().as_ref().filter(|(n, _)| n == weapon).map(|(_, m)| *m))
}

/// A model to test, kept for good: a design tested again (the same voxels)
/// reuses it, so trying a design over and over does not grow the server.
fn kept(model: &Model) -> &'static Model {
    static KEPT: std::sync::OnceLock<std::sync::Mutex<Vec<&'static Model>>> = std::sync::OnceLock::new();
    let mut kept = KEPT.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    if let Some(m) = kept.iter().find(|m| **m == model) {
        return m;
    }
    let m: &'static Model = Box::leak(Box::new(model.clone()));
    kept.push(m);
    m
}

/// Run one test of the design `text`: the report, as JSON (`lines`, the
/// text an agent reads; and the figures behind them).
pub fn run(text: &str, t: &Test) -> Result<paperdoll::Json, String> {
    let design = super::parse(text)?;
    let mut b = super::build(&design)?;
    // (under its own name unless that is a game weapon's: an old weapon's
    // starting point tests as itself)
    if crate::arms::seed_row(&b.name).is_some() {
        b.name = format!("lab:{}", b.name);
    }
    if !TARGETS.contains(&t.target.as_str()) {
        return Err(format!("no target {:?}: one of {}", t.target, TARGETS.join(", ")));
    }
    let spun = t.way == "spun";
    if spun && b.flail.is_none() {
        return Err("a spun blow is a flail's: this design has no head on a chain".into());
    }
    if !spun && !b.attacks.iter().any(|(a, _)| *a == t.attack) {
        let names: Vec<&str> = b.attacks.iter().map(|(a, _)| a.as_str()).collect();
        return Err(format!("the {} template has no attack {:?}: one of {}", b.template, t.attack, names.join(", ")));
    }
    if !["", "cut", "stab", "spun"].contains(&t.way.as_str()) {
        return Err(format!("{:?} is not cut or stab (or spun, a flail's)", t.way));
    }
    if !(100..=3000).contains(&t.strength_pm) {
        return Err(format!("strength {} is outside 100..=3000 per mille", t.strength_pm));
    }
    let mut model = b.model.clone();
    model.weapon = b.name.clone();
    let model = kept(&model);
    UNDER_TEST.with(|u| *u.borrow_mut() = Some((b.name.clone(), model)));
    FLAIL_UNDER_TEST.with(|u| *u.borrow_mut() = b.flail.clone().map(|f| (b.name.clone(), f)));
    let zones: Vec<String> = design.zones.iter().map(|z| z.name.clone()).collect();
    let out = test(&b, &zones, t);
    UNDER_TEST.with(|u| *u.borrow_mut() = None);
    FLAIL_UNDER_TEST.with(|u| *u.borrow_mut() = None);
    out
}

fn test(b: &super::Built, zones: &[String], t: &Test) -> Result<paperdoll::Json, String> {
    let e = |e: fold3::Error| e.to_string();
    let db = crate::schema::memory();
    crate::bodies::ensure_spawned(&db).map_err(e)?;
    crate::arms::seed(&db).map_err(e)?;
    db.write(|tx| super::write_rows(tx, b)).map_err(e)?;
    // (the clone's own sword and shield out of the way, so the blow meets
    // the body; the player holds the design)
    db.write(|tx| {
        for hand in [crate::bodies::LEFT, RIGHT] {
            if let Some(held) = tx.holds.get(&(CLONE, hand))? {
                crate::bodies::put_on_floor(tx, held, CLONE, 0, [0; 6])?;
            }
        }
        Ok(())
    })
    .map_err(e)?;
    crate::items::give(&db, PLAYER, RIGHT, &b.name, T0)?;
    let item = db.read(|r| r.holds.get(&(PLAYER, RIGHT))).map_err(e)?.ok_or("the design was not taken in hand")?;
    let before = db.read(|r| crate::items::voxels_of(r, item)).map_err(e)?;
    let stab = match t.way.as_str() {
        "stab" => true,
        "cut" | "spun" => false,
        _ => crate::force::is_thrust(&b.row, ""),
    };
    let mut lines = Vec::new();
    let mut figures = Vec::new();
    let spun = t.way == "spun";
    if spun && t.strength_pm != 1000 && matches!(t.target.as_str(), "stone" | "post") {
        return Err("a spun blow on stone or timber is at full strength".into());
    }
    lines.push(format!(
        "{} {} ({}) on {}{}, strength {}‰",
        b.name,
        if spun { crate::flail::ATTACK } else { t.attack.as_str() },
        if spun { "spun" } else if stab { "stab" } else { "cut" },
        t.target,
        if matches!(t.target.as_str(), "stone" | "post") { String::new() } else { format!(" at the {}", t.place) },
        t.strength_pm
    ));
    match t.target.as_str() {
        "stone" | "post" => on_block(&db, b, t, stab, &mut lines, &mut figures)?,
        _ => on_body(&db, b, t, stab, &mut lines, &mut figures)?,
    }
    let after = db.read(|r| crate::items::voxels_of(r, item)).map_err(e)?;
    wear(zones, &before, &after, &mut lines, &mut figures);
    use paperdoll::Json;
    let mut obj = vec![("lines".into(), Json::Arr(lines.into_iter().map(Json::Str).collect()))];
    obj.extend(figures.into_iter().map(|(k, v)| (k.to_string(), Json::Int(v))));
    Ok(Json::Obj(obj))
}

/// Where along the blade (mm from its base) the blow lands: the middle of
/// the first edged zone (a cut) or pointed one (a stab), else three
/// quarters of the way out.
fn landing_mm(b: &super::Built, stab: bool) -> i32 {
    let z = b.row.zones.iter().find(|z| if stab { z.pointed } else { z.contact == crate::schema::Contact::Edged });
    match z {
        Some(z) if stab => z.to_mm,
        Some(z) => (z.from_mm + z.to_mm) / 2,
        None => b.row.length_mm * 3 / 4,
    }
}

/// (The flail, slice 5) The fastest the player's body can spin the
/// design's head, m/s: the server's bound for it ([`crate::flail::Spec::most`]
/// at the player's might, one hand), what a full spin tends to.
fn spun_speed(db: &Db<Arena>, b: &super::Built) -> Result<f64, String> {
    let f = b.flail.as_ref().ok_or("no head on a chain")?;
    let density = |m: &str| crate::arms::seed_item_material(m).map(|m| m.density);
    let haft = crate::live::figures(&b.row, &density).ok_or("the haft is not live")?;
    let might = db.read(|r| crate::strike::might_of(r, PLAYER)).map_err(|e| e.to_string())?;
    Ok(crate::flail::Spec::of(f).most(&haft, might.push(b.row.hands.max(1))))
}

/// (The flail, slice 5) A spun head's line: the head's centres `heads`
/// (world mm), its chain straight out from each toward unit `back` (its
/// eye, then the chain's length to the fixing), the haft standing up to
/// that fixing; as `flailBlows` sends it.
fn spun_line(f: &super::Flail, heads: &[[f32; 3]], back: [f32; 3]) -> (Vec<Sample>, crate::flail::Claim) {
    let spec = crate::flail::Spec::of(f);
    let at = |h: [f32; 3], mm: f64| [0, 1, 2].map(|i| h[i] + back[i] * mm as f32);
    let n = spec.links;
    let mut path = Vec::new();
    let mut chains = Vec::new();
    for &h in heads {
        let chain: Vec<[f32; 3]> = (0..=n)
            .map(|i| at(h, spec.eye_mm + f64::from(spec.length_mm) * f64::from(n - i) / f64::from(n)))
            .collect();
        let fix = chain[0];
        path.push(Sample { base: [fix[0], fix[1] - 400.0, fix[2]], tip: fix });
        chains.push(chain);
    }
    (path, crate::flail::Claim { heads: heads.to_vec(), chains })
}

fn on_body(
    db: &Db<Arena>,
    b: &super::Built,
    t: &Test,
    stab: bool,
    lines: &mut Vec<String>,
    figures: &mut Vec<(&'static str, i64)>,
) -> Result<(), String> {
    let e = |e: fold3::Error| e.to_string();
    let Some(&(_, part, y_mm)) = places().iter().find(|(n, _, _)| *n == t.place) else {
        let names: Vec<&str> = places().iter().map(|(n, _, _)| *n).collect();
        return Err(format!("no place {:?}: one of {}", t.place, names.join(", ")));
    };
    let suit = match t.target.as_str() {
        "body" => 0,
        name => crate::armour::SUITS.iter().position(|s| *s == name).ok_or("no such suit")? as u8,
    };
    crate::armour::choose(db, CLONE, suit)?;
    if t.strength_pm != 1000 {
        let build = crate::build::Build { muscle: t.strength_pm, ..crate::build::DEFAULT };
        crate::build::set_body(db, PLAYER, &build)?;
    }
    let pose = Pose::rest(AT, 0);
    let placed = db.read(|r| crate::pose::place(r, CLONE, &pose)).map_err(e)?;
    let mine: Vec<_> = placed.iter().filter(|p| p.key.part == part).collect();
    let row_y = mine
        .iter()
        .map(|p| p.key.y)
        .min_by_key(|&y| (anatomy::body_pivot(part)[1] + 20 * i32::from(y) - y_mm).abs())
        .ok_or("that place has no voxels")?;
    let row: Vec<[f32; 3]> = mine.iter().filter(|p| p.key.y == row_y).map(|p| p.world_mm).collect();
    let lo = |i: usize| row.iter().map(|c| c[i]).fold(f32::INFINITY, f32::min);
    let hi = |i: usize| row.iter().map(|c| c[i]).fold(f32::NEG_INFINITY, f32::max);
    let (cx, y) = ((lo(0) + hi(0)) / 2.0, row[0][1]);
    // (the flail, slice 5: a spun head, swept through the row as a cut is,
    // at the fastest a full spin gives this body)
    let spun = match (t.way == "spun", &b.flail) {
        (true, Some(f)) => {
            let v = spun_speed(db, b)?;
            let torso = part == anatomy::TORSO || part == anatomy::NECK;
            let cz = (lo(2) + hi(2)) / 2.0;
            // (through the body along z, the chain out to the side; a limb
            // from its outer side along x, the chain toward the front)
            let (from, to, back) = if torso {
                ([cx, y, lo(2) - 40.0], [cx, y, hi(2) + 40.0], [1.0, 0.0, 0.0])
            } else if cx > AT[0] as f32 {
                ([hi(0) + 60.0, y, cz], [lo(0) - 10.0, y, cz], [0.0, 0.0, -1.0])
            } else {
                ([lo(0) - 60.0, y, cz], [hi(0) + 10.0, y, cz], [0.0, 0.0, -1.0])
            };
            let d = (0..3).map(|i| (to[i] - from[i]).powi(2)).sum::<f32>().sqrt();
            let n = 33;
            // (the span in whole ms, the steps made to the speed exactly)
            let span_ms = ((f64::from(d) / v).round() as i32).max(2);
            let step = (v * f64::from(span_ms) / (n - 1) as f64) as f32;
            let u: [f32; 3] = std::array::from_fn(|i| (to[i] - from[i]) / d.max(1.0));
            let heads: Vec<[f32; 3]> = (0..n).map(|k| std::array::from_fn(|i| from[i] + u[i] * step * k as f32)).collect();
            lines.push(format!("the head at {:.1} m/s, the fastest a full spin gives this body", v));
            figures.push(("head_mm_s", (v * 1000.0).round() as i64));
            Some((spun_line(f, &heads, back), span_ms))
        }
        _ => None,
    };
    let length = b.row.length_mm as f32;
    let at = landing_mm(b, stab) as f32;
    let n = 33;
    let path: Vec<Sample> = if stab {
        // the point driven in along +z from in front of the row (the clone
        // faces −z), from 100 mm out to 260 mm in; the blade along z
        let front = lo(2);
        (0..n)
            .map(|i| {
                let s = -100.0 + 360.0 * i as f32 / (n - 1) as f32;
                let tip = [cx, y, front + s];
                Sample { base: [cx, y, tip[2] - length], tip }
            })
            .collect()
    } else if part == anatomy::TORSO || part == anatomy::NECK {
        // the blade lying along x, its landing point at the row's middle,
        // swept along z from 40 mm in front of the row to 40 mm behind
        let (z0, z1) = (lo(2) - 40.0, hi(2) + 40.0);
        (0..n)
            .map(|i| {
                let z = z0 + (z1 - z0) * i as f32 / (n - 1) as f32;
                Sample { base: [cx + at, y, z], tip: [cx + at - length, y, z] }
            })
            .collect()
    } else {
        // a limb, from its outer side: the blade lying along z (its point
        // forward), its landing point at the row's middle, swept along x
        // from 60 mm outside the row to 10 mm past its inner edge, so the
        // body beside the limb is spared
        let cz = (lo(2) + hi(2)) / 2.0;
        let (x0, x1) = if cx > AT[0] as f32 { (hi(0) + 60.0, lo(0) - 10.0) } else { (lo(0) - 60.0, hi(0) + 10.0) };
        (0..n)
            .map(|i| {
                let x = x0 + (x1 - x0) * i as f32 / (n - 1) as f32;
                Sample { base: [x, y, cz + at], tip: [x, y, cz + at - length] }
            })
            .collect()
    };
    let span_ms = b.attacks.iter().find(|(a, _)| *a == t.attack).map_or(200, |(_, a)| a.active_ms.max(1));
    let req = Request {
        attacker: PLAYER,
        weapon: b.name.clone(),
        attack: t.attack.clone(),
        variant: if stab { "stab" } else { "sweep" }.into(),
        speed_mm_s: 0,
        charge_pm: 1000,
        span_ms,
        path,
        targets: vec![Target { body: CLONE, at: Placement::Posed(pose) }],
        weapons: Vec::new(),
        hand: None,
    };
    let armour = |db: &Db<Arena>| -> Result<(usize, usize), String> {
        db.read(|r| -> fold3::Result<(usize, usize)> {
            let (mut n, mut w) = (0, 0);
            for row in r.items.iter() {
                let (id, i) = row?;
                if matches!(i.at, crate::schema::Place::Armour { body: CLONE, .. }) {
                    let v = crate::items::voxels_of(r, id)?;
                    n += v.len();
                    w += v.iter().filter(|v| v.mark > 0 || v.state > 0).count();
                }
            }
            Ok((n, w))
        })
        .map_err(e)
    };
    let (a0, _) = armour(db)?;
    let s = match spun {
        Some(((path, claim), span_ms)) => {
            let req = Request {
                attack: crate::flail::ATTACK.into(),
                variant: crate::flail::VARIANT.into(),
                charge_pm: 0,
                span_ms,
                path,
                ..req
            };
            crate::strike::apply_flail(db, &req, &claim, &crate::strike::Winds::full(), T0)?
        }
        None => crate::strike::apply(db, &req, T0, 1000)?,
    };
    let (a1, marked) = armour(db)?;
    let name = |p: PartIx| anatomy::PARTS.get(usize::from(p)).map_or("?", |p| p.id);
    if s.reached.is_empty() && s.removed == 0 && s.crushed == 0 {
        lines.push("the blow did not reach the body".into());
    }
    if suit != 0 {
        lines.push(format!(
            "armour ({}): {} voxels cut or knocked away, {} marked or dented",
            t.target,
            a0.saturating_sub(a1),
            marked
        ));
    }
    lines.push(format!(
        "body: {} voxels cut away, {} crushed; force {} ({} absorbed); {}",
        s.removed,
        s.crushed,
        s.momentum,
        s.absorbed,
        if s.removed + s.crushed == 0 {
            "no flesh reached".to_string()
        } else if s.stopped_pm < 0 {
            "the blow went through".to_string()
        } else {
            format!("stopped {}‰ of the way through its swing", s.stopped_pm)
        }
    ));
    let mut wounds: Vec<(bool, crate::schema::Wound)> =
        db.read(|r| crate::wounds::of(r, CLONE)).map_err(e)?.into_values().map(|w| (false, w)).collect();
    for piece in &s.pieces {
        if let Ok(w) = db.read(|r| crate::wounds::of(r, *piece)) {
            wounds.extend(w.into_values().map(|w| (true, w)));
        }
    }
    for (on_piece, w) in &wounds {
        let class = match w.class {
            crate::wounds::DRIP => "drips",
            crate::wounds::SPURT => "spurts",
            _ => "sprays",
        };
        lines.push(format!(
            "wound on the {}{}: {} voxels open, {class}{}{}",
            name(w.part),
            if *on_piece { " (the piece cut off)" } else { "" },
            w.size,
            if w.artery { ", an artery" } else { "" },
            if w.severed { ", severed" } else { "" }
        ));
    }
    let breaks: Vec<((BodyId, PartIx, u8), crate::schema::Break)> = db
        .read(|r| r.breaks.iter().collect::<fold3::Result<Vec<_>>>())
        .map_err(e)?;
    for ((_, part, _), br) in &breaks {
        lines.push(format!("bone broken in the {} (level {})", name(*part), br.level));
    }
    if s.pieces.iter().any(|p| db.read(|r| r.pieces.get(p)).ok().flatten().is_some_and(|p| p.kind == crate::schema::Kind::Piece)) {
        lines.push("a piece came off".into());
    }
    figures.extend([
        ("armour_gone", (a0.saturating_sub(a1)) as i64),
        ("armour_marked", marked as i64),
        ("removed", i64::from(s.removed)),
        ("crushed", i64::from(s.crushed)),
        ("force", i64::from(s.momentum)),
        ("absorbed", i64::from(s.absorbed)),
        ("stopped_pm", i64::from(s.stopped_pm)),
        ("wounds", wounds.len() as i64),
        ("breaks", breaks.len() as i64),
    ]);
    Ok(())
}

/// Usual blade speeds where it meets stone or timber, mm/s.
fn speed_mm_s(attack: &str, stab: bool) -> i32 {
    if stab {
        6_000
    } else if attack.starts_with("heavy") {
        12_000
    } else {
        8_000
    }
}

/// The first of the plan's blocks of timber (a post of the gallery).
fn post() -> Option<u32> {
    let p = crate::place::get();
    let timber = p.plan.materials.iter().position(|m| m.name == "timber")? as i32;
    (0..p.blocks.len() as u32).find(|&id| p.block(id).is_some_and(|k| k[6] == timber))
}

fn on_block(
    db: &Db<Arena>,
    b: &super::Built,
    t: &Test,
    stab: bool,
    lines: &mut Vec<String>,
    figures: &mut Vec<(&'static str, i64)>,
) -> Result<(), String> {
    let block = if t.target == "post" { Some(post().ok_or("the arena has no timber post")?) } else { None };
    let length = b.row.length_mm.max(1);
    // (the flail, slice 5: a spun head met at the fastest a full spin gives)
    let spun = if t.way == "spun" { Some(spun_speed(db, b)?) } else { None };
    if let Some(v) = spun {
        lines.push(format!("the head at {:.1} m/s, the fastest a full spin gives this body", v));
    }
    let m = crate::stone::Meeting {
        body: PLAYER,
        hand: RIGHT,
        attack: Some(if spun.is_some() { crate::flail::ATTACK.to_string() } else { t.attack.clone() }),
        along_pm: if spun.is_some() { 1000 } else { landing_mm(b, stab) * 1000 / length },
        axis_cos_pm: if stab { 1000 } else { 0 },
        speed_mm_s: match spun {
            Some(v) => (v * 1000.0).round() as i32,
            None => speed_mm_s(&t.attack, stab) * t.strength_pm / 1000,
        },
        // a side of the block (a post stands; the floor is met on its top)
        surface: if block.is_some() { 3 } else { 0 },
        block,
    };
    let hit = crate::stone::meet(db, &m, None, T0)?;
    if block.is_some() {
        lines.push(format!(
            "timber post: {}",
            if hit.now == hit.was {
                "unmarked".to_string()
            } else {
                format!("taken from level {} to {}{}", hit.was, hit.now, if hit.pieces.is_empty() { "" } else { ", and something fell" })
            }
        ));
        figures.extend([("post_was", i64::from(hit.was)), ("post_now", i64::from(hit.now))]);
    } else {
        lines.push("stone: unmarked (stone takes nothing from a weapon)".into());
    }
    figures.push(("speed_mm_s", i64::from(m.speed_mm_s)));
    Ok(())
}

/// The weapon's own wear: voxels marked, voxels gone, by zone.
fn wear(zones: &[String], before: &[ItemVoxel], after: &[ItemVoxel], lines: &mut Vec<String>, figures: &mut Vec<(&'static str, i64)>) {
    let key = |v: &ItemVoxel| (v.x, v.y, v.z);
    let now: BTreeMap<_, _> = after.iter().map(|v| (key(v), v)).collect();
    let zone_name = |z: u8| zones.get(usize::from(z)).map_or("its unzoned voxels".to_string(), |n| format!("the {n}"));
    let mut by_zone: BTreeMap<u8, (usize, usize, u8)> = BTreeMap::new();
    for v in before {
        let e = by_zone.entry(v.zone).or_default();
        match now.get(&key(v)) {
            None => e.0 += 1,
            Some(n) if n.mark > v.mark || n.state > v.state => {
                e.1 += 1;
                e.2 = e.2.max(n.mark);
            }
            Some(_) => {}
        }
    }
    let (mut gone, mut marked) = (0, 0);
    for (z, (g, m, deepest)) in &by_zone {
        gone += g;
        marked += m;
        if g + m > 0 {
            lines.push(format!("weapon, {}: {g} voxels chipped off, {m} nicked or bent (deepest mark {deepest})", zone_name(*z)));
        }
    }
    if gone + marked == 0 {
        lines.push("weapon: unmarked".into());
    }
    figures.extend([("weapon_gone", gone as i64), ("weapon_marked", marked as i64)]);
}
