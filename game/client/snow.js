// Weather, slice 3: snow (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 7), the browser's side. The snowfall's strength and the snow that
// lies are the grid's (Grid.snowOf, Grid.fallenOf, Grid.snowAt: the
// server's `snow` changes and its integer rules, the same for every page).
// This keeps what the page makes of it: the strength as drawn (eased), what
// the snow under feet does to a step, and the lines that deform it (feet,
// a body lying in it, a blow into it), sent to the server, which applies
// them to the grid for every page. One rule for both bodies.
//
//   Snow.DEFAULTS, Snow.knob(k, key, value) → whether it was one (`snow.*`
//     read by the browser: sight_m, mask_pm, shin_mm, slow_pm)
//   Snow.make() → S
//   Snow.frame(S, pm, dt) → S: the strength (per mille) now; `S.share` eases
//   Snow.sigma(S, k) → the falling snow's σ (1/m, Air.setFalling): at full
//     strength the air is seen through to about `sight_m`
//   Snow.overcast(S) → 0..1: the sky's cloud (Sky.at's weather.overcast)
//   Snow.underFoot(at, k) → { drag, packed } for Move's and Nav's step
//     (`at`: Grid.snowAt's, or null): its loose snow slows the stride (to
//     1 − slow_pm at shin depth and over), packed snow holds the feet less
//     (Move.grip's `packed`: its share of the depth)
//   Snow.mask(S, at, k) → the share of a noise's reach the snow takes (the
//     clone's ears): the snowfall's hush and the snow lying at the ear
//   Snow.foot(S, id, n, p, dir) → a `snowpress` line for foot n of body id
//     landing at p (m), the stride's way `dir` ([x, z]), or null
//   Snow.lying(S, id, from, to, now) → a `snowpress` line for a body lying
//     from `from` (its feet) to `to` (its head), each m, when it has moved
//     since its last print (a furrow as it is dragged), or null
//   Snow.shape(S, id, segs, sig, now) → (fix-ups) the `snowpress` lines of
//     a body lying in the snow, its own shape: one a segment ({ a, b (m),
//     hw (m, half its width) }: a limb, the trunk, the head), once the body
//     has lain still SETTLE_MS (`sig`, a point that moves with it, moving
//     under SETTLE_M a frame) and has moved BODY_MOVE since its last print;
//     [] otherwise
//   Snow.blow(S, id, at, dir, speed, blunt, now) → a `snowdig` line for a
//     weapon meeting the snow at `at` (m) going `dir` ([x, z]) at `speed`
//     m/s, or null (a bite every BLOW_GAP_MS a body)
//   Snow.facts(at) → { snow, packed } for a footfall's sound (m, 0..1)
//   Snow.settle(S, id, bones, fallen, open) → (fix-ups: snow on things)
//     0..1: the snow settled on body or thing `id` (a voxel's top each
//     covered at 1), from the snowfall (`fallen`: seconds of a full
//     snowfall, the page's S.fell) since it last moved: any of its bones' places
//     (`bones`, column-major matrices) SHAKE_M from where they were shakes
//     it all off; none while not `open` to the sky
//   Snow.view(S, ctx, w, h, dt, open, still, lit) → (fix-ups) the snow
//     settled on the view while you stand still, drawn on the HUD's canvas;
//     brushed off as you move
window.Snow = (() => {
  const DEFAULTS = Object.freeze({ sight_m: 25, mask: 0.4, shin: 0.4, slow: 0.45 });
  const KEYS = {
    "snow.sight_m": ["sight_m", (v) => Math.max(1, v / 1000)],
    "snow.mask_pm": ["mask", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "snow.shin_mm": ["shin", (v) => Math.max(0.01, v / 1e6)],
    "snow.slow_pm": ["slow", (v) => Math.max(0, Math.min(0.95, v / 1e6))],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  // (rendering and feel, not rules) how fast the drawn strength follows
  // the grid's (s); a foot's print (half its length and width, mm); a lying
  // body's (half its width, mm; m past its ends), and how far it moves
  // before it prints again (m); the snow a blow bites (its radius, mm, by
  // a blade or a blunt head) and the least speed that bites (m/s); the
  // least time between one body's bites (ms); the snow lying at the ear
  // that hushes all it can (m)
  const EASE_S = 4, FOOT_HL = 140, FOOT_HW = 60, BODY_HW = 220, BODY_PAST = 0.15, BODY_MOVE = 0.12;
  const BITE_BLADE = 70, BITE_BLUNT = 120, BITE_SPEED = 1.5, BLOW_GAP_MS = 120, HUSH_DEPTH = 0.2;

  function make() {
    return { pm: 0, share: 0, prints: new Map(), bites: new Map() };
  }
  function frame(S, pm, dt) {
    const t = Math.max(0, Math.min(0.25, Number(dt) || 0));
    S.pm = Math.max(0, Math.min(1000, Number(pm) || 0));
    const want = S.pm / 1000;
    S.share += (want - S.share) * Math.min(1, t / EASE_S);
    if (Math.abs(want - S.share) < 1e-3) S.share = want;
    return S;
  }
  const sigma = (S, k = DEFAULTS) => (S.share > 0 ? (S.share * 3) / k.sight_m : 0);
  const overcast = (S) => (S.share > 0 ? Math.min(1, 0.55 + 0.5 * Math.sqrt(S.share)) * Math.min(1, S.share * 8) : 0);
  function underFoot(at, k = DEFAULTS) {
    if (!at || !(at.depth > 0)) return { drag: 1, packed: 0 };
    return { drag: 1 - k.slow * Math.min(1, at.loose / k.shin), packed: Math.min(1, at.packed / at.depth) };
  }
  function mask(S, at, k = DEFAULTS) {
    const lying = at ? Math.min(1, at.depth / HUSH_DEPTH) : 0;
    return k.mask * Math.min(1, 0.6 * S.share + 0.6 * lying);
  }
  const mm = (v) => Math.round(v * 1000);
  const unit = (d) => {
    const n = Math.hypot(d[0], d[1]);
    return n > 1e-6 ? [Math.round((d[0] / n) * 1000), Math.round((d[1] / n) * 1000)] : [1000, 0];
  };
  function foot(S, id, n, p, dir) {
    if (!p) return null;
    S.prints.set(`${id}:${n}`, p.slice());
    const u = unit(dir || [1, 0]);
    return `snowpress ${mm(p[0])} ${mm(p[1])} ${mm(p[2])} ${u[0]} ${u[1]} ${FOOT_HL} ${FOOT_HW}`;
  }
  function lying(S, id, from, to, now) {
    if (!from || !to) return null;
    const key = `${id}:body`, was = S.prints.get(key);
    const mid = [(from[0] + to[0]) / 2, Math.min(from[1], to[1]), (from[2] + to[2]) / 2];
    if (was && Math.hypot(mid[0] - was[0], mid[2] - was[2]) < BODY_MOVE && now - was[3] < 4000) return null;
    S.prints.set(key, [mid[0], mid[1], mid[2], now]);
    const len = Math.hypot(to[0] - from[0], to[2] - from[2]), u = unit([to[0] - from[0], to[2] - from[2]]);
    const hl = Math.max(200, Math.min(1200, mm(len / 2 + BODY_PAST)));
    return `snowpress ${mm(mid[0])} ${mm(mid[1])} ${mm(mid[2])} ${u[0]} ${u[1]} ${hl} ${BODY_HW}`;
  }
  // (fix-ups) a body's own shape, pressed once it lies still
  const SETTLE_MS = 300, SETTLE_M = 0.02;
  function shape(S, id, segs, sig, now) {
    const key = `${id}:shape`, st = S.prints.get(key) || { sig: null, still: now, printed: null };
    S.prints.set(key, st);
    if (!sig) return [];
    if (!st.sig || Math.hypot(sig[0] - st.sig[0], sig[1] - st.sig[1], sig[2] - st.sig[2]) > SETTLE_M) st.still = now;
    st.sig = sig.slice();
    if (now - st.still < SETTLE_MS) return [];
    if (st.printed && Math.hypot(sig[0] - st.printed[0], sig[2] - st.printed[2]) < BODY_MOVE && Math.abs(sig[1] - st.printed[1]) < BODY_MOVE) return [];
    st.printed = sig.slice();
    const out = [];
    for (const g of segs) {
      const mid = [(g.a[0] + g.b[0]) / 2, Math.min(g.a[1], g.b[1]), (g.a[2] + g.b[2]) / 2];
      const len = Math.hypot(g.b[0] - g.a[0], g.b[2] - g.a[2]), u = unit([g.b[0] - g.a[0], g.b[2] - g.a[2]]);
      const hl = Math.max(20, Math.min(1200, mm(len / 2 + g.hw * 0.5))), hw = Math.max(20, Math.min(500, mm(g.hw)));
      out.push(`snowpress ${mm(mid[0])} ${mm(mid[1])} ${mm(mid[2])} ${u[0]} ${u[1]} ${hl} ${hw}`);
    }
    return out;
  }
  function blow(S, id, at, dir, speed, blunt, now) {
    if (!at || !(speed >= BITE_SPEED)) return null;
    if (now - (S.bites.get(id) ?? -Infinity) < BLOW_GAP_MS) return null;
    S.bites.set(id, now);
    const u = unit(dir || [1, 0]), pm = Math.max(100, Math.min(1000, Math.round((speed / 8) * 1000)));
    return `snowdig ${mm(at[0])} ${mm(at[1])} ${mm(at[2])} ${blunt ? BITE_BLUNT : BITE_BLADE} ${u[0]} ${u[1]} ${pm}`;
  }
  // (fix-ups) snow on things: seconds of a full snowfall that cover a
  // still thing's tops; how far a bone moves to shake it off (m); the most
  // bones looked at
  const CAP_S = 45, SHAKE_M = 0.04, CAP_BONES = 24;
  function settle(S, id, bones, fallen, open) {
    if (!S.caps) S.caps = new Map();
    let c = S.caps.get(id);
    const n = bones ? Math.min(CAP_BONES, Math.floor(bones.length / 16)) : 0;
    if (!c || c.at.length !== 3 * n) { c = { at: new Float32Array(3 * n), from: fallen }; for (let b = 0; b < n; b++) for (let k = 0; k < 3; k++) c.at[3 * b + k] = bones[16 * b + 12 + k]; S.caps.set(id, c); }
    let moved = false;
    for (let b = 0; b < n && !moved; b++) {
      const dx = bones[16 * b + 12] - c.at[3 * b], dy = bones[16 * b + 13] - c.at[3 * b + 1], dz = bones[16 * b + 14] - c.at[3 * b + 2];
      if (dx * dx + dy * dy + dz * dz > SHAKE_M * SHAKE_M) moved = true;
    }
    if (moved || !open || fallen < c.from) {
      for (let b = 0; b < n; b++) for (let k = 0; k < 3; k++) c.at[3 * b + k] = bones[16 * b + 12 + k];
      c.from = fallen;
      return 0;
    }
    return Math.min(1, (fallen - c.from) / CAP_S);
  }
  // (fix-ups) snow on the view: flakes stuck to it (a share of the screen
  // each, where, how big, how white), gathering at about VIEW_RATE a
  // second in a full snowfall while you stand still and are open to the
  // sky, at most VIEW_MOST; moving, they slide off in about VIEW_OFF s
  const VIEW_RATE = 4, VIEW_MOST = 90, VIEW_OFF = 0.35;
  function view(S, ctx, w, h, dt, open, still, lit) {
    if (!S.onView) S.onView = [];
    const v = S.onView, t = Math.max(0, Math.min(0.25, dt || 0));
    if (open && still && S.share > 0 && v.length < VIEW_MOST) {
      S.viewDue = (S.viewDue || 0) + t * VIEW_RATE * S.share;
      while (S.viewDue >= 1 && v.length < VIEW_MOST) {
        S.viewDue -= 1;
        // (more toward the top and the edges, as on a brow or a hood)
        const edge = Math.random() < 0.6, x = edge ? (Math.random() < 0.5 ? Math.random() * 0.18 : 1 - Math.random() * 0.18) : Math.random();
        const y = edge ? Math.random() : Math.random() * Math.random() * 0.35;
        v.push({ x, y, s: 3 + Math.floor(Math.random() * 4), a: 0, life: 1 });
      }
    }
    for (let i = v.length - 1; i >= 0; i--) {
      const f = v[i];
      if (still && open) f.a = Math.min(1, f.a + t * 2);
      else { f.life -= t / VIEW_OFF; f.y += t * 0.6; }
      if (f.life <= 0) v.splice(i, 1);
    }
    if (!v.length || !ctx) return;
    const shade = Math.round(150 + 105 * Math.max(0, Math.min(1, lit)));
    for (const f of v) {
      ctx.fillStyle = `rgba(${shade}, ${shade}, ${Math.min(255, shade + 8)}, ${(0.85 * f.a * Math.max(0, f.life)).toFixed(3)})`;
      const px = Math.round(f.x * w), py = Math.round(f.y * h);
      // (a flake of a few voxels: a square and a neighbour)
      ctx.fillRect(px, py, f.s, f.s);
      ctx.fillRect(px + f.s, py + (f.s >> 1), f.s >> 1, f.s >> 1);
    }
  }
  const facts = (at) => (at && at.depth > 0 ? { snow: at.depth, packed: Math.min(1, at.packed / at.depth) } : { snow: 0, packed: 0 });

  return { DEFAULTS, knob, make, frame, sigma, overcast, underFoot, mask, foot, lying, shape, blow, facts, settle, view, CAP_S };
})();
