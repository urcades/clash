// Sound, layer 2: the voice. Turns a description (SoundEvents.describe's)
// into sound with Web Audio synthesis: filtered noise bursts (feet, air,
// flesh, cloth), short pitched resonances (metal, wood), low thumps (bodies,
// the floor). Each sound is placed from the listener (the camera's view
// matrix: left and right, quieter and duller with distance), sent to one
// shared short stone-room echo, and varied a little in pitch, length and
// timing so no two repeats match.
//
// Replacing this file is the whole of the later sound-design pass: it reads
// descriptions and nothing else of the game.
//
// Browsers start audio only after a key or a click: the first one (attach's
// listeners) makes the AudioContext. Before that, and wherever there is no
// AudioContext (node), every call is a silent no-op.
//
// Volume and mute are kept in the browser (localStorage), set from a small
// control in the page's corner and by M (mute).
//
// (The sound pass, slice 1: the groundwork, docs/superpowers/specs/
// 2026-12-08-sound-pass-design.md section 3.)
//   Sound.hold(desc, view) → a handle { update(desc, view), stop(),
//     playing() }: a sound that lasts (a recipe in HELD, per kind, as
//     KINDS' one-shots are, returning its own { update(d), stop() }).
//     update() re-places it and hands the recipe the new facts (and starts
//     it if it could not start before: no audio yet, muted, no room);
//     stop() lets it end as it ends. One-shot `play` is as it was.
//   Priorities: each sound weighs its loudness at the listener times its
//     kind's IMPORTANCE; with MAX_VOICES playing (the background kinds:
//     MAX_VOICES − BACKGROUND_ROOM), a new sound fades the weakest out if
//     it outweighs it STEAL_MARGIN times, else it is not played.
//   setPlace(name): the listener's acoustics (SoundEvents.acousticOf's:
//     ring, room, field), which set the echo (ACOUSTICS) and the place's
//     bed (a held "bed": wind over the field, the ring's room tone).
//   ui(name): the interface layer (UI recipes: click, confirm, refuse,
//     open, close), its own gain and volume, never echoed or placed.
window.Sound = (() => {
  const KEYS = { volume: "duel.sound.volume", muted: "duel.sound.muted", ui: "duel.sound.ui" };
  const DEFAULT_VOLUME = 0.7, DEFAULT_UI_VOLUME = 0.5;
  const MUTE_KEY = "KeyM";
  const MAX_VOICES = 32; // sounds playing at once (the priorities decide which)
  const ECHO = 0.2; // the room echo's share, near (more of it far away)

  // (extra layers) the background layers (drips, rustles, scrapes, the
  // heartbeat, whimpers, breathing) give way first: they take a free voice
  // only while fewer than MAX_VOICES − BACKGROUND_ROOM sounds are playing
  // (past that they must outweigh one, as every sound past MAX_VOICES)
  const BACKGROUND_ROOM = 8;
  // (the sound pass, slice 1) How much each kind matters when voices are
  // short, times its loudness at the listener: a blow, a clash, a shot and
  // a cry above a step, a rustle or a drip. A kind not here weighs
  // DEFAULT_IMPORTANCE; later slices add their kinds' rows here.
  const IMPORTANCE = { blow: 1, clash: 1, shot: 1, voice: 0.9, fall: 0.9, drop: 0.6, swing: 0.6, withdraw: 0.6, breath: 0.6, heartbeat: 0.6,
    swap: 0.5, step: 0.45, scrape: 0.3, rustle: 0.3, drip: 0.2, quiet: 0.35,
    // (slice 2, ranged)
    missile: 0.9, whiz: 0.8, bow: 0.7, throw: 0.6, reload: 0.6, pull: 0.6, fly: 0.6, draw: 0.5, loading: 0.5, pulling: 0.5, windup: 0.4,
    // (slice 3, melee and weapons)
    impact: 0.9, anvil: 0.8, shed: 0.8, damage: 0.7, shove: 0.6, chain: 0.6, flail: 0.5, hone: 0.5,
    // (slice 4, bodies)
    crush: 1, land: 0.8, crack: 0.8, move: 0.4, wrap: 0.4, frame: 0.35,
    // (slice 5, the place: many fires, flames and mechanisms at once must
    // not swamp the mix; fires and flames are background kinds too)
    break: 0.9, rubble: 0.9, splash: 0.8, mech: 0.8, rush: 0.7, fire: 0.7, slip: 0.6, works: 0.5, swim: 0.45, skid: 0.4, blaze: 0.35, flame: 0.3,
    // (slice 6, the ladder and handling: the bell above all but a blow)
    bell: 1, retch: 0.8, wrench: 0.7, terminal: 0.6, pry: 0.6, jump: 0.5, charge: 0.5, handle: 0.45, wheeze: 0.45, gear: 0.4, crouch: 0.3,
    // (weather, slice 2: the rain is a bed, kept: never counted or faded)
    rain: 0.3, snow: 0.3, gale: 0.3, fog: 0.3 }; // (weather, slice 4: the wind, a bed too; slice 5: the fog's)
  const DEFAULT_IMPORTANCE = 0.5;
  // a new sound fades a playing one out only if it weighs this many times
  // more (near equals never trade places), and how fast that one goes (s)
  const STEAL_MARGIN = 2, STEAL_FADE = 0.03;
  // the duller, closer mix (setMuffle): the low-pass's corner at a muffle of
  // 1 (MUFFLE_FLOOR_HZ; open at MUFFLE_OPEN_HZ), the muffle at which the mix
  // is wholly through the low-pass (MUFFLE_FULL_WET: below it the plain mix
  // is crossfaded in, so at 0 it is exactly the plain mix), and how fast it
  // moves (MUFFLE_TC, s: a time constant)
  const MUFFLE_OPEN_HZ = 16000, MUFFLE_FLOOR_HZ = 320, MUFFLE_FULL_WET = 0.25, MUFFLE_TC = 0.35;

  const st = {
    ctx: null, master: null, verb: null, noise: null, bus: null, dry: null, wet: null, mlp: null, muffle: 0,
    volume: DEFAULT_VOLUME, muted: false, playing: new Set(),
    attached: false, control: null,
    // (slice 1) the interface layer's gain and volume; the echoes by place
    // (their returns), the listener's place and its bed (a held sound)
    ui: null, uiVolume: DEFAULT_UI_VOLUME, verbs: null, place: null, bed: null, long: new Map(),
  };

  // ---- kept settings (never throws; nothing kept outside a page) ----
  function storage() {
    try {
      return typeof document !== "undefined" && window.localStorage ? window.localStorage : null;
    } catch {
      return null;
    }
  }
  function readSettings() {
    const s = storage();
    if (!s) return;
    try {
      const v = parseFloat(s.getItem(KEYS.volume));
      if (Number.isFinite(v)) st.volume = clamp01(v);
      const u = parseFloat(s.getItem(KEYS.ui));
      if (Number.isFinite(u)) st.uiVolume = clamp01(u);
      st.muted = s.getItem(KEYS.muted) === "1";
    } catch {
      // defaults
    }
  }
  function saveSettings() {
    const s = storage();
    if (!s) return;
    try {
      s.setItem(KEYS.volume, String(st.volume));
      s.setItem(KEYS.ui, String(st.uiVolume));
      s.setItem(KEYS.muted, st.muted ? "1" : "0");
    } catch {
      // not kept
    }
  }
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  // (a factor within ±`a` of 1, for every sound's small differences)
  const vary = (a) => 1 + (Math.random() * 2 - 1) * a;
  const Ctor = () => (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) || null;
  readSettings();

  // ---- the shared graph ----
  // master → a gentle limiter → the speakers; the echo returns into master
  function build() {
    const AC = Ctor();
    if (!AC) return false;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = level();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -12;
    limit.knee.value = 6;
    limit.ratio.value = 8;
    limit.attack.value = 0.003;
    limit.release.value = 0.15;
    master.connect(limit);
    limit.connect(ctx.destination);
    // (extra layers) every sound but the listener's own (its heartbeat and
    // its voice) comes through `bus`: plain (`dry`) or low-passed (`wet`)
    // into master, crossfaded by setMuffle; at rest dry 1, wet 0
    const bus = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), mlp = ctx.createBiquadFilter();
    bus.gain.value = 1;
    mlp.type = "lowpass";
    mlp.Q.value = 0.6;
    bus.connect(dry);
    dry.connect(master);
    bus.connect(mlp);
    mlp.connect(wet);
    wet.connect(master);
    // (slice 1) the echo, one per acoustic (ACOUSTICS), all fed from
    // `verb` (every sound's send), only the listener's place's returning
    // into the bus; before a place is told, the stone room (as it was)
    const verb = ctx.createGain(), verbs = {};
    verb.gain.value = 1;
    for (const [name, a] of Object.entries(ACOUSTICS)) {
      const conv = ctx.createConvolver();
      conv.buffer = impulse(ctx, a);
      const back = ctx.createGain();
      back.gain.value = name === (st.place || "room") ? a.back : 0;
      verb.connect(conv);
      conv.connect(back);
      back.connect(bus);
      verbs[name] = back;
    }
    const len = Math.floor(ctx.sampleRate * 2), noise = ctx.createBuffer(1, len, ctx.sampleRate), data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    // (slice 1) the interface layer: straight to the limiter, past the
    // world's master (its own volume), the muffle and the echo
    const ui = ctx.createGain();
    ui.gain.value = uiLevel();
    ui.connect(limit);
    Object.assign(st, { ctx, master, verb, verbs, noise, bus, dry, wet, mlp, ui });
    const m = muffleParams(st.muffle);
    dry.gain.value = m.dry;
    wet.gain.value = m.wet;
    mlp.frequency.value = m.hz;
    return true;
  }
  // (slice 1) Each place's echo: `len` s long, its tail dying with time
  // constant `tc` (s), `bright` how much of the top the walls give back (1
  // stone, less soft or open), its early reflections ([ms, gain]: the
  // walls' distances), and `back` its return. The room is the first
  // design's stone room exactly; the ring is the same stone, wider and
  // longer; the field and the open ruin barely answer, short and dull.
  const ACOUSTICS = {
    room: { len: 0.7, tc: 0.13, bright: 0.55, early: [[9, 0.5], [14, 0.35], [21, 0.3], [29, 0.22], [38, 0.15]], back: 1 },
    ring: { len: 1.8, tc: 0.36, bright: 0.5, early: [[18, 0.45], [31, 0.35], [47, 0.3], [66, 0.25], [90, 0.2], [124, 0.14]], back: 1 },
    field: { len: 0.35, tc: 0.06, bright: 0.25, early: [[12, 0.18], [33, 0.08]], back: 0.5 },
  };
  // An echo's impulse: a few early reflections, then a tail dying with
  // `tc`, a little different in each ear.
  function impulse(ctx, a) {
    const rate = ctx.sampleRate, len = Math.floor(rate * a.len), buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        lp += (Math.random() * 2 - 1 - lp) * a.bright; // (stone: bright, a little softened)
        d[i] = lp * Math.exp(-t / a.tc) * (t < 0.008 ? t / 0.008 : 1) * 0.6;
      }
      for (const [ms, g] of a.early) {
        const i = Math.floor(((ms + ch * 2.5) / 1000) * rate);
        if (i < len) d[i] += (Math.random() < 0.5 ? -1 : 1) * g;
      }
    }
    return buf;
  }
  const level = () => (st.muted ? 0 : st.volume * st.volume); // (squared: an even feel along the slider)
  const uiLevel = () => (st.muted ? 0 : st.uiVolume * st.uiVolume);
  function applyLevel() {
    if (st.master) st.master.gain.setTargetAtTime(level(), st.ctx.currentTime, 0.02);
    if (st.ui) st.ui.gain.setTargetAtTime(uiLevel(), st.ctx.currentTime, 0.02);
    showControl();
  }

  // ---- unlock, volume, mute ----
  // Makes (on the first call) and resumes the AudioContext; false where
  // there is none. Call from a key or pointer input.
  function unlock() {
    try {
      if (!st.ctx && !build()) return false;
      if (st.ctx.state === "suspended") {
        const p = st.ctx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }
  const ready = () => !!st.ctx && st.ctx.state === "running";
  const volume = () => st.volume;
  const uiVolume = () => st.uiVolume;
  function setUiVolume(v) {
    if (!Number.isFinite(v)) return;
    st.uiVolume = clamp01(v);
    if (st.uiVolume > 0 && st.muted) st.muted = false;
    saveSettings();
    applyLevel();
  }
  const muted = () => st.muted;
  function setVolume(v) {
    if (!Number.isFinite(v)) return;
    st.volume = clamp01(v);
    if (st.volume > 0 && st.muted) st.muted = false; // (turning it up unmutes)
    saveSettings();
    applyLevel();
  }
  function setMuted(m) {
    st.muted = !!m;
    saveSettings();
    applyLevel();
  }
  const toggleMute = () => setMuted(!st.muted);
  // (extra layers) The duller, closer mix: `a` 0 (open: exactly the plain
  // mix) .. 1 (closed), SoundEvents.muffleOf's. Moves smoothly there
  // (MUFFLE_TC), and lands exactly on it. Not on the listener's own
  // heartbeat or voice; mute and volume (master) are untouched.
  function muffleParams(a) {
    const wet = Math.min(1, a / MUFFLE_FULL_WET);
    return { dry: 1 - wet, wet, hz: MUFFLE_OPEN_HZ * Math.pow(MUFFLE_FLOOR_HZ / MUFFLE_OPEN_HZ, a) };
  }
  function setMuffle(a) {
    if (!Number.isFinite(a)) return;
    a = clamp01(a);
    if (Math.abs(a - st.muffle) < 0.005 && !(a === 0 && st.muffle !== 0)) return;
    st.muffle = a;
    if (!st.ctx) return;
    const now = st.ctx.currentTime, m = muffleParams(a), settle = now + MUFFLE_TC * 6;
    for (const [p, v] of [[st.dry.gain, m.dry], [st.wet.gain, m.wet], [st.mlp.frequency, m.hz]]) {
      if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(now); // (from where it is, not from where it was headed)
      else if (p.cancelScheduledValues) p.cancelScheduledValues(now);
      p.setTargetAtTime(v, now, MUFFLE_TC);
      p.setValueAtTime(v, settle); // (exactly there once settled: open is the plain mix)
    }
  }
  const muffle = () => st.muffle;

  // ---- building blocks ----
  // A voice: one sound's chain, placed (SoundEvents.place) and sent to the
  // echo; `dull` (0..1) takes off more of its top. Its nodes are let go
  // once its last part has ended (`v.end`, set by the parts).
  // (slice 1) `echo` false: no send to the echo (a bed).
  // (carry: a voice's `cap`, the top its distance, walls and weather leave
  // it, and `send`, its echo's share over the plain one)
  const lpHz = (where, dull) => Math.max(400, Math.min(where.cap || Infinity, (16000 / (1 + where.dist * 0.1)) * (1 - 0.35 * where.behind) * (1 - 0.6 * dull)));
  const sendOf = (where) => ECHO * (0.7 + Math.min(where.dist, 10) * 0.08) * (where.send || 1);
  function voice(where, dull = 0, near = false, echo = true) {
    const ctx = st.ctx, at = ctx.currentTime + 0.004 + Math.random() * 0.012;
    const input = ctx.createGain();
    input.gain.value = where.gain;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = lpHz(where, dull);
    lp.Q.value = 0.5;
    input.connect(lp);
    let last = lp, pan = null;
    if (ctx.createStereoPanner) {
      pan = ctx.createStereoPanner();
      pan.pan.value = where.pan;
      lp.connect(pan);
      last = pan;
    }
    last.connect(near ? st.master : st.bus || st.master); // (the listener's own: past the muffle)
    const nodes = [input, lp, last];
    let send = null;
    if (echo) {
      send = ctx.createGain();
      send.gain.value = sendOf(where);
      last.connect(send);
      send.connect(st.verb);
      nodes.push(send);
    }
    return { at, end: at, input, lp, pan, send, dull, nodes };
  }
  // (slice 1) The sounds playing, each an entry { v, weight, bg, gone,
  // onSteal }: counted against MAX_VOICES, the weakest faded out for a
  // weightier one (admit).
  function track(v, weight, bg) {
    const e = { v, weight, bg, gone: false, onSteal: null };
    st.playing.add(e);
    return e;
  }
  // Lets entry `e`'s nodes go (once).
  function finish(e) {
    st.playing.delete(e);
    if (e.gone) return;
    e.gone = true;
    for (const n of e.v.nodes) {
      try {
        n.disconnect();
      } catch {
        // already gone
      }
    }
  }
  // Lets `e` go once its last part has ended (`v.end`).
  function release(e) {
    const ms = Math.max(0, (e.v.end - st.ctx.currentTime + 0.1) * 1000);
    setTimeout(() => finish(e), ms);
  }
  // Fades `e` out quickly (STEAL_FADE) for a weightier sound.
  function steal(e) {
    st.playing.delete(e);
    const g = e.v.input.gain, now = st.ctx.currentTime;
    if (g.cancelScheduledValues) g.cancelScheduledValues(now);
    g.setTargetAtTime(0, now, STEAL_FADE / 3);
    if (e.onSteal) e.onSteal();
    setTimeout(() => finish(e), STEAL_FADE * 2000 + 20);
  }
  // Whether a sound weighing `weight` (a background one: `bg`) may play
  // now, fading the weakest playing out to make room if it must and may.
  function admit(weight, bg) {
    const cap = bg ? MAX_VOICES - BACKGROUND_ROOM : MAX_VOICES;
    if (st.playing.size < cap) return true;
    let weakest = null;
    for (const e of st.playing) if (!weakest || e.weight < weakest.weight) weakest = e;
    if (!weakest || !(weight > weakest.weight * STEAL_MARGIN)) return false;
    steal(weakest);
    return true;
  }
  const importance = (d) => (background(d) && d.kind === "voice" ? IMPORTANCE.quiet : IMPORTANCE[d.kind] ?? DEFAULT_IMPORTANCE);
  // An envelope on a new gain: up to `gain` over `attack` s from `at`, then
  // down to nothing by `at + dur`.
  function envelope(v, at, attack, dur, gain) {
    const g = st.ctx.createGain(), a = Math.min(attack, dur * 0.9);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(v.input);
    v.nodes.push(g);
    v.end = Math.max(v.end, at + dur);
    return g;
  }
  // A burst of filtered noise. `freq` the filter's (a number, or a list of
  // [seconds after `at`, Hz] points to sweep through), `type` its kind.
  function noise(v, { delay = 0, dur, type = "bandpass", freq, q = 1, gain, attack = 0.003 }) {
    const ctx = st.ctx, at = v.at + delay;
    const src = ctx.createBufferSource();
    src.buffer = st.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    if (Array.isArray(freq)) {
      f.frequency.setValueAtTime(freq[0][1], at);
      for (const [s, hz] of freq.slice(1)) f.frequency.exponentialRampToValueAtTime(hz, at + s);
    } else f.frequency.value = freq;
    src.connect(f);
    f.connect(envelope(v, at, attack, dur, gain));
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.05);
    v.nodes.push(src, f);
  }
  // A pitched tone gliding from `freq` to `to` (a thump: a low sine falling
  // fast; a ring: a steady partial dying away).
  function tone(v, { delay = 0, dur, type = "sine", freq, to = freq, glide = dur * 0.6, gain, attack = 0.002 }) {
    const ctx = st.ctx, at = v.at + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, at + glide);
    osc.connect(envelope(v, at, attack, dur, gain));
    osc.start(at);
    osc.stop(at + dur + 0.05);
    v.nodes.push(osc);
  }

  // A metal's ring: a few inharmonic partials (a bar's: 1, 2.76, 5.4,
  // 8.93) from `f0`, each dying at its own rate within `decay` s; `n` of
  // them (fewer: duller), `gain` the first's.
  const RING = [[1, 1, 1], [2.76, 0.6, 0.67], [5.4, 0.35, 0.45], [8.93, 0.2, 0.28]];
  function ring(v, { delay = 0, f0, decay, gain, n = 4 }) {
    for (const [ratio, g, k] of RING.slice(0, n)) if (f0 * ratio < 16000) tone(v, { delay, dur: Math.max(0.02, decay * k * vary(0.15)), freq: f0 * ratio * vary(0.01), gain: gain * g * vary(0.15), attack: 0.001 });
  }
  // (slice 3) How hard each material is to the ear: how much of the other
  // item's ring it lets live (steel on wood: the steel barely rings).
  const HARD = { steel: 1, iron: 0.8, wood: 0.35, leather: 0.12, padding: 0.06, flesh: 0.08, stone: 0.9, timber: 0.4, earth: 0.1, bone: 0.5, glass: 0.9 };
  const hardOf = (m) => HARD[family(m)] ?? 1;
  // (the sound pass, slice 1: open lists) Each material SoundEvents passes
  // as the family it sounds as: the place's own names as their matter
  // (flag, cobble, ashlar, rock stone; grass and the floor earth; plank
  // timber; rope and cloth soft), the rest as themselves.
  const FAMILY = { steel: "steel", sawatsa: "steel", iron: "iron", wood: "wood", leather: "leather", padding: "padding", flesh: "flesh",
    stone: "stone", timber: "timber", earth: "earth", bone: "bone", glass: "glass",
    flag: "stone", cobble: "stone", ashlar: "stone", rock: "stone", wall: "stone", ice: "stone", coal: "stone", spikes: "iron",
    grass: "earth", floor: "earth", plank: "timber", rope: "padding", cloth: "padding" };
  const family = (m) => (m ? FAMILY[m] || null : null);
  // an item's material as the item recipes hear it: timber as wood, earth soft
  const asItem = (m) => { const f = family(m); return f === "timber" ? "wood" : f === "earth" ? "padding" : f; };
  // the matter a blow with no body's tissue meets as the place (strike)
  const MATTER = new Set(["stone", "timber", "earth", "glass", "bone"]);
  // Sawatsa (high jade) sings: over what a steel one would sound, a clear
  // bell's note and its fifth, long in dying. Heard when it lands.
  const LANDS = new Set(["blow", "clash", "impact", "scrape", "drop", "swap"]);
  const sings = (d) => LANDS.has(d.kind) && [d.material, d.own, ...(Array.isArray(d.items) ? d.items.map((i) => i && i.material) : [])].includes("sawatsa");
  function chime(v, d) {
    const soft = d.kind === "swap" || d.kind === "scrape" ? 0.3 : 1, f0 = 1180 * vary(0.03);
    for (const [ratio, g, dur] of [[1, 1, 1.9], [1.5, 0.45, 1.4], [2.76, 0.25, 0.7]]) tone(v, { delay: 0.004, dur: dur * vary(0.1), freq: f0 * ratio, gain: 0.05 * soft * g * vary(0.1), attack: 0.002 });
  }
  // A weight in grams as 0..1 against `ref` (half at `ref`); 0.5 unknown.
  const heft = (g, ref) => (Number.isFinite(g) && g > 0 ? g / (g + ref) : 0.5);

  // ---- one function per kind ----
  // A footfall: a scuff on stone and a soft heel thump; a run's harder,
  // sharper and a touch louder. Kept quiet: steps must not dominate.
  // (slice 3) The weight on the foot (`weight`, 1 plain: a landing, a
  // dash, a crouch, a limp's good foot more) makes the thump heavier and
  // lower; a crouched step's scuff is lower; a landing adds the second
  // foot and the body settling; the limping foot drags (a scuff, no tread).
  function step(v, d) {
    const run = !!d.running, w = Math.min(2.2, Number.isFinite(d.weight) && d.weight > 0 ? d.weight : 1);
    if (d.drag) {
      noise(v, { dur: 0.12 * vary(0.2), freq: [[0, 700 * vary(0.15)], [0.12, 500]], q: 0.9, gain: 0.05 * vary(0.2), attack: 0.02 });
      tone(v, { delay: 0.05, dur: 0.05 * vary(0.15), freq: 95 * vary(0.1), to: 50, gain: 0.025 * vary(0.2) });
      return;
    }
    // (weather, slice 3) snow under the foot takes the scuff and softens the thump
    const hush = d.snow > 0.01 ? 1 - Math.min(0.85, d.snow / 0.08) : 1;
    noise(v, { dur: (run ? 0.05 : 0.07) * vary(0.2), freq: (run ? 1500 : 950) * (d.crouched ? 0.8 : 1) * vary(0.15), q: 1.1, gain: (run ? 0.11 : 0.06) * (0.8 + 0.2 * w) * hush * vary(0.2) });
    tone(v, { dur: 0.08 * (0.9 + 0.12 * w) * vary(0.15), freq: (115 / Math.pow(w, 0.3)) * vary(0.1), to: 55 / Math.pow(w, 0.2), gain: (run ? 0.09 : 0.055) * Math.pow(w, 1.1) * (0.4 + 0.6 * hush) * vary(0.2) });
    if (d.landing) {
      tone(v, { delay: (0.03 + Math.random() * 0.03), dur: 0.09 * vary(0.15), freq: 100 * vary(0.1), to: 48, gain: 0.06 * vary(0.2) });
      noise(v, { delay: 0.02, dur: 0.08 * vary(0.2), type: "lowpass", freq: 450 * vary(0.15), q: 0.7, gain: 0.04 * vary(0.2), attack: 0.01 });
    }
    stepExtras(v, d, run, w);
  }
  // (the sound pass, slice 4) What a step carries besides the foot: the
  // armour on the body (plate a small clank and its plates shifting, mail a
  // jingle; louder running), a pack's knock now and then, the water the
  // foot goes into (a splash by its depth: a slosh to the shin, a heavy
  // wade past the knee), and what walks (a skeleton's foot a bare bone
  // tap and its frame clicking; an automaton's a metal clank and a whir).
  function stepExtras(v, d, run, w) {
    const r = run ? 1.4 : 1;
    if (d.armour === "plate") {
      ring(v, { delay: 0.01 + Math.random() * 0.02, f0: (520 + Math.random() * 260) * vary(0.05), decay: 0.07, gain: 0.006 * r * vary(0.3), n: 2 });
      noise(v, { delay: 0.005, dur: 0.04 * vary(0.2), freq: 3200 * vary(0.15), q: 2.2, gain: 0.012 * r * vary(0.3), attack: 0.002 });
    } else if (d.armour === "mail") {
      clicks(v, { delay: 0.01, n: 4 + Math.round(3 * Math.random()), gap: 0.012, spread: 0.8, freq: 4200, gain: 0.01 * r });
    }
    if (d.pack && Math.random() < 0.4) tone(v, { delay: 0.04 + Math.random() * 0.03, dur: 0.04 * vary(0.2), type: "triangle", freq: 260 * vary(0.15), to: 180, gain: 0.012 * r * vary(0.3), attack: 0.003 });
    if (d.depth > 0.02) {
      const k = Math.min(1, d.depth / 0.6), dur = (0.12 + 0.25 * k) * vary(0.15);
      noise(v, { dur, freq: [[0, (1500 - 500 * k) * vary(0.15)], [dur, 700]], q: 0.8, gain: (0.03 + 0.07 * k) * r * vary(0.2), attack: 0.01 + 0.03 * k });
      noise(v, { delay: 0.01, dur: dur * 0.8, type: "lowpass", freq: 380, q: 1, gain: 0.04 * k * vary(0.2), attack: 0.02 });
      clicks(v, { delay: dur * 0.3, n: 3 + Math.round(4 * k), gap: 0.025, spread: 0.8, freq: 2200, gain: 0.008 + 0.01 * k });
    }
    if (d.pool) {
      // (weather, slice 7) a pool of blood (ooze, vomit) underfoot: a wet
      // smack and the sole pulling off it, tacky; oil: a slick smear, a
      // hiss with no grip in it. Deeper, fuller and lower.
      const k = Math.min(1, (d.poolDepth || 0) / 0.02), oil = d.pool === "oil", thick = d.pool === "ooze" ? 0.7 : 1;
      if (oil) {
        noise(v, { dur: 0.09 * vary(0.2), freq: [[0, 2600 * vary(0.15)], [0.09, 1400]], q: 1.2, gain: (0.02 + 0.02 * k) * r * vary(0.2), attack: 0.006 });
        noise(v, { delay: 0.02, dur: 0.06, type: "lowpass", freq: 500, q: 1, gain: 0.015 * (0.5 + k) * vary(0.2), attack: 0.01 });
      } else {
        noise(v, { dur: 0.05 * vary(0.2), type: "lowpass", freq: (650 - 200 * k) * thick * vary(0.15), q: 2.5, gain: (0.04 + 0.04 * k) * r * vary(0.2), attack: 0.004 });
        noise(v, { delay: 0.008, dur: 0.035 * vary(0.2), freq: 1700 * thick * vary(0.2), q: 2, gain: (0.015 + 0.015 * k) * r * vary(0.2), attack: 0.003 });
        clicks(v, { delay: 0.07 + 0.03 * Math.random(), n: 2 + Math.round(2 * k), gap: 0.018, spread: 0.7, freq: 1200 * thick, gain: 0.008 + 0.008 * k, dur: 0.012 });
      }
    }
    if (d.snow > 0.01) {
      // (weather, slice 3) snow: loose, a soft crunch, longer and lower the
      // deeper the foot goes; packed, a dry squeak and a short creak
      const k = Math.min(1, d.snow / 0.4), p = Math.max(0, Math.min(1, d.packed || 0)), dur = (0.1 + 0.18 * k) * vary(0.15);
      noise(v, { dur, freq: [[0, (1900 - 700 * k) * vary(0.12)], [dur, 900 - 300 * k]], q: 0.9, gain: (0.035 + 0.03 * k) * (1 - 0.6 * p) * r * vary(0.2), attack: 0.012 + 0.02 * k });
      clicks(v, { delay: 0.005, n: 4 + Math.round(6 * k), gap: dur / (6 + 6 * k), spread: 0.9, freq: 2600 - 900 * k, gain: (0.012 + 0.008 * k) * (1 - 0.5 * p) * r, dur: 0.006 });
      noise(v, { delay: 0.01, dur: dur * 0.8, type: "lowpass", freq: 320, q: 0.8, gain: 0.03 * k * vary(0.2), attack: 0.02 });
      if (p > 0.2) {
        tone(v, { delay: 0.01, dur: 0.06 * vary(0.2), type: "triangle", freq: (900 + 500 * Math.random()) * vary(0.05), to: 1300 + 400 * Math.random(), gain: 0.012 * p * r * vary(0.3), attack: 0.008 });
        clicks(v, { delay: 0.03, n: 3, gap: 0.012, spread: 0.5, freq: 1800, gain: 0.008 * p * r, dur: 0.005 });
      }
    }
    if (d.creature === "skeleton") {
      tone(v, { dur: 0.025 * vary(0.2), type: "triangle", freq: 900 * vary(0.12), to: 650, gain: 0.02 * r * vary(0.2), attack: 0.001 });
      clicks(v, { delay: 0.015, n: 2 + Math.round(2 * Math.random()), gap: 0.02, freq: 2400, gain: 0.008 * r });
    } else if (d.creature === "automaton") {
      ring(v, { delay: 0.005, f0: 260 * vary(0.06), decay: 0.06, gain: 0.012 * Math.min(1.6, w) * vary(0.2), n: 2 });
      tone(v, { dur: 0.08, type: "triangle", freq: 700 * vary(0.1), to: 900, gain: 0.004 * r, attack: 0.01 });
    }
  }
  // A swing's whoosh as the blade moves (after its windup): air rising and
  // falling; heavier, longer and lower for a heavy or charged swing.
  // (the sound pass, slice 3) By the weapon's row when it is known
  // (whoosh): its length, weight, how it is swung and how fast.
  function swing(v, d) {
    const weight = Math.min(1, (d.heavy ? 0.6 : 0) + (d.charge || 0) * 0.5 + (Number.isFinite(d.weight) ? 0.3 * heft(d.weight, 2500) : 0));
    if (d.stage === "windup") {
      // drawn back: a soft, low stir of cloth and air, well under the swing itself
      noise(v, { dur: (0.11 + 0.05 * weight) * vary(0.15), type: "lowpass", freq: (420 - 120 * weight) * vary(0.15), q: 0.7, gain: 0.022 * vary(0.2), attack: 0.04 });
      return;
    }
    if (d.stage === "active") {
      // let go: the blade's whoosh, now, the loudest part of a swing
      if (Number.isFinite(d.length) && d.length > 0) return whoosh(v, d, 0, 1);
      const dur = (0.2 + 0.14 * weight) * vary(0.12), lo = (720 - 320 * weight) * vary(0.12), hi = lo * (2.2 - 0.3 * weight);
      noise(v, { dur, freq: [[0, lo], [dur * 0.4, hi], [dur, lo * 0.7]], q: 1.4, gain: (0.15 + 0.1 * weight) * vary(0.15), attack: dur * 0.4 });
      return;
    }
    const delay = Math.min(0.6, Math.max(0, (d.windupMs || 0) / 1000)) * vary(0.05);
    if (Number.isFinite(d.length) && d.length > 0) return whoosh(v, d, delay, 0.7);
    const dur = (0.2 + 0.14 * weight) * vary(0.12), lo = (720 - 320 * weight) * vary(0.12), hi = lo * (2.2 - 0.3 * weight);
    noise(v, { delay, dur, freq: [[0, lo], [dur * 0.45, hi], [dur, lo * 0.7]], q: 1.4, gain: (0.1 + 0.07 * weight) * vary(0.15), attack: dur * 0.45 });
  }
  // (slice 3) A swing's whoosh from its row: a fist's short whiff of cloth;
  // a thrust's short push of air (point first: little sweep, a quick rise,
  // a cloth snap); a dagger's or a short blade's quick high flick; a
  // sword's narrow hiss, brighter and shorter the faster it goes; a great
  // weapon's slow heavy rush (lower, broader, longer, with a low roar
  // under it); a flail's head a lower, broader whirr. Louder with the
  // charge and the speed. `level` scales it all (a delayed whoosh, 0.7).
  const WHOOSH_LEVEL = 1;
  function whoosh(v, d, delay, level) {
    const L = Math.max(0.1, Math.min(2.6, d.length / 1000)), w = heft(d.weight, 1500), c = d.charge || 0;
    const sp = Number.isFinite(d.speed) && d.speed > 0 ? d.speed : 8, fast = Math.max(0.4, Math.min(1.5, sp / 10));
    const g = WHOOSH_LEVEL * level * (1 + 0.35 * c) * (d.heavy ? 1.12 : 1);
    if (d.style === "fists") {
      const dur = 0.11 * vary(0.15);
      noise(v, { delay, dur, type: "lowpass", freq: [[0, 500 * vary(0.1)], [dur, 900]], q: 0.8, gain: 0.07 * g * vary(0.15), attack: dur * 0.3 });
      noise(v, { delay: delay + dur * 0.6, dur: 0.035 * vary(0.2), freq: 1300 * vary(0.15), q: 1, gain: 0.025 * g * vary(0.2), attack: 0.003 });
      return;
    }
    const big = Math.max(0, Math.min(1, (L - 0.45) / 1.1)); // (0: a dagger's, 1: a great weapon's)
    if (d.thrust) {
      // a push: short, point first
      const dur = (0.09 + 0.07 * big + 0.04 * w) * vary(0.12), lo = (420 - 120 * w) * vary(0.12);
      noise(v, { delay, dur, freq: [[0, lo], [dur * 0.3, lo * 1.6], [dur, lo * 0.9]], q: 0.9, gain: (0.08 + 0.06 * w) * fast * g * vary(0.15), attack: dur * 0.2 });
      noise(v, { delay: delay + 0.01, dur: 0.05 * vary(0.2), type: "lowpass", freq: 650 * vary(0.15), q: 1, gain: 0.03 * g * vary(0.2), attack: 0.004 });
      return;
    }
    if (d.style === "dagger" || L < 0.45) {
      // a flick: short and high
      const dur = (0.08 + 0.06 * L) * vary(0.12), lo = 1300 * (0.85 + 0.2 * fast) * vary(0.1);
      noise(v, { delay, dur, freq: [[0, lo], [dur * 0.4, lo * 2.3], [dur, lo * 1.2]], q: 2.4, gain: 0.08 * fast * g * vary(0.15), attack: dur * 0.35 });
      return;
    }
    if (d.style === "flail") {
      // the head round on its chain: a lower, broader whirr
      const dur = (0.2 + 0.1 * w) * vary(0.12), lo = (380 - 120 * w) * (0.85 + 0.2 * fast) * vary(0.1);
      noise(v, { delay, dur, freq: [[0, lo], [dur * 0.45, lo * 1.9], [dur, lo * 0.8]], q: 1.2, gain: (0.11 + 0.07 * w) * fast * g * vary(0.15), attack: dur * 0.45 });
      return;
    }
    // a blade's arc: a sword's hiss to a great weapon's rush
    const dur = (0.16 + 0.2 * big + 0.08 * w) * (1.25 - 0.3 * Math.min(1, fast)) * vary(0.1);
    const lo = (950 - 480 * big - 180 * w) * (0.8 + 0.25 * fast) * vary(0.1), hi = lo * (2.5 - 0.9 * big);
    noise(v, { delay, dur, freq: [[0, lo], [dur * 0.45, hi], [dur, lo * 0.7]], q: 2.2 - 1.4 * big, gain: (0.11 + 0.06 * w) * (0.7 + 0.35 * fast) * g * vary(0.15), attack: dur * 0.42 });
    // a long thin blade's edge sings faintly at the swing's quickest
    if (big < 0.6) noise(v, { delay: delay + dur * 0.3, dur: dur * 0.3, freq: hi * 1.4 * vary(0.08), q: 9, gain: 0.012 * (1 - big) * fast * g * vary(0.2), attack: dur * 0.12 });
    // a heavy weapon's low roar under its rush
    if (big > 0.35 || w > 0.55) noise(v, { delay, dur: dur * 1.1, type: "lowpass", freq: [[0, 160], [dur * 0.45, 300], [dur * 1.1, 140]], q: 0.8, gain: 0.07 * Math.max(big, w) * g * vary(0.15), attack: dur * 0.45 });
  }
  // A blow, layered from its facts (SoundEvents' blow): the weapon's own
  // contact (a tick for an edge, a stab for a point, a thud for a blunt
  // head) scaled by its momentum; a wet tear scaled by the soft tissue cut
  // (wetter and softer into flesh already opened, a crisp snick through
  // whole skin); bone as a crack (edge, point) or a crunch (crushed), a
  // cluster of clicks when much of it went; crushed flesh as a low
  // squelch; a dull stop when the blade lodged, a little air when it went
  // on through; and a severing's four stages when a piece came off. A
  // blow that cut and crushed nothing is a light, dry contact only. With
  // no tally (not known), the plain fleshy impact of slice 1.
  function blow(v, d) {
    const t = d.tissue;
    if (d.after) return t ? blowAfter(v, d, t) : undefined; // (instant hits, slice 2)
    if (!t) return MATTER.has(family(d.material)) ? strike(v, d, family(d.material)) : plainBlow(v, d);
    // (the sound pass, slice 2) a missile: its meeting with the armour the
    // body wears first; one that met a held thing (heard as it met) or
    // skidded off and did nothing more is that only
    if (d.missile) {
      const nothing = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) + (t.bone || 0) + (t.crushed || 0) === 0 && !d.severed && !(d.pieceVoxels > 0);
      if (d.armour && ((t.armor || 0) > 0 || (nothing && !d.heldMet))) armourStruck(v, d, nothing && !(t.armor > 0));
      if (nothing && (d.heldMet || d.armour)) return;
    } else {
      // (slice 3) a swing's or a live weapon's on armour, by what the
      // armour did where it was met: plate cut a clang, dented a dull
      // thunk, untouched a bright glancing ring (it turned the blow); mail
      // a jingling crunch; padding and cloth muffled. A body's own shell
      // (an automaton's armour tissue) is plate.
      const nothing = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) + (t.bone || 0) + (t.crushed || 0) === 0 && !d.severed && !(d.pieceVoxels > 0);
      const armour = d.armour || ((t.armor || 0) > 0 ? "plate" : null);
      const met = (d.armourCut || 0) + (d.dent || 0) + (t.armor || 0);
      if (d.stomp) stomped(v, d);
      if (armour && (met > 0 || nothing)) {
        armourStruck(v, { ...d, armour }, !(met > 0));
        if (d.down) floored(v, d);
        if (nothing) return;
      }
    }
    const contact = d.contact || (d.blunt ? "blunt" : "edge"), blunt = contact === "blunt", point = contact === "point";
    // momentum, 0..1: the server's units (a light sword ~90, a heavy two-
    // handed mace ~1050, less when winded or hurt); without it, the charge
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.25 + 0.35 * (d.charge || 0);
    const soft = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) * 1.5;
    const bone = (t.bone || 0), crushed = (t.crushed || 0), crushedBone = (t.crushedBone || 0);
    const severed = !!d.severed || d.pieceVoxels > 0;
    if (soft + bone + crushed === 0 && !severed) {
      if (d.down && !d.missile) floored(v, d);
      return graze(v, contact, m);
    }
    // (slice 3) a finishing blow on a body lying on the floor: it is
    // driven into it (a floor thud by the blow's own weight)
    if (d.down && !d.missile && !d.armour && !((t.armor || 0) > 0)) floored(v, d);
    const before = d.partBefore || "intact", opened = before !== "intact";
    // 1. the weapon's own contact, in the striking part's material and by
    // its weight (slice 3): an iron head thuds lower and gives a short dull
    // ring, a wooden shaft knocks, a glove's padding only thumps; a steel
    // edge or point ticks, with a faint shiver of the blade
    const mt = asItem(d.material), wt = heft(d.weight, 1200), metal = mt === "steel" || mt === "iron", padded = mt === "leather" || mt === "padding" || mt === "flesh";
    if (blunt) {
      tone(v, { dur: (0.12 + 0.1 * m) * (0.9 + 0.2 * wt) * vary(0.12), freq: (100 - 25 * m) * (1.15 - 0.3 * wt) * vary(0.1), to: 42, gain: (0.12 + 0.22 * m) * (0.85 + 0.3 * wt) * vary(0.12) });
      noise(v, { dur: 0.06 * vary(0.2), type: "lowpass", freq: (padded ? 420 : 700) * vary(0.2), q: 0.8, gain: (0.06 + 0.1 * m) * vary(0.15) });
      if (metal) ring(v, { f0: (mt === "iron" ? 820 : 1100) * (1.1 - 0.3 * wt) * vary(0.06), decay: 0.07 + 0.06 * m, gain: (0.02 + 0.025 * m) * vary(0.2), n: 3 });
      else if (mt === "wood" || mt === "bone" || mt === "stone") tone(v, { dur: 0.04 * vary(0.2), type: "triangle", freq: (mt === "bone" ? 760 : mt === "stone" ? 420 : 520) * vary(0.1), to: 380, gain: (0.035 + 0.04 * m) * vary(0.2), attack: 0.001 });
    } else {
      noise(v, { dur: (point ? 0.014 : 0.022) * vary(0.2), freq: (point ? 3200 : 2400) * vary(0.15), q: point ? 3 : 2, gain: (0.04 + 0.07 * m) * vary(0.2) });
      tone(v, { dur: (0.07 + 0.05 * m) * vary(0.15), freq: 120 * (1.1 - 0.2 * wt) * vary(0.1), to: 50, gain: (0.06 + 0.12 * m) * (0.85 + 0.3 * wt) * vary(0.15) });
      if (metal) ring(v, { delay: 0.004, f0: (1900 - 600 * wt) * vary(0.05), decay: 0.12 + 0.08 * m, gain: (0.008 + 0.012 * m) * vary(0.2), n: 3 });
    }
    // 2. the tear through soft tissue
    const wet = 1 - Math.exp(-soft / 30);
    let tearDur = 0;
    if (soft > 0) {
      if (!opened && (t.skin || 0) > 0 && !blunt) noise(v, { dur: 0.012 * vary(0.2), type: "highpass", freq: 3200 * vary(0.1), q: 0.7, gain: (0.03 + 0.04 * m) * vary(0.2) });
      tearDur = (point ? 0.05 + 0.1 * wet : 0.06 + 0.18 * wet) * (opened ? 1.25 : 1) * vary(0.12);
      tear(v, { delay: 0.006, dur: tearDur, level: (0.05 + 0.13 * wet) * (opened ? 0.85 : 1), freq: (point ? 650 : 950) * (opened ? 0.7 : 1), grains: Math.round(4 + 14 * wet), point });
    }
    // (the sound pass, slice 4) what the struck body bleeds: an
    // automaton's oil hissing and spitting from the cut; an undead's ooze,
    // a thick, slow squelch
    if (d.creature === "automaton" && (soft > 0 || severed)) hissSpit(v, { delay: 0.02 + tearDur * 0.5, level: 0.025 + 0.03 * m });
    else if (d.creature === "undead" && soft > 0) noise(v, { delay: 0.01 + tearDur * 0.5, dur: (0.15 + 0.1 * wet) * vary(0.15), type: "lowpass", freq: [[0, 420], [0.2, 220]], q: 2.5, gain: (0.04 + 0.04 * wet) * vary(0.2), attack: 0.02 });
    // 3. bone
    const bonesHit = bone + crushedBone;
    if (bonesHit > 0) bones(v, { delay: 0.012 + tearDur * 0.35, edge: !blunt && bone >= crushedBone, many: bonesHit, m });
    // (slice 2) a round through bone: fragments thrown on with it
    if (bonesHit > 0 && d.missile === "round") clicks(v, { delay: 0.02 + tearDur * 0.4, n: Math.min(10, 3 + bonesHit), gap: 0.008, spread: 0.9, freq: 3400, gain: 0.02 + 0.02 * m });
    // 4. crushed flesh
    if (crushed - crushedBone > 0) noise(v, { delay: 0.008, dur: (0.08 + 0.06 * Math.min(1, crushed / 40)) * vary(0.15), type: "lowpass", freq: 380 * vary(0.15), q: 1.2, gain: (0.05 + 0.08 * Math.min(1, crushed / 40)) * vary(0.15), attack: 0.006 });
    // 5. lodged: a dull stop; or on through: a little air after it
    if (d.stopped && !blunt) {
      const at = 0.01 + tearDur * 0.8;
      tone(v, { delay: at, dur: 0.07 * vary(0.15), freq: 75 * vary(0.1), to: 38, gain: (0.09 + 0.1 * m) * vary(0.15) });
      noise(v, { delay: at, dur: 0.03 * vary(0.2), type: "lowpass", freq: 500 * vary(0.15), q: 0.9, gain: 0.05 * vary(0.2) });
    } else if (Number.isFinite(d.left) && d.left > 0) {
      const l = d.left / (d.left + 300), dur = (0.08 + 0.1 * l) * vary(0.15), f = 900 * vary(0.15);
      noise(v, { delay: 0.01 + tearDur * 0.6, dur, freq: [[0, f * 1.3], [dur, f * 0.7]], q: 1.2, gain: 0.04 * l * vary(0.2), attack: dur * 0.2 });
    }
    // 6. a piece came off
    if (severed) sever(v, d, { after: 0.01 + tearDur, soft, bone: bonesHit, blunt });
  }
  // (instant hits, slice 2) A blow already heard at contact (its weapon's
  // contact, the tear through the flesh it met first, the armour it met),
  // its reply's part: only what the server's tally adds, layers 3 to 6 of
  // `blow` (bone, crushed flesh, lodged or on through, a piece off), at
  // once; nothing when it adds none of them.
  function blowAfter(v, d, t) {
    const contact = d.contact || (d.blunt ? "blunt" : "edge"), blunt = contact === "blunt";
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.25 + 0.35 * (d.charge || 0);
    const soft = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) * 1.5;
    const bone = t.bone || 0, crushed = t.crushed || 0, crushedBone = t.crushedBone || 0, bonesHit = bone + crushedBone;
    const severed = !!d.severed || d.pieceVoxels > 0;
    if (bonesHit > 0) bones(v, { delay: 0, edge: !blunt && bone >= crushedBone, many: bonesHit, m });
    if (bonesHit > 0 && d.missile === "round") clicks(v, { delay: 0.008, n: Math.min(10, 3 + bonesHit), gap: 0.008, spread: 0.9, freq: 3400, gain: 0.02 + 0.02 * m });
    if (crushed - crushedBone > 0) noise(v, { dur: (0.08 + 0.06 * Math.min(1, crushed / 40)) * vary(0.15), type: "lowpass", freq: 380 * vary(0.15), q: 1.2, gain: (0.05 + 0.08 * Math.min(1, crushed / 40)) * vary(0.15), attack: 0.006 });
    if (d.stopped && !blunt && soft + bonesHit > 0) {
      tone(v, { dur: 0.07 * vary(0.15), freq: 75 * vary(0.1), to: 38, gain: (0.09 + 0.1 * m) * vary(0.15) });
      noise(v, { dur: 0.03 * vary(0.2), type: "lowpass", freq: 500 * vary(0.15), q: 0.9, gain: 0.05 * vary(0.2) });
    } else if (Number.isFinite(d.left) && d.left > 0 && soft + bonesHit > 0) {
      const l = d.left / (d.left + 300), dur = (0.08 + 0.1 * l) * vary(0.15), f = 900 * vary(0.15);
      noise(v, { dur, freq: [[0, f * 1.3], [dur, f * 0.7]], q: 1.2, gain: 0.04 * l * vary(0.2), attack: dur * 0.2 });
    }
    if (severed) sever(v, d, { after: 0, soft, bone: bonesHit, blunt });
  }
  // (the sound pass, slice 1) A blow on matter, not a body (a round
  // meeting the place; later an arrow or a thrown thing): stone a hard
  // crack with chips falling after it, and a ricochet's whine when it
  // glanced off; timber a hollow thunk with a splinter or two; earth a dull
  // thud and a spray of dirt; glass a bright ring and a tinkle; bone a dry
  // crack. By its momentum when known, else its charge.
  function strike(v, d, fam) {
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.3 + 0.3 * (d.charge || 0);
    if (fam === "stone") {
      noise(v, { dur: 0.012 * vary(0.2), type: "highpass", freq: 3000 * vary(0.1), q: 0.7, gain: (0.12 + 0.1 * m) * vary(0.15), attack: 0.0005 });
      tone(v, { dur: 0.05 * vary(0.2), type: "triangle", freq: 700 * vary(0.1), to: 420, gain: (0.06 + 0.05 * m) * vary(0.2), attack: 0.001 });
      tone(v, { dur: 0.06 * vary(0.15), freq: 160 * vary(0.1), to: 80, gain: (0.05 + 0.06 * m) * vary(0.2) });
      clicks(v, { delay: 0.03, n: 4 + Math.round(5 * m), gap: 0.03, spread: 0.8, freq: 2600, gain: 0.025 + 0.02 * m });
      if (d.ricochet) {
        const dur = 0.25 * vary(0.2);
        tone(v, { delay: 0.01, dur, freq: 2800 * vary(0.1), to: 1300, glide: dur, gain: 0.025 * vary(0.2), attack: 0.01 });
        noise(v, { delay: 0.01, dur, freq: [[0, 3500], [dur, 1500]], q: 6, gain: 0.03 * vary(0.2), attack: 0.01 });
      }
    } else if (fam === "timber") {
      tone(v, { dur: 0.09 * vary(0.15), type: "triangle", freq: 260 * vary(0.1), to: 150, gain: (0.09 + 0.07 * m) * vary(0.15), attack: 0.001 });
      noise(v, { dur: 0.05 * vary(0.2), type: "lowpass", freq: 900 * vary(0.15), q: 1, gain: (0.06 + 0.05 * m) * vary(0.15) });
      clicks(v, { delay: 0.01, n: 2 + Math.round(3 * m), gap: 0.012, freq: 1800, gain: 0.02 + 0.02 * m });
      // (slice 2) a round gone on through the plank: it splinters out the far side
      if (d.through) {
        noise(v, { delay: 0.012, dur: 0.03, type: "highpass", freq: 2200 * vary(0.1), q: 0.8, gain: 0.05 + 0.03 * m, attack: 0.001 });
        clicks(v, { delay: 0.015, n: 4 + Math.round(4 * m), gap: 0.01, spread: 0.8, freq: 2400, gain: 0.02 + 0.015 * m });
      }
    } else if (fam === "earth") {
      tone(v, { dur: 0.1 * vary(0.15), freq: 95 * vary(0.1), to: 45, gain: (0.1 + 0.08 * m) * vary(0.15) });
      noise(v, { dur: 0.08 * vary(0.2), type: "lowpass", freq: 420 * vary(0.15), q: 0.8, gain: (0.07 + 0.05 * m) * vary(0.15) });
      noise(v, { delay: 0.02, dur: 0.18 * vary(0.2), freq: [[0, 1600], [0.18, 700]], q: 0.7, gain: (0.02 + 0.02 * m) * vary(0.2), attack: 0.02 });
    } else if (fam === "glass") {
      ring(v, { f0: 2600 * vary(0.08), decay: 0.25, gain: 0.04 + 0.03 * m, n: 4 });
      clicks(v, { delay: 0.01, n: 6 + Math.round(6 * m), gap: 0.018, spread: 0.9, freq: 5000, gain: 0.02 + 0.02 * m });
    } else bones(v, { edge: !d.blunt, many: 0, m });
  }
  // The slice-1 blow, kept for a blow whose tally is not known.
  function plainBlow(v, d) {
    const c = d.charge || 0, blunt = !!d.blunt, heavy = (blunt ? 1.25 : 1) * (1 + 0.5 * c);
    tone(v, { dur: (0.13 + 0.07 * c) * (blunt ? 1.3 : 1) * vary(0.12), freq: (blunt ? 95 : 130) * vary(0.1), to: 45, gain: 0.2 * heavy * vary(0.12) });
    noise(v, { dur: (0.08 + 0.05 * c) * vary(0.15), type: "lowpass", freq: (blunt ? 650 : 1200) * vary(0.2), q: 0.8, gain: 0.15 * heavy * vary(0.15), attack: 0.004 });
    if (!blunt) noise(v, { dur: 0.025 * vary(0.2), freq: 2400 * vary(0.15), q: 2, gain: 0.06 * vary(0.2) });
  }
  // A blow that cut and crushed nothing: a light, dry contact (a tap, a
  // glancing tick); never a heavy hit.
  function graze(v, contact, m) {
    if (contact === "blunt") tone(v, { dur: 0.05 * vary(0.2), freq: 160 * vary(0.1), to: 90, gain: (0.04 + 0.04 * m) * vary(0.2) });
    else noise(v, { dur: 0.018 * vary(0.2), freq: 2000 * vary(0.15), q: 1.5, gain: (0.025 + 0.03 * m) * vary(0.2) });
    noise(v, { dur: 0.03 * vary(0.2), type: "bandpass", freq: 1300 * vary(0.2), q: 0.8, gain: (0.02 + 0.02 * m) * vary(0.2) });
  }
  // A wet tear: `grains` short bursts of band-passed noise strewn through
  // `dur`, each a little lower and wetter than the last, over a soft wet
  // bed; a point's is shorter and sinks (a plunge).
  function tear(v, { delay = 0, dur, level, freq, grains, point = false }) {
    noise(v, { delay, dur, type: "lowpass", freq: [[0, freq * 1.6], [dur, freq * (point ? 0.5 : 0.8)]], q: 1.1, gain: level * 0.6, attack: Math.min(0.01, dur * 0.2) });
    for (let i = 0; i < grains; i++) {
      const at = delay + (i / grains) * dur * 0.9 + Math.random() * dur * 0.05;
      noise(v, { delay: at, dur: (0.008 + Math.random() * 0.014), freq: freq * (1.3 - 0.6 * (i / grains)) * vary(0.25), q: 1.6, gain: level * (0.5 + Math.random() * 0.6) * (1 - 0.4 * (i / grains)), attack: 0.002 });
    }
  }
  // Bone: an edge's sharp crack (a bright snap and a falling knock), or a
  // crush's duller crunch (a few low grinding bursts); much bone adds a
  // short cluster of splintering clicks.
  function bones(v, { delay = 0, edge, many, m }) {
    if (edge) {
      noise(v, { delay, dur: 0.012 * vary(0.2), type: "highpass", freq: 2600 * vary(0.1), q: 0.7, gain: (0.08 + 0.08 * m) * vary(0.15), attack: 0.001 });
      tone(v, { delay, dur: 0.035 * vary(0.2), type: "triangle", freq: 1700 * vary(0.12), to: 800, glide: 0.03, gain: (0.04 + 0.05 * m) * vary(0.2), attack: 0.001 });
    } else {
      for (let i = 0; i < 4; i++) noise(v, { delay: delay + i * 0.014 * vary(0.3), dur: 0.02 * vary(0.25), freq: 850 * vary(0.25), q: 2, gain: (0.05 + 0.06 * m) * vary(0.2), attack: 0.002 });
      tone(v, { delay, dur: 0.06 * vary(0.15), freq: 220 * vary(0.1), to: 90, gain: (0.04 + 0.05 * m) * vary(0.2) });
    }
    if (many >= 6) clicks(v, { delay: delay + 0.015, n: Math.min(8, 2 + Math.floor(many / 4)), gap: 0.012, freq: edge ? 3000 : 1800, gain: 0.03 + 0.03 * m });
  }
  // A short cluster of small clicks (splinters, droplets): `n` of them,
  // about `gap` s apart (spread), at about `freq`.
  function clicks(v, { delay = 0, n, gap, spread = 0.6, freq, gain, dur = 0.006 }) {
    let at = delay;
    for (let i = 0; i < n; i++) {
      noise(v, { delay: at, dur: dur * vary(0.3), freq: freq * vary(0.3), q: 3, gain: gain * (0.4 + Math.random() * 0.6), attack: 0.001 });
      at += gap * (1 + (Math.random() * 2 - 1) * spread);
    }
  }
  // A piece coming off, in four stages after the blow's own (`after` s):
  // the cut (a further wet tear, longer with more soft tissue); the bone
  // (a crack or crunch with splintering clicks); the parting (a brief low
  // pop with a wet tail); the spatter (a scatter of small droplet ticks).
  // Larger pieces are fuller and slower. Its landing is the `drop` sound.
  function sever(v, d, { after, soft, bone, blunt }) {
    const size = Math.min(1, Math.sqrt((d.pieceShare || 0) * 6)), wet = 1 - Math.exp(-soft / 30);
    let at = after;
    // 1. the cut
    const cutDur = (0.07 + 0.2 * wet + 0.08 * size) * vary(0.12);
    tear(v, { delay: at, dur: cutDur, level: 0.06 + 0.08 * wet, freq: 760, grains: Math.round(5 + 12 * wet) });
    at += cutDur * 0.7;
    // 2. the bone
    if (bone > 0 || size > 0.3) {
      bones(v, { delay: at, edge: !blunt, many: 0, m: 0.4 + 0.4 * size });
      clicks(v, { delay: at + 0.01, n: 3 + Math.round(4 * size), gap: 0.01, freq: blunt ? 1700 : 2800, gain: 0.025 + 0.02 * size });
      at += 0.05;
    }
    // 3. the parting
    tone(v, { delay: at, dur: (0.06 + 0.04 * size) * vary(0.15), freq: (170 - 50 * size) * vary(0.1), to: 55, gain: (0.08 + 0.08 * size) * vary(0.15), attack: 0.003 });
    noise(v, { delay: at + 0.01, dur: (0.18 + 0.15 * size) * vary(0.15), type: "lowpass", freq: [[0, 900], [0.25, 350]], q: 1.4, gain: (0.04 + 0.04 * size) * vary(0.2), attack: 0.01 });
    at += 0.05;
    // 4. the spatter
    clicks(v, { delay: at, n: Math.round(8 + 12 * size * vary(0.2)), gap: 0.022, spread: 0.9, freq: 3800, gain: 0.012 + 0.012 * size, dur: 0.005 });
  }

  // ---- the body's own voice: formant synthesis, non-verbal ----
  // A voice: a glottal source (a sawtooth, its pitch gliding along
  // `contour`, with a little vibrato on a long cry) and breath (noise, by
  // `breathy`) through three band-passed formants (gliding from `vowel`
  // to `to`), under an envelope. The player's and the clone's throats
  // differ a little (pitch and formant scale), and every utterance is
  // varied.
  const THROATS = { player: { f0: 128, fmt: 1 }, clone: { f0: 104, fmt: 0.9 }, other: { f0: 116, fmt: 0.95 } };
  const VOWELS = { ah: [760, 1220, 2550], uh: [560, 1050, 2400], eh: [620, 1750, 2600], oh: [520, 880, 2450], hh: [700, 1300, 2600],
    ae: [700, 1650, 2500], ih: [400, 2000, 2700], oo: [380, 900, 2300] };
  // (the sound pass, slice 4) The woman's vowels. Not the man's scaled as
  // one (that is a man's voice sped up): each of his vowels moved formant
  // by formant by the ratio of women's to men's average formants for that
  // vowel in Peterson and Barney's measurements (1952; F1 F2 F3, women /
  // men, Hz: ɑ 850/730 1220/1090 2810/2440, ʌ 760/640 1400/1190 2780/2390,
  // ɛ 610/530 2330/1840 2990/2480, ɔ 590/570 920/840 2710/2410, æ 860/660
  // 2050/1720 2850/2410, ɪ 430/390 2480/1990 3070/2550, u 370/300 950/870
  // 2670/2240). Front vowels' second formant moves most (about a quarter),
  // back vowels' first least: a shorter tract, its throat shorter still
  // against its mouth. (ah ɑ, uh and hh ʌ, eh ɛ, oh ɔ, ae æ, ih ɪ, oo u)
  const PB_RATIO = {
    ah: [850 / 730, 1220 / 1090, 2810 / 2440], uh: [760 / 640, 1400 / 1190, 2780 / 2390], hh: [760 / 640, 1400 / 1190, 2780 / 2390],
    eh: [610 / 530, 2330 / 1840, 2990 / 2480], oh: [590 / 570, 920 / 840, 2710 / 2410], ae: [860 / 660, 2050 / 1720, 2850 / 2410],
    ih: [430 / 390, 2480 / 1990, 3070 / 2550], oo: [370 / 300, 950 / 870, 2670 / 2240],
  };
  const VOWELS_F = Object.fromEntries(Object.entries(VOWELS).map(([k, f]) => [k, f.map((hz, i) => Math.round(hz * PB_RATIO[k][i]))]));
  const VOWEL_KEY = new Map(Object.entries(VOWELS).map(([k, f]) => [f, k]));
  // (slice 4) Each kind's and sex's throat over the speaker's own (THROATS:
  // the player's and the clone's man's pitch and size, as before):
  //   f0, fmt   × the man's pitch and formant scale
  //   vowels    its vowel table (the woman's VOWELS_F)
  //   rise, fall  its contours' rises (above the pitch it starts from) and
  //             falls taken to this power: hers rise further and fall less
  //             (her endings stay up, her cries peak higher); the orc's
  //             and the undead's the other way (flat, sinking)
  //   tilt      the source's top (× f0, a low-pass): hers has fewer upper
  //             harmonics (a softer, more sinusoidal glottal pulse)
  //   air, asp  more breath under the voice, and aspiration high up (hers:
  //             her folds never quite close)
  //   onset, tail  a breathier start (her attack × this), and a breath
  //             after the voice stops
  //   grit      a sub-harmonic growl and a rough, slow shake (the orc)
  //   vib       the vibrato's rate; bright the scream's piercing band
  const KINDS_OF_THROAT = {
    man: { f0: 1, fmt: 1, vowels: VOWELS, rise: 1, fall: 1, tilt: 0, air: 0, asp: 0, onset: 1, tail: 0, grit: 0, vib: 5.5, bright: 3400 },
    woman: { f0: 1.72, fmt: 1, vowels: VOWELS_F, rise: 1.14, fall: 0.72, tilt: 11, air: 0.18, asp: 0.6, onset: 1.35, tail: 1, grit: 0, vib: 6.2, bright: 4100 },
    orc: { f0: 0.66, fmt: 0.82, rise: 0.85, fall: 1.15, tilt: 0, air: -0.08, asp: 0, onset: 0.8, tail: 0, grit: 0.55, vib: 4.6, bright: 2800 },
    undead: { f0: 0.76, fmt: 0.92, rise: 0.6, fall: 1.25, tilt: 14, air: 0.3, asp: 0.2, onset: 1.6, tail: 0, grit: 0.3, vib: 3.5, bright: 3000 },
  };
  // The throat a voice speaks with: its speaker's (the player's, the
  // clone's), as its kind and sex make it. A woman of another kind (an orc,
  // the undead) keeps her own vowels and contours with her kind's size and
  // grit. The man's is exactly the first design's.
  function throatOf(d) {
    const base = THROATS[d.speaker] || THROATS.other;
    const female = d.sex === "female" || d.creature === "woman";
    const sex = female ? KINDS_OF_THROAT.woman : KINDS_OF_THROAT.man;
    const kind = d.creature === "orc" || d.creature === "undead" ? KINDS_OF_THROAT[d.creature] : null;
    if (!kind) return { ...sex, f0: base.f0 * sex.f0, fmt: base.fmt * sex.fmt };
    // (a woman of a kind: her sex's pitch a little above the kind's, her table)
    return { ...kind, vowels: sex.vowels || VOWELS, rise: female ? 1 : kind.rise, fall: female ? 0.85 : kind.fall, f0: base.f0 * kind.f0 * (female ? 1.55 : 1),
      fmt: base.fmt * kind.fmt * (female ? 1.05 : 1), tilt: female ? sex.tilt : kind.tilt, air: kind.air + (female ? 0.12 : 0), asp: Math.max(kind.asp, female ? 0.4 : 0), tail: female ? 0.6 : 0,
      bright: female ? 3600 : kind.bright };
  }
  // (VOICE_LEVEL: every utterance's loudness; with BODY_LEVEL below, the
  // figures to tune the bodies' own sounds by ear. The owner found the first
  // pass far too quiet, 2026-11-18)
  const VOICE_LEVEL = 10;
  function vocal(v, { delay = 0, throat, dur, contour, vowel, to = vowel, breathy, gain: asked, attack = 0.015, vibrato = 0, choke = false, rough = 0, bright = 0, hold = 0 }) {
    const ctx = st.ctx, at = v.at + delay, end = at + dur, gain = asked * VOICE_LEVEL;
    const sc = throat.fmt * vary(0.04), f0 = throat.f0 * vary(0.07);
    // (slice 4) the throat's own: its vowels, contours, onset and grit
    const table = throat.vowels;
    const own = (x) => (table && VOWEL_KEY.has(x) ? table[VOWEL_KEY.get(x)] : x);
    vowel = own(vowel);
    to = own(to);
    const rise = throat.rise ?? 1, fall = throat.fall ?? 1, base = contour[0][1];
    const pitch = (r) => (rise === 1 && fall === 1 ? r : r >= base ? base * Math.pow(r / base, rise) : base * Math.pow(r / base, fall));
    attack *= throat.onset ?? 1;
    const grit = throat.grit || 0;
    if (grit > 0) rough = Math.max(rough, grit * 0.55);
    const mix = ctx.createGain();
    mix.gain.value = 1;
    const env = envelope(v, at, attack, dur, gain);
    // (a scream is held at full voice for `hold` of its length before it
    // dies away, not fading from its first instant)
    if (hold > 0) {
      const a = Math.min(attack, dur * 0.9);
      env.gain.cancelScheduledValues(at + a);
      env.gain.setValueAtTime(Math.max(0.0002, gain), at + a);
      env.gain.setValueAtTime(Math.max(0.0002, gain), at + Math.max(a, dur * hold));
      env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    }
    v.nodes.push(mix);
    // rough: the tearing of a scream, the whole voice shaken 50 to 90 times
    // a second, and its pitch unsteady (slice 4: a growl's slower, 28 to 40)
    if (rough > 0) {
      const am = ctx.createOscillator(), depth = ctx.createGain(), lo = grit > 0 ? 28 : 55, span = grit > 0 ? 12 : 35;
      am.type = "sawtooth";
      am.frequency.setValueAtTime((lo + span * Math.random()), at);
      am.frequency.linearRampToValueAtTime((lo + span * Math.random()), end);
      depth.gain.value = 0.55 * rough;
      am.connect(depth);
      depth.connect(mix.gain);
      am.start(at);
      am.stop(end + 0.05);
      v.nodes.push(am, depth);
    }
    // the source: a sawtooth along the contour ([fraction of dur, × f0])
    // (slice 4: its top taken off by the throat's tilt: hers softer)
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f0 * pitch(contour[0][1]), at);
    for (const [s, r] of contour.slice(1)) osc.frequency.exponentialRampToValueAtTime(f0 * pitch(r), at + s * dur);
    const voiced = ctx.createGain();
    voiced.gain.value = Math.max(0.0001, 1 - 0.85 * breathy);
    let into = voiced;
    if (throat.tilt > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 0.6;
      lp.frequency.value = Math.min(9000, f0 * pitch(base) * throat.tilt * (1 + 1.5 * bright));
      lp.connect(voiced);
      into = lp;
      v.nodes.push(lp);
    }
    osc.connect(into);
    voiced.connect(mix);
    osc.start(at);
    osc.stop(end + 0.05);
    v.nodes.push(osc, voiced);
    // (slice 4) the growl: a square an octave under the voice, beside it
    if (grit > 0) {
      const sub = ctx.createOscillator(), g = ctx.createGain();
      sub.type = "square";
      sub.frequency.setValueAtTime(f0 * pitch(contour[0][1]) * 0.5, at);
      for (const [s, r] of contour.slice(1)) sub.frequency.exponentialRampToValueAtTime(f0 * pitch(r) * 0.5, at + s * dur);
      g.gain.value = 0.4 * grit * (1 - 0.6 * breathy);
      sub.connect(g);
      g.connect(into);
      sub.start(at);
      sub.stop(end + 0.05);
      v.nodes.push(sub, g);
    }
    if (rough > 0) {
      const jit = ctx.createOscillator(), depth = ctx.createGain();
      jit.type = "triangle";
      jit.frequency.value = 17 * vary(0.3);
      depth.gain.value = f0 * contour[0][1] * 0.035 * rough;
      jit.connect(depth);
      depth.connect(osc.frequency);
      jit.start(at);
      jit.stop(end + 0.05);
      v.nodes.push(jit, depth);
    }
    if (vibrato > 0) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = (throat.vib || 5.5) * vary(0.15);
      depth.gain.value = f0 * vibrato;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(at);
      lfo.stop(end + 0.05);
      v.nodes.push(lfo, depth);
    }
    // breath: noise, more of it when winded (slice 4: and by the throat)
    const src = ctx.createBufferSource();
    src.buffer = st.noise;
    src.loop = true;
    const air = ctx.createGain();
    air.gain.value = Math.max(0.05, 0.15 + 0.9 * breathy + (throat.air || 0));
    src.connect(air);
    air.connect(mix);
    src.start(at, Math.random() * 1.5);
    src.stop(end + 0.05);
    v.nodes.push(src, air);
    // (slice 4) aspiration: breath high up, past the formants (hers)
    if (throat.asp > 0) {
      const hp = ctx.createBiquadFilter(), g = ctx.createGain();
      hp.type = "highpass";
      hp.frequency.value = 2600 * sc;
      hp.Q.value = 0.5;
      g.gain.value = 0.05 * throat.asp * (0.6 + breathy);
      src.connect(hp);
      hp.connect(g);
      g.connect(env);
      v.nodes.push(hp, g);
    }
    // the formants, in parallel
    // (bright: a scream's upper formants as loud as its first, and a fourth
    // band high up, the piercing part)
    const weights = [1, 0.5 + 0.5 * bright, 0.22 + 0.5 * bright], qs = [5, 9, 12];
    if (bright > 0) {
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = "bandpass";
      f.Q.value = 6;
      f.frequency.value = (throat.bright || 3400) * sc;
      g.gain.value = 1.6 * bright;
      mix.connect(f);
      f.connect(g);
      g.connect(env);
      v.nodes.push(f, g);
    }
    for (let i = 0; i < 3; i++) {
      const f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = "bandpass";
      f.Q.value = qs[i];
      f.frequency.setValueAtTime(vowel[i] * sc, at);
      if (to !== vowel) f.frequency.exponentialRampToValueAtTime(to[i] * sc, at + dur * 0.8);
      g.gain.value = weights[i] * 3; // (a narrow band passes little: made up here)
      mix.connect(f);
      f.connect(g);
      g.connect(env);
      v.nodes.push(f, g);
    }
    // choked: cut off short at the throat, a quick close before the end
    if (choke) env.gain.setValueAtTime(Math.max(0.0002, gain * 0.3), at + dur * 0.7);
    // (slice 4) her breath after the voice: a short falling "h"
    else if (throat.tail > 0) {
      const t = (0.06 + 0.05 * Math.random()) * (0.7 + breathy);
      noise(v, { delay: delay + dur * 0.82, dur: t, freq: [[0, 2700 * sc], [t, 1500 * sc]], q: 1.1, gain: gain * 0.05 * throat.tail * vary(0.2), attack: t * 0.25 });
    }
  }
  // A body's sound (SoundEvents' voice): an effort's short "hah" at a
  // swing's release (stronger heavy or charged, breathier winded); a hit's
  // choked grunt, a yelp when it took much; a severing's longer cry.
  // Kept under the impacts.
  // (slice 4) A death: a cry cut off short (the head taken), or a failing
  // breath going out, falling in pitch, with a rattle in it; never more
  // than one (main.js), and quieter than the fall it comes with.
  // The effort of a light swing, neither held nor charged: heard on about
  // `chance` of them, at `level` of a full effort's loudness (a "hah" on
  // every light swing wears; heavy and charged swings always have it).
  const LIGHT_EFFORT = { chance: 1 / 3, level: 0.35 };
  function utter(v, d) {
    const throat = throatOf(d), breathy = d.breathy || 0;
    let k = d.intensity;
    if (d.gesture === "effort" && d.light && Math.random() >= LIGHT_EFFORT.chance) return;
    // (the sound pass, slice 4) a voice per kind: the skeleton and the
    // automaton have none (their frame speaks), the undead no pain cries
    if (d.creature === "skeleton") return boneVoice(v, d, k);
    if (d.creature === "automaton") return worksVoice(v, d, k);
    if (d.creature === "undead") return undeadVoice(v, d, throat, k, breathy);
    // a cry by pain: what this blow took and how badly hurt the body
    // already is. A severing always screams; a hit screams once the pain
    // is high (a heavy blow, or a lesser one into a maimed body)
    const hurt = d.hurt || 0;
    if (d.gesture === "severed") return scream(v, d, throat, Math.min(1, Math.max(0.55, k) + SCREAM.hurt * hurt), true, breathy);
    if (d.gesture === "hit") {
      const pain = Math.min(1, k + SCREAM.hurt * hurt);
      if (pain >= SCREAM.from) return scream(v, d, throat, (pain - SCREAM.from) / (1 - SCREAM.from), false, breathy);
      k = pain;
    }
    // (extra layers) the other shapes of a cry (shape 1..3; 0 or none is
    // slice 2's, below), and the pleading clone's and the laboured breath
    if (d.shape > 0 && shaped(v, d, throat, k, breathy)) return;
    if (d.gesture === "whimper" || d.gesture === "shiver" || d.gesture === "pant") return breathe(v, d, throat, k, breathy);
    if (d.gesture === "effort") {
      vocal(v, { throat, dur: (0.1 + 0.08 * k) * vary(0.15), contour: [[0, 1.2 + 0.2 * k], [0.4, 1.3 + 0.2 * k], [1, 0.85]], vowel: VOWELS.hh, to: VOWELS.uh,
        breathy: Math.min(1, breathy + 0.2), gain: (0.02 + 0.035 * k) * (d.light ? LIGHT_EFFORT.level : 1) * vary(0.15), attack: 0.012 });
    } else if (d.gesture === "death") {
      if (d.style && DEATHS[d.style]) DEATHS[d.style](v, d, throat, k, breathy);
      else if (d.style === "cut") {
        vocal(v, { throat, dur: (0.12 + 0.08 * k) * vary(0.15), contour: [[0, 1.5], [0.4, 2 + 0.2 * k], [1, 1.9]], vowel: VOWELS.eh, to: VOWELS.ah,
          breathy: Math.min(1, breathy * 0.4 + 0.1), gain: (0.03 + 0.03 * k) * vary(0.12), attack: 0.008, choke: true });
      } else {
        const dur = (0.75 + 0.45 * k) * vary(0.12);
        vocal(v, { throat, dur, contour: [[0, 1.05], [0.3, 0.88], [1, 0.55]], vowel: VOWELS.ah, to: VOWELS.uh,
          breathy: Math.max(0.7, breathy), gain: (0.02 + 0.025 * k) * vary(0.12), attack: 0.07 });
        clicks(v, { delay: dur * 0.3, n: Math.round(6 + 6 * k * vary(0.2)), gap: 0.05, spread: 0.4, freq: 320, gain: 0.01 + 0.01 * k, dur: 0.02 });
      }
    } else if (d.gesture === "hit") {
      const yelp = k >= 0.5;
      vocal(v, { throat, dur: (yelp ? 0.18 + 0.15 * k : 0.1 + 0.08 * k) * vary(0.15),
        contour: yelp ? [[0, 1.5], [0.2, 1.9 + 0.3 * k], [1, 1.2]] : [[0, 1.15], [0.3, 1.05], [1, 0.8]],
        vowel: yelp ? VOWELS.eh : VOWELS.uh, to: yelp ? VOWELS.ah : VOWELS.uh, breathy: Math.min(1, breathy * 0.6 + 0.1),
        gain: (0.025 + 0.045 * k) * vary(0.15), attack: 0.006, choke: !yelp || Math.random() < 0.5 });
    } else if (d.gesture === "severed") {
      vocal(v, { throat, dur: (0.55 + 0.4 * k) * vary(0.12), contour: [[0, 1.4], [0.15, 2 + 0.3 * k], [0.6, 1.8], [1, 1.1]],
        vowel: VOWELS.ah, to: VOWELS.oh, breathy: Math.min(1, breathy * 0.5 + 0.12), gain: (0.04 + 0.04 * k) * vary(0.12), attack: 0.02, vibrato: 0.03 });
    }
  }
  // A scream: the voice thrown far above its speaking pitch (three to five
  // times), held at full voice, rough and piercing, on an open "ae"/"eh".
  // `p` 0..1 how far gone (longer, higher, rougher); `long`: a severing's
  // (a second or more, and sometimes a sobbing breath after), else a hit's
  // short shriek. Four shapes (d.shape), so no two running match: a shriek
  // rising and held; one whose voice cracks upward; a short shriek then a
  // long wail; a howl that starts at the top and falls.
  // (SCREAM: the figures to tune by ear. `from`: the pain at which a hit's
  // cry becomes a scream; `hurt`: how much an already maimed body adds)
  const SCREAM = { from: 0.62, hurt: 0.6, level: [0.055, 0.095], pitch: [3, 4.6], weak: { level: 0.6, pitch: 0.3, len: 0.35, air: 0.4 } };
  function scream(v, d, throat, p, long, breathy) {
    // (carry) a body bled weak can't throw its voice so high or so hard,
    // nor hold it so long: thinner, breathier, shorter
    const weak = d.weak || 0;
    const top = (SCREAM.pitch[0] + (SCREAM.pitch[1] - SCREAM.pitch[0]) * p) * vary(0.06) * (long ? 1 : 0.92) * (1 - SCREAM.weak.pitch * weak);
    const g = (SCREAM.level[0] + (SCREAM.level[1] - SCREAM.level[0]) * p) * (long ? 1 : 0.85) * vary(0.1) * (1 - SCREAM.weak.level * weak);
    const len = (long ? 0.85 + 0.75 * p : 0.32 + 0.35 * p) * vary(0.12) * (1 - SCREAM.weak.len * weak);
    const b = Math.min(1, breathy * 0.3 + 0.12 + SCREAM.weak.air * weak), rough = 0.45 + 0.55 * p, bright = 0.6 + 0.4 * p;
    const s = d.shape || 0, o = { throat, breathy: b, rough, bright, vibrato: long ? 0.04 : 0 };
    if (s === 1) {
      // the voice cracks: up to the top, a break above it, back
      vocal(v, { ...o, dur: len, contour: [[0, top * 0.6], [0.08, top], [0.42, top * 0.97], [0.45, top * 1.32], [0.6, top * 1.28], [0.63, top * 0.98], [1, top * 0.6]],
        vowel: VOWELS.ae, to: VOWELS.eh, gain: g, attack: 0.012, hold: 0.7 });
    } else if (s === 2) {
      const first = (0.14 + 0.08 * p) * vary(0.15);
      vocal(v, { ...o, dur: first, contour: [[0, top * 0.7], [1, top * 1.1]], vowel: VOWELS.eh, gain: g * 0.9, attack: 0.006, hold: 0.8, choke: true });
      vocal(v, { ...o, delay: first + 0.06 * vary(0.2), dur: len, contour: [[0, top * 0.9], [0.12, top * 1.08], [0.6, top * 0.92], [1, top * 0.5]],
        vowel: VOWELS.ae, to: VOWELS.ah, gain: g, attack: 0.015, hold: 0.6 });
    } else if (s === 3) {
      vocal(v, { ...o, dur: len * 1.1, contour: [[0, top * 1.12], [0.3, top], [0.75, top * 0.7], [1, top * 0.4]],
        vowel: VOWELS.eh, to: VOWELS.ah, gain: g, attack: 0.008, hold: 0.55 });
    } else {
      vocal(v, { ...o, dur: len, contour: [[0, top * 0.55], [0.1, top * 0.95], [0.5, top * 1.08], [0.8, top], [1, top * 0.65]],
        vowel: VOWELS.ae, to: VOWELS.ih, gain: g, attack: 0.012, hold: 0.75 });
    }
    // after a severing's scream, often a sobbing, shaking breath out
    if (long && Math.random() < 0.4 + 0.4 * p) {
      const at = len * (s === 2 ? 1.25 : 1) + 0.12 * vary(0.3);
      vocal(v, { delay: at, throat, dur: (0.35 + 0.25 * p) * vary(0.15), contour: [[0, 1.9], [0.3, 1.5], [1, 1.0]], vowel: VOWELS.ah, to: VOWELS.uh,
        breathy: Math.min(1, b + 0.45), gain: g * 0.35, attack: 0.03, vibrato: 0.06, rough: 0.3 });
    }
    return len;
  }
  // (extra layers) A cry's other shapes, so no two in a row match: shape
  // 1..3 of an effort (a sharp "hah", a low push, a clipped "hep"), a hit
  // (a falling groan or a cry breaking, a gasped "ae", a double grunt) and
  // a severing (a rising scream, a broken one, a shriek). Their levels are
  // slice 2's for the gesture. False: no such shape (slice 2's plays).
  function shaped(v, d, throat, k, breathy) {
    const s = d.shape;
    if (d.gesture === "effort") {
      const g = (0.02 + 0.035 * k) * (d.light ? LIGHT_EFFORT.level : 1) * vary(0.15), b = Math.min(1, breathy + 0.2);
      if (s === 1) vocal(v, { throat, dur: (0.08 + 0.05 * k) * vary(0.15), contour: [[0, 1.3 + 0.2 * k], [0.3, 1.45 + 0.2 * k], [1, 0.9]], vowel: VOWELS.hh, to: VOWELS.ah, breathy: b, gain: g, attack: 0.008, choke: true });
      else if (s === 2) vocal(v, { throat, dur: (0.14 + 0.09 * k) * vary(0.15), contour: [[0, 1.0], [0.5, 1.15 + 0.15 * k], [1, 0.8]], vowel: VOWELS.uh, to: VOWELS.oh, breathy: b, gain: g * 0.9, attack: 0.02 });
      else if (s === 3) vocal(v, { throat, dur: (0.07 + 0.04 * k) * vary(0.15), contour: [[0, 1.4 + 0.2 * k], [0.5, 1.6 + 0.2 * k], [1, 1.3]], vowel: VOWELS.eh, to: VOWELS.eh, breathy: b, gain: g, attack: 0.006, choke: true });
      else return false;
      return true;
    }
    if (d.gesture === "hit") {
      const yelp = k >= 0.5, g = (0.025 + 0.045 * k) * vary(0.15), b = Math.min(1, breathy * 0.6 + 0.1);
      if (s === 1) {
        if (yelp) vocal(v, { throat, dur: (0.22 + 0.16 * k) * vary(0.15), contour: [[0, 1.7], [0.25, 2.1 + 0.3 * k], [0.6, 1.5], [1, 1.25]], vowel: VOWELS.ah, to: VOWELS.eh, breathy: b, gain: g, attack: 0.008, vibrato: 0.02 });
        else vocal(v, { throat, dur: (0.2 + 0.12 * k) * vary(0.15), contour: [[0, 1.3], [0.3, 1.2], [1, 0.75]], vowel: VOWELS.oh, to: VOWELS.uh, breathy: b, gain: g * 0.9, attack: 0.015 });
      } else if (s === 2) vocal(v, { throat, dur: (0.12 + 0.1 * k) * vary(0.15), contour: [[0, 1.8 + 0.3 * k], [0.4, 1.3], [1, 0.9]], vowel: VOWELS.ae, to: VOWELS.uh, breathy: Math.min(1, b + 0.15), gain: g, attack: 0.004, choke: true });
      else if (s === 3) {
        const one = (0.07 + 0.04 * k) * vary(0.15);
        vocal(v, { throat, dur: one, contour: [[0, 1.2], [1, 0.95]], vowel: VOWELS.uh, breathy: b, gain: g * 0.85, attack: 0.005, choke: true });
        vocal(v, { delay: one + 0.04 * vary(0.3), throat, dur: one * 1.3, contour: [[0, 1.1 + 0.4 * k], [1, 0.8]], vowel: VOWELS.uh, to: VOWELS.oh, breathy: b, gain: g, attack: 0.005, choke: true });
      } else return false;
      return true;
    }
    if (d.gesture === "severed") {
      const g = (0.04 + 0.04 * k) * vary(0.12), b = Math.min(1, breathy * 0.5 + 0.12);
      if (s === 1) vocal(v, { throat, dur: (0.7 + 0.4 * k) * vary(0.12), contour: [[0, 1.5], [0.25, 2.2 + 0.3 * k], [0.7, 2.0], [1, 1.2]], vowel: VOWELS.ae, to: VOWELS.uh, breathy: b, gain: g, attack: 0.03, vibrato: 0.05 });
      else if (s === 2) {
        const first = (0.12 + 0.06 * k) * vary(0.15);
        vocal(v, { throat, dur: first, contour: [[0, 1.6], [1, 2.0 + 0.2 * k]], vowel: VOWELS.ah, breathy: b, gain: g * 0.8, attack: 0.01, choke: true });
        vocal(v, { delay: first + 0.07 * vary(0.2), throat, dur: (0.5 + 0.35 * k) * vary(0.12), contour: [[0, 2.0 + 0.2 * k], [0.4, 1.7], [1, 1.0]], vowel: VOWELS.oh, to: VOWELS.uh, breathy: Math.min(1, b + 0.1), gain: g, attack: 0.02, vibrato: 0.04 });
      } else if (s === 3) vocal(v, { throat, dur: (0.5 + 0.3 * k) * vary(0.12), contour: [[0, 1.8], [0.2, 2.6 + 0.3 * k], [0.7, 2.2], [1, 1.4]], vowel: VOWELS.eh, to: VOWELS.ih, breathy: b, gain: g * 0.85, attack: 0.015, vibrato: 0.035 });
      else return false;
      return true;
    }
    return false;
  }
  // (extra layers) Breath and whimpers, never words: the pleading clone's
  // whimper (a thin, trembling high "ih→uh", a little broken) and shaky
  // breath (three to five stuttering breathy pulls); and laboured breathing
  // that carries on at low wind (a breath in, rising, or out, falling, all
  // air), by its intensity. Far quieter than a cry or the gasp.
  const PLEAD_LEVEL = 0.022, PANT_LEVEL = [0.006, 0.022];
  function breathe(v, d, throat, k, breathy) {
    if (d.gesture === "whimper") {
      const dur = (0.25 + 0.2 * Math.random()) * vary(0.1);
      vocal(v, { throat, dur, contour: [[0, 1.9], [0.3, 2.25], [0.7, 1.9], [1, 1.5]], vowel: VOWELS.ih, to: VOWELS.uh, breathy: Math.max(0.45, breathy), gain: PLEAD_LEVEL * (0.7 + 0.5 * k) * vary(0.2), attack: 0.04, vibrato: 0.07 });
      if (Math.random() < 0.5) vocal(v, { delay: dur + 0.08 * vary(0.3), throat, dur: dur * 0.6, contour: [[0, 1.8], [1, 1.4]], vowel: VOWELS.ih, to: VOWELS.oo, breathy: Math.max(0.55, breathy), gain: PLEAD_LEVEL * 0.6 * vary(0.2), attack: 0.03, vibrato: 0.08 });
    } else if (d.gesture === "shiver") {
      let at = 0;
      for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
        const dur = (0.09 + 0.05 * Math.random()) * vary(0.15);
        vocal(v, { delay: at, throat, dur, contour: [[0, 1.4], [1, 1.5]], vowel: VOWELS.hh, to: VOWELS.ih, breathy: 0.95, gain: PLEAD_LEVEL * 0.7 * (1 - 0.1 * i) * vary(0.25), attack: dur * 0.4 });
        at += dur + 0.025 * vary(0.5);
      }
    } else {
      const g = (PANT_LEVEL[0] + (PANT_LEVEL[1] - PANT_LEVEL[0]) * k) * vary(0.15);
      if (d.inhale) vocal(v, { throat, dur: (0.22 + 0.12 * k) * vary(0.12), contour: [[0, 1], [1, 1.1]], vowel: VOWELS.hh, to: VOWELS.ih, breathy: 1, gain: g * 0.75, attack: 0.08 });
      else vocal(v, { throat, dur: (0.28 + 0.14 * k) * vary(0.12), contour: [[0, 1.1], [1, 0.9]], vowel: VOWELS.hh, to: VOWELS.uh, breathy: Math.max(0.85, breathy), gain: g, attack: 0.04 });
    }
  }

  // ---- (the sound pass, slice 4) deaths by cause, and the other kinds' voices ----
  // A death by its cause (SoundEvents.deathOf's style), in the dying
  // body's own throat: bled out, a long breath going out and fading, then
  // one or two shallower ones, no rattle; drowned, choked gasps with
  // bubbles; smoke, coughing that ends in a choke; burning, a cry breaking
  // into short gasps. Quieter than the fall it comes with.
  const DEATHS = {
    bled(v, d, throat, k, breathy) {
      const dur = (1.0 + 0.4 * k) * vary(0.12);
      vocal(v, { throat, dur, contour: [[0, 1.0], [0.5, 0.86], [1, 0.62]], vowel: VOWELS.hh, to: VOWELS.uh, breathy: Math.max(0.88, breathy), gain: (0.016 + 0.014 * k) * vary(0.12), attack: 0.12 });
      let at = dur + 0.45 * vary(0.2);
      for (let i = 0, n = 1 + (Math.random() < 0.6 ? 1 : 0); i < n; i++) {
        const t = (0.45 - 0.12 * i) * vary(0.15);
        vocal(v, { delay: at, throat, dur: t, contour: [[0, 0.95], [1, 0.7]], vowel: VOWELS.hh, to: VOWELS.uh, breathy: 1, gain: (0.009 - 0.003 * i) * vary(0.15), attack: t * 0.4 });
        at += t + 0.6 * vary(0.25);
      }
    },
    drowned(v, d, throat, k, breathy) {
      let at = 0;
      for (let i = 0, n = 2 + Math.floor(Math.random() * 2); i < n; i++) {
        const t = (0.1 + 0.05 * Math.random()) * vary(0.15);
        vocal(v, { delay: at, throat, dur: t, contour: [[0, 1.5], [1, 1.8]], vowel: VOWELS.ae, to: VOWELS.uh, breathy: Math.min(1, breathy + 0.3), gain: (0.02 + 0.015 * k) * (1 - 0.2 * i) * vary(0.15), attack: 0.01, choke: true });
        gurgle(v, { delay: at + t * 0.5, dur: 0.18 * vary(0.2), level: 0.03 + 0.02 * k, bright: true });
        at += t + 0.22 * vary(0.3);
      }
      gurgle(v, { delay: at, dur: 0.7 * vary(0.2), level: 0.025, bright: true });
    },
    smoke(v, d, throat, k, breathy) {
      let at = 0;
      for (let i = 0, n = 3 + Math.floor(Math.random() * 2); i < n; i++) {
        const t = (0.08 + 0.04 * Math.random()) * vary(0.15);
        noise(v, { delay: at, dur: t * 0.6, freq: 1100 * vary(0.2), q: 0.9, gain: (0.05 + 0.03 * k) * (1 - 0.15 * i) * vary(0.2), attack: 0.003 });
        vocal(v, { delay: at, throat, dur: t, contour: [[0, 1.3], [1, 0.95]], vowel: VOWELS.hh, to: VOWELS.ah, breathy: 0.75, gain: (0.02 + 0.015 * k) * (1 - 0.15 * i) * vary(0.15), attack: 0.004, choke: true });
        at += t + (i === n - 2 ? 0.35 : 0.13) * vary(0.25);
      }
      vocal(v, { delay: at, throat, dur: 0.5 * vary(0.15), contour: [[0, 1.05], [1, 0.6]], vowel: VOWELS.uh, to: VOWELS.uh, breathy: 0.9, gain: 0.014 * vary(0.15), attack: 0.05, rough: 0.6, choke: true });
    },
    burning(v, d, throat, k, breathy) {
      const len = scream(v, { ...d, shape: 3 }, throat, 0.7 + 0.3 * k, false, breathy);
      let at = len + 0.1;
      for (let i = 0; i < 3; i++) {
        const t = (0.12 + 0.04 * Math.random()) * vary(0.15);
        vocal(v, { delay: at, throat, dur: t, contour: [[0, 1.6], [1, 1.9]], vowel: VOWELS.hh, to: VOWELS.ih, breathy: 0.9, gain: 0.02 * (1 - 0.25 * i) * vary(0.15), attack: 0.01 });
        at += t + 0.2 * vary(0.3);
      }
    },
  };
  // A gurgle: bubbles rising through fluid in a throat (or water), each a
  // short sine sweeping up, over a thick low wash; `bright` smaller bubbles.
  function gurgle(v, { delay = 0, dur, level, bright = false }) {
    noise(v, { delay, dur, type: "lowpass", freq: (bright ? 520 : 320) * vary(0.15), q: 2.2, gain: level * 0.5, attack: dur * 0.2 });
    const n = Math.max(2, Math.round(dur * (bright ? 22 : 14)));
    for (let i = 0; i < n; i++) {
      const at = delay + Math.random() * dur, f = (bright ? 420 : 220) * (1 + Math.random() * 1.4);
      tone(v, { delay: at, dur: (0.015 + Math.random() * 0.02), freq: f, to: f * (1.5 + Math.random() * 0.6), glide: 0.02, gain: level * (0.4 + 0.6 * Math.random()), attack: 0.002 });
    }
  }
  // Oil hissing out of a cut and spitting: a hiss falling away, with wet
  // pops thrown through it (an automaton's).
  function hissSpit(v, { delay = 0, level }) {
    const dur = (0.35 + 0.3 * Math.random()) * vary(0.15);
    noise(v, { delay, dur, type: "highpass", freq: [[0, 3800], [dur, 2400]], q: 0.8, gain: level, attack: 0.004 });
    noise(v, { delay, dur: dur * 0.6, freq: 1800 * vary(0.15), q: 3, gain: level * 0.4, attack: 0.004 });
    for (let i = 0, n = 3 + Math.floor(Math.random() * 4); i < n; i++) {
      noise(v, { delay: delay + Math.random() * dur, dur: 0.012 + 0.012 * Math.random(), freq: 900 * vary(0.3), q: 2.5, gain: level * (0.8 + 0.8 * Math.random()), attack: 0.001 });
    }
  }
  // Bones knocking: `n` dry knocks (a hollow triangle's tock) with clicks
  // around them, over `dur` s; `level` the first's.
  function clatter(v, { delay = 0, n, dur, level, low = 1 }) {
    for (let i = 0; i < n; i++) {
      const at = delay + (n > 1 ? (i / (n - 1)) * dur : 0) * (0.85 + Math.random() * 0.3), f = (520 + Math.random() * 700) * low;
      tone(v, { delay: at, dur: 0.03 * vary(0.3), type: "triangle", freq: f, to: f * 0.7, glide: 0.02, gain: level * (0.5 + 0.5 * Math.random()) * (1 - 0.4 * (i / n)), attack: 0.001 });
      if (Math.random() < 0.6) noise(v, { delay: at, dur: 0.008, freq: 2600 * vary(0.3), q: 3, gain: level * 0.5 * Math.random(), attack: 0.0008 });
    }
  }
  // The undead: no pain cries. An effort a wet grunt; a hit or a piece
  // taken a low wet groan (longer for a piece), never rising; its death a
  // long groan sinking, gurgling to nothing. It does not plead; its
  // laboured breath (if any) a wet rasp.
  function undeadVoice(v, d, throat, k, breathy) {
    const b = Math.min(1, breathy + 0.35);
    if (d.gesture === "effort") {
      const dur = (0.14 + 0.08 * k) * vary(0.15);
      vocal(v, { throat, dur, contour: [[0, 1.1], [0.4, 1.15], [1, 0.8]], vowel: VOWELS.uh, to: VOWELS.oh, breathy: b, gain: (0.02 + 0.03 * k) * (d.light ? LIGHT_EFFORT.level : 1) * vary(0.15), attack: 0.02, rough: 0.4 });
      gurgle(v, { delay: dur * 0.3, dur: dur * 0.8, level: 0.012 + 0.01 * k });
    } else if (d.gesture === "hit" || d.gesture === "severed") {
      const long = d.gesture === "severed", dur = (long ? 0.8 + 0.4 * k : 0.35 + 0.3 * k) * vary(0.12);
      vocal(v, { throat, dur, contour: [[0, 1.0], [0.35, 1.08], [1, 0.78]], vowel: VOWELS.oh, to: VOWELS.uh, breathy: b, gain: (0.025 + 0.03 * k) * vary(0.12), attack: 0.05, rough: 0.5, vibrato: 0.02 });
      gurgle(v, { delay: dur * 0.2, dur: dur * 0.9, level: 0.014 + 0.012 * k });
    } else if (d.gesture === "death") {
      const dur = (1.3 + 0.5 * k) * vary(0.12);
      vocal(v, { throat, dur, contour: [[0, 1.0], [0.3, 1.05], [1, 0.55]], vowel: VOWELS.oh, to: VOWELS.uh, breathy: Math.max(0.6, b), gain: (0.025 + 0.025 * k) * vary(0.12), attack: 0.08, rough: 0.55 });
      gurgle(v, { delay: dur * 0.25, dur: dur * 1.1, level: 0.016 + 0.01 * k });
    } else if (d.gesture === "pant") {
      noise(v, { dur: 0.3 * vary(0.15), freq: 650 * vary(0.15), q: 1.4, gain: PANT_LEVEL[1] * vary(0.2), attack: 0.06 });
      gurgle(v, { delay: 0.05, dur: 0.2, level: 0.006 });
    }
  }
  // The skeleton: no voice. An effort its joints clicking; a hit its whole
  // frame rattling, a piece taken a bigger clatter; it shivers as teeth
  // chattering; its death a collapse: the frame sagging, then its bones
  // coming down in a falling run of knocks, the skull's hollow knock among
  // them, a few last ones settling.
  function boneVoice(v, d, k) {
    if (d.gesture === "effort") {
      clicks(v, { n: 2 + Math.round(3 * k), gap: 0.018, spread: 0.5, freq: 2300, gain: 0.025 + 0.02 * k });
      tone(v, { delay: 0.01, dur: 0.025, type: "triangle", freq: 950 * vary(0.1), to: 700, gain: 0.03 * vary(0.2), attack: 0.001 });
    } else if (d.gesture === "hit" || d.gesture === "severed") {
      const big = d.gesture === "severed";
      clatter(v, { n: big ? 10 : 5 + Math.round(4 * k), dur: big ? 0.35 : 0.18, level: 0.05 + 0.04 * k });
      clicks(v, { delay: 0.02, n: 6 + Math.round(6 * k), gap: 0.014, spread: 0.8, freq: 2000, gain: 0.025 + 0.015 * k });
    } else if (d.gesture === "shiver") {
      clicks(v, { n: 10, gap: 0.035, spread: 0.2, freq: 2800, gain: 0.012 });
    } else if (d.gesture === "death") {
      clicks(v, { n: 5, gap: 0.03, spread: 0.6, freq: 1900, gain: 0.03 });
      clatter(v, { delay: 0.18, n: 14 + Math.round(6 * k), dur: 0.6, level: 0.07 });
      tone(v, { delay: 0.35 + Math.random() * 0.2, dur: 0.09, type: "triangle", freq: 330 * vary(0.1), to: 230, gain: 0.07, attack: 0.001 }); // (the skull)
      clatter(v, { delay: 0.9, n: 4, dur: 0.4, level: 0.03 });
      clicks(v, { delay: 1.1, n: 4, gap: 0.12, spread: 0.6, freq: 2400, gain: 0.012 });
    }
  }
  // The automaton: no voice. An effort its servo's whine and a ratchet; a
  // hit a clank inside, a spring twanging and teeth skipping; a piece taken
  // a snap, the clank, oil spitting; its death its works winding down:
  // the escapement's ticks slowing, a whine falling, a last heavy clunk.
  function worksVoice(v, d, k) {
    if (d.gesture === "effort") {
      const dur = (0.12 + 0.06 * k) * vary(0.15);
      tone(v, { dur, type: "triangle", freq: 650 * vary(0.1), to: 1050 + 200 * k, glide: dur * 0.7, gain: 0.018 + 0.012 * k, attack: 0.01 });
      clicks(v, { n: 3 + Math.round(2 * k), gap: 0.016, spread: 0.2, freq: 3200, gain: 0.02 });
    } else if (d.gesture === "hit" || d.gesture === "severed") {
      ring(v, { f0: 420 * vary(0.08), decay: 0.18, gain: 0.05 + 0.03 * k, n: 3 });
      tone(v, { delay: 0.01, dur: 0.18 * vary(0.15), type: "triangle", freq: 170 * vary(0.1), to: 150, gain: 0.03, attack: 0.002 });
      clicks(v, { delay: 0.02, n: 4, gap: 0.01, spread: 0.3, freq: 3000, gain: 0.025 });
      if (d.gesture === "severed") {
        noise(v, { dur: 0.015, type: "highpass", freq: 3000, q: 0.7, gain: 0.08, attack: 0.0005 });
        hissSpit(v, { delay: 0.04, level: 0.04 });
      }
    } else if (d.gesture === "death") {
      let at = 0, gap = 0.07;
      for (let i = 0; i < 12; i++) {
        clicks(v, { delay: at, n: 1, gap: 0, freq: i % 2 ? 2600 : 3200, gain: 0.03 * (1 - i / 16) });
        at += gap;
        gap *= 1.2;
      }
      tone(v, { dur: at, type: "triangle", freq: 900 * vary(0.1), to: 110, glide: at, gain: 0.02, attack: 0.02 });
      tone(v, { delay: at, dur: 0.25, freq: 90 * vary(0.1), to: 45, gain: 0.12 });
      ring(v, { delay: at, f0: 300 * vary(0.08), decay: 0.3, gain: 0.04, n: 3 });
    }
  }

  // ---- (extra layers) blood, movement, the listener's own body ----
  // A drop landing: a tiny wet tick, a little lower and fuller for a bigger
  // drop; on a wall, drier. Every one varied.
  const DRIP_LEVEL = 0.03;
  // (the sound pass, slice 4) an undead's ooze a slower, lower, stickier
  // drop; an automaton's oil a thick plop
  function drip(v, d) {
    const s = d.size, wall = d.surface === "wall";
    if (d.pool) {
      // (weather, slice 7) into a pool: a plip, its pitch rising
      tone(v, { dur: 0.035 * vary(0.2), freq: (700 + 300 * Math.random()) * (d.fluid ? 0.6 : 1), to: (1300 + 400 * Math.random()) * (d.fluid ? 0.6 : 1), gain: DRIP_LEVEL * (0.4 + 0.5 * s) * vary(0.3), attack: 0.002 });
      noise(v, { dur: 0.006, freq: 2600 * vary(0.2), q: 3, gain: DRIP_LEVEL * 0.3 * s, attack: 0.001 });
      return;
    }
    if (d.fluid === "ooze" || d.fluid === "oil") {
      const oil = d.fluid === "oil";
      noise(v, { dur: (0.012 + 0.01 * s) * vary(0.3), freq: (oil ? 1500 : 1100) * vary(0.25), q: oil ? 3 : 2, gain: DRIP_LEVEL * (0.4 + 0.6 * s) * vary(0.3), attack: 0.002 });
      if (!wall) tone(v, { delay: 0.003, dur: (oil ? 0.03 : 0.045) * vary(0.2), freq: (oil ? 700 : 480) * vary(0.2), to: oil ? 380 : 260, gain: DRIP_LEVEL * 0.45 * (0.5 + 0.5 * s) * vary(0.3), attack: 0.002 });
      return;
    }
    noise(v, { dur: (0.004 + 0.004 * s) * vary(0.3), freq: (wall ? 4200 : 3400 - 1200 * s) * vary(0.25), q: 4, gain: DRIP_LEVEL * (0.35 + 0.65 * s) * vary(0.3), attack: 0.0008 });
    if (!wall && s > 0.4) tone(v, { delay: 0.002, dur: 0.012 * vary(0.2), freq: (1500 - 400 * s) * vary(0.2), to: 900, gain: DRIP_LEVEL * 0.3 * s * vary(0.3), attack: 0.001 });
  }
  // A lodged blade pulled out: a short wet drag, falling, longer and fuller
  // the deeper it was, a scrape of bone on its way if it grated; the blade
  // clear at the end with the faintest ring for steel.
  const WITHDRAW_LEVEL = 0.07;
  function withdraw(v, d) {
    const k = d.depth, dur = (0.1 + 0.18 * k) * vary(0.12);
    noise(v, { dur, type: "lowpass", freq: [[0, 900 + 300 * k], [dur, 380]], q: 1.3, gain: WITHDRAW_LEVEL * (0.5 + 0.5 * k) * vary(0.15), attack: dur * 0.25 });
    tear(v, { delay: dur * 0.1, dur: dur * 0.8, level: WITHDRAW_LEVEL * 0.5 * (0.4 + 0.6 * k), freq: 700, grains: Math.round(3 + 6 * k) });
    if (d.bone) noise(v, { delay: dur * 0.3, dur: 0.05 * vary(0.2), freq: 1600 * vary(0.15), q: 3, gain: WITHDRAW_LEVEL * 0.35 * vary(0.2), attack: 0.004 });
    if (d.material === "steel") ring(v, { delay: dur, f0: 1700 * vary(0.05), decay: 0.08, gain: 0.004, n: 2 });
  }
  // Cloth and body moving fast: a soft, short brush of low-mid noise, a
  // dash's a little longer, a turn's a little brighter; never a hiss.
  const RUSTLE_LEVEL = 0.028;
  function rustle(v, d) {
    const k = d.strength, long = d.cause === "dash" || d.cause === "posture", dur = (long ? 0.16 : 0.1) * (0.8 + 0.4 * k) * vary(0.2);
    const f = (d.cause === "turn" ? 1300 : 900) * vary(0.2);
    noise(v, { dur, freq: [[0, f * 0.8], [dur * 0.5, f * 1.2], [dur, f * 0.7]], q: 0.8, gain: RUSTLE_LEVEL * (0.4 + 0.6 * k) * vary(0.2), attack: dur * 0.35 });
    noise(v, { delay: dur * 0.2, dur: dur * 0.6, type: "lowpass", freq: 380 * vary(0.2), q: 0.7, gain: RUSTLE_LEVEL * 0.5 * k * vary(0.2), attack: dur * 0.3 });
  }
  // A weapon's tip dragged on stone: a short gritty scrape in its
  // material (steel bright and singing a little, iron lower and rougher,
  // wood a dull rasp, leather or padding barely a brush), faster louder and
  // brighter; on a wall the same, a touch higher.
  const SCRAPE_LEVEL = 0.05;
  function scrape(v, d) {
    // (the sound pass, slice 1) stone a coarse grind, bone a dry rasp, glass a thin squeal
    const mt = asItem(d.material) || "steel", sp = Math.min(1, d.speed / 6), wall = d.surface === "wall" ? 1.15 : 1;
    const BASE = { steel: 2600, iron: 1500, wood: 800, stone: 1100, bone: 1700, glass: 3400 };
    const base = (BASE[mt] ?? 500) * wall * (0.8 + 0.4 * sp), dur = (0.07 + 0.06 * sp) * vary(0.2);
    const level = SCRAPE_LEVEL * (0.35 + 0.65 * sp) * (mt === "leather" || mt === "padding" || mt === "flesh" ? 0.3 : mt === "wood" || mt === "bone" ? 0.7 : 1);
    noise(v, { dur, freq: [[0, base * vary(0.1)], [dur, base * 0.85]], q: mt === "steel" ? 2.5 : 1.4, gain: level * vary(0.2), attack: 0.006 });
    clicks(v, { n: 3 + Math.round(4 * sp), gap: dur / 6, spread: 0.8, freq: base * 1.3, gain: level * 0.5, dur: 0.004 }); // (the grit)
    if (mt === "steel" || mt === "glass") ring(v, { delay: 0.01, f0: (2300 + 400 * sp) * (mt === "glass" ? 1.5 : 1) * vary(0.05), decay: 0.06, gain: level * 0.08, n: 2 });
  }
  // The listener's own heartbeat: a soft low double thump ("lub-dub"),
  // the second softer, closer together as it speeds, louder with strain.
  const HEART_LEVEL = [0.035, 0.09];
  function heartbeat(v, d) {
    const k = d.strain, g = HEART_LEVEL[0] + (HEART_LEVEL[1] - HEART_LEVEL[0]) * k, gap = Math.max(0.12, Math.min(0.3, 0.3 * 72 / d.bpm));
    tone(v, { dur: 0.1 * vary(0.08), freq: 58 * vary(0.05), to: 38, gain: g * vary(0.08), attack: 0.008 });
    noise(v, { dur: 0.06, type: "lowpass", freq: 140, q: 0.8, gain: g * 0.25, attack: 0.006 });
    tone(v, { delay: gap, dur: 0.085 * vary(0.08), freq: 50 * vary(0.05), to: 34, gain: g * 0.65 * vary(0.08), attack: 0.008 });
  }

  // A clash (slice 3: what met what): a click of the meeting, as bright as
  // the harder of the two, then each item answering in its own material,
  // its ring damped by how soft the other is: steel a bright ring of
  // inharmonic partials (lower and longer for a longer, heavier blade),
  // iron a duller, shorter one with a thunk, wood a knock with no ring, a
  // shield's face a low hollow boom (wood) or a clang over it (iron),
  // leather or padding a soft thump. A parry is sharper and brighter; a
  // held guard a little duller; a guard beaten (knocked open, gone
  // through) heavier and lower, with a push under it. All of it scales
  // with the momentum at the meeting. Without items (not known), steel on
  // steel.
  function clash(v, d) {
    const items = Array.isArray(d.items) ? d.items : [];
    const a = items[0] || { material: "steel" }, b = items[1] || { material: "steel" };
    const am = a.material || "steel", bm = b.material || "steel";
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.35;
    const parried = d.outcome === "parried", guarded = d.outcome === "guarded", beaten = !!d.beaten;
    const bright = parried ? 1.18 : beaten ? 0.82 : guarded ? 0.93 : 1;
    const level = (0.55 + 0.75 * m) * (beaten ? 1.15 : 1);
    const hard = Math.max(hardOf(am), hardOf(bm));
    noise(v, { dur: (parried ? 0.02 : 0.03) * vary(0.2), type: "highpass", freq: (1400 + 2400 * hard) * bright * vary(0.1), q: 0.7, gain: (0.05 + 0.1 * hard) * level * (parried ? 1.2 : 1) * vary(0.15) });
    sounding(v, a, hardOf(bm), bright, level);
    sounding(v, b, hardOf(am), bright, level);
    if (beaten) tone(v, { delay: 0.008, dur: 0.13 * vary(0.15), freq: 140 * vary(0.1), to: 60, gain: 0.1 * level * vary(0.15) });
    if (d.bite) noise(v, { delay: 0.012, dur: 0.05 * vary(0.2), type: "lowpass", freq: 650 * vary(0.15), q: 1.4, gain: 0.06 * level * vary(0.2) });
  }
  // One item's answer at a clash (`it`: an item's facts), its ring let live
  // by `other` (the other's hardness, 0..1).
  function sounding(v, it, other, bright, level) {
    const mt = asItem(it.material) || "steel", w = heft(it.weight, 1000), len = Number.isFinite(it.length) && it.length > 0 ? it.length : 600;
    if (it.shield) {
      const size = Math.max(0.5, Math.min(1.8, len / 600));
      // the board's hollow boom (an iron face's board too, under its clang)
      tone(v, { dur: (0.2 + 0.1 * size) * vary(0.12), freq: (130 / Math.sqrt(size)) * bright * vary(0.08), to: 70 / Math.sqrt(size), gain: (mt === "wood" ? 0.18 : 0.1) * level * vary(0.15) });
      noise(v, { dur: 0.12 * vary(0.2), type: "lowpass", freq: 350 * vary(0.15), q: 1, gain: 0.07 * level * vary(0.2), attack: 0.004 });
      if (mt === "iron" || mt === "steel") ring(v, { f0: (300 / Math.sqrt(size)) * bright * vary(0.06), decay: 0.5 * (0.4 + 0.6 * other), gain: 0.07 * level * (0.4 + 0.6 * other), n: 4 });
      else tone(v, { dur: 0.035 * vary(0.2), type: "triangle", freq: 420 * bright * vary(0.1), to: 300, gain: 0.05 * level * vary(0.2), attack: 0.001 });
      return;
    }
    if (mt === "glass") {
      ring(v, { f0: 2400 * bright * vary(0.08), decay: 0.2 * (0.4 + 0.6 * other), gain: 0.06 * level, n: 4 });
      clicks(v, { delay: 0.008, n: 5, gap: 0.015, freq: 5000, gain: 0.03 * level });
    } else if (mt === "stone") {
      tone(v, { dur: 0.05 * vary(0.2), type: "triangle", freq: 330 * bright * vary(0.1), to: 220, gain: 0.09 * level * vary(0.2), attack: 0.001 });
      noise(v, { dur: 0.03 * vary(0.2), freq: 2200 * bright * vary(0.15), q: 1.2, gain: 0.05 * level * vary(0.2) });
    } else if (mt === "steel") {
      const f0 = (560 + Math.random() * 180) * Math.pow(700 / Math.max(150, len), 0.3) * (1.05 - 0.15 * w) * bright;
      ring(v, { f0, decay: (0.35 + 0.5 * Math.min(1.5, len / 900) + 0.3 * w) * (0.25 + 0.75 * other), gain: 0.1 * level * (0.35 + 0.65 * other), n: 4 });
    } else if (mt === "iron") {
      ring(v, { f0: (330 + Math.random() * 80) * (1.1 - 0.25 * w) * bright, decay: (0.12 + 0.12 * w) * (0.4 + 0.6 * other), gain: 0.08 * level * (0.4 + 0.6 * other), n: 3 });
      tone(v, { dur: 0.05 * vary(0.2), type: "triangle", freq: 260 * vary(0.1), to: 180, gain: 0.05 * level * vary(0.2), attack: 0.001 });
    } else if (mt === "wood" || mt === "bone") {
      tone(v, { dur: 0.05 * vary(0.2), type: "triangle", freq: (380 + Math.random() * 80) * (mt === "bone" ? 1.6 : 1) * (1.1 - 0.25 * w) * bright, to: 270, gain: 0.1 * level * vary(0.2), attack: 0.001 });
      noise(v, { dur: 0.025 * vary(0.2), freq: 1100 * bright * vary(0.15), q: 2, gain: 0.06 * level * Math.sqrt(other) * vary(0.2) });
    } else {
      tone(v, { dur: 0.06 * vary(0.2), freq: 180 * vary(0.1), to: 90, gain: 0.07 * level * vary(0.2) });
      noise(v, { dur: 0.04 * vary(0.2), type: "lowpass", freq: 500 * vary(0.15), q: 0.8, gain: 0.04 * level * vary(0.2) });
    }
  }
  // A body going down: a heavy floor thump with cloth and gear, and a
  // smaller one as it settles. (slice 4) By its `cause`: dead, heavier and
  // final (a lower, longer settle, and nothing of it after: no voice
  // follows from main.js); unconscious, limp (a little softer, a loose
  // limb flopping after); legless, the knees first, then the body.
  // (the sound pass, slice 4) heard as it meets the floor, by the `speed`
  // it met it at (a slump soft, a body thrown down hard); on a body (`on`)
  // a dull fleshy thud with no floor in it; its armour clattering with it;
  // a skeleton's a clatter of bones, an automaton's a metal crash.
  function fall(v, d, scale = 1) {
    if (Number.isFinite(d.speed)) scale *= 0.55 + 0.65 * Math.min(1, d.speed / 5);
    bodyMeets(v, d, scale);
    if (d.creature === "skeleton") return clatter(v, { n: 8, dur: 0.3, level: 0.06 * scale });
    if (d.on === "body") {
      tone(v, { dur: 0.22 * vary(0.12), freq: 60 * vary(0.1), to: 32, gain: 0.22 * scale * vary(0.1) });
      noise(v, { dur: 0.2 * vary(0.15), type: "lowpass", freq: 260 * vary(0.15), q: 0.8, gain: 0.12 * scale * vary(0.15), attack: 0.01 });
      return;
    }
    const dead = d.cause === "dead", limp = d.cause === "unconscious", knees = d.cause === "legless" ? 0.12 : 0;
    const s = scale * (dead ? 1.2 : limp ? 0.9 : 1);
    if (knees) {
      tone(v, { dur: 0.08 * vary(0.15), freq: 120 * vary(0.1), to: 60, gain: 0.12 * scale * vary(0.15) });
      noise(v, { dur: 0.05 * vary(0.2), type: "lowpass", freq: 600 * vary(0.15), q: 0.8, gain: 0.05 * scale * vary(0.2) });
    }
    tone(v, { delay: knees, dur: 0.35 * (dead ? 1.2 : 1) * vary(0.12), freq: (dead ? 65 : 75) * vary(0.1), to: dead ? 28 : 32, gain: 0.36 * s * vary(0.1) });
    noise(v, { delay: knees, dur: 0.3 * vary(0.15), type: "lowpass", freq: 420 * vary(0.15), q: 0.7, gain: 0.16 * s * vary(0.15), attack: 0.01 });
    noise(v, { delay: knees + 0.01, dur: 0.12 * vary(0.2), freq: 1800 * vary(0.2), q: 1.2, gain: 0.035 * s * vary(0.2) });
    tone(v, { delay: knees + (0.1 + Math.random() * 0.06), dur: (dead ? 0.28 : 0.18) * vary(0.15), freq: (dead ? 75 : 90) * vary(0.1), to: dead ? 34 : 40, gain: 0.15 * s * vary(0.15) });
    if (limp) tone(v, { delay: knees + 0.24 + Math.random() * 0.08, dur: 0.07 * vary(0.15), freq: 130 * vary(0.1), to: 60, gain: 0.06 * scale * vary(0.2) });
    if (dead) noise(v, { delay: knees + 0.2, dur: 0.35 * vary(0.15), type: "lowpass", freq: [[0, 380], [0.35, 200]], q: 0.6, gain: 0.04 * scale * vary(0.2), attack: 0.06 });
  }
  // Something loose coming down (slice 3: by what it is and its weight): a
  // corpse is a fall; a cut-off part a soft slap for a hand, a heavy thud
  // for a leg; an item a clatter in its material: steel rings and skitters
  // in a few bounces, iron clunks, wood knocks hollow, a shield's face
  // rolls to rest (wood knocking, iron clanging), leather or padding
  // flops. Without the facts, slice 1's lighter thud.
  function drop(v, d) {
    if (d.what === "body") return fall(v, { cause: "dead", on: d.on }, 0.8);
    if (d.what === "part") {
      const size = Number.isFinite(d.weight) && d.weight > 0 ? Math.min(1, Math.sqrt(d.weight / 12000)) : 0.45;
      noise(v, { dur: (0.035 + 0.03 * size) * vary(0.2), freq: (1100 - 500 * size) * vary(0.15), q: 0.9, gain: (0.08 - 0.03 * size) * vary(0.15), attack: 0.002 });
      tone(v, { dur: (0.07 + 0.12 * size) * vary(0.15), freq: (170 - 100 * size) * vary(0.1), to: 45 + 15 * (1 - size), gain: (0.05 + 0.2 * size) * vary(0.15) });
      noise(v, { dur: (0.05 + 0.08 * size) * vary(0.2), type: "lowpass", freq: 550 * vary(0.15), q: 0.8, gain: (0.05 + 0.08 * size) * vary(0.15) });
      return;
    }
    const mt = asItem(d.material), w = heft(d.weight, 1200);
    if (!mt) {
      tone(v, { dur: 0.1 * vary(0.15), freq: 165 * vary(0.1), to: 75, gain: 0.13 * vary(0.15) });
      noise(v, { dur: 0.06 * vary(0.2), type: "lowpass", freq: 1000 * vary(0.15), q: 0.8, gain: 0.08 * vary(0.15) });
      const f = 330 * vary(0.12);
      tone(v, { dur: 0.06 * vary(0.2), type: "triangle", freq: f, gain: 0.06 * vary(0.2) });
      tone(v, { delay: 0.08 + Math.random() * 0.04, dur: 0.05, type: "triangle", freq: f * 1.04, gain: 0.03 * vary(0.2) });
      return;
    }
    // the first landing: a thud by its weight
    tone(v, { dur: 0.08 * vary(0.15), freq: (190 - 70 * w) * vary(0.1), to: 70, gain: (0.06 + 0.08 * w) * vary(0.15) });
    if (d.shield) {
      // a shield rolls to rest: knocks or clangs coming faster and fainter
      const iron = mt === "iron" || mt === "steel";
      let at = 0, gap = 0.16 * vary(0.15), g = 1;
      for (let i = 0; i < 4 + Math.floor(Math.random() * 3); i++) {
        if (iron) ring(v, { delay: at, f0: 300 * vary(0.05), decay: 0.25 * g + 0.05, gain: 0.05 * g, n: 3 });
        else tone(v, { delay: at, dur: 0.05 * vary(0.2), type: "triangle", freq: 240 * vary(0.1), to: 170, gain: 0.07 * g * vary(0.2), attack: 0.001 });
        tone(v, { delay: at, dur: 0.06, freq: 110 * vary(0.1), to: 60, gain: 0.05 * g * vary(0.2) });
        at += gap;
        gap *= 0.7;
        g *= 0.65;
      }
      return;
    }
    // a weapon clatters: a few bounces, each fainter and sooner
    // (the sound pass, slice 1) stone knocks and grits once, bone clatters
    // light and dry, glass rings high and breaks
    if (mt === "glass") {
      ring(v, { f0: 2800 * vary(0.08), decay: 0.3, gain: 0.04, n: 4 });
      clicks(v, { delay: 0.015, n: 8 + Math.floor(Math.random() * 6), gap: 0.02, spread: 0.9, freq: 5200, gain: 0.03 });
      return;
    }
    const bounces = mt === "steel" ? 3 + Math.floor(Math.random() * 2) : mt === "iron" || mt === "wood" || mt === "bone" ? 1 + Math.floor(Math.random() * 2) : mt === "stone" ? 1 : 0;
    let at = 0, g = 1;
    for (let i = 0; i <= bounces; i++) {
      if (mt === "steel") ring(v, { delay: at, f0: (1000 + Math.random() * 300) * (1.1 - 0.3 * w), decay: (0.35 - 0.06 * i) * g + 0.04, gain: 0.05 * g, n: 4 });
      else if (mt === "iron") {
        ring(v, { delay: at, f0: 520 * (1.1 - 0.3 * w) * vary(0.06), decay: 0.1 * g + 0.03, gain: 0.04 * g, n: 3 });
        tone(v, { delay: at, dur: 0.05 * vary(0.2), type: "triangle", freq: 220 * vary(0.1), to: 150, gain: 0.07 * g * vary(0.2), attack: 0.001 });
      } else if (mt === "wood" || mt === "bone") tone(v, { delay: at, dur: (mt === "bone" ? 0.03 : 0.045) * vary(0.2), type: "triangle", freq: (420 - 80 * w) * (mt === "bone" ? 1.7 : 1) * vary(0.12), to: 300, gain: 0.08 * g * vary(0.2), attack: 0.001 });
      else if (mt === "stone") {
        tone(v, { delay: at, dur: 0.05 * vary(0.2), type: "triangle", freq: 300 * vary(0.12), to: 200, gain: 0.08 * g * vary(0.2), attack: 0.001 });
        noise(v, { delay: at, dur: 0.04 * vary(0.2), freq: 2000 * vary(0.15), q: 1.2, gain: 0.03 * g * vary(0.2) });
      }
      else noise(v, { delay: at, dur: 0.05 * vary(0.2), type: "lowpass", freq: 600 * vary(0.15), q: 0.8, gain: 0.07 * vary(0.2) });
      at += (0.06 + 0.06 * Math.random()) * (1 - 0.15 * i);
      g *= 0.55;
    }
  }
  // Handling a weapon: a small click and a short scrape, rising as a blade
  // is drawn, falling as it is stowed; a take or a put-down a click and a
  // soft knock. (slice 3) In the item's material: a steel blade's scrape
  // is bright and narrow, an iron or wooden haft's lower and rougher, a
  // shield on its strap a leather creak and a soft knock; the take's or
  // the put-down's knock is the item's own (wood low and hollow, steel
  // with a small ring), so the rack never sounds like a sheath.
  // (the sound pass, slice 3) And by the `place` it goes to or comes from:
  // the hip as above (a scabbard, the belt); the back a longer, lower slide
  // over the shoulder, a strap's creak and the thing settling; a pouch a
  // leather flap and a small knock or clink; the pack its buckle and a
  // rummage; the floor a scuff as it leaves or meets it.
  function swap(v, d) {
    const mt = asItem(d.material);
    if (d.place === "pouch" || d.place === "pack") return stowed(v, d, mt);
    noise(v, { dur: 0.018 * vary(0.2), type: "highpass", freq: 2800 * vary(0.1), q: 0.7, gain: 0.08 * vary(0.2) });
    if ((d.action === "stow" || d.action === "draw") && d.place === "back") {
      const draw = d.action === "draw", dur = 0.28 * vary(0.15), w = heft(d.weight, 1500);
      noise(v, { delay: 0.02, dur, freq: [[0, (draw ? 500 : 800) * vary(0.1)], [dur, draw ? 850 : 480]], q: mt === "steel" ? 2 : 1.1, gain: 0.04 * vary(0.2), attack: 0.06 });
      noise(v, { delay: 0.03, dur: 0.05 * vary(0.2), freq: 700 * vary(0.1), q: 6, gain: 0.02 * vary(0.2), attack: 0.01 }); // (the strap's creak)
      if (!draw) tone(v, { delay: 0.02 + dur * 0.9, dur: 0.06 * vary(0.2), freq: (150 - 40 * w) * vary(0.1), to: 80, gain: (0.03 + 0.03 * w) * vary(0.2) }); // (settling on the back)
      if (mt === "steel" || mt === "iron") ring(v, { delay: 0.02 + dur * (draw ? 1 : 0.9), f0: (mt === "steel" ? 1300 : 700) * vary(0.06), decay: 0.12, gain: 0.006, n: 3 });
      return;
    }
    if ((d.action === "take" || d.action === "put") && d.place === "floor") noise(v, { delay: 0.01, dur: 0.05 * vary(0.2), freq: 1100 * vary(0.15), q: 0.9, gain: 0.025 * vary(0.2), attack: 0.004 });
    if (d.action === "stow" || d.action === "draw") {
      const draw = d.action === "draw", dur = 0.15 * vary(0.15);
      if (d.shield || mt === "leather" || mt === "padding") {
        noise(v, { delay: 0.02, dur: dur * 0.8, freq: [[0, 650 * vary(0.1)], [dur * 0.8, draw ? 800 : 520]], q: 4, gain: 0.035 * vary(0.2), attack: 0.02 });
        if (d.shield) tone(v, { delay: 0.02 + dur * 0.7, dur: 0.05 * vary(0.2), type: "triangle", freq: 210 * vary(0.1), to: 150, gain: 0.04 * vary(0.2), attack: 0.002 });
        return;
      }
      const a = (mt === "wood" ? 900 : mt === "iron" ? 1300 : 2200) * vary(0.1), b = draw ? a * 1.6 : a * 0.65;
      noise(v, { delay: 0.02, dur, freq: [[0, a], [dur, b]], q: mt === "wood" ? 1.2 : mt === "iron" ? 2 : 3, gain: (mt === "wood" ? 0.05 : 0.04) * vary(0.2), attack: 0.03 });
      if (draw && (mt === "steel" || !mt)) ring(v, { delay: 0.02 + dur, f0: 1500 * vary(0.05), decay: 0.15, gain: 0.008, n: 3 }); // (a blade clearing its sheath)
      return;
    }
    const knock = mt === "wood" ? 300 : mt === "iron" ? 380 : mt === "leather" || mt === "padding" ? 200 : 420;
    tone(v, { delay: 0.015, dur: 0.04 * vary(0.2), type: "triangle", freq: knock * (d.shield ? 0.7 : 1) * vary(0.1), gain: 0.035 * vary(0.2) });
    if (mt === "steel") ring(v, { delay: 0.015, f0: 1200 * vary(0.06), decay: 0.12, gain: 0.01, n: 3 });
  }
  // (slice 3) Into or out of a pouch or the pack: a flap or a buckle, the
  // hand reaching in among its things (a rummage), the thing's own small
  // knock or clink.
  function stowed(v, d, mt) {
    const pack = d.place === "pack", metal = mt === "steel" || mt === "iron";
    if (pack) ring(v, { f0: 2300 * vary(0.08), decay: 0.06, gain: 0.012, n: 3 }); // (its buckle)
    noise(v, { dur: 0.04 * vary(0.2), type: "lowpass", freq: (pack ? 700 : 900) * vary(0.15), q: 1, gain: 0.04 * vary(0.2), attack: 0.003 }); // (the flap)
    const n = pack ? 3 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) noise(v, { delay: 0.05 + i * 0.07 * vary(0.3), dur: 0.05 * vary(0.3), type: "lowpass", freq: (500 + Math.random() * 400) * vary(0.1), q: 0.9, gain: 0.025 * vary(0.3), attack: 0.01 });
    const at = 0.06 + n * 0.06;
    if (metal) tone(v, { delay: at, dur: 0.03, type: "triangle", freq: (mt === "steel" ? 2600 : 1700) * vary(0.1), gain: 0.012 * vary(0.2), attack: 0.001 });
    else tone(v, { delay: at, dur: 0.04, type: "triangle", freq: 320 * vary(0.1), to: 240, gain: 0.02 * vary(0.2) });
  }
  // A gasp: a breathy rush of air, a soft swell and fall.
  // (the sound pass, slice 4) by whose: hers higher, smaller and breathier
  // with a faint voiced catch; an orc's lower and rough; an undead's a wet
  // rasp; a skeleton and an automaton do not breathe.
  function breath(v, d) {
    if (d.creature === "skeleton" || d.creature === "automaton") return;
    const female = d.sex === "female" || d.creature === "woman", orc = d.creature === "orc";
    const s = female ? 1.3 : orc ? 0.75 : d.creature === "undead" ? 0.8 : 1;
    const dur = 0.42 * (female ? 0.85 : 1) * vary(0.15), f = 900 * s * vary(0.15);
    noise(v, { dur, freq: [[0, f], [dur, f * 1.4]], q: 0.6, gain: 0.06 * vary(0.2), attack: dur * 0.35 });
    noise(v, { dur: dur * 0.8, type: "highpass", freq: 2600 * s, q: 0.5, gain: 0.018 * (female ? 1.5 : 1) * vary(0.2), attack: dur * 0.3 });
    if (female) vocal(v, { throat: throatOf(d), dur: dur * 0.5, contour: [[0, 1.4], [1, 1.6]], vowel: VOWELS.hh, to: VOWELS.ih, breathy: 0.9, gain: 0.002 * vary(0.2), attack: dur * 0.2 });
    if (orc) noise(v, { dur: dur * 0.7, type: "lowpass", freq: 300, q: 1.5, gain: 0.03 * vary(0.2), attack: dur * 0.3 });
    if (d.creature === "undead") gurgle(v, { delay: dur * 0.2, dur: dur * 0.6, level: 0.01 });
  }
  // (firearms, slice 1) A gun fired: a hard crack (the round outruns its
  // sound: a sharp high snap), the muzzle's low boom under it, and a short
  // tail of the room; a dry click when nothing was loaded.
  // (the sound pass, slice 2) Each gun its own, from its row's facts: the
  // round's energy makes the boom heavier and lower and the crack harder
  // (the pistol sharp, the revolver heavier), a long barrel and a big
  // charge a longer crack and a rolling tail (the rifle); a slide or bolt
  // cycling just after, where the gun works itself (not the revolver: its
  // hammer and cylinder turn before). Without the facts, slice 1's.
  function shot(v, d) {
    if (d.zap && !d.empty) { zap(v, d); return; } // (modern guns: an energy gun zaps)
    if (d.empty) {
      tone(v, { dur: 0.012, type: "triangle", freq: 1800 * vary(0.08), gain: 0.05 * vary(0.2), attack: 0.001 });
      return;
    }
    const fast = Math.max(0.5, Math.min(1.5, (d.speed || 350) / 350));
    if (!Number.isFinite(d.energy)) {
      noise(v, { dur: 0.03 * vary(0.15), type: "highpass", freq: 2200 * fast * vary(0.08), q: 0.6, gain: 0.5 * vary(0.1), attack: 0.0005 });
      noise(v, { dur: 0.14 * vary(0.15), freq: [[0, 900 * vary(0.1)], [0.14, 220]], q: 0.7, gain: 0.45 * vary(0.1), attack: 0.001 });
      tone(v, { dur: 0.18 * vary(0.1), freq: 120 * vary(0.08), to: 45, gain: 0.5 * vary(0.1), attack: 0.001 });
      noise(v, { delay: 0.04, dur: 0.45 * vary(0.2), freq: [[0, 700], [0.45, 250]], q: 0.5, gain: 0.08 * vary(0.2), attack: 0.02 });
      return;
    }
    // heavy: the round's energy, 0..1 (a pistol's ~500 J low, a rifle's ~4 kJ near 1)
    const heavy = Math.max(0, Math.min(1, (Math.log10(Math.max(1, d.energy)) - 2.5) / 1.2));
    const long = Math.max(0.2, Math.min(1, (Number.isFinite(d.barrel) && d.barrel > 0 ? d.barrel : 200) / 600)) * (d.long ? 1 : 0.7);
    const sonic = (d.speed || 350) > 343;
    noise(v, { dur: (0.018 + 0.025 * heavy) * vary(0.15), type: "highpass", freq: (sonic ? 2600 : 1900) * fast * vary(0.08), q: 0.6, gain: (0.42 + 0.15 * heavy) * vary(0.1), attack: 0.0004 });
    if (sonic && long > 0.6) noise(v, { delay: 0.002, dur: 0.012, type: "highpass", freq: 4500 * vary(0.08), q: 0.6, gain: 0.25 * vary(0.1), attack: 0.0003 });
    const bd = (0.1 + 0.1 * heavy) * vary(0.15);
    noise(v, { dur: bd, freq: [[0, (1100 - 400 * heavy) * vary(0.1)], [bd, 200 - 60 * heavy]], q: 0.7, gain: (0.38 + 0.15 * heavy) * vary(0.1), attack: 0.001 });
    tone(v, { dur: (0.14 + 0.16 * heavy) * vary(0.1), freq: (150 - 60 * heavy) * vary(0.08), to: 38, gain: (0.42 + 0.2 * heavy) * vary(0.1), attack: 0.001 });
    // the tail: the room's answer, rolling on for a long gun's big charge
    const td = (0.35 + 1.1 * heavy * long) * vary(0.15);
    noise(v, { delay: 0.04, dur: td, type: "lowpass", freq: [[0, 900 - 300 * heavy], [td, 140]], q: 0.5, gain: (0.07 + 0.08 * heavy * long) * vary(0.2), attack: 0.02 });
    if (heavy * long > 0.5) noise(v, { delay: 0.25 * vary(0.2), dur: td * 0.7, type: "lowpass", freq: [[0, 420], [td * 0.7, 120]], q: 0.6, gain: 0.05 * vary(0.2), attack: 0.08 });
    // the action: a slide's or bolt's clack as it cycles (an automatic's lighter)
    if (!(d.weapon === "revolver")) {
      const at = Math.max(0.02, Math.min(0.06, 0.05 - 0.02 * (d.auto ? 1 : 0))) * vary(0.1), bolt = d.long ? 0.75 : 1;
      tone(v, { delay: at, dur: 0.015, type: "triangle", freq: 1500 * bolt * vary(0.08), gain: 0.04 * vary(0.2), attack: 0.001 });
      ring(v, { delay: at, f0: 2100 * bolt * vary(0.06), decay: 0.04, gain: 0.012, n: 3 });
      // (a spent case tinkling down, now and then heard)
      if (Math.random() < 0.6) ring(v, { delay: 0.35 + Math.random() * 0.2, f0: 4200 * vary(0.12), decay: 0.06, gain: 0.008, n: 2 });
    }
  }

  // (Modern guns) An energy gun fired: no powder, no action. A tap's bolt
  // is a classic laser's "pew": a bright square and sawtooth falling fast
  // in pitch, a thin hiss over it; an overcharge a deeper, longer, wobbling
  // whoomp with a rising whine before it lets go. A beam's pulse (twenty a
  // second) is a short buzz and whine that run together into a hum.
  function zap(v, d) {
    if (d.zap === "beam") {
      tone(v, { dur: 0.07, type: "sawtooth", freq: 140 * vary(0.03), to: 120, gain: 0.07, attack: 0.004 });
      tone(v, { dur: 0.07, type: "square", freq: 1250 * vary(0.02), to: 1180, gain: 0.025, attack: 0.004 });
      noise(v, { dur: 0.06, type: "highpass", freq: 5200, q: 0.7, gain: 0.03 * vary(0.3), attack: 0.003 });
      return;
    }
    if (d.charged) {
      tone(v, { dur: 0.42 * vary(0.08), type: "sawtooth", freq: 900 * vary(0.05), to: 70, glide: 0.4, gain: 0.32, attack: 0.002 });
      tone(v, { dur: 0.36, type: "square", freq: 450 * vary(0.05), to: 55, glide: 0.34, gain: 0.18, attack: 0.002 });
      tone(v, { dur: 0.5, type: "sine", freq: 90, to: 40, gain: 0.35, attack: 0.004 });
      noise(v, { dur: 0.25, type: "lowpass", freq: [[0, 2400], [0.25, 300]], q: 1.2, gain: 0.12, attack: 0.003 });
      return;
    }
    const f = 2600 * vary(0.08);
    tone(v, { dur: 0.17 * vary(0.1), type: "square", freq: f, to: f * 0.13, glide: 0.15, gain: 0.16, attack: 0.001 });
    tone(v, { dur: 0.15 * vary(0.1), type: "sawtooth", freq: f * 0.5, to: f * 0.08, glide: 0.13, gain: 0.1, attack: 0.001 });
    noise(v, { dur: 0.05, type: "highpass", freq: 4200, q: 0.7, gain: 0.06 * vary(0.2), attack: 0.001 });
  }
  // (Modern guns) A battery gun's cell let out (a latch, the hum dying)
  // or seated (a clunk, the hum rising as it charges up).
  function cellSwap(v, d) {
    if (d.stage === "start") {
      clack(v, { f: 2100, gain: 0.1, ringy: 0 });
      tone(v, { delay: 0.04, dur: 0.45, type: "sawtooth", freq: 520, to: 60, glide: 0.42, gain: 0.05, attack: 0.01 });
      noise(v, { delay: 0.05, dur: 0.12, freq: [[0, 1500], [0.12, 700]], q: 2.5, gain: 0.05, attack: 0.01 });
      return;
    }
    if (d.stage !== "done") return;
    clack(v, { f: 900, gain: 0.22, ringy: 0.15 });
    tone(v, { delay: 0.06, dur: 0.6, type: "sawtooth", freq: 80, to: 900, glide: 0.55, gain: 0.05, attack: 0.02 });
    tone(v, { delay: 0.06, dur: 0.6, type: "sine", freq: 160, to: 1800, glide: 0.55, gain: 0.04, attack: 0.02 });
    tone(v, { delay: 0.68, dur: 0.05, type: "square", freq: 1800, gain: 0.03, attack: 0.002 });
  }

  // ---- (the sound pass, slice 2) ranged ----
  // A gain whose level throbs at `rate` Hz (gliding to `to` by `dur`) by
  // `depth` (0..1), between a source and its envelope: a shaft's quiver, a
  // spinning blade's whirr.
  function throbGain(v, at, dur, rate, to = rate, depth = 0.8) {
    const ctx = st.ctx, m = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    m.gain.value = 1 - depth / 2;
    lg.gain.value = depth / 2;
    lfo.frequency.setValueAtTime(Math.max(0.5, rate), at);
    if (to !== rate) lfo.frequency.exponentialRampToValueAtTime(Math.max(0.5, to), at + dur);
    lfo.connect(lg);
    lg.connect(m.gain);
    lfo.start(at);
    lfo.stop(at + dur + 0.05);
    v.nodes.push(m, lfo, lg);
    return m;
  }
  // A shaft's quiver once it has stuck: a low tone dying away, its
  // loudness throbbing as the shaft swings.
  function quiver(v, { delay = 0, dur, freq, rate, gain }) {
    const ctx = st.ctx, at = v.at + delay, osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, at);
    const m = throbGain(v, at, dur, rate, rate * 0.7, 0.9);
    osc.connect(m);
    m.connect(envelope(v, at, 0.003, dur, gain));
    osc.start(at);
    osc.stop(at + dur + 0.05);
    v.nodes.push(osc);
  }
  // A string's ring: its note with a faint buzz, dying away in `decay` s.
  function twang(v, { delay = 0, freq, decay, gain }) {
    tone(v, { delay, dur: decay, type: "triangle", freq: freq * 1.02, to: freq, glide: 0.04, gain, attack: 0.001 });
    tone(v, { delay, dur: decay * 0.6, type: "sawtooth", freq: freq * 2.01, to: freq * 2, glide: 0.04, gain: gain * 0.18, attack: 0.001 });
  }
  // How heavy a bow's draw sounds (its draw weight, 1 a plain bow) and how
  // low (the longbow's long stave lower; a crossbow's short steel-and-horn
  // prod higher and harder).
  const BOW_SOUND = { bow: { f: 1, ring: 1 }, longbow: { f: 0.72, ring: 1.35 }, crossbow: { f: 1.3, ring: 0.5 } };
  const BOW_LEVEL = 1;
  // A bow's moment (SoundEvents' bow): the arrow drawn from the quiver and
  // nocked (shafts rattling, the nock's snap onto the string); the loose
  // (the string's slap and the limbs' thump, a short rush of air, the
  // string's ring after: by the share drawn and the bow's weight; the
  // longbow deeper and longer; a crossbow a hard snap and its lock's
  // clank); a crossbow's latch catching the string (a solid click-clack);
  // a let-down (the string eased forward: a few soft creaks).
  function bow(v, d) {
    const k = BOW_SOUND[d.bow] || BOW_SOUND.bow, w = Math.max(0.5, Math.min(2, d.weight || 1)), s = d.share ?? 1, L = BOW_LEVEL;
    if (d.stage === "nock") {
      clicks(v, { n: 2 + Math.floor(Math.random() * 3), gap: 0.03, freq: 1200, gain: 0.025 * L });
      noise(v, { delay: 0.06, dur: 0.12 * vary(0.2), freq: [[0, 1400], [0.12, 2200]], q: 2, gain: 0.02 * L, attack: 0.03 });
      tone(v, { delay: 0.22 * vary(0.15), dur: 0.015, type: "triangle", freq: 2600 * vary(0.08), gain: 0.04 * L, attack: 0.001 });
      return;
    }
    if (d.stage === "latch") {
      tone(v, { dur: 0.02, type: "triangle", freq: 1500 * vary(0.06), gain: 0.07 * L, attack: 0.001 });
      ring(v, { delay: 0.05, f0: 900 * vary(0.05), decay: 0.08, gain: 0.03 * L, n: 3 });
      tone(v, { delay: 0.05, dur: 0.04, freq: 160 * vary(0.1), to: 90, gain: 0.06 * L });
      return;
    }
    if (d.stage === "letdown") {
      for (let i = 0; i < 4; i++) noise(v, { delay: i * 0.06 * vary(0.3), dur: 0.02 * vary(0.3), freq: (520 - 60 * i) * k.f * vary(0.15), q: 8, gain: 0.03 * L * (1 - 0.15 * i) });
      return;
    }
    if (d.stage !== "loose") return;
    const p = 0.35 + 0.65 * s, heavy = Math.sqrt(w);
    if (d.bow === "crossbow") {
      noise(v, { dur: 0.01, type: "highpass", freq: 3200 * vary(0.08), q: 0.7, gain: 0.22 * L, attack: 0.0005 });
      tone(v, { dur: 0.07 * vary(0.1), freq: 170 * vary(0.08), to: 70, gain: 0.22 * heavy * L, attack: 0.001 });
      ring(v, { delay: 0.004, f0: 1150 * vary(0.05), decay: 0.12, gain: 0.03 * L, n: 3 });
      twang(v, { delay: 0.006, freq: 190 * vary(0.05), decay: 0.12, gain: 0.05 * L });
      noise(v, { delay: 0.01, dur: 0.06, freq: [[0, 900], [0.06, 2500]], q: 1, gain: 0.05 * L, attack: 0.01 });
      return;
    }
    // the string's slap on the bracer and the limbs' thump
    noise(v, { dur: 0.018 * vary(0.2), type: "bandpass", freq: 1800 * k.f * vary(0.1), q: 1.2, gain: 0.12 * p * L, attack: 0.001 });
    tone(v, { dur: (0.07 + 0.04 * (k.ring - 1)) * vary(0.1), freq: 120 * k.f * vary(0.08), to: 55, gain: 0.16 * p * heavy * L, attack: 0.001 });
    // the string's ring, deeper and longer for the longbow
    twang(v, { delay: 0.004, freq: 150 * k.f * vary(0.05), decay: (0.18 + 0.12 * s) * k.ring * vary(0.1), gain: 0.04 * p * L });
    // a short rush of air as the arrow leaves
    noise(v, { delay: 0.008, dur: 0.07 * vary(0.15), freq: [[0, 700], [0.07, 2200]], q: 1, gain: 0.04 * p * L, attack: 0.02 });
  }
  // (held) A draw: the stave and string creaking in short grains while the
  // draw moves (by how fast it moves, the share drawn and the bow's
  // weight: the longbow lower and heavier), a low strain under it rising
  // with the share, now and then a faint creak while it is held at its most
  // (the hands shaking); a crossbow spanned by its lever, a ratchet's
  // clicks and a strain. Let go, it stops (the loose is its own sound); let
  // down, the let-down's creaks.
  const DRAW_LEVEL = 0.05;
  function draw(v, d) {
    let f = d;
    const k = BOW_SOUND[d.bow] || BOW_SOUND.bow, w = Math.max(0.5, Math.min(2, d.weight || 1));
    const base = (d.bow === "crossbow" ? 300 : 230) * k.f / Math.sqrt(w);
    const src = loop(v, 6.1), strain = layer(v, src, { type: "bandpass", freq: base, q: 6 });
    let last = d.share || 0, lastT = st.ctx.currentTime, stopped = false, timer = null;
    function grains() {
      if (stopped) return;
      const now = st.ctx.currentTime, dt = Math.max(0.01, now - lastT), s = f.share || 0, rate = Math.abs(s - last) / dt;
      last = s;
      lastT = now;
      const at = Math.max(0, now - v.at + 0.005);
      let next = 60;
      if (f.spanning) {
        tone(v, { delay: at, dur: 0.012, type: "triangle", freq: 2300 * vary(0.08), gain: (0.035 + 0.02 * s) * vary(0.2), attack: 0.001 });
        tone(v, { delay: at, dur: 0.03, type: "triangle", freq: 480 * vary(0.1), to: 360, gain: 0.025 * vary(0.2), attack: 0.001 });
        next = 95 + Math.random() * 25;
      } else if (rate > 0.03) {
        noise(v, { delay: at, dur: 0.012 + 0.02 * Math.random(), freq: base * (2.2 + 1.4 * s) * vary(0.15), q: 9, gain: DRAW_LEVEL * (0.4 + 0.8 * s) * Math.min(1, 0.3 + rate) * Math.sqrt(w) * vary(0.3), attack: 0.002 });
        next = 25 + Math.random() * 45;
      } else if (f.full && Math.random() < 0.5) {
        noise(v, { delay: at, dur: 0.015 * vary(0.3), freq: base * 3 * vary(0.2), q: 9, gain: DRAW_LEVEL * 0.35 * vary(0.3), attack: 0.002 });
        next = 150 + Math.random() * 250;
      }
      glide(strain.g.gain, DRAW_LEVEL * 0.3 * (f.spanning ? 0.5 + 0.5 * s : s * s) * Math.sqrt(w), 0.08);
      timer = setTimeout(grains, next);
    }
    grains();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(strain.g.gain, 0, 0.04);
        src.stop(st.ctx.currentTime + 0.3);
        return 0.3;
      },
    };
  }
  // A throw let go: the arm's rush of air (lower and longer for a heavier
  // thing, louder for a fuller wind-up), cloth snapping with it.
  function throwing(v, d) {
    if (d.stage !== "release") return;
    const w = heft(d.weight, 1200), s = d.share ?? 1, dur = (0.16 + 0.12 * w) * vary(0.12), lo = (500 - 200 * w) * vary(0.12);
    noise(v, { dur, freq: [[0, lo], [dur * 0.45, lo * 2.4], [dur, lo]], q: 1.2, gain: (0.06 + 0.1 * s) * vary(0.15), attack: dur * 0.35 });
    noise(v, { delay: dur * 0.3, dur: 0.05 * vary(0.2), type: "lowpass", freq: 900 * vary(0.15), q: 1, gain: 0.04 * vary(0.2), attack: 0.004 });
  }
  // (held) A wind-up: cloth gathering as the arm goes back (by the share),
  // and the thrower's breath drawn in. Let go or thrown, it fades at once.
  const WINDUP_LEVEL = 0.03;
  function windup(v, d) {
    let f = d;
    const a = loop(v, 4.7), b = loop(v, 6.7);
    const cloth = layer(v, a, { type: "lowpass", freq: 520, q: 0.8 }), air = layer(v, b, { type: "bandpass", freq: 1150, q: 0.9 });
    glide(air.g.gain, WINDUP_LEVEL * 0.5, 0.15);
    let stopped = false, timer = null;
    function move() {
      if (stopped) return;
      const s = f.share || 0, w = heft(f.weight, 1200);
      glide(cloth.g.gain, WINDUP_LEVEL * (0.3 + 0.8 * s) * (0.8 + 0.4 * w) * vary(0.35), 0.05);
      glide(cloth.f.frequency, (380 + 300 * s) * vary(0.15), 0.05);
      timer = setTimeout(move, 60 + Math.random() * 60);
    }
    move();
    setTimeout(() => { if (!stopped) glide(air.g.gain, WINDUP_LEVEL * 0.15, 0.2); }, 450);
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(cloth.g.gain, 0, 0.04);
        glide(air.g.gain, 0, 0.04);
        const end = st.ctx.currentTime + 0.2;
        a.stop(end);
        b.stop(end);
        return 0.2;
      },
    };
  }
  // (held) A thrown thing in flight, placed where it is: a spinning blade
  // or haft whirrs (its air pulsing twice a turn, lower for a heavier
  // thing); a point-first javelin or spear hisses; by its speed.
  const FLY_LEVEL = 0.06;
  function fly(v, d) {
    let f = d;
    const src = loop(v, 5.9), w = heft(d.weight, 1000), spins = d.shape !== "point" && d.spin > 0.5;
    const freq = spins ? (900 - 400 * w) : 1700 - 500 * w;
    const l = layer(v, src, { type: "bandpass", freq, q: spins ? 2.2 : 1.4 });
    if (spins) {
      // (the throb sits between the filter and the layer's gain)
      const turn = Math.max(2, Math.min(40, d.spin / Math.PI));
      l.f.disconnect();
      const m = throbGain(v, v.at, 30, turn, turn, 0.95);
      l.f.connect(m);
      m.connect(l.g);
    }
    const level = () => FLY_LEVEL * Math.min(1, Math.pow((f.speed || 0) / 18, 2)) * (spins ? 1.2 : 0.8);
    glide(l.g.gain, level(), 0.03);
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        glide(l.g.gain, level(), 0.05);
      },
      stop() {
        glide(l.g.gain, 0, 0.03);
        src.stop(st.ctx.currentTime + 0.2);
        return 0.2;
      },
    };
  }
  // A missile passing near: an arrow's short hiss falling in pitch as it
  // goes by (nearer, louder); a round faster than its sound a sharp snap
  // and a brief whine.
  function whiz(v, d) {
    const near = Math.max(0.2, Math.min(3, d.near || 1)), g = 1 / (0.6 + near);
    if (d.round) {
      // (gun sounds) A round passing: faster than sound, its shock wave's
      // crack (a sharp double snap, the N-wave's two edges: harder for a
      // faster round, much louder the nearer it came) before a short
      // tearing zip falling in pitch as it goes by; slower than sound,
      // only the zip and a thin whine.
      const speed = d.speed || 0, hard = Math.max(0, Math.min(1, (speed - 343) / 500)), close = Math.min(1.6, 1.2 / (0.4 + near));
      if (speed > 343) {
        noise(v, { dur: 0.004, type: "highpass", freq: 2600 * vary(0.08), q: 0.7, gain: (0.65 + 0.3 * hard) * close, attack: 0.0002 });
        noise(v, { delay: 0.0025 + 0.002 * hard, dur: 0.004, type: "highpass", freq: 2200 * vary(0.08), q: 0.7, gain: (0.4 + 0.2 * hard) * close, attack: 0.0002 });
        noise(v, { dur: 0.025 * vary(0.2), freq: 1400 * vary(0.1), q: 0.8, gain: 0.16 * close, attack: 0.0005 });
      }
      const zd = (0.09 + 0.05 * Math.min(1, near / 3)) * vary(0.15);
      noise(v, { delay: 0.003, dur: zd, freq: [[0, 5200 * vary(0.1)], [zd, 1300 * vary(0.1)]], q: 4, gain: 0.13 * close, attack: zd * 0.25 });
      tone(v, { delay: 0.003, dur: zd * 1.2, freq: 3400 * vary(0.1), to: 1100, glide: zd * 1.2, gain: (speed > 343 ? 0.02 : 0.05) * close, attack: zd * 0.3 });
      return;
    }
    const dur = (0.16 + 0.06 * near) * vary(0.15), f0 = 2400 * Math.min(1.3, Math.max(0.6, (d.speed || 50) / 50)) * vary(0.1);
    noise(v, { dur, freq: [[0, f0], [dur, f0 * 0.45]], q: 2.2, gain: 0.07 * g * vary(0.2), attack: dur * 0.5 });
    noise(v, { dur: dur * 0.8, freq: [[0, 600], [dur * 0.8, 380]], q: 1.5, gain: 0.025 * g * vary(0.2), attack: dur * 0.45 });
  }
  // A missile meeting something not a body (SoundEvents' missile): water a
  // splash and a plop; a shield a hard wooden knock (a thin quiver after
  // an arrow) or a metal ring; a held weapon its ring; timber a thunk (an
  // arrow or bolt stuck in it quivers); earth a dull thud (stuck: a short
  // quiver); stone the point's crack and the shaft clattering, skittering
  // off. A thrown thing that does not stick meets as itself (a knock or a
  // short ring by its own material and weight: its clatter to rest is the
  // drop's); one that sticks thunks with its blade's ring.
  function missile(v, d) {
    const m = Math.min(1, Math.max(0.2, (d.speed || 30) / 60)), arrowy = d.what === "arrow" || d.what === "bolt";
    if (d.water) {
      noise(v, { dur: 0.12 * vary(0.2), freq: [[0, 1800], [0.12, 600]], q: 0.8, gain: 0.08 * m, attack: 0.003 });
      tone(v, { delay: 0.02, dur: 0.05, freq: 500 * vary(0.15), to: 1100, glide: 0.04, gain: 0.03, attack: 0.003 });
      clicks(v, { delay: 0.05, n: 4, gap: 0.03, freq: 2600, gain: 0.015 });
      return;
    }
    const fam = family(d.material), it = asItem(d.material);
    if (d.shield) {
      if (it === "steel" || it === "iron") ring(v, { f0: (it === "iron" ? 520 : 700) * vary(0.06), decay: 0.35, gain: 0.05 + 0.04 * m, n: 4 });
      tone(v, { dur: 0.06 * vary(0.15), type: "triangle", freq: 300 * vary(0.1), to: 170, gain: (0.1 + 0.08 * m) * vary(0.15), attack: 0.001 });
      tone(v, { dur: 0.1 * vary(0.15), freq: 120 * vary(0.1), to: 60, gain: (0.08 + 0.06 * m) * vary(0.15) });
      if (arrowy && it !== "steel" && it !== "iron") quiver(v, { delay: 0.02, dur: 0.25, freq: 95 * vary(0.1), rate: 28 * vary(0.1), gain: 0.03 });
      return;
    }
    if (!MATTER.has(fam) || fam === "bone" || fam === "glass") {
      // a held weapon met (or matter not known): the met thing's ring
      if (it === "steel" || it === "iron") ring(v, { f0: 1500 * vary(0.08), decay: 0.25, gain: 0.04 + 0.03 * m, n: 4 });
      noise(v, { dur: 0.012, type: "highpass", freq: 2800 * vary(0.1), q: 0.7, gain: 0.08 * m, attack: 0.0005 });
      if (it === "wood") tone(v, { dur: 0.04, type: "triangle", freq: 420 * vary(0.1), to: 300, gain: 0.06, attack: 0.001 });
      return;
    }
    if (d.what === "thrown" && !d.stuck) {
      // (only the meeting: its clatter to rest is the drop's, as it lands)
      const own = asItem(d.own), w = heft(d.weight, 1200);
      noise(v, { dur: 0.012, type: "highpass", freq: (fam === "stone" ? 3000 : 1800) * vary(0.1), q: 0.7, gain: (0.06 + 0.06 * m) * (fam === "earth" ? 0.4 : 1), attack: 0.0005 });
      tone(v, { dur: 0.07 * vary(0.15), freq: (170 - 60 * w) * vary(0.1), to: 60, gain: (0.06 + 0.08 * w) * m });
      if (own === "steel" || own === "iron") ring(v, { f0: (own === "iron" ? 600 : 1100) * (1.1 - 0.3 * w) * vary(0.06), decay: 0.15, gain: 0.03 * m, n: 3 });
      else if (own === "wood") tone(v, { dur: 0.04, type: "triangle", freq: 380 * vary(0.1), to: 280, gain: 0.05 * m, attack: 0.001 });
      return;
    }
    if (fam === "timber") {
      tone(v, { dur: 0.08 * vary(0.15), type: "triangle", freq: 250 * vary(0.1), to: 140, gain: (0.1 + 0.08 * m) * vary(0.15), attack: 0.001 });
      noise(v, { dur: 0.04 * vary(0.2), type: "lowpass", freq: 1000 * vary(0.15), q: 1, gain: (0.06 + 0.05 * m) * vary(0.15) });
      if (d.stuck && arrowy) quiver(v, { delay: 0.015, dur: 0.35 * vary(0.15), freq: 90 * vary(0.1), rate: 26 * vary(0.12), gain: 0.04 });
      else if (d.stuck && (asItem(d.own) === "steel" || asItem(d.own) === "iron")) ring(v, { delay: 0.01, f0: 1300 * vary(0.08), decay: 0.2, gain: 0.02, n: 3 });
      else clicks(v, { delay: 0.05, n: 2, gap: 0.08, freq: 700, gain: 0.03 });
      return;
    }
    if (fam === "earth") {
      tone(v, { dur: 0.09 * vary(0.15), freq: 105 * vary(0.1), to: 48, gain: (0.08 + 0.06 * m) * vary(0.15) });
      noise(v, { dur: 0.07 * vary(0.2), type: "lowpass", freq: 400 * vary(0.15), q: 0.8, gain: (0.05 + 0.04 * m) * vary(0.15) });
      if (d.stuck && arrowy) quiver(v, { delay: 0.02, dur: 0.18, freq: 80 * vary(0.1), rate: 22 * vary(0.1), gain: 0.02 });
      else if (!d.stuck) noise(v, { delay: 0.04, dur: 0.15, freq: [[0, 1200], [0.15, 600]], q: 0.8, gain: 0.02, attack: 0.02 });
      return;
    }
    // stone: the point's crack, then the shaft clattering and skittering off
    noise(v, { dur: 0.008, type: "highpass", freq: 3400 * vary(0.1), q: 0.7, gain: (0.1 + 0.08 * m) * vary(0.15), attack: 0.0005 });
    tone(v, { dur: 0.03 * vary(0.2), type: "triangle", freq: 1500 * vary(0.1), to: 900, gain: (0.04 + 0.03 * m) * vary(0.2), attack: 0.001 });
    let at = 0.03 + 0.02 * Math.random(), g = 1;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
      tone(v, { delay: at, dur: 0.03 * vary(0.2), type: "triangle", freq: 620 * vary(0.15), to: 450, gain: 0.05 * g * vary(0.2), attack: 0.001 });
      at += (0.05 + 0.05 * Math.random()) * g;
      g *= 0.6;
    }
    noise(v, { delay: 0.04, dur: 0.12 * vary(0.2), freq: [[0, 2000], [0.12, 900]], q: 1.2, gain: 0.015, attack: 0.02 });
  }
  // (gun sounds) A sharp mechanical clack at `delay`: a click of steel on
  // steel (`f` its pitch), `gain` how hard, `ringy` how much of a ring.
  function clack(v, { delay = 0, f, gain, ringy = 0.25 }) {
    noise(v, { delay, dur: 0.007, type: "highpass", freq: f * 1.6 * vary(0.08), q: 0.7, gain: gain * vary(0.12), attack: 0.0004 });
    tone(v, { delay, dur: 0.025 * vary(0.15), type: "triangle", freq: f * vary(0.06), to: f * 0.75, gain: gain * 0.7 * vary(0.12), attack: 0.0008 });
    if (ringy > 0) ring(v, { delay, f0: f * 1.3 * vary(0.05), decay: 0.08, gain: gain * ringy, n: 3 });
  }
  // A gun's reload (SoundEvents' reload) by how it is fed: a magazine
  // released with a click, slid out and dropped clattering, then a full
  // one slid in and seated with a hard clack and the slide pulled back and
  // slammed home; a rifle's the same, heavier, its bolt racked; a
  // revolver's cylinder unlatched and swung open, its empties tinkling
  // out (each round then pushed in: loading), then snapped shut; a pump
  // gun's shells thumbed in (loading), then its pump racked back and
  // forward. Let go early, a click.
  function reload(v, d) {
    const feed = d.feed || "magazine";
    if (feed === "cell" && d.stage !== "stop") { cellSwap(v, d); return; } // (modern guns: a battery's cell)
    if (d.stage === "stop") {
      clack(v, { f: 1700, gain: 0.08, ringy: 0 });
      return;
    }
    if (d.stage === "start") {
      if (feed === "tube") {
        // (the gun tipped over, a shell taken from the belt)
        noise(v, { dur: 0.08, freq: [[0, 900], [0.08, 600]], q: 1.5, gain: 0.04, attack: 0.02 });
        clack(v, { delay: 0.1, f: 1400, gain: 0.05, ringy: 0 });
        return;
      }
      if (feed === "cylinder") {
        clack(v, { f: 2000, gain: 0.12, ringy: 0.1 });
        noise(v, { delay: 0.03, dur: 0.07, freq: [[0, 1600], [0.07, 1000]], q: 3, gain: 0.06, attack: 0.01 });
        clack(v, { delay: 0.1, f: 1100, gain: 0.12, ringy: 0.35 });
        // (the ejector pushed: the empties out and tinkling down)
        noise(v, { delay: 0.2, dur: 0.05, freq: [[0, 1200], [0.05, 2000]], q: 3, gain: 0.04, attack: 0.01 });
        for (let i = 0; i < 6; i++) ring(v, { delay: 0.3 + i * 0.03 * vary(0.5) + Math.random() * 0.06, f0: 3800 * vary(0.12), decay: 0.07, gain: 0.035 * vary(0.3), n: 2 });
        return;
      }
      const heavy = feed === "rifle" ? 0.8 : 1;
      // the release pressed, the magazine sliding out
      clack(v, { f: 2300 * heavy, gain: 0.12, ringy: 0 });
      noise(v, { delay: 0.03, dur: 0.09, freq: [[0, 1800 * heavy], [0.09, 800 * heavy]], q: 2.5, gain: 0.08, attack: 0.01 });
      // (the empty magazine dropped on the floor, bouncing once)
      const at = 0.42 * vary(0.1);
      tone(v, { delay: at, dur: 0.04, type: "triangle", freq: 700 * heavy * vary(0.1), to: 500, gain: 0.1, attack: 0.001 });
      ring(v, { delay: at, f0: 1800 * heavy * vary(0.08), decay: 0.08, gain: 0.03, n: 3 });
      tone(v, { delay: at + 0.1 * vary(0.2), dur: 0.03, type: "triangle", freq: 650 * heavy * vary(0.1), gain: 0.05, attack: 0.001 });
      return;
    }
    if (d.stage !== "done") return;
    if (feed === "cylinder") {
      noise(v, { dur: 0.05, freq: [[0, 900], [0.05, 1600]], q: 3, gain: 0.05, attack: 0.008 });
      clack(v, { delay: 0.05, f: 1300, gain: 0.22, ringy: 0.3 });
      // (the cylinder's ratchet as it is turned to the first round)
      for (let i = 0; i < 2; i++) clack(v, { delay: 0.16 + i * 0.07, f: 2600, gain: 0.05, ringy: 0 });
      return;
    }
    if (feed === "tube") {
      // the pump racked back and slammed forward
      noise(v, { dur: 0.08, freq: [[0, 700], [0.08, 1300]], q: 2, gain: 0.07, attack: 0.01 });
      clack(v, { delay: 0.08, f: 750, gain: 0.22, ringy: 0.2 });
      noise(v, { delay: 0.12, dur: 0.07, freq: [[0, 1300], [0.07, 700]], q: 2, gain: 0.07, attack: 0.01 });
      clack(v, { delay: 0.2, f: 950, gain: 0.26, ringy: 0.3 });
      return;
    }
    const bolt = feed === "rifle" ? 0.75 : 1;
    // the full magazine slid in and seated (a hard clack, a palm's slap)
    noise(v, { dur: 0.06, freq: [[0, 800 * bolt], [0.06, 1600 * bolt]], q: 2.5, gain: 0.06, attack: 0.01 });
    clack(v, { delay: 0.06, f: 1200 * bolt, gain: 0.22, ringy: 0.2 });
    tone(v, { delay: 0.065, dur: 0.05, freq: 190 * vary(0.1), to: 90, gain: 0.1, attack: 0.002 });
    // the slide or bolt pulled back (a scrape, a click at the end) and let fly home
    const back = 0.22 + 0.05 * Math.random();
    noise(v, { delay: back, dur: 0.06, freq: [[0, 1300 * bolt], [0.06, 2200 * bolt]], q: 3, gain: 0.07, attack: 0.006 });
    clack(v, { delay: back + 0.06, f: 2000 * bolt, gain: 0.1, ringy: 0 });
    clack(v, { delay: back + 0.13, f: 900 * bolt, gain: 0.28, ringy: 0.3 });
  }
  // (held) A revolver's rounds or a pump gun's shells going in, one every
  // `roundMs`: a round's brass sliding into its chamber and a click; a
  // shell pushed past the lifter into the tube with a duller clack.
  function loading(v, d) {
    let stopped = false, timer = null, n = 0;
    const every = Math.max(150, d.roundMs || 500), most = Number.isFinite(d.rounds) && d.rounds > 0 ? d.rounds : 6, tube = d.feed === "tube";
    function next() {
      if (stopped || n >= most) return;
      const at = Math.max(0, st.ctx.currentTime - v.at + 0.01);
      if (tube) {
        noise(v, { delay: at, dur: 0.06, freq: [[0, 1300], [0.06, 700]], q: 2, gain: 0.06, attack: 0.01 });
        clack(v, { delay: at + 0.06, f: 1500, gain: 0.13, ringy: 0.1 });
        tone(v, { delay: at + 0.06, dur: 0.04, freq: 280 * vary(0.1), to: 160, gain: 0.06, attack: 0.002 });
      } else {
        noise(v, { delay: at, dur: 0.035, freq: 2600 * vary(0.1), q: 3, gain: 0.045, attack: 0.008 });
        clack(v, { delay: at + 0.035, f: 2300, gain: 0.12, ringy: 0.15 });
      }
      n++;
      timer = setTimeout(next, every * vary(0.05));
    }
    timer = setTimeout(next, every * 0.6);
    return {
      update() {},
      stop() {
        stopped = true;
        clearTimeout(timer);
        return 0.1;
      },
    };
  }
  // An arrow pulled out: done, the head tearing free (a wet tear by how
  // deep it was, a grate on bone, a soft wet pop as it comes).
  function pull(v, d) {
    if (d.stage !== "done") return;
    const depth = d.depth ?? 0.5;
    tear(v, { dur: 0.08 + 0.12 * depth, level: 0.04 + 0.07 * depth, freq: 700, grains: Math.round(4 + 8 * depth) });
    if (d.bone) bones(v, { delay: 0.02, edge: false, many: 0, m: 0.2 });
    tone(v, { delay: 0.06 + 0.1 * depth, dur: 0.05, freq: 170 * vary(0.1), to: 60, gain: 0.05 + 0.04 * depth, attack: 0.003 });
  }
  // (held) An arrow being pulled: a slow wet drag of flesh round the shaft
  // (deeper, louder and lower), now and then a small tear, a grind when
  // its head is against bone.
  const PULL_LEVEL = 0.035;
  function pulling(v, d) {
    let f = d;
    const src = loop(v, 5.3), drag = layer(v, src, { type: "lowpass", freq: 480, q: 1.2 }), grind = layer(v, src, { type: "bandpass", freq: 300, q: 4 });
    let stopped = false, timer = null;
    function move() {
      if (stopped) return;
      const depth = f.depth ?? 0.5;
      glide(drag.g.gain, PULL_LEVEL * (0.4 + 0.8 * depth) * vary(0.5), 0.06);
      glide(drag.f.frequency, (550 - 200 * depth) * vary(0.2), 0.06);
      glide(grind.g.gain, f.bone ? PULL_LEVEL * 0.5 * vary(0.5) : 0.0001, 0.06);
      if (Math.random() < 0.3) noise(v, { delay: Math.max(0, st.ctx.currentTime - v.at + 0.005), dur: 0.015, freq: 800 * vary(0.25), q: 1.6, gain: PULL_LEVEL * (0.6 + depth), attack: 0.002 });
      timer = setTimeout(move, 70 + Math.random() * 80);
    }
    move();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(drag.g.gain, 0, 0.05);
        glide(grind.g.gain, 0, 0.05);
        src.stop(st.ctx.currentTime + 0.25);
        return 0.25;
      },
    };
  }
  // A missile's blow on a body's armour (a missile blow's `armour`): plate
  // a clang where it went in (armour cut), a bright glancing ring where it
  // skidded off (nothing cut); mail a jingling crunch; cloth a muffled thump.
  // (slice 3, melee) By the momentum, and for a swing's (not a missile's)
  // what the plate did: dented (`dent` cells pushed in, none cut) a duller,
  // lower thunk with a short choked ring; thick plate (`heavy`) lower and
  // longer; a glance brighter the lighter the blow. Mail's crunch is
  // fuller with what was cut; cloth and padding a soft tear when cut.
  function armourStruck(v, d, glance) {
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.4;
    const thick = d.heavy ? 0.75 : 1, blunt = d.contact === "blunt" || !!d.blunt;
    if (d.armour === "plate") {
      const dented = !glance && (d.dent || 0) > 0 && !((d.armourCut || 0) > 0);
      noise(v, { dur: 0.01, type: "highpass", freq: (dented ? 2000 : 3000) * vary(0.1), q: 0.7, gain: (0.12 + 0.08 * m) * (dented ? 0.7 : 1), attack: 0.0005 });
      if (glance) {
        ring(v, { f0: 1900 * thick * (1.15 - 0.3 * m) * vary(0.06), decay: 0.3 + 0.15 * (1 - thick), gain: 0.04 + 0.03 * m, n: 4 });
        noise(v, { delay: 0.005, dur: 0.06, freq: [[0, 4200], [0.06, 2500]], q: 3, gain: 0.03, attack: 0.004 });
        if (blunt && !d.missile) tone(v, { dur: 0.06, freq: 170 * thick * vary(0.1), to: 90, gain: 0.05 + 0.05 * m });
      } else if (dented) {
        ring(v, { f0: 480 * thick * vary(0.06), decay: 0.1 + 0.05 * m, gain: 0.05 + 0.04 * m, n: 3 });
        tone(v, { dur: 0.1 + 0.05 * m, freq: 140 * thick * vary(0.1), to: 60, gain: 0.12 + 0.1 * m });
        noise(v, { dur: 0.05, type: "lowpass", freq: 900 * vary(0.15), q: 1.2, gain: 0.05 + 0.04 * m, attack: 0.002 });
      } else {
        ring(v, { f0: 850 * thick * vary(0.06), decay: 0.4 + 0.25 * (1 - thick), gain: 0.06 + 0.04 * m, n: 4 });
        tone(v, { dur: 0.06, freq: 180 * thick * vary(0.1), to: 90, gain: 0.08 + 0.05 * m });
        if ((d.armourCut || 0) > 0) noise(v, { delay: 0.006, dur: 0.05, freq: [[0, 3200], [0.05, 1800]], q: 2.5, gain: 0.03 + 0.02 * m, attack: 0.003 }); // (the plate torn open)
      }
    } else if (d.armour === "mail") {
      const cut = Math.min(1, (d.armourCut || 0) / 8);
      clicks(v, { n: 6 + Math.round(6 * m + 6 * cut), gap: 0.008, spread: 0.8, freq: 4200, gain: 0.03 + 0.02 * m });
      noise(v, { dur: 0.04, freq: 2600 * vary(0.1), q: 2, gain: 0.04 + 0.03 * m });
      if (!d.missile) noise(v, { delay: 0.004, dur: 0.06 + 0.04 * cut, type: "lowpass", freq: 1100 * vary(0.15), q: 1, gain: 0.04 + 0.04 * m, attack: 0.003 }); // (the rings crushed together)
    } else if (d.armour === "cloth") {
      noise(v, { dur: 0.05, type: "lowpass", freq: 500 * vary(0.15), q: 0.8, gain: 0.05 + 0.03 * m });
      if ((d.armourCut || 0) > 0) noise(v, { delay: 0.01, dur: 0.06, freq: [[0, 1400], [0.06, 800]], q: 1.4, gain: 0.025 + 0.02 * m, attack: 0.005 });
    }
  }
  // (slice 3) A body lying on the floor driven into it by a blow: a low
  // floor thud by the blow's momentum and the weapon's weight, the cloth
  // and gear under it.
  function floored(v, d) {
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.4, w = heft(d.weight, 1500);
    tone(v, { delay: 0.012, dur: (0.14 + 0.1 * m) * vary(0.12), freq: (85 - 20 * w) * vary(0.1), to: 34, gain: (0.08 + 0.18 * m) * (0.8 + 0.4 * w) * vary(0.12) });
    noise(v, { delay: 0.014, dur: 0.1 * vary(0.2), type: "lowpass", freq: 420 * vary(0.15), q: 0.7, gain: (0.04 + 0.06 * m) * vary(0.15), attack: 0.006 });
  }
  // (slice 3) A stomp: the heel coming down, a heavy low stamp with the
  // boot's leather under the blow's own.
  function stomped(v, d) {
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.4;
    tone(v, { dur: 0.12 * vary(0.12), freq: 95 * vary(0.1), to: 40, gain: (0.12 + 0.12 * m) * vary(0.12) });
    noise(v, { dur: 0.04 * vary(0.2), type: "lowpass", freq: 700 * vary(0.15), q: 1, gain: 0.05 * vary(0.2), attack: 0.002 });
  }

  // ---- (the sound pass, slice 3) melee and weapons ----
  // A weapon meeting a wall or the floor: an impact, not a scrape: the
  // place's matter struck (strike's: stone a crack and chips, timber a
  // thunk, earth a thud) by the weapon's weight and speed, and the
  // weapon's own answer (sounding's: a steel blade's ring, an iron head's
  // clank, a wooden haft's knock), let live by how hard the matter is; a
  // point or an edge stuck in it quivers; one going on along it scrapes.
  function impact(v, d) {
    const fam = family(d.material) || "stone", own = asItem(d.own) || "steel", w = heft(d.weight, 1200);
    const sp = Number.isFinite(d.speed) && d.speed > 0 ? d.speed : 2, k = Math.min(1, sp / 7);
    const momentum = 40 + 700 * w * k;
    strike(v, { momentum, blunt: !!d.blunt }, fam);
    const level = (0.3 + 0.7 * k) * (0.7 + 0.5 * w);
    sounding(v, { material: own, weight: d.weight, length: null, shield: false }, hardOf(fam), 1, level);
    if (d.stuck) quiver(v, { delay: 0.02, dur: 0.35, freq: 140 * vary(0.1), rate: 14 * vary(0.15), gain: 0.03 });
    if (d.slide) {
      const dur = 0.18 * vary(0.2), f = (own === "steel" ? 2600 : own === "iron" ? 1500 : 900) * (fam === "stone" ? 1 : 0.6) * vary(0.1);
      noise(v, { delay: 0.03, dur, freq: [[0, f], [dur, f * 0.75]], q: fam === "stone" ? 3 : 1.2, gain: (0.025 + 0.03 * k) * vary(0.2), attack: 0.02 });
      if (fam === "stone") clicks(v, { delay: 0.04, n: 4, gap: 0.03, spread: 0.7, freq: 3000, gain: 0.012 });
    }
  }
  // An armour piece knocked loose: its strap tearing (a leather rip and the
  // buckle's clink), then the piece clattering down by what it is: plate a
  // heavy clang and a bounce or two (thick plate lower), mail a jingling
  // slump, cloth a soft flop.
  function shed(v, d) {
    const w = heft(d.weight, 1500);
    for (let i = 0; i < 5; i++) noise(v, { delay: i * 0.012 * vary(0.3), dur: 0.015 * vary(0.3), freq: 1300 * vary(0.25), q: 1.6, gain: 0.04 * vary(0.3), attack: 0.002 });
    ring(v, { delay: 0.03, f0: 2600 * vary(0.08), decay: 0.07, gain: 0.012, n: 3 });
    const at = 0.32 + 0.1 * Math.random(); // (its fall from the body)
    if (d.armour === "plate") {
      const f0 = (d.heavy ? 380 : 520) * vary(0.06);
      let t = at, g = 1;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
        ring(v, { delay: t, f0: f0 * vary(0.04), decay: 0.3 * g + 0.05, gain: 0.06 * g, n: 4 });
        tone(v, { delay: t, dur: 0.07, freq: 150 * vary(0.1), to: 70, gain: (0.08 + 0.06 * w) * g * vary(0.2) });
        t += (0.1 + 0.05 * Math.random()) * g;
        g *= 0.55;
      }
    } else if (d.armour === "mail") {
      clicks(v, { delay: at, n: 14 + Math.floor(Math.random() * 6), gap: 0.014, spread: 0.9, freq: 3800, gain: 0.03 });
      tone(v, { delay: at, dur: 0.1, freq: 120 * vary(0.1), to: 60, gain: 0.06 + 0.05 * w });
      noise(v, { delay: at, dur: 0.18, type: "lowpass", freq: 1400 * vary(0.15), q: 0.8, gain: 0.03, attack: 0.01 });
    } else {
      noise(v, { delay: at, dur: 0.08, type: "lowpass", freq: 500 * vary(0.15), q: 0.8, gain: 0.05 + 0.03 * w, attack: 0.004 });
      tone(v, { delay: at, dur: 0.06, freq: 130 * vary(0.1), to: 70, gain: 0.03 + 0.03 * w });
    }
  }
  // A body shoved back: its soles skidding on the floor (longer the
  // further it goes), grit under them, its clothes and gear shaken; a
  // parry's harder throw ends in a stamp as it catches its feet.
  function shove(v, d) {
    const far = Math.max(0, Math.min(1, (d.distance || 0) / 0.6)), dur = (0.1 + 0.3 * far) * vary(0.15);
    noise(v, { dur, freq: [[0, 900 * vary(0.1)], [dur, 520]], q: 0.9, gain: (0.05 + 0.04 * far) * vary(0.2), attack: 0.01 });
    clicks(v, { delay: 0.01, n: 3 + Math.round(5 * far), gap: dur / 6, spread: 0.8, freq: 2400, gain: 0.012 });
    noise(v, { dur: 0.08 * vary(0.2), type: "lowpass", freq: 600 * vary(0.15), q: 0.8, gain: 0.03 * vary(0.2), attack: 0.004 });
    if (d.parried) tone(v, { delay: dur * 0.9, dur: 0.08 * vary(0.15), freq: 105 * vary(0.1), to: 48, gain: 0.08 * vary(0.2) });
  }
  // A flail's chain wrapping a blade or a shield's rim: the links rattling
  // round it, slapping its material (steel a short ring, wood a knock),
  // and a clank as the chain draws tight. Faster, louder.
  function chain(v, d) {
    const k = Math.min(1, (d.speed || 3) / 10), mt = asItem(d.material) || "steel";
    clicks(v, { n: 7 + Math.round(6 * k), gap: 0.011, spread: 0.7, freq: 3600, gain: 0.03 + 0.03 * k });
    if (mt === "steel" || mt === "iron") ring(v, { delay: 0.01, f0: (mt === "steel" ? 1700 : 900) * vary(0.06), decay: 0.12, gain: 0.025 + 0.02 * k, n: 3 });
    else tone(v, { delay: 0.01, dur: 0.04, type: "triangle", freq: (d.shield ? 300 : 420) * vary(0.1), to: 260, gain: 0.04 + 0.03 * k, attack: 0.001 });
    ring(v, { delay: 0.08 + 0.03 * Math.random(), f0: 1100 * vary(0.08), decay: 0.08, gain: 0.03 + 0.02 * k, n: 3 });
    tone(v, { delay: 0.08, dur: 0.04, type: "triangle", freq: 380 * vary(0.1), to: 280, gain: 0.03 * vary(0.2), attack: 0.001 });
  }
  // A weapon damaged, under the blow's or the meeting's own sound: a snap
  // (a piece of it broken off: a hard crack, its ring choked short, a
  // falling tone as the part goes), a chip (a small tick and a tiny ring),
  // bone marking its edge (a gritty tick), stone scuffing it (a short rasp).
  function damage(v, d) {
    const mt = asItem(d.material) || "steel", metal = mt === "steel" || mt === "iron";
    if (d.stage === "snap") {
      noise(v, { dur: 0.015, type: "highpass", freq: 2600 * vary(0.1), q: 0.7, gain: 0.16, attack: 0.0005 });
      if (metal) ring(v, { f0: (mt === "steel" ? 2100 : 1200) * vary(0.06), decay: 0.07, gain: 0.05, n: 4 });
      else { tone(v, { dur: 0.05, type: "triangle", freq: 600 * vary(0.1), to: 300, gain: 0.07, attack: 0.001 }); clicks(v, { delay: 0.01, n: 5, gap: 0.01, freq: 1800, gain: 0.03 }); }
      tone(v, { delay: 0.01, dur: 0.08, freq: 420 * vary(0.1), to: 180, gain: 0.04 });
    } else if (d.stage === "chip") {
      noise(v, { dur: 0.008, type: "highpass", freq: 3500 * vary(0.1), q: 0.7, gain: 0.05, attack: 0.0005 });
      if (metal) ring(v, { f0: 3000 * vary(0.08), decay: 0.05, gain: 0.012, n: 2 });
    } else if (d.stage === "bone") {
      clicks(v, { n: 2 + Math.floor(Math.random() * 2), gap: 0.01, freq: 2200, gain: 0.025 });
      noise(v, { dur: 0.025, freq: 1700 * vary(0.15), q: 1.5, gain: 0.02, attack: 0.002 });
    } else if (d.stage === "stone") {
      noise(v, { dur: 0.05 * vary(0.2), freq: [[0, 3000 * vary(0.1)], [0.05, 2200]], q: 2, gain: 0.03, attack: 0.003 });
      clicks(v, { delay: 0.005, n: 3, gap: 0.012, freq: 3200, gain: 0.015 });
    }
  }
  // A hammer blow on the anvil: the hammer's hard clang on the anvil's
  // face, the weapon's own ring under it (a heavier one lower), a thud
  // through the stump; the last a lighter tap after, the hammer bouncing.
  function anvil(v, d) {
    const w = heft(d.weight, 1500), mt = asItem(d.material) || "steel";
    noise(v, { dur: 0.01, type: "highpass", freq: 3200 * vary(0.1), q: 0.7, gain: 0.14, attack: 0.0005 });
    ring(v, { f0: 1150 * vary(0.04), decay: 0.4, gain: 0.07, n: 4 });
    if (mt === "steel" || mt === "iron") ring(v, { delay: 0.002, f0: (mt === "steel" ? 1700 : 900) * (1.1 - 0.3 * w) * vary(0.06), decay: 0.25, gain: 0.03, n: 3 });
    else tone(v, { dur: 0.05, type: "triangle", freq: 400 * vary(0.1), to: 280, gain: 0.05, attack: 0.001 });
    tone(v, { dur: 0.08, freq: 170 * vary(0.1), to: 80, gain: 0.08 });
    if (d.last) ring(v, { delay: 0.16 + 0.04 * Math.random(), f0: 1150 * vary(0.04), decay: 0.25, gain: 0.025, n: 4 });
  }

  // ---- (the sound pass, slice 4) bodies ----
  // What a body's armour and frame add as it meets the floor (`scale` its
  // weight): plate a clattering crash, mail a heavy jingle, an automaton's
  // shell a metal crash; into water a splash.
  function bodyMeets(v, d, scale) {
    if (d.armour === "plate" || d.creature === "automaton") {
      ring(v, { delay: 0.005, f0: (d.creature === "automaton" ? 210 : 340) * vary(0.08), decay: 0.3, gain: 0.05 * scale, n: 4 });
      ring(v, { delay: 0.05 + Math.random() * 0.04, f0: 520 * vary(0.1), decay: 0.15, gain: 0.025 * scale, n: 3 });
      noise(v, { dur: 0.03, type: "highpass", freq: 2400, q: 0.7, gain: 0.06 * scale, attack: 0.001 });
    } else if (d.armour === "mail") {
      clicks(v, { n: 12, gap: 0.01, spread: 0.9, freq: 4000, gain: 0.03 * scale });
      noise(v, { delay: 0.005, dur: 0.12, freq: 3400, q: 2, gain: 0.03 * scale, attack: 0.004 });
    }
    if (d.on === "water") noise(v, { dur: 0.35 * vary(0.15), freq: [[0, 1600], [0.35, 600]], q: 0.7, gain: 0.12 * scale * vary(0.2), attack: 0.006 });
  }
  // A body meeting the floor after it went down (a ragdoll's bounce or its
  // roll's next contact), by the `speed` it met it at: a thud, the cloth,
  // a slap of a limb for a hard one; on a body, a dull fleshy one. A fall
  // from a height (`drop`, m): on the feet a heavy stamp and the knees
  // giving under it (a long drop a grunt of the floor and the body
  // folding), else the whole body slamming down. Its armour and its kind
  // (bodyMeets): a skeleton clatters.
  function land(v, d) {
    const drop = Number.isFinite(d.drop) && d.drop > 0 ? d.drop : 0;
    const k = drop ? Math.min(1, drop / 3) : Math.min(1, (Number.isFinite(d.speed) ? d.speed : 2) / 6);
    bodyMeets(v, d, 0.4 + 0.6 * k);
    if (d.creature === "skeleton") {
      clatter(v, { n: 3 + Math.round(6 * k), dur: 0.12 + 0.15 * k, level: 0.03 + 0.05 * k });
      return;
    }
    if (drop && d.feet) {
      if (d.on === "spikes") spiked(v, k);
      tone(v, { dur: 0.1 * vary(0.15), freq: (110 - 30 * k) * vary(0.1), to: 45, gain: (0.08 + 0.18 * k) * vary(0.15) });
      tone(v, { delay: 0.02 + Math.random() * 0.02, dur: 0.1 * vary(0.15), freq: (100 - 30 * k) * vary(0.1), to: 42, gain: (0.06 + 0.15 * k) * vary(0.15) });
      noise(v, { dur: 0.06 * vary(0.2), freq: 1100 * vary(0.15), q: 1, gain: (0.04 + 0.05 * k) * vary(0.2) });
      if (k > 0.4) {
        tone(v, { delay: 0.1 + Math.random() * 0.05, dur: 0.16 * vary(0.15), freq: 80 * vary(0.1), to: 35, gain: 0.1 * k * vary(0.15) });
        noise(v, { delay: 0.08, dur: 0.2 * vary(0.2), type: "lowpass", freq: 420, q: 0.7, gain: 0.06 * k * vary(0.2), attack: 0.02 });
      }
      return;
    }
    if (d.on === "spikes") spiked(v, k);
    const soft = d.on === "body";
    tone(v, { dur: (0.12 + 0.12 * k) * vary(0.15), freq: (soft ? 60 : 85 - 15 * k) * vary(0.1), to: soft ? 30 : 38, gain: (0.05 + 0.22 * k) * vary(0.15) });
    noise(v, { dur: (0.1 + 0.12 * k) * vary(0.2), type: "lowpass", freq: (soft ? 280 : 500) * vary(0.15), q: 0.7, gain: (0.04 + 0.1 * k) * vary(0.15), attack: 0.008 });
    if (!soft && k > 0.35) noise(v, { delay: 0.03 + Math.random() * 0.05, dur: 0.03, freq: 1400 * vary(0.2), q: 1.2, gain: 0.04 * k * vary(0.2), attack: 0.002 }); // (a limb's slap)
  }
  // A body crushed under falling matter: the mass landing (a deep boom
  // and a rush of its grit, bigger for more blocks and a longer drop), the
  // matter's own crash (stone cracking and chips; timber splintering;
  // earth a heavy thud), and under it the body: bones crunching and a wet
  // give (a skeleton's bones splintering dry; an automaton's shell
  // buckling).
  function crush(v, d) {
    const k = Math.min(1, Math.sqrt((d.blocks || 1) / 6) * (Number.isFinite(d.drop) ? 0.6 + 0.4 * Math.min(1, d.drop / 3) : 1));
    const fam = family(d.material) || "stone";
    tone(v, { dur: (0.35 + 0.3 * k) * vary(0.12), freq: 58 * vary(0.1), to: 26, gain: (0.25 + 0.25 * k) * vary(0.1) });
    noise(v, { dur: (0.4 + 0.4 * k) * vary(0.15), type: "lowpass", freq: [[0, 900], [0.5, 300]], q: 0.7, gain: (0.12 + 0.1 * k) * vary(0.15), attack: 0.004 });
    strike(v, { momentum: 600 + 800 * k }, fam === "timber" || fam === "earth" || fam === "glass" ? fam : "stone");
    if (d.creature === "skeleton") return clatter(v, { delay: 0.03, n: 10, dur: 0.3, level: 0.06 });
    if (d.creature === "automaton") {
      ring(v, { delay: 0.02, f0: 190 * vary(0.08), decay: 0.4, gain: 0.06, n: 4 });
      noise(v, { delay: 0.03, dur: 0.25, freq: [[0, 1800], [0.25, 700]], q: 2.5, gain: 0.05, attack: 0.01 }); // (its shell buckling)
      return;
    }
    bones(v, { delay: 0.03, edge: false, many: 8, m: 0.6 + 0.4 * k });
    tear(v, { delay: 0.04, dur: 0.18, level: 0.07, freq: 500, grains: 8 });
  }
  // Bone breaking by its own crack (the breaks frame): ribs a muffled
  // crunching run inside the chest (two or three going); the skull a
  // sharp hollow crack with a knock; a limb's a plain snap. Broken through
  // (level 2) louder and fuller than cracked. A skeleton's dry and bright;
  // an automaton's frame a metal snap with a twang.
  function crack(v, d) {
    const full = (d.level || 1) >= 2, g = full ? 1 : 0.6;
    if (d.creature === "automaton") {
      noise(v, { dur: 0.012, type: "highpass", freq: 3200, q: 0.7, gain: 0.07 * g, attack: 0.0005 });
      ring(v, { delay: 0.003, f0: 620 * vary(0.08), decay: 0.2, gain: 0.03 * g, n: 3 });
      tone(v, { delay: 0.01, dur: 0.2, type: "triangle", freq: 190 * vary(0.1), to: 170, gain: 0.02 * g, attack: 0.002 });
      return;
    }
    const dry = d.creature === "skeleton" ? 1.3 : 1;
    if (d.bone === "ribs") {
      for (let i = 0, n = full ? 3 : 2; i < n; i++) {
        const at = i * 0.035 * vary(0.3);
        noise(v, { delay: at, dur: 0.018 * vary(0.25), freq: 1300 * dry * vary(0.2), q: 2.2, gain: 0.06 * g * vary(0.2), attack: 0.001 });
        tone(v, { delay: at, dur: 0.04 * vary(0.2), type: "triangle", freq: 520 * dry * vary(0.12), to: 260, glide: 0.03, gain: 0.035 * g * vary(0.2), attack: 0.001 });
      }
      noise(v, { delay: 0.01, dur: 0.08, type: "lowpass", freq: 300, q: 1, gain: 0.04 * g, attack: 0.004 }); // (inside the chest)
    } else if (d.bone === "skull") {
      noise(v, { dur: 0.012 * vary(0.2), type: "highpass", freq: 2800 * dry, q: 0.7, gain: 0.1 * g * vary(0.15), attack: 0.0008 });
      tone(v, { dur: 0.07 * vary(0.15), type: "triangle", freq: 380 * dry * vary(0.1), to: 250, gain: 0.07 * g * vary(0.15), attack: 0.001 });
      tone(v, { delay: 0.004, dur: 0.035, type: "triangle", freq: 1500 * dry * vary(0.12), to: 800, glide: 0.03, gain: 0.04 * g, attack: 0.001 });
    } else bones(v, { edge: true, many: full ? 6 : 0, m: 0.5 * g });
  }
  // A body moving on the ground, heard as its cloth, its armour and the
  // floor: lying down a slump of cloth and a soft thump; a roll two
  // thumps (shoulder, hip) and a swish; a crawl's pull a drag of cloth on
  // the floor and a hand's pat; rising cloth gathering and the feet
  // scuffing under it. Its armour clanks or jingles through it (plate a
  // scrape on a crawl); a skeleton clicks and knocks; an automaton whirs.
  function move(v, d) {
    const a = d.action, heavy = 1 + Math.min(1, (d.load || 0) / 40) * 0.5;
    const dur = a === "roll" ? 0.45 : a === "crawl" ? 0.28 : a === "rise" ? 0.4 : 0.35;
    noise(v, { dur: dur * vary(0.15), freq: [[0, 700], [dur * 0.5, a === "rise" ? 1300 : 1000], [dur, 600]], q: 0.8, gain: 0.03 * vary(0.2), attack: dur * 0.3 });
    if (a === "down") tone(v, { delay: dur * 0.6, dur: 0.12, freq: 85 * vary(0.1), to: 40, gain: 0.08 * heavy * vary(0.15) });
    if (a === "roll") {
      tone(v, { delay: 0.05, dur: 0.1, freq: 90 * vary(0.1), to: 42, gain: 0.08 * heavy * vary(0.15) });
      tone(v, { delay: 0.22 + Math.random() * 0.06, dur: 0.12, freq: 75 * vary(0.1), to: 38, gain: 0.09 * heavy * vary(0.15) });
    }
    if (a === "crawl") {
      noise(v, { dur: 0.22 * vary(0.15), type: "lowpass", freq: 650, q: 0.9, gain: 0.03 * heavy * vary(0.2), attack: 0.08 });
      tone(v, { delay: 0.02, dur: 0.05, freq: 130 * vary(0.1), to: 70, gain: 0.03 * vary(0.2) });
    }
    if (a === "rise") {
      noise(v, { delay: 0.25, dur: 0.06, freq: 900 * vary(0.15), q: 1, gain: 0.03 * vary(0.2) });
      tone(v, { delay: 0.3, dur: 0.07, freq: 110 * vary(0.1), to: 55, gain: 0.04 * heavy * vary(0.2) });
    }
    const times = a === "roll" ? [0.05, 0.25] : a === "crawl" ? [0.05] : [dur * 0.5];
    for (const t of times) {
      if (d.armour === "plate") {
        if (a === "crawl") noise(v, { delay: t, dur: 0.2, freq: [[0, 2400], [0.2, 1900]], q: 3, gain: 0.02, attack: 0.05 });
        else ring(v, { delay: t, f0: (380 + Math.random() * 200) * vary(0.06), decay: 0.12, gain: 0.02, n: 3 });
      } else if (d.armour === "mail") clicks(v, { delay: t, n: 6, gap: 0.015, spread: 0.8, freq: 4000, gain: 0.015 });
      if (d.creature === "skeleton") clatter(v, { delay: t, n: 3, dur: 0.1, level: 0.03 });
      else if (d.creature === "automaton") tone(v, { delay: t, dur: 0.15, type: "triangle", freq: 600 * vary(0.1), to: 850, gain: 0.008, attack: 0.02 });
    }
  }
  // ---- (the sound pass, slice 5) the place ----
  // Something going into water, by its mass and the speed it went in at
  // (k 0..1: its momentum against a body jumping in): the slap of the
  // surface, the water thrown up, a deep plunge for a heavy thing (a small
  // thing a plop), the drops falling back.
  function splash(v, d) {
    const mass = Math.max(0.05, d.mass || 5), speed = Math.max(0.3, d.speed || 2);
    splashOf(v, Math.min(1, Math.sqrt((mass * speed) / 400)), 0);
  }
  function splashOf(v, k, delay) {
    noise(v, { delay, dur: 0.02 + 0.03 * k, type: "highpass", freq: 1400 * vary(0.15), q: 0.7, gain: (0.04 + 0.12 * k) * vary(0.15), attack: 0.001 });
    const dur = (0.2 + 0.55 * k) * vary(0.15);
    noise(v, { delay: delay + 0.005, dur, freq: [[0, 1900 * vary(0.1)], [dur * 0.4, 1100], [dur, 500]], q: 0.8, gain: (0.03 + 0.13 * k) * vary(0.15), attack: 0.01 });
    if (k > 0.25) {
      tone(v, { delay, dur: 0.18 + 0.2 * k, freq: (140 - 60 * k) * vary(0.1), to: 45, gain: 0.12 * k * vary(0.15), attack: 0.004 });
      noise(v, { delay: delay + 0.01, dur: 0.3 + 0.3 * k, type: "lowpass", freq: [[0, 600], [0.5, 220]], q: 0.8, gain: 0.08 * k * vary(0.15), attack: 0.02 });
    } else {
      const f = (500 + 500 * (1 - k)) * vary(0.15);
      tone(v, { delay: delay + 0.01, dur: 0.06, freq: f, to: f * 1.8, glide: 0.05, gain: 0.03 + 0.04 * k, attack: 0.002 }); // (the plop)
    }
    clicks(v, { delay: delay + 0.1 + 0.15 * k, n: 3 + Math.round(12 * k), gap: 0.03 + 0.03 * k, spread: 0.9, freq: 2400, gain: 0.012 + 0.025 * k });
  }
  // A foot slipping on ice: the sole shooting out (a scraping hiss), the
  // arms thrown out (cloth), the weight caught on the other foot (a thump,
  // heavier with a load), the armour's jolt.
  function slip(v, d) {
    const k = Math.min(1, (d.speed || 2) / 6), heavy = 1 + Math.min(1, (d.load || 0) / 40) * 0.5, dur = (0.12 + 0.12 * k) * vary(0.15);
    noise(v, { dur, freq: [[0, 2600 * vary(0.1)], [dur, 1300]], q: 1.6, gain: (0.03 + 0.04 * k) * vary(0.2), attack: 0.004 });
    noise(v, { dur: dur * 0.8, type: "highpass", freq: 4200, q: 0.7, gain: 0.015 + 0.02 * k, attack: 0.003 });
    tone(v, { delay: dur * 0.8, dur: 0.1, freq: 110 * vary(0.1), to: 50, gain: (0.05 + 0.07 * k) * heavy * vary(0.15) });
    noise(v, { delay: dur * 0.6, dur: 0.18, freq: [[0, 700], [0.18, 1200]], q: 0.8, gain: 0.025 * vary(0.2), attack: 0.05 });
    if (d.armour === "plate") ring(v, { delay: dur * 0.8, f0: 420 * vary(0.08), decay: 0.12, gain: 0.02, n: 3 });
    else if (d.armour === "mail") clicks(v, { delay: dur * 0.8, n: 6, gap: 0.012, freq: 4000, gain: 0.015 });
  }
  // Crackles: `n` small pops strewn over `dur` s, a sharp tick and now and
  // then a lower snap (a knot bursting).
  function crackles(v, { delay = 0, n, dur, level }) {
    for (let i = 0; i < n; i++) {
      const at = delay + Math.random() * dur;
      noise(v, { delay: at, dur: 0.004 + 0.006 * Math.random(), freq: 1800 + 3500 * Math.random(), q: 2.5, gain: level * (0.4 + 0.8 * Math.random()), attack: 0.0005 });
      if (Math.random() < 0.15) tone(v, { delay: at, dur: 0.025, type: "triangle", freq: 300 + 300 * Math.random(), to: 150, gain: level * 0.8, attack: 0.001 });
    }
  }
  // A creak: wood or iron sticking and slipping, a run of pulses (a
  // sawtooth at `rate` Hz, gliding to `to`) through the part's resonance
  // at `f` Hz.
  function creak(v, { delay = 0, dur, rate, to = rate, f, q = 6, level }) {
    const ctx = st.ctx, at = v.at + delay, osc = ctx.createOscillator(), bp = ctx.createBiquadFilter();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(rate, at);
    osc.frequency.linearRampToValueAtTime(to, at + dur);
    bp.type = "bandpass";
    bp.frequency.value = f;
    bp.Q.value = q;
    osc.connect(bp);
    bp.connect(envelope(v, at, dur * 0.3, dur, level));
    osc.start(at);
    osc.stop(at + dur + 0.05);
    v.nodes.push(osc, bp);
  }
  // Fire, by its stage: catching (a soft whoomp by the size of what
  // caught, crackles taking hold; with oil a flare, a roar rising under
  // it); a torch or an arrow lit (its head catching with a short whoosh), a
  // blade come out hot (a tick of the steel, a faint sizzle); put out by
  // water (steam hissing and spitting, the douse); dying (a last breath of
  // flame, a few crackles); oil spilt (a thick glugging splash).
  function fireKind(v, d) {
    const s = Math.min(1, Math.sqrt(Math.max(0, d.size || 0.3) / 2)), oil = Math.min(1, (d.oil || 0) / 500);
    if (d.stage === "catch") {
      const k = Math.min(1, 0.3 + 0.7 * s + 0.6 * oil), dur = (0.35 + 0.5 * k) * vary(0.15);
      noise(v, { dur, type: "lowpass", freq: [[0, 180], [dur * 0.35, 700 + 900 * oil], [dur, 300]], q: 0.9, gain: (0.06 + 0.16 * k) * vary(0.15), attack: dur * 0.3 });
      if (oil > 0) {
        tone(v, { dur: dur * 1.2, freq: 70 * vary(0.1), to: 38, gain: 0.12 * oil, attack: 0.03 });
        noise(v, { delay: 0.05, dur: dur * 1.5, freq: [[0, 500], [dur, 1400], [dur * 1.5, 700]], q: 0.7, gain: 0.07 * oil, attack: 0.1 });
      }
      crackles(v, { delay: dur * 0.3, n: 4 + Math.round(8 * k), dur: dur * 1.5, level: 0.02 + 0.03 * k });
    } else if (d.stage === "light") {
      if (d.what === "hot") {
        ring(v, { f0: 2900 * vary(0.08), decay: 0.15, gain: 0.012, n: 3 });
        noise(v, { dur: 0.4, type: "highpass", freq: 5000, q: 0.7, gain: 0.012, attack: 0.02 });
        return;
      }
      const big = d.what === "arrow" ? 0.55 : 1, dur = 0.35 * big * vary(0.15);
      noise(v, { dur, freq: [[0, 350], [dur * 0.5, 1300], [dur, 700]], q: 0.9, gain: 0.07 * big * vary(0.15), attack: dur * 0.25 });
      noise(v, { dur: dur * 1.3, type: "lowpass", freq: 300, q: 0.8, gain: 0.05 * big, attack: dur * 0.4 });
      crackles(v, { delay: dur * 0.4, n: 3 + Math.round(4 * big), dur: 0.5, level: 0.02 * big });
    } else if (d.stage === "hiss") {
      const k = d.body ? 0.6 : 0.3 + 0.7 * s, dur = (0.6 + 0.9 * k) * vary(0.15);
      noise(v, { dur, type: "highpass", freq: [[0, 5200], [dur, 2800]], q: 0.7, gain: (0.04 + 0.08 * k) * vary(0.15), attack: 0.01 });
      noise(v, { dur: dur * 0.7, freq: 3400 * vary(0.1), q: 2, gain: 0.03 * k, attack: 0.01 });
      clicks(v, { delay: 0.02, n: 4 + Math.round(8 * k), gap: dur / 10, spread: 0.9, freq: 3000, gain: 0.02 + 0.02 * k });
      noise(v, { delay: 0.01, dur: 0.15, type: "lowpass", freq: 400, q: 0.8, gain: 0.04 * k, attack: 0.005 });
    } else if (d.stage === "out") {
      noise(v, { dur: 0.3, type: "lowpass", freq: [[0, 500], [0.3, 160]], q: 0.8, gain: (d.body ? 0.06 : 0.03 + 0.04 * s) * vary(0.2), attack: 0.02 });
      crackles(v, { delay: 0.05, n: 2 + Math.round(2 * Math.random()), dur: 0.5, level: 0.015 });
    } else if (d.stage === "spill") {
      const k = Math.min(1, 0.3 + oil);
      noise(v, { dur: 0.25 * vary(0.15), type: "lowpass", freq: [[0, 900], [0.25, 350]], q: 1.4, gain: (0.04 + 0.06 * k) * vary(0.15), attack: 0.004 });
      gurgle(v, { delay: 0.02, dur: 0.15 + 0.2 * k, level: 0.03 + 0.03 * k, bright: true });
      clicks(v, { delay: 0.05, n: 4 + Math.round(6 * k), gap: 0.025, spread: 0.8, freq: 1400, gain: 0.015 + 0.015 * k });
    }
  }
  // A mechanism starting or stopping, by its kind, matter and mass (w):
  // starting, a jolt as it takes its weight (an iron gate's chains
  // drawing tight, a door's hinge giving a first creak, a wooden knock);
  // stopping, a clank by its speed and mass (iron ringing and its chain
  // settling, timber and stone knocking as they do), a door's latch, a
  // dropped one's crash.
  function mechKind(v, d) {
    const fam = family(d.material) || "timber", w = Math.min(1, Math.sqrt((d.mass || 100) / 2000)), sp = Math.min(1, (d.speed || 0) / 4);
    const metal = fam === "iron" || fam === "steel";
    if (d.stage === "start") {
      tone(v, { dur: 0.08 + 0.1 * w, freq: (180 - 100 * w) * vary(0.1), to: 60, gain: (0.04 + 0.08 * w) * vary(0.15) });
      if (metal) clicks(v, { n: 4 + Math.round(6 * w), gap: 0.02, spread: 0.6, freq: 2600 - 900 * w, gain: 0.02 + 0.02 * w });
      else if (d.motion === "hinge") creak(v, { delay: 0.01, dur: 0.2 + 0.2 * w, rate: 45, to: 70, f: 900 - 400 * w, level: 0.025 });
      else noise(v, { dur: 0.05, type: "lowpass", freq: 800, q: 1, gain: 0.04 + 0.03 * w });
      return;
    }
    const k = Math.min(1, 0.25 + 0.75 * sp) * (0.4 + 0.6 * w);
    tone(v, { dur: (0.12 + 0.25 * w) * vary(0.12), freq: (140 - 90 * w) * vary(0.1), to: 35, gain: (0.06 + 0.2 * k) * (d.fall ? 1.4 : 1) * vary(0.12) });
    if (metal) {
      ring(v, { delay: 0.003, f0: (520 - 300 * w) * vary(0.08), decay: 0.25 + 0.5 * w, gain: 0.03 + 0.05 * k, n: 4 });
      noise(v, { dur: 0.02, type: "highpass", freq: 2500, q: 0.7, gain: 0.05 * k, attack: 0.0008 });
      clicks(v, { delay: 0.02, n: 3 + Math.round(6 * k), gap: 0.025, spread: 0.7, freq: 2200, gain: 0.015 + 0.02 * k });
    } else strike(v, { momentum: 150 + 900 * k }, fam === "stone" || fam === "earth" ? fam : "timber");
    if (d.motion === "hinge" && w < 0.4) noise(v, { delay: 0.03, dur: 0.012, freq: 2200, q: 2, gain: 0.03, attack: 0.001 }); // (a latch)
    if (d.fall) noise(v, { dur: 0.5 + 0.4 * w, type: "lowpass", freq: [[0, 900], [0.5, 200]], q: 0.7, gain: 0.12 * k, attack: 0.004 });
  }
  // A block of the place cracked or broken, by its matter: stone a crack
  // through it, a grinding crunch and chips (broken, its pieces knocking
  // down after; ice and glass ring); timber the fibres' creaking give, the
  // snap and splinters, tearing; earth a thud crumbling; iron a ringing
  // clank. More blocks at once fuller; one burnt through gives softly, a
  // crumbling crackle.
  function breaking(v, d) {
    const fam = family(d.material) || "stone", n = Math.min(1, Math.sqrt((d.blocks || 1) / 6)), gone = (d.level || 1) >= 4, k = (gone ? 0.6 : 0.3) + 0.4 * n;
    if (d.burnt) {
      crackles(v, { n: 6 + Math.round(8 * n), dur: 0.5, level: 0.02 });
      noise(v, { dur: 0.4, type: "lowpass", freq: [[0, 700], [0.4, 250]], q: 0.8, gain: 0.04 + 0.04 * n, attack: 0.03 });
      tone(v, { delay: 0.15, dur: 0.15, freq: 90 * vary(0.1), to: 45, gain: 0.05 + 0.05 * n });
      return;
    }
    if (fam === "timber") {
      const t = 0.06 + 0.06 * k;
      creak(v, { dur: t + 0.02, rate: 70, to: 140, f: 700, q: 4, level: 0.03 + 0.03 * k });
      noise(v, { delay: t, dur: 0.015, type: "highpass", freq: 2200, q: 0.7, gain: 0.08 + 0.08 * k, attack: 0.0006 });
      tone(v, { delay: t, dur: 0.12, type: "triangle", freq: 320 * vary(0.1), to: 130, gain: 0.06 + 0.06 * k });
      noise(v, { delay: t + 0.01, dur: 0.1 + 0.25 * k, freq: [[0, 2600], [0.2, 1200]], q: 1.2, gain: 0.03 + 0.04 * k, attack: 0.004 });
      clicks(v, { delay: t + 0.02, n: 4 + Math.round(10 * k), gap: 0.018, spread: 0.9, freq: 2400, gain: 0.02 + 0.02 * k });
      return;
    }
    if (fam === "iron" || fam === "steel") {
      ring(v, { f0: 380 * vary(0.1), decay: 0.4, gain: 0.04 + 0.04 * k, n: 4 });
      noise(v, { dur: 0.02, type: "highpass", freq: 2500, q: 0.7, gain: 0.05 * k, attack: 0.0008 });
      return;
    }
    if (fam === "earth" || fam === "padding") {
      tone(v, { dur: 0.12, freq: 95 * vary(0.1), to: 45, gain: 0.08 + 0.08 * k });
      noise(v, { delay: 0.01, dur: 0.3 + 0.3 * k, freq: [[0, 1400], [0.4, 500]], q: 0.7, gain: 0.03 + 0.04 * k, attack: 0.02 });
      return;
    }
    const glassy = d.material === "ice" || fam === "glass";
    noise(v, { dur: 0.012, type: "highpass", freq: glassy ? 4200 : 3000, q: 0.7, gain: 0.1 + 0.08 * k, attack: 0.0005 });
    tone(v, { dur: 0.06, type: "triangle", freq: (glassy ? 1400 : 600) * vary(0.1), to: glassy ? 900 : 300, gain: 0.05 + 0.05 * k, attack: 0.001 });
    for (let i = 0; i < 3; i++) noise(v, { delay: 0.01 + i * 0.02 * vary(0.3), dur: 0.03, freq: (glassy ? 2400 : 900) * vary(0.25), q: 2, gain: (0.04 + 0.04 * k) * vary(0.2), attack: 0.002 });
    clicks(v, { delay: 0.02, n: 4 + Math.round(8 * k), gap: 0.02, spread: 0.8, freq: glassy ? 5000 : 2600, gain: 0.02 + 0.02 * k });
    if (glassy) ring(v, { delay: 0.01, f0: 2200 * vary(0.1), decay: 0.3, gain: 0.02 * k, n: 3 });
    if (gone) {
      tone(v, { delay: 0.03, dur: 0.15, freq: 110 * vary(0.1), to: 50, gain: 0.06 + 0.06 * n });
      for (let i = 0, m = 3 + Math.round(5 * n); i < m; i++) {
        const f = 260 + 380 * Math.random();
        tone(v, { delay: 0.08 + i * 0.05 * vary(0.4), dur: 0.035, type: "triangle", freq: f, to: f * 0.7, glide: 0.03, gain: 0.03 * (1 - 0.5 * i / m) * vary(0.3), attack: 0.001 });
      }
    }
  }
  // Fallen matter landing, by its mass, its drop and its matter: a deep
  // boom and a rush of grit, the matter's own crash (stone cracking, timber
  // knocking and splintering, earth a heavy thud; iron a low clang), then
  // the rubble settling: stones or timbers knocking down after, fewer and
  // quieter, a trickle of grit. Into water, a splash by its mass.
  function rubble(v, d) {
    const fam = family(d.material) || "stone", w = Math.min(1, Math.sqrt((d.mass || 100) / 3000)), drop = Math.min(1, (d.drop || 1) / 4);
    const k = Math.min(1, w * (0.5 + 0.5 * drop) + 0.1);
    if (d.water) return splashOf(v, Math.min(1, 0.4 + 0.6 * k), 0);
    tone(v, { dur: (0.25 + 0.35 * k) * vary(0.12), freq: (75 - 25 * k) * vary(0.1), to: 28, gain: (0.12 + 0.28 * k) * vary(0.1) });
    noise(v, { dur: 0.25 + 0.4 * k, type: "lowpass", freq: [[0, 1000], [0.4, 260]], q: 0.7, gain: 0.06 + 0.12 * k, attack: 0.003 });
    if (fam === "iron" || fam === "steel") ring(v, { delay: 0.004, f0: 260 * vary(0.1), decay: 0.6, gain: 0.04 + 0.05 * k, n: 4 });
    else strike(v, { momentum: 300 + 1200 * k }, fam === "timber" || fam === "earth" || fam === "glass" ? fam : "stone");
    const wood = fam === "timber", n = 3 + Math.round(10 * k);
    let at = 0.12;
    for (let i = 0; i < n; i++) {
      at += (0.04 + 0.12 * Math.random()) * (1 + i / n);
      const f = (wood ? 250 + 300 * Math.random() : 500 + 900 * Math.random());
      tone(v, { delay: at, dur: wood ? 0.05 : 0.03, type: "triangle", freq: f, to: f * 0.7, glide: 0.03, gain: (0.04 + 0.04 * k) * (1 - 0.7 * i / n) * vary(0.3), attack: 0.001 });
    }
    if (fam !== "earth") noise(v, { delay: 0.2, dur: 0.6 + 0.8 * k, freq: [[0, 2200], [0.8, 1200]], q: 0.9, gain: 0.015 + 0.02 * k, attack: 0.15 });
  }

  // ---- (the sound pass, slice 6) the ladder, handling, the sweep ----
  // (slice 6) A body come down on spikes: the iron points knocking as they
  // meet it, and the wet punctures as they go in (by how hard it fell).
  function spiked(v, k) {
    for (let i = 0, n = 3 + Math.round(4 * k); i < n; i++) {
      const at = 0.004 + Math.random() * 0.03;
      ring(v, { delay: at, f0: (900 + 600 * Math.random()) * vary(0.05), decay: 0.06, gain: 0.008 + 0.01 * k, n: 2 });
      noise(v, { delay: at + 0.005, dur: 0.05 + 0.05 * k, type: "lowpass", freq: 700 * vary(0.2), q: 2.5, gain: (0.03 + 0.05 * k) * vary(0.3), attack: 0.004 });
    }
    tear(v, { delay: 0.02, dur: 0.08 + 0.1 * k, level: 0.03 + 0.04 * k, freq: 900, grains: 5 + Math.round(6 * k), point: true });
  }
  // The ring's bell, struck: the clapper's knock and a bronze bell's
  // partials (the hum an octave below, the prime, the minor third, the
  // fifth, the nominal an octave up and two above), each dying at its own
  // rate (the hum longest), two of them a hair apart so the note beats as
  // a bell's does. `ring` one full stroke (the next bout called); `start`
  // two quick strokes (the opponent's gate shut behind it: fight); a
  // `reprieve` one soft stroke, its upper partials damped (a win, your
  // gate rising).
  const BELL_HZ = 330, BELL_LEVEL = 0.05, BELL_DECAY = 3.8; // (Hz, level, the hum's seconds: the ring's echo carries it on)
  const BELL_PARTIALS = [[0.5, 0.5, 1], [1, 1, 0.75], [1.2, 0.6, 0.5], [1.5, 0.35, 0.4], [2, 0.5, 0.32], [2.51, 0.22, 0.2], [3.01, 0.12, 0.14]];
  function stroke(v, delay, level, soft) {
    const f0 = BELL_HZ * vary(0.006), decay = BELL_DECAY * vary(0.08);
    noise(v, { delay, dur: 0.02, type: soft ? "lowpass" : "highpass", freq: soft ? 1200 : 2200, q: 0.8, gain: level * 1.4, attack: 0.0006 }); // (the clapper)
    tone(v, { delay, dur: 0.06, type: "triangle", freq: f0 * 2.4, to: f0 * 2, glide: 0.04, gain: level * 0.5, attack: 0.0008 });
    for (const [r, g, k] of BELL_PARTIALS) {
      if (soft && r > 2) continue;
      const f = f0 * r, dur = decay * k * (soft ? 0.8 : 1);
      tone(v, { delay, dur, freq: f, gain: level * g, attack: 0.002 });
      if (r === 1 || r === 0.5) tone(v, { delay, dur: dur * 0.9, freq: f * 1.004, gain: level * g * 0.5, attack: 0.002 }); // (the beat)
    }
  }
  function bellKind(v, d) {
    if (d.stage === "start") {
      stroke(v, 0, BELL_LEVEL * 0.8, false);
      stroke(v, 0.5 * vary(0.05), BELL_LEVEL * 0.7, false);
      return;
    }
    if (d.stage === "reprieve") return stroke(v, 0, BELL_LEVEL * 0.4, true);
    stroke(v, 0, BELL_LEVEL, false);
  }
  // The terminal, an anvil-shaped stone with works in it: opened, a stone
  // lid grinding and a catch; points banked, its ratchet taking a click
  // for each and a weight dropping into place; points spent, the ratchet
  // running back and the weight lifting with a deep clunk and a breath of
  // air. A body re-forming (at the body): flesh drawing in, a low swell
  // and the sinews' creaks, a long breath taken (a skeleton's bones
  // knocking into place, an automaton's works winding up).
  function terminalKind(v, d) {
    const n = Math.max(1, Math.min(9, Math.round(d.points || 1)));
    if (d.stage === "open") {
      noise(v, { dur: 0.25 * vary(0.1), type: "lowpass", freq: [[0, 350], [0.25, 600]], q: 1.2, gain: 0.06 * vary(0.15), attack: 0.03 });
      tone(v, { delay: 0.24, dur: 0.05, type: "triangle", freq: 520 * vary(0.08), to: 380, gain: 0.04, attack: 0.001 });
      ring(v, { delay: 0.25, f0: 1500 * vary(0.06), decay: 0.12, gain: 0.008, n: 3 });
      return;
    }
    if (d.stage === "bank" || d.stage === "spend") {
      const back = d.stage === "spend";
      for (let i = 0; i < n; i++) {
        const at = i * (back ? 0.06 : 0.11) * vary(0.1);
        tone(v, { delay: at, dur: 0.02, type: "triangle", freq: (back ? 900 : 1300) * vary(0.05), gain: 0.03 * vary(0.15), attack: 0.0005 });
        noise(v, { delay: at, dur: 0.01, type: "highpass", freq: 3000, q: 0.7, gain: 0.02, attack: 0.0005 });
      }
      const at = n * (back ? 0.06 : 0.11) + 0.05;
      tone(v, { delay: at, dur: 0.18 * vary(0.1), freq: (back ? 70 : 95) * vary(0.08), to: 40, gain: 0.12 * vary(0.12) });
      strike(v, { momentum: 250 }, "stone");
      if (back) noise(v, { delay: at, dur: 0.4, type: "lowpass", freq: [[0, 500], [0.4, 200]], q: 0.8, gain: 0.03, attack: 0.05 });
      return;
    }
    // reform
    const k = Math.min(1, 0.4 + 0.1 * n);
    if (d.creature === "skeleton") return clatter(v, { n: 6 + n, dur: 0.6, level: 0.03 });
    if (d.creature === "automaton") {
      clicks(v, { n: 10 + 2 * n, gap: 0.04, spread: 0.3, freq: 2200, gain: 0.015 });
      tone(v, { dur: 0.6, type: "sawtooth", freq: 120, to: 340, glide: 0.55, gain: 0.006, attack: 0.1 });
      return;
    }
    noise(v, { dur: 0.9 * vary(0.1), type: "lowpass", freq: [[0, 180], [0.6, 420], [0.9, 260]], q: 2, gain: 0.07 * k * vary(0.15), attack: 0.35 });
    for (let i = 0, m = 4 + n; i < m; i++) creak(v, { delay: 0.1 + Math.random() * 0.6, dur: 0.08 + 0.08 * Math.random(), rate: 30 + 30 * Math.random(), to: 50, f: 500 + 400 * Math.random(), q: 5, level: 0.012 * k });
    tear(v, { delay: 0.15, dur: 0.5, level: 0.012 * k, freq: 700, grains: 6 });
    noise(v, { delay: 0.55, dur: 0.6 * vary(0.1), freq: [[0, 700], [0.6, 1000]], q: 0.6, gain: 0.035 * vary(0.2), attack: 0.25 }); // (a breath drawn)
  }
  // Gear handled. A guard raised: the arm and cloth swept up, the thing
  // brought across (a shield's strap creak and its board's knock; steel a
  // faint ring as it settles); lowered, the same falling and softer. A pack
  // or a quiver put on or off: its straps drawn, a buckle, its weight
  // settling (a pack's thump, a quiver's shafts rattling). An arrow taken
  // up off the floor: its shaft's tick lifting, slid in among the others.
  // A piece put on at once (the stand) by its suit: plate's clank and
  // buckle, mail's jingle, cloth's rustle; a stand given a piece: the same,
  // hung. Raised to the eye (aim): a brief rustle and the grip's creak.
  function gearKind(v, d) {
    const mt = asItem(d.material), w = heft(d.weight, 1500), up = d.stage === "guard-up";
    const buckle = (at, g = 1) => { ring(v, { delay: at, f0: 2300 * vary(0.08), decay: 0.06, gain: 0.012 * g, n: 3 }); noise(v, { delay: at, dur: 0.012, type: "highpass", freq: 3000, q: 0.7, gain: 0.02 * g, attack: 0.0006 }); };
    const strap = (at, dur, g = 1) => noise(v, { delay: at, dur, freq: [[0, 600 * vary(0.1)], [dur, 900]], q: 4, gain: 0.03 * g * vary(0.2), attack: dur * 0.3 });
    const suit = (at, kind, g = 1) => {
      if (kind === "plate") { ring(v, { delay: at, f0: 560 * vary(0.08), decay: 0.25, gain: 0.03 * g, n: 4 }); tone(v, { delay: at, dur: 0.05, freq: 160 * vary(0.1), to: 80, gain: 0.04 * g }); }
      else if (kind === "mail") clicks(v, { delay: at, n: 10, gap: 0.012, spread: 0.9, freq: 3800, gain: 0.02 * g });
      else noise(v, { delay: at, dur: 0.12, type: "lowpass", freq: 900 * vary(0.15), q: 0.8, gain: 0.04 * g, attack: 0.02 });
    };
    switch (d.stage) {
      case "guard-up":
      case "guard-down": {
        const dur = (up ? 0.14 : 0.18) * vary(0.15), g = up ? 1 : 0.6;
        noise(v, { dur, freq: [[0, (up ? 500 : 900) * vary(0.1)], [dur, up ? 1000 : 450]], q: 1, gain: (0.03 + 0.02 * w) * g * vary(0.2), attack: dur * 0.4 });
        if (d.shield || mt === "wood") {
          strap(0.01, 0.06, g);
          if (up) tone(v, { delay: dur * 0.9, dur: 0.05, type: "triangle", freq: 200 * vary(0.1), to: 140, gain: 0.03 * vary(0.2) });
        } else if ((mt === "steel" || mt === "iron") && up) ring(v, { delay: dur * 0.9, f0: (mt === "steel" ? 1400 : 800) * vary(0.06), decay: 0.12, gain: 0.005, n: 3 });
        if (d.armour) suit(dur * 0.8, d.armour === "plate" ? "plate" : d.armour, 0.4 * g);
        return;
      }
      case "pack-on":
      case "pack-off": {
        const on = d.stage === "pack-on";
        strap(0, 0.2, 1); buckle(0.2); strap(0.25, 0.15, 0.7); buckle(0.4, 0.8);
        tone(v, { delay: on ? 0.05 : 0.45, dur: 0.1, freq: 120 * vary(0.1), to: 60, gain: 0.07 * vary(0.15) });
        noise(v, { delay: on ? 0.05 : 0.45, dur: 0.12, type: "lowpass", freq: 600, q: 0.8, gain: 0.04 * vary(0.2), attack: 0.01 });
        return;
      }
      case "quiver-on":
      case "quiver-off":
        strap(0, 0.15, 0.8); buckle(0.15, 0.7);
        clicks(v, { delay: 0.05, n: 8, gap: 0.015, spread: 0.8, freq: 1400, gain: 0.02 });
        return;
      case "fetch":
        tone(v, { dur: 0.025, type: "triangle", freq: 700 * vary(0.1), to: 500, gain: 0.03 * vary(0.2), attack: 0.001 });
        noise(v, { delay: 0.25, dur: 0.12, freq: [[0, 1500], [0.12, 900]], q: 1.5, gain: 0.025 * vary(0.2), attack: 0.03 });
        clicks(v, { delay: 0.33, n: 4, gap: 0.015, spread: 0.8, freq: 1400, gain: 0.018 });
        return;
      case "don":
      case "refill":
        if (d.stage === "don") { strap(0.05, 0.12, 0.8); buckle(0.18, 0.8); }
        suit(0, d.suit, d.stage === "refill" ? 0.7 : 1);
        return;
      case "aim":
        noise(v, { dur: 0.1, freq: [[0, 700], [0.1, 1100]], q: 1, gain: 0.02 * vary(0.2), attack: 0.04 });
        creak(v, { delay: 0.06, dur: 0.06, rate: 50, to: 70, f: 800, q: 5, level: 0.008 });
        return;
      default:
        noise(v, { dur: 0.08, type: "lowpass", freq: 800, q: 0.8, gain: 0.02, attack: 0.01 });
    }
  }
  // A weapon stuck in the place wrenched free: the haft creaking under the
  // pull, the matter giving (timber a squeal of fibres, stone a grinding of
  // grit, earth a suck), a pop as it comes, the steel's ring after.
  function wrench(v, d) {
    const fam = family(d.matter) || "timber", mt = asItem(d.material), w = heft(d.weight, 1500);
    creak(v, { dur: 0.18, rate: 40, to: 80, f: mt === "wood" ? 700 : 1100, q: 6, level: 0.03 });
    if (fam === "timber") noise(v, { delay: 0.05, dur: 0.15, freq: [[0, 1800], [0.15, 900]], q: 4, gain: 0.04 * vary(0.2), attack: 0.04 });
    else if (fam === "earth") noise(v, { delay: 0.05, dur: 0.12, type: "lowpass", freq: [[0, 400], [0.12, 900]], q: 2, gain: 0.05 * vary(0.2), attack: 0.03 });
    else clicks(v, { delay: 0.04, n: 8, gap: 0.015, spread: 0.8, freq: 2600, gain: 0.02 });
    noise(v, { delay: 0.19, dur: 0.02, type: fam === "earth" ? "lowpass" : "bandpass", freq: fam === "earth" ? 600 : 1300, q: 1.2, gain: 0.07 * vary(0.2), attack: 0.001 });
    tone(v, { delay: 0.19, dur: 0.05, freq: (180 - 60 * w) * vary(0.1), to: 90, gain: 0.04 * vary(0.2) });
    if (mt === "steel" || mt === "iron") ring(v, { delay: 0.2, f0: (mt === "steel" ? 1300 : 700) * vary(0.06), decay: 0.25, gain: 0.012, n: 3 });
  }
  // A jump's take-off: the soles pushing off (a scuff and a thump, heavier
  // with a load), the cloth swept, the armour jolted.
  function jump(v, d) {
    const load = Math.min(1, (d.load || 0) / 40), k = Math.min(1, (d.speed || 3) / 5);
    if (d.creature === "skeleton") return clatter(v, { n: 3, dur: 0.06, level: 0.025 });
    noise(v, { dur: 0.05 * vary(0.2), freq: 1100 * vary(0.15), q: 1, gain: (0.04 + 0.03 * k) * vary(0.2), attack: 0.002 });
    tone(v, { dur: 0.08, freq: (120 - 30 * load) * vary(0.1), to: 60, gain: (0.04 + 0.05 * load) * vary(0.2) });
    noise(v, { delay: 0.02, dur: 0.14, freq: [[0, 600], [0.14, 1200]], q: 0.8, gain: 0.02 * vary(0.2), attack: 0.04 });
    if (d.armour === "plate" || d.creature === "automaton") ring(v, { delay: 0.01, f0: 600 * vary(0.1), decay: 0.12, gain: 0.012, n: 3 });
    else if (d.armour === "mail") clicks(v, { delay: 0.01, n: 6, gap: 0.01, spread: 0.9, freq: 3800, gain: 0.015 });
  }
  // Crouching: the knees folding, the cloth gathering, the armour shifting
  // (plate a small clank, mail a jingle); rising, the same unfolding.
  function crouch(v, d) {
    if (d.creature === "skeleton") return clicks(v, { n: 3, gap: 0.04, spread: 0.6, freq: 1800, gain: 0.015 });
    const dur = 0.16 * vary(0.15);
    noise(v, { dur, type: "bandpass", freq: [[0, d.up ? 500 : 900], [dur, d.up ? 900 : 500]], q: 0.9, gain: 0.02 * vary(0.2), attack: dur * 0.4 });
    if (d.armour === "plate" || d.creature === "automaton") ring(v, { delay: dur * 0.7, f0: 700 * vary(0.1), decay: 0.08, gain: 0.006, n: 2 });
    else if (d.armour === "mail") clicks(v, { delay: dur * 0.5, n: 4, gap: 0.012, spread: 0.9, freq: 3800, gain: 0.01 });
  }
  // A body retching: a heave in the throat (a choked, rough "uh" from the
  // chest, the undead's a gurgle), and what comes up splattering on the
  // floor below. A skeleton or an automaton does not retch.
  function retch(v, d) {
    if (d.creature === "skeleton" || d.creature === "automaton") return;
    const throat = throatOf(d), dur = 0.45 * vary(0.12);
    vocal(v, { throat, dur, contour: [[0, 0.9], [0.4, 1.15], [1, 0.8]], vowel: VOWELS.uh, to: VOWELS.ah, breathy: 0.6, gain: 0.025 * vary(0.15), attack: 0.04, choke: true, rough: 0.8 });
    gurgle(v, { delay: 0.05, dur: dur * 0.8, level: 0.02 });
    if (!d.spill) return;
    const at = dur * 0.7;
    noise(v, { delay: at, dur: 0.2, type: "lowpass", freq: [[0, 1300], [0.2, 400]], q: 1.2, gain: 0.05 * vary(0.2), attack: 0.004 });
    for (let i = 0; i < 6; i++) noise(v, { delay: at + 0.03 + Math.random() * 0.2, dur: 0.02 + 0.02 * Math.random(), type: "lowpass", freq: 600 + 600 * Math.random(), q: 2, gain: 0.025 * vary(0.3), attack: 0.002 });
  }
  const KINDS = { step, swing, blow, clash, fall, drop, swap, breath, voice: utter, drip, withdraw, rustle, scrape, heartbeat, shot,
    bow, throw: throwing, whiz, missile, reload, pull,
    impact, shed, shove, chain, damage, anvil,
    land, crush, crack, move,
    splash, slip, fire: fireKind, mech: mechKind, break: breaking, rubble,
    bell: bellKind, terminal: terminalKind, gear: gearKind, wrench, jump, crouch, retch };

  // ---- (the sound pass, slice 1) held recipes, the beds, the interface ----
  // A held recipe is a function per kind, as the one-shots are: (v, d)
  // builds its sound into voice `v` (its sources looping, its levels on
  // gains it keeps) and returns { update(d) (new facts: glide to them),
  // stop() (end as it ends; the seconds until it is silent) }.
  // A noise buffer `sec` long, made once per length: a held sound's own,
  // long and of lengths that never line up, so no repeat is heard.
  function longNoise(sec) {
    let b = st.long.get(sec);
    if (b) return b;
    const ctx = st.ctx, len = Math.floor(ctx.sampleRate * sec);
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = b.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    st.long.set(sec, b);
    return b;
  }
  // A looping source of a `sec` long noise, from a random point in it.
  function loop(v, sec) {
    const src = st.ctx.createBufferSource();
    src.buffer = longNoise(sec);
    src.loop = true;
    src.start(v.at, Math.random() * sec * 0.9);
    v.nodes.push(src);
    return src;
  }
  // A held layer: `src` through a filter into its own gain (silent at
  // first), into the voice.
  function layer(v, src, { type, freq, q }) {
    const ctx = st.ctx, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = 0.0001;
    src.connect(f);
    f.connect(g);
    g.connect(v.input);
    v.nodes.push(f, g);
    return { f, g };
  }
  // Glides param `p` to `val` with time constant `tc` (s), from where it is.
  function glide(p, val, tc) {
    const now = st.ctx.currentTime;
    if (p.cancelScheduledValues) p.cancelScheduledValues(now);
    p.setTargetAtTime(Math.max(0.0001, val), now, tc);
  }

  // A place's bed (sound only, under everything, never echoed or placed):
  // wind over the field, in gusts that come at no fixed time (a body of
  // air, a low rumble under it, a thin whistle in the strong ones); the
  // ring's room tone (a low steady air with a faint hum in it, and a
  // little of the wind over its walls); an enclosed room's the same,
  // quieter. `d.place` ring | room | field; a new place glides over.
  // (BEDS: each layer's share by place; BED_LEVEL: each layer's level, the
  // figures to tune by ear.)
  const BEDS = { field: { wind: 1, tone: 0, open: 1 }, ring: { wind: 0.3, tone: 1, open: 0.6 }, room: { wind: 0.12, tone: 0.7, open: 0.4 } };
  const BED_LEVEL = { wind: 0.09, rumble: 0.12, whistle: 0.012, tone: 0.1, hum: 0.02 };
  function bed(v, d) {
    const a = loop(v, 7.7), b = loop(v, 11.3);
    const wind = layer(v, a, { type: "bandpass", freq: 500, q: 0.8 }), rumble = layer(v, b, { type: "lowpass", freq: 140, q: 0.7 });
    const whistle = layer(v, b, { type: "bandpass", freq: 1500, q: 14 }), tone = layer(v, a, { type: "lowpass", freq: 180, q: 0.8 });
    const hum = layer(v, b, { type: "bandpass", freq: 420, q: 1.5 });
    let mix = BEDS[d.place] || BEDS.field, gust = 0.4, timer = null, stopped = false;
    function apply(tc) {
      glide(wind.g.gain, BED_LEVEL.wind * mix.wind * (0.3 + 0.7 * gust), tc);
      glide(wind.f.frequency, (260 + 520 * gust) * (0.6 + 0.4 * mix.open), tc);
      glide(rumble.g.gain, BED_LEVEL.rumble * mix.wind * (0.4 + 0.6 * gust), tc);
      glide(whistle.g.gain, BED_LEVEL.whistle * mix.wind * mix.open * gust * gust, tc);
      glide(whistle.f.frequency, 1100 + 900 * gust, tc);
      glide(tone.g.gain, BED_LEVEL.tone * mix.tone * vary(0.1), tc);
      glide(hum.g.gain, BED_LEVEL.hum * mix.tone, tc);
    }
    // the next gust (mostly mild, now and then a strong one), at no fixed time
    function gusts() {
      if (stopped) return;
      gust = Math.random() < 0.15 ? 0.75 + 0.25 * Math.random() : 0.15 + 0.5 * Math.random();
      apply(0.5 + 1.5 * Math.random());
      timer = setTimeout(gusts, (0.8 + 2.7 * Math.random()) * 1000);
    }
    apply(1.5); // (it comes up slowly)
    timer = setTimeout(gusts, 1500);
    return {
      update(nd) {
        const m = nd && BEDS[nd.place];
        if (m && m !== mix) {
          mix = m;
          apply(1.2);
        }
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        for (const l of [wind, rumble, whistle, tone, hum]) glide(l.g.gain, 0, 0.3);
        const end = st.ctx.currentTime + 1.5;
        a.stop(end);
        b.stop(end);
        return 1.5;
      },
    };
  }
  // (weather, slice 2) The rain, a bed (never placed or echoed) that
  // follows the open sky: `d.strength` (0..1), `d.open` (0..1: how much of
  // the sky over and round the listener is open: out in it, the hiss of
  // drops on everything and their patter on the ground near; under a roof
  // or in a room, dulled and lower), `d.roof` (0..1: a roof right overhead:
  // the drum of drops on it, low taps at no fixed time), `d.water` (0..1:
  // puddles near: a brighter plip among the patter). (RAIN_LEVEL: each
  // layer's level, to tune by ear.)
  const RAIN_LEVEL = { hiss: 0.075, patter: 0.06, dull: 0.07, drum: 0.05, plip: 0.016 };
  function rainBed(v, d) {
    const a = loop(v, 9.1), b = loop(v, 6.7);
    const hiss = layer(v, a, { type: "bandpass", freq: 4200, q: 0.45 }), patter = layer(v, b, { type: "bandpass", freq: 1100, q: 0.8 });
    const dull = layer(v, a, { type: "lowpass", freq: 650, q: 0.6 }), drum = layer(v, b, { type: "lowpass", freq: 220, q: 0.9 });
    let f = d, stopped = false, timer = null;
    function apply(tc) {
      const k = Math.max(0, Math.min(1, f.strength || 0)), open = Math.max(0, Math.min(1, f.open ?? 1)), roof = Math.max(0, Math.min(1, f.roof || 0));
      const loud = Math.sqrt(k);
      glide(hiss.g.gain, RAIN_LEVEL.hiss * loud * open, tc);
      glide(patter.g.gain, RAIN_LEVEL.patter * loud * (0.3 + 0.7 * open), tc);
      glide(patter.f.frequency, 800 + 700 * k, tc);
      glide(dull.g.gain, RAIN_LEVEL.dull * loud * (1 - open) * (0.5 + 0.5 * k), tc);
      glide(drum.g.gain, RAIN_LEVEL.drum * loud * roof, tc);
    }
    // the taps: on a roof overhead low knocks; out in the open, near
    // puddles, small bright plips; quicker the harder it rains
    function taps() {
      if (stopped) return;
      const k = Math.max(0, Math.min(1, f.strength || 0)), roof = Math.max(0, Math.min(1, f.roof || 0)), water = Math.max(0, Math.min(1, f.water || 0));
      if (k > 0.02) {
        const at = Math.max(0, st.ctx.currentTime - v.at + 0.005);
        if (roof > 0.1) clicks(v, { delay: at, n: 1 + Math.round(3 * k * Math.random()), gap: 0.03, spread: 0.9, freq: 260 + 160 * Math.random(), gain: RAIN_LEVEL.drum * roof * (0.6 + 0.6 * k), dur: 0.018 });
        if (water > 0.05) clicks(v, { delay: at + 0.02, n: 1, gap: 0.01, freq: 2200 + 1600 * Math.random(), gain: RAIN_LEVEL.plip * water * k, dur: 0.008 });
      }
      timer = setTimeout(taps, (k > 0.02 ? 60 + 260 * (1 - k) : 400) * (0.5 + Math.random()));
    }
    apply(2.5); // (it comes up slowly)
    timer = setTimeout(taps, 300);
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        apply(0.8);
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        for (const l of [hiss, patter, dull, drum]) glide(l.g.gain, 0, 0.6);
        const end = st.ctx.currentTime + 2.5;
        a.stop(end);
        b.stop(end);
        return 2.5;
      },
    };
  }
  // (weather, slice 3) The snowfall, a bed as the rain's: no patter, a
  // hush (a faint, low, airy breath that the open sky round the listener
  // lets in: `d.strength`, `d.open`, 0..1). (SNOW_LEVEL, to tune by ear.)
  const SNOW_LEVEL = { hush: 0.03, air: 0.012 };
  function snowBed(v, d) {
    const a = loop(v, 8.3);
    const hush = layer(v, a, { type: "lowpass", freq: 380, q: 0.5 }), air = layer(v, a, { type: "bandpass", freq: 2400, q: 0.35 });
    let f = d;
    function apply(tc) {
      const k = Math.max(0, Math.min(1, f.strength || 0)), open = Math.max(0, Math.min(1, f.open ?? 1)), loud = Math.sqrt(k);
      glide(hush.g.gain, SNOW_LEVEL.hush * loud * (0.4 + 0.6 * open), tc);
      glide(air.g.gain, SNOW_LEVEL.air * loud * open, tc);
    }
    apply(3);
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        apply(1.2);
      },
      stop() {
        for (const l of [hush, air]) glide(l.g.gain, 0, 0.8);
        a.stop(st.ctx.currentTime + 3);
        return 3;
      },
    };
  }
  // (weather, slice 5) The fog, a bed as the snow's: a still, close hush
  // (very low, dull: the place gone quiet round the listener) and drips
  // at no fixed time (the damp gathering on eaves, walls and racks:
  // a soft tick and a deeper plop, nearer under a roof's edge), by the
  // fog's strength (`d.strength`, 0..1) and the open sky (`d.open`: in
  // the open fewer drips, out of the room's hearing). It hides, it does
  // not deaden: what is heard carries as before (the design's guess).
  // (FOG_LEVEL, to tune by ear.)
  const FOG_LEVEL = { hush: 0.022, drip: 0.02 };
  function fogBed(v, d) {
    const a = loop(v, 7.9);
    const hush = layer(v, a, { type: "lowpass", freq: 240, q: 0.4 });
    let f = d, stopped = false, timer = null;
    function apply(tc) {
      const k = Math.max(0, Math.min(1, f.strength || 0));
      glide(hush.g.gain, FOG_LEVEL.hush * Math.sqrt(k), tc);
    }
    function drips() {
      if (stopped) return;
      const k = Math.max(0, Math.min(1, f.strength || 0)), open = Math.max(0, Math.min(1, f.open ?? 1));
      if (k > 0.1) {
        const at = Math.max(0, st.ctx.currentTime - v.at + 0.005), g = FOG_LEVEL.drip * Math.sqrt(k) * (1.2 - 0.5 * open);
        if (Math.random() < 0.7) clicks(v, { delay: at, n: 1, gap: 0.01, freq: 1700 + 1500 * Math.random(), gain: g, dur: 0.01 });
        else clicks(v, { delay: at, n: 1, gap: 0.01, freq: 520 + 300 * Math.random(), gain: g * 1.3, dur: 0.03 });
      }
      timer = setTimeout(drips, (k > 0.1 ? 700 + 2600 * (1 - k) * (0.6 + 0.4 * open) : 1500) * (0.4 + 1.2 * Math.random()));
    }
    apply(4); // (it comes up slowly)
    timer = setTimeout(drips, 1200);
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        apply(1.5);
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(hush.g.gain, 0, 1);
        a.stop(st.ctx.currentTime + 3);
        return 3;
      },
    };
  }
  // (weather, slice 4) The wind, a bed (never placed or echoed) that
  // follows the gusts as the play feels them (Gale's): `d.speed` (0..1: the
  // wind at the ear over a full one: its roar and the rumble under it rise
  // and brighten with it), `d.edge` (0..1: walls and gaps near, upwind: a
  // whistle that sings in the strong gusts), `d.open` (0..1: under a roof
  // or in a room, dulled), `d.rustle` (0..1: leaves and straw on the move
  // near: a dry skitter). Quieter in shelter by `speed` itself (the ear's
  // own wind). (GALE_LEVEL: each layer's level, to tune by ear.)
  const GALE_LEVEL = { roar: 0.11, rumble: 0.1, whistle: 0.018, rustle: 0.02 };
  function galeBed(v, d) {
    const a = loop(v, 9.1), b = loop(v, 6.7);
    const roar = layer(v, a, { type: "bandpass", freq: 420, q: 0.7 }), rumble = layer(v, b, { type: "lowpass", freq: 120, q: 0.7 });
    const whistle = layer(v, b, { type: "bandpass", freq: 1700, q: 16 }), rustle = layer(v, a, { type: "highpass", freq: 3200, q: 0.6 });
    let f = d;
    function apply(tc) {
      const k = Math.max(0, Math.min(1.6, f.speed || 0)), open = Math.max(0, Math.min(1, f.open ?? 1)), edge = Math.max(0, Math.min(1, f.edge || 0));
      const dull = 0.35 + 0.65 * open;
      glide(roar.g.gain, GALE_LEVEL.roar * Math.min(1.3, k) * dull, tc);
      glide(roar.f.frequency, (220 + 650 * Math.min(1.4, k)) * (0.55 + 0.45 * open), tc);
      glide(rumble.g.gain, GALE_LEVEL.rumble * Math.min(1.3, k * 1.1), tc);
      glide(whistle.g.gain, GALE_LEVEL.whistle * edge * Math.max(0, k - 0.35) * Math.max(0, k - 0.35) * 3 * dull, tc);
      glide(whistle.f.frequency, 1200 + 1100 * Math.min(1.4, k), tc);
      glide(rustle.g.gain, GALE_LEVEL.rustle * Math.max(0, Math.min(1, f.rustle || 0)) * Math.min(1, k * 1.5), tc);
    }
    apply(2);
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        apply(0.35);
      },
      stop() {
        for (const l of [roar, rumble, whistle, rustle]) glide(l.g.gain, 0, 0.8);
        const end = st.ctx.currentTime + 3;
        a.stop(end);
        b.stop(end);
        return 3;
      },
    };
  }
  // (slice 3, held) A flail carried or spun, placed on its head: the
  // chain's links rattling as they move about the hand (more and quicker
  // the faster they move); spun, its head's whirr, a swell of air each turn
  // (at its turning rate: the head's speed over its circle), lower for a
  // heavier head, rising and louder with its speed.
  const FLAIL_LEVEL = 0.07, FLAIL_RADIUS = 0.8;
  function flailHeld(v, d) {
    let f = d, stopped = false, rattleT = null, whirrT = null;
    const w = heft(d.weight, 1500);
    function rattle() {
      if (stopped) return;
      const k = Math.min(1, (f.links || 0) / 3), at = Math.max(0, st.ctx.currentTime - v.at + 0.005);
      if (k > 0.05) clicks(v, { delay: at, n: 1 + Math.round(2 * k * Math.random()), gap: 0.01, spread: 0.6, freq: 3600 * (1.1 - 0.2 * w), gain: (0.006 + 0.02 * k) * vary(0.3) });
      rattleT = setTimeout(rattle, (k > 0.05 ? 140 - 100 * k : 120) * (0.6 + 0.8 * Math.random()));
    }
    function whirr() {
      if (stopped) return;
      const sp = f.speed || 0, turn = Math.max(1.2, Math.min(9, sp / (2 * Math.PI * FLAIL_RADIUS))), period = 1 / turn;
      if (f.spin && sp > 1) {
        const at = Math.max(0, st.ctx.currentTime - v.at + 0.005), lo = (300 - 100 * w) * (0.8 + 0.06 * sp) * vary(0.08), dur = period * 0.8;
        noise(v, { delay: at, dur, freq: [[0, lo], [dur * 0.5, lo * 1.8], [dur, lo]], q: 1.3, gain: FLAIL_LEVEL * Math.min(1, Math.pow(sp / 10, 2)) * (0.8 + 0.4 * w) * vary(0.15), attack: dur * 0.45 });
      }
      whirrT = setTimeout(whirr, period * 1000);
    }
    rattle();
    whirr();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(rattleT);
        clearTimeout(whirrT);
        return 0.3;
      },
    };
  }
  // (slice 3, held) An edge drawn along the whetstone: stroke after stroke,
  // each a gritty rasp sweeping along the edge's length (up one way, down
  // the other), a faint ring of the steel at its end; the strokes lighter
  // and brighter as it comes keen (`share`).
  const HONE_LEVEL = 0.04;
  function honeHeld(v, d) {
    let f = d, stopped = false, timer = null, up = true;
    function stroke() {
      if (stopped) return;
      const at = Math.max(0, st.ctx.currentTime - v.at + 0.005), L = Math.max(0.15, Math.min(1.5, (f.length || 700) / 1000));
      const dur = (0.25 + 0.2 * L) * vary(0.12), s = f.share || 0, a = (2200 + 900 * s) * vary(0.08), b = a * (up ? 1.35 : 0.75);
      const metal = asItem(f.material) === "steel" || asItem(f.material) === "iron";
      noise(v, { delay: at, dur, freq: [[0, a], [dur, b]], q: 2.6, gain: HONE_LEVEL * (1 - 0.3 * s) * vary(0.15), attack: dur * 0.3 });
      noise(v, { delay: at, dur, type: "highpass", freq: 5000, q: 0.6, gain: HONE_LEVEL * 0.3 * vary(0.2), attack: dur * 0.3 });
      if (metal) ring(v, { delay: at + dur * 0.9, f0: (2400 + 600 * s) * vary(0.05), decay: 0.12, gain: 0.004 + 0.004 * s, n: 3 });
      up = !up;
      timer = setTimeout(stroke, (dur + 0.07 + 0.06 * Math.random()) * 1000);
    }
    stroke();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        return 0.3;
      },
    };
  }
  // (the sound pass, slice 4, held) A skeleton's or an automaton's frame
  // while it lives. A skeleton: its bones rattling as it moves, a little
  // clatter every stride or so, quicker and louder the faster it goes; a
  // stray click now and then standing still. An automaton: the ticking of
  // its works (tick, tock) and a faint whir that rises with its speed; as
  // its oil runs low (`jam`) its joints grind (a held rasp, and grinding
  // bursts that come more often and louder), its ticks drag and stumble.
  const FRAME_LEVEL = { rattle: 0.035, tick: 0.022, whir: 0.012, grind: 0.05 };
  function frameHeld(v, d) {
    let f = d, stopped = false, timer = null, tock = false;
    const metal = d.creature === "automaton";
    const whir = metal ? layer(v, loop(v, 3.3), { type: "bandpass", freq: 1600, q: 4 }) : null;
    const rasp = metal ? layer(v, loop(v, 4.1), { type: "bandpass", freq: 520, q: 1.6 }) : null;
    function set() {
      if (!metal) return;
      const sp = Math.min(1, (f.speed || 0) / 4), jam = f.jam || 0;
      glide(whir.g.gain, FRAME_LEVEL.whir * (0.3 + 0.7 * sp) * (1 - 0.5 * jam), 0.1);
      glide(whir.f.frequency, (1300 + 700 * sp) * (1 - 0.3 * jam), 0.1);
      glide(rasp.g.gain, FRAME_LEVEL.grind * jam * jam * (0.4 + 0.6 * sp), 0.15);
    }
    function beat() {
      if (stopped) return;
      const at = Math.max(0, st.ctx.currentTime - v.at + 0.005), sp = Math.min(1, (f.speed || 0) / 4), jam = f.jam || 0;
      let next;
      if (metal) {
        clicks(v, { delay: at, n: 1, gap: 0, freq: tock ? 2500 : 3300, gain: FRAME_LEVEL.tick * (1 - 0.3 * jam) });
        tock = !tock;
        if (jam > 0.15 && Math.random() < jam * (0.25 + 0.5 * sp)) {
          const g = (0.15 + 0.35 * Math.random()) * (0.4 + 0.6 * jam);
          noise(v, { delay: at, dur: g, freq: [[0, 700 * vary(0.2)], [g, 380]], q: 2.2, gain: FRAME_LEVEL.grind * jam * vary(0.2), attack: g * 0.2 });
          clicks(v, { delay: at, n: 3 + Math.round(4 * jam), gap: g / 6, spread: 0.7, freq: 1400, gain: FRAME_LEVEL.tick * jam });
        }
        next = 0.25 * (1 + 1.2 * jam) * (1 + (Math.random() * 2 - 1) * 0.25 * jam);
      } else if (sp > 0.05) {
        clatter(v, { delay: at, n: 2 + Math.round(3 * sp * Math.random()), dur: 0.06, level: FRAME_LEVEL.rattle * (0.4 + 0.6 * sp) });
        next = (0.36 - 0.16 * sp) * vary(0.2);
      } else {
        if (Math.random() < 0.3) clicks(v, { delay: at, n: 1 + Math.round(Math.random()), gap: 0.03, freq: 2200, gain: FRAME_LEVEL.rattle * 0.3 });
        next = 0.8 + Math.random() * 1.6;
      }
      timer = setTimeout(beat, next * 1000);
    }
    set();
    beat();
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        set();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        if (whir) { glide(whir.g.gain, 0.0001, 0.08); glide(rasp.g.gain, 0.0001, 0.08); }
        return 0.4;
      },
    };
  }
  // (slice 4, held) A wound being bandaged: a strip torn off first, then
  // the cloth drawn round and pulled snug, turn after turn (a soft rasp
  // rising as it is drawn, a creak as it tightens), quicker as it nears
  // its end; done, a last tug.
  const WRAP_LEVEL = 0.035;
  function wrapHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const dur0 = 0.22 * vary(0.1);
    noise(v, { dur: dur0, type: "highpass", freq: [[0, 1800], [dur0, 3200]], q: 0.8, gain: WRAP_LEVEL * 0.9, attack: 0.01 });
    clicks(v, { n: 8, gap: dur0 / 8, spread: 0.4, freq: 2600, gain: WRAP_LEVEL * 0.4 });
    function turn() {
      if (stopped) return;
      const at = Math.max(0, st.ctx.currentTime - v.at + 0.005), s = f.share || 0, dur = (0.32 - 0.08 * s) * vary(0.15);
      noise(v, { delay: at, dur, freq: [[0, 900 * vary(0.1)], [dur, 1500]], q: 1.1, gain: WRAP_LEVEL * vary(0.2), attack: dur * 0.5 });
      if (Math.random() < 0.6) noise(v, { delay: at + dur * 0.85, dur: 0.05, type: "lowpass", freq: 600, q: 2, gain: WRAP_LEVEL * 0.6 * vary(0.2), attack: 0.01 });
      timer = setTimeout(turn, (dur + 0.12 + 0.1 * Math.random()) * 1000);
    }
    timer = setTimeout(turn, (dur0 + 0.1) * 1000);
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        const at = Math.max(0, st.ctx.currentTime - v.at + 0.005);
        if ((f.share || 0) > 0.9) noise(v, { delay: at, dur: 0.08, type: "lowpass", freq: 700, q: 2, gain: WRAP_LEVEL, attack: 0.005 });
        return 0.3;
      },
    };
  }
  // ---- (the sound pass, slice 5, held) the place ----
  // The seconds from voice `v`'s start to now (a held recipe's next part).
  const heldAt = (v) => Math.max(0, st.ctx.currentTime - v.at + 0.005);
  // A body in water. Wading: the water washing about its legs as it
  // moves (by its speed and the depth), a slosh now and then; its steps'
  // splashes are the steps'. Swimming: stroke after stroke (an arm going
  // in, the pull, a little wash of drops), quicker the faster it swims.
  // Under: a low wash and now and then a few bubbles. Drowning: bubbles
  // bursting out, more and bigger, and a choked heave (not a skeleton's or
  // an automaton's).
  const SWIM_LEVEL = { wade: 0.05, stroke: 0.07, bubble: 0.03, under: 0.04 };
  function swimHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const wash = layer(v, loop(v, 5.3), { type: "bandpass", freq: 650, q: 0.9 });
    const low = layer(v, loop(v, 6.7), { type: "lowpass", freq: 260, q: 0.7 });
    function set() {
      const sp = Math.min(1, (f.speed || 0) / 3), deep = Math.min(1, (f.depth || 0) / 1.3), m = f.mode;
      glide(wash.g.gain, m === "wade" ? SWIM_LEVEL.wade * sp * (0.3 + 0.7 * deep) : m === "swim" ? SWIM_LEVEL.wade * (0.25 + 0.5 * sp) : 0, 0.12);
      glide(wash.f.frequency, 500 + 500 * sp, 0.12);
      glide(low.g.gain, m === "under" || m === "drown" ? SWIM_LEVEL.under : m === "swim" ? SWIM_LEVEL.under * 0.5 : SWIM_LEVEL.under * 0.4 * sp * deep, 0.2);
    }
    function beat() {
      if (stopped) return;
      const at = heldAt(v), sp = Math.min(1, (f.speed || 0) / 3);
      let next = 0.4;
      if (f.mode === "swim") {
        const k = 0.4 + 0.6 * sp;
        noise(v, { delay: at, dur: 0.12, freq: [[0, 1700 * vary(0.1)], [0.12, 800]], q: 0.9, gain: SWIM_LEVEL.stroke * k * vary(0.2), attack: 0.006 });
        noise(v, { delay: at + 0.1, dur: 0.3, type: "lowpass", freq: [[0, 700], [0.3, 300]], q: 1, gain: SWIM_LEVEL.stroke * 0.6 * k * vary(0.2), attack: 0.08 });
        clicks(v, { delay: at + 0.05, n: 3 + Math.round(3 * k), gap: 0.03, spread: 0.8, freq: 2600, gain: 0.01 * k });
        next = (1.1 - 0.45 * sp) * vary(0.12);
      } else if (f.mode === "under" || f.mode === "drown") {
        const drown = f.mode === "drown";
        if (drown || Math.random() < 0.5) gurgle(v, { delay: at, dur: drown ? 0.3 + 0.4 * Math.random() : 0.1 + 0.15 * Math.random(), level: SWIM_LEVEL.bubble * (drown ? 1.6 : 0.6), bright: !drown });
        if (drown && Math.random() < 0.35 && f.creature !== "skeleton" && f.creature !== "automaton") noise(v, { delay: at + 0.1, dur: 0.18, type: "lowpass", freq: [[0, 420], [0.18, 250]], q: 3, gain: 0.04, attack: 0.02 });
        next = drown ? 0.35 + 0.5 * Math.random() : 0.9 + 1.5 * Math.random();
      } else if (sp > 0.15 && Math.random() < 0.5) {
        noise(v, { delay: at, dur: 0.15, freq: [[0, 1200 * vary(0.15)], [0.15, 600]], q: 1, gain: SWIM_LEVEL.wade * 0.6 * sp * vary(0.2), attack: 0.03 });
        next = 0.25 + 0.3 * Math.random();
      }
      timer = setTimeout(beat, next * 1000);
    }
    set();
    beat();
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        set();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(wash.g.gain, 0.0001, 0.15);
        glide(low.g.gain, 0.0001, 0.15);
        return 0.5;
      },
    };
  }
  // Feet skidding on ice: a thin hiss of the soles gliding, by the speed,
  // and the soles scraping for a hold as the feet fight it (`scrabble`).
  const SKID_LEVEL = 0.05;
  function skidHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const hiss = layer(v, loop(v, 4.7), { type: "bandpass", freq: 3200, q: 1.2 });
    function set() {
      const sp = Math.min(1, (f.speed || 0) / 6);
      glide(hiss.g.gain, SKID_LEVEL * 0.4 * sp * sp, 0.08);
      glide(hiss.f.frequency, 2400 + 1600 * sp, 0.1);
    }
    function scrape() {
      if (stopped) return;
      const s = f.scrabble || 0;
      if (s > 0.1) noise(v, { delay: heldAt(v), dur: 0.05 + 0.08 * Math.random(), freq: [[0, 2200 * vary(0.2)], [0.1, 1500]], q: 2, gain: SKID_LEVEL * s * vary(0.3), attack: 0.005 });
      timer = setTimeout(scrape, (s > 0.1 ? 0.18 - 0.1 * s : 0.15) * vary(0.3) * 1000);
    }
    set();
    scrape();
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        set();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(hiss.g.gain, 0.0001, 0.08);
        return 0.3;
      },
    };
  }
  // A fire burning, by its size: a roar under it (a big fire's, gusting;
  // an oiled one higher and louder), the flames' flutter, crackles coming
  // quicker the bigger it is (a candle's a faint flutter, a crackle now and
  // then). A body aflame: by how much of it burns, with the sizzle of what
  // it wears and is.
  const BLAZE_LEVEL = { roar: 0.06, crackle: 0.03, flutter: 0.02, sizzle: 0.012 };
  function blazeHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const roar = layer(v, loop(v, 6.1), { type: "lowpass", freq: 400, q: 0.7 });
    const flut = layer(v, loop(v, 3.7), { type: "bandpass", freq: 900, q: 0.8 });
    const sizzle = layer(v, loop(v, 4.3), { type: "highpass", freq: 4500, q: 0.7 });
    const sizeOf = () => Math.min(1, Math.sqrt(Math.max(0.0005, f.body ? 0.12 * Math.max(1, f.parts || 1) : f.size || 0.3) / 2));
    function set(tc) {
      const s = sizeOf(), oil = Math.min(1, (f.oil || 0) / 400);
      glide(roar.g.gain, BLAZE_LEVEL.roar * (s * s + 0.6 * oil) * (0.7 + 0.6 * Math.random()), tc);
      glide(roar.f.frequency, 250 + 500 * s + 400 * oil, tc);
      glide(flut.g.gain, BLAZE_LEVEL.flutter * (0.2 + 0.8 * s) * (0.5 + Math.random()), tc);
      glide(sizzle.g.gain, f.body ? BLAZE_LEVEL.sizzle * (0.5 + Math.random()) : BLAZE_LEVEL.sizzle * 0.15 * s, tc);
    }
    function tick() {
      if (stopped) return;
      const s = sizeOf();
      if (Math.random() < 0.15 + s) crackles(v, { delay: heldAt(v), n: 1 + Math.round(Math.random() * 2 * s), dur: 0.08, level: BLAZE_LEVEL.crackle * (0.3 + 0.7 * s) });
      set(0.15);
      timer = setTimeout(tick, (0.25 - 0.18 * s) * (0.3 + 1.4 * Math.random()) * 1000);
    }
    set(0.4);
    tick();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        for (const l of [roar, flut, sizzle]) glide(l.g.gain, 0.0001, 0.2);
        return 0.6;
      },
    };
  }
  // A small flame: a torch's (carried or set down) a soft flutter that
  // tears and roars as it is swung, a crackle now and then; a blade held
  // in a fire, a flame wrapping it and crackling quicker; a hot blade, its
  // steel ticking and a faint sizzle.
  function flameHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const flut = layer(v, loop(v, 3.1), { type: "bandpass", freq: 300, q: 0.9 });
    const sizzle = layer(v, loop(v, 2.9), { type: "highpass", freq: 5000, q: 0.7 });
    function set() {
      const sp = Math.min(1, (f.speed || 0) / 6), m = f.mode;
      glide(flut.g.gain, m === "hot" ? 0.0001 : (m === "kindle" ? 0.05 : 0.018) * (0.5 + 1.5 * sp * sp), 0.06);
      glide(flut.f.frequency, 250 + 700 * sp + (m === "kindle" ? 300 : 0), 0.06);
      glide(sizzle.g.gain, m === "hot" ? 0.004 : m === "kindle" ? 0.006 : 0.001, 0.2);
    }
    function tick() {
      if (stopped) return;
      const at = heldAt(v);
      if (f.mode === "hot") {
        if (Math.random() < 0.5) clicks(v, { delay: at, n: 1, gap: 0, freq: 5200, gain: 0.006 });
      } else crackles(v, { delay: at, n: 1, dur: 0.05, level: f.mode === "kindle" ? 0.025 : 0.01 });
      timer = setTimeout(tick, (f.mode === "kindle" ? 0.12 : 0.35) * (0.4 + 1.2 * Math.random()) * 1000);
    }
    set();
    tick();
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        set();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(flut.g.gain, 0.0001, 0.1);
        glide(sizzle.g.gain, 0.0001, 0.1);
        return 0.3;
      },
    };
  }
  // A mechanism moving, by its kind, its matter, its mass and its speed.
  // A turn: the mill's wheel a paddle slapping into the race at each
  // paddle's turn and its axle groaning; a gear or a windlass its teeth or
  // its pawl knocking (wood a tock, iron a clank), quicker with its speed.
  // A slide: its matter grinding in its slot (iron high and scraping, its
  // chains running; timber a rumble and its rope groaning; stone a low
  // grind), louder with its mass; let fall, the air rushing past it. A
  // hinge: a creak (a stick-slip run of pulses) by its speed. A swing:
  // the air past it, and at each end of its swing, as it turns back, its
  // rope's creak or its chain's clink (an iron cage shivering).
  const WORKS_LEVEL = { grind: 0.05, creak: 0.04, knock: 0.05, water: 0.05, air: 0.04 };
  function worksHeld(v, d) {
    let f = d, stopped = false, timer = null, lastSign = 0;
    const fam = family(d.material) || "timber", metal = fam === "iron" || fam === "steel";
    const w = Math.min(1, Math.sqrt((d.mass || 100) / 2000));
    const grind = layer(v, loop(v, 5.9), { type: "bandpass", freq: metal ? 1100 : fam === "stone" ? 260 : 420, q: metal ? 3 : 1.4 });
    const air = layer(v, loop(v, 4.9), { type: "bandpass", freq: 500, q: 0.8 });
    const ctx = st.ctx, osc = ctx.createOscillator(), bp = ctx.createBiquadFilter(), cg = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 50;
    bp.type = "bandpass";
    bp.frequency.value = metal ? 1400 : 700 - 250 * w;
    bp.Q.value = 7;
    cg.gain.value = 0.0001;
    osc.connect(bp);
    bp.connect(cg);
    cg.connect(v.input);
    osc.start(v.at);
    v.nodes.push(osc, bp, cg);
    function set() {
      const sp = Math.abs(f.speed || 0);
      if (f.motion === "slide") {
        glide(grind.g.gain, WORKS_LEVEL.grind * (0.3 + 0.7 * w) * Math.min(1, sp / 0.6) * (f.fall ? 0.3 : 1), 0.08);
        glide(air.g.gain, f.fall ? WORKS_LEVEL.air * Math.min(1, sp / 6) : 0.0001, 0.05);
        glide(air.f.frequency, 300 + 150 * sp, 0.05);
      } else if (f.motion === "turn") glide(grind.g.gain, WORKS_LEVEL.grind * 0.4 * (0.3 + 0.7 * w) * Math.min(1, sp / 1.5), 0.2);
      else if (f.motion === "swing") glide(air.g.gain, WORKS_LEVEL.air * 0.5 * Math.min(1, (sp * sp) / 9), 0.08);
      const creaks = f.motion === "hinge" || (f.motion === "turn" && !metal);
      glide(cg.gain, creaks ? WORKS_LEVEL.creak * (f.motion === "hinge" ? Math.min(1, sp / 0.8) : 0.35 * Math.min(1, sp / 1.5)) * (0.6 + 0.4 * w) : 0.0001, 0.06);
      glide(osc.frequency, 30 + 90 * Math.min(1, sp / 1.5) * (0.8 + 0.4 * Math.random()), 0.1);
    }
    function beat() {
      if (stopped) return;
      const at = heldAt(v), sp = Math.abs(f.speed || 0);
      let next = 0.1;
      if (f.motion === "turn") {
        if (f.water) {
          noise(v, { delay: at, dur: 0.15, freq: [[0, 1500 * vary(0.15)], [0.15, 600]], q: 0.9, gain: WORKS_LEVEL.water * vary(0.25), attack: 0.004 });
          noise(v, { delay: at + 0.05, dur: 0.35, type: "lowpass", freq: [[0, 700], [0.35, 300]], q: 1, gain: WORKS_LEVEL.water * 0.5 * vary(0.25), attack: 0.06 });
          next = Math.min(2, Math.max(0.2, (2 * Math.PI * (f.size || 1)) / 8 / Math.max(0.2, sp))) * vary(0.1);
        } else if (sp > 0.05) {
          if (metal) ring(v, { delay: at, f0: 900 * vary(0.1), decay: 0.06, gain: WORKS_LEVEL.knock * 0.4, n: 2 });
          else tone(v, { delay: at, dur: 0.03, type: "triangle", freq: (380 - 150 * w) * vary(0.1), to: 200, gain: WORKS_LEVEL.knock * 0.6 * vary(0.2), attack: 0.001 });
          next = Math.max(0.04, 0.12 / Math.max(0.1, sp));
        } else next = 0.2;
      } else if (f.motion === "slide") {
        if (metal && sp > 0.05 && !f.fall) clicks(v, { delay: at, n: 1 + Math.round(2 * Math.random()), gap: 0.02, freq: 2400 - 800 * w, gain: 0.012 + 0.012 * Math.min(1, sp) });
        else if (!metal && sp > 0.05 && Math.random() < 0.15) creak(v, { delay: at, dur: 0.25, rate: 40, to: 60, f: 500, q: 5, level: 0.015 });
        next = 0.06 + 0.1 * Math.random();
      } else if (f.motion === "swing") {
        const sign = Math.sign(f.speed || 0);
        if (sign !== 0 && lastSign !== 0 && sign !== lastSign) {
          if (f.hung === "chain") clicks(v, { delay: at, n: 3 + Math.round(3 * w), gap: 0.02, spread: 0.7, freq: 2000, gain: 0.02 });
          else creak(v, { delay: at, dur: 0.3 + 0.2 * w, rate: 35, to: 55, f: 650 - 200 * w, q: 6, level: 0.03 });
          if (metal) ring(v, { delay: at + 0.01, f0: 700 * vary(0.1), decay: 0.2, gain: 0.006, n: 3 });
        }
        if (sign !== 0) lastSign = sign;
        next = 0.05;
      }
      set();
      timer = setTimeout(beat, next * 1000);
    }
    set();
    beat();
    return {
      update(nd) {
        if (nd) f = nd;
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(grind.g.gain, 0.0001, 0.08);
        glide(air.g.gain, 0.0001, 0.08);
        glide(cg.gain, 0.0001, 0.08);
        osc.stop(st.ctx.currentTime + 0.5);
        return 0.4;
      },
    };
  }
  // A large piece of the place falling: the air rushing past it, rising
  // with its speed and fuller for its mass, grit and pebbles shed as it goes.
  function rushHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const w = Math.min(1, Math.sqrt((d.mass || 100) / 3000));
    const air = layer(v, loop(v, 5.1), { type: "bandpass", freq: 400, q: 0.7 });
    function set() {
      const sp = Math.min(1, (f.speed || 0) / 9);
      glide(air.g.gain, 0.05 * (0.4 + 0.6 * w) * (0.2 + 0.8 * sp), 0.05);
      glide(air.f.frequency, 250 + 700 * sp, 0.05);
    }
    function grit() {
      if (stopped) return;
      clicks(v, { delay: heldAt(v), n: 1 + Math.round(2 * Math.random()), gap: 0.02, freq: 2200, gain: 0.01 + 0.01 * w });
      timer = setTimeout(grit, 60 + 80 * Math.random());
    }
    set();
    grit();
    return {
      update(nd) {
        if (!nd) return;
        f = nd;
        set();
      },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(air.g.gain, 0.0001, 0.04);
        return 0.2;
      },
    };
  }
  // ---- (the sound pass, slice 6, held) handling and the body ----
  // A swing held charging: the grip's leather creaking under the hands,
  // the arm's strain a low pressure rising with its share, and at its
  // fullest the weapon trembling (a faint shiver of its ring for steel),
  // a held breath straining in the throat (not a skeleton's or an
  // automaton's: its works' whine rising instead).
  const CHARGE_LEVEL = 0.03;
  function chargeHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const w = heft(d.weight, 1500), mt = asItem(d.material), works = d.creature === "automaton", bones = d.creature === "skeleton";
    const strain = layer(v, loop(v, 6.1), { type: "lowpass", freq: 220 - 60 * w, q: 1.5 });
    const throat = layer(v, loop(v, 4.3), { type: "bandpass", freq: works ? 1800 : d.sex === "female" || d.creature === "woman" ? 1300 : 900, q: works ? 9 : 4 });
    function set() {
      const k = Math.min(1, f.share || 0);
      glide(strain.g.gain, CHARGE_LEVEL * (0.2 + 0.8 * k) * (0.6 + 0.4 * w), 0.1);
      glide(throat.g.gain, bones ? 0.0001 : CHARGE_LEVEL * 0.25 * k * k, 0.15);
      if (works) glide(throat.f.frequency, 1400 + 1400 * k, 0.1);
    }
    function grain() {
      if (stopped) return;
      const at = heldAt(v), k = Math.min(1, f.share || 0);
      if (bones) clicks(v, { delay: at, n: 1, gap: 0.01, freq: 1800, gain: 0.01 });
      else creak(v, { delay: at, dur: 0.05 + 0.05 * Math.random(), rate: 40 + 40 * k, to: 60 + 40 * k, f: mt === "wood" ? 700 : 900, q: 6, level: CHARGE_LEVEL * (0.25 + 0.4 * k) });
      if (k > 0.95 && (mt === "steel" || mt === "iron") && Math.random() < 0.4) ring(v, { delay: at, f0: (mt === "steel" ? 1500 : 850) * vary(0.04), decay: 0.08, gain: 0.003, n: 2 });
      timer = setTimeout(grain, (0.35 - 0.2 * k + 0.15 * Math.random()) * 1000);
    }
    set();
    grain();
    return {
      update(nd) { if (nd) { f = nd; set(); } },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(strain.g.gain, 0.0001, 0.05);
        glide(throat.g.gain, 0.0001, 0.05);
        return 0.2;
      },
    };
  }
  // Handling. Armour strapped on or off (`strap`, by its suit and its
  // share of the strap's time): straps drawn through their buckles, the
  // leather creaking as it is cinched tight, a buckle's clink now and then,
  // the piece itself shifting (plate a clank, mail a jingle, cloth a
  // rustle); done, a last cinch and the buckle home. A pack put on or off
  // (`buckle`): its straps and buckles (its last buckle and its weight
  // settling are the `gear` it ends in). A
  // reach into a pack (`rummage`): the flap, a hand among its things,
  // knocks and clinks.
  const HANDLE_LEVEL = 0.035;
  function handleHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const buckle = (at, g = 1) => { ring(v, { delay: at, f0: 2300 * vary(0.08), decay: 0.06, gain: 0.012 * g, n: 3 }); noise(v, { delay: at, dur: 0.012, type: "highpass", freq: 3000, q: 0.7, gain: 0.02 * g, attack: 0.0006 }); };
    const piece = (at, g = 1) => {
      if (f.suit === "plate") ring(v, { delay: at, f0: 560 * vary(0.1), decay: 0.18, gain: 0.02 * g, n: 3 });
      else if (f.suit === "mail") clicks(v, { delay: at, n: 6, gap: 0.012, spread: 0.9, freq: 3800, gain: 0.015 * g });
      else noise(v, { delay: at, dur: 0.1, type: "lowpass", freq: 900 * vary(0.15), q: 0.8, gain: 0.025 * g, attack: 0.02 });
    };
    if (d.mode === "rummage") noise(v, { dur: 0.05, type: "lowpass", freq: 700 * vary(0.15), q: 1, gain: HANDLE_LEVEL, attack: 0.003 }); // (the flap)
    else buckle(0, 0.8);
    function beat() {
      if (stopped) return;
      const at = heldAt(v), k = Math.min(1, f.share || 0);
      let next;
      if (f.mode === "rummage") {
        noise(v, { delay: at, dur: 0.05 * vary(0.3), type: "lowpass", freq: (450 + Math.random() * 450) * vary(0.1), q: 0.9, gain: HANDLE_LEVEL * 0.8 * vary(0.3), attack: 0.01 });
        if (Math.random() < 0.3) tone(v, { delay: at + 0.02, dur: 0.03, type: "triangle", freq: (Math.random() < 0.5 ? 2400 : 340) * vary(0.1), gain: 0.012 * vary(0.2), attack: 0.001 });
        next = 0.07 + 0.08 * Math.random();
      } else {
        const dur = (0.18 + 0.1 * Math.random()) * vary(0.1);
        noise(v, { delay: at, dur, freq: [[0, 550 * vary(0.1)], [dur, 850 + 300 * k]], q: 4, gain: HANDLE_LEVEL * vary(0.2), attack: dur * 0.3 }); // (a strap drawn)
        creak(v, { delay: at + dur * 0.6, dur: 0.08, rate: 45 + 40 * k, to: 70 + 40 * k, f: 750, q: 6, level: HANDLE_LEVEL * 0.4 }); // (cinched)
        if (Math.random() < 0.4) buckle(at + dur, 0.6);
        if (f.mode === "strap" && Math.random() < 0.5) piece(at + dur * 0.5, 0.6);
        next = dur + 0.12 + 0.15 * Math.random();
      }
      timer = setTimeout(beat, next * 1000);
    }
    timer = setTimeout(beat, 120);
    return {
      update(nd) { if (nd) f = nd; },
      stop() {
        stopped = true;
        clearTimeout(timer);
        const at = heldAt(v);
        if ((f.share || 0) > 0.9 && f.mode !== "buckle") { // (a pack's last buckle and its weight are the `gear` it ends in)
          if (f.mode === "rummage") noise(v, { delay: at, dur: 0.05, type: "lowpass", freq: 650, q: 1, gain: HANDLE_LEVEL * 0.8, attack: 0.004 });
          else {
            creak(v, { delay: at, dur: 0.1, rate: 60, to: 110, f: 800, q: 6, level: HANDLE_LEVEL * 0.5 });
            buckle(at + 0.1, 1);
            piece(at + 0.12, 1);
          }
        }
        return 0.4;
      },
    };
  }
  // A plate pried off an automaton: the iron's grinding scrape as the lever
  // bites under its edge, the plate groaning higher as it gives with the
  // share, rivets popping; done, a last pop and the plate wrenched free.
  const PRY_LEVEL = 0.04;
  function pryHeld(v, d) {
    let f = d, stopped = false, timer = null;
    const grind = layer(v, loop(v, 5.3), { type: "bandpass", freq: 1500, q: 3 });
    function set() {
      const k = Math.min(1, f.share || 0);
      glide(grind.g.gain, PRY_LEVEL * (0.3 + 0.5 * k), 0.1);
      glide(grind.f.frequency, 1300 + 900 * k, 0.2);
    }
    function beat() {
      if (stopped) return;
      const at = heldAt(v), k = Math.min(1, f.share || 0);
      creak(v, { delay: at, dur: 0.12 + 0.1 * Math.random(), rate: 30 + 50 * k, to: 50 + 70 * k, f: 1000 + 800 * k, q: 8, level: PRY_LEVEL * 0.5 });
      if (Math.random() < 0.2 + 0.3 * k) {
        noise(v, { delay: at + 0.1, dur: 0.012, type: "highpass", freq: 2800, q: 0.7, gain: PRY_LEVEL * 1.2, attack: 0.0006 });
        ring(v, { delay: at + 0.1, f0: 1900 * vary(0.1), decay: 0.07, gain: 0.008, n: 2 });
      }
      set();
      timer = setTimeout(beat, (0.25 + 0.2 * Math.random()) * 1000);
    }
    set();
    beat();
    return {
      update(nd) { if (nd) { f = nd; set(); } },
      stop() {
        stopped = true;
        clearTimeout(timer);
        glide(grind.g.gain, 0.0001, 0.05);
        const at = heldAt(v);
        if ((f.share || 0) > 0.9) {
          noise(v, { delay: at, dur: 0.015, type: "highpass", freq: 2600, q: 0.7, gain: PRY_LEVEL * 1.5, attack: 0.0006 });
          ring(v, { delay: at + 0.01, f0: 500 * vary(0.08), decay: 0.35, gain: 0.03, n: 4 });
        }
        return 0.4;
      },
    };
  }
  // A lung that does not fill: each breath a short whistling pull through
  // a narrowed way (a thin pitched hiss), a wet crackle under it, the
  // breath out a rattle (hers higher; the undead's a gurgle). A skeleton
  // or an automaton does not breathe.
  const WHEEZE_LEVEL = 0.03;
  function wheezeHeld(v, d) {
    let stopped = false, timer = null;
    if (d.creature === "skeleton" || d.creature === "automaton") return { update() {}, stop() { return 0; } };
    const high = d.sex === "female" || d.creature === "woman" ? 1.25 : d.creature === "orc" ? 0.8 : 1;
    function breath() {
      if (stopped) return;
      const at = heldAt(v), dur = (0.5 + 0.2 * Math.random()) * vary(0.1), f = 1700 * high * vary(0.1);
      noise(v, { delay: at, dur, freq: [[0, f], [dur, f * 1.25]], q: 14, gain: WHEEZE_LEVEL * vary(0.2), attack: dur * 0.5 }); // (the whistle)
      noise(v, { delay: at, dur, freq: [[0, 800 * high], [dur, 1100 * high]], q: 0.7, gain: WHEEZE_LEVEL * 0.6 * vary(0.2), attack: dur * 0.4 });
      if (d.creature === "undead") gurgle(v, { delay: at + dur, dur: 0.4, level: 0.012 });
      else clicks(v, { delay: at + dur + 0.1, n: 5 + Math.round(4 * Math.random()), gap: 0.03, spread: 0.6, freq: 500 * high, gain: 0.01, dur: 0.012 });
      timer = setTimeout(breath, (dur + 0.7 + 0.5 * Math.random()) * 1000);
    }
    breath();
    return {
      update() {},
      stop() {
        stopped = true;
        clearTimeout(timer);
        return 0.6;
      },
    };
  }
  const HELD = { bed, rain: rainBed, snow: snowBed, gale: galeBed, fog: fogBed, draw, windup, fly, loading, pulling, flail: flailHeld, hone: honeHeld, wrap: wrapHeld, frame: frameHeld,
    swim: swimHeld, skid: skidHeld, blaze: blazeHeld, flame: flameHeld, works: worksHeld, rush: rushHeld,
    charge: chargeHeld, handle: handleHeld, pry: pryHeld, wheeze: wheezeHeld };

  // The listener's place (SoundEvents.acousticOf's: ring, room, field; any
  // other is ignored): its echo glides in (ACOUSTICS) and its bed starts
  // (once audio is unlocked and not muted) or glides over. Called every
  // frame by the game: cheap when nothing changed.
  function setPlace(name) {
    if (!Object.prototype.hasOwnProperty.call(ACOUSTICS, name)) return;
    if (name !== st.place) {
      st.place = name;
      if (st.verbs) for (const [n, g] of Object.entries(st.verbs)) glide(g.gain, n === name ? ACOUSTICS[n].back * (st.snowDamp ?? 1) : 0, 0.4); // (weather, slice 3: snow damps it)
    }
    if (!st.ctx) return;
    const d = { kind: "bed", place: name, pos: null, echo: false };
    if (!st.bed) st.bed = hold(d, null, true);
    else if (!st.bed.playing() || st.bedPlace !== name) st.bed.update(d);
    st.bedPlace = name;
  }
  const place = () => st.place;
  // (weather, slice 2) The rain over the listener (a bed, as the place's):
  // its strength (0..1; 0 lets it die away), how open the sky is round the
  // listener, a roof overhead, puddles near (0..1 each). Called every frame
  // by the game: cheap when nothing changed.
  function setRain(strength, open, roof, water) {
    if (!st.ctx) return;
    const k = Math.max(0, Math.min(1, Number(strength) || 0));
    const d = { kind: "rain", pos: null, echo: false, strength: k, open: Math.max(0, Math.min(1, Number(open) || 0)), roof: Math.max(0, Math.min(1, Number(roof) || 0)), water: Math.max(0, Math.min(1, Number(water) || 0)) };
    if (k <= 0) {
      if (st.rain) { st.rain.stop(); st.rain = null; }
      return;
    }
    const was = st.rainDesc;
    if (!st.rain || !st.rain.playing()) { st.rain = hold(d, null, true); st.rainDesc = d; return; }
    if (!was || Math.abs(was.strength - d.strength) > 0.02 || Math.abs(was.open - d.open) > 0.05 || Math.abs(was.roof - d.roof) > 0.05 || Math.abs(was.water - d.water) > 0.1) {
      st.rain.update(d);
      st.rainDesc = d;
    }
  }

  // (weather, slice 3) The snow: the snowfall over the listener (a bed, as
  // the rain's: its strength and how open the sky is round it, 0..1) and
  // the snow lying round it (0..1), which damps the place's echo (snow
  // swallows sound). Called every frame by the game: cheap when nothing
  // changed.
  function setSnow(strength, open, lying) {
    if (!st.ctx) return;
    const k = Math.max(0, Math.min(1, Number(strength) || 0)), damp = 1 - 0.6 * Math.max(0, Math.min(1, Number(lying) || 0));
    if (st.verbs && Math.abs((st.snowDamp ?? 1) - damp) > 0.05) {
      st.snowDamp = damp;
      for (const [n, g] of Object.entries(st.verbs)) glide(g.gain, n === st.place ? ACOUSTICS[n].back * damp : 0, 1.5);
    }
    const d = { kind: "snow", pos: null, echo: false, strength: k, open: Math.max(0, Math.min(1, Number(open) || 0)) };
    if (k <= 0) {
      if (st.snow) { st.snow.stop(); st.snow = null; }
      return;
    }
    const was = st.snowDesc;
    if (!st.snow || !st.snow.playing()) { st.snow = hold(d, null, true); st.snowDesc = d; return; }
    if (!was || Math.abs(was.strength - d.strength) > 0.02 || Math.abs(was.open - d.open) > 0.05) { st.snow.update(d); st.snowDesc = d; }
  }

  // (weather, slice 4) The wind over the listener (galeBed): `speed` (the
  // wind at the ear over a full wind's), `edge`, `open`, `rustle` (0..1).
  function setGale(speed, edge, open, rustle) {
    if (!st.ctx) return;
    const k = Math.max(0, Math.min(1.6, Number(speed) || 0));
    const d = { kind: "gale", pos: null, echo: false, speed: k, edge: Math.max(0, Math.min(1, Number(edge) || 0)), open: Math.max(0, Math.min(1, Number(open) || 0)), rustle: Math.max(0, Math.min(1, Number(rustle) || 0)) };
    if (k <= 0.01) {
      if (st.gale) { st.gale.stop(); st.gale = null; }
      return;
    }
    const was = st.galeDesc;
    if (!st.gale || !st.gale.playing()) { st.gale = hold(d, null, true); st.galeDesc = d; return; }
    if (!was || Math.abs(was.speed - d.speed) > 0.02 || Math.abs(was.edge - d.edge) > 0.05 || Math.abs(was.open - d.open) > 0.05 || Math.abs(was.rustle - d.rustle) > 0.05) { st.gale.update(d); st.galeDesc = d; }
  }

  // (weather, slice 5) The fog over the listener (fogBed): its strength
  // (0..1, thinned by the wind) and how open the sky is round it.
  function setFog(strength, open) {
    if (!st.ctx) return;
    const k = Math.max(0, Math.min(1, Number(strength) || 0));
    const d = { kind: "fog", pos: null, echo: false, strength: k, open: Math.max(0, Math.min(1, Number(open) || 0)) };
    if (k <= 0.01) {
      if (st.fog) { st.fog.stop(); st.fog = null; }
      return;
    }
    const was = st.fogDesc;
    if (!st.fog || !st.fog.playing()) { st.fog = hold(d, null, true); st.fogDesc = d; return; }
    if (!was || Math.abs(was.strength - d.strength) > 0.03 || Math.abs(was.open - d.open) > 0.1) { st.fog.update(d); st.fogDesc = d; }
  }

  // (lightning and thunder) A strike's thunder, `dist` m away (the game
  // calls it when the sound arrives), from the side `pan` (−1..1), `open`
  // (0..1: the sky round the ear; under a roof, duller). Near: a tearing
  // crack, then the roll; far: a low roll only, slower to rise, quieter.
  // Never echoed (it fills the whole sky); not counted among the voices.
  const THUNDER_LEVEL = 0.55;
  function thunder(dist, pan = 0, open = 1) {
    if (!st.ctx || st.muted) return false;
    try {
      const d = Math.max(100, Number(dist) || 3000), near = Math.max(0, Math.min(1, (2500 - d) / 2200)), far = Math.max(0, Math.min(1, (d - 400) / 8000));
      const shut = 1 - Math.max(0, Math.min(1, Number(open) || 0));
      const v = voice({ dist: 0, pan: 0, gain: THUNDER_LEVEL * Math.min(1, Math.pow(1200 / d, 0.55)), behind: 0 }, 0.35 * shut, false, false);
      if (v.pan) v.pan.pan.value = Math.max(-1, Math.min(1, Number(pan) || 0)) * (1 - 0.5 * far);
      v.lp.frequency.value = Math.max(180, (near > 0 ? 9000 : 1400 - 1100 * far) * (1 - 0.75 * shut));
      const e = { v, weight: 1, bg: false, gone: false, onSteal: null };
      if (near > 0) {
        // the crack: bright tearing noise, then crackles
        noise(v, { dur: 0.18 + 0.15 * near, type: "highpass", freq: 1800, q: 0.7, gain: 0.9 * near, attack: 0.004 });
        noise(v, { dur: 0.5 + 0.4 * near, type: "bandpass", freq: [[0, 2400], [0.5, 500]], q: 0.8, gain: 0.7 * near, attack: 0.006 });
        clicks(v, { delay: 0.02, n: 10 + Math.round(14 * near), gap: 0.022, spread: 0.8, freq: 1400, gain: 0.35 * near, dur: 0.012 });
        noise(v, { dur: 1.2, type: "lowpass", freq: 90, q: 0.9, gain: 1.1 * near, attack: 0.01 }); // (the blow of it, felt)
      }
      // the roll: swells of low noise, strewn over a few seconds, longer far away
      const len = 2.5 + 4 * far + 2 * Math.random(), swells = 4 + Math.round(4 * Math.random() + 3 * far);
      for (let i = 0; i < swells; i++) {
        const at = (near > 0 ? 0.08 : 0.25 + 0.4 * far) + (i / swells) * len * (0.6 + 0.4 * Math.random());
        const dur = 0.9 + 1.6 * Math.random() + 1.2 * far;
        noise(v, { delay: at, dur, type: "lowpass", freq: (70 + 90 * Math.random()) * (1 - 0.3 * far), q: 0.8, gain: (0.6 + 0.5 * Math.random()) * (1 - 0.6 * (i / swells)), attack: 0.15 + 0.4 * far + 0.2 * Math.random() });
        noise(v, { delay: at + 0.05, dur: dur * 0.7, type: "bandpass", freq: (240 + 260 * Math.random()) * (1 - 0.5 * far), q: 1.1, gain: (0.25 + 0.25 * near) * (0.5 + 0.5 * Math.random()) * (1 - 0.5 * far), attack: 0.08 + 0.3 * far });
      }
      release(e);
      return true;
    } catch {
      return false;
    }
  }

  // The interface layer's sounds: soft and dry, never placed or echoed.
  // A click (a small wooden tick), a confirmation (two rising ticks), a
  // refusal (two low dull knocks, falling), opening and closing (a short
  // brush of air rising or falling, and a tick); (slice 6) pick, place and
  // the death screen's toll.
  const UI = {
    click(v) {
      tone(v, { dur: 0.03 * vary(0.1), type: "triangle", freq: 1400 * vary(0.05), to: 1100, gain: 0.05, attack: 0.001 });
      noise(v, { dur: 0.008, type: "highpass", freq: 3500, q: 0.7, gain: 0.025, attack: 0.0005 });
    },
    confirm(v) {
      tone(v, { dur: 0.05, type: "triangle", freq: 900 * vary(0.03), to: 880, gain: 0.045, attack: 0.002 });
      tone(v, { delay: 0.07, dur: 0.08, type: "triangle", freq: 1350 * vary(0.03), to: 1320, gain: 0.045, attack: 0.002 });
    },
    refuse(v) {
      tone(v, { dur: 0.07, type: "triangle", freq: 300 * vary(0.03), to: 250, gain: 0.06, attack: 0.002 });
      tone(v, { delay: 0.09, dur: 0.09, type: "triangle", freq: 240 * vary(0.03), to: 190, gain: 0.05, attack: 0.002 });
    },
    open(v) {
      noise(v, { dur: 0.12, freq: [[0, 600], [0.12, 1800]], q: 1.2, gain: 0.025, attack: 0.06 });
      tone(v, { delay: 0.1, dur: 0.03, type: "triangle", freq: 1500 * vary(0.05), to: 1200, gain: 0.035, attack: 0.001 });
    },
    close(v) {
      tone(v, { dur: 0.03, type: "triangle", freq: 1200 * vary(0.05), to: 950, gain: 0.035, attack: 0.001 });
      noise(v, { delay: 0.01, dur: 0.12, freq: [[0, 1600], [0.12, 500]], q: 1.2, gain: 0.022, attack: 0.03 });
    },
    // (slice 6) a thing taken up on a screen (TAB's drag begun): a soft
    // lift; put down where it goes: a soft low tick; the death screen: a
    // low, dull toll that dies away
    pick(v) {
      tone(v, { dur: 0.04, type: "triangle", freq: 700 * vary(0.04), to: 950, glide: 0.03, gain: 0.035, attack: 0.002 });
      noise(v, { dur: 0.05, freq: [[0, 900], [0.05, 1600]], q: 1.2, gain: 0.012, attack: 0.02 });
    },
    place(v) {
      tone(v, { dur: 0.05, type: "triangle", freq: 620 * vary(0.04), to: 480, gain: 0.04, attack: 0.001 });
      noise(v, { dur: 0.03, type: "lowpass", freq: 900, q: 0.8, gain: 0.015, attack: 0.002 });
    },
    toll(v) {
      tone(v, { dur: 2.4, freq: 98, gain: 0.05, attack: 0.01 });
      tone(v, { dur: 1.6, freq: 98 * 2.01, gain: 0.018, attack: 0.01 });
      tone(v, { dur: 1.1, freq: 98 * 2.4, gain: 0.01, attack: 0.01 });
      noise(v, { dur: 0.04, type: "lowpass", freq: 500, q: 0.8, gain: 0.03, attack: 0.002 });
    },
  };
  // Plays interface sound `name` (UI's); false before audio, muted, or no
  // such sound. Never throws.
  function ui(name) {
    if (!st.ctx || !st.ui || st.muted || !Object.prototype.hasOwnProperty.call(UI, name)) return false;
    try {
      const ctx = st.ctx, input = ctx.createGain();
      input.gain.value = 1;
      input.connect(st.ui);
      const v = { at: ctx.currentTime + 0.002, end: ctx.currentTime, input, nodes: [input] };
      UI[name](v);
      release({ v, gone: false });
      return true;
    } catch {
      return false;
    }
  }
  // (extra layers) the background kinds, which give way first; and what is
  // the listener's own, heard past the muffle: its heartbeat, the player's voice
  const BACKGROUND = new Set(["drip", "rustle", "scrape", "heartbeat", "blaze", "flame"]); // (slice 5: fires and flames give way first)
  const background = (d) => BACKGROUND.has(d.kind) || (d.kind === "voice" && (d.gesture === "whimper" || d.gesture === "shiver" || d.gesture === "pant"));
  const own = (d) => d.kind === "heartbeat" || (d.kind === "voice" && d.speaker === "player");

  // Plays description `desc` (SoundEvents.describe's) for the listener
  // whose view matrix is `view` (the camera's; none: centred). Returns
  // whether it played: false before the first input, muted, without an
  // AudioContext, too many already playing, or a kind with no voice.
  // Never throws.
  // What a body makes besides its voice, each kind's loudness over its
  // recipe's own (the voice's is VOICE_LEVEL, in `vocal`).
  const BODY_LEVEL = { breath: 7, heartbeat: 3, rustle: 3, step: 1.8 };
  // (carry) How a voice carries to the listener: a cry is loud only near.
  // The plain placing (SoundEvents.place) falls off gently, which suits a
  // gunshot or a clash of steel; a throat is far weaker than either, so a
  // voice falls off further, and loses its top with distance (the
  // scream's piercing band goes first: a far cry is a thin wail). On top:
  //   walls  a straight line blocked (SoundEvents.pathOf): quieter and
  //          dull, heard round the corner (more of its echo); over a low
  //          wall, half that
  //   room   the listener inside (ring, room): the walls keep it up and the
  //          echo grows with distance; out in the open the echo stays thin
  //   rain   masks it, more the further it comes from
  //   snow   falling and lying snow swallow it, its top first
  //   wind   a strong wind masks it too
  // `far` is the distance (m) at which the weather has its full say.
  // Figures to tune by ear.
  const CARRY = {
    falloff: 0.045, from: 3, top: 14000, topEvery: 9,
    wall: { gain: 0.28, hz: 650, send: 1.6 }, over: { gain: 0.6, hz: 1800, send: 1.25 },
    inside: { falloff: 0.6, send: 0.05 }, open: { send: 0.7 },
    far: 30, rain: { gain: 0.55, top: 0.45 }, snow: { gain: 0.35, lying: 0.4, top: 0.5 }, wind: { gain: 0.35 },
    least: 0.008,
  };
  const CARRIES = new Set(["voice"]);
  function carry(desc, where, view) {
    if (!CARRIES.has(desc.kind) || own(desc) || desc.own || !view) return where;
    const d = where.dist, C = CARRY, inside = st.place === "ring" || st.place === "room";
    let gain = where.gain / (1 + Math.max(0, d - C.from) * C.falloff * (inside ? C.inside.falloff : 1));
    let cap = C.top / (1 + d / C.topEvery), send = inside ? 1 + Math.min(d, 30) * C.inside.send : C.open.send;
    const path = d > 2 && window.SoundEvents.pathOf ? window.SoundEvents.pathOf(desc.pos, view) : 0;
    if (path > 0) {
      const w = path >= 1 ? C.wall : C.over;
      gain *= w.gain;
      cap = Math.min(cap, w.hz);
      send *= w.send;
    }
    // the weather round the listener, by how far the cry comes from
    const m = Math.min(1, d / C.far);
    const rain = st.rain && st.rainDesc ? st.rainDesc.strength : 0;
    const snow = st.snow && st.snowDesc ? st.snowDesc.strength : 0, lying = (1 - (st.snowDamp ?? 1)) / 0.6;
    const wind = st.gale && st.galeDesc ? Math.min(1, st.galeDesc.speed) : 0;
    gain *= (1 - C.rain.gain * rain * m) * (1 - (C.snow.gain * snow + C.snow.lying * lying) * m) * (1 - C.wind.gain * wind * wind * m);
    cap *= (1 - C.rain.top * rain * m) * (1 - C.snow.top * Math.max(snow, lying) * m);
    return { ...where, gain: Math.max(0, gain), cap, send };
  }
  function play(desc, view) {
    if (!desc || !st.ctx || st.muted) return false;
    const make = KINDS[desc.kind];
    if (!make || !window.SoundEvents) return false;
    try {
      const placed = window.SoundEvents.place(desc.pos, view), where = carry(desc, placed, view);
      if (where.gain < (where === placed ? 0.02 : CARRY.least)) return false;
      const bg = background(desc);
      if (!admit(where.gain * importance(desc), bg)) return false;
      const v = voice(where, desc.own ? 0.5 : 0, own(desc)); // (into one's own body: closer and duller)
      v.input.gain.value *= BODY_LEVEL[desc.kind] || 1;
      const e = track(v, where.gain * importance(desc), bg);
      try {
        make(v, desc);
        if (sings(desc)) chime(v, desc);
      } finally {
        release(e);
      }
      return true;
    } catch {
      return false;
    }
  }

  // ---- (the sound pass, slice 1) held sounds ----
  // A held sound: `desc` (a description with a HELD kind; no `pos`: about
  // the listener, unplaced) heard from `view`. Returns a handle at once,
  // whether or not it could start: { update(desc, view) (its new facts:
  // re-placed, and the recipe told; starts it if it has not started, or
  // was faded out for a weightier sound), stop() (it ends as it ends, not
  // cut off; the handle is done), playing() }. Never throws. The game keeps
  // one handle per thing that sounds and stops it when the thing goes.
  // (`kept`: not counted among the voices and never faded out: the bed.)
  function hold(desc, view, kept = false) {
    const h = { desc, view: view || null, e: null, ctl: null, stopped: false, kept };
    const handle = {
      update(d, vw) {
        if (h.stopped) return false;
        if (d) h.desc = d;
        if (vw !== undefined) h.view = vw;
        return h.e ? refresh(h) : start(h);
      },
      stop() {
        if (h.stopped) return;
        h.stopped = true;
        end(h);
      },
      playing: () => !!h.e && !h.stopped,
    };
    start(h);
    return handle;
  }
  function start(h) {
    const d = h.desc;
    if (!d || !st.ctx || st.muted || h.stopped) return false;
    const make = HELD[d.kind];
    if (!make || !window.SoundEvents) return false;
    try {
      const where = window.SoundEvents.place(d.pos, h.view), weight = where.gain * importance(d);
      if (!h.kept && !admit(weight, background(d))) return false;
      const v = voice(where, d.own ? 0.5 : 0, own(d), d.echo !== false && !h.kept);
      v.level = BODY_LEVEL[d.kind] || 1;
      v.input.gain.value *= v.level;
      v.end = Infinity;
      const e = h.kept ? { v, weight, bg: false, gone: false, onSteal: null } : track(v, weight, background(d));
      h.e = e;
      h.ctl = make(v, d) || {};
      e.onSteal = () => {
        if (h.ctl && h.ctl.stop) h.ctl.stop();
        h.e = null;
        h.ctl = null;
      };
      return true;
    } catch {
      if (h.e) finish(h.e);
      h.e = null;
      return false;
    }
  }
  function refresh(h) {
    try {
      const d = h.desc, v = h.e.v, now = st.ctx.currentTime;
      const where = window.SoundEvents.place(d.pos, h.view);
      v.input.gain.setTargetAtTime(where.gain * v.level, now, 0.05);
      v.lp.frequency.setTargetAtTime(lpHz(where, v.dull), now, 0.05);
      if (v.pan) v.pan.pan.setTargetAtTime(where.pan, now, 0.05);
      if (v.send) v.send.gain.setTargetAtTime(sendOf(where), now, 0.05);
      h.e.weight = where.gain * importance(d);
      if (h.ctl.update) h.ctl.update(d);
      return true;
    } catch {
      return false;
    }
  }
  function end(h) {
    const e = h.e;
    h.e = null;
    if (!e) return;
    let s = 0.15;
    try {
      if (h.ctl && h.ctl.stop) s = h.ctl.stop() ?? s;
    } catch {
      // let go below
    }
    h.ctl = null;
    e.v.end = st.ctx.currentTime + s;
    release(e);
  }

  // ---- the page: unlock on input, M, the control ----
  // Listens for the first key or pointer press (unlocking audio) and M
  // (mute, unless `ignore()`: e.g. the tuning panel has the keys, or a
  // modifier is held), and puts the volume control in the page's corner.
  // Does nothing outside a page; once only.
  function attach({ ignore = () => false } = {}) {
    if (st.attached || typeof window.addEventListener !== "function" || typeof document === "undefined") return;
    st.attached = true;
    const wake = () => unlock();
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("keydown", (e) => {
      wake();
      if (e.code !== MUTE_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (ignore()) return;
      toggleMute();
    }, true);
    makeControl();
  }
  // A small, faint control at the bottom right: the mute button and the
  // volume slider (brighter under the pointer). It hands the keys back to
  // the game as soon as it is used.
  function makeControl() {
    if (!document.body || !document.createElement) return;
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;right:8px;bottom:8px;z-index:20;display:flex;gap:6px;align-items:center;"
      + "font:11px monospace;color:#ccc;background:rgba(0,0,0,0.35);padding:3px 6px;border-radius:4px;opacity:0.35;transition:opacity 0.15s;user-select:none";
    box.title = "Sound volume, and the interface's (M mutes both)";
    box.addEventListener("mouseenter", () => { box.style.opacity = "0.95"; });
    box.addEventListener("mouseleave", () => { box.style.opacity = "0.35"; });
    const button = document.createElement("button");
    button.type = "button";
    button.style.cssText = "font:11px monospace;color:#ccc;background:none;border:1px solid #666;border-radius:3px;padding:0 4px;cursor:pointer";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.style.cssText = "width:70px;cursor:pointer";
    button.addEventListener("click", () => {
      unlock();
      toggleMute();
      ui("confirm"); // (the interface layer: heard only as it comes back on)
      button.blur();
    });
    slider.addEventListener("input", () => {
      unlock();
      setVolume(Number(slider.value) / 100);
    });
    slider.addEventListener("change", () => slider.blur());
    // (the sound pass, slice 1) the interface's own volume, beside it: a
    // click when let go, at the new level
    const label = document.createElement("span");
    label.textContent = "ui";
    label.title = "Interface volume (M mutes)";
    const uiSlider = document.createElement("input");
    uiSlider.type = "range";
    uiSlider.min = "0";
    uiSlider.max = "100";
    uiSlider.title = "Interface volume (M mutes)";
    uiSlider.style.cssText = "width:50px;cursor:pointer";
    uiSlider.addEventListener("input", () => {
      unlock();
      setUiVolume(Number(uiSlider.value) / 100);
    });
    uiSlider.addEventListener("change", () => {
      ui("click");
      uiSlider.blur();
    });
    box.append(button, slider, label, uiSlider);
    document.body.appendChild(box);
    st.control = { box, button, slider, uiSlider };
    showControl();
  }
  // (the owner, 2026-12-16) The control moved into `parent` (the TAB
  // screen), at its top right, off the game's own screen.
  function dock(parent) {
    if (!st.control || !parent) return;
    const b = st.control.box;
    b.style.position = "absolute"; b.style.right = "16px"; b.style.top = "14px"; b.style.bottom = "auto"; b.style.opacity = "0.8";
    parent.appendChild(b);
  }
  function showControl() {
    if (!st.control) return;
    st.control.button.textContent = st.muted ? "sound off" : "sound";
    st.control.button.style.textDecoration = st.muted ? "line-through" : "none";
    st.control.slider.value = String(Math.round(st.volume * 100));
    st.control.uiSlider.value = String(Math.round(st.uiVolume * 100));
  }

  return { MUTE_KEY, DEFAULT_VOLUME, DEFAULT_UI_VOLUME, IMPORTANCE, play, hold, attach, dock, unlock, ready, volume, setVolume, uiVolume, setUiVolume, ui,
    muted, setMuted, toggleMute, setMuffle, muffle, setPlace, place, setRain, setSnow, setGale, setFog, thunder };
})();
