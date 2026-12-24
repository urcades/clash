"""What the town's houses are built and furnished with: walls with openings,
floors, stairs, doors that open, and the furniture and small things of a
lived-in room, each box named for its house. Taken out of tools/tower-inn.py
(2026-12-24) for the shops' own models; import it and begin():

  from house_kit import *
  begin("healer", 11)
  ...
  print(header); finish(MATERIALS)

Metres, x east, y up, z north; a body is 0.8 m wide and 1.83 m tall: doors 1.1
by 2.15 m, a way through a room never under 1 m, stairs 175 mm on 280 mm. A
thing's `face` is where its front looks: n s e w are +z -z +x -x.
"""

import math
import random
import sys

R = random.Random(7)
out, doors, anchors = [], [], []
HOUSE = {"name": "inn", "lamps": 0, "wicks": 0}


def begin(name, seed=7):
    """the house whose things follow: its boxes, doors (`door-<name>-*`) and
    lights (`candle-<name>-*`, `wick-<name>-*`) named for it"""
    HOUSE.update(name=name, lamps=0, wicks=0)
    R.seed(seed)
    for l in (out, doors, anchors):
        l.clear()


def mm(v):
    return int(round(v * 1000))


def box(mat, x0, y0, z0, x1, y1, z1, name=None):
    """a box in metres, any order; nothing under 4 mm thick"""
    a = [mm(min(x0, x1)), mm(min(y0, y1)), mm(min(z0, z1)), mm(max(x0, x1)), mm(max(y0, y1)), mm(max(z0, z1))]
    if min(a[3] - a[0], a[4] - a[1], a[5] - a[2]) < 4:
        return
    out.append(f"box {name or HOUSE['name']} {mat} {' '.join(map(str, a))} {a[3] - a[0]} {a[4] - a[1]} {a[5] - a[2]} 0 0")


def anchor(name, x, y, z, yaw=0.0):
    anchors.append(f"anchor {name} {mm(x)} {mm(y)} {mm(z)} {mm(yaw)}")


def light(x, y, z, noon=0):
    """a lamp or candle that lights the room round it, day and night (noon, in
    thousandths: how strong by day; 0 is the 350 of any candle, 1000 as by night, 2000 twice that)"""
    anchor(f"candle-{HOUSE['name']}-{HOUSE['lamps']}", x, y, z, noon)
    HOUSE["lamps"] += 1


def wick(x, y, z):
    """a flame only"""
    anchor(f"wick-{HOUSE['name']}-{HOUSE['wicks']}", x, y, z)
    HOUSE["wicks"] += 1


# ---- walls with openings

def wall(mat, x0, z0, x1, z1, y0, y1, holes=(), side=None):
    """a wall over a footprint, its long axis x or z, `holes` (a0, a1, b0,
    b1[, arch]) cut through it: a along the wall (world metres), b its
    heights; arch: its top is a stepped round arch springing from b1 - half
    its width"""
    along = "x" if abs(x1 - x0) >= abs(z1 - z0) else "z"
    lo, hi = (min(x0, x1), max(x0, x1)) if along == "x" else (min(z0, z1), max(z0, z1))

    def put(a0, a1, b0, b1, m=mat):
        if along == "x":
            box(m, a0, b0, z0, a1, b1, z1)
        else:
            box(m, x0, b0, a0, x1, b1, a1)
    cuts = sorted({lo, hi, *[v for h in holes for v in (h[0], h[1]) if lo < v < hi]})
    for a0, a1 in zip(cuts, cuts[1:]):
        mid = (a0 + a1) / 2
        spans = sorted((h[2], h[3]) for h in holes if h[0] < mid < h[1])
        y = y0
        for b0, b1 in spans:
            if b0 > y:
                put(a0, a1, y, b0)
            y = max(y, b1)
        if y < y1:
            put(a0, a1, y, y1)
    for h in holes:
        if len(h) > 4 and h[4]:
            a0, a1, b0, b1 = h[:4]
            c, r = (a0 + a1) / 2, (a1 - a0) / 2
            n = 8
            for i in range(n):  # rows of 1/n of the radius: what lies outside the arch
                yy0, yy1 = b1 - r + r * i / n, b1 - r + r * (i + 1) / n
                w = math.sqrt(max(0, 1 - ((i + 0.6) / n) ** 2)) * r
                put(a0, c - w, yy0, yy1)
                put(c + w, a1, yy0, yy1)


class At:
    """a thing's own frame: a to its right, d out of its back (toward its
    user), y up from its foot; face: where its front looks (n s e w: +z -z +x -x)"""

    def __init__(self, x, y, z, face):
        self.x, self.y, self.z = x, y, z
        self.a, self.d = {"n": ((-1, 0), (0, 1)), "s": ((1, 0), (0, -1)), "e": ((0, 1), (1, 0)), "w": ((0, -1), (-1, 0))}[face]
        self.face = face

    def p(self, a, d):
        return self.x + self.a[0] * a + self.d[0] * d, self.z + self.a[1] * a + self.d[1] * d

    def box(self, mat, a0, a1, y0, y1, d0, d1):
        (x0, z0), (x1, z1) = self.p(a0, d0), self.p(a1, d1)
        box(mat, x0, self.y + y0, z0, x1, self.y + y1, z1)

    def sub(self, a, d, y=0.0, face=None):
        x, z = self.p(a, d)
        return At(x, self.y + y, z, face or self.face)


YAW = {"s": 0.0, "n": math.pi, "e": -math.pi / 2, "w": math.pi / 2}  # facing (yaw 0 faces -z)
CLOTHS = ["cloth", "green", "blue", "ochre", "linen", "wine"]


def pick(*a):
    return R.choice(a)


def rod(mat, x, y0, z, y1, r):
    """an upright round thing: an octagon of three boxes"""
    k = r * 0.42
    box(mat, x - r, y0, z - k, x + r, y1, z + k)
    box(mat, x - k, y0, z - r, x + k, y1, z - k)
    box(mat, x - k, y0, z + k, x + k, y1, z + r)
    if r > 0.12:
        q = r * 0.72
        for sx in (-1, 1):
            for sz in (-1, 1):
                box(mat, x + sx * k, y0, z + sz * k, x + sx * q, y1, z + sz * q)


# ---- small things (their foot at x, y, z)

def mug(x, y, z, mat=None):
    m = mat or pick("clay", "pewter", "oak", "pewter")
    h = pick(0.1, 0.12, 0.14)
    box(m, x - 0.04, y, z - 0.04, x + 0.04, y + h, z + 0.04)
    s = pick(-1, 1)
    box(m, x + s * 0.04, y + 0.025, z - 0.008, x + s * 0.065, y + h - 0.025, z + 0.008)
    if R.random() < 0.6:
        box("linen", x - 0.034, y + h, z - 0.034, x + 0.034, y + h + 0.014, z + 0.034)


