// Records the one-handed mace's and morning star's swings as `Attack.apply`
// poses them, for test/two-hands.test.mjs `one_handed_swings_are_untouched`
// (the sword's are pinned by test/fixtures/sword-paths.json):
//
//   node game/client/tools/record-one-handed.mjs > game/client/test/fixtures/one-handed-poses.json
//
// Made from the code before the two-handed swings (stage 3A-2b, Task 5)
// were added; re-run it only to pin a deliberate change to them. Per weapon
// × kind × variant × pitch: every joint angle `apply` writes, standing, at
// 12 instants over the whole swing (windup, active, recovery).
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.window = globalThis;
globalThis.CORE_WASM = fs.readFileSync(path.join(client, "core.wasm")).toString("base64"); // (the shared core, as the page has it)
for (const f of ["core.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js"]) vm.runInThisContext(fs.readFileSync(path.join(client, f), "utf8"), { filename: f });
const { Rig, Motion, Attack } = globalThis;
const fixture = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);

export const ONE_HANDED_ROWS = {
  mace: { grip_mm: 120, length_mm: 700, blade_mm: 700, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 520, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 520, to_mm: 700, contact: "blunt", half_thickness_mm: 45 }] },
  "morning-star": { grip_mm: 120, length_mm: 850, blade_mm: 850, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 660, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 660, to_mm: 850, contact: "blunt", half_thickness_mm: 50, spikes: 3 }] },
};
export const ONE_HANDED_DEFS = {
  "mace/light": { windup_ms: 260, active_ms: 180, recover_ms: 340 }, "mace/heavy": { windup_ms: 520, active_ms: 220, recover_ms: 600 },
  "morning-star/light": { windup_ms: 300, active_ms: 190, recover_ms: 380 }, "morning-star/heavy": { windup_ms: 580, active_ms: 230, recover_ms: 660 },
};
const VARIANTS = ["slash", "sweep", "backhand", "stab", "chop", "lunge"];
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };

export function record() {
  const base = Motion.angles(rig, standing), out = {};
  for (const id of Object.keys(ONE_HANDED_ROWS)) for (const kind of ["light", "heavy"]) for (const variant of VARIANTS) for (const pitch of [0, 0.4]) {
    const row = ONE_HANDED_ROWS[id], swing = Attack.wield(Attack.start(ONE_HANDED_DEFS[`${id}/${kind}`], kind, variant, 1000, { pitch }), row);
    const total = swing.windup + swing.active + swing.recover, poses = [];
    for (let i = 0; i < 12; i++) {
      const a = {};
      for (const k in rig.joints) a[k] = Float64Array.from(base[k]);
      Attack.apply(rig, a, swing, 1000 + (total * (i + 0.5)) / 12, row);
      const flat = {};
      for (const k in rig.joints) flat[k] = Array.from(a[k], (v) => Math.round(v * 1e10) / 1e10);
      flat.lift = Number.isFinite(a.lift) ? Math.round(a.lift * 1e10) / 1e10 : null;
      poses.push(flat);
    }
    out[`${id}|${kind}|${variant}|${pitch}`] = poses;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(JSON.stringify(record()));
