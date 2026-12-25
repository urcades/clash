"""The old words of the town (game/models/tower-words.txt, the last of the
tower's plan): the stones the word-collecting side quest reads
(game/client/words.js), a crew's chalk and what it leads to, and Ontobie, the
sunk road under the canal.

  - eight word stones, old carved pieces built into newer things or left where
    they fell: a picture and the word for it;
  - five names, cut whole: the inn's (LOBADEKI), the bridge's (ZUBIGOI), the
    water's (URABIROL), the Tower's stair (GOIBIE), and ONTOBIE on the two
    doors of the road;
  - chalk on the aqueduct's pier (ROLURABI, the water's name said the crews'
    way) and the same mark at the head of a ladder; at the ladder's foot, on
    the canal's bed, a crew's bundle (gear.rs lays the dagger in it);
  - the road: a stair in the quay down to a door, a stone passage lying on the
    canal's bed, its roof a hand under the water, a room under the houses with
    the two towers carved in it and a stair that goes on down behind bars,
    and a second stair up into the yard on the Tower's side.

What it stands in is dug out by tools/tower-city.mjs (ROAD there), and
tower-worn.py, tower-lived.py and tower-street.py keep off it.

Run: python3 tools/tower-words.py > game/models/tower-words.txt
"""

import sys

from house_kit import *

begin("words", 5)

# ---------------------------------------------------------------- letters
FONT = {
    "A": "01110 10001 10001 11111 10001 10001 10001", "B": "11110 10001 10001 11110 10001 10001 11110",
    "D": "11110 10001 10001 10001 10001 10001 11110", "E": "11111 10000 10000 11110 10000 10000 11111",
    "G": "01110 10001 10000 10111 10001 10001 01110", "I": "11111 00100 00100 00100 00100 00100 11111",
    "K": "10001 10010 10100 11000 10100 10010 10001", "L": "10000 10000 10000 10000 10000 10000 11111",
    "N": "10001 11001 11001 10101 10011 10011 10001", "O": "01110 10001 10001 10001 10001 10001 01110",
    "R": "11110 10001 10001 11110 10100 10010 10001", "T": "11111 00100 00100 00100 00100 00100 00100",
    "U": "10001 10001 10001 10001 10001 10001 01110", "Z": "11111 00001 00010 00100 01000 10000 11111",
}


class Face:
    """a flat face to cut into: its middle (x, z) on the surface, the way it
    looks (n s e w: +z -z +x -x); a runs to a reader's right"""

    def __init__(self, x, z, face):
        self.x, self.z, self.face = x, z, face

    def box(self, mat, a0, a1, y0, y1, d0, d1, name=None):
        x, z, f = self.x, self.z, self.face
        if f == "n":
            box(mat, x + a0, y0, z + d0, x + a1, y1, z + d1, name)
        elif f == "s":
            box(mat, x - a0, y0, z - d0, x - a1, y1, z - d1, name)
        elif f == "e":
            box(mat, x + d0, y0, z - a0, x + d1, y1, z - a1, name)
        else:
            box(mat, x - d0, y0, z + a0, x - d1, y1, z + a1, name)

    def bits(self, rows, a, y, px, mat="hollow", deep=0.006, name=None):
        """a picture of # and ., its top left at (a, y)"""
        for j, row in enumerate(rows):
            i = 0
            while i < len(row):
                if row[i] != "#":
                    i += 1
                    continue
                k = i
                while k < len(row) and row[k] == "#":
                    k += 1
                self.box(mat, a + i * px, a + k * px, y - (j + 1) * px, y - j * px, 0, deep, name)
                i = k

    def text(self, word, y, px, mat="hollow", a=0.0, deep=0.006, name=None):
        """a word, its middle at a and its top at y"""
        w = (len(word) * 6 - 1) * px
        for i, ch in enumerate(word):
            self.bits([r.replace("1", "#").replace("0", ".") for r in FONT[ch].split()], a - w / 2 + i * 6 * px, y, px, mat, deep, name)

    def picture(self, rows, y, px, a=0.0, mat="hollow"):
        self.bits(rows, a - len(rows[0]) * px / 2, y, px, mat)


