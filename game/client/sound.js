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
  // A blow: one fleshy impact for now (slice 2 builds it from the tissue
  // cut): a body thump and a wet slap; heavier and duller when blunt,
  // heavier and longer with charge; a quick sharp tick for an edge.
  function blow(v, d) {
    const c = d.charge || 0, blunt = !!d.blunt, heavy = (blunt ? 1.25 : 1) * (1 + 0.5 * c);
    tone(v, { dur: (0.13 + 0.07 * c) * (blunt ? 1.3 : 1) * vary(0.12), freq: (blunt ? 95 : 130) * vary(0.1), to: 45, gain: 0.26 * heavy * vary(0.12) });
    noise(v, { dur: (0.08 + 0.05 * c) * vary(0.15), type: "lowpass", freq: (blunt ? 650 : 1200) * vary(0.2), q: 0.8, gain: 0.2 * heavy * vary(0.15), attack: 0.004 });
    if (!blunt) noise(v, { dur: 0.025 * vary(0.2), freq: 2400 * vary(0.15), q: 2, gain: 0.07 * vary(0.2) });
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
  const KINDS = { step, swing, blow, clash, fall, drop, swap, breath };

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
