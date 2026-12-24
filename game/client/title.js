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
//     (keepHour), PER_S pictures a second; null where it can't be drawn.
//     Title.hide(P): taken down. (browser only)
//   Title.create(canvas) → T, or null without WebGL 2; Title.draw(T, hour,
//     t): one picture (t s: the clouds' clock); Title.drop(T): its memory
//     given back.
window.Title = (() => {
  const KEY = "clash.hour";
  function hour() {
    try { const s = window.localStorage.getItem(KEY), v = s === null ? NaN : Number(s); if (Number.isFinite(v) && v >= 0 && v < 24) return v; } catch { /* (nothing kept) */ }
    return window.Tower.FOG.opens;
  }
  function keepHour(h) { try { window.localStorage.setItem(KEY, String(Math.round(h * 1000) / 1000 % 24)); } catch { /* (this page only) */ } }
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
  function light(h, s) {
    const L = window.Sky.at(h, { moon: 1.6 }), day = L.sun[1] >= 0 ? 1 : 0;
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
    const soft = Math.max(0, Math.min(1, (L.sun[1] - 0.1) / 0.4)), mix = (a, b, t) => a.map((q, i) => q + (b[i] - q) * t);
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
uniform sampler2D uDepth; uniform float uT, uY0, uY1, uNight;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float dens(vec3 p, int oct) {
  float across = dot(p.xz, uRight.xz), r = length(p.xz);
  vec3 w = p + vec3(uT * 9.0, 0.0, uT * 5.0);
  vec3 u = w * vec3(1.0 / 2600.0, 1.0 / 1700.0, 1.0 / 2600.0) + vec3(11.3, 0.0, 4.7);
  float s = 0.0, a = 0.54;
  for (int i = 0; i < 5; i++) { if (i >= oct) break; s += a * n3(u); u = u * 2.03 + 1.7; a *= 0.5; }
  float h = (p.y - uY0) / (uY1 - uY0);
  // heaped over the Tower, its foot sagging there
  float heap = exp(-r * r / (4200.0 * 4200.0));
  float open = smoothstep(-1500.0, 5000.0, across);
  float cover = 0.50 + 0.33 * open - 0.24 * heap;
  float foot = 0.16 * (1.0 - heap) + 0.10 * open;
  float prof = smoothstep(foot, foot + 0.16, h) * smoothstep(1.05, 0.55, h);
  return max(0.0, s - cover - (1.0 - prof) * 0.35) * 3.4;
}
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = q * 0.5 + 0.5;
  vec4 a = uIV * vec4(q, -1.0, 1.0), b = uIV * vec4(q, 1.0, 1.0);
  vec3 ro = uEye, rd = normalize(b.xyz / b.w - a.xyz / a.w);
  float dz = texture(uDepth, uv).r, tS = 1e9;
  if (dz < 1.0) { vec4 w = uIV * vec4(q, dz * 2.0 - 1.0, 1.0); tS = length(w.xyz / w.w - (a.xyz / a.w)) + length(a.xyz / a.w - uEye); }
  o = vec4(0.0);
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
      L = L / (1.0 + 0.18 * L * L); // (eased where it would burn out)
      float al = 1.0 - exp(-d * dt * 0.007);
      acc += T * al * L; T *= 1.0 - al;
      if (T < 0.015) break;
    }
  }
  o = vec4(acc, 1.0 - T);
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

  function program(gl, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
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
  const CLOUD_DIV = 2;
  function create(canvas) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl) return null;
    try {
      return { gl, canvas, sky: program(gl, SKY_FS), cloud: program(gl, CLOUD_FS), join: program(gl, JOIN_FS), vao: gl.createVertexArray(), vista: window.Vista.create({ at: AT, clouds: false, bare: true }), size: null };
    } catch (e) { console.error(e); drop({ gl }); return null; }
  }
  function drop(T) { const x = T.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }

  function targets(T, w, h) {
    const gl = T.gl;
    if (T.size && T.size.w === w && T.size.h === h) return T.size;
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
    const cw = Math.ceil(w / CLOUD_DIV), ch = Math.ceil(h / CLOUD_DIV), cloud = tex(gl.RGBA8, cw, ch, gl.LINEAR);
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
    T.size = { w, h, cw, ch, color, depth, cloud, many, one, low, tex: [color, depth, cloud], fbs: [many, one, low], rbs };
    return T.size;
  }

  function draw(T, h, t) {
    const { gl, canvas } = T, M = window.Mat;
    if (gl.isContextLost()) return;
    const cw = Math.max(1, canvas.clientWidth), ch = Math.max(1, canvas.clientHeight);
    const k = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST / (cw * ch)));
    const w = Math.max(1, Math.round(cw * k)), hh = Math.max(1, Math.round(ch * k));
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    const s = shot(w, hh), L = light(h, s), S = targets(T, w, hh), iv = M.invert(M.multiply(s.proj, s.view));
    const O = [T.vista.at.x, T.vista.at.y, T.vista.at.z], eyeL = [s.eye[0] + O[0], s.eye[1] + O[1], s.eye[2] + O[2]];
    const full = () => { gl.bindVertexArray(T.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const glow = L.day ? L.sunColor : L.moonColor;
    // the sky, the land and the Tower
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.many);
    gl.viewport(0, 0, w, hh);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    let u = T.sky.u;
    gl.useProgram(T.sky.p);
    gl.uniformMatrix4fv(u.uIV, false, iv);
    gl.uniform3fv(u.uDisc, L.light); gl.uniform3fv(u.uGlow, glow.map((v) => (L.day ? v / 3 : v)));
    gl.uniform3fv(u.uHor, L.horizon); gl.uniform3fv(u.uZen, L.zenith);
    gl.uniform1f(u.uDay, L.day); gl.uniform1f(u.uStars, L.stars); gl.uniform1f(u.uT, t); gl.uniform1f(u.uPx, FOV / hh);
    full();
    window.Vista.far(T.vista, gl, { view: s.view, proj: s.proj, eye: s.eye, light: L, near: NEAR, haze: HAZE, keyed: true, glint: L.light, lamps: 0.42, keepDepth: true });
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, S.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, S.one);
    gl.blitFramebuffer(0, 0, w, hh, 0, 0, w, hh, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // the bank
    gl.bindFramebuffer(gl.FRAMEBUFFER, S.low);
    gl.viewport(0, 0, S.cw, S.ch);
    u = T.cloud.u;
    gl.useProgram(T.cloud.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, S.depth);
    gl.uniform1i(u.uDepth, 0);
    gl.uniformMatrix4fv(u.uIV, false, M.multiply(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, O[0], O[1], O[2], 1]), iv));
    gl.uniform3fv(u.uEye, eyeL); gl.uniform3fv(u.uFrom, L.key); gl.uniform3fv(u.uDisc, L.light);
    gl.uniform3fv(u.uKey, L.day ? L.color.map((v, i) => Math.max(v, L.sunColor[i] * 0.13)) : [L.color[2] * 0.9, L.color[2] * 0.96, L.color[2] * 1.08]);
    gl.uniform3fv(u.uHor, L.horizon); gl.uniform3fv(u.uZen, L.zenith);
    gl.uniform3f(u.uRight, s.view[0], s.view[4], s.view[8]);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uY0, BASE[0]); gl.uniform1f(u.uY1, BASE[1]);
    full();
    // onto the page
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, hh);
    u = T.join.u;
    gl.useProgram(T.join.p);
    gl.bindTexture(gl.TEXTURE_2D, S.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, S.cloud);
    gl.uniform1i(u.uScene, 0); gl.uniform1i(u.uCloud, 1); gl.uniform1f(u.uSeed, t % 10);
    full();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  }

  const PER_S = 30, KEEP_MS = 1000;
  function show(host) {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;z-index:-1;opacity:0;transition:opacity 1.4s ease-out;pointer-events:none;";
    const T = create(canvas);
    if (!T) return null;
    const P = { T, canvas, hour: hour(), was: 0, drawn: -Infinity, kept: 0, over: false };
    // (its colour stands in till the first picture)
    host.style.background = `rgb(${light(P.hour, shot(16, 9)).horizon.map((v) => Math.round(255 * Math.min(1, v) * 0.8)).join(",")})`;
    host.prepend(canvas);
    const step = (now) => {
      if (P.over) return;
      requestAnimationFrame(step);
      if (P.was) P.hour = pass(P.hour, Math.min(100, now - P.was));
      P.was = now;
      if (now - P.kept >= KEEP_MS) { P.kept = now; keepHour(P.hour); }
      if (now - P.drawn < 1000 / PER_S - 4) return;
      P.drawn = now;
      draw(T, P.hour, now / 1000);
      if (T.vista.failed) { canvas.style.display = "none"; return; }
      canvas.style.opacity = "1";
    };
    requestAnimationFrame(step);
    return P;
  }
  function hide(P) { P.over = true; P.canvas.remove(); drop(P.T); }

  return { KEY, show, hide, hour, keepHour, pass, shot, light, create, draw, drop };
})();
