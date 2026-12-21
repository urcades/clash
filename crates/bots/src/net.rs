//! What the page is told (game/client/net.js's `decode`), line for line:
//! each text frame `<kind>\n<body>` and each binary frame decoded into a
//! message, or `None` for one the page does not know or cannot read.
//! (The kinds only a player's page reads, the lineup's and the ladder's,
//! are left out: the bots' host never hears them.)

use crate::json;
use clash_core::val::Val;
use std::collections::BTreeMap;

/// A held, stowed or hung thing: its item and its weapon's id.
#[derive(Debug, Clone, PartialEq)]
pub struct Held {
    pub item: i64,
    pub weapon: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Struck {
    pub kind: String,
    pub id: i64,
    pub removed: i64,
    pub crushed: i64,
    pub stopped_pm: i64,
    pub momentum: i64,
    pub absorbed: i64,
    pub pieces: Vec<i64>,
    /// (body, part) the blow reached, first first.
    pub reached: Option<Vec<(i64, i64)>>,
    pub turned_pm: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Shot {
    pub arrow: i64,
    pub id: i64,
    pub removed: i64,
    pub crushed: i64,
    pub stopped_pm: i64,
    pub momentum: i64,
    pub absorbed: i64,
    pub pieces: Vec<i64>,
    pub reached: Option<Vec<(i64, i64)>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Glance {
    pub attacker: i64,
    pub body: i64,
    pub part: i64,
    pub cell: [i64; 3],
    pub point: bool,
    pub momentum: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Clash {
    pub kind: String,
    pub attacker: i64,
    pub defender: i64,
    pub outcome: char,
    pub at_pm: i64,
    pub left_pm: i64,
    pub dir: [i64; 3],
    /// push_mm, open_ms, taken (None: a 3B frame without it)
    pub guard: Option<(i64, i64, Option<i64>)>,
    /// back_mm, open_ms
    pub parry: Option<(i64, i64)>,
    pub bite: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Caps {
    pub parts: i64,
    pub caps: i64,
    pub lungs_pm: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Piece {
    pub kind: i64,
    pub origin: i64,
    pub born_ms: i64,
    pub item: Option<String>,
    pub rested: bool,
    pub at: [i64; 7],
    pub vel: [i64; 6],
    pub frozen: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Holds {
    /// (body, hand) → held
    pub holds: BTreeMap<(i64, i64), Held>,
    pub stowed: BTreeMap<i64, Held>,
    /// body → [(item, slot)] by slot
    pub belts: BTreeMap<i64, Vec<(i64, i64)>>,
    pub backs: Option<BTreeMap<i64, Held>>,
    /// body → [(spot, held)] by spot
    pub hung: Option<BTreeMap<i64, Vec<(i64, Held)>>>,
    /// body → [(slot, held)] by slot
    pub pouches: Option<BTreeMap<i64, Vec<(i64, Held)>>>,
    /// bow → quiver
    pub withs: BTreeMap<i64, i64>,
    /// pack → [(n, held)]
    pub packs: BTreeMap<i64, Vec<(i64, Held)>>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Arrow {
    Quiver { bow: i64, slot: i64 },
    Flying { by: i64 },
    Stuck { at: Vec<i64> },
    Lodged { body: i64, part: i64, cell: Vec<i64>, dir: Vec<i64> },
    Shield { item: i64, at: Vec<i64>, dir: Vec<i64> },
    Carried { body: i64, slot: i64 },
}

#[derive(Debug, Clone, PartialEq)]
pub struct WornPiece {
    pub item: i64,
    pub piece: i64,
    pub suit: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Floor {
    pub items: BTreeMap<i64, i64>,
    pub armour: BTreeMap<i64, Vec<WornPiece>>,
    /// body → [(item, suit, piece)]
    pub stand: BTreeMap<i64, Vec<(i64, i64, i64)>>,
    pub arrows: BTreeMap<i64, Arrow>,
    pub shed: BTreeMap<i64, i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Break {
    pub body: i64,
    pub part: i64,
    pub segment: i64,
    pub level: i64,
    pub y: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stance {
    pub pos: [i64; 3],
    pub yaw: i64,
    pub pitch: i64,
    pub roll: i64,
    pub posture: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Death {
    pub attacker: i64,
    pub weapon: String,
    pub attack: String,
    pub variant: String,
    pub cause: String,
    pub contact: String,
    pub eye: bool,
    /// (part or None for 255, inner)
    pub part: Option<(Option<i64>, bool)>,
    pub how: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Figures {
    pub frame: i64,
    pub muscle: i64,
    pub fat: i64,
    pub endurance: i64,
    pub speed: i64,
    pub weight: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Organs {
    pub retch_ago_ms: i64,
    pub every_ms: i64,
    pub breathless_ms: i64,
}

/// A change to the grid (`gridc ...`).
#[derive(Debug, Clone, PartialEq)]
pub enum GridChange {
    Rain { step: i64, pm: i64 },
    Stain { step: i64, liquid: i64, spots: Vec<[i64; 4]> },
    Snow { step: i64, pm: i64 },
    Fill { step: i64, units: i64 },
    Fog { step: i64, pm: i64 },
    Spill { step: i64, at: [i64; 3], units: i64, liquid: i64 },
    Ignite { step: i64, at: [i64; 3], r: i64 },
    Wind { step: i64, pm: i64, dir: i64, gust: i64 },
    Press { step: i64, at: [i64; 3], dir: [i64; 2], hl: i64, hw: i64, keep: i64 },
    Dig { step: i64, at: [i64; 3], r: i64, dir: [i64; 2], bite: i64 },
    Melt { step: i64, at: [i64; 3], r: i64, units: i64, water: i64 },
    Pour { step: i64, at: [i64; 3], units: i64 },
}

#[derive(Debug, Clone, PartialEq)]
pub struct GridCell {
    pub ck: i64,
    pub col: i64,
    pub floor: i64,
    pub mat: i64,
    pub packed: i64,
    pub loose: i64,
    pub ice: i64,
    pub water: i64,
    pub kind: i64,
    pub tint: i64,
    pub flow: [i64; 4],
    pub fell: i64,
    pub dye: i64,
    pub stain: i64,
    pub bled: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Grid {
    pub epoch: i64,
    pub step: i64,
    pub rain: i64,
    pub snow: i64,
    pub fallen: i64,
    pub fall_rem: i64,
    pub cells: Vec<GridCell>,
    pub changes: Vec<GridChange>,
    pub wind: i64,
    pub wind_dir: i64,
    pub gust: i64,
    pub drifted: i64,
    pub drift_rem: i64,
    pub drift_oct: i64,
    pub fog: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FireBlock {
    pub heat: i64,
    pub lit: bool,
    pub oil: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FireBody {
    pub aflame: i64,
    pub oiled: bool,
    pub metal: i64,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Fire {
    pub blocks: BTreeMap<i64, FireBlock>,
    pub smoke: BTreeMap<i64, i64>,
    /// item → (lit, heat)
    pub items: BTreeMap<i64, (bool, i64)>,
    pub bodies: BTreeMap<i64, FireBody>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MechRow {
    pub mech: i64,
    pub from: i64,
    pub rate: i64,
    pub start: i64,
    pub stop: i64,
    pub mode: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Weather {
    pub kind: i64,
    pub windy: i64,
    pub rain: i64,
    pub snow: i64,
    pub fog: i64,
    pub wind: i64,
    pub wind_dir: i64,
    pub gust: i64,
    pub hour_cm: i64,
    pub start_cm: i64,
    pub bouts: i64,
    pub forced: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Pain {
    pub pain: i64,
    pub wear_pm: i64,
    pub flinch_ms: i64,
    pub surge_ms: i64,
    pub crash_ms: i64,
    pub grit: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Kind {
    pub kind: i64,
    pub form: i64,
    pub look: Option<i64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Blood {
    pub pm: i64,
    pub undead: bool,
    pub clotting: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Wound {
    pub body: i64,
    pub seq: i64,
    pub part: i64,
    pub cell: [i64; 3],
    pub out: [i64; 3],
    pub size: i64,
    pub cls: i64,
    pub severed: bool,
    pub at_ms: i64,
    /// drain, artery, inner, core (blood, slice 1)
    pub blood: Option<(i64, bool, bool, bool)>,
    pub rolls: Option<i64>,
    pub spilled: Option<bool>,
    pub plugged: Option<bool>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BoardRow {
    pub kills: i64,
    pub deaths: i64,
    pub longest_ms: i64,
    pub grown_ppm: i64,
    pub seated: bool,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Paint {
    Body { body: u32, part: u8, x: i8, y: i8, z: i8, s: u8 },
    Arena { surface: u8, u: i16, v: i16, s: u8 },
    Face { block: u32, face: u8, u: i16, v: i16, s: u8 },
}

/// A body's voxel in a snapshot or a change.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Voxel {
    pub part: u8,
    pub x: i8,
    pub y: i8,
    pub z: i8,
    pub tissue: u8,
    pub state: u8,
    pub mark: u8,
}

/// An item's voxel (binary kind 5).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ItemVoxel {
    pub x: i16,
    pub y: i16,
    pub z: i16,
    pub material: u8,
    pub purpose: u8,
    pub zone: u8,
    pub state: u8,
    pub mark: u8,
    pub rgb: [u8; 3],
    pub part: u8,
}

/// One body's pose in a poses frame (Dm.decode).
#[derive(Debug, Clone, PartialEq)]
pub struct PoseRow {
    pub body: u8,
    pub t: u32,
    pub pos: [f64; 3],
    pub yaw: f64,
    pub lift: f64,
    pub pitch: f64,
    pub roll: f64,
    pub cdeg: Vec<i16>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Msg {
    Anatomy(Val),
    Place { version: i64, blocks: i64, digest: i64, plan: String, changes: Vec<[i64; 3]> },
    Blocks(Vec<[i64; 3]>),
    /// `blocks~`: only the blocks changed since the last `blocks`/`blocks~`.
    BlocksSince(Vec<[i64; 3]>),
    Scale(f64),
    /// name → value, in the frame's order
    Tuning(Vec<(String, f64)>),
    Arms { weapons: Val, attacks: Val, materials: Val, bows: Option<Val>, throws: Option<Val>, guns: Option<Val> },
    Worn { item: i64, worn: Option<Val> },
    Error(String),
    Struck(Struck),
    Glanced(Vec<Glance>),
    Shot(Shot),
    Loosed { arrow: i64, speed: i64 },
    Fired { round: i64, speed: i64 },
    Thrown { item: i64, speed: i64 },
    Clash(Clash),
    Caps(BTreeMap<i64, Caps>),
    Pieces { pieces: BTreeMap<i64, Piece>, delta: bool, gone: Vec<i64> },
    Holds(Holds),
    Floor(Floor),
    Ammo { arrows: BTreeMap<i64, Arrow>, removed: Vec<i64> },
    Rack(BTreeMap<i64, Option<Held>>),
    Breaks(Vec<Break>),
    Stance(BTreeMap<i64, Stance>),
    Death(BTreeMap<i64, Death>),
    Fighter { body: i64, pos: [i64; 3], yaw: i64 },
    Dm(BTreeMap<i64, String>),
    /// (body, v m/s, down)
    Shove(Vec<(i64, [f64; 2], bool)>),
    DmBack { pos: [f64; 3], body: Option<i64> },
    DmPing(String),
    DmBoard { over: bool, left_ms: f64, goal: f64, rows: Vec<BoardRow> },
    DmFire { body: i64, round: i64, from: [f64; 3], v: [f64; 3] },
    DmLog(String),
    /// body, pos m, yaw rad (None: a bare line)
    DmRespawn(Option<(i64, [f64; 3], f64)>),
    DmBots(Vec<i64>),
    Life(bool),
    Figures(BTreeMap<i64, Figures>),
    Eyes(BTreeMap<i64, [i64; 2]>),
    Organs(BTreeMap<i64, Organs>),
    /// (grappling) the holds that stand: holder, holding part, body and
    /// part held, ms held, act, ms of the act, work
    Grabs(Vec<[i64; 8]>),
    Grid(Grid),
    GridChange(GridChange),
    GridClock(i64),
    GridSum { step: i64, sum: i64 },
    /// shut, (basin, level, toward)
    Water { shut: bool, levels: Vec<[i64; 3]> },
    Fire(Fire),
    Mech(Vec<MechRow>),
    Lit { body: i64, what: String, item: Option<i64> },
    Float(BTreeMap<i64, i64>),
    Weather(Option<Weather>),
    /// body → (chill, rate, air)
    Warmth(BTreeMap<i64, [i64; 3]>),
    Pain(BTreeMap<i64, Pain>),
    Kind(BTreeMap<i64, Kind>),
    Blood(BTreeMap<i64, Blood>),
    /// "body:seq" order as the page's Map (insertion): (body, seq) → wound
    Wounds(Vec<Wound>),
    /// `wounds~`: the wounds new or changed since the last frame, and the
    /// (body, seq) of each one gone; applied over the last whole set
    WoundsChanged { wounds: Vec<Wound>, gone: Vec<(i64, i64)> },
    Paint(Vec<Paint>),
    Poses(Vec<PoseRow>),
    ItemVoxels { item: u32, voxels: Vec<ItemVoxel>, baseline: Option<(u64, Vec<u16>)> },
    ItemPatch { item: u32, before: u64, epoch: u64, changes: Vec<(u16, Option<ItemVoxel>)> },
    Snapshot { body: u32, voxels: Vec<Voxel> },
    /// each change and whether it removed the voxel
    Changes { body: u32, changes: Vec<(Voxel, bool)> },
}

const SAFE: i64 = 9007199254740991;

/// The whitespace-separated integers of `text`, or None if any word is not one.
pub fn ints(text: &str) -> Option<Vec<i64>> {
    let t = text.trim();
    if t.is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for w in t.split_ascii_whitespace() {
        let digits = w.strip_prefix('-').unwrap_or(w);
        if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        // (Number.isSafeInteger: a longer word is out)
        let v: i128 = w.parse().ok()?;
        if v.abs() > SAFE as i128 {
            return None;
        }
        out.push(v as i64);
    }
    Some(out)
}

/// JavaScript's `s.trim().split(/\s+/)`: one empty word for a blank line.
fn words(s: &str) -> Vec<&str> {
    let t = s.trim();
    if t.is_empty() { vec![""] } else { t.split_ascii_whitespace().collect() }
}

fn weapon_id(w: &str) -> bool {
    !w.is_empty() && w.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn digits(w: &str) -> bool {
    !w.is_empty() && w.bytes().all(|c| c.is_ascii_digit())
}

/// `Number(s)` for the page's own words: a number or NaN.
fn number(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() {
        return 0.0;
    }
    t.parse::<f64>().unwrap_or(f64::NAN)
}

fn is_int(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0
}

fn struck_figures(kind: &str, rest: &str) -> Option<Struck> {
    let cut = rest.find(" w ");
    let n = ints(match cut {
        Some(c) => &rest[..c],
        None => rest,
    })?;
    if n.len() < 6 {
        return None;
    }
    let p = if n.len() == 6 { 0 } else { n[6] };
    if n.len() as i64 != (if n.len() == 6 { 6 } else { 7 + p }) || p < 0 {
        return None;
    }
    let mut out = Struck { kind: kind.into(), id: n[0], removed: n[1], crushed: n[2], stopped_pm: n[3], momentum: n[4], absorbed: n[5], pieces: n.get(7..).map(|s| s.to_vec()).unwrap_or_default(), reached: None, turned_pm: None };
    if let Some(c) = cut {
        out.reached = Some(reached(&rest[c + 3..])?);
    }
    Some(out)
}

fn reached(text: &str) -> Option<Vec<(i64, i64)>> {
    let w = ints(text)?;
    if w.is_empty() || w[0] < 0 || w.len() as i64 != 1 + 2 * w[0] {
        return None;
    }
    Some((0..w[0] as usize).map(|i| (w[1 + 2 * i], w[2 + 2 * i])).collect())
}

/// `rest` without its ` t <pm>` tail, and the tail's pm (-1 none; None not a number).
fn turned_tail(rest: &str) -> (&str, Option<i64>) {
    match rest.rfind(" t ") {
        None => (rest, Some(-1)),
        Some(at) => {
            let pm = rest[at + 3..].trim();
            if digits(pm) { (&rest[..at], pm.parse().ok()) } else { (rest, None) }
        }
    }
}

fn change_lines(text: &str) -> Vec<[i64; 3]> {
    let mut out = Vec::new();
    for line in text.split('\n') {
        if let Some(n) = ints(line) {
            if n.len() == 3 && n[0] >= 0 {
                out.push([n[0], n[1], n[2]]);
            }
        }
    }
    out
}

fn is_obj(v: &Val) -> bool {
    matches!(v, Val::Obj(_))
}

fn grid_change(line: &str) -> Option<GridChange> {
    let w = words(line);
    let st = || number(w[1]);
    if w[0] == "gridc" && w.len() == 4 && w[2] == "rain" {
        let (s, pm) = (st(), number(w[3]));
        return if is_int(s) && is_int(pm) { Some(GridChange::Rain { step: s as i64, pm: pm as i64 }) } else { None };
    }
    if w[0] == "gridc" && w.len() >= 8 && w[2] == "stain" && (w.len() - 4) % 4 == 0 {
        let s = st();
        let n: Vec<f64> = w[3..].iter().map(|x| number(x)).collect();
        if !is_int(s) || !n.iter().all(|&x| is_int(x)) {
            return None;
        }
        let mut spots = Vec::new();
        let mut q = 1;
        while q + 3 < n.len() {
            spots.push([n[q] as i64, n[q + 1] as i64, n[q + 2] as i64, n[q + 3] as i64]);
            q += 4;
        }
        return Some(GridChange::Stain { step: s as i64, liquid: n[0] as i64, spots });
    }
    let snow = |k: &str| -> Option<usize> {
        Some(match k {
            "snow" | "fill" | "fog" => 1,
            "press" => 8,
            "dig" => 7,
            "melt" => 6,
            "wind" => 3,
            "spill" => 5,
            "ignite" => 4,
            _ => return None,
        })
    };
    if w[0] == "gridc" && w.len() >= 3 {
        if let Some(c) = snow(w[2]) {
            if w.len() == 3 + c {
                let s = st();
                let n: Vec<f64> = w[3..].iter().map(|x| number(x)).collect();
                if !is_int(s) || !n.iter().all(|&x| is_int(x)) {
                    return None;
                }
                let step = s as i64;
                let n: Vec<i64> = n.iter().map(|&x| x as i64).collect();
                let at = || [n[0], n[1], n[2]];
                return Some(match w[2] {
                    "snow" => GridChange::Snow { step, pm: n[0] },
                    "fill" => GridChange::Fill { step, units: n[0] },
                    "fog" => GridChange::Fog { step, pm: n[0] },
                    "spill" => GridChange::Spill { step, at: at(), units: n[3], liquid: n[4] },
                    "ignite" => GridChange::Ignite { step, at: at(), r: n[3] },
                    "wind" => GridChange::Wind { step, pm: n[0], dir: n[1], gust: n[2] },
                    "press" => GridChange::Press { step, at: at(), dir: [n[3], n[4]], hl: n[5], hw: n[6], keep: n[7] },
                    "dig" => GridChange::Dig { step, at: at(), r: n[3], dir: [n[4], n[5]], bite: n[6] },
                    _ => GridChange::Melt { step, at: at(), r: n[3], units: n[4], water: n[5] },
                });
            }
        }
    }
    if w[0] != "gridc" || w.len() != 7 || w[2] != "pour" {
        return None;
    }
    let n: Vec<f64> = w[3..].iter().map(|x| number(x)).collect();
    let s = st();
    if !is_int(s) || !n.iter().all(|&x| is_int(x)) {
        return None;
    }
    Some(GridChange::Pour { step: s as i64, at: [n[0] as i64, n[1] as i64, n[2] as i64], units: n[3] as i64 })
}

/// The `grid` frame's head, `at <epoch> <step>` and up to 11 more numbers.
fn grid_head(line: &str) -> Option<Vec<i64>> {
    let w: Vec<&str> = line.trim().split(' ').collect();
    if w.first() != Some(&"at") {
        return None;
    }
    let n = &w[1..];
    // (the regex's groups: 2, then 1, then 3, then 6, then 1)
    if !matches!(n.len(), 2 | 3 | 6 | 12 | 13) || !n.iter().all(|x| digits(x)) {
        return None;
    }
    n.iter().map(|x| x.parse().ok()).collect()
}

pub fn decode_text(text: &str) -> Option<Msg> {
    let (kind, rest) = match text.find('\n') {
        Some(c) => (&text[..c], &text[c + 1..]),
        None => (text, ""),
    };
    match kind {
        "anatomy" => return json::parse(rest).map(Msg::Anatomy),
        "place" => {
            let cut2 = rest.find('\n');
            let head = ints(&rest[..cut2.unwrap_or(rest.len())]);
            let body = cut2.map(|c| &rest[c + 1..]).unwrap_or("");
            let at = body.rfind("changes\n");
            let (Some(head), Some(at)) = (head, at) else { return None };
            if head.len() != 3 {
                return None;
            }
            return Some(Msg::Place { version: head[0], blocks: head[1], digest: head[2], plan: body[..at].to_string(), changes: change_lines(&body[at + 8..]) });
        }
        "blocks" => return Some(Msg::Blocks(change_lines(rest))),
        "blocks~" => return Some(Msg::BlocksSince(change_lines(rest))),
        "scale" => {
            let mm = number(rest);
            return if !rest.trim().is_empty() && mm.is_finite() && mm > 0.0 { Some(Msg::Scale(mm)) } else { None };
        }
        "tuning" => {
            let mut values: Vec<(String, f64)> = Vec::new();
            for line in rest.split('\n') {
                let w = words(line);
                let (Some(name), Some(value)) = (w.first(), w.get(1)) else { continue };
                if name.is_empty() {
                    continue;
                }
                let v = number(value);
                if v.is_finite() {
                    if let Some(slot) = values.iter_mut().find(|(n, _)| n == name) {
                        slot.1 = v;
                    } else {
                        values.push((name.to_string(), v));
                    }
                }
            }
            return Some(Msg::Tuning(values));
        }
        "arms" => {
            let arms = json::parse(rest)?;
            if !is_obj(&arms) || !is_obj(arms.get("weapons")) || !is_obj(arms.get("attacks")) {
                return None;
            }
            let opt = |k: &str| if is_obj(arms.get(k)) { Some(arms.get(k).clone()) } else { None };
            return Some(Msg::Arms { weapons: arms.get("weapons").clone(), attacks: arms.get("attacks").clone(), materials: opt("materials").unwrap_or_else(Val::obj), bows: opt("bows"), throws: opt("throws"), guns: opt("guns") });
        }
        "worn" => {
            let sp = rest.find(' ')?;
            let item = number(&rest[..sp]);
            if !is_int(item) || item.abs() > SAFE as f64 {
                return None;
            }
            let body = rest[sp + 1..].trim();
            if body == "-" {
                return Some(Msg::Worn { item: item as i64, worn: None });
            }
            let worn = json::parse(body)?;
            return Some(Msg::Worn { item: item as i64, worn: if matches!(worn, Val::Obj(_) | Val::Arr(_)) { Some(worn) } else { None } });
        }
        "error" => return Some(Msg::Error(rest.to_string())),
        "struck" | "lived" | "flailed" => {
            let (body, turned) = turned_tail(rest);
            let turned = turned?;
            let mut out = struck_figures(kind, body)?;
            if turned >= 0 {
                out.turned_pm = Some(turned);
            }
            return Some(Msg::Struck(out));
        }
        "glanced" => {
            let mut rows = Vec::new();
            for line in rest.split('\n') {
                let w = words(line);
                if w.len() != 8 || (w[6] != "e" && w[6] != "p") {
                    continue;
                }
                let Some(n) = ints(&[&w[..6], &w[7..8]].concat().join(" ")) else { continue };
                rows.push(Glance { attacker: n[0], body: n[1], part: n[2], cell: [n[3], n[4], n[5]], point: w[6] == "p", momentum: n[6] });
            }
            return Some(Msg::Glanced(rows));
        }
        "shot" => {
            let body = turned_tail(rest).0;
            let cut = body.find(" w ");
            let n = ints(match cut {
                Some(c) => &body[..c],
                None => body,
            })?;
            if n.len() < 8 || n.len() as i64 != 8 + n[7] || n[7] < 0 {
                return None;
            }
            let mut out = Shot { arrow: n[0], id: n[1], removed: n[2], crushed: n[3], stopped_pm: n[4], momentum: n[5], absorbed: n[6], pieces: n[8..].to_vec(), reached: None };
            if let Some(c) = cut {
                out.reached = Some(reached(&body[c + 3..])?);
            }
            return Some(Msg::Shot(out));
        }
        "loosed" | "fired" | "thrown" => {
            let n = ints(rest)?;
            if n.len() != 2 {
                return None;
            }
            return Some(match kind {
                "loosed" => Msg::Loosed { arrow: n[0], speed: n[1] },
                "fired" => Msg::Fired { round: n[0], speed: n[1] },
                _ => Msg::Thrown { item: n[0], speed: n[1] },
            });
        }
        "clash" | "met" => {
            let mut w = words(rest);
            let mut bite = None;
            if w.len() >= 2 && w[w.len() - 2] == "k" {
                let b = ints(w[w.len() - 1])?;
                if b.len() != 1 || b[0] < 0 {
                    return None;
                }
                bite = Some(b[0]);
                w.truncate(w.len() - 2);
            }
            let guard = match w.len() {
                8 => 0,
                11 | 14 => 2,
                12 | 15 => 3,
                _ => return None,
            };
            let tail_at = |at: usize, mark: &str, count: usize| -> Option<Vec<i64>> {
                if w.get(at) != Some(&mark) {
                    return None;
                }
                let t = ints(&w[at + 1..(at + 1 + count).min(w.len())].join(" "))?;
                if t.len() == count && t.iter().all(|&v| v >= 0) { Some(t) } else { None }
            };
            let parried = w.len() >= 14;
            let tail = if guard > 0 { tail_at(8, "g", guard) } else { None };
            let parry = if parried { tail_at(9 + guard, "p", 2) } else { None };
            if (guard > 0 && tail.is_none()) || (parried && parry.is_none()) {
                return None;
            }
            if !matches!(w[2], "T" | "S" | "B") {
                return None;
            }
            let n = ints(&[&w[..2], &w[3..8]].concat().join(" "))?;
            return Some(Msg::Clash(Clash {
                kind: kind.into(),
                attacker: n[0],
                defender: n[1],
                outcome: w[2].chars().next().unwrap(),
                at_pm: n[2],
                left_pm: n[3],
                dir: [n[4], n[5], n[6]],
                guard: tail.map(|t| (t[0], t[1], t.get(2).copied())),
                parry: parry.map(|p| (p[0], p[1])),
                bite,
            }));
        }
        "caps" => {
            let mut bodies = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line) {
                    // (cords: a line may end with its numb and cut-tendon bits)
                    if n.len() == 3 || ((4..=6).contains(&n.len()) && n[3] >= 0) {
                        bodies.insert(n[0], Caps { parts: n[1], caps: n[2], lungs_pm: if n.len() >= 4 { n[3] } else { 1000 } });
                    }
                }
            }
            return Some(Msg::Caps(bodies));
        }
        "pieces" | "pieces~" => {
            let mut pieces = BTreeMap::new();
            let mut gone = Vec::new();
            for line in rest.split('\n') {
                let w = words(line);
                if w.len() == 1 && w[0].len() > 1 && w[0].starts_with('-') && digits(&w[0][1..]) {
                    gone.push(w[0][1..].parse().unwrap_or(0));
                    continue;
                }
                if w.len() < 20 || w[0].is_empty() {
                    continue;
                }
                let head = ints(&w[..4].join(" "));
                let flags = ints(&[&w[5..6], &w[6..19]].concat().join(" "));
                let n = number(w[19]);
                let frozen = if n == 0.0 { Some(Vec::new()) } else { ints(&w[20..].join(" ")) };
                let (Some(head), Some(flags), Some(frozen)) = (head, flags, frozen) else { continue };
                if !is_int(n) || n < 0.0 || frozen.len() as f64 != n {
                    continue;
                }
                let mut at = [0; 7];
                at.copy_from_slice(&flags[1..8]);
                let mut vel = [0; 6];
                vel.copy_from_slice(&flags[8..14]);
                pieces.insert(head[0], Piece { kind: head[1], origin: head[2], born_ms: head[3], item: if w[4] == "-" { None } else { Some(w[4].to_string()) }, rested: flags[0] != 0, at, vel, frozen });
            }
            return Some(Msg::Pieces { pieces, delta: kind == "pieces~", gone });
        }
        "holds" => {
            let mut h = Holds::default();
            let (mut backs, mut hung, mut pouches) = (BTreeMap::new(), BTreeMap::<i64, Vec<(i64, Held)>>::new(), BTreeMap::<i64, Vec<(i64, Held)>>::new());
            for line in rest.split('\n') {
                let w = words(line);
                if w.len() == 5 && (w[1] == "hung" || w[1] == "pouch") {
                    let Some(n) = ints(&format!("{} {} {}", w[0], w[2], w[3])) else { continue };
                    if !weapon_id(w[4]) || w[4] == "-" {
                        continue;
                    }
                    let map = if w[1] == "hung" { &mut hung } else { &mut pouches };
                    map.entry(n[0]).or_default().push((n[1], Held { item: n[2], weapon: Some(w[4].into()) }));
                    continue;
                }
                if w.len() == 6 && w[1] == "in" {
                    let Some(n) = ints(&format!("{} {} {}", w[2], w[3], w[4])) else { continue };
                    if !weapon_id(w[5]) {
                        continue;
                    }
                    h.packs.entry(n[0]).or_default().push((n[1], Held { item: n[2], weapon: Some(w[5].into()) }));
                    continue;
                }
                if w.len() != 4 {
                    continue;
                }
                if w[1] == "with" {
                    if let Some(n) = ints(&format!("{} {}", w[2], w[3])) {
                        h.withs.insert(n[1], n[0]);
                    }
                    continue;
                }
                if w[1] == "back" {
                    if let Some(n) = ints(&format!("{} {}", w[0], w[2])) {
                        if weapon_id(w[3]) && w[3] != "-" {
                            backs.insert(n[0], Held { item: n[1], weapon: Some(w[3].into()) });
                        }
                    }
                    continue;
                }
                if w[1] == "belt" {
                    if let Some(n) = ints(&format!("{} {} {}", w[0], w[2], w[3])) {
                        h.belts.entry(n[0]).or_default().push((n[1], n[2]));
                    }
                    continue;
                }
                if w[1] == "stowed" {
                    if let Some(n) = ints(&format!("{} {}", w[0], w[2])) {
                        if weapon_id(w[3]) && w[3] != "-" {
                            h.stowed.insert(n[0], Held { item: n[1], weapon: Some(w[3].into()) });
                        }
                    }
                    continue;
                }
                if let Some(n) = ints(&w[..3].join(" ")) {
                    if weapon_id(w[3]) {
                        h.holds.insert((n[0], n[1]), Held { item: n[2], weapon: if w[3] == "-" { None } else { Some(w[3].into()) } });
                    }
                }
            }
            for list in h.belts.values_mut() {
                list.sort_by_key(|x| x.1);
            }
            for list in hung.values_mut() {
                list.sort_by_key(|x| x.0);
            }
            for list in pouches.values_mut() {
                list.sort_by_key(|x| x.0);
            }
            if !backs.is_empty() {
                h.backs = Some(backs);
            }
            if !hung.is_empty() {
                h.hung = Some(hung);
            }
            if !pouches.is_empty() {
                h.pouches = Some(pouches);
            }
            return Some(Msg::Holds(h));
        }
        "floor" | "arrows~" => {
            let mut f = Floor::default();
            let mut removed = Vec::new();
            let (mut in_stand, mut in_arrows, mut in_shed) = (false, false, false);
            for line in rest.split('\n') {
                match line {
                    "stand" => {
                        in_stand = true;
                        continue;
                    }
                    "armour" => {
                        in_stand = false;
                        continue;
                    }
                    "shed" => {
                        in_shed = true;
                        in_stand = false;
                        continue;
                    }
                    "arrows" => {
                        in_arrows = true;
                        in_stand = false;
                        in_shed = false;
                        continue;
                    }
                    _ => {}
                }
                let n = ints(line);
                if in_shed {
                    if let Some(n) = n.filter(|n| n.len() == 2) {
                        f.shed.insert(n[0], n[1]);
                    }
                } else if in_arrows {
                    let Some(n) = n else { continue };
                    let a = match (n[0], n.len()) {
                        (-1, 2) => {
                            removed.push(n[1]);
                            continue;
                        }
                        (6, 5) if kind == "floor" && n[1] >= 0 && n[1] + n[4] <= 1 << 32
                            && (0..=i64::from(u32::MAX)).contains(&n[2])
                            && n[3] >= 0 && n[4] >= 2 && n[3] + n[4] <= 256 => {
                            for i in 0..n[4] {
                                f.arrows.insert(n[1] + i, Arrow::Quiver { bow: n[2], slot: n[3] + i });
                            }
                            continue;
                        }
                        (0, 4) => Arrow::Quiver { bow: n[2], slot: n[3] },
                        (1, 3) => Arrow::Flying { by: n[2] },
                        (2, 9) => Arrow::Stuck { at: n[2..].to_vec() },
                        (3, 10) => Arrow::Lodged { body: n[2], part: n[3], cell: n[4..7].to_vec(), dir: n[7..].to_vec() },
                        (4, 9) => Arrow::Shield { item: n[2], at: n[3..6].to_vec(), dir: n[6..].to_vec() },
                        (5, 4) => Arrow::Carried { body: n[2], slot: n[3] },
                        _ => continue,
                    };
                    f.arrows.insert(n[1], a);
                } else if in_stand {
                    if let Some(n) = n.filter(|n| n.len() == 4) {
                        f.stand.entry(n[0]).or_default().push((n[1], n[2], n[3]));
                    }
                } else if let Some(n) = n {
                    if n.len() == 2 {
                        f.items.insert(n[0], n[1]);
                    } else if n.len() == 3 || n.len() == 4 {
                        f.armour.entry(n[0]).or_default().push(WornPiece { item: n[1], piece: n[2], suit: n.get(3).copied() });
                    }
                }
            }
            if kind == "arrows~" {
                return Some(Msg::Ammo { arrows: f.arrows, removed });
            }
            return Some(Msg::Floor(f));
        }
        "rack" => {
            let mut places = BTreeMap::new();
            for line in rest.split('\n') {
                let w = words(line);
                if w.len() != 3 {
                    continue;
                }
                let Some(place) = ints(w[0]) else { continue };
                if w[1] == "-" && w[2] == "-" {
                    places.insert(place[0], None);
                } else if let Some(item) = ints(w[1]) {
                    if weapon_id(w[2]) && w[2] != "-" {
                        places.insert(place[0], Some(Held { item: item[0], weapon: Some(w[2].into()) }));
                    }
                }
            }
            return Some(Msg::Rack(places));
        }
        "breaks" => {
            let mut breaks = Vec::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 5) {
                    breaks.push(Break { body: n[0], part: n[1], segment: n[2], level: n[3], y: n[4] });
                }
            }
            return Some(Msg::Breaks(breaks));
        }
        "stance" => {
            let mut s = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 8) {
                    s.insert(n[0], Stance { pos: [n[1], n[2], n[3]], yaw: n[4], pitch: n[5], roll: n[6], posture: n[7] });
                }
            }
            return Some(Msg::Stance(s));
        }
        "death" => {
            let mut deaths = BTreeMap::new();
            for line in rest.split('\n') {
                let w = words(line);
                if w.len() != 8 && w.len() != 10 && w.len() != 11 {
                    continue;
                }
                let Some(n) = ints(&format!("{} {} {}", w[0], w[1], w[7])) else { continue };
                if n[2] != 0 && n[2] != 1 {
                    continue;
                }
                let more = if w.len() == 10 { ints(&format!("{} {}", w[8], w[9])) } else { None };
                deaths.insert(n[0], Death {
                    attacker: n[1],
                    weapon: w[2].into(),
                    attack: w[3].into(),
                    variant: w[4].into(),
                    cause: w[5].into(),
                    contact: w[6].into(),
                    eye: n[2] == 1,
                    part: more.map(|m| (if m[0] == 255 { None } else { Some(m[0]) }, m[1] == 1)),
                    how: if w.len() == 11 { Some(w[10].into()) } else { None },
                });
            }
            return Some(Msg::Death(deaths));
        }
        "fighter" => {
            let n = ints(rest).filter(|n| n.len() == 5)?;
            return Some(Msg::Fighter { body: n[0], pos: [n[1], n[2], n[3]], yaw: n[4] });
        }
        "dm" => {
            let mut roster = BTreeMap::new();
            for line in rest.split('\n') {
                let l = line.trim();
                if let Some((id, name)) = l.split_once(' ') {
                    if digits(id) && !name.is_empty() {
                        roster.insert(id.parse().unwrap_or(0), name.to_string());
                    }
                }
            }
            return Some(Msg::Dm(roster));
        }
        "shove" => {
            let mut rows = Vec::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 3 || n.len() == 4) {
                    rows.push((n[0], [n[1] as f64 / 1000.0, n[2] as f64 / 1000.0], n.get(3) == Some(&1)));
                }
            }
            return if rows.is_empty() { None } else { Some(Msg::Shove(rows)) };
        }
        "dm-back" => {
            let n = ints(rest)?;
            let pos = |n: &[i64]| [n[0] as f64 / 1000.0, n[1] as f64 / 1000.0, n[2] as f64 / 1000.0];
            return match n.len() {
                4 => Some(Msg::DmBack { pos: pos(&n), body: Some(n[3]) }),
                3 => Some(Msg::DmBack { pos: pos(&n), body: None }),
                _ => None,
            };
        }
        "dm-ping" => return if digits(rest.trim()) { Some(Msg::DmPing(rest.trim().into())) } else { None },
        "dm-board" => {
            let lines: Vec<&str> = rest.split('\n').collect();
            let head = words(lines.first().copied().unwrap_or(""));
            if head.len() != 3 || !(head[0] == "play" || head[0] == "end") {
                return None;
            }
            let mut rows = Vec::new();
            for line in &lines[1..] {
                let w: Vec<&str> = line.trim().splitn(6, ' ').collect();
                if w.len() == 6 && digits(w[0]) && digits(w[1]) && digits(w[2]) && (digits(w[3]) || (w[3].starts_with('-') && digits(&w[3][1..]))) && (w[4] == "0" || w[4] == "1") && !w[5].is_empty() {
                    rows.push(BoardRow { kills: w[0].parse().unwrap(), deaths: w[1].parse().unwrap(), longest_ms: w[2].parse().unwrap(), grown_ppm: w[3].parse().unwrap(), seated: w[4] == "1", name: w[5].into() });
                }
            }
            return Some(Msg::DmBoard { over: head[0] == "end", left_ms: number(head[1]), goal: number(head[2]), rows });
        }
        "dm-fire" => {
            let n = ints(rest).filter(|n| n.len() == 8)?;
            let m = |i: usize| n[i] as f64 / 1000.0;
            return Some(Msg::DmFire { body: n[0], round: n[1], from: [m(2), m(3), m(4)], v: [m(5), m(6), m(7)] });
        }
        "dm-log" => return if rest.trim().is_empty() { None } else { Some(Msg::DmLog(rest.trim().into())) },
        "dm-respawn" => {
            return Some(Msg::DmRespawn(ints(rest).filter(|n| n.len() == 5).map(|n| (n[0], [n[1] as f64 / 1000.0, n[2] as f64 / 1000.0, n[3] as f64 / 1000.0], n[4] as f64 / 1000.0))));
        }
        "dm-bots" => return Some(Msg::DmBots(rest.split_ascii_whitespace().filter(|w| digits(w)).map(|w| w.parse().unwrap_or(0)).collect())),
        "life 0" | "life 1" => return Some(Msg::Life(kind == "life 1")),
        "figures" => {
            let mut f = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 7) {
                    f.insert(n[0], Figures { frame: n[1], muscle: n[2], fat: n[3], endurance: n[4], speed: n[5], weight: n[6] });
                }
            }
            return Some(Msg::Figures(f));
        }
        "eyes" => {
            let mut e = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 3 && n[1] >= 0 && n[2] >= 0) {
                    e.insert(n[0], [n[1], n[2]]);
                }
            }
            return Some(Msg::Eyes(e));
        }
        "grabs" => {
            let rows = rest.split('\n').filter_map(|line| ints(line).filter(|n| n.len() == 8)).map(|n| [n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7]]).collect();
            return Some(Msg::Grabs(rows));
        }
        "organs" => {
            let mut o = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 4 && n[1..].iter().all(|&v| v >= 0)) {
                    o.insert(n[0], Organs { retch_ago_ms: n[1], every_ms: n[2], breathless_ms: n[3] });
                }
            }
            return Some(Msg::Organs(o));
        }
        "grid" => {
            let lines: Vec<&str> = rest.split('\n').collect();
            let head = grid_head(lines.first().copied().unwrap_or(""))?;
            let (mut cells, mut changes) = (Vec::new(), Vec::new());
            for line in &lines[1..] {
                if line.starts_with("gridc ") {
                    if let Some(c) = grid_change(line) {
                        changes.push(c);
                    }
                    continue;
                }
                let w = words(line);
                if w[0] != "c" || w.len() < 15 || w.len() > 19 {
                    continue;
                }
                let n: Vec<f64> = w[1..].iter().map(|x| number(x)).collect();
                if !n.iter().all(|&x| is_int(x)) {
                    continue;
                }
                let n: Vec<i64> = n.iter().map(|&x| x as i64).collect();
                let g = |i: usize| n.get(i).copied().unwrap_or(0);
                cells.push(GridCell { ck: n[0], col: n[1], floor: n[2], mat: n[3], packed: n[4], loose: n[5], ice: n[6], water: n[7], kind: n[8], tint: n[9], flow: [n[10], n[11], n[12], n[13]], fell: g(14), dye: g(15), stain: g(16), bled: g(17) });
            }
            let h = |i: usize| head.get(i).copied().unwrap_or(0);
            return Some(Msg::Grid(Grid { epoch: h(0), step: h(1), rain: h(2), snow: h(3), fallen: h(4), fall_rem: h(5), cells, changes, wind: h(6), wind_dir: h(7), gust: h(8), drifted: h(9), drift_rem: h(10), drift_oct: h(11), fog: h(12) }));
        }
        "water" => {
            let lines: Vec<&str> = rest.split('\n').filter(|l| !l.trim().is_empty()).collect();
            let head = lines.first().map(|l| l.trim()).unwrap_or("");
            let shut = match head {
                "sluice 0" => false,
                "sluice 1" => true,
                _ => return None,
            };
            let mut levels = Vec::new();
            for line in &lines[1..] {
                if let Some(n) = ints(line).filter(|n| n.len() == 3 && n[0] >= 0) {
                    levels.push([n[0], n[1], n[2]]);
                }
            }
            return Some(Msg::Water { shut, levels });
        }
        "fire" => {
            let mut f = Fire::default();
            for line in rest.split('\n') {
                let w = words(line);
                let Some(n) = ints(&w[1..].join(" ")) else { continue };
                match (w[0], n.len()) {
                    ("b", 4) if n[0] >= 0 => {
                        f.blocks.insert(n[0], FireBlock { heat: n[1], lit: n[2] == 1, oil: n[3] });
                    }
                    ("s", 2) if n[0] >= 0 => {
                        f.smoke.insert(n[0], n[1]);
                    }
                    ("i", 3) if n[0] >= 0 => {
                        f.items.insert(n[0], (n[1] == 1, n[2]));
                    }
                    ("o", 4) if n[0] >= 0 => {
                        f.bodies.insert(n[0], FireBody { aflame: n[1], oiled: n[2] == 1, metal: n[3] });
                    }
                    _ => {}
                }
            }
            return Some(Msg::Fire(f));
        }
        "mech" => {
            let mut rows = Vec::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 6 && n[0] >= 0 && n[5] >= 0 && n[5] <= 2) {
                    rows.push(MechRow { mech: n[0], from: n[1], rate: n[2], start: n[3], stop: n[4], mode: n[5] });
                }
            }
            return Some(Msg::Mech(rows));
        }
        "lit" => {
            let w = words(rest);
            let body = number(w[0]);
            let what = w.get(1).copied().unwrap_or("");
            if !is_int(body) || !matches!(what, "torch" | "arrow" | "hot") {
                return None;
            }
            return Some(Msg::Lit { body: body as i64, what: what.into(), item: if what == "arrow" { Some(number(w.get(2).copied().unwrap_or("")) as i64) } else { None } });
        }
        "float" => {
            let mut f = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 2 && n[1] > 0) {
                    f.insert(n[0], n[1]);
                }
            }
            return Some(Msg::Float(f));
        }
        "weather" => {
            let n = ints(rest.trim()).filter(|n| n.len() == 12);
            return Some(Msg::Weather(n.map(|n| Weather { kind: n[0], windy: n[1], rain: n[2], snow: n[3], fog: n[4], wind: n[5], wind_dir: n[6], gust: n[7], hour_cm: n[8], start_cm: n[9], bouts: n[10], forced: n[11] })));
        }
        "warmth" => {
            let mut w = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 4 && n[1] >= 0) {
                    w.insert(n[0], [n[1], n[2], n[3]]);
                }
            }
            return Some(Msg::Warmth(w));
        }
        "pain" => {
            let mut p = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| n.len() == 7 && n[1..].iter().all(|&v| v >= 0)) {
                    p.insert(n[0], Pain { pain: n[1], wear_pm: n[2], flinch_ms: n[3], surge_ms: n[4], crash_ms: n[5], grit: n[6] });
                }
            }
            return Some(Msg::Pain(p));
        }
        "kind" => {
            let mut k = BTreeMap::new();
            for line in rest.split('\n') {
                let Some(n) = ints(line) else { continue };
                if n.len() == 3 && n[1] >= 0 && n[2] >= 0 {
                    k.insert(n[0], Kind { kind: n[1], form: n[2], look: None });
                } else if n.len() == 4 && n[1] >= 0 && n[2] >= 0 && n[3] >= 0 {
                    k.insert(n[0], Kind { kind: n[1], form: n[2], look: Some(n[3]) });
                }
            }
            return Some(Msg::Kind(k));
        }
        "blood" => {
            let mut b = BTreeMap::new();
            for line in rest.split('\n') {
                if let Some(n) = ints(line).filter(|n| (n.len() == 3 || n.len() == 4) && n[1] >= 0 && n[1] <= 1000) {
                    b.insert(n[0], Blood { pm: n[1], undead: n[2] == 1, clotting: n.get(3).copied().unwrap_or(1000) });
                }
            }
            return Some(Msg::Blood(b));
        }
        "wounds" | "wounds~" => {
            // (a Map keyed "body:seq": a key seen again keeps its first place)
            let mut wounds: Vec<Wound> = Vec::new();
            let mut gone = Vec::new();
            for line in rest.split('\n') {
                let Some(n) = ints(line) else { continue };
                if n.len() == 2 && kind == "wounds~" {
                    gone.push((n[0], n[1]));
                }
                if n.len() < 13 {
                    continue;
                }
                let w = Wound {
                    body: n[0],
                    seq: n[1],
                    part: n[2],
                    cell: [n[3], n[4], n[5]],
                    out: [n[6], n[7], n[8]],
                    size: n[9],
                    cls: n[10],
                    severed: n[11] != 0,
                    at_ms: n[12],
                    blood: if n.len() >= 17 { Some((n[13], n[14] != 0, n[15] != 0, n[16] != 0)) } else { None },
                    rolls: n.get(17).copied(),
                    spilled: n.get(18).map(|&v| v != 0),
                    plugged: n.get(19).map(|&v| v != 0),
                };
                if let Some(slot) = wounds.iter_mut().find(|x| x.body == w.body && x.seq == w.seq) {
                    *slot = w;
                } else {
                    wounds.push(w);
                }
            }
            return Some(if kind == "wounds" { Msg::Wounds(wounds) } else { Msg::WoundsChanged { wounds, gone } });
        }
        _ => {}
    }
    if let Some(c) = kind.strip_prefix("gridc ") {
        let _ = c;
        return grid_change(kind).map(Msg::GridChange);
    }
    if let Some(s) = kind.strip_prefix("gridt ") {
        let st = number(s);
        return if is_int(st) { Some(Msg::GridClock(st as i64)) } else { None };
    }
    if kind.starts_with("gridh ") {
        let w: Vec<f64> = kind.split(' ').map(number).collect();
        return if w.len() == 3 && is_int(w[1]) && is_int(w[2]) { Some(Msg::GridSum { step: w[1] as i64, sum: w[2] as i64 }) } else { None };
    }
    None
}

fn u32le(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]])
}
fn i16le(b: &[u8], at: usize) -> i16 {
    i16::from_le_bytes([b[at], b[at + 1]])
}

