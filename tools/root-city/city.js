// The root city: a canal-side district at the Tower's foot, built as boxes
// (voxel-friendly: every piece is an axis-aligned box, arches are stepped at
// 5 cm), in one of several architectural "cultures". Units metres; x along
// the canal, y up, z across it (the Tower stands far off at -z).
//
// (Clash) A copy of the root-city diorama's city.js for tools/tower-city.mjs,
// written by tools/root-city/vendor.py (don't edit by hand: run it again on
// a new round). Its GAME guards (build's opts.game) only switch things off
// or coarsen them: no townsfolk; coarser domes, trees and far roofs, half the
// hanging gardens, one box a strand; annular sectors
// as boxes on a 1 m grid (the frame of the first span); of the first span,
// the frame, the decks and their gardens, and floor 1 inside, with a stair
// tower's hole (B.climbs) in the deck of floor 2 by the gate court; floors 2
// to 4 inside stay with the design thread for now (their decks get the
// holes of the plan's own stair, tools/tower-plan.py).
(function () {
"use strict";
let GAME = false; // (Clash) build(..., { game: true })

// ------------------------------------------------------------ materials
// pat: 0 plain, 1 ashlar, 2 brick, 3 roof (tiles run along x), 4 roof (along z),
// 5 setts, 6 flags, 7 timber, 8 metal, 9 glass, 10 foliage, 11 marble,
// 12 letters, 13 louvre, 14 tower, 15 bands, 16 cloth stripes, 17 board,
// 18 falling water, 19 mosaic, 20 interior, 21 lamp
const NAMES = ["ground", "wall", "wall2", "stone", "trim", "roofA", "roofB", "timber", "glass", "iron",
  "setts", "flags", "kerb", "quay", "brick", "bronze", "gold", "door", "leaf", "trunk",
  "tower", "marble", "dark", "lamp", "pot", "cloth", "fascia", "board", "shutter", "mosaic",
  "copperA", "copperB", "bands", "flower", "stream", "frame", "plinth", "bridge", "aqstone", "grime",
  "fascia2", "cloth2", "board2", "flower2", "shore", "far", "farroof", "boat", "rope", "bandsB", "skin", "robe", "robe2", "hair", "keep", "keep2", "keepB", "i_wall", "i_floor", "i_wood", "i_cloth", "i_fire", "i_metal", "i_plaster"];
const MAT = {}; NAMES.forEach((n, i) => (MAT[n] = i));

const P = (rgb, pat = 0, o = {}) => Object.assign({ rgb, rgb2: o.rgb2 || rgb, pat, vary: o.vary ?? 0.06, spec: o.spec ?? 0, emit: o.emit ?? 0 }, o);
function basePalette() {
  return {
    ground: P([118, 110, 98], 5), wall: P([226, 219, 204], 0), wall2: P([210, 196, 170], 0),
    stone: P([176, 160, 132], 1), trim: P([206, 196, 176], 0), roofA: P([178, 86, 52], 3, { rgb2: [150, 70, 46], vary: 0.1 }),
    roofB: P([178, 86, 52], 4, { rgb2: [150, 70, 46], vary: 0.1 }), timber: P([96, 40, 34], 7), glass: P([40, 52, 58], 9, { spec: 1 }),
    iron: P([34, 34, 36], 8, { spec: 0.35, vary: 0.03 }), setts: P([128, 120, 110], 5, { vary: 0.12 }), flags: P([170, 162, 148], 6),
    kerb: P([150, 146, 140], 1, { vary: 0.05 }), quay: P([150, 138, 116], 1), brick: P([168, 84, 56], 2, { vary: 0.12 }),
    bronze: P([92, 140, 118], 0, { spec: 0.3, vary: 0.12 }), gold: P([214, 164, 64], 8, { spec: 1, vary: 0.05 }),
    door: P([70, 44, 30], 7, { rgb2: [40, 56, 46] }), leaf: P([84, 108, 50], 10, { rgb2: [120, 140, 60], vary: 0.18 }), trunk: P([120, 110, 92], 7),
    tower: P([56, 52, 56], 14), marble: P([232, 228, 218], 11, { spec: 0.15 }), dark: P([18, 16, 15], 0, { vary: 0.02 }),
    lamp: P([255, 214, 150], 21, { spec: 0.6 }), pot: P([176, 92, 58], 0), cloth: P([150, 40, 36], 16, { rgb2: [230, 222, 200] }),
    fascia: P([40, 52, 44], 12, { rgb2: [214, 168, 72] }), board: P([158, 52, 40], 17), shutter: P([120, 36, 32], 13),
    mosaic: P([196, 186, 166], 19, { rgb2: [150, 128, 104] }), copperA: P([96, 152, 128], 3, { vary: 0.12, spec: 0.2 }),
    copperB: P([96, 152, 128], 4, { vary: 0.12, spec: 0.2 }), bands: P([220, 212, 196], 15, { rgb2: [64, 72, 66] }),
    flower: P([196, 40, 52], 10, { rgb2: [230, 90, 110], vary: 0.2 }), stream: P([200, 220, 225], 18, { spec: 1 }),
    frame: P([228, 226, 218], 7, { vary: 0.03 }), plinth: P([120, 112, 100], 1), bridge: P([182, 170, 146], 1),
    aqstone: P([180, 166, 140], 1), grime: P([60, 58, 52], 0), fascia2: P([110, 70, 40], 12, { rgb2: [236, 226, 200] }),
    cloth2: P([40, 70, 110], 16, { rgb2: [226, 220, 200] }), board2: P([36, 74, 60], 17), flower2: P([236, 200, 70], 10, { rgb2: [240, 240, 230], vary: 0.2 }),
    shore: P([120, 96, 70], 7), far: P([206, 194, 172], 22, { vary: 0.08, rgb2: [186, 160, 130] }), farroof: P([166, 84, 56], 0, { vary: 0.12 }),
    boat: P([88, 60, 40], 7), skin: P([196, 150, 120], 0, { rgb2: [120, 84, 62], vary: 0.03 }), robe: P([120, 96, 70], 0, { rgb2: [70, 80, 96], vary: 0.05 }),
    robe2: P([150, 60, 50], 0, { rgb2: [214, 204, 180], vary: 0.05 }), hair: P([40, 30, 24], 0, { rgb2: [120, 96, 70], vary: 0.05 }), rope: P([150, 130, 96], 0), bandsB: P([200, 120, 100], 15, { rgb2: [228, 214, 190] }),
    i_wall: P([150, 128, 104], 1, { vary: 0.08 }), i_floor: P([104, 74, 52], 7, { rgb2: [84, 58, 40] }), i_wood: P([84, 52, 34], 7, { rgb2: [60, 38, 26] }),
    i_cloth: P([128, 44, 38], 16, { rgb2: [196, 172, 120] }), i_fire: P([255, 150, 60], 21, { spec: 0.2 }), i_metal: P([58, 56, 56], 8, { spec: 0.4 }), i_plaster: P([228, 222, 208], 11, { spec: 0.15 }),
  };
}

// The cultures: palettes and the choices that shape the buildings.
const STYLES = {
  romanesque: {
    title: "The Old Town, c. 1150", blurb: "Romanesque: rough stone below, timber and limewash above, tower houses, twin windows, leaded glass",
    pal: { wall: P([228, 216, 192], 0, { rgb2: [208, 180, 142] }), wall2: P([214, 196, 160], 0, { rgb2: [192, 162, 124] }), stone: P([166, 150, 122], 1, { vary: 0.1 }), trim: P([194, 180, 150], 1),
      timber: P([80, 54, 40], 7), shutter: P([86, 62, 46], 13, { rgb2: [62, 74, 60] }), frame: P([66, 58, 50], 7), door: P([76, 52, 38], 7, { rgb2: [58, 46, 38] }),
      quay: P([138, 126, 104], 1), aqstone: P([176, 160, 128], 1), bridge: P([168, 154, 126], 1), plinth: P([128, 116, 94], 1), glass: P([66, 80, 66], 9, { spec: 1 }),
      setts: P([128, 120, 106], 23, { vary: 0.14 }), mosaic: P([168, 100, 72], 24, { rgb2: [204, 194, 170] }), kerb: P([150, 140, 124], 1), flags: P([158, 148, 130], 6),
      roofA: P([170, 88, 58], 3, { rgb2: [128, 76, 54], vary: 0.14 }), roofB: P([170, 88, 58], 4, { rgb2: [128, 76, 54], vary: 0.14 }), bands: P([222, 210, 186], 15, { rgb2: [150, 132, 104] }) },
    roof: { front: 0.4, side: 0.45, hip: 0.15 }, eave: 0.9, jetty: 0.3, timber: true, shutters: true, surrounds: false, dentils: false,
    groundBand: "stone", upperMat: "wall", win: "round", door: "round", shopArch: "round", balcony: "wood", stripes: 0.1, domes: 0.08, gild: "iron",
    aqMat: "aqstone", civicMat: "stone", civicRoof: "crenel", civicDome: false, rise: 0.09, colonnette: true, wear: 0.7, mixed: true, old: true, towers: 0.22, glazing: 1,
  },
  antique: {
    title: "The Late Empire, c. 550", blurb: "Late antique: megalithic stone, brick-and-stone bands, porticoes, pierced-stone windows, copper domes",
    pal: { wall: P([214, 200, 172], 15, { rgb2: [168, 98, 72] }), wall2: P([170, 102, 76], 2, { vary: 0.12 }), stone: P([196, 186, 162], 25, { vary: 0.08 }), trim: P([220, 210, 188], 0),
      frame: P([200, 190, 168], 0), door: P([70, 52, 40], 7, { rgb2: [56, 44, 36] }), keep: P([194, 180, 156], 25, { vary: 0.1 }), keep2: P([200, 186, 160], 15, { rgb2: [150, 92, 70] }), keepB: P([158, 96, 72], 2, { vary: 0.12 }), tower: P([150, 138, 124], 14), quay: P([168, 158, 136], 25), aqstone: P([190, 176, 148], 25), bridge: P([196, 184, 156], 25),
      plinth: P([170, 160, 136], 1), glass: P([90, 96, 84], 9, { spec: 1 }), setts: P([96, 96, 100], 23, { vary: 0.12 }), mosaic: P([206, 196, 172], 19, { rgb2: [168, 142, 116] }),
      kerb: P([170, 164, 152], 1), flags: P([186, 178, 160], 6), bandsB: P([168, 96, 70], 15, { rgb2: [224, 212, 186] }),
      roofA: P([164, 84, 56], 3, { rgb2: [136, 78, 56], vary: 0.12 }), roofB: P([164, 84, 56], 4, { rgb2: [136, 78, 56], vary: 0.12 }) },
    roof: { front: 0.05, side: 0.5, hip: 0.45 }, eave: 0.45, jetty: 0, timber: false, shutters: false, surrounds: true, dentils: true,
    groundBand: "stone", upperMat: "wall", win: "round", door: "round", shopArch: "round", balcony: "wood", stripes: 0.45, domes: 0.18, gild: "bronze",
    aqMat: "aqstone", civicMat: "stone", civicRoof: "hip", civicDome: true, rise: 0.075, colonnette: true, wear: 0.8, age: [0.6, 1.0, 0.9, 0.6], old: true, towers: 0.0, glazing: 2, porticoNorth: true, ring: true,
  },
  basque: {
    title: "Lapurdi", blurb: "Basque: limewashed walls, oxblood timber, deep eaves, gable fronts",
    pal: { wall: P([236, 232, 222], 0, { rgb2: [226, 222, 210] }), wall2: P([236, 232, 222], 0), stone: P([190, 168, 128], 1), trim: P([214, 200, 172], 1),
      timber: P([112, 34, 30], 7), shutter: P([118, 32, 30], 13), frame: P([236, 234, 226], 7), door: P([104, 30, 26], 7),
      quay: P([150, 138, 112], 1), aqstone: P([176, 160, 128], 1), bridge: P([178, 160, 126], 1), plinth: P([150, 132, 100], 1) },
    roof: { front: 0.75, side: 0.25, hip: 0 }, eave: 1.05, jetty: 0.28, timber: true, shutters: true, surrounds: false, dentils: false,
    groundBand: "stone", upperMat: "wall", win: "seg", door: "round", shopArch: "round", balcony: "wood", stripes: 0, domes: 0, gild: "iron",
    aqMat: "aqstone", civicMat: "stone", civicRoof: "hip", civicDome: false, rise: 0.095, colonnette: false, wear: 0.4,
  },
  roman: {
    title: "Urbs", blurb: "High Roman: stucco over brick, travertine arcades, low hips, a brick aqueduct",
    pal: { wall: P([214, 160, 100], 0, { rgb2: [196, 112, 80] }), wall2: P([226, 196, 140], 0, { rgb2: [200, 140, 108] }), stone: P([214, 204, 180], 1),
      trim: P([226, 216, 194], 0), frame: P([70, 60, 50], 7), door: P([64, 44, 32], 7, { rgb2: [40, 36, 34] }), shutter: P([60, 82, 60], 13),
      quay: P([200, 190, 166], 1), aqstone: P([200, 190, 166], 1), bridge: P([210, 200, 178], 1), plinth: P([186, 176, 152], 1) },
    roof: { front: 0.1, side: 0.45, hip: 0.45 }, eave: 0.5, jetty: 0, timber: false, shutters: false, surrounds: true, dentils: true,
    groundBand: "stone", upperMat: "wall", win: "round", door: "round", shopArch: "round", balcony: "iron", stripes: 0, domes: 0.1, gild: "bronze",
    aqMat: "brick", civicMat: "stone", civicRoof: "side", civicDome: true, rise: 0.085, colonnette: false, wear: 0.5,
  },
  gilded: {
    title: "The Gilded Ring", blurb: "Ancient sheen: honey ashlar, banded marble, twin-light arches, copper domes, gilt",
    pal: { wall: P([214, 186, 138], 1, { rgb2: [222, 198, 150] }), wall2: P([214, 186, 138], 1), stone: P([200, 174, 130], 1), trim: P([238, 230, 214], 11),
      frame: P([40, 46, 40], 8, { spec: 0.3 }), door: P([46, 60, 50], 7, { rgb2: [30, 34, 40] }), bands: P([236, 226, 206], 15, { rgb2: [196, 150, 120] }),
      quay: P([170, 150, 116], 1), aqstone: P([206, 182, 140], 1), bridge: P([214, 190, 148], 1), plinth: P([96, 110, 100], 11) },
    roof: { front: 0.3, side: 0.4, hip: 0.3 }, eave: 0.6, jetty: 0, timber: false, shutters: false, surrounds: true, dentils: true,
    groundBand: "stone", upperMat: "wall", win: "round", door: "round", shopArch: "round", balcony: "iron", stripes: 0.45, domes: 0.35, gild: "gold",
    aqMat: "aqstone", civicMat: "bands", civicRoof: "hip", civicDome: true, rise: 0.09, colonnette: true, wear: 0.3,
  },
  root: {
    title: "Root culture (a blend)", blurb: "Roman masonry below, Basque timber and lime above, copper and gilt on top",
    pal: { wall: P([234, 226, 210], 0, { rgb2: [226, 206, 170] }), wall2: P([232, 214, 182], 0, { rgb2: [214, 178, 140] }), stone: P([196, 178, 142], 1),
      trim: P([214, 202, 178], 1), timber: P([98, 36, 32], 7), shutter: P([112, 34, 32], 13, { rgb2: [52, 76, 60] }), frame: P([232, 230, 222], 7),
      door: P([86, 36, 30], 7, { rgb2: [38, 58, 46] }), quay: P([160, 146, 118], 1), aqstone: P([190, 172, 138], 1), bridge: P([190, 172, 138], 1), plinth: P([140, 124, 96], 1),
      bands: P([226, 214, 192], 15, { rgb2: [150, 72, 52] }) },
    roof: { front: 0.45, side: 0.4, hip: 0.15 }, eave: 0.85, jetty: 0.22, timber: true, shutters: true, surrounds: true, dentils: false,
    groundBand: "stone", upperMat: "wall", win: "round", door: "round", shopArch: "round", balcony: "iron", stripes: 0.15, domes: 0.12, gild: "gold",
    aqMat: "aqstone", civicMat: "stone", civicRoof: "hip", civicDome: true, rise: 0.09, colonnette: true, wear: 0.45, mixed: true,
  },
};

// ------------------------------------------------------------ helpers
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function Builder() { this.b = []; this.tris = []; this.water = []; this.lights = []; this.statues = []; }
Builder.prototype.box = function (x0, y0, z0, x1, y1, z1, mat, tint = 0.5) {
  if (x1 < x0) [x0, x1] = [x1, x0]; if (y1 < y0) [y0, y1] = [y1, y0]; if (z1 < z0) [z0, z1] = [z1, z0];
  if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
  this.b.push(x0, y0, z0, x1, y1, z1, typeof mat === "string" ? MAT[mat] : mat, tint);
};

// A local frame on a facade: u along it, v up, w outward (w<0 into the house).
function Frame(B, ox, oz, ux, uz, nx, nz) { this.B = B; this.ox = ox; this.oz = oz; this.ux = ux; this.uz = uz; this.nx = nx; this.nz = nz; }
Frame.prototype.box = function (u0, u1, v0, v1, w0, w1, mat, tint) {
  const xa = this.ox + this.ux * u0 + this.nx * w0, za = this.oz + this.uz * u0 + this.nz * w0;
  const xb = this.ox + this.ux * u1 + this.nx * w1, zb = this.oz + this.uz * u1 + this.nz * w1;
  this.B.box(xa, v0, za, xb, v1, zb, mat, tint);
};
Frame.prototype.world = function (u, v, w) { return [this.ox + this.ux * u + this.nx * w, v, this.oz + this.uz * u + this.nz * w]; };
// Which world axis a direction along u or w is: for roof tile pattern choice.
Frame.prototype.roofMat = function (slopeAlongU, copper) { const ax = slopeAlongU ? (this.ux !== 0 ? "x" : "z") : (this.nx !== 0 ? "x" : "z"); return copper ? (ax === "x" ? "copperA" : "copperB") : (ax === "x" ? "roofA" : "roofB"); };

// Greedy merge of a label grid into rectangles.
function greedy(g, nu, nv, emit) {
  const done = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k = j * nu + i, L = g[k]; if (!L || done[k]) continue;
    let i1 = i; while (i1 + 1 < nu && g[j * nu + i1 + 1] === L && !done[j * nu + i1 + 1]) i1++;
    let j1 = j; outer: while (j1 + 1 < nv) { for (let q = i; q <= i1; q++) { const kk = (j1 + 1) * nu + q; if (g[kk] !== L || done[kk]) break outer; } j1++; }
    for (let jj = j; jj <= j1; jj++) for (let q = i; q <= i1; q++) done[jj * nu + q] = 1;
    emit(L, i, j, i1 + 1, j1 + 1);
  }
}

// Opening shapes: rect, round (semicircle head), seg (segmental head), twin (two round lights under a round arch).
function inOpen(o, u, v) {
  if (u < o.u0 || u > o.u1 || v < o.v0 || v > o.v1) return false;
  const w = o.u1 - o.u0;
  if (o.arch === "round" || o.arch === "twin") { const r = w / 2, s = o.v1 - r; if (v < s) return true; const dx = u - (o.u0 + r), dy = v - s; return dx * dx + dy * dy < r * r; }
  if (o.arch === "seg") { const c = w / 2, rise = w * 0.2, R = (c * c + rise * rise) / (2 * rise), s = o.v1 - rise; if (v < s) return true; const cy = o.v1 - R, dx = u - (o.u0 + c), dy = v - cy; return dx * dx + dy * dy < R * R; }
  return true;
}
function springOf(o) { const w = o.u1 - o.u0; return o.arch === "round" || o.arch === "twin" ? o.v1 - w / 2 : o.arch === "seg" ? o.v1 - w * 0.2 : o.v1; }

const CELL = 0.05;
// A band of wall (v0..top(u)) on frame F, thickness T, w from wOff-T..wOff, with openings cut.
function wallBand(F, W, v0, topFn, vmax, T, wOff, openings, mat, tint) {
  const nu = Math.round(W / CELL), nv = Math.round((vmax - v0) / CELL);
  if (nu <= 0 || nv <= 0) return;
  const g = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) { const v = v0 + (j + 0.5) * CELL; for (let i = 0; i < nu; i++) { const u = (i + 0.5) * CELL; if (v > topFn(u)) continue; let open = false; for (const o of openings) if (inOpen(o, u, v)) { open = true; break; } if (!open) g[j * nu + i] = 1; } }
  greedy(g, nu, nv, (L, i0, j0, i1, j1) => F.box(i0 * CELL, i1 * CELL, v0 + j0 * CELL, v0 + j1 * CELL, wOff - T, wOff, mat, tint));
}

// Fill an opening: glass with frame and bars, a door, a shopfront.
function fillOpening(F, o, T, wOff, S, rnd) {
  if (o.kind === "stall") return stall(F, o, T, wOff, S, rnd);
  const nu = Math.round((o.u1 - o.u0) / CELL) + 1, nv = Math.round((o.v1 - o.v0) / CELL) + 1;
  const g = new Uint8Array(nu * nv), spring = springOf(o);
  const inside = (i, j) => i >= 0 && j >= 0 && i < nu && j < nv && inOpen(o, o.u0 + (i + 0.5) * CELL, o.v0 + (j + 0.5) * CELL);
  const fw = o.kind === "shop" ? 2 : 1; // frame width in cells
  const mid = (o.u0 + o.u1) / 2, ow = o.u1 - o.u0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    if (!inside(i, j)) continue;
    const u = o.u0 + (i + 0.5) * CELL, v = o.v0 + (j + 0.5) * CELL;
    let frame = false;
    for (let d = 1; d <= fw && !frame; d++) if (!inside(i - d, j) || !inside(i + d, j) || !inside(i, j - d) || !inside(i, j + d)) frame = true;
    let L = 2; // glass
    if (o.kind === "door") {
      if (v < spring - 0.02) L = 3; else if (Math.abs(v - spring) < 0.06) L = 1; else { L = 2; if (Math.abs(((u - mid) / 0.16) - Math.round((u - mid) / 0.16)) < 0.2) L = 1; }
    } else if (o.kind === "shop") {
      if (v < o.v0 + 0.7) L = 4; else if (Math.abs(v - (o.v0 + 0.72)) < 0.05) L = 1;
      else if (Math.abs(v - spring) < 0.05) L = 1; else if (v < spring && Math.abs(((u - o.u0) / (ow / 3)) - Math.round((u - o.u0) / (ow / 3))) < 0.035) L = 1;
      else if (v > spring && Math.abs(((u - mid) / 0.3) - Math.round((u - mid) / 0.3)) < 0.12) L = 1;
    } else {
      // window: a mullion, a transom at the spring, small panes (muntins)
      if (Math.abs(u - mid) < 0.035 && ow > 0.9) L = 1;
      else if (Math.abs(v - spring) < 0.035) L = 1;
      else if (o.arch === "twin" && v > spring) { const r = ow / 4; const c1 = o.u0 + r, c2 = o.u1 - r, sp2 = spring + 0.0; const d1 = Math.hypot(u - c1, v - sp2), d2 = Math.hypot(u - c2, v - sp2); if (Math.abs(d1 - r) < 0.04 || Math.abs(d2 - r) < 0.04) L = 1; }
      else if (v < spring && Math.abs(((v - o.v0) / 0.42) - Math.round((v - o.v0) / 0.42)) < 0.08) L = 1;
      else if (v > spring && o.arch !== "rect") { const a = Math.atan2(v - spring, u - mid); if (Math.abs((a / (Math.PI / 4)) - Math.round(a / (Math.PI / 4))) < 0.1) L = 1; }
    }
    if (frame) L = 1;
    g[j * nu + i] = L;
  }
  const gw = wOff - T * 0.55; // the glass plane
  const fm = o.kind === "door" || o.kind === "shop" ? (S.shopFrame || "frame") : "frame";
  greedy(g, nu, nv, (L, i0, j0, i1, j1) => {
    const u0 = o.u0 + i0 * CELL, u1 = o.u0 + i1 * CELL, v0 = o.v0 + j0 * CELL, v1 = o.v0 + j1 * CELL;
    if (L === 1) F.box(u0, u1, v0, v1, gw - 0.05, gw + 0.04, fm, 0.5);
    else if (L === 2) F.box(u0, u1, v0, v1, gw - 0.03, gw - 0.01, o.closed ? "shutter" : o.broken && rnd() < 0.5 ? "dark" : "glass", o.closed ? o.tint ?? 0.3 : rnd());
    else if (L === 3 && !(GAME && o.open)) F.box(u0, u1, v0, v1, gw - 0.12, gw - 0.04, "door", o.tint ?? 0.5);
    else if (L === 4) F.box(u0, u1, v0, v1, gw - 0.08, gw + 0.02, o.riser || "door", o.tint ?? 0.5);
  });
  if (o.kind === "door" && !(GAME && o.open)) {
    // panels and a ring pull
    const dv = spring - o.v0, half = ow / 2;
    if (S.old) { // planks bound with iron straps and studs
      for (const v of [o.v0 + 0.5, o.v0 + dv * 0.5, spring - 0.45]) F.box(o.u0 + 0.06, o.u1 - 0.06, v, v + 0.07, gw, gw + 0.03, "iron");
      for (let u = o.u0 + 0.15; u < o.u1 - 0.1; u += 0.2) F.box(u - 0.018, u + 0.018, o.v0 + 0.1, spring - 0.1, gw - 0.005, gw + 0.005, "frame");
    } else { const dt = Math.min(1, (o.tint ?? 0.5) + 0.12); for (const s of [0, 1]) { const a = o.u0 + s * half + 0.12, b = o.u0 + (s + 1) * half - 0.12; F.box(a, b, o.v0 + 0.25, o.v0 + dv * 0.42, gw - 0.04, gw + 0.0, "door", dt); F.box(a, b, o.v0 + dv * 0.5, spring - 0.2, gw - 0.04, gw + 0.0, "door", dt); } }
    F.box(mid - 0.08, mid - 0.03, o.v0 + 1.1, o.v0 + 1.22, gw, gw + 0.05, "gold"); F.box(mid + 0.03, mid + 0.08, o.v0 + 1.1, o.v0 + 1.22, gw, gw + 0.05, "gold");
  }
}

// ------------------------------------------------------------ old-town pieces
// An open shop: a dark room behind a counter let down into the street, the upper shutter propped as an awning, goods.
function stall(F, o, T, wOff, S, rnd) {
  const sp = springOf(o), c0 = o.u0 + 0.05, c1 = o.u1 - 0.05;
  if (!(GAME && o.open)) F.box(o.u0, o.u1, o.v0, o.v1, wOff - T * 0.9 - 0.02, wOff - T * 0.88, "dark");
  F.box(c0, c1, 0, 0.88, wOff - T * 0.7, wOff + 0.1, "timber", 0.3);
  F.box(c0 - 0.06, c1 + 0.06, 0.88, 0.95, wOff - T * 0.7, wOff + 0.6, "timber", 0.6);
  const goods = ["pot", "cloth2", "leaf", "flower2", "pot", "rope", "board", "cloth"];
  for (let u = c0 + 0.08; u < c1 - 0.2;) { const wdt = 0.12 + rnd() * 0.16, h = 0.06 + rnd() * 0.26, m = goods[Math.floor(rnd() * goods.length)]; const w0 = wOff + rnd() * 0.25; F.box(u, u + wdt, 0.95, 0.95 + h, w0, w0 + 0.12 + rnd() * 0.2, m, rnd()); if (m === "pot" && rnd() < 0.6) F.box(u + 0.02, u + wdt - 0.02, 0.95 + h, 0.95 + h + 0.05, w0 + 0.03, w0 + 0.1, "pot", 0.2); u += wdt + 0.04 + rnd() * 0.1; }
  for (let s = 0; s < 6; s++) F.box(o.u0 - 0.05, o.u1 + 0.05, sp - 0.1 + s * 0.07, sp - 0.04 + s * 0.07, wOff + s * 0.18, wOff + (s + 1) * 0.18, "shutter", o.tint ?? 0.3);
  for (const u of [o.u0 + 0.02, o.u1 - 0.06]) F.box(u, u + 0.04, GAME ? 0 : 0.95, sp + 0.3, wOff + 0.95, wOff + 0.99, "timber");
  // things hung from the shutter: bunches, a pan
  for (let u = o.u0 + 0.3; u < o.u1 - 0.2; u += 0.45 + rnd() * 0.3) if (rnd() < 0.6) { const m = rnd() < 0.5 ? "leaf" : rnd() < 0.5 ? "rope" : "iron"; F.box(u, u + 0.01, sp - 0.4, sp, wOff + 0.5, wOff + 0.51, "rope"); F.box(u - 0.07, u + 0.08, sp - 0.65, sp - 0.4, wOff + 0.44, wOff + 0.58, m, rnd()); }
}
// A torch in an iron sconce on a wall.
function torch(F, u, v, B) {
  F.box(u - 0.025, u + 0.025, v - 0.35, v + 0.02, 0, 0.05, "iron"); F.box(u - 0.02, u + 0.02, v - 0.02, v + 0.02, 0, 0.26, "iron");
  F.box(u - 0.07, u + 0.07, v, v + 0.1, 0.17, 0.31, "iron"); F.box(u - 0.035, u + 0.035, v - 0.25, v, 0.21, 0.27, "timber");
  F.box(u - 0.05, u + 0.05, v + 0.1, v + 0.24, 0.19, 0.29, "lamp"); F.box(u - 0.025, u + 0.025, v + 0.24, v + 0.32, 0.215, 0.265, "lamp");
  B.lights.push(F.world(u, v + 0.25, 0.5));
}
// A rose window: stone tracery and glass in a wall plane facing nz (+1/-1 along z), centred at x, y.
function rose(B, x, y, z, r, nz) {
  const F = new Frame(B, x - r, z, 1, 0, 0, nz), n = Math.round(2 * r / CELL), g = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = (i + 0.5) * CELL - r, dy = (j + 0.5) * CELL - r, d = Math.hypot(dx, dy); if (d > r) continue;
    const a = Math.atan2(dy, dx), sp = Math.abs(Math.sin(a * 6)) * d;
    g[j * n + i] = d > r - 0.28 || d < r * 0.18 || Math.abs(d - r * 0.62) < 0.05 || (sp < 0.05 && d > r * 0.18) || (d > r * 0.62 && Math.abs(Math.sin(a * 12)) * d < 0.04) ? 1 : 2;
  }
  greedy(g, n, n, (L, i0, j0, i1, j1) => L === 1 ? F.box(i0 * CELL, i1 * CELL, y - r + j0 * CELL, y - r + j1 * CELL, 0, 0.16, "trim", 0.6) : F.box(i0 * CELL, i1 * CELL, y - r + j0 * CELL, y - r + j1 * CELL, 0.0, 0.03, "glass", ((i0 * 7 + j0 * 13) % 17) / 17));
}
function cypress(B, x, y, z, R) {
  B.box(x - 0.12, y, z - 0.12, x + 0.12, y + 1.2, z + 0.12, "trunk");
  const H = 9 + R() * 3, cs = 0.3;
  for (let b = 0.8; b < H; b += cs) { const rr = 0.95 * Math.sin(Math.PI * Math.min(1, (b / H) * 1.15)) * (1 - b / H * 0.35) + 0.15; for (let a = -rr; a < rr; a += cs) for (let c = -rr; c < rr; c += cs) { if (a * a + c * c > rr * rr || R() < 0.25) continue; if (a * a + c * c < (rr - 0.5) ** 2) continue; B.box(x + a, y + b, z + c, x + a + cs, y + b + cs, z + c + cs, "leaf", R() * 0.4); } }
}
// A market stall under the aqueduct's arches: posts, two counters, a cloth ridge, goods.
function marketStall(B, x, z, R) {
  const hx = 1.0, hz = 1.7, cm = R() < 0.5 ? "cloth" : R() < 0.5 ? "cloth2" : "robe2";
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * hx - 0.05, 0, z + dz * hz - 0.05, x + dx * hx + 0.05, 2.5, z + dz * hz + 0.05, "timber");
  for (const sx of [-1, 1]) { B.box(x + sx * hx - (sx > 0 ? 0.6 : 0), 0, z - hz, x + sx * hx + (sx < 0 ? 0.6 : 0), 0.85, z + hz, "timber", 0.3); B.box(x + sx * (hx + 0.15) - (sx > 0 ? 0.9 : 0), 0.85, z - hz - 0.05, x + sx * (hx + 0.15) + (sx < 0 ? 0.9 : 0), 0.92, z + hz + 0.05, "timber", 0.6);
    for (let zz = z - hz + 0.1; zz < z + hz - 0.2; zz += 0.2 + R() * 0.12) { const m = ["pot", "leaf", "flower2", "flower", "rope", "board", "pot"][Math.floor(R() * 7)], h = 0.06 + R() * 0.22, xx = x + sx * (hx - 0.3 + R() * 0.3); B.box(xx - 0.08, 0.92, zz, xx + 0.08, 0.92 + h, zz + 0.12 + R() * 0.08, m, R()); } }
  for (let s = 0; s < 8; s++) { const w = (hx + 0.35) * (1 - s / 8); B.box(x - w, 2.5 + s * 0.08, z - hz - 0.25, x - w + (hx + 0.35) / 8, 2.56 + s * 0.08, z + hz + 0.25, cm, 0.4); B.box(x + w - (hx + 0.35) / 8, 2.5 + s * 0.08, z - hz - 0.25, x + w, 2.56 + s * 0.08, z + hz + 0.25, cm, 0.4); }
  if (R() < 0.7) { B.box(x - 0.01, 1.6, z - 0.6, x + 0.01, 2.5, z - 0.58, "rope"); B.box(x - 0.15, 1.3, z - 0.75, x + 0.15, 1.6, z - 0.45, "lamp"); B.lights.push([x, 1.45, z - 0.6]); }
}
function brazier(B, x, y, z) {
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * 0.22 - 0.03, y, z + dz * 0.22 - 0.03, x + dx * 0.22 + 0.03, y + 0.9, z + dz * 0.22 + 0.03, "iron");
  B.box(x - 0.32, y + 0.9, z - 0.32, x + 0.32, y + 1.12, z + 0.32, "iron"); B.box(x - 0.24, y + 1.12, z - 0.24, x + 0.24, y + 1.4, z + 0.24, "lamp");
  B.box(x - 0.12, y + 1.4, z - 0.12, x + 0.12, y + 1.6, z + 0.12, "lamp"); B.lights.push([x, y + 1.5, z]);
}
// A gate tower across a street: piers, an arch, a portcullis let down, battlements. Spans z0..z1 at x.
function quarterGate(B, x, z0, z1, H, S) {
  const F = new Frame(B, x, z0, 0, 1, 1, 0), Wd = z1 - z0;
  wallBand(F, Wd, 0, () => H, H, 3.0, 1.5, [{ u0: 1.6, u1: Wd - 1.6, v0: 0, v1: Math.min(H - 2.5, 7.5), arch: "round", kind: "open" }], "stone", 0.5);
  const o = { u0: 1.6, u1: Wd - 1.6, v0: 0, v1: Math.min(H - 2.5, 7.5), arch: "round" };
  for (let u = o.u0 + 0.2; u < o.u1 - 0.1; u += 0.3) { let vt = 0; for (let v = 0; v < o.v1; v += 0.025) if (inOpen(o, u, v)) vt = v; F.box(u - 0.04, u + 0.04, 0.0, vt, -0.6, -0.52, "iron"); F.box(u - 0.06, u + 0.06, -0.02, 0.15, -0.62, -0.5, "iron"); }
  for (let v = 0.5; v < o.v1 - 0.3; v += 0.55) { const a = o.u0 + 0.05, b = o.u1 - 0.05; F.box(a, b, v, v + 0.06, -0.62, -0.5, "iron"); }
  for (let u = -0.2; u < Wd + 0.1; u += 1.0) for (const [w0, w1] of [[1.3, 1.7], [-1.7, -1.3]]) F.box(u, Math.min(Wd + 0.2, u + 0.6), H, H + 1.1, w0, w1, "stone");
  F.box(-0.2, Wd + 0.2, H - 0.4, H, -1.7, 1.7, "trim");
}

