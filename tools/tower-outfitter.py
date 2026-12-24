#!/usr/bin/env python3
"""The outfitter's on Hall Square (game/models/tower-outfitter.txt, appended to
the tower's plan).

2026-12-24: the shops get what the inn got. The outfitter's stands on the
square's south-east corner, along the canal's quay to the smithy, and behind
as far as the old houses there. In game metres (x east, y up, z north):

  M, the main range    x 16.5 .. 31.6, z 196.2 .. 203.2
  K, the back range    x 23.6 .. 31.6, z 203.2 .. 208.25

  ground (0.15)   the shop, open two storeys: counter, cutting table, the
                  cobbler's corner, the glass and its dais, coats hung on
                  pulleys overhead; the sorting room by the quay door, where
                  what comes down from the Tower is gone through; the dye room
  first (4.35)    the gallery round the shop's well (hats, boots, folded
                  linen); the button room; the loom room
  second (7.85)   the coats room, Isaura's own, the kitchen
  over the roof   a drying deck

  A body is 0.8 m wide outdoors, 0.5 m indoors, and 1.83 m tall.

  doors: door-outfitter-<name>; anchors: hearth-outfitter* (fires),
    candle-outfitter-*, wick-outfitter-*, keeper-outfitter*, outfitter-*

tools/tower-city.mjs leaves the old shop out and clears the ground (HOUSES);
game/client/outfitter.js holds its people, and its spots are these rooms'.

Run: python3 tools/tower-outfitter.py > game/models/tower-outfitter.txt
"""

from house_kit import *

begin("outfitter", 23)
G, F1, F2, TOP = 0.15, 4.35, 7.85, 11.2
X0, X1, Z0, Z1 = 16.5, 31.6, 196.2, 203.2       # M, outer
KX0, KZ1 = 23.6, 208.25                         # K, outer
W = 0.6
XA, XB, ZA, ZB = X0 + W, X1 - W, Z0 + W, Z1 - W  # M's inside: 17.1 31.0 196.8 202.6
KXA, KZA, KZ = KX0 + W, 202.8, KZ1 - W           # K's: 24.2 .. 31.0, 202.8 .. 207.65
PX = (25.6, 25.8)                               # the wall between the shop and the stair
H = 2.15
VOID = (18.4, 198.1, 24.3, 201.2)               # the shop's well
DYES = ["cloth", "green", "blue", "ochre", "linen", "wine", "purple", "leather"]
GOOD = ["blue", "purple", "wine", "green", "ochre", "cloth", "linen"]


# ==== what the shop is full of ========================================

def coat(x, y, z, face, m=None, trim=None, l=1.1, w=0.5, hook=0.12, open_=False, lined=None):
    """a coat on a hanger, its shoulders' top at y, its front to `face`"""
    m = m or pick(*GOOD)
    trim = trim or pick(*[c for c in ("ochre", "linen", "cloth", "leather", "gold") if c != m])
    t = At(x, y, z, face)
    if hook:
        t.box("iron", -0.006, 0.006, 0, hook, -0.006, 0.006)
    t.box(m, -w * 0.3, w * 0.3, -0.05, 0, -0.05, 0.05)
    t.box(m, -w * 0.46, w * 0.46, -0.13, -0.05, -0.055, 0.055)
    t.box(m, -w * 0.36, w * 0.36, -l * 0.55, -0.13, -0.06, 0.06)
    s = R.uniform(-0.015, 0.015)
    t.box(m, -w * 0.4 + s, w * 0.4 + s, -l, -l * 0.55, -0.07, 0.07)
    t.box(trim, -w * 0.41 + s, w * 0.41 + s, -l, -l + 0.05, -0.075, 0.075)
    for q in (-1, 1):
        e = -0.62 + R.uniform(-0.03, 0.03)
        t.box(m, q * w * 0.36, q * w * 0.53, e, -0.09, -0.045, 0.05)
        t.box(trim, q * w * 0.355, q * w * 0.54, e, e + 0.05, -0.05, 0.055)
    t.box(trim, -0.09, 0.09, -0.045, 0.025, -0.055, 0.062)
    if open_:
        t.box(lined or "linen", -0.035, 0.035, -l + 0.02, -0.05, 0.06, 0.066)
    else:
        t.box(trim, -0.012, 0.012, -l * 0.95, -0.05, 0.06, 0.072)
        for k in range(4):
            t.box("brass", 0.02, 0.04, -0.17 - k * 0.12, -0.15 - k * 0.12, 0.06, 0.07)


def gown(x, y, z, face, m=None, trim=None, l=1.3):
    """a long dress on a hanger"""
    m, trim = m or pick(*GOOD), trim or pick("ochre", "linen", "gold")
    t = At(x, y, z, face)
    t.box("iron", -0.006, 0.006, 0, 0.12, -0.006, 0.006)
    t.box(m, -0.2, 0.2, -0.1, 0, -0.045, 0.045)
    t.box(m, -0.14, 0.14, -0.42, -0.1, -0.055, 0.055)
    t.box(trim, -0.15, 0.15, -0.46, -0.41, -0.06, 0.06)
    for k in range(3):
        w = 0.17 + 0.045 * k
        t.box(m, -w, w, -l + (l - 0.44) * (1 - (k + 1) / 3) * 1.0, -l + (l - 0.44) * (1 - k / 3), -0.06 - 0.012 * k, 0.06 + 0.012 * k)
    t.box(trim, -0.27, 0.27, -l, -l + 0.07, -0.09, 0.09)
    t.box(trim, -0.02, 0.02, -0.4, -0.02, 0.045, 0.06)


def rack(x0, x1, z, y, h, things, along="x"):
    """a standing rail with `things` (functions of x, y, z, face) hung across it"""
    if along == "x":
        for x in (x0, x1):
            box("timber", x - 0.025, y, z - 0.025, x + 0.025, y + h + 0.06, z + 0.025)
            box("timber", x - 0.03, y, z - 0.24, x + 0.03, y + 0.06, z + 0.24)
        box("brass", x0, y + h, z - 0.014, x1, y + h + 0.028, z + 0.014)
    else:
        for x in (x0, x1):
            box("timber", z - 0.025, y, x - 0.025, z + 0.025, y + h + 0.06, x + 0.025)
            box("timber", z - 0.24, y, x - 0.03, z + 0.24, y + 0.06, x + 0.03)
        box("brass", z - 0.014, y + h, x0, z + 0.014, y + h + 0.028, x1)
    n = len(things)
    for i, f in enumerate(things):
        a = x0 + 0.12 + (x1 - x0 - 0.24) * (i + 0.5) / n + R.uniform(-0.02, 0.02)
        if along == "x":
            f(a, y + h - 0.09, z, pick("e", "w"))
        else:
            f(z, y + h - 0.09, a, pick("n", "s"))


def some(n, l=1.1):
    out_ = []
    for _ in range(n):
        if R.random() < 0.25:
            out_.append(lambda x, y, z, f: gown(x, y, z, f, l=1.3 if l > 1 else 1.0))
        else:
            q = l + R.uniform(-0.18, 0.12)
            out_.append(lambda x, y, z, f, q=q: coat(x, y, z, f, l=q))
    return out_


def bolt(x, y, z, l, along="x", m=None, r=0.075):
    """a roll of cloth lying down, its core's ends showing"""
    m = m or pick(*GOOD)
    k = r * 0.5
    c2 = pick(*[c for c in GOOD if c != m])
    if along == "x":
        box(m, x - l / 2, y, z - k, x + l / 2, y + 2 * r, z + k)
        box(m, x - l / 2, y + r - k, z - r, x + l / 2, y + r + k, z + r)
        for s in (-1, 1):
            box("oak", x + s * l / 2, y + r - 0.015, z - 0.015, x + s * (l / 2 + 0.02), y + r + 0.015, z + 0.015)
        if R.random() < 0.6:
            box(c2, x - l / 2 + 0.06, y - 0.001, z - r - 0.003, x - l / 2 + 0.09, y + 2 * r + 0.003, z + r + 0.003)
    else:
        box(m, x - k, y, z - l / 2, x + k, y + 2 * r, z + l / 2)
        box(m, x - r, y + r - k, z - l / 2, x + r, y + r + k, z + l / 2)
        for s in (-1, 1):
            box("oak", x - 0.015, y + r - 0.015, z + s * l / 2, x + 0.015, y + r + 0.015, z + s * (l / 2 + 0.02))


def bolts(t, w, ys, depth=0.4):
    """shelves of bolts end-on, and folded lengths"""
    h = ys[-1] + 0.42
    for a in (-w / 2, w / 2 - 0.05):
        t.box("timber", a, a + 0.05, 0, h, 0, depth)
    t.box("timber", -w / 2, w / 2, 0, h, 0, 0.02)
    t.box("timber", -w / 2 - 0.04, w / 2 + 0.04, h, h + 0.08, 0, depth + 0.05)
    n = max(1, round(w / 1.0))
    for i in range(1, n):
        a = -w / 2 + w * i / n
        t.box("timber", a - 0.02, a + 0.02, ys[0], h, 0, depth - 0.02)
    for y in ys:
        t.box("oak", -w / 2, w / 2, y - 0.03, y, 0, depth)
        a = -w / 2 + 0.1
        while a < w / 2 - 0.12:
            if min(abs(a - (-w / 2 + w * i / n)) for i in range(n + 1)) < 0.09:
                a += 0.05
                continue
            if R.random() < 0.66:  # rolls, two or three high
                r = 0.065
                for k in range(pick(1, 2, 2)):
                    m = pick(*GOOD)
                    q = depth - R.uniform(0.0, 0.05)
                    t.box(m, a - r, a + r, y + k * 0.13 + 0.03, y + k * 0.13 + 0.1, 0.03, q)
                    t.box(m, a - r * 0.55, a + r * 0.55, y + k * 0.13, y + k * 0.13 + 0.13, 0.03, q)
                    t.box("oak", a - 0.014, a + 0.014, y + k * 0.13 + 0.051, y + k * 0.13 + 0.079, q, q + 0.01)
                a += 0.145
            else:
                e = min(0.26, w / 2 - 0.08 - a)
                yy = y
                for k in range(pick(2, 3, 4, 5)):
                    d = R.uniform(0.035, 0.06)
                    t.box(pick(*DYES), a - 0.05, a + e - 0.05, yy, yy + d - 0.004, 0.04, depth - R.uniform(0.01, 0.06))
                    yy += d
                a += e + 0.05


def stack(x, y, z, n=4, w=0.34, d=0.28):
    """folded clothes"""
    for _ in range(n):
        h = R.uniform(0.03, 0.055)
        j = R.uniform(-0.015, 0.015)
        m = pick(*DYES)
        box(m, x - w / 2 + j, y, z - d / 2 + j, x + w / 2 + j, y + h - 0.004, z + d / 2 + j)
        if R.random() < 0.4:
            box(pick("linen", "ochre"), x - 0.02 + j, y + 0.004, z - d / 2 + j - 0.004, x + 0.02 + j, y + h, z + d / 2 + j + 0.004)
        y += h
    return y


def form(x, y, z, face, m="linen", trim="ochre", kind="coat", hat=None):
    """a tailor's dummy, dressed"""
    t = At(x, y, z, face)
    t.box("timber", -0.2, 0.2, 0, 0.03, -0.03, 0.03)
    t.box("timber", -0.03, 0.03, 0, 0.03, -0.2, 0.2)
    t.box("timber", -0.02, 0.02, 0.03, 0.8, -0.02, 0.02)
    c = "linen" if kind == "bare" else m
    t.box(c, -0.15, 0.15, 0.82, 1.0, -0.1, 0.1)
    t.box(c, -0.13, 0.13, 1.0, 1.14, -0.085, 0.085)
    t.box(c, -0.17, 0.17, 1.14, 1.36, -0.1, 0.11)
    t.box(c, -0.21, 0.21, 1.36, 1.46, -0.085, 0.085)
    t.box("linen", -0.05, 0.05, 1.46, 1.56, -0.045, 0.045)
    t.box("oak", -0.035, 0.035, 1.56, 1.61, -0.035, 0.035)
    if kind == "bare":
        for k in range(5):
            t.box("brass", R.uniform(-0.14, 0.1), R.uniform(-0.14, 0.1) + 0.014, 1.0 + 0.08 * k, 1.012 + 0.08 * k, 0.1, 0.115)
        t.box("ochre", -0.17, -0.02, 0.86, 1.4, 0.105, 0.118)  # half a front, pinned on
        return
    lo = 0.42 if kind == "coat" else 0.1
    t.box(m, -0.2, 0.2, lo + (0.82 - lo) * 0.45, 0.84, -0.13, 0.13)
    t.box(m, -0.24, 0.24, lo, lo + (0.82 - lo) * 0.45, -0.16, 0.16)
    t.box(trim, -0.245, 0.245, lo, lo + 0.05, -0.165, 0.165)
    t.box(trim, -0.155, 0.155, 0.99, 1.04, -0.105, 0.115)
    t.box("gold", -0.025, 0.025, 0.985, 1.045, 0.115, 0.125)
    t.box(trim, -0.014, 0.014, lo + 0.05, 1.44, 0.111, 0.122)
    for s in (-1, 1):
        t.box(m, s * 0.2, s * 0.29, 0.86, 1.45, -0.05, 0.06)
        t.box(trim, s * 0.195, s * 0.3, 0.86, 0.92, -0.055, 0.065)
    t.box(trim, -0.08, 0.08, 1.44, 1.52, -0.06, 0.06)
    if kind == "cloak":
        t.box(pick("wine", "green", "purple"), -0.3, 0.3, 0.25, 1.47, -0.2, -0.11)
    if hat:
        t.box(hat, -0.17, 0.17, 1.61, 1.63, -0.17, 0.17)
        t.box(hat, -0.09, 0.09, 1.63, 1.75, -0.09, 0.09)
        t.box(trim, -0.094, 0.094, 1.635, 1.66, -0.094, 0.094)


