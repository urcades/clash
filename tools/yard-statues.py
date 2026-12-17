#!/usr/bin/env python3
"""The yard's statues (Shellshock; Ed, 2026-12-17): stone copies of the
fighters themselves (the man, the woman, the orc, the skeleton), posed,
worn (limbs lost, surface eaten) and merged into as few boxes as cover them.

    python3 tools/yard-statues.py game/models/yard.txt

Rewrites the statues' section of the yard (between the two `statues:`
marker comments at the end of the file; appended if missing) and adds the
materials it needs if the plan lacks them. Run again after moving anything.
Needs numpy and scipy. The bodies' voxels (yard-statues/bodies.json) were
dumped from game/src/voxels.rs (the man, the woman, the brute, the skeleton
at 20 mm).

Each statue is carved on its own grid (`gv`, mm): the life-size figures on
the terrace at 20 mm, the fighters' own voxel, so a player can take one for
a fighter; the rest (fountain and niche saints, the giants) at 40 mm, which
keeps the lot near 9k blocks (the yard's budget: project memory
yard-budget.md). Wear paint is the shader's, snapped to 20 mm, either way.
"""
import json, math, os, sys
import numpy as np
# ---- carving: pose a body, wear it, merge its voxels into boxes ----
GV = 20
BODIES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "yard-statues", "bodies.json")))
VX = 20
PIX = {p["id"]: i for i, p in enumerate(BODIES["man"])}

def R(rx=0, ry=0, rz=0):
    a, b, c = map(math.radians, (rx, ry, rz))
    X = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    Y = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
    Z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return Z @ Y @ X

# poses: part -> (rx, ry, rz) in degrees, about the part's pivot, in its parent's posed frame
# (x the body's left, y up, z forward; an arm raised forward is rx -; a left arm out is rz +)
POSES = {
    "rest": {},
    "pray": {"head": (22, 0, 0), "neck": (8, 0, 0), "upper-left-arm": (-28, 0, -14), "upper-right-arm": (-28, 0, 14),
             "lower-left-arm": (-112, 0, -22), "lower-right-arm": (-112, 0, 22), "left-hand": (0, 0, -10), "right-hand": (0, 0, 10)},
    "orant": {"head": (-18, 0, 0), "upper-left-arm": (0, 0, 125), "upper-right-arm": (0, 0, -125),
              "lower-left-arm": (0, 0, 25), "lower-right-arm": (0, 0, -25)},
    "mourn": {"head": (38, 0, 8), "neck": (12, 0, 0), "torso": (8, 0, 0), "upper-right-arm": (-50, 0, 10),
              "lower-right-arm": (-115, 0, 12), "upper-left-arm": (-12, 0, -8), "lower-left-arm": (-35, 0, 0)},
    "guard": {"head": (4, 14, 0), "upper-left-arm": (-8, 0, 6), "upper-right-arm": (-14, 0, -4), "lower-right-arm": (-40, 0, 0),
              "left-leg": (-6, 0, 2), "right-leg": (8, 0, -2)},
    "point": {"head": (-6, -10, 0), "upper-right-arm": (-100, 0, 8), "lower-right-arm": (-8, 0, 0), "upper-left-arm": (-6, 0, 10)},
    "fallen": {"head": (0, 30, 0), "upper-left-arm": (0, 0, 70), "lower-left-arm": (-40, 0, 0), "right-leg": (0, 0, -10)},
}