def slab(x, z, face, y0, w, h, deep=0.2, mat="oldstone"):
    """an old stone standing: its foot, its body, the corners gone; its face
    (looking `face`) is at (x, z)"""
    f = Face(x, z, face)
    f.box(mat, -w / 2, w / 2, y0, y0 + h - 0.12, 0, -deep)
    f.box(mat, -w / 2 + 0.05, w / 2 - 0.16, y0 + h - 0.12, y0 + h - 0.05, 0, -deep)
    f.box(mat, -w / 2 + 0.11, w / 2 - 0.3, y0 + h - 0.05, y0 + h, -0.02, -deep)
    f.box("trim", -w / 2 - 0.07, w / 2 + 0.05, y0 - 0.02, y0 + 0.1, 0.05, -deep - 0.05)
    return f


def plaque(x, z, face, y0, y1, w, out_=0.035):
    """an old stone let into a wall, a finger proud of it"""
    f = Face(x, z, face)
    f.box("oldstone", -w / 2, w / 2, y0, y1, 0, out_)
    f.box("hollow", -w / 2 - 0.012, w / 2 + 0.012, y0 - 0.012, y1 + 0.012, 0, 0.008)
    d = {"n": (0, out_), "s": (0, -out_), "e": (out_, 0), "w": (-out_, 0)}[face]
    return Face(x + d[0], z + d[1], face)


# ---------------------------------------------------------------- the word stones
WAVES = [".#...#...#...", "#.#.#.#.#.#.#", "...#...#...#.", ".............", ".#...#...#...", "#.#.#.#.#.#.#", "...#...#...#."]
HOUSE_ = [".....#.....", "....###....", "...#####...", "..#######..", ".#########.", "###########", ".#...#...#.", ".#...#...#.", ".#.#####.#.", ".#.#...#.#.", ".#.#...#.#."]
SLEEP = ["............#", "............#", ".##.........#", "####..#####.#", "#############", "#############", "#...........#"]
HIGH = ["....#....", "...###...", "..#####..", ".#######.", "....#....", "....#....", "....#....", "....#....", "....#....", "....#....", "#########"]
RING = ["...#####...", "..#.....#..", ".#.......#.", "#.........#", "#.........#", "#....#....#", "#.........#", "#.........#", ".#.......#.", "..#.....#..", "...#####..."]
ARCH = ["###############", "###############", "....#######....", "..##.......##..", ".##.........##.", ".#...........#.", "##...........##", "#.............#"]
FOOT = [".#.#.....", "##.##....", "###.#....", "####.....", "####.....", ".###.....", ".###.....", ".##......", ".###.....", ".###.....", "..#......"]
DROWN = [".....#.....", "....###....", "...#####...", "#.#.#.#.#.#", ".#.#.#.#.#.", ".#...#...#.", ".#.#####.#.", ".#.#...#.#."]

# URA, water: on the foot of the fountain in Hall Square, facing the Hall
f = Face(0, 213.4, "n")
f.box("oldstone", -0.8, 0.8, 0.36, 0.89, 0, 0.03)
f = Face(0, 213.43, "n")
f.picture(WAVES, 0.83, 0.026, -0.42)
f.text("URA", 0.8, 0.034, a=0.3)

# DEKI, house: in the Hall, over the benches where people wait
f = plaque(7.32, 233.0, "e", 1.12, 1.86, 0.92)
f.picture(HOUSE_, 1.8, 0.03)
f.text("DEKI", 1.38, 0.028)

# LOBA, sleep: in the healer's front, past the last window
f = plaque(20.26, 162.5, "n", 1.12, 1.78, 0.92)
f.picture(SLEEP, 1.72, 0.036)
f.text("LOBA", 1.38, 0.028)

