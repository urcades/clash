#!/usr/bin/env python3
"""The buyer's on Hall Square, the old weigh house (game/models/tower-buyer.txt,
appended to the tower's plan).

2026-12-24: the buyer's shop given the inn's "love + life + detail". It takes
its old plot and the narrow house beside it, up to the lane before the Hall.
Game metres (x east, y up, z north; the square on its east side):

  the house   x -27.5 .. -16.5, z 207.8 .. 222.0, a stepped gable on the square
  the yard    x -33.8 .. -27.5, z 214.4 .. 222.0, shared with the inn's back door

  ground (0.15)   the weighing hall under an open well, the great balance's
                  pans in it; the counter; the strong room behind its grille;
                  the assay room and its night hatch; the packing passage,
                  the stair, the yard door
  first (4.35)    a gallery round the well; the pledge room; Edurne's bench,
                  where names are taken off; the kitchen
  second (7.85)   a gallery of things that ought to look old; Tull's room;
                  Unai's, kept as it was; Itzal's bed in the passage
  attic (11.2)    the names

  doors: door-buyer-<name>. anchors: hearth-buyer, hearth-buyer-assay,
  candle-buyer-*, wick-buyer-*, keeper-buyer.

The numbers cut in the weights and painted on the board are the old count, as
the Maya wrote it: a dot is one, a bar is five, a shell is nothing, and each
row up is worth twenty of the one under it. The bundle of staves in the hall
is a pochtecatl's (a Nahua long-distance trader): they tied their staves
together at each halt, wrapped them in paper, and kept watch before them.

tools/tower-city.mjs leaves the old shop out and clears the ground (HOUSES);
game/client/buyer.js has its people, talk and stories.

Run: python3 tools/tower-buyer.py > game/models/tower-buyer.txt
"""
from house_kit import *

begin("buyer", 41)
G, F1, F2, F3, EV = 0.15, 4.35, 7.85, 11.2, 13.4
H = 2.15
X0, X1, Z0, Z1 = -27.5, -16.5, 207.8, 222.0              # outer
XA, XB, ZA, ZB = -27.05, -17.0, 208.2, 221.55            # inner
W0, W1 = -24.2, -24.0                                    # the wall behind the counter
N0, N1 = 217.3, 217.5                                    # the wall before the stair
D0, D1 = 212.9, 213.1                                    # between the two west rooms
WX0, WX1, WZ0, WZ1 = -21.5, -18.3, 210.1, 215.5          # the well
SZ = 220.4                                               # the stair's open side
SX = -25.4                                               # its foot, every floor
C0, C1, C2 = F1 - 0.3, F2 - 0.3, F3 - 0.3
CX, CZ = (WX0 + WX1) / 2, (WZ0 + WZ1) / 2


# ==== helpers ==========================================================
FRET = ["11111110", "10000010", "10111010", "10101010", "10001010", "11111011"]


def fret(b, a0, a1, y, cell, o0, o1, mat):
    """stepped frets along a wall: b(mat, a0, a1, y0, y1, o0, o1)"""
    n = max(1, int((a1 - a0) / (8 * cell)))
    c = (a1 - a0) / n / 8
    for k in range(n):
        for j, row in enumerate(FRET):
            i = 0
            while i < 8:
                if row[i] == "1":
                    e = i
                    while e < 8 and row[e] == "1":
                        e += 1
                    b(mat, a0 + (k * 8 + i) * c, a0 + (k * 8 + e) * c, y + j * cell, y + (j + 1) * cell, o0, o1)
                    i = e
                else:
                    i += 1


def on(along, at, s):
    """a box on a wall's face: along x or z, the face at `at`, out toward `s`"""
    def b(m, a0, a1, y0, y1, o0, o1):
        if along == "x":
            box(m, a0, y0, at + s * o0, a1, y1, at + s * o1)
        else:
            box(m, at + s * o0, y0, a0, at + s * o1, y1, a1)
    return b


def across(z0, z1, x0, y0, n, rise):
    """a flight along +x: n risers from x0, the top one onto the landing"""
    for k in range(1, n):
        y = y0 + k * rise
        a, b = x0 + (k - 1) * 0.28, x0 + k * 0.28
        box("oak", a - 0.03, y - 0.045, z0, b, y, z1)
        box("timber", a, y - rise - 0.12, z0, b, y - 0.045, z1)
        if k % 3 == 1:
            box("boards", a - 0.031, y - 0.02, z0 + 0.4, b, y + 0.001, z1 - 0.4)
    return x0 + (n - 1) * 0.28


def handrail(z, x0, y0, n, rise):
    for k in range(1, n):
        y = y0 + k * rise
        a, b = x0 + (k - 1) * 0.28, x0 + k * 0.28
        box("oak", a - 0.02, y + 0.84, z - 0.04, b + 0.02, y + 0.98, z + 0.04)
        for q in (a + 0.07, a + 0.21):
            box("timber", q - 0.016, y, z - 0.016, q + 0.016, y + 0.84, z + 0.016)


def inner(x0, z0, x1, z1, y0, y1, ds=(), m="limewash", h=H):
    """an inside wall, its doorways cased, a skirting, a rail at the hand"""
    wall(m, x0, z0, x1, z1, y0, y1, [(a, b, y0, y0 + h) for a, b in ds])
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a, b in ds:
        casing(*((a, z0, b, z1) if along == "x" else (x0, a, x1, b)), y0, y0 + h)
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a, b in sorted(ds) for v in (a - 0.12, b + 0.12)] + [hi]
    for a, b in zip(cuts[::2], cuts[1::2]):
        if b - a < 0.05:
            continue
        for q0, q1, o in ((0, 0.14, 0.02), (0.95, 1.0, 0.025)):
            if along == "x":
                box("timber", a, y0 + q0, z0 - o, b, y0 + q1, z1 + o)
            else:
                box("timber", x0 - o, y0 + q0, a, x1 + o, y0 + q1, b)


