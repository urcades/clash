// Weather, slice 6: cold (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 9), the browser's side. The server keeps each body's chill
// (cold.rs: the `warmth` frame, per mille of a deadly chill, its rate and
// the air the body is in); the page tells it what only the page sees (a
// `warm` line: the hour, and per body its soak, the wind at it, fire near
// it, its effort, a roof over it) and does what the chill does to a body,
// one rule for the player and the clone. Never a meter or a number: the
// body shivers (pose, voice, a shaking aim), its skin goes pale and blue
// (hands, feet and face first), its breath shows in cold air, it tires and
// slows, and very cold it stumbles. Pure but for the state it keeps.
//
//   Cold.DEFAULTS, Cold.knob(k, key, value) → whether it was one (`cold.*`:
//     the stage lines and the browser's own)
//   Cold.make() → C
//   Cold.take(C, rows, now): the `warmth` frame (Net's: body → { chill
//     (per mille), rate (per mille a minute), air (tenths of a °C) })
//   Cold.chill(C, id, now) → 0..1 (counted on from the frame by its rate)
//   Cold.airOf(C, id) → the air at body `id` (°C), or null when not known
//   Cold.stages(chill, k) → { shiver, tired, numb } (each 0..1: how deep
//     past its line) and `hands` (as the server's: the shiver's depth)
//   Cold.effort(C, id, doing, speed, dt) → 0..1: what body `id` is doing,
//     eased over EFFORT_S (Wind.step's `doing`; speed m/s)
//   Cold.heat(lights, p, aflame) → the fire's heat at p (units: about a
//     brazier at arm's length is about 0.8, at 1.6 m 0.45, a torch in
//     the hand about 1; FireLight.gather's lights), 3 aflame
//   Cold.wet(soak, wading, snow, shin) → 0..2: the soak (Rain's), the water
//     over the feet (m), the loose snow at them (m, against `shin` m)
//   Cold.line(hour, rows) → the `warm` line ([{ id, wet, wind, fire,
//     effort, roof }])
//   Cold.windOf(st, k) → Wind.step's `doing.chill`: { drain (whole-body
//     thousandths a second), regen (× its regain) }
//   Cold.shrink(w, st, k): a Wind record's store made smaller while tired
//     (after Wind.setLungs: × 1 − wind_cut × the tired depth)
//   Cold.pace(C, id, st, now, k) → × its speed (tired, and a stumble now)
//   Cold.moveInput(sample, factor, top) → a movement sample capped at
//     `factor` of `top` (m/s)
//   Cold.shake(t, st, k) → a roll of the view (radians): the shiver
//   Cold.look(chill) → 0..1 in steps of LOOK_STEP: the skin's cold
//   Cold.shiverDue(C, id, st, now) → whether a shivering breath is due
//   Cold.breathe(C, id, mouth, phase, air, wind, dt, k): a puff of breath
//     as body `id` breathes out (Wind.breath's phase) in air under
//     `breath_c`; Cold.steam(C, p, wet, heat, dt): wet cloth steaming by a
//     fire; Cold.puffsFrame(C, dt, wind)
//   Cold.instances(C) → the puffs as Debris's instances' extra
//     ([{ p, kind 3, shade (its size) }])
window.Cold = (() => {
  const DEFAULTS = Object.freeze({
    shiver: 0.25, tired: 0.5, numb: 0.75, grip: 0.25,
    shiverWind: 12, regenCut: 0.5, windCut: 0.4, slow: 0.25, aimMrad: 40, stumbleS: 8, breathC: 8,
  });
  const KEYS = {
    "cold.shiver_pm": ["shiver", (v) => clamp01(v / 1e6)],
    "cold.tired_pm": ["tired", (v) => clamp01(v / 1e6)],
    "cold.numb_pm": ["numb", (v) => clamp01(v / 1e6)],
    "cold.grip_pm": ["grip", (v) => clamp01(v / 1e6)],
    "cold.shiver_wind_per_s": ["shiverWind", (v) => Math.max(0, v / 1000)],
    "cold.regen_cut_pm": ["regenCut", (v) => clamp01(v / 1e6)],
    "cold.wind_cut_pm": ["windCut", (v) => clamp01(v / 1e6)],
    "cold.slow_pm": ["slow", (v) => clamp01(v / 1e6)],
    "cold.aim_mrad": ["aimMrad", (v) => Math.max(0, v / 1000)],
    "cold.stumble_s": ["stumbleS", (v) => Math.max(1, v / 1000)],
    "cold.breath_c": ["breathC", (v) => v / 1000],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  function clamp01(x) { return Math.max(0, Math.min(1, Number(x) || 0)); }
  // (feel, not rules) effort eases over this (s); a stumble's length (ms)
  // and how slow it leaves the stride; the skin's cold in steps (each step
  // reshades the body); the shiver's tremble (Hz); a shivering breath's gap
  // (ms, at a full shiver, longer at less)
  const EFFORT_S = 6, STUMBLE_MS = 450, STUMBLE_PACE = 0.3, LOOK_STEP = 0.1, SHAKE_HZ = 9.5;
  const SHIVER_GAP_MS = 2600, SHIVER_MORE_MS = 2400;
  // the breath's puffs: how many voxels a breath out, how long one lives
  // (s), how fast it leaves the mouth (m/s), rises (m/s); the most at once
  const PUFF_N = 14, PUFF_GROW = 1.4, PUFF_LIFE = 2.0, PUFF_OUT = 0.45, PUFF_RISE = 0.12, PUFF_MOST = 400;
  const PUFF_OPACITY = 0.75; // (fix 6) a puff's opacity at its thickest, at its heart (mist, not a solid voxel; its edges softer)
  // a fire's heat: a light's power (FireLight's: a torch 2.6, a lamp 3, a
  // block up to 5) over HEAT_POWER is a unit at the flame, falling to
  // nothing at HEAT_REACH + power × HEAT_PER metres
  const HEAT_POWER = 2.0, HEAT_REACH = 1.0, HEAT_PER = 1.0, AFLAME = 3;

  function make() {
    return { bodies: new Map(), effort: new Map(), shiverAt: new Map(), stumble: new Map(), breath: new Map(), puffs: [] };
  }
  function take(C, rows, now) {
    const seen = new Set();
    for (const [id, r] of rows) {
      seen.add(id);
      C.bodies.set(id, { chill: r.chill / 1000, rate: r.rate / 1000 / 60000, air: r.air / 10, at: now });
    }
    for (const id of [...C.bodies.keys()]) if (!seen.has(id)) C.bodies.delete(id);
  }
  function chill(C, id, now) {
    const r = C.bodies.get(id);
    if (!r) return 0;
    return clamp01(r.chill + r.rate * Math.min(5000, Math.max(0, now - r.at)));
  }
  const airOf = (C, id) => { const r = C.bodies.get(id); return r ? r.air : null; };
  const past = (x, line) => (x > line ? Math.min(1, (x - line) / Math.max(1e-3, 1 - line)) : 0);
  function stages(c, k = DEFAULTS) {
    const shiver = past(c, k.shiver);
    return { chill: c, shiver, tired: past(c, k.tired), numb: past(c, k.numb), hands: shiver };
  }

  function effort(C, id, doing, speed, dt) {
    const d = doing || {};
    const want = d.dashing || d.swinging || d.holding ? 1 : d.swimming ? 0.9 : d.running ? 0.75
      : Math.min(0.4, Math.max(0, (Number(speed) || 0) / 4) * 0.5) + (d.guarding ? 0.15 : 0);
    const was = C.effort.get(id) || 0;
    const t = Math.max(0, Math.min(0.25, Number(dt) || 0));
    const e = was + (want - was) * Math.min(1, t / EFFORT_S);
    C.effort.set(id, e);
    return e;
  }
  function heat(lights, p, aflame) {
    if (aflame) return AFLAME;
    let h = 0;
    if (!p || !lights) return 0;
    for (const L of lights) {
      if (!L || !L.p || !(L.power > 0)) continue;
      const reach = HEAT_REACH + L.power * HEAT_PER;
      const d = Math.hypot(L.p[0] - p[0], L.p[1] - p[1], L.p[2] - p[2]);
      if (d >= reach) continue;
      const f = 1 - d / reach;
      h += (L.power / HEAT_POWER) * f * f;
    }
    return Math.min(2.5, h);
  }
  function wet(soak, wading, snow, shin) {
    const w = clamp01(soak);
    const water = Math.max(0, Number(wading) || 0);
    const legs = water > 0 ? Math.min(1, water / 1.0) + (water > 1.2 ? 1 : 0) : 0;
    const drift = snow > 0 ? Math.min(0.3, (0.3 * snow) / Math.max(0.05, shin || 0.4)) : 0;
    return Math.min(2, Math.max(w, legs, drift) + 0.25 * Math.min(w, legs));
  }
  function line(hour, rows) {
    const h = Math.max(0, Math.min(2400, Math.round(((Number(hour) || 0) % 24) * 100)));
    const n = (x, most) => Math.max(0, Math.min(most, Math.round(Number(x) || 0)));
    const parts = rows.map((r) => `${r.id} ${n(r.wet * 1000, 2000)} ${n(r.wind * 1000, 1500)} ${n(r.fire * 1000, 5000)} ${n(r.effort * 1000, 1000)} ${r.roof ? 1 : 0}`);
    return parts.length ? `warm ${h} ${parts.join(" ")}` : null;
  }

  const windOf = (st, k = DEFAULTS) => (st && st.shiver > 0 ? { drain: st.shiver * k.shiverWind, regen: 1 - st.shiver * k.regenCut } : null);
  // (a share of the store, not of the lungs: Wind.capacity counts each
  // thousandth of lung lost many times over)
  function shrink(w, st, k = DEFAULTS) {
    if (!w || !st || !(st.tired > 0)) return w;
    w.capacity = Math.round(w.capacity * (1 - k.windCut * st.tired));
    w.wind = Math.min(w.wind, w.capacity);
    return w;
  }
  function pace(C, id, st, now, k = DEFAULTS) {
    let f = st && st.tired > 0 ? 1 - k.slow * st.tired : 1;
    if (st && st.numb > 0) {
      let s = C.stumble.get(id);
      if (!s) C.stumble.set(id, (s = { until: 0, next: now + k.stumbleS * 1000 * (0.5 + Math.random()) / st.numb }));
      if (now >= s.next) { s.until = now + STUMBLE_MS; s.next = now + k.stumbleS * 1000 * (0.5 + Math.random()) / Math.max(0.05, st.numb); }
      if (now < s.until) f *= STUMBLE_PACE;
    } else C.stumble.delete(id);
    return f;
  }
  function moveInput(sample, factor, top) {
    if (!(factor < 1)) return sample;
    const cap = Math.max(0, top * factor), was = sample.cap === undefined ? Infinity : sample.cap;
    return { ...sample, cap: Math.min(was, cap) };
  }
  const shake = (t, st, k = DEFAULTS) => (st && st.shiver > 0 ? ((st.shiver * k.aimMrad) / 1000) * (0.55 * Math.sin(2 * Math.PI * SHAKE_HZ * t) + 0.45 * Math.sin(2 * Math.PI * SHAKE_HZ * 1.37 * t + 2.1)) : 0);
  const look = (c) => Math.round(clamp01((c - 0.1) / 0.8) / LOOK_STEP) * LOOK_STEP;
  function shiverDue(C, id, st, now) {
    if (!st || !(st.shiver > 0)) { C.shiverAt.delete(id); return false; }
    const at = C.shiverAt.get(id);
    if (at === undefined) { C.shiverAt.set(id, now + 600 + Math.random() * 1200); return false; }
    if (now < at) return false;
    C.shiverAt.set(id, now + (SHIVER_GAP_MS + SHIVER_MORE_MS * Math.random()) / (0.4 + 0.6 * st.shiver));
    return true;
  }

  // ---- breath and steam: small voxel puffs (cosmetic, the page's own) ----
  function puff(C, p, v, life, size) {
    if (C.puffs.length >= PUFF_MOST) C.puffs.shift();
    C.puffs.push({ p: p.slice(), v, life, age: 0, size, turn: Math.random() * 1.57 });
  }
  function breathe(C, id, mouth, phase, air, facing, dt, k = DEFAULTS) {
    const was = C.breath.get(id);
    C.breath.set(id, phase);
    if (!mouth || !Number.isFinite(phase) || air === null || !(air < k.breathC) || was === undefined) return;
    // breathed out as the phase passes half (Wind.breath: 0.5 breathed in)
    if (!(was < 0.5 && phase >= 0.5)) return;
    const cold = Math.min(1, (k.breathC - air) / 12);
    const n = Math.max(2, Math.round(PUFF_N * (0.4 + 0.6 * cold)));
    const f = facing || [0, 0, 1];
    for (let i = 0; i < n; i++) {
      const s = PUFF_OUT * (0.6 + 0.6 * Math.random());
      puff(C, [mouth[0] + f[0] * 0.06, mouth[1] - 0.02, mouth[2] + f[2] * 0.06],
        [f[0] * s + (Math.random() - 0.5) * 0.3, PUFF_RISE * Math.random() - 0.05, f[2] * s + (Math.random() - 0.5) * 0.3],
        PUFF_LIFE * (0.6 + 0.6 * Math.random()) * (0.6 + 0.4 * cold), 0.8 + 0.5 * Math.random());
    }
  }
  function steam(C, p, wetness, h, dt) {
    if (!p || !(wetness > 0.25) || !(h > 0.25)) return;
    const n = wetness * Math.min(1.5, h) * 10 * Math.max(0, Math.min(0.1, dt));
    if (Math.random() >= n) return;
    puff(C, [p[0] + (Math.random() - 0.5) * 0.35, p[1] + Math.random() * 0.6, p[2] + (Math.random() - 0.5) * 0.35], [(Math.random() - 0.5) * 0.05, 0.25 + 0.15 * Math.random(), (Math.random() - 0.5) * 0.05], 1.6 + Math.random(), 0.8);
  }
  function puffsFrame(C, dt, wind) {
    const t = Math.max(0, Math.min(0.1, Number(dt) || 0));
    const w = wind || [0, 0, 0];
    for (let i = C.puffs.length - 1; i >= 0; i--) {
      const q = C.puffs[i];
      q.age += t;
      if (q.age >= q.life) { C.puffs.splice(i, 1); continue; }
      // slowed by the air, carried toward the wind, rising a little as it warms
      const drag = Math.min(1, t * 2.2);
      q.v[0] += (w[0] * 0.6 - q.v[0]) * drag; q.v[2] += (w[2] * 0.6 - q.v[2]) * drag;
      q.v[1] += (0.08 - q.v[1]) * drag;
      q.p[0] += q.v[0] * t; q.p[1] += q.v[1] * t; q.p[2] += q.v[2] * t;
    }
  }
  function instances(C) {
    // a puff spreads as it goes (up to PUFF_GROW its size) and thins away
    // (fix 6, 2026-12-09: mist: its size kept to the end, its opacity,
    // carried in `pitch`, faint at first and fading as it rises and spreads)
    return C.puffs.map((q) => {
      const u = q.age / q.life;
      return { p: q.p, kind: 3, shade: q.size * (0.7 + PUFF_GROW * u), yaw: q.turn || 0, pitch: PUFF_OPACITY * Math.min(1, q.age * 10 + 0.3) * (1 - u) };
    });
  }

  return { DEFAULTS, knob, make, take, chill, airOf, stages, effort, heat, wet, line, windOf, shrink, pace, moveInput, shake, look, shiverDue, breathe, steam, puffsFrame, instances };
})();
