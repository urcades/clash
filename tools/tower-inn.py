#!/usr/bin/env python3
"""The inn on Hall Square (game/models/tower-inn.txt, appended to the
tower's plan).

2026-12-23: the inn as "its own world", two or three times its size,
with real floors inside the building, stairs and doors to a body's measure,
richly furnished. It stands on the old inn's corner of Hall Square and runs
west across the lane to the great aqueduct, round one of its piers, whose
stone is its hearth, then north behind the buyer's house. Here, in game
metres (the plan's axes: x east, y up, z north, the square on its east side):

  M, the main range    x -38.3 .. -16.5, z 196.2 .. 207.8
  K, the back range    x -38.3 .. -27.5, z 207.8 .. 214.3
  the hearth's pier    x -37.9 .. -34.1, z 204.2 .. 206.8

  ground (0.15)   the taproom, open two storeys at the square's end; the
                  snug before the hearth; booths behind the pier; the bar
                  under the gallery; the stair hall and the kitchen in K
  first (4.35)    rooms 1 to 3, the bath, the bunk room, the gallery
  second (7.85)   Wenna's room, the study, rooms 4 to 7, the parlour, the
                  servants' loft; the roof over it

  A body is 0.8 m wide and 1.83 m tall: doors 1.1 by 2.15 m, stairs 175 mm
  on 280 mm, 1.35 m wide; the way through a room is never under 1 m.

  doors: `mech door-inn-<name> hinge` + `use ... door` (E, game/src/mech.rs)
  anchors: hearth-inn, hearth-inn-kitchen (fires: firelight.js), candle-inn-*
    (lamps and candles), wick-inn-* (flames only), keeper-inn, keeper-inn-*
    (town.js), inn-* (spots: seats, beds, rooms)

tools/tower-city.mjs leaves the old inn out and clears the ground (INN).

Run: python3 tools/tower-inn.py > game/models/tower-inn.txt
"""

import math
import random
import sys

R = random.Random(7)
G, F1, F2, TOP = 0.15, 4.35, 7.85, 11.2   # the floors' tops; the eaves
out, count = [], 0
doors, anchors = [], []


def mm(v):
    return int(round(v * 1000))


def box(mat, x0, y0, z0, x1, y1, z1, name="inn"):
    """a box in metres, any order; nothing under 4 mm thick"""
    global count
    a = [mm(min(x0, x1)), mm(min(y0, y1)), mm(min(z0, z1)), mm(max(x0, x1)), mm(max(y0, y1)), mm(max(z0, z1))]
    if min(a[3] - a[0], a[4] - a[1], a[5] - a[2]) < 4:
        return
    out.append(f"box {name} {mat} {' '.join(map(str, a))} {a[3] - a[0]} {a[4] - a[1]} {a[5] - a[2]} 0 0")
    count += 1


def anchor(name, x, y, z, yaw=0.0):
    anchors.append(f"anchor {name} {mm(x)} {mm(y)} {mm(z)} {mm(yaw)}")


lamps = 0


def light(x, y, z):
    global lamps
    anchor(f"candle-inn-{lamps}", x, y, z)
    lamps += 1


wicks = 0


def wick(x, y, z):
    global wicks
    anchor(f"wick-inn-{wicks}", x, y, z)
    wicks += 1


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


def lantern(x, y_top, z, y):
    """an iron lantern hung on a chain, its flame at y"""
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
    light(x, y - 0.2, z)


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
    n = f"door-inn-{name}"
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


# ==== the building ====================================================

X0, X1, Z0, Z1 = -38.3, -16.5, 196.2, 207.8     # M, outer
KX1, KZ1 = -27.5, 214.3                         # K, outer
W, I = 0.6, 0.2                                 # walls: outer, inner
XA, XB, ZA, ZB = X0 + W, X1 - W, Z0 + W, Z1 - W  # M's inside: -37.7 -17.1 196.8 207.2
KZ = KZ1 - W                                    # K's inside runs to 213.7
PIER = (-37.9, 204.2, -34.1, 206.8)             # the great pier above its base
BASE = (-38.2, 203.9, -33.8, 207.1)             # its base, to 1.2 m
H = 2.15                                        # a door's height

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


# the ground: flags in the taproom and kitchen, boards in the snug and stage
box("stone", X0 + 0.05, 0, Z0 + 0.05, X1 - 0.05, G - 0.05, Z1)
CSTAIR = (-32.4, 209.22, -31.05, 212.5)          # the cellar stair's well
for a in ((X0 + 0.05, Z1, CSTAIR[0], KZ1 - 0.05), (CSTAIR[2], Z1, KX1, KZ1 - 0.05), (CSTAIR[0], Z1, CSTAIR[2], CSTAIR[1]), (CSTAIR[0], CSTAIR[3], CSTAIR[2], KZ1 - 0.05)):
    box("stone", a[0], 0, a[1], a[2], G - 0.05, a[3])


def flags(x0, z0, x1, z1, holes=()):
    z = z0
    row = 0
    while z < z1 - 0.01:
        e = min(z1, z + 0.62)
        x = x0 - (0.45 if row % 2 else 0)
        while x < x1 - 0.01:
            f = x + R.uniform(0.7, 1.05)
            a, b = max(x0, x), min(x1, f)
            c = ((a + b) / 2, (z + e) / 2)
            if b - a > 0.02 and not any(h[0] < c[0] < h[2] and h[1] < c[1] < h[3] for h in holes if h is not CSTAIR):
                m, y = "flags" if R.random() < 0.8 else "stone", G - (0.005 if R.random() < 0.25 else 0)
                if CSTAIR in holes and a < CSTAIR[2] and b > CSTAIR[0] and z < CSTAIR[3] and e > CSTAIR[1]:  # cut to the well's edge
                    if z < CSTAIR[1]:
                        box(m, a + 0.006, G - 0.05, z + 0.006, b - 0.006, y, CSTAIR[1])
                    if e > CSTAIR[3]:
                        box(m, a + 0.006, G - 0.05, CSTAIR[3], b - 0.006, y, e - 0.006)
                    for p, q in ((a, CSTAIR[0]), (CSTAIR[2], b)):
                        if q - p > 0.02:
                            box(m, p + 0.006, G - 0.05, max(z, CSTAIR[1]) + 0.006, q - 0.006, y, min(e, CSTAIR[3]) - 0.006)
                    x = f
                    continue
                box(m, a + 0.006, G - 0.05, z + 0.006, b - 0.006, y, e - 0.006)
            x = f
        z = e
        row += 1
    w = next((h for h in holes if h is CSTAIR), None)
    for a in ([(x0, z0, x1, z1)] if w is None else [(x0, z0, w[0], z1), (w[2], z0, x1, z1), (w[0], z0, w[2], w[1]), (w[0], w[3], w[2], z1)]):
        box("dark", a[0], G - 0.052, a[1], a[2], G - 0.012, a[3])


SNUG = (-33.5, 203.9, -28.2, 207.2)
flags(XA, ZA, XB, ZB, holes=[BASE])
flags(XA, Z1, KX1, KZ, holes=[CSTAIR])

STAIR1 = [(-32.4, 209.1, -31.05, 213.7), (-31.05, 209.66, -29.7, 213.7)]
STAIR2 = [(-32.4, 209.66, -29.7, 213.7)]
VOID = (-26.6, 196.8, -17.1, 204.6)
SHR = (-28.26, 208.18, -27.46, 210.32)          # the saint's shrine on the buyer's wall
P = (PIER[0], PIER[1], PIER[2], PIER[3])
RECTS = [(XA, ZA, XB, ZB), (XA, Z1, KX1, KZ)]
floor(F1, RECTS, [VOID, P, SHR] + STAIR1)
floor(F2, RECTS, [P] + STAIR2)
floor(TOP - 0.02, RECTS, [P], thick=0.22)
# beams under them
for x0, x1, z0, z1 in ((-33.6, -26.7, 196.8, 207.2), (-37.7, -34.1, 196.8, 204.0), (-26.6, -17.1, 204.75, 207.2)):
    beams(x0, x1, z0, z1, F1 - 0.3)
beams(-37.7, -32.8, 207.8, 213.7, F1 - 0.3)
beams(-37.7, -17.1, 196.8, 201.2, F2 - 0.3, 1.45)
beams(-33.9, -17.1, 201.2, 207.2, F2 - 0.3, 1.45)
beams(-37.7, -32.8, 207.8, 213.7, F2 - 0.3)
beams(-37.7, -17.1, 196.8, 201.2, TOP - 0.24, 1.45, d=0.16)
# the hall's great beams, on posts and braces, carrying the second floor over it
for x in (-23.8, -20.3):
    box("timber", x - 0.17, F2 - 0.72, ZA, x + 0.17, F2 - 0.3, 204.6)
    for z, s in ((ZA, 1), (204.6, -1)):
        for k in range(7):
            box("timber", x - 0.1, F2 - 0.72 - 0.14 * (k + 1), z, x + 0.1, F2 - 0.72 - 0.14 * k, z + s * (1.0 - k * 0.13))
# the gallery's edge beam, and the posts it stands on along the bar
box("timber", -26.75, F1 - 0.62, 204.5, XB, F1 - 0.3, 204.75)
box("timber", -26.75, F1 - 0.62, ZA, -26.5, F1 - 0.3, 204.75)
POSTS = [(-26.62, 204.62), (-23.1, 204.62), (-19.35, 204.62), (-26.62, 200.9)]
for x, z in POSTS:
    box("timber", x - 0.13, G, z - 0.13, x + 0.13, F1 - 0.62, z + 0.13)
    box("stone", x - 0.19, G, z - 0.19, x + 0.19, G + 0.28, z + 0.19)
    box("oak", x - 0.17, F1 - 0.86, z - 0.17, x + 0.17, F1 - 0.62, z + 0.17)
    for s in (-1, 1):
        for k in range(5):
            y = F1 - 0.62 - 0.12 * (k + 1)
            r = 0.75 - k * 0.13
            if x > -26:
                box("timber", x, y, z - 0.07, x + s * r, y + 0.12, z + 0.07)
            else:
                box("timber", x - 0.07, y, z, x + 0.07, y + 0.12, z + s * r if ZA < z + s * r < 204.75 else z + s * 0.12)
for x, z in ((-26.62, 204.62), (-23.1, 204.62), (-19.35, 204.62), (-26.62, 200.9)):
    box("timber", x - 0.11, F1 - 0.3, z - 0.11, x + 0.11, F2 - 0.3, z + 0.11)

# ---- the outer walls: (low, high) heights of the storeys share their openings
# windows: (a0, a1, y0, y1, curtain, arch)
EAST = [(197.35, 198.75, 1.05, 3.35, "wine", True), (203.0, 204.3, 1.05, 3.35, None, True),
        (199.7, 202.1, 5.0, 7.1, None, False), (197.3, 198.5, 5.1, 6.9, None, False), (205.2, 206.6, 5.2, 6.8, "green", False),
        (197.9, 199.9, 8.75, 10.4, "wine", False), (201.6, 202.5, 8.75, 10.3, None, False), (204.0, 206.2, 8.55, 10.4, "blue", False)]
SOUTH = [(-22.0, -20.4, 1.05, 3.35, None, True), (-25.6, -24.0, 1.05, 3.35, None, True), (-29.3, -27.9, 1.05, 3.35, "green", True),
         (-22.0, -20.4, 5.0, 7.0, None, False), (-25.6, -24.0, 5.0, 7.0, None, False),
         (-31.9, -30.5, 5.3, 6.9, "blue", False), (-33.05, -33.0, 5.3, 5.31, None, False), (-37.2, -36.1, 5.3, 6.8, "ochre", False),
         (-36.6, -34.6, 8.7, 10.4, "green", False), (-30.5, -29.1, 8.8, 10.3, "ochre", False), (-26.4, -25.0, 8.8, 10.3, "blue", False), (-21.4, -19.6, 8.8, 10.4, "wine", False)]
SOUTH = [w for w in SOUTH if w[1] - w[0] > 0.1]
WEST = [(198.0, 199.2, 1.4, 3.2, None, True), (201.0, 202.2, 1.4, 3.2, None, True), (209.6, 211.0, 1.5, 3.2, None, False),
        (200.75, 201.65, 5.3, 6.8, None, False), (198.0, 199.2, 5.3, 6.8, "ochre", False), (202.4, 203.4, 5.9, 6.9, None, False), (209.8, 211.4, 5.3, 6.9, "linen", False),
        (198.0, 199.8, 8.7, 10.4, "green", False), (209.8, 211.4, 8.9, 10.3, None, False)]
NORTH = [(-36.2, -34.6, 1.5, 3.2, None, False), (-31.9, -30.2, 2.9 + 0.4, 5.2 + 0.4, None, False), (-36.0, -34.6, 5.3, 6.9, "linen", False),
         (-31.9, -30.2, 7.0, 9.1, None, False), (-36.0, -34.6, 8.9, 10.3, None, False)]
FRONT = (200.05, 201.85, G, 2.85)               # the double doors on the square
QUAY = (-31.65, -30.55, G, G + H)               # the quay's side door
YARD = (-29.0, -27.9, G, G + H)                 # the yard door in K
GROUND = 4.2                                    # stone below, plaster and timber above


def outer(x0, z0, x1, z1, holes, inside):
    """stone to GROUND lined with limewash on its `inside` (n s e w), limewash over it"""
    g = [h for h in holes if h[2] < GROUND]
    u = [h for h in holes if h[3] > GROUND]
    t = 0.05
    c = {"n": (x0, z1 - t, x1, z1), "s": (x0, z0, x1, z0 + t), "e": (x1 - t, z0, x1, z1), "w": (x0, z0, x0 + t, z1)}[inside]
    o = {"n": (x0, z0, x1, z1 - t), "s": (x0, z0 + t, x1, z1), "e": (x0, z0, x1 - t, z1), "w": (x0 + t, z0, x1, z1)}[inside]
    wall("stone", *o, 0, GROUND, g)
    wall("limewash", *c, 0, GROUND, g)
    wall("limewash", x0, z0, x1, z1, GROUND, TOP, u)


ho = lambda ws: [(w[0], w[1], w[2], w[3], w[5]) for w in ws]
outer(X1 - W, Z0, X1, Z1, ho(EAST) + [(FRONT[0], FRONT[1], FRONT[2], FRONT[3], True)], "w")
# (the south wall's west end meets the next pier's stone, x -38.2 .. -33.8)
outer(-33.8, Z0, X1 - W, ZA, ho(SOUTH) + [QUAY], "n")
wall("stone", X0, 196.6, -33.8, ZA - 0.05, 0, 1.2)
wall("limewash", X0, ZA - 0.05, -33.8, ZA, 0, GROUND)
wall("stone", X0, 196.3, -33.8, ZA - 0.05, 1.2, GROUND, [h for h in ho(SOUTH) if h[2] < GROUND])
wall("limewash", X0, 196.3, -33.8, ZA, GROUND, TOP, [h for h in ho(SOUTH) if h[3] > GROUND])
outer(X0, ZA, XA, KZ1, ho(WEST) + [(BASE[1], BASE[3], 0, 1.2), (PIER[1], PIER[3], 1.2, TOP)], "e")
outer(XA, KZ, KX1, KZ1, ho(NORTH) + [YARD], "s")
# the buyer's side and the party wall between the ranges
PDOOR = [(-29.6, -28.5, G, G + H), (-29.6, -28.5, F1, F1 + H), (-29.6, -28.5, F2, F2 + H)]
wall("limewash", KX1, ZB, XB, Z1, 0, TOP + 0.4)
wall("limewash", XA, ZB, KX1, Z1, 0, TOP, PDOOR)
wall("limewash", KX1 - 0.12, Z1, KX1, KZ, 0, TOP, [(SHR[1], SHR[3], 0, 5.25)])
for h in PDOOR:
    casing(h[0], ZB, h[1], Z1, h[2], h[3])
