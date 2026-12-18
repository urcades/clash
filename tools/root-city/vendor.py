#!/usr/bin/env python3
"""Copy the root city's diorama city.js here with the game's guards.

The diorama (project files tower/root-city/src/city.js) is the design's
source; tools/tower-city.mjs builds the Tower's plan from this copy. The
guards only switch things off or coarsen them when build() is called with
{ game: true }; the diorama's own build is unchanged. Each guard names the
text it replaces, so a round that moves that text fails here loudly rather
than quietly building something else: fix the guard, then run
tools/tower-city.mjs again.

Run: python3 tools/root-city/vendor.py [path/to/diorama/city.js]
"""

import os
import sys

src = sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files/tower/root-city/src/city.js"
here = os.path.dirname(os.path.abspath(__file__))
s = open(src).read()


def guard(old, new, count=1):
    global s
    n = s.count(old)
    if n != count:
        sys.exit(f"vendor.py: expected {count} of this in city.js, found {n}:\n{old[:300]}")
    s = s.replace(old, new)


def between(start, end, old, new):
    """A guard inside one function (from `start` to the next `end`)."""
    global s
    i = s.index(start)
    j = s.index(end, i)
    seg = s[i:j]
    if seg.count(old) != 1:
        sys.exit(f"vendor.py: expected one of this in {start!r}, found {seg.count(old)}:\n{old[:300]}")
    s = s[:i] + seg.replace(old, new) + s[j:]


# ---- the header and the switch
guard('''(function () {
"use strict";
''', '''//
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
''')
guard('''  const B = new Builder();
  const R = rng(opts.seed || 7);''', '''  const B = new Builder();
  GAME = !!opts.game;
  const R = rng(opts.seed || 7);''')

# ---- no townsfolk
guard('''function person(B, x, y, z, R) {
''', '''function person(B, x, y, z, R) {
  if (GAME) return;
''')

# ---- coarser domes (far ones coarsest)
guard('''function dome(B, cx, y, cz, R, S, B2) {
  const ring = (y0, y1, r, mat) => { for (let x = -r; x < r; x += 0.25) { const h = Math.sqrt(Math.max(0, r * r - (x + 0.125) ** 2)); B.box(cx + x, y0, cz - h, cx + x + 0.25, y1, cz + h, mat); } };''',
      '''function dome(B, cx, y, cz, R, S, far) {
  const st = !GAME ? 0.25 : far ? 1.0 : 0.5;
  const ring = (y0, y1, r, mat) => { for (let x = -r; x < r; x += st) { const h = Math.sqrt(Math.max(0, r * r - (x + st / 2) ** 2)); B.box(cx + x, y0, cz - h, cx + x + st, y1, cz + h, mat); } };''')
between('function dome(', '\n}\n', '''  const n = 22;''', '''  const n = !GAME ? 22 : far ? 6 : 12;''')
guard('''if (R() < 0.012) dome(B, x, 14, z, 4 + R() * 3, S); }''', '''if (R() < 0.012) dome(B, x, 14, z, 4 + R() * 3, S, true); }''')
guard('''    if (roof === "dome") dome(B, x, h + 5.6, z, w * 0.9, S);''', '''    if (roof === "dome") dome(B, x, h + 5.6, z, w * 0.9, S, true);''')

# ---- trees' crowns in cubes twice the size (an eighth of the boxes)
guard('''  const cs = 0.38, rx = 3.4, ry = 2.6, cy = y + 6.4;''', '''  const cs = GAME ? 0.76 : 0.38, rx = 3.4, ry = 2.6, cy = y + 6.4;''')

# ---- far roofs: one coarse step
between('function ringCity(', '\n}\n',
        '''for (let s = 0; s < 40; s++) { if (along ? d - c < 0.9 : b - a < 0.9) break; B.box(a, y, c, b, y + 0.36, d, "farroof", R()); if (along) { c += 0.9; d -= 0.9; } else { a += 0.9; b -= 0.9; } y += 0.27; }''',
        '''const st = GAME ? 2.4 : 0.9, sr = st * 0.3; for (let s = 0; s < (GAME ? 1 : 40); s++) { if (along ? d - c < st : b - a < st) break; B.box(a, y, c, b, y + sr + 0.09, d, "farroof", R()); if (along) { c += st; d -= st; } else { a += st; b -= st; } y += sr; }''')

