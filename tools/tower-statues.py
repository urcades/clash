#!/usr/bin/env python3
"""The root city's statues (the Tower level; Ed, 2026-12-18): human figures of
an old civilisation that held beauty above all things. Classical nudes, robed
saints, winged angels, kings and queens, carved voxel by voxel from the
fighters' own bodies (the man and the woman), clothed, winged and crowned,
lightly worn by thousands of years, and merged into boxes.

    python3 tools/tower-statues.py game/models/tower-statues.txt

Run it after tools/root-city/vendor.py and tools/tower-city.mjs: it reads
  - the statue sites the city leaves (city.js's B.statues, in game mode: its
    figures, the domes' lanterns, and whatever other code pushes there):
    [x, y, z, kind, scale, yaw degrees (0 faces +z), far] in diorama metres,
  - game/models/tower-city.txt, to stand the saints' shrines against the
    quarter's walls (SHRINES below: each is snapped to the nearest solid
    wall behind it, and skipped if the wall has a door or window there),
and writes the statues' own part of the Tower's plan (place.rs runs tower.txt,
tower-city.txt and this file together). It declares its own two materials,
statue (marble) and bronze (patina), drawn smooth (the ice pattern: no joints
between the little boxes and no wear paint; render.js takes 32 materials);
the shrines' stone, gold for crowns, wreaths and haloes, and lamp for the
votive lights are tower.txt's.

Needs numpy and scipy. The carving (poses, wear, merging) is
tools/yard-statues.py's, loaded from it.
"""
import json, math, os, subprocess, sys
import numpy as np
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
_src = open(os.path.join(HERE, "yard-statues.py")).read()
_ns = {"__file__": os.path.join(HERE, "yard-statues.py"), "__name__": "yard_statues"}
exec(compile(_src[:_src.index("# ---- placing")], "yard-statues.py", "exec"), _ns)
BODIES, POSES, Rm, erode, merge, h3 = _ns["BODIES"], _ns["POSES"], _ns["R"], _ns["erode"], _ns["merge"], _ns["h3"]
VX = 20
COLOSSUS = 5.2  # the Tower Road's kings and queens: times life size (city.js drew its figures 4.2 high on 3.8 m plinths)
TZ = -175  # the Tower's axis in the diorama (z; -130 before the Tower was widened, 2026-12-20); the plan's z is the diorama's + 175 m

# ---- poses: part -> (rx, ry, rz) degrees about its pivot in its parent's frame
# (x the body's left, y up, z forward; an arm raised forward is rx -; a left arm out is rz +)
POSES.update({
    # a standing nude, weight on the right leg, the left knee forward, the head turned
    "contra": {"head": (6, -16, 0), "hips": (0, 0, 3), "torso": (0, 4, -3), "left-leg": (-12, 0, 4), "right-leg": (2, 0, -2),
               "upper-left-arm": (-12, 0, 8), "lower-left-arm": (-62, 0, 0), "upper-right-arm": (2, 0, -5), "lower-right-arm": (-8, 0, 0)},
    # a modest Venus: one arm across the breast, the other before the hips
    "pudica": {"head": (12, 22, 0), "hips": (0, 0, -3), "torso": (4, -6, 3), "left-leg": (-10, 0, -3), "right-leg": (2, 0, 1),
               "upper-right-arm": (-28, 0, 14), "lower-right-arm": (-105, 0, 32), "upper-left-arm": (-14, 0, -6), "lower-left-arm": (-38, 0, -18)},
    # victory: one arm raised high with a wreath, the other out and down, looking up
    "victory": {"head": (-14, 0, 0), "torso": (-4, 0, 0), "left-leg": (-14, 0, 0), "right-leg": (6, 0, 0),
                "upper-right-arm": (-160, 0, -12), "lower-right-arm": (-12, 0, 0), "upper-left-arm": (-14, 0, 34), "lower-left-arm": (-30, 0, 0)},
    # a blessing saint: the right hand raised, a book at the waist, the head bowed
    "bless": {"head": (14, 0, 0), "upper-right-arm": (-28, 0, -12), "lower-right-arm": (-118, 0, 18),
              "upper-left-arm": (-18, 0, 8), "lower-left-arm": (-82, 0, -24), "left-leg": (-6, 0, 0)},
    # a king: a staff held out at the right, the left hand to the breast
    "regal": {"head": (-4, 0, 0), "upper-right-arm": (-22, 0, -16), "lower-right-arm": (-58, 0, 10),
              "upper-left-arm": (-14, 0, 6), "lower-left-arm": (-98, 0, -34), "left-leg": (-6, 0, 2)},
    # a queen: an orb held out at the left, the right hand at her side
    "queen": {"head": (3, 8, 0), "upper-left-arm": (-16, 0, 12), "lower-left-arm": (-72, 0, -8),
              "upper-right-arm": (-6, 0, -6), "lower-right-arm": (-22, 0, 0), "right-leg": (-6, 0, -2)},
    # a nymph pouring from a jar held at the hip
    "pour": {"head": (24, -12, 0), "torso": (6, -8, 0), "left-leg": (-10, 0, 2),
             "upper-left-arm": (-26, 0, -10), "lower-left-arm": (-62, 0, -30), "upper-right-arm": (-30, 0, 12), "lower-right-arm": (-58, 0, 30)},
})

