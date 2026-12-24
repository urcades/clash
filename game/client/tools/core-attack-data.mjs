// The swing posing's tables (attack.js's keys, spans, stroke paths and
// carries) written out as Rust for the shared core: crates/core/src/attack_data.rs.
// The numbers are attack.js's own, as V8 holds them once the file has run
// (the ones it works out at load with Math.sin and Math.cos too), so the
// core poses bit for bit as the page does. Run it after any change to
// those tables, then tools/build-core.sh:
//   node game/client/tools/core-attack-data.mjs > crates/core/src/attack_data.rs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "attack.js"), "utf8");
const TABLES = ["GRIP", "PALM", "EDGE", "ELBOW_POLE", "ARM_KEYS", "ARM_KEYS_2H", "DOWN_KEYS_2H", "DOWN_WAIST_2H", "SPANS", "SPANS_2H", "CARRIES", "SPEAR_PATHS", "SPEAR_REF", "SPEAR_VARIANTS", "SPEAR_DOWN_PATHS", "SPEAR_DOWN_REF", "SPEAR1_DOWN_PATHS", "SPEAR1_DOWN_REF", "SPEAR_DRIVE_PATHS", "SPEAR_DRIVE_REF", "SPEAR1_DRIVE_PATHS", "SPEAR1_DRIVE_REF", "SPEAR_GUARD", "SPEAR1_PATHS", "SPEAR1_REF", "SPEAR1_GUARD", "DAGGER_PATHS", "DAGGER_REF", "DAGGER_VARIANTS", "FIST_KEYS", "FIST_SPANS", "FIST_GUARD", "SHIELD_KEYS", "SHIELD_KEYS_LONG", "SHIELD_KEYS_MIDDLE", "SHIELD_SPANS", "GROUND_KEYS", "STOMP_KEYS", "GUARDS"];
const marked = src.replace(/\n {2}return \{ fit, fits,/, `\n  return { __data: { ${TABLES.join(", ")} }, fit, fits,`);
if (marked === src) throw new Error("attack.js's export list moved: update the marker");
globalThis.window = globalThis;
globalThis.Ik = {};
(0, eval)(marked);
const D = window.Attack.__data;

const num = (x) => {
  if (!Number.isFinite(x)) throw new Error(`not a finite number: ${x}`);
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const v = (a) => `[${a.map(num).join(", ")}]`;
const rows = (k) => `&[${k.map(v).join(", ")}]`;
const opt = (x, f = num) => (x === undefined ? "None" : `Some(${f(x)})`);
const str = (s) => JSON.stringify(s);
const out = [];
const put = (s) => out.push(s);

put("//! attack.js's tables for the core's swing posing (attack.rs): written by");
put("//! game/client/tools/core-attack-data.mjs from attack.js as V8 runs it. Do");
put("//! not edit by hand: change attack.js and run the tool again.");
put("#![allow(clippy::approx_constant, clippy::excessive_precision, clippy::unreadable_literal)]");
put("");
put("use crate::attack::{Carry, Family, Keys, Span, StrokePath, StrokeVariant};");
put("");
for (const n of ["GRIP", "PALM", "EDGE", "ELBOW_POLE"]) put(`pub const ${n}: [f64; 3] = ${v(D[n])};`);
put(`pub const FIST_GUARD: [f64; 6] = ${v(D.FIST_GUARD)};`);
put("");

const keys = (name, obj) => {
  put(`pub const ${name}: &[(&str, Keys)] = &[`);
  for (const k of Object.keys(obj)) put(`    (${str(k)}, ${rows(obj[k])}),`);
  put("];");
};
keys("ARM_KEYS", D.ARM_KEYS);
keys("ARM_KEYS_2H", D.ARM_KEYS_2H);
keys("DOWN_KEYS_2H", D.DOWN_KEYS_2H);
put("pub const DOWN_WAIST_2H: &[(&str, [[f64; 2]; 3])] = &[");
for (const k of Object.keys(D.DOWN_WAIST_2H)) put(`    (${str(k)}, [${D.DOWN_WAIST_2H[k].map(v).join(", ")}]),`);
put("];");
keys("FIST_KEYS", D.FIST_KEYS);
keys("SHIELD_KEYS", D.SHIELD_KEYS);
keys("SHIELD_KEYS_LONG", D.SHIELD_KEYS_LONG);
keys("SHIELD_KEYS_MIDDLE", D.SHIELD_KEYS_MIDDLE);
put("");

const span = (s) => `Span { a: ${v(s.a)}, w: ${opt(s.w, v)}, waist: [${[0, 1, 2, 3].map((i) => v(s.waist[i] || [0, 0])).join(", ")}], keys: ${s.waist.length}, via: ${opt(s.via)}, via_waist: ${opt(s.viaWaist, v)}, follow: ${opt(s.follow)} }`;
const spans = (name, obj) => {
  for (const kind of ["light", "heavy"]) {
    put(`pub const ${name}_${kind.toUpperCase()}: &[(&str, Span)] = &[`);
    for (const k of Object.keys(obj[kind])) put(`    (${str(k)}, ${span(obj[kind][k])}),`);
    put("];");
  }
};
spans("SPANS", D.SPANS);
spans("SPANS_2H", D.SPANS_2H);
spans("FIST_SPANS", D.FIST_SPANS);
spans("SHIELD_SPANS", D.SHIELD_SPANS);
put("");

put("pub const CARRIES: &[(&str, Carry)] = &[");
for (const k of Object.keys(D.CARRIES)) { const c = D.CARRIES[k]; put(`    (${str(k)}, Carry { p: ${v(c.p)}, y: ${v(c.y)}, z: ${opt(c.z, v)} }),`); }
put("];");
put("");

const path = (p) => `StrokePath { from: ${v(p.from)}, via: ${opt(p.via, v)}, to: ${v(p.to)}, pitch0: ${num(p.pitch0 ?? 0)}, yaw0: ${num(p.yaw0 ?? 0)}, pitch: ${num(p.pitch)}, yaw: ${num(p.yaw)}, turn: ${num(p.turn ?? 0)}, waist: [${p.waist.map(v).join(", ")}], side: ${opt(p.side, v)} }`;
const paths = (name, obj) => {
  put(`pub const ${name}: &[(&str, StrokePath, Keys)] = &[`);
  for (const k of Object.keys(obj.p)) put(`    (${str(k)}, ${path(obj.p[k])}, ${rows(obj.r[k])}),`);
  put("];");
};
paths("SPEAR_PATHS", { p: D.SPEAR_PATHS, r: D.SPEAR_REF });
paths("SPEAR_DOWN_PATHS", { p: D.SPEAR_DOWN_PATHS, r: D.SPEAR_DOWN_REF });
paths("SPEAR_DRIVE_PATHS", { p: D.SPEAR_DRIVE_PATHS, r: D.SPEAR_DRIVE_REF });
paths("SPEAR1_PATHS", { p: D.SPEAR1_PATHS, r: D.SPEAR1_REF });
paths("SPEAR1_DOWN_PATHS", { p: D.SPEAR1_DOWN_PATHS, r: D.SPEAR1_DOWN_REF });
paths("SPEAR1_DRIVE_PATHS", { p: D.SPEAR1_DRIVE_PATHS, r: D.SPEAR1_DRIVE_REF });
put("pub const DAGGER_PATHS: &[(&str, Family)] = &[");
for (const fam of Object.keys(D.DAGGER_PATHS)) {
  const ps = D.DAGGER_PATHS[fam];
  put(`    (${str(fam)}, &[`);
  for (const k of Object.keys(ps)) put(`        (${str(k)}, ${path(ps[k])}, ${rows(D.DAGGER_REF[fam][k])}),`);
  put("    ]),");
}
put("];");
const variants = (name, obj) => {
  put(`pub const ${name}: &[(&str, StrokeVariant)] = &[`);
  for (const k of Object.keys(obj)) {
    const s = obj[k];
    put(`    (${str(k)}, StrokeVariant { family: ${opt(s.family, str)}, start: [${num(s.start.light)}, ${num(s.start.heavy)}], full: ${num(s.full)}, drop: ${num(s.drop)}, aim: ${opt(s.aim)}, yaw: ${num(s.yaw ?? 0)} }),`);
  }
  put("];");
};
variants("SPEAR_VARIANTS", D.SPEAR_VARIANTS);
variants("DAGGER_VARIANTS", D.DAGGER_VARIANTS);
const guard = (name, g) => put(`pub const ${name}: ([f64; 3], f64, f64) = (${v(g.palm)}, ${num(g.pitch)}, ${num(g.yaw)});`);
guard("SPEAR_GUARD", D.SPEAR_GUARD);
guard("SPEAR1_GUARD", D.SPEAR1_GUARD);
put("");
put(`pub const GROUND_RAISED: [f64; 6] = ${v(D.GROUND_KEYS.raised)};`);
put(`pub const GROUND_STRUCK: [f64; 6] = ${v(D.GROUND_KEYS.struck)};`);
put(`pub const STOMP_LIFT: [[f64; 6]; 2] = [${v(D.STOMP_KEYS.lift.light)}, ${v(D.STOMP_KEYS.lift.heavy)}];`);
put(`pub const STOMP_PLANT: [f64; 6] = ${v(D.STOMP_KEYS.plant)};`);
put("");
put("/// A guard family's keys (attack.js GUARDS): grip centre `p` and weapon way `y` at low, mid, high.");
put("#[derive(Clone, Copy, Debug)]");
put("pub struct GuardLevels { pub low: ([f64; 3], [f64; 3]), pub mid: ([f64; 3], [f64; 3]), pub high: ([f64; 3], [f64; 3]) }");
put("#[derive(Clone, Copy, Debug)]");
put("pub struct GuardKeys { pub keys: GuardLevels, pub left: Option<GuardLevels>, pub side_m: f64, pub side_turn: f64 }");
const lv = (g) => `GuardLevels { low: (${v(g.low.p)}, ${v(g.low.y)}), mid: (${v(g.mid.p)}, ${v(g.mid.y)}), high: (${v(g.high.p)}, ${v(g.high.y)}) }`;
put("pub const GUARDS: &[(&str, GuardKeys)] = &[");
for (const k of Object.keys(D.GUARDS)) {
  if (k === "shield" || k === "shieldPair") continue;
  const g = D.GUARDS[k];
  put(`    (${str(k)}, GuardKeys { keys: ${lv(g)}, left: ${g.left ? `Some(${lv(g.left)})` : "None"}, side_m: ${num(g.side.m)}, side_turn: ${num(g.side.turn)} }),`);
}
put("];");
const sh = D.GUARDS.shield, sp = D.GUARDS.shieldPair;
put(`pub const SHIELD_GUARD_KEYS: &[(f64, [f64; 6])] = &[${sh.keys.map((k) => `(${num(k[0])}, ${v(typeof k[1] === "string" ? sh[k[1]] : k[1])})`).join(", ")}];`);
put(`pub const SHIELD_GUARD_CROUCHED: [f64; 6] = ${v(sh.crouched)};`);
put(`pub const SHIELD_PAIR_GUARD: [[f64; 6]; 3] = [${v(sp.low)}, ${v(sp.mid)}, ${v(sp.high)}];`);
console.log(out.join("\n"));
