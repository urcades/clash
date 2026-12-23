//! Place (game/client/place.js): the plan read and built into blocks.
//! Line for line with the page (and so with game/src/place.rs: both pin
//! the same digest). The queries the core already has (near, hits,
//! groundAt) are the core's [`clash_core::place::Place`]; the built place
//! keeps that mirror as its own blocks, levels and doors.

use clash_core::place::Place as Core;
use std::collections::HashMap;

pub const Q: i64 = 25;
pub const GONE: u8 = 4;
pub const COL: i64 = 1000;
pub const CLASSES: [&str; 3] = ["earth", "stone", "timber"];
// Material indices follow game/client/place.js, including the Mausoleum's wax.
pub const PATTERNS: [&str; 18] = ["grass", "earth", "flag", "cobble", "ashlar", "rock", "grain", "ice", "iron", "rope", "cloth", "coal", "water", "megalith", "brick", "tile", "bands", "glow"];
pub const MECH_KINDS: [&str; 4] = ["turn", "slide", "hinge", "swing"];
pub const USE_ACTIONS: [&str; 9] = ["sluice", "lift", "drop", "wind", "door", "push", "bell", "terminal", "ammo"];

fn dirs(d: &str) -> Option<(usize, i64)> {
    match d {
        "px" => Some((0, 1)),
        "nx" => Some((0, -1)),
        "pz" => Some((2, 1)),
        "nz" => Some((2, -1)),
        _ => None,
    }
}

#[inline]
fn floor_div(a: i64, b: i64) -> i64 {
    a.div_euclid(b) - if b < 0 && a.rem_euclid(b) != 0 { 1 } else { 0 }
}

/// The plan's hash (u32): the same in place.rs.
pub fn hash(i: i64, j: i64, seed: i64) -> u32 {
    let mut h = seed as i32;
    h ^= (i as i32).wrapping_mul(0x9e3779b1_u32 as i32);
    h = (h ^ ((h as u32) >> 16) as i32).wrapping_mul(0x85ebca6b_u32 as i32);
    h ^= (j as i32).wrapping_mul(0xc2b2ae35_u32 as i32);
    h = (h ^ ((h as u32) >> 13) as i32).wrapping_mul(0x27d4eb2f);
    h ^= ((h as u32) >> 16) as i32;
    h as u32
}

/// Value noise of ±amp on a `lattice` grid from (x0, z0), at (x, z): mm.
pub fn noise(x: i64, z: i64, x0: i64, z0: i64, lattice: i64, amp: i64, seed: i64) -> i64 {
    let l = lattice;
    let (gx, gz) = (floor_div(x - x0, l), floor_div(z - z0, l));
    let (rx, rz, span) = (x - x0 - gx * l, z - z0 - gz * l, 2 * amp + 1);
    let v = |i: i64, j: i64| i64::from(hash(i, j, seed)) % span - amp;
    let num = v(gx, gz) * (l - rx) * (l - rz) + v(gx + 1, gz) * rx * (l - rz) + v(gx, gz + 1) * (l - rx) * rz + v(gx + 1, gz + 1) * rx * rz;
    floor_div(num, l * l)
}

/// [lo, hi) cut into blocks of `size` from lo; `shift`: the first half a block.
pub fn tile(lo: i64, hi: i64, size: i64, shift: bool) -> Vec<[i64; 2]> {
    let mut out = Vec::new();
    let mut p = lo;
    let mut next = lo + if shift { floor_div(size, 2) } else { size };
    while p < hi {
        let q = next.min(hi);
        if q > p {
            out.push([p, q]);
        }
        p = q;
        next = p + size;
    }
    out
}

#[derive(Debug, Clone)]
pub struct Material {
    pub name: String,
    pub cls: String,
    pub pattern: String,
    pub pattern_index: usize,
    pub rgb: [i64; 3],
    pub vary: i64,
    pub density: i64,
}

#[derive(Debug, Clone)]
pub struct Ground {
    pub cell: i64,
    pub bottom: i64,
    pub lattice: i64,
    pub amp: i64,
    pub seed: i64,
    pub material: usize,
    pub material2: usize,
    pub patch: i64,
    pub share2: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Box,
    Grid,
    Stair,
}

#[derive(Debug, Clone)]
pub struct Part {
    pub kind: Kind,
    pub name: String,
    pub material: usize,
    pub bx: [i64; 6],
    pub block: [i64; 3],
    pub bond: i64,
    pub cut: bool,
    pub ceiling: bool,
    pub pitch: [i64; 2],
    pub dir: String,
    pub steps: i64,
    pub rise: i64,
    pub thick: i64,
}

#[derive(Debug, Clone)]
pub struct Matter {
    pub edge: i64,
    pub blow: i64,
    pub point: i64,
    pub wear_pm: i64,
    pub most: i64,
    pub bite: f64,
}

#[derive(Debug, Clone)]
pub struct Basin {
    pub name: String,
    pub at: [i64; 4],
    pub bottom: i64,
    pub level: i64,
    pub brim: i64,
    pub shut: i64,
}

#[derive(Debug, Clone)]
pub struct Area {
    pub name: String,
    pub at: [i64; 4],
    /// a catch's point; a flow's direction
    pub to: [i64; 2],
    pub speed: i64,
}

#[derive(Debug, Clone)]
pub struct Burn {
    pub catch: i64,
    pub heat: i64,
    pub burn_ms: i64,
    pub leaves: i64,
    pub smoke: i64,
}

