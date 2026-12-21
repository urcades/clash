#!/usr/bin/env python3
"""The Pit: the ring sunk into the Tower town's south quarter
(game/models/tower-pit.txt, appended to the tower's plan).

Ed, 2026-12-18/19: the ring and the 1v1 arena become a sunken pit in a
ruined quarter of the ground town, on the far side of the town from the
hub (the hub is north of the Tower, the Pit south). The town-map diorama
(project files tower/town-map) placed it at (0, -268); here it sits at
(0, -272), its basin squared to the tower's 16 m ground cells:

  the basin: x -64 to 64 m, z -336 to -208 m, from the street (0) down
    in eighteen terraces of brick (2.44 m deep, 478 mm high: a walk down,
    a crowd's seats) to the ring's floor at -8.6 m; tools/tower-city.mjs
    carves the houses and the paving out of it, and one thin cut at the
    field's foot takes the tower's ground cells out from under it
  the ring at its floor, the ring's own size (game/models/ring.txt): the
    24 m square (walls 1 m, 4 m high), the 6 m corridor round it, the
    outer wall (inner faces at 19 m), the halves' walls east and west, a
    4 m gate in the square's south wall (yours) and north wall (the
    opponent's), and gates through the outer wall to the terraces
  round it: a broken arcade along the north rim (the side the town comes
    from), the bronze king fallen on the east terraces (patina), the
    cistern house on the south-east rim (the way down to the Cistern ring,
    later), braziers at the ring's corners
  anchors: pit-middle (the client starts a bout when you step into the
    ring's square), pit-yours, pit-theirs, pit-start (New Game's start on
    the north rim), brazier-pit-*; the tower's `clone` mark is at
    pit-theirs (tools/tower-plan.py)

Run: python3 tools/tower-pit.py > game/models/tower-pit.txt
"""

import math
import sys

M = 1000
CX, CZ = 0, -272 * M          # the Pit's middle
HALF = 64 * M                 # the basin's half-width (four ground cells)
FLOOR = -8600                 # the ring's floor
TIERS = 18
RING_OUT = 20 * M             # the outer wall's outer faces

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


def at(name, mat, x0, y0, z0, x1, y1, z1, **k):
    """a box in the Pit's own frame (mm from its middle; y as the plan's)"""
    box(name, mat, CX + x0, y0, CZ + z0, CX + x1, y1, CZ + z1, **k)


def annulus(name, mat, a, b, y0, y1, **k):
    """the square ring between half-widths a and b"""
    at(f"{name}-s", mat, -b, y0, -b, b, y1, -a, **k)
    at(f"{name}-n", mat, -b, y0, a, b, y1, b, **k)
    at(f"{name}-w", mat, -b, y0, -a, -a, y1, a, **k)
    at(f"{name}-e", mat, a, y0, -a, b, y1, a, **k)


def anchor(name, x, y, z, yaw=0):
    out.append(f"anchor {name} {CX + int(x)} {int(y)} {CZ + int(z)} {int(yaw)}")


out.append("# The Pit (written by tools/tower-pit.py; see its doc): the ring sunk into")
out.append("# the town's south quarter, terraced down from the street.")

# the tower's ground cells out from under the basin (a cut at the field's foot)
box("pit-cut", "flags", CX - HALF, -9000, CZ - HALF, CX + HALF, -8900, CZ + HALF, bx=16000, by=100, bz=16000, cut=1)

# ---- the floor and the terraces ----
at("pit-floor", "flags", -RING_OUT - 2440, -8900, -RING_OUT - 2440, RING_OUT + 2440, FLOOR, RING_OUT + 2440, by=300)
step = (HALF - RING_OUT - 2440) / TIERS
rise = -FLOOR / TIERS
for k in range(TIERS):
    a = RING_OUT + 2440 + step * k
    b = RING_OUT + 2440 + step * (k + 1)
    top = FLOOR + rise * (k + 1)
    annulus(f"pit-tier-{k}", "brick", int(a), int(b), -8900, int(round(top)), by=1000)

# ---- the ring, the ring's own size, at the floor ----
y0, y1 = FLOOR, FLOOR + 4000
for (nm, x0, z0, x1, z1) in [
    # the outer wall, with a 4 m gate south and north to the terraces
    ("outer-sw", -20, -20, -2, -19), ("outer-se", 2, -20, 20, -19),
    # (Ed 2026-12-20: one way into your side) the north gate walled up:
    # the opponent comes and goes through its half, never the terraces
    ("outer-n", -20, 19, 20, 20),
    ("outer-w", -20, -19, -19, 19), ("outer-e", 19, -19, 20, 19),
    # the square, its gates south (yours) and north (the opponent's)
    ("square-sw", -13, -13, -2, -12), ("square-se", 2, -13, 13, -12),
    ("square-nw", -13, 12, -2, 13), ("square-ne", 2, 12, 13, 13),
    ("square-w", -13, -12, -12, 12), ("square-e", 12, -12, 13, 12),
    # the halves
    ("half-w", -19, -0.5, -13, 0.5), ("half-e", 13, -0.5, 19, 0.5),
]:
    at(f"pit-{nm}", "stone", x0 * M, y0, z0 * M, x1 * M, y1, z1 * M)
