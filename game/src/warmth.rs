//! Rules as data, slice 4: the server judges warmth
//! (`docs/superpowers/specs/2026-12-10-rules-as-data-design.md`, section 7).
//!
//! Each body's warmth inputs (its soak, the wind at its head, the fires'
//! heat at its chest, its effort and a roof over it: [`cold::Facts`]) were
//! worked out by the page that played it and sent in a `warm` line. They
//! are worked out here, by the page's rules ported line for line
//! (`cold.js`, `rain.js`'s soak, `gale.js`'s wind and shelter, `sky.js`'s
//! sky map, `firelight.js`'s lights, the page's `coldFacts`), from what the
//! stores hold: where each body is (the motion store's `poses`), the run's
//! weather and the grid (its rain, snow, wind and time; the water and snow
//! under a body), the water's basins, the fire (the same `fire` frame the
//! pages are sent), what each body holds and wears, and the place's
//! blocks. One rule for every body, players and bots alike.
//!
//! - **The tick** ([`tick`]): every [`TICK_MS`] while a page is on the
//!   store (the hub's `warmth` thread), every live body with a pose gets
//!   its facts; [`cold::warm`] settles each chill and sets its rate (one
//!   transaction, as a `warm` line's was); the `warmth` frame goes to every
//!   page on the store.
//! - **What the server keeps between ticks** (in memory, per store; a
//!   restart starts it dry and at rest, as a reload did): each body's soak
//!   by the rain and by the snow, and its effort, eased as the page eased
//!   them.
//! - **The check** ([`check`]): a page in check mode (`?warmcheck`) sends
//!   its old `warm` line; it is not applied: the server answers a
//!   `warmcheck` frame with the page's facts and its own side by side.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock, Weak};

use fold3::schema::Db;

use crate::cold::Facts;
use crate::matter::Changes;
use crate::motion::Moved;
use crate::place::Built;
use crate::schema::{Arena, ArenaRead, BodyId, Place};

/// ms between the server's warmth ticks (the page sent its line every 500).
pub const TICK_MS: u64 = 500;

// ---------------------------------------------------------------------------
// The page's constants, as its files have them.

/// sky.js: the sky map's columns (mm) and a column with nothing in it (m).
const SKY_CELL_MM: i32 = 250;
const LOW: f64 = -100.0;
/// main.js: a head over the feet (m), standing and down; a chest.
const HEAD_UP: f64 = 1.6;
const HEAD_DOWN: f64 = 0.3;
const CHEST_UP: f64 = 1.2;
const CHEST_DOWN: f64 = 0.25;
/// main.js's drying by a fire: the chest it heats (m).
const DRY_CHEST_UP: f64 = 1.1;
/// rain.js: the rain soaks a body open at this height (m).
const RAIN_UP: f64 = 1.8;
/// gale.js: the points upwind looked at (m), a lee's reach (× the height),
/// what a roof leaves of the wind and how far over a point it is a roof.
const LOOKS: [f64; 6] = [0.4, 0.9, 1.6, 2.6, 4.0, 6.0];
const LEE: f64 = 6.0;
const ROOF_KEEP: f64 = 0.12;
const ROOF_OVER: f64 = 0.3;
const KNOT_S: f64 = 1.7;
const LULL: f64 = 0.4;
const RISE: f64 = 0.8;
const WANDER: f64 = 0.3;
const WANDER_S: f64 = 47.0;
const SWING: f64 = 0.12;
/// cold.js: effort eases over this (s); a fire's heat.
const EFFORT_S: f64 = 6.0;
const HEAT_POWER: f64 = 2.0;
const HEAT_REACH: f64 = 1.0;
const HEAT_PER: f64 = 1.0;
const AFLAME: f64 = 3.0;
/// firelight.js: the flame's colour's sum (rgb 1, 0.56, 0.24) and hot
/// metal's (1, 0.32, 0.08): a light's power is its kind's × that.
const FLAME_SUM: f64 = 1.8;
const HOT_SUM: f64 = 1.4;
const TORCH_POWER: f64 = 2.6;
const LAMP_POWER: f64 = 3.0;
const LAMP_OFF: f64 = 0.2;
/// (the inn, 2026-12-23) the fires that burn day and night: a fire bowl
/// and a bank of candles (`day` of their strength at noon), a hearth.
const BRAZIER_POWER: f64 = 5.5;
const BRAZIER_DAY: f64 = 0.4;
const CANDLE_POWER: f64 = 1.3;
const CANDLE_DAY: f64 = 0.35;
const CANDLE_SUM: f64 = 1.78; // its colour's: rgb 1, 0.54, 0.24
const HEARTH_POWER: f64 = 5.0;
const HOT_POWER: f64 = 0.35;
const BODY_POWER: f64 = 2.4;
const BODY_PER: f64 = 0.4;
const BLOCK_LEAST: f64 = 0.9;
const BLOCK_PER: f64 = 5.0;
const BLOCK_MOST: f64 = 5.0;
const BLOCK_OIL: f64 = 1.3;
const BLOCK_LIFT: f64 = 0.3;
const JOIN: f64 = 1.2;
const LIFT: f64 = 0.12;
const LAMP_LIT: [f64; 2] = [0.14, 0.04];
const SUN_TILT: f64 = 0.5;
/// main.js's coldFrame: the snow soaks an open body in 150 s at full
/// strength and dries in 600; a fire dries a soak in 90 s a unit.
const SNOW_WET_S: f64 = 150.0;
const SNOW_DRY_S: f64 = 600.0;
const FIRE_DRY_S: f64 = 90.0;
/// movement.js: the run (m/s, sv_maxspeed 320 / 40) and walking's share
/// of it; the clone's "ran" is faster than its walk by 0.05.
const RUN_M_S: f64 = 8.0;
const WALK_SHARE: f64 = 0.35;
/// **Guess:** where a held thing's tip is, the page's drawn hand having no
/// match here: the hand this far out (m) and up from the feet, the thing
/// pointing up and out at this share of its length each way.
const HAND_OUT: f64 = 0.3;
const HAND_UP: f64 = 1.05;
const TIP_UP: f64 = 0.75;
const TIP_OUT: f64 = 0.6;
/// A pose older than this (ms) is a body standing still (its velocity
/// stale: a still body sends no new pose).
const STILL_MS: u64 = 300;
/// ms a speed is measured over (a pose's own velocity jitters with the
/// gait); **guess:** a swing's recovery after its blow (the page counts it
/// as swinging; the poise flag ends with the blow).
const SPEED_MS: u64 = 300;
const RECOVER_MS: u64 = 400;

