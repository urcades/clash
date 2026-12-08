// The weapon lab's file reader and writer (the flail, slice 5): a version 2
// file (a head on a chain) read, written and read again is the same design,
// its `part` and `chain` lines kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { LabFile } = load(["lab.js"]);

const materialsOf = (t) =>
  new Map(t.split("\n").filter((l) => l.startsWith("material ")).map((l) => {
    const w = l.trim().split(/\s+/);
    return [w[1], { row: w.slice(2).join(" ") }];
  }));
const plain = (d) => JSON.parse(JSON.stringify({ ...d, voxels: [...d.voxels.entries()].sort(), head: [...d.head.entries()].sort() }));

test("a version 2 file reads, writes and reads the same", () => {
  for (const name of ["flail", "chain-morning-star"]) {
    const t = fs.readFileSync(`${root}models/weapons/${name}.txt`, "utf8");
    const d = LabFile.readText(t);
    assert.equal(d.template, "flail");
    assert.ok(d.head.size > 0 && d.chain, name);
    const written = LabFile.writeText(d, materialsOf(t));
    assert.match(written, /^clash-weapon 2\n/);
    assert.match(written, /\npart haft\n/);
    assert.match(written, /\npart head\n/);
    assert.match(written, /\nchain haft 0 16 0 head 0 2 0 links 6 length 400 iron 30\n/);
    const again = LabFile.readText(written);
    assert.deepEqual(plain(again), plain(d), name);
    assert.equal(LabFile.writeText(again, materialsOf(t)), written);
  }
});

test("a version 1 file is still written as version 1", () => {
  const t = fs.readFileSync(`${root}models/weapons/lab-falchion.txt`, "utf8");
  const d = LabFile.readText(t);
  assert.equal(d.chain, null);
  const written = LabFile.writeText(d, materialsOf(t));
  assert.match(written, /^clash-weapon 1\n/);
  assert.ok(!/\npart /.test(written));
  assert.deepEqual(plain(LabFile.readText(written)), plain(d));
});
