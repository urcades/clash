#!/usr/bin/env python3
"""The Tower's town, worn and lived in (game/models/tower-worn.txt, appended
to the tower's plan before the inn).

Ed, 2026-12-23: the areas of the town that are built up (the canal quarter,
the walk up to the main gate, the ground-floor city inside the Tower, the way
to the Pit, and the other places with people and things to do) get "the same
amount of attention" the Mausoleum had: "details and like statues and decals".

Nothing here moves or cuts what the other tools laid: it reads their boxes
back, finds the walls and the ground, and dresses them.

  every blank wall, by a search (`blank`): doors and windows where a house
    had none, frescoes flaked down to a few colours, carved glyph panels,
    stone faces (the Mausoleum's carver), saints in niches, boards of old
    bills, stepped-fret bands, wall fountains, ivy
  the ground: weeds where stone meets stone, benches, crates, carts, stalls,
    planters, candles left before the statues
  Hall Square: a stepped-fret border inlaid round the fountain, guards at the
    Hall's steps
  the canal: stone faces spouting into it under the quays, mooring poles, a
    railing on the south bank
  the Tower Road: a fret runner up each side, offerings at the kings' feet,
    and two colossal heads of a far older people sunk in the court behind
  the ground floor of the Tower: its avenue's piers get bases, capitals and
    faces, statues and banners and lanterns between them; a market west of
    it, and east of it a court round the greatest of the old heads
  the way to the Pit: its champions in stone, broken, railings along the
    moat, a gate of faces on the rim, candles for the dead
  the North Gate and the Shooting Gallery's street

The stepped fret and the great heads are the buried world's (project notes,
"The buried world"): the town has built its walls out of what it dug up.
Nobody in it says so.

The weather itself (rain stains, moss) is paint: tower-plan.py's `wear` line
with a fifth number 2 (render.js's wornWorld, each stone's own pattern kept),
and `dry` boxes where a roof keeps it off, laid here.

Run: python3 tools/tower-worn.py > game/models/tower-worn.txt
(after tower.txt, tower-city.txt, tower-statues.txt, tower-pit.txt and
tower-gallery.txt; needs numpy and scipy)
"""

import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "..", "game", "models")
TAU = 2 * math.pi


def borrow(name, until):
    path = os.path.join(HERE, name)
    env = {"__file__": path, "__name__": "borrowed"}
    src = open(path).read()
    argv, sys.argv = sys.argv, [name]
    exec(compile(src[:src.index(until)], name, "exec"), env)
    sys.argv = argv
    return env


C = borrow("crypt-floor.py", "# ---------------------------------------------------------------- the plan")
S, Y, h = C["S"], C["Y"], C["h"]
out = C["out"]
C["MAT"].update({"marble": "trim", "hollow": "hollow", "soot": "dark"})
S["RENAME"] = {}


def mm(v):
    return int(round(v * 1000))


def box(mat, x0, y0, z0, x1, y1, z1, name="w"):
    """a box in metres, one block however big"""
    v = [mm(a) for a in (min(x0, x1), min(y0, y1), min(z0, z1), max(x0, x1), max(y0, y1), max(z0, z1))]
    if min(v[3] - v[0], v[4] - v[1], v[5] - v[2]) < 10:
        return
    out.append(f"box {name} {mat} {' '.join(map(str, v))} {v[3] - v[0]} {v[4] - v[1]} {v[5] - v[2]} 0 0")


n_anchor = {}


def light(kind, x, y, z, yaw=0):
    n_anchor[kind] = n_anchor.get(kind, 0) + 1
    out.append(f"anchor {kind}-worn-{n_anchor[kind]} {mm(x)} {mm(y)} {mm(z)} {yaw}")


# ---------------------------------------------------------------- what stands there already
SOFT = {"water", "leaf"}
SHOWN = {"glass", "lit", "timber", "iron", "lamp", "cloth", "gold", "statue", "bronze", "dark", "copper"}
names, rows, anchors = [], [], {}
for f in ("tower", "tower-city", "tower-statues", "tower-pit", "tower-gallery", "tower-inn", "tower-smithy", "tower-outfitter", "tower-healer", "tower-buyer", "tower-hall", "tower-gallery-house"):
    for line in open(os.path.join(MODELS, f + ".txt")):
        if line.startswith("box "):
            w = line.split()
            y0 = int(w[4])
            if y0 > 60000 or w[2] in SOFT:
                continue
            names.append(w[2])
            rows.append([int(v) for v in w[3:9]])
        elif line.startswith("anchor "):
            w = line.split()
            anchors[w[1]] = [int(v) / 1000 for v in w[2:5]]
ALL = np.array(rows, float) / 1000
SHOW = np.array([m in SHOWN for m in names])


class Region:
    """a part of the town on 0.2 m cells: 1 plain stone, 2 anything else"""
    U = 0.2

    def __init__(self, x0, x1, z0, z1, y, high=26):
        self.o = (x0, y, z0)
        self.y = y
        on = (ALL[:, 0] < x1) & (ALL[:, 3] > x0) & (ALL[:, 2] < z1) & (ALL[:, 5] > z0) & (ALL[:, 1] < y + high) & (ALL[:, 4] > y - 1)
        self.b, sh = ALL[on], SHOW[on]
        self.n = tuple(int(round(v / self.U)) for v in (x1 - x0, high, z1 - z0))
        self.g = np.zeros(self.n, np.uint8)
        for want in (False, True):
            for r in self.b[sh == want]:
                self.fill(r, 2 if want else 1)
        self.taken = np.zeros(self.n, bool)  # (what this tool has put there)

    def span(self, r, pad=0.0):
        i = []
        for k in range(3):
            a = max(0, int(math.floor((r[k] - pad - self.o[k]) / self.U + 0.02)))
            e = min(self.n[k], int(math.ceil((r[k + 3] + pad - self.o[k]) / self.U - 0.02)))
            i.append(slice(a, max(a, e)))
        return tuple(i)

    def fill(self, r, v):
        self.g[self.span(r)] = v

    def take(self, r, pad=0.0):
        self.taken[self.span(r, pad)] = True

    def ray(self, x, y, z, dx, dz, far=1.5):
        """how far along (dx, dz) from the point to the nearest face, or None"""
        b = self.b
        if dx:
            on = (b[:, 1] <= y) & (b[:, 4] > y) & (b[:, 2] <= z) & (b[:, 5] > z)
            d = (b[on, 0] - x) if dx > 0 else (x - b[on, 3])
        else:
            on = (b[:, 1] <= y) & (b[:, 4] > y) & (b[:, 0] <= x) & (b[:, 3] > x)
            d = (b[on, 2] - z) if dz > 0 else (z - b[on, 5])
        d = d[(d > -0.21) & (d < far)]
        return float(d.min()) if len(d) else None

    def floor(self, x, z, top=2.0):
        """the ground's height at (x, z), no higher than `top` over the region's"""
        b = self.b
        on = (b[:, 0] <= x) & (b[:, 3] > x) & (b[:, 2] <= z) & (b[:, 5] > z) & (b[:, 4] <= self.y + top)
        return float(b[on, 4].max()) if on.any() else None

    def blank(self, wide, tall, lift, deep=0.6, open_=1.4, step=2):
        """places on plain walls wide x tall m, their foot `lift` m over the
        region's ground, with `open_` m of air before them:
        [(x, z of the wall's face, (nx, nz))]"""
        U = self.U
        k0, k1 = int(round(lift / U)), int(round((lift + tall) / U))
        wn = int(round(wide / U))
        got = []
        g, t = self.g, self.taken
        plain = (g[:, k0:k1, :] == 1).all(1) & ~t[:, k0:k1, :].any(1)
        air = (g[:, k0:k1, :] == 0).all(1) & ~t[:, k0:k1, :].any(1)
        for nx, nz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ax = 0 if nx else 1
            s = nx + nz
            ok = plain & np.roll(plain, s, ax)
            for q in range(1, int(open_ / U) + 1):
                ok &= np.roll(air, -s * q, ax)
            # `wn` in a row along the wall
            c = np.cumsum(np.pad(ok.astype(np.int32), ((0, 0), (1, 0)) if ax == 0 else ((1, 0), (0, 0))), axis=1 - ax)
            run = (c[:, wn:] - c[:, :-wn]) == wn if ax == 0 else (c[wn:, :] - c[:-wn, :]) == wn
            for i, j in np.argwhere(run):
                if (j if ax == 0 else i) % step:
                    continue
                if ax == 0:
                    if not 12 < i < self.n[0] - 12:
                        continue
                    got.append((self.o[0] + (i + 0.5 + s) * U, self.o[2] + (j + wn / 2) * U, nx, nz))
                else:
                    if not 12 < j < self.n[2] - 12:
                        continue
                    got.append((self.o[0] + (i + wn / 2) * U, self.o[2] + (j + 0.5 + s) * U, nx, nz))
        return got

    def face(self, x, z, nx, nz, wide, lo, hi):
        """the wall's exact face behind an air point, if it is flat there"""
        ds = []
        for u in (-0.46, -0.23, 0.01, 0.23, 0.46):
            for v in (0.06, 0.35, 0.65, 0.94):
                d = self.ray(x - nz * u * wide, lo + (hi - lo) * v, z + nx * u * wide, -nx, -nz)
                if d is None:
                    return None
                ds.append(d)
        if max(ds) - min(ds) > 0.03:
            return None
        return x - nx * min(ds), z - nz * min(ds)


