#!/usr/bin/env python3
"""The healer's house on the south quay (game/models/tower-healer.txt,
appended to the tower's plan).

2026-12-24: the healer's one room as a house of its own, as the inn had
(tools/tower-inn.py). It takes its old lot beside the canal gate and the house
next door: three floors round one stair, the quay's arcade running on through
its front, a strip of physic garden behind. In game metres (x east, y up, z
north; the canal on its north side, the Tower to the south):

  the house    x 5.0 .. 21.0, z 152.1 .. 166.1 (the ground floor stops at
               162.5, behind the arcade)
  the garden   x 12.4 .. 21.0, z 148.6 .. 152.1

  ground (0.15)   the dispensary: benches, the fire, the counter, a wall of
                  drawers; the still-room behind it; the surgery; the stair
  first (4.35)    the ward over the arcade, eight beds; the lying-in room;
                  the bath
  second (7.85)   the drying loft, open to the quay; Maelis's room; the
                  sitters' room; the quiet room, whose window faces the Tower

  Everybody mended here leaves a handprint on the wall under the arcade.
  The names on the oldest drawers are Nahuatl (iztauhyatl, yauhtli,
  cihuapahtli), written as dots and bars nobody in the town can read.

  doors: `mech door-healer-<name> hinge` + `use ... door` (E, game/src/mech.rs)
  anchors: hearth-healer*, candle-healer-*, wick-healer-*, keeper-healer,
    healer-* (spots). The parcel of the outfitter's errand lies at 11.2, 160.8
    (talk.js PARCEL, gear.rs PARCEL_AT): that floor is kept clear.

tools/tower-city.mjs leaves the old houses out and clears the ground (HOUSES).

Run: python3 tools/tower-healer.py > game/models/tower-healer.txt
"""

import math

from house_kit import *  # noqa: F403 (the furniture and the walls)

begin("healer", 24)
G, F1, F2, TOP = 0.15, 4.35, 7.85, 11.2         # the floors' tops; the eaves
X0, X1, Z0, ZA, Z1 = 5.02, 21.0, 152.1, 162.5, 166.1   # outer: ZA the ground floor's front
XA, XB, ZB = 5.6, 20.4, 152.7                   # inside
GF, UF = 161.9, 165.5                           # the front walls' inner faces, below and above
H = 2.15
C0, C1, C2 = F1 - 0.3, F2 - 0.3, TOP - 0.24     # the ceilings' undersides


def across(z0, z1, x0, dx, y0, n, rise):
    """a flight along x: n risers from x0 along dx, the top one onto the landing"""
    for k in range(1, n):
        y = y0 + k * rise
        a, b = x0 + dx * (k - 1) * 0.28, x0 + dx * k * 0.28
        box("oak", a - dx * 0.03, y - 0.045, z0, b, y, z1)
        box("timber", a, y - rise - 0.12, z0, b, y - 0.045, z1)
        if k % 3 == 1:                          # worn in the middle by the feet of the carried and the carrying
            box("boards", a - dx * 0.031, y - 0.02, z0 + 0.42, b, y + 0.001, z1 - 0.42)
    return x0 + dx * (n - 1) * 0.28


def handrail(z, x0, dx, y0, n, rise):
    for k in range(1, n):
        y = y0 + k * rise
        a, b = x0 + dx * (k - 1) * 0.28, x0 + dx * k * 0.28
        box("oak", a - dx * 0.02, y + 0.84, z - 0.04, b + dx * 0.02, y + 0.98, z + 0.04)
        for q in (a + dx * 0.07, a + dx * 0.21):
            box("timber", q - 0.016, y, z - 0.016, q + 0.016, y + 0.84, z + 0.016)


def inner(x0, z0, x1, z1, y0, y1, ds=(), dado="jade"):
    """an inside wall, its doorways cased; a band of tile at the hand's height"""
    wall("limewash", x0, z0, x1, z1, y0, y1, [(a, b, y0, y0 + H) for a, b in ds])
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a, b in ds:
        casing(*((a, z0, b, z1) if along == "x" else (x0, a, x1, b)), y0, y0 + H)
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a, b in sorted(ds) for v in (a - 0.12, b + 0.12)] + [hi]
    for a, b in zip(cuts[::2], cuts[1::2]):
        if b - a < 0.05:
            continue
        for m, q0, q1, o in (("timber", 0, 0.14, 0.02), (dado, 1.0, 1.1, 0.012), ("timber", y1 - y0 - 0.1, y1 - y0, 0.04)):
            if along == "x":
                box(m, a, y0 + q0, z0 - o, b, y0 + q1, z1 + o)
            else:
                box(m, x0 - o, y0 + q0, a, x1 + o, y0 + q1, b)


def tiles(t, a0, a1, y0, y1, d=0.012, u=0.12, ms=("jade", "jade", "jade", "limewash", "blue")):
    """a wall of small glazed tiles, some lost"""
    y = y0
    while y < y1 - 0.02:
        a = a0
        while a < a1 - 0.02:
            if R.random() < 0.94:
                t.box(pick(*ms), a + 0.005, min(a1, a + u) - 0.005, y + 0.005, min(y1, y + u) - 0.005, 0, d - pick(0, 0.003))
            a += u
        y += u


# ---- the house's own small things

def jar(x, y, z, h=None, m=None):
    m = m or pick("clay", "jade", "limewash", "glass", "blue", "clay", "jade")
    h = h or pick(0.15, 0.19, 0.24)
    r = pick(0.045, 0.055, 0.06)
    box(m, x - r, y, z - r, x + r, y + h * 0.78, z + r)
    box(m, x - r * 0.6, y + h * 0.78, z - r * 0.6, x + r * 0.6, y + h * 0.88, z + r * 0.6)
    box(pick("linen", "oak", "wax"), x - r * 0.75, y + h * 0.88, z - r * 0.75, x + r * 0.75, y + h, z + r * 0.75)
    if m != "glass" and R.random() < 0.6:
        box("wax", x - r * 0.7, y + h * 0.25, z - r - 0.004, x + r * 0.7, y + h * 0.5, z + r + 0.004)
    return r * 2 + 0.03


def pot(x, y, z):
    r = R.random()
    if r < 0.8:
        return jar(x, y, z) + 0.01
    if r < 0.9:
        box("leather", x - 0.03, y, z - 0.09, x + 0.03, y + 0.19, z + 0.09)
        return 0.09
    bowl(x + 0.03, y, z, pick("leaf", "ochre", "wine"))
    return 0.2


def herbs(x, y, z, m=None, l=None):
    """a bunch hung by its feet from y"""
    m = m or pick("leaf", "leaf", "green", "straw", "ochre", "wine", "leaf")
    l = l or R.uniform(0.3, 0.5)
    box("straw", x - 0.004, y - 0.1, z - 0.004, x + 0.004, y, z + 0.004)
    box("straw", x - 0.022, y - 0.16, z - 0.022, x + 0.022, y - 0.1, z + 0.022)
    box(m, x - 0.045, y - 0.12 - l * 0.45, z - 0.04, x + 0.045, y - 0.14, z + 0.04)
    box(m, x - 0.085, y - 0.12 - l * 0.85, z - 0.055, x + 0.07, y - 0.12 - l * 0.4, z + 0.07)
    box(m if R.random() < 0.6 else pick("ochre", "wine", "linen", "blue"), x - 0.05, y - 0.12 - l, z - 0.075, x + 0.075, y - 0.12 - l * 0.7, z + 0.04)


def line(x0, z0, x1, z1, y, step=0.22, m=None):
    """a pole of drying bunches"""
    if abs(x1 - x0) > abs(z1 - z0):
        box("oak", x0, y - 0.02, z0 - 0.02, x1, y + 0.02, z0 + 0.02)
    else:
        box("oak", x0 - 0.02, y - 0.02, z0, x0 + 0.02, y + 0.02, z1)
    n = max(1, int(math.hypot(x1 - x0, z1 - z0) / step))
    for i in range(n):
        f = (i + 0.5) / n
        if R.random() < 0.88:
            herbs(x0 + (x1 - x0) * f, y - 0.02, z0 + (z1 - z0) * f, m)


def hand(t, a, y, m, k=1.0, left=False, short=None):
    """a handprint: a palm, four fingers and a thumb; `short`: a finger that isn't there"""
    s = -1 if left else 1
    t.box(m, a - 0.042 * k, a + 0.042 * k, y, y + 0.085 * k, 0, 0.004)
    for i, l in enumerate((0.062, 0.078, 0.072, 0.05)):
        if i == short:
            l = 0.018
        c = a + s * (-0.034 + i * 0.0225) * k
        t.box(m, c - 0.008 * k, c + 0.008 * k, y + 0.088 * k, y + (0.088 + l) * k, 0, 0.004)
    for i in range(3):
        c = a - s * (0.05 + i * 0.012) * k
        t.box(m, c - 0.009 * k, c + 0.009 * k, y + (0.02 + i * 0.016) * k, y + (0.044 + i * 0.016) * k, 0, 0.004)