// ------------------------------------------------------------ small pieces
// Iron railing along u from a to b at height v, w plane w0.
function railing(F, a, b, v, w0, h, S, rich) {
  const gild = S.gild;
  F.box(a, b, v + h - 0.05, v + h, w0 - 0.03, w0 + 0.03, "iron");
  F.box(a, b, v + 0.06, v + 0.1, w0 - 0.02, w0 + 0.02, "iron");
  const n = Math.max(2, Math.round((b - a) / 0.12));
  for (let k = 0; k <= n; k++) { const u = a + (b - a) * k / n; F.box(u - 0.012, u + 0.012, v, v + h, w0 - 0.012, w0 + 0.012, "iron"); }
  if (rich) { // a scroll band: small rings (stepped squares) between rails
    const m = Math.round((b - a) / 0.3);
    for (let k = 0; k < m; k++) { const c = a + (k + 0.5) * (b - a) / m, cy = v + h * 0.72; for (const [du, dv, wu, wv] of [[-0.09, 0, 0.02, 0.1], [0.07, 0, 0.02, 0.1], [-0.07, 0.08, 0.14, 0.02], [-0.07, -0.1, 0.14, 0.02]]) F.box(c + du, c + du + wu, cy + dv - 0.05, cy + dv - 0.05 + wv, w0 - 0.012, w0 + 0.012, "iron"); F.box(c - 0.02, c + 0.02, cy - 0.02, cy + 0.02, w0 - 0.02, w0 + 0.02, gild); }
  }
}

// A weathervane on (x,y,z): rod, ball, cardinal arms, arrow with the Tower on its tail.
function vane(B, x, y, z, mat, rnd) {
  const s = 1;
  B.box(x - 0.025, y, z - 0.025, x + 0.025, y + 2.1 * s, z + 0.025, "iron");
  B.box(x - 0.09, y + 0.9, z - 0.09, x + 0.09, y + 1.08, z + 0.09, mat);
  B.box(x - 0.45, y + 1.35, z - 0.012, x + 0.45, y + 1.38, z + 0.012, "iron"); B.box(x - 0.012, y + 1.35, z - 0.45, x + 0.012, y + 1.38, z + 0.45, "iron");
  for (const [dx, dz] of [[0.48, 0], [-0.48, 0], [0, 0.48], [0, -0.48]]) B.box(x + dx - 0.04, y + 1.32, z + dz - 0.04, x + dx + 0.04, y + 1.42, z + dz + 0.04, mat);
  const ay = y + 1.78, flip = rnd() < 0.5 ? 1 : -1;
  B.box(x - 0.6, ay - 0.015, z - 0.012, x + 0.6, ay + 0.015, z + 0.012, mat);
  // head: stepped triangle
  for (let k = 0; k < 5; k++) { const hx = x + flip * (0.6 + k * 0.04); B.box(hx - 0.02, ay - 0.12 + k * 0.024, z - 0.01, hx + 0.02, ay + 0.12 - k * 0.024, z + 0.01, mat); }
  // tail: the Tower in silhouette, a drum with a broken crown
  const tx = x - flip * 0.62;
  B.box(tx - 0.09, ay - 0.22, z - 0.01, tx + 0.09, ay + 0.3, z + 0.01, mat);
  B.box(tx - 0.13, ay - 0.26, z - 0.01, tx + 0.13, ay - 0.2, z + 0.01, mat);
  for (let k = 0; k < 3; k++) B.box(tx - 0.09 + k * 0.07, ay + 0.3, z - 0.01, tx - 0.06 + k * 0.07, ay + 0.36 + (k === 1 ? 0.06 : 0), z + 0.01, mat);
  B.box(x - 0.05, y + 2.05, z - 0.05, x + 0.05, y + 2.15, z + 0.05, mat);
}

const EMBLEMS = { // 7x7 bitmaps, top row first
  key: ["..##...", ".#..#..", ".#..#..", "..##...", "...#...", "...##..", "...#..."],
  boot: ["..###..", "..###..", "..###..", "..###..", "..####.", ".######", ".######"],
  loaf: [".......", "..###..", ".#####.", "#######", "#######", ".#####.", "......."],
  cup: ["#######", "#######", ".#####.", "..###..", "...#...", "...#...", ".#####."],
  scales: ["...#...", "#######", "#..#..#", "#..#..#", "##.#.##", "...#...", ".#####."],
  fish: [".......", "...##..", "#.####.", "#######", "#.####.", "...##..", "......."],
  crown: ["#..#..#", "##.#.##", "#######", "#######", ".#####.", ".......", "......."],
  anvil: [".......", "#######", ".######", "..####.", "...##..", "..####.", ".######"],
  mortar: [".....#.", "....#..", "...#...", "#######", ".#####.", "..###..", ".#####."],
  ring: ["..###..", ".#...#.", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."],
};
// A hanging shop sign on a scrolled iron bracket at facade point (u, v).
function shopSign(F, u, v, S, emblem, grand, rnd) {
  const reach = 1.2;
  F.box(u - 0.04, u + 0.04, v - 0.04, v + 0.04, 0, reach, "iron");
  for (let k = 0; k < 6; k++) { const ww = k * 0.12; F.box(u - 0.02, u + 0.02, v - 0.5 + k * 0.08, v - 0.44 + k * 0.08, ww, ww + 0.12, "iron"); }
  F.box(u - 0.06, u + 0.06, v - 0.2, v + 0.06, -0.02, 0.02, "iron");
  F.box(u - 0.03, u + 0.03, v + 0.04, v + 0.1, reach - 0.04, reach + 0.02, grand ? "gold" : "iron");
  const bw = 0.84, bh = 0.62, w0 = 0.26, top = v - 0.16;
  for (const ww of [w0 + 0.06, w0 + bw - 0.06]) F.box(u - 0.01, u + 0.01, top, v - 0.04, ww - 0.01, ww + 0.01, "iron");
  F.box(u - 0.03, u + 0.03, top - bh, top, w0, w0 + bw, grand ? "board2" : "board", rnd());
  // frame round the board
  F.box(u - 0.04, u + 0.04, top - 0.04, top, w0 - 0.02, w0 + bw + 0.02, grand ? "gold" : "frame");
  F.box(u - 0.04, u + 0.04, top - bh, top - bh + 0.04, w0 - 0.02, w0 + bw + 0.02, grand ? "gold" : "frame");
  const bm = EMBLEMS[emblem], px = 0.065, ox = w0 + (bw - 7 * px) / 2, oy = top - (bh - 7 * px) / 2;
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) if (bm[r][c] === "#") F.box(u - 0.07, u + 0.07, oy - (r + 1) * px, oy - r * px, ox + c * px, ox + (c + 1) * px, grand ? "gold" : "trim");
  if (grand) for (let k = 0; k < 3; k++) F.box(u - 0.02, u + 0.02, top + 0.0, top + 0.08 + (k === 1 ? 0.06 : 0), w0 + bw / 2 - 0.12 + k * 0.1, w0 + bw / 2 - 0.08 + k * 0.1, "gold");
}

function flowerBox(F, a, b, v, w, rnd) {
  F.box(a, b, v - 0.22, v, w, w + 0.24, "pot", rnd());
  for (let u = a + 0.04; u < b - 0.04; u += 0.07) { if (rnd() < 0.25) continue; const hgt = 0.06 + rnd() * 0.16; const m = rnd() < 0.45 ? "leaf" : rnd() < 0.7 ? "flower" : "flower2"; F.box(u, u + 0.06, v, v + hgt, w + 0.04 + rnd() * 0.08, w + 0.1 + rnd() * 0.1, m, rnd()); }
  for (let u = a + 0.05; u < b - 0.05; u += 0.09) if (rnd() < 0.5) F.box(u, u + 0.05, v - 0.22 - rnd() * 0.3, v - 0.2, w + 0.2, w + 0.26, "leaf", rnd());
}

// ------------------------------------------------------------ the house
// opt: W, D, kind ("home"|"shop"|"grand"|"civic"), floors [heights], roof, S, rnd, tint
function house(F, opt) {
  const { W, D, S, rnd } = opt, kind = opt.kind;
  if (GAME && opt.service) opt.room = true; // (Clash) a hollow ground floor (game-hub.js)
  const T = kind === "civic" ? 1.2 : kind === "grand" ? 0.85 : kind === "shop" ? 0.7 : 0.6;
  const floors = opt.floors, lv = [0]; for (const h of floors) lv.push(lv[lv.length - 1] + h);
  const top = lv[lv.length - 1], nb = Math.max(2, Math.round(W / (kind === "civic" ? 4.2 : 2.9))), bw = W / nb;
  const roof = opt.roof, jet = opt.jetty || 0, eave = opt.eave, rise = S.rise, run = 0.25;
  const wallMat = opt.wallMat, tint = opt.tint, groundMat = opt.groundMat;
  const upperWin = opt.win, arcade = opt.arcade; // arcade: depth of a ground portico
  // --- ground floor
  const g0 = [];
  const doorBay = opt.doorBay ?? Math.floor(rnd() * nb);
  const gh = floors[0];
  if (arcade) {
    for (let k = 0; k < nb; k++) { const a = k * bw + 0.45, b = (k + 1) * bw - 0.45; g0.push({ u0: a, u1: b, v0: 0, v1: gh - 0.5, arch: opt.arcArch || "round", kind: "open" }); }
  } else for (let k = 0; k < nb; k++) {
    const c = (k + 0.5) * bw;
    if (k === doorBay) { const dw = kind === "civic" ? 2.4 : kind === "grand" ? 1.9 : 1.6; g0.push({ u0: c - dw / 2, u1: c + dw / 2, v0: 0, v1: Math.min(gh - 0.5, kind === "civic" ? 5.6 : 3.6), arch: S.door, kind: "door" }); }
    else if ((kind === "shop" || kind === "grand") && S.old) { const sw = Math.min(bw - 0.8, 2.6); g0.push({ u0: c - sw / 2, u1: c + sw / 2, v0: 0, v1: Math.min(gh - 0.7, 3.5), arch: S.shopArch, kind: "stall" }); }
    else if (kind === "shop" || kind === "grand") { const sw = bw - 0.6; g0.push({ u0: c - sw / 2, u1: c + sw / 2, v0: 0, v1: gh - 1.05, arch: S.shopArch, kind: "shop", riser: kind === "grand" ? "marble" : "door" }); }
    else { const ww = Math.min(1.3, bw - 0.9); g0.push({ u0: c - ww / 2, u1: c + ww / 2, v0: 0.9, v1: Math.min(gh - 0.6, 3.5), arch: upperWin, kind: "win", grille: true }); }
  }
  const gmat = groundMat;
  if (GAME && opt.room) for (const o of g0) o.open = true; // (Clash) its doors and stalls open
  for (const o of g0) o.tint = opt.shutterTint;
  wallBand(F, W, 0, () => lv[1], lv[1], arcade ? 0.7 : T, 0, g0, gmat, tint);
  if (arcade) {
    // the portico: an inner facade back at -arcade with doors and shop windows, a beamed ceiling
    const inner = [];
    for (let k = 0; k < nb; k++) { const c = (k + 0.5) * bw; if (k % 2 === (doorBay % 2)) inner.push({ u0: c - 0.8, u1: c + 0.8, v0: 0, v1: 3.4, arch: S.door, kind: "door" }); else inner.push(S.old ? { u0: c - 1.1, u1: c + 1.1, v0: 0, v1: 3.3, arch: S.shopArch, kind: "stall" } : { u0: c - 1.0, u1: c + 1.0, v0: 0, v1: gh - 1.2, arch: S.shopArch, kind: "shop", riser: "door" }); }
    wallBand(F, W, 0, () => lv[1], lv[1], T, -arcade, inner, opt.innerMat || wallMat, tint);
    for (const o of inner) { o.tint = opt.shutterTint; o.open = GAME && opt.room; fillOpening(F, o, T, -arcade, S, rnd); }
    F.box(0, W, gh - 0.25, gh, -arcade, -0.7, wallMat, tint); F.box(0, W, 0, 0.04, -arcade, -0.0, "flags", 0.5);
    for (let u = 0.3; u < W; u += 0.9) F.box(u, u + 0.18, gh - 0.5, gh - 0.25, -arcade, -0.7, "timber");
    // lanterns hung in the arcade
    for (let k = 0; k < nb; k += 2) { const c = (k + 0.5) * bw; F.box(c - 0.01, c + 0.01, gh - 1.4, gh - 0.5, -1.4, -1.38, "iron"); F.box(c - 0.12, c + 0.12, gh - 1.75, gh - 1.4, -1.51, -1.27, "lamp"); F.box(c - 0.15, c + 0.15, gh - 1.4, gh - 1.33, -1.54, -1.24, "iron"); const p = F.world(c, gh - 1.6, -1.39); opt.B.lights.push(p); }
  } else {
    for (const o of g0) {
      fillOpening(F, o, T, 0, S, rnd);
      if (o.grille) { // a wrought grille on ground windows
        const sp = springOf(o);
        for (let u = o.u0 + 0.1; u < o.u1 - 0.05; u += 0.13) { let vt = o.v0; for (let v = o.v0; v < o.v1; v += 0.025) if (inOpen(o, u, v)) vt = v; F.box(u - 0.014, u + 0.014, o.v0, vt, 0.04, 0.07, "iron"); }
        for (const v of [o.v0 + 0.25, sp - 0.3]) F.box(o.u0, o.u1, v, v + 0.03, 0.035, 0.075, "iron");
        F.box(o.u0 - 0.1, o.u1 + 0.1, o.v0 - 0.12, o.v0, 0, 0.12, "trim", tint);
      }
      if (o.kind === "door") { // a stone surround with a keystone, a step
        const sp = springOf(o), r = (o.u1 - o.u0) / 2;
        F.box(o.u0 - 0.2, o.u0, 0, sp, 0, 0.06, "trim"); F.box(o.u1, o.u1 + 0.2, 0, sp, 0, 0.06, "trim");
        if (o.arch === "round") for (let k = 0; k <= 12; k++) { const a = Math.PI * k / 12, cu = (o.u0 + o.u1) / 2; const u = cu + Math.cos(a) * (r + 0.1), v = sp + Math.sin(a) * (r + 0.1); F.box(u - 0.11, u + 0.11, v - 0.11, v + 0.11, 0, k === 6 ? 0.12 : 0.06, k === 6 ? "trim" : "trim", 0.3 + 0.4 * (k % 2)); }
        F.box(o.u0 - 0.3, o.u1 + 0.3, 0, 0.16, 0, 0.45, "trim");
      }
    }
  }
  // the shop's name band and signage: stature in gilt and marble for the grand ones
  if ((kind === "shop" || kind === "grand") && S.old) {
    const em = Object.keys(EMBLEMS); shopSign(F, kind === "grand" ? W - 0.25 : 0.35, Math.min(gh - 0.3, 4.1), S, opt.emblem || em[Math.floor(rnd() * em.length)], kind === "grand", rnd);
    if (kind === "grand") for (const u of [0.05, W - 0.45]) { F.box(u, u + 0.4, 0, gh - 0.4, 0, 0.16, "trim", 0.6); F.box(u - 0.05, u + 0.45, gh - 0.55, gh - 0.4, 0, 0.22, "trim", 0.3); }
    if (opt.awning) { const a0 = 0.2, a1 = W - 0.2, v0 = 3.9, d = 1.4; const cm = rnd() < 0.5 ? "cloth" : "cloth2"; for (let s = 0; s < 5; s++) F.box(a0, a1, v0 - s * 0.1, v0 - s * 0.1 + 0.05, s * d / 5, (s + 1) * d / 5, cm, 0.5); for (const u of [a0, a1 - 0.06]) F.box(u, u + 0.06, v0 - 0.6, v0, 0.0, d, "timber"); }
    if (rnd() < 0.8) torch(F, (doorBay + 0.5) * bw + 1.15, 2.6, opt.B);
  } else if (kind === "shop" || kind === "grand") {
    const fb = gh - 0.95, ft = gh - 0.25;
    F.box(0.15, W - 0.15, fb, ft, 0, 0.1, kind === "grand" ? "fascia" : "fascia2", rnd());
    F.box(0.1, W - 0.1, ft, ft + 0.08, 0, 0.16, kind === "grand" ? "gold" : "trim");
    F.box(0.1, W - 0.1, fb - 0.06, fb, 0, 0.13, kind === "grand" ? "gold" : "trim");
    if (kind === "grand") for (const u of [0.05, W - 0.4]) { F.box(u, u + 0.35, 0, fb - 0.06, 0, 0.18, "marble"); F.box(u - 0.05, u + 0.4, fb - 0.3, fb - 0.06, 0, 0.24, "gold"); F.box(u - 0.05, u + 0.4, 0, 0.3, 0, 0.24, "marble"); }
    const em = Object.keys(EMBLEMS); shopSign(F, kind === "grand" ? W - 0.25 : 0.35, gh + 0.55, S, opt.emblem || em[Math.floor(rnd() * em.length)], kind === "grand", rnd);
    if (opt.awning) { const a0 = 0.2, a1 = W - 0.2, v0 = fb - 0.08, d = 1.5; const cm = rnd() < 0.5 ? "cloth" : "cloth2"; for (let s = 0; s < 6; s++) F.box(a0, a1, v0 - s * 0.08, v0 - s * 0.08 + 0.05, s * d / 6, (s + 1) * d / 6, cm, 0.5); for (let u = a0; u < a1 - 0.1; u += 0.25) F.box(u, u + 0.2, v0 - 0.75, v0 - 0.47, d - 0.03, d, cm, 0.5); for (const u of [a0, a1 - 0.03]) F.box(u, u + 0.03, v0 - 0.5, v0, 0.0, d, "iron"); }
    // a lamp beside the door
    if (rnd() < 0.7) { const c = (doorBay + 0.5) * bw + 1.15; F.box(c - 0.03, c + 0.03, 2.9, 3.0, 0, 0.45, "iron"); F.box(c - 0.12, c + 0.12, 2.5, 2.9, 0.33, 0.57, "lamp"); F.box(c - 0.15, c + 0.15, 2.9, 2.97, 0.3, 0.6, "iron"); opt.B.lights.push(F.world(c, 2.7, 0.45)); }
  }
  // --- upper floors
  const nf = floors.length;
  for (let f = 1; f < nf; f++) {
    const v0 = lv[f], v1 = lv[f + 1], last = f === nf - 1, wo = jet * Math.min(f, 2);
    const ops = [];
    const balc = f === 1 && (S.old ? kind !== "civic" && !opt.towerHouse && rnd() < 0.25 : (kind === "civic" || rnd() < 0.55));
    for (let k = 0; k < nb; k++) {
      if (opt.towerHouse && (k + f) % 2 === 1 && nb > 1) continue;
      let ww = Math.min(kind === "civic" ? 2.0 : 1.3, bw - 1.0), h = Math.min((v1 - v0) - 1.2, kind === "civic" ? 3.6 : 2.7);
      if (S.old) { ww = Math.min(kind === "civic" ? 1.6 : opt.twin ? 1.25 : opt.towerHouse ? 0.6 : 0.85, bw - 1.0); h = Math.min((v1 - v0) - 1.6, kind === "civic" ? 3.0 : opt.twin ? 2.0 : opt.towerHouse ? 1.2 : 1.6); }
      const c = (k + 0.5) * bw, vb = v0 + (balc ? 0.15 : S.old ? 1.05 : 0.95);
      const arch = opt.twin && ww > 1.15 ? "twin" : (last && upperWin === "round" && rnd() < 0.5 ? "seg" : upperWin);
      ops.push({ u0: c - ww / 2, u1: c + ww / 2, v0: vb, v1: vb + h + (balc ? (S.old ? 0.9 : 0.4) : 0), arch, kind: "win", broken: opt.secret && rnd() < 0.08, closed: S.old && rnd() < 0.2, tint: opt.shutterTint });
    }
    const topFn = last && roof === "front" ? (u) => top + Math.floor((Math.min(u, W - u) + eave) / run) * rise - rise * Math.floor(eave / run) : () => v1;
    const vmax = last && roof === "front" ? top + (W / 2 + eave) / run * rise + 0.5 : v1;
    // gable-front attic window
    if (last && roof === "front") { const c = W / 2, gw = 0.9; ops.push({ u0: c - gw / 2, u1: c + gw / 2, v0: top + 0.4, v1: top + 0.4 + 1.6, arch: "round", kind: "win" }); }
    wallBand(F, W, v0, topFn, vmax, T, wo, ops, opt.upperMat || wallMat, tint);
    if (wo > 0) F.box(0, W, v0 - 0.02, v0 + 0.0001, 0, wo, "timber"); // jetty underside
    if (wo > 0) for (let u = 0.15; u < W; u += 0.6) F.box(u, u + 0.16, v0 - 0.22, v0, -0.2, wo + 0.06, "timber");
    for (const o of ops) {
      fillOpening(F, o, T, wo, S, rnd);
      const sp = springOf(o), oww = o.u1 - o.u0;
      if (!balc || o.v0 > v0 + 1) F.box(o.u0 - 0.12, o.u1 + 0.12, o.v0 - 0.1, o.v0, wo, wo + 0.12, "trim", tint); // sill
      if (S.surrounds && !opt.plainWins) {
        F.box(o.u0 - 0.16, o.u0, o.v0, sp, wo, wo + 0.05, "trim"); F.box(o.u1, o.u1 + 0.16, o.v0, sp, wo, wo + 0.05, "trim");
        if (o.arch === "round" || o.arch === "twin") for (let k = 0; k <= 10; k++) { const a = Math.PI * k / 10, r = oww / 2 + 0.08, cu = (o.u0 + o.u1) / 2; const u = cu + Math.cos(a) * r, v = sp + Math.sin(a) * r; F.box(u - 0.08, u + 0.08, v - 0.08, v + 0.08, wo, wo + (k === 5 ? 0.12 : 0.05), "trim"); }
        else F.box(o.u0 - 0.2, o.u1 + 0.2, o.v1, o.v1 + 0.16, wo, wo + 0.1, "trim");
        if (kind === "grand" || kind === "civic") { F.box(o.u0 - 0.3, o.u1 + 0.3, o.v1 + 0.22, o.v1 + 0.32, wo, wo + 0.22, "trim"); }
      }
      if (o.arch === "twin") { const cu = (o.u0 + o.u1) / 2; F.box(cu - 0.05, cu + 0.05, o.v0, sp, wo - T * 0.55 - 0.06, wo - T * 0.55 + 0.1, "marble"); F.box(cu - 0.09, cu + 0.09, sp - 0.1, sp, wo - T * 0.55 - 0.08, wo - T * 0.55 + 0.12, "marble"); }
      if (S.shutters && !opt.noShutters && o.arch !== "twin" && f < nf) { // open shutters, flat to the wall
        const sh = sp - o.v0, hw = oww / 2 * 0.92;
        F.box(o.u0 - hw - 0.04, o.u0 - 0.04, o.v0, o.v0 + sh, wo, wo + 0.05, "shutter", opt.shutterTint); F.box(o.u1 + 0.04, o.u1 + hw + 0.04, o.v0, o.v0 + sh, wo, wo + 0.05, "shutter", opt.shutterTint);
      }
      if (!balc && rnd() < 0.3 && o.v0 > v0 + 0.5) flowerBox(F, o.u0 - 0.05, o.u1 + 0.05, o.v0 - 0.1, wo + 0.02, rnd);
    }
    if (balc) {
      const bal = S.balcony, d = kind === "civic" ? 1.0 : 0.85;
      const runs = kind === "civic" || rnd() < 0.5 ? [[0.3, W - 0.3]] : ops.map((o) => [o.u0 - 0.25, o.u1 + 0.25]);
      for (const [a, b] of runs) {
        F.box(a, b, v0 - 0.02, v0 + 0.15, wo, wo + d, bal === "wood" ? "timber" : "trim", tint);
        for (let u = a + 0.15; u < b; u += Math.max(0.8, (b - a) / 3)) F.box(u - 0.06, u + 0.06, v0 - 0.4, v0 - 0.02, wo, wo + d - 0.1, bal === "wood" ? "timber" : "trim");
        if (bal === "wood") { F.box(a, b, v0 + 1.0, v0 + 1.08, wo + d - 0.08, wo + d, "timber"); for (let u = a + 0.05; u < b; u += 0.16) F.box(u, u + 0.06, v0 + 0.15, v0 + 1.0, wo + d - 0.07, wo + d - 0.01, "timber"); for (const u of [a, b - 0.08]) F.box(u, u + 0.08, v0 + 0.15, v0 + 1.08, wo, wo + d, "timber"); }
        else { railing(F, a + 0.03, b - 0.03, v0 + 0.15, wo + d - 0.05, 1.0, S, true); for (const u of [a + 0.02, b - 0.05]) { F.box(u, u + 0.03, v0 + 0.15, v0 + 1.15, wo, wo + d - 0.04, "iron"); } F.box(a + 0.02, a + 0.05, v0 + 1.12, v0 + 1.15, wo, wo + d, "iron"); F.box(b - 0.05, b - 0.02, v0 + 1.12, v0 + 1.15, wo, wo + d, "iron"); }
      }
    }
    // the string course (a timber beam in the Basque houses)
    if (f >= 1) F.box(-0.04, W + 0.04, v0 - 0.02, v0 + 0.16, wo, wo + 0.1, S.timber && f > 1 ? "timber" : "trim", tint);
    if (S.timber && !opt.noTimber) {
      for (let k = 0; k <= nb; k++) { if (k % 2 && k !== nb) continue; const u = Math.min(W - 0.22, Math.max(0, k * bw - 0.11)); F.box(u, u + 0.22, v0, v1, wo, wo + 0.05, "timber"); }
      F.box(0, W, v1 - 0.18, v1, wo, wo + 0.05, "timber");
      // braces: stepped diagonals beside the corner posts
      for (const [u0, dir] of [[0.22, 1], [W - 0.22, -1]]) for (let s = 0; s < 8; s++) { const u = u0 + dir * s * 0.09; F.box(Math.min(u, u + dir * 0.14), Math.max(u, u + dir * 0.14), v0 + 0.2 + s * 0.16, v0 + 0.38 + s * 0.16, wo, wo + 0.04, "timber"); }
    }
    if (S.stripes && opt.stripes) for (let v = v0 + 0.5; v < v1 - 0.2; v += 0.9) F.box(0, W, v, v + 0.12, wo, wo + 0.015, "bandsB", tint);
  }
  // quoins on the corners
  if (!S.timber || opt.noTimber) for (let v = 0.2; v < top - 0.3; v += 0.5) { const big = Math.round(v / 0.5) % 2 === 0; for (const [a, b] of [[0, big ? 0.55 : 0.35], [W - (big ? 0.55 : 0.35), W]]) F.box(a, b, v, v + 0.44, jet * 2 * (v > lv[1] ? 1 : 0), jet * 2 * (v > lv[1] ? 1 : 0) + 0.04, "trim", 0.4); }
  // body: the house behind its front wall
  const wf = jet * Math.min(nf - 1, 2);
  if (GAME && opt.room) hollowBody(F, opt, W, D, T, gh, top, arcade, opt.sideMat || wallMat, tint); // (Clash)
  else if (arcade) { F.box(0.02, W - 0.02, 0, gh, -D, -arcade - T * 0.9, opt.sideMat || wallMat, tint); F.box(0.02, W - 0.02, gh, top, -D, -T * 0.9, opt.sideMat || wallMat, tint); }
  else F.box(0.02, W - 0.02, 0, top, -D, -T * 0.9, opt.sideMat || wallMat, tint);
  // cornice
  if (roof !== "front" && roof !== "crenel") {
    F.box(-0.08, W + 0.08, top - 0.3, top - 0.15, wf, wf + 0.14, "trim", tint);
    F.box(-0.14, W + 0.14, top - 0.15, top, wf, wf + 0.28, "trim", tint);
    if (S.dentils) for (let u = 0; u < W; u += 0.2) F.box(u, u + 0.1, top - 0.42, top - 0.3, wf, wf + 0.08, "trim", tint);
  }
  // --- roof
  const rr = { top, W, D, wf, eave, rise, run, F, roof, copper: opt.copper };
  roofOf(rr);
  // chimney and vane
  const peak = rr.peak;
  if (rnd() < 0.8) { const cu = 0.8 + rnd() * (W - 1.6), cw = -D * (0.3 + rnd() * 0.4); F.box(cu - 0.4, cu + 0.4, top, peak + 1.1, cw - 0.3, cw + 0.3, opt.sideMat || wallMat, tint); F.box(cu - 0.5, cu + 0.5, peak + 1.1, peak + 1.22, cw - 0.4, cw + 0.4, "trim"); for (const du of [-0.2, 0.2]) F.box(cu + du - 0.08, cu + du + 0.08, peak + 1.22, peak + 1.5, cw - 0.08, cw + 0.08, "pot"); }
  if (opt.vane) { const p = rr.peakAt; vane(opt.B, p[0], p[1], p[2], S.gild === "iron" ? "iron" : S.gild, rnd); }
  if (opt.service) { // a long cloth banner over the door with the house's emblem in gilt, so the service reads from the square
    const c = opt.bannerU ?? W / 2, v0 = gh + 0.5, bw = 0.8;
    F.box(c - bw, c + bw, v0, v0 + 3.2, 0.12, 0.2, "robe2", 0.1);
    F.box(c - bw - 0.15, c + bw + 0.15, v0 + 3.2, v0 + 3.32, 0.05, 0.3, "gold");
    for (let k = 0; k < 4; k++) F.box(c - bw + k * 0.4 + 0.05, c - bw + k * 0.4 + 0.35, v0 - 0.3, v0, 0.12, 0.2, "robe2", 0.1);
    const bm = EMBLEMS[opt.emblem], px = 0.17, ou = c - 3.5 * px, ov = v0 + 2.85;
    for (let r = 0; r < 7; r++) for (let q = 0; q < 7; q++) if (bm[r][q] === "#") F.box(ou + q * px, ou + (q + 1) * px, ov - (r + 1) * px, ov - r * px, 0.2, 0.24, "gold");
  }
  return { top, peak };
}

