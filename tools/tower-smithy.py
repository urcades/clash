#!/usr/bin/env python3
"""The smithy on Lantern Quay (game/models/tower-smithy.txt, appended to the
tower's plan).

2026-12-24: the smithy given "love + life + detail in the same manner we've
done so to the inn". It keeps its old plot on the canal's north row and grows
a forge hall on the open ground behind. Game metres (x east, y up, z north,
the canal on its south side):

  the house   x 31.6 .. 38.6, z 196.2 .. 208.2, three floors over an arcade
  the hall    x 29.4 .. 38.6, z 208.2 .. 220.0, open to its roof
  the yard    against the hall's east side, along the alley

  ground (0.15)   the arcade and its grindstone; the shop, its walls hung
                  with what is for sale (shop-<place>: rack.js); the forge
                  hall: the hearth, two anvils, the bench
  cellar (-3.0)   under the hall, down the stair behind its door: a street
                  older than the town, and a furnace mouth in its wall
  first (4.35)    the gallery over the hall; the kitchen, Brannoc's room
  second (7.85)   Maren's room, Ysolt's, and the old master's, shut up

  doors: door-smithy-<name>. anchors: hearth-smithy, hearth-smithy-kitchen,
  hearth-smithy-old (fires), candle-smithy-*, wick-smithy-*, anvil (where a
  held weapon's dents are beaten out: hone.rs), keeper-smith, shop-*

tools/tower-city.mjs leaves the old smithy out and clears the ground (HOUSES);
game/client/smithy.js has its people, talk and stories.

Run: python3 tools/tower-smithy.py > game/models/tower-smithy.txt
"""
from house_kit import *

begin("smithy", 23)
G, F1, F2, TOP, C0 = 0.15, 4.35, 7.85, 11.2, -3.0
H = 2.15
X0, X1, ZS, ZF, ZN = 31.6, 38.6, 196.2, 199.6, 208.2      # the house, outer; ZF the shop's front behind the arcade
XA, XB, ZA, ZG, ZB = 32.1, 38.1, 196.7, 200.1, 207.7      # inner; ZG the shop's
HX0, HX1, HZ1 = 29.4, 38.6, 220.0                         # the hall, outer
HA, HB, HN = 29.9, 38.1, 219.5
EAVES = 7.2
GL = 210.56                                               # the gallery's edge
C1, C2 = F2 - 0.3, TOP - 0.24


def glow(x0, y, z0, x1, z1, n, s=(0.025, 0.055), cold=0.35):
    """a bed of coals: lit ones among the dark"""
    for _ in range(n):
        x, z, q = R.uniform(x0, x1), R.uniform(z0, z1), R.uniform(*s)
        box("dark" if R.random() < cold else "lamp", x - q, y, z - q, x + q, y + q * 1.6, z + q)


def heap(mat, x, y, z, r, h, n=60, s=(0.04, 0.09), mats=None):
    """a pile of lumps"""
    for k in range(5):
        q = r * (1 - k / 5.5)
        box(mat, x - q, y + h * k / 6, z - q * 0.8, x + q, y + h * (k + 1) / 6, z + q * 0.8)
        box(mat, x - q * 0.8, y + h * k / 6, z - q, x + q * 0.8, y + h * (k + 1) / 6, z + q)
    for _ in range(n):
        a, d = R.uniform(0, 6.283), r * R.random() ** 0.5
        q = R.uniform(*s)
        yy = y + h * max(0, 1 - d / r) * 0.85
        box(pick(*(mats or (mat,))), x + math.cos(a) * d - q, yy, z + math.sin(a) * d - q, x + math.cos(a) * d + q, yy + q * 1.5, z + math.sin(a) * d + q)


# stepped frets, the old stones' ornament (tower-worn.py's), by rows of a cell
FRET = ["11111110", "10000010", "10111010", "10101010", "10001010", "11111011"]


def fret(b, a0, a1, y, cell, o0, o1, mat):
    """b(mat, a0, a1, y0, y1, o0, o1): the wall's own box"""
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


def anvil(x, y, z, along="x", k=1.0, stump=True):
    """an anvil on its oak stump, its horn toward + ; its face 0.8 up at k = 1"""
    if stump:
        rod("oak", x, y, z, y + 0.46 * k, 0.27 * k)
        for q in (0.08, 0.34):
            rod("iron", x, y + q * k, z, y + (q + 0.04) * k, 0.28 * k)
        y += 0.46 * k

    def b(m, a0, a1, y0, y1, w):
        if along == "x":
            box(m, x + a0 * k, y + y0 * k, z - w * k, x + a1 * k, y + y1 * k, z + w * k)
        else:
            box(m, x - w * k, y + y0 * k, z + a0 * k, x + w * k, y + y1 * k, z + a1 * k)
    b("iron", -0.2, 0.2, 0, 0.06, 0.14)
    b("iron", -0.15, 0.15, 0.06, 0.11, 0.1)
    b("iron", -0.1, 0.1, 0.11, 0.2, 0.065)
    b("iron", -0.24, 0.17, 0.2, 0.31, 0.085)
    b("pewter", -0.25, 0.18, 0.31, 0.34, 0.09)
    for i in range(5):
        b("iron", 0.17 + i * 0.05, 0.225 + i * 0.05, 0.215 + i * 0.014, 0.325, 0.075 - i * 0.014)


def hammer(t, a, y, d, l=0.34, m="iron", s=1.0):
    """hung head up on a wall's frame"""
    t.box("oak", a - 0.013, a + 0.013, y - l, y, d + 0.02, d + 0.046)
    t.box(m, a - 0.06 * s, a + 0.06 * s, y - 0.01, y + 0.05 * s, d + 0.005, d + 0.06 * s)


def tongs(t, a, y, d, l=0.55):
    for s in (-1, 1):
        t.box("iron", a + s * 0.022 - 0.007, a + s * 0.022 + 0.007, y - l, y - 0.12, d + 0.02, d + 0.034)
        t.box("iron", a + s * 0.034 - 0.009, a + s * 0.034 + 0.009, y - 0.1, y + 0.02, d + 0.02, d + 0.04)
    t.box("iron", a - 0.03, a + 0.03, y - 0.13, y - 0.09, d + 0.015, d + 0.045)


def blade(b, a, y, l, w=0.045, hilt=True, m="pewter", up=True, o=0.02):
    """a sword flat on something, upright: b as `on` gives; its point down unless up"""
    s = 1 if up else -1
    b(m, a - w / 2, a + w / 2, y, y + s * l, o, o + 0.012)
    b("iron", a - w * 0.12, a + w * 0.12, y, y + s * l * 0.85, o + 0.012, o + 0.017)
    if hilt:
        b("brass", a - 0.09, a + 0.09, y - s * 0.03, y, o - 0.005, o + 0.025)
        b("leather", a - 0.014, a + 0.014, y - s * 0.16, y - s * 0.03, o, o + 0.022)
        b("brass", a - 0.026, a + 0.026, y - s * 0.2, y - s * 0.16, o - 0.004, o + 0.026)


# ==== the ground and the cellar under it ==============================
CELL = (31.3, 212.6, 37.7, 219.3)                         # the chamber; the stair's foot is west of it
WELL = (29.9, 210.6, 31.1, 215.4)
# the vault's lid (the hall's floor on it), missing the stair's well
box("stone", HX0 + 0.05, -0.4, 210.3, HX1 - 0.05, G - 0.05, 210.6)
box("stone", 31.1, -0.4, 210.6, HX1 - 0.05, G - 0.05, 215.4)
box("stone", HX0 + 0.05, -0.4, 215.4, HX1 - 0.05, G - 0.05, HZ1 - 0.05)
box("stone", HX0 + 0.05, 0, ZN, HX1 - 0.05, G - 0.05, 210.3)
box("stone", X0, 0, ZF, X1, G - 0.05, ZN)
box("flags", X0, 0, 195.0, X1, 0.1, ZF)                   # under the arcade, a step down to the quay
for k in range(9):
    a = X0 + k * 0.778
    box("trim" if k % 3 else "flags", a, 0.1, 196.25, a + 0.77, 0.104 + (0.003 if k % 2 else 0), 197.9)
    box("flags", a + 0.2, 0.1, 197.9, min(X1, a + 0.97), 0.106, ZF)
flags(XA, ZG, XB, ZB)
flags(34.6, ZB, 36.6, ZN)
flags(36.0, ZF, 37.6, ZG)
flags(HA, ZN, HB, 210.6)
flags(31.1, 210.6, HB, 215.4)
flags(HA, 215.4, HB, HN)
for _ in range(170):                                      # scale and soot trodden round the anvils
    x, z = R.gauss(34.2, 1.1), R.gauss(216.3, 0.9)
    if 31.4 < x < 37.6 and 211 < z < 218:
        q = R.uniform(0.02, 0.09)
        box("dark", x - q, G, z - q * 0.7, x + q, G + 0.0045, z + q * 0.7)
for _ in range(60):
    x, z = R.gauss(34.4, 1.0), R.gauss(216.0, 0.8)
    if 31.4 < x < 37.6 and 211 < z < 218:
        box("iron", x, G, z, x + R.uniform(0.015, 0.05), G + 0.007, z + 0.015)

# the cellar: walls of great fitted stones, one course to another's edge
def fitted(x0, z0, x1, z1, y0, y1):
    """a wall of fitted stones, no two the same, standing a little proud"""
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    a0, a1 = (x0, x1) if along == "x" else (z0, z1)
    y = y0
    row = 0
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
        row += 1
    if along == "x":
        box("dark", x0, y0, z0 + 0.01, x1, y1, z1 - 0.01)
    else:
        box("dark", x0 + 0.01, y0, z0, x1 - 0.01, y1, z1)


box("dark", 29.6, C0 - 0.3, 210.3, 38.0, C0 - 0.06, 219.6)
fitted(29.62, 210.3, 29.9, 219.6, C0 - 0.06, -0.4)
fitted(37.7, 212.3, 38.0, 219.6, C0 - 0.06, -0.4)
fitted(29.9, 219.3, 37.7, 219.58, C0 - 0.06, -0.4)
fitted(31.3, 212.32, 37.7, 212.6, C0 - 0.06, -0.4)
fitted(31.1, 210.6, 31.3, 214.6, C0 - 0.06, -0.4)
wall("stone", 29.62, 210.3, 31.3, 210.6, C0 - 0.06, -0.4)
box("stone", 29.62, -0.4, 210.3, 29.9, 0, 215.4)
# its floor: the paving of a street, worn hollow down the middle, a line of frets inlaid
z = 210.6
while z < 219.29:
    e = min(219.3 if z > 212.59 else 212.6, z + pick(0.7, 0.85, 1.0))
    x = 29.9
    while x < 37.69:
        f = min(37.7, x + R.uniform(0.7, 1.3))
        if 37.7 - f < 0.3:
            f = 37.7
        if not (z < 212.59 and x > 31.09):
            c = abs((z + e) / 2 - 216.0)
            box(pick("oldstone", "pale", "oldstone"), x + 0.006, C0 - 0.06, z + 0.006, min(f, 31.1 if z < 212.59 else f) - 0.006, C0 - (0.02 if c < 0.7 else pick(0, 0.006, 0.01)), e - 0.006)
        x = f
    z = e
for k in range(12):
    for (a, b_, c, d) in ((0, 0, 0.42, 0.06), (0, 0.06, 0.06, 0.3), (0.12, 0.24, 0.36, 0.3), (0.3, 0.12, 0.36, 0.24)):
        for zz, s in ((214.5, 1), (217.6, -1)):
            if R.random() < 0.88:
                box("fresco-red", 32.0 + k * 0.46 + a, C0 - 0.03, zz + s * b_, 32.0 + k * 0.46 + c, C0 + 0.004, zz + s * d)
# the well's stair: 18 of 175 mm down, from under the gallery
for k in range(1, 18):
    y = G - k * 0.175
    a = 210.6 + (k - 1) * 0.28
    box("oldstone" if k > 9 else "stone", 29.9, y - 0.4, a, 31.1, y - (0.006 if k % 3 == 0 else 0), a + 0.29)
    box("trim", 30.2, y - 0.02, a + 0.02, 30.8, y + 0.0045 - 0.012, a + 0.27)
for k in range(13):                                       # a rope down the wall
    y = G + 0.75 - k * 0.2625
    box("linen", 31.03, y - 0.28, 210.7 + k * 0.42, 31.06, y + 0.02, 210.74 + k * 0.42)
    box("iron", 31.02, y - 0.02, 210.7 + k * 0.42, 31.1, y + 0.02, 210.74 + k * 0.42)
for x, z in ((33.6, 214.2), (33.6, 217.9)):              # the lid's piers, drums of the old stone
    for k in range(5):
        r = 0.3 - (0.02 if k % 2 else 0)
        rod("oldstone" if k % 2 else "pale", x, C0 + k * 0.5, z, C0 + (k + 1) * 0.5 - 0.008, r)
    box("stone", x - 0.42, -0.5, z - 0.42, x + 0.42, -0.4, z + 0.42)
for z in (214.2, 217.9):                                   # ribs over them, painted once: a band of colours, most of it gone
    for k in range(4):
        box("oldstone" if k % 2 else "pale", 31.3 + k * 1.6, -0.62, z - 0.2, 31.3 + k * 1.6 + 1.592, -0.4, z + 0.2)
    for k in range(34):
        if R.random() < 0.6:
            box(("fresco-red", "fresco-ochre", "fresco-blue")[k % 3], 31.4 + k * 0.184, -0.625, z - 0.14, 31.54 + k * 0.184, -0.615, z + 0.14)
