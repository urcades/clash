// Records the player's strike lines as main.js's `sendStrike` builds them,
// for test/bout.test.mjs `the_players_strike_lines_are_unchanged`:
//
//   node game/client/tools/record-strike-lines.mjs > game/client/test/fixtures/player-strike-lines.json
//
// Made from the code before `bout.js` (stage 3A-3, Task 2) lifted the strike
// glue out of main.js; do not re-run it after that change: the fixture is
// the evidence of what the player sent before it.
//
// The scene: the player on the line from its spawn to the clone at
// Clone.HOME (facing it, yaw π), `DIST` metres from it (nearer than the
// spawn's 8 m so that each swing reaches the clone), walking toward it at
// `VELOCITY`; the clone as a fresh arena spawns it (fixtures/clone.bin)
// standing at home holding its sword, placed as main.js's `placeBody`
// places it. Each swing is begun as `makeSwing` begins it (Weapons.swingFor,
// Attack.canSwing, Overhead.beginSwing with today's `charging` and a level
// first-person aim, the variant `currentVariant` gives with no movement key
// down), let go (a light at once, a heavy after `HEAVY_HOLD_MS` past its
// windup), and posed (Motion.angles standing, Attack.apply, Rig.clamp).
// Then, at u = 0 (the active stage's first frame) and u = 0.5, the strike
// line is built calling the same public functions in the same order as
// `sendStrike` (Attack.path, Attack.carryThrough / endTravel, Cut.markThrust,
// Cut.nearby, Cut.fromSkin, Clone.target, Cut.head, Attack.charge,
// Cut.request).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../test/load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "overhead.js", "voxels.js", "net.js", "cut.js", "weapons.js", "pieces.js", "clone.js"]);
const { Rig, Motion, Attack, Overhead, Voxels, Net, Cut, Weapons, Pieces, Clone } = globalThis;

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const poses = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
export const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const skin = Rig.skin(rig, poses.voxel_mm);
export const VOXEL_MM = poses.voxel_mm;
export const PLAYER = 1, CLONE = 2;
export const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // main.js's `charging` before tuning
const T0 = 1000; // ms: when each swing is begun
const HEAVY_HOLD_MS = 450; // a heavy held this long past its windup (charge 0.5)
export const VELOCITY = [0.3, 0, 1.0]; // m/s: the player's, mostly toward the clone

// The `arms` rows (as game/src/arms.rs names them; the numbers are the
// tests' usual ones, enough to pin what the line is built from).
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
export const ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
    dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
    fist: row(0, 60, 1, [zone(0, 60, "blunt", 30, 30, { soft: true })]),
    mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
    spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]),
    "spear-1h": row(1200, 1200, 1, [zone(0, 900, "blunt", 15, 20), zone(900, 1200, "piercing", 6, 4, { pointed: true })]),
  },
  attacks: {
    "broadsword/light": attack(88, 180, 160, 260), "broadsword/heavy": attack(500, 420, 200, 480),
    "broadsword/light-2h": attack(117, 150, 133, 325), "broadsword/heavy-2h": attack(667, 350, 167, 600),
    "dagger/light": attack(50, 120, 110, 180), "dagger/heavy": attack(220, 280, 140, 320),
    "fist/light": attack(30, 100, 100, 160), "fist/heavy": attack(90, 260, 140, 300),
    "mace/light": attack(140, 260, 180, 340), "mace/heavy": attack(620, 520, 220, 600),
    "mace/light-2h": attack(117, 150, 133, 325), "mace/heavy-2h": attack(667, 350, 167, 600),
    "spear/light": attack(120, 240, 170, 300), "spear/heavy": attack(450, 460, 210, 520),
    "spear/light-1h": attack(60, 183, 150, 240), "spear/heavy-1h": attack(68, 383, 183, 416),
  },
};

// The cases: weapon, kind, which hand(s) hold it, and how far (m) the
// player stands from the clone (centre to centre).
export const CASES = [
  { name: "sword-light", weapon: "broadsword", kind: "light", hands: ["right"], dist: 1.2 },
  { name: "sword-heavy", weapon: "broadsword", kind: "heavy", hands: ["right"], dist: 1.2 },
  { name: "spear-light", weapon: "spear", kind: "light", hands: ["right", "left"], dist: 1.8 },
  { name: "dagger-light", weapon: "dagger", kind: "light", hands: ["right"], dist: 0.7 },
  { name: "mace-light-2h", weapon: "mace", kind: "light", hands: ["right", "left"], dist: 1.1 },
  { name: "sword-light-left", weapon: "broadsword", kind: "light", hands: ["left"], dist: 1.2 },
  // (beyond the brief's list: holding nothing, a punch, whose path carries
  // on past the active stage: Attack.carryThrough / endTravel)
  { name: "fist-light", weapon: null, kind: "light", hands: [], dist: 0.6 },
];
export const US = [0, 0.5];

function fixtureClone() {
  const bytes = fs.readFileSync(path.join(client, "test/fixtures/clone.bin"));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}

