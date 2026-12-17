// The yard, worn (Ed, 2026-12-17: an old temple worn by eons of acid rain):
// carves the yard's stair treads and the lips of its stone tops on the
// game's 20 mm voxel, into game/models/yard.txt itself, so the server, the
// page and the native bots read the same boxes and pin nothing new.
//
//   node game/client/tools/yard-wear.mjs [--stairs 0.97] [--tops 0.37] [--check] [file]
//
// It is safe to run again after editing the yard by hand: every line it
// replaced is kept, commented out as `# worn: <line>`, and everything it
// adds is between the WORN and END WORN markers (put at the end the first
// time; lines after END WORN, such as another tool's section, are kept).
// Each run first puts those lines back and drops the section, then carves
// afresh. Edit the commented lines (they are the plan), never the carved
// section; then run this again. `--check` fails if the file is stale.
//
// What it carves (ported from the viewer's treads.js and caps.js, made lean:
// about 11k blocks in all instead of ~55k; Ed's viewer settings, stairs 97
// and broken tops 37, are the defaults):
// - each stair becomes a box per tread (the stair's block size) with a
//   heightfield of 20 mm columns on top: the nosing rounded, a worn dip in
//   the walking lane(s) (its outline stepped every 100 mm along the tread,
//   so few boxes), chipped corners. One cut box under the whole flight
//   keeps the earth out (one cut box per stair, not per tread: a
//   build checks every cut box per ground cell).
// - each concrete box's top 320 mm is given back as a coping: a slab of its
//   own stones over the middle and a carved lip round the edge (columns
//   100 mm in): sunk a voxel, its corners worn round, chips bitten out.
//   Cells another part stands on are left whole. Seams between stones are
//   not carved (they are paint). Only `concrete` wears (the decor's own
//   stones are carved already).
// Carved pieces are cut 0 and of `<material>-worn`, a copy of the stone with
// no joints drawn (pattern rock) and no per-block shade, so a tread reads
// as one stone.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const V = 20; // the voxel (mm)
const MARK = "# ==== WORN: made by game/client/tools/yard-wear.mjs; edit the `# worn:` lines above and run it again ====";
const END = "# ==== END WORN ====";
const DIRS = { px: [0, 1], nx: [0, -1], pz: [2, 1], nz: [2, -1] };
// the building stone whose tops wear (not the decor's own stones: statues
// and the like are carved already); stairs wear in these and oldstone
const WEARS = new Set(["concrete"]);
const STAIRS = new Set(["concrete", "oldstone"]);

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let x = s; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function strHash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

// Greedy rectangles over the cells of a W x D map where pick(u, v) holds,
// each as [u0, v0, u1, v1] (exclusive ends).
function rects(W, D, pick) {
  const used = new Uint8Array(W * D), out = [];
  const ok = (u, v) => !used[v * W + u] && pick(u, v);
  for (let v = 0; v < D; v++) for (let u = 0; u < W; u++) {
    if (!ok(u, v)) continue;
    let u1 = u; while (u1 + 1 < W && ok(u1 + 1, v)) u1++;
    let v1 = v; grow: while (v1 + 1 < D) { for (let x = u; x <= u1; x++) if (!ok(x, v1 + 1)) break grow; v1++; }
    for (let y = v; y <= v1; y++) for (let x = u; x <= u1; x++) used[y * W + x] = 1;
    out.push([u, v, u1 + 1, v1 + 1]);
  }
  return out;
}
// A heightfield's columns: for each depth k < K, the rectangles of cells k
// deep (a cell K deep has nothing over the base). `skip(u, v)`: not ours.
// As [y0, y1, rect] in voxels over the base (0 .. K): either columns, a
// box per run of cells equally deep, or layers, a box per run of cells at
// least so high in each 20 mm layer; whichever is fewer.
function columns(d, W, D, K, skip = () => false) {
  const cols = [], layers = [];
  for (let k = 0; k < K; k++) for (const r of rects(W, D, (u, v) => d[v * W + u] === k && !skip(u, v))) cols.push([0, K - k, r]);
  for (let L = 0; L < K; L++) for (const r of rects(W, D, (u, v) => d[v * W + u] <= K - 1 - L && !skip(u, v))) layers.push([L, L + 1, r]);
  return layers.length < cols.length ? layers : cols;
}

