#!/usr/bin/env python3
"""The Tower greybox (game/models/tower.txt): writes the plan.

A coarse, no-combat level to feel the Tower's size on foot: the walled
town at its foot (about 880 m across), the bailey, and the Broken tower's
drum, 96 m across, as empty 96 m floors up to floor 40 (3.84 km, the top
of the cloud deck). Its layout follows the locked coarse model, the
diorama "The Tower, coarse" (project files tower/diorama/index.html,
variant II. Broken, 4 m cells there, mm here).

Ways up: the outer spiral stair round floors 0 to 6 (three turns, it ends
at a door into floor 7), and inside every floor a stair hugging the wall,
one turn a floor, through a hole in the slab above. The page's fly key
(tower mode) is the fast way.

Run: python3 tools/tower-plan.py > game/models/tower.txt
"""

import math

TAU = 2 * math.pi
M = 1000  # mm in a metre

# ---- the tower ----
FLOORS = 40          # floors 0..39; the roof is floor 40's slab
FH = 96 * M          # a floor's height
R_OUT = 48 * M       # the drum's outer face
R_IN = 44 * M        # its inner face
SLAB = 2 * M         # a floor's slab, under its level
G = 2 * M            # the wall's and slab's grid

STAIR_R = 40 * M     # the inner stair's middle
STAIR_W = 4 * M      # each step's square
RISE = 250           # a step's rise (mm), under Move's 0.3 m step
STEPS = FH // RISE   # 384 steps a floor, one turn
STAIR_A0 = 0.0       # where each floor's stair starts (east), and ends a turn on

# the outer spiral round floors 0..6 (the diorama's: 3 turns, to floor 7)
SPIRAL_TURNS = 3
SPIRAL_TOP = 7 * FH
SPIRAL_R = 56 * M
SPIRAL_W = 8 * M
SPIRAL_A0 = math.pi / 2  # it starts (and ends) at the north, by the door

# Broken's events inside floors 0..39: the second tear (floors 30..38,
# facing 3.8 rad, deepest at 34) and the rootwork's trunk (floors 19..37)
TORN = dict(f0=30, f1=38, dir=3.8, depth=0.35)
TRUNK = dict(f0=19, f1=38, dir=3.8)

# ---- the town ----
TOWN_R = 432 * M     # the city wall's inner face
BAILEY = (92 * M, 97 * M, 56 * M)

FIELD = 640 * M
GROUND_CELL = 8 * M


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


def box(name, mat, x0, y0, z0, x1, y1, z1, one=True, cut=0):
    """A box; one block when `one` (its block size its size)."""
    global count
    x0, y0, z0, x1, y1, z1 = (int(round(v)) for v in (x0, y0, z0, x1, y1, z1))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    bx, by, bz = (x1 - x0, y1 - y0, z1 - z0) if one else one
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {bx} {by} {bz} 0 {cut}")
    count += 1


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
out.append("""# The Tower greybox (docs/superpowers/specs/2026-12-17-tower-greybox.md):
# the town at the tower's foot and the Broken tower's drum as empty floors
# up to the top of the cloud deck, to walk and feel its size. No fighting.
# Written by tools/tower-plan.py (run it again, don't edit this by hand);
# the lines are the field's (`place.txt`'s header says them). The server
# builds this plan for a page that asks for the tower (`/?tower=1`), in
# its own arenas (`{data}/arenas-tower`).
#
# Units: millimetres; x east, y up, z north. The tower stands at the
# middle; the town's gate is north; the sea (the page's backdrop) west.
# You come in outside the north gate, facing south up the main street.

plan 1""")
out.append(f"field {-FIELD} -3000 {-FIELD} {FIELD} {FLOORS * FH + 60 * M} {FIELD}")
out.append("""
material grass   earth  grass  92 124 58    18 1300
material earth   earth  earth  116 92 62    14 1600
material cobble  stone  cobble 122 117 109  16 2400
material plaster stone  flag   185 169 142  8  1800
material plaster2 stone flag   168 151 122  8  1800
material roof    stone  flag   123 63 44    10 1900
material roof2   stone  flag   142 74 48    10 1900
material stone   stone  ashlar 125 119 108  9  2500
material dome    stone  flag   87 99 107    8  2500
material band1   stone  ashlar 138 130 115  9  2500
material band1b  stone  ashlar 119 112 95   9  2500
material band2   stone  ashlar 127 124 110  9  2500
material band2b  stone  ashlar 107 106 92   9  2500
material band3   stone  ashlar 111 106 114  9  2500
material band3b  stone  ashlar 93 88 100    9  2500
material stair   stone  flag   167 157 138  8  2500
material timber  timber grain  90 66 48     14 600
material leaf    timber grass  63 110 44    20 400
material sick    timber grass  140 154 62   20 400
material flesh   timber grass  168 131 138  20 900
""")
for m in ["cobble", "plaster", "plaster2", "roof", "roof2", "stone", "dome", "band1", "band1b", "band2", "band2b", "band3", "band3b", "stair"]:
    out.append(f"matter {m} 3000 300 3000 1000 3 0")
