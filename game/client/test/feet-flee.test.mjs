// The clever clone's third slice (feet.js, stage 3E): helpless, it flees
// along the walls and dashes away when the player closes in; cornered,
// unable to stand or out of wind and caught, it cowers; stood over by a
// calm player facing it, it pleads. Behaviour only: no attack, no take.
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "bout.js", "feet.js"]);
const { Feet, Mind, Clone } = window;
void rig;

const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700 };
const CLEVER = { ...KNOBS, mind: 1, skill: 5, bold: 0.4, fear: 0.6, fleeRun: 1 };
const SWORD = 1.3186, BARE = 0.6;
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
const wrapA = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const NO_HANDS = { armed: false, reach: BARE, grasp: { left: false, right: false } };
function view(self = {}, other = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0, style: "blade", hand: "right", wind: 1000, capacity: 1000, ...self },
    other: { pos: [0, 0, -1.2], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8, reach: SWORD, yaw: 0, ...other },
    items: [], rack: [],
  };
  if (!("yaw" in self)) v.self.yaw = toward(v.self.pos, v.other.pos);
  return v;
}
const danger = SWORD + 0.3, runAt = danger + 1;

// A seeded bout at 60 Hz: the clone walks to its goals (Clone.step, its
// full walk 1.6 m/s or its pace) and dashes when its feet ask (paying 180
// wind each, as Wind does); `player(now, clonePos)` and `face` move the player.
function run(seconds, { self = NO_HANDS, player, face = (now, c, p) => toward(p, c) + Math.PI, knobs = CLEVER, seed = 3, start = [0, 0, 4], wind = 1000, posture = () => 0 } = {}) {
  const s = Clone.create(), rng = lcg(seed), f = Feet.create(), dt = 1 / 60, frames = [];
  s.pos = start.slice();
  s.yaw = Math.PI;
  const m = Mind.rested(0, knobs, rng);
  let w = wind;
  for (let i = 0; i < seconds * 60; i++) {
    const now = i * 1000 * dt, at = player(now, s.pos);
    const pst = posture(now);
    const v = view({ pos: s.pos.slice(), yaw: s.yaw, wind: w, posture: pst, ...self }, { pos: at, reach: SWORD, yaw: face(now, s.pos, at) });
    const r = Feet.decide(f, m, v, knobs, now, rng);
    frames.push({ now, r, pos: s.pos.slice(), at: at.slice(), yaw: s.yaw, wind: w, dist: Math.hypot(s.pos[0] - at[0], s.pos[2] - at[2]) });
    const order = r.dash ? { dash: true, boostScale: 1, down: false } : undefined;
    if (r.dash && pst === 0) w = Math.max(0, w - 180);
    w = Math.min(1000, w + 0.05 * dt * 1000); // (a slow recovery: 50 a second)
    Clone.step(s, dt, at, pst, { goal: r.goal, face: r.face, walk: Number.isFinite(r.pace) ? Math.min(1.6, r.pace) : 1.6 }, undefined, order);
  }
  return frames;
}
// the player walks at the clone at `speed` m/s
const chaser = (speed, from = [0, 0, 0]) => {
  const p = from.slice();
  return (now, c) => {
    const gx = c[0] - p[0], gz = c[2] - p[2], l = Math.hypot(gx, gz), step = Math.min(Math.max(0, l - 0.7), speed / 60);
    if (l > 1e-9) { p[0] += (gx / l) * step; p[2] += (gz / l) * step; }
    return p.slice();
  };
};

test("helpless_and_able_it_flees_and_dashes_only_when_closed_on", () => {
  const frames = run(40, { player: chaser(1.2) });
  const fleeing = frames.filter((x) => x.r.mode === "flee");
  assert.ok(fleeing.length > 60, "it flees");
  for (const x of frames) {
    assert.equal(x.r.intent, "helpless");
    assert.ok(x.r.attack === null && x.r.take === null);
    assert.ok(["flee", "cower", "plead"].includes(x.r.mode), x.r.mode);
    assert.ok(Feet.inside(x.r.goal), `goal ${x.r.goal}`);
  }
  const dashes = frames.filter((x) => x.r.dash);
  assert.ok(dashes.length >= 1, "it dashes when closed on");
  for (const x of dashes) {
    assert.ok(x.dist < runAt + 1e-9, `a dash at ${x.dist.toFixed(2)} m, past ${runAt}`);
    assert.ok(x.wind >= Feet.DASH_WIND, `a dash at wind ${x.wind}`);
  }
  for (let k = 1; k < dashes.length; k++) assert.ok(dashes[k].now - dashes[k - 1].now >= Feet.DASH_GAP_MS - 1e-6);
  // the player standing far off: no dash
  const calm = run(10, { player: () => [0, 0, -6] });
  assert.ok(!calm.some((x) => x.r.dash));
  console.log(`# ${dashes.length} dashes in 40 s chased at 1.2 m/s; run distance ${runAt.toFixed(2)} m`);
});

