// Records the two-handed spear's thrusts as `Attack.apply` poses them, for
// test/spear-one.test.mjs `two_handed_spear_strokes_are_untouched`:
//
//   node game/client/tools/record-spear.mjs > game/client/test/fixtures/two-handed-spear-poses.json
//
// Made from the code before the one-handed spear (stage 3A-2b, Task 6) was
// added; re-run it only to pin a deliberate change to the two-handed
// thrusts. Per kind × variant × pitch × charge: every joint angle `apply`
// writes, standing, at 12 instants over the whole swing (windup, hold,
// active, recovery); and the carried pose (key "guard").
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

// the spear's row as game/src/arms.rs seeds it
export const SPEAR_ROW = {
  grip_mm: 800, length_mm: 1600, blade_mm: 1600, hands: 2, contact: "blunt", half_thickness_mm: 15,
  zones: [{ from_mm: 0, to_mm: 1300, contact: "blunt", half_thickness_mm: 15 }, { from_mm: 1300, to_mm: 1600, contact: "piercing", half_thickness_mm: 6, pointed: true }],
};
export const SPEAR_DEFS = { light: { windup_ms: 220, active_ms: 180, recover_ms: 300 }, heavy: { windup_ms: 460, active_ms: 220, recover_ms: 520 } };
const VARIANTS = ["thrust", "lunge", "jab-left", "jab-right", "draw-thrust", "plunge"];
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };

const flat = (a) => {
  const out = {};
  for (const k in rig.joints) out[k] = Array.from(a[k], (v) => Math.round(v * 1e10) / 1e10);
  out.lift = Number.isFinite(a.lift) ? Math.round(a.lift * 1e10) / 1e10 : null;
  return out;
};
const fresh = (base) => { const a = {}; for (const k in rig.joints) a[k] = Float64Array.from(base[k]); return a; };

export function record() {
  const base = Motion.angles(rig, standing), out = {};
  out.guard = [flat(Attack.apply(rig, fresh(base), null, 0, SPEAR_ROW))];
  for (const kind of ["light", "heavy"]) for (const variant of VARIANTS) for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
    const swing = Attack.wield(Attack.start(SPEAR_DEFS[kind], kind, variant, 1000, { pitch }, { chargeMs: 1000, quicken: 0.25 }), SPEAR_ROW);
    Attack.release(swing, 1000 + swing.windup + charge * 1000);
    const end = 1000 + swing.windup + charge * 1000 + swing.active + swing.recover, poses = [];
    for (let i = 0; i < 12; i++) poses.push(flat(Attack.apply(rig, fresh(base), swing, 1000 + ((end - 1000) * (i + 0.5)) / 12, SPEAR_ROW)));
    out[`${kind}|${variant}|${pitch}|${charge}`] = poses;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.stdout.write(JSON.stringify(record()));
