// Inverse kinematics for the rig (rig.js): an analytic two-bone solver, and
// the conversion of a wanted rotation or bone direction into one joint's
// dofs, under that joint's composition (its dofs in table order, the first
// outermost, each a right-handed turn of sign × angle about its axis).
//
// Rotations here are 3×3, column-major (m[c * 3 + r] is row r, column c),
// like Mat's 4×4s; a joint's rotation is its bone's frame in its parent's.
// Angles out are degrees, as the rig's angle sets; they are NOT clamped:
// the caller holds them to the limits (and can see what that cost).
window.Ik = (() => {
  const DEG = Math.PI / 180;
  const AXIS = { x: 0, y: 1, z: 2 };
  // A two-bone chain never quite straightens (the knee and elbow solve is
  // unstable at full stretch): it reaches this much of its length at most.
  const REACH = 0.9995;

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

  // a × b, aᵀ × b, m v, mᵀ v
  function mul(a, b) {
    const o = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[3 * c + r] = a[r] * b[3 * c] + a[3 + r] * b[3 * c + 1] + a[6 + r] * b[3 * c + 2];
    return o;
  }
  function tmul(a, b) {
    const o = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[3 * c + r] = a[3 * r] * b[3 * c] + a[3 * r + 1] * b[3 * c + 1] + a[3 * r + 2] * b[3 * c + 2];
    return o;
  }
  const apply = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];
  const tapply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

  // A right-handed turn of `a` radians about coordinate axis i.
  function axisTurn(i, a) {
    const c = Math.cos(a), s = Math.sin(a), m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const u = (i + 1) % 3, v = (i + 2) % 3;
    m[3 * u + u] = c; m[3 * u + v] = s; m[3 * v + u] = -s; m[3 * v + v] = c;
    return m;
  }
  // A right-handed turn of `a` radians about the unit vector `k`.
  function axisAngle(k, a) {
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c, [x, y, z] = norm(k);
    return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, t * x * y - s * z, t * y * y + c, t * y * z + s * x, t * x * z + s * y, t * y * z - s * x, t * z * z + c];
  }

  // The rotation of joint `j` (a rig joint: { dofs: [{ axis, sign, lo, hi }] })
  // at dof angles `v` (degrees), composed as Rig.matrices does.
  function rotation(j, v) {
    let m = null;
    for (let k = 0; k < j.dofs.length; k++) {
      const t = axisTurn(AXIS[j.dofs[k].axis], j.dofs[k].sign * v[k] * DEG);
      m = m ? mul(m, t) : t;
    }
    return m || [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }

  // How far angles `v` are outside their dofs' limits (degrees, summed).
  function excess(dofs, v) {
    let e = 0;
    for (let k = 0; k < dofs.length; k++) e += Math.max(0, dofs[k].lo - v[k], v[k] - dofs[k].hi);
    return e;
  }

  // R = turn_i(p1) turn_j(p2) turn_k(p3) for distinct axes i, j, k: the two
  // solutions [p1, p2, p3] (radians).
  function euler(R, i, j, k) {
    const e = (j - i + 3) % 3 === 1 ? 1 : -1; // +1 for a cyclic order
    const at = (r, c) => R[3 * c + r];
    const p2 = Math.atan2(e * at(i, k), Math.hypot(at(i, i), at(i, j)));
    const p1 = Math.atan2(-e * at(j, k), at(k, k)), p3 = Math.atan2(-e * at(i, j), at(i, i));
    return [[p1, p2, p3], [wrap(p1 + Math.PI), wrap(Math.PI - p2), wrap(p3 + Math.PI)]];
  }

  // The dofs of joint `j` (degrees, into `out`) whose rotation is nearest
  // `R`. Three dofs: exact (of the two solutions, the one less outside the
  // limits). Two: exact but for a turn about the missing axis applied last
  // (innermost), which is dropped. One: the turn about its axis nearest R.
  function dofs(j, R, out) {
    const d = j.dofs, n = d.length, ax = d.map((x) => AXIS[x.axis]);
    if (n === 1) {
      const i = ax[0], a = (i + 1) % 3, b = (i + 2) % 3, at = (r, c) => R[3 * c + r];
      out[0] = Math.atan2(at(b, a) - at(a, b), at(a, a) + at(b, b)) / (d[0].sign * DEG);
      return out;
    }
    const k = n === 3 ? ax[2] : 3 - ax[0] - ax[1];
    let best = null, bestE = Infinity;
    for (const sol of euler(R, ax[0], ax[1], k)) {
      const v = [];
      for (let m = 0; m < n; m++) v.push(sol[m] / (d[m].sign * DEG));
      const e = excess(d, v);
      if (!best || e < bestE - 1e-9) { best = v; bestE = e; }
    }
    for (let m = 0; m < n; m++) out[m] = best[m];
    return out;
  }

  // An orthonormal frame (columns x, y, z) with y along `dir` and x toward
  // `side` (made perpendicular to y).
  function frame(dir, side) {
    const y = norm(dir);
    let s = side ? [side[0], side[1], side[2]] : [1, 0, 0];
    let x = s.map((v, k) => v - y[k] * dot(s, y));
    if (Math.hypot(x[0], x[1], x[2]) < 1e-9) {
      s = Math.abs(y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
      x = s.map((v, k) => v - y[k] * dot(s, y));
    }
    x = norm(x);
    const z = cross(x, y);
    return [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
  }

  // The angle (radians) of the turn about unit axis `a` that brings `v`
  // nearest `w`.
  function turnAbout(a, v, w) {
    const dv = dot(v, a), dw = dot(w, a);
    const vp = [v[0] - a[0] * dv, v[1] - a[1] * dv, v[2] - a[2] * dv], wp = [w[0] - a[0] * dw, w[1] - a[1] * dw, w[2] - a[2] * dw];
    return Math.atan2(dot(a, cross(vp, wp)), dot(vp, wp));
  }
  const clampDof = (d, v) => (v < d.lo ? d.lo : v > d.hi ? d.hi : v);
  const unit = (i) => { const u = [0, 0, 0]; u[i] = 1; return u; };

  // The dofs of joint `j` (degrees, into `out`) that point a bone whose rest
  // direction (in the joint's frame, at zero angles) is `rest` along `want`
  // (in the parent's frame). With three dofs the roll is set too: the
  // bone's `restSide` (a direction at rest, e.g. its hinge axis) goes to
  // `wantSide`, as near as perpendicular to `want` allows; the result is
  // then unclamped, like `dofs`. With one or two, the pointing is solved
  // within the limits (as near as they let it get).
  function aim(j, rest, want, out, restSide, wantSide) {
    const d = j.dofs, n = d.length;
    if (n === 3) return dofs(j, mul(frame(want, wantSide), tmulT(frame(rest, restSide))), out);
    const r = norm(rest), w = norm(want);
    if (n === 1) {
      out[0] = clampDof(d[0], turnAbout(unit(AXIS[d[0].axis]), r, w) / (d[0].sign * DEG));
      return out;
    }
    // two: R = Ra(pa) Rb(pb); Ra keeps the component along a, so pick pb
    // to give Rb(pb) r the component along a that w has, then pa
    const ia = AXIS[d[0].axis], ib = AXIS[d[1].axis], ea = unit(ia), eb = unit(ib);
    const A = dot(ea, r), B = dot(ea, cross(eb, r)), C = dot(ea, w), rho = Math.hypot(A, B);
    const base = Math.atan2(B, A), spread = rho > 1e-12 ? Math.acos(Math.max(-1, Math.min(1, C / rho))) : 0;
    let vb = 0, bestE = Infinity;
    for (const pb of [base + spread, base - spread]) {
      const v = wrap(pb) / (d[1].sign * DEG), e = Math.max(0, d[1].lo - v, v - d[1].hi);
      if (e < bestE - 1e-9 || (Math.abs(e - bestE) < 1e-9 && Math.abs(v) < Math.abs(vb))) { vb = v; bestE = e; }
    }
    vb = clampDof(d[1], vb);
    let va = clampDof(d[0], turnAbout(ea, apply(axisTurn(ib, d[1].sign * vb * DEG), r), w) / (d[0].sign * DEG));
    // with the first held, the second's best turn toward what is left
    const wl = tapply(axisTurn(ia, d[0].sign * va * DEG), w);
    vb = clampDof(d[1], turnAbout(eb, r, wl) / (d[1].sign * DEG));
    va = clampDof(d[0], turnAbout(ea, apply(axisTurn(ib, d[1].sign * vb * DEG), r), w) / (d[0].sign * DEG));
    out[0] = va; out[1] = vb;
    return out;
  }
  const tmulT = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; // mᵀ

  // Two bones of lengths l1, l2 from `root` toward `target` (points): the
  // middle joint (knee, elbow) on the side of the root-target line that
  // `pole` (a direction) points to. Beyond REACH × (l1 + l2) the chain
  // stretches toward the target and stops short. Returns { mid, end }.
  function twoBone(root, target, l1, l2, pole) {
    const v = [target[0] - root[0], target[1] - root[1], target[2] - root[2]];
    let len = Math.hypot(v[0], v[1], v[2]);
    const u = len > 1e-12 ? [v[0] / len, v[1] / len, v[2] / len] : [0, -1, 0];
    const d = Math.max(Math.abs(l1 - l2) + 1e-6, Math.min(len, (l1 + l2) * REACH));
    let p = pole.map((x, k) => x - u[k] * dot(pole, u));
    if (Math.hypot(p[0], p[1], p[2]) < 1e-9) p = frame(u, null).slice(0, 3);
    p = norm(p);
    const ca = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), sa = Math.sqrt(1 - ca * ca);
    const mid = [0, 1, 2].map((k) => root[k] + u[k] * l1 * ca + p[k] * l1 * sa);
    const end = [0, 1, 2].map((k) => root[k] + u[k] * d);
    return { mid, end };
  }

  return { REACH, rotation, dofs, aim, twoBone, frame, axisAngle, axisTurn, mul, tmul, apply, tapply, excess, dot, cross, norm };
})();
