#!/usr/bin/env python3
"""The yard as a floor of the Tower (game/models/yard-floor.txt).

Ed, 2026-12-18: the Tower is the game's world, and Shellshock's yard is one
of its floors: a round floor ringed by the Tower's arched wall, the land
far below seen through the arches and the sun coming in through them.
2026-12-19: the floor itself is the wheel (tools/yard-wheel.py,
yard-wheel.txt) out to the wall; this file is what rings it:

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
GAL = 3000                   # the arches' sill: the wheel's outer gallery (yard-wheel.py)
BOTTOM = -4000               # the moat's floor
BAYS = 16
ARCH, SPRING = 20 * M, 30 * M
CL_W, CL_SILL, CL_SPRING = 8 * M, 52 * M, 62 * M
CEIL, CEIL_T = 96 * M, 4 * M
HOLE = 36 * M                # the torn hole's radius (more or less)
ROW = 1000                   # z rows
CELL = 500                  # x cells along a row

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
out.append("# its doc). The wall and the ceiling round the wheel (yard-wheel.txt).")
out.append("material towerstone stone ashlar 162 152 136 9 2400")
out.append("matter towerstone 0 0 0 1000 3 0")
out.append(f"anchor tower-floor 0 {LIFT} {R_OUT} 0")
# the page draws none of the ground: the wheel stands on the Tower's own floor, drawn by the Vista
out.append("anchor ground-unseen 0 0 0 0")

# (2026-12-19, the wheel: the floor itself is yard-wheel.txt's, out to the wall)

for i in range(len(bands) - 1):
    y0, y1 = bands[i], bands[i + 1]
    rows(wall((y0 + y1) / 2), y0, y1, f"floor-wall-{i}", "towerstone", by=min(8000, y1 - y0))


# 2026-12-23: mouldings on the wall's inner face, all the way round: a
# pilaster either side of each great arch with an impost at its springing, a
# stepped archivolt over it, string courses under and over the clerestory
def near(v):
    return int(round(v / 250)) * 250


def fascia(y0, y1, deep, on, name, cell=500, by=8000):
    """boxes `deep` in from the wall's face, y0..y1, where on(s, a) holds (s:
    mm along the face from the nearest great arch's middle)"""
    k = R_IN // cell + 1
    bay = 2 * math.pi / BAYS
    for j in range(-k, k):
        zc = j * cell + cell / 2
        run = None
        for i in range(-k, k + 1):
            xc = i * cell + cell / 2
            r, a = math.hypot(xc, zc), math.atan2(zc, xc) % (2 * math.pi)
            ok = i < k and R_IN - deep <= r < R_IN + cell / 2 and on(R_IN * abs((a % bay) - bay / 2), a)
            if ok and run is None:
                run = i
            elif not ok and run is not None:
                box(name, "towerstone", run * cell, y0, j * cell, i * cell, y1, (j + 1) * cell, bx=4000, by=min(by, y1 - y0), bz=cell)
                run = None


half = ARCH / 2
for (lo, hi, deep) in ((GAL, GAL + 700, 1300), (GAL + 700, SPRING - 900, 800), (SPRING - 900, SPRING - 400, 1200), (SPRING - 400, SPRING, 1500)):
    fascia(lo, hi, deep, lambda s, a: half <= s < half + 1300, "pilaster")
