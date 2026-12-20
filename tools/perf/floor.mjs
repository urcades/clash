// Compare the two snapshots from CHECK_FLOOR=1 QUIET=1 tools/perf/shellshock.sh.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

globalThis.window = globalThis;
await import("../../game/client/net.js");
const dir = process.argv[2];
assert.ok(dir, "usage: node tools/perf/floor.mjs BENCHMARK_DIRECTORY");
const inputs = ["legacy", "compact"].map(name => readFileSync(join(dir, name + ".txt"), "utf8"));
const [old, current] = inputs.map(text => Net.decode(text));
assert.equal(old.type, "floor");
assert.deepEqual(current, old);
assert.deepEqual([...current.arrows], [...old.arrows]);
console.error("arrows", old.arrows.size, "bytes", ...inputs.map(text => Buffer.byteLength(text)));

// Use the Node main thread's CPU clock, independent of time awaiting a CPU.
// Alternate the order in each pair and discard the warmup pair.
const iterations = 100;
function measure(text) {
  let count = 0;
  const start = process.threadCpuUsage();
  for (let i = 0; i < iterations; i++) count += Net.decode(text).arrows.size;
  const { user, system } = process.threadCpuUsage(start);
  assert.equal(count, old.arrows.size * iterations);
  return (user + system) / iterations;
}
console.log("pair,legacy_cpu_us,compact_cpu_us");
for (let i = 0; i <= 9; i++) {
  const result = (i % 2 ? [1, 0] : [0, 1]).map(j => measure(inputs[j]));
  if (i % 2) result.reverse();
  if (i) console.log([i, ...result].join(","));
}
