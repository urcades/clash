// Compare release builds of perf-fragments, perf-chain or perf-primary.
// Run on the same machine with the same Rust toolchain. Children inherit CPU affinity.
// With CLASH_STATS=1 include sums across committed fragment strikes. Armour is
// already in setup. Outer grenade timers include nested bursts, so never sum those.
// For perf-chain on Linux, CLASH_REPLAY_SCHED=1 adds whole-shot scheduler counters.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [before, after, count = "9", scenario, ...rest] = process.argv.slice(2);
const pairs = Number(count);
assert.ok(before && after && Number.isSafeInteger(pairs) && pairs > 0 &&
  (!scenario || scenario === "--crossfire" || scenario === "--nearby") && rest.length === 0,
  "usage: node tools/perf/fragments.mjs BEFORE AFTER [PAIRS [--crossfire|--nearby]]");
const expected = new Map();
const stages = process.env.CLASH_STATS === "1" ? ["begin", "setup", "armour", "contact", "damage", "tail"] : [];
const schedule = process.env.CLASH_REPLAY_SCHED === "1" ? ["cpu", "runnable"] : [];
let samples;

function run(binary) {
  const output = execFileSync(binary, scenario ? [scenario] : [], { encoding: "utf8" });
  const result = new Map();
  let strikes = 0;
  const totals = stages.map(() => 0);
  let counters = [];
  for (const line of output.split("\n")) {
    if (schedule.length && line.startsWith("stats: replay ")) {
      const match = /^stats: replay cpu=(\d+)µs runnable=(\d+)µs$/.exec(line);
      assert.ok(match && !counters.length, line);
      counters = match.slice(1).map(Number);
    }
    if (stages.length && line.startsWith("stats: fragments ")) {
      const times = Object.fromEntries([...line.matchAll(/(\w+)=(\d+)/g)].map(([, key, us]) => [key, Number(us)]));
      strikes += times.n;
      stages.forEach((key, i) => {
        assert.ok(Number.isSafeInteger(times[key]), "missing " + key + " in " + line);
        totals[i] += times[key];
      });
    }
    if (!line.startsWith("case=")) continue;
    const match = /^(case=(\w+) hits=(\d+)(?: shattered=(\d+))? order=[0-9a-f]+ state=[0-9a-f]+) us=(\d+)$/.exec(line);
    assert.ok(match, line);
    const [, signature, name, hits, shattered, us] = match;
    const first = ["standing", "stepping", "turning"].includes(name);
    assert.equal(Number(hits), first ? 1 : { bare: 60, power: 60, chain: 123, crossfire: 489, nearby: 285 }[name]);
    if (first) assert.ok(Number(shattered) > 0, "no armour lost in " + name);
    assert.ok(!result.has(name), "duplicate case " + name);
    if (!expected.has(name)) expected.set(name, signature);
    assert.equal(signature, expected.get(name), "strike order or state changed for " + name);
    if (stages.length) assert.equal(strikes, first ? 0 : { chain: 120, crossfire: 480, nearby: 276 }[name] ?? 60);
    assert.equal(counters.length, schedule.length, "missing replay scheduler counters");
    result.set(name, { us: Number(us), metrics: [...totals, ...counters] });
    counters = [];
    strikes = 0;
    totals.fill(0);
  }
  samples ??= scenario ? { [scenario.slice(2)]: [[], []] } :
    result.has("standing") ? { standing: [[], []], stepping: [[], []], turning: [[], []] } :
    result.has("chain") ? { chain: [[], []] } : { bare: [[], []], power: [[], []] };
  assert.deepEqual([...result.keys()], Object.keys(samples));
  return result;
}

const metrics = [...stages, ...schedule];
const columns = ["before", "after"].flatMap(build => metrics.map(key => build + "_" + key + "_us"));
console.log(["pair", "case", "before_us", "after_us", ...columns].join(","));
for (let i = 0; i <= pairs; i++) {
  const builds = i % 2 ? [after, before] : [before, after];
  const results = builds.map(run);
  if (!i) continue; // warm up and verify both builds
  if (i % 2) results.reverse();
  for (const [name, timings] of Object.entries(samples)) {
    const values = results.map(r => r.get(name).us);
    values.forEach((v, j) => timings[j].push(v));
    console.log([i, name, ...values, ...results.flatMap(r => r.get(name).metrics)].join(","));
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
