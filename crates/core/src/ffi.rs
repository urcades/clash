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
use crate::contact::{self, Blade, Body as Placed, Profile, Reach, Zone};
use crate::flight;
use crate::motion::{Foot, Motion, State, Walker as Stride};
use crate::walk::{self, Frame, Ground, Walker, Wet};

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn cb(kind: u32, x: f64, y: f64, z: f64) -> f64;
    fn now() -> f64;
    /// What moves in the place, asked of the page (Hazard's [`World`]):
    /// `op` and its arguments, see [`PageWorld`].
    fn world(op: u32, a: f64, b: f64, c: f64, d: f64, e: f64) -> f64;
}

/// Natively (the server's bots), what the page lends comes from a [`host::Host`]
/// set for the call ([`host::with`]); handles are addresses as f64s.
#[cfg(not(target_arch = "wasm32"))]
pub mod host {
    use std::cell::Cell;
    /// The page's side of the calls: `cb(kind, x, y, z)`, the clock, `world(op, ...)`.
    pub trait Host {
        fn cb(&mut self, kind: u32, x: f64, y: f64, z: f64) -> f64;
        fn now(&mut self) -> f64;
        fn world(&mut self, op: u32, a: f64, b: f64, c: f64, d: f64, e: f64) -> f64;
    }
    thread_local! {
        static HOST: Cell<Option<*mut (dyn Host + 'static)>> = const { Cell::new(None) };
    }
    /// Runs `f` with `h` answering the core's calls back.
    pub fn with<R>(h: &mut dyn Host, f: impl FnOnce() -> R) -> R {
        let p: *mut (dyn Host + '_) = h;
        // (only used while `h` is borrowed: put back before returning)
        let p: *mut (dyn Host + 'static) = unsafe { std::mem::transmute(p) };
        let old = HOST.with(|c| c.replace(Some(p)));
        let r = f();
        HOST.with(|c| c.set(old));
        r
    }
    pub(super) fn get() -> &'static mut dyn Host {
        unsafe { &mut *HOST.with(|c| c.get()).expect("the core called back with no host set") }
    }
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn cb(kind: u32, x: f64, y: f64, z: f64) -> f64 {
    host::get().cb(kind, x, y, z)
}
#[cfg(not(target_arch = "wasm32"))]
#[allow(dead_code)]
unsafe fn now() -> f64 {
    host::get().now()
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn world(op: u32, a: f64, b: f64, c: f64, d: f64, e: f64) -> f64 {
    host::get().world(op, a, b, c, d, e)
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

unsafe fn place<'a>(h: usize) -> &'a Place {
    unsafe { &*(h as usize as *const Place) }
}
unsafe fn place_mut<'a>(h: usize) -> &'a mut Place {
    unsafe { &mut *(h as usize as *mut Place) }
}
unsafe fn nav<'a>(h: usize) -> &'a mut Nav {
    unsafe { &mut *(h as usize as *mut Nav) }
}

/// Where the out buffer is (after a call that filled it).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn out_ptr() -> u32 {
    out().as_ptr() as usize as u32
}

// ---- the place ----

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn place_new(count: u32, gw: i32, gd: i32, cw: i32, cd: i32, ids: u32) -> u32 {
    Box::into_raw(Box::new(Place::new(count as usize, gw, gd, cw, cd, ids as usize))) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn place_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Place) });
}
/// Its field (m) and the corners of its ground (mm, and its cell) and index.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn place_frame(h: u32, f0: f64, f1: f64, f2: f64, f3: f64, f4: f64, f5: f64, gx0: f64, gz0: f64, cell: f64, cx0: i32, cz0: i32) {
    let p = unsafe { place_mut(h as usize) };
    p.field = [f0, f1, f2, f3, f4, f5];
    (p.ground.x0, p.ground.z0, p.ground.cell) = (gx0, gz0, cell);
    (p.cols.x0, p.cols.z0) = (cx0, cz0);
}
/// Where one of its arrays is: 0 blocks (i32), 1 level (u8), 2 off (u8),
/// 3 the ground's index (i32), 4 the ground's tops (f64), 5 the index's
/// starts (i32), 6 its ids (i32), 7 its tops (f64).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn place_ptr(h: u32, which: u32) -> u32 {
    let p = unsafe { place_mut(h as usize) };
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
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn place_hits(h: u32, x: f64, y: f64, z: f64, height: f64, r: f64) -> u32 {
    u32::from(unsafe { place(h as usize) }.hits([x, y, z], height, r))
}
/// The ground's top, NaN for none.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn place_ground_at(h: u32, x: f64, z: f64, y: f64, reach: f64) -> f64 {
    unsafe { place(h as usize) }.ground_at(x, z, y, reach).unwrap_or(f64::NAN)
}