def pose_cells(body, pose, lost=(), root=np.eye(3), scale=1.0, sub=None):
    """World-grid cells (relative mm offsets / VX, ints) of a posed body, before placing."""
    parts = BODIES[body]; P = POSES[pose]
    M = {}  # part -> (3x3, translation) mapping rest body coords to posed coords
    order = [PIX["hips"]]
    seen = set(order)
    while len(order) < 16:
        for i, p in enumerate(parts):
            if i not in seen and p["parent"] in seen: order.append(i); seen.add(i)
    for i in order:
        p = parts[i]; piv = np.array(p["pivot"], float)
        r = R(*P.get(p["id"], (0, 0, 0)))
        if p["parent"] < 0: A, t = root @ r, root @ (piv - r @ piv)
        else:
            Ap, tp = M[p["parent"]]
            A, t = Ap @ r, Ap @ (piv - r @ piv) + tp
        M[i] = (A, t)
    if scale * VX / GV > 1.05:
        return smooth_cells(parts, order, M, lost, scale)
    n = sub or max(2, math.ceil(2.5 * scale * VX / GV))
    off = (np.arange(n) + 0.5) / n - 0.5
    O = np.array(np.meshgrid(off, off, off)).reshape(3, -1).T * VX
    cells, eyes = set(), set()
    for i in order:
        p = parts[i]
        if p["id"] in lost: continue
        c = np.array(p["cells"], float)
        if not len(c): continue
        piv = np.array(p["pivot"], float)
        pts = (piv + c[:, None, :3] * VX + O[None]).reshape(-1, 3)
        A, t = M[i]
        w = (pts @ A.T + t) * scale
        g = np.round(w / GV).astype(int)
        e = np.repeat(c[:, 3] > 0, len(O))
        for (x, y, z), ie in zip(map(tuple, g), e):
            cells.add((x, y, z))
            if ie: eyes.add((x, y, z))
    return cells, eyes

def smooth_cells(parts, order, M, lost, scale):
    """A body bigger than life: each part's voxels blurred into a field and sampled back on the
    20 mm world grid (so a giant is carved as finely as a man, not built of big cubes)."""
    from scipy import ndimage
    cells, eyes = set(), set()
    for i in order:
        p = parts[i]
        if p["id"] in lost or not p["cells"]: continue
        c = np.array(p["cells"], int)
        lo = c[:, :3].min(0) - 3; hi = c[:, :3].max(0) + 3
        occ = np.zeros(hi - lo + 1, float); eye = np.zeros_like(occ)
        occ[tuple((c[:, :3] - lo).T)] = 1.0
        eye[tuple((c[c[:, 3] > 0, :3] - lo).T)] = 1.0
        occ = ndimage.gaussian_filter(occ, 0.6)
        piv = np.array(p["pivot"], float); A, t = M[i]
        # world bbox of the part
        corners = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], float)
        w = ((piv + corners * VX) @ A.T + t) * scale
        g0 = np.floor(w.min(0) / GV).astype(int); g1 = np.ceil(w.max(0) / GV).astype(int)
        gx, gy, gz = np.meshgrid(*[np.arange(g0[k], g1[k] + 1) for k in range(3)], indexing="ij")
        G = np.stack([gx.ravel(), gy.ravel(), gz.ravel()], 1)
        src = ((G * GV / scale - t) @ A) - piv          # A orthonormal: inverse is A.T (row-vector form: @ A)
        sc = src / VX - lo
        val = ndimage.map_coordinates(occ, sc.T, order=1, mode="constant", cval=0.0)
        ev = ndimage.map_coordinates(eye, sc.T, order=1, mode="constant", cval=0.0)
        on = val > 0.42
        for q, e in zip(map(tuple, G[on]), ev[on] > 0.3):
            cells.add(q)
            if e: eyes.add(q)
    return cells, eyes

def h3(x, y, z, s):
    v = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (s * 2654435761)
    v &= 0xffffffff; v ^= v >> 13; v = (v * 0x5bd1e995) & 0xffffffff; v ^= v >> 15
    return v / 0xffffffff

def vnoise(x, y, z, f, s):
    xf, yf, zf = x / f, y / f, z / f
    xi, yi, zi = math.floor(xf), math.floor(yf), math.floor(zf)
    tx, ty, tz = xf - xi, yf - yi, zf - zi
    acc = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (tx if dx else 1 - tx) * (ty if dy else 1 - ty) * (tz if dz else 1 - tz)
                acc += w * h3(xi + dx, yi + dy, zi + dz, s)
    return acc