# ---- the first span
FS = 'function firstSpan('
# the hanging gardens: half the strands, one box each, no flowers
between(FS, '\n}\n', '''for (let i = 0; i < n; i++) { if (R() > dens) continue; const a = a0''', '''for (let i = 0; i < n; i++) { if (R() > dens * (GAME ? 0.5 : 1)) continue; const a = a0''')
between(FS, '\n}\n', '''      B.box(x - th, y - len * 0.45, z - th, x + th, y, z + th, "leaf", R()); B.box(x - th * 0.6, y - len * 0.8, z - th * 0.6, x + th * 0.6, y - len * 0.45, z + th * 0.6, "leaf", R()); B.box(x - 0.15, y - len, z - 0.15, x + 0.15, y - len * 0.8, z + 0.15, "leaf", R());
      if (R() < 0.3) {''', '''      if (GAME) { B.box(x - th * 0.7, y - len * 0.8, z - th * 0.7, x + th * 0.7, y, z + th * 0.7, "leaf", R()); R(); R(); } else { B.box(x - th, y - len * 0.45, z - th, x + th, y, z + th, "leaf", R()); B.box(x - th * 0.6, y - len * 0.8, z - th * 0.6, x + th * 0.6, y - len * 0.45, z + th * 0.6, "leaf", R()); B.box(x - 0.15, y - len, z - 0.15, x + 0.15, y - len * 0.8, z + 0.15, "leaf", R()); }
      if (R() < 0.3 && !GAME) {''')
# annular sectors as boxes: 1 m cells whose middles are in it, runs along z
between(FS, '\n}\n', '''  const sector = (r0, r1, a0, a1, y0, y1, mat) => { if (a1 - a0 < 1e-4 || y1 - y0 < 1e-3) return; const n''',
        '''  const sector = (r0, r1, a0, a1, y0, y1, mat) => { if (a1 - a0 < 1e-4 || y1 - y0 < 1e-3) return;
    if (GAME) { // (Clash) as boxes: the 1 m cells whose middles are in it, merged into runs along z
      const am = (a0 + a1) / 2, hw = (a1 - a0) / 2, inA = (x, z) => Math.abs(Math.atan2(Math.sin(Math.atan2(z, x) - am), Math.cos(Math.atan2(z, x) - am))) <= hw;
      const n1 = Math.ceil(r1); for (let i = -n1; i < n1; i++) { let run = null; for (let j = -n1; j <= n1; j++) { const x = i + 0.5, z = j + 0.5, d = Math.hypot(x, z), on = j < n1 && d >= r0 && d < r1 && inA(x, z);
        if (on && run === null) run = j; if (!on && run !== null) { B.box(i, y0, cz + run, i + 1, y1, cz + j, mat); run = null; } } }
      return; }
    const n''')
# only floor 1's insides: no tenements, spiral houses, scaffolds or bridges above it, no palace
between(FS, '\n}\n', '''  for (let k = 0; k < 3; k++) for (let t = 1; t < 4; t++) {''', '''  for (let k = 0; k < (GAME ? 1 : 3); k++) for (let t = 1; t < 4; t++) {''')
between(FS, '\n}\n', '''  for (let k = 0; k < 3; k++) { const hs = spiral[k];''', '''  for (let k = 0; k < (GAME ? 1 : 3); k++) { const hs = spiral[k];''')
between(FS, '\n}\n', '''  for (const [a, k] of climbs) { const first''', '''  for (const [a, k] of climbs) { if (GAME) break; const first''')
between(FS, '\n}\n', '''    const L = Math.sqrt(RI * RI - off * off) - 1;''', '''    if (GAME && k > 0) continue; const L = Math.sqrt(RI * RI - off * off) - 1;''')
between(FS, '\n}\n', '''  // the fourth floor: the royal palace on a raised platform, a throne hall, four high towers joined by bridges
  { const y = YK[3]''', '''  // the fourth floor: the royal palace on a raised platform, a throne hall, four high towers joined by bridges
  if (!GAME) { const y = YK[3]''')