class Wall:
    """a wall's own frame: u along it, v up from y, w out of it"""
    def __init__(self, x, z, nx, nz, y, name="w"):
        self.x, self.z, self.nx, self.nz, self.y, self.name = x, z, nx, nz, y, name

    def at(self, u, w):
        return self.x + self.nz * u + self.nx * w, self.z - self.nx * u + self.nz * w

    def box(self, mat, u0, u1, v0, v1, w0, w1):
        a, b = self.at(u0, w0), self.at(u1, w1)
        box(mat, a[0], self.y + v0, a[1], b[0], self.y + v1, b[1], self.name)

    def rect(self, u0, u1, v0, v1, w0, w1):
        a, b = self.at(u0, w0), self.at(u1, w1)
        return (min(a[0], b[0]), self.y + v0, min(a[1], b[1]), max(a[0], b[0]), self.y + v1, max(a[1], b[1]))


# ---------------------------------------------------------------- the pieces
# the stepped fret, a unit 8 x 6 cells: a stair climbing to a hook
FRET = ["11111111",
        "00000001",
        "10111101",
        "11100101",
        "11110001",
        "11111111"]


def runs(rows_):
    """a bitmap (rows from the top) as rectangles (u0, v0, u1, v1), v up"""
    H = len(rows_)
    cells = {(i, H - 1 - r) for r, s in enumerate(rows_) for i, c in enumerate(s) if c == "1"}
    got = []
    while cells:
        i, j = min(cells, key=lambda c: (c[1], c[0]))
        e = i
        while (e, j) in cells:
            e += 1
        t = j
        while all((q, t) in cells for q in range(i, e)):
            t += 1
        for a in range(i, e):
            for b in range(j, t):
                cells.discard((a, b))
        got.append((i, j, e, t))
    return got


FRET_BOXES = runs(FRET)


def fret(W, u0, u1, v, cell=0.1, out_=0.05, mat="trim", seed=0, lost=0.12):
    """a band of stepped frets along a wall, here and there one fallen off"""
    n = max(1, int((u1 - u0) / (8 * cell)))
    off = u0 + ((u1 - u0) - n * 8 * cell) / 2
    for k in range(n):
        if h(seed, k, 5) < lost:
            continue
        for a, b, c, d in FRET_BOXES:
            a, c = (a, c) if k % 2 == 0 else (8 - c, 8 - a)
            W.box(mat, off + (k * 8 + a) * cell, off + (k * 8 + c) * cell, v + b * cell, v + d * cell, -0.01, out_)
    W.box(mat, u0, u1, v - 0.1, v - 0.02, -0.01, out_ + 0.03)
    W.box(mat, u0, u1, v + 6 * cell + 0.02, v + 6 * cell + 0.1, -0.01, out_ + 0.03)


def fret_floor(x0, z0, x1, z1, y, cell, mat="brick", seed=0, lost=0.08):
    """the same inlaid in the ground, along x or z, 15 mm proud"""
    along = abs(x1 - x0) > abs(z1 - z0)
    ln = abs(x1 - x0) if along else abs(z1 - z0)
    n = max(1, int(ln / (8 * cell)))
    c = ln / n / 8
    for k in range(n):
        if h(seed, k, 6) < lost:
            continue
        for a, b, e, d in FRET_BOXES:
            a, e = (k * 8 + a) * c, (k * 8 + e) * c
            if along:
                box(mat, min(x0, x1) + a, y - 0.05, z0 + b * cell, min(x0, x1) + e, y + 0.015, z0 + d * cell, "inlay")
            else:
                box(mat, x0 + b * cell, y - 0.05, min(z0, z1) + a, x0 + d * cell, y + 0.015, min(z0, z1) + e, "inlay")


# signs cut in the old stones: cartouches of our own making, no real script
GLYPHS = [
    ["0111110", "1000001", "1011101", "1010101", "1011101", "1000001", "0111110"],
    ["1111111", "1000001", "1011001", "1001101", "1000001", "1010101", "1111111"],
    ["0111111", "1100000", "1011110", "1010010", "1011010", "1000010", "0111110"],
    ["1111110", "1000011", "1110101", "1010101", "1011101", "1000001", "1111111"],
    ["0011100", "0110110", "1101011", "1010101", "1100011", "0111110", "0010100"],
    ["1101011", "1000001", "0010100", "1011101", "0010100", "1000001", "1101011"],
    ["0111110", "1101011", "1111111", "1000001", "1010101", "1000001", "0111110"],
]
GLYPH_BOXES = [runs(g) for g in GLYPHS]


def glyphs(W, cols, rows_, v, size=0.6, mat="trim", back="stone", seed=0):
    """a panel of cartouches in a frame"""
    pitch = size + 0.1
    hw, H = cols * pitch / 2 + 0.05, rows_ * pitch + 0.1
    W.box(back, -hw - 0.12, hw + 0.12, v - 0.12, v + H + 0.12, -0.02, 0.05)
    for i in range(cols):
        for j in range(rows_):
            if h(seed, i, j) < 0.1:
                continue
            c, u, y = size / 7, -hw + 0.1 + i * pitch, v + 0.1 + j * pitch
            for a, b, d, e in GLYPH_BOXES[int(h(seed, i, j, 1) * len(GLYPHS))]:
                W.box(mat, u + a * c, u + d * c, y + b * c, y + e * c, 0.04, 0.11)


BIG, SMALL = C["BIG"], C["SMALL"]
# their faces were cut for the dead: here they are awake, or asleep, and none cries
CALM = [C["carve"](0.8, 0.115, 0.8, 61 + i, hood=0.0, **kw) for i, kw in enumerate([dict(age=0.2, mouth=0.51), dict(age=0.7, mouth=0.51), dict(age=0.45, mouth=0.51, turn=0.7)])]
MASK = [C["carve"](0.34, 0.05, 0.85, 71 + i, hood=0.0, **kw) for i, kw in enumerate([dict(age=0.3, mouth=0.52), dict(age=0.9, mouth=0.7), dict(age=0.6, mouth=0.52, turn=-0.7)])]
SPOUT = C["carve"](0.55, 0.07, 0.9, 81, age=0.8, mouth=0.95, hood=1.0)
MAT = {"marble": "trim", "hollow": "hollow", "soot": "dark"}


def carved(W, boxes, v, stone="trim"):
    for m, u0, v0, w0, u1, v1, w1 in boxes:
        W.box(stone if m == "marble" else MAT[m], u0, u1, v + v0, v + v1, w0 - 0.01, w1)


def window(W, seed, wide=1.0, tall=1.7, v=0.0):
    a, lit = wide / 2, h(seed, 1) < 0.42
    W.box("lit" if lit else "glass", -a, a, v, v + tall, -0.02, 0.02)
    for s in (-1, 1):
        W.box("trim", s * a, s * (a + 0.16), v, v + tall, -0.02, 0.12)
        if h(seed, 2) < 0.45:
            W.box("timber", s * (a + 0.17), s * (a + 0.17 + a), v, v + tall, -0.01, 0.06)
    W.box("trim", -a - 0.26, a + 0.26, v - 0.16, v, -0.02, 0.2)
    for k, i in enumerate((0.0, 0.2, 0.44)):  # a stepped arch
        W.box("trim", -a - 0.16 + i * a, a + 0.16 - i * a, v + tall + 0.14 * k, v + tall + 0.14 * (k + 1), -0.02, 0.12)
    W.box("iron", -0.02, 0.02, v, v + tall, 0.02, 0.05)
    W.box("iron", -a, a, v + tall * 0.55, v + tall * 0.55 + 0.04, 0.02, 0.05)
    if h(seed, 3) < 0.28:
        W.box("timber", -a, a, v, v + 0.24, 0.12, 0.38)
        for k in range(4):
            u = -a + 0.12 + k * (wide - 0.24) / 3
            W.box("leaf" if k % 2 else "weed", u - 0.12, u + 0.12, v + 0.24, v + 0.38 + 0.2 * h(seed, k, 4), 0.14, 0.38)


def door(W, seed, wide=1.3, tall=2.5):
    a = wide / 2
    W.box("timber", -a, a, 0, tall, -0.02, 0.05)
    for k in range(1, 4):
        W.box("iron", -a + 0.05, a - 0.05, k * tall / 4, k * tall / 4 + 0.07, 0.05, 0.08)
    W.box("iron", a - 0.28, a - 0.18, 1.0, 1.2, 0.08, 0.14)
    for s in (-1, 1):
        W.box("trim", s * a, s * (a + 0.24), 0, tall, -0.02, 0.16)
        W.box("trim", s * (a - 0.02), s * (a + 0.32), tall, tall + 0.14, -0.02, 0.22)
    for k, i in enumerate((0.0, 0.24, 0.5)):
        W.box("trim", -a - 0.24 + i * a, a + 0.24 - i * a, tall + 0.14 + 0.16 * k, tall + 0.3 + 0.16 * k, -0.02, 0.16)
    W.box("trim", -a - 0.3, a + 0.3, -0.02, 0.12, -0.02, 0.45)
    if h(seed, 7) < 0.5:
        lantern(W, a + 0.55, 2.2)


def lantern(W, u, v, lit=True):
    W.box("iron", u - 0.03, u + 0.03, v + 0.4, v + 0.46, -0.02, 0.42)
    W.box("iron", u - 0.11, u + 0.11, v + 0.3, v + 0.36, 0.24, 0.46)
    W.box("lamp", u - 0.08, u + 0.08, v + 0.04, v + 0.3, 0.27, 0.43)
    W.box("iron", u - 0.11, u + 0.11, v - 0.02, v + 0.04, 0.24, 0.46)
    if lit:
        x, z = W.at(u, 0.5)
        light("lamp", x, W.y + v + 0.16, z)


