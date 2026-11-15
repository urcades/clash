// The parry fixture is current (stage 3B-3, Task 4): recording it again
// with the poses and code as they are now (tools/record-parry-lines.mjs)
// gives the committed file byte for byte, so a change to a guard pose, its
// rise or a swing cannot leave the server's parry examples replaying lines
// of poses that no longer exist.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile, riseWeight } from "../tools/record-parry-lines.mjs";

test("the_parry_lines_are_current", () => {
  const file = fs.readFileSync(new URL("./fixtures/parry-lines.json", import.meta.url), "utf8");
  assert.ok(asFile(record()) === file, "parry-lines.json differs from a fresh recording");
});

test("the_rises_are_two_four_six_and_eight_frames_of_the_guard", () => {
  const w = [33, 67, 100, 133].map(riseWeight);
  for (let i = 1; i < w.length; i++) assert.ok(w[i] > w[i - 1], `rising: ${w}`);
  assert.ok(w[0] > 0.1 && w[0] < 0.25, `${w[0]}`);
  assert.equal(w[3], 1);
});