#[derive(Debug, Clone)]
pub struct Room {
    pub name: String,
    pub bx: [i64; 6],
    pub vent: i64,
    pub up_name: String,
    pub up: Option<usize>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Driver {
    Own,
    Water,
    Mech(usize),
}

#[derive(Debug, Clone)]
pub struct Mech {
    pub name: String,
    pub kind: String,
    pub parts: Vec<String>,
    pub pivot: [i64; 3],
    pub axis: usize,
    pub lo: i64,
    pub hi: i64,
    pub start: i64,
    pub driver_name: String,
    pub driver: Driver,
    pub ratio: i64,
}

#[derive(Debug, Clone)]
pub struct Use {
    pub thing: String,
    pub action: String,
    pub target_name: String,
    pub target: usize,
}

#[derive(Debug, Clone)]
pub struct Hold {
    pub mech_name: String,
    pub mech: usize,
    pub part: String,
}

#[derive(Debug, Clone)]
pub struct Plate {
    pub part: String,
    pub target_names: Vec<String>,
    pub targets: Vec<usize>,
}

#[derive(Debug, Clone, Default)]
pub struct Plan {
    pub version: Option<i64>,
    pub field: Option<[i64; 6]>,
    pub materials: Vec<Material>,
    pub ground: Option<Ground>,
    pub flats: Vec<[i64; 6]>,
    pub dips: Vec<[i64; 6]>,
    pub parts: Vec<Part>,
    /// in the order first set (a Map), each [x y z yaw_mrad]
    pub anchors: Vec<(String, [i64; 4])>,
    pub matter: HashMap<usize, Matter>,
    pub basins: Vec<Basin>,
    pub flows: Vec<Area>,
    pub grates: Vec<Area>,
    pub catches: Vec<Area>,
    pub burn: HashMap<usize, Burn>,
    pub rooms: Vec<Room>,
    pub lit: Vec<String>,
    /// (The yard's weeds) materials drawn but not in the way (`soft`).
    pub soft: Vec<usize>,
    pub mechs: Vec<Mech>,
    pub uses: Vec<Use>,
    pub holds: Vec<Hold>,
    pub plates: Vec<Plate>,
}

/// A word as JS's Number() reads it, if a whole number.
fn int_of(w: &str) -> Option<i64> {
    let t = w.trim();
    let v: f64 = if t.is_empty() {
        0.0
    } else if let Some(h) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        i64::from_str_radix(h, 16).ok()? as f64
    } else {
        t.parse().ok()?
    };
    (v.is_finite() && v.fract() == 0.0).then_some(v as i64)
}