// ---- the map ----

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_new(p: u32, hull: f64, height: f64, step: f64, jump: f64) -> u32 {
    Box::into_raw(Box::new(Nav::new(unsafe { place(p as usize) }, Body { hull, height, step, jump }))) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Nav) });
}
/// Built for about `ms` (the page's clock): whether done.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_grow(h: u32, p: u32, ms: f64) -> u32 {
    let t0 = unsafe { now() };
    let more = || ms == f64::INFINITY || unsafe { now() } - t0 <= ms;
    u32::from(unsafe { nav(h as usize) }.grow(unsafe { place(p as usize) }, more))
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_touch(h: u32, x0: f64, z0: f64, x1: f64, z1: f64) {
    unsafe { nav(h as usize) }.touch(x0, z0, x1, z1);
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_digest(h: u32) -> u32 {
    unsafe { nav(h as usize) }.digest()
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_nodes(h: u32) -> u32 {
    unsafe { nav(h as usize) }.nodes() as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_node_at(h: u32, x: f64, y: f64, z: f64) -> i32 {
    unsafe { nav(h as usize) }.node_at([x, y, z]) as i32
}
/// A node's middle, in the out buffer (3).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn nav_node_xyz(h: u32, node: u32) {
    let p = unsafe { nav(h as usize) }.node_xyz(node as usize);
    let o = out();
    o.clear();
    o.extend_from_slice(&p);
}

fn search_danger(on: u32) -> Option<impl FnMut(f64, f64, f64) -> f64> {
    (on != 0).then_some(|x, y, z| unsafe { cb(0, x, y, z) })
}

/// The way (`Nav.find`): its waypoints in the out buffer, 5 each (x y z
/// kind node), and their number; −1 for none.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(clippy::too_many_arguments, static_mut_refs)]
pub unsafe extern "C" fn nav_find(h: u32, ax: f64, ay: f64, az: f64, cx: f64, cy: f64, cz: f64, max_drop: f64, budget: f64, danger: u32) -> i32 {
    let n = unsafe { nav(h as usize) };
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
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(clippy::too_many_arguments, static_mut_refs)]
pub unsafe extern "C" fn nav_reachable(h: u32, ax: f64, ay: f64, az: f64, max_cost: f64, max_drop: f64, budget: f64, danger: u32) -> i32 {
    let n = unsafe { nav(h as usize) };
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
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn nav_clear(p: u32, ax: f64, ay: f64, az: f64, cx: f64, cy: f64, cz: f64, step: f64, height: f64, hull: f64, danger: u32, footing: u32) -> u32 {
    let mut d = (danger != 0).then_some(|x, y, z| unsafe { cb(1, x, y, z) });
    let mut f = (footing != 0).then_some(|x, y, z| unsafe { cb(2, x, y, z) });
    u32::from(nav::clear(
        unsafe { place(p as usize) },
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

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn io_ptr() -> u32 {
    unsafe { IO.as_ptr() as usize as u32 }
}

/// One step of the walker in IO (`Nav.stepBody`); IO's walker updated.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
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
    walk::step_body(unsafe { place(p as usize) }, &mut s, from, dt, jump != 0, &o, &at);
    io[0..3].copy_from_slice(&s.pos);
    io[3] = s.vy;
    io[4] = f64::from(u8::from(s.air));
    io[5] = f64::from(u8::from(s.swim));
    let (a, b) = (s.slide.is_some(), s.slide.unwrap_or_default());
    (io[6], io[7], io[8]) = (f64::from(u8::from(a)), b[0], b[1]);
    let (a, b) = (s.shove.is_some(), s.shove.unwrap_or_default());
    (io[9], io[10], io[11]) = (f64::from(u8::from(a)), b[0], b[1]);
}

// ---- posing (Motion's) ----

/// A rig the page describes (`Core.rig`) in this buffer of f64s: the counts
/// of parts, bones and joints; the torso, neck and head joints and the head
/// part; per side (left, right) its leg, knee, foot, arm, forearm, hand and
/// fingers joints, its leg and foot parts and its shin bone (−1 for none);
/// then per part its pivot and parent, per bone its part, parent, joint,
/// whether it has a knee and that, per joint its part, kind, dof count and
/// per dof axis, sign, lo, hi.
static mut DESC: Vec<f64> = Vec::new();

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn desc_ptr(n: u32) -> u32 {
    let d = unsafe { &mut DESC };
    d.clear();
    d.resize(n as usize, 0.0);
    d.as_ptr() as usize as u32
}

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn motion_new() -> u32 {
    use crate::rig::{Bone, Dof, Joint, Kind, Part, Rig, SideKeys};
    let d = unsafe { &DESC };
    let mut i = 0;
    let mut next = || {
        i += 1;
        d[i - 1]
    };
    let ix = |x: f64| (x >= 0.0).then_some(x as usize);
    let (np, nb, nj) = (next() as usize, next() as usize, next() as usize);
    let (torso, neck, head, head_part) = (ix(next()), ix(next()), ix(next()), ix(next()));
    let mut side = [SideKeys::default(); 2];
    for s in side.iter_mut() {
        *s = SideKeys { leg: ix(next()), knee: ix(next()), foot: ix(next()), arm: ix(next()), forearm: ix(next()), hand: ix(next()), fingers: ix(next()), leg_part: ix(next()), foot_part: ix(next()), shin_bone: ix(next()) };
    }
    let parts = (0..np).map(|_| Part { pivot: [next(), next(), next()], parent: ix(next()) }).collect();
    let bones = (0..nb)
        .map(|_| {
            let (part, parent, joint, knee) = (next() as usize, ix(next()), ix(next()), next() != 0.0);
            let k = [next(), next(), next()];
            Bone { part, parent, joint, knee: knee.then_some(k) }
        })
        .collect();
    let mut joint_part = Vec::with_capacity(nj);
    let joints = (0..nj)
        .map(|_| {
            joint_part.push(ix(next()));
            let kind = Kind::of(next() as u32);
            let n = next() as usize;
            Joint { kind, dofs: (0..n).map(|_| Dof { axis: next() as usize, sign: next(), lo: next(), hi: next() }).collect() }
        })
        .collect();
    let rig = Rig { parts, bones, joints, joint_part, torso, neck, head, head_part, side };
    Box::into_raw(Box::new(Motion::new(rig))) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn motion_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Motion) });
}

/// What posing is told (`MIO`, 100 f64s, at [`mio_ptr`]): 0-39 the walker
/// record (0 ready, 1 D, 2 G, 3 v, 4 w, 5 r, 6 lift, 7-8 dir, 9-10 tr,
/// 11 c, 12 skew, 13-14 Q, 15 wide; from 16, 12 a foot: stance, e, ex, dx,
/// b, gl, glo, len, zlo, xlo, dxlo, lands; NaN for unset); 40-67 the state
/// (40 speed, 41 stride, 42 air, 43 boost, 44-45 travel, 46 t, 47 vy,
/// 48-49 lame, 50 down, 51 downFor, 52-54 look yaw, pitch, waist, 55 a
/// breath? 56-59 it, 60 shiver, 61 limp, 62 limpFor? 63 dead, 64 crouch,
/// 65 posing); 68-99 limpFor by part.
static mut MIO: [f64; 100] = [0.0; 100];

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn mio_ptr() -> u32 {
    unsafe { MIO.as_ptr() as usize as u32 }
}

fn walker_in(io: &[f64; 100]) -> Stride {
    let on = |v: f64| v != 0.0;
    let mut k = Stride { ready: on(io[0]), d: io[1], g: io[2], v: io[3], w: io[4], r: io[5], lift: io[6], dir: [io[7], io[8]], tr: [io[9], io[10]], c: io[11], skew: io[12], q: [io[13], io[14]], wide: io[15], ..Stride::default() };
    for (n, f) in k.feet.iter_mut().enumerate() {
        let o = &io[16 + 12 * n..28 + 12 * n];
        *f = Foot { stance: on(o[0]), e: o[1], ex: o[2], dx: o[3], b: o[4], gl: o[5], glo: o[6], len: o[7], zlo: o[8], xlo: o[9], dxlo: o[10], lands: o[11] };
    }
    k
}
fn walker_out(k: &Stride, io: &mut [f64; 100]) {
    io[..16].copy_from_slice(&[f64::from(u8::from(k.ready)), k.d, k.g, k.v, k.w, k.r, k.lift, k.dir[0], k.dir[1], k.tr[0], k.tr[1], k.c, k.skew, k.q[0], k.q[1], k.wide]);
    for (n, f) in k.feet.iter().enumerate() {
        io[16 + 12 * n..28 + 12 * n].copy_from_slice(&[f64::from(u8::from(f.stance)), f.e, f.ex, f.dx, f.b, f.gl, f.glo, f.len, f.zlo, f.xlo, f.dxlo, f.lands]);
    }
}

/// The walker record in MIO moved on by dt to the state's speed (40, ≥ 0),
/// stride (41), travel (44-45) and boost (43) (`Motion.step`).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn motion_step(h: u32, dt: f64) {
    let (m, io) = unsafe { (&mut *(h as usize as *mut Motion), &mut MIO) };
    let mut k = walker_in(io);
    m.step(&mut k, io[40], io[41], [io[44], io[45]], io[43], dt);
    walker_out(&k, io);
}

/// The angle set for the state in MIO (with its walker record when
/// `walker`) into the out buffer: each joint's dofs in turn, then lift and
/// speed; the count (`Motion.angles` but the posture).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn motion_angles(h: u32, walker: u32) -> u32 {
    let (m, io) = unsafe { (&mut *(h as usize as *mut Motion), &MIO) };
    let on = |v: f64| v != 0.0;
    let k = (walker != 0).then(|| walker_in(io));
    let s = State {
        speed: io[40],
        stride: io[41],
        air: io[42],
        boost: io[43],
        travel: [io[44], io[45]],
        t: io[46],
        vy: io[47],
        lame_leg: [on(io[48]), on(io[49])],
        down: on(io[50]),
        down_for: io[51],
        look_yaw: io[52],
        look_pitch: io[53],
        look_waist: io[54],
        breath: on(io[55]).then_some([io[56], io[57], io[58], io[59]]),
        shiver: io[60],
        limp: io[61] as i64,
        limp_for: on(io[62]).then(|| io[68..100].to_vec()),
        dead: on(io[63]),
        crouch: io[64],
        posing: on(io[65]),
    };
    let mut a = m.rig.zero();
    m.angles(&s, k.as_ref(), &mut a);
    let o = out();
    o.clear();
    for (j, joint) in m.rig.joints.iter().enumerate() {
        o.extend_from_slice(&a.v[j][..joint.dofs.len()]);
    }
    o.push(a.lift);
    o.push(a.speed);
    o.len() as u32
}


// ---- contact (Cut's and Bout's) ----

/// A placed body of `count` voxels (`Core.body`); the page writes its bones
/// once and its world (and axes, [`body_axes`]) after each `Cut.place`.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn body_new(count: u32) -> u32 {
    let n = count as usize;
    Box::into_raw(Box::new(Placed { count: n, bone: vec![0; n], world: vec![0.0; 3 * n], axes: Vec::new() })) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn body_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Placed) });
}
/// Where its arrays are: 0 bone (u16), 1 world (f32), 2 axes (f64).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn body_ptr(h: u32, which: u32) -> u32 {
    let b = unsafe { &mut *(h as usize as *mut Placed) };
    (match which {
        0 => b.bone.as_mut_ptr() as usize,
        1 => b.world.as_mut_ptr() as usize,
        _ => b.axes.as_mut_ptr() as usize,
    }) as u32
}
/// Room for `bones` bones' axes (9 f64s each); where they are.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn body_axes(h: u32, bones: u32) -> u32 {
    let b = unsafe { &mut *(h as usize as *mut Placed) };
    b.axes.resize(9 * bones as usize, 0.0);
    b.axes.as_mut_ptr() as usize as u32
}

/// A box profile from DESC (`Core.reach`): thrust, lengthMm, grow, max,
/// step, the zone count, then per zone fromMm, toMm, g, point.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn reach_new() -> u32 {
    let d = unsafe { &DESC };
    let n = d[5] as usize;
    let zones = (0..n).map(|i| Zone { from_mm: d[6 + 4 * i], to_mm: d[7 + 4 * i], g: d[8 + 4 * i], point: d[9 + 4 * i] != 0.0 }).collect();
    let p = Profile { thrust: d[0] != 0.0, length_mm: d[1], zones, grow: d[2], max: d[3], step: d[4] };
    Box::into_raw(Box::new(Reach::Box(p))) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn reach_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut Reach) });
}

/// Where between blade `prev` and `blade` (in DESC: whether there is a
/// prev, its base and tip, the blade's base and tip, then per body its
/// centre, radius and handle) the blade first touches any of the bodies
/// near its path, by reach `reach` (a profile's handle; 0: the sphere of
/// radius `r`), `thrust` its thrust: the least fraction, −1 for none
/// (`Bout.firstTouch`, the bodies' part).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn first_touch(reach: u32, r: f64, thrust: u32, bodies: u32) -> f64 {
    let d = unsafe { &DESC };
    let sphere;
    let reach: &Reach = if reach == 0 {
        sphere = Reach::Sphere(r);
        &sphere
    } else {
        unsafe { &*(reach as usize as *const Reach) }
    };
    let blade = |o: usize| Blade { base: [d[o], d[o + 1], d[o + 2]], tip: [d[o + 3], d[o + 4], d[o + 5]] };
    let (prev, now) = ((d[0] != 0.0).then(|| blade(1)), blade(7));
    let samples: Vec<Blade> = prev.iter().copied().chain(std::iter::once(now)).collect();
    let mut g0 = -1.0;
    for i in 0..bodies as usize {
        let o = 13 + 5 * i;
        if !contact::is_near(&samples, [d[o], d[o + 1], d[o + 2]], d[o + 3], reach) {
            continue;
        }
        let body = unsafe { &*(d[o + 4] as usize as *const Placed) };
        let g = contact::first_touch(prev.as_ref(), &now, body, reach, thrust != 0);
        if g >= 0.0 && (g0 < 0.0 || g < g0) {
            g0 = g;
        }
    }
    g0
}

// ---- flight (Bow's) ----