for (x0, z0, x1, z1), ws, ins in (((X1 - W, 0, X1, 0), EAST, -1), ((0, Z0, 0, ZA), SOUTH, 1), ((X0, 0, XA, 0), WEST, 1), ((0, KZ, 0, KZ1), NORTH, -1)):
    for a0, a1, y0, y1, cur, ar in ws:
        if z0 == 0:
            window(x0, a0, x1, a1, y0, y1, cur, ins, ar)
        else:
            window(a0, z0, a1, z1, y0, y1, cur, ins, ar)

# ---- outside: string course, timber frame, stone surrounds, flower boxes
box("trim", X1, GROUND - 0.12, Z0, X1 + 0.1, GROUND + 0.1, Z1)
box("trim", -33.8, GROUND - 0.12, Z0 - 0.0, X1, GROUND + 0.1, Z0 - 0.09)
box("trim", X0 - 0.1, GROUND - 0.12, 196.3, X0, GROUND + 0.1, KZ1)
box("trim", X0, GROUND - 0.12, KZ1, KX1, GROUND + 0.1, KZ1 + 0.1)


def frame(along, at, s, a0, a1, y0, y1, holes, step=1.6):
    """timbering on an outside face: sill, rail, posts and braces that miss the windows"""
    def b(p0, p1, q0, q1, o=0.045):
        if along == "x":
            box("timber", p0, q0, at, p1, q1, at + s * o)
        else:
            box("timber", at, q0, p0, at + s * o, q1, p1)
    b(a0, a1, y0, y0 + 0.2, 0.06)
    b(a0, a1, y1 - 0.22, y1, 0.06)
    for m in (7.62,):
        b(a0, a1, m, m + 0.24, 0.07)
    lv = ((y0 + 0.2, 7.62), (7.86, y1 - 0.22))
    n = max(1, round((a1 - a0) / step))
    for q0, q1 in lv:
        hs = [h for h in holes if h[2] < q1 and h[3] > q0]
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            p0, p1 = max(a0, a - 0.08), min(a1, a + 0.08)
            if any(h[0] - 0.1 < p1 and h[1] + 0.1 > p0 for h in hs):
                continue
            b(p0, p1, q0, q1)
            if i < n and R.random() < 0.6:  # a brace up to the next post
                t = 9
                w = (a1 - a0) / n
                cells = [(a + 0.08 + (w - 0.16) * k / t, q0 + (q1 - q0) * k / t) for k in range(t)]
                if not any(h[0] - 0.15 < a + w and h[1] + 0.15 > a for h in hs):
                    for c, q in cells:
                        b(c, c + (w - 0.16) / t + 0.02, q, q + (q1 - q0) / t + 0.05, 0.035)
        for h in hs:
            for a, c in ((h[0] - 0.12, h[0]), (h[1], h[1] + 0.12)):
                b(a, c, q0, q1, 0.055)
            b(h[0], h[1], h[2] - 0.12, h[2], 0.09)
            b(h[0], h[1], h[3], h[3] + 0.14, 0.07)


frame("z", X1, 1, Z0, Z1, GROUND + 0.1, TOP, ho(EAST))
frame("x", Z0, -1, -33.8, X1, GROUND + 0.1, TOP, ho(SOUTH))
frame("z", X0, -1, 196.3, 204.2, GROUND + 0.1, TOP, ho(WEST))
frame("z", X0, -1, 206.8, KZ1, GROUND + 0.1, TOP, ho(WEST))
frame("x", KZ1, 1, X0, KX1, GROUND + 0.1, TOP, ho(NORTH))


def boxed(along, at, s, a0, a1, y):
    """a window box of flowers under a sill"""
    def b(m, p0, p1, q0, q1, o0, o1):
        if along == "x":
            box(m, p0, q0, at + s * o0, p1, q1, at + s * o1)
        else:
            box(m, at + s * o0, q0, p0, at + s * o1, q1, p1)
    b("timber", a0, a1, y - 0.36, y - 0.14, 0.05, 0.32)
    b("earth", a0 + 0.03, a1 - 0.03, y - 0.14, y - 0.13, 0.08, 0.29)
    p = a0 + 0.03
    while p < a1 - 0.08:
        w = R.uniform(0.07, 0.14)
        h = R.uniform(0.06, 0.2)
        o = R.uniform(0.05, 0.16)
        b("leaf", p, min(a1, p + w), y - 0.15, y - 0.13 + h, o, o + 0.13)
        if R.random() < 0.7:
            b(pick("cloth", "ochre", "wax", "wine"), p + 0.02, p + 0.065, y - 0.13 + h, y - 0.09 + h, o + 0.04, o + 0.085)
        if R.random() < 0.3:
            b("leaf", p, p + 0.05, y - 0.5, y - 0.16, 0.32, 0.36)
        p += w * 0.8


for a0, a1, y0, *_ in EAST[2:]:
    if y0 < 9 or R.random() < 0.7:
        boxed("z", X1, 1, a0, a1, y0)
for a0, a1, y0, *_ in SOUTH[3:]:
    if R.random() < 0.7:
        boxed("x", Z0, -1, a0, a1, y0)
# stone surrounds to the ground floor's arched lights
for along, at, s, ws in (("z", X1, 1, EAST[:2]), ("x", Z0, -1, SOUTH[:3]), ("z", X0, -1, WEST[:2])):
    for a0, a1, y0, y1, *_ in ws:
        def b(p0, p1, q0, q1, o, m="trim"):
            if along == "x":
                box(m, p0, q0, at, p1, q1, at + s * o)
            else:
                box(m, at, q0, p0, at + s * o, q1, p1)
        b(a0 - 0.12, a1 + 0.12, y0 - 0.14, y0, 0.12)
        for k in range(6):
            q = y0 + (y1 - y0 - 0.5) * k / 6
            w = 0.24 if k % 2 else 0.15
            b(a0 - w, a0, q, q + (y1 - y0 - 0.5) / 6, 0.05)
            b(a1, a1 + w, q, q + (y1 - y0 - 0.5) / 6, 0.05)
        b((a0 + a1) / 2 - 0.13, (a0 + a1) / 2 + 0.13, y1, y1 + 0.34, 0.08)

# the front door: stone jambs, a pediment hood on brackets, a step, the sign
fz0, fz1 = FRONT[:2]
for a, b_ in ((fz0 - 0.34, fz0), (fz1, fz1 + 0.34)):
    box("trim", X1, 0, a, X1 + 0.16, 2.9, b_)
    box("stone", X1, 0, a - 0.05, X1 + 0.22, 0.4, b_ + 0.05)
    box("trim", X1, 2.9, a - 0.04, X1 + 0.24, 3.1, b_ + 0.04)
for k in range(5):
    q = 0.18 * k
    box("timber" if k else "trim", X1, 3.1 + k * 0.13, fz0 - 0.5 + q, X1 + 0.75 - k * 0.1, 3.23 + k * 0.13, fz1 + 0.5 - q)
box("stone", X1 - 0.6, 0, fz0, X1 + 0.02, G, fz1)
# the hanging sign: a gilt cup on a green board, off an iron arm
sx, sz, sy = X1, 202.55, 4.75
box("iron", sx, sy + 0.5, sz - 0.025, sx + 1.5, sy + 0.55, sz + 0.025)
for k in range(6):
    box("iron", sx + 0.1 * k, sy + 0.9 - k * 0.07, sz - 0.02, sx + 0.1 * k + 0.12, sy + 0.95 - k * 0.07, sz + 0.02)
for x in (sx + 0.5, sx + 1.35):
    box("iron", x - 0.012, sy + 0.36, sz - 0.012, x + 0.012, sy + 0.5, sz + 0.012)
box("timber", sx + 0.38, sy - 0.62, sz - 0.04, sx + 1.47, sy + 0.38, sz + 0.04)
for s in (-1, 1):
    box("green", sx + 0.44, sy - 0.56, sz + s * 0.04, sx + 1.41, sy + 0.32, sz + s * 0.052)
    c, z0, z1 = sx + 0.925, sz + s * 0.052, sz + s * 0.075
    box("gold", c - 0.2, sy - 0.14, z0, c + 0.2, sy + 0.2, z1)
    box("gold", c - 0.14, sy - 0.24, z0, c + 0.14, sy - 0.14, z1)
    box("gold", c - 0.04, sy - 0.4, z0, c + 0.04, sy - 0.24, z1)
    box("gold", c - 0.16, sy - 0.46, z0, c + 0.16, sy - 0.4, z1)
    for t in (-1, 1):
        box("gold", c + t * 0.2, sy + 0.1, z0, c + t * 0.3, sy + 0.14, z1)
        box("gold", c + t * 0.26, sy - 0.08, z0, c + t * 0.3, sy + 0.1, z1)
        box("gold", c + t * 0.2, sy - 0.1, z0, c + t * 0.3, sy - 0.06, z1)
    box("wine", c - 0.17, sy + 0.14, z1, c + 0.17, sy + 0.18, z1 + s * 0.004)
# lanterns by the doors
for x, z in ((X1 + 0.35, fz0 - 0.62), (X1 + 0.35, fz1 + 0.75), (QUAY[1] + 0.55, Z0 - 0.35), (YARD[0] - 0.5, KZ1 + 0.35)):
    if z > Z0 and z < Z1:
        box("iron", X1, 2.55, z - 0.02, x + 0.03, 2.59, z + 0.02)
    lantern(x, 2.56, z, 2.15)
# benches, tubs and barrels under the front windows
bench(X1 + 0.35, 0.16, 198.05, 1.5, "z")
bench(X1 + 0.35, 0.16, 203.75, 1.3, "z")
mug(X1 + 0.35, 0.62, 198.4)
barrel(X1 + 0.5, 0.16, 206.0)
barrel(X1 + 0.48, 0.16, 206.75, 0.3, 0.8)
box("oak", X1 + 0.2, 1.06, 205.7, X1 + 0.8, 1.1, 206.3)
mug(X1 + 0.5, 1.1, 206.0)

# ---- the roof: tiled courses on both slopes of M, a cross gable on K
RISE, EAVE = 0.25, 0.45
mz = (Z0 + Z1) / 2
half = (Z1 - Z0) / 2 + EAVE
ROWS = 18
arch = (PIER[0] - 0.02, PIER[1] - 0.02, PIER[2] + 0.02, PIER[3] + 0.02)
A2 = (-38.0, 193.6, -34.0, 196.4)               # the pier at the south-west corner


def course(axis, lo, hi, c0, c1, y, cuts):
    """a course of tiles lo..hi along the ridge, c0..c1 across, in lengths, missing `cuts`"""
    a = lo
    while a < hi - 0.01:
        e = min(hi, a + R.uniform(0.7, 1.5))
        if hi - e < 0.3:
            e = hi
        r = (a, c0, e, c1) if axis == "x" else (c0, a, c1, e)
        pieces = [r]
        for c in cuts:
            q = []
            for p in pieces:
                if p[2] <= c[0] or p[0] >= c[2] or p[3] <= c[1] or p[1] >= c[3]:
                    q.append(p)
                    continue
                if p[0] < c[0]: q.append((p[0], p[1], c[0], p[3]))
                if p[2] > c[2]: q.append((c[2], p[1], p[2], p[3]))
                m0, m1 = max(p[0], c[0]), min(p[2], c[2])
                if p[1] < c[1]: q.append((m0, p[1], m1, c[1]))
                if p[3] > c[3]: q.append((m0, c[3], m1, p[3]))
            pieces = q
        d = pick(0, 0, 0, 0.012, 0.02)
        for p in pieces:
            box("roof", p[0], y - 0.09, p[1], p[2], y + RISE - 0.02 - d, p[3])
        a = e


DORM = [(-20.5, 1.1), (-25.7, 1.1), (-30.2, 1.1)]   # dormers on the south slope: middle x, half width
for i in range(ROWS):
    t0, t1 = i / ROWS, (i + 1) / ROWS
    y = TOP - 0.05 + i * RISE
    run = half / ROWS
    for s in (-1, 1):
        c0 = mz + s * (half - i * run)
        c1 = mz + s * (half - (i + 1) * run - 0.2)
        lo, hi = min(c0, c1), max(c0, c1)
        cuts = [arch, A2]
        if s > 0:                                   # the buyer's wall stands above our eave: stop at it
            hi = min(hi, Z1) if i < 3 else hi
            cuts.append((-27.5, Z1, -10, 230))
        elif 2 <= i <= 7:
            cuts += [(x - w, 190, x + w, mz) for x, w in DORM]
        if hi - lo > 0.02:
            course("x", X0 - 0.3, X1 + 0.35, lo, hi, y, cuts)
yr = TOP - 0.05 + ROWS * RISE
x = X0 - 0.3
while x < X1 + 0.3:
    box("roof", x, yr - 0.12, mz - 0.17, min(X1 + 0.35, x + 0.42), yr + 0.1 - pick(0, 0.015), mz + 0.17)
    x += 0.42
# K's gable: its ridge north from M's slope
km, kh = (X0 + KX1) / 2, (KX1 - X0) / 2
KROWS = 15
for i in range(KROWS):
    y = TOP - 0.05 + i * RISE
    zin = mz + half - (y - TOP) / (ROWS * RISE) * half - 0.4   # where M's slope is at this height
    for s in (-1, 1):
        r = (kh + (0.35 if s < 0 else 0)) / KROWS
        e = kh + (0.35 if s < 0 else 0)
        c0, c1 = km + s * (e - i * r), km + s * (e - (i + 1) * r - 0.2)
        course("z", zin, KZ1 + 0.35, min(c0, c1), max(c0, c1), y, [arch])
yk = TOP - 0.05 + KROWS * RISE
box("roof", km - 0.17, yk - 0.12, mz + 1.0, km + 0.17, yk + 0.1, KZ1 + 0.35)
# the gables: M's east and west, K's north, and their bargeboards
for i in range(ROWS):
    y = TOP + i * RISE - 0.05
    w = half - EAVE - (i + 1) * half / ROWS + 0.22
    if w > 0.05:
        for x0, x1 in ((X1 - 0.4, X1), (X0, X0 + 0.4)):
            hole = 3 <= i <= 6
            zs = [(mz - w, mz + w)] if not hole else [(mz - w, mz - 0.6), (mz + 0.6, mz + w)]
            for a, b_ in zs:
                for c in ([(a, b_)] if x0 > -30 else [(a, min(b_, arch[1])), (arch[3], b_)]):
                    if c[1] - c[0] > 0.02:
                        box("limewash", x0, y, c[0], x1, y + RISE, c[1])
    for s in (-1, 1):
        c = mz + s * (half - (i + 0.5) * half / ROWS)
        box("timber", X1 + 0.3, y - 0.16, c - 0.22, X1 + 0.38, y + 0.18, c + 0.22)
for x0, x1 in ((X1 - 0.3, X1 - 0.26), (X0 + 0.26, X0 + 0.3)):
    box("glass", x0, TOP + 0.7, mz - 0.6, x1, TOP + 1.7, mz + 0.6)
    box("timber", x0 - 0.04, TOP + 0.7, mz - 0.03, x1 + 0.04, TOP + 1.7, mz + 0.03)
    box("timber", x0 - 0.04, TOP + 1.17, mz - 0.6, x1 + 0.04, TOP + 1.23, mz + 0.6)
