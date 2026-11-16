// The pair fixture is current (stage 3D-1, Task 8): recording it again with
// the poses and code as they are now (tools/record-pair-lines.mjs) gives the
// committed file byte for byte, so a change to a pair's carry, its guard, a
// one-arm punch or how a line names a hand cannot leave the server's pair
// tests replaying lines no browser would send.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile } from "../tools/record-pair-lines.mjs";

const file = fs.readFileSync(new URL("./fixtures/pair-lines.json", import.meta.url), "utf8");
const all = record();

test("the_pair_lines_are_current", () => {
  assert.ok(asFile(all) === file, "pair-lines.json differs from a fresh recording");
});

test("a_pair_names_its_hand_and_one_item_does_not", () => {
  for (const [key, e] of Object.entries(all)) {
    if (!e.line) continue;
    const named = / h [01]$/.test(e.line);
    // the player's own pair and the one-arm punch name the hand; a blow by
    // a body holding one item does not
    assert.equal(named, key.startsWith("pair|") || key.startsWith("punch|"), key);
    if (key.startsWith("pair|left|") || key === "punch|light" || key === "punch|heavy") assert.ok(e.line.endsWith(" h 0"), key);
    if (key.startsWith("pair|right|")) assert.ok(e.line.endsWith(" h 1"), key);
  }
});
