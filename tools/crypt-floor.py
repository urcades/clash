#!/usr/bin/env python3
"""The Mausoleum: a second melee deathmatch floor of the Tower
(game/models/crypt.txt, a whole place).

Ed, 2026-12-19: both melee floors stay, as deathmatch arenas chosen or
taken in turn. The Pillar Hall becomes a mausoleum: pillars that are
graves, the dead interred in them, faces moulded into the stone, saints'
enclosures, and many angel and skeletal statues that can be mistaken for
an opponent; gothic, haunting. Ported from the town-map diorama's floor B
(project files tower/town-map/src/floor.py, pillar_hall()), metres there,
millimetres here, the same layout:

  the ossuary shaft in the middle (r < 7 m) down to a floor of bones 12 m
    below, its parapet a ring of skulls, a stepped bowl round it, four
    skeletal sentinels on the steps
  burial pillars on a 9 m grid out to the hall's wall (r 58 m), 14 m tall:
    loculi (sealed or broken open, a skull showing), a face larger than
    life on each side with tear-tracks, a band of weeping faces and an
    angel's head at the capital; under each hole in the vault a pillar has
    fallen, its drums along the floor and its dead spilled
  sarcophagi and statues (saints, angels, mourners, skeletons) between the
    pillars, at a body's height
  four saints' enclosures (north, south, east, west, r 40 to 51 m) behind
    iron grilles: the saint on a plinth, candles banked before it, a
    reliquary, weapon racks and stands as offerings, angels at the gate
  the hall's wall of loculi with eight doorways, a gallery 5.4 m up round
    its inside with mourners and angels on its balustrade, four stairs
  the vault at 14 m, broken where pillars fell, iron crowns of candles
  out past the wall to the Tower's: a graveyard, stelae and cypresses
  the Tower's arched wall and torn ceiling (tools/tower_shell.py), and the
    `tower-floor` anchor: floor 13, the one over the King's Guard's

Run: python3 tools/crypt-floor.py > game/models/crypt.txt
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tower_shell  # noqa: E402
from tower_shell import R_OUT  # noqa: E402

import numpy as np  # noqa: E402

# (2026-12-23) the carving: the wheel's statues' tools (and, through them, the
# town's figures, carved from the fighters' own bodies), and the wheel's ironwork,
# ivy and weeds. Both files' helpers only, up to where each lays its own place out
HERE = os.path.dirname(os.path.abspath(__file__))


def borrow(name, until):
    path = os.path.join(HERE, name)
    env = {"__file__": path, "__name__": "borrowed"}
    src = open(path).read()
    argv, sys.argv = sys.argv, [name]
    exec(compile(src[:src.index(until)], name, "exec"), env)
    sys.argv = argv
    return env


S = borrow("wheel-statues.py", "# ---- the garden: a nymph")
Y = borrow("yard-wheel.py", "# ---------------------------------------------------------------- header")
merge = S["merge"]

FLOOR = 13
LIFT = FLOOR * 96 * 1000 + 4000
FIELD = 84000
BOTTOM = -12000      # the shaft's floor of bones
TAU = 2 * math.pi
SPRING = 9.6        # the arches' springing (m)
RH, HH = 58.0, 14.0  # the hall's wall (m), the pillars' and vault's height (m)

out = S["out"]       # (the figures and the ironwork write to the same plan)
Y["out"] = out
Y["box"].__globals__["out"] = out
Y["CUT_R"] = -1       # (nothing of theirs cuts the ground)
count = 0
solids = []  # (x0, z0, x1, z1) mm of every box standing in a body's way


def clear(x, z, r=900):
    """whether a body stands free at (x, z) m on the floor"""
    x, z = mm(x), mm(z)
    return not any(a - r < x < c + r and b - r < z < d + r for (a, b, c, d) in solids)


def mm(v):
    return int(round(v * 1000))


def raw_box(name, mat, x0, y0, z0, x1, y1, z1, bx=1500, by=1000, bz=1500, cut=0):
    """a box in mm"""
    global count
    x0, x1 = sorted((int(x0), int(x1)))
    y0, y1 = sorted((int(y0), int(y1)))
    z0, z1 = sorted((int(z0), int(z1)))
    if x1 <= x0 or y1 <= y0 or z1 <= z0:
        return
    out.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {min(bx, x1 - x0)} {min(by, y1 - y0)} {min(bz, z1 - z0)} 0 {cut}")
    count += 1
    if y0 < 2200 and y1 > 0:
        solids.append((x0, z0, x1, z1))


# the diorama's materials, as the game's
MAT = {"grave": "grave", "marble": "marble", "saint": "statue", "stone2": "oldstone", "bone": "bone",
       "soot": "dark", "gold": "gold", "candle": "wax", "rubble": "rock", "flags": "flags", "iron": "iron",
       "bronze": "bronze", "water": "water", "hollow": "hollow", "bark": "bark", "ivy": "ivy", "weed": "weed", "moss": "moss", "timber": "timber", "ladder": "ladder-iron", "leaf": "leaf", "towerstone": "towerstone"}


class Out:
    """the diorama's Out: boxes in metres, named by what they are"""
    def __init__(self):
        self.n = 0
        self.part = "crypt"

    def box(self, x0, y0, z0, x1, y1, z1, mat, flag=0, dist=0):
        self.n += 1
        m = MAT[mat]
        # small carving (faces, ribs, candles) in small blocks; masonry in big ones
        # (a small piece is one block: it goes whole when it is broken)
        small = max(abs(x1 - x0), abs(z1 - z0)) < 1.2
        raw_box(self.part, m, mm(x0), mm(y0), mm(z0), mm(x1), mm(y1), mm(z1), bx=4000 if small else 1500, by=4000 if small else 1000, bz=4000 if small else 1500)


def h(*a):
    """the diorama's hash (common.py), so the layout is the diorama's"""
    x = 0
    for v in a:
        x = (x * 1000003 + int(v * 7919) + 0x9E3779B9) & 0xFFFFFFFF
        x ^= x >> 15
        x = (x * 0x2C1B3C6D) & 0xFFFFFFFF
        x ^= x >> 12
    return (x & 0xFFFFFF) / 0x1000000


def ang(x, z):
    return math.atan2(z, x) % TAU


def adiff(a, b):
    d = (a - b) % TAU
    return min(d, TAU - d)


def raster(O, cell, x0, x1, z0, z1, fn):
    """fn(x, z) -> tuple of (y0, y1, mat) per cell centre, or (); equal runs along x merged"""
    nz = int(math.ceil((z1 - z0) / cell))
    nx = int(math.ceil((x1 - x0) / cell))
    for j in range(nz):
        za = z0 + j * cell
        zc = za + cell / 2
        run = None
        for i in range(nx + 1):
            xa = x0 + i * cell
            v = tuple(fn(xa + cell / 2, zc) or ()) if i < nx else None
            if run is not None and v == run[1]:
                continue
            if run is not None and run[1]:
                for (y0, y1, m) in run[1]:
                    O.box(run[0], y0, za, xa, y1, za + cell, m)
            run = (xa, v)


FACES = [(1, 0), (0, 1), (-1, 0), (0, -1)]
ANGLE = [0, math.pi / 2, math.pi, -math.pi / 2]  # the way each of FACES looks, as wheel-statues' `face`


# ---- the faces carved in the stone: a relief as heights over a wall, cut on
# a grid; every one the face of somebody, asleep, crying, or calling out ----
def relief(x, y, age=0.5, mouth=0.0, eyes=0.0, hood=1.0, turn=0.0):
    """how far the face stands out at (x, y): x across, half a face wide at 1,
    y up, the chin at -1.3 and the crown at 1.25; arrays. (height, dark)"""
    g = lambda d, w: np.exp(-(d / w) ** 2)
    jaw = np.where(y < 0, 1 - 0.34 * np.clip(-y / 1.35, 0, 1.2) ** 1.6, 1.0)
    X = (x + turn * 0.12 * np.sqrt(np.clip(1 - x * x, 0, 1))) / jaw
    ax = np.abs(X)
    r2 = X ** 2 + (y / 1.33) ** 2
    d = 0.86 * np.sqrt(np.clip(1 - r2, 0, 1)) ** 0.8
    inside = r2 < 1
    d = d + 0.22 * g(y - 0.34 + 0.16 * ax, 0.1) * g(ax - 0.4, 0.34)          # the brow
    d = d - (0.42 + 0.14 * age) * g(ax - 0.42, 0.25) * g(y - 0.1, 0.17)            # the sockets
    d = d + (0.2 - 0.32 * eyes) * g(ax - 0.4, 0.17) * g(y - 0.05, 0.09)          # the lids, shut, or gone
    d = d - 0.07 * g(ax - 0.4, 0.2) * g(y + 0.03, 0.035)                         # the lashes' line
    t = np.clip((0.3 - y) / 0.62, 0, 1)
    nose = np.where((y < 0.3) & (y > -0.34), (0.16 + 0.42 * t) * g(X, 0.12 + 0.09 * t), 0)
    d = d + nose - 0.1 * g(y + 0.38, 0.05) * g(X, 0.2)
    d = d + 0.11 * g(ax - 0.58, 0.2) * g(y + 0.12, 0.14)                         # the cheekbones
    d = d - 0.2 * age * g(ax - 0.55, 0.2) * g(y + 0.52, 0.24)                    # the cheeks fallen in
    d = d - 0.08 * age * g(ax - 0.3 - 0.35 * (-y - 0.3), 0.05) * (y < -0.25) * (y > -0.85)  # lines from the nose down
    d = d + 0.16 * g(y + 0.55, 0.06) * g(X, 0.27) + 0.18 * g(y + 0.73, 0.07) * g(X, 0.22)
    d = d - 0.24 * g(y + 0.635, 0.035) * g(X, 0.33)
    gape = (X / 0.25) ** 2 + ((y + 0.68) / (0.08 + 0.3 * mouth)) ** 2 < 1 if mouth > 0 else np.zeros_like(d, bool)
    d = np.where(gape, 0.12, d)
    d = d + 0.14 * g(X, 0.24) * g(y + 1.05, 0.15)                                # the chin
    dark = (gape | ((eyes > 0.6) & (((ax - 0.4) / 0.17) ** 2 + ((y - 0.08) / 0.1) ** 2 < 1))) & inside
    d = np.where(inside, np.clip(d, 0.08, 2), 0)
    if hood > 0:  # a veil drawn round it, in folds
        q = x ** 2 / 1.32 ** 2 + ((y - 0.02) / 1.62) ** 2
        rim = (~inside | (r2 > 0.93)) & (q < 1) & ((y > -1.2) | (ax < 2))
        fold = 0.5 + 0.12 * np.cos(9 * np.arctan2(x, y + 2.2) * 3) + 0.22 * hood * np.clip(1 - np.abs(np.sqrt(np.clip(r2, 0, 4)) - 1.12) / 0.2, 0, 1)
        d = np.where(rim, np.maximum(d, fold), d)
    return d, dark


