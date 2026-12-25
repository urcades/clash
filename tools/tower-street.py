#!/usr/bin/env python3
"""The ways the street's people walk in the Tower's city (game/client/street.js).

Usage: python3 tools/tower-street.py   (needs numpy, scipy; about two minutes)
Writes game/client/street-map.js.

Reads the Tower's plan files as they stand, finds where a body can walk
along the dressed streets, the South Gate's bridge, round the Pit and on the
first floor, and lays a net of points over it, each joined to its near ones
by straight lines with room to spare. The doors, shop mouths, wells, stalls,
trees and stones people go to come from tools/tower-lived.py (`--places`).
Run it again when anything on the ground there moves.
"""
import json
import math
import multiprocessing as mp
import os
import subprocess
import sys
import tempfile
from collections import deque

import numpy as np
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "..", "game", "models")
FILES = ["tower", "tower-city", "tower-statues", "tower-pit", "tower-gallery", "tower-inn", "tower-smithy", "tower-outfitter", "tower-healer", "tower-buyer", "tower-hall", "tower-gallery-house", "tower-worn", "tower-lived", "tower-words"]
C, V, PAD, TALL = 0.2, 0.1, 0.4, 1.8   # m: cells, layers, a body's half width and height
X0, Z0, NX, NZ = -150, -365, 1240, 4250
# where to look from: x0, x1, z0, z1, y0, y1 and a point known to be walked
LOOK = [(-92, 92, 120, 262, -.4, 6, (0, .16, 198)), (-80, 80, -122, 126, -.4, 14, (0, 8.4, 20)), (-92, 92, -210, -108, -.4, 4, (0, 0, -130)),
        (-66, 66, -350, -186, -.4, 3, (0, 0, -195)), (-142, -56, -306, -186, -.4, 4, (-128, 0, -243)), (-66, 64, 240, 480, -.4, 4, (-24, 0, 300))]
WAYS = [[(-25, 218), (-24, 300), (-24, 380), (-27, 466)], [(-46, 262), (-47, 330), (-44, 400), (-45, 460)],
        [(-52, 462), (-27, 464), (24, 452)], [(-26, 250), (20, 246)], [(-30, 290), (30, 288)], [(-25, 345), (30, 345)],
        [(-64, 190), (-40, 190), (40, 190), (70, 188)], [(-60, 156), (-30, 156)], [(48, 156), (66, 156)], [(0, 214), (0, 100)],
        [(-46, 222), (-52, 262)], [(50, 214), (52, 252), (28, 254)], [(0, -95), (0, -205)], [(-14, -130), (-52, -128), (-88, -112)], [(14, -130), (52, -128), (88, -112)],
        [(-62, -192), (-20, -192), (20, -192), (66, -192)], [(-55, -158), (55, -158)], [(-60, -214), (-60, -330), (0, -338), (60, -330), (60, -214), (0, -208), (-60, -214)],
        [(-62, -206), (-104, -206), (-128, -200)], [(-128, -196), (-128, -304)]]
WIDE = 13          # m: how far off a way they go
INSIDE = [(-39.5, -15.5, 195, 216), (28, 38.8, 198, 208), (29.2, 38.8, 208, 220.2), (16.4, 31.6, 196.2, 203.3), (23.6, 31.6, 203.2, 208.3), (-27.6, -16.4, 207.7, 222.1), (-33.9, -27.5, 214.4, 222.1), (5, 21, 152, 162.6), (12.3, 21.2, 148.5, 152.2), (-15.4, 15.4, 229.3, 246), (-188, -142.4, -238, -204)]   # the inn and the shops are not the street's


def boxes(x0, x1, z0, z1, y0, y1):
    for f in FILES:
        for line in open(os.path.join(MODELS, f + ".txt")):
            if line.startswith("box "):
                p = line.split()
                if p[2] in ("water", "ivy", "weed") or p[1].startswith("door-"):
                    continue
                a = [int(v) / 1000 for v in p[3:9]]
                if a[3] > x0 - .5 and a[0] < x1 + .5 and a[5] > z0 - .5 and a[2] < z1 + .5 and a[1] <= y1 and a[4] >= y0:
                    yield a


def water(x0, x1, z0, z1):
    for line in open(os.path.join(MODELS, "tower.txt")):
        p = line.split()
        if line.startswith("box ") and p[2] == "water":
            yield [int(v) / 1000 for v in p[3:9]]