// ---------------------------------------------------------------------------
// The pure rules.

/// sky.js's `topAt`: the highest top (m) of a block over the sky map's
/// column holding (x, z) m (a block counts for a column whose centre it
/// covers); [`LOW`] outside the field or over nothing.
pub fn sky_top(b: &Built, ch: &Changes, x: f64, z: f64) -> f64 {
    let [fx0, _, fz0, fx1, _, fz1] = b.plan.field;
    let (w, d) = ((fx1 - fx0 + SKY_CELL_MM - 1) / SKY_CELL_MM, (fz1 - fz0 + SKY_CELL_MM - 1) / SKY_CELL_MM);
    let i = ((x * 1000.0 - f64::from(fx0)) / f64::from(SKY_CELL_MM)).floor();
    let j = ((z * 1000.0 - f64::from(fz0)) / f64::from(SKY_CELL_MM)).floor();
    if i < 0.0 || j < 0.0 || i >= f64::from(w.max(1)) || j >= f64::from(d.max(1)) {
        return LOW;
    }
    let (cx, cz) = (fx0 + i as i32 * SKY_CELL_MM + SKY_CELL_MM / 2, fz0 + j as i32 * SKY_CELL_MM + SKY_CELL_MM / 2);
    let mut top = LOW;
    b.near_ids(cx, cz, cx, cz, |id| {
        if let Some(o) = crate::matter::box_of(b, ch, id)
            && o[0] <= cx
            && cx < o[3]
            && o[2] <= cz
            && cz < o[5]
        {
            top = top.max(f64::from(o[4]) / 1000.0);
        }
    });
    top
}

/// rain.js's `open`: nothing over p (m) but within 5 cm.
fn open(b: &Built, ch: &Changes, p: [f64; 3]) -> bool {
    sky_top(b, ch, p[0], p[2]) <= p[1] + 0.05
}

/// grid.js's mix (gale.js's draws).
fn mix(h: u32, v: u32) -> u32 {
    let x = h ^ v.wrapping_mul(0x9e37_79b1);
    let x = (x ^ (x >> 15)).wrapping_mul(0x85eb_ca6b);
    x ^ (x >> 13)
}

fn draw(n: f64, seed: u32) -> f64 {
    f64::from(mix(seed, n as i64 as i32 as u32)) / 4_294_967_296.0
}

/// gale.js's smooth noise through draws at whole knots (0..1).
fn smooth(x: f64, seed: u32) -> f64 {
    let n = x.floor();
    let f = x - n;
    let s = f * f * (3.0 - 2.0 * f);
    draw(n, seed) * (1.0 - s) + draw(n + 1.0, seed) * s
}

/// gale.js's `gustAt`: the gust's factor at the grid's time `t` (s).
pub fn gust_at(t: f64, gust: f64) -> f64 {
    let g = gust.clamp(0.0, 1.0);
    let big = smooth(t / KNOT_S, 0x6a57);
    let flutter = smooth(t / (KNOT_S * 0.27), 0x1f3b) - 0.5;
    (1.0 + g * (-LULL + (LULL + RISE) * big * big + 0.25 * flutter)).max(0.2)
}

/// The wind in the open at the grid's time: its share of `gale.speed`
/// (the strength × the gust) and the way it blows ([x, z] unit).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wind {
    pub share: f64,
    pub dir: [f64; 2],
}

/// gale.js's `frame` without its easing: the grid's wind (`pm`, toward
/// `dir_deg`, gusting `gust_pm`) at time `t` (s).
pub fn wind_now(pm: u16, dir_deg: u16, gust_pm: u16, t: f64) -> Wind {
    let gust = gust_at(t, f64::from(gust_pm.min(1000)) / 1000.0);
    let angle = f64::from(dir_deg % 360).to_radians();
    let bearing = angle + WANDER * (smooth(t / WANDER_S, 0x2c11) * 2.0 - 1.0) + SWING * (gust - 1.0);
    Wind { share: f64::from(pm.min(1000)) / 1000.0 * gust, dir: [bearing.cos(), bearing.sin()] }
}