function roofOf(r) {
  const { F, W, D, top, wf, eave, rise, run, roof, copper } = r;
  const wa = -D - eave * 0.6, wb = wf + eave;
  if (roof === "front") { // ridge runs back from the facade: slopes along u
    const half = W / 2 + eave, n = Math.ceil(half / run), base = top - rise * Math.floor(eave / run);
    for (let s = 0; s < n; s++) {
      const a = -eave + s * run, b = W + eave - s * run; if (b - a < 0.3) { F.box(a, b, base + s * rise, base + (s + 1) * rise + 0.08, wa, wb + 0.05, "trim"); break; }
      const m = F.roofMat(true, copper);
      F.box(a, a + run, base + s * rise, base + (s + 1) * rise, wa, wb, m, 0.5); F.box(b - run, b, base + s * rise, base + (s + 1) * rise, wa, wb, m, 0.5);
      if (a + run > 0 && b - run < W) F.box(Math.max(0.02, a + run), Math.min(W - 0.02, b - run), base + s * rise, base + (s + 1) * rise, -D + 0.02, wf - 0.6, "dark");
    }
    // barge boards and the rafters under the deep front eave
    for (let s = 0; s < n; s += 1) { const a = -eave + s * run; if (a > W / 2) break; for (const u of [a, W - a - run]) F.box(u, u + run, base + s * rise - 0.18, base + s * rise, wb - 0.08, wb, "timber"); }
    r.peak = base + n * rise; r.peakAt = F.world(W / 2, r.peak + 0.05, wb - 0.4);
  } else if (roof === "crenel") { // a battlemented top on corbels over a flat lead roof
    F.box(-0.18, W + 0.18, top - 0.05, top + 0.35, -D - 0.18, wf + 0.18, "trim");
    for (let u = 0.1; u < W; u += 0.45) F.box(u, u + 0.22, top - 0.4, top - 0.05, wf, wf + 0.15, "trim");
    F.box(0.2, W - 0.2, top + 0.35, top + 0.45, -D + 0.2, wf - 0.2, "dark");
    for (let u = -0.18; u < W + 0.1; u += 1.0) { F.box(u, Math.min(W + 0.18, u + 0.6), top + 0.35, top + 1.35, wf - 0.3, wf + 0.18, "trim"); F.box(u, Math.min(W + 0.18, u + 0.6), top + 0.35, top + 1.35, -D - 0.18, -D + 0.12, "trim"); }
    for (let w = -D - 0.18; w < wf; w += 1.0) { F.box(-0.18, 0.12, top + 0.35, top + 1.35, w, Math.min(wf + 0.18, w + 0.6), "trim"); F.box(W - 0.12, W + 0.18, top + 0.35, top + 1.35, w, Math.min(wf + 0.18, w + 0.6), "trim"); }
    r.peak = top + 1.35; r.peakAt = F.world(W * 0.7, top + 0.45, -D * 0.5);
  } else if (roof === "side") { // ridge along the facade: slopes along w
    const half = (wb - wa) / 2, n = Math.ceil(half / run);
    for (let s = 0; s < n; s++) {
      const a = wa + s * run, b = wb - s * run, m = F.roofMat(false, copper);
      if (b - a < 0.3) { F.box(-eave * 0.4, W + eave * 0.4, top + s * rise, top + (s + 1) * rise + 0.08, a, b, "trim"); break; }
      F.box(-eave * 0.4, W + eave * 0.4, top + s * rise, top + (s + 1) * rise, b - run, b, m, 0.5); F.box(-eave * 0.4, W + eave * 0.4, top + s * rise, top + (s + 1) * rise, a, a + run, m, 0.5);
      F.box(0.02, W - 0.02, top + s * rise, top + (s + 1) * rise, a + run, b - run, "dark");
    }
    for (let u = 0.1; u < W; u += 0.55) F.box(u, u + 0.12, top - 0.16, top, wf, wb, "timber");
    r.peak = top + n * rise; r.peakAt = F.world(W - 0.6, r.peak + 0.05, (wa + wb) / 2);
  } else { // hip
    let a = -eave, b = W + eave, c = wa, d = wb, s = 0, v = top;
    const mu = F.roofMat(true, copper), mw = F.roofMat(false, copper);
    while (b - a > 2 * run + 0.1 && d - c > 2 * run + 0.1) {
      F.box(a, b, v, v + rise, d - run, d, mw, 0.5); F.box(a, b, v, v + rise, c, c + run, mw, 0.5);
      F.box(a, a + run, v, v + rise, c + run, d - run, mu, 0.5); F.box(b - run, b, v, v + rise, c + run, d - run, mu, 0.5);
      a += run; b -= run; c += run; d -= run; v += rise; s++;
    }
    F.box(a, b, v, v + rise + 0.06, c, d, "trim");
    r.peak = v + rise; r.peakAt = F.world((a + b) / 2, r.peak + 0.06, (c + d) / 2);
  }
}

// A dome on a drum: stepped rings of copper, a lantern and a gilt finial.
function dome(B, cx, y, cz, R, S, far) {
  const st = !GAME ? 0.25 : far ? 1.0 : 0.5;
  const ring = (y0, y1, r, mat) => { for (let x = -r; x < r; x += st) { const h = Math.sqrt(Math.max(0, r * r - (x + st / 2) ** 2)); B.box(cx + x, y0, cz - h, cx + x + st, y1, cz + h, mat); } };
  ring(y, y + 2.2, R, "trim"); ring(y + 2.2, y + 2.45, R + 0.25, "trim");
  const n = !GAME ? 22 : far ? 6 : 12;
  for (let k = 0; k < n; k++) { const a0 = (k / n) * Math.PI / 2, a1 = ((k + 1) / n) * Math.PI / 2; const r = R * Math.cos(a0); ring(y + 2.45 + R * Math.sin(a0), y + 2.45 + R * Math.sin(a1), r, "copperA"); }
  const top = y + 2.45 + R;
  ring(top - 0.1, top + 1.4, R * 0.22, "trim"); ring(top + 1.4, top + 1.6, R * 0.28, "copperA"); ring(top + 1.6, top + 2.1, R * 0.12, "copperA");
  if (GAME) { B.statues.push([cx, top + 2.1, cz, "angel", Math.min(2.4, Math.max(1.1, R * 0.32)), Math.round(R * 97) % 360, far ? 1 : 0]); return top + 2.1 + R * 0.6; } // (Clash) a bronze angel on the lantern
  B.box(cx - 0.05, top + 2.1, cz - 0.05, cx + 0.05, top + 3.2, cz + 0.05, S.gild);
  B.box(cx - 0.15, top + 2.6, cz - 0.15, cx + 0.15, top + 2.9, cz + 0.15, S.gild);
  return top + 3.2;
}

// ------------------------------------------------------------ the district
const WATER_Y = -1.7, CANAL = 8; // the canal runs along x, |z| < CANAL

function towerize(o, R) { o.towerHouse = true; o.floors = [4.4, 3.6, 3.4, 3.4, 3.4, 3.4, 3.4, 3.4].slice(0, 6 + Math.floor(R() * 3)); o.roof = R() < 0.6 ? "crenel" : "hip"; o.eave = 0.4; o.noTimber = true; o.jetty = 0; o.twin = false; o.noShutters = R() < 0.5; o.vane = R() < 0.3; o.wallMat = "stone"; o.upperMat = "stone"; }
// (Ed 2026-12-20: the Tower as wide as its fighting floors, 164 m) the Tower's axis 45 m further south and the moat's
// apothem 45 m more, so its north side stays on the hub's canal; TZ_OLD: where the axis was (what the Tower Road, from
// the canal, still counts from); TK: how much wider the Tower's foot is (its radii, not its heights or what stands in it)
const TZ = -175, TZ_OLD = -130, MOAT = 175, TK = 2, TAN8 = Math.tan(Math.PI / 8);
const PORTAL = 48 * TK + 3.5; // the portal's face, from the axis (the plinth's face + 3.5)
// half-width in x of a regular octagon (flat sides facing x and z) of apothem a, at dz from its centre; -1 outside
function octHalf(a, dz) { dz = Math.abs(dz); if (dz > a) return -1; return Math.min(a, a * Math.SQRT2 - dz); }
// an oriented box as triangles: centre (cx, cz), along-angle ang, half length hl, half width hw, y0..y1
function obox(B, cx, cz, ang, hl, hw, y0, y1, mat) {
  const ux = Math.cos(ang), uz = Math.sin(ang), nx = -uz, nz = ux;
  const c = (a, b) => [cx + ux * a * hl + nx * b * hw, cz + uz * a * hl + nz * b * hw];
  const p = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)], m = MAT[mat];
  B.tris.push({ p: p.map(([x, z]) => [x, y1, z]), n: [0, 1, 0], mat: m });
  for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez); const nn = [ez / l, 0, -ex / l];
    B.tris.push({ p: [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], n: nn, mat: m }); }
}
// a stepped disc (rows of 0.5 m) of radius r at cx, cz; skip(x, z) cuts a row's middle
function disc(B, cx, cz, r, y0, y1, mat, cut) {
  for (let z = -r; z < r; z += 0.5) { const zz = z + 0.25, o = Math.sqrt(Math.max(0, r * r - zz * zz)); if (o <= 0) continue; if (cut && cut(cz + zz)) { B.box(cx - o, y0, cz + z, cx - cut.w, y1, cz + z + 0.5, mat); B.box(cx + cut.w, y0, cz + z, cx + o, y1, cz + z + 0.5, mat); } else B.box(cx - o, y0, cz + z, cx + o, y1, cz + z + 0.5, mat); }
}
// a round column: base, shaft of stepped rings, capital
function column(B, x, y0, z, r, h, mat) {
  B.box(x - r * 1.35, y0, z - r * 1.35, x + r * 1.35, y0 + r * 0.6, z + r * 1.35, mat);
  disc(B, x, z, r * 1.15, y0 + r * 0.6, y0 + r * 0.9, mat); disc(B, x, z, r, y0 + r * 0.9, y0 + h - r * 0.9, mat);
  disc(B, x, z, r * 1.2, y0 + h - r * 0.9, y0 + h - r * 0.5, mat); B.box(x - r * 1.4, y0 + h - r * 0.5, z - r * 1.4, x + r * 1.4, y0 + h, z + r * 1.4, mat);
}
function build(styleName, opts = {}) {
  const S0 = STYLES[styleName];
  const S = Object.assign({}, S0);
  const pal = basePalette(); Object.assign(pal, S0.pal || {});
  if (opts.secret) S.secret = true;
  const B = new Builder();
  GAME = !!opts.game;
  const R = rng(opts.seed || 7);
  const RING = !!S.ring, XL = (z) => RING ? (MOAT + z) * TAN8 : 260, AQX = RING ? -36 : -43.5;

  const pickRoof = () => { const r = R(), p = S.roof; return r < p.front ? "front" : r < p.front + p.side ? "side" : "hip"; };
  const wallPick = () => (R() < 0.5 ? "wall" : "wall2");
  const houseCommon = (kind) => {
    const mixed = S.mixed;
    const o = { S, rnd: R, B, eave: S.eave, jetty: S.jetty, groundMat: S.groundBand, wallMat: wallPick(), tint: R(), roof: pickRoof(), win: S.win, shutterTint: R() < 0.55 ? R() * 0.2 : 0.8 + R() * 0.2, noShutters: R() < 0.4 };
    if (mixed) { // Roman stone ground and civic sense, Basque timber above on most
      o.noTimber = R() < 0.3; o.noShutters = o.noTimber && R() < 0.5; o.jetty = o.noTimber ? 0 : S.jetty; o.plainWins = !o.noTimber;
      o.twin = o.noTimber && R() < 0.4; o.stripes = o.noTimber && R() < 0.4; if (o.noTimber) o.roof = R() < 0.6 ? "side" : "hip";
    } else { o.twin = S.colonnette && R() < 0.6; o.stripes = R() < S.stripes; }
    if (o.roof === "front") o.eave = S.eave; else o.eave = Math.min(S.eave, 0.6);
    if (S.old && !mixed && kind !== "civic") { o.twin = R() < 0.35; o.stripes = R() < S.stripes; }
    if (kind === "civic") { o.noTimber = true; o.noShutters = true; o.jetty = 0; o.twin = S.colonnette; }
    return o;
  };

  // ---- ground, roads, pavements, the canal (or the moat: an octagon round the Tower)
  if (RING) {
    B.box(-460, -0.2, CANAL + 0.9, 460, 0, 470, "setts");
    for (let z = TZ - 470; z < CANAL + 0.9; z += 0.5) { const dz = z + 0.25 - TZ, ho = octHalf(MOAT + CANAL + 0.9, dz), hi = octHalf(MOAT - CANAL - 0.9, dz);
      if (ho < 0) B.box(-460, -0.2, z, 460, 0, z + 0.5, "setts"); else { B.box(-460, -0.2, z, -ho, 0, z + 0.5, "setts"); B.box(ho, -0.2, z, 460, 0, z + 0.5, "setts"); }
      if (hi > 0) B.box(-hi, -0.2, z, hi, 0, z + 0.5, "flags"); }
    for (let k = 0; k < 8; k++) { const al = Math.PI / 2 + k * Math.PI / 4, ang = al + Math.PI / 2, cs = Math.cos(al), sn = Math.sin(al);
      const at = (a) => [cs * a, TZ + sn * a];
      { const [x, z] = at(MOAT); obox(B, x, z, ang, (MOAT + 8) * TAN8 + 1, CANAL, -4.2, -3.9, "dark"); }
      for (const [a0, a1] of [[CANAL, CANAL + 0.9], [-CANAL - 0.9, -CANAL]]) { const [x, z] = at(MOAT + (a0 + a1) / 2); obox(B, x, z, ang, (MOAT + a1) * TAN8 + 0.6, 0.45, -4, -0.2, "quay"); }
      for (const [a0, a1] of [[CANAL - 0.12, CANAL + 1.0], [-CANAL - 1.0, -CANAL + 0.12]]) { const [x, z] = at(MOAT + (a0 + a1) / 2); obox(B, x, z, ang, (MOAT + a1) * TAN8 + 0.6, (a1 - a0) / 2, -0.2, 0.2, "kerb"); }
      const rho = (a) => a / Math.cos(Math.PI / 8), v = (a, s) => [Math.cos(al + s * Math.PI / 8) * rho(a), TZ + Math.sin(al + s * Math.PI / 8) * rho(a)];
      B.water.push({ quad: [v(MOAT - CANAL, -1), v(MOAT - CANAL, 1), v(MOAT + CANAL, 1), v(MOAT + CANAL, -1)], y: WATER_Y, canal: 1 });
      // bastions on the moat's corners
      for (const a of [MOAT + CANAL + 4.5, MOAT - CANAL - 4.5]) { const [x, z] = v(a, 1); B.box(x - 4, -2.5, z - 4, x + 4, 16, z + 4, "stone"); for (let u = -4; u < 4; u += 1.2) for (const [dx0, dz0, dx1, dz1] of [[u, -4, u + 0.7, -3.6], [u, 3.6, u + 0.7, 4], [-4, u, -3.6, u + 0.7], [3.6, u, 4, u + 0.7]]) B.box(x + dx0, 16, z + dz0, x + dx1, 17.2, z + dz1, "stone"); }
    }
  } else {
  B.box(-260, -0.2, CANAL + 0.6, 260, 0, 120, "setts");
  B.box(-260, -0.2, -120, 260, 0, -CANAL - 0.6, "setts");
  B.box(-260, -4.2, -CANAL, 260, -3.9, CANAL, "dark");
  }
  for (const sz of [1, -1]) {
    const z0 = sz * CANAL, z1 = sz * (CANAL + 0.9), xl = XL(z0);
    if (!RING) { B.box(-260, -4, z0, 260, -0.2, z1, "quay"); B.box(-260, -0.2, z0 - sz * 0.12, 260, 0.2, z1 + sz * 0.1, "kerb"); }
    // water-worn base band, green-black at the waterline
    B.box(-xl, -2.1, z0 - sz * 0.02, xl, WATER_Y + 0.35, z0, "grime");
    // culverts: arched mouths with iron bars, at the waterline
    for (let x = RING ? -32 : -64; x <= (RING ? 32 : 64); x += 32) {
      const cx = x + sz * 6, F = new Frame(B, cx - 0.9, z0, 1, 0, 0, sz);
      F.box(-0.2, 2.0, WATER_Y - 0.4, WATER_Y + 1.45, -0.6, -0.001, "dark");
      for (let k = 0; k < 8; k++) { const a = Math.PI * k / 7, u = 0.9 + Math.cos(a) * 1.05, v = WATER_Y + 0.6 + Math.sin(a) * 0.95; F.box(u - 0.14, u + 0.14, v - 0.14, v + 0.14, 0, 0.05, "aqstone"); }
      for (let u = 0.1; u < 1.8; u += 0.16) F.box(u - 0.02, u + 0.02, WATER_Y - 0.3, WATER_Y + 0.6 + Math.sqrt(Math.max(0, 0.8 - (u - 0.9) ** 2)), -0.15, -0.1, "iron");
      if (S.secret) { B.lights.push([cx, WATER_Y + 0.3, z0 - sz * 0.2, 1]); for (let k = 0; k < 9; k++) { const u = R() * 1.8; F.box(u - 0.06, u + 0.06, WATER_Y + 0.05, WATER_Y + 1.2 + R() * 1.6, 0.0, 0.02, "grime"); } }
    }
    // mooring rings and iron ladders
    for (let x = -60; x < 60; x += 11 + Math.floor(R() * 6)) { const F = new Frame(B, x, z0, 1, 0, 0, sz); F.box(-0.08, 0.08, -0.6, -0.4, 0, 0.05, "iron"); F.box(-0.02, 0.02, -0.75, -0.25, 0.05, 0.09, "iron"); }
    for (const x of [-27, 37]) { const F = new Frame(B, x + sz * 3, z0, 1, 0, 0, sz); for (const u of [0, 0.5]) F.box(u, u + 0.04, WATER_Y - 0.5, 0.6, 0.04, 0.08, "iron"); for (let v = WATER_Y - 0.3; v < 0.3; v += 0.3) F.box(0, 0.54, v, v + 0.03, 0.04, 0.08, "iron"); }
  }
  if (!RING) B.water.push({ x0: -260, z0: -CANAL, x1: 260, z1: CANAL, y: WATER_Y, canal: 1 });

  // north quay: promenade, kerb and road, the far pavement
  const ZP = CANAL + 0.9, ZR = 12.2, ZS = 18.6, ZH = 21.2;
  { const a = XL(ZP); B.box(-a, 0, ZP, a, 0.18, ZR - 0.3, "flags");
  B.box(-a, -0.2, ZR - 0.3, a, 0.2, ZR, "kerb");
  B.box(-a - 8, -0.2, ZS, a + 8, 0.2, ZS + 0.3, "kerb");
  B.box(-a - 8, 0, ZS + 0.3, a + 8, 0.18, ZH, "flags");
  for (const z of [ZR + 0.05, ZS - 0.35]) B.box(-a, -0.03, z, a, 0.001, z + 0.3, "kerb"); } // gutters
  if (!S.old) for (let x = -70; x < 70; x += 9) { B.box(x, 0.0, ZR + 0.06, x + 0.5, 0.012, ZR + 0.32, "iron"); }
  // Pompeian stepping stones across the road by the bridge
  for (const x of [8.5, -8.5]) for (let k = 0; k < 3; k++) { const z = ZR + 1.1 + k * 1.9; B.box(x - 0.45, 0, z, x + 0.45, 0.3, z + 0.6, "kerb"); B.box(x - 0.38, 0.3, z + 0.07, x + 0.38, 0.34, z + 0.53, "kerb"); }
  // quay railing: stone posts and iron bars, broken by the bridge
  for (const [a, b] of [[-Math.min(70, XL(ZP) - 1), -4.6], [4.6, Math.min(70, XL(ZP) - 1)]]) {
    const F = new Frame(B, 0, ZP - 0.35, 1, 0, 0, 1);
    if (S.old) { for (let x = a; x < b - 0.5; x += 4.2) { const e = Math.min(b, x + 4.2); F.box(x, e - (R() < 0.15 ? 1.4 : 0), 0.2, 0.78, -0.2, 0.2, "kerb", R()); F.box(x, x + 0.45, 0.2, 1.05, -0.24, 0.24, "kerb", 0.3); } continue; }
    for (let x = a; x < b - 0.5; x += 3.2) { F.box(x, x + 0.34, 0.2, 1.15, -0.17, 0.17, "kerb"); F.box(x - 0.04, x + 0.38, 1.15, 1.25, -0.21, 0.21, "kerb"); railing(F, x + 0.36, Math.min(b, x + 3.2), 0.2, 0, 0.95, S, false); }
  }
  // plane trees and lamps on the promenade
  if (S.old) { for (const x of RING ? [-24, -15, 24] : [-30, -19, 24]) cypress(B, x, 0.18, ZP + 1.9, R); }
  else { for (const x of [-58, -30, 52, 70]) tree(B, x, 0.18, ZP + 1.7, R); for (const x of [-16, 13.5, 40, -38]) lampPost(B, x, 0.18, ZR - 0.7); }
  if (S.old) { // the quarter's east gate across the quay road, and towers with a chain over the canal
    const GX = RING ? 45 : 41.5;
    quarterGate(B, GX, ZP - 0.3, ZH + 0.2, RING ? 14 : 11, S);
    for (const sz of [1, -1]) { const z = sz * (CANAL + 2.8); B.box(GX - 3, -0.2, z - 2.6, GX + 3, 15, z + 2.6, "stone"); for (let u = -3; u < 3; u += 1.0) for (const zz of [z - 2.6, z + 2.3]) B.box(GX + u, 15, zz, GX + u + 0.6, 16.1, zz + 0.3, "stone"); }
    for (let k = 0; k <= 60; k++) { const t = k / 60, z = -CANAL - 0.2 + t * (2 * CANAL + 0.4), y = WATER_Y + 0.15 + 1.8 * Math.pow(2 * t - 1, 2); B.box(GX - 0.06, y - 0.05, z, GX + 0.06, y + 0.05, z + (k % 2 ? 0.2 : 0.26), "iron"); }
  }
  // boats moored on the north side
  boat(B, 14, WATER_Y, CANAL - 1.3, 7.5, R, S); boat(B, -22, WATER_Y, CANAL - 1.2, 6.5, R, S); boat(B, 31, WATER_Y, -CANAL + 1.2, 6, R, S);

  // ---- the bridge: a humped stone arch with balusters and lamps
  bridge(B, 0, S, R);

  // ---- north row: houses facing the canal across the road
  const north = [], plots = [];
  const gapAq = RING ? [AQX - 6.5, AQX + 6.5] : S.old ? [-50, -37] : [-46.5, -40.5]; // the street under the aqueduct
  const NX = RING ? 62 : 78; let x = -NX;
  const kinds = ["shop", "home", "grand", "shop", "home", "shop"];
  let ki = 0;
  while (x < NX) {
    if (x >= -16.5 && x < 16.5) { x = 16.5; continue; } // the piazza
    if (x + 6 > gapAq[0] && x < gapAq[1]) { x = gapAq[1]; continue; }
    let W = 6.2 + Math.floor(R() * 4) * 0.9; if (x < gapAq[0] && x + W > gapAq[0]) W = gapAq[0] - x; if (x < -16.5 && x + W > -16.5) W = -16.5 - x; if (x + W > NX) W = NX - x;
    if (W < 4.5) { x += W; continue; }
    plots.push([x, W]); x += W + (R() < 0.15 ? 1.6 : 0);
  }
  const near = (x0) => plots.reduce((b, p) => Math.abs(p[0] + p[1] / 2 - x0) < Math.abs(b[0] + b[1] / 2 - x0) ? p : b, plots[0]);
  const SVC = new Map(RING ? [...(GAME ? [] : [[near(-24), ["The buyer", "scales"]], [near(25), ["The outfitter", "boot"]]]), [plots.filter((p) => p[0] + p[1] < 44).pop(), ["The smith", "anvil"]]] : []);
  B.services = []; B.rooms = [];
  for (const [px, W] of plots) {
    let kind = kinds[ki++ % kinds.length]; const svc = SVC.get(plots.find((p) => p[0] === px));
    if (svc) kind = "grand";
    const o = houseCommon(kind); o.W = W; o.D = 12; o.kind = kind;
    if (svc) { o.service = svc[0]; o.emblem = svc[1]; B.services.push([svc[0], px + W / 2, 4, ZH]); if (svc[1] === "anvil") B.rooms.push({ kind: "smith", x0: px, z0: ZH, x1: px + W, z1: ZH + 12 }); }
    const nf = S.old ? 2 + Math.floor(R() * 3) : 3 + Math.floor(R() * 2);
    o.floors = [kind === "home" ? 4.4 : 5.0, 4.2, 4.0, 3.8, 3.6].slice(0, nf);
    if (S.porticoNorth) o.arcade = 3.4;
    if (R() < (S.towers || 0) && W < 8.5) towerize(o, R);
    o.awning = kind === "shop" && R() < 0.55; o.vane = R() < 0.35; o.secret = S.secret;
    if (svc && svc[1] === "anvil") { o.awning = false; o.floors = o.floors.slice(0, 2); }
    if (svc) o.floors = o.floors.slice(0, Math.max(3, o.floors.length)).concat(o.floors.length < 3 ? [4.0] : []);
    const F = new Frame(B, px + W, ZH, -1, 0, 0, -1); // facing -z (the canal); u runs -x
    const r = house(F, o); if (R() < S.domes && !o.vane) belvedere(B, px + W / 2, r.top, ZH + 4.5, S);
  }
  // a garden wall with an iron gate in the gap at x=-6.2..? (between plots that left gaps)
  // ---- the piazza: paving, fountain, the civic hall at its head, houses on its flanks
  B.box(-16.5, 0.0, ZH - 2.6, 16.5, 0.16, 50, "mosaic");
  fountain(B, 0, 0.16, 33, S, R);
  for (const sx of [-1, 1]) {
    let z = ZH, first = true;
    while (z < 47) { let W = Math.min(47 - z, 7 + Math.floor(R() * 3) * 0.9); if (W < 4) break; const inn = RING && sx < 0 && first; if (inn) W = 11.6; const gsvc = GAME && RING && (sx > 0 ? first : z === ZH + 11.6) ? (sx > 0 ? ["The outfitter", "boot"] : ["The buyer", "scales"]) : null; first = false;
      const kind = inn ? "grand" : R() < 0.6 ? "shop" : "grand"; const o = houseCommon(kind); o.W = W; o.D = 11; o.kind = kind; o.floors = [5.0, 4.4, 4.0, 3.8].slice(0, 3 + Math.floor(R() * 2)); o.awning = R() < 0.5; o.vane = R() < 0.4; o.secret = S.secret;
      if (inn) { o.floors = [5.4, 4.4, 4.0, 3.8]; o.service = "The inn"; o.emblem = "cup"; o.awning = false; o.vane = true; B.services.push(["The inn", -16.5, 4, z + W / 2]); B.rooms.push({ kind: "inn", x0: -27.5, z0: z, x1: -16.5, z1: z + W }); }
      if (gsvc) { o.service = gsvc[0]; o.emblem = gsvc[1]; o.awning = false; B.services.push([gsvc[0], sx * 16.5, 4, z + W / 2]); }
      const F = sx < 0 ? new Frame(B, -16.5, z, 0, 1, 1, 0) : new Frame(B, 16.5, z + W, 0, -1, -1, 0); house(F, o); z += W; }
  }
  // the civic hall: thick walls, high floors, a loggia, a clock tower with a vane, or a dome
  {
    const o = houseCommon("civic"); o.W = 33; o.D = 22; o.kind = "civic"; o.floors = [7.2, 6.0, 5.2]; o.arcade = 4.2; o.arcArch = "round"; o.roof = S.civicRoof; o.eave = 0.7;
    o.wallMat = S.civicMat; o.groundMat = "stone"; o.upperMat = S.civicMat; o.innerMat = S.civicMat; o.sideMat = "stone"; o.tint = 0.5; o.doorBay = 3; o.secret = S.secret; o.room = GAME;
    const F = new Frame(B, 16.5, 50, -1, 0, 0, -1);
    const r = house(F, o);
    // steps up to the loggia
    for (let s = 0; s < 3; s++) B.box(-15, 0.16 + s * 0.16, 50 - 1.6 + s * 0.5, 15, 0.32 + s * 0.16, 50, "trim");
    if (RING) { // a colossal portico: eight columns two storeys high, entablature, a stepped pediment
      for (let s = 0; s < 5; s++) B.box(-17, 0.16 + s * 0.3, 41 + s * 0.5, 17, 0.46 + s * 0.3, 50, "stone");
      for (let k = 0; k < 8; k++) column(B, -14 + k * 4, 1.66, 44, 0.95, 15.5, "marble");
      B.box(-16.2, 17.16, 42.2, 16.2, 19.4, 50, "stone"); B.box(-16.6, 19.4, 41.9, 16.6, 20.0, 50, "trim");
      for (let s = 0; s < 22; s++) { const hw = 16.6 - s * 0.75; if (hw < 0.8) break; B.box(-hw, 20 + s * 0.28, 42.1, hw, 20.28 + s * 0.28, 44.0, "stone"); }
      B.box(-1.4, 22, 41.95, 1.4, 24.2, 42.1, S.gild);
    }
    // the pediment / clock
    const cz = 50 + 0.1;
    B.box(-3.2, r.top - 0.2, cz - 0.6, 3.2, r.top + 3.6, cz + 0.6, "trim");
    if (S.old) rose(B, 0, r.top + 1.7, cz - 0.6, 1.6, -1); else clock(B, 0, r.top + 1.7, cz - 0.62, S);
    if (RING) { B.services.push(["The stash (the Hall's vaults)", 0, 4, 46]); B.rooms.push({ kind: "hall", x0: -16.5, z0: 50, x1: 16.5, z1: 72 }); }
    if (S.civicDome) { const t = dome(B, 0, r.peak - 0.6, 50 + 11, 5.2, S); }
    else { // a bell tower
      const tx = 12, tz = 62; B.box(tx - 2.6, 0, tz - 2.6, tx + 2.6, r.top + 9, tz + 2.6, "stone");
      const F2 = new Frame(B, tx - 2.6, tz - 2.6, 1, 0, 0, -1); wallBand(F2, 5.2, r.top + 4, () => r.top + 9, r.top + 9, 0.5, 0.2, [{ u0: 1.3, u1: 3.9, v0: r.top + 4.6, v1: r.top + 8.3, arch: "round", kind: "open" }], "stone", 0.5);
      B.box(tx - 1.0, r.top + 5.5, tz - 0.6, tx + 1.0, r.top + 7.2, tz + 0.6, "bronze");
      const rr = { F: new Frame(B, tx - 2.9, tz - 2.9 + 5.8, 1, 0, 0, 1), W: 5.8, D: 5.8, top: r.top + 9, wf: 0, eave: 0.3, rise: 0.16, run: 0.25, roof: "hip", copper: !!S.old }; roofOf(rr);
      vane(B, tx, rr.peak, tz, S.gild === "iron" ? "iron" : S.gild, R);
    }
    // banners hung from the loggia's upper floor
    const bm = S.old ? "robe2" : "cloth2";
    for (const xx of [-10, 10]) { B.box(xx - 0.7, 8.0, 50 - 0.12, xx + 0.7, 12.4, 50 - 0.06, bm, 0.05); B.box(xx - 0.8, 12.4, 50 - 0.3, xx + 0.8, 12.5, 50 + 0.0, "gold"); for (let k = 0; k < 4; k++) B.box(xx - 0.7 + k * 0.4, 7.7, 50 - 0.12, xx - 0.4 + k * 0.4, 8.0, 50 - 0.06, bm, 0.05); if (S.old) { B.box(xx - 0.3, 9.6, 50 - 0.16, xx + 0.3, 10.6, 50 - 0.12, S.gild === "iron" ? "trim" : S.gild); B.box(xx - 0.12, 10.6, 50 - 0.16, xx + 0.12, 10.9, 50 - 0.12, S.gild === "iron" ? "trim" : S.gild); } }
  }

  // ---- south bank: arcaded houses straight off the quay, a passage at the bridge
  {
    const SX = RING ? 49 : 78; let x = -SX; const ZS0 = -CANAL - 0.9;
    while (x < SX) {
      if (x > -5 && x < 5) { x = 5; continue; }
      if (x + 5 > gapAq[0] && x < gapAq[1]) { x = gapAq[1]; continue; }
      let W = 7.0 + Math.floor(R() * 3) * 1.0; if (x < -5 && x + W > -5) W = -5 - x; if (x < gapAq[0] && x + W > gapAq[0]) W = gapAq[0] - x; if (x + W > SX) W = SX - x;
      if (W < 4.5) { x += W; continue; }
      const heal = RING && x >= 5 && x < 14 && !B.services.some((s) => s[0] === "The healer");
      const kind = heal ? "grand" : R() < 0.5 ? "home" : "shop";
      const o = houseCommon(kind); o.W = W; o.D = 14; o.kind = kind; o.arcade = 3.6;
      if (heal) { o.service = "The healer"; o.emblem = "mortar"; B.services.push(["The healer", x + W / 2, 4, ZS0]); }
      o.floors = [4.8, 4.2, 4.0, 3.8, 3.4].slice(0, (S.old ? 2 : 3) + Math.floor(R() * 3)); o.vane = R() < 0.35; o.secret = S.secret;
      if (R() < (S.towers || 0) && W < 8.5) towerize(o, R);
      const F = new Frame(GAME && x > -5.01 && x < 5 ? new Builder() : B, x, ZS0, 1, 0, 0, 1); // facing +z, u runs +x
      const r = house(F, o); if (R() < S.domes && !o.vane) belvedere(F.B, x + W / 2, r.top, ZS0 - 5, S); x += W;
    }
    // the gate house over the passage where the bridge lands
    const o = houseCommon("civic"); o.W = 10; o.D = 14; o.kind = "home"; o.arcade = 3.6; o.arcArch = "round"; o.floors = [6.0, 4.4, 4.0, 3.0]; o.noTimber = true; o.noShutters = true; o.jetty = 0;
    o.groundMat = "stone"; o.wallMat = "stone"; o.upperMat = S.civicMat === "bands" ? "bands" : "stone"; o.roof = "hip"; o.eave = 0.6; o.vane = true; o.tint = 0.5; o.doorBay = 9;
    const F = new Frame(GAME ? new Builder() : B, -5, ZS0, 1, 0, 0, 1); const r = house(F, o);
    if (GAME) gateHouse(B, ZS0); else { // (Clash) game-gate.js
    // cut through: the passage is the arcade's middle, with a gate of iron
    B.box(-2.3, 0, ZS0 - 14, 2.3, 5.4, ZS0 - 4.3, "dark");
    gate(B, 0, 0, ZS0 - 4.25, 4.2, 5.2, S);
    if (S.old) rose(B, 0, 8.6, ZS0, 1.15, 1); else clock(B, 0, 8.8, ZS0 + 0.05, S, true); }
  }

  // ---- the aqueduct striding over the canal toward the Tower
  aqueduct(B, AQX, S, R, RING);
  if (S.old) for (let z = RING ? 23 : 14.6; z < (RING ? 34 : 60); z += 9.5) marketStall(B, AQX, z, R);

  // ---- an iron gate into a court, between two north houses
  courtGate(B, 22, ZH, S, R);

  // ---- people, for scale: townsfolk on the promenade, the piazza, the bridge, the arcade
  const folk = [[30, 0.18, 10.8], [28.6, 0.18, 11.1], [-8, 0.18, 10.6], [19, 0.18, 19.8], [33.5, 0.18, 20.0], [47, 0.18, 19.9], [-2.5, 0.16, 27], [3.2, 0.16, 26.4], [7.5, 0.16, 38.5], [-4.2, 0.16, 38.5], [-11, 0.16, 30.5], [9.6, 0.16, 30.2],
    [1.6, 1.42, 1.2], [-1.8, 1.42, -2.4], [16, 0.04, -10.6], [12.5, 0.04, -11.6], [-12, 0.04, -10.8], [40, 0.04, -10.9], [-24, 0.18, 11.4], [55, 0.18, 10.4], [24.5, 0.18, 16.5]];
  for (const [px, py, pz] of folk) person(B, px, py, pz, R);
  // ---- far city: roofs to the Tower, and both ways along the canal
  if (RING) furnish(B, rng(17), S);
  if (RING) { ringCity(B, R, S, AQX); if (GAME) skyline(B, S); keepTower(B, R, S, opts.towerCap || 3840); firstSpan(B, rng(91), S); precinct(B, R, S); }
  else { farCity(B, R, S); towerMesh(B, 0, -430, 48); }
  return { B, pal, S, MAT, NAMES, WATER_Y, title: S0.title, blurb: S0.blurb };
}

