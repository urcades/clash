// The yard's votive candles (Ed, 2026-12-17: "votive candles in the keep's
// new structure, or candles lit down in the tree hole area"): writes
// game/models/yard-candles.txt, banks of wax candles on the yard's floors,
// each bank one light (`candle-*` anchor, FireLight's "candle") and each
// candle its own small flame (`wick-*` anchors, drawn only).
//
//   node tools/yard-candles.mjs [game/models/yard-candles.txt]
//
// Each bank: candles on the 20 mm grid at random in a disc round its spot,
// set on the floor found there (Place.groundAt over the yard's other
// files), any that would stand in a block left out; a few pools of spilt
// wax under them. The wax is soft (walked and shot through). Rerun it
// rather than editing the file by hand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../game/client/test/load.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const models = path.join(root, "game/models");
load(["place.js"]);
const OTHERS = ["yard.txt", "yard-columns.txt", "yard-garden.txt", "yard-vaults.txt", "yard-statues.txt"];
const MATERIALS = [
  "material wax stone flag 226 214 186 6 900",
  "material wax-old stone flag 200 182 146 8 900",
  "soft wax",
  "soft wax-old",
];
const b = Place.build(Place.parse(OTHERS.map((f) => fs.readFileSync(path.join(models, f), "utf8")).join("") + MATERIALS.join("\n") + "\n"));

// [name, x, z (m), the floor's height to look under (m), candles, radius (m)]
const BANKS = [
  // the keep's open ground floor, under its 4 m floor: by the corner pillars
  ["keep-ground-ne", 6.75, 6.75, 0.2, 9, 0.38],
  ["keep-ground-sw", -6.75, -6.75, 0.2, 9, 0.38],
  ["keep-ground-nw", -6.75, 6.75, 0.2, 6, 0.3],
  ["keep-ground-se", 6.75, -6.75, 0.2, 6, 0.3],
  // the 4 m floor, against its low walls
  ["keep-floor-w", -7.25, -5.0, 4.4, 8, 0.3],
  ["keep-floor-e", 7.25, 5.0, 4.4, 8, 0.3],
  // the first storey raised (floor 8 m), in its corners
  ["keep-a-sw", -5.3, -5.3, 8.4, 10, 0.4],
  ["keep-a-ne", 5.3, 5.3, 8.4, 10, 0.4],
  ["keep-a-nw", -5.3, 5.3, 8.4, 7, 0.32],
  // the second (12 m)
  ["keep-b-sw", -3.5, -3.5, 12.4, 8, 0.34],
  ["keep-b-ne", 3.5, 3.5, 12.4, 8, 0.34],
  // the third (16 m): a bank in the middle, as on an altar
  ["keep-c", 0.0, 0.0, 16.4, 13, 0.5],
  // the sunk garden: at the tree's roots, by the pool, the saint, a dark corner
  ["garden-tree", -5.9, 17.5, -5.2, 11, 0.45],
  ["garden-pool", -5.3, 22.55, -5.2, 8, 0.32],
  ["garden-saint", -7.3, 20.9, -5.2, 7, 0.3],
  ["garden-corner", -3.3, 13.3, -5.2, 9, 0.38],
];

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const G = 20; // mm: the grid
const snap = (m) => Math.round((m * 1000) / G) * G;
const lines = [], anchors = [];
let blocks = 0;
const box = (name, mat, x0, y0, z0, x1, y1, z1) => {
  lines.push(`box ${name} ${mat} ${x0} ${y0} ${z0} ${x1} ${y1} ${z1} ${x1 - x0} ${y1 - y0} ${z1 - z0} 0 0`);
  blocks++;
};
const free = (x0, y0, z0, x1, y1, z1) => {
  // (a box in metres is clear of the place's blocks: a body's hull test, its middle and its corners)
  const h = (y1 - y0) / 1000, r = 0.004;
  for (const [x, z] of [[(x0 + x1) / 2, (z0 + z1) / 2], [x0 + 4, z0 + 4], [x1 - 4, z0 + 4], [x0 + 4, z1 - 4], [x1 - 4, z1 - 4]])
    if (Place.hits(b, [x / 1000, y0 / 1000 + 0.005, z / 1000], h, r)) return false;
  return true;
};

