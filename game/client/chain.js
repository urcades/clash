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
    return { n, len, p, q, inv, anchor: anchor.slice(), up: [0, 1, 0] };
  }

  // One frame of `dt` seconds: the pinned end to `anchor`; `ground(x, z,
  // y)` the floor's top under a point at or below `y` (null: none).
  // A new hang when the pinned end jumped.
  function step(s, chain, anchor, dt, ground) {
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
      for (let it = 0; it < ITERATIONS; it++) {
        for (let i = 0; i < n; i++) {
          const a = 3 * i, b = a + 3;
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

  return { of, cellAt, apply, anchorOf, create, step, headSpeed, headCells, linkCells, linkLength, headMatrix, linkMatrix, SUBSTEPS, MOST_DT };
})();
