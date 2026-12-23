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
  // the same motion on both. `blend` is how far (mm) either side of the
  // joint the voxels turn half-way with it (Voxels.exposed; 0: a hard cut).
  const TYPES = {
    waist: { blend: 60, dofs: [["twist", "y", 1, -35, 35], ["bend", "x", 1, -15, 30], ["side", "z", 1, -15, 15]] },
    neck: { blend: 20, dofs: [["yaw", "y", 1, -25, 25], ["pitch", "x", -1, -15, 20], ["roll", "z", 1, -10, 10]] },
    head: { blend: 20, dofs: [["yaw", "y", 1, -45, 45], ["pitch", "x", -1, -30, 30], ["roll", "z", 1, -10, 10]] },
    // flexion raises forward, abduction moves away from the body (negative,
    // toward and across the midline: 30° of adduction, which with the arm
    // raised forward brings it across the chest); flexion is applied about
    // the body's x axis after abduction
    shoulder: { blend: 0, dofs: [["flex", "x", -1, -60, 170], ["abd", "z", "S", -30, 150], ["twist", "y", "S", -60, 60]] },
    elbow: { blend: 40, dofs: [["bend", "x", -1, 0, 145]] }, // forearm swings forward
    wrist: { blend: 20, dofs: [["flex", "x", -1, -50, 50], ["dev", "z", "S", -20, 20]] },
    knuckles: { blend: 20, dofs: [["curl", "x", -1, 0, 90]] },
    hip: { blend: 20, dofs: [["flex", "x", -1, -20, 110], ["abd", "z", "S", -10, 45], ["twist", "y", "S", -30, 30]] },
    knee: { blend: 40, dofs: [["bend", "x", 1, 0, 140]] }, // shin swings back (-z)
    ankle: { blend: 20, dofs: [["pitch", "x", -1, -35, 25], ["roll", "z", "S", -10, 10]] }, // + lifts the toes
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

  // What skinning needs from the rig, in voxels of `voxelMm`: per bone,
  // its parent bone (-1 for the root) and the band of the joint that
  // joins them (`blend`); and the splits that give a shin the leg voxels below its knee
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

  // ---- Breaks: a fully broken limb segment hangs from where it broke ----
  //
  // Browser-only bones, appended after the rig's (indices rig.bones.length
  // .. + BREAK_BONES − 1, so bones 0..17 keep theirs): one per fully broken
  // segment (the server's `breaks`, level 2), at most BREAK_BONES (later
  // ones are not hinged; the limb is only limp). A break bone's frame is its
  // owner's (the part, or a leg's shin for segment 1) turned about the hinge
  // (the centre of row `y`, part-local) like the knee; the voxels of the
  // segment at rows y and beyond (away from the body: limbs run down −y)
  // follow it, and so does everything hanging from the owner (re-parented
  // under it: the hand and fingers below a broken forearm, the shin and
  // foot below a broken thigh). The turn is a damped pendulum (two angles:
  // a direction on the sphere) about the hinge, pulled by gravity and by the
  // hinge's own acceleration (the body's motion), settling with the far
  // part's long axis (−y of the owner) straight down in the world (or as
  // far down as the floor lets it: a limb broken near the floor lies on
  // it), eased in over BREAK_EASE when the break appears. None of this is in the pose sent
  // to the server, which hit-tests the limb unbroken (accepted).
  const BREAK_BONES = 8;
  const BREAK_EASE = 0.2; // s
  const HANG_G = 9.81, HANG_LEN = 0.3, HANG_DAMP = 0.5; // m/s², m (pendulum length), damping ratio
  const HANG_W0 = Math.sqrt(HANG_G / HANG_LEN);
  // A broken limb always shows its break: the far part bent this far
  // (radians) about the owner's x axis, on top of how it hangs.
  const KINK = (25 * Math.PI) / 180;
  const HANG_KICK = 3; // rad/s: how fast the far part starts to fall when the bone gives
  const HANG_STEP = 0.01, HANG_DT = 0.1, HANG_ACCEL = 40; // s (substep), s (longest frame), m/s² (hinge acceleration felt)

  // The fully broken segments of `body` in the server's `breaks` list ({
  // body, part, segment, level, y } each), as the hinges are made from.
  // (Fix-ups, call 5: a broken rib or skull, the torso's and the head's
  // rows, does not hang.)
  function breaksOf(list, body) {
    return (list || []).filter((b) => b.body === body && b.level === 2 && b.part !== 0 && b.part !== 2);
  }

  // A body's breaks as drawn: `list` (its fully broken segments) and
  // `hinges` (from `hinges`, made when its voxels are next placed); `stale`
  // when the list changed since.
  const breakage = () => ({ list: [], hinges: [], stale: false });
  function setBreaks(b, list, body) {
    b.list = breaksOf(list, body);
    b.stale = true;
  }
  // Nothing broken (a reset), at once.
  function clearBreaks(b) {
    b.list = [];
    b.hinges = [];
    b.stale = true;
  }

  // The bone a segment's rows belong to unbroken: the part for segment 0,
  // a leg's shin for segment 1; −1 when the part has no such segment.
  function ownerOf(rig, part, segment) {
    if (!(part >= 0 && part < rig.parts.length)) return -1;
    if (segment === 0) return part;
    if (segment === 1) return rig.bones.findIndex((b) => b.knee && b.part === part);
    return -1;
  }

  // The hinges of `breaks` (fully broken segments, as breaksOf gives) for a
  // body whose voxels are `voxels` (iterable of { part, x, y, z }: the
  // hinge is the centre of the voxels in row y), with `voxelMm`. `prev`
  // (the last hinges, or null) keeps the swing of a break that is still
  // there. In rig order (an owner before what hangs from it); bone indices
  // from rig.bones.length up in the order of `breaks`.
  function hinges(rig, breaks, voxels, voxelMm, prev) {
    const n = rig.bones.length, m = voxelMm / 1000, out = [];
    const kept = new Map((prev || []).map((h) => [h.key, h]));
    const want = [];
    for (const b of breaks) {
      if (want.length >= BREAK_BONES - 1) break; // (beasts, slice 4: the last is a jaw's, JAW)
      const owner = ownerOf(rig, b.part, b.segment);
      if (owner < 0 || !Number.isInteger(b.y) || want.some((w) => w.part === b.part && w.segment === b.segment)) continue;
      want.push({ part: b.part, segment: b.segment, y: b.y, owner, sx: 0, sz: 0, count: 0, dz: 0 });
    }
    if (!want.length) return out;
    const list = Array.from(voxels), origin = rest(rig);
    for (const v of list) {
      for (const w of want) {
        if (v.part !== w.part || v.y !== w.y) continue;
        w.sx += v.x; w.sz += v.z; w.count++;
        // the blow's way through the break row: its crushed voxels' dents
        const dent = v.state === 1 && v.mark >= 1 && v.mark <= 26 ? (v.mark <= 13 ? v.mark - 1 : v.mark) : -1;
        if (dent >= 0) w.dz += Math.floor(dent / 9) - 1;
      }
    }
    const at = new Map(rig.order.map((b, i) => [b, i]));
    want.forEach((w, k) => {
      // (a later blow that moves the row keeps the swing: no second fall)
      const key = `${w.part}:${w.segment}`, old = kept.get(key);
      const kids = [];
      for (let b = 0; b < n; b++) {
        for (let p = rig.bones[b].parent; p !== null; p = rig.bones[p].parent) if (p === w.owner) { kids.push(b); break; }
      }
      const h = [w.count ? (w.sx / w.count) * m : 0, w.y * m, w.count ? (w.sz / w.count) * m : 0];
      // how far what hangs reaches from the hinge (rest pose, to a voxel's
      // far corner): the floor stops it there
      const parts = new Set(kids.filter((b) => b < rig.parts.length));
      const hx = origin[3 * w.owner] + h[0], hy = origin[3 * w.owner + 1] + h[1], hz = origin[3 * w.owner + 2] + h[2];
      let reach = 0;
      for (const v of list) {
        if (!(parts.has(v.part) || (v.part === w.part && v.y <= w.y))) continue;
        const o = 3 * v.part;
        reach = Math.max(reach, Math.hypot(origin[o] + v.x * m - hx, origin[o + 1] + v.y * m - hy, origin[o + 2] + v.z * m - hz));
      }
      reach += (m * Math.sqrt(3)) / 2;
      // the kink folds the far part away from the striker: the way the
      // weapon was travelling (its dents, along the owner's z), forward when
      // that is not known (a turn of +KINK about x takes −y toward −z)
      const kink = (w.dz < 0 ? 1 : -1) * KINK;
      out.push({
        key, part: w.part, segment: w.segment, y: w.y, owner: w.owner, bone: n + k, h, reach, kink, kids: Int16Array.from(kids),
        swing: old ? old.swing : {
          fresh: true, age: 0, d: new Float64Array(3), w: new Float64Array(3), p: new Float64Array(3), v: new Float64Array(3),
          a: new Float64Array(3), R: new Float64Array(9), H: new Float64Array(3), axis: new Float64Array([1, 0, 0]),
        },
      });
    });
    out.sort((a, b) => at.get(a.owner) - at.get(b.owner));
    return out;
  }

  // `skin` (Rig.skin's) with the break bones of `hs` (from `hinges`): each
  // break bone takes its segment's rows at and beyond its row, a hard split
  // (no blending across the break), and the bones hanging from its owner
  // blend with it at their joints instead. Splits are given as disjoint
  // runs of rows: a split applies to its part's voxels with y < below and y
  // > above (when given). `skin` itself when nothing is broken.
  function breakSkin(rig, skin, hs) {
    if (!hs.length) return skin;
    const n = rig.bones.length;
    const parent = new Int16Array(n + BREAK_BONES), radius = new Float32Array(n + BREAK_BONES);
    parent.set(skin.parent);
    radius.set(skin.radius);
    for (let k = 0; k < BREAK_BONES; k++) parent[n + k] = -1;
    const broken = new Set(hs.map((h) => h.part));
    const splits = skin.splits.filter((sp) => !broken.has(sp.part));
    for (const h of hs) {
      parent[h.bone] = h.owner;
      radius[h.bone] = 0;
      for (let b = 0; b < n; b++) if (skin.parent[b] === h.owner) parent[b] = h.bone;
    }
    for (const part of broken) {
      const own = skin.splits.filter((sp) => sp.part === part), on = hs.filter((h) => h.part === part);
      const boneAt = (r) => {
        let b = part;
        for (const sp of own) if (r < sp.below && (sp.above === undefined || r > sp.above)) { b = sp.bone; break; }
        for (const h of on) if (r <= h.y && b === h.owner) b = h.bone;
        return b;
      };
      let lo = -128, cur = boneAt(-128);
      for (let r = -127; r <= 128; r++) {
        const b = r <= 127 ? boneAt(r) : -2;
        if (b === cur) continue;
        if (cur !== part) {
          const sp = { part, bone: cur, below: r - 0.5 };
          if (lo > -128) sp.above = lo - 0.5;
          splits.push(sp);
        }
        lo = r;
        cur = b;
      }
    }
    return { parent, radius, splits };
  }

  // ---- (beasts, slice 4) A jaw: the lower jaw on a bone of its own ----
  //
  // Browser-only, the last break bone (breaks take the others). `jawSkin`
  // gives it the voxels of `part` (the head) that `test` picks ({ x, y, z }
  // cells, part-local), a hard split; `jawRest` its rest origin (the
  // part's); `jawTurn` sets its matrix each frame: the part's turned by
  // `angle` (rad, + opens it) about the part's x axis through `hinge`
  // (part-local, m). None of it is in the pose sent to the server, which
  // hit-tests the head shut (accepted, as a broken limb's hang).
  const jawBone = (rig) => rig.bones.length + BREAK_BONES - 1;
  function jawSkin(rig, skin, part, test) {
    const n = rig.bones.length, jaw = jawBone(rig);
    const parent = new Int16Array(n + BREAK_BONES), radius = new Float32Array(n + BREAK_BONES);
    parent.set(skin.parent.subarray(0, Math.min(skin.parent.length, n + BREAK_BONES)));
    radius.set(skin.radius.subarray(0, Math.min(skin.radius.length, n + BREAK_BONES)));
    for (let k = skin.parent.length; k < n + BREAK_BONES; k++) parent[k] = -1;
    parent[jaw] = part;
    radius[jaw] = 0;
    return { parent, radius, splits: skin.splits.concat([{ part, bone: jaw, below: Infinity, where: test }]) };
  }
  function jawRest(rig, rest, part, out) {
    out = out || new Float32Array(3 * (rig.bones.length + BREAK_BONES));
    if (out !== rest) out.set(rest.subarray(0, Math.min(rest.length, out.length)));
    const jaw = jawBone(rig);
    for (let k = 0; k < 3; k++) out[3 * jaw + k] = rest[3 * part + k];
    return out;
  }
  function jawTurn(rig, bones, part, hinge, angle) {
    const o = 16 * part, j = 16 * jawBone(rig);
    const c = Math.cos(angle), sn = Math.sin(angle);
    // part-local: p' = H + Rx(angle) (p − H), Rx turning y toward z
    const [hx, hy, hz] = hinge;
    const ty = hy - (c * hy - sn * hz), tz = hz - (sn * hy + c * hz);
    const L = [1, 0, 0, 0, 0, c, sn, 0, 0, -sn, c, 0, 0, ty, tz, 1]; // column-major
    for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += bones[o + 4 * k + row] * L[4 * col + k];
      bones[j + 4 * col + row] = v;
    }
  }

  // Rest-pose origins (Rig.rest's `rest`) with the break bones': each its
  // owner's (Float32Array, 3 per bone, into `out` when given).
  function breakRest(rig, rest, hs, out) {
    out = out || new Float32Array(3 * (rig.bones.length + BREAK_BONES));
    out.set(rest);
    for (const h of hs) for (let k = 0; k < 3; k++) out[3 * h.bone + k] = rest[3 * h.owner + k];
    return out;
  }

  // Turns column-major 4×4 m[o..o+16) by the 3×3 R (row-major) about the
  // world point H, in place: m = T(H) R T(−H) m.
  function turnAbout(m, o, R, H) {
    for (let c = 0; c < 4; c++) {
      const j = o + 4 * c, t = c === 3;
      const x = m[j] - (t ? H[0] : 0), y = m[j + 1] - (t ? H[1] : 0), z = m[j + 2] - (t ? H[2] : 0);
      m[j] = R[0] * x + R[1] * y + R[2] * z + (t ? H[0] : 0);
      m[j + 1] = R[3] * x + R[4] * y + R[5] * z + (t ? H[1] : 0);
      m[j + 2] = R[6] * x + R[7] * y + R[8] * z + (t ? H[2] : 0);
    }
  }
  // The turn by `angle` about unit axis u, into R (row-major 3×3).
  function turnAbout3(u, angle, R) {
    const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c, [x, y, z] = u;
    R[0] = t * x * x + c; R[1] = t * x * y - s * z; R[2] = t * x * z + s * y;
    R[3] = t * x * y + s * z; R[4] = t * y * y + c; R[5] = t * y * z - s * x;
    R[6] = t * x * z - s * y; R[7] = t * y * z + s * x; R[8] = t * z * z + c;
  }
  // The shortest turn taking unit a to unit b, into R (row-major 3×3).
  // `axis` (optional, kept between calls) keeps it continuous: within about
  // 3° of half a turn, where the shortest turn's axis swings wildly, it
  // turns about the last axis instead.
  const tbU = new Float64Array(3);
  function turnBetween(a, b, R, axis) {
    const vx = a[1] * b[2] - a[2] * b[1], vy = a[2] * b[0] - a[0] * b[2], vz = a[0] * b[1] - a[1] * b[0];
    const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const sv = Math.hypot(vx, vy, vz);
    if (axis) {
      if (c < 0 && sv < 0.05) {
        // the last axis, made square to a: turn a toward b about it
        const ad = axis[0] * a[0] + axis[1] * a[1] + axis[2] * a[2];
        let ux = axis[0] - ad * a[0], uy = axis[1] - ad * a[1], uz = axis[2] - ad * a[2];
        const ul = Math.hypot(ux, uy, uz);
        if (ul > 1e-3) {
          ux /= ul; uy /= ul; uz /= ul;
          const cx = uy * a[2] - uz * a[1], cy = uz * a[0] - ux * a[2], cz = ux * a[1] - uy * a[0]; // u × a
          tbU[0] = ux; tbU[1] = uy; tbU[2] = uz;
          turnAbout3(tbU, Math.atan2(b[0] * cx + b[1] * cy + b[2] * cz, c), R);
          return;
        }
      } else if (sv > 1e-3) {
        axis[0] = vx / sv; axis[1] = vy / sv; axis[2] = vz / sv;
      }
    }
    if (c < -0.999999) {
      // half a turn, about an axis across a
      let ux = 0, uy = -a[2], uz = a[1];
      if (Math.hypot(uy, uz) < 1e-3) { ux = a[2]; uy = 0; uz = -a[0]; }
      const l = Math.hypot(ux, uy, uz);
      ux /= l; uy /= l; uz /= l;
      R[0] = 2 * ux * ux - 1; R[1] = 2 * ux * uy; R[2] = 2 * ux * uz;
      R[3] = 2 * uy * ux; R[4] = 2 * uy * uy - 1; R[5] = 2 * uy * uz;
      R[6] = 2 * uz * ux; R[7] = 2 * uz * uy; R[8] = 2 * uz * uz - 1;
      return;
    }
    const f = 1 / (1 + c);
    R[0] = 1 - (vy * vy + vz * vz) * f; R[1] = -vz + vx * vy * f; R[2] = vy + vx * vz * f;
    R[3] = vz + vx * vy * f; R[4] = 1 - (vx * vx + vz * vz) * f; R[5] = -vx + vy * vz * f;
    R[6] = -vy + vx * vz * f; R[7] = vx + vy * vz * f; R[8] = 1 - (vx * vx + vy * vy) * f;
  }

  // Keeps the far part's direction d (unit, in place) from taking its far
  // end (`reach` from the hinge at height y) below the floor (y = 0): it
  // then lies on the floor, turned no further down, and stops there (w, its
  // swing, is stopped); `side` is the way to lie when d points straight down.
  function onFloor(d, w, y, reach, side) {
    const lowest = reach > 0 ? Math.max(-1, Math.min(1, -y / reach)) : -1;
    if (d[1] >= lowest) return;
    let x = d[0], z = d[2], l = Math.hypot(x, z);
    if (l < 1e-6) { x = side[0]; z = side[2]; l = Math.hypot(x, z); }
    if (l < 1e-6) { x = 1; z = 0; l = 1; }
    const k = Math.sqrt(1 - lowest * lowest) / l;
    d[0] = x * k; d[1] = lowest; d[2] = z * k;
    w.fill(0);
  }

  const hangA = new Float64Array(3), hangB = new Float64Array(3), hangH = new Float64Array(3);
  // kinkM = R · (the turn by `angle` about x); farA = kinkM · a.
  function kinkAt(R, x, angle, a) {
    turnAbout3(x, angle, kinkR);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) kinkM[3 * i + j] = R[3 * i] * kinkR[j] + R[3 * i + 1] * kinkR[3 + j] + R[3 * i + 2] * kinkR[6 + j];
    for (let i = 0; i < 3; i++) farA[i] = kinkM[3 * i] * a[0] + kinkM[3 * i + 1] * a[1] + kinkM[3 * i + 2] * a[2];
  }

  // Hangs the hinges `hs` on `bones` (Rig.matrices' world matrices, room for
  // the break bones after the rig's), `dt` seconds on: each break bone's
  // matrix is written, and every bone hanging from its owner turned with
  // it, in place. Allocates nothing.
  const kinkR = new Float64Array(9), kinkM = new Float64Array(9), kinkX = new Float64Array(3), farA = new Float64Array(3);
  function hinge(rig, hs, bones, dt) {
    const stalled = dt > HANG_DT; // a long pause: the hinge's motion over it is not felt
    dt = dt > 0 ? Math.min(dt, HANG_DT) : 0;
    for (const h of hs) {
      const o = 16 * h.owner, s = h.swing, d = s.d, w = s.w;
      // the hinge in the world, and the far part's axis as the owner holds it
      const H = hangH, a0 = hangA;
      for (let r = 0; r < 3; r++) {
        H[r] = bones[o + r] * h.h[0] + bones[o + 4 + r] * h.h[1] + bones[o + 8 + r] * h.h[2] + bones[o + 12 + r];
        a0[r] = -bones[o + 4 + r];
      }
      const al = Math.hypot(a0[0], a0[1], a0[2]) || 1;
      a0[0] /= al; a0[1] /= al; a0[2] /= al;
      if (s.fresh) {
        s.fresh = false;
        s.age = 0;
        d.set(a0);
        w.fill(0);
        s.p.set(H);
        s.v.fill(0);
        s.a.fill(0);
        // the bone gives: the far part starts falling at once (the way down
        // across its axis; any way when it points straight up)
        let tx = -d[0] * -d[1], ty = -1 - d[1] * -d[1], tz = -d[2] * -d[1];
        const tl = Math.hypot(tx, ty, tz);
        if (tl < 1e-3) { tx = 1; ty = tz = 0; } else { tx /= tl; ty /= tl; tz /= tl; }
        if (d[1] > -0.999) { w[0] = HANG_KICK * tx; w[1] = HANG_KICK * ty; w[2] = HANG_KICK * tz; }
      } else if (dt > 0) {
        if (stalled) {
          s.p.set(H);
          s.v.fill(0);
        }
        // the hinge's acceleration (felt as a pull the other way), held to a limit
        let ax = 0, ay = 0, az = 0;
        for (let r = 0; r < 3; r++) {
          const v = (H[r] - s.p[r]) / dt;
          s.a[r] = (v - s.v[r]) / dt;
          s.v[r] = v;
          s.p[r] = H[r];
        }
        const amag = Math.hypot(s.a[0], s.a[1], s.a[2]);
        const k = amag > HANG_ACCEL ? HANG_ACCEL / amag : 1;
        ax = s.a[0] * k; ay = s.a[1] * k; az = s.a[2] * k;
        const steps = Math.ceil(dt / HANG_STEP), step = dt / steps;
        for (let i = 0; i < steps; i++) {
          const gx = -ax, gy = -HANG_G - ay, gz = -az;
          const gd = gx * d[0] + gy * d[1] + gz * d[2];
          for (let r = 0; r < 3; r++) {
            const g = (r === 0 ? gx : r === 1 ? gy : gz) - gd * d[r];
            w[r] += (g / HANG_LEN - 2 * HANG_DAMP * HANG_W0 * w[r]) * step;
          }
          const wd = w[0] * d[0] + w[1] * d[1] + w[2] * d[2];
          for (let r = 0; r < 3; r++) { w[r] -= wd * d[r]; d[r] += w[r] * step; }
          const l = Math.hypot(d[0], d[1], d[2]) || 1;
          d[0] /= l; d[1] /= l; d[2] /= l;
          onFloor(d, w, H[1], h.reach, a0);
        }
        s.age += dt;
      }
      // eased in from the axis as it was when it broke
      const u = Math.min(1, s.age / BREAK_EASE), e = u * u * (3 - 2 * u), b = hangB;
      for (let r = 0; r < 3; r++) b[r] = a0[r] * (1 - e) + d[r] * e;
      const bl = Math.hypot(b[0], b[1], b[2]);
      if (bl > 1e-9) { b[0] /= bl; b[1] /= bl; b[2] /= bl; } else b.set(d);
      turnBetween(a0, b, s.R, s.axis);
      // the kink, about the owner's own x axis (eased in with the rest),
      // taken back toward none as far as the floor needs
      const ox = Math.hypot(bones[o], bones[o + 1], bones[o + 2]) || 1;
      kinkX[0] = bones[o] / ox; kinkX[1] = bones[o + 1] / ox; kinkX[2] = bones[o + 2] / ox;
      const lowest = h.reach > 0 ? -H[1] / h.reach : -1;
      let kink = h.kink * e;
      for (let tries = 0; tries < 6; tries++) {
        kinkAt(s.R, kinkX, kink, a0);
        if (farA[1] >= lowest - 1e-9 || kink === 0) break;
        kink = tries === 4 ? 0 : kink / 2;
      }
      s.R.set(kinkM);
      s.H.set(H);
      const q = 16 * h.bone;
      bones.copyWithin(q, o, o + 16);
      turnAbout(bones, q, s.R, H);
      for (let i = 0; i < h.kids.length; i++) turnAbout(bones, 16 * h.kids[i], s.R, H);
    }
    return bones;
  }

  // A piece cut from a hanging limb leaves from where the limb was drawn:
  // `at` (a piece's transform, Pieces': metres x y z then a unit quaternion
  // x y z w, applied after its frozen, unbroken pose) turned, in place, by
  // the hinges of `hs` (as last hung) that carry more than half of its
  // `voxels` ({ part, y }). They are taken in rig order and each turns
  // what the ones before it turned, as `hinge` hangs them, so the whole is
  // the inner hinge's turn composed after the outer's (M_inner · M_outer).
  // Returns `at`.
  function carry(rig, hs, voxels, at) {
    const list = Array.from(voxels);
    if (!list.length) return at;
    for (const h of hs) {
      if (h.swing.fresh) continue;
      const parts = new Set(Array.from(h.kids).filter((b) => b < rig.parts.length));
      let n = 0;
      for (const v of list) if (parts.has(v.part) || (v.part === h.part && v.y <= h.y)) n++;
      if (2 * n <= list.length) continue;
      const R = h.swing.R, H = h.swing.H;
      const x = at[0] - H[0], y = at[1] - H[1], z = at[2] - H[2];
      at[0] = R[0] * x + R[1] * y + R[2] * z + H[0];
      at[1] = R[3] * x + R[4] * y + R[5] * z + H[1];
      at[2] = R[6] * x + R[7] * y + R[8] * z + H[2];
      const q = quatOf(R), [bx, by, bz, bw] = at.slice(3, 7);
      at[3] = q[3] * bx + q[0] * bw + q[1] * bz - q[2] * by;
      at[4] = q[3] * by + q[1] * bw + q[2] * bx - q[0] * bz;
      at[5] = q[3] * bz + q[2] * bw + q[0] * by - q[1] * bx;
      at[6] = q[3] * bw - q[0] * bx - q[1] * by - q[2] * bz;
      const l = Math.hypot(at[3], at[4], at[5], at[6]) || 1;
      for (let k = 3; k < 7; k++) at[k] /= l;
    }
    return at;
  }
  // A copy of hinges `hs` as hung now, for `carry` later (a strike's: its
  // pieces leave from where the limb hung when it was sent, whatever
  // rebuilds come between).
  function snapshot(hs) {
    return hs.map((h) => ({
      key: h.key, part: h.part, segment: h.segment, y: h.y, owner: h.owner, bone: h.bone, kids: Int16Array.from(h.kids),
      swing: { fresh: h.swing.fresh, R: Float64Array.from(h.swing.R), H: Float64Array.from(h.swing.H) },
    }));
  }
  // The unit quaternion [x, y, z, w] of the row-major 3×3 turn R.
  function quatOf(R) {
    const t = R[0] + R[4] + R[8];
    let q;
    if (t > 0) {
      const s = 2 * Math.sqrt(1 + t);
      q = [(R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s, s / 4];
    } else if (R[0] > R[4] && R[0] > R[8]) {
      const s = 2 * Math.sqrt(1 + R[0] - R[4] - R[8]);
      q = [s / 4, (R[1] + R[3]) / s, (R[2] + R[6]) / s, (R[7] - R[5]) / s];
    } else if (R[4] > R[8]) {
      const s = 2 * Math.sqrt(1 + R[4] - R[0] - R[8]);
      q = [(R[1] + R[3]) / s, s / 4, (R[5] + R[7]) / s, (R[2] - R[6]) / s];
    } else {
      const s = 2 * Math.sqrt(1 + R[8] - R[0] - R[4]);
      q = [(R[2] + R[6]) / s, (R[5] + R[7]) / s, s / 4, (R[3] - R[1]) / s];
    }
    return q;
  }

  return {
    build, zero, clamp, matrices, pose, rest, skin, carry, snapshot,
    BREAK_BONES, breaksOf, breakage, setBreaks, clearBreaks, hinges, breakSkin, breakRest, hinge, jawBone, jawSkin, jawRest, jawTurn,
  };
})();