// A belvedere on a roof: a small open lantern of four piers under a copper cap.
function belvedere(B, x, y, z, S) {
  const h = 3.2, r = 1.6;
  B.box(x - r - 0.2, y, z - r - 0.2, x + r + 0.2, y + 1.6, z + r + 0.2, "trim");
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * r - 0.25, y + 1.6, z + dz * r - 0.25, x + dx * r + 0.25, y + 1.6 + h, z + dz * r + 0.25, "trim");
  for (const dz of [-1, 1]) railing(new Frame(B, x - r, z + dz * r, 1, 0, 0, 1), 0.25, 2 * r - 0.25, y + 1.6, 0, 1.0, S, false);
  B.box(x - r - 0.35, y + 1.6 + h, z - r - 0.35, x + r + 0.35, y + 1.9 + h, z + r + 0.35, "trim");
  dome(B, x, y + 1.9 + h - 2.45, z, r + 0.1, S);
}
// A townsperson, 1.6-1.8 m: robe or tunic and legs, arms, a head, hair or a hood.
function person(B, x, y, z, R) {
  if (GAME) return;
  const h = 1.6 + R() * 0.2, s = h / 1.75, tr = R(), robe = R() < 0.5 ? "robe" : "robe2", long = R() < 0.55, a = R() < 0.5;
  const b = (x0, y0, z0, x1, y1, z1, m, t) => a ? B.box(x + x0 * s, y + y0 * s, z + z0 * s, x + x1 * s, y + y1 * s, z + z1 * s, m, t) : B.box(x + z0 * s, y + y0 * s, z + x0 * s, x + z1 * s, y + y1 * s, z + x1 * s, m, t);
  if (long) b(-0.2, 0, -0.14, 0.2, 0.95, 0.14, robe, tr); else { b(-0.17, 0, -0.08, -0.03, 0.85, 0.08, "robe", 1 - tr); b(0.03, 0, -0.08, 0.17, 0.85, 0.08, "robe", 1 - tr); }
  b(-0.21, 0.85, -0.12, 0.21, 1.45, 0.12, robe, tr); b(-0.23, 1.33, -0.13, 0.23, 1.45, 0.13, robe, tr);
  b(-0.3, 0.8, -0.06, -0.21, 1.42, 0.06, robe, tr); b(0.21, 0.8, -0.06, 0.3, 1.42, 0.06, robe, tr);
  b(-0.3, 0.72, -0.05, -0.22, 0.82, 0.05, "skin", tr); b(0.22, 0.72, -0.05, 0.3, 0.82, 0.05, "skin", tr);
  b(-0.05, 1.45, -0.05, 0.05, 1.52, 0.05, "skin", tr); b(-0.1, 1.52, -0.11, 0.1, 1.75, 0.1, "skin", tr);
  if (R() < 0.4) b(-0.12, 1.5, -0.13, 0.12, 1.8, 0.07, robe, tr); else b(-0.11, 1.68, -0.12, 0.11, 1.77, 0.11, "hair", R());
  if (R() < 0.3) b(0.3, 0.5, -0.12, 0.5, 0.78, 0.12, "pot", R());
}
function lampPost(B, x, y, z) {
  B.box(x - 0.18, y, z - 0.18, x + 0.18, y + 0.5, z + 0.18, "iron");
  B.box(x - 0.06, y + 0.5, z - 0.06, x + 0.06, y + 3.6, z + 0.06, "iron");
  for (const [dx, dz] of [[1, 0], [-1, 0]]) { B.box(Math.min(x, x + dx * 0.55), y + 3.5, z - 0.03, Math.max(x, x + dx * 0.55), y + 3.56, z + 0.03, "iron"); const lx = x + dx * 0.55; B.box(lx - 0.13, y + 3.05, z - 0.13, lx + 0.13, y + 3.45, z + 0.13, "lamp"); B.box(lx - 0.17, y + 3.45, z - 0.17, lx + 0.17, y + 3.52, z + 0.17, "iron"); B.box(lx - 0.05, y + 3.52, z - 0.05, lx + 0.05, y + 3.62, z + 0.05, "iron"); B.lights.push([lx, y + 3.25, z]); }
  B.box(x - 0.08, y + 3.6, z - 0.08, x + 0.08, y + 3.75, z + 0.08, "gold");
}
function tree(B, x, y, z, R) {
  B.box(x - 0.9, y - 0.01, z - 0.9, x + 0.9, y + 0.02, z + 0.9, "iron");
  B.box(x - 0.22, y, z - 0.22, x + 0.22, y + 4.2, z + 0.22, "trunk");
  for (const [dx, dz] of [[1, 0.4], [-0.8, 0.5], [0.2, -1]]) for (let s = 0; s < 6; s++) B.box(x + dx * s * 0.25 - 0.12, y + 3.6 + s * 0.35, z + dz * s * 0.25 - 0.12, x + dx * s * 0.25 + 0.12, y + 4.0 + s * 0.35, z + dz * s * 0.25 + 0.12, "trunk");
  const cs = GAME ? 0.76 : 0.38, rx = 3.4, ry = 2.6, cy = y + 6.4;
  for (let a = -rx; a < rx; a += cs) for (let b = -ry; b < ry; b += cs) for (let c = -rx; c < rx; c += cs) {
    const d = (a / rx) ** 2 + (b / ry) ** 2 + (c / rx) ** 2; if (d > 1) continue; if (d < 0.55 && R() < 0.85) continue; if (R() < 0.35) continue;
    const j = (R() - 0.5) * 0.12; B.box(x + a + j, cy + b + j, z + c - j, x + a + cs + j, cy + b + cs + j, z + c + cs - j, "leaf", R());
  }
}
function boat(B, x, y, z, L, R, S) {
  const F = new Frame(B, x - L / 2, z, 1, 0, 0, 1);
  for (let s = 0; s < 4; s++) { const inset = (3 - s) * 0.18; F.box(inset * 2, L - inset * 2, y - 0.3 + s * 0.18, y - 0.12 + s * 0.18, -0.7 + inset * 0.3, 0.7 - inset * 0.3, "boat"); }
  F.box(0.3, L - 0.3, y + 0.1, y + 0.36, -0.6, -0.5, "boat"); F.box(0.3, L - 0.3, y + 0.1, y + 0.36, 0.5, 0.6, "boat");
  F.box(0.4, L - 0.4, y + 0.05, y + 0.12, -0.5, 0.5, "shore");
  for (let u = 1.2; u < L - 1; u += 1.3) F.box(u, u + 0.25, y + 0.12, y + 0.32, -0.5, 0.5, "boat");
  F.box(L - 0.9, L - 0.1, y + 0.36, y + 0.9, -0.15, 0.15, "boat");
  if (R() < 0.6) { F.box(1.4, 3.4, y + 0.36, y + 0.7, -0.4, 0.4, "cloth"); }
  F.box(0.1, 0.14, y + 0.36, y + 1.8, -0.02, 0.02, "iron"); F.box(0.02, 0.22, y + 1.6, y + 1.85, -0.1, 0.1, "lamp");
}
function bridge(B, cx, S, R) {
  const hw = 4.2, Z = CANAL + 1.2, old = S.old;
  const deck = (z) => 1.25 * (1 - (z / (Z + 1.2)) ** 2);
  for (let z = -Z - 1.2; z < Z + 1.2; z += 0.25) {
    const y = Math.round(deck(z + 0.125) / 0.05) * 0.05 + 0.18, intr = WATER_Y + 0.2 + 2.6 * Math.sqrt(Math.max(0, 1 - ((z + 0.125) / (CANAL + 0.3)) ** 2));
    const bot = Math.abs(z + 0.125) < CANAL + 0.3 ? intr : -0.2;
    B.box(cx - hw, bot, z, cx + hw, y - 0.12, z + 0.25, "bridge");
    B.box(cx - hw + 0.5, y - 0.12, z, cx + hw - 0.5, y, z + 0.25, "setts");
    for (const s of [-1, 1]) { B.box(cx + s * hw - (s > 0 ? 0.5 : 0), y - 0.12, z, cx + s * hw + (s < 0 ? 0.5 : 0), y + 0.06, z + 0.25, "flags"); }
    // voussoirs on the faces
    if (Math.abs(z + 0.125) < CANAL + 0.3) for (const s of [-1, 1]) B.box(cx + s * hw, bot - 0.02, z, cx + s * (hw + 0.08), bot + 0.75, z + 0.25, "trim", Math.round(z * 2) % 2 ? 0.3 : 0.7);
    // balustrade: a plinth, balusters, a rail that follow the hump
    for (const s of [-1, 1]) {
      const bx = cx + s * (hw - 0.2);
      if (old) { B.box(bx - 0.25, y + 0.06, z, bx + 0.25, y + 0.95, z + 0.25, "bridge", 0.4); B.box(bx - 0.3, y + 0.95, z, bx + 0.3, y + 1.08, z + 0.25, "trim"); continue; }
      B.box(bx - 0.22, y + 0.06, z, bx + 0.22, y + 0.25, z + 0.25, "trim");
      B.box(bx - 0.08, y + 0.25, z + 0.06, bx + 0.08, y + 0.95, z + 0.19, "trim");
      B.box(bx - 0.13, y + 0.45, z + 0.04, bx + 0.13, y + 0.62, z + 0.21, "trim");
      B.box(bx - 0.25, y + 0.95, z, bx + 0.25, y + 1.1, z + 0.25, "trim");
    }
  }
  // the canal's piers at the springing, with cutwaters
  for (const s of [-1, 1]) for (const sx of [-1, 1]) { const z = s * (CANAL - 0.2); B.box(cx + sx * hw - 0.5, WATER_Y - 0.5, z - 0.6, cx + sx * hw + 0.5, 0.4, z + 0.6, "bridge"); }
  // lamp posts on the four corners, and a bronze statue at the crown
  for (const s of [-1, 1]) for (const sx of [-1, 1]) { const z = s * (Z - 0.3), y = deck(z) + 0.18; B.box(cx + sx * (hw - 0.2) - 0.3, y, z - 0.3, cx + sx * (hw - 0.2) + 0.3, y + 1.3, z + 0.3, "trim"); if (S.old) brazier(B, cx + sx * (hw - 0.2), y + 1.3 - 0.9 + 0.0, z); else lampPost(B, cx + sx * (hw - 0.2), y + 1.3, z); }
  figure(B, cx + hw - 0.2, deck(0) + 1.3, 0, "bronze", 1.15, S, R);
  B.box(cx + hw - 0.55, deck(0) + 0.18, -0.35, cx + hw + 0.15, deck(0) + 1.3, 0.35, "trim");
}
// A robed figure in boxes, holding a jar or a lamp: a statue.
function figure(B, x, y, z, mat, s, S, R, pour) {
  if (GAME) { // (Clash) a site: tools/tower-statues.py carves a human statue here, facing +z
    B.statues.push([x, y, z, pour ? "fountain" : s > 3 ? "colossus" : mat === "bronze" ? "bronze" : "marble", s, 0, 0, pour || 0]); // (its jar's stream too)
    return;
  }
  const b = (x0, y0, z0, x1, y1, z1) => B.box(x + x0 * s, y + y0 * s, z + z0 * s, x + x1 * s, y + y1 * s, z + z1 * s, mat);
  b(-0.34, 0, -0.3, 0.34, 0.15, 0.3);
  for (let k = 0; k < 8; k++) { const r = 0.3 - k * 0.012; b(-r, 0.15 + k * 0.14, -r * 0.8, r, 0.29 + k * 0.14, r * 0.8); }
  b(-0.24, 1.27, -0.17, 0.24, 1.42, 0.17); b(-0.27, 1.42, -0.15, 0.27, 1.5, 0.15);
  b(-0.08, 1.5, -0.08, 0.08, 1.56, 0.08); b(-0.12, 1.56, -0.12, 0.12, 1.84, 0.13); b(-0.14, 1.62, -0.15, 0.14, 1.9, 0.08); // veiled head
  b(-0.32, 0.9, -0.1, -0.22, 1.45, 0.1); b(0.22, 0.9, -0.1, 0.32, 1.45, 0.1);
  b(-0.3, 0.92, 0.05, 0.3, 1.02, 0.3); // forearms forward
  b(-0.16, 0.98, 0.22, 0.16, 1.3, 0.48); b(-0.1, 1.3, 0.28, 0.1, 1.38, 0.42); // the jar
  if (pour) { B.box(x - 0.05 * s, pour, z + 0.4 * s, x + 0.05 * s, y + 1.0 * s, z + 0.5 * s, "stream"); }
}
function fountain(B, cx, y, cz, S, R) {
  const disc = (r0, r1, y0, y1, mat) => { for (let z = -r1; z < r1; z += 0.2) { const zz = z + 0.1, o = Math.sqrt(Math.max(0, r1 * r1 - zz * zz)), i = Math.abs(zz) < r0 ? Math.sqrt(r0 * r0 - zz * zz) : 0; if (i > 0) { B.box(cx - o, y0, cz + z, cx - i, y1, cz + z + 0.2, mat); B.box(cx + i, y0, cz + z, cx + o, y1, cz + z + 0.2, mat); } else B.box(cx - o, y0, cz + z, cx + o, y1, cz + z + 0.2, mat); } };
  disc(5.6, 6.2, y, y + 0.16, "trim");
  disc(4.9, 5.4, y, y + 0.75, S.civicMat === "bands" ? "marble" : "stone");
  disc(4.8, 5.5, y + 0.75, y + 0.88, "trim");
  disc(0, 4.9, y - 0.4, y + 0.1, "dark");
  B.water.push({ cx, cz, r: 4.9, y: y + 0.5, round: 1 });
  disc(0, 0.7, y, y + 1.6, "trim");
  disc(0.45, 1.7, y + 1.6, y + 1.9, "trim"); disc(0, 0.5, y + 1.6, y + 1.75, "trim");
  disc(0, 0.38, y + 1.9, y + 2.8, "trim");
  B.water.push({ cx, cz, r: 1.45, y: y + 1.8, round: 1 });
  // four bronze beasts spouting into the basin and a figure on top
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const bx = cx + dx * 4.9, bz = cz + dz * 4.9; B.box(bx - 0.25, y + 0.88, bz - 0.25, bx + 0.25, y + 1.3, bz + 0.25, "bronze");
    B.box(bx - dx * 0.4 - 0.12, y + 1.1, bz - dz * 0.4 - 0.12, bx + 0.12 - dx * 0.0, y + 1.25, bz + 0.12, "bronze");
    for (let k = 0; k < 8; k++) { const t = k / 8, px = bx - dx * (0.4 + t * 1.2), pz = bz - dz * (0.4 + t * 1.2), py = y + 1.15 - t * t * 0.65; B.box(px - 0.04, py - 0.05, pz - 0.04, px + 0.04, py + 0.04, pz + 0.04, "stream"); }
  }
  figure(B, cx, y + 2.8, cz, "bronze", 1.25, S, R, y + 1.85);
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; B.box(cx + Math.cos(a) * 1.5 - 0.04, y + 0.5, cz + Math.sin(a) * 1.5 - 0.04, cx + Math.cos(a) * 1.55 + 0.04, y + 1.85, cz + Math.sin(a) * 1.55 + 0.04, "stream"); }
}
function clock(B, x, y, z, S, small) {
  const r = small ? 0.9 : 1.4, g = S.gild === "iron" ? "trim" : S.gild;
  for (let a = -r; a < r; a += 0.1) { const h = Math.sqrt(r * r - (a + 0.05) ** 2); B.box(x + a, y - h, z - 0.06, x + a + 0.1, y + h, z, "marble"); }
  for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; B.box(x + Math.cos(a) * r * 0.82 - 0.06, y + Math.sin(a) * r * 0.82 - 0.06, z - 0.12, x + Math.cos(a) * r * 0.82 + 0.06, y + Math.sin(a) * r * 0.82 + 0.06, z - 0.06, g); }
  B.box(x - 0.04, y - 0.04, z - 0.15, x + 0.04, y + r * 0.7, z - 0.1, "iron"); B.box(x - 0.04, y - 0.04, z - 0.17, x + r * 0.5, y + 0.04, z - 0.12, "iron");
  for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; B.box(x + Math.cos(a) * (r + 0.05) - 0.07, y + Math.sin(a) * (r + 0.05) - 0.07, z - 0.1, x + Math.cos(a) * (r + 0.05) + 0.07, y + Math.sin(a) * (r + 0.05) + 0.07, z + 0.02, g); }
}
function gate(B, x, y, z, W, H, S) {
  const F = new Frame(B, x - W / 2, z, 1, 0, 0, 1);
  const o = { u0: 0, u1: W, v0: 0, v1: H, arch: "round" };
  for (let u = 0.08; u < W; u += 0.14) { let vt = 0; for (let v = 0; v < H; v += 0.025) if (inOpen(o, u, v)) vt = v; F.box(u - 0.016, u + 0.016, 0, vt, -0.02, 0.02, "iron"); if (vt < springOf(o)) F.box(u - 0.04, u + 0.04, vt - 0.12, vt, -0.04, 0.04, S.gild); }
  for (const v of [0.2, 1.1, 2.4]) F.box(0, W, v, v + 0.05, -0.03, 0.03, "iron");
  const cu = W / 2;
  for (let k = 0; k < 14; k++) { const a = Math.PI * 2 * k / 14, u = cu + Math.cos(a) * 0.4, v = 1.75 + Math.sin(a) * 0.4; F.box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, -0.03, 0.03, "iron"); }
  F.box(cu - 0.12, cu + 0.12, 1.63, 1.87, -0.04, 0.04, S.gild);
}
// A court behind a stone wall and an iron gate, overthrow and lamp.
function courtGate(B, x0, z, S, R) {
  // find no house: the plots left 1.6 m gaps sometimes; we just set a gate pier pair in front of a plain wall at x0..x0+?
}
function aqueduct(B, x, S, R, ring) {
  const m = S.aqMat, hw = ring ? 1.9 : 1.4;
  const piers = [];
  if (ring) for (let z = -74.5; z <= 260; z += 10.5) piers.push(z); else for (let z = -76; z <= 64; z += 9.5) piers.push(z);
  // over the canal: piers sit on the quays
  const zs = piers.map((z) => (Math.abs(z) < CANAL + 2 ? Math.sign(z || 1) * (CANAL + 2.3) : z));
  const uniq = [...new Set(zs.map((z) => Math.round(z * 10) / 10))].sort((a, b) => a - b);
  const Y1 = ring ? 25 : 15.5, Y2 = ring ? 34 : 22, Y3 = ring ? 37.6 : 25.4;
  for (const z of uniq) { const base = Math.abs(z) < CANAL + 3 ? -0.2 : 0; B.box(x - hw - 0.3, base, z - 1.6, x + hw + 0.3, 1.2, z + 1.6, m === "brick" ? "stone" : m); B.box(x - hw, 1.2, z - 1.3, x + hw, Y1, z + 1.3, m); for (const y of [6.5, Y1 - 1.0]) B.box(x - hw - 0.12, y, z - 1.42, x + hw + 0.12, y + 0.3, z + 1.42, "trim"); }
  for (let i = 0; i + 1 < uniq.length; i++) {
    const a = uniq[i] + 1.3, b = uniq[i + 1] - 1.3, r = (b - a) / 2, c = (a + b) / 2, spring = Y1 - 0.6 - r;
    for (let z = a; z < b; z += 0.25) { const dz = z + 0.125 - c; const yb = spring + Math.sqrt(Math.max(0, r * r - dz * dz)); B.box(x - hw, yb, z, x + hw, Y1 + 0.5, z + 0.25, m); B.box(x - hw - 0.06, yb - 0.02, z, x + hw + 0.06, yb + 0.45, z + 0.25, "trim", (Math.round(z * 4) % 2) ? 0.3 : 0.7); }
  }
  B.box(x - hw - 0.25, Y1 + 0.5, uniq[0] - 1.6, x + hw + 0.25, Y1 + 0.85, uniq[uniq.length - 1] + 1.6, "trim");
  // the upper tier: small arches, then the water channel under its slabs
  for (let z = uniq[0] - 1.3; z < uniq[uniq.length - 1] + 1.3; z += 0.25) {
    const ph = ((z - uniq[0] + 1.3) % 4.75 + 4.75) % 4.75, open = ph > 0.9 && ph < 4.75 - 0.0;
    const c = 0.9 + (4.75 - 0.9) / 2, r = (4.75 - 0.9) / 2, dz = ph + 0.125 - c;
    const yb = open ? Y1 + 0.85 + 2.4 + Math.sqrt(Math.max(0, r * r - dz * dz)) : Y1 + 0.85;
    B.box(x - hw + 0.2, yb, z, x + hw - 0.2, Y2, z + 0.25, m);
  }
  B.box(x - hw - 0.15, Y2, uniq[0] - 1.6, x + hw + 0.15, Y2 + 0.3, uniq[uniq.length - 1] + 1.6, "trim");
  B.box(x - hw + 0.1, Y2 + 0.3, uniq[0] - 1.6, x - hw + 0.6, Y3, uniq[uniq.length - 1] + 1.6, m);
  B.box(x + hw - 0.6, Y2 + 0.3, uniq[0] - 1.6, x + hw - 0.1, Y3, uniq[uniq.length - 1] + 1.6, m);
  for (let z = uniq[0] - 1.6; z < uniq[uniq.length - 1] + 1.6; z += 1.2) B.box(x - hw, Y3, z, x + hw, Y3 + 0.22, z + 1.12, "trim", R());
  // it runs on toward the Tower, on and on
  if (ring) B.box(x - hw, Y1 - 3, -100, x + hw, Y3, uniq[0] - 1.3, m);
  else { for (let z = uniq[0] - 1.6; z > -400; z -= 9.5) { B.box(x - hw, 0, z - 1.3, x + hw, Y3, z - 1.3 + 2.6 - 0.001, m); B.box(x - hw, Y1 - 2, z - 9.5, x + hw, Y3, z - 1.3, m); }
  B.box(x - hw, Y1 - 2, uniq[uniq.length - 1] + 1.3, x + hw, Y3, 140, m); }
  if (S.secret) { // a leak: water weeping down the middle pier over the canal, stains
    for (let k = 0; k < 6; k++) { const z = CANAL + 2.3 + (R() - 0.5) * 1.6; B.box(x - hw - 0.03, 2 + R() * 4, z - 0.1, x - hw + 0.01, Y1, z + 0.1, "grime"); }
    B.box(x - hw - 0.08, WATER_Y + 0.0, CANAL + 1.0, x - hw - 0.03, Y1 - 1, CANAL + 1.08, "stream");
  }
}
function farCity(B, R, S) {
  const put = (x, z, W, D, H, along) => {
    B.box(x, 0, z, x + W, H, z + D, "far", R());
    let a = x - 0.4, b = x + W + 0.4, c = z - 0.4, d = z + D + 0.4, y = H;
    for (let s = 0; s < 40; s++) { if (along ? d - c < 0.9 : b - a < 0.9) break; B.box(a, y, c, b, y + 0.45, d, "farroof", R()); if (along) { c += 0.9; d -= 0.9; } else { a += 0.9; b -= 0.9; } y += 0.36; }
    if (R() < 0.03 + (S.towers || 0) * 0.35) { B.box(x + W / 2 - 2, H, z + D / 2 - 2, x + W / 2 + 2, H + 14, z + D / 2 + 2, "far", 0.6); B.box(x + W / 2 - 2.4, H + 14, z + D / 2 - 2.4, x + W / 2 + 2.4, H + 15, z + D / 2 + 2.4, "farroof"); }
  };
  // south of the canal, toward the Tower
  for (let z = -26; z > -360; z -= 16) {
    const span = 120 + (-z) * 0.9;
    for (let x = -span; x < span; ) { const W = 7 + R() * 6; if (x + W > -51 && x < -36) { x += W; continue; } if (R() > 0.1) put(x, z - 13, W - 0.3, 12, 10 + R() * 9 + (z < -200 ? 4 : 0), R() < 0.5); x += W; }
    if (R() < 0.35) dome(B, (R() - 0.5) * span * 1.4, 18, z - 7, 4 + R() * 3, S);
  }
  // both ways along the canal
  for (const sz of [1, -1]) for (let x = -260; x < 260; ) { const W = 7 + R() * 4; if (Math.abs(x) < 80) { x = 80; continue; } const z = sz > 0 ? CANAL + 13 : -CANAL - 0.9 - 13; put(x, z, W - 0.2, 13, 12 + R() * 6, R() < 0.5); x += W; }
  // north: behind the front row
  for (let z = 34; z < 140; z += 15) for (let x = -200; x < 200; ) { const W = 7 + R() * 6; if ((x + W > -51 && x < -36) || (x + W > -30 && x < 30 && z < 76)) { x += W; continue; } if (R() > 0.1) put(x, z, W - 0.3, 12, 11 + R() * 8, R() < 0.5); x += W; }
  // the city wall beyond, with towers
  B.box(-260, 0, 150, 260, 18, 156, "aqstone");
  for (let x = -250; x < 260; x += 40) B.box(x - 5, 0, 147, x + 5, 26, 159, "aqstone");
}
// The city wrapped round the moat: houses on rings outside it, a thin ring inside, the quarter and the aqueduct lane left clear.
// (Clash) The far city's facades and skyline, for the game only
// (tools/root-city/vendor.py splices this file into the copy of city.js;
// build(..., { game: true })).
//
// The diorama's ring city round the moat is a plaster box and a roof slab a
// house: fine under its own fog, bare from the canal bridge in the game.
// Here each of those houses gets a facade on the sides that face the hub
// (the Canal Quarter): a plinth, an arcade or doors on the street, a string
// course a floor, windows with sills and hoods (their glass lit by night:
// tools/tower-city.mjs lights two in five), balconies on the piano nobile, a
// cornice, a hipped roof in steps, and now and then a roof terrace, a
// cupola or a tower house rising from it. Detail falls off with distance
// from the hub (the far chunks are drawn coarse anyway: game/client/lod.js):
// within RICH m every piece, within MID m windows, courses and cornices,
// beyond only windows, so the skyline still lights up at night.
//
// Over the houses stand the skyline's landmarks, set on the sight lines out
// of the hub (west under the aqueduct, east along the canal, north over the
// Hall and up the aqueduct's lane): domed churches on drums ringed with
// windows, campaniles with belfries lit by night, and palaces with long
// loggias. Domes go through dome(), so the statues thread's angels land on
// them (B.statues); spires and campanile caps push their own angel sites.

// windows and lanterns lit by night whatever the hour's draw (the plan's `lit`:
// dark glass by day, glowing by night), a name of the game's own
NAMES.push("nightlit"); MAT.nightlit = NAMES.length - 1;
const SKY_HUB = [0, 15]; // the hub's middle (the piazza), diorama metres
const SKY_RICH = 190, SKY_MID = 280;

function skyRng(x, z) { return rng(((Math.floor(x * 7.31) * 73856093) ^ (Math.floor(z * 5.17) * 19349663)) >>> 0); }
function skyStatue(B, x, y, z, kind, s) { (B.statues = B.statues || []).push([x, y, z, kind, s]); }
// a disc in rows a quarter of its radius deep (seen from afar: few boxes)
function skyDisc(B, cx, cz, r, y0, y1, mat) {
  const n = Math.max(2, Math.round(r / 1.1)), st = 2 * r / n;
  for (let i = 0; i < n; i++) { const zz = -r + st * (i + 0.5), o = Math.sqrt(Math.max(0, r * r - zz * zz)) + st * 0.15; B.box(cx - o, y0, cz + zz - st / 2, cx + o, y1, cz + zz + st / 2, mat); }
}
// a dome for the far skyline: a few rings of copper in coarse rows, a lantern lit by night, an angel on it
function skyDome(B, cx, y, cz, r, angel) {
  const n = Math.max(4, Math.min(7, Math.round(r / 1.4)));
  for (let k = 0; k < n; k++) { const a0 = (k / n) * Math.PI / 2, a1 = ((k + 1) / n) * Math.PI / 2; skyDisc(B, cx, cz, r * Math.cos(a0), y + r * Math.sin(a0), y + r * Math.sin(a1), "copperA"); }
  const top = y + r, lr = Math.max(0.7, r * 0.2);
  skyDisc(B, cx, cz, lr, top - 0.2, top + 1.6, "trim"); B.box(cx - lr - 0.05, top + 0.2, cz - lr * 0.55, cx + lr + 0.05, top + 1.4, cz + lr * 0.55, "nightlit"); B.box(cx - lr * 0.55, top + 0.2, cz - lr - 0.05, cx + lr * 0.55, top + 1.4, cz + lr + 0.05, "nightlit");
  skyDisc(B, cx, cz, lr * 1.2, top + 1.6, top + 1.9, "copperA"); skyDisc(B, cx, cz, lr * 0.6, top + 1.9, top + 2.6, "copperA");
  B.box(cx - 0.1, top + 2.6, cz - 0.1, cx + 0.1, top + 3.0, cz + 0.1, "gold");
  if (angel) skyStatue(B, cx, top + 3.0, cz, "angel", Math.min(1.6, 0.5 + r / 10));
  return top + 3.0;
}