def basket(x, y, z, r=0.24, h=0.34, fill=None):
    rod("straw", x, y, z, y + h, r)
    for q in (0.3, 0.68, 0.97):
        rod("oak", x, y + h * q - 0.012, z, y + h * q + 0.012, r * 1.04)
    if fill == "clothes":
        for k in range(5):
            m = pick(*DYES)
            a, b = R.uniform(-r * 0.6, r * 0.3), R.uniform(-r * 0.6, r * 0.3)
            box(m, x + a, y + h, z + b, x + a + r * 0.8, y + h + R.uniform(0.04, 0.12), z + b + r * 0.7)
    elif fill:
        for k in range(7):
            a, b = R.uniform(-r * 0.6, r * 0.6), R.uniform(-r * 0.6, r * 0.6)
            m = fill if isinstance(fill, str) else pick(*fill)
            box(m, x + a - 0.055, y + h - 0.02, z + b - 0.055, x + a + 0.055, y + h + R.uniform(0.04, 0.09), z + b + 0.055)


def hank(x, y, z, m, l=0.42, along="x"):
    """a skein hung from y down"""
    if along == "x":
        for s in (-1, 1):
            box(m, x + s * 0.03, y - l, z - 0.03, x + s * 0.075, y, z + 0.03)
        box(m, x - 0.06, y - l - 0.035, z - 0.035, x + 0.06, y - l + 0.03, z + 0.035)
        box(m, x - 0.06, y - 0.03, z - 0.035, x + 0.06, y + 0.02, z + 0.035)
    else:
        for s in (-1, 1):
            box(m, x - 0.03, y - l, z + s * 0.03, x + 0.03, y, z + s * 0.075)
        box(m, x - 0.035, y - l - 0.035, z - 0.06, x + 0.035, y - l + 0.03, z + 0.06)
        box(m, x - 0.035, y - 0.03, z - 0.06, x + 0.035, y + 0.02, z + 0.06)


def hat(x, y, z, m=None):
    m = m or pick("leather", "wine", "green", "straw", "dark", "blue")
    r = R.uniform(0.14, 0.2)
    box(m, x - r, y, z - r * 0.7, x + r, y + 0.018, z + r * 0.7)
    box(m, x - r * 0.7, y, z - r, x + r * 0.7, y + 0.018, z + r)
    h = R.uniform(0.09, 0.16)
    box(m, x - 0.085, y + 0.018, z - 0.085, x + 0.085, y + h, z + 0.085)
    box(pick("ochre", "linen", "cloth"), x - 0.089, y + 0.02, z - 0.089, x + 0.089, y + 0.045, z + 0.089)
    if R.random() < 0.3:
        box(pick("cloth", "leaf", "wax"), x + 0.089, y + 0.03, z - 0.012, x + 0.1, y + h + 0.13, z + 0.012)


def shears(x, y, z, along="x", s=1.0):
    def b(m, p0, p1, q0, q1, h):
        if along == "x":
            box(m, x + p0 * s, y, z + q0 * s, x + p1 * s, y + h, z + q1 * s)
        else:
            box(m, x + q0 * s, y, z + p0 * s, x + q1 * s, y + h, z + p1 * s)
    b("pewter", 0, 0.2, 0.002, 0.026, 0.008)
    b("pewter", 0, 0.2, -0.026, -0.002, 0.012)
    for q in (-1, 1):
        b("iron", -0.15, 0, q * 0.012, q * 0.03, 0.012)
        b("iron", -0.17, -0.1, q * 0.05, q * 0.065, 0.012)
        b("iron", -0.18, -0.165, q * 0.012, q * 0.065, 0.012)
        b("iron", -0.1, -0.088, q * 0.012, q * 0.065, 0.012)


def fret(along, at, s, a0, a1, y, k, m, o=0.012):
    """a stepped-fret band on a face: a step and its hook, each cell 5 k wide, 4 k high"""
    n = max(1, round((a1 - a0) / (5 * k)))
    c = (a1 - a0) / n
    u = c / 5

    def b(p0, p1, q0, q1):
        if along == "x":
            box(m, p0, y + q0 * k, at, p1, y + q1 * k, at + s * o)
        else:
            box(m, at, y + q0 * k, p0, at + s * o, y + q1 * k, p1)
    for i in range(n):
        a = a0 + i * c
        b(a, a + 5 * u, 0, 0.6)
        b(a, a + u, 0.6, 1.5)
        b(a + u, a + 2 * u, 0.6, 2.4)
        b(a + 2 * u, a + 2.8 * u, 0.6, 4)
        b(a + 2.8 * u, a + 4.6 * u, 3.3, 4)
        b(a + 3.9 * u, a + 4.6 * u, 1.7, 3.3)
        b(a + 3.4 * u, a + 3.9 * u, 1.7, 2.3)


def cloth_down(along, at, s, c, w, y1, l, m, trim, band=True):
    """a length of cloth hung flat on a wall from y1 down, woven bands across it"""
    def b(mt, p0, p1, q0, q1, o0, o1):
        if along == "x":
            box(mt, p0, q0, at + s * o0, p1, q1, at + s * o1)
        else:
            box(mt, at + s * o0, q0, p0, at + s * o1, q1, p1)
    h = w / 2
    b("timber", c - h - 0.06, c + h + 0.06, y1, y1 + 0.04, 0.0, 0.05)
    b(m, c - h, c + h, y1 - l, y1, 0.008, 0.024)
    if band:
        for q, d in ((0.12, 0.03), (0.2, 0.012), (l - 0.24, 0.03), (l - 0.15, 0.012)):
            b(trim, c - h, c + h, y1 - q - d, y1 - q, 0.024, 0.029)
        k = w / 26
        if along == "x":
            fret("x", at + s * 0.024, s, c - h + 0.03, c + h - 0.03, y1 - l / 2 - 2 * k, k, trim, 0.006)
        else:
            fret("z", at + s * 0.024, s, c - h + 0.03, c + h - 0.03, y1 - l / 2 - 2 * k, k, trim, 0.006)
    for k in range(max(3, int(w / 0.05))):
        a = c - h + (k + 0.5) * w / max(3, int(w / 0.05))
        b(trim, a - 0.008, a + 0.008, y1 - l - 0.06, y1 - l, 0.012, 0.02)


# ==== the building ====================================================

# ---- floors
STAIR1 = (28.3, 198.0, 31.0, 202.6)
RECTS = [(XA, ZA, XB, ZB), (KXA, ZB, XB, KZ)]
box("stone", X0 + 0.05, 0, Z0 + 0.05, X1, G - 0.05, Z1)
box("stone", KX0, 0, Z1, X1, G - 0.05, KZ1 - 0.05)
floor(G, [(XA, ZA, PX[1], ZB)], [], thick=0.1)                  # boards in the shop, flags behind
flags(PX[1], ZA, XB, ZB, G=G)
flags(KXA, ZB, XB, KZ, G=G)
floor(F1, RECTS, [VOID, STAIR1])
floor(F2, RECTS, [STAIR1])
floor(TOP - 0.02, RECTS, [], thick=0.22)
beams(XA, VOID[0], ZA, ZB, F1 - 0.3)
beams(VOID[0], VOID[2], ZA, VOID[1], F1 - 0.3, 1.45)
beams(VOID[0], VOID[2], VOID[3], ZB, F1 - 0.3, 1.45)
beams(PX[1], 28.2, ZA, ZB, F1 - 0.3)
beams(KXA, XB, KZA, KZ, F1 - 0.3)
beams(XA, PX[0], ZA, ZB, F2 - 0.3, 1.45)
beams(PX[1], 28.2, ZA, ZB, F2 - 0.3)
beams(KXA, XB, KZA, KZ, F2 - 0.3)
beams(XA, PX[0], ZA, ZB, TOP - 0.24, 1.45, d=0.16)
beams(KXA, XB, KZA, KZ, TOP - 0.24, d=0.16)
# the well's edge beams, on four posts with brackets
for z in (VOID[1], VOID[3]):
    box("timber", VOID[0] - 0.12, F1 - 0.58, z - 0.1, VOID[2] + 0.12, F1 - 0.3, z + 0.1)
for x in (VOID[0], VOID[2]):
    box("timber", x - 0.1, F1 - 0.58, VOID[1], x + 0.1, F1 - 0.3, VOID[3])
for x in (VOID[0], VOID[2]):
    for z in (VOID[1], VOID[3]):
        s, q = (1 if x < 20 else -1), (1 if z < 199 else -1)
        box("timber", x - 0.09, F1, z - 0.09, x + 0.09, F2 - 0.3, z + 0.09)
        if x > 20 and z > 199:                                  # (none before the glass: a beam to the wall carries it)
            box("timber", x, F1 - 0.58, z - 0.1, PX[0], F1 - 0.3, z + 0.1)
            continue
        box("timber", x - 0.1, G, z - 0.1, x + 0.1, F1 - 0.58, z + 0.1)
        box("stone", x - 0.15, G, z - 0.15, x + 0.15, G + 0.22, z + 0.15)
        box("oak", x - 0.14, F1 - 0.76, z - 0.14, x + 0.14, F1 - 0.58, z + 0.14)
        for k in range(5):
            y, r = F1 - 0.58 - 0.11 * (k + 1), 0.62 - k * 0.11
            box("timber", x, y, z - 0.06, x + s * r, y + 0.11, z + 0.06)
            box("timber", x - 0.06, y, z, x + 0.06, y + 0.11, z + q * r)

# ---- the outer walls. windows: (a0, a1, y0, y1, curtain, arch)
WEST = [(197.25, 198.75, 0.75, 3.35, None, True), (201.55, 202.5, 1.05, 3.1, None, True),
        (197.4, 198.7, 5.0, 7.0, None, True), (201.0, 202.3, 5.0, 7.0, None, True),
        (197.5, 198.7, 8.7, 10.4, "blue", False), (200.8, 202.0, 8.7, 10.4, "blue", False)]
SOUTH = [(20.6, 22.2, 1.05, 3.35, None, True), (29.0, 30.3, 1.5, 3.2, None, True),
         (18.1, 19.5, 5.0, 7.0, None, True), (20.7, 22.1, 5.0, 7.0, None, True), (23.2, 24.6, 5.0, 7.0, None, True), (26.4, 27.6, 5.2, 6.9, "ochre", False), (29.0, 30.3, 5.2, 6.9, None, False),
         (18.2, 19.6, 8.7, 10.4, "purple", False), (22.4, 23.7, 8.7, 10.4, None, False), (24.2, 25.2, 8.7, 10.4, None, False), (26.4, 27.6, 8.8, 10.3, None, False), (29.0, 30.3, 8.8, 10.3, None, False)]
NORTH = [(27.75, 29.15, 1.5, 3.2, None, False), (27.7, 29.2, 5.0, 7.2, None, False), (27.8, 29.1, 8.8, 10.3, "green", False)]
FRONT = (199.4, 200.9, G, 2.85)
QUAY = (26.4, 27.5, G, G + H)
GROUND = 4.2
PLASTER = "fresco-ochre"                                          # the house is washed with what is left in the vats


def outer(x0, z0, x1, z1, holes, inside, paint=PLASTER):
    """stone to GROUND lined with limewash on its `inside`, plaster over it"""
    g = [h for h in holes if h[2] < GROUND]
    u = [h for h in holes if h[3] > GROUND]
    t = 0.05

    def two(m, y0, y1, hs):
        c = {"n": (x0, z1 - t, x1, z1), "s": (x0, z0, x1, z0 + t), "e": (x1 - t, z0, x1, z1), "w": (x0, z0, x0 + t, z1)}[inside]
        o = {"n": (x0, z0, x1, z1 - t), "s": (x0, z0 + t, x1, z1), "e": (x0, z0, x1 - t, z1), "w": (x0 + t, z0, x1, z1)}[inside]
        wall(m, *o, y0, y1, hs)
        wall("limewash", *c, y0, y1, hs)
    two("stone", 0, GROUND, g)
    two(paint, GROUND, TOP, u)


ho = lambda ws: [(w[0], w[1], w[2], w[3], w[5]) for w in ws]
outer(X0, Z0, XA, Z1, ho(WEST) + [(*FRONT, True)], "e")
outer(XA, Z0, X1, ZA, ho(SOUTH) + [QUAY], "n")
outer(KX0, KZ, X1, KZ1, ho(NORTH), "s")
outer(XB, ZA, X1, KZ, [], "w", "limewash")
outer(XA, ZB, KX0, Z1, [], "s", "limewash")
outer(KX0, ZB, KXA, KZ, [], "e", "limewash")
# within: the shop's east wall, the wall between the ranges
SDOOR = [(199.2, 200.3, G, G + H), (199.2, 200.3, F1, F1 + H), (199.2, 200.3, F2, F2 + H)]
KDOOR = [(26.1, 27.2, G, G + H), (26.1, 27.2, F1, F1 + H), (26.1, 27.2, F2, F2 + H)]
wall("limewash", PX[0], ZA, PX[1], ZB, 0, TOP, SDOOR)
wall("limewash", KXA, ZB, XB, KZA, 0, TOP, KDOOR)
for h in SDOOR:
    casing(PX[0], h[0], PX[1], h[1], h[2], h[3])
for h in KDOOR:
    casing(h[0], ZB, h[1], KZA, h[2], h[3])
for a0, a1, y0, y1, cur, ar in WEST:
    window(X0, a0, XA, a1, y0, y1, cur, 1, ar)
for a0, a1, y0, y1, cur, ar in SOUTH:
    window(a0, Z0, a1, ZA, y0, y1, cur, 1, ar)