for y in range(SPRING, SPRING + ARCH // 2 + 1800, 500):
    d = y + 250 - SPRING
    ins = math.sqrt(max(0, half * half - d * d))
    for (wide, deep) in ((1700, 500), (900, 1000)):
        if d < half + wide:
            outs = math.sqrt((half + wide) ** 2 - d * d)
            fascia(y, y + 500, deep, lambda s, a: ins <= s < outs and (deep < 900 or h(int(s // 700), y, int(a * 9)) > 0.07), "archivolt")
for (y, t, deep) in ((44000, 500, 700), (44500, 400, 1200), (68000, 500, 700), (68500, 500, 1300)):
    fascia(y, y + t, deep, lambda s, a: h(int(a * 90), y) > 0.05, "tower-string")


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

# 2026-12-23, Ed: the hole overgrown, greenery hanging from it all round.
# Seen from 90 m under, so it is drawn big: mats of moss over the broken
# lip and back along the ceiling, bushes on it, curtains of ivy in clumps
# down from it, and the bare roots of what grows on the floor above. The
# leaves are yard-wheel.txt's soft ones (ivy, leaf, leaf-pale), shots and
# bodies pass; it all hangs over the keep and the garden, far over heads.
def grow(name, mat, x, y, z, w, t):
    global count
    x, y, z, w, t = (int(round(v / 20)) * 20 for v in (x, y, z, w, t))
    out.append(f"box {name} {mat} {x - w} {y - t} {z - w} {x + w} {y} {z + w} {2 * w} {max(20, t)} {2 * w} 0 0")
    count += 1


def strand(name, x, z, y, length, wide, seed, mats=("ivy", "leaf")):
    """one rope of leaves down from (x, y, z): clumps, swaying, thinning to its tip"""
    down, k = 0, 0
    while down < length:
        f = 1 - down / length
        t = 1500 + 1900 * h(seed, k)
        w = max(70, wide * (0.35 + 0.65 * f) * (0.55 + 0.7 * h(seed, k, 1)))
        x += (h(seed, k, 2) - 0.5) * 360
        z += (h(seed, k, 3) - 0.5) * 360
        v = h(seed, k, 4)
        grow(name, mats[0] if v < 0.55 else mats[1] if v < 0.88 else "leaf-pale", x, y - down, z, w, t)
        if h(seed, k, 5) < 0.35 * f + 0.1:  # a spray off its side
            a = h(seed, k, 6) * 2 * math.pi
            grow(name, "leaf-pale" if v > 0.6 else "leaf", x + math.cos(a) * w * 1.3, y - down - t * 0.3, z + math.sin(a) * w * 1.3, w * 0.6, t * 0.4)
        down += t - 80
        k += 1


C2 = 1000
rim, inner = [], []
for j in range(-62, 62):
    for i in range(-62, 62):
        x, z = (i + 0.5) * C2, (j + 0.5) * C2
        if not ceiling(x, z) or math.hypot(x, z) > 60 * M:
            continue
        openings = [(dx, dz) for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)) if not ceiling(x + dx * C2, z + dz * C2)]
        (rim if openings else inner).append((x, z, openings))


def thick(x, z):
    """how lush the rim is here, 0..1: great swags with thinner places between"""
    a = math.atan2(z, x) * 7 / math.pi
    i, f = math.floor(a), a % 1
    f = f * f * (3 - 2 * f)
    return h(i % 14, 91) * (1 - f) + h((i + 1) % 14, 91) * f


for n, (x, z, ways) in enumerate(rim):
    lush = 0.5 + 0.5 * thick(x, z)
    dx, dz = ways[int(h(n, 1) * len(ways))]
    ex, ez = x + dx * 520, z + dz * 520
    # the mat over the lip, and a bush on it
    grow("hole-moss", "moss", ex, CEIL + CEIL_T + 160, ez, 620 + 260 * h(n, 2), CEIL_T * (0.45 + 0.7 * h(n, 3) * lush))
    for b in range(1 + int(3 * lush)):
        grow("hole-bush", "leaf-pale" if h(n, b, 4) < 0.35 else "leaf" if h(n, b, 4) < 0.75 else "ivy", ex + (h(n, b, 5) - 0.5) * 1900, CEIL + CEIL_T + 500 - 2600 * h(n, b, 6), ez + (h(n, b, 7) - 0.5) * 1900, 330 + 420 * h(n, b, 8), 700 + 600 * h(n, b, 9))
    for b in range(1 + (h(n, 10) < lush) + (h(n, 11) < lush * 0.7)):
        strand("hole-ivy", ex + dx * 260 + (h(n, b, 12) - 0.5) * 900, ez + dz * 260 + (h(n, b, 13) - 0.5) * 900, CEIL + 1500 * h(n, b, 14), (4000 + 30000 * h(n, b, 15) ** 1.9) * (0.3 + 0.8 * lush), 270 + 230 * h(n, b, 16), n * 7 + b)
    if h(n, 17) < 0.13:  # a bare root, long and thin, wandering down
        rx, rz, seg = ex, ez, 9 + int(h(n, 18) * 14)
        for k in range(seg):
            rx, rz = rx + (h(n, k, 19) - 0.5) * 420, rz + (h(n, k, 20) - 0.5) * 420
            grow("hole-root", "bark", rx, CEIL + 800 - k * 1500, rz, 60 + 170 * (1 - k / seg), 1560)
for n, (x, z, _) in enumerate(inner):  # back along the ceiling's underside, thinning away from the hole
    back = min(math.hypot(x - rx, z - rz) for rx, rz, _ in rim) / 1000
    lush = (0.35 + 0.65 * thick(x, z)) * max(0, 1 - back / 15)
    for b in range(2):  # small overlapping pads, so the mat's edge frays instead of checking
        if h(n, b, 31) < lush * 1.25:
            grow("hole-moss", ("moss", "ivy", "leaf")[int(h(n, b, 32) ** 1.5 * 3)], x + (h(n, b, 33) - 0.5) * 1300, CEIL + 20, z + (h(n, b, 34) - 0.5) * 1300, 220 + 620 * h(n, b, 35) * (0.4 + lush), 100 + 700 * h(n, b, 36) * lush)
    if h(n, 37) < lush * 0.45:
        strand("hole-ivy", x, z, CEIL, 1500 + 14000 * h(n, 38) ** 2 * lush, 190 + 170 * h(n, 39), 90000 + n)

print("\n".join(out))
import sys
print(f"# {count} boxes", file=sys.stderr)