# what the frescoes showed: a sun over stepped hills, a bird, a maize stalk,
# three walkers, a hand with a flame; rows from the top, r b o w (red, blue,
# ochre, white), '.' the bare plaster
FRESCO = [
    ["....oooooo....", "...oowwwwoo...", "...owoooowo...", "...oowwwwoo...", "....oooooo....", "..............", "......rr......", "....rrrrrr....", "..rrrrbbrrrr..", "rrrrbbbbbbrrrr"],
    ["..bb..........", ".bbbb.....bb..", ".bwbbb..bbbb..", "oobbbbbbbbbb..", "...bbbbbbbb...", "....bbrrbbb...", ".....rrrr.....", "......oo......", ".....o..o.....", "..rrrrrrrrrr.."],
    ["......oo......", ".....oooo.....", ".bb..oooo..bb.", ".bbb.oooo.bbb.", "..bbb.oo.bbb..", "...bbbbbbbb...", "....bbbbbb....", "......bb......", "......bb......", "rrrrrrrrrrrrrr"],
    ["..ww...ww..ww.", "..rr...bb..rr.", ".rrrr.bbbb.rrr", ".rwwr.bwwb.rwr", ".rrrr.bbbb.rrr", "..rr...bb..rr.", "..rr...bb..rr.", "..w.w..w.w.w.w", "..............", "oooooooooooooo"],
    ["......r.......", ".....rrr......", ".....ror......", "....rooor.....", ".....ooo......", "..w.w.w.w.....", "..w.w.w.w.w...", "..wwwwwwwww...", "...wwwwwww....", "....wwwww....."],
]


