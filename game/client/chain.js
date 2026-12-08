// The flail's chain (the flail, slice 1:
// docs/superpowers/specs/2026-12-08-flail-design.md): a head hung on a
// chain from a held part, stepped every frame by the browser. Pure
// functions of their arguments; the caller keeps each chain's state.
//
// A weapon row with `chain` ({ from, to, links, length_mm, link_g, head_g,
// head: [[x, y, z, r, g, b], …] }, the server's `arms`) has a head of its
// own. `from` is the voxel cell on the held part's model where the chain
// is fixed, `to` the cell of the head it holds. The chain is `links` + 1
// points: the first pinned to `from` as the held part is drawn, the last
// the head's eye (`to`), each link a fixed most length apart and no least
// (a chain pulls and never pushes: slack, it bunches). Stepped by Verlet
// in substeps, the pinned end moved from where it was to where it is
// through them (so a swung haft whips the chain), with gravity, a little
// air drag, and the floor (Place.groundAt's tops) under every point.
// Each point weighs its link (the last its link and the head), and a
// correction is shared by the two ends of a link by their weights, so a
// heavy head drags its chain and a light chain follows it.
//
// The wrap (slice 4): `step` may be given the other body's held weapons
// and shields as obstacles (`obstaclesOf`: each zone of a weapon a capsule,
// a shield's plate a slab and its rim's edges capsules, all swollen by the
// chain's half thickness). A point is kept out of them. A link whose
// middle meets a capsule is held there: the meeting becomes a pivot the
// link bends over (its two ends together no further than its length from
// it, a pulley), so the rest of the chain and the head swing on round it
// on what is left. The pivot lets go when the link straightens clear of
// the capsule (it unwound, or the pivot is passed) or goes slack, or the
// obstacle is gone.
//
// Units: metres, seconds, kilograms. Matrices are Mat's, column-major.

