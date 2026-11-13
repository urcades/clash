// Loose bodies the server cut free (pieces) or dropped (items), kept as one
// record per id: `{ id, kind, origin, bornMs, item, rested, live, at, vel,
// frozen }`. `at` is metres x y z then a unit quaternion x y z w; `vel` is
// m/s then rad/s; `frozen` is the source body's pose ints (see Net) from the
// moment of the cut. A piece's voxels keep the part indices and cells they
// had on the body, so it is drawn with the bones of its frozen pose, each
// moved by the piece's own transform. Pieces do not move yet.
//
// Convention: a point's world position on a piece is R(quat) · p_frozen + pos,
// where p_frozen is that point's WORLD position under the frozen pose. So `at`
// is a rigid transform of the world applied after the frozen pose, and the
// identity for a fresh piece.
window.Pieces = (() => {
  const create = () => ({ pieces: new Map() });

  // Makes `state` match `decoded` (Net's `pieces` map, raw integers); `now`
  // is the browser clock in ms (unused until pieces move). Returns the ids that were dropped.
  function sync(state, decoded, now) {
    const gone = [];
    for (const id of state.pieces.keys()) if (!decoded.has(id)) gone.push(id);
    for (const id of gone) state.pieces.delete(id);
    for (const [id, d] of decoded) {
      const q = d.at.slice(3, 7), len = Math.hypot(...q) || 1;
      const rec = state.pieces.get(id) || { id };
      Object.assign(rec, {
        kind: d.kind, origin: d.origin, bornMs: d.bornMs, item: d.item, rested: !!d.rested, live: true,
        at: [d.at[0] / 1000, d.at[1] / 1000, d.at[2] / 1000, q[0] / len, q[1] / len, q[2] / len, q[3] / len],
        vel: [d.vel[0] / 1000, d.vel[1] / 1000, d.vel[2] / 1000, d.vel[3] / 1000, d.vel[4] / 1000, d.vel[5] / 1000],
        frozen: d.frozen, bones: null,
      });
      state.pieces.set(id, rec);
    }
    return gone;
  }

  const FIRST_LOOSE = 1000; // ids below are the player, the clone and the like
  const GRACE_MS = 2000; // a piece's voxels may arrive before its `pieces` line

  // Ids of the voxel sets to free: loose-body ids (>= 1000) that are not in
  // `state` and whose set (`madeAt`, ms) is at least GRACE_MS old. `sets` is
  // a Map of id to set.
  function unlisted(state, sets, now) {
    const out = [];
    for (const [id, set] of sets) {
      if (id < FIRST_LOOSE || state.pieces.has(id)) continue;
      if (now - (set.madeAt || 0) >= GRACE_MS) out.push(id);
    }
    return out;
  }

  const list = (state) => Array.from(state.pieces.values());

  // The piece's rigid transform (translation times rotation, column-major)
  // into `out`.
  function transform(piece, out) {
    const [x, y, z, qx, qy, qz, qw] = piece.at;
    out = out || new Float32Array(16);
    out[0] = 1 - 2 * (qy * qy + qz * qz); out[1] = 2 * (qx * qy + qz * qw); out[2] = 2 * (qx * qz - qy * qw); out[3] = 0;
    out[4] = 2 * (qx * qy - qz * qw); out[5] = 1 - 2 * (qx * qx + qz * qz); out[6] = 2 * (qy * qz + qx * qw); out[7] = 0;
    out[8] = 2 * (qx * qz + qy * qw); out[9] = 2 * (qy * qz - qx * qw); out[10] = 1 - 2 * (qx * qx + qy * qy); out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  }

  // The body angle set (degrees, lift in metres) and root of a frozen pose:
  // pos mm x3, yaw mrad, lift mm, pitch mrad, roll mrad, then the joints'
  // centidegrees in Cut.JOINT_ORDER (42 ints). A pose shorter than that is
  // one from before root tilt: no pitch or roll, the angles from the sixth
  // int (40 ints).
  const TILTED = 7 + 35;
  function pose(rig, frozen) {
    const a = window.Rig.zero(rig);
    const tilted = frozen.length >= TILTED;
    const root = {
      pos: [frozen[0] / 1000, frozen[1] / 1000, frozen[2] / 1000], yaw: frozen[3] / 1000,
      pitch: tilted ? frozen[5] / 1000 : 0, roll: tilted ? frozen[6] / 1000 : 0,
    };
    a.lift = frozen[4] / 1000;
    let at = tilted ? 7 : 5;
    for (const [key, count] of window.Cut.JOINT_ORDER) {
      const v = a[key];
      for (let d = 0; d < count; d++, at++) if (v && d < v.length) v[d] = (frozen[at] || 0) / 100;
    }
    return { root, angles: a };
  }

  // Bone matrices (Float32Array of 16 per bone) for drawing `piece`: the
  // frozen pose's, each premultiplied by the piece's transform. A pose that
  // is too short to hold the root is the zero pose. The frozen pose's own
  // matrices are made once and kept until the next sync.
  function bones(rig, piece, out) {
    const n = rig.bones.length;
    if (!piece.bones || piece.bones.length !== 16 * n) {
      const f = piece.frozen && piece.frozen.length >= 5 ? piece.frozen : [0, 0, 0, 0, 0];
      const { root, angles } = pose(rig, f);
      piece.bones = window.Rig.matrices(rig, root, window.Rig.clamp(rig, angles));
    }
    out = out || new Float32Array(16 * n);
    const t = transform(piece), base = piece.bones;
    for (let i = 0; i < n; i++) out.set(window.Mat.multiply(t, base.subarray(16 * i, 16 * i + 16)), 16 * i);
    return out;
  }

  return { create, sync, unlisted, FIRST_LOOSE, list, transform, pose, bones };
})();