def reached(job):
    """the height a body stands at in each cell it can get to (nan: none)"""
    x0, x1, z0, z1, y0, y1, start = job
    nx, nz, ny = round((x1 - x0) / C), round((z1 - z0) / C), round((y1 - y0) / V)
    S = np.zeros((ny, nx, nz), bool)
    for a in boxes(x0, x1, z0, z1, y0, y1):
        i0, i1 = max(0, math.ceil((a[0] - PAD - x0) / C - .5 + 1e-6)), math.floor((a[3] + PAD - x0) / C - .5 - 1e-6) + 1
        k0, k1 = max(0, math.ceil((a[2] - PAD - z0) / C - .5 + 1e-6)), math.floor((a[5] + PAD - z0) / C - .5 - 1e-6) + 1
        v0, v1 = max(0, round((a[1] - y0) / V)), max(0, round((a[4] - y0) / V))
        if i1 > i0 and k1 > k0:
            S[v0:max(v1, v0 + 1), i0:i1, k0:k1] = 1
    H = round(TALL / V)
    cs = np.cumsum(np.concatenate([np.zeros((1, nx, nz), np.int16), S]), 0, dtype=np.int16)
    stand = np.zeros_like(S)
    stand[1:ny - H] = S[:ny - H - 1] & (cs[1 + H:ny] - cs[1:ny - H] == 0)
    i, k = int((start[0] - x0) / C), int((start[2] - z0) / C)
    v = [t for t in np.flatnonzero(stand[:, i, k]) if abs(t * V + y0 - start[1]) < .6][0]
    out = np.full((nx, nz), np.nan, np.float32)
    seen = np.zeros_like(stand)
    seen[v, i, k] = 1
    q = deque([(v, i, k)])
    while q:
        v, i, k = q.popleft()
        out[i, k] = v * V + y0
        for a, b in ((i + 1, k), (i - 1, k), (i, k + 1), (i, k - 1)):
            if 0 <= a < nx and 0 <= b < nz:
                w = stand[max(0, v - 4):v + 5, a, b].nonzero()[0]
                if len(w):
                    t = max(0, v - 4) + int(w[-1])
                    if not seen[t, a, b]:
                        seen[t, a, b] = 1
                        q.append((t, a, b))
    return out


def rnd(i, k=0):
    v = math.sin(i * 127.1 + k * 311.7) * 43758.5453
    return v - math.floor(v)


