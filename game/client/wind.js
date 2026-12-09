// Wind (stage 3C): each body's store of breath, kept by the browser alone
// (it sees the dashes, jumps, runs and held charges; nothing is stored or
// sent yet). One record per body through the same functions, the player's
// and the clone's alike. It runs from 0 to the body's capacity (a whole
// body's 1000); effort spends it, rest brings it back, and a cost more than
// what is left (or a run that empties it) leaves the body gasping for a
// moment: slow, no run, dash or jump. Below the fresh mark everything it
// does is weaker (`strength`), smoothly; nothing but the gasp's run, dash
// and jump is refused (a gasping body still swings and guards, at its
// weakest). Pure functions over a small record.
//
//   Wind.DEFAULTS: the `wind.*` knobs' start values in the units used here
//     (wind in whole-body thousandths, rates a second, times in ms, floors
//     and stretches as factors, `show` a boolean)
//   Wind.knob(knobs, key, value) → whether `key` was a wind knob (its
//     `value` as the tuning frame has it, put on `knobs`)
//   Wind.create() → w { wind, capacity, restUntil, gaspUntil, gaspDue }
//   Wind.reset(w): full again, no wait, no gasp
//   Wind.cost(kind, detail, knobs) → what "dash" (detail.scale: the
//     burden's dashCost, Move.burden, slice 4; 1 when absent) | "jump" |
//     "light" | "heavy" (detail.charge 0..1) | "block" (detail.taken, whole
//     momentum units) costs
//   Wind.spend(w, cost, now, knobs, { defer }): the cost taken (at most what
//     is left), recovery put off; more than was left starts the gasp now, or
//     (`defer`: a dash) when the dash ends (Wind.dashEnded)
//   Wind.dashEnded(w, now, knobs): a gasp a dash left due starts
//   Wind.step(w, frameMs, doing, now, knobs): this frame's trickle or
//     recovery, by what the body is doing ({ running, air, dashing,
//     holding, swinging, guarding, swimming (afloat), under (its head
//     under water), smoky (its head in thick smoke), aflame (hazards,
//     slice 3), chill (weather, slice 6: Cold.windOf's { drain, regen }) })
//   Wind.gasping(w, now) → boolean
//   Wind.strength(w, now, knobs) → t (0..1): 1 at or above the fresh mark,
//     falling to 0 at empty, 0 while gasping
//   Wind.scale(t, floor) → a weakened thing's factor (floor at t 0)
//   Wind.stretch(t, most) → a slowed thing's factor (most at t 0)
//   Wind.moveInput(sample, w, now, knobs, { run, walk, slow }) → the
//     movement input, tired: a shorter dash, a lower jump, a run that sinks
//     to a walk; gasping, walking at `slow` with no dash or jump
//   Wind.paid(w, move, seen, now, knobs, dashCost) → seen: the dashes and
//     hops Move started since `seen`, each paid for (the dash's gasp
//     deferred; each dash × `dashCost`, Move.burden's, 1 when absent)
//   Wind.swung(w, swing, stage, paid, now, knobs) → { paid, holding,
//     swinging }: a swing paid for once, when it leaves its windup or hold
//     (`stage`: Attack.phase's), at Wind.swingCost, and what it has the
//     body doing
//   Wind.swingCost(swing, knobs) → what a swing costs (the force model,
//     slice 4): its kind's cost (Wind.cost) × its row's `wind_pm` (the
//     server's force::wind_pm: the arm's push held for the swing's derived
//     time against the reference's; `swing.windPm`, 1000 when absent) ×
//     THRUST_WIND for a thrust (Wind.thrust)
//   Wind.thrust(swing) → whether a swing is a thrust, driven by the legs:
//     a stab or lunge of any weapon, any attack of the spear or the dagger
//     (`swing.style` "spear", "spear1", "dagger"); never the fists' or a
//     shield's (the server's force::is_thrust)
//   THRUST_WIND: a thrust's share of a cut's cost (force::THRUST_WIND_PM)
//   Wind.breath(w, frameMs, now, knobs) → { phase, depth, sag, gasp }: how
//     the body breathes, for Motion.angles (`s.breath`), the carried
//     weapon's sag (Hands.carryLow) and the first-person eye
//     (Motion.eyeBreath): the breath's place in its cycle (0..1, 0 breathed
//     out), how deep it is, how far the shoulders sag, how far into a gasp's
//     bend it is (stage 3C Task 5; kept on `w.breath`)
//   Wind.heard(w, now, knobs) → how many breath noises are due this frame:
//     one when a gasp starts, one at its middle (call 12)
//   Wind.claim(w, now, knobs) → the wind a strike line says for this body
//     (call 9): null at or above the fresh mark (and not gasping: nothing
//     written), 0 while gasping, else the wind, whole (0..1000)
//   Wind.capacity(lungPm, knobs) → the store a body with `lungPm` of its
//     lung left holds: 1000 less lung_gain for each thousandth lost, never
//     under lungs_floor's share of 1000 (spec 4.6)
//   Wind.setLungs(w, lungPm, knobs): the capacity those lungs give; a wind
//     above it falls to it (no wait, no gasp)
//   Wind.windup(def, t, knobs) → attack row `def` with its windup_ms
//     stretched by strength `t` (up to `windup` at 0); at 1 `def` itself
//     (R6: the tired swing's slower start)
//   Wind.tired(held, t, knobs) → the `held` (Weapons.swingFor's) a swing
//     begins from at strength `t`: its `def` stretched by Wind.windup; at
//     1 `held` itself
//   Wind.raise(raiseMs, t, knobs) → how long a guard takes to rise at
//     strength `t` (guard.raise_ms stretched up to `raise` at 0, as the
//     server credits it)
//   Wind.blocked(w, taken, now, knobs): a blow the body's guard stopped
//     (blocked or parried) and took `taken` (whole momentum units, the
//     clash frame's) off, paid for
//   Wind.refill(w, lungPm, knobs): full again, but no more than lungs of
//     `lungPm` hold (a locked body's store)
//   Wind.setRibs(w, n): body `w` has `n` broken ribs (fix-ups, call 5: the
//     server's `breaks` rows on the torso); its recovery is slower by
//     `rib_pm` of it for each, never below `ribs_floor` of it
//   Wind.ribsFactor(w, knobs) → that share of its recovery (1 with none)
window.Wind = (() => {
  // call 2's figures (stage 3C plan)
  const DEFAULTS = Object.freeze({
    dash: 180, light: 70, heavy: 140, charge: 100, jump: 60,
    hold_per_s: 40, run_per_s: 35, block: 320, regen_per_s: 160, guard_regen: 0.4,
    rest_ms: 1400, fresh: 500, gasp_ms: 1000,
    dash_floor: 0.5, force_floor: 0.6, windup: 1.4, guard_floor: 0.6, raise: 1.4, jump_floor: 0.6,
    lung_gain: 25, lungs_floor: 0.15, rib: 0.08, ribs_floor: 0.4, clone_rest: 250, clone_ready: 700, show: false,
    swim_per_s: 30, under_per_s: 70,
    smoke_per_s: 25, flame_per_s: 60,
  });
  // How each knob's tuning value is read (the stored units of the stage's
  // rulings): wind amounts plain, per-second rates in thousandths a second,
  // `_ms` in thousandths of a ms, `_pm` in thousandths (fresh_pm is per
  // mille of a whole body's 1000, so plain wind); `show` a switch on above 0.
  const KEYS = {
    "wind.dash": ["dash", 1], "wind.light": ["light", 1], "wind.heavy": ["heavy", 1], "wind.charge": ["charge", 1], "wind.jump": ["jump", 1],
    "wind.hold_per_s": ["hold_per_s", 1000], "wind.run_per_s": ["run_per_s", 1000], "wind.block": ["block", 1],
    "wind.regen_per_s": ["regen_per_s", 1000], "wind.guard_regen_pm": ["guard_regen", 1000],
    "wind.rest_ms": ["rest_ms", 1000], "wind.fresh_pm": ["fresh", 1], "wind.gasp_ms": ["gasp_ms", 1000],
    "wind.dash_floor_pm": ["dash_floor", 1000], "wind.force_floor_pm": ["force_floor", 1000], "wind.windup_pm": ["windup", 1000],
    "wind.guard_floor_pm": ["guard_floor", 1000], "wind.raise_pm": ["raise", 1000], "wind.jump_floor_pm": ["jump_floor", 1000],
    "wind.lung_gain": ["lung_gain", 1], "wind.lungs_floor_pm": ["lungs_floor", 1000],
    "wind.rib_pm": ["rib", 1000], "wind.ribs_floor_pm": ["ribs_floor", 1000],
    "wind.clone_rest": ["clone_rest", 1], "wind.clone_ready": ["clone_ready", 1],
    "wind.swim_per_s": ["swim_per_s", 1000], "wind.under_per_s": ["under_per_s", 1000],
    "wind.smoke_per_s": ["smoke_per_s", 1000], "wind.flame_per_s": ["flame_per_s", 1000],
  };

  function knob(knobs, key, value) {
    if (key === "wind.show") {
      knobs.show = Number(value) > 0;
      return true;
    }
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key];
    const v = Number(value) / per;
    if (Number.isFinite(v)) knobs[name] = Math.max(0, v);
    return true;
  }

  const WHOLE = 1000; // a whole body's store, what costs and the fresh mark are measured against
  // (`breath`: Wind.breath's own, how hard the body breathes 0..1 and its
  // sag, each following the wind smoothly, the gasp's ease 0..1 and which
  // of a gasp's noises have been heard)
  const create = () => ({ wind: WHOLE, capacity: WHOLE, restUntil: 0, gaspUntil: 0, gaspDue: false, breath: { phase: 0, effort: 0, sag: 0, gaspU: 0, heard: 0 } });
  // (a body's endurance, setEndurance, outlasts a reset: it is the body's;
  // so does its being tireless, setTireless, and its broken ribs, setRibs)
  function reset(w) {
    const e = w.endurance, t = w.tireless, r = w.ribs;
    Object.assign(w, create());
    if (e !== undefined) w.endurance = e;
    if (t) w.tireless = true;
    if (r) w.ribs = r;
    return w;
  }
  // (fix-ups, call 5) broken ribs: each slows the recovery
  function setRibs(w, n) {
    const r = Math.max(0, Math.floor(Number(n) || 0));
    if (r > 0) w.ribs = r;
    else delete w.ribs;
    return w;
  }
  // Creatures, slice 2: body `w` does not tire (the undead: it does not
  // breathe, so its wind is not spent; open question 1, as guessed): the
  // same code, its costs and trickles taken as 0, its store kept full.
  // Off: exactly as before.
  function setTireless(w, on) {
    if (on) { w.tireless = true; w.wind = w.capacity; w.gaspUntil = 0; w.gaspDue = false; }
    else delete w.tireless;
    return w;
  }
  // Stats and builds, slice 1: body `w`'s endurance (its figures frame's,
  // per mille): every cost and trickle ÷ it, its recovery × it, so its
  // wind is that much bigger and returns that much sooner. 1000 or none:
  // exactly as before.
  function setEndurance(w, pm) {
    if (Number(pm) > 0 && Number(pm) !== 1000) w.endurance = Number(pm) / 1000;
    else delete w.endurance;
    return w;
  }
  const endOf = (w) => (Number(w.endurance) > 0 ? Number(w.endurance) : 1);

  const num = (v, or = 0) => (Number.isFinite(Number(v)) ? Number(v) : or);
  const clamp01 = (v) => Math.min(1, Math.max(0, num(v)));
  const k = (knobs, name) => Math.max(0, num(knobs && knobs[name], DEFAULTS[name]));

  function cost(kind, detail, knobs) {
    const d = detail || {};
    switch (kind) {
      case "dash": return k(knobs, "dash") * (Number(d.scale) > 0 ? Number(d.scale) : 1);
      case "jump": return k(knobs, "jump");
      case "light": return k(knobs, "light");
      case "heavy": return k(knobs, "heavy") + k(knobs, "charge") * clamp01(d.charge);
      case "block": return k(knobs, "block") * Math.max(0, num(d.taken)) / WHOLE;
      default: return 0;
    }
  }

  const gasping = (w, now) => num(now) < w.gaspUntil;
  // the gasp starts at `now` (one running is not cut short)
  function gasp(w, now, knobs) {
    w.gaspUntil = Math.max(w.gaspUntil, num(now) + k(knobs, "gasp_ms"));
  }
  function rest(w, now, knobs) {
    w.restUntil = Math.max(w.restUntil, num(now) + k(knobs, "rest_ms"));
  }

  // A cost is the same fresh or tired; what is left pays what it can, and
  // the action still happens (at the strength the wind left gave it).
  function spend(w, c, now, knobs, { defer } = {}) {
    if (w.tireless) return w;
    const amount = w.endurance === undefined ? num(c) : num(c) / endOf(w);
    if (!(amount > 0)) return w;
    const before = w.wind;
    w.wind = Math.max(0, before - Math.min(amount, before));
    rest(w, now, knobs);
    if (amount > before) {
      if (defer) w.gaspDue = true;
      else gasp(w, now, knobs);
    }
    return w;
  }

  function dashEnded(w, now, knobs) {
    if (!w.gaspDue) return w;
    w.gaspDue = false;
    gasp(w, now, knobs);
    return w;
  }

  const MAX_FRAME_MS = 250; // as Move.advance: a long frame (a hidden tab) neither drains nor fills a store
  // Running on the ground and holding a charge trickle (and hold the wait
  // off); emptied by a trickle, the body gasps (a charge held on at empty
  // starts a gasp again each time one ends, until it is let go). Otherwise, once the wait
  // after the last spending is over and the body is not running, in the
  // air, dashing, holding or swinging, it recovers at the rate its capacity
  // allows (a guard up, a share of it), gasping or not. Being opened is
  // none of these.
  function step(w, frameMs, doing, now, knobs) {
    const dt = Math.min(MAX_FRAME_MS, Math.max(0, num(frameMs))) / 1000;
    if (!(dt > 0)) return w;
    const d = doing || {};
    // (hazards, slice 2) afloat, swimming or treading, and the head under
    // water (held breath) trickle too
    const trickle0 = ((d.running && !d.air ? k(knobs, "run_per_s") : 0) + (d.holding ? k(knobs, "hold_per_s") : 0)
      + (d.swimming ? k(knobs, "swim_per_s") : 0) + (d.under ? k(knobs, "under_per_s") : 0)
      + (d.smoky ? k(knobs, "smoke_per_s") : 0) + (d.aflame ? k(knobs, "flame_per_s") : 0)) * dt;
    // (weather, slice 6) a shivering body's drain (`d.chill`: Cold.windOf's
    // { drain a second, regen × }), whatever else it does
    const chill = d.chill && !w.tireless ? d.chill : null;
    if (chill && chill.drain > 0) w.wind = Math.max(0, w.wind - chill.drain * dt);
    const trickle = w.tireless ? 0 : w.endurance === undefined ? trickle0 : trickle0 / endOf(w);
    if (trickle > 0) {
      w.wind = Math.max(0, w.wind - trickle);
      rest(w, now, knobs);
      if (w.wind === 0 && !gasping(w, now)) gasp(w, now, knobs);
      return w;
    }
    if (num(now) < w.restUntil || d.running || d.air || d.dashing || d.holding || d.swinging) return w;
    const rate0 = k(knobs, "regen_per_s") * w.capacity / WHOLE * (d.guarding ? k(knobs, "guard_regen") : 1) * ribsFactor(w, knobs);
    const rate = (w.endurance === undefined ? rate0 : rate0 * endOf(w)) * (chill && chill.regen < 1 ? Math.max(0, chill.regen) : 1);
    w.wind = Math.min(w.capacity, w.wind + rate * dt);
    return w;
  }

  // (call 4) measured against a whole body's fresh mark, not its capacity
  function strength(w, now, knobs) {
    if (gasping(w, now)) return 0;
    const fresh = k(knobs, "fresh");
    if (!(fresh > 0) || w.wind >= fresh) return 1;
    return clamp01(w.wind / fresh);
  }
  const ribsFactor = (w, knobs) => (w.ribs > 0 ? Math.max(Math.min(1, k(knobs, "ribs_floor")), 1 - k(knobs, "rib") * w.ribs) : 1);
  const scale = (t, floor) => num(floor) + (1 - num(floor)) * clamp01(t);
  const stretch = (t, most) => 1 + (num(most, 1) - 1) * (1 - clamp01(t));

  // The movement input, tired. At full strength it is the sample itself.
  // Gasping it walks at `slow` with no jump or dash, and never sends `down`
  // (which would end the dash that caused it: call 7).
  function moveInput(sample, w, now, knobs, { run, walk, slow } = {}) {
    const g = gasping(w, now), t = strength(w, now, knobs);
    if (!g && t >= 1) return sample;
    const out = { ...sample, boostScale: scale(t, k(knobs, "dash_floor")), jumpScale: scale(t, k(knobs, "jump_floor")) };
    const was = sample.cap === undefined ? Infinity : sample.cap;
    if (g) {
      out.walk = true;
      out.jump = false;
      out.boost = null;
      out.cap = Math.min(was, Math.max(0, num(slow)));
    } else if (!sample.walk) {
      const cap = num(walk) + (num(run) - num(walk)) * t;
      if (cap < was) out.cap = cap;
    }
    return out;
  }

  // What Move did, not what was asked (call 6): each dash and hop it started
  // since `seen` is paid for. Counts below `seen` (a body made anew) are
  // taken as they are, unpaid.
  function paid(w, move, seen, now, knobs, dashCost) {
    const was = seen || { dashes: 0, hops: 0 };
    const dashes = Math.max(0, move.dashes - was.dashes), hops = Math.max(0, move.hops - was.hops);
    for (let i = 0; i < hops; i++) spend(w, cost("jump", null, knobs), now, knobs);
    for (let i = 0; i < dashes; i++) spend(w, cost("dash", { scale: dashCost }, knobs), now, knobs, { defer: true });
    return { dashes: move.dashes, hops: move.hops };
  }

  // A swing is paid for when it is released (call 16): the first time it is
  // seen past its windup or hold, at its kind's cost (a heavy's charge
  // adding its share). `paid` is the swing last paid for.
  const RELEASED = new Set(["active", "recover", "done"]);
  function swung(w, swing, stage, paidSwing, now, knobs) {
    let p = paidSwing || null;
    if (swing && swing !== p && RELEASED.has(stage)) {
      p = swing;
      spend(w, swingCost(swing, knobs), now, knobs);
    }
    return { paid: p, holding: !!swing && stage === "hold", swinging: !!swing && stage !== "hold" && stage !== "done" };
  }

  // (the force model, slice 4) A thrust is driven by the legs: it costs
  // THRUST_WIND of a cut of the same weapon and kind (the server's
  // force::THRUST_WIND_PM, the same for every weapon). A swing's own cost
  // follows its weapon: × its row's wind_pm (force::wind_pm), so the
  // references (the broadsword, the mace, the spear) and every row not
  // derived cost what they did.
  const THRUST_WIND = 0.4;
  const THRUST_STYLES = new Set(["spear", "spear1", "dagger"]);
  const THRUST_VARIANTS = new Set(["stab", "lunge"]);
  const thrust = (swing) => !!swing && swing.style !== "fists" && swing.style !== "shield" && (THRUST_STYLES.has(swing.style) || THRUST_VARIANTS.has(swing.variant));
  function swingCost(swing, knobs) {
    if (!swing) return 0;
    const base = cost(swing.kind === "heavy" ? "heavy" : "light", { charge: swing.charge }, knobs);
    const pm = typeof swing.windPm === "number" && Number.isFinite(swing.windPm) && swing.windPm >= 0 ? swing.windPm : 1000;
    return base * (pm / 1000) * (thrust(swing) ? THRUST_WIND : 1);
  }

  // How the body breathes, wind shown with no meter (stage 3C Task 5). How
  // hard (`effort`, 0..1) is how far the store is below a whole body's 1000
  // (a gasp: all of it): the breath's rate runs from BREATH_HZ[0] (fresh) to
  // BREATH_HZ[1] (empty or gasping) and its depth from BREATH_DEPTH[0] to 1.
  // The shoulders sag below the fresh mark only (0 at it, 1 at empty). Both
  // follow the wind at most BREATH_FOLLOW of their range a second, so a
  // dash's spend deepens the breath over a moment rather than at once; the
  // phase moves on at the rate of the moment, so it never jumps. A gasp's
  // bend eases in over GASP_IN_MS and out over GASP_OUT_MS. A frame is
  // clamped as Wind.step's.
  const BREATH_HZ = [0.25, 1.6], BREATH_DEPTH = [0.05, 1], BREATH_FOLLOW = 2, GASP_IN_MS = 150, GASP_OUT_MS = 300;
  const toward = (x, to, most) => x + Math.max(-most, Math.min(most, to - x));
  const smooth = (u) => u * u * (3 - 2 * u);
  function breath(w, frameMs, now, knobs) {
    const b = w.breath || (w.breath = create().breath);
    const ms = Math.min(MAX_FRAME_MS, Math.max(0, num(frameMs))), dt = ms / 1000;
    const g = gasping(w, now), fresh = k(knobs, "fresh");
    const effort = g ? 1 : clamp01(1 - num(w.wind) / WHOLE);
    const sag = fresh > 0 ? clamp01(1 - num(w.wind) / fresh) : 0;
    b.effort = toward(b.effort, effort, BREATH_FOLLOW * dt);
    b.sag = toward(b.sag, sag, BREATH_FOLLOW * dt);
    b.gaspU = clamp01(b.gaspU + (g ? ms / GASP_IN_MS : -ms / GASP_OUT_MS));
    const hz = BREATH_HZ[0] + (BREATH_HZ[1] - BREATH_HZ[0]) * b.effort;
    b.phase = (b.phase + hz * dt) % 1;
    return { phase: b.phase, depth: BREATH_DEPTH[0] + (BREATH_DEPTH[1] - BREATH_DEPTH[0]) * b.effort, sag: b.sag, gasp: smooth(b.gaspU) };
  }

  // (call 12) A gasping body is heard breathing: once as its gasp starts and
  // once at its middle (`breath.heard` 0 none yet, 1 the start, 2 both; back
  // to 0 once it is over).
  function heard(w, now, knobs) {
    const b = w.breath || (w.breath = create().breath);
    if (!gasping(w, now)) {
      b.heard = 0;
      return 0;
    }
    let n = 0;
    if (b.heard < 1) { b.heard = 1; n++; }
    if (b.heard < 2 && num(now) >= w.gaspUntil - k(knobs, "gasp_ms") / 2) { b.heard = 2; n++; }
    return n;
  }

  // --- wind in the fight (3C Task 7) ---

  function claim(w, now, knobs) {
    if (gasping(w, now)) return 0;
    const fresh = k(knobs, "fresh"), wind = Math.min(WHOLE, Math.max(0, num(w.wind)));
    return wind >= fresh ? null : Math.round(wind);
  }

  function capacity(lungPm, knobs) {
    const lungs = Math.min(WHOLE, Math.max(0, num(lungPm, WHOLE)));
    return Math.max(k(knobs, "lungs_floor") * WHOLE, Math.min(WHOLE, WHOLE - k(knobs, "lung_gain") * (WHOLE - lungs)));
  }
  function setLungs(w, lungPm, knobs) {
    // (creatures, slice 2: a tireless body does not breathe: its lungs
    // are nothing to its wind)
    w.capacity = capacity(w.tireless ? 1000 : lungPm, knobs);
    w.wind = Math.min(w.wind, w.capacity);
    return w;
  }

  function windup(def, t, knobs) {
    const f = stretch(t, k(knobs, "windup"));
    if (!def || f === 1) return def;
    return { ...def, windup_ms: num(def.windup_ms) * f };
  }

  function tired(held, t, knobs) {
    if (!held) return held;
    const def = windup(held.def, t, knobs);
    return def === held.def ? held : { ...held, def };
  }
  const raise = (raiseMs, t, knobs) => num(raiseMs) * stretch(t, k(knobs, "raise"));
  const blocked = (w, taken, now, knobs) => spend(w, cost("block", { taken }, knobs), now, knobs);
  const refill = (w, lungPm, knobs) => setLungs(reset(w), lungPm, knobs);

  return { setRibs, ribsFactor, setEndurance, setTireless, THRUST_WIND, thrust, swingCost, tired, raise, blocked, refill, DEFAULTS, knob, create, reset, cost, spend, dashEnded, step, gasping, strength, scale, stretch, moveInput, paid, swung, breath, heard, claim, capacity, setLungs, windup };
})();
