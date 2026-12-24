// The creature lab's page (docs/creature-format.md): turn a creature, peel
// it, cut it open, see what thinks in it, and work its joints. It builds
// its own DOM, so the same file serves /creatures and a page elsewhere:
// `window.CREATURES` ({list, body(name), man}) says where the bodies are.
(() => {
  "use strict";
  const AT = window.CREATURES || { list: null, body: (n) => `/creatures/body?name=${encodeURIComponent(n)}`, man: "/creatures/man" };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- the page
  const style = document.createElement("style");
  // (main lets a little through: an opaque panel over the canvas made
  // software Chromium leave the same height of the canvas's top undrawn)
  style.textContent = `
    :root{color-scheme:light;--ink:#1b2018;--dim:#4c5344;--haze:#c5c7ac;--slab:#e2e2cd;--mark:#a8321a;--line:#8d917a}
    *{box-sizing:border-box;min-width:0}
    html,body{margin:0;height:100%;overflow:hidden;background:var(--haze);color:var(--ink);font:16px/1.45 "Alegreya Sans",ui-sans-serif,system-ui,sans-serif}
    canvas{position:fixed;inset:0;width:100%;height:100%;touch-action:none;display:block;cursor:grab}
    header{position:fixed;left:0;top:0;padding:calc(14px + env(safe-area-inset-top)) 18px 0;max-width:min(520px,100%);pointer-events:none}
    h1{font:700 clamp(30px,5vw,46px)/1.02 Alegreya,Georgia,serif;margin:0;text-wrap:balance}
    header p{margin:6px 0 0;max-width:44ch}
    #size{color:var(--dim)}
    #tags span{position:fixed;left:0;top:0;padding:1px 7px;background:var(--ink);color:var(--slab);font-size:14px;border-radius:3px;pointer-events:none;white-space:nowrap}
    main{position:fixed;left:0;right:0;bottom:0;background:#e2e2cdf5;padding:10px 14px calc(12px + env(safe-area-inset-bottom));max-height:56%;overflow-y:auto}
    .row{display:flex;gap:6px;margin-top:8px}.row:first-child{margin-top:0}
    button{font:inherit;color:inherit;flex:1 1 0;min-height:44px;padding:4px 6px;border:1px solid var(--line);border-radius:4px;background:none;cursor:pointer;line-height:1.1}
    button[aria-pressed=true]{background:var(--ink);color:var(--slab);border-color:var(--ink)}
    button:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid var(--mark);outline-offset:2px}
    label{display:flex;gap:12px;align-items:center;margin-top:6px;min-height:44px}label[hidden]{display:none}
    label span{flex:none}
    input[type=range]{flex:1;accent-color:var(--mark);height:44px;margin:0}
    summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:700}
    summary::before{content:"+";width:1.2em;font-weight:700}details[open] summary::before{content:"\\2212"}
    details{margin-top:4px}ul{margin:0 0 8px;padding-left:1.2em}li{margin:3px 0}li.wrong{color:var(--mark);font-weight:700}
    #say{position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;padding:20px;text-align:center}
    @media(min-width:860px){main{left:auto;top:0;width:350px;max-height:none;padding-top:22px}header{padding:26px 30px}}`;
  document.head.append(style);
  document.body.innerHTML = `<canvas id="view" aria-label="The creature: drag to turn it, pinch or scroll to come nearer"></canvas>
    <header><h1 id="title">Creature lab</h1><p id="about"></p><p id="size"></p></header><div id="tags"></div><div id="say">Loading the creatures</div>
    <main><div class="row" id="who"></div><div class="row" id="mode"></div>
    <label id="depth" hidden><span id="depth-is"></span><input type="range" id="slide" min="0" max="100" value="0"></label>
    <div class="row"><button id="flex" aria-pressed="false">Work its joints</button><button id="man" aria-pressed="true">Person beside it</button></div>
    <details id="more"><summary>What the checker says</summary><ul id="facts"></ul></details></main>`;
  const $ = (id) => document.getElementById(id);
  const canvas = $("view");
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) { $("say").textContent = "This page needs WebGL 2, which this browser does not have."; return; }

  // --- a body, as it came and as it is drawn
  const unpack = (d) => {
    const raw = atob(d.voxels), n = d.count, v = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer);
    const at = new Int16Array(n * 3), rest = new Uint8Array(n * 7), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) {
        const p = v.getInt16(i * 13 + a * 2, true);
        at[i * 3 + a] = p; if (p < lo[a]) lo[a] = p; if (p > hi[a]) hi[a] = p;
      }
      for (let k = 0; k < 7; k++) rest[i * 7 + k] = v.getUint8(i * 13 + 6 + k);
    }
    // a grid with three empty cells round it
    const size = lo.map((l, a) => hi[a] - l + 7), grid = new Int32Array(size[0] * size[1] * size[2]).fill(-1);
    const step = [1, size[0], size[0] * size[1]], cell = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      cell[i] = (at[i * 3] - lo[0] + 3) + (at[i * 3 + 1] - lo[1] + 3) * step[1] + (at[i * 3 + 2] - lo[2] + 3) * step[2];
      grid[cell[i]] = i;
    }
    return { ...d, voxels: null, n, at, rest, lo, hi, grid, step, cell };
  };
  const PART = 0, MATTER = 1, ORGAN = 2, RED = 3, DEEP = 6;
  const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
  const hue = (i) => {
    const h = (i * 0.618034 + 0.05) % 1 * 6, l = 0.72 - 0.2 * (i % 3) / 2;
    return [5, 3, 1].map((k) => { const t = (k + h) % 6; return Math.round(255 * l * (1 - 0.55 * Math.max(0, Math.min(t, 4 - t, 1)))); });
  };
  // the faces of the voxels `shown`: 20 bytes each
  const facesOf = (b, shown, apart, byPart) => {
    const see = new Uint8Array(b.grid.length);
    let n = 0;
    for (let i = 0; i < b.n; i++) if (shown(i)) { see[b.cell[i]] = 1; n++; }
    let buf = new ArrayBuffer(n * 3 * 20 + 20000), s = new Int16Array(buf), u = new Uint8Array(buf), g = new Int8Array(buf), out = 0;
    const [sx, sy, sz] = b.step, R = b.rest;
    for (let i = 0; i < b.n; i++) {
      const c = b.cell[i];
      if (!see[c]) continue;
      let any = false;
      const part = R[i * 7 + PART];
      const open = FACES.map(([a, d]) => { const q = c + d * b.step[a]; const o = !see[q] || (apart && R[b.grid[q] * 7 + PART] !== part); any ||= o; return o; });
      if (!any) continue;
      // the way out of the flesh, and how hemmed in it is
      let nx = 0, ny = 0, nz = 0, full = 0;
      for (let z = -2; z <= 2; z++) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++)
        if (see[c + x * sx + y * sy + z * sz]) { nx -= x; ny -= y; nz -= z; full++; }
      const l = Math.hypot(nx, ny, nz) || 1, rgb = byPart ? hue(part) : [R[i * 7 + RED], R[i * 7 + RED + 1], R[i * 7 + RED + 2]];
      const glow = R[i * 7 + ORGAN] !== 255 && b.gem?.[R[i * 7 + ORGAN]] ? 1 : 0;
      for (let f = 0; f < 6; f++) {
        if (!open[f]) continue;
        if ((out + 1) * 20 > buf.byteLength) { const more = new ArrayBuffer(buf.byteLength * 2); new Uint8Array(more).set(u); buf = more; s = new Int16Array(buf); u = new Uint8Array(buf); g = new Int8Array(buf); }
        const [a, d] = FACES[f], q = c + d * b.step[a], U = b.step[(a + 1) % 3], V = b.step[(a + 2) % 3], o = out * 20;
        s[o / 2] = b.at[i * 3]; s[o / 2 + 1] = b.at[i * 3 + 1]; s[o / 2 + 2] = b.at[i * 3 + 2]; s[o / 2 + 3] = part * 8 + f;
        u[o + 8] = rgb[0]; u[o + 9] = rgb[1]; u[o + 10] = rgb[2]; u[o + 11] = glow * 255;
        for (let k = 0; k < 4; k++) {
          const p = k & 1 ? U : -U, r = k & 2 ? V : -V, h1 = see[q + p], h2 = see[q + r];
          u[o + 12 + k] = 255 - 58 * (h1 && h2 ? 3 : h1 + h2 + see[q + p + r]);
        }
        g[o + 16] = nx / l * 127; g[o + 17] = ny / l * 127; g[o + 18] = nz / l * 127; g[o + 19] = Math.max(0, Math.min(127, (full / 125 - 0.45) * 230));
        out++;
      }
    }
    return { data: new Uint8Array(buf, 0, out * 20), n: out };
  };

  // --- drawing
  const VS = `#version 300 es
    precision highp float; precision highp int;
    layout(location=0) in ivec4 at; layout(location=1) in vec4 rgb; layout(location=2) in vec4 ao; layout(location=3) in vec4 way;
    uniform mat4 eye, sun; uniform vec4 bone[192]; uniform vec3 shift; uniform float v;
    out vec3 P, N, S; out vec3 C; out float A, G; out vec4 L;
    void main(){
      int f = at.w & 7, b = (at.w >> 3) * 3, a = f >> 1; float d = (f & 1) == 0 ? 1. : -1.;
      vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
      vec3 n = vec3(0); n[a] = d; vec3 o = n * .5; o[(a + 1) % 3] = k.x - .5; o[(a + 2) % 3] = k.y - .5;
      vec4 p = vec4((vec3(at.xyz) + o + vec3(0, .5, 0)) * v, 1);
      P = vec3(dot(bone[b], p), dot(bone[b + 1], p), dot(bone[b + 2], p)) + shift;
      N = vec3(dot(bone[b].xyz, n), dot(bone[b + 1].xyz, n), dot(bone[b + 2].xyz, n));
      vec3 w = way.xyz; S = vec3(dot(bone[b].xyz, w), dot(bone[b + 1].xyz, w), dot(bone[b + 2].xyz, w));
      C = rgb.rgb; G = rgb.a; A = ao[gl_VertexID] * (1. - way.w * .8);
      L = sun * vec4(P + N * .012, 1); gl_Position = eye * vec4(P, 1);
    }`;
  const LIGHT = `
    uniform highp sampler2DShadow dark; uniform vec3 to; uniform vec3 from; uniform vec3 haze; uniform float far;
    float lit(vec4 l){ vec3 q = l.xyz * .5 + .5; if (any(lessThan(q, vec3(0))) || any(greaterThan(q, vec3(1)))) return 1.;
      float s = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(dark, vec3(q.xy + vec2(x, y) * 1.3 / 2048., q.z - .0016)); return s / 9.; }`;
  const FS = `#version 300 es
    precision highp float; ${LIGHT}
    in vec3 P, N, S, C; in float A, G; in vec4 L; uniform float ghost; out vec4 o;
    void main(){
      vec3 n = normalize(N), s = normalize(mix(n, normalize(S + n * .001), .62)), e = normalize(from - P);
      if (ghost > 0.) { if (dot(n, e) < 0.) discard; float r = 1. - abs(dot(normalize(S + n * .001), e)); o = vec4(mix(C, vec3(.16, .2, .16), .55), ghost * (.35 + 1.6 * r * r)); return; }
      vec3 c = pow(C, vec3(2.2));
      float k = max(dot(s, to), 0.) * step(0., dot(n, to) + .25) * lit(L), up = s.y * .5 + .5;
      vec3 amb = mix(vec3(.20, .19, .15), vec3(.50, .56, .58), up) * A;
      float rim = pow(1. - max(dot(s, e), 0.), 3.) * .16 * A;
      vec3 h = c * (amb + k * vec3(2.1, 1.9, 1.55)) + rim * vec3(.7, .75, .65);
      h = mix(h, c * 2.1 + pow(max(dot(s, e), 0.), 3.) * .35, G);
      float d = clamp((distance(from, P) - far) / (far * 3.), 0., .5); h = h / (1. + h * .28);
      o = vec4(pow(mix(h, pow(haze, vec3(2.2)), d), vec3(1. / 2.2)), 1);
    }`;
  const FLOOR_VS = `#version 300 es
    precision highp float; uniform mat4 eye, sun; uniform float wide; out vec3 P; out vec4 L;
    void main(){ P = vec3(gl_VertexID & 1, 0, gl_VertexID >> 1) * 2. * wide - vec3(wide, 0, wide); L = sun * vec4(P, 1); gl_Position = eye * vec4(P, 1); }`;
  const FLOOR_FS = `#version 300 es
    precision highp float; ${LIGHT}
    in vec3 P; in vec4 L; uniform float wide; out vec4 o;
    float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1)), f.x), f.y); }
    void main(){
      // worn flags, a metre each
      vec2 w = P.xz + (vec2(n(P.xz * 3.), n(P.zx * 3. + 9.)) - .5) * .035; vec2 c = floor(w + vec2(mod(floor(w.y), 2.) * .5, 0)), q = fract(w + vec2(mod(floor(w.y), 2.) * .5, 0));
      float edge = min(min(q.x, 1. - q.x), min(q.y, 1. - q.y));
      vec3 s = vec3(.40, .40, .30) * (.82 + .3 * h(c)) * (.85 + .3 * n(P.xz * 9.));
      s = mix(s, vec3(.27, .30, .19), smoothstep(.55, .85, n(P.xz * 1.3)) * .6); s *= mix(.55, 1., smoothstep(.0, .045, edge));
      s *= .5 + .72 * lit(L); vec3 g = pow(s, vec3(1. / 1.5));
      o = vec4(mix(g, haze, smoothstep(wide * .22, wide * .62, length(P.xz))), 1);
    }`;
  const program = (v, f) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name.replace("[0]", ""); u[n] = gl.getUniformLocation(p, n); }
    return { p, u };
  };
  const body = program(VS, FS), ground = program(FLOOR_VS, FLOOR_FS), shade = program(VS, "#version 300 es\nprecision highp float; void main(){}");
  const depth = gl.createTexture(), fb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, depth); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
  for (const [k, w] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, w);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
  const none = gl.createVertexArray();
  const mesh = () => {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribIPointer(0, 4, gl.SHORT, 20, 0); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 20, 8); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 20, 12); gl.vertexAttribPointer(3, 4, gl.BYTE, true, 20, 16);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    return { vao, buf, n: 0, set(f) { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, f.data, gl.STATIC_DRAW); this.n = f.n; } };
  };
  const solid = mesh(), ghost = mesh(), person = mesh();

  // --- small matrices (rows; three rows a bone)
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mul4 = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const look = (e, t) => { const z = norm(e.map((v, i) => v - t[i])), x = norm(cross(Math.abs(z[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]; };
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  const join = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };
  // a turn of `t` round axis `k` at `p`
  const turn = (k, t, p) => {
    const s = Math.sin(t), c = Math.cos(t), i = 1 - c, [x, y, z] = k;
    const m = [c + x * x * i, x * y * i - z * s, x * z * i + y * s, y * x * i + z * s, c + y * y * i, y * z * i - x * s, z * x * i - y * s, z * y * i + x * s, c + z * z * i];
    return [0, 1, 2].flatMap((r) => [m[r * 3], m[r * 3 + 1], m[r * 3 + 2], p[r] - m[r * 3] * p[0] - m[r * 3 + 1] * p[1] - m[r * 3 + 2] * p[2]]);
  };
  const bones = (b, t) => {
    const out = [];
    b.parts.forEach((p, i) => {
      let m = p.parent < 0 ? ID : out[p.parent];
      p.swings.forEach(([x, y, z, lo, hi], k) => {
        const s = t === null ? 0 : Math.sin(t * (0.9 + 0.13 * k) + i * 0.9 + k * 1.7), deg = s < 0 ? -s * lo : s * hi;
        if (deg) m = join(m, turn([x / 1000, y / 1000, z / 1000], deg * Math.PI / 180 * 0.85, p.at.map((v) => v / 1000)));
      });
      out.push(m);
    });
    return out;
  };

  // --- what is shown
  const S = { name: "", mode: "whole", slide: { peel: 0, cut: 50 }, flex: false, man: true, yaw: 0.6, tilt: 0.24, near: 1, pan: [0, 0], turning: !still };
  const kept = {};
  let now = null, man = null, dirty = true, began = 0;
  const MODES = [["whole", "Whole"], ["peel", "Peel"], ["cut", "Cut open"], ["inside", "See inside"], ["parts", "Parts"]];
  const remesh = () => {
    const b = now;
    if (!b) return;
    const R = b.rest, job = (i) => b.matters[R[i * 7 + MATTER]].job, inner = (i) => R[i * 7 + ORGAN] !== 255 || job(i) === "signals";
    const cut = b.lo[0] + (b.hi[0] - b.lo[0] + 1) * (1 - S.slide.cut / 100), peel = Math.round(S.slide.peel / 100 * b.deepest);
    const want = { whole: () => true, parts: () => true, cut: (i) => b.at[i * 3] < cut, peel: (i) => R[i * 7 + DEEP] >= peel || (peel > 0 && inner(i)), inside: inner }[S.mode];
    solid.set(facesOf(b, want, S.flex, S.mode === "parts"));
    if (S.mode === "inside") ghost.set(facesOf(b, () => true, false, false)); else ghost.n = 0;
    $("depth").hidden = S.mode !== "peel" && S.mode !== "cut";
    $("depth-is").textContent = S.mode === "peel" ? `${(peel * b.voxel_mm / 10).toFixed(0)} cm off` : "Cut from its left";
    $("tags").replaceChildren(...(S.mode === "inside" ? b.marks : []).map((m) => { const e = document.createElement("span"); e.textContent = m.name; m.tag = e; return e; }));
    dirty = true;
  };
  const buttons = () => {
    for (const e of $("who").children) e.setAttribute("aria-pressed", e.value === S.name);
    for (const e of $("mode").children) e.setAttribute("aria-pressed", e.value === S.mode);
    $("flex").setAttribute("aria-pressed", S.flex); $("man").setAttribute("aria-pressed", S.man);
  };
  const show = async (name) => {
    S.name = name; buttons();
    try {
      const b = kept[name] ||= unpack(await (await fetch(AT.body(name))).json().then((d) => { if (d.error) throw Error(d.error); return d; }));
      if (S.name !== name) return;
      b.gem = b.organs.map((o) => o.job === "thinks" && b.blood === "none");
      const sum = b.organs.map(() => [0, 0, 0, 0, 0]);
      b.deepest = 0;
      for (let i = 0; i < b.n; i++) {
        const o = b.rest[i * 7 + ORGAN], d = b.rest[i * 7 + DEEP]; if (d > b.deepest) b.deepest = d;
        if (o !== 255) { for (let a = 0; a < 3; a++) sum[o][a] += b.at[i * 3 + a]; sum[o][3]++; sum[o][4] = b.rest[i * 7 + PART]; }
      }
      b.marks = b.organs.map((o, i) => ({ name: o.name.replace(/-l-|-l$/, " left ").replace(/-r-|-r$/, " right ").replaceAll("-", " ").trim(), job: o.job, part: sum[i][4], at: sum[i].slice(0, 3).map((v) => v / Math.max(1, sum[i][3]) * b.voxel_mm / 1000) })).filter((m) => m.job === "thinks" || m.job === "pumps");
      now = b; S.near = 1; S.pan = [0, 0];
      $("title").textContent = b.title; $("about").textContent = b.about; $("say").textContent = "";
      const m = (a) => ((b.hi[a] - b.lo[a] + 1) * b.voxel_mm / 1000).toFixed(1);
      $("size").textContent = `${m(1)} m high, ${m(0)} m wide, ${m(2)} m long. ${b.parts.length} moving parts.`;
      $("facts").replaceChildren(...[...b.wrong.map((t) => [t, "wrong"]), ...(b.ok ? [["Nothing to mend.", ""]] : []), ...b.facts.map((t) => [t, ""])].map(([t, c]) => { const e = document.createElement("li"); e.textContent = t; e.className = c; return e; }));
      remesh();
    } catch (e) { $("say").textContent = `${name} did not load: ${e.message}`; }
  };

  // --- a frame
  const draw = (t) => {
    const b = now, w = canvas.clientWidth, h = canvas.clientHeight, k = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    if (!b) return;
    const v = b.voxel_mm / 1000, half = b.hi.map((x, a) => (x - b.lo[a] + 1) * v / 2), mid = b.hi.map((x, a) => (x + b.lo[a]) * v / 2);
    const flank = S.mode === "cut" ? -1 : 1, beside = [mid[0] + flank * (half[0] + 0.62), 0, mid[2] + half[2] * 0.2];
    // the panel covers a side of the page: aim at the middle of the rest
    const box = document.querySelector("main").getBoundingClientRect(), side = box.width < w * 0.9;
    const top = Math.min($("size").getBoundingClientRect().bottom * (side ? 0.9 : 1), h * 0.3), free = side ? [box.left, h - top - 10] : [w, box.top - top];
    const extra = S.man ? 0.55 * Math.min(1, S.near ** 2) : 0, aim = [mid[0] + flank * extra, half[1] * 0.98, mid[2]];
    const wide = Math.hypot(half[0] + extra, half[2]) * 0.93, fov = 0.5, one = h / 2 / Math.tan(fov / 2);
    const dist = Math.max(half[1] * 2.2 / free[1], wide * 2.05 / free[0]) * one * S.near + half[2] * 0.35;
    const e = [Math.sin(S.yaw) * Math.cos(S.tilt), Math.sin(S.tilt), Math.cos(S.yaw) * Math.cos(S.tilt)].map((x, i) => x * dist + aim[i]);
    e[1] = Math.max(e[1], 0.08);
    const f = 1 / Math.tan(fov / 2), zn = dist * 0.05, zf = dist * 12;
    const ox = (w - free[0]) / w + S.pan[0], oy = -((top + free[1] / 2) - h / 2) / (h / 2) + S.pan[1];
    const view = look(e, aim), eye = mul4([f * h / w, 0, 0, 0, 0, f, 0, 0, ox, -oy, (zf + zn) / (zn - zf), -1, 0, 0, 2 * zf * zn / (zn - zf), 0], view);
    // (the sun stays over the looker's left shoulder)
    const a = S.yaw - 0.85, to = norm([Math.sin(a) * 0.75, 0.85, Math.cos(a) * 0.75]), r = Math.hypot(half[0] + extra * 2, half[1], half[2]) * 1.12;
    const sun = mul4([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / (2 * r), 0, 0, 0, -1, 1], look(to.map((x, i) => x * r * 2 + aim[i]), aim));
    const pose = bones(b, S.flex ? t : null), flat = new Float32Array(768);
    pose.forEach((m, i) => flat.set(m, i * 12));
    const one1 = new Float32Array(768); one1.set(ID);
    const put = (g, parts) => {
      for (const [m, fl, sh] of parts) if (m.n) { gl.uniform4fv(g.u.bone, fl); gl.uniform3fv(g.u.shift, sh); gl.bindVertexArray(m.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.n); }
    };
    const those = [[S.mode === "inside" ? ghost : solid, flat, [0, 0, 0]], ...(S.man && man ? [[person, one1, beside]] : [])];
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shade.p); gl.uniformMatrix4fv(shade.u.eye, false, sun); gl.uniform1f(shade.u.v, v); if (shade.u.sun) gl.uniformMatrix4fv(shade.u.sun, false, sun);
    put(shade, those);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    const haze = [197 / 255, 199 / 255, 172 / 255];
    gl.clearColor(...haze, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const floor = Math.max(12, r * 5);
    for (const g of [ground, body]) {
      gl.useProgram(g.p); gl.uniformMatrix4fv(g.u.eye, false, eye); gl.uniformMatrix4fv(g.u.sun, false, sun); gl.uniform1i(g.u.dark, 0); gl.uniform3fv(g.u.haze, haze);
      if (g === ground) { gl.uniform1f(g.u.wide, floor); gl.bindVertexArray(none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }
    gl.uniform3fv(body.u.to, to); gl.uniform3fv(body.u.from, e); gl.uniform1f(body.u.far, dist * 1.2); gl.uniform1f(body.u.v, v); gl.uniform1f(body.u.ghost, 0);
    put(body, [[solid, flat, [0, 0, 0]], ...those.slice(1)]);
    if (ghost.n) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      // (its nearest skin only: a depth pass first, then the look of it)
      gl.colorMask(false, false, false, false); gl.uniform1f(body.u.ghost, 0.0001); put(body, [[ghost, flat, [0, 0, 0]]]);
      gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.uniform1f(body.u.ghost, 0.3); put(body, [[ghost, flat, [0, 0, 0]]]);
      gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    if (S.mode === "inside") for (const m of b.marks) {
      const q = pose[m.part], p = [0, 1, 2].map((r2) => q[r2 * 4] * m.at[0] + q[r2 * 4 + 1] * m.at[1] + q[r2 * 4 + 2] * m.at[2] + q[r2 * 4 + 3]);
      const c = [0, 1, 3].map((r2) => eye[r2] * p[0] + eye[4 + r2] * p[1] + eye[8 + r2] * p[2] + eye[12 + r2]);
      m.tag.style.transform = `translate(${((c[0] / c[2] * 0.5 + 0.5) * w + 12).toFixed(1)}px,${((0.5 - c[1] / c[2] * 0.5) * h - 12).toFixed(1)}px)`;
    }
  };
  let last = 0;
  const loop = (ms) => {
    const dt = Math.min(0.1, (ms - last) / 1000); last = ms;
    if (S.turning && now) { S.yaw += dt * 0.22; dirty = true; }
    if (S.flex) dirty = true;
    if (dirty && !window.CREATURES_STILL) { dirty = false; draw((ms - began) / 1000); }
    requestAnimationFrame(loop);
  };

  // --- hands on it
  const fingers = new Map();
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); S.turning = false; });
  for (const k of ["pointerup", "pointercancel"]) canvas.addEventListener(k, (e) => fingers.delete(e.pointerId));
  canvas.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1], other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const a = Math.hypot(was[0] - other[0], was[1] - other[1]), z = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      S.near = Math.max(0.12, Math.min(3, S.near * a / Math.max(z, 1)));
    }
    if (other || e.shiftKey || e.buttons === 2) { const k = other ? 0.5 : 1; S.pan[0] -= dx * 2 * k / canvas.clientWidth; S.pan[1] -= dy * 2 * k / canvas.clientHeight; }
    else { S.yaw -= dx * 0.008; S.tilt = Math.max(-0.12, Math.min(1.45, S.tilt + dy * 0.006)); }
    fingers.set(e.pointerId, [e.clientX, e.clientY]); dirty = true;
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); S.turning = false; S.near = Math.max(0.12, Math.min(3, S.near * Math.exp(e.deltaY * 0.0012))); dirty = true; }, { passive: false });
  addEventListener("keydown", (e) => {
    const k = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key];
    if (k && e.target === document.body) { S.turning = false; S.yaw += k[0]; S.tilt = Math.max(-0.12, Math.min(1.45, S.tilt + k[1])); dirty = true; }
  });
  addEventListener("resize", () => { dirty = true; });
  $("more").addEventListener("toggle", () => { dirty = true; });
  $("mode").append(...MODES.map(([v, t]) => { const e = document.createElement("button"); e.value = v; e.textContent = t; return e; }));
  $("mode").addEventListener("click", (e) => { if (!e.target.value) return; S.mode = e.target.value; if (S.mode === "peel" && !S.slide.peel) S.slide.peel = 25; if (S.mode === "cut") { S.yaw = 1.15; S.turning = false; } $("slide").value = S.slide[S.mode] ?? 0; buttons(); remesh(); });
  $("slide").addEventListener("input", (e) => { S.slide[S.mode] = +e.target.value; remesh(); });
  $("flex").addEventListener("click", () => { S.flex = !S.flex; began = performance.now(); buttons(); remesh(); });
  $("man").addEventListener("click", () => { S.man = !S.man; buttons(); dirty = true; });
  $("who").addEventListener("click", (e) => { if (e.target.value) show(e.target.value); });

  (async () => {
    const list = AT.list || await (await fetch("/creatures/list")).json();
    $("who").append(...list.map((n) => { const e = document.createElement("button"); e.value = n; e.textContent = n.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase()); return e; }));
    fetch(AT.man).then((r) => r.json()).then((d) => { man = unpack(d); person.set(facesOf(man, () => true, false, false)); dirty = true; });
    const asked = location.hash.slice(1);
    await show(list.includes(asked) ? asked : list[0]);
    addEventListener("hashchange", () => { const n = location.hash.slice(1); if (list.includes(n)) show(n); });
  })().catch((e) => { $("say").textContent = `The creatures did not load: ${e.message}`; });
  requestAnimationFrame(loop);
  // (for scripts: set what is shown, then draw it now)
  window.Creatures = { S, show, remesh, buttons, draw, get now() { return now; } };
})();