# GOI, high: on the outfitter's front, beside the town's yard
f = plaque(24.42, 196.2, "s", 1.08, 1.88, 0.6)
f.picture(HIGH, 1.83, 0.034)
f.text("GOI", 1.34, 0.028)

# BIROL, round: an old millstone against the smithy's pier
f = Face(35.2, 196.1, "s")
R_ = 0.52
n = 13
for i in range(n):
    y0, y1 = 0.17 + 2 * R_ * i / n, 0.17 + 2 * R_ * (i + 1) / n
    h = abs((y0 + y1) / 2 - 0.17 - R_) / R_
    w = R_ * math.sqrt(max(0.0, 1 - h * h))
    f.box("oldstone", -w, w, y0, y1, 0, 0.14)
f = Face(35.2, 195.96, "s")
f.picture(RING, 1.16, 0.028, 0)
f.text("BIROL", 0.76, 0.026)

# ZUBI, bridge: in the buyer's front wall, by the last window
f = plaque(-16.5, 221.2, "e", 1.12, 1.68, 0.78, 0.09)
f.picture(ARCH, 1.62, 0.032)
f.text("ZUBI", 1.34, 0.026)

# BIE, road: a waystone at the square's corner, a foot worn bright in it
f = slab(-14.1, 209.4, "e", 0.16, 0.66, 1.45, 0.24)
f.picture(FOOT, 1.36, 0.044)
f.text("BIE", 0.8, 0.036)
f.box("trim", -0.24, 0.24, 0.84, 1.4, 0, 0.004)

# ONT, sunk: the flood stone on the Tower's side: three heights of water, and
# under the lowest a house
f = slab(24.6, 163.6, "n", 0.05, 0.86, 1.75, 0.24)
for y in (1.62, 1.5, 1.3):
    f.box("hollow", -0.36, 0.3, y, y + 0.014, 0, 0.006)
f.picture(DROWN, 1.2, 0.034)
f.text("ONT", 0.82, 0.036)

# ---------------------------------------------------------------- the names
f = plaque(-16.5, 199.5, "e", 1.16, 1.74, 0.86)  # the inn's, by its door
f.text("LOBA", 1.69, 0.032)
f.text("DEKI", 1.42, 0.032)
f = slab(5.85, 186.35, "n", 0.18, 1.44, 1.35)
f.text("ZUBIGOI", 1.24, 0.03)
f = slab(12.4, 184.75, "n", 0.18, 1.6, 1.3)
f.text("URABIROL", 1.2, 0.03)
f = Face(8.0, 128.4, "w")  # on the Tower's gate pier, over the candles, by the way in
f.box("oldstone", -0.56, 0.56, 1.22, 1.72, 0, 0.03)
f = Face(7.97, 128.4, "w")
f.text("GOIBIE", 1.58, 0.028)
f.box("hollow", -0.45, 0.45, 1.3, 1.31, 0, 0.006)

# ---------------------------------------------------------------- the crew's chalk
HOOK = ["..##.", ".#..#", "....#", "....#", "....#", "....#", ".#..#", "..##.", ".....", "#.#.#", "#.#.#", "#.#.#"]
LADDER = ["#...#", "#####", "#...#", "#####", "#...#", "#####", "#...#", "#####", "#...#", ".....", ".###.", "..#.."]
f = Face(-34.1, 185.3, "e")  # on the dark of the pier, over its foot
f.bits(HOOK, -1.1, 1.78, 0.028, "limewash", 0.004)
f.text("ROLURABI", 1.7, 0.026, "limewash", 0.0, 0.004)
f.bits(LADDER, 0.86, 1.78, 0.028, "limewash", 0.004)
# at the ladder's head, on the kerb: the same mark
LX = 40.25
for (x0, z0, x1, z1) in ((LX - 0.75, 184.1, LX - 0.71, 184.5), (LX - 0.65, 184.1, LX - 0.61, 184.5), (LX - 0.55, 184.1, LX - 0.51, 184.5)):
    box("limewash", x0, 0.18, z0, x1, 0.185, z1)