pub fn parse(text: &str) -> Result<Plan, String> {
    let mut plan = Plan::default();
    let mut by_name: HashMap<String, usize> = HashMap::new();
    for (n, raw) in text.split('\n').enumerate() {
        let line = match raw.find('#') {
            Some(k) => &raw[..k],
            None => raw,
        }
        .trim();
        if line.is_empty() {
            continue;
        }
        let w: Vec<&str> = line.split_whitespace().collect();
        let bad = |why: String| -> Result<Plan, String> { Err(format!("place line {}: {}", n + 1, why)) };
        macro_rules! bad {
            ($($t:tt)*) => { return bad(format!($($t)*)) };
        }
        macro_rules! ints {
            ($from:expr, $k:expr) => {{
                let (from, k): (usize, usize) = ($from, $k);
                let out: Vec<Option<i64>> = w.iter().skip(from).take(k).map(|s| int_of(s)).collect();
                if out.len() != k || out.iter().any(|v| v.is_none()) {
                    bad!("{} wants {} integers from word {}", w[0], k, from + 1);
                }
                out.into_iter().map(|v| v.unwrap()).collect::<Vec<i64>>()
            }};
        }
        macro_rules! mat {
            ($name:expr) => {{
                let name: &str = $name;
                match by_name.get(name) {
                    Some(&m) => m,
                    None => bad!("no material {}", name),
                }
            }};
        }
        let six = |v: &[i64]| [v[0], v[1], v[2], v[3], v[4], v[5]];
        match w[0] {
            "plan" => plan.version = Some(ints!(1, 1)[0]),
            "field" => plan.field = Some(six(&ints!(1, 6))),
            "material" => {
                if w.len() != 9 {
                    bad!("material <name> <class> <pattern> <r> <g> <b> <vary> <density>");
                }
                let cls = CLASSES.iter().position(|c| *c == w[2]);
                let pat = PATTERNS.iter().position(|c| *c == w[3]);
                let Some(_) = cls else { bad!("class {}", w[2]) };
                let Some(pat) = pat else { bad!("pattern {}", w[3]) };
                let v = ints!(4, 5);
                by_name.insert(w[1].to_string(), plan.materials.len());
                plan.materials.push(Material { name: w[1].into(), cls: w[2].into(), pattern: w[3].into(), pattern_index: pat, rgb: [v[0], v[1], v[2]], vary: v[3], density: v[4] });
            }
            "ground" => {
                if w.len() != 10 {
                    bad!("ground <cell> <bottom> <lattice> <amp> <seed> <material> <material2> <patch> <share2>");
                }
                let v = ints!(1, 5);
                let p = ints!(8, 2);
                let (m1, m2) = (mat!(w[6]), mat!(w[7]));
                plan.ground = Some(Ground { cell: v[0], bottom: v[1], lattice: v[2], amp: v[3], seed: v[4], material: m1, material2: m2, patch: p[0], share2: p[1] });
            }
            // (the yard, worn) paint only: drawn by the page, nothing to a bot
            "wear" => {
                ints!(1, 4);
            }
            "flat" => plan.flats.push(six(&ints!(1, 6))),
            "dip" => plan.dips.push(six(&ints!(1, 6))),
            "box" => {
                if w.len() != 14 {
                    bad!("box <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <bx> <by> <bz> <bond> <cut>");
                }
                let v = ints!(3, 11);
                let (x0, y0, z0, x1, y1, z1, bx, by, bz, bond, cut) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10]);
                if !(x1 > x0 && y1 > y0 && z1 > z0 && bx > 0 && by > 0 && bz > 0) {
                    bad!("an empty box or block");
                }
                let m = mat!(w[2]);
                plan.parts.push(Part { kind: Kind::Box, name: w[1].into(), material: m, bx: [x0, y0, z0, x1, y1, z1], block: [bx, by, bz], bond, cut: cut != 0, ceiling: cut == 2, pitch: [0, 0], dir: String::new(), steps: 0, rise: 0, thick: 0 });
            }
            "grid" => {
                if w.len() != 14 {
                    bad!("grid <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <px> <pz> <bx> <by> <bz>");
                }
                let v = ints!(3, 11);
                let (x0, y0, z0, x1, y1, z1, px, pz, bx, by, bz) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10]);
                if !(x1 > x0 && y1 > y0 && z1 > z0 && px > 0 && pz > 0 && bx > 0 && by > 0 && bz > 0) {
                    bad!("an empty grid, pitch or block");
                }
                let m = mat!(w[2]);
                plan.parts.push(Part { kind: Kind::Grid, name: w[1].into(), material: m, bx: [x0, y0, z0, x1, y1, z1], block: [bx, by, bz], bond: 0, cut: false, ceiling: false, pitch: [px, pz], dir: String::new(), steps: 0, rise: 0, thick: 0 });
            }
            "basin" => {
                if w.len() != 9 {
                    bad!("basin <name> <x0> <z0> <x1> <z1> <bottom> <level> <brim>");
                }
                let v = ints!(2, 7);
                let (x0, z0, x1, z1, bottom, level, brim) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6]);
                if !(x1 > x0 && z1 > z0 && bottom <= level && level <= brim) {
                    bad!("a basin's footprint, and its bottom <= level <= brim");
                }
                plan.basins.push(Basin { name: w[1].into(), at: [x0, z0, x1, z1], bottom, level, brim, shut: level });
            }
            "fill" => {
                if w.len() != 3 {
                    bad!("fill <basin> <level>");
                }
                let level = ints!(2, 1)[0];
                let Some(basin) = plan.basins.iter_mut().find(|x| x.name == w[1]) else { bad!("no basin {}", w[1]) };
                if !(basin.bottom <= level && level <= basin.brim) {
                    bad!("a fill's level between its basin's bottom and brim");
                }
                basin.shut = level;
            }
            "grate" => {
                if w.len() != 6 {
                    bad!("grate <name> <x0> <z0> <x1> <z1>");
                }
                let v = ints!(2, 4);
                if !(v[2] > v[0] && v[3] > v[1]) {
                    bad!("a grate's footprint");
                }
                plan.grates.push(Area { name: w[1].into(), at: [v[0], v[1], v[2], v[3]], to: [0, 0], speed: 0 });
            }
            // (the yard's ladders) a volume a body climbs: the page's
            // movement's; the bots don't climb yet
            "climb" => {
                if w.len() != 8 {
                    bad!("climb <name> <x0> <y0> <z0> <x1> <y1> <z1>");
                }
                ints!(2, 6);
            }
            "catch" => {
                if w.len() != 8 {
                    bad!("catch <name> <x0> <z0> <x1> <z1> <x> <z>");
                }
                let v = ints!(2, 6);
                let (x0, z0, x1, z1, x, z) = (v[0], v[1], v[2], v[3], v[4], v[5]);
                if !(x1 > x0 && z1 > z0 && x >= x0 && x < x1 && z >= z0 && z < z1) {
                    bad!("a catch's footprint, its point inside it");
                }
                plan.catches.push(Area { name: w[1].into(), at: [x0, z0, x1, z1], to: [x, z], speed: 0 });
            }
            "flow" => {
                if w.len() != 9 {
                    bad!("flow <name> <x0> <z0> <x1> <z1> <dx> <dz> <speed_mm_s>");
                }
                let v = ints!(2, 7);
                if !(v[2] > v[0] && v[3] > v[1] && v[6] >= 0) {
                    bad!("a flow's footprint, and its speed 0 or more");
                }
                plan.flows.push(Area { name: w[1].into(), at: [v[0], v[1], v[2], v[3]], to: [v[4], v[5]], speed: v[6] });
            }
            "stair" => {
                if w.len() != 16 {
                    bad!("stair <name> <material> <x0> <y0> <z0> <x1> <z1> <dir> <steps> <rise> <thick> <bx> <by> <bz> <cut>");
                }
                let v = ints!(3, 5);
                let (x0, y0, z0, x1, z1) = (v[0], v[1], v[2], v[3], v[4]);
                let Some((axis, _)) = dirs(w[8]) else { bad!("direction {}", w[8]) };
                let s = ints!(9, 7);
                let (steps, rise, thick, bx, by, bz, cut) = (s[0], s[1], s[2], s[3], s[4], s[5], s[6]);
                let span = if axis == 0 { x1 - x0 } else { z1 - z0 };
                if !(steps > 0 && span % steps == 0 && rise > 0 && x1 > x0 && z1 > z0) {
                    bad!("the steps must divide the footprint");
                }
                let m = mat!(w[2]);
                plan.parts.push(Part { kind: Kind::Stair, name: w[1].into(), material: m, bx: [x0, y0, z0, x1, y0 + steps * rise, z1], block: [bx, by, bz], bond: 0, cut: cut != 0, ceiling: false, pitch: [0, 0], dir: w[8].into(), steps, rise, thick });
            }
            "anchor" => {
                let v = ints!(2, 4);
                let a = [v[0], v[1], v[2], v[3]];
                match plan.anchors.iter_mut().find(|(k, _)| k == w[1]) {
                    Some(e) => e.1 = a,
                    None => plan.anchors.push((w[1].to_string(), a)),
                }
            }
            "matter" => {
                if w.len() != 8 {
                    bad!("matter <material> <edge> <blow> <point> <wear_pm> <most> <bite_mm_s>");
                }
                let m = mat!(w[1]);
                let v = ints!(2, 6);
                if !v.iter().all(|&x| x >= 0) || v[4] > i64::from(GONE) {
                    bad!("a matter row's numbers are 0 or more, its most at most 4");
                }
                plan.matter.insert(m, Matter { edge: v[0], blow: v[1], point: v[2], wear_pm: v[3], most: v[4], bite: v[5] as f64 / 1000.0 });
            }
            "burn" => {
                if w.len() != 7 {
                    bad!("burn <material> <catch> <heat> <burn_ms> <leaves> <smoke>");
                }
                let m = mat!(w[1]);
                let v = ints!(2, 5);
                if !v.iter().all(|&x| x >= 0) || v[0] == 0 || v[3] >= i64::from(GONE) {
                    bad!("a burn row's numbers are 0 or more, its catch more than 0, its leaves under 4");
                }
                plan.burn.insert(m, Burn { catch: v[0], heat: v[1], burn_ms: v[2], leaves: v[3], smoke: v[4] });
            }
            "room" => {
                if w.len() != 10 {
                    bad!("room <name> <x0> <y0> <z0> <x1> <y1> <z1> <vent_pm> <up>");
                }
                let v = ints!(2, 7);
                if !(v[3] > v[0] && v[4] > v[1] && v[5] > v[2] && v[6] >= 0 && v[6] <= 1000) {
                    bad!("a room's box, and its vent 0..1000");
                }
                plan.rooms.push(Room { name: w[1].into(), bx: six(&v), vent: v[6], up_name: w[9].into(), up: None });
            }
            "lit" => {
                if w.len() != 2 {
                    bad!("lit <part>");
                }
                plan.lit.push(w[1].into());
            }
            "soft" => {
                if w.len() != 2 {
                    bad!("soft <material>");
                }
                plan.soft.push(mat!(w[1]));
            }
            "mech" => {
                if w.len() != 13 {
                    bad!("mech <name> <kind> <parts> <px> <py> <pz> <axis> <lo> <hi> <start> <driver> <ratio_pm>");
                }
                if !MECH_KINDS.contains(&w[2]) {
                    bad!("kind {}", w[2]);
                }
                let Some(axis) = ["x", "y", "z"].iter().position(|a| *a == w[7]) else { bad!("axis {}", w[7]) };
                let pivot = ints!(4, 3);
                let l = ints!(8, 3);
                let ratio = ints!(12, 1)[0];
                if l[0] > l[1] && w[2] != "hinge" {
                    bad!("a mech's lo at most its hi");
                }
                plan.mechs.push(Mech { name: w[1].into(), kind: w[2].into(), parts: w[3].split(',').map(String::from).collect(), pivot: [pivot[0], pivot[1], pivot[2]], axis, lo: l[0], hi: l[1], start: l[2], driver_name: w[11].into(), driver: Driver::Own, ratio });
            }
            "use" => {
                if w.len() != 4 {
                    bad!("use <thing> <action> <target>");
                }
                if !USE_ACTIONS.contains(&w[2]) {
                    bad!("action {}", w[2]);
                }
                plan.uses.push(Use { thing: w[1].into(), action: w[2].into(), target_name: w[3].into(), target: 0 });
            }
            "hold" => {
                if w.len() != 3 {
                    bad!("hold <mechanism> <part>");
                }
                plan.holds.push(Hold { mech_name: w[1].into(), mech: 0, part: w[2].into() });
            }
            "plate" => {
                if w.len() != 3 {
                    bad!("plate <part> <targets>");
                }
                plan.plates.push(Plate { part: w[1].into(), target_names: w[2].split(',').map(String::from).collect(), targets: Vec::new() });
            }
            other => bad!("unknown line {}", other),
        }
    }
    if plan.version.is_none() || plan.field.is_none() || plan.ground.is_none() || plan.materials.is_empty() {
        return Err("place: a plan needs plan, field, material and ground lines".into());
    }
    let names: Vec<String> = plan.rooms.iter().map(|r| r.name.clone()).collect();
    for r in plan.rooms.iter_mut() {
        if r.up_name == "-" {
            continue;
        }
        r.up = names.iter().position(|o| *o == r.up_name);
        if r.up.is_none() {
            return Err(format!("place: room {}: no room {}", r.name, r.up_name));
        }
    }
    let mechs: Vec<String> = plan.mechs.iter().map(|m| m.name.clone()).collect();
    let mech_index = |name: &str| mechs.iter().position(|m| m == name).ok_or_else(|| format!("place: no mechanism {name}"));
    for m in plan.mechs.iter_mut() {
        m.driver = match m.driver_name.as_str() {
            "-" => Driver::Own,
            "water" => Driver::Water,
            d => Driver::Mech(mech_index(d)?),
        };
    }
    for u in plan.uses.iter_mut() {
        u.target = mech_index(&u.target_name)?;
    }
    for h in plan.holds.iter_mut() {
        h.mech = mech_index(&h.mech_name)?;
    }
    for p in plan.plates.iter_mut() {
        p.targets = p.target_names.iter().map(|n| mech_index(n)).collect::<Result<_, _>>()?;
    }
    Ok(plan)
}

