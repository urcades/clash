// The guard fixtures are current (stage 3B-2, final review): recording
// them again with the poses and code as they are now (tools/record-guard-
// lines.mjs, and its `--gloves` cases) gives the committed files byte for
// byte, so a change to a guard pose or a swing cannot leave the server's
// owner_example_* tests replaying lines of poses that no longer exist.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, recordGloves, format as asFile } from "../tools/record-guard-lines.mjs";

test("the_guard_lines_are_current", () => {
  const file = fs.readFileSync(new URL("./fixtures/guard-lines.json", import.meta.url), "utf8");
  assert.ok(asFile(record()) === file, "guard-lines.json differs from a fresh recording");
});

test("the_gloves_guard_lines_are_current", () => {
  const file = fs.readFileSync(new URL("./fixtures/guard-lines-gloves.json", import.meta.url), "utf8");
  assert.ok(asFile(recordGloves()) === file, "guard-lines-gloves.json differs from a fresh recording");
});
