#!/usr/bin/env python3
"""The Shooting Gallery: the crews' night gun yard in the Rag Warren, the
Tower town's south-west quarter (game/models/tower-gallery.txt, appended to
the tower's plan).

Ed, 2026-12-20: the gun range is not a range. The sanctioned fights are the
guild's, in the Pit by day; guns mean death, so the gun duels are the
Scavenger crews' business: a decrepit corner of the town, open only at
night, where seedy people hand duelists guns to fight to the death. It sits
in the Rag Warren, by the crews' den and the salvage market (the town-map
diorama's south-west), a gutted block west of the Pit. Here:

  the duelling lane, box for box as game/models/range.txt has it (the gun
    range's own lane, fought in here as the Pit's ring is), turned so
    its near end (yours, the plan's -z) faces east, toward the Pit, and its
    far end west; its middle at (-190, -250) m; its near end's outer wall
    has a 4 m gate in it; a crewman bars the way by day
  round it: the burnt-out block, charred walls standing to broken heights,
    rubble heaps, a fallen hall behind the far end, braziers either side of
    the gate and a crude timber gatehouse over it
  tools/tower-city.mjs carves the town's houses out of the yard (x -250 to
    -114 m, z -306 to -194 m), down to the street

  anchors: gallery-gate (in the gatehouse), gallery-middle, gallery-yours and
    gallery-theirs (the duellists' marks), gallery-gun-<gun> (where you stand
    to take one off the crews' table), keeper-gallery(-guard) (the town's
    folk: the crews' boss at the table, a guard at the gate)

Run: python3 tools/tower-gallery.py > game/models/tower-gallery.txt
"""

import math
import os
import sys

M = 1000
CX, CZ = -190 * M, -250 * M   # the lane's middle in the town
YARD = (-250 * M, -306 * M, -114 * M, -194 * M)  # the carve, tools/tower-city.mjs
GATE = 2000                   # the near end's gate: half its width
HOUSE = (-167 * M, -231 * M, -143 * M, -204 * M)  # the crews' house and its yard (tools/tower-gallery-house.py): kept clear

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
    """the lane plan's (x, z) in the town: its -z (yours) to the east"""
    return CX - z, CZ + x


def anchor(name, x, y, z, yaw=0):
    out.append(f"anchor {name} {int(x)} {int(y)} {int(z)} {int(yaw)}")


out.append("# The Shooting Gallery (written by tools/tower-gallery.py; see its doc):")
out.append("# the crews' night gun yard in the Rag Warren, its near end east.")

# ---- the lane, turned ----
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "..", "game", "models", "range.txt")) as f:
    for line in f:
        p = line.split()
        if p and p[0] == "anchor" and p[1].startswith("lamp-"):  # (its torches burn after dark, as the range's do)
            x, y, z, yaw = (int(v) for v in p[2:6])
            anchor(p[1].replace("lamp-", "lamp-gallery-"), *[v for v in (turn(x, z)[0], y, turn(x, z)[1])], yaw - 1571)
        if not p or p[0] != "box":
            continue
        name, mat = p[1], p[2]
        x0, y0, z0, x1, y1, z1, bx, by, bz = (int(v) for v in p[3:12])
        y0 = max(y0, -300)  # (the town's street is solid below)
        pieces = [(x0, x1)]
        if name == "outer-s":  # the near end's gate, the way in from the town
            pieces = [(x0, -GATE), (GATE, x1)]
        if name == "outer-e":  # the crews' house's door into the corridor (tools/tower-gallery-house.py)
            for a, b, c, d in ((z0, -40500, y0, y1), (-39300, z1, y0, y1), (-40500, -39300, 2350, y1)):
                X0, Z0 = turn(x0, a)
                X1, Z1 = turn(x1, b)
                box(f"gallery-{name}", MAT.get(mat, "stone"), X0, c, Z0, X1, d, Z1, bx=bz, by=by, bz=bx)
            continue
        for k, (a, b) in enumerate(pieces):
            X0, Z0 = turn(a, z0)
            X1, Z1 = turn(b, z1)
            box(f"gallery-{name}{'-' + str(k) if len(pieces) > 1 else ''}", MAT.get(mat, "stone"), X0, y0, Z0, X1, y1, Z1, bx=bz, by=by, bz=bx)

