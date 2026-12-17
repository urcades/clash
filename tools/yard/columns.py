"""The yard's columns, worn (Ed, 2026-12-17): capitals after the Corinthian
and Attic bases on every column, and small weed tufts where stone meets the
ground. Writes game/models/yard-columns.txt, which place.rs runs on after
yard.txt. Ported from the viewer "The yard, worn" (capitals.py, weeds.py),
slimmed to the block budget (project memory yard-budget.md: 12k blocks for
capitals + bases, 2k for weeds).

    python3 tools/yard/columns.py          # rewrites the file, prints counts

It reads yard.txt and every other game/models/yard-*.txt (the other yard
threads' files) to find the columns and to keep weeds out of things; rerun
it after those change. Everything is on the 20 mm voxel grid, merged into
as few boxes as cover it exactly (one box = one block).
"""
import math, os, random, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
MODELS = os.path.join(ROOT, "game", "models")
OUT = os.path.join(MODELS, "yard-columns.txt")
V = 20  # mm: the voxel

# ---- the other files: their boxes and stairs ----
def read_base():
    names = ["yard.txt"] + sorted(f for f in os.listdir(MODELS) if f.startswith("yard-") and f.endswith(".txt") and f != "yard-columns.txt")
    lines = []
    for n in names:
        lines += open(os.path.join(MODELS, n)).read().split("\n")
    return lines

BASE = read_base()
BOXES = []   # (name, x0, y0, z0, x1, y1, z1, cut)
for l in BASE:
    w = l.split("#")[0].split()
    if not w: continue
    if w[0] == "box":
        BOXES.append((w[1],) + tuple(map(int, w[3:9])) + (int(w[13]),))
    elif w[0] == "stair":
        x0, y0, z0, x1, z1 = map(int, w[3:8])
        BOXES.append((w[1], x0, y0, z0, x1, y0 + int(w[9]) * int(w[10]), z1, int(w[15])))

def ground(x, z):
    """the deck's height at (x, z) as yard.txt's flats and dips make it (no noise: amp 0)"""
    if max(abs(x), abs(z)) >= 48000: return -4000
    y = 0
    for r, d in ((40000, 250), (30000, 50), (20000, 50), (10000, 50)):
        if abs(x) <= r and abs(z) <= r: y -= d
    return y

# ---- voxel helpers ----
def merge(cells):
    """greedy boxes (x first, then z, then y) covering exactly `cells`"""
    left = set(cells); out = []
    for c in sorted(cells, key=lambda c: (c[1], c[2], c[0])):
        if c not in left: continue
        x, y, z = c
        x1 = x
        while (x1 + 1, y, z) in left: x1 += 1
        z1 = z
        while all((xx, y, z1 + 1) in left for xx in range(x, x1 + 1)): z1 += 1
        y1 = y
        while all((xx, y1 + 1, zz) in left for xx in range(x, x1 + 1) for zz in range(z, z1 + 1)): y1 += 1
        for xx in range(x, x1 + 1):
            for yy in range(y, y1 + 1):
                for zz in range(z, z1 + 1): left.discard((xx, yy, zz))
        out.append((x, y, z, x1 + 1, y1 + 1, z1 + 1))
    return out

def merge_best(cells):
    """the fewest boxes of three axis orders"""
    best = None
    for p in ((0, 1, 2), (1, 0, 2), (2, 1, 0)):
        inv = [p.index(q) for q in range(3)]
        m = merge({tuple(c[p[q]] for q in range(3)) for c in cells})
        if best is None or len(m) < len(best):
            best = [tuple(b[inv[q]] for q in range(3)) + tuple(b[3 + inv[q]] for q in range(3)) for b in m]
    return best

OUTL = []
def c(s=""): OUTL.append(("# " + s) if s else "")
def L(*a): OUTL.append(" ".join(str(x) for x in a))
def box(n, m, x0, y0, z0, x1, y1, z1):
    L("box", n, m, x0, y0, z0, x1, y1, z1, x1 - x0, y1 - y0, z1 - z0, 0, 0)

# ---- the capitals and bases (cells: (i, y, k) in voxels; the column's
# core is 0 <= i, k < N, the cells are what stands outside it) ----
def faces(N):
    """each face of the column as (u along it, d out from it) -> (i, k)"""
    return (lambda u, d: (u, -1 - d), lambda u, d: (N - 1 - u, N + d),
            lambda u, d: (-1 - d, N - 1 - u), lambda u, d: (N + d, u))