static mut STEPS: Vec<(flight::State, flight::State)> = Vec::new();
static mut HITS: Vec<Option<(f64, usize)>> = Vec::new();

/// A missile's flight over `dt` and, per step until one touches, its first
/// touch on the bodies (`Core.fly`). DESC: p, v, then per body its centre,
/// radius and handle. `wet`: whether to ask the page (cb kind 3) if a
/// point is under water; `wind` (wx, wy, wz) when `windy`; `reach` as
/// [`first_touch`]'s. Out: per step from p, v, to p, v, then the touch's u
/// and body (−1 none; −2 not asked, after the first touch); the step count.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(clippy::too_many_arguments, static_mut_refs)]
pub unsafe extern "C" fn fly(dt: f64, c: f64, wet: u32, keep: f64, windy: u32, wx: f64, wy: f64, wz: f64, len: f64, reach: u32, r: f64, bodies: u32) -> u32 {
    let d = unsafe { &DESC };
    let sphere;
    let reach: &Reach = if reach == 0 {
        sphere = Reach::Sphere(r);
        &sphere
    } else {
        unsafe { &*(reach as usize as *const Reach) }
    };
    let s = flight::State { p: [d[0], d[1], d[2]], v: [d[3], d[4], d[5]] };
    let list: Vec<([f64; 3], f64, &Placed)> = (0..bodies as usize).map(|i| {
        let o = 6 + 5 * i;
        ([d[o], d[o + 1], d[o + 2]], d[o + 3], unsafe { &*(d[o + 4] as usize as *const Placed) })
    }).collect();
    let (steps, hits) = unsafe { (&mut STEPS, &mut HITS) };
    let mut under = |p: [f64; 3]| unsafe { cb(3, p[0], p[1], p[2]) } != 0.0;
    flight::fly(s, dt, c, if wet != 0 { Some(&mut under) } else { None }, keep, (windy != 0).then_some([wx, wy, wz]), steps);
    flight::touches(steps, len, &list, reach, hits);
    let o = out();
    o.clear();
    for (i, (a, b)) in steps.iter().enumerate() {
        o.extend_from_slice(&[a.p[0], a.p[1], a.p[2], a.v[0], a.v[1], a.v[2], b.p[0], b.p[1], b.p[2], b.v[0], b.v[1], b.v[2]]);
        match hits.get(i) {
            Some(Some((u, k))) => o.extend_from_slice(&[*u, *k as f64]),
            Some(None) => o.extend_from_slice(&[-1.0, -1.0]),
            None => o.extend_from_slice(&[-1.0, -2.0]),
        }
    }
    steps.len() as u32
}

/// Where between blade `prev` and `blade` a weapon first meets any of the
/// held weapons (`Core.weaponTouch`, `Bout.weaponTouch`). DESC: whether
/// there is a prev, its base and tip, the blade's base and tip, the
/// weapon's zone count and zones (from, to, half), the solid count, then
/// per solid: whether a plate, base, tip, then a plate's half and corner
/// count and corners, or the zone count and zones. Out: u, along, solid;
/// the answer is whether it met one.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn weapon_touch() -> u32 {
    let d = unsafe { &DESC };
    let mut i = 0;
    let mut next = || {
        i += 1;
        d[i - 1]
    };
    let has_prev = next() != 0.0;
    let v3 = |next: &mut dyn FnMut() -> f64| [next(), next(), next()];
    let pb = v3(&mut next);
    let pt = v3(&mut next);
    let (bb, bt) = (v3(&mut next), v3(&mut next));
    let nz = next() as usize;
    let zb: Vec<contact::SZone> = (0..nz).map(|_| contact::SZone { from: next(), to: next(), half: next() }).collect();
    let ns = next() as usize;
    let mut solids = Vec::with_capacity(ns);
    for _ in 0..ns {
        let plate = next() != 0.0;
        let (base, tip) = (v3(&mut next), v3(&mut next));
        if plate {
            let half = next();
            let k = next() as usize;
            let corners = (0..k).map(|_| v3(&mut next)).collect();
            solids.push(contact::Solid { base, tip, zones: Vec::new(), plate: Some((corners, half)) });
        } else {
            let k = next() as usize;
            let zones = (0..k).map(|_| contact::SZone { from: next(), to: next(), half: next() }).collect();
            solids.push(contact::Solid { base, tip, zones, plate: None });
        }
    }
    let prev = has_prev.then_some(Blade { base: pb, tip: pt });
    let o = out();
    o.clear();
    match contact::weapon_touch(prev.as_ref(), &Blade { base: bb, tip: bt }, &solids, &zb) {
        Some((u, along, k)) => {
            o.extend_from_slice(&[u, along, k as f64]);
            1
        }
        None => 0,
    }
}

// ---- the helpless clone's body (Cower) ----

/// `Cower.create(seed)` into MIO 0-4 (cower, plead, flinch, phase, side).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn cower_create(seed: f64) {
    let c = crate::cower::create(seed);
    let io = unsafe { &mut *core::ptr::addr_of_mut!(MIO) };
    io[..5].copy_from_slice(&[c.cower, c.plead, c.flinch, c.phase, c.side]);
}

fn cower_in(io: &[f64; 100]) -> crate::cower::Cower {
    crate::cower::Cower { cower: io[0], plead: io[1], flinch: io[2], phase: io[3], side: io[4] }
}

/// `Cower.step` on the record in MIO 0-2 (written back); mode 1 cower,
/// 2 plead, else none.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn cower_step(mode: u32, flinch: f64, frame_ms: f64) {
    use crate::cower::Mode;
    let io = unsafe { &mut *core::ptr::addr_of_mut!(MIO) };
    let mut c = cower_in(io);
    let m = match mode {
        1 => Mode::Cower,
        2 => Mode::Plead,
        _ => Mode::None,
    };
    crate::cower::step(&mut c, m, flinch, frame_ms);
    io[..3].copy_from_slice(&[c.cower, c.plead, c.flinch]);
}

/// `Cower.pose` for motion `h`'s rig. MIO: 0-4 the record, 5-6 works,
/// 7-8 held, 9 t; from 10, 3 angles each of the left arm, forearm, hand,
/// the right's, the left and right fingers, torso, neck, head (written
/// back).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn cower_pose(h: u32) {
    let (m, io) = unsafe { (&*(h as usize as *const Motion), &mut *core::ptr::addr_of_mut!(MIO)) };
    let r = &m.rig;
    let c = cower_in(io);
    let s = &r.side;
    let slots = [s[0].arm, s[0].forearm, s[0].hand, s[1].arm, s[1].forearm, s[1].hand, s[0].fingers, s[1].fingers, r.torso, r.neck, r.head];
    let mut a = r.zero();
    for (k, j) in slots.iter().enumerate() {
        if let Some(j) = *j {
            a.v[j].copy_from_slice(&io[10 + 3 * k..13 + 3 * k]);
        }
    }
    crate::cower::pose(r, &mut a, &c, [io[5] != 0.0, io[6] != 0.0], [io[7] != 0.0, io[8] != 0.0], io[9]);
    for (k, j) in slots.iter().enumerate() {
        if let Some(j) = *j {
            io[10 + 3 * k..13 + 3 * k].copy_from_slice(&a.v[j]);
        }
    }
}

// ---- arms kept out of the body (crate::clear) ----

/// `clear::arm` for motion `h`'s rig. MIO: 3 angles a joint, in the rig's
/// order (written back); the arm the `left` or right, holding a weapon from
/// `back` behind the palm to `ahead` of it (metres), its line kept `firm`
/// times as hard, or the `second` hand on one; `ask`: nothing moved. How deep it was (`clear::depth`) if asked.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn clear_arm(h: u32, left: u32, back: f64, ahead: f64, firm: f64, second: u32, ask: u32) -> f64 {
    let (m, io) = unsafe { (&*(h as usize as *const Motion), &mut *core::ptr::addr_of_mut!(MIO)) };
    let mut a = m.rig.zero();
    for (v, o) in a.v.iter_mut().zip(io.chunks_exact(3)) {
        v.copy_from_slice(o);
    }
    let held = crate::clear::Held { back, ahead, firm };
    if ask != 0 {
        return crate::clear::depth(&m.rig, &a, left != 0, held, second != 0);
    }
    crate::clear::arm(&m.rig, &mut a, left != 0, held, second != 0);
    for (v, o) in a.v.iter().zip(io.chunks_exact_mut(3)) {
        o.copy_from_slice(v);
    }
    0.0
}

// ---- page records on a tape (crate::val) ----

static mut TAPE: Vec<f64> = Vec::new();
static mut TAPE_OUT: Vec<f64> = Vec::new();

/// Room for `n` f64s of tape in (the page writes there, then calls).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn tape_ptr(n: u32) -> u32 {
    let t = unsafe { &mut TAPE };
    if t.len() < n as usize {
        t.resize(n as usize, 0.0);
    }
    t.as_ptr() as usize as u32
}
/// Where the last call's answer tape is.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn tape_out_ptr() -> u32 {
    unsafe { TAPE_OUT.as_ptr() as usize as u32 }
}
#[allow(static_mut_refs)]
fn tape_args() -> Vec<crate::val::Val> {
    let t = unsafe { &TAPE };
    let mut i = 0;
    crate::val::read(t, &mut i).into_items()
}
/// Writes the answer; its length.
#[allow(static_mut_refs)]
fn tape_answer(v: &crate::val::Val) -> u32 {
    let t = unsafe { &mut TAPE_OUT };
    t.clear();
    crate::val::tell_pins(t);
    crate::val::tell_all(t);
    crate::val::write(t, v);
    t.len() as u32
}