// the landmarks: [kind, x, z, size, height]
const SKY_MARKS = [
  // west: past the aqueduct, along the canal and the moat's bend
  ["campanile", -92, 14, 5.2, 44], ["church", -150, 24, 9, 0], ["palace", -122, 52, 30, 0], ["church", -215, -8, 11, 0], ["campanile", -262, 44, 6, 52], ["church", -300, -70, 8, 0],
  // east: along the canal past the quarter's gate
  ["church", 116, 14, 8.5, 0], ["campanile", 152, 34, 5.5, 46], ["palace", 128, 60, 28, 0], ["church", 222, 6, 12, 0], ["campanile", 286, -22, 6, 50], ["church", 300, -90, 9, 0],
  // north: over the Hall and up the aqueduct's lane
  ["campanile", -14, 104, 5, 40], ["church", 42, 124, 9.5, 0], ["palace", -78, 120, 30, 0], ["church", -2, 214, 14, 0], ["campanile", 92, 168, 5.5, 46], ["church", -82, 196, 10, 0],
  ["campanile", -58, 262, 6, 50], ["church", 120, 250, 10, 0], ["campanile", 52, 300, 5.5, 44], ["church", -170, 150, 9, 0], ["campanile", 186, 120, 5.5, 44],
  // south-east and south-west, seen over the Tower Road's flanks
  // (the Tower widened, 2026-12-20: these four moved out past the wider moat)
  ["church", 234, -190, 10, 0], ["church", -234, -170, 10, 0], ["campanile", 200, -268, 5.5, 46], ["campanile", -210, -272, 5.5, 46],
];
// and more about the rings: every 60-odd m round each, a church, a campanile or a palace
{ const R = rng(4242), TZ0 = TZ, free = (x, z, r) => !(x + r > -72 && x - r < 72 && z + r > -33 && z - r < 84) && !(Math.abs(x + 36) < 16 + r && z > TZ0) && !(Math.abs(x) < 18 + r && z < 6 && z > TZ0)
    && octHalf(MOAT + 28 + r, z - TZ0) < Math.abs(x) - 0.01 && Math.abs(x) < 470 - r && Math.abs(z - TZ0) < 470 - r && SKY_MARKS.every((m) => Math.hypot(m[1] - x, m[2] - z) > m[3] * 0.7 + r + 14);
  for (const [rad, step] of [[175, 52], [235, 58], [300, 64], [370, 72], [440, 80]]) {
    const n = Math.floor(2 * Math.PI * rad / step);
    for (let k = 0; k < n; k++) {
      const a = (k + R() * 0.6) / n * Math.PI * 2, rr = rad + (R() - 0.5) * 24, x = Math.cos(a) * rr, z = TZ0 + Math.sin(a) * rr, t = R();
      const m = t < 0.42 ? ["church", x, z, 8 + R() * 5, 0] : t < 0.8 ? ["campanile", x, z, 4.8 + R() * 1.4, 38 + R() * 16] : t < 0.9 ? ["palace", x, z, 24 + R() * 10, 0] : ["church", x, z, 14 + R() * 4, 0];
      if (free(x, z, m[3] * 0.8)) SKY_MARKS.push(m);
    }
  }
}
function skyReserved(x0, z0, x1, z1) {
  for (const [, mx, mz, s] of SKY_MARKS) { const r = s * 0.5 + 6; if (x1 > mx - r && x0 < mx + r && z1 > mz - r && z0 < mz + r) return true; }
  return false;
}

// a facade on side F (u along, v up, w out) of length L and height H
function skyFacade(F, L, H, lvl, rr, wall, S) {
  const gh = 5.0, fh = 3.8, nf = Math.max(1, Math.floor((H - gh) / fh) + 1);
  const bays = Math.max(1, Math.floor((L - 0.8) / 2.6)), bw = (L - 0.8) / bays, u0 = 0.4;
  const hood = rr() < 0.5 ? "trim" : "stone";
  if (lvl >= 2) F.box(0, L, 0, 0.7, 0, 0.16, "stone", 0.4); // plinth
  // the ground floor: an arcade of round arches, or doors and shop openings
  if (lvl >= 2) {
    const arc = rr() < 0.45;
    for (let i = 0; i < bays; i++) {
      const c = u0 + bw * (i + 0.5);
      if (arc) { const hw = Math.min(bw * 0.36, 1.3), top = 3.9;
        F.box(c - hw, c + hw, 0.7, top - hw * 0.6, 0, 0.03, "dark"); F.box(c - hw * 0.7, c + hw * 0.7, top - hw * 0.6, top, 0, 0.03, "dark");
        F.box(c - hw - 0.18, c + hw + 0.18, top, top + 0.3, 0, 0.12, "trim"); }
      else if (i % 2 === 0 || rr() < 0.3) { const hw = Math.min(bw * 0.3, 0.9), top = 2.9 + rr() * 0.6;
        F.box(c - hw, c + hw, 0.7, top, 0, 0.03, i % 2 ? "door" : "dark", rr()); F.box(c - hw - 0.15, c + hw + 0.15, top, top + 0.28, 0, 0.12, hood); }
      else { const hw = Math.min(bw * 0.3, 0.7); F.box(c - hw, c + hw, 1.6, 3.2, 0, 0.02, "glass"); F.box(c - hw - 0.1, c + hw + 0.1, 1.5, 1.6, 0, 0.1, "trim"); }
    }
  }
  // the upper floors: a string course each, windows, the piano nobile's balconies
  const tall = rr() < 0.5, twin = rr() < 0.25, balc = lvl >= 2 && rr() < 0.6, longBalc = balc && rr() < 0.35;
  for (let f = 1; f < nf; f++) {
    const y = gh + (f - 1) * fh;
    if (y + 2.6 > H - 0.8) break;
    if (lvl >= 1) F.box(0, L, y - 0.22, y, 0, 0.12, "trim", 0.5);
    const wh = f === 1 && tall ? 2.6 : 2.1, wy = y + 0.6;
    for (let i = 0; i < bays; i++) {
      const c = u0 + bw * (i + 0.5), hw = Math.min(bw * 0.27, 0.65);
      if (twin && lvl >= 1) { F.box(c - hw, c - 0.06, wy, wy + wh, 0, 0.02, "glass"); F.box(c + 0.06, c + hw, wy, wy + wh, 0, 0.02, "glass"); F.box(c - 0.06, c + 0.06, wy, wy + wh, 0, 0.06, "trim"); }
      else if (lvl >= 1 || rr() < 0.3) F.box(c - hw, c + hw, wy, wy + wh, 0, 0.02, lvl < 2 && rr() < 0.45 ? "nightlit" : "glass");
      if (lvl >= 2) F.box(c - hw - 0.12, c + hw + 0.12, wy - 0.12, wy, 0, 0.1, "trim");
      if (lvl >= 2) { F.box(c - hw - 0.16, c + hw + 0.16, wy + wh, wy + wh + 0.22, 0, 0.12, hood); if (f === 1 && tall) F.box(c - hw * 0.5, c + hw * 0.5, wy + wh + 0.22, wy + wh + 0.42, 0, 0.12, hood); }
      if (f === 1 && balc && !longBalc && (bays < 3 || i % 2 === 1 || i === (bays >> 1))) { // a small balcony: slab, posts, rail
        F.box(c - hw - 0.35, c + hw + 0.35, y + 0.42, y + 0.6, 0, 0.75, "stone"); F.box(c - hw - 0.3, c + hw + 0.3, y + 1.45, y + 1.55, 0.6, 0.72, "iron");
        for (const s of [-1, 1]) F.box(c + s * (hw + 0.3) - 0.04, c + s * (hw + 0.3) + 0.04, y + 0.6, y + 1.45, 0.6, 0.72, "iron"); }
    }
    if (f === 1 && longBalc) { // a balcony along the whole piano nobile
      F.box(0.3, L - 0.3, y + 0.42, y + 0.6, 0, 0.9, "stone"); F.box(0.35, L - 0.35, y + 1.45, y + 1.58, 0.75, 0.88, "trim");
      for (let u = 0.4; u < L - 0.3; u += 1.1) F.box(u, u + 0.16, y + 0.6, y + 1.45, 0.76, 0.86, "trim"); }
  }
  // the cornice: two steps out
  if (lvl >= 1) { F.box(-0.05, L + 0.05, H - 0.45, H - 0.15, 0, 0.18, "trim"); F.box(-0.2, L + 0.2, H - 0.15, H + 0.05, 0, 0.42, "trim"); }
  // pilasters at the corners
  if (lvl >= 2) for (const u of [0, L - 0.45]) F.box(u, u + 0.45, 0.7, H - 0.45, 0, 0.1, wall === "stone" ? "trim" : "stone", 0.5);
}

// a hipped roof in steps over x0..x1, z0..z1 from y
function skyRoof(B, x0, z0, x1, z1, y, along, steps, copper) {
  let a = x0 - 0.45, b = x1 + 0.45, c = z0 - 0.45, d = z1 + 0.45;
  const span = along ? d - c : b - a, st = span / (2 * steps + 1), m = copper ? "copperA" : "roofA";
  for (let s = 0; s < steps; s++) {
    if ((along ? d - c : b - a) < st) break;
    B.box(a, y, c, b, y + st * 0.55, d, m);
    if (along) { c += st; d -= st; } else { a += st; b -= st; }
    a += st * 0.35; b -= st * 0.35; y += st * 0.55;
  }
  B.box(a, y, c, b, y + 0.25, d, m);
  return y + 0.25;
}

// a small cupola: drum of piers, copper cap, a lantern lit by night
function skyCupola(B, x, y, z, r) {
  B.box(x - r - 0.2, y, z - r - 0.2, x + r + 0.2, y + 0.6, z + r + 0.2, "trim");
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * r - 0.3 * (dx > 0), y + 0.6, z + dz * r - 0.3 * (dz > 0), x + dx * r + 0.3 * (dx < 0), y + 2.8, z + dz * r + 0.3 * (dz < 0), "trim");
  B.box(x - r * 0.6, y + 0.8, z - r * 0.6, x + r * 0.6, y + 2.5, z + r * 0.6, "nightlit");
  B.box(x - r - 0.3, y + 2.8, z - r - 0.3, x + r + 0.3, y + 3.1, z + r + 0.3, "trim");
  B.box(x - r * 0.8, y + 3.1, z - r * 0.8, x + r * 0.8, y + 3.7, z + r * 0.8, "copperA");
  B.box(x - r * 0.5, y + 3.7, z - r * 0.5, x + r * 0.5, y + 4.2, z + r * 0.5, "copperA");
  B.box(x - 0.15, y + 4.2, z - 0.15, x + 0.15, y + 4.6, z + 0.15, "gold");
  return y + 4.6;
}

// the sides of a box x0..x1, z0..z1 that face the hub, as facade frames
function skySides(B, x0, z0, x1, z1) {
  const out = [];
  if (SKY_HUB[1] < z0) out.push([new Frame(B, x0, z0, 1, 0, 0, -1), x1 - x0]); // facing -z
  if (SKY_HUB[1] > z1) out.push([new Frame(B, x1, z1, -1, 0, 0, 1), x1 - x0]); // facing +z
  if (SKY_HUB[0] < x0) out.push([new Frame(B, x0, z1, 0, -1, -1, 0), z1 - z0]); // facing -x
  if (SKY_HUB[0] > x1) out.push([new Frame(B, x1, z0, 0, 1, 1, 0), z1 - z0]); // facing +x
  return out;
}

// one of the ring city's houses (ringCity's put, in the game)
function skyHouse(B, S, x, z, W, D, H, along) {
  if (skyReserved(x, z, x + W, z + D)) return;
  const rr = skyRng(x, z), cx = x + W / 2, cz = z + D / 2, dist = Math.hypot(cx - SKY_HUB[0], cz - SKY_HUB[1]);
  // the full facade only where it's seen whole: the first rows round the moat, the aqueduct's lane, the quarter's edges
  const front = Math.hypot(cx, cz - TZ) < 176 + MOAT - 130 || Math.abs(cx + 36) < 26 || (Math.abs(cx) < 80 && cz > -40 && cz < 92);
  const lvl = dist < SKY_RICH && front ? 2 : dist < SKY_MID ? 1 : 0;
  const walls = ["far", "far", "wall", "wall2", "brick", "stone", "bands", "far", "wall2", "marble"];
  const wall = walls[Math.floor(rr() * walls.length)];
  H = Math.max(9, H + (rr() < 0.3 ? 3.8 : 0));
  B.box(x, 0, z, x + W, H, z + D, wall, rr());
  const sides = skySides(B, x, z, x + W, z + D);
  if (lvl === 1) sides.sort((p, q) => q[1] - p[1]).length = Math.min(1, sides.length); // further: the broader side only
  if (lvl === 0) sides.sort((p, q) => q[1] - p[1]).length = Math.min(1, sides.length); // far off: a few windows on the broader side
  for (const [F, L] of sides) skyFacade(F, L, H, lvl, rr, wall, S);
  const r = rr();
  if (r < 0.1 && lvl >= 1) { // a tower house rising from the roof
    const tw = Math.min(W, D) * 0.55, tx = x + (rr() < 0.5 ? 0.3 : W - tw - 0.3), tz = z + (D - tw) / 2, th = 7 + rr() * 9;
    skyRoof(B, x, z, x + W, z + D, H, along, 2, false);
    B.box(tx, H, tz, tx + tw, H + th, tz + tw, wall === "far" ? "stone" : wall, rr());
    for (const [F, L] of skySides(B, tx, tz, tx + tw, tz + tw)) { for (let y = H + 2; y < H + th - 2; y += 3.4) F.box(L / 2 - 0.4, L / 2 + 0.4, y, y + 1.6, 0, 0.02, "nightlit"); }
    if (rr() < 0.5) for (let u = 0; u < tw; u += 1.0) for (const [a, b] of [[tz - 0.1, tz + 0.3], [tz + tw - 0.3, tz + tw + 0.1]]) B.box(tx + u, H + th, a, tx + u + 0.6, H + th + 0.9, b, "stone");
    else skyRoof(B, tx, tz, tx + tw, tz + tw, H + th, true, 3, rr() < 0.4);
  } else if (r < 0.28 && lvl >= 1) { // a roof terrace: a balustrade round a flat roof, a pergola or altana
    B.box(x - 0.1, H, z - 0.1, x + W + 0.1, H + 0.15, z + D + 0.1, "trim");
    for (const [F, L] of skySides(B, x, z, x + W, z + D)) { F.box(0, L, H + 0.15, H + 0.55, -0.25, 0, "trim"); F.box(0, L, H + 1.0, H + 1.15, -0.25, 0, "trim"); for (let u = 0.2; u < L - 0.2; u += 1.6) F.box(u, u + 0.3, H + 0.55, H + 1.0, -0.22, -0.03, "trim"); }
    if (rr() < 0.6) { const ax = x + W * 0.25, az = z + D * 0.25; // an altana: a timber deck on posts, cloth over it
      for (const [px, pz] of [[ax, az], [ax + W * 0.5, az], [ax, az + D * 0.5], [ax + W * 0.5, az + D * 0.5]]) B.box(px - 0.1, H, pz - 0.1, px + 0.1, H + 2.6, pz + 0.1, "timber");
      B.box(ax - 0.2, H + 2.6, az - 0.2, ax + W * 0.5 + 0.2, H + 2.75, az + D * 0.5 + 0.2, rr() < 0.5 ? "cloth" : "cloth2", rr()); }
    if (rr() < 0.25) B.lights.push([cx, H + 1.2, cz, 0]);
  } else {
    const top = skyRoof(B, x, z, x + W, z + D, H, along, lvl + 1, false);
    if (lvl >= 1 && rr() < 0.12) skyCupola(B, cx, top - 0.3, cz, 1.1);
    else if (rr() < 0.3) B.box(cx + (rr() - 0.5) * W * 0.5 - 0.35, top - 0.5, cz - 0.35, cx + (rr() - 0.5) * W * 0.5 + 0.35, top + 1.0, cz + 0.35, "brick"); // a chimney
  }
}

// a domed church: a nave with a pedimented front toward the hub, a drum ringed with windows, a dome
function skyChurch(B, S, x, z, s) {
  const rr = skyRng(x, z), W = s * 1.5, D = s * 2.2, H = 14 + s * 0.6, wall = rr() < 0.5 ? "marble" : rr() < 0.5 ? "stone" : "bands";
  const x0 = x - W / 2, z0 = z - D / 2, x1 = x + W / 2, z1 = z + D / 2;
  B.box(x0 - 0.6, 0, z0 - 0.6, x1 + 0.6, 1.2, z1 + 0.6, "stone"); // the podium
  B.box(x0, 1.2, z0, x1, H, z1, wall, rr());
  for (const [F, L] of skySides(B, x0, z0, x1, z1)) {
    F.box(0, L, H - 0.6, H, 0, 0.45, "trim");
    const n = Math.max(3, Math.floor(L / 3.2)), bw = L / n;
    for (let i = 0; i < n; i++) { const c = bw * (i + 0.5);
      F.box(c - 0.32, c + 0.32, 1.2, H - 0.6, 0, 0.22, "trim"); // pilasters
      if (i < n - 1) { const u = c + bw / 2, m = rr() < 0.7 ? "nightlit" : "glass"; F.box(u - 0.55, u + 0.55, 4.5, 9.0, 0, 0.02, m); F.box(u - 0.4, u + 0.4, 9.0, 9.6, 0, 0.02, m); F.box(u - 0.75, u + 0.75, 9.6, 9.9, 0, 0.14, "trim"); } }
    F.box(L / 2 - 1.3, L / 2 + 1.3, 1.2, 5.2, 0, 0.04, "door"); F.box(L / 2 - 1.7, L / 2 + 1.7, 5.2, 5.6, 0, 0.3, "trim");
    // a pediment in steps
    for (let k = 0; k < 8; k++) { const hw = L / 2 + 0.3 - k * (L / 16); if (hw < 0.4) break; F.box(L / 2 - hw, L / 2 + hw, H + k * 0.55, H + (k + 1) * 0.55, 0, 0.3, k === 0 ? "trim" : wall); }
    F.box(L / 2 - 0.9, L / 2 + 0.9, H + 1.2, H + 2.6, 0, 0.34, rr() < 0.5 ? "gold" : "glass");
  }
  const roofTop = skyRoof(B, x0, z0, x1, z1, H, true, 3, false);
  // the drum: a ring of piers with windows between, lit by night
  const r = s * 0.62, dy = roofTop - 0.5, dh = 4.2;
  skyDisc(B, x, z, r + 0.5, dy, dy + 0.8, "trim");
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, a2 = (k + 0.5) / 12 * Math.PI * 2;
    B.box(px - 0.5, dy + 0.8, pz - 0.5, px + 0.5, dy + dh, pz + 0.5, "trim");
    const wx = x + Math.cos(a2) * (r - 0.25), wz = z + Math.sin(a2) * (r - 0.25); B.box(wx - 0.45, dy + 1.5, wz - 0.45, wx + 0.45, dy + dh - 0.6, wz + 0.45, "nightlit"); }
  skyDisc(B, x, z, r - 0.2, dy + 0.8, dy + dh, wall);
  skyDisc(B, x, z, r + 0.4, dy + dh, dy + dh + 0.4, "trim");
  skyDome(B, x, dy + dh + 0.4, z, r, true);
  if (rr() < 0.6) { // a bell turret on the front corner nearest the hub
    const fx = SKY_HUB[0] < x ? x0 + 1.2 : x1 - 1.2, fz = SKY_HUB[1] < z ? z0 + 1.2 : z1 - 1.2;
    B.box(fx - 1.2, H, fz - 1.2, fx + 1.2, H + 7, fz + 1.2, wall); B.box(fx - 0.7, H + 4.5, fz - 1.25, fx + 0.7, H + 6.2, fz + 1.25, "nightlit"); B.box(fx - 1.25, H + 4.5, fz - 0.7, fx + 1.25, H + 6.2, fz + 0.7, "nightlit");
    const t = skyRoof(B, fx - 1.2, fz - 1.2, fx + 1.2, fz + 1.2, H + 7, true, 3, true); skyStatue(B, fx, t, fz, "angel", 0.6);
  }
}

// a campanile: a tall square shaft with string courses, a belfry of arches, a spire with an angel
function skyCampanile(B, S, x, z, s, h) {
  const rr = skyRng(x, z), wall = rr() < 0.5 ? "brick" : rr() < 0.5 ? "stone" : "bands", hw = s / 2, x0 = x - hw, z0 = z - hw, x1 = x + hw, z1 = z + hw;
  B.box(x0 - 0.4, 0, z0 - 0.4, x1 + 0.4, 2.0, z1 + 0.4, "stone");
  B.box(x0, 2.0, z0, x1, h, z1, wall, rr());
  const sides = [[new Frame(B, x0, z0, 1, 0, 0, -1), s], [new Frame(B, x1, z1, -1, 0, 0, 1), s], [new Frame(B, x0, z1, 0, -1, -1, 0), s], [new Frame(B, x1, z0, 0, 1, 1, 0), s]];
  for (const [F, L] of sides) {
    for (let y = 9; y < h - 8; y += 7.5) { F.box(-0.1, L + 0.1, y, y + 0.35, 0, 0.18, "trim"); F.box(L / 2 - 0.35, L / 2 + 0.35, y + 2.0, y + 4.4, 0, 0.02, "glass"); }
    for (const u of [0, L - 0.5]) F.box(u, u + 0.5, 2.0, h - 8, 0, 0.12, "trim");
    // the belfry: two arched openings a side, dark, a bell lit by night
    F.box(-0.15, L + 0.15, h - 8.4, h - 8, 0, 0.3, "trim");
    for (const c of [L * 0.28, L * 0.72]) { F.box(c - 0.7, c + 0.7, h - 7.4, h - 3.4, 0, 0.03, "nightlit"); F.box(c - 0.45, c + 0.45, h - 3.4, h - 2.9, 0, 0.03, "nightlit"); }
    F.box(-0.25, L + 0.25, h - 2.2, h - 1.8, 0, 0.35, "trim"); F.box(-0.4, L + 0.4, h - 1.8, h - 1.2, 0, 0.5, "trim");
    // a balcony round the belfry
    F.box(-0.6, L + 0.6, h - 8.0, h - 7.8, 0, 0.8, "stone"); F.box(-0.6, L + 0.6, h - 6.9, h - 6.8, 0.7, 0.8, "iron");
  }
  B.lights.push([x, h - 6, z, 0]);
  // the spire: an octagonal drum then a pyramid of copper in steps, or a small dome
  let t;
  if (rr() < 0.5) { B.box(x0 + 0.3, h - 1.2, z0 + 0.3, x1 - 0.3, h + 1.6, z1 - 0.3, "trim"); t = h + 1.6; for (let k = 0; k < 8; k++) { const r = hw * 0.85 * (1 - k / 8); B.box(x - r, t, z - r, x + r, t + 1.0, z + r, "copperA"); t += 1.0; } B.box(x - 0.1, t, z - 0.1, x + 0.1, t + 0.6, z + 0.1, "gold"); t += 0.6; }
  else { B.box(x0 + 0.3, h - 1.2, z0 + 0.3, x1 - 0.3, h + 0.4, z1 - 0.3, "trim"); return skyDome(B, x, h + 0.4, z, hw * 0.85, true); }
  skyStatue(B, x, t, z, "angel", 0.8);
}

// a palace: a long front of three storeys, a ground arcade, a loggia above it, a roofline of urns
function skyPalace(B, S, x, z, s) {
  const rr = skyRng(x, z), L = s, D = 16, H = 19, wall = rr() < 0.5 ? "marble" : "bands";
  const alongX = Math.abs(x - SKY_HUB[0]) < Math.abs(z - SKY_HUB[1]);
  const W = alongX ? L : D, Dz = alongX ? D : L, x0 = x - W / 2, z0 = z - Dz / 2, x1 = x + W / 2, z1 = z + Dz / 2;
  B.box(x0, 0, z0, x1, H, z1, wall, rr());
  for (const [F, Lf] of skySides(B, x0, z0, x1, z1)) {
    F.box(0, Lf, 0, 0.9, 0, 0.2, "stone");
    const n = Math.max(3, Math.floor(Lf / 3.6)), bw = Lf / n;
    for (let i = 0; i < n; i++) { const c = bw * (i + 0.5);
      F.box(c - 1.1, c + 1.1, 0.9, 4.2, 0, 0.03, "dark"); F.box(c - 0.75, c + 0.75, 4.2, 4.9, 0, 0.03, "dark"); // the arcade
      F.box(c - 1.2, c + 1.2, 10.4, 10.6, 0, 0.03, "dark"); F.box(c - 1.2, c + 1.2, 6.6, 10.4, 0, 0.03, i % 2 ? "nightlit" : "dark"); // the loggia
      F.box(c - 0.55, c + 0.55, 12.8, 15.6, 0, 0.02, "glass"); F.box(c - 0.75, c + 0.75, 15.6, 15.9, 0, 0.14, "trim"); F.box(c - 0.7, c + 0.7, 12.6, 12.8, 0, 0.12, "trim");
      F.box(c - bw / 2, c - bw / 2 + 0.4, 5.6, 11.4, 0, 0.3, "trim"); }
    F.box(0, Lf, 5.3, 5.6, 0, 0.3, "trim"); F.box(0, Lf, 5.6, 6.6, 0.9, 1.2, "trim"); F.box(0, Lf, 5.6, 5.75, 0, 1.2, "stone"); // the loggia's balcony
    F.box(0, Lf, 11.4, 11.9, 0, 0.22, "trim"); F.box(-0.2, Lf + 0.2, H - 0.6, H, 0, 0.5, "trim");
    F.box(0, Lf, H, H + 1.1, 0, 0.25, "trim"); // the roof balustrade
    for (let u = bw / 2; u < Lf; u += bw) { F.box(u - 0.3, u + 0.3, H + 1.1, H + 2.0, 0, 0.25, "stone"); if ((Math.round(u / bw) % 3) === 1) { const p = F.world(u, H + 2.0, 0.12); skyStatue(B, p[0], p[1], p[2], "saint", 0.55); } }
  }
  B.box(x0 + 0.3, H, z0 + 0.3, x1 - 0.3, H + 0.2, z1 - 0.3, "roofA");
  B.lights.push([x, 8, z, 0]);
}

function skyline(B, S) {
  for (const [kind, x, z, s, h] of SKY_MARKS) {
    if (kind === "church") skyChurch(B, S, x, z, s);
    else if (kind === "campanile") skyCampanile(B, S, x, z, s, h);
    else skyPalace(B, S, x, z, s);
  }
}

