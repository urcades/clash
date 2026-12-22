// node game/client/tools/arena-culling.mjs [hall|yard|crypt]
// Static geometry submissions, never frame times. Count a cold refresh of
// both sun cascades per spawn, and one cubemap refresh per brazier across
// the whole map (only a subset of slots may be active in a real frame).
import { readFileSync } from "node:fs";
import { load } from "../test/load.mjs";
import { shadowScene } from "../test/shadow-scene.mjs";

const { Place, Mat, Render, FireLight } = load(["mat.js", "sight.js", "noise.js", "firelight.js", "render.js"]);
// Complete plans in server order (game/src/place.rs).
const maps = { hall: ["hall", "hall-floor"], yard: ["yard-wheel", "yard-floor", "yard-carvings"], crypt: ["crypt"] };
const triangles = list => list.reduce((sum, c) => sum + c.count / 3, 0);
const sun = { key: [0.36, 0.8, 0.48], color: [1, 1, 1] };

function report(name) {
  const plan = maps[name].map(part => readFileSync(new URL(`../../models/${part}.txt`, import.meta.url), "utf8")).join("");
  const b = Place.build(Place.parse(plan));
  const chunks = Place.mesh(b).filter(m => m.index.length).map(m => {
    const { lo, hi } = Place.pack(m);
    return { lo, hi, count: m.index.length };
  });
  const prefix = name === "yard" ? "gun-spawn-" : "spawn-";
  const anchors = [...b.anchors.keys()].filter(n => n.startsWith(prefix)).map(n => Place.anchor(b, n));
  const total = triangles(chunks), visible = [];
  console.log({ name, total, chunks: chunks.length, spawns: anchors.length });
  const scene = shadowScene(chunks);
  for (const degrees of [90, 45]) for (const headings of [1, 16]) {
    const proj = Mat.perspective(degrees * Math.PI / 180, 16 / 9, 0.05, 400);
    let tris = 0, draws = 0;
    for (const spawn of anchors) {
      const [x, y, z] = spawn.pos;
      for (let i = 0; i < headings; i++) {
        const a = headings === 1 ? spawn.yaw : i * 2 * Math.PI / headings;
        const eye = [x, y + 1.65, z], fwd = [-Math.sin(a), 0, -Math.cos(a)];
        const view = Mat.lookAt(eye, [x + fwd[0], y + 1.65, z + fwd[2]], [0, 1, 0]);
        Render.visibleChunks(chunks, Render.viewPlanes(Mat.multiply(proj, view)), visible);
        tris += triangles(visible);
        draws += visible.length;
        if (degrees === 90 && headings === 1) {
          scene.r.arena.version++; // force both static cascades to refresh
          Render.shadowPass(scene.r, { bodies: [] }, sun, eye, fwd);
        }
      }
    }
    const views = headings * anchors.length;
    console.log({ degrees, headings, views, avgChunks: draws / views, avgTriangles: tris / views, savedPct: 100 * (1 - tris / views / total) });
  }
  const submitted = () => scene.draws.reduce((sum, d) => sum + d.triangles, 0);
  console.log("sun per spawn", {
    beforeTris: total * Render.CASCADES.length, afterTris: submitted() / anchors.length,
    beforeDraws: chunks.length * Render.CASCADES.length, afterDraws: scene.draws.length / anchors.length,
  });

  scene.draws.length = 0;
  const braziers = FireLight.lamps(b).filter(l => l.kind === "brazier");
  const reach = FireLight.BRAZIER.reach;
  let beforeTris = 0, beforeDraws = 0;
  for (const { p } of braziers) {
    // Previously every chunk intersecting this sphere went to all six faces.
    const near = chunks.filter(({ lo, hi }) => lo.reduce((d, x, i) =>
      d + Math.max(x - p[i], 0, p[i] - hi[i]) ** 2, 0) <= reach * reach);
    beforeTris += 6 * triangles(near);
    beforeDraws += 6 * near.length;
    scene.r.flames.cast = [{ light: { p, reach }, slot: 0, redo: true }];
    Render.flameShadowPass(scene.r, { bodies: [] });
  }
  console.log("all brazier refreshes", {
    lights: braziers.length, reach, beforeTris, afterTris: submitted(), beforeDraws, afterDraws: scene.draws.length,
  });
}

for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(maps)) report(name);