for x in (32.4, 35.2, 36.6):
    box("stone", x - 0.12, -0.52, 212.6, x + 0.12, -0.4, 219.3)
# ---- the furnace: a face in the east wall whose mouth is the fire's
t = At(37.7, C0, 216.0, "w")
for a0, a1, y0, y1, d in ((-1.55, 1.55, 0, 0.16, 0.5), (-1.5, 1.5, 0.16, 0.3, 0.36), (-1.5, -0.66, 0.3, 1.2, 0.2), (0.66, 1.5, 0.3, 1.2, 0.2), (-1.5, 1.5, 1.2, 2.44, 0.2)):
    t.box("oldstone", a0, a1, y0, y1, 0, d)
t.box("hollow", -0.66, 0.66, 0.3, 1.2, 0, 0.02)
t.box("dark", -0.6, 0.6, 0.3, 0.36, 0, 0.3)
for s in (-1, 1):
    t.box("trim", s * 0.66, s * 0.8, 0.3, 1.2, 0.2, 0.34)       # the lips
    t.box("trim", s * 0.8, s * 0.94, 0.42, 1.06, 0.2, 0.3)
    t.box("oldstone", s * 0.95, s * 1.42, 0.5, 1.14, 0.2, 0.27) # the cheeks, a scroll cut in each
    for (a, c, y0, y1) in ((1.02, 1.36, 1.02, 1.07), (1.31, 1.36, 0.62, 1.07), (1.02, 1.36, 0.57, 0.62), (1.02, 1.07, 0.57, 0.9), (1.02, 1.24, 0.85, 0.9)):
        t.box("hollow", s * a, s * c, y0, y1, 0.27, 0.274)
    t.box("trim", s * 0.2, s * 0.92, 1.62, 1.72, 0.2, 0.36)     # the eyes, ringed, the brows stepped
    t.box("trim", s * 0.24, s * 0.8, 1.42, 1.64, 0.2, 0.28)
    t.box("hollow", s * 0.34, s * 0.7, 1.46, 1.6, 0.28, 0.284)
    t.box("lamp", s * 0.47, s * 0.57, 1.49, 1.57, 0.284, 0.29)
    t.box("oldstone", s * 0.5, s * 1.1, 1.72, 1.84, 0.2, 0.32)
    t.box("oldstone", s * 0.8, s * 1.24, 1.84, 1.96, 0.2, 0.28)
    rod("trim", 37.7 - 0.24, C0 + 1.3, 216.0 + s * 1.25, C0 + 1.62, 0.17)   # ear spools
    t.box("fresco-red", s * 1.17, s * 1.33, 1.38, 1.54, 0.39, 0.42)
t.box("trim", -0.8, 0.8, 1.2, 1.34, 0.2, 0.36)            # the upper lip and its teeth, the nose over it
for k in range(6):
    a = -0.55 + k * 0.22
    t.box("pale", a - 0.08, a + 0.08, 1.02 if k in (1, 4) else 1.09, 1.21, 0.16, 0.3)
t.box("trim", -0.17, 0.17, 1.34, 1.78, 0.2, 0.4)
t.box("trim", -0.24, 0.24, 1.34, 1.46, 0.2, 0.42)
fret(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), -1.44, 1.44, 2.04, 0.06, 0.2, 0.25, "trim")
z0, z1 = 216.0 - 0.55, 216.0 + 0.55
glow(37.42, C0 + 0.36, z0, 37.66, z1, 60, (0.03, 0.07), 0.2)
box("lamp", 37.66, C0 + 0.38, z0 + 0.1, 37.68, C0 + 0.72, z1 - 0.1)
anchor("hearth-smithy-old", 37.25, C0 + 0.75, 216.0)
# a doorway of that street, walled to its lintel by the earth that filled it
t = At(33.0, C0, 219.3, "s")
t.box("dark", -0.55, 0.55, 0, 1.75, 0, 0.012)
for k in range(26):
    a, y = R.uniform(-0.5, 0.42), R.random() ** 1.5 * 1.45
    q = R.uniform(0.1, 0.24)
    t.box(pick("earth", "earth", "stone"), a, a + q, y, y + q * 0.7, 0, 0.05 + (1.5 - y) * 0.16)
for s in (-1, 1):
    t.box("trim", s * 0.55, s * 0.78, 0, 1.75, 0, 0.09)
    t.box("trim", s * 0.55, s * 0.9, 0, 0.2, 0, 0.13)
t.box("trim", -0.95, 0.95, 1.75, 2.0, 0, 0.14)
fret(lambda m, a0, a1, y0, y1, o0, o1: t.box(m, a0, a1, y0, y1, o0, o1), -0.9, 0.9, 1.78, 0.033, 0.14, 0.16, "hollow")
# what Maren has brought down: a low anvil, a bucket, a board of tools, one candle; the last bar in its cradle
anvil(35.2, C0, 216.9, "z", 0.86)
rod("oak", 35.95, C0, 217.75, C0 + 0.34, 0.16)
for y in (0.06, 0.26):
    rod("iron", 35.95, C0 + y, 217.75, C0 + y + 0.03, 0.17)
rod("glass", 35.95, C0 + 0.28, 217.75, C0 + 0.3, 0.13)
table(32.6, C0, 216.0, 1.5, 0.65, "z", False)
ty = C0 + 0.76
box("leather", 32.36, ty, 215.4, 32.86, ty + 0.008, 216.6)
box("iron", 32.42, ty + 0.008, 215.5, 32.47, ty + 0.03, 216.0)                # files, a punch, a little hammer
box("iron", 32.53, ty + 0.008, 215.5, 32.56, ty + 0.03, 215.9)
box("oak", 32.42, ty + 0.008, 216.0, 32.47, ty + 0.04, 216.12)
box("oak", 32.66, ty + 0.008, 215.55, 32.69, ty + 0.03, 215.85)
box("iron", 32.63, ty + 0.008, 215.83, 32.72, ty + 0.05, 215.88)
candle(32.45, ty, 216.45, True, True, 0.05)
stool(33.35, C0, 215.7, 0.42)
box("oak", 32.0, C0 + 0.3, 217.6, 32.2, C0 + 0.42, 219.0)                     # the cradle against the west pier's side
for zz in (217.75, 218.75):
    box("timber", 31.95, C0, zz, 32.25, C0 + 0.3, zz + 0.1)
box("linen", 31.98, C0 + 0.42, 217.8, 32.22, C0 + 0.43, 218.8)
box("copper", 32.07, C0 + 0.43, 217.9, 32.13, C0 + 0.47, 218.72)              # the bar: not iron's colour, no rust on it
box("brass", 32.075, C0 + 0.47, 218.25, 32.125, C0 + 0.475, 218.32)
for k in range(4):                                                            # empties of the same shape, their linens folded
    box("linen", 30.1, C0 + 0.02 + k * 0.05, 218.3, 30.6, C0 + 0.065 + k * 0.05, 219.1)
for k in range(5):                                                            # chalk on the stones: a count, a sword drawn full size
    box("wax", 34.4 + k * 0.07, C0 + 1.3, 212.63, 34.41 + k * 0.07, C0 + 1.46, 212.645)
box("wax", 35.3, C0 + 0.8, 212.63, 35.31, C0 + 1.9, 212.645)
box("wax", 35.36, C0 + 0.8, 212.63, 35.37, C0 + 1.9, 212.645)
box("wax", 35.22, C0 + 0.79, 212.63, 35.45, C0 + 0.8, 212.645)
box("wax", 35.32, C0 + 0.6, 212.63, 35.35, C0 + 0.79, 212.645)
light(30.5, C0 + 1.9, 214.0)
box("iron", 29.9, C0 + 1.62, 213.95, 30.06, C0 + 1.66, 214.05)
candle(30.02, C0 + 1.66, 214.0)

# ==== the shell =======================================================
DOOR = (36.0, 37.6, G, 2.75)
SHOW = (32.6, 34.9, 1.05, 2.95)
ARCH = (34.6, 36.6, G, 3.2)
GDOOR = (35.75, 36.85, F1, F1 + H)
YARD = (213.3, 215.5, G, 2.85)
S1 = [(32.5, 33.7, F1 + 0.8, F1 + 2.55), (34.5, 35.7, F1 + 0.02, F1 + 2.55), (36.5, 37.7, F1 + 0.8, F1 + 2.55)]
S2 = [(32.9, 34.2, F2 + 0.85, F2 + 2.45), (36.0, 37.3, F2 + 0.85, F2 + 2.45)]
E1 = [(198.2, 199.4, F1 + 0.85, F1 + 2.45), (198.0, 199.2, F2 + 0.85, F2 + 2.4), (203.3, 204.1, F2 + 0.75, F2 + 2.3)]
# the arcade on the quay: two arches on piers, its ends open to the neighbours'
wall("bands", X0, ZS, X1, 196.8, 0, F1 - 0.3, [(32.2, 34.95, 0, 3.7, True), (35.45, 38.0, 0, 3.7, True)])
for x0, x1 in ((X0, 32.2), (34.95, 35.45), (38.0, X1)):
    box("trim", x0 - 0.04, 0, ZS - 0.06, x1 + 0.04, 0.45, 196.86)
    box("trim", x0 - 0.05, 2.3, ZS - 0.06, x1 + 0.05, 2.46, 196.86)
for x0, x1 in ((X0, XA), (XB, X1)):
    box("bands", x0, 3.55, 196.8, x1, F1 - 0.3, ZF)
    box("trim", x0 - 0.02, 3.42, 196.8, x1 + 0.02, 3.55, ZF)
# the shop's front, its walls, the back
wall("stone", X0, ZF, X1, ZG, 0, F1 - 0.3, [DOOR, SHOW])
wall("limewash", XA, ZG, XB, ZG + 0.03, G, F1 - 0.3, [DOOR, SHOW])
box("bands", X0, 0, ZG, XA - 0.03, TOP, ZN)
box("limewash", XA - 0.03, 0, ZG, XA, TOP, ZB)
wall("bands", XB + 0.03, ZG, X1, ZN, 0, F1 - 0.3)
box("limewash", XB, 0, ZG, XB + 0.03, F1 - 0.3, ZB)
wall("bands", X0, ZB + 0.03, X1, ZN, 0, TOP, [ARCH + (True,), GDOOR])
wall("limewash", XA, ZB, XB, ZB + 0.03, 0, TOP, [ARCH + (True,), GDOOR])
# the upper floors, out over the arcade
wall("bands", X0, ZS, X1, ZA - 0.03, F1 - 0.3, TOP, S1 + S2)
wall("limewash", XA, ZA - 0.03, XB, ZA, F1 - 0.3, TOP, S1 + S2)
wall("bands", XB + 0.03, ZA, X1, ZN, F1 - 0.3, TOP, E1)
wall("limewash", XB, ZA, XB + 0.03, ZB, F1 - 0.3, TOP, E1)
box("bands", X0, F1 - 0.3, ZA, XA - 0.03, TOP, ZG)
box("limewash", XA - 0.03, F1 - 0.3, ZA, XA, TOP, ZG)
for a0, a1, y0, y1 in S1 + S2:
    if y0 > F1 + 0.1:
        window(a0, ZS, a1, ZA, y0, y1, {33: "wine", 37: "wine", 36: "linen"}.get(int(a1), None) if y0 < F2 else pick("ochre", "linen"), 1)
for a0, a1, y0, y1 in E1:
    window(XB, a0, X1, a1, y0, y1, "blue" if y0 < F2 else None, -1)
# the hall: brick on a stone foot, piers between its lights
HW = [(211.6, 212.8, 4.7, 6.3), (214.4, 215.6, 4.7, 6.3), (217.2, 218.4, 4.7, 6.3)]
HE = [(210.95, 212.25, 1.15, 2.7), (211.0, 212.2, 4.9, 6.4), (213.8, 215.0, 4.9, 6.4), (216.6, 217.8, 4.9, 6.4)]
HNW = [(30.7, 32.0, 2.9, 5.2, True), (37.0, 37.9, 2.9, 4.8, True)]
for (m, y0, y1) in (("stone", 0, 1.0), ("brick", 1.0, EAVES)):
    def cut(hs):
        return [(h[0], h[1], max(h[2], y0 - 1), min(h[3], y1)) + tuple(h[4:]) for h in hs if h[2] < y1 and h[3] > y0]
    wall(m, HX0, ZN + 0.0, HA, HZ1, y0, y1, cut(HW))
    wall(m, HB, ZN, HX1, HZ1, y0, y1, cut(HE + [YARD]))
    wall(m, HA, HN, HB, HZ1, y0, y1, cut(HNW))
    box(m, HA, y0, ZN + 0.02, X0, y1, ZN + 0.2)            # against the neighbour's back
for a0, a1, y0, y1 in HW:
    window(HX0, a0, HA, a1, y0, y1, None, 1)
for a0, a1, y0, y1 in HE:
    window(HB, a0, HX1, a1, y0, y1, None, -1)
for a0, a1, y0, y1, *_ in HNW:
    window(a0, HN, a1, HZ1, y0, y1, None, -1, True)