/// A part's boxes: a box itself, a stair's steps (each [x0 y0 z0 x1 y1 z1]).
pub fn boxes_of(part: &Part) -> Vec<[i64; 6]> {
    match part.kind {
        Kind::Box => vec![part.bx],
        Kind::Grid => {
            let [x0, y0, z0, x1, y1, z1] = part.bx;
            let [px, pz] = part.pitch;
            let (bx, bz) = (part.block[0], part.block[2]);
            let mut out = Vec::new();
            let mut za = z0;
            while za < z1 {
                let mut xa = x0;
                while xa < x1 {
                    out.push([xa, y0, za, (xa + bx).min(x1), y1, (za + bz).min(z1)]);
                    xa += px;
                }
                za += pz;
            }
            out
        }
        Kind::Stair => {
            let [x0, y0, z0, x1, _, z1] = part.bx;
            let (axis, sign) = dirs(&part.dir).unwrap();
            let (lo, hi) = if axis == 0 { (x0, x1) } else { (z0, z1) };
            let len = (hi - lo) / part.steps;
            (0..part.steps)
                .map(|i| {
                    let a = if sign > 0 { lo + i * len } else { hi - (i + 1) * len };
                    let b = a + len;
                    let top = y0 + part.rise * (i + 1);
                    let bottom = if part.thick > 0 { y0.max(top - part.thick) } else { y0 };
                    if axis == 0 { [a, bottom, z0, b, top, z1] } else { [x0, bottom, a, x1, top, b] }
                })
                .collect()
        }
    }
}

/// The place built: the plan's blocks, the core's mirror (blocks, levels,
/// doors and the index the queries read) and what the page keeps beside.
pub struct Built {
    pub plan: Plan,
    pub core: Core,
    pub count: usize,
    pub ground_count: usize,
    pub owner: Vec<i32>,
    /// each part box and its part
    pub boxes: Vec<([i64; 6], usize)>,
    pub digest: u32,
    pub ground_cell: Vec<i32>,
    pub heights: Vec<Option<i64>>,
    pub ground_bottom: i64,
    pub half: f64,
    pub z_more: f64,
    pub anchors: Vec<(String, [i64; 4])>,
    /// the keep's window nests and its stairs' landings (`vantage`)
    pub marks: super::vantage::Marks,
    pub drop: Vec<i32>,
    pub orig: Option<Vec<i32>>,
    pub mech_of: Vec<i16>,
    pub mech_blocks: Vec<Vec<usize>>,
    pub use_blocks: Vec<Vec<usize>>,
    pub hold_blocks: Vec<Vec<usize>>,
    pub plate_blocks: Vec<Vec<usize>>,
    pub raised: Vec<i32>,
    pub mech_loose: Vec<u8>,
    pub changed_ids: std::collections::BTreeSet<usize>,
}

/// (hazards, slice 4) Whether hinge `m` at `pose` (mrad) is open: past half way from lo.
pub fn hinge_open(m: &Mech, pose: f64) -> bool {
    (pose - m.lo as f64).abs() * 2.0 > ((m.hi - m.lo) as f64).abs()
}