def carve(half, cell, deep, seed, **kw):
    """a face as boxes, m, in its own frame: u across, v up from the chin's
    foot, w out of the wall: (material, u0, v0, w0, u1, v1, w1)"""
    nu, nv = int(1.36 * half / cell) + 1, int(3.3 * half / cell) + 1
    u = (np.arange(-nu, nu) + 0.5) * cell
    v = (np.arange(0, nv) + 0.5) * cell
    U, V = np.meshgrid(u, v, indexing="ij")
    d, dark = relief(U / half, V / half - 1.62, **kw)
    # rain has eaten it: a slow noise takes a little off, and a crack or a corner
    n = np.vectorize(lambda a, b: S["_ns"]["vnoise"](a, b, seed, 7, seed))(np.arange(2 * nu)[:, None], np.arange(nv)[None, :])
    d = d * half * deep / 0.9 - np.clip(n - 0.62, 0, 1) * half * 0.3 * (d > 0)
    k = np.round(d / cell).astype(int)
    k = np.where((d > 0) & (k < 1), 1, k)
    # the hollows (sockets, the cheeks, under the nose and the lip) are dark
    # with what the rain has left in them: it reads as a face from far off
    soft = S["T"]["ndimage"].gaussian_filter(np.where(d > 0, d, 0.2 * half), 0.17 * half / cell)
    low = (d - soft < -0.045 * half) & (d > 0)
    cells = {"marble": set(), "hollow": set(), "soot": set()}
    for i, j in np.argwhere(k > 0):
        for w in range(k[i, j]):
            top = w == k[i, j] - 1
            cells["soot" if dark[i, j] and top else "hollow" if low[i, j] and top else "marble"].add((int(i), int(j), int(w)))
    got = []
    for m, cs in cells.items():
        for b in merge(cs):
            a = [float(q) for q in b]
            got.append((m, (a[0] - nu) * cell, a[1] * cell, a[2] * cell, (a[3] - nu) * cell, a[4] * cell, a[5] * cell))
    # tears: a line of black from each eye down the cheek and on down the wall
    if kw.get("mouth", 0) < 0.5:
        for sd in (-1, 1):
            i = int((sd * 0.42 * half) / cell + nu)
            top = int((1.62 - 0.02) * half / cell)
            for j in range(top, int(0.35 * half / cell), -1):
                if h(seed, sd, j // 4) < 0.85 and 0 <= i < 2 * nu and k[i, j] > 0:
                    got.append(("soot", (i - nu) * cell, j * cell, (k[i, j]) * cell, (i - nu + 1) * cell, (j + 1) * cell, k[i, j] * cell + 0.02))
    # (the tears' cells one over another at the same depth: one long box)
    return got


def on_wall(O, boxes, x, z, y, f, off, turn=0.0):
    """relief boxes on the wall `off` m out from (x, z) that faces FACES[f], their foot at y"""
    fx, fz = FACES[f]
    px, pz = -fz, fx
    for (m, u0, v0, w0, u1, v1, w1) in boxes:
        xs = (x + px * u0 + fx * (off + w0), x + px * u1 + fx * (off + w1))
        zs = (z + pz * u0 + fz * (off + w0), z + pz * u1 + fz * (off + w1))
        O.box(min(xs), y + v0, min(zs), max(xs), y + v1, max(zs), m)


BIG = [carve(0.8, 0.08, 0.8, 11 + i, **kw) for i, kw in enumerate([
    dict(age=0.3), dict(age=1.0), dict(age=0.6, mouth=0.9, eyes=1.0), dict(age=0.8, turn=1.0), dict(age=0.4, mouth=0.35, turn=-1.0), dict(age=1.0, eyes=1.0)])]
SMALL = [carve(0.27, 0.06, 0.9, 31 + i, **kw) for i, kw in enumerate([dict(age=0.4), dict(age=1.0, mouth=0.8, eyes=1.0), dict(age=0.8)])]
WELL = carve(2.2, 0.15, 0.62, 5, age=1.0, eyes=1.0, mouth=0.7)


# ---- the figures ----
S["POSES"] = S["T"]["POSES"]
S["POSES"].update({
    # standing as a fighter stands, waiting (the ones taken for an opponent)
    "wait": {"head": (6, 12, 0), "upper-left-arm": (-14, 0, 8), "lower-left-arm": (-46, 0, 0), "upper-right-arm": (-22, 0, -6), "lower-right-arm": (-62, 0, 6), "left-leg": (-14, 0, 4), "right-leg": (10, 0, -4)},
    # hands over the face
    "weep": {"head": (30, 0, 0), "neck": (10, 0, 0), "torso": (6, 0, 0), "upper-left-arm": (-62, 0, -12), "upper-right-arm": (-62, 0, 12),
             "lower-left-arm": (-128, 0, -14), "lower-right-arm": (-128, 0, 14)},
    # laid out on a tomb's lid, the hands on the breast
    "lie": {"upper-left-arm": (-10, 0, 4), "upper-right-arm": (-10, 0, -4), "lower-left-arm": (-96, 0, -38), "lower-right-arm": (-96, 0, 38)},
})
Fig = S["T"]["Fig"]


def shrouded(g, pose="weep", mat="statue", body="woman"):
    """a figure under a sheet: no face to it, only where one would be"""
    f = Fig(body, pose, g)
    f.flesh(mat, thicken={"torso": 2, "hips": 2, "upper-left-arm": 2, "upper-right-arm": 2, "lower-left-arm": 2, "lower-right-arm": 2, "head": 1, "neck": 2})
    f.skirt(mat, 20, 1080, (290, 250), (190, 135), z0=20, folds=13, depth=0.11)
    f.ellipsoid(mat, (0, 1640, 0), (122, 170, 138), "head")
    f.ellipsoid(mat, (0, 1450, -20), (235, 130, 135), "torso")
    f.mantle(mat, 160, 1500, 250, 380)
    return f


def dead(g, pose="wait", mat="statue", body="skeleton", lost=()):
    f = Fig(body, pose, g)
    f.flesh(mat, lost)
    return f


def statue(kind, x, z, y, look, scale=1.0, gv=40, seed=0, wear=0.16, tilt=(0, 0, 0), mat=None):
    """one figure, metres; `look` the angle it faces"""
    T = S["T"]
    r = h(x, z, seed)
    lost = ((), (), S["ARM_L"], S["ARM_R"], ("head", "neck"))[int(r * 5)]
    make = {
        "saint": lambda g: S["a_saint"](int(r * 60), halo=r < 0.6, mat="statue", lost=lost if "head" not in lost or not r < 0.6 else ())(g),
        "headless": lambda g: T["saint"](g, "woman", "orant", mat="statue", halo=False, lost=("head", "neck")),
        "angel": lambda g: T["angel"](g, mat="statue", spread=0.25 + 0.5 * h(x, z, 4), pose=("weep", "mourn", "pray", "orant")[int(h(x, z, 5) * 4)], body="woman" if r < 0.7 else "man", broken=0.5 if h(x, z, 6) < 0.4 else 0, wreath=False),
        "shroud": lambda g: shrouded(g, ("weep", "mourn", "pray", "rest")[int(h(x, z, 7) * 4)]),
        "point": lambda g: shrouded(g, "point"),
        "nude": lambda g: S["a_nude"](int(r * 10), lost)(g),
        "royal": lambda g: T["royal"](g, r < 0.5),
        "skeleton": lambda g: dead(g, ("wait", "guard", "rest", "pray")[int(h(x, z, 8) * 4)]),
        "man": lambda g: dead(g, ("wait", "guard")[int(h(x, z, 9) * 2)], "statue", "man" if r < 0.6 else "woman"),
        "effigy": lambda g: T["royal"](g, True, "statue") if r < 0.25 else T["saint"](g, "man" if r < 0.6 else "woman", "lie", halo=False),
    }[kind]
    # (the carver knows only its own materials: the stone is named after)
    S["RENAME"] = {"statue": mat or ("bone" if kind == "skeleton" else "statue")}
    S["figure"](f"figure-{kind}", make, x * 1000, y * 1000, z * 1000, look, scale, gv=gv, wear=wear, tilt=tilt)
    # (it stands in a body's way: the spawns keep off it)
    q = int(450 * scale)
    solids.append((mm(x) - q, mm(z) - q, mm(x) + q, mm(z) + q))


def to_well(x, z):
    return math.atan2(-z, -x)


def skulls(O, x, z, y, n, wide, seed):
    """a drift of the dead: skulls with their eyes, long bones between"""
    for k in range(n):
        a, r = h(seed, k, 1) * TAU, wide * math.sqrt(h(seed, k, 2))
        px, pz = x + math.cos(a) * r, z + math.sin(a) * r
        lift = max(0.0, 0.22 * (1 - r / wide) * (n > 8))
        if h(seed, k, 3) < 0.55:
            skull(O, px, y + lift, pz, int(h(seed, k, 4) * 4))
        else:
            al = h(seed, k, 5) < 0.5
            O.box(px - (0.22 if al else 0.04), y + lift, pz - (0.04 if al else 0.22), px + (0.22 if al else 0.04), y + lift + 0.06, pz + (0.04 if al else 0.22), "bone")


def skull(O, x, y, z, f, s=1.0):
    fx, fz = FACES[f % 4]
    px, pz = -fz, fx

    def b(u0, y0, v0, u1, y1, v1, m):
        xs = [x + (px * u + fx * v) * s for u, v in ((u0, v0), (u1, v1))]
        zs = [z + (pz * u + fz * v) * s for u, v in ((u0, v0), (u1, v1))]
        O.box(min(xs), y + y0 * s, min(zs), max(xs), y + y1 * s, max(zs), m)
    b(-0.1, 0.06, -0.12, 0.1, 0.24, 0.1, "bone")
    b(-0.08, 0.1, -0.16, 0.08, 0.22, -0.12, "bone")
    b(-0.06, 0.0, -0.02, 0.06, 0.06, 0.1, "bone")
    b(-0.08, 0.12, 0.1, -0.02, 0.18, 0.12, "soot")
    b(0.02, 0.12, 0.1, 0.08, 0.18, 0.12, "soot")


n_wick = 0


BY_DAY = 0.9  # how much of a bank of candles' light is left at noon: the vault is dark enough to need it


def candles(O, x, z, y, n, wide, seed, light=True):
    """a bank of candles burnt to all heights, their wax run together"""
    global n_wick
    n_wick += 1
    O.box(x - wide * 0.7, y, z - wide * 0.7, x + wide * 0.7, y + 0.03, z + wide * 0.7, "candle")
    for k in range(n):
        a, r = h(seed, k) * TAU, wide * math.sqrt(h(seed, k, 1))
        px, pz = round((x + math.cos(a) * r) * 50) / 50, round((z + math.sin(a) * r) * 50) / 50
        top = y + 0.08 + 0.32 * h(seed, k, 2) ** 2
        O.box(px - 0.03, y, pz - 0.03, px + 0.03, top, pz + 0.03, "candle")
        if h(seed, k, 3) < 0.7:
            anchor(f"wick-{n_wick}-{k}", px, top + 0.03, pz)
    if light:
        anchor(f"candle-{n_wick}", x, y + 0.5, z, BY_DAY)


def grave_pillar(O, x, z, i, j):
    """a burial pier: a stepped foot, four shafts at its corners, the dead in
    niches between them; on the side toward the well a face larger than life,
    and small ones crying under the capital"""
    B = O.box
    face_to = max(range(4), key=lambda f: -(FACES[f][0] * x + FACES[f][1] * z))
    for (r, y0, y1) in ((1.6, 0, 0.32), (1.46, 0.32, 0.6), (1.34, 0.6, 0.86)):
        B(x - r, y0, z - r, x + r, y1, z + r, "grave")
    B(x - 1.0, 0.86, z - 1.0, x + 1.0, HH, z + 1.0, "grave")
    for sx in (-1, 1):  # the shafts, each two boxes crossed
        for sz in (-1, 1):
            cx, cz = x + sx * 1.08, z + sz * 1.08
            B(cx - 0.2, 0.86, cz - 0.12, cx + 0.2, SPRING, cz + 0.12, "grave")
            B(cx - 0.12, 0.86, cz - 0.2, cx + 0.12, SPRING, cz + 0.2, "grave")
            for (r, y0, y1) in ((0.27, 0.86, 1.0), (0.24, 4.42, 4.54)):
                B(cx - r, y0, cz - r, cx + r, y1, cz + r, "grave")
    for (r, y0, y1) in ((1.34, SPRING - 0.7, SPRING - 0.5), (1.44, SPRING - 0.5, SPRING - 0.25), (1.56, SPRING - 0.25, SPRING)):
        B(x - r, y0, z - r, x + r, y1, z + r, "grave")
    for f, (fx, fz) in enumerate(FACES):
        px, pz = -fz, fx

        def plate(u0, y0, u1, y1, d0, d1, m):
            xs = [x + fx * (1.0 + d) + px * u for u, d in ((u0, d0), (u1, d1))]
            zs = [z + fz * (1.0 + d) + pz * u for u, d in ((u0, d0), (u1, d1))]
            B(min(xs), y0, min(zs), max(xs), y1, max(zs), m)
        # the niches' stone frame: three shelves deep, two across
        plate(-0.05, 0.86, 0.05, 4.4, 0, 0.2, "grave")
        for row in range(4):
            plate(-0.9, 1.1 + row * 1.1, 0.9, 1.22 + row * 1.1, 0, 0.22, "grave")
        for row in range(3):
            for sd in (-1, 1):
                y0, k = 1.22 + row * 1.1, h(i, j, fx + 2, fz + 3, row, sd)
                c = sd * 0.47
                a, b = c - 0.42, c + 0.42
                if k < 0.5:  # open: the dark, an arch's shoulders, somebody
                    plate(a, y0, b, y0 + 0.98, 0, 0.02, "soot")
                    for e in (a, b - 0.14):
                        plate(e, y0 + 0.8, e + 0.14, y0 + 0.98, 0.02, 0.18, "grave")
                    if k < 0.36:
                        fxz = f
                        skull(O, x + fx * 1.14 + px * (c - 0.12), y0, z + fz * 1.14 + pz * (c - 0.12), fxz, 1.15)
                        plate(c + 0.08, y0, c + 0.36, y0 + 0.07, 0.06, 0.13, "bone")
                        plate(c + 0.02, y0 + 0.07, c + 0.34, y0 + 0.13, 0.04, 0.1, "bone")
                    if k < 0.1:
                        plate(c + 0.1, y0 - 0.36, c + 0.17, y0 + 0.06, 0.23, 0.28, "bone")  # an arm out over the edge
                else:  # sealed: a slab, cracked, a small sign on it
                    plate(a, y0, b, y0 + 0.98, 0, 0.1, "saint" if k < 0.62 else "stone2")
                    if k < 0.8:
                        plate(c - 0.03, y0 + 0.25, c + 0.03, y0 + 0.78, 0.1, 0.12, "soot")
                        plate(c - 0.14, y0 + 0.55, c + 0.14, y0 + 0.61, 0.1, 0.12, "soot")
                    else:
                        t = 0.3 + 0.4 * h(i, j, row, sd)
                        for q in range(5):
                            plate(a + q * 0.168, y0 + t + 0.05 * int(h(q, i, j) * 5), a + (q + 1) * 0.168, y0 + t + 0.03 + 0.05 * int(h(q, i, j) * 5), 0.1, 0.12, "soot")
        kind = h(i, j, 77)
        if f == face_to:
            on_wall(O, BIG[int(kind * len(BIG))], x, z, 4.85, f, 0.98)
        else:  # a blind lancet pair
            for u in (-0.84, -0.06, 0.72):
                plate(u, 4.8, u + 0.12, 7.0, 0, 0.12, "grave")
            for sd in (-1, 1):
                for q in range(4):
                    e = 0.1 * (q + 1)
                    c = sd * 0.39
                    plate(c - 0.34, 7.0 + q * 0.16, c - 0.34 + e * 0.8, 7.16 + q * 0.16, 0, 0.12, "grave")
                    plate(c + 0.34 - e * 0.8, 7.0 + q * 0.16, c + 0.34, 7.16 + q * 0.16, 0, 0.12, "grave")
        on_wall(O, SMALL[int(h(i, j, f, 3) * len(SMALL))], x, z, SPRING - 1.5, f, 1.0)
    if h(i, j, 88) < 0.3:
        fx, fz = FACES[face_to]
        candles(O, x + fx * 1.5, z + fz * 1.5, 0.32, 9, 0.2, i * 31 + j)


def rib(O, x, z, f, to):
    """half an arch from the pier at (x, z) toward FACES[f], out to `to` (0..1)
    of the half span: whole at 1, a broken stub under it"""
    fx, fz = FACES[f]
    n = 14
    for k in range(int(n * to)):
        s0, s1 = 1.0 + 3.5 * k / n, 1.0 + 3.5 * (k + 1) / n
        s = 3.5 * (k + 0.5) / n
        y = SPRING + 3.85 * math.sqrt(25 - (5 - s) ** 2) / 4.77
        y = round(y / 0.05) * 0.05
        w = 0.28
        top = min(HH, y + 0.6 + 0.5 * (1 - k / n))
        xs = (x + fx * s0 - fz * w, x + fx * s1 + fz * w)
        zs = (z + fz * s0 - fx * w, z + fz * s1 + fx * w)
        O.box(min(xs), y, min(zs), max(xs), top, max(zs), "grave")
        if k % 2 == 0:
            xs = (x + fx * s0 - fz * 0.12, x + fx * (s1 + 0.25) + fz * 0.12)
            zs = (z + fz * s0 - fx * 0.12, z + fz * (s1 + 0.25) + fx * 0.12)
            O.box(min(xs), y - 0.12, min(zs), max(xs), y + 0.1, max(zs), "grave")


def anchor(name, x, y, z, yaw=0.0):
    """x, y, z in metres, yaw in radians"""
    out.append(f"anchor {name} {mm(x)} {mm(y)} {mm(z)} {int(round(yaw * 1000))}")


# ---------------------------------------------------------------- the plan
out.append("# The Mausoleum (written by tools/crypt-floor.py; see its doc): a second")
out.append("# melee deathmatch floor of the Tower, the Pillar Hall of the dead.")
out.append("")
out.append("plan 1")
out.append(f"field -{FIELD} {BOTTOM} -{FIELD} {FIELD} 101000 {FIELD}")
out.append("")
for line in [
    "material flags stone flag 126 120 110 8 2400",
    "material grave stone ashlar 118 114 108 7 2600",
    "material marble stone ice 178 172 156 4 2700",
    "material statue stone ice 184 178 160 3 2700",
    "material oldstone stone ashlar 128 124 114 10 2300",
    "material bone stone ice 198 184 148 8 1900",
    "material dark stone ice 20 18 17 2 2500", "material hollow stone ice 104 98 86 4 2700", "matter hollow 3000 300 3000 1000 3 0",
    "material gold stone iron 196 150 60 5 8000",
    "material wax stone glow 236 204 140 4 900",
    "material rock stone rock 104 100 96 14 2700",
    "material iron stone iron 58 56 56 8 7800",
    "material timber timber grain 86 58 42 14 600",
    "material leaf timber rock 40 58 40 18 400",
    "material towerstone stone ashlar 162 152 136 9 2400",
    "matter flags 3000 300 3000 1000 3 0",
    "matter grave 3000 300 3000 1000 3 0",
    "matter marble 3000 300 3000 1000 3 0",
    "matter statue 2000 250 2000 1000 4 0",
    "matter oldstone 3000 300 3000 1000 3 0",
    "matter bone 400 150 300 300 4 0",
    "matter dark 3000 300 3000 1000 3 0",
    "matter gold 3000 300 3000 1000 3 0",
    "matter wax 3000 300 3000 1000 3 0",
    "matter rock 3000 300 3000 1000 3 0",
    "matter iron 0 0 0 1200 0 0",
    "matter timber 90 140 120 250 4 5000",
    "matter leaf 40 120 60 100 4 3000",
    "matter towerstone 0 0 0 1000 3 0",
    "material ladder-iron stone iron 70 68 66 10 7800",
    "matter ladder-iron 0 0 0 1200 0 0",
    "soft ladder-iron",
    "material water stone water 24 34 34 4 1000", "matter water 3000 300 3000 1000 3 0", "soft water",
    "material bronze stone ice 84 128 106 4 8800", "matter bronze 0 0 0 1200 0 0",
    "material bark timber grain 74 66 54 14 650", "matter bark 90 140 120 250 4 5000",
    "material ivy timber grass 50 70 38 20 500", "matter ivy 40 120 60 100 4 3000", "soft ivy",
    "material weed earth grass 88 104 50 20 500", "matter weed 40 120 60 100 4 3000", "soft weed",
    "material moss earth grass 66 82 44 18 900", "matter moss 20 60 30 50 4 0",
    "# the paint of age over every stone: rain and soot down the walls, pits, worn edges, moss",
    "wear 95 90 85 72 1",
    "burn timber 700 120 30000 0 6", "burn bark 900 120 40000 0 6", "burn ivy 600 100 20000 0 4",
]:
    out.append(line)
out.append("")
out.append("# the ground: flagstones at 0 out to the field's edge (the shaft's cells cut)")
out.append(f"ground 1000 {BOTTOM} 4000 0 1 flags flags 4000 0")
out.append(f"flat -{FIELD} -{FIELD} {FIELD} {FIELD} 0 1")
out.append("")
out.append(f"anchor tower-floor 0 {LIFT} {R_OUT} 0")

O = Out()

# ---- the ossuary shaft: cut out of the ground, its floor of bones 12 m down,
# the stepped bowl round it; the cuts are whole ground cells (1 m) ----
O.part = "shaft"


# the stair down the shaft's wall (Ed, 2026-12-23: "once down there, you're
# basically stuck"): from a gap in the parapet at STAIR_A, down and round
STAIR_A = 1.5 * math.pi
STAIR_IN = 4.75                       # its inner edge (m); the shaft's wall is its outer
STAIR_TURN = 1.39 * math.pi           # how far round it goes
STAIR_TOP, STAIR_FOOT = -1.2, BOTTOM / 1000 + 0.4
STAIR_N = 48                          # treads: 217 mm up, about 560 mm along (the bots' map needs 500)
LADDER_A = math.pi                    # the ladder: up the wall past the stair's foot


def shaft_cell(x, z):
    r = math.hypot(x, z)
    if r < 7:
        return ((BOTTOM / 1000, BOTTOM / 1000 + 0.4, "bone"),)
    if r < 8 and (adiff(ang(x, z), STAIR_A) * r < 1.6 or (x < 0 and -2 < z < 0)):
        return ((BOTTOM / 1000, -1.2, "flags"),)  # the ways through the parapet, to the stair's head and the ladder's
    if r < 8:  # the parapet, bitten down where it has fallen in
        k = h(int(ang(x, z) * 10))
        return ((BOTTOM / 1000, 0.6 if k > 0.25 else -0.9 if k > 0.12 else 0.2, "grave"),)
    if r < 14:
        step = -1.2 if r < 9 else round(-1.2 + 0.24 * (int(r) - 8), 2)  # (under the 300 mm a body steps up)
        return ((BOTTOM / 1000, step, "flags"),)
    return ()


# (as raster, but every box a ground cut)
for j in range(28):
    za = -14 + j
    run = None
    for i in range(29):
        xa = -14 + i
        v = shaft_cell(xa + 0.5, za + 0.5) if i < 28 else None
        if run is not None and v == run[1]:
            continue
        if run is not None and run[1]:
            for (y0, y1, m) in run[1]:
                if y1 > y0:
                    count += 0
                    raw_box(f"shaft-{len(out)}", MAT[m], mm(run[0]), mm(y0), mm(za), mm(xa), mm(y1), mm(za + 1), bx=1000, by=1000, bz=1000, cut=1)
        run = (xa, v)
def in_shaft(x, z):
    """whether (x, z) m is in one of the shaft's own 1 m cells"""
    return math.hypot(math.floor(x) + 0.5, math.floor(z) + 0.5) < 7


def beside_stair(x, y, z):
    """whether something on the wall at (x, y, z) would be in the way of a body on the stair"""
    t = (ang(x, z) - STAIR_A + 0.24) % TAU - 0.48
    if t < 0:
        return True
    k = t / (STAIR_TURN / STAIR_N)
    tread = STAIR_TOP - k * (STAIR_TOP - STAIR_FOOT) / STAIR_N
    return k < STAIR_N + 2 and tread - 1.4 < y < tread + 2.5


# the parapet's coping, stone by stone, and skulls set along it
for k in range(44):
    a = (k + 0.5) / 44 * TAU
    x, z = math.cos(a) * 7.55, math.sin(a) * 7.55
    if shaft_cell(math.floor(x) + 0.5, math.floor(z) + 0.5)[0][1] < 0.5:
        continue
    t = 0.7 + 0.04 * int(h(k, 7) * 4)
    O.box(x - 0.5, 0.6, z - 0.5, x + 0.5, t, z + 0.5, "grave")
    if h(k, 8) < 0.7:
        skull(O, x, t, z, int(h(k, 9) * 4), 1.1 + 0.3 * h(k, 10))
# the well's wall: rows of niches, a skull in every other
for row in range(3):
    n = 26
    for k in range(n):
        a = (k + 0.5 * (row % 2)) / n * TAU
        x, z = math.cos(a) * 6.4, math.sin(a) * 6.4
        y = -4.2 - row * 2.6
        f = max(range(4), key=lambda q: -(FACES[q][0] * x + FACES[q][1] * z))
        fx, fz = FACES[f]
        # out along the way it faces to the wall's own face there
        X, Z = x, z
        while in_shaft(X - fx * 0.1, Z - fz * 0.1):
            X, Z = X - fx * 0.1, Z - fz * 0.1
        X, Z = (round(X), Z) if fx else (X, round(Z))
        px, pz = abs(fz), abs(fx)
        # none behind the ladder; beside the stair only the hole, nothing that sticks out
        if X < -5 and -2.4 < Z < 0.4:
            continue
        flush = beside_stair(X + fx * 0.3, y, Z + fz * 0.3)
        O.box(X - px * 0.32 - (0 if fx > 0 else 0.02) * abs(fx), y, Z - pz * 0.32 - (0 if fz > 0 else 0.02) * abs(fz), X + px * 0.32 + (0.02 if fx > 0 else 0) * abs(fx), y + 0.7, Z + pz * 0.32 + (0.02 if fz > 0 else 0) * abs(fz), "soot")
        if flush:
            continue
        O.box(X - px * 0.4 - 0.1 * abs(fx), y - 0.08, Z - pz * 0.4 - 0.1 * abs(fz), X + px * 0.4 + 0.1 * abs(fx), y, Z + pz * 0.4 + 0.1 * abs(fz), "grave")
        if h(row, k, 61) < 0.6:
            skull(O, X + fx * 0.1, y, Z + fz * 0.1, f, 1.2)
# what lies at the bottom: a face as long as three men, looking up out of
# black water, the dead heaped round it; candles somebody still lights
O.part = "well-face"
for (m, u0, v0, w0, u1, v1, w1) in WELL:
    O.box(u0 + 0.6, STAIR_FOOT + w0 - 0.12, v0 - 3.6, u1 + 0.6, STAIR_FOOT + w1 - 0.12, v1 - 3.6, m)
O.part = "well"
for j in range(-7, 7):
    xs = [i for i in range(-7, 7) if math.hypot(i + 0.5, j + 0.5) < 7]
    O.box(min(xs), STAIR_FOOT, j, max(xs) + 1, STAIR_FOOT + 0.1, j + 1, "water")
skulls(O, -3.6, 2.4, STAIR_FOOT, 26, 1.3, 501)
skulls(O, 4.2, 3.0, STAIR_FOOT, 16, 1.1, 502)
skulls(O, -1.4, -5.0, STAIR_FOOT, 16, 1.2, 503)
candles(O, -2.6, -2.6, STAIR_FOOT + 0.08, 12, 0.3, 504)
candles(O, 3.7, 0.2, STAIR_FOOT + 0.08, 12, 0.3, 505)
candles(O, 0.4, 5.0, STAIR_FOOT + 0.08, 10, 0.26, 506)
# the four who keep the well: the dead, standing, looking down into it
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    x, z = math.cos(a) * 9.5, math.sin(a) * 9.5
    statue(("skeleton", "shroud")[k % 2], x, z, -1.2, a + math.pi, 1.05, gv=40, seed=k, wear=0.05)
Y["ring_rail"]("bowl-rail", 13900, 0, [(k * math.pi / 2, 2600) for k in range(4)] + [(k * math.pi / 2 + 0.8, 1200) for k in range(4)], 0.55, 900)


# ---- the stair, on 250 mm cells against the wall; its underside follows it
# down, so there is room to stand (and hide) beneath ----
O.part = "well-stair"


def well_stair(x, z):
    r = math.hypot(x, z)
    if r < STAIR_IN or not in_shaft(x, z):
        return ()
    t = (ang(x, z) - STAIR_A + 0.24) % TAU
    if t < 0.48:
        return ((STAIR_TOP - 0.6, STAIR_TOP - 0.11, "grave"), (STAIR_TOP - 0.11, STAIR_TOP, "marble"))  # the landing at its head
    k = int((t - 0.48) / (STAIR_TURN / STAIR_N))
    if k >= STAIR_N - 1:
        return ()
    y = STAIR_TOP - (k + 1) * (STAIR_TOP - STAIR_FOOT) / STAIR_N
    return ((max(STAIR_FOOT, y - 0.65), y - 0.11, "grave"), (y - 0.11, y, "marble"))  # pale treads, so the way down is seen


raster(O, 0.25, -7.25, 7.25, -7.25, 7.25, well_stair)

def helix(s):
    a = STAIR_A + 0.3 + s / 4840
    k = min(STAIR_N, max(0, (s / 4840 + 0.06) / (STAIR_TURN / STAIR_N)))
    return math.cos(a) * 4840, (STAIR_TOP - k * (STAIR_TOP - STAIR_FOOT) / STAIR_N) * 1000, math.sin(a) * 4840


Y["railing"]("well-rail", helix, 4840 * (STAIR_TURN - 0.25), 0.5, 77, tall=950, low=False)

# ---- the ladder, on the west wall past the stair's foot, up to the bowl (a
# quick way out; the bots keep to the stair) ----
O.part = "well-ladder"
LX, LZ = -7.0, -1.0  # the wall's face there, the ladder's middle along it
for u in (-0.3, 0.26):
    O.box(LX + 0.09, STAIR_FOOT, LZ + u, LX + 0.14, STAIR_TOP + 1.0, LZ + u + 0.04, "ladder")
for k in range(1, int((STAIR_TOP - STAIR_FOOT) / 0.3) + 1):
    y = STAIR_FOOT + k * 0.3
    O.box(LX + 0.1, y, LZ - 0.26, LX + 0.13, y + 0.04, LZ + 0.26, "ladder")
out.append(f"climb ladder-well {mm(LX - 0.1)} {mm(STAIR_FOOT)} {mm(LZ - 0.36)} {mm(LX + 0.7)} {mm(STAIR_TOP + 0.05)} {mm(LZ + 0.36)}")

# ---- the hall's wall: a wall of loculi, eight doorways ----
O.part = "wall"
DOORS = [math.pi / 8 + k * math.pi / 4 for k in range(8)]


def hw(x, z):
    r = math.hypot(x, z)
    if not (RH <= r <= RH + 2):
        return ()
    a = ang(x, z)
    if any(adiff(a, d) * r < 2.2 for d in DOORS):
        return ((5.0, HH + 1, "grave"),)
    return ((0, HH + 1, "grave"),)


raster(O, 0.5, -RH - 2, RH + 2, -RH - 2, RH + 2, hw)


def square_on(a):
    """which of FACES looks in from the wall at the angle a"""
    return max(range(4), key=lambda f: -(FACES[f][0] * math.cos(a) + FACES[f][1] * math.sin(a)))


def wall_face(a):
    """the wall's own face (its 0.5 m cells) at the angle a, met going out the way FACES run"""
    f = square_on(a)
    fx, fz = FACES[f]
    x, z = math.cos(a) * (RH - 3), math.sin(a) * (RH - 3)
    while not (RH <= math.hypot(math.floor((x - fx * 0.05) * 2) / 2 + 0.25, math.floor((z - fz * 0.05) * 2) / 2 + 0.25)):
        x, z = x - fx * 0.05, z - fz * 0.05
    return (round(x * 2) / 2 if fx else x), (round(z * 2) / 2 if fz else z), f


# the dead in the wall: a pier, then a bay of niches, all the way round; over
# the gallery a face in every fourth bay
for k in range(120):
    a = (k + 0.5) / 120 * TAU
    if any(adiff(a, d) * RH < 3.4 for d in DOORS):
        continue
    x, z, f = wall_face(a)
    fx, fz = FACES[f]
    px, pz = -fz, fx

    def plate(u0, y0, u1, y1, d0, d1, m):
        O.box(min(x + px * u0 + fx * d0, x + px * u1 + fx * d1), y0, min(z + pz * u0 + fz * d0, z + pz * u1 + fz * d1),
              max(x + px * u0 + fx * d0, x + px * u1 + fx * d1), y1, max(z + pz * u0 + fz * d0, z + pz * u1 + fz * d1), m)
    if k % 2:  # a pier up to the gallery and on to the vault
        plate(-0.3, 0, 0.3, 0.5, 0, 0.42, "grave")
        plate(-0.2, 0.5, 0.2, 5.4, 0, 0.3, "grave")
        plate(-0.2, 6.0, 0.2, HH, 0, 0.3, "grave")
        plate(-0.32, 12.6, 0.32, 13.0, 0, 0.45, "grave")
        continue
    for row in range(5):
        y0 = 0.7 + row * 1.35 if row < 3 else 7.2 + (row - 3) * 1.35
        q = h(k, row, 5)
        if row >= 3 and k % 4 == 0:
            continue
        plate(-0.62, y0 - 0.1, 0.62, y0, 0, 0.16, "grave")
        if q < 0.55:
            plate(-0.5, y0, 0.5, y0 + 0.95, 0, 0.02, "soot")
            for e in (-0.5, 0.36):
                plate(e, y0 + 0.78, e + 0.14, y0 + 0.95, 0.02, 0.1, "grave")
            if q < 0.3:
                skull(O, x + fx * 0.14 - px * 0.15, y0, z + fz * 0.14 - pz * 0.15, f, 1.1)
                plate(0.05, y0, 0.42, y0 + 0.07, 0.05, 0.12, "bone")
        else:
            plate(-0.5, y0, 0.5, y0 + 0.95, 0, 0.08, "stone2" if q < 0.85 else "saint")
    if k % 4 == 0:
        on_wall(O, BIG[int(h(k, 6) * len(BIG))], x, z, 7.6, f, 0)

# ---- the vault, holes where pillars fell; crowns of candles hanging from it ----
holes = set()
for i in range(-7, 8):
    for j in range(-7, 8):
        # (none beside the twelve pillars nearest the well: the grave goods hang on them)
        inner = any(math.hypot(a * 9, b * 9) < 21 for a in (i, i + 1) for b in (j, j + 1))
        if h(i, j, 5) < 0.16 and 16 < math.hypot(i * 9, j * 9) < 50 and not inner:
            holes.add((i, j))
O.part = "vault"


def hole_edge(x, z):
    """how far inside a hole's ragged edge (x, z) is, m; under 0, stone"""
    got = -9.0
    for (i, j) in holes:
        cx, cz = i * 9 + 4.5, j * 9 + 4.5
        d = math.hypot(x - cx, z - cz)
        if d < 8:
            a = math.atan2(z - cz, x - cx)
            r = 4.7 + 0.8 * math.sin(3 * a + i) + 0.5 * math.sin(7 * a + j) + 0.7 * (h(int(x // 1), int(z // 1), 3) - 0.5)
            got = max(got, r - d)
    return got


def eye(x, z):
    """the great round hole over the well, its edge fallen in"""
    a = math.atan2(z, x)
    return 14 + 0.9 * math.sin(5 * a + 1) + 0.6 * math.sin(11 * a) + 0.8 * (h(int(x // 1), int(z // 1), 4) - 0.5)


def vault(x, z):
    r = math.hypot(x, z)
    if r > RH + 0.5:
        return ()
    e = max(hole_edge(x, z), eye(x, z) - r)
    if e > 0:
        return ()
    return ((HH + (0.4 if e > -0.6 else 0), HH + (0.8 if e > -1.0 else 1.2), "grave"),)  # thinned toward the break


raster(O, 0.5, -RH, RH, -RH, RH, vault)
n_lamp = 0
O.part = "crown"
for (i, j) in [(-1, 2), (2, -1), (3, 3), (-3, -3), (-4, 1), (1, -4), (4, -2), (-2, 4)]:
    x, z = i * 9 + 4.5, j * 9 + 4.5
    for q in range(int((HH - 7.2) / 0.16)):  # the chain, link by link
        w, d = (0.05, 0.02) if q % 2 else (0.02, 0.05)
        O.box(x - w, 7.2 + q * 0.16, z - d, x + w, 7.2 + q * 0.16 + 0.2, z + d, "iron")
    for q in range(24):  # the crown: a hoop, its spokes, a candle on every other point
        a = q / 24 * TAU
        cx, cz = x + math.cos(a) * 1.25, z + math.sin(a) * 1.25
        O.box(cx - 0.17, 6.6, cz - 0.17, cx + 0.17, 6.72, cz + 0.17, "iron")
        if q % 2 == 0:
            top = 6.9 + 0.2 * h(i, j, q)
            O.box(cx - 0.05, 6.72, cz - 0.05, cx + 0.05, top, cz + 0.05, "candle")
            O.box(cx - 0.03, 6.3 + 0.2 * h(q, i), cz - 0.03, cx + 0.03, 6.6, cz + 0.03, "candle")  # wax run down
            if h(i, j, q, 2) < 0.6:
                anchor(f"wick-9{n_lamp}-{q}", cx, top + 0.03, cz)
    for e in (0, 1):
        O.box(x - (1.2 if e else 0.03), 6.62, z - (0.03 if e else 1.2), x + (1.2 if e else 0.03), 6.7, z + (0.03 if e else 1.2), "iron")
    O.box(x - 0.08, 6.6, z - 0.08, x + 0.08, 7.25, z + 0.08, "iron")
    n_lamp += 1
    anchor(f"lamp-crown-{n_lamp}", x, 6.8, z)
    anchor(f"candle-crown-{n_lamp}", x, 6.8, z, BY_DAY)

def near_grave_goods(x, z):
    """in the way of a rail's weapons, or on the walk round the well"""
    return any(abs(x - i * 9) < 2.6 and abs(z - j * 9) < 4.2 or abs(z - j * 9) < 2.6 and abs(x - i * 9) < 4.2
               for (i, j) in ((2, 0), (2, 1), (1, 2), (0, 2), (-1, 2), (-2, 1), (-2, 0), (-2, -1), (-1, -2), (0, -2), (1, -2), (2, -1)))


def stands(i, j):
    """whether the pier at (i, j) of the grid is there and whole"""
    r = math.hypot(i * 9, j * 9)
    if r < 16 or r > RH - 7 or (r > 38 and min(abs(i * 9), abs(j * 9)) < 8):
        return False
    return not any((a, b) in holes for a in (i - 1, i) for b in (j - 1, j))


# ---- the burial pillars; fallen ones lie in pieces under the holes ----
O.part = "pillar"
for i in range(-7, 8):
    for j in range(-7, 8):
        x, z = i * 9, j * 9
        r = math.hypot(x, z)
        if r < 16 or r > RH - 7:
            continue
        if r > 38 and min(abs(x), abs(z)) < 8:
            continue  # (none stands in a saint's enclosure, before the saint)
        if any((a, b) in holes for a in (i - 1, i) for b in (j - 1, j)):
            # its stump, broken off slantwise
            top = 0.9 + 2.2 * h(i, j) ** 2
            for (r, y0, y1) in ((1.6, 0, 0.32), (1.46, 0.32, 0.6), (1.34, 0.6, 0.86)):
                O.box(x - r, y0, z - r, x + r, y1, z + r, "grave")
            n = 9
            for u in range(n):
                for v in range(n):
                    q, w = (u + 0.5) / n * 2 - 1, (v + 0.5) / n * 2 - 1
                    if math.hypot(q, w) > 1.02:
                        continue
                    t = top + 0.7 * (q if h(i, j, 5) < 0.5 else -q) + 0.4 * w + 0.34 * h(i, j, u, v) - 0.5 * (h(i, j, u // 2, v // 2, 6) < 0.2)
                    if t > 0.9:
                        O.box(x + (q - 1 / n) * 1.2, 0.86, z + (w - 1 / n) * 1.2, x + (q + 1 / n) * 1.2, t, z + (w + 1 / n) * 1.2, "grave")
            # its drums, where they rolled
            for k in range(2):
                a = h(i, j, 91) * TAU + (h(i, j, k, 92) - 0.5) * 0.9
                d = 2.9 + k * 1.9
                px, pz = round((x + math.cos(a) * d) * 10) / 10, round((z + math.sin(a) * d) * 10) / 10
                if math.hypot(px, pz) < 15.5 or near_grave_goods(px, pz):
                    continue
                al = abs(math.cos(a)) > abs(math.sin(a))
                R, L, n = 0.62 + 0.16 * h(i, j, k, 93), 0.4 + 0.3 * h(i, j, k, 94), 14
                for u in range(n):
                    q = (u + 0.5) / n * 2 - 1
                    w = R * math.sqrt(1 - q * q) * (1 - 0.05 * (u % 2))
                    e = L - 0.12 * h(i, j, k, u, 96)
                    y0, y1 = R * 0.94 + (q - 1 / n) * R, R * 0.94 + (q + 1 / n) * R
                    O.box(px - (L if al else w), max(0, y0), pz - (w if al else L), px + (e if al else w), y1, pz + (w if al else e), "grave")
            for k in range(26):  # the rubble, small stones furthest out
                a, d = h(i, j, k, 1) * TAU, 1.7 + 4.2 * h(i, j, k, 2)
                px, pz = x + math.cos(a) * d, z + math.sin(a) * d
                w = 0.08 + 0.42 * h(i, j, k, 3) ** 2
                if not near_grave_goods(px, pz):
                    O.box(px - w, 0, pz - w * 0.8, px + w, w * (0.5 + h(i, j, k, 4)), pz + w * 0.8, "rubble" if k % 3 else "grave")
            skulls(O, x + 2.2 * (h(i, j, 95) - 0.5) * 2, z + 2.4, 0, 9, 1.0, i * 40 + j)
            continue
        grave_pillar(O, x, z, i, j)
        O.part = "rib"
        for f, (fx, fz) in enumerate(FACES):
            r2 = math.hypot((i + fx) * 9, (j + fz) * 9)
            whole = stands(i + fx, j + fz) or r2 > RH - 7 and r2 < RH + 4
            rib(O, x, z, f, 1 if whole else 0.15 + 0.4 * h(i, j, f, 9))
        O.part = "pillar"

# ---- where the vault is open: earth washed in, weeds, ivy down from the
# edge, water dripping where the light comes ----
for n_h, (i, j) in enumerate(sorted(holes)):
    cx, cz = i * 9 + 4.5, j * 9 + 4.5
    O.part = "mound"
    for k in range(9):
        a, d = h(i, j, k, 71) * TAU, 2.6 * h(i, j, k, 72)
        w = 0.7 + 1.3 * h(i, j, k, 73)
        px, pz = round((cx + math.cos(a) * d) * 5) / 5, round((cz + math.sin(a) * d) * 5) / 5
        O.box(px - w, 0, pz - w * 0.7, px + w, 0.04 + 0.04 * (k % 5), pz + w * 0.7, "moss")
    for k in range(60):
        a, d = h(i, j, k, 74) * TAU, 4.6 * math.sqrt(h(i, j, k, 75))
        Y["tuft"]((cx + math.cos(a) * d) * 1000, (cz + math.sin(a) * d) * 1000, 100, i * 977 + j * 31 + k, 1.7)
    for k in range(5):  # ivy off the broken edge
        a = h(i, j, k, 76) * TAU
        d = 2.0
        while hole_edge(cx + math.cos(a) * d, cz + math.sin(a) * d) > -0.1 and d < 7:
            d += 0.1
        f = square_on(a)
        Y["vines"]("vault-ivy", (cx + math.cos(a) * d) * 1000, (cz + math.sin(a) * d) * 1000, (HH + 1) * 1000, FACES[f][0], FACES[f][1], 1500, 3000 + 6000 * h(i, j, k, 77), n_h * 13 + k)
for k in range(12):  # and round the great hole over the well
    a = (k + h(k, 78)) / 12 * TAU
    d = eye(math.cos(a) * 14, math.sin(a) * 14) + 0.1
    f = square_on(a)
    Y["vines"]("vault-ivy", math.cos(a) * d * 1000, math.sin(a) * d * 1000, (HH + 1) * 1000, FACES[f][0], FACES[f][1], 1700, 2500 + 5000 * h(k, 79), 700 + k)

# ---- the grave goods (Ed, 2026-12-23: the weapons hung in the air over the
# shaft): the twelve pillars nearest the well each carry an iron rail across
# the face toward it, the arms of its dead hung there to be taken. A
# `shop-<place>` anchor (x y z yaw: rack.js) hangs that rack place's weapon:
# the first copy's on six pillars, the second's on the six across the well.
# (rack.js's places: 0.. broadsword mace morning-star spear dagger gloves
# round-shield kite-shield buckler; 18.. scimitar falchion machete katana
# rapier zweihander executioner's axe-and-hammer; 36 bow; 48.. epee ice-pick
# pickaxe glaive colossal; 64 longbow 66 crossbow; 68 70 72 knives, 74 76 78
# javelins. The second copy: + 9, + 9, + 1, + 5, + 1, + 1.)
O.part = "goods"


def second(p):
    return p + 9 if p < 36 else p + 5 if 48 <= p < 58 else p + 1


RAILS = [  # (the pillar, the way its rail faces, height, places)
    ((2, 0), (-1, 0), 1.65, (0, 18, 19, 21, 22, 48)),        # swords
    ((2, 1), (-1, 0), 2.15, (23, 24, 51, 52)),               # the great blades
    ((1, 2), (0, -1), 1.65, (1, 2, 25, 26, 50)),             # hafts and hammers
    ((0, 2), (0, -1), 1.35, (3, 6, 7, 8, 5)),                # spear, shields, gloves
    ((-1, 2), (0, -1), 1.75, (36, 64, 66, 74, 76, 78)),      # bows, javelins
    ((-2, 1), (1, 0), 1.35, (4, 20, 49, 68, 70, 72)),        # small blades
]
RAILS += [((-i, -j), (-fx, -fz), y, tuple(map(second, ps))) for ((i, j), (fx, fz), y, ps) in RAILS]
RAIL_OFF = 1.72  # m from the pillar's middle to the rail: clear of its foot
for q, ((i, j), (fx, fz), y, places) in enumerate(RAILS):
    x, z = i * 9 + fx * RAIL_OFF, j * 9 + fz * RAIL_OFF
    px, pz = -fz, fx
    step = 3.0 / len(places)
    for u in (-1.6, 1.6):  # posts up from the floor, tied back to the pillar
        O.box(x + px * u - 0.04, 0, z + pz * u - 0.04, x + px * u + 0.04, y + 0.2, z + pz * u + 0.04, "iron")
        O.box(min(x + px * u, x + px * u - fx * 0.55) - 0.03, y - 0.05, min(z + pz * u, z + pz * u - fz * 0.55) - 0.03,
              max(x + px * u, x + px * u - fx * 0.55) + 0.03, y + 0.01, max(z + pz * u, z + pz * u - fz * 0.55) + 0.03, "iron")
    O.box(min(x - px * 1.6, x + px * 1.6) - 0.03, y + 0.02, min(z - pz * 1.6, z + pz * 1.6) - 0.03,
          max(x - px * 1.6, x + px * 1.6) + 0.03, y + 0.09, max(z - pz * 1.6, z + pz * 1.6) + 0.03, "iron")
    for k, place in enumerate(places):
        u = (k + 0.5) * step - 1.5
        anchor(f"shop-{place}", x + fx * 0.08 + px * u, y, z + fz * 0.08 + pz * u, math.atan2(-fx, -fz))
    if 36 in places or 37 in places:  # its arrows lie at its foot
        anchor(f"bundle-{1 if 36 in places else 2}", x + fx * 0.5, 0, z + fz * 0.5)
anchor("anvil", 15.2, 0, 12.4)

# ---- sarcophagi and statues between the pillars ----
O.part = "dead"
for i in range(-6, 7):
    for j in range(-6, 7):
        x, z = i * 9 + 4.5, j * 9 + 4.5
        r = math.hypot(x, z)
        if r < 17 or r > RH - 8:
            continue
        k = h(i, j, 31)
        if (math.floor(x / 9), math.floor(z / 9)) in holes:
            continue
        if k < 0.32:
            along = h(i, j, 32) < 0.5
            hx, hz = (1.3, 0.62) if along else (0.62, 1.3)
            B = O.box
            for (g, y0, y1) in ((0.16, 0, 0.14), (0.06, 0.14, 0.24), (-0.04, 0.24, 0.8), (0.06, 0.8, 0.92)):
                B(x - hx - g, y0, z - hz - g, x + hx + g, y1, z + hz + g, "grave")
            for k2 in range(5):  # small arches down its sides
                u = -1.0 + k2 * 0.5
                for sd in (-1, 1):
                    if along:
                        B(x + u - 0.14, 0.32, z + sd * 0.58, x + u + 0.14, 0.7, z + sd * 0.6, "soot")
                    else:
                        B(x + sd * 0.58, 0.32, z + u - 0.14, x + sd * 0.6, 0.7, z + u + 0.14, "soot")
            q = h(i, j, 33)
            if q < 0.35:  # its lid dragged off, and nobody in it
                B(x - hx + 0.12, 0.92, z - hz + 0.12, x + hx - 0.12, 0.93, z + hz - 0.12, "soot")
                ox, oz = (0.5, 0.95) if along else (0.95, 0.5)
                B(x - hx + ox, 0, z - hz + oz, x + hx + ox, 0.16, z + hz + oz, "stone2")
                skulls(O, x - (1.9 if along else 0), z - (0 if along else 1.9), 0, 5, 0.5, i * 71 + j)
            else:
                B(x - hx - 0.02, 0.92, z - hz - 0.02, x + hx + 0.02, 1.02, z + hz + 0.02, "stone2")
                if q < 0.8:  # who lies there, on it
                    lx, lz = (x - 0.98, z) if along else (x, z - 0.98)
                    statue("effigy", lx, lz, 1.02, math.pi / 2, 1.06, gv=40, seed=i * 9 + j, wear=0.12, tilt=(90, 0, 0) if not along else (90, 90, 0))
        elif k < 0.75:
            px, pz = x + (h(i, j, 36) - 0.5) * 3, z + (h(i, j, 37) - 0.5) * 3
            kind = ["shroud", "angel", "point", "skeleton", "headless", "man", "saint", "nude"][int(h(i, j, 35) * 8)]
            foot = 0.0
            if kind not in ("skeleton", "man"):  # (those stand on the floor, as you do)
                foot = 0.3
                O.box(px - 0.5, 0, pz - 0.5, px + 0.5, 0.18, pz + 0.5, "grave")
                O.box(px - 0.42, 0.18, pz - 0.42, px + 0.42, 0.3, pz + 0.42, "grave")
            # all of them turned to the well
            statue(kind, px, pz, foot, to_well(px, pz), 1.0 + 0.1 * h(i, j, 39), gv=40 if r < 32 else 60, seed=i * 13 + j)
            if h(i, j, 40) < 0.3:
                candles(O, px + math.cos(to_well(px, pz)) * 0.75, pz + math.sin(to_well(px, pz)) * 0.75, 0, 6, 0.18, i * 17 + j, light=h(i, j, 41) < 0.7)

# ---- four saints' enclosures ----
n_candle = 0
for k in range(4):
    O.part = f"chapel-{k}"
    c = k * math.pi / 2

    def dais(x, z, c=c):
        r = math.hypot(x, z)
        a = ang(x, z)
        if 40 <= r <= 51 and adiff(a, c) * r < 7:
            return ((0, 0.6, "grave"),)
        return ()
    raster(O, 0.5, -52, 52, -52, 52, dais)
    # a step up to it, along its front
    O.box(*[v for v in (min(math.cos(c) * 39.5 - math.sin(c) * -6.5, math.cos(c) * 40.5 - math.sin(c) * 6.5), 0,
                        min(math.sin(c) * 39.5 + math.cos(c) * -6.5, math.sin(c) * 40.5 + math.cos(c) * 6.5),
                        max(math.cos(c) * 39.5 - math.sin(c) * -6.5, math.cos(c) * 40.5 - math.sin(c) * 6.5), 0.3,
                        max(math.sin(c) * 39.5 + math.cos(c) * -6.5, math.sin(c) * 40.5 + math.cos(c) * 6.5))], "grave")
    cx, cz = math.cos(c), math.sin(c)
    sx, sz = -cz, cx
    for u in range(-13, 14):
        uu = u * 0.5
        if abs(uu) >= 1.2:
            bx, bz = cx * 40 + sx * uu, cz * 40 + sz * uu
            O.box(bx - 0.05, 0.6, bz - 0.05, bx + 0.05, 3.4, bz + 0.05, "iron")
        for side in (-1, 1):
            bx, bz = cx * (40 + (u + 13) * 0.42) + sx * side * 6.6, cz * (40 + (u + 13) * 0.42) + sz * side * 6.6
            O.box(bx - 0.05, 0.6, bz - 0.05, bx + 0.05, 3.4, bz + 0.05, "iron")
    for side in (-1, 1):
        O.box(min(cx * 40 + sx * side * 1.2, cx * 40 + sx * side * 6.6) - 0.06, 3.3, min(cz * 40 + sz * side * 1.2, cz * 40 + sz * side * 6.6) - 0.06,
              max(cx * 40 + sx * side * 1.2, cx * 40 + sx * side * 6.6) + 0.06, 3.45, max(cz * 40 + sz * side * 1.2, cz * 40 + sz * side * 6.6) + 0.06, "iron")
    # the grille's finials and hoops
    for u in range(-12, 13, 2):
        uu = u * 0.5
        if abs(uu) < 1.2:
            continue
        bx, bz = cx * 40 + sx * uu, cz * 40 + sz * uu
        O.box(bx - 0.1, 3.45, bz - 0.1, bx + 0.1, 3.52, bz + 0.1, "iron")
        O.box(bx - 0.04, 3.52, bz - 0.04, bx + 0.04, 3.85, bz + 0.04, "iron")
        O.box(bx - abs(sx) * 0.12 - 0.03, 3.62, bz - abs(sz) * 0.12 - 0.03, bx + abs(sx) * 0.12 + 0.03, 3.68, bz + abs(sz) * 0.12 + 0.03, "iron")
    px, pz = cx * 49, cz * 49
    look = c + math.pi
    # steps up to it; a canopy on four thin shafts over it, its point broken off
    for (g, y0, y1) in ((1.9, 0.6, 0.85), (1.6, 0.85, 1.1), (1.25, 1.1, 1.9), (1.4, 1.9, 2.1)):
        O.box(px - g, y0, pz - g, px + g, y1, pz + g, "grave")
    for ux in (-1.75, 1.75):
        for uz in (-1.75, 1.75):
            O.box(px + ux - 0.14, 0.6, pz + uz - 0.14, px + ux + 0.14, 8.4, pz + uz + 0.14, "grave")
            O.box(px + ux - 0.22, 7.9, pz + uz - 0.22, px + ux + 0.22, 8.1, pz + uz + 0.22, "grave")
            O.box(px + ux - 0.1, 8.4, pz + uz - 0.1, px + ux + 0.1, 9.6 - 0.9 * h(k, ux, uz), pz + uz + 0.1, "grave")
    for q in range(6):  # pointed arches between them
        e, y = 1.61 - 0.27 * q, 6.4 + 0.33 * q
        for sd in (-1, 1):
            for w in (-1.75, 1.75):
                O.box(px + sd * e, y, pz + w - 0.1, px + sd * 1.61, y + 0.33, pz + w + 0.1, "grave")
                O.box(px + w - 0.1, y, pz + sd * e, px + w + 0.1, y + 0.33, pz + sd * 1.61, "grave")
    for q in range(5 if k % 2 else 3):
        g = 1.95 - 0.36 * q
        O.box(px - g, 8.38 + q * 0.5, pz - g, px + g, 8.88 + q * 0.5, pz + g, "grave")
    # its saint: a different one in each, none of them comforting
    statue(["headless", "shroud", "royal", "angel"][k], px, pz, 2.1, look, 2.1, gv=60, seed=k * 7 + 1, wear=0.2)
    for q in range(3):
        candles(O, px - cx * 2.35 + sx * (q - 1) * 1.3, pz - cz * 2.35 + sz * (q - 1) * 1.3, 0.6, 9, 0.32, 300 + k * 5 + q)
    O.box(px - cx * 3.4 - 0.5, 0.6, pz - cz * 3.4 - 0.5, px - cx * 3.4 + 0.5, 1.35, pz - cz * 3.4 + 0.5, "stone2")
    O.box(px - cx * 3.4 - 0.58, 1.35, pz - cz * 3.4 - 0.58, px - cx * 3.4 + 0.58, 1.45, pz - cz * 3.4 + 0.58, "grave")
    skull(O, px - cx * 3.4, 1.45, pz - cz * 3.4, square_on(c), 1.3)  # a relic
    for side in (-1, 1):
        ax, az = cx * 41.4 + sx * side * 2.5, cz * 41.4 + sz * side * 2.5
        O.box(ax - 0.5, 0.6, az - 0.5, ax + 0.5, 1.0, az + 0.5, "grave")
        statue("angel", ax, az, 1.0, look, 1.25, gv=60, seed=k * 11 + side)

# ---- the gallery 5.4 m up round the wall's inside, mourners on its balustrade; four stairs ----
O.part = "gallery"


STAIRS = [math.pi / 4 + k * math.pi / 2 + 0.16 for k in range(4)]


def mezz(x, z):
    r = math.hypot(x, z)
    if not (52 <= r <= RH):
        return ()
    a = ang(x, z)
    if any(adiff(a, d) * r < 3 for d in DOORS):
        return ()
    if 53.2 <= r <= 55.8 and any(0.10 < (a - s) % TAU < 0.295 for s in STAIRS):
        return ()  # the opening over each stair: headroom to come up through
    o = [(5.4, 6.0, "grave")]
    if r < 52.6 and h(int(a * 26)) > 0.55:  # lengths of stone parapet; iron between
        o.append((6.0, 6.95, "grave"))
    return tuple(o)


raster(O, 0.5, -RH, RH, -RH, RH, mezz)
Y["ring_rail"]("gallery-rail", 52300, 6000, [(d, 3200) for d in DOORS], 0.4, 950)
for k in range(48):
    a = (k + 0.5) / 48 * TAU
    if any(adiff(a, d) * 52 < 3.5 for d in DOORS) or h(k, 91) < 0.55 or any(0.05 < (a - s) % TAU < 0.33 for s in STAIRS):
        continue
    x, z = math.cos(a) * 53.0, math.sin(a) * 53.0
    # leaning over the rail to look down at the floor, or at the well
    statue(["shroud", "angel", "shroud", "point"][k % 4], x, z, 6.0, a + math.pi, 1.05, gv=60, seed=k)
O.part = "stair"
for k in range(4):
    a = STAIRS[k]
    for st in range(27):
        aa = a + st * 0.0105
        x, z = math.cos(aa) * 54.5, math.sin(aa) * 54.5
        O.box(x - 1, 0, z - 1, x + 1, 6.0 / 27 * (st + 1), z + 1, "grave")

# ---- the graveyard out to the Tower's wall: stelae, cypresses, figures ----
O.part = "yard"
n_br = 0
for k in range(220):
    a, r = h(k, 61) * TAU, 62 + h(k, 62) * 11
    x, z = math.cos(a) * r, math.sin(a) * r
    if any(adiff(a, d) * r < 3 for d in DOORS):
        continue
    q = h(k, 63)
    if q < 0.6:
        w = round((0.3 + 0.25 * h(k, 64)) * 20) / 20
        t, m = 0.7 + 0.8 * h(k, 65), "stone2" if h(k, 66) < 0.6 else "grave"
        al = h(k, 60) < 0.5  # which way it stands
        for (g, y0, y1, th) in ((0.12, 0, 0.12, 0.2), (0, 0.12, t, 0.09), (-0.08, t, t + 0.1, 0.09), (-0.2, t + 0.1, t + 0.18, 0.09)):
            if w + g > 0.05:
                O.box(x - (w + g if al else th), y0, z - (th if al else w + g), x + (w + g if al else th), y1, z + (th if al else w + g), m)
    elif q < 0.75:  # a cypress, thin and dark
        O.box(x - 0.12, 0, z - 0.12, x + 0.12, 1.2, z + 0.12, "timber")
        for t in range(11):
            rr = 0.85 * math.sin(math.pi * min(1, (t + 2.2) / 13)) * (0.85 + 0.3 * h(k, t))
            y = 0.7 + t * 0.62
            O.box(x - rr, y, z - rr * 0.55, x + rr, y + 0.7, z + rr * 0.55, "leaf")
            O.box(x - rr * 0.55, y + 0.06, z - rr, x + rr * 0.55, y + 0.62, z + rr, "leaf")
    elif q < 0.84:
        statue(["angel", "shroud", "headless", "skeleton"][int(h(k, 67) * 4)], x, z, 0, to_well(x, z), 1.05, gv=60, seed=k)
    elif q < 0.93:
        Y["tuft"](x * 1000, z * 1000, 0, k, 2.2)
for k in range(8):
    a = DOORS[k]
    x, z = math.cos(a) * 61, math.sin(a) * 61
    O.box(x - 0.25, 0, z - 0.25, x + 0.25, 1.0, z + 0.25, "iron")
    n_br += 1
    anchor(f"brazier-{n_br}", x, 1.0, z)

# ---- the Tower's wall and the torn ceiling ----
tower_shell.walls(raw_box, BOTTOM)
tower_shell.ceiling_slab(raw_box)

# ---- the marks: the duel's, the rack's and the stand's, and the spawns ----
anchor("player", -3, 0, -22, math.pi)
anchor("clone", 3, 0, 22, 0)
anchor("rack", 0, 0, -57, 0)  # (every place has its own `shop-` anchor: only the bots' room reads this)
anchor("stand", -46, 0.6, 4.5, 0)
anchor("great-rack", 0, 0.6, -46, 0)
n = 0
for (r, off) in [(22, 0.0), (36, math.pi / 8), (66, 0.0)]:
    for q in range(8):
        # the first spot free of pillars, tombs and statues, walking round from its place
        for t in range(200):
            a = q * math.pi / 4 + off + math.pi / 16 + (t // 2) * 0.01 * (1 if t % 2 else -1)
            x, z = math.cos(a) * r, math.sin(a) * r
            if clear(x, z):
                break
        n += 1
        anchor(f"spawn-{n}", x, 0, z, math.atan2(x, z))

print("\n".join(out))
print(f"# {count} boxes", file=sys.stderr)
