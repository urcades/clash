// Every client file must at least parse. main.js is loaded by no other test
// (it needs a page), so a slip there once went unseen until a browser opened it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const dir = fileURLToPath(new URL("../", import.meta.url));

test("every client file parses", () => {
  const files = readdirSync(dir).filter(name => name.endsWith(".js"));
  assert.ok(files.includes("main.js"));
  for (const name of files) {
    assert.doesNotThrow(() => new vm.Script(readFileSync(dir + name, "utf8"), { filename: name }), name);
  }
});
