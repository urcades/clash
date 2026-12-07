// Items as matter, slice 1: writes each weapon's voxel model, as the
// browser drew it before items became matter (Weapons.model: Attack.sword,
// the LOOKS shapes, the zone-built shapes, the shields' plates), into the
// model file the server loads as seed data (game/models/items.txt, read by
// game/src/items.rs). Run once; from then on the file is the truth and the
// browser draws the server's voxels.
//
//   node game/client/tools/export-models.mjs <arms.json | ws://127.0.0.1:8097/ws> [out]
//
// The arms are the server's own rows: a saved `arms` frame's JSON, or read
// from a running server's socket.
//
// Each voxel gets, besides its place and drawn colour:
// - its part (an index into the row's `parts`): the parts its row overlaps
//   along the length, the one of its drawn colour's class (metal or not)
//   with the most overlap (a later part on a tie); a metal-coloured voxel
//   with no metal part on its row takes the nearest metal part (the
//   sledgehammer's block below its head part, the axe's beard, a butt cap);
//   a row no part overlaps takes the nearest part. A part left with no
//   voxel takes every voxel of the rows it overlaps that is of its class,
//   or else every voxel of those rows (the katana's guard, drawn dark), as
//   long as that leaves their part some voxel. The server spreads a part
//   with no voxel of its own over the voxels of its rows (the kite's board
//   under its iron face).
// - its material: its part's;
// - its zone: the zone at its row's centre (the row's centre mm from the
//   base, Weapon::zone_index_at), none behind the base;
// - its purpose: `point` on the tip row of a pointed or piercing zone and
//   on a morning star's spikes; `edge` on the outermost metal voxels of
//   each row of an edged zone (the edge's side only on a single-edged
//   look) and on every voxel drawn in the bright edge colour (the axe's
//   beard); `face` on the outer layer of a plate and on the metal voxels of
//   a blunt zone with an empty neighbour (a head's striking surface);
//   `plain` otherwise.
//
// The file, line by line: `voxel_mm <mm>`, then for each weapon `model
// <weapon> <count> <centre0_mm>` (centre0_mm: how far the centre of row
// y = 0 is from the base, mm; a row's centre is centre0 + y × voxel_mm),
// then `count` lines `<x> <y> <z> <material> <purpose> <zone or -> <part>
// <rrggbb>`, in the order the model draws them.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../test/load.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js"]);
const { Weapons, Attack } = window;

export const VOXEL_MM = 20;
// Never an item, so never a model: the bare fist, and the one-handed
// spear's shape row (drawn as the spear's own model, moved along it).
export const NOT_ITEMS = ["fist", "spear-1h"];

// The drawn colours, by class: what a voxel's colour says it is made of.
const hex = (rgb) => rgb.map((c) => c.toString(16).padStart(2, "0")).join("");
const METAL = new Set([
  [188, 194, 204], // steel
  [214, 218, 224], // pale steel (a spearhead, spikes)
  [96, 100, 108], // iron
  [226, 230, 236], // a bright edge
  [150, 156, 168], // a fuller
  [176, 141, 72], // brass
  [168, 112, 78], // copper
  [120, 96, 60], // the sword's guard
  [44, 38, 58], // obsidian (slice 2b: hard, as metal is)
  [104, 96, 128], // obsidian's knapped edge
].map(hex));
const NOT_METAL = new Set([
  [74, 50, 32], // dark wood
  [112, 78, 48], // wood
  [70, 52, 40], // the sword's hilt
  [38, 36, 40], // a wrap
  [206, 200, 182], // a pale wrap
  [58, 44, 34], // leather
].map(hex));
// (the hard materials a hard-coloured voxel belongs to; slice 2b: obsidian
// too)
const METALS = new Set(["steel", "iron", "obsidian"]);
const BRIGHT_EDGE = hex([226, 230, 236]);
const PICK_POINT = hex([214, 218, 224]); // (the pale steel of a pick head's point)
function metalColour(rgb) {
  const h = hex(rgb);
  if (METAL.has(h)) return true;
  if (NOT_METAL.has(h)) return false;
  throw new Error(`a drawn colour of no known class: ${h}`);
}