def bottle(x, y, z, mat=None):
    m = mat or pick("glass", "glass", "wine", "green", "clay")
    h = pick(0.16, 0.2, 0.24)
    box(m, x - 0.035, y, z - 0.035, x + 0.035, y + h, z + 0.035)
    box(m, x - 0.013, y + h, z - 0.013, x + 0.013, y + h + 0.08, z + 0.013)
    box("oak", x - 0.01, y + h + 0.08, z - 0.01, x + 0.01, y + h + 0.1, z + 0.01)


def jug(x, y, z, mat="clay"):
    box(mat, x - 0.07, y, z - 0.07, x + 0.07, y + 0.16, z + 0.07)
    box(mat, x - 0.045, y + 0.16, z - 0.045, x + 0.045, y + 0.24, z + 0.045)
    box(mat, x + 0.07, y + 0.05, z - 0.012, x + 0.105, y + 0.2, z + 0.012)


def plate(x, y, z, food=True):
    m = pick("pewter", "clay", "wax")
    box(m, x - 0.11, y, z - 0.08, x + 0.11, y + 0.012, z + 0.08)
    box(m, x - 0.08, y, z - 0.11, x + 0.08, y + 0.012, z + 0.11)
    if not food:
        return
    k = R.randrange(4)
    y += 0.012
    if k == 0:  # bread and cheese
        box("bread", x - 0.07, y, z - 0.04, x + 0.03, y + 0.06, z + 0.03)
        box("ochre", x + 0.035, y, z - 0.01, x + 0.085, y + 0.04, z + 0.045)
    elif k == 1:  # a fowl's leg and greens
        box("bread", x - 0.05, y, z - 0.035, x + 0.03, y + 0.05, z + 0.025)
        box("wax", x + 0.03, y + 0.015, z - 0.012, x + 0.09, y + 0.032, z + 0.006)
        box("leaf", x - 0.07, y, z + 0.03, x + 0.05, y + 0.02, z + 0.065)
    elif k == 2:  # a wedge of pie
        box("bread", x - 0.05, y, z - 0.05, x + 0.05, y + 0.045, z + 0.05)
        box("wine", x - 0.05, y + 0.012, z + 0.05, x + 0.05, y + 0.034, z + 0.054)
    else:  # crumbs and a bone
        box("wax", x - 0.05, y, z, x + 0.05, y + 0.012, z + 0.014)
        box("bread", x + 0.02, y, z - 0.05, x + 0.05, y + 0.015, z - 0.025)


def bowl(x, y, z, fill="wine"):
    box("clay", x - 0.08, y, z - 0.08, x + 0.08, y + 0.05, z + 0.08)
    box(fill, x - 0.062, y + 0.05, z - 0.062, x + 0.062, y + 0.054, z + 0.062)
    for s in (-1, 1):
        box("clay", x - 0.09, y + 0.03, z + s * 0.09, x + 0.09, y + 0.065, z + s * 0.066)
        box("clay", x + s * 0.09, y + 0.03, z - 0.066, x + s * 0.066, y + 0.065, z + 0.066)


def loaf(x, y, z, l=0.15):
    box("bread", x - l, y, z - 0.055, x + l, y + 0.06, z + 0.055)
    box("bread", x - l + 0.03, y + 0.06, z - 0.035, x + l - 0.03, y + 0.09, z + 0.035)
    for k in range(3):
        box("oak", x - l * 0.6 + k * l * 0.55, y + 0.09, z - 0.03, x - l * 0.6 + k * l * 0.55 + 0.018, y + 0.094, z + 0.03)


def candle(x, y, z, lit=False, stick=True, h=None):
    h = h or pick(0.07, 0.1, 0.14)
    if stick:
        box("brass", x - 0.05, y, z - 0.05, x + 0.05, y + 0.012, z + 0.05)
        box("brass", x - 0.018, y + 0.012, z - 0.018, x + 0.018, y + 0.05, z + 0.018)
        y += 0.05
    box("wax", x - 0.016, y, z - 0.016, x + 0.016, y + h, z + 0.016)
    wick(x, y + h, z)
    if lit:
        light(x, y + h + 0.08, z)


def book(x, y, z, open_=False):
    if open_:
        box("timber", x - 0.17, y, z - 0.12, x + 0.17, y + 0.012, z + 0.12)
        for s in (-1, 1):
            box("wax", x + s * 0.004, y + 0.012, z - 0.11, x + s * 0.155, y + 0.034, z + 0.11)
            for k in range(5):
                box("dark", x + s * 0.03, y + 0.034, z - 0.085 + k * 0.036, x + s * pick(0.1, 0.13, 0.14), y + 0.0385, z - 0.079 + k * 0.036)
        return
    m = pick("wine", "green", "blue", "timber", "ochre")
    box(m, x - 0.09, y, z - 0.12, x + 0.09, y + 0.045, z + 0.12)
    box("wax", x - 0.082, y + 0.008, z - 0.124, x + 0.086, y + 0.037, z + 0.112)


def books(t, a0, a1, y, d0, d1):
    """a row of spines between a0 and a1, some gaps, some leaning flat"""
    a = a0
    while a < a1 - 0.03:
        if R.random() < 0.08:
            a += 0.09
            continue
        w, h = R.uniform(0.025, 0.055), R.uniform(0.17, 0.27)
        if a + w > a1:
            break
        t.box(pick("wine", "green", "blue", "timber", "ochre", "cloth", "leather"), a, a + w, y, y + h, d0, d1 - R.uniform(0, 0.03))
        a += w + 0.003