# the decks' holes: floor 1's stair tower by the gate court (instead of the
# scaffolds), the spiral's top on floor 2's deck only, and the plan's own
# stair (tools/tower-plan.py: its last flight north up x 20.9..24.9, the hole
# from 6 m to 24.9 m north of the axis) through the decks of floors 3 to 5
between(FS, '\n}\n', '''  const climbs = [[spiral[0][spiral[0].length - 1].a + 0.47, 1], [spiral[1][spiral[1].length - 1].a + 0.47, 2], [2.9, 3]]; // [angle, level]: scaffolds in the spiral's gap''',
        '''  const climbs = GAME ? [[Math.PI / 2 + 0.3, 0]] : [[spiral[0][spiral[0].length - 1].a + 0.47, 1], [spiral[1][spiral[1].length - 1].a + 0.47, 2], [2.9, 3]]; // [angle, level]: scaffolds in the spiral's gap
  if (GAME) B.climbs = climbs.map(([a, k]) => [...at(a, RI - 4), YK[k], YK[k + 1]]); // (Clash) where tools/tower-city.mjs puts its stair tower''')
between(FS, '\n}\n', '''    if (k <= 3) { const h = spiral[k - 1][spiral[k - 1].length - 1]; holes.push([h.x - 4.2, h.z - 4.2, h.x + 4.2, h.z + 4.2]); }''',
        '''    if (k <= (GAME ? 1 : 3)) { const h = spiral[k - 1][spiral[k - 1].length - 1]; holes.push([h.x - 4.2, h.z - 4.2, h.x + 4.2, h.z + 4.2]); }
    if (GAME && k >= 2) holes.push([20.9, cz + 6, 24.9, cz + 24.9]);''')

# ---- the hub's interiors (tools/root-city/game-hub.js): the services' and
# the Hall's ground floors hollow, their doors and stalls open, three more
# rooms furnished, and the diorama's dollhouse walls left out
H = 'function house(F, opt) {\n'
guard(H + '''  const { W, D, S, rnd } = opt, kind = opt.kind;''', H + '''  const { W, D, S, rnd } = opt, kind = opt.kind;
  if (GAME && opt.service) opt.room = true; // (Clash) a hollow ground floor (game-hub.js)''')
between(H, '\nfunction roofOf', '''  const gmat = groundMat;''', '''  const gmat = groundMat;
  if (GAME && opt.room) for (const o of g0) o.open = true; // (Clash) its doors and stalls open''')
between(H, '\nfunction roofOf', '''    for (const o of inner) { o.tint = opt.shutterTint; fillOpening(F, o, T, -arcade, S, rnd); }''',
        '''    for (const o of inner) { o.tint = opt.shutterTint; o.open = GAME && opt.room; fillOpening(F, o, T, -arcade, S, rnd); }''')
between(H, '\nfunction roofOf', '''  if (arcade) { F.box(0.02, W - 0.02, 0, gh, -D, -arcade - T * 0.9, opt.sideMat || wallMat, tint); F.box(0.02, W - 0.02, gh, top, -D, -T * 0.9, opt.sideMat || wallMat, tint); }
  else F.box(0.02, W - 0.02, 0, top, -D, -T * 0.9, opt.sideMat || wallMat, tint);''',
        '''  if (GAME && opt.room) hollowBody(F, opt, W, D, T, gh, top, arcade, opt.sideMat || wallMat, tint); // (Clash)
  else if (arcade) { F.box(0.02, W - 0.02, 0, gh, -D, -arcade - T * 0.9, opt.sideMat || wallMat, tint); F.box(0.02, W - 0.02, gh, top, -D, -T * 0.9, opt.sideMat || wallMat, tint); }
  else F.box(0.02, W - 0.02, 0, top, -D, -T * 0.9, opt.sideMat || wallMat, tint);''')
guard('''o.tint = 0.5; o.doorBay = 3; o.secret = S.secret;''', '''o.tint = 0.5; o.doorBay = 3; o.secret = S.secret; o.room = GAME;''')
FO = 'function fillOpening(F, o, T, wOff, S, rnd) {'
between(FO, '\n}\n', '''    else if (L === 3) F.box(''', '''    else if (L === 3 && !(GAME && o.open)) F.box(''')
between(FO, '\n}\n', '''  if (o.kind === "door") {
    // panels''', '''  if (o.kind === "door" && !(GAME && o.open)) {
    // panels''')
