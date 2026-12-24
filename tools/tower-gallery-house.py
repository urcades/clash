#!/usr/bin/env python3
"""The crews' house at the Shooting Gallery (game/models/tower-gallery-house.txt,
appended to the tower's plan), and what is left of the court under the lane.

2026-12-24: the gun yard in the Rag Warren (tools/tower-gallery.py) had a lane,
a table and two people. This is the house it is run from, the one house of the
burnt block still standing, on the north side of the gatehouse, given what the
inn had (tools/tower-inn.py): rooms, stairs, doors, people with days. In game
metres (x east, y up, z north; the street east of it, the lane south):

  the house    x -166 .. -144, z -230 .. -215
  the gallery  x -188 .. -147.2, z -237.9 .. -230: a deck of old timber laid
               across the corridor from its outer wall to the lane's, 4.35 up,
               benches in tiers, where people sit to watch
  the yard     x -166 .. -146, z -215 .. -205: the ones nobody fetched

  cellar (-3.0)   a chamber of the ball court the lane is laid over: benches,
                  a painted wall, stone yokes, a ball; Olin's bed
  ground (0.15)   the slate room; the gun room; the cold room; Left Things
  first (4.35)    the kitchen; the two waiting rooms; Vesk's office; bunks;
                  the way out onto the gallery
  second (7.85)   the loft under what roof there is; the burnt end, open to
                  the sky, with the lookout, the pigeons and the beans

  and in the lane itself: the court's two stone rings, one in each side wall at
  the half line, and its middle marker, where the earth has worn off it

The game was real: olli (rubber, the ball), tlachtli (the court),
tlachtemalacatl (the stone ring) are Nahuatl. Whoever put the ball through the
ring might claim the cloaks of the people watching, who ran (Duran, Motolinia).

  doors: `mech door-gallery-<name> hinge` + `use ... door` (E, game/src/mech.rs)
  anchors: hearth-gallery*, candle-gallery-*, wick-gallery-*

tools/tower-city.mjs digs the cellar (HOUSES); tools/tower-gallery.py leaves
the house's ground clear and opens its door through the corridor's wall.

Run: python3 tools/tower-gallery-house.py > game/models/tower-gallery-house.txt
"""

import math

from house_kit import *  # noqa: F403 (the furniture and the walls)

begin("gallery", 41)
C0, G, F1, F2, TOP = -3.0, 0.15, 4.35, 7.85, 10.4   # the floors' tops; the eaves
X0, X1, Z0, Z1 = -166.0, -144.0, -230.0, -215.0     # outer
XA, XB, ZA, ZB = -165.6, -144.4, -229.6, -215.4     # inside
PX, PZ = -157.2, -222.4                             # the gun room's walls
SZ, LX = -221.5, -152.0                             # the slate room's north wall; Left Things' west
H = 2.15
D0, D1 = -237.9, -230.0                             # the gallery's front and back
GX0, GX1 = -188.0, -147.2


def on(along, at, s):
    """boxes on a wall's face: (mat, along0, along1, y0, y1, out0, out1)"""
    def b(m, a0, a1, y0, y1, o0, o1):
        if along == "x":
            box(m, a0, y0, at + s * o0, a1, y1, at + s * o1)
        else:
            box(m, at + s * o0, y0, a0, at + s * o1, y1, a1)
    return b


def flat(x, y, z, along="x", s=1):
    """boxes lying on a top at y: along the length, `v` across it, `o` up"""
    def b(m, a0, a1, v0, v1, o0, o1):
        if along == "x":
            box(m, x + s * a0, y + o0, z + v0, x + s * a1, y + o1, z + v1)
        else:
            box(m, x + v0, y + o0, z + s * a0, x + v1, y + o1, z + s * a1)
    return b


def gun(b, kind, a=0.0, v=0.0, o=0.0, stock="oak"):
    """a gun on its side in a frame (`on` or `flat`): its muzzle toward +a,
    its top toward +v"""
    def p(m, a0, a1, v0, v1, o0=0.008, o1=0.034):
        b(m, a + a0, a + a1, v + v0, v + v1, o + o0, o + o1)
    if kind == "pistol":
        p("iron", 0, 0.2, 0, 0.035)
        p("iron", 0.19, 0.2, 0.035, 0.044, 0.018, 0.024)
        p("iron", 0.05, 0.11, -0.03, 0, 0.012, 0.03)
        p(stock, -0.02, 0.035, -0.11, 0, 0.004, 0.038)
    elif kind == "revolver":
        p("iron", 0.09, 0.27, 0.005, 0.032, 0.012, 0.03)
        p("pewter", 0.03, 0.09, -0.012, 0.038, 0, 0.044)
        p("iron", 0, 0.1, 0.03, 0.042, 0.014, 0.028)
        p("iron", -0.02, 0.03, -0.02, 0.035)
        p(stock, -0.06, 0, -0.12, -0.01, 0.004, 0.038)
    else:
        l, bl = {"carbine": (0.8, 0.44), "rifle": (1.12, 0.68), "shotgun": (1.0, 0.62)}[kind]
        p(stock, 0, 0.22, -0.1, -0.005, 0.004, 0.044)
        p(stock, 0.2, 0.34, -0.055, 0.005, 0.006, 0.042)
        p("iron", 0.3, l - bl + 0.02, -0.035, 0.03, 0.004, 0.044)
        p(stock, l - bl, l - bl * 0.42, -0.035, 0.002, 0.004, 0.044)
        p("iron", l - bl, l, 0, 0.026, 0.01, 0.036)
        if kind == "shotgun":
            p("iron", l - bl, l - 0.04, -0.028, -0.002, 0.012, 0.034)
        if kind == "rifle":
            p("brass", 0.36, 0.56, 0.045, 0.075, 0.012, 0.036)
        if kind == "carbine":
            p("iron", 0.36, 0.42, -0.17, -0.035, 0.012, 0.034)
        p("brass", -0.008, 0, -0.1, -0.005, 0.004, 0.044)
        p("iron", 0.29, 0.37, -0.075, -0.066, 0.02, 0.028)


LONG, SHORT = ("rifle", "shotgun", "carbine"), ("pistol", "revolver")


