// Run with Node 24. Count static geometry submitted per camera pass on
// the multiplayer hall. This measures neither frame times nor shadow draws.
import { readFileSync } from "node:fs";
import { load } from "../test/load.mjs";

const { Place, Mat, Render } = load(["place.js", "mat.js", "sight.js", "noise.js", "render.js"]);
const plan = readFileSync(new URL("../../models/hall.txt", import.meta.url), "utf8");
const hall = Place.build(Place.parse(plan));
// Same world-space vertex bounds as uploadChunk, without a WebGL context.
const chunks = Place.mesh(hall).filter(m => m.index.length).map(m => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i++) {
    const k = i % 3;
    lo[k] = Math.min(lo[k], m.pos[i]);
    hi[k] = Math.max(hi[k], m.pos[i]);
  }
  return { lo, hi, count: m.index.length };
});
const anchors = [...hall.anchors.keys()].filter(n => n.startsWith("spawn-")).map(n => Place.anchor(hall, n));
const triangles = list => list.reduce((sum, c) => sum + c.count / 3, 0);
const total = triangles(chunks), visible = [];
console.log({ total, chunks: chunks.length, spawns: anchors.length });
for (const degrees of [90, 45]) for (const headings of [1, 16]) {
  const proj = Mat.perspective(degrees * Math.PI / 180, 16 / 9, 0.05, 100);
  let tris = 0, draws = 0;
  for (const spawn of anchors) {
    const [x, y, z] = spawn.pos;
    for (let i = 0; i < headings; i++) {
      const a = headings === 1 ? spawn.yaw : i * 2 * Math.PI / headings;
      const view = Mat.lookAt([x, y + 1.65, z], [x - Math.sin(a), y + 1.65, z - Math.cos(a)], [0, 1, 0]);
      Render.visibleChunks(chunks, Render.viewPlanes(Mat.multiply(proj, view)), visible);
      tris += triangles(visible);
      draws += visible.length;
    }
  }
  const views = headings * anchors.length;
  console.log({ degrees, headings, views, avgChunks: draws / views, avgTriangles: tris / views, savedPct: 100 * (1 - tris / views / total) });
}
