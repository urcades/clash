// The tower greybox's far view (docs/superpowers/specs/2026-12-17-tower-
// greybox.md): what lies past the place's field, and the cloud deck. The
// place is 1.3 km across; past it the land of the locked coarse model
// (the diorama "The Tower, coarse", its "Sea to Sierra"): the ocean west,
// golden coastal hills, a farmed valley, a snowy range ~4.6 km high far
// inland east; and over all of it the cloud deck of the early climb,
// floors 21 to 40 (1.92 to 3.94 km up), heavy with small breaks.
//
// Two passes, each drawn by Render.draw when `frame.vista` is given:
//   Vista.far(V, gl, f): after the sky, before the place: the land and the
//     sea, with its own projection (5 m .. 400 km), then the depth cleared,
//     so the place (always nearer: it is inside the field) draws over it.
//     f: { view, proj, eye ([x, y, z] m), light (Sky.at's) }.
//   Vista.near(V, gl, f): after the place and the see-through things, over
//     the scene: the clouds marched along each pixel's ray up to what is
//     solid there (the scene's depth, texture unit f.depthUnit), and the
//     haze of the air by distance. f: { invViewProj, eye, light, depthUnit,
//     t (s), fb (the scene's framebuffer, bound again after), size ([w, h]) }.
//   Vista.create(opts) → V: { cover (0..1: the deck's cover; heavy by
//     default), clouds (false: none), div (the clouds marched at 1 / div of
//     the screen's size, 2 by default) }; its programs are made on the first
//     pass (Vista.far or near), on that gl.
//     (the Tower's world, 2026-12-18) opts.lift (m): the place stands this
//     high up the Tower (a floor of it, as Shellshock's yard): the land and
//     the clouds drawn as if the eye were that much higher; opts.drum
//     ({ r, below, above } m): the Tower's drum round that floor, drawn
//     from the land up to the top but for the floor's own band (from
//     `below` under the place's 0 to `above` over it).
//   Vista.DECK: [bottom, top] m, the deck's slab; Vista.weather(y) → the
//     conditions at height y m ({ tempC, windMs, pressure (kPa) }: the real
//     lapse rate from a 16 °C day at the foot, the wind rising with height).
window.Vista = (() => {
  const FLOOR = 96;
  const DECK = [20 * FLOOR, 41 * FLOOR]; // the slab the deck's clouds live in (m)
  const HEAVY = 0.72 - 0.84 * 0.42; // the diorama's "Early climb: heavy cover"

  // ---- the land (the diorama's heightAt / colourAt, Sea to Sierra, in its 4 m units) ----
  function hash(a, b, c, d) { let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 1274126177 + (d | 0) * 2246822519; h = (h ^ (h >>> 13)) * 1274126177; h = h ^ (h >>> 16); return (h >>> 0) / 4294967296; }
  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi, s, 1), b = hash(xi + 1, yi, s, 1), c = hash(xi, yi + 1, s, 1), d = hash(xi + 1, yi + 1, s, 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm2(x, y, s) { let t = 0, a = 0.5; for (let i = 0; i < 5; i++) { t += a * vnoise(x, y, s + i); x *= 2.03; y *= 2.03; a *= 0.5; } return t; }
  function heightAt(x, y) {
    const d = Math.hypot(x, y), flat = Math.min(1, Math.max(0, (d - 500) / 900));
    const hills = (fbm2(x / 3000, y / 3000, 5) - 0.45) * 90;
    let h = 0, water = false;
    const coast = -1300 + (fbm2(0, y / 2600, 6) - 0.5) * 1800 + (fbm2(x / 900, y / 900, 4) - 0.5) * 200;
    if (x < coast) water = true;
    else {
      const cx = x - coast;
      h = hills * 0.4;
      if (cx < 250) h += 20 + (cx / 250) * 30;
      const coastal = Math.max(0, 1 - Math.abs(x - 3500) / 3800);
      h += coastal * (fbm2(x / 1400, y / 1400, 12) * 190);
      const sierra = Math.max(0, x - 19000) / 9000;
      h += Math.min(1, sierra) * sierra * 700 * (0.6 + fbm2(x / 3000, y / 3000, 13) * 0.7) + (fbm2(x / 800, y / 800, 14) - 0.5) * sierra * 120;
      h = Math.min(h, 1150);
    }
    return { h: water ? -2 : Math.max(-1, h) * flat - 0.05, water };
  }
  function colourAt(x, y, h, water) {
    if (water) return [44, 74, 94];
    const d = Math.hypot(x, y);
    const forest = fbm2(x / 1800, y / 1800, 11) > 0.56;
    if (h > 650) return [236, 238, 242];
    if (h > 380) return [118, 112, 106];
    if (x < 8000 && !(d < 2200)) return forest ? [58, 72, 40] : [170, 150, 88];
    if (x > 19000 && h > 120) return forest ? [34, 56, 36] : [64, 86, 52];
    if (forest) return [42, 66, 38];
    if (d < 2200 || (x >= 8000 && x < 19500)) {
      const P = [[93, 122, 58], [122, 138, 68], [163, 154, 90], [79, 106, 51], [140, 128, 72], [110, 98, 60]];
      return P[Math.floor(hash(Math.floor(x / 70), Math.floor(y / 70), 3, 91) * P.length)];
    }
    return [74, 98, 52];
  }
  // the land's mesh (m): a fine grid 12 km across, and a coarse one out to
  // 240 km whose rows crowd toward the middle; what lies inside the field
  // (FIELD m round the middle) sunk under the place's own ground
  const FIELD = 640;
  function land() {
    const pos = [], col = [], ix = [];
    function grid(n, map, inner) {
      const base = pos.length / 3;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const x = map((i / (n - 1)) * 2 - 1), y = map((j / (n - 1)) * 2 - 1);
          const t = heightAt(x, y), wx = x * 4, wz = y * 4;
          const sunk = Math.abs(wx) < FIELD + 30 && Math.abs(wz) < FIELD + 30;
          const hole = !inner && Math.abs(x) < 3000 && Math.abs(y) < 3000; // the fine grid's (under it)
          pos.push(wx, (t.water ? -1.6 : t.h * 4) - (sunk ? 6 : 0) - (hole ? 30 : 0), wz);
          const c = colourAt(x, y, t.h, t.water);
          col.push(c[0], c[1], c[2], t.water ? 255 : 0);
        }
      }
      for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = base + j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    }
    grid(260, (u) => Math.sign(u) * Math.pow(Math.abs(u), 2.2) * 60000, false);
    grid(241, (u) => u * 3000, true);
    return { pos: new Float32Array(pos), col: new Uint8Array(col), ix: new Uint32Array(ix) };
  }

  // ---- shaders ----
  const LAND_VS = `#version 300 es
in vec3 aPos; in vec4 aCol;
uniform mat4 uVP; uniform vec3 uEye;
out vec3 vCol; out vec3 vWorld; flat out float vWater;
void main() { vCol = aCol.rgb; vWater = aCol.a; vWorld = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const LAND_FS = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vWorld; flat in float vWater;
uniform vec3 uEye, uSun, uKey, uSky, uHor, uZen;
out vec4 o;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;
  vec3 c = vCol;
  vec3 lit = c * (uKey * max(dot(n, uSun), 0.0) * 0.9 + uSky * 0.55);
  vec3 v = vWorld - uEye; float d = length(v);
  if (vWater > 0.5) {
    vec3 r = reflect(normalize(v), vec3(0, 1, 0));
    lit = mix(c * (0.35 + 0.4 * uSky), mix(uHor, uZen, 0.3), 0.35) + uKey * pow(max(dot(r, uSun), 0.0), 120.0) * 1.5;
  }
  // the air's haze, thinner the higher the eye and the land
  float hAvg = max(0.0, (uEye.y + vWorld.y) * 0.5);
  float fo = 1.0 - exp(-d * 0.0000125 * exp(-hAvg / 9600.0) * 3.0);
  o = vec4(mix(lit, uHor, clamp(fo, 0.0, 1.0)), 1.0);
}`;
  const FULL_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 q;
