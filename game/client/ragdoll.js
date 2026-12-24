// Readout and bodies, slice 1: ragdolls. A body on the ground (a corpse, a
// severed part of more than one bone, a living body gone limp) is the rig's
// own bones, each a rigid body with its own voxels, held together at the
// rig's joints within the rig's limits (the design's section 3).
//
// Bodies. Each rig bone with voxels in the set is one rigid body ("a body"
// here), its frame the bone's. A bone joins its rig parent at that bone's
// joint when the parent has voxels too; a bone whose rig parent has none (a
// part the cut left with no way up to it) is welded to its nearest ancestor
// that has, or to the root, keeping its frozen angles. The root is the bone
// nearest the hips. One body alone is not a ragdoll (`make` gives null: the
// rigid piece of pieces.js moves it, as before).
//
// Mass: each voxel weighs the same, (voxel size)³ × the body's density (the
// server's `float` frame for the fighter it came from; water's without).
// Inertia: one figure per body, as pieces.js has it. Contact points: each
// body's voxel corners farthest along the 14 directions of a cube's faces
// and corners (about 13 a body once the same corner is counted once).
//
// The solver (position-based, the design's guess): each substep of
// `rag.step` moves each body under gravity, then `rag.iterations` times
// holds every joint's pivot together and turns each child within its
// joint's limits (the relative turn read in the joint's own dof order,
// clamped, rebuilt: a 1-dof elbow can only bend), and pushes the contact
// points found under the place (Place.pen, once a substep) back out of it.
// Velocities come from the moves; then contacts lose their sliding speed
// to friction (as much as their push allows) and joints lose relative spin
// (`rag.joint_damp`). Water (an `env.water` given) floats each body by the
// body's density and carries it with the current.
//
// What is drawn is what the server judges: `pose` reads the bodies back as
// the 42 pose ints (a whole living body, root by its hips) and `pieceAt`
// as a piece's `at` and frozen ints (its root bone's frame moved, the
// angles below it read; those above it, which do not move it, as frozen).
// The page draws from those ints, and sends them.
//
//   Ragdoll.DEFAULTS, Ragdoll.knob(knobs, key, value) → whether it was one
//   Ragdoll.make(rig, body, half, bones, o) → rd or null. body: Cut.rigid's
//     { count, bone, local }; half: half a voxel (m); bones: the world
//     matrices it starts from (16 per rig bone); o: { density (kg/m³),
//     voxelM (m), frozen (pose ints: what the angles it does not move are) }
//   Ragdoll.start(rd, vel, around) — every body moving as one rigid body:
//     vel [vx vy vz wx wy wz] (m/s, rad/s) about `around` (world; the
//     mass centre when omitted)
//   Ragdoll.step(rd, dt, env, k) → { touched (first touch of anything),
//     blow: null | { speed (m/s), at (world), bone } (the hardest meeting
//     this step past `rag.blow_speed`) }. env: { gravity, place, water?:
//     (x, z) → { level, flow: [vx, vz] } | null, field? }
//   Ragdoll.pose(rd, ref) → the 42 pose ints (ref: the ints the joints it
//     lacks keep)
//   Ragdoll.pieceAt(rd, frozen) → { at: [x y z qx qy qz qw] (m), frozen:
//     ints } for a piece whose frozen pose is `frozen`
//   Ragdoll.impulse(rd, p, j) — a push j (kg·m/s, world) at p (world) on
//     the body nearest p; wakes it
//   Ragdoll.push(rd, foot, r, h, vel, share) → kg pushed: a walker (feet at
//     `foot`, radius r, height h, moving at vel m/s) pushes the bodies its
//     upright cylinder overlaps out of it, with `share` of its speed
//   Ragdoll.bones(rd, base, out) → the bone matrices to draw it with
//   Ragdoll.lowest(rd) → its lowest contact point's height (m)
//   Ragdoll.wake(rd), Ragdoll.sleep(rd), Ragdoll.mass(rd), Ragdoll.centre(rd)
window.Ragdoll = (() => {
  const DEG = Math.PI / 180;
  // the `rag.*` knobs in the units used here (tuning.rs has their start values)
  const DEFAULTS = Object.freeze({
    blowSpeed: 3, landMs: 300, pushShare: 0.5, blowShare: 1, awakeMax: 6, jointDamp: 6, iterations: 6, stepS: 1 / 120, waterDrag: 2, freezeMs: 2000,
  });
  const KEYS = {
    "rag.blow_speed": ["blowSpeed", 1e6], "rag.land_ms": ["landMs", 1000], "rag.push_share": ["pushShare", 1e6],
    "rag.blow_share": ["blowShare", 1e6], "rag.awake_max": ["awakeMax", 1000], "rag.joint_damp": ["jointDamp", 1000],
    "rag.iterations": ["iterations", 1000], "rag.step_hz": ["stepS", -1000], "rag.water_drag": ["waterDrag", 1000],
    "rag.freeze_ms": ["freezeMs", 1000], // (deathmatch, slice 6: read by main.js and Pieces.settled)
  };
  function knob(knobs, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key];
    let v = Number(value) / Math.abs(per);
    if (per < 0) v = v > 0 ? 1 / v : NaN; // (a rate given, a step kept)
    if (Number.isFinite(v)) knobs[name] = Math.max(0, v);
    return true;
  }
  // as pieces.js's: the field's walls kept off; friction; asleep once still
  const WALL_KEEP = 0.4;
  const FRICTION = 0.6;
  const SLEEP_SPEED = 0.05, SLEEP_SPIN = 0.3, SLEEP_S = 0.4;
  const MAX_STEPS = 6; // substeps a frame at most (a long frame is slowed, not exploded)
  const WATER_KG_M3 = 1000;

  // ---- quaternions [x y z w] ----
  const qmul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] + a[1] * b[3] + a[2] * b[0] - a[0] * b[2],
    a[3] * b[2] + a[2] * b[3] + a[0] * b[1] - a[1] * b[0],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
  const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
  function rot(q, v) {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
  }
  // q turned by the small world turn `a` (radians, a vector): q + ½ [a, 0] q
  function turn(q, a) {
    const d = qmul([a[0], a[1], a[2], 0], q);
    return qnorm([q[0] + 0.5 * d[0], q[1] + 0.5 * d[1], q[2] + 0.5 * d[2], q[3] + 0.5 * d[3]]);
  }
  const axisQ = (axis, a) => { const s = Math.sin(a / 2), q = [0, 0, 0, Math.cos(a / 2)]; q[axis] = s; return q; };
  // the rotation part of column-major 4×4 m at o (orthonormal) as a quaternion
  function quatOfM(m, o) {
    const m00 = m[o], m11 = m[o + 5], m22 = m[o + 10], tr = m00 + m11 + m22;
    let q;
    if (tr > 0) {
      const s = 2 * Math.sqrt(tr + 1);
      q = [(m[o + 6] - m[o + 9]) / s, (m[o + 8] - m[o + 2]) / s, (m[o + 1] - m[o + 4]) / s, s / 4];
    } else if (m00 > m11 && m00 > m22) {
      const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
      q = [s / 4, (m[o + 4] + m[o + 1]) / s, (m[o + 8] + m[o + 2]) / s, (m[o + 6] - m[o + 9]) / s];
    } else if (m11 > m22) {
      const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
      q = [(m[o + 4] + m[o + 1]) / s, s / 4, (m[o + 9] + m[o + 6]) / s, (m[o + 8] - m[o + 2]) / s];
    } else {
      const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
      q = [(m[o + 8] + m[o + 2]) / s, (m[o + 9] + m[o + 6]) / s, s / 4, (m[o + 1] - m[o + 4]) / s];
    }
    return qnorm(q);
  }
  // row-major 3×3 of q
  function mat3(q) {
    const [x, y, z, w] = q;
    return [
      1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
    ];
  }
  // The Tait-Bryan angles (radians) of row-major R = R_i(a) R_j(b) R_k(c),
  // (i, j, k) the axes, all three different.
  function euler(R, i, j, k) {
    const e = (j - i + 3) % 3 === 1 ? 1 : -1; // (0 1 2, 1 2 0, 2 0 1: +1)
    const b = Math.asin(Math.max(-1, Math.min(1, e * R[3 * i + k])));
    const a = Math.atan2(-e * R[3 * j + k], R[3 * k + k]);
    const c = Math.atan2(-e * R[3 * i + j], R[3 * i + i]);
    return [a, b, c];
  }
  const AXIS = { x: 0, y: 1, z: 2 };
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  // A joint's dofs' angles (degrees, unclamped) from its relative turn q:
  // its own axes in order, any it lacks after them (and dropped).
  // Of the two readings of a turn (a, b, c and a + π, π − b, c + π), the
  // one nearer its limits (and with the less in the axes it lacks): a
  // shoulder raised past the side reads as raised, not as turned over.
  function anglesOf(dofs, q) {
    const axes = dofs.map((d) => AXIS[d.axis]);
    for (let a = 0; axes.length < 3; a++) if (!axes.includes(a)) axes.push(a);
    const e = euler(mat3(q), axes[0], axes[1], axes[2]);
    const f = [wrap(e[0] + Math.PI), wrap(Math.PI - e[1]), wrap(e[2] + Math.PI)];
    const read = (x) => dofs.map((d, n) => (x[n] / DEG) * d.sign);
    const off = (x, v) => {
      let o = 0;
      for (let n = 0; n < 3; n++) {
        if (n < dofs.length) o += Math.max(0, dofs[n].lo - v[n], v[n] - dofs[n].hi);
        else o += Math.abs(x[n]) / DEG;
      }
      return o;
    };
    const a = read(e), b = read(f);
    return off(f, b) < off(e, a) ? b : a;
  }
  // The relative turn of angles `v` (degrees) on `dofs`, as Rig.matrices
  // turns a joint.
  function turnOf(dofs, v) {
    let q = [0, 0, 0, 1];
    for (let n = 0; n < dofs.length; n++) q = qmul(q, axisQ(AXIS[dofs[n].axis], dofs[n].sign * v[n] * DEG));
    return q;
  }
  const clampDof = (d, x) => (x < d.lo ? d.lo : x > d.hi ? d.hi : x);

  // ---- a body kept out of itself ----
  // What each bone is to the body's other bones: a rod with round ends in
  // the bone's own frame (metres; from, to, the radius at each), by the
  // right side's bones (the left's mirrored); the trunk's two side by side.
  // A little within the flesh, so that resting limbs touch. (The Rust copy:
  // crates/bots/src/page/ragdoll.rs RODS.)
  const RODS = {
    head: [[0, 0.03, 0.02, 0, 0.12, 0.02, 0.075, 0.08]],
    torso: [[-0.055, 0.02, 0.01, -0.06, 0.3, 0.01, 0.085, 0.095], [0.055, 0.02, 0.01, 0.06, 0.3, 0.01, 0.085, 0.095]],
    hips: [[-0.05, 0.02, 0, 0.05, 0.02, 0, 0.095, 0.095]],
    "right-leg": [[0, -0.06, -0.01, 0, -0.38, 0, 0.075, 0.055]], "right-shin": [[0, -0.46, -0.015, 0, -0.78, -0.02, 0.055, 0.035]], "right-foot": [[0, 0, 0, 0, -0.03, 0.12, 0.035, 0.03]],
    "upper-right-arm": [[-0.015, -0.09, -0.01, -0.035, -0.25, -0.01, 0.05, 0.045]], "lower-right-arm": [[-0.005, -0.03, 0.01, -0.03, -0.23, 0.01, 0.035, 0.035]],
    "right-hand": [[0, -0.02, 0, -0.02, -0.08, 0, 0.03, 0.03]], "right-fingers": [[0, -0.01, 0, 0, -0.05, 0, 0.025, 0.02]],
  };
  // A rod's push parts two bones by at most this in one go (metres), so
  // that a pose begun with an arm in the chest eases out, not flies.
  const PART_MOST = 0.003;
  const limbOf = (id) => (/(left|right)-(arm|hand|fingers)/.test(id) || /(upper|lower)-(left|right)-arm/.test(id) ? `${/left/.test(id) ? "left" : "right"} arm` : /(left|right)-(leg|shin|foot)/.test(id) ? `${/left/.test(id) ? "left" : "right"} leg` : "trunk");
  // the rods of the bodies' own bones (a welded bone's go with nothing) and
  // the pairs that may meet: not along one limb, nor a thigh and the hips
  function rodsOf(rig, bodies) {
    const rods = [], pairs = [];
    bodies.forEach((B, b) => {
      const id = rig.bones[B.lead].id, left = id.includes("left"), list = RODS[left ? id.replace("left", "right") : id] || [], limb = limbOf(id);
      for (const r of list) {
        const m = left ? -1 : 1, c = B.c0;
        rods.push({ b, id, limb, a: Float64Array.of(m * r[0] - c[0], r[1] - c[1], r[2] - c[2]), d: Float64Array.of(m * (r[3] - r[0]), r[4] - r[1], r[5] - r[2]), ra: r[6], rb: r[7], p: new Float64Array(3), u: new Float64Array(3) });
      }
    });
    for (let i = 0; i < rods.length; i++) for (let j = i + 1; j < rods.length; j++) {
      const A = rods[i], C = rods[j], ids = [A.id, C.id];
      if (A.limb === C.limb || (ids.includes("hips") && ids.some((x) => /-leg$/.test(x)))) continue;
      pairs.push([A, C]);
    }
    return { rods, pairs, near: [] };
  }

  // the 14 directions of a cube's faces and corners, each with its corner's signs
  const DIRS = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    const n = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (n === 1 || n === 3) DIRS.push([x, y, z]);
  }

  // ---- making one ----
  function make(rig, body, half, bones, o = {}) {
    const nb = rig.bones.length, count = new Int32Array(nb);
    for (let i = 0; i < body.count; i++) if (body.bone[i] < nb) count[body.bone[i]]++;
    const has = (b) => b >= 0 && b < nb && count[b] > 0;
    const depth = (b) => { let d = 0; for (let p = rig.bones[b].parent; p !== null; p = rig.bones[p].parent) d++; return d; };
    let root = -1;
    for (let b = 0; b < nb; b++) if (has(b) && (root < 0 || depth(b) < depth(root))) root = b;
    if (root < 0) return null;
    // each bone with voxels: its own body when it joins its rig parent (or is
    // the root), else welded into its nearest ancestor's (the root's)
    const host = new Int16Array(nb).fill(-1), leads = [];
    const order = rig.order.filter(has);
    for (const b of order) {
      if (b === root || has(rig.bones[b].parent)) { host[b] = b; leads.push(b); continue; }
      let a = rig.bones[b].parent;
      while (a !== null && !has(a)) a = rig.bones[a].parent;
      host[b] = a !== null && has(a) ? host[a] : root;
    }
    if (leads.length < 2) return null;
    const vm = o.voxelM || 2 * half, density = o.density > 0 ? o.density : WATER_KG_M3, voxelKg = vm * vm * vm * density;
    const ofBone = new Int16Array(nb).fill(-1);
    const bodies = leads.map((b, n) => {
      ofBone[b] = n;
      const m = bones, ob = 16 * b;
      return {
        lead: b, members: [b], weld: new Map(), q: quatOfM(m, ob), o: [m[ob + 12], m[ob + 13], m[ob + 14]],
        n: 0, c0: [0, 0, 0], pts: [], x: [0, 0, 0], v: [0, 0, 0], w: [0, 0, 0], px: null, pq: null, m: 0, I: 0, r: 0,
      };
    });
    // welded bones: their frame in the lead's, from the bones given
    for (const b of order) {
      if (host[b] === b) continue;
      const B = bodies[ofBone[host[b]]];
      B.members.push(b);
      ofBone[b] = ofBone[host[b]];
      const qi = qconj(B.q), d = [bones[16 * b + 12] - B.o[0], bones[16 * b + 13] - B.o[1], bones[16 * b + 14] - B.o[2]];
      B.weld.set(b, { q: qmul(qi, quatOfM(bones, 16 * b)), t: rot(qi, d) });
    }
    // each voxel in its body's lead frame: the mass centre, then the corners
    const inLead = (B, b, p) => {
      const wd = B.weld.get(b);
      return wd ? (() => { const r = rot(wd.q, p); return [r[0] + wd.t[0], r[1] + wd.t[1], r[2] + wd.t[2]]; })() : p;
    };
    for (let i = 0; i < body.count; i++) {
      const b = body.bone[i];
      if (b >= nb || ofBone[b] < 0) continue;
      const B = bodies[ofBone[b]], p = inLead(B, b, [body.local[3 * i], body.local[3 * i + 1], body.local[3 * i + 2]]);
      B.n++;
      for (let k = 0; k < 3; k++) B.c0[k] += p[k];
    }
    for (const B of bodies) for (let k = 0; k < 3; k++) B.c0[k] /= B.n || 1;
    const best = bodies.map(() => DIRS.map(() => ({ d: -Infinity, p: null })));
    const r2 = new Float64Array(bodies.length);
    for (let i = 0; i < body.count; i++) {
      const b = body.bone[i];
      if (b >= nb || ofBone[b] < 0) continue;
      const n = ofBone[b], B = bodies[n], wd = B.weld.get(b);
      const lx = body.local[3 * i], ly = body.local[3 * i + 1], lz = body.local[3 * i + 2];
      const c = inLead(B, b, [lx, ly, lz]);
      r2[n] += ((c[0] - B.c0[0]) ** 2 + (c[1] - B.c0[1]) ** 2 + (c[2] - B.c0[2]) ** 2) / B.n;
      for (let j = 0; j < DIRS.length; j++) {
        const u = DIRS[j];
        // the voxel's corner that way, square in its own bone's frame
        let p = [lx + u[0] * half, ly + u[1] * half, lz + u[2] * half];
        if (wd) p = inLead(B, b, p);
        const d = (p[0] - B.c0[0]) * u[0] + (p[1] - B.c0[1]) * u[1] + (p[2] - B.c0[2]) * u[2];
        if (d > best[n][j].d) best[n][j] = { d, p };
      }
    }
    bodies.forEach((B, n) => {
      B.m = B.n * voxelKg;
      B.I = B.m * Math.max(1e-5, (2 / 3) * r2[n] + (half * half * 2) / 3);
      const seen = new Set();
      for (const { p } of best[n]) {
        if (!p) continue;
        const key = p.map((v) => Math.round(v * 1e5)).join();
        if (seen.has(key)) continue;
        seen.add(key);
        const r = [p[0] - B.c0[0], p[1] - B.c0[1], p[2] - B.c0[2]];
        B.pts.push(r);
        B.r = Math.max(B.r, Math.hypot(r[0], r[1], r[2]));
      }
      const c = rot(B.q, B.c0);
      B.x = Float64Array.of(B.o[0] + c[0], B.o[1] + c[1], B.o[2] + c[2]);
      B.q = Float64Array.from(B.q);
      B.v = new Float64Array(3); B.w = new Float64Array(3); B.px = new Float64Array(3); B.pq = new Float64Array(4);
      B.pts = Float64Array.from(B.pts.flat());
    });
    // joints: each body but the root's lead joins its rig parent's body
    const joints = [];
    for (const B of bodies) {
      const b = B.lead, pb = rig.bones[b].parent;
      if (b === root || pb === null || ofBone[pb] < 0) continue;
      const P = bodies[ofBone[pb]], jb = rig.bones[b], key = jb.joint, J = key ? rig.joints[key] : null;
      // the pivot: the joint's place (a shin's, its knee), the same in both frames now
      const pl = jb.knee ? jb.knee : [0, 0, 0];
      const pw = [bones[16 * b + 12], bones[16 * b + 13], bones[16 * b + 14]];
      const pr = rot(B.q, pl);
      for (let k = 0; k < 3; k++) pw[k] += pr[k];
      const rc = [pl[0] - B.c0[0], pl[1] - B.c0[1], pl[2] - B.c0[2]];
      const pq = qconj(P.q), d = rot(pq, [pw[0] - P.x[0], pw[1] - P.x[1], pw[2] - P.x[2]]);
      // the rig parent's frame in its body's lead's (the lead itself, or welded)
      const wd = P.weld.get(pb);
      const dofs = J ? J.dofs : [], axes = dofs.map((x) => AXIS[x.axis]);
      for (let a = 0; axes.length < 3; a++) if (!axes.includes(a)) axes.push(a);
      joints.push({
        c: bodies.indexOf(B), p: bodies.indexOf(P), bone: b, key, dofs, rc, rp: d, W: Float64Array.from(wd ? wd.q : [0, 0, 0, 1]),
        n: dofs.length, axes: Int8Array.from(axes), par: (axes[1] - axes[0] + 3) % 3 === 1 ? 1 : -1,
        sign: Float64Array.from(dofs.map((x) => x.sign)), lo: Float64Array.from(dofs.map((x) => (x.give ? -x.give : x.lo))), hi: Float64Array.from(dofs.map((x) => x.give || x.hi)),
      });
    }
    const rd = {
      rig, bodies, joints, ofBone, root, rootBody: ofBone[root], half, density, asleep: false, still: 0, landed: false,
      top: -Infinity, lastLand: -Infinity, pending: null, mass: 0, frozen: o.frozen || null, touch: 0, touchAt: [null, null, null, null, null, null],
    };
    rd.mass = bodies.reduce((s, B) => s + B.m, 0);
    rd.self = rodsOf(rig, bodies);
    rd.top = centre(rd)[1];
    return rd;
  }

  // Every body moving as one: vel [vx vy vz wx wy wz] about `around`.
  function start(rd, vel, around) {
    const c = around || centre(rd), v = vel || [0, 0, 0, 0, 0, 0];
    for (const B of rd.bodies) {
      const rx = B.x[0] - c[0], ry = B.x[1] - c[1], rz = B.x[2] - c[2];
      B.v[0] = v[0] + v[4] * rz - v[5] * ry; B.v[1] = v[1] + v[5] * rx - v[3] * rz; B.v[2] = v[2] + v[3] * ry - v[4] * rx;
      B.w[0] = v[3]; B.w[1] = v[4]; B.w[2] = v[5];
    }
    wake(rd);
  }
  function wake(rd) {
    rd.asleep = false;
    rd.still = 0;
  }
  function sleep(rd) {
    rd.asleep = true;
    for (const B of rd.bodies) { B.v.fill(0); B.w.fill(0); }
  }
  const mass = (rd) => rd.mass;
  function centre(rd) {
    const c = [0, 0, 0];
    for (const B of rd.bodies) for (let k = 0; k < 3; k++) c[k] += (B.x[k] * B.m) / rd.mass;
    return c;
  }

  // ---- the constraints (no allocation: these run thousands of times a frame) ----
  const S = { r: new Float64Array(3), r2: new Float64Array(3), n: new Float64Array(3), d: new Float64Array(3), q: new Float64Array(4), t: new Float64Array(4), u: new Float64Array(4), R: new Float64Array(9), a: new Float64Array(3), held: new Float64Array(3) };
  function rotTo(q, x, y, z, out) {
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    out[0] = x + qw * tx + qy * tz - qz * ty; out[1] = y + qw * ty + qz * tx - qx * tz; out[2] = z + qw * tz + qx * ty - qy * tx;
    return out;
  }
  // out = a b (out may be a or b)
  function mulTo(a, b, out) {
    const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] + a[1] * b[3] + a[2] * b[0] - a[0] * b[2];
    const z = a[3] * b[2] + a[2] * b[3] + a[0] * b[1] - a[1] * b[0], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2];
    out[0] = x; out[1] = y; out[2] = z; out[3] = w;
    return out;
  }
  // out = conj(a) b
  function cmulTo(a, b, out) {
    const ax = -a[0], ay = -a[1], az = -a[2], aw = a[3];
    const x = aw * b[0] + ax * b[3] + ay * b[2] - az * b[1], y = aw * b[1] + ay * b[3] + az * b[0] - ax * b[2];
    const z = aw * b[2] + az * b[3] + ax * b[1] - ay * b[0], w = aw * b[3] - ax * b[0] - ay * b[1] - az * b[2];
    out[0] = x; out[1] = y; out[2] = z; out[3] = w;
    return out;
  }
  // out = a conj(b)
  function mulcTo(a, b, out) {
    const bx = -b[0], by = -b[1], bz = -b[2], bw = b[3];
    const x = a[3] * bx + a[0] * bw + a[1] * bz - a[2] * by, y = a[3] * by + a[1] * bw + a[2] * bx - a[0] * bz;
    const z = a[3] * bz + a[2] * bw + a[0] * by - a[1] * bx, w = a[3] * bw - a[0] * bx - a[1] * by - a[2] * bz;
    out[0] = x; out[1] = y; out[2] = z; out[3] = w;
    return out;
  }
  function normTo(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
  }
  // q turned by the world turn (x, y, z) radians (small): q + ½ [t, 0] q
  function turnBy(q, x, y, z) {
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    q[0] = qx + 0.5 * (x * qw + y * qz - z * qy);
    q[1] = qy + 0.5 * (y * qw + z * qx - x * qz);
    q[2] = qz + 0.5 * (z * qw + x * qy - y * qx);
    q[3] = qw - 0.5 * (x * qx + y * qy + z * qz);
    normTo(q);
  }
  // q turned by the world turn about unit (ux, uy, uz) by a (any size)
  function turnAxis(q, ux, uy, uz, a) {
    const s = Math.sin(a / 2), c = Math.cos(a / 2);
    S.u[0] = ux * s; S.u[1] = uy * s; S.u[2] = uz * s; S.u[3] = c;
    mulTo(S.u, q, q);
    normTo(q);
  }
  // `B` moved by the push d (kg·m: an impulse × h) at world offset r, × sign
  function apply(B, r, dx, dy, dz, sign) {
    const s = sign / B.m, k = sign / B.I;
    B.x[0] += dx * s; B.x[1] += dy * s; B.x[2] += dz * s;
    turnBy(B.q, (r[1] * dz - r[2] * dy) * k, (r[2] * dx - r[0] * dz) * k, (r[0] * dy - r[1] * dx) * k);
  }
  // how hard B is to move along unit n at world offset r
  function weight(B, r, nx, ny, nz) {
    const cx = r[1] * nz - r[2] * ny, cy = r[2] * nx - r[0] * nz, cz = r[0] * ny - r[1] * nx;
    return 1 / B.m + (cx * cx + cy * cy + cz * cz) / B.I;
  }
  function pivot(rd, j) {
    const C = rd.bodies[j.c], P = rd.bodies[j.p], rc = rotTo(C.q, j.rc[0], j.rc[1], j.rc[2], S.r), rp = rotTo(P.q, j.rp[0], j.rp[1], j.rp[2], S.r2);
    const dx = P.x[0] + rp[0] - C.x[0] - rc[0], dy = P.x[1] + rp[1] - C.x[1] - rc[1], dz = P.x[2] + rp[2] - C.x[2] - rc[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-7) return;
    const nx = dx / len, ny = dy / len, nz = dz / len, lam = len / (weight(C, rc, nx, ny, nz) + weight(P, rp, nx, ny, nz));
    apply(C, rc, nx * lam, ny * lam, nz * lam, 1);
    apply(P, rp, nx * lam, ny * lam, nz * lam, -1);
  }
  // A joint's angles (degrees, unclamped) from its relative turn q, into
  // out: its own axes in order, any it lacks after them (and dropped). Of
  // the two readings of a turn (a, b, c and a + π, π − b, c + π), the one
  // nearer its limits (and with the less in the axes it lacks): a shoulder
  // raised past the side reads as raised, not as turned over.
  function anglesInto(j, q, out) {
    const x = q[0], y = q[1], z = q[2], w = q[3], R = S.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
    R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
    R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
    const i = j.axes[0], jj = j.axes[1], k = j.axes[2], e = j.par;
    const b = Math.asin(Math.max(-1, Math.min(1, e * R[3 * i + k])));
    const a = Math.atan2(-e * R[3 * jj + k], R[3 * k + k]), c = Math.atan2(-e * R[3 * i + jj], R[3 * i + i]);
    const n = j.n;
    let o1 = 0, o2 = 0;
    for (let m = 0; m < 3; m++) {
      const e1 = m === 0 ? a : m === 1 ? b : c, e2 = m === 0 ? wrap(a + Math.PI) : m === 1 ? wrap(Math.PI - b) : wrap(c + Math.PI);
      if (m < n) {
        const v1 = (e1 / DEG) * j.sign[m], v2 = (e2 / DEG) * j.sign[m];
        o1 += Math.max(0, j.lo[m] - v1, v1 - j.hi[m]);
        o2 += Math.max(0, j.lo[m] - v2, v2 - j.hi[m]);
      } else {
        o1 += Math.abs(e1) / DEG;
        o2 += Math.abs(e2) / DEG;
      }
    }
    const flip = o2 < o1;
    for (let m = 0; m < n; m++) {
      const e1 = m === 0 ? a : m === 1 ? b : c, e2 = m === 0 ? wrap(a + Math.PI) : m === 1 ? wrap(Math.PI - b) : wrap(c + Math.PI);
      out[m] = ((flip ? e2 : e1) / DEG) * j.sign[m];
    }
    return out;
  }
  // the relative turn of angles v (degrees) on joint j, as Rig.matrices
  // turns a joint, into out
  function turnInto(j, v, out) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
    for (let m = 0; m < j.n; m++) {
      const h = (j.sign[m] * v[m] * DEG) / 2;
      S.u[0] = 0; S.u[1] = 0; S.u[2] = 0; S.u[j.axes[m]] = Math.sin(h); S.u[3] = Math.cos(h);
      mulTo(out, S.u, out);
    }
    return out;
  }
  // the child turned (and the parent the other way, by their shares) by
  // the turn that brings the joint inside its limits, each about its own
  // mass centre (the pivots are joined again after)
  function limit(rd, j) {
    if (!j.n) return;
    const C = rd.bodies[j.c], P = rd.bodies[j.p];
    const par = mulTo(P.q, j.W, S.q), rel = cmulTo(par, C.q, S.t);
    const a = anglesInto(j, rel, S.a), held = S.held;
    for (let m = 0; m < j.n; m++) held[m] = a[m] < j.lo[m] ? j.lo[m] : a[m] > j.hi[m] ? j.hi[m] : a[m];
    const want = mulTo(par, turnInto(j, held, S.t), S.t);
    const dq = mulcTo(want, C.q, S.t);
    if (dq[3] < 0) { dq[0] = -dq[0]; dq[1] = -dq[1]; dq[2] = -dq[2]; dq[3] = -dq[3]; }
    const s = Math.hypot(dq[0], dq[1], dq[2]);
    if (s < 1e-6) return;
    const ang = 2 * Math.atan2(s, dq[3]), ux = dq[0] / s, uy = dq[1] / s, uz = dq[2] / s;
    const wc = 1 / C.I, wp = 1 / P.I, kc = wc / (wc + wp);
    turnAxis(C.q, ux, uy, uz, ang * kc);
    turnAxis(P.q, ux, uy, uz, -ang * (1 - kc));
  }
  // a contact: point r (lead frame, from the mass centre) of body B held
  // above the plane through s with outward normal n
  function contact(rd, c) {
    const B = rd.bodies[c.b], n = c.n, pts = B.pts, o = c.i;
    const r = rotTo(B.q, pts[o], pts[o + 1], pts[o + 2], S.r);
    const depth = (c.s[0] - B.x[0] - r[0]) * n[0] + (c.s[1] - B.x[1] - r[1]) * n[1] + (c.s[2] - B.x[2] - r[2]) * n[2];
    if (depth <= 0) return;
    const lam = depth / weight(B, r, n[0], n[1], n[2]);
    apply(B, r, n[0] * lam, n[1] * lam, n[2] * lam, 1);
    c.dn += depth;
    // static friction: the point's slide this substep taken back, as far
    // as the push allows
    const pr = rotTo(B.pq, pts[o], pts[o + 1], pts[o + 2], S.r2);
    const px = B.px[0] + pr[0], py = B.px[1] + pr[1], pz = B.px[2] + pr[2];
    const r2 = rotTo(B.q, pts[o], pts[o + 1], pts[o + 2], S.r);
    const mx = B.x[0] + r2[0] - px, my = B.x[1] + r2[1] - py, mz = B.x[2] + r2[2] - pz;
    const mn = mx * n[0] + my * n[1] + mz * n[2];
    const tx = mx - mn * n[0], ty = my - mn * n[1], tz = mz - mn * n[2], tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-9) return;
    const ux = tx / tl, uy = ty / tl, uz = tz / tl, take = Math.min(tl, FRICTION * depth), lt = take / weight(B, r2, ux, uy, uz);
    apply(B, r2, -ux * lt, -uy * lt, -uz * lt, 1);
  }

  // a rod's end and run in the world, as its body stands
  function rodAt(rd, k) {
    const B = rd.bodies[k.b];
    rotTo(B.q, k.a[0], k.a[1], k.a[2], k.p);
    rotTo(B.q, k.d[0], k.d[1], k.d[2], k.u);
    k.p[0] += B.x[0]; k.p[1] += B.x[1]; k.p[2] += B.x[2];
  }
  // the pairs near enough to meet this substep
  function nearRods(rd) {
    const { rods, pairs, near } = rd.self;
    for (const k of rods) rodAt(rd, k);
    near.length = 0;
    for (const pr of pairs) {
      const A = pr[0], C = pr[1];
      const dx = A.p[0] + A.u[0] / 2 - C.p[0] - C.u[0] / 2, dy = A.p[1] + A.u[1] / 2 - C.p[1] - C.u[1] / 2, dz = A.p[2] + A.u[2] / 2 - C.p[2] - C.u[2] / 2;
      const la = Math.sqrt(A.u[0] * A.u[0] + A.u[1] * A.u[1] + A.u[2] * A.u[2]), lc = Math.sqrt(C.u[0] * C.u[0] + C.u[1] * C.u[1] + C.u[2] * C.u[2]);
      const r = (la + lc) / 2 + Math.max(A.ra, A.rb) + Math.max(C.ra, C.rb) + 0.02;
      if (dx * dx + dy * dy + dz * dz < r * r) near.push(pr);
    }
  }
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  // two rods that overlap parted where they are nearest
  function part(rd, A, C) {
    rodAt(rd, A); rodAt(rd, C);
    const u = A.u, v = C.u, wx = A.p[0] - C.p[0], wy = A.p[1] - C.p[1], wz = A.p[2] - C.p[2];
    const a = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], b = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], c = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    const d = u[0] * wx + u[1] * wy + u[2] * wz, e = v[0] * wx + v[1] * wy + v[2] * wz, D = a * c - b * b;
    let s = D > 1e-9 ? clamp01((b * e - c * d) / D) : 0.5;
    const t = clamp01((b * s + e) / c);
    s = clamp01((b * t - d) / a);
    let nx = wx + s * u[0] - t * v[0], ny = wy + s * u[1] - t * v[1], nz = wz + s * u[2] - t * v[2];
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz), depth = A.ra + (A.rb - A.ra) * s + C.ra + (C.rb - C.ra) * t - l;
    if (depth <= 0 || l < 1e-6) return;
    nx /= l; ny /= l; nz /= l;
    const P = rd.bodies[A.b], Q = rd.bodies[C.b], r = S.r, r2 = S.r2;
    for (let k = 0; k < 3; k++) { r[k] = A.p[k] + s * u[k] - P.x[k]; r2[k] = C.p[k] + t * v[k] - Q.x[k]; }
    const lam = Math.min(depth, PART_MOST) / (weight(P, r, nx, ny, nz) + weight(Q, r2, nx, ny, nz));
    apply(P, r, nx * lam, ny * lam, nz * lam, 1);
    apply(Q, r2, nx * lam, ny * lam, nz * lam, -1);
  }

  // ---- the step ----
  const WALLS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const PEN = new Float64Array(4);
  function step(rd, dt, env, k = DEFAULTS) {
    const out = { touched: false, blow: null, first: false };
    if (rd.asleep || !(dt > 0)) return out;
    const hS = k.stepS > 0 ? k.stepS : DEFAULTS.stepS, ns = Math.min(MAX_STEPS, Math.max(1, Math.round(dt / hS))), h = dt / ns;
    const iters = Math.max(1, Math.round(k.iterations || DEFAULTS.iterations));
    const place = env.place || window.Place.current(), g = env.gravity, blowAt = k.blowSpeed > 0 ? k.blowSpeed : DEFAULTS.blowSpeed;
    const f = place.field, lim = f ? [f[3] - WALL_KEEP, f[0] + WALL_KEEP, f[5] - WALL_KEEP, f[2] + WALL_KEEP] : null;
    const pool = rd.pool || (rd.pool = []);
    rd.touch = 0;
    // the blocks each body could reach this frame, once a frame (a point
    // in none of them is in nothing: Place.pen only for those that are)
    const blocks = place.blocks;
    for (const B of rd.bodies) {
      const ids = B.near || (B.near = []), reach = B.r + Math.hypot(B.v[0], B.v[1], B.v[2]) * dt + 0.1;
      ids.length = 0;
      const x0 = B.x[0] - reach, x1 = B.x[0] + reach, z0 = B.x[2] - reach, z1 = B.x[2] + reach, y0 = B.x[1] - reach - g * dt * dt, y1 = B.x[1] + reach;
      const take = (id) => {
        const o = 7 * id;
        if (blocks[o + 4] / 1000 > y0 && blocks[o + 1] / 1000 < y1 && blocks[o + 3] / 1000 > x0 && blocks[o] / 1000 < x1 && blocks[o + 5] / 1000 > z0 && blocks[o + 2] / 1000 < z1) ids.push(id);
      };
      window.Place.nearGround(place, x0, z0, x1, z1, take, y0);
      window.Place.near(place, x0, z0, x1, z1, take, y0);
      B.walled = !!lim && (x0 < lim[0] || x1 > lim[1] || z0 < lim[2] || z1 > lim[3]);
    }
    for (let st = 0; st < ns; st++) {
      for (const B of rd.bodies) {
        B.px.set(B.x);
        B.pq.set(B.q);
        B.v[1] -= g * h;
        if (env.water) water(rd, B, env, h, g, k);
        B.x[0] += B.v[0] * h; B.x[1] += B.v[1] * h; B.x[2] += B.v[2] * h;
        const wl = Math.hypot(B.w[0], B.w[1], B.w[2]);
        if (wl > 1e-9) turnAxis(B.q, B.w[0] / wl, B.w[1] / wl, B.w[2] / wl, wl * h);
      }
      // the points under the place, once a substep
      let nc = 0;
      for (let bi = 0; bi < rd.bodies.length; bi++) {
        const B = rd.bodies[bi], pts = B.pts;
        // (clear of every block and inside the field's walls: none of its points is in)
        const ids = B.near;
        if (!ids.length && !B.walled) continue;
        for (let o = 0; o < pts.length; o += 3) {
          const r = rotTo(B.q, pts[o], pts[o + 1], pts[o + 2], S.r), p = S.d;
          p[0] = B.x[0] + r[0]; p[1] = B.x[1] + r[1]; p[2] = B.x[2] + r[2];
          let depth = window.Place.penAmong(place, p, ids, ids.length, PEN), nx = 0, ny = 0, nz = 0;
          if (depth > 0) { nx = PEN[0]; ny = PEN[1]; nz = PEN[2]; }
          if (lim) {
            for (let wi = 0; wi < 4; wi++) {
              const d = wi === 0 ? p[0] - lim[0] : wi === 1 ? lim[1] - p[0] : wi === 2 ? p[2] - lim[2] : lim[3] - p[2];
              if (d > depth) { depth = d; nx = WALLS[wi][0]; ny = 0; nz = WALLS[wi][1]; }
            }
          }
          if (!(depth > 0)) continue;
          const c = pool[nc] || (pool[nc] = { b: 0, i: 0, n: new Float64Array(3), s: new Float64Array(3), dn: 0 });
          nc++;
          c.b = bi; c.i = o; c.dn = 0;
          c.n[0] = nx; c.n[1] = ny; c.n[2] = nz;
          c.s[0] = p[0] + nx * depth; c.s[1] = p[1] + ny * depth; c.s[2] = p[2] + nz * depth;
          // how fast it met the place (the point's speed into it)
          const vx = B.v[0] + B.w[1] * r[2] - B.w[2] * r[1], vy = B.v[1] + B.w[2] * r[0] - B.w[0] * r[2], vz = B.v[2] + B.w[0] * r[1] - B.w[1] * r[0];
          const into = -(vx * nx + vy * ny + vz * nz);
          if (into > blowAt && (!out.blow || into > out.blow.speed)) out.blow = { speed: into, at: Array.from(c.s), bone: B.lead };
          // (the way it was pushed, as pieces.js numbers them: 0 up off a
          // top, 1..4 off a face looking −x, +x, −z, +z, 5 down; and where)
          const way = ny > 0.5 ? 0 : nx < -0.5 ? 1 : nx > 0.5 ? 2 : nz < -0.5 ? 3 : nz > 0.5 ? 4 : 5;
          rd.touch |= 1 << way;
          const t = rd.touchAt[way] || (rd.touchAt[way] = [0, 0, 0]);
          t[0] = c.s[0]; t[1] = c.s[1]; t[2] = c.s[2];
        }
      }
      if (nc) out.touched = true;
      nearRods(rd);
      const near = rd.self.near;
      for (let it = 0; it < iters; it++) {
        for (const j of rd.joints) pivot(rd, j);
        for (const j of rd.joints) limit(rd, j);
        for (let i = 0; i < near.length; i++) part(rd, near[i][0], near[i][1]);
        for (let ci = 0; ci < nc; ci++) contact(rd, pool[ci]);
      }
      for (const j of rd.joints) pivot(rd, j); // (the last word: joined)
      // velocities from the moves
      for (const B of rd.bodies) {
        for (let i = 0; i < 3; i++) B.v[i] = (B.x[i] - B.px[i]) / h;
        const dq = mulcTo(B.q, B.pq, S.t), sg = dq[3] < 0 ? -2 / h : 2 / h;
        B.w[0] = dq[0] * sg; B.w[1] = dq[1] * sg; B.w[2] = dq[2] * sg;
      }
      // touching: the sliding lost to friction, as much as the push allows,
      // and no speed left into the place
      for (let ci = 0; ci < nc; ci++) {
        const c = pool[ci];
        if (c.dn <= 0) continue;
        const B = rd.bodies[c.b], n = c.n, r = rotTo(B.q, B.pts[c.i], B.pts[c.i + 1], B.pts[c.i + 2], S.r);
        const vx = B.v[0] + B.w[1] * r[2] - B.w[2] * r[1], vy = B.v[1] + B.w[2] * r[0] - B.w[0] * r[2], vz = B.v[2] + B.w[0] * r[1] - B.w[1] * r[0];
        const vn = vx * n[0] + vy * n[1] + vz * n[2];
        if (vn < 0) {
          const l = -vn / weight(B, r, n[0], n[1], n[2]);
          velApply(B, r, n[0] * l, n[1] * l, n[2] * l);
        }
        const tx = vx - vn * n[0], ty = vy - vn * n[1], tz = vz - vn * n[2], tl = Math.hypot(tx, ty, tz);
        if (tl < 1e-9) continue;
        const ux = tx / tl, uy = ty / tl, uz = tz / tl, dv = Math.min(tl, (FRICTION * c.dn) / h), l = dv / weight(B, r, ux, uy, uz);
        velApply(B, r, -ux * l, -uy * l, -uz * l);
      }
      // the joints lose their relative spin
      const kd = Math.min(1, (k.jointDamp >= 0 ? k.jointDamp : DEFAULTS.jointDamp) * h);
      if (kd > 0) {
        for (const j of rd.joints) {
          const C = rd.bodies[j.c], P = rd.bodies[j.p], wc = 1 / C.I, wp = 1 / P.I, sc = (kd * wc) / (wc + wp), sp = (kd * wp) / (wc + wp);
          for (let i = 0; i < 3; i++) {
            const dw = C.w[i] - P.w[i];
            C.w[i] -= dw * sc;
            P.w[i] += dw * sp;
          }
        }
      }
    }
    const c = centre(rd);
    if (out.touched && !rd.landed) { rd.landed = true; out.first = true; }
    // asleep once it has kept still for SLEEP_S: its speed and spin, each
    // body's by its weight in the whole (a finger's twitch does not count)
    let sv = 0, sw = 0, si = 0;
    for (const B of rd.bodies) { sv += B.m * Math.hypot(B.v[0], B.v[1], B.v[2]); sw += B.I * Math.hypot(B.w[0], B.w[1], B.w[2]); si += B.I; }
    const still = sv / rd.mass < SLEEP_SPEED && sw / si < SLEEP_SPIN;
    rd.still = still && out.touched ? rd.still + dt : 0;
    if (rd.still >= SLEEP_S - 1e-9) sleep(rd);
    rd.top = Math.max(rd.top, c[1]);
    return out;
  }
  function velApply(B, r, jx, jy, jz) {
    B.v[0] += jx / B.m; B.v[1] += jy / B.m; B.v[2] += jz / B.m;
    B.w[0] += (r[1] * jz - r[2] * jy) / B.I;
    B.w[1] += (r[2] * jx - r[0] * jz) / B.I;
    B.w[2] += (r[0] * jy - r[1] * jx) / B.I;
  }
  // a body in water: lifted by the water it puts aside, slowed toward the
  // current (its share under, by its mass centre's depth over its reach)
  function water(rd, B, env, h, g, k) {
    const w = env.water(B.x[0], B.x[2]);
    if (!w || !Number.isFinite(w.level)) return;
    const r = Math.max(0.05, B.r), under = Math.max(0, Math.min(1, (w.level - (B.x[1] - r)) / (2 * r)));
    if (!(under > 0)) return;
    const density = rd.density || WATER_KG_M3;
    B.v[1] += g * (WATER_KG_M3 / density) * under * h;
    const kd = Math.min(1, (k.waterDrag >= 0 ? k.waterDrag : DEFAULTS.waterDrag) * under * h), fl = w.flow || [0, 0];
    B.v[0] += (fl[0] - B.v[0]) * kd;
    B.v[1] -= B.v[1] * kd;
    B.v[2] += (fl[1] - B.v[2]) * kd;
    for (let i = 0; i < 3; i++) B.w[i] -= B.w[i] * kd;
    rd.wet = true;
  }

  // ---- pushes ----
  function nearest(rd, p) {
    let best = null, bd = Infinity;
    for (const B of rd.bodies) {
      const d = Math.hypot(B.x[0] - p[0], B.x[1] - p[1], B.x[2] - p[2]);
      if (d < bd) { bd = d; best = B; }
    }
    return best;
  }
  function impulse(rd, p, j) {
    const B = nearest(rd, p);
    if (!B) return;
    velApply(B, [p[0] - B.x[0], p[1] - B.x[1], p[2] - B.x[2]], j[0], j[1], j[2]);
    wake(rd);
  }
  function push(rd, foot, radius, height, vel, share) {
    let pushed = 0;
    const c = centre(rd);
    let reach = 0;
    for (const B of rd.bodies) reach = Math.max(reach, Math.hypot(B.x[0] - c[0], B.x[2] - c[2]) + B.r);
    if (Math.hypot(c[0] - foot[0], c[2] - foot[2]) > reach + radius) return 0;
    for (const B of rd.bodies) {
      let deepest = 0, dir = null;
      for (let o = 0; o < B.pts.length; o += 3) {
        const r = rotTo(B.q, B.pts[o], B.pts[o + 1], B.pts[o + 2], S.r), p = [B.x[0] + r[0], B.x[1] + r[1], B.x[2] + r[2]];
        if (p[1] < foot[1] - 0.05 || p[1] > foot[1] + height) continue;
        const dx = p[0] - foot[0], dz = p[2] - foot[2], d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        if (radius - d > deepest) { deepest = radius - d; dir = d > 1e-6 ? [dx / d, dz / d] : [vel[0], vel[2]].map((v) => v / (Math.hypot(vel[0], vel[2]) || 1)); }
      }
      if (!dir) continue;
      B.x[0] += dir[0] * deepest;
      B.x[2] += dir[1] * deepest;
      // and given a share of the walker's speed along the push
      const along = (vel[0] * dir[0] + vel[2] * dir[1]) * share, now = B.v[0] * dir[0] + B.v[2] * dir[1];
      if (along > now) { B.v[0] += dir[0] * (along - now); B.v[2] += dir[1] * (along - now); }
      pushed += B.m;
    }
    if (pushed > 0) wake(rd);
    return pushed;
  }

  // ---- reading it back ----
  // the world matrix (column-major) of rig bone b, null when it is not in it
  function boneMatrix(rd, b) {
    const n = rd.ofBone[b];
    if (n < 0) return null;
    const B = rd.bodies[n];
    let q = B.q, o = rot(B.q, B.c0);
    o = [B.x[0] - o[0], B.x[1] - o[1], B.x[2] - o[2]];
    const wd = b === B.lead ? null : B.weld.get(b);
    if (wd) {
      const t = rot(q, wd.t);
      o = [o[0] + t[0], o[1] + t[1], o[2] + t[2]];
      q = qmul(q, wd.q);
    }
    const R = mat3(q);
    return [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, o[0], o[1], o[2], 1];
  }
  // each joint's angles read back, clamped, as pose ints into `ints`
  // (42 ints; the joints not in it keep theirs)
  function jointInts(rd, ints) {
    const rig = rd.rig;
    let { at, order } = window.Pieces.jointsOf(rig);
    const first = {};
    for (const [key, cnt] of order) { first[key] = at; at += cnt; }
    for (const j of rd.joints) {
      if (!j.key || first[j.key] === undefined) continue;
      const C = rd.bodies[j.c], P = rd.bodies[j.p];
      const rel = qmul(qconj(qmul(P.q, j.W)), C.q), a = anglesOf(j.dofs, rel);
      a.forEach((x, n) => { ints[first[j.key] + n] = Math.round(clampDof(j.dofs[n], x) * 100) || 0; });
    }
    return ints;
  }
  // A whole body's 42 pose ints: its root (by the hips bone: Ry(yaw + π)
  // Rx(pitch) Rz(roll), lift 0) and its joints.
  function pose(rd, ref) {
    const all = window.Pieces.intsOf(rd.rig), ints = ref && ref.length >= all ? ref.slice(0, all) : new Array(all).fill(0);
    if (rd.rig.plan) ints[7] = rd.rig.plan.kind;
    const M = boneMatrix(rd, rd.root), piv = rd.rig.parts[rd.rig.bones[rd.root].part].pivot;
    const q = quatOfM(M, 0), R = mat3(q);
    const e = euler(R, 1, 0, 2); // yaw + π, pitch, roll
    const p = rot(q, piv);
    ints[0] = Math.round((M[12] - p[0]) * 1000);
    ints[1] = Math.round((M[13] - p[1]) * 1000);
    ints[2] = Math.round((M[14] - p[2]) * 1000);
    ints[3] = Math.round(wrap(e[0] - Math.PI) * 1000);
    ints[4] = 0;
    ints[5] = Math.round(wrap(e[1]) * 1000);
    ints[6] = Math.round(wrap(e[2]) * 1000);
    return jointInts(rd, ints).map((v) => v || 0);
  }
  // A piece's `at` and frozen ints: its root bone's frame now over the
  // same bone's under the frozen pose (with the angles below it as read).
  function pieceAt(rd, frozen) {
    const ints = frozen.length >= 42 ? frozen.slice() : (() => { const f = frozen.slice(0, 5); f.push(0, 0, ...frozen.slice(5)); return f; })();
    jointInts(rd, ints);
    const P = window.Pieces.pose(rd.rig, ints), base = window.Rig.matrices(rd.rig, P.root, window.Rig.clamp(rd.rig, P.angles));
    const M = boneMatrix(rd, rd.root), o = 16 * rd.root;
    const qf = quatOfM(base, o), qn = quatOfM(M, 0), q = qnorm(qmul(qn, qconj(qf)));
    const tf = rot(q, [base[o + 12], base[o + 13], base[o + 14]]);
    return { at: [M[12] - tf[0], M[13] - tf[1], M[14] - tf[2], ...q], frozen: ints };
  }

  // Every body set to where `bones` (16 per rig bone: the pose drawn) puts
  // it, keeping its velocity (asleep: the pose it was read back as).
  function snap(rd, bones) {
    for (const B of rd.bodies) {
      const o = 16 * B.lead;
      B.q.set(quatOfM(bones, o));
      const c = rot(B.q, B.c0);
      B.x[0] = bones[o + 12] + c[0]; B.x[1] = bones[o + 13] + c[1]; B.x[2] = bones[o + 14] + c[2];
    }
  }
  // The lowest contact point's depth in the place (m, 0 when none is in):
  // a ragdoll put to sleep is lifted by it.
  function sunk(rd, place) {
    let most = 0;
    for (const B of rd.bodies) for (let o = 0; o < B.pts.length; o += 3) {
      const r = rotTo(B.q, B.pts[o], B.pts[o + 1], B.pts[o + 2], S.r), e = window.Place.pen(place, [B.x[0] + r[0], B.x[1] + r[1], B.x[2] + r[2]]);
      if (e && e.normal[1] > 0.5) most = Math.max(most, e.depth);
    }
    return most;
  }
  function lift(rd, dy) {
    for (const B of rd.bodies) B.x[1] += dy;
  }
  // The lowest contact point's height (m).
  function lowest(rd) {
    let lo = Infinity;
    for (const B of rd.bodies) for (let o = 0; o < B.pts.length; o += 3) lo = Math.min(lo, B.x[1] + rotTo(B.q, B.pts[o], B.pts[o + 1], B.pts[o + 2], S.r)[1]);
    return lo;
  }
  // The bone matrices to draw it with (16 per rig bone, into `out`): its
  // own bones where they are, any other as `base` has it (null: left as
  // `out` had it).
  function bones(rd, base, out) {
    const nb = rd.rig.bones.length;
    out = out || new Float32Array(16 * nb);
    for (let b = 0; b < nb; b++) {
      const m = boneMatrix(rd, b);
      if (m) out.set(m, 16 * b);
      else if (base) out.set(base.subarray(16 * b, 16 * b + 16), 16 * b);
    }
    return out;
  }

  return {
    DEFAULTS, knob, make, start, step, wake, sleep, mass, centre, impulse, push, pose, pieceAt, snap, sunk, lift, lowest, bones, boneMatrix,
    anglesOf, turnOf, euler, quatOfM,
  };
})();
