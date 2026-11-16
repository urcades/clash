// The weight fixture is current (stage 3D-2, Task 6): recording it again
// with the poses and code as they are now (tools/record-weight-lines.mjs)
// gives the committed file byte for byte, so a change to a swing, to how a
// struck weapon's travel is followed (Bout.track) or to how a line names it
// (the `V` entry) cannot leave the server's weight calibration replaying
// lines no browser would send.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile, SCENES } from "../tools/record-weight-lines.mjs";

const file = fs.readFileSync(new URL("./fixtures/weight-lines.json", import.meta.url), "utf8");
const all = record();

test("the_weight_lines_are_current", () => {
  assert.deepEqual(Object.keys(all), SCENES.map((c) => c.name));
  assert.ok(asFile(all) === file, "weight-lines.json differs from a fresh recording");
});

test("every_swinging_scene_carries_travel_and_every_windup_scene_does_not", () => {
  const counts = { active: 0, windup: 0, carried: 0 };
  for (const [name, e] of Object.entries(all)) {
    const tail = e.line.includes(" w ") ? e.line.slice(e.line.indexOf(" w ")) : "";
    if (e.struck_stage === "active") {
      // the struck weapon's travel: `w 1 <body> V <hand> <attack> <charge> <six whole velocities>`
      assert.match(tail, /^ w 1 [12] V [01] \S+ \d+( -?\d+){6}$/, name);
      assert.ok(e.struck.startsWith("V "), name);
    } else if (e.struck_stage === "windup" || e.struck_stage === "hold") {
      assert.match(tail, /^ w 1 [12] S \S+ \d+$/, name);
      assert.ok(!/ V /.test(e.line), name);
    } else {
      assert.equal(e.struck_stage, "carried", name);
      assert.equal(tail, "", `${name}: a carried weapon adds no tail`);
    }
    counts[e.struck_stage]++;
    // every scene meets the struck weapon before the body
    assert.notEqual(e.met, "body", name);
  }
  assert.deepEqual(counts, { active: 13, windup: 2, carried: 4 });
});
