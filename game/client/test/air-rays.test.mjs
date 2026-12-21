import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Air, Render } = load(["air.js", "mat.js", "sight.js", "noise.js", "render.js"]);

test("air rays outside every plume skip the march only when no other medium can scatter", () => {
  const src = Render.SHADERS.AIR_FS;
  assert.ok(src.includes(Air.GLSL));
  const guard = src.indexOf("if (near == 0 && uAirBoxes == 0 && uAirFall == 0.0 && uAirFog.x == 0.0)");
  const plume = src.indexOf("near |= 1 << i");
  assert.ok(plume >= 0 && guard > plume && guard < src.indexOf("int mask = 0;"));
  // The scatter buffer is reused. Empty pixels must write zero light
  // and full transmittance, even after a plume covered them last frame.
  assert.match(src.slice(guard), /^[^{]+\{\s*outColor = vec4\(0\.0, 0\.0, 0\.0, 1\.0\);\s*return;/);
});

test("a clear eye and an empty plume mask can still see a remote fog bank", () => {
  const air = Air.setFog(Air.make(), 0.8);
  Air.setFogShape(air, {
    scale: 1, y0: 1, tall: 3, aloft: 0.4, base: 0, bank: 1, wisp: [0, 0],
    banks: [{ x: 0, y: 2, z: -30, w: 1, rx: 1, ry: 3 }],
  }, [0, 1.7, 0]);
  const u = Air.uniforms(air);
  assert.equal(u.even, 0);
  assert.equal(u.plumeCount + u.boxCount, 0);
  assert.ok(u.fog[0] > 0);
  assert.ok(Air.at(air, [0, 1.7, -30]).s > 0);
});
