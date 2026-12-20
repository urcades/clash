// Run with Node 24 and a saved copy of the reference client's voxels.js.
// The same VM realm and fixture serve both builds. Check every output,
// including joint caps, instance mapping, normal and occlusion bytes.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { load } from "../../game/client/test/load.mjs";

const [reference, repeats = "15"] = process.argv.slice(2);
assert.ok(reference && Number.isSafeInteger(+repeats) && +repeats > 0,
  "usage: node tools/perf/voxel-surface.mjs OLD_VOXELS_JS [pairs]");
load(["mat.js", "rig.js", "voxels.js", "net.js"]);
const { Rig, Net, Voxels } = window;
vm.runInThisContext(fs.readFileSync(reference, "utf8"), { filename: reference });
const old = window.Voxels;
window.Voxels = Voxels;
const read = path => fs.readFileSync(new URL("../../game/" + path, import.meta.url));
const fixture = JSON.parse(read("tests/fixtures/poses.json"));
const { anatomy, voxel_mm: mm } = fixture;
const skin = Rig.skin(Rig.build(anatomy, mm), mm);
const origins = Voxels.origins(anatomy, mm);
const bytes = read("client/test/fixtures/clone.bin");
const rows = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
const look = { define: 0.6, gaunt: 0.15 };
const variants = [old, Voxels].map(api => {
  // A fresh memo overwrites the memo pointer on each voxel. Give
  // the edit case a private body so its previous memo stays valid.
  const sets = { whole: api.create(), fresh: api.create(), edit: api.create() };
  const cache = api.cache();
  for (const set of Object.values(sets)) {
    for (const v of rows) api.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  }
  const chest = anatomy.findIndex(p => p.id === "torso");
  const patch = rows.filter(v => v.part === chest && v.tissue === 0).slice(0, 8);
  assert.equal(patch.length, 8);
  return (mode, pair) => {
    const set = sets[mode];
    if (mode === "edit") {
      for (const v of patch) api.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, 1 + pair % 2);
    }
    const memo = mode === "edit" ? cache : mode === "fresh" ? api.cache() : null;
    const start = performance.now();
    const output = api.exposed(set, origins, skin, null, look, memo);
    const ms = performance.now() - start;
    if (mode === "edit") {
      assert.equal(cache.stats.full, 1);
      assert.equal(cache.stats.builds, pair + 1);
      assert.equal(cache.stats.changed, 16 * pair);
    }
    return { ms, output };
  };
});

console.log("pair,mode,before_ms,after_ms");
for (let i = 0; i < +repeats + 5; i++) {
  for (const mode of ["whole", "fresh", "edit"]) {
    const samples = [];
    for (const j of (i % 2 ? [0, 1] : [1, 0])) samples[j] = variants[j](mode, i);
    const [a, b] = samples;
    assert.deepStrictEqual(b.output, a.output);
    if (i >= 5) console.log([i - 4, mode, a.ms.toFixed(4), b.ms.toFixed(4)].join(","));
  }
}
