#!/usr/bin/env python3
"""The statues of Shellshock's floor of the Tower (game/models/yard-statues.txt).

Ed, 2026-12-23: humanoid and angelic figures all round the floor, as the old
yard had them, with the motifs of the town at the Tower's foot: angels on the
tops of things, saints in niches to pray at, figures in the garden, nymphs
over small fountains. The figures and their carving are tools/tower-statues.py's
(and, through it, tools/yard-statues.py's); where they stand is laid out here
on tools/yard-wheel.py's plan. Read after yard-wheel.txt and yard-floor.txt
(place.rs), whose oldstone, gilt, iron and moss it uses.

    python3 tools/wheel-statues.py [grain] > game/models/yard-statues.txt

`grain` multiplies the voxels the figures are carved in (1: 40 mm close by).
Needs numpy and scipy.
"""
import math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "tower-statues.py")).read()
T = {"__file__": os.path.join(HERE, "tower-statues.py"), "__name__": "tower_statues"}
exec(compile(_src[:_src.index("# ---- the city's sites")], "tower-statues.py", "exec"), T)
T["CARVES"][:] = []  # (the town's holes; nothing here stands in them)
angel, nude, saint, royal, nymph, place, merge = (T[k] for k in ("angel", "nude", "saint", "royal", "nymph", "place", "merge"))
_ns = T["_ns"]
GRAIN = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0

DECK, GARDEN, R_IN = 3000, -3500, 76000
BAY = math.pi / 8
GAPS = (math.pi / 4, math.pi, 7 * math.pi / 4)
AXES = [k * math.pi / 2 for k in range(4)]
DIAG = [math.pi / 4 + k * math.pi / 2 for k in range(4)]
out, tally = [], {}
RENAME = {"gold": "gilt"}


def h(*a):
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def adiff(a, b):
    d = (a - b) % (2 * math.pi)
    return min(d, 2 * math.pi - d)


def box(name, mat, x0, y0, z0, x1, y1, z1, big=4000):
    v = [int(round(a)) for a in (x0, y0, z0, x1, y1, z1)]
    if min(v[3] - v[0], v[4] - v[1], v[5] - v[2]) < 20:
        return
    out.append(f"box {name} {mat} {' '.join(map(str, v))} {min(big, v[3] - v[0])} {min(big, v[4] - v[1])} {min(big, v[5] - v[2])} 0 0")
    tally[name] = tally.get(name, 0) + 1