fn decode_paint(b: &[u8]) -> Option<Msg> {
    if b.len() < 5 {
        return None;
    }
    let count = u32le(b, 1);
    let mut out = Vec::new();
    let mut at = 5;
    for _ in 0..count {
        if at >= b.len() {
            return None;
        }
        let tag = b[at];
        if tag == 0 && at + 10 <= b.len() {
            out.push(Paint::Body { body: u32le(b, at + 1), part: b[at + 5], x: b[at + 6] as i8, y: b[at + 7] as i8, z: b[at + 8] as i8, s: b[at + 9] });
            at += 10;
        } else if tag == 1 && at + 7 <= b.len() {
            out.push(Paint::Arena { surface: b[at + 1], u: i16le(b, at + 2), v: i16le(b, at + 4), s: b[at + 6] });
            at += 7;
        } else if tag == 2 && at + 11 <= b.len() {
            out.push(Paint::Face { block: u32le(b, at + 1), face: b[at + 5], u: i16le(b, at + 6), v: i16le(b, at + 8), s: b[at + 10] });
            at += 11;
        } else {
            return None;
        }
    }
    Some(Msg::Paint(out))
}

/// The pose frame's angles per body (dm.js's DOFS).
pub const DOFS: usize = 35;

fn decode_poses(b: &[u8]) -> Option<Msg> {
    if b.len() < 2 || b[0] != 7 {
        return None;
    }
    let count = b[1] as usize;
    let each = 1 + 4 + 12 + 2 * (4 + DOFS);
    if b.len() < 2 + count * each {
        return None;
    }
    let mut rows = Vec::new();
    for i in 0..count {
        let mut o = 2 + i * each;
        let body = b[o];
        let t = u32le(b, o + 1);
        o += 5;
        let pos = [0, 1, 2].map(|k| i32::from_le_bytes([b[o + 4 * k], b[o + 4 * k + 1], b[o + 4 * k + 2], b[o + 4 * k + 3]]) as f64 / 1000.0);
        o += 12;
        let s = |k: usize| i16le(b, o + 2 * k);
        let cdeg = (0..DOFS).map(|k| s(4 + k)).collect();
        rows.push(PoseRow { body, t, pos, yaw: s(0) as f64 / 1000.0, lift: s(1) as f64 / 1000.0, pitch: s(2) as f64 / 1000.0, roll: s(3) as f64 / 1000.0, cdeg });
    }
    Some(Msg::Poses(rows))
}

