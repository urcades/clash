// Painted-voxel diorama (experimental; not wired into the game).
//
// A still scene in the game's 20 mm voxels: three dressed bodies from the
// cosmetics sandbox (figures.js) on a patch of the ring (game/models/
// ring.txt's materials: the earth floor, the ashlar wall, an iron
// portcullis in a timber frame), with a bite knocked out of the wall and
// its rubble on the floor. It compares cheap ways to make voxels look
// painted, each a toggle, against the game's own look on a split screen:
//
//   jitter   per-voxel tone and hue jitter, and per-stone / per-plank tone
//   noise    per-material world-space noise (mottling, brushed steel,
//            timber grain, rust and verdigris patches, hair streaks)
//   corners  ambient occlusion per voxel corner, smoothed across each face
//   bevel    convex voxel edges rounded in the lighting (no geometry)
//   ramp     painted light: a soft terminator, warm light, cool shadow
//   kuwahara a screen-space painterly filter (generalised Kuwahara)
//   ink      dark outlines where the depth jumps
//
// Everything but the two screen passes is worked out per voxel face or per
// pixel in one forward pass, so cuts and holes stay crisp.
//
//   window.Dio.set({ flags... })      change the right side's techniques
//   window.Dio.view(name | {yaw, pitch, dist, target})
//   window.Dio.split(x)               split position (0..1, or false)
(() => {
  "use strict";
  const VOXEL = 0.02;
  // ---------------------------------------------------------------------
  // Materials (ids shared with make-figures.js for 0..7)
  const M = { skin: 0, steel: 1, mail: 2, cloth: 3, leather: 4, bronze: 5, fur: 6, hair: 7, earth: 8, stone: 9, iron: 10, timber: 11, mortar: 12, blood: 13 };
  const FIGURE_MATS = 8; // below this: a body's voxel (the game's smooth normals and blob AO)

  // ---------------------------------------------------------------------
  // The grid
  const W = 230, H = 140, D = 180;
  const N = W * H * D;
  const mat = new Uint8Array(N); // 0 empty, else material + 1
  const rgb = new Uint8Array(N * 3);
  const group = new Uint16Array(N); // a stone's or a plank's id (0: none)
  const idx = (x, y, z) => (y * D + z) * W + x;
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D;
  const solid = (x, y, z) => inside(x, y, z) && mat[idx(x, y, z)] !== 0;
  function put(x, y, z, m, c, g = 0) {
    if (!inside(x, y, z)) return;
    const i = idx(x, y, z);
    mat[i] = m + 1; group[i] = g;
    rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2];
  }
  const clear = (x, y, z) => { if (inside(x, y, z)) mat[idx(x, y, z)] = 0; };
  const hash = (x, y, z, s = 0) => {
    let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const scale = (c, f) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

  // the ring's materials (game/models/ring.txt), drawn as the game's place
  // shader draws their patterns (render.js PLACE_FS): a speckle per 50 mm
  const EARTH = [87, 92, 102], WALL = [115, 120, 140], IRON = [70, 68, 66], TIMBER = [102, 72, 46];
  const speck = (x, y, z, s) => hash(Math.floor(x * 0.4), Math.floor(y * 0.4), Math.floor(z * 0.4), s);

  const FLOOR = 12; // the floor's top cell is FLOOR − 1
  const STEP_Z = 52, STEP = 3; // the terrace: z < STEP_Z is STEP cells lower
  const floorTop = (z) => (z < STEP_Z ? FLOOR - STEP : FLOOR);
  const WZ0 = 138, WZ1 = 168; // the wall's two faces
  const WALL_TOP = FLOOR + 124;
  const GX0 = 86, GX1 = 166, GATE_TOP = FLOOR + 102; // the gate's opening

  function build() {
    // ---- the base: earth, the floor its top, a stony cut at the sides
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const top = floorTop(z);
      for (let y = 0; y < top; y++) {
        const depth = top - 1 - y;
        let c = depth < 3 ? scale(EARTH, 0.82 + 0.36 * speck(x, y, z, 1)) : scale(mixc(EARTH, [70, 58, 46], Math.min(1, depth / 6)), 0.8 + 0.3 * speck(x, y, z, 2));
        let m = M.earth;
        if (depth >= 3 && hash(x >> 2, y >> 2, z >> 2, 3) > 0.93) { c = scale(WALL, 0.75 + 0.2 * speck(x, y, z, 4)); m = M.stone; }
        put(x, y, z, m, c);
      }
    }
    // ---- the wall: ashlar courses 240 mm high, stones 320..600 mm long,
    // joints one voxel wide and one deep
    let stone = 1;
    const COURSE = 12;
    for (let k = 0; FLOOR + k * COURSE < WALL_TOP; k++) {
      const y0 = FLOOR + k * COURSE, y1 = Math.min(WALL_TOP, y0 + COURSE);
      let x = -Math.floor(hash(k, 0, 0, 5) * 20);
      while (x < W) {
        const len = 16 + Math.floor(hash(k, x, 0, 6) * 14);
        const id = stone++;
        for (let xx = Math.max(0, x); xx < Math.min(W, x + len); xx++) for (let y = y0; y < y1; y++) for (let z = WZ0; z < WZ1; z++) {
          const joint = xx === x || y === y0;
          const face = z === WZ0 || z === WZ1 - 1;
          if (joint && face && y > FLOOR) continue; // the joint's recess
          const c = joint ? scale(WALL, 0.55) : scale(WALL, 0.9 + 0.2 * speck(xx, y, z, 7));
          put(xx, y, z, joint ? M.mortar : M.stone, c, joint ? 0 : id);
        }
        x += len;
      }
    }
    // ---- the gate: the opening, a timber lintel and frame, the iron
    // portcullis half raised in it
    for (let x = GX0; x < GX1; x++) for (let y = FLOOR; y < GATE_TOP + 8; y++) for (let z = WZ0; z < WZ1; z++) clear(x, y, z);
    const grain = (x, y, z, along) => {
      const a = along === "x" ? x : y;
      const s = 0.5 + 0.5 * Math.sin((along === "x" ? y * 0.9 + z * 0.3 : x * 0.9 + z * 0.3) * 1.7 + Math.sin(a * 0.12) * 2);
      return scale(TIMBER, 0.84 + 0.2 * s);
    };
    let plank = 5000;
    for (let x = GX0 - 6; x < GX1 + 6; x++) for (let y = GATE_TOP; y < GATE_TOP + 8; y++) for (let z = WZ0 - 4; z < WZ0 + 6; z++) put(x, y, z, M.timber, grain(x, y, z, "x"), plank);
    plank++;
    for (const px of [GX0, GX1 - 6]) {
      for (let x = px; x < px + 6; x++) for (let y = FLOOR; y < GATE_TOP; y++) for (let z = WZ0 - 4; z < WZ0 + 2; z++) put(x, y, z, M.timber, grain(x, y, z, "y"), plank);
      plank++;
    }
    const PZ = WZ0 + 8, BAR_BOTTOM = FLOOR + 46;
    const ironAt = (x, y, z) => {
      const s = speck(x, y, z, 9);
      let c = scale(IRON, 0.8 + 0.3 * s);
      if (s > 0.88) c = mixc(c, [107, 51, 26], 0.5);
      return c;
    };
    for (let bx = GX0 + 10; bx < GX1 - 8; bx += 12) {
      for (let y = BAR_BOTTOM; y < GATE_TOP; y++) for (let x = bx; x < bx + 2; x++) for (let z = PZ; z < PZ + 2; z++) put(x, y, z, M.iron, ironAt(x, y, z));
      // its spike
      for (let y = BAR_BOTTOM - 4; y < BAR_BOTTOM; y++) put(bx + (y < BAR_BOTTOM - 2 ? 0 : 1), y, PZ, M.iron, ironAt(bx, y, PZ));
    }
    for (let y = BAR_BOTTOM + 8; y < GATE_TOP; y += 16) for (let x = GX0 + 6; x < GX1 - 6; x++) for (let z = PZ - 1; z < PZ; z++) for (let yy = y; yy < y + 2; yy++) put(x, yy, z, M.iron, ironAt(x, yy, z));
    // ---- the bite knocked out of the wall's top, the stone inside it
    // fresher, its rubble on the floor below
    const bite = [34, WALL_TOP - 6, WZ0 + 4];
    for (let x = 0; x < 80; x++) for (let y = WALL_TOP - 40; y < WALL_TOP; y++) for (let z = WZ0; z < WZ1; z++) {
      const d = Math.hypot(x - bite[0], (y - bite[1]) * 1.25, (z - bite[2]) * 0.9);
      const r = 20 + 6 * (hash(x >> 2, y >> 2, z >> 2, 11) - 0.5) * 2;
      if (d < r) clear(x, y, z);
    }
    for (let x = 0; x < 80; x++) for (let y = WALL_TOP - 40; y < WALL_TOP; y++) for (let z = WZ0; z < WZ1; z++) {
      if (!solid(x, y, z)) continue;
      const d = Math.hypot(x - bite[0], (y - bite[1]) * 1.25, (z - bite[2]) * 0.9);
      if (d < 26) { const i = idx(x, y, z); const c = scale(mixc(WALL, [168, 160, 150], 0.45), 0.92 + 0.16 * hash(x, y, z, 12)); rgb.set(c, i * 3); }
    }
    for (let n = 0; n < 26; n++) {
      const cx = 10 + Math.floor(hash(n, 1, 0, 13) * 70), cz = WZ0 - 6 - Math.floor(Math.pow(hash(n, 2, 0, 13), 1.6) * 60);
      const s = 2 + Math.floor(hash(n, 3, 0, 13) * (n < 6 ? 7 : 4));
      const base = floorTop(cz);
      const id = stone++;
      for (let x = 0; x < s; x++) for (let y = 0; y < s; y++) for (let z = 0; z < s; z++) {
        const q = Math.hypot(x - s / 2 + 0.5, y - 0.3, z - s / 2 + 0.5);
        if (q > s * 0.62 + hash(x + cx, y, z + cz, 14) * 0.9) continue;
        const fresh = hash(x + cx, y, z + cz, 15) > 0.5;
        put(cx + x, base + y, cz + z, M.stone, scale(fresh ? mixc(WALL, [168, 160, 150], 0.45) : WALL, 0.9 + 0.2 * hash(cx + x, y, cz + z, 16)), id);
      }
    }
    // ---- a crate by the wall
    const CX = 182, CZ = 96, CS = 30;
    for (let x = CX; x < CX + CS; x++) for (let y = FLOOR; y < FLOOR + CS - 2; y++) for (let z = CZ; z < CZ + CS; z++) {
      const edge = (x - CX < 3 || CX + CS - 1 - x < 3) + (y - FLOOR < 3 || FLOOR + CS - 3 - y < 3) + (z - CZ < 3 || CZ + CS - 1 - z < 3);
      const row = Math.floor((y - FLOOR) / 6);
      const groove = (y - FLOOR) % 6 === 0 && edge < 2;
      const outer = x === CX || x === CX + CS - 1 || z === CZ || z === CZ + CS - 1 || y === FLOOR + CS - 3;
      if (groove && outer) continue;
      const c = edge >= 2 ? scale(grain(x, y, z, "y"), 0.78) : grain(x, y, z, "x");
      put(x, y, z, M.timber, c, edge >= 2 ? 6000 : 6001 + row);
    }
    // ---- a sword dropped on the lower floor, a spatter of blood
    const SY = floorTop(0), SX = 100, SZ = 34;
    for (let i = 0; i < 46; i++) for (let w = 0; w < 2; w++) put(SX + i, SY, SZ + w, M.steel, i > 42 ? [170, 176, 184] : [188, 194, 202]);
    for (let w = -5; w < 7; w++) put(SX - 1, SY, SZ + w, M.steel, [150, 154, 160]);
    for (let i = 2; i < 9; i++) for (let w = 0; w < 2; w++) put(SX - i, SY, SZ + w, M.leather, [86, 56, 34]);
    for (let a = 0; a < 3; a++) for (let w = -1; w < 2; w++) put(SX - 10 - a, SY, SZ + w + 1, M.bronze, [196, 160, 70]);
    const blood = (bx, bz, r) => {
      for (let x = bx - r - 4; x < bx + r + 4; x++) for (let z = bz - r - 4; z < bz + r + 4; z++) {
        const y = floorTop(z) - 1;
        const d = Math.hypot(x - bx, z - bz) + (hash(x >> 1, 0, z >> 1, 17) - 0.5) * 5;
        const drop = hash(x, 1, z, 18) > 0.985 && d < r * 2.2;
        if ((d < r || drop) && solid(x, y, z) && mat[idx(x, y, z)] - 1 === M.earth) {
          const i = idx(x, y, z);
          const c = mixc(Array.from(rgb.subarray(i * 3, i * 3 + 3)), [96, 10, 14], d < r * 0.6 ? 0.85 : 0.6);
          rgb.set(c, i * 3); mat[i] = M.blood + 1;
        }
      }
    };
    blood(150, 70, 7); blood(136, 58, 3); blood(124, 40, 4);
    // ---- the figures
    const F = window.FIGURES;
    const place = (name, fx, fz, facing) => {
      const b = Uint8Array.from(atob(F[name]), (ch) => ch.charCodeAt(0));
      const dv = new DataView(b.buffer);
      let low = 999;
      for (let i = 0; i < b.length; i += 7) low = Math.min(low, dv.getInt8(i + 1));
      const fy = floorTop(fz) - low;
      for (let i = 0; i < b.length; i += 7) {
        const x = dv.getInt8(i), y = dv.getInt8(i + 1), z = dv.getInt8(i + 2);
        // the body faces +z: turned to face `facing`
        const [wx, wz] = facing === "+x" ? [z, -x] : facing === "-x" ? [-z, x] : facing === "-z" ? [-x, -z] : [x, z];
        put(fx + wx, fy + y, fz + wz, b[i + 6], [b[i + 3], b[i + 4], b[i + 5]]);
      }
    };
    place("knight", 78, 78, "+x");
    place("barbarian", 158, 70, "-x");
    place("hoplite", 120, 112, "-z");
  }

  // ---------------------------------------------------------------------
  // Meshing: one quad for each voxel face open to the air
  const FACES = [
    // normal, t, b (t × b = normal)
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const STRIDE = 20;
  function mesh() {
    const out = [];
    let faces = 0;
    // the game's smooth normal and blob AO (render.js / cosmetics.js): from
    // the 5×5×5 cells round a body's voxel
    const smoothOf = (x, y, z) => {
      let nx = 0, ny = 0, nz = 0, empty = 0, total = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) {
        if (!a && !b && !c) continue;
        total++;
        if (!solid(x + a, y + b, z + c)) { nx += a; ny += b; nz += c; empty++; }
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      return [nx / len, ny / len, nz / len, 0.3 + 0.7 * Math.min(1, (empty / total) * 1.6)];
    };
    const buf = new ArrayBuffer(1 << 24);
    let dv = new DataView(buf), bytes = 0, cap = buf.byteLength;
    const grow = () => { const nb = new ArrayBuffer(cap * 2); new Uint8Array(nb).set(new Uint8Array(dv.buffer, 0, bytes)); dv = new DataView(nb); cap *= 2; };
    for (let y = 0; y < H; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
      const i = idx(x, y, z);
      if (!mat[i]) continue;
      const m = mat[i] - 1;
      let sm = null;
      for (let f = 0; f < 6; f++) {
        const [n, t, b] = FACES[f];
        const ox = x + n[0], oy = y + n[1], oz = z + n[2];
        if (solid(ox, oy, oz)) continue;
        // the diorama's cut sides (the grid's edges) are still drawn
        let ao = 0;
        for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) {
          const su = u ? 1 : -1, sv = v ? 1 : -1;
          const s1 = solid(ox + t[0] * su, oy + t[1] * su, oz + t[2] * su);
          const s2 = solid(ox + b[0] * sv, oy + b[1] * sv, oz + b[2] * sv);
          const c = solid(ox + t[0] * su + b[0] * sv, oy + t[1] * su + b[1] * sv, oz + t[2] * su + b[2] * sv);
          const level = s1 && s2 ? 0 : 3 - (s1 + s2 + c);
          ao |= level << ((u + 2 * v) * 2);
        }
        let edge = 0;
        const dirs = [[t, -1], [t, 1], [b, -1], [b, 1]];
        for (let e = 0; e < 4; e++) {
          const [d, s] = dirs[e];
          if (!solid(x + d[0] * s, y + d[1] * s, z + d[2] * s) && !solid(ox + d[0] * s, oy + d[1] * s, oz + d[2] * s)) edge |= 1 << e;
        }
        if (m < FIGURE_MATS && !sm) sm = smoothOf(x, y, z);
        const s = sm || [n[0], n[1], n[2], 1];
        if (bytes + STRIDE > cap) grow();
        dv.setInt16(bytes, x, true); dv.setInt16(bytes + 2, y, true); dv.setInt16(bytes + 4, z, true); dv.setUint16(bytes + 6, group[i], true);
        dv.setUint8(bytes + 8, f); dv.setUint8(bytes + 9, m); dv.setUint8(bytes + 10, ao); dv.setUint8(bytes + 11, edge);
        dv.setUint8(bytes + 12, rgb[i * 3]); dv.setUint8(bytes + 13, rgb[i * 3 + 1]); dv.setUint8(bytes + 14, rgb[i * 3 + 2]); dv.setUint8(bytes + 15, m < FIGURE_MATS ? 1 : 0);
        dv.setInt8(bytes + 16, Math.round(s[0] * 127)); dv.setInt8(bytes + 17, Math.round(s[1] * 127)); dv.setInt8(bytes + 18, Math.round(s[2] * 127)); dv.setInt8(bytes + 19, Math.round(s[3] * 127));
        bytes += STRIDE;
        faces++;
      }
    }
    return { data: new Uint8Array(dv.buffer, 0, bytes), faces };
  }

  // ---------------------------------------------------------------------
  // Shaders
  const BIT = { jitter: 1, noise: 2, corners: 4, bevel: 8, ramp: 16, kuwahara: 32, ink: 64, smooth: 128, shadows: 256 };
  const VS = `#version 300 es
layout(location=0) in ivec4 aCell;
layout(location=1) in uvec4 aInfo;   // face, material, corner AO (2 bits each), convex edges
layout(location=2) in vec4 aColor;   // rgb, a: a body's voxel
layout(location=3) in vec4 aSmooth;  // the game's smooth normal, blob AO
uniform mat4 uViewProj;
uniform vec3 uOrigin;
uniform vec3 uN[6];
uniform vec3 uT[6];
uniform vec3 uB[6];
out vec3 vWorld;
out vec3 vLocal;
out vec2 vUV;
out vec3 vColor;
out vec4 vSmooth;
flat out uvec4 vInfo;
flat out ivec4 vCell;
flat out int vFace;
void main() {
  int k = gl_VertexID;
  vec2 uv = k == 0 ? vec2(0, 0) : k == 1 ? vec2(1, 0) : k == 2 ? vec2(1, 1) : k == 3 ? vec2(0, 0) : k == 4 ? vec2(1, 1) : vec2(0, 1);
  int f = int(aInfo.x);
  vec3 cell = vec3(aCell.xyz);
  vec3 p = cell + 0.5 + uN[f] * 0.5 + uT[f] * (uv.x - 0.5) + uB[f] * (uv.y - 0.5);
  vLocal = p;
  vec3 w = (p - uOrigin) * ${VOXEL.toFixed(3)};
  vWorld = w;
  vUV = uv;
  vColor = aColor.rgb;
  vSmooth = aSmooth;
  vInfo = aInfo;
  vCell = aCell;
  vFace = f;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;
  const DEPTH_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`;
  const FS = `#version 300 es
precision highp float;
precision highp int;
in vec3 vWorld;
in vec3 vLocal;
in vec2 vUV;
in vec3 vColor;
in vec4 vSmooth;
flat in uvec4 vInfo;
flat in ivec4 vCell;
flat in int vFace;
uniform vec3 uN[6];
uniform vec3 uT[6];
uniform vec3 uB[6];
uniform int uFlagsL, uFlagsR;
uniform float uSplit;
uniform vec3 uSun;
uniform highp sampler2DShadow uShadow;
uniform mat4 uShadowVP;
out vec4 outColor;

uint h3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}
float hash(ivec3 c, uint s) { return float(h3(uvec3(c + 4096) + uvec3(s * 7919u, s * 104729u, s * 1299709u)) & 0xffffffu) / 16777215.0; }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec3 c = ivec3(i);
  float a = mix(mix(hash(c, 1u), hash(c + ivec3(1, 0, 0), 1u), f.x), mix(hash(c + ivec3(0, 1, 0), 1u), hash(c + ivec3(1, 1, 0), 1u), f.x), f.y);
  float b = mix(mix(hash(c + ivec3(0, 0, 1), 1u), hash(c + ivec3(1, 0, 1), 1u), f.x), mix(hash(c + ivec3(0, 1, 1), 1u), hash(c + ivec3(1, 1, 1), 1u), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm(vec3 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.13 + 11.7) + 0.15 * vnoise(p * 4.37 + 3.1); }
vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }

float shadowAt(vec3 p, vec3 n) {
  vec4 s = uShadowVP * vec4(p + n * 0.012, 1.0);
  vec3 c = s.xyz * 0.5 + 0.5;
  if (c.x < 0.0 || c.y < 0.0 || c.x > 1.0 || c.y > 1.0) return 1.0;
  vec2 t = 1.0 / vec2(textureSize(uShadow, 0));
  float z = c.z - 0.0008;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += texture(uShadow, vec3(c.xy + vec2(i, j) * t, z));
  return sum / 9.0;
}

void main() {
  int flags = gl_FragCoord.x < uSplit ? uFlagsL : uFlagsR;
  bool jitter = (flags & 1) != 0, noise = (flags & 2) != 0, corners = (flags & 4) != 0, bevel = (flags & 8) != 0, ramp = (flags & 16) != 0;
  bool smoothN = (flags & 128) != 0, shadows = (flags & 256) != 0;
  int m = int(vInfo.y);
  bool body = vColor.r >= 0.0 && m < 8;
  vec3 face = uN[vFace];
  vec3 c = vColor;

  // ---- colour: per-voxel jitter, per-material noise
  ivec3 cell = vCell.xyz;
  if (jitter) {
    float amt = m == 8 ? 0.10 : m == 9 || m == 12 ? 0.07 : m == 0 ? 0.025 : m == 7 || m == 6 ? 0.10 : 0.05;
    float v = hash(cell, 3u) * 2.0 - 1.0;
    c *= 1.0 + amt * v;
    float hue = hash(cell, 5u) * 2.0 - 1.0;
    c *= mix(vec3(1.0), hue > 0.0 ? vec3(1.04, 1.0, 0.95) : vec3(0.96, 0.99, 1.05), abs(hue) * min(1.0, amt * 8.0));
    if (vCell.w > 0) {
      // a stone's or a plank's own tone
      ivec3 g = ivec3(vCell.w, 17, 3);
      float t = hash(g, 9u) * 2.0 - 1.0;
      c *= (1.0 + 0.09 * t) * mix(vec3(1.0), vec3(1.05, 1.0, 0.93), hash(g, 11u));
    }
  }
  if (noise) {
    vec3 p = vLocal * ${VOXEL.toFixed(3)};
    float n1 = fbm(p * 7.0), n2 = fbm(p * 2.2 + 5.0);
    float big = n2 - 0.5, mid = n1 - 0.5;
    if (m == 8 || m == 13) {
      c *= 1.0 + 0.32 * big + 0.16 * mid;
      c *= mix(vec3(1.04, 1.0, 0.92), vec3(0.94, 0.98, 1.06), n2);
    } else if (m == 9) {
      c *= 1.0 + 0.12 * big + 0.1 * mid;
      c *= mix(vec3(1.05, 1.01, 0.94), vec3(0.95, 0.98, 1.04), n1);
    } else if (m == 12) {
      c *= 1.0 + 0.2 * mid;
    } else if (m == 10) {
      float rust = smoothstep(0.55, 0.72, fbm(p * 11.0 + 1.0));
      c = mix(c * (1.0 + 0.2 * mid), vec3(0.45, 0.22, 0.10), rust * 0.6);
    } else if (m == 11) {
      vec3 q = abs(face.x) > 0.5 || abs(uB[vFace].x) > 0.5 ? p.yzx : p;
      float g = 0.5 + 0.5 * sin(q.y * 260.0 + fbm(p * 18.0) * 7.0);
      c *= 0.88 + 0.2 * g + 0.18 * big;
    } else if (m == 1) {
      float brushed = vnoise(vec3(p.x * 90.0, p.y * 6.0, p.z * 90.0));
      c *= (0.92 + 0.14 * brushed) * mix(vec3(1.03, 1.0, 0.96), vec3(0.96, 0.99, 1.04), n1);
    } else if (m == 2) {
      c *= 0.82 + 0.3 * vnoise(p * 60.0);
    } else if (m == 5) {
      float patina = smoothstep(0.62, 0.78, fbm(p * 9.0 + 4.0));
      c = mix(c * (1.0 + 0.16 * mid), vec3(0.36, 0.5, 0.4), patina * 0.3);
    } else if (m == 7) {
      c *= 0.85 + 0.3 * vnoise(vec3(p.x * 70.0, p.y * 8.0, p.z * 70.0));
    } else if (m == 6) {
      c *= 0.8 + 0.4 * vnoise(p * 55.0);
    } else if (m == 0) {
      c *= mix(vec3(1.0), vec3(1.04, 0.97, 0.96), smoothstep(0.4, 0.8, n1));
    } else {
      c *= 1.0 + 0.18 * mid + 0.1 * big;
    }
  }
  c = toLin(clamp(c, 0.0, 1.0));

  // ---- the normal: the voxel's face, the game's smooth one on bodies, bevelled edges
  vec3 n = face;
  if (smoothN && body) {
    vec3 s = mix(face, vSmooth.xyz, 0.75);
    n = length(s) > 1e-3 ? normalize(s) : face;
  }
  if (bevel) {
    uint e = vInfo.w;
    vec3 t = uT[vFace], b = uB[vFace];
    float w = 0.28;
    vec3 add = vec3(0.0);
    if ((e & 1u) != 0u) add -= t * (1.0 - smoothstep(0.0, w, vUV.x));
    if ((e & 2u) != 0u) add += t * (1.0 - smoothstep(0.0, w, 1.0 - vUV.x));
    if ((e & 4u) != 0u) add -= b * (1.0 - smoothstep(0.0, w, vUV.y));
    if ((e & 8u) != 0u) add += b * (1.0 - smoothstep(0.0, w, 1.0 - vUV.y));
    n = normalize(n + add * 0.8);
  }

  // ---- occlusion
  float ao = 1.0;
  if (smoothN && body) ao = mix(0.55, 1.0, vSmooth.w);
  if (corners) {
    uint a = vInfo.z;
    float a00 = float(a & 3u), a10 = float((a >> 2u) & 3u), a01 = float((a >> 4u) & 3u), a11 = float((a >> 6u) & 3u);
    float q = mix(mix(a00, a10, vUV.x), mix(a01, a11, vUV.x), vUV.y) / 3.0;
    ao *= mix(0.42, 1.0, q);
  }

  // ---- light: the sun (shadowed) and the sky
  float sh = shadows ? shadowAt(vWorld, face) : 1.0;
  float ndl = dot(n, uSun);
  vec3 sunCol = vec3(1.0, 0.93, 0.82) * 1.15;
  vec3 skyCol = vec3(0.3, 0.36, 0.48), groundCol = vec3(0.19, 0.17, 0.15);
  vec3 col;
  if (ramp) {
    // painted light: a soft terminator, cool shadow, warm light, a little
    // colour where light turns to shadow
    float lit = smoothstep(-0.12, 0.42, ndl) * sh;
    vec3 amb = mix(groundCol, skyCol, n.y * 0.5 + 0.5) * vec3(0.92, 0.96, 1.06) * ao;
    col = c * (amb + sunCol * vec3(1.05, 0.98, 0.86) * lit * mix(0.82, 1.0, ao));
    float edge = lit * (1.0 - lit) * 4.0;
    col += c * vec3(0.35, 0.12, 0.02) * edge * 0.6;
    // saturate a little
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, 1.15);
  } else {
    float lit = max(ndl, 0.0) * sh;
    vec3 amb = mix(groundCol, skyCol, n.y * 0.5 + 0.5) * ao;
    col = c * (amb + sunCol * lit * mix(0.7, 1.0, ao));
  }
  // tone map, gamma
  col *= 0.85;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0); // ACES (Narkowicz)
  outColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)), 1.0);
}`;
  const POST_VS = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(p, 0.0, 1.0); }`;
  const POST_FS = `#version 300 es
