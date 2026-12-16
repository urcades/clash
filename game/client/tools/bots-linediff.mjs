// (Rust core, slice 6) The lines two replays sent (bots-replay.mjs and the
// native host's replay: "frame line" each), compared by kind: how many
// each sent and how many are the same line in the same frame.
//   node game/client/tools/bots-linediff.mjs js.txt rust.txt
import fs from "node:fs";
const read = (f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
const [a, b] = process.argv.slice(2).map(read);
const kind = (l) => l.split(" ")[1];
const bag = new Map();
for (const l of b) bag.set(l, (bag.get(l) || 0) + 1);
const rows = new Map(), row = (k) => rows.get(k) || (rows.set(k, { js: 0, rust: 0, same: 0 }), rows.get(k));
for (const l of a) { const r = row(kind(l)); r.js++; if (bag.get(l) > 0) { r.same++; bag.set(l, bag.get(l) - 1); } }
for (const l of b) row(kind(l)).rust++;
let first = null;
for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { first = { i, js: a[i], rust: b[i] }; break; }
for (const [k, r] of [...rows].sort((x, y) => y[1].js - x[1].js)) console.log(`${k.padEnd(12)} js ${String(r.js).padStart(6)}  rust ${String(r.rust).padStart(6)}  same ${String(r.same).padStart(6)}`);
console.log(first ? `first difference at line ${first.i + 1}: js "${(first.js || "").slice(0, 80)}", rust "${(first.rust || "").slice(0, 80)}"` : "the same lines");