void main() { q = P[gl_VertexID]; gl_Position = vec4(q, 0.0, 1.0); }`;
  const CLOUD_FS = `#version 300 es
precision highp float;
in vec2 q;
uniform mat4 uIV; uniform vec3 uEye, uSun, uKey, uHor, uZen;
uniform sampler2D uDepth;
uniform float uCover, uTime, uY0, uY1, uLift, uDrum;
out vec4 o;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float dens(vec3 p, int oct) {
  vec3 q = (p + vec3(uTime * 6.0, 0.0, uTime * 2.0)) * vec3(1.0 / 6000.0, 1.0 / 2080.0, 1.0 / 6000.0) + vec3(11.3, 0.0, 4.7);
  float s = 0.0, a = 0.55;
  for (int i = 0; i < 4; i++) { if (i >= oct) break; s += a * n3(q); q *= 2.07; a *= 0.5; }
  float h = (p.y - uY0) / (uY1 - uY0);
  float prof = smoothstep(0.0, 0.22, h) * smoothstep(1.0, 0.5, h);
  return max(0.0, (s - uCover) * prof) * 3.2;
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = q * 0.5 + 0.5;
  vec4 a = uIV * vec4(q, -1.0, 1.0), b = uIV * vec4(q, 1.0, 1.0);
  vec3 ro = uEye + vec3(0.0, uLift, 0.0), rd = normalize(b.xyz / b.w - a.xyz / a.w); // (the Tower's world: the eye as high as the floor)
  float dz = texture(uDepth, uv).r, tS = 1e9;
  if (dz < 1.0) { vec4 w = uIV * vec4(q, dz * 2.0 - 1.0, 1.0); tS = length(w.xyz / w.w - uEye); }
  float jit = h2(gl_FragCoord.xy);
  vec3 acc = vec3(0.0); float T = 1.0;
  // the haze over what is solid: the place far off fades into the air
  float haze = 0.0;
  if (tS < 1e8) {
    float hAvg = max(0.0, ro.y + rd.y * tS * 0.5);
    haze = 1.0 - exp(-tS * 0.0000125 * exp(-hAvg / 9600.0) * 3.0);
  }
  float t0, t1;
  if (abs(rd.y) < 1e-4) { t0 = 0.0; t1 = (ro.y > uY0 && ro.y < uY1) ? 120000.0 : -1.0; }
  else { float ta = (uY0 - ro.y) / rd.y, tb = (uY1 - ro.y) / rd.y; t0 = max(min(ta, tb), 0.0); t1 = max(ta, tb); }
  // (the Tower's world) a floor inside the drum: no cloud inside it, the
  // march begins where the ray leaves the drum's ring (it never does going
  // straight up its shaft)
  if (uDrum > 0.0) {
    vec2 o2 = uEye.xz, d2 = rd.xz; float a2 = dot(d2, d2), b2 = dot(o2, d2), c2 = dot(o2, o2) - uDrum * uDrum;
    float disc = b2 * b2 - a2 * c2;
    float tx = (a2 > 1e-8 && disc >= 0.0) ? (-b2 + sqrt(disc)) / a2 : 1e9;
    t0 = max(t0, tx);
  }
  t1 = min(min(t1, tS), t0 + 100000.0);
  if (t1 > t0) {
    const int N = 56;
    vec3 amb = mix(uHor, uZen, 0.45) * 0.7;
    float ph = 0.55 + 0.9 * pow(max(dot(rd, uSun), 0.0), 5.0);
    float span = t1 - t0, prev = t0;
    for (int i = 1; i <= N; i++) {
      float s = (float(i) - jit) / float(N);
      float t = t0 + span * s * s; // close steps near the eye (inside the deck: a whiteout tens of metres deep)
      float dt = t - prev; prev = t;
      vec3 p = ro + rd * t;
      float d = dens(p, 4);
      if (d > 0.005) {
        float ld = 0.0;
        for (int j = 1; j <= 3; j++) ld += dens(p + uSun * float(j * j) * 180.0, 2);
        float Tl = exp(-ld * 1.1);
        vec3 L = uKey * 1.1 * Tl * ph + amb * (0.55 + 0.45 * (p.y - uY0) / (uY1 - uY0));
        float al = 1.0 - exp(-d * dt * 0.0045);
        acc += T * al * L; T *= 1.0 - al;
        if (T < 0.02) break;
      }
    }
    float fo = 1.0 - exp(-t0 * 0.0000125 * exp(-max(ro.y, 0.0) / 9600.0));
    acc = mix(acc, uHor * (1.0 - T), fo);
  }
  // over the scene: its haze first, then the clouds in front of it
  o = vec4(acc + uHor * haze * T, 1.0 - T * (1.0 - haze));
}`;

  // the clouds, marched at 1 / V.div of the screen's size, joined over it
  const JOIN_FS = `#version 300 es