# at its foot, on the canal's bed against the quay: oilcloth, a cord, a stone on it
LAMPS = []
BX, BZ, BED = 39.0, 182.35, -4.2
box("leather", BX - 0.45, BED, BZ - 0.3, BX + 0.45, BED + 0.02, BZ + 0.3)
box("leather", BX + 0.2, BED, BZ - 0.26, BX + 0.62, BED + 0.24, BZ + 0.2)
box("linen", BX + 0.4, BED - 0.0, BZ - 0.27, BX + 0.43, BED + 0.25, BZ + 0.21)
box("linen", BX + 0.19, BED, BZ - 0.05, BX + 0.63, BED + 0.25, BZ - 0.02)
box("oldstone", BX - 0.5, BED, BZ + 0.22, BX - 0.2, BED + 0.16, BZ + 0.5)
box("linen", BX + 0.41, BED + 0.25, BZ + 0.18, BX + 0.425, -1.5, BZ + 0.195)  # (the cord it was let down on)
box("iron", BX + 0.38, -1.52, BZ + 0.17, BX + 0.46, -1.48, 183.0)
LAMPS.append((BX - 0.85, BED, BZ + 0.1))  # (a light left for him)

# ================================================================ Ontobie, the sunk road
RISE, TREAD = 4.38 / 25, 0.28
X0, X1 = -16.88, -15.38  # the passage
LOW, TOP = -4.2, -2.1  # its floor and its ceiling
Z0, Z1 = 184.6, 185.9  # the quay's stair, along x
TX = -6.2  # its top
DARK = -2.62  # the line in every wall: the old world, a finger of soot
WALL = "stone"


def steps(x, z0, z1, y, dx, n, rise, foot, mat="trim", along="x"):
    """n steps down (dx: the way they go) from a top at y, solid to `foot`"""
    for k in range(n):
        a, b = x + dx * k * TREAD, x + dx * (k + 1) * TREAD
        top = y - (k + 1) * rise
        if top <= foot + 1e-6:
            break
        if along == "x":
            box(mat, a, foot, z0, b, top, z1)
            box("hollow", a, top - 0.012, z0, a + dx * 0.02, top + 0.0, z1)
        else:
            box(mat, z0, foot, a, z1, top, b)
    return x + dx * n * TREAD


def lining(x0, z0, x1, z1, y0, y1, line=True):
    """a wall's face, coursed, with the black line in it"""
    if line and y0 < DARK < y1 - 0.05:
        box(WALL, x0, y0, z0, x1, DARK - 0.012, z1)
        box("dark", x0, DARK - 0.012, z0, x1, DARK + 0.012, z1)
        box(WALL, x0, DARK + 0.012, z0, x1, y1, z1)
    else:
        box(WALL, x0, y0, z0, x1, y1, z1)


def stone_door(name, x, z, along, w, y, h, hinge, swing, face, inner):
    """a slab for a door, the road's name cut across it at the height of a
    hand, two hollows worn under the two words of it"""
    n_ = f"door-words-{name}"
    was, HOUSE["name"] = HOUSE["name"], n_
    first = len(out)
    t = 0.07
    if along == "x":
        box("oldstone", x + 0.012, y + 0.012, z - t, x + w - 0.012, y + h - 0.012, z + t)
        mid = (x + w / 2, z + (t if face == "n" else -t))
    else:
        box("oldstone", x - t, y + 0.012, z + 0.012, x + t, y + h - 0.012, z + w - 0.012)
        mid = (x + (t if face == "e" else -t), z + w / 2)
    d = Face(*mid, face)
    d.text("ONTOBIE", y + 1.5, 0.0245)
    for a in (-0.3, 0.33):
        d.bits(["..###..", ".#####.", "#######", "#######", ".#####.", "..###.."], a - 0.07, y + 1.24, 0.02, "trim", 0.004)
    HOUSE["name"] = was
    parts = []
    for i in range(first, len(out)):  # each its own part of the slab
        p = out[i].split()
        p[1] = f"{n_}-{i - first}"
        parts.append(p[1])
        out[i] = " ".join(p)
    if along == "x":
        px, pz, a = x + (0 if hinge == "lo" else w), z, -swing if hinge == "lo" else swing
    else:
        px, pz, a = x, z + (0 if hinge == "lo" else w), swing if hinge == "lo" else -swing
    doors.append(f"mech {n_} hinge {','.join(parts)} {mm(px)} {mm(y)} {mm(pz)} y 0 {round(a * 1620)} 0 - 0")
    doors.append(f"use {n_} door {n_}")