for (const [name, cx, cz, look, n, radius] of BANKS) {
  seed = 1 + ((7 + name.length * 131 + Math.round(cx * 977 + cz * 613) * 3) % 2147483646 + 2147483646) % 2147483646; // (positive: the generator needs it so)
  const ground = Place.groundAt(b, cx, cz, look, 1);
  if (ground === null) throw new Error(`${name}: no floor under (${cx}, ${cz})`);
  const y0 = Math.round(ground * 1000);
  const taken = [];
  let top = y0, placed = 0;
  lines.push(`# ${name}`);
  // the spilt wax: a few thin pools, oldest under
  for (let i = 0; i < 3; i++) {
    const a = rnd() * 6.283, d = rnd() * radius * 0.6, w = 0.12 + rnd() * radius * 0.7, l = 0.1 + rnd() * radius * 0.6;
    const x0 = snap(cx + Math.cos(a) * d - w / 2), z0 = snap(cz + Math.sin(a) * d - l / 2), x1 = Math.max(x0 + G, snap(cx + Math.cos(a) * d + w / 2)), z1 = Math.max(z0 + G, snap(cz + Math.sin(a) * d + l / 2));
    if (free(x0, y0, z0, x1, y0 + G, z1) && Place.groundAt(b, x0 / 1000, z0 / 1000, ground + 0.05, 0.1) === ground && Place.groundAt(b, x1 / 1000, z1 / 1000, ground + 0.05, 0.1) === ground) box(`candles-${name}-spill`, "wax-old", x0, y0, z0, x1, y0 + G, z1);
  }
  for (let tries = 0; placed < n && tries < n * 40; tries++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * radius;
    const big = placed < Math.ceil(n / 4) ? 1 : 0; // (a few tall pillar candles, nearer the middle; the rest votives)
    const side = big ? (rnd() < 0.5 ? 60 : 80) : rnd() < 0.6 ? 40 : 60;
    const tall = big ? 180 + Math.round((rnd() * 180) / G) * G : 40 + Math.round((rnd() * 100) / G) * G;
    const dd = big ? d * 0.5 : d;
    const x0 = snap(cx + Math.cos(a) * dd) - side / 2, z0 = snap(cz + Math.sin(a) * dd) - side / 2, x1 = x0 + side, z1 = z0 + side;
    if (taken.some((t) => x0 < t[3] + G && x1 > t[0] - G && z0 < t[5] + G && z1 > t[2] - G)) continue;
    // (on the floor: the same floor under all of it, nothing in the way)
    const under = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => Place.groundAt(b, x / 1000, z / 1000, ground + 0.05, 0.1));
    if (under.some((g) => g === null || Math.abs(g - ground) > 0.001)) continue;
    if (!free(x0, y0, z0, x1, y0 + tall, z1)) continue;
    taken.push([x0, y0, z0, x1, y0 + tall, z1]);
    const old = rnd() < 0.35;
    box(`candles-${name}`, old ? "wax-old" : "wax", x0, y0, z0, x1, y0 + tall, z1);
    // (a drip down its side, a cell wide, on the bigger ones)
    if (side >= 60 && tall > 80) {
      const dx = rnd() < 0.5 ? -G : side, h = G * (2 + Math.floor(rnd() * 3));
      if (free(x0 + dx, y0, z0 + G, x0 + dx + G, y0 + h, z0 + 2 * G)) box(`candles-${name}-drip`, "wax-old", x0 + dx, y0, z0 + G, x0 + dx + G, y0 + h, z0 + 2 * G);
    }
    anchors.push(`anchor wick-${name}-${placed + 1} ${x0 + side / 2} ${y0 + tall + 10} ${z0 + side / 2} 0`);
    top = Math.max(top, y0 + tall);
    placed++;
  }
  if (placed < n) console.error(`${name}: ${placed} of ${n} candles`);
  // the bank's light: over its middle, a little above its tallest flame
  anchors.push(`anchor candle-${name} ${Math.round(cx * 1000)} ${top + 90} ${Math.round(cz * 1000)} 0`);
}

const head = [
  "# The yard's votive candles (Ed, 2026-12-17: dramatic light in the keep",
  "# and down in the sunk garden). Concatenated last in the yard (game/src/",
  "# place.rs YARD). Each bank is one light, its `candle-*` anchor (FireLight's",
  "# \"candle\": small, warm, burning day and night); each candle's flame is a",
  "# `wick-*` anchor, drawn only. The wax is soft (walked and shot through).",
  "# Written by tools/yard-candles.mjs: rerun it, don't edit these lines by hand.",
  "",
];
const out = process.argv[2] || path.join(models, "yard-candles.txt");
fs.writeFileSync(out, [...head, ...MATERIALS, "", ...lines, "", "# the lights and the flames", ...anchors, ""].join("\n"));
console.error(`${BANKS.length} banks, ${blocks} blocks, ${anchors.length - BANKS.length} wicks → ${out}`);
