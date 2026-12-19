"""The Tower's wall and torn ceiling round a floor of the Tower, shared by
the floors' tools (tools/hall-floor.py, tools/crypt-floor.py): the wall
from R_IN to R_OUT with BAYS great arches (their sills at SILL: windows on
the land, not doors) and the clerestory over them, and the floor above's
slab at CEIL, torn open over the middle (HOLE). As tools/yard-floor.py's.
"""

import math

M = 1000
R_IN, R_OUT = 76 * M, 82 * M
SILL = 3000
BAYS = 16
ARCH, SPRING = 20 * M, 30 * M
CL_W, CL_SILL, CL_SPRING = 8 * M, 52 * M, 62 * M
CEIL, CEIL_T = 96 * M, 4 * M
HOLE = 36 * M
ROW, CELL = 2000, 1000


def h(*a):
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def half_open(w, spring, y):
    r = w / 2
    if y < spring:
        return r
    d = y - spring
    return math.sqrt(r * r - d * d) if d < r else -1


def rows(box, solid, y0, y1, name, mat, by=8000, row=ROW):
    """boxes over the cells inside R_OUT where solid(x, z), runs along x merged"""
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


def walls(box, bottom):
    """the wall, from `bottom` (the place's ground's) up to the ceiling"""
    bands = [bottom, SILL, SPRING]
    bands += list(range(SPRING + 1000, SPRING + ARCH // 2 + 1000, 1000))
    bands += [CL_SILL, CL_SPRING]
    bands += list(range(CL_SPRING + 500, CL_SPRING + CL_W // 2 + 500, 500))
    bands += [CEIL]
    bands = sorted(set(bands))
    for i in range(len(bands) - 1):
        y0, y1 = bands[i], bands[i + 1]
        rows(box, wall((y0 + y1) / 2), y0, y1, f"floor-wall-{i}", "towerstone", by=min(8000, y1 - y0))


def ceiling_slab(box):
    rows(box, ceiling, CEIL, CEIL + CEIL_T, "floor-ceiling", "towerstone", by=CEIL_T)