// The zone index at `mm` from the base (Weapon::zone_index_at), or -1.
function zoneIndexAt(row, mm) {
  const zones = row.zones || [];
  const i = zones.findIndex((z) => z.from_mm <= mm && mm < z.to_mm);
  if (i >= 0) return i;
  const last = zones.length - 1;
  return last >= 0 && mm === zones[last].to_mm ? last : -1;
}

// Row `id`'s model with each voxel's part, material, zone and purpose.
export function modelOf(id, row, voxelMm = VOXEL_MM) {
  const cells = Weapons.model(row, voxelMm, id);
  const pl = Attack.plateOf(row);
  const centre0 = pl ? -pl.low : voxelMm / 2;
  const parts = row.parts || [];
  const span = (y) => { const c = centre0 + y * voxelMm; return [c - voxelMm / 2, c + voxelMm / 2]; };
  const overlap = (p, [lo, hi]) => Math.min(p.to_mm, hi) - Math.max(p.from_mm, lo);
  const dist = (p, c) => (c < p.from_mm ? p.from_mm - c : c > p.to_mm ? c - p.to_mm : 0);
  const best = (list, score) => list.reduce((a, b) => (a === null || score(b) >= score(a) ? b : a), null);
  const own = cells.map((v) => {
    if (!parts.length) return -1;
    const s = span(v.y), c = centre0 + v.y * voxelMm, metal = metalColour(v.rgb);
    const idx = parts.map((_, i) => i), over = idx.filter((i) => overlap(parts[i], s) > 0);
    const byOverlap = (list) => best(list, (i) => overlap(parts[i], s));
    const byNear = (list) => best(list, (i) => -dist(parts[i], c));
    const mine = over.filter((i) => METALS.has(parts[i].material) === metal);
    if (mine.length) return byOverlap(mine);
    if (metal) {
      const metals = idx.filter((i) => METALS.has(parts[i].material));
      if (metals.length) return byNear(metals);
    }
    return over.length ? byOverlap(over) : byNear(idx);
  });
  // a part left with no voxel takes voxels of the rows it overlaps
  for (let i = 0; i < parts.length; i++) {
    if (own.includes(i)) continue;
    const rows = new Set(cells.filter((v) => overlap(parts[i], span(v.y)) > 0).map((v) => v.y));
    const inRows = cells.map((v, k) => k).filter((k) => rows.has(cells[k].y));
    const metal = METALS.has(parts[i].material);
    const count = (p) => own.filter((o) => o === p).length;
    const take = (list) => list.filter((k) => count(own[k]) > list.filter((j) => own[j] === own[k]).length);
    let got = take(inRows.filter((k) => metalColour(cells[k].rgb) === metal));
    if (!got.length) got = take(inRows);
    for (const k of got) own[k] = i;
  }
  // purposes
  const zoneOf = (v) => (v.y * voxelMm + centre0 < 0 ? -1 : zoneIndexAt(row, centre0 + v.y * voxelMm));
  const key = (x, y, z) => `${x},${y},${z}`;
  const filled = new Set(cells.map((v) => key(v.x, v.y, v.z)));
  const zones = row.zones || [];
  const singleEdged = ["scimitar", "falchion", "machete", "katana", "axe", "glaive"].includes(id);
  const top = new Map(); // zone → its highest row
  cells.forEach((v) => { const z = zoneOf(v); if (z >= 0) top.set(z, Math.max(top.has(z) ? top.get(z) : -Infinity, v.y)); });
  const rowExtent = new Map(); // `${zone},${y}` → [min x, max x] of its metal voxels
  cells.forEach((v) => {
    const z = zoneOf(v);
    if (z < 0 || !metalColour(v.rgb)) return;
    const k = `${z},${v.y}`, e = rowExtent.get(k);
    rowExtent.set(k, e ? [Math.min(e[0], v.x), Math.max(e[1], v.x)] : [v.x, v.x]);
  });
  const layers = pl ? Attack.plateLayers(pl, voxelMm) : 0;
  const shape = pl ? "shield" : Weapons.shape(row);
  const spike = shape === "star" ? hex(Weapons.colours(row).spikes) : null;
  const out = cells.map((v, k) => {
    const z = zoneOf(v), zone = z >= 0 ? zones[z] : null, metal = metalColour(v.rgb);
    let purpose = "plain";
    if (pl) purpose = v.z === layers - 1 ? "face" : "plain";
    else if (spike && hex(v.rgb) === spike) purpose = "point";
    // (weapons, batch 2) a pick head's point stands across its haft: its
    // pale tip, not its top row
    else if (zone && zone.contact === "piercing" && zone.spikes > 0) purpose = hex(v.rgb) === PICK_POINT ? "point" : metal ? "face" : "plain";
    else if (zone && (zone.pointed || zone.contact === "piercing") && v.y === top.get(z)) purpose = "point";
    else if (hex(v.rgb) === BRIGHT_EDGE) purpose = "edge"; // drawn as an edge (the axe's beard, below its edged zone)
    else if (zone && zone.contact === "edged" && metal) {
      const e = rowExtent.get(`${z},${v.y}`);
      if (e && (v.x === e[0] || (!singleEdged && v.x === e[1]))) purpose = "edge";
    } else if (zone && zone.contact === "blunt" && !zone.soft && metal) {
      const open = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => !filled.has(key(v.x + a, v.y + b, v.z + c)));
      if (open && (z === zones.length - 1 && zones.length > 1)) purpose = "face";
    }
    const part = own[k];
    return { x: v.x, y: v.y, z: v.z, material: part >= 0 ? parts[part].material : "-", purpose, zone: z, part, rgb: v.rgb };
  });
  return { cells: out, centre0 };
}