PIX = {b: {p["id"]: i for i, p in enumerate(BODIES[b])} for b in BODIES}


def posed(body, pose):
    """Each part's rest->posed transform (3x3, translation), in the body's frame (mm)."""
    parts = BODIES[body]; P = POSES[pose]
    order = [PIX[body]["hips"]]; seen = set(order)
    while len(order) < len(parts):
        for i, p in enumerate(parts):
            if i not in seen and p["parent"] in seen: order.append(i); seen.add(i)
    M = {}
    for i in order:
        p = parts[i]; piv = np.array(p["pivot"], float); r = Rm(*P.get(p["id"], (0, 0, 0)))
        if p["parent"] < 0: M[i] = (r, piv - r @ piv)
        else:
            Ap, tp = M[p["parent"]]; M[i] = (Ap @ r, Ap @ (piv - r @ piv) + tp)
    return order, M


class Fig:
    """Point clouds (mm, the body's posed frame) by material, before placing."""
    def __init__(self, body, pose, h):
        self.body, self.pose, self.h = body, pose, h
        self.order, self.M = posed(body, pose)
        self.pts = {}

    def at(self, part, p):
        A, t = self.M[PIX[self.body][part]]
        return A @ np.asarray(p, float) + t

    def put(self, mat, pts, part=None):
        pts = np.asarray(pts, float).reshape(-1, 3)
        if not len(pts): return
        if part is not None:
            A, t = self.M[PIX[self.body][part]]; pts = pts @ A.T + t
        self.pts.setdefault(mat, []).append(pts)

    def flesh(self, mat, lost=(), thicken=None):
        """The body's own voxels, sampled finely enough for the grid; `thicken` grows parts by n
        voxels (the cloth of a chiton over the torso, sleeves)."""
        thicken = thicken or {}
        n = max(1, math.ceil(VX / self.h))
        off = (np.arange(n) + 0.5) / n - 0.5
        O = np.array(np.meshgrid(off, off, off)).reshape(3, -1).T * VX
        for i in self.order:
            p = BODIES[self.body][i]
            if p["id"] in lost or not p["cells"]: continue
            c = np.array(p["cells"], int)[:, :3]
            k = thicken.get(p["id"], 0)
            if k:
                lo = c.min(0) - k; G = np.zeros(c.max(0) - lo + 1 + k, bool); G[tuple((c - lo).T)] = True
                G = ndimage.binary_dilation(G, ndimage.generate_binary_structure(3, 1), iterations=k)
                c = np.argwhere(G) + lo
            piv = np.array(p["pivot"], float)
            pts = (piv + c[:, None, :] * VX + O[None]).reshape(-1, 3)
            self.put(mat, pts, p["id"])

    # -- shapes, all filled
    def grid(self, lo, hi):
        h = self.h
        ax = [np.arange(lo[k], hi[k] + h, h) for k in range(3)]
        return np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3)

    def ellipsoid(self, mat, c, r, part=None, keep=None):
        c = np.asarray(c, float); r = np.asarray(r, float)
        g = self.grid(c - r, c + r); q = (g - c) / r
        m = (q ** 2).sum(1) <= 1
        if keep is not None: m &= keep(g)
        self.put(mat, g[m], part)

    def rod(self, mat, a, b, r, part=None):
        a = np.asarray(a, float); b = np.asarray(b, float); L = np.linalg.norm(b - a); d = (b - a) / L
        s = np.arange(0, L + self.h, self.h)
        u = np.cross(d, [0, 1, 0] if abs(d[1]) < 0.9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
        rr = np.arange(-r, r + self.h, self.h); U, V = np.meshgrid(rr, rr); m = U ** 2 + V ** 2 <= r * r
        disc = U[m][:, None] * u + V[m][:, None] * v
        self.put(mat, (a + s[:, None, None] * d + disc[None]).reshape(-1, 3), part)

    def ring(self, mat, c, r, w, t, normal, part=None):
        """A flat annulus (r-w..r) t thick about `normal` (a wreath, a halo, a crown's band)."""
        c = np.asarray(c, float); n = np.asarray(normal, float); n /= np.linalg.norm(n)
        u = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(n, u)
        rr = np.arange(-r, r + self.h, self.h); U, V = np.meshgrid(rr, rr); d = np.hypot(U, V); m = (d <= r) & (d >= r - w)
        tt = np.arange(-t / 2, t / 2 + 1e-6, self.h)
        pts = c + (U[m][:, None] * u + V[m][:, None] * v)[:, None, :] + tt[None, :, None] * n
        self.put(mat, pts.reshape(-1, 3), part)

    def skirt(self, mat, y0, y1, r0, r1, z0=0.0, folds=9, depth=0.12, flare=0.0):
        """A long robe from the waist (y1, radii r1) to the hem (y0, radii r0), in deep vertical
        folds; `flare` swings the hem back (wind on an angel's chiton)."""
        g = self.grid((-r0[0] * 1.4, y0, -r0[1] * 1.4 + z0 - flare), (r0[0] * 1.4, y1, r0[1] * 1.4 + z0))
        t = np.clip((y1 - g[:, 1]) / (y1 - y0), 0, 1) ** 0.8
        rx = r1[0] + (r0[0] - r1[0]) * t; rz = r1[1] + (r0[1] - r1[1]) * t
        zc = z0 * t - flare * t * t
        a = np.arctan2(g[:, 2] - zc, g[:, 0])
        k = 1 + depth * t * np.cos(folds * a + 0.7 * np.sin(g[:, 1] / 210))
        m = (g[:, 0] / (rx * k)) ** 2 + ((g[:, 2] - zc) / (rz * k)) ** 2 <= 1
        self.put(mat, g[m])

    def mantle(self, mat, y0, y1, w1, w0, part="torso"):
        """A cloak hanging from the shoulders down the back, wider at the hem, in folds."""
        g = self.grid((-w0, y0, -260), (w0, y1, -60))
        t = np.clip((y1 - g[:, 1]) / (y1 - y0), 0, 1)
        w = w1 + (w0 - w1) * t
        back = -105 - 120 * t - 30 * np.cos(g[:, 0] / 45.0) * t
        m = (np.abs(g[:, 0]) <= w) & (g[:, 2] <= back + 45) & (g[:, 2] >= back)
        self.put(mat, g[m])

    def wing(self, mat, side, spread, L=1150, broken=0.0, part="torso"):
        """A feathered wing from the shoulder blade: `spread` 1 raised high, 0.5 half open, 0 folded
        down the back. Coverts near the root, long primaries at the tip, the trailing edge in
        scallops a feather wide. In the torso's rest frame."""
        sx = 1 if side == "left" else -1
        D = np.array([sx * (0.15 + 0.55 * spread), -0.75 + 1.55 * spread, -0.65 + 0.3 * spread]); D /= np.linalg.norm(D)
        C0 = np.array([sx * 0.05, -1.0, -0.35 + 0.2 * spread]); C = C0 - D * (C0 @ D); C /= np.linalg.norm(C)
        N = np.cross(D, C)
        root = np.array([sx * 75, 1330, -95])
        h = self.h; out = []
        Lk = L * (1 - broken)
        for s in np.arange(0, Lk, h * 0.9):
            f = s / L
            chord = 380 * (1 - f) ** 0.5 + 260 * f + 90 * abs(math.sin(math.pi * s / 140)) * f
            if f > 0.82: chord *= max(0.15, 1 - (f - 0.82) / 0.2)
            T = 70 * (1 - f) + 22
            arch = 110 * math.sin(math.pi * min(1, f * 1.15))
            for c in np.arange(0, chord, h * 0.9):
                for n in np.arange(-T / 2, T / 2 + 1e-6, h * 0.9):
                    out.append(root + D * s - C * arch * 0.4 + C * c + N * n)
        self.put(mat, np.array(out), part)

    def hair(self, mat, long=False, part="head"):
        # a cap of hair over the crown and back of the head (curls on the men, a knot on the women)
        self.ellipsoid(mat, (0, 1680, -5), (96, 108, 108), part, keep=lambda g: (g[:, 1] > 1655 - 60 * (g[:, 2] < -30)) & (g[:, 2] < 70))
        if long:
            self.ellipsoid(mat, (0, 1705, -112), (62, 58, 52), part)
            self.ellipsoid(mat, (0, 1560, -70), (88, 120, 40), part)

    def crown(self, mat, king=True, part="head"):
        self.ring(mat, (0, 1748, 8), 108, 30, 60, (0, 1, 0), part)
        n = 8 if king else 5
        for k in range(n):
            a = 2 * math.pi * k / n + math.pi / 2
            if not king and math.sin(a) < -0.2: continue  # a diadem: points across the front
            p = np.array([math.cos(a) * 94, 1778, 8 + math.sin(a) * 94])
            self.rod(mat, p, p + [0, 70 if king else (95 if math.sin(a) > 0.9 else 55), 0], 16, part)


def place(fig, at, yaw, scale, gv, tilt=(0, 0, 0), wear=0.18, seed=1, keep=None):
    """The figure onto the plan's grid: rotated, scaled, its feet's middle at `at` (mm, plan
    coords), worn. Returns {mat: cells}, cells in gv units."""
    root = Rm(0, yaw, 0) @ Rm(*tilt)
    out = {}
    allc = set()
    for mat in ("gold", "statue", "bronze"):  # later wins: the body over its gilt
        if mat not in fig.pts: continue
        P = np.concatenate(fig.pts[mat]) @ root.T * scale
        out[mat] = P
    lo_y = min(P[:, 1].min() for P in out.values())
    cells = {}
    for mat, P in out.items():
        g = np.round((P + [at[0], at[1] - lo_y, at[2]]) / gv).astype(int)
        g = np.unique(g, axis=0)
        cells[mat] = set(map(tuple, g))
    # one solid: the body wins where things overlap; wear on the whole surface
    body = set().union(*cells.values())
    _ns["GV"] = gv
    worn = erode(body, wear, seed, passes=2, scale=scale) if wear > 0 else body
    worn = _ns["main_body"](worn)
    if keep: worn = {c for c in worn if keep(c[0] * gv, c[1] * gv, c[2] * gv)}
    res = {}
    gold = cells.get("gold", set())
    for mat, cs in cells.items():
        if mat == "gold": res[mat] = cs & worn
        else: res[mat] = (cs - gold) & worn
    return res


OUT = []
COUNT = {"boxes": 0, "statues": 0}


def emit(cells, gv, name="st"):
    for mat, cs in cells.items():
        for (x0, y0, z0, x1, y1, z1) in merge(cs):
            X0, Y0, Z0, X1, Y1, Z1 = (np.array([x0, y0, z0, x1, y1, z1]) * gv - gv // 2).tolist()
            # (one pattern block the size of the statue and more: no joint lines drawn between
            # its boxes, which would show it as a mosaic of little stones)
            OUT.append(f"box {name} {mat} {X0} {Y0} {Z0} {X1} {Y1} {Z1} 48000 48000 48000 0 0")
            COUNT["boxes"] += 1
    COUNT["statues"] += 1


# (the Tower's world) the town's carves, plan mm: the Pit's basin and the gun
# Shooting Gallery's block (tools/tower-city.mjs); a statue there stood on a
# house that's gone, so nothing of it is kept
CARVES = [(-64000, -336000, 64000, -208000), (-250000, -306000, -114000, -194000)]


def carved(v):
    cx, cz = (v[0] + v[3]) / 2, (v[2] + v[5]) / 2
    return any(a < cx < c and b < cz < d for (a, b, c, d) in CARVES)


def box(mat, x0, y0, z0, x1, y1, z1, name="sh"):
    v = [round(a) for a in (x0, y0, z0, x1, y1, z1)]
    if v[3] - v[0] < 1 or v[4] - v[1] < 1 or v[5] - v[2] < 1: return
    if carved(v): return
    OUT.append(f"box {name} {mat} {' '.join(map(str, v))} {min(48000, v[3] - v[0])} {v[4] - v[1]} {min(48000, v[5] - v[2])} 0 0")
    COUNT["boxes"] += 1


# ---- the kinds of statue
def angel(h, mat="bronze", spread=1.0, pose="victory", body="woman", broken=0.0, wreath=True):
    f = Fig(body, pose, h)
    f.flesh(mat, thicken={"torso": 1, "upper-left-arm": 1, "upper-right-arm": 1})
    f.skirt(mat, 120, 1010, (230, 170), (165, 115), z0=20, folds=8, depth=0.14, flare=90)
    f.hair(mat, long=body == "woman")
    for s in ("left", "right"): f.wing(mat, s, spread, broken=broken if s == "left" else 0)
    if wreath and pose == "victory":
        c = f.at("right-hand", (-290, 800, 0)); f.ring("gold", c + [0, 110, 0], 115, 32, 40, (0, 0, 1))
    return f


def nude(h, body, pose, mat="statue", lost=()):
    f = Fig(body, pose, h)
    f.flesh(mat, lost)
    f.hair(mat, long=body == "woman")
    if body == "man": f.ring(mat, (0, 1720, 5), 104, 26, 34, (0, 1, 0), "head")  # a laurel band
    return f


def saint(h, body, pose, mat="statue", lost=(), halo=True):
    f = Fig(body, pose, h)
    f.flesh(mat, lost, thicken={"torso": 2, "hips": 2, "upper-left-arm": 2, "upper-right-arm": 2, "lower-left-arm": 1, "lower-right-arm": 1})
    f.skirt(mat, 60, 1060, (250, 200), (175, 125), z0=25, folds=11, depth=0.1)
    if body == "woman":  # a veil over the head and shoulders
        f.ellipsoid(mat, (0, 1660, -12), (108, 140, 112), "head", keep=lambda g: (g[:, 1] > 1600) & (g[:, 2] < 60))
        f.ellipsoid(mat, (0, 1470, -40), (190, 110, 110), "torso", keep=lambda g: g[:, 2] < 40)
    else:
        f.hair(mat); f.ellipsoid(mat, (0, 1585, 55), (66, 72, 46), "head", keep=lambda g: g[:, 1] < 1625)  # a beard
    if halo: f.ring("gold", (0, 1700, -150), 210, 40, 24, (0, 0, 1), "head")
    if pose == "bless":
        c = f.at("left-hand", (290, 860, 0)); f.ellipsoid(mat, c + [0, 30, 40], (110, 150, 50))  # a book
    return f


def royal(h, king, mat="statue"):
    f = Fig("man" if king else "woman", "regal" if king else "queen", h)
    f.flesh(mat, thicken={"torso": 2, "hips": 2, "upper-left-arm": 2, "upper-right-arm": 2, "lower-left-arm": 1, "lower-right-arm": 1})
    f.skirt(mat, 40, 1080, (290, 250), (180, 130), z0=30, folds=13, depth=0.09)
    f.mantle(mat, 120, 1460, 250, 420)
    f.crown("gold", king)
    if king:
        f.hair(mat); f.ellipsoid(mat, (0, 1570, 50), (78, 95, 52), "head", keep=lambda g: g[:, 1] < 1625)
        c = f.at("right-hand", (-290, 850, -10))
        f.rod(mat, (c[0], 60, c[2]), (c[0], c[1] + 650, c[2]), 26)
        f.ellipsoid("gold", (c[0], c[1] + 700, c[2]), (60, 70, 60)); f.rod("gold", (c[0], c[1] + 740, c[2]), (c[0], c[1] + 860, c[2]), 18)
    else:
        f.hair(mat, long=True)
        c = f.at("left-hand", (290, 850, -10)); f.ellipsoid("gold", c + [0, 75, 10], (75, 75, 75)); f.rod("gold", c + [0, 140, 10], c + [0, 230, 10], 14)
    return f


def nymph(h, mat="statue"):
    f = Fig("woman", "pour", h)
    f.flesh(mat)
    f.hair(mat, long=True)
    a = f.at("left-hand", (290, 860, 0)); b = f.at("right-hand", (-290, 860, 0)); c = (a + b) / 2 + [0, 60, 70]
    f.ellipsoid(mat, c, (120, 170, 120))
    f.rod(mat, c + [0, 120, 60], c + [0, 60, 230], 45)  # the jar's lip, tipped forward
    return f, c + [0, 60, 250]


if __name__ == "__main__" and "--preview" in sys.argv:
    # orthographic silhouettes of each kind, for eyeballing poses: /tmp/statues-preview.png
    from PIL import Image
    kinds = [("angel", angel(20)), ("nude-m", nude(20, "man", "contra")), ("nude-w", nude(20, "woman", "pudica")),
             ("saint-w", saint(20, "woman", "pray")), ("saint-m", saint(20, "man", "bless")), ("king", royal(20, True)),
             ("queen", royal(20, False)), ("nymph", nymph(20)[0])]
    tiles = []
    for name, f in kinds:
        P = np.concatenate([np.concatenate(v) for v in f.pts.values()])
        for ax, (i, j) in (("front", (0, 1)), ("side", (2, 1))):
            img = np.zeros((130, 110), np.uint8)
            u = np.clip(((P[:, i] + 1100) / 20).astype(int), 0, 109); v = np.clip(129 - ((P[:, 1] + 300) / 20).astype(int), 0, 129)
            img[v, u] = 255
            tiles.append(img)
    W = np.concatenate([np.concatenate(tiles[k:k + 2], 1) for k in range(0, len(tiles), 2)], 1)
    Image.fromarray(W).resize((W.shape[1] * 2, W.shape[0] * 2), Image.NEAREST).save("/tmp/statues-preview.png")
    sys.exit(0)


# ---- the city's sites
def sites():
    js = ("import { createRequire } from 'node:module'; globalThis.window = globalThis;"
          f"createRequire(import.meta.url)({json.dumps(os.path.join(HERE, 'root-city', 'city.js'))});"
          "process.stdout.write(JSON.stringify(City.build('antique', { game: true }).B.statues || []));")
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], check=True, capture_output=True, text=True).stdout)


