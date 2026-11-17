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