for i in range(KROWS):
    y = TOP + i * RISE - 0.05
    w = kh - (i + 1) * kh / KROWS + 0.15
    if w > 0.05:
        box("limewash", km - w, y, KZ1 - 0.4, km + w, y + RISE, KZ1)
# dormers: a face of limewash with a light, cheeks, a little gable roof
for x, w in DORM:
    y0 = TOP + 2 * RISE - 0.05
    zf = mz - half + 2 * half / ROWS + 0.12
    ht = 1.45
    wall("limewash", x - w + 0.1, zf, x + w - 0.1, zf + 0.15, y0, y0 + ht, [(x - 0.55, x + 0.55, y0 + 0.3, y0 + 1.25)])
    for s in (-1, 1):
        box("limewash", x + s * (w - 0.1), y0, zf, x + s * (w - 0.22), y0 + ht, zf + 2.1)
        box("timber", x + s * (w - 0.1), y0, zf - 0.03, x + s * (w - 0.24), y0 + ht, zf)
    box("glass", x - 0.55, y0 + 0.3, zf + 0.07, x + 0.55, y0 + 1.25, zf + 0.085)
    box("timber", x - 0.03, y0 + 0.3, zf + 0.04, x + 0.03, y0 + 1.25, zf + 0.12)
    box("timber", x - 0.55, y0 + 0.76, zf + 0.04, x + 0.55, y0 + 0.81, zf + 0.12)
    box("timber", x - 0.62, y0 + 0.22, zf - 0.05, x + 0.62, y0 + 0.3, zf + 0.1)
    for k in range(6):
        for s in (-1, 1):
            e = w + 0.12
            box("roof", x + s * (e - k * e / 6), y0 + ht + k * 0.17 - 0.03, zf - 0.22, x + s * (e - (k + 1) * e / 6 - 0.08), y0 + ht + k * 0.17 + 0.15, zf + 2.3 + k * 0.23)
        ww = w - 0.05 - k * (w + 0.12) / 6
        if ww > 0.05:
            box("limewash", x - ww, y0 + ht + k * 0.17 - 0.03, zf, x + ww, y0 + ht + k * 0.17 + 0.14, zf + 0.15)
# chimneys: the hearth's by the pier, the kitchen's behind it
for x, z, top in ((-33.0, 206.2, 17.6), (-33.6, 210.4, 16.6)):
    box("brick", x - 0.55, TOP + 1.4, z - 0.45, x + 0.55, top, z + 0.45)
    box("trim", x - 0.65, top - 0.35, z - 0.55, x + 0.65, top - 0.18, z + 0.55)
    box("stone", x - 0.6, top, z - 0.5, x + 0.6, top + 0.1, z + 0.5)
    for s in (-1, 1):
        rod("roof", x + s * 0.27, top + 0.1, z, top + 0.55, 0.17)
        rod("dark", x + s * 0.27, top + 0.55, z, top + 0.56, 0.12)
# a vane on the front gable: a gilt cup and an arrow
vx = X1 - 0.6
box("iron", vx - 0.02, yr, mz - 0.02, vx + 0.02, yr + 1.6, mz + 0.02)
box("iron", vx - 0.6, yr + 1.05, mz - 0.012, vx + 0.6, yr + 1.09, mz + 0.012)
box("gold", vx + 0.45, yr + 0.96, mz - 0.012, vx + 0.62, yr + 1.18, mz + 0.012)
box("gold", vx - 0.14, yr + 1.2, mz - 0.03, vx + 0.14, yr + 1.45, mz + 0.03)
box("gold", vx - 0.1, yr + 1.09, mz - 0.03, vx + 0.1, yr + 1.13, mz + 0.03)

# ==== the stairs ======================================================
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


SX0, SXM, SX1 = -32.4, -31.05, -29.7
for y0, n, rise, zs in ((G, 12, 0.175, 209.1), (F1, 10, 0.175, 209.66)):
    e = flight(SXM, SX1, zs, 1, y0, n, rise)
    yl = y0 + n * rise
    box("timber", SX0, yl - 0.2, e, SX1, yl - 0.03, KZ)             # the half landing
    for k in range(5):
        a, b_ = e + (KZ - e) * k / 5, e + (KZ - e) * (k + 1) / 5
        box("oak" if k % 2 else "boards", SX0, yl - 0.03, a, SX1, yl, b_)
    flight(SX0, SXM, e, -1, yl, n, rise)
    banister(SX1 - 0.05, zs, 1, y0, n, rise)
    banister(SXM + 0.05, zs, 1, y0, n, rise)
    banister(SXM - 0.05, e, -1, yl, n, rise)
    rail(SX1 - 0.05, e, SX1 - 0.05, KZ - 0.05, yl, (True, False))
    for x, z, y in ((SX1 - 0.05, zs + 0.02, y0), (SXM, zs + 0.02, y0), (SXM, e, yl - 0.4)):   # newels
        box("oak", x - 0.065, y, z - 0.065, x + 0.065, y + (1.7 if y == yl - 0.4 else 1.3), z + 0.065)
        q = y + (1.7 if y == yl - 0.4 else 1.3)
        box("timber", x - 0.085, q, z - 0.085, x + 0.085, q + 0.05, z + 0.085)
        rod("oak", x, q + 0.05, z, q + 0.17, 0.06)
    if y0 == G:                                                     # posts under the landing
        for x in (SX0 + 0.08, SXM, SX1 - 0.08):
            box("timber", x - 0.07, G, e + 0.02, x + 0.07, yl - 0.2, e + 0.16)
    q = yl + 1.7                                                    # a sconce by the landing's window
    box("iron", SX1 - 0.32, q - 0.04, KZ - 0.16, SX1 - 0.2, q, KZ)
    candle(SX1 - 0.26, q, KZ - 0.11, True)
# the wells' rails on the two upper floors
rail(SX1 + 0.02, 209.7, SX1 + 0.02, KZ, F1, (True, False))
rail(SX1 + 0.02, 209.66, SX1 + 0.02, KZ, F2, (True, False))
rail(SXM + 0.05, 209.6, SX1 + 0.02, 209.6, F2)
# K's inner wall, and the wall the second flight climbs
KDOOR = [(207.95, 209.05, y, y + H) for y in (G, F1, F2)]
wall("limewash", -32.8, Z1, -32.6, KZ, 0, TOP, KDOOR)

for h in KDOOR:
    casing(-32.8, h[0], -32.6, h[1], h[2], h[3])
box("limewash", -32.6, 0, 209.1, SX0, TOP, KZ)

# ==== the inside walls and their doors ================================
def room_door(name, a0, a1, y, line, along, hinge, swing, stock="oak", thick=0.2):
    door(name, a0 if along == "x" else line, line if along == "x" else a0, along, a1 - a0, y, H, hinge, swing, stock)


def inner(x0, z0, x1, z1, y0, y1, ds=(), m="limewash", trim=True):
    """an inside wall, its doorways [(a0, a1)] cased, a wainscot rail each side"""
    hs = [(a0, a1, y0, y0 + H) for a0, a1 in ds]
    wall(m, x0, z0, x1, z1, y0, y1, hs)
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a0, a1 in ds:
        casing(*((a0, z0, a1, z1) if along == "x" else (x0, a0, x1, a1)), y0, y0 + H)
    # a skirting and a chair rail, missing the doorways
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a0, a1 in sorted(ds) for v in (a0 - 0.12, a1 + 0.12)] + [hi]
    for a, b_ in zip(cuts[::2], cuts[1::2]):
        if b_ - a < 0.05:
            continue
        for q0, q1, o in ((0, 0.14, 0.02), (0.92, 0.98, 0.025), (y1 - y0 - 0.1, y1 - y0, 0.04)):
            if along == "x":
                box("timber", a, y0 + q0, z0 - o, b_, y0 + q1, z1 + o)
            else:
                box("timber", x0 - o, y0 + q0, a, x1 + o, y0 + q1, b_)


C1, C2 = F2 - 0.3, TOP - 0.24       # the ceilings' undersides
# ground: the doors of the shell
# (a leaf and a half: one hold of E lets a body through)
FD = 2.15                           # its leaves' height: over a head and a step
door("front", X1 - W / 2, FRONT[0], "z", 1.2, G, FD, "lo", -1)
door("front-half", X1 - W / 2, FRONT[0] + 1.2, "z", 0.6, G, FD, "hi", -1)
box("timber", X1 - 0.42, G + FD, FRONT[0], X1 - 0.18, G + FD + 0.1, FRONT[1])      # the transom, a fanlight over it
for k in range(5):
    box("iron", X1 - 0.33, G + FD + 0.1, FRONT[0] + 0.3 + k * 0.3, X1 - 0.27, FRONT[3], FRONT[0] + 0.32 + k * 0.3)
door("quay", QUAY[0], Z0 + 0.3, "x", 1.1, G, H, "lo", 1)
door("yard", YARD[0], KZ1 - 0.3, "x", 1.1, G, H, "hi", -1)
door("stairs", PDOOR[0][0], ZB + 0.3, "x", 1.1, G, H, "hi", -1)    # (into the taproom: the hall before the stair is 1.3 m deep)
door("kitchen", -32.7, KDOOR[0][0], "z", 1.1, G, H, "lo", -1)
casing(QUAY[0], Z0, QUAY[1], ZA, G, G + H)
casing(YARD[0], KZ, YARD[1], KZ1, G, G + H)

# first floor
inner(-37.7, 200.4, -28.1, 200.6, F1, C1, [(-36.4, -35.3), (-30.2, -29.1)])     # rooms 3 and 1
inner(-33.5, ZA, -33.3, 200.4, F1, C1)
inner(-28.3, ZA, -28.1, 200.4, F1, C1)
inner(-37.7, 201.8, -29.8, 202.0, F1, C1, [(-36.0, -34.9), (-32.4, -31.3)])     # the bath and room 2
wall("limewash", -34.0, 202.0, -33.8, 204.2, F1, C1)
wall("limewash", -34.1, 206.8, -33.9, ZB, F1, C1)
wall("limewash", XA, 204.0, -34.0, 204.2, F1, C1)
inner(-30.0, 202.0, -29.8, ZB, F1, C1)
door("room-1", -30.2, 200.5, "x", 1.1, F1, H, "lo", -1)
door("room-2", -32.4, 201.9, "x", 1.1, F1, H, "hi", 1)
door("room-3", -36.4, 200.5, "x", 1.1, F1, H, "lo", -1)
door("bath", -36.0, 201.9, "x", 1.1, F1, H, "lo", 1)
door("bunks", -32.7, KDOOR[1][0], "z", 1.1, F1, H, "lo", -1)
# second floor
inner(-37.7, 201.2, -17.1, 201.4, F2, C2, [(-33.6, -32.5), (-30.0, -28.9), (-25.4, -24.3), (-22.6, -21.5)])
inner(-34.0, 202.7, -17.1, 202.9, F2, C2, [(-31.4, -30.3), (-29.6, -28.5), (-27.0, -25.9), (-20.9, -19.8)])
wall("limewash", -34.0, 202.9, -33.8, 204.2, F2, C2)
wall("limewash", -34.1, 206.8, -33.9, ZB, F2, C2)
inner(-29.9, 202.9, -29.7, ZB, F2, C2)
inner(-28.4, 202.9, -28.2, ZB, F2, C2)
inner(-23.0, 202.9, -22.8, ZB, F2, C2)
inner(-32.0, ZA, -31.8, 201.2, F2, C2)
inner(-27.9, ZA, -27.7, 201.2, F2, C2)
inner(-23.8, ZA, -23.6, 201.2, F2, C2)
door("study", -33.6, 201.3, "x", 1.1, F2, H, "lo", -1)
door("room-4", -30.0, 201.3, "x", 1.1, F2, H, "lo", -1)
door("room-5", -25.4, 201.3, "x", 1.1, F2, H, "hi", -1)
door("room-7", -22.6, 201.3, "x", 1.1, F2, H, "lo", -1, "timber")
door("wenna", -31.4, 202.8, "x", 1.1, F2, H, "hi", 1)
door("room-6", -27.0, 202.8, "x", 1.1, F2, H, "lo", 1)
door("parlour", -20.9, 202.8, "x", 1.1, F2, H, "hi", 1)
door("loft", -32.7, KDOOR[2][0], "z", 1.1, F2, H, "lo", -1)
# the gallery's balustrades over the hall
rail(-26.62, ZA + 0.02, -26.62, 204.62, F1)
rail(-26.62, 204.62, XB, 204.62, F1, (False, True))
# numbers on the room doors' lintels: brass tallies
for n, x, z, s, y in ((1, -29.65, 200.6, 1, F1), (2, -31.85, 201.8, -1, F1), (3, -35.85, 200.6, 1, F1), (4, -29.45, 201.4, 1, F2), (5, -24.85, 201.4, 1, F2), (6, -26.45, 202.7, -1, F2)):
    box("brass", x - 0.16, y + 2.17, z + s * 0.03, x + 0.16, y + 2.25, z + s * 0.042)
    for k in range(n):
        q = x - 0.022 * (n - 1) + k * 0.044
        box("dark", q - 0.009, y + 2.18, z + s * 0.042, q + 0.009, y + 2.24, z + s * 0.046)
# (the seventh room has a tally with its strokes filed off)
box("brass", -22.21, F2 + 2.17, 201.43, -21.89, F2 + 2.25, 201.442)

# ==== the great hearth, cut in the pier's east face ===================
hx0, hx1, hz0, hz1 = -35.6, -33.8, 204.55, 206.45
box("dark", hx0, 0, hz0, hx1, G, hz1)
box("dark", hx0, G, hz0, hx0 + 0.05, 1.9, hz1)
for s, z in ((1, hz0), (-1, hz1)):
    box("dark", hx0, G, z, hx1 - 0.2, 1.9, z + s * 0.04)
# the chimney piece: jambs, a great oak lintel, a corbelled hood up to the floor
for z0, z1 in ((203.95, hz0 + 0.02), (hz1 - 0.02, 207.05)):
    box("trim", -33.8, G, z0, -33.35, 1.72, z1)
    box("stone", -33.8, G, z0 - 0.02, -33.27, G + 0.3, z1 + 0.02)
    box("trim", -33.8, 1.58, z0 - 0.03, -33.22, 1.72, z1 + 0.03)
box("oak", -33.82, 1.72, 203.85, -33.2, 2.1, 207.15)
box("timber", -33.82, 2.1, 203.78, -33.02, 2.18, 207.18)        # the mantel shelf
for k in range(8):
    box("limewash", -34.1, 2.18 + k * 0.234, 204.0 + k * 0.05, -33.3 - k * 0.055, 2.414 + k * 0.234, 207.05 - k * 0.05)
box("stone", -33.8, 1.2, 203.9, -34.1, 2.2, 207.1)
box("dark", -34.4, 1.85, hz0, -33.82, 1.95, hz1)
# the hearthstone, raised a hand, its kerb worn; andirons, logs, embers, ash
box("stone", -33.8, 0.02, 203.9, -32.75, G + 0.05, 207.15)
box("trim", -32.83, 0.02, 203.88, -32.7, G + 0.075, 207.17)
for z in (205.05, 205.95):
    box("iron", -35.1, G + 0.18, z - 0.02, -34.05, G + 0.22, z + 0.02)
    box("iron", -34.09, G, z - 0.025, -34.03, G + 0.55, z + 0.025)
    box("iron", -34.11, G + 0.55, z - 0.045, -34.01, G + 0.65, z + 0.045)
    box("iron", -35.1, G, z - 0.02, -35.05, G + 0.2, z + 0.02)
