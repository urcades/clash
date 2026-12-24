// Every clip of the movement bench, measured: how many of the body's own
// voxels stand inside another part at the worst frame, how deep, which
// parts, and how much of the weapon runs through the body.
//
//   node game/bench/measure.mjs /tmp/bodies.json [only (a regular expression)] [--all] [--part=1/4]
//
// `jolt`: the hardest jerk of an elbow, a hand or the weapon's tip, how far
// (mm) it leaves in one frame the way it was going: a pose that snaps.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { load } from "../client/test/load.mjs";

export const FILES = ["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "overhead.js", "voxels.js", "net.js", "cut.js", "weapons.js", "pieces.js", "clone.js", "hands.js", "guard.js", "crouch.js", "ragdoll.js", "bow.js", "camera.js", "grips.js", "gun.js", "handling.js"];
export function bench(file) {
  load(FILES);
  vm.runInThisContext(fs.readFileSync(new URL("clips.js", import.meta.url), "utf8"), { filename: "clips.js" });
  return globalThis.Bench.make(JSON.parse(fs.readFileSync(file, "utf8")));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , file, only] = process.argv, part = (process.argv.find((a) => a.startsWith("--part=")) || "--part=1/1").slice(7).split("/").map(Number), B = bench(file), inside = Bench.insides(B), through = Bench.pierced(B);
  const rows = [];
  const arm = B.rig.bones.map((b, i) => (/lower-.*-arm|hand/.test(b.id) ? i : -1)).filter((i) => i >= 0);
  for (const [k, c] of B.clips.entries()) {
    if (k % part[1] !== part[0] - 1) continue;
    const name = `${c.group}: ${c.name}${c.variant ? ` [${c.variant}]` : ""}`;
    if (only && !only.startsWith("--") && !new RegExp(only).test(name)) continue;
    let worst = { count: 0, deep: 0, pairs: {} }, blade = { count: 0, parts: {} }, sum = 0, n = 0, at = 0, jolt = 0;
    const frames = Bench.record(c);
    const spots = frames.map((f) => { const p = arm.map((i) => [...f.bones.subarray(16 * i + 12, 16 * i + 15)]); if (f.held && f.held.row && f.held.row.length_mm) p.push(window.Attack.blade(B.rig, f.bones, f.held.row, f.held.hand).tip); return p; });
    for (let i = 2; i < spots.length; i++) spots[i].forEach((p, k) => { const a = spots[i - 1][k], b = spots[i - 2][k]; if (a && b) jolt = Math.max(jolt, 1000 * Math.hypot(...p.map((v, d) => v - 2 * a[d] + b[d]))); });
    frames.forEach((f, i) => {
      if (i % 2) return;
      const m = inside(f.bones), w = through(f.bones, f.held);
      sum += m.count; n++;
      if (m.count > worst.count) { worst = m; at = i; }
      if (w.count > blade.count) blade = w;
    });
    rows.push({ name, mean: sum / n, worst, at: at / 60, blade, jolt });
  }
  rows.sort((a, b) => b.worst.count - a.worst.count);
  const top = (p) => Object.entries(p).sort((a, b) => (b[1][0] || b[1]) - (a[1][0] || a[1])).slice(0, 4).map(([k, v]) => `${k} ${Array.isArray(v) ? `${v[0]}/${v[1]}mm` : `${v}cm`}`).join(", ");
  for (const r of rows) if (r.worst.count > 8 || r.blade.count > 2 || process.argv.includes("--all")) console.log(`${String(r.worst.count).padStart(4)} ${String(r.worst.deep).padStart(3)}mm mean ${r.mean.toFixed(0).padStart(3)} @${r.at.toFixed(2)} blade ${String(r.blade.count).padStart(2)} jolt ${r.jolt.toFixed(0).padStart(3)}  ${r.name} | ${top(r.worst.pairs)}${r.blade.count ? ` | through ${top(r.blade.parts)}` : ""}`);
  console.log(`${rows.length} clips; worst frames total ${rows.reduce((s, r) => s + r.worst.count, 0)}, mean ${(rows.reduce((s, r) => s + r.mean, 0) / rows.length).toFixed(1)}, blade ${rows.reduce((s, r) => s + r.blade.count, 0)} cm`);
}
