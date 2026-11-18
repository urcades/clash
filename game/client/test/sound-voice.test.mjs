// The voice (Sound) against a stand-in AudioContext: every kind builds its
// sound without throwing (Sound.play swallows errors, so a slip in a voice
// would otherwise be silence), nothing plays before the first input or
// while muted, and every node made is let go once its sound has ended.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const made = [];
class Param {
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v) { this.check(v); }
  linearRampToValueAtTime(v) { this.check(v); }
  exponentialRampToValueAtTime(v) { this.check(v); if (!(v > 0)) throw new RangeError("exponential ramp to a value not above 0"); }
  setTargetAtTime(v) { this.check(v); }
  check(v) { if (!Number.isFinite(v)) throw new TypeError("non-finite value"); }
}
class Node {
  constructor() { this.out = new Set(); this.gone = false; made.push(this); }
  connect(n) { if (!n) throw new TypeError("connect to nothing"); this.out.add(n); return n; }
  disconnect() { this.out.clear(); this.gone = true; }
}
class Source extends Node {
  start(at, offset) { if (!Number.isFinite(at) || (offset !== undefined && !Number.isFinite(offset))) throw new TypeError("start"); }
  stop(at) { if (!Number.isFinite(at)) throw new TypeError("stop"); }
}
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = "suspended"; this.destination = new Node(); }
  resume() { this.state = "running"; return Promise.resolve(); }
  createGain() { const n = new Node(); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node(); n.frequency = new Param(350); n.Q = new Param(1); n.type = "lowpass"; return n; }
  createStereoPanner() { const n = new Node(); n.pan = new Param(0); return n; }
  createConvolver() { return new Node(); }
  createDynamicsCompressor() { const n = new Node(); for (const k of ["threshold", "knee", "ratio", "attack", "release"]) n[k] = new Param(); return n; }
  createOscillator() { const n = new Source(); n.frequency = new Param(440); n.type = "sine"; return n; }
  createBufferSource() { const n = new Source(); n.buffer = null; n.loop = false; return n; }
  createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: (c) => data[c] }; }
}

load(["mat.js", "sound-events.js", "sound.js"]);
const { Sound, SoundEvents, Mat } = window;
const view = Mat.lookAt([0, 1.6, 0], [0, 1.6, -1], [0, 1, 0]);
const facts = [{}, { running: true, heavy: true, held: true, windupMs: 400, charge: 1, blunt: true, own: true, outcome: "parried", action: "draw", pieceKind: 0 },
  { outcome: "guarded", action: "stow", pieceKind: 1 }, { action: "take", pieceKind: 2 }, { action: "put" }];

test("nothing plays before the first input", () => {
  window.AudioContext = FakeContext;
  assert.equal(Sound.play(SoundEvents.describe("step", [0, 0, -1], 1, 0), view), false);
});

// (the sounds' release timers run on the mock clock: `tick` ends them all)
mock.timers.enable({ apis: ["setTimeout"] });
const tick = () => mock.timers.tick(5000);
let shared = [];

test("once unlocked, every kind with every set of facts makes its sound", () => {
  assert.equal(Sound.unlock(), true);
  shared = made.slice(); // (the graph built on unlock stays)
  for (const kind of SoundEvents.KINDS) {
    for (const f of facts) {
      for (const pos of [[0, 0, -1], [4, 0, 2], [0, 1.6, 0], [-30, 0, 0]]) {
        assert.equal(Sound.play(SoundEvents.describe(kind, pos, 1, 0, f), view), true, `${kind} ${JSON.stringify(f)} at ${pos}`);
      }
    }
    tick();
  }
  assert.equal(Sound.play(SoundEvents.describe("hum", [0, 0, -1], 1, 0), view), false, "no voice for an unknown kind");
});

// (slice 2) every branch of the blow's layers and of the body's voice
const T = (o) => ({ skin: 0, fat: 0, muscle: 0, bone: 0, nerve: 0, organ: 0, armor: 0, crushed: 0, crushedBone: 0, removed: 0, ...o });
const blows = [
  { tissue: T({}), contact: "edge", momentum: 90 }, // nothing cut: a graze
  { tissue: T({}), contact: "blunt" },
  { tissue: T({ skin: 4, fat: 3, muscle: 12, removed: 19 }), contact: "edge", momentum: 300, left: 120, partBefore: "intact" },
  { tissue: T({ skin: 2, muscle: 30, nerve: 2, organ: 4, removed: 38 }), contact: "point", momentum: 80, stopped: true, partBefore: "opened" },
  { tissue: T({ muscle: 20, bone: 12, removed: 32 }), contact: "edge", momentum: 667, stopped: true, partBefore: "bone", own: true },
  { tissue: T({ bone: 2, removed: 2 }), contact: "edge", partBefore: "nearly" },
  { tissue: T({ crushed: 30, crushedBone: 8 }), contact: "blunt", momentum: 1047, blunt: true },
  { tissue: T({ crushed: 5 }), contact: "blunt", charge: 1 },
  { tissue: T({ skin: 6, muscle: 40, bone: 10, removed: 56 }), contact: "edge", momentum: 500, severed: "left-leg", pieceVoxels: 700, pieceShare: 0.18 },
  { tissue: T({ crushedBone: 3, crushed: 3 }), contact: "blunt", momentum: 785, severed: "left-hand", pieceVoxels: 60, pieceShare: 0.02 },
  { tissue: T({}), contact: "edge", severed: "piece", pieceVoxels: 5, pieceShare: 0.001 },
  { tissue: T({ skin: 1, removed: 1 }) }, // contact not said
  { tissue: null, charge: 0.5 }, // not known: the plain blow
];
const voices = [];
for (const speaker of ["player", "clone", null]) {
  for (const gesture of ["effort", "hit", "severed", null]) {
    for (const [intensity, breathy] of [[0, 0], [0.3, 1], [0.7, 0.4], [1, 0]]) voices.push({ speaker, gesture, intensity, breathy });
  }
}

