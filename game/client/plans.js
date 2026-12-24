// Creatures made from a file as bodies of the game (game/src/plan.rs; the
// file: docs/creature-format.md): as many parts as the file gives them.
//
// On the wire their parts are numbered from a place of their own, past a
// man's sixteen; on the page each body's parts count from 0, so a part is
// its own bone here as a man's is. `Plans.near` and `Plans.far` turn the one
// into the other. What a creature looks like and how it walks comes from
// its file (`/creatures/body`), asked for when the first body of it comes.
//
//   Plans.of(part)      → the plan a wire part is of, or null (a man's)
//   Plans.near(part)    → the part as the page counts it
//   Plans.far(body, part) → the part as the wire counts it
//   Plans.note(body, plan) / Plans.on(body) → the plan body `body` has
//   Plans.fetch(plan, voxelMm, done)  → its file, then `done(plan)` once
//   plan: { kind, first, count, name, ready, rig, skin, rest, origins,
//     motion (CreatureMotion), body (the file, unpacked), feet, floor }
//   Plans.blow(plan, name, t, at, yaw, sink) → { base, tip }: where what strikes
//     in attack `name` is `t` seconds into it (world metres), or null
//   Plans.colour(plan, voxel) → its rgb in the file, or null
//   Plans.angles(plan, move, t, o) → fills o = { angles, off } with the
//     pose CreatureMotion gives: each part's turn, and how far its trunk is
//     moved (metres, in the body's frame)
window.Plans = (() => {
  // (kind, first part, parts and file: `PLANS` in game/src/plan.rs)
  const LIST = [{ kind: 7, first: 64, count: 37, name: "giant-crab" }];
  const LOOSE = 40; // degrees a limp body's joint gives each way
  const DEG = 180 / Math.PI;
  const bodies = new Map();
  const of = (part) => (part < 64 ? null : LIST.find((p) => part >= p.first && part < p.first + p.count) || null);
  const near = (part) => { const p = of(part); return p ? part - p.first : part; };
  const far = (body, part) => { const p = bodies.get(body); return p ? part + p.first : part; };
  const note = (body, plan) => { if (plan) bodies.set(body, plan); else bodies.delete(body); };
  const on = (body) => bodies.get(body) || null;
  const byKind = (kind) => LIST.find((p) => p.kind === kind) || null;

  // the file as CreatureMotion reads it: voxels' cells (`at`), and seven
  // bytes each (`rest`: part, material, organ, r, g, b, depth)
  function unpack(d) {
    const raw = atob(d.voxels), n = d.count, v = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
    const at = new Int16Array(n * 3), rest = new Uint8Array(n * 7), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) {
        const c = v.getInt16(i * 13 + a * 2, true);
        at[i * 3 + a] = c; if (c < lo[a]) lo[a] = c; if (c > hi[a]) hi[a] = c;
      }
      for (let k = 0; k < 7; k++) rest[i * 7 + k] = v.getUint8(i * 13 + 6 + k);
    }
    return { ...d, voxels: null, n, at, rest, lo, hi };
  }

  // The rig its parts make (Rig.build's shape): every part a bone, every
  // joint free to turn about x, then y, then z (game/src/plan.rs `bones`).
  function build(plan, body, voxelMm) {
    const mm = body.parts.map((p) => p.at), half = voxelMm / 2;
    // (a joint lies on the grid: `creature_lab::cell_at`)
    const round = (x) => Math.sign(x) * Math.round(Math.abs(x));
    const cell = mm.map((p) => [round(p[0] / voxelMm), round((p[1] - half) / voxelMm), round(p[2] / voxelMm)]);
    const parts = body.parts.map((p, i) => {
      const up = p.parent < 0 ? null : cell[p.parent];
      return { id: p.name, parent: p.parent < 0 ? null : p.parent, pivot: cell[i].map((c, k) => (up ? (c - up[k]) * voxelMm : c * voxelMm + (k === 1 ? half : 0)) / 1000) };
    });
    const joints = {}, dof = (axis) => ({ name: axis, axis, sign: 1, lo: -180, hi: 180, give: LOOSE });
    for (const p of parts) joints[p.id] = { type: "free", blend: 0, dofs: [dof("x"), dof("y"), dof("z")] };
    const bones = parts.map((p, i) => ({ id: p.id, part: i, parent: p.parent, joint: p.id }));
    plan.rig = { parts, bones, joints, order: parts.map((_, i) => i), scratch: null, plan };
    plan.skin = window.Rig.skin(plan.rig, voxelMm);
    plan.rest = window.Rig.rest(plan.rig);
    plan.origins = cell;
    // its colours, by voxel
    const { key } = window.Voxels, rgb = (plan.rgb = new Map());
    let floor = Infinity;
    for (let i = 0; i < body.n; i++) {
      const part = body.rest[7 * i], o = cell[part];
      rgb.set(key(part, body.at[3 * i] - o[0], body.at[3 * i + 1] - o[1], body.at[3 * i + 2] - o[2]), (body.rest[7 * i + 3] << 16) | (body.rest[7 * i + 4] << 8) | body.rest[7 * i + 5]);
      if (part === 0) floor = Math.min(floor, body.at[3 * i + 1] * voxelMm / 1000);
    }
    plan.floor = floor; // m: how far its trunk clears the ground
    plan.motion = new window.CreatureMotion(body);
    plan.feet = plan.motion.feet.map((f) => f.part);
    plan.body = body;
    plan.ready = true;
  }
  function colour(plan, v) {
    const c = plan.rgb ? plan.rgb.get(window.Voxels.key(v.part, v.x, v.y, v.z)) : undefined;
    return c === undefined ? null : [c >> 16, (c >> 8) & 255, c & 255];
  }

  function fetchPlan(plan, voxelMm, done) {
    if (plan.ready || plan.asked) return;
    plan.asked = true;
    fetch(`/creatures/body?name=${plan.name}`).then((r) => r.json()).then((d) => {
      if (d.error) throw new Error(d.error);
      if (d.parts.length !== plan.count) throw new Error(`${plan.name} has ${d.parts.length} parts, not ${plan.count}`);
      build(plan, unpack(d), voxelMm);
      done(plan);
    }).catch((e) => { plan.asked = false; plan.failed = (plan.failed || 0) + 1; console.error("creature:", e.message); });
  }

  // A turn (nine numbers, by rows) as degrees about x, then y, then z.
  function turns(m, out) {
    const s = Math.max(-1, Math.min(1, m[2]));
    out[1] = Math.asin(s) * DEG;
    if (Math.abs(s) > 0.99999) { out[0] = Math.atan2(m[7], m[4]) * DEG; out[2] = 0; } else { out[0] = Math.atan2(-m[5], m[8]) * DEG; out[2] = Math.atan2(-m[1], m[0]) * DEG; }
    return out;
  }
  const rel = new Float64Array(9);
  function angles(plan, move, t, o, how = {}) {
    const M = plan.motion.pose(move, t, how.far || 0, how.sink || 0, how.way), P = plan.rig.parts, J0 = plan.motion.joints[0];
    const at = plan.motion.at(M[0], J0);
    for (let k = 0; k < 3; k++) o.off[k] = at[k] - J0[k];
    P.forEach((p, i) => {
      const m = M[i], u = p.parent === null ? null : M[p.parent];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) rel[3 * r + c] = u ? u[r] * m[c] + u[4 + r] * m[4 + c] + u[8 + r] * m[8 + c] : m[4 * r + c];
      turns(rel, o.angles[p.id]);
    });
    return o;
  }
  function blow(plan, name, t, pos, yaw, sink = 0) {
    const act = plan.motion.moves[name], b = act && act.blow;
    if (!b) return null;
    const m = plan.motion.pose(name, t, 0, sink)[b.part], c = Math.cos(yaw + Math.PI), s = Math.sin(yaw + Math.PI);
    const [base, tip] = b.ends.map((e) => {
      const p = plan.motion.at(m, e.map((x) => x / 1000));
      return [pos[0] + c * p[0] + s * p[2], pos[1] + p[1], pos[2] - s * p[0] + c * p[2]];
    });
    return { base, tip };
  }
  return { LIST, blow, of, near, far, note, on, byKind, unpack, build, fetch: fetchPlan, colour, turns, angles };
})();