def mmxyz(x, y, z):
    return (x * 1000, y * 1000, (z - TZ) * 1000)


def hseed(*v):
    return h3(*(int(round(a * 10)) for a in v), 77)


def statue_at(f, x, y, z, yaw, scale, gv, wear=0.18, seed=1):
    at = mmxyz(x, y, z)
    emit(place(f, at, yaw, scale, gv, wear=wear, seed=seed), gv)


def grain(x, z):
    """The voxel (mm) a statue at (x, z) is carved in: fine in the hub (the Canal Quarter round
    Hall Square's fountain, the Tower Road), coarser with distance; the far city's are seen
    through the fog against the sky, as silhouettes."""
    d = math.hypot(x, z - 30)
    return 40 if d < 80 else 120 if d < 200 else 220 if d < 350 else 320


def city_statues():
    kings = 0
    for st in sites():
        x, y, z, kind, s = st[:5]
        yaw = st[5] if len(st) > 5 else 0
        r = hseed(x, y, z)
        if kind == "colossus":  # the Tower Road's colossi: kings and queens, alternating across and along the road
            king = (x < 0) == (round(z) % 20 == 12)
            statue_at(royal(120 / COLOSSUS / 1.8, king), x, y, z, 0, COLOSSUS, 120, wear=0.06, seed=int(r * 1000))
            kings += king
        elif kind == "fountain":  # a nymph pouring from a jar into the basin
            f, mouth = nymph(40 / s / 1.8)
            statue_at(f, x, y, z, yaw, s, 40, wear=0.05, seed=7)
            pour = st[7] if len(st) > 7 else y - 0.95
            mx, my, mz = x + mouth[0] * s / 1000, y + mouth[1] * s / 1000, z + mouth[2] * s / 1000
            for k in range(14):  # the stream falling forward out of the lip
                t = k / 14; t1 = (k + 1) / 14
                ya, yb = my - (my - pour) * t1, my - (my - pour) * t
                zc = mz + 0.25 * t
                X0, Y0, Z0 = mmxyz(mx - 0.045, ya, zc - 0.045); X1, Y1, Z1 = mmxyz(mx + 0.045, yb, zc + 0.045)
                box("water", X0, Y0, Z0, X1, Y1, Z1, "stream")
        elif kind == "bronze":  # the bridge's crown: a bronze angel, wings half open, facing the walk
            statue_at(angel(40 / s / 1.8, spread=0.55, pose="bless", body="man", wreath=False), x, y, z, -90, s, 40, wear=0.05, seed=3)
        elif kind == "angel":  # the domes' lanterns and the towers' tops: bronze angels
            gv = grain(x, z)
            pose = "victory" if r < 0.7 else "orant"
            body = "woman" if (r * 7) % 1 < 0.6 else "man"
            f = angel(gv / s / 1.8, spread=0.75 + 0.25 * ((r * 13) % 1), pose=pose, body=body, broken=0.35 if (r * 29) % 1 < 0.1 else 0)
            statue_at(f, x, y, z, yaw, s, gv, wear=0.05 if gv <= 40 else 0, seed=int(r * 1000))
        elif kind == "saint":  # a saint's niche another part of the city made (the gate house, the skyline's fronts)
            k = int(r * 5)
            body, pose = [("woman", "pray"), ("man", "bless"), ("woman", "orant"), ("man", "pray"), ("woman", "mourn")][k]
            gv = grain(x, z)
            statue_at(saint(gv / s / 1.8, body, pose), x, y, z, yaw, s, gv, wear=0.06, seed=int(r * 1000))
        else:  # any other figure: a classical nude in marble
            statue_at(nude(40 / s / 1.8, "man" if r < 0.5 else "woman", "contra" if r < 0.5 else "pudica"), x, y, z, yaw, s, 40, wear=0.06, seed=int(r * 1000))
    return kings