test("every blow's layers and every voice build their sounds", () => {
  for (const f of blows) {
    for (let i = 0; i < 3; i++) assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 0, 0, { by: 1, ...f }), view), true, JSON.stringify(f));
    tick();
  }
  for (const f of voices) {
    assert.equal(Sound.play(SoundEvents.describe("voice", [0, 1.6, -2], 2, 0, { body: 2, ...f }), view), true, JSON.stringify(f));
    tick();
  }
  // (no node left connected: the last test checks)
});

// (slices 3 and 4) every material, outcome, weight and cause branch
const ITEM = {
  sword: { weapon: "broadsword", material: "steel", part: "blade", length: 900, weight: 1170 },
  dagger: { weapon: "dagger", material: "steel", part: "blade", length: 280, weight: 250 },
  mace: { weapon: "mace", material: "iron", part: "head", length: 180, weight: 1487 },
  haft: { weapon: "mace", material: "wood", part: "haft", length: 680, weight: 1487 },
  glove: { weapon: "gloves", material: "leather", part: "shell", length: 190 },
  round: { weapon: "round-shield", material: "wood", part: "face", length: 600, shield: true },
  kite: { weapon: "kite-shield", material: "iron", part: "face", length: 1100, shield: true },
  buckler: { weapon: "buckler", material: "wood", part: "face", length: 320, shield: true },
};
const clashes = [];
for (const a of Object.values(ITEM)) {
  for (const b of Object.values(ITEM)) {
    for (const o of [{ outcome: "parried", momentum: 300 }, { outcome: "guarded", momentum: 900, beaten: true, bite: true }, { outcome: "met" }]) clashes.push({ items: [a, b], ...o });
  }
}
clashes.push({ items: [null, ITEM.kite] }, { items: [{ material: "padding" }, { material: "flesh" }] });
const stuff = [
  ...["steel", "iron", "wood", "leather", "padding", "flesh", undefined].flatMap((material) => [{ contact: "blunt", material, weight: 1500 }, { contact: "edge", material, weight: 300 }, { contact: "point", material }]),
];
const steps = [{ weight: 2.5 }, { landing: true, crouched: true }, { foot: "left", limp: "left" }, { foot: "right", limp: "left", dashing: true, running: true }];
const drops = [
  { pieceKind: 1, weight: 400 }, { pieceKind: 1, weight: 14000 }, { pieceKind: 1 }, { pieceKind: 0 },
  ...["steel", "iron", "wood", "leather"].flatMap((material) => [{ pieceKind: 2, material, weight: 1200 }, { pieceKind: 2, material, shield: true }]),
];
const swaps = ["take", "put", "stow", "draw"].flatMap((action) => ["steel", "iron", "wood", "leather", undefined].flatMap((material) => [{ action, material }, { action, material, shield: true }]));
const falls = ["dead", "unconscious", "legless", null].map((cause) => ({ cause }));
const deathVoices = [];
for (const speaker of ["player", "clone"]) {
  for (const style of ["cut", "rattle", null]) for (const intensity of [0.35, 0.7]) deathVoices.push({ speaker, gesture: "death", style, intensity, breathy: 0.3 });
  for (const light of [true, false]) deathVoices.push({ speaker, gesture: "effort", light, intensity: 0.25 });
}

test("every clash pair, material blow, weighted step, drop, swap, fall and death builds its sound", () => {
  const each = (kind, list) => {
    for (const f of list) {
      for (let i = 0; i < 2; i++) assert.equal(Sound.play(SoundEvents.describe(kind, [0, 1, -1], 1, 0, f), view), true, `${kind} ${JSON.stringify(f)}`);
      tick();
    }
  };
  each("clash", clashes);
  each("blow", stuff.map((f) => ({ ...f, tissue: T({ skin: 2, muscle: 8, removed: 10 }), momentum: 400 })));
  each("blow", stuff.map((f) => ({ ...f, tissue: T({ crushed: 6 }) })));
  each("step", steps);
  each("drop", drops);
  each("swap", swaps);
  each("fall", falls);
  // (a light effort is mostly silent: it still plays, of nothing, and lets its nodes go)
  for (let i = 0; i < 6; i++) each("voice", deathVoices);
});

test("muted, nothing plays", () => {
  Sound.setMuted(true);
  assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 1, 0), view), false);
  Sound.setMuted(false);
  assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 1, 0), view), true);
});

test("at most a few dozen sounds at once; ended ones make room", () => {
  let played = 0;
  for (let i = 0; i < 100; i++) played += Sound.play(SoundEvents.describe("step", [0, 0, -1], 1, 0), view) ? 1 : 0;
  assert.ok(played >= 16 && played < 100, `${played}`);
  tick();
  assert.equal(Sound.play(SoundEvents.describe("step", [0, 0, -1], 1, 0), view), true);
});

test("each sound's nodes are let go after it ends", () => {
  tick();
  const loose = made.filter((n) => !shared.includes(n) && !(n instanceof Source) && !n.gone && n.out.size);
  assert.equal(loose.length, 0, `${loose.length} nodes still connected`);
});