def table(x, y, z, l, w, along="x", laid=True, cloth=None):
    """a trestle table, its top 0.76 up, laid with what a sitting leaves"""
    hx, hz = (l / 2, w / 2) if along == "x" else (w / 2, l / 2)
    n = 4 if w > 0.7 else 2
    for i in range(n):  # planks, a hair apart in height
        k0, k1 = -1 + 2 * i / n, -1 + 2 * (i + 1) / n
        t = 0.76 - (0.004 if i % 2 else 0)
        if along == "x":
            box("oak", x - hx, y + 0.7, z + k0 * hz, x + hx, y + t, z + k1 * hz)
        else:
            box("oak", x + k0 * hx, y + 0.7, z - hz, x + k1 * hx, y + t, z + hz)
    for s in (-1, 1):
        if along == "x":
            q = x + s * (hx - 0.3)
            box("timber", q - 0.05, y + 0.62, z - hz + 0.06, q + 0.05, y + 0.7, z + hz - 0.06)
            box("timber", q - 0.05, y, z - 0.09, q + 0.05, y + 0.62, z + 0.09)
            box("timber", q - 0.06, y, z - hz + 0.1, q + 0.06, y + 0.07, z + hz - 0.1)
        else:
            q = z + s * (hz - 0.3)
            box("timber", x - hx + 0.06, y + 0.62, q - 0.05, x + hx - 0.06, y + 0.7, q + 0.05)
            box("timber", x - 0.09, y, q - 0.05, x + 0.09, y + 0.62, q + 0.05)
            box("timber", x - hx + 0.1, y, q - 0.06, x + hx - 0.1, y + 0.07, q + 0.06)
    if along == "x":
        box("timber", x - hx + 0.3, y + 0.3, z - 0.03, x + hx - 0.3, y + 0.38, z + 0.03)
    else:
        box("timber", x - 0.03, y + 0.3, z - hz + 0.3, x + 0.03, y + 0.38, z + hz - 0.3)
    ty = y + 0.76
    if cloth:
        if along == "x":
            box(cloth, x - hx + 0.1, ty, z - hz * 0.4, x + hx - 0.1, ty + 0.006, z + hz * 0.4)
        else:
            box(cloth, x - hx * 0.4, ty, z - hz + 0.1, x + hx * 0.4, ty + 0.006, z + hz - 0.1)
        ty += 0.006
    if not laid:
        return ty
    seats = max(1, int(l / 0.62))
    for i in range(seats):
        for s in (-1, 1):
            a = -l / 2 + (i + 0.5) * l / seats + R.uniform(-0.05, 0.05)
            b = s * (w / 2 - 0.17)
            px, pz = (x + a, z + b) if along == "x" else (x + b, z + a)
            r = R.random()
            if r < 0.62:
                plate(px, ty, pz)
            elif r < 0.8:
                bowl(px, ty, pz, pick("wine", "ochre", "leaf"))
            if R.random() < 0.8:
                q = 0.17 * pick(-1, 1)
                mug(px + (q if along == "x" else -s * 0.05), ty, pz + (-s * 0.05 if along == "x" else q))
    return ty


def bench(x, y, z, l, along="x"):
    h = l / 2
    if along == "x":
        box("oak", x - h, y + 0.41, z - 0.15, x + h, y + 0.46, z + 0.15)
        for s in (-1, 1):
            box("timber", x + s * (h - 0.2) - 0.03, y, z - 0.12, x + s * (h - 0.2) + 0.03, y + 0.41, z + 0.12)
        box("timber", x - h + 0.2, y + 0.18, z - 0.02, x + h - 0.2, y + 0.24, z + 0.02)
    else:
        box("oak", x - 0.15, y + 0.41, z - h, x + 0.15, y + 0.46, z + h)
        for s in (-1, 1):
            box("timber", x - 0.12, y, z + s * (h - 0.2) - 0.03, x + 0.12, y + 0.41, z + s * (h - 0.2) + 0.03)
        box("timber", x - 0.02, y + 0.18, z - h + 0.2, x + 0.02, y + 0.24, z + h - 0.2)


def stool(x, y, z, h=0.45, r=0.17):
    rod("oak", x, y + h - 0.05, z, y + h, r)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("timber", x + sx * r * 0.55 - 0.02, y, z + sz * r * 0.55 - 0.02, x + sx * r * 0.55 + 0.02, y + h - 0.05, z + sz * r * 0.55 + 0.02)
    if h > 0.6:
        box("timber", x - r * 0.55, y + 0.22, z - r * 0.6, x + r * 0.55, y + 0.25, z - r * 0.45)
        box("timber", x - r * 0.55, y + 0.22, z + r * 0.45, x + r * 0.55, y + 0.25, z + r * 0.6)


def chair(x, y, z, face, cushion=None):
    t = At(x, y, z, face)
    t.box("oak", -0.22, 0.22, 0.42, 0.46, -0.2, 0.22)
    for a in (-0.2, 0.16):
        t.box("timber", a, a + 0.04, 0, 0.42, 0.17, 0.21)
        t.box("timber", a, a + 0.04, 0, 1.0, -0.2, -0.16)
        t.box("timber", a + 0.01, a + 0.03, 0.16, 0.19, -0.16, 0.17)
    t.box("oak", -0.2, 0.2, 0.86, 0.96, -0.19, -0.165)
    for k in range(4):
        t.box("oak", -0.13 + k * 0.08, -0.11 + k * 0.08, 0.46, 0.86, -0.187, -0.17)
    if cushion:
        t.box(cushion, -0.18, 0.18, 0.46, 0.51, -0.15, 0.19)


def armchair(x, y, z, face, m="wine"):
    t = At(x, y, z, face)
    t.box("timber", -0.4, 0.4, 0, 0.14, -0.36, 0.36)
    t.box(m, -0.38, 0.38, 0.14, 0.4, -0.36, 0.38)
    t.box(m, -0.28, 0.28, 0.4, 0.5, -0.2, 0.4)          # the seat's cushion
    t.box(m, -0.38, 0.38, 0.4, 1.12, -0.38, -0.2)       # its back
    t.box(m, -0.3, 0.3, 1.12, 1.2, -0.37, -0.22)
    for s in (-1, 1):
        t.box(m, s * 0.28, s * 0.42, 0.4, 0.66, -0.3, 0.34)
        t.box("timber", s * 0.29, s * 0.41, 0.66, 0.69, -0.28, 0.36)
        t.box(m, s * 0.3, s * 0.4, 0.7, 1.05, -0.36, -0.08)  # wings
    for a in (-0.18, 0, 0.18):
        t.box("brass", a - 0.012, a + 0.012, 0.8, 0.824, -0.2, -0.192)


def settle(x, y, z, face, l=1.7, cushion="green"):
    """a high-backed bench: its back keeps the draught off"""
    t = At(x, y, z, face)
    h = l / 2
    t.box("oak", -h, h, 0.4, 0.46, -0.05, 0.42)
    t.box("timber", -h, h, 0.06, 0.4, 0.3, 0.34)
    n = max(3, int(l / 0.4))
    for i in range(n):
        a0, a1 = -h + i * l / n, -h + (i + 1) * l / n
        t.box("oak", a0 + 0.03, a1 - 0.03, 0.52, 1.4, -0.065, -0.05)
    t.box("timber", -h, h, 0, 1.5, -0.1, -0.065)
    t.box("timber", -h - 0.03, h + 0.03, 1.5, 1.56, -0.13, 0.08)
    for s in (-1, 1):
        t.box("timber", s * h, s * (h - 0.05), 0, 1.5, -0.1, 0.1)
        t.box("timber", s * h, s * (h - 0.05), 0, 0.7, 0.1, 0.42)
        t.box("oak", s * (h + 0.01), s * (h - 0.06), 0.7, 0.74, 0.08, 0.45)
    t.box(cushion, -h + 0.08, h - 0.08, 0.46, 0.52, -0.03, 0.4)
    t.box(pick(*CLOTHS), h - 0.45, h - 0.12, 0.52, 0.8, -0.02, 0.1)


