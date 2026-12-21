#!/usr/bin/env python3
"""Shellshock's floor of the Tower: the wheel (game/models/yard-wheel.txt).

Ed, 2026-12-19, after the square yard and its moat: the whole round floor
should be one designed circular system, not a square island with a ring
left over. He picked "the wheel" from the diorama
(https://claude.ai/artifact/7z4jCGXcfs5HK4UJaC9Gvq). Out from the middle:

  the keep: round, 30 m across, wall 2.5 m, on a plinth 3 m up (r < 20 m);
    five storeys of 6 m with windows, doors at the four axes, a straight
    stair up each storey through a slot in the floor above; a second tier
    (20 m across, two storeys, doors onto the first roof's terrace); a
    sealed lantern and a spire; four turrets on its diagonals
  the sunk garden (20-32 m): 3.5 m down, moss and trees; four bridges at
    the axes cross it from the plinth to the cloister's deck, and under
    each a stair down from the cloister's covered walk
  the cloister (32-38.5 m): a ring deck 3 m up on two rings of columns,
    a covered walk under it; a stair down to the field at each axis
  the field (38.5-62 m): 16 bays matching the Tower's great arches, groves
    (a tree, broken pillars) and ruins (two arcs of low wall, a shrine) in
    turn; eight spokes 3 m up on piers run over it, cloister to gallery,
    on the Tower's piers (22.5 + 45k degrees)
  the steps (62-68 m): six rings of 0.5 m steps up to the gallery
  the gallery (68 m to the wall): 3 m up, an arcade of columns, braziers,
    the spawns; three collapsed gaps in it (45, 180, 315 degrees) drop to
    the death below
  the perches: four limbs out through great arches over the drop (two
    plank catwalks, two sagging roots), a prize gun laid at each tip each
    round (`prize-<n>` anchors, strew.rs)
  the drop: no floor under the wheel's edge or the perches but spikes far
    below (the ground, SPIKES material, ABYSS down): a fall there kills

The wall, the arches (their sill at the gallery's height) and the torn
ceiling are tools/yard-floor.py's.

Run: python3 tools/yard-wheel.py > game/models/yard-wheel.txt
"""

import math
import sys

M = 1000
R_IN = 76 * M          # the Tower's wall's inner face (yard-floor.py)
EDGE = R_IN + 600      # the floor runs under the wall's foot
DECK = 3000            # the raised level: plinth, cloister, spokes, gallery
GARDEN = -3500         # the sunk garden's floor
ABYSS = -60000         # the spikes far below the edge
HALF = 98 * M          # the field's half-width: the perches' tips
TOP = 72 * M           # the field's top: over the spire
BAY = 2 * math.pi / 16
GAPS = (math.pi / 4, math.pi, 7 * math.pi / 4)   # the gallery's collapsed spans
GAP_HALF = 3500
CUT_R = 61 * M        # boxes reaching past this keep the ground under them (the drops)

out = []
n = [0]


def line(s):
    out.append(s)