def cells_out(name, cells, gv):
    for mat, cs in cells.items():
        for b in merge(cs):
            x0, y0, z0, x1, y1, z1 = (int(v) * gv - gv // 2 for v in b)
            # (one block, however big: no joints drawn between its boxes)
            out.append(f"box {name} {RENAME.get(mat, mat)} {x0} {y0} {z0} {x1} {y1} {z1} 48000 48000 48000 0 0")
            tally[name] = tally.get(name, 0) + 1


def figure(name, make, x, y, z, face, scale, gv=40, wear=0.12, tilt=(0, 0, 0), keep=None, centre=False):
    """make(h) -> a figure, carved at (x, y, z), looking along the angle `face`
    (atan2(z, x), as the plan's), `gv` mm voxels"""
    gv = int(round(gv * GRAIN / 20)) * 20
    f = make(gv / scale / 1.8)
    yaw = math.degrees(math.atan2(math.cos(face), math.sin(face)))
    y = round(y / gv) * gv + gv // 2
    seed = int(h(x, z, y) * 1000)
    if centre:  # a part alone, turned about the feet it hasn't got: brought back over (x, z)
        root = T["Rm"](0, yaw, 0) @ T["Rm"](*tilt)
        mid = np.concatenate([np.concatenate(v) for v in f.pts.values()]).mean(0) @ root.T * scale
        x, z = x - mid[0], z - mid[2]
    cells_out(name, place(f, (x, y, z), yaw, scale, gv, tilt=tilt, wear=wear, seed=seed, keep=keep), gv)


def solid(name, x, y, z, face, half, high, deep, fn, gv=100, back=0):
    """a thing built square to `face` on a grid: fn(u, v, w) -> material name
    index arrays; u across, v up, w out from (x, y, z), mm"""
    c, s = math.cos(face), math.sin(face)
    r = math.hypot(half, deep + back) + gv
    n = int(r // gv) + 1
    ax = np.arange(-n, n + 1) * gv
    ox, oz = round(x / gv) * gv, round(z / gv) * gv
    X, Z = np.meshgrid(ax + ox, ax + oz, indexing="ij")
    w = (X - x) * c + (Z - z) * s
    u = -(X - x) * s + (Z - z) * c
    cells = {}
    for v in np.arange(gv / 2, high, gv):
        got = fn(u, v, w)
        for mat, m in got:
            m = m & (abs(u) <= half) & (w <= deep) & (w >= -back)
            j = int(math.floor((y + v) / gv))
            for a, b in np.argwhere(m):
                cells.setdefault(mat, {})[(int(round((ax[a] + ox) / gv)), j, int(round((ax[b] + oz) / gv)))] = 1
    seen = set()
    fin = {}
    for mat, cs in reversed(list(cells.items())):  # the later laid wins
        fin[mat] = set(cs) - seen
        seen |= set(cs)
    for mat, cs in fin.items():
        for b in merge(cs):
            x0, y0, z0, x1, y1, z1 = (int(v) * gv - gv // 2 for v in b)
            box(name, mat, x0, y0 + gv // 2, z0, x1, y1 + gv // 2, z1)


def drum(name, x, z, y0, y1, r, mat="oldstone"):
    m = round(r * 0.62 / 20) * 20
    e = round(r * 0.84 / 20) * 20
    for a, b in ((r, m), (m, r), (e, e)):
        box(name, mat, x - a, y0, z - b, x + a, y1, z + b)


def pedestal(x, z, y, high, r=480):
    """a round-shouldered pedestal: a moulded foot, a drum, a moulded cap"""
    x, z = round(x / 20) * 20, round(z / 20) * 20
    drum("pedestal", x, z, y - 60, y + 140, r + 180)
    drum("pedestal", x, z, y + 140, y + 220, r + 80)
    drum("pedestal", x, z, y + 220, y + high - 160, r)
    drum("pedestal", x, z, y + high - 160, y + high - 80, r + 80)
    drum("pedestal", x, z, y + high - 80, y + high, r + 160)


at = lambda a, r, u=0: (math.cos(a) * r - math.sin(a) * u, math.sin(a) * r + math.cos(a) * u)
SAINTS = (("woman", "pray"), ("man", "bless"), ("woman", "orant"), ("man", "pray"), ("woman", "mourn"), ("man", "mourn"))
ARM_L = ("lower-left-arm", "left-hand", "left-fingers")
ARM_R = ("lower-right-arm", "right-hand", "right-fingers")


def a_saint(k, halo=True, mat="statue", lost=()):
    body, pose = SAINTS[k % len(SAINTS)]
    return lambda g: saint(g, body, pose, mat=mat, halo=halo, lost=lost)


def an_angel(k, mat="bronze", spread=0.8, quiet=False):
    body = "woman" if k % 3 else "man"
    pose = ("orant", "pray", "bless")[k % 3] if quiet else ("victory", "orant")[k % 4 == 3]
    return lambda g: angel(g, mat=mat, spread=spread, pose=pose, body=body, broken=0.4 if k % 5 == 4 else 0)


def a_nude(k, lost=()):
    return lambda g: nude(g, "man" if k % 2 else "woman", "contra" if k % 2 else "pudica", lost=lost)


# ---- the garden: a nymph over a small fountain on each diagonal, figures among the trees
for i, a in enumerate(DIAG):
    x, z = at(a, 28400)
    x, z, y = round(x / 100) * 100, round(z / 100) * 100, GARDEN

    def basin(u, v, w):
        d = np.hypot(u, w)
        ang8 = np.cos(((np.arctan2(w, u) + math.pi / 8) % (math.pi / 4)) - math.pi / 8)
        d = d * ang8  # eight-sided
        rim = (d > 1450) & (d <= 1700) if v < 500 else (d > 1350) & (d <= 1800) if v < 600 else d < 0
        return [("water", (d <= 1450) & (v < 400) & (v > 300)), ("oldstone", (d <= 1450) & (v < 300)), ("oldstone", rim), ("oldstone", (d <= 1900) & (v < 100))]
    solid("fountain", x, y, z, 0, 2000, 600, 2000, basin, back=2000)
    pedestal(x, z, y + 300, 1300, 380)
    s, gv = 1.15, int(round(40 * GRAIN / 20)) * 20
    figure("nymph", lambda g: nymph(g)[0], x, y + 1600, z, a + math.pi, s)
    _, mouth = nymph(gv / s / 1.8)
    fx, fz = math.cos(a + math.pi), math.sin(a + math.pi)
    for k in range(12):  # the stream out of her jar
        t0, t1 = k / 12, (k + 1) / 12
        my = y + 1600 + mouth[1] * s
        o = mouth[2] * s + 60 + 330 * math.sqrt(t0)
        px, pz = x + fx * o - fz * -mouth[0] * s, z + fz * o + fx * -mouth[0] * s
        box("stream", "water", px - 25, my + (y + 400 - my) * t1 ** 1.4, pz - 25, px + 25, my + (y + 400 - my) * t0 ** 1.4, pz + 25)
for k in range(16):
    a = (k + 0.5) * math.pi / 8 + (0.05 if k % 2 else -0.05)
    x, z = at(a, 30100 if k % 4 in (0, 3) else 23300)
    lost = (ARM_L, (), ARM_R, ())[k % 4] if k % 3 == 0 else ()
    pedestal(x, z, GARDEN, 900 + 300 * (k % 2), 420)
    face = a + math.pi if k % 4 in (0, 3) else a
    figure("garden-figure", a_nude(k // 2, lost) if k % 2 else a_saint(k // 2, halo=False, lost=lost), x, GARDEN + 900 + 300 * (k % 2), z, face, 1.15, wear=0.2)

# ---- the plinth: a bronze angel either side of every bridge's outer end, a king and a queen by each door of the keep
for k, a in enumerate(AXES):
    for sd in (-1, 1):
        x, z = at(a, 33000, sd * 2850)
        pedestal(x, z, DECK, 1300, 430)
        figure("bridge-angel", an_angel(2 * k + (sd > 0), spread=0.6, quiet=True), x, DECK + 1300, z, a, 1.3)
        x, z = at(a, 16900, sd * 3900)
        pedestal(x, z, DECK, 1100, 700)
        figure("royal", lambda g, sd=sd: royal(g, sd > 0), x, DECK + 1100, z, a, 1.9, gv=60, wear=0.1)

# ---- the keep: saints standing on corbels between its windows, storey on storey; angels on the turrets
for s in (1, 2, 3):
    for k in range(12):
        a = k * math.pi / 6
        if (k + s) % 2 or any(adiff(a, g) < 0.2 for g in DIAG):
            continue
        y = DECK + 6000 * s + 1500
        for (o, t0, t1, w) in ((300, -500, -300, 260), (520, -300, -120, 380), (760, -120, 0, 480)):
            x, z = at(a, 15300 + o / 2)
            drum("corbel", round(x / 20) * 20, round(z / 20) * 20, y + t0, y + t1, w)
        x, z = at(a, 15300 + 420)
        figure("keep-saint", a_saint(k + s), x, y, z, a, 1.35, gv=60, wear=0.1)
for k, a in enumerate(DIAG):
    x, z = at(a, 15000)
    figure("turret-angel", an_angel(k, spread=1.0), x, 45000 - 150, z, a, 2.1, gv=80, wear=0)

# ---- the cloister: figures on its parapet over the columns, looking out on the field; two at each stair's foot
for k in range(24):
    a = (k + 0.5) * 2 * math.pi / 24
    if k % 2 or any(adiff(a, g) * 38000 < 2600 for g in AXES + DIAG):
        continue
    x, z = at(a, 38120)
    pedestal(x, z, DECK + 900, 420, 330)
    figure("cloister-saint", a_saint(k // 2) if k % 4 else an_angel(k // 2, mat="statue", spread=0.5, quiet=True), x, DECK + 1320, z, a, 1.15)
for k, a in enumerate(AXES):
    for sd in (-1, 1):
        x, z = at(a, 45300, sd * 2500)
        pedestal(x, z, 0, 1100, 450)
        figure("stair-saint", a_saint(2 * k + (sd > 0), halo=False), x, 1100, z, a, 1.2, wear=0.2)

# ---- the field: an angel on every shrine's roof, a saint in its arches; a figure by each grove's tree
for b in range(16):
    a = (b + 0.5) * BAY
    c, s = math.cos(a), math.sin(a)
    if b % 2:
        x, z = round(c * 50500 / 20) * 20, round(s * 50500 / 20) * 20
        drum("pedestal", x, z, 5500, 6000, 340)
        figure("shrine-angel", an_angel(b // 2), x, 6000, z, a + math.pi, 1.45)
        # the faces of the shrine that look in to the keep and out to the wall
        f = round((a + math.pi) / (math.pi / 2)) * math.pi / 2
        for q in (0, 1):
            fc = f + q * math.pi
            px, pz = x + math.cos(fc) * 1840, z + math.sin(fc) * 1840
            ex, ez = abs(math.cos(fc)) * 300 + abs(math.sin(fc)) * 620, abs(math.sin(fc)) * 300 + abs(math.cos(fc)) * 620
            box("altar", "oldstone", px - ex, 320, pz - ez, px + ex, 900, pz + ez)
            box("altar", "oldstone", px - ex - 60, 900, pz - ez - 60, px + ex + 60, 980, pz + ez + 60)
            figure("shrine-saint", a_saint(b // 2 + 3 * q), px, 980, pz, fc, 0.98)
    else:
        x, z = at(a - 0.075, 47600)
        pedestal(x, z, 0, 1300, 480)
        figure("grove-figure", a_nude(b // 2, ARM_R if b % 6 == 0 else ()), x, 1300, z, a + math.pi, 1.3, wear=0.2)

# ---- the gallery: a shrine in the Tower's wall between every pair of great arches, a place to pray
n = 0
for k in range(16):
    a = k * BAY
    if any(adiff(a, g) * R_IN < 6500 for g in GAPS):
        continue
    x, z = at(a, R_IN + 100)

    def niche(u, v, w):
        w = -w  # out from the wall is toward the middle
        au = abs(u)
        got = [("oldstone", (w < 1500) & (v < 200)), ("oldstone", (w < 1150) & (v >= 200) & (v < 400) & (au < 1650)),
               ("oldstone", (w < 850) & (v >= 400) & (v < 1200) & (au < 1100)), ("oldstone", (w < 950) & (v >= 1200) & (v < 1300) & (au < 1200))]
        if v >= 400:
            hi = 4300
            ring = np.hypot(u, v - hi) if v > hi else au
            jamb = (ring >= 1100) & (ring < 1600)
            got.append(("oldstone", jamb & (w < (900 if v < 700 or hi - 300 < v < hi else 700))))
            got.append(("bronze", (ring < 1100) & (w < 200) & (v >= 1300)))
            if v > hi:
                got.append(("gilt", (ring < 1100) & (ring > 800) & (w < 300)))
        peak = 5900 + (1900 - au) * 0.55
        if v > 5800:
            got.append(("oldstone", (v < peak) & (w < 850)))
        return got
    solid("wall-shrine", x, DECK, z, a, 1900, 7000, 0, niche, back=1600)
    px, pz = at(a, R_IN - 420)
    figure("wall-saint", a_saint(n), px, DECK + 1300, pz, a + math.pi, 1.55, wear=0.1)
    for i in range(7):  # the votive bank before the altar
        cx, cz = at(a, R_IN - 1080 - 90 * h(n, i), (i - 3) * 330)
        ht = 90 + int(h(n, i, 2) * 8) * 20
        box("votive", "gilt", cx - 30, DECK + 400, cz - 30, cx + 30, DECK + 400 + ht, cz + 30)
        out.append(f"anchor wick-{100 + n}-{i} {int(cx)} {DECK + 430 + ht} {int(cz)} 0")
    cx, cz = at(a, R_IN - 1300)
    out.append(f"anchor candle-{100 + n} {int(cx)} {DECK + 900} {int(cz)} 0")
    n += 1

# ---- the arcade: angels along its cornice; a king or a queen either side of every spoke's end
standing = {}
for l in open(os.path.join(HERE, "..", "game", "models", "yard-wheel.txt")):
    if l.startswith("box gallery-arch "):
        w = l.split()
        cx, cz, top = (int(w[3]) + int(w[6])) / 2, (int(w[5]) + int(w[8])) / 2, int(w[7])
        i = int(((math.atan2(cz, cx) % (2 * math.pi)) / (2 * math.pi) * 128))
        standing[i] = max(standing.get(i, 0), top)
for k in range(32):
    a = (k + 0.5) * 2 * math.pi / 32
    if min(standing.get((4 * k + 1) % 128, 0), standing.get((4 * k + 2) % 128, 0)) < 13600 or k % 2:
        continue
    x, z = at(a, 69500)
    pedestal(x, z, 13600, 500, 520)
    figure("arcade-angel", an_angel(k // 2, mat="bronze" if k % 4 else "statue", spread=1.0), x, 14100, z, a + math.pi, 2.0, gv=80, wear=0)
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4
    for sd in (-1, 1):
        x, z = at(a, 70700, sd * 2700)
        pedestal(x, z, DECK, 1200, 520)
        figure("spoke-guard", an_angel(k + 1, mat="statue", spread=0.35, quiet=True) if k % 2 else (lambda g, sd=sd: royal(g, sd > 0)), x, DECK + 1200, z, a + math.pi, 1.35)

print("""# The statues of Shellshock's floor (Ed, 2026-12-23): angels on the tops,
# saints in niches, nymphs over the garden's fountains, kings and queens at the
# doors. Written by tools/wheel-statues.py: rerun it, don't edit by hand.
material statue stone ice 206 200 184 3 2700
material bronze stone ice 84 136 112 4 8800
material water stone water 46 74 82 4 1000
matter statue 2000 250 2000 1000 4 0
matter bronze 0 0 0 1200 0 0
matter water 3000 300 3000 1000 3 0
soft water""")
print("\n".join(out))
print(sum(tally.values()), "boxes", dict(sorted(tally.items(), key=lambda t: -t[1])), file=sys.stderr)
