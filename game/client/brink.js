// Solid bodies and pushes, slice 5: the minds push. The clone's (and the
// deathmatch bots', the same mind) sense of edges: where a body stands
// near a drop (a ledge with a fall past `dropM`, or spikes below), and
// its choices with it. It drives you toward a drop that is behind you
// (round to put it there, then in close, its blows the ones that push
// hard, pressing after a shove), and keeps its own back from one (off
// the line, and away after being shoved). One rule for both bodies: no
// special move, only where it walks and which of its blows it prefers.
// Pure but for its own small memory; the page and the duel simulator use
// it alike.
//
//   Brink.DEFAULTS; Brink.knobs(values) → k (the `clone.edge_*` knobs, in m,
//     ms and shares)
//   Brink.sense(b, H, p, dir, k) → the drop a body at feet p ([x, y, z])
//     meets going along `dir` ([x, z], unit) within k.lookM, or null: {
//     dist (m), fall (m), spikes, deadly (0..1) }. It follows the floor a
//     step at a time (STEP m), down small steps; a wall (a parapet) on the
//     way stops it: no drop that way. Cheap: some 16 ground looks.
//   Brink.around(b, H, p, k) → the nearest deadly drop round p (DIRS ways),
//     as sense's with `dir`, or null
//   Brink.create() → st;  Brink.reset(st)
//   Brink.decide(st, d, ctx, k, now) → { decision, pushy, press, kind, say }: the
//     decision (the feet's, as the other layers wrap it) with its goal
//     changed for the edge: "back" (its own back near a drop: off the
//     line), "press" (you shoved near a drop: in at once), "drive" (a
//     drop behind you: in, kept on the line), "round" (a drop near you, not behind
//     you: round to put it there); null: `d` as it is. `pushy` (0..1): how
//     much its next blow should be one that pushes (Blade.plan's
//     knobs.pushy; Gear's ctx.pushy: the shield's shove, two hands on the
//     spear); `press`: it stays in for the next blow (Feet's knobs.press).
//     ctx { b (the place), hazard (Hazard's H or null), me, you
//     ([x, y, z] feet), youDown, youAlive, radii (both bodies' radii, m),
//     stand (its striking distance, m), shovedMe, shovedYou (ms since the
//     last shove each took; Infinity: none), take (it is taking a thing) }
window.Brink = (() => {
  const STEP = 0.25; // m between the ground looks along a way
  const WALL_R = 0.12; // m: the hull a way is looked along with (a parapet stops it)
  const DIRS = 12; // ways looked round a body for its nearest drop
  const SENSE_MS = 200; // ms: the edges looked for again at most this often
  const BACK_HOLD_MS = 700; // ms it keeps stepping off the line once it starts
  const SIDE_M = 1.2; // m it steps off the line
  const ROOM_R = 0.3; // m: the hull a place to stand is tried with
  const PUSH_M = 1.5; // m: you this near the drop, its blows the ones that push
  const NEAR_PAD = 2; // m past its look it plays your edge from
  const MIN_DEADLY = 0.3; // a drop less deadly than this (by `want`) is not played
  const BEHIND = Math.cos((40 * Math.PI) / 180); // the drop "behind you" within 40° of its push
  const VIA = Math.cos((70 * Math.PI) / 180); // farther round than this, it goes by your side first
  const DEFAULTS = Object.freeze({ on: true, want: 1, dropM: 1.5, deadM: 6, lookM: 4, driveM: 3, backM: 1.5, pressMs: 1500 });
  // the knobs (thousandths, as every knob): clone.edge_pm (how much it
  // plays the edges, 0 off), clone.edge_drop_mm (a fall this deep is a
  // drop), clone.edge_dead_mm (a fall this deep counts as deadly as
  // spikes), clone.edge_look_mm (how far it looks for one),
  // clone.edge_drive_mm (you this near a drop, it plays it),
  // clone.edge_back_mm (its own back this near one, it steps off the
  // line), clone.edge_press_ms (how long after a shove it presses, or
  // steps away)
  function knobs(values) {
    const v = (key, d) => { const x = values && values[key] !== undefined && values[key] !== null ? Number(values[key]) : NaN; return Number.isFinite(x) ? x / 1000 : d; };
    const want = Math.max(0, Math.min(1, v("clone.edge_pm", 1000) / 1000));
    return {
      on: want > 0, want, dropM: v("clone.edge_drop_mm", 1500) / 1000, deadM: Math.max(0.1, v("clone.edge_dead_mm", 6000) / 1000),
      lookM: v("clone.edge_look_mm", 4000) / 1000, driveM: v("clone.edge_drive_mm", 3000) / 1000, backM: v("clone.edge_back_mm", 1500) / 1000,
      pressMs: v("clone.edge_press_ms", 1500),
    };
  }

  // (slice 5o: sense, around and decide are the shared core's:
  // crates/core/src/brink.rs, over the core's mirror of the place
  // (Core.place) and Hazard's zones; it keeps its own copies of the
  // figures above)
  const C = () => window.Core;
  const zonesOf = (H) => H && { zones: H.zones };
  const sense = (b, H, p, dir, k = DEFAULTS) => (b ? C().call("brink_fn", ["sense", C().place(b), zonesOf(H), p, dir, k], 4) : null);
  const around = (b, H, p, k = DEFAULTS) => C().call("brink_fn", ["around", C().place(b), zonesOf(H), p, null, k], 4);

  const create = () => ({ at: -Infinity, you: null, back: null, behind: null, backUntil: -Infinity, backGoal: null, kind: null, counts: { back: 0, press: 0, drive: 0, round: 0 } });
  const reset = (st) => Object.assign(st, create(), { counts: st.counts });

  // brink_decide's arguments, the decision at 1 (slice 5r)
  function args(st, d, ctx, k = DEFAULTS, now = 0) {
    const c = ctx && { me: ctx.me, you: ctx.you, youDown: ctx.youDown, youAlive: ctx.youAlive, radii: ctx.radii, stand: ctx.stand, shovedMe: ctx.shovedMe, shovedYou: ctx.shovedYou, take: ctx.take };
    return [st, d, c, ctx && ctx.b ? C().place(ctx.b) : null, ctx ? zonesOf(ctx.hazard) : null, k, now];
  }
  function took(st, [ns, out]) {
    Object.assign(st, ns);
    return out;
  }
  function decide(st, d, ctx, k = DEFAULTS, now = 0) {
    return took(st, C().call("brink_decide", args(st, d, ctx, k, now), 3));
  }

  return { DEFAULTS, knobs, sense, around, create, reset, decide, args, took, STEP, DIRS, SENSE_MS, BACK_HOLD_MS, SIDE_M, MIN_DEADLY };
})();