test("it_turns_its_back_only_with_the_player_well_off", () => {
  // the player 9 m off, standing: it goes to its refuge with its back to them
  const far = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -9], yaw: 0 }), CLEVER, 0, () => 0.5);
  assert.equal(far.mode, "flee");
  const goalYaw = toward([0, 0, 0], [far.goal[0], 0, far.goal[1]]);
  assert.ok(Math.abs(wrapA(far.face - goalYaw)) < 1e-6, "far: faces its way");
  // within its run distance: it faces the player, backing off
  const near = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -2.5], yaw: Math.PI }), CLEVER, 0, () => 0.5);
  assert.ok(Math.abs(wrapA(near.face - toward([0, 0, 0], [0, 0, -2.5]))) < 1e-6, "near: faces the player");
});

test("no_dash_into_a_wall_or_out_of_wind", () => {
  const r = Clone.LIMIT;
  // its back to the wall: the dash straight away would leave the room
  const wall = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, r - 0.6] }, { pos: [0, 0, r - 2.4], yaw: 0 }), CLEVER, 0, () => 0.5);
  assert.equal(wall.dash, false);
  const open = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -1.8], yaw: 0 }), CLEVER, 0, () => 0.5);
  assert.equal(open.dash, true);
  const winded = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, 0], wind: 300 }, { pos: [0, 0, -1.8], yaw: 0 }), CLEVER, 0, () => 0.5);
  assert.equal(winded.dash, false);
  // clone.flee_mm 0: it runs only inside the danger distance
  const late = Feet.decide(Feet.create(), Mind.create(), view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -2.2], yaw: 0 }), { ...CLEVER, fleeRun: 0 }, 0, () => 0.5);
  assert.equal(late.dash, false);
});

test("not_helpless_or_the_plain_mind_nothing_of_this", () => {
  const armed = Feet.decide(Feet.create(), Mind.create(), view({ pos: [0, 0, 0] }, { pos: [0, 0, -1.8] }), CLEVER, 0, () => 0.5);
  assert.ok(!armed.dash && !["flee", "cower", "plead"].includes(armed.mode));
  const v = view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -1.8] });
  const plain = Feet.decide(Feet.create(), Mind.create(), v, { ...CLEVER, mind: 0 }, 0, () => 0.5);
  assert.deepEqual(plain, Mind.decide(Mind.create(), v, { ...CLEVER, mind: 0 }, 0, () => 0.5));
});

// one decision after `frames` of the player at `at` (the feet's memory kept)
function settle(self, other, frames = 60, knobs = CLEVER) {
  const f = Feet.create(), m = Mind.create();
  let r;
  for (let i = 0; i < frames; i++) r = Feet.decide(f, m, view({ ...NO_HANDS, ...self }, { yaw: 0, ...(typeof other === "function" ? other(i) : other) }), knobs, i * 1000 / 60, () => 0.5);
  return r;
}

test("cornered_unable_to_stand_or_caught_winded_it_cowers", () => {
  const r = Clone.LIMIT - 0.3;
  // in a corner, the player 1.8 m off across it
  const corner = settle({ pos: [r, 0, r] }, { pos: [r - 1.3, 0, r - 1.3], yaw: -Math.PI * 0.75 });
  assert.equal(corner.mode, "cower");
  assert.ok(corner.crouch === true && corner.pace === 0 && corner.attack === null && corner.take === null && corner.dash === false && Feet.inside(corner.goal));
  assert.ok(!("guard" in corner), "a cower is not a guard");
  // in the open with the player as near: it flees
  assert.equal(settle({ pos: [0, 0, 0] }, { pos: [0, 0, -1.8] }).mode, "flee");
  // unable to stand (kneeling), helpless: it cowers where it is, no crouch
  const knee = settle({ pos: [0, 0, 0], posture: 1 }, { pos: [0, 0, -5] });
  assert.equal(knee.mode, "cower");
  assert.ok(knee.crouch === false && knee.pace === 0 && knee.intent === "helpless");
  // kneeling but armed: the plain mind's, as before
  const armedKnee = Feet.decide(Feet.create(), Mind.create(), view({ pos: [0, 0, 0], posture: 1 }, { pos: [0, 0, -5] }), CLEVER, 0, () => 0.5);
  assert.deepEqual(armedKnee, Mind.decide(Mind.create(), view({ pos: [0, 0, 0], posture: 1 }, { pos: [0, 0, -5] }), CLEVER, 0, () => 0.5));
  // out of wind with the player within its run distance: caught
  assert.equal(settle({ pos: [0, 0, 0], wind: 300 }, { pos: [0, 0, -2] }).mode, "cower");
  // out of wind with the player far: it still flees (at its walk)
  assert.equal(settle({ pos: [0, 0, 0], wind: 300 }, { pos: [0, 0, -6] }).mode, "flee");
});

