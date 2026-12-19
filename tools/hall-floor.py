#!/usr/bin/env python3
"""The melee hall as a floor of the Tower (game/models/hall-floor.txt).

Ed, 2026-12-19: the melee deathmatch is a whole floor of the Tower, the
King's Guard's barracks on floor 12 (the "Drill Court" of the town-map
diorama, project files tower/town-map). The hall (hall.txt: the court on
its island in the spiked moat) stays as it is in the middle; this file is
everything round it, out to the Tower's arched wall:

  the bridges: from the walkway's moat-side openings (4 m up) across the
    moat, one stone bridge (3.2 m, kerbed) and one plank (1 m, no rail) a
    side, each landing on a stair down to the outer floor
  the barracks: four long blocks facing the bridges and four square ones on
    the diagonals, 8 m tall, hollow, a door in each face, a floor at 4 m
    and a walkable roof with a parapet, a stair up one end; planks across
    the alleys between their roofs
  the outer yard: pells, braziers (brazier-* anchors) and lamps on the
    blocks (lamp-* anchors), out to the wall
  the wall: R_IN to R_OUT, BAYS great arches with their sills at SILL (a
    window onto the land, not a door), the clerestory over them
  the ceiling: the floor above's slab, CEIL up, torn open over the middle
  spawns 13 to 20 in the alleys and on the roofs, so a match uses the floor
  the anchor `tower-floor`: the page's Vista draws the land, the clouds and
  the Tower round this floor as from LIFT up with the drum's radius

Run: python3 tools/hall-floor.py > game/models/hall-floor.txt
"""

import math
import sys

M = 1000
FLOOR = 12                    # the King's Guard's floor (Ed's diorama, 2026-12-19)
LIFT = FLOOR * 96 * M + 4 * M  # tools/tower-plan.py's level(f)
R_IN, R_OUT = 76 * M, 82 * M
BOTTOM = -6000                # the ground's bottom (hall.txt)
SILL = 3000                   # the arches' sill: windows on the land
BAYS = 16
ARCH, SPRING = 20 * M, 30 * M
CL_W, CL_SILL, CL_SPRING = 8 * M, 52 * M, 62 * M
CEIL, CEIL_T = 96 * M, 4 * M
HOLE = 36 * M
ROW, CELL = 2000, 1000
FIELD = 84000                # the hall's field grows to here (hall.txt)

out = []
count = 0


def box(name, mat, x0, y0, z0, x1, y1, z1, bx=1500, by=1000, bz=1500, cut=0):
    global count
    x0, x1 = sorted((int(x0), int(x1)))
    y0, y1 = sorted((int(y0), int(y1)))
    z0, z1 = sorted((int(z0), int(z1)))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {min(bx, x1 - x0)} {min(by, y1 - y0)} {min(bz, z1 - z0)} 0 {cut}")
    count += 1


def h(*a):
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


# a side's frame: u along the island's side, v outward from the middle (mm)
SIDES = {"s": lambda u, v: (u, -v), "n": lambda u, v: (-u, v), "e": lambda u, v: (v, u), "w": lambda u, v: (-v, -u)}
YAW = {"s": 0, "n": 3142, "e": -1571, "w": 1571}  # facing the middle


def sbox(side, name, mat, u0, y0, v0, u1, y1, v1, **k):
    f = SIDES[side]
    x0, z0 = f(u0, v0)
    x1, z1 = f(u1, v1)
    box(name, mat, x0, y0, z0, x1, y1, z1, **k)


def stair_out(side, name, mat, u0, u1, v0, steps=16, rise=250, tread=300):
    """steps down from 4 m at v0 outward to the floor (as boxes, one a step)"""
    for i in range(steps):
        top = rise * (steps - i)
        sbox(side, f"{name}-{i}", mat, u0, 0, v0 + i * tread, u1, top, v0 + (i + 1) * tread, by=min(1000, top))


def anchor(name, x, y, z, yaw=0):
    out.append(f"anchor {name} {int(x)} {int(y)} {int(z)} {int(yaw)}")


out.append("# The melee hall as a floor of the Tower (written by tools/hall-floor.py; see")
out.append("# its doc): the bridges, the barracks, the outer yard, the Tower's wall and")
out.append("# the torn ceiling round the hall (hall.txt).")
out.append("material towerstone stone ashlar 162 152 136 9 2400")
out.append("matter towerstone 0 0 0 1000 3 0")
anchor("tower-floor", 0, LIFT, R_OUT)
# (no `ground-unseen`: the hall's own ground, its court and moat, is drawn)