precision highp float;
uniform sampler2D uColor;
uniform highp sampler2D uDepth;
uniform int uFlagsL, uFlagsR;
uniform float uSplit;
uniform int uRadius;
uniform vec2 uNearFar;
uniform float uLine;
out vec4 outColor;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
vec3 kuwahara(ivec2 at, int r) {
  // generalised Kuwahara, 8 sectors, polynomial weights (Kyprianidis et al.)
  vec4 m[8];
  vec3 s[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec3(0.0); }
  float zeta = 2.0 / float(r);
  float zc = 0.58, sz = sin(zc);
  float eta = (zeta + cos(zc)) / (sz * sz);
  ivec2 size = textureSize(uColor, 0) - 1;
  for (int y = -r; y <= r; y++) for (int x = -r; x <= r; x++) {
    vec2 v = vec2(x, y) / float(r);
    if (dot(v, v) > 1.0) continue;
    vec3 c = texelFetch(uColor, clamp(at + ivec2(x, y), ivec2(0), size), 0).rgb;
    float w[8];
    float vxx = zeta - eta * v.x * v.x, vyy = zeta - eta * v.y * v.y, z;
    z = max(0.0, v.y + vxx); w[0] = z * z;
    z = max(0.0, -v.x + vyy); w[2] = z * z;
    z = max(0.0, -v.y + vxx); w[4] = z * z;
    z = max(0.0, v.x + vyy); w[6] = z * z;
    vec2 u = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
    vxx = zeta - eta * u.x * u.x; vyy = zeta - eta * u.y * u.y;
    z = max(0.0, u.y + vxx); w[1] = z * z;
    z = max(0.0, -u.x + vyy); w[3] = z * z;
    z = max(0.0, -u.y + vxx); w[5] = z * z;
    z = max(0.0, u.x + vyy); w[7] = z * z;
    float sum = 0.0;
    for (int k = 0; k < 8; k++) sum += w[k];
    float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-5);
    for (int k = 0; k < 8; k++) { float wk = w[k] * g; m[k] += vec4(c * wk, wk); s[k] += c * c * wk; }
  }
  vec4 out4 = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    if (m[k].w <= 0.0) continue;
    vec3 mean = m[k].rgb / m[k].w;
    vec3 var = abs(s[k] / m[k].w - mean * mean);
    float sig = var.r + var.g + var.b;
    float w = 1.0 / (1.0 + pow(8.0 * 1000.0 * sig, 0.5 * 8.0));
    out4 += vec4(mean * w, w);
  }
  return out4.w > 0.0 ? out4.rgb / out4.w : texelFetch(uColor, at, 0).rgb;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int flags = gl_FragCoord.x < uSplit ? uFlagsL : uFlagsR;
  vec3 c = (flags & 32) != 0 ? kuwahara(at, uRadius) : texelFetch(uColor, at, 0).rgb;
  if ((flags & 64) != 0) {
    float d0 = texelFetch(uDepth, at, 0).r;
    float z0 = lin(d0);
    float zmax = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1);
      float z = lin(texelFetch(uDepth, at + o, 0).r);
      zmax = max(zmax, z - z0);
    }
    float ink = smoothstep(0.06 + z0 * 0.012, 0.1 + z0 * 0.02, zmax);
    if (d0 >= 1.0) ink = 0.0;
    c = mix(c, c * vec3(0.18, 0.16, 0.2), ink * 0.85);
  }
  if (uSplit > 0.0 && abs(gl_FragCoord.x - uSplit) < uLine) c = vec3(0.95, 0.82, 0.5);
  outColor = vec4(c, 1.0);
}`;

  // ---------------------------------------------------------------------
  // WebGL2
  const canvas = document.getElementById("view");
  const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
  if (!gl) { document.getElementById("tag").textContent = "WebGL2 is needed."; return; }
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ""); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  const t0 = performance.now();
  build();
  const meshed = mesh();
  const buildMs = Math.round(performance.now() - t0);
  const scene = program(VS, FS), depthProg = program(VS, DEPTH_FS), post = program(POST_VS, POST_FS);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, meshed.data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.SHORT, STRIDE, 0); gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_BYTE, STRIDE, 8); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 12); gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.BYTE, true, STRIDE, 16); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  const emptyVao = gl.createVertexArray();

  // the shadow map
  const SHADOW = 4096;
  const shadowTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const shadowFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // the scene's targets: multisampled, resolved to textures for the screen pass
  let targets = null;
  function ensureTargets(w, h) {
    if (targets && targets.w === w && targets.h === h) return;
    if (targets) { for (const r of targets.rbs) gl.deleteRenderbuffer(r); for (const t of targets.texs) gl.deleteTexture(t); gl.deleteFramebuffer(targets.ms); gl.deleteFramebuffer(targets.res); }
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const cRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, cRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    const dRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, dRb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    const ms = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, cRb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dRb);
    const tex = (fmt, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const cTex = tex(gl.RGBA8, gl.NEAREST), dTex = tex(gl.DEPTH_COMPONENT24, gl.NEAREST);
    const res = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, res);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    targets = { w, h, ms, res, cTex, dTex, rbs: [cRb, dRb], texs: [cTex, dTex] };
  }

  // ---------------------------------------------------------------------
  // Matrices (column-major)
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function lookAt(eye, at, up) {
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  }
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  }
  function ortho(l, r, b, t, n, f) {
    return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
  }

  // ---------------------------------------------------------------------
  // State
  const ORIGIN = [W / 2, FLOOR, D / 2]; // cells: the world's 0 (m)
  const GAME = BIT.smooth | BIT.shadows;
  const PRESETS = {
    "Game today": GAME,
    Painted: GAME | BIT.jitter | BIT.noise | BIT.corners | BIT.bevel | BIT.ramp,
    "Painted + filter": GAME | BIT.jitter | BIT.noise | BIT.corners | BIT.bevel | BIT.ramp | BIT.kuwahara,
    "Painted + ink": GAME | BIT.jitter | BIT.noise | BIT.corners | BIT.bevel | BIT.ramp | BIT.ink,
  };
  const state = {
    right: PRESETS.Painted,
    split: 0.5, // share of the width, or false
    sun: 215, sunUp: 38, radius: 4,
    cam: { yaw: 22, pitch: 24, dist: 6.4, target: [0, 0.8, -0.1] },
  };
  const VIEWS = {
    Diorama: { yaw: 22, pitch: 24, dist: 6.4, target: [0, 0.8, -0.1] },
    Knight: { yaw: -35, pitch: 8, dist: 3.1, target: [-0.74, 0.98, -0.24] },
    Barbarian: { yaw: 35, pitch: 8, dist: 3.1, target: [0.86, 0.98, -0.4] },
    Hoplite: { yaw: 4, pitch: 8, dist: 3.1, target: [0.1, 0.98, 0.44] },
    Faces: { yaw: 70, pitch: 4, dist: 0.95, target: [0.86, 1.62, -0.4] },
    "Wall damage": { yaw: -22, pitch: 10, dist: 1.9, target: [-1.5, 2.05, 0.9] },
    Gate: { yaw: 0, pitch: 10, dist: 3.2, target: [0.12, 1.15, 1.0] },
    "Floor & sword": { yaw: 12, pitch: 50, dist: 1.6, target: [0.1, 0.0, -1.1] },
  };

  // ---------------------------------------------------------------------
  // Drawing
  let pending = false;
  const redraw = () => { if (!pending) { pending = true; requestAnimationFrame(draw); } };
  function sunDir() {
    const a = (state.sun * Math.PI) / 180, e = (state.sunUp * Math.PI) / 180;
    return norm([Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]);
  }
  function setFaces(u) {
    const flat = (k) => new Float32Array(FACES.flatMap((f) => f[k]));
    gl.uniform3fv(u.uN, flat(0)); gl.uniform3fv(u.uT, flat(1)); gl.uniform3fv(u.uB, flat(2));
  }
  function draw() {
    pending = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ensureTargets(w, h);
    const L = sunDir();
    // the sun's view over the diorama (its half-diagonal ~3.2 m)
    const sunView = lookAt([L[0] * 8, L[1] * 8, L[2] * 8], [0, 0.6, 0], Math.abs(L[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0]);
    const sunVP = mul(ortho(-3.3, 3.3, -3.3, 3.3, 0.5, 16), sunView);
    const c = state.cam, yaw = (c.yaw * Math.PI) / 180, pitch = (c.pitch * Math.PI) / 180;
    const eye = [c.target[0] + Math.sin(yaw) * Math.cos(pitch) * -c.dist, c.target[1] + Math.sin(pitch) * c.dist, c.target[2] - Math.cos(yaw) * Math.cos(pitch) * c.dist];
    const near = Math.max(0.03, c.dist * 0.05), far = c.dist + 12;
    const vp = mul(perspective((40 * Math.PI) / 180, w / h, near, far), lookAt(eye, c.target, [0, 1, 0]));
    const split = state.split === false ? -1 : Math.round(state.split * w);
    const left = GAME;

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    // the shadow pass (only the shadow test's own resolution matters)
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depthProg.p);
    gl.uniformMatrix4fv(depthProg.u.uViewProj, false, sunVP);
    gl.uniform3fv(depthProg.u.uOrigin, ORIGIN);
    setFaces(depthProg.u);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, meshed.faces);
    // the scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.ms);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.105, 0.105, 0.115, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(scene.p);
    const u = scene.u;
    gl.uniformMatrix4fv(u.uViewProj, false, vp);
    gl.uniform3fv(u.uOrigin, ORIGIN);
    setFaces(u);
    gl.uniform1i(u.uFlagsL, left);
    gl.uniform1i(u.uFlagsR, state.right);
    gl.uniform1f(u.uSplit, split);
    gl.uniform3fv(u.uSun, L);
    gl.uniformMatrix4fv(u.uShadowVP, false, sunVP);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.uniform1i(u.uShadow, 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, meshed.faces);
    gl.bindVertexArray(null);
    // resolve
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.res);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    // the screen pass
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, w, h);
    gl.useProgram(post.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, targets.cTex); gl.uniform1i(post.u.uColor, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, targets.dTex); gl.uniform1i(post.u.uDepth, 1);
    gl.uniform1i(post.u.uFlagsL, left);
    gl.uniform1i(post.u.uFlagsR, state.right);
    gl.uniform1f(post.u.uSplit, split);
    gl.uniform1i(post.u.uRadius, Math.round(state.radius * dpr));
    gl.uniform2f(post.u.uNearFar, near, far);
    gl.uniform1f(post.u.uLine, Math.max(1, dpr));
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    // labels
    const tag = document.getElementById("tag"), tagR = document.getElementById("tagR");
    const name = Object.keys(PRESETS).find((k) => PRESETS[k] === state.right) || "Custom";
    if (state.split === false) { tag.textContent = name; tagR.textContent = ""; }
    else { tag.textContent = "Game today"; tagR.textContent = name; tagR.style.left = `calc(${state.split * 100}% + 10px)`; }
  }

  // ---------------------------------------------------------------------
  // Controls
  const pointers = new Map();
  let mode = null, last = null, pinch = null;
  const rect = () => canvas.getBoundingClientRect();
  const nearSplit = (e) => state.split !== false && Math.abs(e.clientX - rect().left - state.split * rect().width) < 8;
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { mode = "pinch"; const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
    mode = nearSplit(e) ? "split" : e.button === 2 || e.shiftKey || e.button === 1 ? "pan" : "orbit";
    last = [e.clientX, e.clientY];
    canvas.style.cursor = mode === "split" ? "ew-resize" : "grabbing";
  });
  function pan(dx, dy) {
    const c = state.cam, yaw = (c.yaw * Math.PI) / 180, pitch = (c.pitch * Math.PI) / 180;
    const k = (c.dist * 0.8) / rect().height;
    const right = [Math.cos(yaw), 0, Math.sin(yaw)];
    const up = [-Math.sin(yaw) * -Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * -Math.sin(pitch)];
    for (let i = 0; i < 3; i++) c.target[i] += -right[i] * dx * k + up[i] * dy * k;
  }
  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) { canvas.style.cursor = nearSplit(e) ? "ew-resize" : "grab"; return; }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (mode === "pinch" && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      state.cam.dist = Math.max(0.4, Math.min(12, (state.cam.dist * pinch.d) / Math.max(d, 1)));
      pan(mid[0] - pinch.mid[0], mid[1] - pinch.mid[1]);
      pinch = { d, mid };
      redraw();
      return;
    }
    if (!last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    last = [e.clientX, e.clientY];
    if (mode === "split") state.split = Math.max(0.02, Math.min(0.98, (e.clientX - rect().left) / rect().width));
    else if (mode === "pan") pan(dx, dy);
    else { state.cam.yaw += dx * 0.35; state.cam.pitch = Math.max(-10, Math.min(88, state.cam.pitch + dy * 0.3)); }
    redraw();
  });
  const up = (e) => { pointers.delete(e.pointerId); if (pointers.size === 0) { mode = null; last = null; canvas.style.cursor = "grab"; } };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); state.cam.dist = Math.max(0.4, Math.min(12, state.cam.dist * Math.exp(e.deltaY * 0.0012))); redraw(); }, { passive: false });
  window.addEventListener("resize", redraw);

  // the side panel
  const TOGGLES = [
    ["jitter", "Colour jitter", "Each voxel's tone and hue nudged a little; each stone and plank its own tone. Free: a hash in the shader."],
    ["noise", "Material noise", "World-space noise per material: mottled earth and stone, brushed steel, timber grain, rust and verdigris, hair streaks. A few noise lookups per pixel."],
    ["corners", "Corner AO", "Soft shading where voxels meet, from each face's four corners. Worked out when the mesh is built, free to draw."],
    ["bevel", "Soft edges", "Each outer voxel edge rounded in the lighting only, so blocks read as hewn, not boxed. Free."],
    ["ramp", "Painted light", "A softer terminator, warm light and cool shadow, a warm band where they meet. Free."],
    ["kuwahara", "Painterly filter", "A screen pass (generalised Kuwahara) that flattens texture into brush-like patches. The one costly option: ~1 to 3 ms a frame on a laptop GPU at 1080p."],
    ["ink", "Ink outlines", "Dark lines where the depth jumps. A cheap screen pass."],
    ["smooth", "Game: smooth normals & blob AO", "What the game does today on bodies (render.js)."],
    ["shadows", "Game: sun shadows", "A shadow map, as the game has."],
  ];
  const togglesEl = document.getElementById("toggles"), presetsEl = document.getElementById("presets"), viewsEl = document.getElementById("views");
  const boxes = {};
  for (const [k, label, note] of TOGGLES) {
    const l = document.createElement("label");
    l.className = "t";
    l.innerHTML = `<input type="checkbox"><span></span><small></small>`;
    l.querySelector("span").textContent = label;
    l.querySelector("small").textContent = note;
    const box = l.querySelector("input");
    box.addEventListener("change", () => { state.right = box.checked ? state.right | BIT[k] : state.right & ~BIT[k]; sync(); redraw(); });
    boxes[k] = box;
    togglesEl.appendChild(l);
  }
  for (const name of Object.keys(PRESETS)) {
    const b = document.createElement("button");
    b.textContent = name;
    b.addEventListener("click", () => { state.right = PRESETS[name]; sync(); redraw(); });
    presetsEl.appendChild(b);
  }
  for (const name of Object.keys(VIEWS)) {
    const b = document.createElement("button");
    b.textContent = name;
    b.addEventListener("click", () => { setView(name); });
    viewsEl.appendChild(b);
  }
  function setView(v) {
    const view = typeof v === "string" ? VIEWS[v] : v;
    Object.assign(state.cam, JSON.parse(JSON.stringify({ ...state.cam, ...view })));
    redraw();
  }
  const splitBox = document.getElementById("split");
  splitBox.addEventListener("change", () => { state.split = splitBox.checked ? 0.5 : false; redraw(); });
  for (const id of ["sun", "sunUp", "radius"]) {
    const el = document.getElementById(id);
    el.addEventListener("input", () => { state[id] = Number(el.value); redraw(); });
  }
  function sync() {
    for (const [k] of TOGGLES) boxes[k].checked = (state.right & BIT[k]) !== 0;
    for (const b of presetsEl.children) b.classList.toggle("on", PRESETS[b.textContent] === state.right);
    splitBox.checked = state.split !== false;
  }
  document.getElementById("stats").textContent = `${meshed.faces.toLocaleString()} voxel faces drawn, built in ${buildMs} ms.`;
  sync();
  draw();

  window.Dio = {
    state,
    BIT,
    PRESETS,
    set(flags) { state.right = typeof flags === "string" ? PRESETS[flags] : flags; sync(); draw(); },
    view(v) { setView(v); draw(); },
    split(x) { state.split = x; sync(); draw(); },
    sun(turn, height) { state.sun = turn; if (height !== undefined) state.sunUp = height; draw(); },
    draw,
  };
})();