for along, at, s, ws in (("z", HX1, 1, HE), ("z", HX0, -1, HW), ("x", HZ1, 1, HNW), ("z", X1, 1, E1), ("x", ZS, -1, S1 + S2)):
    b = on(along, at, s)
    for a0, a1, y0, y1, *_ in ws:                          # stone surrounds, a sill, a keystone
        q = (y1 - y0) / 6
        b("trim", a0 - 0.14, a1 + 0.14, y0 - 0.12, y0, 0, 0.12)
        for k in range(6):
            w = 0.2 if k % 2 else 0.12
            b("trim", a0 - w, a0, y0 + k * q, y0 + (k + 1) * q, 0, 0.04)
            b("trim", a1, a1 + w, y0 + k * q, y0 + (k + 1) * q, 0, 0.04)
        b("trim", a0 - 0.2, a1 + 0.2, y1, y1 + 0.2, 0, 0.06)
        b("trim", (a0 + a1) / 2 - 0.1, (a0 + a1) / 2 + 0.1, y1 - 0.02, y1 + 0.28, 0, 0.1)
# the hall's outer face: string course, corbels under the eaves, tie irons
for along, at, s, a0, a1 in (("z", HX1, 1, ZN + 0.1, HZ1), ("z", HX0, -1, ZN + 0.3, HZ1), ("x", HZ1, 1, HX0, HX1)):
    b = on(along, at, s)
    b("trim", a0, a1, 3.9, 4.06, 0, 0.07)
    b("trim", a0, a1, EAVES - 0.22, EAVES, 0, 0.14)
    n = int((a1 - a0) / 0.55)
    for k in range(n):
        a = a0 + (k + 0.5) * (a1 - a0) / n
        b("trim", a - 0.07, a + 0.07, EAVES - 0.42, EAVES - 0.22, 0, 0.12)
    for k in range(3):
        a = a0 + (k + 0.5) * (a1 - a0) / 3 + 0.9
        if a < a1 - 0.3:
            b("iron", a - 0.03, a + 0.03, 4.2, 4.8, 0, 0.035)
            b("iron", a - 0.2, a + 0.2, 4.46, 4.52, 0, 0.03)
# the house's: a band of frets under each upper floor, quoins, the cornice
for along, at, s, a0, a1 in (("x", ZS, -1, X0, X1), ("z", X1, 1, ZS, ZN)):
    b = on(along, at, s)
    for y in (F2 - 0.5,):
        b("trim", a0, a1, y - 0.12, y - 0.04, 0, 0.09)
        fret(b, a0 + 0.1, a1 - 0.1, y, 0.055, 0, 0.05, "trim")
        b("trim", a0, a1, y + 0.36, y + 0.46, 0, 0.1)
    b("trim", a0, a1, F1 - 0.34, F1 - 0.16, 0, 0.1)
    b("trim", a0 - (0.12 if along == "x" else 0), a1 + (0.12 if along == "x" else 0), TOP - 0.3, TOP - 0.05, 0, 0.2)
    b("trim", a0, a1, TOP - 0.45, TOP - 0.3, 0, 0.1)
    n = int((a1 - a0) / 0.42)
    for k in range(n):
        a = a0 + (k + 0.5) * (a1 - a0) / n
        b("trim", a - 0.06, a + 0.06, TOP - 0.62, TOP - 0.45, 0, 0.13)
for k in range(15):
    y = F1 + 0.1 + k * 0.42
    if y + 0.4 < TOP - 0.6 and not (F2 - 0.7 < y < F2):
        w = 0.42 if k % 2 else 0.26
        box("trim", X1 - w, y, ZS - 0.035, X1 + 0.035, y + 0.4, ZS + (0.26 if k % 2 else 0.42))
        box("trim", X0, y, ZS - 0.035, X0 + w, y + 0.4, ZS)
# the balcony before the middle light: smith's work, no two bars alike
bx0, bx1, by, bz = 33.95, 36.25, F1, ZS
box("trim", bx0, by - 0.16, bz - 0.95, bx1, by, bz)
for x in (bx0 + 0.25, bx1 - 0.25):
    for k in range(5):
        box("trim", x - 0.1, by - 0.16 - 0.1 * (k + 1), bz - 0.8 + k * 0.15, x + 0.1, by - 0.16 - 0.1 * k, bz)
box("iron", bx0 + 0.04, by + 0.94, bz - 0.93, bx1 - 0.04, by + 0.99, bz - 0.86)
box("iron", bx0 + 0.04, by + 0.1, bz - 0.92, bx1 - 0.04, by + 0.13, bz - 0.88)
for x in (bx0 + 0.04, bx1 - 0.08):
    box("iron", x, by + 0.94, bz - 0.93, x + 0.04, by + 0.99, bz)
    box("iron", x, by + 0.1, bz - 0.93, x + 0.04, by + 0.13, bz)
    for k in range(6):
        box("iron", x + 0.01, by, bz - 0.86 + k * 0.15, x + 0.03, by + 0.94, bz - 0.84 + k * 0.15)
for k in range(15):
    x = bx0 + 0.1 + k * 0.15
    box("iron", x - 0.01, by, bz - 0.91, x + 0.01, by + 0.94, bz - 0.89)
    j = k % 5
    if j == 0:
        for q in range(4):
            box("iron", x - 0.022, by + 0.3 + q * 0.09, bz - 0.922, x + 0.022, by + 0.34 + q * 0.09, bz - 0.878)
    elif j == 1:
        box("iron", x - 0.05, by + 0.5, bz - 0.905, x + 0.05, by + 0.52, bz - 0.895)
        box("iron", x - 0.05, by + 0.52, bz - 0.905, x - 0.03, by + 0.6, bz - 0.895)
        box("iron", x + 0.03, by + 0.44, bz - 0.905, x + 0.05, by + 0.52, bz - 0.895)
    elif j == 2:
        box("brass", x - 0.03, by + 0.62, bz - 0.93, x + 0.03, by + 0.68, bz - 0.87)
    elif j == 3:
        box("iron", x - 0.045, by + 0.72, bz - 0.905, x + 0.045, by + 0.86, bz - 0.895)
door("balcony", 34.5, 196.45, "x", 1.2, F1, 2.5, "lo", 1)
for x in (34.25, 36.0):                                    # pots of marigolds on it
    rod("clay", x, by, bz - 0.7, by + 0.24, 0.13)
    for k in range(9):
        a = k * 2.4
        box("leaf", x + math.cos(a) * 0.07 - 0.03, by + 0.22, bz - 0.7 + math.sin(a) * 0.07 - 0.03, x + math.cos(a) * 0.07 + 0.03, by + 0.36 + 0.03 * (k % 3), bz - 0.7 + math.sin(a) * 0.07 + 0.03)
        box("ochre", x + math.cos(a) * 0.1 - 0.03, by + 0.36 + 0.03 * (k % 3), bz - 0.7 + math.sin(a) * 0.1 - 0.03, x + math.cos(a) * 0.1 + 0.03, by + 0.41 + 0.03 * (k % 3), bz - 0.7 + math.sin(a) * 0.1 + 0.03)
# the sign off the middle pier: an anvil cut from plate, a hammer hung to swing over it
sx, sy = 35.2, 3.3
box("iron", sx - 0.03, sy + 0.62, ZS - 1.5, sx + 0.03, sy + 0.67, ZS)
for k in range(7):
    box("iron", sx - 0.02, sy + 0.18 + k * 0.066, ZS - 0.1 - k * 0.14, sx + 0.02, sy + 0.24 + k * 0.066, ZS + 0.04 - k * 0.14)
for z in (ZS - 0.45, ZS - 1.2):
    box("iron", sx - 0.01, sy + 0.45, z - 0.01, sx + 0.01, sy + 0.62, z + 0.01)
zc = ZS - 0.82
for z0, z1, y0, y1 in ((-0.34, 0.34, 0.3, 0.45), (-0.5, -0.34, 0.36, 0.45), (-0.62, -0.5, 0.4, 0.45), (-0.13, 0.13, 0.12, 0.3), (-0.3, 0.3, 0.0, 0.12)):
    box("iron", sx - 0.035, sy + y0, zc + z0, sx + 0.035, sy + y1, zc + z1)
    box("gold", sx - 0.043, sy + y0 + 0.03, zc + z0 + 0.03, sx + 0.043, sy + y1 - 0.03, zc + z1 - 0.03)
# lanterns under the arches and at the yard
for x in (33.6, 36.75):
    lantern(x, F1 - 0.34, 197.2, 2.85)
for z in (212.95, 215.85):
    box("iron", HX1, 3.0, z - 0.02, HX1 + 0.4, 3.04, z + 0.02)
    lantern(HX1 + 0.36, 3.0, z, 2.5)
for along, at, s, a0, a1, y in (("x", ZS, -1, 32.5, 33.7, F1 + 0.68), ("x", ZS, -1, 36.5, 37.7, F1 + 0.68)):
    b = on(along, at, s)
    b("iron", a0, a1, y - 0.3, y - 0.27, 0.05, 0.32)
    for k in range(8):
        b("iron", a0 + k * (a1 - a0) / 7.4, a0 + k * (a1 - a0) / 7.4 + 0.02, y - 0.3, y - 0.05, 0.3, 0.32)
    p = a0 + 0.04
    while p < a1 - 0.08:
        w, q, o = R.uniform(0.07, 0.13), R.uniform(0.05, 0.18), R.uniform(0.07, 0.16)
        b("leaf", p, p + w, y - 0.27, y - 0.13 + q, o, o + 0.12)
        b(pick("ochre", "cloth", "leaf"), p + 0.02, p + 0.07, y - 0.13 + q, y - 0.09 + q, o + 0.03, o + 0.08)
        p += w * 0.8

# ---- the floors, their beams
RH = [(XA, ZA, XB, ZB)]
ST2 = (36.95, 201.56, XB, 206.6)
floor(F1, RH, [])
floor(F1, [(HA, ZN, HB, GL)], [], 0.22)
box("oak", GDOOR[0], F1 - 0.2, ZB, GDOOR[1], F1, ZN)
floor(F2, RH, [ST2])
floor(TOP - 0.02, RH, [], 0.22)
beams(XA, XB, ZG, ZB, F1 - 0.3, 1.25, "x")
beams(X0, X1, 196.8, ZF, F1 - 0.3, 0.7, "z", 0.16, 0.12)
beams(XA, XB, ZA, 201.5, F2 - 0.3, 1.2, "x")
beams(XA, 36.9, 201.7, ZB, F2 - 0.3, 1.2, "x")
beams(XA, XB, ZA, ZB, TOP - 0.24, 1.35, "x", 0.16)
beams(HA, HB, ZN + 0.2, GL, F1 - 0.22, 1.2, "z", 0.16, 0.13)
# the gallery's edge on posts and braces
box("timber", HA, F1 - 0.62, GL - 0.2, HB, F1 - 0.22, GL)
for x in (31.25, 33.9, 37.2):
    box("timber", x - 0.12, G, GL - 0.22, x + 0.12, F1 - 0.62, GL + 0.02)
    box("stone", x - 0.18, G, GL - 0.28, x + 0.18, G + 0.3, GL + 0.08)
    for s in (-1, 1):
        for k in range(5):
            y = F1 - 0.62 - 0.11 * (k + 1)
            e = x + s * (0.65 - k * 0.11)
            box("timber", x, y, GL - 0.16, max(HA, min(HB, e)), y + 0.11, GL - 0.04)
rail(31.15, GL - 0.06, HB, GL - 0.06, F1, (True, True))

# ==== the stairs ======================================================
flight(HA, 31.1, 217.0, -1, G, 24, 0.175)
banister(31.05, 217.0, -1, G, 24, 0.175)
box("oak", 30.99, G, 216.96, 31.13, G + 1.35, 217.1)
rod("oak", 31.06, G + 1.35, 217.03, G + 1.48, 0.07)
for k in range(1, 23):                                     # boarded in under it: the cellar's stair is behind
    a = 217.0 - k * 0.28
    y = G + k * 0.175 - 0.28
    if y > G + 0.05:
        box("boards" if k % 2 else "timber", 31.08, G, a, 31.12, y + 0.02, a + 0.277)
wall("timber", 31.08, ZN + 0.2, 31.2, GL - 0.2, G, F1 - 0.38, [(209.1, 210.2, G, G + H)])
door("cellar", 31.14, 209.1, "z", 1.1, G, H, "lo", 1, "boards")
box("iron", 31.2, G + 1.25, 210.24, 31.26, G + 1.5, 210.34)  # its lock's plate, a hook for the key: empty
box("stone", HA, G - 0.05, ZN + 0.2, 31.08, G, 210.6)
flight(36.95, XB, 206.6, -1, F1, 19, 3.5 / 19)
banister(37.0, 206.6, -1, F1, 19, 3.5 / 19)
box("oak", 36.9, F1, 206.56, 37.04, F1 + 1.3, 206.7)


def inner(x0, z0, x1, z1, y0, y1, ds=(), m="limewash"):
    """an inside wall, its doorways [(a0, a1)] cased, a skirting and a rail"""
    wall(m, x0, z0, x1, z1, y0, y1, [(a0, a1, y0, y0 + H) for a0, a1 in ds])
    along = "x" if abs(x1 - x0) > abs(z1 - z0) else "z"
    for a0, a1 in ds:
        casing(*((a0, z0, a1, z1) if along == "x" else (x0, a0, x1, a1)), y0, y0 + H)
    lo, hi = (x0, x1) if along == "x" else (z0, z1)
    cuts = [lo] + [v for a0, a1 in sorted(ds) for v in (a0 - 0.12, a1 + 0.12)] + [hi]
    for a, b_ in zip(cuts[::2], cuts[1::2]):
        if b_ - a < 0.05:
            continue
        for q0, q1, o in ((0, 0.14, 0.02), (0.92, 0.98, 0.025)):
            if along == "x":
                box("timber", a, y0 + q0, z0 - o, b_, y0 + q1, z1 + o)
            else:
                box("timber", x0 - o, y0 + q0, a, x1 + o, y0 + q1, b_)


