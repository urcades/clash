#!/usr/bin/env python3
"""The Hall at the head of Hall Square (game/models/tower-hall.txt, appended to
the tower's plan).

2026-12-24: the Hall gets what the inn and the shops got. Its great front, its
portico, its roof and its thick outer walls stay the diorama's
(tools/root-city); what was one bare room and solid stone above it is a house
on four levels now. In game metres (x east, y up, z north; the square to the
south):

  the walls' inside  x -15.28 .. 15.28, z 230.25 .. 245.8 (upstairs from 226.2,
                     over the loggia)

  vault (-3.6)     the strongroom, and behind its grille the old room: the
                   Hall stands on somebody's house of books
  ground (0.15)    the nave, open to the roof: In by one door, Out by the
                   other, the benches, the roll, the steward's desk, the
                   covered chair; west the rolls (two storeys of shelves);
                   east the waiting room, and the room the petitions go to
  half way (3.83)  the clerks' tea room and their beds; the rolls' gallery
  first (7.5)      the gallery round the nave, the window room over the
                   loggia, the court (west), the steward's room and the wax
                   room (east)

  doors: door-hall-<name>; anchors: hearth-hall*, candle-hall-*,
    wick-hall-*, lamp-hall-*, keeper-hall, hall-*

tools/tower-city.mjs clears the inside (HOUSES); game/client/hall.js holds its
people, and its spots are these rooms'.

Run: python3 tools/tower-hall.py > game/models/tower-hall.txt
"""

import house_kit
from house_kit import *  # noqa: F403 (the furniture and the walls)

# Light goes through walls in the game (only the brightest few flames cast
# shadows), so forty candles in one building light every room of it alike. So the
# kit's candles and lanterns show their flames, and what lights the rooms is
# these two lists alone: small ones [x, y, z, how much of it by day], and the
# big rooms' own, as strong as a hearth and like one the same day and night
real_light, house_kit.light = house_kit.light, lambda *a: None
GREAT = {"nave": (0, 4.7, 235.6), "nave-n": (0, 5.5, 240.6), "rolls": (-9.4, 4.7, 239.4), "court": (-11.3, 10.6, 238.8)}
LIGHTS = [
    (-4.55, 2.0, 242.2, 0.9), (4.55, 2.0, 242.2, 0.9), (0, 3.4, 231.1, 0.9), (0, 10.6, 236.8, 0.9), (0, 10.4, 243.0, 0.9),  # the nave
    (-5.9, 9.9, 233.6, 0.9), (5.9, 9.9, 233.6, 0.9), (-5.9, 9.9, 241.6, 0.9), (5.9, 9.9, 241.6, 0.9),       # its gallery
    (-9.6, 2.3, 235.4, 0.9), (-9.5, 2.3, 243.2, 0.9), (-13.9, 5.8, 238.0, 0.9),                         # the rolls
    (11.15, 2.3, 235.8, 1), (8.4, 2.3, 237.6, 0.9), (10.6, 1.9, 240.6, 0.7),                            # waiting; the petitions
    (14.4, 5.9, 243.4, 1), (12.7, -1.2, 245.1, 1),                                                      # the stair
    (9.0, 5.7, 235.0, 0.9), (13.2, 5.7, 234.6, 0.9),                            # tea; the beds
    (-9.8, 10.3, 228.3, 1.6), (9.8, 10.3, 228.3, 1.6), (-4.9, 9.8, 228.4, 1.4), (0, 10.2, 228.4, 1.6), (4.9, 9.8, 228.4, 1.4), (-12.4, 9.3, 243.9, 1),   # the window room, the judges' desk
    (9.8, 9.6, 234.6, 1), (12.8, 9.2, 235.4, 1), (9.4, 9.4, 243.2, 1), (11.0, 9.6, 238.6, 0.9),         # the steward's; the wax; the passage
    (10.5, -2.3, 240.3, 1), (9.9, -1.5, 243.8, 1), (5.7, -1.4, 239.8, 1), (2.0, -1.4, 239.9, 1),        # the vault
    (-8.0, -2.3, 243.2, 1), (-8.0, -2.3, 237.0, 1), (-3.0, -1.2, 239.0, 1),                             # the old room
]

begin("hall", 31)
for k, p in GREAT.items():
    anchor(f"hearth-hall-{k}", *p)
for x, y, z, day in LIGHTS:
    real_light(x, y, z, day)
G, M, F1, TOP = 0.15, 3.825, 7.5, 14.4
V, VC = -3.6, -0.45                             # the vault's floor and ceiling
X0, X1 = -15.28, 15.28
ZU, ZA, ZB = 226.2, 230.25, 245.8               # inside faces: upstairs' front, the ground floor's front, the back
PX, WX0, WX1 = 5.2, 7.0, 7.3                    # the nave's piers; the walls between it and the side rooms
VOID = (-PX, 232.0, PX, ZB)                     # the nave, open from floor to roof
WELL = (11.9, 239.4, X1, ZB)                    # the stair
H = 2.15
E1 = 10.9                                       # the ceiling of the rooms upstairs on the east
N1, RISE = 19, (F1 - G) / 38                    # each flight's risers
DN = (G - V) / N1
WINS = [-14.437, -10.312, -6.187, -2.062, 2.062, 6.187, 10.312, 14.437]


# ==== the house's own small things ====================================

