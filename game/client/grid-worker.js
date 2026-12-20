// Weather, slice 1b: the page's grid stepped off the page's thread. The
// server serves this as `/grid-worker.js`, after place.js and grid.js (and
// `self.window = self`); the page makes it with Grid.remote (grid.js), and
// it does what the page's frame did: steps the grid toward the server's
// clock, checks the server's sums, and draws the chunks that changed. It
// sends back, each time it is asked to run, the read copies of the chunks
// that changed (Grid.readOf) and the water drawn (whole, a buffer handed
// over, not copied).
//
// Messages in: `make` (the place: Grid.placeOf), `place` (blocks changed),
// `load` (the `grid` frame), `change`, `clock`, `check`, `run` (the page's
// now, the basins' levels, the knobs, the most steps: it runs then, and
// every step's time after on its own clock, so a slow page frame does not
// hold the grid back). Out: `ran` (step, want, read, drawn, count, stored,
// cost, stacks) when something changed, `error`.
//
// In the page's own script (game.js) this file does nothing.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  (() => {
    const MESH_MOST = 24; // chunks drawn again a run, at most (the rest the next)
    const MESH_MS = 100; // ms between the water drawn again (its buffer is sent whole)
    const STORED_EVERY = 20; // runs between the stored sums sent (a sum goes over every stack)
    // (the worker keeps its own time: the page's clock is its own plus
    // `skew`, set by each `run`, whose levels and knobs it steps with until
    // the next)
    let G = null, runs = 0, skew = null, args = null, meshAt = -Infinity, sentDrift = 0, flaming = false;
    // (after the performance pass) the worker steps on its own clock only
    // while the page is heard from: no further than HEARD_MS past the last
    // message it posted (a run comes every 100 ms of the page's frames; a
    // change, a sum, the clock as the socket brings them). A page stalled
    // longer (a reload's bodies, a whole grid read) has not passed on the
    // changes the socket brought meanwhile; a worker stepping on past them
    // took each as too late and asked for the whole grid again, whose
    // reading stalled the page again: a whole grid every second or two.
    // HEARD_MS is LAG's steps: a change comes for a step past the server's
    // when it was sent, which the page is LAG behind, so one held back no
    // longer than this is never too late. A page that is heard from at
    // least every HEARD_MS steps exactly as before.
    // (`heard`: the page's time it posted its last message, `at`)
    const HEARD_MS = window.Grid.LAG * window.Grid.STEP_MS;
    // The page needs fresh footing immediately. A chunk waiting for a
    // mesh slot should not resend its read buffers every 50 ms.
    const pendingMeshes = new Set();
    let heard = null;
    function take(m) {
      if (Number.isFinite(m.at)) heard = m.at;
      if (m.t === "make") { pendingMeshes.clear(); G = window.Grid.make(m.b); return; }
      if (!G) return;
      if (m.t === "place") { Object.assign(G.b, { blocks: m.blocks, level: m.level, off: m.off }); window.Grid.placeChanged(G); return; }
      if (m.t === "wake") { window.Grid.wakeLiquids(G); return; }
      if (m.t === "load") { pendingMeshes.clear(); window.Grid.load(G, m.msg); return; }
      if (m.t === "change") { window.Grid.change(G, m.ch); return; }
      if (m.t === "clock") { window.Grid.clock(G, m.s, m.now); return; }
      if (m.t === "check") { window.Grid.check(G, m.s, m.sum); return; }
      if (m.t !== "run") return;
      skew = m.now - performance.now();
      args = m;
      tick();
    }
    // a run: the grid on toward the server's step (by the page's clock
    // now), and what changed sent
    function tick() {
      if (!G || !args || skew === null) return;
      const t0 = performance.now();
      const now = performance.now() + skew;
      const n = window.Grid.run(G, heard === null ? now : Math.min(now, heard + HEARD_MS), args.levels, args.k, args.most);
      // (weather, slice 3) the snow's regions drawn again (a few chunks a run)
      const snowParts = window.Grid.snowMesh(G, args.eye);
      // (weather, slice 4: and when the snow drifted moved, for the page's footing)
      // (weather, slice 7) the oil aflame: its boxes while any burns, once
      // more (none) when it is out
      const burning = G.burning.size > 0, flames = burning || flaming ? window.Grid.flames(G) : null;
      const draw = (G.redraw.size || pendingMeshes.size) && t0 - meshAt >= MESH_MS;
      if (!draw && n === 0 && G.redraw.size === 0 && !G.want && snowParts.length === 0 && G.drifted === sentDrift && !flames) return;
      flaming = burning;
      sentDrift = G.drifted;
      const read = [], hand = [];
      for (const ck of G.redraw) {
        pendingMeshes.add(ck);
        const p = window.Grid.readOf(G, ck);
        read.push([ck, p]);
        if (p) hand.push(p.floor.buffer, p.h.buffer, p.extra.buffer, p.snow.buffer, p.kd.buffer);
      }
      G.redraw.clear();
      for (const part of snowParts) if (part.data) hand.push(part.data.buffer);
      let drawn = null, count = 0;
      if (draw) {
        meshAt = t0;
        const d = window.Grid.mesh(G, MESH_MOST, pendingMeshes);
        drawn = d.data;
        count = d.count;
        hand.push(drawn.buffer);
      }
      let stacks = 0;
      for (const c of G.chunks.values()) stacks += c.size;
      const stored = runs++ % STORED_EVERY === 0 ? window.Grid.stored(G) : -1;
      self.postMessage({ t: "ran", step: G.step, want: window.Grid.wanted(G), read, drawn, count, stored, cost: performance.now() - t0, stacks, fallen: G.fallen, snow: G.snow, snowParts, drifted: G.drifted, driftOct: G.driftOct, flames }, hand);
    }
    setInterval(() => { try { tick(); } catch (err) { self.postMessage({ t: "error", why: String(err && err.stack || err) }); } }, window.Grid.STEP_MS);
    self.onmessage = (e) => {
      try { take(e.data); } catch (err) { self.postMessage({ t: "error", why: String(err && err.stack || err) }); }
    };
  })();
}