def barrel(x, y, z, r=0.33, h=0.9):
    rod("oak", x, y, z, y + h * 0.16, r * 0.88)
    rod("oak", x, y + h * 0.16, z, y + h * 0.84, r)
    rod("oak", x, y + h * 0.84, z, y + h, r * 0.88)
    for k in (0.12, 0.3, 0.7, 0.86):
        rod("iron", x, y + h * k, z, y + h * k + 0.035, r * (1.03 if 0.2 < k < 0.8 else 0.93))


def cask(t, a, y, d, r=0.24, l=0.6):
    """a cask on its side, its tapped head to the front"""
    k = r * 0.45
    for (a0, a1, y0, y1) in ((-r, r, -k, k), (-k, k, -r, r), (-r * 0.76, r * 0.76, -r * 0.76, r * 0.76)):
        t.box("oak", a + a0, a + a1, y + r + y0, y + r + y1, d - l, d)
    for q in (0.1, l / 2, l - 0.1):
        t.box("iron", a - r * 0.78, a + r * 0.78, y + r - r * 0.78, y + r + r * 0.78, d - q - 0.02, d - q + 0.02)
        t.box("iron", a - r * 1.02, a + r * 1.02, y + r - k, y + r + k, d - q - 0.02, d - q + 0.02)
        t.box("iron", a - k, a + k, y - r * 0.02, y + r * 2.02, d - q - 0.02, d - q + 0.02)
    t.box("brass", a - 0.018, a + 0.018, y + 0.06, y + 0.095, d, d + 0.1)
    t.box("brass", a - 0.008, a + 0.008, y + 0.095, y + 0.14, d + 0.05, d + 0.066)
    t.box("brass", a - 0.03, a + 0.03, y + 0.14, y + 0.152, d + 0.05, d + 0.066)


def chest(x, y, z, face, w=0.9, m="timber"):
    t = At(x, y, z, face)
    t.box(m, -w / 2, w / 2, 0, 0.36, -0.25, 0.25)
    t.box("oak", -w / 2 - 0.015, w / 2 + 0.015, 0.36, 0.44, -0.265, 0.265)
    t.box("oak", -w / 2 + 0.02, w / 2 - 0.02, 0.44, 0.5, -0.2, 0.2)
    for a in (-w / 2 + 0.12, w / 2 - 0.16):
        t.box("iron", a, a + 0.04, 0, 0.37, 0.25, 0.258)
        t.box("iron", a, a + 0.04, 0.36, 0.445, 0.265, 0.273)
    t.box("brass", -0.04, 0.04, 0.26, 0.38, 0.25, 0.27)


def rug(x0, z0, x1, z1, y, m="wine", trim="ochre", mid="blue"):
    """borders within borders, a lozenge field, a fringe"""
    e = 0.004
    box(m, x0, y, z0, x1, y + 0.012, z1)
    g = 0.09
    for k, c in enumerate((trim, m, mid)):
        q = g * (k + 1)
        box(c, x0 + q, y + 0.012, z0 + q, x1 - q, y + 0.012 + e * (k + 1) + 0.001, z1 - q)
    y += 0.026
    w, l = x1 - x0, z1 - z0
    n = max(1, int(max(w, l) / 0.62))
    for i in range(n):
        f = (i + 0.5) / n
        cx, cz = (x0 + g * 3 + (w - g * 6) * f, (z0 + z1) / 2) if w >= l else ((x0 + x1) / 2, z0 + g * 3 + (l - g * 6) * f)
        for r, c in ((0.2, trim), (0.13, m), (0.06, "linen")):
            box(c, cx - r, y, cz - r * 0.5, cx + r, y + 0.005, cz + r * 0.5)
            box(c, cx - r * 0.5, y, cz - r, cx + r * 0.5, y + 0.005, cz + r)
            y += 0.0005
    y -= 0.0
    step = 0.06
    if w >= l:
        q = z0 + 0.02
        while q < z1 - 0.02:
            for x, s in ((x0, -1), (x1, 1)):
                box("linen", x, y - 0.026, q, x + s * 0.05, y - 0.02, q + 0.025)
            q += step
    else:
        q = x0 + 0.02
        while q < x1 - 0.02:
            for z, s in ((z0, -1), (z1, 1)):
                box("linen", q, y - 0.026, z, q + 0.025, y - 0.02, z + s * 0.05)
            q += step


def pegs(t, w, things):
    """a peg rail at 1.65 m with cloaks, hats, a satchel"""
    t.box("timber", -w / 2, w / 2, 1.62, 1.72, 0, 0.03)
    for i, k in enumerate(things):
        a = -w / 2 + (i + 0.5) * w / len(things)
        t.box("oak", a - 0.012, a + 0.012, 1.655, 1.68, 0.03, 0.12)
        if k == "cloak":
            m = pick("green", "blue", "leather", "wine", "timber")
            l = R.uniform(0.95, 1.15)
            t.box(m, a - 0.1, a + 0.1, 1.45, 1.66, 0.04, 0.12)
            t.box(m, a - 0.16, a + 0.16, 1.66 - l, 1.5, 0.035, 0.13)
            t.box(m, a - 0.19, a - 0.1, 1.62 - l, 1.2, 0.035, 0.16)
            t.box(m, a + 0.05, a + 0.13, 1.6 - l, 1.25, 0.05, 0.17)
        elif k == "hat":
            t.box("leather", a - 0.15, a + 0.15, 1.6, 1.62, 0.035, 0.31)
            t.box("leather", a - 0.08, a + 0.08, 1.62, 1.73, 0.09, 0.25)
        elif k == "bag":
            t.box("leather", a - 0.13, a + 0.13, 1.1, 1.34, 0.04, 0.13)
            t.box("leather", a - 0.12, a - 0.1, 1.34, 1.66, 0.06, 0.08)
            t.box("leather", a + 0.1, a + 0.12, 1.34, 1.66, 0.06, 0.08)
            t.box("brass", a - 0.015, a + 0.015, 1.2, 1.24, 0.13, 0.137)


def boots(x, y, z, face):
    t = At(x, y, z, face)
    for a in (-0.1, 0.03):
        t.box("leather", a, a + 0.09, 0, 0.07, -0.1, 0.16)
        t.box("leather", a, a + 0.09, 0.07, R.uniform(0.26, 0.32), -0.1, 0.02)
        t.box("dark", a - 0.003, a + 0.093, 0, 0.016, -0.105, 0.165)


