// The shared Rust core (crates/core; docs/superpowers/specs/
// 2026-12-16-rust-core-design.md): the fighter's code written once in Rust,
// run here as WebAssembly by the page and by the deathmatch's bots' host
// alike, so the player, the clone and every bot run the same code (and the
// server can run it natively later). Slice 1: the clone's map and ways
// (Nav), over the core's mirror of the place.
//
// The module is the server's `window.CORE_WASM` (base64, ahead of game.js;
// tools and tests set it from game/client/core.wasm), compiled at once
// (synchronously, as browsers allow for a module this small).
//
//   Core.place(b) → the core's mirror of built place b (made the first time,
//     its arrays copied in); Core.sync(b, ids): those blocks copied again
//     after a change (Place.apply, raise, setOff).
//   Core.nav* : Nav's map, ways, reachable places, straight walks.
//   Core.motion/mio/motionStep/motionAngles: Motion's walker and standing
//     pose (slice 3).
//   Core.body/moved/firstTouch: placed bodies and the contact test (slice 4).
//   Core.cowerCreate/cowerStep/cowerPose: the helpless clone's body (slice 5).
//   Core.ready: whether the core loaded (the grid's worker has none).
window.Core = (() => {
  const B64 = typeof window !== "undefined" ? window.CORE_WASM : undefined;
  if (typeof B64 !== "string" || typeof WebAssembly === "undefined") return { ready: false };
  // (base64, by hand: atob is not everywhere the page's code runs)
  function decode(s) {
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", map = new Uint8Array(128);
    for (let i = 0; i < 64; i++) map[A.charCodeAt(i)] = i;
    s = s.replace(/[^A-Za-z0-9+/]/g, "");
    const out = new Uint8Array(Math.floor((s.length * 3) / 4));
    let o = 0;
    for (let i = 0; i < s.length; i += 4) {
      const n = (map[s.charCodeAt(i)] << 18) | (map[s.charCodeAt(i + 1)] << 12) | ((i + 2 < s.length ? map[s.charCodeAt(i + 2)] : 0) << 6) | (i + 3 < s.length ? map[s.charCodeAt(i + 3)] : 0);
      if (o < out.length) out[o++] = n >> 16;
      if (o < out.length) out[o++] = (n >> 8) & 255;
      if (o < out.length) out[o++] = n & 255;
    }
    return out;
  }
  // what the core calls back: 0 a search's danger, 1 a straight walk's
  // danger, 2 its footing, 3 whether a point is under water (a flight's) (each set for the call that needs it)
  const cbs = [null, null, null, null, null, null, null, null, null, null, null, null, null];
  const clock = typeof performance !== "undefined" ? () => performance.now() : () => Date.now();
  // (slice 5q) the place's hazards as they are now, asked by op: Hazard's
  let worldFn = null;
  const X = new WebAssembly.Instance(new WebAssembly.Module(decode(B64)), { env: { cb: (k, x, y, z) => cbs[k](x, y, z), world: (op, a, b, c, d, e) => worldFn(op, a, b, c, d, e), now: clock, msin: Math.sin, mcos: Math.cos, masin: Math.asin, mlog: Math.log, mtan: Math.tan, matan: Math.atan } }).exports;
  const mem = () => X.memory.buffer;
  const out = (n) => new Float64Array(mem(), X.out_ptr(), n);
  const freed = typeof FinalizationRegistry !== "undefined" ? new FinalizationRegistry(([f, h]) => X[f](h)) : null;

  // ---- the place ----
  function place(b) {
    if (b.core) return b.core;
    const g = b.ground, c = b.cols;
    const h = X.place_new(b.count, g.w, g.d, c.w, c.d, c.ids.length);
    const f = b.field;
    X.place_frame(h, f[0], f[1], f[2], f[3], f[4], f[5], g.x0, g.z0, g.cell, c.x0, c.z0);
    const view = (T, which, n) => new T(mem(), X.place_ptr(h, which), n);
    view(Int32Array, 0, b.blocks.length).set(b.blocks);
    view(Uint8Array, 1, b.count).set(b.level);
    view(Uint8Array, 2, b.count).set(b.off);
    view(Int32Array, 3, g.index.length).set(g.index);
    view(Float64Array, 4, g.top.length).set(g.top);
    view(Int32Array, 5, c.start.length).set(c.start);
    view(Int32Array, 6, c.ids.length).set(c.ids);
    view(Float64Array, 7, c.top.length).set(c.top);
    if (freed) freed.register(b, ["place_free", h]);
    b.core = h;
    return h;
  }
  // blocks `ids` copied again (their heights, level, whether out of the way)
  function sync(b, ids) {
    if (!b.core) return;
    const h = b.core, B = new Int32Array(mem(), X.place_ptr(h, 0), b.blocks.length), L = new Uint8Array(mem(), X.place_ptr(h, 1), b.count), O = new Uint8Array(mem(), X.place_ptr(h, 2), b.count);
    for (const id of ids) {
      for (let k = 0; k < 7; k++) B[7 * id + k] = b.blocks[7 * id + k];
      L[id] = b.level[id];
      O[id] = b.off[id];
    }
  }

  // ---- the map (Nav's) ----
  // (o.region [x0, z0, x1, z1], m: a map of that part of the place only; the
  // core takes a map's bounds from the place's field as it is made)
  function navNew(b, o) {
    const p = place(b), f = b.field, r = o.region, g = b.ground, c = b.cols;
    const frame = (x0, z0, x1, z1) => X.place_frame(p, x0, f[1], z0, x1, f[4], z1, g.x0, g.z0, g.cell, c.x0, c.z0);
    if (r) frame(r[0], r[1], r[2], r[3]);
    const h = X.nav_new(p, o.hull, o.height, o.step, o.jump);
    if (r) frame(f[0], f[2], f[3], f[5]);
    return h;
  }
  const navFree = (h) => X.nav_free(h);
  const navGrow = (h, b, ms) => X.nav_grow(h, place(b), ms) !== 0;
  const navTouch = (h, x0, z0, x1, z1) => X.nav_touch(h, x0, z0, x1, z1);
  const navNodes = (h) => X.nav_nodes(h);
  const navDigest = (h) => X.nav_digest(h) >>> 0;
  const navNodeAt = (h, p) => X.nav_node_at(h, p[0], p[1], p[2]);
  const navNodeXYZ = (h, node) => { X.nav_node_xyz(h, node); return Array.from(out(3)); };
  const KINDS = ["walk", "jump", "drop"];
  function navFind(h, a, c, maxDrop, budget, danger) {
    cbs[0] = danger;
    let n;
    try { n = X.nav_find(h, a[0], a[1], a[2], c[0], c[1], c[2], maxDrop, budget, danger ? 1 : 0); } finally { cbs[0] = null; }
    if (n < 0) return null;
    const o = out(5 * n), way = new Array(n);
    for (let i = 0; i < n; i++) way[i] = { x: o[5 * i], y: o[5 * i + 1], z: o[5 * i + 2], kind: KINDS[o[5 * i + 3]], node: o[5 * i + 4] };
    return way;
  }
  // every place reachable, in the order settled: Float64Array, 4 each (x y z cost); null none
  function navReachable(h, a, maxCost, maxDrop, budget, danger) {
    cbs[0] = danger;
    let n;
    try { n = X.nav_reachable(h, a[0], a[1], a[2], maxCost, maxDrop, budget, danger ? 1 : 0); } finally { cbs[0] = null; }
    return n < 0 ? null : out(4 * n).slice();
  }
  function navClear(b, a, c, step, height, hull, danger, footing) {
    cbs[1] = danger; cbs[2] = footing;
    try { return X.nav_clear(place(b), a[0], a[1], a[2], c[0], c[1], c[2], step, height, hull, danger ? 1 : 0, footing ? 1 : 0) !== 0; } finally { cbs[1] = cbs[2] = null; }
  }

  // ---- the walker's feet (Nav.stepBody's) ----
  // its 40 numbers in and out (crates/core/src/ffi.rs's IO, as laid out there)
  const walkIO = () => new Float64Array(mem(), X.io_ptr(), 40);
  const walkStep = (b, dt, jump) => X.walk_step(place(b), dt, jump ? 1 : 0);

  // ---- posing (Motion's) ----
  // a rig's posing from its description (Motion's `coreRig`: f64s laid out
  // as ffi.rs's DESC says), its record and state in MIO (100 f64s)
  function motion(desc) {
    const at = X.desc_ptr(desc.length); // (before the view: it may grow the memory)
    new Float64Array(mem(), at, desc.length).set(desc);
    return X.motion_new();
  }
  const mio = () => new Float64Array(mem(), X.mio_ptr(), 100);
  const motionStep = (h, dt) => X.motion_step(h, dt);
  const motionAngles = (h, walker) => out(X.motion_angles(h, walker ? 1 : 0));

  // ---- contact (Cut's) ----
  // the core's copy of placed body `rigid` (Cut.rigid's), its world and
  // axes copied in again after each Cut.place (`moved`)
  const bodies = new WeakMap(), synced = new WeakSet(), reaches = new WeakMap();
  function body(rigid) {
    let h = bodies.get(rigid);
    if (!h) {
      h = X.body_new(rigid.count);
      const at = X.body_ptr(h, 0);
      new Uint16Array(mem(), at, rigid.count).set(rigid.bone.subarray(0, rigid.count));
      if (freed) freed.register(rigid, ["body_free", h]);
      bodies.set(rigid, h);
    }
    if (!synced.has(rigid)) {
      const ax = rigid.axes;
      if (ax) { const at = X.body_axes(h, ax.length / 9); new Float64Array(mem(), at, ax.length).set(ax); }
      const at = X.body_ptr(h, 1);
      new Float32Array(mem(), at, 3 * rigid.count).set(rigid.world.subarray(0, 3 * rigid.count));
      synced.add(rigid);
    }
    return h;
  }
  const moved = (rigid) => synced.delete(rigid);
  // a box profile's handle (Cut.reach's; 0 for the sword's sphere, a number)
  function reach(p) {
    if (typeof p === "number") return 0;
    let h = reaches.get(p);
    if (h) return h;
    const d = [p.thrust ? 1 : 0, p.lengthMm, p.grow, p.max, p.step, p.zones.length];
    for (const z of p.zones) d.push(z.fromMm, z.toMm, z.g, z.point ? 1 : 0);
    const at = X.desc_ptr(d.length);
    new Float64Array(mem(), at, d.length).set(d);
    h = X.reach_new();
    if (freed) freed.register(p, ["reach_free", h]);
    reaches.set(p, h);
    return h;
  }
  // Where between blade `prev` (null: none) and `blade` the blade first
  // touches any of `bodies` ({ centre, radius, rigid }) near its path, by
  // `reach`, thrusting or not: the least fraction, −1 for none.
  function firstTouch(prev, blade, all, p, thrust) {
    // (the bodies whose sphere lies off the path's box, grown by the reach,
    // are passed over here, as the core would, so as not to copy them in)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], most = typeof p === "number" ? p : p.max;
    for (const s of prev ? [prev, blade] : [blade]) for (const q of [s.base, s.tip]) for (let k = 0; k < 3; k++) {
      if (q[k] < lo[k]) lo[k] = q[k];
      if (q[k] > hi[k]) hi[k] = q[k];
    }
    const list = all.filter((v) => {
      const c = v.centre, g = v.radius + most;
      return !(c[0] < lo[0] - g || c[0] > hi[0] + g || c[1] < lo[1] - g || c[1] > hi[1] + g || c[2] < lo[2] - g || c[2] > hi[2] + g);
    });
    if (!list.length) return -1;
    const r = reach(p), hs = list.map((v) => body(v.rigid)), n = list.length;
    const at = X.desc_ptr(13 + 5 * n), d = new Float64Array(mem(), at, 13 + 5 * n);
    d[0] = prev ? 1 : 0;
    if (prev) for (let k = 0; k < 3; k++) { d[1 + k] = prev.base[k]; d[4 + k] = prev.tip[k]; }
    for (let k = 0; k < 3; k++) { d[7 + k] = blade.base[k]; d[10 + k] = blade.tip[k]; }
    for (let i = 0; i < n; i++) {
      const v = list[i], o = 13 + 5 * i;
      d[o] = v.centre[0]; d[o + 1] = v.centre[1]; d[o + 2] = v.centre[2]; d[o + 3] = v.radius; d[o + 4] = hs[i];
    }
    return X.first_touch(r, r ? 0 : p, thrust ? 1 : 0, n);
  }

  // ---- flight (Bow's) ----
  // Bow.flyTouching's: the flight of state `s` and each step's first touch
  // on `list` (asked of the page: `wet`, whether a point is under water)
  function fly(s, dt, c, wet, keep, wind, len, list, p) {
    const r = reach(p), hs = list.map((v) => body(v.rigid)), n = list.length;
    const at = X.desc_ptr(6 + 5 * n), d = new Float64Array(mem(), at, 6 + 5 * n);
    for (let k = 0; k < 3; k++) { d[k] = s.p[k]; d[3 + k] = s.v[k]; }
    for (let i = 0; i < n; i++) {
      const v = list[i], o = 6 + 5 * i;
      d[o] = v.centre[0]; d[o + 1] = v.centre[1]; d[o + 2] = v.centre[2]; d[o + 3] = v.radius; d[o + 4] = hs[i];
    }
    cbs[3] = wet ? (x, y, z) => (wet([x, y, z]) ? 1 : 0) : null;
    let m;
    try { m = X.fly(dt, c, wet ? 1 : 0, keep, wind ? 1 : 0, wind ? wind[0] : 0, wind ? wind[1] : 0, wind ? wind[2] : 0, len, r, r ? 0 : p, n); } finally { cbs[3] = null; }
    const o = out(14 * m), segs = new Array(m);
    for (let i = 0; i < m; i++) {
      const q = 14 * i, from = { p: [o[q], o[q + 1], o[q + 2]], v: [o[q + 3], o[q + 4], o[q + 5]] }, to = { p: [o[q + 6], o[q + 7], o[q + 8]], v: [o[q + 9], o[q + 10], o[q + 11]] };
      const k = o[q + 13];
      segs[i] = { from, to, hit: k >= 0 ? { u: o[q + 12], v: list[k] } : k === -1 ? null : undefined };
    }
    return segs;
  }

  // Bout.weaponTouch's (past its checks): [u, along, solid] or null; `zb`
  // the weapon's solidZones
  function weaponTouch(prev, blade, solids, zb) {
    const d = [prev ? 1 : 0];
    if (prev) d.push(prev.base[0], prev.base[1], prev.base[2], prev.tip[0], prev.tip[1], prev.tip[2]); else d.push(0, 0, 0, 0, 0, 0);
    d.push(blade.base[0], blade.base[1], blade.base[2], blade.tip[0], blade.tip[1], blade.tip[2], zb.length);
    for (const z of zb) d.push(z.from, z.to, z.half);
    d.push(solids.length);
    for (const s of solids) {
      d.push(s.plate ? 1 : 0, s.base[0], s.base[1], s.base[2], s.tip[0], s.tip[1], s.tip[2]);
      if (s.plate) {
        d.push(s.plate.half, s.plate.corners.length);
        for (const c of s.plate.corners) d.push(c[0], c[1], c[2]);
      } else {
        const zs = s.zones || [];
        d.push(zs.length);
        for (const z of zs) d.push(z.from, z.to, z.half);
      }
    }
    const at = X.desc_ptr(d.length);
    new Float64Array(mem(), at, d.length).set(d);
    if (!X.weapon_touch()) return null;
    const o = out(3);
    return [o[0], o[1], o[2]];
  }

  // ---- arms kept out of the body (crates/core/src/clear.rs) ----
  // One arm of angle set `a` (its three joints `ids`) moved out of the
  // body, in place, with the weapon it holds from `back` behind the palm to
  // `ahead` of it (metres; 0, 0: none), or as the `second` hand on one;
  // `rig` Motion.coreRig's { h, keys }.
  function anglesIn(rig, a) {
    const io = mio(), keys = rig.keys;
    for (let i = 0; i < keys.length; i++) { const v = a[keys[i]]; for (let k = 0; k < 3; k++) io[3 * i + k] = (v && v[k]) || 0; }
    return io;
  }
  function clearArm(rig, a, ids, left, back, ahead, second, firm = 1) {
    const io = anglesIn(rig, a);
    X.clear_arm(rig.h, left ? 1 : 0, back, ahead, firm, second ? 1 : 0, 0);
    for (const id of ids) { const v = a[id], i = 3 * rig.keys.indexOf(id); for (let k = 0; k < v.length; k++) v[k] = io[i + k]; }
    return a;
  }
  // how much of it is in the body as posed (clear::depth; tools)
  function armDepth(rig, a, left, back, ahead, second) {
    anglesIn(rig, a);
    return X.clear_arm(rig.h, left ? 1 : 0, back, ahead, 1, second ? 1 : 0, 1);
  }

  // ---- the helpless clone's body (Cower; slice 5) ----
  const COWER_MODE = { cower: 1, plead: 2 };
  function cowerCreate(seed) {
    X.cower_create(seed);
    const io = mio();
    return { cower: io[0], plead: io[1], flinch: io[2], phase: io[3], side: io[4] };
  }
  function cowerStep(c, mode, flinch, frameMs) {
    const io = mio();
    io[0] = c.cower; io[1] = c.plead; io[2] = c.flinch;
    X.cower_step(COWER_MODE[mode] || 0, flinch, frameMs);
    c.cower = io[0]; c.plead = io[1]; c.flinch = io[2];
    return c;
  }
  // `ids`: the 11 joints' names in cower_pose's order; rows absent from `angles` skipped
  function cowerPose(h, ids, angles, c, works, held, t) {
    const io = mio();
    io[0] = c.cower; io[1] = c.plead; io[2] = c.flinch; io[3] = c.phase; io[4] = c.side;
    io[5] = works[0] ? 1 : 0; io[6] = works[1] ? 1 : 0; io[7] = held[0] ? 1 : 0; io[8] = held[1] ? 1 : 0; io[9] = t;
    for (let k = 0; k < ids.length; k++) {
      const a = angles[ids[k]];
      for (let i = 0; i < 3; i++) io[10 + 3 * k + i] = a ? a[i] : 0;
    }
    X.cower_pose(h);
    for (let k = 0; k < ids.length; k++) {
      const a = angles[ids[k]];
      if (a) for (let i = 0; i < a.length && i < 3; i++) a[i] = io[10 + 3 * k + i];
    }
    return angles;
  }

  // ---- page records on a tape (crates/core/src/val.rs) ----
  // A plain record goes as its contents and as itself (kept: handed back
  // untouched it is the same object); anything else not plain (a Set, a
  // Map, a function, a typed array) only as itself. Strings go by their
  // number in the string table both sides keep alike (a new one first with
  // its units).
  let tape = new Float64Array(4096), refs = [];
  const syms = new Map(), symList = [], pins = new Map();
  function room(n, more) {
    if (n + more > tape.length) { const u = new Float64Array(Math.max(tape.length * 2, n + more + 64)); u.set(tape); tape = u; }
    return tape;
  }
  // the string's number, told first (at `n`) if new; returns [id, n]
  function sym(v, n) {
    let id = syms.get(v);
    if (id === undefined) {
      const t = room(n, v.length + 2);
      t[n++] = 10; t[n++] = v.length;
      for (let i = 0; i < v.length; i++) t[n++] = v.charCodeAt(i);
      id = symList.length; symList.push(v); syms.set(v, id);
    }
    SYM = id;
    return n;
  }
  let SYM = 0;
  // (objects deeper than `deep` go only as themselves)
  let deep = Infinity;
  function Deep(list, depth) { this.list = list; this.depth = depth; }
  const isNum = (x) => typeof x === "number";
  function put(v, n, depth = 0) {
    let t = room(n, 4);
    if (v === undefined) { t[n++] = 0; return n; }
    if (v === null) { t[n++] = 1; return n; }
    const ty = typeof v;
    if (ty === "boolean") { t[n++] = v ? 3 : 2; return n; }
    if (ty === "number") { t[n++] = 4; t[n++] = v; return n; }
    if (ty === "string") { n = sym(v, n); t = room(n, 2); t[n++] = 5; t[n++] = SYM; return n; }
    const proto = ty === "object" ? Object.getPrototypeOf(v) : undefined;
    // (a list put as one call's arguments would be, with its own depth:
    // several exports' arguments in one call, slice 5r)
    if (proto === Deep.prototype) {
      const outer = deep;
      deep = v.depth + depth;
      try { return put(v.list, n, depth); } finally { deep = outer; }
    }
    // (past `deep`, a short list of numbers still goes as its contents: a
    // point, a direction)
    if (depth > deep && !(Array.isArray(v) && v.length <= 16 && v.every(isNum))) { t[n++] = 8; t[n++] = refs.length; refs.push(v); return n; }
    if (Array.isArray(v)) {
      t[n++] = 9; t[n++] = refs.length; refs.push(v);
      t[n++] = 6; t[n++] = v.length;
      for (let i = 0; i < v.length; i++) n = put(v[i], n, depth + 1);
      return n;
    }
    if (proto === Object.prototype || proto === null) {
      t[n++] = 9; t[n++] = refs.length; refs.push(v);
      const keys = Object.keys(v), ids = new Array(keys.length);
      for (let i = 0; i < keys.length; i++) { n = sym(keys[i], n); ids[i] = SYM; }
      t = room(n, 2);
      t[n++] = 7; t[n++] = keys.length;
      for (let i = 0; i < keys.length; i++) { t = room(n, 1); t[n++] = ids[i]; n = put(v[keys[i]], n, depth + 1); }
      return n;
    }
    t[n++] = 8; t[n++] = refs.length; refs.push(v);
    return n;
  }
  // `fn` with `args` (a list); objects deeper than `depth` (the list 0) go
  // only as themselves. Numbers after the list go as the export's own
  // arguments.
  // (A call may be made from inside another's callback, the page asked
  // something mid-call: its list of page objects is its own, the outer
  // call's put back after; the core's new strings told first. The core
  // makes no pins in a call that calls back so: the senses' calls are the
  // only ones that pin.)
  let calling = 0;
  function call(f, args, depth = Infinity, ...more) {
    const outerRefs = refs, outerDeep = deep;
    // (inside another call the core may have made strings it has not told
    // yet: told first, so that both tables agree on the next number)
    if (calling > 0) {
      const len = X.tape_tell(), t = new Float64Array(mem(), X.tape_out_ptr(), len);
      for (let i = 0; i < len;) {
        const m = t[i + 1], s = String.fromCharCode.apply(null, t.subarray(i + 2, i + 2 + m));
        syms.set(s, symList.length); symList.push(s);
        i += 2 + m;
      }
    }
    calling++;
    refs = [];
    deep = depth;
    const n = put(args, 0);
    const at = X.tape_ptr(n);
    new Float64Array(mem(), at, n).set(tape.subarray(0, n));
    const mine = refs;
    let len;
    try { len = X[f](...more); } finally { refs = mine; deep = outerDeep; calling--; }
    const t = new Float64Array(mem(), X.tape_out_ptr(), len);
    let i = 0;
    // (the pins made, then those let go: these after the answer is read)
    for (let m = t[i++]; m > 0; m--) { pins.set(t[i], refs[t[i + 1]]); i += 2; }
    const gone = t.subarray(i + 1, i + 1 + t[i]);
    i += 1 + t[i];
    const get = () => {
      for (;;) {
        switch (t[i++]) {
          case 0: return undefined;
          case 1: return null;
          case 2: return false;
          case 3: return true;
          case 4: return t[i++];
          case 5: return symList[t[i++]];
          case 6: { const m = t[i++], a = new Array(m); for (let k = 0; k < m; k++) a[k] = get(); return a; }
          case 7: { const m = t[i++], o = {}; for (let k = 0; k < m; k++) { const key = symList[t[i++]]; o[key] = get(); } return o; }
          case 8: return refs[t[i++]];
          case 11: return pins.get(t[i++]);
          case 10: {
            const m = t[i++], s = String.fromCharCode.apply(null, t.subarray(i, i + m));
            i += m;
            syms.set(s, symList.length); symList.push(s);
            continue;
          }
        }
      }
    };
    const v = get();
    for (let k = 0; k < gone.length; k++) pins.delete(gone[k]);
    refs = outerRefs;
    return v;
  }

  // ---- the clone's senses (slice 5): the memory the core's ----
  function sensesNew(s) {
    const h = X.senses_new();
    if (freed) freed.register(s, ["senses_free", h]);
    return h;
  }
  // `fn` on senses `s` (its handle `s.core`) with `args`; its answer's last
  // item the mirror [belief, vel] put on `s`; `rng` the page's chance
  function sensesCall(f, s, args, depth, rng) {
    cbs[4] = rng || null;
    const a = call(f, args, depth, s.core);
    cbs[4] = null;
    const [belief, vel] = a[a.length - 1];
    s.belief = belief;
    s.vel = vel;
    return a;
  }

  const sensesBearing = (x, z, yaw, px, pz) => X.senses_bearing(x, z, yaw, px, pz);

  // ---- the plain mind (slice 5) ----
  // (rng the page's chance, asked for through the core)
  function withRng(rng, f) {
    cbs[4] = rng || null;
    try { return f(); } finally { cbs[4] = null; }
  }
  const mindDecide = (m, view, knobs, now, rng, headMargin, itemReach) => withRng(rng, () => call("mind_decide", [m, view, knobs, now, headMargin, itemReach], 3));
  const mindSwung = (at, min, max, rng) => withRng(rng, () => X.mind_swung(at, min, max));
  const mindChargeHold = (hasDef, windup, holdMs) => X.mind_charge_hold(hasDef ? 1 : 0, windup, holdMs);
  const mindHeadClearOff = (ax, az, ux, uz, hx, hz, r) => X.mind_head_clear_off(ax, az, ux, uz, hx, hz, r);
  const mindAimAt = (you) => call("mind_aim_at", [you], 1);

  // ---- the weather mind (slice 5) ----
  const weatherCost = (drag, depth, grip, fire, slip, foot) => X.weather_cost(drag, depth, grip, fire ? 1 : 0, slip, foot);
  const weatherTemper = (by, fog, snow, shiver, fogBold, coldBold) => X.weather_temper(by, fog, snow, shiver, fogBold, coldBold);
  // [w, out]: the memory after, and { decision, say, light, doing } (undefined: off)
  // ---- the clone's guard (slice 5e) ----
  // (`inside` the page's Feet.inside, asked through the core)
  function wardDecide(w, view, d, belief, gear, knobs, now, rng, hurt, hasSenses, inside) {
    cbs[4] = rng || null;
    cbs[5] = inside ? (x, z) => (inside([x, z]) ? 1 : 0) : null;
    try { return call("ward_decide", [w, view, d, belief, gear, knobs, now, hurt, hasSenses, !!inside], 3); } finally { cbs[4] = cbs[5] = null; }
  }
  // ---- the clone's wind and dash (slice 5f) ----
  // (`ducks` Bout's trial of the duck; `scale(gap, by)` Pace.dashScale, null as NaN)
  function paceDecide(p, view, d, belief, ctx, knobs, now, rng, pre, ducks, scale) {
    cbs[4] = rng || null;
    cbs[6] = () => (ducks() ? 1 : 0);
    cbs[7] = (gap, by) => { const s = scale(gap, by); return s === null ? NaN : s; };
    try { return call("pace_decide", [p, view, d, belief, ctx, knobs, now, pre], 4); } finally { cbs[4] = cbs[6] = cbs[7] = null; }
  }
  // ---- the clone's wrapping (slice 5g) ----
  const mendDecide = (m, view, d, ctx, knobs, now, limit, zMore) => call("mend_decide", [m, view, d, ctx, knobs, now, limit, zMore], 3);
  // ---- the clone and the bow (slice 5h) ----
  const archerDecide = (a, view, d, ctx, knobs, now, rng, limit, zMore) => withRng(rng, () => call("archer_decide", [a, view, d, ctx, knobs, now, limit, zMore], 3));
  // ---- the clone and the gun (slice 5i) ----
  const gunnerDecide = (st, view, d, ctx, knobs, now, rng, limit, zMore) => withRng(rng, () => call("gunner_decide", [st, view, d, ctx, knobs, now, limit, zMore], 3));
  // ---- the clone and throwing (slice 5j) ----
  // (`flight(hand, hands, which)`: a held thing's full speed, which 0, or drag, 1)
  function throwerDecide(t, view, d, ctx, knobs, aimK, now, rng, limit, zMore, flight) {
    cbs[4] = rng || null;
    cbs[8] = flight;
    try { return call("thrower_decide", [t, view, d, ctx, knobs, aimK, now, limit, zMore], 3); } finally { cbs[4] = cbs[8] = null; }
  }
  const weatherDecide = (w, view, d, belief, ctx, k, now) => call("weather_decide", [w, view, d, belief, ctx, k, now], 3);

  // ---- the clone's gear (slice 5l) ----
  // (`kit`: [blade(wi, hand, grip) → descriptor number or −1, field(b, f),
  // reach(wi, hand, grip), grips(wi) → bits], the weapons by their index in
  // ctx.weapons)
  function gearDecide(g, view, d, ctx, knobs, now, rng, kit) {
    cbs[4] = rng || null;
    [cbs[9], cbs[10], cbs[11], cbs[12]] = kit;
    try { return call("gear_decide", [g, view, d, ctx, knobs, now, !!rng], 3); } finally { cbs[4] = cbs[9] = cbs[10] = cbs[11] = cbs[12] = null; }
  }
  const gearBlow = (g, result) => call("gear_blow", [g, result], 2);
  // ---- the clone's blade (slice 5m): Blade's plan and downed ----
  const bladeFn = (args, rng) => withRng(rng, () => call("blade_fn", args, 4));
  // ---- the clone's feet (slice 5n) ----
  const feetDecide = (args, rng) => withRng(rng, () => call("feet_decide", args, 5));
  // ---- hazards (slice 5q) ----
  // the core's copy of Hazard.make's fixed map (made once a place, let go with it)
  function hazardMake(map, owner) {
    const h = call("hazard_make", [map], Infinity);
    if (freed) freed.register(owner, ["hazard_free", h]);
    return h;
  }
  // `f` with `world` the page's answers to the core's questions
  function withWorld(world, f) {
    const outer = worldFn;
    worldFn = world;
    try { return f(); } finally { worldFn = outer; }
  }
  // ---- the clone's frame in one call (slice 5r) ----
  // The clone's layers one after another (ffi.rs `think`): `f` the first
  // ones, { told, first (Feet's or Mind's arguments), senses (its handle),
  // steer, ward, pace (their arguments), inside, ducks, scale, attackCost
  // (Pace's cost of the attack the decision carries, asked mid-call) };
  // `b` the rest, { retches, dress, gear, mend, archer, gunner, thrower
  // (two: the bow not thrown, thrown), weather, brink, hazard (their
  // arguments, null when not asked), kit (Gear's questions), flight (the
  // Thrower's two), world (Hazard's) }. → [[first, warded decision, ward,
  // pace], [dress, gear, mend, archer, gunner, thrower, weather, brink,
  // hazard]] (their answers)
  function think(f, b, rng) {
    const HANDS = [undefined, null, "left", "right", undefined];
    let thrown = 0;
    cbs[4] = rng || null;
    cbs[5] = f.inside ? (x, z) => (f.inside([x, z]) ? 1 : 0) : null;
    cbs[6] = () => (f.ducks() ? 1 : 0);
    cbs[7] = (gap, by) => { const s = f.scale(gap, by); return s === null ? NaN : s; };
    cbs[8] = (h, hs, w) => b.flight[thrown](h, hs, w);
    if (b.kit) [cbs[9], cbs[10], cbs[11], cbs[12]] = b.kit;
    const ask = (op, x, y, z, d, e) => {
      if (op === 20) return f.attackCost({ kind: x ? "heavy" : "light", holdMs: Number.isNaN(y) ? undefined : y, hand: HANDS[z], move: Number.isNaN(d) && Number.isNaN(e) ? undefined : { fwd: d, side: e } });
      if (op === 21) { thrown = x; return 0; }
      return b.world ? b.world(op, x, y, z, d, e) : 0;
    };
    const deep = (a, n) => (a ? new Deep(a, n) : null);
    const front = [f.told, new Deep(f.first, f.told ? 5 : 3), f.senses, new Deep(f.steer, 2), new Deep(f.ward, 3), new Deep(f.pace, 4)];
    const back = [null, null, b.retches, deep(b.dress, 4), deep(b.gear, 3), deep(b.mend, 3), new Deep(b.archer, 3), new Deep(b.gunner, 3), new Deep(b.thrower[0], 3), new Deep(b.thrower[1], 3), deep(b.weather, 3), deep(b.brink, 3), b.hazard && [new Deep(b.hazard.args, 5), b.hazard.maxDrop, b.hazard.you, b.hazard.y]];
    try {
      return withWorld(ask, () => call("think", [front, back], Infinity));
    } finally { for (let k = 4; k <= 12; k++) cbs[k] = null; }
  }
  const hazardDecide = (args, world) => withWorld(world, () => call("hazard_decide", args, 5));
  const hazardBankOut = (args, world) => withWorld(world, () => call("hazard_bank_out", args, 5));

  // ---- the swing's posing (Attack's: crates/core/src/attack.rs) ----
  // A weapon row lent to the core once, by its key (the core keeps what
  // posing reads of it; the page's rows do not change).
  const rowKeys = new WeakMap();
  let rowCount = 0;
  function rowKey(row) {
    let k = rowKeys.get(row);
    if (k === undefined) {
      rowKeys.set(row, (k = rowCount++));
      call("attack_row", [row], Infinity, k);
    }
    return k;
  }
  // Bout.trialPath's samples ({ base, tip } each), or null, for posing
  // handle `h` (Motion.coreRig's).
  function trialPath(h, row, style, grip, hand, kind, variant, height) {
    const f = call("attack_trial_path", [style, Number.isFinite(grip) ? grip : null, hand, kind, variant, height], Infinity, h, rowKey(row));
    if (!f) return null;
    const out = [];
    for (let i = 0; i < f.length; i += 6) out.push({ base: [f[i], f[i + 1], f[i + 2]], tip: [f[i + 3], f[i + 4], f[i + 5]] });
    return out;
  }

  const pinned = () => pins.size; // (how many page objects the core holds)
  return { ready: true, call, pinned, rowKey, trialPath, sensesNew, sensesCall, sensesBearing, mindDecide, mindSwung, mindChargeHold, mindHeadClearOff, mindAimAt, wardDecide, paceDecide, mendDecide, archerDecide, gunnerDecide, throwerDecide, gearDecide, gearBlow, bladeFn, feetDecide, think, hazardMake, hazardDecide, hazardBankOut, weatherCost, weatherTemper, weatherDecide, cowerCreate, cowerStep, cowerPose, clearArm, armDepth, body, moved, firstTouch, fly, weaponTouch, motion, mio, motionStep, motionAngles, walkIO, walkStep, place, sync, navNew, navFree, navGrow, navTouch, navNodes, navDigest, navNodeAt, navNodeXYZ, navFind, navReachable, navClear, freed };
})();
