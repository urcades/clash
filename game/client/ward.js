// The clever clone's guard (stage 3E-3, the sixth slice; design section 8):
// it reads the player's swing it perceives (Senses.perceive's view, a
// reaction time late; never a key, never the true state) and steps out of
// its reach, guards, parries or strikes first, holds a guard up while the
// player stands in reach with a blow ready, and can be feinted. It only
// decides when its guard is up and at what level and side: main.js raises
// it through the very path the B test key uses (Guard.key, `guard 2 2|1|0`,
// the same pose, rise, refusals and parry rule). Pure but for its own small
// memory `w`; chance from `rng`.
//
//   Ward.create() → w;  Ward.reset(w)
//   Ward.seen(swing, now) → what can be seen of a running swing (main.js
//     puts it on the true view's `other.swing`; the senses delay it), or null
//   Ward.figures(knobs) → { reading, parryErr, reactMs }
//   Ward.level(height, kind) → -1 low | 0 middle | 1 high;  Ward.side(seen) → -1..1
//   Ward.decide(w, view, d, belief, gear, knobs, now, rng) →
//     { decision, guard, aim: { level, side } | null, say }
//     (`decision` is `d` itself, untouched, and `guard` false when it is
//     off: knobs.guard 0, clone.mind 0, or the dials not yet told)
//
// Reading (8, 5): a swing is read when first perceived (with the senses
// off, a reaction time after it first shows). From its aim (the height its
// aimed spot is above the attacker's feet: Attack's aim line), its kind and
// its hand it reads the level (HIGH_M, LOW_M) and side; it takes the right
// level with its reading figure (5 / 7.5 / 9.5 in 10 at skill 0 / 5 / 10 ×
// clone.read_pm), × ONE_EYE_READ one-eyed, × BLIND_SIDE_READ from its
// blind side, × (1 − HURT_READ × hurt); else a neighbouring level (the one
// covering what is hurt, when that is a neighbour) and the other side.
// When it lands it reads from the swing's own timing: the active stage's
// start plus LAND of it (mid-strike: Attack's slash meets its spot there);
// a held charge has no landing until it is let go.
// Choosing (8): it tries its answers in the order its boldness sets
// (ORDER) and takes the first that works: step out (room and time to walk
// out of the reach + radii + STEP_PAD); guard (its guard can rise in time:
// the guarding item's rise, Guard.raiseMs); parry (only a heavy or a charge
// it watched held; a fresh raise timed so the blow meets it after it has
// risen and inside the guarding item's window, off by up to its parry
// timing figure: 200 / 90 / 30 ms × clone.parry_pm; the guard must have
// rested down parry.rest_ms first); strike first (bold ≥ STRIKE_BOLD, the
// player in its reach and its own light landing STRIKE_LEAD before
// theirs). None: too late.
// Held guard (8): with no swing to answer, while the player comes in on it
// (closing CLOSING m/s or faster, kept CLOSE_KEEP_MS) inside their reach +
// its radius + HELD_PAD with a blow ready (not recovering, not knocked open;
// a weapon merely held at rest is no threat: clone fix 1),
// it holds its guard toward the player's weapon side (its hurt side or
// hurt level first); it lowers it to strike unless the striking item is
// not a guarding one (a shield stays up), after HOLD_MS (a shield
// SHIELD_HOLD × that) for REST_MS, and below LOW_WIND of its wind until
// OK_WIND. A reactive guard is never raised under BREATHLESS.
// Feints (8): a held charge draws its guard and holds it; an aim moved while
// it watches is re-read with its reading figure (else it keeps the first
// level); a swing it answered that ends without its active stage (dropped)
// or at a level it did not guard leaves it fooled: no answer for OPEN_MS.
// Blind (4.5): it reads nothing; a swing heard within the player's reach +
// BLIND_PAD, or a blow felt, raises its guard at the middle, toward it,
// for BLIND_MS.
window.Ward = (() => {
  const READ = [0.5, 0.75, 0.95]; // design 5: the reading at skill 0, 5, 10
  const PARRY = [200, 90, 30]; // design 5: parry timing, ms off at most, skill 0, 5, 10
  const LAND = 0.5; // of the active stage: where a blow meets its spot (mid-strike)
  const AIM_LEVEL = 1.3, AIM_AHEAD = 1.5, AIM_LOW = 0.25, AIM_HIGH = 2.0; // m: Attack's aim line (SLASH_*)
  const HIGH_M = 1.4, LOW_M = 0.95; // m above the feet: the guard bands' meeting points (blade.js's bands × 1.8 m)
  const HIGH_KINDS = ["chop", "cleave"]; // variants that come down from above: read high
  const SIDE = 0.5; // the guard's side (of Guard.SIDE_RAD) for a blow from one side
  const ONE_EYE_READ = 0.8, BLIND_SIDE_READ = 0.6, HURT_READ = 0.3; // what spoils its reading (8, 4.5)
  const REACH_PAD = 0.3; // m: a blow is a threat this far past the player's reach + radii (a step in)
  const STEP_PAD = 0.2; // m past the reach + radii it steps out to
  const STRIKE_BOLD = 0.6, STRIKE_LEAD = 40; // bold enough to strike first; ms its blow must land sooner
  const AFTER_MS = 200; // ms a reactive guard stays up past the landing
  const OPEN_MS = 350; // ms a fooled clone answers nothing (the design is silent: about a reaction)
  const HOLD_MS = 2500, SHIELD_HOLD = 4, REST_MS = 700; // a held guard's longest stand, a shield's ×, the rest after
  const LOW_WIND = 0.35, OK_WIND = 0.55, BREATHLESS = 0.15; // of its capacity
  const HELD_SIDE = 0.4; // the held guard's side toward the player's weapon
  const BLIND_PAD = 0.5, BLIND_NEAR = 500, BLIND_MS = 600; // blind: a swing heard this near, this fresh, guarded this long
  const MIN_UP_MS = 250; // a guard raised stays up at least this long (no flicker of lines)
  const CLOSING = 0.5, CLOSE_TAU_MS = 150, CLOSE_KEEP_MS = 600, HELD_PAD = 0.15; // the held guard: m/s coming in, smoothing, ms kept, m past reach + its radius
  // the orders its boldness sets (8): careful, middling (the default 0.4), bold
  const ORDER = [[0.3, ["step", "guard", "parry"]], [0.6, ["step", "parry", "guard"]], [Infinity, ["strike", "parry", "guard", "step"]]];
  const LEVEL_WORD = { "-1": "low", 0: "middle", 1: "high" };

  const create = () => ({ read: null, plan: null, up: false, upAt: -Infinity, heldSince: null, restUntil: -Infinity, tired: false, openUntil: -Infinity, blindUntil: -Infinity, blindSide: 0, say: "", seenT0: null, firstAt: 0 });
  const reset = (w) => Object.assign(w, create());
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const lerp3 = (a, s) => (s <= 5 ? a[0] + (a[1] - a[0]) * s / 5 : a[1] + (a[2] - a[1]) * (s - 5) / 5);
  const on = (k) => !!k && Number(k.guard) > 0 && Number(k.mind) > 0 && Number.isFinite(Number(k.skill)) && Number.isFinite(Number(k.bold));

  function figures(knobs) {
    const skill = Math.min(10, Math.max(0, num(knobs && knobs.skill, 5)));
    return {
      reading: Math.min(1, lerp3(READ, skill) * Math.max(0, num(knobs && knobs.read, 1))),
      parryErr: lerp3(PARRY, skill) * Math.max(0, num(knobs && knobs.parry, 1)),
      reactMs: window.Senses ? window.Senses.figures(knobs).reactMs : 250,
    };
  }

  // What can be seen of a running swing at `now`: its kind, variant, hand,
  // the height of its aimed spot above the attacker's feet, its stage, and
  // when it lands (in its windup: as if let go at once; held past it: null).
  function seen(swing, now) {
    if (!swing) return null;
    const e = now - swing.t0, hold = swing.holdMs || 0;
    const stage = e < swing.windup ? "windup" : swing.held ? "hold" : e < swing.windup + hold ? "hold" : e < swing.windup + hold + swing.active ? "active" : e < swing.windup + hold + swing.active + swing.recover ? "recover" : "done";
    if (stage === "done") return null;
    const aim = swing.aim || {};
    const height = Number.isFinite(aim.height) ? aim.height : Math.max(AIM_LOW, Math.min(AIM_HIGH, AIM_LEVEL + AIM_AHEAD * Math.tan(num(aim.pitch, 0))));
    const active = stage === "windup" ? swing.baseActive || swing.active : swing.active;
    const landAt = stage === "hold" ? null : swing.t0 + swing.windup + (stage === "windup" ? 0 : hold) + active * LAND;
    return { t0: swing.t0, kind: swing.kind, variant: swing.variant || null, hand: swing.hand === "left" ? "left" : "right", height, stage, landAt, endAt: landAt === null ? null : landAt + active * (1 - LAND) };
  }
  const level = (height, variant) => (HIGH_KINDS.includes(variant) ? 1 : height >= HIGH_M ? 1 : height < LOW_M ? -1 : 0);
  // the side of the clone (+ its left) a blow comes to: a right-handed
  // slash or sweep from the attacker's right, the backhand from its left
  function side(s) {
    const m = s.hand === "left" ? -1 : 1;
    if (s.variant === "slash" || s.variant === "sweep") return SIDE * m;
    if (s.variant === "backhand") return -SIDE * m;
    return 0;
  }
  const word = (s) => `${s.kind === "heavy" ? "heavy " : ""}${s.variant === "stab" || s.variant === "lunge" ? "thrust" : "cut"}`;

  // What is hurt: the level that covers it (a leg: low; an eye: high) and side (+ left)
  function hurtOf(body) {
    if (!body || !window.Feet) return { level: null, side: 0, hurt: 0 };
    const h = window.Feet.hurt(body), caps = Number.isInteger(body.caps) ? body.caps : null;
    const lost = (bit) => caps !== null && (caps & (1 << bit)) === 0;
    const names = Array.isArray(body.names) ? body.names : [];
    const legs = ["left-leg", "left-foot", "right-leg", "right-foot"].map((n) => names.indexOf(n)).filter((i) => i >= 0);
    const legHurt = lost(2) || lost(3) || (body.breaks || []).some((b) => legs.includes(b.part) && (b.level | 0) >= 1);
    const lvl = legHurt ? -1 : lost(6) || lost(7) ? 1 : null;
    return { level: lvl, side: h.side === "left" ? 1 : h.side === "right" ? -1 : 0, hurt: h.hurt, blindSide: lost(6) && !lost(7) ? 1 : lost(7) && !lost(6) ? -1 : 0 };
  }

  // The read level: right with chance `p`; else a neighbour (the hurt
  // level when it is one), and the other side.
  function misread(truth, sd, p, hurt, rng) {
    if (rng() < p) return { level: truth, side: sd, right: true };
    let lv;
    if (hurt.level !== null && Math.abs(hurt.level - truth) === 1) lv = hurt.level;
    else lv = truth === 0 ? (rng() < 0.5 ? -1 : 1) : 0;
    return { level: lv, side: -sd, right: false };
  }

  // The parry's raise: aimed so the blow meets it halfway through the part
  // of the window after its rise, off by up to `err` ms. Null: no such part.
  function parryAt(landAt, riseMs, windowMs, err, rng) {
    if (!(windowMs > riseMs)) return null;
    return landAt - (riseMs + windowMs) / 2 + (2 * rng() - 1) * err;
  }
  // Whether a raise at `at` parries a blow landing at `landAt` (the model:
  // risen, and inside the window)
  const parries = (at, landAt, riseMs, windowMs) => landAt - at >= riseMs && landAt - at <= windowMs;

  const yawTo = (me, p) => Math.atan2(me[0] - p[0], me[2] - p[2]);

  function plan(w, s, view, gear, knobs, f, now, rng) {
    const me = view.self, you = view.other, bold = num(knobs.bold, 0.4);
    const dx = me.pos[0] - you.pos[0], dz = me.pos[2] - you.pos[2], dist = Math.hypot(dx, dz) || 1e-6;
    const radii = (me.radius || 0) + (you.radius || 0), reach = num(you.reach, 1.3);
    const left = s.landAt === null ? Infinity : s.landAt - now;
    const walk = num(knobs.walk, 1.6);
    const wind = num(me.wind, 1000) / Math.max(1, num(me.capacity, 1000));
    const order = ORDER.find(([b]) => bold < b)[1];
    const r = w.read;
    for (const a of order) {
      if (a === "step" && s.landAt !== null) {
        const need = reach + radii + STEP_PAD - dist;
        const to = [me.pos[0] + dx / dist * Math.max(0, need), me.pos[2] + dz / dist * Math.max(0, need)];
        const room = !window.Feet || window.Feet.inside(to);
        if (need > 0 && room && need / walk <= left) return { act: "step", goal: to, until: s.endAt };
      } else if (a === "guard" && gear.guards && wind >= BREATHLESS && (gear.up || gear.riseMs <= left)) {
        return { act: "guard", at: now, until: s.landAt === null ? null : s.endAt + AFTER_MS };
      } else if (a === "parry" && gear.guards && wind >= BREATHLESS && (s.kind === "heavy" || r.held) && s.landAt !== null) {
        const aimAt = parryAt(s.landAt, gear.riseMs, gear.windowMs, 0, rng);
        if (aimAt === null || s.landAt - Math.max(aimAt, now) < gear.riseMs) continue; // (no window after its rise, or no time to rise)
        const downFrom = gear.up ? now : gear.downAt;
        const at = Math.max(now, aimAt + (2 * rng() - 1) * f.parryErr); // (off by its parry timing)
        if (at - downFrom < gear.restMs) continue; // (not rested: no fresh raise)
        return { act: "parry", at, until: s.endAt + AFTER_MS };
      } else if (a === "strike" && bold >= STRIKE_BOLD && gear.own && s.landAt !== null && !me.swinging) {
        const mine = now + gear.own.windup + gear.own.active * LAND;
        if (dist <= num(me.reach, 0) + radii && mine + STRIKE_LEAD < s.landAt) return { act: "strike", until: s.landAt };
      }
    }
    return { act: "late" };
  }

  function decide(w, view, d, belief, gear, knobs, now, rng) {
    const off = { decision: d, guard: false, aim: null, say: "" };
    if (!on(knobs) || !view || !view.fighting || !view.self || !view.other || !d) {
      if (w.read || w.up) reset(w);
      return off;
    }
    const me = view.self, you = view.other;
    if (me.alive === false || me.awake === false || d.intent === "helpless" || !gear) {
      w.read = null; w.plan = null; w.up = false; w.heldSince = null;
      return off;
    }
    const f = figures(knobs), hurt = hurtOf(me.body);
    const rearm = d.intent === "rearm";
    const sees = !belief || belief.kind === "sees";
    let out = d, guard = false, aim = null, say = "";

    // --- the swing it perceives ---
    const s = sees && you.alive !== false ? you.swing || null : null;
    if (s && s.t0 !== w.seenT0) { w.seenT0 = s.t0; w.firstAt = now; }
    const noticed = s && (belief ? true : now - w.firstAt >= f.reactMs); // (senses off: a reaction time late here)
    if (w.read && (!s || s.t0 !== w.read.t0)) {
      // the swing it answered is over or gone: fooled if it never struck
      // (dropped in its windup or hold) or struck where it did not guard
      const r = w.read;
      if (sees && r.committed && (r.lastStage === "windup" || r.lastStage === "hold" || (r.moved && r.answered !== "step" && r.level !== r.lastTrue))) {
        w.openUntil = now + OPEN_MS;
        w.say = "fooled by a feint";
      }
      w.read = null;
      w.plan = null;
    }
    const open = now < w.openUntil;
    if (noticed && !w.read && s.stage !== "recover") {
      const truth = level(s.height, s.variant), sd = side(s);
      let p = f.reading * (1 - HURT_READ * Math.min(1, hurt.hurt / 1000));
      if (belief && belief.oneEye) {
        p *= ONE_EYE_READ;
        const b = window.Senses ? window.Senses.bearing(me, you.pos) : 0;
        if (hurt.blindSide && Math.sign(b) === hurt.blindSide) p *= BLIND_SIDE_READ;
      }
      const m = misread(truth, sd, p, hurt, rng);
      w.read = { t0: s.t0, level: m.level, side: m.side, lastTrue: truth, p, held: s.stage === "hold", committed: false, answered: null, moved: false, lastStage: s.stage, landAt: s.landAt, plan: null };
    }
    const r = w.read;
    if (r && s) {
      if (s.stage === "hold") r.held = true;
      r.lastStage = s.stage;
      // as it develops: an aim moved (a held charge turned) is re-read
      const truth = level(s.height, s.variant);
      if (truth !== r.lastTrue) {
        r.lastTrue = truth;
        r.moved = true;
        if (rng() < r.p) r.level = truth;
      }
      const dist = Math.hypot(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]);
      const threat = dist <= num(you.reach, 1.3) + (me.radius || 0) + (you.radius || 0) + REACH_PAD;
      if (s.stage === "recover") r.plan = r.plan && r.plan.until !== null && now < r.plan.until ? r.plan : null;
      else if (open) r.plan = null;
      else if (!threat) { r.plan = null; say = `read a ${word(s)}, out of its reach`; }
      else if (!r.plan || r.landAt !== s.landAt) {
        r.landAt = s.landAt;
        const keep = r.plan && (r.plan.act === "guard" || r.plan.act === "parry") && w.up;
        r.plan = keep ? { act: "guard", at: now, until: s.landAt === null ? null : s.endAt + AFTER_MS } : plan(w, s, view, gear, knobs, f, now, rng);
        if (rearm && r.plan.act !== "guard" && r.plan.act !== "parry") r.plan = { act: "late" };
        if (rearm && !gear.shield) r.plan = { act: "late" };
      }
      const p = r.plan, lv = LEVEL_WORD[r.level];
      if (p) {
        if (p.act === "step") {
          out = { ...out, goal: p.goal, face: yawTo(me.pos, you.pos), pace: null, attack: null };
          say = `read a ${lv} ${word(s)}, stepped out`;
          r.committed = true;
          r.answered = "step";
        } else if (p.act === "guard") {
          guard = true;
          say = `read a ${lv} ${word(s)}, guarding ${lv}`;
          r.committed = true;
          r.answered = "guard";
        } else if (p.act === "parry") {
          guard = now >= p.at;
          say = guard ? `parrying ${lv}` : `read a ${lv} ${word(s)}, waiting to parry`;
          r.committed = true;
          r.answered = "parry";
        } else if (p.act === "strike") {
          const a = d.attack && d.attack.kind === "light" ? d.attack : { kind: "light", holdMs: 0, height: num(you.chest, me.pos[1] + 1.3) - me.pos[1], hand: me.hand === "left" ? "left" : "right" };
          out = { ...out, attack: a };
          say = `read a ${word(s)}, striking first`;
        } else if (p.act === "late") say = `read a ${lv} ${word(s)}, too late`;
      }
      if (guard) aim = { level: r.level, side: r.side };
    }

    // --- blind: guards on a swing heard close, or a blow felt ---
    if (belief && belief.blind && gear.guards && !rearm) {
      const h = belief.heard, st = belief.struck;
      const near = h && h.kind === "swing" && now - h.noticeAt <= BLIND_NEAR && Math.hypot(h.pos[0] - me.pos[0], h.pos[2] - me.pos[2]) <= num(you.reach, 1.3) + (me.radius || 0) * 2 + BLIND_PAD;
      const felt = st && now - st.t <= BLIND_NEAR;
      if ((near || felt) && now >= w.blindUntil - BLIND_MS + BLIND_NEAR) {
        const at = felt ? st.pos : h.pos, b = window.Senses ? window.Senses.bearing(me, at) : 0;
        w.blindUntil = now + BLIND_MS;
        w.blindSide = Math.abs(b) < 0.5 ? 0 : Math.sign(b) * SIDE;
      }
      if (now < w.blindUntil) {
        guard = true;
        aim = { level: 0, side: w.blindSide };
        say = "blind: heard a swing, guarding the middle";
      }
    }

    // --- the held guard: no swing to answer ---
    const wind = num(me.wind, 1000) / Math.max(1, num(me.capacity, 1000));
    if (wind < LOW_WIND) w.tired = true;
    else if (wind >= OK_WIND) w.tired = false;
    // (a weapon merely held is no threat: the player must be coming in on
    // it, inside their reach of its body, CLOSING m/s or faster, and it
    // keeps the guard CLOSE_KEEP_MS after; a weapon's guard never while it
    // strikes or steps in itself; a shield's stays up while its sword swings)
    // (the player's own movement toward it, not its own: a lunge of its own is no threat)
    const gap = Math.hypot(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]);
    if (w.lastAt !== undefined && now > w.lastAt && w.lastYou && gap > 1e-6) {
      const ux = (me.pos[0] - you.pos[0]) / gap, uz = (me.pos[2] - you.pos[2]) / gap;
      const raw = (((you.pos[0] - w.lastYou[0]) * ux + (you.pos[2] - w.lastYou[1]) * uz) / (now - w.lastAt)) * 1000;
      w.closing = (w.closing || 0) + (raw - (w.closing || 0)) * Math.min(1, (now - w.lastAt) / CLOSE_TAU_MS);
    }
    w.lastYou = [you.pos[0], you.pos[2]];
    w.lastAt = now;
    if ((w.closing || 0) >= CLOSING) w.comingUntil = now + CLOSE_KEEP_MS;
    if (!guard && !(r && r.plan) && !open && gear.guards && !rearm && sees) {
      const dist = gap;
      const inReach = dist <= num(you.reach, 1.3) + (me.radius || 0) + HELD_PAD;
      const look = you.look || {};
      const coming = now < (w.comingUntil || -Infinity);
      const ready = you.alive !== false && you.awake !== false && !you.down && !look.recovering && !look.opened && coming;
      const striking = (!!out.attack || me.swinging || d.intent === "in") && gear.lowers;
      if (inReach && ready && !striking && !w.tired && now >= w.restUntil) {
        if (w.heldSince === null) w.heldSince = now;
        if (now - w.heldSince > HOLD_MS * (gear.shield ? SHIELD_HOLD : 1)) {
          w.heldSince = null;
          w.restUntil = now + REST_MS;
        } else {
          guard = true;
          const weaponSide = you.hands && you.hands.hand === "left" ? -HELD_SIDE : HELD_SIDE;
          aim = { level: hurt.level !== null ? hurt.level : 0, side: hurt.side ? hurt.side * HELD_SIDE : weaponSide };
          say = hurt.level !== null || hurt.side ? "holding its guard over what is hurt" : "holding its guard up";
        }
      } else {
        w.heldSince = null;
        if (w.tired && inReach) say = "lowered its guard to breathe";
      }
    }
    if (guard && out.attack && gear.lowers) out = { ...out, attack: null }; // (a weapon guard is lowered to strike: not both)
    // (no flicker: a raised guard stays up MIN_UP_MS, unless it strikes)
    if (!guard && w.up && now - w.upAt < MIN_UP_MS && !(out.attack && gear.lowers) && !(r && r.plan && r.plan.act === "parry")) { guard = true; aim = w.aim; }
    if (guard && !w.up) w.upAt = now;
    w.up = guard;
    if (guard) w.aim = aim;
    if (open && !say) say = w.say || "fooled by a feint";
    if (say) w.say = say;
    return { decision: out, guard, aim: guard ? aim : null, say };
  }

  return {
    create, reset, seen, figures, level, side, decide, misread, parryAt, parries, hurtOf, on,
    READ, PARRY, LAND, HIGH_M, LOW_M, SIDE, ONE_EYE_READ, BLIND_SIDE_READ, HURT_READ, REACH_PAD, STEP_PAD, STRIKE_BOLD, STRIKE_LEAD, AFTER_MS, OPEN_MS, HOLD_MS, SHIELD_HOLD, REST_MS, LOW_WIND, OK_WIND, BREATHLESS, BLIND_MS, MIN_UP_MS, ORDER,
  };
})();