/// gale.js's `keep`: the share of the open wind at p (m): a roof over it,
/// the lee of a top upwind.
pub fn wind_keep(b: &Built, ch: &Changes, w: &Wind, p: [f64; 3]) -> f64 {
    let own = sky_top(b, ch, p[0], p[2]);
    let kept = if own > p[1] + ROOF_OVER { ROOF_KEEP } else { 1.0 };
    let mut lee: f64 = 0.0;
    for d in LOOKS {
        let h = sky_top(b, ch, p[0] - w.dir[0] * d, p[2] - w.dir[1] * d) - p[1];
        if h > 0.05 {
            lee = lee.max((1.0 - d / (LEE * h)).clamp(0.0, 1.0));
        }
    }
    kept * (1.0 - 0.9 * lee)
}

/// A light that warms: where (m) and its power (firelight.js's, its
/// colour's sum times its kind's strength).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Light {
    pub p: [f64; 3],
    pub power: f64,
}

/// cold.js's `heat`: the fires' heat at p (a body aflame: [`AFLAME`]).
pub fn heat(lights: &[Light], p: [f64; 3], aflame: bool) -> f64 {
    if aflame {
        return AFLAME;
    }
    let mut h = 0.0;
    for l in lights {
        if l.power <= 0.0 {
            continue;
        }
        let reach = HEAT_REACH + l.power * HEAT_PER;
        let d = ((l.p[0] - p[0]).powi(2) + (l.p[1] - p[1]).powi(2) + (l.p[2] - p[2]).powi(2)).sqrt();
        if d >= reach {
            continue;
        }
        let f = 1.0 - d / reach;
        h += l.power / HEAT_POWER * f * f;
    }
    h.min(2.5)
}

/// cold.js's `wet`: the soak (0..1), the water over the feet (m), the
/// loose snow at them (m, against `shin`) → 0..2.
pub fn wet(soak: f64, wading: f64, snow: f64, shin: f64) -> f64 {
    let w = soak.clamp(0.0, 1.0);
    let water = wading.max(0.0);
    let legs = if water > 0.0 { (water / 1.0).min(1.0) + if water > 1.2 { 1.0 } else { 0.0 } } else { 0.0 };
    let drift = if snow > 0.0 { (0.3 * snow / shin.max(0.05)).min(0.3) } else { 0.0 };
    (w.max(legs).max(drift) + 0.25 * w.min(legs)).min(2.0)
}

/// What a body is doing, as far as its effort goes (main.js's `doing`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Doing {
    /// a swing (its wind-up, hold or blow) or a dash
    pub hard: bool,
    pub swimming: bool,
    pub running: bool,
    pub guarding: bool,
    /// m/s across the ground
    pub speed: f64,
}

/// cold.js's `effort`'s aim: what the body's effort eases toward.
pub fn effort_want(d: &Doing) -> f64 {
    if d.hard {
        1.0
    } else if d.swimming {
        0.9
    } else if d.running {
        0.75
    } else {
        (d.speed.max(0.0) / 4.0 * 0.5).min(0.4) + if d.guarding { 0.15 } else { 0.0 }
    }
}

/// cold.js's `effort`'s easing over `dt` s.
pub fn ease_effort(was: f64, want: f64, dt: f64) -> f64 {
    was + (want - was) * (dt.max(0.0) / EFFORT_S).min(1.0)
}

/// sky.js's sun's height (its direction's y) at `hour` (0..24).
fn sun_y(hour: f64) -> f64 {
    let a = std::f64::consts::PI * (hour.rem_euclid(24.0) - 6.0) / 12.0;
    a.sin() * SUN_TILT.cos()
}

/// firelight.js's `lampShare`: how lit the place's lamps are at `hour`.
pub fn lamp_share(hour: f64) -> f64 {
    let t = ((LAMP_LIT[0] - sun_y(hour)) / (LAMP_LIT[0] - LAMP_LIT[1])).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// A fire of the place's that burns day and night, by its anchor's name:
/// its light's power, the lamps `share` lit; None for the rest.
fn place_fire(name: &str, share: f64) -> Option<f64> {
    if name.starts_with("hearth-") {
        Some(HEARTH_POWER * FLAME_SUM)
    } else if name.starts_with("brazier-") {
        Some(BRAZIER_POWER * share.max(BRAZIER_DAY) * FLAME_SUM)
    } else if name.starts_with("candle-") {
        Some(CANDLE_POWER * share.max(CANDLE_DAY) * CANDLE_SUM)
    } else {
        None
    }
}

/// The facts' integers as the page's `Cold.line` rounded and held them.
pub fn facts_of(wet: f64, wind: f64, fire: f64, effort: f64, roof: bool) -> Facts {
    let n = |x: f64, most: u16| (x * 1000.0).round().clamp(0.0, f64::from(most)) as u16;
    Facts { wet: n(wet, 2000), wind: n(wind, 1500), fire: n(fire, 5000), effort: n(effort, 1000), roof }
}

// ---------------------------------------------------------------------------
// What the server keeps between ticks.

#[derive(Clone, Copy, Debug, Default)]
struct Kept {
    rain: f64,
    snow: f64,
    effort: f64,
    /// what its effort eases toward now
    want: f64,
    /// the server time this body was last worked out to (ms)
    at_ms: u64,
    /// its facts then
    facts: Facts,
    /// (the check's note) its speed (m/s) and poise flags then
    speed: f64,
    poise: u8,
    /// a swing's recovery lasts until (server ms)
    swung_ms: u64,
}

#[derive(Clone, Default)]
struct State {
    bodies: HashMap<BodyId, Kept>,
    last_ms: u64,
    /// (the inn) a hot dish's heat in a body, and until when (server ms)
    fed: HashMap<BodyId, (f64, u64)>,
}

type Entry = (Weak<Db<Arena>>, Arc<Mutex<State>>);

fn state_of(db: &Arc<Db<Arena>>) -> Arc<Mutex<State>> {
    static STATES: OnceLock<Mutex<Vec<Entry>>> = OnceLock::new();
    let mut all = STATES.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|(w, _)| w.strong_count() > 0);
    if let Some((_, s)) = all.iter().find(|(w, _)| std::ptr::eq(w.as_ptr(), Arc::as_ptr(db))) {
        return s.clone();
    }
    let s = Arc::new(Mutex::new(State::default()));
    all.push((Arc::downgrade(db), s.clone()));
    s
}