def rounds(x, y, z, n, m="brass", r=0.007, h=0.045, gap=0.024, cols=6):
    for k in range(n):
        a, b = x + (k % cols) * gap, z + (k // cols) * gap
        box(m, a - r, y, b - r, a + r, y + h, b + r)
        box("copper", a - r * 0.6, y + h, b - r * 0.6, a + r * 0.6, y + h + 0.014, b + r * 0.6)


def lines(b, a0, a1, y0, y1, o, n, m="dark", tall=0.012):
    """writing: short rows on a face"""
    for k in range(n):
        y = y1 - (k + 0.7) * (y1 - y0) / n
        a = a0
        while a < a1 - 0.02:
            e = min(a1, a + R.uniform(0.03, 0.1))
            b(m, a, e, y, y + tall, o, o + 0.004)
            a = e + 0.018
            if R.random() < 0.12:
                break


FONT = {"E": "###/#../##./#../###", "N": "#..#/##.#/#.##/#..#/#..#", "K": "#..#/#.#./##../#.#./#..#", "O": ".##./#..#/#..#/#..#/.##.",
        "Y": "#.#/#.#/.#./.#./.#.", "A": ".##./#..#/####/#..#/#..#", "D": "###./#..#/#..#/#..#/###.", "R": "###./#..#/###./#.#./#..#"}


def word(b, text, a, y, q, o, m, way=-1):
    """a word in big square letters of `q` m strokes; a reader's right is -a on an `At` (way -1)"""
    for ch in text:
        rows = FONT[ch].split("/")
        for r, row in enumerate(rows):
            for k, c in enumerate(row):
                if c == "#":
                    e = sorted((a + way * k * q, a + way * (k + 1) * q))
                    b(m, e[0], e[1], y + (len(rows) - 1 - r) * q * 1.45, y + (len(rows) - r) * q * 1.45, o, o + 0.006)
        a += way * (len(rows[0]) + 1) * q


def bill(b, a, y, w=0.34, h=0.46, hot=True):
    """a paper pasted up: a jagged thunder mark over a few lines"""
    b(pick("linen", "wax"), a - w / 2, a + w / 2, y, y + h, 0, 0.005)
    if hot:
        for k, (da, dy) in enumerate(((0.05, 0.4), (0.0, 0.34), (0.05, 0.3), (-0.02, 0.24), (0.02, 0.2))):
            b("fresco-red", a + da - 0.045, a + da + 0.03, y + dy * h / 0.46, y + (dy + 0.05) * h / 0.46, 0.005, 0.009)
    lines(b, a - w / 2 + 0.04, a + w / 2 - 0.03, y + 0.03, y + (0.18 if hot else h - 0.04), 0.005, 3 if hot else 8)


def tally(b, a, y, n, m="wax", h=0.11):
    """strokes in fives"""
    for k in range(n):
        g = a + (k // 5) * 0.17
        if k % 5 < 4:
            b(m, g + k % 5 * 0.03, g + k % 5 * 0.03 + 0.009, y, y + h, 0, 0.005)
        else:
            for q in range(6):
                b(m, g - 0.015 + q * 0.021, g + 0.008 + q * 0.021, y + 0.02 + q * h * 0.12, y + 0.034 + q * h * 0.12, 0.004, 0.008)


def bag(x, y, z, along="x", m="linen"):
    a, b = (0.27, 0.15) if along == "x" else (0.15, 0.27)
    box(m, x - a, y + 0.02, z - b, x + a, y + 0.14, z + b)
    box(m, x - a * 0.84, y, z - b * 0.84, x + a * 0.84, y + 0.17, z + b * 0.84)


def hat(x, y, z, m=None):
    m = m or pick("leather", "dark", "timber", "green", "wine", "straw", "blue")
    r = pick(0.14, 0.16, 0.18)
    rod(m, x, y, z, y + 0.016, r)
    rod(m, x, y + 0.016, z, y + pick(0.1, 0.13, 0.15), 0.085)
    rod(pick("ochre", "dark", "linen"), x, y + 0.018, z, y + 0.04, 0.089)


def tag(x, y, z):
    box("linen", x - 0.02, y, z - 0.004, x + 0.02, y + 0.035, z + 0.004)


def char(b, a0, a1, y0, y1, n):
    """soot and burnt patches up a wall"""
    for _ in range(n):
        w, t = R.uniform(0.3, 1.3), R.uniform(0.3, 1.2)
        a, y = R.uniform(a0, max(a0 + 0.01, a1 - w)), R.uniform(y0, max(y0 + 0.01, y1 - t))
        b("dark", a, min(a1, a + w), y, min(y1, y + t), 0, 0.006)
        b("dark", a + w * 0.2, min(a1, a + w * 0.75), y + t, min(y1, y + t * 1.7), 0, 0.005)


def mend(b, a0, a1, y0, y1, n):
    """boards, a door, a sheet of old copper nailed over what fell out"""
    for _ in range(n):
        w, t = R.uniform(0.6, 1.5), R.uniform(0.5, 1.3)
        a, y = R.uniform(a0, a1 - w), R.uniform(y0, y1 - t)
        m = pick("boards", "boards", "timber", "copper", "roof")
        k = max(1, round(t / 0.2)) if m in ("boards", "timber") else 1
        for q in range(k):
            b(m if q % 3 else pick(m, "oak"), a + R.uniform(-0.08, 0.05), a + w + R.uniform(-0.05, 0.08), y + q * t / k, y + (q + 0.94) * t / k, 0, 0.03 + (q % 2) * 0.006)
        for e in (a + 0.08, a + w - 0.1):
            b("iron", e, e + 0.02, y + 0.05, y + 0.07, 0.03, 0.045)


def inner(x0, z0, x1, z1, y0, y1, ds=(), m="limewash", hole=()):
    """an inside wall, its doorways cased, a tarred skirting"""
    wall(m, x0, z0, x1, z1, y0, y1, [(a, b, y0, y0 + H) for a, b in ds] + list(hole))
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a, b in ds:
        casing(*((a, z0, b, z1) if along == "x" else (x0, a, x1, b)), y0, y0 + H)
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a, b in sorted(ds) for v in (a - 0.12, b + 0.12)] + [hi]
    for a, b in zip(cuts[::2], cuts[1::2]):
        if b - a > 0.05:
            if along == "x":
                box("timber", a, y0, z0 - 0.018, b, y0 + 0.13, z1 + 0.018)
            else:
                box("timber", x0 - 0.018, y0, a, x1 + 0.018, y0 + 0.13, b)


def coffin(x, y, z, along="z", l=1.9, m="boards", lid=True):
    """six sides, wide at the shoulder"""
    for a0, a1, w in ((-0.5, -0.32, 0.2), (-0.32, -0.12, 0.27), (-0.12, 0.2, 0.24), (0.2, 0.5, 0.19)):
        for q, (s0, s1, y0, y1) in enumerate(((-1, 1, 0, 0.03), (-1, -0.86, 0.03, 0.36), (0.86, 1, 0.03, 0.36)) + (((-1, 1, 0.36, 0.385),) if lid else ())):
            if along == "z":
                box(m if q < 3 else "oak", x + s0 * w, y + y0, z + a0 * l, x + s1 * w, y + y1, z + a1 * l)
            else:
                box(m if q < 3 else "oak", x + a0 * l, y + y0, z + s0 * w, x + a1 * l, y + y1, z + s1 * w)


def figure_painted(b, a, y, s, m, pose, o=0.004):
    """one of the wall's people, a head tall in blocks: run (their cloaks gone), play, sit"""
    def p(mt, a0, a1, y0, y1, e=0):
        b(mt, a + a0 * s, a + a1 * s, y + y0 * s, y + y1 * s, o, o + 0.008 + e)
    k = -1 if pose == "runl" else 1

    def q(mt, a0, a1, y0, y1, e=0):
        p(mt, min(k * a0, k * a1), max(k * a0, k * a1), y0, y1, e)
    q(m, -0.12, 0.14, 0.78, 1.02)                         # the head, its big nose, an ear spool, feathers
    q(m, 0.14, 0.2, 0.84, 0.92)
    q("fresco-blue", -0.08, 0.0, 0.84, 0.92, 0.003)
    q("fresco-ochre" if pose != "play" else "fresco-blue", -0.3, 0.1, 1.02, 1.1)
    q("fresco-blue" if pose != "play" else "fresco-red", -0.4, -0.12, 1.1, 1.2)
    if pose.startswith("run"):
        q(m, -0.1, 0.12, 0.42, 0.78)
        q("linen", -0.11, 0.13, 0.4, 0.48, 0.003)
        q(m, 0.1, 0.36, 0.66, 0.73)                       # arms flung out, legs at full stretch
        q(m, 0.3, 0.37, 0.73, 0.86)
        q(m, -0.34, -0.08, 0.6, 0.67)
        q(m, 0.06, 0.3, 0.3, 0.42)
        q(m, 0.24, 0.32, 0.04, 0.32)
        q(m, 0.24, 0.4, 0, 0.05)
        q(m, -0.26, -0.02, 0.28, 0.42)
        q(m, -0.42, -0.2, 0.2, 0.3)
    elif pose == "play":
        q(m, -0.12, 0.14, 0.4, 0.78)
        q("leather", -0.2, 0.22, 0.38, 0.56, 0.004)       # the yoke at the hip
        q(m, 0.1, 0.34, 0.6, 0.67)
        q(m, -0.32, -0.1, 0.48, 0.55)
        q(m, 0.04, 0.36, 0.26, 0.38)
        q(m, 0.28, 0.36, 0.06, 0.28)
        q(m, -0.3, -0.04, 0.2, 0.38)
        q("leather", -0.42, -0.24, 0.1, 0.24)
    else:
        q("fresco-ochre", -0.2, 0.2, 0.1, 0.74)
        q(m, 0.06, 0.3, 0.56, 0.64, 0.003)
        q(m, -0.22, 0.3, 0, 0.12)


def ring(x, y, z, s, m="stone"):
    """the court's ring: a stone disc on edge standing out of the side wall
    (s: which way), a hole through it no wider than the ball, a serpent round it"""
    r, hole, t = 0.62, 0.2, 0.13
    n = 12
    for i in range(n):                                    # rows, the hole left out
        y0, y1 = -r + 2 * r * i / n, -r + 2 * r * (i + 1) / n
        c = (y0 + y1) / 2
        w = math.sqrt(max(0, r * r - c * c))
        g = math.sqrt(max(0, hole * hole - c * c)) if abs(c) < hole else 0
        for q in (-1, 1):
            box(m, x - t, y + y0, z + s * (r + 0.02) + q * g, x + t, y + y1, z + s * (r + 0.02) + q * w)
    zc = z + s * (r + 0.02)
    for i in range(20):                                   # the serpent, both faces: scales, a head that meets its tail
        a = 2 * math.pi * i / 20
        q = 0.07 if i else 0.12
        for f in (-1, 1):
            u, v = zc + math.cos(a) * 0.44, y + math.sin(a) * 0.44
            box("trim" if i % 2 else "fresco-red", x + f * t, v - q, u - q, x + f * (t + (0.035 if i else 0.06)), v + q, u + q)
    box(m, x - 0.2, y - 0.3, z, x + 0.2, y + 0.3, z + s * 0.2)     # its tenon in the wall


# ==== the lane, over the court ========================================
MX = -190.0
for zz, s in ((-238.0, -1), (-262.0, 1)):
    ring(MX, 2.75, zz, s, "oldstone" if s < 0 else "stone")
    b = on("x", zz, s)
    for k in range(9):                                    # the court's own courses showing through the crews' wall
        a = MX - 4.4 + k * 0.98
        for j in range(3):
            if R.random() < 0.72:
                b(pick("oldstone", "pale", "oldstone"), a + (j % 2) * 0.4, a + (j % 2) * 0.4 + 0.95, 1.55 + j * 0.5, 2.03 + j * 0.5, 0, pick(0.02, 0.035, 0.05))
    for k in range(26):                                   # a band of frets, most of it shot off
        if R.random() < 0.62:
            a = MX - 4.4 + k * 0.34
            b("fresco-red", a, a + 0.24, 3.2, 3.26, 0, 0.06)
            b("fresco-red", a, a + 0.06, 3.0, 3.2, 0, 0.06)
            b("fresco-red", a + 0.12, a + 0.24, 3.06, 3.12, 0, 0.06)
    for _ in range(120):                                  # where the rounds went
        a, y = R.gauss(-190, 16), R.uniform(0.5, 3.4)
        if -225.5 < a < -154.5:
            q = R.uniform(0.02, 0.055)
            b("dark", a - q, a + q, y - q * 0.8, y + q * 0.8, 0, 0.006)
            b("dark", a - q * 1.9, a + q * 0.3, y - q * 0.3, y + q * 0.4, 0, 0.005)
    for a, n in ((-170, 23), (-201, 41), (-213, 14)):     # the crews' count, in whitewash
        tally(b, a, 1.5, n, "limewash", 0.3)
    for a in (-160.5, -178.0, -205.5, -220.0):            # distances painted up in strokes of ten paces
        for k in range(max(1, round(abs(a + 162) / 10))):
            b("limewash", a + k * 0.16, a + k * 0.16 + 0.07, 2.5, 2.95, 0, 0.007)
# the middle marker, where feet have worn the earth off it: a disc, a player on it, a ring of dots
for i in range(14):
    zz = -0.9 + 1.8 * (i + 0.5) / 14
    w = math.sqrt(0.81 - zz * zz)
    box("oldstone", MX - w, 0, -250.9 + zz - 0.064, MX + w, 0.012, -250.9 + zz + 0.064)
fl = flat(MX, 0.012, -250.9 - 0.5, "x")
figure_painted(lambda m, a0, a1, y0, y1, o0, o1: fl({"fresco-red": "hollow"}.get(m, m), a0, a1, y0, y1, 0, o1), 0, 0, 0.86, "hollow", "play", 0)
for i in range(18):
    a = 2 * math.pi * i / 18
    box("hollow", MX + math.cos(a) * 0.8 - 0.035, 0.012, -250.9 + math.sin(a) * 0.8 - 0.035, MX + math.cos(a) * 0.8 + 0.035, 0.018, -250.9 + math.sin(a) * 0.8 + 0.035)
for k in range(70):                                       # the court's line across, coming up in pieces
    zz = -261.8 + k * 0.34
    if R.random() < 0.5 and abs(zz + 250.9) > 1:
        box(pick("oldstone", "pale"), MX - 0.09, 0, zz, MX + 0.09, 0.008, zz + 0.3)
for _ in range(90):                                       # brass in the dirt; dark places with sand thrown on them
    x, z = R.choice((-162, -165, -172, -208, -215, -218)) + R.gauss(0, 2), R.gauss(-250, 5)
    if -261.5 < z < -238.5:
        box("brass", x, 0, z, x + pick(0.014, 0.05), 0.014, z + pick(0.014, 0.04))
for x, z in ((-168.4, -247), (-181, -255.5), (-199.5, -244.6), (-211, -251.4), (-163, -252.6)):
    for _ in range(14):
        a, b_, q = R.gauss(x, 0.5), R.gauss(z, 0.4), R.uniform(0.1, 0.34)
        box(pick("straw", "straw", "dark"), a - q, 0, b_ - q * 0.7, a + q, 0.006 + R.uniform(0, 0.004), b_ + q * 0.7)

# the guns lent tonight, on the crews' table (`gallery-gun-*`, tools/tower-gallery.py)
for i, k in enumerate(("pistol", "revolver", "carbine", "rifle", "shotgun")):
    l = {"pistol": 0.2, "revolver": 0.2, "carbine": 0.8, "rifle": 1.12, "shotgun": 1.0}[k]
    f = flat(-151.0, 0.9, -245.4 + i * 1.2 - l / 2, "z")
    f(pick("green", "wine", "leather"), -0.06, l + 0.06, -0.26, 0.2, 0, 0.004)
    gun(f, k, 0, 0.02 - (0.1 if i == 2 else 0), 0.004)
    rounds(-150.78, 0.904, -245.4 + i * 1.2 - 0.1, 5, cols=2, gap=0.03)

# ==== under the house: the court's own room ===========================
LIDX, LIDZ = (-165.6, -157.0), (-226.4, -215.4)
box("dark", -165.8, C0 - 0.3, -226.6, -155.7, C0 - 0.06, -215.2)


def fitted(x0, z0, x1, z1, y0, y1):
    """a wall of fitted stones, no two the same, standing a little proud"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    a0, a1 = (x0, x1) if along == "x" else (z0, z1)
    y = y0
    while y < y1 - 0.02:
        e = min(y1, y + pick(0.42, 0.5, 0.58))
        a = a0
        while a < a1 - 0.01:
            f = min(a1, a + R.uniform(0.5, 1.15))
            if a1 - f < 0.3:
                f = a1
            p = pick(0, 0.012, 0.022, 0.035)
            m = pick("oldstone", "oldstone", "stone", "pale")
            if along == "x":
                box(m, a + 0.005, y + 0.005, z0 - p, f - 0.005, e - 0.005, z1 + p)
            else:
                box(m, x0 - p, y + 0.005, a + 0.005, x1 + p, e - 0.005, f - 0.005)
            a = f
        y = e
    if along == "x":
        box("dark", x0, y0, z0 + 0.01, x1, y1, z1 - 0.01)
    else:
        box("dark", x0 + 0.01, y0, z0, x1 - 0.01, y1, z1)


CF = C0 - 0.06
fitted(-165.8, -226.4, -165.5, -215.4, CF, -0.4)
fitted(-165.5, -226.6, -157.2, -226.3, CF, -0.4)
fitted(-165.5, -215.4, -155.7, -215.15, CF, -0.4)
fitted(-157.35, -226.3, -157.05, -216.75, CF, -0.4)
fitted(-155.85, -221.5, -155.65, -215.4, CF, -0.4)
fitted(-157.05, -221.6, -155.85, -221.3, CF, -0.4)
box("stone", -157.35, -0.7, -216.75, -157.05, -0.4, -215.4)
z = -226.3
while z < -215.41:                                        # its floor: plaster over slabs, painted red once
    e = min(-215.4, z + pick(0.7, 0.85, 1.0))
    x = -165.5
    while x < -155.86:
        f = min(-155.85, x + R.uniform(0.7, 1.3))
        if x < -157.2 or z > -221.4:
            box(pick("oldstone", "pale", "oldstone"), x + 0.006, CF, z + 0.006, f - 0.006, C0 - pick(0, 0.006, 0.01), e - 0.006)
            if R.random() < 0.4 and f < -157.4:
                q = R.uniform(0.1, 0.3)
                box("fresco-red", x + q, C0 - 0.012, z + 0.1, f - 0.12, C0 + 0.003, e - 0.12)
        x = f
    z = e
# the lid over it, less the stair's well
box("stone", XA, -0.4, -226.4, -157.0, G - 0.05, ZB)
box("stone", XA, 0, ZA, -157.0, G - 0.05, -226.4)
box("stone", -155.8, 0, SZ, LX, G - 0.05, ZB)
box("stone", -157.0, 0, ZA, XB, G - 0.05, SZ + 0.2)
box("stone", LX, 0, SZ, XB, G - 0.05, ZB)
RISE = (G - C0) / 16
for k in range(1, 16):                                    # down along the stair hall's west side
    y = G - k * RISE
    a = -221.0 + (k - 1) * 0.28
    box("oldstone" if k > 7 else "stone", -157.0, y - 0.45, a, -155.8, y - (0.006 if k % 3 == 0 else 0), a + 0.29)
    box("trim", -156.75, y - 0.02, a + 0.02, -156.1, y - 0.004, a + 0.27)
wall("stone", -157.05, -221.32, -155.8, -221.0, -0.4, G - 0.05)
# the benches down both long sides, sloped as the court's are
for x, s in ((-165.5, 1), (-157.35, -1)):
    n = -226.3 if s > 0 else -225.9
    for i, (d, y) in enumerate(((0.62, 0.4), (0.44, 0.52), (0.3, 0.64), (0.16, 0.78))):
        a = n
        while a < -218.6:
            e = min(-218.5, a + R.uniform(0.7, 1.2))
            box("oldstone" if i % 2 == 0 else "pale", x, C0 + (0 if i == 0 else y - 0.13), a + 0.004, x + s * d, C0 + y - R.choice((0, 0.004)), e - 0.004)
            a = e
    for k in range(17):
        if R.random() < 0.8:
            a = n + 0.1 + k * 0.42
            box("fresco-red", x + s * 0.62, C0 + 0.12, a, x + s * 0.628, C0 + 0.3, a + 0.2)
            box("fresco-ochre", x + s * 0.62, C0 + 0.18, a + 0.26, x + s * 0.627, C0 + 0.24, a + 0.36)
# the painted wall (its south end): the ball going through the ring, and everybody leaving
b = on("x", -226.3, 1)
b("plaster", -165.0, -157.7, C0 + 0.72, -0.62, 0.03, 0.045)
for k in range(24):                                       # plaster gone in places
    a, y = R.uniform(-165, -158), R.choice((R.uniform(C0 + 0.72, C0 + 0.95), R.uniform(-0.95, -0.7)))
    b("oldstone", a, a + R.uniform(0.15, 0.5), y, y + R.uniform(0.08, 0.2), 0.045, 0.05)
b("fresco-ochre", -164.9, -157.8, C0 + 0.86, C0 + 0.92, 0.045, 0.05)
b("fresco-blue", -164.9, -157.8, -0.78, -0.72, 0.045, 0.05)
bb = lambda m, a0, a1, y0, y1, o0, o1: b(m, a0, a1, y0, y1, 0.045, 0.045 + o1 - o0 + 0.002)
for i, (a, m) in enumerate(((-158.4, "fresco-red"), (-159.15, "fresco-ochre"), (-159.85, "fresco-red"))):
    figure_painted(bb, a, C0 + 0.94, 0.86, m, "run")
for i, (a, m) in enumerate(((-164.6, "fresco-red"), (-163.85, "fresco-ochre"))):
    figure_painted(bb, a, C0 + 0.94, 0.86, m, "runl")
figure_painted(bb, -162.3, C0 + 0.94, 0.95, "fresco-red", "play")
for i in range(14):                                       # the ring, the ball in it
    a = 2 * math.pi * i / 14
    b("fresco-blue", -161.15 + math.cos(a) * 0.3 - 0.06, -161.15 + math.cos(a) * 0.3 + 0.06, C0 + 1.62 + math.sin(a) * 0.3 - 0.06, C0 + 1.62 + math.sin(a) * 0.3 + 0.06, 0.045, 0.054)
for r0, r1 in ((0.13, 0.07), (0.07, 0.13), (0.1, 0.1)):
    b("dark", -161.15 - r0, -161.15 + r0, C0 + 1.62 - r1, C0 + 1.62 + r1, 0.045, 0.056)
for k in range(7):                                        # and cloaks, dropped, in a heap by the player
    b(("fresco-blue", "fresco-ochre", "linen", "fresco-red")[k % 4], -161.75 + k * 0.14 + R.uniform(-0.03, 0.03), -161.5 + k * 0.14, C0 + 0.94 + (k % 3) * 0.08, C0 + 1.06 + (k % 3) * 0.08, 0.045, 0.055 + (k % 2) * 0.002)
# what stands in it: two stone yokes on a block, the ball on its cushion, Olin's bed, his lamp
box("oldstone", -161.95, C0, -225.75, -160.75, C0 + 0.5, -225.2)
b2 = on("x", -225.2, 1)
for k in range(5):
    b2("hollow", -161.8 + k * 0.2, -161.68 + k * 0.2, C0 + 0.14, C0 + 0.34, 0, 0.005)
for x, m in ((-161.62, "jade"), (-161.05, "pale")):       # a yoke: a horseshoe of polished stone, to be worn at the hip
    for (x0, x1, z0, z1) in ((-0.2, -0.1, -0.2, 0.16), (0.1, 0.2, -0.2, 0.16), (-0.16, 0.16, -0.24, -0.14)):
        box(m, x + x0, C0 + 0.5, -225.45 + z0, x + x1, C0 + 0.62, -225.45 + z1)
box("timber", -160.2, C0, -223.0, -159.7, C0 + 0.42, -222.5)
box("wine", -160.16, C0 + 0.42, -222.96, -159.74, C0 + 0.48, -222.54)
rod("dark", -159.95, C0 + 0.5, -222.75, C0 + 0.64, 0.115)
rod("dark", -159.95, C0 + 0.46, -222.75, C0 + 0.68, 0.075)
bed(-161.6, C0, -215.44, "s", 0.95, "ochre")
rug(-162.9, -220.4, -160.2, -218.7, C0, "blue", "ochre", "wine")
chair(-159.0, C0, -218.4, "s", "green")
barrel(-158.0, C0, -218.1, 0.28, 0.7)
candle(-158.0, C0 + 0.7, -218.1, True)
book(-160.6, C0, -216.0)
hat(-158.7, C0 + 0.46, -217.3, "straw")
pegs(At(-165.5, C0, -217.2, "e"), 1.2, ["cloak", "bag"])
jug(-160.5, C0, -217.1)
box("oak", -164.9, C0, -217.0, -164.86, C0 + 1.35, -216.96)  # his broom
box("straw", -165.02, C0, -217.12, -164.74, C0 + 0.3, -216.84)
light(-161.2, C0 + 1.75, -223.4, 2)
candle(-164.0, C0 + 0.78, -224.6, False)
candle(-158.0, C0 + 0.78, -224.9, False)
for k in range(5):                                        # offerings on the bench: marigolds, a cup, maize
    x = -165.3 + (k % 2) * 0.1
    box(pick("ochre", "ochre", "lamp") if k != 2 else "clay", x, C0 + 0.78, -222.4 + k * 0.22, x + 0.08, C0 + 0.84, -222.32 + k * 0.22)

# ==== the shell =======================================================
FRONT = (-225.8, -224.6, G, 2.5)
YARDD = (-150.7, -149.5)
WE = {0: [(-223.7, -222.2, 1.1, 2.7), (-220.0, -217.2, 0.95, 2.75)], 1: [(-228.6, -227.2, F1 + 0.8, F1 + 2.4), (-223.6, -222.5, F1, F1 + H), (-219.6, -218.2, F1 + 0.8, F1 + 2.4)]}
WN = {0: [(-155.6, -154.5, G, G + H), (-163.6, -162.4, G, G + H), (-150.2, -148.8, 1.3, 2.7)], 1: [(-164.2, -162.8, F1 + 0.8, F1 + 2.4), (-160.6, -159.2, F1 + 0.8, F1 + 2.4), (-154.0, -152.9, F1 + 1.2, F1 + 2.7), (-149.3, -147.9, F1 + 0.8, F1 + 2.4)]}
WW = {0: [(-227.6, -226.0, 1.1, 2.8)], 1: [(-227.4, -226.0, F1 + 0.8, F1 + 2.4)]}
WS = {1: [(-163.6, -161.2, F1 + 0.8, F1 + 2.5), (-157.8, -156.7, F1 + 0.9, F1 + 2.3), (-155.1, -154.0, F1 + 0.9, F1 + 2.3), (-152.95, -151.85, F1, F1 + H), (-149.6, -147.4, F1 + 0.8, F1 + 2.4)]}
STOREY = [(0.0, F1 - 0.15), (F1 - 0.15, F2 - 0.15)]
SKIN = [("stone", "limewash"), ("brick", "limewash")]
for f, (y0, y1) in enumerate(STOREY):
    mo, mi = SKIN[f]
    e = [FRONT] + WE[0] if f == 0 else WE[1]
    s = [(YARDD[0], YARDD[1], G, G + H)] if f == 0 else WS[1]
    wall(mo, X1 - 0.36, Z0, X1, Z1, y0, y1, e)
    wall(mi, XB, ZA, X1 - 0.36, ZB, y0, y1, e)
    wall(mo, X0, Z1 - 0.36, X1 - 0.36, Z1, y0, y1, WN[f])
    wall(mi, XA, ZB, XB, Z1 - 0.36, y0, y1, WN[f])
    wall(mo, X0, Z0, X0 + 0.36, Z1 - 0.36, y0, y1, WW[f])
    wall(mi, X0 + 0.36, ZA, XA, ZB, y0, y1, WW[f])
    wall(mo, X0 + 0.36, Z0, X1 - 0.36, Z0 + 0.36, y0, y1, s)
    wall(mi, XA, Z0 + 0.36, XB, ZA, y0, y1, s)
    for a0, a1, b0, b1 in (WE[f][0], WE[f][-1]):
        window(XB, a0, X1, a1, b0, b1, pick("wine", "linen") if f else None, -1)
    for a0, a1, b0, b1 in WN[f][2:] if f == 0 else WN[f]:
        window(a0, ZB, a1, Z1, b0, b1, pick("ochre", "linen", "green") if f and a1 != -152.9 else None, -1)
    for a0, a1, b0, b1 in WW[f]:
        window(X0, a0, XA, a1, b0, b1, None, 1)
    for a0, a1, b0, b1 in s:
        if b1 - b0 < H - 0.1:
            window(a0, Z0, a1, ZA, b0, b1, None, 1)
SIDES = [("z", X1, 1, Z0, Z1), ("x", Z1, 1, X0, X1), ("z", X0, -1, Z0, Z1)]
HOLES = {0: (WE, FRONT), 1: (WN, None), 2: (WW, None)}
for i, (along, at, s, a0, a1) in enumerate(SIDES):
    b = on(along, at, s)
    for f in (0, 1):
        for h in HOLES[i][0][f] + ([FRONT] if i == 0 and f == 0 else []):
            b("trim" if f == 0 else "stone", h[0] - 0.18, h[1] + 0.18, h[3], h[3] + 0.24, 0, 0.06)
            if h[2] > (G, F1)[f] + 0.1:
                b("trim" if f == 0 else "stone", h[0] - 0.12, h[1] + 0.12, h[2] - 0.12, h[2], 0, 0.1)
            for k in range(3):                            # soot, up from each light the fire came out of
                w = (h[1] - h[0]) * (0.9 - k * 0.2)
                c = (h[0] + h[1]) / 2 + R.uniform(-0.15, 0.15)
                if f == 1:
                    b("dark", c - w / 2, c + w / 2, h[3] + 0.24 + k * 0.32, h[3] + 0.56 + k * 0.32, 0, 0.008)
    b("trim", a0, a1, F1 - 0.4, F1 - 0.2, 0, 0.08)
    b("stone", a0, a1, 0, 0.35, 0, 0.07) if i != 0 else [b("stone", p, q, 0, 0.35, 0, 0.07) for p, q in ((a0, FRONT[0] - 0.05), (FRONT[1] + 0.05, a1))]
# what is left of the top storey: whole at the west, a broken edge round the burnt end
def broken(along, at0, at1, a0, a1, step, hs, m="brick"):
    n = round((a1 - a0) / step)
    for k in range(n):
        p, q = a0 + (a1 - a0) * k / n, a0 + (a1 - a0) * (k + 1) / n
        y = F2 - 0.15
        for j in range(12):
            e = y + 0.28
            if e > F2 + hs(p, k) + 0.05:
                break
            mm_ = "dark" if R.random() < 0.14 + 0.1 * j else m
            if along == "x":
                box(mm_, p, y, at0, q, e, at1)
            else:
                box(mm_, at0, y, p, at1, e, q)
            y = e


def jag(lo, hi):
    return lambda a, k: lo + (hi - lo) * R.random()


FW = [(-227.4, -226.0, F2 + 0.8, F2 + 2.2), (-219.6, -218.2, F2 + 0.8, F2 + 2.2)]
for m, x0, x1 in (("brick", X0, X0 + 0.36), ("boards", X0 + 0.36, XA)):
    wall(m, x0, Z0, x1, Z1, F2 - 0.15, TOP, FW)
FS = [(-162.9, -161.4, F2 + 0.8, F2 + 2.2)]
for zz in ((Z0, Z0 + 0.4), (ZB, Z1)):
    wall("brick", XA, zz[0], LX + 0.1, zz[1], F2 - 0.15, TOP, FS)
    window(FS[0][0], zz[0], FS[0][1], zz[1], *FS[0][2:], None, 1 if zz[0] < -225 else -1)
for a0, a1, b0, b1 in FW:
    window(X0, a0, XA, a1, b0, b1, None, 1)
broken("z", X1 - 0.4, X1, Z0, Z1, 0.5, jag(0.85, 1.5))
broken("x", Z0, Z0 + 0.4, LX + 0.1, X1 - 0.4, 0.5, jag(0.85, 1.9))
broken("x", ZB, Z1, LX + 0.1, X1 - 0.4, 0.5, jag(0.9, 2.4))
inner(PX - 0.1, ZA, PX + 0.1, ZB, F2, TOP, [(-221.3, -220.2)], "boards")
wall("brick", LX - 0.1, ZA, LX + 0.1, ZB, F2 - 0.15, TOP, [(-221.5, -220.4, F2, F2 + H)])
casing(LX - 0.1, -221.5, LX + 0.1, -220.4, F2, F2 + H)
for sz in (-1, 1):                                        # the corner posts, burnt to points
    for x in (-148.2, -144.9):
        z = -222.5 + sz * 6.6
        for k in range(R.randrange(6, 11)):
            q = 0.13 - k * 0.009
            box("dark" if k > 2 else "timber", x - q, F2 + k * 0.32, z - q, x + q, F2 + (k + 1) * 0.32, z + q)
# the roof: a ridge along x over what is left, tiles, boards where tiles are gone, one place open
RX0, RX1, ZC, HALF, ROWS = X0 - 0.35, LX + 0.4, -222.5, 7.5, 13
for k in range(ROWS):
    d0, d1 = HALF + 0.45 - k * (HALF + 0.45) / ROWS, HALF + 0.45 - (k + 1) * (HALF + 0.45) / ROWS
    y = TOP - 0.1 + k * 0.27
    for s in (-1, 1):
        x = RX0
        while x < RX1 - 0.01:
            e = min(RX1, x + R.uniform(0.7, 1.7))
            r = R.random()
            gap = s < 0 and 7 <= k <= 9 and -156.6 < x < -154.6
            if not gap:
                box("roof" if r < 0.72 else pick("boards", "copper", "timber"), x, y, ZC + s * d0, e - 0.01, y + 0.16 + (0.02 if r > 0.72 else R.choice((0, 0.012))), ZC + s * (d1 - 0.1))
            x = e
        box("timber", RX0, y - 0.03, ZC + s * d0 - s * 0.1, RX1, y, ZC + s * d1) if k % 3 == 0 else None
    if k < ROWS - 1:
        for x0, x1 in ((X0, X0 + 0.4), (LX - 0.3, LX + 0.1)):
            box("brick" if k < 8 else "boards", x0, y, ZC - d1 - 0.1, x1, y + 0.27, ZC + d1 + 0.1)
box("copper", RX0, TOP - 0.1 + ROWS * 0.27 - 0.1, ZC - 0.22, RX1, TOP - 0.1 + ROWS * 0.27 + 0.08, ZC + 0.22)
for x in (-163.0, -159.6, -155.0):                        # ties across the loft
    box("timber", x - 0.1, TOP - 0.1, ZA, x + 0.1, TOP + 0.12, ZB)
    box("timber", x - 0.07, TOP + 0.12, ZC - 0.07, x + 0.07, TOP + ROWS * 0.27 - 0.2, ZC + 0.07)
# a chimney up from the slate room's stove, through the kitchen
for y0, y1, r in ((F1 - 0.2, F2 + 2.4, 0.34), (F2 + 2.4, F2 + 2.6, 0.42)):
    box("brick", -151.3 - r, y0, -221.55 - r, -151.3 + r, y1, -221.55 + r)
box("dark", -151.45, F2 + 2.6, -221.7, -151.15, F2 + 2.72, -221.4)

# the street's front: a crossed pair of guns cut out of old iron over the door, soot, boards, bills
b = on("z", X1, 1)
skin = b


def b(m, a0, a1, y0, y1, o0, o1):                          # (soot lies on wall, not across a window or the balcony's door)
    if not any(a0 < q[1] and a1 > q[0] and y0 < q[3] and y1 > q[2] for q in WE[1]):
        skin(m, a0, a1, y0, y1, o0, o1)


char(b, Z0 + 0.1, Z1 - 0.1, 4.6, 7.4, 16)
b = skin
mend(b, -217.0, -215.2, 4.6, 7.4, 2)
mend(b, -229.8, -226.2, 0.6, 3.6, 2)
for a, y in ((-226.35, 1.2), (-226.75, 1.35), (-221.4, 1.15), (-221.05, 1.6), (-220.6, 0.6)):
    bill(b, a, y)
b("boards", -227.0, -223.4, 2.95, 3.75, 0.0, 0.07)
b("timber", -227.1, -223.3, 3.75, 3.85, 0, 0.16)
for s in (-1, 1):                                          # the sign: two long guns crossed, stepped, a burst between
    for k in range(18):
        a = -225.2 + s * (-0.95 + k * 0.105)
        b("iron" if k > 5 else "oak", a, a + 0.12, 3.05 + k * 0.032, 3.05 + k * 0.032 + (0.05 if k > 5 else 0.09), 0.07, 0.1 + 0.02 * (s > 0))
for k in range(10):
    q = 2 * math.pi * k / 10
    b("fresco-red" if k % 2 else "gold", -225.2 + math.cos(q) * 0.14 - 0.035, -225.2 + math.cos(q) * 0.14 + 0.035, 3.36 + math.sin(q) * 0.14 - 0.035, 3.36 + math.sin(q) * 0.14 + 0.035, 0.13, 0.15)
for a in (-226.5, -223.9):                                 # a lantern each side of the door
    box("iron", X1, 2.72, a - 0.02, X1 + 0.42, 2.76, a + 0.02)
    lantern(X1 + 0.38, 2.72, a, 2.2, a > -225)
door("front", X1 - 0.2, FRONT[0], "z", 1.2, G, FRONT[3] - G, "lo", -1)
box("flags", X1 - 0.4, 0, FRONT[0] - 0.1, X1 + 0.05, G - 0.0, FRONT[1] + 0.1)
box("flags", X1 + 0.05, 0, FRONT[0] - 0.3, X1 + 0.6, 0.08, FRONT[1] + 0.3)
bench(X1 + 0.35, 0, -221.4, 1.7, "z")
bench(X1 + 0.35, 0, -228.3, 1.8, "z")
barrel(X1 + 0.5, 0, -216.0, 0.3, 0.85)
for k in range(3):                                         # the window's shelf: boots, a hat, somebody's fiddle
    box("oak", XB - 0.02, 0.95 + k * 0.001, -219.9, XB - 0.34, 0.97, -217.3)
boots(XB - 0.2, 0.97, -219.6, "e")
hat(XB - 0.2, 0.97, -218.9, "wine")
boots(XB - 0.2, 0.97, -218.3, "e")
box("oak", XB - 0.28, 0.97, -217.86, XB - 0.1, 1.05, -217.5)
box("timber", XB - 0.22, 0.98, -218.08, XB - 0.18, 1.03, -217.86)
# the balcony over the street, off the kitchen
box("timber", X1, F1 - 0.2, -226.0, X1 + 1.4, F1 - 0.03, -219.4)
for k in range(28):
    a = -226.0 + k * 0.236
    box("boards" if k % 5 else "oak", X1, F1 - 0.03, a, X1 + 1.4, F1 - (0.005 if k % 3 else 0), a + 0.23)
for a in (-225.7, -222.7, -219.7):
    for k in range(4):
        box("timber", X1, F1 - 0.42 - k * 0.2, a - 0.07, X1 + 1.1 - k * 0.27, F1 - 0.2 - k * 0.2, a + 0.07)
rail(X1 + 1.35, -226.0, X1 + 1.35, -219.4, F1)
rail(X1 + 0.05, -226.0, X1 + 1.3, -226.0, F1, (False, False))
rail(X1 + 0.05, -219.4, X1 + 1.3, -219.4, F1, (False, False))
for k, m in enumerate(("linen", "wine", "linen", "blue", "ochre", "linen", "green")):   # shirts out to dry
    z = -225.6 + k * 0.82
    box(m, X1 + 1.42, F1 + 0.35, z, X1 + 1.45, F1 + 0.98, z + 0.5)
    for q in (-0.14, 0.5):
        box(m, X1 + 1.42, F1 + 0.66, z + q, X1 + 1.45, F1 + 0.95, z + q + 0.14)
pots_ = [(-225.6, "clay"), (-220.0, "clay")]
for z, m in pots_:
    rod(m, X1 + 0.3, F1, z, F1 + 0.3, 0.17)
    for _ in range(14):
        x, y, q = X1 + 0.3 + R.gauss(0, 0.12), F1 + R.uniform(0.3, 0.85), z + R.gauss(0, 0.12)
        box("leaf", x - 0.05, y, q - 0.05, x + 0.05, y + 0.06, q + 0.05)
    box("wine", X1 + 0.25, F1 + 0.6, z - 0.05, X1 + 0.33, F1 + 0.68, z + 0.03)

# ==== the ground floor ================================================
flags(XA, ZA, PX - 0.1, ZB, [])
flags(PX - 0.1, ZA, XB, SZ + 0.1)
flags(-155.8, SZ + 0.1, XB, ZB)
flags(PX - 0.1, SZ + 0.1, -155.8, -221.02)
UP = F1 - 0.3
inner(PX - 0.1, ZA, PX + 0.1, ZB, G, UP, [(-226.4, -225.3)])
inner(XA, PZ - 0.1, PX - 0.1, PZ + 0.1, G, UP, [(-159.6, -158.5)])
inner(PX + 0.1, SZ - 0.1, XB, SZ + 0.1, G, UP, [(-155.6, -154.5), (-148.6, -147.5)])
inner(LX - 0.1, SZ + 0.1, LX + 0.1, ZB, G, UP)
door("gun", PX, -226.4, "z", 1.1, G, H, "lo", -1)
door("cold", -159.6, PZ, "x", 1.1, G, H, "lo", 1, "limewash")
door("stairs", -155.6, SZ, "x", 1.1, G, H, "hi", -1)
door("left", -148.6, SZ, "x", 1.1, G, H, "hi", 1)
door("yard", YARDD[0], Z0 + 0.2, "x", 1.2, G, H, "lo", 1)
door("back", -155.6, Z1 - 0.2, "x", 1.1, G, H, "lo", 1)
door("carry", -163.6, Z1 - 0.2, "x", 1.2, G, H, "hi", 1)
casing(YARDD[0], Z0, YARDD[1], ZA, G, G + H)
box("flags", YARDD[0], 0, -231.0, YARDD[1], 0.1, Z0)
box("flags", YARDD[0], 0, Z0, YARDD[1], G, ZA)
box("flags", -155.6, 0, ZB, -154.5, G, Z1)
box("flags", -163.6, 0, ZB, -162.4, G, Z1)
for x0, x1 in ((-155.7, -154.4), (-163.7, -162.3)):
    box("flags", x0, 0, Z1, x1, 0.08, Z1 + 0.5)
b = on("x", -231.0, -1)                                    # the yard door's own mouth, from the corridor
b("timber", YARDD[0] - 0.14, YARDD[0], 0, 2.5, 0, 0.05)
b("timber", YARDD[1], YARDD[1] + 0.14, 0, 2.5, 0, 0.05)
b("oak", YARDD[0] - 0.2, YARDD[1] + 0.2, 2.5, 2.66, 0, 0.09)
bill(b, YARDD[1] + 0.5, 1.2, hot=False)
bill(b, YARDD[1] + 0.95, 1.3)
bench(-152.6, 0, -231.35, 2.4)
for k in range(3):
    bag(-155.0 + k * 0.6, 0, -231.3)
for k in range(2):
    bag(-154.7 + k * 0.6, 0.17, -231.3)

# ---- the slate room
beams(PX + 0.1, XB, ZA, SZ - 0.1, UP, 1.6)
t = At(PX + 0.1, G, -223.35, "e")                          # the slate: names, odds, a count, much wiped
t.box("dark", -1.3, 1.3, 1.0, 2.75, 0, 0.03)
for (a0, a1, y0, y1) in ((-1.4, 1.4, 0.92, 1.0), (-1.4, 1.4, 2.75, 2.85), (-1.4, -1.3, 1.0, 2.75), (1.3, 1.4, 1.0, 2.75)):
    t.box("oak", a0, a1, y0, y1, 0, 0.06)
t.box("oak", -1.3, 1.3, 0.9, 0.93, 0, 0.14)
tb = lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1)
chalk = lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1)
for y, who, n in ((2.42, "ANDER", 9), (2.02, "OYAN", 5)):  # two names, big, and what's on each
    word(chalk, who, 1.12, y, 0.036, 0.03, "wax")
    tally(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, 0.03 + o0, 0.03 + o1), -0.95, y + 0.06, n)
t.box("wax", -1.12, 1.1, 2.33, 2.34, 0.03, 0.035)
lines(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), -1.1, 1.1, 1.1, 1.92, 0.03, 7, "wax", 0.03)
for a in (-0.9, 0.2, 0.95):
    t.box("linen", a, a + 0.08, 0.93, 0.96, 0.05, 0.1)
box("boards", PX + 0.1, G, -224.6, PX + 0.95, G + 0.16, -222.1)   # a step to write from
# the book's cage in the corner: a counter, bars, the scale, the takings
box("oak", -157.1, G, -227.55, -155.0, G + 1.08, -227.4)
box("oak", -155.15, G, -229.6, -155.0, G + 1.08, -228.7)
box("timber", -157.1, G + 1.08, -227.65, -154.9, G + 1.13, -227.2)
for k in range(13):
    a = -157.0 + k * 0.165
    box("iron", a - 0.009, G + 1.13, -227.5, a + 0.009, G + 2.1, -227.482)
box("timber", -157.1, G + 2.1, -227.55, -154.95, G + 2.18, -227.42)
for y in (1.45, 1.8):
    box("iron", -157.1, G + y, -227.5, -155.95, G + y + 0.014, -227.486)
book(-156.0, G + 1.13, -227.36, True)
box("brass", -156.75, G + 1.13, -227.4, -156.6, G + 1.15, -227.28)
box("brass", -156.685, G + 1.15, -227.35, -156.665, G + 1.45, -227.33)
box("brass", -156.85, G + 1.43, -227.35, -156.5, G + 1.445, -227.33)
for q in (-156.85, -156.5):
    box("iron", q - 0.003, G + 1.25, -227.343, q + 0.003, G + 1.43, -227.337)
    box("brass", q - 0.06, G + 1.235, -227.39, q + 0.06, G + 1.25, -227.29)
for k in range(9):
    rod(pick("gold", "brass", "pewter"), -156.35 + (k % 3) * 0.07, G + 1.13, -227.4 + (k // 3) * 0.05, G + 1.13 + R.uniform(0.02, 0.09), 0.02)
chest(-156.4, G, -229.3, "n", 0.8)
shelf(At(PX + 0.1, G, -228.7, "e"), 1.5, (1.45, 1.85), lambda x, y, z: (book(x, y, z), 0.3)[1])
lantern(-156.0, UP, -228.6, G + 2.1, False)
# the bar: coffin boards on barrels; bottles; a string of brass over it
for x in (-148.0, -146.9, -145.8):
    barrel(x, G, -227.85, 0.27, 0.98)
box("boards", -148.4, G + 0.98, -228.15, -145.4, G + 1.04, -227.58)
box("oak", -148.42, G + 1.04, -227.62, -145.38, G + 1.06, -227.54)
for k in range(8):
    x = -148.15 + k * 0.36
    mug(x, G + 1.04, -227.8 + R.uniform(-0.12, 0.06)) if k % 3 else bottle(x, G + 1.04, -227.9)
shelf(At(-146.6, G, ZA, "n"), 3.4, (1.25, 1.65, 2.05), crockery)
t = At(-146.9, G, ZA, "n")
for a in (-1.1, -0.35, 0.4, 1.15):
    cask(t, a, 0.32, 0.6, 0.22, 0.56)
t.box("timber", -1.5, 1.5, 0.22, 0.32, 0.05, 0.6)
for a in (-1.4, 0, 1.4):
    t.box("timber", a - 0.05, a + 0.05, 0, 0.22, 0.08, 0.56)
for k in range(24):                                        # spent cases strung over the bar, a chime of them
    x = -148.3 + k * 0.125
    l = 0.1 + 0.08 * abs(math.sin(k * 1.7))
    box("linen", x - 0.002, UP - 0.22 - l, -227.9, x + 0.002, UP - 0.2, -227.896)
    box("brass", x - 0.012, UP - 0.32 - l, -227.91, x + 0.012, UP - 0.22 - l, -227.886)
for x in (-147.9, -146.7):
    stool(x, G, -227.05, 0.68)
lantern(-147.3, UP, -226.9, G + 2.25)
# the stove: a ship's boiler, its door a grin
x, z = -151.3, -222.35
rod("iron", x, G + 0.22, z, G + 1.35, 0.42)
rod("iron", x, G + 1.35, z, G + 1.42, 0.46)
rod("iron", x, G + 1.42, z, UP + 0.2, 0.11)
for k in (0.4, 0.8, 1.2):
    rod("dark", x, G + k, z, G + k + 0.04, 0.44)
for sx in (-1, 1):
    for sz in (-1, 1):
        box("iron", x + sx * 0.3 - 0.04, G, z + sz * 0.3 - 0.04, x + sx * 0.3 + 0.04, G + 0.24, z + sz * 0.3 + 0.04)
box("dark", x - 0.24, G + 0.42, z - 0.45, x + 0.24, G + 0.78, z - 0.42)
box("lamp", x - 0.2, G + 0.46, z - 0.455, x + 0.2, G + 0.66, z - 0.45)
for k in range(5):
    box("iron", x - 0.2 + k * 0.09, G + 0.42, z - 0.47, x - 0.17 + k * 0.09, G + 0.78, z - 0.455)
box("stone", x - 0.8, G, z - 0.95, x + 0.8, G + 0.02, SZ - 0.1)
jug(x + 0.05, G + 1.42, z - 0.22, "pewter")
anchor("hearth-gallery", x, G + 0.62, z - 0.6)
for k in range(9):
    rod("oak", -150.35, G + 0.06 + (k // 3) * 0.13, -221.95, G + 0.17 + (k // 3) * 0.13, 0.06) if k % 3 == 0 else box("oak", -150.5 + (k % 3) * 0.14, G + (k // 3) * 0.13, -222.2, -150.38 + (k % 3) * 0.14, G + 0.12 + (k // 3) * 0.13, -221.75)
armchair(-153.1, G, -222.7, "e", "leather")
stool(-152.3, G, -223.8, 0.42)
table(-153.0, G, -227.9, 1.7, 0.7)
bench(-153.0, G, -227.15, 1.6)
bench(-153.0, G, -228.7, 1.6)
table(-145.85, G, -222.95, 1.5, 0.68, "z", False)
for s in (-1, 1):
    for k in range(3):
        box("wax", -145.85 + s * 0.17 + k * 0.03, G + 0.76, -223.0 + s * 0.3 + k * 0.05, -145.8 + s * 0.17 + k * 0.03, G + 0.764 + k * 0.002, -222.93 + s * 0.3 + k * 0.05)
for k in range(5):
    box("brass", -145.95 + (k % 3) * 0.05, G + 0.76, -222.98 + (k // 3) * 0.06, -145.92 + (k % 3) * 0.05, G + 0.8, -222.95 + (k // 3) * 0.06)
candle(-145.8, G + 0.76, -222.5, False)
bench(-146.5, G, -222.95, 1.4, "z")
stool(-145.15, G, -222.6)
stool(-145.15, G, -223.35)
b = on("x", SZ - 0.1, -1)
for a, y in ((-153.9, 1.35), (-153.45, 1.5), (-153.0, 1.3), (-149.9, 1.55), (-149.45, 1.35)):
    bill(b, a, G + y, hot=R.random() < 0.6)
b = on("x", ZA, 1)                                         # pictures of the ones who won thirty
for k, a in enumerate((-154.2, -153.3, -152.4, -151.5)):
    painting(At(a, G, ZA, "n"), 0.5, 0.62, 1.55, "face")
    b("gold", a - 0.09, a + 0.09, G + 1.44, G + 1.5, 0, 0.01)
b = on("z", XB, -1)
gun(b, "rifle", -227.6, 2.75, 0.02)
for a in (-227.4, -226.8):
    b("timber", a, a + 0.04, 2.6, 2.72, 0, 0.09)
wheel(-150.9, UP - 0.2, -225.3, G + 2.35, 0.75, 7)

# ---- the gun room
beams(XA, PX - 0.1, ZA, PZ - 0.1, UP, 1.5)
box("oak", -165.0, G + 0.86, ZA, -160.0, G + 0.94, ZA + 0.78)      # Unax's bench: vices, a lathe, five guns in their parts
for x in (-164.8, -162.5, -160.2):
    box("timber", x - 0.06, G, ZA + 0.05, x + 0.06, G + 0.86, ZA + 0.7)
box("oak", -164.9, G + 0.3, ZA + 0.05, -160.1, G + 0.34, ZA + 0.7)
for k in range(9):
    x = -164.6 + k * 0.5
    box(pick("timber", "oak", "boards"), x, G + 0.34, ZA + 0.12, x + 0.38, G + pick(0.52, 0.6), ZA + 0.55)
for x in (-164.4, -161.0):                                 # vices
    box("iron", x - 0.09, G + 0.94, ZA + 0.55, x + 0.09, G + 1.1, ZA + 0.68)
    box("iron", x - 0.11, G + 1.04, ZA + 0.7, x + 0.11, G + 1.12, ZA + 0.74)
    box("iron", x - 0.015, G + 1.0, ZA + 0.68, x + 0.015, G + 1.03, ZA + 0.96)
    box("iron", x - 0.13, G + 1.0, ZA + 0.94, x + 0.13, G + 1.02, ZA + 0.96)
gun(flat(-161.6, G + 1.1, ZA + 0.62), "rifle", 0)
f = flat(-163.9, G + 0.94, ZA + 0.45)                      # one in its parts, laid out in order
f("leather", -0.1, 1.4, -0.26, 0.2, 0, 0.006)
f("iron", 0, 0.62, 0.1, 0.126, 0.006, 0.03)
f("iron", 0, 0.24, 0.0, 0.05, 0.006, 0.04)
f("oak", 0.3, 0.6, -0.02, 0.06, 0.006, 0.045)
for k in range(8):
    f("iron", 0.02 + k * 0.08, 0.05 + k * 0.08, -0.1 - (k % 2) * 0.03, -0.06, 0.006, 0.016)
f("brass", 0.7, 0.78, 0, 0.08, 0.006, 0.02)
gun(f, "pistol", 0.95, 0.05)
f("iron", 1.0, 1.25, -0.14, -0.12, 0.006, 0.02)
f("oak", 1.25, 1.36, -0.15, -0.11, 0.006, 0.03)
candle(-160.3, G + 0.94, ZA + 0.3, True)
b = on("x", ZA, 1)                                         # tools on their nails; an ear trumpet; barrels standing
for k in range(15):
    a, l = -164.9 + k * 0.31, R.uniform(0.16, 0.34)
    m = pick("iron", "iron", "pewter")
    b("oak", a - 0.015, a + 0.015, G + 1.85, G + 1.98, 0.01, 0.04)
    b(m, a - 0.009, a + 0.009, G + 1.85 - l, G + 1.85, 0.015, 0.03)
    if k % 3 == 0:
        b(m, a - 0.045, a + 0.045, G + 1.85 - l - 0.04, G + 1.85 - l, 0.01, 0.05)
b("timber", -165.1, -160.0, G + 1.99, G + 2.03, 0, 0.05)
gun(b, "rifle", -164.6, G + 2.25, 0.03)
gun(b, "shotgun", -163.1, G + 2.25, 0.03)
gun(b, "carbine", -161.7, G + 2.25, 0.03)
for a in (-164.3, -163.9, -162.8, -162.3, -161.5, -161.1):
    b("iron", a - 0.01, a + 0.01, G + 2.14, G + 2.2, 0, 0.09)
t = At(XA, G, -224.5, "e")                                 # barrels in a rack, stocks half cut
t.box("timber", -1.2, 1.2, 0.05, 0.12, 0, 0.36)
t.box("timber", -1.2, 1.2, 0.95, 1.02, 0, 0.3)
for k in range(17):
    a = -1.1 + k * 0.138
    if k % 5 == 4:
        t.box("oak", a - 0.03, a + 0.05, 0.12, 0.95, 0.06, 0.12)
        t.box("oak", a - 0.05, a + 0.08, 0.12, 0.4, 0.06, 0.12)
    else:
        t.box("iron", a - 0.014, a + 0.014, 0.12, R.uniform(1.0, 1.35), 0.1 + (k % 3) * 0.07, 0.128 + (k % 3) * 0.07)
t = At(-162.4, G, PZ - 0.1, "s")                           # the wall of lent guns: long ones upright, short ones on nails
t.box("timber", -1.9, 1.9, 0.1, 0.18, 0, 0.26)
t.box("timber", -1.9, 1.9, 0.9, 0.96, 0, 0.16)
for k in range(11):
    a = -1.75 + k * 0.35
    ks = ("rifle", "shotgun", "carbine")[k % 3]
    if k in (3, 8):
        t.box("linen", a - 0.04, a + 0.04, 0.8, 0.88, 0.16, 0.166)   # out; a tag says who has it
        continue
    l = {"rifle": 1.12, "shotgun": 1.0, "carbine": 0.8}[ks]
    t.box("oak", a - 0.025, a + 0.025, 0.18, 0.44, 0.04, 0.15)
    t.box("oak", a - 0.022, a + 0.022, 0.44, 0.18 + l * 0.55, 0.05, 0.1)
    t.box("iron", a - 0.02, a + 0.02, 0.18 + l * 0.32, 0.18 + l * 0.46, 0.05, 0.12)
    t.box("iron", a - 0.013, a + 0.013, 0.18 + l * 0.4, 0.18 + l, 0.045, 0.071)
for k in range(8):
    x = -164.1 + k * 0.46
    gun(on("x", PZ - 0.1, -1), SHORT[k % 2], x, G + 1.5 + (k % 2) * 0.22, 0.02)
# Zurin's table: powder in horns, five trays, a scale, one candle a long way off
table(-162.0, G, -225.5, 1.9, 0.8, "x", False)
ty = G + 0.76
box("green", -162.85, ty, -225.85, -161.15, ty + 0.006, -225.15)
for k in range(5):
    x = -162.75 + k * 0.32
    box("oak", x, ty + 0.006, -225.42, x + 0.26, ty + 0.022, -225.2)
    rounds(x + 0.05, ty + 0.022, -225.38, 6 if k != 3 else 5, cols=6 if k % 2 else 3, gap=0.03)
box("brass", -161.5, ty, -225.75, -161.3, ty + 0.02, -225.6)
box("brass", -161.41, ty + 0.02, -225.69, -161.39, ty + 0.24, -225.67)
box("brass", -161.55, ty + 0.23, -225.69, -161.25, ty + 0.245, -225.67)
for q in (-161.55, -161.25):
    box("brass", q - 0.045, ty + 0.09, -225.72, q + 0.045, ty + 0.1, -225.64)
for k in range(3):
    box("bread", -162.6 + k * 0.17, ty + 0.006, -225.75, -162.5 + k * 0.17, ty + 0.06, -225.68)
box("iron", -161.95, ty + 0.006, -225.72, -161.78, ty + 0.02, -225.7)      # the little file, by itself
stool(-162.0, G, -224.75, 0.45)
stool(-159.9, G, -228.4, 0.55)
rod("oak", -158.0, G, -228.9, G + 0.95, 0.36)              # the barrel of sand they are tried into
rod("straw", -158.0, G + 0.95, -228.9, G + 0.97, 0.31)
for k in (0.12, 0.7):
    rod("iron", -158.0, G + k, -228.9, G + k + 0.04, 0.37)
for k in range(3):
    chest(-158.0, G + (0.5 if k == 2 else 0), -223.6 - (k % 2) * 0.62 - (0.3 if k == 2 else 0), "w", 0.55, "timber") if k < 2 else None
lantern(-163.2, UP, -227.0, G + 2.2)

# ---- the cold room
beams(XA, PX - 0.1, PZ + 0.1, ZB, UP, 1.5)
for x0, x1, z0, z1 in ((-162.4, -160.3, -219.5, -218.6),):  # the slab: an altar's, off some older place
    box("oldstone", x0 + 0.25, G, z0 + 0.12, x1 - 0.25, G + 0.72, z1 - 0.12)
    box("oldstone", x0, G + 0.72, z0, x1, G + 0.86, z1)
    for k in range(8):
        box("hollow", x0 + 0.34 + k * 0.18, G + 0.25, z0 + 0.12, x0 + 0.46 + k * 0.18, G + 0.5, z0 + 0.115)
# someone under a sheet, one hand out of it
y = G + 0.86
for (a0, a1, w, h_) in ((-162.3, -162.02, 0.12, 0.2), (-162.02, -161.5, 0.26, 0.2), (-161.5, -161.0, 0.19, 0.17), (-161.0, -160.5, 0.15, 0.14), (-160.5, -160.36, 0.12, 0.22)):
    box("linen", a0, y, -219.05 - w, a1, y + h_, -219.05 + w)
    box("linen", a0, y + h_, -219.05 - w * 0.6, a1, y + h_ + 0.03, -219.05 + w * 0.6)
box("linen", -162.0, G + 0.4, -219.52, -160.7, y + 0.02, -219.5)
box("flesh", -161.62, G + 0.62, -219.56, -161.54, y + 0.03, -219.5)
box("flesh", -161.65, G + 0.53, -219.565, -161.53, G + 0.63, -219.505)
box("flesh", -161.68, G + 0.56, -219.56, -161.65, G + 0.62, -219.52)
for k in range(3):                                         # what is waiting for the next: boards, coffins on end and stacked
    coffin(-164.95 + (k % 2) * 0.05, G + k * 0.4, -217.4, "z", 1.9, pick("boards", "timber"), k > 0)
t = At(-160.6, G, ZB, "s")
for a in (0.4, 1.05):
    for y0, y1, w in ((0, 0.75, 0.2), (0.75, 1.35, 0.25), (1.35, 1.7, 0.27), (1.7, 1.9, 0.2)):
        t.box("boards", a - w, a + w, y0, y1, 0.04, 0.1)
t = At(XA, G, -220.6, "e")                                  # the trough and the cloths; a mirror of water; a shelf of jars
t.box("stone", -0.9, 0.9, 0, 0.7, 0, 0.55)
t.box("water", -0.8, 0.8, 0.66, 0.705, 0.08, 0.47)
for a in (-0.92, 0.8):
    t.box("stone", a, a + 0.12, 0.7, 0.8, 0, 0.55)
for k in range(5):
    t.box("linen", -0.7 + k * 0.3, -0.48 + k * 0.3, 1.2 - (k % 2) * 0.12, 1.62, 0.02, 0.06)
t.box("oak", -0.85, 0.85, 1.6, 1.66, 0, 0.05)
b = on("z", PX - 0.1, -1)                                  # the tags: a nail and a paper for each, down the whole wall
for j in range(9):
    for k in range(26):
        if R.random() < (0.93 if j < 6 else 0.5):
            a = -221.9 + k * 0.2 + (j % 2) * 0.08
            if a < -217.2:
                y0 = G + 2.5 - j * 0.21
                b("linen" if R.random() < 0.8 else "wax", a, a + 0.09, y0 - 0.11, y0, 0, 0.007)
                b("dark", a + 0.015, a + 0.07, y0 - 0.05, y0 - 0.042, 0.007, 0.01)
                b("iron", a + 0.04, a + 0.05, y0 - 0.012, y0 - 0.002, 0.007, 0.02)
table(-158.6, G, -216.2, 1.5, 0.6, "x", False)
for k in range(3):
    candle(-159.1 + k * 0.4, G + 0.76, -216.0, False)
bowl(-158.4, G + 0.76, -216.35, "blue")
for k in range(4):
    box("linen", -158.05, G + 0.76 + k * 0.03, -216.4, -157.75, G + 0.785 + k * 0.03, -216.0)
chair(-159.6, G, -217.3, "w")
lantern(-161.3, UP, -219.9, G + 2.3)

# ---- Left Things: what the ones who lost had on them, to be asked for
beams(LX + 0.1, XB, SZ + 0.1, ZB, UP, 1.5)


def thing_left(x, y, z):
    r = R.random()
    if r < 0.24:
        hat(x + 0.1, y, z + 0.02)
        tag(x + 0.1, y - 0.06, z - 0.12)
        return 0.36
    if r < 0.42:
        boots(x + 0.08, y, z, "s")
        return 0.3
    if r < 0.55:
        book(x + 0.06, y, z)
        return 0.26
    if r < 0.66:
        bottle(x, y, z)
        return 0.11
    if r < 0.76:                                            # a watch on its chain, stopped
        rod("gold", x, y + 0.02, z - 0.06, y + 0.035, 0.035)
        box("gold", x - 0.004, y, z - 0.05, x + 0.004, y + 0.01, z + 0.08)
        return 0.12
    if r < 0.86:                                            # a box with a bird on the lid
        box(pick("oak", "blue", "green"), x - 0.02, y, z - 0.07, x + 0.16, y + 0.1, z + 0.07)
        box("gold", x + 0.05, y + 0.1, z - 0.02, x + 0.09, y + 0.13, z + 0.02)
        return 0.24
    box(pick("cloth", "blue", "leather"), x - 0.02, y, z - 0.09, x + 0.2, y + 0.09, z + 0.09)
    box("linen", x + 0.08, y - 0.002, z - 0.092, x + 0.1, y + 0.092, z + 0.092)
    return 0.27


shelf(At(-146.4, G, ZB, "s"), 3.6, (0.5, 0.95, 1.4, 1.85, 2.3), thing_left)
shelf(At(-151.05, G, ZB, "s"), 1.5, (0.5, 0.95), thing_left)
for k, zc in enumerate((-219.9, -217.4)):                   # boots down the west wall, pair by pair, toes out
    t = At(LX + 0.1, G, zc, "e")
    for y in (0.35, 0.8, 1.25, 1.7):
        t.box("oak", -1.15, 1.15, y - 0.03, y, 0, 0.34)
        for j in range(7):
            x, z = t.p(-0.98 + j * 0.32, 0.17)
            if R.random() < 0.9:
                boots(x, G + y, z, "e")
                tag(x + 0.2, G + y + 0.02, z)
    for a in (-1.13, 1.1):
        t.box("timber", a, a + 0.04, 0, 1.75, 0, 0.32)
pegs(At(-150.8, G, SZ + 0.1, "n"), 2.0, ["cloak", "hat", "cloak", "cloak", "bag"])
pegs(At(-145.8, G, SZ + 0.1, "n"), 1.9, ["cloak", "cloak", "hat", "cloak"])
box("oak", -148.4, G + 0.9, -218.6, -145.9, G + 0.96, -218.0)     # the counter, a glass-topped tray of rings, the book
for x in (-148.3, -146.05):
    box("timber", x, G, -218.55, x + 0.06, G + 0.9, -218.05)
box("boards", -148.3, G + 0.1, -218.52, -146.0, G + 0.88, -218.47)
box("wine", -147.2, G + 0.96, -218.5, -146.5, G + 0.985, -218.1)
for k in range(18):
    x, z = -147.12 + (k % 6) * 0.11, -218.44 + (k // 6) * 0.13
    if k != 8:
        box(pick("gold", "gold", "pewter", "brass"), x, G + 0.985, z, x + 0.026, G + 1.006, z + 0.026)
book(-148.0, G + 0.96, -218.3, True)
candle(-146.2, G + 0.96, -218.25, False)
for k in range(8):                                          # spectacles, folded, in a row
    x = -147.75 + k * 0.066
    box("brass", x, G + 0.96, -218.2, x + 0.05, G + 0.97, -218.17)
stool(-147.0, G, -217.1, 0.5)
lantern(-148.6, UP, -219.4, G + 2.25, True, 1)
rug(-149.8, -220.8, -146.6, -219.2, G, "wine", "ochre", "green")

# ==== the stairs ======================================================
def steps(x0, x1, z0, dz, y0, n, rise):
    flight(x0, x1, z0, dz, y0, n, rise)
    for k in range(1, n):
        y = y0 + k * rise
        a, b_ = z0 + dz * (k - 1) * 0.28, z0 + dz * k * 0.28
        box("boards", x0 + 0.35, y - 0.02, a - dz * 0.031, x1 - 0.35, y + 0.0015, b_)


SA, SB = (-153.3, LX - 0.1), (-154.6, -153.4)
L1, L2 = 2.25, 6.1
steps(*SA, -220.4, 1, G, 12, 0.175)
e = -220.4 + 11 * 0.28
floor(L1, [(-154.6, e, LX - 0.1, ZB)], [], 0.2)
steps(*SB, e, -1, L1, 12, 0.175)
steps(*SA, -220.4, 1, F1, 10, 0.175)
e2 = -220.4 + 9 * 0.28
floor(L2, [(-154.6, e2, LX - 0.1, ZB)], [], 0.2)
steps(*SB, e2, -1, L2, 10, 0.175)
for zz, y, n in ((-220.4, G, 12), (-220.4, F1, 10)):
    banister(-153.35, zz, 1, y, n, 0.175)
banister(-154.62, e, -1, L1, 12, 0.175)
banister(-154.62, e2, -1, L2, 10, 0.175)
rail(-154.62, e, -154.62, ZB, L1)
rail(-154.62, e2, -154.62, ZB, L2)
rail(-155.78, -220.0, -155.78, ZB, G)                       # round the cellar's well
b = on("x", ZB, -1)
painting(At(-153.35, L1, ZB, "s"), 0.8, 0.6, 1.0, "land")
light(-153.6, L1 + 2.3, -218.2)
for k in range(13):                                         # a rope down to the cellar
    y = G + 0.75 - k * 0.24
    box("linen", -157.08 + 0.02, y - 0.25, -220.8 + k * 0.34, -157.03, y + 0.02, -220.76 + k * 0.34)

# ==== the first floor =================================================
WELLX = (-154.62, -220.4, LX - 0.1, ZB)
floor(F1, [(XA, ZA, XB, ZB)], [WELLX])
UP = F2 - 0.3
KX = -151.6                                                  # the kitchen's west wall
inner(XA, -222.75, -153.1, -222.6, F1, UP, [(-161.0, -159.9), (-157.8, -156.7), (-155.1, -154.0)])
inner(-158.62, ZA, -158.47, -222.75, F1, UP)
inner(-155.92, ZA, -155.78, -222.75, F1, UP, [], "boards", [(-226.0, -225.94, F1 + 1.05, F1 + 1.13)])
inner(-153.24, ZA, -153.1, -222.75, F1, UP)
inner(KX - 0.08, ZA, KX + 0.08, -220.4, F1, UP, [(-223.65, -222.55)])
inner(XA, -221.45, PX - 0.05, -221.3, F1, UP, [(-161.9, -160.8)])
inner(PX - 0.05, -221.45, PX + 0.1, ZB, F1, UP)
wall("limewash", LX - 0.1, -220.4, LX + 0.1, ZB, F1, UP)
door("office", -161.0, -222.675, "x", 1.1, F1, H, "lo", -1)
door("wait-west", -157.8, -222.675, "x", 1.1, F1, H, "lo", -1, "boards")
door("wait-east", -155.1, -222.675, "x", 1.1, F1, H, "lo", -1, "boards")
door("bunks", -161.9, -221.375, "x", 1.1, F1, H, "hi", 1)
door("kitchen", KX, -223.65, "z", 1.1, F1, H, "lo", 1)
door("gallery", -152.95, Z0 + 0.2, "x", 1.1, F1, H, "hi", -1)
door("balcony", X1 - 0.2, -223.6, "z", 1.1, F1, H, "lo", -1)
rug(-160.6, -222.5, -156.9, -221.55, F1, "blue", "ochre", "wine")
lantern(-156.9, UP, -222.05, F1 + 2.2, False)

# ---- the waiting rooms: a bench, a slate, a bucket, a window on the lane, a wall between with a knot out of it
for i, (x0, x1) in enumerate(((-158.47, -155.92), (-155.78, -153.24))):
    c = (x0 + x1) / 2
    w = x0 if i == 0 else x1
    face = "e" if i == 0 else "w"
    t = At(w, F1, -226.2, face)
    t.box("oak", -0.95, 0.95, 0.42, 0.47, 0, 0.42)
    for a in (-0.85, 0.75):
        t.box("timber", a, a + 0.1, 0, 0.42, 0.04, 0.38)
    t.box("green" if i else "wine", -0.9, 0.3, 0.47, 0.5, 0.02, 0.4)
    tally(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), -0.8, 1.3, 27 + 8 * i, "dark", 0.08)
    lines(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), 0.4, 0.95, 1.2, 1.75, 0, 7, "dark", 0.008)
    bx = x1 - 0.35 if i == 0 else x0 + 0.35
    rod("oak", bx, F1, -229.1, F1 + 0.3, 0.15)
    box("timber", bx - 0.2, F1 + 0.7, -227.8, bx + 0.2, F1 + 0.74, -227.3)
    for q in (-0.16, 0.12):
        box("timber", bx + q, F1, -227.76, bx + q + 0.04, F1 + 0.7, -227.34)
    candle(bx, F1 + 0.74, -227.55, True)
    mug(bx - 0.1, F1 + 0.74, -227.7)
t = At(-155.78, F1, -228.6, "e")                              # Oyan's hens, drawn on the wall in charcoal, seven of them
for k in range(7):
    a = 0.62 - k * 0.2
    y = 1.05 + (k % 2) * 0.03
    t.box("dark", a - 0.05, a + 0.04, y, y + 0.05, 0, 0.004)
    t.box("dark", a + 0.03, a + 0.055, y + 0.045, y + 0.085, 0, 0.004)
    t.box("fresco-red", a + 0.035, a + 0.055, y + 0.085, y + 0.1, 0, 0.005)
    t.box("dark", a - 0.07, a - 0.045, y + 0.03, y + 0.075, 0, 0.004)
    t.box("dark", a - 0.01, a - 0.005, y - 0.03, y, 0, 0.004)
t = At(-158.47, F1, -224.2, "e")                              # Ander's coat, the good one
pegs(t, 0.9, ["cloak", "hat"])

# ---- Vesk's office
box("oak", -163.4, F1 + 0.74, -226.0, -161.5, F1 + 0.8, -225.15)
for x in (-163.35, -161.95):
    box("timber", x, F1, -225.95, x + 0.4, F1 + 0.74, -225.2)
    for k in range(3):
        box("oak", x + 0.03, F1 + 0.06 + k * 0.22, -225.2, x + 0.37, F1 + 0.25 + k * 0.22, -225.185)
        box("brass", x + 0.18, F1 + 0.14 + k * 0.22, -225.185, x + 0.22, F1 + 0.17 + k * 0.22, -225.165)
ty = F1 + 0.8
book(-162.5, ty, -225.55, True)
box("wax", -161.95, ty, -225.85, -161.7, ty + 0.006, -225.5)          # the letter, its seal, the purse it came with
box("wine", -161.84, ty + 0.006, -225.6, -161.8, ty + 0.014, -225.56)
rod("leather", -161.75, ty, -225.32, ty + 0.1, 0.06)
candle(-163.15, ty, -225.7, False, h=0.1)
light(-163.15, ty + 0.3, -225.7, 2)
gun(flat(-163.2, ty, -225.35), "revolver", 0.1, 0.05, stock="wax")
armchair(-162.45, F1, -224.5, "s", "wine")
chair(-162.4, F1, -226.6, "n")
t = At(XA, F1, -224.4, "e")
t.box("iron", -0.45, 0.45, 0, 1.0, 0, 0.6)                              # the strongbox, off a ship
for k in range(4):
    t.box("iron", -0.47, 0.47, 0.08 + k * 0.26, 0.13 + k * 0.26, 0, 0.625)
t.box("brass", -0.08, 0.08, 0.46, 0.62, 0.6, 0.65)
rod("brass", -165.3, F1 + 1.0, -224.4, F1 + 1.35, 0.1)
bed(-165.0 + 0.3, F1, -229.5, "n", 1.1, "wine")
curtain_x = -163.7
for k in range(9):
    box("green", curtain_x + (0.03 if k % 2 else 0), F1 + 0.1, -229.5 + k * 0.13, curtain_x + 0.06, F1 + 2.4, -229.38 + k * 0.13)
box("iron", curtain_x, F1 + 2.4, -229.6, curtain_x + 0.04, F1 + 2.44, -226.8)
wardrobe(-159.2, F1, -229.55, "n", 1.0)
books(At(-158.62, F1, -225.2, "w"), -0.9, 0.9, 1.5, 0, 0.2)
box("oak", -158.86, F1 + 1.46, -226.1, -158.62, F1 + 1.5, -224.3)
rug(-164.6, -226.9, -160.0, -223.6, F1, "wine", "gold", "dark")
painting(At(-158.62, F1, -227.6, "w"), 0.8, 1.0, 1.3, "face")
b = on("x", -222.75, -1)                                                  # a plan of the lane, pins in it
b("linen", -164.9, -163.2, F1 + 1.2, F1 + 2.0, 0, 0.01)
for (a0, a1, y0, y1) in ((-164.7, -163.4, 1.35, 1.37), (-164.7, -163.4, 1.83, 1.85), (-164.7, -164.68, 1.35, 1.85), (-163.42, -163.4, 1.35, 1.85), (-164.06, -164.04, 1.35, 1.85)):
    b("dark", a0, a1, F1 + y0, F1 + y1, 0.01, 0.014)
for k in range(11):
    a, y = R.uniform(-164.6, -163.5), R.uniform(1.4, 1.8)
    b("fresco-red", a, a + 0.02, F1 + y, F1 + y + 0.02, 0.01, 0.03)

# ---- the bunks
for x, m, made in ((-164.9, "blue", True), (-162.9, "green", False), (-158.0, "wine", True)):
    bed(x, F1, ZB, "s", 0.95, m, made)
chest(-163.9, F1, -215.75, "s", 0.6)
chest(-160.4, F1, -215.75, "s", 0.8)
candle(-160.4, F1 + 0.5, -215.75, False)
washstand(-165.55 + 0.0, F1, -219.8, "e")
pegs(At(-159.2, F1, -221.3, "n"), 1.6, ["cloak", "bag", "cloak"])
rug(-163.6, -219.9, -159.4, -218.4, F1, "green", "ochre", "wine")
lantern(-161.2, UP, -218.8, F1 + 2.2)
boots(-162.1, F1, -217.2, "s")

# ---- the kitchen
beams(KX + 0.08, XB, ZA, ZB, UP, 1.7, "x")
t = At(-149.9, F1, ZB, "s")                                                # the range, on the north wall
t.box("brick", -1.0, 1.0, 0, 0.8, 0, 0.7)
t.box("iron", -1.03, 1.03, 0.8, 0.86, 0, 0.74)
t.box("dark", -0.5, 0.2, 0.2, 0.62, 0.7, 0.705)
t.box("lamp", -0.44, 0.14, 0.22, 0.4, 0.705, 0.71)
for k in range(6):
    t.box("iron", -0.44 + k * 0.11, -0.42 + k * 0.11, 0.2, 0.62, 0.71, 0.73)
x, z = t.p(-0.45, 0.36)
rod("iron", x, F1 + 0.86, z, F1 + 1.2, 0.2)
rod("wine", x, F1 + 1.16, z, F1 + 1.205, 0.17)
x, z = t.p(0.45, 0.36)
jug(x, F1 + 0.86, z, "iron")
anchor("hearth-gallery-kitchen", -149.75, F1 + 0.5, ZB - 0.95)
shelf(At(-146.2, F1, ZB, "s"), 2.4, (0.95, 1.4, 1.85), crockery)
table(-147.9, F1, -223.6, 3.6, 0.85, "z")
bench(-148.75, F1, -223.6, 3.4, "z")
bench(-147.05, F1, -223.6, 3.4, "z")
table(-150.9, F1, -226.6, 1.6, 0.7, "z", False)
loaf(-150.9, F1 + 0.76, -226.9)
loaf(-150.95, F1 + 0.76, -226.5)
box("iron", -150.75, F1 + 0.76, -226.2, -150.71, F1 + 0.77, -225.95)
for k in range(9):                                                         # onions, a ham, dried chillies from the beams
    x = -150.9 + k * 0.62
    m = pick("ochre", "wine", "fresco-red", "leaf")
    for j in range(5):
        box(m, x - 0.035, UP - 0.34 - j * 0.09, -228.9 + (j % 2) * 0.03, x + 0.035, UP - 0.27 - j * 0.09, -228.83 + (j % 2) * 0.03)
    box("linen", x - 0.003, UP - 0.75, -228.87, x + 0.003, UP - 0.2, -228.864)
barrel(-144.95, F1, -229.1)
barrel(-145.7, F1, -229.15, 0.28, 0.75)
lantern(-147.9, UP - 0.2, -223.6, F1 + 2.0, True, 1)

# ==== the gallery over the corridor ===================================
for k in range(27):                                                        # beams wall to wall, an odd one a ship's
    x = GX0 + 0.3 + k * (GX1 - GX0 - 0.6) / 26
    q = 0.12 if k % 4 else 0.17
    box("timber" if k % 4 else "oak", x - q, 3.98, D0 + 0.02, x + q, 4.26, D1 - 0.02)
z = D0
i = 0
while z < D1 - 0.02:                                                        # the deck, planks along x, every width
    e = min(D1, z + pick(0.2, 0.26, 0.3))
    x = GX0
    while x < GX1 - 0.01:
        f = min(GX1, x + R.uniform(2.2, 5.0))
        if GX1 - f < 0.8:
            f = GX1
        box(pick("boards", "boards", "timber", "oak"), x, 4.26, z, f - 0.008, F1 - pick(0, 0, 0.006, 0.012), e - 0.006)
        x = f
    z = e
    i += 1
# the rail on the lane's side: iron plate off some ship, in sheets, rivets, gaps; a bar along the top worn to brass
x = GX0
k = 0
while x < GX1 - 0.05:
    w = min(GX1 - x, pick(0.9, 1.2, 1.5))
    r = R.random()
    if r < 0.68:
        m = pick("iron", "iron", "copper", "boards")
        box(m, x + 0.02, F1 + 0.04, D0 + 0.05, x + w - 0.02, F1 + pick(0.55, 0.62, 0.72), D0 + 0.08)
        for q in (x + 0.08, x + w - 0.1):
            for y in (0.12, 0.45):
                box("dark", q, F1 + y, D0 + 0.044, q + 0.025, F1 + y + 0.025, D0 + 0.05)
        for _ in range(R.randrange(0, 4)):                                  # not every round stays in the lane
            q, y = x + R.uniform(0.15, w - 0.15), F1 + R.uniform(0.12, 0.5)
            box("hollow", q, y, D0 + 0.044, q + 0.03, y + 0.03, D0 + 0.05)
    else:
        for q in range(6):
            box("timber", x + (q + 0.5) * w / 6 - 0.018, F1 + 0.04, D0 + 0.05, x + (q + 0.5) * w / 6 + 0.018, F1 + 0.98, D0 + 0.09)
    box("timber", x - 0.045, F1, D0 + 0.03, x + 0.045, F1 + 1.0, D0 + 0.12)
    x += w
    k += 1
box("brass", GX0, F1 + 1.0, D0 + 0.03, GX1, F1 + 1.05, D0 + 0.11)
rail(GX0 + 0.05, D0 + 0.1, GX0 + 0.05, D1 - 0.05, F1)
rail(GX1 - 0.05, D0 + 0.1, GX1 - 0.05, D1 - 0.05, F1)
rail(GX0, D1 - 0.06, X0, D1 - 0.06, F1)
# tiers against the back: three, and the house's own wall behind the near ones; ways up between
TIERS = [(-186.5, -178.2), (-176.6, -167.6), (-160.8, -154.6)]
for x0, x1 in TIERS:
    for j in range(3):
        z0 = -233.6 + j * 1.0
        if x1 > X0 and j == 2:
            continue
        y1 = F1 + 0.28 * (j + 1)
        box("timber", x0, F1, z0, x1, y1 - 0.05, z0 + 0.06)
        x = x0
        while x < x1 - 0.01:
            f = min(x1, x + R.uniform(1.8, 3.4))
            box(pick("boards", "timber", "boards"), x, y1 - 0.05, z0, f - 0.006, y1, z0 + 1.0)
            x = f
        if j:
            box("timber", x0, F1, z0, x0 + 0.05, y1 - 0.05, z0 + 1.0)
            box("timber", x1 - 0.05, F1, z0, x1, y1 - 0.05, z0 + 1.0)
        n = max(1, round((x1 - x0) / 2.6))                                  # the benches: planks, a pew, a box or two
        for i in range(n):
            c = x0 + (i + 0.5) * (x1 - x0) / n
            w = (x1 - x0) / n - 0.35
            m = pick("boards", "oak", "timber")
            box(m, c - w / 2, y1 + 0.4, z0 + 0.5, c + w / 2, y1 + 0.46, z0 + 0.86)
            for s in (-1, 1):
                box("timber", c + s * (w / 2 - 0.2) - 0.03, y1, z0 + 0.54, c + s * (w / 2 - 0.2) + 0.03, y1 + 0.4, z0 + 0.82)
            if R.random() < 0.55:
                q = c + R.uniform(-w / 2 + 0.1, w / 2 - 0.5)
                box(pick("wine", "green", "blue", "ochre"), q, y1 + 0.46, z0 + 0.5, q + 0.42, y1 + 0.5, z0 + 0.86)
            if R.random() < 0.6:
                (mug if R.random() < 0.6 else bottle)(c + R.uniform(-0.8, 0.8), y1, z0 + 0.25)
# posts and a roof of old sails, patched, sagging between ridge poles; the house end tiled
PX_ = [-187.7, -181.5, -177.4, -172.0, -167.2, -161.2, -155.0, -147.6]
for x in PX_:
    box("timber", x - 0.09, F1, D0 + 0.13, x + 0.09, F1 + 2.75, D0 + 0.31)
    box("timber", x - 0.08, F1 + 2.75, D0 - 0.25, x + 0.08, F1 + 2.9, D1)
    if x < X0:
        box("timber", x - 0.09, F1, D1 - 0.22, x + 0.09, F1 + 3.3, D1 - 0.04)
        box("timber", x - 0.08, F1 + 3.2, D1 - 0.6, x + 0.08, F1 + 3.34, D1)
    for k in range(3):
        box("timber", x - 0.05, F1 + 2.3 + k * 0.15, D0 + 0.31, x + 0.05, F1 + 2.46 + k * 0.15, D0 + 0.45 + k * 0.15)
for a, c in zip(PX_, PX_[1:]):
    if (a, c) == (-181.5, -177.4):                                          # one bay with no roof, where the pigeons get in
        continue
    n = 8
    strips = pick(("linen", "linen", "straw"), ("linen", "wine", "linen"), ("ochre", "linen", "linen"))
    for i in range(n):
        x0, x1 = a + (c - a) * i / n, a + (c - a) * (i + 1) / n
        sag = 0.34 * math.sin(math.pi * (i + 0.5) / n)
        for j in range(8):
            z0, z1 = D0 - 0.3 + j * 0.98, D0 - 0.3 + (j + 1) * 0.98
            y = F1 + 2.92 + j * 0.055 - sag * (0.5 + 0.5 * math.sin(math.pi * (j + 0.5) / 8))
            m = strips[i % 3] if R.random() > 0.07 else pick("green", "blue", "leather", "cloth")
            box(m, x0, y, z0, x1, y + 0.03, min(D1, z1))
    for i in range(7):                                                      # a ragged edge over the lane
        x0 = a + (c - a) * i / 7
        box(strips[i % 3], x0, F1 + 2.62 - (i % 3) * 0.05 - 0.1, D0 - 0.32, x0 + (c - a) / 7 - 0.03, F1 + 2.86, D0 - 0.3)
for i, x in enumerate((-184.6, -174.6, -164.2, -151.0)):                     # lamps along it
    lantern(x, F1 + 2.8, -235.0, F1 + 2.15, False)
for i, x in enumerate((-181.5, -172.0, -161.2, -155.0)):                    # and torches on the posts, for the nights it's used
    box("iron", x - 0.075, F1 + 1.75, D0 + 0.31, x + 0.075, F1 + 1.9, D0 + 0.47)
    box("timber", x - 0.03, F1 + 1.9, D0 + 0.36, x + 0.03, F1 + 2.11, D0 + 0.42)
    anchor(f"lamp-gallery-stand-{i}", x, F1 + 2.15, D0 + 0.39)
# the bell and the timekeeper's stand at the middle; the names of the two hung out on boards
x = -169.0
box("timber", -170.06, F1, -237.5, -169.94, F1 + 2.3, -237.38)
box("timber", -170.06, F1 + 2.2, -237.5, -169.2, F1 + 2.3, -237.38)
rod("bronze", -169.45, F1 + 1.62, -237.44, F1 + 1.72, 0.2)
rod("bronze", -169.45, F1 + 1.72, -237.44, F1 + 1.95, 0.155)
rod("bronze", -169.45, F1 + 1.95, -237.44, F1 + 2.05, 0.09)
box("iron", -169.47, F1 + 2.05, -237.46, -169.43, F1 + 2.2, -237.42)
box("linen", -169.457, F1 + 1.05, -237.447, -169.443, F1 + 1.62, -237.433)
for q, x in enumerate((-184.2, -158.6)):                                     # over the rail, to be read from the lane
    box("boards", x - 0.8, F1 + 0.2, D0 + 0.0, x + 0.8, F1 + 0.85, D0 + 0.03)
    word(lambda m, a0, a1, y0, y1, o0, o1: box(m, x - a1, y0, D0 - o1, x - a0, y1, D0 - o0), ("ANDER", "OYAN")[q], -0.62 + q * 0.13, F1 + 0.36, 0.045, 0, "limewash", 1)
b = on("x", Z0, -1)                                                          # the house's back wall, as the crowd has it
for a in (-165.2, -160.4, -159.4, -146.8):
    bill(b, a, F1 + 1.2, hot=R.random() < 0.5)
tally(b, -146.4 - 4.4 + 0.2, F1 + 2.55, 35, "limewash", 0.14)
bench(-164.6, F1, -230.4, 1.6)
bench(-149.0 + 0.4, F1, -230.4, 1.8)
barrel(-166.8, F1, -230.6, 0.3, 0.85)
mug(-166.8, F1 + 0.85, -230.6)
mug(-166.65, F1 + 0.85, -230.5)
# under it, in the corridor: props, crates, the bier they carry the loser on
for x in (-186.0, -178.0, -166.5):
    for z in (-236.75, -231.25):
        box("timber", x - 0.1, 0, z - 0.1, x + 0.1, 3.98, z + 0.1)
for k in range(5):
    x = -181.0 + (k % 3) * 0.95
    box(pick("boards", "timber"), x, (k // 3) * 0.7, -232.0, x + 0.85, (k // 3) * 0.7 + 0.68, -231.15)
    for q in (0.1, 0.5):
        box("oak", x - 0.01, (k // 3) * 0.7 + q, -232.02, x + 0.86, (k // 3) * 0.7 + q + 0.07, -232.0)
for z in (-231.9, -231.4):
    box("oak", -173.4, 0.42, z, -170.9, 0.48, z + 0.06)
for k in range(9):
    box("linen", -173.0 + k * 0.2, 0.44, -231.88, -172.82 + k * 0.2, 0.46, -231.4)
for x in (-173.0, -171.4):
    for z in (-231.9, -231.4):
        box("oak", x, 0, z, x + 0.06, 0.42, z + 0.06)
for k in range(6):
    bag(-163.5 + k * 0.58, 0, -231.4)
for k in range(5):
    bag(-163.2 + k * 0.58, 0.17, -231.4, m="straw")
for k in range(4):
    bag(-162.9 + k * 0.58, 0.34, -231.4)

# ==== the top: the loft, and the burnt end under the sky ==============
floor(F2, [(XA, ZA, XB, ZB)], [WELLX])
box("dark", -151.4, F2, -229.2, -148.9, F2 + 0.004, -226.0)
for _ in range(26):
    x, z = R.uniform(-151.4, -145.2), R.uniform(-229.2, -216)
    box("dark", x, F2, z, x + R.uniform(0.2, 0.9), F2 + 0.004, z + R.uniform(0.15, 0.6))
door("loft", PX, -221.3, "z", 1.1, F2, H, "lo", -1, "boards")
door("roof", LX, -221.5, "z", 1.1, F2, H, "lo", 1)
# loft: beds between the ties, a table under the window, everybody's box
for x, z, face, m in ((-164.9, ZA + 0.02, "n", "ochre"), (-160.0, ZA + 0.02, "n", "blue"), (-164.6, ZB - 0.02, "s", "wine"), (-160.2, ZB - 0.02, "s", "green")):
    bed(x, F2, z, face, 0.95, m, R.random() < 0.7)
chest(-158.6, F2, -229.2, "n", 0.7)
chest(-163.3, F2, -215.8, "s", 0.8)
table(-162.2, F2, -222.6, 1.4, 0.7, "x")
stool(-162.2, F2, -221.9)
stool(-162.2, F2, -223.3)
candle(-161.8, F2 + 0.77, -222.5, False, h=0.1)
light(-161.8, F2 + 1.2, -222.5, 2)
pegs(At(PX - 0.1, F2, -225.5, "w"), 2.2, ["cloak", "bag", "hat", "cloak"])
pegs(At(XA, F2, -222.5, "e"), 2.0, ["cloak", "cloak", "bag"])
for k in range(5):                                                          # rain, where the roof lets it: pans
    rod("pewter", -155.9 + (k % 3) * 0.5, F2, -225.4 - (k // 3) * 0.6, F2 + 0.09, 0.14)
rug(-163.6, -221.3, -160.6, -219.6, F2, "wine", "ochre", "blue")
# the burnt end: beans up strings in powder barrels, the dovecote, the lookout's chair, a long glass on a stand
for k in range(4):
    x = -151.0 + k * 1.35
    barrel(x, F2, -216.2, 0.3, 0.5)
    for j in range(5):
        box("linen", x - 0.2 + j * 0.1, F2 + 0.5, -216.2, x - 0.194 + j * 0.1, F2 + 2.1, -216.194)
    for _ in range(46):
        a, y, z = x + R.uniform(-0.26, 0.26), F2 + 0.5 + R.random() ** 1.3 * 1.6, -216.2 + R.gauss(0, 0.07)
        q = R.uniform(0.035, 0.07)
        box("leaf" if R.random() < 0.9 else "fresco-red", a - q, y, z - q * 0.6, a + q, y + q, z + q * 0.6)
    box("timber", x - 0.3, F2 + 2.1, -216.23, x + 0.3, F2 + 2.14, -216.17)
t = At(-146.4, F2, -229.55, "n")                                            # the pigeons' house, made of drawers
t.box("timber", -1.2, 1.2, 0.5, 2.0, 0, 0.5)
for a in (-1.15, 1.05):
    t.box("timber", a, a + 0.1, 0, 0.5, 0.05, 0.45)
for j in range(3):
    for k in range(5):
        a = -1.08 + k * 0.45
        t.box("hollow", a, a + 0.32, 0.6 + j * 0.46, 0.95 + j * 0.46, 0.5, 0.506)
        t.box("oak", a - 0.02, a + 0.34, 0.56 + j * 0.46, 0.59 + j * 0.46, 0.5, 0.62)
        if R.random() < 0.55:
            t.box("pale", a + 0.09, a + 0.22, 0.6 + j * 0.46, 0.7 + j * 0.46, 0.45, 0.6)
            t.box("pewter", a + 0.12, a + 0.18, 0.7 + j * 0.46, 0.76 + j * 0.46, 0.54, 0.62)
t.box("roof", -1.35, 1.35, 2.0, 2.08, -0.0, 0.7)
for x, z in ((-147.7, -228.4), (-146.9, -228.1), (-145.6, -228.5)):
    box("pewter", x, F2, z, x + 0.07, F2 + 0.1, z + 0.15)
    box("pale", x + 0.015, F2 + 0.09, z + 0.12, x + 0.055, F2 + 0.15, z + 0.17)
chair(-145.6, F2, -222.6, "e", "green")
box("timber", -145.02, F2, -221.72, -144.96, F2 + 1.2, -221.66)
box("brass", -145.2, F2 + 1.2, -221.72, -144.6, F2 + 1.27, -221.65)
box("brass", -144.6, F2 + 1.19, -221.73, -144.42, F2 + 1.28, -221.64)
rod("iron", -145.3, F2, -224.6, F2 + 0.6, 0.24)
box("lamp", -145.42, F2 + 0.6, -224.72, -145.18, F2 + 0.64, -224.48)
light(-145.3, F2 + 0.95, -224.6)
wick(-145.3, F2 + 0.64, -224.6)
box("timber", -145.3, F2, -219.9, -145.18, F2 + 3.6, -219.78)              # a pole, and the crews' flag on it
for k in range(8):
    box("wine" if k % 2 else "dark", -145.2, F2 + 2.7 + (0.02 if k % 2 else 0), -219.78 + k * 0.2, -145.17, F2 + 3.5 - k * 0.03, -219.58 + k * 0.2)
bench(-149.8, F2, -222.3, 1.6, "z")
for k in range(1, 5):                                                          # sheets from the cold room, on a line
    box("linen", -151.2 + k * 1.1, F2 + 0.75, -218.6, -150.3 + k * 1.1, F2 + 1.95, -218.58)
box("linen", LX + 0.1, F2 + 1.94, -218.6, -145.6, F2 + 1.96, -218.585)

# ==== behind the house: the ones nobody fetched =======================
for j in range(3):
    for k in range(9):
        x, z = -165.0 + k * 1.75, -212.6 + j * 2.3
        if R.random() < 0.1 or -156.4 < x < -153.6:
            continue
        x += R.uniform(-0.15, 0.15)
        for (w, l, h_) in ((0.34, 0.8, 0.07), (0.26, 0.7, 0.13), (0.16, 0.56, 0.18)):
            box("earth", x - w, 0, z - l, x + w, h_, z + l)
        m, r = pick("boards", "oak", "timber"), R.random()
        box(m, x - 0.05, 0, z + 0.86, x + 0.05, R.uniform(0.75, 1.0), z + 0.92)
        if r < 0.6:
            box(m, x - 0.2, 0.5, z + 0.84, x + 0.2, 0.62, z + 0.86)
            box("dark", x - 0.14, 0.55, z + 0.836, x + 0.1, 0.565, z + 0.84)
        if r < 0.45:
            hat(x, 0.9, z + 0.89)
        elif r < 0.7:
            boots(x, 0, z + 0.6 - 1.55, "s")
        for _ in range(R.randrange(0, 5)):
            a, b_ = x + R.uniform(-0.25, 0.25), z + R.uniform(-0.6, 0.6)
            box(pick("ochre", "leaf", "lamp"), a, 0.12, b_, a + 0.06, 0.2, b_ + 0.06)
for k in range(2):
    coffin(-159.6, k * 0.4, -213.9, "x", 1.9, "boards", k > 0)
box("timber", -153.0, 0.7, -213.9, -150.8, 0.78, -213.2)                    # the coffin bench: a plane, shavings
for x in (-152.8, -151.1):
    box("timber", x, 0, -213.85, x + 0.08, 0.7, -213.25)
box("oak", -152.2, 0.78, -213.6, -151.9, 0.88, -213.5)
for _ in range(30):
    x, z = R.gauss(-151.9, 0.6), R.gauss(-213.2, 0.4)
    box("straw", x, 0, z, x + 0.05, 0.02, z + 0.03)

if __name__ == "__main__":
    print("""# The crews' house at the Shooting Gallery, and the ball court under the lane
# (Ed, 2026-12-24), written by tools/tower-gallery-house.py.""")
    finish()