casing(GDOOR[0], ZB, GDOOR[1], ZN, F1, F1 + H)
door("gallery", GDOOR[0], (ZB + ZN) / 2, "x", 1.1, F1, H, "lo", 1)
inner(XA, 202.6, 36.95, 202.8, F1, C1, [(35.8, 36.9)])
wall("limewash", 36.95, 202.6, XB, 202.8, F1, F1 + 2.2)
door("kitchen", 35.8, 202.7, "x", 1.1, F1, H, "lo", -1)
inner(35.5, 202.8, 35.7, ZB, F1, C1, [(204.4, 205.5)])
door("brannoc", 35.6, 204.4, "z", 1.1, F1, H, "hi", -1)
inner(XA, 200.1, XB, 200.3, F2, C2, [(33.0, 34.1), (36.0, 37.1)])
door("maren", 33.0, 200.2, "x", 1.1, F2, H, "hi", -1)
door("ysolt", 36.0, 200.2, "x", 1.1, F2, H, "hi", -1)
wall("limewash", 35.0, ZA, 35.2, 200.1, F2, C2)
inner(XA, 201.56, 36.95, 201.76, F2, C2, [(33.2, 34.3)])
door("master", 33.2, 201.66, "x", 1.1, F2, H, "hi", 1)
wall("limewash", 36.75, 201.76, 36.95, ZB, F2, C2)
# the shell's doors: the shop's two leaves, the yard's
door("front", 36.0, ZF + 0.25, "x", 1.05, G, 2.2, "lo", 1)
door("front-half", 37.05, ZF + 0.25, "x", 0.55, G, 2.2, "hi", 1)
box("timber", 36.0, G + 2.2, ZF + 0.12, 37.6, G + 2.3, ZF + 0.38)
for k in range(6):
    box("iron", 36.16 + k * 0.25, G + 2.3, ZF + 0.22, 36.18 + k * 0.25, 2.75, ZF + 0.28)
door("yard", HB + 0.25, 213.3, "z", 1.1, G, 2.65, "lo", 1)
door("yard-half", HB + 0.25, 214.4, "z", 1.1, G, 2.65, "hi", 1)

# ==== the front, under the arcade =====================================
b = on("x", ZF, -1)
for a, c in ((35.72, 36.0), (37.6, 37.88)):                # stone jambs, a lintel of frets, the house's mark over it
    b("trim", a, c, 0.1, 2.85, 0, 0.12)
    b("stone", a - 0.04, c + 0.04, 0.1, 0.5, 0, 0.17)
b("trim", 35.62, 37.98, 2.85, 3.22, 0, 0.16)
fret(b, 35.72, 37.88, 2.9, 0.045, 0.16, 0.185, "stone")
b("oldstone", 36.55, 37.05, 3.22, 3.7, 0, 0.14)            # (the mark: three strokes under a bar, in a ring)
for a, c, y0, y1 in ((36.62, 36.98, 3.58, 3.63), (36.62, 36.98, 3.28, 3.32), (36.62, 36.66, 3.28, 3.63), (36.94, 36.98, 3.28, 3.63), (36.7, 36.9, 3.5, 3.535), (36.71, 36.74, 3.37, 3.5), (36.785, 36.815, 3.37, 3.5), (36.86, 36.89, 3.37, 3.5)):
    b("hollow", a, c, y0, y1, 0.14, 0.146)
for a, c in ((32.36, 32.6), (34.9, 35.14)):                # the window, its shelf let down, wares on it
    b("trim", a, c, 0.9, 3.0, 0, 0.08)
b("trim", 32.3, 35.2, 2.95, 3.2, 0, 0.1)
b("oak", 32.55, 34.95, 0.98, 1.05, -0.5, 0.42)
for a in (32.8, 34.7):
    for k in range(4):
        b("timber", a - 0.03, a + 0.03, 0.98 - 0.08 * (k + 1), 0.98 - 0.08 * k, 0, 0.36 - k * 0.09)
for a in (32.62, 33.15, 33.75, 34.35, 34.88):
    b("iron", a - 0.012, a + 0.012, 1.05, 2.95, -0.26, -0.236)
b("iron", 32.6, 34.9, 2.5, 2.52, -0.262, -0.234)
b("cloth", 32.7, 34.8, 1.05, 1.056, 0.02, 0.38)
for k in range(9):                                         # hinges, keys, a lock, buckles, a door's ring
    a = 32.85 + k * 0.23
    j = k % 4
    if j == 0:
        b("iron", a - 0.09, a + 0.09, 1.056, 1.072, 0.12, 0.17)
        b("iron", a - 0.02, a + 0.02, 1.056, 1.08, 0.08, 0.26)
    elif j == 1:
        b("brass", a - 0.008, a + 0.008, 1.056, 1.068, 0.1, 0.26)
        b("brass", a - 0.03, a + 0.03, 1.056, 1.068, 0.24, 0.3)
        b("brass", a, a + 0.03, 1.056, 1.068, 0.1, 0.13)
    elif j == 2:
        b("iron", a - 0.06, a + 0.06, 1.056, 1.13, 0.12, 0.22)
        b("brass", a - 0.012, a + 0.012, 1.08, 1.11, 0.22, 0.225)
    else:
        for q0, q1, d0, d1 in ((-0.06, 0.06, 0.1, 0.12), (-0.06, 0.06, 0.2, 0.22), (-0.06, -0.04, 0.1, 0.22), (0.04, 0.06, 0.1, 0.22)):
            b("pewter", a + q0, a + q1, 1.056, 1.07, d0, d1)
for k in range(6):                                         # horseshoes and pot-hooks off the lintel
    a = 32.75 + k * 0.4
    b("iron", a - 0.006, a + 0.006, 2.62, 2.95, 0.12, 0.132)
    if k % 2:
        for q0, q1, y0, y1 in ((-0.07, 0.07, 2.6, 2.63), (-0.07, -0.045, 2.47, 2.6), (0.045, 0.07, 2.47, 2.6)):
            b("pewter", a + q0, a + q1, y0, y1, 0.115, 0.137)
    else:
        b("iron", a - 0.01, a + 0.06, 2.4, 2.42, 0.115, 0.137)
        b("iron", a - 0.01, a + 0.01, 2.4, 2.62, 0.115, 0.137)
        b("iron", a + 0.04, a + 0.06, 2.42, 2.5, 0.115, 0.137)
# Ysolt's grindstone: a wheel in a trough on a frame, its treadle, her saddle, the bells she tells steel by
gx, gz = 33.5, 198.35
for s in (-1, 1):
    box("oak", gx - 0.5, 0.1, gz + s * 0.16, gx - 0.42, 0.72, gz + s * 0.24)
    box("oak", gx + 0.42, 0.1, gz + s * 0.16, gx + 0.5, 0.72, gz + s * 0.24)
    box("oak", gx - 0.62, 0.62, gz + s * 0.16, gx + 0.62, 0.7, gz + s * 0.24)
box("timber", gx - 0.4, 0.3, gz - 0.13, gx + 0.4, 0.42, gz + 0.13)
box("glass", gx - 0.36, 0.42, gz - 0.1, gx + 0.36, 0.425, gz + 0.1)
for k in range(9):                                         # the wheel, a disc by its rows
    y = -0.36 + k * 0.08
    w = math.sqrt(max(0, 0.36 ** 2 - (y + 0.04) ** 2))
    if w > 0.04:
        box("stone", gx - w, 0.72 + y, gz - 0.06, gx + w, 0.72 + y + 0.08, gz + 0.06)
box("iron", gx - 0.03, 0.69, gz - 0.3, gx + 0.03, 0.75, gz + 0.3)
box("iron", gx - 0.03, 0.4, gz + 0.27, gx + 0.03, 0.75, gz + 0.3)
box("oak", gx - 0.3, 0.13, gz + 0.1, gx + 0.35, 0.17, gz + 0.32)
box("oak", gx - 1.05, 0.52, gz - 0.12, gx - 0.6, 0.58, gz + 0.12)              # the saddle
box("leather", gx - 1.02, 0.58, gz - 0.11, gx - 0.64, 0.61, gz + 0.11)
for x in (gx - 1.0, gx - 0.7):
    box("timber", x - 0.03, 0.1, gz - 0.1, x + 0.03, 0.52, gz + 0.1)
rod("oak", 34.65, 0.1, 198.9, 0.85, 0.17)                  # blades waiting in a tub, hilts up
for k in range(6):
    x, z = 34.65 + math.cos(k * 1.05) * 0.09, 198.9 + math.sin(k * 1.05) * 0.09
    box("leather", x - 0.013, 0.95, z - 0.013, x + 0.013, 1.12, z + 0.013)
    box("brass", x - (0.06 if k % 2 else 0.013), 0.92, z - (0.013 if k % 2 else 0.06), x + (0.06 if k % 2 else 0.013), 0.95, z + (0.013 if k % 2 else 0.06))
    box("pewter", x - 0.014, 0.8, z - 0.014, x + 0.014, 0.93, z + 0.014)
    box("iron", x - 0.022, 1.12, z - 0.022, x + 0.022, 1.155, z + 0.022)
box("iron", 32.3, 2.66, 199.2, 33.5, 2.68, 199.22)
for x in (32.32, 33.48):
    box("iron", x - 0.01, 2.66, 199.2, x + 0.01, 2.68, ZF)
for k in range(7):                                         # her bells, from great to small
    x, q = 32.45 + k * 0.155, 0.055 - k * 0.005
    y = 2.5 - (k % 2) * 0.05
    box("linen", x - 0.003, y, 199.207, x + 0.003, 2.66, 199.213)
    box("brass", x - q * 0.6, y - 0.04, 199.21 - q * 0.6, x + q * 0.6, y, 199.21 + q * 0.6)
    box("brass", x - q, y - 0.04 - q * 1.6, 199.21 - q, x + q, y - 0.04, 199.21 + q)
bench(37.1, 0.1, 196.98, 1.5)
barrel(38.2, 0.1, 199.25, 0.26, 0.78)
for k in range(5):
    box("timber", 38.12 + k * 0.035, 0.7, 199.18 + (k % 3) * 0.06, 38.14 + k * 0.035, 1.9 + 0.12 * (k % 3), 199.2 + (k % 3) * 0.06)
box("iron", 35.55, 0.1, 199.35, 35.62, 0.3, 199.55)        # a scraper

# ==== the shop: its walls hung with what is for sale ==================
for (x, s, z0, z1) in ((XA, 1, 200.4, 207.5), (XB, -1, 200.4, 207.5)):
    b = on("z", x, s)
    for y in (0.0, 0.9):
        b("timber", ZG + 0.03, ZB, G + y, G + y + (0.14 if y == 0 else 0.06), 0, 0.02)
    b("timber", z0, z1, 1.98 if s > 0 else 2.28, 2.06 if s > 0 else 2.36, 0, 0.045)
    b("timber", z0, z1, 1.2, 1.26, 0, 0.03)
    k = 0
    while z0 + 0.15 + k * 0.2 < z1:
        b("boards" if k % 2 else "timber", z0 + k * 0.2, z0 + k * 0.2 + 0.196, G + 0.96, 2.5, 0, 0.011)
        k += 1
b = on("x", ZB, -1)
b("timber", XA, 34.4, 1.98, 2.06, 0, 0.045)
for k in range(11):
    b("boards" if k % 2 else "timber", XA + k * 0.2, XA + k * 0.2 + 0.196, G + 0.96, 2.5, 0, 0.011)
SHOP = [(k, XA + 0.08, 1.9, 200.75 + k * 0.55, -math.pi / 2) for k in range(9)]                # shields and the short arms
SHOP += [(18 + k, XB - 0.08, 2.2, 200.7 + k * 0.5, math.pi / 2) for k in range(9)]              # the long blades
SHOP += [(48 + k, XB - 0.08, 2.2, 205.2 + k * 0.5, math.pi / 2) for k in range(5)]              # the odd stuff
for place, x, y, z, yaw in SHOP:
    anchor(f"shop-{place}", x, y, z, yaw)
    b = on("z", XA if x < 35 else XB, 1 if x < 35 else -1)
    q = 1.98 if x < 35 else 2.28
    b("iron", z - 0.012, z + 0.012, q + 0.02, q + 0.045, 0.045, 0.12)
    b("dark", z - 0.13, z + 0.13, q + 0.16, q + 0.3, 0.011, 0.024)                              # a slate over each, names chalked on it and rubbed out
    for j in range(R.randrange(1, 4)):
        w = R.uniform(0.06, 0.2)
        b("wax" if j == 0 else "pewter", z - 0.11, z - 0.11 + w, q + 0.265 - j * 0.038, q + 0.275 - j * 0.038, 0.024, 0.028)
# the counter down the middle: a till of drawers, scales, the day book, knives on a cloth
cx0, cx1, cz0, cz1 = 34.75, 35.35, 202.3, 205.3
box("timber", cx0 + 0.05, G, cz0 + 0.05, cx1 - 0.05, G + 0.92, cz1 - 0.05)
box("oak", cx0 - 0.03, G + 0.92, cz0 - 0.03, cx1 + 0.03, G + 0.98, cz1 + 0.03)
box("oak", cx0, G, cz0, cx1, G + 0.1, cz1)
for i in range(6):
    for j in range(3):
        z0 = cz0 + 0.12 + i * 0.465
        box("oak", cx0 + 0.035, G + 0.16 + j * 0.25, z0, cx0 + 0.05, G + 0.37 + j * 0.25, z0 + 0.42)
        box("brass", cx0 + 0.015, G + 0.25 + j * 0.25, z0 + 0.18, cx0 + 0.035, G + 0.27 + j * 0.25, z0 + 0.24)