/// (the inn, [`crate::board`]) `body` has had a hot dish: `heat` is added
/// to the fires' till `until_ms`.
pub fn fed(db: &Arc<Db<Arena>>, body: BodyId, heat: f64, until_ms: u64) {
    let s = state_of(db);
    let mut s = s.lock().unwrap_or_else(|e| e.into_inner());
    s.fed.insert(body, (heat, until_ms));
}

/// (the inn) `body` slept dry: its soak gone, its effort at rest.
pub fn dried(db: &Arc<Db<Arena>>, body: BodyId) {
    let s = state_of(db);
    let mut s = s.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(k) = s.bodies.get_mut(&body) {
        (k.rain, k.snow, k.effort) = (0.0, 0.0, 0.0);
    }
}

// ---------------------------------------------------------------------------
// The scene: what one tick reads.

/// One body as the tick sees it.
struct Seen {
    body: BodyId,
    feet: [f64; 3],
    yaw: f64,
    down: bool,
    aflame: bool,
    guarding: bool,
    /// the water over its feet (m): a basin's or the grid's; or 0.02 for a
    /// film the grid holds there (main.js's)
    wading: f64,
    /// the snow at its feet: (depth, loose) m
    snow: Option<(f64, f64)>,
    /// its poses since it was last worked out (server ms, pose)
    poses: Vec<(u64, Moved)>,
    /// its poses in the motion store's window (for its speed)
    window: Vec<(u64, Moved)>,
    latest: Moved,
    latest_ms: u64,
}

fn m3(mm: [i32; 3]) -> [f64; 3] {
    mm.map(|v| f64::from(v) / 1000.0)
}

/// The `fire` frame's lines (the page's `Fire.set`): burning blocks (id,
/// lit, oil), lit or hot things (item, lit, heat) and bodies aflame.
struct FireNow {
    blocks: Vec<(u32, bool, i64)>,
    items: Vec<(crate::schema::ItemId, bool, i64)>,
    aflame: HashSet<BodyId>,
}

fn fire_now(frame: &str) -> FireNow {
    let mut f = FireNow { blocks: Vec::new(), items: Vec::new(), aflame: HashSet::new() };
    for line in frame.lines().skip(1) {
        let w: Vec<&str> = line.split_whitespace().collect();
        let n = |i: usize| w.get(i).and_then(|s| s.parse::<i64>().ok()).unwrap_or(0);
        match w.first() {
            Some(&"b") => f.blocks.push((n(1) as u32, n(3) != 0, n(4))),
            Some(&"i") => f.items.push((n(1) as crate::schema::ItemId, n(2) != 0, n(3))),
            Some(&"o") if n(2) != 0 => {
                f.aflame.insert(n(1) as BodyId);
            }
            _ => {}
        }
    }
    f
}

/// Where a held thing's tip is (a guess: [`HAND_OUT`]..[`TIP_OUT`]).
fn held_tip(feet: [f64; 3], yaw: f64, down: bool, len: f64) -> [f64; 3] {
    let f = [-yaw.sin(), -yaw.cos()];
    let up = if down { 0.3 } else { HAND_UP + len * TIP_UP };
    let out = HAND_OUT + len * TIP_OUT;
    [feet[0] + f[0] * out, feet[1] + up, feet[2] + f[1] * out]
}