box("pewter", -35.4, G, 204.7, -33.95, G + 0.05, 206.3)         # ash
for k in range(26):
    x, z = R.uniform(-35.2, -34.2), R.uniform(204.85, 206.15)
    s = R.uniform(0.03, 0.07)
    box("lamp" if R.random() < 0.6 else "dark", x - s, G + 0.05, z - s, x + s, G + 0.05 + s * 1.4, z + s)
for x, y, r in ((-34.85, 0.22, 0.09), (-34.6, 0.22, 0.1), (-34.34, 0.22, 0.08), (-34.72, 0.4, 0.09), (-34.47, 0.39, 0.085), (-34.6, 0.55, 0.075)):
    a, b_ = 204.75 + R.uniform(0, 0.15), 206.1 + R.uniform(0, 0.15)
    box("dark", x - r, G + y, a, x + r, G + y + r * 1.4, b_)
    box("timber", x - r * 0.6, G + y - r * 0.2, a - 0.02, x + r * 0.6, G + y + r * 1.65, b_ + 0.02)
    for k in range(4):
        q = R.uniform(a + 0.1, b_ - 0.2)
        box("lamp", x - r * 1.03, G + y + 0.02, q, x + r * 1.03, G + y + 0.05, q + R.uniform(0.05, 0.14))
box("iron", -34.05, 1.55, hz0, -34.0, 1.6, hz1)                 # the crane bar, a kettle and a pot on it
for z, h in ((204.95, 0.5), (206.0, 0.42)):
    box("iron", -34.035, 1.55 - h, z - 0.008, -34.015, 1.55, z + 0.008)
    rod("iron", -34.02, 1.55 - h - 0.24, z, 1.55 - h - 0.03, 0.14)
    rod("dark", -34.02, 1.55 - h - 0.03, z, 1.55 - h, 0.1)
anchor("hearth-inn", -34.2, 0.85, 205.5)
anchor("inn-hearth-warm", -32.2, G, 205.5, YAW["w"])
# the mantel's things: the clock that stopped, candles, a ship, jugs, a skull
box("timber", -33.42, 2.18, 205.3, -33.12, 2.62, 205.7)
box("oak", -33.45, 2.62, 205.26, -33.09, 2.68, 205.74)
box("wax", -33.12, 2.34, 205.37, -33.11, 2.58, 205.63)
box("dark", -33.11, 2.455, 205.495, -33.105, 2.56, 205.507)
box("dark", -33.11, 2.455, 205.42, -33.105, 2.468, 205.5)
box("brass", -33.12, 2.24, 205.46, -33.105, 2.3, 205.54)
for z in (204.1, 206.9):
    candle(-33.2, 2.18, z)
candle(-33.2, 2.18, 204.45)
jug(-33.25, 2.18, 204.8, "pewter")
jug(-33.25, 2.18, 206.55)
box("timber", -33.27, 2.22, 205.92, -33.13, 2.28, 206.34)       # a ship in full sail
box("timber", -33.21, 2.18, 206.0, -33.19, 2.22, 206.26)
for z, h in ((206.03, 0.24), (206.18, 0.3)):
    box("timber", -33.206, 2.28, z - 0.004, -33.196, 2.28 + h, z + 0.004)
    box("linen", -33.215, 2.31, z - 0.05, -33.185, 2.26 + h, z + 0.045)
# over the mantel: crossed oars, the old host's portrait
painting(At(-33.37, 2.72, 205.5, "e"), 0.8, 0.95, 0.05, "face")
# fireside: settles, armchairs, a rug, a dog's blanket, wood, irons
settle(-31.55, G, 203.55, "n", 1.9, "green")
armchair(-31.1, G, 206.6, "s", "wine")
armchair(-32.15, G, 206.62, "s", "leather")
rug(-32.6, 204.3, -30.0, 206.0, G, "wine", "ochre", "blue")
stool(-30.6, G, 204.75, 0.4)
rod("oak", -29.55, G + 0.5, 205.0, G + 0.55, 0.36)              # a round table by the fire
rod("timber", -29.55, G, 205.0, G + 0.5, 0.06)
rod("timber", -29.55, G, 205.0, G + 0.06, 0.2)
mug(-29.7, G + 0.55, 204.9)
mug(-29.4, G + 0.55, 205.15)
book(-29.5, G + 0.55, 204.8)
candle(-29.6, G + 0.55, 205.15)
chair(-28.95, G, 205.2, "w", "blue")
for k in range(4):                                              # the woodstack by the hearth
    for j in range(5 - k):
        z = 202.95 + j * 0.15 + k * 0.075
        box(pick("timber", "oak", "timber"), -33.4, G + k * 0.13, z - 0.062, -32.75 + R.uniform(-0.05, 0.03), G + k * 0.13 + 0.12, z + 0.062)
box("iron", -33.2, G, 207.0, -33.0, G + 0.03, 207.15)
for k, z in enumerate((207.05, 207.1)):
    box("iron", -33.17 + k * 0.08, G + 0.03, z, -33.155 + k * 0.08, G + 0.8, z + 0.015)
    box("brass", -33.18 + k * 0.08, G + 0.8, z - 0.005, -33.145 + k * 0.08, G + 0.86, z + 0.02)
box("ochre", -30.3, G + 0.03, 206.35, -29.4, G + 0.07, 206.95)   # the dog's blanket, and the dog asleep on it
box("timber", -30.15, G + 0.07, 206.45, -29.6, G + 0.25, 206.8)
box("timber", -29.68, G + 0.07, 206.35, -29.45, G + 0.2, 206.6)
box("dark", -29.48, G + 0.1, 206.38, -29.43, G + 0.15, 206.44)
box("oak", -29.72, G + 0.18, 206.52, -29.62, G + 0.225, 206.64)
box("timber", -30.25, G + 0.07, 206.35, -30.15, G + 0.12, 206.75)
box("wax", -29.9, G + 0.07, 206.38, -29.7, G + 0.13, 206.46)
# the usher's place, and where they set you back down
anchor("keeper-usher", -28.75, G, 203.4, YAW["w"])
anchor("usher-back", -30.4, G, 202.4, YAW["e"])

# ==== the taproom =====================================================
# the bar: a counter under the gallery's edge, 1.08 m, its brass rail, its shelves
BX0, BX1, BZ = -27.2, -19.6, 205.05
box("timber", BX0, G, BZ - 0.2, BX1, G + 1.0, BZ + 0.22)
box("oak", BX0 - 0.08, G + 1.0, BZ - 0.36, BX1 + 0.08, G + 1.07, BZ + 0.28)
box("oak", BX0 - 0.05, G + 0.94, BZ - 0.3, BX1 + 0.05, G + 1.0, BZ + 0.25)
n = 10
for i in range(n):                                              # its panels
    a, b_ = BX0 + (BX1 - BX0) * i / n + 0.05, BX0 + (BX1 - BX0) * (i + 1) / n - 0.05
    box("oak", a, G + 0.16, BZ - 0.22, b_, G + 0.88, BZ - 0.2)
    box("timber", a + 0.07, G + 0.24, BZ - 0.227, b_ - 0.07, G + 0.8, BZ - 0.215)
    box("green", a + 0.1, G + 0.27, BZ - 0.231, b_ - 0.1, G + 0.77, BZ - 0.22)
box("brass", BX0, G + 0.17, BZ - 0.42, BX1, G + 0.205, BZ - 0.385)
for i in range(6):
    x = BX0 + 0.1 + (BX1 - BX0 - 0.2) * i / 5
    box("brass", x - 0.015, G, BZ - 0.415, x + 0.015, G + 0.17, BZ - 0.39)
box("timber", BX0, G, BZ + 0.22, BX0 + 0.2, G + 1.0, 206.2)     # its return, a flap open past it
box("oak", BX0 - 0.08, G + 1.0, BZ + 0.2, BX0 + 0.28, G + 1.07, 206.25)
for i in range(9):
    if i not in (4,):
        stool(BX0 + 0.55 + i * 0.83, G, BZ - 0.66, 0.72, 0.17)
q = G + 1.07
for i in range(13):
    x = BX0 + 0.4 + i * 0.56
    r = R.random()
    z = BZ + R.uniform(-0.2, 0.0)
    if r < 0.55:
        mug(x, q, z)
    elif r < 0.7:
        bowl(x, q, z, pick("wine", "ochre"))
    elif r < 0.85:
        plate(x, q, z)
candle(-26.3, q, BZ + 0.12, True)
candle(-22.0, q, BZ + 0.14, True)
candle(-20.2, q, BZ + 0.12)
box("clay", -24.9, q, BZ - 0.02, -24.65, q + 0.03, BZ + 0.2)     # a loaf under the knife, the till, the ledger
loaf(-24.0, q + 0.02, BZ + 0.05)
box("oak", -24.22, q, BZ - 0.08, -23.78, q + 0.02, BZ + 0.18)
book(-23.1, q, BZ + 0.05, True)
box("brass", -21.55, q, BZ - 0.02, -21.15, q + 0.22, BZ + 0.2)
box("timber", -21.52, q + 0.02, BZ - 0.03, -21.18, q + 0.1, BZ - 0.02)
box("brass", -22.62, q, BZ + 0.07, -22.52, q + 0.05, BZ + 0.17)  # the bell
# the back bar: casks on their stillage below, bottles above, glasses, plates
t = At(-23.5, G, ZB, "s")
box("timber", -26.9, G, ZB - 0.55, -19.9, G + 0.16, ZB)
for i in range(11):
    a = -3.15 + i * 0.62
    cask(t, a, 0.2, 0.62, 0.24, 0.58)
for a in (-3.45, 3.45, -1.15, 1.15):
    t.box("timber", a - 0.05, a + 0.05, 0.16, 3.3, 0, 0.3)
t.box("oak", -3.5, 3.5, 0.82, 0.87, 0, 0.4)
for k, y in enumerate((1.3, 1.7, 2.1, 2.5)):
    t.box("oak", -3.45, 3.45, y - 0.03, y, 0, 0.28)
    a = -3.35
    while a < 3.35:
        if min(abs(a - v) for v in (-3.45, 3.45, -1.15, 1.15)) < 0.1 or (k < 2 and abs(a) < 0.62):
            a += 0.08
            continue
        x, z = t.p(a, 0.14)
        a += crockery(x, G + y, z)
a = -3.35
while a < 3.35:
    x, z = t.p(a, 0.16)
    a += crockery(x, G + 0.87, z)
t.box("timber", -3.55, 3.55, 2.9, 3.05, 0, 0.36)
t.box("glass", -0.55, 0.55, 1.28, 2.0, 0.0, 0.03)               # a mirror among them, a boar's tusk on it
for (a0, a1, b0, b1) in ((-0.62, 0.62, 1.22, 1.28), (-0.62, 0.62, 2.0, 2.07), (-0.62, -0.55, 1.22, 2.07), (0.55, 0.62, 1.22, 2.07)):
    t.box("gold", a0, a1, b0, b1, 0, 0.05)
for i in range(12):                                             # tankards hung off the gallery's edge beam
    x = -26.0 + i * 0.5
    if min(abs(x - p[0]) for p in POSTS) < 0.3:
        continue
    y = F1 - 0.62
    box("iron", x - 0.006, y - 0.07, 204.9, x + 0.006, y, 204.91)
    m = pick("pewter", "pewter", "clay", "brass")
    box(m, x - 0.045, y - 0.2, 204.86, x + 0.045, y - 0.07, 204.95)
# the tab board, chalked; the notice board of bills by the door
t = At(-27.45, G + 1.25, ZB, "s")
t.box("timber", -0.5, 0.5, 0, 1.2, 0, 0.04)
t.box("dark", -0.44, 0.44, 0.06, 1.14, 0.04, 0.05)
for r in range(8):
    y = 1.03 - r * 0.12
    t.box("wax", -0.4, -0.4 + R.uniform(0.16, 0.3), y, y + 0.02, 0.05, 0.054)
    for k in range(R.randrange(1, 9)):
        a = 0.0 + k * 0.045
        t.box("wax", a, a + 0.01, y - 0.02, y + 0.05, 0.05, 0.054)
t = At(XB, G + 1.15, 202.42, "w")
anchor("keeper-inn", -25.0, G, 205.95, YAW["s"])
anchor("keeper-inn-barkeep", -21.6, G, 205.95, YAW["s"])
for k, x in enumerate((-26.0, -24.3, -22.6, -20.8)):
    anchor(f"inn-bar-{k}", x, G, BZ - 1.1, YAW["n"])
# a cellar trap behind the bar, ringed and barred
box("oak", -23.9, G, 206.05, -22.9, G + 0.02, 206.6)
for x in (-23.75, -23.1):
    box("iron", x, G + 0.02, 206.05, x + 0.05, G + 0.028, 206.6)
box("iron", -23.5, G + 0.02, 206.12, -23.3, G + 0.04, 206.16)

# the hall: long tables, a cartwheel of candles over each end, straw, a cat
table(-23.8, G, 198.35, 3.4, 0.86, "x", cloth=None)
table(-23.8, G, 201.75, 3.4, 0.86, "x", cloth="linen")
for z in (198.35, 201.75):
    for s in (-1, 1):
        bench(-23.8, G, z + s * 0.72, 3.1)
    candle(-23.8 + 0.1, G + 0.768, z, True)
    candle(-24.9, G + 0.768, z)
    candle(-22.7, G + 0.768, z)
    loaf(-23.35, G + 0.768, z, 0.13)
    jug(-24.35, G + 0.768, z + 0.02, "pewter")
for i, (x, z, f) in enumerate(((-24.8, 197.63, "n"), (-23.2, 197.63, "n"), (-22.7, 199.07, "s"), (-24.4, 201.03, "n"), (-23.0, 202.47, "s"), (-24.9, 202.47, "s"))):
    anchor(f"inn-seat-{i}", x, G, z, YAW[f])
for x, z in ((-20.35, 202.6),):                                 # a round table by the door side
    rod("oak", x, G + 0.72, z, G + 0.77, 0.46)
    rod("timber", x, G, z, G + 0.72, 0.075)
    rod("timber", x, G, z, G + 0.07, 0.27)
    candle(x, G + 0.77, z)
    mug(x - 0.25, G + 0.77, z + 0.1)
    mug(x + 0.22, G + 0.77, z - 0.18)
    plate(x + 0.05, G + 0.77, z + 0.28)
stool(-21.0, G, 202.7)
stool(-20.3, G, 201.95)
stool(-20.35, G, 203.1)          # (tucked in: the way along the bar)
anchor("inn-seat-6", -21.0, G, 202.7, YAW["e"])
wheel(-23.8, F2 - 0.3, 200.05, 3.45, 0.95, 10)
wheel(-19.4, F2 - 0.3, 201.2, 3.6, 0.8, 8)
for k in range(70):                                             # straw and rushes underfoot
    x, z = R.uniform(-26.3, -17.4), R.uniform(197, 204.2)
    l = R.uniform(0.05, 0.16)
    a = R.random() < 0.5
    box("straw", x, G, z, x + (l if a else 0.012), G + 0.005, z + (0.012 if a else l))