// ---- the weather mind ----

#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn weather_cost(drag: f64, depth: f64, grip: f64, fire: u32, slip: f64, foot: f64) -> f64 {
    crate::weather_mind::cost(drag, depth, grip, fire != 0, slip, foot)
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn weather_temper(by: f64, fog: f64, snow: f64, shiver: f64, fog_bold: f64, cold_bold: f64) -> f64 {
    crate::weather_mind::temper(by, fog, snow, shiver, fog_bold, cold_bold)
}
/// `WeatherMind.decide`: the tape holds [w, view, d, belief, ctx, k, now];
/// the answer is [w, out] (out undefined: off, the page keeps `d`).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn weather_decide() -> u32 {
    tape_answer(&weather_run(tape_args()))
}
fn weather_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(7, Val::Undef);
    let now = a[6].num();
    let mut w = a[0].spread();
    let out = crate::weather_mind::decide(&mut w, &a[1], &a[2], &a[3], &a[4], &a[5], now);
    Val::Arr(vec![w, out.unwrap_or(Val::Undef)])
}

// ---- the clone's senses ----

fn page_rng() -> impl FnMut() -> f64 {
    || unsafe { cb(4, 0.0, 0.0, 0.0) }
}
fn senses(h: usize) -> &'static mut crate::senses::Senses {
    unsafe { &mut *(h as usize as *mut crate::senses::Senses) }
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_new() -> u32 {
    Box::into_raw(Box::new(crate::senses::Senses::new())) as usize as u32
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn senses_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut crate::senses::Senses) });
}
/// What the page mirrors of the memory: [belief, vel].
fn senses_mirror(s: &crate::senses::Senses) -> crate::val::Val {
    crate::val::Val::Arr(vec![s.belief.clone(), crate::val::Val::pair(s.vel[0], s.vel[1])])
}
/// Tape [] → [mirror].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_reset(h: u32) -> u32 {
    let s = senses(h as usize);
    s.reset();
    tape_answer(&crate::val::Val::Arr(vec![senses_mirror(s)]))
}
/// Tape [other, now] → [mirror].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_prime(h: u32) -> u32 {
    let a = tape_args();
    let s = senses(h as usize);
    crate::senses::prime(s, a.first().unwrap_or(crate::val::undef()), a.get(1).map_or(f64::NAN, |v| v.num()));
    tape_answer(&crate::val::Val::Arr(vec![senses_mirror(s)]))
}
/// Tape [noise, self, knobs] → [heard?, mirror].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_hear(h: u32) -> u32 {
    let mut a = tape_args();
    a.resize(3, crate::val::Val::Undef);
    let s = senses(h as usize);
    let heard = crate::senses::hear(s, &a[0], &a[1], &a[2], &mut page_rng());
    tape_answer(&crate::val::Val::Arr(vec![heard.into(), senses_mirror(s)]))
}
/// Tape [at, self, now] → [mirror].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_struck(h: u32) -> u32 {
    let mut a = tape_args();
    a.resize(3, crate::val::Val::Undef);
    let s = senses(h as usize);
    crate::senses::struck(s, &a[0], &a[1], a[2].num());
    tape_answer(&crate::val::Val::Arr(vec![senses_mirror(s)]))
}
/// Tape [a view?, its self, its other, eyes, knobs, now, look, lim] → [the
/// perceived other (undefined: the view itself), mirror].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_perceive(h: u32) -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(9, Val::Undef);
    let s = senses(h as usize);
    let look = if a[6].finite() { a[6].num() } else { f64::NAN };
    let view = if a[0].truthy() {
        let mut v = Val::obj();
        v.set("self", std::mem::take(&mut a[1]));
        v.set("other", std::mem::take(&mut a[2]));
        v
    } else {
        Val::Null
    };
    let out = crate::senses::perceive(s, &view, &a[3], &a[4], a[5].num(), &mut page_rng(), look, a[7].num(), a[8].num());
    tape_answer(&crate::val::Val::Arr(vec![out.unwrap_or_default(), senses_mirror(s)]))
}
/// Tape [d, view, m, now] → [steered (undefined: `d` itself)].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_steer(h: u32) -> u32 {
    let mut a = tape_args();
    a.resize(4, crate::val::Val::Undef);
    let out = crate::senses::steer(senses(h as usize), &a[0], &a[1], &a[2], a[3].num());
    tape_answer(&crate::val::Val::Arr(vec![out.unwrap_or_default()]))
}
/// Tape [knobs] → { reactMs, aimM, rangeErr, lead, velErr, hear, place }.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_figures() -> u32 {
    use crate::val::Val;
    let a = tape_args();
    let f = crate::senses::figures(a.first().unwrap_or(&Val::Undef));
    let mut o = Val::obj();
    for (k, v) in [("reactMs", f.react_ms), ("aimM", f.aim_m), ("rangeErr", f.range_err), ("lead", f.lead), ("velErr", f.vel_err), ("hear", f.hear), ("place", f.place)] {
        o.set(k, Val::Num(v));
    }
    tape_answer(&o)
}
/// Tape [eyes, knobs] → { left, right }.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_field() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(2, Val::Undef);
    let (l, r) = crate::senses::field(&a[0], &a[1]);
    let mut o = Val::obj();
    o.set("left", Val::Num(l));
    o.set("right", Val::Num(r));
    tape_answer(&o)
}
/// `Senses.bearing` of numbers: self's x, z, yaw and the point's x, z.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn senses_bearing(x: f64, z: f64, yaw: f64, px: f64, pz: f64) -> f64 {
    use crate::val::Val;
    let pos = Val::Arr(vec![Val::Num(x), Val::Num(0.0), Val::Num(z)]);
    crate::senses::bearing(&pos, yaw, &Val::Arr(vec![Val::Num(px), Val::Num(0.0), Val::Num(pz)]))
}

// ---- the plain mind ----

/// Tape [m, view, knobs, now, headMargin, itemReach] → [decision, m's
/// resting, m's tookAt].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mind_decide() -> u32 {
    tape_answer(&mind_run(tape_args()))
}
fn mind_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(6, Val::Undef);
    let mut m = a[0].spread();
    let d = crate::mind::decide(&mut m, &a[1], &a[2], a[3].num(), &mut page_rng(), a[4].num(), a[5].num());
    Val::Arr(vec![d, m.get("resting").clone(), m.get("tookAt").clone()])
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mind_swung(recovered_at: f64, pause_min: f64, pause_max: f64) -> f64 {
    crate::mind::swung(recovered_at, pause_min, pause_max, &mut page_rng())
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mind_charge_hold(has_def: u32, windup: f64, hold_ms: f64) -> f64 {
    crate::mind::charge_hold(has_def != 0, windup, hold_ms)
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mind_head_clear_off(ax: f64, az: f64, ux: f64, uz: f64, hx: f64, hz: f64, radius: f64) -> f64 {
    crate::mind::head_clear_off([ax, az], [ux, uz], [hx, hz], radius)
}
/// Tape [you] → the height it aims at.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mind_aim_at() -> u32 {
    let a = tape_args();
    tape_answer(&crate::mind::aim_at(a.first().unwrap_or(crate::val::undef())))
}

// ---- the clone's guard (slice 5e) ----
/// Tape [w, view, d, belief, gear, knobs, now, hurt, hasSenses, hasFeet]
/// → [w, decision (undefined: `d` itself), guard, aim, say]. Whether a point
/// is inside the room is asked of the page (cb 5), chance too (cb 4).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn ward_decide() -> u32 {
    tape_answer(&ward_run(tape_args()))
}
fn ward_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(10, Val::Undef);
    let mut w = a[0].spread();
    let hurt = crate::ward::Hurt::of(&a[7]);
    let feet = a[9].truthy();
    let mut inside = |x: f64, z: f64| !feet || unsafe { cb(5, x, z, 0.0) } != 0.0;
    let (out, guard, aim, say) = crate::ward::decide(&mut w, &a[1], &a[2], &a[3], &a[4], &a[5], a[6].num(), &mut page_rng(), &hurt, a[8].truthy(), &mut inside);
    Val::Arr(vec![w, out.unwrap_or(Val::Undef), guard.into(), aim, say.into()])
}

// ---- the clone's wind and dash (slice 5f) ----
/// Tape [p, view, d, belief, ctx, knobs, now, pre] → [p, decision
/// (undefined: `d` itself), guard, say]; `pre` [wind, fresh, dashCost,
/// lightCost, attackCost, seen, strikeAt, hold, atRack, dashSpeed, dashBy,
/// room [r, x0, x1, wallZ] | null]. Bout's trial of a duck is asked of the
/// page (cb 6), the dash scale for a gap too (cb 7: NaN for none).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn pace_decide() -> u32 {
    tape_answer(&pace_run(tape_args()))
}
fn pace_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(8, Val::Undef);
    let mut p = a[0].spread();
    let q = &a[7];
    let rm = q.at(11);
    let pre = crate::pace::Pre {
        wind: q.at(0).truthy(),
        fresh: q.at(1).num(),
        dash_cost: q.at(2).num(),
        light_cost: q.at(3).num(),
        attack_cost: q.at(4).num(),
        seen: q.at(5).clone(),
        strike_at: q.at(6).num(),
        hold: q.at(7).num(),
        at_rack: q.at(8).truthy(),
        dash_speed: q.at(9).num(),
        dash_by: q.at(10).num(),
        room: if rm.nullish() { None } else { Some(crate::room::Room { r: rm.n(0), x0: rm.n(1), x1: rm.n(2), wz: rm.n(3), z_more: rm.n(4) }) },
    };
    let mut ducks = || unsafe { cb(6, 0.0, 0.0, 0.0) } != 0.0;
    let mut scale = |gap: f64, by: f64| {
        let s = unsafe { cb(7, gap, by, 0.0) };
        if s.is_nan() { None } else { Some(s) }
    };
    let (out, guard, say) = crate::pace::decide(&mut p, &a[1], &a[2], &a[3], &a[4], &a[5], a[6].num(), &mut page_rng(), &pre, &mut ducks, &mut scale);
    Val::Arr(vec![p, out.unwrap_or(Val::Undef), guard.into(), say.into()])
}