// main.js's placeBody: the body placed with `bones`, its bounding sphere.
function placeBody(v, bones) {
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < v.rigid.count; i++) {
    const x = w[3 * i], y = w[3 * i + 1], z = w[3 * i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  v.centre = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  v.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + half * Math.sqrt(3);
  v.top = y1 + half;
  v.placed = v.rigid.count > 0 && Number.isFinite(v.radius);
}

// The clone at home, standing, its sword in its right hand (the frame's
// clone: Motion.angles, Clone.arm), placed; and the strike target main.js
// makes of it.
export function cloneScene() {
  const holds = Net.decode("holds\n2 1 2 broadsword").holds;
  const state = { pos: Clone.HOME.slice(), yaw: 0 };
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const pose = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const angles = Rig.clamp(rig, Clone.arm(rig, Motion.angles(rig, pose, Rig.zero(rig)), holds, T0));
  const body = { id: CLONE, rigid: Cut.rigid(fixtureClone(), skin, VOXEL_MM / 1000), placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  placeBody(body, Rig.matrices(rig, root, angles));
  return { state, root, angles, body, target: () => Clone.target(state, angles, root) };
}

// One case's player: its holds, the swing as makeSwing begins it (let go
// as above), its root, and its angles posed at `now` (u of the active
// stage). Returns { swing, root, angles, position, velocity, now, weapon }.
export function playerScene(c, u) {
  const holds = new Map();
  for (const hand of c.hands) holds.set(`${PLAYER}:${hand === "right" ? 1 : 0}`, { item: 7, weapon: c.weapon });
  const grasp = { left: true, right: true };
  const held = Weapons.swingFor(ARMS, holds, PLAYER, c.kind);
  if (!held || !Attack.canSwing(held.row, c.kind, grasp, held.hand, held.grip)) throw new Error(`${c.name}: no swing`);
  // (currentVariant with no movement key down, on the ground, no dash)
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: 1e6 }, Attack.style(held.row, held.grip), c.kind);
  const state = { over: false, pitch: 0, hover: null, feet: 0 };
  const swing = Overhead.beginSwing(held, c.kind, variant, T0, CHARGING, state, rig, grasp);
  swing.model = held.weapon;
  swing.id = 1;
  Attack.release(swing, c.kind === "heavy" ? T0 + swing.windup + HEAVY_HOLD_MS : T0 + 1);
  const start = swing.t0 + swing.windup + (swing.holdMs || 0);
  const now = start + u * swing.active;
  const z = Clone.HOME[2] - c.dist;
  const root = { pos: [0, 0, z], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
  const angles = Motion.angles(rig, standing);
  Attack.apply(rig, angles, swing, now, held.row, held.hand, held.grip);
  Rig.clamp(rig, angles);
  return { swing, root, angles, position: root.pos.slice(), velocity: VELOCITY.slice(), now, weapon: held.row };
}

// main.js's speedToward, for the player at `position` moving at `velocity`.
function speedToward(position, velocity, target) {
  const dx = target[0] - position[0], dz = target[2] - position[2], d = Math.hypot(dx, dz);
  return d > 0 ? Math.max(0, (velocity[0] * dx + velocity[2] * dz) / d) : 0;
}

// sendStrike's line (steps 1-6), as main.js builds it today; null when no
// target is in reach.
export function sendStrikeLine(p, clone, u, first) {
  const { swing, root, angles, now, weapon } = p;
  const thrustCos = Cut.THRUST_COS;
  const placedBodies = () => [clone.body];
  const reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(swing, weapon));
  const stroke = Attack.path(rig, root, angles, weapon, swing, u, PATH_SAMPLES);
  let samples = Attack.carryThrough(stroke, weapon, Weapons.style(weapon) === "fists" ? Attack.endTravel(rig, root, angles, weapon, swing) : null);
  Cut.markThrust(samples, reach, thrustCos, VOXEL_MM);
  const after = samples.length - stroke.length;
  let near = Cut.nearby(samples, placedBodies(), reach);
  if (first && Attack.drivesIn(swing, weapon)) samples = Cut.fromSkin(samples, near.map((v) => v.rigid), reach);
  const before = samples.length - stroke.length - after;
  if (before) near = Cut.nearby(samples, placedBodies(), reach);
  const targets = [];
  for (const v of near) {
    if (v.id === CLONE) targets.push(clone.target());
  }
  if (!targets.length) return null;
  const spanMs = Math.max(1, (1 - u) * swing.active * (samples.length - 1) / (stroke.length - 1));
  return Cut.request(PLAYER, swing.weapon, swing.attack || swing.kind, swing.variant, speedToward(p.position, p.velocity, near[0].centre),
    Attack.charge(swing, now), spanMs, samples, targets);
}

export function record() {
  const clone = cloneScene(), out = {};
  for (const c of CASES) for (const u of US) {
    const line = sendStrikeLine(playerScene(c, u), clone, u, u === 0);
    if (line === null) throw new Error(`${c.name} at u ${u}: nothing in reach at ${c.dist} m`);
    out[`${c.name}|${u}`] = line;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(JSON.stringify(record(), null, 1) + "\n");