N6 = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
def erode(cells, amount, seed, passes=2, scale=1.0):
    """Eat the surface in patches: where a slow noise runs high, the open voxels go, a layer a pass
    (more from what faces up, as rain wears it); then loose voxels (touching one or none) drop."""
    cells = set(cells)
    if not cells: return cells
    f = 9 * max(1.0, (scale * VX / GV) ** 0.5)
    for k in range(passes):
        surf = [c for c in cells if any((c[0] + a, c[1] + b, c[2] + d) not in cells for a, b, d in N6)]
        gone = []
        for (x, y, z) in surf:
            up = (x, y + 1, z) not in cells
            n = vnoise(x, y, z, f, seed) * 0.85 + 0.15 * vnoise(x, y, z, f / 3, seed + 7)
            if n > 1 - amount * (0.45 + 0.35 * up) * (1 - 0.25 * k): gone.append((x, y, z))
        for c in gone: cells.discard(c)
    for _ in range(2):
        loose = [c for c in cells if sum((c[0] + a, c[1] + b, c[2] + d) in cells for a, b, d in N6) <= 1]
        for c in loose: cells.discard(c)
    return cells

def main_body(cells):
    """Only the largest 26-connected piece (a limb cut loose by the wear or a pose falls away)."""
    left = set(cells); best = set()
    while left:
        seed = left.pop(); comp = {seed}; stack = [seed]
        while stack:
            x, y, z = stack.pop()
            for a in (-1, 0, 1):
                for b in (-1, 0, 1):
                    for d in (-1, 0, 1):
                        q = (x + a, y + b, z + d)
                        if q in left: left.discard(q); comp.add(q); stack.append(q)
        if len(comp) > len(best): best = comp
    return best

def merge(cells):
    """Greedy boxes covering exactly `cells`, [x0,y0,z0,x1,y1,z1] in cells: the fewest of the six
    orders of growing a box along the axes."""
    best = None
    for order in ((0, 2, 1), (0, 1, 2), (1, 0, 2), (1, 2, 0), (2, 0, 1), (2, 1, 0)):
        out = merge_axes(cells, order)
        if best is None or len(out) < len(best): best = out
    return best

def merge_axes(cells, order):
    """Greedy boxes: grow along order[0], then order[1], then order[2], from the cells in that
    order's sweep."""
    if not cells: return []
    a = np.array(list(cells)); lo = a.min(0); hi = a.max(0)
    G = np.zeros(hi - lo + 1, bool); G[tuple((a - lo).T)] = True
    T = np.transpose(G, (order[2], order[1], order[0])).copy()
    S = T.shape; out = []
    for i in range(S[0]):
        for j in range(S[1]):
            k = 0
            while k < S[2]:
                if not T[i, j, k]: k += 1; continue
                k1 = k
                while k1 + 1 < S[2] and T[i, j, k1 + 1]: k1 += 1
                j1 = j
                while j1 + 1 < S[1] and T[i, j1 + 1, k:k1 + 1].all(): j1 += 1
                i1 = i
                while i1 + 1 < S[0] and T[i1 + 1, j:j1 + 1, k:k1 + 1].all(): i1 += 1
                T[i:i1 + 1, j:j1 + 1, k:k1 + 1] = False
                ext = {order[0]: (k, k1), order[1]: (j, j1), order[2]: (i, i1)}
                out.append(tuple(int(ext[ax][0] + lo[ax]) for ax in range(3)) + tuple(int(ext[ax][1] + 1 + lo[ax]) for ax in range(3)))
                k = k1 + 1
    return out

STATUE_COUNT = [0, 0]
def statue(name, body, pose, at, yaw_deg, scale=1.0, lost=(), wear=0.5, seed=1, tilt=(0, 0, 0),
           keep=None, mat="statue", eye_mat="hollow", sink=0, center=False, gv=20):
    """Carve one statue. `at` = (x, y, z) mm of its feet's middle; `yaw_deg` its facing (0 = +z).
    `keep(x, y, z)` in world mm may cut it (a relief's wall, the ground); `sink` mm buries the feet."""
    global GV
    GV = gv
    root = R(0, yaw_deg, 0) @ R(*tilt)
    cells, eyes = pose_cells(body, pose, lost, root, scale)
    cells = erode(cells, wear, seed, scale=scale)
    keep_eyes = eyes
    cells = main_body(cells); eyes = keep_eyes & cells
    miny = min(c[1] for c in cells)
    mx = round(sum(c[0] for c in cells) / len(cells)) if center else 0
    mz = round(sum(c[2] for c in cells) / len(cells)) if center else 0
    ox, oy, oz = round(at[0] / GV) - mx, round((at[1] - sink) / GV) - miny, round(at[2] / GV) - mz
    world = set()
    for (x, y, z) in cells:
        X, Y, Z = (x + ox) * GV, (y + oy) * GV, (z + oz) * GV
        if keep and not keep(X, Y, Z): continue
        world.add((x + ox, y + oy, z + oz))
    eyeset = {(x + ox, y + oy, z + oz) for (x, y, z) in eyes} & world
    for part, m, cs in ((name, mat, world - eyeset), (name + "-eyes", eye_mat, eyeset)):
        for (x0, y0, z0, x1, y1, z1) in merge(cs):
            X0, Y0, Z0, X1, Y1, Z1 = x0 * GV, y0 * GV, z0 * GV, x1 * GV, y1 * GV, z1 * GV
            box(part, m, X0, Y0, Z0, X1, Y1, Z1, X1 - X0, Y1 - Y0, Z1 - Z0)
            STATUE_COUNT[0] += 1
    STATUE_COUNT[1] += len(world)