def fresco(W, seed, wide=2.8, tall=2.0, v=1.1):
    pic = FRESCO[int(h(seed, 1) * len(FRESCO))]
    c, r = wide / 14, tall / 10
    W.box("plaster", -wide / 2 - 0.1, wide / 2 + 0.1, v - 0.1, v + tall + 0.1, -0.02, 0.015)
    for m, key in (("fresco-red", "r"), ("fresco-blue", "b"), ("fresco-ochre", "o"), ("marble", "w")):
        # (a fresco of three hundred years: a patch in six has come away)
        rows_ = ["".join("1" if ch == key and h(seed, i // 2, j // 2, 9) > 0.16 else "0" for i, ch in enumerate(s)) for j, s in enumerate(pic)]
        if any("1" in s for s in rows_):
            for a, b, d, e in runs(rows_):
                W.box(m, -wide / 2 + a * c, -wide / 2 + d * c, v + b * r, v + e * r, 0.0, 0.03)
    for s in (-1, 1):
        W.box("fresco-red", s * wide / 2, s * (wide / 2 + 0.1), v - 0.1, v + tall + 0.1, 0, 0.035)
    for q in (v - 0.1, v + tall):
        W.box("fresco-red", -wide / 2, wide / 2, q, q + 0.1, 0, 0.035)


def bills(W, seed, v=1.0):
    W.box("timber", -1.0, 1.0, v, v + 1.4, -0.02, 0.06)
    W.box("timber", -1.12, 1.12, v + 1.4, v + 1.52, -0.02, 0.22)
    for k in range(7):
        u, q, a, b = -0.8 + 1.5 * h(seed, k), v + 0.1 + 0.7 * h(seed, k, 1), 0.12 + 0.1 * h(seed, k, 2), 0.25 + 0.2 * h(seed, k, 3)
        W.box("marble" if h(seed, k, 4) < 0.7 else "fresco-ochre", u - a / 2, u + a, q, q + b, 0.06, 0.066 + 0.004 * k)
        W.box("dark", u, u + a * 0.6, q + b * 0.6, q + b * 0.7, 0.07, 0.076 + 0.004 * k)


def spout(W, v=0.9, basin=True, drop=0.0):
    """a stone face letting water fall from its mouth"""
    W.box("stone", -0.85, 0.85, v - 0.1, v + 2.0, -0.02, 0.06)
    for m, u0, v0, w0, u1, v1, w1 in SPOUT:
        W.box({"marble": "trim", "hollow": "hollow", "soot": "dark"}[m], u0, u1, v + v0, v + v1, w0 + 0.05, w1 + 0.06)
    W.box("water", -0.06, 0.06, -drop if not basin else 0.5, v + 0.55, 0.4, 0.5)
    if basin:
        W.box("stone", -1.0, 1.0, 0, 0.62, 0.85, 1.05)
        for s in (-1, 1):
            W.box("stone", s * 0.8, s * 1.0, 0, 0.62, -0.02, 0.85)
        W.box("stone", -0.8, 0.8, 0, 0.2, -0.02, 0.85)
        W.box("water", -0.8, 0.8, 0.2, 0.5, 0, 0.85)


def niche(W, seed, v=1.2):
    """a saint in a round-headed niche on a corbel"""
    W.box("dark", -0.55, 0.55, v, v + 1.9, -0.02, 0.02)
    for s in (-1, 1):
        W.box("trim", s * 0.55, s * 0.75, v, v + 1.9, -0.02, 0.3)
    for k, i in enumerate((0.0, 0.16, 0.36)):
        W.box("trim", -0.75 + i, 0.75 - i, v + 1.9 + 0.14 * k, v + 2.04 + 0.14 * k, -0.02, 0.3)
    for k in range(3):
        W.box("trim", -0.8 + 0.2 * (2 - k), 0.8 - 0.2 * (2 - k), v - 0.45 + 0.15 * k, v - 0.3 + 0.15 * k, -0.02, 0.2 + 0.12 * k)
    x, z = W.at(0, 0.24)
    kind = ("saint", "shroud", "saint", "royal")[int(h(seed, 1) * 4)]
    figure(kind, x, z, W.y + v, math.atan2(W.nz, W.nx), 0.86, seed)
    for k in range(4):
        u = -0.4 + 0.27 * k
        W.box("limb-wax", u - 0.03, u + 0.03, v, v + 0.08 + 0.12 * h(seed, k), 0.36, 0.42)


def banner(W, seed, v, tall=3.2, wide=1.1):
    m = "cloth" if h(seed, 1) < 0.6 else "fresco-blue"
    W.box("timber", -wide / 2 - 0.12, wide / 2 + 0.12, v, v + 0.07, 0.1, 0.17)
    W.box("iron", -0.03, 0.03, v, v + 0.06, -0.02, 0.12)
    n = 4
    for k in range(n):  # its foot in tatters
        u0, u1 = -wide / 2 + k * wide / n, -wide / 2 + (k + 1) * wide / n
        W.box(m, u0, u1, v - tall * (0.72 + 0.28 * h(seed, k, 2)), v, 0.12, 0.15)
    g = GLYPH_BOXES[int(h(seed, 3) * len(GLYPHS))]
    c = wide * 0.62 / 7
    for a, b, d, e in g:
        W.box("gold", (a - 3.5) * c, (d - 3.5) * c, v - 1.3 + b * c, v - 1.3 + e * c, 0.15, 0.16)


def ivy(W, seed, v, wide, drop):
    x, z = W.at(0, 0)
    Y["vines"]("ivy", x * 1000, z * 1000, (W.y + v) * 1000, W.nx, W.nz, wide * 1000, drop * 1000, seed)


def figure(kind, x, z, y, look, scale=1.0, seed=0, gv=60, wear=0.12, tilt=(0, 0, 0)):
    C["statue"](kind, x, z, y, look, scale, gv=gv, seed=seed, wear=wear, tilt=tilt)


def pedestal(x, z, y, tall=1.2, half=0.6):
    box("trim", x - half - 0.12, y, z - half - 0.12, x + half + 0.12, y + 0.2, z + half + 0.12, "pd")
    box("stone", x - half, y + 0.2, z - half, x + half, y + tall - 0.16, z + half, "pd")
    box("trim", x - half - 0.1, y + tall - 0.16, z - half - 0.1, x + half + 0.1, y + tall, z + half + 0.1, "pd")


def candles(x, z, y, n, wide, seed, lit=False):
    for k in range(n):
        a, r = h(seed, k) * TAU, wide * math.sqrt(h(seed, k, 1))
        px, pz, t = x + math.cos(a) * r, z + math.sin(a) * r, 0.08 + 0.24 * h(seed, k, 2) ** 2
        box("limb-wax", px - 0.03, y, pz - 0.03, px + 0.03, y + t, pz + 0.03, "wick")
        if h(seed, k, 3) < 0.6:
            box("lamp", px - 0.015, y + t, pz - 0.015, px + 0.015, y + t + 0.05, pz + 0.015, "wick")
    if lit:
        light("candle", x, y + 0.5, z)


def crate(x, z, y, s, seed):
    box("timber", x - s, y, z - s, x + s, y + 2 * s * 0.9, z + s, "crate")
    for q in (0.0, 2 * s * 0.9 - 0.08):
        box("iron" if h(seed) < 0.3 else "timber", x - s - 0.02, y + q, z - s - 0.02, x + s + 0.02, y + q + 0.08, z + s + 0.02, "crate")


def barrel(x, z, y, seed):
    for a, b in ((0.3, 0.2), (0.2, 0.3), (0.26, 0.26)):
        box("timber", x - a, y, z - b, x + a, y + 0.85, z + b, "barrel")
    for q in (0.12, 0.66):
        box("iron", x - 0.28, y + q, z - 0.28, x + 0.28, y + q + 0.05, z + 0.28, "barrel")


def bench(W, u=0.0, wide=1.8):
    W.box("trim", u - wide / 2, u + wide / 2, 0.42, 0.54, 0.05, 0.5)
    for s in (-1, 1):
        W.box("stone", u + s * (wide / 2 - 0.3), u + s * (wide / 2 - 0.1), 0, 0.42, 0.1, 0.45)


def planter(x, z, y, seed, half=0.45):
    box("trim", x - half, y, z - half, x + half, y + 0.5, z + half, "planter")
    box("trim", x - half - 0.06, y + 0.42, z - half - 0.06, x + half + 0.06, y + 0.52, z + half + 0.06, "planter")
    for k in range(7):
        a, r = h(seed, k) * TAU, half * 0.8 * math.sqrt(h(seed, k, 1))
        px, pz, t, w = x + math.cos(a) * r, z + math.sin(a) * r, 0.2 + 0.5 * h(seed, k, 2), 0.1 + 0.1 * h(seed, k, 3)
        box(("leaf", "ivy", "weed")[k % 3], px - w, y + 0.5, pz - w, px + w, y + 0.5 + t, pz + w, "planter")


def cart(x, z, y, seed):
    """a hand cart, its shafts down along +x or -x"""
    s = 1 if h(seed) < 0.5 else -1
    box("timber", x - 0.9, y + 0.5, z - 0.5, x + 0.9, y + 0.58, z + 0.5, "cart")
    for q in (-0.5, 0.44):
        box("timber", x - 0.9, y + 0.58, z + q, x + 0.9, y + 0.86, z + q + 0.06, "cart")
        box("timber", x + s * 0.9, y + 0.34, z + q, x + s * 2.0, y + 0.42, z + q + 0.06, "cart")
    for q in (-0.62, 0.54):
        for a, b in ((0.42, 0.2), (0.2, 0.42), (0.34, 0.34)):
            box("timber", x - a, y + 0.42 - b, z + q, x + a, y + 0.42 + b, z + q + 0.08, "cart")
    for k in range(5):
        u, w, t = x - 0.6 + 0.3 * k, 0.14 + 0.08 * h(seed, k), 0.12 + 0.3 * h(seed, k, 1)
        box(("cloth", "roof", "fresco-ochre", "leaf", "plaster")[k], u - w, y + 0.58, z - 0.36, u + w, y + 0.58 + t, z + 0.36, "cart")


def market(x, z, y, seed, along=0):
    """a stall: four posts, a striped awning, a counter with its goods"""
    a, b = (1.5, 1.0) if along == 0 else (1.0, 1.5)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("timber", x + sx * a - 0.05, y, z + sz * b - 0.05, x + sx * a + 0.05, y + (2.7 if sx * (1 if along else 0) + sz * (0 if along else 1) < 0 else 2.3), z + sz * b + 0.05, "stall")
    for k in range(6):
        m = ("cloth", "marble")[k % 2] if h(seed) < 0.5 else ("fresco-blue", "fresco-ochre")[k % 2]
        for q in range(3):
            t = y + 2.7 - 0.16 * q
            if along == 0:
                box(m, x - 1.65 + k * 0.55, t, z - 1.15 + q * 0.77, x - 1.1 + k * 0.55, t + 0.05, z - 0.38 + q * 0.77, "stall")
            else:
                box(m, x - 1.15 + q * 0.77, t, z - 1.65 + k * 0.55, x - 0.38 + q * 0.77, t + 0.05, z - 1.1 + k * 0.55, "stall")
    box("timber", x - a + 0.1, y + 0.8, z - b + 0.1, x + a - 0.1, y + 0.9, z + b - 0.1, "stall")
    box("timber", x - a + 0.2, y, z - b + 0.25, x + a - 0.2, y + 0.8, z + b - 0.25, "stall")
    for i in range(5):
        for j in range(3):
            u, w = -0.8 * a + i * 0.4 * a, -0.6 * b + j * 0.6 * b
            t, r = 0.08 + 0.2 * h(seed, i, j), 0.08 + 0.08 * h(seed, i, j, 1)
            box(("roof", "fresco-ochre", "leaf", "cloth", "plaster", "copper")[int(h(seed, i, 2) * 6)], x + u - r, y + 0.9, z + w - r, x + u + r, y + 0.9 + t, z + w + r, "stall")


def rubble(x, z, y, n, wide, seed, mat="stone"):
    for k in range(n):
        a, r = h(seed, k) * TAU, wide * math.sqrt(h(seed, k, 1))
        s, t = 0.1 + 0.3 * h(seed, k, 2) ** 2, 0.06 + 0.26 * h(seed, k, 3) ** 2
        px, pz = x + math.cos(a) * r, z + math.sin(a) * r
        box(mat, px - s, y - 0.02, pz - s * 0.7, px + s, y + t, pz + s * 0.7, "rubble")


def old_face(x, y):
    """an old head's face as heights, x across (1: the cheek), y up (-1 the
    chin, 0.62 the helmet's rim): (height, in shadow)"""
    g = lambda d, w: np.exp(-(d / w) ** 2)
    x = x / (1 - 0.3 * np.clip(-y - 0.1, 0, 1) ** 1.5)                          # narrower at the jaw
    ax = np.abs(x)
    d = 0.66 * np.sqrt(np.clip(1 - ax ** 2.2, 0, 1)) * np.sqrt(np.clip(1 - np.clip(-y - 0.3, 0, 1) ** 2.2 * 1.6, 0, 1))
    d = d + 0.2 * g(y - 0.47, 0.08) * g(ax - 0.4, 0.34)                         # the brow
    d = d - 0.42 * g(ax - 0.46, 0.25) * g(y - 0.22, 0.17)                       # the sockets
    d = d + 0.36 * g(ax - 0.46, 0.17) * g(y - 0.19, 0.1)                        # the eyes, half shut
    t = np.clip((0.42 - y) / 0.6, 0, 1)
    d = d + np.where((y < 0.42) & (y > -0.22), (0.12 + 0.42 * t) * g(x, 0.13 + 0.2 * t), 0)  # a broad nose
    d = d + 0.14 * g(ax - 0.68, 0.2) * g(y + 0.12, 0.2)                         # the cheeks
    d = d - 0.14 * g(ax - 0.56, 0.12) * g(y + 0.5, 0.25)
    d = d + 0.36 * g(y + 0.42, 0.08) * g(x, 0.4) + 0.34 * g(y + 0.7, 0.09) * g(x, 0.34)     # the lips, turned down
    line = (np.abs(y + 0.56 + 0.16 * ax ** 2) < 0.06) & (ax < 0.5)
    lid = (np.abs(y - 0.13 + 0.08 * ax) < 0.06) & (np.abs(ax - 0.46) < 0.22)
    nostril = (np.abs(y + 0.25) < 0.05) & (np.abs(ax - 0.18) < 0.1)
    under = (np.abs(y - 0.35) < 0.06) & (np.abs(ax - 0.46) < 0.28)
    dark = line | lid | nostril | under
    return np.where(dark, d - 0.16, d), dark


def great_head(x, z, y, look, half=1.3, sunk=0.5, seed=1, cell=0.1):
    """one of the old people's heads, a helmet on it, cut from one boulder and
    sunk in the ground: broad, heavy-lidded, looking straight ahead"""
    n = int(half * 1.5 / cell)
    fx, fz = math.cos(look), math.sin(look)
    c = (np.arange(-n, n) + 0.5) * cell / half
    U, Y0, Z0 = np.meshgrid(c, c, c, indexing="ij")
    lean = -0.24  # tipped back as it sank: the face takes the sky's light
    V, W = Y0 * math.cos(lean) + Z0 * math.sin(lean), Z0 * math.cos(lean) - Y0 * math.sin(lean)
    f, dark = old_face(U, V)
    face = 0.42 + 0.78 * f
    rough = 0.05 * np.vectorize(lambda a, b, e: h(int(a // 3), int(b // 3), int(e // 3), seed))(*np.meshgrid(*[np.arange(2 * n)] * 3, indexing="ij"))
    back = (np.abs(U) / 0.98) ** 2.6 + (np.abs(V) / 1.12) ** 2.6 + (np.abs(W) / 0.95) ** 2.6 < 1 - rough
    skull = back & (W < 0.4) | (np.abs(U) < 0.96) & (V > -1.0) & (V < 0.7) & (W >= 0) & (W < face) & (f > 0.05)
    cap = (V > 0.6) & ((np.abs(U) / 1.08) ** 2.6 + (np.abs(V) / 1.24) ** 2.6 + (np.abs(W) / 1.02) ** 2.6 < 1 - rough)
    rim = (V > 0.56) & (V < 0.76) & ((np.abs(U) / 1.1) ** 3 + (np.abs(W) / 1.06) ** 3 < 1)
    flap = (np.abs(np.abs(U) - 1.0) < 0.1) & (V < 0.6) & (V > -0.45) & (np.abs(W) < 0.32)   # the helmet's flaps over the ears
    stud = (np.abs(np.abs(U) - 1.1) < 0.12) & ((V - 0.05) ** 2 + W ** 2 < 0.045)
    knots = rim & (np.floor((np.arctan2(W, U) + 9) * 5) % 2 == 0)
    solid = skull | cap | rim | flap | stud
    shade = (dark & (W > face - 3.2 * cell / half) & skull & (V < 0.56)) | (knots & (V > 0.62) & (V < 0.7))
    cells = {"oldstone": set(), "hollow": set()}
    for i, j, k in np.argwhere(solid & (Y0 > sunk - 1.0 - cell)):
        u, w = (i - n + 0.5) * cell, (k - n + 0.5) * cell
        px, pz = x + fx * w - fz * u, z + fz * w + fx * u
        cells["hollow" if shade[i, j, k] else "oldstone"].add((math.floor(px / cell + 1e-6), int(j), math.floor(pz / cell + 1e-6)))
    cells["oldstone"] -= cells["hollow"]
    for m in cells:
        for b in S["merge"](cells[m]):
            b = [float(t) for t in b]
            lift = y - (sunk - 1.0) * half - n * cell
            box(m, b[0] * cell, lift + b[1] * cell, b[2] * cell, b[3] * cell, lift + b[4] * cell, b[5] * cell, "old-head")


def railing(x0, z0, x1, z1, y, ruin=0.3, seed=0):
    f, ln = Y["straight"](x0 * 1000, z0 * 1000, x1 * 1000, z1 * 1000, y * 1000)
    Y["railing"]("rail", f, ln, ruin, seed)


def tuft(x, z, y, seed, big=1.0):
    """a clump of weed: short leaning blades round one or two tall ones"""
    mat = "weed" if h(seed, 1) < 0.7 else "ivy"
    for b in range(3 + int(h(seed, 2) * 3)):
        a, d = h(seed, b, 3) * TAU, (0.03 + 0.13 * h(seed, b, 4)) * big
        w = 0.02 if b < 2 else 0.04
        ht = (0.2 + 0.14 * h(seed, b, 5) if b < 1 else 0.05 + 0.11 * h(seed, b, 5)) * big
        px, pz = x + math.cos(a) * d, z + math.sin(a) * d
        box(mat, px - w, y, pz - w, px + w, y + ht, pz + w, "weed")


# ---------------------------------------------------------------- dressing a region's walls
def dress(R, plan, name, keep=lambda x, z: True, seed=0):
    """plan: [(piece, how many at most, metres apart, wide, tall, lift, air, draw)]"""
    done = {}
    for piece, most, apart, wide, tall, lift, air, draw in plan:
        cands = [c for c in R.blank(wide, tall, lift, open_=air) if keep(c[0], c[1])]
        cands.sort(key=lambda c: h(c[0], c[1], seed, len(piece), 3))
        put = []
        for x, z, nx, nz in cands:
            if len(put) >= most:
                break
            if any((x - a) ** 2 + (z - b) ** 2 < apart * apart for a, b in put):
                continue
            lo, hi = R.y + lift, R.y + lift + tall
            f = R.face(x, z, nx, nz, wide, lo, hi)
            if f is None:
                continue
            W = Wall(f[0], f[1], nx, nz, lo, piece)
            r = W.rect(-wide / 2, wide / 2, 0, tall, -0.3, air * 0.7)
            if R.taken[R.span(r)].any():
                continue
            s = int(h(f[0], f[1], lift, 11) * 100000)
            draw(W, s)
            FOUND.append(f"{name.replace(' ', '-')} {piece} {W.x:.1f} {lo:.1f} {W.z:.1f} {nx} {nz}")
            R.take(r, 0.15)
            put.append((x, z))
        done[piece] = done.get(piece, 0) + len(put)
    print(f"  {name}: " + ", ".join(f"{v} {k}" for k, v in done.items()), file=sys.stderr)


def weeds(R, chance, seed, keep=lambda x, z: True, most=2600):
    """weeds where the ground meets a wall, or in the open along a joint"""
    U, g = R.U, R.g
    solid = (g[:, 2, :] > 0)  # (0.4 to 0.6 m up)
    air = (g[:, 1:6, :] == 0).all(1) & ~R.taken[:, 1:6, :].any(1)
    foot = np.zeros_like(solid)
    for s, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
        foot |= np.roll(solid, s, ax)
    n = 0
    spots = [tuple(q) for q in np.argwhere(foot & air)]
    spots.sort(key=lambda q: h(q[0], q[1], seed))
    for i, j in spots:
        x, z = R.o[0] + (i + 0.5) * U, R.o[2] + (j + 0.5) * U
        thick = Y["drift"](x * 1000, z * 1000, 6000, seed)
        if not keep(x, z) or h(i, j, seed, 1) > chance * max(0, thick - 0.25) * 2.4:
            continue
        y = R.floor(x, z, 1.2)
        if y is None or y < R.y - 0.3:
            continue
        tuft(x, z, y, i * 7919 + j, 0.9 + 0.7 * thick)
        n += 1
        if n >= most:
            break
    print(f"  weeds {n}", file=sys.stderr)


head_out = len(out)
FOUND = []

# ---------------------------------------------------------------- where nothing may stand
LANES = [  # the townsfolk's walks and the ways through, metres
    (-3.6, 224.6, 3.6, 229.8),  # the Hall's two flights down from its portico
    (-13, 197.2, 13, 200.6), (-13, 213.6, 13, 216.2), (-13.4, 197, -10.6, 216), (10.6, 197, 13.4, 216),
    (-46, 189.6, 46, 193.4), (-3.6, 120, 3.6, 200),
    (-5, -80, 5, 99), (-5, -210, 5, -98),
]
ROOMS = [(-38.8, 196.2, -16.4, 214.9), (-27.6, 207.7, -16.4, 222.1), (-33.9, 214.4, -27.5, 222.1), (16.6, 196.3, 31.5, 203.1), (23.7, 203, 31.5, 208.2), (31.6, 199.6, 38.6, 208.3), (29.4, 208.2, 38.6, 220), (4.9, 148.3, 21.1, 166.6), (-166.4, -238, -142.4, -214.8), (-15.6, 229.6, 15.6, 246.2)]
for r in ROOMS:  # indoors, and a stride before each door
    LANES.append((r[0] - 0.2, r[1] - 0.2, r[2] + 0.2, r[3] + 0.2))
off_lanes = lambda x, z, r=0.0: not any(a - r < x < c + r and b - r < z < d + r for a, b, c, d in LANES)
outdoors = lambda x, z: not any(a < x < c and b < z < d for a, b, c, d in ROOMS)

count0 = len(out)


def tell(what):
    global count0
    print(f"{what}: {len(out) - count0} lines", file=sys.stderr)
    count0 = len(out)


# ================================================================ Hall Square, the quay, the bridge
HUB = Region(-50, 50, 150, 262, 0.0)
FX, FZ = 0.0, 208.0
q = 7.4
for (x0, z0, x1, z1, k) in ((-q, FZ - q, q, FZ - q, 1), (-q, FZ + q - 0.72, q, FZ + q - 0.72, 2)):
    fret_floor(x0, z0, x1, z1, 0.16, 0.12, "fresco-red", k)
for (x0, k) in ((-q, 3), (q - 0.72, 4)):
    fret_floor(x0, FZ - q + 0.8, x0, FZ + q - 0.8, 0.16, 0.12, "fresco-red", k)
for e in (-q - 0.16, q + 0.04):
    box("fresco-blue", -q - 0.16, 0.1, FZ + e, q + 0.16, 0.175, FZ + e + 0.12, "inlay")
    box("fresco-blue", e, 0.1, FZ - q, e + 0.12, 0.175, FZ + q, "inlay")
# planters at the fountain's corners, a guard either end of the Hall's steps
for sx in (-1, 1):
    for sz in (-1, 1):
        planter(sx * 6.6, FZ + sz * 6.2, 0.0, 10 + sx + 3 * sz)
        HUB.take((sx * 6.6 - 0.6, 0, FZ + sz * 6.2 - 0.6, sx * 6.6 + 0.6, 1.5, FZ + sz * 6.2 + 0.6))
    pedestal(sx * 14.9, 214.9, 0.0, 1.1, 0.5)
    figure("man", sx * 14.9, 214.9, 1.1, -math.pi / 2, 1.12, seed=5 + sx)
    HUB.take((sx * 14.9 - 0.8, 0, 214, sx * 14.9 + 0.8, 4, 215.7))
    candles(sx * 14.9, 213.9, 0.0, 9, 0.35, 20 + sx)

# the canal: faces under the quays, poles in the water, the south bank's railing
for k, x in enumerate((-41, -30.5, -19, -9, 10, 20.5, 31)):
    for z, nz in ((183.0, -1), (167.0, 1)):
        if (k + (nz > 0)) % 2:
            continue
        d = HUB.ray(x, -1.0, z + nz * 1.0, 0, -nz, 2.4)
        if d is None:
            continue
        W = Wall(x, z + nz * 1.0 - nz * d, 0, nz, -1.55, "spout")
        spout(W, v=0.12, basin=False, drop=0.2)
for k, x in enumerate((-46, -38.5, -24, -13.5, 14.5, 23.5, 33.5, 45)):
    z = 181.2 if k % 2 else 168.9
    lean = 0.0
    for t in range(7):
        box("fresco-red" if t % 2 else "marble", x - 0.09, -4.0 if t == 0 else -1.4 + 0.5 * t, z - 0.09, x + 0.09, -0.9 + 0.5 * t, z + 0.09, "pole")
    box("gold", x - 0.13, 2.1, z - 0.13, x + 0.13, 2.3, z + 0.13, "pole")
for a, b in ((-41.5, -29.8), (-28, -5.6), (5.6, 41)):
    f = HUB.floor(a + 2, 166.75, 1.0)
    railing(a, 166.62, b, 166.62, f if f is not None else 0.0, 0.25, int(a * 7) % 97 + 300)

wall_plan = [
    ("spout", 3, 24, 2.2, 3.2, 0.0, 1.6, lambda W, s: spout(W)),
    ("niche", 6, 13, 1.8, 3.4, 0.8, 2.4, lambda W, s: niche(W, s, 0.5)),
    ("fresco", 8, 11, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("glyphs", 8, 9, 1.8, 2.4, 0.8, 0.8, lambda W, s: glyphs(W, 2, 3, 0.15, seed=s)),
    ("bills", 4, 16, 2.4, 1.8, 0.8, 1.0, lambda W, s: bills(W, s, 0.1)),
    ("great-face", 10, 12, 2.4, 3.0, 5.0, 0.8, lambda W, s: carved(W, CALM[s % 3], 0.2)),
    ("face", 26, 6, 1.0, 1.2, 4.0, 0.6, lambda W, s: carved(W, MASK[s % 3], 0.05)),
    ("fret", 30, 5, 5.0, 1.0, 3.6, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s)),
    ("fret", 30, 5, 5.0, 1.0, 8.4, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s)),
    ("window", 40, 3.2, 2.4, 2.6, 5.4, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("banner", 6, 14, 1.6, 3.8, 5.6, 0.6, lambda W, s: banner(W, s, 3.6)),
    ("ivy", 26, 5, 2.4, 6.0, 3.0, 0.8, lambda W, s: ivy(W, s, 6.0, 2.2, 5.5)),
    ("ivy", 14, 6, 2.0, 3.0, 0.4, 0.8, lambda W, s: ivy(W, s, 3.0, 1.8, 2.8)),
]
dress(HUB, wall_plan, "the quarter", outdoors, 1)
bench_plan = [
    ("bench", 9, 7, 2.2, 1.0, 0.0, 2.2, lambda W, s: bench(W)),
    ("goods", 12, 6, 2.0, 1.4, 0.0, 2.8, lambda W, s: goods(W, s)),
]


def goods(W, s):
    """what has been set down against a wall"""
    k = int(h(s, 1) * 4)
    a, b, c = W.at(-0.55, 0.5), W.at(0.25, 0.45), W.at(0.75, 0.6)
    if k == 0:
        crate(*a, W.y, 0.38, s), crate(*b, W.y, 0.28, s + 1)
        crate(a[0], a[1], W.y + 0.68, 0.26, s + 2)
    elif k == 1:
        barrel(*a, W.y, s), barrel(*b, W.y, s), barrel(*c, W.y, s)
    elif k == 2:
        planter(*a, W.y, s), planter(*c, W.y, s + 1, 0.34)
    else:
        barrel(*a, W.y, s), crate(*c, W.y, 0.34, s)


not_lane = lambda x, z: off_lanes(x, z, 1.0) and outdoors(x, z)
dress(HUB, bench_plan, "the quarter's ground", not_lane, 2)
weeds(HUB, 0.4, 3, lambda x, z: off_lanes(x, z) and not 167 < z < 183, 800)
tell("the canal quarter")

# ================================================================ the Tower Road and the stair
ROAD = Region(-46, 46, 100, 152.4, 0.0)
for sx in (-1, 1):
    fret_floor(sx * 4.6 - 0.36, 123.4, sx * 4.6 - 0.36, 151, 0.05, 0.12, "fresco-red", 30 + sx)
    for e in (-0.52, 0.4):
        box("fresco-blue", sx * 4.6 + e, 0, 123.2, sx * 4.6 + e + 0.12, 0.065, 151.2, "inlay")
    for k, z in enumerate((147, 137, 127)):  # what people leave the old kings
        candles(sx * 7.6, z - 0.9 if k == 0 else z + 1.4, ROAD.floor(sx * 7.6, z - 0.9 if k == 0 else z + 1.4, 1.5), 12, 0.32, 40 + k + 7 * sx, lit=k == 1)
        for j in range(4):
            t = z + 2.2 + 0.28 * j
            y = ROAD.floor(sx * 7.7, t, 1.5)
            box(("leaf", "fresco-ochre", "weed", "cloth")[(j + k) % 4], sx * 7.7 - 0.1, y, t - 0.1, sx * 7.7 + 0.1, y + 0.12 + 0.1 * h(k, j, sx), t + 0.1, "gift")
great_head(-21.5, 137.5, 0.0, 0.0, 1.7, 0.3, 1)
great_head(17.5, 131.0, 0.0, math.pi * 1.0, 1.4, 0.55, 2)
for x, z, r in ((-21.5, 137.5, 2.1), (17.5, 131, 1.8)):
    ROAD.take((x - r, 0, z - r, x + r, 4, z + r))
    rubble(x, z, 0.0, 16, r + 1.2, int(x))
    for k in range(26):
        a = h(int(x), k) * TAU
        tuft(x + math.cos(a) * (r + 0.6 * h(k, 1)), z + math.sin(a) * (r + 0.6 * h(k, 2)), 0.0, k + int(x) * 31, 1.6)
candles(-19.4, 137.5, 0.0, 14, 0.5, 71, lit=True)
for x, z, k in ((-15.5, 146.5, "headless"), (-16, 127.5, "shroud"), (16.5, 136.8, "saint"), (-27, 146, "royal"), (-28.5, 126.5, "angel")):
    if ROAD.floor(x, z, 0.6) is not None and not ROAD.g[ROAD.span((x - 0.8, 0.4, z - 0.8, x + 0.8, 3, z + 0.8))].any():
        pedestal(x, z, 0.0, 1.0, 0.55)
        figure(k, x, z, 1.0, 0.0 if x < 0 else math.pi, 1.15, seed=int(x * 3))
        ROAD.take((x - 0.8, 0, z - 0.8, x + 0.8, 4, z + 0.8))
road_plan = [
    ("glyphs", 14, 4, 2.6, 2.6, 0.6, 0.8, lambda W, s: glyphs(W, 3, 3, 0.2, seed=s)),
    ("niche", 4, 12, 1.8, 3.4, 0.8, 2.4, lambda W, s: niche(W, s, 0.5)),
    ("spout", 2, 24, 2.2, 3.2, 0.0, 1.6, lambda W, s: spout(W)),
    ("great-face", 10, 9, 2.4, 3.0, 9.0, 0.8, lambda W, s: carved(W, BIG[s % 6] if s % 5 == 0 else CALM[s % 3], 0.2)),
    ("great-face", 8, 11, 2.4, 3.0, 4.4, 0.8, lambda W, s: carved(W, CALM[s % 3], 0.2)),
    ("fret", 26, 5, 5.0, 1.0, 7.2, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s)),
    ("fret", 20, 5, 5.0, 1.0, 13.4, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, cell=0.12, seed=s)),
    ("fresco", 5, 14, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("banner", 6, 12, 1.6, 5.0, 12.0, 0.6, lambda W, s: banner(W, s, 4.8, 4.4, 1.4)),
    ("window", 30, 3.4, 2.4, 2.6, 5.4, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("ivy", 24, 5, 2.4, 8.0, 2.4, 0.8, lambda W, s: ivy(W, s, 8.0, 2.2, 7.5)),
]
dress(ROAD, road_plan, "the road", lambda x, z: True, 4)
weeds(ROAD, 0.7, 5, off_lanes, 600)
tell("the Tower Road")

# ================================================================ the portal's passages, the avenue, floor 1
F1 = 8.4
IN = Region(-62, 62, -99, 99, F1, 24)
for sx in (-1, 1):
    for z in range(-74, 57, 4):  # the avenue's piers: bases, capitals, faces
        x = sx * 7.5
        if IN.g[IN.span((x - 0.4, F1 + 2, z - 0.4, x + 0.4, F1 + 4, z + 0.4))].min() != 1:
            continue
        box("trim", x - 0.66, F1, z - 0.66, x + 0.66, F1 + 0.34, z + 0.66, "pier")
        box("trim", x - 0.58, F1 + 0.34, z - 0.58, x + 0.58, F1 + 0.6, z + 0.58, "pier")
        for t, g in ((7.7, 0.58), (8.05, 0.7), (8.45, 0.84)):
            box("trim", x - g, F1 + t, z - g, x + g, F1 + t + 0.3, z + g, "pier")
        W = Wall(x - sx * 0.5, z, -sx, 0, F1, "pier")
        k = (z + 74) // 4
        if k % 2 == 0:
            carved(W, MASK[(k // 2 + (sx > 0)) % 3], 5.6)
        else:
            for a, b, d, e in GLYPH_BOXES[k % len(GLYPHS)]:
                W.box("trim", (a - 3.5) * 0.11, (d - 3.5) * 0.11, 5.9 + b * 0.11, 5.9 + e * 0.11, -0.01, 0.07)
        for a, b, d, e in FRET_BOXES:  # a fret round the foot of the shaft
            W.box("trim", (a - 4) * 0.11, (d - 4) * 0.11, 1.0 + b * 0.09, 1.0 + e * 0.09, -0.01, 0.05)
        if z + 4 < 57 and k % 3 == 1:  # between this one and the next: somebody in stone
            px = sx * 8.0
            if not IN.g[IN.span((px - 0.7, F1 + 0.6, z + 1.2, px + 0.7, F1 + 3, z + 2.8))].any():
                pedestal(px, z + 2, F1, 0.9, 0.5)
                figure(("royal", "saint", "man", "shroud", "nude", "angel")[(k + 2 * (sx > 0)) % 6], px, z + 2, F1 + 0.9, math.pi if sx > 0 else 0.0, 1.12, seed=k * 3 + sx)
                IN.take((px - 0.7, F1, z + 1.2, px + 0.7, F1 + 4, z + 2.8))
        if z + 4 < 57 and k % 3 == 2:  # and here a lantern on a chain, here a banner
            W2 = Wall(sx * 7.5, z + 2, -sx, 0, F1, "avenue")
            if k % 2:
                banner(W2, k * 5 + sx, 8.9, 4.6, 1.5)
            else:
                box("iron", W2.x - 0.02, F1 + 5.2, z + 1.98, W2.x + 0.02, F1 + 9, z + 2.02, "chain")
                box("lamp", W2.x - 0.14, F1 + 4.8, z + 1.86, W2.x + 0.14, F1 + 5.16, z + 2.14, "chain")
                for q in (4.72, 5.16):
                    box("iron", W2.x - 0.19, F1 + q, z + 1.81, W2.x + 0.19, F1 + q + 0.07, z + 2.19, "chain")
                light("lamp", W2.x, F1 + 4.9, z + 2)
        IN.take((x - 1.0, F1, z - 1.0, x + 1.0, F1 + 9, z + 1.0))
# the two passages through the keep's wall: the dead of the house lined up
for z, k in ((82, 0), (88, 1), (94, 2), (-84, 3), (-90, 4), (-96, 5)):
    for sx in (-1, 1):
        kind = ("royal", "shroud", "royal", "man", "headless", "man")[k]
        pedestal(sx * 6.5, z + 1.6, F1, 0.8, 0.5)
        figure(kind, sx * 6.5, z + 1.6, F1 + 0.8, math.pi if sx > 0 else 0.0, 1.25, seed=90 + k * 2 + sx)
        IN.take((sx * 6.5 - 0.7, F1, z + 0.8, sx * 6.5 + 0.7, F1 + 4, z + 2.4))
        candles(sx * 5.7, z + 1.6, F1, 6, 0.25, 90 + k * 5 + sx)
# east of the avenue: a court round the greatest of the old heads
hx, hz = 20.5, 0.0
for k in range(3):
    r = 4.2 - 0.8 * k
    box("stone", hx - r, F1 + 0.2 * k, hz - r, hx + r, F1 + 0.2 * (k + 1), hz + r, "dais")
great_head(hx + 0.3, hz, F1 + 0.6, math.pi, 2.1, 0.1, 3)
candles(hx - 2.7, hz, F1 + 0.6 - 0.2, 26, 0.7, 120, lit=True)
for sz in (-1, 1):
    candles(hx - 1.6, hz + sz * 2.9, F1 + 0.4, 9, 0.35, 121 + sz)
    planter(hx - 3.4, hz + sz * 6.2, F1, 130 + sz, 0.7)
    planter(hx + 4.4, hz + sz * 6.2, F1, 132 + sz, 0.7)
    figure("shroud", hx - 4.9, hz + sz * 2.2, F1, math.atan2(-sz * 2.2, 5), 1.0, seed=140 + sz)
for a, b, c, d in ((hx - 4.9, hz - 6.9, hx + 6, hz - 6.9), (hx - 4.9, hz + 6.9, hx + 6, hz + 6.9)):
    railing(a, b, c, d, F1, 0.35, int(b * 9) % 71 + 400)
IN.take((hx - 6, F1, hz - 7.4, hx + 6.5, F1 + 5, hz + 7.4))
# west of it: a market
for k, (x, z, al) in enumerate(((-13.5, 9, 1), (-13.5, 2, 1), (-13.5, -6, 1), (-21, 12, 0), (-21, 3, 0), (-21, -7, 0), (-28, 7, 1), (-28, -3, 1), (13.5, 24, 1), (13.5, 33, 1))):
    if not IN.g[IN.span((x - 1.7, F1 + 0.4, z - 1.7, x + 1.7, F1 + 3, z + 1.7))].any() and not IN.taken[IN.span((x - 1.7, F1, z - 1.7, x + 1.7, F1 + 3, z + 1.7))].any():
        market(x, z, F1, 150 + k, al)
        IN.take((x - 1.8, F1, z - 1.8, x + 1.8, F1 + 3, z + 1.8))
cart(-17.4, -1.5, F1, 160), cart(-24.6, 0.4, F1, 161), cart(12.5, 42, F1, 162)
for x, z in ((-17.4, -1.5), (-24.6, 0.4), (12.5, 42)):
    IN.take((x - 2.2, F1, z - 0.8, x + 2.2, F1 + 1, z + 0.8))
for k, (x, z) in enumerate(((-17.5, 7), (-24.6, 6), (-17, -10), (17.5, 27), (-31, 2))):
    crate(x, z, F1, 0.36, k), barrel(x + 0.8, z + 0.3, F1, k), crate(x + 0.1, z + 0.8, F1, 0.26, k)
    IN.take((x - 0.6, F1, z - 0.6, x + 1.3, F1 + 1.4, z + 1.2))
in_plan = [
    ("spout", 3, 30, 2.2, 3.2, 0.0, 1.6, lambda W, s: spout(W)),
    ("door", 46, 6, 2.4, 3.4, 0.0, 2.0, lambda W, s: door(W, s)),
    ("niche", 8, 14, 1.8, 3.4, 0.8, 2.4, lambda W, s: niche(W, s, 0.5)),
    ("fresco", 10, 11, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("glyphs", 12, 10, 2.6, 2.6, 0.6, 0.8, lambda W, s: glyphs(W, 3, 3, 0.2, seed=s)),
    ("bills", 5, 18, 2.4, 1.8, 0.8, 1.0, lambda W, s: bills(W, s, 0.1)),
    ("great-face", 14, 11, 2.4, 3.0, 8.8, 0.8, lambda W, s: carved(W, CALM[s % 3], 0.2)),
    ("great-face", 6, 9, 2.4, 3.0, 5.0, 0.8, lambda W, s: carved(W, BIG[s % 6], 0.2)),
    ("window", 60, 3.0, 2.2, 2.6, 4.6, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("window", 60, 3.0, 2.2, 2.6, 8.4, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("window", 50, 3.2, 2.2, 2.6, 12.2, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("fret", 34, 5, 5.0, 1.0, 3.5, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s)),
    ("fret", 14, 5, 5.0, 1.0, 11.0, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, cell=0.12, seed=s)),
    ("banner", 10, 12, 1.6, 4.0, 5.0, 0.6, lambda W, s: banner(W, s, 3.8)),
    ("ivy", 30, 5, 2.4, 8.0, 2.4, 0.8, lambda W, s: ivy(W, s, 8.0, 2.2, 7.0)),
    ("bench", 12, 9, 2.2, 1.0, 0.0, 2.2, lambda W, s: bench(W)),
    ("goods", 22, 6, 2.0, 1.4, 0.0, 2.8, lambda W, s: goods(W, s)),
]
for x, z in ((-41.5, 17.6), (39.5, 4.6), (-38, 4.6)):  # lanes a niche would stop up
    IN.take((x - 2.5, F1, z - 0.6, x + 2.5, F1 + 3, z + 0.6))
dress(IN, in_plan, "the ground-floor city", lambda x, z: x * x + z * z < 62 ** 2 or abs(x) < 9, 6)
weeds(IN, 0.4, 7, lambda x, z: off_lanes(x, z), 600)
tell("the ground-floor city")

# ================================================================ the way to the Pit
SOUTH = Region(-64, 64, -212, -98, 0.0)
CHAMPS = [(-7.6, -127.5), (7.6, -127.5), (-7.6, -133.5), (7.6, -133.5), (-7.8, -154), (7.8, -154), (-7.8, -161), (7.8, -161), (-7.8, -190.5), (7.8, -190.5), (-7.8, -196.5), (7.8, -196.5)]
for k, (x, z) in enumerate(CHAMPS):  # those who won there, and what the crowd did to them after
    if SOUTH.g[SOUTH.span((x - 0.8, 0.4, z - 0.8, x + 0.8, 4, z + 0.8))].any():
        continue
    pedestal(x, z, 0.0, 1.4, 0.6)
    W = Wall(x - math.copysign(0.6, x), z, -math.copysign(1, x), 0, 0.0, "pd")
    for i in range(1 + k % 3):  # a mark for each bout
        for a, b, d, e in GLYPH_BOXES[(k + i) % len(GLYPHS)]:
            W.box("trim", (a - 3.5) * 0.05 + (i - 1 + 0.5) * 0.36, (d - 3.5) * 0.05 + (i - 1 + 0.5) * 0.36, 0.55 + b * 0.05, 0.55 + e * 0.05, -0.01, 0.05)
    kind = ("man", "headless", "man", "nude", "skeleton", "man")[k % 6]
    if k in (5, 8):  # thrown down
        rubble(x, z, 1.4, 5, 0.5, 200 + k, "statue")
        rubble(x - math.copysign(1.5, x), z + 0.6, 0.0, 9, 0.9, 210 + k, "statue")
    else:
        figure(kind, x, z, 1.4, 0.0 if x < 0 else math.pi, 1.3, seed=200 + k, wear=0.24)
    candles(x - math.copysign(0.95, x), z + 0.4, 0.0, 5 + k % 4, 0.22, 220 + k)
    SOUTH.take((x - 0.9, 0, z - 0.9, x + 0.9, 5, z + 0.9))
for z, s in ((-165.7, 1), (-185.6, 2)):  # the moat's rusted railings
    for a, b in ((-46, -4.6), (4.6, 46)):
        railing(a, z, b, z, 0.05, 0.5, s * 50 + int(a))
for sx in (-1, 1):  # lamps on the bridge's corners
    for z in (-165.2, -185.8):
        x = sx * 3.8
        box("iron", x - 0.06, 1.1, z - 0.06, x + 0.06, 3.0, z + 0.06, "post")
        box("lamp", x - 0.13, 3.0, z - 0.13, x + 0.13, 3.36, z + 0.13, "post")
        box("iron", x - 0.18, 3.36, z - 0.18, x + 0.18, 3.44, z + 0.18, "post")
        light("lamp", x, 3.2, z)
    # the street's mouth: a mast each side with the Pit's colours, skulls on its foot
    for z in (-139.2, -201.5):
        x = sx * 5.6
        box("timber", x - 0.09, 0, z - 0.09, x + 0.09, 7.4, z + 0.09, "mast")
        W = Wall(x - sx * 0.05, z, 0, 1, 0, "mast")
        banner(W, int(z) * 3 + sx, 7.0, 4.4, 1.2)
        C["skulls"](C["Out"](), x, z, 0.02, 7, 0.5, int(z) + sx)
# the rim: faces on the broken arcade's piers, turned to whoever comes
for i in range(13):
    x = -48 + i * 8
    tall = 6.5 if (i * 7) % 5 else 2.0 + (i % 3)
    W = Wall(x, -210.4, 0, 1, 0.0, "rim")
    if tall > 6:
        carved(W, (BIG if i % 2 else CALM)[i % 3], 2.9, "stone")
        ivy(Wall(x + 0.8, -211.2, 1, 0, 0), 300 + i, 5.6, 1.4, 4.6)
    else:
        rubble(x, -209.6, 0.0, 12, 1.4, 310 + i)
        ivy(W, 320 + i, tall, 1.4, tall - 0.3)
    W.box("trim", -0.95, 0.95, 0, 0.4, -0.02, 0.16)
    if tall > 6:
        W.box("trim", -0.95, 0.95, 6.1, 6.5, -0.02, 0.2)
candles(3.0, -207.4, 0.0, 22, 0.6, 330, lit=True), candles(-2.8, -207.6, 0.0, 12, 0.5, 331)
C["skulls"](C["Out"](), 3.4, -207.9, 0.0, 9, 0.6, 332)
south_plan = [
    ("door", 26, 7, 2.4, 3.4, 0.0, 2.0, lambda W, s: door(W, s)),
    ("niche", 5, 16, 1.8, 3.4, 0.8, 2.4, lambda W, s: niche(W, s, 0.5)),
    ("bills", 8, 9, 2.4, 1.8, 0.8, 1.0, lambda W, s: bills(W, s, 0.1)),
    ("fresco", 10, 10, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("glyphs", 8, 10, 1.8, 2.4, 0.8, 0.8, lambda W, s: glyphs(W, 2, 3, 0.15, seed=s)),
    ("great-face", 8, 12, 2.4, 3.0, 8.4, 0.8, lambda W, s: carved(W, (BIG + CALM)[s % 9], 0.2)),
    ("window", 60, 3.0, 2.2, 2.6, 4.6, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("window", 44, 3.0, 2.2, 2.6, 8.4, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("fret", 24, 5, 5.0, 1.0, 3.5, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s, lost=0.3)),
    ("banner", 6, 12, 1.6, 4.0, 5.0, 0.6, lambda W, s: banner(W, s, 3.8)),
    ("ivy", 36, 4, 2.4, 7.0, 1.0, 0.8, lambda W, s: ivy(W, s, 7.0, 2.2, 6.4)),
    ("goods", 14, 7, 2.0, 1.4, 0.0, 2.8, lambda W, s: goods(W, s)),
]
for sx in (-1, 1):  # the South Gate's stair, its cheeks carved
    W = Wall(sx * 8.6, -116.0, -sx, 0, 0.0, "gate")
    glyphs(W, 3, 2, 4.4, seed=80 + sx)
    fret(W, -1.8, 1.8, 6.4, seed=82 + sx)
    W = Wall(sx * 8.2, -104.0, -sx, 0, 0.0, "gate")
    banner(W, 84 + sx, 15.0, 4.6, 1.5)
dress(SOUTH, south_plan, "the way to the Pit", lambda x, z: abs(x) < 50, 8)
weeds(SOUTH, 0.9, 9, off_lanes, 750)
tell("the way to the Pit")

# ================================================================ the North Gate's street, the Gallery's
gx, _, gz = anchors["gate-north"]
NORTH = Region(gx - 34, gx + 34, gz - 40, gz + 16, 0.0)
# the gate itself, as whoever goes out sees it: a carved surround, the kings'
# faces over it, an old head either side of the way
for sx, zf in ((-1, 473.6), (1, 474.8)):
    G = Wall(gx + sx * 4.75, zf, 0, -1, 0.0, "gate")
    G.box("trim", -0.55, 0.55, 0, 0.6, -0.02, 0.4)
    G.box("trim", -0.4, 0.4, 0.6, 8.6, -0.02, 0.24)
    G.box("trim", -0.6, 0.6, 8.6, 9.2, -0.02, 0.42)
    for j in range(8):
        for a, b, d, e in GLYPH_BOXES[(j * 3 + (sx > 0)) % len(GLYPHS)]:
            G.box("trim", (a - 3.5) * 0.09, (d - 3.5) * 0.09, 1.0 + 0.93 * j + b * 0.09, 1.0 + 0.93 * j + e * 0.09, 0.22, 0.29)
    P = Wall(gx + sx * 7.6, zf, 0, -1, 0.0, "gate")
    carved(P, BIG[1 if sx < 0 else 4], 7.0)
    fret(P, -2.2, 2.2, 6.0, seed=60 + sx)
    fret(P, -2.2, 2.2, 10.2, seed=62 + sx)
    glyphs(P, 4, 3, 3.4, seed=64 + sx)
    great_head(gx + sx * 9.0, zf - 2.6, 0.0, -math.pi / 2, 1.5, 0.35, 66 + sx)
    candles(gx + sx * 8.6, zf - 4.6, 0.0, 9, 0.6, 68 + sx)
    rubble(gx + sx * 9.2, zf - 2.8, 0.0, 10, 2.4, 70 + sx)
    NORTH.take((gx + sx * 7.8 - 3.2, 0, zf - 5, gx + sx * 7.8 + 3.2, 11.5, zf))
    ivy(Wall(gx + sx * 9.6, zf, 0, -1, 0.0), 72 + sx, 15.0, 2.6, 9.0)
for k, sx in enumerate((-1, 1)):  # and two of the guard, this side of the bend
    x, z = gx + sx * 6.4, 459.0
    if not NORTH.g[NORTH.span((x - 0.9, 0.4, z - 0.9, x + 0.9, 5, z + 0.9))].any():
        pedestal(x, z, 0.0, 1.5, 0.75)
        figure("royal" if k else "shroud", x, z, 1.5, 0.0 if x < gx else math.pi, 1.7, seed=240 + k, wear=0.2)
        NORTH.take((x - 1, 0, z - 1, x + 1, 6, z + 1))
dress(NORTH, [
    ("great-face", 4, 9, 2.4, 3.0, 5.0, 0.8, lambda W, s: carved(W, CALM[s % 3], 0.2)),
    ("glyphs", 6, 8, 2.6, 2.6, 0.6, 0.8, lambda W, s: glyphs(W, 3, 3, 0.2, seed=s)),
    ("niche", 4, 9, 1.8, 3.4, 0.8, 2.4, lambda W, s: niche(W, s, 0.5)),
    ("door", 10, 8, 2.4, 3.4, 0.0, 2.0, lambda W, s: door(W, s)),
    ("fresco", 4, 12, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("fret", 14, 5, 5.0, 1.0, 3.6, 0.6, lambda W, s: fret(W, -2.4, 2.4, 0.2, seed=s)),
    ("window", 24, 3.2, 2.2, 2.6, 5.0, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("banner", 4, 9, 1.6, 4.0, 8.0, 0.6, lambda W, s: banner(W, s, 3.8)),
    ("ivy", 14, 5, 2.4, 7.0, 2.0, 0.8, lambda W, s: ivy(W, s, 7.0, 2.2, 6.4)),
    ("goods", 8, 7, 2.0, 1.4, 0.0, 2.8, lambda W, s: goods(W, s)),
], "the North Gate", lambda x, z: True, 10)
weeds(NORTH, 0.7, 11, lambda x, z: abs(x - gx) > 4, 280)
tell("the North Gate")
RAGS = Region(-172, -110, -272, -200, 0.0, 14)
dress(RAGS, [
    ("bills", 6, 8, 2.4, 1.8, 0.8, 1.0, lambda W, s: bills(W, s, 0.1)),
    ("great-face", 3, 12, 2.4, 3.0, 4.4, 0.8, lambda W, s: carved(W, BIG[s % 6], 0.2)),
    ("door", 6, 8, 2.4, 3.4, 0.0, 2.0, lambda W, s: door(W, s)),
    ("window", 20, 3.2, 2.2, 2.6, 4.6, 0.8, lambda W, s: window(W, s, v=0.3)),
    ("fresco", 4, 12, 3.2, 2.4, 1.0, 1.0, lambda W, s: fresco(W, s, v=0.2)),
    ("ivy", 16, 4, 2.4, 5.0, 0.8, 0.8, lambda W, s: ivy(W, s, 5.0, 2.2, 4.6)),
    ("goods", 8, 6, 2.0, 1.4, 0.0, 2.8, lambda W, s: goods(W, s)),
], "the Gallery's street", lambda x, z: True, 12)
weeds(RAGS, 0.9, 13, lambda x, z: (abs(z + 243) > 3 or x < -160) and not (-166.6 < x < -143.9 and -230.2 < z < -214.8), 320)
tell("the Shooting Gallery's street")

# ---------------------------------------------------------------- out
DRY = [(-38.4, 0.1, 196.3, -16.4, 14, 207.9), (-38.4, 0.1, 207.6, -27.4, 14, 214.4), (-27.3, 0.1, 208.0, -16.8, 17.7, 221.8),
       (16.8, 0.1, 196.5, 31.3, 11.1, 202.9), (23.9, 0.1, 202.8, 31.3, 11.1, 207.95), (31.7, -3.4, 196.3, 38.5, 11.2, 208.3), (29.5, -3.4, 208.2, 38.5, 9.5, 219.9), (5.5, 0.1, 152.6, 20.5, 11.1, 162.0), (5.5, 4.3, 162.0, 20.5, 11.1, 165.6), (5.0, 0.01, 162.5, 21.0, 4.3, 165.4), (-15.4, 0.1, 229.3, 15.4, 16, 246.0), (-15.4, 7.3, 226.0, 15.4, 16, 229.4), (-9.1, -4, 234.4, 15.4, 0.1, 246.0),
       (-165.6, -3.4, -226.4, -155.7, 0, -215.4), (-165.6, 0.1, -229.6, -144.4, 7.6, -215.4), (-165.6, 7.6, -229.6, -152.1, 10.3, -215.4)]
print("""# The town worn and lived in (Ed, 2026-12-23), written by tools/tower-worn.py
# over what tower-city.mjs and the others laid: carvings, faces, frescoes,
# doors and windows, statues, ivy and weeds. Don't edit by hand: run it again.
# (hollow, oldstone and the frescoes' colours are in tower-smithy.txt, the first plan that uses them)
material ivy      timber grass   50 70 38    20 500
material weed     earth  grass   88 104 50   20 500
material limb-wax stone  ice     226 214 180 4  900
matter ivy 40 120 60 100 4 3000
matter weed 40 120 60 100 4 3000
matter limb-wax 400 150 300 300 4 0
soft ivy
soft weed""")
for d in DRY:  # indoors: no rain, no moss
    print("dry " + " ".join(str(mm(v)) for v in d))
KNOWN = {"bone": "statue", "wax": "lamp", "marble": "marble", "bark": "timber"}
from words_keep import clear  # (what tools/tower-words.py stands there)
for line in filter(clear, out[head_out:]):
    w = line.split()
    if w[0] == "box" and w[2] in KNOWN:
        w[2] = KNOWN[w[2]]
        line = " ".join(w)
    print(line)
print(f"{len(out) - head_out} lines", file=sys.stderr)
if "--where" in sys.argv:  # (every piece's place, to look at)
    open("/tmp/worn-where.txt", "w").write("\n".join(FOUND) + "\n")