const Chain = (() => {
  const G = 9.81;
  const SUBSTEPS = 6, ITERATIONS = 8;
  const DRAG = 0.35; // velocity lost to the air per second, a share
  const FLOOR_FRICTION = 0.5; // a point on the floor keeps this share of its sliding
  const REST_JUMP = 1.5; // m: the pinned end moved further in one frame is a new hang
  const MOST_DT = 1 / 30;
  const LINK_THIN = 0.6; // a link drawn this share of a voxel across

  // The row's chain, or null.
  const of = (row) => (row && row.chain && Array.isArray(row.chain.head) && row.chain.links > 0 ? row.chain : null);

  // A cell's centre in its model's frame, metres.
  const cellAt = (c, metres) => [(c[0] + 0.5) * metres, (c[1] + 0.5) * metres, (c[2] + 0.5) * metres];

  // World point of model point `p` under matrix `m`.
  function apply(m, p) {
    return [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ];
  }

  // Where the chain is fixed on the held part drawn with `m`.
  const anchorOf = (chain, m, metres) => apply(m, cellAt(chain.from, metres));

  // A fresh chain hanging straight down from `anchor`, a little spread so
  // it settles rather than standing as a rod.
  function create(chain, anchor) {
    const n = chain.links, len = chain.length_mm / 1000 / n;
    const p = new Float64Array(3 * (n + 1)), q = new Float64Array(3 * (n + 1)), inv = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      p[3 * i] = anchor[0] + 0.002 * i;
      p[3 * i + 1] = anchor[1] - len * i * 0.98;
      p[3 * i + 2] = anchor[2];
      inv[i] = i === 0 ? 0 : 1 / ((chain.link_g + (i === n ? chain.head_g : 0)) / 1000);
    }
    q.set(p);
    return { n, len, p, q, inv, anchor: anchor.slice(), up: [0, 1, 0], piv: new Array(n).fill(null) };
  }

  // ---- the wrap (slice 4) ----
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const lerp3 = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  // The closest points of segments p0–p1 and q0–q1: [s, t, squared distance].
  function closest(p0, p1, q0, q1) {
    const d1 = sub3(p1, p0), d2 = sub3(q1, q0), r = sub3(p0, q0);
    const a = dot3(d1, d1), e = dot3(d2, d2), f = dot3(d2, r), cl = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
    let sl, t;
    if (a <= 1e-18 && e <= 1e-18) sl = t = 0;
    else if (a <= 1e-18) { sl = 0; t = cl(f / e); }
    else {
      const c = dot3(d1, r);
      if (e <= 1e-18) { t = 0; sl = cl(-c / a); }
      else {
        const b = dot3(d1, d2), den = a * e - b * b;
        sl = den > 1e-18 ? cl((b * f - c * e) / den) : 0;
        t = (b * sl + f) / e;
        if (t < 0) { t = 0; sl = cl(-c / a); } else if (t > 1) { t = 1; sl = cl((b - c) / a); }
      }
    }
    const x = sub3(lerp3(p0, p1, sl), lerp3(q0, q1, t));
    return [sl, t, dot3(x, x)];
  }
  // The other body's solids (Bout.solids': { base, tip, zones: [{ from, to,
  // half }], plate?: { corners, half } }, world m) as obstacles for a chain
  // of half thickness `linkR` (m): { caps: [{ key, a, b, r }], slabs: [{
  // corners, n, d, r }] }.
  function obstaclesOf(solids, linkR) {
    const caps = [], slabs = [];
    (solids || []).forEach((s, i) => {
      if (s.plate && s.plate.corners && s.plate.corners.length >= 3) {
        const c = s.plate.corners, r = (s.plate.half || 0) + linkR;
        const n = norm(cross(sub3(c[1], c[0]), sub3(c[2], c[0])));
        if (!n) return;
        slabs.push({ corners: c, n, d: dot3(n, c[0]), r });
        for (let j = 0; j < c.length; j++) caps.push({ key: `${i}:e${j}`, a: c[j], b: c[(j + 1) % c.length], r });
        return;
      }
      (s.zones || []).forEach((z, j) => caps.push({ key: `${i}:z${j}`, a: lerp3(s.base, s.tip, z.from), b: lerp3(s.base, s.tip, z.to), r: (z.half || 0) + linkR }));
    });
    return { caps, slabs };
  }
  const PIVOT_MID = 0.08; // a link's ends this share of it are its points': kept out, not pivots
  const PIVOT_SLACK = 0.7; // a pivoted link shorter than this share of its length lets go
  const PIVOT_STRAIGHT = 0.03; // bent by less than this share of its length, a link is straight
  // Whether point x lies over slab `sl`'s polygon (its foot inside it).
  function over(sl, x) {
    const c = sl.corners, k = c.length;
    let sign = 0;
    for (let j = 0; j < k; j++) {
      const e = sub3(c[(j + 1) % k], c[j]), w = sub3(x, c[j]), side = dot3(cross(e, w), sl.n);
      if (side !== 0) {
        if (sign === 0) sign = Math.sign(side);
        else if (Math.sign(side) !== sign) return false;
      }
    }
    return true;
  }
  // Point i of `s` kept out of the obstacles `ob` (q: where it was).
  function keepOut(s, i, ob) {
    const p = s.p, q = s.q, j = 3 * i;
    let x = [p[j], p[j + 1], p[j + 2]];
    const was = [q[j], q[j + 1], q[j + 2]];
    for (const c of ob.caps) {
      const [, t, d2] = closest(x, x, c.a, c.b);
      if (d2 >= c.r * c.r) continue;
      const at = lerp3(c.a, c.b, t), d = Math.sqrt(d2);
      const u = d > 1e-9 ? sub3(x, at).map((v) => v / d) : norm(sub3(was, at)) || [0, 1, 0];
      x = [at[0] + u[0] * c.r, at[1] + u[1] * c.r, at[2] + u[2] * c.r];
    }
    for (const sl of ob.slabs) {
      if (!over(sl, x)) continue;
      const sd = dot3(sl.n, x) - sl.d, sq = dot3(sl.n, was) - sl.d;
      // (from the side it came from: a point does not pass through)
      const side = sq > 0 ? 1 : sq < 0 ? -1 : sd >= 0 ? 1 : -1;
      if (side * sd >= sl.r) continue;
      const to = side * sl.r - sd;
      x = [x[0] + sl.n[0] * to, x[1] + sl.n[1] * to, x[2] + sl.n[2] * to];
    }
    p[j] = x[0]; p[j + 1] = x[1]; p[j + 2] = x[2];
  }
  // Link i of `s` (point i to i + 1) meeting a capsule along its middle:
  // its pivot ({ key, t }), else null.
  // (swept from where it was this substep, so a fast link is not missed)
  function pivotOf(s, i, ob) {
    const p = s.p, q = s.q, a = 3 * i, b = a + 3;
    for (const f of [0.25, 0.5, 0.75, 1]) {
      const at = (j) => [q[j] + (p[j] - q[j]) * f, q[j + 1] + (p[j + 1] - q[j + 1]) * f, q[j + 2] + (p[j + 2] - q[j + 2]) * f];
      const p0 = at(a), p1 = at(b);
      let best = null;
      for (const c of ob.caps) {
        const [sl, t, d2] = closest(p0, p1, c.a, c.b);
        if (d2 < c.r * c.r && sl > PIVOT_MID && sl < 1 - PIVOT_MID && (!best || d2 < best.d2)) best = { key: c.key, t, d2 };
      }
      if (best) return { key: best.key, t: best.t };
    }
    return null;
  }

  // One frame of `dt` seconds: the pinned end to `anchor`; `ground(x, z,
  // y)` the floor's top under a point at or below `y` (null: none);
  // `obstacles` (obstaclesOf's, or none) what the chain wraps (slice 4).
  // A new hang when the pinned end jumped.
  function step(s, chain, anchor, dt, ground, obstacles) {
    if (Math.hypot(anchor[0] - s.anchor[0], anchor[1] - s.anchor[1], anchor[2] - s.anchor[2]) > REST_JUMP) {
      Object.assign(s, create(chain, anchor));
      return s;
    }
    dt = Math.max(0, Math.min(MOST_DT, dt));
    if (dt === 0) return s;
    const h = dt / SUBSTEPS, keep = Math.max(0, 1 - DRAG * h), n = s.n, p = s.p, q = s.q;
    const from = s.anchor;
    const floors = new Array(n + 1);
    for (let i = 1; i <= n; i++) floors[i] = ground ? ground(p[3 * i], p[3 * i + 2], p[3 * i + 1] + 0.05) : null;
    const head = 0.06; // the head's half height below its eye, roughly: it rests on the floor, not its eye
    // (slice 4: what it wraps; with none, every pivot lets go)
    const ob = obstacles && (obstacles.caps.length || obstacles.slabs.length) ? obstacles : null;
    const caps = new Map(ob ? ob.caps.map((c) => [c.key, c]) : []);
    if (!s.piv || s.piv.length !== n) s.piv = new Array(n).fill(null);
    if (!ob) s.piv.fill(null);
    for (let k = 1; k <= SUBSTEPS; k++) {
      const t = k / SUBSTEPS;
      p[0] = from[0] + (anchor[0] - from[0]) * t;
      p[1] = from[1] + (anchor[1] - from[1]) * t;
      p[2] = from[2] + (anchor[2] - from[2]) * t;
      q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
      for (let i = 1; i <= n; i++) {
        for (let a = 0; a < 3; a++) {
          const j = 3 * i + a, v = (p[j] - q[j]) * keep;
          q[j] = p[j];
          p[j] += v - (a === 1 ? G * h * h : 0);
        }
      }
      // (slice 4: a link newly met along its middle is held there)
      if (ob) for (let i = 0; i < n; i++) if (!s.piv[i]) s.piv[i] = pivotOf(s, i, ob);
      for (let it = 0; it < ITERATIONS; it++) {
        for (let i = 0; i < n; i++) {
          const a = 3 * i, b = a + 3;
          const pv = s.piv[i], cap = pv && caps.get(pv.key);
          if (cap) {
            // (bent over its pivot: a pulley, its two ends together no
            // further than its length from the pivot)
            const x = lerp3(cap.a, cap.b, pv.t);
            const ua = [p[a] - x[0], p[a + 1] - x[1], p[a + 2] - x[2]], ub = [p[b] - x[0], p[b + 1] - x[1], p[b + 2] - x[2]];
            const la = Math.hypot(ua[0], ua[1], ua[2]), lb = Math.hypot(ub[0], ub[1], ub[2]);
            const wa = s.inv[i], wb = s.inv[i + 1], w = wa + wb, c = la + lb - s.len;
            if (c <= 0 || w === 0 || la < 1e-9 || lb < 1e-9) continue;
            const fa = (c * wa) / w / la, fb = (c * wb) / w / lb;
            p[a] -= ua[0] * fa; p[a + 1] -= ua[1] * fa; p[a + 2] -= ua[2] * fa;
            p[b] -= ub[0] * fb; p[b + 1] -= ub[1] * fb; p[b + 2] -= ub[2] * fb;
            continue;
          }
          const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
          const d = Math.hypot(dx, dy, dz);
          if (d <= s.len || d === 0) continue; // slack: a chain does not push
          const wa = s.inv[i], wb = s.inv[i + 1], w = wa + wb;
          if (w === 0) continue;
          const f = (d - s.len) / d / w;
          p[a] += dx * f * wa; p[a + 1] += dy * f * wa; p[a + 2] += dz * f * wa;
          p[b] -= dx * f * wb; p[b + 1] -= dy * f * wb; p[b + 2] -= dz * f * wb;
        }
        for (let i = 1; i <= n; i++) {
          const top = floors[i];
          if (top === null || top === undefined) continue;
          const lift = top + (i === n ? head : 0.01);
          if (p[3 * i + 1] < lift) {
            p[3 * i + 1] = lift;
            // the floor holds it back as it slides
            q[3 * i] = p[3 * i] - (p[3 * i] - q[3 * i]) * FLOOR_FRICTION;
            q[3 * i + 2] = p[3 * i + 2] - (p[3 * i + 2] - q[3 * i + 2]) * FLOOR_FRICTION;
            if (q[3 * i + 1] < p[3 * i + 1]) q[3 * i + 1] = p[3 * i + 1];
          }
        }
        if (ob) for (let i = 1; i <= n; i++) keepOut(s, i, ob);
      }
      // (a pivot lets go when its link straightens clear of it, goes slack,
      // or its obstacle is gone)
      for (let i = 0; i < n; i++) {
        const pv = s.piv[i];
        if (!pv) continue;
        const cap = caps.get(pv.key), a = 3 * i, b = a + 3;
        if (!cap) { s.piv[i] = null; continue; }
        const p0 = [p[a], p[a + 1], p[a + 2]], p1 = [p[b], p[b + 1], p[b + 2]], x = lerp3(cap.a, cap.b, pv.t);
        const [, t, d2] = closest(p0, p1, cap.a, cap.b);
        const chord = Math.hypot(...sub3(p1, p0)), bent = Math.hypot(...sub3(p0, x)) + Math.hypot(...sub3(p1, x));
        const clear = d2 >= cap.r * cap.r, straight = bent - chord < s.len * PIVOT_STRAIGHT, offEnd = t <= 0 || t >= 1;
        if ((clear && (straight || offEnd)) || bent < s.len * PIVOT_SLACK) s.piv[i] = null;
        else pv.t = t; // (it slides along what it wraps)
      }
    }
    s.anchor = anchor.slice();
    return s;
  }

  // The head's speed now, m/s (dt the last step's).
  function headSpeed(s, dt) {
    const j = 3 * s.n;
    return dt > 0 ? Math.hypot(s.p[j] - s.q[j], s.p[j + 1] - s.q[j + 1], s.p[j + 2] - s.q[j + 2]) / (dt / SUBSTEPS) : 0;
  }

  const norm = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : null;
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // An x axis across `y`, kept near `hint` so the frame does not spin.
  function across(y, hint) {
    let x = norm(cross(hint, y));
    if (!x) x = norm(cross([0, 0, 1], y)) || [1, 0, 0];
    return x;
  }
  // A matrix with axes x, y (scaled `sy`), z = x × y and origin `o` into `out`.
  function frame(x, y, o, out, sx = 1, sy = 1) {
    const z = cross(x, y);
    out.set([x[0] * sx, x[1] * sx, x[2] * sx, 0, y[0] * sy, y[1] * sy, y[2] * sy, 0, z[0] * sx, z[1] * sx, z[2] * sx, 0, o[0], o[1], o[2], 1]);
    return out;
  }

  // The head's model as voxel cells ([{ part: 0, x, y, z, rgb }]).
  const headCells = (chain) => chain.head.map((c) => ({ part: 0, x: c[0], y: c[1], z: c[2], rgb: [c[3], c[4], c[5]] }));
  // One link's model: a column of `cells` voxels up +y from the origin.
  const LINK_RGB = [74, 77, 82];
  const linkCells = (cells) => Array.from({ length: cells }, (_, y) => ({ part: 0, x: 0, y, z: 0, rgb: LINK_RGB }));
  const linkLength = (chain, metres) => Math.max(1, Math.round(chain.length_mm / 1000 / chain.links / metres));

  // The head's matrix into `out`: its eye (`to`) on the chain's last point,
  // its +y up the last link.
  function headMatrix(s, chain, metres, out) {
    const n = s.n, j = 3 * n;
    const eye = [s.p[j], s.p[j + 1], s.p[j + 2]];
    const y = norm([s.p[j - 3] - eye[0], s.p[j - 2] - eye[1], s.p[j - 1] - eye[2]]) || s.up;
    s.up = y;
    const x = across(y, [0, 0, 1]);
    const z = cross(x, y), c = cellAt(chain.to, metres);
    const o = [0, 1, 2].map((k) => eye[k] - x[k] * c[0] - y[k] * c[1] - z[k] * c[2]);
    return frame(x, y, o, out);
  }
  // Link `i`'s matrix (0 from the pinned end) into `out`: a column from
  // point i to point i + 1, stretched or squeezed to fit, every other link
  // turned a quarter about its length as a chain's are.
  function linkMatrix(s, chain, metres, i, out) {
    const a = 3 * i, b = a + 3, p = s.p;
    const d = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    const y = norm(d) || [0, -1, 0];
    let x = across(y, [0, 0, 1]);
    if (i % 2) x = cross(y, x);
    const z = cross(x, y), half = (metres * LINK_THIN) / 2;
    const sy = Math.max(0.05, len / (linkLength(chain, metres) * metres));
    const o = [0, 1, 2].map((k) => p[a + k] - x[k] * half - z[k] * half);
    return frame(x, y, o, out, LINK_THIN, sy);
  }

  return { of, cellAt, apply, anchorOf, create, step, obstaclesOf, headSpeed, headCells, linkCells, linkLength, headMatrix, linkMatrix, SUBSTEPS, MOST_DT };
})();
