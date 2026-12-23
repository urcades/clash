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
    # each tread: the stone under it, whole, to the bottom of its wear (the
    # bots' map stands on that one's top), and what is left over it: two
    # rows across, the back and the nosing, dipped where feet land
    across = d in ("pz", "nz")
    lo, wide = (x0, x1 - x0) if across else (z0, z1 - z0)
    cols = [q(wide * i / 14, 20) for i in range(15)]
    for i in range(steps):
        top = int(y0) + rise * (i + 1)
        near, far = i * run, (i + 1) * run
        nose = near + q(run * 0.3, 20)

        def put(tag, a, b, u0, u1, ya, yb, cut):
            if d in ("px", "pz"):
                a, b = (x0 if d == "px" else z0) + a, (x0 if d == "px" else z0) + b
            else:
                a, b = (x1 if d == "nx" else z1) - b, (x1 if d == "nx" else z1) - a
            u0, u1 = lo + u0, lo + u1
            box(name + tag, mat, *((u0, ya, a, u1, yb, b) if across else (a, ya, u0, b, yb, u1)), 1500, 4000, 1500, cut)
        put("", near, far, 0, wide, int(y0), top - 80, 1)
        for (a, b, more) in ((near, nose, 1), (nose, far, 0)):
            start, was = 0, None
            for k in range(15):
                dip = None
                if k < 14:
                    lane = max(0, 1 - (abs((k + 0.5) / 7 - 1) / 0.75) ** 2)
                    dip = min(80, 20 * int(2.4 * lane + more * (0.6 + 0.9 * h(i, k, x0, z0)) + (2 if more and h(k, i, y0, 8) < 0.12 else 0)))
                if dip == was:
                    continue
                if was is not None and was < 80:
                    put("-worn", a, b, cols[start], cols[k], top - 80, top - was, 0)
                start, was = k, dip