/// firelight.js's `gather`, its powers and places (no flicker: the heat
/// reads only the power): the burning blocks (near ones as one), the lit
/// and hot things where they are, a light for each body aflame, the oil
/// aflame on the grid (its first two flames as one), the lamps by the hour.
fn lights(r: &ArenaRead<'_>, b: &Built, ch: &Changes, fire: &FireNow, seen: &[Seen], oil: &[[i32; 6]], hour: f64, burns_at: i64) -> fold3::Result<Vec<Light>> {
    let mut out = Vec::new();
    // the burning blocks, those near one another as one fire
    struct Group {
        p: [f64; 3],
        w: f64,
        power: f64,
    }
    let mut groups: Vec<Group> = Vec::new();
    for &(id, lit, oil_ml) in &fire.blocks {
        if !lit {
            continue;
        }
        let Some(bx) = crate::matter::box_of(b, ch, id) else { continue };
        let bx = bx.map(|v| f64::from(v) / 1000.0);
        let area = ((bx[3] - bx[0]) * (bx[5] - bx[2])).max(0.0);
        let power = (BLOCK_LEAST + BLOCK_PER * area).min(BLOCK_MOST) * if oil_ml > 0 { BLOCK_OIL } else { 1.0 };
        let p = [(bx[0] + bx[3]) / 2.0, bx[4] + BLOCK_LIFT, (bx[2] + bx[5]) / 2.0];
        let near = groups.iter_mut().find(|g| ((g.p[0] / g.w - p[0]).powi(2) + (g.p[1] / g.w - p[1]).powi(2) + (g.p[2] / g.w - p[2]).powi(2)).sqrt() <= JOIN);
        match near {
            Some(g) => {
                for k in 0..3 {
                    g.p[k] += p[k] * power;
                }
                g.w += power;
                g.power += power;
            }
            None => groups.push(Group { p: p.map(|v| v * power), w: power, power }),
        }
    }
    for g in &groups {
        out.push(Light { p: g.p.map(|v| v / g.w), power: (2.0 * BLOCK_MOST).min(g.power) * FLAME_SUM });
    }
    // lit things and hot metal where they are
    let where_body = |body: BodyId| seen.iter().find(|s| s.body == body);
    for &(item, lit, h) in &fire.items {
        if !lit && h < burns_at {
            continue;
        }
        let Some(row) = r.items.get(&item)? else { continue };
        let len = r.weapons.get(&row.weapon)?.map_or(0.4, |w| f64::from(w.length_mm) / 1000.0);
        let tip = match &row.at {
            Place::Held { body, .. } => match where_body(*body) {
                Some(s) => held_tip(s.feet, s.yaw, s.down, len),
                None => continue,
            },
            Place::Rack(place) => match crate::fire::SCONCES.iter().chain(crate::fire::SHELVES.iter()).find(|(_, p)| p == place).and_then(|(name, _)| b.anchor(name)) {
                Some(a) => [f64::from(a[0]) / 1000.0, f64::from(a[1]) / 1000.0 + len, f64::from(a[2]) / 1000.0],
                None => continue,
            },
            Place::Floor(piece) => match r.pieces.get(piece)? {
                Some(p) => m3([p.at[0], p.at[1], p.at[2]]),
                None => continue,
            },
            Place::Stuck { at } => m3([at[0], at[1], at[2]]),
            _ => continue,
        };
        if lit {
            out.push(Light { p: [tip[0], tip[1] + LIFT, tip[2]], power: TORCH_POWER * FLAME_SUM });
        } else {
            out.push(Light { p: tip, power: HOT_POWER * HOT_SUM });
        }
    }
    // a body aflame: one light, its flames' middle (main.js's fireExtra)
    for s in seen {
        if !s.aflame {
            continue;
        }
        let Some(bits) = r.burning.get(&s.body)?.map(|f| f.aflame) else { continue };
        let n = bits.count_ones() as usize;
        let count = (1 + (n >> 1)).min(6);
        let tall = if s.down { 0.3 } else { 1.7 };
        let mut p = [0.0; 3];
        for i in 0..count {
            let a = i as f64 * 2.3;
            p[0] += s.feet[0] + 0.15 * a.sin();
            p[1] += s.feet[1] + 0.1 + tall * (i as f64 + 0.5) / count as f64;
            p[2] += s.feet[2] + 0.15 * a.cos();
        }
        out.push(Light { p: p.map(|v| v / count as f64), power: (BODY_POWER + BODY_PER * count as f64) * FLAME_SUM });
    }
    // the oil aflame: its first two flames light as one body's
    if !oil.is_empty() {
        let n = oil.len().min(2);
        let mut p = [0.0; 3];
        for f in &oil[..n] {
            p[0] += f64::from(f[0] + f[3]) / 2000.0;
            p[1] += f64::from(f[4]) / 1000.0 + 0.08;
            p[2] += f64::from(f[2] + f[5]) / 2000.0;
        }
        out.push(Light { p: p.map(|v| v / n as f64), power: (BODY_POWER + BODY_PER * n as f64) * FLAME_SUM });
    }
    // the place's lamps, by the hour; its fire bowls, candles and hearths
    // day and night
    let share = lamp_share(hour);
    for (name, a) in &b.plan.anchors {
        let p = [f64::from(a[0]) / 1000.0, f64::from(a[1]) / 1000.0, f64::from(a[2]) / 1000.0];
        if let Some(power) = place_fire(name, share) {
            out.push(Light { p, power });
        } else if share > 0.0 && name.starts_with("lamp-") {
            let yaw = f64::from(a[3]) / 1000.0;
            out.push(Light { p: [p[0] + yaw.sin() * LAMP_OFF, p[1], p[2] + yaw.cos() * LAMP_OFF], power: LAMP_POWER * share * FLAME_SUM });
        }
    }
    Ok(out)
}

