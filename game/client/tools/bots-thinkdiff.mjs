// Compares two think dumps (bots-replay.mjs --think and the native
// host's replay --think), line by line: the first differences, by path,
// with the posing and senses handles left out (they are addresses).
//
//   node game/client/tools/bots-thinkdiff.mjs js.jsonl rust.jsonl [--lines N] [--skip K] [--most M] [--part 1|2]
// (--part: the front's arguments alone, or the back's)
import fs from "node:fs";
import readline from "node:readline";

const [a, b] = process.argv.slice(2);
const opt = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? Number(process.argv[i + 1]) : d; };
const part = opt("part", -1), lines = opt("lines", 1), skip = opt("skip", 0), most = opt("most", 40);
const MASK = new Set(["rig", "senses"]);

function diff(x, y, path, out) {
  if (out.length >= most) return;
  if (x === y) return;
  if (/\.brink\[3\]$/.test(path)) return; // (the core place's handle)
  if (typeof x === "number" && typeof y === "number" && (x === y || (Number.isNaN(x) && Number.isNaN(y)))) return;
  if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) {
    if (Array.isArray(x)) {
      if (x.length !== y.length) out.push(`${path}: length ${x.length} vs ${y.length}`);
      for (let i = 0; i < Math.min(x.length, y.length); i++) diff(x[i], y[i], `${path}[${i}]`, out);
    } else {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (MASK.has(k)) continue;
        if (!(k in x)) out.push(`${path}.${k}: missing in js (${JSON.stringify(y[k])?.slice(0, 80)})`);
        else if (!(k in y)) out.push(`${path}.${k}: missing in rust (${JSON.stringify(x[k])?.slice(0, 80)})`);
        else diff(x[k], y[k], `${path}.${k}`, out);
      }
    }
    return;
  }
  out.push(`${path}: ${JSON.stringify(x)?.slice(0, 100)} vs ${JSON.stringify(y)?.slice(0, 100)}`);
}

const ra = readline.createInterface({ input: fs.createReadStream(a) })[Symbol.asyncIterator]();
const rb = readline.createInterface({ input: fs.createReadStream(b) })[Symbol.asyncIterator]();
let n = 0, shown = 0, same = 0;
for (;;) {
  const [x, y] = await Promise.all([ra.next(), rb.next()]);
  if (x.done || y.done) break;
  n++;
  if (n <= skip) continue;
  if (x.value === y.value) { same++; continue; }
  const out = [];
  const pick = (v) => (part >= 0 ? [v[0], v[part]] : v);
  diff(pick(JSON.parse(x.value)), pick(JSON.parse(y.value)), "", out);
  if (!out.length) { same++; continue; }
  if (shown < lines) { console.log(`line ${n}:`); for (const o of out) console.log("  " + o); }
  shown++;
}
console.log(`${n} lines, ${same} the same past ${skip}`);