between('function stall(F, o, T, wOff, S, rnd) {', '\n}\n', '''  F.box(o.u0, o.u1, o.v0, o.v1, wOff - T * 0.9 - 0.02, wOff - T * 0.88, "dark");''',
        '''  if (!(GAME && o.open)) F.box(o.u0, o.u1, o.v0, o.v1, wOff - T * 0.9 - 0.02, wOff - T * 0.88, "dark");''')
FU = 'function furnish0(B, R, S) {'
between(FU, '\n}\n', '''B.box(r.x0, 0.05, r.z0, r.x1, 0.15, r.z1, "i_floor"); for''', '''B.box(r.x0, 0.05, r.z0, r.x1, 0.15, r.z1, "i_floor"); if (GAME) return; for''')
between(FU, '\n}\n', '''for (let z = r.z0 + 4; z < r.z1 - 3; z += 4)''', '''for (let z = r.z0 + (GAME ? 3 : 4); z < r.z1 - 3; z += 4)''')
between(FU, '\n}\n', '''lamp(x, 7.5, z);''', '''lamp(x, GAME ? 5.4 : 7.5, z);''')
guard('''  try { furnish0(B, R, S); } finally { B.box = box0; }''', '''  if (GAME) fitRooms(B);
  const k0 = B.b.length / 8;
  try { furnish0(B, R, S); if (GAME) furnishMore(B, R, S); } finally { B.box = box0; if (GAME) (B.kept || (B.kept = [])).push([k0, B.b.length / 8]); }''')
guard('function furnish(B, R, S) {', open(os.path.join(here, "game-hub.js")).read() + '\nfunction furnish(B, R, S) {')

# (Clash) the buyer and the outfitter face Hall Square in the game: the
# diorama's canal-row plots for them lie under the square's flank houses
guard('''[[near(-24), ["The buyer", "scales"]], [near(25), ["The outfitter", "boot"]], ''', '''[...(GAME ? [] : [[near(-24), ["The buyer", "scales"]], [near(25), ["The outfitter", "boot"]]]), ''')
guard('''const inn = RING && sx < 0 && first; if (inn) W = 11.6; first = false;''', '''const inn = RING && sx < 0 && first; if (inn) W = 11.6; const gsvc = GAME && RING && (sx > 0 ? first : z === ZH + 11.6) ? (sx > 0 ? ["The outfitter", "boot"] : ["The buyer", "scales"]) : null; first = false;''')
guard('''B.rooms.push({ kind: "inn", x0: -27.5, z0: z, x1: -16.5, z1: z + W }); }''', '''B.rooms.push({ kind: "inn", x0: -27.5, z0: z, x1: -16.5, z1: z + W }); }
      if (gsvc) { o.service = gsvc[0]; o.emblem = gsvc[1]; o.awning = false; B.services.push([gsvc[0], sx * 16.5, 4, z + W / 2]); }''')

# ---- (Clash: the city's statues, Ed 2026-12-18) the boxy figures and the
# domes' gilt crosses become sites (B.statues: [x, y, z, kind, scale, yaw°,
# far]) that tools/tower-statues.py carves as human statues into their own
# file, game/models/tower-statues.txt. Other code may push sites too.
guard('''function Builder() { this.b = []; this.tris = []; this.water = []; this.lights = []; }''',
      '''function Builder() { this.b = []; this.tris = []; this.water = []; this.lights = []; this.statues = []; }''')
guard('''function figure(B, x, y, z, mat, s, S, R, pour) {
''', '''function figure(B, x, y, z, mat, s, S, R, pour) {
  if (GAME) { // (Clash) a site: tools/tower-statues.py carves a human statue here, facing +z
    B.statues.push([x, y, z, pour ? "fountain" : s > 3 ? "colossus" : mat === "bronze" ? "bronze" : "marble", s, 0, 0, pour || 0]); // (its jar's stream too)
    return;
  }
''')
between('function dome(', '\n}\n', '''  B.box(cx - 0.05, top + 2.1, cz - 0.05, cx + 0.05, top + 3.2, cz + 0.05, S.gild);
  B.box(cx - 0.15, top + 2.6, cz - 0.15, cx + 0.15, top + 2.9, cz + 0.15, S.gild);''',
        '''  if (GAME) { B.statues.push([cx, top + 2.1, cz, "angel", Math.min(2.4, Math.max(1.1, R * 0.32)), Math.round(R * 97) % 360, far ? 1 : 0]); return top + 2.1 + R * 0.6; } // (Clash) a bronze angel on the lantern
  B.box(cx - 0.05, top + 2.1, cz - 0.05, cx + 0.05, top + 3.2, cz + 0.05, S.gild);
  B.box(cx - 0.15, top + 2.6, cz - 0.15, cx + 0.15, top + 2.9, cz + 0.15, S.gild);''')
