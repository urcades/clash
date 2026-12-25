// The start screen's picture (Ed, 2026-12-24: "a dramatic shot of the tower
// from far away, clouds obscuring its topmost levels, the sun or moon
// showing depending on the game's actual day/night cycle state"): the
// Tower's own far view (Vista: its land, its Tower and town, its lights by
// night) through a long lens from the hills inland, under a sky and a bank
// of cloud made for this one shot, drawn on a canvas of its own behind the
// title's words (Chooser).
//
//   Title.hour() → the hour the Tower's day stands at: the one kept
//     when it was last seen, there or here (Title.keepHour), else the hour
//     the town opens at (Tower.FOG.opens).
//   Title.keepHour(hour): that hour kept for the next page.
//   Title.weather(), Title.keepWeather(w): the town's weather, kept the same way.
//   Title.pass(hour, ms) → the hour `ms` later, at the town's own pace.
//   Title.light(hour, shot) → Sky.at(hour)'s light as the shot has it: its
//     colours the hour's own, the sun (by night the moon) set on a low arc
//     behind the Tower, so whichever is up is always in the picture; `disc`
//     where it stands ([x, y], heights of the picture from its foot's
//     middle), `day` (1: the sun is the light, 0: the moon).
//   Title.shot(w, h) → the picture's framing for a window w × h: { towerX
//     (0..1 across), left (0..1: where the words may start), proj, view, eye }.
//   Title.show(host) → P, the picture put up in `host` (its first
//     child, filling it), its day running on at the town's pace and kept
//     (keepHour); null where it can't be drawn.
//     Title.hide(P): taken down. (browser only)
//   Title.create(canvas) → T, or null without WebGL 2; Title.draw(T, hour,
//     t, w): one picture (t s: the clock of all that moves; w: the weather); Title.drop(T): its memory
//     given back.
window.Title = (() => {
  const KEY = "clash.hour";
  function hour() {
    try { const s = window.localStorage.getItem(KEY), v = s === null ? NaN : Number(s); if (Number.isFinite(v) && v >= 0 && v < 24) return v; } catch { /* (nothing kept) */ }
    return window.Tower.FOG.opens;
  }
  function keepHour(h) { try { window.localStorage.setItem(KEY, String(Math.round(h * 1000) / 1000 % 24)); } catch { /* (this page only) */ } }
  // The town's weather, kept the same way: { kind, rain, snow, fog, wind,
  // gust (per mille), dir (degrees), lie (0..1: snow on the ground) }; none
  // kept: the fog and wind the town opens in. `?weather=rain` (snow, fog,
  // wind, clear) and `?hour=18` on the start screen's address show it so,
  // and keep nothing.
  const WEATHER = "clash.weather";
  const asked = (k) => { try { return new URLSearchParams(window.location.search).get(k); } catch { return null; } };
  const opens = () => { const F = window.Tower.FOG; return { kind: 3, rain: 0, snow: 0, fog: F.base, wind: F.wind, gust: F.gust, dir: F.toward, lie: 0 }; };
  function weather() {
    const w = opens();
    try {
      const v = JSON.parse(window.localStorage.getItem(WEATHER));
      if (v && Object.keys(w).every((k) => Number.isFinite(v[k]) && v[k] >= 0 && v[k] <= 1000)) return Object.fromEntries(Object.keys(w).map((k) => [k, v[k]]));
    } catch { /* (nothing kept) */ }
    return w;
  }
  function keepWeather(w) { try { window.localStorage.setItem(WEATHER, JSON.stringify(w)); } catch { /* (this page only) */ } }
  function shown() {
    const w = weather(), k = ["clear", "rain", "snow", "fog", "wind"].indexOf(asked("weather"));
    return k < 0 ? w : { ...opens(), kind: k, rain: k === 1 ? 750 : 0, snow: k === 2 ? 900 : 0, fog: k === 3 ? 770 : 150, wind: k === 4 ? 1000 : k === 0 ? 200 : 600, lie: k === 2 ? 0.9 : 0 };
  }
  const pass = (h, ms) => (h + (24 * ms) / (window.Tower.FOG.dayMin * 60000)) % 24;

  // ---- the shot ----
  // from AT on the land (m from the Tower's axis: inland, north-east, the
  // sea beyond the Tower), UP m over the ground there, the camera level
  // (the Tower's sides stay upright) and the lens shifted: FOV high, the
  // land's edge FOOT of the way up
  const AT = { x: 21000, z: 17500 }, UP = 1000, FOV = (23 * Math.PI) / 180, FOOT = 0.215;
  const NEAR = 900; // m
  const HAZE = 0.3;
  const BASE = [6100, 12000]; // m: the bank's foot and top
  function shot(w, h) {
    const aspect = w / Math.max(1, h), M = window.Mat;
    // (a tall window: the Tower nearer its left edge)
    const towerX = Math.max(0.15, Math.min(0.3, 0.09 + 0.14 * aspect));
    const f = 1 / Math.tan(FOV / 2), proj = new Float32Array(16);
    proj[0] = f / aspect; proj[5] = f; proj[11] = -1;
    proj[8] = -(2 * towerX - 1); proj[9] = -(2 * FOOT - 1);
    proj[10] = (400000 + NEAR) / (NEAR - 400000); proj[14] = (800000 * NEAR) / (NEAR - 400000);
    const eye = [0, UP - 180, 0]; // (Vista's place stands on a down 180 m up)
    const view = M.lookAt(eye, [-AT.x, eye[1], -AT.z], [0, 1, 0]);
    // (the words clear of the Tower and of the light behind it)
    return { towerX, left: towerX + Math.min(0.17, 0.3 / aspect), aspect, proj, view, eye };
  }

  const REACH = [-0.17, 0.2], RISE = 0.33; // the arc: how far each side of the Tower, how high (heights of the picture)
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  function light(h, s, over = 0) {
    // (under heavy cloud the sun and the moon still show, pale: Sky.at would hide them)
    const L = window.Sky.at(h, { moon: 1.6, overcast: 0.85 * over }), day = L.sun[1] >= 0 ? 1 : 0;
    const along = ((h - (day ? 6 : 18) + 24) % 24) / 12; // (0 rising .. 1 setting)
    const x = REACH[0] + (REACH[1] - REACH[0]) * along, y = RISE * Math.sin(Math.PI * along) - 0.02;
    // the direction the picture has there: across, up, and out along the lens
    const k = 2 * Math.tan(FOV / 2), v = s.view;
    const right = [v[0], v[4], v[8]], out = [-v[2], -v[6], -v[10]];
    const to = (px, py) => norm([0, 1, 2].map((i) => out[i] + right[i] * px * k + (i === 1 ? py * k : 0)));
    const disc = to(x, y);
    // what it lights: from its own side of the Tower, so an edge of the
    // stone and of the cloud takes it
    const side = Math.max(-1, Math.min(1, (x / 0.1))) * 0.9;
    const key = norm([0, 1, 2].map((i) => disc[i] * 0.55 + right[i] * side + (i === 1 ? 0.06 + 0.9 * y : 0)));
    const under = [0, -1, 0];
    // (the light being low in the picture at every hour, the day's sky is a
    // low sun's: paler and warmer toward the land than overhead at noon)
    const soft = (1 - 0.75 * over) * Math.max(0, Math.min(1, (L.sun[1] - 0.1) / 0.4)), mix = (a, b, t) => a.map((q, i) => q + (b[i] - q) * t);
    const horizon = mix(L.horizon, [0.90, 0.84, 0.73], 0.72 * soft), zenith = mix(L.zenith, [0.42, 0.50, 0.63], 0.7 * soft);
    return { ...L, horizon, zenith, day, disc: [x, y], key, light: disc, sun: day ? [key[0], Math.max(L.sun[1], 0), key[2]] : [0, L.sun[1], 0], moon: day ? under : disc };
  }

  // ---- shaders ----
  const VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 q;
void main() { q = P[gl_VertexID]; gl_Position = vec4(q, 1.0, 1.0); }`;
  const SKY_FS = `#version 300 es
precision highp float;
in vec2 q; out vec4 o;
uniform mat4 uIV; uniform vec3 uDisc, uGlow, uHor, uZen;
uniform float uDay, uStars, uT, uPx;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec4 a = uIV * vec4(q, -1.0, 1.0), b = uIV * vec4(q, 1.0, 1.0);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  float el = max(d.y, 0.0);
  vec3 c = mix(uHor, uZen, 1.0 - exp(-el * 5.5));
  float ang = acos(clamp(dot(d, uDisc), -1.0, 1.0));
  if (uDay > 0.5) {
    c += uGlow * (0.30 * exp(-ang * 9.0) + 0.35 * exp(-ang * 38.0));
    c = mix(c, max(c, uGlow * 0.5 + 0.75), smoothstep(0.0282, 0.0262, ang) * min(1.0, uGlow.r));
  } else {
    // the stars: a point in some cells of the sky, each its own brightness
    vec2 s = vec2(atan(d.z, d.x), asin(d.y)) * 260.0;
    vec2 cell = floor(s), p = fract(s) - 0.5;
    float k = h21(cell), big = pow(h21(cell + 9.1), 12.0);
    vec2 off = (vec2(h21(cell + 3.7), h21(cell + 5.3)) - 0.5) * 0.7;
    float r = length(p - off) / 260.0 / uPx;
    float tw = 0.8 + 0.2 * sin(uT * (0.6 + 2.0 * k) + k * 40.0);
    c += vec3(0.8, 0.87, 1.0) * step(0.8, k) * smoothstep(0.9 + 1.1 * big, 0.0, r) * (0.18 + 0.9 * big + 0.3 * k * k) * tw * uStars * smoothstep(0.01, 0.12, el) * smoothstep(0.03, 0.12, ang);
    c += uGlow * (0.16 * exp(-ang * 10.0) + 0.22 * exp(-ang * 45.0));
    // the moon: its seas, its limb a little darker
    vec3 rx = normalize(cross(vec3(0, 1, 0), uDisc)), ry = cross(uDisc, rx);
    vec2 m = vec2(dot(d, rx), dot(d, ry)) / 0.0245;
    float r2 = dot(m, m);
    float seas = smoothstep(0.34, 0.72, vn(m * mat2(0.8, 0.6, -0.6, 0.8) * 1.9 + 14.2) * 0.55 + vn(m * 4.3 + 21.3) * 0.28 + vn(m * 9.1 + 7.7) * 0.17);
    vec3 face = vec3(0.90, 0.91, 0.93) * (1.0 - 0.34 * seas) * (0.78 + 0.22 * sqrt(max(0.0, 1.0 - r2)));
    c = mix(c, face, smoothstep(1.03, 0.97, sqrt(r2)) * min(1.0, uGlow.b));
  }
  o = vec4(c, 1.0);
}`;
  // the bank: heaped round the Tower's top and out to its left and behind,
  // thinning to nothing over the open sky the words stand in; and thin
  // sheets of it lower down. Marched to what is solid.
  const CLOUD_FS = `#version 300 es
precision highp float;
in vec2 q; out vec4 o;
uniform mat4 uIV; uniform vec3 uEye, uFrom, uDisc, uKey, uHor, uZen, uRight;
uniform sampler2D uDepth; uniform float uT, uY0, uY1, uFog, uOver, uRain, uFlash;
uniform vec2 uRun, uMist; // how far the wind has carried the bank, and the mist, m
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float dens(vec3 p, int oct) {
  float across = dot(p.xz, uRight.xz), r = length(p.xz);
  vec3 w = p - vec3(uRun.x, uT * 14.0, uRun.y);
  vec3 u = w * vec3(1.0 / 2600.0, 1.0 / 1700.0, 1.0 / 2600.0) + vec3(11.3, 0.0, 4.7);
  float s = 0.0, a = 0.54;
  for (int i = 0; i < 5; i++) { if (i >= oct) break; s += a * n3(u); u = u * 2.03 + vec3(1.7, 1.7 - uT * 0.02, 1.7); a *= 0.5; } // (the finer the billow, the more it boils)
  float h = (p.y - uY0) / (uY1 - uY0);
  // heaped over the Tower, its foot sagging there
  float heap = exp(-r * r / (4200.0 * 4200.0));
  float open = smoothstep(-1500.0, 5000.0, across);
  float cover = 0.50 + 0.33 * open * (1.0 - 0.75 * uOver) - 0.24 * heap - 0.08 * uOver;
  float foot = 0.16 * (1.0 - heap) + 0.10 * open;
  float prof = smoothstep(foot, foot + 0.16, h) * smoothstep(1.05, 0.55, h);
  return max(0.0, s - cover - (1.0 - prof) * 0.35) * 3.4;
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float fbm(vec3 x) { return 0.55 * n3(x) + 0.28 * n3(x * 2.1 + 3.1) + 0.17 * n3(x * 4.3 + 7.7); }
// under the skyline: the shadows of the bank running over the land, and the
// mist lying on it (the town's own fog), the Tower's foot standing in it
vec4 under(vec3 ro, vec3 rd, float tS) {
  float T = 1.0; vec3 acc = vec3(0.0);
  float jit = h2(gl_FragCoord.xy);
  if (uFog > 0.01) {
    const float TOP = 520.0;
    float t0 = (TOP - ro.y) / rd.y, t1 = min(min(-ro.y / rd.y, tS), t0 + 42000.0);
    if (t1 > t0) {
      float dt = (t1 - t0) / 22.0, c = max(dot(rd, uDisc), 0.0);
      vec3 L = mix(uHor, uZen, 0.15) * 0.92 + uKey * (0.10 + 0.5 * pow(c, 60.0));
      for (int i = 0; i < 22; i++) {
        vec3 p = ro + rd * (t0 + (float(i) + jit) * dt);
        float n = fbm(vec3((p.xz - uMist) / vec2(3300.0, 3300.0), uT * 0.012).xzy);
        float d = smoothstep(0.64 - 0.22 * uFog, 0.80 - 0.18 * uFog, n), top = 60.0 + 430.0 * d;
        d *= smoothstep(top, top * 0.45, p.y);
        float al = 1.0 - exp(-d * dt * 0.00075 * uFog);
        acc += T * al * L * (0.70 + 0.62 * p.y / TOP); T *= 1.0 - al;
      }
    }
  }
  if (tS < 200000.0) {
    vec3 g = ro + rd * tS;
    vec2 at = (g.xz - uRun * 0.6) / 5200.0;
    float sh = smoothstep(0.50, 0.66, fbm(vec3(at.x, 0.5, at.y))) * (1.0 - smoothstep(300.0, 1200.0, g.y)) * exp(-tS / 60000.0);
    sh *= 0.42 * (1.0 - uOver) * min(1.0, uKey.r * 3.0);
    T *= 1.0 - sh;
  }
  return vec4(acc, 1.0 - T);
}
void main() {
  vec2 uv = q * 0.5 + 0.5;
  vec4 a = uIV * vec4(q, -1.0, 1.0), b = uIV * vec4(q, 1.0, 1.0);
  vec3 ro = uEye, rd = normalize(b.xyz / b.w - a.xyz / a.w);
  float dz = texture(uDepth, uv).r, tS = 1e9;
  if (dz < 1.0) { vec4 w = uIV * vec4(q, dz * 2.0 - 1.0, 1.0); tS = length(w.xyz / w.w - (a.xyz / a.w)) + length(a.xyz / a.w - uEye); }
  o = vec4(0.0);
  // the rain falling out of the bank, far off: grey shafts leaning with the wind
  float shaft = 0.0;
  if (uRain > 0.0) {
    float x = dot(rd, uRight), c1 = n3(vec3((x + rd.y * 0.16) * 13.0 + dot(uRun, uRight.xz) / 28000.0, 2.0, uT * 0.02)), c2 = n3(vec3((x + rd.y * 0.16) * 70.0, 5.0, uT * 0.05));
    shaft = uRain * (0.22 + 0.62 * smoothstep(0.35, 0.8, c1) * (0.8 + 0.4 * c2)) * smoothstep(0.30, 0.12, rd.y) * smoothstep(-0.05, 0.0, rd.y);
  }
  vec4 veil = vec4(mix(uHor, uZen, 0.3) * 0.72 * shaft, shaft);
  o = veil;
  if (rd.y < -0.0005) o += under(ro, rd, tS) * (1.0 - veil.a);
  if (rd.y < 0.01) return;
  float t0 = max((uY0 - ro.y) / rd.y, 14000.0), t1 = min(min((uY1 - ro.y) / rd.y, tS), 52000.0);
  if (t1 <= t0) return;
  float jit = h2(gl_FragCoord.xy), T = 1.0;
  vec3 acc = vec3(0.0), amb = mix(uHor, uZen, 0.35);
  float c = max(dot(rd, uDisc), 0.0), ph = 0.55 + 0.7 * pow(c, 30.0) + 1.6 * pow(c, 400.0);
  const int N = 60;
  float dt = (t1 - t0) / float(N);
  for (int i = 0; i < N; i++) {
    float t = t0 + (float(i) + jit) * dt;
    vec3 p = ro + rd * t;
    float d = dens(p, 5);
    if (d > 0.004) {
      float ld = 0.0;
      for (int j = 1; j <= 3; j++) ld += dens(p + uFrom * float(j * j) * 170.0, 3);
      float Tl = exp(-ld * 0.95), hh = clamp((p.y - uY0) / (uY1 - uY0), 0.0, 1.0);
      vec3 L = uKey * (1.7 * Tl * ph + 0.12) + amb * (0.40 + 0.55 * hh) * (1.0 - 0.35 * min(1.0, d));
      L = mix(L, mix(uHor, uZen, 0.4), 1.0 - exp(-t * 0.0000085));
      L += uFlash * vec3(0.75, 0.82, 1.0) * exp(-pow(length(p.xz - vec2(-3000.0, 2500.0)) / 4200.0, 2.0)) * (0.4 + 0.6 * d);
      L = L / (1.0 + 0.18 * L * L); // (eased where it would burn out)
      float al = 1.0 - exp(-d * dt * 0.007);
      acc += T * al * L; T *= 1.0 - al;
      if (T < 0.015) break;
    }
  }
  o = veil + vec4(acc, 1.0 - T) * (1.0 - veil.a);
}`;
  // all of it onto the page: the bank over the scene, the corners a little
  // darker, a grain finer than the eye so the sky never bands
  const JOIN_FS = `#version 300 es
precision highp float;
in vec2 q; uniform sampler2D uScene, uCloud; uniform float uSeed; out vec4 o;
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
void main() {
  vec2 uv = q * 0.5 + 0.5, px = 1.0 / vec2(textureSize(uCloud, 0));
  vec4 k = texture(uCloud, uv) * 0.4 + (texture(uCloud, uv + px * vec2(1, 0.5)) + texture(uCloud, uv + px * vec2(-1, -0.5)) + texture(uCloud, uv + px * vec2(-0.5, 1)) + texture(uCloud, uv + px * vec2(0.5, -1))) * 0.15;
  vec3 c = texture(uScene, uv).rgb * (1.0 - k.a) + k.rgb;
  c *= 1.0 - 0.22 * smoothstep(0.5, 1.5, length(q * vec2(0.9, 0.85)));
  o = vec4(c + (h2(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}`;


  function program(gl, fs, vs = VS) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("title: " + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("title: " + gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  }

  const MOST = 3.6e6; // the most pixels drawn (a large, fine screen's are fewer, stretched)
  // what falls near the eye is the game's own, its shaders, sizes and speeds
  // (Render's: the rain's streaks, the snow's 20 mm voxels), as a player
  // standing here would see it: NEAR_FOV is the game's own view
  const { RAIN_VS, RAIN_FS, FLAKE_VS, FLAKE_FS } = window.Render.SHADERS, { RAIN, FLAKES } = window.Render.FALLING;
  const NEAR_FOV = Math.PI / 2;
  // a unit cube, a corner and its normal each (the flakes')
  function cube(gl) {
    const v = [];
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      const at = (x, y) => { const c = [0, 0, 0], n = [0, 0, 0]; c[a] = s / 2; c[(a + 1) % 3] = (x * s) / 2; c[(a + 2) % 3] = y / 2; n[a] = s; return [...c, ...n]; };
      v.push(...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, -1), ...at(1, 1), ...at(-1, 1));
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, 12 * i); }
    gl.bindVertexArray(null);
    return vao;
  }
  function create(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl) return null;
    try {
      return { gl, canvas, sky: program(gl, SKY_FS), cloud: program(gl, CLOUD_FS), join: program(gl, JOIN_FS), rain: program(gl, RAIN_FS, RAIN_VS), flake: program(gl, FLAKE_FS, FLAKE_VS), cube: cube(gl), wind: window.Gale.make(), run: [0, 0], div: 2, at: 0, heavy: -Infinity, vao: gl.createVertexArray(), vista: window.Vista.create({ at: AT, clouds: false, bare: true }), size: null };
    } catch (e) { console.error(e); drop({ gl }); return null; }
  }
  function drop(T) { const x = T.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }

  function targets(T, w, h) {
    const gl = T.gl;
    if (T.size && T.size.w === w && T.size.h === h && T.size.div === T.div) return T.size;
    if (T.size) { for (const x of T.size.tex) gl.deleteTexture(x); for (const x of T.size.fbs) gl.deleteFramebuffer(x); for (const x of T.size.rbs) gl.deleteRenderbuffer(x); }
    const tex = (fmt, tw, th, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, tw, th);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      return t;
    };
    const fb = (color, depth) => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
      return f;
    };
    const color = tex(gl.RGBA8, w, h, gl.LINEAR), depth = tex(gl.DEPTH_COMPONENT24, w, h, gl.NEAREST);
    const cw = Math.ceil(w / T.div), ch = Math.ceil(h / T.div), cloud = tex(gl.RGBA8, cw, ch, gl.LINEAR);
    // the scene drawn four samples a pixel (the Tower is a few pixels wide), then resolved
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), rbs = [gl.RGBA8, gl.DEPTH_COMPONENT24].map((fmt) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, w, h);
      return r;
    });
    const many = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbs[0]);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbs[1]);
    const one = fb(color, depth), low = fb(cloud, null);
    T.size = { w, h, div: T.div, cw, ch, color, depth, cloud, many, one, low, tex: [color, depth, cloud], fbs: [many, one, low], rbs };
    return T.size;
  }

  const HURRY = 14; // times the wind's own speed
  const HEAVY_MS = 1000 / 30; // the sky, land and bank drawn anew this often; what falls near, every frame
  function draw(T, h, t, W = weather()) {
    const { gl, canvas } = T, M = window.Mat;
    if (gl.isContextLost()) return;
    const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
    const k = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST / (cw * ch)));
    const w = Math.max(1, Math.round(cw * k)), hh = Math.max(1, Math.round(ch * k));
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    const rain = W.rain / 1000, snow = W.snow / 1000, over = Math.min(1, 0.95 * Math.sqrt(Math.max(rain, snow)));
    const s = shot(w, hh), S0 = T.size, S = targets(T, w, hh);
    const dt = T.at ? Math.max(0, Math.min(0.1, t - T.at)) : 0;
    T.at = t;
    // the wind is the game's (Gale: its gusts); the bank goes with it, hurried
    // (at its true pace it would not be seen to move from here)
    const wind = window.Gale.frame(T.wind, { pm: W.wind, dir: W.dir, gust: W.gust }, t, dt);
    for (const i of [0, 1]) T.run[i] += dt * (40 * wind.dir[i] + HURRY * wind.v[i]);
    const L = light(h, s, over);
    const flash = rain >= 0.15 && window.Storm ? Math.min(1.5, window.Storm.flash(t, W.rain).glow || 0) : 0;
    const full = () => { gl.bindVertexArray(T.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const key = L.day ? L.color.map((v, i) => Math.max(v, L.sunColor[i] * 0.13)) : [L.color[2] * 0.9, L.color[2] * 0.96, L.color[2] * 1.08];
    const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
    let u;
    if (S !== S0 || (t - T.heavy) * 1000 >= HEAVY_MS - 5) { T.heavy = t; heavy(); }
    // onto the page
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, hh);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    u = T.join.u;
    gl.useProgram(T.join.p);
    bind(0, S.color); bind(1, S.cloud);
    gl.uniform1i(u.uScene, 0); gl.uniform1i(u.uCloud, 1);
    gl.uniform1f(u.uSeed, t % 10);
    full();
    if (rain > 0 || snow > 0) falling();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);

    // the sky, the land and the Tower, the bank
    function heavy() {
      const iv = M.invert(M.multiply(s.proj, s.view)), O = [T.vista.at.x, T.vista.at.y, T.vista.at.z], eyeL = [0, 1, 2].map((i) => s.eye[i] + O[i]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.many);
      gl.viewport(0, 0, w, hh);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      u = T.sky.u;
      gl.useProgram(T.sky.p);
      gl.uniformMatrix4fv(u.uIV, false, iv);
      gl.uniform3fv(u.uDisc, L.light); gl.uniform3fv(u.uGlow, L.day ? L.sunColor.map((v) => v / 3) : L.moonColor);
      gl.uniform3fv(u.uHor, L.horizon); gl.uniform3fv(u.uZen, L.zenith);
      gl.uniform1f(u.uDay, L.day); gl.uniform1f(u.uStars, L.stars); gl.uniform1f(u.uT, t); gl.uniform1f(u.uPx, FOV / hh);
      full();
      T.vista.wet = rain; T.vista.snowLie = W.lie; T.vista.murk = 0.5 * rain + 0.6 * snow;
      window.Vista.far(T.vista, gl, { view: s.view, proj: s.proj, eye: s.eye, light: L, near: NEAR, haze: HAZE, keyed: true, glint: L.light, lamps: 0.42, keepDepth: true });
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, S.many);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, S.one);
      gl.blitFramebuffer(0, 0, w, hh, 0, 0, w, hh, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.low);
      gl.viewport(0, 0, S.cw, S.ch);
      u = T.cloud.u;
      gl.useProgram(T.cloud.p);
      bind(0, S.depth);
      gl.uniform1i(u.uDepth, 0);
      gl.uniformMatrix4fv(u.uIV, false, M.multiply(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, O[0], O[1], O[2], 1]), iv));
      gl.uniform3fv(u.uEye, eyeL); gl.uniform3fv(u.uFrom, L.key); gl.uniform3fv(u.uDisc, L.light);
      gl.uniform3fv(u.uKey, key);
      gl.uniform3fv(u.uHor, L.horizon); gl.uniform3fv(u.uZen, L.zenith);
      gl.uniform3f(u.uRight, s.view[0], s.view[4], s.view[8]);
      gl.uniform2fv(u.uRun, T.run); gl.uniform2f(u.uMist, T.run[0] * 0.25, T.run[1] * 0.25);
      gl.uniform1f(u.uFog, W.fog / 1000); gl.uniform1f(u.uOver, over); gl.uniform1f(u.uRain, Math.max(rain, 0.5 * snow)); gl.uniform1f(u.uFlash, flash);
      gl.uniform1f(u.uT, t); gl.uniform1f(u.uY0, BASE[0]); gl.uniform1f(u.uY1, BASE[1]);
      full();
    }

    // the rain and the snow round the eye, set as Render sets them
    function falling() {
      const turn = new Float32Array(s.view);
      turn[12] = turn[13] = turn[14] = 0;
      const VP = M.multiply(M.perspective(NEAR_FOV, s.aspect, 0.05, 60), turn);
      const lit = (k, d) => L.sky.map((v, i) => v * k + L.color[i] * d);
      const put = (P) => {
        gl.useProgram(P.p);
        gl.uniformMatrix4fv(P.u.uViewProj, false, VP);
        gl.uniform3f(P.u.uEye, 0, 0, 0);
        gl.uniform4f(P.u.uWind, wind.v[0], wind.v[1], wind.carried[0], wind.carried[1]);
        return P.u;
      };
      if (rain > 0) {
        const v = put(T.rain);
        gl.uniform4f(v.uRain, rain, RAIN.box, RAIN.tall, RAIN.fall);
        gl.uniform1f(v.uFallOff, (t * RAIN.fall) % (2 * RAIN.tall));
        gl.uniform2f(v.uViewport, w, hh);
        gl.uniform3fv(v.uRainLit, lit(0.75, 0.25));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(T.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.round(rain * RAIN.most));
        gl.disable(gl.BLEND);
      }
      if (snow > 0) {
        const v = put(T.flake);
        gl.uniform4f(v.uSnow, snow, FLAKES.box, FLAKES.tall, FLAKES.fall);
        gl.uniform1f(v.uTime, t % 10000);
        // (whiter than Render's 0.8, 0.45, and never darker than the low sky
        // behind: against the glow of dusk those are grey, like ash)
        const glow = L.horizon[0] * 0.3 + L.horizon[1] * 0.59 + L.horizon[2] * 0.11;
        gl.uniform3fv(v.uFlakeLit, lit(1.3, 0.6).map((c, k) => Math.max(c, L.horizon[k] * 0.3 + glow * 1.25 + 0.05)));
        gl.enable(gl.CULL_FACE);
        gl.bindVertexArray(T.cube);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, Math.round(snow * FLAKES.most));
        gl.disable(gl.CULL_FACE);
      }
    }
  }

  const KEEP_MS = 1000, SLOW_MS = 30; // ms
  function show(host) {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;z-index:-1;opacity:0;transition:opacity 1.4s ease-out;pointer-events:none;";
    const T = create(canvas);
    if (!T) return null;
    const as = asked("hour"), given = as !== null && Number(as) >= 0 && Number(as) < 24;
    const P = { T, canvas, hour: given ? Number(as) : hour(), W: shown(), was: 0, kept: 0, slow: 0, over: false, seen: 0, pace: { at: -Infinity } };
    // (its colour stands in till the first picture)
    host.style.background = `rgb(${light(P.hour, shot(16, 9)).horizon.map((v) => Math.round(255 * Math.min(1, v) * 0.8)).join(",")})`;
    host.prepend(canvas);
    const step = (now) => {
      if (P.over) return;
      requestAnimationFrame(step);
      if (!window.Power.due(P.pace, now, !document.hasFocus())) return;
      const ms = P.was ? now - P.was : 0;
      P.was = now;
      P.hour = pass(P.hour, Math.min(100, ms));
      if (now - P.kept >= KEEP_MS) { P.kept = now; if (!given) keepHour(P.hour); }
      // (a slow machine: the bank drawn coarser, twice at most)
      if (P.seen++ > 30 && ms < 400) { P.slow = P.slow * 0.97 + ms * 0.03; if (P.slow > SLOW_MS && T.div < 4) { T.div++; P.slow = 0; } }
      draw(T, P.hour, now / 1000, P.W);
      if (T.vista.failed) { canvas.style.display = "none"; return; }
      canvas.style.opacity = "1";
    };
    requestAnimationFrame(step);
    return P;
  }
  function hide(P) { P.over = true; P.canvas.remove(); drop(P.T); }

  return { KEY, show, hide, hour, keepHour, weather, keepWeather, pass, shot, light, create, draw, drop };
})();