# the stage in the south-east corner: a dais, a stool, a lute, a drum, a curtain
box("timber", -20.6, G, ZA, XB, G + 0.24, 199.35)
for k in range(11):
    box("boards" if k % 3 else "oak", -20.6 + k * 0.318, G + 0.24, ZA, -20.6 + (k + 1) * 0.318, G + 0.28 - (0.004 if k % 2 else 0), 199.38)
box("oak", -20.66, G + 0.2, 199.33, XB, G + 0.28, 199.41)
stool(-18.9, G + 0.28, 198.1, 0.5)
t = At(-18.05, G + 0.28, ZA + 0.16, "n")                         # the lute leans on the wall
t.box("oak", -0.17, 0.17, 0.02, 0.4, 0, 0.14)
t.box("oak", -0.11, 0.11, 0.4, 0.48, 0.01, 0.12)
t.box("dark", -0.05, 0.05, 0.22, 0.32, 0.14, 0.144)
t.box("timber", -0.025, 0.025, 0.48, 0.95, 0.05, 0.09)
t.box("timber", -0.05, 0.05, 0.95, 1.08, 0.0, 0.07)
for a in (-0.015, 0, 0.015):
    t.box("wax", a - 0.002, a + 0.002, 0.12, 0.95, 0.144, 0.149)
rod("cloth", -17.6, G + 0.28, 198.9, G + 0.7, 0.24)
for y in (0.3, 0.64):
    rod("brass", -17.6, G + y, 198.9, G + y + 0.03, 0.25)
rod("wax", -17.6, G + 0.7, 198.9, G + 0.71, 0.22)
for z in (199.25, 198.5):
    candle(-20.4, G + 0.28, z, z > 199)
candle(-17.35, G + 0.28, 199.2)
anchor("inn-stage", -18.9, G + 0.28, 198.55, YAW["n"])
# banners of the old guilds down the hall's walls, shields between
for z, m, m2 in ((198.98, "wine", "ochre"), (204.5, "blue", "linen")):
    t = At(XB, 3.6, z if z < 204 else 202.45, "w")
    t.box("timber", -0.42, 0.42, 3.05, 3.1, 0.02, 0.07)
    t.box(m, -0.36, 0.36, 0.9, 3.06, 0.03, 0.05)
    t.box(m2, -0.3, 0.3, 1.0, 1.06, 0.05, 0.056)
    t.box(m2, -0.3, 0.3, 2.85, 2.91, 0.05, 0.056)
    t.box(m2, -0.05, 0.05, 1.3, 2.6, 0.05, 0.058)
    t.box(m2, -0.2, 0.2, 2.1, 2.2, 0.05, 0.058)
    for k in range(4):
        t.box(m2, -0.36 + k * 0.2, -0.24 + k * 0.2, 0.8, 0.9, 0.03, 0.05)
t = At(-23.0, 0, ZA, "n")                                       # a painted shield, crossed oars, over the hall's south windows
for k in range(6):
    t.box("green", -0.32 + k * 0.03 * (k > 2), 0.32 - k * 0.03 * (k > 2), 4.75 - k * 0.12, 4.87 - k * 0.12, 0.02, 0.06)
t.box("gold", -0.05, 0.05, 4.2, 4.8, 0.06, 0.07)
t.box("gold", -0.22, 0.22, 4.52, 4.6, 0.06, 0.07)
for s in (-1, 1):
    for k in range(12):
        t.box("oak", s * (-0.9 + k * 0.15), s * (-0.75 + k * 0.15) + 0.02, 4.1 + k * 0.08, 4.18 + k * 0.08, 0.0, 0.02)
# by the door: coat pegs, the bills, a boot scraper, umbrellas of the day (staves)
pegs(At(XB, G, 202.42, "w"), 0.95, ["cloak", "hat", "cloak"])
t = At(-26.62, G + 1.0, 200.9 - 0.13, "s")
t.box("timber", -0.55, 0.55, 0.1, 1.15, 0, 0.04)
t.box("boards", -0.5, 0.5, 0.15, 1.1, 0.04, 0.048)
for (a, y, w, h, m) in ((-0.44, 0.7, 0.24, 0.34, "wax"), (-0.15, 0.62, 0.3, 0.42, "linen"), (0.2, 0.75, 0.22, 0.28, "wax"), (-0.4, 0.22, 0.3, 0.38, "linen"), (-0.03, 0.2, 0.2, 0.33, "ochre"), (0.21, 0.25, 0.25, 0.4, "wax")):
    t.box(m, a, a + w, y, y + h, 0.048, 0.053)
    t.box("dark", a + 0.04, a + w - 0.04, y + h - 0.07, y + h - 0.035, 0.053, 0.056)
    for k in range(int((h - 0.12) / 0.045)):
        t.box("pewter", a + 0.03, a + w - pick(0.03, 0.05, 0.1), y + 0.03 + k * 0.045, y + 0.042 + k * 0.045, 0.053, 0.056)
    t.box("cloth", a + w / 2 - 0.01, a + w / 2 + 0.01, y + h - 0.02, y + h, 0.053, 0.062)
anchor("inn-bills", -26.62, G, 200.0, YAW["n"])
rod("iron", -17.45, G, 199.72, G + 0.5, 0.13)
for dx, dz, h in ((-0.04, 0.0, 1.5), (0.05, 0.04, 1.35), (0.0, -0.05, 1.62)):
    box("timber", -17.45 + dx - 0.014, G + 0.05, 199.72 + dz - 0.014, -17.45 + dx + 0.014, G + h, 199.72 + dz + 0.014)
rug(-18.9, 200.1, -17.2, 201.8, G, "leather", "ochre", "timber")
# the low end: a window table, the quay door, the gaming table
table(-28.6, G, 198.0, 1.3, 0.75, "x", True)
bench(-28.6, G, 197.2, 1.3)
chair(-28.6, G, 198.65, "s")
candle(-28.35, G + 0.76, 198.0, True)
anchor("inn-seat-7", -28.6, G, 197.2, YAW["n"])
x, z = -30.6, 200.4                                             # a gameboard, a hand half played, coins
rod("oak", x, G + 0.71, z, G + 0.76, 0.5)
rod("timber", x, G, z, G + 0.71, 0.08)
rod("timber", x, G, z, G + 0.07, 0.3)
box("timber", x - 0.2, G + 0.76, z - 0.2, x + 0.2, G + 0.775, z + 0.2)
for i in range(6):
    for j in range(6):
        if (i + j) % 2:
            box("wax", x - 0.18 + i * 0.06, G + 0.775, z - 0.18 + j * 0.06, x - 0.12 + i * 0.06, G + 0.78, z - 0.12 + j * 0.06)
        if R.random() < 0.3:
            box(pick("dark", "linen"), x - 0.165 + i * 0.06, G + 0.78, z - 0.165 + j * 0.06, x - 0.135 + i * 0.06, G + pick(0.8, 0.82, 0.84), z - 0.135 + j * 0.06)
mug(x - 0.35, G + 0.76, z + 0.1)
mug(x + 0.33, G + 0.76, z - 0.12)
for k in range(7):
    a, b_ = R.uniform(-0.12, 0.12), R.uniform(0.26, 0.38)
    box("gold", x + a, G + 0.76, z + b_, x + a + 0.022, G + 0.765 + 0.004 * R.randrange(4), z + b_ + 0.022)
chair(x - 0.8, G, z, "e")
chair(x + 0.8, G, z, "w")
stool(x, G, z - 0.78)
anchor("inn-seat-8", x - 0.8, G, z, YAW["e"])
anchor("inn-seat-9", x + 0.8, G, z, YAW["w"])
lantern(x, F1 - 0.5, z, 2.45)
lantern(-28.4, F1 - 0.5, 202.6, 2.5)
barrel(-32.3, G, 197.2)
barrel(-33.0, G, 197.25, 0.3, 0.82)
barrel(-32.95, G + 0.82, 197.25, 0.24, 0.55)
painting(At(-27.35, G, ZA, "n"), 0.62, 0.5, 1.5, "ship")
# the back booths, behind the pier: high partitions, one lamp, one that sees both doors
for i, z in enumerate((197.75, 200.1, 202.45)):
    table(-36.6, G, z, 1.5, 0.75, "x", i != 1)
    for s in (-1, 1):
        zz = z + s * 0.72
        bench(-36.6, G, zz, 1.6)
        t = At(-36.6, G, zz + s * 0.2, "n" if s < 0 else "s")
        for k in range(7):
            t.box("oak" if k % 2 else "boards", -1.1 + k * 0.26, -0.84 + k * 0.26, 0, 1.45, -0.03, 0.03)
        t.box("timber", -1.1, 0.75, 1.45, 1.53, -0.05, 0.05)
        t.box(pick("green", "wine", "blue"), -0.78, 0.72, 0.46, 0.52, 0.06, 0.32)
    if i != 2:
        candle(-37.2, G + 0.76, z, i == 0)
    anchor(f"inn-booth-{i}", -36.4, G, z + 0.72, YAW["s"])
bottle(-36.2, G + 0.76, 200.05, "glass")
mug(-36.4, G + 0.76, 200.3, "clay")
lantern(-34.6, F1 - 0.5, 200.1, 2.55)
painting(At(XA, G, 200.1, "e"), 0.5, 0.6, 1.62, "face")
rug(-34.0 + 0.1, 198.0, -33.0, 202.0, G, "blue", "linen", "wine")

# ==== the stair hall and the kitchen ==================================
rug(-31.6, 208.0, -28.4, 209.0, G, "green", "ochre", "wine")
lantern(-29.0, F1 - 0.3, 208.5, 2.75)
t = At(-28.8, G, 212.6, "w")
chest(-28.0, G, 211.6, "w", 0.9)
pegs(At(KX1 - 0.12, G, 211.7, "w"), 1.5, ["cloak", "bag", "hat", "cloak"])
boots(-28.1, G, 212.35, "w")
boots(-28.1, G, 212.7, "w")
for i in range(3):                                              # under the stair: kegs, a broom
    barrel(-30.75 + 0.62 * i, G, 213.3, 0.28, 0.72)
candle(-28.05, G + 0.5, 211.4)
# (the kitchen, x -37.7 .. -32.8, z 207.8 .. 213.7): the range against the party wall
box("brick", -37.4, G, Z1, -34.0, G + 0.72, 208.75)
box("stone", -37.45, G + 0.72, Z1, -33.95, G + 0.8, 208.82)
for x0, x1 in ((-37.4, -37.05), (-34.35, -34.0)):
    box("brick", x0, G + 0.8, Z1, x1, G + 1.95, 208.75)
box("oak", -37.5, G + 1.95, Z1, -33.9, G + 2.2, 208.85)
for k in range(6):
    box("brick", -37.4 + k * 0.1, G + 2.2 + k * 0.27, Z1, -34.0 - k * 0.1, G + 2.47 + k * 0.27, 208.75 - k * 0.09)
box("dark", -37.05, G + 0.8, Z1 + 0.0, -34.35, G + 1.95, Z1 + 0.03)
for k in range(30):
    x, z = R.uniform(-36.9, -35.0), R.uniform(208.0, 208.55)
    s = R.uniform(0.025, 0.055)
    box("lamp" if R.random() < 0.65 else "dark", x - s, G + 0.8, z - s, x + s, G + 0.8 + s * 1.6, z + s)
box("iron", -37.0, G + 1.05, 208.0, -34.9, G + 1.08, 208.03)
box("iron", -37.0, G + 1.05, 208.52, -34.9, G + 1.08, 208.55)
rod("iron", -36.4, G + 1.08, 208.28, G + 1.45, 0.24)            # the cauldron and the pans
rod("wine", -36.4, G + 1.45, 208.28, G + 1.455, 0.2)
box("oak", -36.36, G + 1.4, 208.3, -36.33, G + 1.8, 208.33)
rod("copper", -35.6, G + 1.08, 208.28, G + 1.26, 0.17)
rod("iron", -34.65, G + 0.8, 208.25, G + 0.98, 0.15)
anchor("hearth-inn-kitchen", -35.9, G + 1.15, 208.3)
box("iron", -34.7, G + 0.12, 208.75, -34.15, G + 0.55, 208.78)  # the bread oven's door
box("iron", -36.9, G + 0.12, 208.75, -36.3, G + 0.55, 208.78)
for i in range(7):                                              # ladles, a pan rack
    x = -37.0 + i * 0.43
    box("copper" if i % 2 else "iron", x - 0.012, G + 1.72, 208.86, x + 0.012, G + 2.06, 208.88)
    box("copper" if i % 2 else "iron", x - 0.05 - 0.03 * (i % 3), G + 1.55, 208.86, x + 0.05 + 0.03 * (i % 3), G + 1.72, 208.89)
# the work table: dough, a cleaver, onions, a goose
table(-35.1, G, 211.0, 2.4, 0.95, "x", False)
ty = G + 0.76
box("wax", -36.0, ty, 210.7, -35.3, ty + 0.012, 211.3)
box("bread", -35.85, ty + 0.012, 210.85, -35.55, ty + 0.1, 211.12)
loaf(-35.0, ty, 210.75)
loaf(-35.0, ty, 210.95, 0.13)
box("pewter", -34.75, ty, 211.1, -34.5, ty + 0.01, 211.2)
box("timber", -34.5, ty, 211.13, -34.38, ty + 0.025, 211.17)
for k in range(9):
    x, z = -34.5 + R.uniform(-0.2, 0.25), 210.8 + R.uniform(-0.12, 0.12)
    box(pick("ochre", "wine", "leaf"), x - 0.032, ty, z - 0.032, x + 0.032, ty + 0.06, z + 0.032)
bowl(-34.2, ty, 211.15, "ochre")
candle(-35.25, ty, 211.35, True)
t = At(XA, G, 212.7, "e")                                       # the dresser and its plates
t.box("timber", -0.75, 0.75, 0, 0.9, 0, 0.5)
t.box("oak", -0.8, 0.8, 0.9, 0.95, 0, 0.55)
for s in (-1, 1):
    t.box("oak", s * 0.04, s * 0.7, 0.1, 0.8, 0.5, 0.515)
    t.box("brass", s * 0.08, s * 0.11, 0.45, 0.5, 0.515, 0.535)
    t.box("timber", s * 0.72, s * 0.78, 0.95, 2.1, 0, 0.26)
for y in (1.35, 1.72, 2.08):
    t.box("oak", -0.75, 0.75, y - 0.03, y, 0, 0.26)
for y in (1.35, 1.72):
    for k in range(5):
        a = -0.58 + k * 0.29
        m = pick("wax", "blue", "pewter")
        t.box(m, a - 0.12, a + 0.12, y + 0.04, y + 0.22, 0.03, 0.05)
        t.box(m, a - 0.08, a + 0.08, y, y + 0.26, 0.03, 0.05)
for k in range(5):
    x, z = t.p(-0.6 + k * 0.28, 0.3)
    crockery(x, G + 0.95, z)
box("stone", -36.2, G, 213.15, -34.6, G + 0.9, KZ)              # the stone sink under the window, the pump
box("dark", -36.05, G + 0.899, 213.25, -34.75, G + 0.904, KZ - 0.08)
box("iron", -34.5, G + 0.0, 213.4, -34.4, G + 1.4, 213.5)
box("iron", -34.8, G + 1.2, 213.42, -34.4, G + 1.27, 213.48)
plate(-35.9, G + 0.905, 213.4, False)
plate(-35.88, G + 0.92, 213.42, False)
for i, (x, z) in enumerate(((-33.3, 213.2), (-33.35, 212.5))):  # sacks of flour, a crate of roots
    box("linen", x - 0.24, G, z - 0.24, x + 0.24, G + 0.5, z + 0.24)
    box("linen", x - 0.17, G + 0.5, z - 0.17, x + 0.17, G + 0.62, z + 0.17)
    box("oak", x - 0.05, G + 0.62, z - 0.05, x + 0.05, G + 0.7, z + 0.05)