// ---- the clone's wrapping (slice 5g) ----
/// Tape [m, view, d, ctx, knobs, now, limit] → [m, { decision, line, say, wrapping }].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn mend_decide() -> u32 {
    tape_answer(&mend_run(tape_args()))
}
fn mend_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(8, Val::Undef);
    let mut m = a[0].spread();
    let r = crate::mend::decide(&mut m, &a[1], &a[2], &a[3], &a[4], a[5].num(), a[6].num(), a[7].num());
    Val::Arr(vec![m, r])
}

// ---- the clone and the bow (slice 5h) ----
/// Tape [a, view, d, ctx, knobs, now, limit] → [a, { decision, guard,
/// lines, say, loose, drawing[, throwBow] }] (its `fetched` a list).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn archer_decide() -> u32 {
    tape_answer(&archer_run(tape_args()))
}
fn archer_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(8, Val::Undef);
    let mut st = a[0].spread();
    let r = crate::archer::decide(&mut st, &a[1], &a[2], &a[3], &a[4], a[5].num(), &mut page_rng(), a[6].num(), a[7].num());
    Val::Arr(vec![st, r])
}

// ---- the clone and the gun (slice 5i) ----
/// Tape [s, view, d, ctx, knobs, now, limit] → [s, { decision, guard, lines, say, fire }].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn gunner_decide() -> u32 {
    tape_answer(&gunner_run(tape_args()))
}
fn gunner_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(8, Val::Undef);
    let mut st = a[0].spread();
    let r = crate::gunner::decide(&mut st, &a[1], &a[2], &a[3], &a[4], a[5].num(), &mut page_rng(), a[6].num(), a[7].num());
    Val::Arr(vec![st, r])
}

// ---- the clone and throwing (slice 5j) ----
/// Tape [t, view, d, ctx, knobs, aimK, now, limit] → [t, { decision, guard,
/// windup, letDown, throw, line, say }]. A held thing's full speed and drag
/// asked of the page (cb 8: hand, hands, 0 speed | 1 drag).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn thrower_decide() -> u32 {
    tape_answer(&thrower_run(tape_args()))
}
fn thrower_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(9, Val::Undef);
    let mut st = a[0].spread();
    let mut flight = |hand: f64, hands: f64, which: f64| unsafe { cb(8, hand, hands, which) };
    let r = crate::thrower::decide(&mut st, &a[1], &a[2], &a[3], &a[4], &a[5], a[6].num(), &mut page_rng(), a[7].num(), a[8].num(), &mut flight);
    Val::Arr(vec![st, r])
}

// ---- the swing's posing (Attack's) ----

/// The swing's posing kept for posing handle `h`'s rig (made once).
fn attack_cache(m: &mut Motion) -> &mut crate::attack::Cache {
    m.attack()
}
/// An angle set from a flat list: 3 a joint in the rig's order, then lift
/// and speed.
fn angles_of(rig: &crate::rig::Rig, v: &crate::val::Val) -> crate::rig::Angles {
    let mut a = rig.zero();
    let n = rig.joints.len();
    for j in 0..n {
        for k in 0..3 {
            a.v[j][k] = v.n(3 * j + k);
        }
    }
    a.lift = v.n(3 * n);
    a.speed = v.n(3 * n + 1);
    a
}
fn angles_val(a: &crate::rig::Angles) -> crate::val::Val {
    use crate::val::Val;
    let mut out: Vec<Val> = a.v.iter().flat_map(|r| r.iter().map(|x| Val::Num(*x))).collect();
    out.push(Val::Num(a.lift));
    out.push(Val::Num(a.speed));
    Val::Arr(out)
}

/// Tape [swing, row, angles, root [x, y, z, yaw, pitch, roll], fromU, n]
/// for posing handle `h` → the samples [bx, by, bz, tx, ty, tz, ...]
/// (Attack.path).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn attack_path(h: u32) -> u32 {
    use crate::val::Val;
    let m = unsafe { &mut *(h as usize as *mut Motion) };
    let mut a = tape_args();
    a.resize(6, Val::Undef);
    let swing = crate::attack::Swing::from_val(&a[0]);
    let row = crate::attack::Row::from_val(&a[1]);
    let base = angles_of(&m.rig, &a[2]);
    let r = &a[3];
    let root = crate::rig::Root { pos: [r.n(0), r.n(1), r.n(2)], yaw: r.n(3), pitch: r.n(4), roll: r.n(5) };
    let rig = m.rig.clone();
    let out = attack_cache(m).path(&rig, &root, &base, &row, &swing, a[4].num(), a[5].num() as usize);
    tape_answer(&Val::Arr(out.iter().flat_map(|(b, t)| [b[0], b[1], b[2], t[0], t[1], t[2]]).map(Val::Num).collect()))
}

/// Tape [angles, swing | null, t, row | null, hand, grip | null, paired]
/// for posing handle `h` → the angles posed (Attack.apply).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn attack_apply(h: u32) -> u32 {
    use crate::val::Val;
    let m = unsafe { &mut *(h as usize as *mut Motion) };
    let mut a = tape_args();
    a.resize(7, Val::Undef);
    let mut ang = angles_of(&m.rig, &a[0]);
    let swing = (!a[1].nullish()).then(|| crate::attack::Swing::from_val(&a[1]));
    let row = (!a[3].nullish()).then(|| crate::attack::Row::from_val(&a[3]));
    let grip = a[5].finite().then(|| a[5].num());
    let rig = m.rig.clone();
    attack_cache(m).apply(&rig, &mut ang, swing.as_ref(), a[2].num(), row.as_ref(), a[4].is("left"), grip, a[6].truthy());
    tape_answer(&angles_val(&ang))
}

/// The weapon rows the page has lent (`Core.row`), by key.
static mut ROWS: Vec<Option<crate::attack::Row>> = Vec::new();

/// Tape [row] → kept as row `key` (the page's key for it).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn attack_row(key: u32) -> u32 {
    let a = tape_args();
    let rows = unsafe { &mut ROWS };
    let k = key as usize;
    if rows.len() <= k {
        rows.resize(k + 1, None);
    }
    rows[k] = Some(crate::attack::Row::from_val(a.first().unwrap_or(crate::val::undef())));
    // (an answer all the same: the page reads one after every call)
    tape_answer(&crate::val::Val::Undef)
}

/// Tape [style, grip, hand, kind, variant, height] for posing handle `h`
/// and row `key` → the trial's samples [bx, by, bz, tx, ty, tz, ...], or
/// null (Bout.trialPath).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub unsafe extern "C" fn attack_trial_path(h: u32, key: u32) -> u32 {
    use crate::val::Val;
    let m = unsafe { &mut *(h as usize as *mut Motion) };
    let mut a = tape_args();
    a.resize(6, Val::Undef);
    let Some(Some(row)) = (unsafe { ROWS.get(key as usize) }) else { return tape_answer(&Val::Null) };
    let rig = m.rig.clone();
    let c = m.attack();
    let st = c.stances.clone();
    let grip = a[1].finite().then(|| a[1].num());
    let p = c.trial_path(&rig, &st, key, row, a[0].str().unwrap_or("undefined"), grip, a[2].is("left"), a[3].is("heavy"), a[4].str().unwrap_or(""), a[5].num());
    match p {
        None => tape_answer(&Val::Null),
        Some(p) => tape_answer(&Val::Arr(p.iter().flat_map(|(b, t)| [b[0], b[1], b[2], t[0], t[1], t[2]]).map(Val::Num).collect())),
    }
}

// ---- the clone's gear (slice 5l) ----

/// The page's answers for Gear (cb 9: a weapon's blade, its descriptor's
/// number or −1; cb 10: a descriptor's field; cb 11: its reach; cb 12: its
/// grips, 1 | 2 bits); the trial run here, on the posing handle the blade
/// names.
struct PageKit;
const KIT_STYLES: [&str; 7] = ["blade", "blade2", "spear", "spear1", "dagger", "fists", "shield"];
impl crate::gear::Kit for PageKit {
    fn blade(&mut self, weapon: f64, left: bool, grip: f64) -> Option<crate::gear::Blade> {
        use crate::blade::Head;
        let b = unsafe { cb(9, weapon, if left { 0.0 } else { 1.0 }, grip) };
        if b < 0.0 {
            return None;
        }
        let field = |f: f64| unsafe { cb(10, b, f, 0.0) };
        let (st, key, rig, head) = (field(0.0), field(1.0), field(2.0), field(3.0));
        Some(crate::gear::Blade {
            style: if st >= 0.0 { KIT_STYLES.get(st as usize).copied().unwrap_or("?") } else { "?" },
            key: (key >= 0.0).then_some(key as u32),
            rig: (rig > 0.0).then_some(rig as usize),
            head: match head as i32 {
                0 => Head::Edged,
                1 => Head::Blunt,
                2 => Head::Piercing,
                _ => Head::Other,
            },
            grip: Some(grip),
            left,
        })
    }
    fn reach(&mut self, weapon: f64, left: bool, grip: f64) -> f64 {
        unsafe { cb(11, weapon, if left { 0.0 } else { 1.0 }, grip) }
    }
    fn grips(&mut self, weapon: f64) -> (bool, bool) {
        let g = unsafe { cb(12, weapon, 0.0, 0.0) } as u32;
        (g & 1 != 0, g & 2 != 0)
    }
}