def lamp(x, y, z, lit=True):
    """an oil lamp in the wall's foot: clay, a flame"""
    box("clay", x - 0.07, y, z - 0.07, x + 0.07, y + 0.05, z + 0.07)
    box("lamp", x - 0.018, y + 0.05, z - 0.018, x + 0.018, y + 0.085, z + 0.018)
    wick(x, y + 0.1, z)
    if lit:
        light(x, y + 0.35, z, 1)


for at in LAMPS:
    lamp(*at)

# ---- the quay's stair: fourteen steps down in the open to the door
N1 = 14
L1 = TX - N1 * TREAD  # the landing's east edge (x falls going down)
YL = 0.18 - N1 * RISE  # its floor
DX = -11.12  # the door's plane
for x0, z0, z1 in ((X1, Z0 - 0.1, Z0), (X0, Z1, Z1 + 0.1)):  # (the south wall stops at the passage's mouth)
    box(WALL, x0, LOW, z0, TX, 0.18, z1)
box(WALL, X0, TOP + 0.25, Z0 - 0.1, X1, 0.0, Z0)
steps(TX, Z0, Z1, 0.18, -1, N1 - 1, RISE, YL)
box("trim", DX - 1.2, LOW, Z0, L1 + TREAD, YL, Z1)
# its low wall above the street, open at the east, moss on it
box(WALL, DX - 0.2, 0.18, Z0 - 0.3, TX - 0.05, 0.98, Z0 - 0.02)
box(WALL, DX - 0.2, 0.18, Z1 + 0.02, TX - 0.05, 0.98, Z1 + 0.3)
box(WALL, DX - 0.2, 0.18, Z0 - 0.02, DX + 0.1, 0.98, Z1 + 0.02)
for z0, z1 in ((Z0 - 0.34, Z0 + 0.02), (Z1 - 0.02, Z1 + 0.34)):
    box("trim", DX - 0.24, 0.98, z0, TX - 0.01, 1.06, z1)
box("trim", DX - 0.24, 0.98, Z0 + 0.02, DX + 0.14, 1.06, Z1 - 0.02)
# the jambs and the ceiling behind
DW = 1.12
D0 = (Z0 + Z1) / 2 - DW / 2
box("oldstone", DX - 0.12, YL, Z0, DX + 0.12, -0.02, D0)
box("oldstone", DX - 0.12, YL, D0 + DW, DX + 0.12, -0.02, Z1)
box("oldstone", DX - 0.12, YL + 2.15, D0, DX + 0.12, 0.0, D0 + DW)
stone_door("quay", DX, D0, "z", DW, YL, 2.15, "lo", -1, "e", None)
box(WALL, X0, -0.12, Z0, DX - 0.12, 0.0, Z1)
# eleven more, inside
x = steps(DX - 1.2, Z0, Z1, YL, -1, 11, RISE, LOW)
box(WALL, X0 - 0.1, LOW, Z0 - 0.1, X0, 0.0, Z1 + 0.1)
lamp(X0 + 0.14, LOW, Z1 - 0.14)