// The model file's text for every item weapon of `arms`.
export function modelFile(arms, voxelMm = VOXEL_MM) {
  const lines = [
    "# Items as matter, slice 1: each weapon's voxel model as the browser drew it,",
    "# written once by game/client/tools/export-models.mjs (see its header for the",
    "# format). The server's seed data (game/src/items.rs). Not edited by hand.",
    `voxel_mm ${voxelMm}`,
  ];
  for (const id of Object.keys(arms.weapons).sort()) {
    if (NOT_ITEMS.includes(id)) continue;
    const { cells, centre0 } = modelOf(id, arms.weapons[id], voxelMm);
    lines.push(`model ${id} ${cells.length} ${centre0}`);
    for (const c of cells) lines.push(`${c.x} ${c.y} ${c.z} ${c.material} ${c.purpose} ${c.zone < 0 ? "-" : c.zone} ${c.part} ${hex(c.rgb)}`);
  }
  return `${lines.join("\n")}\n`;
}

async function armsFrom(where) {
  if (!/^wss?:/.test(where)) return JSON.parse(fs.readFileSync(where, "utf8"));
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(where);
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => reject(new Error(`no arms frame from ${where}`)), 5000);
    ws.onmessage = (e) => {
      if (typeof e.data === "string" && e.data.startsWith("arms\n")) {
        clearTimeout(timer);
        ws.close();
        resolve(JSON.parse(e.data.slice(5)));
      }
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error(`could not reach ${where}`)); };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [where, out = path.join(here, "../../models/items.txt")] = process.argv.slice(2);
  if (!where) {
    console.error("usage: node export-models.mjs <arms.json | ws://host:port/ws> [out]");
    process.exit(2);
  }
  const arms = await armsFrom(where);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, modelFile(arms));
  console.log(`wrote ${out}`);
}
