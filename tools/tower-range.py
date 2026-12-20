#!/usr/bin/env python3
"""The gun range in the Old Garrison: the range's lane set into the Tower
town's west quarter (game/models/tower-range.txt, appended to the tower's
plan).

Ed, 2026-12-19/20: the gun range goes into the Tower's world, its own spot
on the town's map: the firing butts of the Old Garrison, the west quarter
(the town-map diorama's drill yard, 300 m west of the Tower). Here:

  the range itself, box for box as game/models/range.txt has it, turned so
    its near end (yours, the plan's -z) faces east, toward the Tower and
    the town, and its far end (the opponent's) west; its middle at
    (-300, 0) m; the near end's outer wall has a 4 m gate in it, the way
    in from the town
  the garrison round it: long barrack blocks along its north and south
    sides and the butts' wall behind its west end, the east side open on
    a forecourt to the street
  tools/tower-city.mjs carves the town's houses out of the yard (x -360
    to -224 m, z -56 to 56 m), down to the street

  anchors: range-gate (the gate in the near end's wall, the way in),
    range-middle

Run: python3 tools/tower-range.py > game/models/tower-range.txt
"""

import os
import sys

M = 1000
CX, CZ = -300 * M, 0          # the range's middle in the town
YARD = (-360 * M, -56 * M, -224 * M, 56 * M)  # the carve, tools/tower-city.mjs
GATE = 2000                   # the near end's gate: half its width

# range.txt's materials to the tower's
MAT = {"wall": "stone", "floor": "earth", "iron": "iron", "timber": "timber", "sand": "earth"}

out = []
count = 0


def box(name, mat, x0, y0, z0, x1, y1, z1, bx=1500, by=1000, bz=1500, cut=0):
    global count
    x0, x1 = sorted((int(x0), int(x1)))
    y0, y1 = sorted((int(y0), int(y1)))
    z0, z1 = sorted((int(z0), int(z1)))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {min(bx, x1 - x0)} {min(by, y1 - y0)} {min(bz, z1 - z0)} 0 {cut}")
    count += 1


def turn(x, z):
    """the range plan's (x, z) in the town: its -z (yours) to the east"""
    return CX - z, CZ + x


def anchor(name, x, y, z, yaw=0):
    out.append(f"anchor {name} {int(x)} {int(y)} {int(z)} {int(yaw)}")


out.append("# The gun range in the Old Garrison (written by tools/tower-range.py; see")
out.append("# its doc): the range's lane in the town's west quarter, its near end east.")

# ---- the range, turned ----
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "..", "game", "models", "range.txt")) as f:
    for line in f:
        p = line.split()
        if not p or p[0] != "box":
            continue
        name, mat = p[1], p[2]
        x0, y0, z0, x1, y1, z1, bx, by, bz = (int(v) for v in p[3:12])
        y0 = max(y0, -300)  # (the town's street is solid below)
        pieces = [(x0, x1)]
        if name == "outer-s":  # the near end's gate, the way in from the town
            pieces = [(x0, -GATE), (GATE, x1)]
        for k, (a, b) in enumerate(pieces):
            X0, Z0 = turn(a, z0)
            X1, Z1 = turn(b, z1)
            box(f"range-{name}{'-' + str(k) if len(pieces) > 1 else ''}", MAT.get(mat, "stone"), X0, y0, Z0, X1, y1, Z1, bx=bz, by=by, bz=bx)

# the lane's floor: the range's beaten earth over the street
box("range-floor", "earth", CX - 44 * M, -300, CZ - 20 * M, CX + 44 * M, 0, CZ + 20 * M, bx=4000, by=300, bz=4000)

# ---- the garrison round it ----
x0, z0, x1, z1 = YARD
for (nm, zz0, zz1) in [("s", z0, z0 + 14 * M), ("n", z1 - 14 * M, z1)]:
    bx0, bx1 = x0, CX + 40 * M
    box(f"garrison-barracks-{nm}", "bands", bx0, 0, zz0, bx1, 11000, zz1, bx=4000, by=1000, bz=4000)
    box(f"garrison-barracks-{nm}-cornice", "trim", bx0 - 300, 11000, zz0 - 300, bx1 + 300, 12200, zz1 + 300, bx=4000, by=1200, bz=4000)
    box(f"garrison-barracks-{nm}-roof", "roof", bx0, 12200, zz0 + 2000, bx1, 14500, zz1 - 2000, bx=4000, by=1100, bz=2000)
    # doors and a row of windows on the yard's side
    face = zz1 if nm == "s" else zz0
    d = 1 if nm == "s" else -1
    for i in range(9):
        x = bx0 + 8 * M + i * 9 * M
        box(f"garrison-door-{nm}-{i}", "timber", x - 800, 0, face - 60 * d, x + 800, 2600, face + 60 * d, bx=800, by=1300, bz=120)
        box(f"garrison-window-{nm}-{i}", "dark", x - 600, 6000, face - 60 * d, x + 600, 8000, face + 60 * d, bx=600, by=1000, bz=120)
# the butts' wall behind the far end, an earth bank against it
box("garrison-butts-wall", "brick", x0, 0, z0 + 14 * M, x0 + 6 * M, 9000, z1 - 14 * M, bx=3000, by=1000, bz=4000)
box("garrison-butts-bank", "earth", x0 + 6 * M, 0, z0 + 14 * M, x0 + 12 * M, 4500, z1 - 14 * M, bx=3000, by=1000, bz=4000)
# a lamp post either side of the gate, on the forecourt
for s in (-1, 1):
    x, z = CX + 47 * M, CZ + s * 5 * M
    box(f"garrison-post-{s + 1}", "iron", x - 150, 0, z - 150, x + 150, 3400, z + 150, bx=300, by=1000, bz=300)
    box(f"garrison-lantern-{s + 1}", "lamp", x - 300, 3400, z - 300, x + 300, 4000, z + 300, bx=600, by=600, bz=600)
    anchor(f"lamp-range-{s + 1}", x, 3700, z)

# ---- the marks ----
anchor("range-middle", CX, 0, CZ)
anchor("range-gate", CX + 44 * M, 0, CZ, 1571)

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
