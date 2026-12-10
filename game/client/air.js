// The air (weather and light, slice L3): how thick it is, where. Pure. The
// one measure of what hangs in the air between an eye and a thing: fog,
// falling rain and snow, the rooms' smoke and a fire's own plume. The
// renderer scatters light in it (Render's `frame.air`: shafts of the sun
// or the moon, a torch's halo, a fire's glow in its smoke) and fades what
// is far by it; slice L4's sight (and the clone's Senses) is to read it by
// `through`, so what you see and what the clone sees cannot drift apart.
//
// Thickness is an extinction coefficient, σ (1/m): over a path of length
// d through even air a thing keeps exp(−σ d) of itself. Air of σ is seen
// through to about 3 / σ metres (a thing keeps 5 %): `farSeen`. Each part
// also scatters some of what it takes (its albedo): fog, rain and snow
// nearly all, smoke little (it is dark).
//
//   Air.make() → A: clear air (σ 0 everywhere)
//   Air.setFog(A, amount) → A: fog, 0 none .. 1 (a few metres): its
//     density (slice 5: the grid's fog, Fog.amount)
//   Air.setFogShape(A, shape, eye) → A: (weather, slice 5) how the fog lies
//     (Fog.shape: { y0, tall, aloft, base, bank, scale, banks, wisp }; null:
//     even, as before): thickest over the low ground at y0, thinning
//     upward (1/e each `tall` m) to `aloft` of it, `base` of it outside the
//     banks; each bank ({ x, y, z, rx, ry, w }) adds `bank` × w at its heart,
//     its grain drifting by `wisp`; all × `scale` (the wind's thinning). `eye`
//     (m): where the even part (Air.even) is taken
//   Air.setFalling(A, kind, sigma) → A: what falls ("rain", "snow"), its
//     σ (1/m; 0 none): slices 2 and 3 add their density here
//   Air.setSmoke(A, F, b, lights, eye) → A: the rooms' smoke (Fire's
//     `smoke` frame, room → per mille, over the plan's room boxes) and a
//     plume over each burning block (FireLight's lights of kind "block"),
//     the nearest MOST_BOXES and MOST_PLUMES to `eye` within SEEN m
//   Air.even(A) → the σ of the even part (fog and what falls; 1/m; slice
//     5: the fog's as at the eye)
//   Air.at(A, p) → { t, s }: σ at p (m), what it takes (t) and what it
//     scatters (s), both 1/m: the shaders' `airAt`, the same steps
//   Air.through(A, a, b, steps) → 0..1: how much of a thing at b an eye at
//     a sees through the air (exp of −∫σ, stepped; 1 in clear air)
//   Air.farSeen(A, p) → metres an eye at p sees through to (Infinity clear)
//   Air.active(A) → whether there is anything in the air (no: drawn as
//     before, the renderer's pass skipped)
//   Air.GLSL: the shaders' `airAt(p)` (vec2: t, s) and its uniforms;
//     (deathmatch, slice 6c) `airAtSome(p, plumes)`: the same with only
//     the plumes whose bits are set (the rest left out);
//   Air.uniforms(A) → what they are set to ({ even, boxes, boxCount,
//     plumes, plumeCount })
window.Air = (() => {
  const FOG_FAR = 1000; // m: seen through at the least fog (amount just over 0)
  const FOG_NEAR = 4; // m: seen through at the most (amount 1)
  const SMOKE_SIGMA = 1.2; // 1/m: a room full of smoke (per mille 1000)
  const SMOKE_ALBEDO = 0.5; // the share of what smoke takes that it scatters
  const PLUME_SIGMA = 2.5; // 1/m: a plume's heart over a full fire
  const PLUME_POWER = 6; // a fire's light power (FireLight's `power`: a brazier's about 3) at which its plume is full
  const PLUME_TALL = 3.2; // m: a plume rises this far over the flame's light
  const PLUME_WIDE = [0.3, 0.3]; // m: its radius at the flame, and the more per metre up
  const MOST_BOXES = 6, MOST_PLUMES = 8; // the most the shaders take
  const SEEN = 40; // m: smoke further from the eye than this is left out (so a far fire costs no pass)
  const LEAST = 1e-4; // 1/m: thinner than this is clear
  // (weather, slice 5) the fog's lie: the most banks the shaders take; how
  // much thicker it is under the low ground at the most (×); its grain (1/m
  // along x and z, and its depth: 1 ± this)
  const MOST_BANKS = 6, LOW_MOST = 1.6, WISP = [0.41, 0.33], WISP_DEPTH = 0.3;

  const make = () => ({ fog: 0, fogAmount: 0, fogShape: null, fogEye: 0, falling: { rain: 0, snow: 0 }, boxes: [], plumes: [], lean: [0, 0] });
  // (weather, slice 4) how far the plumes lean downwind, a metre up (m: Gale.lean)
  function setLean(A, lean) { A.lean = lean && Number.isFinite(lean[0]) && Number.isFinite(lean[1]) ? [lean[0], lean[1]] : [0, 0]; return A; }

  function setFog(A, amount) {
    const a = Math.max(0, Math.min(1, Number(amount) || 0));
    A.fogAmount = a;
    A.fog = a > 0 ? 3 / (FOG_FAR * Math.pow(FOG_NEAR / FOG_FAR, a)) : 0;
    return A;
  }
  // (slice 5) the fog's σ at p: its density × its lie there
  function fogAt(A, p) {
    if (!(A.fog > 0)) return 0;
    const S = A.fogShape;
    if (!S) return A.fog;
    const low = Math.min(LOW_MOST, Math.exp(-(p[1] - S.y0) / S.tall));
    let b = 0;
    for (let i = 0; i < S.banks.length && i < MOST_BANKS; i++) {
      const q = S.banks[i];
      if (!(q.w > 0)) continue;
      const dx = (p[0] - q.x) / q.rx, dz = (p[2] - q.z) / q.rx, dy = Math.max(0, p[1] - q.y) / q.ry;
      b += q.w * Math.exp(-(dx * dx + dz * dz + dy * dy));
    }
    const wisp = 1 + WISP_DEPTH * Math.sin(WISP[0] * (p[0] - S.wisp[0])) * Math.sin(WISP[1] * (p[2] - S.wisp[1]));
    return A.fog * S.scale * (S.base * (S.aloft + (1 - S.aloft) * low) + S.bank * b * wisp);
  }
  function setFogShape(A, shape, eye) {
    A.fogShape = shape || null;
    A.fogEye = A.fogShape ? fogAt(A, eye || [0, 0, 0]) : A.fog;
    return A;
  }
  function setFalling(A, kind, sigma) {
    A.falling[kind] = Math.max(0, Number(sigma) || 0);
    return A;
  }
  function falling(A) {
    let s = 0;
    for (const k in A.falling) s += A.falling[k];
    return s;
  }
  const even = (A) => falling(A) + (A.fogShape ? A.fogEye : A.fog);

  function setSmoke(A, F, b, lights, eye) {
    const e = eye || [0, 0, 0];
    const boxes = [], rooms = (b && b.plan && b.plan.rooms) || [];
    if (F && F.smoke) for (const [i, pm] of F.smoke) {
      const r = rooms[i];
      if (!r || !(pm > 0)) continue;
      const box = r.box.map((v) => v / 1000);
      const dx = Math.max(box[0] - e[0], 0, e[0] - box[3]), dy = Math.max(box[1] - e[1], 0, e[1] - box[4]), dz = Math.max(box[2] - e[2], 0, e[2] - box[5]);
      boxes.push({ box, sigma: SMOKE_SIGMA * Math.min(1, pm / 1000), d: Math.hypot(dx, dy, dz) });
    }
    boxes.sort((x, y) => x.d - y.d);
    while (boxes.length && boxes[boxes.length - 1].d > SEEN) boxes.pop();
    A.boxes = boxes.slice(0, MOST_BOXES);
    const plumes = [];
    for (const l of lights || []) {
      if (l.kind !== "block") continue;
      plumes.push({ p: l.p, sigma: PLUME_SIGMA * Math.min(1, l.power / PLUME_POWER), d: Math.hypot(l.p[0] - e[0], l.p[1] - e[1], l.p[2] - e[2]) });
    }
    plumes.sort((x, y) => x.d - y.d);
    while (plumes.length && plumes[plumes.length - 1].d > SEEN) plumes.pop();
    A.plumes = plumes.slice(0, MOST_PLUMES);
    return A;
  }

  // a plume's σ at p: a soft column over its base, widening and thinning up
  function plumeAt(q, p, L = [0, 0]) {
    const h = p[1] - q.p[1];
    if (h < -0.3 || h > PLUME_TALL) return 0;
    const w = PLUME_WIDE[0] + PLUME_WIDE[1] * Math.max(h, 0);
    const r2 = ((p[0] - q.p[0] - L[0] * Math.max(h, 0)) ** 2 + (p[2] - q.p[2] - L[1] * Math.max(h, 0)) ** 2) / (w * w);
    const up = Math.min(1, (h + 0.3) / 0.4) * (1 - h / PLUME_TALL);
    return q.sigma * Math.exp(-r2) * up * (PLUME_WIDE[0] / w);
  }
  function at(A, p) {
    const ev = falling(A) + fogAt(A, p);
    let smoke = 0;
    for (const { box, sigma } of A.boxes) if (p[0] >= box[0] && p[0] <= box[3] && p[1] >= box[1] && p[1] <= box[4] && p[2] >= box[2] && p[2] <= box[5]) smoke += sigma;
    for (const q of A.plumes) smoke += plumeAt(q, p, A.lean);
    return { t: ev + smoke, s: ev + smoke * SMOKE_ALBEDO };
  }
  function through(A, a, b, steps = 16) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (!(d > 0)) return 1;
    let tau = 0;
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps;
      tau += at(A, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]).t;
    }
    return Math.exp((-tau * d) / steps);
  }
  function farSeen(A, p) {
    const t = at(A, p).t;
    return t > LEAST ? 3 / t : Infinity;
  }
  const active = (A) => !!A && (even(A) > LEAST || A.fog > LEAST || A.boxes.length > 0 || A.plumes.length > 0);

  // the shaders' part: the same steps as `at`
  const GLSL = `uniform highp float uAirEvenS; // the even part's σ (1/m): fog and what falls, the fog's as at the eye
uniform highp float uAirFall; // (weather, slice 5) what falls (σ, 1/m)
uniform highp vec4 uAirFog; // (slice 5) the fog: its σ × scale (1/m), its low ground (m), 1 / tall (1/m), aloft
uniform highp vec2 uAirFogMix; // (slice 5) base, bank
uniform highp vec4 uAirBank[${2 * MOST_BANKS}]; // (slice 5) the banks: middle (xyz) and w, then 1/rx, 1/ry, the grain's drift (xz)
uniform int uAirBanks;
uniform highp vec4 uAirBox[${2 * MOST_BOXES}]; // the smoky rooms: lo (xyz) and σ (w), then hi (xyz)
uniform int uAirBoxes;
uniform highp vec4 uAirPlume[${MOST_PLUMES}]; // the plumes: the flame's light (xyz) and the heart's σ (w)
uniform int uAirPlumes;
uniform highp vec2 uAirLean; // (weather, slice 4) the plumes' lean downwind, a metre up (m)
highp float fogAt(highp vec3 p) {
  if (!(uAirFog.x > 0.0)) return 0.0;
  highp float low = min(${LOW_MOST.toFixed(2)}, exp(-(p.y - uAirFog.y) * uAirFog.z));
  highp float b = 0.0;
  for (int i = 0; i < ${MOST_BANKS}; i++) {
    if (i >= uAirBanks) break;
    highp vec4 q = uAirBank[2 * i], r = uAirBank[2 * i + 1];
    highp vec3 e = vec3((p.x - q.x) * r.x, max(0.0, p.y - q.y) * r.y, (p.z - q.z) * r.x);
    b += q.w * exp(-dot(e, e));
  }
  highp float wisp = 1.0 + ${WISP_DEPTH.toFixed(2)} * sin(${WISP[0].toFixed(2)} * (p.x - uAirBank[1].z)) * sin(${WISP[1].toFixed(2)} * (p.z - uAirBank[1].w));
  return uAirFog.x * (uAirFogMix.x * (uAirFog.w + (1.0 - uAirFog.w) * low) + uAirFogMix.y * b * wisp);
}
// the air at p (what it takes, what it scatters); (deathmatch, slice 6c)
// only the plumes whose bits are set in \`plumes\` are summed (those a ray
// passes near: the air's pass); airAt sums them all
highp vec2 airAtSome(highp vec3 p, int plumes) {
  highp float smoke = 0.0;
  for (int i = 0; i < ${MOST_BOXES}; i++) {
    if (i >= uAirBoxes) break;
    highp vec3 lo = uAirBox[2 * i].xyz, hi = uAirBox[2 * i + 1].xyz;
    if (all(greaterThanEqual(p, lo)) && all(lessThanEqual(p, hi))) smoke += uAirBox[2 * i].w;
  }
  for (int i = 0; i < ${MOST_PLUMES}; i++) {
    if (i >= uAirPlumes) break;
    if ((plumes & (1 << i)) == 0) continue;
    highp vec4 q = uAirPlume[i];
    highp float h = p.y - q.y;
    if (h < -0.3 || h > ${PLUME_TALL.toFixed(2)}) continue;
    highp float w = ${PLUME_WIDE[0].toFixed(2)} + ${PLUME_WIDE[1].toFixed(2)} * max(h, 0.0);
    highp vec2 dxz = p.xz - q.xz - uAirLean * max(h, 0.0);
    highp float r2 = dot(dxz, dxz) / (w * w);
    highp float up = min(1.0, (h + 0.3) / 0.4) * (1.0 - h / ${PLUME_TALL.toFixed(2)});
    smoke += q.w * exp(-r2) * up * (${PLUME_WIDE[0].toFixed(2)} / w);
  }
  highp float ev = uAirFall + fogAt(p);
  return vec2(ev + smoke, ev + smoke * ${SMOKE_ALBEDO.toFixed(2)});
}
highp vec2 airAt(highp vec3 p) { return airAtSome(p, -1); }
`;
  function uniforms(A) {
    const boxes = new Float32Array(8 * MOST_BOXES), plumes = new Float32Array(4 * MOST_PLUMES);
    A.boxes.forEach(({ box, sigma }, i) => boxes.set([box[0], box[1], box[2], sigma, box[3], box[4], box[5], 0], 8 * i));
    A.plumes.forEach(({ p, sigma }, i) => plumes.set([p[0], p[1], p[2], sigma], 4 * i));
    // (slice 5) the fog: even (no shape) is a base of 1 everywhere
    const S = A.fogShape, banks = new Float32Array(8 * MOST_BANKS);
    const fog = S ? [A.fog * S.scale, S.y0, 1 / S.tall, S.aloft] : [A.fog, 0, 0, 1], fogMix = S ? [S.base, S.bank] : [1, 0];
    let bankCount = 0;
    if (S) for (const q of S.banks) {
      if (bankCount >= MOST_BANKS) break;
      banks.set([q.x, q.y, q.z, q.w, 1 / q.rx, 1 / q.ry, 0, 0], 8 * bankCount++);
    }
    // (the grain's drift rides in the first bank's spare pair)
    if (S) { banks[6] = S.wisp[0]; banks[7] = S.wisp[1]; }
    return { even: even(A), fall: falling(A), fog, fogMix, banks, bankCount, boxes, boxCount: A.boxes.length, plumes, plumeCount: A.plumes.length, lean: A.lean || [0, 0] };
  }

  return { setLean, make, setFog, setFogShape, fogAt, setFalling, setSmoke, even, at, through, farSeen, active, GLSL, uniforms, FOG_FAR, FOG_NEAR, SMOKE_SIGMA, SMOKE_ALBEDO, PLUME_SIGMA, PLUME_TALL, MOST_BOXES, MOST_PLUMES, MOST_BANKS };
})();
