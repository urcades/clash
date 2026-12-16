//! The page's way in (WebAssembly): plain numbers and pointers, no glue
//! library. `game/client/core.js` is the other side.
//!
//! Handles are the boxed things' addresses. The page asks for where a
//! place's arrays are ([`place_ptr`]) and writes them itself. Answers too
//! long for a number go in the out buffer ([`out_ptr`]): f64s.
//!
//! The page lends what this calls back (`env.cb(kind, x, y, z)`: 0 the
//! danger a search weighs, 1 a straight walk's danger, 2 its footing) and
//! the clock (`env.now()`, ms).

#![allow(clippy::missing_safety_doc)]

use crate::nav::{self, Body, Nav, Scratch, Waypoint};
use crate::place::Place;
use crate::walk::{self, Frame, Ground, Walker, Wet};

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn cb(kind: u32, x: f64, y: f64, z: f64) -> f64;
    fn now() -> f64;
}

static mut OUT: Vec<f64> = Vec::new();
static mut SCRATCH: Option<Scratch> = None;
static mut WAY: Vec<Waypoint> = Vec::new();
static mut REACH: Vec<(usize, f64)> = Vec::new();

#[allow(static_mut_refs)]
fn out() -> &'static mut Vec<f64> {
    unsafe { &mut OUT }
}
#[allow(static_mut_refs)]
fn scratch() -> &'static mut Scratch {
    unsafe { SCRATCH.get_or_insert_with(Scratch::default) }
}

unsafe fn place<'a>(h: u32) -> &'a Place {
    unsafe { &*(h as usize as *const Place) }
}
unsafe fn place_mut<'a>(h: u32) -> &'a mut Place {
    unsafe { &mut *(h as usize as *mut Place) }
}
unsafe fn nav<'a>(h: u32) -> &'a mut Nav {
    unsafe { &mut *(h as usize as *mut Nav) }
}

/// Where the out buffer is (after a call that filled it).
#[unsafe(no_mangle)]
pub extern "C" fn out_ptr() -> u32 {
    out().as_ptr() as usize as u32
}

// ---- the place ----

#[unsafe(no_mangle)]
pub extern "C" fn place_new(count: u32, gw: i32, gd: i32, cw: i32, cd: i32, ids: u32) -> u32 {
    Box::into_raw(Box::new(Place::new(count as usize, gw, gd, cw, cd, ids as usize))) as usize as u32
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn place_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Place) });
}
/// Its field (m) and the corners of its ground (mm, and its cell) and index.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn place_frame(h: u32, f0: f64, f1: f64, f2: f64, f3: f64, f4: f64, f5: f64, gx0: f64, gz0: f64, cell: f64, cx0: i32, cz0: i32) {
    let p = unsafe { place_mut(h) };
    p.field = [f0, f1, f2, f3, f4, f5];
    (p.ground.x0, p.ground.z0, p.ground.cell) = (gx0, gz0, cell);
    (p.cols.x0, p.cols.z0) = (cx0, cz0);
}
/// Where one of its arrays is: 0 blocks (i32), 1 level (u8), 2 off (u8),
/// 3 the ground's index (i32), 4 the ground's tops (f64), 5 the index's
/// starts (i32), 6 its ids (i32), 7 its tops (f64).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn place_ptr(h: u32, which: u32) -> u32 {
    let p = unsafe { place_mut(h) };
    (match which {
        0 => p.blocks.as_mut_ptr() as usize,
        1 => p.level.as_mut_ptr() as usize,
        2 => p.off.as_mut_ptr() as usize,
        3 => p.ground.index.as_mut_ptr() as usize,
        4 => p.ground.top.as_mut_ptr() as usize,
        5 => p.cols.start.as_mut_ptr() as usize,
        6 => p.cols.ids.as_mut_ptr() as usize,
        _ => p.cols.top.as_mut_ptr() as usize,
    }) as u32
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn place_hits(h: u32, x: f64, y: f64, z: f64, height: f64, r: f64) -> u32 {
    u32::from(unsafe { place(h) }.hits([x, y, z], height, r))
}
/// The ground's top, NaN for none.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn place_ground_at(h: u32, x: f64, z: f64, y: f64, reach: f64) -> f64 {
    unsafe { place(h) }.ground_at(x, z, y, reach).unwrap_or(f64::NAN)
}