function ringCity(B, R, S, aqx) {
  const put = (x, z, W, D, H, along) => {
    if (GAME) { R(); R(); return skyHouse(B, S, x, z, W, D, H, along); } // (Clash) the same draws of R as the plain house
    B.box(x, 0, z, x + W, H, z + D, "far", R());
    let a = x - 0.4, b = x + W + 0.4, c = z - 0.4, d = z + D + 0.4, y = H;
    const st = GAME ? 2.4 : 0.9, sr = st * 0.3; for (let s = 0; s < (GAME ? 1 : 40); s++) { if (along ? d - c < st : b - a < st) break; B.box(a, y, c, b, y + sr + 0.09, d, "farroof", R()); if (along) { c += st; d -= st; } else { a += st; b -= st; } y += sr; }
  };
  const clear = (x, z, w) => (x > -66 && x < 66 && z > -27 && z < 78) || (Math.abs(x - aqx) < 8 + w && z > TZ) || (Math.abs(x) < 14 && z < 0 && z > TZ);
  for (let r = MOAT + 20; r < 470; r += 15) {
    const n = Math.floor(2 * Math.PI * r / 10.5);
    for (let k = 0; k < n; k++) { const a = (k + (r % 2) * 0.5) / n * Math.PI * 2; if (Math.abs(Math.sin(a * 6)) < 0.05) continue; const x = Math.cos(a) * r, z = TZ + Math.sin(a) * r; const W = 7 + R() * 4, D = 9 + R() * 4;
      if (octHalf(MOAT + 20, z - TZ) > Math.abs(x)) continue; if (clear(x, z, W)) continue; if (R() < 0.08) continue; put(x - W / 2, z - D / 2, W, D, 9 + R() * 8 + (r > 300 ? 3 : 0), R() < 0.5);
      if (R() < 0.012) dome(B, x, 14, z, 4 + R() * 3, S, true); }
  }
  for (let r = MOAT - 30; r < MOAT - 18; r += 11) { const n = Math.floor(2 * Math.PI * r / 10); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, x = Math.cos(a) * r, z = TZ + Math.sin(a) * r; if (clear(x, z, 6) || octHalf(MOAT - 20, z - TZ) < Math.abs(x) + 4) continue; put(x - 4, z - 4.5, 8, 9, 11 + R() * 5, R() < 0.5); } }
}
// The Tower's foot as the city's own crown: a keep in three setbacks of the city's stone and brick, its spiral ramp
// carried on a ring of tower piers, a curtain wall with towers round the podium, and twin gate towers on the road.
function keepTower(B, R, S, H) {
  const cx = 0, cz = TZ, N = 72;
  const ang = (i) => i / N * Math.PI * 2, at = (a, r) => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  const wall = (r, y0, y1, mat) => { if (y0 >= H) return; y1 = Math.min(y1, H); for (let i = 0; i < N; i++) { const a0 = ang(i), a1 = ang(i + 1), p0 = at(a0, r), p1 = at(a1, r);
    B.tris.push({ p: [[p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]], n: [[Math.cos(a0), 0, Math.sin(a0)], [Math.cos(a1), 0, Math.sin(a1)], [Math.cos(a1), 0, Math.sin(a1)], [Math.cos(a0), 0, Math.sin(a0)]], mat: MAT[mat] }); } };
  const pent = (r0, r1, y0, y1, mat) => { if (y0 >= H) return; for (let i = 0; i < N; i++) { const a0 = ang(i), a1 = ang(i + 1), q = [at(a0, r1), at(a1, r1), at(a1, r0), at(a0, r0)], ny = (r1 - r0) / Math.hypot(r1 - r0, y1 - y0), nr = (y1 - y0) / Math.hypot(r1 - r0, y1 - y0);
    const am = (a0 + a1) / 2; B.tris.push({ p: [[q[0][0], y0, q[0][1]], [q[1][0], y0, q[1][1]], [q[2][0], y1, q[2][1]], [q[3][0], y1, q[3][1]]], n: [Math.cos(am) * nr, ny, Math.sin(am) * nr], mat: MAT[mat] }); } };
  const tiers = [[48 * TK, 0, 100, "keep"], [45 * TK, 100, 196, "keep2"], [42.5 * TK, 196, 292, "keep"], [40 * TK, 292, 3840, "tower"]];
  tiers.forEach(([r, y0, y1, m], t) => {
    // the first span (floors 1-4) is an open frame of piers and arches (firstSpan): walls only on the plinth and above it
    if (t === 0) wall(r, y0, 40, m); else if (t === 3) wall(r, 388, y1, m);
    if (t < 3) { // a cornice of corbels under the deck's rim
      for (let i = 0; i < 96; i++) { const a = i / 96 * Math.PI * 2, [x, z] = at(a, r + 1.0); if (y1 - 7 < H) B.box(x - 1.5, y1 - 7, z - 1.5, x + 1.5, Math.min(H, y1 - 5), z + 1.5, "trim"); }
    }
    // windows: rows of tall arched openings, more of them as it rises (rooms, stairs)
    const rows = t < 3 ? [] : t === 1 ? [[86, 7, 30, 2.4], [104, 7, 30, 2.4], [122, 7, 30, 2.4], [140, 7, 30, 2.4], [156, 6, 30, 2.4]] : t === 2 ? [[184, 8, 26, 2.6], [206, 8, 26, 2.6], [228, 8, 26, 2.6], [250, 8, 26, 2.6], [272, 10, 18, 3.4]] : [];
    for (const [y, hh, n, w] of rows) { if (y + hh > H) continue;
      for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2; if (t === 0 && Math.abs(a - Math.PI / 2) < 0.4) continue; const [x, z] = at(a, r - 0.2), ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
        const hx = (ca > sa ? 0.6 : w / 2), hz = (ca > sa ? w / 2 : 0.6);
        for (let k = 0; k < 4; k++) { const sh = 1 - Math.sqrt(1 - ((k + 1) / 4.5) ** 2); B.box(x - hx * (ca > sa ? 1 : 1 - sh), y + hh - w / 2 + k * w / 8, z - hz * (ca > sa ? 1 - sh : 1), x + hx * (ca > sa ? 1 : 1 - sh), y + hh - w / 2 + (k + 1) * w / 8, z + hz * (ca > sa ? 1 - sh : 1), "dark"); }
        B.box(x - hx, y, z - hz, x + hx, y + hh - w / 2, z + hz, "dark");
        const sx = ca > sa ? 0.9 : w / 2 + 0.4, sz = ca > sa ? w / 2 + 0.4 : 0.9; B.box(x - sx, y - 0.6, z - sz, x + sx, y, z + sz, "trim"); } }
  });
  // the first tier's blind arcade: great piers between the windows
  for (let i = 0; i < 24 * TK; i++) { const a = i / (24 * TK) * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < 0.3 / TK) continue; const [x, z] = at(a, 48 * TK + 0.6); B.box(x - 1.6, 8.4, z - 1.6, x + 1.6, 36, z + 1.6, "keep"); B.box(x - 2, 36, z - 2, x + 2, 37.2, z + 2, "trim"); }
  // the spiral ramp, three turns from the podium, carried on tower piers for its first turn
  const a0 = Math.PI * 1.5, Y0 = 30, PITCH = 224, RR = 48 * TK + 9;
  const rampY = (a) => Y0 + (((a - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (2 * Math.PI) * PITCH;
  for (let k = 0; k < 3 * 96 * TK; k++) { const a = a0 + k / (96 * TK) * Math.PI * 2, y = Y0 + k / (288 * TK) * 3 * PITCH; if (y > H) break; const [x, z] = at(a, RR);
    B.box(x - 4.4, y - 2.4, z - 4.4, x + 4.4, y, z + 4.4, "keep"); if (k % 2 === 0) { const [px, pz] = at(a, RR + 4.1); B.box(px - 0.5, y, pz - 0.5, px + 0.5, y + 1.3, pz + 0.5, "keep"); } }
  const AQA = Math.atan2(Math.sqrt((48 * TK) ** 2 - 36 * 36), -36);
  for (let k = 0; k < 14 * TK; k++) { const a = a0 + (k + 0.5) / (14 * TK) * Math.PI * 2, an = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (Math.abs(an - Math.PI / 2) < 0.42 / TK || Math.abs(an - AQA) < 0.2 / TK) continue;
    const y = Y0 + (k + 0.5) / (14 * TK) * PITCH - 2.4; if (y < 12) continue; const [x, z] = at(a, RR), h = 5.2;
    B.box(x - h, 0, z - h, x + h, Math.min(H, 22), z + h, "keep");
    if (y > 22) B.box(x - h + 0.3, 22, z - h + 0.3, x + h - 0.3, Math.min(H, y - 2.6), z + h - 0.3, R() < 0.5 ? "keep2" : "keepB");
    for (const yy of [22, y - 2.6]) if (yy < H) B.box(x - h - 0.2, yy, z - h - 0.2, x + h + 0.2, Math.min(H, yy + 0.7), z + h + 0.2, "trim");
    if (y - 2 < H) B.box(x - h - 0.9, y - 1.9, z - h - 0.9, x + h + 0.9, Math.min(H, y - 0.2), z + h + 0.9, "keep");
    for (let yy = 30; yy < y - 8; yy += 11) for (const [dx, dz, hx, hz] of [[h, 0, 0.12, 0.7], [-h, 0, 0.12, 0.7], [0, h, 0.7, 0.12], [0, -h, 0.7, 0.12]]) if (yy + 4 < H) { B.box(x + dx - hx, yy, z + dz - hz, x + dx + hx, yy + 3.2, z + dz + hz, "dark"); B.box(x + dx - hx * 0.6, yy + 3.2, z + dz - hz * 0.6, x + dx + hx * 0.6, yy + 3.7, z + dz + hz * 0.6, "dark"); }
  }
  // the curtain wall round the podium, with roofed towers, and a gate on the road between twin towers
  const CW = 72 + MOAT - 130, GATE = Math.asin(16 / CW);
  for (let i = 0; i < 180; i++) { const a = (i + 0.5) / 180 * Math.PI * 2; if (Math.abs(a - Math.PI / 2) < GATE) continue; const [x, z] = at(a, CW); if (Math.abs(x - (-36)) < 3 && z > TZ) continue;
    B.box(x - 1.6, 0, z - 1.6, x + 1.6, 15, z + 1.6, "keep"); if (i % 2 === 0) { const [ox, oz] = at(a, CW + 1.2); B.box(ox - 0.5, 15, oz - 0.5, ox + 0.5, 16.6, oz + 0.5, "keep"); } }
  const towerAt = (x, z, h, w, roof) => {
    B.box(x - w, 0, z - w, x + w, Math.min(h * 0.4, 18), z + w, "keep");
    B.box(x - w + 0.25, Math.min(h * 0.4, 18), z - w + 0.25, x + w - 0.25, h, z + w - 0.25, roof === "dome" ? "keepB" : "keep2");
    for (let yy = 8; yy < h - 6; yy += 7.5) for (const [dx, dz, hx, hz] of [[w, 0, 0.1, 0.55], [-w, 0, 0.1, 0.55], [0, w, 0.55, 0.1], [0, -w, 0.55, 0.1]]) B.box(x + dx - hx, yy, z + dz - hz, x + dx + hx, yy + 2.6, z + dz + hz, "dark");
    B.box(x - w - 0.5, h, z - w - 0.5, x + w + 0.5, h + 0.8, z + w + 0.5, "trim");
    // a belvedere: four piers and open sides, then the roof
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + dx * (w - 0.6) - 0.6, h + 0.8, z + dz * (w - 0.6) - 0.6, x + dx * (w - 0.6) + 0.6, h + 5, z + dz * (w - 0.6) + 0.6, "keep2");
    B.box(x - w - 0.3, h + 5, z - w - 0.3, x + w + 0.3, h + 5.6, z + w + 0.3, "trim");
    if (roof === "dome") dome(B, x, h + 5.6, z, w * 0.9, S, true);
    else { let a = w + 0.6, y = h + 5.6; for (let s = 0; s < 40 && a > 0.3; s++) { B.box(x - a, y, z - a, x + a, y + 0.5, z + a, "roofA"); a -= 0.55; y += 0.5; } B.box(x - 0.08, y, z - 0.08, x + 0.08, y + 3, z + 0.08, "iron"); }
  };
  { const gz = cz + Math.sqrt(CW * CW - 20 * 20); for (const sx of [-1, 1]) towerAt(sx * 20, gz, 62, 5.5, "roof"); const GY = 46;
    B.box(-15, GY, gz - 2.5, 15, GY + 6, gz + 2.5, "keep"); B.box(-15.5, GY + 6, gz - 3, 15.5, GY + 7, gz + 3, "trim");
    for (let x = -14.5; x < 14.5; x += 2) B.box(x, GY + 7, gz + 1.8, x + 1, GY + 8.4, gz + 2.8, "keep");
    for (let k = 0; k < 30; k++) { const t = (k + 0.5) / 30 * 2 - 1, y = GY - 6 * Math.sqrt(Math.max(0, 1 - t * t)); B.box(-15 + k * 1.0, y - 0.9, gz - 2.5, -15 + (k + 1) * 1.0, GY, gz + 2.5, "keep"); } }
  const TW = [[0.95, 46, "roof"], [0.35, 60, "dome"], [-0.25, 52, "roof"], [-0.85, 70, "roof"], [-1.4, 44, "dome"], [-1.95, 64, "roof"], [-2.55, 50, "roof"], [2.75, 56, "dome"]];
  for (const [a, h, roof] of TW) { const [x, z] = at(a, CW); towerAt(x, z, h, 5.5, roof); }
}
// Ground-floor interiors of the inn, the smithy and the Hall, seen when their shells are lifted (materials i_*).
// (Clash) The hub's interiors, for the game only (tools/root-city/vendor.py
// splices this file into the copy of city.js; build(..., { game: true })).
//
// The diorama shows its rooms by lifting the shells; a body has to walk in.
// So each service's house (the buyer, the outfitter, the smith, the inn, the
// healer) and the Hall keep a hollow ground floor: side and back walls as
// thick as the front, a timber floor, a ceiling with beams under the upper
// floors (still solid), and their doors and open stalls left open. Each
// hollow room is recorded in B.interiors (world rect, the way out to the
// street, its ceiling height) and the three rooms the diorama doesn't
// furnish get counters, shelves, racks and cots here, at human scale: a
// counter 1.0 m high, shelves to 2.2 m, doors 1.6 to 2.4 m wide. Where a
// shopkeeper will stand, B.spots gets a `keeper` spot (the townsfolk slice).

// The house's body behind its front, hollow on the ground floor (house(),
// in place of its one solid box).
function hollowBody(F, opt, W, D, T, gh, top, arcade, mat, tint) {
  const fw = -(arcade || 0) - T * 0.9, ceil = 0.3, in0 = 0.02 + T, in1 = W - 0.02 - T, back = -D + T, i0 = F.B.b.length / 8;
  F.box(0.02, in0, 0, gh, -D, fw, mat, tint);
  F.box(in1, W - 0.02, 0, gh, -D, fw, mat, tint);
  F.box(in0, in1, 0, gh, -D, back, mat, tint);
  F.box(in0, in1, 0, 0.15, back, fw, "i_floor");
  F.box(in0, in1, gh - ceil, gh, back, fw, "i_plaster");
  for (let u = in0 + 0.5; u < in1 - 0.3; u += 1.3) F.box(u, u + 0.24, gh - ceil - 0.3, gh - ceil, back, fw, "timber");
  F.box(0.02, W - 0.02, gh, top, -D, arcade ? -T * 0.9 : fw, mat, tint);
  const a = F.world(in0, 0, fw), b = F.world(in1, 0, back);
  // (its own boxes, kept when tools/tower-city.mjs clears the room of the
  // neighbours the diorama let overlap it; so are the furnishings, B.kept)
  (F.B.kept || (F.B.kept = [])).push([i0, F.B.b.length / 8]);
  (F.B.interiors || (F.B.interiors = [])).push({ name: opt.service || "The Hall", x0: Math.min(a[0], b[0]), z0: Math.min(a[2], b[2]), x1: Math.max(a[0], b[0]), z1: Math.max(a[2], b[2]), out: [F.nx, F.nz], ceil: gh - ceil });
}

// A room's own frame: `a` along its front (0..len), `d` in from the front
// (0..deep), y up from the street (its floor's top is 0.15).
function roomFrame(B, r) {
  const alongX = r.out[1] !== 0, len = alongX ? r.x1 - r.x0 : r.z1 - r.z0, deep = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
  const at = (a, d) => alongX ? [r.x0 + a, r.out[1] < 0 ? r.z0 + d : r.z1 - d] : [r.out[0] < 0 ? r.x0 + d : r.x1 - d, r.z0 + a];
  const box = (a0, a1, y0, y1, d0, d1, m, t) => { const p = at(a0, d0), q = at(a1, d1); B.box(p[0], y0, p[1], q[0], y1, q[1], m, t); };
  return { len, deep, at, box };
}

function furnishMore(B, R, S) {
  B.spots = B.spots || [];
  const F0 = 0.15; // the room's floor
  const lampAt = (L, a, d, y) => { L.box(a - 0.14, a + 0.14, y, y + 0.34, d - 0.14, d + 0.14, "lamp"); L.box(a - 0.02, a + 0.02, y + 0.34, y + 1.2, d - 0.02, d + 0.02, "i_metal"); const p = L.at(a, d); B.lights.push([p[0], y + 0.12, p[1], 2]); };
  const shelves = (L, a0, a1, d0, d1, top, goods) => { // a shelf unit: two sides, boards every 0.5 m, things on them
    L.box(a0, a0 + 0.06, F0, top, d0, d1, "i_wood"); L.box(a1 - 0.06, a1, F0, top, d0, d1, "i_wood");
    for (let y = F0 + 0.35; y < top; y += 0.5) {
      L.box(a0, a1, y, y + 0.04, d0, d1, "i_wood");
      for (let a = a0 + 0.1; a < a1 - 0.2;) { const w = 0.12 + R() * 0.2, h = 0.1 + R() * 0.28, m = goods[Math.floor(R() * goods.length)], dd = d0 + 0.04 + R() * Math.max(0, (d1 - d0) - 0.3); L.box(a, a + w, y + 0.04, y + 0.04 + h, dd, dd + Math.min(d1 - dd, 0.16 + R() * 0.12), m, R()); a += w + 0.05 + R() * 0.12; }
    }
  };
  const counter = (L, a0, a1, d) => { L.box(a0, a1, F0, 1.0, d - 0.3, d + 0.3, "i_wood"); L.box(a0 - 0.04, a1 + 0.04, 1.0, 1.06, d - 0.36, d + 0.36, "i_wood"); };
  const sack = (L, a, d) => { L.box(a - 0.25, a + 0.25, F0, F0 + 0.55, d - 0.2, d + 0.2, "i_cloth", 0.3 + R() * 0.4); L.box(a - 0.12, a + 0.12, F0 + 0.55, F0 + 0.68, d - 0.1, d + 0.1, "i_cloth", 0.3); };
  const chest = (L, a, d) => { L.box(a - 0.45, a + 0.45, F0, F0 + 0.5, d - 0.28, d + 0.28, "i_wood"); L.box(a - 0.47, a + 0.47, F0 + 0.44, F0 + 0.5, d - 0.3, d + 0.3, "i_metal"); };
  for (const r of B.interiors || []) {
    const L = roomFrame(B, r);
    if (r.name === "The buyer") { // a deep counter with brass scales, the back wall shelved with what's been bought, sacks and chests
      const cd = L.deep * 0.5; counter(L, 0.4, L.len - 1.6, cd);
      L.box(L.len / 2 - 0.5, L.len / 2 + 0.5, 1.06, 1.1, cd - 0.15, cd + 0.15, "gold"); L.box(L.len / 2 - 0.03, L.len / 2 + 0.03, 1.1, 1.7, cd - 0.03, cd + 0.03, "gold"); L.box(L.len / 2 - 0.45, L.len / 2 + 0.45, 1.66, 1.7, cd - 0.02, cd + 0.02, "gold");
      for (const s of [-1, 1]) L.box(L.len / 2 + s * 0.42 - 0.14, L.len / 2 + s * 0.42 + 0.14, 1.3, 1.34, cd - 0.14, cd + 0.14, "gold");
      shelves(L, 0.3, L.len - 0.3, L.deep - 0.45, L.deep, 2.4, ["pot", "i_metal", "i_cloth", "i_wood", "gold"]);
      for (let k = 0; k < 3; k++) sack(L, 0.6 + k * 0.6, cd + 1.1); chest(L, L.len - 0.9, cd + 1.2);
      lampAt(L, L.len / 2, cd, r.ceil - 1.2); lampAt(L, L.len / 2, 1.6, r.ceil - 1.4);
      B.spots.push(["keeper", r.name, ...L.at(L.len / 2, cd + 0.8)]);
    } else if (r.name === "The outfitter") { // racks of coats and cloaks down both sides, bolts of cloth, boots, a cutting table
      for (const [a0, a1] of [[0.1, 0.7], [L.len - 0.7, L.len - 0.1]]) {
        L.box(a0, a1, 1.9, 1.95, 1.2, L.deep - 0.6, "i_metal"); for (const d of [1.2, L.deep - 0.65]) L.box((a0 + a1) / 2 - 0.03, (a0 + a1) / 2 + 0.03, F0, 1.95, d, d + 0.05, "i_wood");
        for (let d = 1.4; d < L.deep - 0.8; d += 0.32) L.box(a0 + 0.08, a1 - 0.08, 0.85 + R() * 0.25, 1.88, d, d + 0.1, R() < 0.5 ? "cloth" : "cloth2", R());
      }
      L.box(1.4, L.len - 1.4, F0, 0.9, L.deep * 0.45 - 0.5, L.deep * 0.45 + 0.5, "i_wood");
      for (let k = 0; k < 4; k++) L.box(1.6 + k * 0.5, 2.0 + k * 0.5, 0.9, 0.9 + 0.14 + R() * 0.1, L.deep * 0.45 - 0.4, L.deep * 0.45 + 0.4, "cloth2", R());
      shelves(L, 1.0, L.len - 1.0, L.deep - 0.45, L.deep, 2.2, ["i_cloth", "cloth", "cloth2", "i_wood"]);
      for (let k = 0; k < 4; k++) { const a = 1.2 + k * 0.45; for (const o of [0, 0.14]) L.box(a + o, a + o + 0.11, F0, F0 + 0.22, L.deep - 0.75, L.deep - 0.5, "door"); }
      lampAt(L, L.len / 2, L.deep * 0.45, r.ceil - 1.2);
      B.spots.push(["keeper", r.name, ...L.at(L.len / 2, L.deep * 0.45 + 0.9)]);
    } else if (r.name === "The healer") { // cots along one wall, a work table with mortar and jars, shelves of remedies, herbs hung from the beams
      for (let d = 1.4; d + 2.0 < L.deep - 0.3; d += 2.4) { L.box(0.2, 1.1, F0, 0.55, d, d + 2.0, "i_wood"); L.box(0.25, 1.05, 0.55, 0.65, d + 0.05, d + 1.95, "i_cloth", 0.8); L.box(0.3, 1.0, 0.65, 0.78, d + 0.1, d + 0.5, "i_cloth", 0.9); }
      const ta = L.len * 0.6, td = L.deep * 0.5; L.box(ta - 1.0, ta + 1.0, F0, 0.9, td - 0.45, td + 0.45, "i_wood");
      for (let k = 0; k < 6; k++) L.box(ta - 0.8 + k * 0.28, ta - 0.65 + k * 0.28, 0.9, 1.05 + R() * 0.15, td - 0.2, td - 0.05, k % 2 ? "glass" : "pot", R());
      L.box(ta + 0.4, ta + 0.7, 0.9, 1.05, td + 0.05, td + 0.3, "stone");
      shelves(L, L.len - 0.45, L.len, 1.2, L.deep - 0.4, 2.4, ["pot", "glass", "pot", "i_cloth"]);
      for (let a = 1.5; a < L.len - 0.8; a += 0.5) for (let d = 1.0; d < L.deep - 0.5; d += 1.3) if (R() < 0.5) { L.box(a - 0.005, a + 0.005, r.ceil - 0.9, r.ceil - 0.3, d - 0.005, d + 0.005, "rope"); L.box(a - 0.1, a + 0.1, r.ceil - 1.25, r.ceil - 0.9, d - 0.08, d + 0.08, "leaf", R()); }
      lampAt(L, ta, td, r.ceil - 1.4); lampAt(L, 0.8, L.deep / 2, r.ceil - 1.6);
      B.spots.push(["keeper", r.name, ...L.at(ta, td + 0.8)]);
    } else if (r.name === "The smith") B.spots.push(["keeper", r.name, ...L.at(L.len / 2 + 1.3, L.deep - 4.0)]);
    else if (r.name === "The inn") { lampAt(L, L.len / 2, L.deep / 2, r.ceil - 1.4); B.spots.push(["keeper", r.name, ...L.at(L.len - 1.9, 3.0)]); }
    else if (r.name === "The Hall") B.spots.push(["keeper", r.name, ...L.at(L.len / 2, L.deep - 3)]);
  }
  grandLights(B);
}

// The diorama's rooms (B.rooms: the inn, the smithy, the Hall) laid out
// inside their walls as the diorama drew them (its dollhouse walls 0.7 to
// 1.2 m thick): set to this house's hollow, so nothing sits in a wall.
function fitRooms(B) {
  const T = { smith: ["The smith", 0.7], inn: ["The inn", 0.85], hall: ["The Hall", 1.2] };
  for (const r of B.rooms) {
    const t = T[r.kind], i = t && (B.interiors || []).find((q) => q.name === t[0]);
    if (i) Object.assign(r, { x0: i.x0 - t[1], x1: i.x1 + t[1], z0: i.z0 - t[1], z1: i.z1 + t[1] });
  }
}

// (Ed 2026-12-18: the Tower, "a venerated and ancient center of the
// kingdom", should be "a lot more brilliantly lit at the base... large
// torches, grand arrangements of lights... a crown jewel", and its floor
// grandly lit; the murk kept for the floors above) Fire bowls up the Tower
// Road and at the stair's foot, beacons in the gate towers' belvederes and
// along the gate, cressets on the portal's jambs, lamps along its lintel,
// and fire bowls round the gate court inside. Lights of kind 4 (the game's
// `brazier-*`: wide pools, day and night). Diorama coordinates (TZ: the
// Tower's centre).
function grandLights(B) {
  const bowl = (x, y, z, k) => { // a fire bowl on a stem and plinth, k its size
    B.box(x - 0.75 * k, y, z - 0.75 * k, x + 0.75 * k, y + 0.9 * k, z + 0.75 * k, "stone");
    B.box(x - 0.85 * k, y + 0.9 * k, z - 0.85 * k, x + 0.85 * k, y + 1.05 * k, z + 0.85 * k, "trim");
    B.box(x - 0.2 * k, y + 1.05 * k, z - 0.2 * k, x + 0.2 * k, y + 2.2 * k, z + 0.2 * k, "iron");
    B.box(x - 0.55 * k, y + 2.2 * k, z - 0.55 * k, x + 0.55 * k, y + 2.4 * k, z + 0.55 * k, "iron");
    B.box(x - 1.0 * k, y + 2.4 * k, z - 1.0 * k, x + 1.0 * k, y + 2.85 * k, z + 1.0 * k, "iron");
    B.box(x - 0.8 * k, y + 2.85 * k, z - 0.8 * k, x + 0.8 * k, y + 2.95 * k, z + 0.8 * k, "lamp");
    B.lights.push([x, y + 3.5 * k, z, 4]);
  };
  const cresset = (x, y, z, out) => { // an iron fire basket on a bracket out from a wall face (out: +1 / -1 along z, or [ox, oz])
    const [ox, oz] = Array.isArray(out) ? out : [0, out], fx = x + ox * 0.9, fz = z + oz * 0.9;
    B.box(Math.min(x, fx) - 0.1, y - 0.1, Math.min(z, fz) - 0.1, Math.max(x, fx) + 0.1, y + 0.1, Math.max(z, fz) + 0.1, "iron");
    B.box(fx - 0.55, y, fz - 0.55, fx + 0.55, y + 0.55, fz + 0.55, "iron");
    B.box(fx - 0.45, y + 0.5, fz - 0.45, fx + 0.45, y + 0.62, fz + 0.45, "lamp");
    B.lights.push([fx, y + 1.3, fz, 4]);
  };
  // the Tower Road: a fire bowl each side between the colossi and obelisks, inside the kerbs' line
  for (const zg of [106, 102, 97, 92, 87, 82, 77.5]) for (const sx of [-1, 1]) bowl(sx * 7.0, 0, TZ_OLD + zg, 1); // (x 7: clear of the colossi's pedestals, 8 out)
  // the stair's foot: two great ones
  for (const sx of [-1, 1]) bowl(sx * 11.6, 0, TZ_OLD + 77.5, 1.6);
  // the gate towers' beacons (their belvederes, 62.8 m up) and fire baskets along the gate's top
  { const gz = TZ + Math.sqrt((72 + MOAT - 130) ** 2 - 20 * 20); // (the curtain wall's gate: keepTower's CW)
    for (const sx of [-1, 1]) bowl(sx * 20, 62.8, gz, 1.0); // (under the belvedere's roof, 67 m)
    for (const x of [-12, -4, 4, 12]) bowl(x, 53, gz, 0.8); }
  // the portal: cressets up both jambs' faces, lamps along the lintel's cornice
  { const zf = TZ + PORTAL, top = 8.4, face = zf + 2.6;
    for (const sx of [-1, 1]) for (const y of [top + 4.5, top + 13, top + 21.5]) cresset(sx * 10.5, y, face, 1);
    for (let x = -14; x <= 14.01; x += 4) { B.box(x - 0.3, top + 29 + 7.3, zf + 3.2, x + 0.3, top + 29 + 8.1, zf + 3.8, "lamp"); B.lights.push([x, top + 29 + 7.8, zf + 4.0]); } }
  // the gate court inside (floor 0, 8.4 m): cressets down the passage walls, fire bowls by the well
  { const y = 8.4;
    for (const sx of [-1, 1]) for (const zg of [2.5, 8.5, 14.5, 20.5]) cresset(sx * 7.5, y + 4, TZ + 39 * TK + zg, [-sx, 0]); // (down the passage through the plinth)
    for (const [x, zg] of [[-4.5, 26], [4.5, 26], [-4.5, 18]]) bowl(x, y, TZ + 39 * TK - 39 + zg, 0.9); // (not at [4.5, 18]: a house's wall)
    // and tall fire stands down the court's length, their fires high over the street
    for (const [x, zg] of [[-3.8, 10], [3.8, 10], [-3.5, 34], [3.5, 34]]) {
      const z = TZ + 39 * TK - 39 + zg; B.box(x - 0.6, y, z - 0.6, x + 0.6, y + 0.8, z + 0.6, "stone"); B.box(x - 0.16, y + 0.8, z - 0.16, x + 0.16, y + 5.4, z + 0.16, "iron");
      B.box(x - 0.7, y + 5.4, z - 0.7, x + 0.7, y + 5.8, z + 0.7, "iron"); B.box(x - 0.55, y + 5.8, z - 0.55, x + 0.55, y + 5.9, z + 0.55, "lamp"); B.lights.push([x, y + 6.4, z, 4]); } }
}
// (Clash) The canal gate, for the game only (tools/root-city/vendor.py
// splices this file into the copy of city.js; build(..., { game: true })).
//
// Where the bridge lands on the south bank, the diorama has a house with a
// passage cut through its ground floor: a rectilinear hallway. In the game
// it is the quarter's gate to the Tower Road, so it is a gate of honour:
// a stone block (10 m wide, as the plot, 14 m deep) pierced by a round arch
// 6 m wide and 9 m to its crown, a coffered barrel vault through it, and on
// both faces marble columns with gilded capitals on pedestals, a moulded
// archivolt with a gilt fillet, a keystone, gilded roundels in the
// spandrels, an entablature with dentils that breaks forward over the
// columns, and an attic with a gilt inscription between gilded finials. On
// the canal face two round-headed niches flank the arch for saints
// (B.statues, carved by the statues thread). The iron gates stand open
// against the vault's walls; lanterns light both faces and the vault.
//
// z0 is the plot's canal front (the diorama's ZS0); the block runs south to
// z0 - 14, x -5..5.
function gateHouse(B, z0) {
  const HW = 5, D = 14, zb = z0 - D, AW = 3.0, SP = 6.0, CROWN = SP + AW, TOP = 15.0, G = "gold";
  const NICHE = { a: 3.12, b: 4.37, v0: 0.6, v1: 3.2, deep: 0.6 }; // |x| a..b, sill to head
  const COLX = 4.68, COLR = 0.34; // the columns' middles (|x|) and radius
  const inArch = (x, y) => Math.abs(x) < AW && (y < SP || x * x + (y - SP) ** 2 < AW * AW);
  const inNiche = (x, y) => { const ax = Math.abs(x); return inOpen({ u0: NICHE.a, u1: NICHE.b, v0: NICHE.v0, v1: NICHE.v1, arch: "round" }, ax, y); };
  // a slab of the block from za to zb2, its cross-section less the arch (and the niches)
  const slab = (za, zz, niches, noPiers) => {
    const nu = Math.round(2 * HW / CELL), nv = Math.round(TOP / CELL), g = new Uint8Array(nu * nv);
    for (let j = 0; j < nv; j++) { const y = (j + 0.5) * CELL; for (let i = 0; i < nu; i++) { const x = -HW + (i + 0.5) * CELL; if (!inArch(x, y) && !(niches && inNiche(x, y)) && !(noPiers && Math.abs(x) >= AW)) g[j * nu + i] = 1; } }
    greedy(g, nu, nv, (L, i0, j0, i1, j1) => B.box(-HW + i0 * CELL, j0 * CELL, za, -HW + i1 * CELL, j1 * CELL, zz, "stone", 0.45));
  };
  // the quay's arcade (the south row's houses stand back 3.6 m behind open
  // arches) goes on through both piers: a round-headed passage 2.6 m wide
  // and 4.2 m high, crossing the vault, from z0 - 0.9 to z0 - 3.5
  const ARC = { z0: z0 - 3.5, z1: z0 - 0.9, top: 4.2 }, arcO = { u0: ARC.z0, u1: ARC.z1, v0: 0, v1: ARC.top, arch: "round" };
  slab(z0 - NICHE.deep, z0, true);
  slab(ARC.z1, z0 - NICHE.deep, false);
  slab(ARC.z0, ARC.z1, false, true);
  { // the piers over that z span, their passage cut (a grid across z and y, run along x)
    const nu = Math.round((ARC.z1 - ARC.z0) / CELL), nv = Math.round(TOP / CELL), g = new Uint8Array(nu * nv);
    for (let j = 0; j < nv; j++) { const y = (j + 0.5) * CELL; for (let i = 0; i < nu; i++) if (!inOpen(arcO, ARC.z0 + (i + 0.5) * CELL, y)) g[j * nu + i] = 1; }
    greedy(g, nu, nv, (L, i0, j0, i1, j1) => { for (const s of [-1, 1]) B.box(s * AW, j0 * CELL, ARC.z0 + i0 * CELL, s * HW, j1 * CELL, ARC.z0 + i1 * CELL, "stone", 0.45); });
    // a moulded ring round each mouth, on the vault's walls and the piers' outer ends
    const r = (ARC.z1 - ARC.z0) / 2, zc = (ARC.z0 + ARC.z1) / 2, spg = ARC.top - r, n = Math.round(2 * (r + 0.2) / CELL), m = Math.round((r + 0.2) / CELL), h = new Uint8Array(n * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const dz = (i + 0.5) * CELL - r - 0.2, dy = (j + 0.5) * CELL, d = Math.hypot(dz, dy); if (d >= r && d < r + 0.2) h[j * n + i] = 1; }
    greedy(h, n, m, (L, i0, j0, i1, j1) => { for (const s of [-1, 1]) B.box(s * (AW - 0.08), spg + j0 * CELL, zc - r - 0.2 + i0 * CELL, s * AW, spg + j1 * CELL, zc - r - 0.2 + i1 * CELL, "trim"); });
    for (const s of [-1, 1]) for (const zz of [ARC.z0 - 0.2, ARC.z1]) B.box(s * (AW - 0.08), 0, zz, s * AW, spg, zz + 0.2, "trim");
  }
  slab(zb, ARC.z0, false);

  // shapes in a face's plane: x across, y up, w outward from the face
  for (const nz of [1, -1]) {
    const zf = nz > 0 ? z0 : zb, north = nz > 0;
    const fb = (x0, x1, y0, y1, w0, w1, m, t) => B.box(x0, y0, zf + nz * w0, x1, y1, zf + nz * w1, m, t);
    const both = (x0, x1, y0, y1, w0, w1, m, t) => { fb(x0, x1, y0, y1, w0, w1, m, t); fb(-x1, -x0, y0, y1, w0, w1, m, t); };
    // a ring (r0..r1 round cx, cy; the upper half if `half`) in the face, w0..w1
    const ring = (cx, cy, r0, r1, w0, w1, m, half) => {
      const n = Math.round(2 * r1 / CELL), g = new Uint8Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = (i + 0.5) * CELL - r1, dy = (j + 0.5) * CELL - r1, d = Math.hypot(dx, dy); if (d >= r0 && d < r1 && (!half || dy >= 0)) g[j * n + i] = 1; }
      greedy(g, n, n, (L, i0, j0, i1, j1) => fb(cx - r1 + i0 * CELL, cx - r1 + i1 * CELL, cy - r1 + j0 * CELL, cy - r1 + j1 * CELL, w0, w1, m));
    };
    // a rusticated base course and a plinth moulding
    both(AW, HW, 0, 1.1, 0, 0.12, "plinth");
    both(AW, HW, 1.1, 1.25, 0, 0.2, "trim");
    // the archivolt: two fasciae and a gilt fillet, the arch's own reveal moulded
    ring(0, SP, AW, AW + 0.45, 0, 0.14, "trim", true);
    ring(0, SP, AW + 0.45, AW + 0.78, 0, 0.24, "trim", true);
    ring(0, SP, AW + 0.78, AW + 0.88, 0, 0.3, G, true);
    ring(0, SP, AW - 0.12, AW, -0.4, 0.06, G, true);
    both(AW - 0.12, AW, 0.2, SP, -0.4, 0.06, "trim");
    // the imposts: a moulded band from the arch to the columns at the springing
    both(AW, COLX - COLR, SP - 0.45, SP - 0.25, 0, 0.18, "trim"); both(AW - 0.1, COLX - COLR, SP - 0.25, SP, 0, 0.28, "trim"); both(AW, COLX - COLR, SP - 0.3, SP - 0.25, 0.18, 0.3, G);
    // the keystone, its face a gilded boss
    fb(-0.42, 0.42, CROWN - 0.15, 10.2, 0, 0.42, "marble"); fb(-0.52, 0.52, 9.9, 10.2, 0, 0.5, "trim");
    fb(-0.22, 0.22, CROWN + 0.15, CROWN + 0.7, 0.42, 0.5, G); fb(-0.12, 0.12, CROWN + 0.25, CROWN + 0.6, 0.5, 0.56, G);
    // gilded roundels (wreaths) in the spandrels
    for (const s of [-1, 1]) { ring(s * 2.72, 9.38, 0.28, 0.46, 0, 0.14, G); ring(s * 2.72, 9.38, 0, 0.28, 0, 0.06, "marble"); fb(s * 2.72 - 0.08, s * 2.72 + 0.08, 9.3, 9.46, 0.06, 0.14, G); }
    // columns: pedestals, marble shafts (half sunk in the piers), gilded bases and capitals
    for (const s of [-1, 1]) {
      const c = s * COLX;
      fb(c - 0.55, c + 0.55, 0, 1.6, 0, 0.9, "stone"); fb(c - 0.62, c + 0.62, 0, 0.22, 0, 0.98, "trim"); fb(c - 0.62, c + 0.62, 1.5, 1.68, 0, 0.98, "trim");
      fb(c - 0.3, c + 0.3, 0.45, 1.25, 0.9, 0.94, G); // a gilt panel on the pedestal
      const w = 0.45, shaft = (r, y0, y1, m) => { for (let x = -r; x < r - 1e-6; x += 0.1) { const h = Math.sqrt(Math.max(0, r * r - (x + 0.05) ** 2)); fb(c + x, c + x + 0.1, y0, y1, Math.max(0, w - h), w + h, m); } };
      shaft(COLR + 0.1, 1.68, 1.84, G); shaft(COLR + 0.04, 1.84, 1.98, "trim");
      shaft(COLR, 1.98, 9.2, "marble");
      for (let k = 0; k < 4; k++) fb(c - 0.025 + (k - 1.5) * 0.16, c + 0.025 + (k - 1.5) * 0.16, 2.1, 9.1, w + COLR - 0.04, w + COLR + 0.0, "trim"); // fluting's fillets
      shaft(COLR + 0.03, 9.2, 9.32, G); shaft(COLR + 0.12, 9.32, 9.62, G); shaft(COLR + 0.22, 9.62, 9.9, G);
      fb(c - 0.6, c + 0.6, 9.9, 10.2, 0, w + 0.6, "trim");
    }
    // niches for saints on the canal face: round heads, gilt conches, sills
    if (north) for (const s of [-1, 1]) {
      const a = NICHE.a, b = NICHE.b, m = (a + b) / 2, r = (b - a) / 2, spg = NICHE.v1 - r;
      ring(s * m, spg, 0, r, -NICHE.deep, -NICHE.deep + 0.06, G, true);
      ring(s * m, spg, r, r + 0.16, 0, 0.1, "trim", true);
      fb(s * m - r - 0.16, s * m - r, NICHE.v0, spg, 0, 0.1, "trim"); fb(s * m + r, s * m + r + 0.16, NICHE.v0, spg, 0, 0.1, "trim");
      fb(s * m - r - 0.2, s * m + r + 0.2, NICHE.v0 - 0.16, NICHE.v0, -NICHE.deep, 0.22, "trim");
      fb(s * m - 0.3, s * m + 0.3, NICHE.v0 - 0.5, NICHE.v0 - 0.2, 0, 0.08, G); // a gilt tablet under the sill
      (B.statues || (B.statues = [])).push([s * m, NICHE.v0, z0 - NICHE.deep / 2, "saint", 1.0, 0]);
    } else for (const s of [-1, 1]) { // a gilt tablet in a moulded frame on each pier of the Tower face
      const m = (NICHE.a + NICHE.b) / 2; fb(s * m - 0.55, s * m + 0.55, 2.2, 3.9, 0, 0.1, "trim"); fb(s * m - 0.42, s * m + 0.42, 2.33, 3.77, 0.1, 0.14, "marble");
      for (let y = 2.55; y < 3.6; y += 0.22) fb(s * m - 0.3, s * m + 0.3, y, y + 0.08, 0.14, 0.16, G);
    }
    // lanterns on bronze brackets over the niches / tablets
    for (const s of [-1, 1]) {
      const x = s * (NICHE.a + NICHE.b) / 2, y = 4.4;
      fb(x - 0.04, x + 0.04, y - 0.3, y, 0, 0.55, "bronze"); fb(x - 0.04, x + 0.04, y - 0.3, y + 0.05, 0.5, 0.58, "bronze");
      fb(x - 0.17, x + 0.17, y - 0.75, y - 0.3, 0.37, 0.71, "lamp"); fb(x - 0.2, x + 0.2, y - 0.3, y - 0.22, 0.34, 0.74, G); fb(x - 0.2, x + 0.2, y - 0.83, y - 0.75, 0.34, 0.74, G);
      B.lights.push([x, y - 0.5, zf + nz * 0.54]);
    }
    // the entablature, breaking forward over the columns: architrave, frieze with a gilt band, a dentilled cornice
    const ent = (x0, x1, f) => {
      fb(x0, x1, 10.2, 10.62, 0, 0.3 + f, "trim");
      fb(x0, x1, 10.62, 11.08, 0, 0.24 + f, "stone", 0.3); fb(x0, x1, 10.79, 10.9, 0.24 + f, 0.28 + f, G);
      fb(x0, x1, 11.08, 11.22, 0, 0.42 + f, "trim");
      for (let x = x0 + 0.04; x < x1 - 0.1; x += 0.22) fb(x, x + 0.12, 11.22, 11.4, 0.36 + f, 0.52 + f, "trim");
      fb(x0, x1, 11.22, 11.4, 0, 0.36 + f, "trim");
      fb(x0, x1, 11.4, 11.62, 0, 0.7 + f, "trim"); fb(x0, x1, 11.62, 11.7, 0, 0.62 + f, G);
    };
    ent(-COLX + 0.62, COLX - 0.62, 0); for (const s of [-1, 1]) ent(s > 0 ? COLX - 0.62 : -HW - 0.05, s > 0 ? HW + 0.05 : -COLX + 0.62, 0.6);
    // the attic: pedestals over the columns, an inscription in gilt letters between them
    both(COLX - 0.62, HW + 0.05, 11.7, 14.3, 0, 0.6, "stone"); both(COLX - 0.4, HW - 0.15, 12.3, 13.7, 0.6, 0.66, G);
    fb(-3.0, 3.0, 11.7, 11.95, 0, 0.22, "trim"); fb(-2.9, 2.9, 11.95, 14.0, 0, 0.12, "marble"); fb(-3.0, 3.0, 14.0, 14.3, 0, 0.22, "trim");
    for (let line = 0; line < 2; line++) { const y = 13.25 - line * 0.72; let x = -2.55; let k = 0; while (x < 2.45) { const w = 0.1 + 0.16 * h1j(k + line * 31 + (north ? 0 : 97), 3.7); if (h1j(k, line + (north ? 1 : 5)) > 0.18) fb(x, Math.min(2.55, x + w), y - 0.42, y, 0.12, 0.16, G); x += w + 0.08; k++; } }
    // the crowning cornice, a blocking course, gilded finials on the pedestals
    fb(-HW - 0.05, HW + 0.05, 14.3, 14.5, 0, 0.45, "trim"); both(COLX - 0.62, HW + 0.05, 14.3, 14.5, 0, 1.05, "trim");
    fb(-HW - 0.05, HW + 0.05, 14.5, 14.75, 0, 0.6, "trim"); both(COLX - 0.62, HW + 0.05, 14.5, 14.75, 0, 1.2, "trim"); fb(-HW - 0.05, HW + 0.05, 14.75, 14.82, 0, 0.5, G);
    fb(-HW, HW, 15.0, 15.7, -0.4, 0, "stone"); fb(-HW, HW, 15.7, 15.82, -0.45, 0.05, "trim");
    for (const s of [-1, 1]) { const c = s * COLX, w = 0.3; fb(c - 0.4, c + 0.4, 15.0, 15.35, w - 0.4, w + 0.4, "trim"); fb(c - 0.28, c + 0.28, 15.35, 15.55, w - 0.28, w + 0.28, G); fb(c - 0.2, c + 0.2, 15.55, 16.25, w - 0.2, w + 0.2, G); fb(c - 0.28, c + 0.28, 15.75, 16.05, w - 0.28, w + 0.28, G); fb(c - 0.08, c + 0.08, 16.25, 16.75, w - 0.08, w + 0.08, G); }
    fb(-0.5, 0.5, 15.82, 16.4, -0.3, 0.1, "trim"); fb(-0.3, 0.3, 16.4, 16.6, -0.2, 0.0, G); // a crest over the keystone
  }
  // the roof: a stone terrace inside the parapets
  B.box(-HW, TOP, zb + 0.4, HW, TOP + 0.3, z0 - 0.4, "stone", 0.5);

  // the vault: moulded transverse ribs on pilaster strips, gilded bosses between them, lamps hung from the crown
  const RIBS = [z0 - 4.6, z0 - 7.0, z0 - 9.4, zb + 1.2];
  for (const zr of RIBS) {
    const n = Math.round(2 * AW / CELL), nv = Math.round(AW / CELL), g = new Uint8Array(n * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < n; i++) { const dx = (i + 0.5) * CELL - AW, dy = (j + 0.5) * CELL, d = Math.hypot(dx, dy); if (d >= AW - 0.16 && d < AW) g[j * n + i] = 1; }
    greedy(g, n, nv, (L, i0, j0, i1, j1) => B.box(-AW + i0 * CELL, SP + j0 * CELL, zr - 0.25, -AW + i1 * CELL, SP + j1 * CELL, zr + 0.25, "trim"));
    for (const s of [-1, 1]) { B.box(s * (AW - 0.16), 0, zr - 0.3, s * AW, SP, zr + 0.3, "trim"); B.box(s * (AW - 0.22), SP - 0.3, zr - 0.35, s * AW, SP, zr + 0.35, "trim"); }
  }
  for (let k = 0; k < RIBS.length - 1; k++) {
    const za = RIBS[k + 1] + 0.25, zz = RIBS[k] - 0.25, zm = (za + zz) / 2;
    for (const a of [Math.PI / 6, Math.PI / 3, Math.PI / 2, Math.PI * 2 / 3, Math.PI * 5 / 6]) { const x = Math.cos(a) * (AW - 0.04), y = SP + Math.sin(a) * (AW - 0.04); for (const z of [zm - (zz - za) / 4, zm + (zz - za) / 4]) B.box(x - 0.09, y - 0.09, z - 0.09, x + 0.09, y + 0.09, z + 0.09, G); }
    if (k === 1 || k === 2) { B.box(-0.01, CROWN - 2.2, zm - 0.01, 0.01, CROWN - 0.05, zm + 0.01, "iron"); B.box(-0.2, CROWN - 2.75, zm - 0.2, 0.2, CROWN - 2.2, zm + 0.2, "lamp"); B.box(-0.24, CROWN - 2.25, zm - 0.24, 0.24, CROWN - 2.15, zm + 0.24, G); B.box(-0.24, CROWN - 2.82, zm - 0.24, 0.24, CROWN - 2.72, zm + 0.24, G); B.lights.push([0, CROWN - 2.5, zm]); }
  }
  // the iron gates, opened back against the vault's walls by the canal mouth, gilt spear heads
  for (const s of [-1, 1]) {
    const x = s * (AW - 0.3), za = z0 - 3.75, zz = za - (AW - 0.35);
    for (let z = za; z > zz; z -= 0.15) { B.box(x - 0.016, 0.05, z - 0.016, x + 0.016, 4.9, z + 0.016, "iron"); B.box(x - 0.035, 4.9, z - 0.035, x + 0.035, 5.1, z + 0.035, G); }
    for (const y of [0.2, 1.4, 2.6, 4.6]) B.box(x - 0.025, y, zz, x + 0.025, y + 0.06, za, "iron");
  }
}