test("cowering_it_flinches_as_the_player_comes_on", () => {
  const r = Clone.LIMIT - 0.3;
  const still = settle({ pos: [r, 0, r] }, { pos: [r - 1.3, 0, r - 1.3] });
  assert.equal(still.flinch, 0);
  // the player closing at 2 m/s
  const rush = settle({ pos: [r, 0, r] }, (i) => ({ pos: [r - 2 + i * 0.02 / Math.SQRT2, 0, r - 2 + i * 0.02 / Math.SQRT2] }), 40);
  assert.equal(rush.mode, "cower");
  assert.ok(rush.flinch > 0.5, `${rush.flinch}`);
  // their swing starting: full
  const swing = settle({ pos: [r, 0, r] }, { pos: [r - 1.3, 0, r - 1.3], swinging: true });
  assert.equal(swing.flinch, 1);
});

test("fleeing_and_cowering_do_not_flicker", () => {
  const frames = run(60, { player: chaser(1.5) });
  const runs = [];
  for (const x of frames) if (!runs.length || runs[runs.length - 1].mode !== x.r.mode) runs.push({ mode: x.r.mode, from: x.now, to: x.now }); else runs[runs.length - 1].to = x.now;
  for (const r of runs.slice(0, -1)) if (r.mode === "flee" || r.mode === "cower") assert.ok(r.to - r.from >= Feet.MODE_HOLD_MS - 20, JSON.stringify(r));
  console.log(`# chased at 1.5 m/s for 60 s: ${runs.map((r) => `${r.mode} ${((r.to - r.from) / 1000).toFixed(1)}s`).join(", ")}`);
});

test("stood_over_by_a_calm_player_facing_it_it_pleads", () => {
  const r = Clone.LIMIT - 0.3, me = [r, 0, r];
  const over = [r - 1.2, 0, r - 0.3], faceIt = toward(over, me); // (yaw facing the clone)
  // within reach + 0.5, facing it, still: after PLEAD_AFTER_MS it pleads
  const early = settle({ pos: me }, { pos: over, yaw: faceIt }, Math.floor((Feet.PLEAD_AFTER_MS - 100) / (1000 / 60)));
  assert.notEqual(early.mode, "plead");
  const p = settle({ pos: me }, { pos: over, yaw: faceIt }, 60);
  assert.equal(p.mode, "plead");
  assert.ok(p.crouch === true && p.pace === 0 && p.attack === null && p.take === null && p.intent === "helpless" && !("guard" in p));
  assert.ok(Math.abs(wrapA(p.face - toward(me, over))) < 1e-6, "it faces the player");
  // turned away: no plead
  assert.notEqual(settle({ pos: me }, { pos: over, yaw: faceIt + Math.PI }, 90).mode, "plead");
  // off its feet (kneeling), it pleads where it is, no crouch
  const knee = settle({ pos: [0, 0, 0], posture: 1 }, { pos: [0, 0, -1.4], yaw: Math.PI }, 60);
  assert.equal(knee.mode, "plead");
  assert.equal(knee.crouch, false);
  // pleading, then a rush: it cowers at once
  const f = Feet.create(), m = Mind.create();
  let x, now = 0;
  for (let i = 0; i < 60; i++, now += 1000 / 60) x = Feet.decide(f, m, view({ ...NO_HANDS, pos: me }, { pos: over, yaw: faceIt }), CLEVER, now, () => 0.5);
  assert.equal(x.mode, "plead");
  const rushAt = over.slice();
  for (let i = 0; i < 12; i++, now += 1000 / 60) {
    rushAt[0] += 0.03; // (1.8 m/s toward it)
    x = Feet.decide(f, m, view({ ...NO_HANDS, pos: me }, { pos: rushAt.slice(), yaw: faceIt }), CLEVER, now, () => 0.5);
  }
  assert.equal(x.mode, "cower");
  // pleading, then the player turns away and steps off: it stops after PLEAD_LEAVE_MS
  const g = Feet.create();
  for (let i = 0; i < 60; i++, now += 1000 / 60) x = Feet.decide(g, m, view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -1.4], yaw: Math.PI }), CLEVER, now, () => 0.5);
  assert.equal(x.mode, "plead");
  const left = now, seen = [];
  for (let i = 0; i < 90; i++, now += 1000 / 60) { x = Feet.decide(g, m, view({ ...NO_HANDS, pos: [0, 0, 0] }, { pos: [0, 0, -1.4], yaw: 0 }), CLEVER, now, () => 0.5); seen.push([now - left, x.mode]); }
  assert.ok(seen.every(([t, md]) => (t < Feet.PLEAD_LEAVE_MS - 20 ? md === "plead" : true)) && seen[seen.length - 1][1] !== "plead", JSON.stringify(seen.filter((s, k) => k % 10 === 0)));
});