for a0, a1, y0, y1, cur, ar in NORTH:
    window(a0, KZ, a1, KZ1, y0, y1, cur, -1, ar)
# a dado of boards round the shop, a painted fret over it
for (a0, a1) in ((XA, 20.6), (22.2, PX[0])):
    box("oak", a0, G, ZA, a1, G + 0.9, ZA + 0.025)
box("oak", XA, G, 201.55, XA + 0.025, G + 0.88, ZB)
box("oak", XA, G, ZB - 0.025, PX[0], G + 1.0, ZB)
for z0, z1 in ((ZA, 199.05), (200.45, ZB)):
    box("oak", PX[0] - 0.025, G, z0, PX[0], G + 1.0, z1)
fret("x", ZB, -1, XA, PX[0], 3.62, 0.06, "purple")
fret("x", ZA, 1, XA, PX[0], 3.62, 0.06, "purple")
fret("z", PX[0], -1, ZA, ZB, 3.62, 0.06, "purple")

# ==== outside =========================================================
# (the drains' stones, the string courses with the woven fret between them)
def band(y0, y1, o, m="trim"):
    box(m, X0 - o, y0, Z0 - o, X0, y1, Z1)
    box(m, X0, y0, Z0 - o, X1, y1, Z0)


for z0, z1 in ((Z0 - 0.06, FRONT[0]), (FRONT[1], Z1)):              # (the plinth, but for the doors)
    box("stone", X0 - 0.06, 0, z0, X0, 0.5, z1)
for x0, x1 in ((X0, QUAY[0]), (QUAY[1], X1)):
    box("stone", x0, 0, Z0 - 0.06, x1, 0.5, Z0)
band(GROUND - 0.1, GROUND + 0.06, 0.12)
band(GROUND + 0.62, GROUND + 0.72, 0.08)
band(F2 - 0.3, F2 - 0.16, 0.1)
band(TOP - 0.32, TOP - 0.05, 0.14)
band(TOP - 0.42, TOP - 0.32, 0.08)
box("fresco-blue", X0 - 0.02, GROUND + 0.06, Z0 - 0.02, X0, GROUND + 0.62, Z1)
box("fresco-blue", X0, GROUND + 0.06, Z0 - 0.02, X1, GROUND + 0.62, Z0)
fret("z", X0 - 0.02, -1, Z0, Z1, GROUND + 0.12, 0.11, "wax", 0.03)
fret("x", Z0 - 0.02, -1, X0, X1, GROUND + 0.12, 0.11, "wax", 0.03)
# quoins up the corner on the square
for k in range(28):
    y = 0.5 + k * 0.385
    if GROUND - 0.3 < y < GROUND + 0.7 or y > TOP - 0.7:
        continue
    q = 0.62 if k % 2 else 0.4
    box("trim", X0 - 0.045, y, Z0 - 0.045, X0, y + 0.35, Z0 + q)
    box("trim", X0, y, Z0 - 0.045, X0 + (1.02 - q), y + 0.35, Z0)


def surround(along, at, s, w):
    """a light's stone surround: sill, voussoirs or lintel, keystone"""
    a0, a1, y0, y1, _, ar = w

    def b(p0, p1, q0, q1, o, m="trim"):
        if along == "x":
            box(m, p0, q0, at, p1, q1, at + s * o)
        else:
            box(m, at, q0, p0, at + s * o, q1, p1)
    b(a0 - 0.14, a1 + 0.14, y0 - 0.13, y0, 0.14)
    for q in (a0 + 0.12, a1 - 0.24):
        b(q, q + 0.12, y0 - 0.3, y0 - 0.13, 0.09)
    h = y1 - (0.5 * (a1 - a0) if ar else 0)
    n = max(3, round((h - y0) / 0.32))
    for k in range(n):
        o = 0.2 if k % 2 else 0.13
        b(a0 - o, a0, y0 + (h - y0) * k / n, y0 + (h - y0) * (k + 1) / n - 0.008, 0.05)
        b(a1, a1 + o, y0 + (h - y0) * k / n, y0 + (h - y0) * (k + 1) / n - 0.008, 0.05)
    c = (a0 + a1) / 2
    if ar:
        r = (a1 - a0) / 2
        for k in range(12):
            t = math.pi * (k + 0.5) / 12
            p, q = c + math.cos(t) * (r + 0.09), h + math.sin(t) * (r + 0.09)
            b(p - 0.11, p + 0.11, q - 0.09, q + 0.09, 0.05 + 0.012 * (k % 2))
        b(c - 0.09, c + 0.09, y1 - 0.04, y1 + 0.27, 0.1)
    else:
        b(a0 - 0.2, a1 + 0.2, y1, y1 + 0.16, 0.08)
        b(a0 - 0.26, a1 + 0.26, y1 + 0.16, y1 + 0.22, 0.13)


for w in WEST:
    surround("z", X0, -1, w)
for w in SOUTH:
    surround("x", Z0, -1, w)
for w in NORTH[1:]:
    surround("x", KZ1, 1, w)


def shutters(along, at, s, w, m):
    """boards thrown open each side of a square light"""
    a0, a1, y0, y1 = w[:4]
    q = (a1 - a0) / 2
    for e, d in ((a0 - 0.02, -1), (a1 + 0.02, 1)):
        p0, p1 = sorted((e, e + d * q))

        def b(mt, u0, u1, v0, v1, o0, o1):
            if along == "x":
                box(mt, u0, v0, at + s * o0, u1, v1, at + s * o1)
            else:
                box(mt, at + s * o0, v0, u0, at + s * o1, v1, u1)
        b(m, p0, p1, y0, y1, 0.09, 0.12)
        for k in range(7):
            v = y0 + 0.1 + k * (y1 - y0 - 0.2) / 7
            b("timber", p0 + 0.05, p1 - 0.05, v, v + 0.05, 0.12, 0.132)
        for v in (y0 + 0.2, y1 - 0.28):
            b("iron", p0, p1, v, v + 0.03, 0.132, 0.14)


for w in WEST[4:]:
    shutters("z", X0, -1, w, "blue")
shutters("x", Z0, -1, SOUTH[7], "blue")


def awning(along, at, s, a0, a1, y, d, m, m2):
    """a striped cloth on iron arms, scalloped at its edge"""
    def b(mt, p0, p1, q0, q1, o0, o1):
        if along == "x":
            box(mt, p0, q0, at + s * o0, p1, q1, at + s * o1)
        else:
            box(mt, at + s * o0, q0, p0, at + s * o1, q1, p1)
    n = max(3, round((a1 - a0) / 0.28))
    for i in range(n):
        p0, p1 = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n
        c = m if i % 2 else m2
        for k in range(6):
            b(c, p0, p1, y - 0.11 * (k + 1), y - 0.11 * k + 0.02, d * k / 6, d * (k + 1) / 6 + 0.01)
        b(c, p0, p1, y - 0.66 - 0.17, y - 0.64, d - 0.012, d + 0.012)
        b(c, p0 + 0.05, p1 - 0.05, y - 0.66 - 0.23, y - 0.66 - 0.17, d - 0.012, d + 0.012)
    for p in (a0 + 0.03, a1 - 0.03):
        b("iron", p - 0.012, p + 0.012, y - 0.7, y - 0.676, 0, d)


def mends(along, at, s, a0, a1, y0, y1, holes, n, mats, r=0.7):
    """patches in a wall, ragged at their edges: brick where the wash has come
    off, limewash over a crack, the ends of old vats tried and left"""
    k = 0.11
    for _ in range(n):
        for _ in range(30):
            c, y = R.uniform(a0 + 0.3, a1 - 0.3), R.uniform(y0 + 0.25, y1 - 0.25)
            w, h = R.uniform(0.3, r), R.uniform(0.2, r * 0.7)
            if all(c + w < q[0] - 0.24 or c - w > q[1] + 0.24 or y + h < q[2] - 0.34 or y - h > q[3] + 0.3 for q in holes):
                break
        else:
            continue
        m = pick(*mats)
        for j in range(int(2 * h / k)):
            v = y - h + j * k
            e = w * math.sqrt(max(0.05, 1 - ((v + k / 2 - y) / h) ** 2)) * R.uniform(0.75, 1.1)
            f = w * math.sqrt(max(0.05, 1 - ((v + k / 2 - y) / h) ** 2)) * R.uniform(0.75, 1.1)
            p0, p1, q0, q1 = max(a0, c - e), min(a1, c + f), max(y0, v), min(y1, v + k)
            if q1 <= q0:
                continue
            if m == "brick":                                    # in courses, a joint between
                p, o = p0, 0.12 * (j % 2)
                while p < p1 - 0.05:
                    u = min(p1, p + 0.24 - o)
                    o = 0
                    g = [p, q0, at, u - 0.012, q1 - 0.012, at + s * 0.012] if along == "x" else [at, q0, p, at + s * 0.012, q1 - 0.012, u - 0.012]
                    box(m, *g)
                    p = u
            elif along == "x":
                box(m, p0, q0, at, p1, q1, at + s * 0.008)
            else:
                box(m, at, q0, p0, at + s * 0.008, q1, p1)


for along, at, a0, a1, ws in (("z", X0, Z0 + 0.7, Z1, WEST), ("x", Z0, X0 + 0.7, X1, SOUTH)):
    n = 1 if along == "z" else 2
    mends(along, at, -1, a0, a1, GROUND + 0.75, F2 - 0.32, ws + ([(199.1, 200.6, 4.9, 7)] if n == 1 else []), 4 * n, ("brick", "brick", "limewash", "fresco-red", "purple"))
    mends(along, at, -1, a0, a1, F2 - 0.14, TOP - 0.44, ws, 4 * n, ("brick", "limewash", "fresco-red", "blue"))
    mends(along, at, -1, a0, a1, 0.5, GROUND - 0.12, ws + ([(198.9, 201.4, 0, 4)] if n == 1 else [(17.4, 19.7, 0, 5), (25.9, 28.0, 0, 3)]), 3 * n, ("brick", "limewash", "limewash"))
# the town's yard, an iron rule let into the wall by the quay for anyone to try a cloth on, worn bright
box("trim", 22.72, 1.12, Z0 - 0.05, 24.08, 1.42, Z0)
box("iron", 22.86, 1.24, Z0 - 0.075, 23.94, 1.29, Z0 - 0.05)
for k in range(5):
    x = 22.88 + k * 0.26
    box("brass" if k in (0, 4) else "iron", x - 0.012, 1.19, Z0 - 0.085, x + 0.012, 1.34, Z0 - 0.05)
box("dark", 22.8, 1.155, Z0 - 0.054, 24.02, 1.163, Z0 - 0.05)               # (an older one under it, longer by a hand)
# the dyers try a colour on the wall before they trust a coat to it: years of daubs by the quay door
for r_ in range(6):
    for k in range(6):
        if R.random() < 0.82:
            x, y = 27.98 + k * 0.13 + R.uniform(-0.01, 0.01), 1.0 + r_ * 0.15 + R.uniform(-0.01, 0.01)
            box(pick("purple", "blue", "wine", "ochre", "green", "fresco-red", "fresco-blue", "fresco-ochre"), x, y, Z0 - 0.006, x + R.uniform(0.07, 0.11), y + R.uniform(0.06, 0.12), Z0)


awning("z", X0, -1, 197.0, 199.0, 4.02, 1.05, "wine", "linen")
awning("x", Z0, -1, 20.35, 22.45, 4.02, 0.8, "blue", "linen")
# the front door: jambs with a carved strip, a hood, the step
fz0, fz1 = FRONT[:2]
for a, b_ in ((fz0 - 0.3, fz0), (fz1, fz1 + 0.3)):
    box("trim", X0 - 0.14, 0, a, X0, 2.95, b_)
    box("stone", X0 - 0.2, 0, a - 0.04, X0, 0.42, b_ + 0.04)
    box("trim", X0 - 0.2, 2.95, a - 0.04, X0, 3.13, b_ + 0.04)
    for k in range(9):                                          # shuttles and shears cut in the jambs, painted
        y = 0.62 + k * 0.25
        c = (a + b_) / 2
        box("fresco-red" if k % 2 else "fresco-blue", X0 - 0.152, y, c - 0.07, X0 - 0.14, y + 0.09, c + 0.07)
        box("fresco-red" if k % 2 else "fresco-blue", X0 - 0.152, y + 0.035, c - 0.1, X0 - 0.14, y + 0.055, c + 0.1)
for k in range(4):
    box("trim" if k in (0, 3) else "stone", X0 - 0.55 + k * 0.1, 3.13 + k * 0.12, fz0 - 0.42 + k * 0.12, X0, 3.25 + k * 0.12, fz1 + 0.42 - k * 0.12)
box("stone", X0 - 0.02, 0, fz0, XA, G, fz1)
box("trim", X0 - 0.42, 0, fz0 - 0.1, X0 - 0.02, 0.16 + 0.03, fz1 + 0.1)
# the doors: two leaves, folded in
door("front", X0 + 0.3, fz0, "z", (fz1 - fz0) / 2, G, H, "lo", 1)
door("front-half", X0 + 0.3, (fz0 + fz1) / 2, "z", (fz1 - fz0) / 2, G, H, "hi", 1)
box("timber", X0 + 0.24, G + H, fz0, X0 + 0.36, G + H + 0.07, fz1)
for k in range(5):                                              # the light over them, leaded
    z = fz0 + 0.25 + k * 0.25
    box("iron", X0 + 0.294, G + H + 0.07, z - 0.006, X0 + 0.306, 2.85 - 0.75 * (1 - math.sqrt(max(0, 1 - ((z - (fz0 + fz1) / 2) / 0.75) ** 2))), z + 0.006)