GV_FOUNT, GV_NICHE, GV_FIG, GV_GIANT, GV_HEAD = 40, 40, 20, 40, 40
BEGIN = "# ---- statues: stone copies of the fighters (tools/yard-statues.py writes this section) ----"
END = "# ---- statues: end ----"
MATERIALS = [
    "material oldstone stone ashlar 150 146 132 10 2300",
    "material statue stone rock 158 154 140 14 2400",
    "material hollow stone rock 22 20 19 4 2400",
    "material pool stone water 46 58 52 10 1000",
]
MATTER = [
    "matter oldstone 3000 300 3000 1000 3 0",
    "matter statue 2000 250 2000 1000 4 0",
    "matter hollow 2000 250 2000 1000 4 0",
    "matter pool 2000 250 2000 1000 4 0",
]
OUT = []
def box(name, mat, x0, y0, z0, x1, y1, z1, bx, by, bz):
    OUT.append(f"box {name} {mat} {x0} {y0} {z0} {x1} {y1} {z1} {bx} {by} {bz} 0 0")
def c(s): OUT.append("# " + s)

# ---- placing: where each statue stands in the yard ----
def ground(x, z):
    if max(abs(x), abs(z)) >= 48000: return -4000
    y = 0
    for r, d in ((40000, 250), (30000, 50), (20000, 50), (10000, 50)):
        if abs(x) <= r and abs(z) <= r: y -= d
    return y
ARM_L = ("lower-left-arm", "left-hand", "left-fingers"); ARM_R = ("lower-right-arm", "right-hand", "right-fingers")
HAND_L = ("left-hand", "left-fingers"); HAND_R = ("right-hand", "right-fingers")

c("statues: stone copies of the fighters themselves (the man, the woman, the orc, the skeleton),")
c("posed and worn; carved voxel by voxel, merged into boxes")
# -- two broken fountains on the court's diagonals, a saint on each pedestal --
for n, (fx, fz, body, pose, lost, yaw) in enumerate(((-16000, -16000, "woman", "orant", ARM_L, 45), (16000, 16000, "man", "mourn", HAND_L, 225)), 1):
    g = ground(fx, fz); p = f"fountain-{n}"
    FH, FT, FHh = 2100, 300, 560
    gaps = [(-1, 0.25, 0.45), (1, -0.6, -0.35)] if n == 1 else [(0, 0.1, 0.4)]
    # rim: four walls, each split where it has broken away
    for side in range(4):
        segs = [(-FH, FH)]
        for (s_, a, b) in gaps:
            if s_ == side - 1 or (s_ == 0 and side == 2):
                segs = [(lo, hi) for (lo0, hi0) in segs for (lo, hi) in ((lo0, round(a * FH)), (round(b * FH), hi0)) if hi > lo]
        for j, (u0, u1) in enumerate(segs):
            if side == 0: bx_ = (fx + u0, fz - FH, fx + u1, fz - FH + FT)
            elif side == 1: bx_ = (fx + FH - FT, fz + u0, fx + FH, fz + u1)
            elif side == 2: bx_ = (fx + u0, fz + FH - FT, fx + u1, fz + FH)
            else: bx_ = (fx - FH, fz + u0, fx - FH + FT, fz + u1)
            x0, z0, x1, z1 = bx_
            if side in (1, 3): z0, z1 = max(z0, fz - FH + FT), min(z1, fz + FH - FT)
            box(f"{p}-rim{side}{j}", "oldstone", x0, g, z0, x1, g + FHh - (60 if j else 0), z1, 1400, FHh - (60 if j else 0), 1400)
    box(f"{p}-pool", "pool", fx - FH + FT, g, fz - FH + FT, fx + FH - FT, g + 260, fz + FH - FT, 3600, 260, 3600)
    box(f"{p}-pedestal", "oldstone", fx - 400, g + 260, fz - 400, fx + 400, g + 1300, fz + 400, 800, 520, 800)
    box(f"{p}-cap", "oldstone", fx - 520, g + 1300, fz - 520, fx + 520, g + 1420, fz + 520, 1040, 120, 1040)
    statue(f"{p}-saint", body, pose, (fx, g + 1420, fz), yaw, 1.2, lost, gv=GV_FOUNT, wear=0.45, seed=10 + n)
    # a fallen piece of the rim
    box(f"{p}-fallen", "oldstone", fx + (FH + 300 if n == 1 else -FH - 900), g, fz - 200, fx + (FH + 900 if n == 1 else -FH - 300), g + 300, fz + 300, 300, 300, 250)

