#!/usr/bin/env python3
"""The Mausoleum: a second melee deathmatch floor of the Tower
(game/models/crypt.txt, a whole place).

Ed, 2026-12-19: both melee floors stay, as deathmatch arenas chosen or
taken in turn. The Pillar Hall becomes a mausoleum: pillars that are
graves, the dead interred in them, faces moulded into the stone, saints'
enclosures, and many angel and skeletal statues that can be mistaken for
an opponent; gothic, haunting. Ported from the town-map diorama's floor B
(project files tower/town-map/src/floor.py, pillar_hall()), metres there,
millimetres here, the same layout:

  the ossuary shaft in the middle (r < 7 m) down to a floor of bones 12 m
    below, its parapet a ring of skulls, a stepped bowl round it, four
    skeletal sentinels on the steps
  burial pillars on a 9 m grid out to the hall's wall (r 58 m), 14 m tall:
    loculi (sealed or broken open, a skull showing), a face larger than
    life on each side with tear-tracks, a band of weeping faces and an
    angel's head at the capital; under each hole in the vault a pillar has
    fallen, its drums along the floor and its dead spilled
  sarcophagi and statues (saints, angels, mourners, skeletons) between the
    pillars, at a body's height
  four saints' enclosures (north, south, east, west, r 40 to 51 m) behind
    iron grilles: the saint on a plinth, candles banked before it, a
    reliquary, weapon racks and stands as offerings, angels at the gate
  the hall's wall of loculi with eight doorways, a gallery 5.4 m up round
    its inside with mourners and angels on its balustrade, four stairs
  the vault at 14 m, broken where pillars fell, iron crowns of candles
  out past the wall to the Tower's: a graveyard, stelae and cypresses
  the Tower's arched wall and torn ceiling (tools/tower_shell.py), and the
    `tower-floor` anchor: floor 13, the one over the King's Guard's

Run: python3 tools/crypt-floor.py > game/models/crypt.txt
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tower_shell  # noqa: E402
from tower_shell import R_OUT  # noqa: E402

FLOOR = 13
LIFT = FLOOR * 96 * 1000 + 4000
FIELD = 84000
BOTTOM = -12000      # the shaft's floor of bones
TAU = 2 * math.pi
RH, HH = 58.0, 14.0  # the hall's wall (m), the pillars' and vault's height (m)

out = []
count = 0
solids = []  # (x0, z0, x1, z1) mm of every box standing in a body's way


def clear(x, z, r=900):
    """whether a body stands free at (x, z) m on the floor"""
    x, z = mm(x), mm(z)
    return not any(a - r < x < c + r and b - r < z < d + r for (a, b, c, d) in solids)


def mm(v):
    return int(round(v * 1000))


def raw_box(name, mat, x0, y0, z0, x1, y1, z1, bx=1500, by=1000, bz=1500, cut=0):
    """a box in mm"""
    global count
    x0, x1 = sorted((int(x0), int(x1)))
    y0, y1 = sorted((int(y0), int(y1)))
    z0, z1 = sorted((int(z0), int(z1)))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {min(bx, x1 - x0)} {min(by, y1 - y0)} {min(bz, z1 - z0)} 0 {cut}")
    count += 1
    if y0 < 2200 and y1 > 0:
        solids.append((x0, z0, x1, z1))


# the diorama's materials, as the game's
MAT = {"grave": "grave", "marble": "marble", "saint": "statue", "stone2": "oldstone", "bone": "bone",
       "soot": "dark", "gold": "gold", "candle": "wax", "rubble": "rock", "flags": "flags", "iron": "iron",
       "timber": "timber", "ladder": "ladder-iron", "leaf": "leaf", "towerstone": "towerstone"}


class Out:
    """the diorama's Out: boxes in metres, named by what they are"""
    def __init__(self):
        self.n = 0
        self.part = "crypt"

    def box(self, x0, y0, z0, x1, y1, z1, mat, flag=0, dist=0):
        self.n += 1
        m = MAT[mat]
        # small carving (faces, ribs, candles) in small blocks; masonry in big ones
        small = min(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)) < 0.5
        b = 250 if small else 1500
        raw_box(f"{self.part}-{self.n}", m, mm(x0), mm(y0), mm(z0), mm(x1), mm(y1), mm(z1), bx=b, by=250 if small else 1000, bz=b)


def h(*a):
    """the diorama's hash (common.py), so the layout is the diorama's"""
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def ang(x, z):
    return math.atan2(z, x) % TAU


def adiff(a, b):
    d = (a - b) % TAU
    return min(d, TAU - d)