def main():
    tmp = tempfile.mktemp(".json")
    subprocess.run([sys.executable, os.path.join(HERE, "tower-lived.py"), "--places", tmp], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    places = json.load(open(tmp))
    os.remove(tmp)
    H = np.full((NX, NZ), np.nan, np.float32)
    with mp.Pool(3) as pool:
        for job, h in zip(LOOK, pool.map(reached, LOOK, 1)):
            i, k = round((job[0] - X0) / C), round((job[2] - Z0) / C)
            part = H[i:i + h.shape[0], k:k + h.shape[1]]
            part[np.isnan(part)] = h[np.isnan(part)]
    at = lambda x, z: (int((x - X0) / C), int((z - Z0) / C))
    # not up on a wall or a roof, nor down in the water or the Pit
    X, Z = np.meshgrid(X0 + (np.arange(NX) + .5) * C, Z0 + (np.arange(NZ) + .5) * C, indexing="ij")
    inside = np.hypot(X, Z) < 78
    stair = (np.abs(X) < 8) & (np.abs(Z) > 78) & (np.abs(Z) < 126)
    stair |= (np.abs(X) < 6) & (Z > 158) & (Z < 192)   # (and the canal's bridge)
    H[~inside & ~stair & ((H > .45) | (H < -.25))] = np.nan
    H[inside & ((H < 8.1) | (H > 9))] = np.nan
    for x0, x1, z0, z1 in INSIDE:
        i, k = at(x0, z0)
        H[i:at(x1, z1)[0], k:at(x1, z1)[1]] = np.nan
    free = ~np.isnan(H)
    room = nd.distance_transform_edt(free) * C
    near = np.full((NX, NZ), 99.0, np.float32)
    for w in WAYS:
        for (ax, az), (bx, bz) in zip(w, w[1:]):
            dx, dz = bx - ax, bz - az
            t = np.clip(((X - ax) * dx + (Z - az) * dz) / (dx * dx + dz * dz), 0, 1)
            near = np.minimum(near, np.hypot(X - ax - t * dx, Z - az - t * dz))
    zone = (near < WIDE) | inside

    def line(ax, az, bx, bz, need):
        n = max(2, int(math.hypot(bx - ax, bz - az) / .1))
        last = None
        for j in range(n + 1):
            i, k = at(ax + (bx - ax) * j / n, az + (bz - az) * j / n)
            h = H[i, k]
            if np.isnan(h) or (room[i, k] < need and .4 < j / n * 1 and j / n < .97) or room[i, k] < min(need, .15) or (last is not None and abs(h - last) > .45):
                return False
            last = h
        return True

    # the net's points: the roomiest spots first, no two too near
    cand = np.argwhere(zone & (room > .7))
    rng = np.random.default_rng(1871)
    score = np.minimum(room[cand[:, 0], cand[:, 1]], 2.2) + rng.random(len(cand)) * 1.6
    cand = cand[np.argsort(-score)]
    cell, nodes = {}, []
    APART = 6.5
    for i, k in cand:
        x, z = X0 + (i + .5) * C, Z0 + (k + .5) * C
        g = (int(x // APART), int(z // APART))
        if any(math.hypot(nodes[n][0] - x, nodes[n][1] - z) < APART for a in (-1, 0, 1) for b in (-1, 0, 1) for n in cell.get((g[0] + a, g[1] + b), ())):
            continue
        cell.setdefault(g, []).append(len(nodes))
        nodes.append((round(float(x), 2), round(float(z), 2), round(float(H[i, k]), 2)))
    # (narrow ways too, so that what they join hangs together)
    cand = np.argwhere(zone & (room > .25) & (room <= .9))
    cand = cand[np.argsort(-room[cand[:, 0], cand[:, 1]] + rng.random(len(cand)) * .3)]
    for i, k in cand:
        x, z = X0 + (i + .5) * C, Z0 + (k + .5) * C
        g = (int(x // APART), int(z // APART))
        if any(math.hypot(nodes[n][0] - x, nodes[n][1] - z) < 4.6 for a in (-1, 0, 1) for b in (-1, 0, 1) for n in cell.get((g[0] + a, g[1] + b), ())):
            continue
        cell.setdefault(g, []).append(len(nodes))
        nodes.append((round(float(x), 2), round(float(z), 2), round(float(H[i, k]), 2)))
    # (and one every 3 m down the middle of the stairs and the bridge, and
    # five through the great doors' wicket: the only way between the town and
    # the Tower, so narrow that the random ones can miss it)
    for x, z in [(2.3, z) for z in (96.5, 98.3, 99.1, 99.9, 101.7)] + [(0, z) for z in range(100, 127, 3)] + [(0, -z) for z in range(82, 200, 4)] + [(0, z) for z in range(162, 190, 4)]:
        i, k = at(x, z)
        if free[i, k] and room[i, k] > .4:
            nodes.append((x, z, round(float(H[i, k]), 2)))
    P = np.array([n[:2] for n in nodes])
    edges = set()
    for n, (x, z, y) in enumerate(nodes):
        d = np.hypot(P[:, 0] - x, P[:, 1] - z)
        got = 0
        for m in np.argsort(d)[1:28]:
            if d[m] > 17 or got >= 7:
                break
            if d[m] > .5 and line(x, z, *P[m], .3):
                edges.add((min(n, int(m)), max(n, int(m))))
                got += 1

    # the pieces of the net joined where a body can walk between them: a way
    # so narrow (the great doors' wicket, an alley) that the points fell to
    # either side of it is walked cell by cell, and given points of its own
    def path(a, b):
        (i, k), end = at(*a[:2]), at(*b[:2])
        lo = [min(i, end[0]) - 50, min(k, end[1]) - 50]
        hi = [max(i, end[0]) + 50, max(k, end[1]) + 50]
        came, q = {(i, k): None}, deque([(i, k)])
        while q and end not in came:
            c = q.popleft()
            for n in ((c[0] + 1, c[1]), (c[0] - 1, c[1]), (c[0], c[1] + 1), (c[0], c[1] - 1)):
                if n not in came and all(l <= v <= h for l, v, h in zip(lo, n, hi)) and 0 <= n[0] < NX and 0 <= n[1] < NZ and room[n] > .3 and abs(H[n] - H[c]) <= .45:
                    came[n] = c
                    q.append(n)
        if end not in came:
            return None
        out, c = [], end
        while c:
            out.append((round(X0 + (c[0] + .5) * C, 2), round(Z0 + (c[1] + .5) * C, 2), round(float(H[c]), 2)))
            c = came[c]
        return [a] + out[-2:0:-1] + [b]

    def join(least=12, far=22):
        P = np.array([n[:2] for n in nodes])
        up = list(range(len(nodes)))

        def top(n):
            while up[n] != n:
                n = up[n]
            return n
        for a, b in edges:
            up[top(a)] = top(b)
        tops = np.array([top(n) for n in range(len(nodes))])
        sizes = {int(t): int((tops == t).sum()) for t in set(tops)}
        pairs = []
        for a in [t for t, n in sizes.items() if n >= least]:
            mine, rest = np.flatnonzero(tops == a), np.flatnonzero((tops != a) & np.isin(tops, [t for t, n in sizes.items() if n >= least]))
            for m in mine:
                d = np.hypot(*(P[rest] - P[m]).T)
                pairs += [(float(d[j]), int(m), int(rest[j])) for j in np.argsort(d)[:2] if d[j] < far]
        tried = {}
        for _, m, n in sorted(pairs):
            a, b = top(m), top(n)
            if a == b or tried.get((min(a, b), max(a, b)), 0) >= 12:
                continue
            tried[(min(a, b), max(a, b))] = tried.get((min(a, b), max(a, b)), 0) + 1
            way = path(nodes[m], nodes[n])
            if not way:
                continue
            steps, i = [], 0
            while i < len(way) - 1:
                j = next((j for j in range(min(len(way) - 1, i + 60), i, -1) if line(*way[i][:2], *way[j][:2], .3)), None)
                if j is None:
                    break
                steps.append(j)
                i = j
            if i < len(way) - 1:
                continue
            last = m
            for j in steps[:-1]:
                nodes.append(way[j])
                edges.add((last, len(nodes) - 1))
                last = len(nodes) - 1
            edges.add((min(last, n), max(last, n)))
            up[a] = b
            print("joined at", nodes[m][:2], nodes[n][:2], file=sys.stderr)
    join()
    P = np.array([n[:2] for n in nodes])

    # the spots people go to
    spots = []

    def spot(kind, x, z, yaw, reach=16):
        i, k = at(x, z)
        if not (0 <= i < NX and 0 <= k < NZ) or not free[i, k]:
            return None
        d = np.hypot(P[:, 0] - x, P[:, 1] - z)
        links = []
        for m in np.argsort(d)[:14]:
            if d[m] > reach or len(links) >= 2:
                break
            if line(*P[m], x, z, .3):
                links.append(int(m))
        if not links:
            return None
        nodes.append((round(x, 2), round(z, 2), round(float(H[i, k]), 2)))
        n = len(nodes) - 1
        edges.update((m, n) for m in links)
        spots.append((kind, n, round(yaw, 2)))
        return n

    yaw_of = lambda dx, dz: math.atan2(-dx, -dz)
    sellers, doors, ring = [], [], {"well": 2.15, "statue": 1.9, "standing": 1.8, "head": 2.4, "tree": 1.65}
    for n, (kind, x, y, z, nx, nz) in enumerate(places):
        if kind == "door":
            if y > 9 or (0 < y < 8) or any(math.hypot(x - p, z - q) < 5 for p, q in doors):
                continue
            if spot("door", x + nx * 1.0, z + nz * 1.0, yaw_of(-nx, -nz)) is not None:
                doors.append((x, z))
        elif kind == "shop":   # (its keeper in the gap by the counter, where no hull need fit)
            b = spot("buy", x + nx * 2.0 - nz * .9, z + nz * 2.0 + nx * .9, yaw_of(-nx, -nz))
            if b is not None:
                sellers.append((round(x + nx * .6, 2), round(z + nz * .6, 2), round(yaw_of(nx, nz), 2), b))
        elif kind == "stall":
            for a, b in ((0, 1.6), (2.0, 0), (0, -1.6), (-2.0, 0)):
                n = spot("buy", x - a * 1.2, z - b * 1.2, yaw_of(a, b))
                if n is not None:
                    sellers.append((round(x + a * .8, 2), round(z + b * .8, 2), round(yaw_of(-a, -b), 2), n))
                    break
        elif kind in ring:
            for q in range(4):
                a = rnd(n) * 6.28 + q * 1.57
                r = ring[kind]
                spot(kind, x + math.cos(a) * r, z + math.sin(a) * r, yaw_of(-math.cos(a), -math.sin(a)))
    # the first floor's market: each stall's keeper on the side away from the nave, who buys on the other
    x0, z0, x1, z1 = -31, -16, -11, 14
    (i, k), (i1, k1) = at(x0, z0), at(x1, z1)
    lab, count = nd.label(~free[i:i1, k:k1])
    for n, s in enumerate(nd.find_objects(lab)):
        a, b = (s[0].stop - s[0].start) * C, (s[1].stop - s[1].start) * C
        if not (2 < a < 5.5 and 2 < b < 5.5):
            continue
        x, z = X0 + (i + (s[0].start + s[0].stop) / 2) * C, Z0 + (k + (s[1].start + s[1].stop) / 2) * C
        q = spot("buy", x + a / 2 + .3, z, yaw_of(-1, 0))
        if q is not None:
            sellers.append((round(x - a / 2 + .25, 2), round(z, 2), round(yaw_of(1, 0), 2), q))
    # and down the nave, where they stop on the way through
    for n, z in enumerate(range(-72, 90, 9)):
        spot("nave", 3.3 if n % 2 else -3.3, z, 0.0 if n % 3 else math.pi)
    # the stair's foot: where the pilgrims stop, their faces to the Tower
    for q in range(8):
        spot("foot", -5.2 + 1.5 * q, 127.5 + 1.6 * (q % 2), 0.0)
    # keep what hangs together
    links = {}
    for a, b in edges:
        links.setdefault(a, []).append(b)
        links.setdefault(b, []).append(a)
    group, best = {}, []
    for n in range(len(nodes)):
        if n in group:
            continue
        found, q = [n], deque([n])
        group[n] = n
        while q:
            for m in links.get(q.popleft(), ()):
                if m not in group:
                    group[m] = n
                    found.append(m)
                    q.append(m)
        if len(found) > 30:
            print("hangs together:", len(found), "points, x", min(nodes[m][0] for m in found), max(nodes[m][0] for m in found), "z", min(nodes[m][1] for m in found), max(nodes[m][1] for m in found), file=sys.stderr)
        best = max(best, found, key=len)
    new = {n: i for i, n in enumerate(sorted(best))}
    pts = [nodes[n] for n in sorted(best)]
    es = sorted((new[a], new[b]) for a, b in edges if a in new and b in new)
    ss = [(k, new[n], w) for k, n, w in spots if n in new]
    kinds = {}
    for k, n, w in ss:
        kinds.setdefault(k, []).append([n, w])
    print(len(pts), "points", len(es), "lines", {k: len(v) for k, v in kinds.items()}, len(sellers), 'sellers', file=sys.stderr)
    dm = lambda v: ("%.2f" % v).rstrip("0").rstrip(".").replace("-0.", "-.").lstrip("0") or "0"
    with open(os.path.join(HERE, "..", "game", "client", "street-map.js"), "w") as f:
        f.write("// Generated by tools/tower-street.py: do not edit by hand. The Tower city's\n// ways for street.js: `points` x, z, y (m) in threes, `lines` pairs of points,\n// `spots` kind → [point, yaw] in twos.\n")
        f.write("window.StreetMap = {\n  points: [%s],\n" % ",".join(dm(v) for p in pts for v in p))
        f.write("  lines: [%s],\n  spots: {\n" % ",".join("%d,%d" % e for e in es))
        for k, v in kinds.items():
            f.write("    %s: [%s],\n" % (k, ",".join("%d,%s" % (n, dm(w)) for n, w in v)))
        f.write("  },\n  sellers: [%s], // x, z, yaw, the point before them\n};\n" % ",".join("%s,%s,%s,%d" % (dm(x), dm(z), dm(w), new[n]) for x, z, w, n in sellers if n in new))
    np.save("/tmp/street-H.npy", H) if "--keep" in sys.argv else None


if __name__ == "__main__":
    main()
