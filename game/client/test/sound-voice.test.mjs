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
  cancelScheduledValues(t) { if (!Number.isFinite(t)) throw new TypeError("cancel"); }
  check(v) { if (!Number.isFinite(v)) throw new TypeError("non-finite value"); this.last = v; }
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

// (instant hits, slice 2) a blow heard at contact: its reply's part, what
// the tally adds, builds for every blow (and with no tally, nothing)
test("every blow's after part builds", () => {
  for (const f of blows) {
    assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 0, 0, { by: 1, ...f, after: true }), view), true, JSON.stringify(f));
    assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 0, 0, { by: 1, ...f, after: true, missile: "round" }), view), true, JSON.stringify(f));
    tick();
  }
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

// (extra layers) every new kind and every new voice branch
const layerSounds = {
  drip: [{ size: 0 }, { size: 0.3, surface: "floor" }, { size: 1, surface: "floor" }, { size: 0.8, surface: "wall" }],
  withdraw: [{ depth: 0 }, { depth: 1, material: "steel", bone: true }, { depth: 0.5, material: "iron" }, { depth: 0.3, material: "wood" }],
  rustle: ["dash", "turn", "posture", "recover", null].flatMap((cause) => [{ cause, strength: 0 }, { cause, strength: 1 }]),
  scrape: ["steel", "iron", "wood", "leather", "padding", "flesh", undefined].flatMap((material) => [{ material, speed: 0.5, surface: "floor" }, { material, speed: 20, surface: "wall", weight: 1500 }]),
  heartbeat: [{ strain: 0.35, bpm: 72 }, { strain: 1, bpm: 150 }, { strain: 0.6, bpm: 300 }, {}],
};
const layerVoices = [];
for (const speaker of ["player", "clone", null]) {
  for (const gesture of ["effort", "hit", "severed", "death"]) {
    for (const shape of [0, 1, 2, 3, 4]) for (const intensity of [0.2, 0.8]) layerVoices.push({ speaker, gesture, shape, intensity, breathy: 0.3 });
  }
  for (const gesture of ["whimper", "shiver", "pant"]) {
    for (const [intensity, breathy, inhale] of [[0, 0, true], [1, 1, false], [0.5, 0.2, false], [0.5, 0.2, true]]) layerVoices.push({ speaker, gesture, intensity, breathy, inhale });
  }
}

test("every extra layer's kind and every new voice shape and gesture builds its sound", () => {
  for (const [kind, list] of Object.entries(layerSounds)) {
    for (const f of list) {
      for (let i = 0; i < 2; i++) assert.equal(Sound.play(SoundEvents.describe(kind, [0, 0.5, -1], 1, 0, f), view), true, `${kind} ${JSON.stringify(f)}`);
      tick();
    }
  }
  for (const f of layerVoices) {
    for (let i = 0; i < 3; i++) assert.equal(Sound.play(SoundEvents.describe("voice", [0, 1.6, -2], 2, 0, { body: 2, ...f }), view), true, JSON.stringify(f));
    tick();
  }
  // the heartbeat is centred (no view)
  assert.equal(Sound.play(SoundEvents.describe("heartbeat", [0, 0, 0], 1, 0, { strain: 0.5, bpm: 90 }), null), true);
  tick();
});

// The shared graph's master (into the limiter), its bus (into the muffle's
// low-pass) and that low-pass, found among the nodes made at unlock.
const graph = () => {
  const limiter = shared.find((n) => n.threshold), lowpass = shared.find((n) => n.frequency && n.Q && !n.start);
  const master = shared.find((n) => n.gain && n.out.has(limiter)), bus = shared.find((n) => n.gain && n.out.has(lowpass));
  const dry = shared.find((n) => n.gain && n !== bus && bus.out.has(n)), wet = shared.find((n) => n.gain && lowpass.out.has(n));
  return { limiter, lowpass, master, bus, dry, wet };
};
// Where the panner of the sound just played goes.
const into = (desc, v = view) => {
  const before = made.length;
  assert.equal(Sound.play(desc, v), true);
  const pan = made.slice(before).find((n) => n.pan);
  return pan ? [...pan.out] : [];
};

test("the listener's own heartbeat and voice go past the muffle; everything else through it", () => {
  const g = graph();
  assert.ok(g.master && g.bus && g.dry && g.wet && g.lowpass, "the graph");
  assert.ok(into(SoundEvents.describe("heartbeat", [0, 0, 0], 1, 0, { strain: 0.5, bpm: 90 }), null).includes(g.master));
  assert.ok(into(SoundEvents.describe("voice", [0, 1.6, 0], 1, 0, { body: 1, speaker: "player", gesture: "hit", intensity: 0.5 })).includes(g.master));
  for (const d of [
    SoundEvents.describe("voice", [0, 1.6, -2], 2, 0, { body: 2, speaker: "clone", gesture: "hit", intensity: 0.5 }),
    SoundEvents.describe("blow", [0, 1, -1], 2, 0, {}),
    SoundEvents.describe("drip", [0, 0, -1], 0, 0, { size: 0.5 }),
  ]) {
    const out = into(d);
    assert.ok(out.includes(g.bus) && !out.includes(g.master), d.kind);
  }
  // (the echo returns into the bus too)
  assert.ok(shared.some((n) => n.gain && n.out.has(g.bus) && n !== g.master));
  tick();
});

test("the muffle: open is exactly the plain mix; it closes, moves smoothly and opens again; mute and volume untouched", () => {
  const g = graph();
  assert.equal(Sound.muffle(), 0);
  assert.equal(g.dry.gain.value, 1);
  assert.equal(g.wet.gain.value, 0);
  const volume = Sound.volume();
  Sound.setMuffle(1);
  assert.equal(Sound.muffle(), 1);
  assert.equal(g.dry.gain.last, 0);
  assert.equal(g.wet.gain.last, 1);
  assert.ok(g.lowpass.frequency.last < 400);
  Sound.setMuffle(0.1); // (part way: some of the plain mix still in)
  assert.ok(g.dry.gain.last > 0 && g.dry.gain.last < 1);
  assert.ok(g.lowpass.frequency.last > 4000);
  Sound.setMuffle(0);
  assert.equal(g.dry.gain.last, 1, "back to the plain mix, exactly");
  assert.equal(g.wet.gain.last, 0);
  Sound.setMuffle(NaN);
  assert.equal(Sound.muffle(), 0);
  assert.equal(Sound.volume(), volume);
  Sound.setMuffle(0.6);
  Sound.setMuted(true);
  assert.equal(Sound.play(SoundEvents.describe("heartbeat", [0, 0, 0], 1, 0, { strain: 1, bpm: 120 }), null), false, "muted: no heartbeat either");
  assert.equal(g.master.gain.last, 0);
  Sound.setMuted(false);
  Sound.setMuffle(0);
});

test("the background layers give way first, before the cap", () => {
  let played = 0;
  for (let i = 0; i < 60; i++) played += Sound.play(SoundEvents.describe("drip", [0, 0, -1], 0, 0, { size: 0.5 }), view) ? 1 : 0;
  assert.ok(played > 0 && played <= 24, `${played}`);
  assert.equal(Sound.play(SoundEvents.describe("rustle", [0, 1, -1], 1, 0, {}), view), false, "no rustle with the room taken");
  assert.equal(Sound.play(SoundEvents.describe("voice", [0, 1.6, -2], 2, 0, { body: 2, speaker: "clone", gesture: "whimper" }), view), false);
  assert.equal(Sound.play(SoundEvents.describe("blow", [0, 1, -1], 1, 0, {}), view), true, "a blow still plays");
  tick();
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