# ---- the bridges over the moat, and their stairs down ----
for side in "snew":
    # the stone bridge from the opening at u 14..18 (its kerbs 300 high)
    sbox(side, f"bridge-{side}", "concrete", 14400, 3700, 23900, 17600, 4000, 35000, bx=1600, by=300, bz=1500)
    sbox(side, f"bridge-{side}-kerb-a", "concrete", 14400, 4000, 24000, 14700, 4300, 35000, bx=300, by=300, bz=1500)
    sbox(side, f"bridge-{side}-kerb-b", "concrete", 17300, 4000, 24000, 17600, 4300, 35000, bx=300, by=300, bz=1500)
    sbox(side, f"bridge-{side}-pier", "concrete", 14600, -4000, 30000, 17400, 3700, 31000, bx=1400, bz=1000)
    stair_out(side, f"bridge-{side}-stair", "concrete", 14400, 17600, 35000)
    # the plank from the opening at u -18..-14: a timber 1 m wide, no rail, onto a pier with a narrow stair
    sbox(side, f"plank-{side}", "timber", -16500, 3850, 23900, -15500, 4000, 31500, bx=1000, by=150, bz=1500)
    sbox(side, f"plank-{side}-pier", "concrete", -17000, 0, 31000, -15000, 4000, 33000, bx=1000, bz=1000)
    stair_out(side, f"plank-{side}-stair", "concrete", -16800, -15200, 33000)

# ---- the barracks: hollow halls 8 m tall, a door in each face, bunks in
# rows, a walkable roof behind a parapet, a stair up the outside ----
WALL_T, BH = 600, 8000