/// The trial of a blow (Bout.trial), run on the posing handle the blade names.
struct CoreTrials;
impl crate::blade::Trials for CoreTrials {
    #[allow(static_mut_refs)]
    fn trial(&mut self, w: &crate::blade::Wielded, heavy: bool, variant: &str, height: f64, fwd: f64, right: f64, at: f64) -> f64 {
        let (Some(key), Some(h)) = (w.key, w.rig) else { return f64::INFINITY };
        let Some(Some(row)) = (unsafe { ROWS.get(key as usize) }) else { return f64::INFINITY };
        let m = unsafe { &mut *(h as usize as *mut Motion) };
        m.attack();
        let Motion { rig, attack, .. } = m;
        let c = attack.as_mut().unwrap();
        let st = c.stances.clone();
        let p = c.trial_path(rig, &st, key, row, w.style, w.grip, w.left, heavy, variant, height);
        crate::attack::trial_gap(p.as_deref().map(|v| &v[..]), fwd, right, at)
    }
}
impl crate::blade::Trials for PageKit {
    fn trial(&mut self, w: &crate::blade::Wielded, heavy: bool, variant: &str, height: f64, fwd: f64, right: f64, at: f64) -> f64 {
        CoreTrials.trial(w, heavy, variant, height, fwd, right, at)
    }
}

/// Tape [g, view, d, ctx, knobs, now, hasRng] → [g, { decision, guard,
/// line, say }] (Gear.decide past its `off`).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn gear_decide() -> u32 {
    tape_answer(&gear_run(tape_args()))
}
fn gear_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(7, Val::Undef);
    let mut g = a[0].spread();
    let mut rng = page_rng();
    let r = crate::gear::decide(&mut PageKit, &mut g, &a[1], &a[2], &a[3], &a[4], a[5].num(), if a[6].truthy() { Some(&mut rng) } else { None });
    Val::Arr(vec![g, r])
}
/// Tape [g, result] → g (Gear.blow).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn gear_blow() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(2, Val::Undef);
    let mut g = a[0].spread();
    crate::gear::blow(&mut g, a[1].str().unwrap_or(""));
    tape_answer(&g)
}
/// Tape [view, ctx, gun] → the bow's score (Gear.bowScore), or a gun's.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn gear_bow_score() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(3, Val::Undef);
    tape_answer(&Val::Num(crate::gear::bow_score_of(&a[0], &a[1], a[2].truthy())))
}

/// The strings the core has made that the page has not been told yet,
/// told now (for a call the page makes from inside another's callback:
/// the two tables must agree before it sends its own). Its length.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn tape_tell() -> u32 {
    let t = unsafe { &mut TAPE_OUT };
    t.clear();
    crate::val::tell_all(t);
    t.len() as u32
}

// ---- the clone's blade (slice 5m) ----

/// Tape [name, ...args] → Blade's `name` (blade.js's): plan and downed
/// [view, knobs, strikeAt, env { muscle, crouch }, hasRng]; seen [view];
/// targets, weakened, weakness [s]; gaps [s, head, muscle]; guarded [s, f,
/// side, variant]; through [head, variant, suit, part, muscle]; stuffOf
/// [suit, piece].
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn blade_fn() -> u32 {
    use crate::blade;
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(6, Val::Undef);
    let list = |ts: Vec<blade::Target>| Val::Arr(ts.iter().map(|t| t.to_val()).collect());
    let r = match a[0].str().unwrap_or("") {
        name @ ("plan" | "downed") => {
            let env = blade::Env { muscle: a[4].get("muscle").num(), crouch: a[4].get("crouch").truthy() };
            let mut rng = page_rng();
            let mut none = || f64::NAN;
            let rng: &mut dyn FnMut() -> f64 = if a[5].truthy() { &mut rng } else { &mut none };
            if name == "plan" {
                blade::plan(&mut CoreTrials, &a[1], &a[2], rng, a[3].num(), &env)
            } else {
                blade::downed(&mut CoreTrials, &a[1], &a[2], rng, a[3].num(), &env)
            }
        }
        "seen" => blade::seen(&a[1]),
        "targets" => list(blade::targets(&a[1])),
        "weakened" => list(blade::weakened(&a[1])),
        "weakness" => Val::Num(blade::weakness(&a[1])),
        "gaps" => list(blade::gaps(&a[1], blade::head_of(&a[2]), a[3].num())),
        "guarded" => Val::Bool(blade::guarded(&a[1], a[2].num(), a[3].num(), a[4].str().filter(|v| !v.is_empty()))),
        "through" => Val::Bool(blade::through(blade::head_of(&a[1]), a[2].str().unwrap_or(""), &a[3], a[4].str().unwrap_or(""), a[5].num())),
        "stuffOf" => Val::from(match blade::stuff_of(blade::int32(a[1].num()), blade::int32(a[2].num())) {
            blade::Stuff::Plate => "plate",
            blade::Stuff::Mail => "mail",
            blade::Stuff::Cloth => "cloth",
            blade::Stuff::None => "none",
        }),
        _ => Val::Undef,
    };
    tape_answer(&r)
}

// ---- the clone's feet (slice 5n) ----
fn feet_ctx<'a>(room: &crate::val::Val, stands: &'a crate::val::Val, item_reach: f64, rack_reach: f64, head_margin: f64, bv: &'a crate::val::Val, env: &crate::val::Val, blade: bool) -> crate::feet::Ctx<'a> {
    crate::feet::Ctx {
        room: crate::room::Room { r: room.n(0), x0: room.n(1), x1: room.n(2), wz: room.n(3), z_more: room.n(4) },
        stands,
        item_reach,
        rack_reach,
        head_margin,
        bv,
        env: crate::blade::Env { muscle: env.get("muscle").num(), crouch: env.get("crouch").truthy() },
        blade,
    }
}
/// Tape [f, m, view, knobs, now, hasRng, bladeView, env, room, stands,
/// itemReach, rackReach, headMargin, bladeThere] → [f, decision, m.resting, m.tookAt]
/// (Feet.decide; `m` the plain mind's { nextAt, tookAt, resting }).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn feet_decide() -> u32 {
    tape_answer(&feet_run(tape_args()))
}
fn feet_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(14, Val::Undef);
    let mut f = a[0].spread();
    let mut m = a[1].spread();
    let cx = feet_ctx(&a[8], &a[9], a[10].num(), a[11].num(), a[12].num(), &a[6], &a[7], a[13].truthy());
    let mut rng = page_rng();
    let mut none = || f64::NAN;
    let rng: &mut dyn FnMut() -> f64 = if a[5].truthy() { &mut rng } else { &mut none };
    let d = crate::feet::decide(&mut CoreTrials, &mut f, &mut m, &a[2], &a[3], a[4].num(), rng, &cx);
    Val::Arr(vec![f, d, m.get("resting").clone(), m.get("tookAt").clone()])
}
/// Tape [name, ...]: hurt [body] → { hurt, side }; care [h, knobs];
/// arsenal [view, me, room, stands, itemReach, rackReach] → the list.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn feet_fn() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(7, Val::Undef);
    let r = match a[0].str().unwrap_or("") {
        "hurt" => {
            let (h, side) = crate::feet::hurt(&a[1]);
            let mut o = Val::obj();
            o.set("hurt", h.into());
            o.set("side", side.map(Val::from).unwrap_or(Val::Null));
            o
        }
        "care" => Val::Num(crate::feet::care(a[1].num(), &a[2])),
        "arsenal" => {
            let cx = feet_ctx(&a[3], &a[4], a[5].num(), a[6].num(), f64::NAN, crate::val::undef(), crate::val::undef(), false);
            Val::Arr(crate::feet::arsenal(&a[1], &a[2], &cx).iter().map(|k| k.to_val()).collect())
        }
        _ => Val::Undef,
    };
    tape_answer(&r)
}

// ---- the minds' sense of edges (slice 5o) ----
fn place_of(v: &crate::val::Val) -> Option<&'static Place> {
    if v.finite() { Some(unsafe { place(v.num() as usize) }) } else { None }
}
/// Tape [st, d, ctx, place (its core handle; null: none), H, k, now] →
/// [st, { decision, pushy, press, kind, say }] (Brink.decide).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn brink_decide() -> u32 {
    tape_answer(&brink_run(tape_args()))
}
fn brink_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(7, Val::Undef);
    let mut st = a[0].spread();
    let r = crate::brink::decide(&mut st, &a[1], &a[2], place_of(&a[3]), &a[4], &a[5], a[6].num());
    Val::Arr(vec![st, r])
}
/// Tape [name, place, H, p, dir, k]: sense (dir [x, z]) or around → the
/// drop or null.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn brink_fn() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(6, Val::Undef);
    let k = crate::brink::K::of(&a[5]);
    let p = [a[3].n(0), a[3].n(1), a[3].n(2)];
    let e = match (place_of(&a[1]), a[0].str().unwrap_or("")) {
        (Some(b), "sense") => crate::brink::sense(b, &a[2], p, [a[4].n(0), a[4].n(1)], &k),
        (Some(b), "around") => crate::brink::around(b, &a[2], p, &k),
        _ => None,
    };
    tape_answer(&e.map(|e| e.to_val()).unwrap_or(Val::Null))
}