box("oak", -33.6, G, 211.7, -33.05, G + 0.35, 212.15)
for k in range(12):
    x, z = R.uniform(-33.5, -33.15), R.uniform(211.8, 212.05)
    box(pick("ochre", "leaf", "bread"), x - 0.05, G + 0.35, z - 0.05, x + 0.05, G + 0.35 + R.uniform(0.02, 0.07), z + 0.05)
box("timber", -36.6, 3.2, 211.5, -33.6, 3.24, 211.54)           # hams, herbs, garlic off a bar
for i in range(9):
    x = -36.4 + i * 0.33
    k = i % 3
    box("iron", x - 0.005, 3.0, 211.515, x + 0.005, 3.2, 211.525)
    if k == 0:
        box("wine", x - 0.09, 2.62, 211.43, x + 0.09, 2.92, 211.61)
        box("bread", x - 0.06, 2.92, 211.46, x + 0.06, 3.02, 211.58)
    elif k == 1:
        box("leaf", x - 0.08, 2.72, 211.44, x + 0.08, 3.0, 211.6)
        box("leaf", x - 0.05, 2.62, 211.47, x + 0.05, 2.72, 211.57)
    else:
        for j in range(4):
            box("wax", x - 0.04, 2.66 + j * 0.085, 211.48, x + 0.04, 2.73 + j * 0.085, 211.56)
anchor("keeper-inn-cook", -35.1, G, 209.75, YAW["s"])
lantern(-34.2, F1 - 0.5, 212.3, 2.6)

# ==== the first floor =================================================
rug(-29.3, 203.0, -27.3, 206.2, F1, "wine", "ochre", "green")    # the landing over the bar
settle(-29.65, F1, 204.6, "e", 1.7, "blue")
lantern(-28.2, C1, 204.4, F1 + 2.2)
for x in (-25.0, -21.4):                                        # little tables over the hall
    rod("oak", x, F1 + 0.7, 205.9, F1 + 0.75, 0.4)
    rod("timber", x, F1, 205.9, F1 + 0.7, 0.07)
    rod("timber", x, F1, 205.9, F1 + 0.06, 0.24)
    chair(x - 0.72, F1, 205.95, "e")
    chair(x + 0.72, F1, 205.95, "w")
    candle(x, F1 + 0.75, 205.9, True)
    mug(x + 0.2, F1 + 0.75, 205.75)
    plate(x - 0.18, F1 + 0.75, 206.05)
for i, (x, k) in enumerate(((-27.2, "land"), (-23.2, "face"), (-19.8, "ship"))):
    painting(At(x, F1, ZB, "s"), 0.8, 0.62, 1.45, k)
box("oak", -18.3, F1, 206.3, XB, F1 + 0.45, ZB)                  # a window seat at its end
box("blue", -18.25, F1 + 0.45, 206.32, XB, F1 + 0.52, ZB)
anchor("inn-gallery-0", -25.0, F1, 205.2, YAW["s"])
anchor("inn-gallery-1", -21.4, F1, 205.2, YAW["s"])
rug(-37.4, 200.8, -28.4, 201.6, F1, "blue", "linen", "wine")
lantern(-33.9, C1, 201.2, F1 + 2.25)
rug(-31.8, 208.1, -28.4, 208.95, F1, "green", "ochre", "wine")
lantern(-29.0, C1, 208.6, F1 + 2.3)


def guest(n, y, bx, bz, face, bw, blanket, made, wash, robe, rugbox, trunk, cndl, sit, anchor_at, picture):
    """a guest's room: a bed, a stand to wash at, a wardrobe, a rug, a trunk, a candle"""
    bed(bx, y, bz, face, bw, blanket, made)
    washstand(wash[0], y, wash[1], wash[2])
    if robe:
        wardrobe(robe[0], y, robe[1], robe[2])
    rug(*rugbox, y, pick("wine", "green", "blue"), "linen", "ochre")
    chest(trunk[0], y, trunk[1], trunk[2], 0.85)
    x, z = cndl                                                 # a bedside stand
    box("oak", x - 0.2, y + 0.5, z - 0.2, x + 0.2, y + 0.54, z + 0.2)
    box("timber", x - 0.17, y, z - 0.17, x + 0.17, y + 0.5, z + 0.17)
    box("oak", x - 0.13, y + 0.28, z - 0.175, x + 0.13, y + 0.44, z + 0.175)
    candle(x, y + 0.54, z, True)
    if sit:
        chair(sit[0], y, sit[1], sit[2], pick("green", "wine", "blue"))
    if picture:
        painting(At(*picture[:1], y, picture[1], picture[2]), 0.6, 0.48, 1.5, picture[3])
    anchor(f"inn-bed-{n}", anchor_at[0], y, anchor_at[1], anchor_at[2])


guest(1, F1, -32.35, ZA + 0.02, "n", 1.15, "blue", True, (-28.3, 198.0, "w"), (-32.7, 200.4 - 0.0, "s"), (-31.6, 197.4, -29.4, 199.4), (-29.2, 197.15, "n"), (-31.5, 197.05), (-28.75, 199.3, "w"), (-31.2, 198.2, YAW["w"]), (-33.3, 199.2, "e", "land"))
guest(2, F1, -32.9, ZB - 0.02, "s", 1.4, "wine", True, (-30.0, 203.2, "w"), (-33.55, 203.0, "e"), (-32.0, 203.0, -30.4, 206.0), (-30.4, 205.3, "w"), (-31.95, 206.95), (-30.5, 206.6, "w"), (-31.6, 205.6, YAW["w"]), (-30.0, 204.3, "w", "ship"))
guest(3, F1, -34.2, ZA + 0.02, "n", 1.1, "ochre", False, (XA, 199.75, "e"), None, (-36.9, 197.7, -35.0, 199.6), (-37.35, 197.25, "e"), (-35.05, 197.05), (-36.8, 197.3, "n"), (-35.2, 198.4, YAW["e"]), (-33.5, 199.7, "w", "face"))
boots(-35.2, F1, 199.4, "s")
box("leather", -34.6, F1, 199.5, -34.1, F1 + 0.35, 199.85)       # somebody's pack, its straps
box("timber", -34.55, F1 + 0.35, 199.55, -34.15, F1 + 0.45, 199.8)
# the bath: a coopered tub, steam, towels, a stool, a screen
rod("oak", -36.7, F1, 203.1, F1 + 0.62, 0.62)
rod("glass", -36.7, F1 + 0.62, 203.1, F1 + 0.63, 0.54)
for y in (0.12, 0.46):
    rod("iron", -36.7, F1 + y, 203.1, F1 + y + 0.04, 0.64)
box("linen", -36.4, F1 + 0.6, 202.42, -36.05, F1 + 0.66, 202.62)
stool(-35.6, F1, 203.6, 0.42)
box("linen", -35.75, F1 + 0.42, 203.45, -35.45, F1 + 0.56, 203.75)
jug(-35.2, F1, 203.8, "copper")
jug(-34.95, F1, 203.8, "copper")
t = At(-34.0, F1, 203.0, "w")
t.box("timber", -0.5, 0.5, 1.5, 1.56, 0, 0.1)
for a in (-0.3, 0.15):
    t.box("linen", a - 0.18, a + 0.18, 0.75, 1.58, 0.03, 0.08)
candle(-35.55 + 0.05, F1 + 0.56, 203.55 + 0.08, True)
anchor("inn-bath", -35.6, F1, 202.7, YAW["w"])
# the bunk room over the kitchen: four doubles, trunks, a stove-warm wall, washing on a line
for i, (x, z, f) in enumerate(((-37.05, KZ - 0.02, "s"), (-33.5, KZ - 0.02, "s"), (-37.68, 208.5, "e"), (-37.68, 209.3 + 1.4, "e"))):
    if i > 2:
        continue
    for lv in (0, 1.25):
        t = At(x, F1 + lv, z, f)
        t.box("oak", -0.42, 0.42, 0.28, 0.36, 0, 1.95)
        t.box("linen", -0.38, 0.38, 0.36, 0.46, 0.05, 1.9)
        t.box("wax", -0.24, 0.24, 0.46, 0.55, 0.1, 0.4)
        m = pick("green", "leather", "ochre", "blue")
        if R.random() < 0.7:
            t.box(m, -0.4, 0.4, 0.46, 0.51, 0.55, 1.92)
        else:
            t.box(m, -0.35, 0.42, 0.46, 0.62, 1.1, 1.7)
    t = At(x, F1, z, f)
    for a in (-0.44, 0.38):
        for d in (0, 1.89):
            t.box("timber", a, a + 0.06, 0, 1.95, d, d + 0.06)
        t.box("timber", a, a + 0.06, 1.85, 1.95, 0, 1.95)
    for k in range(5):
        t.box("timber", -0.42, 0.42, 0.3 + k * 0.32, 0.35 + k * 0.32, 1.95, 1.98)
chest(-35.3, F1, 213.35, "s", 0.8)
chest(-34.0 - 0.4, F1, 208.15, "n", 0.8)
table(-35.4, F1, 211.0, 1.1, 0.7, "x", False)
candle(-35.4, F1 + 0.76, 211.0, True)
mug(-35.7, F1 + 0.76, 210.85)
for k in range(5):
    box("wax", -35.25 + k * 0.05, F1 + 0.76, 211.1 + (k % 2) * 0.03, -35.19 + k * 0.05, F1 + 0.763 + k * 0.001, 211.19 + (k % 2) * 0.03)
stool(-35.4, F1, 210.3)
stool(-35.4, F1, 211.65)
box("linen", -36.6, F1 + 2.2, 209.88, -33.0, F1 + 2.21, 209.89)
for k, m in enumerate(("linen", "blue", "wax", "linen", "ochre")):
    x = -36.0 + k * 0.6
    box(m, x, F1 + 2.2 - R.uniform(0.35, 0.6), 209.875, x + R.uniform(0.25, 0.42), F1 + 2.215, 209.895)
pegs(At(-32.8, F1, 210.6, "w"), 1.6, ["cloak", "bag", "cloak", "hat"])
for i, (x, z) in enumerate(((-36.3, 212.5), (-34.2, 212.5), (-35.6, 209.2))):
    anchor(f"inn-bunk-{i}", x, F1, z, 0)

# ==== the second floor ================================================
rug(-33.6, 201.6, -17.4, 202.5, F2, "green", "ochre", "wine")
lantern(-31.0, C2, 202.05, F2 + 2.25)
lantern(-23.9, C2, 202.05, F2 + 2.25)
rug(-31.0, 208.1, -28.4, 208.95, F2, "green", "ochre", "wine")
lantern(-29.0, C2, 208.6, F2 + 2.3)
box("oak", -18.0, F2, 201.6, XB, F2 + 0.75, 202.5)               # the corridor's end: a stand, a fern, the window
rod("clay", -17.55, F2 + 0.75, 202.05, F2 + 0.98, 0.15)
for k in range(14):
    a = k * 2.4
    box("leaf", -17.55 + math.cos(a) * 0.05, F2 + 0.96, 202.05 + math.sin(a) * 0.05, -17.55 + math.cos(a) * R.uniform(0.15, 0.32), F2 + 1.05 + R.uniform(0, 0.3), 202.05 + math.sin(a) * R.uniform(0.15, 0.32))
painting(At(-27.95, F2, 201.4, "n"), 0.7, 0.55, 1.45, "land")
painting(At(-24.0 + 0.6, F2, 202.7, "s"), 0.55, 0.65, 1.42, "face")
# Old Wenna's room: a four-poster, the accounts, her dead husband's coat still on its peg
bed(-32.7, F2, ZB - 0.02, "s", 1.5, "green", True, True)
rug(-32.4, 203.2, -30.4, 204.9, F2, "wine", "gold", "blue")
wardrobe(-33.78, F2, 203.6, "e", 1.1)
t = At(-29.9, F2, 205.2, "w")
t.box("oak", -0.6, 0.6, 0.72, 0.77, 0, 0.6)
for a in (-0.57, 0.31):
    t.box("timber", a, a + 0.26, 0, 0.72, 0.03, 0.56)
    for k in range(3):
        t.box("oak", a + 0.02, a + 0.24, 0.08 + k * 0.21, 0.26 + k * 0.21, 0.56, 0.572)
        t.box("brass", a + 0.11, a + 0.15, 0.16 + k * 0.21, 0.185 + k * 0.21, 0.572, 0.59)
books(t, -0.55, 0.0, 0.77, 0.04, 0.24)
book(-30.2, F2 + 0.77, 205.35, True)
candle(-30.1, F2 + 0.77, 205.65, True)
chair(-30.95, F2, 205.2, "e", "green")
pegs(At(-29.9, F2, 203.6, "w"), 0.7, ["cloak", "hat"])
painting(At(-29.9, F2, 206.5, "w"), 0.6, 0.75, 1.25, "face")
chest(-31.45, F2, 206.9, "s", 0.8)
anchor("inn-wenna", -31.0, F2, 204.2, YAW["n"])
# rooms 4, 5 and 6
guest(4, F2, -31.1, ZA + 0.02, "n", 1.1, "green", True, (-31.8, 200.2, "e"), (-28.35, 199.4 - 0.4, "w"), (-30.3, 197.5, -28.8, 199.6), (-28.3, 197.4, "w"), (-30.25, 197.05), None, (-29.9, 198.4, YAW["w"]), (-31.8, 199.2, "e", "ship"))
guest(5, F2, -27.0, ZA + 0.02, "n", 1.1, "blue", False, (-23.8, 198.2, "w"), (-27.7, 200.45, "e"), (-26.2, 197.5, -24.6, 199.6), (-24.6, 197.15, "n"), (-26.15, 197.05), (-24.3, 200.7, "w"), (-25.8, 198.4, YAW["w"]), (-23.8, 199.3, "w", "land"))
guest(6, F2, -27.4, ZB - 0.02, "s", 1.4, "wine", True, (-23.0, 204.4, "w"), (-24.0, ZB, "s"), (-26.4, 203.3, -24.2, 205.9), (-25.4, 206.9, "s"), (-26.45, 206.95), (-23.5, 203.5, "w"), (-26.3, 205.5, YAW["w"]), (-28.2, 204.2, "e", "face"))
# the parlour: books, a globe, chairs drawn to the big window, a tea table
t = At(-22.8, F2, 205.2, "e")
for a in (-1.8, -0.62, 0.56, 1.74):
    t.box("timber", a - 0.03, a + 0.03, 0, 2.3, 0, 0.3)
t.box("timber", -1.85, 1.8, 2.3, 2.4, 0, 0.34)
for k in range(6):
    y = 0.08 + k * 0.38
    t.box("oak", -1.8, 1.74, y - 0.03, y, 0, 0.29)
    if k < 6:
        for a0 in (-1.76, -0.58, 0.6):
            books(t, a0, a0 + 1.1, y, 0.03, 0.26)
