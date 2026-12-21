// (performance pass, slice 2) A body's look (pallor, cold, bands) mixed in
// the voxel shader (render.js SKIN_GLSL) instead of baked by Voxels.exposed:
// the shader's arithmetic, done here in 32-bit floats as a GPU does it, on
// what exposed hands the renderer (its colours unshaded, the skin's colour
// before the look and its code), against exposed baking the look as before
// (and the paint over it, Paint.tint).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "net.js", "paint.js", "sight.js", "noise.js", "render.js"]);
const { Rig, Voxels, Net, Paint, Render } = window;
const SKIN = 0, FAT = 1, CRUSHED = 1, CHARRED = 2;
const SH = Voxels.SHADE, f = Math.fround;

// The shader's skinShade and its band search, step by step in float32.
const mixF = (x, to, k) => f(x + f(f(to - x) * k));
const roundF = (x) => Math.floor(f(x + 0.5));
function shaded(pre, code, paint, part, y, look) {
  const pale = f(look.pale || 0), cold = f(look.cold || 0);
  let band = 0;
  for (const b of look.bands || []) if (b.part === part && Math.abs(b.y - y) <= 1) { band = b.red ? 2 : 1; break; }
  return [0, 1, 2].map((c) => {
    let x = f(pre[c]);
    if (pale > 0) x = mixF(x, SH.PALE[c], pale);
    if (cold > 0) x = mixF(x, SH.COLD_RGB[c], f(f(f(0.7) * cold) * f(part < 16 ? SH.COLD_PART[part] : 0.5)));
    if (band === 1) x = SH.BAND[c];
    else if (band === 2) x = SH.BAND_STAINED[c];
    const bruise = (code >> 1) & 3, sore = (code >> 3) & 3, op = (code >> 5) & 3;
    if (bruise) x = mixF(x, SH.BRUISE[bruise - 1][c], f(SH.BRUISE_MIX[bruise - 1]));
    let k = roundF(mixF(x, SH.SORE[c], sore ? f(SH.SORE_MIX[sore - 1]) : 0));
    if (op === 1) k = Math.floor(k * 0.5);
    else if (op === 2) k = roundF(mixF(k, SH.CHAR[c], f(SH.CHAR_MIX)));
    else if (op === 3) k = roundF(f(k * f(SH.OVER_DARK)));
    const level = paint & 3;
    if (level) k = roundF(mixF(k, Paint.LOOKS[(paint >> 2) & 3][c], f(Paint.LEVELS[level])));
    return k;
  });
}

// The clone as spawned, with a cut (the sore red), crushed and charred
// skin, bruises, scars and skin over crushed muscle.
function body() {
  const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
  const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
  const skin = Rig.skin(rig, fixture.voxel_mm);
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  let k = 0;
  for (const v of msg.voxels) {
    let state = v.state, mark = v.mark;
    const skinny = v.tissue === SKIN || v.tissue === FAT;
    if (v.part === 5 && v.y === -5) continue; // a cut
    if (v.part === 2 && v.y === 3 && v.tissue === SKIN && k++ % 2) state = CRUSHED;
    else if (v.part === 3 && v.y === 2 && v.tissue === SKIN) state = CHARRED;
    else if (v.part === 0 && skinny) mark = 1 + (k++ % 3); // bruises 1..3
    else if (v.part === 1 && skinny && v.y % 3 === 0) mark = Voxels.SCAR;
    else if (v.part === 4 && v.y === 1 && v.tissue !== SKIN) state = CRUSHED; // skin over crushed tissue
    Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, state, null, mark);
  }
  return { set, origins: Voxels.origins(fixture.anatomy, fixture.voxel_mm), skin };
}

test("a_look_mixed_in_the_shader_is_the_look_exposed_bakes", () => {
  const { set, origins, skin } = body();
  const shade = { define: 0.4, gaunt: 0.2 }; // (a toned skin: fractional colours before the look)
  const plain = Voxels.exposed(set, origins, skin, undefined, shade);
  assert.ok(plain.codes.some((c) => c & 1) && plain.codes.some((c) => (c >> 1) & 3) && plain.codes.some((c) => (c >> 3) & 3));
  assert.ok([1, 2, 3].every((op) => plain.codes.some((c) => c & 1 && (c >> 5) === op)), "crushed, charred and over-crushed skin all drawn");
  const looks = [
    { pale: 0.36, cold: 0, bands: [] },
    { pale: 0, cold: 0.625, bands: [] },
    { pale: 0.92, cold: 1, bands: [] },
    { pale: 0.2, cold: 0.25, bands: [{ part: 2, y: 3, red: true }, { part: 0, y: 10, red: false }, { part: 2, y: 4, red: false }, { part: 9, y: -6, red: false }] },
  ];
  let skins = 0, off = 0;
  for (const look of looks) {
    const baked = Voxels.exposed(set, origins, skin, undefined, { ...shade, ...look });
    assert.equal(baked.count, plain.count);
    for (let i = 0; i < plain.count; i++) {
      for (const paint of [0, 1 | (0 << 2), 2 | (1 << 2), 3 | (2 << 2), 1 | (3 << 2)]) {
        const want0 = [0, 1, 2].map((c) => baked.colors[3 * i + c]);
        const want = paint ? Paint.tint(want0, paint & 3, paint >> 2) : want0;
        if (!(plain.codes[i] & 1)) {
          // not skin: drawn at its colour, which the look never touches
          assert.deepEqual([0, 1, 2].map((c) => plain.colors[3 * i + c]), want0);
          continue;
        }
        skins++;
        const got = shaded(plain.pre.subarray(3 * i, 3 * i + 3), plain.codes[i], paint, plain.parts[i], plain.positions[3 * i + 1], look);
        const d = Math.max(...got.map((g, c) => Math.abs(g - want[c])));
        if (d) off++;
      }
    }
  }
  assert.ok(skins > 50000);
  assert.equal(off, 0, `${off} of ${skins} skin colours differ`);
});

