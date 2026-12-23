// The crouch: a body lowered on bent legs while it is asked for (the
// player holds C; the clone, to strike a downed player). It is a layer,
// not a posture: Motion.angles lowers a standing body's root by the drop
// (Motion.crouch, the legs solved again, the feet kept), and a body in an
// injury posture ignores it. Nothing about it is stored or sent. Pure
// functions over a small record.
//
//   Crouch.DEFAULTS = { drop (m), speed (m/s), ms }: the `crouch.*` knobs'
//     start values, standing until the server sends them
//   Crouch.knob(knobs, key, value) → whether `key` was a crouch knob (its
//     `value` as the tuning frame has it, put on `knobs`)
//   Crouch.create() → c { u (0 standing .. 1 down), drop (m) }
//   Crouch.wants({ held, ground, standing, locked, opened }) → boolean
//   Crouch.step(c, wants, frameMs, knobs) → c.drop (m)
//   Crouch.moveInput(sample, crouching, knobs) → the movement input
//   Crouch.cloneWants(decision, f, playerDown) → boolean
//   Crouch.aimHeight(height, drop) → the height a crouched attacker asks
//   Crouch.DASH_DROP: the `dash.drop_mm` knob's start value (m)
//   Crouch.dashDrop(elapsedMs, totalMs, depth) → the dash's drop (m)
//     `elapsedMs` into a dash of `totalMs`
//   Crouch.dashDepth(depth, travel) → the most a dash along `travel` drops
//   Crouch.dashFrame(was, { boost, alpha, tickMs, totalMs, depth, travel,
//     frameMs }) → the dash's drop this frame (m), from last frame's `was`
//   Crouch.lower(crouchDrop, dashDrop) → the drop the body is posed with
//   Crouch.BLOW_DROP: how low a body sinks into a blow of SINK (m)
//   Crouch.STOMP_DROP: how low it stays rising into a stomp (m)
//   Crouch.DOWN: the finishing blows' variants (Attack.variant, crouched);
//     Crouch.SINK those it sinks into
//   Crouch.blowWeight(swing, t) → how far into a finishing blow (0..1)
//   Crouch.blowDrop(swing, t) → the sink a running blow of SINK asks for
//   Crouch.posed(drop, swing, t) → the drop a body crouched `drop` is posed
//     with while `swing` runs
//   Crouch.dropFor(variant, drop) → the drop a blow of `variant` is thrown
//     from by a body crouched `drop`
//
// The dash (stage 3C) lowers the body through this same layer: its drop
// eases in over the dash's first quarter, holds, and eases out over its
// last, and the body is posed with the larger of it and the crouch's (they
// do not add). So it is in the drawn pose, the contact test and the pose a
// strike line carries, as the crouch is.
window.Crouch = (() => {
  // crouch.drop_mm 300 (the old low-aim dip's depth), crouch.speed_mm_s
  // 800 (walking pace capped), crouch.ms 150 (down and up)
  const DEFAULTS = Object.freeze({ drop: 0.3, speed: 0.8, ms: 150 });
  // How each knob's tuning value is read: `crouch.drop_mm` in mm (as
  // clash.give_mm), `crouch.speed_mm_s` in thousandths of a mm/s (as
  // clone.walk_mm_s), `crouch.ms` in thousandths of a ms (as
  // strike.hit_pause_ms, ruling R1).
  const KEYS = { "crouch.drop_mm": ["drop", 1000], "crouch.speed_mm_s": ["speed", 1e6], "crouch.ms": ["ms", 1000] };

  function knob(knobs, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key];
    const v = Number(value) / per;
    if (Number.isFinite(v)) knobs[name] = Math.max(0, v);
    return true;
  }

  const create = () => ({ u: 0, drop: 0 });

  // A crouch is asked for (`held`) and the body can take it: on the ground,
  // standing (not in an injury posture), not locked (dead or unconscious)
  // and not knocked open.
  const wants = ({ held, ground, standing, locked, opened }) => !!held && !!ground && !!standing && !locked && !opened;

  // The record moved on by `frameMs` toward down (`wants`) or up, over
  // `knobs.ms` either way (0: at once), eased (smoothstep) into the drop.
  function step(c, wants, frameMs, knobs) {
    const ms = Number(knobs && knobs.ms), dt = Math.max(0, Number(frameMs) || 0);
    const by = ms > 0 ? dt / ms : Infinity;
    const u = wants ? c.u + by : c.u - by;
    // (the frames' sum of the time rounds: within a millionth is there)
    c.u = u >= 1 - 1e-6 ? 1 : u <= 1e-6 ? 0 : u;
    const depth = Math.max(0, Number(knobs && knobs.drop) || 0);
    c.drop = c.u <= 0 ? 0 : c.u >= 1 ? depth : depth * c.u * c.u * (3 - 2 * c.u);
    return c.drop;
  }

  // Crouching, the body walks at most `knobs.speed` and cannot run, dash or
  // jump (Move.advance's `down`); otherwise the sample is its own.
  function moveInput(sample, crouching, knobs) {
    if (!crouching) return sample;
    return { ...sample, walk: true, jump: false, boost: null, down: true, cap: Math.max(0, Number(knobs && knobs.speed) || 0) };
  }

  // The clone crouches for one purpose: its mind asks it to (over a downed
  // player, within its attack distance), or the player is down and the
  // clone strikes or is about to (an order given, a swing running).
  const cloneWants = (decision, f, playerDown) => !!(decision && decision.crouch) || (!!playerDown && !!f && (!!f.order || !!f.swing));

  // A crouched body aims as a standing one `drop` lower: to strike `height`
  // above its feet it asks for `height + drop`.
  const aimHeight = (height, drop) => height + (Number(drop) || 0);

  // dash.drop_mm 350
  const DASH_DROP = 0.35;
  const smooth = (u) => u * u * (3 - 2 * u);
  // `elapsedMs` into a dash of `totalMs`: 0 at both ends, `depth` through the
  // middle half, eased (smoothstep) over the first and last quarter; 0
  // outside the dash
  function dashDrop(elapsedMs, totalMs, depth) {
    const t = Number(elapsedMs), T = Number(totalMs), d = Math.max(0, Number(depth) || 0);
    if (!(T > 0) || !(t >= 0 && t <= T)) return 0;
    const q = T / 4, u = t < q ? t / q : t > T - q ? (T - t) / q : 1;
    return d * smooth(Math.min(1, Math.max(0, u)));
  }
  // A dash along `travel` ([x, z], body frame: +x left, +z front) drops at
  // most `depth`, and sideways less: the leg away from the dash is swung out
  // (Motion's boost) and reaches the floor only to so low a root (measured
  // on the sculpted rig, every 20 ms of a dash, toes kept within 10 mm and
  // every joint in its limits: 0.40 m straight ahead or back, 0.26 m at the
  // worst sideways; 0.24 kept there, a margin), by the share of the travel
  // that is sideways
  const REACH_AHEAD = 0.4, REACH_SIDE = 0.24;
  function dashDepth(depth, travel) {
    const d = Math.max(0, Number(depth) || 0), x = travel ? Math.min(1, Math.abs(Number(travel[0]) || 0)) : 0;
    return Math.min(d, REACH_SIDE + (REACH_AHEAD - REACH_SIDE) * (1 - x));
  }
  // The dash's drop for this frame, from the last frame's (`was`, m): while
  // a dash runs (`boost`, Move's record), at the time the drawn place is (a
  // tick, `tickMs`, behind the last tick's end, `alpha` of the way), as deep
  // as the dash's way allows (`dashDepth` of the `depth` knob, m, and
  // `travel`); once none runs, a drop left over (a dash cut short: knocked
  // open) rises at the curve's own pace for that depth (all of it over a
  // quarter of `totalMs`), not at once.
  function dashFrame(was, { boost, alpha, tickMs, totalMs, depth, travel, frameMs }) {
    const T = Number(totalMs), d = dashDepth(depth, travel);
    if (boost) return dashDrop(Math.max(0, (Number(boost.elapsed) || 0) - (1 - (Number(alpha) || 0)) * (Number(tickMs) || 0)), T, d);
    const rate = d / Math.max(1, T / 4);
    return Math.max(0, (Number(was) || 0) - rate * Math.max(0, Number(frameMs) || 0));
  }
  // the drop a body is posed with: the larger of the crouch's and the dash's
  const lower = (crouchDrop, dashDropM) => Math.max(Number(crouchDrop) || 0, Number(dashDropM) || 0);

  // The finishing blow (a downward blow thrown crouched, Attack.variant).
  // The dagger's and spear's plunge, a shield's rim driven down, a blade's
  // slam and its low cuts (SINK): the body sinks into it below the crouch, to BLOW_DROP (the deepest a
  // standing body's legs lower it with the toes kept, measured on the
  // sculpted rig through Motion.crouch: 0.45 m keeps the toes within 2 mm,
  // 0.5 m does not). The fists' stomp: the body rises out of the crouch
  // onto its standing leg, to STOMP_DROP (a little bent, so the stomping
  // heel reaches the floor some 0.44 m ahead with that leg near straight).
  // Either eased in over the windup, held through any hold and the active
  // stage, eased out over the recovery. Not knobs: measured limits.
  const BLOW_DROP = 0.45, STOMP_DROP = 0.1;
  const SINK = Object.freeze(["crouch-plunge", "rim-down", "slam", "low-sweep", "low-backhand"]);
  const DOWN = Object.freeze([...SINK, "stomp"]);
  // how far into its blow a running finishing blow is (0..1, eased), 0 for
  // any other swing or none
  function blowWeight(swing, t) {
    if (!swing || !DOWN.includes(swing.variant)) return 0;
    const w = Math.max(1, Number(swing.windup) || 1), a = Math.max(1, Number(swing.active) || 1), r = Math.max(1, Number(swing.recover) || 1);
    let e = Math.max(0, (Number(t) || 0) - (Number(swing.t0) || 0));
    if (e < w) return smooth(e / w);
    e -= w;
    if (swing.held || e < (Number(swing.holdMs) || 0)) return 1;
    e -= Number(swing.holdMs) || 0;
    if (e < a) return 1;
    e -= a;
    return e < r ? 1 - smooth(e / r) : 0;
  }
  // the sink a running blow of SINK asks for (m; 0 for a stomp)
  const blowDrop = (swing, t) => (swing && SINK.includes(swing.variant) ? BLOW_DROP * blowWeight(swing, t) : 0);
  // the drop a body crouched (or ducked) `drop` is posed with while
  // `swing` runs: sunk into a blow of SINK (the larger), risen toward
  // STOMP_DROP for a stomp
  function posed(drop, swing, t) {
    const d = Number(drop) || 0;
    if (swing && swing.variant === "stomp") return d + (STOMP_DROP - d) * blowWeight(swing, t);
    return Math.max(d + heft(swing, t), blowDrop(swing, t));
  }
  // A heavy blow is thrown with the body's weight: past mid-strike the
  // knees give under it by HEFT (m), and straighten as it recovers. (After
  // the blow has met its target, so where it lands is where it was aimed.)
  const HEFT = 0.09;
  function heft(swing, t) {
    if (!swing || swing.kind !== "heavy" || swing.held || swing.style === "shield" || swing.style === "fists" || swing.variant === "ground" || !(swing.active > 0)) return 0;
    const e = (Number(t) || 0) - (Number(swing.t0) || 0) - (Number(swing.windup) || 0) - (Number(swing.holdMs) || 0);
    if (!(e > 0)) return 0;
    const u = e / swing.active, r = (e - swing.active) / Math.max(1, Number(swing.recover) || 1);
    return HEFT * (u < 1 ? smooth(Math.max(0, (u - 0.4) / 0.6)) : r < 1 ? 1 - smooth(r) : 0);
  }
  // the drop a blow of `variant` is thrown from by a body crouched `drop`
  const dropFor = (variant, drop) => (SINK.includes(variant) ? Math.max(BLOW_DROP, Number(drop) || 0) : variant === "stomp" ? STOMP_DROP : Number(drop) || 0);

  return { DEFAULTS, knob, create, wants, step, moveInput, cloneWants, aimHeight, DASH_DROP, dashDrop, dashDepth, dashFrame, lower, BLOW_DROP, STOMP_DROP, SINK, DOWN, blowWeight, blowDrop, posed, dropFor };
})();