# ---- the far city's facades and skyline (tools/root-city/skyline.js): the
# ring city's houses get facades toward the hub, landmarks on the sight lines
between('function ringCity(', '\n}\n', '''  const put = (x, z, W, D, H, along) => {
''', '''  const put = (x, z, W, D, H, along) => {
    if (GAME) { R(); R(); return skyHouse(B, S, x, z, W, D, H, along); } // (Clash) the same draws of R as the plain house
''')
guard('''  if (RING) { ringCity(B, R, S, AQX); ''', '''  if (RING) { ringCity(B, R, S, AQX); if (GAME) skyline(B, S); ''')
guard('function ringCity(B, R, S, aqx) {', open(os.path.join(here, "skyline.js")).read() + '\nfunction ringCity(B, R, S, aqx) {')
# ---- (Clash) the canal gate (tools/root-city/game-gate.js): the gate house
# where the bridge lands drawn as an arched, moulded, gilded gate of honour.
# The diorama's house is still built, into a scratch Builder, so the random
# stream (and so the rest of the city) stays as it was.
guard('''    const F = new Frame(B, -5, ZS0, 1, 0, 0, 1); const r = house(F, o);
    // cut through: the passage is the arcade's middle, with a gate of iron
    B.box(-2.3, 0, ZS0 - 14, 2.3, 5.4, ZS0 - 4.3, "dark");
    gate(B, 0, 0, ZS0 - 4.25, 4.2, 5.2, S);
    if (S.old) rose(B, 0, 8.6, ZS0, 1.15, 1); else clock(B, 0, 8.8, ZS0 + 0.05, S, true);''', '''    const F = new Frame(GAME ? new Builder() : B, -5, ZS0, 1, 0, 0, 1); const r = house(F, o);
    if (GAME) gateHouse(B, ZS0); else { // (Clash) game-gate.js
    // cut through: the passage is the arcade's middle, with a gate of iron
    B.box(-2.3, 0, ZS0 - 14, 2.3, 5.4, ZS0 - 4.3, "dark");
    gate(B, 0, 0, ZS0 - 4.25, 4.2, 5.2, S);
    if (S.old) rose(B, 0, 8.6, ZS0, 1.15, 1); else clock(B, 0, 8.8, ZS0 + 0.05, S, true); }''')
guard('function furnish(B, R, S) {', open(os.path.join(here, "game-gate.js")).read() + '\nfunction furnish(B, R, S) {')

# The south row's plots skip x -5..5 for the gate, but a plot that ends at
# exactly -5 lets the next start there: an 8 m house stood inside the gate
# (its ground floor, carved, was the old passage's brick hallway). In the
# game it is built into a scratch Builder, the random stream kept.
guard('''      const F = new Frame(B, x, ZS0, 1, 0, 0, 1); // facing +z, u runs +x
      const r = house(F, o); if (R() < S.domes && !o.vane) belvedere(B, x + W / 2, r.top, ZS0 - 5, S); x += W;''',
      '''      const F = new Frame(GAME && x > -5.01 && x < 5 ? new Builder() : B, x, ZS0, 1, 0, 0, 1); // facing +z, u runs +x
      const r = house(F, o); if (R() < S.domes && !o.vane) belvedere(F.B, x + W / 2, r.top, ZS0 - 5, S); x += W;''')

# ---- (Clash) the open stalls' shutter props stand on the street (the
# diorama starts them at the counter's height, out past the counter's edge)
between('function stall(F, o, T, wOff, S, rnd) {', '\n}\n', '''F.box(u, u + 0.04, 0.95, sp + 0.3, wOff + 0.95, wOff + 0.99, "timber");''',
        '''F.box(u, u + 0.04, GAME ? 0 : 0.95, sp + 0.3, wOff + 0.95, wOff + 0.99, "timber");''')

open(os.path.join(here, "city.js"), "w").write(s)
print(f"vendor.py: tools/root-city/city.js from {src}", file=sys.stderr)
