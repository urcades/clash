#!/usr/bin/env python3
"""Make good the ground round everything that stands in it (the yard's collars).

A part with `cut` set takes out every whole ground cell (500 mm in the yard)
whose centre it covers, so a 600 mm pier leaves a hole round itself down to
the ground's bottom, and a part whose edge misses a cell's centre leaves a
sliver. This fills the rest of each taken cell back with `collar` boxes,
20 mm-snapped rectangles round the parts' footprints, up to the cell's height.

Run it after adding, moving or removing a cut part:

    python3 tools/yard-collars.py game/models/yard.txt

It rewrites the file in place: old `collar` lines go, new ones are written in
a section at the end. Heights are worked out as place.js / place.rs do (flats,
dips, rounded down to 25 mm); a ground with noise (amp > 0) is refused.
"""
import math
import sys

GRID = 20  # mm: the fill's snap (one voxel of the weapon grid)
Q = 25  # mm: place.js rounds ground heights down to this
HEAD = "# ---- collars: the ground made good round what stands in it (tools/yard-collars.py) ----"


def floor_div(a, b):
    return a // b


def main(path):
    lines = open(path).read().split("\n")
    kept = [l for l in lines if l != HEAD and not (l.split()[:2] == ["box", "collar"])]
    while kept and kept[-1] == "":
        kept.pop()
    field = ground = None
    flats, dips, cuts = [], [], []
    for l in kept:
        w = l.split()
        if not w or w[0].startswith("#"):
            continue
        if w[0] == "field":
            field = list(map(int, w[1:7]))
        elif w[0] == "ground":
            ground = list(map(int, w[1:6]))
        elif w[0] == "flat":
            flats.append(list(map(int, w[1:7])))
        elif w[0] == "dip":
            dips.append(list(map(int, w[1:7])))
        elif w[0] == "box" and w[13] != "0":
            cuts.append(tuple(map(int, w[3:9])))
        elif w[0] == "stair" and w[15] != "0":
            x0, y0, z0, x1, z1 = map(int, w[3:8])
            cuts.append((x0, y0, z0, x1, y0 + int(w[9]) * int(w[10]), z1))
    cell, bottom, _lattice, amp, _seed = ground
    if amp != 0:
        sys.exit("yard-collars: the ground has noise (amp > 0); heights would need place.js's noise")
    fx0, fz0 = field[0], field[2]

    def height(cx, cz):
        h = 0
        dist = lambda f: max(max(f[0] - cx, 0, cx - f[2]), max(f[1] - cz, 0, cz - f[3]))
        for f in flats:
            t = min(dist(f), f[5])
            h = floor_div(f[4] * (f[5] - t) + h * t, f[5])
        for f in dips:
            t = min(dist(f), f[5])
            h -= floor_div(f[4] * (f[5] - t), f[5])
        return floor_div(h, Q) * Q

    taken = set()
    for b in cuts:
        # cells whose centre (x0 + i*cell + cell/2) lies in [b0, b3)
        i0 = math.ceil((b[0] - fx0 - cell / 2) / cell); i1 = math.ceil((b[3] - fx0 - cell / 2) / cell)
        k0 = math.ceil((b[2] - fz0 - cell / 2) / cell); k1 = math.ceil((b[5] - fz0 - cell / 2) / cell)
        for i in range(i0, i1):
            for k in range(k0, k1):
                taken.add((i, k))

    out, n = [], cell // GRID
    for (i, k) in sorted(taken):
        x0, z0 = fx0 + i * cell, fz0 + k * cell
        h = height(x0 + cell // 2, z0 + cell // 2)
        if h <= bottom:
            continue
        over = [b for b in cuts if b[0] < x0 + cell and b[3] > x0 and b[2] < z0 + cell and b[5] > z0]
        feet = [b for b in over if b[1] <= h]  # standing in the ground here, not passing over it
        if any(b[4] < h for b in feet):
            continue  # a cellar under the ground: leave it open
        free = [[not any(b[0] <= x0 + a * GRID and x0 + (a + 1) * GRID <= b[3] and b[2] <= z0 + c * GRID and z0 + (c + 1) * GRID <= b[5] for b in feet)
                 for a in range(n)] for c in range(n)]
        used = [[False] * n for _ in range(n)]
        for c in range(n):
            for a in range(n):
                if not free[c][a] or used[c][a]:
                    continue
                a1 = a
                while a1 + 1 < n and free[c][a1 + 1] and not used[c][a1 + 1]:
                    a1 += 1
                c1 = c
                while c1 + 1 < n and all(free[c1 + 1][q] and not used[c1 + 1][q] for q in range(a, a1 + 1)):
                    c1 += 1
                for cc in range(c, c1 + 1):
                    for aa in range(a, a1 + 1):
                        used[cc][aa] = True
                X0, X1, Z0, Z1 = x0 + a * GRID, x0 + (a1 + 1) * GRID, z0 + c * GRID, z0 + (c1 + 1) * GRID
                out.append(f"box collar concrete {X0} {bottom} {Z0} {X1} {h} {Z1} {X1 - X0} {h - bottom} {Z1 - Z0} 0 0")
    text = "\n".join(kept + ["", HEAD] + out) + "\n"
    open(path, "w").write(text)
    print(f"yard-collars: {len(taken)} cells taken, {len(out)} collar boxes")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "game/models/yard.txt")