# -- saints in niches along the colonnade under the walkway, worked into the wall --
FACE = 47500
reliefs = [("man", "pray", ()), ("woman", "mourn", HAND_L), ("skeleton", "orant", ()), ("woman", "pray", ("head",)),
           ("man", "orant", ARM_R), ("brute", "mourn", ())]
k = 0
for side, (yaw, keep, place) in enumerate((
        (0, lambda X, Y, Z: Z >= -FACE, lambda u: (u, -FACE + 60)),
        (180, lambda X, Y, Z: Z < FACE, lambda u: (-u, FACE - 60)),
        (90, lambda X, Y, Z: X >= -FACE, lambda u: (-FACE + 60, -u)),
        (-90, lambda X, Y, Z: X < FACE, lambda u: (FACE - 60, u)))):
    for j, u in enumerate((-33000, -21000, -9000, 9000, 21000, 33000)):
        body, pose, lost = reliefs[(j + side * 2) % len(reliefs)]
        x, z = place(u); k += 1; p = f"relief-{k}"
        # the niche: a plinth, two pilasters, a lintel, standing proud of the wall
        if side < 2:
            sz = 1 if side == 0 else -1
            zf, zb = (-FACE, -FACE + 160) if side == 0 else (FACE - 160, FACE)
            box(f"{p}-plinth", "oldstone", x - 650, 0, zf, x + 650, 160, zb + (60 if side == 0 else 0), 1300, 160, 220)
            for sx in (-1, 1): box(f"{p}-pilaster", "oldstone", x + sx * 650 - (160 if sx > 0 else 0), 160, zf, x + sx * 650 + (0 if sx > 0 else 160), 2700, zb, 160, 1270, 160)
            box(f"{p}-lintel", "oldstone", x - 800, 2700, zf, x + 800, 2950, zb + (40 if side == 0 else 0) - (40 if side == 1 else 0), 1600, 250, 200)
        else:
            xf, xb = (-FACE, -FACE + 160) if side == 2 else (FACE - 160, FACE)
            box(f"{p}-plinth", "oldstone", xf, 0, z - 650, xb + (60 if side == 2 else 0), 160, z + 650, 220, 160, 1300)
            for sz_ in (-1, 1): box(f"{p}-pilaster", "oldstone", xf, 160, z + sz_ * 650 - (160 if sz_ > 0 else 0), xb, 2700, z + sz_ * 650 + (0 if sz_ > 0 else 160), 160, 1270, 160)
            box(f"{p}-lintel", "oldstone", xf, 2700, z - 800, xb, 2950, z + 800, 200, 250, 1600)
        lat = (lambda X, Z, x=x: X - x) if side < 2 else (lambda X, Z, z=z: Z - z)
        def kp(X, Y, Z, keep=keep, lat=lat): return keep(X, Y, Z) and Y >= 160 and -490 <= lat(X, Z) and lat(X, Z) + GV_NICHE <= 490 and Y + GV_NICHE <= 2700
        statue(f"{p}-saint", body, pose, (x, 160, z), yaw, 1.12, lost, gv=GV_NICHE, wear=0.5, seed=100 + k, keep=kp)

