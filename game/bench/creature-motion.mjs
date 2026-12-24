// Watches a creature of the lab move, and says what is wrong with how:
// feet that slip, limbs that cannot reach, voxels under the floor, limbs
// that go into the body.
//   cargo run --release -p duel --example creature -- <file.txt> out.json
//   node game/bench/creature-motion.mjs out.json [held.json]
import fs from "node:fs";
await import("../client/creature-motion.js");
const load = (f) => {
  const d = JSON.parse(fs.readFileSync(f)), raw = Buffer.from(d.voxels, "base64"), n = d.count;
  const at = new Int16Array(n * 3), rest = new Uint8Array(n * 7), lo = [1e9, 1e9, 1e9];
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) { at[i * 3 + a] = raw.readInt16LE(i * 13 + a * 2); lo[a] = Math.min(lo[a], at[i * 3 + a]); }
    for (let k = 0; k < 7; k++) rest[i * 7 + k] = raw[i * 13 + 6 + k];
  }
  return { ...d, n, at, rest, lo };
};
const b = load(process.argv[2]), item = process.argv[3] && b.holds ? load(process.argv[3]) : null;
const m = new CreatureMotion(b), v = b.voxel_mm / 1000, N = b.parts.length;
const key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512;
const cell = new Map();                                   // deep ones only: a graze is no fault
for (let i = 0; i < b.n; i++) if (b.rest[i * 7 + 6] >= 2) cell.set(key(b.at[i * 3], b.at[i * 3 + 1], b.at[i * 3 + 2]), b.rest[i * 7]);
const skin = []; for (let i = 0; i < b.n; i += 1) if (b.rest[i * 7 + 6] === 0 && i % 4 === 0) skin.push(i);
const point = (i) => [b.at[i * 3] * v, (b.at[i * 3 + 1] + 0.5) * v, b.at[i * 3 + 2] * v];
const kin = (p, q) => { for (let k = 0, a = p; k < 3 && a >= 0; k++, a = b.parts[a].parent) if (a === q) return true; for (let k = 0, a = q; k < 3 && a >= 0; k++, a = b.parts[a].parent) if (a === p) return true; return b.parts[p].parent === b.parts[q].parent; };
const boxes = b.parts.map(() => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
for (let i = 0; i < b.n; i++) { const p = point(i), o = boxes[b.rest[i * 7]]; for (let a = 0; a < 3; a++) { o[a] = Math.min(o[a], p[a]); o[a + 3] = Math.max(o[a + 3], p[a]); } }
const undo = (w, p) => { const x = p[0] - w[3], y = p[1] - w[7], z = p[2] - w[11]; return [w[0] * x + w[4] * y + w[8] * z, w[1] * x + w[5] * y + w[9] * z, w[2] * x + w[6] * y + w[10] * z]; };
const clip = (pose, pts) => {
  const by = {};
  for (const [p, own] of pts) for (let q = 0; q < N; q++) {
    if (own >= 0 && (q === own || kin(own, q))) continue;
    if (own < 0 && (q === b.holds.part || kin(b.holds.part, q))) continue;
    const r = undo(pose[q], p), o = boxes[q];
    if (r[0] < o[0] || r[1] < o[1] || r[2] < o[2] || r[0] > o[3] || r[1] > o[4] || r[2] > o[5]) continue;
    if (cell.get(key(Math.round(r[0] / v), Math.round(r[1] / v - 0.5), Math.round(r[2] / v))) === q) { const k = `${own < 0 ? item.name : b.parts[own].name} in ${b.parts[q].name}`; by[k] = (by[k] || 0) + 1; }
  }
  return by;
};
for (const move of ["stand", ...(m.walk ? ["walk"] : []), ...Object.keys(m.moves)]) {
  const long = move === "walk" ? m.walk.T * 2 : m.moves[move] ? m.moves[move].ms / 1000 : 4, step = 1 / 20, far = move === "walk" ? 3 : 0;
  let slip = 0, under = 0, who = "", short = {}, worst = {}, held = null, whole = 9, jump = 0, prev = null;
  for (let t = 0; t < long; t += step) {
    const pose = m.pose(move, t, far);
    for (const [e, d] of m.missed) short[b.parts[e].name] = Math.max(short[b.parts[e].name] || 0, d);
    const pts = skin.map((i) => [m.at(pose[b.rest[i * 7]], point(i)), b.rest[i * 7]]);
    for (const [p, q] of pts) if (p[1] < under) { under = p[1]; who = `${b.parts[q].name} at ${Math.round(t * 1000)}`; }
    if (item) { const g = m.held(pose, item); for (let i = 0; i < item.n; i += 7) { const p = m.at(g, [item.at[i * 3] * v, (item.at[i * 3 + 1] + 0.5) * v, item.at[i * 3 + 2] * v]); if (p[1] < whole) whole = p[1]; pts.push([p, -1]); } }
    if (move !== "walk" || Math.round(t / step) % 2 === 0) for (const [k, n] of Object.entries(clip(pose, pts))) if (n > (worst[k]?.[0] || 0)) worst[k] = [n, Math.round(t * 1000)];
    if (move === "walk") {
      const w = m.path(t, far), feet = m.feet.map((f) => { const p = m.at(pose[f.part], f.s); return { p: w.p(p), y: p[1] }; });
      if (held) feet.forEach((f, i) => { if (f.y < 0.004 && held[i].y < 0.004) slip = Math.max(slip, Math.hypot(f.p[0] - held[i].p[0], f.p[2] - held[i].p[2])); });
      held = feet;
    }
    if (prev) pose.forEach((q, i) => { const a = m.at(q, m.joints[i]), c = m.at(prev[i], m.joints[i]); jump = Math.max(jump, Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])); });
    prev = pose;
  }
  console.log(`${b.name} ${move}: ${move === "walk" ? `feet slip ${(slip * 1000).toFixed(1)} mm a frame, ` : ""}lowest ${(under * 1000).toFixed(0)} mm${who && under < -0.02 ? ` (${who})` : ""}${item ? `, blade ${(whole * 1000).toFixed(0)}` : ""}, fastest joint ${(jump / step).toFixed(1)} m/s`);
  const s = Object.entries(short).filter(([, d]) => d > 0.02); if (s.length) console.log("   cannot reach: " + s.map(([k, d]) => `${k} ${(d * 1000).toFixed(0)} mm`).join(", "));
  const c = Object.entries(worst).filter(([, [n]]) => n > 5).sort((x, y) => y[1][0] - x[1][0]).slice(0, 7); if (c.length) console.log("   goes in: " + c.map(([k, [n, t]]) => `${k} (${n} at ${t})`).join(", "));
}
