// Compare release builds of either perf-fragments or perf-chain.
// Run on the same machine with the same Rust toolchain. Children inherit CPU affinity.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [before, after, count = "9"] = process.argv.slice(2);
const pairs = Number(count);
assert.ok(before && after && Number.isSafeInteger(pairs) && pairs > 0,
  "usage: node tools/perf/fragments.mjs BEFORE AFTER [PAIRS]");
const expected = new Map();
let samples;

function run(binary) {
  const output = execFileSync(binary, [], { encoding: "utf8" });
  const result = new Map();
  for (const line of output.split("\n")) {
    if (!line.startsWith("case=")) continue;
    const match = /^(case=(\w+) hits=(60|123) order=[0-9a-f]+ state=[0-9a-f]+) us=(\d+)$/.exec(line);
    assert.ok(match, line);
    const [, signature, name, hits, us] = match;
    assert.equal(Number(hits), name === "chain" ? 123 : 60);
    assert.ok(!result.has(name), "duplicate case " + name);
    if (!expected.has(name)) expected.set(name, signature);
    assert.equal(signature, expected.get(name), "strike order or state changed for " + name);
    result.set(name, Number(us));
  }
  samples ??= result.has("chain") ? { chain: [[], []] } : { bare: [[], []], power: [[], []] };
  assert.deepEqual([...result.keys()], Object.keys(samples));
  return result;
}

console.log("pair,case,before_us,after_us");
for (let i = 0; i <= pairs; i++) {
  const builds = i % 2 ? [after, before] : [before, after];
  const results = builds.map(run);
  if (!i) continue; // warm up and verify both builds
  if (i % 2) results.reverse();
  for (const [name, timings] of Object.entries(samples)) {
    const values = results.map(r => r.get(name));
    values.forEach((v, j) => timings[j].push(v));
    console.log([i, name, ...values].join(","));
  }
}

function median(values) {
  values.sort((a, b) => a - b);
  const k = Math.floor(values.length / 2);
  return values.length % 2 ? values[k] : (values[k - 1] + values[k]) / 2;
}

for (const [name, timings] of Object.entries(samples)) {
  const [oldUs, newUs] = timings.map(median);
  console.error(expected.get(name), "median_us", oldUs, "->", newUs);
}