def raster(O, cell, x0, x1, z0, z1, fn):
    """fn(x, z) -> tuple of (y0, y1, mat) per cell centre, or (); equal runs along x merged"""
    nz = int(math.ceil((z1 - z0) / cell))
    nx = int(math.ceil((x1 - x0) / cell))
    for j in range(nz):
        za = z0 + j * cell
        zc = za + cell / 2
        run = None
        for i in range(nx + 1):
            xa = x0 + i * cell
            v = tuple(fn(xa + cell / 2, zc) or ()) if i < nx else None
            if run is not None and v == run[1]:
                continue
            if run is not None and run[1]:
                for (y0, y1, m) in run[1]:
                    O.box(run[0], y0, za, xa, y1, za + cell, m)
            run = (xa, v)


FACES = [(1, 0), (0, 1), (-1, 0), (0, -1)]


def figure(O, x, z, y=0.0, kind="saint", face=0, s=1.0, mat=None):
    """a human-sized statue, readable at a glance as a body: saint, angel,
    mourner (kneeling) or skeleton. face: 0..3, the way it looks (+x, +z, -x, -z)"""
    fx, fz = FACES[face % 4]
    px, pz = -fz, fx

    def b(u0, y0, v0, u1, y1, v1, m):
        xs = [x + (px * u + fx * v) * s for u in (u0, u1) for v in (v0, v1)]
        zs = [z + (pz * u + fz * v) * s for u in (u0, u1) for v in (v0, v1)]
        O.box(min(xs), y + y0 * s, min(zs), max(xs), y + y1 * s, max(zs), m)
    m = mat or {"saint": "saint", "angel": "marble", "mourner": "stone2", "skeleton": "bone"}[kind]
    if kind == "skeleton":
        for u in (-0.14, 0.1):
            b(u, 0, -0.05, u + 0.06, 0.92, 0.05, m)
        b(-0.18, 0.92, -0.06, 0.18, 1.02, 0.06, m)
        b(-0.03, 1.02, -0.04, 0.03, 1.55, 0.02, m)
        for k in range(4):
            b(-0.2, 1.12 + k * 0.11, -0.1, 0.2, 1.17 + k * 0.11, 0.1, m)
        b(-0.26, 1.5, -0.05, 0.26, 1.56, 0.05, m)
        b(-0.3, 0.95, -0.03, -0.25, 1.52, 0.03, m)
        b(0.25, 1.2, -0.03, 0.3, 1.52, 0.03, m)
        b(0.25, 1.48, 0.0, 0.3, 1.53, 0.35, m)
        b(-0.13, 1.58, -0.12, 0.13, 1.84, 0.13, m)
        for u in (-0.08, 0.03):
            b(u, 1.68, 0.12, u + 0.05, 1.74, 0.135, "soot")
        return
    if kind == "mourner":
        b(-0.25, 0, -0.45, 0.25, 0.5, 0.15, m)
        b(-0.24, 0.5, -0.35, 0.24, 1.15, 0.0, m)
        b(-0.13, 1.0, -0.02, 0.13, 1.27, 0.22, m)
        b(-0.2, 0.8, 0.0, 0.2, 1.05, 0.2, m)
        return
    b(-0.3, 0, -0.22, 0.3, 0.9, 0.22, m)
    b(-0.24, 0.9, -0.15, 0.24, 1.5, 0.15, m)
    b(-0.12, 1.5, -0.12, 0.12, 1.78, 0.12, m)
    b(-0.32, 0.95, -0.08, -0.24, 1.45, 0.08, m)
    b(0.24, 0.95, -0.08, 0.32, 1.45, 0.08, m)
    if kind == "angel":
        b(-0.62, 0.7, -0.34, -0.18, 2.0, -0.22, m)
        b(0.18, 0.7, -0.34, 0.62, 2.0, -0.22, m)
        b(-0.5, 2.0, -0.34, -0.2, 2.35, -0.22, m)
        b(0.2, 2.0, -0.34, 0.5, 2.35, -0.22, m)
        b(-0.08, 1.3, 0.15, 0.08, 1.55, 0.25, m)
    else:
        b(-0.16, 1.82, -0.02, 0.16, 1.86, 0.02, "gold")
    for u in (-0.07, 0.03):
        b(u, 1.62, 0.12, u + 0.04, 1.66, 0.13, "soot")