function furnish(B, R, S) {
  const MAPI = { stone: "i_wall", marble: "i_plaster", mosaic: "i_wall", gold: "i_fire", dark: "i_metal", iron: "i_metal", lamp: "i_fire", stream: "i_metal" };
  const box0 = B.box; B.box = function (x0, y0, z0, x1, y1, z1, m, t) { return box0.call(B, x0, y0, z0, x1, y1, z1, MAPI[m] || m, t); };
  if (GAME) fitRooms(B);
  const k0 = B.b.length / 8;
  try { furnish0(B, R, S); if (GAME) furnishMore(B, R, S); } finally { B.box = box0; if (GAME) (B.kept || (B.kept = [])).push([k0, B.b.length / 8]); }
}
function furnish0(B, R, S) {
  const table = (x, z, along, len) => { const [hx, hz] = along ? [len / 2, 0.45] : [0.45, len / 2]; B.box(x - hx, 0.74, z - hz, x + hx, 0.8, z + hz, "i_wood"); for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + sx * (hx - 0.15) - 0.05, 0.05, z + sz * (hz - 0.12) - 0.05, x + sx * (hx - 0.15) + 0.05, 0.74, z + sz * (hz - 0.12) + 0.05, "i_wood");
    for (const sd of [-1, 1]) { const [bx, bz] = along ? [x, z + sd * 0.75] : [x + sd * 0.75, z]; const [bhx, bhz] = along ? [hx, 0.16] : [0.16, hz]; B.box(bx - bhx, 0.42, bz - bhz, bx + bhx, 0.47, bz + bhz, "i_wood"); B.box(bx - bhx + 0.1, 0.05, bz - bhz, bx - bhx + 0.18, 0.42, bz + bhz, "i_wood"); B.box(bx + bhx - 0.18, 0.05, bz - bhz, bx + bhx - 0.1, 0.42, bz + bhz, "i_wood"); } };
  const barrel = (x, z, y = 0.05, r = 0.38) => { disc(B, x, z, r, y, y + 0.9, "i_wood"); for (const yy of [0.15, 0.7]) disc(B, x, z, r + 0.02, y + yy, y + yy + 0.05, "i_metal"); };
  const lamp = (x, y, z) => { B.box(x - 0.12, y, z - 0.12, x + 0.12, y + 0.3, z + 0.12, "lamp"); B.lights.push([x, y + 0.1, z, 2]); };
  const walls = (r, h, t) => { B.box(r.x0, 0.05, r.z0, r.x1, 0.15, r.z1, "i_floor"); if (GAME) return; for (const [a, b, c, d] of [[r.x0, r.z0, r.x1, r.z0 + t], [r.x0, r.z1 - t, r.x1, r.z1], [r.x0, r.z0, r.x0 + t, r.z1], [r.x1 - t, r.z0, r.x1, r.z1]]) B.box(a, 0, b, c, h, d, "i_wall"); };
  for (const r of B.rooms) {
    if (r.kind === "inn") { // the taproom: hearth on the back wall, long tables, a counter with casks, a stair up
      walls(r, 1.3, 0.85); const cz = (r.z0 + r.z1) / 2;
      B.box(r.x0 + 0.85, 0.15, cz - 1.8, r.x0 + 2.2, 3.8, cz - 1.4, "stone"); B.box(r.x0 + 0.85, 0.15, cz + 1.4, r.x0 + 2.2, 3.8, cz + 1.8, "stone"); B.box(r.x0 + 0.85, 2.6, cz - 1.8, r.x0 + 2.4, 3.8, cz + 1.8, "stone");
      B.box(r.x0 + 0.9, 0.15, cz - 1.4, r.x0 + 1.9, 0.5, cz + 1.4, "dark"); B.box(r.x0 + 1.1, 0.5, cz - 0.9, r.x0 + 1.7, 1.0, cz + 0.9, "i_fire"); B.lights.push([r.x0 + 2.4, 0.9, cz, 3]);
      for (const z of [r.z0 + 2.6, r.z0 + 5.8, r.z0 + 9.0]) if (z < r.z1 - 1.5) table(r.x0 + 6.2, z, true, 3.6);
      B.box(r.x1 - 3.2, 0.15, r.z1 - 4.6, r.x1 - 2.6, 1.15, r.z1 - 0.9, "i_wood"); B.box(r.x1 - 3.4, 1.15, r.z1 - 4.7, r.x1 - 2.5, 1.22, r.z1 - 0.85, "i_wood");
      for (let k = 0; k < 4; k++) barrel(r.x0 + 1.4 + k * 0.82, r.z1 - 1.4);
      for (let k = 0; k < 3; k++) barrel(r.x0 + 1.8 + k * 0.82, r.z1 - 1.4, 0.95, 0.36);
      for (let k = 0; k < 14; k++) B.box(r.x0 + 0.9 + k * 0.45, 0.15, r.z0 + 0.9, r.x0 + 1.4 + k * 0.45, 0.15 + (k + 1) * 0.32, r.z0 + 1.9, "i_wood");
      for (const z of [r.z0 + 3.2, r.z0 + 7.2]) { lamp(r.x0 + 6.2, 2.6, z); B.box(r.x0 + 6.18, 2.9, z - 0.02, r.x0 + 6.22, 5.4, z + 0.02, "i_metal"); }

      B.box(r.x0 + 3.5, 0.16, cz - 1.6, r.x0 + 5.0, 0.17, cz + 1.6, "i_cloth");
    }
    if (r.kind === "smith") { // the smithy: forge and hood, bellows, anvil, quench trough, racks of blades, coal
      walls(r, 1.3, 0.7); const cx = (r.x0 + r.x1) / 2, bz = r.z1 - 0.7;
      B.box(cx - 1.6, 0.15, bz - 1.8, cx + 1.6, 1.0, bz, "stone"); B.box(cx - 1.0, 1.0, bz - 1.4, cx + 1.0, 1.15, bz - 0.3, "dark"); B.box(cx - 0.7, 1.1, bz - 1.2, cx + 0.7, 1.4, bz - 0.5, "i_fire"); B.lights.push([cx, 1.6, bz - 0.9, 3]);
      for (let k = 0; k < 8; k++) { const hw = 1.8 - k * 0.16; B.box(cx - hw, 2.6 + k * 0.35, bz - 1.9 + k * 0.1, cx + hw, 2.95 + k * 0.35, bz, "stone"); }
      B.box(cx + 1.7, 0.15, bz - 1.6, cx + 2.9, 0.9, bz - 0.4, "i_wood"); B.box(cx + 1.8, 0.9, bz - 1.5, cx + 2.8, 1.0, bz - 0.5, "i_cloth");
      const ax = cx - 0.2, az = bz - 4.2; B.box(ax - 0.3, 0.15, az - 0.3, ax + 0.3, 0.7, az + 0.3, "i_wood"); B.box(ax - 0.18, 0.7, az - 0.15, ax + 0.18, 0.85, az + 0.15, "i_metal"); B.box(ax - 0.55, 0.85, az - 0.18, ax + 0.45, 1.05, az + 0.18, "i_metal"); B.box(ax + 0.45, 0.9, az - 0.06, ax + 0.75, 1.0, az + 0.06, "i_metal");
      B.box(r.x0 + 0.8, 0.15, az - 1.4, r.x0 + 1.6, 0.8, az + 1.0, "stone"); B.box(r.x0 + 0.9, 0.7, az - 1.3, r.x0 + 1.5, 0.75, az + 0.9, "stream");
      for (let k = 0; k < 7; k++) { const z = r.z0 + 4.4 + k * 0.6; if (z > r.z1 - 1) break; B.box(r.x1 - 0.85, 0.5, z, r.x1 - 0.75, 2.2 + (k % 3) * 0.2, z + 0.06, "i_metal"); B.box(r.x1 - 0.95, 0.4, z - 0.1, r.x1 - 0.7, 0.5, z + 0.16, "i_wood"); }
      B.box(r.x1 - 0.9, 0.4, r.z0 + 4.2, r.x1 - 0.7, 0.5, r.z1 - 1, "i_wood"); B.box(r.x1 - 0.9, 2.3, r.z0 + 4.2, r.x1 - 0.7, 2.4, r.z1 - 1, "i_wood");
      for (let k = 0; k < 6; k++) { const s = 0.5 - k * 0.07; B.box(r.x0 + 1.4 - s, 0.15 + k * 0.12, bz - 1.2 - s, r.x0 + 1.4 + s, 0.27 + k * 0.12, bz - 1.2 + s, "dark"); }
    }
    if (r.kind === "hall") { // the great hall: two colonnades, a dais at the back, and the stair down to the vaults (the stash)
      walls(r, 1.3, 1.2); B.box(r.x0 + 1.2, 0.15, r.z0 + 1.2, r.x1 - 1.2, 0.18, r.z1 - 1.2, "mosaic");
      for (const x of [-7.5, 7.5]) for (let z = r.z0 + (GAME ? 3 : 4); z < r.z1 - 3; z += 4) column(B, x, 0.18, z, 0.55, 9, "marble");
      for (let s = 0; s < 3; s++) B.box(-6, 0.18 + s * 0.3, r.z1 - 5 + s * 0.6, 6, 0.48 + s * 0.3, r.z1 - 1.2, "marble");
      B.box(-1, 1.08, r.z1 - 3, 1, 2.2, r.z1 - 2, "i_wood"); B.box(-1, 2.2, r.z1 - 2.2, 1, 3.6, r.z1 - 2, "i_wood"); B.box(-1.05, 3.6, r.z1 - 2.3, 1.05, 3.8, r.z1 - 1.9, "gold");
      for (const x of [-4.5, 4.5]) { B.box(x - 0.6, 1.08, r.z1 - 1.5, x + 0.6, 5.5, r.z1 - 1.3, "i_cloth"); }
      const vx = -11.5, vz = r.z1 - 7; B.box(vx - 2.2, 0.0, vz - 3.5, vx + 2.2, 0.17, vz + 3.5, "dark");
      for (let k = 0; k < 7; k++) B.box(vx - 1.8, -0.1 - k * 0.2, vz - 3.3 + k * 0.5, vx + 1.8, 0.1 - k * 0.2, vz + 3.3, "stone");
      for (let x = vx - 2.1; x <= vx + 2.1; x += 0.35) B.box(x - 0.04, 0.17, vz - 3.55, x + 0.04, 1.4, vz - 3.45, "iron");
      B.box(vx - 2.2, 1.3, vz - 3.6, vx + 2.2, 1.45, vz - 3.4, "iron");
      for (let k = 0; k < 3; k++) { const x = 11.5, z = r.z1 - 4 - k * 1.4; B.box(x - 0.7, 0.18, z - 0.45, x + 0.7, 0.95, z + 0.45, "i_wood"); B.box(x - 0.72, 0.5, z - 0.47, x + 0.72, 0.6, z + 0.47, "i_metal"); }
      for (const [x, z] of [[-7.5, r.z0 + 8], [7.5, r.z0 + 8], [-7.5, r.z0 + 16], [7.5, r.z0 + 16]]) lamp(x, GAME ? 5.4 : 7.5, z);
    }
  }
}
// The first span, floors 1 to 4 inside the Tower: a city within the city. Terraced tenements climb the inner wall of each
// floor, their roofs a stair you scale; decks with great openings; bridges over the void; inhabited at the foot, more
// ruined as it rises; on the fourth floor, the royal palace with its high towers under the vault.
function h1j(a, b) { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); }
function firstSpan(B, R, S) {
  B.spanLabels = [];
  const cz = TZ, RI = 39 * TK, YK = [8.4, 100, 196, 292, 388], RO = [0, 16, 20, 0, 9];
  const at = (a, r) => [Math.cos(a) * r, cz + Math.sin(a) * r];
  const TR = [48 * TK, 45 * TK, 42.5 * TK, 40 * TK], FM = ["keep", "keep2", "keep", "keep"];
  const P3 = (a, r, y) => [Math.cos(a) * r, y, cz + Math.sin(a) * r];
  // a solid annular sector, r0..r1, a0..a1, y0..y1 (closed, so the cutaway can fill it)
  const sector = (r0, r1, a0, a1, y0, y1, mat) => { if (a1 - a0 < 1e-4 || y1 - y0 < 1e-3) return;
    if (GAME) { // (Clash) as boxes: the 1 m cells whose middles are in it, merged into runs along z
      const am = (a0 + a1) / 2, hw = (a1 - a0) / 2, inA = (x, z) => Math.abs(Math.atan2(Math.sin(Math.atan2(z, x) - am), Math.cos(Math.atan2(z, x) - am))) <= hw;
      const n1 = Math.ceil(r1); for (let i = -n1; i < n1; i++) { let run = null; for (let j = -n1; j <= n1; j++) { const x = i + 0.5, z = j + 0.5, d = Math.hypot(x, z), on = j < n1 && d >= r0 && d < r1 && inA(x, z);
        if (on && run === null) run = j; if (!on && run !== null) { B.box(i, y0, cz + run, i + 1, y1, cz + j, mat); run = null; } } }
      return; }
    const n = Math.max(1, Math.ceil((a1 - a0) / 0.045)), m = MAT[mat];
    for (let i = 0; i < n; i++) { const b0 = a0 + (a1 - a0) * i / n, b1 = a0 + (a1 - a0) * (i + 1) / n, c0 = [Math.cos(b0), 0, Math.sin(b0)], c1 = [Math.cos(b1), 0, Math.sin(b1)];
      B.tris.push({ p: [P3(b0, r1, y0), P3(b1, r1, y0), P3(b1, r1, y1), P3(b0, r1, y1)], n: [c0, c1, c1, c0], mat: m });
      B.tris.push({ p: [P3(b1, r0, y0), P3(b0, r0, y0), P3(b0, r0, y1), P3(b1, r0, y1)], n: [c1.map((v) => -v), c0.map((v) => -v), c0.map((v) => -v), c1.map((v) => -v)], mat: m });
      B.tris.push({ p: [P3(b0, r0, y1), P3(b0, r1, y1), P3(b1, r1, y1), P3(b1, r0, y1)], n: [0, 1, 0], mat: m });
      B.tris.push({ p: [P3(b1, r0, y0), P3(b1, r1, y0), P3(b0, r1, y0), P3(b0, r0, y0)], n: [0, -1, 0], mat: m }); }
    B.tris.push({ p: [P3(a0, r1, y0), P3(a0, r0, y0), P3(a0, r0, y1), P3(a0, r1, y1)], n: [Math.sin(a0), 0, -Math.cos(a0)], mat: m });
    B.tris.push({ p: [P3(a1, r0, y0), P3(a1, r1, y0), P3(a1, r1, y1), P3(a1, r0, y1)], n: [-Math.sin(a1), 0, Math.cos(a1)], mat: m }); };
  // hanging gardens: green strands down from a ledge at radius r, tapering, with flowers in them
  const drape = (r, y, a0, a1, dens, lmax) => { const n = Math.floor((a1 - a0) * r / 0.8);
    for (let i = 0; i < n; i++) { if (R() > dens * (GAME ? 0.5 : 1)) continue; const a = a0 + (i + R()) / n * (a1 - a0), [x, z] = at(a, r), len = 2 + R() * R() * lmax, th = 0.35 + R() * 0.3;
      if (GAME) { B.box(x - th * 0.7, y - len * 0.8, z - th * 0.7, x + th * 0.7, y, z + th * 0.7, "leaf", R()); R(); R(); } else { B.box(x - th, y - len * 0.45, z - th, x + th, y, z + th, "leaf", R()); B.box(x - th * 0.6, y - len * 0.8, z - th * 0.6, x + th * 0.6, y - len * 0.45, z + th * 0.6, "leaf", R()); B.box(x - 0.15, y - len, z - 0.15, x + 0.15, y - len * 0.8, z + 0.15, "leaf", R()); }
      if (R() < 0.3 && !GAME) { const fy = y - R() * len * 0.6; B.box(x - th - 0.05, fy, z - th - 0.05, x + th + 0.05, fy + 0.4, z + th + 0.05, R() < 0.5 ? "flower" : "flower2", R()); } } };
  // the frame: twelve bays of colossal piers; per floor a great arch, a gallery, then paired arches under the deck
  const NB = 12 * TK, BAY = Math.PI * 2 / NB, OFF = Math.PI / 2 - BAY / 2;
  const arch = (r0, r1, c, hw, ys, ytop, mat) => { const rise = hw * r0, n = 10;
    for (let j = 0; j < n; j++) { const ya = ys + rise * j / n, yb = ys + rise * (j + 1) / n, tt = (j + 0.5) / n, w = hw * Math.sqrt(1 - tt * tt); sector(r0, r1, c - hw, c - w, ya, yb, mat); sector(r0, r1, c + w, c + hw, ya, yb, mat); }
    sector(r0, r1, c - hw, c + hw, ys + rise, ytop, mat); return ys + rise; };
  for (let k = 0; k < 4; k++) {
    const y0 = k === 0 ? 40 : YK[k], y1 = YK[k + 1] - 5, ro = TR[k], m = FM[k], ph = 3.1 / RI, hwA = BAY / 2 - ph;
    if (k === 0) { const gw = 0.215 / TK; sector(RI, TR[0], OFF + BAY / 2 + gw, OFF + BAY / 2 + Math.PI * 2 - gw, 0, 40, "keep"); sector(RI, TR[0], OFF + BAY / 2 - gw, OFF + BAY / 2 + gw, 37.4, 40, "keep"); }
    for (let j = 0; j < NB; j++) { const p = OFF + j * BAY, c = p + BAY / 2;
      sector(RI, ro, p - ph, p + ph, y0, y1, m);
      sector(ro, ro + 2.6, p - ph * 0.62, p + ph * 0.62, y0, y1 - 3, m); sector(ro, ro + 3.4, p - ph * 0.75, p + ph * 0.75, y1 - 3, y1, "trim");
      if (k === 0) { arch(RI, ro, c, hwA, y1 - 7 - hwA * RI, y1, m); drape(ro + 0.3, y1, c - hwA, c + hwA, 0.5, 14); continue; }
      const gal = arch(RI, ro, c, hwA, y0 + 46, y0 + 46 + hwA * RI + 6, m) + 6;
      sector(ro, ro + 1.6, c - hwA - ph, c + hwA + ph, gal - 1.2, gal, "trim"); // the gallery ledge outside
      const mh = 1.5 / RI, sw = (hwA - mh) / 2;
      sector(RI + 0.6, ro - 0.6, c - mh, c + mh, gal, y1 - 2, m);
      for (const e of [-1, 1]) arch(RI, ro, c + e * (mh + sw), sw, y1 - 4 - sw * RI, y1, m);
      const lush = [0, 0.75, 0.6, 0.85][k]; drape(ro + 1.5, gal - 1.2, c - hwA - ph, c + hwA + ph, lush, k >= 2 ? 26 : 16); drape(ro + 0.3, y1, c - hwA, c + hwA, lush * 0.7, 12);
      for (let i = 0; i < 4; i++) { const a = c - hwA + (i + 0.5) / 4 * hwA * 2, [x, z] = at(a, ro + 0.8); B.box(x - 0.6, gal, z - 0.6, x + 0.6, gal + 0.8, z + 0.6, "stone"); B.box(x - 0.7, gal + 0.8, z - 0.7, x + 0.7, gal + 1.6 + R(), z + 0.7, "leaf", R()); }
      if (k === 1 || k === 2) { const [lx, lz] = at(c, ro + 1.2); B.box(lx - 0.2, gal, lz - 0.2, lx + 0.2, gal + 0.6, lz + 0.2, k === 1 ? "lamp" : "dark"); if (k === 1) B.lights.push([lx, gal + 0.4, lz]); }
    }
  }
  // decks: an annulus of 0.5 m rows out to the rim beyond the frame, with holes (x0, z0, x1, z1) for the climbs
  const deck = (y, ro, holes, th, rd) => {
    for (let z = -rd; z < rd; z += 0.5) { const zz = z + 0.25, o = Math.sqrt(Math.max(0, rd * rd - zz * zz)); if (o <= 0) continue; const ii = ro > Math.abs(zz) ? Math.sqrt(ro * ro - zz * zz) : 0;
      let segs = ii > 0 ? [[-o, -ii], [ii, o]] : [[-o, o]];
      for (const [hx0, hz0, hx1, hz1] of holes) if (cz + zz > hz0 && cz + zz < hz1) segs = segs.flatMap(([a, b]) => (hx1 <= a || hx0 >= b) ? [[a, b]] : [[a, Math.max(a, hx0)], [Math.min(b, hx1), b]].filter(([p, q]) => q - p > 0.2));
      for (const [a, b] of segs) { B.box(a, y - th, cz + z, b, y - 0.6, cz + z + 0.5, "stone"); B.box(a, y - 0.6, cz + z, b, y, cz + z + 0.5, "flags"); } }
    for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * Math.PI * 2, r0 = Math.max(ro, 2), [x, z] = at(a, (r0 + RI) / 2); obox(B, x, z, a, (RI - r0) / 2, 0.9, y - th - 3.2, y - th, "stone"); }
    if (ro > 0) { const n = Math.ceil(ro * 2 * Math.PI / 1.2); for (let i = 0; i < n; i++) { const [x, z] = at(i / n * Math.PI * 2, ro + 0.4); B.box(x - 0.35, y, z - 0.35, x + 0.35, y + 1.1, z + 0.35, "stone"); } }
  };
  // the spiral quarter: tower houses wound round the frame, each roof a little higher than the last, one turn a floor
  const RC = RI - 4.6, SPAN = Math.PI * 2 - 0.95, spiral = [];
  { let s0 = Math.PI / 2 + 0.5; for (let k = 0; k < 3; k++) { const n = Math.floor(SPAN * RC / 8.3), hs = [];
    for (let i = 0; i < n; i++) { const a = s0 + (i + 0.5) / n * SPAN, [x, z] = at(a, RC), top = YK[k] + (i + 1) / n * (YK[k + 1] - YK[k]); hs.push({ a, x, z, top }); }
    spiral.push(hs); s0 += SPAN; } }
  const climbs = GAME ? [[Math.PI / 2 + 0.3, 0]] : [[spiral[0][spiral[0].length - 1].a + 0.47, 1], [spiral[1][spiral[1].length - 1].a + 0.47, 2], [2.9, 3]]; // [angle, level]: scaffolds in the spiral's gap
  if (GAME) B.climbs = climbs.map(([a, k]) => [...at(a, RI - 4), YK[k], YK[k + 1]]); // (Clash) where tools/tower-city.mjs puts its stair tower
  for (let k = 1; k < 5; k++) { const holes = climbs.filter(([, kk]) => kk === k - 1).map(([a]) => { const [x, z] = at(a, RI - 4); return [x - 3.5, z - 3.5, x + 3.5, z + 3.5]; });
    if (k <= (GAME ? 1 : 3)) { const h = spiral[k - 1][spiral[k - 1].length - 1]; holes.push([h.x - 4.2, h.z - 4.2, h.x + 4.2, h.z + 4.2]); }
    if (GAME && k >= 2) holes.push([20.9, cz + 6, 24.9, cz + 24.9]);
    deck(YK[k], RO[k], holes, k === 4 ? 6 : 5, TR[k - 1] + 2.4); }
  // the decks' rims: balustrades with gaps, planters and trees, lamps, and the gardens hanging down the face
  for (let k = 1; k < 4; k++) { const rd = TR[k - 1] + 2.4, y = YK[k], n = Math.floor(2 * Math.PI * rd / 1.3), lush = [0, 0.9, 0.75, 0.95][k];
    for (let i = 0; i < n; i++) { if (R() < 0.08 * k) continue; const [x, z] = at(i / n * Math.PI * 2, rd - 0.4); B.box(x - 0.3, y, z - 0.3, x + 0.3, y + 1.1, z + 0.3, "stone"); }
    drape(rd + 0.1, y - 5, 0, Math.PI * 2, lush, k === 3 ? 40 : 30);
    for (let j = 0; j < NB; j++) { const c = OFF + (j + 0.5) * BAY;
      for (const e of [-0.12, 0.12]) { const [x, z] = at(c + e, rd - 2.4); B.box(x - 1.2, y, z - 1.2, x + 1.2, y + 0.9, z + 1.2, "stone"); B.box(x - 1.1, y + 0.9, z - 1.1, x + 1.1, y + 1.5 + R(), z + 1.1, "leaf", R()); }
      if (j % 3 === k % 3) { const [x, z] = at(c, rd - 3.2); tree(B, x, y, z, R); }
      if (k === 1 || (k === 2 && j % 2 === 0)) { const [x, z] = at(OFF + j * BAY, rd - 1); B.box(x - 0.1, y, z - 0.1, x + 0.1, y + 3.4, z + 0.1, "iron"); B.box(x - 0.3, y + 3.4, z - 0.3, x + 0.3, y + 4.0, z + 0.3, "lamp"); B.lights.push([x, y + 3.7, z]); } } }
  // the plinth's own crown of gardens, and greenery down the inner openings of the decks
  for (let k = 1; k < 4; k++) if (RO[k] > 0) drape(RO[k] + 0.2, YK[k] - 5, 0, Math.PI * 2, 0.5, 18);
  // a tenement: storeys of windows facing the axis; whole and lit low down, ruined higher up
  const tenement = (x, z, w, y0, h, k, force) => {
    const q = [0.04, 0.3, 0.62, 0.5][k], ruin = !force && R() < q, dx = -x, dz = cz - z, fx = Math.abs(dx) > Math.abs(dz), sgn = fx ? Math.sign(dx) : Math.sign(dz);
    const mats = k === 0 ? ["wall", "wall2", "bands"] : k === 1 ? ["wall", "brick", "stone"] : ["stone", "brick", "grime"];
    const m = mats[Math.floor(R() * mats.length)];
    let top = y0 + h;
    if (ruin) top = y0 + h * (0.45 + 0.4 * R());
    const face = (u0, u1, v0, v1, mat) => fx ? B.box(x + sgn * w - 0.15, v0, z + u0, x + sgn * w + 0.15, v1, z + u1, mat) : B.box(x + u0, v0, z + sgn * w - 0.15, x + u1, v1, z + sgn * w + 0.15, mat);
    const hollow = !force && k >= 1 && (ruin || R() < 0.35);
    if (!hollow) B.box(x - w, y0, z - w, x + w, top, z + w, m, R());
    else { // a dungeon: thin walls, floors with fallen holes, a stair per storey, and a breach in the face toward the void
      const t = 0.6, L = (a, b) => fx ? [x + a, z + b] : [x + b, z + a]; // (along axis-normal, along face)
      // back and side walls whole
      { const [bx, bz] = L(-sgn * w, 0); if (fx) B.box(bx - (sgn > 0 ? 0 : t), y0, z - w, bx + (sgn > 0 ? t : 0), top, z + w, m); else B.box(x - w, y0, bz - (sgn > 0 ? 0 : t), x + w, top, bz + (sgn > 0 ? t : 0), m); }
      for (const e of [-1, 1]) { if (fx) B.box(x - w, y0, z + e * w - (e > 0 ? t : 0), x + w, top, z + e * w + (e < 0 ? t : 0), m); else B.box(x + e * w - (e > 0 ? t : 0), y0, z - w, x + e * w + (e < 0 ? t : 0), top, z + w, m); }
      // the face: 1.2 x 1.1 m cells, windows left open, a ragged breach
      const bu = (R() - 0.5) * w, bv = y0 + (top - y0) * (0.2 + 0.5 * R()), br = 2.5 + R() * 4;
      for (let u = -w; u < w - 0.01; u += 1.2) for (let v = y0; v < top - 0.01; v += 1.1) { const uu = u + 0.6, vv = v + 0.55, sto = (vv - y0) % 4.4;
        if (Math.hypot((uu - bu) * 1.2, vv - bv) < br * (0.7 + 0.5 * h1j(uu, vv))) continue;
        if (Math.abs(Math.abs(uu) - w * 0.55) < 0.7 && sto > 1.6 && sto < 3.6 && vv > y0 + 4) continue;
        if (Math.abs(uu) < 0.9 && vv < y0 + 3.2) continue;
        const f0 = sgn * w - (sgn > 0 ? t : 0), f1 = f0 + t; if (fx) B.box(x + f0, v, z + u, x + f1, Math.min(top, v + 1.1), z + Math.min(w, u + 1.2), m); else B.box(x + u, v, z + f0, x + Math.min(w, u + 1.2), Math.min(top, v + 1.1), z + f1, m); }
      // floors every storey, some fallen through; a stair against the back wall
      for (let v = y0 + 4.4; v < top - 1; v += 4.4) { const hole = R() < 0.5; const hq = R() < 0.5 ? -1 : 1;
        if (!hole) B.box(x - w + t, v - 0.3, z - w + t, x + w - t, v, z + w - t, "boat");
        else if (fx) B.box(x - w + t, v - 0.3, hq > 0 ? z - w + t : z, x + w - t, v, hq > 0 ? z : z + w - t, "boat"); else B.box(hq > 0 ? x - w + t : x, v - 0.3, z - w + t, hq > 0 ? x : x + w - t, v, z + w - t, "boat");
        if (R() < 0.7) for (let i = 0; i < 11; i++) { const a = -w + t + 0.3 + i * 0.55, yy = v - 4.4 + (i + 1) * 0.4, [sx, sz] = L(-sgn * (w - t - 0.6), a); B.box(sx - (fx ? 0.6 : 0.27), yy - 0.2, sz - (fx ? 0.27 : 0.6), sx + (fx ? 0.6 : 0.27), yy, sz + (fx ? 0.27 : 0.6), "stone"); } }
      B.box(x - w + t, y0, z - w + t, x + w - t, y0 + 0.1, z + w - t, "boat");
      for (let i = 0; i < 8; i++) { const s2 = 0.3 + R() * 0.7, rx = x + (R() - 0.5) * (2 * w - 2), rz = z + (R() - 0.5) * (2 * w - 2); B.box(rx - s2, y0, rz - s2, rx + s2, y0 + s2, rz + s2, m); }
    }
    // the face toward the axis: windows by storey, a door
    if (!hollow) face(-1, 1, y0, y0 + 3.2, k < 2 ? "door" : "dark");
    if (!hollow) for (let v = y0 + 5; v < top - 2.5; v += 4.4) for (const u of [-w * 0.55, w * 0.55]) {
      const lit = k === 0 ? R() < 0.7 : k === 1 ? R() < 0.25 : false; face(u - 0.6, u + 0.6, v, v + 2.2, lit ? "glass" : "dark"); face(u - 0.75, u + 0.75, v - 0.25, v, "trim"); }
    if (ruin) { // a broken top: stepped chunks, rubble at the foot, ivy hanging
      for (let i = 0; i < 4; i++) { const u = -w + (i + 0.5) * w / 2; const hh = R() * 5; if (fx) B.box(x - w, top, z + u - w / 4, x + w, top + hh, z + u + w / 4, m); else B.box(x + u - w / 4, top, z - w, x + u + w / 4, top + hh, z + w, m); }
      for (let i = 0; i < 6; i++) { const rx = x + sgn * (fx ? w + 1 + R() * 3 : 0) + (fx ? 0 : (R() - 0.5) * 2 * w), rz = z + sgn * (fx ? 0 : w + 1 + R() * 3) + (fx ? (R() - 0.5) * 2 * w : 0), s = 0.4 + R() * 1.1; B.box(rx - s, y0, rz - s, rx + s, y0 + s * 1.2, rz + s, m); }
    } else if (force || R() < 0.55 || k >= 2) { // a flat roof with a parapet: a terrace to walk
      B.box(x - w - 0.2, top, z - w - 0.2, x + w + 0.2, top + 0.4, z + w + 0.2, "trim");
      for (const [a0, a1, b0, b1] of [[-w, w, -w, -w + 0.4], [-w, w, w - 0.4, w], [-w, -w + 0.4, -w, w], [w - 0.4, w, -w, w]]) B.box(x + a0, top + 0.4, z + b0, x + a1, top + 1.3, z + b1, m);
      if (k === 0 && R() < 0.4) { B.box(x - 1.5, top + 0.4, z - 1.5, x + 1.5, top + 3, z + 1.5, m); }
    } else { let a = w + 0.5, y = top; for (let s2 = 0; s2 < 30 && a > 0.3; s2++) { B.box(x - a, y, z - a, x + a, y + 0.42, z + a, k === 0 ? "roofA" : "roofB"); a -= 0.6; y += 0.42; } }
    if (k >= 2 && R() < 0.5) { const n = 2 + Math.floor(R() * 4); for (let i = 0; i < n; i++) { const u = (R() - 0.5) * 2 * w, len = 3 + R() * 14; face(u - 0.25, u + 0.25, top - len, top, "leaf"); } }
    if (k === 0 && R() < 0.5) { const [lx, lz] = fx ? [x + sgn * (w + 0.4), z + 1.4] : [x + 1.4, z + sgn * (w + 0.4)]; B.box(lx - 0.15, y0 + 3.4, lz - 0.15, lx + 0.15, y0 + 3.9, lz + 0.15, "lamp"); B.lights.push([lx, y0 + 3.6, lz]); }
    return { top, x, z, w, fx, sgn };
  };
  const HT = [[62, 46, 32, 18], [60, 44, 30, 16], [58, 42, 26, 0], [0, 0, 0, 0]];
  for (let k = 0; k < (GAME ? 1 : 3); k++) for (let t = 1; t < 5; t++) {
    const rc = RI - 4.6 - t * 8.6; if (rc < RO[k] + 4) continue; const hBase = HT[k][Math.min(t, 3)]; if (!hBase) continue;
    const n = Math.floor(2 * Math.PI * rc / 9.2);
    for (let i = 0; i < n; i++) { const a = (i + (t % 2) * 0.5) / n * Math.PI * 2;
      if (k === 0 && Math.abs(a - Math.PI / 2) < 0.42) continue; // the gate court inside the portal
      if (R() < 0.14) continue; // alleys
      const [x, z] = at(a, rc); tenement(x, z, 3.7 + R() * 0.6, YK[k], hBase * (0.85 + 0.3 * R()), k);
    }
  }
  // the spiral's houses and the stairs from each roof up to the next
  for (let k = 0; k < (GAME ? 1 : 3); k++) { const hs = spiral[k];
    hs.forEach((h, i) => { const r = tenement(h.x, h.z, 3.9, YK[k], h.top - YK[k], k, true); h.r = r;
      if (k < 2 && R() < 0.5) { const [px, pz] = at(h.a - 0.04, RC + 2.2); B.box(px - 0.7, h.top + 0.4, pz - 0.7, px + 0.7, h.top + 1.0, pz + 0.7, "stone"); B.box(px - 0.6, h.top + 1.0, pz - 0.6, px + 0.6, h.top + 1.5 + R(), pz + 0.6, "leaf", R()); }
      if (k === 0 && i % 3 === 1) { const [lx, lz] = at(h.a, RC - 2.6); B.box(lx - 0.2, h.top + 1.3, lz - 0.2, lx + 0.2, h.top + 1.8, lz + 0.2, "lamp"); B.lights.push([lx, h.top + 1.5, lz]); }
      if (i + 1 >= hs.length) return; const nx = hs[i + 1], d = nx.top - h.top, st = Math.ceil(d / 0.4), ang = h.a + Math.PI / 2;
      for (let q = 0; q < st; q++) { const aa = h.a + (nx.a - h.a) * (0.1 + 0.85 * (q + 0.5) / st), [sx, sz] = at(aa, RC + 0.6); if (k === 2 && R() < 0.07) continue; obox(B, sx, sz, ang, 0.22, 1.1, h.top, h.top + (q + 1) * d / st, k === 0 ? "trim" : "stone"); } }); }
  { const h = spiral[0][8], [lx, lz] = at(h.a, RC); B.spanLabels.push(["The spiral quarter", lx, h.top + 6, lz]); }
  // scaffolds and stairs up the wall through the deck holes
  for (const [a, k] of climbs) { if (GAME) break; const first = climbs.find(([, ck]) => ck === k)[0] === a, [x, z] = at(a, RI - 4), y0 = YK[k] + (k === 3 ? 30 : 4), y1 = YK[k + 1] + 1.2, decay = k >= 2;
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) B.box(x + dx - 0.18, y0, z + dz - 0.18, x + dx + 0.18, y1 + (decay && R() < 0.5 ? -6 : 0), z + dz + 0.18, "timber");
    for (let y = y0 + 1; y < y1; y += 3) { const s = Math.floor((y - y0) / 3) % 4, ox = [-2.6, 0, 2.6, 0][s], oz = [0, -2.6, 0, 2.6][s];
      if (decay && R() < 0.2) continue; B.box(x + ox - (oz ? 2.6 : 0.5), y, z + oz - (ox ? 2.6 : 0.5), x + ox + (oz ? 2.6 : 0.5), y + 0.2, z + oz + (ox ? 2.6 : 0.5), "timber"); }
    for (let y = y0 + 3; y < y1; y += 6) for (const [ax, az, bx, bz] of [[-3, -3, 3, -2.8], [-3, 2.8, 3, 3], [-3, -3, -2.8, 3], [2.8, -3, 3, 3]]) B.box(x + ax, y, z + az, x + bx, y + 0.15, z + bz, "timber");
  }
  // bridges across the void, some fallen in the middle
  for (const [k, y, off, along, broken] of [[0, 54, -12, 0, false], [0, 40, 10, 1, false], [1, 146, 4, 0, true], [1, 128, -14, 1, false], [2, 238, 14, 0, true], [2, 220, -6, 1, true]]) {
    if (GAME && k > 0) continue; const L = Math.sqrt(RI * RI - off * off) - 1; const gap = broken ? [-3 - R() * 4, 2 + R() * 5] : null;
    for (let u = -L; u < L; u += 2) { if (gap && u > gap[0] && u < gap[1]) continue; const yy = y - 1.4 * Math.cos(u / L * Math.PI / 2) + 1.4;
      if (along === 0) { B.box(u, yy - 0.8, cz + off - 1.6, u + 2, yy, cz + off + 1.6, "stone"); B.box(u, yy, cz + off - 1.6, u + 2, yy + 1.1, cz + off - 1.2, "stone"); B.box(u, yy, cz + off + 1.2, u + 2, yy + 1.1, cz + off + 1.6, "stone"); }
      else { B.box(off - 1.6, yy - 0.8, cz + u, off + 1.6, yy, cz + u + 2, "stone"); B.box(off - 1.6, yy, cz + u, off - 1.2, yy + 1.1, cz + u + 2, "stone"); B.box(off + 1.2, yy, cz + u, off + 1.6, yy + 1.1, cz + u + 2, "stone"); } }
    if (gap) for (let i = 0; i < 10; i++) { const rx = along === 0 ? (gap[0] + gap[1]) / 2 + (R() - 0.5) * 8 : off + (R() - 0.5) * 6, rz = along === 0 ? cz + off + (R() - 0.5) * 6 : cz + (gap[0] + gap[1]) / 2 + (R() - 0.5) * 8, s = 0.6 + R(); B.box(rx - s, YK[k], rz - s, rx + s, YK[k] + s, rz + s, "stone"); }
  }
  // the gate court inside the portal: a passage through the wall, a well, the first lamps
  B.box(-7.5, 8.4, cz + RI - 0.5, 7.5, 8.45, cz + PORTAL + 0.5, "flags"); B.box(-8.2, 8.4 + 29, cz + RI - 0.5, 8.2, 8.4 + 31, cz + PORTAL - 1.5, "stone");
  for (const sx of [-1, 1]) B.box(sx * 7.5, 8.4, cz + RI - 0.5, sx * 8.2, 8.4 + 29, cz + PORTAL - 1.5, "stone");
  { const wz = cz + RI - 17; disc(B, 0, wz, 2.6, 8.4, 9.4, "stone"); disc(B, 0, wz, 2.0, 9.35, 9.45, "dark"); for (const sx of [-1, 1]) B.box(sx * 2 - 0.15, 9.4, wz - 0.15, sx * 2 + 0.15, 12, wz + 0.15, "timber"); B.box(-2.2, 12, wz - 0.15, 2.2, 12.3, wz + 0.15, "timber");
    for (const [lx, lz] of [[-6, cz + RI - 9], [6, cz + RI - 9], [-6, cz + RI - 25], [6, cz + RI - 25]]) { B.box(lx - 0.1, 8.4, lz - 0.1, lx + 0.1, 12, lz + 0.1, "iron"); B.box(lx - 0.25, 12, lz - 0.25, lx + 0.25, 12.6, lz + 0.25, "lamp"); B.lights.push([lx, 12.3, lz]); } }
  // the fourth floor: the royal palace on a raised platform, a throne hall, four high towers joined by bridges
  if (!GAME) { const y = YK[3], py = y + 6;
    for (let s = 0; s < 6; s++) disc(B, 0, cz, 24 - s * 0.8, y + s, y + s + 1, "stone");
    disc(B, 0, cz, 19.2, py - 0.4, py, "marble");
    { // the throne hall: thick walls, a great door, two rows of columns, the dais and the throne, and the king who never left it
      const T = 1.5; B.box(-11, py, cz - 7, 11, py + 22, cz - 7 + T, "keep2"); for (const e of [-1, 1]) B.box(e > 0 ? 11 - T : -11, py, cz - 7, e > 0 ? 11 : -11 + T, py + 22, cz + 9, "keep2");
      B.box(-11, py, cz + 9 - T, -2.6, py + 22, cz + 9, "keep2"); B.box(2.6, py, cz + 9 - T, 11, py + 22, cz + 9, "keep2"); B.box(-2.6, py + 8, cz + 9 - T, 2.6, py + 22, cz + 9, "keep2");
      B.box(-11, py + 21, cz - 7, 11, py + 22, cz + 9, "stone");
      B.box(-9.5, py, cz - 5.5, 9.5, py + 0.12, cz + 7.5, "mosaic");
      for (const x of [-5.5, 5.5]) for (let z = cz - 2; z < cz + 7; z += 3.2) column(B, x, py, z, 0.55, 20.5, "marble");
      for (let s3 = 0; s3 < 4; s3++) B.box(-4.5 + s3 * 0.4, py + s3 * 0.35, cz - 5.5, 4.5 - s3 * 0.4, py + (s3 + 1) * 0.35, cz - 1.8 - s3 * 0.5, "marble");
      const ty = py + 1.4; B.box(-1.1, ty, cz - 5.4, 1.1, ty + 0.6, cz - 4.2, "gold"); B.box(-1.1, ty, cz - 5.5, 1.1, ty + 4.6, cz - 5.2, "gold"); B.box(-1.4, ty + 4.6, cz - 5.5, 1.4, ty + 5.1, cz - 5.1, "gold");
      for (const e of [-1, 1]) B.box(e * 1.1 - 0.15, ty, cz - 5.4, e * 1.1 + 0.15, ty + 1.4, cz - 4.2, "gold");
      figure(B, 0, ty, cz - 3.4, "robe2", 1.25, S, R);
      B.box(-0.35, ty + 2.4, cz - 3.75, 0.35, ty + 2.6, cz - 3.05, "gold"); for (let i = 0; i < 4; i++) B.box(-0.33 + i * 0.2, ty + 2.6, cz - 3.75, -0.25 + i * 0.2, ty + 2.85, cz - 3.67, "gold");
      for (const x of [-8.5, -3, 3, 8.5]) { const len = 6 + R() * 8; B.box(x - 0.9, py + 20 - len, cz - 5.45, x + 0.9, py + 20, cz - 5.35, "robe2", 0.1); for (let i = 0; i < 5; i++) B.box(x - 0.9 + i * 0.36, py + 20 - len - R() * 1.5, cz - 5.45, x - 0.62 + i * 0.36, py + 20 - len, cz - 5.35, "robe2", 0.1); }
      for (const x of [-3.2, 3.2]) { B.box(x - 0.3, py, cz - 1.2, x + 0.3, py + 1.6, cz - 0.6, "iron"); B.box(x - 0.55, py + 1.6, cz - 1.45, x + 0.55, py + 1.9, cz - 0.35, "iron"); }
      for (let i = 0; i < 10; i++) { const rx = (R() - 0.5) * 16, rz = cz + (R() - 0.2) * 10, s4 = 0.2 + R() * 0.5; B.box(rx - s4, py, rz - s4, rx + s4, py + s4, rz + s4, "stone"); }
      B.spanLabels.push(["The throne hall", 0, py + 12, cz]);
    }
    for (let x = -10; x <= 10; x += 4) column(B, x, py, cz + 11.5, 0.8, 16, "marble");
    B.box(-11.5, py + 16, cz + 9, 11.5, py + 18, cz + 13, "stone");
    for (let s = 0; s < 14; s++) { const hw = 11.5 - s * 0.82; B.box(-hw, py + 22 + s * 0.6, cz - 7.5, hw, py + 22.6 + s * 0.6, cz + 9.5, "copperA"); }
    B.box(-2.6, py, cz + 9, -0.4, py + 8, cz + 9.2, "bronze"); B.box(0.9, py, cz + 9.3, 3.1, py + 8, cz + 10.9, "bronze"); B.box(-1.6, py + 7.5, cz + 9.1, 1.6, py + 9, cz + 9.3, "gold");
    const towers = [[-14, -10, 62], [14, -10, 54], [-14, 14, 48], [14, 14, 70]];
    for (const [tx, tz, h] of towers) { const w = 3.4;
      B.box(tx - w, py, cz + tz - w, tx + w, py + h, cz + tz + w, R() < 0.5 ? "keep" : "keep2");
      for (let v = py + 8; v < py + h - 6; v += 7) for (const [dx, dz, hx, hz] of [[w, 0, 0.1, 0.5], [-w, 0, 0.1, 0.5], [0, w, 0.5, 0.1], [0, -w, 0.5, 0.1]]) B.box(tx + dx - hx, v, cz + tz + dz - hz, tx + dx + hx, v + 2.6, cz + tz + dz + hz, "dark");
      B.box(tx - w - 0.8, py + h, cz + tz - w - 0.8, tx + w + 0.8, py + h + 1.2, cz + tz + w + 0.8, "trim");
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(tx + dx * (w) - 0.4, py + h + 1.2, cz + tz + dz * w - 0.4, tx + dx * w + 0.4, py + h + 5, cz + tz + dz * w + 0.4, "keep");
      let a = w + 1.2, yy = py + h + 5; for (let s2 = 0; s2 < 40 && a > 0.2; s2++) { B.box(tx - a, yy, cz + tz - a, tx + a, yy + 0.7, cz + tz + a, "copperB"); a -= 0.32; yy += 0.7; }
      B.box(tx - 0.1, yy, cz + tz - 0.1, tx + 0.1, yy + 4, cz + tz + 0.1, "gold"); }
    for (const [ax, az, bx, bz, hy] of [[-14, -10, 14, -10, 44], [-14, -10, -14, 14, 38], [14, -10, 14, 14, 34]]) { const yb = py + hy;
      if (az === bz) { B.box(ax, yb - 1, cz + az - 1.3, bx, yb, cz + az + 1.3, "stone"); for (const e of [-1.3, 1.0]) B.box(ax, yb, cz + az + e, bx, yb + 1.1, cz + az + e + 0.3, "stone"); }
      else { B.box(ax - 1.3, yb - 1, cz + az, ax + 1.3, yb, cz + bz, "stone"); for (const e of [-1.3, 1.0]) B.box(ax + e, yb, cz + az, ax + e + 0.3, yb + 1.1, cz + bz, "stone"); } }
    // the noble houses round the fourth floor, long empty
    const n = Math.floor(2 * Math.PI * 34 / 11); for (let i = 0; i < n; i++) { if (R() < 0.15) continue; const a = (i + 0.5) / n * Math.PI * 2, [x, z] = at(a, 33.5); tenement(x, z, 4.4, y, 12 + R() * 16, 2); }
    // ivy and moss down the palace's face, a dead tree in the court
    for (let i = 0; i < 14; i++) { const u = -10 + R() * 20, len = 4 + R() * 14; B.box(u - 0.3, py + 22 - len, cz + 9.0, u + 0.3, py + 22, cz + 9.15, "leaf"); }
    { const tx = 9, tz = cz + 16; B.box(tx - 0.4, py, tz - 0.4, tx + 0.4, py + 9, tz + 0.4, "trunk"); for (let i = 0; i < 7; i++) { const a = i * 0.9, l = 2 + R() * 3, yy = py + 5 + i * 0.6; B.box(Math.min(tx, tx + Math.cos(a) * l) - 0.12, yy, Math.min(tz, tz + Math.sin(a) * l) - 0.12, Math.max(tx, tx + Math.cos(a) * l) + 0.12, yy + 0.25, Math.max(tz, tz + Math.sin(a) * l) + 0.12, "trunk"); } }
  }
  B.spanLabels.push(...[["Floor 1: the inhabited city", 0, 40, cz], ["Floor 2: half empty", 0, 135, cz], ["Floor 3: the ruined quarter", 0, 232, cz], ["Floor 4: the royal palace", 0, 330, cz], ["The gate court", 0, 14, cz + 26]]);
}
// The Tower's precinct: a stepped podium, a stair, a portal of monoliths, the Tower Road with colossi and obelisks.
function precinct(B, R, S) {
  const cut = (z) => z > TZ; cut.w = 8;
  for (let s = 0; s < 7; s++) disc(B, 0, TZ, 48 * TK + 14 - s, s * 1.2, (s + 1) * 1.2, "stone", cut);
  const top = 8.4, zTop = TZ + 48 * TK + 8;
  B.box(-8, 0, TZ + 39 * TK - 9, 8, top, zTop, "stone");
  for (let k = 0; k < 42; k++) B.box(-8, 0, zTop + k * 0.45, 8, top - k * 0.2, zTop + (k + 1) * 0.45, "stone");
  for (const sx of [-1, 1]) for (let k = 0; k < 42; k += 6) { const z = zTop + k * 0.45; B.box(sx * 8, 0, z, sx * 9.6, top - k * 0.2 + 1.0, z + 2.7, "stone"); }
  // the portal: two jamb monoliths, a lintel stone, bronze doors with studs, a wicket door at human size
  const zf = TZ + PORTAL, DW = 8, DH = 29;
  for (const sx of [-1, 1]) { B.box(sx * DW, top, zf - 3.5, sx * (DW + 5), top + DH, zf + 2.6, "stone"); B.box(sx * (DW + 5.6), top, zf - 3.5, sx * (DW + 0.0), top + 1.2, zf + 3.2, "stone"); }
  B.box(-DW - 7.5, top + DH, zf - 3.8, DW + 7.5, top + DH + 6.5, zf + 3.0, "stone");
  B.box(-DW - 8.2, top + DH + 6.5, zf - 4.0, DW + 8.2, top + DH + 7.3, zf + 3.4, "trim");
  for (let s = 0; s < 6; s++) { const hw = DW + 6 - s * 2.6; B.box(-hw, top + DH + 7.3 + s * 0.9, zf - 3.6, hw, top + DH + 8.2 + s * 0.9, zf + 2.2, "stone"); }
  B.box(-DW, top, zf - 0.6, DW, top + DH, zf - 0.1, "bronze");
  B.box(-0.05, top, zf - 0.1, 0.05, top + DH, zf + 0.0, "dark");
  for (let y = top + 1.5; y < top + DH - 0.5; y += 1.8) for (let x = -DW + 0.7; x < DW - 0.4; x += 1.5) B.box(x - 0.13, y - 0.13, zf - 0.1, x + 0.13, y + 0.13, zf + 0.08, "gold");
  for (const y of [top + 9, top + 19]) B.box(-DW, y, zf - 0.1, DW, y + 0.5, zf + 0.12, "bronze");
  B.box(1.6, top, zf - 0.11, 3.0, top + 3.2, zf - 0.06, "dark"); B.box(1.5, top + 3.2, zf - 0.12, 3.1, top + 3.4, zf - 0.04, "gold");
  B.box(-5, top + DH + 1.2, zf + 3.0, 5, top + DH + 5.2, zf + 3.15, "gold");
  // the Tower Road: paving and kerbs from the gate passage to the stair, colossi and obelisks
  const z0 = -23.5, z1 = zTop + 42 * 0.45;
  B.box(-6, 0, z1, 6, 0.05, z0, "flags"); for (const sx of [-1, 1]) B.box(sx * 6, 0, z1, sx * 6.5, 0.3, z0, "kerb");
  for (const z of [-28, -38, -48]) for (const sx of [-1, 1]) { B.box(sx * 10 - 2, 0, z - 2, sx * 10 + 2, 3.8, z + 2, "stone"); B.box(sx * 10 - 2.3, 3.8, z - 2.3, sx * 10 + 2.3, 4.2, z + 2.3, "trim"); figure(B, sx * 10, 4.2, z, "trim", 4.2, S, R); }
  for (const z of [-33, -43]) for (const sx of [-1, 1]) { const x = sx * 10; B.box(x - 1.6, 0, z - 1.6, x + 1.6, 1.2, z + 1.6, "stone"); for (let s = 0; s < 24; s++) { const h = 0.95 - s * 0.025; B.box(x - h, 1.2 + s * 0.8, z - h, x + h, 2.0 + s * 0.8, z + h, "stone"); } for (let s = 0; s < 4; s++) { const h = 0.35 - s * 0.09; B.box(x - h, 20.4 + s * 0.3, z - h, x + h, 20.7 + s * 0.3, z + h, S.gild); } }
}
function towerMesh(B, cx, cz, R, noBailey, cap) {
  const n = 64, H = cap || 3840;
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
    const p0 = [cx + Math.cos(a0) * R, cz + Math.sin(a0) * R], p1 = [cx + Math.cos(a1) * R, cz + Math.sin(a1) * R];
    const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
    B.tris.push({ p: [[p0[0], 0, p0[1]], [p1[0], 0, p1[1]], [p1[0], H, p1[1]], [p0[0], H, p0[1]]], n: [n0, n1, n1, n0], mat: MAT.tower });
  }
  // a cornice ring at each 96 m floor, and the outer spiral ramp round floors 0..6
  for (let f = 1; f * 96 <= H; f++) { const y = f * 96; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, x = cx + Math.cos(a) * (R + 1), z = cz + Math.sin(a) * (R + 1); B.box(x - 3.3, y - 2, z - 3.3, x + 3.3, y, z + 3.3, "tower"); } }
  for (let k = 0; k < 3 * 72; k++) { const a = Math.PI / 2 + (noBailey ? Math.PI : 0) + k / 72 * Math.PI * 2, y = (noBailey ? 30 : 0) + k / 216 * 672; if (y > H) break; const _ = 0, x = cx + Math.cos(a) * 56, z = cz + Math.sin(a) * 56; B.box(x - 4.2, y - 2, z - 4.2, x + 4.2, y + 1, z + 4.2, "tower"); if (k % 3 === 0) B.box(x - 0.8, y + 1, z - 0.8, x + 0.8, y + 2.2, z + 0.8, "tower"); }
  // buttress ribs
  for (let i = 0; i < 16; i++) { if (noBailey && i === 4) continue; const a = i / 16 * Math.PI * 2, x = cx + Math.cos(a) * (R + 1.5), z = cz + Math.sin(a) * (R + 1.5); B.box(x - 2, 0, z - 2, x + 2, Math.min(H, 300 + (i % 3) * 180), z + 2, "tower"); }
  // the bailey wall
  if (!noBailey) for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, x = cx + Math.cos(a) * 94, z = cz + Math.sin(a) * 94; B.box(x - 6.5, 0, z - 6.5, x + 6.5, 56, z + 6.5, "tower"); }
}

window.City = { build, STYLES, NAMES, MAT, WATER_Y };
})();
