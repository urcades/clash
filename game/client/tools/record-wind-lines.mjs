// Records strike lines with wind in them, as main.js builds them in play,
// for the server's calibration tests of wind in the fight (game/src/strike.rs
// `a_spent_fighters_heavy_cuts_about_as_a_fresh_light` and the others of
// stage 3C, Task 9):
//
//   node game/client/tools/record-wind-lines.mjs > game/client/test/fixtures/wind-lines.json
//
// A new fixture: recorded once; never re-recorded or edited after the
// tests that read it are committed (a pin from here on;
// test/wind-lines.test.mjs checks the committed file against a fresh
// recording).
//
// Both bodies stand still (the strike's speed is 0), the clone at
// Clone.HOME facing −z, the player in front of it facing it, both with the
// clone's voxels (fixtures/clone.bin: both bodies spawn the same), the real
// `arms` rows (record-clash-lines.mjs's ARMS). Wind reaches a line only as
// main.js puts it there: the swing begun from Wind.tired's held (its
// windup stretched by the attacker's strength, R6) and Bout.strikeLine
// asking `env.winds` (Wind.claim of a store holding that wind: null at or
// above the fresh mark, so a fresh body writes nothing). The bodies are
// posed as the other recorders pose them, without the breath (at most
// 0.15° on the joints a swing does not drive, and none on a still guard's
// arm is asked for here).
//
// Three scenes, each entry keyed `scene|case|wind`:
//   attack  the player's sword light, sword heavy (let go at once) and a
//           fully charged spear thrust (the spear's light held its whole
//           charge time, `L`'s thrust) into the standing clone holding
//           nothing, the player's wind 1000, 400, 250, 0; its first contact
//           as main.js's cutFrame finds it (Bout.firstTouch each active
//           frame at 60 a second), its line Bout.strikeLine's. The spear is
//           aimed at the clone's left lung: the player stands SPEAR_SIDE m
//           to its own right of the line between them, looking level
//           (straight down the line it meets the heart and at most 1 or 2
//           of the 246 lung voxels: stage 3C Task 6; Task 9 tried sides
//           −0.15 to 0.15 m and pitches −0.2 to 0.06 and took the level
//           one that reaches the lung at every roll).
//   guard   the clone's sword light and heavy, let go at once, aimed at the chest
//           (the mind's aim) into the player holding the middle one-handed
//           sword guard fully risen (record-guard-lines.mjs's scene,
//           guard-scene.mjs), the player's (the guarding body's) wind 1000,
//           250, 0; the contact test cutFrame's with the guard's solids.
//   dash    a level sword sweep (the clone's broadsword light, variant
//           "sweep": the blade from 0.3 m to 1.5 m out of the clone, swept
//           across its front in 24 steps, as bout.test.mjs's
//           levelSlashMeets) at the height of the standing player's head
//           middle and at 0.30 m (the shins), against the player 1 m in
//           front posed at the middle of a dash straight back (Motion.angles
//           with boost 1, 12.5 m/s and the dash's full drop on the crouch
//           layer, Crouch.dashDepth), and the head-height sweep against it
//           standing (a check that the height is the head's). The line is
//           built whether or not the browser would send it; `met` is
//           whether the browser's contact test (Bout.firstTouch) met the
//           body, so the server's tests can say what the browser did.
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ARMS } from "./record-clash-lines.mjs";
import { GUARDS, guardingPlayer, standOff, aimFor, LEVEL_OF } from "./guard-scene.mjs";
import { load } from "../test/load.mjs";

load(["guard.js", "crouch.js", "wind.js"]);
const { Attack, Bout, Cut, Weapons, Clone, Motion, Rig, Net, Voxels, Crouch, Wind } = window;

const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const VOXEL_MM = poses.voxel_mm, SKIN = Rig.skin(rig, VOXEL_MM);
const PLAYER = 1, CLONE = 2;
const PATH_SAMPLES = 12; // main.js's
const CHARGING = { chargeMs: 900, quicken: 0.25 }; // strike.charge_ms, strike.charge_quicken
const FRAME_MS = 1000 / 60;
const T0 = 1000;
const KNOBS = Wind.DEFAULTS; // the wind knobs' defaults (fresh mark 500)

