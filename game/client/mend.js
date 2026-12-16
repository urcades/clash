// Blood, slice 2: the clone wraps its wounds. A layer over Gear, the last
// in its mind's stack (not mind.js). Pure but for its own small memory `m`.
//
//   Mend.create() → m;  Mend.reset(m)
//   Mend.decide(m, view, d, ctx, knobs, now) → { decision, line, say, wrapping }
//     ctx: { wounds (the clone's: [{ drain, artery, core }]), rolls (on its
//       belt), hands (that grasp), woozy (Stage.depth), wrapMs, struck (a
//       blow landed on it since the last frame), force (the ` menu's "wrap
//       now"), down (it cannot act: dead, unconscious), bandages (creatures
//       5: false for a kind that takes none: it never wraps) }
//     knobs: { wrapUl (µl/s: a wound draining past this is worth a roll),
//       range (m: it backs off till the player is this far), retryMs }
//
// With a roll, a hand, and a wound that is not the heart and drains past
// wrapUl (or opened an artery, or it is woozy with any open wound), it
// backs away from the player to `range`, then stands and wraps (`wrap 2`,
// then `wrap-done 2` once wrapMs has passed). A blow that lands on it ends
// the wrap (the server's too: `wrap-stop 2`), and it fights for retryMs
// before it tries again. The ` menu's "wrap now" makes it wrap where it
// stands, at once.
window.Mend = (() => {
  // m: it backs off no nearer the walls than this (1.5 m inside the
  // place's field: the old room's 10.5)
  const limit = () => (window.Place ? window.Place.current().half : 12) - 1.5;
  const STEP = 2; // m: each goal it backs off toward
  const AGAIN_MS = 400; // ms: after a wrap, before the next (the player's, Belt's AGAIN_MS)

  const create = () => ({ state: "idle", since: 0, retryAt: -Infinity, wraps: 0, interrupted: 0 });
  const reset = (m) => Object.assign(m, create(), { wraps: m.wraps, interrupted: m.interrupted });

  // Whether these wounds are worth a roll.
  function wants(ctx, knobs) {
    // (creatures 5: never, for a kind that takes no bandage, ctx.bandages false)
    if (!ctx || ctx.down || ctx.bandages === false || !(ctx.rolls > 0) || !(ctx.hands > 0)) return false;
    const open = (ctx.wounds || []).filter((w) => w.drain > 0 && !w.core && !w.plugged); // (the bow, slice 3: not one an arrow plugs)
    if (!open.length) return false;
    if (ctx.force) return true;
    return open.some((w) => w.artery || w.drain >= knobs.wrapUl) || (ctx.woozy > 0);
  }

  function decide(m, view, d, ctx, knobs, now) {
    const out = { decision: d, line: null, say: null, wrapping: m.state === "wrap" };
    const wrapping = m.state === "wrap";
    if (ctx && ctx.struck && m.state !== "idle") {
      m.state = "idle";
      m.retryAt = now + knobs.retryMs;
      m.interrupted++;
      return { ...out, line: wrapping ? "wrap-stop 2" : null, say: "a blow: the wrap waits", wrapping: false };
    }
    if (!wants(ctx, knobs) || (!ctx.force && now < m.retryAt)) {
      if (wrapping) { m.state = "idle"; return { ...out, line: "wrap-stop 2", wrapping: false }; }
      m.state = "idle";
      return out;
    }
    if (!view || !view.self || !view.other) return out;
    const M = [view.self.pos[0], view.self.pos[2]], P = [view.other.pos[0], view.other.pos[2]];
    const dx = M[0] - P[0], dz = M[1] - P[1], dist = Math.hypot(dx, dz);
    const still = { ...d, attack: null, dash: false, run: false, dashIn: false, crouch: false, goal: M.slice(), pace: null, intent: "mend", mode: "mend" };
    if (m.state === "wrap") {
      if (now - m.since >= ctx.wrapMs) {
        m.state = "idle";
        m.wraps++;
        // (deathmatch fix-ups: and not again for AGAIN_MS, as the player's
        // wrap, Belt.frame: its belt and wounds as the server leaves them
        // are not here yet, and a wrap started on the old ones is refused)
        m.retryAt = Math.max(m.retryAt, now + AGAIN_MS);
        return { decision: still, line: "wrap-done 2", say: "wrapped a wound", wrapping: false };
      }
      return { decision: still, line: null, say: "wrapping", wrapping: true };
    }
    if (!ctx.force && dist < knobs.range) {
      m.state = "back";
      const k = dist > 1e-6 ? STEP / dist : 0;
      const goal = [Math.max(-limit(), Math.min(limit(), M[0] + dx * k)), Math.max(-limit() - (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0), Math.min(limit() + (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0), M[1] + dz * k))];
      const face = Math.atan2(M[0] - P[0], M[1] - P[1]);
      return { decision: { ...d, attack: null, dash: false, dashIn: false, run: true, goal, face, pace: null, intent: "mend", mode: "mend" }, line: null, say: "backing off to wrap", wrapping: false };
    }
    m.state = "wrap";
    m.since = now;
    return { decision: still, line: "wrap 2", say: "wrapping", wrapping: true };
  }

  return { create, reset, decide, wants, get LIMIT() { return limit(); }, STEP };
})();