# the sign: a gilt boot on a blue board off an iron arm; gilt shears over the door
sz, sy = 199.0, 5.1
box("iron", X0 - 1.35, sy + 0.95, sz - 0.02, X0, sy + 1.0, sz + 0.02)
for k in range(6):
    box("iron", X0 - 0.1 * k - 0.12, sy + 1.35 - k * 0.065, sz - 0.018, X0 - 0.1 * k, sy + 1.4 - k * 0.065, sz + 0.018)
for x in (X0 - 0.42, X0 - 1.18):
    box("iron", x - 0.01, sy + 0.82, sz - 0.01, x + 0.01, sy + 0.95, sz + 0.01)
box("timber", X0 - 1.3, sy, sz - 0.035, X0 - 0.3, sy + 0.84, sz + 0.035)
for s in (-1, 1):
    c, z0, z1 = X0 - 0.8, sz + s * 0.035, sz + s * 0.06
    box("blue", X0 - 1.25, sy + 0.05, z0, X0 - 0.35, sy + 0.79, sz + s * 0.045)
    box("gold", c - 0.02, sy + 0.3, z0, c + 0.2, sy + 0.7, z1)
    box("gold", c - 0.04, sy + 0.64, z0, c + 0.22, sy + 0.72, z1 + s * 0.006)
    box("gold", c - 0.24, sy + 0.16, z0, c + 0.2, sy + 0.32, z1)
    box("gold", c - 0.3, sy + 0.16, z0, c - 0.24, sy + 0.25, z1)
    box("gold", c + 0.1, sy + 0.1, z0, c + 0.2, sy + 0.16, z1)
    box("wine", c - 0.02, sy + 0.5, z1, c + 0.2, sy + 0.53, z1 + s * 0.004)
cz = 199.85                                                     # the shears, wide open, on the wall between the first floor's lights
for k in range(16):
    f = k / 15
    for s in (-1, 1):
        q = s * (0.02 + f * 0.36)
        box("gold", X0 - 0.09, 5.75 + f * 1.05, cz + q - 0.045, X0 - 0.05, 5.75 + f * 1.05 + 0.08, cz + q + 0.045)
        if k < 8:
            box("gold", X0 - 0.09, 5.72 - f * 1.0, cz - q * 0.8 - 0.04, X0 - 0.05, 5.8 - f * 1.0, cz - q * 0.8 + 0.04)
for s in (-1, 1):                                               # their bows
    for k in range(12):
        a = 2 * math.pi * k / 12
        p, q = cz + s * 0.27 + math.cos(a) * 0.14, 5.16 + math.sin(a) * 0.14
        box("gold", X0 - 0.09, q - 0.035, p - 0.035, X0 - 0.05, q + 0.035, p + 0.035)
box("brass", X0 - 0.1, 5.7, cz - 0.05, X0 - 0.04, 5.82, cz + 0.05)
box("fresco-blue", X0 - 0.012, 4.98, cz - 0.62, X0, 6.95, cz + 0.62)
# dyed lengths out to dry on poles over the quay and the square
for i, (x, y) in enumerate(((17.3, 10.75), (20.4, 10.75), (21.0, 7.25), (25.6, 7.25), (28.3, 10.75))):
    box("timber", x - 0.025, y, Z0 - 1.5, x + 0.025, y + 0.05, Z0)
    for k in range(3):
        m = ["purple", "wine", "blue", "ochre", "green", "cloth"][(i * 2 + k) % 6]
        z = Z0 - 0.32 - k * 0.42
        l = R.uniform(1.4, 2.3)
        for j in range(3):                                      # hanging in folds
            box(m, x - 0.05 - 0.02 * (j % 2), y - l + R.uniform(0, 0.08), z - 0.17 + j * 0.115, x - 0.03 - 0.02 * (j % 2) + 0.02, y + 0.06, z - 0.055 + j * 0.115)
            box(m, x + 0.03 + 0.02 * (j % 2), y - l * 0.8, z - 0.17 + j * 0.115, x + 0.05 + 0.02 * (j % 2), y + 0.06, z - 0.055 + j * 0.115)
for z, y in ((202.65, 10.9), (199.4, 10.9)):
    box("timber", X0 - 1.3, y, z - 0.025, X0, y + 0.05, z + 0.025)
    for k in range(2):
        m = ["wine", "purple", "ochre", "blue"][(k + (2 if z < 200 else 0)) % 4]
        x = X0 - 0.35 - k * 0.45
        l = R.uniform(1.2, 1.9)
        for j in range(3):
            box(m, x - 0.17 + j * 0.115, y - l + R.uniform(0, 0.08), z - 0.05, x - 0.055 + j * 0.115, y + 0.06, z - 0.03)
            box(m, x - 0.17 + j * 0.115, y - l * 0.75, z + 0.03, x - 0.055 + j * 0.115, y + 0.06, z + 0.05)


def pots(along, at, s, a0, a1, y):
    """dye plants in a window box: woad's yellow, madder's green, weld"""
    a = a0
    if along == "x":
        box("timber", a0, y - 0.34, at + s * 0.15, a1, y - 0.14, at + s * 0.38)
    else:
        box("timber", at + s * 0.15, y - 0.34, a0, at + s * 0.38, y - 0.14, a1)
    while a < a1 - 0.08:
        h, w = R.uniform(0.08, 0.26), R.uniform(0.06, 0.12)
        o = R.uniform(0.18, 0.26)
        for (m, q0, q1, e) in (("leaf", -0.15, h - 0.1, 0.0), (pick("ochre", "ochre", "purple", "cloth"), h - 0.1, h - 0.05, 0.02)):
            if along == "x":
                box(m, a + e, y + q0, at + s * o, min(a1, a + w - e), y + q1, at + s * (o + 0.1))
            else:
                box(m, at + s * o, y + q0, a + e, at + s * (o + 0.1), y + q1, min(a1, a + w - e))
        a += w


for w in (WEST[2], WEST[3]):
    pots("z", X0, -1, w[0], w[1], w[2])
for w in (SOUTH[2], SOUTH[3], SOUTH[5], SOUTH[8], SOUTH[10]):
    pots("x", Z0, -1, w[0], w[1], w[2])
# by the door: a dummy in a cloak, a bench of bargains, a basket of remnants
form(X0 - 0.5, 0.16, 201.55, "w", "green", "ochre", "cloak", "leather")
bench(X0 - 0.38, 0.16, 202.45, 1.2, "z")
stack(X0 - 0.38, 0.62, 202.2, 5)
stack(X0 - 0.38, 0.62, 202.7, 3)
rack(197.25, 198.75, X0 - 0.55, 0.16, 1.45, some(8, 0.95), "z")
basket(X0 - 0.4, 0.16, 196.75, 0.24, 0.36, GOOD)
# lanterns
for z in (fz0 - 0.55, fz1 + 0.42):
    box("iron", X0 - 0.38, 2.75, z - 0.015, X0, 2.79, z + 0.015)
    lantern(X0 - 0.36, 2.76, z, 2.38)
for x in (QUAY[0] - 0.4, 23.0):
    box("iron", x - 0.015, 2.75, Z0 - 0.38, x + 0.015, 2.79, Z0)
    lantern(x, 2.76, Z0 - 0.36, 2.38)
# the quay door: a hood, a hoist over it with a bale on the rope, bales and the carter's barrow
qx0, qx1 = QUAY[:2]
for a, b_ in ((qx0 - 0.24, qx0), (qx1, qx1 + 0.24)):
    box("trim", a, 0, Z0 - 0.1, b_, H + G + 0.05, Z0)
box("trim", qx0 - 0.32, H + G, Z0 - 0.2, qx1 + 0.32, H + G + 0.2, Z0)
box("stone", qx0, 0, Z0 - 0.02, qx1, G, ZA)
box("trim", qx0 - 0.1, 0, Z0 - 0.4, qx1 + 0.1, 0.12, Z0 - 0.02)
door("quay", qx0, Z0 + 0.3, "x", qx1 - qx0, G, H, "lo", 1)
hx = 25.2
box("timber", hx - 0.09, 10.55, Z0 - 1.45, hx + 0.09, 10.8, Z0)
for k in range(6):
    box("timber", hx - 0.06, 9.95 + k * 0.1, Z0 - 0.16 - k * 0.15, hx + 0.06, 10.06 + k * 0.1, Z0 - k * 0.15)
box("iron", hx - 0.05, 10.3, Z0 - 1.36, hx + 0.05, 10.55, Z0 - 1.16)
box("straw", hx - 0.012, 3.95, Z0 - 1.272, hx + 0.012, 10.3, Z0 - 1.248)
box("linen", hx - 0.36, 3.3, Z0 - 1.5, hx + 0.36, 3.8, Z0 - 1.02)
for q in (-0.2, 0.2):
    box("cloth", hx + q - 0.015, 3.29, Z0 - 1.51, hx + q + 0.015, 3.81, Z0 - 1.01)
box("straw", hx - 0.2, 3.8, Z0 - 1.27, hx + 0.2, 3.95, Z0 - 1.25)
for x, y, m in ((24.55, 0.16, "linen"), (25.3, 0.16, "straw"), (24.95, 0.6, "linen")):
    box(m, x - 0.34, y, Z0 - 0.62, x + 0.34, y + 0.44, Z0 - 0.12)
    for q in (-0.18, 0.18):
        box("cloth", x + q - 0.012, y - 0.002, Z0 - 0.632, x + q + 0.012, y + 0.452, Z0 - 0.112)
bx = 28.5                                                       # the barrow, tipped on its legs
box("timber", bx - 0.55, 0.5, Z0 - 0.95, bx + 0.55, 0.56, Z0 - 0.3)
for z in (Z0 - 0.95, Z0 - 0.34):
    box("oak", bx - 0.55, 0.56, z, bx + 0.55, 0.78, z + 0.04)
    box("timber", bx + 0.5, 0.5, z, bx + 1.1, 0.55, z + 0.04)
for z in (Z0 - 0.92, Z0 - 0.4):
    box("timber", bx + 0.4, 0.16, z, bx + 0.46, 0.5, z + 0.06)
for k in range(12):
    a = 2 * math.pi * k / 12
    box("iron", bx - 0.5 + math.cos(a) * 0.24 - 0.06, 0.42 + math.sin(a) * 0.24 - 0.06, Z0 - 0.66, bx - 0.5 + math.cos(a) * 0.24 + 0.06, 0.42 + math.sin(a) * 0.24 + 0.06, Z0 - 0.6)
box("oak", bx - 0.7, 0.4, Z0 - 0.65, bx - 0.3, 0.44, Z0 - 0.61)
box("linen", bx - 0.35, 0.56, Z0 - 0.85, bx + 0.2, 0.86, Z0 - 0.45)

# ---- the roof: M's slopes along the quay, K's gable behind, a drying deck
RISE, EAVE = 0.25, 0.42
mz, half = (Z0 + Z1) / 2, (Z1 - Z0) / 2 + EAVE
ROWS = 13


def course(axis, lo, hi, c0, c1, y, cuts=()):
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


DORM = [(18.9, 0.95), (28.6, 0.95)]
for i in range(ROWS):
    y = TOP - 0.05 + i * RISE
    run = half / ROWS
    for s in (-1, 1):
        c0, c1 = mz + s * (half - i * run), mz + s * (half - (i + 1) * run - 0.2)
        lo, hi = min(c0, c1), max(c0, c1)
        cuts = []
        if s > 0:
            hi = min(hi, Z1)
        elif 2 <= i <= 6:
            cuts = [(x - w, 190, x + w, mz) for x, w in DORM]
        if hi - lo > 0.02:
            course("x", X0 - 0.35, X1, lo, hi, y, cuts)
yr = TOP - 0.05 + ROWS * RISE
x = X0 - 0.35
while x < X1:
    box("roof", x, yr - 0.12, mz - 0.17, min(X1, x + 0.42), yr + 0.1 - pick(0, 0.015), mz + 0.17)
    x += 0.42
km, kh = (KX0 + X1) / 2, (X1 - KX0) / 2
for i in range(ROWS):
    y = TOP - 0.05 + i * RISE
    zin = mz + half - (y - TOP) / (ROWS * RISE) * half - 0.4
    for s in (-1, 1):
        r = kh / ROWS
        c0, c1 = km + s * (kh - i * r), km + s * (kh - (i + 1) * r - 0.2)
        course("z", zin, KZ1 + 0.3, min(c0, c1), max(c0, c1), y)
box("roof", km - 0.17, yr - 0.12, mz + 0.4, km + 0.17, yr + 0.1, KZ1 + 0.3)
for i in range(ROWS):                                           # the gables
    y = TOP + i * RISE - 0.05
    w = half - EAVE - (i + 1) * half / ROWS + 0.24
    if w > 0.05:
        for z0, z1 in ([(mz - w, mz + w)] if not 3 <= i <= 6 else [(mz - w, mz - 0.5), (mz + 0.5, mz + w)]):
            box(PLASTER, X0, y, z0, X0 + 0.4, y + RISE, z1)
        box("limewash", X1 - 0.3, y, mz - w, X1, y + RISE, mz + w)
    for s in (-1, 1):
        c = mz + s * (half - (i + 0.5) * half / ROWS)
        if c + 0.2 < Z1 + 0.02:
            box("timber", X0 - 0.38, y - 0.14, c - 0.2, X0 - 0.3, y + 0.18, c + 0.2)
    w = kh - (i + 1) * kh / ROWS + 0.15
    if w > 0.05:
        box("limewash", km - w, y, KZ1 - 0.4, km + w, y + RISE, KZ1)