def cells(cell, r0, r1):
    """the middles of a cell-wide grid's cells whose middle is r0..r1 out: (i, j, x, z)"""
    k = int(r1 // cell) + 1
    for j in range(-k, k):
        z = j * cell + cell / 2
        if abs(z) > r1:
            continue
        far = math.sqrt(r1 * r1 - z * z)
        near = math.sqrt(max(0, r0 * r0 - z * z))
        for i in range(int(-far // cell) - 1, int(far // cell) + 2):
            x = i * cell + cell / 2
            if near - cell <= abs(x) <= far + cell and r0 <= math.hypot(x, z) < r1:
                yield i, j, x, z


def patch(name, cell, r0, r1, fn, blocks=None, ox=0, oz=0, cut=1, square=0, most=8000):
    """fn(x, z) -> layers [(y0, y1, mat)] at each cell's middle, in the fewest
    boxes that cover it (rectangles of equal cells): a round thing on a fine
    grid costs its outline, not its area. `square`: a square that wide round
    (ox, oz) instead of the ring r0..r1 round it."""
    grid = {}
    if square:
        k = int(square / 2 // cell) + 1
        it = ((i, j, i * cell + cell / 2, j * cell + cell / 2) for j in range(-k, k) for i in range(-k, k))
    else:
        it = cells(cell, r0, r1)
    for i, j, x, z in it:
        v = tuple(fn(ox + x, oz + z) or ())
        for lay in v:
            grid.setdefault(lay, set()).add((i, j))
    lim = max(1, int(most // cell))
    for (y0, y1, mat), left in grid.items():
        bx, by, bz = (blocks or {}).get(mat, (1000, 1000, 1000))
        for c in sorted(left, key=lambda c: (c[1], c[0])):
            if c not in left:
                continue
            i, j = c
            i1 = i + 1
            while i1 - i < lim and (i1, j) in left:
                i1 += 1
            j1 = j + 1
            while j1 - j < lim and all((a, j1) in left for a in range(i, i1)):
                j1 += 1
            for b in range(j, j1):
                for a in range(i, i1):
                    left.discard((a, b))
            box(name, mat, ox + i * cell, y0, oz + j * cell, ox + i1 * cell, y1, oz + j1 * cell, bx, min(by, y1 - y0), bz, cut)


def q(v, to):
    return int(round(v / to)) * to


def drift(x, z, wide, *k):
    """slow noise 0..1 over the floor, `wide` mm across"""
    i, j = math.floor(x / wide), math.floor(z / wide)
    fx, fz = x / wide - i, z / wide - j
    fx, fz = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)
    a = h(i, j, *k) * (1 - fx) + h(i + 1, j, *k) * fx
    b = h(i, j + 1, *k) * (1 - fx) + h(i + 1, j + 1, *k) * fx
    return a * (1 - fz) + b * fz


def slab(x, z, y, under=1000, mat="concrete", size=1000):
    """a paving slab's layers at (x, z): most lie true, some have sunk or
    heaved a voxel or three, a few are gone and moss lies in their beds"""
    i, j = math.floor(x / size), math.floor(z / size)
    v, damp = h(i, j, 31), drift(x, z, 7000, 5)
    if v < 0.05 + 0.2 * max(0, damp - 0.45) and h(math.floor(x / size * 2), math.floor(z / size * 2), 33) < 0.6:
        return [(y - under, y - 80, "concrete-worn"), (y - 80, y - 40, "moss")]
    dy = -20 if v < 0.3 else -40 if v < 0.42 else -60 if v < 0.48 else 20 if v > 0.95 else 0
    return [(y - under, y + dy, mat)]


def arcade(name, r0, r1, y0, y1, n, phase, half, spring, rise, cell=250, mat="oldstone", skip=None, step=100, foot=None):
    """a ring r0..r1 round the middle, y0..y1, of n arches `half` mm half-wide,
    springing at `spring` and rising `rise` more: piers between them. `foot`:
    the piers start there (their columns are drawn apart)"""
    rm = (r0 + r1) / 2

    def f(x, z):
        a = ang(x, z)
        if skip is not None and skip(a, x, z):
            return None
        s = adiff((a - phase) * n % (2 * math.pi), 0) / n * rm
        if s < half:
            yy = q(spring + rise * math.sqrt(1 - (s / half) ** 2), step)
            return [(yy, y1, mat)] if yy < y1 - 20 else None
        return [(y0 if foot is None else foot, y1, mat)]
    patch(name, cell, r0, r1, f, {mat: (1000, 1500, 1000)}, cut=0)


def pier(name, x, z, y0, y1, r=500, mat="oldstone", whole=True):
    """a round-shouldered column of worn drums on a moulded base, under a
    moulded capital; `whole` False: broken off, its top ragged"""
    x, z, seed = q(x, 20), q(z, 20), h(x, z)
    up = y0
    for (d, t) in ((260, 160), (200, 100), (120, 60), (160, 60)):
        nick = 60 if h(seed, d) < 0.35 else 0
        box(name + "-base", mat, x - r - d + nick, up, z - r - d, x + r + d, up + t, z + r + d - nick, 4000, t, 4000, 0)
        up += t
    top = y1 - (440 if whole else 0)
    k = 0
    while up < top - 200:
        t = min(1000 - q(h(seed, k) * 260, 20), top - up)
        if top - up - t < 300:
            t = top - up
        w = r - q(h(seed, k, 3) * 45, 20)
        m = q(w * 0.62, 20)
        last = not whole and up + t >= top
        for kk, (a, b) in enumerate(((w, m), (m, w), (q(w * 0.84, 20), q(w * 0.84, 20)))):
            cutoff = q(h(seed, kk, 9) * 500, 20) if last else 0
            box(name, mat, x - a, up, z - b, x + a, up + max(120, t - cutoff), z + b, 4000, 2000, 4000, 0)
        up += t
        k += 1
    if whole:
        for (d, t) in ((60, 60), (20, 80), (100, 100), (180, 80), (260, 120)):
            nick = 80 if h(seed, d, 2) < 0.4 else 0
            box(name + "-cap", mat, x - r - d, up, z - r - d + nick, x + r + d - nick, up + t, z + r + d, 4000, t, 4000, 0)
            up += t


def stone(name, x0, y0, z0, x1, y1, z1, mat="oldstone", seed=0, by=1500):
    """a dressed stone, its top and corners eaten back a voxel at a time"""
    x0, y0, z0, x1, y1, z1 = (q(v, 20) for v in (x0, y0, z0, x1, y1, z1))
    s = h(x0, z0, y1, seed)
    y = y1 - 120
    box(name, mat, x0, y0, z0, x1, y, z1, 1000, by, 1000, 0)
    ins = [20, 0, 20, 0]
    for lay in range(3):
        ins = [v + q(h(s, lay, e) * 50, 20) for e, v in enumerate(ins)]
        ax0, az0, ax1, az1 = x0 + ins[0], z0 + ins[1], x1 - ins[2], z1 - ins[3]
        if ax1 - ax0 < 80 or az1 - az0 < 80:
            break
        c = q(min(ax1 - ax0, az1 - az0) * (0.12 + 0.35 * h(s, lay, 8)), 20)
        # one corner bitten away: two boxes round it
        if h(s, 11) < 0.5:
            box(name + "-top", mat, ax0, y, az0, ax1 - c, y + 40, az1, 4000, 40, 4000, 0)
            box(name + "-top", mat, ax1 - c, y, az0 + c, ax1, y + 40, az1, 4000, 40, 4000, 0)
        else:
            box(name + "-top", mat, ax0 + c, y, az0, ax1, y + 40, az1, 4000, 40, 4000, 0)
            box(name + "-top", mat, ax0, y, az0, ax0 + c, y + 40, az1 - c, 4000, 40, 4000, 0)
        y += 40


def railing(name, at, length, ruin=0.3, seed=0, tall=1050, low=True):
    """an iron railing along at(s) -> (x, y, z), s mm along it: posts, two
    rails, balusters; `ruin` (0..1) how much of it has rusted away"""
    BAYL = 2400
    bays = max(1, int(round(length / BAYL)))
    bl = length / bays
    was = None
    for b in range(bays + 1):
        fate = h(seed, b, length) if b < bays else 1
        gone = b < bays and fate < ruin * 0.45
        bent = b < bays and not gone and fate < ruin
        if (b < bays and not gone) or was is False:  # a post at each standing bay's ends
            x, y, z = at(min(length, b * bl))
            x, y, z = q(x, 20), q(y, 20), q(z, 20)
            box(name + "-post", "iron", x - 50, y - 60, z - 50, x + 50, y + tall + 60, z + 50, 100, 2000, 100, 0)
            box(name + "-knob", "iron", x - 80, y + tall + 60, z - 80, x + 80, y + tall + 180, z + 80, 160, 120, 160, 0)
        was = gone if b < bays else None
        if b == bays or gone:
            continue
        lost = h(seed, b, 5)
        for (up, wide, thick) in ((tall - 50, 110, 50), (180, 110, 40))[:2 if low else 1]:
            if bent and up > 500 and lost < 0.35:
                continue
            run = None
            n_ = int(bl / 40)
            for t in range(n_ + 1):
                s = b * bl + t * 40
                x, y, z = at(min(length, s))
                sag = -math.sin(t / n_ * math.pi) * 140 * lost if bent and up > 500 else 0
                c = (q(x, 100), q(y + up + sag, 40), q(z, 100))
                if run is not None and c[1] == run[1][1] and (c[0] == run[0][0] == run[1][0] or c[2] == run[0][2] == run[1][2]):
                    run = (run[0], c)
                    continue
                if run is not None:
                    a, e = run
                    box(name, "iron", min(a[0], e[0]) - wide / 2, a[1], min(a[2], e[2]) - wide / 2, max(a[0], e[0]) + wide / 2, a[1] + thick, max(a[2], e[2]) + wide / 2, 4000, thick, 4000, 0)
                run = (c, c)
            a, e = run
            box(name, "iron", min(a[0], e[0]) - wide / 2, a[1], min(a[2], e[2]) - wide / 2, max(a[0], e[0]) + wide / 2, a[1] + thick, max(a[2], e[2]) + wide / 2, 4000, thick, 4000, 0)
        nb = max(1, int(bl / 300))
        for t in range(1, nb):
            if h(seed, b, t) < (0.35 if bent else 0.05 + ruin * 0.15):
                continue
            x, y, z = at(b * bl + t * bl / nb)
            x, y, z = q(x, 20), q(y, 20), q(z, 20)
            up = tall - 40 if not (bent and h(seed, t, 6) < 0.4) else q(300 + 500 * h(seed, t, 7), 20)
            box(name + "-bar", "iron", x - 20, y, z - 20, x + 20, y + up, z + 20, 40, 2000, 40, 0)


def straight(x0, z0, x1, z1, y, y2=None):
    ln = math.hypot(x1 - x0, z1 - z0)
    return (lambda s: (x0 + (x1 - x0) * s / ln, y if y2 is None else y + (y2 - y) * s / ln, z0 + (z1 - z0) * s / ln)), ln


def arc(r, a0, a1, y):
    return (lambda s: (math.cos(a0 + s / r) * r, y, math.sin(a0 + s / r) * r)), (a1 - a0) * r


def ring_rail(name, r, y, open_at, ruin, seed, low=True):
    """a railing right round at r, open at each (angle, half width mm)"""
    edges = []
    for a, w in sorted((a % (2 * math.pi), w / r) for a, w in open_at):
        if edges and a - w <= edges[-1][1]:  # openings that run together are one
            edges[-1][1] = max(edges[-1][1], a + w)
        else:
            edges.append([a - w, a + w])
    for i, (_, end) in enumerate(edges):
        nxt = edges[i + 1][0] if i + 1 < len(edges) else edges[0][0] + 2 * math.pi
        if (nxt - end) * r > 900:
            f, ln = arc(r, end, nxt, y)
            railing(name, f, ln, ruin, seed + i, low=low)


def vines(name, x, z, y, ox, oz, wide, drop, seed, mat="ivy"):
    """a curtain of ivy hung from (x, y, z) down a face looking (ox, oz):
    strands of leaf clumps, longest in the middle"""
    tx, tz = -oz, ox
    k = max(2, int(wide / 230))
    for i in range(k):
        u = (i / (k - 1) - 0.5) * wide
        ln = drop * (0.35 + 0.65 * h(seed, i)) * (1 - 0.5 * abs(2 * i / (k - 1) - 1))
        yy, j = y, 0
        while y - yy < ln:
            t = 260 + q(h(seed, i, j) * 380, 20)
            w = 60 + q(h(seed, i, j, 1) * 110 * (1 - 0.5 * (y - yy) / ln), 10)
            o = 50 + q(h(seed, i, j, 2) * 70, 10)
            uu = u + (h(seed, i, j, 3) - 0.5) * 110
            cx, cz = q(x + tx * uu + ox * o, 20), q(z + tz * uu + oz * o, 20)
            box(name, mat, cx - w, yy - t, cz - w, cx + w, yy, cz + w, 4000, 4000, 4000, 0)
            yy -= t - 40
            j += 1


def tuft(x, z, y, seed, big=1.0):
    """a few blades of weed or fern, sprouting where stone meets stone"""
    mat = "weed" if h(seed, 1) < 0.6 else "ivy" if h(seed, 1) < 0.8 else "leaf"
    x, z = q(x, 20), q(z, 20)
    for b in range(2 + int(h(seed, 2) * 3)):
        a, d = h(seed, b, 3) * 6.283, h(seed, b, 4) * 130 * big
        ht = q((90 + 230 * h(seed, b, 5)) * big, 20)
        bx, bz = x + q(math.cos(a) * d, 20), z + q(math.sin(a) * d, 20)
        box("weed", mat, bx - 20, y, bz - 20, bx + 20, y + ht, bz + 20, 40, 400, 40, 0)


def tree(name, x, z, y, ht, seed):
    """an old tree: a flared, leaning trunk, roots over the stones, limbs
    ending in round heads of leaves"""
    ax, az = (h(seed, 1) - 0.5) * 2600, (h(seed, 2) - 0.5) * 2600
    way = lambda t: (x + ax * t * t, z + az * t * t)
    fork = ht * 0.62
    yy = 0
    while yy < fork:
        t = yy / fork
        r = 640 - 300 * t + 420 * math.exp(-yy / 420)
        cx, cz = way(t)
        cx, cz = q(cx, 40), q(cz, 40)
        st = 240 if yy < 960 else 440
        for a, b in ((r, r * 0.55), (r * 0.55, r), (r * 0.8, r * 0.8)):
            box(name + "-trunk", "bark", cx - q(a, 40), y + yy, cz - q(b, 40), cx + q(a, 40), y + yy + st, cz + q(b, 40), 4000, 1000, 4000, 0)
        yy += st
    for r in range(8):
        ra, bend = (r + h(seed, r, 7) * 0.8) * math.pi / 4, (h(seed, r, 8) - 0.5) * 0.35
        rx, rz, L = x + math.cos(ra) * 700, z + math.sin(ra) * 700, 6 + int(h(seed, r, 9) * 7)
        for st in range(L):
            f = 1 - st / L
            w, t = q(90 + 230 * f, 20), q(60 + 420 * f * f, 20)
            box(name + "-root", "bark", q(rx, 20) - w, y - 40, q(rz, 20) - w, q(rx, 20) + w, y + t, q(rz, 20) + w, 4000, 1000, 4000, 0)
            ra += bend * (0.4 + h(seed, r, st))
            rx, rz = rx + math.cos(ra) * 420, rz + math.sin(ra) * 420
    heads = []
    tx, tz = way(1)
    limbs = 7
    for b in range(limbs):
        ba = (b + h(seed, b) * 0.7) * 2 * math.pi / limbs
        reach, rise = 2100 + h(seed, b, 1) * 2100, ht * (0.1 + 0.24 * h(seed, b, 2))
        segs = 9
        for st in range(segs + 1):
            t = st / segs
            bx, bz = tx + math.cos(ba) * reach * t, tz + math.sin(ba) * reach * t
            by = y + fork - 700 + (rise + 500) * math.sqrt(t)
            w = q(240 - 150 * t, 20)
            box(name + "-limb", "bark", q(bx, 20) - w, q(by, 20) - w, q(bz, 20) - w, q(bx, 20) + w, q(by, 20) + w + 80, q(bz, 20) + w, 4000, 4000, 4000, 0)
        heads.append((bx, by + 300, bz, 1500 + 700 * h(seed, b, 3)))
    heads.append((tx, y + ht - 900, tz, 2300))
    heads.append((tx + (h(seed, 4) - 0.5) * 2600, y + ht - 1900, tz + (h(seed, 5) - 0.5) * 2600, 2200))
    # the heads' leaves: the union's skin on 320 mm cells, ragged, in boxes
    # with a scatter of small sprigs standing off it
    C = 360
    inside = lambda px, py, pz: any(((px - hx) / hr) ** 2 + ((py - hy) / (hr * 0.72)) ** 2 + ((pz - hz) / hr) ** 2 < 1 - 0.28 * h(px // 360, py // 360, pz // 360, seed) for hx, hy, hz, hr in heads)
    vox = set()
    for hx, hy, hz, hr in heads:
        k = int(hr // C) + 1
        i0, j0, l0 = int(hx // C), int(hy // C), int(hz // C)
        for i in range(i0 - k, i0 + k + 1):
            for j in range(j0 - k, j0 + k + 1):
                for l in range(l0 - k, l0 + k + 1):
                    if (i, j, l) not in vox and inside((i + 0.5) * C, (j + 0.5) * C, (l + 0.5) * C):
                        vox.add((i, j, l))
    skin = {c for c in vox if any((c[0] + a, c[1] + b, c[2] + d) not in vox for a, b, d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)))}
    kinds = {}
    for c in skin:
        above = (c[0], c[1] + 1, c[2]) not in vox
        v = drift(c[0] * C, c[2] * C + c[1] * 700, 1300, seed)
        kinds.setdefault("leaf-pale" if above and v > 0.42 else "ivy" if v < 0.36 and not above else "leaf", set()).add(c)
    for mat, left in kinds.items():
        for c in sorted(left):
            if c not in left:
                continue
            i, j, l = c
            i1 = i + 1
            while i1 - i < 3 and (i1, j, l) in left:
                i1 += 1
            l1 = l + 1
            while l1 - l < 3 and all((a, j, l1) in left for a in range(i, i1)):
                l1 += 1
            for a in range(i, i1):
                for b in range(l, l1):
                    left.discard((a, j, b))
            e = [q(h(i, j, l, k) * 70, 10) for k in range(6)]
            box(name + "-crown", mat, i * C - e[0], j * C - e[1], l * C - e[2], i1 * C + e[3], (j + 1) * C + e[4], l1 * C + e[5], 4000, 4000, 4000, 0)
    for c in sorted(skin):
        if h(*c, 77) > 0.16:
            continue
        s = 50 + q(h(*c, 78) * 60, 10)
        d = [(h(*c, 79 + k) - 0.5) * 2 * (C * 0.95) for k in range(3)]
        px, py, pz = (q((v + 0.5) * C + o, 10) for v, o in zip(c, d))
        box(name + "-sprig", "leaf-pale" if d[1] > 0 else "leaf", px - s, py - s, pz - s, px + s, py + s, pz + s, 4000, 4000, 4000, 0)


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
    "bark timber grain 92 84 66 14 650",
    "coal stone coal 38 34 32 20 1350",
    "spikes stone iron 92 84 78 12 7800",
    "oldstone stone ashlar 150 146 132 10 2300",
    "ladder-iron stone iron 70 68 66 10 7800",
    "ladder-timber timber grain 102 72 46 12 600",
    "moss earth grass 74 92 52 18 900",
    "ivy timber grass 52 74 38 20 500",
    "leaf earth grass 62 90 44 18 500",
    "leaf-pale earth grass 96 118 58 18 500",
    "weed earth grass 88 104 50 20 500",
    "tile stone rock 150 82 50 12 1900",
    "gilt stone iron 176 140 70 8 7800",
):
    line("material " + m)
line("# (the yard, worn) the paint of age over the stone: streaks, pits, worn edges, moss")
line("wear 75 90 85 100 1")
for m in (
    "concrete 3000 300 3000 1000 3 0", "concrete-worn 3000 300 3000 1000 3 0", "iron 0 0 0 1200 0 0",
    "timber 90 140 120 250 4 5000", "bark 90 140 120 250 4 5000", "coal 0 200 0 500 4 0", "spikes 0 0 0 1200 0 0",
    "oldstone 3000 300 3000 1000 3 0", "ladder-iron 0 0 0 1200 0 0", "ladder-timber 90 140 120 250 4 5000",
    "moss 20 60 30 50 4 0", "ivy 40 120 60 100 4 3000", "leaf 40 120 60 100 4 3000", "leaf-pale 40 120 60 100 4 3000", "weed 40 120 60 100 4 3000", "tile 2000 250 2000 1000 4 0", "gilt 0 0 0 1200 0 0",
):
    line("matter " + m)
line("burn timber 700 120 30000 0 6")
line("burn bark 900 120 40000 0 6")
line("burn coal 900 200 0 0 1")
line("burn ivy 600 100 20000 0 4")
line("soft ladder-iron")
line("soft ladder-timber")
line("soft ivy")
line("soft leaf")
line("soft leaf-pale")
line("soft weed")
line("# the drop: spikes far below the edge (only out past the wheel; the wheel's boxes cut it)")
line(f"ground 4000 {ABYSS} 4000 0 1 spikes spikes 4000 0")
line(f"flat {-HALF} {-HALF} {HALF} {HALF} {ABYSS + 1000} 1")

# ---------------------------------------------------------------- the floor
# 2026-12-23: the worn, mossy look over everything, not a wonder here
# and there in a bland place: paving sunk and heaved slab by slab, every
# edge on a finer grid, worn stairs all the way round, iron railings on
# every drop, arches under every deck, ivy and weeds at every seam.
AXES = [k * math.pi / 2 for k in range(4)]
DIAG = [math.pi / 4 + k * math.pi / 2 for k in range(4)]
SPOKES = [math.pi / 8 + k * math.pi / 4 for k in range(8)]


def in_gap(d, a, x, z):
    return any(adiff(a, g) * d < GAP_HALF + (h(int(d // 500), g) - 0.5) * 1500 for g in GAPS)


line("# ---- the floor: plinth, sunk garden, field, gallery ----")
patch("wheel-floor", 500, 0, 19500, lambda x, z: slab(x, z, DECK, 500), {"concrete": (1000, 500, 1000)})
patch("wheel-floor", 500, 0, 19500, lambda x, z: [(-1000, DECK - 500, "concrete-worn")], {"concrete-worn": (2000, 2000, 2000)})
patch("wheel-floor", 500, 32000, 62000, lambda x, z: slab(x, z, 0), {"concrete": (1000, 1000, 1000)})


def gallery(x, z):
    d, a = math.hypot(x, z), ang(x, z)
    return None if in_gap(d, a, x, z) else slab(x, z, DECK, 1000)


def gallery_under(x, z):
    d, a = math.hypot(x, z), ang(x, z)
    return None if in_gap(d, a, x, z) else [(-1000, DECK - 1000, "concrete-worn")]


patch("wheel-gallery", 500, 68000, EDGE, gallery)
patch("wheel-gallery", 1000, 68000, EDGE, gallery_under, {"concrete-worn": (2000, 3000, 2000)})


def mound(x, z):
    """the garden's floor: earth heaped by the roots and the years"""
    d = math.hypot(x, z)
    lane = near_axis(x, z, 1900) or d > 31000 or d < 21800
    y = 0 if lane else q(420 * max(0, drift(x, z, 3600, 9) - 0.3), 60)
    return [(GARDEN - 1000, GARDEN - 300, "concrete-worn"), (GARDEN - 300, GARDEN + y, "moss")]


patch("wheel-garden", 500, 19000, 33000, mound, {"moss": (1000, 1000, 1000), "concrete-worn": (2000, 700, 2000)})
line("# ---- the bridges over the garden, an arch under each side, railings ----")
for k in range(4):
    c, s = round(math.cos(AXES[k])), round(math.sin(AXES[k]))

    def bridge(x, z, c=c, s=s):
        t, w = x * c + z * s, abs(-x * s + z * c)
        if not (19500 <= t < 32500 and w < 2000):
            return None
        u = (t - 26000) / 6000
        return slab(x, z, DECK, 500) + ([(q(-1500 + 3900 * math.sqrt(max(0, 1 - u * u)), 60), DECK - 500, "oldstone")] if w > 1600 and abs(u) < 0.999 else [])

    patch(f"bridge-{k}", 200, 0, 0, bridge, {"concrete": (1000, 500, 1000), "oldstone": (1000, 1500, 1000)}, ox=c * 26000, oz=s * 26000, square=13200)
    for sd in (-1, 1):
        f, ln = straight(c * 20200 - s * sd * 1880, s * 20200 + c * sd * 1880, c * 32300 - s * sd * 1880, s * 32300 + c * sd * 1880, DECK)
        railing("bridge-rail", f, ln, 0.2, 10 * k + sd)

line("# ---- the great steps up to the gallery, all the way round: twelve worn treads ----")


def treads(x, z):
    d, a = math.hypot(x, z), ang(x, z)
    k = min(11, int((d - 62000) // 500))
    into = (d - 62000) - k * 500
    y = (k + 1) * 250
    # the ways most walked, between the columns, are worn to a dip; a stone
    # here and there has lost its nosing or gone
    lane = max(0, math.cos(a * 32)) ** 2
    s = int(a * d // 2000)
    v = h(s, k, 3)
    worn = 40 * int(1.9 * lane * (0.4 + 0.6 * h(int(a * 32 + 0.5), 4)) + 0.45 * h(s, k))
    if v < 0.035 and k > 0:
        worn = 250
    elif into < 250:
        worn += 0 if v < 0.78 else 60 if v < 0.86 else 100
    return [(y - 500, y - worn, "concrete")]


patch("great-steps", 250, 62000, 68000, treads, {"concrete": (1000, 500, 1000)})
patch("great-steps", 1000, 61500, 68500, lambda x, z: [(-1000, max(-250, q((min(68000, math.hypot(x, z)) - 62700) / 2 - 450, 250)), "concrete-worn")], {"concrete-worn": (2000, 3000, 2000)})
for k in range(16):
    a = k * BAY
    c, s = math.cos(a), math.sin(a)
    if any(adiff(a, g) < 0.02 for g in GAPS):
        continue
    f, ln = straight(c * 62200, s * 62200, c * 68300, s * 68300, 120, DECK)
    railing("steps-rail", f, ln, 0.35, 900 + k)

line("# ---- the plinth's face over the garden: a blind arcade, a parapet, stairs down round it ----")
patch("plinth-wall", 250, 19000, 19750, lambda x, z: [(GARDEN, DECK - 500, "oldstone")], {"oldstone": (1000, 1000, 1000)})
STAIR_IN = 0.62   # the arc of a garden stair round the plinth (rad)


def garden_stair_at(x, z):
    """(how far down one of the four curved stairs round the plinth, or None)"""
    a = ang(x, z)
    for g in DIAG:
        u = ((a - g + math.pi) % (2 * math.pi) - math.pi) / STAIR_IN + 0.5
        if -0.12 <= u < 1:
            return u
    return None


arcade("plinth-arcade", 19750, 20250, GARDEN, DECK, 24, math.pi / 24, 1750, 200, 1700, 250, skip=lambda a, x, z: near_axis(x, z, 2000))


def parapet(r0, r1, y, high, opens, seed):
    """a low wall round at r0..r1: coping proud of it, broken down in places"""
    def f(x, z):
        d, a = math.hypot(x, z), ang(x, z)
        if opens(x, z, a):
            return None
        s = int(a * d // 700)
        v = h(s, seed)
        down = 0 if v > 0.2 else 200 if v > 0.1 else 420 if v > 0.04 else high - 120
        body = r0 + 250 <= d < r1 - 250
        if down:
            return [(y, y + high - down - q(h(s, int(d // 250), seed) * 100, 20), "oldstone")] if body else None
        return ([(y, y + high - 180, "oldstone")] if body else []) + [(y + high - 180, y + high - (20 if h(int(a * d // 350), int(d // 250), seed) < 0.3 else 0), "oldstone")]
    return f


def plinth_open(x, z, a):
    u = garden_stair_at(x, z)
    return near_axis(x, z, 2200) or (u is not None and u < 0.02)


patch("plinth-parapet", 250, 19000, 20250, parapet(19000, 20250, DECK, 1100, plinth_open, 1), {"oldstone": (1000, 1000, 1000)}, cut=0)


def round_stair(x, z):
    u = garden_stair_at(x, z)
    if u is None:
        return None
    d = math.hypot(x, z)
    if u < 0:
        return slab(x, z, DECK, 400)
    st = int(u * 26)
    y = DECK - 250 * st
    if y <= GARDEN:
        return None
    lane = max(0, 1 - abs(d - 21250) / 900)
    into = u * 26 - st
    worn = 40 if lane > 0.35 or (into > 0.75 and h(st, int(d // 250)) < 0.4) else 0
    return [(max(GARDEN - 100, y - 900), y - worn, "oldstone")]


patch("garden-round-stair", 125, 20250, 22250, round_stair, {"oldstone": (1000, 1000, 1000), "concrete": (1000, 400, 1000), "concrete-worn": (1000, 400, 1000), "moss": (1000, 400, 1000)}, cut=0)
for i, g in enumerate(DIAG):
    a0 = g - 0.5 * STAIR_IN
    f = lambda s, a0=a0: (math.cos(a0 + s / 22150) * 22150, max(GARDEN, DECK - 250 * s / 22150 / STAIR_IN * 26), math.sin(a0 + s / 22150) * 22150)
    railing("garden-round-rail", f, STAIR_IN * 22150, 0.25, 700 + i)

line("# ---- the garden's outer wall: a blind arcade with rusted grilles ----")
patch("garden-wall", 250, 32250, 32750, lambda x, z: None if near_axis(x, z, 1600) else [(GARDEN, 0, "oldstone")], {"oldstone": (1000, 1000, 1000)})
patch("garden-wall-back", 250, 32300, 33000, lambda x, z: [(GARDEN - 300, -900, "oldstone")], {"oldstone": (2000, 2000, 2000)})
arcade("garden-arcade", 31750, 32250, GARDEN, 0, 40, math.pi / 40, 1700, GARDEN + 1300, 1600, 250, skip=lambda a, x, z: near_axis(x, z, 1900))
for k in range(40):
    a = (k + 0.5) * 2 * math.pi / 40
    c, s = math.cos(a), math.sin(a)
    if near_axis(c * 32000, s * 32000, 3400) or k % 3 == 1:
        continue
    for i in range(-5, 6):
        if h(k, i, 40) < 0.18:
            continue
        u = i * 270
        x, z = q(c * 32000 - s * u, 20), q(s * 32000 + c * u, 20)
        top = GARDEN + 1300 + 1600 * math.sqrt(max(0, 1 - (u / 1700) ** 2))
        low = GARDEN if h(k, i, 41) > 0.2 else GARDEN + q(h(k, i, 42) * 900, 20)
        box("garden-grille", "iron", x - 20, low, z - 20, x + 20, top + 60, z + 20, 40, 3000, 40, 0)
    for yy in (GARDEN + 500, GARDEN + 1500):
        for i in range(-5, 5):
            u = i * 270 + 135
            x, z = q(c * 32000 - s * u, 20), q(s * 32000 + c * u, 20)
            hx, hz = q(abs(s) * 135 + 20, 20), q(abs(c) * 135 + 20, 20)
            box("garden-grille", "iron", x - hx, yy, z - hz, x + hx, yy + 40, z + hz, 1000, 40, 1000, 0)

line("# ---- the sunk garden: trees, and a stair down under each bridge ----")
for k in range(8):
    a = (k + 0.5) * math.pi / 4
    tree(f"garden-{k}", math.cos(a) * 26800, math.sin(a) * 26800, GARDEN, 11000 + h(k) * 5000, k)
steps = (0 - GARDEN) // 250
for (lo, hi, d) in ((26000, 32000, "px"), (-32000, -26000, "nx")):
    stair(f"garden-stair-{d}", "oldstone", lo, GARDEN, -1400, hi, 1400, d, steps, 250)
for (lo, hi, d) in ((26000, 32000, "pz"), (-32000, -26000, "nz")):
    stair(f"garden-stair-{d}", "oldstone", -1400, GARDEN, lo, 1400, hi, d, steps, 250)


# ---- the cloister: a deck 3 m up on an arcade, stairs down at the axes and round its face at the diagonals
HORSE = 13        # treads in each arm of a horseshoe stair, its landing at a diagonal


def horseshoe(x, z):
    """(tread 0..HORSE-1 up an arm, HORSE for the landing, or None)"""
    a, d = ang(x, z), math.hypot(x, z)
    for g in DIAG:
        off = adiff(a, g) * 39700 - 1300
        if off < 0:
            return HORSE
        st = HORSE - 1 - int(off // 500)
        if st >= 1:
            return st
    return None


def deck_open(x, z, a):
    return near_axis(x, z, 1700) or any(adiff(a, g) * 38500 < 1300 for g in DIAG)


line("# ---- the cloister ----")
patch("cloister-deck", 250, 32250, 38500, lambda x, z: slab(x, z, DECK, 400), {"concrete": (1000, 400, 1000), "concrete-worn": (1000, 400, 1000)})
patch("cloister-parapet", 250, 37500, 38750, parapet(37500, 38750, DECK, 1000, deck_open, 2), {"oldstone": (1000, 1000, 1000)}, cut=0)
for (rr, seed) in ((33000, 1), (37750, 2)):
    arcade(f"cloister-arch-{seed}", rr - 300, rr + 300, 0, DECK - 400, 24, 0, rr * math.pi / 24 - 420, 1350, 1050, 150, step=50, foot=1300)
    for k in range(24):
        a = (k + 0.5) * 2 * math.pi / 24
        pier("cloister-col", math.cos(a) * rr, math.sin(a) * rr, 0, 1700, 340)
for k in range(24):  # a rib across the covered walk between each pair
    a = (k + 0.5) * 2 * math.pi / 24
    c, s = math.cos(a), math.sin(a)

    def rib(x, z, c=c, s=s):
        t, w = x * c + z * s, abs(-x * s + z * c)
        if w > 220 or not 33200 < t < 37550:
            return None
        u = (t - 35375) / 2100
        return [(q(1350 + 1100 * math.sqrt(max(0, 1 - u * u)), 50), DECK - 400, "oldstone")]
    patch("cloister-rib", 150, 0, 0, rib, {"oldstone": (1000, 1500, 1000)}, ox=q(c * 35400, 150), oz=q(s * 35400, 150), square=5400, cut=0)
ring_rail("cloister-rail", 32480, DECK, [(a, 2000) for a in AXES], 0.3, 40)


def horse(x, z):
    st = horseshoe(x, z)
    d = math.hypot(x, z)
    if st is None:
        return None
    if st == HORSE:
        return slab(x, z, DECK, 1000) if d < 40900 else [(0, DECK, "oldstone")]
    y = q(DECK * st / HORSE, 20)
    lane = max(0, 1 - abs(d - 39750) / 1000)
    chip = 60 if h(st, int(d // 150), int(ang(x, z) * 8)) < 0.12 else 0
    return [(0, y - 20 * int(3 * lane * (0.5 + 0.5 * h(st, int(ang(x, z)))) + 0.3) - chip, "oldstone")]


patch("cloister-horseshoe", 150, 38600, 41000, horse, {"oldstone": (1000, 1000, 1000)}, cut=0)
for i, g in enumerate(DIAG):
    for sd in (-1, 1):
        rise = lambda s, g=g, sd=sd: (math.cos(g + sd * (1300 + s) / 39700) * 40850, max(200, DECK * (1 - s / 500 / HORSE) + 60), math.sin(g + sd * (1300 + s) / 39700) * 40850)
        railing("cloister-horse-rail", rise, (HORSE - 1) * 500, 0.2, 60 + 2 * i + sd)
    f, ln = arc(40850, g - 1200 / 40850, g + 1200 / 40850, DECK)
    railing("cloister-horse-rail", f, ln, 0, 80 + i)
csteps = DECK // 250
for (lo, hi, d) in ((38500, 44500, "nx"), (-44500, -38500, "px")):
    stair(f"cloister-stair-{d}", "concrete", lo, 0, -1400, hi, 1400, d, csteps, 250)
for (lo, hi, d) in ((38500, 44500, "nz"), (-44500, -38500, "pz")):
    stair(f"cloister-stair-{d}", "concrete", -1400, 0, lo, 1400, hi, d, csteps, 250)
for k in range(4):
    c, s = round(math.cos(AXES[k])), round(math.sin(AXES[k]))
    for sd in (-1, 1):
        f, ln = straight(c * 38700 - s * sd * 1330, s * 38700 + c * sd * 1330, c * 44300 - s * sd * 1330, s * 44300 + c * sd * 1330, DECK - 60, 260)
        railing("cloister-stair-rail", f, ln, 0.2, 100 + 3 * k + sd)
        f, ln = straight(c * 26300 - s * sd * 1330, s * 26300 + c * sd * 1330, c * 31700 - s * sd * 1330, s * 31700 + c * sd * 1330, GARDEN + 260, -60)
        railing("garden-stair-rail", f, ln, 0.2, 130 + 3 * k + sd, tall=950)

line("# ---- the spokes: 3 m up on arches, cloister to gallery, on the Tower's piers ----")
for k in range(8):
    a = SPOKES[k]
    c, s = math.cos(a), math.sin(a)

    def spoke(x, z, c=c, s=s):
        t, w = x * c + z * s, abs(-x * s + z * c)
        if not (38250 <= t <= 68500 and w <= 1600):
            return None
        if t > 67000 or w < 1350:
            got = slab(x, z, DECK, 450)
        else:  # the kerb: broken away here and there
            v = h(int(t // 500), w > 0, c)
            got = [(DECK - 450, DECK + (60 if v > 0.25 else -80 if v < 0.08 else 0), "oldstone")]
        if w > 1100 and t < 62600:
            u = ((t - 44000) % 6000 - 3000) / 2550
            low = 1000 if abs(u) >= 1 else q(1000 + 1450 * math.sqrt(1 - u * u), 50)
            if low < DECK - 460:
                got = got + [(low, DECK - 450, "oldstone")]
        return got
    patch(f"spoke-{k}", 200, 38000, 68600, lambda x, z, f=spoke, a=a: f(x, z) if adiff(ang(x, z), a) < 0.06 else None, {"concrete": (1000, 450, 1000), "oldstone": (1000, 1500, 1000), "concrete-worn": (1000, 450, 1000)}, cut=0)
    for rr in range(44000, 63000, 6000):
        for sd in (-1, 1):
            pier(f"spoke-{k}-pier", c * rr - s * sd * 1250, s * rr + c * sd * 1250, 0, 1400, 330)
    for sd in (-1, 1):
        f, ln = straight(c * 38900 - s * sd * 1480, s * 38900 + c * sd * 1480, c * 67800 - s * sd * 1480, s * 67800 + c * sd * 1480, DECK)
        railing(f"spoke-{k}-rail", f, ln, 0.4, 200 + 3 * k + sd, low=False)

line("# ---- the field's bays: groves and ruins in turn ----")
for b in range(16):
    a = (b + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    if b % 2 == 0:
        tree(f"grove-{b}", c * 50000, s * 50000, 0, 9500 + h(b, 3) * 4500, b + 50)
        for i in range(7):
            aa = a + (i - 3) * 0.05
            rr = 44000 + (i % 2) * 12000
            pier(f"grove-{b}-pillar", math.cos(aa) * rr, math.sin(aa) * rr, 0, 2000 + int(h(b, i) * 6000), 520, whole=False)
        # the bay's fallen drums and stones
        for i in range(9):
            aa, rr = a + (h(b, i, 1) - 0.5) * 0.3, 43500 + h(b, i, 2) * 15000
            x, z, w, t = math.cos(aa) * rr, math.sin(aa) * rr, 180 + h(b, i, 4) * 380, 160 + h(b, i, 5) * 480
            stone("fallen", x - w, 0, z - w * 0.7, x + w, t, z + w * 0.7, seed=i)
    else:
        def ruin(x, z, a=a, b=b):
            d, aa = math.hypot(x, z), ang(x, z)
            for (rr, seed) in ((46000, 1), (55000, 2)):
                if abs(d - rr) > 500:
                    continue
                u = ((aa - a + math.pi) % (2 * math.pi) - math.pi) * rr
                if abs(u) > 7400 or 1500 < abs(u) < 2600:
                    return None
                end = min(abs(abs(u) - 7400), abs(abs(u) - 1500) if abs(u) < 1500 else abs(abs(u) - 2600))
                st = int((u + 9000) // 620)
                top = 1950 - 300 * int(3.4 * h(st, b, seed)) + (300 if end > 2200 else 0) - (300 if end < 500 else 0)
                top -= q(h(st, b, int(d // 250)) * 90, 20)
                if abs(d - rr) > 380:  # a footing course, proud of the wall
                    return [(0, 260 - q(h(st, seed, 7) * 100, 20), "oldstone")]
                return [(0, top, "oldstone")]
        patch(f"ruin-{b}-wall", 250, 45250, 55750, lambda x, z, f=ruin, a=a: f(x, z) if adiff(ang(x, z), a) < 0.18 else None, {"oldstone": (1000, 1000, 1000)}, cut=0)
        # the shrine: a solid heart (the bay's cover), four corner piers, an
        # arch on each side, a stepped roof with its tiles slipping
        x, z = q(c * 50500, 20), q(s * 50500, 20)
        for (w, y0, y1) in ((2500, 0, 160), (2300, 160, 320)):
            stone(f"ruin-{b}-shrine-step", x - w, y0, z - w, x + w, y1 + 20, z + w)
        box(f"ruin-{b}-shrine", "oldstone", x - 1550, 320, z - 1550, x + 1550, 3500, z + 1550, 1000, 1060, 1000, 0)
        for sx in (-1, 1):
            for sz in (-1, 1):
                pier(f"ruin-{b}-shrine-pier", x + sx * 1700, z + sz * 1700, 320, 3500, 280)

        def hood(px, pz, x=x, z=z):
            u, w = abs(px - x), abs(pz - z)
            m, n_ = max(u, w), min(u, w)
            if 1550 < m < 1980 and n_ < 1420:
                return [(q(2100 + 900 * math.sqrt(1 - (n_ / 1420) ** 2), 50), 3500, "oldstone")]
        patch(f"ruin-{b}-shrine-arch", 120, 0, 0, hood, {"oldstone": (1000, 1500, 1000)}, ox=x, oz=z, square=4100, cut=0)
        box(f"ruin-{b}-shrine-cornice", "oldstone", x - 2150, 3500, z - 2150, x + 2150, 3680, z + 2150, 1100, 180, 1100, 0)
        box(f"ruin-{b}-shrine-cornice", "oldstone", x - 2280, 3680, z - 2280, x + 2280, 3820, z + 2280, 1200, 140, 1200, 0)

        def roof(px, pz, x=x, z=z, b=b):
            m = max(abs(px - x), abs(pz - z))
            if m > 2500:
                return None
            y = 3820 + 180 * (1 + int((2500 - m) // 260))
            v = h(int((px - x) // 260), int((pz - z) // 260), b)
            if v < 0.09:
                return [(3820, y - 140, "timber")]
            return [(max(3820, y - 420), y - (40 if v < 0.3 else 0), "tile")]
        patch(f"ruin-{b}-shrine-roof", 130, 0, 0, roof, {"tile": (520, 600, 520)}, ox=x, oz=z, square=5000, cut=0)
        for i in range(8):
            aa, rr = a + (h(b, i, 1) - 0.5) * 0.3, 44000 + h(b, i, 2) * 15000
            px, pz, w, t = math.cos(aa) * rr, math.sin(aa) * rr, 160 + h(b, i, 4) * 300, 140 + h(b, i, 5) * 360
            if max(abs(px - x), abs(pz - z)) > 3200:
                stone("fallen", px - w, 0, pz - w * 0.75, px + w, t, pz + w * 0.75, seed=i)

line("# ---- the gallery: an arcade right round under a broken cornice, braziers ----")
COLS = [(k + 0.5) * 2 * math.pi / 32 for k in range(32)]
stands = lambda a: not any(adiff(a, g) * 69500 < GAP_HALF + 2000 for g in GAPS)
spans = [stands(COLS[k]) and stands(COLS[(k + 1) % 32]) and h(k, 88) > 0.22 for k in range(32)]
for k in range(32):
    a = COLS[k]
    if not stands(a):
        continue
    up = spans[k] or spans[k - 1]
    pier("gallery-col", math.cos(a) * 69500, math.sin(a) * 69500, DECK, DECK + (7000 if up else 3000 + 3500 * h(k, 7)), 560, whole=up)


def gallery_arch(x, z):
    a, d = ang(x, z), math.hypot(x, z)
    k = int((a / (2 * math.pi) * 32 - 0.5) // 1) % 32
    f = (a / (2 * math.pi) * 32 - 0.5) % 1
    whole = spans[k]
    # a span that fell leaves its springers on the columns either side
    if not whole and not (f < 0.13 and spans[k - 1] or f > 0.87 and spans[(k + 1) % 32]):
        return None
    s = abs(f - 0.5) * 2 * math.pi * 69500 / 32
    half = math.pi * 69500 / 32 - 620
    y = DECK + 7000
    low = y if s >= half else q(y + 2700 * math.sqrt(1 - (s / half) ** 2), 100)
    top = y + 3300 - (0 if whole else 300 * int(abs(f - 0.5) < 0.42) + q(h(int(a * 300), 3) * 700, 100))
    if abs(d - 69500) > 450:
        if not whole or h(int(a * 160), 12) < 0.14:
            return None
        return [(top, top + 200, "oldstone"), (top + 200, top + 340, "concrete-worn")] if abs(d - 69500) < 700 else [(top + 200, top + 340, "concrete-worn")]
    v = h(int(a * 160), 12)
    return [(low, top, "oldstone"), (top, top + (340 if whole and v >= 0.14 else 100 + q(200 * v, 20)), "concrete-worn")] if low < top else None


patch("gallery-arch", 250, 68600, 70400, gallery_arch, {"oldstone": (1000, 1500, 1000), "concrete-worn": (1000, 500, 1000)}, cut=0)
# an iron railing across every great arch over the drop, more rust than rail
ring_rail("edge-rail", 75700, DECK, [(k * BAY, 4300) for k in range(16)] + [((k + 0.5) * BAY, 1500) for k in (1, 5, 9, 13)] + [(g, 8000) for g in GAPS], 0.6, 300)
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4 + 0.09
    x, z = math.cos(a) * 72000, math.sin(a) * 72000
    nm = f"brazier-{k + 1}"
    box(nm + "-leg", "iron", x - 50, DECK, z - 50, x + 50, DECK + 700, z + 50, 100, 700, 100, 0)
    box(nm + "-bowl", "iron", x - 300, DECK + 700, z - 300, x + 300, DECK + 850, z + 300, 600, 150, 600, 0)
    box(nm + "-coal", "coal", x - 200, DECK + 850, z - 200, x + 200, DECK + 930, z + 200, 400, 80, 400, 0)

line("# ---- what grows: ivy off every edge, weeds in every seam ----")
for i in range(150):  # off the cloister's inner edge and the plinth's, into the garden
    a, v = i * 2 * math.pi / 150 + h(i, 21) * 0.03, h(i, 22)
    c, s = math.cos(a), math.sin(a)
    if near_axis(c * 26000, s * 26000, 2600) or v < 0.25:
        continue
    vines("ivy", c * 32250, s * 32250, DECK - 20, -c, -s, 500 + 1500 * v, 900 + 2600 * h(i, 23), 2000 + i)
    if garden_stair_at(c * 20000, s * 20000) is None and v > 0.45:
        vines("ivy", c * 20250, s * 20250, DECK + 900 * (h(i, 24) > 0.5), c, s, 500 + 1300 * v, 1500 + 3800 * h(i, 25), 3000 + i)
for k in range(8):  # off the spokes and their arches
    a = SPOKES[k]
    c, s = math.cos(a), math.sin(a)
    for i in range(12):
        rr, sd = 40000 + i * 1900 + h(k, i, 26) * 900, 1 if h(k, i, 27) < 0.5 else -1
        vines("ivy", c * rr - s * sd * 1620, s * rr + c * sd * 1620, DECK - 20, -s * sd, c * sd, 400 + 1100 * h(k, i, 28), 500 + 1700 * h(k, i, 29), 4000 + 20 * k + i)
for i in range(64):  # off the gallery's cornice
    a = i * 2 * math.pi / 64 + h(i, 30) * 0.05
    k = int((a / (2 * math.pi) * 32 - 0.5) // 1) % 32
    if spans[k] and h(i, 31) > 0.35:
        c, s = math.cos(a), math.sin(a)
        vines("ivy", c * 68950, s * 68950, DECK + 10300, -c, -s, 700 + 1500 * h(i, 32), 900 + 3600 * h(i, 33), 5000 + i)
for i in range(700):  # weeds: thick where the field's walls and steps stand, thin in the open
    a, v = h(i, 50) * 2 * math.pi, h(i, 51)
    r = 38900 + 22800 * h(i, 52) if v < 0.55 else 61850 if v < 0.75 else 41300 + 300 * h(i, 53) if v < 0.82 else 68600 + 6500 * h(i, 54) if v < 0.93 else 32900 + 5000 * h(i, 55)
    x, z = math.cos(a) * r, math.sin(a) * r
    if near_axis(x, z, 1600) or (r > 60000 and r > 62000 and in_gap(r, a, x, z)):
        continue
    if r < 61000 and drift(x, z, 7000, 5) < 0.4 and v < 0.55:
        continue
    tuft(x, z, (DECK if r > 62000 else 0) - 40, 9000 + i, 0.8 + 0.7 * h(i, 56))
for i in range(900):  # the garden's floor, deep in it
    a, r = h(i, 60) * 2 * math.pi, 20400 + 11300 * math.sqrt(h(i, 61))
    x, z = math.cos(a) * r, math.sin(a) * r
    if near_axis(x, z, 1500):
        continue
    ly = mound(math.floor(x / 500) * 500 + 250, math.floor(z / 500) * 500 + 250)[1][1]
    tuft(x, z, ly - 20, 20000 + i, 1.1 + 1.1 * h(i, 62))


# ---------------------------------------------------------------- the keep
def keep_storey(tag, rr, wall, y0, y1, nwin, doors, nests=False):
    """`nests`: each window open from the floor through the wall to a low
    parapet at its face, so that a body stands in it and shoots down"""
    def f(x, z):
        d = math.hypot(x, z)
        if d < rr - wall or d > rr:
            return None
        a = ang(x, z)
        if doors and any(adiff(a, k * math.pi / 2) * rr < 2200 for k in range(4)):
            return [(y0 + 4500, y1, "oldstone")]
        # (a nest is splayed: wide within, so that a body gets round its corners)
        half = 900 + (1000 * (rr - d) / wall if nests else 0)
        if any(adiff(a, (k + 0.5) * 2 * math.pi / nwin) * rr < half for k in range(nwin)):
            if nests:
                return [(y0, y0 + 900, "oldstone"), (y0 + 4200, y1, "oldstone")] if d > rr - 500 else [(y0 + 4200, y1, "oldstone")]
            return [(y0, y0 + 1500, "oldstone"), (y0 + 4200, y1, "oldstone")]
        return [(y0, y1, "oldstone")]
    patch(f"keep-{tag}-wall", 250, rr - wall, rr, f, {"oldstone": (1000, 1500, 1000)})
    # over it, a skin of tall arches, one round each window; a door's arch at each axis
    cut_ = 2200 if doors else 0

    def skin(x, z):
        a = ang(x, z)
        if doors:
            s = min(adiff(a, k * math.pi / 2) for k in range(4)) * rr
            if s < cut_:
                return [(q(y0 + 3000 + 1450 * math.sqrt(1 - (s / cut_) ** 2), 50), y1 - 700, "oldstone")]
            if s < cut_ + 700:
                return [(y0, y1 - 700, "oldstone")]
        s = adiff((a * nwin) % (2 * math.pi), math.pi) / nwin * rr
        half = math.pi * rr / nwin - 520
        if s < half:
            return [(q(y0 + 3300 + 1500 * math.sqrt(1 - (s / half) ** 2), 50), y1 - 700, "oldstone")]
        return [(y0, y1 - 700, "oldstone")]
    patch(f"keep-{tag}-skin", 200, rr, rr + 400, skin, {"oldstone": (1000, 1500, 1000)}, cut=0)
    # the string course: three mouldings, each proud of the last, stones lost from it
    for (o0, o1, u0, u1) in ((0, 500, -700, -480), (0, 700, -480, -200), (0, 580, -200, 0)):
        patch(f"keep-{tag}-string", 250, rr - 100, rr + o1, lambda x, z, u0=u0, u1=u1, o1=o1: None if math.hypot(x, z) > rr + 380 and h(int(ang(x, z) * rr // 600), y1, 4) < 0.13 else [(y1 + u0, y1 + u1, "concrete-worn")], {"concrete-worn": (1200, 500, 1200)}, cut=0)


LANES = ((-2500, -500), (500, 2500))  # the keep's stairs, storey by storey in turn
FLIGHT = 6000  # half a stair's length: treads 500 deep, the least the bots' map climbs


def keep_floor(tag, r_in, y, slot=None):
    """the floor inside a storey's wall (r_in: the wall's inner face), on the walls' 0.5 m grid"""
    def f(x, z):
        if math.hypot(x, z) < r_in and not (slot is not None and abs(x) < FLIGHT and LANES[slot][0] - 500 <= z <= LANES[slot][1] + 500):
            return [(y - 400, y, "concrete")]
    raster(f"keep-{tag}-floor", 500, r_in + 250, f, {"concrete": (1000, 400, 500)})


def merlons(tag, rr, y):
    k = int(2 * math.pi * rr / 2000)
    for i in range(k):
        a = i * 2 * math.pi / k
        x, z = math.cos(a) * (rr - 500), math.sin(a) * (rr - 500)
        v = h(i, y, 5)
        if v < 0.12:
            continue
        stone(f"keep-{tag}-merlon", x - 480, y, z - 480, x + 480, y + 1300 - (0 if v > 0.4 else q(v * 1800, 20)), z + 480)


line("# ---- the keep ----")
R1, W1, SH = 15000, 2500, 6000
y = DECK
for s in range(5):
    keep_storey(f"1-{s}", R1, W1, y, y + SH, 12, s == 0, nests=s > 0)
    keep_floor(f"1-{s}", R1 - W1, y + SH, slot=s % 2)
    stair(f"keep-1-{s}-stair", "oldstone", -FLIGHT, y, LANES[s % 2][0], FLIGHT, LANES[s % 2][1], "px" if s % 2 == 0 else "nx", SH // 250, 250)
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
for st in range(28):
    r = max((R3 + 300) * (1 - st / 28), 300)
    patch("keep-spire", 250, 0, r, lambda x, z, r=r, st=st: None if h(int(ang(x, z) * 9), st // 2, 61) < 0.07 and math.hypot(x, z) > r - 500 else [(y + 500 * st, y + 500 * (st + 1), "tile")] if math.hypot(x, z) > r - 900 else None, {"tile": (1000, 500, 1000)}, cut=0)
box("keep-spire-tip", "gilt", -150, y + 14000, -150, 150, min(TOP - 200, y + 16500), 150, 300, 1000, 300, 0)
for k in range(4):
    a = math.pi / 4 + k * math.pi / 2
    cx, cz = math.cos(a) * R1, math.sin(a) * R1
    cyl("keep-turret", "oldstone", cx, cz, 3000, DECK, ROOF1 + 6000, cell=250, hollow=1700, by=1500)
    for yy in range(DECK + SH, ROOF1 + 6001, SH):  # its string courses, in step with the keep's
        cyl("keep-turret-string", "concrete-worn", cx, cz, 3300, yy - 480, yy - 200, cell=250, hollow=2900)
    for st in range(15):
        cyl("keep-turret-roof", "tile", cx, cz, max(300, 3600 * (1 - st / 15)), ROOF1 + 6000 + 400 * st, ROOF1 + 6400 + 400 * st, cell=250, hollow=max(0, 3600 * (1 - st / 15) - 800), by=400)
line("# ---- ivy up the keep ----")
for i in range(70):
    a, v = i * 2 * math.pi / 70 + h(i, 34) * 0.06, h(i, 35)
    c, s = math.cos(a), math.sin(a)
    if near_axis(c * R1, s * R1, 3300):
        continue
    top = DECK + SH * (1 + int(v * v * 4)) - 700
    vines("ivy", c * (R1 + 420), s * (R1 + 420), top, c, s, 800 + 2000 * h(i, 36), 1200 + 4200 * h(i, 37), 6000 + i)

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


def post_lantern(x, y, z, ox, oz, tall=3300):
    """an iron post on y with an arm out toward (ox, oz), in over the way it
    lights (2026-12-23: they faced out into the void), and a lantern hung
    from it clear of a head"""
    box("lamp-post", "iron", x - 70, y, z - 70, x + 70, y + tall, z + 70, 140, 1000, 140, 0)
    ax0, az0, ax1, az1 = x, z, x + ox * 700, z + oz * 700
    box("lamp-arm", "iron", min(ax0, ax1) - 40, y + tall - 120, min(az0, az1) - 40, max(ax0, ax1) + 40, y + tall, max(az0, az1) + 40, 100, 120, 100, 0)
    box("lamp-brace", "iron", x + ox * 260 - 30, y + tall - 420, z + oz * 260 - 30, x + ox * 260 + 30, y + tall - 120, z + oz * 260 + 30, 60, 300, 60, 0)
    lantern(ax1, y + tall - 120, az1, 700)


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
        post_lantern(c * rr - s * sd * 1450, DECK, s * rr + c * sd * 1450, s * sd, -c * sd)

# the cloister: lanterns hung under its deck over the covered walk, torches
# on the outer columns' faces looking out on the field
for k in range(24):
    a = (k + 0.5) * 2 * math.pi / 24
    c, s = math.cos(a), math.sin(a)
    if k % 2 == 0:
        sconce(c * 38200, 2050, s * 38200, c, s)
    else:
        lantern(c * 35400, DECK - 1100, s * 35400, 0) if False else lantern(math.cos(a + BAY / 3) * 35400, DECK - 400, math.sin(a + BAY / 3) * 35400, 450)

# the keep: torches either side of each door, two in each storey, fire
# bowls on the first roof's terrace at the axes
for k in range(4):
    a = k * math.pi / 2
    c, s = math.cos(a), math.sin(a)
    for sd in (-1, 1):
        aa = a + sd * 2900 / R1
        sconce(math.cos(aa) * (R1 + 400), DECK + 3000, math.sin(aa) * (R1 + 400), math.cos(aa), math.sin(aa))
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
    candles(c * 31300, GARDEN, s * 31300, -c, -s)
    a2 = k * math.pi / 4 + math.pi / 8 + (0.3 if k % 2 else -0.3)
    candles(math.cos(a2) * 20900, GARDEN, math.sin(a2) * 20900, math.cos(a2), math.sin(a2), n=9)
for k in range(4):
    a = k * math.pi / 2
    c, s = math.cos(a), math.sin(a)
    for sd in (-1, 1):
        post_lantern(c * (26000 + 3200 * sd) - s * sd * 1850, DECK, s * (26000 + 3200 * sd) + c * sd * 1850, s * sd, -c * sd)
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
        out_of = 2520 / max(abs(c), abs(s)) + 700  # clear of the shrine's square foot
        candles(c * (50500 - out_of), 0, s * (50500 - out_of), -c, -s, n=9)

# the perches: a lantern on a post at each tip, the prize lit
for i, k in enumerate((1, 5, 9, 13)):
    a = (k + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    far = 95000 if i % 2 == 1 else 93000
    ex, ez = c * (far + 1000) - s * 1300, s * (far + 1000) + c * 1300
    post_lantern(ex, DECK, ez, s, -c)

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
line("# ---- in the keep: spawns on three storeys, the stairs' landings floor by floor, and the vantages (window nests, the roof's crenels) ----")


def keep_mark(name, deg, r, y):
    x, z = math.cos(math.radians(deg)) * r, math.sin(math.radians(deg)) * r
    line(f"anchor {name} {int(x)} {y} {int(z)} {int(math.atan2(-x, -z) * 1000)}")


for s, deg in ((1, 75), (1, 255), (2, 105), (2, 285), (3, 75), (3, 255)):
    k += 1
    keep_mark(f"gun-spawn-{k}", deg, 10500, DECK + s * SH)
for s in range(6):
    line(f"anchor climb-{s + 1} {7000 if s % 2 else -7000} {DECK + s * SH} 0 0")
k = 0
for s in range(1, 5):
    for w in range(12):
        if w % 3 != 1:  # (a turret stands before every third)
            k += 1
            keep_mark(f"vantage-{k}", (w + 0.5) * 30, 13950, DECK + s * SH)
crenels = int(2 * math.pi * R1 / 2000)
for w in range(crenels):
    deg = (w + 0.5) * 360 / crenels
    if w % 3 == 0 and abs((deg % 90) - 45) > 17:
        k += 1
        keep_mark(f"vantage-{k}", deg, 13800, ROOF1)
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
