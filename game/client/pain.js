// Blood, slice 3: pain and adrenaline in the browser, from the server's
// `pain` frame (each body's pain when sent, its wear, the ms left of its
// flinch, surge and crash, its grit). Pure but for the state it keeps.
// Never a meter or a number: pain shows in the sound's strain and a
// trembling view, a flinch as a parry's knock-back, a surge as a full
// heart and breath and a quicker step, the crash as no wind.
//
//   Pain.create() → state;  Pain.take(state, rows, now) (the frame, decoded)
//   Pain.level(state, body, now, knobs) → its pain now (it fades)
//   Pain.wear(state, body, now, knobs) → 0..1 past grit's threshold (0 surging)
//   Pain.surging / Pain.crashing (state, body, now)
//   Pain.flinches(state) → the bodies newly flinched since the last call
//   Pain.crashes(state, now) → the bodies whose crash began since the last call
//   Pain.tired(held, wear, knobs) → its swing with a slower recovery
//   Pain.shake(t, wear, knobs) → a roll of the view (radians)
//   Pain.strain(state, body, now, bloodPm, knobs) → 0..1 for the sound
//   Pain.knobs(values) → the `pain.*` / `adren.*` tuning, natural units
window.Pain = (() => {
  const knobs = (values) => {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] / 1000 : d);
    return {
      fadeMs: v("pain.fade_ms", 8000), threshold: v("pain.threshold", 300), span: v("pain.wear_span", 600),
      aimMrad: v("pain.aim_mrad", 60), recoveryPm: v("pain.recovery_pm", 500), boostPm: v("adren.boost_pm", 150),
    };
  };
  const DEFAULTS = knobs({});
  const SHAKE_HZ = 7.3; // a tremble, not a sway
  const STRAIN_FULL = 1000; // pain at which the sound's strain is whole

  const create = () => ({ bodies: new Map(), flinched: new Set(), crashed: new Set() });

  // The frame's rows (Net's: body → { pain, wear, flinchMs, surgeMs,
  // crashMs, grit }) seen at `now` (ms, the browser's clock).
  function take(state, rows, now) {
    for (const [body, r] of rows) {
      const was = state.bodies.get(body);
      const rec = {
        pain: r.pain, at: now, grit: r.grit,
        flinchUntil: now + r.flinchMs, surgeUntil: now + r.surgeMs, crashUntil: now + r.surgeMs + r.crashMs,
      };
      if (r.flinchMs > 0 && (!was || rec.flinchUntil > was.flinchUntil + 50)) state.flinched.add(body);
      state.bodies.set(body, rec);
    }
  }

  function level(state, body, now, k = DEFAULTS) {
    const r = state.bodies.get(body);
    if (!r) return 0;
    return k.fadeMs > 0 ? r.pain * Math.pow(0.5, Math.max(0, now - r.at) / k.fadeMs) : r.pain;
  }
  const surging = (state, body, now) => { const r = state.bodies.get(body); return !!r && now < r.surgeUntil; };
  const crashing = (state, body, now) => { const r = state.bodies.get(body); return !!r && now >= r.surgeUntil && now < r.crashUntil; };

  function wear(state, body, now, k = DEFAULTS) {
    const r = state.bodies.get(body);
    if (!r || surging(state, body, now)) return 0;
    const threshold = (k.threshold * (r.grit || 1000)) / 1000;
    return Math.min(1, Math.max(0, (level(state, body, now, k) - threshold) / Math.max(1, k.span)));
  }

  function flinches(state) {
    const out = [...state.flinched];
    state.flinched.clear();
    return out;
  }
  // The bodies whose crash has begun since the last call (each once a surge).
  function crashes(state, now) {
    const out = [];
    for (const [body, r] of state.bodies) {
      if (now >= r.surgeUntil && now < r.crashUntil && r.surgeUntil > r.at && !state.crashed.has(`${body}:${r.surgeUntil}`)) {
        state.crashed.add(`${body}:${r.surgeUntil}`);
        out.push(body);
      }
    }
    return out;
  }

  // A held weapon's swing ({ def, … }) with its recovery stretched by wear.
  function tired(held, w, k = DEFAULTS) {
    if (!held || !held.def || !(w > 0)) return held;
    const f = 1 + (w * k.recoveryPm) / 1000;
    return { ...held, def: { ...held.def, recovery_ms: (Number(held.def.recovery_ms) || 0) * f } };
  }

  // The view's tremble at `t` (s) for wear `w`.
  const shake = (t, w, k = DEFAULTS) => (w > 0 ? (w * k.aimMrad) / 1000 * (0.6 * Math.sin(2 * Math.PI * SHAKE_HZ * t) + 0.4 * Math.sin(2 * Math.PI * SHAKE_HZ * 1.7 * t + 0.9)) : 0);

  // The sound's strain for body `body`, 0..1: its pain, or blood lost, the
  // more; whole while it surges (a racing heart, a sharp breath). Null when
  // the browser has heard nothing of its pain.
  function strain(state, body, now, bloodPm, k = DEFAULTS) {
    if (!state.bodies.has(body)) return null;
    if (surging(state, body, now)) return 1;
    const p = Math.min(1, level(state, body, now, k) / STRAIN_FULL);
    const b = Number.isFinite(bloodPm) ? Math.min(1, Math.max(0, (1000 - bloodPm) / 750)) : 0;
    return Math.max(p, b);
  }

  // A step's pace while surging: × (1 + boost).
  const pace = (state, body, now, k = DEFAULTS) => (surging(state, body, now) ? 1 + k.boostPm / 1000 : 1);

  return { knobs, DEFAULTS, create, take, level, wear, surging, crashing, flinches, crashes, tired, shake, strain, pace };
})();
