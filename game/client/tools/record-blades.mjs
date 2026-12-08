// Records where the browser's `Attack.blade` puts a held weapon, for the
// server's port of it (game/src/wield.rs `blades_match_the_browser`):
//
//   node game/client/tools/record-blades.mjs > game/tests/fixtures/blades.json
//
// Per weapon (the sword, mace, morning star, dagger, the spear in two
// hands, the spear in one, the gloves), in each hand it can be held in
// (the two-handed spear only in the right: `blade` keeps it in the right
// hand's frame), at four poses: the rest pose (every joint straight), the
// weapon carried (`Attack.apply` with no swing), the middle of its light
// swing's active stage (`Attack.apply`; the gloves' punch is the hand's
// own: light for the left fist, heavy for the right), and kneeling on a
// lost left shin (Motion's posture 1, a tilted and lowered root) with the
// weapon carried. Each pose is clamped (Rig.clamp) and placed at its own
// spot and facing, as a strike's target is drawn. An entry is the pose's
// 42 ints exactly as `Cut.request` sends a target `A`, the shape row's
// name (`arms.rs`: the one-handed spear's is `spear-1h`), the hand, the
// grip (hands on it; 1 for each glove), and `blade`'s base and tip in
// world mm (rounded) for the bones the browser draws from the unrounded
// pose.
//
// The rows are game/src/arms.rs's seed rows (geometry only: what `blade`
// and `style` read).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../test/load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "clone.js"]);
const { Rig, Motion, Attack, Voxels, Net, Cut } = globalThis;

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const poses = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const skin = Rig.skin(rig, poses.voxel_mm);
const VOXEL = poses.voxel_mm / 1000;

const zone = (from_mm, to_mm, contact, half_thickness_mm, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, length_mm, blade_mm: length_mm, hands, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, zones });
export const ROWS = {
  broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2)]),
  dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, { pointed: true })]),
  spear: row(800, 1600, 2, [zone(0, 1300, "blunt", 15), zone(1300, 1600, "piercing", 6, { pointed: true })]),
  "spear-1h": row(1200, 1200, 1, [zone(0, 900, "blunt", 15), zone(900, 1200, "piercing", 6, { pointed: true })]),
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12), zone(520, 700, "blunt", 45)]),
  "morning-star": row(120, 840, 1, [zone(0, 660, "blunt", 12), zone(660, 840, "blunt", 50, { spikes: 3 })]),
  gloves: row(0, 110, 2, [zone(0, 110, "blunt", 42, { soft: true })]),
};
// the light attack each is swung with (arms.rs; the spear in one hand its
// `light-1h`, the gloves' right fist its heavy)
const def = (windup_ms, active_ms, recover_ms) => ({ windup_ms, active_ms, recover_ms });
const DEFS = {
  broadsword: { light: def(180, 160, 260) }, dagger: { light: def(120, 110, 180) },
  spear: { light: def(220, 180, 300) }, "spear-1h": { light: def(183, 150, 240) },
  mace: { light: def(260, 180, 340) }, "morning-star": { light: def(300, 190, 380) },
  gloves: { light: def(100, 120, 160), heavy: def(220, 140, 260) },
};
// (shape row, hand, grip)
export const CASES = [
  ...["broadsword", "mace", "morning-star", "dagger", "spear-1h"].flatMap((w) => [[w, "right", 1], [w, "left", 1]]),
  ["spear", "right", 2],
  ["gloves", "right", 1], ["gloves", "left", 1],
];

const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const BOTH = { left: true, right: true };
const fresh = (base) => { const a = { lift: base.lift || 0 }; for (const k in rig.joints) a[k] = Float64Array.from(base[k]); return a; };

// the clone kneeling on its lost left shin (as test/posture.test.mjs makes it)
const kneeling = (() => {
  const bytes = fs.readFileSync(path.join(client, "test/fixtures/clone.bin"));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const ids = rig.parts.map((p) => p.id), leg = ids.indexOf("left-leg"), foot = ids.indexOf("left-foot");
  const knee = skin.splits.find((sp) => sp.part === leg).below;
  const set = Voxels.create();
  for (const v of msg.voxels) if (!(v.part === foot || (v.part === leg && v.y < knee - 8))) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  const rigid = Cut.rigid(set, skin, VOXEL);
  const s = { pos: [1.1, 0, -2.3], yaw: 2.2, speed: 0, stride: 0, air: 0, boost: 0, t: 1, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, -1], lame: 0, hands: [true, true], hull: Motion.hull(rig, rigid, VOXEL / 2) };
  Motion.settle(s, 1, s.fall);
  return s;
})();

// The four poses for one case: { name, root, angles (clamped) }.
function posesFor(id, hand, grip) {
  const weapon = ROWS[id], base = Motion.angles(rig, standing, Rig.zero(rig)), out = [];
  const rest = Rig.zero(rig);
  out.push({ name: "rest", root: { pos: [0.4, 0, -0.7], yaw: -2.5, pitch: 0, roll: 0 }, angles: rest });
  const carry = Rig.clamp(rig, Attack.apply(rig, fresh(base), null, 0, weapon, hand, grip));
  out.push({ name: "carry", root: { pos: [-1.6, 0, 0.9], yaw: 0.9, pitch: 0, roll: 0 }, angles: carry });
  const kind = id === "gloves" ? (hand === "left" ? "light" : "heavy") : "light";
  const st = Attack.style(weapon, grip);
  const variant = Attack.variant({ fwd: 0, side: 0, ground: true, boost: null }, st, kind);
  const swing = Attack.wield(Attack.start(DEFS[id][kind], kind, variant, 1000, { pitch: 0.2 }), weapon, { hand, grip, grasp: BOTH });
  if (id === "gloves" && swing.hand !== hand) throw new Error(`gloves: the ${kind} punch is the ${swing.hand} fist's`);
  const mid = Rig.clamp(rig, Attack.apply(rig, fresh(base), swing, 1000 + swing.windup + swing.active / 2, weapon, hand, grip));
  out.push({ name: `swing ${kind} ${variant}`, root: { pos: [2.05, 0, 1.35], yaw: -0.6, pitch: 0, roll: 0 }, angles: mid });
  const k = Motion.angles(rig, kneeling, Rig.zero(rig));
  const kneel = Rig.clamp(rig, Attack.apply(rig, k, null, 0, weapon, hand, grip));
  out.push({ name: "kneeling", root: Motion.root(kneeling, kneel), angles: kneel });
  return out;
}

// The 42 ints `Cut.request` sends for a target posed so.
function poseInts(root, angles) {
  const line = Cut.request(1, "x", "light", "slash", 0, 0, 100, [{ base: [0, 0, 0], tip: [0, 0, 1] }], [{ body: 2, pose: { pos: root.pos, yaw: root.yaw, pitch: root.pitch, roll: root.roll, angles } }]);
  return line.split(" ").slice(-42).map(Number);
}

export function record() {
  const entries = [];
  for (const [id, hand, grip] of CASES) for (const p of posesFor(id, hand, grip)) {
    const bones = Rig.matrices(rig, p.root, p.angles);
    const b = Attack.blade(rig, bones, ROWS[id], hand);
    const mm = (v) => v.map((x) => Math.round(x * 1000));
    entries.push({ name: p.name, pose: poseInts(p.root, p.angles), weapon: id, hand, grip, base: mm(b.base), tip: mm(b.tip) });
  }
  return entries;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.stdout.write(`[\n${record().map((e) => JSON.stringify(e)).join(",\n")}\n]\n`);
}