for m in ["timber", "leaf", "sick", "flesh"]:
    out.append(f"matter {m} 3000 300 3000 1000 3 0")
out.append("matter grass 0 0 0 100 0 3500")
out.append("matter earth 0 0 0 100 0 3500")

out.append("""
# the ground: flat through the town, gentle rises outside its wall
ground 8000 -3000 96000 3000 23 grass earth 40000 300""")
out.append(f"flat {-TOWN_R - 16 * M} {-TOWN_R - 16 * M} {TOWN_R + 16 * M} {TOWN_R + 16 * M} 0 40000")


# ------------------------------------------------------------------ tower
def band_mats(f):
    b = f // 10
    return {0: ("plaster", "stone"), 1: ("band1", "band1b"), 2: ("band2", "band2b"), 3: ("band3", "band3b")}[b]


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
    """The wall's openings on floor f: [(y0, y1, n, half)]: between y0 and
    y1 above the floor's level, n openings round, `half` of each slot's
    width (as the diorama: windows in the undercroft, arcades above)."""
    b = f // 10
    if b == 0:
        return [(32 * M, 60 * M, 16, 0.12)]
    n = {1: 16, 2: 16, 3: 20}[b]
    hw = 0.26
    # an arch, stepped: full width low, narrowing to its crown at ~72 m
    return [(16 * M, 44 * M, n, hw), (44 * M, 58 * M, n, hw * 0.85), (58 * M, 66 * M, n, hw * 0.6), (66 * M, 71 * M, n, hw * 0.32)]


DOORS = [
    # (floor, angle, half width mm, y0, y1 above the floor): the ground door
    # north, under the bailey's gate; the spiral's door into floor 7
    (0, math.pi / 2, 7 * M, 0, 14 * M),
    (7, SPIRAL_A0, 6 * M, 0, 8 * M),
]