# -- life-size figures standing on the terrace: a player could take them for one, or stand among them --
for n, (x, z, body, pose, lost) in enumerate(((12000, -42250, "man", "guard", ()), (-12000, 42250, "brute", "guard", ARM_L),
                                              (-42250, -12000, "woman", "point", ()), (42250, 12000, "skeleton", "rest", ())), 1):
    yaw = round(math.degrees(math.atan2(-x, -z)) / 90) * 90  # square to the court: a turned body merges into far fewer boxes
    statue(f"figure-{n}", body, pose, (x, ground(x, z), z), yaw, 1.0, lost, gv=GV_FIG, wear=0.3, seed=200 + n)

# -- a giant orc sinking into the court on the other diagonals, to the thighs --
for n, (x, z) in enumerate(((-16000, 16000), (16000, -16000)), 1):
    g = ground(x, z)
    statue(f"sinking-{n}", "brute", "guard" if n == 1 else "point", (x, g, z), math.degrees(math.atan2(-x, -z)), 1.6,
           ARM_R if n == 1 else ("head",), gv=GV_GIANT, wear=0.55, seed=300 + n, sink=700, tilt=(6, 0, -7 if n == 1 else 5),
           keep=lambda X, Y, Z, g=g: Y >= g, center=True)

# -- two toppled orcs on their backs, heads broken off and lying beside them --
for n, (x, z, yaw) in enumerate(((-22000, -8000, 90), (22000, 8000, -90)), 1):
    g = ground(x, z)
    statue(f"toppled-{n}", "brute", "fallen", (x, g, z), yaw, 1.35, ("head",) + (ARM_R if n == 1 else ()), gv=GV_GIANT, wear=0.5, seed=400 + n,
           tilt=(-90, 0, 0), center=True)
    hx, hz = (x + (1400 if n == 1 else -1400), z + (900 if n == 1 else -900))
    lost = tuple(p["id"] for p in BODIES["brute"] if p["id"] != "head")
    statue(f"toppled-{n}-head", "brute", "rest", (hx, g, hz), yaw + 60, 1.35, lost, gv=GV_GIANT, wear=0.4, seed=410 + n, tilt=(70, 0, 30), sink=60,
           keep=lambda X, Y, Z, g=g: Y >= g, center=True)

# -- two great heads half sunk in the court --
for n, (x, z, body) in enumerate(((-10000, -26000, "man"), (10000, 26000, "skeleton")), 1):
    g = ground(x, z)
    lost = tuple(p["id"] for p in BODIES[body] if p["id"] != "head")
    statue(f"great-head-{n}", body, "rest", (x, g, z), math.degrees(math.atan2(-x, -z)), 7.0, lost, gv=GV_HEAD, wear=0.6, seed=500 + n,
           tilt=(24, 0, 18 if n == 1 else -22), sink=520, keep=lambda X, Y, Z, g=g: Y >= g, center=True)
c(f"(statues: {STATUE_COUNT[0]} boxes, {STATUE_COUNT[1]} voxels)")


def write(path):
    text = open(path).read()
    lines = text.rstrip("\n").split("\n")
    if BEGIN in lines:
        i = lines.index(BEGIN); j = lines.index(END) if END in lines else len(lines) - 1
        lines = lines[:i] + lines[j + 1:]
        while lines and not lines[-1].strip(): lines.pop()
    have = {tuple(l.split()[:2]) for l in lines if l.startswith(("material ", "matter "))}
    for group, kind in ((MATERIALS, "material"), (MATTER, "matter")):
        new = [l for l in group if tuple(l.split()[:2]) not in have]
        if not new: continue
        at = max(k for k, l in enumerate(lines) if l.startswith(kind + " "))
        lines[at + 1:at + 1] = new
    lines += ["", BEGIN] + OUT + [END]
    open(path, "w").write("\n".join(lines) + "\n")
    print(f"{path}: {STATUE_COUNT[0]} statue boxes, {sum(l.startswith('box ') for l in OUT)} boxes in the section", file=sys.stderr)

write(sys.argv[1] if len(sys.argv) > 1 else "game/models/yard.txt")