def grave_pillar(O, x, z, i, j):
    """a burial pillar: loculi of the dead in rows, a face larger than life, a
    band of weeping faces, angels' heads at the capital"""
    O.box(x - 1.6, 0, z - 1.6, x + 1.6, 0.9, z + 1.6, "grave")
    O.box(x - 1.2, 0.9, z - 1.2, x + 1.2, HH - 1.2, z + 1.2, "grave")
    O.box(x - 1.7, HH - 1.2, z - 1.7, x + 1.7, HH, z + 1.7, "grave")
    for (fx, fz) in FACES:
        px, pz = -fz, fx

        def plate(u0, y0, u1, y1, d0, d1, m):
            xs = [x + fx * (1.2 + d) + px * u for u in (u0, u1) for d in (d0, d1)]
            zs = [z + fz * (1.2 + d) + pz * u for u in (u0, u1) for d in (d0, d1)]
            O.box(min(xs), y0, min(zs), max(xs), y1, max(zs), m)
        for row in range(3):
            for col in (-0.5, 0.5):
                y0 = 1.3 + row * 1.05
                k = h(i, j, fx + 2, fz + 3, row, col)
                if k < 0.45:
                    plate(col - 0.38, y0, col + 0.38, y0 + 0.75, 0.0, 0.05, "soot")
                elif k < 0.9:
                    plate(col - 0.4, y0, col + 0.4, y0 + 0.78, 0.0, 0.08, "saint")
                if k < 0.3:
                    plate(col - 0.13, y0 + 0.05, col + 0.13, y0 + 0.3, 0.05, 0.2, "bone")
        y = 5.0
        plate(-0.75, y, 0.75, y + 1.9, 0.0, 0.18, "marble")
        plate(-0.6, y + 1.9, 0.6, y + 2.15, 0.0, 0.14, "marble")
        plate(-0.5, y + 1.05, -0.16, y + 1.3, 0.18, 0.2, "soot")
        plate(0.16, y + 1.05, 0.5, y + 1.3, 0.18, 0.2, "soot")
        plate(-0.6, y + 1.32, 0.6, y + 1.46, 0.18, 0.34, "marble")
        plate(-0.1, y + 0.6, 0.1, y + 1.1, 0.18, 0.42, "marble")
        plate(-0.32, y + 0.3, 0.32, y + 0.42, 0.18, 0.2, "soot")
        plate(-0.45, y + 0.2, -0.38, y + 1.0, 0.18, 0.22, "soot")
        plate(0.38, y + 0.2, 0.45, y + 1.0, 0.18, 0.22, "soot")
        for u in (-0.75, 0, 0.75):
            plate(u - 0.22, HH - 2.4, u + 0.22, HH - 1.8, 0.0, 0.12, "marble")
            plate(u - 0.12, HH - 2.1, u - 0.03, HH - 2.0, 0.12, 0.13, "soot")
            plate(u + 0.03, HH - 2.1, u + 0.12, HH - 2.0, 0.12, 0.13, "soot")
        plate(-0.6, HH - 1.2, 0.6, HH - 0.4, 0.5, 0.9, "marble")
        plate(-1.1, HH - 1.0, -0.6, HH - 0.3, 0.5, 0.6, "marble")
        plate(0.6, HH - 1.0, 1.1, HH - 0.3, 0.5, 0.6, "marble")


def anchor(name, x, y, z, yaw=0.0):
    """x, y, z in metres, yaw in radians"""
    out.append(f"anchor {name} {mm(x)} {mm(y)} {mm(z)} {int(round(yaw * 1000))}")


# ---------------------------------------------------------------- the plan
out.append("# The Mausoleum (written by tools/crypt-floor.py; see its doc): a second")
out.append("# melee deathmatch floor of the Tower, the Pillar Hall of the dead.")
out.append("")
out.append("plan 1")
out.append(f"field -{FIELD} {BOTTOM} -{FIELD} {FIELD} 101000 {FIELD}")
out.append("")
for line in [
    "material flags stone flag 120 116 110 8 2400",
    "material grave stone ashlar 96 94 96 7 2600",
    "material marble stone flag 214 210 200 4 2700",
    "material statue stone ice 196 192 180 3 2700",
    "material oldstone stone ashlar 128 124 114 10 2300",
    "material bone stone rock 206 196 168 8 1900",
    "material dark stone rock 20 18 17 2 2500",
    "material gold stone iron 196 150 60 5 8000",
    "material wax stone glow 236 204 140 4 900",
    "material rock stone rock 104 100 96 14 2700",
    "material iron stone iron 58 56 56 8 7800",
    "material timber timber grain 86 58 42 14 600",
    "material leaf timber rock 40 58 40 18 400",
    "material towerstone stone ashlar 162 152 136 9 2400",
    "matter flags 3000 300 3000 1000 3 0",
    "matter grave 3000 300 3000 1000 3 0",
    "matter marble 3000 300 3000 1000 3 0",
    "matter statue 2000 250 2000 1000 4 0",
    "matter oldstone 3000 300 3000 1000 3 0",
    "matter bone 400 150 300 300 4 0",
    "matter dark 3000 300 3000 1000 3 0",
    "matter gold 3000 300 3000 1000 3 0",
    "matter wax 3000 300 3000 1000 3 0",
    "matter rock 3000 300 3000 1000 3 0",
    "matter iron 0 0 0 1200 0 0",
    "matter timber 90 140 120 250 4 5000",
    "matter leaf 40 120 60 100 4 3000",
    "matter towerstone 0 0 0 1000 3 0",
    "material ladder-iron stone iron 70 68 66 10 7800",
    "matter ladder-iron 0 0 0 1200 0 0",
    "soft ladder-iron",
    "burn timber 700 120 30000 0 6",
]:
    out.append(line)