for i in range(4):
    z0 = cz0 + 0.14 + i * 0.7
    box("oak", cx1 - 0.05, G + 0.18, z0, cx1 - 0.032, G + 0.84, z0 + 0.62)
    box("timber", cx1 - 0.032, G + 0.26, z0 + 0.08, cx1 - 0.026, G + 0.76, z0 + 0.54)
ty = G + 0.98
book(35.05, ty, 203.9, True)
box("pewter", 34.95, ty, 204.35, 35.15, ty + 0.012, 204.55)
rod("brass", 35.05, ty, 204.9, ty + 0.03, 0.08)            # the scales
box("brass", 35.04, ty + 0.03, 204.89, 35.06, ty + 0.4, 204.91)
box("brass", 35.043, ty + 0.38, 204.68, 35.057, ty + 0.4, 205.12)
for z, y in ((204.69, 0.14), (205.11, 0.18)):
    box("iron", 35.047, ty + y, z - 0.003, 35.053, ty + 0.38, z + 0.003)
    rod("brass", 35.05, ty + y - 0.02, z, ty + y, 0.075)
box("wine", 34.85, ty, 202.45, 35.25, ty + 0.006, 203.45)
for k in range(6):                                         # little knives, a row
    z, l = 202.53 + k * 0.16, 0.1 + 0.02 * (k % 3)
    box("pewter", 34.95, ty + 0.006, z, 34.95 + l, ty + 0.013, z + 0.02)
    box(pick("oak", "wax", "leather"), 34.95 + l, ty + 0.006, z - 0.003, 35.04 + l, ty + 0.024, z + 0.022)
candle(35.2, ty, 205.18, True)
candle(34.88, ty, 203.62)
# a harness on its stand in the window's light; helms on a high shelf, a targe over the arch
rod("timber", 33.6, G, 200.62, G + 0.05, 0.22)
rod("timber", 33.6, G, 200.62, G + 1.3, 0.035)
t = At(33.6, G, 200.62, "n")
t.box("pewter", -0.2, 0.2, 0.86, 1.34, -0.11, 0.12)
t.box("pewter", -0.16, 0.16, 1.34, 1.42, -0.09, 0.1)
t.box("brass", -0.21, 0.21, 0.84, 0.87, -0.12, 0.13)
t.box("brass", -0.012, 0.012, 0.88, 1.38, 0.12, 0.13)
for s in (-1, 1):
    t.box("pewter", s * 0.2, s * 0.33, 1.16, 1.4, -0.09, 0.1)
    t.box("pewter", s * 0.22, s * 0.31, 0.78, 1.16, -0.06, 0.06)
    t.box("leather", s * 0.05, s * 0.19, 0.55, 0.85, -0.1, 0.11)
t.box("pewter", -0.11, 0.11, 1.5, 1.76, -0.12, 0.13)
t.box("dark", -0.08, 0.08, 1.62, 1.645, 0.13, 0.133)
t.box("cloth", -0.02, 0.02, 1.76, 1.9, -0.16, 0.08)
t = At(33.25, 0, ZB, "s")
t.box("oak", -1.1, 1.1, 2.72, 2.75, 0, 0.3)
for a in (-0.9, 0.9):
    t.box("timber", a - 0.03, a + 0.03, 2.5, 2.72, 0, 0.05)
    t.box("timber", a - 0.03, a + 0.03, 2.66, 2.72, 0.05, 0.24)
for k in range(5):
    a, m = -0.88 + k * 0.44, pick("pewter", "iron", "brass")
    t.box(m, a - 0.1, a + 0.1, 2.75, 2.9, 0.04, 0.26)
    t.box(m, a - 0.07, a + 0.07, 2.9, 2.97, 0.07, 0.23)
    if k % 2:
        t.box("dark", a - 0.07, a + 0.07, 2.83, 2.85, 0.26, 0.264)
    else:
        t.box(m, a - 0.13, a + 0.13, 2.75, 2.77, 0.01, 0.3)
# (place numbers are rack.js's: the bows 36, 64, 66, throwing knives 68 on, javelins 74 on)
for k, place in enumerate((36, 64, 66)):
    anchor(f"shop-{place}", 32.45 + k * 0.65, 2.05, ZB - 0.08, 0.0)
    box("iron", 32.44 + k * 0.65, G + 1.98, ZB - 0.12, 32.46 + k * 0.65, G + 2.0, ZB - 0.045)
for k, place in enumerate((68, 70, 72)):
    anchor(f"shop-{place}", 36.95 + k * 0.4, 1.75, ZB - 0.08, 0.0)
    box("oak", 36.8 + k * 0.4, 1.25, ZB - 0.05, 37.1 + k * 0.4, 1.95, ZB)
for k, place in enumerate((74, 76, 78)):
    anchor(f"shop-{place}", XA + 0.08, 1.9, 205.75 + k * 0.45, -math.pi / 2)
    box("iron", XA + 0.045, G + 2.0, 205.74 + k * 0.45, XA + 0.12, G + 2.02, 205.76 + k * 0.45)
painting(At(XB - 0.0, 0, 203.6, "w"), 0.7, 0.55, 2.95, "face")
wheel(33.45, F1 - 0.3, 203.6, 2.85, 0.5, 6)
wheel(36.75, F1 - 0.3, 203.6, 2.85, 0.5, 6)
rug(35.75, 200.35, 37.75, 201.7, G, "leather", "timber", "wine")
stool(34.25, G, 201.75, 0.45)
chest(33.2, G, 207.35, "s", 1.0)
anchor("keeper-smith", 34.2, G, 203.9, YAW["e"])
anchor("browse-smithy-0", 37.0, G, 202.6, YAW["e"])

# ==== the forge hall ==================================================
# the hearth: brick, chest-high, a hood on two jambs, its flue up through the roof
fx0, fx1, fz = 33.2, 36.0, 218.2
box("brick", fx0, G, fz, fx1, G + 0.78, HN)
box("stone", fx0 - 0.06, G + 0.78, fz - 0.06, fx1 + 0.06, G + 0.88, HN)
box("stone", fx0 - 0.08, G, fz - 0.08, fx1 + 0.08, G + 0.14, HN)
for a in (33.55, 34.95):                                   # ash doors
    box("dark", a, G + 0.2, fz - 0.012, a + 0.7, G + 0.62, fz + 0.01)
    for k in range(4):
        box("brick", a + 0.05 * (3 - k), G + 0.62 + k * 0.03, fz - 0.02, a + 0.7 - 0.05 * (3 - k), G + 0.65 + k * 0.03, fz)
heap("dark", 34.0, G + 0.05, fz - 0.05, 0.16, 0.12, 10, (0.015, 0.03), ("dark", "pewter"))
box("dark", 33.75, G + 0.87, 218.4, 35.45, G + 0.9, 219.3)
glow(33.95, G + 0.9, 218.5, 35.25, 219.2, 170, (0.03, 0.065), 0.3)
glow(34.3, G + 0.97, 218.65, 34.9, 219.05, 60, (0.03, 0.06), 0.08)
for (x, l) in ((34.25, 0.62), (34.55, 0.75), (34.95, 0.55)):  # work in the fire: white ends, dark tails out over the rim
    box("lamp", x - 0.016, G + 1.02, 218.55, x + 0.016, G + 1.045, 218.85)
    box("iron", x - 0.014, G + 1.015, 218.55 - l, x + 0.014, G + 1.04, 218.55)
anchor("hearth-smithy", 34.6, G + 1.25, 218.55)
for x0, x1 in ((fx0, fx0 + 0.32), (fx1 - 0.32, fx1)):
    box("brick", x0, G + 0.88, 218.75, x1, G + 1.95, HN)
    box("stone", x0 - 0.04, G + 1.6, 218.7, x1 + 0.04, G + 1.72, HN)
box("oak", fx0 - 0.14, G + 1.95, 217.98, fx1 + 0.14, G + 2.16, 218.2)
box("stone", fx0 - 0.1, G + 2.16, 217.94, fx1 + 0.1, G + 2.24, HN)
for k in range(13):                                        # the hood
    y0, q = G + 2.24 + k * 0.24, k * 0.075
    box("brick" if k % 4 else "stone", fx0 + 0.02 + q, y0, 218.08 + q * 0.55, fx1 - 0.02 - q, y0 + 0.24, HN)
box("dark", fx0 + 0.32, G + 0.9, HN - 0.012, fx1 - 0.32, G + 1.95, HN)
box("brick", 33.95, G + 5.3, 218.7, 35.25, 9.0, HN)
box("dark", 33.5, G + 1.9, 218.3, 35.7, G + 1.95, 219.4)
# the old, old god over the fire: a stooped man sitting, his brazier on his head (Huehueteotl)
gx, gy, gz = 34.6, G + 2.24, 217.86
box("stone", gx - 0.42, gy - 0.1, gz - 0.12, gx + 0.42, gy, 218.3)
for k in range(3):
    box("stone", gx - 0.34 + k * 0.07, gy - 0.18 - k * 0.08, gz - 0.02 + k * 0.05, gx + 0.34 - k * 0.07, gy - 0.1 - k * 0.08, 218.1)
s_ = "oldstone"
box(s_, gx - 0.3, gy, gz - 0.06, gx + 0.3, gy + 0.12, gz + 0.3)       # the crossed legs
for s in (-1, 1):
    box(s_, gx + s * 0.12, gy, gz - 0.1, gx + s * 0.33, gy + 0.14, gz + 0.12)
    box(s_, gx + s * 0.15, gy + 0.1, gz + 0.0, gx + s * 0.25, gy + 0.42, gz + 0.2)   # arms down to the knees
    box("trim", gx + s * 0.17, gy + 0.13, gz - 0.09, gx + s * 0.29, gy + 0.22, gz + 0.03)
    box("hollow", gx + s * 0.035, gy + 0.54, gz - 0.054, gx + s * 0.085, gy + 0.562, gz - 0.048)  # the eyes, sunk
    box("trim", gx + s * 0.13, gy + 0.46, gz + 0.0, gx + s * 0.19, gy + 0.57, gz + 0.1)           # the ears' plugs
    box("hollow", gx + s * 0.07, gy + 0.44, gz - 0.053, gx + s * 0.08, gy + 0.52, gz - 0.049)     # the lines of the cheeks
box(s_, gx - 0.17, gy + 0.1, gz + 0.04, gx + 0.17, gy + 0.42, gz + 0.3)
box(s_, gx - 0.13, gy + 0.36, gz - 0.05, gx + 0.13, gy + 0.64, gz + 0.2)     # the head, thrust forward
box("trim", gx - 0.028, gy + 0.47, gz - 0.09, gx + 0.028, gy + 0.56, gz - 0.05)
box("hollow", gx - 0.06, gy + 0.41, gz - 0.054, gx + 0.06, gy + 0.428, gz - 0.049)
box("trim", gx - 0.05, gy + 0.33, gz - 0.07, gx + 0.05, gy + 0.39, gz + 0.02)
rod(s_, gx, gy + 0.64, gz + 0.07, gy + 0.7, 0.2)                              # the brazier
rod("trim", gx, gy + 0.7, gz + 0.07, gy + 0.86, 0.29)
for k in range(8):
    a = k * math.pi / 4 + 0.2
    box("hollow", gx + math.cos(a) * 0.28 - 0.02, gy + 0.75, gz + 0.07 + math.sin(a) * 0.28 - 0.02, gx + math.cos(a) * 0.28 + 0.02, gy + 0.81, gz + 0.07 + math.sin(a) * 0.28 + 0.02)
rod("dark", gx, gy + 0.855, gz + 0.07, gy + 0.865, 0.23)
glow(gx - 0.14, gy + 0.865, gz - 0.07, gx + 0.14, gz + 0.21, 16, (0.02, 0.035), 0.25)
light(gx, gy + 1.05, gz - 0.05)
for x, m in ((gx - 0.36, "ochre"), (gx + 0.33, "ochre"), (gx + 0.39, "wax")):  # what is given him: marigolds, a crust, a nail
    box(m, x - 0.03, gy, gz - 0.06, x + 0.03, gy + 0.045, gz)
# the bellows: two chambers of hide between boards, a pole down to the hand
for (z, y) in ((218.45, 0.75), (219.0, 0.75)):
    for k in range(7):
        w, th = 0.12 + k * 0.045, 0.05 + k * 0.035
        x = 33.05 - k * 0.2
        box("leather", x - 0.2, G + y - th, z - w * 0.55, x, G + y + th, z + w * 0.55)
        box("oak", x - 0.2, G + y + th, z - w * 0.6, x, G + y + th + 0.03, z + w * 0.6)
        box("oak", x - 0.2, G + y - th - 0.03, z - w * 0.6, x, G + y - th, z + w * 0.6)
        if k % 2:
            box("timber", x - 0.12, G + y - th - 0.005, z - w * 0.62, x - 0.09, G + y + th + 0.005, z + w * 0.62)
    box("iron", 33.04, G + y - 0.03, z - 0.03, 33.24, G + y + 0.03, z + 0.03)
for x in (31.75, 32.75):
    for z in (218.2, 219.25):
        box("timber", x - 0.05, G, z - 0.05, x + 0.05, G + 0.5 if x > 32 else G + 2.1, z + 0.05)