/// Each live body's facts now, and the kept soaks and efforts moved on.
/// The motion store's poses; the grid's lock taken first, then the store
/// read (never inside a transaction).
fn work_out(db: &Arc<Db<Arena>>, now_ms: u64, keep: bool) -> Result<(u16, Vec<(BodyId, Facts)>), String> {
    let motion = crate::motion::of(db);
    let latest = motion.everyone();
    let b = crate::place::get();
    let host = crate::grid::host_of(db);
    let mut guard = host.as_ref().map(|h| h.lock().unwrap_or_else(|e| e.into_inner()));
    let oil = crate::grid::flames_of(db);
    let state = state_of(db);
    let mut kept = state.lock().unwrap_or_else(|e| e.into_inner());
    let mut st = kept.clone();
    let meals = st.fed.clone(); // (the inn: a hot dish within)
    let since: HashMap<BodyId, u64> = st.bodies.iter().map(|(b, k)| (*b, k.at_ms)).collect();
    let out = db
        .read(|r| -> fold3::Result<(u16, Vec<(BodyId, Facts)>)> {
            let ch = crate::matter::read(r)?;
            let levels = crate::water::levels(r, now_ms)?;
            let fire = fire_now(&crate::fire::frame(r, now_ms)?);
            let values = crate::tuning::effective_in(r)?;
            let v = |key: &str, or: i64| values.iter().find(|(k, _)| k == key).map_or(or, |(_, v)| *v);
            let (wet_s, dry_s) = ((v("rain.wet_s", 60_000) as f64 / 1000.0).max(1.0), (v("rain.dry_s", 600_000) as f64 / 1000.0).max(1.0));
            let float_m = v("water.float_mm", 1_350_000) as f64 / 1e6;
            let burns_at = v("fire.burns_at", 300_000) / 1000;
            let snow_most = v("snow.most_mm", 500_000) / 1000 * crate::grid::PER_MM;
            // (a store with no run's weather drawn, the tests' arenas: no
            // warmth judged, as no page entered it)
            let Some(hour_cm) = crate::weather::hour_of(r)? else { return Ok((0, Vec::new())) };
            let hour = f64::from(hour_cm) / 100.0;
            let (rain, snow, wind) = match &guard {
                Some(h) => {
                    let g = &h.grid;
                    let t = g.step as f64 * crate::grid::STEP_MS as f64 / 1000.0;
                    (f64::from(g.rain.min(1000)) / 1000.0, f64::from(g.snow.min(1000)) / 1000.0, (g.wind > 0).then(|| wind_now(g.wind, g.wind_dir, g.gust, t)))
                }
                None => {
                    let c = r.grid_clock.get(&0)?.unwrap_or_default();
                    (f64::from(c.rain.min(1000)) / 1000.0, f64::from(c.snow.min(1000)) / 1000.0, (c.wind > 0).then(|| wind_now(c.wind, c.wind_dir, c.gust, c.step as f64 * 0.05)))
                }
            };
            // every live body with a pose
            let mut seen = Vec::new();
            for (body, (t, m)) in &latest {
                if !r.bodies.contains(body)? || r.deaths.get(body)?.is_some() {
                    continue;
                }
                let feet = m3(m.pos_mm);
                let (_, caps) = crate::caps::read(r, *body)?;
                let has = |c: u8| caps & (1 << c) != 0;
                let down = (!has(crate::caps::STAND_LEFT) && !has(crate::caps::STAND_RIGHT)) || !has(crate::caps::CONSCIOUS);
                let w = crate::grid::World { b, ch: &ch, levels: &levels };
                let basin = crate::water::level_at(r, m.pos_mm[0], m.pos_mm[2], now_ms)?;
                let stack = guard.as_mut().and_then(|h| if h.grid.chunks.is_empty() { None } else { h.grid.water_at(&w, m.pos_mm[0], m.pos_mm[1], m.pos_mm[2]) });
                let level = basin.or(stack.map(|(top, _)| top));
                let depth = level.map_or(0.0, |l| f64::from(l - m.pos_mm[1]) / 1000.0);
                let wading = if depth > 0.0 { depth } else if stack.is_some() { 0.02 } else { 0.0 };
                let snow_at = guard.as_mut().and_then(|h| h.grid.snow_at(&w, m.pos_mm[0], m.pos_mm[1], m.pos_mm[2], snow_most)).map(|(d, packed)| {
                    let per = crate::grid::PER_MM as f64 * 1000.0;
                    (d as f64 / per, (d - packed) as f64 / per)
                });
                let from = since.get(body).copied().unwrap_or(0);
                let window = motion.poses(*body);
                let poses = if from == 0 { vec![(*t, *m)] } else { window.iter().filter(|(pt, _)| *pt > from).copied().collect() };
                seen.push(Seen {
                    body: *body,
                    feet,
                    yaw: f64::from(m.yaw_mrad) / 1000.0,
                    down,
                    aflame: fire.aflame.contains(body),
                    guarding: r.guards.get(body)?.is_some_and(|g| g.since_ms > 0),
                    wading,
                    snow: snow_at,
                    poses,
                    window,
                    latest: *m,
                    latest_ms: *t,
                });
            }
            drop(guard.take());
            let lit = lights(r, b, &ch, &fire, &seen, &oil, hour, burns_at)?;
            let mut out = Vec::new();
            let alive: HashSet<BodyId> = seen.iter().map(|s| s.body).collect();
            st.bodies.retain(|b, _| alive.contains(b));
            for s in &seen {
                let k = st.bodies.entry(s.body).or_default();
                let dt = if k.at_ms == 0 { 0.0 } else { (now_ms.saturating_sub(k.at_ms) as f64 / 1000.0).min(2.0) };
                let hd = [s.feet[0], s.feet[1] + if s.down { HEAD_DOWN } else { HEAD_UP }, s.feet[2]];
                let chest = [s.feet[0], s.feet[1] + if s.down { CHEST_DOWN } else { CHEST_UP }, s.feet[2]];
                let dry_chest = [s.feet[0], s.feet[1] + if s.down { CHEST_DOWN } else { DRY_CHEST_UP }, s.feet[2]];
                // the rain soaks it open to the sky, it dries under a roof
                // (rain.js's soak); the falling snow too (coldFrame's);
                // a fire dries both
                let rained = open(b, &ch, [s.feet[0], s.feet[1] + RAIN_UP, s.feet[2]]);
                k.rain = if rained && rain > 0.0 { (k.rain + dt * rain / wet_s).min(1.0) } else { (k.rain - dt / dry_s).max(0.0) };
                let roofed = !open(b, &ch, hd);
                k.snow = if !roofed && snow > 0.0 { (k.snow + dt * snow / SNOW_WET_S).min(1.0) } else { (k.snow - dt / SNOW_DRY_S).max(0.0) };
                let h = heat(&lit, dry_chest, false);
                if h > 0.1 {
                    k.rain = (k.rain - dt * h / FIRE_DRY_S).max(0.0);
                    k.snow = (k.snow - dt * h / FIRE_DRY_S).max(0.0);
                }
                // its effort, eased over its poses since, each held until
                // the next (the page eased it a frame at a time by what the
                // body did then): a swing (its wind-up, hold and blow, the
                // poise's flag; and its recovery, [`RECOVER_MS`] after) or
                // a dash; swimming; running (faster than a walk, its speed
                // over the last [`SPEED_MS`]); a still body's speed none
                let speed_at = |pt: u64, m: &Moved| {
                    let from = pt.saturating_sub(SPEED_MS).max(s.window.first().map_or(pt, |w| w.0));
                    match crate::motion::at_time(&s.window, from) {
                        Some(a) if pt > from => {
                            let d = ((f64::from(m.pos_mm[0] - a.pos_mm[0])).powi(2) + (f64::from(m.pos_mm[2] - a.pos_mm[2])).powi(2)).sqrt();
                            d / (pt - from) as f64
                        }
                        _ => (f64::from(m.vel_mm_s[0]).powi(2) + f64::from(m.vel_mm_s[2]).powi(2)).sqrt() / 1000.0,
                    }
                };
                let doing = |speed: f64, hard: bool| Doing {
                    hard,
                    swimming: s.wading >= float_m,
                    running: speed > RUN_M_S * WALK_SHARE + 0.05,
                    guarding: s.guarding,
                    speed,
                };
                let swings = |m: &Moved| m.poise & crate::push::SWING != 0;
                let dashes = |m: &Moved| m.poise & crate::push::DASH != 0;
                if k.at_ms == 0 {
                    k.want = effort_want(&doing(speed_at(s.latest_ms, &s.latest), swings(&s.latest) || dashes(&s.latest)));
                } else {
                    let mut t = k.at_ms;
                    for (pt, m) in &s.poses {
                        let pt = (*pt).clamp(t, now_ms);
                        k.effort = ease_effort(k.effort, k.want, (pt - t) as f64 / 1000.0);
                        t = pt;
                        if swings(m) {
                            k.swung_ms = pt + RECOVER_MS;
                        }
                        k.speed = speed_at(pt, m);
                        k.want = effort_want(&doing(k.speed, swings(m) || dashes(m) || pt < k.swung_ms));
                    }
                    if now_ms.saturating_sub(s.latest_ms) > STILL_MS {
                        k.speed = 0.0;
                        k.want = effort_want(&doing(0.0, swings(&s.latest) || dashes(&s.latest) || now_ms < k.swung_ms));
                    }
                    k.effort = ease_effort(k.effort, k.want, (now_ms - t) as f64 / 1000.0);
                }
                k.at_ms = now_ms;
                k.poise = s.latest.poise;
                let wind_felt = wind.map_or(0.0, |w| w.share * wind_keep(b, &ch, &w, hd));
                let legs = match s.snow {
                    Some((depth, _)) if s.down => depth.max(0.3),
                    Some((_, loose)) => loose,
                    None => 0.0,
                };
                let within = meals.get(&s.body).filter(|(_, until)| now_ms < *until).map_or(0.0, |(h, _)| *h);
                let f = facts_of(wet(k.rain.max(k.snow), s.wading, legs, 0.4), wind_felt, heat(&lit, chest, s.aflame) + within, k.effort, roofed);
                k.facts = f;
                out.push((s.body, f));
            }
            Ok((hour_cm, out))
        })
        .map_err(|e| format!("could not work out the warmth: {e}"))?;
    st.last_ms = now_ms;
    if keep {
        *kept = st;
    }
    Ok(out)
}

