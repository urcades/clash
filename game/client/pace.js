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
  const LEVEL_KINDS = ["chop", "cleave"]; // these come down: no duck under them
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
  function ducks(blade, s, dist, drop) {
    const B = window.Bout;
    if (!blade || !B || !B.trial || LEVEL_KINDS.includes(s.variant)) return false;
    const at = (f, down) => B.trial(blade, s.kind, s.variant, s.height, dist, 0, f * TALL - down);
    return at(HEAD, 0) <= HIT && at(HEAD, drop) > HIT + DUCK_PAD && at(NECK, drop) > HIT + DUCK_PAD;
  }

  function atRack(you) {
    const R = window.Rack;
    if (!R || !you || !you.pos) return false;
    const xs = R.places().filter((q) => !(R.isFire && R.isFire(q.place))).map((q) => q.pos[0]); // (the racks only: not a sconce or a shelf, hazards slice 3)
    // (either rack: the player's on the −z wall, the clone's on the +z, stage 3E-5)
    return Math.abs(you.pos[2]) > -wallZ() - RACK_NEAR && you.pos[0] >= Math.min(...xs) - RACK_SIDE && you.pos[0] <= Math.max(...xs) + RACK_SIDE;
  }

  function decide(p, view, d, belief, ctx, k, now, rng) {
    const c = ctx || {};
    const off = { decision: d, guard: !!c.guard, say: "" };
    if (!on(k) || !view || !view.fighting || !view.self || !view.other || !d) {
      if (p.breathing || p.say) reset(p);
      return off;
    }
    const me = view.self, you = view.other;
    if (me.alive === false || me.awake === false || d.intent === "helpless" || (me.posture || 0) !== 0) return off;
    const F = window.Feet, W = window.Wind, wk = c.wind || (W ? W.DEFAULTS : {});
    const f = figures(k, wk);
    if (now >= p.errUntil) {
      p.err = (rng() * (1 + HOPE) - HOPE) * f.misjudge;
      p.errUntil = now + MISJUDGE_MS;
    }
    const judged = num(me.wind, 1000) + p.err;
    // (slice 4: its dash and blows at what they will really cost, its dash
    // the one its burden lets it make)
    const bd = c.burden || {}, dashBy = Number(bd.dash) > 0 ? Number(bd.dash) : 1;
    const swingOf = (a) => (typeof c.swing === "function" ? c.swing(a) : null);
    const dashCost = W ? W.cost("dash", { scale: bd.dashCost }, wk) : 180, lightCost = W ? cost({ kind: "light" }, wk, 0, swingOf({ kind: "light" })) : 70;
    const sees = !belief || belief.kind === "sees";
    const look = (sees && you.look) || {};
    const breath = sees ? look.breath || "easy" : "easy";
    const S = window.Blade && window.Blade.on(k) ? window.Blade.seen(view) : null;
    const dist = Math.hypot(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]) || 1e-6;
    const u = [(me.pos[0] - you.pos[0]) / dist, (me.pos[2] - you.pos[2]) / dist];
    const radii = (me.radius || 0) + (you.radius || 0);
    const strikeAt = F ? F.strike(num(me.reach, 1), radii) : Math.max(0.7 * num(me.reach, 1), radii);
    const floor = f.floor - (breath === "gasping" ? HARD_DEEP : breath === "hard" ? HARD_DEEP / 2 : 0);
    const worth = !!look.opened || !!you.down || breath === "gasping";
    const face = yawTo(me.pos, you.pos);
    const inside = (q) => !F || F.inside(q);
    let out = d, guard = !!c.guard, say = "", word = null;
    const rearm = d.intent === "rearm";

    // --- breathing: out of its ring until it has its wind back ---
    if (W && c.gasping) p.breathing = true;
    else if (p.breathing) { if (judged >= f.ready) p.breathing = false; }
    else if (judged - lightCost < floor) p.breathing = true;
    const pressing = breath === "gasping" && !you.down && you.alive !== false && judged >= lightCost && !c.gasping && !rearm;
    if (p.breathing && !pressing && !rearm) {
      const hold = F ? F.hold(num(you.reach, 1.3) || num(me.reach, 1), strikeAt, k) : 2;
      const back = Math.max(hold + BREATHE_OUT, dist);
      const goal = F ? F.keep([you.pos[0] + u[0] * back, you.pos[2] + u[1] * back]) : [you.pos[0] + u[0] * back, you.pos[2] + u[1] * back];
      out = { ...out, goal: dist < back - 0.05 ? goal : [me.pos[0], me.pos[2]], face, pace: null };
      word = "breathing";
      say = c.gasping ? "gasping, backing off to breathe" : `breathing (wind ${Math.round(judged)} of a floor ${Math.round(floor)})`;
    }
    if (pressing) {
      const goal = F ? F.keep([you.pos[0] + u[0] * strikeAt, you.pos[2] + u[1] * strikeAt]) : [you.pos[0] + u[0] * strikeAt, you.pos[2] + u[1] * strikeAt];
      out = { ...out, goal, face, pace: null };
      word = "pressing";
      say = "you are gasping: pressing";
    }

    // --- a blow it cannot afford is not thrown ---
    if (out.attack) {
      const cst = cost(out.attack, wk, num(c.chargeMs, 900), swingOf(out.attack));
      const ok = judged - cst >= floor || worth;
      if (!ok) { out = { ...out, attack: null }; say = say || `kept its wind (${Math.round(judged)}): no blow`; }
      else if (p.breathing && !worth && !pressing) out = { ...out, attack: null };
    }

    // --- the swing it reads: duck under, or dash back out ---
    const w = c.ward, r = w && w.read, s = sees ? you.swing || null : null;
    let dash = false, dashIn = false, scale = null, crouch = null;
    const threat = s && r && r.t0 === s.t0 && s.landAt !== null && dist <= num(you.reach, 1.3) + radii + REACH_PAD;
    if (threat && s.stage !== "recover") {
      const left = s.landAt - now, act = r.plan ? r.plan.act : null;
      if (p.duckT0 !== s.t0 && (act === "late" || act === "guard") && r.level === 1 && left >= num(c.crouchMs, 150) + DUCK_LAG_MS && ducks(you.blade, s, dist, num(c.crouchDrop, 0.3))) {
        p.duckT0 = s.t0;
        p.duckUntil = s.endAt + 100;
      }
      if (p.duckT0 !== s.t0 && act === "late" && now - p.dashAt >= NEED_GAP_MS && judged >= dashCost) {
        const need = num(you.reach, 1.3) + radii + OUT_PAD - dist;
        const M = window.Move, speed = (M ? M.dashSpeed(1) : 12.5) * dashBy;
        if (need > 0 && left >= need / speed * 1000 + DASH_LAG_MS && inside([me.pos[0] + u[0] * 2.5, me.pos[2] + u[1] * 2.5])) {
          dash = true;
          say = "read a blow too late: dashed out";
        }
      }
    }
    if (now < p.duckUntil && s && p.duckT0 === s.t0) { crouch = true; word = "ducking"; say = "ducked under a blow at its head"; }

    // --- the lunge: in, at an opening that will close ---
    const opening = S && (S.opened || S.busy || S.turned) && !you.down;
    if (!dash && !crouch && opening && !p.breathing && !rearm && c.ready && !me.swinging && f.bold >= LUNGE_BOLD && now - p.dashAt >= DASH_GAP_MS) {
      const gap = dist - strikeAt, spare = judged - dashCost - lightCost;
      const sc = gap >= LUNGE_MIN ? dashScale(gap, dashBy) : null;
      if (sc !== null && sc > 0.2 && (spare >= floor || (worth && spare >= 0))) {
        dash = true; dashIn = true; scale = sc;
        p.lungeUntil = now + LUNGE_MS;
        say = `lunged in at ${S.opened ? "an opening" : S.turned ? "your back" : "your recovery"}`;
      }
    }
    if (dash) {
      p.dashAt = now;
      out = { ...out, dash: true, dashIn, dashScale: scale, attack: dashIn ? out.attack : null };
      guard = false; // (the guard is down to dash: the player's rule)
      word = "dashing";
    }
    if (now < p.lungeUntil && !dash && !rearm) {
      out = { ...out, goal: F ? F.keep([you.pos[0] + u[0] * strikeAt, you.pos[2] + u[1] * strikeAt]) : out.goal, face, pace: null };
      word = word || "lunging";
    }
    if (crouch) out = { ...out, crouch: true };

    // --- running: to a weapon, or on a player turned away or at the rack ---
    if (!dash && !crouch && !p.breathing && !c.gasping && judged >= floor + RUN_SPARE) {
      if (rearm && out.goal) {
        if (Math.hypot(out.goal[0] - me.pos[0], out.goal[1] - me.pos[2]) > RUN_FAR) { out = { ...out, run: true, pace: null }; word = "running"; say = say || "running for a weapon"; }
      } else if (S && (S.turned || atRack(you)) && !you.down && c.ready && !me.swinging && dist - strikeAt > RUN_FAR) {
        const goal = F ? F.keep([you.pos[0] + u[0] * strikeAt, you.pos[2] + u[1] * strikeAt]) : out.goal;
        out = { ...out, goal, face, run: true, pace: null };
        word = "running";
        say = say || (S.turned ? "you turned away: running in" : "you are at the rack: running in");
      }
    }
    // (stepping in on a player it sees moving faster than it walks, or away
    // from it: it runs to its stand rather than trail them: clone fix 2)
    const vel = Array.isArray(you.vel) ? you.vel : null, yourSpeed = vel ? Math.hypot(vel[0], vel[1]) : 0;
    const along = vel && yourSpeed > 1e-6 ? (vel[0] * u[0] + vel[1] * u[1]) / yourSpeed : 0; // (−1: straight away from it)
    const chasing = sees && vel && (yourSpeed >= num(k.walk, 2.8) * CHASE_SPEED || along <= -CHASE_AWAY) && d.intent === "in";
    if (chasing && !out.run && !dash && !crouch && !p.breathing && !c.gasping && !rearm && !you.down && judged >= floor && out.goal && Math.hypot(out.goal[0] - me.pos[0], out.goal[1] - me.pos[2]) > CHASE_NEAR) {
      out = { ...out, run: true, pace: null };
      word = word || "running";
      say = say || "you are getting away: running after you";
    }
    if (pressing && dist - strikeAt > RUN_FAR && !out.run && !c.gasping && judged >= lightCost + RUN_SPARE) out = { ...out, run: true };

    if (word) out = { ...out, mode: `${d.mode || "fight"}, ${word}` };
    if (breath !== "easy" && sees && !say) say = `you breathe ${breath === "hard" ? "hard" : "in gasps"}`;
    if (say) p.say = say;
    return { decision: out, guard, say };
  }

  return {
    create, reset, on, knobs, breathOf, figures, cost, decide, ducks, dashLength, dashScale, atRack,
    MARK_PAD, DEEP, READY_PAD, DUCK_PAD, BREATHE_OUT, HARD_DEEP, MISJUDGE, MISJUDGE_MS, DASH_GAP_MS, NEED_GAP_MS, LUNGE_MIN, LUNGE_MS, LUNGE_BOLD, RUN_FAR, RUN_SPARE, HIT,
  };
})();