armchair(-18.7, F2, 206.5, "e", "blue")
armchair(-18.8, F2, 203.9, "e", "green")
rug(-21.6, 203.6, -18.2, 206.7, F2, "wine", "gold", "blue")
rod("oak", -18.6, F2 + 0.52, 205.2, F2 + 0.57, 0.36)
rod("timber", -18.6, F2, 205.2, F2 + 0.52, 0.06)
jug(-18.7, F2 + 0.57, 205.2, "wax")
mug(-18.45, F2 + 0.57, 205.05, "wax")
mug(-18.4, F2 + 0.57, 205.35, "wax")
book(-18.6, F2 + 0.57, 205.42)
candle(-18.85, F2 + 0.57, 205.35, True)
rod("timber", -21.7, F2, 206.5, F2 + 0.7, 0.05)                 # the globe
rod("timber", -21.7, F2, 206.5, F2 + 0.05, 0.22)
rod("brass", -21.7, F2 + 0.86, 206.5, F2 + 0.88, 0.26)
rod("blue", -21.7, F2 + 0.7, 206.5, F2 + 1.04, 0.2)
rod("blue", -21.7, F2 + 0.65, 206.5, F2 + 1.09, 0.13)
box("green", -21.62, F2 + 0.85, 206.29, -21.5, F2 + 1.0, 206.33)
box("green", -21.82, F2 + 0.78, 206.29, -21.72, F2 + 0.92, 206.33)
box("oak", -20.6, F2, ZB - 0.45, -19.3, F2 + 0.8, ZB)            # a cabinet, a case of moths over it
box("timber", -20.65, F2 + 0.8, ZB - 0.5, -19.25, F2 + 0.84, ZB)
candle(-20.4, F2 + 0.84, ZB - 0.22)
candle(-19.5, F2 + 0.84, ZB - 0.22)
t = At(-19.95, F2, ZB, "s")
t.box("timber", -0.5, 0.5, 1.25, 1.9, 0, 0.04)
t.box("wax", -0.45, 0.45, 1.3, 1.85, 0.04, 0.045)
for i in range(4):
    for j in range(2):
        a, y = -0.33 + i * 0.22, 1.4 + j * 0.27
        m = pick("ochre", "timber", "wine", "blue")
        for s in (-1, 1):
            t.box(m, a, a + s * 0.075, y + 0.02, y + 0.08, 0.045, 0.049)
            t.box(m, a, a + s * 0.05, y - 0.03, y + 0.02, 0.045, 0.049)
        t.box("dark", a - 0.007, a + 0.007, y - 0.03, y + 0.08, 0.045, 0.052)
anchor("inn-parlour-0", -18.0, F2, 206.0, YAW["e"])
anchor("inn-parlour-1", -20.6, F2, 205.0, YAW["w"])
# the scholar's study: a desk under the window, maps, the Tower's model, papers everywhere
table(-35.6, F2, 197.45, 2.0, 0.85, "x", False)
ty = F2 + 0.76
book(-35.6, ty, 197.45, True)
book(-36.3, ty, 197.3)
book(-36.28, ty + 0.045, 197.32)
book(-36.32, ty + 0.09, 197.29)
candle(-35.0, ty, 197.3, True)
box("glass", -35.2, ty, 197.62, -35.14, ty + 0.06, 197.68)       # ink and a quill
box("wax", -35.18, ty + 0.05, 197.64, -35.165, ty + 0.24, 197.655)
box("linen", -36.0, ty, 197.6, -35.75, ty + 0.004, 197.85)
chair(-35.6, F2, 198.25, "s", "leather")
for k in range(22):                                             # papers over the floor and the desk
    x, z = R.uniform(-37.3, -32.5), R.uniform(197.9, 200.8)
    box(pick("wax", "linen"), x, F2, z, x + pick(0.16, 0.22), F2 + 0.004 + k * 0.0002, z + pick(0.16, 0.22))
t = At(XA, F2, 200.4, "e")                                      # shelves of rolls and books
for a in (-0.75, 0.72):
    t.box("timber", a, a + 0.04, 0, 2.2, 0, 0.3)
for k in range(6):
    y = 0.08 + k * 0.4
    t.box("oak", -0.75, 0.75, y - 0.03, y, 0, 0.29)
    if k % 2 == 0:
        books(t, -0.7, 0.7, y, 0.03, 0.26)
    else:
        for j in range(9):
            a = -0.62 + j * 0.145
            for q in range(R.randrange(1, 4)):
                t.box(pick("wax", "linen", "ochre"), a - 0.03, a + 0.03, y + q * 0.065, y + 0.06 + q * 0.065, 0.02, 0.27)
t = At(-32.0, F2, 199.4, "w")                                   # the chart of the Tower, a hundred floors, some inked in red
t.box("wax", -0.7, 0.7, 0.8, 2.5, 0, 0.012)
t.box("timber", -0.75, 0.75, 2.5, 2.55, 0, 0.04)
t.box("timber", -0.75, 0.75, 0.76, 0.8, 0, 0.04)
for k in range(32):
    w = 0.16 if k < 20 else 0.13
    a = -0.2 + (k - 16) * 0.002
    t.box("wine" if k in (4, 11, 12, 19, 27) else "dark", a - w, a + w, 0.9 + k * 0.047, 0.9 + k * 0.047 + 0.012, 0.012, 0.016)
    if R.random() < 0.55:
        t.box("dark", 0.12, 0.12 + R.uniform(0.15, 0.5), 0.9 + k * 0.047, 0.906 + k * 0.047, 0.012, 0.016)
for s in (-1, 1):
    t.box("dark", -0.2 + s * 0.17, -0.2 + s * 0.175 + 0.006, 0.88, 2.42, 0.012, 0.016)
rod("oak", -33.3, F2 + 0.7, 197.7, F2 + 0.74, 0.38)             # the Tower's model, turned in plaster, broken off
rod("timber", -33.3, F2, 197.7, F2 + 0.7, 0.07)
for k in range(9):
    rod("plaster" if k % 3 else "stone", -33.3 + k * 0.004, F2 + 0.74 + k * 0.1, 197.7, F2 + 0.84 + k * 0.1 - (0.015 if k % 3 == 0 else 0), 0.16 - k * 0.006)
box("plaster", -33.4, F2 + 1.64, 197.62, -33.28, F2 + 1.72, 197.74)
armchair(-34.3, F2, 199.9, "w", "leather")
anchor("inn-study", -35.6, F2, 199.0, YAW["s"])
# the seventh room: shuttered, sheeted, a cradle, a table laid for two, nobody's
bed(-19.0, F2, ZA + 0.02, "n", 1.4, "linen", True, True)
table(-22.0, F2, 198.8, 1.3, 0.75, "z", False, "linen")
for z in (198.45, 199.15):
    plate(-22.0, F2 + 0.766, z, False)
    mug(-21.8, F2 + 0.766, z, "pewter")
candle(-22.0, F2 + 0.766, 198.8, False, True, 0.04)
chair(-22.7, F2, 198.8, "e")
chair(-21.25, F2, 199.3, "w")
t = At(-17.8, F2, 200.2, "w")                                   # the cradle
t.box("timber", -0.4, 0.4, 0.14, 0.42, -0.22, 0.22)
t.box("linen", -0.35, 0.35, 0.4, 0.45, -0.18, 0.18)
t.box("timber", 0.2, 0.44, 0.42, 0.75, -0.24, 0.24)
for a in (-0.32, 0.32):
    t.box("oak", a - 0.03, a + 0.03, 0.06, 0.14, -0.3, 0.3)
    t.box("oak", a - 0.03, a + 0.03, 0, 0.06, -0.12, 0.12)
rug(-21.0, 199.3, -18.6, 200.9, F2, "timber", "leather", "dark")
for k in range(5):                                              # a dressing glass under a sheet, scratches on the wall by the bed
    box("linen", -23.5, F2 + k * 0.36, 197.0 + k * 0.05, -23.25 + (0.1 if k < 2 else 0), F2 + (k + 1) * 0.36, 198.0 - k * 0.05)