// ---- the clone at its armour stand (slice 5p) ----
/// Tape [st, view, d, ctx, knobs, now, mannequins, nearSuit] → [st, {
/// decision, line, say, dressing }] (Dress.decide; st's Sets as lists).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn dress_decide() -> u32 {
    tape_answer(&dress_run(tape_args()))
}
fn dress_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(8, Val::Undef);
    let mut st = a[0].spread();
    let r = crate::dress::decide(&mut st, &a[1], &a[2], &a[3], &a[4], a[5].num(), &a[6], a[7].num());
    Val::Arr(vec![st, r])
}
/// Tape [name, ...]: choose [head (null: none), style, muscle] or arrows
/// [] → the ten suits.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn dress_fn() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(4, Val::Undef);
    let list = |v: Vec<f64>| Val::Arr(v.into_iter().map(Val::Num).collect());
    let r = match a[0].str().unwrap_or("") {
        "choose" => list(crate::dress::choose(if a[1].nullish() { None } else { Some(crate::blade::head_of(&a[1])) }, a[2].str().unwrap_or(""), if a[3].is_undef() { 1000.0 } else { a[3].num() }, None)),
        "arrows" => list(crate::dress::arrows(None)),
        _ => Val::Undef,
    };
    tape_answer(&r)
}

// ---- hazards (slice 5q) ----
/// The page's world: what moves, asked through the `world` import (1
/// water body (x y z bed) → depth, its wade afloat level under as fields
/// 0..3; 2 a field; 3 water at (x z) → level or NaN, its bottom field 4;
/// 4 by a fire (x y z); 5 smoke at (x y z); 6 mechanism i moving; 7 its
/// pose; 8 its root's motion → −1 none, 1 falling or swinging, 0 else,
/// its rate field 5; 9 loose; 10 block id's level; 11 a segment (ax ay az
/// cx cz, level) → its `at` x or NaN, z field 6; 12 the offer at (x y z) →
/// 1 or 0, its use field 8).
struct PageWorld {
    water: bool,
    fire: bool,
    mech: bool,
}
fn w(op: u32, a: f64, b: f64, c: f64, d: f64, e: f64) -> f64 {
    unsafe { world(op, a, b, c, d, e) }
}
fn wf(k: f64) -> f64 {
    w(2, k, 0.0, 0.0, 0.0, 0.0)
}
impl crate::hazard::World for PageWorld {
    fn has_water(&self) -> bool {
        self.water
    }
    fn has_fire(&self) -> bool {
        self.fire
    }
    fn has_mech(&self) -> bool {
        self.mech
    }
    fn water_body(&mut self, p: [f64; 3], bed: f64) -> crate::hazard::WaterBody {
        let depth = w(1, p[0], p[1], p[2], bed, 0.0);
        if !(depth > 0.0) {
            return crate::hazard::WaterBody { depth, ..Default::default() };
        }
        crate::hazard::WaterBody { depth, wade: wf(0.0), afloat: wf(1.0) != 0.0, level: wf(2.0), under: wf(3.0) != 0.0 }
    }
    fn water_at(&mut self, x: f64, z: f64) -> Option<(f64, f64)> {
        let l = w(3, x, z, 0.0, 0.0, 0.0);
        if l.is_nan() { None } else { Some((l, wf(4.0))) }
    }
    fn by_fire(&mut self, x: f64, y: f64, z: f64) -> bool {
        w(4, x, y, z, 0.0, 0.0) != 0.0
    }
    fn smoke_at(&mut self, p: [f64; 3]) -> f64 {
        w(5, p[0], p[1], p[2], 0.0, 0.0)
    }
    fn moving(&mut self, i: usize) -> bool {
        w(6, i as f64, 0.0, 0.0, 0.0, 0.0) != 0.0
    }
    fn pose(&mut self, i: usize) -> f64 {
        w(7, i as f64, 0.0, 0.0, 0.0, 0.0)
    }
    fn row(&mut self, i: usize) -> Option<(bool, f64)> {
        let r = w(8, i as f64, 0.0, 0.0, 0.0, 0.0);
        if r < 0.0 { None } else { Some((r == 1.0, wf(5.0))) }
    }
    fn loose(&mut self, i: usize) -> bool {
        w(9, i as f64, 0.0, 0.0, 0.0, 0.0) != 0.0
    }
    fn level(&mut self, id: usize) -> f64 {
        w(10, id as f64, 0.0, 0.0, 0.0, 0.0)
    }
    fn segment(&mut self, a: [f64; 3], c: [f64; 3]) -> Option<[f64; 3]> {
        let x = w(11, a[0], a[1], a[2], c[0], c[2]);
        if x.is_nan() { None } else { Some([x, wf(7.0), wf(6.0)]) }
    }
    fn offer(&mut self, p: [f64; 3]) -> Option<f64> {
        if w(12, p[0], p[1], p[2], 0.0, 0.0) != 0.0 { Some(wf(8.0)) } else { None }
    }
}
/// Tape [map] (Hazard.make's, see hazard::Map::of) → its handle.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn hazard_make() -> u32 {
    let a = tape_args();
    let m = crate::hazard::Map::of(a.first().unwrap_or(crate::val::undef()));
    let h = Box::into_raw(Box::new(m)) as usize as u32;
    tape_answer(&crate::val::Val::Num(h as f64))
}
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub unsafe extern "C" fn hazard_free(h: u32) {
    drop(unsafe { Box::from_raw(h as usize as *mut crate::hazard::Map) });
}
fn hazard_h<'a>(map: &'a crate::hazard::Map, place_h: f64, world: &'a mut PageWorld, v: &'a crate::val::Val, nav: Option<(&'a Nav, &'a mut Scratch)>) -> crate::hazard::H<'a> {
    use crate::val::Val;
    crate::hazard::H {
        map,
        b: unsafe { place(place_h as usize) },
        w: world,
        floats: !matches!(v.get("floats"), Val::Bool(false)),
        wind: v.get("wind").num(),
        vk: v.get("k"),
        nav,
        mech_reach: v.get("mechReach").num(),
    }
}
/// Tape [map, place, me, level, ctx, view] → Hazard.bankOut's point or null.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn hazard_bank_out() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(6, Val::Undef);
    let map = unsafe { &*(a[0].num() as usize as *const crate::hazard::Map) };
    let v = &a[5];
    let mut world = PageWorld { water: v.get("water").truthy(), fire: v.get("fire").truthy(), mech: v.get("mech").truthy() };
    let mut h = hazard_h(map, a[1].num(), &mut world, v, None);
    let me = [a[2].n(0), a[2].n(1), a[2].n(2)];
    let r = crate::hazard::bank_out(&mut h, me, a[3].num(), &a[4]);
    tape_answer(&r.map(|p| Val::Arr(p.iter().map(|&x| Val::Num(x)).collect())).unwrap_or(Val::Null))
}
/// Tape [st, map, decision, ctx, k, now, place, nav (null: none), view {
/// floats, wind, k, water, fire, mech, mechReach }] → [st, answer]
/// (Hazard.decide past its `!H.v`).
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
#[allow(static_mut_refs)]
pub extern "C" fn hazard_decide() -> u32 {
    tape_answer(&hazard_run(tape_args()))
}
fn hazard_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(9, Val::Undef);
    let mut st = a[0].spread();
    let map = unsafe { &*(a[1].num() as usize as *const crate::hazard::Map) };
    let r = {
        let v = &a[8];
        let mut world = PageWorld { water: v.get("water").truthy(), fire: v.get("fire").truthy(), mech: v.get("mech").truthy() };
        let nav = if a[7].finite() { Some((unsafe { &*(nav(a[7].num() as usize) as *const Nav) }, scratch())) } else { None };
        let mut h = hazard_h(map, a[6].num(), &mut world, v, nav);
        crate::hazard::decide(&mut h, &mut st, &a[2], &a[3], &a[4], a[5].num())
    };
    Val::Arr(vec![st, r])
}

