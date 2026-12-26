#!/usr/bin/env python3
"""The Tower's town, lived in: every wall and empty lot that can be seen from
where people walk (game/models/tower-lived.txt, appended to the tower's plan
after tower-worn.txt).

tower-worn.py dressed the places people go to. Between them stood houses
whose sides were one blank block, and streets with nothing in them. A city
thousands of years old has been mended by everybody who ever lived in it, so
here each front that is seen from a way (WAYS) is given a history, storey by
storey: openings bricked up and new ones cut beside them, shutters, balconies,
timber rooms hung out over the street, washing, pipes, wall ties, buttresses,
an upper floor rebuilt in another stone, plaster gone over brick, a door with
its step, hood and lantern, a shop with its counter, and what people leave
against a wall. The nearer a front is to a way, the more of it is made; one
seen only from far has its windows and no more. On the open ground: mended
paving, wells, trees, plots, wood stacks, stalls, broken columns, statues.

It reads the town's other plans, tower-worn.txt too, and puts nothing where
something stands. Run it again when one of them changes.

Run: python3 tools/tower-lived.py > game/models/tower-lived.txt
"""
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "..", "game", "models")
src = open(os.path.join(HERE, "tower-worn.py")).read()
T = {"__name__": "worn", "__file__": os.path.join(HERE, "tower-worn.py")}
argv, sys.argv = sys.argv, ["tower-worn.py"]
exec(compile(src[:src.index("\nHUB = Region(")], "tower-worn.py", "exec"), T)
sys.argv = argv
del T["out"][:]
h, box, Wall, light, figure = T["h"], T["box"], T["Wall"], T["light"], T["figure"]
out = T["out"]
F1 = 8.4
STONES = ("brick", "bands", "plaster", "stone", "marble")

# ---------------------------------------------------------------- what stands
name, mat, B = [], [], []
for f in ("tower", "tower-city", "tower-statues", "tower-pit", "tower-gallery", "tower-inn", "tower-smithy", "tower-outfitter", "tower-healer", "tower-buyer", "tower-hall", "tower-gallery-house", "tower-worn"):
    for line in open(os.path.join(MODELS, f + ".txt")):
        if line.startswith("box "):
            w = line.split()
            v = [int(a) / 1000 for a in w[3:9]]
            if v[1] < 45 and v[3] > -300 and v[0] < 150 and v[5] > -380 and v[2] < 500:
                name.append(w[1])
                mat.append(w[2])
                B.append(v)
B = np.array(B)
mat = np.array(mat)
D = B[:, 3:] - B[:, :3]