# the lane's floor: beaten earth over the street
box("gallery-floor", "earth", CX - 44 * M, -300, CZ - 20 * M, CX + 44 * M, 0, CZ + 20 * M, bx=4000, by=300, bz=4000)

# ---- the burnt-out block round it ----
def h(*a):
    """a steady hash in [0, 1)"""
    v = 0
    for x in a:
        v = (v * 1103515245 + int(x) * 2654435761 + 12345) & 0xFFFFFFFF
    v ^= v >> 13
    return ((v * 2246822519) & 0xFFFFFFFF) / 2**32


x0, z0, x1, z1 = YARD
# the block's outer walls, in 6 m bays standing to broken heights, a few
# fallen to the stump; the east side (the street's) only either side of the gatehouse
def wall_run(nm, ax, az, bx, bz, thick=900):
    n = int(round(math.hypot(bx - ax, bz - az) / 6000))
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        u0, v0 = ax + (bx - ax) * t0, az + (bz - az) * t0
        u1, v1 = ax + (bx - ax) * t1, az + (bz - az) * t1
        if nm == "en" and v1 > HOUSE[1] and v0 < HOUSE[3] - 9 * M:
            continue  # (the house's own front stands there)
        r = h(len(nm), i)
        top = 1200 if r < 0.15 else 3500 + int(r * 7000)
        mat = "dark" if h(i, 7, len(nm)) < 0.45 else "brick"
        if az == bz:
            box(f"gallery-ruin-{nm}-{i}", mat, u0, 0, v0 - thick / 2, u1, top, v0 + thick / 2, bx=2000, by=1000, bz=thick)
        else:
            box(f"gallery-ruin-{nm}-{i}", mat, u0 - thick / 2, 0, v0, u0 + thick / 2, top, v1, bx=thick, by=1000, bz=2000)


wall_run("s", x0, z0 + 450, x1 - 6000, z0 + 450)
wall_run("n", x0, z1 - 450, x1 - 6000, z1 - 450)
wall_run("w", x0 + 450, z0, x0 + 450, z1)
GH = CX + 46 * M  # the gatehouse's line, 2 m out from the lane's near wall
wall_run("es", GH, z0, GH, CZ - 6 * M)
wall_run("en", GH, CZ + 6 * M, GH, z1)
# the gatehouse: two timber towers either side of the gate, a beam over it
for s in (-1, 1):
    zc = CZ + s * 4500
    box(f"gallery-gatehouse-{s + 1}", "timber", GH - 1500, 0, zc - 1500, GH + 1500, 6500, zc + 1500, bx=1500, by=1000, bz=1500)
    box(f"gallery-gatehouse-{s + 1}-roof", "roof", GH - 1900, 6500, zc - 1900, GH + 1900, 7100, zc + 1900, bx=1900, by=600, bz=1900)
box("gallery-gatehouse-beam", "timber", GH - 400, 5200, CZ - 3000, GH + 400, 6000, CZ + 3000, bx=800, by=800, bz=2000)
# the passage between the gatehouse and the lane's gate, walled
for s in (-1, 1):
    box(f"gallery-passage-{s + 1}", "dark", CX + 44 * M, 0, CZ + s * 3000 - 450, GH - 1500, 4000, CZ + s * 3000 + 450, bx=1000, by=1000, bz=900)
# rubble heaps in the burnt block round the lane, and charred beams lying
for i in range(26):
    r1, r2, r3 = h(i, 1), h(i, 2), h(i, 3)
    side = i % 2
    x = x0 + 4 * M + r1 * (CX + 40 * M - x0)
    z = (z0 + 2500 + r2 * 22000) if side == 0 else (z1 - 2500 - r2 * 22000)
    if abs(z - CZ) < 22 * M:  # (not in the lane's walled corridor)
        continue
    w = 2000 + int(r3 * 4000)
    if x + w > HOUSE[0] and x - w < HOUSE[2] and z + w > HOUSE[1] and z - w < HOUSE[3]:
        continue
    box(f"gallery-rubble-{i}", "brick" if r3 < 0.5 else "dark", x - w / 2, 0, z - w / 2, x + w / 2, 500 + int(r3 * 1500), z + w / 2, bx=1000, by=500, bz=1000)
    if r1 < 0.5:
        box(f"gallery-beam-{i}", "timber", x - w, 0, z + w / 2, x + w, 350, z + w / 2 + 350, bx=2000, by=350, bz=350)
