// A lying body for the duel simulator (duel-sim.mjs): the player's own body
// (fixtures/clone.bin, whole) settled CRUMPLED as Motion poses a fallen body
// (each way it can fall: forward, back, left, right), placed as main.js
// places it, read as main.js's mindView reads it: `centre` (the middle of
// its placed voxels), `head` (the head bone), `top`, `chest`
// (Bout.chestOf); and its voxels, each a point with its part, so a blade
// is judged against what actually lies on the floor (the server cuts
// voxels), not a standing body's capsules.
//
//   lying(fall) → { centre, head, top, chest, pts (Float32Array, x y z per
//     voxel, body frame: pos at the origin, yaw 0), part (Uint8Array: rig
//     part index), names (rig part ids), half (m: half a voxel) }  (cached)
//   place(body, pos, yaw) → { centre, head, top, chest, parts: { neck,
//     chest, hips } (each bone's voxels' middle: the lying aim) } in the world
//   bladeToLying(body, pos, yaw, p0, p1) → { d (m; <= 0 touches), part, y }
//     the blade p0-p1 (world) against those voxels
import fs from "node:fs";
import { rig, VOXEL_MM, PLAYER } from "./record-strike-lines.mjs";
import { load } from "../test/load.mjs";

load(["bout.js"]);
const { Rig, Motion, Voxels, Net, Cut, Clone, Bout } = globalThis;

const SKIN = Rig.skin(rig, VOXEL_MM);
export const FALLS = ["forward", "back", "left", "right"];
const cache = new Map();

export function lying(fall = "forward") {
  if (cache.has(fall)) return cache.get(fall);
  const bytes = fs.readFileSync(new URL("../test/fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  const rigid = Cut.rigid(set, SKIN, VOXEL_MM / 1000);
  const s = {
    pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1], lame: 1, hands: [true, true],
    hull: Motion.hull(rig, rigid, VOXEL_MM / 2000), down: true, downFor: 3, stand: [false, false],
  };
  Motion.settle(s, Clone.CRUMPLED, fall);
  const a = Motion.angles(rig, s, Rig.zero(rig));
  Motion.floor(rig, s, a);
  const root = Motion.root(s, a), bones = Rig.matrices(rig, root, a);
  const w = Cut.place(rigid, bones), half = VOXEL_MM / 2000, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  const bi = (id) => rig.parts.findIndex((p) => p.id === id);
  const at = (i) => [bones[16 * i + 12], bones[16 * i + 13], bones[16 * i + 14]];
  const part = new Uint8Array(rigid.count);
  for (let i = 0; i < rigid.count; i++) part[i] = rigid.bone[i];
  // (bodies, slice 1) where the neck, chest and hips lie: each bone's own
  // voxels' middle, as main.js's mindView reads them (the lying aim)
  const middle = (b) => {
    const m = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < rigid.count; i++) if (rigid.bone[i] === b) { for (let k = 0; k < 3; k++) m[k] += w[3 * i + k]; n++; }
    return n ? m.map((v) => v / n) : null;
  };
  const parts = { neck: middle(bi("neck")), chest: middle(bi("torso")), hips: middle(bi("hips")) };
  const body = {
    fall, centre: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), head: at(bi("head")), top: hi[1] + half,
    chest: Bout.chestOf(bones, bi("torso"), bi("neck")), pts: Float32Array.from(w.subarray(0, 3 * rigid.count)), part, names: rig.parts.map((p) => p.id), half, lo, hi, parts,
  };
  cache.set(fall, body);
  return body;
}

// body frame (pos at origin, yaw 0) to the world: a body at yaw y has its
// front at −(sin y, cos y) and its right at (cos y, −sin y), as Clone.step's
const toWorld = (q, pos, yaw) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [pos[0] + q[0] * c + q[2] * s, q[1] + (pos[1] || 0), pos[2] - q[0] * s + q[2] * c];
};
export function place(body, pos, yaw) {
  const parts = {};
  for (const [k, v] of Object.entries(body.parts || {})) if (v) parts[k] = toWorld(v, pos, yaw);
  return { centre: toWorld(body.centre, pos, yaw), head: toWorld(body.head, pos, yaw), top: body.top + (pos[1] || 0), chest: body.chest + (pos[1] || 0), parts };
}

export function bladeToLying(body, pos, yaw, p0, p1) {
  // the blade into the body frame (the inverse of toWorld)
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const back = (p) => { const x = p[0] - pos[0], z = p[2] - pos[2]; return [x * c - z * s, p[1] - (pos[1] || 0), x * s + z * c]; };
  const A = back(p0), B = back(p1), d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  // (far from the body's box: no voxel near)
  const lo = body.lo, hi = body.hi, pad = 0.3;
  if (Math.max(A[0], B[0]) < lo[0] - pad || Math.min(A[0], B[0]) > hi[0] + pad || Math.max(A[1], B[1]) < lo[1] - pad || Math.min(A[1], B[1]) > hi[1] + pad || Math.max(A[2], B[2]) < lo[2] - pad || Math.min(A[2], B[2]) > hi[2] + pad) {
    return { d: Infinity, part: null, y: (A[1] + B[1]) / 2 };
  }
  let best = Infinity, bi = -1, bt = 0;
  const P = body.pts, n = P.length / 3;
  for (let i = 0; i < n; i++) {
    const qx = P[3 * i] - A[0], qy = P[3 * i + 1] - A[1], qz = P[3 * i + 2] - A[2];
    const t = dd > 0 ? Math.max(0, Math.min(1, (qx * d[0] + qy * d[1] + qz * d[2]) / dd)) : 0;
    const h = (qx - t * d[0]) ** 2 + (qy - t * d[1]) ** 2 + (qz - t * d[2]) ** 2;
    if (h < best) { best = h; bi = i; bt = t; }
  }
  return { d: Math.sqrt(best) - body.half * Math.SQRT2, part: bi >= 0 ? body.names[body.part[bi]] : null, y: A[1] + bt * d[1] };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const f of FALLS) {
    const b = lying(f), r = (a) => a.map((x) => x.toFixed(2)).join(",");
    console.log(`${f.padEnd(8)} centre ${r(b.centre)} head ${r(b.head)} top ${b.top.toFixed(2)} chest ${b.chest.toFixed(2)} voxels ${b.pts.length / 3} box ${r(b.lo)} .. ${r(b.hi)}`);
  }
}
void PLAYER;