out.append("")
out.append("# the ground: flagstones at 0 out to the field's edge (the shaft's cells cut)")
out.append(f"ground 1000 {BOTTOM} 4000 0 1 flags flags 4000 0")
out.append(f"flat -{FIELD} -{FIELD} {FIELD} {FIELD} 0 1")
out.append("")
out.append(f"anchor tower-floor 0 {LIFT} {R_OUT} 0")

O = Out()

# ---- the ossuary shaft: cut out of the ground, its floor of bones 12 m down,
# the stepped bowl round it; the cuts are whole ground cells (1 m) ----
O.part = "shaft"


# the stair down the shaft's wall (Ed, 2026-12-23: "once down there, you're
# basically stuck"): from a gap in the parapet at STAIR_A, down and round
STAIR_A = 1.5 * math.pi
STAIR_IN = 5.35                       # its inner edge (m); the shaft's wall is its outer
STAIR_TURN = 1.39 * math.pi           # how far round it goes
STAIR_TOP, STAIR_FOOT = -1.2, BOTTOM / 1000 + 0.4
STAIR_N = 48                          # treads: 217 mm up, about 560 mm along (the bots' map needs 500)
LADDER_A = math.pi                    # the ladder: up the wall past the stair's foot


def shaft_cell(x, z):
    r = math.hypot(x, z)
    if r < 7:
        return ((BOTTOM / 1000, BOTTOM / 1000 + 0.4, "bone"),)
    if r < 8 and (adiff(ang(x, z), STAIR_A) * r < 1.6 or (x < 0 and -2 < z < 0)):
        return ((BOTTOM / 1000, -1.2, "flags"),)  # the ways through the parapet, to the stair's head and the ladder's
    if r < 8:
        return ((BOTTOM / 1000, 0.7 if h(int(ang(x, z) * 10)) > 0.25 else 0.0, "grave"),)
    if r < 14:
        step = -1.2 if r < 10 else -1.2 + 0.24 * (int(r) - 9)  # (under the 300 mm a body steps up)
        return ((BOTTOM / 1000, step, "flags"),)
    return ()


# (as raster, but every box a ground cut)
for j in range(28):
    za = -14 + j
    run = None
    for i in range(29):
        xa = -14 + i
        v = shaft_cell(xa + 0.5, za + 0.5) if i < 28 else None
        if run is not None and v == run[1]:
            continue
        if run is not None and run[1]:
            for (y0, y1, m) in run[1]:
                if y1 > y0:
                    count += 0
                    raw_box(f"shaft-{len(out)}", MAT[m], mm(run[0]), mm(y0), mm(za), mm(xa), mm(y1), mm(za + 1), bx=1000, by=1000, bz=1000, cut=1)
        run = (xa, v)
# skulls on the parapet, and the dead heaped on the shaft's floor
for k in range(40):
    a = k / 40 * TAU
    if h(int(a * 10)) <= 0.25 or adiff(a, STAIR_A) * 7.5 < 1.8 or adiff(a, LADDER_A) * 7.5 < 2.2:
        continue
    x, z = math.cos(a) * 7.5, math.sin(a) * 7.5
    O.box(x - 0.15, 0.7, z - 0.15, x + 0.15, 0.98, z + 0.15, "bone")
for k in range(30):
    a, r = h(k, 51) * TAU, h(k, 52) * 4.8
    x, z = math.cos(a) * r, math.sin(a) * r
    O.box(x - 0.13, BOTTOM / 1000 + 0.4, z - 0.13, x + 0.13, BOTTOM / 1000 + 0.65, z + 0.13, "bone")
    O.box(x + 0.2, BOTTOM / 1000 + 0.4, z - 0.05, x + 0.8, BOTTOM / 1000 + 0.48, z + 0.05, "bone")
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    face = 0 if abs(math.cos(a)) > abs(math.sin(a)) and math.cos(a) > 0 else 1 if math.sin(a) > 0 else 2
    figure(O, math.cos(a) * 9.6, math.sin(a) * 9.6, -1.2, "skeleton", face, 1.0)

# ---- the stair, on 250 mm cells against the wall; its underside follows it
# down, so there is room to stand (and hide) beneath ----
O.part = "well-stair"


def in_shaft(x, z):
    """whether (x, z) m is in one of the shaft's own 1 m cells"""
    return math.hypot(math.floor(x) + 0.5, math.floor(z) + 0.5) < 7


def well_stair(x, z):
    r = math.hypot(x, z)
    if r < STAIR_IN or not in_shaft(x, z):
        return ()
    t = (ang(x, z) - STAIR_A + 0.24) % TAU
    if t < 0.48:
        return ((STAIR_TOP - 0.6, STAIR_TOP, "grave"),)  # the landing at its head
    k = int((t - 0.48) / (STAIR_TURN / STAIR_N))
    if k >= STAIR_N - 1:
        return ()
    y = STAIR_TOP - (k + 1) * (STAIR_TOP - STAIR_FOOT) / STAIR_N
    return ((max(STAIR_FOOT, y - 0.65), y, "grave"),)