def block(name, f, u0, v0, u1, v1):
    """a hollow block u0..u1 by v0..v1 in the frame f(u, v) -> (x, z): doors
    in every face, bunks, the roof, and a stair up its outer (v1) face"""
    def b(part, mat, a0, y0, c0, a1, y1, c1, **k):
        x0, z0 = f(a0, c0)
        x1, z1 = f(a1, c1)
        box(f"{name}-{part}", mat, x0, y0, z0, x1, y1, z1, **k)
    um, vm = (u0 + u1) / 2, (v0 + v1) / 2
    T = WALL_T
    # the faces along u (v0 and v1) and along v (u0 and u1), each in two halves round its door, a lintel over
    for (k, c0, c1) in [("a", v0, v0 + T), ("b", v1 - T, v1)]:
        b(f"face-{k}1", "concrete", u0, 0, c0, um - 1000, BH, c1)
        b(f"face-{k}2", "concrete", um + 1000, 0, c0, u1, BH, c1)
        b(f"face-{k}3", "concrete", um - 1000, 2400, c0, um + 1000, BH, c1)
    for (k, a0, a1) in [("c", u0, u0 + T), ("d", u1 - T, u1)]:
        b(f"face-{k}1", "concrete", a0, 0, v0 + T, a1, BH, vm - 1000)
        b(f"face-{k}2", "concrete", a0, 0, vm + 1000, a1, BH, v1 - T)
        b(f"face-{k}3", "concrete", a0, 2400, vm - 1000, a1, BH, vm + 1000)
    # the roof and its parapet, the parapet open where the stair comes up (the u1 end of the v1 face)
    b("roof", "concrete", u0, BH - 300, v0, u1, BH, v1, by=300)
    b("parapet-a", "concrete", u0, BH, v0, u1, BH + 900, v0 + 300, by=900)
    b("parapet-b", "concrete", u0, BH, v1 - 300, u1 - 1600, BH + 900, v1, by=900)
    b("parapet-c", "concrete", u0, BH, v0 + 300, u0 + 300, BH + 900, v1 - 300, by=900)
    b("parapet-d", "concrete", u1 - 300, BH, v0 + 300, u1, BH + 900, v1 - 300, by=900)
    # bunks: two rows along u, clear of the doors
    for i in range(int((u1 - u0 - 2 * T) // 2400)):
        bu = u0 + T + 600 + i * 2400
        if abs(bu + 450 - um) < 1600:
            continue
        for (c0, c1) in [(v0 + T + 200, v0 + T + 2200), (v1 - T - 2200, v1 - T - 200)]:
            b(f"bunk-{i}-{int(c0)}", "timber", bu, 0, c0, bu + 900, 600, c1, by=600)
    # the stair: 32 steps of 250 up the outside of the v1 face, rising toward u1
    for i in range(32):
        top = 250 * (i + 1)
        a0 = u1 - 1600 - (31 - i) * 300
        b(f"stair-{i}", "concrete", a0, 0, v1, a0 + 300, top, v1 + 1400, by=min(1000, top))
    # a lamp beside each door, outside
    lamps = []
    for (lu, lv, nu, nv) in [(um + 1400, v0, 0, -1), (um + 1400, v1, 0, 1), (u0, vm + 1400, -1, 0), (u1, vm + 1400, 1, 0)]:
        x, z = f(lu + nu * 250, lv + nv * 250)
        ox, oz = f(lu + nu, lv + nv)
        cx, cz = f(lu, lv)
        lamps.append((x, z, math.atan2(ox - cx, oz - cz)))
    return lamps


lamps = []
for side in "snew":
    lamps += block(f"barrack-{side}", SIDES[side], -10000, 44000, 10000, 56000)
for (qx, qz) in [(1, 1), (-1, 1), (-1, -1), (1, -1)]:
    tag = ("e" if qx > 0 else "w") + ("n" if qz > 0 else "s")
    lamps += block(f"barrack-{tag}", lambda u, v, qx=qx, qz=qz: (qx * u, qz * v), 36000, 36000, 46000, 46000)
for i, (x, z, yaw) in enumerate(lamps):
    anchor(f"lamp-barrack-{i + 1}", x, 2560, z, yaw * 1000)

# ---- the outer yard: pells and braziers in a ring ----
n_br = 0
for k in range(16):
    a = (k + 0.5) / 16 * 2 * math.pi
    r = 70000
    x, z = math.cos(a) * r, math.sin(a) * r
    if k % 2 == 0:
        for p in range(3):
            px, pz = x + (p - 1) * 1800 * -math.sin(a), z + (p - 1) * 1800 * math.cos(a)
            box(f"pell-{k}-{p}", "timber", px - 150, 0, pz - 150, px + 150, 1900, pz + 150, bx=300, by=950, bz=300)
    else:
        n_br += 1
        box(f"yard-brazier-{k}", "iron", x - 300, 0, z - 300, x + 300, 1000, z + 300, bx=600, by=1000, bz=600)
        anchor(f"brazier-{4 + n_br}", x, 1000, z)

# ---- the floor itself out to the wall: a slab at 0 (the hall's ground ends
# at its rim; four thin cuts at the field's foot clear the ground's cells
# beyond it, so the ground stays the hall's size) ----
F = FIELD
for (nm, x0, z0, x1, z1) in [("s", -F, -F, F, -31000), ("n", -F, 31000, F, F), ("w", -F, -31000, -31000, 31000), ("e", 31000, -31000, F, 31000)]:
    out.append(f"box floor-cut-{nm} concrete {x0} {BOTTOM} {z0} {x1} {BOTTOM + 100} {z1} 8000 100 8000 0 1")
    count += 1

# ---- the spawns out on the floor: the alleys between the blocks and behind them ----
n = 12
for side in "snew":
    f = SIDES[side]
    for (u, v) in [(-24000, 47000), (24000, 40000), (0, 62000)]:
        n += 1
        x, z = f(u, v)
        anchor(f"spawn-{n}", x, 0, z, math.atan2(x, z) * 1000)

# ---- the Tower's wall round the floor, and the torn ceiling (as yard-floor.py) ----


def half_open(w, spring, y):
    r = w / 2
    if y < spring:
        return r
    d = y - spring
    return math.sqrt(r * r - d * d) if d < r else -1


def rows(solid, y0, y1, name, mat, by=8000, row=ROW):
    n = 0
    for z0 in range(-R_OUT, R_OUT, row):
        zc = z0 + row / 2
        run = None
        for x0 in range(-R_OUT, R_OUT + CELL, CELL):
            on = x0 < R_OUT and solid(x0 + CELL / 2, zc)
            if on and run is None:
                run = x0
            elif not on and run is not None:
                box(f"{name}-{n}", mat, run, y0, z0, x0, y1, z0 + row, bx=8000, by=by, bz=row)
                n += 1
                run = None


def wall(y):
    def solid(x, z):
        r = math.hypot(x, z)
        if not (R_IN <= r < R_OUT):
            return False
        a = math.atan2(z, x) % (2 * math.pi)
        bay = 2 * math.pi / BAYS
        rm = (R_IN + R_OUT) / 2
        s = rm * abs((a % bay) - bay / 2)
        if y >= SILL:
            w = half_open(ARCH, SPRING, y)
            if w > 0 and s < w:
                return False
        s2 = rm * min(a % bay, bay - a % bay)
        if y >= CL_SILL:
            w = half_open(CL_W, CL_SPRING, y)
            if w > 0 and s2 < w:
                return False
        return True
    return solid


bands = [BOTTOM, SILL, SPRING]
bands += list(range(SPRING + 1000, SPRING + ARCH // 2 + 1000, 1000))
bands += [CL_SILL, CL_SPRING]
bands += list(range(CL_SPRING + 500, CL_SPRING + CL_W // 2 + 500, 500))
bands += [CEIL]
bands = sorted(set(bands))
for i in range(len(bands) - 1):
    y0, y1 = bands[i], bands[i + 1]
    rows(wall((y0 + y1) / 2), y0, y1, f"floor-wall-{i}", "towerstone", by=min(8000, y1 - y0))


def ceiling(x, z):
    r = math.hypot(x, z)
    if r >= R_OUT:
        return False
    a = math.atan2(z, x)
    k = (a / (2 * math.pi) + 0.5) * 24
    i = int(k)
    t = k - i
    t = t * t * (3 - 2 * t)
    rag = h(i % 24, 3) * (1 - t) + h((i + 1) % 24, 3) * t
    ragged = HOLE + (rag - 0.5) * 14 * M + (h(int(x // 2000), int(z // 2000), 7) - 0.5) * 3 * M
    return r >= ragged


rows(lambda x, z: max(abs(x), abs(z)) > 31000 and math.hypot(x, z) < R_IN + 500, -1000, 0, "floor-slab", "concrete", by=1000, row=1000)
rows(ceiling, CEIL, CEIL + CEIL_T, "floor-ceiling", "towerstone", by=CEIL_T)

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
