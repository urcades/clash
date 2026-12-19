// Hazards, slice 3: fire, in the browser. What burns is the server's
// (game/src/fire.rs): its `fire` frame says which blocks burn (the plan's
// lit parts, the braziers' coal and the candles, among them), how much oil
// lies on which, the smoke in each room, the lit and hot things and the
// bodies aflame. The page draws it and asks the few things the rules need
// of it: whether a body is by a fire (its `heat` lines, the E offer to
// light what a hand holds), the smoke at a head (its wind, choking). Pure;
// `Fire.use(F)` / `Fire.current()` is the page's.
//
//   Fire.make() → F: nothing burning
//   Fire.set(F, msg): the `fire` frame (net.js: { blocks, smoke, items,
//     bodies })
//   Fire.burning(F, b) → [{ id, box (m: x0 y0 z0 x1 y1 z1), heat, oil }]:
//     the blocks burning now, of built place b (gone ones passed over)
//   Fire.near(F, b, p, reach) → the distance (m) from p to the nearest
//     burning block, if within `reach` (m), else null
//   Fire.room(b, p) → the index of the plan's room p (m) is in, or −1
//   Fire.smokeAt(F, b, p) → the smoke at p (0..1: its room's)
//   Fire.aflame(F, body) → its aflame bits (0 none); Fire.oiled(F, body)
//   Fire.itemLit(F, item) → whether a thing burns (a lit torch or arrow);
//     Fire.itemHot(F, item) → its heat (0 cold)
//   Fire.points(F, b, t, extra, out) → { flames, smoke }: the points to
//     draw (Render's frame.fire), each 6 floats: x, y, z, size (m), kind
//     (0 flame, 1 glow, 2 smoke), shade (0..1, its own flicker or
//     thickness; fix 7: a flame is a voxel, size its edge, shade its heat;
//     no glows are made now); `extra` the page's own flames ([{ p, size }]: lit things
//     in hands and on the floor, bodies aflame); `out` reused buffers
//   Fire.tint(F, b, eye) → [r, g, b, a] for the screen in smoke, or null
window.Fire = (() => {
  const GONE = 4; // a block's level when it is no longer there (place.js)
  const MOST_FLAMES = 6; // flames a block, at most
  const FLAME_M2 = 0.15; // a flame a this much of a top (m²)
  const SMOKE_POINTS = 14; // drifting puffs a smoky room
  const THICK = 0.4; // the smoke (share) a head chokes in (fire.thick_pm's start)

  function make() {
    return { blocks: new Map(), smoke: new Map(), items: new Map(), bodies: new Map() };
  }
  function set(F, msg) {
    if (!F || !msg) return F;
    F.blocks = msg.blocks || new Map();
    F.smoke = msg.smoke || new Map();
    F.items = msg.items || new Map();
    F.bodies = msg.bodies || new Map();
    return F;
  }

  function boxOf(b, id) {
    if (!b || !b.blocks || id < 0 || id >= b.count) return null;
    if (b.level && b.level[id] >= GONE) return null;
    const o = 7 * id;
    return [b.blocks[o] / 1000, b.blocks[o + 1] / 1000, b.blocks[o + 2] / 1000, b.blocks[o + 3] / 1000, b.blocks[o + 4] / 1000, b.blocks[o + 5] / 1000];
  }
  function burning(F, b) {
    const out = [];
    if (!F) return out;
    for (const [id, f] of F.blocks) {
      if (!f.lit) continue;
      const box = boxOf(b, id);
      if (box) out.push({ id, box, heat: f.heat, oil: f.oil });
    }
    return out;
  }
  function near(F, b, p, reach) {
    let best = null;
    for (const { box } of burning(F, b)) {
      const dx = Math.max(box[0] - p[0], 0, p[0] - box[3]);
      const dy = Math.max(box[1] - p[1], 0, p[1] - box[4]);
      const dz = Math.max(box[2] - p[2], 0, p[2] - box[5]);
      const d = Math.hypot(dx, dy, dz);
      if (d <= reach && (best === null || d < best)) best = d;
    }
    return best;
  }
  function room(b, p) {
    const rooms = (b && b.plan && b.plan.rooms) || [];
    const q = [p[0] * 1000, p[1] * 1000, p[2] * 1000];
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i].box;
      if (q[0] >= r[0] && q[0] < r[3] && q[1] >= r[1] && q[1] < r[4] && q[2] >= r[2] && q[2] < r[5]) return i;
    }
    return -1;
  }
  function smokeAt(F, b, p) {
    const i = room(b, p);
    return i < 0 || !F ? 0 : Math.min(1, (F.smoke.get(i) || 0) / 1000);
  }
  const aflame = (F, body) => (F && F.bodies.get(body) ? F.bodies.get(body).aflame : 0);
  const oiled = (F, body) => !!(F && F.bodies.get(body) && F.bodies.get(body).oiled);
  const itemLit = (F, item) => !!(F && F.items.get(item) && F.items.get(item).lit);
  const itemHot = (F, item) => (F && F.items.get(item) ? F.items.get(item).heat : 0);

  // a small hash of (a, b) to 0..1, the same each frame
  function rnd(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function grow(buf, need) {
    if (buf && buf.length >= need) return buf;
    return new Float32Array(Math.max(need, buf ? buf.length * 2 : 256));
  }
  // (fix 7, 2026-12-09) A flame as voxels: `count` small cubes rising from
  // (x, y, z) through `tall` (m), each born in the flame's heart (white-
  // yellow), drifting, shrinking and reddening as it rises, then born again
  // elsewhere in the heart; their places on a VOXEL grid, their size by
  // the flame's width `s` (m). Pushed as Fire.points' points: kind 0, the
  // shade its heat (1 the heart .. 0 a tip).
  const VOXEL = 0.02; // m: the grid the flames' voxels stand on
  const TORCH_VOXELS = 36, BLOCK_VOXELS = 24, HEART_VOXELS = 4; // rising voxels a torch's flame, a burning block's each flame; and each one's heart
  const snap = (v) => Math.round(v / VOXEL) * VOXEL;
  function tongue(push, x, y, z, s, tall, lean, t, seed, count) {
    const edge = Math.max(VOXEL, Math.min(0.05, s * 0.13));
    const [lx, lz] = lean;
    // the heart: a few voxels at the base, flickering in size, white-hot
    for (let i = 0; i < HEART_VOXELS; i++) {
      const a = (i / HEART_VOXELS) * 6.2832 + seed, f = 0.5 + 0.5 * Math.sin(t * (11 + 3 * i) + seed * 1.3 + i);
      push(snap(x + Math.cos(a) * s * 0.1), snap(y + edge * (0.5 + 0.4 * i / HEART_VOXELS)), snap(z + Math.sin(a) * s * 0.1), edge * (0.85 + 0.3 * f), 0, 0.9 + 0.1 * f);
    }
    for (let i = 0; i < count; i++) {
      const rate = 1.5 + 0.9 * rnd(seed, i + 101);
      const age = t * rate + rnd(i + 57, seed);
      const life = age - Math.floor(age), gen = Math.floor(age) & 1023;
      // where in the heart this one was born, and how it wanders
      const a = rnd(seed + gen * 7, i) * 6.2832, r0 = Math.sqrt(rnd(i * 3 + gen, seed + 5)) * s * 0.3;
      const off = r0 * (1 - 0.7 * life);
      const sway = Math.sin(t * 9 + i * 1.7 + seed) * s * 0.06 * life;
      const lift = life * tall * (0.7 + 0.5 * rnd(seed + gen, i + 13));
      const px = x + Math.cos(a) * off + sway + lx * lift, pz = z + Math.sin(a) * off + lz * lift;
      const py = y + edge + lift * (1 - 0.3 * Math.min(1, Math.hypot(lx, lz)));
      const heat = Math.min(1, (1 - life) * (1.1 - 0.5 * r0 / (s * 0.3 + 1e-6)));
      const size = edge * (1 - 0.55 * life) * (0.8 + 0.4 * rnd(gen, i + seed));
      push(snap(px), snap(py), snap(pz), size, 0, Math.max(0, heat));
    }
  }
  // (weather, slice 4) `lean` (optional, [x, z] m a metre up: Gale.flameLean,
  // or a function of the flame's place giving it): the flames bent
  // downwind, more the higher they rise
  function points(F, b, t, extra, out, lean) {
    const leanAt = (p) => (!lean ? NO_LEAN : typeof lean === "function" ? lean(p) || NO_LEAN : lean);
    const o = out || { flames: { data: null, count: 0 }, smoke: { data: null, count: 0 } };
    const fl = [];
    const push = (x, y, z, size, kind, shade) => fl.push(x, y, z, size, kind, shade);
    let glows = 0;
    for (const { id, box, oil } of burning(F, b)) {
      const w = box[3] - box[0], d = box[5] - box[2];
      const n = Math.max(1, Math.min(MOST_FLAMES, Math.round((w * d) / FLAME_M2)));
      const tall = oil > 0 ? 0.7 : 0.45;
      const lean = leanAt([(box[0] + box[3]) / 2, box[4], (box[2] + box[5]) / 2]);
      for (let i = 0; i < n; i++) {
        const u = rnd(id, i), v = rnd(i, id);
        const x = box[0] + w * (0.15 + 0.7 * u), z = box[2] + d * (0.15 + 0.7 * v);
        tongue(push, x, box[4] + 0.01, z, 0.28 + 0.1 * u, tall, lean, t, id * 13 + i, BLOCK_VOXELS);
      }
    }
    for (let j = 0; extra && j < extra.length; j++) {
      const e = extra[j], s = e.size || 0.25;
      if (e.noFlame) continue; // (modern guns: a plasma bolt's light, no flame)
      if (e.firefly) { push(e.p[0], e.p[1], e.p[2], s, 3, e.shade ?? 1); glows++; continue; } // (the wheel at night: a firefly's glow, kind 3)
      tongue(push, e.p[0], e.p[1], e.p[2], s, s * 1.6, leanAt(e.p), t, 7919 + j * 31, Math.max(6, Math.round(TORCH_VOXELS * Math.min(1.5, s / 0.22))));
    }
    o.flames.data = grow(o.flames.data, fl.length);
    o.flames.data.set(fl);
    o.flames.count = fl.length / 6;
    o.glows = glows; // (the wheel at night: fireflies among them)
    const sm = [];
    const rooms = (b && b.plan && b.plan.rooms) || [];
    if (F) for (const [i, pm] of F.smoke) {
      const r = rooms[i];
      if (!r || pm <= 0) continue;
      const bx = r.box.map((v) => v / 1000), thick = Math.min(1, pm / 1000);
      const n = Math.max(2, Math.round(SMOKE_POINTS * Math.min(1, thick * 3)));
      for (let k = 0; k < n; k++) {
        const u = rnd(i + 11, k), v = rnd(k, i + 11), drift = (t * 0.05 * (0.5 + u) + v) % 1;
        const x = bx[0] + (bx[3] - bx[0]) * ((u + drift * 0.3) % 1), z = bx[2] + (bx[5] - bx[2]) * ((v + drift * 0.2) % 1);
        const y = bx[4] - (bx[4] - bx[1]) * (0.15 + 0.5 * (1 - thick) * u);
        sm.push(x, y, z, 2.5 + 2 * u, 2, thick);
      }
    }
    o.smoke.data = grow(o.smoke.data, sm.length);
    o.smoke.data.set(sm);
    o.smoke.count = sm.length / 6;
    return o;
  }
  const NO_LEAN = [0, 0];
  function tint(F, b, eye) {
    const s = smokeAt(F, b, eye);
    if (s <= 0.02) return null;
    return [0.22, 0.2, 0.18, Math.min(0.85, s * (s >= THICK ? 1.1 : 0.7))];
  }

  let current = make();
  return {
    make, set, burning, near, room, smokeAt, aflame, oiled, itemLit, itemHot, points, tint, THICK,
    use: (F) => { current = F; }, current: () => current,
  };
})();