raster(O, 0.25, -7.25, 7.25, -7.25, 7.25, well_stair)

# ---- the ladder, on the west wall past the stair's foot, up to the bowl (a
# quick way out; the bots keep to the stair) ----
O.part = "well-ladder"
LX, LZ = -7.0, -1.0  # the wall's face there, the ladder's middle along it
for u in (-0.3, 0.26):
    O.box(LX + 0.09, STAIR_FOOT, LZ + u, LX + 0.14, STAIR_TOP + 1.0, LZ + u + 0.04, "ladder")
for k in range(1, int((STAIR_TOP - STAIR_FOOT) / 0.3) + 1):
    y = STAIR_FOOT + k * 0.3
    O.box(LX + 0.1, y, LZ - 0.26, LX + 0.13, y + 0.04, LZ + 0.26, "ladder")
out.append(f"climb ladder-well {mm(LX - 0.1)} {mm(STAIR_FOOT)} {mm(LZ - 0.36)} {mm(LX + 0.7)} {mm(STAIR_TOP + 0.05)} {mm(LZ + 0.36)}")

# ---- the hall's wall: a wall of loculi, eight doorways ----
O.part = "wall"
DOORS = [math.pi / 8 + k * math.pi / 4 for k in range(8)]


def hw(x, z):
    r = math.hypot(x, z)
    if not (RH <= r <= RH + 2):
        return ()
    a = ang(x, z)
    if any(adiff(a, d) * r < 2.2 for d in DOORS):
        return ((5.0, HH + 1, "grave"),)
    return ((0, HH + 1, "grave"),)


raster(O, 0.5, -RH - 2, RH + 2, -RH - 2, RH + 2, hw)
for k in range(160):
    a = (k + 0.5) / 160 * TAU
    if any(adiff(a, d) * RH < 3 for d in DOORS):
        continue
    x, z = math.cos(a) * (RH - 0.05), math.sin(a) * (RH - 0.05)
    for row in range(4):
        if row == 2:
            continue
        y0 = 0.8 + row * 1.3 if row < 2 else 7.4 + (row - 3) * 1.3
        O.box(x - 0.35, y0, z - 0.35, x + 0.35, y0 + 0.8, z + 0.35, "soot" if h(k, row) < 0.6 else "saint")

# ---- the vault, holes where pillars fell; crowns of candles hanging from it ----
holes = set()
for i in range(-7, 8):
    for j in range(-7, 8):
        # (none beside the twelve pillars nearest the well: the grave goods hang on them)
        inner = any(math.hypot(a * 9, b * 9) < 21 for a in (i, i + 1) for b in (j, j + 1))
        if h(i, j, 5) < 0.16 and 16 < math.hypot(i * 9, j * 9) < 50 and not inner:
            holes.add((i, j))
O.part = "vault"


def vault(x, z):
    r = math.hypot(x, z)
    if r > RH + 0.5 or r < 14:
        return ()
    if (math.floor(x / 9), math.floor(z / 9)) in holes:
        return ()
    return ((HH, HH + 1.2, "grave"),)


raster(O, 1, -RH, RH, -RH, RH, vault)
n_lamp = 0
O.part = "crown"
for (i, j) in [(-1, 2), (2, -1), (3, 3), (-3, -3), (-4, 1), (1, -4), (4, -2), (-2, 4)]:
    x, z = i * 9 + 4.5, j * 9 + 4.5
    O.box(x - 0.05, 7, z - 0.05, x + 0.05, HH, z + 0.05, "iron")
    for q in range(8):
        a = q / 8 * TAU
        O.box(x + math.cos(a) * 1.2 - 0.1, 6.6, z + math.sin(a) * 1.2 - 0.1, x + math.cos(a) * 1.2 + 0.1, 7.0, z + math.sin(a) * 1.2 + 0.1, "candle" if q % 2 else "iron")
    n_lamp += 1
    anchor(f"lamp-crown-{n_lamp}", x, 6.8, z)