# ---- under the quay's wall and the canal: walls, a roof, the bed for a floor
for a, b in ((X0 - 0.25, X0), (X1, X1 + 0.25)):
    lining(a, 167.0, b, Z0 - 0.1, LOW, TOP)
box(WALL, X0, TOP, 183.0, X1, TOP + 0.25, Z0)  # (under the kerb)
z = 167.0
while z < 183 - 0.01:  # roof slabs, a joint between them
    e = min(183.0, z + 1.6)
    box("stone", X0 - 0.25, TOP, z, X1 + 0.25, TOP + 0.25, e - 0.015)
    box("dark", X0, TOP + 0.05, e - 0.015, X1, TOP + 0.2, e)
    z = e
box("flags", X0, LOW, 161.6, X1, LOW + 0.02, Z1)
for zz in (171.2, 176.4, 180.9):  # what comes through the joints
    box("water", X0 + 0.2, LOW + 0.02, zz - 0.45, X1 - 0.3, LOW + 0.028, zz + 0.5)
lamp(X1 - 0.14, LOW + 0.02, 175.0)

# ---- under the Tower's quay, then four steps up into the room
for a, b in ((X0 - 0.1, X0), (X1, X1 + 0.1)):
    lining(a, 161.0, b, 167.0, LOW, TOP)
SC, SZ = -1.1, 163.2  # (higher over the steps)
box(WALL, X0, TOP, SZ, X1, TOP + 0.1, 167.0)
box(WALL, X0, TOP + 0.1, SZ, X1, SC, SZ + 0.1)
box(WALL, X0 - 0.1, SC, 161.0, X1 + 0.1, SC + 0.1, SZ + 0.1)
for a, b in ((X0 - 0.1, X0), (X1, X1 + 0.1)):
    box(WALL, a, TOP, 161.0, b, SC, SZ + 0.1)
FL = LOW + 4 * RISE  # the room's floor
steps(161.0 - 0.0, X0, X1, FL + RISE, 1, 4, RISE, LOW, along="z")
RX0, RX1, RZ0, RZ1, RT = -21.4, -14.2, 153.4, 161.0, -0.75
box("flags", RX0, LOW, RZ0, RX1, FL - 0.0, RZ1 - 2.4)
box("flags", RX0, LOW, RZ1 - 2.4, -20.2, FL, RZ1)
box("flags", -17.6, LOW, RZ1 - 2.4, RX1, FL, RZ1)
# the way on: a stair going down in the floor by the north wall, behind bars
PX0, PX1, PZ0, PZ1 = -20.2, -17.6, RZ1 - 2.4, RZ1
box("flags", PX0, LOW, PZ0, PX1, FL, PZ0 + 0.35)
box("flags", PX0, LOW, PZ1 - 0.35, PX1, FL, PZ1)
box("dark", PX0, LOW, PZ0 + 0.35, PX1, LOW + 0.01, PZ1 - 0.35)
for k in range(3):
    box("oldstone", PX1 - k * TREAD, LOW, PZ0 + 0.35, PX1 - (k + 1) * TREAD, FL - (k + 1) * RISE, PZ1 - 0.35)
for k in range(9):
    a = PX0 + 0.14 + k * (PX1 - PX0 - 0.28) / 8
    box("iron", a - 0.018, FL - 0.03, PZ0 + 0.3, a + 0.018, FL + 0.006, PZ1 - 0.3)
for b_ in (PZ0 + 0.75, PZ1 - 0.75):
    box("iron", PX0, FL - 0.045, b_ - 0.022, PX1, FL + 0.0, b_ + 0.022)
