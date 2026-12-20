// Seeded page-side snow work for one spawn. Run from the root of either checkout.
// SAVE_SNOW=/tmp/yard.json node tools/perf/snow.mjs yard
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const { load } = await import(pathToFileURL(process.cwd() + "/game/client/test/load.mjs"));
const { Grid, Place, Sky, Gale, Debris } = load(["grid.js", "sky.js", "gale.js", "debris.js"]);
const plans = { hall: ["hall", "hall-floor"], yard: ["yard-wheel", "yard-floor"], crypt: ["crypt"] };
const map = process.argv[2] || "yard";
const b = Place.build(Place.parse(plans[map].map(f => fs.readFileSync("game/models/" + f + ".txt", "utf8")).join("")));
const sky = Sky.map(b), eye = (Place.anchor(b, "player")?.pos || [0, 0, 0]).slice();
eye[1] += 1.6;
// Exercise the same remote-grid path as the page, without the cost of a second thread.
globalThis.Worker = class { postMessage() {} };
for (const fallen of [0, 1000]) {
  let seed = 20;
  Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const g = Grid.remote(b, "local");
  Grid.load(g, { epoch: 1, step: 100, cells: [], changes: [], wind: 100, snow: fallen ? 750 : 0, fallen });
  const wind = Gale.make(), debris = Debris.make(1400);
  const samples = [];
  let now = 0;
  const ways = {
    ground: (x, z, y) => Place.groundAt(b, x, z, y),
    pattern: (x, y, z) => {
      const name = Place.footing(b, [x, y, z], .01);
      return b.plan.materials.find(m => m.name === name)?.pattern || "";
    },
    snow: (x, y, z) => {
      if (!(Grid.fallenOf(g) > 0 || g.snowRead.size > 0)) return 0;
      const value = Grid.snowAt(g, x, y + .05, z);
      samples.push(value);
      return value?.depth || 0;
    },
  };
  function run(frames) {
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      now += 1000 / 60;
      Gale.frame(wind, Grid.windOf(g), now / 1000, 1 / 60);
      Debris.frame(debris, wind, sky, eye, 1 / 60, now, ways);
    }
    return +(performance.now() - start).toFixed(2);
  }
  const firstMs = run(1), warm60Ms = run(60);
  const changes = Place.apply(b, [[b.groundCount + 3, fallen ? 2 : 1, 0]], true);
  Grid.placeChanged(g, changes);
  const afterChip10Ms = run(10);
  if (fallen && process.env.SAVE_SNOW) fs.writeFileSync(process.env.SAVE_SNOW, JSON.stringify(samples));
  console.log(JSON.stringify({ map, fallen, firstMs, warm60Ms, afterChip10Ms, samples: samples.length }));
}