def ring(S, N, y, D, round_=False):
    """a band D voxels out round the core at height y (its corners cut round)"""
    for i in range(-D, N + D):
        for k in range(-D, N + D):
            if 0 <= i < N and 0 <= k < N: continue
            oi = max(-i, i - N + 1, 0); ok = max(-k, k - N + 1, 0)
            if round_ and oi + ok > D + 1: continue
            S.add((i, y, k))

def slab(S, F, u0, u1, y0, y1, d0, d1):
    for u in range(u0, u1):
        for y in range(y0, y1):
            for d in range(d0, d1):
                i, k = F(u, d); S.add((i, y, k))

def leaf(S, F, uc, y0, h, w, full):
    """an acanthus leaf in a few boxes: a thick blade on the bell, its
    rim stepped in, the upper part bulging out, the tip bent out (a full
    one's tip curls over and droops)"""
    a, b = round(uc - w / 2), round(uc + w / 2)
    m0, m1 = round(uc - 1), round(uc + 1)
    yb, yp = y0 + round(h * .55), y0 + round(h * .8)
    slab(S, F, a, b, y0, yb, 0, 1)                   # the blade
    if full: slab(S, F, a + 1, b - 1, y0, yb, 1, 2)   # its rim stepped in: the leaf's thickness
    slab(S, F, a + 1, b - 1, yb, yp, 0, 3)           # bulging off the bell
    slab(S, F, m0 - 1, m1 + 1, yp, y0 + h, 1, 3)     # the tip, bent out
    if full: slab(S, F, m0, m1, y0 + h - 3, y0 + h, 3, 4)   # curled over, drooping

