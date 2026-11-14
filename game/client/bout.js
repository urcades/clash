// The bout's glue between a body's swing and the strike it sends: a
// fighter's record (what main.js keeps per attacker), the bodies it may
// hit, and the strike line it builds for a contact. Pure: nothing here
// sends, draws or keeps state; main.js owns the fighters and the socket.
window.Bout = (() => {
  // A fighter: body `id` fighting body `other`. Its swing state is what the
  // player's globals were (`swing`, `early`, `seq` the last swing's number,
  // `cut`); the rest the caller fills each frame: `rec` (its mortal
  // record), `pose`, `root` (Motion.root), `angles` and `bones` (this
  // frame's posed; null when not posed), `grasp` ({ left, right }: which
  // hands grasp, its caps), `crumpled`, `locked`, `velocity` and `position`
  // (world, m/s and m), and `paints` (its weapon takes blood stains).
  function fighter(id, other) {
    return {
      id, other, swing: null, early: null, seq: 0, cut: null,
      rec: null, pose: null, root: null, angles: null, bones: null,
      grasp: { left: true, right: true }, crumpled: false, locked: false,
      velocity: [0, 0, 0], position: [0, 0, 0], paints: false,
    };
  }

  // The placed bodies (`all`, entries with an `id`) fighter `f` may hit:
  // every body but its own, and the pieces whose kind (`kindOf(id)`) is 1;
  // other loose bodies cannot be struck.
  function placed(all, f, kindOf) {
    const loose = window.Pieces.FIRST_LOOSE;
    return all.filter((v) => (v.id < loose ? v.id !== f.id : kindOf(v.id) === 1));
  }

  // Fighter `f`'s horizontal speed toward `target` (world), m/s (never negative).
  function speedToward(f, target) {
    const p = f.position, v = f.velocity;
    const dx = target[0] - p[0], dz = target[2] - p[2], d = Math.hypot(dx, dz);
    return d > 0 ? Math.max(0, (v[0] * dx + v[2] * dz) / d) : 0;
  }

  // The strike fighter `f`'s swing sends for the contact at `u` of the
  // active stage (`first`: on the active stage's first frame), at `now`
  // with weapon row `weapon`. A punch's path carries on past the active
  // stage (Attack.carryThrough); a thrust or a punch whose head was already
  // inside a body on that first frame starts outside the skin
  // (Cut.fromSkin). Either adds samples, each the same share of time.
  // `env` = { rig, bodies (the placed bodies `f` may hit: `placed`),
  // target(body) (its strike target entry, or null: not struck), voxelMm,
  // thrustCos, pathSamples }. Returns { line, targets, samples, travel (the
  // blade's direction at the contact), at (where its blow sounds: the
  // weapon's head at the first sample), charge, blunt, uAt, uEnd (u where
  // the sent path starts and ends) }, or null when nothing it may strike is
  // in reach. Cut.request's throw is not caught. Sends and changes nothing.
  function strikeLine(f, env, now, weapon, u, first) {
    const { Attack, Cut, Weapons } = window;
    const swing = f.swing, rig = env.rig, voxelMm = env.voxelMm;
    const reach = Cut.reach(weapon, voxelMm, Attack.drivesIn(swing, weapon));
    const stroke = Attack.path(rig, f.root, f.angles, weapon, swing, u, env.pathSamples);
    let samples = Attack.carryThrough(stroke, weapon, Weapons.style(weapon) === "fists" ? Attack.endTravel(rig, f.root, f.angles, weapon, swing) : null);
    Cut.markThrust(samples, reach, env.thrustCos, voxelMm); // (a point thrusts only where it travels along its axis)
    const after = samples.length - stroke.length;
    let near = Cut.nearby(samples, env.bodies, reach);
    if (first && Attack.drivesIn(swing, weapon)) samples = Cut.fromSkin(samples, near.map((v) => v.rigid), reach);
    const before = samples.length - stroke.length - after;
    if (before) near = Cut.nearby(samples, env.bodies, reach);
    const targets = [];
    for (const v of near) {
      const t = env.target(v); // (as it is drawn now)
      if (t) targets.push(t);
    }
    if (!targets.length) return null;
    const mid = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
    const a = mid(samples[0]), b = mid(samples[1]);
    const travel = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    // where its blow sounds if it lands: the weapon's head (its last zone's
    // middle) at the first contact sample; as loud as its charge and head
    const hd = Cut.head(weapon, voxelMm), k = hd ? (hd.from + hd.to) / 2 : 1, s0 = samples[0];
    const at = [0, 1, 2].map((j) => s0.base[j] + (s0.tip[j] - s0.base[j]) * k);
    const charge = Attack.charge(swing, now);
    const blunt = !!hd && hd.contact === "blunt";
    // the stroke's samples run from the contact to the end of the active
    // stage (already shortened by the charge); added ones take as long each
    const per = (1 - u) / (stroke.length - 1);
    const uAt = u - before * per, uEnd = 1 + after * per;
    const spanMs = Math.max(1, (1 - u) * swing.active * (samples.length - 1) / (stroke.length - 1));
    // (the grip's attack: `heavy-2h`, `light-1h`, or the plain kind)
    const line = Cut.request(f.id, swing.weapon, swing.attack || swing.kind, swing.variant, speedToward(f, near[0].centre),
      Attack.charge(swing, now), spanMs, samples, targets);
    return { line, targets, samples, travel, at, charge, blunt, uAt, uEnd };
  }

  return { fighter, placed, speedToward, strikeLine };
})();
