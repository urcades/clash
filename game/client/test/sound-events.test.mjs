// The sound project, slice 1: the description layer (SoundEvents) and the
// voice (Sound) loading as a silent no-op where there is no AudioContext.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "sound-events.js", "sound.js"]);
const { SoundEvents, Sound, Mat } = window;

test("every kind noiseAt raises has a description with the common fields", () => {
  for (const kind of ["step", "swing", "blow", "clash", "fall", "drop", "swap", "breath", "voice"]) {
    const d = SoundEvents.describe(kind, [1, 2, 3], 2, 500);
    assert.equal(d.kind, kind);
    assert.deepEqual(d.pos, [1, 2, 3]);
    assert.equal(d.by, 2);
    assert.equal(d.t, 500);
  }
  // (extra layers: sound-only kinds, never raised through noiseAt)
  assert.deepEqual(SoundEvents.KINDS, ["step", "swing", "blow", "clash", "fall", "drop", "swap", "breath", "voice", "drip", "withdraw", "rustle", "scrape", "heartbeat", "shot", "bow", "throw", "whiz", "missile", "reload", "pull",
    "impact", "shed", "shove", "chain", "damage", "anvil", "land", "crush", "crack", "move", "splash", "slip", "fire", "mech", "break", "rubble",
    "bell", "terminal", "gear", "wrench", "jump", "crouch", "retch"]);
});

test("no position, no description; the position is copied", () => {
  assert.equal(SoundEvents.describe("step", null, 1, 0), null);
  assert.equal(SoundEvents.describe("step", [0, NaN, 0], 1, 0), null);
  const p = [0, 0, 0], d = SoundEvents.describe("step", p, 1, 0);
  p[0] = 9;
  assert.equal(d.pos[0], 0);
});

test("a kind with no facts keeps the common fields only", () => {
  assert.deepEqual(SoundEvents.describe("hum", [0, 0, 0], 1, 3), { kind: "hum", pos: [0, 0, 0], by: 1, t: 3 });
});

test("a step: the call site's run, else read from its speed", () => {
  assert.equal(SoundEvents.describe("step", [0, 0, 0], 1, 0, { running: true }).running, true);
  assert.equal(SoundEvents.describe("step", [0, 0, 0], 1, 0, { running: false, speed: 9 }).running, false, "the keys' word stands");
  assert.equal(SoundEvents.describe("step", [0, 0, 0], 2, 0, { speed: 1.6 }).running, false);
  assert.equal(SoundEvents.describe("step", [0, 0, 0], 2, 0, { speed: SoundEvents.RUN_SPEED + 1 }).running, true);
  const d = SoundEvents.describe("step", [0, 0, 0], 2, 0);
  assert.equal(d.running, false);
  assert.equal(d.speed, null);
  assert.equal(d.foot, null, "not said: no foot");
  assert.equal(d.landing, false);
  assert.equal(d.weight, 1, "a plain step's weight");
});

test("a swing carries its weapon, weight, hold, windup and charge", () => {
  const d = SoundEvents.describe("swing", [0, 1, 0], 1, 0, { weapon: "broadsword", heavy: true, held: true, windupMs: 300, charge: 1.7 });
  assert.equal(d.weapon, "broadsword");
  assert.equal(d.heavy, true);
  assert.equal(d.held, true);
  assert.equal(d.windupMs, 300);
  assert.equal(d.charge, 1, "charge kept within 0..1");
  assert.equal(d.bladeSpeed, null);
  assert.equal(d.wind, null);
  const bare = SoundEvents.describe("swing", [0, 1, 0], 2, 0);
  assert.equal(bare.weapon, null);
  assert.equal(bare.heavy, false);
  assert.equal(bare.charge, null);
});

test("a blow carries what slice 1 has, with slice 2's fields left empty", () => {
  const d = SoundEvents.describe("blow", [0, 1, 0], 0, 0, { by: 2, weapon: "mace", charge: 0.5, blunt: true, own: true });
  assert.equal(d.by, 2, "the attacker, from the detail");
  assert.equal(d.weapon, "mace");
  assert.equal(d.charge, 0.5);
  assert.equal(d.blunt, true);
  assert.equal(d.contact, "blunt");
  assert.equal(d.own, true);
  for (const k of ["momentum", "left", "tissue", "part", "partBefore", "severed"]) assert.equal(d[k], null, k);
  const edge = SoundEvents.describe("blow", [0, 1, 0], 0, 0, { by: 1 });
  assert.equal(edge.blunt, false);
  assert.equal(edge.contact, null, "edge or point: slice 2");
  assert.equal(edge.own, false);
  const tally = { skin: 3, bone: 1 }, t = SoundEvents.describe("blow", [0, 1, 0], 0, 0, { tissue: tally });
  assert.deepEqual(t.tissue, tally);
  assert.notEqual(t.tissue, tally, "copied");
});