// ---- the clone's frame in one call (slice 5r) ----
/// How the page's attack `hand` crosses to `world` op 20: undefined 0,
/// null 1, "left" 2, "right" 3, else 4.
fn hand_code(h: &crate::val::Val) -> f64 {
    use crate::val::Val;
    match h.inner() {
        Val::Undef => 0.0,
        Val::Null => 1.0,
        _ if h.is("left") => 2.0,
        _ if h.is("right") => 3.0,
        _ => 4.0,
    }
}
/// What Pace.decide's `pre` is with no decision (pace.js's NO_PRE).
fn no_pre() -> crate::val::Val {
    use crate::val::Val;
    Val::Arr(vec![false.into(), 500.0.into(), 180.0.into(), 70.0.into(), 0.0.into(), Val::Null, 0.0.into(), 2.0.into(), false.into(), 12.5.into(), 1.0.into(), Val::Null])
}
/// Tape [told, first (Feet.decide's 14 args when told, else Mind.decide's
/// 6), senses handle, steer [view, m, now], ward (Ward.decide's 10, the
/// decision at 2), pace (Pace.decide's 8: the decision at 2, its ctx at 4
/// without guard and ward, its pre at 7, null when it has none)] →
/// [first's answer, the warded decision, ward's answer, pace's answer]:
/// the clone's feet (or plain mind), its senses' steer, its guard and its
/// pace, one after another as npcThink had them. The attack's cost
/// (Pace's pre) is asked of the page: `world` op 20 (heavy, holdMs, hand
/// code, move fwd, move side).
fn front_run(mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(6, Val::Undef);
    let told = a[0].truthy();
    let first = if told { feet_run(a[1].items().to_vec()) } else { mind_run(a[1].items().to_vec()) };
    let d = if told { first.at(1).clone() } else { first.at(0).clone() };
    let st = &a[3];
    let steered = crate::senses::steer(senses(a[2].num() as usize), &d, st.at(0), st.at(1), st.at(2).num()).unwrap_or(d);
    let mut wa = a[4].items().to_vec();
    wa.resize(10, Val::Undef);
    wa[2] = steered.clone();
    let wout = ward_run(wa);
    let dw = if wout.at(1).is_undef() { steered } else { wout.at(1).clone() };
    let mut pa = a[5].items().to_vec();
    pa.resize(8, Val::Undef);
    pa[2] = dw.clone();
    let mut ctx = pa[4].spread();
    ctx.set("guard", wout.at(2).clone());
    let mut ward = Val::obj();
    ward.set("read", wout.at(0).get("read").clone());
    ctx.set("ward", ward);
    pa[4] = ctx;
    pa[7] = if pa[7].nullish() || !dw.truthy() {
        no_pre()
    } else {
        let mut pre = pa[7].slice();
        let at = dw.get("attack");
        let cost = if at.truthy() {
            let mv = at.get("move");
            w(20, if at.get("kind").is("heavy") { 1.0 } else { 0.0 }, at.get("holdMs").num(), hand_code(at.get("hand")), mv.get("fwd").num(), mv.get("side").num())
        } else {
            0.0
        };
        if let Val::Arr(x) = &mut pre {
            x[4] = cost.into();
        }
        pre
    };
    let pout = pace_run(pa);
    Val::Arr(vec![first, dw, wout, pout])
}
/// `layer`'s arguments with the decision `d` at `at` (`args` a list from the page).
fn with_d(args: &crate::val::Val, at: usize, d: &crate::val::Val, n: usize) -> Vec<crate::val::Val> {
    let mut a = args.items().to_vec();
    a.resize(n, crate::val::Val::Undef);
    a[at] = d.clone();
    a
}
/// `ctx` (a record, or null) with `kv` set.
fn ctx_with(ctx: &crate::val::Val, kv: Vec<(&str, crate::val::Val)>) -> crate::val::Val {
    if ctx.nullish() {
        return ctx.clone();
    }
    let mut c = ctx.spread();
    for (k, v) in kv {
        c.set(k, v);
    }
    c
}
/// Tape [[d] (Pace's decision, as deep as Gear took it), guard (Pace's), retches, dress, gear,
/// mend, archer, gunner, thrower (its bow not thrown), thrower (thrown:
/// `world` op 21 tells the page which), weather, brink, hazard] → each layer's
/// answer (null for one not asked): the clone's layers after its pace, as
/// npcThink had them, one after another (each a list of its export's
/// arguments, the decision left for this to fill; null: not asked this
/// frame; gear null: off, the decision and guard as they are). Hazard's
/// [args, maxDrop [not fleeing, fleeing], player's feet, its own height]:
/// its ctx's mode, goalY and maxDrop are the decision's.
fn back_run(d0: crate::val::Val, guard0: bool, mut a: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    a.resize(13, Val::Undef);
    let retches = a[2].truthy();
    let field = |r: &Val, k: &str| r.get(k).clone();
    // dress, then gear (dressing, the gear waits)
    let dress = if a[3].nullish() { Val::Null } else { dress_run(with_d(&a[3], 2, &d0, 8)) };
    let dressed = if dress.nullish() { Val::Null } else { dress.at(1).clone() };
    let dressing = dressed.truthy() && dressed.get("dressing").truthy();
    let gear = if dressing || a[4].nullish() {
        Val::Null
    } else {
        let mut ga = with_d(&a[4], 2, &d0, 7);
        ga[3] = ctx_with(&ga[3], vec![("guard", guard0.into())]);
        gear_run(ga)
    };
    let (mut d, guard_g) = if dressing {
        (field(&dressed, "decision"), false)
    } else if gear.nullish() {
        (d0.clone(), guard0)
    } else {
        (field(gear.at(1), "decision"), gear.at(1).get("guard").truthy())
    };
    // mend; retching, no blow, dash or run
    let mend = if a[5].nullish() { Val::Null } else { mend_run(with_d(&a[5], 2, &d, 8)) };
    let wrapping = mend.truthy() && mend.at(1).get("wrapping").truthy();
    if mend.truthy() {
        d = field(mend.at(1), "decision");
    }
    if retches {
        let mut o = d.spread();
        o.set("attack", Val::Null);
        o.set("dash", false.into());
        o.set("run", false.into());
        d = o;
    }
    let mut guard = if wrapping || retches { false } else { guard_g };
    // the bow, the gun, throwing
    let mut aa = with_d(&a[6], 2, &d, 8);
    aa[3] = ctx_with(&aa[3], vec![("guard", guard.into()), ("wrapping", wrapping.into())]);
    let archer = archer_run(aa);
    d = field(archer.at(1), "decision");
    guard = archer.at(1).get("guard").truthy();
    let mut na = with_d(&a[7], 2, &d, 8);
    na[3] = ctx_with(&na[3], vec![("guard", guard.into())]);
    let gunner = gunner_run(na);
    d = field(gunner.at(1), "decision");
    guard = gunner.at(1).get("guard").truthy();
    let bow_throw = archer.at(1).get("throwBow").truthy();
    w(21, if bow_throw { 1.0 } else { 0.0 }, 0.0, 0.0, 0.0, 0.0);
    let mut ta = with_d(&a[if bow_throw { 9 } else { 8 }], 2, &d, 9);
    ta[3] = ctx_with(&ta[3], vec![("guard", guard.into()), ("wrapping", wrapping.into()), ("pulling", archer.at(0).get("pull").truthy().into())]);
    let thrower = thrower_run(ta);
    d = field(thrower.at(1), "decision");
    // the weather, edges, hazards
    let weather = if a[10].nullish() { Val::Null } else { weather_run(with_d(&a[10], 2, &d, 7)) };
    if weather.truthy() && !weather.at(1).is_undef() {
        d = field(weather.at(1), "decision");
    }
    let brink = if a[11].nullish() { Val::Null } else { brink_run(with_d(&a[11], 1, &d, 7)) };
    if brink.truthy() && brink.at(1).truthy() && brink.at(1).get("kind").truthy() {
        d = field(brink.at(1), "decision");
    }
    let hazard = if a[12].nullish() {
        Val::Null
    } else {
        let hz = &a[12];
        let mut ha = with_d(hz.at(0), 2, &d, 9);
        let g = d.get("goal");
        let (you, own_y) = (hz.at(2), hz.at(3).num());
        let goal_y = if g.truthy() {
            if crate::js::hypot(g.n(0) - you.n(0), g.n(1) - you.n(2)) < 4.0 {
                you.n(1)
            } else {
                unsafe { place(ha[6].num() as usize) }.ground_at(g.n(0), g.n(1), f64::INFINITY, 0.0).unwrap_or(own_y)
            }
        } else {
            f64::NAN
        };
        let mut kv = vec![("goalY", Val::Num(goal_y)), ("maxDrop", hz.at(1).at(if d.get("mode").is("flee") { 1 } else { 0 }).clone())];
        if !d.get("mode").is_undef() {
            kv.push(("mode", d.get("mode").clone()));
        }
        ha[3] = ctx_with(&ha[3], kv);
        hazard_run(ha)
    };
    Val::Arr(vec![dress, gear, mend, archer, gunner, thrower, weather, brink, hazard])
}
/// Tape [front (think_front's), back (think_back's, its decision and
/// guard Pace's here)] → [front's answer, back's]: the clone's whole chain
/// of layers in one call.
#[cfg_attr(target_arch = "wasm32", unsafe(no_mangle))]
pub extern "C" fn think() -> u32 {
    use crate::val::Val;
    let mut a = tape_args();
    a.resize(2, Val::Undef);
    tape_answer(&think_vals(a[0].items().to_vec(), a[1].items().to_vec()))
}
/// [`think`] on records already made (natively, the host's: its senses,
/// place and nav handles addresses, what is asked back answered by the
/// [`host::Host`] set for the call).
pub fn think_vals(front: Vec<crate::val::Val>, back: Vec<crate::val::Val>) -> crate::val::Val {
    use crate::val::Val;
    let front = front_run(front);
    let pace = front.at(3);
    let d = if pace.at(1).is_undef() { front.at(1).clone() } else { pace.at(1).clone() };
    let back = back_run(d, pace.at(2).truthy(), back);
    Val::Arr(vec![front, back])
}
/// The address of a thing, as handles are passed in records.
pub fn handle<T>(t: &mut T) -> f64 {
    t as *mut T as usize as f64
}
/// A weapon row lent for the trials (`Core.row`'s, on the page), by key.
#[allow(static_mut_refs)]
pub fn lend_row(key: u32, row: crate::attack::Row) {
    let rows = unsafe { &mut ROWS };
    let k = key as usize;
    if rows.len() <= k {
        rows.resize(k + 1, None);
    }
    rows[k] = Some(row);
}
