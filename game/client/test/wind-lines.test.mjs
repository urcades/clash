// The wind fixture is current (stage 3C, Task 9): recording it again with
// the poses and code as they are now (tools/record-wind-lines.mjs) gives
// the committed file byte for byte, so a change to a pose, a swing, the
// dash's drop or how a line carries wind cannot leave the server's wind
// examples replaying lines no browser would send.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile } from "../tools/record-wind-lines.mjs";

const file = fs.readFileSync(new URL("./fixtures/wind-lines.json", import.meta.url), "utf8");
const all = record();

test("the_wind_lines_are_current", () => {
  assert.ok(asFile(all) === file, "wind-lines.json differs from a fresh recording");
});

test("a_fresh_body_writes_no_wind_and_a_tired_one_does", () => {
  for (const [key, e] of Object.entries(all)) {
    const tail = / b \d+ \d+( \d+ \d+)*$/.test(e.line);
    const fresh = !key.endsWith("|400") && !key.endsWith("|250") && !key.endsWith("|0");
    assert.equal(tail, !fresh, `${key}: ${e.line.slice(-30)}`);
  }
  // the attacker's wind, the guarding body's wind
  assert.ok(all["attack|sword-heavy|250"].line.endsWith(" b 250 1 2 1000"));
  assert.ok(all["guard|sword-heavy|0"].line.endsWith(" b 1000 1 1 0"));
  // the tired windup is the stretched one (R6)
  assert.equal(all["attack|sword-heavy|0"].windup_ms, 420 * 1.4);
});

test("the_duck_clears_the_head_in_the_browser", () => {
  assert.equal(all["dash|head|dashing"].met, false);
  assert.equal(all["dash|shins|dashing"].met, true);
  assert.equal(all["dash|head|standing"].met, true);
  assert.ok(all["dash|head|dashing"].top < all["dash|head|dashing"].height);
});
