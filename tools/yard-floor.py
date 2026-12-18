#!/usr/bin/env python3
"""The yard as a floor of the Tower (game/models/yard-floor.txt).

Ed, 2026-12-18: the Tower is the game's world, and Shellshock's yard (the
worn temple in a spiked moat) is one of its floors: a round floor ringed
by the Tower's arched wall, the land far below seen through the arches
and the sun coming in through them. The island, its moat and everything
on it stay as they are (yard.txt and the other yard files); this file
adds what is round them, all of it outside the field, to be seen, never
walked:

  the gallery: the floor of the Tower from the moat's rim (55 m out) to
    the wall, its top at the rim's (1 m)
  the wall: R_IN to R_OUT round the middle, from the moat's floor to the
    ceiling, BAYS great arches (ARCH wide, springing at SPRING, round
    heads) and over them a clerestory of small arches between the bays
  the ceiling: the slab of the floor above, CEIL up, CEIL_T thick, torn
    open over the middle (a ragged hole about HOLE across), so the sky
    and the rain still reach the court
  the anchor `tower-floor`: the page's Vista draws the land, the clouds
  and the Tower's drum round this floor as from LIFT up (y) with the
  drum's radius (z)

Run: python3 tools/yard-floor.py > game/models/yard-floor.txt
"""

import math

M = 1000
FLOOR = 20                   # Ed 2026-12-18: the end of the barracks, grazing the cloud deck's bottom (28 is the rootwork's, for later)
LIFT = FLOOR * 96 * M + 4 * M  # tools/tower-plan.py's level(f)
R_IN, R_OUT = 76 * M, 82 * M
RIM = 55 * M                 # the moat's outer rim (yard.txt)
GAL = 1000                   # the gallery's top: the rim's
BOTTOM = -4000               # the moat's floor
BAYS = 16
ARCH, SPRING = 20 * M, 30 * M
CL_W, CL_SILL, CL_SPRING = 8 * M, 52 * M, 62 * M
CEIL, CEIL_T = 96 * M, 4 * M
HOLE = 36 * M                # the torn hole's radius (more or less)
ROW = 2000                   # z rows
CELL = 1000                  # x cells along a row

out = []
count = 0


def box(name, mat, x0, y0, z0, x1, y1, z1, bx=8000, by=8000, bz=ROW):
    global count
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {bx} {by} {bz} 0 0")
    count += 1


def h(*a):
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def half_open(w, spring, y):
    """An arch's half-width (mm) at height y: w wide, round-headed from spring."""
    r = w / 2
    if y < spring:
        return r
    d = y - spring
    return math.sqrt(r * r - d * d) if d < r else -1


def rows(solid, y0, y1, name, mat, by=8000):
    """Boxes over each z row of the cells where solid(x, z) holds, y0..y1."""
    n = 0
    for z0 in range(-R_OUT, R_OUT, ROW):
        zc = z0 + ROW / 2
        run = None
        for x0 in range(-R_OUT, R_OUT + CELL, CELL):
            on = x0 < R_OUT and solid(x0 + CELL / 2, zc)
            if on and run is None:
                run = x0
            elif not on and run is not None:
                box(f"{name}-{n}", mat, run, y0, z0, x0, y1, z0 + ROW, by=by)
                n += 1
                run = None


def in_wall(x, z):
    r = math.hypot(x, z)
    return R_IN <= r < R_OUT


def wall(y):
    """The wall's cells at height y: the ring less the arches' openings."""
    def solid(x, z):
        if not in_wall(x, z):
            return False
        a = math.atan2(z, x) % (2 * math.pi)
        bay = 2 * math.pi / BAYS
        rm = (R_IN + R_OUT) / 2
        # a great arch at each bay's middle
        s = rm * abs((a % bay) - bay / 2)
        if y >= GAL:
            w = half_open(ARCH, SPRING, y)
            if w > 0 and s < w:
                return False
        # the clerestory's small arches between the bays (at the bays' ends)
        s2 = rm * min(a % bay, bay - a % bay)
        if y >= CL_SILL:
            w = half_open(CL_W, CL_SPRING, y)
            if w > 0 and s2 < w:
                return False
        return True
    return solid


# the bands of height where the wall's cells change
bands = [BOTTOM, GAL, SPRING]
bands += list(range(SPRING + 1000, SPRING + ARCH // 2 + 1000, 1000))
bands += [CL_SILL, CL_SPRING]
bands += list(range(CL_SPRING + 500, CL_SPRING + CL_W // 2 + 500, 500))
bands += [CEIL]
bands = sorted(set(bands))

out.append("# The yard as a floor of the Tower (written by tools/yard-floor.py; see")
out.append("# its doc). Outside the field: seen, never walked.")
out.append("material towerstone stone ashlar 162 152 136 9 2400")
out.append("matter towerstone 0 0 0 1000 3 0")
out.append(f"anchor tower-floor 0 {LIFT} {R_OUT} 0")

# the gallery: the Tower's floor round the moat
rows(lambda x, z: math.hypot(x, z) < R_IN and (abs(x) >= RIM or abs(z) >= RIM), GAL - 1000, GAL, "floor-gallery", "towerstone", by=1000)

for i in range(len(bands) - 1):
    y0, y1 = bands[i], bands[i + 1]
    rows(wall((y0 + y1) / 2), y0, y1, f"floor-wall-{i}", "towerstone", by=min(8000, y1 - y0))


# the ceiling, torn open over the middle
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


rows(ceiling, CEIL, CEIL + CEIL_T, "floor-ceiling", "towerstone", by=CEIL_T)

print("\n".join(out))
import sys
print(f"# {count} boxes", file=sys.stderr)
