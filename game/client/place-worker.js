// Load in the background: a new place's faces drawn off the page's thread.
// The server serves this as `/place-worker.js`, after place.js (and
// `self.window = self`). When the `place` frame brings a new plan the page
// builds it a slice at a time (Place.later) and sends the same text here;
// the worker builds it too and draws its chunks (Place.mesh), nearest the
// player first, a few at a time, each packed as the renderer uploads it
// (Place.pack), its buffers handed over, not copied. The page puts them
// on the GPU as they come.
//
// Messages in: `build` { id, text, focus ([x, z] m, or null: the plan's
// `player` anchor) }, `focus` { id, at } (the chunks still to draw sorted
// again from there: the page's player once it is placed), `stop` { id }.
// Out: `chunks` { id, chunks }, `done` { id, count, digest, ms },
// `error` { id, message }.
//
// In the page's own script (game.js) this file does nothing.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  (() => {
    const FIRST = 4; // chunks in the first batch; each batch after twice the last (up to MOST)
    const MOST = 48;
    let job = null; // { id, b, left (keys still to draw), focus, batch, t0 }
    const P = window.Place;
    // every chunk key the place can have: each block's, and each over the
    // field (a grate's bars are laid on a floor in the field)
    function keysOf(b) {
      const keys = new Set(), CH = P.chunkMm(b), f = b.plan.field;
      for (let id = 0; id < b.count; id++) keys.add(P.chunkKey(b, id));
      for (let x = Math.floor(f[0] / CH); x <= Math.floor((f[3] - 1) / CH); x++) for (let z = Math.floor(f[2] / CH); z <= Math.floor((f[5] - 1) / CH); z++) keys.add(`${x},${z}`);
      return [...keys];
    }
    function sortFrom(j) {
      const CH = P.chunkMm(j.b) / 1000, [fx, fz] = j.focus;
      const d = (key) => { const [x, z] = key.split(",").map(Number); return Math.hypot((x + 0.5) * CH - fx, (z + 0.5) * CH - fz); };
      const ds = new Map(j.left.map((k) => [k, d(k)]));
      j.left.sort((a, c) => ds.get(a) - ds.get(c));
    }
    function next() {
      const j = job;
      if (!j) return;
      if (!j.left.length) {
        self.postMessage({ t: "done", id: j.id, count: j.b.count, digest: j.b.digest, ms: performance.now() - j.t0 });
        job = null;
        return;
      }
      const keys = new Set(j.left.splice(0, j.batch));
      j.batch = Math.min(MOST, j.batch * 2);
      try {
        const chunks = P.mesh(j.b, { keys }).filter((m) => m.faces > 0).map(P.pack);
        const moved = [];
        for (const c of chunks) moved.push(c.data, c.index.buffer);
        self.postMessage({ t: "chunks", id: j.id, chunks }, moved);
      } catch (e) {
        self.postMessage({ t: "error", id: j.id, message: String((e && e.message) || e) });
        job = null;
        return;
      }
      setTimeout(next, 0); // (a `focus` or `stop` heard between batches)
    }
    self.onmessage = (e) => {
      const m = e.data;
      if (m.t === "stop") { if (job && job.id === m.id) job = null; return; }
      if (m.t === "focus") {
        if (job && job.id === m.id && Array.isArray(m.at)) { job.focus = m.at; sortFrom(job); }
        return;
      }
      if (m.t !== "build") return;
      const t0 = performance.now();
      try {
        const b = P.build(P.parse(m.text));
        const a = P.anchor(b, "player");
        job = { id: m.id, b, left: keysOf(b), focus: Array.isArray(m.focus) ? m.focus : a ? [a.pos[0], a.pos[2]] : [0, 0], batch: FIRST, t0 };
        sortFrom(job);
      } catch (e) {
        self.postMessage({ t: "error", id: m.id, message: String((e && e.message) || e) });
        job = null;
        return;
      }
      next();
    };
  })();
}