test("a clash: the outcome, defaulting to a plain meeting", () => {
  assert.equal(SoundEvents.describe("clash", [0, 1, 0], 0, 0, { outcome: "parried" }).outcome, "parried");
  assert.equal(SoundEvents.describe("clash", [0, 1, 0], 0, 0, { outcome: "guarded", taken: 0.4 }).taken, 0.4);
  const d = SoundEvents.describe("clash", [0, 1, 0], 0, 0, { by: 1, weapon: "spear", outcome: "nonsense" });
  assert.equal(d.outcome, "met");
  assert.equal(d.by, 1);
  assert.equal(d.weapon, "spear");
  assert.equal(d.materials, null);
});

test("a drop names what fell from the pieces line's kind", () => {
  assert.equal(SoundEvents.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 0 }).what, "body");
  assert.equal(SoundEvents.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 1 }).what, "part");
  assert.equal(SoundEvents.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 2 }).what, "item");
  assert.equal(SoundEvents.describe("drop", [0, 0, 0], 0, 0).what, null);
});

test("a swap's action, a breath's effort, a fall's cause", () => {
  for (const a of ["take", "put", "stow", "draw"]) assert.equal(SoundEvents.describe("swap", [0, 0, 0], 1, 0, { action: a }).action, a);
  assert.equal(SoundEvents.describe("swap", [0, 0, 0], 1, 0, { action: "juggle" }).action, null);
  assert.equal(SoundEvents.describe("breath", [0, 0, 0], 1, 0).effort, "gasp");
  assert.equal(SoundEvents.describe("fall", [0, 0, 0], 1, 0).cause, null);
});

test("place: left and right, nearer and further, ahead and behind, from the camera", () => {
  // at the origin looking down -z: +x is to the right
  const view = Mat.lookAt([0, 0, 0], [0, 0, -1], [0, 1, 0]);
  const right = SoundEvents.place([3, 0, 0], view), left = SoundEvents.place([-3, 0, 0], view);
  assert.ok(right.pan > 0.5 && left.pan < -0.5);
  assert.ok(Math.abs(right.dist - 3) < 1e-9);
  const ahead = SoundEvents.place([0, 0, -2], view), far = SoundEvents.place([0, 0, -12], view), behind = SoundEvents.place([0, 0, 2], view);
  assert.ok(Math.abs(ahead.pan) < 1e-9);
  assert.ok(far.gain < ahead.gain);
  assert.equal(ahead.behind, 0);
  assert.ok(behind.behind > 0.99);
  assert.equal(SoundEvents.place([0, 0, -0.5], view).gain, 1, "within a metre: full");
  // turned to face +x: the same point to the right is now ahead
  const turned = Mat.lookAt([0, 0, 0], [1, 0, 0], [0, 1, 0]);
  assert.ok(Math.abs(SoundEvents.place([3, 0, 0], turned).pan) < 1e-9);
  // at the camera, and with no camera: centred, full
  assert.deepEqual(SoundEvents.place([0, 0, 0], view), { dist: 0, pan: 0, gain: 1, behind: 0 });
  assert.deepEqual(SoundEvents.place([5, 0, 0], null), { dist: 0, pan: 0, gain: 1, behind: 0 });
  for (const p of [[3, 0, 0], [0, 0, -40], [-1, 2, 1]]) {
    const w = SoundEvents.place(p, view);
    assert.ok(w.pan >= -1 && w.pan <= 1 && w.gain > 0 && w.gain <= 1);
  }
});

test("Sound loads and every public call is a silent no-op without an AudioContext", () => {
  assert.equal(typeof window.AudioContext, "undefined");
  assert.equal(Sound.unlock(), false);
  assert.equal(Sound.ready(), false);
  for (const kind of SoundEvents.KINDS) {
    const d = SoundEvents.describe(kind, [1, 1, 1], 1, 0, { running: true, heavy: true, charge: 1, blunt: true });
    assert.equal(Sound.play(d, Mat.lookAt([0, 1, 0], [0, 1, -1], [0, 1, 0])), false);
    assert.equal(Sound.play(d, null), false);
  }
  assert.equal(Sound.play(null, null), false);
  assert.doesNotThrow(() => Sound.attach({ ignore: () => false }));
  assert.equal(Sound.volume(), Sound.DEFAULT_VOLUME);
  Sound.setVolume(0.3);
  assert.equal(Sound.volume(), 0.3);
  Sound.setVolume(4);
  assert.equal(Sound.volume(), 1);
  Sound.setVolume(NaN);
  assert.equal(Sound.volume(), 1);
  assert.equal(Sound.muted(), false);
  Sound.toggleMute();
  assert.equal(Sound.muted(), true);
  Sound.setVolume(0.5);
  assert.equal(Sound.muted(), false, "turning it up unmutes");
  Sound.setMuted(true);
  assert.equal(Sound.muted(), true);
  Sound.setMuted(false);
  assert.equal(Sound.MUTE_KEY, "KeyM");
});