def painting(t, w, h, y, kind="land"):
    t.box("gold" if kind == "face" else "timber", -w / 2, w / 2, y, y + h, 0, 0.03)
    t.box("oak", -w / 2 + 0.03, w / 2 - 0.03, y + 0.03, y + h - 0.03, 0.03, 0.036)
    i0, i1, j0, j1 = -w / 2 + 0.06, w / 2 - 0.06, y + 0.06, y + h - 0.06
    e = 0.04
    if kind == "land":  # the downs, the sky, the Tower far off
        t.box("blue", i0, i1, j0 + (j1 - j0) * 0.4, j1, 0.036, e)
        t.box("linen", i0 + (i1 - i0) * 0.1, i0 + (i1 - i0) * 0.4, j0 + (j1 - j0) * 0.75, j0 + (j1 - j0) * 0.83, e, e + 0.003)
        t.box("green", i0, i1, j0, j0 + (j1 - j0) * 0.4, 0.036, e + 0.004)
        t.box("leaf", i0, i0 + (i1 - i0) * 0.55, j0 + (j1 - j0) * 0.3, j0 + (j1 - j0) * 0.5, 0.036, e + 0.002)
        q = i0 + (i1 - i0) * 0.68
        t.box("stone", q - 0.018, q + 0.018, j0 + (j1 - j0) * 0.36, j1, 0.036, e + 0.004)
    elif kind == "ship":
        t.box("blue", i0, i1, j0, j0 + (j1 - j0) * 0.35, 0.036, e)
        t.box("linen", i0, i1, j0 + (j1 - j0) * 0.35, j1, 0.036, e)
        c = (i0 + i1) / 2
        t.box("timber", c - w * 0.2, c + w * 0.2, j0 + (j1 - j0) * 0.3, j0 + (j1 - j0) * 0.42, e, e + 0.005)
        t.box("timber", c - 0.006, c + 0.006, j0 + (j1 - j0) * 0.42, j0 + (j1 - j0) * 0.9, e, e + 0.004)
        t.box("wax", c + 0.008, c + w * 0.17, j0 + (j1 - j0) * 0.48, j0 + (j1 - j0) * 0.84, e, e + 0.004)
        t.box("cloth", c - w * 0.13, c - 0.008, j0 + (j1 - j0) * 0.5, j0 + (j1 - j0) * 0.76, e, e + 0.004)
    else:  # a sitter: a dark ground, a face, a collar, a crown of hair
        t.box("dark", i0, i1, j0, j1, 0.036, e)
        c, m = (i0 + i1) / 2, (j0 + j1) / 2
        t.box(pick("wine", "green", "blue"), c - w * 0.22, c + w * 0.22, j0, m - h * 0.06, e, e + 0.004)
        t.box("linen", c - w * 0.1, c + w * 0.1, m - h * 0.1, m - h * 0.03, e, e + 0.006)
        t.box("flesh", c - w * 0.085, c + w * 0.085, m - h * 0.05, m + h * 0.17, e, e + 0.007)
        t.box("timber", c - w * 0.1, c + w * 0.1, m + h * 0.13, m + h * 0.22, e, e + 0.009)
        for s in (-1, 1):
            t.box("dark", c + s * w * 0.04 - 0.005, c + s * w * 0.04 + 0.005, m + h * 0.06, m + h * 0.075, e + 0.007, e + 0.009)


def bed(x, y, z, face, w=1.1, blanket="blue", made=True, post=False):
    """head at its back, 2.05 m long"""
    t = At(x, y, z, face)
    h = w / 2
    t.box("timber", -h, h, 0.2, 0.34, 0, 2.05)
    for s in (-1, 1):
        for d in (0, 1.97):
            t.box("timber", s * h, s * (h - 0.08), 0, (2.1 if post else (1.0 if d == 0 else 0.62)), d, d + 0.08)
    t.box("oak", -h + 0.08, h - 0.08, 0.34, 0.92, 0.02, 0.06)
    t.box("oak", -h + 0.08, h - 0.08, 0.34, 0.54, 1.99, 2.03)
    t.box("linen", -h + 0.05, h - 0.05, 0.34, 0.52, 0.08, 1.95)
    n = 2 if w > 1.3 else 1
    for i in range(n):
        c = (i - (n - 1) / 2) * w * 0.46
        t.box("wax", c - 0.26, c + 0.26, 0.52, 0.62, 0.12, 0.44)
        t.box("wax", c - 0.22, c + 0.22, 0.62, 0.645, 0.16, 0.4)
    if made:
        t.box(blanket, -h + 0.02, h - 0.02, 0.5, 0.56, 0.62, 1.97)
        t.box("linen", -h + 0.02, h - 0.02, 0.52, 0.572, 0.5, 0.7)
        for s in (-1, 1):
            t.box(blanket, s * (h - 0.02), s * (h + 0.012), 0.26, 0.55, 0.64, 1.95)
        c2 = "ochre" if blanket != "ochre" else "wine"
        for d in (0.95, 1.25, 1.55):
            t.box(c2, -h + 0.018, h - 0.018, 0.56, 0.564, d, d + 0.06)
        t.box(c2, -h + 0.1, h - 0.1, 0.56, 0.62, 1.7, 1.92)
    else:
        t.box(blanket, -h + 0.05, h * 0.3, 0.52, 0.6, 0.9, 1.94)
        t.box(blanket, -h * 0.2, h + 0.04, 0.5, 0.66, 1.2, 1.6)
        t.box(blanket, h - 0.02, h + 0.05, 0.05, 0.56, 1.25, 1.55)
    if post:
        t.box("timber", -h, h, 2.02, 2.1, 0, 0.08)
        t.box("timber", -h, h, 2.02, 2.1, 1.97, 2.05)
        for s in (-1, 1):
            t.box("timber", s * h, s * (h - 0.08), 2.02, 2.1, 0.08, 1.97)
        t.box("wine", -h, h, 2.1, 2.13, 0, 2.05)
        t.box("wine", -h - 0.01, h + 0.01, 1.86, 2.03, 2.05, 2.07)
        for s in (-1, 1):
            t.box("wine", s * h, s * (h + 0.02), 1.86, 2.03, 0.02, 2.05)
            t.box("wine", s * h, s * (h - 0.14), 0.3, 2.0, -0.0, 0.16)
            t.box("wine", s * (h + 0.005), s * (h - 0.02), 0.3, 2.0, 0.14, 0.42)


