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
  assert.equal(Sound.play(SoundEvents.describe("voice", [0, 0, -1], 1, 0), view), false, "no voice for an unknown kind");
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
