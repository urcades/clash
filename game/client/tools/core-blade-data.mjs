// Blade's tables (blade.js's COVER: what each guard really covers; GUARD_HANDS:
// where a raised guard holds the hand; PARTS: a standing body's parts) written out as Rust for the shared core: crates/core/src/blade_data.rs.
// Run it after any change to those tables, then tools/build-core.sh:
//   node game/client/tools/core-blade-data.mjs > crates/core/src/blade_data.rs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
globalThis.window = globalThis;
(0, eval)(readFileSync(join(here, "..", "blade.js"), "utf8"));
const { COVER, COVER_LEVELS, GUARD_HANDS, PARTS } = window.Blade;
const CLASSES = ["cut", "sweep", "backhand", "thrust"];
const num = (x) => {
  if (!Number.isFinite(x)) throw new Error(`not a finite number: ${x}`);
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const out = [];
out.push("//! Blade's tables (`game/client/blade.js`'s COVER, GUARD_HANDS, PARTS), written by");
out.push("//! game/client/tools/core-blade-data.mjs: do not edit by hand.");
out.push("");
out.push(`pub const COVER_LEVELS: [f64; ${COVER_LEVELS.length}] = [${COVER_LEVELS.map(num).join(", ")}];`);
out.push("/// A guard's cover: by class (cut, sweep, backhand, thrust), by level, the spans (m) it covers.");
out.push("pub type Cover = [[&'static [[f64; 2]]; 5]; 4];");
out.push("/// COVER's guards, by name, in the page's order.");
out.push("pub const COVER: &[(&str, Cover)] = &[");
for (const [name, rows] of Object.entries(COVER)) {
  if (Object.keys(rows).join() !== CLASSES.join()) throw new Error(`${name}: classes not ${CLASSES}`);
  const cls = CLASSES.map((c) => {
    if (rows[c].length !== COVER_LEVELS.length) throw new Error(`${name}.${c}: not one row a level`);
    return `[${rows[c].map((spans) => `&[${spans.map(([lo, hi]) => `[${num(lo)}, ${num(hi)}]`).join(", ")}]`).join(", ")}]`;
  });
  out.push(`    (${JSON.stringify(name)}, [${cls.join(", ")}]),`);
}
out.push("];");
out.push("/// GUARD_HANDS: by family, at each level, [fraction of the height, m to the right].");
out.push("pub const GUARD_HANDS: &[(&str, [[f64; 2]; 5])] = &[");
for (const [name, rows] of Object.entries(GUARD_HANDS)) out.push(`    (${JSON.stringify(name)}, [${rows.map(([f, s]) => `[${num(f)}, ${num(s)}]`).join(", ")}]),`);
out.push("];");
out.push("/// PARTS: a standing body's parts, [fraction of its height, m to its right].");
out.push("pub const PARTS: &[(&str, [f64; 2])] = &[");
for (const [name, [f, s]] of Object.entries(PARTS)) out.push(`    (${JSON.stringify(name)}, [${num(f)}, ${num(s)}]),`);
out.push("];");
console.log(out.join("\n"));