// ---- the map ----

#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_new(p: u32, hull: f64, height: f64, step: f64, jump: f64) -> u32 {
    Box::into_raw(Box::new(Nav::new(unsafe { place(p) }, Body { hull, height, step, jump }))) as usize as u32
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Nav) });
}
/// Built for about `ms` (the page's clock): whether done.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_grow(h: u32, p: u32, ms: f64) -> u32 {
    let t0 = unsafe { now() };
    let more = || ms == f64::INFINITY || unsafe { now() } - t0 <= ms;
    u32::from(unsafe { nav(h) }.grow(unsafe { place(p) }, more))
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_touch(h: u32, x0: f64, z0: f64, x1: f64, z1: f64) {
    unsafe { nav(h) }.touch(x0, z0, x1, z1);
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_digest(h: u32) -> u32 {
    unsafe { nav(h) }.digest()
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_nodes(h: u32) -> u32 {
    unsafe { nav(h) }.nodes() as u32
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_node_at(h: u32, x: f64, y: f64, z: f64) -> i32 {
    unsafe { nav(h) }.node_at([x, y, z]) as i32
}
/// A node's middle, in the out buffer (3).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn nav_node_xyz(h: u32, node: u32) {
    let p = unsafe { nav(h) }.node_xyz(node as usize);
    let o = out();
    o.clear();
    o.extend_from_slice(&p);
}

fn search_danger(on: u32) -> Option<impl FnMut(f64, f64, f64) -> f64> {
    (on != 0).then_some(|x, y, z| unsafe { cb(0, x, y, z) })
}

/// The way (`Nav.find`): its waypoints in the out buffer, 5 each (x y z
/// kind node), and their number; −1 for none.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments, static_mut_refs)]
pub unsafe extern "C" fn nav_find(h: u32, ax: f64, ay: f64, az: f64, cx: f64, cy: f64, cz: f64, max_drop: f64, budget: f64, danger: u32) -> i32 {
    let n = unsafe { nav(h) };
    let way = unsafe { &mut WAY };
    let mut d = search_danger(danger);
    let found = n.find(scratch(), [ax, ay, az], [cx, cy, cz], max_drop, budget, d.as_mut().map(|f| f as &mut dyn FnMut(f64, f64, f64) -> f64), way);
    if !found {
        return -1;
    }
    let o = out();
    o.clear();
    for w in way.iter() {
        o.extend_from_slice(&[w.at[0], w.at[1], w.at[2], f64::from(w.kind), w.node as f64]);
    }
    way.len() as i32
}

/// Every place reachable (`Nav.spot` scores them): 4 each in the out
/// buffer (x y z cost), in the order settled, and their number; −1 none.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments, static_mut_refs)]
pub unsafe extern "C" fn nav_reachable(h: u32, ax: f64, ay: f64, az: f64, max_cost: f64, max_drop: f64, budget: f64, danger: u32) -> i32 {
    let n = unsafe { nav(h) };
    let reach = unsafe { &mut REACH };
    let mut d = search_danger(danger);
    if !n.reachable(scratch(), [ax, ay, az], max_cost, max_drop, budget, d.as_mut().map(|f| f as &mut dyn FnMut(f64, f64, f64) -> f64), reach) {
        return -1;
    }
    let o = out();
    o.clear();
    for &(v, g) in reach.iter() {
        let p = n.node_xyz(v);
        o.extend_from_slice(&[p[0], p[1], p[2], g]);
    }
    reach.len() as i32
}

/// Whether a body walks straight from a to c (`Nav.clear`).
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn nav_clear(p: u32, ax: f64, ay: f64, az: f64, cx: f64, cy: f64, cz: f64, step: f64, height: f64, hull: f64, danger: u32, footing: u32) -> u32 {
    let mut d = (danger != 0).then_some(|x, y, z| unsafe { cb(1, x, y, z) });
    let mut f = (footing != 0).then_some(|x, y, z| unsafe { cb(2, x, y, z) });
    u32::from(nav::clear(
        unsafe { place(p) },
        [ax, ay, az],
        [cx, cy, cz],
        step,
        height,
        hull,
        d.as_mut().map(|f| f as &mut dyn FnMut(f64, f64, f64) -> f64),
        f.as_mut().map(|f| f as &mut dyn FnMut(f64, f64, f64) -> f64),
    ))
}

// ---- the walker's feet ----

/// What a step is told and answers (`IO`, 40 f64s; the page writes it at
/// [`io_ptr`]): 0-2 its feet (where its move takes it; out: where it is),
/// 3 vy, 4 air, 5 swim, 6 a slide? 7-8 it, 9 a shove? 10-11 it; 12-14 from;
/// 15 hull, 16 height, 17 step, 18 gravity, 19 jump speed; 20 in water?
/// 21 depth, 22 afloat, 23 wade, 24 swim, 25-26 flow, 27 level, 28 float y,
/// 29 sink; 30 snow? 31 its drag; 32 hold; 33 a nudge? 34-35 it; 36 Move
/// there, 37 sv_accelerate, 38 sv_maxspeed, 39 PUSH_DRAG.
static mut IO: [f64; 40] = [0.0; 40];

#[unsafe(no_mangle)]
#[allow(static_mut_refs)]
pub extern "C" fn io_ptr() -> u32 {
    unsafe { IO.as_ptr() as usize as u32 }
}

/// One step of the walker in IO (`Nav.stepBody`); IO's walker updated.
#[unsafe(no_mangle)]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn walk_step(p: u32, dt: f64, jump: u32) {
    let io = unsafe { &mut IO };
    let on = |v: f64| v != 0.0;
    let mut s = Walker {
        pos: [io[0], io[1], io[2]],
        vy: io[3],
        air: on(io[4]),
        swim: on(io[5]),
        slide: on(io[6]).then_some([io[7], io[8]]),
        shove: on(io[9]).then_some([io[10], io[11]]),
    };
    let from = [io[12], io[13], io[14]];
    let o = Frame { hull: io[15], height: io[16], step: io[17], gravity: io[18], jump_speed: io[19] };
    let at = Ground {
        wet: on(io[20]).then_some(Wet { depth: io[21], afloat: on(io[22]), wade: io[23], swim: io[24], flow: [io[25], io[26]], level: io[27], float_y: io[28], sink: io[29] }),
        snow_drag: on(io[30]).then_some(io[31]),
        hold: io[32],
        nudge: on(io[33]).then_some([io[34], io[35]]),
        moves: on(io[36]),
        sv_accelerate: io[37],
        sv_maxspeed: io[38],
        push_drag: io[39],
    };
    walk::step_body(unsafe { place(p) }, &mut s, from, dt, jump != 0, &o, &at);
    io[0..3].copy_from_slice(&s.pos);
    io[3] = s.vy;
    io[4] = f64::from(u8::from(s.air));
    io[5] = f64::from(u8::from(s.swim));
    let (a, b) = (s.slide.is_some(), s.slide.unwrap_or_default());
    (io[6], io[7], io[8]) = (f64::from(u8::from(a)), b[0], b[1]);
    let (a, b) = (s.shove.is_some(), s.shove.unwrap_or_default());
    (io[9], io[10], io[11]) = (f64::from(u8::from(a)), b[0], b[1]);
}