# ---- the burial pillars; fallen ones lie in pieces under the holes ----
O.part = "pillar"
for i in range(-7, 8):
    for j in range(-7, 8):
        x, z = i * 9, j * 9
        r = math.hypot(x, z)
        if r < 16 or r > RH - 7:
            continue
        if r > 38 and min(abs(x), abs(z)) < 8:
            continue  # (none stands in a saint's enclosure, before the saint)
        if any((a, b) in holes for a in (i - 1, i) for b in (j - 1, j)):
            O.box(x - 1.2, 0, z - 1.2, x + 1.2, 1 + 3 * h(i, j), z + 1.2, "grave")
            for k in range(5):
                px, pz = x + (h(i, j, k) - 0.5) * 8, z + (h(i, j, k, 1) - 0.5) * 8
                O.box(px - 0.9, 0, pz - 0.9, px + 0.9, 0.5 + h(k, i) * 1.2, pz + 0.9, "rubble" if k % 2 else "grave")
            for k in range(4):
                px, pz = x + (h(i, j, k, 7) - 0.5) * 6, z + (h(i, j, k, 8) - 0.5) * 6
                O.box(px - 0.13, 0, pz - 0.13, px + 0.13, 0.25, pz + 0.13, "bone")
                O.box(px + 0.2, 0, pz - 0.05, px + 0.8, 0.08, pz + 0.05, "bone")
            O.box(x + 1, 0, z - 1.0, x + 7, 2.2, z + 1.0, "grave")
            continue
        grave_pillar(O, x, z, i, j)

# ---- the grave goods (Ed, 2026-12-23: the weapons hung in the air over the
# shaft): the twelve pillars nearest the well each carry an iron rail across
# the face toward it, the arms of its dead hung there to be taken. A
# `shop-<place>` anchor (x y z yaw: rack.js) hangs that rack place's weapon:
# the first copy's on six pillars, the second's on the six across the well.
# (rack.js's places: 0.. broadsword mace morning-star spear dagger gloves
# round-shield kite-shield buckler; 18.. scimitar falchion machete katana
# rapier zweihander executioner's axe-and-hammer; 36 bow; 48.. epee ice-pick
# pickaxe glaive colossal; 64 longbow 66 crossbow; 68 70 72 knives, 74 76 78
# javelins. The second copy: + 9, + 9, + 1, + 5, + 1, + 1.)
O.part = "goods"


def second(p):
    return p + 9 if p < 36 else p + 5 if 48 <= p < 58 else p + 1


RAILS = [  # (the pillar, the way its rail faces, height, places)
    ((2, 0), (-1, 0), 1.65, (0, 18, 19, 21, 22, 48)),        # swords
    ((2, 1), (-1, 0), 2.15, (23, 24, 51, 52)),               # the great blades
    ((1, 2), (0, -1), 1.65, (1, 2, 25, 26, 50)),             # hafts and hammers
    ((0, 2), (0, -1), 1.35, (3, 6, 7, 8, 5)),                # spear, shields, gloves
    ((-1, 2), (0, -1), 1.75, (36, 64, 66, 74, 76, 78)),      # bows, javelins
    ((-2, 1), (1, 0), 1.35, (4, 20, 49, 68, 70, 72)),        # small blades
]
RAILS += [((-i, -j), (-fx, -fz), y, tuple(map(second, ps))) for ((i, j), (fx, fz), y, ps) in RAILS]
RAIL_OFF = 1.72  # m from the pillar's middle to the rail: clear of its foot
for q, ((i, j), (fx, fz), y, places) in enumerate(RAILS):
    x, z = i * 9 + fx * RAIL_OFF, j * 9 + fz * RAIL_OFF
    px, pz = -fz, fx
    step = 3.0 / len(places)
    for u in (-1.6, 1.6):  # posts up from the floor, tied back to the pillar
        O.box(x + px * u - 0.04, 0, z + pz * u - 0.04, x + px * u + 0.04, y + 0.2, z + pz * u + 0.04, "iron")
        O.box(min(x + px * u, x + px * u - fx * 0.55) - 0.03, y - 0.05, min(z + pz * u, z + pz * u - fz * 0.55) - 0.03,
              max(x + px * u, x + px * u - fx * 0.55) + 0.03, y + 0.01, max(z + pz * u, z + pz * u - fz * 0.55) + 0.03, "iron")
    O.box(min(x - px * 1.6, x + px * 1.6) - 0.03, y + 0.02, min(z - pz * 1.6, z + pz * 1.6) - 0.03,
          max(x - px * 1.6, x + px * 1.6) + 0.03, y + 0.09, max(z - pz * 1.6, z + pz * 1.6) + 0.03, "iron")
    for k, place in enumerate(places):
        u = (k + 0.5) * step - 1.5
        anchor(f"shop-{place}", x + fx * 0.08 + px * u, y, z + fz * 0.08 + pz * u, math.atan2(-fx, -fz))
    if 36 in places or 37 in places:  # its arrows lie at its foot
        anchor(f"bundle-{1 if 36 in places else 2}", x + fx * 0.5, 0, z + fz * 0.5)
anchor("anvil", 15.2, 0, 12.4)

