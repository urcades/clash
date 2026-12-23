// (Prototype) Bodies drawn by a shader. A body's voxels, all its layers
// together (skin and flesh, armour, clothes, hair), lie in one small 3D
// texture in its rest pose (about 40 × 90 × 25 cells). It is drawn as
// a few hundred boxes, and a box's fragment shader steps its ray through
// the texture to the voxel it meets: no mesh, so a wound is a few texels
// sent, not a body rebuilt.
//
// The joints bend as the cubes' do. Render's vertex shader puts a voxel at
// the blend of two bones by its weight, and the weight has only a few
// steps (its distance from the joint in voxels), so the voxels of a body
// fall into about 100 groups that move as one, each drawn in its own boxes
// by that same blend of matrices. Every voxel lies exactly where its cube would.
//
// A voxel's colour, smooth normal, creases, bruise and sore red, which
// Voxels.exposed works out on the page, are worked out here on the
// graphics card, once, for the cells round a change (`bake`), into two more
// textures of the same size.
//
//   Limbs.volume(sets, origins, skin, rest, palette, saves) → a volume (sets:
//     the body's voxel sets, the flesh's first; saves: how finely its boxes
//     are cut, `split`'s)
//   Limbs.set(vol, part, x, y, z, voxel or null, paint): one voxel as it is
//     now ({ tissue, state, mark, rgb }), paint its blood (Paint's level |
//     look << 2)
//   Limbs.show(r, id, vol): draws `vol` as body `id` (Render's), in place of
//     cubes; Limbs.flush(r, vol) sends what `set` changed
// The rest is called by Render.draw: `frame` (the poses), `cast` (a shadow),
// `march` (the view: which voxel each pixel sees, and its depth), `depth`
// and `shade` (into the scene, lit by the voxels' own fragment shader).
window.Limbs = (() => {
  "use strict";
  const GROUPS = 128, TEXELS = 7; // a group's matrix (3 rows), its inverse (3), its part's origin and part
  const REACH = 4; // cells: how far a change reaches (Voxels' sore red, 3, past an open face)
  const UNIT = { depth: 9, raw: 11, a: 12, b: 13, id: 14, pose: 15 };
  const NONE = 0xffffffff;

  // ---- a body's cells ----
  function volume(sets, origins, skin, rest, palette, saves = SAVES) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of sets) for (const v of s.voxels.values()) {
      const o = origins[v.part], p = [v.x + o[0], v.y + o[1], v.z + o[2]];
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    }
    const size = lo.map((v, k) => hi[k] - v + 1), n = size[0] * size[1] * size[2];
    if (size[0] > 128 || size[1] > 128 || size[2] > 64) throw new Error(`a body of ${size} cells is too big`);
    const vol = { lo, size, origins, rest, palette, raw: new Uint8Array(4 * n), own: new Uint8Array(4 * n), groups: [], boxes: null, cut: false, dirty: null, tex: null, cells: 0, version: 0 };
    const index = new Map();
    for (const s of sets) {
      const w = window.Voxels.weights(s, origins, skin);
      let i = 0;
      for (const v of s.voxels.values()) {
        const b1 = w.bone[i], q = Math.round(w.w[i] * 255), b2 = q ? w.bone2[i] : b1;
        i++;
        const key = (b1 * 64 + b2) * 256 + q;
        let g = index.get(key);
        if (g === undefined) {
          g = vol.groups.length;
          if (g >= GROUPS) throw new Error("a body of more than 128 groups");
          index.set(key, g);
          vol.groups.push({ b1, b2, w: q / 255, part: v.part });
        }
        const o = origins[v.part], p = [v.x + o[0] - lo[0], v.y + o[1] - lo[1], v.z + o[2] - lo[2]];
        const c = p[0] + size[0] * (p[1] + size[1] * p[2]);
        if (!vol.raw[4 * c]) vol.cells++;
        write(vol, c, v, g + 1, 0);
      }
    }
    vol.seen = new Uint8Array(n);
    vol.boxes = [];
    vol.saves = saves;
    cover(vol, [0, 0, 0], size);
    vol.dirty = [0, 0, 0, size[0], size[1], size[2]];
    return vol;
  }
  // Boxes for the cells of lo .. hi that can be seen and have none yet: those
  // with an open face, and those against another group near the surface,
  // which a joint can open. (What lies deeper is drawn in none, till a wound
  // lays it open.)
  function cover(vol, lo, hi) {
    const { size, raw, seen } = vol, lists = new Map();
    const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2] ? -1 : x + size[0] * (y + size[1] * z));
    const full = (c) => c >= 0 && raw[4 * c] !== 0;
    for (let z = lo[2]; z < hi[2]; z++) for (let y = lo[1]; y < hi[1]; y++) for (let x = lo[0]; x < hi[0]; x++) {
      const c = at(x, y, z);
      if (seen[c] || !full(c)) continue;
      const g = raw[4 * c + 2];
      let open = false, edge = false;
      for (const [i, j, k] of N6) {
        const e = at(x + i, y + j, z + k);
        if (!full(e)) open = true; else if (raw[4 * e + 2] !== g) edge = true;
      }
      if (!open && edge) for (let k = -2; k <= 2 && !open; k++) for (let j = -2; j <= 2 && !open; j++) for (let i = -2; i <= 2 && !open; i++) open = !full(at(x + i, y + j, z + k));
      if (!open) continue;
      seen[c] = 1;
      if (!lists.has(g)) lists.set(g, []);
      lists.get(g).push([x, y, z]);
    }
    for (const [g, list] of lists) for (const b of split(list, vol.saves)) vol.boxes.push(...b.lo, g - 1, ...b.hi, 0);
  }
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // The boxes a group's cells are drawn in. Every pixel of a box steps its
  // ray, met or not, and the layers of a joint are thin bent sheets, mostly
  // air in one box: so a box is cut in two where that leaves the least
  // surface, while that is less by `saves` or more (below 0: cut finer than
  // pays in surface alone; it still leaves less air).
  const SAVES = -8, surface = (b) => { const [x, y, z] = b.hi.map((h, k) => h - b.lo[k]); return x * y + y * z + z * x; };
  function split(cells, saves) {
    const around = (list) => { const b = { lo: [255, 255, 255], hi: [0, 0, 0] }; for (const p of list) for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], p[k]); b.hi[k] = Math.max(b.hi[k], p[k] + 1); } return b; };
    const all = around(cells), whole = surface(all);
    let best = whole - saves, cut = null;
    for (let k = 0; k < 3; k++) {
      // each layer's own bounds, joined from either end
      const n = all.hi[k] - all.lo[k], layers = Array.from({ length: n }, () => ({ lo: [255, 255, 255], hi: [0, 0, 0] }));
      for (const p of cells) { const b = layers[p[k] - all.lo[k]]; for (let j = 0; j < 3; j++) { b.lo[j] = Math.min(b.lo[j], p[j]); b.hi[j] = Math.max(b.hi[j], p[j] + 1); } }
      const run = (list) => { const b = { lo: [255, 255, 255], hi: [0, 0, 0] }; return list.map((l) => { for (let j = 0; j < 3; j++) { b.lo[j] = Math.min(b.lo[j], l.lo[j]); b.hi[j] = Math.max(b.hi[j], l.hi[j]); } return surface(b); }); };
      const left = run(layers), right = run(layers.slice().reverse()).reverse();
      for (let i = 1; i < n; i++) if (left[i - 1] + right[i] < best) { best = left[i - 1] + right[i]; cut = [k, all.lo[k] + i]; }
    }
    if (!cut) return [all];
    return [...split(cells.filter((p) => p[cut[0]] < cut[1]), saves), ...split(cells.filter((p) => p[cut[0]] >= cut[1]), saves)];
  }
  // cell c's texel: its tissue + 1, state and whether it has its own colour; its mark; its group + 1; its part and paint
  function write(vol, c, v, group, paint) {
    const r = vol.raw, o = vol.own;
    r[4 * c] = (v.tissue + 1) | (v.state << 5) | (v.rgb ? 128 : 0);
    r[4 * c + 1] = v.mark || 0;
    r[4 * c + 2] = group;
    r[4 * c + 3] = v.part | (paint << 4);
    if (v.rgb) for (let k = 0; k < 3; k++) o[4 * c + k] = v.rgb[k];
  }
  function set(vol, part, x, y, z, v, paint = 0) {
    const o = vol.origins[part], s = vol.size, p = [x + o[0] - vol.lo[0], y + o[1] - vol.lo[1], z + o[2] - vol.lo[2]];
    if (p.some((q, k) => q < 0 || q >= s[k])) return;
    const c = p[0] + s[0] * (p[1] + s[1] * p[2]), group = vol.raw[4 * c + 2];
    if (!group) return;
    if (v) write(vol, c, v, group, paint);
    else { vol.raw[4 * c] = 0; vol.cut = true; }
    if (v && v.state) vol.cut = true;
    const d = vol.dirty || (vol.dirty = [255, 255, 255, 0, 0, 0]);
    for (let k = 0; k < 3; k++) { d[k] = Math.min(d[k], p[k]); d[k + 3] = Math.max(d[k + 3], p[k] + 1); }
  }

  // ---- the shaders ----
  const vec = (v) => `vec3(${v.map((x) => Number(x).toFixed(1)).join(", ")})`;
  const list = (type, a) => `${type}[${a.length}](${a.join(", ")})`;
  const num = (x) => Number(x).toFixed(4);
  // cell p's texel (0 outside), and what is read of it
  const CELL = `uniform highp usampler3D uRaw;
uvec4 rawAt(ivec3 p) {
  return any(lessThan(p, ivec3(0))) || any(greaterThanEqual(p, textureSize(uRaw, 0))) ? uvec4(0u) : texelFetch(uRaw, p, 0);
}
ivec3 dentStep(uint code) {
  if (code < 1u || code > 26u) return ivec3(0);
  int v = code <= 13u ? int(code) - 1 : int(code);
  return ivec3(v % 3 - 1, (v / 3) % 3 - 1, v / 9 - 1);
}
`;
  const SCREEN_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

  // One layer of a body's cells, as Voxels.exposed shades them: a: the
  // colour and the creases (ao); b: the smooth normal, and whether the cube
  // is moved off its cell (128 skin over crushed tissue, 255 a dent)
  const bakeFs = () => {
    const V = window.Voxels, S = V.SHADE, P = window.Paint;
    return `#version 300 es
precision highp float;
precision highp int;
${CELL}uniform highp sampler3D uOwn;
uniform vec3 uPalette[19];
uniform int uLayer;
uniform bool uCut; // whether anything of the body is cut or crushed
layout(location = 0) out vec4 outA;
layout(location = 1) out vec4 outB;
const ivec3 N6[6] = ivec3[6](ivec3(1, 0, 0), ivec3(-1, 0, 0), ivec3(0, 1, 0), ivec3(0, -1, 0), ivec3(0, 0, 1), ivec3(0, 0, -1));
const vec3 BRUISE[3] = ${list("vec3", S.BRUISE.map(vec))};
const float BRUISE_MIX[3] = ${list("float", S.BRUISE_MIX.map(num))};
const float SORE_MIX[3] = ${list("float", S.SORE_MIX.map(num))};
const vec3 LOOKS[4] = ${list("vec3", P.LOOKS.map(vec))};
const float LEVELS[4] = ${list("float", P.LEVELS.map(num))};
vec3 rounded(vec3 x) { return floor(x + 0.5); }
bool openAt(ivec3 p) {
  for (int f = 0; f < 6; f++) if (rawAt(p + N6[f]).r == 0u) return true;
  return false;
}
void main() {
  ivec3 p = ivec3(ivec2(gl_FragCoord.xy), uLayer);
  uvec4 v = rawAt(p);
  if (v.r == 0u) { outA = vec4(0.0); outB = vec4(0.0); return; }
  int tissue = int(v.r & 31u) - 1;
  uint state = (v.r >> 5) & 3u, part = v.a & 15u, paint = v.a >> 4;
  bool own = (v.r & 128u) != 0u, open = openAt(p), crushed = state == 1u;
  // the normal, away from what is solid round it; the creases, how much is
  // empty on its outer side. A cell no face of which is open shows only
  // where a joint opens: shaded as its own part's surface, and skin.
  ivec3 sum = ivec3(0);
  bool solid[125];
  int k = 0;
  for (int z = -2; z <= 2; z++) for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    uvec4 q = rawAt(p + ivec3(x, y, z));
    bool on = q.r != 0u && (open || (q.a & 15u) == part);
    solid[k++] = on;
    if (on) sum -= ivec3(x, y, z);
  }
  vec3 n = sum == ivec3(0) ? vec3(0.0) : normalize(vec3(sum));
  float cells = 0.0, empty = 0.0;
  k = 0;
  for (int z = -2; z <= 2; z++) for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    bool on = solid[k++];
    if (sum == ivec3(0) ? (x != 0 || y != 0 || z != 0) : dot(vec3(x, y, z), n) > 1e-5) { cells += 1.0; if (!on) empty += 1.0; }
  }
  float ao = 0.3 + 0.7 * (cells == 0.0 ? 1.0 : empty / cells);
  bool skin = tissue == 0 && !own, soft = !own && !crushed && open && (tissue == 0 || tissue == 1);
  vec3 c = own ? texelFetch(uOwn, p, 0).rgb * 255.0 : uPalette[open ? tissue : 0];
  if (soft && (v.g & ${V.SCAR}u) != 0u) c = ${vec(V.SCAR_RGB)};
  uint bruise = soft ? v.g & ${~V.SCAR & 255}u : 0u;
  if (bruise >= 1u && bruise <= 3u) c = mix(c, BRUISE[bruise - 1u], BRUISE_MIX[bruise - 1u]);
  bool over = false;
  if (uCut && open) {
    if (tissue == 0) {
      // sore by a cut face: flesh laid open within three cells
      int near = 4;
      for (int z = -3; z <= 3; z++) for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
        int d = max(abs(x), max(abs(y), abs(z)));
        if (d == 0 || d >= near) continue;
        ivec3 q = p + ivec3(x, y, z);
        uvec4 e = rawAt(q);
        if (e.r == 0u || (e.r & 128u) != 0u) continue;
        int t = int(e.r & 31u) - 1;
        if (t == 0 || ((t == ${V.EYE_LEFT} || t == ${V.EYE_RIGHT}) && ((e.r >> 5) & 3u) != 1u)) continue;
        if (openAt(q)) near = d;
      }
      if (near < 4) c = mix(c, ${vec(S.SORE)}, SORE_MIX[near - 1]);
    }
    if (skin && !crushed && sum != ivec3(0)) {
      float best = -2.0;
      ivec3 in1 = ivec3(0);
      for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0 && z == 0) continue;
        float cosine = -dot(normalize(vec3(x, y, z)), n);
        if (cosine > best) { best = cosine; in1 = ivec3(x, y, z); }
      }
      over = ((rawAt(p + in1).r >> 5) & 3u) == 1u;
    }
  }
  c = rounded(c);
  if (crushed) c = floor(c * 0.5);
  else if (state == 2u) c = rounded(mix(c, ${vec(S.CHAR)}, ${num(S.CHAR_MIX)}));
  else if (over) c = rounded(c * ${num(S.OVER_DARK)});
  if ((paint & 3u) != 0u) c = rounded(mix(c, LOOKS[paint >> 2], LEVELS[paint & 3u]));
  outA = vec4(c / 255.0, ao);
  outB = vec4(n * 0.5 + 0.5, crushed && dentStep(v.g) != ivec3(0) ? 1.0 : over ? 0.502 : 0.0);
}`;
  };

  const POSE = `uniform highp sampler2D uPose;
uniform int uSlot; // the body's row of it
mat4 poseAt(int g, int o) {
  return transpose(mat4(texelFetch(uPose, ivec2(g * ${TEXELS} + o, uSlot), 0), texelFetch(uPose, ivec2(g * ${TEXELS} + o + 1, uSlot), 0), texelFetch(uPose, ivec2(g * ${TEXELS} + o + 2, uSlot), 0), vec4(0.0, 0.0, 0.0, 1.0)));
}
`;
  // A group's box, its far faces drawn (so it is drawn from inside it too),
  // and the ray to them in the body's own cells
  const MARCH_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aCorner;
