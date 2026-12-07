// Fix-ups, item 11: the player's strike lines (as main.js's sendStrike
// builds them, record-strike-lines.mjs's scene) from 1.35 to 1.6 m in front
// of the clone, where 22 of 60 frontal cuts once clipped its carried sword;
// its sword carried still or trailing a turn (Attack.lagArm: the live
// weapon's lag, 0.3 rad to either side and 0.2 down: a guess at a turn's),
// each variant a movement key gives. A measure, not a pin: the lines go to
// the ignored Rust measure,
//
//   node game/client/tools/record-clip-lines.mjs > /tmp/clip-lines.json
//   CARRIED_LINES=/tmp/clip-lines.json cargo test -p duel how_often_a_normal_cut_clips -- --ignored --nocapture
import { rig, ARMS, PLAYER, cloneScene, sendStrikeLine, VELOCITY } from "./record-strike-lines.mjs";
const { Rig, Motion, Attack, Overhead, Weapons, Clone } = globalThis;
const T0 = 1000, HEAVY_HOLD_MS = 450, CHARGING = { chargeMs: 900, quicken: 0.25 };
const MOVES = [{ fwd: 0, side: 0 }, { fwd: 1, side: 0 }, { fwd: 0, side: 1 }, { fwd: 0, side: -1 }, { fwd: -1, side: 0 }];
const CASES = [
  { name: "sword-light", weapon: "broadsword", kind: "light", hands: ["right"] },
  { name: "sword-heavy", weapon: "broadsword", kind: "heavy", hands: ["right"] },
  { name: "mace-light", weapon: "mace", kind: "light", hands: ["right"] },
  { name: "mace-heavy", weapon: "mace", kind: "heavy", hands: ["right"] },
];
const DISTS = [1.35, 1.4, 1.45, 1.5, 1.55, 1.6];
const LAGS = { still: null, "trail-left": { yaw: 0.3, pitch: -0.2 }, "trail-right": { yaw: -0.3, pitch: -0.2 } };
function player(c, move, dist) {
  const holds = new Map();
  for (const hand of c.hands) holds.set(`${PLAYER}:${hand === "right" ? 1 : 0}`, { item: 7, weapon: c.weapon });
  const grasp = { left: true, right: true };
  const held = Weapons.swingFor(ARMS, holds, PLAYER, c.kind);
  const variant = Attack.variant({ ...move, ground: true, boost: 1e6 }, Attack.style(held.row, held.grip), c.kind);
  const swing = Overhead.beginSwing(held, c.kind, variant, T0, CHARGING, { over: false, pitch: 0, hover: null, feet: 0 }, rig, grasp);
  swing.model = held.weapon; swing.id = 1;
  Attack.release(swing, c.kind === "heavy" ? T0 + swing.windup + HEAVY_HOLD_MS : T0 + 1);
  const now = swing.t0 + swing.windup + (swing.holdMs || 0);
  const root = { pos: [0, 0, Clone.HOME[2] - dist], yaw: Math.PI, pitch: 0, roll: 0, lift: 0 };
  const angles = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
  Attack.apply(rig, angles, swing, now, held.row, held.hand, held.grip);
  Rig.clamp(rig, angles);
  return { swing, root, angles, position: root.pos.slice(), velocity: VELOCITY.slice(), now, weapon: held.row, variant };
}
// the clone's scene, its sword arm trailing by `lag` (the target's pose:
// the body is placed as it stands, which only says what is in reach)
function clone(lag) {
  const c = cloneScene();
  if (!lag) return c;
  Attack.lagArm(rig, c.angles, "right", lag.yaw, lag.pitch);
  return { ...c, target: () => Clone.target(c.state, c.angles, c.root) };
}
const out = {}, nulls = {};
for (const [lk, lag] of Object.entries(LAGS)) {
  const cl = clone(lag);
  for (const c of CASES) for (const [mi, m] of MOVES.entries()) for (const d of DISTS) {
    const p = player(c, m, d);
    const line = sendStrikeLine(p, cl, 0, true);
    const key = `${c.name}|${lag ? lk : "still"}|${p.variant}|${d}`;
    if (line === null) { nulls[key] = 1; continue; }
    out[key] = line;
  }
}
process.stderr.write(`${Object.keys(out).length} lines, ${Object.keys(nulls).length} nothing in reach\n`);
process.stdout.write(JSON.stringify(out, null, 1) + "\n");
