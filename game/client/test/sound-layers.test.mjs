// The sound project, extra layers (SoundEvents): the descriptions of
// drips, a lodged blade's drag, rustles, scrapes and the heartbeat; the
// voice's new gestures and shapes; and when each layer sounds (rate
// limits, the run of drops, the player's own strain, the pleading, the
// laboured breath).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["sound-events.js"]);
const S = window.SoundEvents;
const T = (o) => ({ skin: 0, fat: 0, muscle: 0, bone: 0, nerve: 0, organ: 0, armor: 0, crushed: 0, crushedBone: 0, removed: 0, ...o });

test("the new kinds' descriptions: facts kept, bad ones dropped, defaults", () => {
  assert.deepEqual(S.describe("drip", [1, 0, 2], 0, 3, { size: 1.5, surface: "wall" }), { kind: "drip", pos: [1, 0, 2], by: 0, t: 3, size: 1, surface: "wall" });
  assert.deepEqual(S.describe("drip", [1, 0, 2], 0, 3, { surface: "ceiling" }), { kind: "drip", pos: [1, 0, 2], by: 0, t: 3, size: 0.5, surface: null });
  assert.deepEqual(S.describe("withdraw", [0, 1, 0], 1, 0, { depth: 0.7, material: "steel", bone: 1 }), { kind: "withdraw", pos: [0, 1, 0], by: 1, t: 0, depth: 0.7, material: "steel", bone: true });
  assert.equal(S.describe("withdraw", [0, 1, 0], 1, 0, { material: "cheese" }).material, null);
  assert.deepEqual(S.describe("rustle", [0, 1, 0], 2, 0, { strength: 0.3, cause: "turn" }), { kind: "rustle", pos: [0, 1, 0], by: 2, t: 0, strength: 0.3, cause: "turn" });
  assert.equal(S.describe("rustle", [0, 1, 0], 2, 0, { cause: "dance" }).cause, null);
  assert.deepEqual(S.describe("scrape", [0, 0, 0], 1, 0, { material: "iron", speed: 3, surface: "floor", weight: 1400 }), { kind: "scrape", pos: [0, 0, 0], by: 1, t: 0, material: "iron", speed: 3, surface: "floor", weight: 1400 });
  assert.deepEqual(S.describe("heartbeat", [0, 0, 0], 1, 0, { strain: 2, bpm: 120 }), { kind: "heartbeat", pos: [0, 0, 0], by: 1, t: 0, strain: 1, bpm: 120 });
  const v = S.describe("voice", [0, 1.6, 0], 2, 0, { gesture: "whimper", shape: 2, inhale: true });
  assert.equal(v.gesture, "whimper");
  assert.equal(v.shape, 2);
  assert.equal(v.inhale, true);
  for (const g of ["shiver", "pant"]) assert.equal(S.describe("voice", [0, 1, 0], 2, 0, { gesture: g }).gesture, g);
  assert.equal(S.describe("voice", [0, 1, 0], 2, 0, { shape: -1 }).shape, null);
  assert.equal(S.describe("voice", [0, 1, 0], 2, 0, { shape: 1.5 }).shape, null);
});

test("a rate limit lets one through per gap, per key", () => {
  const last = new Map();
  assert.equal(S.due(last, "a", 0, 100), true);
  assert.equal(S.due(last, "a", 50, 100), false);
  assert.equal(S.due(last, "b", 50, 100), true);
  assert.equal(S.due(last, "a", 100, 100), true);
  assert.equal(S.due(last, "a", 150, 100), false);
});

test("blood: only a deep cut opens a run; deeper and a stump open more", () => {
  assert.equal(S.bleedDepth(null), 0);
  assert.equal(S.bleedDepth({ tissue: T({ skin: 3, muscle: 5 }) }), 0, "a shallow cut");
  const deep = S.bleedDepth({ tissue: T({ skin: 4, muscle: 10 }) });
  const deeper = S.bleedDepth({ tissue: T({ skin: 6, muscle: 40, bone: 8 }) });
  const stump = S.bleedDepth({ tissue: T({ skin: 6, muscle: 20 }), severed: "left-hand", pieceVoxels: 60, pieceShare: 0.02 });
  assert.ok(deep > 0 && deeper > deep && stump > deep, `${deep} ${deeper} ${stump}`);
  assert.ok(S.bleedDepth({ tissue: T({}), severed: "piece", pieceVoxels: 3 }) >= 0.6, "a severing with no tally still bleeds");
  assert.ok(stump <= 1);
});