pub fn build(plan: Plan) -> Result<Built, String> {
    let [fx0, _, fz0, fx1, _, fz1] = plan.field.unwrap();
    let g = plan.ground.clone().unwrap();
    let cell = g.cell;
    if (fx1 - fx0) % cell != 0 || (fz1 - fz0) % cell != 0 {
        return Err("place: the field must be whole ground cells".into());
    }
    let (gw, gd) = ((fx1 - fx0) / cell, (fz1 - fz0) / cell);
    let cuts: Vec<[i64; 6]> = plan.parts.iter().filter(|p| p.cut).map(|p| p.bx).collect();
    let mut list: Vec<i32> = Vec::new();
    let mut owner: Vec<i32> = Vec::new();
    let mut boxes: Vec<([i64; 6], usize)> = Vec::new();
    let mut ground_cell: Vec<i32> = Vec::new();
    let push = |list: &mut Vec<i32>, owner: &mut Vec<i32>, b: [i64; 7], bx: i32| {
        list.extend(b.iter().map(|&v| v as i32));
        owner.push(bx);
    };
    let mut heights: Vec<Option<i64>> = vec![None; (gw * gd) as usize];
    let mut ground_index: Vec<i32> = vec![-1; (gw * gd) as usize];
    for j in 0..gd {
        for i in 0..gw {
            let (cx, cz) = (fx0 + i * cell + cell / 2, fz0 + j * cell + cell / 2);
            if cuts.iter().any(|b| cx >= b[0] && cx < b[3] && cz >= b[2] && cz < b[5]) {
                continue;
            }
            let mut h = noise(cx, cz, fx0, fz0, g.lattice, g.amp, g.seed);
            let dist = |f: &[i64; 6]| (f[0] - cx).max(0).max(cx - f[2]).max((f[1] - cz).max(0).max(cz - f[3]));
            for f in &plan.flats {
                let t = dist(f).min(f[5]);
                h = floor_div(f[4] * (f[5] - t) + h * t, f[5]);
            }
            for f in &plan.dips {
                let t = dist(f).min(f[5]);
                h -= floor_div(f[4] * (f[5] - t), f[5]);
            }
            h = floor_div(h, Q) * Q;
            let patch = noise(cx, cz, fx0, fz0, g.patch, 1000, g.seed + 1) + 1000 < 2 * g.share2;
            let k = (j * gw + i) as usize;
            heights[k] = Some(h);
            ground_index[k] = owner.len() as i32;
            ground_cell.push(k as i32);
            push(&mut list, &mut owner, [cx - cell / 2, g.bottom, cz - cell / 2, cx + cell / 2, h, cz + cell / 2, if patch { g.material2 } else { g.material } as i64], -1);
        }
    }
    let ground_count = owner.len();
    for (pi, part) in plan.parts.iter().enumerate() {
        let [bx, by, bz] = part.block;
        for bxx in boxes_of(part) {
            let id = boxes.len() as i32;
            boxes.push((bxx, pi));
            let [x0, y0, z0, x1, y1, z1] = bxx;
            let long_x = x1 - x0 >= z1 - z0;
            for (k, [ya, yb]) in tile(y0, y1, by, false).into_iter().enumerate() {
                let shift_course = part.kind == Kind::Box && part.bond == 1 && k % 2 == 1;
                for (jz, [za, zb]) in tile(z0, z1, bz, shift_course && !long_x).into_iter().enumerate() {
                    let shift_x = (shift_course && long_x) || (part.kind == Kind::Box && part.bond == 2 && jz % 2 == 1);
                    for [xa, xb] in tile(x0, x1, bx, shift_x) {
                        push(&mut list, &mut owner, [xa, ya, za, xb, yb, zb, part.material as i64], id);
                    }
                }
            }
        }
    }
    let blocks = list;
    let count = owner.len();
    let mut digest: u32 = 2_166_136_261;
    for &v in &blocks {
        digest = (digest ^ (v as u32)).wrapping_mul(16_777_619);
    }
    // the parts' blocks by 1 m column (the ground is its own grid)
    let (mut ix0, mut iz0, mut ix1, mut iz1) = (i64::MAX, i64::MAX, i64::MIN, i64::MIN);
    for b in ground_count..count {
        ix0 = ix0.min(blocks[7 * b] as i64);
        iz0 = iz0.min(blocks[7 * b + 2] as i64);
        ix1 = ix1.max(blocks[7 * b + 3] as i64);
        iz1 = iz1.max(blocks[7 * b + 5] as i64);
    }
    if count == ground_count {
        (ix0, iz0, ix1, iz1) = (fx0, fz0, fx1, fz1);
    }
    let (cx0, cz0) = (floor_div(ix0.min(fx0), COL), floor_div(iz0.min(fz0), COL));
    let cw = floor_div(ix1.max(fx1) - 1, COL) - cx0 + 1;
    let cd = floor_div(iz1.max(fz1) - 1, COL) - cz0 + 1;
    let ncol = (cw * cd) as usize;
    let mut fill = vec![0i32; ncol + 1];
    let each = |b: usize, f: &mut dyn FnMut(usize)| {
        let a0 = floor_div(blocks[7 * b] as i64, COL) - cx0;
        let a1 = floor_div(blocks[7 * b + 3] as i64 - 1, COL) - cx0;
        let c0 = floor_div(blocks[7 * b + 2] as i64, COL) - cz0;
        let c1 = floor_div(blocks[7 * b + 5] as i64 - 1, COL) - cz0;
        for c in c0..=c1 {
            for a in a0..=a1 {
                f((c * cw + a) as usize);
            }
        }
    };
    let hard = |b: usize| !plan.soft.contains(&(blocks[7 * b + 6] as usize));
    for b in ground_count..count {
        if hard(b) {
            each(b, &mut |k| fill[k + 1] += 1);
        }
    }
    for k in 1..=ncol {
        fill[k] += fill[k - 1];
    }
    let mut at = fill.clone();
    let mut ids = vec![0i32; fill[ncol] as usize];
    let mut col_top = vec![f64::NEG_INFINITY; ncol];
    for b in (ground_count..count).filter(|&b| hard(b)) {
        let top = f64::from(blocks[7 * b + 4]) / 1000.0;
        each(b, &mut |k| {
            ids[at[k] as usize] = b as i32;
            at[k] += 1;
            col_top[k] = col_top[k].max(top);
        });
    }
    let ground_top: Vec<f64> = heights.iter().map(|h| h.map_or(f64::NEG_INFINITY, |v| v as f64)).collect();
    let anchors = plan.anchors.clone();
    // (hazards, slice 4) each part's blocks by name; each block's
    // mechanism (−1 none); each mechanism's, use's, hold's and plate's blocks
    let mut by_part: HashMap<&str, Vec<usize>> = HashMap::new();
    for id in ground_count..count {
        let name = plan.parts[boxes[owner[id] as usize].1].name.as_str();
        by_part.entry(name).or_default().push(id);
    }
    let part_blocks = |name: &str| by_part.get(name).cloned().ok_or_else(|| format!("place: no part {name}"));
    let mut mech_of = vec![-1i16; count];
    let mut mech_blocks = Vec::new();
    for (i, m) in plan.mechs.iter().enumerate() {
        let mut ids = Vec::new();
        for p in &m.parts {
            ids.extend(part_blocks(p)?);
        }
        for &id in &ids {
            if mech_of[id] >= 0 {
                return Err(format!("place: mech {}: a block is in two mechanisms", m.name));
            }
            mech_of[id] = i as i16;
        }
        mech_blocks.push(ids);
    }
    let thing = |name: &str| match plan.mechs.iter().position(|m| m.name == name) {
        Some(i) => Ok(mech_blocks[i].clone()),
        None => part_blocks(name),
    };
    let use_blocks = plan.uses.iter().map(|u| thing(&u.thing)).collect::<Result<Vec<_>, _>>()?;
    let hold_blocks = plan.holds.iter().map(|h| part_blocks(&h.part)).collect::<Result<Vec<_>, _>>()?;
    let plate_blocks = plan.plates.iter().map(|p| part_blocks(&p.part)).collect::<Result<Vec<_>, _>>()?;
    // a hinge started past half way is open: not in the way
    let mut core = Core::new(count, gw as i32, gd as i32, cw as i32, cd as i32, ids.len());
    for (i, m) in plan.mechs.iter().enumerate() {
        if m.kind == "hinge" && hinge_open(m, m.start as f64) {
            for &id in &mech_blocks[i] {
                core.off[id] = 1;
            }
        }
    }
    core.blocks = blocks;
    core.field = [fx0, plan.field.unwrap()[1], fz0, fx1, plan.field.unwrap()[4], fz1].map(|v| v as f64 / 1000.0);
    core.ground.x0 = fx0 as f64;
    core.ground.z0 = fz0 as f64;
    core.ground.cell = cell as f64;
    core.ground.index = ground_index;
    core.ground.top = ground_top;
    core.cols.x0 = cx0 as i32;
    core.cols.z0 = cz0 as i32;
    core.cols.start = fill;
    core.cols.ids = ids;
    core.cols.top = col_top;
    let nm = plan.mechs.len();
    Ok(Built {
        count,
        ground_count,
        owner,
        boxes,
        digest,
        ground_cell,
        heights,
        ground_bottom: g.bottom,
        half: (fx1.min(-fx0).min(fz1).min(-fz0)) as f64 / 1000.0,
        z_more: (0i64.max(fz1.min(-fz0) - fx1.min(-fx0))) as f64 / 1000.0,
        marks: super::vantage::Marks::of(&anchors),
        anchors,
        drop: vec![0; count],
        orig: None,
        mech_of,
        mech_blocks,
        use_blocks,
        hold_blocks,
        plate_blocks,
        raised: vec![0; count],
        mech_loose: vec![0; nm],
        changed_ids: std::collections::BTreeSet::new(),
        core,
        plan,
    })
}

