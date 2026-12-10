// Bruises, crushed flesh and dents as the browser draws them (Voxels.exposed
// colours and pushes, the instance layout in render.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "net.js", "paint.js", "sight.js", "noise.js", "render.js"]);
const { Rig, Voxels, Net, Paint, Render } = window;

const SKIN = 0, FAT = 1, MUSCLE = 2, BONE = 3;
const INTACT = 0, CRUSHED = 1;

// The colour and push of the drawn instance at cell (x, y, z) of part 0.
function instanceAt(r, x, y, z, part = 0) {
  for (let i = 0; i < r.count; i++) {
    const p = r.positions;
    if (r.parts[i] === part && p[3 * i] === x && p[3 * i + 1] === y && p[3 * i + 2] === z) {
      return { rgb: Array.from(r.colors.subarray(3 * i, 3 * i + 3)), push: Array.from(r.pushes.subarray(3 * i, 3 * i + 3)) };
    }
  }
  return null;
}
const mix = (a, b, f) => [0, 1, 2].map((c) => Math.round(a[c] + (b[c] - a[c]) * f));

test("bruise_levels_have_their_colours_and_are_not_red", () => {
  for (const tissue of [SKIN, FAT]) {
    const set = Voxels.create();
    for (let level = 0; level <= 3; level++) Voxels.put(set, 0, 3 * level, 0, 0, tissue, INTACT, null, level);
    const r = Voxels.exposed(set);
    const base = Voxels.COLORS[tissue];
    assert.deepEqual(instanceAt(r, 0, 0, 0).rgb, base, "level 0 is the tissue's own colour");
    for (let level = 1; level <= 3; level++) {
      const rgb = instanceAt(r, 3 * level, 0, 0).rgb;
      assert.deepEqual(rgb, mix(base, Voxels.BRUISE[level - 1], Voxels.BRUISE_MIX[level - 1]), `tissue ${tissue} level ${level}`);
      if (level >= 2) assert.ok(rgb[2] >= rgb[0] * 0.55, `level ${level} ${rgb} is blue-purple, not red`);
    }
  }
  // only intact skin and fat bruise: the same mark on muscle, bone or a
  // crushed voxel (where it is a dent) changes nothing
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, MUSCLE, INTACT, null, 3);
  Voxels.put(set, 0, 3, 0, 0, BONE, INTACT, null, 2);
  Voxels.put(set, 0, 6, 0, 0, SKIN, CRUSHED, null, 3);
  const r = Voxels.exposed(set);
  assert.deepEqual(instanceAt(r, 0, 0, 0).rgb, Voxels.COLORS[MUSCLE]);
  assert.deepEqual(instanceAt(r, 3, 0, 0).rgb, Voxels.COLORS[BONE]);
  assert.deepEqual(instanceAt(r, 6, 0, 0).rgb, Voxels.COLORS[SKIN].map((k) => k >> 1));
});

test("paint_still_tints_over_a_bruise", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, SKIN, INTACT, null, 2);
  const bruised = instanceAt(Voxels.exposed(set), 0, 0, 0).rgb;
  // paint is a tint on top of whatever the base colour is (main.js tintBody)
  for (let level = 1; level <= 3; level++) {
    const painted = Paint.tint(bruised, level);
    assert.deepEqual(painted, mix(bruised, Paint.BLOOD, Paint.LEVELS[level]));
    assert.notDeepEqual(painted, bruised);
  }
  assert.deepEqual(Paint.tint(bruised, 0), bruised);
  assert.deepEqual(Paint.tint(bruised, 3), Paint.BLOOD);
});

test("the_dent_code_round_trips_all_26_directions", () => {
  const seen = new Set();
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!(dx || dy || dz)) continue;
    const code = Voxels.dentCode(dx, dy, dz);
    assert.ok(code >= 1 && code <= 26, `${dx},${dy},${dz} → ${code}`);
    assert.deepEqual(Voxels.dentStep(code), [dx, dy, dz]);
    seen.add(code);
  }
  assert.equal(seen.size, 26);
  // as game/src/strike.rs dent_step decodes them (the task 3 report's
  // table is one off above 13: its formula, and the server, give these)
  const table = { 1: [-1, -1, -1], 5: [0, 0, -1], 11: [0, -1, 0], 13: [-1, 0, 0], 14: [1, 0, 0], 16: [0, 1, 0], 22: [0, 0, 1], 26: [1, 1, 1] };
  for (const [code, step] of Object.entries(table)) assert.deepEqual(Voxels.dentStep(Number(code)), step);
  for (const none of [0, 27, -1, 1.5, undefined]) assert.equal(Voxels.dentStep(none), null);
  assert.equal(Voxels.dentCode(0, 0, 0), 0);
});

