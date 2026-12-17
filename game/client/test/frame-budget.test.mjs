import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Dm } = load(["dm.js"]);

test("a hitch does not change graphics quality and recovery requires sustained headroom", () => {
  const b = { level: 0, slow: 0, fast: 0 };
  assert.equal(Dm.frameBudget(b, 300), 0);
  Dm.frameBudget(b, 16);
  for (let i = 0; i < 16; i++) Dm.frameBudget(b, 30);
  assert.equal(b.level, 2);
  for (let i = 0; i < 179; i++) Dm.frameBudget(b, 16);
  assert.equal(b.level, 2);
  assert.equal(Dm.frameBudget(b, 16), 1);
});

