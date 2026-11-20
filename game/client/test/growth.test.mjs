// Stats and builds, slice 3: the browser's tally of effort for growth.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["growth.js"]);
const { Growth } = window;

test("effort_is_tallied_and_reported_within_the_most", () => {
  const e = Growth.create();
  // wind falls 400, rises (rest), falls 100; 1 s held at full charge
  Growth.tally(e, { wind: 1000, full: false, running: false, pos: [0, 0, 0], dashes: 0, otherAlive: true }, 16);
  Growth.tally(e, { wind: 600, full: true, running: true, pos: [3, 0, 4], dashes: 1, otherAlive: true }, 1000);
  Growth.tally(e, { wind: 800, full: false, running: true, pos: [3, 0, 4], dashes: 1, otherAlive: true }, 16);
  Growth.tally(e, { wind: 700, full: false, running: false, pos: [9, 0, 4], dashes: 1, otherAlive: true }, 16);
  assert.equal(Growth.line(1, e), "grow 1 500 1000 5000 1");
  assert.equal(Growth.line(1, e), null, "taken out");
  // with the other body dead, no running or dashes count; wind still does
  Growth.tally(e, { wind: 400, full: false, running: true, pos: [20, 0, 4], dashes: 3, otherAlive: false }, 16);
  assert.equal(Growth.line(2, e), "grow 2 300 0 0 0");
  // more than a line may say waits for the next
  e.wind = 7000;
  assert.equal(Growth.line(1, e), "grow 1 3000 0 0 0");
  assert.equal(Growth.line(1, e), "grow 1 3000 0 0 0");
  assert.equal(Growth.line(1, e), "grow 1 1000 0 0 0");
});

test("the_most_matches_the_server", async () => {
  const fs = await import("node:fs");
  const rs = fs.readFileSync(new URL("../../src/growth.rs", import.meta.url), "utf8");
  assert.ok(rs.includes(`MOST_PER_LINE: [i64; 4] = [3_000, 4_000, 40_000, 6]`));
  assert.deepEqual(Growth.MOST, { wind: 3000, fullMs: 4000, runMm: 40000, dashes: 6 });
});
