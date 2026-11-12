import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["panel.js"]);
const { Panel } = window;

test("parse_field_gives_thousandths", () => {
  assert.equal(Panel.parseField("3"), 3000);
  assert.equal(Panel.parseField("1.2"), 1200);
  assert.equal(Panel.parseField(" 27.5 "), 27500);
  assert.equal(Panel.parseField("-5"), -5000);
  assert.equal(Panel.parseField("0.0004"), 0);
});

test("parse_field_rejects_non_numbers", () => {
  for (const text of ["", "   ", "banana", "1e999", "NaN", "Infinity", "-Infinity"]) {
    assert.equal(Panel.parseField(text), null, JSON.stringify(text));
  }
});

test("format_value_divides_by_thousand", () => {
  assert.equal(Panel.formatValue(1200), "1.2");
  assert.equal(Panel.formatValue(27500), "27.5");
  assert.equal(Panel.formatValue(225000), "225");
  assert.equal(Panel.formatValue(-1000), "-1");
  assert.equal(Panel.formatValue(600), "0.6");
});

test("tuning_updates_every_field_but_the_one_being_edited", () => {
  const values = new Map([["a", 1000], ["b", 2500], ["c", 3000]]);
  const shown = Panel.fieldTexts(values, "b");
  assert.deepEqual([...shown], [["a", "1"], ["c", "3"]]);
  assert.deepEqual([...Panel.fieldTexts(values, null)].map(([k]) => k), ["a", "b", "c"]);
});