CELL = 6
hashed = {}
for n, b in enumerate(B):
    if (b[3] - b[0]) * (b[5] - b[2]) > 4000:   # (the ground's own courses)
        continue
    for i in range(int(b[0] // CELL), int(b[3] // CELL) + 1):
        for k in range(int(b[2] // CELL), int(b[5] // CELL) + 1):
            hashed.setdefault((i, k), []).append(n)
WIDE = np.flatnonzero(D[:, 0] * D[:, 2] > 4000)


def around(x0, z0, x1, z1):
    got = set()
    for i in range(int(x0 // CELL), int(x1 // CELL) + 1):
        for k in range(int(z0 // CELL), int(z1 // CELL) + 1):
            got.update(hashed.get((i, k), ()))
    return B[sorted(got)] if got else np.zeros((0, 6)), sorted(got)


mine = {}  # (what this tool has put on the ground, by cell)


def claim(r):
    for i in range(int(r[0] // CELL), int(r[3] // CELL) + 1):
        for k in range(int(r[2] // CELL), int(r[5] // CELL) + 1):
            mine.setdefault((i, k), []).append(r)


def unclaimed(r):
    """nothing of this tool's in the box"""
    for i in range(int(r[0] // CELL), int(r[3] // CELL) + 1):
        for k in range(int(r[2] // CELL), int(r[5] // CELL) + 1):
            for q in mine.get((i, k), ()):
                if q[0] < r[3] and q[3] > r[0] and q[1] < r[4] and q[4] > r[1] and q[2] < r[5] and q[5] > r[2]:
                    return False
    return True


def free(r, wide=True):
    """nothing in the box, of the town's or of this tool's"""
    if not unclaimed(r):
        return False
    for i in range(int(r[0] // CELL), int(r[3] // CELL) + 1):
        for k in range(int(r[2] // CELL), int(r[5] // CELL) + 1):
            n = hashed.get((i, k))
            if n:
                b = B[n]
                if ((b[:, 0] < r[3]) & (b[:, 3] > r[0]) & (b[:, 1] < r[4]) & (b[:, 4] > r[1]) & (b[:, 2] < r[5]) & (b[:, 5] > r[2])).any():
                    return False
    if wide:
        b = B[WIDE]
        if ((b[:, 0] < r[3]) & (b[:, 3] > r[0]) & (b[:, 1] < r[4]) & (b[:, 4] > r[1]) & (b[:, 2] < r[5]) & (b[:, 5] > r[2])).any():
            return False
    return True


# ---------------------------------------------------------------- where people walk
WAYS = [
    [(-25, 218), (-24, 300), (-24, 380), (-27, 466)], [(-46, 262), (-47, 330), (-44, 400), (-45, 460)],  # to the North Gate, both sides of the aqueduct
    [(-52, 462), (-27, 464), (24, 452)], [(-26, 250), (20, 246)], [(-30, 290), (30, 288)], [(-25, 345), (30, 345)],
    [(-64, 190), (-40, 190), (40, 190), (70, 188)], [(-60, 156), (-30, 156)], [(48, 156), (66, 156)],
    [(-46, 222), (-52, 262)], [(50, 214), (52, 252), (28, 254)],
    [(0, -118), (0, -205)], [(-14, -130), (-52, -128), (-88, -112)], [(14, -130), (52, -128), (88, -112)],  # the south side
    [(-62, -192), (-20, -192), (20, -192), (66, -192)], [(-55, -158), (55, -158)],
    [(-60, -214), (-60, -330), (0, -338), (60, -330), (60, -214), (0, -208), (-60, -214)],                # round the Pit
    [(-62, -206), (-104, -206), (-128, -200)], [(-128, -196), (-128, -304)], [(-135, -230), (-135, -250)], # the Rag Warren's street
    [(-118, -250), (-108, -300)],
    [(-60, -345), (-20, -346), (26, -347), (66, -345)], [(-12, -346), (-12, -368)], [(58, 262), (58, 300)],
]
view = []
for w in WAYS:
    for (x0, z0), (x1, z1) in zip(w, w[1:]):
        n = max(1, int(math.hypot(x1 - x0, z1 - z0) / 7))
        view += [(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n) for k in range(n)]
    view.append(w[-1])
view = np.array(view)
WX, WZ = 300, 380
tall = np.zeros((450, 880), bool)      # (what hides a wall from the street: 1 m cells)
s1 = np.zeros((170, 200), bool)        # (floor 1's own)
for b in B:
    if b[1] < 2 and b[4] > 5 and (b[3] - b[0]) * (b[5] - b[2]) < 4000:
        tall[max(0, math.ceil(b[0] + WX - .4)):max(0, math.floor(b[3] + WX + .4)), max(0, math.ceil(b[2] + WZ - .4)):max(0, math.floor(b[5] + WZ + .4))] = 1
    if b[1] < F1 + 1.6 and b[4] > F1 + 1.6 and (b[3] - b[0]) * (b[5] - b[2]) < 4000:
        s1[max(0, math.ceil(b[0] + 85 - .4)):max(0, math.floor(b[3] + 85 + .4)), max(0, math.ceil(b[2] + 100 - .4)):max(0, math.floor(b[5] + 100 + .4))] = 1
view1 = np.array([(x, z) for x in range(-72, 73, 3) for z in range(-90, 91, 3) if x * x + z * z < 76 ** 2 and not s1[x + 85, z + 100]])

# (and the alleys off them)
alley = np.array([(x, z) for x in range(-150, 100, 5) for z in range(-365, 475, 5) if not tall[x + WX - 1:x + WX + 2, z + WZ - 1:z + WZ + 2].any()
                  and 5 < np.hypot(view[:, 0] - x, view[:, 1] - z).min() < 26 and not (abs(x) < 57 and -330 < z < -212)])


def seen(x, z, nx, nz, half, first, V=None):
    """how near a way comes from which the wall is seen, or 999"""
    G, ox, oz = (s1, 85, 100) if first else (tall, WX, WZ)
    V = V if V is not None else view1 if first else view
    best = 999.0
    for u in (-0.6, 0.0, 0.6):
        px, pz = x + nz * u * half + nx * 1.2, z - nx * u * half + nz * 1.2
        d = V - (px, pz)
        r = np.hypot(d[:, 0], d[:, 1])
        ok = (d[:, 0] * nx + d[:, 1] * nz > 0.12 * r) & (r < min(best, 85))
        if not ok.any():
            continue
        d, r = d[ok], r[ok]
        t = np.linspace(0, 0.97, 70)[None, :]
        i = np.clip((px + d[:, :1] * t + ox).astype(int), 0, G.shape[0] - 1)
        k = np.clip((pz + d[:, 1:] * t + oz).astype(int), 0, G.shape[1] - 1)
        clear = ~G[i, k].any(1)
        if clear.any():
            best = min(best, float(r[clear].min()))
    return best


# ---------------------------------------------------------------- the pieces
CLOTHS = ("linen", "cloth", "blue", "ochre", "green", "linen", "wine")
PAINT = ("timber", "boards", "green", "blue", "timber", "oak")


def pick(seq, *seed):
    return seq[min(len(seq) - 1, int(h(*seed) * len(seq)))]


def jar(x, z, y, seed):
    r, t = 0.16 + 0.1 * h(seed, 1), 0.5 + 0.35 * h(seed, 2)
    m = pick(("roof", "clay", "fresco-ochre"), seed, 3)
    box(m, x - r * 0.7, y, z - r * 0.7, x + r * 0.7, y + t, z + r * 0.7, "jar")
    box(m, x - r, y + t * 0.25, z - r, x + r, y + t * 0.75, z + r, "jar")
    box(m, x - r * 0.5, y + t, z - r * 0.5, x + r * 0.5, y + t + 0.09, z + r * 0.5, "jar")


def logs(W, u, wide, high, seed):
    """a stack of split wood against a wall"""
    n = max(2, int(high / 0.2))
    for k in range(n):
        a, b = 0.16 * h(seed, k), 0.16 * h(seed, k, 1)
        W.box(("timber", "boards", "oak")[k % 3], u - wide / 2 + a, u + wide / 2 - b, k * high / n, (k + 1) * high / n - 0.03, 0.06, 0.5 + 0.12 * h(seed, k, 2))
    for s in (-1, 1):
        W.box("timber", u + s * wide / 2 - 0.05, u + s * wide / 2 + 0.05, 0, high + 0.25, 0.3, 0.4)


class Front:
    """one side of a house: u across it, v up from the street, w out of it"""

    def __init__(self, x, z, nx, nz, y, half, top, seed, stone, near):
        self.W = Wall(x, z, nx, nz, y, "f")
        self.half, self.top, self.seed, self.stone, self.near = half, top, seed, stone, near
        ox, oz = abs(nz) * half + abs(nx) * 7, abs(nx) * half + abs(nz) * 7
        b, n = around(x - ox, z - oz, x + ox, z + oz)
        # the neighbours in this wall's own frame
        if nx:
            w = np.sort(np.stack([(b[:, 0] - x) * nx, (b[:, 3] - x) * nx]), 0)
            u = np.sort(np.stack([-(b[:, 2] - z) * nx, -(b[:, 5] - z) * nx]), 0)
        else:
            w = np.sort(np.stack([(b[:, 2] - z) * nz, (b[:, 5] - z) * nz]), 0)
            u = np.sort(np.stack([(b[:, 0] - x) * nz, (b[:, 3] - x) * nz]), 0)
        q = np.stack([u[0], u[1], b[:, 1] - y, b[:, 4] - y, w[0], w[1]], 1) if len(b) else np.zeros((0, 6))
        on = (q[:, 5] > 0.005) & (q[:, 4] < 7) & (q[:, 3] > 0.2)
        self.q, self.m = q[on], mat[n][on] if len(b) else mat[:0]
        self.put = []

    def clear(self, u0, u1, v0, v1, w1, w0=0.0, edge=0.1):
        if u0 < -self.half + edge or u1 > self.half - edge or v1 > self.top - 0.2:
            return False
        q = self.q
        if ((q[:, 0] < u1) & (q[:, 1] > u0) & (q[:, 2] < v1) & (q[:, 3] > v0 + 0.001) & (q[:, 4] < w1) & (q[:, 5] > w0)).any():
            return False
        return not any(a < u1 and b > u0 and c < v1 and d > v0 and e < w1 for a, b, c, d, e in self.put)

    def take(self, u0, u1, v0, v1, w1):
        self.put.append((u0, u1, v0, v1, w1))
        r = self.W.rect(u0, u1, v0, v1, 0, w1)
        if w1 > 0.5:
            claim(r)

    def room(self, u0, u1, v0, v1, w1, air=0.0):
        """clear here, and a clear way of `air` m past it; taken if so"""
        if v0 < 2:
            air = max(air, 1.45)   # (a body's way past)
        if not self.clear(u0, u1, v0, v1, w1 + air):
            return False
        if w1 > 0.4 and not unclaimed(self.W.rect(u0, u1, v0, v1, 0.02, w1 + air)):
            return False           # (the front over the way has put something out)
        self.take(u0, u1, v0, v1, w1)
        return True


def opening(F, u, v, wide, tall_, seed, lod):
    """a window in one of its many states"""
    fine = lod == 0 and v < 7      # (what can be made out from the street)
    W, a = F.W, wide / 2
    r = h(seed, 1)
    kind = "lit" if r < 0.2 else "glass" if r < 0.42 else "shut" if r < 0.7 else "blind" if r < 0.86 else "dark"
    fill = {"lit": "lit", "glass": "glass", "dark": "dark", "shut": pick(PAINT, seed, 2), "blind": pick([m for m in ("brick", "plaster", "stone") if m != F.stone], seed, 2)}[kind]
    trim = "trim" if h(F.seed, 3) < 0.6 else "timber"
    W.box(fill, u - a, u + a, v, v + tall_, 0.0, 0.055 if kind != "shut" else 0.09)
    if lod:      # its frame one slab behind it, and shutters on some: no more is seen
        W.box(trim, u - a - 0.15, u + a + 0.15, v - 0.15, v + tall_ + 0.17, 0.0, 0.04)
        if lod == 1 and kind in ("lit", "glass", "dark") and h(seed, 4) < 0.5:
            for s in (-1, 1):
                W.box(pick(PAINT, F.seed, 5), u + s * (a + 0.15), u + s * (a + 0.13 + a), v, v + tall_, 0.0, 0.075)
        if lod == 1 and h(seed, 7) < 0.12:
            W.box(pick(CLOTHS, seed, 9), u - a * 0.8, u + a * 0.7, v - 0.9, v + 0.05, 0.06, 0.12)
        return
    W.box(trim, u - a - 0.2, u + a + 0.2, v - 0.15, v, 0.0, 0.24)
    W.box(trim, u - a - 0.16, u + a + 0.16, v + tall_, v + tall_ + 0.2, 0.0, 0.15)
    if fine:
        for s in (-1, 1):
            W.box(trim, u + s * a, u + s * (a + 0.13), v, v + tall_, 0.0, 0.12)
    if kind == "shut":
        W.box("iron", u - 0.02, u + 0.02, v + 0.05, v + tall_ - 0.05, 0.09, 0.1)
        if fine:
            W.box("iron", u - a + 0.05, u + a - 0.05, v + tall_ * 0.45, v + tall_ * 0.45 + 0.07, 0.09, 0.11)
    elif kind in ("lit", "glass", "dark"):
        c = pick(PAINT, F.seed, 5)
        if h(seed, 4) < 0.6:
            for s in (-1, 1):
                if h(seed, 5, s) < 0.85:   # (some have lost one)
                    q = 0.0 if h(seed, 6, s) < 0.8 else 0.16
                    W.box(c, u + s * (a + 0.15), u + s * (a + 0.13 + a), v - q, v + tall_ - q, 0.0, 0.075)
        if fine:
            W.box("iron" if kind != "dark" else "timber", u - 0.025, u + 0.025, v, v + tall_, 0.055, 0.085)
            W.box("iron" if kind != "dark" else "timber", u - a, u + a, v + tall_ * 0.55, v + tall_ * 0.55 + 0.05, 0.055, 0.085)
    if lod == 0 and kind != "blind":
        r = h(seed, 7)
        if r < 0.16:     # a rug aired over the sill
            t = 0.7 + 0.5 * h(seed, 8)
            W.box(pick(CLOTHS, seed, 9), u - a * 0.8, u + a * 0.7, v - t, v + 0.05, 0.24, 0.29)
        elif r < 0.36:   # pots
            for k in range(3):
                q = u - a * 0.7 + k * a * 0.7
                W.box("roof", q - 0.11, q + 0.11, v, v + 0.17, 0.09, 0.24)
                W.box("leaf" if h(seed, k) < 0.6 else "weed", q - 0.15, q + 0.15, v + 0.17, v + 0.32 + 0.3 * h(seed, k, 1), 0.08, 0.3)
        elif r < 0.46:   # washing on a pole
            W.box("timber", u + a * 0.6, u + a * 0.6 + 0.05, v + 0.3, v + 0.35, 0.05, 1.9)
            for k in range(3):
                t = 0.45 + 0.6 * h(seed, k, 2)
                W.box(pick(CLOTHS, seed, k, 3), u + a * 0.6 + 0.01, u + a * 0.6 + 0.04, v + 0.32 - t, v + 0.31, 0.35 + 0.5 * k, 0.75 + 0.5 * k)


def frame(F, q, m, seed, lod):
    """dress an opening the town already has: a bare flat pane"""
    W, (u0, u1, v0, v1, _, w1) = F.W, q
    c, a = pick(PAINT, F.seed, 5), (u1 - u0) / 2
    trim = "trim" if h(F.seed, 3) < 0.6 else "timber"
    if F.clear(u0 - 0.2, u1 + 0.2, v1 + 0.01, v1 + 0.24, 0.25):
        W.box(trim, u0 - 0.2, u1 + 0.2, v1, v1 + 0.22, 0.0, w1 + 0.14)
    if F.clear(u0 - 0.2, u1 + 0.2, v0 - 0.16, v0 - 0.01, 0.12):
        W.box(trim, u0 - 0.24, u1 + 0.24, v0 - 0.16, v0, 0.0, w1 + 0.18)
    r = h(seed, 1)
    if lod == 0:
        W.box("timber", (u0 + u1) / 2 - 0.03, (u0 + u1) / 2 + 0.03, v0, v1, w1, w1 + 0.04)
        W.box("timber", u0, u1, v0 + (v1 - v0) * 0.58, v0 + (v1 - v0) * 0.58 + 0.06, w1, w1 + 0.04)
    for s, e in ((-1, u0), (1, u1)):
        if r < 0.55 and F.clear(min(e, e + s * a) + (0.02 if s > 0 else 0), max(e, e + s * a) - (0.02 if s < 0 else 0), v0 + 0.05, v1 - 0.05, 0.2, edge=0.0):
            W.box(c, e + s * 0.03, e + s * (0.03 + a * 0.95), v0, v1, 0.0, w1 + 0.06)
        elif lod == 0:
            W.box(trim, e, e + s * 0.14, v0, v1, 0.0, w1 + 0.08)
    r = h(seed, 2)
    if lod == 0 and r < 0.2 and F.clear(u0, u1, v0 - 1.2, v0 - 0.2, 0.5):
        W.box(pick(CLOTHS, seed, 3), u0 + 0.1, u1 - 0.15, v0 - 0.7 - 0.4 * h(seed, 4), v0 + 0.04, w1 + 0.18, w1 + 0.22)
    elif lod == 0 and r < 0.4:
        for k in range(3):
            p = u0 + a * (0.4 + 0.6 * k)
            W.box("roof", p - 0.1, p + 0.1, v0, v0 + 0.16, w1 + 0.02, w1 + 0.18)
            W.box("leaf", p - 0.15, p + 0.15, v0 + 0.16, v0 + 0.32 + 0.3 * h(seed, k), w1, w1 + 0.24)


def lantern(W, u, v, lit):
    W.box("iron", u - 0.03, u + 0.03, v + 0.4, v + 0.46, 0.0, 0.5)
    W.box("iron", u - 0.12, u + 0.12, v + 0.3, v + 0.36, 0.3, 0.54)
    W.box("lamp", u - 0.09, u + 0.09, v + 0.03, v + 0.3, 0.33, 0.51)
    W.box("iron", u - 0.12, u + 0.12, v - 0.03, v + 0.03, 0.3, 0.54)
    x, z = W.at(u, 0.6)
    if W.y > 4:     # (under the Tower's roof it is never day: these burn at noon too)
        light("candle", x, W.y + v + 0.16, z, 1000)
    elif lit:
        light("lamp", x, W.y + v + 0.16, z)


def awning(F, u, wide, v, deep, seed):
    """a cloth or a tiled hood on two struts"""
    W = F.W
    if h(seed, 1) < 0.5:
        a, b = (pick(("cloth", "blue", "ochre", "green"), seed, 2), "linen")
        n = max(4, int(wide / 0.5))
        for k in range(n):
            for q in range(2):
                W.box((a, b)[k % 2], u - wide / 2 + k * wide / n, u - wide / 2 + (k + 1) * wide / n, v + 0.3 - 0.26 * q, v + 0.35 - 0.26 * q, q * deep / 2, (q + 1) * deep / 2)
        W.box("timber", u - wide / 2, u + wide / 2, v - 0.02, v + 0.04, deep - 0.06, deep)
    else:
        for q in range(3):
            W.box("roof", u - wide / 2, u + wide / 2, v + 0.42 - 0.17 * q, v + 0.6 - 0.17 * q, 0.0, (q + 1) * deep / 3)
    for s in (-1, 1):
        for q in range(2):
            W.box("timber", u + s * (wide / 2 - 0.12) - 0.05, u + s * (wide / 2 - 0.12) + 0.05, v - 0.55 + 0.3 * q, v - 0.2 + 0.3 * q, 0.0, deep * (0.35 + 0.35 * q))


PLACES = []   # (`--places FILE`: what of this the street's people use, for tools/tower-street.py: kind, x, y, z, the way out of the wall)


def place(kind, F, u):
    x, z = F.W.at(u, 0.0)
    PLACES.append((kind, round(x, 2), round(F.W.y, 2), round(z, 2), F.W.nx, F.W.nz))


def doorway(F, u, seed, lod):
    place("door", F, u)
    W, a, t = F.W, 0.62 + 0.14 * h(seed, 1), 2.35 + 0.3 * h(seed, 2)
    c = pick(PAINT, seed, 3)
    W.box(c, u - a, u + a, 0, t, 0.0, 0.09)
    W.box("trim", u - a - 0.24, u + a + 0.24, t, t + 0.3, 0.0, 0.26)
    for s in (-1, 1):
        W.box("trim", u + s * a, u + s * (a + 0.22), 0, t, 0.0, 0.2)
    W.box("stone", u - a - 0.3, u + a + 0.3, -0.02, 0.15, 0.0, 0.55)
    if lod:
        return
    for k in (0.28, 0.72):
        W.box("iron", u - a + 0.05, u + a - 0.05, t * k, t * k + 0.07, 0.09, 0.11)
    W.box("iron", u + a - 0.26, u + a - 0.18, 1.0, 1.18, 0.09, 0.16)
    if h(seed, 5) < 0.5:   # a light over the door
        W.box("lit" if h(seed, 6) < 0.6 else "glass", u - a, u + a, t + 0.34, t + 0.74, 0.0, 0.05)
        W.box("trim", u - a - 0.2, u + a + 0.2, t + 0.74, t + 0.9, 0.0, 0.2)
    elif F.clear(u - 1.2, u + 1.2, t + 0.35, t + 1.2, 1.2):
        awning(F, u, 2.1, t + 0.5, 0.95, seed + 1)
        F.take(u - 1.1, u + 1.1, t + 0.35, t + 1.2, 1.0)
    s = 1 if h(seed, 7) < 0.5 else -1
    if F.clear(u + s * (a + 0.55) - 0.15, u + s * (a + 0.55) + 0.15, 1.9, 2.8, 0.7):
        lantern(W, u + s * (a + 0.55), 2.1, h(seed, 8) < 0.6)
    if h(seed, 9) < 0.35 and F.clear(u - s * (a + 0.8) - 0.4, u - s * (a + 0.8) + 0.4, 2.5, 3.5, 1.1):  # its sign
        p = u - s * (a + 0.8)
        W.box("iron", p - 0.02, p + 0.02, 3.3, 3.36, 0.0, 1.0)
        W.box(pick(("boards", "fresco-red", "fresco-blue", "fresco-ochre"), seed, 10), p - 0.03, p + 0.03, 2.62, 3.24, 0.25, 0.95)
        W.box("gold", p - 0.045, p + 0.045, 2.82, 3.04, 0.48, 0.72)


def shop(F, u, seed):
    """a shop's mouth: its dark inside, a counter, what it sells, an awning"""
    place("shop", F, u + 1.35 * 0.72)
    W, a = F.W, 1.35
    W.box("dark", u - a, u + a, 0, 2.6, 0.0, 0.04)
    W.box("lit", u - a * 0.7, u + a * 0.7, 1.7, 2.5, 0.04, 0.05)
    W.box("timber", u - a - 0.2, u + a + 0.2, 2.6, 2.86, 0.0, 0.3)
    for s in (-1, 1):
        W.box("timber", u + s * a, u + s * (a + 0.2), 0, 2.6, 0.0, 0.24)
    W.box("boards", u - a, u + a * 0.45, 0, 0.86, 0.1, 0.7)
    W.box("oak", u - a - 0.05, u + a * 0.5, 0.86, 0.94, 0.04, 0.8)
    trade = [("roof", "clay", "fresco-ochre"), ("bread", "bread", "straw"), ("green", "leaf", "ochre"), ("linen", "blue", "wine"), ("pewter", "brass", "iron"), ("leather", "boards", "leather")][int(h(seed, 1) * 6)]
    for k in range(9):
        p, q = u - a + 0.2 + (k % 5) * 0.36, 0.2 + 0.3 * (k // 5)
        r, t = 0.07 + 0.08 * h(seed, k, 2), 0.1 + 0.22 * h(seed, k, 3)
        W.box(trade[k % 3], p - r, p + r, 0.94, 0.94 + t, q - r, q + r)
    for k in range(4):   # and what hangs over it
        p = u - a * 0.75 + k * a * 0.5
        W.box(trade[(k + 1) % 3], p - 0.1, p + 0.1, 1.9 - 0.2 * h(seed, k, 4), 2.55, 0.12, 0.2)
    awning(F, u, 3.2, 2.95, 1.4, seed + 3)
    lantern(W, u + a - 0.2, 2.0, True)


def blocked_arch(F, u, seed):
    """a great door of the old street, walled up, with a poor one left in it"""
    W, a = F.W, 1.3
    fill = pick([m for m in ("brick", "stone", "plaster") if m != F.stone], seed, 1)
    W.box(fill, u - a, u + a, 0, 2.9, 0.0, 0.05)
    for k, i in enumerate((0.0, 0.25, 0.7)):
        W.box(fill, u - a + i, u + a - i, 2.9 + 0.3 * k, 3.2 + 0.3 * k, 0.0, 0.05)
        for s in (-1, 1):
            W.box("trim", u + s * (a - i), u + s * (a - i + 0.32), 2.9 + 0.3 * k, 3.2 + 0.3 * k, 0.0, 0.2)
    W.box("trim", u - a + 0.45, u + a - 0.45, 3.8, 4.1, 0.0, 0.24)
    for s in (-1, 1):
        for k in range(4):
            W.box("trim", u + s * a, u + s * (a + (0.42 if k % 2 else 0.28)), 0.73 * k, 0.73 * (k + 1) - 0.03, 0.0, 0.18)
    if h(seed, 2) < 0.6:
        W.box(pick(PAINT, seed, 3), u - 0.45, u + 0.45, 0, 1.95, 0.05, 0.11)
        W.box("timber", u - 0.6, u + 0.6, 1.95, 2.12, 0.05, 0.18)
    else:
        W.box("dark", u - 0.3, u + 0.3, 1.5, 2.1, 0.05, 0.07)
        W.box("iron", u - 0.02, u + 0.02, 1.5, 2.1, 0.07, 0.1)


def hung_room(F, u, v, seed):
    """a timber room hung out over the street"""
    W, a, d = F.W, 1.0 + 0.3 * h(seed, 1), 0.75 + 0.25 * h(seed, 2)
    m = pick(("boards", "timber", "oak", "limewash"), seed, 3)
    W.box(m, u - a, u + a, v, v + 2.3, 0.0, d)
    W.box("timber", u - a - 0.06, u + a + 0.06, v - 0.16, v, 0.0, d + 0.08)
    for s in (-1, 1):
        W.box("timber", u + s * a - 0.07, u + s * a + 0.07, v, v + 2.3, d - 0.08, d + 0.05)
        W.box("timber", u + s * (a - 0.25) - 0.08, u + s * (a - 0.25) + 0.08, v - 0.45, v - 0.16, 0.0, d * 0.8)
        W.box("timber", u + s * (a - 0.25) - 0.08, u + s * (a - 0.25) + 0.08, v - 0.8, v - 0.45, 0.0, d * 0.4)
    W.box("lit" if h(seed, 4) < 0.45 else "dark", u - a * 0.6, u + a * 0.6, v + 0.95, v + 1.85, d, d + 0.03)
    W.box("timber", u - 0.03, u + 0.03, v + 0.95, v + 1.85, d + 0.03, d + 0.06)
    W.box("timber", u - a, u + a, v + 0.8, v + 0.93, d, d + 0.07)
    for q in range(2):
        W.box("roof", u - a - 0.15, u + a + 0.15, v + 2.3 + 0.17 * q, v + 2.48 + 0.17 * q, 0.0, d + 0.2 - q * d * 0.55)


def balcony(F, u, v, seed):
    W, a = F.W, 1.1 + 0.3 * h(seed, 1)
    W.box(pick(("lit", "dark", "boards"), seed, 2), u - 0.5, u + 0.5, v, v + 2.2, 0.0, 0.06)
    W.box("trim", u - 0.66, u + 0.66, v + 2.2, v + 2.4, 0.0, 0.18)
    W.box("stone", u - a, u + a, v - 0.18, v, 0.0, 0.95)
    for s in (-1, 1):
        W.box("stone", u + s * (a - 0.3) - 0.1, u + s * (a - 0.3) + 0.1, v - 0.5, v - 0.18, 0.0, 0.55)
        W.box("iron", u + s * a - 0.03, u + s * a + 0.03, v + 0.88, v + 0.94, 0.0, 0.92)
    n = 7
    for k in range(n):
        p = u - a + 0.03 + k * (2 * a - 0.06) / (n - 1)
        W.box("iron", p - 0.02, p + 0.02, v, v + 0.9, 0.88, 0.92)
    W.box("iron", u - a, u + a, v + 0.88, v + 0.94, 0.86, 0.93)
    if h(seed, 3) < 0.6:
        W.box(pick(CLOTHS, seed, 4), u - a * 0.7, u + a * 0.1, v + 0.1, v + 0.97, 0.93, 0.96)
    W.box("roof", u + a * 0.4, u + a * 0.75, v, v + 0.32, 0.45, 0.78)
    W.box("leaf", u + a * 0.3, u + a * 0.85, v + 0.32, v + 0.95, 0.35, 0.86)


def patch(F, u, v, wide, high, seed):
    """a mended place: another stone, or the plaster gone from the brick"""
    m = pick([q for q in {"brick": ("plaster", "stone", "limewash", "plaster"), "plaster": ("brick", "brick", "limewash", "stone"), "bands": ("brick", "plaster", "stone", "limewash"), "stone": ("brick", "plaster", "oldstone", "brick"), "marble": ("plaster", "stone", "brick", "limewash")}.get(F.stone, STONES)], seed, 1)
    n = 2 + int(h(seed, 2) * 2.4)
    for k in range(n):
        a, b = wide * 0.24 * h(seed, k, 3), wide * 0.24 * h(seed, k, 4)
        F.W.box(m, u - wide / 2 + a, u + wide / 2 - b, v + k * high / n, v + (k + 1) * high / n, 0.0, 0.034)


def buttress(F, u, seed):
    W, a = F.W, 0.45 + 0.15 * h(seed, 1)
    for k, (v0, v1, d) in enumerate(((0, 2.6, 0.95), (2.6, 4.6, 0.62), (4.6, 6.4, 0.32))):
        W.box("stone", u - a, u + a, v0, v1, 0.0, d)
        W.box("trim", u - a - 0.05, u + a + 0.05, v1 - 0.12, v1 + 0.04, 0.0, d + 0.06)


def pipe(F, u, seed):
    W, m = F.W, "roof" if h(seed, 1) < 0.6 else "copper"
    hi = min(F.top - 0.3, 15)
    W.box(m, u - 0.09, u + 0.09, 0.25, hi, 0.03, 0.21)
    for k in range(int(hi / 3)):
        W.box("iron", u - 0.13, u + 0.13, 1.4 + 3 * k, 1.5 + 3 * k, 0.0, 0.25)
    W.box("stone", u - 0.25, u + 0.25, 0, 0.16, 0.0, 0.6)


def lean_to(F, u, seed):
    """a shed somebody built against the wall, and never took down"""
    W, a = F.W, 1.5
    for s in (-1, 1):
        W.box("timber", u + s * a - 0.07, u + s * a + 0.07, 0, 2.1, 1.35, 1.49)
    W.box("timber", u - a, u + a, 2.05, 2.17, 1.35, 1.49)
    for q in range(4):
        W.box("roof" if h(seed, 1) < 0.6 else "boards", u - a - 0.2, u + a + 0.2, 2.62 - 0.14 * q, 2.78 - 0.14 * q, q * 0.4, q * 0.4 + 0.45)
    if h(seed, 2) < 0.5:
        W.box("boards", u - a, u - a + 0.06, 0, 2.05, 0.0, 1.35)
    logs(W, u - 0.55, 1.5, 1.2, seed)
    x, z = W.at(u + 0.8, 0.5)
    T["barrel"](x, z, W.y, seed)
    if h(seed, 3) < 0.5:
        W.box(pick(CLOTHS, seed, 4), u + 0.35, u + a - 0.1, 1.0, 2.05, 1.38, 1.42)


def shrine(F, u, seed):
    """a small street shrine: a box of a niche, its saint, wax and flowers"""
    W = F.W
    W.box("dark", u - 0.32, u + 0.32, 1.35, 2.2, 0.0, 0.04)
    W.box("trim", u - 0.46, u + 0.46, 1.18, 1.35, 0.0, 0.42)
    W.box("trim", u - 0.5, u + 0.5, 2.2, 2.34, 0.0, 0.42)
    W.box("roof", u - 0.4, u + 0.4, 2.34, 2.5, 0.0, 0.32)
    for s in (-1, 1):
        W.box("trim", u + s * 0.32, u + s * 0.44, 1.35, 2.2, 0.0, 0.34)
        W.box("limb-wax", u + s * 0.2 - 0.03, u + s * 0.2 + 0.03, 1.35, 1.47 + 0.1 * h(seed, s), 0.3, 0.36)
    W.box("statue", u - 0.12, u + 0.12, 1.35, 1.78, 0.08, 0.26)
    W.box("statue", u - 0.07, u + 0.07, 1.78, 1.96, 0.1, 0.24)
    W.box(pick(("fresco-red", "fresco-blue"), seed, 1), u - 0.13, u + 0.13, 1.42, 1.6, 0.06, 0.27)
    W.box("leaf", u - 0.3, u + 0.3, 1.02, 1.2, 0.1, 0.44)
    x, z = W.at(u, 0.5)
    light("candle", x, W.y + 1.6, z)


def ties(F, v, seed):
    """iron plates of the rods that hold an old house together"""
    for k in range(max(2, int(F.half / 2.2))):
        u = -F.half + 0.9 + k * (2 * F.half - 1.8) / max(1, int(F.half / 2.2) - 1)
        if F.clear(u - 0.35, u + 0.35, v - 0.35, v + 0.35, 0.1):
            F.W.box("iron", u - 0.05, u + 0.05, v - 0.32, v + 0.32, 0.03, 0.08)
            F.W.box("iron", u - 0.24, u + 0.24, v - 0.05, v + 0.05, 0.03, 0.08)


def at_foot(F, u, seed):
    W = F.W
    r = h(seed, 1)
    x, z = W.at(u, 0.5)
    if r < 0.2:
        T["crate"](x, z, W.y, 0.3, seed)
        W.box("boards", u - 0.2, u + 0.24, 0.55, 0.95, 0.28, 0.7)
    elif r < 0.36:
        T["barrel"](x, z, W.y, seed)
        jar(*W.at(u + 0.6, 0.35), W.y, seed)
    elif r < 0.54:
        for k in range(3):
            jar(*W.at(u - 0.5 + 0.45 * k, 0.3 + 0.2 * h(seed, k)), W.y, seed + k)
    elif r < 0.7:
        T["bench"](W, u, 1.5)
    elif r < 0.84:
        logs(W, u, 1.5, 0.9 + 0.5 * h(seed, 2), seed)
    else:
        T["planter"](x, z, W.y, seed, 0.36)


def line_across(F, seed):
    """washing strung over the lane to the house opposite"""
    for t in range(4):
        u = (h(seed, t) - 0.5) * 1.6 * F.half
        v = 4.6 + 4 * h(seed, t, 1)
        q = F.q
        on = (q[:, 0] < u) & (q[:, 1] > u) & (q[:, 2] < v) & (q[:, 3] > v + 0.5) & (q[:, 4] > 0.3)
        if v > F.top - 1 or not on.any():
            continue
        d = q[on, 4].min()
        if not 2.6 < d < 6.9 or not F.clear(u - 0.1, u + 0.1, v - 1.4, v + 0.1, d - 0.05):
            continue
        F.take(u - 0.2, u + 0.2, v - 1.4, v + 0.1, d)
        F.W.box("linen", u - 0.015, u + 0.015, v, v + 0.03, 0.0, d)
        w = 0.4
        for k in range(12):
            c, l = 0.35 + 0.55 * h(seed, k, 2), 0.5 + 0.7 * h(seed, k, 3)
            if w + c > d - 0.3:
                break
            F.W.box(pick(CLOTHS, seed, k, 4), u - 0.02, u + 0.02, v - l, v + 0.02, w, w + c)
            w += c + 0.12 + 0.2 * h(seed, k, 5)
        return


# ---------------------------------------------------------------- a front
STOREY = 3.8
tally = {}


def told(k):
    tally[k] = tally.get(k, 0) + 1


def front(F, lod, first, pier=False):
    W, s, half, top = F.W, F.seed, F.half, min(F.top, 30)
    # the openings the town has already
    old = []
    for q, m in zip(F.q, F.m):
        if m in ("glass", "lit", "dark", "timber") and q[4] < 0.05 and q[5] < 0.3 and 0.5 < q[1] - q[0] < 3 and 1.0 < q[3] - q[2] < 9 and q[0] > -half and q[1] < half:
            old.append((q, m))
    storeys = [4.8 + STOREY * k for k in range(12) if 4.8 + STOREY * k + 3.0 < top]
    if first:
        storeys = [5.0 + 4.4 * k for k in range(12) if 5.0 + 4.4 * k + 3.0 < top]
    # a whole upper floor rebuilt in something else
    if h(s, 20) < 0.42 and storeys:
        k = int(h(s, 21) * min(3, len(storeys)))
        v = storeys[k] - 0.6
        m = pick([q for q in ("brick", "plaster", "bands", "limewash") if q != F.stone], s, 22)
        t = top - 0.25 if h(s, 23) < 0.7 else min(top - 0.25, v + 4.2)
        if F.clear(-half + 0.02, half - 0.02, v, t, 0.034, edge=0.0):
            W.box(m, -half + 0.01, half - 0.01, v, t, 0.0, 0.03)
            n = 4 if lod == 0 else 2
            for i in range(n):   # its ragged foot
                a = -half + 0.05 + i * (2 * half - 0.1) / n
                W.box(m, a, a + (2 * half - 0.1) / n * (0.5 + 0.5 * h(s, i, 24)), v - 0.25 - 0.8 * h(s, i, 25), v, 0.0, 0.03)
            told("rebuilt floors")
    # the street's own storey
    if lod < 2:
        doors = 0
        tries = [(-half + 1.4 + (2 * half - 2.8) * ((i + 0.5) / 7)) for i in range(7)]
        tries.sort(key=lambda u: h(s, int(u * 100), 1))
        for u in tries:
            sd = s * 31 + int(u * 100)
            r = h(sd, 2)
            busy = any(q[2] < 0.5 for q, m in old)
            if lod == 0 and not first and r < 0.34 and doors == 0 and F.room(u - 1.75, u + 1.75, 0.2, 4.0, 1.5, 1.6):
                shop(F, u, sd)
                told("shops")
                doors += 1
            elif lod == 0 and r < 0.44 and F.room(u - 1.8, u + 1.8, 0.2, 4.2, 0.3, 1.2):
                blocked_arch(F, u, sd)
                told("walled-up arches")
            elif doors < 2 - (lod > 0) and not (busy and doors) and F.room(u - 1.05, u + 1.05, 0.2, 3.3, 0.6, 1.4):
                doorway(F, u, sd, lod)
                told("doors")
                doors += 1
    if lod == 0:
        for i in range(9):
            sd, u = s * 17 + i, (h(s, i, 30) - 0.5) * 2 * (half - 0.8)
            r = h(sd, 1)
            if r < 0.16 and top > 7.5 and F.stone != "stone":
                if F.room(u - 0.65, u + 0.65, 0.2, 6.5, 1.0, 1.9):
                    buttress(F, u, sd)
                    told("buttresses")
            elif r < 0.34:
                if F.room(u - 1.75, u + 1.75, 0.2, 2.9, 1.6, 1.7):
                    lean_to(F, u, sd)
                    told("lean-tos")
            elif r < 0.5:
                if F.room(u - 0.55, u + 0.55, 0.95, 2.6, 0.45, 1.2):
                    shrine(F, u, sd)
                    told("shrines")
            elif r < 0.66:
                if F.room(u - 1.15, u + 1.15, 0.9, 2.7, 0.2, 1.2):
                    T["bills"](W, sd)
                    told("bills")
            elif r < 0.74 and F.stone != "stone":
                if F.room(u - 1.6, u + 1.6, 0.9, 3.4, 0.1, 1.2):
                    T["fresco"](W, sd)
                    told("frescoes")
                    # (drawn at the wall's middle: moved to u below)
                    shift_last(W, u)
    if lod < 2 and not pier:   # and no long blank run left at a passer-by's own height
        u = -half + 1.0
        while u < half - 0.9:
            sd = s * 23 + int(u * 100)
            r = h(sd, 1)
            if not F.room(u - 0.85, u + 0.85, 0.6, 3.2, 0.12, 0.7):
                u += 0.35
                continue
            if r < 0.5:
                opening(F, u, 1.25 + 0.3 * h(sd, 2), 0.7 + 0.35 * h(sd, 3), 1.1 + 0.4 * h(sd, 4), sd, lod)
                for k in range(3 if lod == 0 else 0):
                    W.box("iron", u - 0.27 + 0.27 * k - 0.02, u - 0.27 + 0.27 * k + 0.02, 1.4, 2.6, 0.1, 0.13)
                told("barred windows")
            elif r < 0.68:
                m = pick([q for q in ("brick", "stone", "plaster") if q != F.stone], sd, 2)
                W.box(m, u - 0.6, u + 0.6, 0, 2.3, 0.0, 0.04)
                W.box("trim", u - 0.8, u + 0.8, 2.3, 2.52, 0.0, 0.16)
                told("walled-up doors")
            elif r < 0.9:
                patch(F, u, 0.3 * h(sd, 3), 1.7, 1.3 + 1.5 * h(sd, 4), sd)
                told("mended places")
            u += 2.0 + 0.8 * h(sd, 5)
    # upstairs
    for v in storeys:
        near = lod if v < 9.5 else max(1, lod)
        have = [q for q, m in old if v - 0.3 < q[2] < v + 3]
        n = max(1, int((2 * half - 0.8) / 2.7))
        for i in range(n):
            sd = s * 101 + int(v * 10) * 7 + i
            u = -half + 0.4 + (2 * half - 0.8) * (i + 0.5) / n + 0.5 * (h(sd, 1) - 0.5)
            r = h(sd, 2)
            if near == 0 and r < 0.09 and F.room(u - 1.5, u + 1.5, v - 0.4, v + 3.1, 1.2, 1.5):
                hung_room(F, u, v + 0.4, sd)
                told("hung rooms")
            elif near == 0 and r < 0.17 and F.room(u - 1.5, u + 1.5, v - 0.2, v + 2.8, 1.0, 1.5):
                balcony(F, u, v + 0.35, sd)
                told("balconies")
            elif r > 0.92 or pier:
                continue
            else:
                wide, tl = 0.8 + 0.5 * h(s, 40) + 0.2 * h(sd, 3), 1.4 + 0.5 * h(s, 41)
                q = 0.75 + 0.3 * (h(sd, 4) - 0.5)
                if h(sd, 5) < 0.12:
                    wide, tl = 0.45, 0.8
                m = 0.75 if near == 0 else 0.35
                for t in range(6):   # (beside a pilaster, under a band, narrower)
                    du, dv = (0, 0.5, -0.5, 0.9, -0.9, 0)[t], (0, 0, 0.3, 0.4, -0.3, 0.7)[t]
                    if t == 3:
                        wide, m = min(wide, 0.8), 0.3
                    if F.room(u + du - wide / 2 - m, u + du + wide / 2 + m, v + q + dv - 0.2, v + q + dv + tl + 0.25, 0.3, 0.6):
                        opening(F, u + du, v + q + dv, wide, tl, sd, near if m > 0.5 else max(1, near))
                        told("windows")
                        break
        if near < 2 and h(s, int(v), 42) < 0.5 and F.clear(-half + 0.12, half - 0.12, v - 0.25, v - 0.05, 0.12):
            a, b = 0.2 * half * h(s, int(v), 43), 0.2 * half * h(s, int(v), 44)
            W.box("trim", -half + 0.05 + (a if a > 0.5 else 0), half - 0.05 - (b if b > 0.5 else 0), v - 0.25, v - 0.05, 0.0, 0.13)
    for i, (q, m) in enumerate(old):
        if q[2] < 0.5 and m == "timber" and lod < 2 and q[3] > 2.2 and F.clear(q[0] - 0.3, q[1] + 0.3, q[3] + 0.02, q[3] + 0.3, 0.2) and F.clear(q[0] - 0.3, q[1] + 0.3, 0.2, 2.0, 1.6, q[5] + 0.01):
            a, t, w = (q[0] + q[1]) / 2, q[3], q[5]
            W.box("trim", q[0] - 0.3, q[1] + 0.3, t, t + 0.3, 0.0, w + 0.14)
            for e in (q[0] - 0.24, q[1]):
                W.box("trim", e, e + 0.24, 0, t, 0.0, w + 0.08)
            W.box(pick(PAINT[1:], F.seed, 5), q[0] + 0.08, q[1] - 0.08, 0.1, t * 0.36, w, w + 0.03)
            W.box("dark", a - 0.02, a + 0.02, 0, t, w, w + 0.035)
            for k in (0.42, 0.86):
                W.box("iron", q[0] + 0.04, q[1] - 0.04, t * k, t * k + 0.08, w, w + 0.04)
            W.box("iron", a + 0.1, a + 0.2, 1.05, 1.25, w + 0.03, w + 0.1)
            told("old doors dressed")
        if q[2] < 1.0 or (m == "timber" and q[3] - q[2] < 1.2) or lod == 2 and q[2] > 14:
            continue
        # (one that has been framed before has jambs against it)
        a = F.q
        if ((a[:, 0] < q[0] + 0.02) & (a[:, 1] > q[0] - 0.25) & (a[:, 1] < q[0] + 0.1) & (a[:, 2] < q[3] - 0.4) & (a[:, 3] > q[2] + 0.4) & (a[:, 4] < 0.1)).any():
            continue
        frame(F, q, m, s * 13 + i, lod if q[2] < 9 else 1)
        told("old windows dressed")
    # mended places, ties, a pipe
    for i in range((3 if lod == 0 else 1) + int(half / 4)):
        sd = s * 7 + i
        wide, high = 1.4 + 2.4 * h(sd, 5), 1.2 + 2.2 * h(sd, 6)
        u, v = (h(sd, 7) - 0.5) * 2 * max(0.1, half - wide / 2 - 0.2), h(sd, 8) ** 1.6 * min(12, top - high - 1)
        if F.clear(u - wide / 2, u + wide / 2, v + 0.1, v + high, 0.05):
            patch(F, u, max(0.0, v), wide, high, sd)
            told("mended places")
    if lod == 0:
        if h(s, 50) < 0.5:
            ties(F, storeys[0] - 0.65 if storeys else 3.4, s)
        for e in (-1, 1):
            u = e * (half - 0.35)
            if h(s, 51, e) < 0.45 and F.room(u - 0.14, u + 0.14, 0.2, min(top - 0.3, 15), 0.26):
                pipe(F, u, s + e)
                told("pipes")
        for i in range(int(half * 2)):
            u = (h(s, i, 60) - 0.5) * 2 * (half - 1.0)
            if F.room(u - 0.8, u + 0.8, 0.2, 1.5, 0.9, 1.3):
                at_foot(F, u, s * 5 + i)
                told("things at the foot of a wall")
        line_across(F, s * 3)


def shift_last(W, u):
    """the fresco just drawn stands at the wall's middle: move it along"""
    dx, dz = int(round(W.nz * u * 1000)), int(round(-W.nx * u * 1000))
    k = len(out) - 1
    while k >= 0 and out[k].startswith("box f fresco") or k >= 0 and out[k].startswith("box f marble") or k >= 0 and out[k].startswith("box f plaster"):
        w = out[k].split()
        w[3], w[6], w[5], w[8] = str(int(w[3]) + dx), str(int(w[6]) + dx), str(int(w[5]) + dz), str(int(w[8]) + dz)
        out[k] = " ".join(w)
        k -= 1
        if w[2] == "plaster":
            break


hosts = np.flatnonzero(np.isin(mat, STONES) & (np.maximum(D[:, 0], D[:, 2]) > 3.5) & (np.minimum(D[:, 0], D[:, 2]) > 0.8) & (D[:, 0] < 45) & (D[:, 2] < 45) & (D[:, 1] > 6)
                       & ((B[:, 1] > -3) & (B[:, 1] < 1.6) | (abs(B[:, 1] - F1) < 0.3)))
made = [0, 0, 0]
for n in hosts:
    b = B[n]
    first = b[1] > 4
    cx, cz = (b[0] + b[3]) / 2, (b[2] + b[5]) / 2
    if name[n] != "c" or not first and abs(cx) < 47 and 145 < cz < 250:   # (the quarter, the inn and the hall have been done)
        continue
    if first and cx * cx + cz * cz > 82 ** 2:
        continue
    for k, (nx, nz) in enumerate(((1, 0), (-1, 0), (0, 1), (0, -1))):
        x, z = (b[3] if nx > 0 else b[0]) if nx else cx, (b[5] if nz > 0 else b[2]) if nz else cz
        half = (b[5] - b[2]) / 2 if nx else (b[3] - b[0]) / 2
        if half < 1.7:
            continue
        r = seen(x, z, nx, nz, half, first)
        lod = 0 if r < (11 if first else 19) else 1 if r < (20 if first else 52) else 2
        if lod and not first:
            a = seen(x, z, nx, nz, half, first, alley)
            lod, r = min(lod, 0 if a < 3 else 1 if a < 18 else 2), min(r, a)
        if r > 84:
            continue
        seed = 1 + int(abs(cx * 37 + cz * 101)) * 4 + k
        y, before = F1 if first else 0.0, len(out)
        front(Front(x, z, nx, nz, y, half, b[4] - y, seed, mat[n], r), lod, first, mat[n] == "stone" and max(D[n][0], D[n][2]) < 6.5)
        made[lod] += 1
        if '--where' in sys.argv:
            print('front', name[n], mat[n], b.round(1), (nx, nz), 'lod', lod, 'r', round(r), 'half', round(half, 1), 'out', len(out) - before, file=sys.stderr)
print("fronts, near / middling / far:", made, tally, len(out), file=sys.stderr)

# ---------------------------------------------------------------- the burnt block's walls in the Rag Warren
for n in range(len(B)):
    if not name[n].startswith("gallery-ruin-") or D[n][1] < 2:
        continue
    b = B[n]
    along_x = D[n][0] > D[n][2]
    for sgn in (-1, 1):
        nx, nz = (0, sgn) if along_x else (sgn, 0)
        x, z = ((b[0] + b[3]) / 2, b[5] if sgn > 0 else b[2]) if along_x else (b[3] if sgn > 0 else b[0], (b[2] + b[5]) / 2)
        half, top, s = max(D[n][0], D[n][2]) / 2, D[n][1], 9000 + n * 2 + (sgn > 0)
        F = Front(x, z, nx, nz, 0.0, half, top, s, "stone", 10)
        W = F.W
        if mat[n] == "dark":   # soot, with the brick showing where the rain has had it
            for k in range(4):
                wide, v = 1.6 + 2.4 * h(s, k, 1), top * 0.8 * h(s, k, 2)
                u, hi = (h(s, k, 3) - 0.5) * 2 * (half - wide / 2), min(top - v - 0.05, 0.9 + 1.6 * h(s, k, 4))
                if hi > 0.4 and F.clear(u - wide / 2, u + wide / 2, v + 0.1, v + hi, 0.05, edge=-0.01):
                    for j in range(3):
                        W.box(("brick", "stone", "oldstone")[k % 3], u - wide / 2 + 0.5 * h(s, k, j, 5), u + wide / 2 - 0.5 * h(s, k, j, 6), v + j * hi / 3, v + (j + 1) * hi / 3, 0.0, 0.03 + 0.004 * k)
        front(F, 0, False)         # (and people live in what is left of it)
        r = h(s, 10)
        if r < 0.4 and top > 3.4 and F.room(-1.3, 1.3, 0.2, min(top - 0.3, 3.8), 0.4, 1.2):
            for k in range(7):   # boarded over
                W.box(("boards", "timber", "oak")[k % 3], -1.25 + 0.36 * k, -0.92 + 0.36 * k, 0.0, 2.3 + 0.7 * h(s, k, 11), 0.04, 0.12)
            for v in (0.7, 1.9):
                W.box("timber", -1.3, 1.3, v, v + 0.16, 0.12, 0.2)
            told("boarded gaps")
        elif r < 0.6 and top > 4 and F.room(-0.35, 0.35, 0.2, 3.9, 1.7, 1.5):
            for k in range(5):   # a raking shore
                W.box("timber", -0.14, 0.14, 3.6 - 0.8 * k - 0.35, 3.6 - 0.8 * k + 0.45, 0.02 + 0.33 * k, 0.4 + 0.33 * k)
            told("shores")
        elif r < 0.8 and F.room(-1.2, 1.2, 0.9, 2.7, 0.3, 1.2) and top > 3:
            T["bills"](W, s)
        if top > 3.4 and h(s, 12) < 0.4 and F.clear(half - 1.0, half - 0.5, 1.9, 2.9, 0.7):
            lantern(W, half - 0.75, 2.2, h(s, 13) < 0.5)
        if h(s, 14) < 0.7:
            u = (h(s, 15) - 0.5) * 2 * (half - 1)
            if F.room(u - 0.95, u + 0.95, 0.2, 1.5, 0.9, 1.9):
                at_foot(F, u, s)

# its heaps of fallen wall were plain blocks: broken stone round and over them
for n in range(len(B)):
    if name[n].startswith("gallery-rubble-"):
        b = B[n]
        for k in range(16):
            e, t = h(n, k) * 4, h(n, k, 1)
            x = b[0] + D[n][0] * t if e < 2 else b[0] if e < 3 else b[3]
            z = b[2] + D[n][2] * t if e >= 2 else b[2] if e < 1 else b[5]
            r, q, y = 0.25 + 0.4 * h(n, k, 2), 0.25 + 0.4 * h(n, k, 3), D[n][1] * (0.3 + 0.75 * h(n, k, 4))
            box(("brick", "stone", "dark", "brick", "oldstone")[k % 5], x - r, 0, z - q, x + r, y, z + q, "heap")
        for k in range(8):
            x, z, r = b[0] + D[n][0] * h(n, k, 5), b[2] + D[n][2] * h(n, k, 6), 0.2 + 0.4 * h(n, k, 7)
            box(("brick", "stone", "timber", "weed")[k % 4], x - r, D[n][1], z - r * 0.7, x + r, D[n][1] + 0.12 + 0.3 * h(n, k, 8), z + r * 0.7, "heap")

# ---------------------------------------------------------------- the open ground
way = np.zeros((450, 880), bool)
for x, z in view:
    way[int(x + WX) - 2:int(x + WX) + 3, int(z + WZ) - 2:int(z + WZ) + 3] = 1


def ground(x, z):
    """the street's height here, or None where it isn't street"""
    n = hashed.get((int(x // CELL), int(z // CELL)), [])
    b = np.concatenate([B[n], B[WIDE]])
    on = (b[:, 0] <= x) & (b[:, 3] > x) & (b[:, 2] <= z) & (b[:, 5] > z) & (b[:, 1] < 0.5)
    t = b[on, 4].max() if on.any() else -9
    return t if -0.1 < t < 0.3 else None


def level(x, z, r):
    g = [ground(x + r * a, z + r * b) for a, b in ((0, 0), (1, 1), (-1, 1), (1, -1), (-1, -1))]
    return None if None in g or max(g) - min(g) > 0.04 else g[0]


def well(x, z, y, s):
    for a, b in ((1.0, 0.55), (0.55, 1.0), (0.82, 0.82)):
        box("stone", x - a, y, z - b, x + a, y + 0.78, z + b, "well")
    box("dark", x - 0.6, y + 0.78, z - 0.6, x + 0.6, y + 0.8, z + 0.6, "well")
    for q in (-1, 1):
        box("timber", x + q * 0.95 - 0.08, y, z - 0.08, x + q * 0.95 + 0.08, y + 2.3, z + 0.08, "well")
        box("roof", x - 1.2, y + 2.3, z + q * 0.1, x + 1.2, y + 2.5, z + q * 0.85, "well")
    box("roof", x - 1.2, y + 2.48, z - 0.4, x + 1.2, y + 2.7, z + 0.4, "well")
    box("timber", x - 0.95, y + 1.7, z - 0.07, x + 0.95, y + 1.84, z + 0.07, "well")
    box("linen", x - 0.02, y + 1.0, z - 0.02, x + 0.02, y + 1.7, z + 0.02, "well")
    box("timber", x - 0.16, y + 0.8, z - 0.16, x + 0.16, y + 1.1, z + 0.16, "well")
    for k in range(3):
        jar(x + 1.5 + 0.3 * h(s, k), z - 0.6 + 0.5 * k, y, s + k)
    box("flags", x - 1.9, y, z - 1.9, x + 1.9, y + 0.05, z + 1.9, "well")


def tree(x, z, y, s):
    """an old tree in its ring of stones, a bench round it"""
    for a, b in ((1.1, 0.7), (0.7, 1.1)):
        box("stone", x - a, y, z - b, x + a, y + 0.42, z + b, "tree")
    box("earth", x - 0.8, y + 0.42, z - 0.8, x + 0.8, y + 0.5, z + 0.8, "tree")
    t, lx, lz = 3.0 + 1.6 * h(s, 1), 0.7 * (h(s, 2) - 0.5), 0.7 * (h(s, 3) - 0.5)
    for k in range(4):
        r = 0.27 - 0.045 * k
        box("timber", x + lx * k / 2 - r, y + 0.4 + k * t / 4, z + lz * k / 2 - r, x + lx * k / 2 + r, y + 0.5 + (k + 1) * t / 4, z + lz * k / 2 + r, "tree")
    top = (x + lx * 1.6, z + lz * 1.6)
    for c in range(4):
        a, r = c * 2.1 + h(s, 8) * math.tau, 0.0 if c == 0 else 0.9 + 0.7 * h(s, c, 9)
        px, pz, py = top[0] + r * math.cos(a), top[1] + r * math.sin(a), y + t + (0.9 if c == 0 else -0.5 + 0.7 * h(s, c, 10))
        if c:             # its branch
            box("timber", min(px, top[0]) - 0.07, py - 0.35, min(pz, top[1]) - 0.07, max(px, top[0]) + 0.07 if abs(px - top[0]) > abs(pz - top[1]) else min(px, top[0]) + 0.07, py - 0.2, max(pz, top[1]) + 0.07 if abs(px - top[0]) <= abs(pz - top[1]) else min(pz, top[1]) + 0.07, "tree")
        for k in range(11):
            e, f, g = h(s, c, k, 4) * math.tau, 0.95 * math.sqrt(h(s, c, k, 5)), 0.22 + 0.26 * h(s, c, k, 6)
            u, w, v = px + f * math.cos(e), pz + f * math.sin(e), py + (0.75 - 0.5 * f) * h(s, c, k, 7) - 0.15
            box(("leaf", "leaf", "ivy", "weed")[k % 4], u - g, v, w - g, u + g, v + g * 1.3, w + g, "tree")


def plot(x, z, y, s):
    """a kitchen plot in what was a house"""
    a, b = 2.3, 1.7
    box("earth", x - a, y, z - b, x + a, y + 0.14, z + b, "plot")
    for k, (x0, z0, x1, z1) in enumerate(((-a, -b, a, -b + 0.3), (-a, b - 0.3, a * 0.2, b), (-a, -b, -a + 0.3, b), (a - 0.3, -b, a, b))):
        for j in range(3):
            u0, u1 = j / 3, (j + 1) / 3
            hi = 0.35 + 0.5 * h(s, k, j)
            if x1 - x0 > z1 - z0:
                box(("stone", "brick", "oldstone")[(k + j) % 3], x + x0 + (x1 - x0) * u0, y, z + z0, x + x0 + (x1 - x0) * u1, y + hi, z + z1, "plot")
            else:
                box(("stone", "brick", "oldstone")[(k + j) % 3], x + x0, y, z + z0 + (z1 - z0) * u0, x + x1, y + hi, z + z0 + (z1 - z0) * u1, "plot")
    for r in range(3):
        for k in range(6):
            t, q = 0.15 + 0.6 * h(s, r, k) * (1.6 if r == 1 else 0.7), 0.13 + 0.08 * h(s, r, k, 1)
            px, pz = x - a + 0.7 + k * 0.62, z - b + 0.75 + r * 0.72
            box(("leaf", "weed", "ivy")[r], px - q, y + 0.14, pz - q, px + q, y + 0.14 + t, pz + q, "plot")
    box("timber", x + a * 0.55, y, z + 0.2, x + a * 0.55 + 0.06, y + 1.7, z + 0.26, "plot")
    box("timber", x + a * 0.55 - 0.5, y + 1.25, z + 0.2, x + a * 0.55 + 0.56, y + 1.31, z + 0.26, "plot")
    box("linen", x + a * 0.55 - 0.32, y + 0.7, z + 0.17, x + a * 0.55 + 0.38, y + 1.32, z + 0.29, "plot")


def drying(x, z, y, s):
    """washing on posts"""
    for q in (-2.0, 2.0):
        box("timber", x + q - 0.06, y, z - 0.06, x + q + 0.06, y + 2.3, z + 0.06, "dry")
        box("timber", x + q - 0.06, y + 2.15, z - 0.7, x + q + 0.06, y + 2.25, z + 0.7, "dry")
    for j in (-0.6, 0.6):
        box("linen", x - 2, y + 2.2, z + j - 0.012, x + 2, y + 2.225, z + j + 0.012, "dry")
        u = -1.8
        for k in range(8):
            c, l = 0.3 + 0.6 * h(s, k, j > 0), 0.5 + 0.9 * h(s, k, j > 0, 1)
            if u + c > 1.85:
                break
            box(pick(CLOTHS, s, k, j > 0, 2), x + u, y + 2.21 - l, z + j - 0.018, x + u + c, y + 2.21, z + j + 0.018, "dry")
            u += c + 0.1
    T["crate"](x + 0.6, z, y, 0.25, s)


def columns(x, z, y, s):
    """what is left of a porch of the first city"""
    for k in range(4):
        px, pz = x - 2.4 + 1.6 * k, z + 0.3 * (h(s, k) - 0.5)
        t = 0.5 + 3.4 * h(s, k, 1) ** 1.5
        box("trim", px - 0.5, y, pz - 0.5, px + 0.5, y + 0.25, pz + 0.5, "col")
        for a, b in ((0.36, 0.22), (0.22, 0.36)):
            box("oldstone", px - a, y + 0.25, pz - b, px + a, y + 0.25 + t, pz + b, "col")
        if t < 1.6:   # its drums lie by it
            for a, b in ((0.36, 0.22), (0.22, 0.36)):
                box("oldstone", px - 0.4, y + 0.36 - a, pz + 1.3 - b, px + 0.75, y + 0.36 + a, pz + 1.3 + b, "col")
    T["rubble"](x, z + 0.9, y, 9, 2.2, s, "oldstone")


def statue(x, z, y, s):
    T["pedestal"](x, z, y, 1.3, 0.62)
    figure(pick(("saint", "royal", "shroud"), s, 1), x, z, y + 1.3, h(s, 2) * math.tau, 1.05, s, gv=80, wear=0.3)
    T["candles"](x + 0.95, z, y, 7, 0.4, s, lit=h(s, 3) < 0.5)
    for k in range(3):
        box("leaf", x - 0.9 + 0.2 * k, y, z - 1.0 - 0.1 * k, x - 0.6 + 0.2 * k, y + 0.12 + 0.1 * h(s, k), z - 0.75, "gift")


def head(x, z, y, s):
    T["great_head"](x, z, y, h(s, 1) * math.tau, 1.3, 0.5, s)
    T["rubble"](x, z, y, 8, 2.0, s, "oldstone")


def stall(x, z, y, s):
    T["market"](x, z, y, s, int(h(s, 1) * 2))
    T["crate"](x + 1.9, z + 1.3, y, 0.28, s)


def carts(x, z, y, s):
    T["cart"](x, z, y, s)
    for k in range(5):   # hay
        box("straw", x - 1.4 + 0.15 * k, y + 0.24 * k, z + 1.2 + 0.1 * k, x + 0.6 - 0.18 * k, y + 0.24 * (k + 1), z + 2.6 - 0.16 * k, "hay")


def standing(x, z, y, s):
    """a stone older than the street, with the stepped fret on it"""
    t = 2.2 + 0.9 * h(s, 1)
    box("oldstone", x - 0.62, y, z - 0.26, x + 0.62, y + t, z + 0.26, "old")
    box("oldstone", x - 0.45, y + t, z - 0.24, x + 0.5, y + t + 0.25, z + 0.22, "old")
    for sgn in (-1, 1):
        W = Wall(x, z + sgn * 0.26, 0, sgn, y, "old")
        T["fret"](W, -0.42, 0.42, t - 0.75, 0.1, 0.03, "hollow", s, 0.05)
        T["fret"](W, -0.42, 0.42, 0.7, 0.1, 0.03, "hollow", s + 1, 0.2)
    T["candles"](x, z + 0.8, y, 6, 0.5, s)
    T["rubble"](x, z, y, 6, 1.4, s, "stone")


def yard(x, z, y, s):
    """a mason's yard: blocks for the mending that never ends"""
    for k in range(6):
        a, r = 0.35 + 0.3 * h(s, k), 0.3 + 0.12 * h(s, k, 1)
        px, pz = x - 1.6 + 1.3 * (k % 3), z - 0.8 + 1.4 * (k // 3)
        box(("stone", "trim", "oldstone")[k % 3], px - a, y, pz - r, px + a, y + 0.45 + 0.25 * h(s, k, 2), pz + r, "yard")
    for q in (-1, 1):
        for k in range(4):   # shear legs
            box("timber", x + q * (1.2 - 0.3 * k) - 0.07, y + 0.85 * k, z - 0.07, x + q * (1.2 - 0.3 * k) + 0.07, y + 0.85 * (k + 1) + 0.1, z + 0.07, "yard")
    box("iron", x - 0.02, y + 1.5, z - 0.02, x + 0.02, y + 3.5, z + 0.02, "yard")
    box("trim", x - 0.35, y + 1.1, z - 0.3, x + 0.35, y + 1.55, z + 0.3, "yard")


ISLES = [(well, 2.4), (tree, 2.7), (plot, 2.8), (drying, 2.5), (columns, 3.2), (statue, 2.0), (stall, 2.6), (carts, 3.0), (standing, 1.8), (yard, 2.6), (tree, 2.7), (head, 2.4)]
AREAS = [(-62, -14, 252, 468), (-14, 60, 250, 300), (-14, 40, 330, 350), (-16, 40, 440, 470), (-90, 90, -164, -112), (-128, -62, -215, -190), (-70, 70, -206, -186),
         (-139, -114, -304, -196), (-66, 66, -345, -330), (-64, -58, -330, -212), (58, 64, -330, -212), (44, 80, 185, 262), (-90, -48, 150, 200)]
taken, order = [], 0
last = None
for a, (x0, x1, z0, z1) in enumerate(AREAS):
    want = max(2, int((x1 - x0) * (z1 - z0) / 185))
    got = 0
    for t in range(want * 14):
        x, z = x0 + (x1 - x0) * h(a, t, 70), z0 + (z1 - z0) * h(a, t, 71)
        f, r = ISLES[(order * 5 + a) % len(ISLES)]
        if got >= want or any(math.hypot(x - p, z - q) < 9.3 for p, q in taken):
            continue
        i, k = int(x + WX), int(z + WZ)
        if way[i - 2:i + 3, k - 2:k + 3].any():
            continue
        if x < -132 and -234 < z < -212:  # (before the crews' house's front door, tools/tower-gallery-house.py)
            continue
        y = level(x, z, r)
        if y is None or not free((x - r - 1.2, 0.35, z - r - 1.2, x + r + 1.2, 5.2, z + r + 1.2), False):
            continue
        f(x, z, y, 500 + order)
        PLACES.append((f.__name__, round(x, 2), y, round(z, 2), 0, 0))
        claim((x - r, 0, z - r, x + r, 4, z + r))
        taken.append((x, z))
        told(f.__name__)
        got += 1
        order += 1
    # the paving, mended for ever: setts sunk and relaid, earth where they were robbed
    for t in range(int((x1 - x0) * (z1 - z0) / 40)):
        x, z = x0 + (x1 - x0) * h(a, t, 80), z0 + (z1 - z0) * h(a, t, 81)
        y = level(x, z, 1.4)
        if y is None or not free((x - 1.4, y + 0.02, z - 1.4, x + 1.4, y + 0.6, z + 1.4), False):
            continue
        told("mended paving")
        if h(a, t, 84) < 0.45:
            for k in range(4):
                p, q = 0.4 + 0.7 * h(a, t, k, 1), 0.4 + 0.7 * h(a, t, k, 2)
                u, w = x + 1.5 * (h(a, t, k, 3) - 0.5), z + 1.5 * (h(a, t, k, 4) - 0.5)
                box("earth", u - p, y, w - q, u + p, y + 0.012 + 0.003 * k, w + q, "mend")
        else:
            m, s = ("tower", "tower", "brick", "bands")[int(h(a, t, 85) * 4)], 0.42 + 0.3 * h(a, t, 86)
            for i in range(-2, 3):
                for k in range(-1, 2):
                    if h(a, t, i, k) < 0.42:
                        continue
                    u, w = x + i * s * 1.06 + 0.1 * (h(a, t, i, k, 1) - 0.5), z + k * s * 1.06 + 0.3 * s * (i % 2)
                    box(m, u - s / 2, y, w - s / 2, u + s / 2, y + 0.02 + 0.02 * h(a, t, i, k, 2), w + s / 2, "mend")

# ---------------------------------------------------------------- the Pit's terraces
def terrace(x, z):
    n = hashed.get((int(x // CELL), int(z // CELL)), [])
    b = B[n]
    on = (b[:, 0] <= x) & (b[:, 3] > x) & (b[:, 2] <= z) & (b[:, 5] > z)
    return b[on, 4].max() if on.any() else 0.0


for t in range(1500):
    x, z = -61 + 122 * h(t, 90), -335 + 126 * h(t, 91)
    if abs(x) < 4.5 or abs(z + 272) < 4.5:       # (the ways down)
        continue
    y = terrace(x, z)
    if not -8.2 < y < -0.2:
        continue
    ax = abs(terrace(x + 2.4, z) - terrace(x - 2.4, z)) > abs(terrace(x, z + 2.4) - terrace(x, z - 2.4))
    r, long_ = h(t, 92), 1.0 + 1.3 * h(t, 93)
    p, q = (0.4, long_) if ax else (long_, 0.4)
    if any(abs(terrace(x + a * p, z + b * q) - y) > 0.02 for a in (-1.4, 0, 1.4) for b in (-1.4, 0, 1.4)) or not free((x - p - 0.2, y + 0.05, z - q - 0.2, x + p + 0.2, y + 2.6, z + q + 0.2), False):
        continue
    claim((x - p, y, z - q, x + p, y + 1, z + q))
    told("things on the Pit's terraces")
    if r < 0.42:      # a seat, no two of one stone
        box(("stone", "bands", "plaster", "oldstone", "timber", "tower")[int(h(t, 94) * 6)], x - p, y, z - q, x + p, y + 0.3 + 0.12 * h(t, 95), z + q, "seat")
        if h(t, 96) < 0.4:
            box(pick(CLOTHS, t, 97), x - min(p, 0.42), y + 0.3, z - min(q, 0.42), x + min(p, 0.42), y + 0.45, z + min(q, 0.42), "seat")
    elif r < 0.6:     # the paving gone, and what grows there
        box("earth", x - p, y, z - q, x + p, y + 0.02, z + q, "seat")
        for k in range(4):
            u, w, g = x + (h(t, k, 1) - 0.5) * 2 * p, z + (h(t, k, 2) - 0.5) * 2 * q, 0.08 + 0.1 * h(t, k, 3)
            box("weed", u - g, y, w - g, u + g, y + 0.12 + 0.3 * h(t, k, 4), w + g, "seat")
    elif r < 0.72:
        for k in range(3):
            jar(x + (0 if ax else 0.45 * k - 0.4), z + (0.45 * k - 0.4 if ax else 0), y, t + k)
    elif r < 0.84:    # a cloth somebody keeps their place with
        box(pick(CLOTHS, t, 97), x - p, y, z - q, x + p, y + 0.03, z + q, "seat")
        T["crate"](x, z, y, 0.2, t)
    elif r < 0.93:    # a torch pole
        box("timber", x - 0.06, y, z - 0.06, x + 0.06, y + 2.2, z + 0.06, "pole")
        box("iron", x - 0.14, y + 2.2, z - 0.14, x + 0.14, y + 2.34, z + 0.14, "pole")
        box("lamp", x - 0.09, y + 2.34, z - 0.09, x + 0.09, y + 2.56, z + 0.09, "pole")
        light("lamp", x, y + 2.6, z)
    else:             # an old awning's mast, what is left of it flying
        box("timber", x - 0.08, y, z - 0.08, x + 0.08, y + 4.6, z + 0.08, "pole")
        c = pick(("cloth", "ochre", "blue", "wine"), t, 98)
        for k in range(4):
            box(c, x + 0.08 + 0.35 * k, y + 4.4 - 1.0 + 0.24 * k, z - 0.02, x + 0.43 + 0.35 * k, y + 4.5 - 0.12 * k, z + 0.02, "pole")

print(tally, len(out), file=sys.stderr)

if '--places' in sys.argv:
    import json
    json.dump(PLACES, open(sys.argv[sys.argv.index('--places') + 1], 'w'))
print("# generated by tools/tower-lived.py: do not edit by hand")
from words_keep import clear  # (what tools/tower-words.py stands there)
print("\n".join(filter(clear, out)))
