#!/usr/bin/env python3
"""The Tower (game/models/tower.txt): writes the plan's base.

At the foot, the root city (slice 1, 2026-12-18): the Canal Quarter, the
moat round the Tower, the Tower Road, the portal and floor 1 inside, are
tools/tower-city.mjs's file (game/models/tower-city.txt), built from the
root city's diorama; the server runs the two files together. This file
holds what that one doesn't: the plan's header and materials, the ground
round the city, the city's edge wall, the Tower's shell, and the Broken
tower's floors above floor 1 (empty 96 m floors to floor 40, 3.84 km, the
top of the cloud deck, as the greybox had them; then, Ed 2026-12-20, on to
the design's 100 floors, 9.6 km, in the coarse concept's bands), each with
a stair, and a chain to climb where a tear took the stair.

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
FLOORS = 100         # floors 0..99 (the greybox's numbers; floor 0 is the diorama's floor 1); the roof is floor 100's slab
FH = 96 * M          # a floor's height
PODIUM = 8400        # floor 0's ground: the podium's top (the diorama's)
OFFSET = 4 * M       # floors 1.. stand 4 m over f x 96 m (the diorama's deck of floor 2 is 100 m up)
SLAB = 2 * M         # a floor's slab, under its level
G = 2 * M            # the drum's and slabs' grid

SPAN_TOP = 4         # the first span (the city file's) ends at floor 4's level (388 m): the drum above
# (Ed 2026-12-20: one width for the Tower and its fighting floors) the drum
# as wide as the floors' shells (tools/tower_shell.py: 164 m across), from
# floor 4 up, over the first span (the city's frame, as wide: tools/root-
# city/city.js's TK) and its podium (the Tower's axis moved 45 m south in the
# city, the moat 45 m out). K: the drum's width over the greybox's 41 m,
# what its parts inside scale by.
R_OUT = 82 * M       # the drum's outer face
R_IN = 76 * M        # its inner face
K = R_OUT / (41 * M)

# the stair inside floors 1..39: round a square (half side SQ to the
# flights' middles), one turn a floor, from the north-east corner west
SQ = 22900         # (the flights 41.8 m: 95 treads of 440 mm)
STAIR_W = 4 * M
RISE = 250           # a step's rise (mm), under Move's 0.3 m step
STEPS = FH // RISE   # 384 a floor: four flights of 95 and four corner landings
FLIGHT = STEPS // 4 - 1

# Broken's events (the coarse concept's variant II): the second tear
# (floors 30..38, facing 3.8 rad, deepest at 34), the rootwork's trunk
# (floors 19..37), the open side (the big tear, floors 52..72, facing
# 0.9 rad, past the middle at its deepest), the fall (the floors over 39 to
# 49 caved in on the side facing 2.4 rad)
TEARS = [dict(f0=30, f1=38, dir=3.8, depth=0.35), dict(f0=52, f1=72, dir=0.9, depth=-0.1)]
TRUNK = dict(f0=19, f1=38, dir=3.8)
CAVE = dict(f0=39, f1=49, dir=2.4)
SPOT = (-8 * M, -30 * M)   # the page's landing spot on a floor (tools: game/client/tower.js), kept clear
LEAN_FROM = 40       # the drum leans east from here...
LEAN = 36 * M        # ...this far at the roof
RING_FROM = 80       # the ringworks: the drum narrows (r_out), the stair goes round twice
SPIRE_FROM = 90
RIBBON = 200         # the ribbon's courses of 4 m over the roof's fourth floor down (800 m)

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
    (their centres), merged into runs: along z where |x| >= |z| (the
    ring's east and west), along x where |z| > |x| (its north and south),
    so a run lies along the ring's face; a disc (r0 0) along z only:
    [(x0, x1, z0, z1)]."""
    runs = []
    n = int(math.ceil(r1 / grid))
    for along_z in ((True, False) if r0 > 0 else (True,)):
        for i in range(-n, n):
            u0 = i * grid
            cu = u0 + grid / 2
            v = None
            for j in range(-n, n + 1):
                cv = j * grid + grid / 2
                cx, cz = (cu, cv) if along_z else (cv, cu)
                d = math.hypot(cx, cz)
                mine = r0 <= 0 or (abs(cx) >= abs(cz) if along_z else abs(cz) > abs(cx))
                on = j < n and mine and r0 <= d < r1 and keep(cx, cz)
                if on and v is None:
                    v = j * grid
                if not on and v is not None:
                    runs.append((u0, u0 + grid, v, j * grid) if along_z else (v, j * grid, u0, u0 + grid))
                    v = None
    return runs