export const ATTACK_WINDS = [1000, 400, 250, 0];
export const GUARD_WINDS = [1000, 250, 0];
// the spear's aim at the clone's left lung (see the header)
export const SPEAR_SIDE = 0.1, SPEAR_PITCH = 0;
export const ATTACKS = {
  "sword-light": { weapon: "broadsword", hands: ["right"], kind: "light", charge: 0, dist: 1.2, side: 0, pitch: 0 },
  "sword-heavy": { weapon: "broadsword", hands: ["right"], kind: "heavy", charge: 0, dist: 1.2, side: 0, pitch: 0 },
  "spear-charged": { weapon: "spear", hands: ["right", "left"], kind: "light", charge: 1, dist: 1.8, side: SPEAR_SIDE, pitch: SPEAR_PITCH },
};
export const SHINS = 0.3; // m

const BODY_SET = (() => {
  const bytes = fs.readFileSync(new URL("../test/fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
})();
// main.js's placeBody: body `id` placed with `bones`, its bounding sphere
// (its own rigid set: Cut.place keeps the placed voxels on it)
function bodyOf(id, bones) {
  const v = { id, rigid: Cut.rigid(BODY_SET, SKIN, VOXEL_MM / 1000), placed: false, centre: [0, 0, 0], radius: 0, top: 0 };
  const w = Cut.place(v.rigid, bones), half = VOXEL_MM / 2000;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.rigid.count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[3 * i + k]); hi[k] = Math.max(hi[k], w[3 * i + k]); }
  v.centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  v.radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + half * Math.sqrt(3);
  v.top = hi[1] + half;
  v.placed = true;
  return v;
}
function holdsOf(id, weapon, hands, item) {
  const h = new Map();
  for (const hand of hands) h.set(`${id}:${hand === "right" ? 1 : 0}`, { item, weapon });
  return h;
}
const standingPose = (root) => ({ ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });
const standing = () => ({ speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const round3 = (x) => Math.round(x * 1000) / 1000;

// A store holding `wind` (a whole body's), as Wind keeps it, and what main.js
// asks of it: its strength for the windup (Wind.tired) and its claim for
// the line (Wind.claim).
function store(wind) {
  const w = Wind.create();
  w.wind = wind;
  return w;
}

// attack: the player's case `name` at `wind` into the standing clone.
export function attack(name, wind) {
  const c = ATTACKS[name];
  const pw = store(wind), t = Wind.strength(pw, T0, KNOBS);
  // the player stands `side` m to its own right (−x, facing +z) of the line to the clone
  const proot = { pos: [-c.side, 0, Clone.HOME[2] - c.dist], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const croot = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const holds = holdsOf(PLAYER, c.weapon, c.hands, 7); // (the clone holds nothing)
  const fp = Bout.fighter(PLAYER, CLONE), fc = Bout.fighter(CLONE, PLAYER);
  fp.position = proot.pos.slice();
  const held = Weapons.swingFor(ARMS, holds, PLAYER, c.kind);
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), c.kind);
  const s = Bout.begin(fp, Wind.tired(held, t, KNOBS), c.kind, variant, T0, CHARGING, { over: false, pitch: c.pitch, hover: null, feet: 0 }, rig);
  if (!s) throw new Error(`${name}: no swing`);
  s.model = held.weapon;
  s.id = 1;
  Attack.release(s, c.charge > 0 ? T0 + s.windup + c.charge * CHARGING.chargeMs : T0 + 1);
  fp.swing = s;
  const cheld = Weapons.swingFor(ARMS, new Map(), CLONE, "light");
  const cstate = { ...croot, ...standing(), t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1], posture: null, hands: [true, true] };
  const ca = Clone.finish(rig, cstate, Motion.angles(rig, cstate, Rig.zero(rig)), new Map(), null, T0, cheld.row, false, 1, null);
  const cr = { ...croot, lift: ca.lift || 0 }, cbody = bodyOf(CLONE, Rig.matrices(rig, cr, ca));
  const weapon = held.row, reach = Cut.reach(weapon, VOXEL_MM, Attack.drivesIn(s, weapon));
  const env = {
    rig, bodies: [cbody], target: (v) => (v.id === CLONE ? Clone.target(cstate, ca, cr) : null),
    voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES,
    winds: (id) => (id === PLAYER ? Wind.claim(pw, T0, KNOBS) : null),
  };
  let prev = null, prevU = 0;
  for (let now = T0; now < T0 + 4000; now += FRAME_MS) {
    const ph = Attack.phase(s, now);
    if (ph.stage === "recover" || ph.stage === "done") break;
    const pa = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing()), s, now, weapon, held.hand, held.grip));
    if (ph.stage !== "active") continue;
    fp.root = proot;
    fp.angles = pa;
    const blade = Attack.blade(rig, Rig.matrices(rig, proot, pa), weapon, held.hand);
    const g = Bout.firstTouch(prev, blade, [cbody], reach);
    if (g >= 0) {
      const u = prev ? prevU + (ph.u - prevU) * g : ph.u;
      const out = Bout.strikeLine(fp, env, now, weapon, u, !prev);
      if (!out) break;
      return { line: out.line, wind, windup_ms: round3(s.windup), u: round3(u), dist: c.dist, side: c.side, pitch: c.pitch };
    }
    prev = blade;
    prevU = ph.u;
  }
  throw new Error(`${name} at ${wind}: no contact`);
}