# the gates' timber frames, open
for (g, z) in [("s", -12.5), ("n", 12.5)]:
    for x in (-2.3, 2.0):
        at(f"pit-gate-{g}-post{int(x * 10)}", "timber", x * M, y0, (z - 0.06) * M, (x + 0.3) * M, y0 + 6300, (z + 0.06) * M, bx=300, bz=120)
    at(f"pit-gate-{g}-beam", "timber", -2000, y0 + 6000, (z - 0.06) * M, 2000, y0 + 6300, (z + 0.06) * M, by=300, bz=120)

# braziers at the outer wall's corners, on the floor
for i, (x, z) in enumerate([(-21.5, -21.5), (21.5, -21.5), (-21.5, 21.5), (21.5, 21.5)]):
    at(f"pit-brazier-{i}", "iron", (x - 0.3) * M, FLOOR, (z - 0.3) * M, (x + 0.3) * M, FLOOR + 1000, (z + 0.3) * M, bx=600, bz=600)
    anchor(f"brazier-pit-{i + 1}", x * M, FLOOR + 1000, z * M)

# ---- round it: the broken arcade on the north rim ----
for i in range(13):
    x = -48 + i * 8
    tall = 6.5 if (i * 7) % 5 else 2.0 + (i % 3)  # some piers broken off
    at(f"pit-arcade-pier-{i}", "stone", (x - 0.8) * M, 0, (HALF / M - 4) * M, (x + 0.8) * M, tall * M, (HALF / M - 2.4) * M)
    if i < 12 and tall > 6 and ((i + 1) * 7) % 5:
        at(f"pit-arcade-arch-{i}", "trim", (x + 0.8) * M, 5.6 * M, (HALF / M - 4) * M, (x + 7.2) * M, 6.5 * M, (HALF / M - 2.4) * M)

# the bronze king fallen on the east terraces: a 12 m body down the slope, his crown rolled below
kx, kz = 40, 10
k_top = lambda r: FLOOR + rise * max(1, min(TIERS, math.ceil((r - RING_OUT / M - 2.44) / (step / M))))  # noqa: E731
for (nm, u0, u1, w, hh) in [("legs", 0, 5, 1.6, 1.3), ("body", 5, 9.5, 2.4, 1.6), ("head", 9.5, 11.5, 1.4, 1.4)]:
    for s in range(int(u0), int(math.ceil(u1))):
        x = kx + 6 - s  # lying head down toward the ring
        base = k_top(x)
        at(f"pit-king-{nm}-{s}", "copper", (x - 1) * M, base, (kz - w / 2) * M, x * M, base + hh * M, (kz + w / 2) * M)
base = k_top(29)
at("pit-king-crown", "gold", 28 * M, base, (kz - 4.8) * M, 29.6 * M, base + 900, (kz - 3.2) * M)
base = k_top(36)
at("pit-king-sword", "copper", 34 * M, base, (kz + 3) * M, 42 * M, base + 250, (kz + 3.3) * M)

# the cistern house on the south-east rim: a squat stone house, its door toward the Pit
at("pit-cistern-floor", "stone", 46 * M, -8900, -62 * M, 58 * M, 200, -52 * M)  # on a plinth up from the floor
for (nm, x0, z0, x1, z1) in [("w", 46, -62, 47, -52), ("e", 57, -62, 58, -52), ("s", 47, -62, 57, -61)]:
    at(f"pit-cistern-{nm}", "stone", x0 * M, 200, z0 * M, x1 * M, 4200, z1 * M)
at("pit-cistern-nw", "stone", 47 * M, 200, -53 * M, 51 * M, 4200, -52 * M)
at("pit-cistern-ne", "stone", 53 * M, 200, -53 * M, 57 * M, 4200, -52 * M)
at("pit-cistern-lintel", "stone", 51 * M, 2600, -53 * M, 53 * M, 4200, -52 * M)
at("pit-cistern-roof", "roof", 45.6 * M, 4200, -62.4 * M, 58.4 * M, 4700, -51.6 * M, by=500)
at("pit-cistern-well", "dark", 50.5 * M, 200, -58.5 * M, 53.5 * M, 300, -55.5 * M, by=100)

# ---- the racks (Ed, 2026-12-20: "devoid of ... weapons on racks") ----
# as the ring's (game/models/ring.txt), on the outer south wall's inner
# face, in your half: there you re-arm between bouts (the opponent arrives
# kitted: no rack trips on the ladder). The player's own rows (places
# 0..8, 18..26, 48..52) are the hub shop's pegs (tools/tower-city.mjs
# SHOP); the copies hang here, each as a `shop-<place>` anchor (x y z, yaw
# the way the weapon faces), on a timber batten:
#   west of your gate, the first row's copies (9..17: broadsword ..
#     buckler) and on along the wall the second's (27..35: scimitar .. axe)
#   east of it the third's (53..57: épée .. colossal sword), hung higher
#     for their long blades
OUTER_IN = 19 * M              # the outer wall's inner faces