# the fallen hall behind the far end: a roofless shell, its roof's beams
# down across it
hx0, hx1 = x0 + 1000, CX - 46 * M
for (nm, a, b, c, d) in [("s", hx0, CZ - 22 * M, hx1, CZ - 21 * M), ("n", hx0, CZ + 21 * M, hx1, CZ + 22 * M), ("w", hx0, CZ - 21 * M, hx0 + 1000, CZ + 21 * M)]:
    box(f"gallery-hall-{nm}", "brick", a, 0, b, c, 9000 if nm == "w" else 7000, d, bx=2000, by=1000, bz=2000)
for k in range(5):
    z = CZ - 16 * M + k * 8 * M
    tilt = h(k, 9)
    box(f"gallery-hall-beam-{k}", "timber", hx0 + 1000, 0, z - 250, hx1, 600 + int(tilt * 2500), z + 250, bx=1000, by=600, bz=500)
# the chain that bars the gate by day, unhooked and hung coiled on the
# gatehouse's south tower (by day a crewman bars the way: the page's)
box("gallery-chain-hook", "iron", GH + 1500, 2200, CZ - 5200, GH + 1700, 2400, CZ - 3800, bx=200, by=200, bz=1400)
box("gallery-chain-coil", "iron", GH + 1500, 1300, CZ - 4900, GH + 1900, 2200, CZ - 4100, bx=400, by=900, bz=800)
# the crews' table in the near corridor, north of the way in: five guns
# laid on it (drawn by tools/tower-gallery-house.py; `gallery-gun-<gun>`: hold E there to take it), the boss
# behind it (`keeper-gallery`), a guard at the gatehouse (`keeper-gallery-guard`)
TX0, TX1 = CX + 38600, CX + 39400
box("gallery-table-top", "timber", TX0, 820, CZ + 4000, TX1, 900, CZ + 10000, bx=800, by=80, bz=1500)
for zz in (CZ + 4100, CZ + 9800):
    for xx in (TX0 + 50, TX1 - 150):
        box(f"gallery-table-leg-{xx - CX}-{zz - CZ}", "timber", xx, 0, zz, xx + 100, 820, zz + 100, bx=100, by=820, bz=100)
GUNS = [("pistol", 300), ("revolver", 320), ("carbine", 800), ("rifle", 1100), ("shotgun", 1000)]
for i, (g, _) in enumerate(GUNS):
    z = CZ + 4600 + i * 1200
    anchor(f"gallery-gun-{g}", TX0 - 900, 0, z, 1571)
anchor("keeper-gallery", TX1 + 1100, 0, CZ + 7000, 1571)
anchor("keeper-gallery-guard", GH + 2000, 0, CZ - 3500, -1571)
# braziers by the gate, lit after dark (the town's lamps: FireLight's brazier-*)
for s in (-1, 1):
    x, z = GH + 4 * M, CZ + s * 7 * M
    box(f"gallery-brazier-{s + 1}", "iron", x - 400, 0, z - 400, x + 400, 1100, z + 400, bx=800, by=1100, bz=800)
    anchor(f"brazier-gallery-{s + 1}", x, 1100, z)

# ---- the marks ----
anchor("gallery-middle", CX, 0, CZ)
anchor("gallery-gate", GH, 0, CZ, 1571)
# the duellists' marks, as the range's `player` and `clone`: yours by the
# near end, the opponent's by the far
anchor("gallery-yours", CX + 28 * M, 0, CZ, -1571)
anchor("gallery-theirs", CX - 28 * M, 0, CZ, 1571)

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