box("iron", PX0 + 1.1, FL + 0.006, PZ0 + 0.26, PX0 + 1.32, FL + 0.09, PZ0 + 0.42)  # (a lock, new)
# the room's walls and vault
lining(RX0 - 0.1, RZ0, RX0, RZ1, LOW, RT)
lining(RX1, RZ0, RX1 + 0.1, RZ1, LOW, RT)
lining(RX0 - 0.1, RZ1, X0, RZ1 + 0.1, LOW, RT)
lining(X1, RZ1, RX1 + 0.1, RZ1 + 0.1, LOW, RT)
box(WALL, X0, SC, RZ1, X1, RT, RZ1 + 0.1)
EX0, EX1 = -16.75, -15.5  # the way out, south
lining(RX0 - 0.1, RZ0 - 0.1, EX0, RZ0, LOW, RT)
lining(EX1, RZ0 - 0.1, RX1 + 0.1, RZ0, LOW, RT)
box(WALL, EX0, FL + 2.3, RZ0 - 0.1, EX1, RT, RZ0)
box(WALL, RX0 - 0.1, RT, RZ0 - 0.1, RX1 + 0.1, RT + 0.1, RZ1 + 0.1)
for zz in (155.2, 157.2, 159.2):  # ribs
    box("trim", RX0, RT - 0.16, zz - 0.14, RX1, RT, zz + 0.14)
    for xx, s in ((RX0, 1), (RX1, -1)):
        box("trim", xx, FL, zz - 0.14, xx + s * 0.12, RT - 0.16, zz + 0.14)

# the carving, across the west wall between the ribs: the ground a line, the
# Tower standing on it and the same Tower hanging from it
f = Face(RX0, 157.2, "e")
MY = FL + 1.36  # the ground's line
f = Face(RX0 + 0.12, 157.2, "e")
f.box("oldstone", -1.86, 1.86, FL + 0.12, RT - 0.2, -0.12, 0)
f.box("hollow", -1.8, 1.8, MY - 0.012, MY + 0.012, 0, 0.006)
tiers = [(0.62, 0.10), (0.5, 0.14), (0.4, 0.18), (0.3, 0.22), (0.2, 0.2)]
for s in (1, -1):
    y = MY + s * 0.03
    for hw, h in tiers:
        f.box("hollow", -hw, hw, y, y + s * h, 0, 0.008)
        for k in range(int(hw / 0.1)):  # its windows
            for sx in (-1, 1):
                f.box("oldstone", sx * (0.05 + k * 0.1) - 0.012, sx * (0.05 + k * 0.1) + 0.012, y + s * h * 0.3, y + s * h * 0.75, 0.008, 0.012)
        y += s * (h + 0.012)
f.text("GOIBIE", MY + 0.42, 0.026, a=-1.24)
for j, row in enumerate(["ONTOBIE"]):  # upside down: read by standing on the other side of the ground
    w = (len(row) * 6 - 1) * 0.026
    for i, ch in enumerate(row):
        g = [r.replace("1", "#").replace("0", ".")[::-1] for r in FONT[ch].split()][::-1]
        f.bits(g, 1.24 + w / 2 - (i + 1) * 6 * 0.026 + 0.026, MY - 0.42 + 7 * 0.026, 0.026)
for k in range(9):  # people, going up the one and down the other, hand in hand
    a = 0.72 + k * 0.115
    for s in (1, -1):
        y = MY + s * 0.02
        q = s * a
        f.box("hollow", q - 0.018, q + 0.018, y, y + s * 0.1, 0, 0.006)
        f.box("hollow", q - 0.012, q + 0.012, y + s * 0.105, y + s * 0.13, 0, 0.006)
lamp(RX0 + 0.35, FL, 155.35)
lamp(RX1 - 0.35, FL, 159.9)
# what someone left: a blanket, a cup, a coil of rope
box("wine", RX1 - 0.95, FL, 154.0, RX1 - 0.2, FL + 0.07, 155.6)
box("linen", RX1 - 0.9, FL + 0.07, 155.2, RX1 - 0.3, FL + 0.13, 155.55)
mug(RX1 - 1.15, FL, 155.4, "pewter")
for k in range(4):
    box("straw", RX1 - 0.75, FL + k * 0.04, 156.3, RX1 - 0.25, FL + 0.032 + k * 0.04, 156.36)
    box("straw", RX1 - 0.75, FL + k * 0.04, 156.72, RX1 - 0.25, FL + 0.032 + k * 0.04, 156.78)
    box("straw", RX1 - 0.75, FL + k * 0.04, 156.36, RX1 - 0.69, FL + 0.032 + k * 0.04, 156.72)
    box("straw", RX1 - 0.31, FL + k * 0.04, 156.36, RX1 - 0.25, FL + 0.032 + k * 0.04, 156.72)