precision highp float;
in vec2 q; uniform sampler2D uLow; out vec4 o;
void main() { o = texture(uLow, q * 0.5 + 0.5); }`;

  function compile(gl, vs, fs, attrs) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("vista: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    (attrs || []).forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("vista: " + gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { prog: p, u };
  }

  // (the Tower's world) the land's mesh with the drum added: a ring of
  // stone R m round the middle from the land to the Tower's top, open over
  // the floor's band (lift - below .. lift + above), in the land's frame
  const TOP = 41 * FLOOR;
  function withDrum(m, d, lift) {
    const pos = Array.from(m.pos), col = Array.from(m.col), ix = Array.from(m.ix), N = 96;
    const bands = [[-10, lift - d.below], [lift + d.above, TOP]];
    for (const [y0, y1] of bands) {
      if (y1 <= y0) continue;
      const base = pos.length / 3;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2, x = Math.cos(a) * d.r, z = Math.sin(a) * d.r;
        const shade = 0.85 + 0.15 * Math.sin(i * 1.7) * Math.sin(i * 0.37);
        pos.push(x, y0, z, x, y1, z);
        for (let k = 0; k < 2; k++) col.push(Math.round(150 * shade), Math.round(140 * shade), Math.round(124 * shade), 0);
      }
      for (let i = 0; i < N; i++) { const a = base + i * 2; ix.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    return { pos: new Float32Array(pos), col: new Uint8Array(col), ix: new Uint32Array(ix) };
  }

  function make(V, gl) {
    if (V.gl === gl) return !V.failed;
    V.gl = gl;
    try {
      V.land = compile(gl, LAND_VS, LAND_FS, ["aPos", "aCol"]);
      V.cloud = compile(gl, FULL_VS, CLOUD_FS);
      V.join = compile(gl, FULL_VS, JOIN_FS);
      const m = V.drum ? withDrum(land(), V.drum, V.lift) : land();
      V.vao = gl.createVertexArray();
      gl.bindVertexArray(V.vao);
      const pb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      const cb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, cb);
      gl.bufferData(gl.ARRAY_BUFFER, m.col, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.ix, gl.STATIC_DRAW);
      V.count = m.ix.length;
      gl.bindVertexArray(null);
      V.empty = gl.createVertexArray();
    } catch (e) {
      console.error(e);
      V.failed = true;
    }
    return !V.failed;
  }

  function create(opts = {}) {
    return { gl: null, failed: false, cover: opts.cover ?? HEAVY, clouds: opts.clouds !== false, div: Math.max(1, Math.min(4, opts.div || 2)), low: null, lift: opts.lift || 0, drum: opts.drum || null };
  }

  const lightOf = (light) => ({ sun: light.sun, key: light.color, sky: light.sky, hor: light.horizon, zen: light.zenith });

  function far(V, gl, f) {
    if (!make(V, gl)) return;
    // the game's projection, its near and far put out to the land's
    const p = f.proj, near = 5, farM = 400000;
    const P = new Float32Array(p);
    P[10] = (farM + near) / (near - farM);
    P[14] = (2 * farM * near) / (near - farM);
    // (the Tower's world) the eye lifted: the land moved down under it
    const T = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -V.lift, 0, 1]);
    const vp = window.Mat.multiply(P, V.lift ? window.Mat.multiply(f.view, T) : f.view);
    const L = lightOf(f.light), u = V.land.u;
    gl.useProgram(V.land.prog);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uEye, [f.eye[0], f.eye[1] + V.lift, f.eye[2]]);
    gl.uniform3fv(u.uSun, L.sun);
    gl.uniform3fv(u.uKey, L.key);
    gl.uniform3fv(u.uSky, L.sky);
    gl.uniform3fv(u.uHor, L.hor);
    gl.uniform3fv(u.uZen, L.zen);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(V.vao);
    gl.drawElements(gl.TRIANGLES, V.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  // the low target, w × h at 1 / div
  function lowTarget(V, gl, w, h) {
    const lw = Math.max(1, Math.ceil(w / V.div)), lh = Math.max(1, Math.ceil(h / V.div));
    if (V.low && V.low.w === lw && V.low.h === lh) return V.low;
    if (V.low) { gl.deleteFramebuffer(V.low.fb); gl.deleteTexture(V.low.tex); }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, lw, lh);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    V.low = { w: lw, h: lh, tex, fb };
    return V.low;
  }

  function near(V, gl, f) {
    if (!V.clouds || !make(V, gl)) return;
    const L = lightOf(f.light), u = V.cloud.u;
    const low = lowTarget(V, gl, f.size[0], f.size[1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, low.fb);
    gl.viewport(0, 0, low.w, low.h);
    gl.useProgram(V.cloud.prog);
    gl.uniformMatrix4fv(u.uIV, false, f.invViewProj);
    gl.uniform3fv(u.uEye, f.eye);
    gl.uniform3fv(u.uSun, L.sun);
    gl.uniform3fv(u.uKey, L.key);
    gl.uniform3fv(u.uHor, L.hor);
    gl.uniform3fv(u.uZen, L.zen);
    gl.uniform1i(u.uDepth, f.depthUnit);
    gl.uniform1f(u.uCover, V.cover);
    gl.uniform1f(u.uTime, f.t || 0);
    gl.uniform1f(u.uY0, DECK[0]);
    gl.uniform1f(u.uY1, DECK[1]);
    gl.uniform1f(u.uLift, V.lift);
    gl.uniform1f(u.uDrum, V.drum ? V.drum.r : 0);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(V.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // joined over the scene (premultiplied: what is behind × the clouds' T)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
    gl.viewport(0, 0, f.size[0], f.size[1]);
    gl.useProgram(V.join.prog);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, low.tex);
    gl.uniform1i(V.join.u.uLow, 10);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  // the conditions at height y (m): a 16 °C day at the foot, the
  // atmosphere's lapse of 6.5 °C a km; the wind ~3 m/s at the foot rising
  // as the log of height, strongest through and over the deck
  function weather(y) {
    const h = Math.max(0, y);
    const tempC = 16 - 0.0065 * h;
    const windMs = 3 + 2.2 * Math.log(1 + h / 10) * (h > DECK[0] ? 1.35 : 1);
    const pressure = 101.3 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
    return { tempC, windMs, pressure };
  }

  return { create, far, near, weather, DECK, HEAVY, heightAt };
})();