impl Built {
    #[inline]
    pub fn lo(&self, id: usize, k: usize) -> f64 {
        self.core.lo(id, k)
    }
    #[inline]
    pub fn hi(&self, id: usize, k: usize) -> f64 {
        self.core.hi(id, k)
    }
    pub fn near(&self, x0: f64, z0: f64, x1: f64, z1: f64, f: impl FnMut(usize) -> bool, ymin: f64) -> bool {
        self.core.near(x0, z0, x1, z1, ymin, f)
    }
    pub fn near_ground(&self, x0: f64, z0: f64, x1: f64, z1: f64, f: impl FnMut(usize) -> bool, ymin: f64) -> bool {
        self.core.near_ground(x0, z0, x1, z1, ymin, f)
    }
    pub fn hits(&self, p: [f64; 3], h: f64, r: f64) -> bool {
        self.core.hits(p, h, r)
    }
    /// covered(b, id, k, side, p): whether block `id`'s face on axis `k`
    /// (side −1 low, +1 high) is inside its part's box or against a
    /// neighbouring ground column as high as p.
    pub fn covered(&self, id: usize, k: usize, side: i32, p: [f64; 3]) -> bool {
        let o = self.owner[id];
        if o >= 0 {
            let bx = self.boxes[o as usize].0;
            let face = f64::from(self.core.blocks[7 * id + if side > 0 { 3 } else { 0 } + k]);
            return if side > 0 { face < bx[3 + k] as f64 } else { face > bx[k] as f64 };
        }
        if k == 1 {
            return side < 0;
        }
        let g = &self.core.ground;
        let c = self.ground_cell[id];
        let i = (c % g.w) + if k == 0 { side } else { 0 };
        let j = (c / g.w) + if k == 2 { side } else { 0 };
        if i < 0 || j < 0 || i >= g.w || j >= g.d {
            return true;
        }
        // (a column as it is now: a burst sinks it)
        let n = g.index[(j * g.w + i) as usize];
        if n < 0 {
            return true;
        }
        self.core.level[n as usize] < GONE && f64::from(self.core.blocks[7 * n as usize + 4]) / 1000.0 >= p[1]
    }

    /// exit(b, id, p): p's shallowest way out of block `id` (depth, outward normal).
    pub fn exit(&self, id: usize, p: [f64; 3]) -> (f64, [f64; 3]) {
        let (mut depth, mut normal) = (f64::INFINITY, None);
        for k in 0..3 {
            let (dl, du) = (p[k] - self.lo(id, k), self.hi(id, k) - p[k]);
            if dl < depth && !self.covered(id, k, -1, p) {
                depth = dl;
                let mut n = [0.0; 3];
                n[k] = -1.0;
                normal = Some(n);
            }
            if du < depth && !self.covered(id, k, 1, p) {
                depth = du;
                let mut n = [0.0; 3];
                n[k] = 1.0;
                normal = Some(n);
            }
        }
        match normal {
            Some(n) => (depth, n),
            None => (self.hi(id, 1) - p[1], [0.0, 1.0, 0.0]),
        }
    }