// ---- the treads ----
const TK = 4; // carve at most 4 voxels (80 mm) under a tread's top
// depth map over W (across) x D (back from the nosing) cells, `t` 0..1
function tread(W, D, t, r) {
  const d = new Uint8Array(W * D), c = W / 2;
  const at = (u, v, k) => { if (u >= 0 && u < W && v >= 0 && v < D) d[v * W + u] = Math.min(TK, Math.max(d[v * W + u], k)); };
  const lanes = W > 160 ? [c - W * 0.18, c + W * 0.18] : [c]; // wide flights (over 3.2 m): two worn lanes
  const half = (W > 160 ? W * 0.2 : W * 0.38) * (0.9 + 0.2 * r());
  // (a narrow flight, under 2 m, keeps its middle flat: the bots' map
  // needs a third of each 0.5 m cell at one height, and a 1 m flight's dip
  // would leave none; Nav, crates/core/src/nav.rs COVER)
  const deep = W < 100 ? 0 : t * 2.4 * (0.85 + 0.3 * r());
  for (let v = 0; v < D; v++) {
    // the dip: deepest a third back, rounded across; along the tread its
    // outline changes every 5 voxels (100 mm), so each level is few boxes
    const vb = Math.floor(v / 5) * 5 + 2.5;
    const along = Math.max(0, 1 - ((vb - D * 0.35) / (D * 0.85)) ** 2);
    const nose = v === 0 ? 1 + t * 2 : v === 1 ? t * 1.2 : 0;
    for (let u = 0; u < W; u++) {
      let s = 0; for (const l of lanes) s = Math.max(s, 1 - ((u - l) / half) ** 2);
      at(u, v, Math.round(nose + deep * Math.max(0, s) ** 0.7 * along));
    }
  }
  // chips: the front corners always, a few along the nosing; each a
  // stepped bite, deeper at the lip
  const chip = (u0, w, dd, k) => { for (let v = 0; v < dd; v++) for (let u = u0 + (u0 === 0 ? 0 : v); u < u0 + w - (u0 === 0 ? v : 0); u++) at(u, v, k - (v > dd / 2 ? 1 : 0)); };
  const cw = () => 3 + Math.floor(r() * 5 * t), cd = () => 2 + Math.floor(r() * 2 * t), ck = () => 3 + Math.floor(r() * 2 * t);
  if (t > 0.05) { chip(0, cw(), cd(), ck()); const w = cw(); chip(W - w, w, cd(), ck()); }
  const n = Math.floor((W / 150) * t * (0.4 + r()));
  for (let i = 0; i < n; i++) chip(Math.floor(r() * W), cw(), cd(), ck());
  return d;
}
// the boxes of stair line `w` (split words), worn by t
function stairBoxes(w, t, mat) {
  const name = w[1];
  const [x0, y0, z0, x1, z1] = w.slice(3, 8).map(Number), dir = w[8];
  const [steps, rise, thick, bx, by, bz, cut] = w.slice(9, 16).map(Number);
  const [axis, sign] = DIRS[dir];
  const lo = axis === 0 ? x0 : z0, hi = axis === 0 ? x1 : z1, len = (hi - lo) / steps;
  const wlo = axis === 0 ? z0 : x0, whi = axis === 0 ? z1 : x1;
  const W = Math.round((whi - wlo) / V), D = Math.round(len / V);
  const r = rng(strHash(name)), out = [];
  // one cut box under the whole flight (thick 0: every step is solid to
  // y0), up to the first tread's carving: as high as it can be, so it
  // stands out of the ground round it (tools/yard-collars.py takes a cut
  // part whose top is under the ground for a cellar, and leaves it open)
  const under = thick === 0 && cut ? Math.max(V, rise - TK * V) : 0;
  if (under) out.push(`box ${name}-under ${w[2]} ${x0} ${y0} ${z0} ${x1} ${y0 + under} ${z1} ${bx} ${under} ${bz} 0 ${cut}`);
  for (let i = 0; i < steps; i++) {
    const a = sign > 0 ? lo + i * len : hi - (i + 1) * len, b = a + len;
    const top = y0 + rise * (i + 1), bottom = thick > 0 ? Math.max(y0, top - thick) : y0 + under;
    const K = Math.max(0, Math.min(TK, Math.floor((top - bottom - V) / V)));
    const base = top - K * V;
    // tread cells (u across, v back from the nosing) to a box from ya to yb
    const put = (u0, v0, u1, v1, ya, yb, m, tag, blk, c) => {
      const A = sign > 0 ? [a + v0 * V, a + v1 * V] : [b - v1 * V, b - v0 * V];
      const Wd = [wlo + u0 * V, wlo + u1 * V];
      const [qx0, qx1, qz0, qz1] = axis === 0 ? [A[0], A[1], Wd[0], Wd[1]] : [Wd[0], Wd[1], A[0], A[1]];
      const [kx, ky, kz] = blk || [qx1 - qx0, yb - ya, qz1 - qz0];
      out.push(`box ${name}-${i}${tag} ${m} ${qx0} ${ya} ${qz0} ${qx1} ${yb} ${qz1} ${kx} ${ky} ${kz} 0 ${c}`);
    };
    put(0, 0, W, D, bottom, base, w[2], "", [bx, by, bz], thick > 0 ? cut : 0);
    if (K === 0) continue;
    const d = tread(W, D, t, r);
    for (const [ya, yb, [u0, v0, u1, v1]] of columns(d, W, D, K)) put(u0, v0, u1, v1, base + ya * V, base + yb * V, mat, "w", null, 0);
  }
  return out;
}

