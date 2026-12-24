// Load in the background: a new place's faces drawn off the page's thread.
// The server serves this as `/place-worker.js`, after place.js and lod.js (and
// `self.window = self`). When the `place` frame brings a new plan the page
// builds it a slice at a time (Place.later) and sends the same text here;
// the worker builds it too and draws its chunks (Place.mesh), nearest the
// player first, a few at a time, each packed as the renderer uploads it
// (Place.pack), its buffers handed over, not copied. The page puts them
// on the GPU as they come.
//
// Messages in: `build` { id, text (or `path`: fetched here, a match's page asking before it has joined), lod, sharedQuads, changes (the damage it has:
// [block, level, drop]), focus ([x, z] m, or null: the plan's `player` anchor) }, `focus` { id, at, y } (the chunks still to draw sorted
// again from there: the page's player once it is placed), `stop` { id },
// `redraw` { id, seq, keys, rows, skip, loose }.
// Out: `text` { id, text } (one fetched by `path`, for the page), `chunks` { id, chunks }, `done` { id, count, digest, ms },
// `error` { id, message }, `redrawn` { id, seq, keys, chunks },
// `redrawFailed` { id, message }.
//
// The place is kept once drawn. A fight's changes come as `redraw`: the
// blocks changed since the last (Place.stirrings), the chunks to draw again,
// the blocks a piece still falling has (`skip`: drawn by itself) and the
// mechanisms come loose. Asks that wait are drawn as one, as the newest
// has it; `redrawn` answers them all up to `seq`, naming the chunks drawn
// (one with nothing left in it has no mesh).
//
// In the page's own script (game.js) this file does nothing.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  (() => {
    const FIRST = 4; // chunks in the first batch; each batch after twice the last (up to MOST)
    const MOST = 48;
    let kept = null; // the last place built, { id, b, … } (the job's), its changes made as the page tells
    let ask = null; // the redraw waiting: { seq, keys, skip }
    let coming = null; // a build whose text is being fetched: its message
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
    function pack(j, keys, skip = null) {
      const meshes = P.mesh(j.b, { keys, skip, sharedQuads: j.sharedQuads }).filter((m) => m.faces > 0);
      if (!j.size) return meshes.map(P.pack);
      // Split before packing. The page can upload each cube as-is and only
      // keeps the ground subset for coarse LOD. Keep the original key so an
      // edit can supersede all the cubes of a column, including ones in flight.
      const chunks = [];
      for (const m of meshes) {
        for (const piece of window.Lod.split([m], j.size)) {
          const c = P.pack(piece);
          c.box = piece.box;
          c.ground = window.Lod.ground(piece, j.b.groundCount);
          chunks.push(c);
        }
      }
      // When a column spans hundreds of floors the first frame should see
      // the surfaces near the player, even if the rest take several frames.
      const eye = [j.focus[0], j.y, j.focus[1]];
      const distance = (c) => {
        let d = 0;
        for (let k = 0; k < 3; k++) d += Math.max(c.lo[k] - eye[k], 0, eye[k] - c.hi[k]) ** 2;
        return d;
      };
      return chunks.sort((a, b) => distance(a) - distance(b));
    }
    function buffersOf(chunks) {
      const moved = [];
      for (const c of chunks) {
        moved.push(c.data);
        if (c.index) moved.push(c.index.buffer);
        const g = c.ground;
        if (g) moved.push(g.pos.buffer, g.uv.buffer, g.info.buffer, g.block.buffer);
      }
      return moved;
    }
    function redraw() {
      const a = ask;
      ask = null;
      if (!a) return;
      try {
        const chunks = pack(kept, a.keys, a.skip);
        self.postMessage({ t: "redrawn", id: kept.id, seq: a.seq, keys: [...a.keys], chunks }, buffersOf(chunks));
      } catch (e) {
        self.postMessage({ t: "redrawFailed", id: kept.id, message: String((e && e.message) || e) });
      }
    }
    function next() {
      const j = job;
      if (!j) return;
      if (!j.left.length) {
        self.postMessage({ t: "done", id: j.id, count: j.b.count, digest: j.b.digest, ms: performance.now() - j.t0 });
        job = null;
        P.hideRest(j.b); // (kept for the redraws, but not the tables only drawing all of it needs)
        return;
      }
      const keys = new Set(j.left.splice(0, j.batch));
      j.batch = Math.min(MOST, j.batch * 2);
      try {
        const chunks = pack(j, keys);
        self.postMessage({ t: "chunks", id: j.id, chunks }, buffersOf(chunks));
      } catch (e) {
        self.postMessage({ t: "error", id: j.id, message: String((e && e.message) || e) });
        job = null;
        return;
      }
      setTimeout(() => { if (job === j) next(); }, 0); // (a `focus` or `stop` heard between batches)
    }
    self.onmessage = (e) => {
      const m = e.data;
      if (m.t === "stop") { if (coming && coming.id === m.id) coming = null; if (job && job.id === m.id) job = null; return; }
      if (m.t === "focus") {
        if (coming && coming.id === m.id && Array.isArray(m.at)) { coming.focus = m.at; coming.y = m.y; return; }
        if (job && job.id === m.id && Array.isArray(m.at)) { job.focus = m.at; job.y = m.y ?? job.y; sortFrom(job); }
        return;
      }
      if (m.t === "redraw") {
        if (!kept || kept.id !== m.id) return;
        P.follow(kept.b, m.rows);
        for (const i of m.loose) kept.b.mechLoose[i] = 1;
        if (!ask) { ask = { seq: 0, keys: new Set(), skip: null }; setTimeout(redraw, 0); }
        ask.seq = m.seq;
        for (const k of m.keys) ask.keys.add(k);
        ask.skip = new Set(m.skip);
        return;
      }
      if (m.t !== "build") return;
      coming = null;
      if (m.text === undefined && m.path) {
        coming = m;
        fetch(m.path).then((r) => { if (!r.ok) throw new Error(`${m.path}: ${r.status}`); return r.text(); }).then(
          (text) => { if (coming === m) { m.text = text; self.postMessage({ t: "text", id: m.id, text }); build(m); } },
          (err) => { if (coming === m) { coming = null; self.postMessage({ t: "error", id: m.id, message: String((err && err.message) || err) }); } },
        );
        return;
      }
      build(m);
    };
    function build(m) {
      coming = null;
      redraw(); // (what the old place still owes)
      kept = null;
      const t0 = performance.now();
      try {
        const b = P.build(P.parse(m.text));
        if (m.changes && m.changes.length) P.apply(b, m.changes); // (the damage it has already)
        const a = P.anchor(b, "player");
        job = { id: m.id, b, sharedQuads: !!m.sharedQuads, size: m.lod ? window.Lod.cubeSize(b) : 0, y: m.y ?? (a ? a.pos[1] : 0), left: keysOf(b), focus: Array.isArray(m.focus) ? m.focus : a ? [a.pos[0], a.pos[2]] : [0, 0], batch: FIRST, t0 };
        kept = job;
        sortFrom(job);
      } catch (e) {
        self.postMessage({ t: "error", id: m.id, message: String((e && e.message) || e) });
        job = null;
        return;
      }
      next();
    }
  })();
}