    /// outPoint(b, p): how far p is into the place (m), the normal into
    /// the surface, whether it is a floor, the block (−1 none).
    pub fn out_point(&self, p: [f64; 3]) -> OutPoint {
        const SKIN: f64 = 0.01;
        const NEAR: f64 = 0.5;
        let mut best = OutPoint { depth: f64::NEG_INFINITY, normal: [0.0, -1.0, 0.0], floor: true, block: -1 };
        let mut test = |id: usize| {
            let (mut inside, mut out, mut gap, mut side) = (0, 0usize, 0.0, 0.0);
            for k in 0..3 {
                let (l, u) = (self.lo(id, k), self.hi(id, k));
                if p[k] >= l && p[k] <= u {
                    inside += 1;
                    continue;
                }
                out = k;
                gap = if p[k] < l { l - p[k] } else { p[k] - u };
                side = if p[k] < l { 1.0 } else { -1.0 };
            }
            let mut take = |depth: f64, n: [f64; 3]| {
                if depth > best.depth {
                    best = OutPoint { depth, normal: n, floor: n[1] < -0.5, block: id as i64 };
                }
            };
            if inside == 3 {
                let (d, n) = self.exit(id, p);
                take(SKIN + d, n.map(|v| if v == 0.0 { 0.0 } else { -v }));
            } else if inside == 2 && gap <= NEAR {
                let mut n = [0.0; 3];
                n[out] = side;
                take(SKIN - gap, n);
            }
            false
        };
        self.near_ground(p[0] - NEAR, p[2] - NEAR, p[0] + NEAR, p[2] + NEAR, &mut test, p[1] - NEAR);
        self.near(p[0] - NEAR, p[2] - NEAR, p[0] + NEAR, p[2] + NEAR, &mut test, p[1] - NEAR);
        if best.depth == f64::NEG_INFINITY {
            let g = self.ground_at(p[0], p[2], p[1], 0.0);
            best = OutPoint { depth: SKIN - (p[1] - g.unwrap_or(self.core.field[1])), normal: [0.0, -1.0, 0.0], floor: true, block: -1 };
        }
        best
    }

    /// penAmong(b, p, ids, n, out): the depth p is in the blocks `ids`
    /// (0 in none), the outward normal into out[0..3), the block out[3].
    pub fn pen_among(&self, p: [f64; 3], ids: &[usize], out: &mut [f64; 4]) -> f64 {
        let mut best = 0.0;
        for &id in ids {
            if !(p[0] >= self.lo(id, 0) && p[0] < self.hi(id, 0) && p[2] >= self.lo(id, 2) && p[2] < self.hi(id, 2) && p[1] > self.lo(id, 1) && p[1] < self.hi(id, 1)) {
                continue;
            }
            let (mut depth, mut axis, mut sign) = (f64::INFINITY, usize::MAX, 0.0);
            for k in 0..3 {
                let (dl, du) = (p[k] - self.lo(id, k), self.hi(id, k) - p[k]);
                if dl < depth && !self.covered(id, k, -1, p) {
                    depth = dl;
                    axis = k;
                    sign = -1.0;
                }
                if du < depth && !self.covered(id, k, 1, p) {
                    depth = du;
                    axis = k;
                    sign = 1.0;
                }
            }
            if axis == usize::MAX {
                depth = self.hi(id, 1) - p[1];
                axis = 1;
                sign = 1.0;
            }
            if depth > best {
                best = depth;
                *out = [0.0, 0.0, 0.0, id as f64];
                out[axis] = sign;
            }
        }
        best
    }

    /// `groundAt(b, x, z, y = Infinity, reach = 0)`: null → None.
    pub fn ground_at(&self, x: f64, z: f64, y: f64, reach: f64) -> Option<f64> {
        self.core.ground_at(x, z, y, reach)
    }

    /// Blocks `ids` raised `mm` (+ up) from where the plan and a fight put them.
    pub fn raise(&mut self, ids: &[usize], mm: i32) {
        if self.orig.is_none() {
            self.orig = Some(self.core.blocks.clone());
        }
        let orig = self.orig.as_ref().unwrap();
        for &id in ids {
            if self.raised[id] == mm {
                continue;
            }
            self.raised[id] = mm;
            self.core.blocks[7 * id + 1] = orig[7 * id + 1] - self.drop[id] + mm;
            self.core.blocks[7 * id + 4] = orig[7 * id + 4] - self.drop[id] + mm;
        }
    }
    /// Blocks `ids` out of the way (an open door) or back in it.
    pub fn set_off(&mut self, ids: &[usize], on: bool) {
        for &id in ids {
            self.core.off[id] = u8::from(on);
        }
    }

    /// `anchor(b, name)`: { pos, yaw } or None.
    pub fn anchor(&self, name: &str) -> Option<([f64; 3], f64)> {
        let a = self.anchors.iter().find(|(k, _)| k == name)?.1;
        let (x, z) = (a[0] as f64 / 1000.0, a[2] as f64 / 1000.0);
        let g = self.ground_at(x, z, a[1] as f64 / 1000.0 + 50.0, 0.0);
        let yaw0 = a[3] as f64 / 1000.0;
        let q = clash_core::js::round(yaw0 / (std::f64::consts::PI / 2.0)) * (std::f64::consts::PI / 2.0);
        let yaw = if (q - yaw0).abs() <= 0.001 { q } else { yaw0 };
        Some(([x, g.unwrap_or(a[1] as f64 / 1000.0), z], yaw))
    }
    /// `footing(b, p, r = 0.4)`: the block under feet at p (its material
    /// is the footing's name), or None.
    pub fn footing(&self, p: [f64; 3], r: f64) -> Option<usize> {
        let (mut mid, mut any, mut mid_top, mut any_top) = (None, None, f64::NEG_INFINITY, f64::NEG_INFINITY);
        let mut test = |id: usize| {
            let top = self.hi(id, 1);
            if top > p[1] + 0.01 || top < p[1] - 0.05 {
                return false;
            }
            if !(p[0] + r > self.lo(id, 0) && p[0] - r < self.hi(id, 0) && p[2] + r > self.lo(id, 2) && p[2] - r < self.hi(id, 2)) {
                return false;
            }
            if top > any_top {
                any_top = top;
                any = Some(id);
            }
            if p[0] >= self.lo(id, 0) && p[0] < self.hi(id, 0) && p[2] >= self.lo(id, 2) && p[2] < self.hi(id, 2) && top > mid_top {
                mid_top = top;
                mid = Some(id);
            }
            false
        };
        self.core.near_ground(p[0] - r, p[2] - r, p[0] + r, p[2] + r, f64::NEG_INFINITY, &mut test);
        self.core.near(p[0] - r, p[2] - r, p[0] + r, p[2] + r, f64::NEG_INFINITY, &mut test);
        mid.or(any)
    }
    pub fn material(&self, id: usize) -> &Material {
        &self.plan.materials[self.core.blocks[7 * id + 6] as usize]
    }
    pub fn class_of(&self, id: Option<usize>) -> Option<&str> {
        id.map(|i| self.material(i).cls.as_str())
    }
    pub fn matter_of(&self, id: Option<usize>) -> Option<&Matter> {
        let id = id?;
        if id >= self.count {
            return None;
        }
        self.plan.matter.get(&(self.core.blocks[7 * id + 6] as usize))
    }