# ---- sarcophagi and statues between the pillars ----
O.part = "dead"
for i in range(-6, 7):
    for j in range(-6, 7):
        x, z = i * 9 + 4.5, j * 9 + 4.5
        r = math.hypot(x, z)
        if r < 17 or r > RH - 8:
            continue
        k = h(i, j, 31)
        if (math.floor(x / 9), math.floor(z / 9)) in holes:
            continue
        if k < 0.32:
            along = h(i, j, 32) < 0.5
            hx, hz = (1.3, 0.6) if along else (0.6, 1.3)
            O.box(x - hx, 0, z - hz, x + hx, 0.95, z + hz, "grave")
            if h(i, j, 33) < 0.35:
                O.box(x - hx + 0.6, 0, z - hz - 0.9, x + hx + 0.6, 0.25, z + hz - 0.9, "saint")
                O.box(x - hx + 0.15, 0.95, z - hz + 0.15, x + hx - 0.15, 0.97, z + hz - 0.15, "soot")
            else:
                O.box(x - hx - 0.08, 0.95, z - hz - 0.08, x + hx + 0.08, 1.15, z + hz + 0.08, "saint")
                if h(i, j, 34) < 0.3:
                    figure(O, x, z, 1.05, "skeleton", 0 if along else 1, 0.9, "saint")
        elif k < 0.75:
            kind = ["saint", "angel", "mourner", "skeleton", "angel"][int(h(i, j, 35) * 5)]
            px, pz = x + (h(i, j, 36) - 0.5) * 3, z + (h(i, j, 37) - 0.5) * 3
            O.box(px - 0.45, 0, pz - 0.45, px + 0.45, 0.25, pz + 0.45, "grave")
            figure(O, px, pz, 0.25, kind, int(h(i, j, 38) * 4), 1.0 + 0.12 * h(i, j, 39))

# ---- four saints' enclosures ----
n_candle = 0
for k in range(4):
    O.part = f"chapel-{k}"
    c = k * math.pi / 2

    def dais(x, z, c=c):
        r = math.hypot(x, z)
        a = ang(x, z)
        if 40 <= r <= 51 and adiff(a, c) * r < 7:
            return ((0, 0.6, "grave"),)
        return ()
    raster(O, 0.5, -52, 52, -52, 52, dais)
    # a step up to it, along its front
    O.box(*[v for v in (min(math.cos(c) * 39.5 - math.sin(c) * -6.5, math.cos(c) * 40.5 - math.sin(c) * 6.5), 0,
                        min(math.sin(c) * 39.5 + math.cos(c) * -6.5, math.sin(c) * 40.5 + math.cos(c) * 6.5),
                        max(math.cos(c) * 39.5 - math.sin(c) * -6.5, math.cos(c) * 40.5 - math.sin(c) * 6.5), 0.3,
                        max(math.sin(c) * 39.5 + math.cos(c) * -6.5, math.sin(c) * 40.5 + math.cos(c) * 6.5))], "grave")
    cx, cz = math.cos(c), math.sin(c)
    sx, sz = -cz, cx
    for u in range(-13, 14):
        uu = u * 0.5
        if abs(uu) >= 1.2:
            bx, bz = cx * 40 + sx * uu, cz * 40 + sz * uu
            O.box(bx - 0.05, 0.6, bz - 0.05, bx + 0.05, 3.4, bz + 0.05, "iron")
        for side in (-1, 1):
            bx, bz = cx * (40 + (u + 13) * 0.42) + sx * side * 6.6, cz * (40 + (u + 13) * 0.42) + sz * side * 6.6
            O.box(bx - 0.05, 0.6, bz - 0.05, bx + 0.05, 3.4, bz + 0.05, "iron")
    for side in (-1, 1):
        O.box(min(cx * 40 + sx * side * 1.2, cx * 40 + sx * side * 6.6) - 0.06, 3.3, min(cz * 40 + sz * side * 1.2, cz * 40 + sz * side * 6.6) - 0.06,
              max(cx * 40 + sx * side * 1.2, cx * 40 + sx * side * 6.6) + 0.06, 3.45, max(cz * 40 + sz * side * 1.2, cz * 40 + sz * side * 6.6) + 0.06, "iron")
    px, pz = cx * 49, cz * 49
    O.box(px - 1.2, 0.6, pz - 1.2, px + 1.2, 2.4, pz + 1.2, "grave")
    face = [2, 3, 0, 1][k]
    figure(O, px, pz, 2.4, "saint", face, 1.7, "saint")
    n_candle += 1
    for q in range(9):
        qx, qz = px - cx * 2.2 + sx * (q - 4) * 0.45, pz - cz * 2.2 + sz * (q - 4) * 0.45
        top = 0.8 + 0.25 * h(k, q)
        O.box(qx - 0.06, 0.6, qz - 0.06, qx + 0.06, top, qz + 0.06, "candle")
        anchor(f"wick-{n_candle}-{q}", qx, top + 0.03, qz)
    anchor(f"candle-{n_candle}", px - cx * 2.2, 1.0, pz - cz * 2.2)
    O.box(px - cx * 3.4 - 0.5, 0.6, pz - cz * 3.4 - 0.5, px - cx * 3.4 + 0.5, 1.4, pz - cz * 3.4 + 0.5, "gold")
    for side in (-1, 1):
        figure(O, cx * 41.5 + sx * side * 2.4, cz * 41.5 + sz * side * 2.4, 0.6, "angel", [2, 3, 0, 1][k], 1.15)

