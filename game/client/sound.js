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
window.Sound = (() => {
  const KEYS = { volume: "duel.sound.volume", muted: "duel.sound.muted" };
  const DEFAULT_VOLUME = 0.7;
  const MUTE_KEY = "KeyM";
  const MAX_VOICES = 32; // sounds playing at once; more are dropped
  const ECHO = 0.2; // the room echo's share, near (more of it far away)

  const st = {
    ctx: null, master: null, verb: null, noise: null,
    volume: DEFAULT_VOLUME, muted: false, voices: 0,
    attached: false, control: null,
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
    const verb = ctx.createConvolver();
    verb.buffer = roomImpulse(ctx);
    const back = ctx.createGain();
    back.gain.value = 1;
    verb.connect(back);
    back.connect(master);
    const len = Math.floor(ctx.sampleRate * 2), noise = ctx.createBuffer(1, len, ctx.sampleRate), data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    Object.assign(st, { ctx, master, verb, noise });
    return true;
  }
  // A stone room's short echo: a few early reflections, then a bright tail
  // dying over about half a second, a little different in each ear.
  function roomImpulse(ctx) {
    const rate = ctx.sampleRate, len = Math.floor(rate * 0.7), buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        lp += (Math.random() * 2 - 1 - lp) * 0.55; // (stone: bright, a little softened)
        d[i] = lp * Math.exp(-t / 0.13) * (t < 0.008 ? t / 0.008 : 1) * 0.6;
      }
      for (const [ms, g] of [[9, 0.5], [14, 0.35], [21, 0.3], [29, 0.22], [38, 0.15]]) {
        const i = Math.floor(((ms + ch * 2.5) / 1000) * rate);
        if (i < len) d[i] += (Math.random() < 0.5 ? -1 : 1) * g;
      }
    }
    return buf;
  }
  const level = () => (st.muted ? 0 : st.volume * st.volume); // (squared: an even feel along the slider)
  function applyLevel() {
    if (st.master) st.master.gain.setTargetAtTime(level(), st.ctx.currentTime, 0.02);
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

  // ---- building blocks ----
  // A voice: one sound's chain, placed (SoundEvents.place) and sent to the
  // echo; `dull` (0..1) takes off more of its top. Its nodes are let go
  // once its last part has ended (`v.end`, set by the parts).
  function voice(where, dull = 0) {
    const ctx = st.ctx, at = ctx.currentTime + 0.004 + Math.random() * 0.012;
    const input = ctx.createGain();
    input.gain.value = where.gain;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = Math.max(400, (16000 / (1 + where.dist * 0.1)) * (1 - 0.35 * where.behind) * (1 - 0.6 * dull));
    lp.Q.value = 0.5;
    input.connect(lp);
    let last = lp;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = where.pan;
      lp.connect(pan);
      last = pan;
    }
    last.connect(st.master);
    const send = ctx.createGain();
    send.gain.value = ECHO * (0.7 + Math.min(where.dist, 10) * 0.08);
    last.connect(send);
    send.connect(st.verb);
    st.voices++;
    return { at, end: at, input, nodes: [input, lp, last, send] };
  }
  function release(v) {
    const ms = Math.max(0, (v.end - st.ctx.currentTime + 0.1) * 1000);
    setTimeout(() => {
      st.voices = Math.max(0, st.voices - 1);
      for (const n of v.nodes) {
        try {
          n.disconnect();
        } catch {
          // already gone
        }
      }
    }, ms);
  }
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

  // ---- one function per kind ----
  // A footfall: a scuff on stone and a soft heel thump; a run's harder,
  // sharper and a touch louder. Kept quiet: steps must not dominate.
  function step(v, d) {
    const run = !!d.running;
    noise(v, { dur: (run ? 0.05 : 0.07) * vary(0.2), freq: (run ? 1500 : 950) * vary(0.15), q: 1.1, gain: (run ? 0.11 : 0.06) * vary(0.2) });
    tone(v, { dur: 0.08 * vary(0.15), freq: 115 * vary(0.1), to: 55, gain: (run ? 0.09 : 0.055) * vary(0.2) });
  }
  // A swing's whoosh as the blade moves (after its windup): air rising and
  // falling; heavier, longer and lower for a heavy or charged swing.
  function swing(v, d) {
    const weight = Math.min(1, (d.heavy ? 0.6 : 0) + (d.charge || 0) * 0.5);
    if (d.stage === "windup") {
      // drawn back: a soft, low stir of cloth and air, well under the swing itself
      noise(v, { dur: (0.11 + 0.05 * weight) * vary(0.15), type: "lowpass", freq: (420 - 120 * weight) * vary(0.15), q: 0.7, gain: 0.022 * vary(0.2), attack: 0.04 });
      return;
    }
    if (d.stage === "active") {
      // let go: the blade's whoosh, now, the loudest part of a swing
      const dur = (0.2 + 0.14 * weight) * vary(0.12), lo = (720 - 320 * weight) * vary(0.12), hi = lo * (2.2 - 0.3 * weight);
      noise(v, { dur, freq: [[0, lo], [dur * 0.4, hi], [dur, lo * 0.7]], q: 1.4, gain: (0.15 + 0.1 * weight) * vary(0.15), attack: dur * 0.4 });
      return;
    }
    const delay = Math.min(0.6, Math.max(0, (d.windupMs || 0) / 1000)) * vary(0.05);
    const dur = (0.2 + 0.14 * weight) * vary(0.12), lo = (720 - 320 * weight) * vary(0.12), hi = lo * (2.2 - 0.3 * weight);
    noise(v, { delay, dur, freq: [[0, lo], [dur * 0.45, hi], [dur, lo * 0.7]], q: 1.4, gain: (0.1 + 0.07 * weight) * vary(0.15), attack: dur * 0.45 });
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
    if (!t) return plainBlow(v, d);
    const contact = d.contact || (d.blunt ? "blunt" : "edge"), blunt = contact === "blunt", point = contact === "point";
    // momentum, 0..1: the server's units (a light sword ~90, a heavy two-
    // handed mace ~1050, less when winded or hurt); without it, the charge
    const m = Number.isFinite(d.momentum) && d.momentum > 0 ? d.momentum / (d.momentum + 300) : 0.25 + 0.35 * (d.charge || 0);
    const soft = (t.skin || 0) + (t.fat || 0) + (t.muscle || 0) + (t.nerve || 0) + (t.organ || 0) * 1.5;
    const bone = (t.bone || 0), crushed = (t.crushed || 0), crushedBone = (t.crushedBone || 0);
    const severed = !!d.severed || d.pieceVoxels > 0;
    if (soft + bone + crushed === 0 && !severed) return graze(v, contact, m);
    const before = d.partBefore || "intact", opened = before !== "intact";
    // 1. the weapon's own contact
    if (blunt) {
      tone(v, { dur: (0.12 + 0.1 * m) * vary(0.12), freq: (100 - 25 * m) * vary(0.1), to: 42, gain: (0.12 + 0.22 * m) * vary(0.12) });
      noise(v, { dur: 0.06 * vary(0.2), type: "lowpass", freq: 700 * vary(0.2), q: 0.8, gain: (0.06 + 0.1 * m) * vary(0.15) });
    } else {
      noise(v, { dur: (point ? 0.014 : 0.022) * vary(0.2), freq: (point ? 3200 : 2400) * vary(0.15), q: point ? 3 : 2, gain: (0.04 + 0.07 * m) * vary(0.2) });
      tone(v, { dur: (0.07 + 0.05 * m) * vary(0.15), freq: 120 * vary(0.1), to: 50, gain: (0.06 + 0.12 * m) * vary(0.15) });
    }
    // 2. the tear through soft tissue
    const wet = 1 - Math.exp(-soft / 30);
    let tearDur = 0;
    if (soft > 0) {
      if (!opened && (t.skin || 0) > 0 && !blunt) noise(v, { dur: 0.012 * vary(0.2), type: "highpass", freq: 3200 * vary(0.1), q: 0.7, gain: (0.03 + 0.04 * m) * vary(0.2) });
      tearDur = (point ? 0.05 + 0.1 * wet : 0.06 + 0.18 * wet) * (opened ? 1.25 : 1) * vary(0.12);
      tear(v, { delay: 0.006, dur: tearDur, level: (0.05 + 0.13 * wet) * (opened ? 0.85 : 1), freq: (point ? 650 : 950) * (opened ? 0.7 : 1), grains: Math.round(4 + 14 * wet), point });
    }
    // 3. bone
    const bonesHit = bone + crushedBone;
    if (bonesHit > 0) bones(v, { delay: 0.012 + tearDur * 0.35, edge: !blunt && bone >= crushedBone, many: bonesHit, m });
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
  const VOWELS = { ah: [760, 1220, 2550], uh: [560, 1050, 2400], eh: [620, 1750, 2600], oh: [520, 880, 2450], hh: [700, 1300, 2600] };
  function vocal(v, { throat, dur, contour, vowel, to = vowel, breathy, gain, attack = 0.015, vibrato = 0, choke = false }) {
    const ctx = st.ctx, at = v.at, end = at + dur;
    const sc = throat.fmt * vary(0.04), f0 = throat.f0 * vary(0.07);
    const mix = ctx.createGain();
    mix.gain.value = 1;
    const env = envelope(v, at, attack, dur, gain);
    v.nodes.push(mix);
    // the source: a sawtooth along the contour ([fraction of dur, × f0])
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f0 * contour[0][1], at);
    for (const [s, r] of contour.slice(1)) osc.frequency.exponentialRampToValueAtTime(f0 * r, at + s * dur);
    const voiced = ctx.createGain();
    voiced.gain.value = Math.max(0.0001, 1 - 0.85 * breathy);
    osc.connect(voiced);
    voiced.connect(mix);
    osc.start(at);
    osc.stop(end + 0.05);
    v.nodes.push(osc, voiced);
    if (vibrato > 0) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 5.5 * vary(0.15);
      depth.gain.value = f0 * vibrato;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(at);
      lfo.stop(end + 0.05);
      v.nodes.push(lfo, depth);
    }
    // breath: noise, more of it when winded
    const src = ctx.createBufferSource();
    src.buffer = st.noise;
    src.loop = true;
    const air = ctx.createGain();
    air.gain.value = 0.15 + 0.9 * breathy;
    src.connect(air);
    air.connect(mix);
    src.start(at, Math.random() * 1.5);
    src.stop(end + 0.05);
    v.nodes.push(src, air);
    // the formants, in parallel
    const weights = [1, 0.5, 0.22], qs = [5, 9, 12];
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
  }
  // A body's sound (SoundEvents' voice): an effort's short "hah" at a
  // swing's release (stronger heavy or charged, breathier winded); a hit's
  // choked grunt, a yelp when it took much; a severing's longer cry.
  // Kept under the impacts.
  function utter(v, d) {
    const throat = THROATS[d.speaker] || THROATS.other, k = d.intensity, breathy = d.breathy || 0;
    if (d.gesture === "effort") {
      vocal(v, { throat, dur: (0.1 + 0.08 * k) * vary(0.15), contour: [[0, 1.2 + 0.2 * k], [0.4, 1.3 + 0.2 * k], [1, 0.85]], vowel: VOWELS.hh, to: VOWELS.uh,
        breathy: Math.min(1, breathy + 0.2), gain: (0.02 + 0.035 * k) * vary(0.15), attack: 0.012 });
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
  // A clash: steel on steel, a short bright click and a ring of a few
  // inharmonic partials dying at their own rates; a parry rings brighter,
  // a guard taking it a little duller.
  function clash(v, d) {
    const f0 = (560 + Math.random() * 180) * (d.outcome === "parried" ? 1.15 : d.outcome === "guarded" ? 0.92 : 1);
    noise(v, { dur: 0.03 * vary(0.2), type: "highpass", freq: 3500 * vary(0.1), q: 0.7, gain: 0.16 * vary(0.15) });
    const parts = [[1, 0.1, 0.9], [2.76, 0.06, 0.6], [5.4, 0.035, 0.4], [8.93, 0.02, 0.25]];
    for (const [ratio, g, decay] of parts) tone(v, { dur: decay * vary(0.15), freq: f0 * ratio * vary(0.01), gain: g * vary(0.15), attack: 0.001 });
  }
  // A body going down: a heavy floor thump with cloth and gear, and a
  // smaller one as it settles.
  function fall(v, d, scale = 1) {
    tone(v, { dur: 0.35 * vary(0.12), freq: 75 * vary(0.1), to: 32, gain: 0.36 * scale * vary(0.1) });
    noise(v, { dur: 0.3 * vary(0.15), type: "lowpass", freq: 420 * vary(0.15), q: 0.7, gain: 0.16 * scale * vary(0.15), attack: 0.01 });
    noise(v, { delay: 0.01, dur: 0.12 * vary(0.2), freq: 1800 * vary(0.2), q: 1.2, gain: 0.035 * scale * vary(0.2) });
    tone(v, { delay: (0.1 + Math.random() * 0.06), dur: 0.18 * vary(0.15), freq: 90 * vary(0.1), to: 40, gain: 0.15 * scale * vary(0.15) });
  }
  // Something loose coming down: a lighter thud; an item adds a hard knock
  // and a small bounce, a cut-off part is softer and fleshier, a corpse is
  // a fall.
  function drop(v, d) {
    if (d.what === "body") return fall(v, d, 0.8);
    const part = d.what === "part";
    tone(v, { dur: 0.1 * vary(0.15), freq: (part ? 120 : 165) * vary(0.1), to: part ? 55 : 75, gain: (part ? 0.17 : 0.13) * vary(0.15) });
    noise(v, { dur: 0.06 * vary(0.2), type: "lowpass", freq: (part ? 550 : 1000) * vary(0.15), q: 0.8, gain: (part ? 0.12 : 0.08) * vary(0.15) });
    if (!part) {
      const f = 330 * vary(0.12);
      tone(v, { dur: 0.06 * vary(0.2), type: "triangle", freq: f, gain: 0.06 * vary(0.2) });
      tone(v, { delay: 0.08 + Math.random() * 0.04, dur: 0.05, type: "triangle", freq: f * 1.04, gain: 0.03 * vary(0.2) });
    }
  }
  // Handling a weapon: a small click and a short scrape, rising as a blade
  // is drawn, falling as it is stowed; a take or a put-down a click and a
  // soft knock.
  function swap(v, d) {
    noise(v, { dur: 0.018 * vary(0.2), type: "highpass", freq: 2800 * vary(0.1), q: 0.7, gain: 0.08 * vary(0.2) });
    if (d.action === "stow" || d.action === "draw") {
      const a = 2200 * vary(0.1), b = d.action === "draw" ? a * 1.6 : a * 0.65, dur = 0.15 * vary(0.15);
      noise(v, { delay: 0.02, dur, freq: [[0, a], [dur, b]], q: 3, gain: 0.04 * vary(0.2), attack: 0.03 });
    } else tone(v, { delay: 0.015, dur: 0.04 * vary(0.2), type: "triangle", freq: 420 * vary(0.1), gain: 0.035 * vary(0.2) });
  }
  // A gasp: a breathy rush of air, a soft swell and fall.
  function breath(v, d) {
    const dur = 0.42 * vary(0.15), f = 900 * vary(0.15);
    noise(v, { dur, freq: [[0, f], [dur, f * 1.4]], q: 0.6, gain: 0.06 * vary(0.2), attack: dur * 0.35 });
    noise(v, { dur: dur * 0.8, type: "highpass", freq: 2600, q: 0.5, gain: 0.018 * vary(0.2), attack: dur * 0.3 });
  }
  const KINDS = { step, swing, blow, clash, fall, drop, swap, breath, voice: utter };

  // Plays description `desc` (SoundEvents.describe's) for the listener
  // whose view matrix is `view` (the camera's; none: centred). Returns
  // whether it played: false before the first input, muted, without an
  // AudioContext, too many already playing, or a kind with no voice.
  // Never throws.
  function play(desc, view) {
    if (!desc || !st.ctx || st.muted || st.voices >= MAX_VOICES) return false;
    const make = KINDS[desc.kind];
    if (!make || !window.SoundEvents) return false;
    try {
      const where = window.SoundEvents.place(desc.pos, view);
      if (where.gain < 0.02) return false;
      const v = voice(where, desc.own ? 0.5 : 0); // (into one's own body: closer and duller)
      make(v, desc);
      release(v);
      return true;
    } catch {
      return false;
    }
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
    box.title = "Sound volume (M mutes)";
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
      button.blur();
    });
    slider.addEventListener("input", () => {
      unlock();
      setVolume(Number(slider.value) / 100);
    });
    slider.addEventListener("change", () => slider.blur());
    box.append(button, slider);
    document.body.appendChild(box);
    st.control = { button, slider };
    showControl();
  }
  function showControl() {
    if (!st.control) return;
    st.control.button.textContent = st.muted ? "sound off" : "sound";
    st.control.button.style.textDecoration = st.muted ? "line-through" : "none";
    st.control.slider.value = String(Math.round(st.volume * 100));
  }

  return { MUTE_KEY, DEFAULT_VOLUME, play, attach, unlock, ready, volume, setVolume, muted, setMuted, toggleMute };
})();