def wall_layer(f, y0, y1, name, n=0, half=0.0):
    keep = torn_keep(f)
    doors = [d for d in DOORS if d[0] == f and d[3] < y1 and d[4] > y0]

    def k(x, z):
        if not keep(x, z):
            return False
        a = math.atan2(z, x)
        if n and abs(((a / TAU * n) % 1) - 0.5) < half:
            return False
        for d in doors:
            if angle_in(a, d[1], d[2] / R_OUT):
                return False
        return True

    m1, m2 = band_mats(f)
    base = f * FH
    for i, (x0, x1, z0, z1) in enumerate(ring_runs(R_IN, R_OUT, k)):
        box(f"{name}", m1 if (i // 3) % 4 else m2, x0, base + y0, z0, x1, base + y1, z1)


def door_split(f, y0, y1):
    """The heights where floor f's doors start and end, inside y0..y1."""
    cuts = {y0, y1}
    for d in DOORS:
        if d[0] == f:
            for y in (d[3], d[4]):
                if y0 < y < y1:
                    cuts.add(y)
    return sorted(cuts)


def stair_hole(x, z):
    """Whether (x, z) is over the last steps of a floor's stair (the slab
    above them left open)."""
    d = math.hypot(x, z)
    if not (STAIR_R - STAIR_W * 0.9 <= d <= STAIR_R + STAIR_W * 0.9):
        return False
    a = math.atan2(z, x)
    back = (STAIR_A0 - a) % TAU  # how far before the stair's end
    return back < TAU * 34 / STEPS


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


out.append("\n# ---- the tower: its drum, floor by floor ----")
for f in range(FLOORS):
    opens = openings(f)
    # the solid courses under the openings, the openings' courses, the
    # solid courses over them (each split where a door starts or ends)
    spans = [(0, opens[0][0], 0, 0)] + [(o[0], o[1], o[2], o[3]) for o in opens] + [(opens[-1][1], FH, 0, 0)]
    for (y0, y1, n, half) in spans:
        cuts = door_split(f, y0, y1)
        for a, b in zip(cuts, cuts[1:]):
            wall_layer(f, a, b, f"wall-{f}", n, half)
    # the slab at the floor's level (floor 0: the ground), and the roof
    if f > 0:
        keep = torn_keep(f)
        tr = trunk_at(f)

        def sk(x, z, keep=keep, tr=tr):
            if not keep(x, z) or stair_hole(x, z):
                return False
            if tr and abs(x - tr[0]) < tr[2] + 2 * M and abs(z - tr[1]) < tr[2] + 2 * M:
                return False
            return True

        m1, m2 = band_mats(f)
        for (x0, x1, z0, z1) in ring_runs(0, R_IN, sk):
            box(f"slab-{f}", m2, x0, f * FH - SLAB, z0, x1, f * FH, z1)
# the roof: floor 40's slab, with the stair's hole, and a parapet
roof_y = FLOORS * FH
for (x0, x1, z0, z1) in ring_runs(0, R_IN, lambda x, z: not stair_hole(x, z)):
    box("roof", "band3b", x0, roof_y - SLAB, z0, x1, roof_y, z1)
for (x0, x1, z0, z1) in ring_runs(R_IN, R_OUT, lambda x, z: True):
    box("parapet", "band3", x0, roof_y, z0, x1, roof_y + 1400, z1)

out.append("\n# ---- the stair inside each floor: one turn a floor, round the wall ----")
for f in range(FLOORS):
    for i in range(STEPS):
        a = STAIR_A0 + TAU * (i + 0.5) / STEPS
        x, z = STAIR_R * math.cos(a), STAIR_R * math.sin(a)
        y = f * FH + RISE * (i + 1)
        if not torn_keep(f)(x, z) or not torn_keep(f + 1)(x, z):
            continue  # torn away with the wall (a gap to cross by air)
        hw = STAIR_W / 2
        box(f"step-{f}", "stair", x - hw, y - 500, z - hw, x + hw, y, z + hw)

out.append("\n# ---- the outer spiral, round floors 0 to 6, to the door into floor 7 ----")
n_steps = SPIRAL_TOP // RISE
for i in range(n_steps):
    a = SPIRAL_A0 + TAU * SPIRAL_TURNS * (i + 0.5) / n_steps
    x, z = SPIRAL_R * math.cos(a), SPIRAL_R * math.sin(a)
    y = RISE * (i + 1)
    hw = SPIRAL_W / 2
    box("spiral", "stair", x - hw, y - 600, z - hw, x + hw, y, z + hw)
# its landing through the door onto floor 7
ax, az = math.cos(SPIRAL_A0), math.sin(SPIRAL_A0)
box("spiral-landing", "stair", -6 * M, SPIRAL_TOP - 1500, R_IN - 4 * M, 6 * M, SPIRAL_TOP, SPIRAL_R + 4 * M)
# piers under it to the ground
for k in range(SPIRAL_TURNS * 8):
    a = SPIRAL_A0 + TAU * (k + 0.5) / 8
    i = int((k + 0.5) / 8 / SPIRAL_TURNS * n_steps)
    y = RISE * (i + 1) - 600
    if y < 20 * M:
        continue
    x, z = (SPIRAL_R + 2.5 * M) * math.cos(a), (SPIRAL_R + 2.5 * M) * math.sin(a)
    box("spiral-pier", "stone", x - 1500, -500, z - 1500, x + 1500, y, z + 1500)

out.append("\n# ---- the kingdom's pentice roofs round the drum (floors 7 to 19) ----")
for f in range(7, 20):
    if f >= 10 and f % 2:
        continue
    for (lo, hi, r) in [(70 * M, 74 * M, 60 * M), (74 * M, 78 * M, 56 * M), (78 * M, 82 * M, 52 * M)]:
        for (x0, x1, z0, z1) in ring_runs(R_OUT, r, torn_keep(f), grid=4 * M):
            box(f"pentice-{f}", "roof", x0, f * FH + lo, z0, x1, f * FH + hi, z1)

out.append("\n# ---- the rootwork: an old tree grown up through floors 19 to 38 ----")
for f in range(TRUNK["f0"], TRUNK["f1"] + 1):
    tx, tz, half = trunk_at(f)
    mat = "timber" if f < 26 else ("sick" if f < 30 else "flesh")
    box(f"trunk-{f}", mat if f >= 30 else "timber", tx - half, f * FH - SLAB - 1, tz - half, tx + half, (f + 1) * FH - SLAB, tz + half)
# branches out of the arcades with crowns, sickening with height
for i in range(40):
    f = 19 + int(h(i, 1) ** 0.8 * 12)
    a = h(i, 2) * TAU
    y = f * FH + (24 + h(i, 3) * 40) * M
    r0 = R_IN - 2 * M
    ln = (14 + h(i, 4) * 26) * M
    x0, z0 = r0 * math.cos(a), r0 * math.sin(a)
    x1, z1 = (r0 + ln) * math.cos(a), (r0 + ln) * math.sin(a)
    t = 2 * M
    box(f"branch-{i}", "timber", min(x0, x1) - t, y - t, min(z0, z1) - t, max(x0, x1) + t, y + t, max(z0, z1) + t)
    cr = (6 + h(i, 5) * 9) * M
    leaf = "leaf" if f < 24 else ("sick" if f < 28 else "flesh")
    box(f"crown-{i}", leaf, x1 - cr, y - cr * 0.6, z1 - cr, x1 + cr, y + cr * 0.9, z1 + cr)
    box(f"crown-{i}", leaf, x1 - cr * 0.6, y + cr * 0.9, z1 - cr * 0.6, x1 + cr * 0.6, y + cr * 1.4, z1 + cr * 0.6)

out.append("\n# ---- floating masonry where floors 30 to 38 were torn away ----")
for i in range(26):
    f = TORN["f0"] + int(h(i, 11) * (TORN["f1"] - TORN["f0"] + 1))
    a = TORN["dir"] + (h(i, 12) - 0.5) * 1.6
    r = R_OUT + (8 + h(i, 13) * 60) * M
    y = f * FH + (h(i, 14) - 0.3) * FH
    s = (4 + h(i, 15) * 10) * M
    x, z = r * math.cos(a), r * math.sin(a)
    box(f"float-{i}", band_mats(f)[0], x - s, y - s * 0.4, z - s * 0.7, x + s, y + s * 0.4, z + s * 0.7)

# ------------------------------------------------------------------ the foot
out.append("\n# ---- the accreted towers round the foot ----")
for i in range(6):
    a = i / 6 * TAU + h(i, 21) * 0.5
    if angle_in(a, math.pi / 2, 0.5):
        a += 0.9  # keep the north way to the door clear
    dist = 76 * M
    tr = (8 + h(i, 22) * 4) * M
    hf = 1.5 + h(i, 23) * (9 if i % 3 == 0 else 4)
    top = int(hf * FH)
    cx, cz = dist * math.cos(a), dist * math.sin(a)
    mat = "plaster" if i % 2 else "plaster2"
    seg = 48 * M
    y = 0
    while y < top:
        y1 = min(top, y + seg)
        box(f"accreted-{i}", mat, cx - tr, y, cz - tr * 0.55, cx + tr, y1, cz + tr * 0.55)
        box(f"accreted-{i}", mat, cx - tr * 0.55, y, cz - tr, cx + tr * 0.55, y1, cz + tr)
        y = y1
    roof = "roof" if i % 3 == 0 else "dome"
    for k, s in enumerate([1.05, 0.8, 0.55, 0.3]):
        box(f"accreted-{i}-top", roof, cx - tr * s, top + k * tr * 0.4, cz - tr * s, cx + tr * s, top + (k + 1) * tr * 0.4, cz + tr * s)

out.append("\n# ---- the bailey wall, gate north ----")
b0, b1, bh = BAILEY
for (x0, x1, z0, z1) in ring_runs(b0, b1, lambda x, z: not angle_in(math.atan2(z, x), math.pi / 2, 11 * M / b0), grid=4 * M):
    box("bailey", "stone", x0, 0, z0, x1, bh, z1)
for (x0, x1, z0, z1) in ring_runs(b0, b1, lambda x, z: angle_in(math.atan2(z, x), math.pi / 2, 11 * M / b0), grid=4 * M):
    box("bailey-gate", "stone", x0, 32 * M, z0, x1, bh, z1)

out.append("\n# ---- the town: houses between ring streets and eight radial ones ----")
rr = 27.0
ring_no = 0
while rr < 104:
    ring = int(rr)
    n = int(TAU * rr / 6)
    for k in range(n):
        a = k / n * TAU + (ring % 2) * 0.05
        if abs(((a / TAU * 8) % 1) - 0.5) > 0.46:
            continue  # the radial streets
        if angle_in(a, math.pi / 2, 0.06) or angle_in(a, -math.pi / 2, 0.04) or angle_in(a, 0, 0.04) or angle_in(a, math.pi, 0.04):
            continue  # the main streets, wider
        if h(ring, k, 1) < 0.12:
            continue  # a yard, a square
        hx, hz = math.cos(a) * rr * 4 * M, math.sin(a) * rr * 4 * M
        w = (1 + int(h(ring, k, 2) * 2)) * 4 * M + 2 * M
        d = (1 + int(h(ring, k, 3) * 2)) * 4 * M + 2 * M
        big = h(ring, k, 4) < 0.05
        ht = (7 + int(h(ring, k, 5) * 5)) * 4 * M if big else (2 + int(h(ring, k, 6) * 3) - (1 if rr > 80 else 0)) * 4 * M
        wm = "plaster" if h(ring, k, 7) < 0.5 else "plaster2"
        rm = "roof" if h(ring, k, 8) < 0.5 else "roof2"
        along_x = abs(math.cos(a)) < 0.7
        nm = f"house-{ring_no}-{k}"
        box(nm, "stone" if big else wm, hx - w, 0, hz - d, hx + w, ht, hz + d)
        span = w if along_x else d
        steps = max(1, int(span // (2 * M)))
        for s in range(steps):
            inset = s * span / steps
            y0 = ht + s * 2 * M
            if along_x:
                box(nm, rm, hx - w - 600 + inset, y0, hz - d - 600, hx + w + 600 - inset, y0 + 2 * M, hz + d + 600)
            else:
                box(nm, rm, hx - w - 600, y0, hz - d - 600 + inset, hx + w + 600, y0 + 2 * M, hz + d + 600 - inset)
        if big:
            top = ht + steps * 2 * M
            dr = min(w, d) + 3 * M
            for s in range(4):
                q = dr * (1 - s / 4)
                box(nm, "dome", hx - q, top + s * dr * 0.35, hz - q, hx + q, top + (s + 1) * dr * 0.35, hz + q)
    rr += 6.5
    ring_no += 1

out.append("\n# ---- the main streets, cobbled: north to the gate, and the cross ----")
box("street-n", "cobble", -7 * M, -100, 100 * M, 7 * M, 100, TOWN_R + 20 * M)
box("street-s", "cobble", -5 * M, -100, -TOWN_R, 5 * M, 100, -100 * M)
box("street-e", "cobble", 100 * M, -100, -5 * M, TOWN_R, 100, 5 * M)
box("street-w", "cobble", -TOWN_R, -100, -5 * M, -100 * M, 100, 5 * M)

out.append("\n# ---- the city wall and its towers, gate north ----")
gate_half = 13 * M / TOWN_R
wr0, wr1 = TOWN_R, TOWN_R + 6 * M
for (x0, x1, z0, z1) in ring_runs(wr0, wr1, lambda x, z: not angle_in(math.atan2(z, x), math.pi / 2, gate_half), grid=4 * M):
    box("city-wall", "stone", x0, 0, z0, x1, 28 * M, z1)
for (x0, x1, z0, z1) in ring_runs(wr0, wr1, lambda x, z: angle_in(math.atan2(z, x), math.pi / 2, gate_half), grid=4 * M):
    box("city-gate", "stone", x0, 20 * M, z0, x1, 28 * M, z1)
for k in range(20):
    a = k / 20 * TAU + 0.08
    cx, cz = math.cos(a) * (TOWN_R + 3 * M), math.sin(a) * (TOWN_R + 3 * M)
    box(f"wall-tower-{k}", "stone", cx - 9 * M, 0, cz - 9 * M, cx + 9 * M, 44 * M, cz + 9 * M)
    for s, q in enumerate([10, 7, 4, 1.5]):
        box(f"wall-tower-{k}", "roof", cx - q * M, 44 * M + s * 4 * M, cz - q * M, cx + q * M, 48 * M + s * 4 * M, cz + q * M)

out.append("""
# ---- named places ----
# you outside the north gate, facing south up the main street to the
# tower; the dog (body 2) at the gate; the rack beside it""")
out.append(f"anchor player 0 0 {TOWN_R + 40 * M} 0")
out.append(f"anchor clone 4000 0 {TOWN_R + 30 * M} 3142")

print("\n".join(out))
import sys
print(f"{count} boxes", file=sys.stderr)