box("lit", X0 + 0.26, TOP + 0.7, mz - 0.5, X0 + 0.3, TOP + 1.7, mz + 0.5)
box("timber", X0 + 0.2, TOP + 0.7, mz - 0.03, X0 + 0.34, TOP + 1.7, mz + 0.03)
box("timber", X0 + 0.2, TOP + 1.17, mz - 0.5, X0 + 0.34, TOP + 1.22, mz + 0.5)
for x, w in DORM:
    y0, zf, ht = TOP + 2 * RISE - 0.05, mz - half + 2 * half / ROWS + 0.12, 1.3
    wall("limewash", x - w + 0.1, zf, x + w - 0.1, zf + 0.15, y0, y0 + ht, [(x - 0.45, x + 0.45, y0 + 0.28, y0 + 1.12)])
    for s in (-1, 1):
        box("limewash", x + s * (w - 0.1), y0, zf, x + s * (w - 0.22), y0 + ht, zf + 1.6)
        box("timber", x + s * (w - 0.1), y0, zf - 0.03, x + s * (w - 0.24), y0 + ht, zf)
    box("glass", x - 0.45, y0 + 0.28, zf + 0.07, x + 0.45, y0 + 1.12, zf + 0.085)
    box("timber", x - 0.03, y0 + 0.28, zf + 0.04, x + 0.03, y0 + 1.12, zf + 0.12)
    box("timber", x - 0.45, y0 + 0.68, zf + 0.04, x + 0.45, y0 + 0.73, zf + 0.12)
    box("timber", x - 0.52, y0 + 0.2, zf - 0.05, x + 0.52, y0 + 0.28, zf + 0.1)
    for k in range(6):
        for s in (-1, 1):
            e = w + 0.1
            box("roof", x + s * (e - k * e / 6), y0 + ht + k * 0.15 - 0.03, zf - 0.2, x + s * (e - (k + 1) * e / 6 - 0.08), y0 + ht + k * 0.15 + 0.13, zf + 1.7 + k * 0.17)
        ww = w - 0.05 - k * (w + 0.1) / 6
        if ww > 0.05:
            box("limewash", x - ww, y0 + ht + k * 0.15 - 0.03, zf, x + ww, y0 + ht + k * 0.15 + 0.12, zf + 0.15)
# chimneys: the shop's stove, the dye room's coppers
for x, z, top in ((25.3, 197.75, 15.9), (30.6, 205.4, 16.4)):
    box("brick", x - 0.42, TOP + 0.6, z - 0.4, x + 0.42, top, z + 0.4)
    box("trim", x - 0.5, top - 0.3, z - 0.48, x + 0.5, top - 0.15, z + 0.48)
    for s in (-1, 1):
        rod("roof", x + s * 0.2, top, z, top + 0.45, 0.15)
        rod("dark", x + s * 0.2, top + 0.45, z, top + 0.46, 0.1)
# the drying deck: posts off the slopes, boards, a rail, lines of cloth
DX0, DX1, DZ0, DZ1, DY = 20.2, 24.6, 197.9, 201.5, yr + 0.55
for x in (DX0 + 0.1, (DX0 + DX1) / 2, DX1 - 0.1):
    for z in (DZ0 + 0.1, DZ1 - 0.1):
        box("timber", x - 0.07, TOP + 1.4, z - 0.07, x + 0.07, DY + 2.3, z + 0.07)
    box("timber", x - 0.06, DY + 2.2, DZ0, x + 0.06, DY + 2.3, DZ1)
    box("timber", x - 0.06, DY - 0.22, DZ0 - 0.1, x + 0.06, DY - 0.06, DZ1 + 0.1)
n = 16
for k in range(n):
    z = DZ0 + (DZ1 - DZ0) * k / n
    box("boards" if k % 3 else "oak", DX0, DY - 0.06, z, DX1, DY - pick(0, 0.006), z + (DZ1 - DZ0) / n - 0.012)
rail(DX0, DZ0, DX1, DZ0, DY)
rail(DX0, DZ1, DX1, DZ1, DY)
rail(DX0, DZ0, DX0, DZ1, DY)
rail(DX1, DZ0, DX1, DZ1, DY)
for i, z in enumerate((198.5, 199.3, 200.1, 200.9)):
    box("straw", DX0 + 0.1, DY + 2.14, z - 0.008, DX1 - 0.1, DY + 2.156, z + 0.008)
    x = DX0 + 0.3
    while x < DX1 - 0.6:
        w = R.uniform(0.5, 1.0)
        w = min(w, DX1 - 0.25 - x)
        m = pick("purple", "wine", "blue", "ochre", "linen", "green", "cloth")
        l = R.uniform(1.0, 1.75)
        k = max(2, int(w / 0.16))
        for j in range(k):
            o = 0.018 if j % 2 else -0.018
            box(m, x + w * j / k, DY + 2.16 - l + R.uniform(0, 0.07), z + o - 0.012, x + w * (j + 1) / k, DY + 2.17, z + o + 0.012)
        x += w + R.uniform(0.08, 0.3)
# the taller house behind: what of its side stands over our roof is plastered, with two shut lights
wall("limewash", X0 + 0.02, Z1 - 0.12, 23.6, Z1 + 0.02, TOP - 0.2, 18.5)
for k in range(20):                                             # its side over the back range, up to its own eave's slope
    z = Z1 + k * 0.25
    box("limewash", 23.58, TOP - 0.4, z, 23.72, 18.5 - k * 0.075, z + 0.25)
for y in (TOP + 2.6, 16.9):
    box("trim", X0, y, Z1 - 0.2, 23.62, y + 0.16, Z1 - 0.12)
for x in (18.6, 21.4):
    box("timber", x - 0.42, 14.75, Z1 - 0.19, x + 0.42, 16.25, Z1 - 0.12)
    for k in range(8):
        box("green", x - 0.36, 14.85 + k * 0.17, Z1 - 0.21, x + 0.36, 14.97 + k * 0.17, Z1 - 0.19)
    box("trim", x - 0.55, 14.6, Z1 - 0.3, x + 0.55, 14.74, Z1 - 0.12)

# ==== the stairs ======================================================
SX0, SXM, SX1 = 28.3, 29.65, 31.0
rise = 0.175
for y0, n in ((G, 12), (F1, 10)):
    e = flight(SXM, SX1, 198.0, 1, y0, n, rise)
    yl = y0 + n * rise
    box("timber", SX0, yl - 0.2, e, SX1, yl - 0.03, ZB)
    for k in range(4):
        z = e + (ZB - e) * k / 4
        box("boards" if k % 2 else "oak", SX0, yl - 0.03, z, SX1, yl, z + (ZB - e) / 4 - 0.004)
    flight(SX0, SXM, e, -1, yl, n, rise)
    banister(SXM + 0.05, 198.0, 1, y0, n, rise)
    banister(SXM - 0.05, e, -1, yl, n, rise)
    banister(SX0 + 0.05, e, -1, yl, n, rise)
    rail(SX0 + 0.05, e, SX0 + 0.05, ZB - 0.02, yl, (True, False))
rail(SX0 - 0.02, 198.0, SX0 - 0.02, ZB, F1, (True, False))
rail(SX0 - 0.02, 198.0, SX0 - 0.02, ZB, F2, (True, False))
rail(SXM + 0.05, 197.98, SX1 - 0.02, 197.98, F2)
for y in (F1, F2):
    cloth_down("x", ZB - 0.0, -1, 29.65, 1.5, y + 2.75, 1.9, "wine" if y == F1 else "blue", "ochre")

# ==== the ground floor: the shop ======================================
C = 0.25
# the counter: panelled, brass rule let into its top, a yard of cloth being measured
CX0, CX1, CZ0, CZ1 = 19.7, 22.9, 200.95, 201.5
box("timber", CX0, G, CZ0 + 0.05, CX1, G + 0.94, CZ1 - 0.03)
box("oak", CX0 - 0.05, G + 0.94, CZ0, CX1 + 0.05, G + 1.0, CZ1 + 0.03)
for i in range(5):
    a, b_ = CX0 + (CX1 - CX0) * i / 5 + 0.05, CX0 + (CX1 - CX0) * (i + 1) / 5 - 0.05
    box("oak", a, G + 0.12, CZ0 + 0.03, b_, G + 0.86, CZ0 + 0.05)
    box(["purple", "ochre", "blue", "ochre", "purple"][i], a + 0.09, G + 0.21, CZ0 + 0.022, b_ - 0.09, G + 0.77, CZ0 + 0.03)
    fret("x", CZ0 + 0.022, -1, a + 0.11, b_ - 0.11, G + 0.42, 0.035, "wax", 0.006)
box("brass", CX0 + 0.1, G + 1.0, CZ0 + 0.04, CX1 - 0.1, G + 1.004, CZ0 + 0.07)
for k in range(30):
    x = CX0 + 0.1 + k * 0.1
    box("dark", x, G + 1.004, CZ0 + 0.04, x + 0.006, G + 1.008, CZ0 + (0.07 if k % 5 else 0.09))
q = G + 1.0
bolt(20.5, q + 0.005, 201.26, 0.8, "x", "purple", 0.08)
box("purple", 20.1, q, 200.96, 20.9, q + 0.008, 201.22)
box("purple", 20.1, q - 0.36, 200.94, 20.9, q + 0.006, 200.95)
shears(21.25, q, 201.2)
book(21.75, q, 201.22, True)
candle(22.2, q, 201.3, True)
box("brass", 22.42, q, 201.1, 22.74, q + 0.02, 201.35)          # the scales she weighs thread on
box("brass", 22.57, q + 0.02, 201.22, 22.59, q + 0.34, 201.24)
box("brass", 22.42, q + 0.32, 201.222, 22.74, q + 0.335, 201.238)
for s, d in ((-1, 0.1), (1, 0.14)):
    box("brass", 22.58 + s * 0.15 - 0.05, q + d, 201.18, 22.58 + s * 0.15 + 0.05, q + d + 0.012, 201.28)
    box("iron", 22.58 + s * 0.15 - 0.002, q + d, 201.228, 22.58 + s * 0.15 + 0.002, q + 0.32, 201.232)
hank(22.43, q + 0.18, 201.23, "wine", 0.05)
for k in range(6):
    box("ochre", 19.8 + 0.055 * k, q, 201.12, 19.84 + 0.055 * k, q + 0.1 + 0.012 * (k % 3), 201.16)  # a pincushion's row of spools
# the shelves behind it
bolts(At(21.3, G, ZB, "s"), 3.6, (0.1, 0.55, 1.0, 1.45, 1.9, 2.35, 2.8), 0.36)
# a ladder on a rail along them
box("iron", 19.5, 3.0, ZB - 0.44, 23.1, 3.03, ZB - 0.41)
for x in (19.55, 19.9):
    for k in range(14):
        box("oak", x - 0.018, G + k * 0.21, ZB - 0.66 + k * 0.017, x + 0.018, G + (k + 1) * 0.21, ZB - 0.62 + k * 0.017)
for k in range(1, 11):
    box("oak", 19.55, G + k * 0.27, ZB - 0.655 + k * 0.021, 19.9, G + k * 0.27 + 0.03, ZB - 0.615 + k * 0.021)
anchor("keeper-outfitter", 21.4, G, 201.87, YAW["s"])
rug(18.2, 199.35, 19.9, 200.75, G, "blue", "ochre", "wine")
rug(20.6, 199.45, 24.6, 200.65, G, "wine", "linen", "purple")
# the cutting table: a coat laid out in pieces on brown cloth, chalk, a yard stick, weights
TX, TZ_ = 21.3, 198.45
table(TX, G, TZ_, 2.9, 0.98, "x", False)
ty = G + 0.76
box("blue", TX - 1.2, ty, TZ_ - 0.42, TX + 0.55, ty + 0.006, TZ_ + 0.4)
for (a0, a1, b0, b1) in ((-1.1, -0.72, -0.36, 0.3), (-0.62, -0.3, -0.36, 0.34), (-0.2, 0.0, -0.3, 0.2), (0.1, 0.3, -0.34, 0.18)):
    box("linen", TX + a0, ty + 0.006, TZ_ + b0, TX + a1, ty + 0.01, TZ_ + b1)
    box("wax", TX + a0 - 0.02, ty + 0.006, TZ_ + b0 - 0.02, TX + a0 - 0.012, ty + 0.0095, TZ_ + b1 + 0.02)
    box("wax", TX + a0 - 0.02, ty + 0.006, TZ_ + b1 + 0.012, TX + a1 + 0.02, ty + 0.0095, TZ_ + b1 + 0.02)
    box("iron", TX + (a0 + a1) / 2 - 0.03, ty + 0.01, TZ_ + b0 + 0.05, TX + (a0 + a1) / 2 + 0.03, ty + 0.04, TZ_ + b0 + 0.11)
shears(TX + 0.42, ty + 0.006, TZ_ + 0.28, "x", 1.3)
box("oak", TX - 1.15, ty + 0.01, TZ_ + 0.41, TX + 0.0, ty + 0.02, TZ_ + 0.45)
for k in range(4):
    bolt(TX + 1.0, ty + (0.13 if k == 3 else 0), TZ_ - 0.3 + k * 0.17 if k < 3 else TZ_ - 0.2, 0.7, "x")
stack(TX + 0.95, ty, TZ_ + 0.32, 3, 0.3, 0.24)
candle(TX + 0.62, ty, TZ_ - 0.3, True)
box("wax", TX + 0.3, ty + 0.006, TZ_ + 0.33, TX + 0.35, ty + 0.02, TZ_ + 0.36)
box("wine", TX - 1.36, ty, TZ_ - 0.4, TX - 1.27, ty + 0.06, TZ_ - 0.31)
for k in range(7):
    box("pewter", TX - 1.35 + 0.011 * k, ty + 0.06, TZ_ - 0.39 + 0.012 * ((k * 3) % 6), TX - 1.346 + 0.011 * k + 0.001, ty + 0.095, TZ_ - 0.385 + 0.012 * ((k * 3) % 6))
for k in range(34):                                             # snippets and thread underfoot
    x, z = R.uniform(19.4, 23.2), R.uniform(197.5, 199.3)
    s = R.uniform(0.015, 0.05)
    box(pick(*GOOD), x, G, z, x + s * pick(1, 2), G + 0.004, z + s)