test("a_crushed_voxel_is_pushed_along_its_dent", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, MUSCLE, CRUSHED, null, Voxels.dentCode(1, 0, 0));
  Voxels.put(set, 0, 3, 0, 0, MUSCLE, CRUSHED, null, Voxels.dentCode(0, -1, 1));
  Voxels.put(set, 0, 6, 0, 0, BONE, CRUSHED, null, Voxels.dentCode(1, 1, 1));
  Voxels.put(set, 0, 9, 0, 0, MUSCLE, CRUSHED, null, 0); // a stopped blade's crush: no direction
  Voxels.put(set, 0, 12, 0, 0, MUSCLE, INTACT, null, 0);
  const r = Voxels.exposed(set);
  assert.deepEqual(instanceAt(r, 0, 0, 0).push, [5, 0, 0]);
  assert.deepEqual(instanceAt(r, 3, 0, 0).push, [0, -4, 4]); // 5/√2 each
  assert.deepEqual(instanceAt(r, 6, 0, 0).push, [3, 3, 3]); // 5/√3 each
  assert.deepEqual(instanceAt(r, 9, 0, 0).push, [0, 0, 0]);
  assert.deepEqual(instanceAt(r, 12, 0, 0).push, [0, 0, 0]);
  // a crushed voxel is still drawn at half its colour
  assert.deepEqual(instanceAt(r, 0, 0, 0).rgb, Voxels.COLORS[MUSCLE].map((k) => k >> 1));
});

test("skin_over_crushed_flesh_is_dented_and_darker", () => {
  // a 9×3×9 slab of muscle under a layer of skin on top (+y)
  const set = Voxels.create();
  for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) {
    for (let y = 0; y < 3; y++) Voxels.put(set, 0, x, y, z, MUSCLE, INTACT);
    Voxels.put(set, 0, x, 3, z, SKIN, INTACT);
  }
  // the muscle under the middle of the skin crushed (with a downward dent)
  Voxels.put(set, 0, 4, 2, 4, MUSCLE, CRUSHED, null, Voxels.dentCode(0, -1, 0));
  const r = Voxels.exposed(set);
  const over = instanceAt(r, 4, 3, 4), beside = instanceAt(r, 2, 3, 2);
  assert.deepEqual(over.rgb, Voxels.COLORS[SKIN].map((k) => Math.round(k * 0.85)));
  assert.deepEqual(over.push, [0, -3, 0]);
  assert.deepEqual(beside.rgb, Voxels.COLORS[SKIN]);
  assert.deepEqual(beside.push, [0, 0, 0]);
  assert.equal(instanceAt(r, 4, 2, 4), null, "the crushed muscle stays hidden under whole skin");
  // a bruise over it is darkened the same way
  Voxels.put(set, 0, 4, 3, 4, SKIN, INTACT, null, 1);
  const bruised = instanceAt(Voxels.exposed(set), 4, 3, 4);
  assert.deepEqual(bruised.rgb, mix(Voxels.COLORS[SKIN], Voxels.BRUISE[0], Voxels.BRUISE_MIX[0]).map((k) => Math.round(k * 0.85)));
  // split skin (crushed, with a dent) is dark and dented, not bruised
  Voxels.put(set, 0, 4, 3, 4, SKIN, CRUSHED, null, Voxels.dentCode(0, -1, 0));
  const split = instanceAt(Voxels.exposed(set), 4, 3, 4);
  assert.deepEqual(split.rgb, Voxels.COLORS[SKIN].map((k) => k >> 1));
  assert.deepEqual(split.push, [0, -5, 0]);
});

test("three_looks_are_distinct", () => {
  // bruises at levels 2 and 3, on skin and on fat
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, SKIN, INTACT, null, 2);
  Voxels.put(set, 0, 3, 0, 0, SKIN, INTACT, null, 3);
  Voxels.put(set, 0, 6, 0, 0, FAT, INTACT, null, 2);
  Voxels.put(set, 0, 9, 0, 0, FAT, INTACT, null, 3);
  const r = Voxels.exposed(set);
  for (const x of [0, 3, 6, 9]) {
    const [red, , blue] = instanceAt(r, x, 0, 0).rgb;
    assert.ok(blue >= red * 0.55, `bruise at ${x}: blue ${blue} red ${red}`);
  }
  // blood paint at full strength, and the sore red near a cut face
  for (const [what, [red, , blue]] of [["blood", Paint.tint(Voxels.COLORS[SKIN], 3)], ["blood colour", Paint.BLOOD], ["sore", Voxels.SORE]]) {
    assert.ok(blue <= red * 0.3, `${what}: blue ${blue} red ${red}`);
  }
  // a level-1 bruise on skin is at least 40 from every sore tint on skin
  const l1 = mix(Voxels.COLORS[SKIN], Voxels.BRUISE[0], Voxels.BRUISE_MIX[0]);
  for (const f of [0.6, 0.4, 0.2, 1]) {
    const sore = mix(Voxels.COLORS[SKIN], Voxels.SORE, f), d = Math.hypot(l1[0] - sore[0], l1[1] - sore[1], l1[2] - sore[2]);
    assert.ok(d >= 40, `level 1 ${l1} is ${d.toFixed(1)} from the sore tint ${sore}`);
  }
  // and the sore red as drawn: skin beside a cut face, mixed most at distance 1
  const cut = Voxels.create();
  for (let x = 0; x < 3; x++) {
    Voxels.put(cut, 0, x, 0, 0, SKIN, INTACT);
    Voxels.put(cut, 0, x, -1, 0, MUSCLE, INTACT);
  }
  const drawn = Voxels.exposed(cut, [[0, 0, 0]], null);
  const sore = instanceAt(drawn, 1, 0, 0).rgb;
  assert.deepEqual(sore, mix(Voxels.COLORS[SKIN], Voxels.SORE, 0.6));
  assert.ok(sore[2] < sore[0] * 0.55, `the drawn sore tint ${sore} is on the red side of the bruise line`);
});

