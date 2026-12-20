#!/usr/bin/env python3
"""The Tower (game/models/tower.txt): writes the plan's base.

At the foot, the root city (slice 1, 2026-12-18): the Canal Quarter, the
moat round the Tower, the Tower Road, the portal and floor 1 inside, are
tools/tower-city.mjs's file (game/models/tower-city.txt), built from the
root city's diorama; the server runs the two files together. This file
holds what that one doesn't: the plan's header and materials, the ground
round the city, the city's edge wall, the Tower's shell, and the Broken
tower's floors above floor 1 as the greybox had them (empty 96 m floors to
floor 40, 3.84 km, the top of the cloud deck), each with a stair.

The first span (the diorama's floors 1 to 4, up to 388 m) is the city
file's: its plinth, its open frame of twelve bays and its decks. Above it
the drum, 41 m out and 37 m in, to the top. Floor 1 is the diorama's (its
ground the podium, 8.4 m up; its ceiling the deck of floor 2, 100 m up);
floor f >= 2 stands at f x 96 m + 4 m. (The greybox's floor numbers stay
here: its floor 0 is the diorama's floor 1.)

Ways up: floor 1's stair tower by the gate court (tower-city.mjs) to the
deck of floor 2; from there a stair round a square inside each floor, one
turn a floor, through a hole in the deck or slab above (the city file's
decks leave the same hole). The page's fly key is the fast way.

Run: python3 tools/tower-plan.py > game/models/tower.txt
"""

import math
import sys

TAU = 2 * math.pi
M = 1000  # mm in a metre

# ---- the tower ----
FLOORS = 40          # floors 0..39 (the greybox's numbers; floor 0 is the diorama's floor 1); the roof is floor 40's slab
FH = 96 * M          # a floor's height
PODIUM = 8400        # floor 0's ground: the podium's top (the diorama's)
OFFSET = 4 * M       # floors 1.. stand 4 m over f x 96 m (the diorama's deck of floor 2 is 100 m up)
SLAB = 2 * M         # a floor's slab, under its level
G = 2 * M            # the drum's and slabs' grid

SPAN_TOP = 4         # the first span (the city file's) ends at floor 4's level (388 m): the drum above
R_OUT = 41 * M       # the drum's outer face
R_IN = 37 * M        # its inner face

# the stair inside floors 1..39: round a square (half side SQ to the
# flights' middles), one turn a floor, from the north-east corner west
SQ = 22900         # (the flights 41.8 m: 95 treads of 440 mm)
STAIR_W = 4 * M
RISE = 250           # a step's rise (mm), under Move's 0.3 m step
STEPS = FH // RISE   # 384 a floor: four flights of 95 and four corner landings
FLIGHT = STEPS // 4 - 1

# Broken's events inside floors 0..39: the second tear (floors 30..38,
# facing 3.8 rad, deepest at 34) and the rootwork's trunk (floors 19..37)
TORN = dict(f0=30, f1=38, dir=3.8, depth=0.35)
TRUNK = dict(f0=19, f1=38, dir=3.8)

# ---- round the city ----
EDGE = 480 * M       # the city's square edge (tower-city.mjs's EDGE)
BED = -4200          # the ground under the city: the canal's bed
FIELD = 640 * M
BLOCK = 48 * M       # the largest block: a face's uv is 16 bits of mm


def level(f):
    """Floor f's level (mm): its ground, the top of its slab."""
    return PODIUM if f == 0 else f * FH + OFFSET


def h(*a):
    """A hash to 0..1 (the diorama's spirit, not its numbers)."""
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


out = []
count = 0


def box(name, mat, x0, y0, z0, x1, y1, z1, cut=0):
    """A box, one block (tiled at BLOCK when it's bigger)."""
    global count
    x0, y0, z0, x1, y1, z1 = (int(round(v)) for v in (x0, y0, z0, x1, y1, z1))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    bx, by, bz = (min(BLOCK, v) for v in (x1 - x0, y1 - y0, z1 - z0))
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {bx} {by} {bz} 0 {cut}")
    count += 1