// ---- the tops ----
const CK = 3; // carved at most 3 voxels (60 mm) deep
const RIM = 5; // carved within 5 voxels (100 mm) of the edge
// The coping course: 320 mm, more than a body's step (Nav's 0.3 m), so the
// box's own top under it is no place to stand (Nav counts every top a body
// fits over as a place; one 60 mm under the coping would be a second one).
const CH = 320;
function lip(W, D, c, r, covered) {
  const d = new Uint8Array(W * D);
  const at = (u, v, k) => { if (u >= 0 && u < W && v >= 0 && v < D && !covered(u, v)) d[v * W + u] = Math.min(CK, Math.max(d[v * W + u], k)); };
  // the lip sunk a voxel all round
  for (let u = 0; u < W; u++) { at(u, 0, 1); at(u, D - 1, 1); }
  for (let v = 0; v < D; v++) { at(0, v, 1); at(W - 1, v, 1); }
  // corners worn round: a stepped notch
  for (const [cu, su] of [[0, 1], [W - 1, -1]]) for (const [cv, sv] of [[0, 1], [D - 1, -1]]) {
    const rc = 1 + Math.round(c * 2.5 * (0.6 + 0.8 * r()));
    for (let i = 0; i <= rc; i++) for (let j = 0; j <= rc; j++) if (i + j <= rc + 1) at(cu + su * i, cv + sv * j, i + j < rc ? (c > 0.5 ? 3 : 2) : i + j === rc ? 2 : 1);
  }
  // chips along the edges: a bite, deeper at the lip
  const per = 2 * (W + D), n = Math.round((per / 250) * c * (0.4 + 1.2 * r()));
  for (let k = 0; k < n; k++) {
    const len = 4 + Math.floor(r() * 10 * (0.4 + c)), dep = Math.min(RIM, 2 + Math.floor(r() * 3 * (0.3 + c))), kk = 2 + (r() < 0.3 + 0.5 * c ? 1 : 0);
    const p = Math.floor(r() * per);
    for (let a = 0; a < len; a++) for (let e = 0; e < dep; e++) {
      const kx = a === 0 || a === len - 1 || e === dep - 1 ? kk - 1 : kk;
      const q = (p + a) % per;
      if (q < W) at(q, e, kx); else if (q < W + D) at(W - 1 - e, q - W, kx);
      else if (q < 2 * W + D) at(W - 1 - (q - W - D), D - 1 - e, kx); else at(e, D - 1 - (q - 2 * W - D), kx);
    }
  }
  return d;
}