basket(TX - 1.0, G, TZ_ + 0.05, 0.2, 0.28, GOOD)                # under it, the cabbage: what is left of other people's cloth
basket(TX + 0.05, G, TZ_ - 0.05, 0.2, 0.28, "linen")
# the south wall: low shelves of folded things and boots under the lights, a rail of coats
for x0, x1 in ((17.95, 19.75), (20.45, 22.3)):
    t = At((x0 + x1) / 2, G, ZA, "n")
    w = x1 - x0
    t.box("timber", -w / 2, w / 2, 0, 0.05, 0, 0.36)
    for y in (0.4, 0.82):
        t.box("oak", -w / 2, w / 2, y - 0.035, y, 0, 0.38)
    for a in (-w / 2, w / 2 - 0.04, -0.02):
        t.box("timber", a, a + 0.04, 0, 0.8, 0, 0.36)
    for k in range(4):
        bx_, bz_ = t.p(-w / 2 + 0.26 + k * (w - 0.52) / 3, 0.19)
        boots(bx_, G + 0.05, bz_, "n")
        stack(bx_, G + 0.4, bz_, pick(3, 4, 5), 0.32, 0.26)
        if k % 2 == 0:
            stack(bx_, G + 0.82, bz_, pick(2, 3), 0.3, 0.26)
        else:
            hat(bx_, G + 0.82, bz_)
rack(22.75, 24.45, 197.12, G, 1.62, some(9))
cloth_down("x", ZA, 1, 18.85, 1.5, 3.45, 1.9, "blue", "ochre")
# the dummies in the front window, on a dais
box("timber", XA, G, 197.05, XA + 0.95, G + 0.3, 198.95)
box("purple", XA, G + 0.3, 197.05, XA + 0.95, G + 0.312, 198.95)
fret("z", XA + 0.95, 1, 197.05, 198.95, G + 0.08, 0.035, "ochre", 0.008)
form(XA + 0.45, G + 0.312, 197.5, "w", "purple", "gold", "gown")
form(XA + 0.5, G + 0.312, 198.45, "w", "wine", "ochre", "coat", "wine")
candle(XA + 0.15, G + 0.312, 197.98, True)
# the cobbler's corner under the small light: his bench and seat, lasts, boots waiting
t = At(17.45, G, 202.05, "e")
t.box("oak", -0.5, 0.5, 0.5, 0.55, -0.3, 0.28)
for a in (-0.46, 0.4):
    for d in (-0.26, 0.2):
        t.box("timber", a, a + 0.06, 0, 0.5, d, d + 0.06)
for (a0, a1, d0, d1) in ((-0.5, 0.5, -0.3, -0.27), (-0.5, -0.47, -0.3, 0.28), (0.47, 0.5, -0.3, 0.28)):
    t.box("timber", a0, a1, 0.55, 0.63, d0, d1)
for k in range(4):
    t.box(pick("leather", "dark", "wine"), -0.42 + k * 0.1, -0.35 + k * 0.1, 0.55, 0.62, -0.24, -0.02)
t.box("iron", 0.12, 0.16, 0.55, 0.85, -0.1, -0.06)               # the iron foot, a boot on it
t.box("iron", 0.08, 0.2, 0.83, 0.86, -0.2, 0.04)
t.box("leather", 0.09, 0.19, 0.86, 0.93, -0.2, 0.05)
t.box("leather", 0.09, 0.19, 0.93, 1.1, -0.2, -0.08)
t.box("timber", 0.28, 0.42, 0.55, 0.575, 0.05, 0.08)
t.box("iron", 0.26, 0.29, 0.545, 0.6, 0.03, 0.1)
candle(17.28, G + 0.55, 201.72, True)
stool(18.25, G, 202.05, 0.42, 0.16)
t = At(18.75, G, ZB, "s")                                        # lasts and boots on the wall over him
for y in (1.25, 1.7, 2.15):
    t.box("oak", -1.55, 0.35, y - 0.03, y, 0, 0.24)
    for k in range(9):
        a = -1.45 + k * 0.21
        if y < 1.5 or R.random() < 0.5:
            m = "leather" if R.random() < 0.7 else "dark"
            t.box(m, a, a + 0.08, y, y + 0.07, 0.02, 0.23)
            t.box(m, a, a + 0.08, y + 0.07, y + 0.24, 0.02, 0.11)
        else:
            t.box("oak", a, a + 0.07, y, y + 0.06, 0.02, 0.22)
            t.box("oak", a, a + 0.07, y + 0.06, y + 0.13, 0.02, 0.09)
box("leather", 18.55, G, 202.2, 18.85, G + 0.7, 202.5)            # a roll of hide
rod("leather", 18.95, G, 202.4, G + 0.95, 0.09)
# the glass and its dais: three leaves, a round step, a curtain to change behind
rod("oak", 24.25, G, 201.62, G + 0.18, 0.62)
rod("wine", 24.25, G + 0.18, 201.62, G + 0.188, 0.55)
rod("ochre", 24.25, G + 0.188, 201.62, G + 0.192, 0.4)
rod("wine", 24.25, G + 0.192, 201.62, G + 0.196, 0.36)
t = At(24.25, G, ZB - 0.03, "s")
for a0, a1, o in ((-0.42, 0.42, 0.0), (-0.86, -0.44, 0.1), (0.44, 0.86, 0.1)):
    t.box("glass", a0 + 0.05, a1 - 0.05, 0.35, 2.05 if o == 0 else 1.85, o, o + 0.02)
    top = 2.05 if o == 0 else 1.85
    for (p0, p1, q0, q1) in ((a0, a1, 0.27, 0.35), (a0, a1, top, top + 0.09), (a0, a0 + 0.05, 0.27, top + 0.09), (a1 - 0.05, a1, 0.27, top + 0.09)):
        t.box("gold", p0, p1, q0, q1, o - 0.01, o + 0.05)
    t.box("timber", a0, a1, 0, 0.27, o - 0.01, o + 0.04)
t.box("gold", -0.16, 0.16, 2.14, 2.24, 0, 0.05)
t.box("gold", -0.07, 0.07, 2.24, 2.33, 0, 0.05)
for x in (23.22, 25.32):                                         # sconces each side
    box("brass", x - 0.03, G + 1.6, ZB - 0.06, x + 0.03, G + 1.8, ZB)
    box("brass", x - 0.012, G + 1.6, ZB - 0.18, x + 0.012, G + 1.62, ZB)
    candle(x, G + 1.62, ZB - 0.16, True, h=0.12)
for k in range(9):                                               # the curtain, half drawn
    box("green", 25.12 + 0.02 * (k % 2), G + 0.05, 201.25 + k * 0.05, 25.16 + 0.02 * (k % 2), G + 2.2, 201.3 + k * 0.05)
box("brass", 25.13, G + 2.2, 201.15, 25.155, G + 2.225, ZB)
form(25.33, G, 200.85, "w", "linen", "ochre", "bare")
anchor("browse-outfitter", 22.0, G, 199.9, YAW["s"])
# the stove by the stair wall, its irons, a kettle, a chair
rod("iron", 25.1, G + 0.12, 197.75, G + 0.95, 0.27)
rod("iron", 25.1, G + 0.95, 197.75, G + 1.0, 0.31)
rod("iron", 25.1, G + 0.06, 197.75, G + 0.12, 0.31)
for s in (-1, 1):
    for q in (-1, 1):
        box("iron", 25.1 + s * 0.2 - 0.025, G, 197.75 + q * 0.2 - 0.025, 25.1 + s * 0.2 + 0.025, G + 0.06, 197.75 + q * 0.2 + 0.025)
box("lamp", 24.815, G + 0.32, 197.65, 24.83, G + 0.52, 197.85)
for k in range(5):
    box("iron", 24.805, G + 0.32, 197.655 + k * 0.045, 24.815, G + 0.52, 197.665 + k * 0.045)
rod("iron", 25.3, G + 1.0, 197.75, F1 - 0.3, 0.075)
rod("iron", 25.3, F1, 197.75, F2 - 0.3, 0.075)
rod("iron", 25.3, F2, 197.75, TOP, 0.075)
for k in range(3):                                               # flat irons heating
    a = 197.6 + 0.12 * k
    box("iron", 24.95, G + 1.0, a, 25.13, G + 1.045, a + 0.08)
    box("oak", 24.98, G + 1.09, a + 0.025, 25.1, G + 1.12, a + 0.055)
    for x in (24.98, 25.08):
        box("iron", x, G + 1.045, a + 0.03, x + 0.015, G + 1.09, a + 0.05)
box("flags", 24.55, G, 197.3, PX[0], G + 0.02, 198.2)
anchor("hearth-outfitter", 24.72, G + 0.6, 197.75)
armchair(24.95, G, 198.62, "w", "green")
# over the well: rails on ropes, the coats that wait up there, two let down
PUL = F2 - 0.42
for i, z in enumerate((198.75, 199.65, 200.55)):
    box("timber", VOID[0] - 0.1, PUL, z - 0.05, VOID[2] + 0.1, PUL + 0.1, z + 0.05)
    for j, (x0, x1) in enumerate(((18.75, 20.45), (20.65, 22.25), (22.45, 24.0))):
        drop = [[0.55, 1.05, 0.7], [0.6, 0.5, 1.5], [1.25, 0.65, 0.55]][i][j]
        y = PUL - drop
        box("brass", x0, y, z - 0.013, x1, y + 0.026, z + 0.013)
        for x in (x0 + 0.1, x1 - 0.1):
            box("straw", x - 0.007, y + 0.026, z - 0.007, x + 0.007, PUL, z + 0.007)
            box("oak", x - 0.04, PUL - 0.09, z - 0.02, x + 0.04, PUL, z + 0.02)
        n = round((x1 - x0) / 0.19)
        for k in range(n):
            if R.random() < 0.08:
                continue
            x = x0 + 0.08 + (x1 - x0 - 0.16) * (k + 0.5) / n
            (gown if R.random() < 0.3 else coat)(x, y - 0.1, z, pick("e", "w"), l=R.uniform(0.95, 1.45))
        box("straw", x1 - 0.1, PUL - 0.02, min(z, VOID[3]), x1 - 0.086, PUL - 0.006, VOID[3] + 0.02)
t = At(23.18, G, ZB, "s")                                         # the cleats their ropes come down to
t.box("timber", -0.1, 0.02, 1.0, 2.4, 0, 0.04)
for k in range(9):
    y = 1.08 + k * 0.15
    t.box("brass", -0.09, 0.01, y, y + 0.018, 0.04, 0.09)
    t.box("straw", -0.07, -0.01, y - 0.09, y + 0.03, 0.05, 0.075)
    t.box("straw", -0.075 + k * 0.008, -0.068 + k * 0.008, y, F1 - 0.62, 0.02, 0.03)
lantern(20.2, PUL, 200.1, 3.15)
lantern(23.4, PUL, 199.2, 3.3)

# ==== the sorting room and the stair's foot ============================
# baskets with the Tower's seal on their tags, heaps by kind, the table the coat is under
STX, STZ = 26.12, 201.0
box("oak", 25.8, G + 0.72, 200.45, 26.5, G + 0.78, 202.35)
for z in (200.5, 202.24):
    for x in (25.84, 26.4):
        box("timber", x, G, z, x + 0.06, G + 0.72, z + 0.06)
box("timber", 25.84, G + 0.16, 200.5, 26.46, G + 0.2, 202.3)
stack(26.1, G + 0.78, 200.75, 6)
stack(26.15, G + 0.78, 201.2, 4)
stack(26.1, G + 0.78, 202.1, 7, 0.36)
box("blue", 25.95, G + 0.2, 201.3, 26.4, G + 0.32, 201.75)        # (the coat, folded under a sack)
box("straw", 25.92, G + 0.3, 201.35, 26.3, G + 0.34, 201.8)
stack(26.12, G + 0.2, 200.8, 4)
bowl(26.3, G + 0.78, 201.62, "brass")                             # what was in the pockets
box("gold", 26.02, G + 0.78, 201.56, 26.05, G + 0.785, 201.59)
box("pewter", 26.08, G + 0.78, 201.66, 26.13, G + 0.79, 201.69)
candle(26.32, G + 0.78, 201.42, True)
for i, (x, z) in enumerate(((28.0, 199.3), (28.02, 199.85), (28.0, 200.4), (28.0, 200.95))):
    basket(x, G, z, 0.25, pick(0.42, 0.5), "clothes")
    box("wax", x - 0.27, G + 0.24, z - 0.05, x - 0.26, G + 0.36, z + 0.05)
    box("wine", x - 0.276, G + 0.22, z - 0.02, x - 0.268, G + 0.26, z + 0.02)
for k in range(26):                                              # a heap for rags
    x, z = 28.0 + R.uniform(-0.3, 0.25), 201.85 + R.uniform(-0.5, 0.5)
    y = G + max(0, 0.42 - 0.9 * math.hypot((x - 28) * 1.3, z - 201.85)) * R.random()
    box(pick(*DYES), x - 0.14, G if y < G + 0.05 else y, z - 0.12, x + 0.14, y + 0.07, z + 0.12)
t = At(PX[1], G, 197.9, "e")                                      # her slate: what came, what went
t.box("timber", -0.45, 0.45, 1.05, 1.85, 0, 0.03)
t.box("dark", -0.4, 0.4, 1.1, 1.8, 0.03, 0.036)
for r in range(6):
    y = 1.7 - r * 0.1
    t.box("wax", -0.35, -0.35 + R.uniform(0.15, 0.3), y, y + 0.016, 0.036, 0.04)
    for k in range(R.randrange(1, 8)):
        t.box("wax", 0.05 + k * 0.04, 0.058 + k * 0.04, y - 0.015, y + 0.04, 0.036, 0.04)
