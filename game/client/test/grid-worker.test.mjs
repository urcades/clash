// (after the performance pass) The grid's worker steps on its own clock
// only while the page is heard from: no further than LAG steps past the
// page's last message. A page stalled longer (a reload, a whole grid read)
// had not passed on the changes its socket brought; the worker stepped
// past them, took them as too late and asked for the whole grid again,
// over and over. Here the worker's own code (grid-worker.js) runs in a
// made-up worker scope with a clock of the test's.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["grid.js"]);
const { Grid, Place } = window;
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// A worker: its messages out, its 50 ms timer, its clock (ms, the page's
// and the worker's the same here).
function worker() {
  const w = { now: 0, out: [], timer: null };
  class WorkerGlobalScope {}
  const self = Object.assign(new WorkerGlobalScope(), { postMessage: (m) => w.out.push(m) });
  const scope = {
    WorkerGlobalScope, self, window: { Grid }, performance: { now: () => w.now },
    setInterval: (f) => { w.timer = f; }, Number, Math, Map, Set, String,
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, "grid-worker.js"), "utf8"), scope);
  w.post = (m) => self.onmessage({ data: { ...m, at: w.now } });
  w.ran = () => w.out.filter((m) => m.t === "ran");
  w.step = () => { const r = w.ran(); return r.length ? r[r.length - 1].step : null; };
  w.wanted = () => w.ran().some((m) => m.want);
  // the clock on `ms`, the timer run every 50 ms, a run posted every
  // `every` ms (0: none)
  w.wait = (ms, every) => {
    for (let t = 0; t < ms; t += 50) {
      w.now += 50;
      if (every && w.now % every === 0) w.post({ t: "run", now: w.now, levels: null, k: Grid.DEFAULTS, most: 8 });
      w.timer();
    }
  };
  w.post({ t: "make", b: Grid.placeOf(Place.current()) });
  w.post({ t: "load", msg: { epoch: 1, step: 100, cells: [], changes: [] } });
  w.post({ t: "clock", s: 100, now: 0 });
  w.post({ t: "run", now: 0, levels: null, k: Grid.DEFAULTS, most: 8 });
  return w;
}

test("a_page_heard_from_steps_its_grid_on_its_clock_as_before", () => {
  const w = worker();
  w.wait(2000, 100);
  // the server's step at 2 s, less LAG: every step taken in time
  assert.equal(w.step(), 100 + 2000 / Grid.STEP_MS - Grid.LAG);
  assert.equal(w.wanted(), false);
});

test("a_stalled_page_holds_the_grid_and_its_late_changes_are_in_time", () => {
  const w = worker();
  w.wait(1000, 100); // (heard from: on to step 117)
  assert.equal(w.step(), 117);
  w.wait(400, 0); // (the page stalled 400 ms: held LAG steps past its last word)
  assert.equal(w.step(), 100 + (1000 + Grid.LAG * Grid.STEP_MS) / Grid.STEP_MS - Grid.LAG);
  // what its socket brought meanwhile: a change made at the server's step
  // as it was sent (1.1 s in: step 122, made at 123), passed on now
  w.post({ t: "change", ch: { step: 123, kind: "rain", pm: 100 } });
  w.post({ t: "run", now: w.now, levels: null, k: Grid.DEFAULTS, most: 8 });
  w.wait(500, 100);
  assert.equal(w.wanted(), false, "the change was in time: the whole grid is not asked for");
  assert.equal(w.step(), 100 + 1900 / Grid.STEP_MS - Grid.LAG, "caught up");
});

// A change that comes too late (a server fallen behind its clock: the page
// stepped past it) asks for the whole grid, and the page keeps that many
// steps further behind, so the next ones come in time; it eases back to
// LAG a step at a time while none is late.
test("a_late_change_keeps_the_page_further_behind_until_none_is_late", () => {
  const G = Grid.make(Place.current());
  const T = (n) => n * Grid.STEP_MS;
  Grid.load(G, { epoch: 1, step: 100, cells: [], changes: [] });
  Grid.clock(G, 100, 0);
  Grid.run(G, T(20), null, Grid.DEFAULTS, 100);
  assert.equal(G.step, 120 - Grid.LAG);
  // the server 5 steps behind its clock (115 at 120): its change, made at
  // its next step, 116, comes after the page passed it
  assert.equal(Grid.change(G, { step: 116, kind: "rain", pm: 100 }), false);
  assert.equal(Grid.wanted(G), true);
  // (the whole grid as the server has it, 116, and its clock: 116 now)
  Grid.load(G, { epoch: 1, step: 116, cells: [], changes: [] });
  Grid.clock(G, 116, T(21));
  // the server stays 5 behind: at 30 its clock says 125, it is at 120 and
  // makes a change at 121; the page, 2 more behind, is at 120
  Grid.run(G, T(30), null, Grid.DEFAULTS, 100);
  assert.equal(G.step, 116 + 9 - Grid.LAG - 2);
  assert.equal(Grid.change(G, { step: 121, kind: "rain", pm: 200 }), true);
  Grid.run(G, T(31), null, Grid.DEFAULTS, 100);
  assert.equal(Grid.wanted(G), false);
  // none late for a while: back to LAG behind
  for (let t = 32; t <= 200; t++) Grid.run(G, T(t), null, Grid.DEFAULTS, 100);
  assert.equal(G.step, 116 + (200 - 21) - Grid.LAG);
});

test("a mesh backlog does not resend unchanged reads or swallow a later update", () => {
  const w = worker();
  const cells = Array.from({ length: 48 }, (_, ck) => ({
    ck, col: 5050, floor: 0, mat: 0, packed: 0, loose: 0, ice: 0, water: 400, kind: 0, tint: 0, flow: [0, 0, 0, 0],
  }));
  const load = (cells) => w.post({ t: "load", msg: { epoch: 2, step: 100, cells, changes: [] } });
  load(cells);
  w.wait(150, 100);
  const runs = w.ran();
  assert.deepEqual(runs.map(m => m.read.length), [48, 0]);
  assert.ok(runs[1].count > runs[0].count, "the second mesh batch arrived");
  w.post({ t: "wake" });
  load([]);
  w.wait(100, 100);
  const cleared = w.ran().flatMap(m => Array.from(m.read)).filter(([, pack]) => !pack);
  assert.equal(cleared.length, cells.length);
  assert.equal(w.out.some(m => m.t === "error"), false);
});