test("blood: a run's ticks come close at first, then sparser and smaller, and stop", () => {
  const b = S.bleed();
  assert.equal(S.bleedTick(b, 0), 0, "no run: nothing");
  assert.equal(S.bleedOpen(b, 0, 0), false, "a shallow cut opens nothing");
  assert.equal(S.bleedOpen(b, 0.8, 1000, [1, 1, 1]), true);
  assert.deepEqual(b.pos, [1, 1, 1]);
  const ticks = [];
  for (let t = 1000; t < 6000; t += 5) {
    const s = S.bleedTick(b, t);
    if (s > 0) ticks.push([t, s]);
  }
  assert.ok(ticks.length >= 8, `${ticks.length} ticks`);
  assert.ok(ticks[ticks.length - 1][0] < b.until, "none after the run");
  const gaps = ticks.slice(1).map(([t], i) => t - ticks[i][0]);
  assert.ok(gaps[gaps.length - 1] > gaps[0] * 2, `gaps widen: ${gaps[0]} → ${gaps[gaps.length - 1]}`);
  assert.ok(ticks[ticks.length - 1][1] < ticks[0][1], "smaller as it goes");
  // a deeper run is longer
  const a = S.bleed(), c = S.bleed();
  S.bleedOpen(a, 0.2, 0);
  S.bleedOpen(c, 1, 0);
  assert.ok(c.until > a.until);
  // a shallower cut does not cut a deeper run short; a deeper one takes over
  assert.equal(S.bleedOpen(c, 0.2, 100), false);
  assert.equal(S.bleedOpen(a, 0.9, 100), true);
  assert.equal(a.depth, 0.9);
});

test("a lodged blade's depth: more flesh and bone, deeper", () => {
  const shallow = S.lodgedDepth({ tissue: T({ skin: 2, muscle: 3 }) }), deep = S.lodgedDepth({ tissue: T({ skin: 4, muscle: 30, bone: 6 }) });
  assert.ok(deep > shallow && deep <= 1 && shallow > 0);
  assert.equal(S.lodgedDepth({ tissue: null }), 0.3);
});

test("movement: a turn's rate wraps around; a tip on stone scrapes only when it moves", () => {
  assert.ok(Math.abs(S.turnRate(0, 0.1, 100) - 1) < 1e-9);
  assert.ok(Math.abs(S.turnRate(Math.PI - 0.05, -Math.PI + 0.05, 100) - 1) < 1e-9, "across ±π");
  assert.equal(S.turnRate(0, 1, 0), 0);
  assert.equal(S.scrapeOf([0, 0.5, 0], [0.1, 0.5, 0], 16), null, "in the air");
  assert.equal(S.scrapeOf([0, 0, 0], [0.001, 0, 0], 16), null, "on the floor, still");
  const floor = S.scrapeOf([0, 0, 0], [0.05, 0.01, 0], 16);
  assert.equal(floor.surface, "floor");
  assert.ok(floor.speed > 3);
  assert.equal(S.scrapeOf([11.99, 1, 0], [11.99, 1.05, 0], 16, 12).surface, "wall");
  assert.equal(S.scrapeOf([11.99, 5, 0], [11.99, 5.05, 0], 16, 12), null, "above the wall's top");
  assert.equal(S.scrapeOf([0, 0, 0], [3, 0, 0], 16), null, "a frame's jump is not a scrape");
  assert.equal(S.scrapeOf(null, [0, 0, 0], 16), null);
});

test("the own body: strain is the worse of hurt and winded; nothing at health", () => {
  assert.equal(S.strainOf({}), 0);
  assert.equal(S.strainOf({ lost: 0.01, caps: 0b111111, strength: 1 }), 0, "whole and rested");
  assert.ok(S.strainOf({ lost: 0.12 }) > 0.4 && S.strainOf({ lost: 0.12 }) < 0.6);
  assert.equal(S.strainOf({ lost: 0.5 }), 1);
  assert.equal(S.strainOf({ caps: 0b110011 }), 0.5, "both legs gone");
  assert.ok(Math.abs(S.strainOf({ caps: 0b111110 }) - 0.15) < 1e-9, "a hand that does not grasp");
  assert.equal(S.strainOf({ strength: 0 }), 0.8, "gasping");
  assert.equal(S.strainOf({ lost: 0.5, strength: 0 }), 1);
});

test("the own body: eased up quickly, down slowly, landing exactly", () => {
  let s = 0;
  for (let i = 0; i < 30; i++) s = S.ease(s, 1, 16);
  assert.ok(s > 0.55, `rises within half a second: ${s}`);
  let d = 1;
  for (let i = 0; i < 30; i++) d = S.ease(d, 0, 16);
  assert.ok(d > 0.8, `falls slowly: ${d}`);
  for (let i = 0; i < 2000; i++) d = S.ease(d, 0, 16);
  assert.equal(d, 0, "back to exactly nothing");
});

