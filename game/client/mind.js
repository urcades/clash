// The clone's mind: from a narrow view of both bodies, where it walks, which
// way it faces and when and how it attacks. Pure: it reads `view` (never
// changes it), keeps its own small memory `m`, and asks `rng` for chance.
//
//   Mind.create() → m { nextAt: 0, order: null, tookAt }
//   Mind.decide(m, view, knobs, now, rng) → { goal [x, z] | null, face yaw |
//     null, attack { kind "light"|"heavy", holdMs, height } | null, take
//     itemId | null, crouch boolean }
//   Mind.swung(m, recoveredAt, knobs, rng): a swing is over at `recoveredAt`
//     (ms); the next waits a pause drawn from the knobs.
//   Mind.rested(now, knobs, rng): a new mind that first waits such a pause.
//
// Yaw is Clone.step's: the yaw toward a body is atan2(self.x − other.x,
// self.z − other.z). A fighting clone stands off at 0.85 of its reach (never
// nearer than the two radii), faces the other, and attacks when
// it is not swinging, its pause is over, the other is within reach (or 0.05 m past the stand-off, for a short reach) and in
// front (within 20°). Unarmed with a weapon on the floor in reach of a
// hand, it takes that instead. Nothing happens when not fighting, or when it
// is dead or unconscious. It asks for a crouch (`crouch`: Crouch) for one
// purpose only: fighting, the other alive, awake and down, a hand of its
// own that grasps, the other within its attack distance, and it striking
// or about to (its swing runs or its pause is over: between its blows it
// stands); never against a standing player.
window.Mind = (() => {
  const STAND_OFF = 0.85, ATTACK_SLACK = 0.05, FACING = (20 * Math.PI) / 180;
  const NOTHING = () => ({ goal: null, face: null, attack: null, take: null, crouch: false });
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

  const create = () => ({ nextAt: 0, order: null, tookAt: null });

  // what to do with a chance `u` in [0, 1): { kind, holdMs }
  function choose(knobs, rng) {
    const l = Math.max(0, knobs.light || 0), h = Math.max(0, knobs.heavy || 0), c = Math.max(0, knobs.charged || 0);
    const total = l + h + c;
    if (!(total > 0)) return { kind: "light", holdMs: 0 };
    const u = rng() * total;
    if (u < l) return { kind: "light", holdMs: 0 };
    if (u < l + h) return { kind: "heavy", holdMs: 0 };
    const kind = rng() < 0.5 ? "light" : "heavy";
    return { kind, holdMs: (knobs.chargeMs || 0) * (0.4 + 0.6 * rng()) };
  }

  function decide(m, view, knobs, now, rng) {
    const me = view && view.self, you = view && view.other;
    if (!view || !view.fighting || !me || !you || !me.alive || !me.awake) return NOTHING();
    const dx = me.pos[0] - you.pos[0], dz = me.pos[2] - you.pos[2], dist = Math.hypot(dx, dz);
    const face = dist > 1e-9 ? Math.atan2(dx, dz) : me.yaw;
    const off = Math.max(STAND_OFF * me.reach, me.radius + you.radius);
    const ux = dist > 1e-9 ? dx / dist : Math.sin(me.yaw), uz = dist > 1e-9 ? dz / dist : Math.cos(me.yaw);
    const goal = [you.pos[0] + ux * off, you.pos[2] + uz * off];
    const out = { goal, face, attack: null, take: null, crouch: false };
    if (!you.alive || !you.awake) return out;
    const within = dist <= Math.max(me.reach, off + ATTACK_SLACK);
    const grasping = !!(me.grasp && (me.grasp.left || me.grasp.right));
    if (!grasping) return out;
    // (striking or about to: its swing runs, or its pause is over; between
    // its blows it stands)
    out.crouch = !!you.down && within && (!!me.swinging || now >= m.nextAt);
    if (!me.armed && !me.swinging && m.tookAt !== now) {
      const reach = window.Rack.ITEM_REACH;
      let best = null, bd = Infinity;
      for (const it of view.items || []) {
        if (!it.weapon) continue;
        const d = Math.hypot(it.pos[0] - me.pos[0], it.pos[2] - me.pos[2]);
        if (d <= reach && d < bd) { best = it; bd = d; }
      }
      if (best) {
        m.tookAt = now;
        out.take = best.id;
        return out;
      }
    }
    if (me.swinging || now < m.nextAt || !within) return out;
    if (Math.abs(wrap(face - me.yaw)) > FACING) return out;
    const pick = choose(knobs, rng);
    out.attack = { kind: pick.kind, holdMs: pick.holdMs, height: (you.down ? you.top : you.chest) - me.pos[1] };
    return out;
  }

  function swung(m, recoveredAt, knobs, rng) {
    m.nextAt = recoveredAt + knobs.pauseMin + (knobs.pauseMax - knobs.pauseMin) * rng();
    return m;
  }

  // A mind made at `now` (a load, R) that waits a pause first, as after a
  // swing, so it does not strike the moment it starts.
  const rested = (now, knobs, rng) => swung(create(), now, knobs, rng);

  return { create, decide, swung, rested, STAND_OFF, ATTACK_SLACK, FACING };
})();
