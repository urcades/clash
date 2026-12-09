// Weather, slice 2: rain (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 6), the browser's side. The rain's strength is the grid's (Grid.
// rainOf: the server's `rain` changes, the same for every page); what it
// gathers into on the ground is the grid's too (the hollows: grid.rs). This
// keeps what the page makes of it: the strength as drawn (eased), how wet
// the ground and each body are, and the drops on the view. Pure but for
// `view` (a 2D canvas) and the page's own clock.
//
//   Rain.DEFAULTS, Rain.knob(k, key, value) → whether it was one (`rain.*`
//     read by the browser: sight_m, mask_pm, cloth_wet_pm, wet_s, dry_s)
//   Rain.make() → R
//   Rain.frame(R, pm, dt, damp) → R: the strength (per mille) now; `R.share`
//     eases toward it (0..1), the ground wets and dries (`R.ground`);
//     (weather, slice 5) `damp` (0..1, Fog.damp): without rain the ground
//     dampens toward it (slowly) and dries no further
//   Rain.sigma(R, k) → the falling rain's σ (1/m, Air.setFalling): at full
//     strength the air is seen through to about `sight_m`
//   Rain.overcast(R) → 0..1: the sky's cloud (Sky.at's weather.overcast)
//   Rain.open(map, p) → whether point p (m) is under the open sky (the sky
//     map's top of its column at or under it)
//   Rain.soak(R, id, open, dt, k) → 0..1: how soaked body `id` is (it soaks
//     under the open rain in `wet_s` at full strength, dries in `dry_s`)
//   Rain.footing(R, pattern, open) → 0..1: how wet the ground under the feet
//     is for its grip (Move.grip's `wet`): stone, timber and iron all of the
//     ground's wetness, earth and grass half, under the open sky only
//   Rain.mask(R, k) → the share of a noise's reach the rain's own noise
//     takes (the clone's ears)
//   Rain.clothWeight(wet, k) → what soaked cloth weighs, × dry
//   Rain.view(R, ctx, w, h, dt, open, pitch, lit) → the drops gathered on the
//     view (more looking up, none under a roof), running down and off
window.Rain = (() => {
  const DEFAULTS = Object.freeze({ sight_m: 40, mask: 0.5, cloth_wet: 0.8, wet_s: 60, dry_s: 600 });
  const KEYS = {
    "rain.sight_m": ["sight_m", (v) => Math.max(1, v / 1000)],
    "rain.mask_pm": ["mask", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "rain.cloth_wet_pm": ["cloth_wet", (v) => Math.max(0, v / 1e6)],
    "rain.wet_s": ["wet_s", (v) => Math.max(1, v / 1000)],
    "rain.dry_s": ["dry_s", (v) => Math.max(1, v / 1000)],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  // (rendering and feel, not rules: how fast the drawn strength follows the
  // grid's (s), how fast the open ground wets (s, at full strength))
  const EASE_S = 3, GROUND_WET_S = 25, GROUND_DRY_S = 240;
  const DAMP_SLOW = 4; // (weather, slice 5) the fog dampens the ground this many times slower than rain wets it
  // the drops on the view: most at once, how many gather a second at full
  // strength looking straight up (and a share of that looking level), the
  // size a drop runs at (px at 1080 rows)
  const VIEW_MOST = 90, VIEW_RATE = 40, VIEW_LEVEL = 0.18, VIEW_RUN_PX = 11;

  function make() {
    return { pm: 0, share: 0, ground: 0, bodies: new Map(), drops: [] };
  }
  function frame(R, pm, dt, damp = 0) {
    const t = Math.max(0, Math.min(0.25, Number(dt) || 0));
    R.pm = Math.max(0, Math.min(1000, Number(pm) || 0));
    const want = R.pm / 1000;
    R.share += (want - R.share) * Math.min(1, t / EASE_S);
    if (Math.abs(want - R.share) < 1e-3) R.share = want;
    if (R.share > 0.01) R.ground = Math.min(1, R.ground + (t * (0.3 + R.share)) / GROUND_WET_S);
    else if (R.ground < damp) R.ground = Math.min(damp, R.ground + t / (GROUND_WET_S * DAMP_SLOW));
    else R.ground = Math.max(Math.max(0, damp || 0), R.ground - t / GROUND_DRY_S);
    return R;
  }
  const sigma = (R, k = DEFAULTS) => (R.share > 0 ? (R.share * 3) / k.sight_m : 0);
  const overcast = (R) => (R.share > 0 ? Math.min(1, 0.5 + 0.6 * Math.sqrt(R.share)) * Math.min(1, R.share * 8) : 0);
  function open(map, p) {
    if (!map || !window.Sky) return true;
    return window.Sky.topAt(map, p[0], p[2]) <= p[1] + 0.05;
  }
  function soak(R, id, isOpen, dt, k = DEFAULTS) {
    const t = Math.max(0, Math.min(0.25, Number(dt) || 0));
    let w = R.bodies.get(id) || 0;
    if (isOpen && R.share > 0) w = Math.min(1, w + (t * R.share) / k.wet_s);
    else w = Math.max(0, w - t / k.dry_s);
    R.bodies.set(id, w);
    return w;
  }
  const SLICK = { flag: 1, cobble: 1, ashlar: 1, rock: 1, grain: 1, iron: 1, ice: 1, earth: 0.5, grass: 0.5 };
  const footing = (R, pattern, isOpen) => (isOpen && R.ground > 0 ? R.ground * (SLICK[pattern] || 0) : 0);
  const mask = (R, k = DEFAULTS) => R.share * k.mask;
  const clothWeight = (wet, k = DEFAULTS) => 1 + Math.max(0, Math.min(1, wet || 0)) * k.cloth_wet;

  // ---- the drops on the view ----
  function view(R, ctx, w, h, dt, isOpen, pitch, lit = 1) {
    const t = Math.max(0, Math.min(0.1, Number(dt) || 0)), px = h / 1080;
    const ds = R.drops;
    // gather: more looking up, none under a roof
    const up = Math.max(0, Math.sin(pitch || 0));
    const rate = isOpen ? R.share * VIEW_RATE * (VIEW_LEVEL + (1 - VIEW_LEVEL) * up) : 0;
    let n = rate * t;
    while (n > 0 && ds.length < VIEW_MOST) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      ds.push({ x: Math.random(), y: Math.random() * (0.35 + 0.65 * (1 - up * 0.5)), r: (2 + Math.random() * 5) * px, run: 0, life: 4 + Math.random() * 8, trail: [] });
    }
    // grow by what lands on them, run when heavy, dry off in time
    for (let i = ds.length - 1; i >= 0; i--) {
      const d = ds[i];
      d.life -= t * (isOpen ? 1 : 2.5);
      if (isOpen && Math.random() < rate * t * 0.02) d.r += px * 1.5;
      if (d.r > VIEW_RUN_PX * px) {
        d.run = Math.min(0.6, d.run + t * 0.9);
        d.y += (d.run * t * (0.6 + Math.random() * 0.8) * 1080 * 0.25) / 1080;
        d.x += (Math.random() - 0.5) * 0.002;
        d.r = Math.max(2 * px, d.r - t * px * 3);
      }
      if (d.life <= 0 || d.y > 1.05) ds.splice(i, 1);
    }
    if (!ctx || ds.length === 0) return;
    ctx.save();
    for (const d of ds) {
      const x = d.x * w, y = d.y * h, a = Math.min(1, d.life / 2), l = 0.15 + 0.85 * Math.max(0, Math.min(1, lit));
      // a lens: dark rim below, light caught above, the view through it brighter
      const g = ctx.createRadialGradient(x - d.r * 0.25, y - d.r * 0.35, d.r * 0.1, x, y, d.r);
      g.addColorStop(0, `rgba(255,255,255,${0.32 * a * l})`);
      g.addColorStop(0.55, `rgba(210,225,235,${0.12 * a * l})`);
      g.addColorStop(0.85, `rgba(20,25,30,${0.18 * a})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, d.r, d.r * (1 + d.run * 0.6), 0, 0, Math.PI * 2);
      ctx.fill();
      if (d.run > 0.05) {
        ctx.fillStyle = `rgba(200,215,225,${0.07 * a * l})`;
        ctx.fillRect(x - d.r * 0.3, y - d.r * 6 * d.run, d.r * 0.6, d.r * 6 * d.run);
      }
    }
    ctx.restore();
  }

  return { DEFAULTS, knob, make, frame, sigma, overcast, open, soak, footing, mask, clothWeight, view };
})();