// guard: the clone's sword heavy into the player's middle sword guard, the
// player at `wind` (record-parry-lines.mjs's run, fully risen, with winds).
export function guard(kind, wind) {
  const g = GUARDS.sword, pw = store(wind);
  const dist = standOff("broadsword");
  const p = guardingPlayer(g, { level: LEVEL_OF.middle, side: 0 }, dist, 1);
  const holds = new Map([...holdsOf(CLONE, "broadsword", ["right"], 9), ...holdsOf(PLAYER, g.weapon, g.hands, 9)]);
  const held = Weapons.swingFor(ARMS, holds, CLONE, kind), row = held.row;
  const root = { pos: Clone.HOME.slice(), yaw: 0, pitch: 0, roll: 0, lift: 0 };
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(row, held.grip), kind);
  const f = Bout.fighter(CLONE, PLAYER), fp = Bout.fighter(PLAYER, CLONE);
  const height = aimFor("middle", p);
  const swing = Bout.begin(f, Wind.tired(held, 1, KNOBS), kind, variant, T0, CHARGING, { height, feet: 0 }, rig);
  swing.model = "broadsword";
  Attack.release(swing, T0 + 1);
  f.swing = swing;
  f.root = root;
  f.position = root.pos.slice();
  const s = standingPose(root);
  const pose = (t) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, t, row, held.grip === 2, held.grip, swing);
  const reach = Cut.reach(row, VOXEL_MM, Attack.drivesIn(swing, row));
  const bodies = Bout.placed([p.body], f, () => undefined);
  const env = {
    rig, bodies, target: (v) => (v.id === PLAYER ? Clone.target(standingPose(p.root), p.angles, p.root, PLAYER) : null),
    voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES, foe: { body: p.body, solids: p.solids, state: Bout.weaponState(fp, T0) },
    winds: (id) => (id === PLAYER ? Wind.claim(pw, T0, KNOBS) : null),
  };
  const start = Attack.activeEnd(swing) - swing.active;
  let prev = null, prevU = 0;
  for (let t = start; t < start + 2000; t += FRAME_MS) {
    const ph = Attack.phase(swing, t), angles = pose(t);
    if (ph.stage !== "active") break;
    const blade = Attack.blade(rig, Rig.matrices(rig, root, angles), row, swing.hand);
    const g0 = Bout.firstTouch(prev, blade, bodies, reach, p.solids, row);
    if (g0 >= 0) {
      const wt = Bout.weaponTouch(prev, blade, p.solids, row), gb = Bout.firstTouch(prev, blade, bodies, reach);
      const at = (x) => (prev ? prevU + (ph.u - prevU) * x : ph.u);
      const u = at(g0);
      f.angles = angles;
      const sl = Bout.strikeLine(f, env, t, row, u, !prev);
      if (!sl) break;
      const w = wt ? at(wt.u) : null, b = gb >= 0 ? at(gb) : -1;
      return { line: sl.line, wind, u: round3(u), weapon_first: w !== null && (b < 0 || w <= b), dist: round3(dist), height: round3(height) };
    }
    prev = blade;
    prevU = ph.u;
  }
  throw new Error(`guard ${kind} at ${wind}: no contact`);
}