def angle_in(a, a0, half):
    d = (a - a0 + math.pi) % TAU - math.pi
    return abs(d) < half


# ------------------------------------------------------------------ header
out.append("""# The Tower (docs/superpowers/specs/2026-12-17-tower-greybox.md; the root
# city, slice 1, 2026-12-18): at its foot the root city (game/models/
# tower-city.txt, written by tools/tower-city.mjs from the root city's
# diorama), and the Broken tower's 100 floors (9.6 km) and its crown.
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
out.append(f"field {-FIELD} -9000 {-FIELD} {FIELD} {level(FLOORS) - 4 * FH + RIBBON * 4 * M + 20 * M} {FIELD}")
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
# (the 100 floors, 2026-12-20) the upper bands' stone, the coarse concept's
# tones: the galleries and the open side pale, the bent halls violet, the
# ringworks and the spire dark
material pale    stone  megalith 170 162 146  8  2500
material bent    stone  megalith 118 100 128  8  2500
material ring    stone  megalith 66 63 72     6  2500
material spire   stone  megalith 48 46 54     6  2500

# (the yard, worn, writ large: Ed 2026-12-18, the city thousands of years
# old) the paint of age over the stone: streaks, pits, worn edges, moss
wear 80 60 85 34 2
soft water
""")
for m in ["setts", "flags", "trim", "stone", "bands", "brick", "tower", "plaster", "marble", "roof", "copper",
          "timber", "glass", "iron", "dark", "gold", "leaf", "cloth", "flesh", "lamp", "lit",
          "pale", "bent", "ring", "spire"]:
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
        on = j < int((EDGE + 8 * M) // GR) and math.hypot(cx, cz) + GR * 0.71 > WR1 and not road  # (from under the wall out: no gap at its foot)
        if on and z is None:
            z = j * GR
        if not on and z is not None:
            box("edge-grass", "grass", x0, 0, z, x0 + GR, 150, j * GR)
            z = None


# (2026-12-23: the street ended at the city's square of paving, 460 m out
# east and west, 470 m south and 480 m north, and past it the ground lay at the
# canal's bed, 4.2 m down, under the gates and beyond) the paving carried on
# to the wall there, and a road out of each great gate at the
# street's height, 12 m wide, past its `-out` anchor, then ramped down till
# the land outside meets it
ROAD, RAMP = 6 * M, WR1 + 28 * M
for k in range(-150, 150, 30):
    for x0, x1 in ((-WR1, -460 * M), (460 * M, WR1)):
        box("edge-paving", "setts", x0, BED, k * M, x1, 0, (k + 30) * M)
    if -120 <= k < 120:
        box("edge-paving", "setts", k * M, BED, -WR1, (k + 30) * M, 0, -470 * M)
for (name, a, w, ah, great) in GATES:
    if not great:
        continue
    rx, rz = math.cos(a), math.sin(a)
    along_x = abs(rx) > abs(rz)
    r, y = (480 * M if name == "north" else WR1), 0
    while y > BED:
        step = 1 * M if r >= RAMP else 4 * M
        if r >= RAMP:
            y -= 200
        t, sg = r + step / 2, 1 if (rx if along_x else rz) > 0 else -1
        lo, hi = sorted((sg * r, sg * (r + step)))
        if along_x:
            c = rz * t
            box("gate-road", "setts", lo, BED - 300, c - ROAD, hi, y, c + ROAD)
        else:
            c = rx * t
            box("gate-road", "setts", c - ROAD, BED - 300, lo, c + ROAD, y, hi)
        r += step


# ------------------------------------------------------------------ the tower
# (Ed, 2026-12-20: the design's 100 floors) Above floor 40 the Broken
# tower's upper bands, from the coarse concept ("The Tower, coarse",
# variant II): the fall (40s, floors caved into each other on one side),
# the galleries (50s, tall arcades and a mezzanine), the open side (the
# big tear, 52 to 72, half the drum ripped away, its masonry afloat), the
# bent halls (70s, walls that swell and twist), the ringworks (80s,
# narrower, dark, slits and balconies), the spire (90s, narrower still) and
# the boss's chamber on the roof, an arcaded ribbon of wall climbing on
# past it into the sky. From floor 40 it leans east (LEAN at the roof).

def lean(f):
    """How far east (mm) floor f's drum stands: none to floor 40, then
    growing to LEAN at the roof (whole metres)."""
    if f <= LEAN_FROM:
        return 0
    k = min(1.0, (f - LEAN_FROM) / (FLOORS - LEAN_FROM))
    return int(round(LEAN * k ** 1.5 / M)) * M


def r_out(f):
    """The drum's outer face (mm) on floor f: 41 m to the bent halls, then
    narrowing in the ringworks and the spire."""
    if f < RING_FROM:
        return R_OUT
    if f < SPIRE_FROM:
        return int(72 * M - (f - RING_FROM) * 800)
    return int(60 * M - (f - SPIRE_FROM) * 1100)


def r_in(f):
    return r_out(f) - (R_OUT - R_IN)


def sq(f):
    """The half side of floor f's stair square (one size: the narrowest
    drum, the spire's 50 m, still holds it)."""
    return SQ


def turns(f):
    return 1


def band_mats(f):
    b = f // 10
    return {5: ("pale", "tower"), 6: ("pale", "tower"), 7: ("bent", "tower"), 8: ("ring", "spire"), 9: ("spire", "ring")}.get(b, ("tower", "stone"))


def torn_cut(t, f):
    """How far out from the middle (mm, along the tear's dir) floor f is
    torn away by tear t, or None."""
    if f < t["f0"] or f > t["f1"]:
        return None
    mid = (t["f0"] + t["f1"]) / 2
    span = (t["f1"] - t["f0"]) / 2 + 0.5
    k = max(0.0, 1 - abs(f - mid) / span)
    return (t["depth"] + (1 - k) * 0.9) * 12 * 4 * M * K


def torn_keep(f):
    """keep(x, z) (floor f's own frame) for what the tears leave."""
    cuts = [(math.cos(t["dir"]), math.sin(t["dir"]), torn_cut(t, f)) for t in TEARS]
    cuts = [c for c in cuts if c[2] is not None]
    if not cuts:
        return lambda x, z: True
    return lambda x, z: all(dx * x + dz * z <= c for dx, dz, c in cuts)


def caved(f, x, z):
    """Whether (x, z) (floor f's frame) is on the side that caved in (the
    fall: CAVE's floors), clear of the stair's arrival and the landing spot."""
    c = CAVE
    if f <= c["f0"] or f > c["f1"]:
        return False
    s = sq(f)
    if math.hypot(x - s, z - s) < 9 * M or math.hypot(x - SPOT[0], z - SPOT[1]) < 8 * M:
        return False
    v = math.cos(c["dir"]) * x + math.sin(c["dir"]) * z + (h(int(x // 6000), int(z // 6000), f, 7) - 0.5) * 12 * M
    return v > 2 * M


def in_stair(f, x, z, margin=1 * M):
    """Whether (x, z) (floor f's frame) is over floor f's stair (its square
    ring of flights and landings), with a margin."""
    s, hw = sq(f), STAIR_W // 2 + margin
    if abs(x) > s + hw or abs(z) > s + hw:
        return False
    return abs(x) >= s - hw or abs(z) >= s - hw


def openings(f):
    """The drum's openings on floor f (4 and up): [(y0, y1, n, half)]:
    between y0 and y1 above the floor's level, n openings round, `half` of
    each slot's width (windows in the undercroft, arcades above, slits in
    the ringworks and the spire)."""
    b = f // 10
    if b == 0:
        return [(32 * M, 60 * M, 16, 0.12)]
    if b >= 8:
        return [(24 * M, 72 * M, 24 if b == 8 else 16, 0.12)]
    n = {1: 16, 2: 16, 3: 20, 4: 20, 5: 24, 6: 24, 7: 24}[b]
    hw = 0.26
    if b == 5:  # the galleries: taller arches
        return [(8 * M, 56 * M, n, hw), (56 * M, 70 * M, n, hw * 0.85), (70 * M, 78 * M, n, hw * 0.6), (78 * M, 83 * M, n, hw * 0.32)]
    # an arch, stepped: full width low, narrowing to its crown at ~72 m
    return [(16 * M, 44 * M, n, hw), (44 * M, 58 * M, n, hw * 0.85), (58 * M, 66 * M, n, hw * 0.6), (66 * M, 71 * M, n, hw * 0.32)]


def bent(f, y):
    """(the bent halls) the swell (mm, outward) and twist (rad) of floor f's
    wall at y over its level: a barrel's, none at the slabs."""
    if not (70 <= f < 80):
        return 0, 0.0
    sw = 6400 * K * (0.6 + 0.4 * math.sin(f * 1.3)) * math.sin(math.pi * min(1.0, y / FH))
    return int(sw), (f - 70 + y / FH) * 0.35


def wall_layer(f, y0, y1, name, n=0, half=0.0):
    keep = torn_keep(f)
    sw, tw = bent(f, (y0 + y1) / 2)
    lit = f >= RING_FROM and n
    ox = lean(f)

    def slot(x, z):
        if not n:
            return None
        a = math.atan2(z, x) + tw
        u = (a / TAU * n) % 1
        return int(a / TAU * n) if abs(u - 0.5) < half else None

    def k(x, z):
        if not keep(x, z):
            return False
        if slot(x, z) is not None:
            return False
        if caved(f, x, z) and h(int(x // G), int(z // G), f, int(y0 // (3 * M)), 12) < 0.22:
            return False
        return True

    m1, m2 = band_mats(f)
    base = level(f)
    for i, (x0, x1, z0, z1) in enumerate(ring_runs(r_in(f) + sw, r_out(f) + sw, k)):
        box(name, m1 if (i // 3) % 4 else m2, x0 + ox, base + y0, z0, x1 + ox, base + y1, z1)
    if lit:  # (the ringworks, the spire) a quarter of the slits lit wrong
        def kl(x, z):
            s = slot(x, z)
            return s is not None and keep(x, z) and h(s, f, 9) < 0.25
        for (x0, x1, z0, z1) in ring_runs(r_in(f) + sw + 1 * M, r_out(f) + sw - 1 * M, kl):
            box(name, "lamp", x0 + ox, base + y0, z0, x1 + ox, base + y1, z1)


out.append("\n# ---- the drum: floor by floor from floor 4 (388 m, the first span's top) to the roof ----")
for f in range(SPAN_TOP, FLOORS):
    opens = openings(f)
    spans = [(0, opens[0][0], 0, 0)] + [(o[0], o[1], o[2], o[3]) for o in opens] + [(opens[-1][1], level(f + 1) - level(f), 0, 0)]
    for (y0, y1, n, half) in spans:
        if 70 <= f < 80:  # the bent halls: in 8 m courses, each swollen and turned its own
            y = y0
            while y < y1:
                wall_layer(f, y, min(y1, y + 8 * M), f"wall-{f}", n, half)
                y += 8 * M
        else:
            wall_layer(f, y0, y1, f"wall-{f}", n, half)
roof_y = level(FLOORS)


# ------------------------------------------------------------------ stairs and slabs
def flights(f):
    """Floor f's stair (f >= 1): its flights and corner landings, as
    (kind, x0, z0, x1, z1, dir, y), in its own frame: from the north-east
    corner west, then south, east and north, round the square once a
    floor (twice from the last bent hall up, round a smaller one)."""
    hw = STAIR_W // 2
    base = level(f)
    s = sq(f)
    nf = 4 * turns(f)
    flight = STEPS // nf - 1
    q = (flight + 1) * RISE  # a flight and its landing
    corners = [(s, s), (-s, s), (-s, -s), (s, -s)]
    dirs = ["nx", "nz", "px", "pz"]
    parts = []
    for j in range(nf):
        i = j % 4
        cx, cz = corners[i]
        y = base + j * q
        # the landing at the corner the flight starts from (the floor's own
        # level at the first: the slab is there, but not over the stair's hole)
        parts.append(("landing", cx - hw, cz - hw, cx + hw, cz + hw, None, y, flight))
        nx, nz = corners[(i + 1) % 4]
        if dirs[i] in ("nx", "px"):
            x0, x1 = sorted((cx, nx))
            parts.append(("flight", x0 + hw, cz - hw, x1 - hw, cz + hw, dirs[i], y, flight))
        else:
            z0, z1 = sorted((cz, nz))
            parts.append(("flight", cx - hw, z0 + hw, cx + hw, z1 - hw, dirs[i], y, flight))
    return parts


def stair_hole(f, x, z):
    """Whether (x, z) (floor f's frame) is over the end of floor f's stair
    (its last flight, north up the east side): the slab above it left open."""
    hw = STAIR_W // 2
    s = sq(f)
    return s - hw <= x <= s + hw and s - hw - 15 * M <= z <= s + hw


def trunk_at(f):
    """The rootwork trunk's middle and half width on floor f, or None."""
    t = TRUNK
    if f < t["f0"] or f > t["f1"]:
        return None
    k = min(1.0, (f - t["f0"]) / 8)
    dx, dz = math.cos(t["dir"]), math.sin(t["dir"])
    off = (-12 * M + 28 * M * k) * K
    half = (10 - 4 * k) * M * K
    return (dx * off, dz * off, half)


def stair_broken(f):
    keep, keep2 = torn_keep(f), torn_keep(f + 1)
    d = lean(f + 1) - lean(f)
    for (kind, x0, z0, x1, z1, _, _, _) in flights(f):
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        if not all(keep(x, z) and keep2(x - d, z) for x, z in [(x0, z0), (x1, z1), (mx, mz)]):
            return True
    return False


def climb_at(f):
    """(where a tear took floor f's stair) a way up by a chain through a
    hole in the slab above: its middle (floor f's frame), on the side the
    tears left, clear of the stair; or None where the stair stands."""
    if not stair_broken(f):
        return None
    t = [t for t in TEARS if t["f0"] <= f <= t["f1"] or t["f0"] <= f + 1 <= t["f1"]][0]
    keep, keep2 = torn_keep(f), torn_keep(f + 1)
    d = lean(f + 1) - lean(f)
    rr = min(r_in(f), r_in(f + 1)) - 3 * M
    for k in range(40):
        a = t["dir"] + math.pi + (k + 1) // 2 * 0.06 * (1 if k % 2 else -1)
        x, z = rr * math.cos(a), rr * math.sin(a)
        if keep(x, z) and keep2(x - d, z) and not in_stair(f, x, z, 2 * M) and not in_stair(f + 1, x - d, z, 2 * M):
            return (x, z)
    return None


CLIMBS = {f: climb_at(f) for f in range(1, FLOORS)}
CLIMBS = {f: c for f, c in CLIMBS.items() if c}


def climb_hole(f, x, z):
    """Whether (x, z) (floor f's frame) is the hole of the climb from floor
    f - 1 below."""
    c = CLIMBS.get(f - 1)
    if not c:
        return False
    d = lean(f) - lean(f - 1)
    return abs(x + d - c[0]) < 1300 and abs(z - c[1]) < 1300


out.append("\n# ---- the slabs: floor 5 and up (floors 1 to 4 stand on the city file's decks), and the roof ----")
for f in range(SPAN_TOP + 1, FLOORS + 1):
    keep = torn_keep(f) if f < FLOORS else (lambda x, z: True)
    tr = trunk_at(f)
    d = lean(f) - lean(f - 1)
    # (a setback: the slab over the floor below's wall too, a terrace outside)
    ri = max(r_in(f), r_out(f - 1) + abs(d)) if r_out(f - 1) > r_out(f) else r_in(f)

    def sk(x, z, f=f, keep=keep, tr=tr, d=d):
        if not keep(x, z) or stair_hole(f - 1, x + d, z) or climb_hole(f, x, z):
            return False
        if tr and abs(x - tr[0]) < tr[2] + 2 * M and abs(z - tr[1]) < tr[2] + 2 * M:
            return False
        if caved(f, x, z):
            return False
        return True

    name = "roof" if f == FLOORS else f"slab-{f}"
    for (x0, x1, z0, z1) in ring_runs(0, ri, sk):
        box(name, "stone", x0 + lean(f), level(f) - SLAB, z0, x1 + lean(f), level(f), z1)

out.append("\n# ---- the stair inside each floor from floor 1: round a square, once a floor (twice from floor 79) ----")
for f in range(1, FLOORS):
    keep = torn_keep(f)
    keep2 = torn_keep(f + 1)
    ox, d = lean(f), lean(f + 1) - lean(f)
    for (kind, x0, z0, x1, z1, dr, y, flight) in flights(f):
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        if not all(keep(x, z) and keep2(x - d, z) for x, z in [(x0, z0), (x1, z1), (mx, mz)]):
            continue  # torn away with the wall (the chain up, CLIMBS)
        if kind == "landing":
            if y > level(f):
                box(f"stair-{f}", "flags", x0 + ox, y - 500, z0, x1 + ox, y, z1)
        else:
            stair(f"stair-{f}", "flags", x0 + ox, y, z0, x1 + ox, z1, dr, flight, RISE)
    # the last landing, at the next floor's level, where the slab is open
    s = sq(f)
    box(f"stair-{f}", "flags", s - STAIR_W // 2 + ox, level(f + 1) - 500, s - STAIR_W // 2, s + STAIR_W // 2 + ox, level(f + 1), s + STAIR_W // 2)

out.append("\n# ---- the chains up where a tear took the stair: a climb through a hole in the slab above ----")
for f, (cx, cz) in sorted(CLIMBS.items()):
    x, y0, y1 = cx + lean(f), level(f), level(f + 1) + 1500
    out.append(f"climb chain-{f} {int(x - 600)} {y0} {int(cz - 600)} {int(x + 600)} {y1} {int(cz + 600)}")
    for sx in (-1, 1):
        box(f"chain-{f}", "iron", x + sx * 1000 - 80, y0, cz - 80, x + sx * 1000 + 80, level(f + 1) - SLAB, cz + 80)

out.append("\n# ---- the kingdom's pentice roofs round the drum (floors 7 to 19) ----")
for f in range(7, 20):
    if f >= 10 and f % 2:
        continue
    for (lo, hi, r) in [(70 * M, 74 * M, 52 * M), (74 * M, 78 * M, 48 * M), (78 * M, 82 * M, 44 * M)]:
        for (x0, x1, z0, z1) in ring_runs(R_OUT, r - 41 * M + R_OUT, torn_keep(f), grid=4 * M):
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
    ln = (14 + h(i, 4) * 26) * M * K
    x0, z0 = r0 * math.cos(a), r0 * math.sin(a)
    x1, z1 = (r0 + ln) * math.cos(a), (r0 + ln) * math.sin(a)
    t = 2 * M
    box(f"branch-{i}", "timber", min(x0, x1) - t, y - t, min(z0, z1) - t, max(x0, x1) + t, y + t, max(z0, z1) + t)
    cr = (6 + h(i, 5) * 9) * M * K
    leaf = "leaf" if f < 28 else "flesh"
    box(f"crown-{i}", leaf, x1 - cr, y - cr * 0.6, z1 - cr, x1 + cr, y + cr * 0.9, z1 + cr)
    box(f"crown-{i}", leaf, x1 - cr * 0.6, y + cr * 0.9, z1 - cr * 0.6, x1 + cr * 0.6, y + cr * 1.4, z1 + cr * 0.6)

out.append("\n# ---- floating masonry where floors 30 to 38 were torn away ----")
TORN = TEARS[0]
for i in range(26):
    f = TORN["f0"] + int(h(i, 11) * (TORN["f1"] - TORN["f0"] + 1))
    a = TORN["dir"] + (h(i, 12) - 0.5) * 1.6
    r = R_OUT + (8 + h(i, 13) * 60) * M
    y = level(f) + (h(i, 14) - 0.3) * FH
    s = (4 + h(i, 15) * 10) * M
    x, z = r * math.cos(a), r * math.sin(a)
    box(f"float-{i}", "tower", x - s, y - s * 0.4, z - s * 0.7, x + s, y + s * 0.4, z + s * 0.7)

out.append("\n# ---- the fall: rubble heaped on floor 39 where the floors over it caved in ----")
c = CAVE
for i in range(-R_IN // (4 * M) - 1, R_IN // (4 * M) + 1):
    for j in range(-R_IN // (4 * M) - 1, R_IN // (4 * M) + 1):
        x0, z0 = i * 4 * M, j * 4 * M
        x1, z1 = x0 + 4 * M, z0 + 4 * M
        x, z = x0 + 2 * M, z0 + 2 * M
        if math.hypot(x, z) > R_IN - 2 * M:
            continue
        v = math.cos(c["dir"]) * x + math.sin(c["dir"]) * z
        if v < -6 * M or math.hypot(x - SQ, z - SQ) < 9 * M or in_stair(c["f0"], x, z):
            continue
        hh = (1 - math.hypot(x, z) / R_IN) * 40 * M + v * 0.5 + (h(i, j, 13) - 0.5) * 16 * M
        hh = int(hh // (2 * M)) * 2 * M
        if hh >= 2 * M:
            box("rubble-39", "tower", x0, level(c["f0"]), z0, x1, level(c["f0"]) + hh, z1)

out.append("\n# ---- the galleries' mezzanines (floors 50 to 59): a shelf round the inside, in six reaches ----")
for f in range(50, 60):
    keep = torn_keep(f)

    def mk(x, z, f=f, keep=keep):
        a = math.atan2(z, x)
        return keep(x, z) and ((a / TAU * 6 + f * 0.37) % 1) < 0.55 and not in_stair(f, x, z)

    for (x0, x1, z0, z1) in ring_runs(r_in(f) - 8 * M, r_in(f), mk):
        box(f"mezzanine-{f}", "pale", x0 + lean(f), level(f) + 47 * M, z0, x1 + lean(f), level(f) + 48 * M, z1)

out.append("\n# ---- the open side: masonry afloat where floors 52 to 72 were ripped away ----")
T2 = TEARS[1]
for i in range(80):
    f = T2["f0"] + int(h(i, 21) * (T2["f1"] - T2["f0"] + 1))
    a = T2["dir"] + (h(i, 22) - 0.5) * 2.2
    r = r_out(f) * 0.4 + (10 + h(i, 23) * 110) * M
    y = level(f) + (h(i, 24) - 0.3) * FH
    s = (4 + h(i, 25) * 14) * M
    x, z = r * math.cos(a) + lean(f), r * math.sin(a)
    mat = band_mats(f)[0] if h(i, 26) < 0.6 else "stone"
    box(f"float-open-{i}", mat, x - s, y - s * 0.4, z - s * 0.7, x + s, y + s * 0.4, z + s * 0.7)
    if h(i, 27) < 0.3:  # a broken arch's pier standing on it
        box(f"float-open-{i}", mat, x - 2 * M, y + s * 0.4, z - 2 * M, x + 2 * M, y + s * 0.4 + (10 + h(i, 28) * 20) * M, z + 2 * M)

out.append("\n# ---- the ringworks and the spire (floors 80 to 99): balconies of the dark stuff round the drum ----")
for f in range(RING_FROM, FLOORS):
    keep = torn_keep(f)
    for j, y in enumerate((12 * M, 44 * M, 76 * M)):
        def bk(x, z, f=f, j=j, keep=keep):
            return keep(x, z) and h(int((math.atan2(z, x) + math.pi) * 4), f, j, 5) < 0.8
        for (x0, x1, z0, z1) in ring_runs(r_out(f), r_out(f) + 8 * M, bk):
            box(f"balcony-{f}", band_mats(f)[1], x0 + lean(f), level(f) + y - 1 * M, z0, x1 + lean(f), level(f) + y, z1)

out.append("\n# ---- the boss's chamber on the roof: a dome over the stair's head, lit wrong through its slots ----")
ox = lean(FLOORS)
RD = r_out(FLOORS - 1) + 1 * M
k = 0
while True:
    y = k * 2 * M
    if y >= RD * 1.3:
        break
    r1 = RD * math.sqrt(max(0.0, 1 - (y / (RD * 1.3)) ** 2))
    r0 = max(0, r1 - 3 * M) if k < 1 or y + 2 * M < RD * 1.3 else 0

    def dk(x, z, y=y):
        u = (math.atan2(z, x) / TAU * 12) % 1
        return not (2 * M < y < RD * 0.75 and abs(u - 0.5) < 0.2)

    def dl(x, z, y=y):
        a = math.atan2(z, x)
        u = (a / TAU * 12) % 1
        return 2 * M < y < RD * 0.75 and abs(u - 0.5) < 0.2 and h(int(a / TAU * 12), 71) < 0.3

    for (x0, x1, z0, z1) in ring_runs(r0, r1, dk):
        box("crown", "spire", x0 + ox, roof_y + y, z0, x1 + ox, roof_y + y + 2 * M, z1)
    for (x0, x1, z0, z1) in ring_runs(r0 + 1 * M, r1 - 1 * M, dl):
        box("crown", "lamp", x0 + ox, roof_y + y, z0, x1 + ox, roof_y + y + 2 * M, z1)
    k += 1

out.append("\n# ---- the ribbon: an arcaded band of wall climbing on past the roof into the sky ----")
RIB = 4 * M
base = roof_y - 4 * FH
for j in range(RIBBON):
    y = base + j * RIB
    a0 = 1.9 + j * 0.004
    rr = r_out(FLOORS - 1) + 4 * M + j * 40
    lx = lean(min(FLOORS, max(0, (y - OFFSET) // FH)))
    n = max(8, int(1.32 * rr / RIB))
    for s in range(n):
        u = (s / n * 7) % 1
        if j > 20 and j % 40 > 6 and abs(u - 0.5) < 0.3:
            continue  # its arcades
        a = a0 + s / n * 1.32
        x, z = rr * math.cos(a) + lx, rr * math.sin(a)
        box(f"ribbon-{j // 40}", band_mats(60)[0], x - RIB / 2, y, z - RIB / 2, x + RIB / 2, y + RIB, z + RIB / 2)
RIB_TOP = base + RIBBON * RIB

out.append("""
# ---- named places ----
# you on Hall Square in front of the fountain, facing south over the canal to the
# Tower; (the Tower's world, 2026-12-19) your opponent (body 2) at the far
# gate of the Pit's ring, the 1v1 sunk into the south quarter (tools/tower-pit.py)""")
out.append(f"anchor player 0 160 {175 * M + 22 * M} 0")  # (the moat 175 m out since the Tower was widened, 2026-12-20)
out.append("anchor clone 3000 -8600 -267000 0")

print("\n".join(out))
print(f"{count} boxes (blocks, steps counted)", file=sys.stderr)