# ---- the gallery 5.4 m up round the wall's inside, mourners on its balustrade; four stairs ----
O.part = "gallery"


STAIRS = [math.pi / 4 + k * math.pi / 2 + 0.16 for k in range(4)]


def mezz(x, z):
    r = math.hypot(x, z)
    if not (52 <= r <= RH):
        return ()
    a = ang(x, z)
    if any(adiff(a, d) * r < 3 for d in DOORS):
        return ()
    if 53.2 <= r <= 55.8 and any(0.10 < (a - s) % TAU < 0.295 for s in STAIRS):
        return ()  # the opening over each stair: headroom to come up through
    o = [(5.4, 6.0, "grave")]
    if r < 52.6 and h(int(a * 40)) > 0.3:
        o.append((6.0, 7.0, "grave"))
    return tuple(o)


raster(O, 0.5, -RH, RH, -RH, RH, mezz)
for k in range(48):
    a = (k + 0.5) / 48 * TAU
    if any(adiff(a, d) * 52 < 3.5 for d in DOORS) or h(k, 91) < 0.4:
        continue
    x, z = math.cos(a) * 52.8, math.sin(a) * 52.8
    face = 2 if abs(math.cos(a)) > abs(math.sin(a)) and math.cos(a) > 0 else 0 if abs(math.cos(a)) > abs(math.sin(a)) else 3 if math.sin(a) > 0 else 1
    figure(O, x, z, 6.0, "mourner" if k % 3 else "angel", face, 1.0, "saint")
O.part = "stair"
for k in range(4):
    a = STAIRS[k]
    for st in range(27):
        aa = a + st * 0.0105
        x, z = math.cos(aa) * 54.5, math.sin(aa) * 54.5
        O.box(x - 1, 0, z - 1, x + 1, 6.0 / 27 * (st + 1), z + 1, "grave")

# ---- the graveyard out to the Tower's wall: stelae, cypresses, figures ----
O.part = "yard"
n_br = 0
for k in range(220):
    a, r = h(k, 61) * TAU, 62 + h(k, 62) * 11
    x, z = math.cos(a) * r, math.sin(a) * r
    if any(adiff(a, d) * r < 3 for d in DOORS):
        continue
    q = h(k, 63)
    if q < 0.6:
        w = 0.4 + 0.3 * h(k, 64)
        O.box(x - w, 0, z - 0.12, x + w, 0.8 + 0.8 * h(k, 65), z + 0.12, "stone2" if h(k, 66) < 0.6 else "grave")
    elif q < 0.75:
        O.box(x - 0.3, 0, z - 0.3, x + 0.3, 2.5, z + 0.3, "timber")
        for t in range(4):
            rr = 0.9 - t * 0.18
            O.box(x - rr, 1.5 + t * 1.4, z - rr, x + rr, 3.0 + t * 1.4, z + rr, "leaf")
    elif q < 0.85:
        figure(O, x, z, 0, ["angel", "mourner", "saint", "skeleton"][int(h(k, 67) * 4)], int(h(k, 68) * 4), 1.0, "stone2" if h(k, 69) < 0.5 else None)
for k in range(8):
    a = DOORS[k]
    x, z = math.cos(a) * 61, math.sin(a) * 61
    O.box(x - 0.25, 0, z - 0.25, x + 0.25, 1.0, z + 0.25, "iron")
    n_br += 1
    anchor(f"brazier-{n_br}", x, 1.0, z)

# ---- the Tower's wall and the torn ceiling ----
tower_shell.walls(raw_box, BOTTOM)
tower_shell.ceiling_slab(raw_box)

# ---- the marks: the duel's, the rack's and the stand's, and the spawns ----
anchor("player", -3, 0, -22, math.pi)
anchor("clone", 3, 0, 22, 0)
anchor("rack", 0, 0, -57, 0)  # (every place has its own `shop-` anchor: only the bots' room reads this)
anchor("stand", -46, 0.6, 4.5, 0)
anchor("great-rack", 0, 0.6, -46, 0)
n = 0
for (r, off) in [(22, 0.0), (36, math.pi / 8), (66, 0.0)]:
    for q in range(8):
        # the first spot free of pillars, tombs and statues, walking round from its place
        for t in range(200):
            a = q * math.pi / 4 + off + math.pi / 16 + (t // 2) * 0.01 * (1 if t % 2 else -1)
            x, z = math.cos(a) * r, math.sin(a) * r
            if clear(x, z):
                break
        n += 1
        anchor(f"spawn-{n}", x, 0, z, math.atan2(x, z))

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