// dash: the player 1 m in front of the clone, mid-dash straight back (or
// standing), and the clone's level sweep at `height`.
function dashingPlayer(dashing) {
  const pos = [0, 0, Clone.HOME[2] - 1], travel = [0, -1];
  const base = standingPose({ pos, yaw: Math.PI, pitch: 0, roll: 0, lift: 0 });
  const s = dashing ? { ...base, boost: 1, speed: window.Move.C.BOOST_SPEED, stride: 1, travel, crouch: Crouch.dashDepth(Crouch.DASH_DROP, travel) } : base;
  const angles = Rig.clamp(rig, Motion.angles(rig, s, Rig.zero(rig)));
  const root = Motion.root(s, angles), bones = Rig.matrices(rig, root, angles);
  return { angles, root, bones, body: bodyOf(PLAYER, bones) };
}
function headMiddle(b) {
  const head = rig.parts.findIndex((p) => p.id === "head"), w = Cut.place(b.body.rigid, b.bones);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < b.body.rigid.count; i++) if (b.body.rigid.bone[i] === head) { lo = Math.min(lo, w[3 * i + 1]); hi = Math.max(hi, w[3 * i + 1]); }
  return (lo + hi) / 2;
}
export const headHeight = () => headMiddle(dashingPlayer(false));
export function dash(at, dashing) {
  const height = at === "head" ? headHeight() : SHINS, p = dashingPlayer(dashing);
  const o = Clone.HOME, row = ARMS.weapons.broadsword, def = ARMS.attacks["broadsword/light"];
  const samples = [];
  for (let k = 0; k <= 24; k++) {
    const a = -Math.PI / 2 + Math.PI * k / 24, dir = [Math.sin(a), 0, -Math.cos(a)];
    samples.push({ base: [o[0] + 0.3 * dir[0], height, o[2] + 0.3 * dir[2]], tip: [o[0] + 1.5 * dir[0], height, o[2] + 1.5 * dir[2]] });
  }
  const reach = Cut.reach(row, VOXEL_MM, false);
  let met = false;
  for (let k = 1; k < samples.length; k++) if (Bout.firstTouch(samples[k - 1], samples[k], [p.body], reach) >= 0) { met = true; break; }
  const target = Clone.target(null, p.angles, p.root, PLAYER);
  const line = Cut.request(CLONE, "broadsword", "light", "sweep", 0, 0, def.active_ms, samples, [target]);
  return { line, met, height: round3(height), top: round3(p.body.top), dashing };
}

export function record() {
  const all = {};
  for (const name of Object.keys(ATTACKS)) for (const wind of ATTACK_WINDS) all[`attack|${name}|${wind}`] = attack(name, wind);
  for (const kind of ["light", "heavy"]) for (const wind of GUARD_WINDS) all[`guard|sword-${kind}|${wind}`] = guard(kind, wind);
  all["dash|head|dashing"] = dash("head", true);
  all["dash|shins|dashing"] = dash("shins", true);
  all["dash|head|standing"] = dash("head", false);
  return all;
}

// The file's text: one entry a line, so the server's tests read it by key.
export function format(all) {
  const keys = Object.keys(all);
  return "{\n" + keys.map((k, i) => ` ${JSON.stringify(k)}: ${JSON.stringify(all[k])}${i < keys.length - 1 ? "," : ""}`).join("\n") + "\n}\n";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.stdout.write(format(record()));
}
