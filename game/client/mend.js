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

  // (slice 5g: the decision is the core's, crates/core/src/mend.rs; it is
  // handed only what it reads)
  const viewOf = (v) => v && { self: v.self && { pos: v.self.pos }, other: v.other && { pos: v.other.pos } };
  const ctxOf = (c) => c && { down: c.down, bandages: c.bandages, rolls: c.rolls, hands: c.hands, wounds: c.wounds, force: c.force, woozy: c.woozy, struck: c.struck, wrapMs: c.wrapMs };
  const knobsOf = (k) => k && { wrapUl: k.wrapUl, range: k.range, retryMs: k.retryMs };
  // mend_decide's arguments, the decision at 2 (slice 5r)
  const args = (m, view, d, ctx, knobs, now) => [m, viewOf(view), d, ctxOf(ctx), knobsOf(knobs), now, limit(), window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0];
  // its answer kept: { decision, line, say, wrapping }
  function took(m, [m2, out]) {
    Object.assign(m, m2);
    return out;
  }
  function decide(m, view, d, ctx, knobs, now) {
    return took(m, window.Core.mendDecide(...args(m, view, d, ctx, knobs, now)));
  }

  return { create, reset, decide, args, took, wants, get LIMIT() { return limit(); }, STEP };
})();