def capital(N, rnd):
    """after the Corinthian: an astragal, two rows of acanthus, a volute at
    each corner, a concave abacus (its horns out at the corners) with a
    flower on each face; worn: leaves lost, a horn knocked off"""
    S = set(); H = 32
    ring(S, N, 0, 1); ring(S, N, 1, 1)
    for F in faces(N):
        for uc in (N / 4, 3 * N / 4):
            if rnd.random() > .1: leaf(S, F, uc, 2, 14, N * .3, False)
        if rnd.random() > .1: leaf(S, F, N / 2, 2, 21, N * .27, True)
        if rnd.random() > .15: slab(S, F, N // 2 - 1, N // 2 + 1, 28, 30, 2, 4)   # the flower
    for (si, sk) in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
        if rnd.random() < .15: continue
        for y in range(20, 26):                     # the volute: a coil out at the corner, curling under
            for a in range(3):
                for b in range(3):
                    if y < 22 and (a, b) == (2, 2): continue
                    if y == 20 and (a == 2 or b == 2): continue
                    S.add((-1 - a if si < 0 else N + a, y, -1 - b if sk < 0 else N + b))
    ring(S, N, 26, 3); ring(S, N, 27, 3)
    for y in range(28, 32):
        ring(S, N, y, 2)
        for (si, sk) in ((-1, -1), (-1, 1), (1, -1), (1, 1)):   # the horns
            for a in range(4):
                for b in range(4):
                    if a < 2 and b < 2: continue
                    S.add((-1 - a if si < 0 else N + a, y, -1 - b if sk < 0 else N + b))
    if rnd.random() < .6:                            # a horn knocked off
        si, sk = rnd.choice((-1, 1)), rnd.choice((-1, 1)); ch = rnd.randint(3, 7)
        S = {q for q in S if not ((q[0] < 0 if si < 0 else q[0] >= N) and (q[2] < 0 if sk < 0 else q[2] >= N) and q[1] >= H - ch)}
    return S, H

def base(N, rnd):
    """Attic: a plinth, a torus, the scotia, a smaller torus, a fillet"""
    S = set(); H = 15
    for y in range(5): ring(S, N, y, 5)
    for y, D in ((5, 3), (6, 4), (7, 4), (8, 3)): ring(S, N, y, D, True)
    for y in (9, 10): ring(S, N, y, 1)
    for y, D in ((11, 2), (12, 3), (13, 2)): ring(S, N, y, D, True)
    ring(S, N, 14, 1)
    if rnd.random() < .5:                            # a corner of the plinth broken
        si, sk = rnd.choice((-1, 1)), rnd.choice((-1, 1)); a = rnd.randint(2, 4)
        S = {q for q in S if not ((q[0] < -5 + a if si < 0 else q[0] >= N + 5 - a) and (q[2] < -5 + a if sk < 0 else q[2] >= N + 5 - a) and q[1] < 5)}
    return S, H

# ---- the weeds ----
WEED_BUDGET = 2000   # blocks
def tuft(rnd, big):
    """grass-like: a few stalks spread from one foot, each straight up and
    then leaning out once: cells (i, y, k) from the tuft's foot"""
    cells = set()
    for _ in range(rnd.randint(4, 7)):
        a = rnd.random() * 6.283; d = 1 + rnd.random() * 3 * big
        bx, bz = round(d * math.cos(a)), round(d * math.sin(a))
        h = rnd.randint(4, max(5, int(12 * big))); bend = rnd.randint(2, max(2, h // 2))
        dx = 1 if math.cos(a) > .4 else -1 if math.cos(a) < -.4 else 0
        dz = 1 if math.sin(a) > .4 else -1 if math.sin(a) < -.4 else 0
        for y in range(h):
            o = 0 if y < bend else 1
            cells.add((bx + dx * o, y, bz + dz * o))
    return cells

class Hash:
    """boxes by 2 m cell, to ask what a new thing would touch"""
    G = 2000
    def __init__(self): self.at = {}
    def add(self, b):
        for i in range(b[0] // self.G, (b[3] - 1) // self.G + 1):
            for k in range(b[2] // self.G, (b[5] - 1) // self.G + 1): self.at.setdefault((i, k), []).append(b)
    def hits(self, b):
        for i in range(b[0] // self.G, (b[3] - 1) // self.G + 1):
            for k in range(b[2] // self.G, (b[5] - 1) // self.G + 1):
                for a in self.at.get((i, k), ()):
                    if all(max(b[q], a[q]) < min(b[q + 3], a[q + 3]) for q in range(3)): return True
        return False

def main():
    rnd = random.Random(9100)
    c("The yard's columns, worn (Ed, 2026-12-17): capitals after the Corinthian and Attic bases on")
    c("every column, and weed tufts where stone meets the ground. GENERATED by tools/yard/columns.py:")
    c("edit that and rerun it, not this file. Run on after yard.txt (place.rs, YARD).")
    L()
    c("---- the yard's decor materials (shared: the other yard files use these and add none) ----")
    for l in """material oldstone stone ashlar 150 146 132 10 2300
material statue stone rock 158 154 140 14 2400
material hollow stone rock 22 20 19 4 2400
material pool stone water 46 58 52 10 1000
material moss earth grass 74 92 52 18 900
material ivy timber grass 52 74 38 20 500
material weed earth grass 108 116 62 22 600
material fern earth grass 64 118 38 20 600
matter oldstone 3000 300 3000 1000 3 0
matter statue 2000 250 2000 1000 4 0
matter hollow 2000 250 2000 1000 4 0
matter pool 2000 250 2000 1000 4 0
matter moss 20 60 30 50 4 0
matter ivy 40 120 60 100 4 3000
matter weed 20 60 30 50 4 0
matter fern 20 60 30 50 4 0
burn ivy 600 100 20000 0 4
burn weed 500 80 8000 0 3
burn fern 500 80 8000 0 3""".split("\n"): OUTL.append(l)
    c("drawn but not in the way: bodies, shots and the bots' paths go through these")
    for m in ("moss", "ivy", "weed", "fern"): L("soft", m)
    L()
    hash_ = Hash()
    for b in BOXES: hash_.add(b[1:7])
    # the columns: the walkway's piers, the high ring's and the spokes', the keep's pillars
    cols = [b for b in BOXES if b[0].startswith(("pier-", "ring-pier-", "spoke-pier-", "keep-pillar-")) and b[4] - b[1] == b[6] - b[3]]
    c(f"---- capitals and bases: {len(cols)} columns ----")
    ncap = nb = 0; feet = []
    for (n, x0, y0, z0, x1, y1, z1, cut) in cols:
        N = (x1 - x0) // V
        tops, foots = [y1], [max(y0, -(-ground((x0 + x1) // 2, (z0 + z1) // 2) // V) * V)]
        if n.startswith("keep-pillar") and y1 > 4000: tops, foots = [3700, 7700], foots + [4000]
        for t in tops:
            S, H = capital(N, rnd)
            for (i0, a, k0, i1, b, k1) in merge_best(S):
                box(f"{n}-capital", "oldstone", x0 + i0 * V, t - H * V + a * V, z0 + k0 * V, x0 + i1 * V, t - H * V + b * V, z0 + k1 * V); nb += 1
            ncap += 1
        for f in foots:
            S, H = base(N, rnd)
            for (i0, a, k0, i1, b, k1) in merge_best(S):
                bx = (x0 + i0 * V, f + a * V, z0 + k0 * V, x0 + i1 * V, f + b * V, z0 + k1 * V)
                box(f"{n}-base", "oldstone", *bx); nb += 1; hash_.add(bx)
            feet.append((x0 - 6 * V, f, z0 - 6 * V, x1 + 6 * V, z1 + 6 * V))
    L()
    # where weeds grow: round the columns' feet, the towers', the cover's and the stairs', along the
    # walls under the walkway, and in the court's joints (thicker toward its corners)
    spots = []
    for (x0, g, z0, x1, z1) in feet:
        if rnd.random() < .7: spots.append(edge_spot(rnd, x0, z0, x1, z1, g, .8))
    for b in BOXES:
        n = b[0]
        if not n.startswith(("tower-", "cover", "stair", "under-wall", "brazier")) or b[2] > 100: continue
        per = 2 * ((b[4] - b[1]) + (b[6] - b[3]))
        for _ in range(max(1, min(16 if n.startswith("under-wall") else 6, per // 6000))):
            spots.append(edge_spot(rnd, b[1], b[3], b[4], b[6], None, 1.0))
    for _ in range(120):
        x, z = rnd.randint(-39500, 39500), rnd.randint(-39500, 39500)
        if rnd.random() < (max(abs(x), abs(z)) / 40000) ** 2: spots.append((x - x % 500, z - z % 500, None, .7))
    rnd.shuffle(spots)
    c("---- weeds: small tufts, voxel by voxel, at the feet of stone ----")
    nw = wb = 0
    for (x, z, g, big) in spots:
        if wb >= WEED_BUDGET: break
        x -= x % V; z -= z % V
        if max(abs(x), abs(z)) > 47500: continue        # on the island, not in the moat
        g = ground(x, z) if g is None else g
        cells = tuft(rnd, big)
        cells = {(i, y, k) for (i, y, k) in cells}
        xs = [q[0] for q in cells]; zs = [q[2] for q in cells]; hs = [q[1] for q in cells]
        tb = (x + min(xs) * V, g, z + min(zs) * V, x + (max(xs) + 1) * V, g + (max(hs) + 1) * V, z + (max(zs) + 1) * V)
        if hash_.hits(tb): continue
        hash_.add(tb)
        mat = rnd.choice(("weed", "weed", "fern", "moss"))
        if mat != "moss" and rnd.random() < .4:       # a mat of moss at the foot
            ms = {(i + a, 0, k + b) for (i, y, k) in cells if y == 0 for (a, b) in ((1, 0), (-1, 0), (0, 1), (0, -1))} - cells
            for (i0, a, k0, i1, b, k1) in merge_best(ms):
                box(f"weed-{nw + 1}", "moss", x + i0 * V, g + a * V, z + k0 * V, x + i1 * V, g + b * V, z + k1 * V); wb += 1
        nw += 1
        for (i0, a, k0, i1, b, k1) in merge_best(cells):
            box(f"weed-{nw}", mat, x + i0 * V, g + a * V, z + k0 * V, x + i1 * V, g + b * V, z + k1 * V); wb += 1
    c(f"({ncap} capitals and {len(feet)} bases in {nb} blocks; {nw} weed tufts in {wb} blocks)")
    open(OUT, "w").write("\n".join(OUTL) + "\n")
    print(f"{ncap} capitals, {len(feet)} bases: {nb} blocks; {nw} tufts: {wb} blocks; {len(OUTL)} lines, {sum(len(l) + 1 for l in OUTL)} bytes")

def edge_spot(rnd, x0, z0, x1, z1, g, big):
    """a point just outside a footprint's edge"""
    side = rnd.randrange(4); t = rnd.random(); off = rnd.randint(20, 200)
    if side == 0: x, z = x0 + t * (x1 - x0), z0 - off
    elif side == 1: x, z = x0 + t * (x1 - x0), z1 + off
    elif side == 2: x, z = x0 - off, z0 + t * (z1 - z0)
    else: x, z = x1 + off, z0 + t * (z1 - z0)
    return (int(x), int(z), g, big)

if __name__ == "__main__":
    if "measure" in sys.argv:
        r = random.Random(1)
        for j in range(3):
            S, _ = capital(30, r); B, _ = base(30, r)
            print("capital", len(merge_best(S)), "base", len(merge_best(B)))
    else:
        main()