layout(location = 1) in uvec4 aLo; // its least cell, and its group
layout(location = 2) in uvec4 aHi;
uniform mat4 uViewProj;
uniform vec4 uFrom; // where the rays start (w 1), or the way back along them (w 0: the sun's)
${POSE}out vec3 vAt;
out vec3 vDir;
flat out ivec3 vLo;
flat out ivec3 vHi;
flat out uint vGroup;
flat out vec4 vDepthZ;
flat out vec4 vDepthW;
void main() {
  mat4 m = poseAt(int(aLo.w), 0), back = poseAt(int(aLo.w), 3), all = transpose(uViewProj * m);
  vLo = ivec3(aLo.xyz);
  vHi = ivec3(aHi.xyz);
  vGroup = aLo.w + 1u;
  vAt = mix(vec3(vLo), vec3(vHi), aCorner + 0.5);
  vDir = vAt * uFrom.w - (back * uFrom).xyz;
  vDepthZ = all[2];
  vDepthW = all[3];
  gl_Position = vec4(vAt, 1.0) * all;
}`;
  // \`view\`: writes which voxel each pixel sees; else only its depth (a shadow)
  const marchFs = (view) => `#version 300 es
precision highp float;
precision highp int;
${CELL}uniform highp sampler3D uB;
uniform float uFromW;
uniform uint uHide;
uniform float uPush; // cells: a shadow's depth is taken this much further along
uniform uint uSlotBits;
in vec3 vAt;
in vec3 vDir;
flat in ivec3 vLo;
flat in ivec3 vHi;
flat in uint vGroup;
flat in vec4 vDepthZ;
flat in vec4 vDepthW;
${view ? "layout(location = 0) out highp uint outId;" : ""}
void main() {
  vec3 d = vDir, pace = 1.0 / mix(d, vec3(1e-9), lessThan(abs(d), vec3(1e-9)));
  ivec3 way = ivec3(sign(pace));
  bvec3 up = greaterThan(pace, vec3(0.0));
  vec3 enter = (mix(vec3(vHi), vec3(vLo), up) - vAt) * pace;
  float t = max(enter.x, max(enter.y, enter.z));
  int axis = t == enter.x ? 0 : t == enter.y ? 1 : 2;
  if (uFromW > 0.5) t = max(t, -0.9999);
  if (t > 0.0) discard;
  ivec3 c = clamp(ivec3(floor(vAt + d * t)), vLo, vHi - 1);
  if (t == enter[axis]) c[axis] = up[axis] ? vLo[axis] : vHi[axis] - 1;
  vec3 next = (vec3(c) + mix(vec3(0.0), vec3(1.0), up) - vAt) * pace, each = abs(pace);
  for (int i = 0; i < 160; i++) {
    uvec4 v = texelFetch(uRaw, c, 0);
    if (v.b == vGroup && v.r != 0u && ((uHide >> (v.a & 15u)) & 1u) == 0u) {
      float at = t;
      int face = axis;
      bool met = true;
      vec4 b = texelFetch(uB, c, 0);
      if (b.a > 0.0) {
        // a dent: the cube moved off its cell, the part of it still within
        vec3 off = b.a > 0.9 ? floor(5.0 * normalize(vec3(dentStep(v.g))) + 0.5) / 16.0 : floor(-3.0 * (b.xyz * 2.0 - 1.0) + 0.5) / 16.0;
        vec3 lo = vec3(c) + max(off, 0.0), hi = vec3(c) + 1.0 + min(off, 0.0);
        vec3 t0 = (mix(hi, lo, up) - vAt) * pace, t1 = (mix(lo, hi, up) - vAt) * pace;
        float a = max(t0.x, max(t0.y, t0.z));
        met = a <= min(t1.x, min(t1.y, t1.z));
        if (a > at) { at = a; face = a == t0.x ? 0 : a == t0.y ? 1 : 2; }
      }
      if (met) {
        vec4 q = vec4(vAt + d * at + normalize(d) * uPush, 1.0);
        gl_FragDepth = clamp(dot(vDepthZ, q) / dot(vDepthW, q) * 0.5 + 0.5, 0.0, 1.0);
        ${view ? "outId = uint(c.x) | uint(c.y) << 7 | uint(c.z) << 14 | uint(face * 2 + (up[face] ? 1 : 0)) << 20 | uSlotBits << 23;" : ""}
        return;
      }
    }
    axis = next.x < next.y ? (next.x < next.z ? 0 : 2) : (next.y < next.z ? 1 : 2);
    t = next[axis];
    if (t > 0.0) discard;
    c[axis] += way[axis];
    next[axis] += each[axis];
    if (c[axis] < vLo[axis] || c[axis] >= vHi[axis]) discard;
  }
  discard;
}`;
  const DEPTH_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uDepth;
void main() {
  float z = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r;
  if (z >= 1.0) discard;
  gl_FragDepth = z;
}`;
  // The voxels' own fragment shader (Render's VOXEL_FS), what its vertex
  // shader handed it read here from the textures instead
  const shadeFs = (fs) => {
    const cut = (s, a, b) => { if (!s.includes(a)) throw new Error(`the voxel shader has no "${a}"`); return s.replace(a, b); };
    let s = fs;
    for (const [q, t, n] of [["in ", "vec3", "vNormal"], ["in ", "vec3", "vSmooth"], ["in ", "vec3", "vColor"], ["in ", "float", "vAo"], ["in highp ", "vec3", "vWorld"], ["in ", "vec3", "vCorner"], ["flat in ", "float", "vTint"], ["in ", "float", "vDepth"], ["flat in ", "vec3", "vCell"]]) {
      s = cut(s, `${q}${t} ${n};`, `${n === "vWorld" ? "highp " : ""}${t} ${n};`);
    }
    s = cut(s, "void main() {", `${POSE}uniform highp usampler2D uId;
uniform highp sampler2D uGDepth;
uniform highp usampler3D uRaw;
uniform highp sampler3D uA;
uniform highp sampler3D uB;
uniform highp mat4 uBack; // the view's inverse
void voxel();
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  highp uint id = texelFetch(uId, px, 0).r;
  if (id == ${NONE}u || int(id >> 23) != uSlot) discard;
  ivec3 c = ivec3(int(id & 127u), int((id >> 7) & 127u), int((id >> 14) & 63u));
  int face = int((id >> 20) & 7u), g = int(texelFetch(uRaw, c, 0).b) - 1;
  highp float z = texelFetch(uGDepth, px, 0).r;
  highp vec4 w = uBack * vec4(vec2(gl_FragCoord.xy) / vec2(textureSize(uGDepth, 0)) * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  highp mat4 m = poseAt(g, 0), back = poseAt(g, 3);
  vec4 a = texelFetch(uA, c, 0), b = texelFetch(uB, c, 0);
  vec4 o = texelFetch(uPose, ivec2(g * ${TEXELS} + 6, uSlot), 0);
  vec3 n = vec3(0.0);
  n[face / 2] = (face & 1) == 1 ? -1.0 : 1.0;
  vWorld = w.xyz / w.w;
  vNormal = mat3(m) * n;
  vSmooth = b.xyz == vec3(0.0) || length(b.xyz - 0.5) < 0.1 ? vec3(0.0) : mat3(m) * normalize(b.xyz * 2.0 - 1.0) * length(vec3(m[0]));
  vSmooth = vSmooth == vec3(0.0) ? vSmooth : normalize(vSmooth);
  vColor = a.rgb;
  vAo = a.a;
  vCorner = clamp((back * vec4(vWorld, 1.0)).xyz - vec3(c) - 0.5, -0.5, 0.5);
  vCell = vec3(c) + o.xyz;
  vTint = 0.0;
  vDepth = 1.0;
  gl_FragDepth = z;
  voxel();
}
void voxel() {`);
    return s;
  };

  // ---- the programs and the textures ----
  function kit(r) {
    if (r.limbs) return r.limbs;
    const gl = r.gl, link = (vs, fs, names, name) => {
      const p = r.linkProgram(vs, fs, name);
      if (!p) throw new Error(`limbs: the ${name} shader failed`);
      const u = { prog: p };
      for (const n of names) u[n] = gl.getUniformLocation(p, n);
      return u;
    };
    const march = ["uViewProj", "uFrom", "uPose", "uSlot", "uRaw", "uB", "uFromW", "uHide", "uPush", "uSlotBits"];
    const fs = shadeFs(r.shaders.VOXEL_FS), shade = link(SCREEN_VS, fs, ["uPose", "uSlot", "uId", "uGDepth", "uRaw", "uA", "uB", "uBack", "uSnowCap", "uClear", "uTint"], "limbs' light");
    Object.assign(shade, r.litUniforms(shade.prog));
    const pose = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, pose);
    nearest(gl, gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return (r.limbs = {
      bake: link(SCREEN_VS, bakeFs(), ["uRaw", "uOwn", "uPalette", "uLayer", "uCut"], "limbs' bake"), bakeFb: gl.createFramebuffer(),
      view: link(MARCH_VS, marchFs(true), march, "limbs"), cast: link(MARCH_VS, marchFs(false), march, "limbs' shadow"),
      depth: link(SCREEN_VS, DEPTH_FS, ["uDepth"], "limbs' depth"), shade, pose, rows: 0, poses: null, none: gl.createVertexArray(),
      target: null, shown: [], stats: { bakes: 0, texels: 0 },
    });
  }
  function nearest(gl, target) {
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
  }
  const bind = (gl, unit, target, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); gl.activeTexture(gl.TEXTURE0); };

  function show(r, id, vol) {
    const gl = r.gl, K = kit(r);
    if (!vol.tex) {
      const make = (format) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D, t);
        gl.texStorage3D(gl.TEXTURE_3D, 1, format, vol.size[0], vol.size[1], vol.size[2]);
        nearest(gl, gl.TEXTURE_3D);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
        return t;
      };
      vol.tex = { raw: make(gl.RGBA8UI), own: make(gl.RGBA8), a: make(gl.RGBA8), b: make(gl.RGBA8) };
      gl.bindTexture(gl.TEXTURE_3D, null);
      vol.vao = gl.createVertexArray();
      vol.buf = gl.createBuffer();
      gl.bindVertexArray(vol.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.cubeBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, vol.buf);
      
      for (const [loc, at] of [[1, 0], [2, 4]]) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribIPointer(loc, 4, gl.UNSIGNED_BYTE, 8, at);
        gl.vertexAttribDivisor(loc, 1);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.cubeIdx);
      gl.bindVertexArray(null);
    }
    flush(r, vol);
    r.bodies.set(id, { vol, count: vol.cells });
    return K;
  }
  // what `set` changed, sent, and the cells round it shaded again
  function flush(r, vol) {
    const d = vol.dirty;
    if (!d) return;
    vol.dirty = null;
    vol.version++;
    const near = [0, 1, 2].map((k) => Math.max(0, d[k] - 2)), far = [0, 1, 2].map((k) => Math.min(vol.size[k], d[k + 3] + 2)), had = vol.boxes.length;
    if (vol.version > 1) cover(vol, near, far);
    if (vol.version === 1 || vol.boxes.length !== had) {
      r.gl.bindBuffer(r.gl.ARRAY_BUFFER, vol.buf);
      r.gl.bufferData(r.gl.ARRAY_BUFFER, new Uint8Array(vol.boxes), r.gl.DYNAMIC_DRAW);
    }
    const gl = r.gl, K = kit(r), [w, h] = vol.size;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, w);
    gl.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, h);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, d[0]);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, d[1]);
    gl.pixelStorei(gl.UNPACK_SKIP_IMAGES, d[2]);
    const part = [d[0], d[1], d[2], d[3] - d[0], d[4] - d[1], d[5] - d[2]];
    gl.bindTexture(gl.TEXTURE_3D, vol.tex.raw);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, ...part, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, vol.raw);
    if (vol.version === 1) {
      gl.bindTexture(gl.TEXTURE_3D, vol.tex.own);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, ...part, gl.RGBA, gl.UNSIGNED_BYTE, vol.own);
    }
    for (const k of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]) gl.pixelStorei(k, 0);
    gl.bindTexture(gl.TEXTURE_3D, null);
    const lo = [0, 1, 2].map((k) => Math.max(0, d[k] - REACH)), hi = [0, 1, 2].map((k) => Math.min(vol.size[k], d[k + 3] + REACH)), p = K.bake;
    gl.useProgram(p.prog);
    bind(gl, UNIT.raw, gl.TEXTURE_3D, vol.tex.raw);
    bind(gl, UNIT.a, gl.TEXTURE_3D, vol.tex.own);
    gl.uniform1i(p.uRaw, UNIT.raw);
    gl.uniform1i(p.uOwn, UNIT.a);
    gl.uniform1i(p.uCut, vol.cut ? 1 : 0);
    gl.uniform3fv(p.uPalette, vol.palette.flat());
    gl.bindFramebuffer(gl.FRAMEBUFFER, K.bakeFb);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(lo[0], lo[1], hi[0] - lo[0], hi[1] - lo[1]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(K.none);
    for (let z = lo[2]; z < hi[2]; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, vol.tex.a, 0, z);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, vol.tex.b, 0, z);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.uniform1i(p.uLayer, z);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    K.stats.bakes++;
    K.stats.texels += (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
  }

  // ---- a frame ----
  // Every shown body's groups posed, in one texture sent once
  function frame(r, f) {
    const list = [];
    for (const b of f.bodies) { const body = r.bodies.get(b.id); if (body && body.vol) list.push({ b, body }); }
    if (!list.length) { if (r.limbs) r.limbs.shown = list; return; }
    const gl = r.gl, K = kit(r), W = GROUPS * TEXELS, size = r.voxelSize;
    if (K.rows < list.length) {
      K.rows = Math.max(16, 2 * K.rows, list.length);
      K.poses = new Float32Array(4 * W * K.rows);
      gl.bindTexture(gl.TEXTURE_2D, K.pose);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, K.rows, 0, gl.RGBA, gl.FLOAT, null);
    }
    const out = K.poses, m = new Float64Array(12);
    list.forEach(({ b, body }, slot) => {
      body.slot = slot;
      const vol = body.vol, B = b.bones, rest = b.rest;
      vol.groups.forEach((G, g) => {
        const o1 = 16 * G.b1, o2 = 16 * G.b2, w = G.w, org = vol.origins[G.part], at = 4 * (W * slot + TEXELS * g);
        // from the volume (cell i filling i .. i + 1) into bone b1's frame
        // (m: × size), and b2's (moved by their rest places), blended
        const tx = (vol.lo[0] - org[0] - 0.5) * size, ty = (vol.lo[1] - org[1] - 0.5) * size, tz = (vol.lo[2] - org[2] - 0.5) * size;
        const sx = tx + rest[3 * G.b1] - rest[3 * G.b2], sy = ty + rest[3 * G.b1 + 1] - rest[3 * G.b2 + 1], sz = tz + rest[3 * G.b1 + 2] - rest[3 * G.b2 + 2];
        for (let i = 0; i < 3; i++) {
          for (let c = 0; c < 3; c++) m[4 * i + c] = (B[o1 + 4 * c + i] * (1 - w) + B[o2 + 4 * c + i] * w) * size;
          m[4 * i + 3] = (B[o1 + i] * tx + B[o1 + 4 + i] * ty + B[o1 + 8 + i] * tz + B[o1 + 12 + i]) * (1 - w)
            + (B[o2 + i] * sx + B[o2 + 4 + i] * sy + B[o2 + 8 + i] * sz + B[o2 + 12 + i]) * w;
        }
        for (let i = 0; i < 12; i++) out[at + i] = m[i];
        const a = m[0], b1 = m[1], c = m[2], d = m[4], e = m[5], f1 = m[6], g1 = m[8], h = m[9], k = m[10];
        const A = e * k - f1 * h, D = f1 * g1 - d * k, H = d * h - e * g1, det = 1 / (a * A + b1 * D + c * H);
        const inv = [A, c * h - b1 * k, b1 * f1 - c * e, D, a * k - c * g1, c * d - a * f1, H, b1 * g1 - a * h, a * e - b1 * d];
        for (let i = 0; i < 3; i++) {
          const x = inv[3 * i] * det, y = inv[3 * i + 1] * det, z = inv[3 * i + 2] * det;
          out[at + 12 + 4 * i] = x; out[at + 13 + 4 * i] = y; out[at + 14 + 4 * i] = z;
          out[at + 15 + 4 * i] = -(x * m[3] + y * m[7] + z * m[11]);
        }
        out[at + 24] = vol.lo[0] - org[0] + 37 * G.part; out[at + 25] = vol.lo[1] - org[1]; out[at + 26] = vol.lo[2] - org[2]; out[at + 27] = G.part;
      });
    });
    gl.bindTexture(gl.TEXTURE_2D, K.pose);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, list.length, gl.RGBA, gl.FLOAT, out);
    gl.bindTexture(gl.TEXTURE_2D, null);
    K.shown = list;
  }
  function boxes(r, p, b, body, viewProj, from, push, hide) {
    const gl = r.gl, vol = body.vol;
    let mask = 0;
    if (hide) for (const part of hide) if (part >= 0 && part < 16) mask |= 1 << part;
    gl.uniformMatrix4fv(p.uViewProj, false, viewProj);
    gl.uniform4fv(p.uFrom, from);
    gl.uniform1f(p.uFromW, from[3]);
    gl.uniform1i(p.uSlot, body.slot);
    gl.uniform1ui(p.uSlotBits, body.slot);
    gl.uniform1ui(p.uHide, mask >>> 0);
    gl.uniform1f(p.uPush, push);
    gl.uniform1i(p.uPose, UNIT.pose);
    gl.uniform1i(p.uRaw, UNIT.raw);
    gl.uniform1i(p.uB, UNIT.b);
    bind(gl, UNIT.raw, gl.TEXTURE_3D, vol.tex.raw);
    bind(gl, UNIT.b, gl.TEXTURE_3D, vol.tex.b);
    gl.bindVertexArray(vol.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, vol.boxes.length / 8);
  }
  // Body b's shadow into the map bound (the far faces drawn: the caller's
  // culling, off, is put back)
  function cast(r, b, body, viewProj, from) {
    const gl = r.gl, K = kit(r);
    gl.useProgram(K.cast.prog);
    bind(gl, UNIT.pose, gl.TEXTURE_2D, K.pose);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    boxes(r, K.cast, b, body, viewProj, from, 0.4, b.shadowHide || b.hide);
    gl.cullFace(gl.BACK);
    gl.disable(gl.CULL_FACE);
  }
  // The view: which voxel of which body each pixel sees, and its depth
  function march(r, viewProj, eye, outOfView) {
    const K = r.limbs;
    if (!K || !K.shown.length) return;
    const gl = r.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (!K.target || K.target.w !== w || K.target.h !== h) {
      if (K.target) { gl.deleteTexture(K.target.id); gl.deleteTexture(K.target.depth); gl.deleteFramebuffer(K.target.fb); }
      const make = (format) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        nearest(gl, gl.TEXTURE_2D);
        return t;
      };
      const T = (K.target = { w, h, id: make(gl.R32UI), depth: make(gl.DEPTH_COMPONENT24), fb: gl.createFramebuffer() });
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.id, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, T.depth, 0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, K.target.fb);
    gl.viewport(0, 0, w, h);
    gl.clearBufferuiv(gl.COLOR, 0, [NONE, 0, 0, 0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.useProgram(K.view.prog);
    bind(gl, UNIT.pose, gl.TEXTURE_2D, K.pose);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    const from = [eye[0], eye[1], eye[2], 1];
    for (const e of K.shown) {
      e.body.rect = outOfView(e.b.bound) ? null : rectOf(e.b, viewProj, w, h);
      if (e.body.rect) boxes(r, K.view, e.b, e.body, viewProj, from, 0, e.b.hide);
    }
    gl.cullFace(gl.BACK);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // The pixels body b can cover, from a ball round it: [x, y, w, h]
  function rectOf(b, vp, w, h) {
    const c = b.bound ? b.bound.centre : [b.bones[12], b.bones[13], b.bones[14]], R = b.bound ? b.bound.radius : 1.5;
    let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (let k = 0; k < 8; k++) {
      const p = [c[0] + (k & 1 ? R : -R), c[1] + (k & 2 ? R : -R), c[2] + (k & 4 ? R : -R)];
      const q = [0, 1, 3].map((i) => vp[i] * p[0] + vp[4 + i] * p[1] + vp[8 + i] * p[2] + vp[12 + i]);
      if (q[2] <= 0.01) return [0, 0, w, h];
      x0 = Math.min(x0, q[0] / q[2]); x1 = Math.max(x1, q[0] / q[2]); y0 = Math.min(y0, q[1] / q[2]); y1 = Math.max(y1, q[1] / q[2]);
    }
    const px = (v, n) => Math.max(0, Math.min(n, (v * 0.5 + 0.5) * n));
    const a = Math.floor(px(x0, w)), c0 = Math.floor(px(y0, h)), rw = Math.ceil(px(x1, w)) - a, rh = Math.ceil(px(y1, h)) - c0;
    return rw > 0 && rh > 0 ? [a, c0, rw, rh] : null;
  }
  const seen = (r) => (r.limbs ? r.limbs.shown.filter((e) => e.body.rect) : []);
  // their depth, into the scene's (before what is lit is drawn)
  function depth(r) {
    const list = seen(r);
    if (!list.length) return;
    const gl = r.gl, K = r.limbs, p = K.depth;
    gl.useProgram(p.prog);
    bind(gl, UNIT.depth, gl.TEXTURE_2D, K.target.depth);
    gl.uniform1i(p.uDepth, UNIT.depth);
    gl.bindVertexArray(K.none);
    gl.enable(gl.SCISSOR_TEST);
    for (const e of list) { gl.scissor(...e.body.rect); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.SCISSOR_TEST);
    bind(gl, UNIT.depth, gl.TEXTURE_2D, null);
  }
  // and lit, each pixel once
  function shade(r, invViewProj, setLit) {
    const list = seen(r);
    if (!list.length) return;
    const gl = r.gl, K = r.limbs, p = K.shade;
    gl.useProgram(p.prog);
    setLit(p);
    bind(gl, UNIT.depth, gl.TEXTURE_2D, K.target.depth);
    bind(gl, UNIT.id, gl.TEXTURE_2D, K.target.id);
    bind(gl, UNIT.pose, gl.TEXTURE_2D, K.pose);
    gl.uniform1i(p.uGDepth, UNIT.depth);
    gl.uniform1i(p.uId, UNIT.id);
    gl.uniform1i(p.uPose, UNIT.pose);
    gl.uniform1i(p.uRaw, UNIT.raw);
    gl.uniform1i(p.uA, UNIT.a);
    gl.uniform1i(p.uB, UNIT.b);
    gl.uniformMatrix4fv(p.uBack, false, invViewProj);
    gl.uniform4f(p.uClear, 0, 0, 0, 0);
    gl.bindVertexArray(K.none);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.SCISSOR_TEST);
    for (const e of list) {
      gl.uniform1i(p.uSlot, e.body.slot);
      gl.uniform1f(p.uSnowCap, e.b.snow > 0 ? Math.min(1, e.b.snow) : 0);
      bind(gl, UNIT.raw, gl.TEXTURE_3D, e.body.vol.tex.raw);
      bind(gl, UNIT.a, gl.TEXTURE_3D, e.body.vol.tex.a);
      bind(gl, UNIT.b, gl.TEXTURE_3D, e.body.vol.tex.b);
      gl.scissor(...e.body.rect);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.depthFunc(gl.LESS);
    bind(gl, UNIT.depth, gl.TEXTURE_2D, null);
  }
  function drop(r, vol) {
    if (!vol.tex) return;
    for (const t of Object.values(vol.tex)) r.gl.deleteTexture(t);
    r.gl.deleteBuffer(vol.buf);
    r.gl.deleteVertexArray(vol.vao);
    vol.tex = null;
  }
  return { volume, set, show, flush, drop, frame, cast, march, depth, shade };
})();
