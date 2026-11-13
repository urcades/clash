// Bone rig with limited joints. Conventions: metres, y up. The anatomy frame
// has +x the body's left and +z its front. Yaw follows movement.js: yaw 0
// faces world -z, the body's front maps to [-sin yaw, 0, -cos yaw] and a
// positive yaw turns left (the root is a rotation about +y of yaw + pi).
// The root may also tilt: it is T(pos + lift) * Ry(yaw + pi) * Rx(pitch) *
// Rz(roll), the pitch and roll (radians, 0 when absent) turning the body
// about its own x, then its own z (game/src/rig.rs does the same).
// Positive pitch looks up. `pos` is the body-frame origin, on the floor.
//
// Bones: one per anatomy part (same index), then one shin per leg (a virtual
// knee inside the single `leg` part). A bone's world matrix is
// parent * translate(pivot) * joint rotation, so a part's origin is its pivot
// and its children hang from it; a shin is leg * T(knee) * Rx(bend) * T(-knee),
// so at a straight knee it equals the leg, and the foot hangs from it.
//
// Joint angles are in degrees, as an "angle set": one Float64Array per joint
// key (the part id, or `<side>-knee`), in the joint's dof order, plus `lift`,
// a vertical root offset in metres. `zero(rig)` makes one.
window.Rig = (() => {
  const DEG = Math.PI / 180;
  // Knee height: the knee is not in the anatomy, so the client puts it on the
  // line from the leg's pivot (hip) to the foot's pivot (ankle), 52% of the
  // way down, with its height snapped to the nearest boundary between voxel
  // layers so it separates whole voxels.
  const KNEE_AT = 0.52;

  // Joint types: dofs as [name, rotation axis, sign, lower, upper limit
  // (degrees)], composed in this order (the first is outermost). `sign` -1
  // marks a dof whose positive direction is a negative right-handed turn;
  // "S" mirrors the right side (left +1, right -1) so a positive angle means
  // the same motion on both. `blend` is the soft-skinning radius in mm.
  const TYPES = {
    waist: { blend: 100, dofs: [["twist", "y", 1, -35, 35], ["bend", "x", 1, -15, 30], ["side", "z", 1, -15, 15]] },
    neck: { blend: 40, dofs: [["yaw", "y", 1, -25, 25], ["pitch", "x", -1, -15, 20], ["roll", "z", 1, -10, 10]] },
    head: { blend: 40, dofs: [["yaw", "y", 1, -45, 45], ["pitch", "x", -1, -30, 30], ["roll", "z", 1, -10, 10]] },
    // flexion raises forward, abduction moves away from the body (negative,
    // toward and across the midline: 30° of adduction, which with the arm
    // raised forward brings it across the chest); flexion is applied about
    // the body's x axis after abduction
    shoulder: { blend: 60, dofs: [["flex", "x", -1, -60, 170], ["abd", "z", "S", -30, 150], ["twist", "y", "S", -60, 60]] },
    elbow: { blend: 50, dofs: [["bend", "x", -1, 0, 145]] }, // forearm swings forward
    wrist: { blend: 30, dofs: [["flex", "x", -1, -50, 50], ["dev", "z", "S", -20, 20]] },
    knuckles: { blend: 20, dofs: [["curl", "x", -1, 0, 90]] },
    hip: { blend: 80, dofs: [["flex", "x", -1, -20, 110], ["abd", "z", "S", -10, 45], ["twist", "y", "S", -30, 30]] },
    knee: { blend: 60, dofs: [["bend", "x", 1, 0, 140]] }, // shin swings back (-z)
    ankle: { blend: 40, dofs: [["pitch", "x", -1, -35, 25], ["roll", "z", "S", -10, 10]] }, // + lifts the toes
  };
  // The joint joining each part to its rig parent, by part id.
  const JOINTS = {
    torso: "waist", neck: "neck", head: "head",
    "upper-left-arm": "shoulder", "lower-left-arm": "elbow", "left-hand": "wrist", "left-fingers": "knuckles",
    "upper-right-arm": "shoulder", "lower-right-arm": "elbow", "right-hand": "wrist", "right-fingers": "knuckles",
    "left-leg": "hip", "left-foot": "ankle", "right-leg": "hip", "right-foot": "ankle",
  };

  function joint(type, id) {
    const side = id.includes("right") ? -1 : 1;
    const t = TYPES[type];
    return {
      type, blend: t.blend,
      dofs: t.dofs.map(([name, axis, sign, lo, hi]) => ({ name, axis, sign: sign === "S" ? side : sign, lo, hi })),
    };
  }

  // `anatomy` is the server's list `{id, parent, pivot}` in millimetres. The
  // server names a part's parent by id (null for the root); an index is also
  // accepted. `voxelMm` (optional) snaps the knees to voxel layers.
  function build(anatomy, voxelMm) {
    const byId = new Map(anatomy.map((p, i) => [p.id, i]));
    const parentIndex = (p) => {
      if (p.parent === null || p.parent === undefined) return null;
      const ix = typeof p.parent === "number" ? p.parent : byId.get(p.parent);
      if (ix === undefined || !anatomy[ix]) throw new Error(`part ${p.id}: unknown parent ${JSON.stringify(p.parent)}`);
      return ix;
    };
    const parts = anatomy.map((p) => ({ id: p.id, parent: parentIndex(p), pivot: p.pivot.map((v) => v / 1000) }));
    const joints = {};
    const bones = parts.map((p, i) => {
      if (p.parent !== null && JOINTS[p.id]) joints[p.id] = joint(JOINTS[p.id], p.id);
      return { id: p.id, part: i, parent: p.parent, joint: joints[p.id] ? p.id : null };
    });
    for (const side of ["left", "right"]) {
      const leg = byId.get(`${side}-leg`), foot = byId.get(`${side}-foot`);
      if (leg === undefined || foot === undefined || parts[foot].parent !== leg) continue;
      const f = parts[foot].pivot;
      let y = KNEE_AT * f[1];
      if (voxelMm) {
        const cells = (y * 1000) / voxelMm;
        y = ((Math.round(cells - 0.5) + 0.5) * voxelMm) / 1000;
      }
      const key = `${side}-knee`;
      joints[key] = joint("knee", key);
      bones[foot].parent = bones.length;
      bones.push({ id: `${side}-shin`, part: leg, parent: leg, joint: key, knee: [KNEE_AT * f[0], y, KNEE_AT * f[2]] });
    }
    const order = [], done = new Set();
    const visit = (i) => {
      if (done.has(i)) return;
      done.add(i);
      if (bones[i].parent !== null) visit(bones[i].parent);
      order.push(i);
    };
    bones.forEach((_, i) => visit(i));
    return { parts, bones, joints, order, scratch: null };
  }

  // A fresh angle set, every joint straight.
  function zero(rig) {
    const a = { lift: 0 };
    for (const key in rig.joints) a[key] = new Float64Array(rig.joints[key].dofs.length);
    return a;
  }

  // Holds every dof of `a` to its limits, in place; returns `a`.
  function clamp(rig, a) {
    for (const key in rig.joints) {
      const v = a[key];
      if (!v) continue;
      const dofs = rig.joints[key].dofs;
      for (let k = 0; k < dofs.length; k++) {
        const x = v[k];
        v[k] = x < dofs[k].lo ? dofs[k].lo : x > dofs[k].hi ? dofs[k].hi : x === x ? x : 0;
      }
    }
    return a;
  }

  // In-place column operations on the 4x4 at m[o..o+16): m = m * T or m * R.
  function postTranslate(m, o, x, y, z) {
    for (let r = 0; r < 3; r++) m[o + 12 + r] += m[o + r] * x + m[o + 4 + r] * y + m[o + 8 + r] * z;
  }
  // Right-handed turn by `a` radians about axis i (0 x, 1 y, 2 z): mixes the
  // other two columns.
  const PAIRS = [[1, 2], [2, 0], [0, 1]];
  function postRotate(m, o, axis, a) {
    if (a === 0) return;
    const c = Math.cos(a), s = Math.sin(a), [u, v] = PAIRS[axis];
    for (let r = 0; r < 3; r++) {
      const mu = m[o + 4 * u + r], mv = m[o + 4 * v + r];
      m[o + 4 * u + r] = c * mu + s * mv;
      m[o + 4 * v + r] = c * mv - s * mu;
    }
  }
  const AXIS = { x: 0, y: 1, z: 2 };
  function rotateJoint(m, o, j, v) {
    for (let k = 0; k < j.dofs.length; k++) postRotate(m, o, AXIS[j.dofs[k].axis], j.dofs[k].sign * v[k] * DEG);
  }

  // World matrices of every bone (Float32Array(16 × bones), column-major, in
  // bone order) for `root` = { pos, yaw, pitch?, roll? } and the angle set
  // `a` (used as given: clamp it first). Allocates nothing when `out` is
  // passed.
  function matrices(rig, root, a, out) {
    out = out || new Float32Array(16 * rig.bones.length);
    for (const i of rig.order) {
      const b = rig.bones[i], o = 16 * i;
      if (b.parent === null) {
        out.fill(0, o, o + 16);
        const c = Math.cos(root.yaw + Math.PI), s = Math.sin(root.yaw + Math.PI);
        out[o] = c; out[o + 2] = -s; out[o + 5] = 1; out[o + 8] = s; out[o + 10] = c; out[o + 15] = 1;
        out[o + 12] = root.pos[0]; out[o + 13] = root.pos[1] + (a.lift || 0); out[o + 14] = root.pos[2];
        postRotate(out, o, 0, root.pitch || 0);
        postRotate(out, o, 2, root.roll || 0);
      } else {
        out.copyWithin(o, 16 * b.parent, 16 * b.parent + 16);
      }
      const v = b.joint && a[b.joint];
      if (b.knee) {
        const k = b.knee;
        postTranslate(out, o, k[0], k[1], k[2]);
        if (v) rotateJoint(out, o, rig.joints[b.joint], v);
        postTranslate(out, o, -k[0], -k[1], -k[2]);
      } else {
        const p = rig.parts[b.part].pivot;
        postTranslate(out, o, p[0], p[1], p[2]);
        if (v) rotateJoint(out, o, rig.joints[b.joint], v);
      }
    }
    return out;
  }

  // Angles for a pose state (see Motion.angles), clamped, as matrices.
  function pose(rig, s) {
    if (!rig.scratch) rig.scratch = zero(rig);
    const a = window.Motion.angles(rig, s, rig.scratch);
    return matrices(rig, s, clamp(rig, a));
  }

  // Rest-pose origin of every bone's frame in the body frame, metres
  // (Float32Array, 3 per bone): the sum of the pivots from the root; a shin's
  // frame is its leg's. The voxel shader moves a voxel into its second
  // bone's frame with these before blending.
  function rest(rig) {
    const out = new Float32Array(3 * rig.bones.length);
    for (const i of rig.order) {
      const b = rig.bones[i];
      for (let k = 0; k < 3; k++) {
        if (b.knee) out[3 * i + k] = out[3 * b.part + k];
        else out[3 * i + k] = (b.parent === null ? 0 : out[3 * b.parent + k]) + rig.parts[i].pivot[k];
      }
    }
    return out;
  }

  // What soft skinning needs from the rig, in voxels of `voxelMm`: per bone,
  // its parent bone (-1 for the root) and the blend radius of the joint that
  // joins them; and the splits that give a shin the leg voxels below its knee
  // plane (part-local y, in cells, on a layer boundary).
  function skin(rig, voxelMm) {
    const n = rig.bones.length;
    const parent = new Int16Array(n), radius = new Float32Array(n), splits = [];
    rig.bones.forEach((b, i) => {
      parent[i] = b.parent === null ? -1 : b.parent;
      radius[i] = b.joint ? rig.joints[b.joint].blend / voxelMm : 0;
      if (b.knee) splits.push({ part: b.part, bone: i, below: Math.round((b.knee[1] * 1000) / voxelMm * 2) / 2 });
    });
    return { parent, radius, splits };
  }

  return { build, zero, clamp, matrices, pose, rest, skin };
})();