def box(name, mat, x0, y0, z0, x1, y1, z1, bx=1000, by=1000, bz=1000, cut=1):
    x0, x1 = sorted((int(round(x0)), int(round(x1))))
    y0, y1 = sorted((int(round(y0)), int(round(y1))))
    z0, z1 = sorted((int(round(z0)), int(round(z1))))
    if x1 - x0 < 20 or y1 - y0 < 20 or z1 - z0 < 20:
        return
    # (2026-12-21) the spikes' ground is kept under the wheel's outer ring and
    # the perches: a 4 m ground cell under a box's middle is cut whole, so
    # the gallery's edge and a plank cut the ground out from under the gaps
    # beside them, and a body falling there met nothing (it was held up onto
    # the ceiling) and the bots' sense of edges saw no drop there
    if max(math.hypot(x, z) for x in (x0, x1) for z in (z0, z1)) > CUT_R:
        cut = 0
    n[0] += 1
    line(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {min(bx, x1 - x0)} {min(by, y1 - y0)} {min(bz, z1 - z0)} 0 {cut}")


def h(*a):
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def ang(x, z):
    return math.atan2(z, x) % (2 * math.pi)


def adiff(a, b):
    d = (a - b) % (2 * math.pi)
    return min(d, 2 * math.pi - d)


def near_axis(x, z, half):
    """Within `half` mm of one of the four axes (the bridges' and stairs' lanes)."""
    d = math.hypot(x, z)
    return any(adiff(ang(x, z), k * math.pi / 2) * d < half for k in range(4))


def raster(name, cell, rmax, fn, blocks=None):
    """fn(x, z) -> layers [(y0, y1, mat)] at a cell's middle; runs along x merged."""
    k = int(rmax // cell) + 1
    for j in range(-k, k):
        z0 = j * cell
        zc = z0 + cell / 2
        run = None
        for i in range(-k, k + 1):
            x0 = i * cell
            xc = x0 + cell / 2
            v = tuple(fn(xc, zc) or ()) if i < k and math.hypot(xc, zc) <= rmax else ()
            if run is not None and v == run[1]:
                continue
            if run is not None:
                for (y0, y1, mat) in run[1]:
                    bx, by, bz = (blocks or {}).get(mat, (1000, 1000, 1000))
                    box(name, mat, run[0], y0, z0, x0, y1, z0 + cell, bx, min(by, y1 - y0), bz)
            run = (x0, v)


def cyl(name, mat, cx, cz, r, y0, y1, cell=500, hollow=0, by=1000):
    k = int(r // cell) + 1
    for j in range(-k, k):
        zc = cz + j * cell + cell / 2
        xs = []
        for i in range(-k, k):
            d = math.hypot(i * cell + cell / 2, zc - cz)
            if d <= r and d >= hollow:
                xs.append(cx + i * cell)
        start = prev = None
        for x in xs + [None]:
            if x is not None and prev is not None and abs(x - prev - cell) < 1:
                prev = x
                continue
            if start is not None:
                box(name, mat, start, y0, zc - cell / 2, prev + cell, y1, zc + cell / 2, 1000, by, cell)
            start = prev = x


def cone(name, mat, cx, cz, r0, y0, y1, steps):
    for s in range(steps):
        r = max(r0 * (1 - s / steps), 300)
        cyl(name, mat, cx, cz, r, y0 + (y1 - y0) * s / steps, y0 + (y1 - y0) * (s + 1) / steps)


def column(name, x, z, y0, y1, r=500, mat="oldstone"):
    box(name, mat, x - r, y0 + 400, z - r, x + r, y1 - 400, z + r, 2 * r, 1000, 2 * r, 0)
    box(name + "-base", mat, x - r - 250, y0, z - r - 250, x + r + 250, y0 + 400, z + r + 250, 2 * r + 500, 400, 2 * r + 500, 0)
    box(name + "-cap", mat, x - r - 250, y1 - 400, z - r - 250, x + r + 250, y1, z + r + 250, 2 * r + 500, 400, 2 * r + 500, 0)


def stair(name, mat, x0, y0, z0, x1, z1, d, steps, rise):
    x0, x1 = sorted((int(x0), int(x1)))
    z0, z1 = sorted((int(z0), int(z1)))
    run = (x1 - x0 if d in ("px", "nx") else z1 - z0) // steps
    # the footprint a whole number of steps long, kept at its high end
    if d == "px":
        x0 = x1 - run * steps
    elif d == "nx":
        x1 = x0 + run * steps
    elif d == "pz":
        z0 = z1 - run * steps
    else:
        z1 = z0 + run * steps
    w = z1 - z0 if d in ("px", "nx") else x1 - x0
    bx, bz = (run, min(w, 1500)) if d in ("px", "nx") else (min(w, 1500), run)
    line(f"stair {name} {mat} {x0} {int(y0)} {z0} {x1} {z1} {d} {steps} {rise} 0 {bx} {rise} {bz} 1")


def tree(name, x, z, y, ht, seed):
    box(name + "-trunk", "timber", x - 700, y, z - 700, x + 700, y + ht, z + 700, 1400, 1000, 1400, 0)
    for b in range(9):
        ba = h(seed, b) * 2 * math.pi
        br = 1500 + h(seed, b, 1) * 3500
        by = y + ht * 0.55 + h(seed, b, 2) * ht * 0.5
        bx, bz = x + math.cos(ba) * br, z + math.sin(ba) * br
        box(name + "-crown", "leaf", bx - 1800, by - 1200, bz - 1800, bx + 1800, by + 1200, bz + 1800, 1200, 1200, 1200, 0)
    for r in range(5):
        ra = h(seed, r, 7) * 2 * math.pi
        for st in range(7):
            d = 1200 + st * 900
            rx, rz = x + math.cos(ra) * d, z + math.sin(ra) * d
            box(name + "-root", "timber", rx - 500, y, rz - 500, rx + 500, y + 500 - st * 60, rz + 500, 1000, 1000, 1000, 0)


# ---------------------------------------------------------------- header
line("# Shellshock's floor of the Tower: the wheel. Written by tools/yard-wheel.py:")
line("# rerun it, don't edit these lines by hand. Units mm; x east, y up, z north.")
line("plan 1")
line(f"field {-HALF} {ABYSS} {-HALF} {HALF} {TOP} {HALF}")
for m in (
    "concrete stone flag 184 180 171 5 2300",
    "concrete-worn stone rock 184 180 171 0 2300",
    "iron stone iron 70 68 66 10 7800",
    "timber timber grain 102 72 46 12 600",
    "coal stone coal 38 34 32 20 1350",
    "spikes stone iron 92 84 78 12 7800",
    "oldstone stone ashlar 150 146 132 10 2300",
    "ladder-iron stone iron 70 68 66 10 7800",
    "ladder-timber timber grain 102 72 46 12 600",
    "moss earth grass 74 92 52 18 900",
    "ivy timber grass 52 74 38 20 500",
    "leaf earth grass 62 90 44 18 500",
    "tile stone rock 150 82 50 12 1900",
    "gilt stone iron 176 140 70 8 7800",
):
    line("material " + m)
line("# (the yard, worn) the paint of age over the stone: streaks, pits, worn edges, moss")
line("wear 30 100 85 100")
for m in (
    "concrete 3000 300 3000 1000 3 0", "concrete-worn 3000 300 3000 1000 3 0", "iron 0 0 0 1200 0 0",
    "timber 90 140 120 250 4 5000", "coal 0 200 0 500 4 0", "spikes 0 0 0 1200 0 0",
    "oldstone 3000 300 3000 1000 3 0", "ladder-iron 0 0 0 1200 0 0", "ladder-timber 90 140 120 250 4 5000",
    "moss 20 60 30 50 4 0", "ivy 40 120 60 100 4 3000", "leaf 40 120 60 100 4 3000", "tile 2000 250 2000 1000 4 0", "gilt 0 0 0 1200 0 0",
):
    line("matter " + m)
line("burn timber 700 120 30000 0 6")
line("burn coal 900 200 0 0 1")
line("burn ivy 600 100 20000 0 4")
line("soft ladder-iron")
line("soft ladder-timber")
line("soft ivy")
line("soft leaf")
line("# the drop: spikes far below the edge (only out past the wheel; the wheel's boxes cut it)")
line(f"ground 4000 {ABYSS} 4000 0 1 spikes spikes 4000 0")
line(f"flat {-HALF} {-HALF} {HALF} {HALF} {ABYSS + 1000} 1")

# ---------------------------------------------------------------- the floor
FLOOR_BLOCKS = {"concrete": (1000, 1000, 1000), "oldstone": (1000, 1000, 1000), "moss": (1000, 300, 1000), "concrete-worn": (1000, 3000, 1000)}


def floor(x, z):
    d = math.hypot(x, z)
    a = ang(x, z)
    if d > EDGE:
        return None
    if d < 20000:  # the plinth
        return [(-1000, DECK - 1000, "concrete-worn"), (DECK - 1000, DECK, "concrete")]
    if d < 32000:  # the sunk garden, its bridges over it
        out = [(GARDEN - 1000, GARDEN - 300, "concrete-worn"), (GARDEN - 300, GARDEN, "moss")]
        if near_axis(x, z, 2000):
            out.append((DECK - 600, DECK, "concrete"))
        return out
    if d < 62000:  # the cloister's covered walk and the field
        return [(-1000, 0, "concrete")]
    if d < 68000:  # the steps up to the gallery
        k = min(5, int((d - 62000) // 1000))
        return [(-1000, (k + 1) * 500, "concrete")]
    for g in GAPS:  # the gallery's collapsed spans
        if adiff(a, g) * d < GAP_HALF + (h(int(d // 1000), g) - 0.5) * 1500:
            return None
    return [(-1000, DECK - 1000, "concrete-worn"), (DECK - 1000, DECK, "concrete")]


line("# ---- the floor: plinth, sunk garden, field, steps, gallery ----")
raster("wheel-floor", 1000, EDGE, floor, FLOOR_BLOCKS)


def walls(x, z):
    d = math.hypot(x, z)
    if 19500 <= d < 20000:  # the plinth's face and its parapet (gaps at the bridges)
        return [(GARDEN, DECK, "oldstone")] + ([] if near_axis(x, z, 2200) else [(DECK, DECK + 1100, "oldstone")])
    if 32000 <= d < 32500:  # the garden's outer face (a gap for each stair down)
        if near_axis(x, z, 1600):
            return None
        return [(GARDEN, 0, "oldstone"), (0, 1000, "oldstone")]


line("# ---- the plinth's and the garden's walls ----")
raster("wheel-wall", 500, 32600, walls)

line("# ---- the sunk garden: trees, and a stair down under each bridge ----")
for k in range(8):
    a = (k + 0.5) * math.pi / 4
    tree(f"garden-{k}", math.cos(a) * 26000, math.sin(a) * 26000, GARDEN, 11000 + h(k) * 5000, k)
steps = (0 - GARDEN) // 250
for (lo, hi, d) in ((26000, 32000, "px"), (-32000, -26000, "nx")):
    stair(f"garden-stair-{d}", "oldstone", lo, GARDEN, -1400, hi, 1400, d, steps, 250)
for (lo, hi, d) in ((26000, 32000, "pz"), (-32000, -26000, "nz")):
    stair(f"garden-stair-{d}", "oldstone", -1400, GARDEN, lo, 1400, hi, d, steps, 250)


# ---- the cloister: a deck 3 m up on columns, stairs down at the axes
def deck(x, z):
    d = math.hypot(x, z)
    if 32000 <= d < 38500:
        out = [(DECK - 500, DECK, "concrete")]
        if d >= 38000 and not near_axis(x, z, 1700):
            out.append((DECK, DECK + 1000, "oldstone"))
        return out


line("# ---- the cloister ----")
raster("cloister-deck", 1000, 38600, deck, {"concrete": (1000, 500, 1000)})
for k in range(24):
    a = (k + 0.5) * 2 * math.pi / 24
    for rr in (33200, 37600):
        column("cloister-col", math.cos(a) * rr, math.sin(a) * rr, 0, DECK - 500, 450)
csteps = DECK // 250
for (lo, hi, d) in ((38500, 44500, "nx"), (-44500, -38500, "px")):
    stair(f"cloister-stair-{d}", "concrete", lo, 0, -1400, hi, 1400, d, csteps, 250)
for (lo, hi, d) in ((38500, 44500, "nz"), (-44500, -38500, "pz")):
    stair(f"cloister-stair-{d}", "concrete", -1400, 0, lo, 1400, hi, d, csteps, 250)

line("# ---- the spokes: 3 m up on piers, cloister to gallery, on the Tower's piers ----")
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4
    c, s = math.cos(a), math.sin(a)

    def spoke(x, z, c=c, s=s):
        t = x * c + z * s
        w = -x * s + z * c
        if 38000 <= t <= 68500 and abs(w) <= 1500:
            return [(DECK - 500, DECK, "concrete")]

    raster(f"spoke-{k}", 500, 68600, spoke, {"concrete": (1000, 500, 1000)})
    for rr in range(44000, 68000, 6000):
        column(f"spoke-{k}-pier", c * rr, s * rr, 0, DECK - 500, 500)
    for rr in range(39000, 68000, 2000):
        for sd in (-1, 1):
            x, z = c * rr - s * sd * 1400, s * rr + c * sd * 1400
            box(f"spoke-{k}-rail", "iron", x - 60, DECK, z - 60, x + 60, DECK + 1000, z + 60, 120, 1000, 120, 0)

line("# ---- the field's bays: groves and ruins in turn ----")
for b in range(16):
    a = (b + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    if b % 2 == 0:
        tree(f"grove-{b}", c * 50000, s * 50000, 0, 9000 + h(b, 3) * 5000, b + 50)
        for i in range(7):
            aa = a + (i - 3) * 0.05
            rr = 44000 + (i % 2) * 12000
            column(f"grove-{b}-pillar", math.cos(aa) * rr, math.sin(aa) * rr, 0, 2000 + int(h(b, i) * 6000), 600)
    else:
        for rr in (46000, 55000):
            for i in range(-7, 8):
                if abs(i) in (2, 6):
                    continue
                aa = a + i * 1000 / rr
                x, z = math.cos(aa) * rr, math.sin(aa) * rr
                box(f"ruin-{b}-wall", "oldstone", x - 550, 0, z - 550, x + 550, 1200 + (900 if i % 4 == 0 else 0), z + 550, 1100, 1000, 1100, 0)
        x, z = c * 50500, s * 50500
        box(f"ruin-{b}-shrine", "oldstone", x - 2000, 0, z - 2000, x + 2000, 4500, z + 2000, 1000, 1500, 1000, 0)
        box(f"ruin-{b}-shrine-roof", "tile", x - 2600, 4500, z - 2600, x + 2600, 5300, z + 2600, 1300, 800, 1300, 0)

line("# ---- the gallery: an arcade, braziers ----")
for k in range(32):
    a = (k + 0.5) * 2 * math.pi / 32
    rr = 69500
    if any(adiff(a, g) * rr < GAP_HALF + 2000 for g in GAPS):
        continue
    column("gallery-col", math.cos(a) * rr, math.sin(a) * rr, DECK, DECK + 7000, 600)
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4 + 0.09
    x, z = math.cos(a) * 72000, math.sin(a) * 72000
    nm = f"brazier-{k + 1}"
    box(nm + "-leg", "iron", x - 50, DECK, z - 50, x + 50, DECK + 700, z + 50, 100, 700, 100, 0)
    box(nm + "-bowl", "iron", x - 300, DECK + 700, z - 300, x + 300, DECK + 850, z + 300, 600, 150, 600, 0)
    box(nm + "-coal", "coal", x - 200, DECK + 850, z - 200, x + 200, DECK + 930, z + 200, 400, 80, 400, 0)


# ---------------------------------------------------------------- the keep
def keep_storey(tag, rr, wall, y0, y1, nwin, doors):
    def f(x, z):
        d = math.hypot(x, z)
        if d < rr - wall or d > rr:
            return None
        a = ang(x, z)
        if doors and any(adiff(a, k * math.pi / 2) * rr < 2200 for k in range(4)):
            return [(y0 + 4500, y1, "oldstone")]
        if any(adiff(a, (k + 0.5) * 2 * math.pi / nwin) * rr < 900 for k in range(nwin)):
            return [(y0, y0 + 1500, "oldstone"), (y0 + 4200, y1, "oldstone")]
        return [(y0, y1, "oldstone")]
    raster(f"keep-{tag}-wall", 500, rr + 500, f)

    def string(x, z):
        d = math.hypot(x, z)
        if rr - 300 <= d <= rr + 400:
            return [(y1 - 500, y1, "concrete-worn")]
    raster(f"keep-{tag}-string", 500, rr + 500, string)


LANES = ((-2500, -500), (500, 2500))  # the keep's stairs, storey by storey in turn


def keep_floor(tag, r_in, y, slot=None):
    """the floor inside a storey's wall (r_in: the wall's inner face), on the walls' 0.5 m grid"""
    def f(x, z):
        if math.hypot(x, z) < r_in and not (slot is not None and abs(x) < 4000 and LANES[slot][0] - 500 <= z <= LANES[slot][1] + 500):
            return [(y - 400, y, "concrete")]
    raster(f"keep-{tag}-floor", 500, r_in, f, {"concrete": (1000, 400, 500)})


def merlons(tag, rr, y):
    k = int(2 * math.pi * rr / 2000)
    for i in range(k):
        a = i * 2 * math.pi / k
        x, z = math.cos(a) * (rr - 500), math.sin(a) * (rr - 500)
        box(f"keep-{tag}-merlon", "oldstone", x - 500, y, z - 500, x + 500, y + 1300, z + 500, 1000, 1300, 1000, 0)


line("# ---- the keep ----")
R1, W1, SH = 15000, 2500, 6000
y = DECK
for s in range(5):
    keep_storey(f"1-{s}", R1, W1, y, y + SH, 12, s == 0)
    keep_floor(f"1-{s}", R1 - W1, y + SH, slot=s % 2)
    stair(f"keep-1-{s}-stair", "oldstone", -4000, y, LANES[s % 2][0], 4000, LANES[s % 2][1], "px" if s % 2 == 0 else "nx", SH // 250, 250)
    y += SH
merlons("1", R1, y)
ROOF1 = y
R2, W2 = 10000, 2000
for s in range(2):
    keep_storey(f"2-{s}", R2, W2, y, y + SH, 8, s == 0)
    keep_floor(f"2-{s}", R2 - W2, y + SH)
    y += SH
merlons("2", R2, y)
R3 = 6000
cyl("keep-3-lantern", "oldstone", 0, 0, R3, y, y + 8000, hollow=R3 - 1500)
y += 8000
cone("keep-spire", "tile", 0, 0, R3 + 300, y, y + 14000, 10)
box("keep-spire-tip", "gilt", -150, y + 14000, -150, 150, min(TOP - 200, y + 16500), 150, 300, 1000, 300, 0)
for k in range(4):
    a = math.pi / 4 + k * math.pi / 2
    cx, cz = math.cos(a) * R1, math.sin(a) * R1
    cyl("keep-turret", "oldstone", cx, cz, 3000, DECK, ROOF1 + 6000, hollow=1700)
    cone("keep-turret-roof", "tile", cx, cz, 3600, ROOF1 + 6000, ROOF1 + 12000, 6)

# ---------------------------------------------------------------- the perches
line("# ---- the perches: limbs out through great arches over the drop, a prize at each tip ----")
for i, k in enumerate((1, 5, 9, 13)):
    a = (k + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    root = i % 2 == 1
    far = 95000 if root else 93000
    nm = f"perch-{i + 1}"
    for r in range(75000 if root else 81500, far, 500):
        t = min(1, max(0, (r - 82000) / (far - 82000)))
        yy = DECK + (int(450 * (1 - t) - 750 * math.sin(t * math.pi)) if root else 0)
        w = (900 if r > 82000 else 1400) if root else 650
        x, z = c * r, s * r
        box(nm + ("-root" if root else "-plank"), "timber", x - w, max(DECK, yy - 900) if r < 82000 else yy - (900 if root else 250), z - w, x + w, yy, z + w,
            2 * w, 900 if root else 250, 2 * w, 1)
        if not root and r > 82000 and r % 3000 == 0:
            box(nm + "-strut", "iron", x - 80, yy - 2500, z - 80, x + 80, yy - 250, z + 80, 160, 1000, 160, 0)
    ex, ez = c * (far + 1000), s * (far + 1000)
    box(nm + "-end", "timber", ex - 1500, DECK - 300, ez - 1500, ex + 1500, DECK, ez + 1500, 1000, 300, 1000, 1)
    px, pz = ex - c * 1200, ez - s * 1200
    line(f"anchor prize-{i + 1} {int(px)} {DECK} {int(pz)} {int(math.atan2(px, pz) * 1000)}")

# ---------------------------------------------------------------- the lights
# Ed, 2026-12-19: "at night it's pitch black, and impossible to fight in":
# fire bowls (`brazier-*`: a heap of flames and a wide pool, day and
# night), torches in sconces and hanging lanterns (`lamp-*`: lit at dusk,
# the anchor the flame), candle shrines (`candle-*`: one low warm pool for
# the bank, each candle's own flame a `wick-*`), and fireflies over the
# garden and the groves (`fireflies-*`: x y z, the cloud's radius as yaw)
# (game/client/firelight.js, main.js fireFrame).
line("# ---- the lights: fire bowls, sconces, hanging lanterns, candle shrines, fireflies ----")
LIGHTS = {"lamp": 0, "brazier": 0, "candle": 0}


def light(kind, x, y, z, yaw=0):
    LIGHTS[kind] += 1
    nm = f"{kind}-{LIGHTS[kind]}"
    line(f"anchor {nm} {int(x)} {int(y)} {int(z)} {int(yaw)}")
    return nm


def fire_bowl(x, y, z, base=0, wide=1000):
    """a fire bowl standing at (x, z) on y: a stone foot `base` high, an iron bowl, coals"""
    if base:
        box("bowl-foot", "oldstone", x - 450, y, z - 450, x + 450, y + base, z + 450, 900, base, 900, 0)
        y += base
    else:
        box("bowl-leg", "iron", x - 80, y, z - 80, x + 80, y + 700, z + 80, 160, 700, 160, 0)
        y += 700
    hw = wide // 2
    box("bowl", "iron", x - hw, y, z - hw, x + hw, y + 200, z + hw, wide, 200, wide, 0)
    box("bowl-coal", "coal", x - hw + 100, y + 200, z - hw + 100, x + hw - 100, y + 280, z + hw - 100, wide - 200, 80, wide - 200, 0)
    light("brazier", x, y + 280 + 450, z)


def sconce(x, y, z, ox, oz):
    """a torch in an iron sconce on a wall at (x, z) facing (ox, oz); its flame at y"""
    tx, tz = x + ox * 160, z + oz * 160
    bx, bz = x + ox * 80, z + oz * 80
    box("sconce", "iron", bx - 90, y - 460, bz - 90, bx + 90, y - 310, bz + 90, 180, 150, 180, 0)
    box("sconce-torch", "timber", tx - 35, y - 310, tz - 35, tx + 35, y - 100, tz + 35, 70, 210, 70, 0)
    light("lamp", tx, y, tz, math.atan2(ox, oz) * 1000)


def lantern(x, y, z, drop):
    """a lantern hung `drop` under y (a beam or an arm): chain, an open iron cage, its flame"""
    box("lantern-chain", "iron", x - 25, y - drop + 400, z - 25, x + 25, y, z + 25, 50, 400, 50, 0)
    yb = y - drop
    box("lantern-cap", "iron", x - 200, yb + 330, z - 200, x + 200, yb + 400, z + 200, 400, 70, 400, 0)
    box("lantern-pan", "iron", x - 170, yb, z - 170, x + 170, yb + 60, z + 170, 340, 60, 340, 0)
    for (sx, sz) in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
        box("lantern-bar", "iron", x + sx * 170 - 25, yb + 60, z + sz * 170 - 25, x + sx * 170 + 25, yb + 330, z + sz * 170 + 25, 50, 270, 50, 0)
    light("lamp", x, yb + 200, z)


def post_lantern(x, y, z, ox, oz, tall=2800):
    """an iron post on y with an arm out toward (ox, oz) and a lantern hung from it"""
    box("lamp-post", "iron", x - 70, y, z - 70, x + 70, y + tall, z + 70, 140, 1000, 140, 0)
    ax0, az0, ax1, az1 = x, z, x + ox * 700, z + oz * 700
    box("lamp-arm", "iron", min(ax0, ax1) - 40, y + tall - 120, min(az0, az1) - 40, max(ax0, ax1) + 40, y + tall, max(az0, az1) + 40, 100, 120, 100, 0)
    lantern(ax1, y + tall - 120, az1, 800)


def candles(x, y, z, ox, oz, n=7, ledge=True):
    """a candle shrine: a stone ledge at (x, z) on y, long across (ox, oz), votive candles on it"""
    tx, tz = -oz, ox
    if ledge:
        for u in (-650, 0, 650):
            lx, lz = x + tx * u, z + tz * u
            box("shrine-ledge", "oldstone", lx - 380, y, lz - 380, lx + 380, y + 700, lz + 380, 760, 700, 760, 0)
        y += 700
    for i in range(n):
        u = (i / max(1, n - 1) - 0.5) * 1500 + (h(x, z, i) - 0.5) * 120
        v = (h(z, x, i) - 0.5) * 260
        cx, cz = x + tx * u + ox * v, z + tz * u + oz * v
        ht = 90 + int(h(i, x) * 160)
        box("candle", "gilt", cx - 30, y, cz - 30, cx + 30, y + ht, cz + 30, 60, ht, 60, 0)
        line(f"anchor wick-{LIGHTS['candle'] + 1}-{i} {int(cx)} {int(y + ht + 30)} {int(cz)} 0")
    light("candle", x + ox * 200, y + 250, z + oz * 200)


# the gallery: a fire bowl by each pier of the Tower's wall (the spokes'
# ends have theirs, the bowls above, lit), a torch on the wall's face
# between every pair of great arches, a sconce on every other column
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4 + 0.09
    light("brazier", math.cos(a) * 72000, DECK + 930 + 450, math.sin(a) * 72000)
for k in range(8):
    a = k * math.pi / 4 + 0.09
    if any(adiff(a, g) * 72000 < GAP_HALF + 3000 for g in GAPS):
        continue
    fire_bowl(math.cos(a) * 72000, DECK, math.sin(a) * 72000)
for k in range(16):
    a = k * BAY
    if any(adiff(a, g) * R_IN < GAP_HALF + 2500 for g in GAPS):
        continue
    c, s = math.cos(a), math.sin(a)
    for sd in (-1, 1):
        aa = a + sd * 3200 / R_IN
        sconce(math.cos(aa) * R_IN, DECK + 3800, math.sin(aa) * R_IN, -math.cos(aa), -math.sin(aa))
for k in range(0, 32, 2):
    a = (k + 0.5) * 2 * math.pi / 32
    if any(adiff(a, g) * 69500 < GAP_HALF + 2000 for g in GAPS):
        continue
    sconce(math.cos(a) * 68900, DECK + 2700, math.sin(a) * 68900, -math.cos(a), -math.sin(a))

# the spokes: a lantern post at a third and two thirds of the way, sides in turn
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4
    c, s = math.cos(a), math.sin(a)
    for j, rr in enumerate((47000, 59000)):
        sd = 1 if (j + k) % 2 == 0 else -1
        post_lantern(c * rr - s * sd * 1250, DECK, s * rr + c * sd * 1250, -s * sd, c * sd)

# the cloister: lanterns hung under its deck over the covered walk, torches
# on the outer columns' faces looking out on the field
for k in range(24):
    a = (k + 0.5) * 2 * math.pi / 24
    c, s = math.cos(a), math.sin(a)
    if k % 2 == 0:
        sconce(c * 38100, 2100, s * 38100, c, s)
    else:
        lantern(c * 35400, DECK - 500, s * 35400, 400)

# the keep: torches either side of each door, two in each storey, fire
# bowls on the first roof's terrace at the axes
for k in range(4):
    a = k * math.pi / 2
    c, s = math.cos(a), math.sin(a)
    for sd in (-1, 1):
        aa = a + sd * 2900 / R1
        sconce(math.cos(aa) * R1, DECK + 3200, math.sin(aa) * R1, math.cos(aa), math.sin(aa))
for st in range(7):
    rin, y0 = (R1 - W1, DECK + st * SH) if st < 5 else (R2 - W2, ROOF1 + (st - 5) * SH)
    for q in (0, 1):
        aa = math.pi / 4 + (q * 2 + st % 2) * math.pi / 2 + 0.2
        sconce(math.cos(aa) * rin, y0 + 3600, math.sin(aa) * rin, -math.cos(aa), -math.sin(aa))
for k in range(4):
    a = k * math.pi / 2
    fire_bowl(math.cos(a) * 12600, ROOF1, math.sin(a) * 12600, base=500)

# the plinth's foot and the garden: candle shrines under the trees and on
# the plinth's face, a lantern post by each bridge's middle, fireflies
for k in range(8):
    a = (k + 0.5) * math.pi / 4
    c, s = math.cos(a), math.sin(a)
    candles(c * 30900, GARDEN, s * 30900, -c, -s)
    a2 = k * math.pi / 4 + math.pi / 8 + (0.3 if k % 2 else -0.3)
    candles(math.cos(a2) * 21000, GARDEN, math.sin(a2) * 21000, math.cos(a2), math.sin(a2), n=9)
for k in range(4):
    a = k * math.pi / 2
    c, s = math.cos(a), math.sin(a)
    post_lantern(c * 26000 - s * 1750, DECK, s * 26000 + c * 1750, -s, c, tall=2600)
    a2 = a + math.pi / 4
    fire_bowl(math.cos(a2) * 24500, GARDEN, math.sin(a2) * 24500, base=700, wide=1100)
for k in range(8):
    a = (k + 0.5) * math.pi / 4
    line(f"anchor fireflies-{k + 1} {int(math.cos(a) * 26000)} {GARDEN + 2500} {int(math.sin(a) * 26000)} 6000")

# the field: a fire bowl on a stone foot by each grove's tree, candles at
# each ruined shrine's foot, fireflies in the groves
for b in range(16):
    a = (b + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    if b % 2 == 0:
        aa = a + 0.06
        fire_bowl(math.cos(aa) * 55500, 0, math.sin(aa) * 55500, base=800, wide=1200)
        line(f"anchor fireflies-{9 + b // 2} {int(c * 50000)} 2500 {int(s * 50000)} 7000")
    else:
        out_of = 2000 / max(abs(c), abs(s)) + 700  # clear of the shrine's square foot
        candles(c * (50500 - out_of), 0, s * (50500 - out_of), -c, -s, n=9)

# the perches: a lantern on a post at each tip, the prize lit
for i, k in enumerate((1, 5, 9, 13)):
    a = (k + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    far = 95000 if i % 2 == 1 else 93000
    ex, ez = c * (far + 1000) - s * 1300, s * (far + 1000) + c * 1300
    post_lantern(ex, DECK, ez, -s, c, tall=2600)

print(f"# lights: {LIGHTS}", file=sys.stderr)

# ---------------------------------------------------------------- anchors
line("# ---- the spawns: the gallery at the arches, and the cloister's deck ----")
k = 0
for b in range(16):
    a = (b + 0.5) * BAY
    x, z = math.cos(a) * 72500, math.sin(a) * 72500
    k += 1
    line(f"anchor gun-spawn-{k} {int(x)} {DECK} {int(z)} {int(math.atan2(x, z) * 1000)}")
for q in range(4):
    a = math.pi / 4 + q * math.pi / 2
    x, z = math.cos(a) * 35300, math.sin(a) * 35300
    k += 1
    line(f"anchor gun-spawn-{k} {int(x)} {DECK} {int(z)} {int(math.atan2(-x, -z) * 1000)}")
line("# the duel's marks (unused by Shellshock); the duel's racks and stands put")
line("# far off past the floor's sight (Ed 2026-12-19: they stood on the field)")
line(f"anchor player 0 {DECK} -17000 0")
line(f"anchor clone 0 {DECK} 17000 3141")
line("anchor rack 0 0 -900000 0")
line("anchor stand -900000 0 0 0")
for q in range(4):
    a = q * math.pi / 2
    line(f"anchor spawn-{q + 1} {int(math.cos(a) * 50000)} 0 {int(math.sin(a) * 50000)} 0")

print("\n".join(out))
print(f"# {n[0]} boxes", file=sys.stderr)