function loadPlace() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(HERE, "..", "place.js"), "utf8"), ctx);
  return ctx.window.Place;
}

// The plan as written: `# worn:` lines back, the carved section gone.
export function unworn(text, slot = "") {
  const i = text.indexOf(MARK), j = text.indexOf(END);
  const head = i < 0 ? text.replace(/\n*$/, "\n") + slot : text.slice(0, i) + slot + (j < 0 ? "" : text.slice(j + END.length + 1));
  return head.split("\n").filter((l) => !/^(material|matter|burn)\s+\S+-worn\s/.test(l)).map((l) => l.startsWith("# worn: ") ? l.slice(8) : l).join("\n");
}

export function wear(text, { stairs = 0.97, tops = 0.37, others = "" } = {}) {
  // (the carved section goes back where it was: SLOT holds its place)
  const SLOT = "#\u0000slot";
  text = unworn(text, (text.includes(MARK) ? "" : "\n") + SLOT + "\n");
  const lines = text.split("\n"), words = lines.map((l) => l.trim().split(/\s+/));
  const mats = new Map(); // name -> words of its material line
  for (const w of words) if (w[0] === "material") mats.set(w[1], w);
  const stone = (m) => mats.has(m) && WEARS.has(m);
  const stairStone = (m) => mats.has(m) && STAIRS.has(m);
  const worn = new Set(), carved = [], replaced = new Set();
  // every box, for what stands on a top
  const boxes = [];
  // (and the boxes of the yard's other files: statues and the like stand on its tops)
  for (const w of [...words, ...others.split("\n").map((l) => l.trim().split(/\s+/))]) {
    if (w[0] === "box") boxes.push({ name: w[1], b: w.slice(3, 9).map(Number) });
    if (w[0] === "stair") { const [x0, y0, z0, x1, z1] = w.slice(3, 8).map(Number); boxes.push({ name: w[1], b: [x0, y0, z0, x1, y0 + Number(w[9]) * Number(w[10]), z1] }); }
  }
  // stairs
  if (stairs > 0) words.forEach((w, i) => {
    if (w[0] !== "stair" || !stairStone(w[2])) return;
    // (a flight under 1.2 m wide is left whole: the bots' map needs a third
    // of each 0.5 m cell at one height, and a narrow tread straddling a
    // cell has barely that; Nav, crates/core/src/nav.rs COVER)
    const [ax] = DIRS[w[8]] || [0], wide = ax === 0 ? Number(w[7]) - Number(w[5]) : Number(w[6]) - Number(w[3]);
    if (wide < 1200) return;
    worn.add(w[2]); replaced.add(i);
    carved.push(`# ${w[1]}`, ...stairBoxes(w, stairs, w[2] + "-worn"));
  });
  // tops
  if (tops > 0) words.forEach((w, i) => {
    if (w[0] !== "box" || !stone(w[2]) || /collar|heap|fallen/.test(w[1])) return; // (rubble is broken already)
    const [x0, y0, z0, x1, y1, z1] = w.slice(3, 9).map(Number), [bx, by, bz] = w.slice(9, 12).map(Number);
    if (y1 - y0 < (CK + 2) * V || x1 - x0 < 2 * (RIM + 1) * V || z1 - z0 < 2 * (RIM + 1) * V) return;
    if ((x1 - x0) % V || (z1 - z0) % V) return;
    // a bed in the ground no deeper than the coping: left be (its cut
    // would not reach round the lip; tools/yard-collars.py fills there)
    if (w[13] !== "0" && y1 - y0 <= CH) return;
    // what stands on it: other boxes whose bottom is at its top (or that
    // pass through it), over its footprint
    const on = boxes.filter((o) => o.name !== w[1] && o.b[1] <= y1 && o.b[4] > y1 && o.b[0] < x1 && o.b[3] > x0 && o.b[2] < z1 && o.b[5] > z0);
    const W = (x1 - x0) / V, D = (z1 - z0) / V;
    const covered = (u, v) => { const x = x0 + u * V + V / 2, z = z0 + v * V + V / 2; return on.some((o) => x > o.b[0] && x < o.b[3] && z > o.b[2] && z < o.b[5]); };
    if (on.length && covered(Math.floor(W / 2), Math.floor(D / 2)) && on.some((o) => o.b[0] <= x0 && o.b[3] >= x1 && o.b[2] <= z0 && o.b[5] >= z1)) return; // wholly under another
    worn.add(w[2]); replaced.add(i);
    const yc = Math.max(y0, y1 - CH), m = w[2] + "-worn";
    carved.push(`# ${w[1]}`);
    if (yc > y0) { const nw = w.slice(); nw[7] = String(yc); carved.push(nw.join(" ")); }
    // the middle: a slab of the box's own stones
    carved.push(`box ${yc > y0 ? w[1] + "-cap" : w[1]} ${w[2]} ${x0 + RIM * V} ${yc} ${z0 + RIM * V} ${x1 - RIM * V} ${y1} ${z1 - RIM * V} ${bx} ${y1 - yc} ${bz} 0 0`);
    // the lip: a column per run of cells equally deep, from the course's
    // foot (no top buried under another: each is a place or too narrow)
    const d = lip(W, D, tops, rng(strHash(w[1])), covered);
    const inner = (u, v) => u >= RIM && u < W - RIM && v >= RIM && v < D - RIM;
    for (let k = 0; k <= CK; k++) for (const [u0, v0, u1, v1] of rects(W, D, (u, v) => d[v * W + u] === k && !inner(u, v))) {
      const X0 = x0 + u0 * V, X1 = x0 + u1 * V, Z0 = z0 + v0 * V, Z1 = z0 + v1 * V, Y1 = y1 - k * V;
      carved.push(`box ${w[1]}-lip ${m} ${X0} ${yc} ${Z0} ${X1} ${Y1} ${Z1} ${X1 - X0} ${Y1 - yc} ${Z1 - Z0} 0 0`);
    }
  });
  // the worn materials, each after its stone's own rows (material, matter, burn)
  const head = lines.map((l, i) => {
    const w = words[i];
    if (replaced.has(i)) return "# worn: " + l;
    if (w[0] === "material" && worn.has(w[1])) {
      const c = w.slice(); c[1] += "-worn"; c[3] = "rock"; c[7] = "0";
      return l + "\n" + c.join(" ");
    }
    if ((w[0] === "matter" || w[0] === "burn") && worn.has(w[1])) { const c = w.slice(); c[1] += "-worn"; return l + "\n" + c.join(" "); }
    return l;
  });
  return head.join("\n").replace(SLOT, [MARK, ...carved, END].join("\n"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2), opt = {};
  let file = path.join(HERE, "..", "..", "models", "yard.txt"), check = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--stairs") opt.stairs = Number(args[++i]);
    else if (args[i] === "--tops") opt.tops = Number(args[++i]);
    else if (args[i] === "--check") check = true;
    else file = args[i];
  }
  // (the server reads the yard with its other files after it, in place.rs's
  // YARD order; the sibling yard-*.txt here, by name, for the measure)
  const dir = path.dirname(file), tail = fs.readdirSync(dir).filter((f) => /^yard-.+\.txt$/.test(f)).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("");
  const before = fs.readFileSync(file, "utf8"), after = wear(before, { ...opt, others: tail });
  const P = loadPlace();
  const t0 = performance.now(), b0 = P.build(P.parse(unworn(before) + tail)), t1 = performance.now(), b = P.build(P.parse(after + tail)), t2 = performance.now();
  console.log(`plain: ${b0.count} blocks, built in ${(t1 - t0).toFixed(0)} ms; worn: ${b.count} blocks (+${b.count - b0.count}), built in ${(t2 - t1).toFixed(0)} ms; ${(after.length / 1024).toFixed(0)} KB`);
  if (check) { if (after !== before) { console.error(`${file} is not as yard-wear.mjs makes it: run it`); process.exit(1); } }
  else fs.writeFileSync(file, after);
}