def wardrobe(x, y, z, face, w=1.0, h=1.95):
    t = At(x, y, z, face)
    t.box("timber", -w / 2, w / 2, 0.08, h, 0, 0.52)
    t.box("timber", -w / 2 - 0.04, w / 2 + 0.04, h, h + 0.07, -0.0, 0.57)
    t.box("oak", -w / 2 - 0.02, w / 2 + 0.02, 0, 0.09, 0.0, 0.54)
    for s in (-1, 1):
        t.box("oak", s * 0.015, s * (w / 2 - 0.05), 0.16, h - 0.08, 0.52, 0.54)
        for (b0, b1) in ((0.24, 0.9), (1.0, h - 0.16)):
            t.box("timber", s * 0.08, s * (w / 2 - 0.11), b0, b1, 0.54, 0.547)
        t.box("brass", s * 0.035, s * 0.055, 0.92, 1.0, 0.54, 0.565)


def washstand(x, y, z, face):
    t = At(x, y, z, face)
    t.box("oak", -0.35, 0.35, 0.74, 0.79, 0, 0.42)
    for a in (-0.33, 0.29):
        for d in (0.02, 0.36):
            t.box("timber", a, a + 0.04, 0, 0.74, d, d + 0.04)
    t.box("oak", -0.33, 0.33, 0.2, 0.23, 0.02, 0.4)
    px, pz = t.p(-0.08, 0.22)
    box("wax", px - 0.15, y + 0.79, pz - 0.15, px + 0.15, y + 0.87, pz + 0.15)
    box("blue", px - 0.12, y + 0.87, pz - 0.12, px + 0.12, y + 0.873, pz + 0.12)
    jx, jz = t.p(0.23, 0.16)
    jug(jx, y + 0.79, jz, "wax")
    t.box("linen", -0.3, -0.06, 0.42, 0.74, 0.4, 0.425)
    t.box("glass", -0.16, 0.16, 1.25, 1.72, 0, 0.02)
    for (a0, a1, b0, b1) in ((-0.2, 0.2, 1.21, 1.25), (-0.2, 0.2, 1.72, 1.76), (-0.2, -0.16, 1.21, 1.76), (0.16, 0.2, 1.21, 1.76)):
        t.box("brass", a0, a1, b0, b1, 0, 0.03)


def shelf(t, w, ys, fill):
    """boards on brackets, `fill(t, a, y)` puts a thing at each place"""
    for y in ys:
        t.box("oak", -w / 2, w / 2, y - 0.03, y, 0, 0.24)
        for s in (-1, 1):
            t.box("timber", s * (w / 2 - 0.12), s * (w / 2 - 0.16), y - 0.2, y - 0.03, 0, 0.04)
            t.box("timber", s * (w / 2 - 0.12), s * (w / 2 - 0.16), y - 0.08, y - 0.03, 0.04, 0.18)
        a = -w / 2 + 0.07
        while a < w / 2 - 0.05:
            x, z = t.p(a, 0.12)
            a += fill(x, t.y + y, z)


def crockery(x, y, z):
    r = R.random()
    if r < 0.4:
        mug(x, y, z)
        return 0.14
    if r < 0.7:
        bottle(x, y, z)
        return 0.11
    if r < 0.8:
        jug(x + 0.05, y, z)
        return 0.22
    if r < 0.9:
        for k in range(R.randrange(2, 6)):
            box("clay", x - 0.05, y + k * 0.016, z - 0.09, x + 0.12, y + k * 0.016 + 0.011, z + 0.09)
        return 0.24
    return 0.12