def number(b, a, y, n, m, u=0.03, o=0.012):
    """n in the old count, its middle at a, its foot at y; returns its height"""
    rows = []
    while True:
        rows.append(n % 20)
        n //= 20
        if not n:
            break
    y0 = y
    for d in rows:
        if d == 0:                                       # the shell
            b(m, a - 2.2 * u, a + 2.2 * u, y + 0.5 * u, y + 1.5 * u, 0, o)
            b(m, a - 1.4 * u, a + 1.4 * u, y, y + 2 * u, 0, o)
            y += 2 * u
        for _ in range(d // 5):
            b(m, a - 2.4 * u, a + 2.4 * u, y, y + 0.8 * u, 0, o)
            y += 1.3 * u
        k = d % 5
        for i in range(k):
            c = a + (i - (k - 1) / 2) * 1.35 * u
            b(m, c - 0.45 * u, c + 0.45 * u, y, y + 0.9 * u, 0, o)
        if k:
            y += 0.9 * u
        y += 1.1 * u
    return y - y0


def tag(t, a, y, d, m="linen"):
    """a ticket on a thread, hung in front of a thing"""
    t.box("linen", a - 0.002, a + 0.002, y, y + 0.05, d, d + 0.004)
    t.box(m, a - 0.018, a + 0.018, y - 0.045, y, d, d + 0.005)
    t.box("dark", a - 0.011, a + 0.009, y - 0.02, y - 0.015, d + 0.005, d + 0.009)


# ---- what has been bought: each stands at t's foot, its front to +d; returns its width
def mask(t, m="jade"):
    t.box("timber", -0.05, 0.05, 0, 0.03, -0.05, 0.05)
    t.box("timber", -0.012, 0.012, 0.03, 0.12, -0.02, 0)
    t.box(m, -0.09, 0.09, 0.1, 0.3, 0, 0.035)
    t.box(m, -0.07, 0.07, 0.08, 0.33, 0, 0.045)
    for s in (-1, 1):
        t.box("wax", s * 0.02, s * 0.06, 0.215, 0.24, 0.045, 0.049)
        t.box("dark", s * 0.032, s * 0.048, 0.215, 0.24, 0.049, 0.053)
        t.box("gold", s * 0.09, s * 0.12, 0.16, 0.21, 0.005, 0.03)
    t.box(m, -0.018, 0.018, 0.16, 0.225, 0.045, 0.066)
    t.box("fresco-red", -0.038, 0.038, 0.115, 0.14, 0.045, 0.05)
    return 0.26


def pot(t):
    m = pick("clay", "fresco-red", "fresco-ochre", "clay")
    r, h = R.uniform(0.07, 0.11), R.uniform(0.12, 0.2)
    k = r * 0.6
    f = 0.05 if R.random() < 0.6 else 0                  # three feet, or none
    if f:
        for a, d in ((-k, k), (k, k), (0, -k)):
            t.box(m, a - 0.018, a + 0.018, 0, f + 0.01, d - 0.018, d + 0.018)
    t.box(m, -k, k, f, f + h, -k, k)
    t.box(m, -r, r, f + h * 0.2, f + h * 0.8, -k, k)
    t.box(m, -k, k, f + h * 0.2, f + h * 0.8, -r, r)
    t.box(m, -k * 0.8, k * 0.8, f + h, f + h + 0.03, -k * 0.8, k * 0.8)
    t.box("dark", -k * 0.6, k * 0.6, f + h + 0.029, f + h + 0.033, -k * 0.6, k * 0.6)
    c = "wax" if m != "fresco-ochre" else "wine"
    for i in range(3):
        a = (i - 1) * k * 0.62
        t.box(c, a - 0.012, a + 0.012, f + h * 0.4, f + h * 0.6, r, r + 0.004)
    return 2 * r + 0.05


def figure(t):
    m = pick("jade", "oldstone", "clay", "brass", "gold")
    t.box(m, -0.045, 0.045, 0, 0.02, -0.035, 0.035)
    t.box(m, -0.038, 0.038, 0.02, 0.08, -0.03, 0.045)    # sat, the knees forward
    t.box(m, -0.032, 0.032, 0.08, 0.16, -0.025, 0.015)
    t.box(m, -0.028, 0.028, 0.16, 0.215, -0.02, 0.025)
    t.box(m, -0.042, 0.042, 0.205, 0.225, -0.025, 0.02)
    t.box(m, -0.02, 0.02, 0.225, 0.25, -0.02, 0.01)
    for s in (-1, 1):
        t.box("dark", s * 0.008, s * 0.018, 0.185, 0.193, 0.025, 0.029)
    return 0.12


def bell(t):
    m = pick("brass", "copper", "gold")
    h = R.uniform(0.09, 0.15)
    t.box(m, -h * 0.55, h * 0.55, 0, h * 0.25, -h * 0.55, h * 0.55)
    t.box(m, -h * 0.42, h * 0.42, h * 0.25, h, -h * 0.42, h * 0.42)
    t.box(m, -0.012, 0.012, h, h + 0.03, -0.012, 0.012)
    return h * 1.3


def mirror(t):
    """a round of black glass in a gilt rim, leaning"""
    for (r0, y0, y1) in ((0.09, 0.03, 0.23), (0.065, 0.0, 0.26)):
        t.box("gold", -r0, r0, y0, y1, -0.01, 0.01)
    t.box("dark", -0.07, 0.07, 0.05, 0.21, 0.01, 0.015)
    t.box("dark", -0.05, 0.05, 0.025, 0.235, 0.01, 0.015)
    t.box("pewter", -0.04, -0.028, 0.12, 0.2, 0.015, 0.019)
    return 0.23


def beads(t):
    m = pick("jade", "jade", "wine", "gold")
    t.box("leather", -0.06, 0.06, 0, 0.12, -0.04, 0.03)
    t.box("leather", -0.025, 0.025, 0.12, 0.2, -0.03, 0.02)
    for k in range(9):
        a = -0.05 + k * 0.0125
        y = 0.13 - 0.06 * math.sin(math.pi * k / 8)
        t.box(m, a - 0.005, a + 0.005, y - 0.007, y + 0.007, 0.03, 0.04)
    t.box("gold", -0.012, 0.012, 0.035, 0.062, 0.03, 0.042)
    return 0.15


def codex(t):
    """a folded book of bark paper, stood open in a zigzag"""
    for k in range(5):
        a = -0.14 + k * 0.056
        d = 0.0 if k % 2 else 0.02
        t.box("wax", a, a + 0.054, 0, 0.17, d, d + 0.006)
        for j in range(3):
            t.box(("fresco-red", "fresco-blue", "dark", "fresco-ochre")[(k + j) % 4], a + 0.01, a + 0.042, 0.025 + j * 0.05, 0.055 + j * 0.05, d + 0.006, d + 0.01)
    return 0.32


def casket(t):
    m, w = pick("timber", "oak", "purple", "brass"), R.uniform(0.09, 0.15)
    t.box(m, -w, w, 0, 0.1, -0.07, 0.07)
    t.box(m, -w - 0.008, w + 0.008, 0.1, 0.12, -0.078, 0.078)
    t.box(m, -w + 0.02, w - 0.02, 0.12, 0.145, -0.055, 0.055)
    for s in (-1, 1):
        t.box("brass", s * (w - 0.03), s * (w - 0.045), 0, 0.122, 0.07, 0.076)
    t.box("gold", -0.014, 0.014, 0.07, 0.105, 0.07, 0.08)
    return 2 * w + 0.05


def helm(t):
    m = pick("pewter", "brass", "iron")
    t.box(m, -0.1, 0.1, 0, 0.16, -0.11, 0.11)
    t.box(m, -0.07, 0.07, 0.16, 0.22, -0.08, 0.08)
    t.box("dark", -0.075, 0.075, 0.085, 0.105, 0.11, 0.114)
    t.box("brass", -0.008, 0.008, 0.02, 0.22, 0.11, 0.12)
    if R.random() < 0.4:
        t.box(pick("wine", "green", "blue"), -0.012, 0.012, 0.22, 0.31, -0.12, 0.06)
    return 0.25


def dagger(t):
    """on two pegs, a gilt or a jade hilt"""
    for a in (-0.1, 0.1):
        t.box("oak", a - 0.01, a + 0.01, 0, 0.07, -0.02, 0.03)
    t.box("pewter", -0.05, 0.17, 0.07, 0.092, 0, 0.007)
    t.box(pick("gold", "jade", "wax"), -0.16, -0.06, 0.07, 0.093, -0.005, 0.014)
    t.box("gold", -0.062, -0.05, 0.05, 0.112, -0.006, 0.015)
    return 0.37


def conch(t):
    m = "wax"
    for k in range(5):
        r = 0.055 - k * 0.009
        t.box(m, -0.09 + k * 0.035, -0.055 + k * 0.035, 0.06 - r, 0.06 + r, -r, r)
    t.box("flesh", -0.085, -0.02, 0.03, 0.06, 0.05, 0.058)
    t.box("fresco-red", -0.01, 0.0, 0.02, 0.1, -0.042, 0.042)
    return 0.22


def plates(t):
    n = R.randrange(3, 8)
    for k in range(n):
        t.box(pick("pewter", "wax", "brass"), -0.09, 0.09, k * 0.014, k * 0.014 + 0.01, -0.07, 0.07)
    if R.random() < 0.5:
        t.box("gold", -0.03, 0.03, n * 0.014, n * 0.014 + 0.09, -0.03, 0.03)
        t.box("gold", -0.04, 0.04, n * 0.014 + 0.05, n * 0.014 + 0.09, -0.04, 0.04)
    return 0.21


def sticks(t):
    h = R.uniform(0.16, 0.26)
    for a in (-0.045, 0.045):
        t.box("brass", a - 0.03, a + 0.03, 0, 0.015, -0.03, 0.03)
        t.box("brass", a - 0.009, a + 0.009, 0.015, h, -0.009, 0.009)
        t.box("brass", a - 0.018, a + 0.018, h, h + 0.015, -0.018, 0.018)
    return 0.2


def crown(t):
    t.box("wine", -0.09, 0.09, 0, 0.05, -0.09, 0.09)
    for s in (-1, 1):
        t.box("gold", -0.08, 0.08, 0.05, 0.08, s * 0.08, s * 0.07)
        t.box("gold", s * 0.08, s * 0.07, 0.05, 0.08, -0.08, 0.08)
    for a in (-0.075, -0.025, 0.025, 0.075):
        t.box("gold", a - 0.009, a + 0.009, 0.08, 0.115, 0.07, 0.08)
    t.box("jade", -0.01, 0.01, 0.055, 0.075, 0.08, 0.086)
    return 0.23


GOODS = [mask, pot, pot, figure, figure, bell, mirror, beads, codex, casket, casket, helm, dagger, conch, plates, sticks]


def goods(t, w, y, tickets=0.7, d=0.13, kinds=GOODS):
    """a shelf's length of them, `w` wide, at height y of t"""
    a = -w / 2 + 0.05
    last = None
    while a < w / 2 - 0.12:
        if R.random() < 0.1:
            a += R.uniform(0.05, 0.16)
            continue
        f = pick(*kinds)
        if f is last:
            continue
        last = f
        # its width is not known until it is made: made off to one side of a, then a moved on
        mark, state = len(out), R.getstate()
        k = f(t.sub(0, d, y))
        del out[mark:]
        R.setstate(state)
        if a + k > w / 2:
            a += 0.08
            continue
        f(t.sub(a + k / 2, d, y))
        if R.random() < tickets:
            tag(t, a + k / 2 + R.uniform(-0.02, 0.02), y - 0.045, 0.262)
        a += k + R.uniform(0.0, 0.04)


def case(x, y, z, face, w, rows, h0=0.1, step=0.42, depth=0.26, tickets=0.7, kinds=GOODS, back="boards"):
    """an open-fronted case of shelves against a wall"""
    t = At(x, y, z, face)
    top = h0 + rows * step
    t.box(back, -w / 2, w / 2, 0, top, 0, 0.02)
    n = max(1, round(w / 1.3))
    for k in range(n + 1):
        a = -w / 2 + k * w / n
        t.box("timber", a - 0.02, a + 0.02, 0, top, 0.02, depth)
    t.box("timber", -w / 2, w / 2, 0, h0 - 0.03, 0.02, depth - 0.03)
    for j in range(rows + 1):
        t.box("oak", -w / 2 - 0.02, w / 2 + 0.02, h0 + j * step - 0.03, h0 + j * step, 0, depth + 0.01)
    t.box("timber", -w / 2 - 0.05, w / 2 + 0.05, top, top + 0.06, 0, depth + 0.05)
    for j in range(rows):
        for k in range(n):
            s = t.sub(-w / 2 + (k + 0.5) * w / n, 0)
            goods(s, w / n - 0.06, h0 + j * step, tickets, 0.13, kinds)
    return top


def weight(x, y, z, r, h, n, m="oldstone"):
    """a stone weight, a ring in its head, its number cut in the side toward the door"""
    rod(m, x, y, z, y + h, r)
    rod(m, x, y + h, z, y + h + r * 0.3, r * 0.6)
    q = r * 0.3
    for s in (-1, 1):
        box("iron", x - 0.014, y + h + r * 0.3, z + s * q, x + 0.014, y + h + r * 0.3 + q * 1.4, z + s * (q - 0.02))
    box("iron", x - 0.014, y + h + r * 0.3 + q * 1.4 - 0.02, z - q, x + 0.014, y + h + r * 0.3 + q * 1.4, z + q)
    u = r * 0.14
    number(on("z", x + r, 1), z, y + h * 0.25, n, "hollow", u, 0.005)


def crate(x, y, z, w=0.7, d=0.5, h=0.45, open_=False, fill=None):
    m = pick("boards", "oak")
    n = max(2, round(h / 0.16))
    for i in range(n):
        y0, y1 = y + i * h / n + 0.006, y + (i + 1) * h / n - 0.006
        for s in (-1, 1):
            box(m, x - w / 2, y0, z + s * d / 2, x + w / 2, y1, z + s * (d / 2 - 0.02))
            box(m, x + s * w / 2, y0, z - d / 2, x + s * (w / 2 - 0.02), y1, z + d / 2)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box("timber", x + sx * w / 2, y, z + sz * (d / 2 + 0.012), x + sx * (w / 2 - 0.06), y + h, z + sz * (d / 2 - 0.02))
    if open_:
        box("straw", x - w / 2 + 0.02, y, z - d / 2 + 0.02, x + w / 2 - 0.02, y + h * 0.72, z + d / 2 - 0.02)
        for _ in range(26):
            a, c = x + R.uniform(-0.45, 0.45) * w, z + R.uniform(-0.45, 0.45) * d
            box("straw", a - 0.05, y + h * 0.72, c - 0.006, a + 0.05, y + h * 0.72 + R.uniform(0.01, 0.05), c + 0.006)
        t = At(x, y + h * 0.72, z, pick("n", "s", "e", "w"))
        for a in (-w * 0.25, w * 0.2):
            (fill or pick(pot, figure, bell, casket, helm))(t.sub(a if t.face in "ns" else a * d / w, 0))
    else:
        for k in range(3):
            box(m, x - w / 2, y + h, z - d / 2 + k * d / 3 + 0.004, x + w / 2, y + h + 0.02, z - d / 2 + (k + 1) * d / 3 - 0.004)
        if R.random() < 0.6:
            box("wine", x - 0.05, y + h * 0.4, z + d / 2 + 0.012, x + 0.05, y + h * 0.4 + 0.1, z + d / 2 + 0.017)


def sack(x, y, z, k=1.0, m="linen"):
    box(m, x - 0.2 * k, y, z - 0.16 * k, x + 0.2 * k, y + 0.34 * k, z + 0.16 * k)
    box(m, x - 0.23 * k, y + 0.05 * k, z - 0.19 * k, x + 0.23 * k, y + 0.26 * k, z + 0.19 * k)
    box(m, x - 0.09 * k, y + 0.34 * k, z - 0.07 * k, x + 0.09 * k, y + 0.45 * k, z + 0.07 * k)
    box("oak", x - 0.075 * k, y + 0.355 * k, z - 0.075 * k, x + 0.075 * k, y + 0.38 * k, z + 0.075 * k)


def scales(x, y, z, along="x", k=1.0, m="brass", tip=0.02):
    """a counter's balance"""
    def b(mt, a0, a1, y0, y1, w):
        if along == "x":
            box(mt, x + a0 * k, y + y0 * k, z - w * k, x + a1 * k, y + y1 * k, z + w * k)
        else:
            box(mt, x - w * k, y + y0 * k, z + a0 * k, x + w * k, y + y1 * k, z + a1 * k)
    b("timber", -0.16, 0.16, 0, 0.03, 0.09)
    b(m, -0.014, 0.014, 0.03, 0.44, 0.014)
    b(m, -0.24, 0.24, 0.4, 0.42, 0.008)
    b("gold", -0.02, 0.02, 0.42, 0.47, 0.012)
    for s in (-1, 1):
        d = 0.13 + s * tip
        for q in (-0.05, 0.05):
            b("iron", s * 0.23 + q - 0.003, s * 0.23 + q + 0.003, d, 0.4, 0.003)
        b(m, s * 0.23 - 0.075, s * 0.23 + 0.075, d - 0.015, d, 0.05)
        b(m, s * 0.23 - 0.05, s * 0.23 + 0.05, d - 0.015, d, 0.075)


def strip(x, y, z, l, along="x", m=None):
    """a name: a strip of paper hung from its end, its marks down it"""
    m = m or pick("wax", "wax", "linen", "wax", "pale")
    w = R.uniform(0.02, 0.032)
    if along == "x":
        box(m, x - w, y - l, z - 0.002, x + w, y, z + 0.002)
        for j in range(2):
            q = y - l * (0.25 + 0.36 * j)
            box("dark", x - w * 0.5, q - l * 0.09, z - 0.004, x + w * 0.4, q + l * 0.09, z + 0.004)
    else:
        box(m, x - 0.002, y - l, z - w, x + 0.002, y, z + w)
        for j in range(2):
            q = y - l * (0.25 + 0.36 * j)
            box("dark", x - 0.004, q - l * 0.09, z - w * 0.5, x + 0.004, q + l * 0.09, z + w * 0.4)


def names(x0, z0, x1, z1, y, step=0.1, l=(0.14, 0.3), gaps=0.12):
    """a cord hung with them, sagging"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    a0, a1 = (x0, x1) if along == "x" else (z0, z1)
    n = max(4, round((a1 - a0) / 0.4))
    sag = lambda f: -0.1 * 4 * f * (1 - f)
    for k in range(n):
        f = (k + 0.5) / n
        p, q = a0 + (a1 - a0) * k / n, a0 + (a1 - a0) * (k + 1) / n
        yy = y + sag(f)
        if along == "x":
            box("straw", p, yy - 0.004, z0 - 0.004, q, yy + 0.004, z0 + 0.004)
        else:
            box("straw", x0 - 0.004, yy - 0.004, p, x0 + 0.004, yy + 0.004, q)
    a = a0 + 0.06
    while a < a1 - 0.05:
        if R.random() > gaps:
            yy = y + sag((a - a0) / (a1 - a0)) + 0.002
            if along == "x":
                strip(a, yy, z0, R.uniform(*l), "x")
            else:
                strip(x0, yy, a, R.uniform(*l), "z")
        a += step * R.uniform(0.8, 1.35)


def chain(x, z, y0, y1, r=0.016, m="iron"):
    y = y0
    k = 0
    while y < y1:
        e = min(y1, y + 0.1)
        if k % 2:
            box(m, x - r, y, z - r * 0.4, x + r, e + 0.01, z + r * 0.4)
        else:
            box(m, x - r * 0.4, y, z - r, x + r * 0.4, e + 0.01, z + r)
        y = e
        k += 1


# ==== the shell ========================================================
FD = (212.0, 213.7, G, 2.75)                              # the front door
E0 = [(209.15, 211.05, 1.05, 3.25, True), (214.65, 216.55, 1.05, 3.25, True), (218.7, 219.9, 1.35, 3.0, True)]
LD1, LD2, LD3 = (212.2, 213.5, F1, F1 + 2.3), (212.2, 213.5, F2, F2 + 2.3), (214.2, 215.6, F3, F3 + 2.2)
E1 = [(209.3, 210.7, F1 + 0.8, F1 + 2.5), (215.0, 216.4, F1 + 0.8, F1 + 2.5), (218.9, 220.1, F1 + 0.8, F1 + 2.4)]
E2 = [(209.3, 210.7, F2 + 0.8, F2 + 2.4), (215.0, 216.4, F2 + 0.8, F2 + 2.4), (218.9, 220.1, F2 + 0.8, F2 + 2.3)]
E3 = [(210.4, 211.5, F3 + 0.75, F3 + 1.95), (218.3, 219.4, F3 + 0.75, F3 + 1.95)]
WD = (218.7, 219.8, G, G + 2.3)                           # the yard door
WW = [(215.25, 216.35, 1.15, 2.65), (215.25, 216.55, F1 + 0.8, F1 + 2.45), (218.4, 219.6, F1 + 0.8, F1 + 2.4), (215.25, 216.45, F2 + 0.8, F2 + 2.35), (218.4, 219.6, F2 + 0.8, F2 + 2.35), (214.2, 215.6, F3 + 0.7, F3 + 2.0)]
NW = [(-22.0, -20.9, 2.6, 4.0), (-18.4, -17.4, F1 + 0.85, F1 + 2.4), (-22.2, -20.9, F1 + 1.7, F1 + 3.1), (-18.4, -17.4, F2 + 0.85, F2 + 2.35), (-22.2, -20.9, F2 + 1.6, F2 + 2.95), (-24.6, -23.4, F3 + 0.7, F3 + 1.85), (-19.6, -18.4, F3 + 0.7, F3 + 1.85)]


def cut(hs, y0, y1):
    return [(h[0], h[1], max(h[2], y0 - 1), min(h[3], y1)) + tuple(h[4:]) for h in hs if h[2] < y1 and h[3] > y0]


# the front: a stone foot to the first floor, an ochre wash over it; plaster within
for m, y0, y1 in (("stone", 0, F1 - 0.35), ("fresco-ochre", F1 - 0.35, EV)):
    wall(m, XB + 0.04, Z0, X1, Z1, y0, y1, cut([FD, LD1, LD2, LD3] + E0 + E1 + E2 + E3, y0, y1))
wall("limewash", XB, ZA, XB + 0.04, ZB, G, EV, [FD, LD1, LD2, LD3] + E0 + E1 + E2 + E3)
wall("bands", X0, Z0, XA - 0.04, Z1, 0, EV, [WD] + WW)
wall("limewash", XA - 0.04, ZA, XA, ZB, 0, EV, [WD] + WW)
wall("bands", XA - 0.04, ZB + 0.04, XB + 0.04, Z1, 0, EV, NW)
wall("limewash", XA, ZB, XB, ZB + 0.04, 0, EV, NW)
box("brick", XA - 0.04, 0, Z0, XB + 0.04, EV, ZA - 0.04)   # against the inn
box("limewash", XA, 0, ZA - 0.04, XB, EV, ZA)
for a0, a1, y0, y1, *r in E0 + E1 + E2 + E3:
    c = None if y0 < F1 or y0 > F3 else pick("wine", "linen", "ochre")
    window(XB, a0, X1, a1, y0, y1, c, -1, bool(r))
for a0, a1, y0, y1 in WW:
    window(X0, a0, XA, a1, y0, y1, "linen" if F2 < y0 < F3 and a0 < 217 else None, 1)
for a0, a1, y0, y1 in NW:
    window(a0, ZB, a1, Z1, y0, y1, None, -1)
box("dark", X0 + 0.05, 0, Z0 + 0.05, X1 - 0.05, G - 0.06, Z1 - 0.05)

# ---- the front dressed: rustication, surrounds, frets, quoins
b = on("z", X1, 1)
holes = [FD] + E0
y, row = 0.45, 0
while y < F1 - 0.55:
    a = Z0
    while a < Z1 - 0.01:
        e = min(Z1, a + (0.62 if row % 2 else 0.9) + R.uniform(0, 0.35))
        if Z1 - e < 0.35:
            e = Z1
        if not any(h[0] - 0.24 < e and h[1] + 0.24 > a and h[2] - 0.2 < y + 0.4 and h[3] + 0.24 > y for h in holes):
            b(pick("stone", "stone", "trim", "pale"), a + 0.012, e - 0.012, y + 0.012, y + 0.39, 0, pick(0.03, 0.045, 0.045, 0.06))
        a = e
    y += 0.4
    row += 1
b("trim", Z0, FD[0] - 0.3, 0, 0.45, 0, 0.1)
b("trim", FD[1] + 0.3, Z1, 0, 0.45, 0, 0.1)
for a0, a1, y0, y1, *_ in E0:                              # arched lights: voussoirs, a sill on brackets
    c, r = (a0 + a1) / 2, (a1 - a0) / 2
    for k in range(11):
        q = math.pi * (k + 0.5) / 11
        z, yy = c + math.cos(q) * (r + 0.1), y1 - r + math.sin(q) * (r + 0.1)
        b("trim" if k % 2 else "oldstone", z - 0.13, z + 0.13, yy - 0.12, yy + 0.12, 0, 0.1 if k == 5 else 0.07)
    for s in (a0 - 0.2, a1):
        b("trim", s, s + 0.2, y0, y1 - r, 0, 0.07)
    b("trim", a0 - 0.26, a1 + 0.26, y0 - 0.14, y0, 0, 0.16)
    for q in (a0 + 0.1, a1 - 0.1):
        b("trim", q - 0.07, q + 0.07, y0 - 0.34, y0 - 0.14, 0, 0.12)
    q = a0 + 0.14
    while q < a1 - 0.05:                                   # barred: it is that sort of shop
        b("iron", q - 0.011, q + 0.011, y0, y1 - (r - math.sqrt(max(0, r * r - (q - c) ** 2))), -0.12, -0.098)
        q += 0.17
    b("iron", a0, a1, y0 + 0.5, y0 + 0.53, -0.125, -0.093)
for hs, k in ((E1, 0.2), (E2, 0.2), (E3, 0.14)):
    for a0, a1, y0, y1 in hs:
        for s in (a0 - 0.14, a1):
            b("trim", s, s + 0.14, y0, y1, 0, 0.05)
        b("trim", a0 - 0.2, a1 + 0.2, y0 - 0.12, y0, 0, 0.12)
        b("trim", a0 - 0.18, a1 + 0.18, y1, y1 + k, 0, 0.07)
        b("trim", a0 - 0.24, a1 + 0.24, y1 + k, y1 + k + 0.07, 0, 0.14)
        if hs is not E3:
            for s, q in ((-1, a0 - 0.14), (1, a1 + 0.14)):    # shutters folded back
                m = "fresco-blue"
                b(m, q, q + s * 0.6, y0, y1, 0, 0.035)
                for j in range(int((y1 - y0) / 0.13)):
                    b("timber", q + s * 0.06, q + s * 0.54, y0 + 0.06 + j * 0.13, y0 + 0.1 + j * 0.13, 0.035, 0.05)
for y in (F1 - 0.4, F2 - 0.42, F3 - 0.42):                    # the string courses, a painted fret in each
    b("trim", Z0, Z1, y - 0.1, y - 0.02, 0, 0.1)
    b("fresco-red", Z0, Z1, y - 0.02, y + 0.34, 0, 0.02)
    fret(b, Z0 + 0.05, Z1 - 0.05, y + 0.01, 0.05, 0.02, 0.05, "trim")
    b("trim", Z0, Z1, y + 0.34, y + 0.42, 0, 0.12)
for k in range(24):                                          # quoins
    y = F1 + 0.05 + k * 0.38
    if y + 0.36 > EV - 0.1 or any(q - 0.55 < y < q + 0.45 for q in (F2 - 0.42, F3 - 0.42)):
        continue
    w = 0.42 if k % 2 else 0.27
    b("trim", Z0, Z0 + w, y, y + 0.35, 0, 0.045)
    b("trim", Z1 - w, Z1, y, y + 0.35, 0, 0.045)
    box("trim", X1 - w, y, Z1, X1 + 0.045, y + 0.35, Z1 + 0.045)
# the wash gone in patches, to the stone and old blue under it
for _ in range(110):
    a, y, r = R.uniform(Z0 + 0.4, Z1 - 0.6), R.uniform(F1 + 0.3, EV - 0.4), R.uniform(0.12, 0.42)
    if any(h[0] < a + 1.3 * r and h[1] > a - 1.3 * r and h[2] < y + r and h[3] > y - r for h in [LD1, LD2, LD3] + E1 + E2 + E3):
        continue
    for k in range(4):
        q, h_ = r * R.uniform(0.4, 1), r * R.uniform(0.2, 0.6)
        o = R.uniform(-0.3, 0.3) * r
        b(pick("fresco-blue", "bands", "bands", "plaster"), a - q + o, a + q + o, y - h_ - o, y + h_ - o, 0, 0.004 + 0.0012 * k)

# ---- the stepped gables, the ridge along x between them
STEPS = 5
mz = (Z0 + Z1) / 2
for x0, x1, s, face in ((XB + 0.05, X1, 1, X1), (X0, XA - 0.05, -1, X0)):
    for k in range(STEPS):
        hw = 7.1 - k * 1.32
        y0 = EV + k * 0.92
        hs = [(214.25, 215.55, EV + 1.1, EV + 2.5)] if k in (1, 2) else []
        wall("fresco-ochre" if s > 0 else "bands", x0, mz - hw, x1, mz + hw, y0, y0 + 0.92, cut(hs, y0, y0 + 0.92))
        for q in (-1, 1):                                     # each step capped, its riser a slope and a panel
            c = mz + q * hw
            box("trim", x0 - 0.06, y0 + 0.92, c + q * 0.08, x1 + 0.06, y0 + 1.04, c - q * 1.4)
            if s > 0:
                b("trim", c - q * 0.1, c - q * 1.2, y0 + 0.2, y0 + 0.28, 0, 0.05)
                b("trim", c - q * 0.1, c - q * 1.2, y0 + 0.7, y0 + 0.78, 0, 0.05)
                b("fresco-red", c - q * 0.18, c - q * 1.12, y0 + 0.28, y0 + 0.7, 0, 0.012)
                b("trim", c - q * 0.42, c - q * 0.86, y0 + 0.34, y0 + 0.64, 0.012, 0.04)
                b("fresco-blue", c - q * 0.52, c - q * 0.76, y0 + 0.4, y0 + 0.58, 0.04, 0.05)
    window(min(x0, x1), 214.25, max(x0, x1), 215.55, EV + 1.1, EV + 2.5, None, -s)
top = EV + STEPS * 0.92
# on the top step, a trader walking: his pack on its brow-band, his staff, his long nose
hx = X1 - 0.24
box("trim", hx - 0.3, top + 0.12, mz - 0.62, hx + 0.3, top + 0.3, mz + 0.62)
t = At(hx, top + 0.3, mz, "e")
S_ = "oldstone"
for s, d in ((-1, 0.16), (1, -0.14)):
    t.box(S_, s * 0.05, s * 0.17, 0, 0.62, d - 0.07, d + 0.07)
    t.box(S_, s * 0.04, s * 0.18, 0, 0.08, d - 0.08, d + 0.14)
t.box(S_, -0.2, 0.2, 0.5, 0.72, -0.13, 0.13)
t.box(S_, -0.19, 0.19, 0.72, 1.16, -0.11, 0.13)
t.box(S_, -0.11, 0.11, 1.16, 1.46, -0.06, 0.18)
t.box("hollow", -0.08, 0.08, 1.33, 1.36, 0.18, 0.184)
t.box(S_, -0.03, 0.03, 1.22, 1.34, 0.18, 0.31)                # the nose that goes before him
t.box("trim", -0.13, 0.13, 1.4, 1.47, -0.09, 0.2)
t.box("brick", -0.27, 0.27, 0.74, 1.44, -0.46, -0.12)         # the pack
for q in (0.86, 1.06, 1.28):
    t.box("trim", -0.28, 0.28, q, q + 0.04, -0.47, -0.12)
t.box("trim", -0.1, 0.1, 1.44, 1.52, -0.36, -0.2)
t.box(S_, 0.19, 0.29, 0.86, 1.1, -0.05, 0.28)
t.box("timber", 0.24, 0.285, 0, 1.75, 0.24, 0.285)
t.box("gold", 0.2, 0.325, 1.75, 1.92, 0.22, 0.31)

# ---- the hoist: a beam out over the square, a rope, a crate on its way to the second floor
by_ = EV + 2.75
box("timber", X1 - 2.4, by_, mz - 0.13, X1 + 1.5, by_ + 0.26, mz + 0.13)
box("trim", X1, by_ - 0.12, mz - 0.24, X1 + 0.12, by_ + 0.38, mz + 0.24)
for k in range(5):
    box("timber", X1, by_ - 0.18 * (k + 1), mz - 0.06, X1 + 0.9 - k * 0.18, by_ - 0.18 * k, mz + 0.06)
rod("iron", X1 + 1.2, by_ - 0.34, mz, by_ - 0.02, 0.12)
box("straw", X1 + 1.18, F2 + 1.5, mz - 0.02, X1 + 1.22, by_ - 0.3, mz + 0.02)
box("iron", X1 + 1.14, F2 + 1.36, mz - 0.05, X1 + 1.26, F2 + 1.5, mz + 0.05)
for s in (-1, 1):
    for k in range(5):
        box("straw", X1 + 1.18, F2 + 0.62 + k * 0.15, mz + s * (0.36 - k * 0.075), X1 + 1.22, F2 + 0.79 + k * 0.15, mz + s * (0.31 - k * 0.075))
crate(X1 + 1.2, F2 + 0.16, mz, 0.62, 0.74, 0.46, False)
# the loading doors: boards, a sill, a bar across at the hand
for n_, (a0, a1, y0, y1) in enumerate((LD1, LD2, LD3)):
    for s in (a0 - 0.2, a1):
        b("trim", s, s + 0.2, y0, y1, 0, 0.09)
    b("trim", a0 - 0.28, a1 + 0.28, y1, y1 + 0.24, 0, 0.12)
    b("trim", a0 - 0.34, a1 + 0.34, y1 + 0.24, y1 + 0.32, 0, 0.18)
    b("oak", a0 - 0.1, a1 + 0.1, y0 - 0.08, y0, -0.46, 0.34)
    for q in (a0 + 0.12, a1 - 0.12):
        for k in range(3):
            b("trim", q - 0.07, q + 0.07, y0 - 0.08 - 0.09 * (k + 1), y0 - 0.08 - 0.09 * k, 0, 0.28 - k * 0.09)
    for y in (0.95, 0.5):
        b("iron", a0, a1, y0 + y, y0 + y + 0.04, -0.3, -0.26)
    for s, q in ((-1, a0 - 0.02), (1, a1 + 0.02)):            # its leaves stand open, folded on the wall
        for k in range(3):
            b("boards" if k % 2 else "timber", q + s * (0.2 + k * 0.21), q + s * (0.2 + (k + 1) * 0.21 - 0.01), y0 + 0.04, y1, 0, 0.05)
        for y in (0.4, 1.7):
            b("iron", q + s * 0.2, q + s * 0.78, y0 + y, y0 + y + 0.06, 0.05, 0.062)

# ---- the door, and what hangs over it: a gilt balance taller than a man
for s in (FD[0] - 0.3, FD[1]):
    b("oldstone", s, s + 0.3, 0, 2.75, 0, 0.16)
    b("trim", s - 0.05, s + 0.35, 0, 0.4, 0, 0.22)
    b("trim", s - 0.05, s + 0.35, 2.62, 2.8, 0, 0.22)
    for k in range(5):
        number(b, s + 0.15, 0.62 + k * 0.4, (s > 212.5) * 5 + k + 1, "fresco-red", 0.03, 0.168)
b("trim", FD[0] - 0.4, FD[1] + 0.4, 2.8, 3.22, 0, 0.2)
fret(b, FD[0] - 0.3, FD[1] + 0.3, 2.86, 0.05, 0.2, 0.23, "fresco-red")
b("trim", FD[0] - 0.5, FD[1] + 0.5, 3.22, 3.34, 0, 0.34)
box("trim", X1 - 0.02, 0.0, FD[0] - 0.35, X1 + 0.42, 0.165, FD[1] + 0.35)
c = (FD[0] + FD[1]) / 2
for y0, y1, w in ((3.34, 3.44, 0.2), (3.44, 3.95, 0.045), (3.95, 4.02, 0.09)):
    b("gold", c - w, c + w, y0, y1, 0.12, 0.2)
b("gold", c - 1.05, c + 1.05, 3.86, 3.92, 0.13, 0.19)
for s in (-1, 1):
    b("gold", c + s * 1.05, c + s * 1.13, 3.84, 3.97, 0.12, 0.2)
    for q in (-0.2, 0.0, 0.2):
        for k in range(3):
            b("gold", c + s * 0.95 + q * (k + 0.5) / 3 - 0.008, c + s * 0.95 + q * (k + 0.5) / 3 + 0.008, 3.86 - 0.12 * (k + 1), 3.86 - 0.12 * k, 0.15, 0.166)
    b("gold", c + s * 0.95 - 0.24, c + s * 0.95 + 0.24, 3.46, 3.5, 0.06, 0.26)
    b("gold", c + s * 0.95 - 0.16, c + s * 0.95 + 0.16, 3.41, 3.46, 0.08, 0.24)
door("front", (XB + X1) / 2, FD[0], "z", 0.85, G, 2.6, "lo", -1)
door("front-half", (XB + X1) / 2, FD[0] + 0.85, "z", 0.85, G, 2.6, "hi", -1)
for z in (FD[0] - 0.62, FD[1] + 0.62):                        # lanterns on brackets
    box("iron", X1, 2.62, z - 0.015, X1 + 0.42, 2.65, z + 0.015)
    box("iron", X1, 2.3, z - 0.012, X1 + 0.03, 2.65, z + 0.012)
    lantern(X1 + 0.38, 2.62, z, 2.2)
# in front: a bench for those deciding, a barrow, the stone the square's own weights are tried by
bench(X1 + 0.42, 0.16, 210.1, 1.5, "z")
weight(X1 + 0.42, 0.16, 214.35, 0.24, 0.4, 20)
crate(X1 + 0.5, 0.16, 216.9, 0.5, 0.7, 0.42)
crate(X1 + 0.46, 0.6, 216.95, 0.42, 0.56, 0.36)
for k in range(3):
    b("wax", 217.45 + k * 0.33, 217.7 + k * 0.33, 1.5 + 0.1 * (k % 2), 1.86 + 0.1 * (k % 2), 0.06, 0.066)     # bills: wanted, wanted, wanted
    for j in range(4):
        b("dark", 217.48 + k * 0.33, 217.62 + k * 0.33 + 0.03 * (j % 2), 1.57 + 0.1 * (k % 2) + j * 0.06, 1.585 + 0.1 * (k % 2) + j * 0.06, 0.066, 0.07)

# ---- the roof: two slopes, a lantern of lights over the well
RISE, ROWS, RUN = 0.25, 18, 7.45 / 18


def course(lo, hi, c0, c1, y, holes=()):
    a = lo
    while a < hi - 0.01:
        e = min(hi, a + R.uniform(0.7, 1.5))
        if hi - e < 0.3:
            e = hi
        parts = [(a, e)]
        for h in holes:
            if c1 > h[1] and c0 < h[3]:
                parts = [q for p in parts for q in ((p[0], min(p[1], h[0])), (max(p[0], h[2]), p[1])) if q[1] - q[0] > 0.02]
        d = pick(0, 0, 0, 0.012, 0.02)
        for p in parts:
            box("roof", p[0], y - 0.09, c0, p[1], y + RISE - 0.02 - d, c1)
        a = e


LX0, LX1, LZ0, LZ1 = -21.3, -18.5, 213.7, 216.1               # the lantern's opening
FLUE = (-21.75, 216.75, -20.65, 217.3)
for i in range(ROWS):
    y = EV + i * RISE
    for s in (-1, 1):
        c0, c1 = mz + s * (7.4 - i * RUN), mz + s * (7.4 - (i + 1) * RUN - 0.2)
        course(XA - 0.05, XB + 0.05, min(c0, c1), max(c0, c1), y, [(LX0, LZ0, LX1, LZ1), FLUE])
        if i % 4 == 1:                                          # purlins
            z = mz + s * (7.4 - (i + 1) * RUN)
            for x0, x1 in (((XA, LX0), (LX1, XB)) if LZ0 - 0.2 < z < LZ1 + 0.2 else ((XA, XB),)):
                box("timber", x0, y - 0.24, z - 0.08, x1, y - 0.09, z + 0.08)
yr = EV + ROWS * RISE
for x0, x1 in ((XA - 0.05, LX0), (LX1, XB + 0.05)):
    x = x0
    while x < x1:
        box("roof", x, yr - 0.12, mz - 0.17, min(x1, x + 0.42), yr + 0.1 - pick(0, 0.015), mz + 0.17)
        x += 0.42
ly0, ly1 = yr - 0.75, yr + 0.85
for x in (LX0, LX1):
    box("timber", x - 0.08, ly0, LZ0 - 0.08, x + 0.08, ly0 + 0.4, LZ1 + 0.08)
for z in (LZ0, LZ1):
    box("timber", LX0, ly0, z - 0.08, LX1, ly0 + 0.4, z + 0.08)
for x in (LX0, (LX0 + LX1) / 2, LX1):
    for z in (LZ0, LZ1):
        box("timber", x - 0.07, ly0 + 0.4, z - 0.07, x + 0.07, ly1, z + 0.07)
for z in (LZ0, LZ1):                                            # leaded, open to the sky's light
    for k in range(9):
        x = LX0 + (k + 0.5) * (LX1 - LX0) / 9
        box("iron", x - 0.008, ly0 + 0.4, z - 0.01, x + 0.008, ly1, z + 0.01)
    box("iron", LX0, (ly0 + ly1) / 2 + 0.2, z - 0.012, LX1, (ly0 + ly1) / 2 + 0.22, z + 0.012)
for x in (LX0, LX1):
    for k in range(7):
        z = LZ0 + (k + 0.5) * (LZ1 - LZ0) / 7
        box("iron", x - 0.01, ly0 + 0.4, z - 0.008, x + 0.01, ly1, z + 0.008)
for k in range(5):
    q = 0.3 - k * 0.27
    box("copper", LX0 - q, ly1 + k * 0.17, LZ0 - q, LX1 + q, ly1 + (k + 1) * 0.17, LZ1 + q)
rod("gold", (LX0 + LX1) / 2, ly1 + 0.85, (LZ0 + LZ1) / 2, ly1 + 1.15, 0.09)
box("iron", (LX0 + LX1) / 2 - 0.015, ly1 + 1.15, (LZ0 + LZ1) / 2 - 0.015, (LX0 + LX1) / 2 + 0.015, ly1 + 1.9, (LZ0 + LZ1) / 2 + 0.015)
box("gold", (LX0 + LX1) / 2 - 0.02, ly1 + 1.6, (LZ0 + LZ1) / 2 - 0.5, (LX0 + LX1) / 2 + 0.02, ly1 + 1.66, (LZ0 + LZ1) / 2 + 0.5)
for s in (-1, 1):
    box("gold", (LX0 + LX1) / 2 - 0.1, ly1 + 1.38, (LZ0 + LZ1) / 2 + s * 0.5 - 0.1, (LX0 + LX1) / 2 + 0.1, ly1 + 1.42, (LZ0 + LZ1) / 2 + s * 0.5 + 0.1)
    box("gold", (LX0 + LX1) / 2 - 0.01, ly1 + 1.42, (LZ0 + LZ1) / 2 + s * 0.5 - 0.01, (LX0 + LX1) / 2 + 0.01, ly1 + 1.62, (LZ0 + LZ1) / 2 + s * 0.5 + 0.01)
# the chimney: one breast through every floor
for y0, y1 in ((G, C0), (F1, C1), (F2, C2), (F3, yr + 1.3)):
    box("brick", FLUE[0], y0 if y0 > 1 else 2.5, FLUE[1], FLUE[2], y1, FLUE[3])
box("trim", FLUE[0] - 0.08, yr + 1.0, FLUE[1] - 0.08, FLUE[2] + 0.08, yr + 1.15, FLUE[3] + 0.08)
for x in (-21.5, -20.9):
    rod("roof", x, yr + 1.3, 217.02, yr + 1.75, 0.14)
# eaves on the lane's side, tie irons, a drainpipe
b = on("x", Z1, 1)
b("trim", X0, X1, EV - 0.3, EV - 0.02, 0, 0.22)
for k in range(22):
    b("trim", X0 + 0.2 + k * 0.5, X0 + 0.36 + k * 0.5, EV - 0.5, EV - 0.3, 0, 0.16)
for y in (F1 - 0.42, F2 - 0.44, F3 - 0.44):
    b("trim", X0, X1, y, y + 0.12, 0, 0.07)
    for x in (-25.6, -19.9):
        b("iron", x - 0.03, x + 0.03, y - 0.35, y + 0.4, 0.07, 0.1)
        b("iron", x - 0.22, x + 0.22, y + 0.02, y + 0.08, 0.07, 0.095)
for along, at, s, hs in (("x", Z1, 1, NW), ("z", X0, -1, WW)):
    b = on(along, at, s)
    for a0, a1, y0, y1 in hs:
        b("trim", a0 - 0.18, a1 + 0.18, y0 - 0.12, y0, 0, 0.12)
        for q in (a0 - 0.12, a1):
            b("trim", q, q + 0.12, y0, y1, 0, 0.04)
        b("trim", a0 - 0.16, a1 + 0.16, y1, y1 + 0.18, 0, 0.06)
        if y0 < 3:
            for k in range(6):
                q = a0 + (k + 0.5) * (a1 - a0) / 6
                b("iron", q - 0.012, q + 0.012, y0, y1, 0.02, 0.044)

# ==== floors, beams, the well ==========================================
flags(W1, ZA, XB, N0)
flags(XA, ZA, W0, D0)
flags(XA, D1, W0, N0)
flags(XA, N1, XB, ZB)
flags(W0, 209.0, W1, 210.1)
flags(W0, 216.05, W1, 217.15)
flags(-26.2, N0, -25.1, N1)
flags(-19.0, N0, -17.9, N1)
flags(XB, FD[0], X1, FD[1])
flags(X0, WD[0], XA, WD[1])
WELL = (WX0, WZ0, WX1, WZ1)
RH = [(XA, ZA, XB, ZB)]
E_1, E_2, E_3 = SX + 23 * 0.28, SX + 19 * 0.28, SX + 18 * 0.28
floor(F1, RH, [WELL, (SX, SZ, E_1, ZB)])
floor(F2, RH, [WELL, (SX, SZ, E_2, ZB)])
floor(F3, RH, [WELL, (SX, SZ, E_3, ZB)])
for y, d in ((C0, 0.22), (C1, 0.2), (C2, 0.2)):
    beams(W1, WX0, ZA, N0, y, 1.3, "x", d)
    beams(WX1, XB, ZA, N0, y, 1.3, "x", d)
    beams(WX0, WX1, ZA, WZ0, y, 1.2, "z", d)
    beams(WX0, WX1, WZ1, N0, y, 1.2, "z", d)
    beams(XA, W0, ZA, D0, y, 1.2, "x", d - 0.04)
    beams(XA, W0, D1, N0, y, 1.2, "x", d - 0.04)
    beams(XA, XB, N1, SZ, y, 1.25, "z", d - 0.04)
    for x in (WX0, WX1):                                      # the well's trimmers
        box("timber", x - 0.12, y - 0.3, WZ0 - 0.12, x + 0.12, y + 0.3, WZ1 + 0.12)
    for z in (WZ0, WZ1):
        box("timber", WX0, y - 0.3, z - 0.12, WX1, y + 0.3, z + 0.12)
    for z0, z1, x, s in ((WZ0, WZ1, WX0, 1), (WZ0, WZ1, WX1, -1)):   # a painted fret round its lip
        q = on("z", x + s * 0.12, s)
        q("fresco-ochre", z0, z1, y - 0.1, y + 0.28, 0, 0.008)
        fret(q, z0 + 0.14, z1 - 0.14, y - 0.06, 0.05, 0.008, 0.03, "fresco-red")
    for z, s in ((WZ0, 1), (WZ1, -1)):
        q = on("x", z + s * 0.12, s)
        q("fresco-ochre", WX0 + 0.12, WX1 - 0.12, y - 0.1, y + 0.28, 0, 0.008)
        fret(q, WX0 + 0.16, WX1 - 0.16, y - 0.06, 0.05, 0.008, 0.03, "fresco-red")
for x in (WX0, WX1):                                          # its four posts, floor on floor
    for z in (WZ0, WZ1):
        for y0, y1 in ((G, C0 - 0.3), (F1, C1 - 0.3), (F2, C2 - 0.3), (F3, EV + 2.6)):
            box("timber", x - 0.11, y0, z - 0.11, x + 0.11, y1, z + 0.11)
            if y0 < 1:
                box("stone", x - 0.17, y0, z - 0.17, x + 0.17, y0 + 0.35, z + 0.17)
            if y1 < EV:
                sx, sz = (1 if x < CX else -1), (1 if z < CZ else -1)
                for k in range(4):                            # brackets
                    e = 0.5 - k * 0.11
                    box("timber", x, y1 - 0.12 * (k + 1), z - 0.05, x + sx * (0.11 + e), y1 - 0.12 * k, z + 0.05)
                    box("timber", x - 0.05, y1 - 0.12 * (k + 1), z, x + 0.05, y1 - 0.12 * k, z + sz * (0.11 + e))
                box("oldstone", x - 0.13, y0 + 1.62, z - 0.13, x + 0.13, y0 + 1.7, z + 0.13)
for y in (F1, F2, F3):
    rail(WX0 + 0.1, WZ0, WX1 - 0.1, WZ0, y, (False, False))
    rail(WX0 + 0.1, WZ1, WX1 - 0.1, WZ1, y, (False, False))
    rail(WX0, WZ0 + 0.1, WX0, WZ1 - 0.1, y, (False, False))
    rail(WX1, WZ0 + 0.1, WX1, WZ1 - 0.1, y, (False, False))

# ---- the great balance. Its beam hangs at the first floor's height, its pans just off the ground
by, bh = 7.0, 1.45
hang = EV + 2.62
box("timber", WX0, hang, CZ - 0.16, WX1, hang + 0.3, CZ + 0.16)
box("timber", WX0 - 0.14, hang, WZ0 - 0.1, WX0 + 0.14, hang + 0.28, WZ1 + 0.1)
box("timber", WX1 - 0.14, hang, WZ0 - 0.1, WX1 + 0.14, hang + 0.28, WZ1 + 0.1)
chain(CX, CZ, by + 0.62, hang, 0.03)
box("iron", CX - 0.05, by - 0.12, CZ - 0.03, CX + 0.05, by + 0.62, CZ + 0.03)
for k in range(7):                                            # the beam: deepest at the middle, its ends curled
    a, h_ = k * bh / 7, 0.17 - 0.016 * k
    for s in (-1, 1):
        box("brass", CX - 0.055, by - h_ * 0.5, CZ + s * a, CX + 0.055, by + h_, CZ + s * (a + bh / 7 + 0.002))
        box("gold", CX - 0.062, by + h_ * 0.1, CZ + s * (a + 0.06), CX + 0.062, by + h_ * 0.4, CZ + s * (a + 0.15))
for s in (-1, 1):
    box("brass", CX - 0.05, by, CZ + s * bh, CX + 0.05, by + 0.24, CZ + s * (bh + 0.08))
    box("brass", CX - 0.05, by + 0.18, CZ + s * (bh - 0.12), CX + 0.05, by + 0.24, CZ + s * bh)
rod("brass", CX, by - 0.12, CZ, by + 0.26, 0.13)
box("gold", CX - 0.02, by + 0.26, CZ - 0.02, CX + 0.02, by + 0.95, CZ + 0.02)   # its tongue, a hair off true
for s, pan in ((-1, 0.62), (1, 0.44)):
    z = CZ + s * bh
    for k in range(4):                                        # four chains from a ring, spreading in their last metres
        ax, az = math.cos(k * math.pi / 2 + math.pi / 4) * 0.46, math.sin(k * math.pi / 2 + math.pi / 4) * 0.46
        for j in range(12):
            f = 1 - j / 12
            y0 = pan + j * 0.13
            box("iron", CX + ax * f - 0.009, y0, z + az * f - 0.009, CX + ax * f + 0.009, y0 + 0.14, z + az * f + 0.009)
    chain(CX, z, pan + 1.56, by, 0.02)
    rod("brass", CX, pan + 1.5, z, pan + 1.6, 0.05)
    rod("brass", CX, pan - 0.06, z, pan, 0.56)
    rod("brass", CX, pan - 0.1, z, pan - 0.06, 0.38)
    for k in range(16):                                       # the rim
        a = 2 * math.pi * k / 16
        box("gold" if k % 4 == 0 else "brass", CX + math.cos(a) * 0.55 - 0.1, pan, z + math.sin(a) * 0.55 - 0.1, CX + math.cos(a) * 0.55 + 0.1, pan + 0.05, z + math.sin(a) * 0.55 + 0.1)
z = CZ - bh                                                   # in the high pan a bell with its mouth stopped; in the low one what it comes to
rod("bronze", CX, 0.62, z, 0.72, 0.33)
rod("bronze", CX, 0.72, z, 1.05, 0.27)
rod("bronze", CX, 1.05, z, 1.2, 0.19)
box("iron", CX - 0.03, 1.2, z - 0.09, CX + 0.03, 1.32, z + 0.09)
fret(on("z", CX + 0.27, 1), z - 0.2, z + 0.2, 0.8, 0.025, 0, 0.012, "gold")
box("linen", CX - 0.2, 0.6, z - 0.2, CX + 0.2, 0.625, z + 0.2)
z = CZ + bh
weight(CX - 0.16, 0.44, z - 0.16, 0.19, 0.3, 20)
weight(CX + 0.2, 0.44, z - 0.2, 0.13, 0.22, 5)
weight(CX + 0.12, 0.44, z + 0.2, 0.16, 0.26, 13)
weight(CX - 0.26, 0.44, z + 0.22, 0.09, 0.15, 1)
for s in (-1, 1):                                             # rings worn in the paving under them
    for k in range(20):
        a = 2 * math.pi * k / 20
        box("trim", CX + math.cos(a) * 0.72 - 0.1, G - 0.004, CZ + s * bh + math.sin(a) * 0.72 - 0.1, CX + math.cos(a) * 0.72 + 0.1, G + 0.005, CZ + s * bh + math.sin(a) * 0.72 + 0.1)

# ==== the stairs =======================================================
across(SZ, ZB, SX, G, 24, 0.175)
handrail(SZ + 0.05, SX, G, 24, 0.175)
across(SZ, ZB, SX, F1, 20, 0.175)
handrail(SZ + 0.05, SX, F1, 20, 0.175)
across(SZ, ZB, SX, F2, 19, 3.35 / 19)
handrail(SZ + 0.05, SX, F2, 19, 3.35 / 19)
for y in (G, F1, F2):
    box("oak", SX - 0.1, y, SZ - 0.02, SX + 0.04, y + 1.25, SZ + 0.12)
    rod("oak", SX - 0.03, y + 1.25, SZ + 0.05, y + 1.38, 0.07)
rail(SX + 1.3, SZ - 0.03, E_1, SZ - 0.03, F1, (False, True))
rail(SX + 1.3, SZ - 0.03, E_2, SZ - 0.03, F2, (False, True))
rail(SX, SZ - 0.03, E_3, SZ - 0.03, F3, (True, True))
rail(SX - 0.02, SZ, SX - 0.02, ZB, F3, (False, False))
for k in range(1, 21):                                        # boarded in under the first flight
    a, y = SX + k * 0.28, G + k * 0.175 - 0.2
    if y > G + 0.05:
        box("boards" if k % 2 else "timber", a, G, SZ + 0.02, a + 0.277, y, SZ + 0.05)
for k in range(7):                                            # who went up, cut in the boards one to a tread, and few lately
    a = SX + 2.9 + k * 0.5
    number(on("x", SZ + 0.02, -1), a, G + 1.0, R.randrange(3, 19), "hollow", 0.014, 0.004)

# ==== the inner walls and their doors ==================================
inner(W0, ZA, W1, N0, G, C0, [(209.0, 210.1), (216.05, 217.15)])
inner(W0, ZA, W1, N0, F1, C1, [(210.0, 211.1), (214.6, 215.7)])
inner(W0, ZA, W1, N0, F2, C2, [(210.0, 211.1), (214.6, 215.7)])
inner(XA, D0, W0, D1, G, C0)
inner(XA, D0, W0, D1, F1, C1)
inner(XA, D0, W0, D1, F2, C2)
inner(XA, N0, XB, N1, G, C0, [(-26.2, -25.1), (-19.0, -17.9)])
inner(XA, N0, XB, N1, F1, C1, [(-19.0, -17.9)])
inner(XA, N0, XB, N1, F2, C2, [(-19.0, -17.9)])
MX, MN = (W0 + W1) / 2, (N0 + N1) / 2
door("assay", MX, 216.05, "z", 1.1, G, H, "hi", -1)
door("pass", -26.2, MN, "x", 1.1, G, H, "lo", 1)
door("stairs", -19.0, MN, "x", 1.1, G, H, "hi", 1)
door("pledges", MX, 210.0, "z", 1.1, F1, H, "lo", -1)
door("edurne", MX, 214.6, "z", 1.1, F1, H, "hi", -1)
door("kitchen", -19.0, MN, "x", 1.1, F1, H, "hi", 1)
door("tull", MX, 210.0, "z", 1.1, F2, H, "lo", -1)
door("unai", MX, 214.6, "z", 1.1, F2, H, "hi", -1)
door("passage", -19.0, MN, "x", 1.1, F2, H, "hi", 1)
door("yard", (X0 + XA) / 2, WD[0], "z", 1.1, G, 2.3, "lo", 1)

# the strong room's: a grille, not boards, so what is in there can be looked at and not touched
n_, parts = "door-buyer-strong", []


def bar(tag_, m, a0, a1, y0, y1, o0, o1):
    parts.append(f"{n_}-{tag_}")
    box(m, MX + o0, G + y0, 209.0 + a0, MX + o1, G + y1, 209.0 + a1, parts[-1])


for k in range(9):
    bar(f"v{k}", "iron", 0.03 + k * 0.128, 0.052 + k * 0.128, 0.03, H - 0.03, -0.011, 0.011)
for k, y in enumerate((0.03, 0.55, 1.0, 1.5, H - 0.07)):
    bar(f"h{k}", "iron", 0.015, 1.085, y, y + 0.04, -0.016, 0.016)
bar("p", "brass", 0.9, 1.05, 0.98, 1.22, -0.035, 0.035)
bar("q", "dark", 0.965, 0.985, 1.07, 1.12, -0.038, 0.038)
doors.append(f"mech {n_} hinge {','.join(parts)} {mm(MX)} {mm(G)} {mm(209.0)} y 0 -1700 0 - 0")
doors.append(f"use {n_} door {n_}")

# ==== the weighing hall ================================================
# behind the counter: the wall of what came in this month
case(W1, G, 213.05, "e", 5.6, 7, 0.55, 0.4, 0.24)
t = At(W1, G, 213.05, "e")
for k in range(16):                                            # drawers under it
    a = -2.72 + (k % 8) * 0.68
    y = 0.02 + (k // 8) * 0.25
    t.box("oak", a, a + 0.66, y, y + 0.23, 0.22, 0.25)
    t.box("brass", a + 0.29, a + 0.37, y + 0.1, y + 0.125, 0.25, 0.27)
# the counter: panelled, a brass rule and a slab of touchstone let into its top
cx0, cx1, cz0, cz1 = -22.65, -22.0, 210.5, 215.2
box("timber", cx0 + 0.05, G, cz0 + 0.05, cx1 - 0.05, G + 0.96, cz1 - 0.05)
box("oak", cx0 - 0.03, G + 0.96, cz0 - 0.03, cx1 + 0.05, G + 1.02, cz1 + 0.03)
box("oak", cx0, G, cz0, cx1, G + 0.1, cz1)
for i in range(6):
    z0 = cz0 + 0.1 + i * 0.76
    box("oak", cx1 - 0.05, G + 0.18, z0, cx1 - 0.03, G + 0.88, z0 + 0.7)
    box("fresco-red", cx1 - 0.03, G + 0.26, z0 + 0.08, cx1 - 0.024, G + 0.8, z0 + 0.62)
    number(on("z", cx1 - 0.024, 1), z0 + 0.35, G + 0.38, (1, 5, 20, 100, 400, 0)[i], "gold", 0.045, 0.012)
ty = G + 1.02
box("brass", cx1 - 0.06, ty, cz0 + 0.1, cx1 - 0.03, ty + 0.006, cz1 - 0.1)
scales(-22.32, ty, 212.0, "z", 1.25)
box("dark", -22.45, ty, 212.9, -22.15, ty + 0.03, 213.3)
for k in range(5):
    box("gold", -22.4 + k * 0.05, ty + 0.03, 212.95 + 0.02 * k, -22.394 + k * 0.05, ty + 0.034, 213.2)
book(-22.38, ty, 213.75, True)
box("timber", -22.55, ty, 214.35, -22.1, ty + 0.04, 215.0)     # the nest of brass weights
for k in range(7):
    r = 0.045 - k * 0.0055
    rod("brass", -22.44 + (k % 2) * 0.2, ty + 0.04, 214.44 + k * 0.08, ty + 0.04 + r * 2.1, r)
casket(At(-22.3, ty, 211.55, "e"))
candle(-22.5, ty, 211.3, True)
candle(-22.5, ty, 214.15, False)
box("wine", -22.6, ty, 210.65, -22.1, ty + 0.006, 211.15)
t = At(-22.35, ty + 0.006, 210.9, "e")
crown(t)
box("wax", -22.3, ty, 213.35, -22.12, ty + 0.012, 213.52)       # the note: a red seal on it, not opened
box("fresco-red", -22.225, ty + 0.012, 213.42, -22.19, ty + 0.018, 213.455)
box("iron", -22.62, ty, 212.6, -22.5, ty + 0.05, 212.7)         # a bell for service
rod("brass", -22.56, ty, 212.65, ty + 0.05, 0.045)
stool(-23.48, G, 214.9, 0.62)
# the south wall: the board of prices in the old count, the traders' staves before it
t = At(-20.6, G, ZA, "n")
t.box("timber", -1.35, 1.35, 1.2, 3.35, 0, 0.05)
t.box("dark", -1.27, 1.27, 1.28, 3.27, 0.05, 0.06)
bb = lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, 0.06 + o0, 0.06 + o1)
ICON = ["gold", "brass", "copper", "jade", "pewter", "iron"]
for j in range(6):
    y = 2.98 - j * 0.31
    bb(ICON[j], -1.15, -0.93, y - 0.05, y + 0.1, 0, 0.02)
    bb("wax", -0.8, -0.35, y + 0.02, y + 0.035, 0, 0.004)
    for k in range(3):
        n = [(300, 280, 260), (22, 21, 24), (11, 9, 12), (440, 400, 405), (7, 7, 8), (2, 1, 0)][j][k]
        number(bb, 0.0 + k * 0.48, y - 0.12, n, "wax", 0.036, 0.005)
for a in (-0.24, 0.24, 0.72):
    bb("wax", a - 0.003, a + 0.003, 1.33, 3.2, 0, 0.004)
for k in range(9):                                             # the staves: tied, papered, dabbed with black, a dish before them
    a = k * 0.7
    x, z = -23.2 + math.cos(a) * 0.05, 208.62 + math.sin(a) * 0.05
    box(pick("timber", "oak"), x - 0.017, G + 0.3, z - 0.017, x + 0.017, G + 2.0 + 0.07 * (k % 4), z + 0.017)
rod("oldstone", -23.2, G, 208.62, G + 0.32, 0.22)
for y in (0.7, 1.1, 1.5):
    rod("wax", -23.2, G + y, 208.62, G + y + 0.2, 0.085)
    rod("wine", -23.2, G + y + 0.09, 208.62, G + y + 0.12, 0.092)
    for k in range(4):
        box("dark", -23.12, G + y + 0.02 + 0.045 * k, 208.6 + 0.02 * (k % 2), -23.112, G + y + 0.035 + 0.045 * k, 208.63 + 0.02 * (k % 2))
for k in range(4):
    strip(-23.12 + 0.02 * k, G + 1.95 - 0.05 * k, 208.72, 0.3, "x")
bowl(-22.8, G + 0.0, 208.75, "ochre")
candle(-22.75, G, 208.5, False, False)
# the bench under the south window for those who are waiting, the boy's end of it worn
bench(-18.4, G, 208.52, 1.9)
box("green", -19.2, G + 0.46, 208.42, -18.75, G + 0.5, 208.64)
# the hearth against the north wall
hx0, hx1 = -22.05, -20.35
box("stone", hx0, G, 216.55, hx1, G + 0.12, N0)
for x0, x1 in ((hx0 + 0.05, hx0 + 0.35), (hx1 - 0.35, hx1 - 0.05)):
    box("brick", x0, G + 0.12, 216.75, x1, G + 1.25, N0)
box("dark", hx0 + 0.35, G + 0.12, N0 - 0.03, hx1 - 0.35, G + 1.25, N0)
box("oldstone", hx0 - 0.08, G + 1.25, 216.62, hx1 + 0.08, G + 1.47, N0)
fret(on("x", 216.62, -1), hx0, hx1, G + 1.27, 0.028, 0, 0.014, "fresco-red")
for k in range(5):
    q = k * 0.055
    box("brick", hx0 + 0.02 + q, G + 1.47 + k * 0.2, 216.75, hx1 - 0.02 - q, G + 1.67 + k * 0.2, N0)
for x, z, a in ((-21.4, 217.0, 0.3), (-21.05, 217.05, 0.26), (-21.2, 216.92, 0.35)):
    rod("timber", x, G + 0.16, z, G + 0.24, 0.06)
    box("timber", x - a, G + 0.2, z - 0.05, x + a, G + 0.3, z + 0.05)
for _ in range(26):
    x, z, q = R.uniform(-21.6, -20.8), R.uniform(216.85, 217.15), R.uniform(0.015, 0.04)
    box("lamp" if R.random() < 0.6 else "dark", x - q, G + 0.12, z - q, x + q, G + 0.13 + q * 2, z + q)
anchor("hearth-buyer", -21.2, G + 0.45, 216.95)
t = At(-21.2, G + 1.47, 216.7, "s")
for a, f in ((-0.75, figure), (-0.45, sticks), (0.0, mask), (0.4, conch), (0.72, bell)):
    f(t.sub(a, 0.02))
settle(-19.55, G, 217.12, "s", 1.0, "wine")
chair(-22.75, G, 216.45, "e", "ochre")
# the window backs: the two best things in the town, turned to face the street
for z in (210.1, 215.6):
    box("oak", XB - 0.42, G, z - 0.8, XB, G + 0.8, z + 0.8)
    box("wine", XB - 0.4, G + 0.8, z - 0.78, XB - 0.02, G + 0.812, z + 0.78)
    for j in range(2):
        box("timber", XB - 0.43, G + 0.12, z - 0.72 + j * 0.76, XB - 0.42, G + 0.68, z - 0.06 + j * 0.76)
    t = At(XB - 0.22, G + 0.812, z, "e")
    for a, f in ((-0.58, helm), (-0.26, figure), (0.02, mask), (0.33, crown if z < 212 else casket), (0.62, mirror)):
        f(t.sub(a, 0))
# lanterns over the counter and by the door; weights for the great balance ranked along the well
lantern(-22.6, C0 - 0.22, 212.85, 2.75, False)
lantern(-17.65, C0 - 0.22, 212.85, 2.85, True)
for k, (r, h_, n) in enumerate(((0.21, 0.36, 40), (0.19, 0.32, 20), (0.17, 0.28, 15), (0.145, 0.24, 10), (0.12, 0.2, 5))):
    weight(-20.2 + k * 0.34, G, 209.93, r, h_, n)
rug(-18.15, 211.95, -17.15, 213.75, G, "wine", "ochre", "blue")
t = At(-20.0, G, N0, "s")
for a, m in ((-0.25, "jade"), (0.35, "fresco-ochre"), (-1.75, "oldstone")):
    mask(t.sub(a, 0.0, 2.35), m)

# ==== the strong room ==================================================
case(XA, G, 210.55, "e", 4.5, 5, 0.12, 0.5, 0.26, 0.25, [crown, casket, mask, casket, mirror, beads, sticks, figure])
chest(-24.65, G, 211.5, "w", 1.1)
chest(-24.65, G, 212.45, "w", 0.8, "iron")
box("timber", -26.5, G, 212.2, -25.5, G + 0.5, 212.85)
for k in range(3):                                             # bars of bronze and of gold, stacked crosswise
    for i in range(4 - k):
        m = "gold" if k == 2 else "bronze"
        if k % 2:
            box(m, -26.4 + k * 0.05, G + 0.5 + k * 0.07, 212.28 + i * 0.13, -25.65 - k * 0.05, G + 0.565 + k * 0.07, 212.38 + i * 0.13)
        else:
            box(m, -26.4 + i * 0.2 + k * 0.08, G + 0.5 + k * 0.07, 212.28, -26.24 + i * 0.2 + k * 0.08, G + 0.565 + k * 0.07, 212.78)
t = At(-25.6, G, ZA, "n")                                       # crests, the ones he is paid for: a wall of them, each in a square with a number under it
t.box("timber", -1.3, 1.3, 0.9, 2.75, 0, 0.03)
for i in range(6):
    for j in range(4):
        a, y = -1.08 + i * 0.43, 1.02 + j * 0.44
        t.box("dark", a - 0.18, a + 0.18, y, y + 0.38, 0.03, 0.034)
        if (i, j) in ((4, 0), (5, 0)):
            continue
        m = pick("gold", "brass", "jade", "fresco-red", "fresco-blue", "pewter")
        k = (i * 3 + j) % 5
        t.box(m, a - 0.09, a + 0.09, y + 0.12, y + 0.33, 0.034, 0.05)
        t.box(m, a - 0.06, a + 0.06, y + 0.08, y + 0.12, 0.034, 0.05)
        c = "wax" if m not in ("pewter",) else "wine"
        if k == 0:
            t.box(c, a - 0.012, a + 0.012, y + 0.1, y + 0.31, 0.05, 0.056)
            t.box(c, a - 0.07, a + 0.07, y + 0.21, y + 0.234, 0.05, 0.056)
        elif k == 1:
            for q in range(3):
                t.box(c, a - 0.07 + q * 0.03, a - 0.04 + q * 0.03 + 0.04, y + 0.15 + q * 0.05, y + 0.18 + q * 0.05, 0.05, 0.056)
        elif k == 2:
            t.box(c, a - 0.05, a + 0.05, y + 0.17, y + 0.27, 0.05, 0.056)
            t.box(m, a - 0.025, a + 0.025, y + 0.195, y + 0.245, 0.056, 0.06)
        elif k == 3:
            t.box(c, a - 0.07, a + 0.07, y + 0.28, y + 0.3, 0.05, 0.056)
            t.box(c, a - 0.045, a + 0.045, y + 0.22, y + 0.24, 0.05, 0.056)
            t.box(c, a - 0.02, a + 0.02, y + 0.16, y + 0.18, 0.05, 0.056)
        else:
            for s in (-1, 1):
                t.box(c, a + s * 0.02, a + s * 0.06, y + 0.14, y + 0.3, 0.05, 0.056)
        number(lambda m_, a0, a1, y0, y1, o0, o1: t.box(m_, a0, a1, y0, y1, 0.034 + o0, 0.034 + o1), a + 0.13, y + 0.02, i * 4 + j + 1, "wax", 0.008, 0.005)
lantern(-25.4, C0 - 0.2, 210.6, 2.7)

# ==== the assay room ===================================================
# a muffle furnace no bigger than a loaf oven, crucibles, the touchstone, a balance under a hood
box("brick", XA, G, 213.35, -26.3, G + 0.85, 214.55)
box("stone", XA, G + 0.85, 213.3, -26.25, G + 0.92, 214.6)
box("brick", XA, G + 0.92, 213.5, -26.45, G + 1.55, 214.4)
box("dark", -26.45, G + 1.0, 213.75, -26.43, G + 1.3, 214.15)
box("lamp", -26.43, G + 1.02, 213.82, -26.425, G + 1.16, 214.08)
box("brick", XA, G + 1.55, 213.7, -26.65, C0, 214.2)
anchor("hearth-buyer-assay", -26.2, G + 1.2, 213.95)
for k in range(5):
    rod(pick("clay", "wax", "stone"), -26.36 + 0.02 * (k % 2), G + 0.92, 213.42 + k * 0.27, G + 1.0 + 0.02 * (k % 3), 0.045)
tongs_ = At(XA, G, 214.95, "e")
for k in range(4):
    tongs_.box("iron", -0.2 + k * 0.12, -0.185 + k * 0.12, 1.2, 1.75, 0.01, 0.03)
    tongs_.box("iron", -0.17 + k * 0.12, -0.155 + k * 0.12, 1.2, 1.75, 0.01, 0.03)
# the night hatch: the window to the yard has a counter of its own, a drawer that goes through, a bell on a wire
box("oak", XA, G + 0.86, 215.1, -26.4, G + 0.92, 216.6)
for z in (215.15, 216.5):
    box("timber", -26.5, G, z, -26.42, G + 0.86, z + 0.08)
box("timber", XA, G + 0.6, 215.4, -26.42, G + 0.8, 216.2)
box("brass", -26.42, G + 0.68, 215.74, -26.39, G + 0.7, 215.86)
rod("brass", -26.75, 2.72, 216.55, 2.8, 0.05)
box("iron", -26.755, 2.8, 216.545, -26.745, C0, 216.555)
candle(-26.75, G + 0.92, 215.25, True)
sack(-26.75, G, 215.6, 0.8)
t = At(-24.75, G, D1, "n")                                      # the balance in its case, on a table against the south wall
table(-24.85, G, 213.5, 1.0, 0.62, "x", False)
box("timber", -25.25, G + 0.76, 213.25, -24.45, G + 0.8, 213.75)
for x in (-25.24, -24.49):
    for z in (213.26, 213.71):
        box("oak", x, G + 0.8, z, x + 0.03, G + 1.4, z + 0.03)
box("oak", -25.26, G + 1.4, 213.24, -24.44, G + 1.44, 213.76)
scales(-24.85, G + 0.8, 213.5, "x", 1.1, "brass", 0.0)
stool(-24.85, G, 214.2, 0.46)
t = At(W0, G, 214.9, "w")
shelf(t, 1.6, (1.3, 1.75), lambda x, y, z: (bottle(x, y, z), 0.13)[1])
number(on("z", W0, -1), 214.9, G + 2.2, 819, "fresco-red", 0.05, 0.004)

# ==== the packing passage and the yard door ============================
for x, z, o in ((-24.3, 218.0, True), (-23.4, 217.95, False), (-22.55, 218.0, True), (-20.9, 217.95, False)):
    crate(x, G, z, 0.78, 0.6, 0.5, o)
crate(-23.35, G + 0.52, 217.95, 0.6, 0.5, 0.36)
crate(-20.95, G + 0.52, 217.98, 0.62, 0.5, 0.4)
for x, z, k in ((-26.78, 217.8, 1.0), (-26.78, 218.25, 0.85), (-26.84, 220.7, 0.85), (-26.84, 221.2, 0.95)):
    sack(x, G, z, k)
barrel(-19.7, G, 217.95, 0.3, 0.75)
for k in range(6):
    box("straw", -19.86 + 0.06 * k, G + 0.7, 217.85 + 0.05 * (k % 3), -19.84 + 0.06 * k, G + 0.98 + 0.03 * (k % 3), 217.87 + 0.05 * (k % 3))
table(-17.5, G, 219.3, 1.5, 0.7, "z", False)                     # paper, string, a glue pot, by the light
box("wax", -17.75, G + 0.76, 218.75, -17.3, G + 0.78, 219.2)
box("straw", -17.6, G + 0.76, 219.5, -17.45, G + 0.86, 219.65)
bottle(-17.3, G + 0.76, 219.8)
pegs(At(-22.0, G, N1, "n"), 2.4, ["bag", "cloak", "hat", "cloak"])
lantern(-23.6, C0 - 0.2, 219.2, 2.75)

# ==== the first floor: the gallery, bought and waiting =================
case(-20.0, F1, ZA, "n", 5.6, 5, 0.1, 0.42, 0.25)
case(-22.6, F1, N0, "s", 1.4, 5, 0.1, 0.42, 0.25)
t = At(W1, F1, 212.85, "e")                                      # between the doors, arms and long things on the wall
t.box("timber", -1.55, 1.55, 0.7, 0.78, 0, 0.05)
t.box("timber", -1.55, 1.55, 1.7, 1.78, 0, 0.05)
for k in range(11):
    a = -1.42 + k * 0.284
    m = pick("oak", "timber")
    l = R.uniform(1.9, 2.45)
    t.box(m, a - 0.014, a + 0.014, 0.12, l, 0.05, 0.078)
    j = k % 4
    if j == 0:
        t.box("dark", a - 0.03, a + 0.03, l, l + 0.2, 0.055, 0.073)
        t.box("dark", a - 0.016, a + 0.016, l + 0.2, l + 0.28, 0.055, 0.073)
    elif j == 1:                                                  # a flat club edged with black glass
        t.box("oak", a - 0.045, a + 0.045, l - 0.75, l, 0.05, 0.075)
        for q in range(6):
            for s in (-1, 1):
                t.box("dark", a + s * 0.045, a + s * 0.075, l - 0.72 + q * 0.12, l - 0.63 + q * 0.12, 0.057, 0.069)
    elif j == 2:
        t.box("gold", a - 0.035, a + 0.035, l, l + 0.05, 0.04, 0.09)
        t.box(pick("green", "wine", "blue"), a - 0.05, a + 0.05, l - 0.3, l - 0.02, 0.078, 0.09)
    else:
        t.box("pewter", a - 0.022, a + 0.022, l, l + 0.26, 0.058, 0.07)
    tag(t, a, 1.52, 0.09)
painting(At(XB, F1, 214.3, "w"), 0.5, 0.62, 1.35, "face")
painting(At(XB, F1, 211.5, "w"), 0.5, 0.42, 1.45, "ship")
form = At(-17.45, F1, 208.75, "n")                               # a suit of somebody's, stood in the corner
rod("timber", -17.45, F1, 208.8, F1 + 1.4, 0.035)
rod("timber", -17.45, F1, 208.8, F1 + 0.05, 0.2)
form.box("ochre", -0.2, 0.2, 0.8, 1.38, -0.06, 0.16)              # quilted cotton, and a jaguar's face on its shoulders
for k in range(5):
    form.box("fresco-ochre", -0.202, 0.202, 0.86 + k * 0.1, 0.875 + k * 0.1, -0.062, 0.164)
form.box("ochre", -0.13, 0.13, 1.42, 1.72, -0.09, 0.2)
for s in (-1, 1):
    form.box("ochre", s * 0.06, s * 0.13, 1.72, 1.79, 0.0, 0.05)
    form.box("dark", s * 0.03, s * 0.08, 1.6, 1.63, 0.2, 0.204)
    form.box("ochre", s * 0.2, s * 0.32, 1.05, 1.36, -0.03, 0.13)
form.box("wax", -0.09, 0.09, 1.44, 1.47, 0.2, 0.21)
for k in range(12):
    form.box("dark", -0.17 + (k % 4) * 0.1, -0.13 + (k % 4) * 0.1, 0.9 + (k // 4) * 0.17, 0.94 + (k // 4) * 0.17, 0.164, 0.168)
rug(-23.75, 211.4, -21.8, 214.2, F1, "wine", "ochre", "green")
lantern(-22.75, C1 - 0.2, 212.85, F1 + 2.45)
lantern(-17.65, C1 - 0.2, 216.6, F1 + 2.45, False)

# ---- the pledge room: what is only lent, each with its ticket and a date
t = At(XA, F1, 210.55, "e")
t.box("timber", -2.2, 2.2, 1.86, 1.92, 0.24, 0.3)                   # a rail of coats
for s in (-2.15, 0, 2.1):
    t.box("timber", s, s + 0.05, 0, 1.92, 0.24, 0.3)
for k in range(13):
    a = -1.98 + k * 0.33
    m = pick("green", "blue", "leather", "wine", "timber", "purple", "ochre", "linen")
    if k == 7:
        m = "green"
    l = R.uniform(0.95, 1.35)
    t.box("oak", a - 0.012, a + 0.012, 1.78, 1.9, 0.26, 0.28)
    t.box(m, a - 0.05, a + 0.05, 1.8 - l, 1.8, 0.06, 0.5)
    t.box(m, a - 0.065, a + 0.065, 1.35, 1.72, 0.02, 0.1)
    t.box(m, a - 0.065, a + 0.065, 1.35, 1.72, 0.46, 0.54)
    t.box("brass", a - 0.055, a - 0.05, 1.3, 1.32, 0.3, 0.32)
    tag(t, a + 0.02, 1.6, 0.545, "wax")
t.box("oak", -2.2, 2.2, 2.08, 2.12, 0, 0.45)                       # over it: hats, a cradle, a drum, a fiddle
for a, k in ((-1.9, 0), (-1.2, 1), (-0.4, 2), (0.35, 3), (1.1, 0), (1.75, 2)):
    s = t.sub(a, 0.22, 2.12)
    if k == 0:
        s.box("leather", -0.16, 0.16, 0, 0.02, -0.16, 0.16)
        s.box("leather", -0.09, 0.09, 0.02, 0.13, -0.08, 0.08)
    elif k == 1:
        s.box("oak", -0.3, 0.3, 0.08, 0.3, -0.16, 0.16)
        s.box("linen", -0.27, 0.27, 0.3, 0.33, -0.13, 0.13)
        for q in (-0.25, 0.25):
            s.box("timber", q - 0.02, q + 0.02, 0, 0.09, -0.2, 0.2)
    elif k == 2:
        rod("timber", *s.p(0, 0)[:1], s.y, s.p(0, 0)[1], s.y + 0.28, 0.13)
        rod("wax", *s.p(0, 0)[:1], s.y + 0.28, s.p(0, 0)[1], s.y + 0.295, 0.135)
    else:
        s.box("brick", -0.2, 0.05, 0, 0.08, -0.08, 0.08)
        s.box("timber", 0.05, 0.32, 0.03, 0.06, -0.02, 0.02)
        s.box("wax", -0.18, 0.3, 0.085, 0.09, -0.004, 0.004)
    tag(t, a, 2.04, 0.46, "wax")
t = At(-25.6, F1, D0, "s")                                         # the wedding dress in the corner, a mirror, a child's horse
t.box("linen", 0.55, 1.05, 0.05, 1.05, 0.05, 0.5)
t.box("linen", 0.62, 0.98, 1.05, 1.5, 0.15, 0.42)
t.box("fresco-red", 0.62, 0.98, 1.02, 1.07, 0.14, 0.43)
for k in range(6):
    t.box(("fresco-red", "fresco-blue", "ochre")[k % 3], 0.57 + k * 0.08, 0.62 + k * 0.08, 0.12, 0.2, 0.5, 0.506)
tag(t, 0.8, 1.42, 0.43, "wax")
for a0, a1, y0, y1, d0, d1, m in ((-0.95, -0.35, 0.3, 0.52, 0.15, 0.35, "oak"), (-1.1, -0.92, 0.45, 0.8, 0.18, 0.32, "oak"), (-1.22, -1.0, 0.68, 0.82, 0.19, 0.31, "oak"), (-0.8, -0.5, 0.52, 0.55, 0.13, 0.37, "wine"), (-1.1, -0.2, 0.0, 0.05, 0.12, 0.16, "timber"), (-1.1, -0.2, 0.0, 0.05, 0.34, 0.38, "timber"), (-0.9, -0.85, 0.05, 0.3, 0.14, 0.36, "timber"), (-0.45, -0.4, 0.05, 0.3, 0.14, 0.36, "timber")):
    t.box(m, a0, a1, y0, y1, d0, d1)
tag(t, -0.65, 0.5, 0.36, "wax")
t = At(W0, F1, 209.15, "w")                                        # the ticket desk: a wall of pigeonholes, each with its half
t.box("timber", -0.75, 0.75, 1.05, 2.2, 0, 0.16)
for i in range(9):
    for j in range(6):
        t.box("dark", -0.7 + i * 0.156, -0.56 + i * 0.156, 1.1 + j * 0.18, 1.25 + j * 0.18, 0.16, 0.163)
        if R.random() < 0.7:
            t.box(pick("wax", "linen", "wax"), -0.69 + i * 0.156, -0.6 + i * 0.156, 1.1 + j * 0.18, 1.17 + j * 0.18, 0.163, 0.17)
t.box("oak", -0.75, 0.75, 0.74, 0.79, 0, 0.5)
t.box("timber", -0.72, 0.72, 0.1, 0.74, 0, 0.42)
book(-24.45, F1 + 0.79, 209.3, True)
candle(-24.4, F1 + 0.79, 208.7, True)
stool(-24.95, F1, 209.3, 0.46)
rug(-26.3, 209.5, -24.9, 211.5, F1, "blue", "linen", "wine")

# ---- Edurne's: a bench under the window, and every way there is of taking a name off a thing
box("oak", XA, F1 + 0.78, 215.0, -26.35, F1 + 0.86, 217.0)
for z in (215.05, 216.88):
    box("timber", -26.5, F1, z, -26.4, F1 + 0.78, z + 0.1)
bx = F1 + 0.86
box("leather", -26.85, bx, 215.55, -26.38, bx + 0.008, 216.35)
for k in range(9):                                                 # gravers, burnishers, a fine file, a brush
    z = 215.6 + k * 0.045
    box("iron", -26.7, bx + 0.008, z, -26.58, bx + 0.014, z + 0.008)
    box(pick("oak", "wax", "timber"), -26.58, bx + 0.008, z - 0.005, -26.48, bx + 0.024, z + 0.013)
t = At(-26.62, bx, 216.6, "e")
plates(t)
t = At(-26.6, bx, 215.25, "e")
bell(t)
candle(-26.9, bx, 216.95, True)
box("wax", -26.8, bx + 0.008, 216.08, -26.62, bx + 0.012, 216.3)     # paper laid on a plate and rubbed: the name comes up black
box("dark", -26.76, bx + 0.012, 216.12, -26.66, bx + 0.016, 216.26)
box("clay", -26.95, bx, 215.75, -26.85, bx + 0.06, 215.85)
box("dark", -26.94, bx + 0.06, 215.76, -26.86, bx + 0.064, 215.84)
stool(-25.95, F1, 215.95, 0.46)
t = At(-25.6, F1, N0, "s")                                          # done on the left, to do on the right
shelf(t, 2.5, (1.15, 1.55, 1.95), lambda x, y, z: (lambda q: (R.choice([plates, bell, casket, sticks, helm])(q)) + 0.03)(At(x + 0.09, y, z, "s")))
t.box("oak", -1.25, 1.25, 0.4, 0.44, 0, 0.35)
for a in (-1.2, 0, 1.16):
    t.box("timber", a, a + 0.04, 0, 0.4, 0, 0.33)
for k in range(8):
    casket(t.sub(-1.05 + k * 0.29, 0.17, 0.44)) if k % 2 else plates(t.sub(-1.05 + k * 0.29, 0.17, 0.44))
                                         # her cot, along the south wall
bed(XA, F1, 213.68, "e", 0.95, "purple", False)
boots(-24.6, F1, 213.6, "w")
for k in range(16):                                                  # a few strips drying over the bench; the rest she has taken up
    if k % 3:
        strip(-26.95, F1 + 2.62 - 0.02 * (k % 2), 215.0 + k * 0.13, R.uniform(0.15, 0.24), "z")
box("straw", -26.955, F1 + 2.615, 214.9, -26.945, F1 + 2.625, 217.1)

rug(-26.2, 214.75, -24.75, 216.4, F1, "purple", "ochre", "linen")
t = At(-25.5, F1, D1, "n")                                           # over the cot, rubbings of marks she liked, and one she didn't
for k, m in enumerate(("wax", "linen", "wax", "wax", "linen")):
    a, y = -1.0 + k * 0.42, 1.35 + 0.09 * (k % 2)
    t.box(m, a - 0.15, a + 0.15, y, y + 0.42, 0, 0.004)
    t.box("dark", a - 0.1, a + 0.1, y + 0.07, y + 0.35, 0.004, 0.007)
    if k == 3:                                                       # a crown
        for q in (-0.06, 0, 0.06):
            t.box("wax", a + q - 0.015, a + q + 0.015, y + 0.2, y + 0.28, 0.007, 0.01)
        t.box("wax", a - 0.075, a + 0.075, y + 0.14, y + 0.2, 0.007, 0.01)
    else:
        number(lambda m_, a0, a1, y0, y1, o0, o1: t.box(m_, a0, a1, y0, y1, 0.007, 0.01), a, y + 0.12, (13, 260, 0, 0, 52)[k], "wax", 0.026)

# ---- the kitchen, in the stair's passage: one table, a range against the chimney
box("brick", -21.95, F1, N1, -20.45, F1 + 0.8, N1 + 0.55)
box("iron", -22.0, F1 + 0.8, N1, -20.4, F1 + 0.86, N1 + 0.6)
box("dark", -21.5, F1 + 0.2, N1 + 0.55, -20.95, F1 + 0.6, N1 + 0.56)
for k in range(7):
    q, e = -21.45 + R.uniform(0, 0.42), R.uniform(0.02, 0.06)
    box("lamp" if k % 3 else "dark", q, F1 + 0.2, N1 + 0.56, q + e, F1 + 0.22 + e, N1 + 0.575)
rod("iron", -21.55, F1 + 0.86, N1 + 0.3, F1 + 1.1, 0.16)
box("iron", -21.75, F1 + 1.06, N1 + 0.29, -21.35, F1 + 1.09, N1 + 0.31)
jug(-20.8, F1 + 0.86, N1 + 0.3, "copper")
box("brick", -21.75, F1 + 0.86, N1, -20.65, C1, N1 + 0.12)
t = At(-23.4, F1, N1, "n")
shelf(t, 1.9, (1.2, 1.6, 2.0), crockery)
t.box("oak", -0.95, 0.95, 0.8, 0.86, 0, 0.5)
t.box("timber", -0.9, 0.9, 0, 0.8, 0, 0.45)
loaf(-23.9, F1 + 0.86, N1 + 0.25)
bowl(-23.2, F1 + 0.86, N1 + 0.28, "leaf")
ty = table(-18.0, F1, 218.85, 1.4, 0.76, "z", True, "linen")
jug(-18.0, ty, 219.1)
candle(-18.0, ty, 219.35, True)
bench(-17.32, F1, 218.95, 1.5, "z")
chair(-18.7, F1, 218.65, "w")
chair(-18.7, F1, 219.25, "w", "wine")                                # nobody sits in this one
box("timber", -26.9, F1 + 2.2, 217.62, -19.5, F1 + 2.24, 217.66)
for k in range(12):
    x = -26.5 + k * 0.42
    if -22.1 < x < -20.3 or k % 4 == 3:
        continue
    box(pick("leaf", "wine", "ochre", "leaf"), x - 0.05, F1 + 1.95 - 0.08 * (k % 2), 217.6, x + 0.05, F1 + 2.2, 217.68)
barrel(-26.7, F1, 217.9, 0.26, 0.7)

# ==== the second floor: the things that ought to look old ==============
def plinth(x, z, f, m="oldstone", w=0.24, h=0.92, cloth=None):
    box(m, x - w, F2, z - w, x + w, F2 + 0.1, z + w)
    box(m, x - w + 0.04, F2 + 0.1, z - w + 0.04, x + w - 0.04, F2 + h - 0.08, z + w - 0.04)
    box(m, x - w, F2 + h - 0.08, z - w, x + w, F2 + h, z + w)
    if cloth:                                                       # one is always kept covered
        box(cloth, x - w - 0.01, F2 + h - 0.3, z - w - 0.01, x + w + 0.01, F2 + h + 0.012, z + w + 0.01)
        box(cloth, x - 0.15, F2 + h, z - 0.15, x + 0.15, F2 + h + 0.34, z + 0.15)
        box(cloth, x - 0.1, F2 + h + 0.34, z - 0.1, x + 0.1, F2 + h + 0.44, z + 0.1)
        return
    f(At(x, F2 + h, z, "n" if z < 212 else "s" if z > 215.5 else "w"))


for k, f in enumerate((mask, crown, codex, mirror, figure)):
    plinth(-22.6 + k * 1.15, 208.55, f)
plinth(-17.27, 211.5, conch)
plinth(-17.27, 214.35, None, cloth="wine")
plinth(-23.35, 216.85, casket)
plinth(-22.45, 216.85, helm)
plinth(-19.6, 216.95, beads)
t = At(-20.0, F2, ZA, "n")
for k in range(4):                                                   # hangings, their reds as red as the day they were dyed
    a = -2.05 + k * 1.15
    t.box("timber", a - 0.36, a + 0.36, 2.62, 2.66, 0.02, 0.06)
    t.box(("wine", "fresco-red", "purple", "blue")[k], a - 0.33, a + 0.33, 1.45, 2.62, 0.02, 0.03)
    fret(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), a - 0.29, a + 0.29, 1.52, 0.028, 0.03, 0.036, "ochre")
    fret(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), a - 0.29, a + 0.29, 2.36, 0.028, 0.03, 0.036, "ochre")
    c = ("ochre", "wax", "gold", "ochre")[k]
    for r in range(4):
        t.box(c, a - 0.2 + r * 0.05, a + 0.2 - r * 0.05, 1.8 + r * 0.05, 2.28 - r * 0.05, 0.03 + r * 0.0045, 0.034 + r * 0.0045) if r % 2 == 0 else t.box("dark", a - 0.2 + r * 0.05, a + 0.2 - r * 0.05, 1.8 + r * 0.05, 2.28 - r * 0.05, 0.03 + r * 0.0045, 0.034 + r * 0.0045)
rug(-23.75, 211.4, -21.8, 214.2, F2, "blue", "ochre", "wine")
armchair(-23.4, F2, 212.85, "e", "green")                              # where he sits with them, evenings
lantern(-22.75, C2 - 0.2, 212.0, F2 + 2.3)
painting(At(W1, F2, 213.6, "e"), 0.55, 0.7, 1.35, "face")

# ---- Tull's room
bed(-26.0, F2, D0, "s", 1.5, "wine", True, True)
box("oak", -25.1, F2, 212.45, -24.7, F2 + 0.55, D0)
candle(-24.9, F2 + 0.55, 212.68, True)
wardrobe(-25.0, F2, ZA, "n", 1.1)
washstand(XA, F2, 209.6, "e")
chest(-26.5, F2, 208.5, "n", 0.9)
rug(-26.7, 209.95, -24.7, 210.85, F2, "leather", "wine", "ochre")
boots(-24.45, F2, 211.7, "w")
t = At(XA, F2, 210.4, "e")                                              # a comb in a frame, on its own nail: his wife's
t.box("gold", -0.17, 0.17, 1.45, 1.75, 0, 0.02)
t.box("dark", -0.14, 0.14, 1.48, 1.72, 0.02, 0.024)
t.box("wax", -0.09, 0.09, 1.61, 1.67, 0.024, 0.034)
for k in range(9):
    t.box("wax", -0.088 + k * 0.021, -0.077 + k * 0.021, 1.54, 1.61, 0.024, 0.032)
t.box("wax", -0.1, 0.1, 1.3, 1.36, 0, 0.004)                             # and a slip of paper under it, folded so it can't be read

# ---- Unai's, as he left it
bed(-26.35, F2, D1, "n", 1.0, "green", False)
table(-26.7, F2, 215.85, 1.3, 0.55, "z", False)
book(-26.65, F2 + 0.76, 215.5, True)
candle(-26.8, F2 + 0.76, 216.3, False)
box("clay", -26.62, F2 + 0.76, 215.98, -26.52, F2 + 0.84, 216.08)
chair(-25.95, F2, 215.85, "w")
pegs(At(-25.4, F2, N0, "s"), 1.3, ["cloak", "bag", "hat"])
t = At(W0, F2, 213.85, "w")                                               # rope, spikes, a map of the lower floors inked on the wall
for k in range(4):
    t.box("straw", -0.2 - 0.02 * k, 0.2 + 0.02 * k, 1.0 + 0.05 * k, 1.03 + 0.05 * k, 0.01, 0.07)
    t.box("straw", -0.24 + 0.02 * k, -0.2 + 0.02 * k, 0.75, 1.4, 0.01, 0.05)
    t.box("straw", 0.16 + 0.02 * k, 0.2 + 0.02 * k, 0.75, 1.4, 0.01, 0.05)
t.box("oak", -0.02, 0.02, 1.36, 1.44, 0, 0.1)
b = on("z", XA, 1)
for k in range(5):
    y = F2 + 1.05 + k * 0.21
    b("dark", 213.55 + 0.1 * (k % 2), 214.75 - 0.08 * k, y, y + 0.012, 0, 0.004)
    b("dark", 213.55 + 0.1 * (k % 2), 213.562 + 0.1 * (k % 2), y, y + 0.21, 0, 0.004)
    b("dark", 214.74 - 0.08 * k, 214.752 - 0.08 * k, y, y + 0.21, 0, 0.004)
    b("dark", 213.9 + 0.13 * k, 213.95 + 0.13 * k, y, y + 0.09, 0, 0.004)
b("fresco-red", 214.2, 214.28, F2 + 1.92, F2 + 2.0, 0, 0.005)              # as far as he said he'd go
crate(-24.65, F2, 216.9, 0.6, 0.5, 0.4)

# ---- the passage: Itzal's bed at the end of it behind a curtain, the washing
bed(XB, F2, 221.03, "w", 0.95, "ochre", False)
box("iron", -19.15, F2 + 2.1, 220.42, XB, F2 + 2.13, 220.45)
for k in range(5):
    box("blue", -17.1 - k * 0.09, F2 + 0.1, 220.4 + 0.02 * (k % 2), -17.02 - k * 0.09, F2 + 2.12, 220.44 + 0.02 * (k % 2))
box("oak", -17.42, F2, 219.85, XB, F2 + 0.5, 220.25)
candle(-17.2, F2 + 0.5, 220.05, True)
t = At(-17.42, F2, N1, "n")                                                  # what she keeps: one of everything she was allowed
t.box("oak", -0.38, 0.38, 1.2, 1.23, 0, 0.2)
for a, f in ((-0.28, figure), (-0.1, bell), (0.1, conch), (0.3, figure)):
    f(t.sub(a, 0.1, 1.23))
wardrobe(-25.9, F2, N1, "n", 1.0)
chest(-24.4, F2, N1 + 0.27, "n", 0.9)
box("timber", -23.5, F2 + 2.2, 218.15, -19.4, F2 + 2.22, 218.17)
for k in range(8):
    x = -23.2 + k * 0.48
    box(pick("linen", "linen", "ochre", "blue", "wine"), x - 0.17, F2 + 2.2 - R.uniform(0.5, 0.8), 218.15, x + 0.17, F2 + 2.21, 218.17)
lantern(-24.6, C2 - 0.2, 219.3, F2 + 2.3)

# ==== the attic: the names =============================================
# floors of them, on cords from wall to wall over a man's head, and down the well
for i in range(9):
    names(XA + 0.05, ZA + 0.35 + i * 0.5, W0 + 2.4 if i % 3 else W0 + 2.6, ZA + 0.35 + i * 0.5, F3 + 2.52 - 0.1 * (i % 2), 0.13)
for i in range(8):
    names(XA + 0.05, 212.95 + i * 0.52, WX0 - 0.2, 212.95 + i * 0.52, F3 + 2.62 - 0.12 * (i % 3), 0.13)
for i in range(4):
    names(WX1 + 0.2, 209.3 + i * 0.72, XB - 0.05, 209.3 + i * 0.72, F3 + 2.4 + 0.06 * (i % 2), 0.12)
for i in range(5):
    names(XA + 0.05, 217.4 + i * 0.6, -18.2, 217.4 + i * 0.6, F3 + 2.36 - 0.05 * (i % 2), 0.15)
for i, (z, y) in enumerate(((WZ0 + 0.4, F3 + 1.9), (WZ0 + 0.9, F3 + 0.6), (WZ1 - 0.4, F3 + 1.6), (WZ1 - 0.85, F3 + 0.4), (WZ0 + 0.5, F2 + 2.3), (WZ1 - 0.45, F2 + 2.1), (WZ0 + 0.3, F2 + 0.7), (WZ1 - 0.3, F2 + 0.9))):
    names(WX0 + 0.12, z, WX1 - 0.12, z, y, 0.13, (0.16, 0.34))
for x in (WX0 + 0.35, WX1 - 0.35):
    for y in (F3 + 1.2, F3 - 0.8, F2 + 1.4):
        names(x, WZ0 + 0.15, x, WZ1 - 0.15, y, 0.15, (0.16, 0.32))
# trusses, the rafters' feet
for x in (-25.6, -22.6, -17.7):
    box("timber", x - 0.1, EV + 0.1, ZA, x + 0.1, EV + 0.32, ZB)
    box("timber", x - 0.09, EV + 0.32, mz - 0.1, x + 0.09, yr - 0.15, mz + 0.1)
    for s in (-1, 1):
        for k in range(16):
            z = mz + s * (6.65 - k * 0.42)
            y = EV + 0.24 + k * 0.255
            box("timber", x - 0.07, y - 0.12, z - 0.22, x + 0.07, y + 0.12, z + 0.22)
# the table where they are brought up, a lamp, a jar of paste, a stool; the ladder she hangs them from; the first ones
table(-25.9, F3, 214.9, 1.5, 0.75, "z", False)
ty = F3 + 0.76
candle(-25.75, ty, 215.45, True)
for k in range(7):
    box("wax", -26.15 + 0.02 * k, ty + 0.004 * k, 214.35 + 0.03 * k, -26.05 + 0.02 * k, ty + 0.004 * k + 0.005, 214.6 + 0.03 * k)
book(-25.85, ty, 214.85, True)
rod("clay", -26.1, ty, 215.4, ty + 0.12, 0.05)
stool(-25.2, F3, 214.9, 0.46)
for s in (-1, 1):
    box("oak", -23.6, F3, 211.0 + s * 0.22, -23.55, F3 + 2.2, 211.04 + s * 0.22)
for k in range(7):
    box("oak", -23.6, F3 + 0.25 + k * 0.28, 210.8, -23.55, F3 + 0.29 + k * 0.28, 211.24)
t = At(XA, F3, 210.6, "e")                                                     # pinned flat to the boards behind the cords: the oldest, brown as tea
t.box("boards", -1.9, 1.9, 0.5, 2.0, 0, 0.02)
for i in range(22):
    for j in range(4):
        if R.random() < 0.9:
            a, y = -1.8 + i * 0.165 + R.uniform(-0.01, 0.01), 0.62 + j * 0.34 + R.uniform(-0.015, 0.015)
            t.box(pick("straw", "ochre", "linen", "leather"), a - 0.03, a + 0.03, y, y + 0.25, 0.02, 0.026)
            t.box("dark", a - 0.012, a + 0.012, y + 0.05, y + 0.2, 0.026, 0.03)
for x, z in ((-26.5, 219.0), (-26.5, 220.3), (-25.7, 220.9)):                 # and what there was before there was string
    crate(x, F3, z, 0.7, 0.5, 0.45, False)
crate(-17.5, F3, 210.0, 0.5, 0.7, 0.45)
armchair(-17.75, F3, 217.0, "s", "wine")                                         # someone comes up here to sit, and it isn't her
candle(-17.2, F3 + 0.0, 216.4, False)
lantern(-22.3, EV + 0.1, 217.2, F3 + 1.95, True)
rug(-23.6, 212.0, -22.0, 214.4, F3, "leather", "timber", "ochre")

# ==== the yard, shared with the inn's back door ========================
yx0, yx1, yz1 = -33.8, X0, 222.0
wall("brick", yx0, 217.7, yx0 + 0.3, yz1, 0, 2.5)
wall("brick", yx0 + 0.3, yz1 - 0.35, yx1, yz1, 0, 2.5, [(-31.6, -29.6, 0, 2.6)])
box("trim", yx0 - 0.05, 2.5, 217.7, yx0 + 0.35, 2.62, yz1)
for x0, x1 in ((yx0 + 0.3, -31.6), (-29.6, yx1)):
    box("trim", x0, 2.5, yz1 - 0.4, x1, 2.62, yz1 + 0.05)
for x in (-31.6, -29.6):                                                          # the gate's piers; its leaves stand open
    s = -1 if x < -30.6 else 1
    box("stone", x, 0, yz1 - 0.42, x + s * 0.42, 2.9, yz1 + 0.07)
    box("trim", x - s * 0.05, 2.9, yz1 - 0.48, x + s * 0.47, 3.05, yz1 + 0.13)
    rod("oldstone", x + s * 0.21, 3.05, yz1 - 0.18, 3.35, 0.15)
    for k in range(5):
        box("boards" if k % 2 else "timber", x + s * 0.02, 0.08, yz1 - 0.45 - (k + 1) * 0.19, x + s * 0.08, 2.2, yz1 - 0.45 - k * 0.19 - 0.005)
    for y in (0.4, 1.8):
        box("iron", x + s * 0.0, y, yz1 - 1.38, x + s * 0.02, y + 0.06, yz1 - 0.42)
flags(-29.7, 217.2, X0, 221.4, (), 0.03)
flags(-31.5, 219.5, -29.7, 222.2, (), 0.03)
box("trim", X0 - 0.5, 0, WD[0] - 0.15, X0, 0.1, WD[1] + 0.15)
b = on("z", X0, -1)
for q in (WD[0] - 0.18, WD[1]):
    b("trim", q, q + 0.18, 0, 2.5, 0, 0.07)
b("trim", WD[0] - 0.24, WD[1] + 0.24, 2.5, 2.72, 0, 0.1)
for k in range(6):                                                                 # a pentice over the door and the hatch
    box("roof", X0 - 0.22 * (k + 1), 3.42 - k * 0.09, 214.95, X0 - 0.22 * k + 0.02, 3.52 - k * 0.09, 220.3)
for z in (215.0, 217.5, 220.2):
    for k in range(4):
        box("timber", X0 - 0.9 + k * 0.2, 2.96 - k * 0.12, z - 0.04, X0, 3.06 - k * 0.12, z + 0.04)
lantern(X0 - 0.55, 3.02, 217.55, 2.45)
b("oak", 215.2, 216.4, 1.02, 1.08, 0, 0.3)                                          # the hatch's outer sill
box("iron", X0 - 0.34, 2.0, 216.75, X0, 2.03, 216.78)                               # the night bell
rod("brass", X0 - 0.3, 1.82, 216.765, 1.97, 0.06)
box("straw", X0 - 0.305, 1.45, 216.76, X0 - 0.295, 1.82, 216.77)
# the handcart; heads and hands of statues nobody would buy; a rack of doors; a barrel of rain
hx, hz = -30.3, 217.7
box("oak", hx - 0.55, 0.55, hz - 0.95, hx + 0.55, 0.62, hz + 0.85)
for s in (-1, 1):
    box("oak", hx + s * 0.55, 0.62, hz - 0.95, hx + s * 0.5, 0.9, hz + 0.85)
    box("timber", hx + s * 0.42, 0.5, hz + 0.6, hx + s * 0.36, 0.56, hz + 1.9)
    for k in range(20):
        a = 2 * math.pi * k / 20
        box("timber", hx + s * 0.64, 0.45 + math.sin(a) * 0.4 - 0.07, hz - 0.15 + math.cos(a) * 0.4 - 0.07, hx + s * 0.58, 0.45 + math.sin(a) * 0.4 + 0.07, hz - 0.15 + math.cos(a) * 0.4 + 0.07)
    box("oak", hx + s * 0.62, 0.08, hz - 0.18, hx + s * 0.6, 0.82, hz - 0.12)
    box("oak", hx + s * 0.62, 0.42, hz - 0.52, hx + s * 0.6, 0.48, hz + 0.22)
box("iron", hx - 0.68, 0.42, hz - 0.18, hx + 0.68, 0.48, hz - 0.12)
crate(hx, 0.62, hz - 0.4, 0.8, 0.6, 0.45, True)
sack(hx - 0.15, 0.62, hz + 0.4, 0.9)
for x, z, r in ((-33.0, 219.0, 0.34), (-32.95, 220.1, 0.27), (-33.1, 221.0, 0.3)):
    box("oldstone", x - r, 0, z - r * 0.8, x + r, r * 1.7, z + r * 0.8)
    box("oldstone", x - r * 0.8, r * 0.2, z - r, x + r * 0.8, r * 1.5, z + r)
    f = on("z", x + r, 1)
    f("trim", z - r * 0.16, z + r * 0.16, r * 0.6, r * 1.1, 0, 0.09)
    f("trim", z - r * 0.4, z + r * 0.4, r * 0.32, r * 0.48, 0, 0.05)
    for s in (-1, 1):
        f("hollow", z + s * r * 0.28, z + s * r * 0.58, r * 0.98, r * 1.12, 0, 0.005)
    box("oldstone", x - r * 0.8, r * 1.7, z - r * 0.7, x + r * 0.6, r * 2.0, z + r * 0.7)
for k in range(5):                                                                   # a hand
    box("statue", -32.2 + k * 0.09, 0.32, 221.2, -32.13 + k * 0.09, 0.62 + 0.05 * (2 - abs(k - 2)), 221.28)
box("statue", -32.22, 0, 221.15, -31.74, 0.34, 221.33)
for k in range(5):
    box(pick("boards", "timber", "oak"), -29.35 + k * 0.33 * 0.3, 0.03, 221.32 - k * 0.06, -28.35 + k * 0.1, 2.0 + 0.06 * (k % 3), 221.36 - k * 0.06)
barrel(-27.85, 0.03, 221.2, 0.28, 0.85)
rod("glass", -27.85, 0.83, 221.2, 0.84, 0.22)

anchor("keeper-buyer", -23.2, G, 212.6, YAW["e"])

# ---- out
print(f"""# The buyer's on Hall Square, the old weigh house, written by
# tools/tower-buyer.py: three floors, an attic and a yard, appended to the
# tower's plan. Don't edit by hand: run it again. {len(out)} boxes, {len(doors) // 2} doors, {HOUSE['lamps']} lights.
""")
finish()