def stair(name, mat, x0, y0, z0, x1, z1, d, steps, rise, thick=500):
    """A straight flight (the plan's `stair`), each step one block."""
    global count
    run = (x1 - x0) if d in ("px", "nx") else (z1 - z0)
    across = (z1 - z0) if d in ("px", "nx") else (x1 - x0)
    tread = -(-run // steps)
    bx, bz = (tread, across) if d in ("px", "nx") else (across, tread)
    out.append(f"stair {name} {mat} {int(x0)} {int(y0)} {int(z0)} {int(x1)} {int(z1)} {d} {steps} {rise} {thick} {int(bx)} {thick} {int(bz)} 0")
    count += steps


def ring_runs(r0, r1, keep, grid=G):
    """The cells of the annulus r0..r1 (mm) on `grid`, kept by keep(x, z)
    (their centres), merged into runs along z: [(x0, x1, z0, z1)]."""
    runs = []
    n = int(math.ceil(r1 / grid))
    for i in range(-n, n):
        x0 = i * grid
        cx = x0 + grid / 2
        z = None
        for j in range(-n, n + 1):
            cz = j * grid + grid / 2
            d = math.hypot(cx, cz)
            on = j < n and r0 <= d < r1 and keep(cx, cz)
            if on and z is None:
                z = j * grid
            if not on and z is not None:
                runs.append((x0, x0 + grid, z, j * grid))
                z = None
    return runs


def angle_in(a, a0, half):
    d = (a - a0 + math.pi) % TAU - math.pi
    return abs(d) < half


# ------------------------------------------------------------------ header
out.append("""# The Tower (docs/superpowers/specs/2026-12-17-tower-greybox.md; the root
# city, slice 1, 2026-12-18): at its foot the root city (game/models/
# tower-city.txt, written by tools/tower-city.mjs from the root city's
# diorama), and the Broken tower's floors up to the top of the cloud deck.
# This file is written by tools/tower-plan.py (run it again, don't edit by
# hand): the header, the materials (both files'), the ground round the
# city, its edge, and the Tower's shell and floors. The lines are the
# field's (`place.txt`'s header says them). The server builds the two files
# run together for a page that asks for the tower (`/?tower=1`), in its own
# arenas (`{data}/arenas-tower`).
#
# Units: millimetres; x east, y up, z north. The Tower stands at the
# middle; the Canal Quarter is north of it, over the moat; the sea (the
# page's backdrop) west. You come in on Hall Square, facing south over the
# canal to the gate passage, the Tower Road and the portal.

plan 1""")
out.append(f"field {-FIELD} -9000 {-FIELD} {FIELD} {FLOORS * FH + OFFSET + 60 * M} {FIELD}")
out.append("""
# the root city's paints (the diorama's "antique" palette, 60-odd of them,
# folded into these by tower-city.mjs's table) and the drum's
material grass   earth  grass    92 124 58    18 1300
material earth   earth  earth    116 92 62    14 1600
material setts   stone  cobble   96 96 100    12 2400
material flags   stone  flag     186 178 160  6  2400
material trim    stone  flag     212 202 182  6  2400
material stone   stone  megalith 196 186 162  8  2500
material bands   stone  bands    214 200 172  6  2000
material brick   stone  brick    168 98 72    12 1900
material tower   stone  megalith 150 138 124  8  2500
material plaster stone  rock     206 194 172  8  1800
material marble  stone  flag     232 228 218  4  2700
material roof    stone  tile     164 84 56    12 1900
material copper  stone  tile     96 152 128   12 3000
material timber  timber grain    86 58 42     14 600
material glass   stone  ice      90 96 84     4  2500
material iron    stone  iron     40 40 42     4  7800
material dark    stone  rock     20 18 17     2  2500
material gold    stone  iron     214 164 64   5  8000
material leaf    timber rock     84 108 50    18 400
material cloth   timber cloth    150 40 36    10 400
material water   stone  water    46 74 82     4  1000
material flesh   timber grass    168 131 138  20 900
# (the hub at night) lit from within, by the hour (render.js's glow): the
# lamps' and fires' glass and coals, and the windows lit inside
material lamp    stone  glow     226 170 92   4  8000
material lit     stone  glow     84 80 66     4  2500

# (the yard, worn, writ large: Ed 2026-12-18, the city thousands of years
# old) the paint of age over the stone: streaks, pits, worn edges, moss
wear 60 100 90 60
soft water
""")
for m in ["setts", "flags", "trim", "stone", "bands", "brick", "tower", "plaster", "marble", "roof", "copper",
          "timber", "glass", "iron", "dark", "gold", "leaf", "cloth", "flesh", "lamp", "lit"]:
    out.append(f"matter {m} 3000 300 3000 1000 3 0")
out.append("matter grass 0 0 0 100 0 3500")
out.append("matter earth 0 0 0 100 0 3500")

out.append(f"""
# the ground: held at the canal's bed under the city (its streets are
# solid down to it), gentle rises outside its edge
ground 16000 -9000 96000 3000 23 grass earth 40000 300""")
out.append(f"flat {-EDGE - 8 * M} {-EDGE - 8 * M} {EDGE + 8 * M} {EDGE + 8 * M} {BED} 40000")

# ------------------------------------------------------------------ the city's edge
# (Ed 2026-12-20: "it should be round, to match the circular city. the
# square wall + empty corners is nonsensical") the city's wall round, its
# houses inside it (they stand out to ~470 m), towers along it, and gates
# ringing it: four great gates, the North Gate where the street from Hall
# Square meets the wall (the way out to the meadow), and posterns between.
# Outside it the corners of the city's square of paving are grassed over,
# but for the roads out of the great gates. (vista.js draws the same wall
# far off: TOWN_R, GATES.)
out.append("\n# ---- the city's edge: a round wall, towers on it, its gates ----")
WR0, WR1, EH = 478 * M, 484 * M, 20 * M
GATES = [  # (name, bearing (rad, from +x toward +z), opening (mm), arch height (mm), great)
    ("north", math.atan2(478, -28), 8 * M, 11 * M, True),
    ("east", 0.0, 8 * M, 11 * M, True),
    ("south", -math.pi / 2, 8 * M, 11 * M, True),
    ("sea", math.pi, 8 * M, 11 * M, True),
    ("ne", math.pi / 4, 4 * M, 5 * M, False),
    ("se", -math.pi / 4, 4 * M, 5 * M, False),
    ("sw", -3 * math.pi / 4, 4 * M, 5 * M, False),
    ("nw", 3 * math.pi / 4, 4 * M, 5 * M, False),
]


def gate_at(x, z, pad=0):
    a = math.atan2(z, x)
    for g in GATES:
        if angle_in(a, g[1], (g[2] / 2 + pad) / WR0):
            return g
    return None


# the wall: whole where no gate is, over the arch where one is
for (x0, x1, z0, z1) in ring_runs(WR0, WR1, lambda x, z: gate_at(x, z) is None):
    box("edge-wall", "stone", x0, BED, z0, x1, EH, z1)
for g in GATES:
    for (x0, x1, z0, z1) in ring_runs(WR0, WR1, lambda x, z, g=g: gate_at(x, z) is g):
        box("edge-arch", "stone", x0, g[3], z0, x1, EH, z1)
# the merlons along its outer edge, a step every 4 m round it
NMER = int(TAU * WR1 / (4 * M))
for k in range(NMER):
    a = k * TAU / NMER
    x, z = math.cos(a) * (WR1 - 0.8 * M), math.sin(a) * (WR1 - 0.8 * M)
    box("edge-merlon", "stone", x - 0.9 * M, EH, z - 0.9 * M, x + 0.9 * M, EH + 1.8 * M, z + 0.9 * M)


def tower(x, z, w, top, name="edge-tower"):
    box(name, "stone", x - w / 2, BED, z - w / 2, x + w / 2, top, z + w / 2)
    for s, q in enumerate([w / 2 + 1 * M, w / 2 - 1.5 * M, w / 2 - 4 * M, 1 * M]):
        if q > 0:
            box(name, "roof", x - q, top + s * 2400, z - q, x + q, top + (s + 1) * 2400, z + q)


# towers along it, every 7.5 degrees, none in a gate's way
for k in range(48):
    a = (k + 0.5) * TAU / 48
    x, z = math.cos(a) * (WR0 + 3 * M), math.sin(a) * (WR0 + 3 * M)
    if gate_at(x, z, 14 * M) is None:
        tower(x, z, 12 * M, EH + 8 * M)
# the great gates' twin towers, the North Gate's guards' anchors, its braziers
for (name, a, w, ah, great) in GATES:
    if not great:
        continue
    tx, tz = -math.sin(a), math.cos(a)  # along the wall
    rx, rz = math.cos(a), math.sin(a)  # out
    for sd in (-1, 1):
        cx, cz = rx * (WR0 + 3 * M) + tx * sd * (w / 2 + 6 * M), rz * (WR0 + 3 * M) + tz * sd * (w / 2 + 6 * M)
        tower(cx, cz, 12 * M, EH + 14 * M, "gate-tower")
        bx, bz = rx * (WR0 - 3 * M) + tx * sd * (w / 2 + 1.5 * M), rz * (WR0 - 3 * M) + tz * sd * (w / 2 + 1.5 * M)
        out.append(f"anchor brazier-gate-{name}-{'ab'[sd > 0]} {int(bx)} 1200 {int(bz)} 0")
        box("gate-brazier", "iron", bx - 0.5 * M, 0, bz - 0.5 * M, bx + 0.5 * M, 1.1 * M, bz + 0.5 * M)
    yaw = int(round(math.atan2(rx, rz) * 1000))  # facing in (yaw 0 faces -z)
    out.append(f"anchor gate-{name} {int(rx * (WR0 - 8 * M))} 0 {int(rz * (WR0 - 8 * M))} {yaw}")
    out.append(f"anchor gate-{name}-out {int(rx * (WR1 + 24 * M))} 0 {int(rz * (WR1 + 24 * M))} {yaw}")
    if name == "north":
        for sd, who in ((-1, "keeper-gate-north"), (1, "keeper-gate-north-2")):
            gx, gz = rx * (WR0 - 4 * M) + tx * sd * (w / 2 + 2.5 * M), rz * (WR0 - 4 * M) + tz * sd * (w / 2 + 2.5 * M)
            out.append(f"anchor {who} {int(gx)} 0 {int(gz)} {int(round(math.atan2(tx * sd, tz * sd) * 1000))}")
# the corners outside the wall grassed over (the roads out of the great gates kept)
GR = 4 * M
for i in range(int(-(EDGE + 8 * M) // GR), int((EDGE + 8 * M) // GR)):
    x0 = i * GR
    z = None
    for j in range(int(-(EDGE + 8 * M) // GR), int((EDGE + 8 * M) // GR) + 1):
        cx, cz = x0 + GR / 2, j * GR + GR / 2
        road = any(angle_in(math.atan2(cz, cx), g[1], math.asin(min(1, (6 * M) / max(1, math.hypot(cx, cz))))) for g in GATES if g[4])
        on = j < int((EDGE + 8 * M) // GR) and math.hypot(cx, cz) - GR * 0.71 > WR1 + 1 * M and not road
        if on and z is None:
            z = j * GR
        if not on and z is not None:
            box("edge-grass", "grass", x0, 0, z, x0 + GR, 150, j * GR)
            z = None


# ------------------------------------------------------------------ the tower
def band_mats(f):
    return ("tower", "stone")


def torn_cut(f):
    """How far out from the middle (mm, along TORN's dir) floor f is torn
    away, or None."""
    t = TORN
    if f < t["f0"] or f > t["f1"]:
        return None
    mid = (t["f0"] + t["f1"]) / 2
    span = (t["f1"] - t["f0"]) / 2 + 0.5
    k = max(0.0, 1 - abs(f - mid) / span)
    return (t["depth"] + (1 - k) * 0.9) * 12 * 4 * M


def torn_keep(f):
    c = torn_cut(f)
    if c is None:
        return lambda x, z: True
    dx, dz = math.cos(TORN["dir"]), math.sin(TORN["dir"])
    return lambda x, z: dx * x + dz * z <= c


def openings(f):
    """The drum's openings on floor f (4 and up): [(y0, y1, n, half)]:
    between y0 and y1 above the floor's level, n openings round, `half` of
    each slot's width (windows in the undercroft, arcades above)."""
    b = f // 10
    if b == 0:
        return [(32 * M, 60 * M, 16, 0.12)]
    n = {1: 16, 2: 16, 3: 20}[b]
    hw = 0.26
    # an arch, stepped: full width low, narrowing to its crown at ~72 m
    return [(16 * M, 44 * M, n, hw), (44 * M, 58 * M, n, hw * 0.85), (58 * M, 66 * M, n, hw * 0.6), (66 * M, 71 * M, n, hw * 0.32)]


def wall_layer(f, y0, y1, name, n=0, half=0.0):
    keep = torn_keep(f)

    def k(x, z):
        if not keep(x, z):
            return False
        a = math.atan2(z, x)
        if n and abs(((a / TAU * n) % 1) - 0.5) < half:
            return False
        return True

    m1, m2 = band_mats(f)
    base = level(f)
    for i, (x0, x1, z0, z1) in enumerate(ring_runs(R_IN, R_OUT, k)):
        box(name, m1 if (i // 3) % 4 else m2, x0, base + y0, z0, x1, base + y1, z1)


out.append("\n# ---- the drum: floor by floor from floor 4 (388 m, the first span's top) to the roof ----")
for f in range(SPAN_TOP, FLOORS):
    opens = openings(f)
    spans = [(0, opens[0][0], 0, 0)] + [(o[0], o[1], o[2], o[3]) for o in opens] + [(opens[-1][1], level(f + 1) - level(f), 0, 0)]
    for (y0, y1, n, half) in spans:
        wall_layer(f, y0, y1, f"wall-{f}", n, half)
# the roof: floor 40's slab, with the stair's hole, and a parapet
roof_y = level(FLOORS)


# ------------------------------------------------------------------ stairs and slabs
def flights(f):
    """Floor f's stair (f >= 1): its four flights and corner landings, as
    (kind, x0, z0, x1, z1, dir, y0): from the north-east corner west, then
    south, east and north, a quarter of the floor's height each."""
    hw = STAIR_W // 2
    base = level(f)
    q = (FLIGHT + 1) * RISE  # a flight and its landing
    corners = [(SQ, SQ), (-SQ, SQ), (-SQ, -SQ), (SQ, -SQ)]
    dirs = ["nx", "nz", "px", "pz"]
    parts = []
    for i in range(4):
        cx, cz = corners[i]
        y = base + i * q
        # the landing at the corner the flight starts from (the floor's own
        # level at the first: the slab is there, but not over the stair's hole)
        parts.append(("landing", cx - hw, cz - hw, cx + hw, cz + hw, None, y))
        nx, nz = corners[(i + 1) % 4]
        if dirs[i] in ("nx", "px"):
            x0, x1 = sorted((cx, nx))
            parts.append(("flight", x0 + hw, cz - hw, x1 - hw, cz + hw, dirs[i], y))
        else:
            z0, z1 = sorted((cz, nz))
            parts.append(("flight", cx - hw, z0 + hw, cx + hw, z1 - hw, dirs[i], y))
    return parts


def stair_hole(x, z):
    """Whether (x, z) is over the end of a floor's stair (its last flight,
    north up the east side): the slab above it left open."""
    hw = STAIR_W // 2
    return SQ - hw <= x <= SQ + hw and SQ - hw - 15 * M <= z <= SQ + hw


def trunk_at(f):
    """The rootwork trunk's middle and half width on floor f, or None."""
    t = TRUNK
    if f < t["f0"] or f > t["f1"]:
        return None
    k = min(1.0, (f - t["f0"]) / 8)
    dx, dz = math.cos(t["dir"]), math.sin(t["dir"])
    off = -12 * M + 28 * M * k
    half = (10 - 4 * k) * M
    return (dx * off, dz * off, half)


out.append("\n# ---- the slabs: floor 5 and up (floors 1 to 4 stand on the city file's decks), and the roof ----")
for f in range(SPAN_TOP + 1, FLOORS):
    keep = torn_keep(f)
    tr = trunk_at(f)
    ri = R_IN

    def sk(x, z, keep=keep, tr=tr):
        if not keep(x, z) or stair_hole(x, z):
            return False
        if tr and abs(x - tr[0]) < tr[2] + 2 * M and abs(z - tr[1]) < tr[2] + 2 * M:
            return False
        return True

    for (x0, x1, z0, z1) in ring_runs(0, ri, sk):
        box(f"slab-{f}", "stone", x0, level(f) - SLAB, z0, x1, level(f), z1)
for (x0, x1, z0, z1) in ring_runs(0, R_IN, lambda x, z: not stair_hole(x, z)):
    box("roof", "stone", x0, roof_y - SLAB, z0, x1, roof_y, z1)
for (x0, x1, z0, z1) in ring_runs(R_IN, R_OUT, lambda x, z: True):
    box("parapet", "tower", x0, roof_y, z0, x1, roof_y + 1400, z1)

out.append("\n# ---- the stair inside each floor from floor 1: one turn a floor round a square ----")
for f in range(1, FLOORS):
    keep = torn_keep(f)
    keep2 = torn_keep(f + 1)
    for (kind, x0, z0, x1, z1, d, y) in flights(f):
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        if not all(keep(x, z) and keep2(x, z) for x, z in [(x0, z0), (x1, z1), (mx, mz)]):
            continue  # torn away with the wall (a gap to cross by air)
        if kind == "landing":
            if y > level(f):
                box(f"stair-{f}", "flags", x0, y - 500, z0, x1, y, z1)
        else:
            stair(f"stair-{f}", "flags", x0, y, z0, x1, z1, d, FLIGHT, RISE)
    # the last landing, at the next floor's level, where the slab is open
    box(f"stair-{f}", "flags", SQ - STAIR_W // 2, level(f + 1) - 500, SQ - STAIR_W // 2, SQ + STAIR_W // 2, level(f + 1), SQ + STAIR_W // 2)

out.append("\n# ---- the kingdom's pentice roofs round the drum (floors 7 to 19) ----")
for f in range(7, 20):
    if f >= 10 and f % 2:
        continue
    for (lo, hi, r) in [(70 * M, 74 * M, 52 * M), (74 * M, 78 * M, 48 * M), (78 * M, 82 * M, 44 * M)]:
        for (x0, x1, z0, z1) in ring_runs(R_OUT, r, torn_keep(f), grid=4 * M):
            box(f"pentice-{f}", "roof", x0, level(f) + lo, z0, x1, level(f) + hi, z1)

out.append("\n# ---- the rootwork: an old tree grown up through floors 19 to 38 ----")
for f in range(TRUNK["f0"], TRUNK["f1"] + 1):
    tx, tz, half = trunk_at(f)
    mat = "timber" if f < 30 else "flesh"
    box(f"trunk-{f}", mat, tx - half, level(f) - SLAB - 1, tz - half, tx + half, level(f + 1) - SLAB, tz + half)
# branches out of the arcades with crowns, sickening with height
for i in range(40):
    f = 19 + int(h(i, 1) ** 0.8 * 12)
    a = h(i, 2) * TAU
    y = level(f) + (24 + h(i, 3) * 40) * M
    r0 = R_IN - 2 * M
    ln = (14 + h(i, 4) * 26) * M
    x0, z0 = r0 * math.cos(a), r0 * math.sin(a)
    x1, z1 = (r0 + ln) * math.cos(a), (r0 + ln) * math.sin(a)
    t = 2 * M
    box(f"branch-{i}", "timber", min(x0, x1) - t, y - t, min(z0, z1) - t, max(x0, x1) + t, y + t, max(z0, z1) + t)
    cr = (6 + h(i, 5) * 9) * M
    leaf = "leaf" if f < 28 else "flesh"
    box(f"crown-{i}", leaf, x1 - cr, y - cr * 0.6, z1 - cr, x1 + cr, y + cr * 0.9, z1 + cr)
    box(f"crown-{i}", leaf, x1 - cr * 0.6, y + cr * 0.9, z1 - cr * 0.6, x1 + cr * 0.6, y + cr * 1.4, z1 + cr * 0.6)

out.append("\n# ---- floating masonry where floors 30 to 38 were torn away ----")
for i in range(26):
    f = TORN["f0"] + int(h(i, 11) * (TORN["f1"] - TORN["f0"] + 1))
    a = TORN["dir"] + (h(i, 12) - 0.5) * 1.6
    r = R_OUT + (8 + h(i, 13) * 60) * M
    y = level(f) + (h(i, 14) - 0.3) * FH
    s = (4 + h(i, 15) * 10) * M
    x, z = r * math.cos(a), r * math.sin(a)
    box(f"float-{i}", "tower", x - s, y - s * 0.4, z - s * 0.7, x + s, y + s * 0.4, z + s * 0.7)

out.append("""
# ---- named places ----
# you on Hall Square in front of the fountain, facing south over the canal to the
# Tower; (the Tower's world, 2026-12-19) your opponent (body 2) at the far
# gate of the Pit's ring, the 1v1 sunk into the south quarter (tools/tower-pit.py)""")
out.append(f"anchor player 0 160 {130 * M + 22 * M} 0")
out.append("anchor clone 3000 -8600 -267000 0")

print("\n".join(out))
print(f"{count} boxes (blocks, steps counted)", file=sys.stderr)