# ---- saints' shrines against the quarter's walls
# Found, not placed by hand: the quarter's walls rasterised at a few heights (0.1 m cells), every
# stretch of outdoor wall facing open street that is solid 2 m wide and 5.2 m high (no door, stall
# or window low down) with 1 m clear before it, then picked greedily, far apart. Kept off the
# townsfolk's walks (Hall Square's loop at x +-11..12, z 24..40; Lantern Quay along z
# 16.25..16.75; the Tower Road at x 0.5..1.5), in diorama metres.
HUB = (-46, 46, -40, 52)          # x0, x1, z0, z1: where shrines may go (the Canal Quarter, the Tower Road's head)
MAX_SHRINES = 12
SPACING = 13.0                    # m between shrines
WALKS = [(-12.6, -10.4, 23, 41.5), (10.4, 12.6, 23, 41.5), (-12.6, 12.6, 23, 25), (-12.6, 12.6, 39.5, 41.5),
         (-45, 45, 15.6, 17.4), (-0.2, 2.2, -52, 22)]
CELL = 100                        # mm
LEVELS = (300, 1000, 1800, 2600, 3400, 4300, 5200, 8000)  # the shrine stands 5.2 m high; above it, open sky


class Solid:
    """tower-city.txt's boxes over the hub, rasterised at LEVELS (mm above the street)."""
    def __init__(self, path):
        x0, x1, z0, z1 = HUB
        self.ox, self.oz = (x0 - 4) * 1000, (z0 - 4 - TZ) * 1000
        nx, nz = int((x1 - x0 + 8) * 1000 / CELL), int((z1 - z0 + 8) * 1000 / CELL)
        self.g = np.zeros((len(LEVELS), nx, nz), bool)
        self.floor = np.full((nx, nz), -9999, int)
        for l in open(path):
            if not l.startswith("box "): continue
            w = l.split(); m = w[2]
            if m in ("water", "leaf", "cloth"): continue
            bx0, by0, bz0, bx1, by1, bz1 = map(int, w[3:9])
            i0, i1 = max(0, (bx0 - self.ox) // CELL), min(nx, -(-(bx1 - self.ox) // CELL))
            j0, j1 = max(0, (bz0 - self.oz) // CELL), min(nz, -(-(bz1 - self.oz) // CELL))
            if i0 >= i1 or j0 >= j1: continue
            for k, v in enumerate(LEVELS):
                if by0 <= v < by1: self.g[k, i0:i1, j0:j1] = True
            if by1 <= 1500: np.maximum(self.floor[i0:i1, j0:j1], by1, out=self.floor[i0:i1, j0:j1])

    def find(self):
        """Wall faces fit for a shrine: [(score, x, z of the face (mm), yaw)]."""
        g = self.g; nx, nz = g.shape[1:]
        wallp = g[:7].all(0)            # solid from 0.3 to 5.2 m
        free = ~g[:7].any(0)            # open street (no awning, balcony or eave over it)
        out = []
        for yaw, (di, dj) in ((0, (0, 1)), (180, (0, -1)), (90, (1, 0)), (-90, (-1, 0))):
            # a face: the cell is wall, the one in front free; across 2 m (u) solid, 1 m deep (w) free
            for i in range(12, nx - 12):
                for j in range(12, nz - 12):
                    if not wallp[i, j] or not free[i + di, j + dj]: continue
                    ui, uj = abs(dj), abs(di)
                    us = range(-10, 11)
                    if not all(wallp[i + ui * u, j + uj * u] and wallp[i + ui * u - di, j + uj * u - dj] for u in us): continue
                    if not all(free[i + ui * u + di * w, j + uj * u + dj * w] and not g[7, i + ui * u + di * w, j + uj * u + dj * w]
                               for u in (-10, -5, 0, 5, 10) for w in range(1, 11)): continue
                    fl = self.floor[i + di * 5, j + dj * 5]
                    if not (-300 <= fl <= 700): continue
                    x = self.ox + (i + 0.5 + di * 0.5) * CELL; z = self.oz + (j + 0.5 + dj * 0.5) * CELL
                    out.append((x, z, yaw, fl))
        return out


def pick(cands):
    chosen = []
    def bad(x, z, yaw):
        dx, dz = x / 1000, z / 1000 + TZ
        nx_, nz_ = math.sin(math.radians(yaw)), math.cos(math.radians(yaw))
        for (a0, a1, b0, b1) in WALKS:  # the shrine's footprint, 2 m wide and 0.8 m deep, off the walks
            fx0 = min(dx - abs(nz_) * 1.1, dx + nx_ * 0.8) - 0.1; fx1 = max(dx + abs(nz_) * 1.1, dx + nx_ * 0.8) + 0.1
            fz0 = min(dz - abs(nx_) * 1.1, dz + nz_ * 0.8) - 0.1; fz1 = max(dz + abs(nx_) * 1.1, dz + nz_ * 0.8) + 0.1
            if fx0 < a1 and fx1 > a0 and fz0 < b1 and fz1 > b0: return True
        return False
    # nearest the hub's heart (the fountain, (0, 33)) first, so the square and the quay get theirs
    cands = sorted(cands, key=lambda c: math.hypot(c[0] / 1000, c[1] / 1000 + TZ - 30))
    for c in cands:
        if bad(*c[:3]): continue
        if any(math.hypot(c[0] - o[0], c[1] - o[1]) < SPACING * 1000 for o in chosen): continue
        chosen.append(c)
        if len(chosen) == MAX_SHRINES: break
    return chosen


def shrine(n, wx, wz, yaw, y0):
    """A saint's shrine on a wall's face at (wx, wz) mm, facing `yaw`, its step on y0."""
    nx, nz = round(math.sin(math.radians(yaw))), round(math.cos(math.radians(yaw)))
    ux, uz = nz, -nx
    def b(mat, u0, u1, v0, v1, w0, w1):
        pts = [(wx + ux * u + nx * w, wz + uz * u + nz * w) for u in (u0, u1) for w in (w0, w1)]
        xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
        box(mat, min(xs), y0 + v0, min(zs), max(xs), y0 + v1, max(zs))
    b("trim", -1000, 1000, 0, 180, -20, 720)                 # the step
    b("marble", -800, 800, 180, 1000, -20, 500)              # the altar
    b("trim", -880, 880, 1000, 1080, -20, 580)               # its slab
    for s_ in (-1, 1):
        u0, u1 = sorted((s_ * 620, s_ * 820))
        b("marble", u0, u1, 1080, 3300, -20, 300)            # pilasters
        b("trim", u0 - 40, u1 + 40, 3300, 3450, -20, 360)    # capitals
        b("trim", u0 - 30, u1 + 30, 1080, 1200, -20, 330)    # bases
        b("leaf", s_ * 900 - 120, s_ * 900 + 120, 180, 520, 520, 700)  # flowers on the step
    b("copper", -620, 620, 1080, 3450, -20, 40)              # the niche's back, a patina'd mosaic
    for k in range(9):  # the arch over it: a ring of stone, the lunette's mosaic inside it
        u0 = -820 + k * 1640 / 9; u1 = u0 + 1640 / 9; uc = (u0 + u1) / 2
        ho = math.sqrt(max(0, 820 ** 2 - uc ** 2)); hi = math.sqrt(max(0, 620 ** 2 - uc ** 2))
        b("trim", u0, u1, 3450 + hi, 3450 + ho, -20, 340)
        if hi > 0: b("gold", u0, u1, 3450, 3450 + hi, -20, 60)
    for k in range(8):  # a stepped pediment
        hw = 980 - k * 120
        b("trim", -hw, hw, 4270 + k * 90, 4360 + k * 90, -20, 380)
    b("gold", -70, 70, 4990, 5170, 120, 260)                 # a gilt finial
    for u in (-480, 0, 480):  # votive lights on the altar's front edge
        b("marble", u - 30, u + 30, 1080, 1200, 420, 480)
        b("lamp", u - 22, u + 22, 1200, 1260, 428, 472)
    OUT.append(f"anchor candle-shrine-{n} {round(wx + nx * 450)} {y0 + 1300} {round(wz + nz * 450)} 0")
    body, pose = [("woman", "pray"), ("man", "bless"), ("woman", "orant"), ("man", "pray"), ("woman", "mourn")][n % 5]
    sx, sy, sz = wx + nx * 230, y0 + 1080, wz + nz * 230
    s = 0.82
    emit(place(saint(40 / s / 1.8, body, pose), (sx, sy, sz), yaw, s, 40, wear=0.06, seed=900 + n), 40)


# ---- classical nudes on pedestals along Lantern Quay's canal edge (diorama x; z 10.3, facing
# the quay), each skipped if anything stands there (a lamp, a tree, a ladder's head)
QUAY_NUDES = (-44, -34, -16, 16, 28, 46)


def quay_nudes(S):
    made = 0
    for n, x in enumerate(QUAY_NUDES):
        X, _, Z = mmxyz(x, 0, 10.3)
        i, j = int((X - S.ox) // CELL), int((Z - S.oz) // CELL)
        if S.g[:7, i - 7:i + 8, j - 7:j + 8].any():
            print(f"  quay nude at x {x}: something stands there", file=sys.stderr); continue
        y0 = int(S.floor[i, j])
        box("trim", X - 650, y0, Z - 650, X + 650, y0 + 250, Z + 650, "pd")      # plinth, die, cornice
        box("marble", X - 520, y0 + 250, Z - 520, X + 520, y0 + 1450, Z + 520, "pd")
        box("trim", X - 600, y0 + 1450, Z - 600, X + 600, y0 + 1600, Z + 600, "pd")
        man = n % 2 == 0
        emit(place(nude(40 / 1.15 / 1.8, "man" if man else "woman", "contra" if man else "pudica"), (X, y0 + 1600, Z), 0, 1.15, 40, wear=0.06, seed=700 + n), 40)
        made += 1
    return made


HEADER = """# The root city's statues (Ed, 2026-12-18): classical nudes, robed saints in
# shrines, bronze angels on the domes, kings and queens on the Tower Road, the
# fountain's nymph. Written by tools/tower-statues.py from the city's statue
# sites (tools/root-city/city.js, game mode) and tower-city.txt's walls: rerun
# it, don't edit by hand. Its own materials: carved marble and patina'd bronze,
# smooth (no joints drawn between their little boxes, no wear paint); the rest
# are tower.txt's.
material statue  stone  ice      228 222 208  3  2700
material bronze  stone  ice      84 136 112   4  8800
matter statue 2000 250 2000 1000 4 0
matter bronze 0 0 0 1200 0 0
"""

if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "game", "models", "tower-statues.txt")
    kings = city_statues()
    S = Solid(os.path.join(ROOT, "game", "models", "tower-city.txt"))
    nudes = quay_nudes(S)
    spots = pick(S.find())
    for n, (x, z, yaw, fl) in enumerate(spots):
        shrine(n, x, z, yaw, fl)
        print(f"  shrine {n}: ({x / 1000:.1f}, {z / 1000 + TZ:.1f}) facing {yaw}", file=sys.stderr)
    made = len(spots)
    open(path, "w").write(HEADER + "\n".join(OUT) + "\n")
    print(f"{path}: {COUNT['statues']} statues ({made} in shrines), {COUNT['boxes']} boxes", file=sys.stderr)
