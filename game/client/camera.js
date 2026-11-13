// The first-person camera's own body: where the eye is when looking down,
// and which of the viewer's parts are drawn.
//
// Looking down, a head and shoulders lean forward over the feet: the eye
// moves forward along the heading and a little down, eased in with the
// pitch from none looking level (or up) to `down_forward` metres forward
// and `down_drop` down at DOWN_FULL below level, and held there beyond.
// The amounts are the `cam.down_forward` and `cam.down_drop` tuning values
// when the server sends them (metres; the defaults here until it does).
// Wearing the gloves, the fists' guard is just in front of the chin, and
// leaning the eye 0.25 m forward would put it inside them: the forward
// lean is then at most GUARD_FORWARD (the eye stays behind the gloves,
// looking down past them; with the torso not drawn that is enough).
//
// In first person the viewer's own head, neck, torso and hips are never
// drawn: they are behind or below the eye and only ever show as a slab
// filling the view looking down. The arms, hands, fingers, legs and feet
// are drawn, so the weapon arm is seen, and looking down the legs and feet
// on the floor. A body wearing the gloves (Weapons.glove: a boxing glove
// drawn on each hand) has its hands and fingers hidden in either view, so
// they do not poke through the gloves. Third person hides nothing else.
//
// Yaw is Move's (forward = [−sin yaw, 0, −cos yaw]); pitch radians, + up.
window.Camera = (() => {
  const DOWN_FULL = (60 * Math.PI) / 180;
  const DEFAULTS = { down_forward: 0.25, down_drop: 0.05 };
  const GUARD_FORWARD = 0.05;
  const SELF = ["head", "neck", "torso", "hips"];
  const HANDS = ["left-hand", "left-fingers", "right-hand", "right-fingers"];
  const smoothstep = (u) => u * u * (3 - 2 * u);
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const amount = (knobs, key) => (knobs && Number.isFinite(knobs[key]) ? knobs[key] : DEFAULTS[key]);

  // How far into the lean the eye is at `pitch`: 0 level or up, 1 from
  // DOWN_FULL down, eased between.
  const lean = (pitch) => smoothstep(clamp(-pitch / DOWN_FULL, 0, 1));

  // The eye's offset (world metres, [x, y, z]) from the standing eye at
  // `pitch`, facing `yaw`, with `knobs` ({ down_forward, down_drop });
  // `guard` true when the fists' guard is up (the gloves worn).
  function eyeOffset(pitch, yaw, knobs, guard = false) {
    const forward = amount(knobs, "down_forward"), k = lean(pitch), f = (guard ? Math.min(forward, GUARD_FORWARD) : forward) * k;
    return [-Math.sin(yaw) * f, -amount(knobs, "down_drop") * k, -Math.cos(yaw) * f];
  }

  // The first-person eye: `eye` (the standing eye, world) moved by
  // eyeOffset (`guard` as there), its x and z kept within ±`limit` (the arena's walls).
  function firstPersonEye(eye, pitch, yaw, knobs, limit = Infinity, guard = false) {
    const d = eyeOffset(pitch, yaw, knobs, guard);
    return [clamp(eye[0] + d[0], -limit, limit), eye[1] + d[1], clamp(eye[2] + d[2], -limit, limit)];
  }

  // The part indices (of `ids`, the parts' ids in rig order) a body is drawn
  // without: in first person (`firstPerson`) its head, neck, torso and hips;
  // wearing gloves (`gloves`) its hands and fingers.
  function hidden(ids, { firstPerson = false, gloves = false } = {}) {
    const out = new Set(), add = (list) => { for (const id of list) { const i = ids.indexOf(id); if (i >= 0) out.add(i); } };
    if (firstPerson) add(SELF);
    if (gloves) add(HANDS);
    return out;
  }

  return { DOWN_FULL, DEFAULTS, GUARD_FORWARD, eyeOffset, firstPersonEye, hidden, lean };
})();