for k in range(31):
    x = -20.9 + (k % 10) * 0.05 + (0.03 if k % 5 == 4 else 0)
    y = F2 + 1.5 - (k // 10) * 0.14
    box("dark", x, y, ZA, x + 0.009, y + 0.1, ZA + 0.004)
anchor("inn-seventh", -20.6, F2, 200.1, YAW["s"])
# the loft over the bunk room: the servants' beds, trunks, stores, a mended doll
for i, z in enumerate((KZ - 0.02,)):
    bed(-37.1, F2, z, "s", 0.9, "ochre", True)
    bed(-35.55 + 0.1, F2, z, "s", 0.9, "leather", False)
for i in range(3):
    chest(-37.35, F2, 208.3 + i * 0.95, "e", 0.85)
    if i != 1:
        box(pick("linen", "green"), -37.55, F2 + 0.5, 208.05 + i * 0.95, -37.15, F2 + 0.6, 208.5 + i * 0.95)
for (x, z, h) in ((-33.2, 213.2, 0.6), (-33.85, 213.3, 0.5), (-33.3, 212.5, 0.45)):
    box("boards", x - 0.3, F2, z - 0.3, x + 0.3, F2 + h, z + 0.3)
    box("timber", x - 0.32, F2 + h - 0.06, z - 0.32, x + 0.32, F2 + h, z + 0.32)
box("boards", -33.4, F2 + 0.6, 213.0, -33.0, F2 + 0.95, 213.4)
box("oak", -36.5, F2, 211.95 - 0.2, -36.1, F2 + 0.45, 212.1)
candle(-36.3, F2 + 0.45, 211.95, True)
box("linen", -35.5, F2 + 0.62, 212.95, -35.4, F2 + 0.82, 213.02)
box("flesh", -35.485, F2 + 0.82, 212.95, -35.415, F2 + 0.89, 213.02)
anchor("inn-loft", -34.8, F2, 210.5, 0)

# ==== the cellar (2026-12-24) =========================================
# Dug under the house (tools/tower-city.mjs clears the ground): a stair down
# behind a door under the second flight, a front cellar of casks, the crews'
# night room under the taproom, and the old drain they come in by. It draws
# its own numbers, so the house above stays as it was.
R = random.Random(1224)
CF, CC = -2.9, -0.35                # its floor and ceiling
CX0, CX1, CZ0, CZ1 = -33.2, -19.0, 197.6, 207.3     # the night room, as dug


def pave(x0, z0, x1, z1):
    box("stone", x0, -3.0, z0, x1, CF - 0.04, z1)
    z = z0
    while z < z1 - 0.01:
        e = min(z1, z + R.uniform(0.38, 0.6))
        x = x0
        while x < x1 - 0.01:
            f = min(x1, x + R.uniform(0.5, 1.1))
            if x1 - f < 0.2:
                f = x1
            box("stone" if R.random() < 0.12 else "setts", x + 0.006, CF - 0.05, z + 0.006, f - 0.006, CF - pick(0, 0, 0.008, 0.014), e - 0.006)
            x = f
        z = e


def lining(along, at, s, a0, a1, holes=(), y1=CC):
    """rubble courses proud of the dug face at `at`, toward s, missing the
    openings [(a0, a1, height)]"""
    def b(m, p0, p1, q0, q1, d):
        if along == "x":
            box(m, p0, q0, at, p1, q1, at + s * d)
        else:
            box(m, at, q0, p0, at + s * d, q1, p1)
    n = 9
    for i in range(n):
        y, e = CF + (y1 - CF) * i / n, CF + (y1 - CF) * (i + 1) / n
        a = a0
        while a < a1 - 0.01:
            f = min(a1, a + R.uniform(0.28, 0.75))
            if a1 - f < 0.2:
                f = a1
            for h0, h1, top in holes:       # stop at an opening, start after it
                if y < CF + top - 0.02:
                    if a < h0 < f:
                        f = h0
                    if h0 - 0.001 <= a < h1:
                        a, f = h1, max(h1 + 0.4, f)
            f = min(f, a1)
            if f - a > 0.03:
                q = R.random()
                b("brick" if q < 0.05 else "setts" if q < 0.17 else "stone", a + 0.005, f - 0.005, y + 0.005, e - 0.005, pick(0.035, 0.05, 0.05, 0.07))
            a = f


# the stair: fifteen steep risers under the second flight, behind a door
STEPS = 15
for k in range(1, STEPS + 1):
    y, a = G + (CF - G) * k / STEPS, 209.22 + 0.22 * (k - 1)
    box("stone", SX0, y - 0.3, a, SXM, y, a + 0.22 + (0.0 if k == STEPS else 0.02))
    if k < STEPS:
        box("timber", SX0, y + 0.86, a - 0.02, SX0 + 0.06, y + 1.1, a + 0.24)     # a handrail on the wall
box("dark", SX0, -0.33, 209.2, SX0 + 0.004, 0.02, 212.5)
yl, e = G + 12 * 0.175, 209.1 + 11 * 0.28
for k in range(1, 12):                                                          # boarded in under the flight
    a, b_, top = e - 0.28 * k, e - 0.28 * (k - 1), yl + (k - 1) * 0.175 - 0.12
    box("boards" if k % 2 else "timber", SXM - 0.05, G - 0.05, a, SXM - 0.005, top, b_)
box("boards", SXM - 0.05, G - 0.05, e, SXM - 0.005, yl - 0.2, 212.55)
box("boards", SX0, G - 0.05, 212.5, SXM, yl - 0.2, 212.55)
box("boards", SX0, G + H, 209.1, SXM, F1 - 0.48, 209.16)                          # over its door
box("timber", SX0, G + H, 209.08, SXM, G + H + 0.1, 209.18)
for a, b_ in ((SX0, SX0 + 0.1), (SXM - 0.1, SXM)):
    box("timber", a, G - 0.05, 209.08, b_, G + H, 209.18)
door("cellar", SX0 + 0.1, 209.13, "x", SXM - SX0 - 0.2, G, H - 0.02, "lo", 1)
box("iron", SXM - 0.3, G + 1.18, 209.085, SXM - 0.2, G + 1.3, 209.095)            # a lock newer than the door
lantern(-31.75, CC, 213.0, CF + 1.95)

# the front cellar: what the house says it hasn't got
pave(SX0, 212.5, -30.9, 213.6)
pave(-30.9, 208.0, -28.0, 213.6)
lining("x", 213.6, -1, SX0, -28.0)
lining("z", SX0, 1, 212.5, 213.55)
lining("z", -30.9, 1, 208.0, 212.45)
lining("z", -28.0, -1, 208.05, 213.55)
lining("x", 208.0, 1, -30.85, -28.05, [(-30.2, -28.9, 2.15)])
box("setts", SX0, CC - 0.05, 212.55, -30.9, CC, 213.6)
box("setts", -30.9, CC - 0.05, 208.0, -28.0, CC, 213.6)
for z in (209.3, 210.7, 212.1):                                                   # ribs
    box("stone", -30.85, CC - 0.17, z - 0.12, -28.05, CC - 0.05, z + 0.12)
    for x, s in ((-30.85, 1), (-28.05, -1)):
        box("stone", x, CC - 0.42, z - 0.12, x + s * 0.2, CC - 0.17, z + 0.12)
        box("stone", x, CF, z - 0.14, x + s * 0.1, CC - 0.42, z + 0.14)
t = At(-28.07, CF, 210.7, "w")                                                    # casks on a stillage
for q in (0.12, 0.5):
    t.box("timber", -2.1, 2.1, 0, 0.3, q, q + 0.1)
for i, a in enumerate((-1.75, -1.15, -0.55, 0.05, 0.65, 1.25, 1.85)):
    if i != 4:
        cask(t, a, 0.3, 0.66, 0.26, 0.6)
box("clay", t.p(0.65, 0.35)[0] - 0.12, CF + 0.3, t.p(0.65, 0.35)[1] - 0.12, t.p(0.65, 0.35)[0] + 0.12, CF + 0.55, t.p(0.65, 0.35)[1] + 0.12)
for i in range(6):                                                                # hams and strings of onions off the ribs
    z, x = pick(209.3, 210.7, 212.1), -30.55 + 0.02 * i
    q = 208.5 + i * 0.75
    box("iron", -30.72, CC - 0.3, q - 0.006, -30.71, CC - 0.05, q + 0.006)
    if i % 2:
        box(pick("flesh", "leather"), -30.8, CC - 0.68, q - 0.1, -30.64, CC - 0.3, q + 0.1)
    else:
        for j in range(4):
            box("ochre", -30.77 + 0.02 * (j % 2), CC - 0.4 - j * 0.09, q - 0.05, -30.67 + 0.02 * (j % 2), CC - 0.31 - j * 0.09, q + 0.05)
barrel(-28.45, CF, 213.15, 0.3, 0.85)
barrel(-29.15, CF, 213.2, 0.28, 0.8)
for j in range(3):                                                                # sacks
    box("linen", -30.75 + j * 0.03, CF + j * 0.2, 211.0 + j * 0.05, -30.4 + j * 0.02, CF + 0.2 + j * 0.2, 211.7 - j * 0.04)
box("iron", -28.33, CF + 1.78, 209.34, -28.07, CF + 1.81, 209.46)                  # a sconce by the way through
candle(-28.25, CF + 1.81, 209.4, True)
# the way through: an arch with a bolt on the wrong side
pave(-30.2, 207.3, -28.9, 208.0)
for x, s in ((-30.2, 1), (-28.9, -1)):
    box("stone", x, CF, 207.3, x + s * 0.08, CC, 208.0)
box("stone", -30.2, CF + 2.15, 207.3, -28.9, CC, 208.0)
door("night", -30.12, 207.42, "x", 1.14, CF, 2.12, "lo", -1, stock="boards")

# the night room
pave(CX0, CZ0, CX1, CZ1)
lining("x", CZ1, -1, CX0, CX1, [(-30.2, -28.9, 2.15)])
lining("x", CZ0, 1, CX0, CX1, [(-24.6, -23.0, 2.15)])
lining("z", CX0, 1, CZ0 + 0.07, CZ1 - 0.07)
lining("z", CX1, -1, CZ0 + 0.07, CZ1 - 0.07)
box("setts", CX0, CC - 0.05, CZ0, CX1, CC, CZ1)
PX, PZ = (-30.35, -26.1, -21.85), (200.8, 204.1)
for x in PX:
    for z in PZ:
        for r, y0, y1, m in ((0.36, CF, CF + 0.16, "stone"), (0.3, CF + 0.16, CF + 0.24, "trim"), (0.25, CF + 0.24, CF + 1.5, "stone"), (0.3, CF + 1.5, CF + 1.58, "trim"), (0.36, CF + 1.58, CF + 1.7, "trim")):
            box(m, x - r, y0, z - r, x + r, y1, z + r)
        for q in (0.55, 0.9, 1.25):                                               # courses, a chip out of some
            box("dark", x - 0.252, CF + q, z - 0.252, x + 0.252, CF + q + 0.012, z + 0.252)


def ribs(axis, at, c0, c1):
    """a stepped arch springing at c0 and c1 along axis, on the line `at`"""
    for d0, d1, drop in ((0, 0.4, 0.85), (0.4, 0.62, 0.62), (0.62, 0.95, 0.42), (0.95, 1.4, 0.28), (1.4, 99, 0.18)):
        for a0, a1 in (((c0 + d0, min(c0 + d1, (c0 + c1) / 2)), (max(c1 - d1, (c0 + c1) / 2), c1 - d0)) if d0 < (c1 - c0) / 2 else ()):
            if a1 - a0 < 0.02:
                continue
            for m, w, up in (("stone", 0.2, 0), ("setts", 0.13, -0.03)):
                if axis == "x":
                    box(m, a0, CC - drop + up, at - w, a1, CC - 0.05, at + w)
                else:
                    box(m, at - w, CC - drop + up, a0, at + w, CC - 0.05, a1)


for z in PZ:
    for a, b_ in zip((CX0,) + PX, PX + (CX1,)):
        ribs("x", z, a, b_)
for x in PX:
    for a, b_ in zip((CZ0,) + PZ, PZ + (CZ1,)):
        ribs("z", x, a, b_)

# the card table under a lantern, what they sit on, what's on it
T = (-24.0, 202.45)
ty = table(T[0], CF, T[1], 1.5, 0.95, "x", laid=False)
for x, z in ((-24.45, 201.6), (-23.55, 201.6), (-24.45, 203.3)):
    stool(x, CF, z)
box("boards", -23.8, CF, 203.08, -23.35, CF + 0.42, 203.52)                         # the fourth sits on a crate
box("timber", -23.82, CF + 0.42, 203.06, -23.33, CF + 0.45, 203.54)
for i in range(14):
    x, z = T[0] + R.uniform(-0.55, 0.55), T[1] + R.uniform(-0.3, 0.3)
    box("wax", x, ty, z, x + 0.05, ty + 0.0045 + 0.0004 * i, z + 0.075)
for x, z in ((-24.5, 202.15), (-23.45, 202.2), (-24.4, 202.8)):
    mug(x, ty, z)
bottle(-23.9, ty, 202.35, "green")
for i in range(9):
    x, z = T[0] + 0.3 + R.uniform(-0.1, 0.1), T[1] + 0.28 + R.uniform(-0.06, 0.06)
    box(pick("gold", "brass", "pewter"), x, ty, z, x + 0.018, ty + 0.005 + 0.001 * i, z + 0.018)
lantern(T[0], CC - 0.05, T[1], CF + 1.98)

# the stash: crates to the ceiling along the west, each with its chalk
for x, z, w, h, y in ((-32.65, 198.2, 0.42, 0.75, 0), (-32.65, 198.2, 0.38, 0.6, 0.75), (-32.6, 199.15, 0.42, 0.7, 0), (-32.68, 199.1, 0.34, 0.55, 0.7),
                      (-31.7, 198.15, 0.4, 0.6, 0), (-32.65, 200.1, 0.42, 0.85, 0), (-32.68, 203.2, 0.4, 0.8, 0), (-32.65, 204.1, 0.42, 0.65, 0), (-32.7, 204.05, 0.35, 0.55, 0.65),
                      (-32.6, 205.1, 0.42, 0.8, 0), (-31.75, 198.2, 0.3, 0.5, 0.6)):
    box("boards", x - w, CF + y, z - w, x + w, CF + y + h, z + w)
    for q in (0.04, h - 0.1):
        box("timber", x - w - 0.015, CF + y + q, z - w - 0.015, x + w + 0.015, CF + y + q + 0.07, z + w + 0.015)
    for j in range(R.randrange(2, 6)):                                            # tallies
        box("wax", x + w + 0.015, CF + y + h * 0.45, z - 0.2 + j * 0.06, x + w + 0.02, CF + y + h * 0.45 + 0.14, z - 0.185 + j * 0.06)
box("green", -33.1, CF + 1.36, 197.75, -32.2, CF + 1.39, 199.5)                      # a tarp thrown over
box("green", -32.24, CF + 0.95, 197.75, -32.2, CF + 1.37, 199.45)
# the open one, straw and small things: what the ring is in
ox, oz = -32.0, 201.6
box("boards", ox - 0.42, CF, oz - 0.36, ox + 0.42, CF + 0.5, oz + 0.36)
for a0, a1, b0, b1 in ((-0.42, 0.42, -0.36, -0.32), (-0.42, 0.42, 0.32, 0.36), (-0.42, -0.38, -0.36, 0.36), (0.38, 0.42, -0.36, 0.36)):
    box("timber", ox + a0, CF + 0.5, oz + b0, ox + a1, CF + 0.62, oz + b1)
box("straw", ox - 0.38, CF + 0.5, oz - 0.32, ox + 0.38, CF + 0.54, oz + 0.32)
for i in range(26):
    x, z = ox + R.uniform(-0.3, 0.3), oz + R.uniform(-0.25, 0.25)
    m = pick("straw", "straw", "brass", "gold", "pewter", "leather", "iron")
    box(m, x, CF + 0.54, z, x + (0.12 if m == "straw" else 0.035), CF + 0.55 + 0.02 * R.random(), z + 0.03)
t = At(ox - 0.75, CF, oz + 0.05, "e")                                               # its lid against the wall
t.box("boards", -0.42, 0.42, 0, 0.74, 0, 0.03)
# boots along the south wall, in pairs, chalked with a number: nobody's now
box("timber", -27.9, CF, 206.88, -21.4, CF + 0.12, 207.22)
for i in range(11):
    boots(-27.6 + i * 0.58, CF + 0.12, 207.05, "s")
    for j in range(1 + i % 4):
        box("wax", -27.7 + i * 0.58 + j * 0.05, CF + 0.62, 207.225, -27.688 + i * 0.58 + j * 0.05, CF + 0.78, 207.235)
# coils of rope, hooks and lines for going up
for i, (x, r) in enumerate(((-20.0, 0.26), (-20.65, 0.22))):
    for j in range(4):
        q = r - 0.01 * (j % 2)
        rod("straw", x, CF + j * 0.07, 198.2, CF + j * 0.07 + 0.06, q)
    rod("dark", x, CF + 0.28, 198.2, CF + 0.285, r * 0.45)
t = At(CX1 - 0.07, CF, 200.8, "w")
t.box("timber", -1.3, 1.3, 1.55, 1.65, 0, 0.04)
for i in range(6):
    a = -1.1 + i * 0.44
    t.box("iron", a - 0.012, a + 0.012, 0.75 + 0.1 * (i % 3), 1.6, 0.05, 0.075)
    t.box("iron", a - 0.012, a + 0.1, 0.75 + 0.1 * (i % 3), 0.78 + 0.1 * (i % 3), 0.05, 0.075)
    if i % 2:
        t.box("straw", a + 0.06, a + 0.16, 0.9, 1.58, 0.04, 0.1)
# the reckoning: a barrel for a desk, the book of who owes
barrel(-20.1, CF, 205.4, 0.33, 0.92)
book(-20.1, CF + 0.92, 205.4, open_=True)
candle(-20.38, CF + 0.92, 205.3, True)
stool(-20.1, CF, 206.15)
# bedrolls on straw in the north-west bay
for i, x in enumerate((-29.1, -27.6)):
    box("straw", x - 0.45, CF, 197.75, x + 0.45, CF + 0.1, 199.7)
    box(pick("wine", "ochre"), x - 0.4, CF + 0.1, 198.1, x + 0.4, CF + 0.17, 199.6)
    box("linen", x - 0.25, CF + 0.1, 197.8, x + 0.25, CF + 0.22, 198.08)
candle(-28.35, CF, 198.0)
# a brazier, for the damp, and a stool drawn up to it
stool(-27.5, CF, 203.35)
for sx in (-1, 1):
    for sz in (-1, 1):
        box("iron", -27.5 + sx * 0.18 - 0.015, CF, 202.45 + sz * 0.18 - 0.015, -27.5 + sx * 0.18 + 0.015, CF + 0.5, 202.45 + sz * 0.18 + 0.015)
rod("iron", -27.5, CF + 0.42, 202.45, CF + 0.62, 0.27)
rod("dark", -27.5, CF + 0.62, 202.45, CF + 0.63, 0.22)
for i in range(9):
    x, z = -27.5 + R.uniform(-0.15, 0.15), 202.45 + R.uniform(-0.15, 0.15)
    box("lamp" if i % 3 else "dark", x - 0.03, CF + 0.62, z - 0.03, x + 0.03, CF + 0.66 + 0.01 * (i % 3), z + 0.03)
light(-27.5, CF + 0.95, 202.45)

# the drain: an arch, a grating leant open, the dark going round a corner
for x0, z0, x1, z1 in ((-24.6, 195.1, -23.0, 197.6), (-23.0, 195.1, -17.6, 196.5)):
    pave(x0, z0, x1, z1)
box("dark", -24.05, CF, 195.8, -23.55, CF + 0.006, 197.6)                           # a wet run down the middle
box("dark", -23.55, CF, 195.62, -17.6, CF + 0.006, 195.98)
for x, s in ((-24.6, 1), (-23.0, -1)):
    box("stone", x, CF, 197.5, x + s * 0.12, CF + 2.15, 197.75)
box("stone", -24.8, CF + 2.1, 197.6, -22.8, CF + 2.3, 197.76)
for i in range(7):                                                                # the grating, swung in on the wall
    box("iron", -25.95 + i * 0.2, CF + 0.05, 197.72, -25.92 + i * 0.2, CF + 2.0, 197.75)
for q in (0.15, 1.0, 1.85):
    box("iron", -26.0, CF + q, 197.715, -24.68, CF + q + 0.05, 197.755)
for i in range(6):                                                                # and one that doesn't swing, at the far end
    box("iron", -17.7, CF, 195.2 + i * 0.22, -17.66, CF + 2.15, 195.23 + i * 0.22)
box("dark", -17.63, CF, 195.1, -17.6, CF + 2.15, 196.5)
candle(-22.0, CF, 196.35, True)
anchor("inn-cellar", -29.4, CF, 209.0, YAW["s"])

# ---- out
MATERIALS = [  # name, matter kind, shader kind, r g b, jitter, density (tower-plan.py's lines)
    ("oak", "timber grain", (150, 104, 62), 12, 700),
    ("boards", "timber grain", (118, 84, 54), 14, 650),
    ("linen", "timber cloth", (206, 194, 166), 8, 400),
    ("green", "timber cloth", (62, 88, 58), 8, 400),
    ("blue", "timber cloth", (58, 78, 112), 8, 400),
    ("ochre", "timber cloth", (190, 138, 58), 10, 400),
    ("wine", "timber cloth", (108, 34, 44), 8, 400),
    ("leather", "timber cloth", (112, 72, 44), 10, 900),
    ("straw", "timber grass", (204, 172, 98), 16, 200),
    ("bread", "timber rock", (186, 124, 62), 12, 400),
    ("clay", "stone ice", (164, 104, 74), 8, 1800),
    ("wax", "stone ice", (232, 220, 188), 5, 900),
    ("limewash", "stone ice", (222, 208, 178), 7, 1800),
    ("pewter", "stone iron", (140, 142, 146), 6, 7000),
    ("brass", "stone iron", (190, 146, 68), 6, 8500),
]
print(f"""# The inn on Hall Square, written by tools/tower-inn.py: three floors round
# the great aqueduct's pier (its hearth), appended to the tower's plan.
# Don't edit by hand: run it again. {count} boxes, {len(doors) // 2} doors, {lamps} lights.
""")
for name, kind, (r, g, b_), jit, den in MATERIALS:
    print(f"material {name:<8} {kind:<13} {r} {g} {b_} {jit} {den}")
for name, *_ in MATERIALS:
    print(f"matter {name} 3000 300 3000 1000 3 0")
for l in out + doors + anchors:
    print(l)
by = {}
for l in out:
    m = l.split()[2]
    by[m] = by.get(m, 0) + 1
print(count, "boxes", len(doors) // 2, "doors", lamps, "lights", wicks, "wicks", by, file=sys.stderr)
