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