/// The server's warmth tick for `db`: every live body's facts worked out,
/// its chill settled and its new rate set (`cold::warm`). The `warmth`
/// frame after, or None when no body has a pose yet.
pub fn tick(db: &Arc<Db<Arena>>, now_ms: u64) -> Result<Option<String>, String> {
    let t0 = std::time::Instant::now();
    let (hour, facts) = work_out(db, now_ms, true)?;
    if facts.is_empty() {
        return Ok(None);
    }
    let t1 = std::time::Instant::now();
    let rows = crate::cold::warm(db, hour, &facts, now_ms)?;
    crate::benchstat::warmed(t1 - t0, t1.elapsed());
    Ok(Some(crate::wire::warmth(&rows)))
}

/// A page's old `warm` line in check mode: not applied; the `warmcheck`
/// frame, one line a body: `<body> <wet> <wind> <fire> <effort> <roof>`
/// the page's, then the same five the server's (worked out now, as a tick
/// would, nothing kept; `-` for a body it has no pose of).
pub fn check(db: &Arc<Db<Arena>>, facts: &[(BodyId, Facts)], now_ms: u64) -> String {
    let mine = work_out(db, now_ms, false).map(|(_, f)| f).unwrap_or_default();
    let mut out = String::from("warmcheck\n");
    for (body, f) in facts {
        let s = mine.iter().find(|(b, _)| b == body).map_or_else(|| "- - - - -".to_string(), |(_, s)| format!("{} {} {} {} {}", s.wet, s.wind, s.fire, s.effort, u8::from(s.roof)));
        out.push_str(&format!("{body} {} {} {} {} {} {s}\n", f.wet, f.wind, f.fire, f.effort, u8::from(f.roof)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wet_and_effort_rules_are_cold_js_s() {
        // cold.js's wet: the soak alone, wading to the knees and soaked,
        // loose snow, deep water
        assert_eq!(wet(0.5, 0.0, 0.0, 0.4), 0.5);
        assert!((wet(0.5, 0.4, 0.0, 0.4) - (0.5 + 0.25 * 0.4)).abs() < 1e-12);
        assert!((wet(0.0, 0.0, 0.2, 0.4) - 0.15).abs() < 1e-12);
        assert_eq!(wet(0.0, 1.5, 0.0, 0.4), 2.0);
        // the effort's aims and its easing
        assert_eq!(effort_want(&Doing { hard: true, ..Doing::default() }), 1.0);
        assert_eq!(effort_want(&Doing { swimming: true, running: true, ..Doing::default() }), 0.9);
        assert_eq!(effort_want(&Doing { running: true, speed: 6.0, ..Doing::default() }), 0.75);
        assert!((effort_want(&Doing { speed: 1.6, guarding: true, ..Doing::default() }) - 0.35).abs() < 1e-12);
        assert!((ease_effort(0.0, 1.0, 3.0) - 0.5).abs() < 1e-12);
        assert_eq!(ease_effort(0.2, 1.0, 9.0), 1.0);
    }

    #[test]
    fn the_heat_and_the_lamps_are_firelight_js_s() {
        // a torch in the hand half a metre off: power 2.6 × 1.8
        let torch = Light { p: [0.0, 1.2, 0.5], power: TORCH_POWER * FLAME_SUM };
        let reach = 1.0 + 4.68;
        let f: f64 = 1.0 - 0.5 / reach;
        assert!((heat(&[torch], [0.0, 1.2, 0.0], false) - 2.34 * f * f).abs() < 1e-9);
        assert_eq!(heat(&[torch], [0.0, 1.2, 0.0], true), AFLAME);
        assert_eq!(heat(&[torch], [0.0, 1.2, 9.0], false), 0.0);
        // the lamps: out by day, lit by night
        assert_eq!(lamp_share(12.0), 0.0);
        assert_eq!(lamp_share(0.0), 1.0);
        assert!((lamp_share(17.5) - 0.161371037440546).abs() < 1e-12, "{}", lamp_share(17.5));
        assert_eq!(lamp_share(17.2), 0.0);
        // the inn's hearth warms at noon as at midnight, across its rug
        assert_eq!(place_fire("hearth-inn", 0.0), place_fire("hearth-inn", 1.0));
        let hearth = Light { p: [-34.2, 0.85, 205.5], power: place_fire("hearth-inn", 0.0).unwrap() };
        assert!(heat(&[hearth], [-32.2, 1.3, 205.5], false) > 2.0);
        assert_eq!(place_fire("wick-inn-0", 1.0), None);
    }

    #[test]
    fn the_gusts_are_gale_js_s() {
        // gale.js's gustAt, and a settled frame's bearing and speed (its
        // share of gale.speed), computed by the page's own file
        for (t, g, want) in [(0.0, 0.0, 1.0), (12.3, 0.6, 1.089977154201929), (101.7, 0.9, 0.711573997908291), (-3.2, 0.4, 0.990610346747649), (55555.5, 1.0, 0.655377414169912)] {
            assert!((gust_at(t, g) - want).abs() < 1e-12, "{t} {g}: {}", gust_at(t, g));
        }
        let w = wind_now(700, 135, 500, 812.35);
        assert!((w.dir[1].atan2(w.dir[0]) - 2.166821383400356).abs() < 1e-12);
        assert!((w.share - 0.684517542806557).abs() < 1e-12);
    }

    #[test]
    fn the_facts_round_as_the_line_did() {
        assert_eq!(facts_of(0.4996, 0.0, 9.0, 1.2, true), Facts { wet: 500, wind: 0, fire: 5000, effort: 1000, roof: true });
    }
}