    /// The server's changes made so; returns what changed [(id, level, drop, was_level, was_drop)].
    pub fn apply(&mut self, list: &[[i64; 3]]) -> Vec<(usize, u8, i32, u8, i32)> {
        self.apply_with(list, false)
    }

    /// `blocks~`: only what changed since the last; the blocks `list`
    /// leaves out stay as they are (Place.apply's `partial`).
    pub fn apply_since(&mut self, list: &[[i64; 3]]) -> Vec<(usize, u8, i32, u8, i32)> {
        self.apply_with(list, true)
    }

    fn apply_with(&mut self, list: &[[i64; 3]], partial: bool) -> Vec<(usize, u8, i32, u8, i32)> {
        if self.orig.is_none() {
            self.orig = Some(self.core.blocks.clone());
        }
        // a Map in insertion order (later entries overwrite but keep place)
        let mut want: Vec<(usize, (u8, i32))> = Vec::new();
        let mut at: std::collections::HashMap<usize, usize> = std::collections::HashMap::new();
        for &[id, level, drop] in list {
            if id >= 0 && (id as usize) < self.count {
                let v = ((level as i32) as u8, drop as i32);
                match at.get(&(id as usize)) {
                    Some(&i) => want[i].1 = v,
                    None => {
                        at.insert(id as usize, want.len());
                        want.push((id as usize, v));
                    }
                }
            }
        }
        let mut ids: Vec<usize> = want.iter().map(|(k, _)| *k).collect();
        if !partial {
            let named: std::collections::HashSet<usize> = ids.iter().copied().collect();
            ids.extend(self.changed_ids.iter().copied().filter(|id| !named.contains(id)));
        }
        let orig = self.orig.as_ref().unwrap();
        let mut out = Vec::new();
        for id in ids {
            let (level, drop) = at.get(&id).map_or((0, 0), |&i| want[i].1);
            if self.core.level[id] == level && self.drop[id] == drop {
                continue;
            }
            out.push((id, level, drop, self.core.level[id], self.drop[id]));
            self.core.level[id] = level;
            self.drop[id] = drop;
            self.core.blocks[7 * id + 1] = orig[7 * id + 1] - drop + self.raised[id];
            self.core.blocks[7 * id + 4] = orig[7 * id + 4] - drop + self.raised[id];
        }
        if !partial {
            self.changed_ids.clear();
        }
        for (k, (l, d)) in &want {
            if *l > 0 || *d != 0 {
                self.changed_ids.insert(*k);
            } else {
                self.changed_ids.remove(k);
            }
        }
        out
    }
}

/// outPoint's answer.
#[derive(Debug, Clone, Copy)]
pub struct OutPoint {
    pub depth: f64,
    pub normal: [f64; 3],
    pub floor: bool,
    pub block: i64,
}

/// Where a stretch first enters a block (Place.segment's answer).
#[derive(Debug, Clone, Copy)]
pub struct Meet {
    /// the entry share (segment) or metres (ray)
    pub t: f64,
    pub normal: [f64; 3],
    pub block: usize,
    pub at: [f64; 3],
    pub material: i32,
}

impl Built {
    /// Slab test of a → c against block id: the entry share and the face's outward normal.
    pub fn enter(&self, id: usize, a: [f64; 3], c: [f64; 3]) -> Option<(f64, [f64; 3])> {
        let (mut t0, mut t1, mut axis, mut sign) = (0.0f64, 1.0f64, -1i32, 0.0);
        for k in 0..3 {
            let (l, u, d) = (self.lo(id, k), self.hi(id, k), c[k] - a[k]);
            if d.abs() < 1e-12 {
                if a[k] < l || a[k] > u {
                    return None;
                }
                continue;
            }
            let (mut ta, mut tb, mut s) = ((l - a[k]) / d, (u - a[k]) / d, -1.0);
            if ta > tb {
                std::mem::swap(&mut ta, &mut tb);
                s = 1.0;
            }
            if ta > t0 || (axis < 0 && ta >= t0) {
                t0 = ta;
                axis = k as i32;
                sign = s;
            }
            if tb < t1 {
                t1 = tb;
            }
            if t0 > t1 {
                return None;
            }
        }
        if axis < 0 {
            return None;
        }
        let mut normal = [0.0; 3];
        normal[axis as usize] = sign;
        Some((t0, normal))
    }

    /// Where the stretch a → c first enters a block, or None.
    pub fn segment(&self, a: [f64; 3], c: [f64; 3]) -> Option<Meet> {
        let mut best: Option<(f64, [f64; 3], usize)> = None;
        let (x0, x1) = (clash_core::js::min(a[0], c[0]), clash_core::js::max(a[0], c[0]));
        let (z0, z1) = (clash_core::js::min(a[2], c[2]), clash_core::js::max(a[2], c[2]));
        let mut test = |id: usize| {
            if let Some((t, n)) = self.enter(id, a, c) {
                if best.is_none_or(|b| t < b.0) {
                    best = Some((t, n, id));
                }
            }
            false
        };
        let ymin = clash_core::js::min(a[1], c[1]);
        self.core.near_ground(x0, z0, x1, z1, ymin, &mut test);
        self.core.near(x0, z0, x1, z1, ymin, &mut test);
        let (t, normal, block) = best?;
        Some(Meet { t, normal, block, at: [0, 1, 2].map(|k| a[k] + (c[k] - a[k]) * t), material: self.core.blocks[7 * block + 6] })
    }

    /// The first block along a long ray from `a` along unit `dir`, at most `len` m (`piece` m at a time; 1 the default).
    pub fn ray(&self, a: [f64; 3], dir: [f64; 3], len: f64, piece: f64) -> Option<Meet> {
        let mut d = 0.0;
        while d < len {
            let e = clash_core::js::min(len, d + piece);
            let from = [0, 1, 2].map(|k| a[k] + dir[k] * d);
            let to = [0, 1, 2].map(|k| a[k] + dir[k] * e);
            if let Some(m) = self.segment(from, to) {
                return Some(Meet { t: d + m.t * (e - d), ..m });
            }
            d += piece;
        }
        None
    }
}