test("the own body: the mix stays open at health, closes with strain, more out cold or dead", () => {
  assert.equal(S.muffleOf(0), 0);
  assert.equal(S.muffleOf(S.MUFFLE_FROM), 0);
  assert.ok(S.muffleOf(0.7) > 0 && S.muffleOf(1) > S.muffleOf(0.7));
  assert.ok(S.muffleOf(0, "unconscious") > S.muffleOf(1));
  assert.ok(S.muffleOf(0, "dead") > S.muffleOf(0, "unconscious"));
});

test("the own body: no heartbeat when healthy; faster with strain", () => {
  const h = S.heart();
  for (let t = 0; t < 5000; t += 16) assert.equal(S.heartDue(h, 0.2, t), 0);
  const beats = (strain) => {
    const k = S.heart();
    let n = 0;
    for (let t = 0; t < 10000; t += 4) if (S.heartDue(k, strain, t)) n++;
    return n;
  };
  const slow = beats(S.HEART_FROM), fast = beats(1);
  assert.ok(slow >= 11 && slow <= 13, `${slow} beats in 10 s`);
  assert.ok(fast >= 24 && fast <= 26, `${fast} beats in 10 s`);
  // dropping below stops it at once, and starting again begins with a beat
  S.heartDue(h, 0.9, 0);
  assert.equal(S.heartDue(h, 0.1, 10), 0);
  assert.equal(h.nextAt, 0);
  assert.ok(S.heartDue(h, 0.9, 20) > 0);
});

test("the pleading clone: whimpers now and then while it pleads and lives, none else", () => {
  const p = S.plead(), r = () => 0.5;
  for (let t = 0; t < 5000; t += 16) assert.equal(S.pleadDue(p, 0.2, true, t, r), null, "not pleading");
  const heard = [];
  for (let t = 0; t < 20000; t += 16) {
    const g = S.pleadDue(p, 1, true, t, r);
    if (g) heard.push([t, g]);
  }
  assert.ok(heard.length >= 5 && heard.length <= 12, `${heard.length}`);
  assert.ok(heard[0][0] < 1000, "the first soon after it begins");
  for (let i = 1; i < heard.length; i++) assert.ok(heard[i][0] - heard[i - 1][0] >= 1300);
  assert.ok(heard.every(([, g]) => g === "whimper" || g === "shiver"));
  assert.equal(S.pleadDue(p, 1, false, 30000, r), null, "dead: none");
  assert.equal(p.nextAt, 0, "and its timer is cleared");
});

test("laboured breathing: in and out with the breath cycle at low wind, never during or just after a gasp", () => {
  const br = S.breathing();
  const run = (effort, gasping = () => false, from = 0, to = 4000) => {
    const out = [];
    for (let t = from; t < to; t += 16) {
      const phase = ((t / 1000) * 1.2) % 1;
      const r = S.breathingDue(br, phase, effort, gasping(t), t);
      if (r) out.push({ t, ...r });
    }
    return out;
  };
  assert.equal(run(0.2).length, 0, "rested: silent");
  const hard = run(0.9, () => false, 4000, 8000);
  assert.ok(hard.length >= 8 && hard.length <= 11, `${hard.length}`);
  assert.ok(hard.some((r) => r.inhale) && hard.some((r) => !r.inhale));
  assert.ok(hard.every((r) => r.intensity > 0.8));
  const gasped = run(0.9, (t) => t < 9000, 8000, 10000);
  assert.ok(gasped.every((r) => r.t >= 9000 + 700), "none during the gasp or just after");
  // ease: less intense as the wind comes back
  const easing = run(0.5, () => false, 10000, 12000);
  assert.ok(easing.length && easing.every((r) => r.intensity < 0.3));
});

test("cry shapes: weighted, never the same one twice running for a body", () => {
  const last = new Map();
  let seq = 0;
  const rand = () => ((seq = (seq * 9301 + 49297) % 233280) / 233280);
  const counts = [0, 0, 0, 0];
  let prev = null;
  for (let i = 0; i < 4000; i++) {
    const s = S.shapeOf(last, 1, "hit", rand);
    assert.notEqual(s, prev);
    counts[s]++;
    prev = s;
  }
  assert.ok(counts.every((n) => n > 400), counts.join(" "));
  assert.ok(counts[0] > counts[3], "the first is the most likely");
  // per body and per gesture
  const a = S.shapeOf(last, 2, "hit", () => 0), b = S.shapeOf(last, 2, "effort", () => 0);
  assert.equal(a, 0);
  assert.equal(b, 0);
  assert.equal(S.shapeOf(last, 2, "hit", () => 0), 1, "the next after 0, as 0 is barred");
  assert.equal(S.shapeOf(last, 2, "death", () => 0), null);
  assert.equal(S.shapeOf(last, 2, "pant", () => 0), null);
});
