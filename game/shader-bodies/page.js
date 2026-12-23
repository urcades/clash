// The page: the same bodies drawn as the game's cubes and by limbs.js, side
// by side in the game's own renderer; shot by clicking; and both timed.
{
  const LAB = window.LAB, $ = (id) => document.getElementById(id), V = window.Voxels, M = window.Mat;
  const STILL = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = async () => {
    const zipped = Uint8Array.from(atob(window.LAB_DATA), (c) => c.charCodeAt(0));
    const data = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    const canvas = $("view"), r = Render.create(canvas);
    if (r.failed) { $("say").textContent = "This page needs WebGL 2, which this browser does not offer."; return; }
    const metre = LAB.mm / 1000;
    Render.setVoxelSize(r, metre);
    const place = Place.build(Place.parse(LAB.place));
    Render.setPlace(r, Place.mesh(place), place.plan.materials, place.field, null, null);
    Render.setSkyMap(r, Sky.map(place));
    const rest = Float32Array.from(LAB.rest), skin = LAB.skin;
    const layersOf = LAB.figures.map((f) => f.layers.map(([at, n]) => new Int16Array(data, at, n)));
    const clips = Object.fromEntries(Object.entries(LAB.clips).map(([k, c]) => [k, { ...c, m: new Float32Array(data, c.at[0], c.at[1]) }]));

    LAB.figures.forEach((f, i) => $("figure").add(new Option(f.name, i)));
    Object.keys(clips).forEach((k) => $("pose").add(new Option(k, k)));
    $("figure").value = "2"; $("pose").value = "Walk";

    // ---- the fighters: one body of voxels each, drawn either way ----
    const CUBES = 100, SHADER = 5000; // ids: a fighter's cube layers, and its volume
    let fighters = [];
    function fighter(i, figure, saves) {
      const F = LAB.figures[figure];
      const sets = layersOf[figure].map((a) => {
        const set = V.create();
        for (let k = 0; k < a.length; k += 8) V.put(set, a[k], a[k + 1], a[k + 2], a[k + 3], a[k + 4], 0, a[k + 5] < 0 ? null : [a[k + 5], a[k + 6], a[k + 7]], 0);
        return set;
      });
      const f = { i, figure, sets, look: { palette: F.palette }, memos: sets.map(() => V.cache()), blood: sets.map(() => new Map()), vol: Limbs.volume(sets, LAB.origins, skin, rest, F.palette, saves), bones: new Float32Array(16 * 18), cutMs: null, volMs: null };
      sets.forEach((_, l) => cubes(f, l));
      Limbs.show(r, SHADER + i, f.vol);
      return f;
    }
    // layer l of a fighter built as the game builds it: its surface worked
    // out (with the game's memo of last time), sent, and its blood laid on
    function cubes(f, l) {
      const e = V.exposed(f.sets[l], LAB.origins, skin, undefined, f.look, f.memos[l]);
      Render.setBody(r, CUBES + 8 * f.i + l, e);
      if (!f.blood[l].size) return;
      const at = new Map(), tints = [];
      for (let i = 0; i < e.count; i++) at.set(V.key(e.parts[i], e.positions[3 * i], e.positions[3 * i + 1], e.positions[3 * i + 2]), i);
      for (const [k, paint] of f.blood[l]) {
        const i = at.get(k);
        if (i !== undefined) tints.push({ i, rgb: Paint.tint(e.colors.subarray(3 * i, 3 * i + 3), paint & 3, paint >> 2), paint });
      }
      Render.tintBody(r, CUBES + 8 * f.i + l, tints);
    }
    function crowd(n, figure, saves) {
      for (const f of fighters) {
        f.sets.forEach((_, l) => Render.dropBody(r, CUBES + 8 * f.i + l));
        r.bodies.delete(SHADER + f.i);
        Limbs.drop(r, f.vol);
      }
      fighters = [];
      for (let i = 0; i < n; i++) fighters.push(fighter(i, figure, saves));
    }

    // ---- where they stand and how ----
    const SPOT = [0, -6]; // before the south gate, on the square's floor
    const root = (x, z, yaw) => { const m = M.identity(), c = Math.cos(yaw), s = Math.sin(yaw); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; m[12] = x; m[13] = Place.groundAt(place, x, z, 1, 0.1) || 0; m[14] = z; return m; };
    function pose(f, x, z, yaw, t, bones) {
      const c = clips[$("pose").value], n = 16 * c.bones;
      const u = (t + f.i * 0.37) / c.step, a = Math.floor(u) % c.frames, b = (a + 1) % c.frames, w = u - Math.floor(u);
      const at = root(x, z, yaw);
      for (let k = 0; k < c.bones; k++) {
        const o = 16 * k, m = new Float32Array(16);
        for (let q = 0; q < 16; q++) m[q] = c.m[a * n + o + q] * (1 - w) + c.m[b * n + o + q] * w;
        bones.set(M.multiply(at, m), o);
      }
      return { bones, rest, bound: { centre: [x, bones[13] + 0.02, z], radius: 1.35 } };
    }
    const spread = (n) => (n === 1 ? [[0, 0]] : Array.from({ length: n }, (_, i) => { const s = Math.ceil(Math.sqrt(n)); return [(i % s - (s - 1) / 2) * 1.25, (Math.floor(i / s) - (Math.ceil(n / s) - 1) / 2) * 1.25]; }));
    const wide = (n) => (n === 1 ? 0.62 : n === 4 ? 1.55 : 2.9);
    // how: "cubes", "shader", "both" or "none"
    function bodies(how, t) {
      const out = [];
      const at = spread(fighters.length);
      for (const f of fighters) for (const [kind, side] of how === "both" ? [["cubes", -1], ["shader", 1]] : how === "none" ? [] : [[how, 0]]) {
        const key = `bones${side}`, bones = f[key] || (f[key] = new Float32Array(16 * 18));
        const p = pose(f, SPOT[0] - side * wide(fighters.length) + at[f.i][0], SPOT[1] + at[f.i][1], 0, t, bones);
        if (kind === "cubes") f.sets.forEach((_, l) => out.push({ id: CUBES + 8 * f.i + l, ...p, f, kind }));
        else out.push({ id: SHADER + f.i, ...p, f, kind });
      }
      return out;
    }

    // ---- the frame ----
    const cam = { yaw: Math.PI + 0.25, pitch: 0.08, far: 3.3 };
    const torches = [[-2.6, 1.9, -4.4], [2.6, 1.9, -4.4], [0, 2.1, -8.6], [-3.4, 1.9, -8]];
    function frame(how, t) {
      const target = [SPOT[0], 1, SPOT[1]], w = canvas.clientWidth, h = canvas.clientHeight;
      const eye = [target[0] + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.far, target[1] + Math.sin(cam.pitch) * cam.far, target[2] + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.far];
      const night = $("light").value === "night";
      return {
        eye, view: M.lookAt(eye, target, [0, 1, 0]), proj: M.perspective(0.9, w / h, 0.05, 100), bodies: bodies(how, t), light: Sky.at(night ? 23 : 9.5),
        flameKnee: 0.8, flameLights: night ? torches.map((p, i) => ({ p, color: [1.0, 0.56, 0.24].map((c) => c * 2.2), power: 4, reach: 9, key: `torch${i}`, skip: null, kind: "torch", size: 0.1 })) : [],
      };
    }
    let last = null, clock = 0, before = performance.now(), busy = false, frames = 0, since = before;
    function tick(now) {
      requestAnimationFrame(tick);
      if (busy) return;
      if (!STILL && !window.LAB_HOLD) clock += Math.min(0.1, (now - before) / 1000);
      before = now;
      paint();
      frames++;
      if (now - since > 500) { $("fps").textContent = `${Math.round((frames * 1000) / (now - since))} frames a second`; frames = 0; since = now; }
    }
    function paint() {
      last = frame($("show").value, clock);
      Render.draw(r, last);
      tags();
    }
    function tags() {
      const vp = M.multiply(last.proj, last.view), n = fighters.length, both = $("show").value === "both";
      for (const [id, kind, side] of [["tagA", "cubes", -1], ["tagB", "shader", 1]]) {
        const el = $(id), on = both || $("show").value === kind;
        el.style.display = on ? "" : "none";
        if (!on) continue;
        const p = [SPOT[0] - (both ? side * wide(n) : 0), 2.02, SPOT[1]], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
        const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w;
        el.style.transform = `translate(${Math.round((x * 0.5 + 0.5) * canvas.clientWidth)}px, ${Math.round(Math.max(4, (0.5 - y * 0.5) * canvas.clientHeight - 30))}px) translateX(-50%)`;
      }
    }

    // ---- a wound ----
    // The voxel a click meets: the nearest to the eye of those the ray passes
    // within a voxel of, each where its bones put it now
    const place3 = (b, v, g) => {
      const o = LAB.origins, one = (bone) => { const m = 16 * bone, q = [0, 1, 2].map((k) => v[k + 1] * metre + rest[3 * g.bone + k] - rest[3 * bone + k]); return [0, 1, 2].map((k) => b.bones[m + k] * q[0] + b.bones[m + 4 + k] * q[1] + b.bones[m + 8 + k] * q[2] + b.bones[m + 12 + k]); };
      const p = one(g.bone);
      if (!g.w) return p;
      const q = one(g.bone2);
      return p.map((x, k) => x * (1 - g.w) + q[k] * g.w);
    };
    function pick(x, y) {
      const inv = M.invert(M.multiply(last.proj, last.view)), eye = last.eye;
      const q = [0, 1, 2, 3].map((k) => inv[k] * x + inv[4 + k] * y + inv[8 + k] * 0.5 + inv[12 + k]);
      let d = [0, 1, 2].map((k) => q[k] / q[3] - eye[k]);
      const len = Math.hypot(...d);
      d = d.map((c) => c / len);
      let best = null;
      const done = new Set();
      for (const b of last.bodies) {
        if (done.has(b.bones)) continue;
        done.add(b.bones);
        b.f.sets.forEach((set, l) => {
          const w = V.weights(set, LAB.origins, skin);
          let i = -1;
          for (const v of set.voxels.values()) {
            i++;
            const p = place3(b, [v.part, v.x, v.y, v.z], { bone: w.bone[i], bone2: w.bone2[i], w: w.w[i] });
            const e = p.map((c, k) => c - eye[k]), t = e[0] * d[0] + e[1] * d[1] + e[2] * d[2];
            if (Math.hypot(e[0] - d[0] * t, e[1] - d[1] * t, e[2] - d[2] * t) > metre * 0.75) continue;
            if (!best || t < best.t) best = { t, f: b.f, l, v, bone: w.bone[i], b };
          }
        });
      }
      if (!best) return null;
      // the shot's way in the body's rest pose, by the bone it struck
      const m = 16 * best.bone, B = best.b.bones;
      best.way = [0, 1, 2].map((k) => B[m + 4 * k] * d[0] + B[m + 4 * k + 1] * d[1] + B[m + 4 * k + 2] * d[2]);
      return best;
    }
    // Voxels gone along the way, crushed round it, blood round that; then
    // both ways of drawing told, each timed
    function wound(f, at, way, gun) {
      const G = { rifle: [1.3, 2.4, 14], shotgun: [2.6, 4.0, 5], cut: [0, 0, 0] }[gun], o = LAB.origins, touched = new Set(), list = [];
      const c0 = [0, 1, 2].map((k) => at[k + 1] + o[at[0]][k]);
      const dent = V.dentCode(...way.map((c) => (Math.abs(c) > 0.4 ? Math.sign(c) : 0)));
      f.sets.forEach((set, l) => {
        for (const v of [...set.voxels.values()]) {
          const e = [v.x + o[v.part][0] - c0[0], v.y + o[v.part][1] - c0[1], v.z + o[v.part][2] - c0[2]];
          let d, wet;
          if (gun === "cut") {
            if (v.part !== at[0]) continue;
            d = Math.abs(e[1]); wet = 5;
            if (d <= 1) V.remove(set, v.part, v.x, v.y, v.z);
          } else {
            const t = e[0] * way[0] + e[1] * way[1] + e[2] * way[2];
            if (t < -4 || t > G[2] + 3) continue;
            d = Math.hypot(...e.map((c, k) => c - way[k] * Math.max(0, Math.min(G[2], t))));
            const r0 = G[0] * (0.85 + 0.3 * ((Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7) * 43758.5) % 1));
            wet = G[1] + 2.5;
            if (d <= r0) V.remove(set, v.part, v.x, v.y, v.z);
            else if (d <= G[1] && v.state !== 1) V.put(set, v.part, v.x, v.y, v.z, v.tissue, 1, v.rgb || null, dent);
          }
          if (d > wet) continue;
          const now = set.voxels.get(V.key(v.part, v.x, v.y, v.z)) || null, k = V.key(v.part, v.x, v.y, v.z);
          const level = Math.max(1, Math.min(3, Math.round(3.6 - (3 * d) / wet)));
          if (now) f.blood[l].set(k, Math.max(level, f.blood[l].get(k) || 0)); else f.blood[l].delete(k);
          touched.add(l);
          list.push([v.part, v.x, v.y, v.z, now, now ? f.blood[l].get(k) : 0]);
        }
      });
      return { layers: [...touched], list };
    }
    function redraw(f, w, wait = false) {
      if (wait) settle();
      let t = performance.now();
      for (const l of w.layers) cubes(f, l);
      f.cutMs = performance.now() - t;
      if (wait) { settle(); f.cutAll = performance.now() - t; }
      t = performance.now();
      for (const e of w.list) Limbs.set(f.vol, ...e);
      Limbs.flush(r, f.vol);
      f.volMs = performance.now() - t;
      if (wait) { settle(); f.volAll = performance.now() - t; }
    }

    // ---- the measure ----
    const pixel = new Uint8Array(4), gl = r.gl;
    const settle = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // (waits until the graphics card has drawn everything)
    const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
    const breath = () => new Promise((ok) => setTimeout(ok, 0));
    async function measure(size = [3456, 2000], reps = 5, most = 24) {
      busy = true;
      $("measure").disabled = true;
      const old = { show: $("show").value, count: $("count").value, light: $("light").value, pose: $("pose").value, figure: $("figure").value, cam: { ...cam } };
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = `${size[0] / dpr}px`;
      canvas.style.height = `${size[1] / dpr}px`;
      const rows = [];
      const cases = window.LAB_CASES || [["One body, close up", 1, "day", 1.15, 2], ["One body, a few steps off", 1, "day", 4, 2], ["4 bodies", 4, "day", 5, 2], ["16 bodies", 16, "day", 8, 2], ["16 bodies, night, 4 torches", 16, "night", 8, 2]];
      $("pose").value = "Run";
      let n = 0;
      for (const [name, count, light, far, figure] of cases) {
        $("say").textContent = `Measuring: ${name.toLowerCase()} (${++n} of ${cases.length})`;
        await breath();
        $("light").value = light;
        Object.assign(cam, { yaw: Math.PI + 0.35, pitch: 0.12, far });
        crowd(count, figure);
        // (the shader both ways: its boxes cut fine, and left bigger)
        const fine = fighters.map((f) => f.vol), big = fighters.map((f) => Limbs.volume(f.sets, LAB.origins, skin, rest, LAB.figures[figure].palette, 0));
        const use = (vols) => vols.forEach((v, i) => Limbs.show(r, SHADER + i, v));
        const ms = { none: [], cubes: [], shader: [], big: [] };
        let t = 0;
        const run = (how, k) => {
          if (how === "big") use(big);
          if (how === "shader") use(fine);
          settle();
          const at = performance.now();
          for (let i = 0; i < k; i++) Render.draw(r, frame(how === "big" ? "shader" : how, (t += 0.016)));
          settle();
          return (performance.now() - at) / k;
        };
        for (const how of Object.keys(ms)) run(how, 2);
        const k = Math.max(2, Math.min(most, Math.round(250 / run("cubes", 2))));
        for (let q = 0; q < reps; q++) for (const how of q % 2 ? ["big", "shader", "cubes", "none"] : ["none", "cubes", "shader", "big"]) { ms[how].push(run(how, k)); await breath(); }
        const base = median(ms.none);
        rows.push({ name, base, cubes: median(ms.cubes) - base, shader: median(ms.shader) - base, big: median(ms.big) - base });
        use(fine);
        for (const v of big) Limbs.drop(r, v);
      }
      // a wound: what the page's own thread does for one, either way
      $("say").textContent = "Measuring: wounds";
      await breath();
      const woundMs = { cubes: [], shader: [] }, woundAll = { cubes: [], shader: [] };
      for (let q = 0; q < 24; q++) {
        const f = fighters[q % fighters.length], shell = [...f.sets[f.sets.length > 1 ? 1 : 0].voxels.values()];
        const v = shell[Math.floor((shell.length * ((q * 0.618) % 1)))];
        redraw(f, wound(f, [v.part, v.x, v.y, v.z], [0, 0, -Math.sign(v.z || 1)], "rifle"), true);
        woundAll.cubes.push(f.cutAll); woundAll.shader.push(f.volAll);
        woundMs.cubes.push(f.cutMs); woundMs.shader.push(f.volMs);
        if (q % 6 === 5) await breath();
      }
      canvas.style.width = canvas.style.height = "";
      for (const id of ["show", "count", "light", "pose", "figure"]) $(id).value = old[id];
      Object.assign(cam, old.cam);
      crowd(Number(old.count), Number(old.figure));
      $("say").textContent = "";
      $("measure").disabled = false;
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      busy = false;
      return { gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown", size, rows, wound: { cubes: median(woundMs.cubes), shader: median(woundMs.shader) }, whole: { cubes: median(woundAll.cubes), shader: median(woundAll.shader) } };
    }
    function report(m) {
      const f = (x) => `${Math.max(0, x).toFixed(x < 1 ? 2 : 1)} ms`;
      $("how").textContent = `Milliseconds added to a frame by the bodies at ${m.size.join(" × ")} pixels, shadows and light included, all in power armour and running. The rest of the frame is left out. The last two rows are what one bullet wound costs, once. Graphics: ${m.gpu}.`;
      $("thead").innerHTML = "<tr><th>What is drawn</th><th>Cubes</th><th>Shader, small boxes</th><th>Shader, big boxes</th></tr>";
      const rows = [...m.rows, { name: "One wound: the page's work", ...m.wound }, { name: "One wound: with the graphics card's", ...m.whole }];
      const cell = (q, x) => (x === undefined ? "<td></td>" : `<td>${x === Math.min(q.cubes, q.shader, q.big ?? Infinity) ? `<b>${f(x)}</b>` : f(x)}</td>`);
      $("rows").innerHTML = rows.map((q) => `<tr><td>${q.name}</td>${cell(q, q.cubes)}${cell(q, q.shader)}${cell(q, q.big)}</tr>`).join("");
      $("results").classList.add("on");
      window.LAB_RESULT = [`Shader bodies, ${m.size.join("x")}, ${m.gpu}`, ...rows.map((q) => `${q.name}: cubes ${f(q.cubes)}, shader ${f(q.shader)}${q.big === undefined ? "" : `, with big boxes ${f(q.big)}`}${q.base ? ` (rest of the frame ${f(q.base)})` : ""}`)].join("\n");
    }

    // ---- the controls ----
    const again = () => crowd(Number($("count").value), Number($("figure").value));
    const far = { 1: 3.3, 4: 6, 16: 10 };
    $("count").onchange = () => { cam.far = far[$("count").value]; again(); };
    $("figure").onchange = again;
    $("heal").onclick = again;
    $("measure").onclick = async () => report(await measure());
    $("close").onclick = () => $("results").classList.remove("on");
    $("copy").onclick = async () => { try { await navigator.clipboard.writeText(window.LAB_RESULT); $("copy").textContent = "Copied"; } catch { $("copy").textContent = "Copying was refused"; } setTimeout(() => ($("copy").textContent = "Copy results"), 2000); };
    let drag = null;
    canvas.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 5) { cam.yaw -= dx * 0.008; cam.pitch = Math.max(-0.25, Math.min(1.3, cam.pitch + dy * 0.006)); }
    };
    canvas.onpointercancel = () => (drag = null);
    const shoot = (x, y) => {
      const hit = pick(x, y);
      if (!hit) return null;
      redraw(hit.f, wound(hit.f, [hit.v.part, hit.v.x, hit.v.y, hit.v.z], hit.way, $("gun").value));
      $("say").textContent = `That wound took the page ${hit.f.cutMs.toFixed(1)} ms to redraw as cubes, ${hit.f.volMs.toFixed(1)} ms for the shader.`;
      return hit;
    };
    canvas.onpointerup = (e) => {
      const tap = drag && drag.moved <= 5;
      drag = null;
      if (!tap || busy) return;
      const b = canvas.getBoundingClientRect();
      shoot(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    };
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); cam.far = Math.max(0.7, Math.min(11, cam.far * Math.exp(e.deltaY * 0.001))); }, { passive: false });

    again();
    window.LAB_TOOLS = { r, cam, paint, shoot, measure, report, frame, fighters: () => fighters, clock: (t) => (clock = t), wound, redraw };
    $("say").textContent = "Click a body to shoot it: both take the same wound. Drag to turn, scroll to come closer.";
    if (!window.LAB_HOLD) requestAnimationFrame(tick);
    window.LAB_READY = true;
  };
  start().catch((e) => { console.error(e); $("say").textContent = `The page could not start: ${e.message}`; });
}