// The clone as spawned (the fixture), with a cut (so the sore tint shows)
// and crushed voxels on its surface only (no marks, nothing crushed under
// whole skin), drawn as on the parent commit: the digest of every instance
// array was taken there (a scratch script on 2ccaa7b).
test("an_unmarked_body_draws_exactly_as_before", () => {
  const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
  const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
  const skin = Rig.skin(rig, fixture.voxel_mm);
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  let k = 0;
  for (const v of msg.voxels) {
    if (v.part === 5 && v.y === -5) Voxels.remove(set, v.part, v.x, v.y, v.z);
    if (v.part === 2 && v.y === 3 && v.tissue === SKIN && k++ % 2) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, CRUSHED, null, 0);
  }
  const origins = Voxels.origins(fixture.anatomy, fixture.voxel_mm);
  const fnv = (arrs) => {
    let h = 0x811c9dc5;
    for (const a of arrs) for (const x of new Uint8Array(a.buffer, a.byteOffset, a.byteLength)) h = Math.imul(h ^ x, 0x01000193) >>> 0;
    return h;
  };
  const F = ["parts", "positions", "colors", "normals", "ao", "bones", "bones2", "weights"];
  const body = Voxels.exposed(set, origins, skin), alone = Voxels.exposed(set, null, null);
  assert.deepEqual([body.count, body.caps, fnv(F.map((f) => body[f]))], [4196, 624, 798064653]);
  assert.deepEqual([alone.count, fnv(F.map((f) => alone[f]))], [4196, 1408927167]);
  assert.ok(body.pushes.every((p) => p === 0) && alone.pushes.every((p) => p === 0));
});

// A stand-in WebGL2 context that keeps what is uploaded.
function fakeGl() {
  const uploads = [], pointers = [];
  const gl = new Proxy({}, {
    get(target, name) {
      if (name in target) return target[name];
      if (name === "bufferData") return (_, data) => uploads.push(data);
      if (name === "vertexAttribPointer" || name === "vertexAttribIPointer") return (...a) => pointers.push(a);
      if (typeof name === "string" && /^[A-Z_0-9]+$/.test(name)) return name;
      return () => ({});
    },
  });
  return { gl, uploads, pointers };
}

test("every_body_has_a_push_that_defaults_to_zero", () => {
  const { gl, uploads, pointers } = fakeGl();
  const r = { gl, failed: false, bodies: new Map(), highlights: new Map(), cubeBuf: {} };
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, MUSCLE, CRUSHED, null, Voxels.dentCode(-1, 0, 0));
  Voxels.put(set, 0, 4, 0, 0, MUSCLE, INTACT);
  const exposed = Voxels.exposed(set);
  Render.setBody(r, 1, exposed);
  const n = exposed.count, data = uploads.at(-1);
  assert.equal(data.length, 32 * n); // (deathmatch, slice 6b: and a byte of faces left out; performance pass, slice 2: and the skin's pre-look colour, code and paint, last)
  assert.deepEqual(Array.from(new Int8Array(data.buffer, 14 * n, 3 * n)), Array.from(exposed.pushes));
  assert.ok(pointers.some((a) => a[0] === 10 && a[1] === 3 && a[2] === "BYTE" && a[3] === false && a[5] === 14 * n));
  // instances without pushes (a weapon model built elsewhere) are not dented
  const { pushes, ...plain } = exposed;
  Render.setBody(r, 2, plain);
  assert.ok(uploads.at(-1).subarray(14 * n).every((b) => b === 0));
  assert.deepEqual(Array.from(uploads.at(-1).subarray(0, 14 * n)), Array.from(data.subarray(0, 14 * n)));
  // the highlight's instances carry the push too
  Render.setHighlight(r, 1, exposed, [0], 1);
  assert.deepEqual(Array.from(new Int8Array(uploads.at(-1).buffer, 14, 3)), [-5, 0, 0]);
});
