// Fires and torches cast light (weather and light, slice L2). Pure: which
// flames light the place this frame, where, how bright and in what colour;
// the renderer (Render's `frame.flameLights`) lights the place, the bodies,
// the weapons and the items by them, the brightest few at the eye casting
// shadows.
//
//   FireLight.lamps(b) → the place's lamps: [{ name, p (m), out ([x, z],
//     the way the wall faces), kind ("lamp" | "candle" | "brazier" | "hearth") }], from its
//     `lamp-*` anchors (the anchor's height is the flame's, not the
//     ground's). The ring's torches in sconces (game/models/ring.txt); the
//     browser lights them at dusk and puts them out by day (the server
//     knows nothing of the hour). (yard light) And its `candle-*` anchors:
//     a votive bank's one light (game/models/yard-candles.txt), small,
//     warm and low, burning day and night (CANDLE.day by day).
//   FireLight.wicks(b) → the candles' own flames, drawn only (no light of
//     their own: their bank's is it): [{ name, p (m) }] from `wick-*`.
//   FireLight.lampShare(light) → 0..1: how lit the lamps are, from the
//     sun's height (Sky.at's light): 0 by day, 1 from dusk to dawn.
//   FireLight.gather(F, b, t, extra, lamps, share) → the lights: [{ p (m),
//     color (rgb times its strength, flickering), power (its colour's sum
//     without the flicker: its rank), reach (m: no light past
//     it), key (a string: the same while the light stands still, so its
//     shadows are kept), skip (a drawn body casting no shadow from it: the
//     torch it burns on, the body aflame), kind }].
//     F: Fire's state; b: the built place; t: seconds; extra: the page's
//     own flames (main.js's fireExtra: { p, size, light: "torch" | "hot" |
//     "body" | "muzzle", skip, by, much and key (a muzzle's) }); lamps: FireLight.lamps(b); share: lampShare.
//
// Where each flame is, its colour and strength (for L3's halos): the
// gathered list, the same each frame for the same fires (a flame's light
// sits a little over the flame's base).
window.FireLight = (() => {
  // a flame's light (rgb, before its strength): warm orange
  const FLAME = [1.0, 0.56, 0.24];
  // glowing metal: a deep red-orange
  const HOT = [1.0, 0.32, 0.08];
  // strengths (×FLAME) and reaches (m) by kind
  const TORCH = { power: 2.6, reach: 10 };
  const LAMP = { power: 3.0, reach: 11, off: 0.45 }; // (off, m: its light stands this far out from the wall, over the flame)
  const HOT_METAL = { power: 0.35, reach: 2.5 };
  // (yard light) a bank of votive candles: one light for the bank, deeper
  // and redder than a torch, short-reaching (a pool of light on the stone
  // round it, the dark kept beyond); lit by day at `day` of its strength
  // (its anchor's fourth number, if any, in thousandths, instead: a vault
  // where it is always dusk)
  const CANDLE_RGB = [1.0, 0.54, 0.24];
  const CANDLE = { power: 1.3, reach: 7, day: 0.35 };
  // (the Tower's precinct, Ed 2026-12-18: "a lot more brilliantly lit at
  // the base... large torches, grand arrangements of lights") a great
  // brazier or a beacon: a fire bowl's wide pool, burning day and night
  // (at `day` of its strength by day, all of it once the lamps are lit)
  const BRAZIER = { power: 5.5, reach: 24, day: 0.4 };
  // (the inn, 2026-12-23: "the fireplace ... to meaningfully counteract
  // cold") a hearth indoors: nearly a brazier's fire, day and night alike,
  // its reach a room's (`hearth-*`; Cold.heat warms a body by its power)
  const HEARTH = { power: 5, reach: 14 };
  // (Shellshock) a gun's muzzle flash: a white-yellow burst, no flicker,
  // its strength × the shot's own (0..1: Main's muzzleFlash, by the round's
  // energy and the flash's fade)
  const MUZZLE_RGB = [1.0, 0.84, 0.55];
  const MUZZLE = { power: 4, reach: 14 };
  const PLASMA = { power: 2.6, reach: 9 };
  const BODY = { power: 2.4, per: 0.4, reach: 10 }; // a body aflame: and per part burning
  const BLOCK = { least: 0.9, per: 5.0, most: 5.0, oil: 1.3, reach: 12 }; // a burning block: by its top's area (m²)
  const LIFT = 0.12; // m: a carried or lying flame's light, over the flame's base
  const BLOCK_LIFT = 0.3; // m: a burning block's light, over its top
  const JOIN = 1.2; // m: burning blocks this near one another light as one
  const MOST = 56; // the most lights gathered (the renderer takes the brightest)
  const LAMP_LIT = [0.14, 0.04]; // the sun's height (its direction's y) the lamps start to be lit at, and are fully lit
  const GROUP = 0.01; // m: a light's key is its place to this
  // (fix 2, 2026-12-09) each kind's flame as a ball (radius, m): its
  // shadows' penumbra (the renderer's soft flame shadows)
  const SIZE = { muzzle: 0.05, torch: 0.08, lamp: 0.08, candle: 0.05, brazier: 0.3, hearth: 0.3, hot: 0.03, body: 0.25, block: 0.15, blockMost: 0.4 };

  const lampCache = new WeakMap();
  function lamps(b) {
    if (!b || !b.anchors) return [];
    if (lampCache.has(b)) return lampCache.get(b);
    const out = [];
    for (const [name, a] of b.anchors) {
      const kind = name.startsWith("lamp-") ? "lamp" : name.startsWith("candle-") ? "candle" : name.startsWith("brazier-") ? "brazier" : name.startsWith("hearth-") ? "hearth" : null;
      if (!kind) continue;
      const yaw = a[3] / 1000;
      out.push({ name, p: [a[0] / 1000, a[1] / 1000, a[2] / 1000], out: kind === "lamp" ? [Math.sin(yaw), Math.cos(yaw)] : [0, 0], kind, day: kind === "candle" && a[3] ? a[3] / 1000 : undefined });
    }
    lampCache.set(b, out);
    return out;
  }
  const wickCache = new WeakMap();
  function wicks(b) {
    if (!b || !b.anchors) return [];
    if (wickCache.has(b)) return wickCache.get(b);
    const out = [];
    for (const [name, a] of b.anchors) if (name.startsWith("wick-")) out.push({ name, p: [a[0] / 1000, a[1] / 1000, a[2] / 1000] });
    wickCache.set(b, out);
    return out;
  }
  function lampShare(light) {
    const y = light && light.sun ? light.sun[1] : 1;
    const t = Math.max(0, Math.min(1, (LAMP_LIT[0] - y) / (LAMP_LIT[0] - LAMP_LIT[1])));
    return t * t * (3 - 2 * t);
  }

  // a flame's flicker (0.7..1.1), its own phase from its seed
  // (weather, slice 4) `gutter` (0..1: the wind on the flames, Gale's): a
  // flame in the wind gutters, its light ducking and leaping
  function flicker(t, seed, gutter = 0) {
    const f = 0.9 + 0.09 * Math.sin(t * 10.7 + seed) + 0.06 * Math.sin(t * 23.3 + seed * 2.7) + 0.04 * Math.sin(t * 4.1 + seed * 0.7);
    if (!(gutter > 0)) return f;
    const g = Math.min(1, gutter), duck = Math.max(0, Math.sin(t * 6.1 + seed * 1.9) * Math.sin(t * 2.3 + seed));
    return Math.max(0.3, f + g * (0.22 * Math.sin(t * 17.3 + seed * 1.3) + 0.14 * Math.sin(t * 31.7 + seed * 3.1) - 0.45 * duck * duck));
  }
  let gutterNow = 0;
  const keyOf = (tag, p) => `${tag}:${Math.round(p[0] / GROUP)},${Math.round(p[1] / GROUP)},${Math.round(p[2] / GROUP)}`;
  const seedOf = (p) => (p[0] * 12.9898 + p[2] * 78.233 + p[1] * 3.1) % 6.283;
  function light(p, base, power, reach, t, tag, skip, kind, size) {
    const f = power * flicker(t, seedOf(p), gutterNow);
    return { p, color: [base[0] * f, base[1] * f, base[2] * f], power: power * (base[0] + base[1] + base[2]), reach, key: keyOf(tag, p), skip: skip === undefined ? null : skip, kind, size: size || SIZE[kind] || SIZE.torch };
  }

  function gather(F, b, t, extra, lampList, share, gutter = 0) {
    gutterNow = Math.max(0, Math.min(1, Number(gutter) || 0));
    const out = [];
    // the burning blocks, those near one another as one fire
    const groups = [];
    if (F && b) for (const { id, box, oil } of window.Fire.burning(F, b)) {
      const area = Math.max(0, (box[3] - box[0]) * (box[5] - box[2]));
      const power = Math.min(BLOCK.most, BLOCK.least + BLOCK.per * area) * (oil > 0 ? BLOCK.oil : 1);
      const p = [(box[0] + box[3]) / 2, box[4] + BLOCK_LIFT, (box[2] + box[5]) / 2];
      const g = groups.find((q) => Math.hypot(q.p[0] / q.w - p[0], q.p[1] / q.w - p[1], q.p[2] / q.w - p[2]) <= JOIN);
      if (g) { g.p[0] += p[0] * power; g.p[1] += p[1] * power; g.p[2] += p[2] * power; g.w += power; g.power += power; g.id = Math.min(g.id, id); } else groups.push({ p: p.map((v) => v * power), w: power, power, id });
    }
    for (const g of groups) {
      const p = [g.p[0] / g.w, g.p[1] / g.w, g.p[2] / g.w];
      out.push(light(p, FLAME, Math.min(2 * BLOCK.most, g.power), BLOCK.reach + Math.min(6, g.power), t, `b${g.id}`, null, "block", Math.min(SIZE.blockMost, SIZE.block + 0.05 * g.power)));
    }
    // the page's own: lit things, hot metal, bodies aflame (one light a body)
    const bodies = new Map();
    for (const e of extra || []) {
      if (e.light === "body") {
        const q = bodies.get(e.by) || { p: [0, 0, 0], n: 0, skip: e.skip };
        q.p[0] += e.p[0]; q.p[1] += e.p[1]; q.p[2] += e.p[2]; q.n++;
        bodies.set(e.by, q);
      } else if (e.light === "torch") out.push(light([e.p[0], e.p[1] + LIFT, e.p[2]], FLAME, TORCH.power, TORCH.reach, t, `t${e.skip}`, e.skip, "torch"));
      else if (e.light === "muzzle") {
        const f = MUZZLE.power * e.much;
        out.push({ p: e.p, color: MUZZLE_RGB.map((c) => c * f), power: f * 2.39, reach: MUZZLE.reach, key: e.key, skip: null, kind: "muzzle", size: SIZE.muzzle });
      } else if (e.light === "plasma") { // (modern guns: a plasma bolt lights what it passes, in its own colour)
        const f = PLASMA.power * (e.much || 1);
        out.push({ p: e.p, color: e.rgb.map((c) => (c / 255) * f), power: f * 2, reach: PLASMA.reach, key: e.key, skip: null, kind: "muzzle", size: SIZE.muzzle });
      } else if (e.light === "hot") out.push(light(e.p, HOT, HOT_METAL.power, HOT_METAL.reach, t, `h${e.skip}`, e.skip, "hot"));
    }
    for (const [by, q] of bodies) {
      const p = [q.p[0] / q.n, q.p[1] / q.n, q.p[2] / q.n];
      out.push(light(p, FLAME, BODY.power + BODY.per * q.n, BODY.reach, t, `a${by}`, q.skip, "body"));
    }
    // the place's lamps, by the hour (the candles day and night)
    for (const l of lampList || []) {
      if (l.kind === "brazier") out.push(light(l.p, FLAME, BRAZIER.power * Math.max(BRAZIER.day, share), BRAZIER.reach, t, l.name, null, "brazier"));
      else if (l.kind === "hearth") out.push(light(l.p, FLAME, HEARTH.power, HEARTH.reach, t, l.name, null, "hearth"));
      else if (l.kind === "candle") out.push(light(l.p, CANDLE_RGB, CANDLE.power * Math.max(l.day || CANDLE.day, share), CANDLE.reach, t, l.name, null, "candle"));
      else if (share > 0) out.push(light([l.p[0] + l.out[0] * LAMP.off, l.p[1], l.p[2] + l.out[1] * LAMP.off], FLAME, LAMP.power * share * (l.n || 1), l.reach || LAMP.reach, t, l.name, null, "lamp"));
      else continue;
      out[out.length - 1].key = l.name; // (a lamp never moves: its shadows kept whatever its flicker)
      if (l.cell) out[out.length - 1].noShadow = true; // (main.js nearLamps' cell of far lamps: one light for several, no shadow of its own)
    }
    return out.length > MOST ? out.slice(0, MOST) : out;
  }

  return { lamps, wicks, lampShare, gather, flicker, SIZE, FLAME, HOT, TORCH, LAMP, HOT_METAL, MUZZLE, MUZZLE_RGB, BODY, BLOCK, LAMP_LIT, CANDLE, CANDLE_RGB, BRAZIER, HEARTH };
})();