const HEADER: usize = 9;

const ITEM_RECORD: usize = 15;

fn item_voxel(b: &[u8], at: usize, stride: usize) -> ItemVoxel {
    let byte = |i: usize| b[at + i * stride];
    let coord = |i| i16::from_le_bytes([byte(i), byte(i + 1)]);
    ItemVoxel {
        x: coord(0), y: coord(2), z: coord(4),
        material: byte(6), purpose: byte(7), zone: byte(8), state: byte(9), mark: byte(10),
        rgb: [byte(11), byte(12), byte(13)], part: byte(14),
    }
}

// Like net.js, keep Fold3's sparse keys (key minus row index on the wire)
// only for worn pieces. A plain item frame drops any previous baseline.
fn decode_item(b: &[u8], item: u32, count: usize) -> Option<Msg> {
    let keyed = b[0] == 136;
    let columns = b[0] != 5;
    let start = if keyed { HEADER + 8 } else { HEADER };
    let stride = if columns { count } else { 1 };
    let size = start + count * if keyed { ITEM_RECORD + 2 } else { ITEM_RECORD };
    if b.len() < size || (columns && b.len() != size) || (keyed && count > 65536) {
        return None;
    }
    let baseline = if keyed {
        let mut keys = Vec::with_capacity(count);
        let base = start + count * ITEM_RECORD;
        for i in 0..count {
            let delta = u16::from_le_bytes([b[base + i], b[base + i + count]]);
            let key = delta.checked_add(i as u16)?;
            if keys.last().is_some_and(|&last| key <= last) {
                return None;
            }
            keys.push(key);
        }
        Some((u64::from_le_bytes(b[HEADER..start].try_into().ok()?), keys))
    } else {
        None
    };
    let voxels = (0..count).map(|i| {
        item_voxel(b, start + if columns { i } else { i * ITEM_RECORD }, stride)
    }).collect();
    Some(Msg::ItemVoxels { item, voxels, baseline })
}

