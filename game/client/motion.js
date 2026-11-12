// Procedural motion: joint angles (degrees, an angle set from Rig.zero) for
// a pose state { pos, yaw, pitch, speed, stride, air, boost }.
window.Motion = (() => {
  const SWING = 35, IDLE_OUT = 12, TUCK = 20, RAISE = 25, LEAN = 25;
  const STRIDE_PERIOD = 0.9, SWING_FULL_SPEED = 8;
  const RAD = 180 / Math.PI;

  function angles(rig, s, out) {
    const a = out || window.Rig.zero(rig);
    for (const key in rig.joints) a[key].fill(0);
    a.lift = 0;
    const grounded = !s.air;
    const gait = Math.min(1, s.speed / SWING_FULL_SPEED) * SWING * Math.sin((s.stride * Math.PI) / STRIDE_PERIOD);
    if (a.torso && s.boost) a.torso[1] = LEAN;
    if (a.neck) a.neck[1] = (s.pitch * RAD) / 2;
    if (a.head) a.head[1] = (s.pitch * RAD) / 2;
    for (const [side, sign] of [["left", 1], ["right", -1]]) {
      const arm = a[`upper-${side}-arm`], leg = a[`${side}-leg`];
      if (arm) { arm[0] = grounded ? (sign * gait) / 2 : 0; arm[1] = s.air ? RAISE : IDLE_OUT; }
      if (leg) leg[0] = grounded ? -sign * gait : TUCK;
    }
    return a;
  }

  return { angles };
})();
