// (Rust core, slice 6) Two bots' state dumps compared (bots-replay.mjs
// --dump and the native host's replay --dump): for each field, the first
// frame where they part, and how many frames agree before it.
//   node game/client/tools/bots-dumpdiff.mjs js.jsonl rust.jsonl
import fs from "node:fs";
const [fa, fb] = process.argv.slice(2);
const read = (f) => fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const a = read(fa), b = read(fb), first = new Map();
const flat = (o, pre, out) => {
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) flat(v, pre ? `${pre}.${k}` : k, out);
  else out.set(pre, o);
  return out;
};
for (let i = 0; i < Math.min(a.length, b.length); i++) {
  const ma = new Map(), mb = new Map();
  for (const n of a[i].n) flat(n, `bot${n.id}`, ma);
  for (const n of b[i].n) flat(n, `bot${n.id}`, mb);
  for (const k of new Set([...ma.keys(), ...mb.keys()])) {
    const field = k.replace(/^bot\d+\./, "");
    if (first.has(field)) continue;
    if (ma.get(k) !== mb.get(k)) first.set(field, { frame: a[i].f, key: k, js: ma.get(k), rust: mb.get(k) });
  }
}
const fields = new Set();
for (const d of a.slice(0, 50)) for (const n of d.n) for (const k of flat(n, "", new Map()).keys()) fields.add(k);
for (const f of fields) {
  const d = first.get(f);
  console.log(d ? `${f}: parts at frame ${d.frame} (${d.key}: js ${JSON.stringify(d.js)}, rust ${JSON.stringify(d.rust)})` : `${f}: the same in all ${Math.min(a.length, b.length)} frames`);
}
