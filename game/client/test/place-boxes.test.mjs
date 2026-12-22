// The page and place-worker both read the server's plan with Place.parse.
import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { load } from "./load.mjs";

const { Place } = load(["place.js"]);
const header = [
  "plan 1",
  "field 0 -500 0 100 1000 100",
  "material floor stone flag 100 100 100 0 1800",
  "ground 100 -500 4000 0 1 floor floor 4000 0",
].join("\n") + "\n";
const row = "box wall floor -20 0 0 80 50 60 10 20 30 1 2";

test("generated boxes and the general tokenizer accept the same variants", () => {
  const part = Place.parse(header + row).parts[0];
  assert.deepEqual(part, { kind: "box", name: "wall", material: 0, box: [-20, 0, 0, 80, 50, 60], block: [10, 20, 30], bond: 1, cut: true, ceiling: true });
  for (const line of [row + "# comment", row + "\r", row.replace(" 80", "  80"), row.replace(" floor", "\tfloor"),
    row.replace("10 20 30", "+10 2e1 0x1e"), row.replace("50", "0000000050")]) {
    assert.deepEqual(Place.parse(header + line).parts[0], part, line);
  }
  assert.ok(Object.is(Place.parse(header + row.replace(" 0", " -0")).parts[0].box[1], -0));
});

test("malformed box lines still report the original line number and error", () => {
  const words = "box <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <bx> <by> <bz> <bond> <cut>";
  const ints = "box wants 11 integers from word 4";
  for (const [line, message] of [
    [row.slice(0, -2), words], [row + " 0", words], [row.replace("wall", "w#all"), words],
    [row.replace("10 20", "10\t0 20"), words], [row.replace("floor", "bad\tfloor"), words],
    [row.replace("-20", "-"), ints], [row.replace("80", "8.5"), ints], [row + "x", ints],
    [row.replace("floor", "missing"), "no material missing"],
    [row.replace("10 20", "10 0"), "an empty box or block"],
    [row.replace("floor", "missing").replace("80", "-20"), "an empty box or block"],
  ]) {
    assert.throws(() => Place.parse(header + row + "\n" + line), { message: `place line 6: ${message}` }, line);
  }
});

test("all eight places build identically with and without the generated box scanner", () => {
  // Match game/src/place.rs. A tab forces the general tokenizer without
  // changing the meaning of a row. Compare the whole build, including the
  // plan and query indices that the block digest doesn't cover.
  for (const files of [
    ["place"], ["ring"], ["hall", "hall-floor"], ["range"], ["yard-wheel", "yard-floor", "yard-carvings"],
    ["crypt"], ["meadow"], ["tower", "tower-city", "tower-statues", "tower-pit", "tower-gallery"],
  ]) {
    const text = files.map(file => readFileSync(new URL(`../../models/${file}.txt`, import.meta.url), "utf8")).join("");
    const build = t => Place.build(Place.parse(t));
    assert.ok(isDeepStrictEqual(build(text), build(text.replace(/^box /gm, "box\t"))), files[0]);
  }
});