fn decode_patch(b: &[u8], item: u32, count: usize) -> Option<Msg> {
    let mut at = HEADER + 16;
    if count > 65536 || b.len() < at + count * 3 {
        return None;
    }
    let before = u64::from_le_bytes(b[HEADER..HEADER + 8].try_into().ok()?);
    let epoch = u64::from_le_bytes(b[HEADER + 8..at].try_into().ok()?);
    if epoch <= before {
        return None;
    }
    let mut changes = Vec::with_capacity(count);
    for _ in 0..count {
        let key = u16::from_le_bytes(b.get(at..at + 2)?.try_into().ok()?);
        let op = *b.get(at + 2)?;
        if changes.last().is_some_and(|&(last, _)| key <= last) {
            return None;
        }
        at += 3;
        let voxel = match op {
            0 => None,
            1 if at + ITEM_RECORD <= b.len() => {
                let v = item_voxel(b, at, 1);
                at += ITEM_RECORD;
                Some(v)
            }
            _ => return None,
        };
        changes.push((key, voxel));
    }
    (at == b.len()).then_some(Msg::ItemPatch { item, before, epoch, changes })
}

pub fn decode_binary(b: &[u8]) -> Option<Msg> {
    let kind = *b.first()?;
    if kind == 3 {
        return decode_paint(b);
    }
    if kind == 7 {
        return decode_poses(b);
    }
    if b.len() < HEADER {
        return None;
    }
    let body = u32le(b, 1);
    let count = u32le(b, 5) as usize;
    match kind {
        5 | 133 | 136 => return decode_item(b, body, count),
        9 => return decode_patch(b, body, count),
        1 | 2 | 129 | 130 => {}
        _ => return None,
    }
    let columns = kind & 128 != 0;
    let size = HEADER + 7 * count;
    if b.len() < size || (columns && b.len() != size) {
        return None;
    }
    let stride = if columns { count } else { 1 };
    let vox = |i: usize| {
        let at = HEADER + if columns { i } else { 7 * i };
        let byte = |k: usize| b[at + k * stride];
        Voxel { part: byte(0), x: byte(1) as i8, y: byte(2) as i8, z: byte(3) as i8, tissue: byte(4), state: byte(5), mark: byte(6) }
    };
    if kind & 127 == 1 {
        Some(Msg::Snapshot { body, voxels: (0..count).map(vox).collect() })
    } else {
        let changes = (0..count).map(vox).map(|v| (v, v.state == 255)).collect();
        Some(Msg::Changes { body, changes })
    }
}