lantern(26.9, F1 - 0.5, 198.6, 2.55)
box("boards", 29.75, G, 200.4, 30.9, G + 0.5, 202.45)              # crates under the stair
box("timber", 29.73, G + 0.5, 200.38, 30.92, G + 0.54, 202.47)
barrel(29.0, G, 202.2, 0.26, 0.7)
candle(30.0, G + 0.54, 200.6)

# ==== the dye room (x 24.2 .. 31.0, z 202.8 .. 207.65) =================
# three coppers over their fires along the east wall, a hood and flue
box("brick", 29.95, G, 203.15, XB, G + 0.62, 207.5)
for i, (z, m) in enumerate(((203.95, "blue"), (205.35, "purple"), (206.75, "cloth"))):
    rod("copper", 30.45, G + 0.5, z, G + 1.02, 0.46)
    rod("copper", 30.45, G + 1.02, z, G + 1.06, 0.51)
    rod(m, 30.45, G + 1.06 - 0.055, z, G + 1.063, 0.42)
    for k in range(4):                                           # froth
        a, b_ = R.uniform(-0.25, 0.25), R.uniform(-0.25, 0.25)
        box("linen" if m != "linen" else "wax", 30.45 + a, G + 1.063, z + b_, 30.45 + a + R.uniform(0.03, 0.1), G + 1.068, z + b_ + R.uniform(0.03, 0.08))
    box("dark", 29.945, G + 0.08, z - 0.24, 29.96, G + 0.42, z + 0.24)
    for k in range(7):
        q, e = z + R.uniform(-0.2, 0.17), R.uniform(0.02, 0.05)
        box("lamp" if k % 3 else "dark", 29.93, G + 0.08, q, 29.95, G + 0.1 + e, q + e)
    box("oak", 30.2, G + 0.9, z + 0.18, 30.24, G + 1.9, z + 0.22)   # a paddle standing in it
    l = R.uniform(0.3, 0.5)
    box(m, 29.93, G + 1.06 - l, z - 0.25, 29.96, G + 1.09, z + 0.02)
    box(m, 29.93, G + 1.07, z - 0.25, 30.2, G + 1.09, z + 0.02)
anchor("hearth-outfitter-dye", 29.7, G + 0.35, 205.35)
for k in range(5):
    box("brick", 30.1 + k * 0.17, 3.0 + k * 0.17, 203.1 + k * 0.08, XB, 3.17 + k * 0.17, 207.55 - k * 0.08)
box("timber", 30.05, 2.9, 203.05, XB, 3.0, 207.6)
# yarn on poles under the beams, every colour the town has a word for
order = ["linen", "ochre", "ochre", "cloth", "cloth", "wine", "wine", "purple", "purple", "blue", "blue", "green", "green"]
for j, z in enumerate((203.5, 204.45, 205.4, 206.35)):
    box("oak", 24.4, 3.3, z - 0.018, 29.5, 3.336, z + 0.018)
    for x in (24.6, 29.3):
        box("iron", x - 0.005, 3.336, z - 0.005, x + 0.005, F1 - 0.3, z + 0.005)
    for k in range(24):
        x = 24.6 + k * 0.2
        if R.random() < 0.12:
            continue
        hank(x, 3.3, z, order[int((k / 24) * len(order))] if j % 2 == 0 else order[::-1][int((k / 24) * len(order))], R.uniform(0.35, 0.6), "z")
# the snail basin: stone, sea water, the purple ones, put back when they have been asked
box("stone", 24.2, G, 206.55, 25.9, G + 0.78, KZ)
box("dark", 24.32, G + 0.776, 206.67, 25.78, G + 0.783, KZ - 0.1)
box("glass", 24.32, G + 0.783, 206.67, 25.78, G + 0.79, KZ - 0.1)
for k in range(15):
    x, z = R.uniform(24.4, 25.65), R.uniform(206.72, 207.45)
    s = R.uniform(0.022, 0.035)
    box("oldstone", x - s, G + 0.79, z - s, x + s, G + 0.79 + s, z + s)
    box("clay", x - s * 0.6, G + 0.79 + s, z - s * 0.6, x + s * 0.6, G + 0.79 + s * 1.7, z + s * 0.6)
    box("wax", x + s, G + 0.79, z - s * 0.5, x + s * 1.7, G + 0.79 + s * 0.5, z + s * 0.5)
hank(26.05, G + 0.92, 206.8, "purple", 0.3)
hank(26.05, G + 0.92, 207.15, "linen", 0.3)
candle(24.35, G + 0.78, 206.6, True)
# the mordant shelf, crocks and bundles; the rinsing trough; a drain across the floor
t = At(KXA, G, 204.3, "e")
shelf(t, 2.4, (1.0, 1.45, 1.9), crockery)
for k in range(5):
    x, z = t.p(-1.0 + k * 0.48, 0.24)
    rod("clay", x + 0.02, G, z, G + 0.44, 0.17)
    rod(["blue", "cloth", "ochre", "purple", "leaf"][k], x + 0.02, G + 0.4, z, G + 0.445, 0.13)
box("oak", 26.6, G, 206.95, 28.6, G + 0.5, KZ)
box("glass", 26.68, G + 0.4, 207.03, 28.52, G + 0.44, KZ - 0.08)
for x0, x1, z0, z1 in ((26.6, 28.6, 206.95, 207.03), (26.6, 26.68, 206.95, KZ), (28.52, 28.6, 206.95, KZ)):
    box("oak", x0, G + 0.5, z0, x1, G + 0.56, z1)
box("wine", 27.2, G + 0.44, 206.9, 27.7, G + 0.6, 207.4)
box("wine", 27.25, G + 0.12, 206.9, 27.65, G + 0.58, 206.94)
box("dark", 24.6, G - 0.004, 205.6, 29.9, G + 0.004, 205.72)
for k in range(24):                                              # a floor that has been every colour
    x, z = R.uniform(26.2, 29.6), R.uniform(203.2, 206.7)
    s = R.uniform(0.03, 0.14)
    box(pick("purple", "blue", "wine", "ochre"), x, G - 0.004, z, x + s * pick(1, 2), G + 0.003, z + s)
stool(26.5, G, 206.2, 0.42, 0.15)
lantern(27.6, F1 - 0.5, 204.9, 2.6)
basket(24.55, G, 203.05, 0.2, 0.3, "ochre")

# ==== the first floor: the gallery ====================================
rail(VOID[0], VOID[1], VOID[0], VOID[3], F1)
rail(VOID[2], VOID[1], VOID[2], VOID[3], F1)
rail(VOID[0], VOID[1], VOID[2], VOID[1], F1)
rail(VOID[0], VOID[3], VOID[2], VOID[3], F1)
t = At(XA, F1, 199.85, "e")                                      # hats, a wall of them
for y in (0.55, 0.95, 1.35, 1.75, 2.15):
    t.box("oak", -1.05, 1.05, y - 0.025, y, 0, 0.3)
    for k in range(5):
        if R.random() < 0.9:
            x, z = t.p(-0.84 + k * 0.42, 0.16)
            hat(x, F1 + y, z)
for a in (-1.05, 1.01):
    t.box("timber", a, a + 0.04, 0, 2.3, 0, 0.3)
for k in range(5):
    x, z = t.p(-0.84 + k * 0.42, 0.16)
    boots(x, F1, z, "e")
bolts(At(21.2, F1, ZB, "s"), 4.4, (0.1, 0.52, 0.94, 1.36, 1.78), 0.36)
t = At(24.6, F1, ZB, "s")                                        # gloves in shallow drawers, one pulled
t.box("timber", -0.55, 0.55, 0, 1.0, 0, 0.42)
t.box("oak", -0.58, 0.58, 1.0, 1.04, 0, 0.45)
for r in range(5):
    for c in range(2):
        o = 0.18 if (r, c) == (3, 0) else 0.0
        t.box("oak", -0.52 + c * 0.53, -0.02 + c * 0.53, 0.06 + r * 0.19, 0.22 + r * 0.19, 0.42, 0.435 + o)
        t.box("brass", -0.29 + c * 0.53, -0.25 + c * 0.53, 0.13 + r * 0.19, 0.15 + r * 0.19, 0.435 + o, 0.455 + o)
t.box("leather", -0.45, -0.1, 0.82, 0.835, 0.43, 0.6)
hat(24.45, F1 + 1.04, 202.4)
stack(24.85, F1 + 1.04, 202.4, 4)
rack(19.7, 20.55, 197.1, F1, 1.6, some(4))
rack(22.25, 23.1, 197.1, F1, 1.6, some(4))
form(24.75, F1, 197.3, "n", "pewter", "leather", "coat")          # a mail shirt, if you can carry it
form(17.6, F1, 197.25, "e", "blue", "linen", "gown")
bench(17.45, F1, 201.75, 1.2, "z")
candle(17.25, F1 + 2.3, 199.0, True)
candle(19.0, F1 + 2.2, 202.4, True)
candle(22.9, F1 + 2.2, 202.4, True)
cloth_down("z", PX[0], -1, 201.4, 1.3, F1 + 2.7, 1.9, "purple", "wax")
cloth_down("z", PX[0], -1, 198.3, 0.9, F1 + 2.7, 1.7, "ochre", "wine")
candle(24.95, F1 + 1.04, 202.25, True)
lantern(18.0 - 0.25, F2 - 0.3, 198.2, F1 + 2.0)
# the button room, by the stair: a wall of little drawers, a button on each
t = At(PX[1], F1, 201.6, "e")
t.box("timber", -0.9, 0.9, 0, 2.2, 0, 0.26)
for r in range(12):
    for c in range(9):
        a, y = -0.86 + c * 0.192, 0.1 + r * 0.172
        t.box("oak", a, a + 0.18, y, y + 0.158, 0.26, 0.272)
        t.box(pick("brass", "wax", "pewter", "clay", "gold", "dark"), a + 0.075, a + 0.105, y + 0.065, y + 0.095, 0.272, 0.286)
table(26.85, F1, 199.55 + 1.55, 0.9, 0.6, "z", False)
for k in range(28):
    x, z = 26.85 + R.uniform(-0.24, 0.24), 201.1 + R.uniform(-0.38, 0.38)
    box(pick("brass", "wax", "pewter", "clay", "gold", "cloth"), x, F1 + 0.76, z, x + 0.022, F1 + 0.768, z + 0.022)
candle(26.85, F1 + 0.76, 201.42, True)
stool(26.85, F1, 200.35)
painting(At(PX[1], F1, 198.3, "e"), 0.7, 0.5, 1.45, "land")
lantern(27.0, F2 - 0.5, 198.6, F1 + 2.35)
rug(26.0, 197.0, 28.1, 198.9, F1, "green", "ochre", "wine")

# ==== the loom room ===================================================
# the great loom: four posts, beams, a warp of two colours, a hand's depth of old close weave
LX0, LX1, LZ0, LZ1 = 27.6, 29.6, 203.9, 205.9
for x in (LX0, LX1):
    for z in (LZ0, LZ1):
        box("timber", x - 0.07, F1, z - 0.07, x + 0.07, F1 + 1.95, z + 0.07)
    box("timber", x - 0.05, F1 + 1.8, LZ0, x + 0.05, F1 + 1.92, LZ1)
    box("timber", x - 0.05, F1 + 0.3, LZ0, x + 0.05, F1 + 0.42, LZ1)
for z in (LZ0, LZ1):
    box("timber", LX0, F1 + 1.8, z - 0.05, LX1, F1 + 1.92, z + 0.05)
box("oak", LX0, F1 + 0.78, LZ0 - 0.06, LX1, F1 + 0.9, LZ0 + 0.06)
box("oak", LX0, F1 + 0.78, LZ1 - 0.06, LX1, F1 + 0.9, LZ1 + 0.06)
n = 42
for k in range(n):
    x = LX0 + 0.14 + (LX1 - LX0 - 0.28) * k / (n - 1)
    m = "purple" if 14 <= k < 28 else "linen"
    box(m, x - 0.009, F1 + 0.9, 204.62, x + 0.009, F1 + 0.91, LZ1)
box("purple", LX0 + 0.12, F1 + 0.895, LZ0, LX1 - 0.12, F1 + 0.912, 204.62)
for r in range(5):                                               # its pattern, laid flat: steps and hooks
    for k in range(8):
        a = LX0 + 0.2 + k * 0.21
        box("wax" if r % 2 else "ochre", a + 0.03 * r, F1 + 0.912, 204.0 + r * 0.115, a + 0.03 * r + 0.1, F1 + 0.917, 204.06 + r * 0.115)
for z in (204.72, 204.92):                                        # the heddles, the beater
    box("oak", LX0 + 0.1, F1 + 1.28, z - 0.012, LX1 - 0.1, F1 + 1.31, z + 0.012)
    box("oak", LX0 + 0.1, F1 + 0.62, z - 0.012, LX1 - 0.1, F1 + 0.65, z + 0.012)
    for k in range(20):
        x = LX0 + 0.16 + k * 0.088
        box("linen", x - 0.003, F1 + 0.65, z - 0.003, x + 0.003, F1 + 1.28, z + 0.003)
    for x in (LX0 + 0.3, LX1 - 0.3):
        box("straw", x - 0.006, F1 + 1.31, z - 0.006, x + 0.006, F1 + 1.8, z + 0.006)
box("oak", LX0 + 0.05, F1 + 0.84, 204.62, LX1 - 0.05, F1 + 1.1, 204.65)
box("oak", LX0 + 0.35, F1 + 0.912, 204.5, LX0 + 0.62, F1 + 0.935, 204.54)
for k in range(4):
    box("oak", 28.2 + k * 0.2, F1 + 0.06, 203.7, 28.3 + k * 0.2, F1 + 0.1, 204.6)
