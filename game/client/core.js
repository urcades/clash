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
  // danger, 2 its footing (each set for the call that needs it)
  const cbs = [null, null, null];
  const clock = typeof performance !== "undefined" ? () => performance.now() : () => Date.now();
  const X = new WebAssembly.Instance(new WebAssembly.Module(decode(B64)), { env: { cb: (k, x, y, z) => cbs[k](x, y, z), now: clock, msin: Math.sin, mcos: Math.cos } }).exports;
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
  function navNew(b, o) {
    const h = X.nav_new(place(b), o.hull, o.height, o.step, o.jump);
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

  return { ready: true, motion, mio, motionStep, motionAngles, walkIO, walkStep, place, sync, navNew, navFree, navGrow, navTouch, navNodes, navDigest, navNodeAt, navNodeXYZ, navFind, navReachable, navClear, freed };
})();