box("timber", 31.7, G + 2.0, 218.15, 31.8, G + 2.1, 219.3)
box("oak", 31.72, G + 2.1, 217.0, 31.78, G + 2.16, 219.3)
box("iron", 31.74, G + 1.25, 217.05, 31.76, G + 2.1, 217.07)
box("oak", 31.68, G + 1.2, 217.03, 31.82, G + 1.25, 217.09)
# the great anvil, the block, the tub, the trough
anvil(34.2, G, 216.1, "x", 1.18)
box("lamp", 34.0, G + 0.945, 216.07, 34.34, G + 0.962, 216.12)               # the piece on it, still red
box("iron", 33.6, G + 0.945, 216.08, 34.0, G + 0.96, 216.11)
box("stone", 36.3, G, 215.95, 37.0, G + 0.62, 217.2)
box("dark", 36.4, G + 0.619, 216.05, 36.9, G + 0.624, 217.1)
box("glass", 36.4, G + 0.624, 216.05, 36.9, G + 0.63, 217.1)
for s in (0, 1):
    box("trim", 36.24, G + 0.0, 216.1 + s * 0.75, 37.06, G + 0.14, 216.35 + s * 0.75)
for k in range(3):
    box("iron", 36.45 + k * 0.16, G + 0.55, 216.3 + k * 0.25, 36.47 + k * 0.16, G + 1.05, 216.32 + k * 0.25)
barrel(33.0, G, 217.35, 0.27, 0.7)
rod("glass", 33.0, G + 0.7, 217.35, G + 0.705, 0.21)
box("oak", 35.55, G, 217.35, 35.95, G + 0.62, 217.75)                        # a block of swages and punches
for i in range(3):
    for j in range(3):
        box("iron", 35.61 + i * 0.12, G + 0.62, 217.41 + j * 0.12, 35.65 + i * 0.12, G + 0.7 + 0.03 * ((i + j) % 3), 217.45 + j * 0.12)
# tools: tongs along the hood's beam, hammers on the east wall, sledges by the trough
t = At(34.6, G, 217.98, "s")
for k in range(11):
    a = -1.42 + k * 0.284
    if abs(a) < 0.5:
        continue
    tongs(t, a, 2.02, 0.0, R.uniform(0.42, 0.62))
t = At(HB, G, 217.4, "w")
t.box("timber", -1.0, 1.0, 1.56, 1.66, 0, 0.035)
t.box("timber", -1.0, 1.0, 1.06, 1.14, 0, 0.035)
for k in range(9):
    hammer(t, -0.86 + k * 0.215, 1.68, 0.02, 0.32 + 0.05 * (k % 3), "iron" if k % 3 else "pewter", 0.8 + 0.25 * (k % 3))
for k in range(6):
    t.box("iron", -0.8 + k * 0.3, -0.785 + k * 0.3, 0.8 - 0.05 * (k % 2), 1.14, 0.035, 0.05)
    t.box("iron", -0.83 + k * 0.3, -0.755 + k * 0.3, 0.78 - 0.05 * (k % 2), 0.82 - 0.05 * (k % 2), 0.03, 0.055)
for k in range(3):
    box("oak", 37.72 + k * 0.09, G, 216.02, 37.75 + k * 0.09, G + 0.86, 216.05)
    box("iron", 37.66 + k * 0.09, G, 215.97, 37.8 + k * 0.09, G + 0.13, 216.1)
# coal in its brick bay
box("brick", 36.4, G, 218.3, 36.52, G + 0.8, HN)
box("timber", 36.52, G, 218.3, HB, G + 0.42, 218.36)
heap("dark", 37.3, G, 219.0, 0.62, 0.95, 120, (0.04, 0.09))
box("oak", 36.62, G + 0.4, 218.05, 36.66, G + 1.4, 218.1)
box("iron", 36.52, G, 218.02, 36.76, G + 0.36, 218.06)
# the finishing bench under the east window: a vice, files, hilts, a blade in work
box("oak", 37.35, G + 0.8, 210.75, HB, G + 0.88, 213.0)
for z in (210.85, 212.8):
    box("timber", 37.42, G, z, 37.52, G + 0.8, z + 0.1)
    box("timber", 37.95, G, z, 38.05, G + 0.8, z + 0.1)
box("timber", 37.42, G + 0.2, 210.85, 38.05, G + 0.24, 212.9)
for k in range(5):
    box(pick("oak", "boards"), 37.5, G + 0.24, 210.95 + k * 0.38, 37.98, G + 0.42 + 0.05 * (k % 3), 211.25 + k * 0.38)
by_ = G + 0.88
box("iron", 37.4, by_, 211.4, 37.62, by_ + 0.16, 211.52)
box("iron", 37.3, by_ + 0.04, 211.36, 37.4, by_ + 0.16, 211.56)
box("iron", 37.16, by_ + 0.07, 211.45, 37.3, by_ + 0.09, 211.47)
box("pewter", 37.36, by_ + 0.16, 211.0, 37.4, by_ + 0.18, 211.95)
for k in range(8):
    z = 211.85 + k * 0.12
    box("iron", 37.55, by_, z, 37.6 + 0.02 * (k % 3), by_ + 0.014, z + 0.02)
    box("iron", 37.55, by_, z, 37.8, by_ + 0.012, z + 0.018)
    box("oak", 37.8, by_, z - 0.006, 37.92, by_ + 0.03, z + 0.024)
for k in range(5):
    box(pick("leather", "wax", "oak"), 37.75, by_, 210.85 + k * 0.1, 37.79, by_ + 0.13, 210.89 + k * 0.1)
    box("brass", 37.74, by_ + 0.13, 210.84 + k * 0.1, 37.8, by_ + 0.17, 210.9 + k * 0.1)
candle(37.95, by_, 211.65, True)
stool(36.75, G, 212.35, 0.5)
t = At(HB, G, 211.9, "w")
for k in range(4):                                         # patterns and drawings pinned over it, beside the light
    a = -1.0 + (k % 2) * 0.26 + (1.62 if k > 1 else 0)
    t.box("wax", a - 0.1, a + 0.1, 1.0 + 0.4 * (k % 2), 1.32 + 0.4 * (k % 2), 0, 0.006)
    t.box("dark", a - 0.006, a + 0.006, 1.05 + 0.4 * (k % 2), 1.28 + 0.4 * (k % 2), 0.006, 0.01)
    t.box("dark", a - 0.05, a + 0.05, 1.1 + 0.4 * (k % 2), 1.108 + 0.4 * (k % 2), 0.006, 0.01)
# the lesser anvil, that anyone may use (`anvil`: main.js draws it), its hammer rack; a wheel waiting for its tyre
anchor("anvil", 32.6, G, 213.2)
box("timber", 31.13, G + 0.9, 212.6, 31.18, G + 1.0, 213.8)
for k in range(5):
    box("oak", 31.2, G + 0.62, 212.72 + k * 0.22, 31.225, G + 0.98, 212.745 + k * 0.22)
    box("iron", 31.18, G + 0.98, 212.67 + k * 0.22, 31.25, G + 1.05, 212.79 + k * 0.22)
for k in range(24):
    a = 2 * math.pi * k / 24
    c, s = math.cos(a) * 0.55, math.sin(a) * 0.55
    box("oak", 31.2, G + 0.6 + s - 0.075, 215.4 + c - 0.075, 31.28, G + 0.6 + s + 0.075, 215.4 + c + 0.075)
for k in range(5):
    a = 2 * math.pi * k / 10
    for q in range(-5, 6):
        box("oak", 31.215, G + 0.6 + math.sin(a) * q * 0.1 - 0.025, 215.4 + math.cos(a) * q * 0.1 - 0.025, 31.265, G + 0.6 + math.sin(a) * q * 0.1 + 0.025, 215.4 + math.cos(a) * q * 0.1 + 0.025)
box("timber", 31.17, G + 0.5, 215.3, 31.34, G + 0.7, 215.5)
# bar stock standing in a rack under the gallery, kegs of nails, sheaves of spears for the Wardens
for z in (208.6, 208.95):
    box("timber", 31.4, G + 1.1, z, 34.2, G + 1.16, z + 0.05)
for k in range(17):
    x, z = 31.55 + k * 0.155, 208.7 + (k % 3) * 0.08
    q = pick(0.012, 0.018, 0.024)
    box("iron" if k % 4 else "pewter", x - q, G, z - q, x + q, G + R.uniform(1.7, 2.6), z + q)