def rack(places, x0, step, y):
    z = -OUTER_IN + 80         # the hang's 80 mm off the wall
    xs = [x0 + k * step for k in range(len(places))]
    lo, hi = min(xs) - 300, max(xs) + 300
    at(f"pit-rack-{places[0]}", "timber", lo, FLOOR + y + 20, -OUTER_IN, hi, FLOOR + y + 140, -OUTER_IN + 50, bx=600, by=120, bz=50)
    for place, x in zip(places, xs):
        anchor(f"shop-{place}", x, FLOOR + y, z, 3142)


rack(list(range(9, 18)), -3200, -600, 1200)
rack(list(range(27, 36)), -9400, -600, 1750)
rack(list(range(53, 58)), 3200, 700, 1950)

# ---- the ladder (the ring's, slice 2-3: game/src/ladder.rs) ----
# the square's gates are portcullises: iron bars hung in the upper half of
# each frame, a `mech` lowering them 3 m (yours south, gate-s; the
# opponent's north, gate-n); the bell on a post inside the square east of
# your gate (E at it lowers your gate behind you and calls the next
# opponent); the terminal, an anvil-like stone against the outer east wall
# in your half (E at it spends your points)
for (g, z) in [("s", -12.5), ("n", 12.5)]:
    z0, z1 = int(z * M) - 60, int(z * M) + 60
    out.append(f"grid gate-{g}-bars iron {CX - 1950} {FLOOR + 3000} {CZ + z0} {CX + 2000} {FLOOR + 6000} {CZ + z1} 200 1000 60 1000 120")
    count += 1
    for i, y in enumerate((3000, 4500, 5900)):
        at(f"gate-{g}-band{i + 1}", "iron", -2000, FLOOR + y, z0, 2000, FLOOR + y + 60, z1, bx=2000, by=60, bz=120)
    # (yours starts up: you walk in from the town to the first opponent,
    # and the bell lowers it behind you; theirs starts down)
    start = 0 if g == "s" else -3000
    out.append(f"mech gate-{g} slide gate-{g}-bars,gate-{g}-band1,gate-{g}-band2,gate-{g}-band3 0 0 0 y -3000 0 {start} - 0")
at("bell-post", "timber", 2700, FLOOR, -11700, 2860, FLOOR + 2600, -11540, bx=160, by=500, bz=160)
at("bell-arm", "timber", 2700, FLOOR + 2440, -11540, 2860, FLOOR + 2600, -11200, bx=160, by=160, bz=340)
at("bell", "iron", 2580, FLOOR + 1900, -11360, 2980, FLOOR + 2380, -11000, bx=400, by=480, bz=360)
out.append("use bell bell gate-s")
at("terminal", "stone", 17900, FLOOR, -10000, 18900, FLOOR + 700, -9000, bx=1000, by=700, bz=1000)
at("terminal-top", "stone", 17600, FLOOR + 700, -10300, 18900, FLOOR + 950, -8700, bx=1300, by=250, bz=1600)
out.append("use terminal terminal gate-s")
anchor("bell", 2780, FLOOR, -11180)
anchor("terminal", 18400, FLOOR, -9500)
# where the next opponent stands, in its half behind its gate, facing in
anchor("opponent-half", 0, FLOOR, 16 * M)

# ---- the opponent's half, hidden (Ed 2026-12-20: "covering/obscuring the
# enemy entry point/arming area") ----
# a stone roof over its half of the corridor, on the walls' tops: from the
# terraces you see neither where it waits nor where it comes from
RT = FLOOR + 4000
at("pit-roof-n", "roof", -20 * M, RT, 13 * M, 20 * M, RT + 400, 20 * M, by=400)
at("pit-roof-w", "roof", -20 * M, RT, 0, -13 * M, RT + 400, 13 * M, by=400)
at("pit-roof-e", "roof", 13 * M, RT, 0, 20 * M, RT + 400, 13 * M, by=400)
# its gate's frame, and the square's north wall under it, blind: a timber
# screen hung over the gate's upper half, so the portcullis is all you see
at("pit-screen-n", "timber", -2300, FLOOR + 6300, 12 * M + 440, 2300, FLOOR + 7000, 12 * M + 560, bx=600, by=700, bz=120)

# ---- the marks ----
anchor("pit-middle", 0, FLOOR, 0)
anchor("pit-yours", -3 * M, FLOOR, -5 * M, 3142)
anchor("pit-theirs", 3 * M, FLOOR, 5 * M, 0)
# New Game's start: on the street at the north rim, by the arcade, looking down into the Pit
anchor("pit-start", 0, 0, HALF + 6 * M, 0)

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
