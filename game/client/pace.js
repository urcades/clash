// The clever clone's wind and dash (stage 3E-4, the seventh slice; design
// section 9): it paces itself instead of the plain mind's rest rule, reads
// the player's breath from their body, presses a gasping player, dashes
// (the clone's own test dash, paid as the player's) back out of a blow it
// cannot answer and in for a lunge, ducks under a level blow at its head
// when the game's own trial says the crouch clears it, and runs (paying
// wind) to close on a player turned away or at the rack, and to reach a
// weapon. Pure but for its own small memory `p`; chance from `rng`.
//
//   Pace.create() → p;  Pace.reset(p);  Pace.on(knobs)
//   Pace.knobs(knobs) → the knobs the feet and the plain mind are given:
//     with pace on, the plain mind's rest rule switched off (cloneRest 0:
//     it never rests; pacing replaces it); off, `knobs` itself
//   Pace.breathOf(breath) → "easy" | "hard" | "gasping": what a body's
//     drawn breath (Wind.breath's { depth, sag, gasp }) shows
//   Pace.figures(knobs, windKnobs) → { fresh, floor, ready, misjudge }
//   Pace.cost(attack, windKnobs, chargeMs, swing) → what a blow order costs:
//     Wind.swingCost of the swing it would be (`swing`: { style, variant,
//     windPm } of the weapon that would throw it, ctx.swing's; absent, a
//     plain cut at the knob cost), the slice-4 cost it pays
//   Pace.dashLength(scale, dash) / Pace.dashScale(gap, dash): `dash` the
//     burden's dash factor (Move.burden; 1 when absent), so a planned dash
//     is planned on the dash the body will make
//   Pace.decide(p, view, d, belief, ctx, knobs, now, rng) →
//     { decision, guard, say } (off: `d` itself and ctx.guard)
//     ctx: { guard (Ward's), ward (Ward's memory: its reading and plan),
//     wind (Wind's knobs: the costs, the fresh mark), gasping (its own),
//     ready (its mind's pause over), crouchDrop, crouchMs, chargeMs,
//     swing (optional: attack → { style, variant, windPm }, the swing an
//     order would be, for its real cost), burden (optional: Move.burden's
//     { dash, dashCost }, the dash it would make and what it costs) }
//
// Its wind (9): it knows its own (the view's `self.wind`), but judges it
// off by a figure drawn now and then (MISJUDGE at skill 0 / 5 / 10, mostly
// hopeful: a careless clone spends what it has not got and gasps). Its
// floor is the fresh mark + MARK_PAD − DEEP × boldness (600 / 500 / 350 at
// boldness 0 / 0.4 / 1): a blow that would take it under its floor is not
// thrown, unless at an opening worth it (the player knocked open, down or
// gasping); one that leaves it short of a light's cost over the floor sends
// it out to breathe: back BREATHE_OUT past its ring, facing the player,
// until its wind is READY_PAD over its floor.
// The player's breath (9, 4.1): the band their body shows (main.js's
// `look.breath`, from the breath as drawn, seen through its senses: a
// moment late); never the wind figure. Gasping, it presses: in to its
// striking distance, its floor down HARD_DEEP (hard breathing: half).
// The dash (9): out, straight back, from a blow it read too late to step
// out of, guard or parry, when the dash carries it out of reach before the
// blow lands; in, scaled to stop at its striking distance, at an opening
// that will close (knocked open, recovering, turned away), its pause over
// and the gap a walk would take longer than LUNGE_MIN; neither when its
// cost would make it gasp, nor two within DASH_GAP_MS without need (a dash
// out is a need). Under a head-level blow (read high, not a chop or
// cleave), when Bout.trial (the player's own swing and path) puts their
// blade within HIT of its standing head and clear of its crouched head and
// neck by more than HIT + DUCK_PAD, it crouches (the crouch, not a dash: the dash only
// goes along the floor) if the crouch is down before the blow lands.
// Running (9): to a weapon RUN_FAR off, to a player turned away or at the
// rack whose striking distance is RUN_FAR off, while its judged wind is
// RUN_SPARE over its floor; at clone.run_mm_s (main.js: slower tired, a
// walk gasping), paying wind.run_per_s as the player does.
window.Pace = (() => {
  const MARK_PAD = 100, DEEP = 250; // its floor: fresh + MARK_PAD − DEEP × boldness
  const READY_PAD = 200; // over its floor before it stops breathing
  const BREATHE_OUT = 1; // m past its ring it backs off to breathe
  const HARD_DEEP = 150; // its floor lower against a gasping player (half: breathing hard)
  const MISJUDGE = [150, 60, 15]; // wind it may be off about its own at skill 0, 5, 10
  const MISJUDGE_MS = 3000; // ms a misjudgement is kept
  const HOPE = 0.3; // of a misjudgement drawn on the careful side (the rest: hopeful)
  const DASH_GAP_MS = 1500; // ms between dashes without need
  const NEED_GAP_MS = 300; // ms between dashes at need (one runs 200)
  const DASH_LAG_MS = 40; // ms: a dash asked starts about a frame or two later
  const REACH_PAD = 0.3, OUT_PAD = 0.2; // m: a blow is a threat this far past reach + radii; a dash out clears it by this
  const LUNGE_MIN = 0.8; // m: a gap a walk closes quick enough needs no dash
  const LUNGE_MS = 900; // ms after a lunge it keeps closing to strike
  const LUNGE_BOLD = 0.2; // a clone this timid never lunges
  const DUCK_LAG_MS = 30; // ms more than the crouch's time the duck needs
  const LEVEL_KINDS = ["chop", "cleave", "slam"]; // these come down: no duck under them
  const HEAD = 0.92, NECK = 0.83, TALL = 1.8; // Blade.PARTS' head and neck, of a 1.8 m body
  const HIT = 0.12; // Blade.HIT: a blade this near a spot meets it
  const DUCK_PAD = 0.04; // m more than HIT the crouched head and neck must be clear by
  const RUN_FAR = 1.5; // m: a way this long is run
  const RUN_SPARE = 100; // wind over its floor it needs to run
  // the chase (clone fix 2): a player it sees moving at CHASE_SPEED of its
  // walk, or more than CHASE_AWAY of their speed straight away from it, is
  // run after while its goal is over CHASE_NEAR m off
  const CHASE_SPEED = 0.9, CHASE_AWAY = 0.5, CHASE_NEAR = 0.3;
  const RACK_NEAR = 2.5, RACK_SIDE = 0.6; // m off the rack's wall, and past its ends, a player is "at the rack"
  const wallZ = () => (window.Rack ? window.Rack.WALL_Z : -12); // (Rack's: the place's)
  const SLIDE_DT = 1 / 60;

  const create = () => ({ err: 0, errUntil: -Infinity, breathing: false, dashAt: -Infinity, lungeUntil: -Infinity, duckUntil: -Infinity, duckT0: null, say: "" });
  const reset = (p) => Object.assign(p, create());
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const lerp3 = (a, s) => (s <= 5 ? a[0] + (a[1] - a[0]) * s / 5 : a[1] + (a[2] - a[1]) * (s - 5) / 5);
  const on = (k) => !!k && Number(k.pace) > 0 && Number(k.mind) > 0 && Number.isFinite(Number(k.skill)) && Number.isFinite(Number(k.bold));
  const knobs = (k) => (on(k) ? { ...k, cloneRest: 0 } : k);
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[2] - to[2]);

  // What a body's drawn breath shows: bent over (a gasp's bend half in),
  // breathing hard (its shoulders sagged: under the fresh mark), or easy.
  function breathOf(b) {
    if (!b) return "easy";
    if (num(b.gasp, 0) >= 0.5) return "gasping";
    if (num(b.sag, 0) >= 0.1) return "hard";
    return "easy";
  }

  function figures(k, wk) {
    const W = window.Wind;
    const fresh = num(wk && wk.fresh, W ? W.DEFAULTS.fresh : 500);
    const bold = Math.min(1, Math.max(0, num(k && k.bold, 0.4))), skill = Math.min(10, Math.max(0, num(k && k.skill, 5)));
    const floor = fresh + MARK_PAD - DEEP * bold;
    return { fresh, floor, ready: floor + READY_PAD, misjudge: lerp3(MISJUDGE, skill), bold };
  }
  function cost(attack, wk, chargeMs, swing) {
    const W = window.Wind;
    if (!attack || !W) return 0;
    const kind = attack.kind === "heavy" ? "heavy" : "light";
    const charge = kind === "heavy" && chargeMs > 0 ? Math.min(1, num(attack.holdMs, 0) / chargeMs) : 0;
    return W.swingCost({ ...(swing || {}), kind, charge }, wk);
  }

  // m a dash at `scale` carries, its slide after included (Move's rule)
  function dashLength(scale, dash = 1) {
    const M = window.Move;
    const speed = M.dashSpeed(scale * (Number(dash) > 0 ? Number(dash) : 1)), run = speed * M.C.BOOST_MS / 1000;
    const c = { v: [M.dashExit(speed, 0), 0, 0] };
    let slid = 0;
    for (let i = 0; i < 300 && Math.hypot(c.v[0], c.v[2]) > 0.01; i++) {
      M.friction(c, SLIDE_DT);
      slid += Math.hypot(c.v[0], c.v[2]) * SLIDE_DT;
    }
    return run + slid;
  }
  // the scale whose dash and slide carry it `gap` m (null: farther than a full one)
  function dashScale(gap, dash = 1) {
    if (!(gap > 0) || gap > dashLength(1, dash)) return null;
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (dashLength(mid, dash) < gap) lo = mid; else hi = mid;
    }
    return lo;
  }

  // Whether the crouch takes it under a seen swing `s`: the player's blade
  // (`blade`, Bout.view's) swung at its aim meets its standing head and
  // passes clear of its crouched head and neck (Bout.trial).
  function ducksUnder(blade, s, dist, drop) {
    const B = window.Bout;
    if (!blade || !B || !B.trial || LEVEL_KINDS.includes(s.variant)) return false;
    const at = (f, down) => B.trial(blade, s.kind, s.variant, s.height, dist, 0, f * TALL - down);
    return at(HEAD, 0) <= HIT && at(HEAD, drop) > HIT + DUCK_PAD && at(NECK, drop) > HIT + DUCK_PAD;
  }

  function atRack(you) {
    const R = window.Rack;
    if (!R || !you || !you.pos || (R.shopMode && R.shopMode())) return false; // (weapons hung about the place: no rack's wall)
    const xs = R.places().filter((q) => !(R.isFire && R.isFire(q.place))).map((q) => q.pos[0]); // (the racks only: not a sconce or a shelf, hazards slice 3)
    // (either rack: the player's on the −z wall, the clone's on the +z, stage 3E-5)
    return Math.abs(you.pos[2]) > -wallZ() - RACK_NEAR && you.pos[0] >= Math.min(...xs) - RACK_SIDE && you.pos[0] <= Math.max(...xs) + RACK_SIDE;
  }

  // (slice 5f: the decision is the core's, crates/core/src/pace.rs; it is
  // handed only what it reads, with what needs the page's other parts
  // worked out first or asked for)
  const selfOf = (me) => me && { alive: me.alive, awake: me.awake, posture: me.posture, wind: me.wind, pos: me.pos, radius: me.radius, reach: me.reach, swinging: me.swinging };
  const otherOf = (you) => you && { alive: you.alive, down: you.down, pos: you.pos, radius: you.radius, reach: you.reach, swing: you.swing, vel: you.vel, look: you.look && { breath: you.look.breath, opened: you.look.opened } };
  const viewOf = (v) => v && { fighting: v.fighting, self: selfOf(v.self), other: otherOf(v.other) };
  const readOf = (r) => r && { t0: r.t0, level: r.level, plan: r.plan && { act: r.plan.act } };
  const ctxOf = (c) => c && { guard: c.guard, gasping: c.gasping, ready: c.ready, crouchMs: c.crouchMs, ward: c.ward && { read: readOf(c.ward.read) } };
  const knobsOf = (k) => k && { pace: k.pace, mind: k.mind, skill: k.skill, bold: k.bold, walk: k.walk };
  const NO_PRE = [false, 500, 180, 70, 0, null, 0, 2, false, 12.5, 1, null];
  function preOf(view, d, ctx, k) {
    if (!on(k) || !view || !view.self || !view.other || !d) return NO_PRE;
    const c = ctx || {}, me = view.self, you = view.other;
    const F = window.Feet, W = window.Wind, M = window.Move, wk = c.wind || (W ? W.DEFAULTS : {});
    const bd = c.burden || {}, dashBy = Number(bd.dash) > 0 ? Number(bd.dash) : 1;
    const swingOf = (a) => (typeof c.swing === "function" ? c.swing(a) : null);
    const radii = (me.radius || 0) + (you.radius || 0);
    const strikeAt = F ? F.strike(num(me.reach, 1), radii) : Math.max(0.7 * num(me.reach, 1), radii);
    const S = window.Blade && window.Blade.on(k) ? window.Blade.seen(view) : null;
    return [
      !!W, num(wk && wk.fresh, W ? W.DEFAULTS.fresh : 500),
      W ? W.cost("dash", { scale: bd.dashCost }, wk) : 180, W ? cost({ kind: "light" }, wk, 0, swingOf({ kind: "light" })) : 70,
      d.attack ? cost(d.attack, wk, num(c.chargeMs, 900), swingOf(d.attack)) : 0,
      S && { opened: S.opened, busy: S.busy, turned: S.turned },
      strikeAt, F ? F.hold(num(you.reach, 1.3) || num(me.reach, 1), strikeAt, k) : 2,
      atRack(you), M ? M.dashSpeed(1) : 12.5, dashBy, F ? F.roomOf() : null,
    ];
  }
  // Bout's trial of a duck under your swing, for the core
  function ducker(view, ctx) {
    const me = view && view.self, you = view && view.other;
    return () => {
      const dist = Math.hypot(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]) || 1e-6;
      return ducksUnder(you.blade, you.swing, dist, num(ctx && ctx.crouchDrop, 0.3));
    };
  }
  // pace_decide's arguments with the decision to come (slice 5r: crossed
  // with the clone's other layers, which fill in the decision at 2, ctx's
  // guard and ward, and the attack's cost in pre, `cost` below; its pre
  // null when it has none)
  function args(p, view, belief, ctx, k, now) {
    const pre = !on(k) || !view || !view.self || !view.other ? null : preOf(view, {}, ctx, k);
    const c = ctx && { gasping: ctx.gasping, ready: ctx.ready, crouchMs: ctx.crouchMs };
    return [p, viewOf(view), null, belief && { kind: belief.kind }, c, knobsOf(k), now, pre];
  }
  // the cost of the attack `a` (pre's), by ctx's wind and swing
  function costOf(ctx) {
    const c = ctx || {}, W = window.Wind, wk = c.wind || (W ? W.DEFAULTS : {});
    return (a) => cost(a, wk, num(c.chargeMs, 900), typeof c.swing === "function" ? c.swing(a) : null);
  }
  // its answer kept: { decision, guard, say }
  function took(p, d, [p2, out, guard, say]) {
    Object.assign(p, p2);
    return { decision: out === undefined ? d : out, guard, say };
  }
  function decide(p, view, d, belief, ctx, k, now, rng) {
    const pre = preOf(view, d, ctx, k);
    return took(p, d, window.Core.paceDecide(p, viewOf(view), d, belief && { kind: belief.kind }, ctxOf(ctx), knobsOf(k), now, rng, pre, ducker(view, ctx), dashScale));
  }

  return {
    create, reset, on, knobs, breathOf, figures, cost, decide, args, took, ducker, costOf, ducks: ducksUnder, dashLength, dashScale, atRack,
    MARK_PAD, DEEP, READY_PAD, DUCK_PAD, BREATHE_OUT, HARD_DEEP, MISJUDGE, MISJUDGE_MS, DASH_GAP_MS, NEED_GAP_MS, LUNGE_MIN, LUNGE_MS, LUNGE_BOLD, RUN_FAR, RUN_SPARE, HIT,
  };
})();