def number(t, a, y, n, m="dark", u=0.022):
    """the old counting: a bar for five, a dot for one, bars below"""
    for k in range(n // 5):
        t.box(m, a - u * 1.8, a + u * 1.8, y + k * u * 1.5, y + k * u * 1.5 + u * 0.8, 0, 0.004)
    q = y + (n // 5) * u * 1.5
    for k in range(n % 5):
        c = a + (k - (n % 5 - 1) / 2) * u * 1.05
        t.box(m, c - u * 0.32, c + u * 0.32, q, q + u * 0.65, 0, 0.004)


def rolls(x, y, z, nx, nz, ny=1):
    """bandages, rolled, stacked"""
    for j in range(ny):
        for i in range(nx):
            for k in range(nz - (j if ny > 1 else 0)):
                cx, cz = x + i * 0.105, z + k * 0.075 + j * 0.037
                box("linen", cx, y + j * 0.062, cz, cx + 0.095, y + 0.06 + j * 0.062, cz + 0.06)
                box("wax", cx + 0.095, y + 0.02 + j * 0.062, cz + 0.02, cx + 0.099, y + 0.04 + j * 0.062, cz + 0.04)


def bucket(x, y, z, fill="water", m="oak"):
    fill = "blue" if fill == "water" else fill
    rod(m, x, y, z, y + 0.28, 0.14)
    rod("iron", x, y + 0.05, z, y + 0.08, 0.144)
    rod("iron", x, y + 0.2, z, y + 0.23, 0.144)
    rod(fill, x, y + 0.28, z, y + 0.284, 0.11)
    for s in (-1, 1):
        box("iron", x + s * 0.14, y + 0.24, z - 0.01, x + s * 0.152, y + 0.42, z + 0.01)
    box("iron", x - 0.152, y + 0.42, z - 0.01, x + 0.152, y + 0.435, z + 0.01)


def basket(x, y, z, fill="leaf", r=0.2, h=0.24):
    rod("straw", x, y, z, y + h, r)
    rod("oak", x, y + h - 0.04, z, y + h + 0.01, r * 1.06)
    rod(fill, x, y + h + 0.01, z, y + h + 0.05, r * 0.8)
    if fill in ("leaf", "green"):
        for _ in range(4):
            a, b = R.uniform(-0.1, 0.1), R.uniform(-0.1, 0.1)
            box(fill, x + a - 0.04, y + h + 0.03, z + b - 0.04, x + a + 0.04, y + h + 0.12, z + b + 0.04)


def mortar(x, y, z, m="stone", k=1.0, fill="leaf"):
    rod(m, x, y, z, y + 0.03 * k, 0.05 * k)
    rod(m, x, y + 0.03 * k, z, y + 0.13 * k, 0.08 * k)
    rod(fill, x, y + 0.13 * k, z, y + 0.134 * k, 0.055 * k)
    box(m, x + 0.01 * k, y + 0.12 * k, z - 0.014 * k, x + 0.04 * k, y + 0.26 * k, z + 0.014 * k)
    box(m, x + 0.0 * k, y + 0.26 * k, z - 0.024 * k, x + 0.05 * k, y + 0.29 * k, z + 0.024 * k)


def bowlstand(x, y, z, fill="blue"):
    """a wide low bowl of water on a stone foot"""
    rod("stone", x, y, z, y + 0.1, 0.2)
    rod("trim", x, y + 0.1, z, y + 0.6, 0.09)
    rod("stone", x, y + 0.6, z, y + 0.68, 0.22)
    rod("jade", x, y + 0.68, z, y + 0.76, 0.27)
    rod(fill, x, y + 0.76, z, y + 0.763, 0.22)


def curtain(m, x0, z0, x1, z1, y0, y1, folds=0.09):
    """cloth on a rail between two points, in folds"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    l0, l1 = (min(x0, x1), max(x0, x1)) if along == "x" else (min(z0, z1), max(z0, z1))
    a, i = l0, 0
    while a < l1 - 0.01:
        o = 0.022 if i % 2 else -0.022
        e = min(l1, a + folds)
        y = y0 + pick(0, 0.01, 0.02)
        if along == "x":
            box(m, a, y, z0 + o - 0.014, e, y1, z0 + o + 0.014)
        else:
            box(m, x0 + o - 0.014, y, a, x0 + o + 0.014, y1, e)
        a, i = e, i + 1


# ==== the building ====================================================
box("stone", X0, 0, Z0, X1, G - 0.05, ZA)
box("flags", X0, 0, ZA, X1, 0.03, Z1)
flags(XA, ZB, XB, GF, G=G)
WELL1, WELL2 = (15.0, ZB, XB, 155.4), (15.0, ZB, XB, 155.4)
UP = [(XA, ZB, XB, UF)]
BREAST = (XA, 158.1, 6.1, 160.3)                # the chimney's breast on the gate's side, up through the house
floor(F1, UP, [WELL1, BREAST])
floor(F2, UP, [WELL2, BREAST])
floor(TOP - 0.02, UP, [BREAST], thick=0.22)
for x0, x1, z0, z1, y in ((XA, 13.6, 156.0, GF, C0), (13.8, XB, 157.5, GF, C0), (XA, 13.6, ZB, 155.7, C0),
                          (XA, XB, 157.5, UF, C1), (XA, 13.6, ZB, 157.3, C1), (XA, XB, 157.5, UF, C2), (XA, 10.2, ZB, 157.3, C2)):
    beams(x0, x1, z0, z1, y, 1.25)

DOOR = (9.1, 10.9, G, 2.85)                     # the double doors under the arcade
GDOOR = (12.45, 13.55, G, G + H)                # the garden's
FRONT0 = [(6.1, 7.9, 1.15, 3.0, None, True), (11.75, 13.05, 1.15, 3.0, None, True), (14.5, 16.3, 1.15, 3.1, "linen", True), (17.7, 19.5, 1.15, 3.1, "linen", True)]
FRONT1 = [(6.7, 7.9, 5.2, 7.0, "blue", True), (8.9, 10.1, 5.2, 7.0, "blue", True), (11.1, 12.3, 5.2, 7.0, "blue", True),
          (13.6, 14.8, 5.2, 7.0, "blue", True), (15.8, 17.0, 5.2, 7.0, "blue", True), (18.0, 19.2, 5.2, 7.0, "blue", True)]
FRONT2 = [(6.6, 8.0, 8.7, 10.3, "wine", False), (9.6, 10.8, 8.7, 10.3, "wine", False)]
LOFT = [(12.9, 14.3), (14.7, 16.1), (16.5, 17.9), (18.3, 19.7)]   # its open arches over the quay
BACK0 = [(10.2, 11.4, 1.5, 3.0, None, False), (6.0, 7.0, 1.7, 3.0, None, False)]
BACK1 = [(10.6, 11.8, 5.5, 6.9, "linen", False), (6.6, 7.6, 5.4, 6.9, "ochre", False), (18.6, 19.8, 3.0, 4.6, None, True), ]
BACK2 = [(7.2, 8.8, 8.6, 10.3, "dark", True), (11.4, 12.4, 8.8, 10.2, "green", False), (18.4, 19.8, 7.0, 8.9, None, True)]
ho = lambda ws: [(w[0], w[1], w[2], w[3], w[5]) for w in ws]
# ground front: brick below, limewash above, a wall the town has written on
wall("limewash", X0, GF, X1, ZA, 0, F1 - 0.02, ho(FRONT0) + [(*DOOR, True)])
wall("trim", X0, ZA, X1, ZA + 0.05, 0, 0.5, [(DOOR[0] - 0.2, DOOR[1] + 0.2, 0, 0.5)])
# the back, west and east walls
wall("bands", X0, Z0, X1, ZB - 0.05, 0, C0, ho(BACK0) + [GDOOR] + [h for h in ho(BACK1) if h[2] < 4])
wall("limewash", X0, ZB - 0.05, X1, ZB, 0, C0, ho(BACK0) + [GDOOR] + [h for h in ho(BACK1) if h[2] < 4])
wall("limewash", X0, Z0, X1, ZB, C0, TOP, ho(BACK1) + ho(BACK2))
FP = (158.6, 159.8, G, 1.45)                    # the fire's mouth
for x0, x1 in ((X0, XA), (XB, X1)):
    box("bands", x0, 0, ZB, x1, C0, GF)
    box("limewash", x0 if x0 == XB else XA - 0.04, 0, ZB, XB + 0.04 if x0 == XB else x1, C0, GF)
    box("limewash", x0, C0, ZB, x1, TOP, UF)
# the front over the arcade
wall("limewash", X0, UF, X1, Z1, F1 - 0.6, TOP, ho(FRONT1) + ho(FRONT2) + [(a, b, 8.75, 10.75, True) for a, b in LOFT])
for ws, z0, z1, ins in ((FRONT0, GF, ZA, -1), (FRONT1 + FRONT2, UF, Z1, -1), (BACK0 + BACK1 + BACK2, Z0, ZB, 1)):
    for a0, a1, y0, y1, cur, ar in ws:
        window(a0, z0, a1, z1, y0, y1, cur if cur != "dark" else None, ins, ar)

# ---- the arcade: five arches on piers, vaulted flat, their capitals open hands
PIERS = [5.02, 8.55, 11.85, 15.05, 18.05, 21.0]
for i, x in enumerate(PIERS):
    a, b = (x, x + 0.6) if i == 0 else (x - 0.6, x) if i == 5 else (x - 0.35, x + 0.35)
    box("stone", a, 0, 165.35, b, 0.45, Z1 + 0.06)
    box("trim", a - 0.04 * (i > 0), 0.45, 165.33, b + 0.04 * (i < 5), 0.55, Z1 + 0.08)
    box("bands", a + 0.03, 0.55, 165.4, b - 0.03, 2.35, Z1)
    box("trim", a - 0.05 * (i > 0), 2.35, 165.33, b + 0.05 * (i < 5), 2.5, Z1 + 0.09)
    t = At((a + b) / 2, 0, Z1, "n")             # a mask of jade tesserae on each pier, no two alike
    t.box("jade", -0.17, 0.17, 1.35, 1.85, 0, 0.03)
    for k in range(18):
        t.box(pick("jade", "copper", "blue", "jade"), -0.17 + (k % 6) * 0.057, -0.12 + (k % 6) * 0.057, 1.36 + (k // 6) * 0.16, 1.5 + (k // 6) * 0.16, 0.03, 0.034 + R.uniform(0, 0.012))
    for s in (-1, 1):
        t.box("wax", s * 0.03, s * 0.12, 1.63, 1.69, 0.03, 0.05)
        t.box("dark", s * 0.06, s * 0.09, 1.64, 1.68, 0.05, 0.054)
        t.box("gold", s * 0.19, s * 0.24, 1.48, 1.58, 0, 0.03)
    t.box("jade", -0.028, 0.028, 1.52, 1.66, 0.03, 0.075)
    t.box("wine", -0.07, 0.07, 1.42, 1.42 + pick(0.03, 0.05, 0.08), 0.03, 0.05)
    if i in (1, 3):
        t.box("jade", -0.1, 0.1, 1.87, 1.98, 0, 0.025)
    if i in (2, 4):
        t.box("dark", 0.02, 0.17, 1.36, 1.5, 0.03, 0.045)   # a cheek fallen out of it
    box("bands", a, 2.5, 165.5, b, F1 - 0.6, Z1 - 0.01)
    box("trim", a - 0.02 * (i > 0), F1 - 0.75, 165.45, b + 0.02 * (i < 5), F1 - 0.6, Z1 + 0.02)
for a, b in zip(PIERS, PIERS[1:]):              # the arches between
    a, b = a + (0.6 if a == PIERS[0] else 0.35), b - (0.6 if b == PIERS[-1] else 0.35)
    wall("bands", a - 0.02, 165.5, b + 0.02, Z1 - 0.01, 2.5, F1 - 0.6, [(a, b, 2.5, min(F1 - 0.62, 2.5 + (b - a) / 2) , False)])
    r, c = (b - a) / 2, (a + b) / 2
    h = F1 - 0.75 - 2.5
    for i in range(9):
        w = math.sqrt(max(0, 1 - ((i + 0.6) / 9) ** 2)) * r
        for s in (-1, 1):
            box("bands", c + s * r, 2.5 + h * i / 9, 165.5, c + s * w, 2.5 + h * (i + 1) / 9, Z1 - 0.01)
    box("bands", a, 2.5 + h, 165.5, b, F1 - 0.6, Z1 - 0.01)
    box("trim", c - 0.13, 2.5 + h - 0.12, 165.45, c + 0.13, 2.5 + h + 0.24, Z1 + 0.07)
for x in (6.8, 8.55, 10.3, 11.85, 13.4, 15.05, 16.6, 18.05, 19.6):   # joists over the arcade
    box("timber", x - 0.09, C0 - 0.18, ZA, x + 0.09, C0, 165.5)
for x in (6.8, 10.0, 13.4, 16.6, 19.6):
    lantern(x, C0 - 0.18, 164.0, 2.85, x in (6.8, 13.4, 19.6))

# the wall of hands: ochre and red, a few blue, thickest by the door, high as a
# man on somebody's shoulders; children's low down; one very old, half gone
t = At(0, 0, ZA, "n")
blocked = [(w[0] - 0.12, w[1] + 0.12, w[2] - 0.12, w[3] + 0.12) for w in FRONT0] + [(DOOR[0] - 0.28, DOOR[1] + 0.28, 0, 3.2)]
made = []
for _ in range(1500):
    if len(made) > 210:
        break
    x = R.choice((R.gauss(8.7, 0.7), R.gauss(11.4, 0.6), R.uniform(5.7, 20.6), R.uniform(12.8, 14.8)))
    y = R.uniform(0.62, 2.3) if R.random() < 0.85 else R.uniform(2.3, 3.3)
    k = 0.62 if y < 0.95 else R.uniform(0.92, 1.12)
    if not 5.75 < x < 20.85 or any(a - 0.02 < x < b + 0.02 and c - 0.18 < y < d for a, b, c, d in blocked) or any(abs(x - u) < 0.135 and abs(y - v) < 0.19 for u, v in made):
        continue
    made.append((x, y))
    hand(t, -x, y, pick("wine", "wine", "ochre", "ochre", "wine", "blue", "dark", "clay"), k, R.random() < 0.5, R.randrange(4) if R.random() < 0.06 else None)
# the door's surround: jambs of old carved stone, a lintel with the open hand and the eye in it
for s, x in ((-1, DOOR[0]), (1, DOOR[1])):
    box("trim", x, 0, ZA - 0.02, x + s * 0.22, 2.0, ZA + 0.1)
    for k in range(6):
        box("jade" if k % 2 else "stone", x + s * 0.05, 0.3 + k * 0.28, ZA + 0.1, x + s * 0.17, 0.48 + k * 0.28, ZA + 0.115)
for k in range(9):
    a = math.pi * (k + 0.5) / 9
    cx, cy = 10.0 + math.cos(a) * 1.02, 1.95 + math.sin(a) * 1.02
    box("trim" if k % 2 else "stone", cx - 0.17, cy - 0.15, ZA, cx + 0.17, cy + 0.15, ZA + 0.09)
box("stone", 9.62, 2.95, ZA, 10.38, 3.85, ZA + 0.08)
box("trim", 9.56, 3.85, ZA, 10.44, 3.93, ZA + 0.13)
s = At(10.0, 0, ZA + 0.08, "n")
hand(s, 0, 3.1, "jade", 3.1)
hand(s, 0, 3.1, "jade", 3.1)
s.box("jade", -0.13, 0.13, 3.1, 3.36, 0, 0.03)
s.box("wax", -0.075, 0.075, 3.2, 3.27, 0.03, 0.042)
s.box("dark", -0.03, 0.03, 3.205, 3.265, 0.042, 0.05)
box("stone", DOOR[0] - 0.1, 0, ZA, DOOR[1] + 0.1, 0.1, ZA + 0.42)   # the step, dished
box("trim", DOOR[0] + 0.5, 0.1, ZA + 0.05, DOOR[1] - 0.5, 0.104, ZA + 0.36)
# the bell for the night, its rope worn; a bench; what's left on the step
box("iron", 8.78, 2.3, ZA, 8.82, 2.34, ZA + 0.3)
rod("brass", 8.8, 2.08, ZA + 0.26, 2.24, 0.07)
rod("brass", 8.8, 2.05, ZA + 0.26, 2.09, 0.09)
box("straw", 8.79, 1.2, ZA + 0.25, 8.81, 2.05, ZA + 0.27)
box("straw", 8.78, 1.12, ZA + 0.24, 8.82, 1.2, ZA + 0.28)
bench(12.4, 0.03, ZA + 0.32, 1.7)
bench(18.6, 0.03, ZA + 0.32, 1.7)
bench(6.9, 0.03, ZA + 0.32, 1.4)
for x, m in ((14.2, "leaf"), (14.7, "ochre")):
    basket(x, 0.03, ZA + 0.32, m)
loaf(16.7, 0.03 + 0.2, ZA + 0.3)
box("straw", 16.45, 0.03, ZA + 0.14, 16.95, 0.23, ZA + 0.46)
for x in (17.2, 17.36):                         # crutches somebody didn't need any more
    box("oak", x - 0.015, 0.03, ZA + 0.2, x + 0.015, 1.25, ZA + 0.23)
    box("oak", x - 0.1, 1.25, ZA + 0.18, x + 0.1, 1.29, ZA + 0.25)
    box("leather", x - 0.1, 1.29, ZA + 0.175, x + 0.1, 1.33, ZA + 0.255)

# ---- the front above: a frieze of hands, stone surrounds, the loft's gallery, flower boxes
box("trim", X0, F1 - 0.62, Z1 - 0.01, X1, F1 - 0.42, Z1 + 0.14)
box("trim", X0, F1 + 0.18, Z1 - 0.01, X1, F1 + 0.3, Z1 + 0.12)
fz = At(0, 0, Z1, "n")
fz.box("wine", -X1, -X0, F1 - 0.42, F1 + 0.18, 0, 0.012)
for k in range(38):
    x = X0 + 0.3 + k * 0.418
    f = At(x, 0, Z1 + 0.012, "n")
    if k in (11, 12, 27):                       # lost, and mended in brick
        f.box("brick", -0.2, 0.2, F1 - 0.4, F1 + 0.16, 0, 0.02)
        continue
    m = "stone" if k % 2 else "trim"
    f.box(m, -0.1, 0.1, F1 - 0.36, F1 - 0.14, 0, 0.045)
    for i, l in enumerate((0.17, 0.22, 0.2, 0.14)):
        q = (-0.084 + i * 0.056) * (1 if k % 2 else -1)
        f.box(m, q - 0.021, q + 0.021, F1 - 0.13, F1 - 0.13 + l, 0, 0.04)
    q = -0.13 * (1 if k % 2 else -1)
    f.box(m, q - 0.024, q + 0.024, F1 - 0.3, F1 - 0.14, 0, 0.04)
    f.box("jade", -0.045, 0.045, F1 - 0.29, F1 - 0.21, 0.045, 0.055)
box("trim", X0, F2 - 0.12, Z1, X1, F2 + 0.02, Z1 + 0.1)
for a, b, y0, y1, *_ in FRONT1 + FRONT2:
    ar = _[1]
    c = (a + b) / 2
    for s, x in ((-1, a), (1, b)):
        box("trim", x, y0 - 0.1, Z1, x + s * 0.13, y1 - (0.5 if ar else 0), Z1 + 0.07)
    box("trim", a - 0.2, y0 - 0.2, Z1, b + 0.2, y0 - 0.08, Z1 + 0.16)
    if ar:
        for k in range(7):
            g = math.pi * (k + 0.5) / 7
            r = (b - a) / 2 + 0.07
            box("trim" if k != 3 else "jade", c + math.cos(g) * r - 0.11, y1 - (b - a) / 2 + math.sin(g) * r - 0.09, Z1, c + math.cos(g) * r + 0.11, y1 - (b - a) / 2 + math.sin(g) * r + 0.09, Z1 + 0.06)
    else:
        box("trim", a - 0.16, y1, Z1, b + 0.16, y1 + 0.13, Z1 + 0.1)
    for s, x in ((-1, a), (1, b)):              # shutters thrown back
        if R.random() < 0.85:
            x0, x1 = (x + s * 0.15, x + s * 0.15 + s * 0.5)
            m = pick("jade", "jade", "green")
            box(m, x0, y0 - 0.02, Z1, x1, y1 - (0.25 if ar else 0), Z1 + 0.045)
            for q in range(int((y1 - y0 - 0.4) / 0.13)):
                box("timber", x0 + s * 0.05, y0 + 0.08 + q * 0.13, Z1 + 0.045, x1 - s * 0.05, y0 + 0.11 + q * 0.13, Z1 + 0.056)
    if a > 6 and R.random() < 0.8:              # a box of something useful
        box("clay", a + 0.05, y0 - 0.08, Z1 + 0.02, b - 0.05, y0 + 0.12, Z1 + 0.28)
        x = a + 0.12
        while x < b - 0.1:
            l = R.uniform(0.1, 0.3)
            box(pick("leaf", "green", "leaf"), x - 0.05, y0 + 0.1, Z1 + 0.05, x + 0.05, y0 + 0.12 + l, Z1 + 0.27)
            if R.random() < 0.5:
                box(pick("ochre", "wine", "linen", "blue"), x - 0.03, y0 + 0.1 + l, Z1 + 0.12, x + 0.03, y0 + 0.16 + l, Z1 + 0.2)
            if R.random() < 0.3:
                box("leaf", x - 0.04, y0 - 0.35, Z1 + 0.27, x + 0.04, y0 + 0.1, Z1 + 0.33)
            x += 0.13
# the loft's arches: a balcony on brackets, bunches hung out over the quay
box("oak", 12.6, F2 - 0.02, Z1, 20.0, F2 + 0.06, Z1 + 0.62)
for k in range(8):
    x = 12.7 + k * 1.03
    for j in range(4):
        box("timber", x - 0.06, F2 - 0.14 - j * 0.13, Z1, x + 0.06, F2 - 0.02 - j * 0.13, Z1 + 0.58 - j * 0.14)
rail(12.62, Z1 + 0.58, 19.98, Z1 + 0.58, F2 + 0.06)
for x in (12.62, 19.98):
    rail(x, Z1 + 0.05, x, Z1 + 0.58, F2 + 0.06)
for a, b in LOFT:
    c = (a + b) / 2
    for s, x in ((-1, a), (1, b)):
        box("trim", x, F2 + 0.06, Z1, x + s * 0.14, 10.05, Z1 + 0.06)
    for k in range(7):
        g = math.pi * (k + 0.5) / 7
        box("trim" if k != 3 else "jade", c + math.cos(g) * 0.77 - 0.12, 10.05 + math.sin(g) * 0.77 - 0.1, Z1, c + math.cos(g) * 0.77 + 0.12, 10.05 + math.sin(g) * 0.77 + 0.1, Z1 + 0.06)
    line(a + 0.1, Z1 - 0.3, b - 0.1, Z1 - 0.3, 10.1, 0.17)
line(12.7, Z1 + 0.5, 19.9, Z1 + 0.5, 10.55, 0.2)
for x in (12.7, 15.1, 17.5, 19.9):
    box("timber", x - 0.03, F2 + 1.1, Z1 + 0.55, x + 0.03, 10.6, Z1 + 0.61)
    box("timber", x - 0.03, 10.5, Z1, x + 0.03, 10.58, Z1 + 0.6)
# a sheet or two airing on the rail
for x0, x1, m in ((13.2, 14.3, "linen"), (16.9, 17.8, "blue"), (18.2, 19.0, "linen")):
    box(m, x0, F2 + 0.4, Z1 + 0.63, x1, F2 + 1.08, Z1 + 0.65)
    box(m, x0, F2 + 1.08, Z1 + 0.5, x1, F2 + 1.1, Z1 + 0.65)
# the sign: a mortar as big as a barrel over the quay, gilt once
box("iron", 9.96, 5.0 + 3.1, Z1, 10.04, 8.18, Z1 + 1.5)
box("iron", 9.97, 7.6, Z1, 10.03, 7.68, Z1 + 0.1)
for k in range(8):
    box("iron", 9.975, 7.62 + k * 0.06, Z1 + k * 0.1, 10.025, 7.7 + k * 0.06, Z1 + 0.12 + k * 0.1)
for z in (Z1 + 0.8, Z1 + 1.3):
    box("iron", 9.99, 7.62, z - 0.01, 10.01, 8.1, z + 0.01)
zc = Z1 + 1.05
for r, y0, y1, m in ((0.24, 6.72, 6.82, "gold"), (0.16, 6.82, 6.9, "copper"), (0.3, 6.9, 7.05, "gold"), (0.36, 7.05, 7.4, "gold"), (0.4, 7.4, 7.5, "copper")):
    rod(m, 10.0, y0, zc, y1, r)
box("copper", 9.94, 7.5, zc - 0.12, 10.06, 7.95, zc)
box("gold", 9.9, 7.95, zc - 0.17, 10.1, 8.05, zc + 0.05)

# ---- the back: buttresses, a drainpipe, ivy boxes, patched
box("trim", X0, C0 - 0.05, Z0 - 0.08, X1, C0 + 0.12, Z0)
box("trim", X0, F2 - 0.12, Z0 - 0.07, X1, F2, Z0)
for x in (12.05, 17.0):
    box("stone", x - 0.25, 0, Z0 - 0.35, x + 0.25, 2.6, Z0)
    box("stone", x - 0.25, 2.6, Z0 - 0.22, x + 0.25, 3.4, Z0)
    box("trim", x - 0.3, 2.55, Z0 - 0.4, x + 0.3, 2.65, Z0)
box("copper", 14.0, 0.3, Z0 - 0.12, 14.1, TOP, Z0 - 0.02)
for y in (1.5, 4.5, 7.5, 10.5):
    box("iron", 13.97, y, Z0 - 0.14, 14.13, y + 0.05, Z0)
for a, b, y0, y1, *_ in BACK0 + BACK1 + BACK2:
    box("trim", a - 0.14, y0 - 0.14, Z0 - 0.12, b + 0.14, y0, Z0)
    if not _[1]:
        box("trim", a - 0.14, y1, Z0 - 0.08, b + 0.14, y1 + 0.14, Z0)
    for s, x in ((-1, a), (1, b)):
        box("trim", x, y0, Z0 - 0.05, x + s * 0.12, y1 - (0.4 if _[1] else 0), Z0)
for x0, y0, x1, y1 in ((15.2, 5.0, 16.6, 6.6), (9.2, 8.6, 10.4, 10.0), (5.6, 5.0, 6.2, 7.4)):   # where windows were
    box("brick", x0, y0, Z0 - 0.03, x1, y1, Z0)
    box("trim", x0 - 0.1, y1, Z0 - 0.05, x1 + 0.1, y1 + 0.12, Z0)

# ---- the roof: two slopes, tiled courses, patched; a lantern of iron on the ridge
mz, half, ROWS, RISE = (Z0 + Z1) / 2, (Z1 - Z0) / 2 + 0.55, 20, 0.22
for i in range(ROWS):
    y, run = TOP - 0.05 + i * RISE, half / ROWS
    for s in (-1, 1):
        c0, c1 = mz + s * (half - i * run), mz + s * (half - (i + 1) * run - 0.2)
        x = X0 - 0.02
        while x < X1 - 0.02:
            e = min(X1, x + R.uniform(0.7, 1.6))
            if X1 - e < 0.3:
                e = X1
            if not (s > 0 and i < 7 and (8.0 < (x + e) / 2 < 9.6)):
                box("roof" if R.random() < 0.93 else pick("clay", "copper"), x, y - 0.09, c0, e, y + RISE - 0.02 - pick(0, 0, 0.012, 0.02), c1)
            x = e
yr = TOP - 0.05 + ROWS * RISE
x = X0
while x < X1 - 0.01:
    box("roof", x, yr - 0.12, mz - 0.17, min(X1, x + 0.42), yr + 0.1 - pick(0, 0.015), mz + 0.17)
    x += 0.42
for i in range(ROWS):                           # the gables
    y = TOP + i * RISE - 0.05
    w = half - (i + 1) * half / ROWS + 0.15
    for x0, x1 in ((X0 + 0.02, X0 + 0.4), (X1 - 0.4, X1 - 0.02)):
        box("limewash", x0, y, mz - w, x1, y + RISE, mz + w)
for s in (-1, 1):                               # the eaves' boards and brackets
    z = Z1 if s > 0 else Z0
    box("timber", X0, TOP - 0.24, z, X1, TOP - 0.12, z + s * 0.5)
    for k in range(17):
        x = X0 + 0.35 + k * 0.95
        box("timber", x - 0.05, TOP - 0.42, z, x + 0.05, TOP - 0.24, z + s * 0.36)
# the dormer over Maelis's desk
zf = Z1 - 1.0
wall("limewash", 8.0, zf - 0.15, 9.6, zf, TOP, TOP + 1.6, [(8.35, 9.25, TOP + 0.45, TOP + 1.35)])
for x in (8.0, 9.5):
    box("limewash", x, TOP, zf - 2.0, x + 0.1, TOP + 1.6, zf - 0.1)
box("lit", 8.35, TOP + 0.45, zf - 0.1, 9.25, TOP + 1.35, zf - 0.08)
box("timber", 8.77, TOP + 0.45, zf - 0.06, 8.83, TOP + 1.35, zf)
box("timber", 8.35, TOP + 0.88, zf - 0.06, 9.25, TOP + 0.93, zf)
for k in range(6):
    for s in (-1, 1):
        box("roof", 8.8 + s * (0.98 - k * 0.163), TOP + 1.57 + k * 0.15, zf - 2.5, 8.8 + s * (0.74 - k * 0.163), TOP + 1.75 + k * 0.15, zf + 0.18)
    if k < 5:
        box("limewash", 8.8 - 0.8 + k * 0.163, TOP + 1.57 + k * 0.15, zf - 0.15, 8.8 + 0.8 - k * 0.163, TOP + 1.73 + k * 0.15, zf)
# chimneys: the hearth's, the still's
for x, z, top, m in ((5.95, 159.2, 16.9, "brick"), (7.4, 153.2, 14.6, "brick")):
    box(m, x - 0.5, TOP, z - 0.5, x + 0.5, top, z + 0.5)
    box("trim", x - 0.6, top - 0.35, z - 0.6, x + 0.6, top - 0.18, z + 0.6)
    for s in (-1, 1):
        rod("clay", x, top, z + s * 0.24, top + 0.5, 0.16)
        rod("dark", x, top + 0.5, z + s * 0.24, top + 0.51, 0.11)

# ==== inside walls, doors, stairs =====================================
inner(XA, 155.7, 13.6, 155.9, 0, C0, [(12.3, 13.4)])
inner(13.6, ZB, 13.8, GF, 0, C0, [(156.05, 157.15), (159.4, 160.5)])
inner(13.8, 157.3, XB, 157.5, 0, C0, [(14.6, 15.7)])
door("front", DOOR[0], (GF + ZA) / 2, "x", 1.2, G, H, "lo", -1, "jade")
door("front-half", DOOR[0] + 1.2, (GF + ZA) / 2, "x", 0.6, G, H, "hi", -1, "jade")
box("timber", DOOR[0], G + H, GF + 0.18, DOOR[1], G + H + 0.1, ZA - 0.18)
for k in range(4):
    box("iron", DOOR[0] + 0.4 + k * 0.33, G + H + 0.1, GF + 0.28, DOOR[0] + 0.42 + k * 0.33, 2.75, GF + 0.32)
door("still", 12.3, 155.8, "x", 1.1, G, H, "hi", -1)
door("stairs", 13.7, 156.05, "z", 1.1, G, H, "hi", 1)
door("surgery", 13.7, 159.4, "z", 1.1, G, H, "hi", 1)
door("theatre", 14.6, 157.4, "x", 1.1, G, H, "lo", 1)
door("garden", GDOOR[0], (Z0 + ZB) / 2, "x", 1.1, G, H, "hi", 1, "green")
casing(GDOOR[0], Z0, GDOOR[1], ZB, G, G + H)
# first
inner(XA, 157.3, XB, 157.5, F1, C1, [(7.0, 8.1), (16.2, 17.3)])
inner(13.6, ZB, 13.8, 157.3, F1, C1, [(156.0, 157.1)])
inner(9.2, ZB, 9.4, 157.3, F1, C1)
door("birth", 7.0, 157.4, "x", 1.1, F1, H, "lo", -1)
door("ward", 16.2, 157.4, "x", 1.1, F1, H, "hi", 1)
door("bath", 13.7, 156.0, "z", 1.1, F1, H, "hi", -1)
# second
inner(XA, 157.3, XB, 157.5, F2, C2, [(10.8, 11.9), (14.2, 15.3)])
inner(10.2, ZB, 10.4, 157.3, F2, C2, [(155.9, 157.0)])
inner(12.2, 157.5, 12.4, UF, F2, C2)
inner(10.4, 155.3, 13.8, 155.5, F2, C2, [(11.0, 12.1)])
inner(13.6, ZB, 13.8, 155.3, F2, C2)
door("maelis", 10.8, 157.4, "x", 1.1, F2, H, "lo", 1)
door("loft", 14.2, 157.4, "x", 1.1, F2, H, "hi", 1)
door("quiet", 10.3, 155.9, "z", 1.1, F2, H, "hi", -1)
door("sitters", 11.0, 155.4, "x", 1.1, F2, H, "lo", -1)
# the stair
LB, LM, LT = ZB, 154.05, 155.4                  # the lanes: the upper flight at the back, the lower before it
for y0, n in ((G, 12), (F1, 10)):
    rise = 0.175
    e = across(LM, LT, 15.0, 1, y0, n, rise)
    yl = y0 + n * rise
    box("timber", e, yl - 0.2, LB, XB, yl - 0.03, LT)
    for k in range(5):
        box("oak" if k % 2 else "boards", e, yl - 0.03, LB + (LT - LB) * k / 5, XB, yl, LB + (LT - LB) * (k + 1) / 5)
    across(LB, LM, e, -1, yl, n, rise)
    handrail(LT - 0.05, 15.0, 1, y0, n, rise)
    handrail(LM + 0.05, 15.0, 1, y0, n, rise)
    handrail(LM - 0.05, e, -1, yl, n, rise)
    rail(e, LT - 0.05, XB, LT - 0.05, yl, (True, False))
    for x, z, y, h in ((15.0, LT - 0.05, y0, 1.3), (15.0, LM, y0, 1.3), (e, LM, yl - 0.4, 1.7)):
        box("oak", x - 0.065, y, z - 0.065, x + 0.065, y + h, z + 0.065)
        rod("jade", x, y + h, z, y + h + 0.13, 0.07)
rail(15.1, LT + 0.02, XB, LT + 0.02, F1)
rail(15.1, LT + 0.02, XB, LT + 0.02, F2)
rail(15.0, LM, 15.0, LT, F2)
for y in (G + 2.7, F1 + 2.6, F2 + 2.5):         # sconces up the stair
    box("iron", 17.2, y - 0.04, ZB, 17.32, y, ZB + 0.14)
    candle(17.26, y, ZB + 0.1, True)
lantern(14.4, C0 - 0.02, 155.6, G + 2.3)
for y in (F1, F2):
    lantern(14.4, y + 3.18, 156.6, y + 2.25)
# a painted line of small feet up the wall, for the children: a deer's tracks
for k in range(14):
    x, y = 15.4 + k * 0.33, G + 0.9 + k * 0.14
    for s in (-1, 1):
        box("wine", x + s * 0.02, y, ZB, x + s * 0.045, y + 0.055, ZB + 0.004)
for y in (G, F1, F2):                           # the landings: a stretcher, a chest, somebody's flowers
    box("timber", 17.2, y, 157.2, 19.4, y + 0.02, 157.3) if y == G else None
for z in (156.98, 157.2):                       # the stretcher, stood on its side
    box("oak", 17.0, G + (0.05 if z < 157.1 else 0.62), 157.18, 19.6, G + (0.1 if z < 157.1 else 0.67), 157.24)
box("linen", 17.35, G + 0.1, 157.2, 19.25, G + 0.62, 157.22)
chest(18.6, F1, 157.0, "s", 1.0)
jar(18.4, F1 + 0.5, 157.0, 0.24, "jade")
for k in range(6):
    box(pick("ochre", "wine", "linen"), 18.36 + (k % 3) * 0.03, F1 + 0.8 + (k % 2) * 0.06, 156.97 + (k // 3) * 0.04, 18.4 + (k % 3) * 0.03, F1 + 0.86 + (k % 2) * 0.06, 157.01 + (k // 3) * 0.04)
box("leaf", 18.38, F1 + 0.72, 156.98, 18.44, F1 + 0.82, 157.03)
for x, y, k in ((14.2, F1, "land"), (18.9, F1, "ship"), (17.2, F2, "land")):
    painting(At(x, y, 157.3, "s"), 0.7, 0.55, 1.4, k)

# ==== the dispensary ==================================================
# the fire
box("bands", XA, 0, 158.1, 6.1, 1.5, 158.6)
box("bands", XA, 0, 159.8, 6.1, 1.5, 160.3)
box("dark", X0 + 0.1, G, 158.6, XA + 0.05, 1.5, 159.8)
box("bands", XA, 1.5, 158.1, 6.1, TOP, 160.3)
for z0, z1 in ((158.02, 158.5), (159.9, 160.38)):
    box("trim", 6.1, G, z0, 6.22, 1.42, z1)
box("oak", 6.1, 1.42, 157.95, 6.36, 1.6, 160.45)
box("stone", 6.1, 0.02, 157.9, 6.95, G + 0.04, 160.5)
tiles(At(6.1, 0, 159.2, "e"), -1.0, 1.0, 1.66, 2.5)
hand(At(6.12, 0, 159.2, "e"), 0, 1.85, "wine", 3.2)
for k in range(18):
    x, z = R.uniform(5.65, 6.05), R.uniform(158.75, 159.65)
    s = R.uniform(0.025, 0.055)
    box("lamp" if R.random() < 0.6 else "dark", x - s, G + 0.02, z - s, x + s, G + 0.03 + s * 1.4, z + s)
for x, y in ((5.75, 0.1), (5.92, 0.1), (5.84, 0.23)):
    box("timber", x - 0.06, G + y - 0.04, 158.75, x + 0.06, G + y + 0.08, 159.65)
    box("lamp", x - 0.062, G + y, 159.0, x + 0.062, G + y + 0.03, 159.4)
box("iron", 5.95, 1.2, 158.6, 5.99, 1.24, 159.8)
rod("iron", 5.97, 0.72, 159.2, 0.95, 0.15)
rod("green", 5.97, 0.95, 159.2, 0.955, 0.12)
box("iron", 5.96, 0.95, 159.19, 5.98, 1.2, 159.21)
anchor("hearth-healer", 5.95, 0.75, 159.2)
for i, z in enumerate((158.1, 158.45, 158.75, 159.6, 160.0, 160.3)):   # the mantel
    if i % 2:
        jar(6.26, 1.6, z)
    else:
        candle(6.26, 1.6, z)
# the rooms' upper breast, a little stove's door on each
for y in (F1, F2):
    box("iron", 6.1, y + 0.3, 158.85, 6.14, y + 0.8, 159.55)
    box("lamp", 6.14, y + 0.42, 158.95, 6.146, y + 0.6, 159.45)
    for k in range(6):
        box("iron", 6.146, y + 0.4, 158.97 + k * 0.09, 6.155, y + 0.62, 159.0 + k * 0.09)
    box("stone", 6.1, y, 158.4, 6.75, y + 0.05, 160.0)
    box("trim", 6.1, y + 1.3, 158.0, 6.3, y + 1.4, 160.4)
anchor("hearth-healer-ward", 6.4, F1 + 0.5, 159.2)
# the counter: oak on a tiled front, the bowl, scales, the day's things
KX0, KX1, KZ = 7.5, 12.0, 157.9
box("timber", KX0, G, KZ - 0.25, KX1, G + 0.96, KZ + 0.2)
box("oak", KX0 - 0.06, G + 0.96, KZ - 0.32, KX1 + 0.06, G + 1.02, KZ + 0.3)
tiles(At((KX0 + KX1) / 2, 0, KZ + 0.2, "n"), -2.25, 2.25, G + 0.12, G + 0.9)
for k in range(5):
    hand(At(KX0 + 0.45 + k * 0.9, 0, KZ + 0.215, "n"), 0, G + 0.38, "limewash", 1.7, k % 2)
# scales
rod("brass", 8.2, G + 1.02, KZ, G + 1.05, 0.1)
box("brass", 8.19, G + 1.05, KZ - 0.01, 8.21, G + 1.45, KZ + 0.01)
box("brass", 7.98, G + 1.43, KZ - 0.008, 8.42, G + 1.445, KZ + 0.008)
for x, y in ((7.98, 1.2), (8.42, 1.16)):
    box("brass", x - 0.002, G + y, KZ - 0.002, x + 0.002, G + 1.43, KZ + 0.002)
    rod("brass", x, G + y - 0.012, KZ, G + y, 0.07)
rod("ochre", 7.98, G + 1.2, KZ, G + 1.23, 0.035)
mortar(8.8, G + 1.02, KZ + 0.05)
mortar(9.05, G + 1.02, KZ - 0.1, "brass", 0.8, "ochre")
book(10.4, G + 1.02, KZ, True)
candle(10.75, G + 1.02, KZ - 0.1, True)
rolls(11.2, G + 1.02, KZ - 0.2, 3, 4, 2)
for x in (9.3, 9.45, 9.6):
    box("wax", x, G + 1.02, KZ + 0.05, x + 0.11, G + 1.026, KZ + 0.17)
    box("ochre", x + 0.03, G + 1.026, KZ + 0.08, x + 0.08, G + 1.05, KZ + 0.13)
box("glass", 11.72, G + 1.02, KZ - 0.1, 11.92, G + 1.3, KZ + 0.1)        # the leeches
box("dark", 11.76, G + 1.06, KZ - 0.06, 11.8, G + 1.16, KZ + 0.105)
box("dark", 11.84, G + 1.12, KZ - 0.02, 11.87, G + 1.22, KZ + 0.103)
box("linen", 11.7, G + 1.3, KZ - 0.12, 11.94, G + 1.32, KZ + 0.12)
# the wall of drawers: twenty-five across, seven up; the old ones carry the old numbers
t = At(8.95, G, 155.92, "n")
t.box("timber", -3.1, 3.1, 0, 1.36, 0, 0.3)
t.box("oak", -3.16, 3.16, 1.36, 1.41, 0, 0.36)
n = 0
for j in range(7):
    for i in range(25):
        a, y = -3.06 + i * 0.245, 0.09 + j * 0.18
        n += 1
        old = R.random() < 0.3
        out_ = 0.12 if (i, j) in ((6, 4), (17, 5)) else 0.0          # two left pulled out
        t.box("oak" if not old else "boards", a, a + 0.235, y, y + 0.168, 0.3, 0.318 + out_)
        t.box("brass" if not old else "jade", a + 0.103, a + 0.132, y + 0.035, y + 0.06, 0.318 + out_, 0.34 + out_)
        if old:
            number(At(8.95 - 0, G, 155.92 + 0.318 + out_, "n"), a + 0.117, y + 0.085, 1 + (n * 7) % 19, "wine")
        else:
            t.box("wax", a + 0.055, a + 0.18, y + 0.085, y + 0.135, 0.318 + out_, 0.321 + out_)
            t.box("dark", a + 0.07, a + pick(0.13, 0.15, 0.165), y + 0.105, y + 0.113, 0.321 + out_, 0.323 + out_)
        if out_:
            t.box("leaf", a + 0.02, a + 0.21, y + 0.12, y + 0.18, 0.32, 0.3 + out_)
for (w, a) in ((2.55, 1.8), (2.55, -1.8)):      # the jars over them, either side of the old face
    shelf(At(8.95 - a, G, 155.92, "n"), w, (1.8, 2.16, 2.52, 2.88, 3.24), pot)
for y0, y1, w, m, d in ((1.6, 2.75, 0.42, "stone", 0.1), (1.68, 2.67, 0.36, "jade", 0.13)):
    t.box(m, -w, w, y0, y1, 0, d)
for s in (-1, 1):                               # a face out of the ground: broad, heavy-lidded, its mouth turned down
    t.box("jade", s * 0.06, s * 0.3, 2.2, 2.4, 0.13, 0.17)
    t.box("wax", s * 0.09, s * 0.25, 2.26, 2.33, 0.17, 0.176)
    t.box("dark", s * 0.13, s * 0.2, 2.26, 2.33, 0.176, 0.18)
    t.box("jade", s * 0.07, s * 0.29, 2.33, 2.4, 0.17, 0.19)
    t.box("jade", s * 0.1, s * 0.31, 1.84, 2.12, 0.13, 0.18)
    t.box("jade", s * 0.09, s * 0.2, 1.84, 1.95, 0.18, 0.21)
    t.box("gold", s * 0.38, s * 0.46, 2.0, 2.2, 0, 0.16)
t.box("jade", -0.07, 0.07, 2.02, 2.42, 0.13, 0.24)
t.box("jade", -0.12, 0.12, 2.02, 2.11, 0.13, 0.23)
t.box("jade", -0.2, 0.2, 1.78, 1.96, 0.13, 0.2)
t.box("dark", -0.12, 0.12, 1.85, 1.89, 0.2, 0.204)
t.box("wine", -0.34, 0.34, 2.5, 2.62, 0.13, 0.15)
for s in (-0.28, 0.28):
    candle(8.95 - s, G + 1.41, 156.16)
anchor("keeper-healer", 9.7, G, 156.85, YAW["n"])
for k in range(11):                             # the ladder that runs along the shelves
    box("oak", 6.62, G + 0.25 + k * 0.29, 156.62 - k * 0.032, 7.08, G + 0.29 + k * 0.29, 156.68 - k * 0.032)
    for x in (6.6, 7.08):
        box("oak", x - 0.02, G + k * 0.29, 156.61 - k * 0.032, x + 0.02, G + 0.3 + k * 0.29, 156.68 - k * 0.032)
# over it all: herbs on the beams, and the caiman, stuffed, on two chains
for x in (7.2, 8.5, 11.4, 12.7):
    line(x, 157.3, x, 161.3, C0 - 0.24, 0.3)
cz = 159.7
for x0, x1, y0, y1, w in ((8.3, 8.95, 2.72, 2.8, 0.1), (8.95, 9.3, 2.7, 2.86, 0.14), (9.3, 10.4, 2.66, 2.9, 0.2), (10.4, 10.9, 2.7, 2.87, 0.13), (10.9, 11.5, 2.74, 2.84, 0.08), (11.5, 12.0, 2.77, 2.83, 0.045)):
    box("green", x0, y0, cz - w, x1, y1, cz + w)
    box("straw", x0 + 0.02, y0 - 0.012, cz - w * 0.7, x1 - 0.02, y0, cz + w * 0.7)
    q = x0
    while q < x1:
        for s in (-1, 1):
            box("green", q, y1, cz + s * w * 0.55 - 0.02, q + 0.06, y1 + 0.035, cz + s * w * 0.55 + 0.02)
        q += 0.1
box("green", 8.3, 2.62, cz - 0.09, 8.95, 2.66, cz + 0.09)
for k in range(8):
    for s in (-1, 1):
        box("wax", 8.34 + k * 0.075, 2.66, cz + s * 0.085, 8.36 + k * 0.075, 2.7, cz + s * 0.095)
for s in (-1, 1):
    box("gold", 9.02, 2.86, cz + s * 0.07, 9.08, 2.91, cz + s * 0.12)
    for x in (9.4, 10.3):
        box("green", x, 2.6, cz + s * 0.2, x + 0.1, 2.7, cz + s * 0.38)
        box("green", x - 0.08, 2.55, cz + s * 0.34, x + 0.06, 2.6, cz + s * 0.42)
for x in (9.2, 10.6):
    y = 2.9
    while y < C0 - 0.2:
        box("iron", x - 0.006, y, cz - 0.006, x + 0.006, y + 0.09, cz + 0.006)
        box("iron", x - 0.014, y + 0.06, cz - 0.004, x + 0.014, y + 0.1, cz + 0.004)
        y += 0.1
for x, z in ((8.0, 160.6), (12.2, 159.4), (9.9, 157.0)):
    lantern(x, C0 - 0.02, z, 2.75, x == 12.2)
# those who wait: benches, a chair, a low table, the numbers on their nails
bench(7.15, G, 161.45, 2.3)
bench(6.05, G, 161.3, 0.9, "z")
settle(8.35, G, 160.2, "s", 1.5, "blue")
rug(6.4, 158.5, 7.9, 159.9, G, "blue", "ochre", "wine")
t = At(8.55, G, GF, "s")
pegs(t, 0.9, ["cloak", "hat"])
stool(12.95, G, 161.5, 0.42)
stool(12.45, G, 161.55, 0.42)
box("timber", 12.98, G + 1.2, 161.86, 13.55, G + 2.0, 161.9)
for k in range(12):
    x, y = 13.05 + (k % 4) * 0.14, G + 1.3 + (k // 4) * 0.22
    box("iron", x - 0.004, y + 0.1, 161.84, x + 0.004, y + 0.115, 161.86)
    if k not in (2, 5, 6, 9):
        box("oak", x - 0.04, y, 161.84, x + 0.04, y + 0.1, 161.852)
        number(At(x, 0, 161.84, "s"), 0, y + 0.03, k + 1, "wine", 0.014)
# the bowl you're looked at in, by the stair door
bowlstand(13.24, G, 158.45)
anchor("healer-bowl", 13.1, G, 159.1, YAW["s"])
painting(At(13.6, G, 158.4, "w"), 0.6, 0.75, 1.5, "face")
anchor("healer-wait", 9.9, G, 160.4, YAW["s"])

# ==== the still-room ==================================================
# the still: a copper body on a brick furnace, its head, the arm to the worm tub
box("brick", 6.8, G, ZB, 8.0, G + 0.75, 153.75)
box("trim", 6.75, G + 0.75, ZB, 8.05, G + 0.82, 153.8)
box("dark", 7.15, G + 0.12, 153.7, 7.65, G + 0.5, 153.755)
for k in range(9):
    x = R.uniform(7.2, 7.6)
    box("lamp", x - 0.03, G + 0.13, 153.75, x + 0.03, G + 0.2, 153.77)
box("brick", 6.95, G + 0.82, ZB, 7.85, C0, 153.0)
rod("copper", 7.4, G + 0.82, 153.35, G + 1.3, 0.32)
rod("copper", 7.4, G + 1.3, 153.35, G + 1.42, 0.24)
rod("copper", 7.4, G + 1.42, 153.35, G + 1.6, 0.12)
rod("copper", 7.4, G + 1.6, 153.35, G + 1.82, 0.2)
for y in (0.95, 1.22):
    rod("brass", 7.4, G + y, 153.35, G + y + 0.03, 0.33)
for k in range(9):
    box("copper", 7.55 + k * 0.11, G + 1.68 - k * 0.05, 153.31, 7.68 + k * 0.11, G + 1.75 - k * 0.05, 153.39)
barrel(8.75, G, 153.3, 0.34, 1.0)
rod("blue", 8.75, G + 1.0, 153.3, G + 1.005, 0.27)
box("copper", 8.72, G + 1.0, 153.27, 8.78, G + 1.32, 153.33)
box("copper", 8.72, G + 0.3, 153.6, 8.76, G + 0.33, 153.78)
rod("glass", 8.74, G, 153.85, G + 0.2, 0.08)
anchor("hearth-healer-still", 7.4, G + 0.35, 153.95)
# the sink under the window, the long table, the press, sacks, crocks
box("stone", 10.0, G + 0.68, ZB, 11.5, G + 0.86, 153.25)
box("blue", 10.12, G + 0.855, 152.82, 11.38, G + 0.864, 153.15)
for x in (10.05, 11.35):
    box("stone", x, G, ZB, x + 0.12, G + 0.68, 153.2)
for x in (10.4, 11.1):
    bucket(x, G, 152.97)
ty = table(8.6, G, 154.85, 3.2, 0.8, "x", False)
for x, f in ((7.35, "leaf"), (7.8, "ochre"), (8.3, "wine")):
    bowl(x, ty, 154.95, f)
mortar(8.75, ty, 154.85, "stone", 1.3)
box("oak", 9.1, ty, 154.65, 9.6, ty + 0.02, 155.0)
for k in range(7):
    box("leaf", 9.15 + k * 0.055, ty + 0.02, 154.72 + (k % 3) * 0.06, 9.2 + k * 0.055, ty + 0.035, 154.82 + (k % 3) * 0.06)
box("pewter", 9.45, ty + 0.02, 154.7, 9.475, ty + 0.03, 154.95)
box("timber", 9.45, ty + 0.02, 154.95, 9.475, ty + 0.04, 155.05)
candle(9.85, ty, 154.7, True)
for x in (7.05, 7.18):
    jar(x, ty, 154.65)
stool(7.6, G, 154.15, 0.45)
t = At(XA, G, 154.4, "e")
shelf(t, 2.4, (0.5, 0.95, 1.4, 1.85, 2.3), pot)
t = At(9.4, G, 155.7, "s")
shelf(t, 5.0, (1.75, 2.15, 2.55), pot)
for x, z, r, m in ((6.0, 155.35, 0.2, "leaf"), (10.9, 155.4, 0.2, "ochre"), (11.35, 155.42, 0.18, "wine"), (11.8, 155.4, 0.2, "leaf")):
    basket(x, G, z, m, r)
for x in (13.1, 13.35):                         # by the garden door: tools, clogs, a hat
    box("oak", x, G, 154.0, x + 0.03, G + 1.35, 154.03)
box("iron", 13.02, G, 153.98, 13.2, G + 0.22, 154.05)
box("iron", 13.28, G, 154.0, 13.46, G + 0.06, 154.16)
pegs(At(13.6, G, 154.9, "w"), 1.0, ["hat", "cloak", "bag"])
boots(13.4, G, 155.35, "w")
line(9.0, 153.9, 13.4, 153.9, C0 - 0.24, 0.26)
line(6.0, 154.7, 13.4, 154.7, C0 - 0.24, 0.26)
lantern(11.6, C0 - 0.2, 154.4, 2.7)
lantern(8.4, C0 - 0.2, 154.3, 2.7, False)

# ==== the surgery =====================================================
tiles(At(XB, G, 159.7, "w"), -2.1, 2.1, 0.02, 1.32, 0.014, 0.15, ("limewash", "limewash", "wax", "jade"))
tiles(At(18.1, G, 157.5, "n"), -2.2, 2.2, 0.02, 1.32, 0.014, 0.15, ("limewash", "limewash", "wax", "jade"))
OX, OZ = 17.0, 159.9                            # the table, grooved, its straps; the lamps wound down over it
box("oak", OX - 1.0, G + 0.78, OZ - 0.36, OX + 1.0, G + 0.86, OZ + 0.36)
for s in (-1, 1):
    box("boards", OX - 0.95, G + 0.86, OZ + s * 0.3 - 0.012, OX + 0.95, G + 0.862, OZ + s * 0.3 + 0.012)
    for k in (-0.75, 0.75):
        box("timber", OX + k - 0.06, G, OZ + s * 0.26 - 0.06, OX + k + 0.06, G + 0.78, OZ + s * 0.26 + 0.06)
    for k in (-0.35, 0.45):
        box("leather", OX + k - 0.03, G + 0.5, OZ + s * 0.37, OX + k + 0.03, G + 0.86, OZ + s * 0.38)
box("linen", OX - 0.95, G + 0.862, OZ - 0.33, OX + 0.95, G + 0.88, OZ + 0.33)
box("wax", OX + 0.6, G + 0.88, OZ - 0.2, OX + 0.92, G + 0.95, OZ + 0.2)
box("straw", OX - 0.9, G, OZ - 0.7, OX + 0.9, G + 0.02, OZ + 0.7)        # sand, for what falls
box("wine", OX - 0.3, G + 0.02, OZ + 0.42, OX - 0.05, G + 0.024, OZ + 0.6)
bucket(OX - 0.75, G, OZ + 0.62, "wine")
wheel(OX, C0 - 0.2, OZ, 2.72, 0.6, 8)
for x, z in ((15.2, 161.3), (18.2, 161.45)):    # the side tables: knives in a row, bowls, thread
    box("oak", x - 0.5, G + 0.8, z - 0.24, x + 0.5, G + 0.85, z + 0.24)
    for a in (-0.45, 0.41):
        box("timber", x + a, G, z - 0.2, x + a + 0.04, G + 0.8, z + 0.2)
    box("linen", x - 0.44, G + 0.85, z - 0.2, x + 0.44, G + 0.856, z + 0.2)
for k in range(8):
    x = 14.86 + k * 0.085
    l = (0.2, 0.17, 0.15, 0.22, 0.12, 0.26, 0.15, 0.18)[k]
    box("pewter", x, G + 0.856, 161.3, x + 0.02, G + 0.862, 161.3 + l * 0.6)
    box("oak" if k % 3 else "wax", x - 0.003, G + 0.856, 161.3 - l * 0.5, x + 0.023, G + 0.868, 161.3)
bowl(17.95, G + 0.856, 161.45, "wine")
rolls(18.15, G + 0.856, 161.3, 3, 3, 2)
jar(18.6, G + 0.856, 161.5, 0.24, "glass")
stool(15.75, G, 160.95, 0.48)
stool(OX + 0.1, G, OZ - 0.75, 0.52)
t = At(XB, G, 158.35, "w")                      # the cupboard with the glass door: the strong things
t.box("timber", -0.6, 0.6, 0, 2.2, 0, 0.36)
t.box("oak", -0.66, 0.66, 2.2, 2.28, 0, 0.42)
for y in (0.95, 1.3, 1.65):
    t.box("dark", -0.52, 0.52, y, y + 0.3, 0.36, 0.364)
    a = -0.46
    while a < 0.42:
        m, h = pick("wine", "green", "glass", "ochre", "blue", "jade"), pick(0.14, 0.19, 0.22)
        t.box(m, a, a + 0.075, y + 0.01, y + h, 0.364, 0.4)
        t.box("oak", a + 0.02, a + 0.055, y + h, y + h + 0.03, 0.364, 0.392)
        a += 0.115
for a in (-0.3, 0.3):
    t.box("oak", a - 0.27, a + 0.27, 0.1, 0.84, 0.36, 0.38)
    t.box("brass", a - 0.03, a + 0.03, 0.45, 0.5, 0.38, 0.4)
box("iron", XB - 0.44, G + 0.86, 158.3, XB - 0.4, G + 0.93, 158.4)
# the rack of limbs: legs, feet, hands of wood and of brass, left and right, all sizes
t = At(18.6, G, 157.5, "n")
t.box("timber", -1.0, 1.0, 1.9, 2.0, 0, 0.05)
t.box("timber", -1.0, 1.0, 1.42, 1.5, 0, 0.05)
for i in range(6):                              # legs below, hung by their straps
    a, l, m = -0.84 + i * 0.33, (0.62, 0.55, 0.44, 0.66, 0.36, 0.5)[i], pick("oak", "boards", "oak", "leather")
    t.box(m, a - 0.05, a + 0.05, 1.46 - l * 0.55, 1.46, 0.05, 0.15)
    t.box(m, a - 0.036, a + 0.036, 1.46 - l, 1.46 - l * 0.55, 0.06, 0.13)
    t.box(m, a - 0.045, a + 0.045, 1.4 - l, 1.46 - l, 0.05, 0.24)
    t.box("leather", a - 0.055, a + 0.055, 1.36, 1.39, 0.045, 0.155)
    t.box("brass", a - 0.01, a + 0.01, 1.37, 1.385, 0.155, 0.16)
for i in range(7):                              # hands above, on pegs, palm out
    a, m = -0.86 + i * 0.285, ("oak", "wax", "brass", "boards", "oak", "jade", "oak")[i]
    s = 1 if i % 2 else -1
    k = (1.0, 0.9, 1.05, 0.7, 1.0, 1.1, 0.5)[i]
    t.box(m, a - 0.03 * k, a + 0.03 * k, 2.02, 2.02 + 0.12 * k, 0.04, 0.09)
    t.box(m, a - 0.045 * k, a + 0.045 * k, 2.02 + 0.12 * k, 2.02 + 0.22 * k, 0.045, 0.085)
    for f in range(4):
        q = a + (-0.034 + f * 0.0225) * k
        t.box(m, q - 0.009 * k, q + 0.009 * k, 2.02 + 0.225 * k, 2.02 + (0.29, 0.31, 0.3, 0.27)[f] * k, 0.05, 0.08)
    t.box(m, a - s * 0.045 * k, a - s * 0.07 * k, 2.02 + 0.13 * k, 2.02 + 0.2 * k, 0.05, 0.08)
# the bones on their stand: somebody small, wired in brass, a ring still on
bx, bz = 19.85, 161.35
rod("iron", bx, G, bz, G + 0.04, 0.2)
box("iron", bx - 0.012, G + 0.04, bz + 0.05, bx + 0.012, G + 1.62, bz + 0.074)
b = At(bx, G, bz, "s")
b.box("wax", -0.075, 0.075, 1.4, 1.58, -0.08, 0.09)
b.box("wax", -0.05, 0.05, 1.34, 1.4, -0.02, 0.09)
for s in (-1, 1):
    b.box("dark", s * 0.018, s * 0.055, 1.45, 1.5, 0.09, 0.094)
    b.box("wax", s * 0.02, s * 0.19, 1.25, 1.275, -0.01, 0.02)           # collar, arms, hips, legs
    b.box("wax", s * 0.18, s * 0.21, 0.98, 1.27, -0.015, 0.015)
    b.box("wax", s * 0.185, s * 0.205, 0.72, 0.97, 0.0, 0.02)
    b.box("wax", s * 0.175, s * 0.215, 0.6, 0.71, 0.0, 0.02)
    b.box("wax", s * 0.03, s * 0.13, 0.82, 0.93, -0.04, 0.05)
    b.box("wax", s * 0.07, s * 0.105, 0.47, 0.83, -0.015, 0.02)
    b.box("wax", s * 0.075, s * 0.1, 0.1, 0.46, -0.01, 0.015)
    b.box("wax", s * 0.065, s * 0.11, 0.05, 0.09, -0.03, 0.13)
    for k in range(6):
        w = 0.13 - abs(k - 2.5) * 0.012
        b.box("wax", s * 0.012, s * w, 1.0 + k * 0.042, 1.018 + k * 0.042, 0.055, 0.07)
        b.box("wax", s * w, s * (w - 0.015), 1.0 + k * 0.042, 1.018 + k * 0.042, -0.05, 0.06)
b.box("wax", -0.015, 0.015, 1.0, 1.24, 0.06, 0.075)
b.box("wax", -0.02, 0.02, 0.86, 1.34, -0.05, -0.02)
b.box("gold", 0.183, 0.193, 0.645, 0.655, -0.002, 0.022)
# the chart: a man drawn on linen, his roads in red, his three fires marked
t = At(13.8, G, 158.5, "e")
t.box("linen", -0.45, 0.45, 0.95, 2.45, 0, 0.01)
t.box("oak", -0.5, 0.5, 2.45, 2.5, 0, 0.035)
t.box("oak", -0.5, 0.5, 0.9, 0.95, 0, 0.035)
for m, a0, a1, y0, y1 in (("clay", -0.07, 0.07, 2.12, 2.32), ("clay", -0.13, 0.13, 1.66, 2.08), ("clay", -0.3, -0.15, 1.96, 2.05), ("clay", 0.15, 0.3, 1.96, 2.05),
                          ("clay", -0.38, -0.3, 1.7, 2.04), ("clay", 0.3, 0.38, 1.7, 2.04), ("clay", -0.12, -0.02, 1.05, 1.66), ("clay", 0.02, 0.12, 1.05, 1.66)):
    t.box(m, a0, a1, y0, y1, 0.01, 0.014)
for a0, a1, y0, y1 in ((-0.006, 0.006, 1.7, 2.2), (-0.32, 0.32, 1.99, 2.0), (-0.075, -0.063, 1.1, 1.75), (0.063, 0.075, 1.1, 1.75), (-0.07, 0.07, 1.74, 1.752)):
    t.box("wine", a0, a1, y0, y1, 0.014, 0.017)
for y in (2.24, 1.93, 1.8):                     # head, heart, liver
    t.box("ochre", -0.03, 0.03, y - 0.03, y + 0.03, 0.017, 0.021)
    t.box("lamp", -0.012, 0.012, y - 0.012, y + 0.012, 0.021, 0.024)
for k in range(9):
    a = -0.4 if k % 2 else 0.2
    t.box("dark", a, a + 0.17, 1.1 + k * 0.13, 1.107 + k * 0.13, 0.01, 0.013)
chair(14.35, G, 161.45, "e", "green")
anchor("healer-table", OX - 0.6, G, OZ - 0.8, YAW["n"])

# ==== first floor: the ward ===========================================
PALE = ("blue", "ochre", "green", "blue", "wine", "linen")
WARD = []                                       # (middle x, head z, way the head looks, kind)
for i, x in enumerate((8.4, 10.6, 12.95, 15.3, 17.5)):
    WARD.append((x, UF - 0.02, "s", i))
for i, x in enumerate((9.9, 12.1, 14.4)):
    WARD.append((x, 157.52, "n", 5 + i))
for x, z, f, i in WARD:
    made = i not in (1, 6)
    bed(x, F1, z, f, 0.95, PALE[i % 6], made)
    s = -1 if f == "s" else 1
    # a rail and its curtain between this bed and the next, a stand with what each has by him
    q = x + 0.95
    if i not in (4, 7):
        box("iron", q + 0.15 - 0.01, F1 + 2.1, z, q + 0.15 + 0.01, F1 + 2.12, z + s * 2.2)
        far = R.uniform(1.2, 2.1) if made else 0.7
        curtain("linen" if i % 2 else "blue", q + 0.15, z + s * 0.05, q + 0.15, z + s * far, F1 + 0.25, F1 + 2.1)
    sx = x + 0.76
    box("oak", sx - 0.2, F1 + 0.5, z + s * 0.08, sx + 0.2, F1 + 0.54, z + s * 0.46)
    for a in (-0.17, 0.14):
        box("timber", sx + a, F1, z + s * 0.12, sx + a + 0.03, F1 + 0.5, z + s * 0.42)
    y = F1 + 0.54
    if i % 3 == 0:
        candle(sx, y, z + s * 0.2, True)
        mug(sx + 0.1, y, z + s * 0.36)
    elif i % 3 == 1:
        jug(sx - 0.05, y, z + s * 0.27, "jade")
    else:
        jar(sx - 0.08, y, z + s * 0.25)
        book(sx + 0.08, y, z + s * 0.28)
    box("timber", x - 0.16, F1 + 0.66, z + s * 2.06, x + 0.16, F1 + 0.92, z + s * 2.075)   # the slate at the foot
    number(At(x, 0, z + s * 2.075, "s" if s < 0 else "n"), 0, F1 + 0.74, i + 1, "wax", 0.022)
    if i in (0, 3, 4):
        boots(x + 0.75, F1, z + s * 1.5, "e")
# under the feet of the one with the broken leg: the frame and its weight
x, z = 12.95, UF - 0.02
box("oak", x - 0.4, F1 + 1.5, z - 1.75, x + 0.4, F1 + 1.56, z - 1.69)
for s in (-1, 1):
    box("oak", x + s * 0.4, F1, z - 1.76, x + s * 0.45, F1 + 1.56, z - 1.68)
box("straw", x - 0.12, F1 + 0.9, z - 1.73, x - 0.1, F1 + 1.5, z - 1.71)
box("linen", x - 0.17, F1 + 0.86, z - 1.9, x - 0.05, F1 + 0.9, z - 1.5)
# the middle of the ward: the long table, the nurse's lamp, linen, a game half played
ty = table(15.8, F1, 161.4, 2.4, 0.8, "x", False)
rolls(14.75, ty, 161.15, 5, 6, 3)
box("linen", 15.5, ty, 161.2, 16.1, ty + 0.02, 161.6)
book(16.4, ty, 161.35, True)
candle(16.75, ty, 161.55, True)
candle(16.8, ty, 161.2)
bench(15.8, F1, 160.7, 2.0)
chair(16.5, F1, 162.1, "s", "blue")
rod("oak", 8.0, F1 + 0.5, 159.4, F1 + 0.55, 0.3)
rod("timber", 8.0, F1, 159.4, F1 + 0.5, 0.05)
for k in range(9):                              # beans on a board of crossed arms: patolli
    box("wax" if k % 2 else "wine", 7.84 + k * 0.035, F1 + 0.55, 159.38, 7.865 + k * 0.035, F1 + 0.556, 159.42)
    box("wine" if k % 2 else "wax", 7.98, F1 + 0.55, 159.24 + k * 0.035, 8.02, F1 + 0.5565, 159.265 + k * 0.035)
for x, z in ((7.9, 159.5), (8.1, 159.3), (8.12, 159.45)):
    box("dark", x, F1 + 0.55, z, x + 0.02, F1 + 0.565, z + 0.015)
armchair(7.15, F1, 160.45, "s", "leather")
chair(8.0, F1, 158.75, "n", "ochre")
rug(6.8, 158.9, 7.5, 159.9, F1, "ochre", "wine", "green")
for x in (10.4, 13.4, 17.4):                    # the ward's posts, lamps, and paper birds on threads for whoever lies looking up
    box("timber", x - 0.12, F1, 161.28, x + 0.12, C1, 161.52)
    box("jade", x - 0.135, F1 + 1.0, 161.265, x + 0.135, F1 + 1.1, 161.535)
    for s in (-1, 1):
        for k in range(4):
            box("timber", x, C1 - 0.12 * (k + 1), 161.34, x + s * (0.62 - k * 0.14), C1 - 0.12 * k, 161.46)
for x, z in ((9.3, 161.6), (15.0, 162.6), (18.7, 160.4)):
    lantern(x, C1 - 0.02, z, F1 + 2.2, x != 15.0)
for k in range(16):
    x, z, y = R.uniform(8.0, 18.5), pick(R.uniform(163.0, 164.8), R.uniform(158.3, 159.6)), F1 + R.uniform(2.35, 2.75)
    m = pick("wax", "linen", "wine", "blue", "ochre")
    box("linen", x - 0.002, y + 0.03, z - 0.002, x + 0.002, C1, z + 0.002)
    box(m, x - 0.055, y, z - 0.012, x + 0.05, y + 0.024, z + 0.012)
    box(m, x - 0.025, y + 0.018, z - 0.09, x + 0.02, y + 0.026, z + 0.09)
    box(m, x + 0.05, y + 0.012, z - 0.008, x + 0.072, y + 0.034, z + 0.008)
wardrobe(19.9 + 0.5, F1, 158.6, "w", 1.5)       # linen press, its shelves full
wardrobe(XB, F1, 163.4, "w", 1.2)
box("linen", XB - 0.5, F1 + 2.02, 158.0, XB - 0.05, F1 + 2.3, 159.2)
washstand(18.6, F1, 157.5, "n")
washstand(XA, F1, 161.6, "e")
for i in range(12):                             # tallies by the second bed, and somebody's drawings
    box("dark", 11.2 + i * 0.04 + (0.03 if i > 4 else 0), F1 + 1.25, UF - 0.004, 11.21 + i * 0.04 + (0.03 if i > 4 else 0), F1 + 1.35, UF)
t = At(19.9, F1, UF, "s")
t.box("wax", -0.25, 0.25, 1.3, 1.65, 0, 0.004)
for m, a0, a1, y0, y1 in (("green", -0.22, 0.22, 1.32, 1.38), ("stone", -0.04, 0.04, 1.36, 1.63), ("ochre", 0.12, 0.2, 1.54, 1.61), ("wine", -0.17, -0.13, 1.38, 1.48), ("clay", -0.17, -0.13, 1.48, 1.52)):
    t.box(m, a0, a1, y0, y1, 0.004, 0.007)
for i, x in enumerate((8.4, 10.6, 12.95, 15.3, 17.5)):
    anchor(f"healer-bed-{i + 1}", x - 0.7, F1, 163.6, YAW["e"])
anchor("healer-ward", 14.0, F1, 160.0, YAW["n"])
# the lying-in room: a low bed, the stool, the cradle, cihuapahtli over the door
bed(6.7, F1, ZB + 0.02, "n", 1.3, "ochre", True)
box("oak", 8.35, F1 + 0.36, 155.4, 8.85, F1 + 0.42, 155.85)            # the birthing stool, cut away in front
for x in (8.35, 8.8):
    box("timber", x, F1, 155.4, x + 0.05, F1 + 0.36, 155.85)
    box("oak", x, F1 + 0.42, 155.42, x + 0.05, F1 + 0.72, 155.8)
box("oak", 8.35, F1 + 0.42, 155.82, 8.85, F1 + 0.95, 155.87)
t = At(8.75, F1, 153.4, "w")
t.box("timber", -0.4, 0.4, 0.14, 0.42, -0.22, 0.22)
t.box("linen", -0.35, 0.35, 0.4, 0.46, -0.18, 0.18)
t.box("blue", -0.1, 0.33, 0.46, 0.49, -0.17, 0.17)
t.box("timber", 0.2, 0.44, 0.42, 0.75, -0.24, 0.24)
for a in (-0.32, 0.32):
    t.box("oak", a - 0.03, a + 0.03, 0.06, 0.14, -0.3, 0.3)
    t.box("oak", a - 0.03, a + 0.03, 0, 0.06, -0.12, 0.12)
rug(6.2, 155.2, 7.9, 156.6, F1, "wine", "ochre", "green")
washstand(9.2, F1, 154.6, "w")
t = At(XA, F1, 156.2, "e")                      # the register's desk, and the knots over it: a cord for every child, a knot for every year
t.box("oak", -0.45, 0.45, 0.76, 0.81, 0, 0.5)
for a in (-0.42, 0.38):
    t.box("timber", a, a + 0.04, 0, 0.76, 0.04, 0.46)
book(XA + 0.26, F1 + 0.81, 156.2, True)
candle(XA + 0.2, F1 + 0.81, 156.55, True)
t.box("oak", -0.7, 0.7, 2.2, 2.25, 0.02, 0.07)
for k in range(24):
    a, l = -0.66 + k * 0.057, R.uniform(0.35, 1.0)
    m = pick("linen", "ochre", "wine", "blue", "straw")
    t.box(m, a - 0.006, a + 0.006, 2.2 - l, 2.2, 0.04, 0.052)
    for q in range(int(l / 0.13)):
        t.box(m, a - 0.014, a + 0.014, 2.1 - q * 0.12, 2.125 - q * 0.12, 0.032, 0.06)
herbs(7.55, F1 + 2.6, 157.22, "ochre", 0.3)
lantern(7.6, C1 - 0.2, 155.2, F1 + 2.1)
anchor("healer-birth", 7.2, F1, 155.9, YAW["s"])
# the bath: a great tub, copper cans, towels, a tiled wall
tiles(At(11.4, F1, ZB, "n"), -1.9, 1.9, 0.0, 1.14, 0.014, 0.12)
rod("oak", 10.6, F1, 153.7, F1 + 0.62, 0.72)
for y in (0.1, 0.48):
    rod("brass", 10.6, F1 + y, 153.7, F1 + y + 0.04, 0.735)
rod("blue", 10.6, F1 + 0.62, 153.7, F1 + 0.625, 0.62)
box("oak", 9.95, F1, 154.55, 11.2, F1 + 0.2, 154.9)
for x, z in ((12.0, 153.1), (12.4, 153.1), (12.2, 153.45)):
    rod("copper", x, F1, z, F1 + 0.4, 0.15)
    box("copper", x + 0.14, F1 + 0.3, z - 0.02, x + 0.24, F1 + 0.42, z + 0.02)
t = At(13.6, F1, 154.3, "w")
shelf(t, 1.8, (0.7, 1.15, 1.6), lambda x, y, z: (box(pick("linen", "linen", "blue"), x - 0.1, y, z - 0.14, x + 0.1, y + pick(0.1, 0.18, 0.24), z + 0.14), 0.32)[1])
bench(11.6, F1, 156.9, 1.8)
line(9.7, 156.0, 13.3, 156.0, C1 - 0.24, 0.35, "leaf")
lantern(11.5, C1 - 0.2, 154.6, F1 + 2.2)

# ==== second floor ====================================================
# the drying loft: racks to the roof, poles of bunches, trays, the smell of all of it
for z in (158.6, 159.8, 161.0, 163.4, 164.4):
    line(12.7, z, 20.2, z, C2 - 0.32, 0.23)
for x in (15.6, 18.0):
    for z in (158.2, 161.2, 164.2):
        box("timber", x - 0.09, F2, z - 0.09, x + 0.09, C2, z + 0.09)
for cx, cz in ((19.3, 159.3), (19.3, 161.0), (13.3, 162.6)):            # the tray racks
    for x in (-0.55, 0.55):
        for z in (-0.45, 0.45):
            box("timber", cx + x - 0.03, F2, cz + z - 0.03, cx + x + 0.03, F2 + 1.7, cz + z + 0.03)
    for k in range(6):
        y = F2 + 0.2 + k * 0.28
        box("oak", cx - 0.6, y, cz - 0.5, cx + 0.6, y + 0.03, cz + 0.5)
        m = pick("leaf", "ochre", "wine", "straw", "green", "linen")
        for _ in range(9):
            a, b = R.uniform(-0.5, 0.44), R.uniform(-0.42, 0.36)
            box(m, cx + a, y + 0.03, cz + b, cx + a + 0.08, y + 0.05 + R.uniform(0, 0.03), cz + b + 0.07)
ty = table(16.6, F2, 162.4, 2.2, 0.8, "x", False)
for k in range(5):
    box(pick("leaf", "ochre", "green"), 15.7 + k * 0.36, ty, 162.2, 15.92 + k * 0.36, ty + 0.07, 162.6)
box("straw", 17.35, ty, 162.3, 17.45, ty + 0.1, 162.5)
stool(16.4, F2, 163.1, 0.45)
stool(17.2, F2, 161.75, 0.45)
for x, z, m in ((12.9, 158.0, "leaf"), (13.4, 158.05, "wine"), (18.4, 158.0, "ochre"), (19.9, 163.6, "leaf"), (19.4, 163.9, "green"), (14.3, 164.9, "ochre")):
    basket(x, F2, z, m, 0.23, 0.3)
for x in (15.0, 17.4):
    lantern(x, C2 - 0.14, 160.4, F2 + 2.0, noon=1)
anchor("healer-loft", 15.4, F2, 163.6, YAW["n"])
# Maelis's room: a narrow bed, the desk under the window, letters, a mirror turned to the wall
bed(11.3, F2, UF - 0.02, "s", 0.95, "wine", True)
box("oak", 7.0, F2 + 0.74, 164.55, 8.9, F2 + 0.79, UF)
for x in (7.05, 8.75):
    box("timber", x, F2, 164.6, x + 0.1, F2 + 0.74, UF - 0.02)
book(7.8, F2 + 0.79, 164.95, True)
book(8.4, F2 + 0.79, 165.1)
book(8.4, F2 + 0.835, 165.12)
candle(8.65, F2 + 0.79, 164.85, True)
bowl(7.25, F2 + 0.79, 165.1, "blue")
for k in range(5):
    box("wax", 7.1 + k * 0.02, F2 + 0.79 + k * 0.006, 164.7 + k * 0.01, 7.3 + k * 0.02, F2 + 0.796 + k * 0.006, 164.86 + k * 0.01)
chair(7.9, F2, 164.2, "n", "green")
rug(7.4, 160.8, 10.2, 163.0, F2, "blue", "ochre", "wine")
armchair(7.3, F2, 160.6, "s", "wine")
t = At(12.2, F2, 160.6, "w")
for y in (0.4, 0.8, 1.2, 1.6, 2.0):
    t.box("oak", -1.1, 1.1, y - 0.03, y, 0, 0.26)
    books(t, -1.05, 1.05, y, 0.02, 0.24)
for a in (-1.12, 1.08):
    t.box("timber", a, a + 0.04, 0, 2.35, 0, 0.27)
t = At(9.4, F2, 157.5, "n")
t.box("oak", -0.35, 0.35, 1.0, 1.75, 0.0, 0.03)                         # the mirror's back
t.box("iron", -0.02, 0.02, 1.75, 1.85, 0, 0.02)
wardrobe(XA, F2, 162.3, "e", 1.1)
chest(6.1, F2, 163.9, "e", 0.9)
lantern(8.8, C2 - 0.14, 161.6, F2 + 2.0)
pegs(At(10.1, F2, 157.5, "n"), 0.7, ["cloak", "bag"])
# what she's been given instead of money, along the breast's shelf; the table where she eats, when she eats
for k, z in enumerate((158.3, 158.7, 159.1, 159.5, 159.9, 160.2)):
    if k % 2:
        jar(6.2, F2 + 1.4, z, None, ("jade", "clay", "copper")[k // 2])
    else:
        for s in (-1, 1):                       # a clay dog, a clay woman, a clay boat
            box("clay", 6.15, F2 + 1.4, z + s * 0.03, 6.19, F2 + 1.46, z + s * 0.055)
        box("clay", 6.14, F2 + 1.46, z - 0.07, 6.21, F2 + 1.53, z + 0.07)
        box("wine", 6.145, F2 + 1.53, z + 0.02, 6.205, F2 + 1.59, z + 0.08)
rod("oak", 9.0, F2 + 0.7, 159.3, F2 + 0.75, 0.42)
rod("timber", 9.0, F2, 159.3, F2 + 0.7, 0.06)
plate(9.0, F2 + 0.75, 159.15, "bread")
mug(9.2, F2 + 0.75, 159.4)
candle(8.85, F2 + 0.75, 159.5, True)
chair(9.0, F2, 158.65, "n", "ochre")
chair(9.8, F2, 159.3, "w", "blue")
rug(10.45, 163.0, 10.8, 165.0, F2, "wine", "ochre", "blue")
for k in range(9):                              # drawings, by the mended, of the house: it's taller every time
    t = At(8.0 + (k % 5) * 0.27 + (k // 5) * 0.1, F2, 157.5, "n")
    q = 1.2 + (k // 5) * 0.3 + pick(0, 0.03)
    t.box("wax", -0.1, 0.1, q, q + 0.24, 0, 0.004)
    h = 0.04 + k * 0.016
    t.box(pick("ochre", "clay"), -0.06, 0.05, q + 0.02, q + 0.02 + h, 0.004, 0.007)
    t.box("wine", -0.07, 0.06, q + 0.02 + h, q + 0.04 + h, 0.004, 0.007)
    t.box("dark", -0.015, 0.01, q + 0.02, q + 0.05, 0.007, 0.009)
anchor("healer-maelis", 9.4, F2, 162.0, YAW["s"])
# the sitters' room: two cots, one always warm
bed(10.95, F2, ZB + 0.02, "n", 0.85, "green", False)
bed(13.05, F2, ZB + 0.02, "n", 0.85, "ochre", True)
box("oak", 11.8, F2, 152.75, 12.2, F2 + 0.5, 153.1)
candle(12.0, F2 + 0.5, 152.92, True)
pegs(At(13.6, F2, 154.9, "w"), 0.6, ["bag"])
# the quiet room: the bed that faces the wrong way, a blanket over the window, a glass for a pulse
bed(6.6, F2, 157.28, "s", 1.05, "linen", True)
box("iron", 7.0, 10.42, ZB + 0.05, 9.0, 10.45, ZB + 0.08)
curtain("wine", 7.05, ZB + 0.1, 8.55, ZB + 0.1, 8.45, 10.42)            # (drawn, but not quite across)
box("oak", 7.6, F2 + 0.6, 156.7, 8.1, F2 + 0.64, 157.2)
for x in (7.62, 8.05):
    box("timber", x, F2, 156.75, x + 0.03, F2 + 0.6, 157.15)
candle(7.72, F2 + 0.64, 157.05, True)
for a, b in ((0, 0.04), (0.16, 0.2)):           # the sand glass
    box("brass", 7.88, F2 + 0.64 + a, 156.88, 8.0, F2 + 0.655 + a, 157.0)
box("glass", 7.9, F2 + 0.655, 156.9, 7.98, F2 + 0.72, 156.98)
box("glass", 7.925, F2 + 0.72, 156.925, 7.955, F2 + 0.74, 156.955)
box("glass", 7.9, F2 + 0.74, 156.9, 7.98, F2 + 0.8, 156.98)
t = At(XA, F2, 154.3, "e")                      # locks of hair in a row, dated, tied with thread: brown, then less so
t.box("oak", -0.95, 0.95, 1.15, 1.18, 0, 0.2)
for k in range(11):
    a = -0.85 + k * 0.17
    t.box("wax", a - 0.055, a + 0.055, 1.3, 1.52, 0, 0.004)
    t.box(("timber", "timber", "timber", "boards", "boards", "boards", "pewter", "pewter", "pewter", "limewash", "wax")[k], a - 0.012, a + 0.012, 1.33, 1.46, 0.004, 0.014)
    t.box("wine", a - 0.016, a + 0.016, 1.455, 1.47, 0.004, 0.018)
    number(At(XA + 0.004, F2, 154.3, "e"), a, 1.475, k + 1, "dark", 0.012)
armchair(9.35, F2, 154.4, "w", "green")
chair(7.6, F2, 155.7, "w", "linen")
chair(7.75, F2, 153.85, "e", "blue")
box("dark", 9.7, F2, 153.0, 10.1, F2 + 0.02, 153.3)                     # her shoes: soft, old in the cut, not a mark on them
for x in (9.75, 9.9):
    box("wine", x, F2 + 0.02, 153.03, x + 0.08, F2 + 0.08, 153.25)
    box("gold", x + 0.02, F2 + 0.08, 153.05, x + 0.06, F2 + 0.088, 153.1)
anchor("healer-quiet", 8.6, F2, 155.6, YAW["w"])

# ==== the garden ======================================================
GX0, GX1, GZ0, GZ1 = 12.4, 21.0, 148.6, 152.1
box("earth", GX0, 0, GZ0, GX1, 0.02, GZ1)
for x0, z0, x1, z1 in ((GX0, 150.0, GX1, 151.15), (12.45, 151.1, 13.55, GZ1)):   # the path
    x = x0
    while x < x1 - 0.02:
        e = min(x1, x + R.uniform(0.45, 0.75))
        box("flags", x + 0.01, 0.02, z0 + R.uniform(0, 0.05), e - 0.01, 0.05 + pick(0, 0.01), z1 - R.uniform(0, 0.05))
        x = e
box("stone", GDOOR[0] - 0.1, 0, 151.7, GDOOR[1] + 0.1, 0.1, GZ1)
box("bands", GX0 - 0.25, 0, GZ0, GX0, 1.9, 150.0)                       # the wall on the street's side, its gate
box("bands", GX0 - 0.25, 0, 151.1, GX0, 1.9, 151.75)
box("trim", GX0 - 0.3, 1.9, GZ0, GX0 + 0.05, 2.0, 150.0)
box("trim", GX0 - 0.3, 1.9, 151.1, GX0 + 0.05, 2.0, 151.75)
door("gate", GX0 - 0.12, 150.0, "z", 1.1, 0.05, 1.7, "lo", 1, "jade")
box("bands", GX1 - 0.05, 0, GZ0, GX1 + 0.2, 1.9, Z0)
box("trim", GX1 - 0.1, 1.9, GZ0, GX1 + 0.25, 2.0, Z0)


def bed_of(x0, z0, x1, z1, plants):
    box("brick", x0, 0, z0, x1, 0.24, z1)
    box("earth", x0 + 0.08, 0.24, z0 + 0.08, x1 - 0.08, 0.27, z1 - 0.08)
    n = len(plants)
    for i, (m, fl, h) in enumerate(plants):
        a0, a1 = x0 + 0.1 + (x1 - x0 - 0.2) * i / n, x0 + 0.1 + (x1 - x0 - 0.2) * (i + 1) / n
        for _ in range(int((a1 - a0) * (z1 - z0) * 34)):
            x, z, k = R.uniform(a0 + 0.04, a1 - 0.04), R.uniform(z0 + 0.13, z1 - 0.13), h * R.uniform(0.6, 1.1)
            box(m, x - 0.012, 0.27, z - 0.012, x + 0.012, 0.27 + k, z + 0.012)
            box(m, x - 0.045, 0.27 + k * 0.35, z - 0.035, x + 0.04, 0.27 + k * 0.75, z + 0.04)
            if fl:
                box(fl, x - 0.03, 0.27 + k * 0.85, z - 0.03, x + 0.03, 0.27 + k * 1.02, z + 0.03)
        box("oak", a0 + 0.02, 0.24, z1 - 0.11, a0 + 0.04, 0.5, z1 - 0.09)
        box("wax", a0 - 0.04, 0.43, z1 - 0.092, a0 + 0.1, 0.53, z1 - 0.082)
        number(At(a0 + 0.03, 0, z1 - 0.082, "n"), 0, 0.45, 3 + i * 4, "dark", 0.016)


bed_of(12.6, 148.7, 15.4, 149.8, [("leaf", "ochre", 0.4), ("green", None, 0.55), ("leaf", "wine", 0.35), ("green", "linen", 0.5)])
bed_of(15.7, 148.7, 18.0, 149.8, [("green", "blue", 0.45), ("leaf", "ochre", 0.6), ("leaf", None, 0.3)])
bed_of(14.3, 151.35, 16.6, 152.05, [("leaf", "linen", 0.3), ("green", "ochre", 0.45), ("leaf", "blue", 0.35)])
# the sweat house: a low dome of stone and plaster, a mouth to crawl in by, its fire built outside
tx, tz = 19.45, 149.55
for k, (r, y0, y1) in enumerate(((0.95, 0, 0.5), (0.9, 0.5, 0.8), (0.78, 0.8, 1.05), (0.6, 1.05, 1.24), (0.36, 1.24, 1.36))):
    rod("limewash" if k else "stone", tx, y0, tz, y1, r)
box("trim", tx - 0.32, 0, tz + 0.88, tx + 0.32, 0.78, tz + 0.98)
box("dark", tx - 0.22, 0.03, tz + 0.96, tx + 0.22, 0.6, tz + 0.985)
box("wine", tx - 0.1, 0.84, tz + 0.7, tx + 0.1, 1.0, tz + 0.82)         # the grandmother of the baths, over its door
box("wax", tx - 0.06, 0.9, tz + 0.82, tx + 0.06, 0.96, tz + 0.83)
box("brick", tx - 1.3, 0, tz - 0.4, tx - 0.88, 0.55, tz + 0.25)
box("dark", tx - 1.32, 0.06, tz - 0.25, tx - 1.28, 0.36, tz + 0.1)
box("lamp", tx - 1.33, 0.07, tz - 0.2, tx - 1.29, 0.13, tz + 0.05)
light(tx - 1.5, 0.5, tz)
for k in range(12):
    box(pick("timber", "oak"), 20.5, 0.02 + (k // 4) * 0.11, 148.72 + (k % 4) * 0.13, 20.92, 0.12 + (k // 4) * 0.11, 148.83 + (k % 4) * 0.13)
# the stingless bees: hollow logs stopped with clay, stacked under a little roof
for x in (17.3, 19.7):
    box("timber", x - 0.05, 0, 151.55, x + 0.05, 1.6, 151.65)
    box("timber", x - 0.05, 0, 151.95, x + 0.05, 1.75, 152.05)
for j in range(3):
    box("timber", 17.25, 0.42 + j * 0.38, 151.55, 19.75, 0.46 + j * 0.38, 152.05)
    for i in range(6 - j % 2):
        x, y = 17.55 + i * 0.38 + (j % 2) * 0.19, 0.46 + j * 0.38
        for a0, a1, b0, b1 in ((-0.14, 0.14, 0.06, 0.22), (-0.09, 0.09, 0.0, 0.28)):
            box("boards", x + a0, y + b0, 151.56, x + a1, y + b1, 152.03)
        box("clay", x - 0.09, y + 0.05, 151.545, x + 0.09, y + 0.23, 151.56)
        box("dark", x - 0.012, y + 0.13, 151.54, x + 0.012, y + 0.155, 151.546)
        if R.random() < 0.6:
            box("ochre", x - 0.02, y + 0.09, 151.53, x + 0.015, y + 0.12, 151.546)
for k in range(4):
    box("straw", 17.1, 1.55 + k * 0.07, 151.35 + k * 0.17, 19.9, 1.66 + k * 0.07, 151.6 + k * 0.17)
barrel(14.05, 0.02, 151.75, 0.26, 0.85)                                  # the rain butt under the pipe
rod("blue", 14.05, 0.87, 151.75, 0.88, 0.2)
bench(20.3, 0.04, 151.65, 0.95)
lantern(13.0, 3.0, 151.7, 2.45)
box("iron", 12.98, 3.0, 151.68, 13.02, 3.04, Z0)
anchor("healer-garden", 16.5, 0.05, 150.6, YAW["n"])

if __name__ == "__main__":
    print("""# The healer's house on the south quay, written by tools/tower-healer.py: a
# dispensary, a surgery, a ward, a loft of herbs and a garden, appended to the
# tower's plan. Don't edit by hand: run it again.
""")
    finish([("jade", "stone ice", (92, 148, 118), 10, 2900)])
