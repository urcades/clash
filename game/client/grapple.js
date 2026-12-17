// Grappling (slice 1): taking hold of another body with an empty hand.
//
// The server keeps the holds (the `grabs` frame: only those that stand);
// this module keeps the last frame, picks what a grab takes hold of, holds
// a held body near its holder (the holder drags it), and says where a
// holding hand reaches to. Pure where it can be: main.js gives it the
// bodies and positions.
//
// Controls (Ed's pick, 2026-12-17): E + a hand's button, that hand empty,
// with a body's part in reach under the aim: take hold of it. E + that
// button again: let go. Held, a dash or a jump pulls against the hold
// (the server rolls it by muscle: grapple.rs).
window.Grapple = (() => {
  // The parts by index (anatomy.rs PARTS), as the HUD names them.
  const PART_NAMES = [
    "head", "neck", "torso", "hips", "left upper arm", "left forearm", "left hand", "left fingers",
    "right upper arm", "right forearm", "right hand", "right fingers", "left leg", "left foot", "right leg", "right foot",
  ];
  const LEFT_HAND = 6, RIGHT_HAND = 10;
  // How far a grab reaches: a part's middle at most this far from the
  // grabbing body's chest (m), and at most this far off the aim (radians).
  const REACH_M = 1.05, AIM_RAD = 0.42;
  // A held body is kept within this of its holder (feet to feet, m), and
  // eased back toward it at most this fast (m/s).
  const LEASH_M = 0.85, DRAG_M_S = 6;
  // How fast a reaching arm eases on and off (1/s).
  const EASE = 10;

  const handPart = (hand) => (hand === "left" || hand === 0 ? LEFT_HAND : RIGHT_HAND);
  const handOf = (part) => (part === LEFT_HAND ? "left" : part === RIGHT_HAND ? "right" : null);

  function state() {
    return { grabs: [], at: 0, arms: new Map() };
  }
  function take(s, grabs, now) {
    s.grabs = Array.isArray(grabs) ? grabs : [];
    s.at = now;
  }
  // The hold `body`'s hand ("left" | "right") has, or null.
  function holding(s, body, hand) {
    const part = handPart(hand);
    return s.grabs.find((g) => g.holder === body && g.by === part) || null;
  }
  // Every hold on `body`.
  const holdsOn = (s, body) => s.grabs.filter((g) => g.target === body);
  // Every hold `body` has.
  const holdsBy = (s, body) => s.grabs.filter((g) => g.holder === body);

  // What a grab from `chest` (world, m) along `aim` (unit) takes hold of:
  // of `parts` (Overhead.parts: { body, part, centre }), those of another
  // body (`self` excluded, loose pieces too: part < 0) whose middle is
  // within REACH_M of the chest and within AIM_RAD of the aim, the one
  // nearest the aim's line. With `hover` (overhead: { body, part }), that
  // part if it is in reach. Null when none.
  function pick(parts, self, chest, aim, hover, ok = () => true) {
    let best = null, bestD = Infinity;
    for (const t of parts || []) {
      if (t.body === self || !(t.part >= 0) || !ok(t.body)) continue;
      const d = [t.centre[0] - chest[0], t.centre[1] - chest[1], t.centre[2] - chest[2]];
      const len = Math.hypot(d[0], d[1], d[2]);
      if (!(len <= REACH_M)) continue;
      if (hover) {
        if (t.body === hover.body && t.part === hover.part) return { body: t.body, part: t.part };
        continue;
      }
      const along = d[0] * aim[0] + d[1] * aim[1] + d[2] * aim[2];
      const off = Math.acos(Math.max(-1, Math.min(1, along / Math.max(1e-6, len))));
      if (len < 0.25 ? false : off > AIM_RAD) continue;
      const miss = Math.sqrt(Math.max(0, len * len - along * along));
      if (miss < bestD) { bestD = miss; best = { body: t.body, part: t.part }; }
    }
    return best;
  }

  // The leash: each body held that `drives(id)` says this page moves is
  // brought back within LEASH_M of its holder (level distance), at most
  // DRAG_M_S × dt this frame, where `fits(p)` allows. `posOf(id)` gives a
  // body's feet (world, m, live: moved in place), or null.
  function leash(s, posOf, drives, fits, dt) {
    for (const g of s.grabs) {
      if (!drives(g.target)) continue;
      const h = posOf(g.holder), p = posOf(g.target);
      if (!h || !p) continue;
      const dx = p[0] - h[0], dz = p[2] - h[2], d = Math.hypot(dx, dz);
      if (!(d > LEASH_M)) continue;
      const step = Math.min(d - LEASH_M, DRAG_M_S * Math.max(0, dt));
      const q = [p[0] - (dx / d) * step, p[1], p[2] - (dz / d) * step];
      if (!fits || fits(q)) { p[0] = q[0]; p[2] = q[2]; }
    }
  }

  // A world point `w` in the body frame of a root { pos, yaw } (Rig.matrices:
  // its root turned by yaw + π, lifted by `lift`).
  function toBody(w, root, lift = 0) {
    const c = Math.cos(root.yaw + Math.PI), s = Math.sin(root.yaw + Math.PI);
    const dx = w[0] - root.pos[0], dy = w[1] - root.pos[1] - lift, dz = w[2] - root.pos[2];
    return [c * dx - s * dz, dy, s * dx + c * dz];
  }

  // How far each holding arm of `body` is reached out (0..1), eased toward
  // whether it holds: { left, right } (kept in `s.arms`).
  function reachWeights(s, body, dt) {
    const w = s.arms.get(body) || { left: 0, right: 0 };
    const k = 1 - Math.exp(-EASE * Math.max(0, dt));
    for (const hand of ["left", "right"]) w[hand] += ((holding(s, body, hand) ? 1 : 0) - w[hand]) * k;
    s.arms.set(body, w);
    return w;
  }

  // Where part `part` is held (world, m) on a body posed by `bones`
  // (Rig.matrices; bone i is part i): halfway from its joint toward its
  // first child's (its own middle), or a little past the joint for a part
  // with none (the head up, a hand or foot down).
  function partPoint(rig, bones, part) {
    if (!rig || !bones || !(part >= 0 && part < rig.parts.length)) return null;
    const o = 16 * part;
    let v = null;
    for (let i = 0; i < rig.parts.length; i++) if (rig.parts[i].parent === part) { v = rig.parts[i].pivot.map((x) => x / 2); break; }
    if (!v) v = part === 0 ? [0, 0.1, 0] : [0, -0.06, 0];
    return [0, 1, 2].map((r) => bones[o + 12 + r] + bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
  }

  // What a light click does with a hold on `part` (`act` 1: squeezing).
  function moveWord(part, act) {
    if (part === 1) return act === 1 ? "click: ease" : "click: squeeze";
    if (part === 6 || part === 7 || part === 10 || part === 11) return "click: strip or wrench";
    if (part >= 4) return "click: wrench";
    return "click: nothing";
  }

  const name = (part) => PART_NAMES[part] || "body";

  return { state, take, partPoint, moveWord, holding, holdsOn, holdsBy, pick, leash, toBody, reachWeights, handPart, handOf, name, LEFT_HAND, RIGHT_HAND, REACH_M, LEASH_M, PART_NAMES };
})();