def window(x0, z0, x1, z1, y0, y1, curtain=None, inside=1, arch=False):
    """the leaded lights in an opening of an outside wall (its footprint
    given): a frame, a cross, panes, lead; `inside`: which way the room is
    (+1 toward +x / +z); a sill, a curtain drawn back each side"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    a0, a1 = (x0, x1) if along == "x" else (z0, z1)
    c = (z0 + z1) / 2 if along == "x" else (x0 + x1) / 2
    face = (max(z0, z1) if inside > 0 else min(z0, z1)) if along == "x" else (max(x0, x1) if inside > 0 else min(x0, x1))

    def b(m, p0, p1, q0, q1, o0, o1):
        if along == "x":
            box(m, p0, q0, c + o0, p1, q1, c + o1)
        else:
            box(m, c + o0, q0, p0, c + o1, q1, p1)
    f = 0.06
    # (no glass: the place's glass is opaque, and an open light lets the day
    # in and the fire be seen from the square; the lead keeps a body out)
    b("timber", a0, a1, y0, y0 + f, -0.04, 0.04)
    if not arch:
        b("timber", a0, a1, y1 - f, y1, -0.04, 0.04)
    b("timber", a0, a0 + f, y0, y1, -0.04, 0.04)
    b("timber", a1 - f, a1, y0, y1, -0.04, 0.04)
    m = (a0 + a1) / 2
    b("timber", m - 0.03, m + 0.03, y0, y1, -0.035, 0.035)
    ym = y0 + (y1 - y0) * 0.62
    b("timber", a0, a1, ym - 0.03, ym + 0.03, -0.035, 0.035)
    p = a0 + 0.2
    while p < a1 - 0.1:
        if abs(p - m) > 0.08:
            b("iron", p - 0.005, p + 0.005, y0, y1, -0.012, 0.012)
        p += 0.2
    q = y0 + 0.24
    while q < y1 - 0.1:
        if abs(q - ym) > 0.06:
            b("iron", a0, a1, q - 0.005, q + 0.005, -0.012, 0.012)
        q += 0.24
    # the sill inside, and out
    s = inside
    if along == "x":
        box("oak", a0 - 0.05, y0 - 0.04, face, a1 + 0.05, y0, face + s * 0.12)
    else:
        box("oak", face, y0 - 0.04, a0 - 0.05, face + s * 0.12, y0, a1 + 0.05)
    if curtain:
        for e, sg in ((a0, -1), (a1, 1)):
            for k in range(3):  # folds
                g0, g1 = e + sg * (k * 0.1 - 0.06), e + sg * (k * 0.1 + 0.04)
                o0, o1 = 0.03 + (0.03 if k % 2 else 0), 0.1 + (0.03 if k % 2 else 0)
                if along == "x":
                    box(curtain, g0, y0 - 0.25, face + s * o0, g1, y1 + 0.12, face + s * o1)
                else:
                    box(curtain, face + s * o0, y0 - 0.25, g0, face + s * o1, y1 + 0.12, g1)
        if along == "x":
            box("iron", a0 - 0.4, y1 + 0.12, face + s * 0.06, a1 + 0.4, y1 + 0.145, face + s * 0.085)
        else:
            box("iron", face + s * 0.06, y1 + 0.12, a0 - 0.4, face + s * 0.085, y1 + 0.145, a1 + 0.4)


def lantern(x, y_top, z, y, lit=True, noon=0):
    """an iron lantern hung on a chain, its flame at y (lit: it lights the room too)"""
    q = y + 0.3
    while q < y_top:
        box("iron", x - 0.008, q, z - 0.008, x + 0.008, min(y_top, q + 0.05), z + 0.008)
        box("iron", x - 0.016, q + 0.05, z - 0.005, x + 0.016, min(y_top, q + 0.09), z + 0.005)
        q += 0.09
    box("iron", x - 0.09, y - 0.13, z - 0.09, x + 0.09, y - 0.1, z + 0.09)
    box("iron", x - 0.1, y + 0.16, z - 0.1, x + 0.1, y + 0.19, z + 0.1)
    box("iron", x - 0.05, y + 0.19, z - 0.05, x + 0.05, y + 0.3, z + 0.05)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("iron", x + sx * 0.085 - 0.007, y - 0.1, z + sz * 0.085 - 0.007, x + sx * 0.085 + 0.007, y + 0.16, z + sz * 0.085 + 0.007)
    box("wax", x - 0.025, y - 0.1, z - 0.025, x + 0.025, y - 0.02, z + 0.025)
    wick(x, y - 0.02, z)
    if lit:
        light(x, y - 0.2, z, noon)


def wheel(x, y_top, z, y, r=0.85, n=8):
    """a cartwheel of candles hung on chains"""
    for k in range(24):
        a, b = 2 * math.pi * k / 24, 2 * math.pi * (k + 1) / 24
        cx, cz = x + math.cos((a + b) / 2) * r, z + math.sin((a + b) / 2) * r
        hx, hz = abs(math.sin((a + b) / 2)) * r * 0.135 + 0.03, abs(math.cos((a + b) / 2)) * r * 0.135 + 0.03
        box("timber", cx - hx, y, cz - hz, cx + hx, y + 0.08, cz + hz)
    box("timber", x - r, y + 0.01, z - 0.035, x + r, y + 0.07, z + 0.035)
    box("timber", x - 0.035, y + 0.012, z - r, x + 0.035, y + 0.072, z + r)
    rod("iron", x, y - 0.03, z, y + 0.12, 0.09)
    box("iron", x - 0.012, y + 0.12, z - 0.012, x + 0.012, y_top, z + 0.012)
    for k in range(n):
        a = 2 * math.pi * (k + 0.5) / n
        px, pz = x + math.cos(a) * r, z + math.sin(a) * r
        box("iron", px - 0.045, y + 0.08, pz - 0.045, px + 0.045, y + 0.095, pz + 0.045)
        candle(px, y + 0.095, pz, stick=False, h=pick(0.08, 0.11, 0.14))
        if R.random() < 0.5:
            box("wax", px - 0.02, y - 0.03 - R.uniform(0, 0.05), pz - 0.012, px + 0.004, y + 0.08, pz + 0.012)
    for s in (-1, 1):  # a light each side: it fills the hall under it
        light(x + s * r * 0.7, y - 0.12, z)


def door(name, x, z, along, w, y, h, hinge, swing, stock="oak"):
    """a shut door filling an opening `w` wide along x or z from its low end
    (x, z: the opening's low corner on the wall's middle line), hinged at its
    `lo` or `hi` end, opening toward +/- (`swing`) the other axis. Boards,
    ledges, straps, a ring each side."""
    n = f"door-{HOUSE['name']}-{name}"
    t = 0.035
    parts = []

    def b(tag, m, a0, a1, y0, y1, o0, o1):
        part = f"{n}-{tag}"
        parts.append(part)
        if along == "x":
            box(m, x + a0, y + y0, z + o0, x + a1, y + y1, z + o1, part)
        else:
            box(m, x + o0, y + y0, z + a0, x + o1, y + y1, z + a1, part)
    k = max(4, round(w / 0.2))
    for i in range(k):
        b(f"b{i}", stock if i % 2 else "timber", 0.012 + (w - 0.024) * i / k, 0.012 + (w - 0.024) * (i + 1) / k - 0.003, 0.015, h - 0.015, -t, t)
    for j, yy in enumerate((0.28, h - 0.42)):
        for s in (-1, 1):
            b(f"l{j}{'a' if s < 0 else 'b'}", "timber", 0.04, w - 0.04, yy, yy + 0.13, s * t, s * (t + 0.018))
            e0, e1 = (0.02, w * 0.72) if hinge == "lo" else (w * 0.28, w - 0.02)
            b(f"s{j}{'a' if s < 0 else 'b'}", "iron", e0, e1, yy + 0.045, yy + 0.085, s * (t + 0.018), s * (t + 0.026))
    r = w - 0.13 if hinge == "lo" else 0.13
    for s in (-1, 1):
        q = "a" if s < 0 else "b"
        b("p" + q, "iron", r - 0.035, r + 0.035, 0.98, 1.16, s * t, s * (t + 0.01))
        b("r" + q, "brass", r - 0.045, r + 0.045, 0.96, 0.98, s * (t + 0.01), s * (t + 0.04))
        b("u" + q, "brass", r - 0.045, r - 0.03, 0.98, 1.05, s * (t + 0.01), s * (t + 0.035))
        b("v" + q, "brass", r + 0.03, r + 0.045, 0.98, 1.05, s * (t + 0.01), s * (t + 0.035))
    # the turn: about +y by a, (dx, dz) goes to (c dx + s dz, -s dx + c dz)
    if along == "x":
        px, pz = x + (0 if hinge == "lo" else w), z
        a = -swing if hinge == "lo" else swing
    else:
        px, pz = x, z + (0 if hinge == "lo" else w)
        a = swing if hinge == "lo" else -swing
    # (open past the square, so the leaf stands clear of the way)
    doors.append(f"mech {n} hinge {','.join(parts)} {mm(px)} {mm(y)} {mm(pz)} y 0 {round(a * 1700)} 0 - 0")
    doors.append(f"use {n} door {n}")


def casing(x0, z0, x1, z1, y0, y1, side=0.06):
    """an architrave round a doorway, both faces of the wall it is cut in
    (the opening's footprint given, the wall's full thickness)"""
    if abs(x1 - x0) > abs(z1 - z0):
        for z, s in ((min(z0, z1), -1), (max(z0, z1), 1)):
            for a, b in ((x0 - 0.12, x0), (x1, x1 + 0.12)):
                box("timber", a, y0, z, b, y1 + 0.12, z + s * 0.03)
            box("timber", x0, y1, z, x1, y1 + 0.12, z + s * 0.03)
            box("oak", x0 - 0.16, y1 + 0.12, z, x1 + 0.16, y1 + 0.16, z + s * 0.055)
    else:
        for x, s in ((min(x0, x1), -1), (max(x0, x1), 1)):
            for a, b in ((z0 - 0.12, z0), (z1, z1 + 0.12)):
                box("timber", x, y0, a, x + s * 0.03, y1 + 0.12, b)
            box("timber", x, y1, z0, x + s * 0.03, y1 + 0.12, z1)
            box("oak", x, y1 + 0.12, z0 - 0.16, x + s * 0.055, y1 + 0.16, z1 + 0.16)


# ---- floors: boards over joists. `rects` less `holes`, in strips along x
def floor(top, rects, holes, thick=0.3, joists=True):
    xs = sorted({v for r in rects + holes for v in (r[0], r[2])})
    zs = sorted({v for r in rects + holes for v in (r[1], r[3])})

    def inside(x, z):
        return any(r[0] < x < r[2] and r[1] < z < r[3] for r in rects) and not any(h[0] < x < h[2] and h[1] < z < h[3] for h in holes)
    for z0, z1 in zip(zs, zs[1:]):
        run = None
        for x0, x1 in list(zip(xs, xs[1:])) + [(None, None)]:
            ok = x0 is not None and inside((x0 + x1) / 2, (z0 + z1) / 2)
            if ok and run:
                run[1] = x1
            elif ok:
                run = [x0, x1]
            elif run:
                box("timber", run[0], top - thick, z0, run[1], top - 0.03, z1)
                # the boards: 220 mm wide, broken joints, two woods
                n = max(1, round((z1 - z0) / 0.24))
                for i in range(n):
                    a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
                    x = run[0]
                    while x < run[1] - 0.01:
                        e = min(run[1], x + R.uniform(2.2, 4.4))
                        if run[1] - e < 0.6:
                            e = run[1]
                        box("oak" if R.random() < 0.16 else "boards", x, top - 0.03, a, e, top - (0.004 if R.random() < 0.3 else 0), b)
                        x = e
                run = None


def beams(x0, x1, z0, z1, y, step=1.3, along="z", d=0.2, w=0.16):
    """joists under a floor, its underside at y"""
    a0, a1 = (x0, x1) if along == "z" else (z0, z1)
    n = max(1, round((a1 - a0) / step))
    for i in range(n):
        a = a0 + (i + 0.5) * (a1 - a0) / n
        if along == "z":
            box("timber", a - w / 2, y - d, z0, a + w / 2, y, z1)
        else:
            box("timber", x0, y - d, a - w / 2, x1, y, a + w / 2)


def flags(x0, z0, x1, z1, holes=(), G=0.15):
    """worn paving, its top at G"""
    z = z0
    row = 0
    while z < z1 - 0.01:
        e = min(z1, z + 0.62)
        x = x0 - (0.45 if row % 2 else 0)
        while x < x1 - 0.01:
            f = x + R.uniform(0.7, 1.05)
            a, b = max(x0, x), min(x1, f)
            c = ((a + b) / 2, (z + e) / 2)
            if b - a > 0.02 and not any(h[0] < c[0] < h[2] and h[1] < c[1] < h[3] for h in holes):
                box("flags" if R.random() < 0.8 else "stone", a + 0.006, G - 0.05, z + 0.006, b - 0.006, G - (0.005 if R.random() < 0.25 else 0), e - 0.006)
            x = f
        z = e
        row += 1
    box("dark", x0, G - 0.052, z0, x1, G - 0.012, z1)


# ---- stairs and rails
def flight(x0, x1, z0, dz, y0, n, rise):
    """n risers from z0 along dz, the top one onto the landing"""
    for k in range(1, n):
        y = y0 + k * rise
        a, b_ = z0 + dz * (k - 1) * 0.28, z0 + dz * k * 0.28
        box("oak", x0, y - 0.045, a - dz * 0.03, x1, y, b_)
        box("timber", x0, y - rise - 0.12, a, x1, y - 0.045, b_)
    return z0 + dz * (n - 1) * 0.28


def rail(x0, z0, x1, z1, y, ends=(True, True), m="oak"):
    """a balustrade on a level edge"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    a0, a1 = (min(x0, x1), max(x0, x1)) if along == "x" else (min(z0, z1), max(z0, z1))
    c = z0 if along == "x" else x0

    def b(mt, p0, p1, q0, q1, w):
        if along == "x":
            box(mt, p0, y + q0, c - w, p1, y + q1, c + w)
        else:
            box(mt, c - w, y + q0, p0, c + w, y + q1, p1)
    b(m, a0, a1, 0.94, 1.01, 0.045)
    b("timber", a0, a1, 0.08, 0.13, 0.025)
    n = max(2, round((a1 - a0) / 0.15))
    for i in range(1, n):
        a = a0 + (a1 - a0) * i / n
        b("timber", a - 0.016, a + 0.016, 0.13, 0.94, 0.016)
        b("timber", a - 0.026, a + 0.026, 0.42, 0.6, 0.026)
    k = max(1, round((a1 - a0) / 2.4))
    for i in range(k + 1):
        if (i == 0 and not ends[0]) or (i == k and not ends[1]):
            continue
        a = a0 + (a1 - a0) * i / k
        b(m, a - 0.05, a + 0.05, 0, 1.08, 0.05)
        b("timber", a - 0.07, a + 0.07, 1.08, 1.13, 0.07)
        b(m, a - 0.045, a + 0.045, 1.13, 1.2, 0.045)