bench(28.6, F1, 203.42, 1.2)
box("purple", 28.1, F1 + 0.46, 203.29, 29.1, F1 + 0.5, 203.55)
candle(LX1 + 0.0, F1 + 1.92, LZ0, True)
# the backstrap loom, tied to a post, a mat before it: the older way
box("timber", 24.9, F1, 206.9, 25.1, F2 - 0.3, 207.1)
rug(24.45, 205.0, 25.6, 206.2, F1, "straw", "wine", "straw")
for k in range(15):
    f = k / 14
    y0, z0 = F1 + 1.35 - f * 0.95, 206.88 - f * 1.15
    for j in range(9):
        box("wine" if j in (2, 3, 5, 6) else "linen", 24.78 + j * 0.055, y0 - 0.012, z0 - 0.085, 24.82 + j * 0.055, y0 + 0.012, z0)
for f, l in ((0.0, 0.62), (0.62, 0.6), (1.0, 0.62)):
    y0, z0 = F1 + 1.35 - f * 0.95, 206.86 - f * 1.15
    box("oak", 25.0 - l / 2, y0 - 0.02, z0 - 0.02, 25.0 + l / 2, y0 + 0.02, z0 + 0.02)
box("straw", 24.985, F1 + 1.33, 206.86, 25.015, F1 + 1.38, 206.92)
# the spinning wheel, wool to card, finished lengths on the wall
wx, wz = 25.2, 203.75
for k in range(18):
    a = 2 * math.pi * k / 18
    box("oak", wx + math.cos(a) * 0.36 - 0.065, F1 + 0.72 + math.sin(a) * 0.36 - 0.065, wz - 0.03, wx + math.cos(a) * 0.36 + 0.065, F1 + 0.72 + math.sin(a) * 0.36 + 0.065, wz + 0.03)
for k in range(3):
    a = math.pi * k / 3 + 0.3
    for q in range(-5, 6):
        box("timber", wx + math.cos(a) * q * 0.06 - 0.02, F1 + 0.72 + math.sin(a) * q * 0.06 - 0.02, wz - 0.015, wx + math.cos(a) * q * 0.06 + 0.02, F1 + 0.72 + math.sin(a) * q * 0.06 + 0.02, wz + 0.015)
box("timber", wx - 0.03, F1, wz + 0.04, wx + 0.03, F1 + 0.76, wz + 0.09)
box("timber", wx - 0.03, F1, wz - 0.09, wx + 0.03, F1 + 0.76, wz - 0.04)
box("oak", wx - 0.2, F1 + 0.32, wz - 0.1, wx + 0.8, F1 + 0.37, wz + 0.1)
box("timber", wx + 0.68, F1, wz - 0.03, wx + 0.74, F1 + 0.85, wz + 0.03)
box("linen", wx + 0.62, F1 + 0.85, wz - 0.05, wx + 0.8, F1 + 0.93, wz + 0.05)
basket(24.6, F1, 204.6, 0.26, 0.32, "linen")
basket(26.0, F1, 207.2, 0.26, 0.34, "purple")
basket(26.65, F1, 207.25, 0.24, 0.3, ["blue", "ochre"])
cloth_down("z", XB, -1, 204.9, 1.7, F1 + 2.85, 2.35, "wine", "ochre")
cloth_down("z", XB, -1, 206.8, 1.0, F1 + 2.85, 2.1, "blue", "linen")
cloth_down("z", KXA, 1, 204.4, 1.4, F1 + 2.85, 1.2, "green", "wax")
cloth_down("x", KZA, 1, 28.6, 1.9, F1 + 2.85, 1.5, "ochre", "purple")
lantern(26.8, F2 - 0.5, 205.4, F1 + 2.3)
t = At(30.6, F1, KZ, "s")
for k in range(5):
    bolt(30.45, F1 + (k // 2) * 0.16, 207.15 + (k % 2) * 0.2 + (0.1 if k == 4 else 0), 0.9, "x")

# ==== the second floor: the coats room ================================
# (x 21.6 .. 25.6) nine coats of one cut on one rail, each a size up; the first peg bare
box("limewash", 21.4, F2, ZA, 21.6, TOP - 0.24, 199.2)
box("limewash", 21.4, F2, 200.3, 21.6, TOP - 0.24, ZB)
box("limewash", 21.4, F2 + H, 199.2, 21.6, TOP - 0.24, 200.3)
casing(21.4, 199.2, 21.6, 200.3, F2, F2 + H)
door("isaura", 21.5, 199.2, "z", 1.1, F2, H, "lo", -1)
YR = F2 + 1.92
box("brass", 22.0, YR, 202.16, 25.4, YR + 0.026, 202.19)
for x in (22.0, 23.7, 25.4):
    box("iron", x - 0.012, YR, 202.17, x + 0.012, YR + 0.03, ZB)
box("iron", 22.21, YR - 0.13, 202.17, 22.222, YR, 202.182)         # the bare one
for k in range(9):
    f = k / 8
    coat(22.55 + k * 0.33, YR - 0.1, 202.175, "e", "blue", "linen", l=0.72 + 0.42 * f, w=0.36 + 0.17 * f)
table(23.5, F2, 197.75, 2.2, 0.8, "x", False)
ty = F2 + 0.76
box("blue", 22.7, ty, 197.5, 23.7, ty + 0.012, 198.05)
box("blue", 22.95, ty + 0.012, 197.55, 23.4, ty + 0.05, 197.9)
shears(23.95, ty, 197.95)
candle(24.2, ty, 197.6, True)
candle(22.6, ty, 197.48)
for k in range(5):
    rod(pick("blue", "linen", "purple"), 23.95 + 0.07 * k, ty, 197.72, ty + 0.06, 0.026)
book(24.4, ty, 197.95)
chair(23.4, F2, 198.5, "s", "purple")
form(24.95, F2, 200.95, "w", "linen", "ochre", "bare")
form(22.0, F2, 197.3, "n", "linen", "ochre", "bare")
rug(22.2, 199.2, 25.1, 201.2, F2, "blue", "linen", "wine")
box("oak", 24.35, F2 + 0.42, ZA + 0.02, 25.35, F2 + 0.47, 197.2)     # a seat in the light that looks at the Tower
box("timber", 24.35, F2, ZA + 0.02, 25.35, F2 + 0.42, 197.15)
box("purple", 24.4, F2 + 0.47, ZA + 0.04, 25.3, F2 + 0.52, 197.18)
lantern(23.7, TOP - 0.3, 200.2, F2 + 2.2)

# on the door's frame, one boy's height a year in ink, and stopping; above them, in chalk, nine guesses
for k in range(8):
    y = F2 + 0.78 + k * 0.095
    box("dark", 21.63, y, 200.31, 21.636, y + 0.008, 200.31 + (0.09 if k % 2 else 0.06))
for k in range(9):
    y = F2 + 1.5 + k * 0.042
    box("wax", 21.63, y, 200.31 + 0.012 * (k % 3), 21.636, y + 0.008, 200.4 + 0.015 * (k % 2))

# ---- Isaura's own room (x 17.1 .. 21.4)
bed(18.55, F2, ZB - 0.02, "s", 1.4, "purple", True, True)
candle(19.55, F2 + 0.55, 202.3, True)
box("oak", 19.35, F2, 202.1, 19.75, F2 + 0.55, 202.5)
wardrobe(20.7, F2, ZB, "s", 1.1)
washstand(XA, F2, 199.7, "e")
rug(17.9, 198.1, 20.6, 200.1, F2, "wine", "ochre", "purple")
armchair(18.0, F2, 197.55, "n", "blue")
table(19.7, F2, 197.35, 1.1, 0.55, "x", False)
candle(20.05, F2 + 0.76, 197.35, True)
book(19.5, F2 + 0.76, 197.38)
box("clay", 19.75, F2 + 0.76, 197.18, 19.87, F2 + 0.86, 197.3)
painting(At(21.4, F2, 198.0, "w"), 0.5, 0.62, 1.4, "face")
boots(17.35, F2, 201.2, "e")
chest(18.55, F2, 200.2, "s", 1.1)
pegs(At(21.4, F2, 201.3, "w"), 0.7, ["cloak", "hat"])

# ---- the stairhead and the kitchen
painting(At(PX[1], F2, 198.2, "e"), 0.6, 0.45, 1.5, "ship")
pegs(At(PX[1], F2, 201.5, "e"), 1.5, ["cloak", "bag", "hat", "cloak"])
boots(26.05, F2, 201.2, "e")
boots(26.05, F2, 201.6, "e")
boots(26.05, F2, 202.0, "e")
lantern(27.0, TOP - 0.3, 199.6, F2 + 2.3)
# (x 24.2 .. 31.0, z 202.8 .. 207.65) a tiled stove, a table for everyone, two beds in the wall
box("brick", 30.15, F2, 204.75, XB, F2 + 0.75, 206.05)
box("stone", 30.1, F2 + 0.75, 204.7, XB, F2 + 0.82, 206.1)
box("fresco-blue", 30.4, F2 + 0.82, 204.85, XB, TOP - 0.24, 205.95)
for r in range(6):
    for c in range(4):
        box("wax" if (r + c) % 2 else "fresco-ochre", 30.39, F2 + 0.95 + r * 0.36, 204.92 + c * 0.255, 30.4, F2 + 1.24 + r * 0.36, 205.13 + c * 0.255)
box("dark", 30.14, F2 + 0.15, 205.15, 30.155, F2 + 0.55, 205.65)
for k in range(8):
    q, e = 205.2 + R.uniform(0, 0.36), R.uniform(0.02, 0.06)
    box("lamp" if k % 3 else "dark", 30.125, F2 + 0.15, q, 30.145, F2 + 0.17 + e, q + e)
rod("iron", 30.28, F2 + 0.82, 205.0, F2 + 1.0, 0.12)
anchor("hearth-outfitter-kitchen", 29.9, F2 + 0.45, 205.4)
ty = table(27.6, F2, 205.35, 2.2, 0.9, "x", True, "linen")
bench(27.75, F2, 204.6, 1.7)
chair(27.1, F2, 206.1, "s")
chair(28.1, F2, 206.1, "s", "green")
chair(29.0, F2, 205.35, "w", "wine")
loaf(27.6, ty, 205.35)
candle(27.25, ty, 205.35, True)
jug(28.0, ty, 205.4)
t = At(30.2, F2, KZA, "n")
shelf(t, 1.4, (1.1, 1.5, 1.9), crockery)
t.box("oak", -0.7, 0.7, 0.8, 0.85, 0, 0.5)
t.box("timber", -0.66, 0.66, 0, 0.8, 0, 0.46)
bowl(30.0, F2 + 0.85, 203.05, "leaf")
barrel(29.0, F2, 203.1, 0.22, 0.6)
for (z, b_, made) in ((207.1, "ochre", False), (203.4, "wine", True)):   # Izel's, Nekane's, in the west wall behind curtains
    t = At(KXA, F2, z, "e")
    t.box("timber", -0.52, 0.52, 0.0, 0.36, 0, 1.98)
    t.box("linen", -0.48, 0.48, 0.36, 0.5, 0.04, 1.94)
    t.box("wax", -0.28, 0.28, 0.5, 0.6, 0.06, 0.36)
    t.box(b_, -0.5, 0.5 if made else 0.2, 0.44, 0.545, 0.6, 1.96)
    if not made:
        t.box(b_, -0.3, 0.45, 0.5, 0.62, 1.1, 1.6)
    t.box("oak", -0.56, 0.56, 2.05, 2.12, 0, 2.02)
    for a in (-0.56, 0.5):
        t.box("timber", a, a + 0.06, 0, 2.05, 1.94, 2.0)
    for k in range(4):
        t.box(pick("green", "blue"), 0.28 + k * 0.05, 0.32 + k * 0.05, 0.3, 2.05, 2.0 + 0.02 * (k % 2), 2.03 + 0.02 * (k % 2))
box("oak", 24.25, F2 + 0.0, 205.1, 24.65, F2 + 0.5, 205.5)
candle(24.45, F2 + 0.5, 205.3, True)
stack(24.4, F2, 205.9, 5)
box("timber", 25.0, TOP - 0.9, 206.0, 29.5, TOP - 0.86, 206.04)
for k in range(10):
    x = 25.3 + k * 0.42
    if k % 3 == 0:
        box("leaf", x - 0.07, TOP - 1.25, 205.95, x + 0.07, TOP - 0.9, 206.09)
    else:
        box(pick("ochre", "wine", "wax"), x - 0.035, TOP - 1.05 - 0.1 * (k % 2), 205.98, x + 0.035, TOP - 0.9, 206.06)
rug(26.2, 203.0, 28.6, 204.2, F2, "leather", "ochre", "wine")

# ---- the doors within
door("shop", PX[0] + 0.1, 199.2, "z", 1.1, G, H, "lo", 1)
door("dye", 26.1, ZB + 0.1, "x", 1.1, G, H, "lo", 1)
door("gallery", PX[0] + 0.1, 199.2, "z", 1.1, F1, H, "lo", 1)
door("loom", 26.1, ZB + 0.1, "x", 1.1, F1, H, "lo", 1)
door("coats", PX[0] + 0.1, 199.2, "z", 1.1, F2, H, "lo", 1)
door("kitchen", 26.1, ZB + 0.1, "x", 1.1, F2, H, "lo", 1)

# ---- out
MATERIALS = [("purple", "timber cloth", (90, 48, 102), 9, 400)]
print(f"""# The outfitter's on Hall Square, written by tools/tower-outfitter.py: three
# floors on the corner of the quay, appended to the tower's plan. Don't edit
# by hand: run it again. {len(out)} boxes, {len(doors) // 2} doors, {HOUSE['lamps']} lights.
""")
finish(MATERIALS)