def number(t, a, y, n, m="dark", u=0.022, d=0.004):
    """the old counting: a bar for five, a dot for one, bars below"""
    for k in range(n // 5):
        t.box(m, a - u * 1.8, a + u * 1.8, y + k * u * 1.5, y + k * u * 1.5 + u * 0.8, 0, d)
    q = y + (n // 5) * u * 1.5
    for k in range(n % 5):
        c = a + (k - (n % 5 - 1) / 2) * u * 1.05
        t.box(m, c - u * 0.32, c + u * 0.32, q, q + u * 0.65, 0, d)


def fret(t, a0, a1, y, u, m, d=0.012):
    """a stepped fret run along a face: a stair up, a hook back"""
    a = a0
    while a + u * 6 <= a1 + 1e-6:
        for k in range(4):
            t.box(m, a + k * u, a + (k + 1) * u, y, y + (k + 1) * u, 0, d)
        t.box(m, a + 4 * u, a + 5 * u, y + 3 * u, y + 4 * u, 0, d)
        t.box(m, a + 4.4 * u, a + 5 * u, y + 1.4 * u, y + 3 * u, 0, d)
        a += u * 6


def paper(x, y, z, n=1, m=None):
    """a sheaf left lying, no two edges true"""
    for k in range(n):
        a, b = R.uniform(-0.015, 0.015), R.uniform(-0.015, 0.015)
        w, l = (0.1, 0.14) if R.random() < 0.7 else (0.14, 0.1)
        box(m or pick("wax", "linen", "wax"), x + a - w, y + k * 0.012, z + b - l, x + a + w, y + k * 0.012 + 0.01, z + b + l)
    return y + n * 0.012


def written(x, y, z, w=0.1, l=0.14, lines=6, seal=False):
    """one sheet, its lines written, its seal if it has one"""
    box("wax", x - w, y, z - l, x + w, y + 0.005, z + l)
    for k in range(lines):
        q = z - l * 0.8 + k * l * 1.5 / lines
        box("dark", x - w * 0.8, y + 0.005, q, x + w * pick(0.3, 0.7, 0.8), y + 0.009, q + 0.008)
    if seal:
        rod("cloth", x + w * 0.4, y + 0.005, z + l * 0.78, y + 0.017, 0.028)
        box("wine", x + w * 0.4 - 0.012, y + 0.017, z + l * 0.78 - 0.012, x + w * 0.4 + 0.012, y + 0.021, z + l * 0.78 + 0.012)


def scroll(t, a, y, d, l=0.3, r=0.032, tag=True):
    """a roll seen end on, pushed into a pigeonhole; a tag on a thread"""
    m = pick("linen", "wax", "linen", "straw", "limewash")
    t.box(m, a - r, a + r, y, y + r * 2, d - l, d)
    t.box("hollow", a - r * 0.4, a + r * 0.4, y + r * 0.6, y + r * 1.4, d, d + 0.003)
    if tag and R.random() < 0.4:
        t.box(pick("cloth", "green", "blue", "ochre"), a - 0.012, a + 0.012, y - 0.05, y + r, d + 0.002, d + 0.008)


def pigeons(t, a0, a1, y0, y1, depth=0.34, u=0.34, full=0.85):
    """a wall of pigeonholes, rolls in most of them, books in some"""
    t.box("timber", a0, a1, y0, y1, 0, 0.03)
    ny, na = max(1, round((y1 - y0) / u)), max(1, round((a1 - a0) / (u * 1.5)))
    for j in range(ny + 1):
        y = y0 + (y1 - y0) * j / ny
        t.box("oak", a0, a1, y - 0.012, y + 0.012, 0.03, depth)
    for i in range(na + 1):
        a = a0 + (a1 - a0) * i / na
        t.box("timber", a - 0.014, a + 0.014, y0, y1, 0.03, depth + 0.01)
    for j in range(ny):
        for i in range(na):
            b, e, y = a0 + (a1 - a0) * i / na + 0.02, a0 + (a1 - a0) * (i + 1) / na - 0.02, y0 + (y1 - y0) * j / ny + 0.012
            r = R.random()
            if r > full:
                continue
            if r < full * 0.3:                  # ledgers standing
                q = b
                while q < e - 0.05:
                    w, h = R.uniform(0.035, 0.07), R.uniform(0.6, 0.86) * (y1 - y0) / ny
                    if q + w > e:
                        break
                    m = pick("wine", "leather", "timber", "green", "leather", "ochre")
                    t.box(m, q, q + w, y, y + h, 0.05, depth - R.uniform(0.0, 0.04))
                    if R.random() < 0.5:
                        t.box("wax", q + 0.008, q + w - 0.008, y + h * 0.55, y + h * 0.8, depth - 0.005, depth + 0.004)
                    q += w + 0.004
            elif r < full * 0.36:               # sheaves, tied
                for k in range(pick(2, 3)):
                    t.box(pick("wax", "linen"), b + 0.02, e - 0.03, y + k * 0.07, y + k * 0.07 + 0.06, 0.06, depth - 0.02)
                    t.box("cloth", (b + e) / 2 - 0.01, (b + e) / 2 + 0.01, y + k * 0.07, y + k * 0.07 + 0.063, 0.05, depth - 0.015)
            else:                               # rolls, stacked
                rr = 0.036
                n = int((e - b) / (rr * 2.1))
                for row in range(pick(1, 2, 2, 3)):
                    for k in range(n - row):
                        if R.random() < 0.9 and y + (row + 1) * rr * 1.9 < y0 + (y1 - y0) * (j + 1) / ny - 0.02:
                            scroll(t, b + rr + row * rr + k * rr * 2.1, y + row * rr * 1.75, depth - R.uniform(-0.01, 0.05), 0.24, rr * 0.93)


def drift(x0, z0, x1, z1, y, top, n):
    """paper, heaped: `top(x, z)` its height over y"""
    for _ in range(n):
        x, z = R.uniform(x0 + 0.1, x1 - 0.1), R.uniform(z0 + 0.1, z1 - 0.1)
        h = top(x, z)
        if h < 0.02:
            continue
        q, w, l = y + h * R.uniform(0.86, 1.0), R.uniform(0.08, 0.17), R.uniform(0.08, 0.17)
        r = R.random()
        if r < 0.12:
            box("linen", x - 0.03, q, z - 0.16, x + 0.03, q + 0.06, z + 0.16)
        else:
            box(pick("wax", "wax", "linen", "limewash", "straw"), max(x0, x - w), q, max(z0, z - l), min(x1, x + w), q + R.uniform(0.01, 0.035), min(z1, z + l))
        if r > 0.9:
            box("cloth", x - 0.022, q + 0.035, z - 0.022, x + 0.022, q + 0.045, z + 0.022)


def desk(x, y, z, face, w=1.5, slope=True):
    """a clerk's desk: a chest of drawers either side, a sloped top, a rail for the ink"""
    t = At(x, y, z, face)
    for s in (-1, 1):
        t.box("timber", s * w / 2, s * (w / 2 - 0.36), 0, 0.74, -0.33, 0.33)
        for k in range(3):
            t.box("oak", s * (w / 2 - 0.03), s * (w / 2 - 0.33), 0.08 + k * 0.22, 0.27 + k * 0.22, -0.345, -0.33)
            t.box("brass", s * (w / 2 - 0.18) - 0.03, s * (w / 2 - 0.18) + 0.03, 0.17 + k * 0.22, 0.19 + k * 0.22, -0.36, -0.345)
    t.box("timber", -w / 2, w / 2, 0.45, 0.72, 0.3, 0.33)
    t.box("oak", -w / 2 - 0.03, w / 2 + 0.03, 0.74, 0.78, -0.36, 0.38)
    if slope:
        for k in range(6):                      # the slope rises away from the writer
            t.box("oak", -0.42, 0.42, 0.78, 0.8 + k * 0.022, -0.26 + k * 0.075, -0.185 + k * 0.075)
        t.box("timber", -0.44, 0.44, 0.78, 0.83, -0.28, -0.26)
        t.box("wax", -0.13, 0.13, 0.87, 0.9, -0.02, 0.05)
        t.box("wax", -0.13, 0.13, 0.85, 0.88, -0.1, -0.02)
        t.box("wax", -0.13, 0.13, 0.83, 0.86, -0.18, -0.1)
    ink = t.sub(w / 2 - 0.16, 0.2, 0.78)
    ink.box("pewter", -0.05, 0.05, 0, 0.05, -0.05, 0.05)
    ink.box("dark", -0.03, 0.03, 0.05, 0.053, -0.03, 0.03)
    ink.box("linen", 0.01, 0.022, 0.05, 0.24, 0.0, 0.012)
    ink.box("wax", 0.0, 0.034, 0.12, 0.25, 0.002, 0.008)
    return t


def pew(x, y, z, face, l, cushion=None, plates=0):
    """a bench of standing: a back, ends carved as stair-heads, brass plates with names"""
    t = At(x, y, z, face)
    h = l / 2
    t.box("oak", -h, h, 0.42, 0.47, -0.2, 0.2)
    t.box("timber", -h, h, 0.05, 0.42, -0.02, 0.02)
    t.box("oak", -h, h, 0.5, 0.92, -0.24, -0.2)
    t.box("timber", -h - 0.02, h + 0.02, 0.92, 0.97, -0.27, -0.17)
    for s in (-1, 1):
        for k, (d, q) in enumerate(((0.24, 0.62), (0.14, 0.76), (0.02, 0.9), (-0.1, 1.04))):
            t.box("timber", s * h, s * (h + 0.06), 0, q, -0.27, d)
    if cushion:
        t.box(cushion, -h + 0.04, h - 0.04, 0.47, 0.53, -0.18, 0.19)
    for k in range(plates):
        a = -h + (k + 0.5) * l / plates
        t.box("brass", a - 0.09, a + 0.09, 0.78, 0.84, -0.252, -0.24)
        t.box("dark", a - 0.06, a + 0.05, 0.805, 0.812, -0.255, -0.252)
    return t


def lampstand(x, y, z, lit=True, h=1.5):
    rod("iron", x, y, z, y + 0.03, 0.16)
    rod("iron", x, y + 0.03, z, y + h, 0.02)
    rod("brass", x, y + h, z, y + h + 0.03, 0.09)
    candle(x, y + h + 0.03, z, lit, stick=False, h=0.12)


def bowl_of_fire(x, y, z, k=1.0):
    """a fire bowl on a stepped foot"""
    box("stone", x - 0.42 * k, y, z - 0.42 * k, x + 0.42 * k, y + 0.16, z + 0.42 * k)
    box("trim", x - 0.32 * k, y + 0.16, z - 0.32 * k, x + 0.32 * k, y + 0.3, z + 0.32 * k)
    rod("bronze", x, y + 0.3, z, y + 0.95, 0.1 * k)
    rod("bronze", x, y + 0.95, z, y + 1.05, 0.3 * k)
    rod("bronze", x, y + 1.05, z, y + 1.22, 0.4 * k)
    rod("dark", x, y + 1.22, z, y + 1.225, 0.33 * k)
    for _ in range(12):
        a, b = R.uniform(-0.22, 0.22) * k, R.uniform(-0.22, 0.22) * k
        box(pick("lamp", "dark", "lamp", "timber"), x + a - 0.05, y + 1.2, z + b - 0.05, x + a + 0.05, y + 1.26 + R.uniform(0, 0.08), z + b + 0.05)
    wick(x, y + 1.3, z)


def hung_fire(x, y, z, top, caged=False):
    """an iron dish of fire on its chain, the flame at y; `caged`, a lantern
    with a water tray under it, for a room full of paper"""
    rod("iron", x, y - 0.16, z, y - 0.1, 0.22)
    rod("iron", x, y - 0.1, z, y - 0.02, 0.32)
    for _ in range(9):
        a, b = R.uniform(-0.2, 0.2), R.uniform(-0.2, 0.2)
        box(pick("lamp", "dark", "lamp", "timber"), x + a - 0.05, y - 0.06, z + b - 0.05, x + a + 0.05, y + R.uniform(0, 0.05), z + b + 0.05)
    hood = y + (0.75 if caged else 1.0)
    for a, b in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
        k = 0.3 if caged else 0.21
        box("iron", x + a * k - 0.015, y - 0.05, z + b * k - 0.015, x + a * k + 0.015, hood, z + b * k + 0.015)
    if caged:
        rod("copper", x, y - 0.3, z, y - 0.27, 0.42)
        rod("copper", x, y - 0.27, z, y - 0.23, 0.45)
        box("iron", x - 0.03, y - 0.27, z - 0.03, x + 0.03, y - 0.16, z + 0.03)
        rod("copper", x, hood, z, hood + 0.05, 0.42)
        rod("copper", x, hood + 0.05, z, hood + 0.14, 0.26)
    else:
        box("iron", x - 0.225, hood - 0.03, z - 0.225, x + 0.225, hood, z + 0.225)
    box("iron", x - 0.015, hood, z - 0.015, x + 0.015, top, z + 0.015)


def scribe(x, y, z, face, k=1.0, broken=False):
    """a seated scribe of the old people, cross-legged, a book across the knees: what is left of the paint on it"""
    t = At(x, y, z, face)
    b = lambda m, a0, a1, y0, y1, d0, d1: t.box(m, a0 * k, a1 * k, y0 * k, y1 * k, d0 * k, d1 * k)
    b("stone", -0.62, 0.62, 0, 0.34, -0.5, 0.56)
    b("trim", -0.66, 0.66, 0.34, 0.4, -0.54, 0.6)
    fret(At(*[v for v in (t.p(0, 0.56 * k)[0], y, t.p(0, 0.56 * k)[1])], face), -0.56 * k, 0.56 * k, 0.09 * k, 0.045 * k, "fresco-red", 0.01)
    b("oldstone", -0.52, 0.52, 0.4, 0.62, -0.25, 0.48)      # the crossed legs
    b("oldstone", -0.5, -0.1, 0.62, 0.7, 0.05, 0.42)
    b("oldstone", 0.1, 0.5, 0.62, 0.7, 0.05, 0.42)
    b("oldstone", -0.3, 0.3, 0.62, 1.22, -0.25, 0.12)       # the trunk
    b("fresco-ochre", -0.31, 0.31, 0.62, 0.74, -0.26, 0.13)
    b("oldstone", -0.42, 0.42, 1.0, 1.26, -0.22, 0.08)
    b("jade", -0.2, 0.2, 1.1, 1.18, 0.12, 0.15)             # a collar
    for s in (-1, 1):
        b("oldstone", s * 0.32, s * 0.44, 0.74, 1.1, -0.15, 0.1)
        b("oldstone", s * 0.2, s * 0.42, 0.72, 0.84, 0.02, 0.34)
    b("linen", -0.3, 0.3, 0.72, 0.75, 0.16, 0.42)           # the folded book
    for j in range(3):
        b("fresco-red" if j % 2 else "fresco-blue", -0.24 + j * 0.17, -0.12 + j * 0.17, 0.75, 0.756, 0.2, 0.38)
    if broken:
        b("hollow", -0.12, 0.13, 1.26, 1.29, -0.16, 0.02)
        return
    b("oldstone", -0.09, 0.09, 1.24, 1.32, -0.12, 0.02)
    b("oldstone", -0.18, 0.18, 1.32, 1.7, -0.2, 0.12)       # the head, the brow long and sloping
    b("oldstone", -0.15, 0.15, 1.7, 1.86, -0.26, 0.02)
    b("oldstone", -0.04, 0.04, 1.42, 1.6, 0.12, 0.18)
    for s in (-1, 1):
        b("statue", s * 0.05, s * 0.14, 1.54, 1.59, 0.12, 0.13)
        b("dark", s * 0.08, s * 0.11, 1.545, 1.585, 0.13, 0.135)
        b("jade", s * 0.18, s * 0.25, 1.42, 1.54, -0.06, 0.04)
    b("fresco-red", -0.08, 0.08, 1.38, 1.41, 0.12, 0.135)
    b("fresco-blue", -0.2, 0.2, 1.66, 1.72, -0.22, 0.13)
    b("gold", 0.2, 0.23, 1.6, 1.86, -0.05, -0.02)           # a pen behind the ear


def strongbox(t, a, y, d, w=0.42, h=0.3, l=0.34, n=None):
    m = pick("timber", "oak", "iron", "timber", "copper")
    t.box(m, a - w / 2, a + w / 2, y, y + h, d - l, d)
    for q in (a - w * 0.32, a + w * 0.32):
        t.box("iron" if m != "iron" else "brass", q - 0.016, q + 0.016, y, y + h + 0.006, d - l, d + 0.008)
    t.box("brass", a - 0.025, a + 0.025, y + h * 0.5, y + h * 0.72, d, d + 0.014)
    if R.random() < 0.7:
        t.box("cloth", a - 0.03, a + 0.03, y + h * 0.28, y + h * 0.46, d, d + 0.012)    # the Hall's wax
    t.box("wax", a + w * 0.12, a + w * 0.3, y + 0.03, y + 0.1, d, d + 0.004)
    if n:
        number(t.sub(0, d + 0.004), a + w * 0.21, y + 0.04, n, "dark", 0.012)


def inner(x0, z0, x1, z1, y0, y1, ds=(), dado="fresco-red", m="limewash", h=1.05):
    """an inside wall, its doorways cased, a painted dado worn through where shoulders go"""
    wall(m, x0, z0, x1, z1, y0, y1, [(a, b, y0, y0 + H) for a, b in ds])
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a, b in ds:
        casing(*((a, z0, b, z1) if along == "x" else (x0, a, x1, b)), y0, y0 + H)
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a, b in sorted(ds) for v in (a - 0.12, b + 0.12)] + [hi]
    for a, b in zip(cuts[::2], cuts[1::2]):
        if b - a < 0.05:
            continue
        for mm_, q0, q1, o in (("timber", 0, 0.16, 0.02), ("timber", h, h + 0.05, 0.022), ("timber", y1 - y0 - 0.1, y1 - y0, 0.04)):
            if along == "x":
                box(mm_, a, y0 + q0, z0 - o, b, y0 + q1, z1 + o)
            else:
                box(mm_, x0 - o, y0 + q0, a, x1 + o, y0 + q1, b)
        if dado:
            q = a
            while q < b - 0.02:                 # in lengths, some lost
                e = min(b, q + R.uniform(0.5, 1.3))
                if R.random() < 0.86:
                    y = y0 + 0.16 + (0 if R.random() < 0.7 else R.uniform(0.05, 0.4))
                    if along == "x":
                        box(dado, q, y, z0 - 0.008, e, y0 + h, z1 + 0.008)
                    else:
                        box(dado, x0 - 0.008, y, q, x1 + 0.008, y0 + h, e)
                q = e


def lining(along, at, s, a0, a1, y0, y1, dado="fresco-red", h=1.05, m="limewash", o=0.03, cornice=True):
    """plaster over the outer walls' stone, the same dado; s: the way the room is"""
    def b(mt, p0, p1, q0, q1, d0, d1):
        if along == "x":
            box(mt, p0, q0, at + s * d0, p1, q1, at + s * d1)
        else:
            box(mt, at + s * d0, q0, p0, at + s * d1, q1, p1)
    b(m, a0, a1, y0, y1, 0, o)
    b("timber", a0, a1, y0, y0 + 0.16, o, o + 0.02)
    b("timber", a0, a1, y0 + h, y0 + h + 0.05, o, o + 0.022)
    if cornice:
        b("timber", a0, a1, y1 - 0.14, y1, o, o + 0.05)
    if dado:
        q = a0
        while q < a1 - 0.02:
            e = min(a1, q + R.uniform(0.5, 1.3))
            if R.random() < 0.86:
                b(dado, q, e, y0 + 0.16 + (0 if R.random() < 0.7 else R.uniform(0.05, 0.4)), y0 + h, o, o + 0.008)
            q = e
    for _ in range(int((a1 - a0) * 0.5)):       # where the plaster is off the stone
        q, y = R.uniform(a0 + 0.1, max(a0 + 0.2, a1 - 0.6)), R.uniform(y0 + h + 0.3, max(y0 + h + 0.4, y1 - 0.8))
        w, hh = R.uniform(0.2, 0.6), R.uniform(0.12, 0.4)
        b("stone", q, min(a1, q + w), y, y + hh, o, o + 0.004)
        b("bands", q + w * 0.2, min(a1, q + w * 0.7), y - 0.06, y + hh * 0.6, o, o + 0.005)


def stair(x0, x1, z0, dz, y0, n, rise, wear=True):
    """a stone flight along z, worn in the middle"""
    for k in range(1, n):
        y = y0 + k * rise
        a, b = z0 + dz * (k - 1) * 0.28, z0 + dz * k * 0.28
        box("trim", x0, y - 0.06, a - dz * 0.025, x1, y, b)
        box("stone", x0, y - rise - 0.14, a, x1, y - 0.06, b)
        if wear and k % 2:
            box("oldstone", x0 + 0.42, y - 0.03, a - dz * 0.026, x1 - 0.42, y + 0.001, b)


# ==== floors, walls, piers ============================================
flags(X0, 229.2, WELL[0], ZB, G=G)
flags(WELL[0], 229.2, X1, WELL[1], G=G)
box("flags", X0, 0.0, 229.2, X1, 0.09, ZA)
floor(F1, [(X0, ZU, X1, ZB)], [VOID, WELL], thick=0.3)
for x0, x1, z0, z1 in ((X0, -WX1, ZA, ZB), (WX1, X1, ZA, 239.2), (WX1, 11.6, 239.2, ZB)):
    beams(x0, x1, z0, z1, 7.2, 1.3)

# the front, inside the loggia: In on the left as you come, Out on the right, windows between
IN, OUT = (-3.0, -1.12), (1.12, 3.0)
FRONT = [(-15.0, -13.9), (-11.0, -9.6), (-6.9, -5.5), (5.5, 6.9), (9.6, 11.0), (13.9, 15.0)]
fr = [(a, b, 1.2, 4.4, True) for a, b in FRONT] + [(*IN, G, 3.35, True), (*OUT, G, 3.35, True)]
wall("stone", X0, 229.2, X1, 229.75, 0, 7.2, fr)
wall("limewash", X0, 229.75, X1, ZA, 0, 7.2, fr)
for a, b in FRONT:
    window(a, 229.2, b, ZA, 1.2, 4.4, None, 1, True)
    for s, x in ((-1, a), (1, b)):
        box("trim", x, 1.1, 229.14, x + s * 0.16, 3.7, 229.2)
    box("trim", a - 0.24, 1.0, 229.06, b + 0.24, 1.12, 229.2)
out_ = At(0, 0, 229.2, "s")
box("trim", X0, 0.04, 229.12, IN[0] - 0.4, 0.8, 229.2)
box("trim", OUT[1] + 0.4, 0.04, 229.12, X1, 0.8, 229.2)
box("trim", IN[1] + 0.4, 0.04, 229.12, OUT[0] - 0.4, 0.8, 229.2)
fret(out_, -15.1, -3.6, 0.24, 0.09, "fresco-red")
fret(out_, 3.6, 15.1, 0.24, 0.09, "fresco-red")
box("trim", X0, 4.95, 229.08, X1, 5.2, 229.2)
fret(out_, -15.0, 15.0, 5.3, 0.13, "fresco-ochre", 0.02)
# the doors' surrounds: a serpent up each jamb, a mouth for a lintel: you go in by its teeth
for (a, b), who in ((IN, "in"), (OUT, "out")):
    c = (a + b) / 2
    for s, x in ((-1, a), (1, b)):
        box("oldstone", x, 0.04, 228.98, x + s * 0.3, 2.45, 229.2)
        for k in range(9):
            box("jade" if k % 2 else "fresco-red", x + s * (0.05 + 0.09 * (k % 2)), 0.3 + k * 0.23, 228.95, x + s * (0.16 + 0.09 * (k % 2)), 0.5 + k * 0.23, 228.98)
    for k in range(9):
        g = math.pi * (k + 0.5) / 9
        q, y = c + math.cos(g) * 1.12, 2.4 + math.sin(g) * 1.12
        box("oldstone" if k % 2 else "stone", q - 0.19, y - 0.17, 228.98, q + 0.19, y + 0.17, 229.2)
    for k in range(6):                          # teeth
        q = c - 0.62 + k * 0.248
        y = 2.4 + math.sqrt(max(0.05, 1 - (abs(q - c) / 0.96) ** 2)) * 0.94
        box("statue", q - 0.05, y - (0.24 if k in (0, 5) else 0.15), 229.0, q + 0.05, y + 0.02, 229.12)
    for s in (-1, 1):                           # and eyes over it
        box("statue", c + s * 0.3, 3.6, 228.96, c + s * 0.62, 3.84, 229.2)
        box("jade", c + s * 0.4, 3.63, 228.94, c + s * 0.54, 3.81, 228.96)
        box("fresco-red", c + s * 0.24, 3.84, 228.94, c + s * 0.72, 3.92, 229.2)
    # the leaves, folded back against the wall: the Hall has not been shut since the hinges went
    for s, x in ((-1, a), (1, b)):
        for k in range(4):
            box("oak" if k % 2 else "timber", x + s * (0.36 + k * 0.22), 0.09, ZA + 0.02, x + s * (0.57 + k * 0.22), 2.9, ZA + 0.09)
        for y in (0.5, 1.5, 2.5):
            box("iron", x + s * 0.34, y, ZA + 0.09, x + s * 1.24, y + 0.07, ZA + 0.105)
            for k in range(4):
                box("brass", x + s * (0.44 + k * 0.22), y + 0.015, ZA + 0.105, x + s * (0.48 + k * 0.22), y + 0.055, ZA + 0.12)
# a hand painted over In pointing in; over Out the same hand, rubbed out and turned round
for c, s in (((IN[0] + IN[1]) / 2, 1), ((OUT[0] + OUT[1]) / 2, -1)):
    t = At(c, 0, ZA, "n")
    t.box("trim", -0.55, 0.55, 3.75, 4.35, 0, 0.05)
    t.box("wine", -0.2, 0.14, 3.94, 4.14, 0.05, 0.06)
    t.box("wine", -0.42 * s, -0.2 * s, 4.07, 4.13, 0.05, 0.06)
    t.box("linen", 0.14 * s, 0.26 * s, 3.92, 4.16, 0.05, 0.062)
for k, x in enumerate((-10.312, -2.062, 6.187, 14.437)):   # (the diorama's lanterns under the loggia, their light)
    anchor(f"lamp-hall-{k}", x, 5.6, 226.39)

# down from the portico: its platform stands a man's height over the loggia,
# and till now the way in was round by the street. A flight for In, a flight for Out
PY = 1.66
for s in (-1, 1):
    x0, x1 = sorted((s * 0.95, s * 3.17))
    for k in range(1, 9):
        y, a = PY - k * (PY - 0.04) / 9, 225.0 + (k - 1) * 0.28
        box("stone", x0, 0.0, a, x1, y - 0.05, a + 0.28)
        box("trim", x0, y - 0.05, a, x1, y, a + 0.3)
        box("oldstone", x0 + 0.5, y - 0.02, a, x1 - 0.5, y + 0.001, a + 0.301)
        for x in (x0 - 0.2, x1):
            box("stone", x, 0.0, a, x + 0.2, y + 0.55, a + 0.28)
            box("trim", x - 0.03, y + 0.55, a, x + 0.23, y + 0.65, a + 0.285)
    for x in (x0 - 0.1, x1 + 0.1):              # a small stone jaguar at the foot of each cheek, its head rubbed
        t = At(x, 0.04, 227.55, "n")
        t.box("stone", -0.17, 0.17, 0, 0.35, -0.3, 0.22)
        t.box("oldstone", -0.12, 0.12, 0.35, 0.7, -0.26, 0.12)
        t.box("oldstone", -0.13, 0.13, 0.62, 0.9, -0.02, 0.24)
        t.box("trim", -0.08, 0.08, 0.64, 0.74, 0.24, 0.29)
        for q in (-1, 1):
            t.box("oldstone", q * 0.07, q * 0.13, 0.9, 0.97, 0.02, 0.08)
            t.box("jade", q * 0.04, q * 0.09, 0.78, 0.83, 0.24, 0.25)
            t.box("oldstone", q * 0.03, q * 0.12, 0.35, 0.42, 0.1, 0.22)

# the piers, carved to a man's height, painted once to the top of his hand
PIERS = [233.3, 236.7, 240.1, 243.5]
for z in PIERS:
    for s in (-1, 1):
        x = s * 5.55
        box("stone", x - 0.52, 0, z - 0.52, x + 0.52, G + 0.2, z + 0.52)
        box("trim", x - 0.46, G + 0.2, z - 0.46, x + 0.46, G + 0.34, z + 0.46)
        rod("stone", x, G + 0.34, z, 6.5, 0.36)
        rod("fresco-red", x, G + 0.34, z, G + 1.35 + R.uniform(0, 0.25), 0.366)
        rod("fresco-ochre", x, G + 1.75, z, G + 1.86, 0.37)
        for k, y in enumerate((G + 2.1, G + 2.72, G + 3.34)):      # drums: what's left of a row of carved hands and eyes
            rod("oldstone", x, y, z, y + 0.46, 0.385)
            for f in "nsew":
                if R.random() < 0.2:
                    continue
                t = At(x, y, z, f).sub(0, 0.385)
                if k % 2:
                    t.box("fresco-blue", -0.13, 0.13, 0.12, 0.34, 0, 0.02)
                    t.box("statue", -0.08, 0.08, 0.17, 0.29, 0.02, 0.03)
                    t.box("dark", -0.03, 0.03, 0.19, 0.27, 0.03, 0.036)
                else:
                    t.box("oldstone", -0.07, 0.07, 0.08, 0.23, 0, 0.03)
                    for j in range(4):
                        t.box("oldstone", -0.07 + j * 0.037, -0.043 + j * 0.037, 0.23, 0.33 + (0.04 if j in (1, 2) else 0), 0, 0.03)
        for k, (r, y0, y1) in enumerate(((0.42, 6.5, 6.6), (0.5, 6.6, 6.8), (0.62, 6.8, 7.2))):
            box("trim" if k != 1 else "stone", x - r, y0, z - r, x + r, y1, z + r)
        rod("stone", x, F1, z, 13.2, 0.25)
        rod("trim", x, F1, z, F1 + 0.35, 0.32)
        rod("trim", x, 13.2, z, 13.35, 0.32)
        box("stone", x - 0.42, 13.35, z - 0.42, x + 0.42, 13.7, z + 0.42)
# the edge of the gallery: a carved band all round the nave
for s in (-1, 1):
    x = s * PX
    box("trim", x, 6.95, VOID[1], x - s * 0.1, 7.46, ZB)
    fret(At(x - s * 0.1, 0, 238.9, "w" if s > 0 else "e"), -6.7, 6.7, 7.02, 0.095, "fresco-red", 0.02)
box("trim", -PX, 6.95, VOID[1], PX, 7.46, VOID[1] + 0.1)
fret(At(0, 0, VOID[1] + 0.1, "n"), -4.9, 4.9, 7.02, 0.095, "fresco-red", 0.02)
box("stone", -WX0, 6.9, ZA, WX0, 7.2, VOID[1])
for s in (-1, 1):
    box("stone", s * PX, 6.9, VOID[1], s * WX0, 7.2, ZB)
    rail(s * (PX + 0.05), VOID[1], s * (PX + 0.05), ZB, F1)
rail(-PX, VOID[1] - 0.05, PX, VOID[1] - 0.05, F1)

# the walls between the nave and the side rooms
WD = (234.4, 235.6)                             # west: to the rolls
ED = (234.4, 235.6)                             # east: to the waiting room
PD = (240.3, 241.4)                             # east: to the petitions
CD = (241.2, 242.4)                             # above, west: the court
SD = (238.1, 239.2)                             # above, east: the passage to the stair
inner(-WX1, ZA, -WX0, ZB, G, 7.2, [WD])
inner(WX0, ZA, WX1, ZB, G, 7.2, [ED, PD])
inner(-WX1, ZA - 0.3, -WX0, ZB, F1, TOP, [CD], "fresco-blue")
inner(WX0, ZA - 0.3, WX1, ZB, F1, TOP, [SD], "fresco-blue")
# upstairs, between the window room and the rooms behind it
CW, AW = (-12.0, -10.9), (10.9, 12.0)
inner(X0, ZA - 0.3, -WX1, ZA, F1, TOP, [CW], "fresco-blue")
inner(WX1, ZA - 0.3, X1, ZA, F1, TOP, [AW], "fresco-blue")
# the east side's floors and walls
floor(M, [(WX1, ZA, X1, 239.2), (WX1, 239.2, 11.6, ZB)], [], thick=0.3)
beams(WX1, X1, ZA, 238.9, 3.525, 1.3)
beams(WX1, 11.6, 239.2, ZB, 3.525, 1.3)
UPD, DND = (13.62, 15.2), (12.0, 13.4)
wall("limewash", WX1, 238.9, 11.9, 239.2, G, 3.525, [(8.3, 10.7, 1.1, 2.3)])
box("limewash", 11.9, G, 238.9, 12.0, 3.525, 239.4)
box("limewash", DND[1], V, 238.9, UPD[0], 3.525, 239.4)
box("limewash", UPD[1], G, 238.9, X1, 3.525, 239.4)
for a, b in (UPD, DND):
    box("timber", a - 0.09, G, 238.84, a, 2.75, 238.9)
    box("timber", b, G, 238.84, b + 0.08, 2.75, 238.9)
    wall("limewash", a, 238.9, b, 239.4, 2.4, 3.525, [(a, b, 2.4, 2.75)])
    box("oak", a - 0.14, 2.75, 238.82, b + 0.13, 2.87, 238.9)
inner(WX1, 238.9, X1, 239.2, M, 7.2, [(8.0, 9.1)], "green")
TD = (244.6, 245.7)                             # the tea room's door, on the half landing
inner(11.6, 239.2, 11.9, ZB, G, 3.525, [], "fresco-red")
inner(11.6, 239.2, 11.9, ZB, M, 7.2, [TD], "green")
SR = (9.0, 10.1)                                # the steward's room
WR = (8.2, 9.3)                                 # the wax room
inner(WX1, 237.6, X1, 237.9, F1, E1, [SR], "fresco-blue")
inner(WX1, 239.4, 11.6, 239.7, F1, E1, [WR], "fresco-red")
inner(11.6, 239.4, 11.9, ZB, F1, E1, [], "fresco-red")
box("limewash", WX1, E1, ZA, X1, E1 + 0.3, ZB)
beams(WX1, X1, ZA, 237.6, E1, 1.3)
beams(WX1, 11.6, 239.7, ZB, E1, 1.3)
beams(WX1, X1, 237.9, 239.4, E1, 1.4)
beams(11.9, X1, 239.4, ZB, E1, 1.3, "x")
# the outer walls lined
lining("x", ZB, -1, X0, -WX1, G, 7.2, None)
lining("z", X0, 1, ZA, ZB, G, 7.2, None)
lining("z", X1, -1, ZA, 238.9, G, 3.525)
lining("x", ZB, -1, WX1, 11.6, G, 3.525)
lining("z", X1, -1, 239.4, ZB, G, E1, "fresco-red")
lining("x", ZB, -1, 11.9, X1, G, E1, "fresco-red")
lining("z", X1, -1, ZA, 238.9, M, 7.2, "green")
lining("x", ZB, -1, WX1, 11.6, M, 7.2, "green")
lining("z", X1, -1, ZA, 237.6, F1, E1, "fresco-blue")
lining("x", ZB, -1, WX1, 11.6, F1, E1, "fresco-red")
lining("z", X1, -1, ZU, 229.95, F1, TOP, "fresco-blue")
lining("z", X0, 1, ZU, 229.95, F1, TOP, "fresco-blue")
lining("z", X0, 1, ZA, ZB, F1, TOP, "wine")
lining("x", ZB, -1, X0, -WX1, F1, TOP, "wine")
wh = [(c - 0.8, c + 0.8, 8.3, 11.3, True) for c in WINS]
wall("limewash", X0, ZU, X1, ZU + 0.04, F1, TOP, wh)
for c in WINS:                                  # (their openings cut through by tower-city.mjs, sill and all)
    window(c - 0.8, 225.62, c + 0.8, ZU, 8.3, 11.3, None, 1, True)
for a, b in [(X0, WINS[0] - 0.95)] + [(p + 0.95, q - 0.95) for p, q in zip(WINS, WINS[1:])] + [(WINS[-1] + 0.95, X1)]:
    if b - a > 0.1:
        box("fresco-blue", a, F1 + 0.16, ZU + 0.04, b, F1 + 1.05, ZU + 0.05)
box("timber", X0, F1, ZU + 0.04, X1, F1 + 0.16, ZU + 0.07)

# the stair: up to the half landing, back over the way down
box("stone", 11.9, V - 0.1, 239.4, X1, V, ZB)
stair(13.55, X1 - 0.03, 239.4, 1, G, N1, RISE)
for k in range(1, N1):                          # down to the vault
    y = G - k * DN
    a = 239.4 + (k - 1) * 0.28
    box("trim", 11.93, y - 0.06, a, 13.45, y, a + 0.305)
    box("stone", 11.93, y - DN - 0.2, a, 13.45, y - 0.06, a + 0.28)
box("stone", 11.93, V - 0.05, 244.44, X1, V, ZB)
box("stone", 11.9, M - 0.3, 244.44, X1, M - 0.03, ZB)
flags(11.9, 244.44, X1, ZB - 0.02, G=M)
stair(11.93, 13.45, 244.44, -1, M, N1, RISE)
wall("bands", 13.45, 239.4, 13.55, 244.44, V, G + 0.95)      # the wall between the flights
for k in range(1, N1):
    y = G + k * RISE
    a = 239.4 + (k - 1) * 0.28
    box("bands", 13.45, G + 0.95 - 0.2, a, 13.55, y + 0.86, a + 0.28)
    box("oak", 13.42, y + 0.86, a, 13.58, y + 0.95, a + 0.285)
banister(13.5, 244.44, -1, M, N1, RISE)
rail(13.6, 239.4, X1, 239.4, F1)
box("bands", X1 - 0.04, V, 239.4, X1, G, ZB)
box("bands", 11.9, V, ZB - 0.04, X1, G, ZB)
box("bands", 13.55, V, 244.3, X1, G - 0.05, 244.44)
lantern(12.7, M - 0.3, 245.1, -1.0)
lantern(14.4, E1, 243.0, M + 2.5)

# ---- the nave's ceiling: the sky, coffered; the stars gilt, set for some other night
box("blue", -WX0, TOP - 0.06, 230.0, WX0, TOP, ZB)
for k in range(9):
    z = 230.0 + k * (ZB - 230.0) / 8
    box("timber", -WX0, TOP - 0.5, z - 0.12, WX0, TOP - 0.06, z + 0.12)
for k in range(9):
    x = -WX0 + k * 2 * WX0 / 8
    box("timber", x - 0.1, TOP - 0.44, 230.0, x + 0.1, TOP - 0.06, ZB)
for i in range(8):
    for j in range(8):
        cx, cz = -WX0 + (i + 0.5) * WX0 / 4, 230.0 + (j + 0.5) * (ZB - 230.0) / 8
        for _ in range(pick(2, 3, 4)):
            a, b, r = R.uniform(-0.55, 0.55), R.uniform(-0.65, 0.65), pick(0.03, 0.045, 0.07)
            box("gold", cx + a - r, TOP - 0.075, cz + b - r * 0.4, cx + a + r, TOP - 0.06, cz + b + r * 0.4)
            box("gold", cx + a - r * 0.4, TOP - 0.075, cz + b - r, cx + a + r * 0.4, TOP - 0.06, cz + b + r)
for x0, x1 in ((X0, -WX1),):                    # the court's: plain, dark
    box("boards", x0, TOP - 0.06, ZA, x1, TOP, ZB)
    beams(x0, x1, ZA, ZB, TOP - 0.06, 1.5, "x", 0.3, 0.22)
for x0, x1 in ((X0, -WX0), (WX0, X1)):
    box("boards", x0, TOP - 0.06, ZU, x1, TOP, 229.95)
box("boards", -WX0, TOP - 0.06, ZU, WX0, TOP, 230.0)
beams(X0, X1, ZU, 229.95, TOP - 0.06, 1.7, "z", 0.24, 0.2)


# ==== the nave ========================================================
# the floor: borders within borders, and across them the two ways everyone has walked: in, and out
for m, a, w in (("trim", 4.9, 0.15), ("fresco-red", 4.75, 0.3), ("trim", 4.45, 0.07), ("dark", 4.38, 0.08), ("oldstone", 3.9, 0.12)):
    q0, q1 = 232.4 + (4.9 - a), 242.9 - (4.9 - a)
    for s_ in (-1, 1):
        box(m, s_ * (a - w), G, q0, s_ * a, G + 0.004, q1)
    box(m, -a + w, G, q0, a - w, G + 0.004, q0 + w)
    box(m, -a + w, G, q1 - w, a - w, G + 0.004, q1)
for k in range(26):
    z = 232.8 + k * 0.385
    for s in (-1, 1):
        box("fresco-ochre" if k % 2 else "jade", s * 4.52, G + 0.004, z, s * 4.7, G + 0.007, z + 0.2)
for s, m in ((-1, "trim"), (1, "trim")):
    for k in range(34):
        z = 230.4 + k * 0.3
        w = R.uniform(0.3, 0.42)
        q = s * 2.06 * max(0.0, 1 - max(0, (z - 232.5)) / 8)
        box(m, q - w, G + 0.006, z, q + w, G + 0.009, z + 0.3)
# benches: for families of standing the front, with cushions; the rest behind
PEWS = [(238.3, "wine", 4), (237.0, "green", 4), (235.7, None, 0), (234.4, None, 0)]
for z, cu, pl in PEWS:
    for s in (-1, 1):
        pew(s * 2.95, G, z, "n", 2.9, cu, pl)
for x, z, m in ((-3.9, 238.3, "blue"), (2.3, 238.3, "ochre"), (-2.2, 237.0, "wine")):    # one's own cushion, left to keep the place
    box(m, x - 0.2, G + 0.53, z - 0.16, x + 0.2, G + 0.6, z + 0.18)
box("linen", 3.6, G + 0.47, 234.3, 3.95, G + 0.51, 234.55)                             # a loaf in a cloth, the back bench
loaf(3.78, G + 0.51, 234.42, 0.12)
# the lectern, and the roll on it: a book as long as a child
t = At(0, G, 241.75, "n")
t.box("stone", -0.62, 0.62, 0, 0.14, -0.55, 0.45)
t.box("trim", -0.5, 0.5, 0.14, 0.24, -0.42, 0.3)
t.box("timber", -0.13, 0.13, 0.24, 1.02, -0.13, 0.13)
for s in (-1, 1):
    t.box("oak", s * 0.13, s * 0.2, 0.24, 0.5, -0.07, 0.07)
    t.box("oak", s * 0.13, s * 0.34, 0.24, 0.32, -0.07, 0.07)
for k in range(6):
    t.box("oak", -0.56, 0.56, 1.0, 1.06 + (5 - k) * 0.03, -0.3 + k * 0.1, -0.2 + k * 0.1)
for s in (-1, 1):
    for k in range(5):
        t.box("wax", s * 0.012, s * (0.5 - 0.012 * (k % 2)), 1.19 - k * 0.03, 1.27 - k * 0.03, -0.22 + k * 0.09, -0.13 + k * 0.09)
        t.box("dark", s * 0.07, s * 0.4, 1.27 - k * 0.03, 1.274 - k * 0.03, -0.2 + k * 0.09, -0.185 + k * 0.09)
        t.box("dark", s * 0.07, s * 0.34, 1.27 - k * 0.03, 1.274 - k * 0.03, -0.165 + k * 0.09, -0.15 + k * 0.09)
t.box("cloth", -0.02, 0.01, 0.9, 1.2, 0.3, 0.31)
for s in (-1, 1):                               # its two candles
    x, z = t.p(s * 0.72, -0.1)
    lampstand(x, G, z, s < 0, 1.42)
# the steward's desk, side on to the dais, everything on it square but one thing
t = desk(-3.05, G, 241.15, "s", 1.9, False)
for a, k in ((-0.72, 7), (-0.44, 4)):
    x, z = t.p(a, 0.02)
    paper(x, G + 0.78, z, k)
x, z = t.p(0.06, 0.06)
written(x, G + 0.78, z, 0.13, 0.17, 7)                                                 # the warrant, written fair, not sealed
x, z = t.p(0.42, 0.08)
rod("pewter", x, G + 0.78, z, G + 0.81, 0.06)
rod("cloth", x, G + 0.81, z, G + 0.835, 0.045)                                         # wax gone cold in its dish
candle(*[v for v in (t.p(0.68, -0.12)[0], G + 0.78, t.p(0.68, -0.12)[1])], True)
chair(-3.05, G, 241.85, "s", "wine")
chair(-3.05, G, 239.85, "n")
# the dais, the chair under its sheet, and what is kept lit for it
for k in range(3):
    box("stone" if k % 2 else "trim", -4.3 + k * 0.32, G, 243.0 + k * 0.34, 4.3 - k * 0.32, G + (k + 1) * 0.15, ZB)
DY = G + 0.45
rug(-1.3, 243.75, 1.3, 245.5, DY, "wine", "gold", "purple")
DY2 = DY + 0.03
t = At(0, DY, 244.95, "s")
t.box("oldstone", -0.85, 0.85, 0, 0.3, -0.75, 0.75)
t.box("oldstone", -0.72, 0.72, 0.3, 0.62, -0.62, 0.45)
t.box("oldstone", -0.78, 0.78, 0.62, 2.5, -0.78, -0.5)
for k in range(5):
    t.box("oldstone", -0.78 + k * 0.14, 0.78 - k * 0.14, 2.5 + k * 0.14, 2.64 + k * 0.14, -0.78, -0.52)
for s in (-1, 1):
    t.box("oldstone", s * 0.55, s * 0.8, 0.62, 1.02, -0.55, 0.4)
    t.box("jade", s * 0.6, s * 0.74, 0.1, 0.26, 0.75, 0.77)
# (the sheet: over the back, down the seat, puddled on the step; the shape of nobody)
t.box("linen", -0.83, 0.83, 1.5, 2.66, -0.83, -0.47)
t.box("linen", -0.6, 0.6, 2.66, 3.24, -0.82, -0.49)
t.box("linen", -0.84, 0.84, 1.0, 1.5, -0.6, -0.42)
t.box("linen", -0.84, 0.84, 1.02, 1.1, -0.45, 0.44)
t.box("linen", -0.56, 0.56, 0.64, 0.7, -0.45, 0.48)
for k in range(12):
    a = -0.84 + k * 0.14
    o = 0.02 if k % 2 else -0.01
    lo = R.uniform(0.02, 0.2)
    t.box("linen", a, a + 0.14, lo, 1.06 if abs(a + 0.07) > 0.55 else 0.68, 0.44 + o, 0.5 + o)
    for s in (-1, 1):
        d = -0.8 + k * 0.105
        t.box("linen", s * (0.8 + o), s * (0.86 + o), lo + 0.1, 1.08 if d > -0.5 else 2.6, d, d + 0.105)
t.box("linen", -0.5, 0.35, 0, 0.03, 0.75, 1.0)
for s in (-1, 1):
    x, z = t.p(s * 1.15, 0.5)
    rod("gold", x, DY, z, DY + 0.05, 0.13)
    rod("gold", x, DY + 0.05, z, DY + 1.1, 0.03)
    rod("gold", x, DY + 1.1, z, DY + 1.13, 0.1)
    candle(x, DY + 1.13, z, s > 0, stick=False, h=0.16)
box("wine", -1.6, 5.1, 244.0, 1.6, 5.2, ZB)                                            # the canopy
box("gold", -1.66, 5.02, 243.94, 1.66, 5.1, ZB)
for k in range(13):
    x = -1.6 + k * 0.267
    box("wine", x - 0.12, 4.62 - (0.09 if k % 2 else 0), 243.96, x + 0.12, 5.02, 243.99)
    box("gold", x - 0.02, 4.5 - (0.09 if k % 2 else 0), 243.96, x + 0.02, 4.62, 243.99)
for s in (-1, 1):
    for k in range(4):
        box("wine", s * (1.24 + k * 0.1), DY + 0.05, 245.4 - (0.06 if k % 2 else 0), s * (1.34 + k * 0.1), 5.02, 245.74)
    box("iron", s * 1.6 - 0.012, 5.2, 244.05, s * 1.6 + 0.012, 8.4, 244.08)
for x in (-1.9, 1.9):                           # a rope before the step
    rod("brass", x, G + 0.15, 243.2, G + 1.05, 0.03)
    rod("brass", x, G + 1.05, 243.2, G + 1.14, 0.055)
for k in range(10):
    x = -1.9 + k * 0.38
    y = G + 0.98 - 0.22 * (1 - ((k - 4.5) / 4.5) ** 2)
    box("wine", x, y, 243.18, x + 0.38, y + 0.045, 243.22)
scribe(-3.55, DY, 244.9, "s", 1.0)
scribe(3.55, DY, 244.9, "s", 1.0, True)
bowl_of_fire(-4.55, G, 242.2, 0.95)
bowl_of_fire(4.55, G, 242.2, 0.95)
# the great wall over the chair: the Court going up. Nine steps of people, each
# smaller and with less of a face, and at the top the seal, which somebody has kept gilt
t = At(0, 0, ZB, "s")
t.box("limewash", -PX, PX, 5.4, 13.9, 0, 0.03)
t.box("fresco-blue", -5.0, 5.0, 5.6, 13.7, 0.03, 0.04)
for k in range(9):
    w, y = 4.8 - k * 0.45, 5.6 + k * 0.72
    t.box("fresco-ochre", -w, w, y, y + 0.16, 0.04, 0.055)
    t.box("fresco-red", -w, w, y + 0.12, y + 0.16, 0.055, 0.06)
    n = 15 - k
    for i in range(n):
        a = -w + 0.3 + i * (2 * w - 0.6) / max(1, n - 1)
        if 0.86 + k * 0.004 < R.random():
            continue                            # a patch gone, plaster showing
        h = 0.5 - k * 0.02
        m = pick("fresco-red", "statue", "jade", "fresco-ochre", "statue")
        t.box(m, a - 0.09, a + 0.09, y + 0.16, y + 0.16 + h * 0.62, 0.04, 0.052)
        t.box(m, a - 0.12, a + 0.12, y + 0.16, y + 0.16 + h * 0.2, 0.04, 0.05)
        t.box("fresco-red" if k < 6 else "statue", a - 0.05, a + 0.05, y + 0.16 + h * 0.64, y + 0.16 + h * 0.9, 0.04, 0.054)
        if k < 4:
            t.box("dark", a + 0.01, a + 0.03, y + 0.16 + h * 0.76, y + 0.16 + h * 0.8, 0.054, 0.056)
        if k < 7:
            t.box(pick("jade", "gold", "fresco-blue"), a - 0.06, a + 0.07, y + 0.16 + h * 0.9, y + 0.16 + h * 1.05, 0.04, 0.056)
        if k == 0 or R.random() < 0.3:
            t.box("statue", a + 0.09, a + 0.17, y + 0.16 + h * 0.4, y + 0.16 + h * 0.5, 0.04, 0.052)     # a hand out to the next
for r0, m, o in ((0.85, "gold", 0.07), (0.7, "wine", 0.08), (0.6, "gold", 0.09)):
    for k in range(9):
        q = -r0 + (k + 0.5) * r0 * 2 / 9
        w = math.sqrt(max(0, r0 * r0 - q * q))
        t.box(m, -w, w, 12.75 + q - r0 / 9, 12.75 + q + r0 / 9, 0.04, o)
t.box("wine", -0.2, 0.2, 12.45, 13.05, 0.09, 0.1)                                      # a face on it, side on, and no features
t.box("wine", -0.3, -0.18, 12.68, 12.84, 0.09, 0.1)
for a in range(5):
    t.box("wine", -0.2 + a * 0.09, -0.15 + a * 0.09, 13.05, 13.16 + 0.05 * (a % 2), 0.09, 0.1)
hung_fire(*GREAT["rolls"], 7.2, caged=True)
hung_fire(*GREAT["court"], TOP - 0.3, caged=True)

# banners from the gallery: the guilds', their devices; one taken in, its pole left
DEV = ["scales", "anvil", "hand", "boat", "wheel", None, "loaf", "shears"]
for i, z in enumerate((235.0, 238.4, 241.8)):
    for s in (-1, 1):
        k = i * 2 + (s > 0)
        x = s * (PX - 0.14)
        t = At(x, 0, z, "w" if s > 0 else "e")
        t.box("iron", -0.62, 0.62, 7.0, 7.04, 0, 0.03)
        if DEV[k] is None:
            continue
        m, c = [("green", "ochre"), ("wine", "linen"), ("blue", "linen"), ("ochre", "wine"), ("blue", "gold"), ("", ""), ("linen", "wine"), ("purple", "linen")][k]
        t.box(m, -0.5, 0.5, 4.7, 7.02, 0.004, 0.018)
        for q in range(5):
            t.box(m, -0.5 + q * 0.2, -0.32 + q * 0.2, 4.4 + 0.1 * (q % 2), 4.7, 0.004, 0.018)
        t.box(c, -0.5, 0.5, 4.78, 4.86, 0.018, 0.022)
        t.box(c, -0.5, 0.5, 6.7, 6.78, 0.018, 0.022)
        d = {"scales": [(-0.02, 0.02, 5.3, 6.4), (-0.3, 0.3, 6.2, 6.26), (-0.36, -0.2, 5.7, 5.76), (0.2, 0.36, 5.7, 5.76), (-0.29, -0.27, 5.76, 6.2), (0.27, 0.29, 5.76, 6.2), (-0.14, 0.14, 5.24, 5.3)],
             "anvil": [(-0.3, 0.3, 5.9, 6.1), (-0.42, -0.3, 5.96, 6.06), (-0.12, 0.12, 5.6, 5.9), (-0.22, 0.22, 5.48, 5.6)],
             "hand": [(-0.13, 0.13, 5.4, 5.75), (-0.13, -0.075, 5.75, 6.05), (-0.06, -0.005, 5.75, 6.15), (0.01, 0.065, 5.75, 6.12), (0.08, 0.13, 5.75, 6.0), (0.13, 0.22, 5.5, 5.62)],
             "boat": [(-0.34, 0.34, 5.5, 5.62), (-0.26, 0.26, 5.4, 5.5), (-0.015, 0.015, 5.62, 6.4), (0.03, 0.26, 5.75, 6.25)],
             "wheel": [(-0.3, 0.3, 5.72, 5.78), (-0.03, 0.03, 5.45, 6.05), (-0.3, -0.24, 5.6, 5.9), (0.24, 0.3, 5.6, 5.9), (-0.2, 0.2, 5.45, 5.5), (-0.2, 0.2, 6.0, 6.05)],
             "loaf": [(-0.3, 0.3, 5.5, 5.72), (-0.22, 0.22, 5.72, 5.86)],
             "shears": [(-0.03, 0.03, 5.3, 6.3), (-0.2, 0.2, 5.3, 5.42)]}[DEV[k]]
        for a0, a1, y0, y1 in d:
            t.box(c, a0, a1, y0, y1, 0.018, 0.024)
wheel(0, TOP - 0.5, 235.6, 5.7, 1.15, 10)
wheel(0, TOP - 0.5, 240.6, 6.5, 0.95, 8)
hung_fire(*GREAT["nave"], 5.72)
hung_fire(*GREAT["nave-n"], 6.52)
# by the In door: the notices, forty deep; by the Out door a stand for sticks, and a bowl for whatever people feel they should leave
t = At(-WX0, 0, 232.2, "e")
t.box("timber", -0.95, 0.95, 0.95, 2.25, 0.03, 0.08)
t.box("oak", -1.0, 1.0, 2.25, 2.33, 0.03, 0.14)
for k in range(46):
    a, y = R.uniform(-0.82, 0.82), R.uniform(1.05, 2.05)
    w, h = R.uniform(0.07, 0.13), R.uniform(0.09, 0.17)
    d = 0.08 + k * 0.0012
    t.box(pick("wax", "linen", "straw", "wax", "limewash"), a - w, a + w, y - h / 2, y + h, d, d + 0.002)
    for j in range(3):
        t.box("dark", a - w * 0.7, a + w * pick(0.3, 0.6), y + h * 0.6 - j * h * 0.35, y + h * 0.65 - j * h * 0.35, d + 0.002, d + 0.003)
    if k % 7 == 0:
        t.box("cloth", a - 0.02, a + 0.02, y - h * 0.4, y - h * 0.4 + 0.04, d, d + 0.008)
anchor("hall-notices", -6.4, G, 232.2, YAW["w"])
t = At(WX0, G, 231.9, "w")
t.box("timber", -0.3, 0.3, 0, 0.55, 0.04, 0.34)
for k in range(5):
    t.box(pick("oak", "timber"), -0.2 + k * 0.1, -0.175 + k * 0.1, 0.2, R.uniform(0.95, 1.2), 0.16, 0.185)
rod("oldstone", 4.75, G, 231.0, G + 0.75, 0.2)
rod("oldstone", 4.75, G + 0.75, 231.0, G + 0.86, 0.3)
rod("dark", 4.75, G + 0.86, 231.0, G + 0.862, 0.24)
for k in range(14):
    a, b = R.uniform(-0.17, 0.17), R.uniform(-0.17, 0.17)
    box(pick("copper", "brass", "straw", "jade", "bread"), 4.75 + a - 0.025, G + 0.86, 231.0 + b - 0.025, 4.75 + a + 0.025, G + 0.87 + 0.01 * (k % 3), 231.0 + b + 0.025)
# round the walls under the galleries: stone faces of old stewards, worn to thumbs, each on its shelf
for s in (-1, 1):
    for z in (237.4, 239.2, 243.2, 244.8) if s < 0 else (237.4, 239.0, 243.2, 244.8):
        t = At(s * WX0, G, z, "e" if s < 0 else "w")
        t.box("trim", -0.24, 0.24, 1.35, 1.43, 0.02, 0.3)
        t.box("stone", -0.14, 0.14, 1.2, 1.35, 0.02, 0.2)
        t.box("statue", -0.17, 0.17, 1.43, 1.55, 0.05, 0.25)
        t.box("statue", -0.06, 0.06, 1.55, 1.62, 0.1, 0.2)
        t.box("statue", -0.1, 0.1, 1.62, 1.88, 0.06, 0.24)
        t.box("statue", -0.02, 0.02, 1.7, 1.78, 0.24, 0.27)
        if R.random() < 0.5:
            t.box("statue", -0.12, 0.12, 1.84, 1.92, 0.05, 0.22)
for x in (-6.1, 6.1):
    lantern(x, 6.9, 239.0, 2.7)

# the walls between: names. Before the roll was a book it was the plaster, and
# nobody has cared to paint it out: columns of them, the oldest highest and faintest
def names(t, a0, a1, y0, y1, gaps=()):
    a = a0
    while a + 0.62 <= a1:
        if not any(g0 < a + 0.62 and a < g1 for g0, g1 in gaps):
            y = y1 - R.uniform(0, 0.3)
            m = "fresco-red" if R.random() < 0.25 else "dark"
            while y > y0:
                if R.random() < 0.93:
                    w = R.uniform(0.18, 0.34)
                    t.box(m, a, a + w, y, y + 0.03, 0, 0.004)
                    t.box(m, a + w + 0.05, a + w + 0.05 + R.uniform(0.1, 0.24), y, y + 0.03, 0, 0.004)
                y -= 0.13
        a += 0.74


for s in (-1, 1):
    t = At(s * WX0, 0, 239.0, "e" if s < 0 else "w")
    f = 1 if s < 0 else -1                      # (which way along the wall is north)
    q = lambda z0, z1: tuple(sorted((-f * (z0 - 239.0), -f * (z1 - 239.0))))
    if abs(t.p(1, 0)[1] - (239.0 - f)) > 0.01:
        q = lambda z0, z1: tuple(sorted((f * (z0 - 239.0), f * (z1 - 239.0))))
    gaps = [q(*WD), q(231.1, 233.3)] if s < 0 else [q(*ED), q(*PD)]
    names(t, -6.6, 6.6, 2.55, 6.6, gaps)

# ==== the rolls (west) ================================================
RX = -WX1
for y0, y1 in ((G + 0.1, 3.4), (M + 0.1, 6.85)):
    t = At(X0 + 0.03, 0, 239.0, "e")
    a = -6.7
    while a < 6.6:
        pigeons(t, a, a + 2.15, y0, y1)
        t.box("timber", a - 0.07, a, y0 - 0.1, y1 + 0.1, 0, 0.42)
        t.box("wax", a + 0.9, a + 1.25, y1 + 0.03, y1 + 0.15, 0.36, 0.366)
        number(t.sub(0, 0.366), a + 1.07, y1 + 0.05, R.randrange(1, 20), "dark", 0.016)
        a += 2.24
    t.box("timber", -6.8, 6.75, y1 + 0.0, y1 + 0.2, 0, 0.36)
    t = At(-11.4, 0, ZB - 0.03, "s")
    a = -3.4
    while a < 3.3:
        pigeons(t, a, a + 2.15, y0, y1)
        t.box("timber", a - 0.07, a, y0 - 0.1, y1 + 0.1, 0, 0.42)
        number(t.sub(0, 0.366), a + 1.07, y1 + 0.05, R.randrange(1, 20), "ochre", 0.016)
        a += 2.24
    t.box("timber", -3.45, 3.35, y1, y1 + 0.2, 0, 0.36)
# the gallery round two sides, iron and boards, and the stair to it along the front wall
GW = -13.75
floor(M, [(X0, 231.7, GW, ZB), (GW, 244.3, RX, ZB)], [], thick=0.12)
for z in (232.0, 235.4, 238.8, 242.2, 244.4):
    rod("iron", GW + 0.06, G, z, M - 0.12, 0.045)
    rod("brass", GW + 0.06, 3.3, z, M - 0.12, 0.08)
for x in (-11.4, -9.2):
    rod("iron", x, G, 244.36, M - 0.12, 0.045)
    rod("brass", x, 3.3, 244.36, M - 0.12, 0.08)
rail(GW, 231.75, GW, 244.3, M, m="iron")
rail(GW, 244.3, RX, 244.3, M, m="iron")
sz0, sz1 = ZA + 0.05, 231.55
for k in range(1, N1):                          # up from beside the door, west
    y = G + k * RISE
    a, b = -8.7 - (k - 1) * 0.28, -8.7 - k * 0.28
    box("oak", a + 0.03, y - 0.045, sz0, b, y, sz1)
    box("timber", a, y - RISE - 0.1, sz0, b, y - 0.045, sz1)
    box("oak", a, y + 0.84, sz1 - 0.05, b, y + 0.94, sz1 + 0.03)
    for q in (a - 0.07, a - 0.21):
        box("timber", q - 0.016, y, sz1 - 0.03, q + 0.016, y + 0.84, sz1)
floor(M, [(X0, ZA, -8.7 - 18 * 0.28, 231.7)], [], thick=0.12)
rail(-13.7, 231.72, -13.7, 231.76, M)
# stacks standing in the room, a lane between each
for z in (242.2, 239.7, 237.2):
    for f in "sn":
        t = At(-11.85, 0, z, f)
        pigeons(t, -1.35, 1.35, G + 0.1, 2.75, 0.34)
    box("timber", -13.24, G, z - 0.36, -13.16, 2.9, z + 0.36)
    box("timber", -10.54, G, z - 0.36, -10.46, 2.9, z + 0.36)
    box("oak", -13.28, 2.86, z - 0.4, -10.42, 2.94, z + 0.4)
    e = At(-10.46, 0, z, "e")
    e.box("wax", -0.14, 0.14, 1.75, 1.95, 0, 0.01)
    number(e, 0, 1.78, int(z * 7) % 19 + 1, "dark", 0.022, 0.014)
    for k in range(5):
        paper(R.uniform(-13, -10.7), 2.94, z + R.uniform(-0.15, 0.15), pick(3, 6, 12))
box("oak", -13.6, G, 240.72, -13.52, 3.7, 240.82)                                      # a ladder on its rail
box("oak", -13.6, G, 241.22, -13.52, 3.7, 241.32)
for k in range(10):
    box("oak", -13.58, 0.4 + k * 0.33, 240.8, -13.54, 0.44 + k * 0.33, 241.24)
# three desks by the lamps: Aumery's (nothing on it out of line), Ane's, and one for whoever is next
desk(-8.6, G, 238.1, "e", 1.4)
desk(-8.6, G, 240.2, "e", 1.4)
desk(-8.6, G, 242.3, "e", 1.4)
for z in (238.1, 240.2, 242.3):
    stool(-9.25, G, z, 0.52, 0.17)
candle(-8.55, G + 0.78, 238.7, True)
candle(-8.55, G + 0.78, 240.8)
box("clay", -8.42, G + 0.78, 239.66, -8.3, G + 0.9, 239.78)                            # a flower in a cup, on Ane's
box("leaf", -8.37, G + 0.9, 239.71, -8.35, G + 1.02, 239.73)
box("ochre", -8.4, G + 1.02, 239.68, -8.32, G + 1.08, 239.76)
for k in range(3):
    paper(-8.6, G + 0.8 + k * 0.05, 242.3, 12)
# the reading wheel: eight books open at once, turned by a treadle
wy, WHX = G + 1.15, -9.9
for s in (-1, 1):
    box("timber", WHX + s * 0.42 - 0.04, G, 233.6 - 0.45, WHX + s * 0.42 + 0.04, G + 0.1, 233.6 + 0.45)
    box("timber", WHX + s * 0.42 - 0.04, G, 233.6 - 0.07, WHX + s * 0.42 + 0.04, wy + 0.1, 233.6 + 0.07)
    for k in range(24):
        a = 2 * math.pi * k / 24
        y, z = wy + math.sin(a) * 0.78, 233.6 + math.cos(a) * 0.78
        box("oak", WHX + s * 0.36 - 0.03, y - 0.1, z - 0.1, WHX + s * 0.36 + 0.03, y + 0.1, z + 0.1)
    for k in range(4):
        a = math.pi * k / 4
        for q in range(-7, 8):
            y, z = wy + math.sin(a) * q * 0.1, 233.6 + math.cos(a) * q * 0.1
            box("timber", WHX + s * 0.36 - 0.02, y - 0.05, z - 0.05, WHX + s * 0.36 + 0.02, y + 0.05, z + 0.05)
rod("iron", WHX, wy - 0.03, 233.6, wy + 0.03, 0.04)
box("iron", WHX - 0.48, wy - 0.03, 233.57, WHX + 0.48, wy + 0.03, 233.63)
for k in range(8):
    a = 2 * math.pi * (k + 0.5) / 8
    y, z = wy + math.sin(a) * 0.72, 233.6 + math.cos(a) * 0.72
    box("oak", WHX - 0.33, y - 0.03, z - 0.15, WHX + 0.33, y, z + 0.15)
    box(pick("wine", "leather", "green"), WHX - 0.2, y, z - 0.12, WHX + 0.2, y + 0.012, z + 0.12)
    box("wax", WHX - 0.18, y + 0.012, z - 0.11, WHX + 0.18, y + 0.04, z + 0.11)
    for j in range(4):
        box("dark", WHX - 0.15, y + 0.04, z - 0.08 + j * 0.045, WHX + 0.14, y + 0.044, z - 0.07 + j * 0.045)
lantern(-9.6, 7.0, 236.0, 2.6)
lantern(-9.6, 7.0, 243.6, 2.6)
lantern(-14.3, 7.0, 239.0, M + 2.1)
# what is on the floor: rolls in baskets, a stack fallen, a cat's cushion with the cat
for x, z in ((-7.75, 236.8), (-7.75, 243.6), (-11.0, 243.6)):
    rod("straw", x, G, z, G + 0.42, 0.22)
    rod("oak", x, G + 0.4, z, G + 0.45, 0.235)
    for k in range(6):
        a, b = R.uniform(-0.12, 0.12), R.uniform(-0.12, 0.12)
        box(pick("linen", "wax"), x + a - 0.03, G + 0.3, z + b - 0.03, x + a + 0.03, G + R.uniform(0.65, 0.85), z + b + 0.03)
for k in range(9):
    book(-13.0 + (k % 3) * 0.05, G + (k % 5) * 0.046, 235.7 + (k // 5) * 0.32)
box("cloth", -7.95, G, 244.6, -7.45, G + 0.08, 245.2)
box("ochre", -7.86, G + 0.08, 244.72, -7.56, G + 0.2, 245.08)
box("ochre", -7.8, G + 0.1, 244.66, -7.62, G + 0.22, 244.82)
for x in (-7.79, -7.67):
    box("ochre", x, G + 0.22, 244.68, x + 0.04, G + 0.26, 244.71)
box("linen", -7.9, G + 0.08, 244.8, -7.86, G + 0.13, 245.06)
# a wall by the door: nails, each with a loop of thread for a name struck out
t = At(-WX1, 0, 232.9, "w")
t.box("boards", -0.75, 0.75, 1.1, 2.0, 0.02, 0.05)
for k in range(48):
    a, y = -0.66 + (k % 12) * 0.12, 1.22 + (k // 12) * 0.19
    t.box("iron", a - 0.005, a + 0.005, y, y + 0.01, 0.05, 0.08)
    if R.random() < 0.62:
        t.box(pick("cloth", "cloth", "linen", "blue"), a - 0.012, a + 0.012, y - R.uniform(0.04, 0.11), y + 0.004, 0.06, 0.068)

# the long wall over the desks: the town, painted when there was less of it
t = At(-WX1, 0, 240.2, "w")
t.box("timber", -3.7, 3.7, 1.75, 1.85, 0, 0.05)
t.box("timber", -3.7, 3.7, 5.95, 6.05, 0, 0.05)
t.box("linen", -3.6, 3.6, 1.85, 5.95, 0.0, 0.02)
for k, (y, h) in enumerate(((2.5, 0.16), (3.75, 0.2), (5.0, 0.14))):                    # three canals, and the cuts between
    t.box("fresco-blue", -3.5, 3.5, y, y + h, 0.02, 0.026)
for a, y0, y1 in ((-2.4, 2.5, 5.1), (-0.6, 1.95, 3.8), (1.1, 3.8, 5.85), (2.7, 2.5, 3.9)):
    t.box("fresco-blue", a, a + 0.12, y0, y1, 0.02, 0.026)
for i in range(30):
    for j in range(17):
        a, y = -3.42 + i * 0.23, 1.95 + j * 0.23
        if R.random() < 0.7 and not any(q - 0.17 < y < q + h + 0.02 for q, h in ((2.5, 0.16), (3.75, 0.2), (5.0, 0.14))) and not any(q - 0.2 < a < q + 0.13 for q in (-2.4, -0.6, 1.1, 2.7)):
            t.box(pick("fresco-red", "fresco-ochre", "fresco-ochre", "statue"), a, a + R.uniform(0.09, 0.17), y, y + R.uniform(0.09, 0.16), 0.02, 0.03)
t.box("gold", -0.3, 0.2, 4.3, 4.8, 0.03, 0.036)                                        # the Tower, gilt; and nothing drawn north of it
t.box("wine", -0.12, 0.02, 4.42, 4.66, 0.036, 0.04)

# ==== the waiting room (east) =========================================
t = At(X1 - 0.05, 0, 234.8, "w")                 # the board: three places of the old count, dots and bars on tiles
t.box("timber", -1.5, 1.5, 1.45, 3.2, 0, 0.08)
t.box("oak", -1.6, 1.6, 3.2, 3.3, 0, 0.14)
for k, n in enumerate((7, 13, 0, 19)):
    a = -1.08 + k * 0.72
    t.box("oldstone", a - 0.3, a + 0.3, 1.62, 3.02, 0.08, 0.11)
    if n:
        number(t.sub(0, 0.11), a, 1.85, n, "fresco-red", 0.1, 0.02)
    else:                                       # a shell, for nothing
        for w, y in ((0.2, 2.2), (0.24, 2.28), (0.2, 2.36), (0.12, 2.44)):
            t.box("fresco-red", a - w, a + w, y, y + 0.06, 0.11, 0.13)
box("iron", X1 - 0.3, 1.2, 236.6, X1 - 0.26, 3.2, 236.64)                              # its pole for changing them
for (x, z, f, l) in ((9.0, 231.95, "n", 2.6), (12.2, 231.95, "n", 2.4), (9.9, 234.2, "e", 1.9), (12.4, 234.2, "w", 1.9), (9.9, 236.8, "e", 1.7), (12.4, 236.8, "w", 1.7)):
    pew(x, G, z, f, l)
# the stove, its pipe, a kettle; coal enough for those who are not going home
sx, sz = 14.5, 231.3
rod("iron", sx, G, sz, G + 0.14, 0.3)
rod("iron", sx, G + 0.14, sz, G + 1.05, 0.36)
rod("brass", sx, G + 1.05, sz, G + 1.1, 0.4)
rod("iron", sx, G + 1.1, sz, 3.2, 0.09)
box("iron", sx - 0.08, 2.9, 230.25, sx + 0.08, 3.1, sz)
box("dark", sx - 0.37, G + 0.3, sz - 0.14, sx - 0.33, G + 0.66, sz + 0.14)
box("lamp", sx - 0.375, G + 0.33, sz - 0.11, sx - 0.35, G + 0.5, sz + 0.11)
anchor("hearth-hall", sx - 0.6, G + 0.6, sz)
rod("copper", sx + 0.12, G + 1.1, sz + 0.14, G + 1.28, 0.11)
box("copper", sx + 0.02, G + 1.28, sz + 0.13, sx + 0.22, G + 1.36, sz + 0.15)
rod("oak", 13.75, G, 230.75, G + 0.36, 0.19)
for k in range(8):
    box("dark", 13.6 + R.uniform(0, 0.2), G + 0.34, 230.6 + R.uniform(0, 0.2), 13.75 + R.uniform(0, 0.1), G + 0.42, 230.8 + R.uniform(0, 0.1))
# the drum the tickets come from, by the door: turn it, take one
t = At(WX1, G, 236.35, "e")
t.box("oak", -0.3, 0.3, 0, 0.95, 0.05, 0.5)
t.box("timber", -0.34, 0.34, 0.95, 1.0, 0.03, 0.54)
for a0, a1, y0, y1 in ((-0.2, 0.2, 1.06, 1.34), (-0.12, 0.12, 1.0, 1.4)):
    t.box("brass", a0, a1, y0, y1, 0.12, 0.46)
t.box("iron", 0.2, 0.32, 1.18, 1.22, 0.27, 0.31)
t.box("wax", -0.05, 0.05, 0.9, 1.04, 0.46, 0.5)
number(t.sub(0, 0.5), 0, 0.93, 8, "dark", 0.014)
t.box("trim", -0.32, 0.32, 1.6, 2.1, 0.02, 0.05)
t.box("wine", -0.1, 0.1, 1.72, 1.98, 0.05, 0.056)
t.box("wine", -0.02, 0.03, 1.64, 1.72, 0.05, 0.056)
# the hatch in the north wall, its counter worn into two dishes by elbows
casing(8.3, 238.9, 10.7, 239.2, 1.1, 2.3)
box("oak", 8.2, 1.04, 238.55, 10.8, 1.1, 239.45)
for x in (8.85, 10.1):
    box("boards", x - 0.28, 1.1, 238.56, x + 0.28, 1.102, 238.85)
for k in range(13):
    x = 8.38 + k * 0.187
    if abs(x - 9.5) > 0.32:
        box("brass", x - 0.01, 1.1, 239.03, x + 0.01, 2.3, 239.05)
box("brass", 10.45, 1.1, 238.7, 10.55, 1.16, 238.8)
box("iron", 10.485, 1.16, 238.735, 10.515, 1.2, 238.765)
# what forty years of waiting has left in the corners
box("clay", 7.6, G, 230.55, 8.0, G + 0.4, 230.95)                                      # somebody's cutting, a tree now
rod("timber", 7.8, G + 0.4, 230.75, 2.2, 0.035)
for _ in range(38):
    a, b, y = R.uniform(-0.35, 0.75), R.uniform(-0.3, 0.7), R.uniform(1.4, 3.2)
    box(pick("leaf", "green"), 7.8 + a - 0.1, y, 230.75 + b - 0.09, 7.8 + a + 0.1, y + 0.05, 230.75 + b + 0.09)
for k in range(3):
    box(("green", "wine", "blue")[k], 14.7, G + k * 0.16, 235.9, 15.2, G + 0.15 + k * 0.16, 236.9)     # bedding, rolled
rod("oak", 11.15, G, 234.2, G + 0.5, 0.26)                                             # a barrel top and a game, half played
rod("oak", 11.15, G + 0.5, 234.2, G + 0.55, 0.34)
for i in range(6):
    for j in range(6):
        if (i + j) % 2:
            box("dark", 10.94 + i * 0.07, G + 0.55, 233.99 + j * 0.07, 11.01 + i * 0.07, G + 0.553, 234.06 + j * 0.07)
        if R.random() < 0.28:
            box(pick("jade", "wax"), 10.955 + i * 0.07, G + 0.553, 234.005 + j * 0.07, 10.995 + i * 0.07, G + 0.6, 234.045 + j * 0.07)
box("oak", 8.7, G + 0.47, 231.85, 9.0, G + 0.6, 232.05)                                # knitting: it goes along the bench and down
box("blue", 9.0, G + 0.47, 231.8, 10.1, G + 0.5, 232.1)
box("blue", 10.1, G, 231.82, 10.14, G + 0.5, 232.08)
box("blue", 10.1, G, 231.82, 10.6, G + 0.03, 232.4)
box("ochre", 10.3, G + 0.03, 231.82, 10.36, G + 0.034, 232.4)
t = At(X1 - 0.06, G, 232.6, "w")                 # the days, scratched on the wall in fives
for j in range(6):
    for k in range(9):
        a = -0.62 + k * 0.14
        for q in range(4):
            t.box("dark", a + q * 0.022, a + q * 0.022 + 0.007, 1.2 + j * 0.13, 1.29 + j * 0.13, 0, 0.004)
        t.box("dark", a - 0.012, a + 0.09, 1.235 + j * 0.13, 1.245 + j * 0.13, 0, 0.005)
lantern(11.15, 3.3, 235.5, 2.45)
lantern(9.4, 3.3, 238.3, 2.5)
pegs(At(12.0, G, ZA + 0.02, "n"), 2.2, ["cloak", "hat", "cloak", "bag"])

# ==== the room the petitions go to ====================================
heap = lambda x, z: max(0.0, min(2.45, (z - 242.6) * 1.0 + (x - 8.6) * 0.34 + 0.25 * math.sin(x * 5 + z * 3)))
for i in range(9):                              # the heap's body, stepped
    for j in range(8):
        x, z = WX1 + 0.03 + i * 0.475, 241.9 + j * 0.485
        h = heap(x + 0.24, z + 0.24) * 0.9
        if h > 0.05:
            box("linen" if (i + j) % 3 else "wax", x, G, z, min(11.57, x + 0.475), G + h, min(ZB - 0.03, z + 0.485))
drift(WX1 + 0.05, 241.6, 11.55, ZB - 0.05, G, heap, 1500)
for k in range(26):                             # what has slid as far as the door
    x, z = R.uniform(WX1 + 0.2, 11.4), R.uniform(239.5, 242.6)
    box(pick("wax", "linen"), x - 0.1, G, z - 0.13, x + 0.1, G + 0.006, z + 0.13)
box("brass", 9.9, 2.2, 245.2, 10.5, 3.525, 245.75)                                     # the chute they come down by, and a last one stuck in it
box("dark", 9.98, 2.14, 245.18, 10.42, 2.24, 245.7)
box("wax", 10.1, 2.05, 245.2, 10.32, 2.4, 245.24)
stool(9.5, G, 240.05, 0.62)
box("oak", 7.42, G, 239.3, 8.12, G + 0.72, 239.72)                                     # pigeonholes for the ones that have been read: nine
for k in range(3):
    paper(7.77, G + 0.72, 239.5, 3)
box("timber", 10.95, G, 239.35, 11.5, G + 0.74, 240.35)
candle(11.2, G + 0.74, 240.1, True)
box("oak", 10.9, G + 0.74, 239.32, 11.55, G + 0.78, 240.4)
written(11.2, G + 0.78, 239.75, 0.11, 0.15, 4, True)
box("clay", 11.35, G + 0.78, 239.45, 11.43, G + 0.84, 239.53)
box("timber", 7.6, G, 241.62, 7.64, G + 1.25, 241.66)                                  # a coal shovel, for the big days
box("iron", 7.5, G, 241.6, 7.74, G + 0.32, 241.63)
lantern(9.0, 3.3, 240.6, 2.5)

# ==== half way up: the tea room, the clerks' beds ======================
KY = M
box("brick", 7.3, KY, 241.9, 7.8, 7.2, 242.2)
box("brick", 7.3, KY, 243.3, 7.8, 7.2, 243.6)
box("brick", 7.3, KY + 1.15, 242.2, 7.8, 7.2, 243.3)
box("dark", 7.3, KY, 242.2, 7.36, KY + 1.15, 243.3)
box("stone", 7.3, KY, 241.8, 8.1, KY + 0.06, 243.7)
box("oak", 7.28, KY + 1.3, 241.75, 7.95, KY + 1.38, 243.75)
for k in range(4):
    box("timber", 7.4, KY + 0.08 + (k // 2) * 0.09, 242.4 + (k % 2) * 0.35 + (k // 2) * 0.12, 7.72, KY + 0.17 + (k // 2) * 0.09, 242.52 + (k % 2) * 0.35 + (k // 2) * 0.12)
box("lamp", 7.42, KY + 0.06, 242.45, 7.7, KY + 0.12, 243.05)
wick(7.62, KY + 0.2, 242.7)
anchor("hearth-hall-tea", 7.95, KY + 0.5, 242.75)
rod("copper", 7.6, KY + 0.62, 242.75, KY + 0.84, 0.14)
box("iron", 7.59, KY + 0.84, 242.74, 7.61, KY + 1.15, 242.76)
for z, th in ((241.95, "clock"), (242.5, "mug"), (243.0, "candle"), (243.5, "jar")):
    if th == "candle":
        candle(7.65, KY + 1.38, z)
    elif th == "clock":
        box("timber", 7.5, KY + 1.38, z - 0.12, 7.68, KY + 1.72, z + 0.12)
        box("wax", 7.68, KY + 1.5, z - 0.08, 7.685, KY + 1.66, z + 0.08)
        box("dark", 7.685, KY + 1.57, z - 0.006, 7.69, KY + 1.64, z + 0.006)
    elif th == "mug":
        for q in range(4):
            mug(7.65, KY + 1.38, z - 0.2 + q * 0.13)
    else:
        jug(7.65, KY + 1.38, z)
table(10.0, KY, 241.6, 1.5, 0.85, "z")
for z in (241.2, 242.0):
    chair(9.2, KY, z, "e")
    chair(10.8, KY, z, "w")
shelf(At(9.4, KY, ZB - 0.05, "s"), 2.4, [1.2, 1.65, 2.1], crockery)
box("oak", 8.2, KY, 245.25, 10.6, KY + 0.85, ZB - 0.03)
box("timber", 8.15, KY + 0.85, 245.2, 10.65, KY + 0.9, ZB - 0.03)
loaf(8.6, KY + 0.9, 245.45)
loaf(9.05, KY + 0.9, 245.5, 0.13)
rod("bread", 9.9, KY + 0.9, 245.48, KY + 1.02, 0.15)                                   # a cake, sixteen little candles, not lit yet
rod("wax", 9.9, KY + 1.02, 245.48, KY + 1.05, 0.155)
for k in range(16):
    a = 2 * math.pi * k / 16
    box("cloth", 9.9 + math.cos(a) * 0.11 - 0.005, KY + 1.05, 245.48 + math.sin(a) * 0.11 - 0.005, 9.9 + math.cos(a) * 0.11 + 0.005, KY + 1.1, 245.48 + math.sin(a) * 0.11 + 0.005)
barrel(11.2, KY, 243.6, 0.27, 0.8)
lantern(9.6, 7.0, 241.6, KY + 1.95)
for k in range(5):                              # onions, a ham, on the beam
    box("ochre", 8.5 + k * 0.12, 6.35 + 0.05 * (k % 2), 244.4, 8.6 + k * 0.12, 6.47 + 0.05 * (k % 2), 244.5)
box("fresco-red", 10.6, 6.1, 244.3, 10.8, 6.55, 244.5)
box("iron", 10.69, 6.55, 244.39, 10.71, 6.95, 244.41)
# the beds: four, a curtain round each; the washing strung; one stripped to the boards
BEDS = [(8.3, 230.35, "n", "green", True), (10.6, 230.35, "n", "blue", True), (12.9, 230.35, "n", "ochre", False), (15.15, 236.9, "w", "wine", True)]
for x, z, f, m, made in BEDS:
    bed(x, KY, z, f, 0.95, m, made)
for x in (9.45, 11.75, 14.1):
    box("timber", x - 0.03, KY, 230.3, x + 0.03, KY + 2.1, 232.5)
    box("linen", x - 0.05, KY + 0.25, 230.35, x + 0.05, KY + 2.02, 232.35)
    chest(x + (-0.28 if x < 12 else -0.3), KY, 233.0, "n", 0.62) if x < 14 else None
for x, z in ((9.0, 230.6), (11.3, 230.6), (13.6, 230.6)):
    box("oak", x - 0.17, KY, z - 0.17, x + 0.17, KY + 0.5, z + 0.17)
candle(9.0, KY + 0.5, 230.6)
book(11.3, KY + 0.5, 230.6)
candle(13.6, KY + 0.5, 230.6)
painting(At(11.75, KY, 238.88, "s"), 0.8, 0.6, 1.4, "land")
washstand(13.9, KY, 238.86, "s")
box("straw", 7.5, KY + 1.9, 235.3, 15.2, KY + 1.915, 235.32)
for x, m in ((8.2, "linen"), (8.8, "linen"), (9.5, "blue"), (12.6, "linen"), (13.2, "dark"), (13.8, "linen")):
    box(m, x, KY + 1.25 + R.uniform(0, 0.2), 235.3, x + 0.44, KY + 1.93, 235.33)
rug(9.6, 233.7, 12.2, 235.0, KY, "green", "ochre", "wine")
table(8.3, KY, 236.7, 0.9, 0.7, "z", laid=False)
stool(9.0, KY, 236.7)
book(8.3, KY + 0.76, 236.7, True)
lantern(11.0, 7.0, 236.6, KY + 2.0)

# ==== upstairs ========================================================
# the window room: stewards in gilt frames, chairs turned to the square, a glass on a stand trained on the Tower
FY = F1
t = At(0, FY, ZA - 0.3, "s")
for k, a in enumerate((-13.9, -9.6, -8.2, 8.2, 9.6, 13.4, 14.6)):
    painting(t.sub(a, 0.012), 0.85, 1.15, 1.35, "face")
    t.box("brass", a - 0.14, a + 0.14, 1.22, 1.28, 0.01, 0.022)
painting(At(X0 + 0.04, FY, 228.1, "e"), 2.2, 1.6, 1.4, "land")
painting(At(X1 - 0.04, FY, 228.1, "w"), 2.2, 1.6, 1.4, "ship")
for x in (-12.4, -4.1, 4.1, 12.4):
    bench(x, FY, 226.55, 1.6)
    box(pick("wine", "green", "blue"), x - 0.76, FY + 0.46, 226.42, x + 0.76, FY + 0.51, 226.68)
rug(-6.0, 227.6, 6.0, 229.6, FY, "blue", "gold", "wine")
rug(-14.2, 227.6, -8.2, 229.3, FY, "wine", "ochre", "green")
rug(8.2, 227.6, 14.2, 229.3, FY, "wine", "ochre", "green")
for s in (-1, 1):                               # curtains at each window, sun-bleached at the folds
    for c in WINS:
        for k in range(3):
            q = c + s * (0.82 + k * 0.07)
            if X0 < q < X1 - 0.08:
                box("wine" if k else "cloth", q, FY + 0.12, ZU + (0.06 if k % 2 else 0.09), q + 0.07, 11.6, ZU + (0.13 if k % 2 else 0.16))
for c in WINS:
    box("iron", max(X0, c - 1.05), 11.6, ZU + 0.08, min(X1, c + 1.05), 11.63, ZU + 0.11)
x, z = 0.0, 227.5                               # the glass
for a, b in ((-0.3, -0.22), (0.3, -0.22), (0, 0.32)):
    for k in range(6):
        f = 1 - k / 6
        box("timber", x + a * f - 0.02, FY + k * 0.2, z + b * f - 0.02, x + a * f + 0.02, FY + 0.2 + k * 0.2, z + b * f + 0.02)
for k in range(9):
    box("brass" if k % 4 else "dark", x - 0.05 - (0.012 if k < 2 else 0), FY + 1.24 + (8 - k) * 0.03, z - 0.45 + k * 0.1, x + 0.05 + (0.012 if k < 2 else 0), FY + 1.34 + (8 - k) * 0.03, z - 0.35 + k * 0.1)
for x in (-9.0, 9.0):                           # cases: the seals that came down the stair, a spring a hollow
    box("timber", x - 0.7, FY, 228.1, x + 0.7, FY + 0.75, 228.7)
    box("oak", x - 0.74, FY + 0.75, 228.06, x + 0.74, FY + 0.82, 228.74)
    box("purple", x - 0.66, FY + 0.82, 228.14, x + 0.66, FY + 0.83, 228.66)
    for i in range(8):
        for j in range(3):
            cx, cz = x - 0.56 + i * 0.16, 228.24 + j * 0.16
            if x > 0 and i * 3 + j > 13:
                box("dark", cx - 0.045, FY + 0.83, cz - 0.045, cx + 0.045, FY + 0.832, cz + 0.045)
            else:
                rod("cloth", cx, FY + 0.83, cz, FY + 0.85, 0.045)
                box("wine", cx - 0.015, FY + 0.85, cz - 0.02, cx + 0.015, FY + 0.854, cz + 0.02)
wheel(-10.3, TOP - 0.3, 228.2, 11.0, 0.7, 6)
wheel(10.3, TOP - 0.3, 228.2, 11.0, 0.7, 6)
lantern(0, TOP - 0.5, 230.6, 10.6)
for x, z in ((-6.1, 234.8), (6.1, 234.8), (-6.1, 241.8), (6.1, 241.8)):
    lantern(x, TOP - 0.5, z, FY + 2.6)
# plants in tubs along the gallery, a rolled carpet, spare benches
for x, z in ((-5.72, 235.0), (5.72, 235.0), (-5.72, 238.4), (5.72, 241.8)):
    rod("copper", x, FY, z, FY + 0.45, 0.22)
    rod("leaf", x, FY + 0.45, z, FY + 0.5, 0.2)
    for _ in range(16):
        a, b, y = R.uniform(-0.24, 0.24), R.uniform(-0.3, 0.3), R.uniform(0.55, 1.5)
        box(pick("leaf", "green"), x + a - 0.06, FY + y, z + b - 0.06, x + a + 0.06, FY + y + 0.04, z + b + 0.06)
for s in (-1, 1):                               # tapestries on the gallery's walls: the four rivers, or four streets under four waters
    for z in (234.8, 239.8 if s < 0 else 236.6, 244.2 if s < 0 else 241.6):
        t = At(s * WX0, FY, z, "e" if s < 0 else "w")
        t.box("oak", -0.95, 0.95, 3.9, 3.96, 0.03, 0.08)
        m = pick("green", "blue", "wine")
        t.box(m, -0.85, 0.85, 1.35, 3.9, 0.03, 0.05)
        t.box("ochre", -0.85, 0.85, 1.42, 1.5, 0.05, 0.055)
        t.box("ochre", -0.85, 0.85, 3.7, 3.78, 0.05, 0.055)
        for j in range(5):
            for i in range(6):
                if (i + j) % 2:
                    a = -0.7 + i * 0.25
                    t.box("linen", a, a + 0.12, 1.7 + j * 0.38, 1.82 + j * 0.38, 0.05, 0.056)
                    t.box("ochre", a + 0.12, a + 0.2, 1.82 + j * 0.38, 1.94 + j * 0.38, 0.05, 0.056)
# ---- the court: nobody's sat in it since the word stopped coming
CX0, CX1 = X0, -WX1
cx = (CX0 + CX1) / 2
box("timber", CX0 + 0.03, FY, 243.2, CX1, FY + 0.18, ZB - 0.03)
box("oak", CX0 + 0.8, FY + 0.18, 243.6, CX1 - 1.4, FY + 0.36, ZB - 0.03)
t = At(cx - 0.3, FY + 0.36, 244.5, "s")          # the high desk, three seats behind it
t.box("timber", -2.4, 2.4, 0, 1.0, 0.3, 0.85)
t.box("oak", -2.5, 2.5, 1.0, 1.06, 0.2, 0.92)
fret(t.sub(0, 0.85), -2.3, 2.3, 0.2, 0.1, "gold", 0.012)
for a in (-1.5, 0, 1.5):
    s_ = t.sub(a, -0.75)
    s_.box("timber", -0.34, 0.34, 0, 0.46, -0.3, 0.3)
    s_.box("wine", -0.3, 0.3, 0.46, 0.53, -0.26, 0.3)
    top = 2.4 if a == 0 else 1.8
    s_.box("timber", -0.36, 0.36, 0.46, top, -0.38, -0.3)
    for k in range(3):
        s_.box("oak", -0.3 + k * 0.1, 0.3 - k * 0.1, top + k * 0.1, top + 0.1 + k * 0.1, -0.38, -0.3)
    if a == 0:                                  # the middle one is under a cloth as well
        s_.box("linen", -0.4, 0.4, 0.9, 2.76, -0.42, -0.27)
        s_.box("linen", -0.38, 0.38, 0.53, 0.58, -0.3, 0.33)
        s_.box("linen", -0.38, 0.38, 0.08, 0.56, 0.31, 0.34)
for a, k in ((-1.9, 9), (-1.2, 4), (1.4, 14)):
    x, z = t.p(a, 0.6)
    paper(x, FY + 0.36 + 1.06, z, k)
x, z = t.p(0, 0.58)
written(x, FY + 0.36 + 1.06, z, 0.13, 0.17, 8)
x, z = t.p(0.6, 0.55)                           # a gavel; a black square of cloth, folded, with dust on it
box("oak", x - 0.12, FY + 1.42, z - 0.015, x + 0.08, FY + 1.45, z + 0.015)
box("oak", x + 0.05, FY + 1.42, z - 0.07, x + 0.12, FY + 1.49, z + 0.07)
candle(*[v for v in (t.p(-0.75, 0.55)[0], FY + 1.42, t.p(-0.75, 0.55)[1])], True)
candle(*[v for v in (t.p(2.2, 0.55)[0], FY + 1.42, t.p(2.2, 0.55)[1])])
# the scales over it, as wide as a bed, one pan down: a bird has nested in the other
sy = FY + 5.0
box("iron", cx - 0.32, sy + 0.1, 242.38, cx - 0.28, TOP - 0.3, 242.42)
box("bronze", cx - 1.7, sy, 242.34, cx + 1.1, sy + 0.1, 242.46)
rod("gold", cx - 0.3, sy - 0.15, 242.4, sy + 0.32, 0.12)
for s, dy in ((-1, 1.5), (1, 1.05)):
    x = cx - 0.3 + s * 1.35
    for a, b in ((-0.22, -0.2), (0.22, -0.2), (0, 0.26)):
        box("iron", x + a * 0.6 - 0.006, sy - dy, 242.4 + b * 0.6 - 0.006, x + a * 0.6 + 0.006, sy, 242.4 + b * 0.6 + 0.006)
    rod("bronze", x, sy - dy - 0.05, 242.4, sy - dy, 0.34)
    if s > 0:
        rod("straw", x, sy - dy, 242.4, sy - dy + 0.1, 0.2)
        rod("bread", x, sy - dy + 0.06, 242.4, sy - dy + 0.12, 0.1)
# the wall behind: an open hand with an eye in its palm, as tall as a door, half scaled off
t = At(cx - 0.3, FY, ZB - 0.03, "s")
t.box("fresco-blue", -2.3, 2.3, 2.9, 6.3, 0.03, 0.036)
t.box("fresco-ochre", -0.85, 0.85, 3.2, 4.7, 0.036, 0.045)
for k, l in enumerate((1.0, 1.35, 1.25, 0.9)):
    a = -0.85 + k * 0.44
    t.box("fresco-ochre", a, a + 0.38, 4.75, 4.75 + l, 0.036, 0.045)
    t.box("statue", a + 0.08, a + 0.3, 4.75 + l - 0.22, 4.75 + l - 0.04, 0.045, 0.05)
for k in range(4):
    t.box("fresco-ochre", 0.88 + k * 0.14, 1.04 + k * 0.14, 3.6 + k * 0.17, 4.05 + k * 0.17, 0.036, 0.045)
t.box("statue", -0.55, 0.55, 3.7, 4.2, 0.045, 0.052)
t.box("jade", -0.22, 0.22, 3.72, 4.18, 0.052, 0.058)
t.box("dark", -0.1, 0.1, 3.84, 4.06, 0.058, 0.062)
for _ in range(26):
    a, y = R.uniform(-2.2, 2.0), R.uniform(2.9, 6.1)
    t.box("limewash", a, a + R.uniform(0.08, 0.4), y, y + R.uniform(0.05, 0.3), 0.03, 0.064)
# the rail for the accused, polished by one pair of hands; his cushion; the benches for whoever comes to watch
t = At(cx - 0.3, FY, 240.1, "n")
t.box("timber", -0.8, 0.8, 0, 0.16, -0.75, 0.6)
for s in (-1, 1):
    t.box("oak", s * 0.75, s * 0.8, 0.16, 1.05, -0.45, 0.6)
t.box("timber", -0.8, 0.8, 0.16, 0.95, 0.55, 0.6)
t.box("oak", -0.84, 0.84, 1.05, 1.12, 0.5, 0.64)
for s in (-1, 1):
    t.box("oak", s * 0.72, s * 0.84, 1.05, 1.12, -0.45, 0.64)
t.box("brass", -0.35, 0.35, 1.12, 1.124, 0.52, 0.62)
x, z = t.p(0, -0.15)
box("oak", x - 0.22, FY + 0.16, z - 0.2, x + 0.22, FY + 0.6, z + 0.2)
box("wine", x - 0.2, FY + 0.6, z - 0.18, x + 0.2, FY + 0.67, z + 0.18)
for z, m in ((237.2, None), (235.7, None), (234.2, None), (232.7, None)):
    pew(cx - 1.6, FY, z, "n", 3.2, m)
    pew(cx + 2.15, FY, z, "n", 2.6, m)
for x, z in ((cx - 2.2, 234.2), (cx + 2.0, 232.7), (cx - 1.0, 232.7)):                 # chairs and rolls of carpet put up here out of the way
    box(pick("green", "wine"), x - 0.7, FY + 0.47, z - 0.14, x + 0.5, FY + 0.74, z + 0.14)
lantern(cx - 2.4, TOP - 0.36, 238.6, FY + 3.0)
lantern(cx + 2.0, TOP - 0.36, 238.6, FY + 3.0)
lantern(cx - 0.3, TOP - 0.36, 234.2, FY + 3.2)
t = At(X0 + 0.04, FY, 238.0, "e")                # books of the law, both shelves; a goose, stuffed: the evidence
shelf(t, 4.4, [0.55, 1.05, 1.55, 2.05], lambda x, y, z: 0.5)
for y in (0.55, 1.05, 1.55, 2.05):
    books(t, -2.1, 2.1, y, 0.02, 0.24)
g = At(X0 + 0.5, FY, 241.6, "e")
g.box("oak", -0.4, 0.4, 0, 0.8, -0.3, 0.3)
g.box("timber", -0.44, 0.44, 0.8, 0.85, -0.34, 0.34)
g.box("linen", -0.26, 0.2, 0.95, 1.22, -0.13, 0.13)
g.box("linen", -0.36, -0.24, 1.06, 1.2, -0.08, 0.08)
g.box("statue", 0.14, 0.24, 1.15, 1.55, -0.045, 0.045)
g.box("statue", 0.14, 0.32, 1.52, 1.64, -0.055, 0.055)
g.box("ochre", 0.32, 0.42, 1.55, 1.6, -0.03, 0.03)
g.box("dark", 0.24, 0.27, 1.585, 1.61, 0.055, 0.058)
for a in (-0.05, 0.06):
    g.box("ochre", a, a + 0.02, 0.85, 0.96, -0.05, -0.03)
    g.box("ochre", a - 0.03, a + 0.06, 0.85, 0.865, -0.08, 0.02)
g.box("wax", -0.12, 0.12, 0.6, 0.72, 0.3, 0.306)
g.box("dark", -0.09, 0.07, 0.65, 0.66, 0.306, 0.308)
# four judgements, painted down the long wall, each with its ending scraped out
t = At(-WX1, FY, 236.6, "w")
for k in range(4):
    c = -4.6 + k * 2.5
    t.box("fresco-ochre", c - 1.05, c + 1.05, 2.5, 5.0, 0, 0.008)
    t.box("limewash", c - 0.95, c + 0.95, 2.6, 4.9, 0.008, 0.012)
    t.box("fresco-red", c - 0.95, c + 0.95, 2.6, 2.75, 0.012, 0.016)
    for q in range(3 + k):
        a = c - 0.8 + q * 0.27
        t.box(("fresco-red", "fresco-blue", "jade")[q % 3], a - 0.09, a + 0.09, 2.75, 3.4 + 0.06 * (q % 2), 0.012, 0.02)
        t.box("statue", a - 0.06, a + 0.06, 3.42 + 0.06 * (q % 2), 3.6 + 0.06 * (q % 2), 0.012, 0.022)
    t.box(("jade", "gold", "fresco-ochre", "statue")[k], c + 0.45, c + 0.75, 3.7, 4.3, 0.012, 0.018)
    for q in range(9):
        a, y = c + R.uniform(0.2, 0.7), R.uniform(2.8, 4.2)
        t.box("stone", a, a + R.uniform(0.1, 0.24), y, y + R.uniform(0.1, 0.3), 0.018, 0.024)
# ---- the steward's own room
bed(14.0, FY, 230.35, "n", 1.15, "blue", True, True)
rug(9.2, 232.6, 12.6, 235.4, FY, "wine", "ochre", "blue")
armchair(8.6, FY, 233.0, "e", "green")
wardrobe(8.3, FY, 230.3, "n", 1.2)
painting(At(10.0, FY, ZA + 0.0, "n"), 0.62, 0.8, 1.35, "face")
t = desk(12.0, FY, 236.9, "n", 1.6, False)
chair(12.0, FY, 236.1, "n", "green")
x, z = t.p(-0.3, 0.05)
book(x, FY + 0.78, z, True)                                                            # the ledger of seals, open where it is always open
candle(*[v for v in (t.p(0.45, 0.05)[0], FY + 0.78, t.p(0.45, 0.05)[1])], True)
t = At(X1 - 0.04, FY, 234.6, "w")
pigeons(t, -1.3, 1.3, 0.1, 2.3, 0.3)
box("oak", 7.75, FY, 235.1, 8.35, FY + 0.7, 235.7)                                     # a child's drum, a toy boat: before the Hall
rod("cloth", 8.05, FY + 0.7, 235.4, FY + 0.92, 0.14)
rod("linen", 8.05, FY + 0.92, 235.4, FY + 0.93, 0.13)
washstand(13.9, FY, 237.55, "s")
pegs(At(WX1, FY, 236.5, "e"), 1.0, ["cloak", "hat"])
lantern(10.6, E1 - 0.2, 234.0, FY + 2.2)
box("oak", 12.95, FY, 230.5, 13.3, FY + 0.55, 230.85)
candle(13.12, FY + 0.55, 230.68)
# ---- the wax room: red, red, red
t = At(11.57, FY, 242.4, "w")
t.box("brick", -1.0, 1.0, 0, 0.8, 0, 0.75)
t.box("stone", -1.05, 1.05, 0.8, 0.88, 0, 0.8)
for a in (-0.5, 0.5):
    t.box("dark", a - 0.24, a + 0.24, 0.15, 0.55, 0.74, 0.76)
    t.box("lamp", a - 0.18, a + 0.18, 0.17, 0.26, 0.755, 0.765)
    x, z = t.p(a, 0.42)
    rod("copper", x, FY + 0.88, z, FY + 1.16, 0.25)
    rod("cloth", x, FY + 1.16, z, FY + 1.17, 0.21)
t.box("brick", -0.5, 0.5, 2.0, E1 - FY, 0, 0.5)
t.box("copper", -1.05, 1.05, 1.9, 2.0, 0, 0.82)
table(8.85, FY, 242.6, 1.9, 0.8, "z", laid=False)
for k in range(9):                              # sticks of it, laid out to harden; the drips
    box("cloth", 8.6 + (k % 3) * 0.17, FY + 0.76, 241.9 + (k // 3) * 0.3, 8.65 + (k % 3) * 0.17, FY + 0.785, 242.12 + (k // 3) * 0.3)
for k in range(40):
    x, z = R.uniform(8.3, 11.0), R.uniform(240.6, 244.6)
    box(pick("cloth", "wine"), x - 0.02, FY, z - 0.02, x + 0.02 + R.uniform(0, 0.04), FY + 0.006, z + 0.03)
box("oak", 8.95, FY + 0.76, 243.05, 9.15, FY + 0.86, 243.35)                           # a flat box, and what fits in it
box("purple", 8.97, FY + 0.86, 243.07, 9.13, FY + 0.862, 243.33)
rod("timber", 9.05, FY + 0.862, 243.2, FY + 0.95, 0.035)
rod("gold", 9.05, FY + 0.95, 243.2, FY + 0.97, 0.045)
stool(8.1, FY, 242.6)
stool(9.7 - 0.1, FY, 241.3)
t = At(9.4, FY, ZB - 0.03, "s")
shelf(t, 3.4, [0.7, 1.2, 1.7, 2.2], lambda x, y, z: 0.6)
for y in (0.7, 1.2, 1.7, 2.2):
    a = -1.6
    while a < 1.5:
        w = R.uniform(0.12, 0.26)
        m = pick("cloth", "cloth", "wine", "straw", "clay", "linen")
        t.box(m, a, a + w, y, y + R.uniform(0.09, 0.28), 0.03, 0.21)
        a += w + 0.05
for k in range(16):                             # ribbon, hung to dry
    x = 7.6 + k * 0.2
    box(pick("cloth", "blue", "cloth", "ochre"), x, FY + 1.7 + R.uniform(0, 0.5), 241.1, x + 0.04, FY + 2.75, 241.11)
box("oak", 7.4, FY + 2.75, 241.08, 11.2, FY + 2.79, 241.12)
lantern(9.4, E1 - 0.2, 243.9, FY + 2.15)

# ==== the vault =======================================================
SV = (1.0, 234.5, 11.6, ZB)                     # the strongroom
OV = (-9.0, 234.5, 0.7, ZB)                     # the old room
box("stone", 0.7, V - 0.15, 234.5, 11.9, V - 0.05, ZB)
flags(1.0, 234.5, 11.9, ZB, G=V)
box("oldstone", -9.0, V - 0.15, 234.5, 1.0, V, ZB)
VD = (244.5, 245.6)
wall("bands", 11.55, 234.5, 11.93, ZB, V, VC + 0.15, [(*VD, V, V + 2.6, True)])
wall("bands", 11.86, 239.4, 11.93, ZB, VC + 0.15, G)
wall("stone", 0.7, 234.5, 1.0, ZB, V, VC, [(238.6, 241.6, V, V + 2.5, True)])
for a, b in ((SV, "bands"), (OV, "oldstone")):
    x0, z0, x1, z1 = a
    box(b, x0, V, z0, x1, VC, z0 + 0.06)
    box(b, x0, V, z1 - 0.06, x1, VC, z1)
box("oldstone", -9.0, V, 234.5, -8.94, VC, ZB)
box("stone", 0.7, VC - 0.05, 234.5, 11.9, VC, ZB)
box("oldstone", -9.0, VC - 0.05, 234.5, 0.7, VC, ZB)
for x in (3.9, 7.0, 9.9):                       # its ribs, on short thick piers
    for z in (234.56, ZB - 0.06):
        s = 1 if z < 240 else -1
        box("bands", x - 0.25, V, z, x + 0.25, VC, z + s * 0.4)
        for k in range(5):
            box("bands", x - 0.25, VC - 0.12 * (5 - k) - 0.05, z + s * (0.4 + k * 0.3), x + 0.25, VC, z + s * (0.7 + k * 0.3))
    box("bands", x - 0.25, VC - 0.17, 236.4, x + 0.25, VC, 243.9)
# racks of boxes, each with its number and its wax; aisles between
nb = 21
for z, f in ((235.35, "n"), (238.0, "s"), (238.8, "n"), (241.0, "s"), (241.8, "n"), (243.95, "s")):
    for x0, x1 in ((2.1, 5.3), (6.1, 9.0)):
        t = At((x0 + x1) / 2, V, z, f)
        w = (x1 - x0) / 2
        for y in (0.12, 0.62, 1.12, 1.62, 2.12):
            t.box("oak", -w, w, y - 0.03, y, -0.38, 0.02)
        for a in (-w, 0, w):
            for d in (-0.36, -0.02):
                t.box("iron", a - 0.02, a + 0.02, 0, 2.3, d - 0.02, d + 0.02)
        for y in (0.12, 0.62, 1.12, 1.62, 2.12):
            a = -w + 0.27
            while a < w - 0.2:
                r = R.random()
                nb = nb % 19 + 1
                if r < 0.78:
                    strongbox(t, a, y, 0, 0.4, R.uniform(0.2, 0.38), 0.34, nb)
                elif r < 0.86:
                    t.box(pick("linen", "leather", "blue"), a - 0.17, a + 0.17, y, y + 0.26, -0.32, -0.02)
                    t.box("straw", a - 0.012, a + 0.012, y, y + 0.264, -0.325, -0.012)
                elif r < 0.9:
                    x, zz = t.p(a, -0.18)
                    jug(x, V + y, zz)
                a += 0.47
# too big for the racks: a harp under a cloth, a crown of antlers, a rolled carpet, a cradle, oars, a door
box("linen", 9.75, V, 235.0, 10.75, V + 1.9, 235.7)
box("linen", 9.9, V + 1.9, 235.1, 10.3, V + 2.2, 235.6)
box("oak", 10.75, V, 235.2, 10.85, V + 0.5, 235.5)
box("green", 9.5, V, 236.1, 11.4, V + 0.3, 236.45)
box("cloth", 9.5, V + 0.12, 236.09, 11.4, V + 0.17, 236.46)
box("jade", 11.35, V, 242.0, 11.5, V + 2.0, 243.0)                                      # the door: its own frame, nothing it goes to
box("trim", 11.3, V, 241.88, 11.54, V + 2.12, 242.0)
box("trim", 11.3, V, 243.0, 11.54, V + 2.12, 243.12)
box("trim", 11.3, V + 2.0, 241.88, 11.54, V + 2.12, 243.12)
box("brass", 11.31, V + 0.95, 242.8, 11.35, V + 1.05, 242.9)
for k in range(3):
    box("oak", 1.1, V, 243.6 + k * 0.12, 1.15, V + 2.6, 243.66 + k * 0.12)
    box("oak", 1.08, V, 243.55 + k * 0.12, 1.12, V + 0.6, 243.71 + k * 0.12)
# the night man's corner: a cot, a table under a lamp, answers drying on a string
bed(11.45, V, 238.0, "w", 0.85, "leather", False)
table(10.5, V, 240.3, 1.3, 0.7, "x", laid=False)
chair(10.5, V, 240.95, "s", "wine")
written(10.35, V + 0.76, 240.35, 0.11, 0.15, 5)
paper(10.95, V + 0.76, 240.3, 16)
box("cloth", 10.0, V + 0.76, 240.1, 10.06, V + 0.785, 240.3)
rod("brass", 10.05, V + 0.76, 240.5, V + 0.84, 0.03)
candle(10.7, V + 0.76, 240.1, True)
mug(9.98, V + 0.76, 240.35)
box("straw", 9.95, V + 2.25, 239.4, 11.5, V + 2.262, 239.412)
for k in range(6):
    x = 10.0 + k * 0.25
    box("wax", x, V + 1.95, 239.4, x + 0.17, V + 2.26, 239.406)
    box("dark", x + 0.03, V + 2.12, 239.396, x + 0.13, V + 2.13, 239.4)
    if k % 2:
        box("cloth", x + 0.06, V + 1.98, 239.394, x + 0.1, V + 2.02, 239.4)
lantern(10.0, VC, 243.6, V + 2.25)
lantern(5.7, VC - 0.17, 239.75, V + 2.3)
lantern(1.9, VC, 243.0, V + 2.3)
# the grille across the arch, its gate standing open: rusted there
for k in range(20):
    z = 238.65 + k * 0.155
    if 239.45 < z < 240.75:
        continue
    h_ = V + 1.0 + math.sqrt(max(0, 1.5 ** 2 - (z - 240.1) ** 2))
    box("iron", 0.83, V, z - 0.012, 0.87, h_, z + 0.012)
for y in (0.6, 1.5):
    for z0, z1 in ((238.6, 239.45), (240.75, 241.6)):
        box("iron", 0.82, V + y, z0, 0.88, V + y + 0.05, z1)
for k in range(8):
    box("iron", -0.55 + k * 0.17, V + 0.05, 239.4, -0.525 + k * 0.17, V + 2.15, 239.425)
for y in (0.15, 1.1, 2.0):
    box("iron", -0.55, V + y, 239.39, 0.75, V + y + 0.05, 239.435)
# ---- the old room: it was here first. A house of books, amoxcalli: stone
# books on stone shelves, screenfolds of painted plaster, their covers jade
for z0, z1, f, zz in ((234.56, 235.0, "n", 234.56), (ZB - 0.5, ZB - 0.06, "s", ZB - 0.06)):
    t = At(-4.2, V, zz, f)
    for y in (0.5, 1.15, 1.8):
        t.box("oldstone", -4.3, 4.3, y - 0.1, y, 0, 0.5)
        a = -4.1
        while a < 4.0:
            w = R.uniform(0.16, 0.34)
            if R.random() < 0.72:
                m = pick("statue", "oldstone", "jade", "fresco-red", "fresco-blue", "oldstone")
                h = R.uniform(0.26, 0.46)
                t.box("jade" if m != "jade" else "oldstone", a, a + 0.03, y, y + h + 0.02, 0.06, 0.42)
                t.box(m, a + 0.03, a + w - 0.03, y, y + h, 0.08, 0.4)
                t.box("jade" if m != "jade" else "oldstone", a + w - 0.03, a + w, y, y + h + 0.02, 0.06, 0.42)
            a += w + 0.05
    for a in (-4.3, -1.5, 1.4, 4.2):
        t.box("oldstone", a - 0.12, a + 0.12, 0, 2.6, 0, 0.55)
        t.box("fresco-red", a - 0.08, a + 0.08, 0.3, 2.2, 0.55, 0.555)
# one opened out along the floor on stone feet: eight leaves, a picture to a leaf
for k in range(8):
    x = -6.6 + k * 0.62
    z = 240.1 + (0.05 if k % 2 else -0.05)
    box("oldstone", x + 0.02, V, z - 0.3, x + 0.58, V + 0.42, z + 0.3)
    box("statue", x, V + 0.42, z - 0.42, x + 0.6, V + 0.46, z + 0.42)
    box("fresco-red", x + 0.03, V + 0.46, z - 0.39, x + 0.57, V + 0.462, z + 0.39)
    box("statue", x + 0.05, V + 0.462, z - 0.37, x + 0.55, V + 0.464, z + 0.37)
    y = V + 0.464
    if k < 3:                                   # a tree with roots both ends
        box("jade", x + 0.27, y, z - 0.25, x + 0.33, y + 0.004, z + 0.25)
        for q in (-0.2, 0.17):
            box("jade", x + 0.12 + 0.03 * k, y, z + q, x + 0.48 - 0.03 * k, y + 0.004, z + q + 0.04)
    elif k < 6:                                 # people, going into it
        for q in range(7 - k):
            box("fresco-red", x + 0.1 + q * 0.11, y, z - 0.12, x + 0.16 + q * 0.11, y + 0.004, z + 0.08)
            box("fresco-ochre", x + 0.105 + q * 0.11, y, z + 0.09, x + 0.155 + q * 0.11, y + 0.004, z + 0.14)
    elif k == 6:                                # nobody
        box("fresco-blue", x + 0.1, y, z - 0.2, x + 0.5, y + 0.004, z + 0.2)
    for q in range(3):
        box("dark", x + 0.09 + q * 0.12, y, z - 0.34, x + 0.17 + q * 0.12, y + 0.003, z - 0.31)
# the west wall: a face as big as the wall, and the door that is its mouth. The Hall's wax is over the crack
t = At(-8.94, V, 240.1, "e")
t.box("oldstone", -2.3, 2.3, 0, 3.05, 0, 0.35)
t.box("fresco-red", -2.1, 2.1, 0.1, 2.95, 0.35, 0.36)
for s in (-1, 1):
    t.box("oldstone", s * 0.75, s * 2.0, 1.95, 2.2, 0.36, 0.7)                         # brow
    t.box("statue", s * 0.85, s * 1.75, 1.55, 1.9, 0.36, 0.45)
    t.box("jade", s * 1.1, s * 1.5, 1.57, 1.88, 0.45, 0.5)
    t.box("dark", s * 1.22, s * 1.38, 1.62, 1.83, 0.5, 0.515)
    t.box("oldstone", s * 0.75, s * 1.05, 0, 1.45, 0.36, 0.72)                         # lips, for jambs
    t.box("oldstone", s * 1.75, s * 2.15, 0.6, 1.5, 0.36, 0.55)
    t.box("jade", s * 1.82, s * 2.08, 0.8, 1.2, 0.55, 0.62)
t.box("oldstone", -0.32, 0.32, 1.5, 2.5, 0.36, 0.85)
t.box("oldstone", -1.05, 1.05, 1.35, 1.55, 0.36, 0.76)
for k in range(5):
    t.box("statue", -0.62 + k * 0.27, -0.46 + k * 0.27, 1.1, 1.36, 0.55, 0.68)
fret(t.sub(0, 0.36), -2.0, 2.0, 2.52, 0.09, "fresco-ochre", 0.02)
t.box("hollow", -0.75, 0.75, 0, 1.35, 0.3, 0.4)
t.box("oldstone", -0.74, -0.012, 0.02, 1.33, 0.4, 0.46)
t.box("oldstone", 0.012, 0.74, 0.02, 1.33, 0.4, 0.46)
t.box("dark", -0.012, 0.012, 0.02, 1.33, 0.4, 0.43)
for y in (0.35, 0.65, 0.95):
    t.box("cloth", -0.09, 0.09, y, y + 0.13, 0.46, 0.485)
    t.box("wine", -0.04, 0.04, y + 0.03, y + 0.1, 0.485, 0.495)
t.box("cloth", -0.05, 0.03, 0.12, 0.35, 0.46, 0.47)
anchor("hall-old-door", -6.6, V, 240.1, YAW["w"])
for z in (237.0, 243.2):                        # a saucer of oil each side, kept by somebody
    rod("oldstone", -8.4, V, z, V + 0.8, 0.16)
    rod("clay", -8.4, V + 0.8, z, V + 0.86, 0.13)
    wick(-8.4, V + 0.87, z)
for _ in range(40):                             # a wall that came in, once, and was swept to the side
    x, z, r = R.uniform(-3, 0.4), R.uniform(242.6, 245.2), R.uniform(0.05, 0.18)
    box(pick("oldstone", "stone", "fresco-red"), x - r, V, z - r, x + r, V + r * R.uniform(0.6, 1.4), z + r)

# ==== doors, and who stands where =====================================
door("rolls", -7.15, WD[0], "z", WD[1] - WD[0], G, H, "lo", -1)
door("waiting", 7.15, ED[0], "z", ED[1] - ED[0], G, H, "lo", 1)
door("petitions", 7.15, PD[0], "z", PD[1] - PD[0], G, H, "lo", 1)
door("court", -7.15, CD[0], "z", CD[1] - CD[0], F1, H, "lo", -1)
door("courtS", CW[0], ZA - 0.15, "x", CW[1] - CW[0], F1, H, "lo", 1)
door("steward", SR[0], 237.75, "x", SR[1] - SR[0], F1, H, "lo", -1)
door("stewardS", AW[0], ZA - 0.15, "x", AW[1] - AW[0], F1, H, "lo", 1)
door("wax", WR[0], 239.55, "x", WR[1] - WR[0], F1, H, "lo", 1)
door("tea", 11.75, TD[0], "z", TD[1] - TD[0], M, H, "lo", -1)
door("beds", 8.0, 239.05, "x", 1.1, M, H, "hi", -1)
door("vault", 11.72, VD[0], "z", VD[1] - VD[0], V, 2.13, "lo", -1, "iron")
anchor("keeper-hall", -3.05, G, 241.7, YAW["s"])
anchor("hall-roll", 0, G, 242.4, YAW["s"])

if __name__ == "__main__":
    print("""# The Hall at the head of Hall Square, written by tools/tower-hall.py: the
# nave, the rolls, the waiting room, the court, the wax room, the vault and
# what is under it, appended to the tower's plan. Don't edit by hand: run it
# again.
""")
    finish()
