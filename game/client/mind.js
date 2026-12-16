// The clone's mind: from a narrow view of both bodies, where it walks, which
// way it faces and when and how it attacks. Pure: it reads `view` (never
// changes it), keeps its own small memory `m`, and asks `rng` for chance.
//
//   Mind.create() → m { nextAt: 0, order: null, tookAt, resting: false }
//   Mind.decide(m, view, knobs, now, rng) → { goal [x, z] | null, face yaw |
//     null, attack { kind "light"|"heavy", holdMs, height, hand } | null,
//     take itemId | null (with `takeHand` when set), crouch boolean,
//     resting boolean }
//
// Two hands (stage 3D-1): `self.armed` is "holds a weapon in either hand"
// (an item without a plate: a shield is not one, stage 3D-3; `self.empty`,
// { left, right }, the hands holding nothing, where a take may go)
// and `self.hand` its weapon hand (Bout.view's); an attack is that hand's
// (`attack.hand`), and a take names the empty hand it goes to
// (`takeHand`: the right if it grasps, else the left), as the server's
// named-hand take has it.
//   Mind.swung(m, recoveredAt, knobs, rng): a swing is over at `recoveredAt`
//     (ms); the next waits a pause drawn from the knobs.
//   Mind.rested(now, knobs, rng): a new mind that first waits such a pause.
//   Mind.chargeHold(def, holdMs) → how long an order holds its swing (ms)
//     for a charge of `holdMs` past the windup of `def`, the row the swing
//     will start from (a tired body's stretched windup, Wind.windup: R6);
//     0 for no charge.
//
// Its wind (stage 3C, call 13): the view's `self.wind` and `self.capacity`
// (Wind's). Fighting, it rests once its wind is under `knobs.cloneRest`
// (not while a swing runs or an order waits: that is finished first) and
// comes back at `knobs.cloneReady`, or its capacity less 50 when that is
// lower (and it rests only below where it comes back, so a body with
// almost no lungs neither rests for ever nor flickers). Resting, it walks
// back from the player to REST_OFF of its reach (never nearer than the
// stand-off it would use anyway, the downed head's clearance included),
// faces them, and neither attacks, crouches nor takes up a weapon. A foe
// dead or unconscious ends the rest at once. Passive, it never rests (R5). Nothing cleverer: this is the plain clone.
//
// Over a downed foe it goes by the middle of the body (`other.centre`),
// stands nearer and aims into the body (DOWN_STAND_OFF, DOWN_AIM, DOWN_TURN
// below), but never so near that its hull comes within Mortal.HEAD_MARGIN
// (+ HEAD_SLACK) of the downed head (`other.head`): main.js pushes a downed
// body back until its head clears the clone by that margin, and a goal
// inside it would push the body and follow it across the arena.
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
  // Over a downed foe (down, alive and awake) the clone goes by the middle
  // of its placed body (`centre`), not its feet: it stands off DOWN_STAND_OFF
  // of its usual stand-off from there (never nearer than the two radii),
  // aims DOWN_AIM of the way up its body (or at its chest, if lower), and
  // a slashing swing (the blade styles) faces DOWN_TURN (radians) toward
  // the swinging hand's side, so the slash's low end (which comes down on
  // the other side) falls on the body rather than beside it.
  const DOWN_STAND_OFF = 0.8, DOWN_AIM = 0.5, DOWN_TURN = 0.45;
  // resting, how far from the player it backs off, in reaches
  const REST_OFF = 1.8;
  // its capacity less this is "most of it back" when lower than cloneReady
  const READY_SLACK = 50;
  // metres beyond the head push's radius the downed stand-off keeps (the
  // clone walks to about its goal, not exactly onto it)
  const HEAD_SLACK = 0.1;
  // (decide, swung, chargeHold, headClearOff and aimAt are the shared
  // core's: crates/core/src/mind.rs, which keeps its own copies of the
  // figures above; decide is handed only what it reads)
  const C = () => window.Core;
  const create = () => ({ nextAt: 0, order: null, tookAt: null, resting: false });

  const selfOf = (me) => me && { alive: me.alive, awake: me.awake, pos: me.pos, style: me.style, hand: me.hand, yaw: me.yaw, reach: me.reach, radius: me.radius, wind: me.wind, capacity: me.capacity, swinging: me.swinging, grasp: me.grasp, armed: me.armed, empty: me.empty };
  const otherOf = (you) => you && { down: you.down, alive: you.alive, awake: you.awake, centre: you.centre, pos: you.pos, head: you.head, radius: you.radius, chest: you.chest, top: you.top };
  const knobsOf = (k) => k && { light: k.light, heavy: k.heavy, charged: k.charged, chargeMs: k.chargeMs, cloneReady: k.cloneReady, cloneRest: k.cloneRest };

  // mind_decide's arguments (slice 5r: also crossed with the clone's other layers)
  function args(m, view, knobs, now) {
    const v = view && { fighting: view.fighting, self: selfOf(view.self), other: otherOf(view.other), items: view.items };
    return [{ nextAt: m.nextAt, tookAt: m.tookAt, resting: m.resting }, v, knobsOf(knobs), now, window.Mortal ? window.Mortal.HEAD_MARGIN : NaN, window.Rack ? window.Rack.ITEM_REACH : NaN];
  }
  // its answer kept: the decision
  function took(m, [d, resting, tookAt]) {
    m.resting = resting;
    m.tookAt = tookAt;
    return d;
  }
  function decide(m, view, knobs, now, rng) {
    const [mm, v, k, t, hm, ir] = args(m, view, knobs, now);
    return took(m, C().mindDecide(mm, v, k, t, rng, hm, ir));
  }

  const chargeHold = (def, holdMs) => C().mindChargeHold(!!def, def ? def.windup_ms : NaN, holdMs);
  const headClearOff = (at, u, head, radius) => C().mindHeadClearOff(at[0], at[2], u[0], u[1], head[0], head[2], radius);
  const aimAt = (you) => C().mindAimAt(you);

  function swung(m, recoveredAt, knobs, rng) {
    m.nextAt = C().mindSwung(recoveredAt, knobs.pauseMin, knobs.pauseMax, rng);
    return m;
  }

  // A mind made at `now` (a load, R) that waits a pause first, as after a
  // swing, so it does not strike the moment it starts.
  const rested = (now, knobs, rng) => swung(create(), now, knobs, rng);

  return { create, decide, args, took, swung, rested, chargeHold, aimAt, REST_OFF, headClearOff, HEAD_SLACK, STAND_OFF, ATTACK_SLACK, FACING, DOWN_STAND_OFF, DOWN_AIM, DOWN_TURN };
})();
