// Procedural bone rig. Conventions: metres, y up. The anatomy frame has +x
// the body's left and +z its front. Yaw follows movement.js: yaw 0 faces
// world -z, the body's front maps to [-sin yaw, 0, -cos yaw] and a positive
// yaw turns left (the root is a rotation about +y of yaw + pi). Positive
// pitch looks up. `pos` is the body-frame origin, on the floor.
//
// Each part's world matrix is parent * translate(pivot) * local rotation, so
// a part's origin is its pivot and its children hang from it.
window.Rig = (() => {
  const { identity, multiply, translate, rotateX, rotateY, rotateZ } = window.Mat;
  const DEG = Math.PI / 180;
  const SWING = 35 * DEG, IDLE_OUT = 12 * DEG, TUCK = 20 * DEG, RAISE = 25 * DEG, LEAN = 25 * DEG;
  const STRIDE_PERIOD = 0.9, SWING_FULL_SPEED = 8;

  // `anatomy` is the server's list `{id, parent, pivot}` in millimetres. The
  // server names a part's parent by id (null for the root); an index is also
  // accepted.
  function build(anatomy) {
    const byId = new Map(anatomy.map((p, i) => [p.id, i]));
    const parentIndex = (p) => {
      if (p.parent === null || p.parent === undefined) return null;
      const ix = typeof p.parent === "number" ? p.parent : byId.get(p.parent);
      if (ix === undefined || !anatomy[ix]) throw new Error(`part ${p.id}: unknown parent ${JSON.stringify(p.parent)}`);
      return ix;
    };
    const parts = anatomy.map((p) => ({ id: p.id, parent: parentIndex(p), pivot: p.pivot.map((v) => v / 1000) }));
    const order = [], done = new Set();
    const visit = (i) => {
      if (done.has(i)) return;
      done.add(i);
      if (parts[i].parent !== null) visit(parts[i].parent);
      order.push(i);
    };
    parts.forEach((_, i) => visit(i));
    return { parts, order };
  }

  // Local rotation of one part for this state.
  function local(id, s) {
    const grounded = !s.air;
    const gait = Math.min(1, s.speed / SWING_FULL_SPEED) * SWING * Math.sin((s.stride * Math.PI) / STRIDE_PERIOD);
    const left = id.includes("left"), sign = left ? 1 : -1;
    const out = (s.air ? RAISE : IDLE_OUT) * sign; // arms hang down, so +z swings a left arm outward
    switch (id) {
      case "torso": return s.boost ? rotateX(LEAN) : identity();
      case "neck": case "head": return rotateX(-s.pitch / 2);
      case "upper-left-arm": case "upper-right-arm":
        return multiply(rotateZ(out), rotateX(grounded ? -sign * gait / 2 : 0));
      case "left-leg": case "right-leg":
        return rotateX(grounded ? sign * gait : -TUCK);
      default: return identity();
    }
  }

  function pose(rig, s) {
    const out = new Float32Array(16 * rig.parts.length);
    const world = [];
    const body = multiply(translate(s.pos[0], s.pos[1], s.pos[2]), rotateY(s.yaw + Math.PI));
    for (const i of rig.order) {
      const p = rig.parts[i];
      const parent = p.parent === null ? body : world[p.parent];
      const m = multiply(multiply(parent, translate(p.pivot[0], p.pivot[1], p.pivot[2])), local(p.id, s));
      world[i] = m;
      out.set(m, 16 * i);
    }
    return out;
  }

  return { build, pose };
})();