def banister(x, z0, dz, y0, n, rise):
    """the sloping rail over a flight's edge, stepped every tread"""
    for k in range(1, n):
        y = y0 + k * rise
        a, b_ = z0 + dz * (k - 1) * 0.28, z0 + dz * k * 0.28
        m = (a + b_) / 2
        box("oak", x - 0.04, y + 0.84, a - dz * 0.02, x + 0.04, y + 0.98, b_ + dz * 0.02)
        for q in (a + dz * 0.07, a + dz * 0.21):
            box("timber", x - 0.016, y, q - 0.016, x + 0.016, y + 0.84, q + 0.016)


# ---- out: the plan's lines

def finish(materials=()):
    """`materials`: (name, "matter shader", (r, g, b), jitter, density), those
    the Tower's plan does not have yet (tower-plan.py, tower-inn.py)"""
    for name, kind, (r, g, b_), jit, den in materials:
        print(f"material {name:<8} {kind:<13} {r} {g} {b_} {jit} {den}")
    for name, *_ in materials:
        print(f"matter {name} 3000 300 3000 1000 3 0")
    for l in out + doors + anchors:
        print(l)
    by = {}
    for l in out:
        m = l.split()[2]
        by[m] = by.get(m, 0) + 1
    print(len(out), "boxes", len(doors) // 2, "doors", HOUSE["lamps"], "lights", HOUSE["wicks"], "wicks", by, file=sys.stderr)