# ---- out: the second door, and twenty steps up into the yard
SZ0, SZ1 = 149.7, 151.0  # the stair, along x
for a, b in ((EX0 - 0.1, EX0), (EX1, EX1 + 0.1)):
    lining(a, SZ1, b, RZ0 - 0.1, FL, FL + 2.3, False)
box(WALL, EX0 - 0.1, FL + 2.3, SZ1, EX1 + 0.1, FL + 2.4, RZ0 - 0.1)
box("flags", EX0, FL - 0.1, SZ0, EX1, FL, RZ0)
W2 = 1.1
E0 = (EX0 + EX1) / 2 - W2 / 2
DZ = 151.5
box("oldstone", EX0, FL, DZ - 0.12, E0, FL + 2.3, DZ + 0.12)
box("oldstone", E0 + W2, FL, DZ - 0.12, EX1, FL + 2.3, DZ + 0.12)
box("oldstone", E0, FL + 2.15, DZ - 0.12, E0 + W2, FL + 2.3, DZ + 0.12)
stone_door("yard", E0, DZ, "x", W2, FL, 2.15, "lo", 1, "s", None)
GY = 0.0
N2 = 20
R2 = (GY - FL) / N2
UX = EX0 - 0.0  # the foot of the stair; it climbs west
EXT = UX - N2 * TREAD
for k in range(N2 - 1):
    a, b = UX - k * TREAD, UX - (k + 1) * TREAD
    box("trim", b, FL, SZ0, a, FL + (k + 1) * R2, SZ1)
box("trim", EXT, FL, SZ0, UX - (N2 - 1) * TREAD, GY, SZ1)
box(WALL, EXT, LOW, SZ0 - 0.1, EX1 + 0.1, GY, SZ0)
box(WALL, EXT, LOW, SZ1, EX0, GY, SZ1 + 0.1)
box(WALL, EX1, FL, SZ0, EX1 + 0.1, GY, SZ1)
# covered as far as a head goes under, a low wall round the rest
CX = UX - 3 * TREAD
box(WALL, CX, -0.16, SZ0, EX1 + 0.1, 0.0, SZ1)
box("setts", CX, 0.0, SZ0 - 0.1, EX1 + 0.1, 0.03, SZ1 + 0.1)
for z0, z1 in ((SZ0 - 0.32, SZ0 - 0.02), (SZ1 + 0.02, SZ1 + 0.32)):
    box(WALL, EXT + 0.05, 0.0, z0, CX + 0.3, 0.82, z1)
    box("trim", EXT + 0.01, 0.82, z0 - 0.03, CX + 0.34, 0.9, z1 + 0.03)
box(WALL, CX, 0.0, SZ0 - 0.02, CX + 0.3, 0.82, SZ1 + 0.02)
box("trim", CX - 0.03, 0.82, SZ0 + 0.01, CX + 0.34, 0.9, SZ1 - 0.01)

print("""# The old words of the town, a crew's chalk, and the sunk road under the
# canal: written by tools/tower-words.py. Don't edit by hand: run it again.""")
print(f"dry {mm(RX0 - 0.1)} {mm(LOW)} {mm(151.1)} {mm(DX)} {mm(-0.1)} {mm(Z1 + 0.1)}")
finish()
print("quay door", (DX, YL, D0 + DW / 2), "room floor", FL, "yard door", (E0 + W2 / 2, FL, DZ), "yard top", EXT, file=sys.stderr)
