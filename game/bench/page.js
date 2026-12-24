// The movement bench's page: the list of clips, the clip playing on each
// side, and what of the body stands in itself marked on it.
(() => {
  const $ = (id) => document.getElementById(id), MARK = [255, 60, 30];
  const unzip = async (b64) => new Response(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  const cam = { yaw: 0.75, pitch: 0.12, far: 3.1 };
  let clipAt = 0, frame = 0, playing = !matchMedia("(prefers-reduced-motion: reduce)").matches, sides = [], dirty = true;

  // One side: a client in a window of its own, its renderer on its canvas
  async function open(key, data) {
    const pane = $(`pane-${key}`), canvas = pane.querySelector("canvas");
    // (its own globals; what it lacks, the page's: functions of the page's
    // window must be called on it)
    const own = Object.create(null), win = new Proxy(own, {
      has: () => true,
      get: (o, k) => { if (k === Symbol.unscopables) return undefined; if (k in o) return o[k]; const v = globalThis[k]; return typeof v === "function" && !v.prototype ? v.bind(globalThis) : v; },
      set: (o, k, v) => { o[k] = v; return true; },
    });
    own.window = win;
    (0, eval)(await unzip(window.BENCH.sides[key]))(win);
    if (own.Core && own.Core.load) await own.Core.load();
    const { Bench, Render, Place, Sky, Voxels, Attack, Weapons, Mat, Paint, Camera } = win, B = Bench.make(data);
    void Paint;
    const r = Render.create(canvas);
    if (r.failed) throw new Error("this browser does not offer WebGL 2");
    Render.setVoxelSize(r, B.metre);
    const place = Place.build(Place.parse(Place.FLAT_TEXT));
    Render.setPlace(r, Place.mesh(place), place.plan.materials, place.field, null, null);
    Render.setSkyMap(r, Sky.map(place));
    const origins = data.origins, S = { key, pane, canvas, B, inside: Bench.insides(B), through: Bench.pierced(B), kept: new Map(), marked: [], shown: null };
    const BODY = 10, SUIT = 11, ITEM = 12, zeros = new Float32Array(3 * 32);
    // the body, light clay so the marks stand out, its suit over it
    const clay = Voxels.COLORS.map((c, i) => (i === 0 ? [206, 186, 166] : c)), exposed = Voxels.exposed(B.set, origins, B.skin, undefined, { palette: clay });
    Render.setBody(r, BODY, exposed);
    S.exposed = exposed;
    S.wear = (suit) => {
      Render.dropBody(r, SUIT); S.suit = false;
      if (!suit) return;
      const set = Voxels.create();
      for (const [, p, x, y, z, a, b, c] of data.bodies.male.suits[suit]) Voxels.put(set, p, x, y, z, 0, 0, [a, b, c], 0);
      Render.setBody(r, SUIT, Voxels.exposed(set, origins, B.skin)); S.suit = true;
    };
    const item = (id, row) => {
      if (S.shown === id) return;
      S.shown = id;
      const set = Voxels.create();
      for (const v of Weapons.model(row, B.mm, id)) Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb);
      Render.setBody(r, ITEM, Voxels.exposed(set, null, null));
    };
    // the hands on a gun (Grips), in place of the body's own
    const foreBones = [0, 1].map(() => new Float32Array(16 * 32)), gripBones = [0, 1].map(() => new Float32Array(16 * 32));
    const grips = (f, bodies) => {
      if (!win.Grips || !win.Gun.hands) return;
      win.Gun.hands(B.rig, f.bones, f.held.gun, itemBones, B.metre).forEach((h, k) => {
        const id = ITEM + 1 + k, key = `${h.kind}|${h.side}|${h.size}`;
        if (S[`grip${k}`] !== key) {
          S[`grip${k}`] = key;
          const set = Voxels.create();
          for (const v of win.Grips.voxels(h.kind, h.side, h.size, [206, 170, 140], [212, 178, 148])) Voxels.put(set, 0, v.x, v.y, v.z, 0, 0, v.rgb);
          Render.setBody(r, id, Voxels.exposed(set, null, null));
        }
        bodies.push({ id, bones: win.Grips.matrix(itemBones, h.at, B.metre, gripBones[k]), rest: zeros });
        const own = new Set(bodies[0].hide || []); B.rig.parts.forEach((q, i) => { if (q.id.startsWith(`${h.side}-hand`) || q.id.startsWith(`${h.side}-fingers`)) own.add(i); });
        for (const b of bodies) if (b.id === BODY || b.id === SUIT) b.hide = own;
      });
    };
    // clip i whole: its frames, and each one's figures as they are asked
    S.clip = (i) => {
      if (!S.kept.has(i)) { if (S.kept.size > 12) S.kept.delete(S.kept.keys().next().value); S.kept.set(i, { frames: Bench.record(B.clips[i]), figures: [] }); }
      return S.kept.get(i);
    };
    S.figure = (c, n) => c.figures[n] || (c.figures[n] = { ...S.inside(c.frames[n].bones, true), blade: S.through(c.frames[n].bones, c.frames[n].held).count });
    const itemBones = new Float32Array(16 * 32);
    const heldAt = (f) => {
      if (f.held.gun) { win.Gun.matrix(B.rig, f.bones, f.held.gun, B.metre, itemBones); return itemBones; }
      return Attack.itemMatrix(B.rig, f.bones, f.held.row, B.metre, itemBones, f.held.hand);
    };
    S.draw = (i, n, mark) => {
      const c = S.clip(i), f = c.frames[Math.min(n, c.frames.length - 1)], fig = S.figure(c, Math.min(n, c.frames.length - 1));
      const old = S.marked;
      S.marked = mark ? [...fig.hit].map((v) => exposed.instance[v]).filter((k) => k >= 0) : [];
      if (old.length || S.marked.length) Render.tintBody(r, BODY, [...old.map((k) => ({ i: k, rgb: exposed.colors.subarray(3 * k, 3 * k + 3) })), ...S.marked.map((k) => ({ i: k, rgb: MARK }))]);
      const hips = 3, at = [f.bones[16 * hips + 12], Math.max(0.35, f.bones[16 * hips + 13] * 0.55 + 0.45), f.bones[16 * hips + 14]];
      const bodies = [{ id: BODY, bones: f.bones, rest: B.rest }];
      if (S.suit) bodies.push({ id: SUIT, bones: f.bones, rest: B.rest });
      if (f.held) { item(f.held.id, f.held.row); bodies.push({ id: ITEM, bones: heldAt(f), rest: zeros }); if (f.held.gun) grips(f, bodies); }
      if (cam.first) {
        if (f.held && f.held.gun && win.Grips) for (const [k, sd] of [["right"], ["left"]].map((v, q) => [q, v[0]])) {
          // (its own forearms, as main.js draws them so near)
          const bone = B.rig.parts.findIndex((q) => q.id === `lower-${sd}-arm`), id = ITEM + 4 + k;
          if (!S[`fore${k}`]) {
            S[`fore${k}`] = true;
            const set = Voxels.create();
            for (const v of win.Grips.fine([...B.set.voxels.values()].filter((v) => v.part === bone).map((v) => ({ x: v.x, y: v.y, z: v.z, rgb: [208, 174, 144] })))) Voxels.put(set, 0, v.x, v.y, v.z, 0, 0, v.rgb);
            Render.setBody(r, id, Voxels.exposed(set, null, null));
          }
          for (const b of bodies) if (b.id === BODY) b.hide = new Set([...(b.hide || []), bone]);
          bodies.push({ id, bones: win.Grips.fineMatrix(f.bones, bone, B.metre, foreBones[k]), rest: zeros });
        }
        // (through its own eyes: the game's own camera and hidden parts)
        const p = f.look ? f.look.pitch : 0, hide = Camera.hidden(B.rig.parts.map((q) => q.id), { firstPerson: true });
        const e = Camera.firstPersonEye([0, win.Move.C.EYE, 0], p, 0, null);
        for (const b of bodies) if (b.id === BODY || b.id === SUIT) { b.hide = new Set([...hide, ...(b.hide || [])]); b.clear = 1; }
        Render.draw(r, { eye: e, view: Mat.lookAt(e, [e[0], e[1] + Math.sin(p), e[2] - Math.cos(p)], [0, 1, 0]), proj: Mat.perspective(Math.PI / 2, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.05, 100), bodies, clear: Camera.clear(null), light: Sky.at(10.5) });
        return;
      }
      const eye = [at[0] + Math.sin(cam.yaw + Math.PI) * Math.cos(cam.pitch) * cam.far, Math.max(0.05, at[1] + Math.sin(cam.pitch) * cam.far), at[2] + Math.cos(cam.yaw + Math.PI) * Math.cos(cam.pitch) * cam.far];
      Render.draw(r, { eye, view: Mat.lookAt(eye, at, [0, 1, 0]), proj: Mat.perspective(0.75, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.05, 100), bodies, light: Sky.at(10.5) });
      const say = pane.querySelector("span"), clear = !fig.count && !fig.blade;
      say.className = clear ? "ok" : "";
      say.textContent = clear ? "Clear of itself" : [fig.count ? `${fig.count} voxels inside the body` : "", fig.blade ? `${fig.blade} cm of weapon inside it` : ""].filter(Boolean).join(", ");
    };
    pane.hidden = false;
    return S;
  }

  const length = () => sides[0].clip(clipAt).frames.length;
  function choose(i) {
    clipAt = i; frame = 0; dirty = true;
    for (const b of $("clips").querySelectorAll("button")) b.setAttribute("aria-current", String(Number(b.dataset.i) === i));
    $("at").max = length() - 1;
  }
  function list(clips) {
    const box = $("clips");
    let group = null;
    clips.forEach((c, i) => {
      if (c.group !== group) { group = c.group; const h = document.createElement("h2"); h.textContent = group; box.append(h); }
      const b = document.createElement("button");
      b.dataset.i = i; b.textContent = c.name[0].toUpperCase() + c.name.slice(1); b.dataset.find = `${c.group} ${c.name} ${c.variant || ""}`.toLowerCase();
      b.onclick = () => choose(i);
      box.append(b);
    });
    $("find").oninput = () => {
      const words = $("find").value.toLowerCase().split(/\s+/).filter(Boolean);
      let head = null, any = false;
      for (const e of [...box.children, null]) {
        if (!e || e.tagName === "H2") { if (head) head.hidden = !any; head = e; any = false; continue; }
        e.hidden = !words.every((w) => e.dataset.find.includes(w));
        any = any || !e.hidden;
      }
    };
  }
  function paint() {
    const n = Math.floor(frame), mark = $("mark").checked;
    for (const S of sides) if (!S.pane.hidden) S.draw(clipAt, n, mark);
    $("at").value = n;
    $("clock").textContent = `${(n / 60).toFixed(2)} s`;
    $("play").textContent = playing ? "Pause" : "Play";
  }
  const pause = (n) => { playing = false; if (n !== undefined) frame = Math.max(0, Math.min(length() - 1, n)); dirty = true; };

  async function start() {
    const data = JSON.parse(await unzip(window.BENCH.data));
    sides = [await open("now", data)];
    list(sides[0].B.clips);
    if (window.BENCH.sides.before) sides.push(await open("before", data));
    else $("bothl").hidden = true;
    choose(Math.max(0, sides[0].B.clips.findIndex((c) => c.group === "Katana, two hands" && c.name === "light, forward")));
    $("play").onclick = () => { playing = !playing; dirty = true; };
    $("back").onclick = () => pause(Math.floor(frame) - 1);
    $("on").onclick = () => pause(Math.floor(frame) + 1);
    $("at").oninput = () => pause(Number($("at").value));
    $("mark").onchange = () => (dirty = true);
    $("wear").onchange = () => { for (const S of sides) S.wear($("wear").value); dirty = true; };
    $("both").onchange = () => { $("pane-before").hidden = !$("both").checked; dirty = true; };
    $("worst").onclick = () => {
      // (the side with the most to see: the first shown)
      const S = sides.find((s) => s.key === "before" && !s.pane.hidden) || sides[0], c = S.clip(clipAt);
      let best = 0, most = -1;
      c.frames.forEach((_, n) => { const f = S.figure(c, n), k = f.count + 4 * f.blade; if (k > most) { most = k; best = n; } });
      pause(best);
    };
    addEventListener("keydown", (e) => {
      if (/INPUT|SELECT/.test(e.target.tagName) && e.target.type !== "range" && e.target.type !== "checkbox") return;
      if (e.code === "Space" && e.target.tagName !== "BUTTON") { playing = !playing; e.preventDefault(); }
      if (e.target.type === "range") return;
      if (e.code === "ArrowLeft") pause(Math.floor(frame) - 1);
      if (e.code === "ArrowRight") pause(Math.floor(frame) + 1);
    });
    for (const { canvas } of sides) {
      let drag = null;
      canvas.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
      canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
      canvas.onpointermove = (e) => {
        if (!drag) return;
        cam.yaw -= (e.clientX - drag[0]) * 0.008; cam.pitch = Math.max(-0.2, Math.min(1.45, cam.pitch + (e.clientY - drag[1]) * 0.006));
        drag = [e.clientX, e.clientY]; dirty = true;
      };
      canvas.addEventListener("wheel", (e) => { e.preventDefault(); cam.far = Math.max(0.8, Math.min(9, cam.far * Math.exp(e.deltaY * 0.001))); dirty = true; }, { passive: false });
    }
    new ResizeObserver(() => (dirty = true)).observe($("stage"));
    window.BENCH_TOOLS = { cam, choose, sides, show: (i, n) => { choose(i); pause(n); paint(); }, paint };
    let was = performance.now();
    const tick = (now) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - was) / 1000);
      was = now;
      if (window.BENCH_HOLD) return;
      if (playing) { frame += dt * 60 * Number($("speed").value); if (frame >= length()) frame = 0; dirty = true; }
      if (dirty) { dirty = false; paint(); }
    };
    if (!window.BENCH_HOLD) requestAnimationFrame(tick);
    window.BENCH_READY = true;
  }
  start().catch((e) => { console.error(e); $("pane-now").querySelector("span").textContent = `The bench could not start: ${e.message}`; });
})();
