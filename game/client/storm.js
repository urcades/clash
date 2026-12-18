// Lightning and thunder in the rain (Ed, 2026-12-17: "we need lightning and
// thunder for rainy weather"). The page's alone: no server lines and no
// server work. Each strike is worked out from the shared clock (Grid.timeOf:
// the server's steps, the same on every page) and the rain's strength
// (Grid.rainOf, the same on every page), so every page in a match sees the
// same flash at the same moment and hears its thunder after the same delay.
//
//   Storm.strikeIn(slot, pm) → the strike in that whole second of the shared
//     clock, or null: { t0 (s), dist (m), az (radians, toward it: x = cos,
//     z = sin), strokes, gap (s), seed }. None under MIN_PM of rain; more,
//     and nearer on average, the harder it rains.
//   Storm.flash(t, pm) → { glow (0..~1.5: the sky's light now), bolt (the
//     nearest strike drawn in the sky, or null) }
//   Storm.thunders(from, to, pm) → the strikes whose thunder reaches the ear
//     in (from, to] (s): the light's start plus the distance over sound's
//     speed
//   Storm.light(L, f) → Sky.at's light with the flash added: the ambient,
//     the sky's colours (the fog and the air take the ambient), and `bolt`
//     for the renderer (the heaven pass draws it). While the strike outshines
//     the sun or the moon it is the key light: from its direction, low for a
//     far one, high for a near one, with the key light's shadows.
window.Storm = (() => {
  const MIN_PM = 150; // rain (per mille) under which there is no lightning
  const EVERY_S = 11; // s between strikes on average in the heaviest rain
  const NEAR_M = 250, FAR_M = 9000; // the nearest and farthest strikes (m), spread evenly per doubling
  const SOUND_M_S = 343;
  const BOLT_M = 6000; // farther than this, a strike only lights the clouds
  const CLOUD_M = 1400; // the cloud base the bolt comes down from (m)
  const LAST_S = 1.2; // a flash's longest (s)
  const COLOR = [0.78, 0.84, 1.0];
  const KEY = 2.4; // the strike's key light at glow 1 (the noon sun is 0.62)
  const KEY_MID = 0.35; // the height on the channel its light seems to come from (share of the cloud base)
  const KEY_LOW = 0.07; // radians: the lowest the strike's light comes in

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  // a fixed hash of a whole second and a salt → 0..1
  function hash(n, salt) {
    let h = (Math.imul(n | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca77)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const share = (pm) => clamp01(((Number(pm) || 0) - MIN_PM) / (1000 - MIN_PM));

  function strikeIn(slot, pm) {
    const s = share(pm);
    if (!(s > 0)) return null;
    // (light rain: a far rumble every minute or two; the heaviest: every EVERY_S s, nearer)
    const chance = (s * s * 0.7 + s * 0.3) / EVERY_S;
    if (hash(slot, 1) >= chance) return null;
    const near = Math.pow(hash(slot, 3), 0.7 + 0.4 * s); // (harder rain: nearer)
    const dist = NEAR_M * Math.pow(FAR_M / NEAR_M, near);
    const strokes = 1 + Math.floor(hash(slot, 5) * 4);
    return { slot, t0: slot + hash(slot, 2) * 0.8, dist, az: hash(slot, 4) * Math.PI * 2, strokes, gap: 0.05 + hash(slot, 6) * 0.09, seed: Math.floor(hash(slot, 7) * 1000) };
  }
  // the light of strike `s` at `t`: each stroke a sharp peak dying fast, a
  // faint glow before the first (the leader), weaker the farther
  function envelope(s, t) {
    const a = t - s.t0;
    if (a < -0.06 || a > LAST_S) return 0;
    let e = a < 0 ? 0.08 * (1 + a / 0.06) : 0;
    for (let i = 0; i < s.strokes; i++) {
      const b = a - i * s.gap * (1 + 0.6 * i);
      if (b >= 0) e = Math.max(e, (i === 0 ? 1 : 0.55 + 0.35 * hash(s.slot, 10 + i)) * Math.exp(-b / (i === s.strokes - 1 ? 0.12 : 0.04)));
    }
    return e * Math.min(1.5, Math.pow(1500 / s.dist, 0.6));
  }
  function flash(t, pm) {
    if (!(share(pm) > 0) || !Number.isFinite(t)) return { glow: 0, bolt: null, key: null };
    let glow = 0, bolt = null, key = null;
    for (let slot = Math.floor(t - LAST_S) - 1; slot <= Math.floor(t); slot++) {
      const s = strikeIn(slot, pm);
      if (!s) continue;
      const e = envelope(s, t);
      if (!(e > 0.005)) continue;
      if (e > glow) key = { az: s.az, dist: s.dist, e };
      glow = Math.max(glow, e);
      if (s.dist <= BOLT_M && t >= s.t0 && (!bolt || s.dist < bolt.dist)) bolt = { az: s.az, top: Math.atan2(CLOUD_M, s.dist), seed: s.seed, glow: Math.min(1, e * 1.5), dist: s.dist };
    }
    return { glow, bolt, key };
  }
  function thunders(from, to, pm) {
    const out = [];
    if (!(share(pm) > 0) || !(to > from) || to - from > 2) return out; // (a long gap, a hidden page: no backlog)
    const most = FAR_M / SOUND_M_S + 1;
    for (let slot = Math.floor(from - most); slot <= Math.floor(to); slot++) {
      const s = strikeIn(slot, pm);
      if (!s) continue;
      const at = s.t0 + s.dist / SOUND_M_S;
      if (at > from && at <= to) out.push(s);
    }
    return out;
  }
  function light(L, f) {
    if (!L || !f || !(f.glow > 0.005)) return L;
    const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const dark = 1 - clamp01(lum(L.sky) / 0.5); // (by day a flash shows less)
    const g = f.glow * (0.3 + 0.7 * dark);
    const plus = (c, k) => [c[0] + COLOR[0] * g * k, c[1] + COLOR[1] * g * k, c[2] + COLOR[2] * g * k];
    const out = { ...L, sky: plus(L.sky, 0.9), ground: plus(L.ground, 0.25), zenith: plus(L.zenith, 0.55), horizon: plus(L.horizon, 0.45), bolt: f.bolt };
    // (Ed, 2026-12-18: "like mini, thin suns") the strike is the key light
    // while it outshines the sun or the moon: from its channel's bright
    // middle, low over a far one, so it rakes through arches and windows
    // and throws hard shadows (the key light's cascades, and the air's
    // shafts). Its colour is not dimmed by the overcast: it is under the
    // clouds.
    const k = f.key;
    if (k) {
      const kg = k.e * KEY * (0.4 + 0.6 * dark);
      const color = [COLOR[0] * kg, COLOR[1] * kg, COLOR[2] * kg];
      if (lum(color) > lum(L.color)) {
        const up = Math.max(KEY_LOW, Math.atan2(CLOUD_M * KEY_MID, k.dist));
        const c = Math.cos(up);
        out.key = [Math.cos(k.az) * c, Math.sin(up), Math.sin(k.az) * c];
        out.color = color;
      }
    }
    return out;
  }
  return { MIN_PM, SOUND_M_S, hash, strikeIn, flash, thunders, light };
})();