for k in range(9):
    x, z = 37.55 + (k % 3) * 0.1, 208.5 + (k // 3) * 0.1
    box("oak", x - 0.013, G, z - 0.013, x + 0.013, G + 2.0, z + 0.013)
    box("pewter", x - 0.022, G + 2.0, z - 0.008, x + 0.022, G + 2.2, z + 0.008)
box("linen", 37.5, G + 1.1, 208.44, 37.82, G + 1.18, 208.78)
for i, (x, z) in enumerate(((37.75, 209.35), (37.75, 209.95))):
    barrel(x, G, z, 0.24, 0.5)
    rod("iron", x, G + 0.5, z, G + 0.505, 0.18)
    for k in range(12):
        a = k * 2.4
        box("iron" if i else "pewter", x + math.cos(a) * 0.1 - 0.03, G + 0.5, z + math.sin(a) * 0.1 - 0.006, x + math.cos(a) * 0.1 + 0.03, G + 0.52 + 0.004 * (k % 4), z + math.sin(a) * 0.1 + 0.006)
# a hook-rail off the gallery's beam: rims, chain, blanks not yet swords, a gate's scroll
for k in range(9):
    x = 31.7 + k * 0.72
    if 34.4 < x < 36.9:
        continue
    y = F1 - 0.62
    box("iron", x - 0.008, y - 0.35, GL + 0.02, x + 0.008, y, GL + 0.036)
    if k % 3 == 0:
        for q in range(12):
            a = 2 * math.pi * q / 12
            box("iron", x + math.cos(a) * 0.2 - 0.05, y - 0.55 + math.sin(a) * 0.2 - 0.05, GL + 0.02, x + math.cos(a) * 0.2 + 0.05, y - 0.55 + math.sin(a) * 0.2 + 0.05, GL + 0.045)
    elif k % 3 == 1:
        for q in range(8):
            box("iron", x - (0.028 if q % 2 else 0.01), y - 0.42 - q * 0.07, GL + (0.02 if q % 2 else 0.005), x + (0.028 if q % 2 else 0.01), y - 0.35 - q * 0.07, GL + (0.036 if q % 2 else 0.055))
    else:
        for q in range(3):
            box("iron", x - 0.1 + q * 0.08, y - 1.2, GL + 0.02, x - 0.06 + q * 0.08, y - 0.35, GL + 0.034)
# the cat, on the warm bricks
qx, qz = 35.7, 218.45
box("dark", qx - 0.15, G + 0.88, qz - 0.1, qx + 0.12, G + 0.99, qz + 0.12)
box("dark", qx - 0.2, G + 0.88, qz - 0.14, qx - 0.08, G + 0.97, qz - 0.03)
for s in (0, 1):
    box("dark", qx - 0.195 + s * 0.07, G + 0.97, qz - 0.12, qx - 0.165 + s * 0.07, G + 1.0, qz - 0.1)
box("dark", qx + 0.0, G + 0.88, qz - 0.15, qx + 0.17, G + 0.91, qz - 0.1)
# lanterns, the roof's timbers
lantern(32.6, F1 - 0.38, 209.6, 2.7)
lantern(36.4, F1 - 0.38, 209.5, 2.7)
for z in (212.2, 214.7, 217.2):
    box("timber", HA, EAVES - 0.32, z - 0.13, HB, EAVES - 0.02, z + 0.13)
    box("timber", 33.88, EAVES - 0.02, z - 0.1, 34.12, 9.6, z + 0.1)
    for s in (-1, 1):
        for k in range(7):
            box("timber", 34.0 + s * (0.1 + k * 0.28), EAVES + 0.3 + k * 0.0 + (6 - k) * 0.16, z - 0.08, 34.0 + s * (0.42 + k * 0.28), EAVES + 0.5 + (6 - k) * 0.16, z + 0.08)
lantern(33.0, EAVES - 0.32, 214.7, 3.6)
lantern(35.9, EAVES - 0.32, 214.7, 3.6)
# ---- the walls over the work: what came down again, a hilt for each, tagged; tools of other trades; chain; smoke
def hilt(b, a, y, l, m, g):
    b("iron", a - 0.006, a + 0.006, y, y + 0.03, 0, 0.05)
    b("leather", a - 0.013, a + 0.013, y - 0.15, y, 0.02, 0.045)
    b(g, a - 0.024, a + 0.024, y - 0.01, y + 0.03, 0.016, 0.05)
    b(g, a - 0.08, a + 0.08, y - 0.175, y - 0.15, 0.018, 0.048)
    w = pick(0.018, 0.024, 0.03)
    b(m, a - w, a + w, y - 0.175 - l * 0.7, y - 0.175, 0.026, 0.038)
    b(m, a - w, a, y - 0.175 - l, y - 0.175 - l * 0.7, 0.026, 0.038)        # where it broke
    b("linen", a + 0.02, a + 0.065, y - 0.27, y - 0.185, 0.04, 0.046)
    b("dark", a + 0.028, a + 0.057, y - 0.225, y - 0.219, 0.046, 0.05)


b = on("z", HB, -1)
for r, (y, a0, a1) in enumerate(((4.45, 211.0, 219.3), (3.75, 211.0, 213.1), (3.75, 215.8, 219.3), (3.08, 215.9, 219.3))):
    b("timber", a0 - 0.1, a1 + 0.05, y - 0.04, y + 0.05, 0, 0.022)
    a = a0
    while a < a1:
        if R.random() < 0.93:
            hilt(b, a, y, R.uniform(0.08, 0.36), pick("pewter", "pewter", "iron"), pick("brass", "iron", "brass", "pewter"))
        a += R.uniform(0.17, 0.23)
b = on("z", HA, 1)
b("timber", 210.8, 219.3, 4.36, 4.45, 0, 0.03)             # the west wall: scythes, saws, a grille half done, chain in swags
for k in range(4):
    a = 211.3 + k * 0.62
    b("oak", a - 0.014, a + 0.014, 4.6, 5.9 if k < 1 else 4.62, 0.02, 0.05)
for k in range(3):
    a = 213.05 + k * 0.44
    b("oak", a - 0.015, a + 0.015, 4.5, 6.2, 0.02, 0.05)
    for q in range(6):
        b("pewter", a + q * 0.07, a + (q + 1) * 0.07, 6.12 - q * q * 0.012, 6.19 - q * q * 0.01, 0.03, 0.042)
for a0, a1 in ((215.75, 217.05), (218.5, 219.3), (210.85, 211.45)):
    n = int((a1 - a0) / 0.13)
    for i in range(n + 1):
        b("iron", a0 + i * (a1 - a0) / n - 0.01, a0 + i * (a1 - a0) / n + 0.01, 4.7, 5.95, 0.03, 0.05)
    for y in (4.75, 5.35, 5.9):
        b("iron", a0, a1, y - 0.012, y + 0.012, 0.026, 0.055)
    for i in range(n):
        b("brass" if i % 3 == 0 else "iron", a0 + (i + 0.5) * (a1 - a0) / n - 0.03, a0 + (i + 0.5) * (a1 - a0) / n + 0.03, 5.05 + 0.3 * (i % 2), 5.11 + 0.3 * (i % 2), 0.03, 0.05)
for k in range(3):                                         # chain from beam to beam
    for i in range(26):
        u = i / 25
        z = 212.2 + k * 0 + u * 2.5 + (2.5 if k == 1 else 0)
        x = 31.6 + (4.6 if k == 2 else 0)
        y = EAVES - 0.34 - 0.75 * 4 * u * (1 - u)
        w = 0.03 if i % 2 else 0.011
        box("iron", x - w, y - 0.035, z - 0.055, x + w, y + 0.035, z + 0.055)
for k, (x, y) in enumerate(((31.0, 5.75), (31.55, 5.6), (36.45, 5.9), (37.45, 5.35))):   # shields and a gate's boss on the hearth wall
    for i in range(7):
        h = -0.27 + i * 0.09
        w = math.sqrt(max(0, 0.27 ** 2 - (h + (0.045 if h < 0 else 0.045)) ** 2 + 0.004))
        box(("wine", "blue", "pewter", "green")[k], x - w, y + h, HN - 0.04, x + w, y + h + 0.09, HN)
    box("iron", x - 0.06, y - 0.06, HN - 0.09, x + 0.06, y + 0.06, HN - 0.03)
b = on("x", HN, -1)
for k in range(40):                                        # soot, up the brick over the hood
    a, y = R.gauss(34.6, 1.0), R.uniform(3.4, 6.9)
    if not 33.7 < a < 35.5 and 32.2 < a < 36.8:
        w = R.uniform(0.05, 0.2)
        b("dark", a - w, a + w, y, y + R.uniform(0.07, 0.07), 0, 0.005)
# ---- the gallery: the boy's cot in the warm, stores, a rail of aprons, a line of shoes outgrown
cot = At(37.62, F1, ZN + 0.02, "n")
cot.box("oak", -0.42, 0.42, 0.26, 0.34, 0, 1.95)
cot.box("linen", -0.38, 0.38, 0.34, 0.44, 0.05, 1.9)
cot.box("wax", -0.24, 0.24, 0.44, 0.53, 0.1, 0.4)
cot.box("green", -0.4, 0.44, 0.44, 0.52, 0.7, 1.9)
cot.box("ochre", -0.2, 0.44, 0.52, 0.56, 1.2, 1.5)
for a in (-0.42, 0.36):
    for d in (0, 1.89):
        cot.box("timber", a, a + 0.06, 0, 0.5, d, d + 0.06)
box("oak", 36.95, F1, 208.22, 37.17, F1 + 0.4, 208.6)
candle(37.06, F1 + 0.4, 208.3, True)
for k in range(5):                                         # things he has made: a nail, a bent nail, a fish, a horse of wire, a knife
    box("iron", 36.98 + k * 0.03, F1 + 0.4, 208.4, 36.99 + k * 0.03, F1 + 0.41, 208.46 + 0.01 * k)
box("iron", 36.98, F1 + 0.4, 208.51, 37.1, F1 + 0.44, 208.54)
box("iron", 37.1, F1 + 0.42, 208.51, 37.13, F1 + 0.48, 208.54)
pegs(At(33.6, F1, ZN, "n"), 1.6, ["cloak", "bag", "cloak", "hat"])
for k in range(3):
    chest(30.5 + k * 1.05, F1, 208.55, "n", 0.85)
for k in range(7):
    box(pick("boards", "oak"), 30.2 + k * 0.42, F1 + 0.5, 208.36, 30.5 + k * 0.42, F1 + 0.7 + 0.06 * (k % 3), 208.7)
lantern(32.4, EAVES - 0.4, 209.6, F1 + 2.2)
boots(35.2, F1, 208.45, "n")

# ==== the first floor: the kitchen over the quay, Brannoc's room =======
hz = 199.6                                                 # the kitchen's hearth on the west wall
box("brick", XA, F1, hz - 0.95, XA + 0.62, F1 + 0.3, hz + 0.95)
box("stone", XA, F1 + 0.3, hz - 1.0, XA + 0.7, F1 + 0.36, hz + 1.0)
for z0, z1 in ((hz - 0.95, hz - 0.65), (hz + 0.65, hz + 0.95)):
    box("brick", XA, F1 + 0.36, z0, XA + 0.55, F1 + 1.35, z1)
box("oak", XA, F1 + 1.35, hz - 1.05, XA + 0.68, F1 + 1.52, hz + 1.05)
for k in range(8):
    box("brick", XA, F1 + 1.52 + k * 0.21, hz - 0.95 + k * 0.055, XA + 0.58 - k * 0.025, F1 + 1.73 + k * 0.21, hz + 0.95 - k * 0.055)
box("dark", XA, F1 + 0.36, hz - 0.65, XA + 0.012, F1 + 1.35, hz + 0.65)
glow(XA + 0.1, F1 + 0.36, hz - 0.4, XA + 0.45, hz + 0.4, 40)
rod("iron", XA + 0.3, F1 + 0.55, hz, F1 + 0.82, 0.17)
rod("wine", XA + 0.3, F1 + 0.82, hz, F1 + 0.825, 0.14)
box("iron", XA + 0.29, F1 + 0.8, hz - 0.01, XA + 0.31, F1 + 1.35, hz + 0.01)
anchor("hearth-smithy-kitchen", XA + 0.55, F1 + 0.8, hz)
for k, m in enumerate(("clay", "brass", "wax", "pewter")):
    jug(XA + 0.4, F1 + 1.52, hz - 0.8 + k * 0.5, m)
table(35.5, F1, 199.6, 2.1, 0.9, "z", True)
for z in (198.95, 200.2):
    chair(34.75, F1, z, "e")
    chair(36.25, F1, z, "w")
candle(35.5, F1 + 0.76, 199.6, True)
loaf(35.55, F1 + 0.76, 199.95)
settle(33.1, F1, 202.32, "s", 1.4, "wine")                 # drawn to the hearth
armchair(32.7, F1, 197.4, "n", "leather")
rug(33.0, 198.9, 34.0, 200.8, F1, "wine", "ochre", "blue")
t = At(XB, F1, 200.6, "w")                                 # the dresser under the stair's soffit
t.box("timber", -0.65, 0.65, 0, 0.9, 0, 0.48)
t.box("oak", -0.7, 0.7, 0.9, 0.95, 0, 0.52)
for s in (-1, 1):
    t.box("oak", s * 0.04, s * 0.6, 0.1, 0.8, 0.48, 0.495)
    t.box("brass", s * 0.08, s * 0.11, 0.45, 0.5, 0.495, 0.515)
    t.box("timber", s * 0.62, s * 0.68, 0.95, 1.95, 0, 0.24)
for y in (1.32, 1.66, 1.95):
    t.box("oak", -0.65, 0.65, y - 0.03, y, 0, 0.24)
for y in (0.95, 1.32, 1.66):
    a = -0.55
    while a < 0.55:
        x, z = t.p(a, 0.12)
        a += crockery(x, F1 + y, z)
box("stone", 37.2, F1, ZA, XB, F1 + 0.85, 197.35)          # the sink, a bucket
box("dark", 37.3, F1 + 0.849, ZA + 0.1, 38.0, F1 + 0.854, 197.27)
plate(37.5, F1 + 0.855, 197.0, False)
rod("oak", 36.85, F1, 197.05, F1 + 0.3, 0.16)
for k in range(8):                                         # herbs, onions, a flitch from the beams
    x, z = 34.2 + k * 0.45, 201.9
    box("iron", x - 0.004, C1 - 0.4, z - 0.004, x + 0.004, C1 - 0.1, z + 0.004)
    box(pick("leaf", "wax", "wine", "leaf"), x - 0.07, C1 - 0.68, z - 0.06, x + 0.07, C1 - 0.4, z + 0.06)
lantern(35.5, C1 - 0.2, 199.6, F1 + 1.95)
painting(At(33.4, F1, 202.6, "s"), 0.6, 0.5, 1.55, "land")
lantern(36.3, C1, 205.2, F1 + 2.3)
rug(35.85, 203.1, 36.8, 207.4, F1, "green", "ochre", "wine")
bed(33.1, F1, ZB - 0.02, "s", 1.5, "blue", True, True)     # Brannoc's: half of it slept in
washstand(XA, F1, 203.6, "e")
wardrobe(34.75, F1, 202.8, "n", 1.1)
rug(32.6, 203.6, 35.0, 205.4, F1, "blue", "linen", "wine")
chest(34.9, F1, 207.3, "s", 0.9)
candle(34.75, F1 + 0.5, 207.35, True)
box("green", 35.0, F1 + 0.5, 207.2, 35.25, F1 + 0.56, 207.5)                  # a shawl folded on it, a comb
box("wax", 35.05, F1 + 0.56, 207.3, 35.15, F1 + 0.572, 207.34)
painting(At(35.5, F1, 206.4, "w"), 0.5, 0.62, 1.4, "face")
blade(on("x", 202.8, 1), 33.4, F1 + 1.1, 0.85, 0.05)

# ==== the second: Maren's, Ysolt's, the old master's ==================
rug(32.4, 200.5, 36.8, 201.4, F2, "wine", "ochre", "green")
lantern(35.0, C2, 200.95, F2 + 2.25)
box("brick", XA, F2, hz - 0.6, XA + 0.4, TOP, hz + 0.5)    # the kitchen's flue goes up by
bed(32.66, F2, ZA + 0.02, "n", 1.0, "ochre", False)        # Maren's
table(34.2, F2, 197.1, 1.4, 0.65, "x", False)
for k in range(7):
    box(pick("wax", "linen"), 33.6 + k * 0.14, F2 + 0.76 + k * 0.004, 196.9 + 0.05 * (k % 3), 33.85 + k * 0.13, F2 + 0.764 + k * 0.004, 197.26 + 0.05 * (k % 3))
candle(34.8, F2 + 0.8, 196.92, True)
stool(34.2, F2, 197.75)
t = At(35.0, F2, 198.9, "w")                               # swords, drawn and drawn again, up the wall
for k in range(9):
    a, y = -0.75 + (k % 5) * 0.36, 1.1 + (k // 5) * 0.62 + 0.05 * (k % 2)
    t.box(pick("wax", "linen"), a - 0.13, a + 0.13, y, y + 0.5, 0, 0.005)
    t.box("dark", a - 0.012 - 0.004 * (k % 3), a + 0.012 + 0.004 * (k % 3), y + 0.13, y + 0.46, 0.005, 0.009)
    t.box("dark", a - 0.05, a + 0.05, y + 0.12, y + 0.13, 0.005, 0.009)
    t.box("dark", a - 0.006, a + 0.006, y + 0.04, y + 0.12, 0.005, 0.009)
chest(34.72, F2, 199.6, "w", 0.7)
for k in range(5):
    box("oak", 34.8 + k * 0.035, F2, 198.6 + k * 0.05, 34.83 + k * 0.035, F2 + 0.9 + 0.05 * k, 198.64 + k * 0.05)      # practice hilts on sticks
bed(37.4, F2, ZA + 0.02, "n", 1.0, "green", True)          # Ysolt's: nothing out of its place, a string along the wall
rug(35.4, 198.7, 37.8, 199.9, F2, "linen", "ochre", "leather")
washstand(35.2, F2, 197.5, "e")
box("linen", 35.2, F2 + 1.05, 197.95, 35.22, F2 + 1.07, 200.1)
for k in range(13):
    box(pick("wine", "ochre", "blue"), 35.2, F2 + 1.0, 198.0 + k * 0.16, 35.235, F2 + 1.12, 198.03 + k * 0.16)
box("iron", 35.9, F2 + 2.2, 198.0, 36.7, F2 + 2.22, 198.02)
for k in range(9):                                         # bars and bells hung to be told by ear
    x, l = 35.95 + k * 0.085, 0.5 - k * 0.04
    box("linen", x - 0.003, F2 + 2.05, 198.007, x + 0.003, F2 + 2.2, 198.013)
    box(("pewter", "iron", "brass", "copper")[k % 4], x - 0.014, F2 + 2.05 - l, 197.996, x + 0.014, F2 + 2.05, 198.024)
chest(35.6, F2, 199.3, "e", 0.7)
# the old master's: under sheets, a desk still laid out, his climbing boots, the one blade on the wall
bed(33.0, F2, ZB - 0.02, "s", 1.2, "linen", True)
for k in range(5):                                         # a sheet over a wardrobe
    box("linen", 35.9 - 0.03 * k, F2 + k * 0.42, 205.6, 36.75, F2 + (k + 1) * 0.42, 206.8 - 0.02 * k)
table(35.9, F2, 203.4, 1.3, 0.7, "z", False)
book(35.85, F2 + 0.76, 203.4, True)
book(35.85, F2 + 0.76, 203.95)
candle(36.1, F2 + 0.76, 202.95, True, True, 0.04)
box("iron", 35.65, F2 + 0.76, 203.0, 35.8, F2 + 0.8, 203.06)                  # a stamp: the mark
chair(35.25, F2, 203.4, "e")
boots(34.4, F2, 207.2, "s")
box("linen", 34.9, F2, 207.1, 35.3, F2 + 0.35, 207.55)
blade(on("z", XA, 1), 204.6, F2 + 1.25, 0.95, 0.055, True, "copper")
box("timber", XA, F2 + 1.15, 204.25, XA + 0.03, F2 + 1.2, 204.95)
box("timber", XA, F2 + 1.95, 204.25, XA + 0.03, F2 + 2.0, 204.95)
for k in range(16):                                        # dust, a bird's twigs
    x, z = R.uniform(32.3, 36.4), R.uniform(202.0, 207.4)
    box("straw", x, F2, z, x + R.uniform(0.04, 0.12), F2 + 0.005, z + 0.01)
light(34.2, F2 + 2.4, 203.8)

# ==== the roofs =======================================================
RISE = 0.25


def gable(cx, half, z0, z1, y, rows, over=0.35, cuts=()):
    """a tiled roof, its ridge along z at cx"""
    w = half + over
    for i in range(rows):
        for s in (-1, 1):
            c0, c1 = cx + s * (w - i * w / rows), cx + s * (w - (i + 1) * w / rows - 0.2)
            z = z0
            while z < z1 - 0.01:
                e = min(z1, z + R.uniform(0.7, 1.5))
                if z1 - e < 0.3:
                    e = z1
                x0, x1 = min(c0, c1), max(c0, c1)
                for q in (cuts or ((0, 0, 0, 0),)):
                    if x0 < q[2] and x1 > q[0] and z < q[3] and e > q[1]:
                        for a, b_ in ((z, max(z, q[1])), (min(e, q[3]), e)):
                            if b_ - a > 0.02:
                                box("roof", x0, y + i * RISE - 0.09, a, x1, y + (i + 1) * RISE - 0.02, b_)
                        break
                else:
                    box("roof", x0, y + i * RISE - 0.09, z, x1, y + (i + 1) * RISE - 0.02 - pick(0, 0, 0, 0.012, 0.02), e)
                z = e
    yr = y + rows * RISE
    z = z0
    while z < z1 - 0.01:
        box("roof", cx - 0.17, yr - 0.14, z, cx + 0.17, yr + 0.08 - pick(0, 0.015), min(z1, z + 0.42))
        z += 0.42
    return yr


HR = gable(34.0, 4.6, ZN, HZ1 + 0.3, EAVES - 0.02, 11, 0.4, ((33.3, 213.6, 34.7, 215.8), (33.9, 218.6, 35.3, 219.9)))
R2 = gable(35.1, 3.5, ZS - 0.35, ZN + 0.25, TOP - 0.02, 14, 0.3, ((XA - 0.1, hz - 0.6, XA + 0.75, hz + 0.6),))
for (cx, half, z0, z1, y, rows, m) in ((34.0, 4.6, HN, HZ1, EAVES, 11, "brick"), (35.1, 3.5, ZS, ZA, TOP, 14, "bands"), (35.1, 3.5, ZB, ZN, TOP, 14, "limewash")):
    for i in range(rows):
        w = half - (i + 1) * (half + 0.3) / rows + 0.35
        hole = m == "bands" and 4 <= i <= 6
        if w > 0.05:
            for a, b_ in (((cx - w, cx - 0.42), (cx + 0.42, cx + w)) if hole and w > 0.5 else ((cx - w, cx + w),)):
                box(m, a, y + i * RISE - 0.05, z0, b_, y + (i + 1) * RISE - 0.05, z1)
window(35.1 - 0.42, ZS, 35.1 + 0.42, ZA, TOP + 0.95, TOP + 1.7, None, 1)
b = on("x", ZS, -1)
for i in range(14):                                        # the front gable's edge in stone steps, a gilt hammer at its head
    w = 3.5 - i * 3.8 / 14 + 0.2
    if w > 0.25:
        for s in (-1, 1):
            b("trim", 35.1 + s * w - 0.16, 35.1 + s * w + 0.16, TOP + i * RISE - 0.1, TOP + (i + 1) * RISE + 0.04, 0, 0.12)
b("oldstone", 34.75, 35.45, TOP + 2.0, TOP + 2.55, 0, 0.08)
fret(b, 34.8, 35.4, TOP + 2.08, 0.06, 0.08, 0.11, "trim")
box("iron", 35.08, R2, ZS - 0.1, 35.12, R2 + 0.9, ZS - 0.06)
box("gold", 34.86, R2 + 0.8, ZS - 0.15, 35.34, R2 + 1.0, ZS - 0.01)
box("gold", 35.06, R2 + 0.35, ZS - 0.11, 35.14, R2 + 0.8, ZS - 0.05)
# the louvre over the hall, slatted, open to the smoke
ly = EAVES + 8 * RISE
for x in (33.3, 34.66):
    for z in (213.6, 214.68, 215.76):
        box("timber", x, ly - 0.2, z - 0.04, x + 0.06, ly + 1.5, z + 0.06)
for k in range(6):
    y = ly + 0.15 + k * 0.2
    for x in (33.24, 34.68):
        box("timber", x, y, 213.6, x + 0.08, y + 0.1, 215.8)
    for z in (213.56, 215.78):
        box("timber", 33.3, y, z, 34.72, y + 0.1, z + 0.06)
for k in range(5):
    box("roof", 33.0 + k * 0.2, ly + 1.45 + k * 0.14, 213.3, 35.0 - k * 0.2, ly + 1.62 + k * 0.14, 216.1)
# chimneys: the forge's, black at the lip, and the kitchen's
for x, z, w, d, y0, top in ((34.6, 219.25, 0.65, 0.55, 7.2, 14.2), (XA + 0.35, hz, 0.38, 0.5, TOP, 15.6)):
    box("brick", x - w, y0, z - d, x + w, top, z + d)
    for y in (top - 0.32, top - 0.9):
        box("trim", x - w - 0.09, y, z - d - 0.09, x + w + 0.09, y + 0.14, z + d + 0.09)
    box("stone", x - w - 0.05, top, z - d - 0.05, x + w + 0.05, top + 0.1, z + d + 0.05)
    for s in (-1, 1):
        rod("roof", x + s * w * 0.45, top + 0.1, z, top + 0.5, 0.16)
        rod("dark", x + s * w * 0.45, top + 0.5, z, top + 0.51, 0.12)
    box("dark", x - w - 0.004, top - 0.18, z - d - 0.004, x + w + 0.004, top, z + d + 0.004)
box("brick", 33.95, 0, HZ1, 35.25, 5.0, HZ1 + 0.3)         # the forge's breast shows on the back wall
for k in range(5):
    box("brick", 33.95 + k * 0.09, 5.0 + k * 0.3, HZ1, 35.25 - k * 0.09, 5.3 + k * 0.3, HZ1 + 0.3 - k * 0.05)

# ==== the yard, on the alley side =====================================
# a pentice: posts, a tiled slope, coal and bar iron under it, what came down in the cart
px0, px1, pz0, pz1 = X1, 41.0, 216.3, 219.9
for z in (pz0 + 0.1, (pz0 + pz1) / 2, pz1 - 0.1):
    box("timber", px1 - 0.2, 0, z - 0.08, px1 - 0.04, 2.35, z + 0.08)
    box("stone", px1 - 0.28, 0, z - 0.15, px1 + 0.04, 0.2, z + 0.15)
    for k in range(6):
        box("timber", px0 + k * 0.4, 2.98 - k * 0.12, z - 0.05, px0 + (k + 1) * 0.4, 3.08 - k * 0.12, z + 0.05)
box("timber", px1 - 0.2, 2.3, pz0, px1 - 0.04, 2.42, pz1)
for k in range(7):
    z = pz0 - 0.15
    while z < pz1 + 0.14:
        e = min(pz1 + 0.15, z + R.uniform(0.6, 1.2))
        box("roof", px0 + k * 0.36, 3.02 - k * 0.1, z, px0 + (k + 1) * 0.36 + 0.1, 3.14 - k * 0.1 - pick(0, 0.012), e)
        z = e
heap("dark", 39.55, 0, 219.0, 0.8, 0.9, 110, (0.04, 0.1))
for k in range(3):                                         # bar stock on bearers
    box("timber", 38.75, 0, 216.6 + k * 0.6, 39.9, 0.12, 216.7 + k * 0.6)
for i in range(4):
    for j in range(7 - i):
        x = 38.85 + j * 0.14 + i * 0.07
        box("iron" if (i + j) % 3 else "pewter", x, 0.12 + i * 0.055, 216.45, x + 0.05, 0.17 + i * 0.055, 218.1 + 0.1 * ((i * 3 + j) % 3))
barrel(40.5, 0, 216.75, 0.3, 0.85)                         # broken things to be made into others
for k in range(8):
    a = k * 0.8
    x, z = 40.5 + math.cos(a) * 0.15, 216.75 + math.sin(a) * 0.15
    box("pewter" if k % 3 else "iron", x - 0.02, 0.6, z - 0.008, x + 0.02, 1.0 + 0.09 * (k % 4), z + 0.008)
# the handcart, a blanket over what the Wardens brought: hilts, all sizes, out from under it
kx, kz = 40.2, 212.3
box("boards", kx - 0.45, 0.55, kz - 0.85, kx + 0.45, 0.61, kz + 0.85)
for s in (-1, 1):
    box("timber", kx + s * 0.45, 0.61, kz - 0.85, kx + s * 0.41, 0.85, kz + 0.85)
    box("timber", kx + s * 0.38, 0.55, kz - 1.65, kx + s * 0.33, 0.6, kz - 0.8)
    for k in range(16):
        a = 2 * math.pi * k / 16
        box("oak", kx + s * 0.5, 0.42 + math.sin(a) * 0.38 - 0.06, kz + 0.1 + math.cos(a) * 0.38 - 0.06, kx + s * 0.56, 0.42 + math.sin(a) * 0.38 + 0.06, kz + 0.1 + math.cos(a) * 0.38 + 0.06)
    for k in range(3):
        a = math.pi * k / 3
        for q in range(-3, 4):
            box("oak", kx + s * 0.515, 0.42 + math.sin(a) * q * 0.11 - 0.03, kz + 0.1 + math.cos(a) * q * 0.11 - 0.03, kx + s * 0.545, 0.42 + math.sin(a) * q * 0.11 + 0.03, kz + 0.1 + math.cos(a) * q * 0.11 + 0.03)
box("iron", kx - 0.58, 0.39, kz + 0.07, kx + 0.58, 0.45, kz + 0.13)
box("timber", kx - 0.3, 0, kz - 0.75, kx - 0.22, 0.55, kz - 0.67)
box("timber", kx + 0.22, 0, kz - 0.75, kx + 0.3, 0.55, kz - 0.67)
for k in range(5):
    box("blue" if k % 2 else "linen", kx - 0.42, 0.61, kz - 0.5 + k * 0.26, kx + 0.42, 0.82 + 0.03 * (k % 3), kz - 0.24 + k * 0.26)
for k in range(7):
    x = kx - 0.34 + k * 0.11
    box("leather", x - 0.013, 0.66, kz - 0.8, x + 0.013, 0.69, kz - 0.62)
    box("brass" if k % 2 else "iron", x - 0.045, 0.655, kz - 0.62, x + 0.045, 0.695, kz - 0.6)
    box("brass" if k % 3 else "pewter", x - 0.022, 0.65, kz - 0.84, x + 0.022, 0.7, kz - 0.8)
# a cooper's tub for the hands, a bench by the door, slag
barrel(39.0, 0, 211.0, 0.3, 0.8)
rod("glass", 39.0, 0.8, 211.0, 0.805, 0.24)
bench(38.95, 0, 209.5, 1.4, "z")
heap("dark", 41.9, 0, 218.9, 0.45, 0.35, 40, (0.03, 0.08), ("dark", "iron", "hollow"))
anchor("smithy-yard", 39.8, 0, 214.4, YAW["w"])

print(f"""# The smithy on Lantern Quay, written by tools/tower-smithy.py: the house,
# the forge hall behind it and the old street under them, appended to the
# tower's plan. Don't edit by hand: run it again.
# {len(out)} boxes, {len(doors) // 2} doors, {HOUSE['lamps']} lights.
""")
finish([  # the town's old stone and its paint, that tower-worn.py and the other shops lay too
    ("hollow", "stone  ice", (62, 55, 45), 4, 2700),
    ("oldstone", "stone  ice", (206, 196, 172), 5, 2900),
    ("fresco-red", "stone rock", (142, 62, 46), 10, 1800),
    ("fresco-blue", "stone rock", (62, 92, 104), 10, 1800),
    ("fresco-ochre", "stone rock", (186, 142, 72), 10, 1800),
])
