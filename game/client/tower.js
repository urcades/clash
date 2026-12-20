// The tower greybox's page keys and readout (docs/superpowers/specs/2026-12-
// 17-tower-greybox.md): a way up faster than the stairs, for testing, and
// where you are. Only on the tower's page (`/?tower=1`).
//
//   L: fly on or off. Flying, W A S D move along the look (up and down
//     with it), Space rises, C sinks, Shift is ten times as fast (25 and
//     250 m/s). Off again, you fall from where you are.
//   PageUp / PageDown: up or down a floor, put on that floor's slab inside
//     the drum clear of its stair (from outside: floor 0's, the root
//     city's floor 1, in the gate court inside the portal).
//   Home: back to the start, on Hall Square.
//
//   Tower.create() → T; Tower.attach(T, doc) listens for those keys.
//   Tower.flying(T) → whether it flies.
//   Tower.fly(T, player, input, frameMs) → { alpha: 1 }: the player (Move's
//     state) moved by the keys held, no gravity, through what is solid.
//   Tower.jumps(T, player, start) → whether a floor jump or Home moved it
//     (start: { pos, yaw } of the place's start; the caller sets the yaw).
//   Tower.readout(T, p) shows the floor, height and conditions (Vista.weather).
//   Tower.floorAt(y) → the floor (0..100) at height y m; Tower.levelOf(f) →
//   floor f's level (m): floor 0 is the podium inside the portal (8.4 m),
//   floor f >= 1 stands at f x 96 m + 4 m (tools/tower-plan.py).
//   Tower.FOG, Tower.fogAt(hour, s, base, seed) → the fog (per mille) the
//     tower's page asks for: Ed's thick fog (2026-12-18: 770 ‰ with a 70 %
//     wind toward 155°, gusting 75 %) as the baseline, let up through the
//     night and in slow clearings that come and go; `s` the page's seconds,
//     `seed` its draw of where in those swells it starts.
window.Tower = (() => {
  const FLOOR = 96, FLOORS = 100;
  const SLOW = 25, FAST = 250; // m/s
  const SPOT = [-8, -30]; // a floor's landing spot (x, z m): clear of its stair and the holes and middle openings in the decks
  const SPOT_NARROW = [-5, -5]; // (the 100 floors, 2026-12-20) from floor 79 up: inside the narrow drum's smaller stair square
  // (tools/tower-plan.py's lean) from floor 40 the drum leans east, 36 m at the roof, in whole metres
  const lean = (f) => (f <= 40 ? 0 : Math.round(36 * Math.min(1, (f - 40) / 60) ** 1.5));
  const COURT = [0, 30]; // floor 0's: the gate court inside the portal
  const PODIUM = 8.4, OFFSET = 4;

  function create() {
    return { fly: false, held: new Set(), jump: 0, home: false, to: null, look: null, el: null, last: "" };
  }

  function attach(T, doc) {
    const typing = (e) => e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
    doc.addEventListener("keydown", (e) => {
      if (typing(e)) return;
      T.held.add(e.code);
      if (e.repeat) return;
      if (e.code === "KeyL") T.fly = !T.fly;
      else if (e.code === "PageUp") { T.jump++; e.preventDefault(); }
      else if (e.code === "PageDown") { T.jump--; e.preventDefault(); }
      else if (e.code === "Home") T.home = true;
    });
    doc.addEventListener("keyup", (e) => T.held.delete(e.code));
    window.addEventListener("blur", () => T.held.clear());
    const el = doc.createElement("div");
    el.style.cssText = "position:fixed;top:10px;left:50%;transform:translateX(-50%);color:#f2efe6;font:13px/1.45 ui-monospace,Menlo,monospace;text-align:center;text-shadow:0 1px 2px #000,0 0 6px #000;pointer-events:none;z-index:5;white-space:pre";
    doc.body.appendChild(el);
    T.el = el;
    // (for the console and the browser checks: duelTower.look = { yaw, pitch },
    // duelTower.jump = n floors, duelTower.to = [x, y, z] in m, duelTower.fly)
    window.duelTower = T;
  }

  const flying = (T) => T.fly;
  const floorAt = (y) => (y < FLOOR + OFFSET - 0.5 ? 0 : Math.max(0, Math.min(FLOORS, Math.floor((y - OFFSET + 0.5) / FLOOR))));
  const levelOf = (f) => (f === 0 ? PODIUM : f * FLOOR + OFFSET);

  function fly(T, player, input, frameMs) {
    const dt = Math.min(0.1, frameMs / 1000), k = (a, b) => (T.held.has(a) ? 1 : 0) - (T.held.has(b) ? 1 : 0);
    const fwd = k("KeyW", "KeyS"), side = k("KeyD", "KeyA"), up = k("Space", "KeyC");
    const speed = T.held.has("ShiftLeft") || T.held.has("ShiftRight") ? FAST : SLOW;
    const cp = Math.cos(input.pitch), f = [-Math.sin(input.yaw) * cp, Math.sin(input.pitch), -Math.cos(input.yaw) * cp];
    const r = [Math.cos(input.yaw), 0, -Math.sin(input.yaw)];
    player.prev = player.p.slice();
    for (let a = 0; a < 3; a++) player.p[a] += (f[a] * fwd + r[a] * side + (a === 1 ? up : 0)) * speed * dt;
    player.p[1] = Math.max(-2, player.p[1]);
    player.v = [0, 0, 0];
    player.ground = true; // (held: no fall is counted while it flies)
    player.boost = null;
    player.acc = 0;
    return { ticks: 0, alpha: 1 };
  }

  function jumps(T, player, start) {
    if (!T.jump && !T.home && !T.to) return false;
    const set = (p) => { player.p = p.slice(); player.prev = p.slice(); player.v = [0, 0, 0]; player.ground = false; player.acc = 0; };
    if (T.to) set(T.to);
    else if (T.home) set(start.pos);
    else {
      const inside = Math.hypot(player.p[0] - lean(floorAt(player.p[1])), player.p[2]) < 48;
      const f = Math.max(0, Math.min(FLOORS, (inside ? floorAt(player.p[1]) : 0) + (inside ? T.jump : Math.max(0, T.jump - 1))));
      const at = f === 0 ? COURT : f >= 79 ? SPOT_NARROW : SPOT;
      set([at[0] + lean(f), levelOf(f) + 0.05, at[1]]);
    }
    T.jump = 0;
    T.home = false;
    T.to = null;
    return true;
  }

  function readout(T, p) {
    if (!T.el || !p) return;
    const y = p[1], f = floorAt(y), w = window.Vista ? Vista.weather(y) : null;
    const inside = Math.hypot(p[0] - lean(f), p[2]) < 48;
    const deck = window.Vista ? (y >= Vista.DECK[0] && y < Vista.DECK[1] ? " · in the cloud deck" : y >= Vista.DECK[1] ? " · above the deck" : "") : "";
    const where = inside ? `floor ${f} of ${FLOORS}` : `outside, level with floor ${f}`;
    const cond = w ? ` · ${w.tempC.toFixed(1)} °C · wind ${Math.round(w.windMs)} m/s · ${w.pressure.toFixed(0)} kPa` : "";
    const text = `${where} · ${Math.round(y).toLocaleString()} m up${cond}${deck}${T.fly ? " · FLYING" : ""}\nL fly (Shift fast, Space/C up/down) · PgUp/PgDn a floor · Home Hall Square`;
    if (text !== T.last) { T.el.textContent = text; T.last = text; }
  }

  // (feel, not rules) the baseline and its wind; how much of it the night
  // lets up (all of it by full dark) and the clearings at most (shares of
  // the baseline); the small breathing either way (‰); how long a day
  // takes (real minutes), and the hour the page opens at (Ed's: mid-morning)
  const FOG = Object.freeze({ base: 770, wind: 700, toward: 155, gust: 750, night: 0.3, clear: 0.2, breathe: 25, dayMin: 24, opens: 10 });
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function fogAt(hour, s, base = FOG.base, seed = 0) {
    // (day: 1 with the sun well up, 0 in the dark; the sun rises at 6 and sets at 18)
    const day = smooth(-0.2, 0.3, Math.sin(((hour - 6) / 12) * Math.PI));
    const wave = (period, k) => Math.sin((2 * Math.PI * s) / period + seed * k);
    // (a breath every few minutes; the clearings swell over ten to forty, and only the tops of the swells clear)
    const breath = (wave(170, 1) + wave(410, 1.7)) / 2;
    const swell = (wave(530, 2.3) + wave(1270, 3.1) + wave(2330, 0.7)) / 3;
    const clearing = smooth(0.1, 0.8, swell);
    const pm = base * (1 - FOG.night * (1 - day) - FOG.clear * clearing) + FOG.breathe * breath;
    return Math.max(0, Math.min(1000, Math.round(pm)));
  }

  return { create, attach, flying, fly, jumps, readout, floorAt, levelOf, lean, fogAt, FOG, FLOOR, FLOORS };
})();