test("a_body_with_no_look_is_drawn_from_its_colours_as_before", () => {
  const { set, origins, skin } = body();
  const plain = Voxels.exposed(set, origins, skin);
  // with no look the shader takes aColor; and the skin's pre-look colour,
  // shaded with nothing, is that colour too
  for (let i = 0; i < plain.count; i++) {
    if (!(plain.codes[i] & 1)) continue;
    const got = shaded(plain.pre.subarray(3 * i, 3 * i + 3), plain.codes[i], 0, plain.parts[i], plain.positions[3 * i + 1], {});
    assert.deepEqual(got, [0, 1, 2].map((c) => plain.colors[3 * i + c]), `instance ${i}`);
  }
});

test("the_shaders_skin_shade_is_built_from_the_same_tables", () => {
  const vs = Render.SHADERS.VOXEL_VS;
  assert.ok(vs.includes("vec3 skinShade(") && vs.includes("uniform vec4 uBands[15]"));
  assert.ok(vs.includes(`SK_PALE = vec3(${SH.PALE.map((x) => x.toFixed(1)).join(", ")})`));
  assert.ok(Render.SHADERS.VOXEL_VS.includes("layout(location = 12) in vec3 aPre;"));
  assert.equal(Render.MAX_BANDS, 15);
});

// The instance buffer carries the skin's code (and paint, Render.tintBody)
// at 18n and its pre-look colour, whole, as floats at 20n; a batch the same.
test("the_skins_pre_look_colour_and_code_are_uploaded_whole", () => {
  const uploads = [];
  const gl = new Proxy({}, {
    get(target, name) {
      if (name === "bufferData") return (_, data) => uploads.push(data);
      if (typeof name === "string" && /^[A-Z_0-9]+$/.test(name)) return name;
      return () => ({});
    },
  });
  const r = { gl, failed: false, bodies: new Map(), highlights: new Map(), looks: new Map(), cubeBuf: {} };
  const { set, origins, skin } = body();
  const ex = Voxels.exposed(set, origins, skin);
  Render.setBody(r, 1, ex);
  const n = ex.count, data = uploads.at(-1);
  assert.equal(data.length, 32 * n);
  assert.deepEqual(new Float32Array(data.buffer.slice(20 * n, 32 * n)), ex.pre);
  for (let i = 0; i < n; i++) assert.equal(data[18 * n + 2 * i], ex.codes[i]);
  // paint goes beside the code
  const i = ex.codes.findIndex((c) => c & 1);
  Render.tintBody(r, 1, [{ i, rgb: [1, 2, 3], paint: 2 | (1 << 2) }]);
  assert.equal(data[18 * n + 2 * i + 1], 6);
  assert.deepEqual(Array.from(data.subarray(4 * n + 3 * i, 4 * n + 3 * i + 3)), [1, 2, 3]);
});

test("only_undented_neighbours_with_identical_skinning_hide_faces", () => {
  const { set, origins, skin } = body();
  const e = Voxels.exposed(set, origins, skin);
  const gl = new Proxy({}, { get: () => () => {} });
  const r = { gl, bodies: new Map([[1, {}]]) };
  const check = () => {
    Render.setBody(r, 1, e);
    const data = r.bodies.get(1).data, mask = data.subarray(17 * e.count, 18 * e.count);
    const plain = (i) => e.parts[i] < 64 && e.bones[i] < 32 && e.bones2[i] < 32 &&
      !e.pushes.subarray(3 * i, 3 * i + 3).some(Boolean);
    const key = (i, axis = -1, d = 0) => [e.parts[i], e.bones[i], e.bones2[i], e.weights[i],
      ...[0, 1, 2].map((a) => e.positions[3 * i + a] + (axis === a ? d : 0))].join(",");
    const cells = new Set();
    for (let i = 0; i < e.count; i++) if (plain(i)) cells.add(key(i));
    let hidden = 0;
    for (let i = 0; i < e.count; i++) {
      let faces = 0;
      if (plain(i)) for (let f = 0; f < 6; f++) {
        if (cells.has(key(i, f >> 1, f & 1 ? -1 : 1))) faces |= 1 << f;
      }
      assert.equal(mask[i], faces, "voxel " + i);
      if (faces) hidden++;
    }
    assert.ok(hidden > 0);
  };
  check();
  for (let i = 0; i < e.count; i += 7) e.pushes[3 * i] = -4;
  e.bones[2] = 32;
  e.bones2[3] = 32;
  e.parts[4] = 64;
  check();
  e.positions.set([-128, -128, -128], 3);
  e.positions.set([127, 127, 127], 15);
  check(); // Sparse boxes should use the hash instead of allocating a giant grid.
});
