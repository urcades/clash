// Firearms (ranged, part 3, slice 1: the pistol and the round in a body;
// the design is docs/superpowers/specs/2026-12-07-ranged-part-3-design.md,
// section 6). Pure functions of their arguments; main.js keeps the state.
//
// - The things: a gun is a weapon row with a `guns` row in the arms frame
//   (its round, muzzle speed mm/s, magazine, spares, cycle ms and kick
//   mrad: game/src/gun.rs GUNS). Its rounds are real items (ids from
//   FIRST), in the gun's slots as a quiver's arrows: the `floor` frame's
//   `arrows` block names each `quiver` with the gun as its bow; slots under
//   `mag` are loaded, the rest its spares.
// - Firing: a press of the gun hand's button fires the first loaded round
//   (`fire 1 <round> <from> <dir> <velocity>`), at the gun's cycle at most.
//   The round flies as an arrow does (Bow.fly), its own mass and drag, and
//   meets bodies and the room by the bow's tests.
// - Recoil (the gun sets the kick, the body the control): each shot throws
//   the look up by kick_mrad × the default body's muscle over the body's,
//   more with one hand than two, and a little aside; it settles back over
//   SETTLE_MS × the same share (recoil, kickAt).
// - Reload: E held with the gun in hand and room in the magazine and spare
//   rounds, gun.reload_ms (`reload 1 0`, `reload 1 1`, `reload 1 2` to
//   stop); the ring shows it.
// - The pose: the gun arm straight out along the look at the eye line, the
//   hand laid along the look so the gun points where the eye does (pose).
window.Gun = (() => {
  const FIRST = 1 << 23;
  // the speed the drag knob is stated for: an arrow's REF_KG; a round's
  // drag is its own mass's by the same rule, × ROUND_DRAG (a small,
  // dense, pointed slug keeps its speed better for its mass than a
  // fletched shaft)
  const ROUND_DRAG = 0.25;
  // the look's kick: how far aside, as a share of up; how long it settles
  // (ms, for the default body with one hand); two hands × TWO_HANDS
  const ASIDE = 0.25, SETTLE_MS = 260, TWO_HANDS = 0.55;
  // the gun arm reaches this share of its length; the muzzle sits this far
  // under the eye line (m), the palm this far ahead of the eye at most
  const REACH_SHARE = 0.92, BELOW_EYE = 0.07;
  // the tracer: its length (m), how long it fades once the round stops (ms)
  const TRACER_M = 3, TRACER_MS = 80;
  const TRACER_RGB = [255, 232, 170];
  // the muzzle flash, ms
  const FLASH_MS = 45;

  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  function knobs(values) {
    const v = values || {};
    return {
      reloadMs: num(v["gun.reload_ms"], 2000000) / 1000,
      // (slice 2) J a mm for each kg/m³, by class; the ricochet's cosine and keep
      mm: { earth: num(v["shot.earth_mj"], 6000) / 1e6, timber: num(v["shot.timber_mj"], 6000) / 1e6, stone: num(v["shot.stone_mj"], 20000) / 1e6 },
      ricochetCos: num(v["shot.ricochet_cos_pm"], 340) / 1000,
      ricochetKeep: num(v["shot.ricochet_keep_pm"], 600) / 1000,
    };
  }

  // ---- (slice 2) rounds and the place ----
  // A round at `p` (m) moving `v` (m/s), `kg`, met a block (box `lo`..`hi`,
  // m; `normal` out of the face it met; its material's class and density)
  // with knobs `k` (knobs()): what it does.
  //  - stone (or iron) met at a glancing angle (the flight's cosine with the
  //    normal at most k.ricochetCos): it ricochets, mirrored off the face,
  //    keeping k.ricochetKeep of its speed: { kind: "ricochet", v }
  //  - else it bores in, spending k.mm[class] × density J a millimetre
  //    (Gun's knob, as the server's matter::round_mj_per_mm): with energy
  //    left past the block's far side it goes through, slowed to what is
  //    left, out of the face it leaves by (`exit`, `exitFace` 0..5 as
  //    Paint's: +x −x +y −y +z −z): { kind: "through", v, exit, exitFace,
  //    bored }; else it stops in it: { kind: "stop", bored } (m bored).
  // `face` is the face it met (0..5).
  function meetBlock(p, v, kg, lo, hi, normal, cls, density, k) {
    const sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((c) => c / sp);
    const axis = Math.abs(normal[0]) > 0.5 ? 0 : Math.abs(normal[1]) > 0.5 ? 1 : 2;
    const face = 2 * axis + (normal[axis] > 0 ? 0 : 1);
    const cos = -(d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2]);
    if (cls !== "timber" && cls !== "earth" && cos <= k.ricochetCos) {
      const dn = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
      return { kind: "ricochet", face, v: v.map((c, i) => (c - 2 * dn * normal[i]) * k.ricochetKeep) };
    }
    const perM = (k.mm[cls] ?? k.mm.stone) * Math.max(0, density) * 1000; // J a metre
    const energy = 0.5 * kg * sp * sp;
    // how far to its far side along d (the slab's nearest exit)
    let far = Infinity, exitAxis = axis;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) continue;
      const t = ((d[a] > 0 ? hi[a] : lo[a]) - p[a]) / d[a];
      if (t < far) { far = t; exitAxis = a; }
    }
    far = Math.max(0, far);
    if (!(perM > 0)) return { kind: "stop", face, bored: 0 };
    const bored = energy / perM;
    if (bored <= far) return { kind: "stop", face, bored };
    const left = Math.sqrt(Math.max(0, 1 - (far * perM) / energy));
    return { kind: "through", face, v: v.map((c) => c * left), exit: p.map((c, i) => c + d[i] * far), exitFace: 2 * exitAxis + (d[exitAxis] > 0 ? 0 : 1), bored: far };
  }

  // ---- bites (Ed, 2026-12-18: bullets that really bite into walls) ----
  // A round that bores into a block carves a crater out of its face, in
  // the 20 mm cells the paint uses: how deep and how wide by what it bored
  // (meetBlock's `bored`, from its energy and the material) and the round's
  // calibre. Stone spalls a cone round a narrow tunnel (a pistol a 3 × 3
  // chip a cell deep, a rifle a 7 × 7 crater, a sniper's 11 × 11 and 16
  // cells deep); timber takes a clean hole a cell wide with splinters at
  // its lip; earth a hole with a soft puff round it; an energy bolt a wide,
  // shallow seared bowl. `pen` is how deep the round went square to the
  // face (mm), `seed` makes the ragged edge the same on every page.
  // Returns [[du, dv, mm], ...]: cells round the one it met and how deep
  // each is cut (the round's own cell first, `pen` deep).
  const CAL_MM = { round: 9, "heavy-round": 9, "rifle-round": 7, pellet: 8, "carbine-round": 6, "sniper-round": 13, "cannon-round": 12, slug: 18, cell: 30, overcharge: 60 };
  const BITE_CELL = 20, BITE_MOUTH_MM = 110;
  function biteRand(seed, i) {
    let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function biteShape(boredMm, pen, cls, weapon, seed) {
    const cal = CAL_MM[weapon] ?? 9, out = [[0, 0, pen]];
    if (!(pen > 1)) return out;
    const seared = sears(weapon);
    const R = seared ? cal + 10 + 0.3 * pen
      : cls === "timber" ? (cal >= 12 || boredMm > 200 ? 24 : 0)
      : cls === "earth" ? 30
      : Math.min(BITE_MOUTH_MM, 25 + 0.6 * boredMm);
    const n = Math.ceil(R / BITE_CELL);
    let i = 0;
    for (let du = -n; du <= n; du++) for (let dv = -n; dv <= n; dv++) {
      if (!du && !dv) continue;
      const r = BITE_CELL * Math.hypot(du, dv), j = biteRand(seed, i++);
      if (r > R * (0.8 + 0.4 * j)) continue;
      const x = Math.max(0, 1 - r / R);
      let mm;
      if (seared) mm = Math.max(3, pen * (1 - (r / R) ** 2));
      else if (cls === "timber") mm = Math.min(pen, 6 + 8 * j);
      else if (cls === "earth") mm = Math.min(pen * 0.3, 25) * (0.6 + 0.8 * j);
      else mm = Math.max(pen * x ** 1.5, Math.min(pen, 4 + 0.08 * boredMm) * (1 - (r / R) ** 2)) * (0.6 + 0.8 * j);
      if (mm >= 2) out.push([du, dv, Math.min(pen, mm)]);
    }
    return out;
  }
  // The far face's crater when a round came near or out of it (stone
  // spalls off the back, a scab wider than the way in; timber splinters
  // out): `left` mm of the block beyond where it stopped (0 when through).
  function exitShape(boredMm, left, cls, weapon, seed) {
    if (sears(weapon) || cls === "earth") return left > 0 ? [] : [[0, 0, 1e9]];
    const through = !(left > 0);
    if (cls === "timber") {
      if (!through) return [];
      const out = [[0, 0, 1e9]];
      let i = 0;
      for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) if (du || dv) { const j = biteRand(seed, 100 + i++); if (j < 0.75) out.push([du, dv, 8 + 22 * j]); }
      return out;
    }
    // stone: a scab only where what is left is thinner than the round bored
    if (!through && left >= boredMm) return [];
    const R = Math.min(BITE_MOUTH_MM * 1.4, 1.4 * (25 + 0.6 * boredMm)), n = Math.ceil(R / BITE_CELL);
    const deep = through ? Math.max(10, 0.4 * boredMm) : Math.max(4, 0.5 * (boredMm - left));
    const out = [[0, 0, through ? 1e9 : deep]];
    let i = 0;
    for (let du = -n; du <= n; du++) for (let dv = -n; dv <= n; dv++) {
      if (!du && !dv) continue;
      const r = BITE_CELL * Math.hypot(du, dv), j = biteRand(seed, 200 + i++);
      if (r > R * (0.75 + 0.5 * j)) continue;
      const mm = deep * Math.max(0, 1 - r / R) * (0.5 + j);
      if (mm >= 2) out.push([du, dv, mm]);
    }
    return out;
  }

  // Debris: chips, dust and splinters thrown off where a round meets the
  // place, and sparks off a ricochet; drawn as the blood's drops are (a
  // small cube each, by shade: Render's drop shades 5 stone, 6 timber,
  // 7 earth, 8 a spark). They fly under gravity and are gone after their
  // life, or on reaching the ground under where they were thrown.
  // (shellshock: 9 a chip of power armour's black ceramic, 10 a tuft of its gold aramid)
  // (modern guns: 11-13 plasma sparks, green, red, blue; 14-17 a seared
  // gib, glowing white-hot, cooling through orange and red to char)
  // (expressive gibs, Ed 2026-12-17: 18 a wet pink-grey loop of gut, 19 a
  // dark red lump of liver, heart or lung, torn from an opened core; they
  // tumble out heavy and lie where they land a long while; 20 a purple
  // lump of liver or spleen, 21 grey-pink brain; all four pop underfoot,
  // Gun.squash; 22 a torn scrap of flesh, small, what a pop leaves)
  const DEBRIS_MAX = 1200, DEBRIS_S = [3, 3, 1.2, 0.25, 4, 2.5, 0.35, 0.35, 0.35, 4.5, 4.5, 4.5, 4.5, 30, 30, 30, 30, 12]; // (s: chips and splinters lie a while) (wall spatter: the embers 14..17 had five lives, so gut 18 lay only 4.5 s)
  const SHADE = { stone: 5, timber: 6, earth: 7, spark: 8, ceramic: 9, fibre: 10, "plasma-green": 11, "plasma-red": 12, "plasma-blue": 13, ember: 14, gut: 18, offal: 19, purple: 20, brain: 21, scrap: 22 };
  const GIB_FIRST = 18, GIB_LAST = 21; // (the gibs that pop)
  const EMBER = 14, EMBER_STEPS = 4; // (a gib cools through shades 14..17, the last 40% of its life as char)
  function debrisNew() {
    return { count: 0, next: 0, fresh: false, pos: new Float32Array(3 * DEBRIS_MAX), vel: new Float32Array(3 * DEBRIS_MAX), age: new Float32Array(DEBRIS_MAX), life: new Float32Array(DEBRIS_MAX), floor: new Float32Array(DEBRIS_MAX), shades: new Uint8Array(DEBRIS_MAX), rnd: 0x2545f491 };
  }
  const rand = (st) => { st.rnd ^= st.rnd << 13; st.rnd ^= st.rnd >>> 17; st.rnd ^= st.rnd << 5; return (st.rnd >>> 0) / 4294967296; };
  // `n` bits of `kind` (stone, timber, earth, spark) thrown from `p` about
  // unit `d` at up to `speed` m/s, spread `spread` (share of the speed),
  // resting at `floor` (m: the ground under them, or −∞).
  function throwDebris(st, kind, p, d, n, speed, spread, floor = -Infinity) {
    const shade = SHADE[kind] ?? 5, life = DEBRIS_S[shade - 5] ?? 1;
    for (let c = 0; c < n; c++) {
      let i;
      if (st.count < DEBRIS_MAX) i = st.count++;
      else {
        // Same-frame gibs can wrap the ring several times. Only fragsSeen
        // reserves slots until the first draw, always below BURST_LIMIT.
        do { i = st.next = (st.next + 1) % DEBRIS_MAX; } while (st.fresh && st.age[i] < 0);
      }
      const s = speed * (0.3 + 0.7 * rand(st));
      for (let a = 0; a < 3; a++) {
        st.pos[3 * i + a] = p[a];
        st.vel[3 * i + a] = (d[a] + (rand(st) - 0.5) * 2 * spread) * s;
      }
      st.age[i] = 0;
      st.life[i] = life * (0.6 + 0.8 * rand(st));
      st.floor[i] = floor;
      st.shades[i] = shade;
    }
  }
  // A frame on: each bit falls; one past its life is dropped (the last
  // moved into its place); one on its floor stops there (dust settles).
  // (Wall spatter) `wall(p0, p1, v)`, when given: what of the place a gib
  // (shades GIB_FIRST..SCRAP) flying p0 → p1 this frame meets ({ at,
  // normal }, Place.segment's) or null; a wall it meets holds it there, a
  // top it lands on is its floor.
  const SCRAP = 22, p0 = [0, 0, 0], p1 = [0, 0, 0], v0 = [0, 0, 0];
  function debrisStep(st, dt, wall = null) {
    for (let i = 0; i < st.count; ) {
      if (st.age[i] < 0) { i++; continue; } // fresh impact, even after swap removal
      st.age[i] += dt;
      if (st.age[i] > st.life[i]) {
        const j = --st.count;
        if (i !== j) {
          for (let a = 0; a < 3; a++) { st.pos[3 * i + a] = st.pos[3 * j + a]; st.vel[3 * i + a] = st.vel[3 * j + a]; }
          st.age[i] = st.age[j]; st.life[i] = st.life[j]; st.floor[i] = st.floor[j]; st.shades[i] = st.shades[j];
        }
        continue;
      }
      const o = 3 * i;
      if (st.shades[i] >= EMBER && st.shades[i] < EMBER + EMBER_STEPS) st.shades[i] = EMBER + Math.min(EMBER_STEPS - 1, Math.floor((st.age[i] / st.life[i]) * 5)); // (cooling)
      const plasma = st.shades[i] >= 11 && st.shades[i] <= 13;
      st.vel[o + 1] -= (plasma ? 2 : 9.81) * dt; // (a plasma spark hangs, as burning gas)
      const drag = st.shades[i] === 5 + 2 ? 0.92 : 0.985; // (dust hangs a little)
      for (let a = 0; a < 3; a++) st.vel[o + a] *= drag;
      if (wall && st.shades[i] >= GIB_FIRST && st.shades[i] <= SCRAP && Math.abs(st.vel[o]) + Math.abs(st.vel[o + 1]) + Math.abs(st.vel[o + 2]) > 0.3) {
        for (let a = 0; a < 3; a++) { p0[a] = st.pos[o + a]; v0[a] = st.vel[o + a]; p1[a] = p0[a] + v0[a] * dt; }
        const m = wall(p0, p1, v0);
        if (m) {
          for (let a = 0; a < 3; a++) st.pos[o + a] = m.at[a] + m.normal[a] * 0.012;
          st.floor[i] = m.normal[1] > 0.5 ? m.at[1] + 0.012 : st.pos[o + 1]; // (a wall holds it where it struck; a top is its floor)
          st.vel[o] = st.vel[o + 1] = st.vel[o + 2] = 0;
          i++;
          continue;
        }
      }
      for (let a = 0; a < 3; a++) st.pos[o + a] += st.vel[o + a] * dt;
      if (st.pos[o + 1] < st.floor[i]) {
        st.pos[o + 1] = st.floor[i];
        // (expressive gibs: offal lands wet, slides a little, then lies)
        if (st.shades[i] >= GIB_FIRST && st.vel[o + 1] < -1) { st.vel[o + 1] *= -0.15; st.vel[o] *= 0.45; st.vel[o + 2] *= 0.45; }
        else st.vel[o] = st.vel[o + 1] = st.vel[o + 2] = 0;
      }
      i++;
    }
    if (st.next >= st.count) st.next = 0;
  }
  // (expressive gibs, Ed 2026-12-17: spilled organs "if they're stepped on
  // or interacted with, they might pop") The gibs lying still within `r`
  // (m, across) of foot `p`, and not far above or below it, are popped:
  // gone at once, each one's place and shade returned for the caller to
  // burst into scraps and blood.
  function squash(st, p, r = 0.22) {
    const out = [];
    for (let i = 0; i < st.count; i++) {
      const sh = st.shades[i], o = 3 * i;
      if (sh < GIB_FIRST || sh > GIB_LAST || st.age[i] < 0.3 || st.age[i] >= st.life[i]) continue;
      if (st.vel[o] !== 0 || st.vel[o + 1] !== 0 || st.vel[o + 2] !== 0) continue; // (still flying or sliding)
      const dx = st.pos[o] - p[0], dz = st.pos[o + 2] - p[2], dy = st.pos[o + 1] - p[1];
      if (dx * dx + dz * dz > r * r || dy > 0.3 || dy < -0.3) continue;
      out.push({ p: [st.pos[o], st.pos[o + 1], st.pos[o + 2]], shade: sh });
      st.age[i] = st.life[i]; // (dropped on the next step)
    }
    return out;
  }
  // The blood's drops (Blood.drops: { positions, shades, count }) and the
  // debris together, for Render (`out` kept by the caller).
  function withDebris(drops, st, out) {
    const n = (drops ? drops.count : 0) + st.count;
    if (!out.positions || out.positions.length < 3 * n) { out.positions = new Float32Array(3 * Math.max(64, n * 2)); out.shades = new Uint8Array(Math.max(64, n * 2)); }
    let k = 0;
    if (drops && drops.count) { out.positions.set(drops.positions.subarray(0, 3 * drops.count), 0); out.shades.set(drops.shades.subarray(0, drops.count), 0); k = drops.count; }
    out.positions.set(st.pos.subarray(0, 3 * st.count), 3 * k);
    out.shades.set(st.shades.subarray(0, st.count), k);
    if (st.fresh) {
      for (let i = 0; i < st.count; i++) if (st.age[i] < 0) st.age[i] = 0;
      st.fresh = false;
    }
    out.count = n;
    return out;
  }
  // The gun row of weapon `weapon` (arms.guns), or null.
  const rowOf = (arms, weapon) => (arms && arms.guns && arms.guns[weapon]) || null;
  // The gun body `body` holds (Net's holds: "body:hand" → { item, weapon };
  // the right hand first): { item, weapon, hand (0 left, 1 right), row },
  // or null.
  function held(holds, arms, body) {
    for (const hand of [1, 0]) {
      const h = holds && holds.get(`${body}:${hand}`);
      const row = h && rowOf(arms, h.weapon);
      if (row) return { item: h.item, weapon: h.weapon, hand, row };
    }
    return null;
  }
  // The rounds in gun `gun` (the arrows map): { loaded, spare }, each
  // [{ round, slot }] by slot, for magazine `mag`.
  // (The gun range, slice 2) `mags`: the magazine items for this gun in
  // the body's chest rig ([item]); their rounds count as spare, and `mags`
  // comes back as [{ item, n }], fullest first.
  function rounds(arrows, gun, mag, mags) {
    const loaded = [], spare = [], inMag = new Map((mags || []).map((m) => [m, 0]));
    for (const [round, a] of arrows || []) {
      if (!a || a.kind !== "quiver") continue;
      if (inMag.has(a.bow)) { inMag.set(a.bow, inMag.get(a.bow) + 1); spare.push({ round, slot: mag + 1000 + a.slot }); continue; }
      if (a.bow !== gun) continue;
      (a.slot < mag ? loaded : spare).push({ round, slot: a.slot });
    }
    loaded.sort((a, b) => a.slot - b.slot);
    spare.sort((a, b) => a.slot - b.slot);
    const magList = [...inMag].map(([item, n]) => ({ item, n })).sort((a, b) => b.n - a.n);
    return { loaded, spare, mags: magList };
  }
  // (The gun range, slice 2) The magazine item name of gun `weapon`.
  const MAG_OF = { pistol: "pistol-mag", revolver: "speedloader", rifle: "rifle-mag", carbine: "carbine-mag" };
  const magOf = (weapon) => MAG_OF[weapon] || null;
  // Whether a reload can start: room in the magazine and a spare round.
  const canReload = (r, mag) => r.loaded.length < mag && r.spare.length > 0;
  // A round's mass (kg), its row's weight (Bow.massKg's way).
  function roundKg(arms, round) {
    const w = arms && arms.weapons && arms.weapons[round], g = w && Number(w.weight_g);
    return g > 0 ? g / 1000 : 0.008;
  }
  // A round's drag a metre (Bow.fly's `c`) by the bow's knobs `bk`.
  const dragPerM = (bk, kg) => window.Bow.dragPerM(bk, kg) * ROUND_DRAG;
  // The velocity a round leaves at (m/s): the gun's speed along `dir`, plus
  // the shooter's own (held to a run, the server's RUN_MOST).
  function leaving(dir, speedMs, body) {
    const v = body || [0, 0, 0], l = Math.hypot(v[0], v[1], v[2]), most = 8;
    const k = l > most ? most / l : 1;
    return [0, 1, 2].map((i) => dir[i] * speedMs + v[i] * k);
  }

  // ---- recoil ----
  // { up, aside (rad, the look's offset now), at (ms of the last shot) }
  const recoilNew = () => ({ up: 0, aside: 0, at: -Infinity, side: 1 });
  // How long a body of `musclePm` settles with `hands` on the gun (ms).
  const settleMs = (musclePm, hands) => SETTLE_MS * (1000 / Math.max(100, musclePm)) * (hands >= 2 ? TWO_HANDS : 1);
  // A shot at `now`: the look is thrown up by the row's kick (× 1000 ÷
  // muscle, × TWO_HANDS with two), and aside, alternating. Returns the
  // change to the look (rad: { up, aside }) to add to the pitch and yaw.
  function shot(st, row, musclePm, hands, now) {
    const k = ((Number(row.kick_mrad) || 0) / 1000) * (1000 / Math.max(100, musclePm)) * (hands >= 2 ? TWO_HANDS : 1);
    st.side = -st.side;
    const d = { up: k, aside: k * ASIDE * st.side };
    st.up += d.up;
    st.aside += d.aside;
    st.at = now;
    return d;
  }
  // The look settles back toward where it was aimed: this frame's change
  // (rad: { up, aside }, to add), `dt` ms on, for `musclePm` and `hands`.
  function settle(st, musclePm, hands, dt) {
    const T = settleMs(musclePm, hands), f = Math.min(1, Math.max(0, dt) / Math.max(1, T / 3));
    const d = { up: -st.up * f, aside: -st.aside * f };
    st.up += d.up;
    st.aside += d.aside;
    return d;
  }
  // How far into the kick the gun hand is (0..1, 1 at the shot), for the
  // pose: a fast rise, a slower fall over the settle.
  function kickAt(st, now, musclePm, hands) {
    const u = (now - st.at) / settleMs(musclePm, hands);
    if (!(u >= 0) || u >= 1) return 0;
    return u < 0.12 ? u / 0.12 : 1 - (u - 0.12) / 0.88;
  }

  // ---- the pose ----
  // (Ranged grips, 2026-12-08) The hands hold a gun as a gun is held, not
  // as a sword: the trigger hand's fist closes round the grip, its channel
  // up the grip (raked RAKE forward at the top, the thumb high along the
  // frame) and the hand's length running forward and down from the wrist;
  // a long gun's butt sits in the shoulder's pocket and its other hand
  // cups the fore-end from below, the fore-end through its channel; a
  // one-handed gun in both hands has the other hand wrapped under the
  // trigger hand. The gun is held a little right of and under the eye and
  // points where the eye does, so it stays out of the middle of the view.
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v, or = [0, 1, 0]) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-9 ? v.map((c) => c / l) : or.slice(); };
  // (degrees) how far a pistol's grip rakes; a long gun's wrist of the stock
  const RAKE = 18, STOCK_RAKE = 40;
  // m: where a one-handed gun is held from the eye: to the gun hand's side,
  // under it (the arm reaching REACH_SHARE of its length)
  const ONE_OUT = 0.07, PAIR_OUT = 0.05, ONE_BELOW = 0.1;
  // m: the butt from the shoulder joint (toward the middle, forward, down),
  // in the torso's way; the support palm this far ahead of the trigger
  // palm along the bore and under it
  const POCKET = [0.05, 0.03, 0.07], SUPPORT_M = 0.24, SUPPORT_BELOW = 0.035;
  // a held gun's anchors in its model's cells (x down the grip, y along
  // the bore): the grip's middle (in the palm), a long gun's butt (in the
  // shoulder) and fore-end (in the other palm); by weapon row
  const GRIPS = { pistol: [0.5, -1, 0], revolver: [1, -3, 0], rifle: [0.5, -3, 0], shotgun: [0.5, -3, 0], carbine: [0.5, -3, 0],
    // (modern guns, slice 1)
    sniper: [0.5, -3, 0], gatling: [0.5, -3, 0], "hand-cannon": [1, -3, 0], "burst-rifle": [0.5, -3, 0], lmg: [0.5, -3, 0], "slug-gun": [0.5, -3, 0], smg: [0.5, -1, 0], "charge-pistol": [0.5, -1, 0], beam: [0.5, -3, 0], "grenade-launcher": [0.5, -3, 0], flamethrower: [0.5, -3, 0] };
  const BUTTS = { rifle: [0.5, -16, 0], shotgun: [0.5, -16, 0], carbine: [0.5, -14, 0],
    sniper: [0.5, -18, 0], gatling: [0.5, -10, 0], "burst-rifle": [0.5, -14, 0], lmg: [0.5, -16, 0], "slug-gun": [0.5, -16, 0], beam: [0.5, -14, 0], "grenade-launcher": [0.5, -12, 0], flamethrower: [0.5, -12, 0] };
  const GRIP_OF = (weapon) => GRIPS[weapon] || GRIPS.pistol;
  // the hands' weights on the way they lie (armOnto's opts)
  const HOLD = { alongW: 0.12, pointW: 0.08, steps: 24, starts: [[90, -20, 0, 30, 0, 0], [70, 0, 40, 60, 0, 0], [100, -30, -30, 20, 0, 0]] };
  // How the gun lies for look `d` (unit, the body's frame) from eye `E`
  // with its trigger hand `side`: one-handed (`kind` "one"), one-handed in
  // both hands ("pair"), or a long gun ("long", the butt at `butt`, the
  // pocket): { barrel (unit, where it points), up (the gun's top, square
  // to it), right (the trigger side), palm (where the trigger palm goes,
  // before the kick) }.
  function lay(d, E, side, kind, reach, S, butt, buttCells, m, aim = 0) {
    const up = unit([-d[0] * d[1], 1 - d[1] * d[1], -d[2] * d[1]], [0, 0, 1]);
    const r0 = unit(cross(d, up), [1, 0, 0]), out = side === "left" ? r0.map((c) => -c) : r0;
    if (kind === "long" && butt) {
      // (the butt in the pocket, the bore toward what the eye looks at)
      const far = add(E, d, 20), barrel = unit(sub(far, butt));
      const u = unit(sub(up, barrel.map((c) => c * dot(up, barrel))));
      // the trigger palm: from the butt along the bore by the butt's cells
      const g = buttCells, k = (g[1] - GRIPS.rifle[1]) * m, x = (g[0] - GRIPS.rifle[0]) * m;
      return { barrel, up: u, right: out, palm: add(add(butt, barrel, -k), u, x) };
    }
    const from = add(add(E, out, (kind === "pair" ? PAIR_OUT : ONE_OUT) * (1 - aim)), up, -ONE_BELOW + AIM_SIGHT * aim);
    // where along that line the arm reaches (the nearest point if it cannot)
    const w = sub(from, S), b = dot(d, w), disc = b * b - (dot(w, w) - reach * reach);
    const t = Math.max(0.2, disc >= 0 ? -b + Math.sqrt(disc) : -b);
    return { barrel: d.slice(), up, right: out, palm: add(from, d, t) };
  }
  // The gun pose on angle set `angles` (rig `rig`), in place, `w` (0..1)
  // of the way from the pose it had: the trigger hand (`side`, "right" or
  // "left") closed round the grip, the other hand on it too for `kind`
  // "pair" and "long" (above), looking along `d` (unit, the body's frame),
  // the hand lifted and drawn back by the kick `kick` (0..1). `weapon`
  // (its row's id) names the anchors; `m` the cell's size (m). Returns {
  // palm, miss, barrel, up, support (the other palm's miss, or null) }
  // (the body's frame), or null.
  function pose(rig, angles, d, side, kick, w = 1, kind = "one", weapon = "pistol", m = 0.025, aim = 0) {
    const B = window.Bow, A = B.armsOf(rig);
    if (!A || !window.Ik || !window.Rig) return null;
    const other = side === "left" ? "right" : "left";
    const idsOf = (sd) => (sd === "left" ? ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"] : ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"]);
    const ids = idsOf(side), oids = kind === "one" ? [] : idsOf(other);
    if (!ids.slice(0, 3).every((id) => angles[id])) return null;
    const was = {};
    for (const id of [...ids, ...oids]) if (angles[id]) was[id] = Array.from(angles[id]);
    // (two hands: the body turns its trigger side back, the other shoulder
    // forward, the neck and head turning back by as much: a bladed stance
    // that lets the other arm reach across to the gun)
    const twist = kind === "long" ? LONG_TWIST : kind === "pair" ? PAIR_TWIST : 0;
    if (twist && angles.torso) {
      for (const id of ["torso", "neck", "head"]) if (angles[id]) was[id] = Array.from(angles[id]);
      const limit = (id, i, v) => { const q = rig.joints[id].dofs[i]; return Math.min(q.hi, Math.max(q.lo, v)); };
      const t0 = angles.torso[0];
      angles.torso[0] = limit("torso", 0, t0 + (side === "left" ? -twist : twist));
      let back = -(angles.torso[0] - t0);
      for (const id of ["neck", "head"]) {
        if (!angles[id]) continue;
        const v0 = angles[id][0];
        angles[id][0] = limit(id, 0, v0 + back);
        back -= angles[id][0] - v0;
      }
    }
    const M = window.Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, angles);
    const o = 16 * A.head, E = add([M[o + 12], M[o + 13], M[o + 14]], [0, -0.07, 0]);
    const L = A[side], S = [M[16 * L.arm + 12], M[16 * L.arm + 13], M[16 * L.arm + 14]];
    const Rp = (sd) => [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => M[16 * A[sd].parent + i]);
    // the pocket: from the trigger shoulder toward the middle, ahead, down
    const T0 = 16 * A.torso, tx = [M[T0], M[T0 + 1], M[T0 + 2]], tz = [M[T0 + 8], M[T0 + 9], M[T0 + 10]];
    // (the torso's own x is the body's left, its z the body's front)
    const inward = side === "left" ? tx.map((c) => -c) : tx;
    const butt = add(add(add(S, inward, POCKET[0] + AIM_IN * aim), tz, POCKET[2]), [0, AIM_UP * aim - POCKET[1], 0]);
    const g = lay(d, E, side, kind, REACH_SHARE * L.l, S, butt, BUTTS[weapon] || [0.5, -16, 0], m, aim);
    // (the kick: up and back)
    const T = add(add(g.palm, g.up, 0.05 * kick), g.barrel, -0.06 * kick);
    const tilt = (deg) => unit(add(g.up.map((c) => c * Math.cos((deg * Math.PI) / 180)), g.barrel, Math.sin((deg * Math.PI) / 180)));
    const channel = tilt(kind === "long" ? STOCK_RAKE : RAKE);
    // the hand's length: forward along the bore and down the grip
    const length = unit(add(g.barrel, channel, -1.1));
    const miss = B.armOnto(rig, A, side, angles, Rp(side), S, T, channel, { ...HOLD, point: length });
    let support = null;
    if (kind !== "one" && oids.slice(0, 3).every((id) => angles[id])) {
      const So = [M[16 * A[other].arm + 12], M[16 * A[other].arm + 13], M[16 * A[other].arm + 14]];
      if (kind === "long") {
        // under the fore-end, the fore-end through the fist, the fingers
        // round it from the far side
        const P = add(add(T, g.barrel, SUPPORT_M), g.up, -SUPPORT_BELOW);
        const across = unit(add(g.right.map((c) => -c), g.up, -0.6));
        support = B.armOnto(rig, A, other, angles, Rp(other), So, P, g.barrel, { ...HOLD, point: across });
      } else {
        // wrapped under the trigger hand, the same way up
        const P = add(add(T, g.right, -0.035), channel, -0.04);
        support = B.armOnto(rig, A, other, angles, Rp(other), So, P, channel, { ...HOLD, point: length });
      }
    }
    for (const sd of kind === "one" ? [side] : [side, other]) { const f = idsOf(sd)[3]; if (angles[f]) angles[f][0] = GUN_CURL; }
    if (w < 1) for (const id in was) { const a = angles[id]; for (let i = 0; i < a.length; i++) a[i] = was[id][i] + (a[i] - was[id][i]) * Math.max(0, w); }
    return { palm: T, miss, barrel: g.barrel, up: g.up, support };
  }
  const GUN_CURL = 85;
  // (aimed, F held: `aim` 0..1) a one-handed gun comes in to the eye's
  // line, its sights AIM_SIGHT m nearer the eye; a long gun's butt rises
  // AIM_UP and comes AIM_IN in toward the cheek
  const AIM_SIGHT = 0.08, AIM_UP = 0.08, AIM_IN = 0.02;
  // degrees the torso turns (− the left shoulder forward, as the bow's)
  const LONG_TWIST = -35, PAIR_TWIST = -10;
  // How a body holds gun row `row` (its weapon row's `hands`) in `hands`
  // hands: "long" (a two-handed gun, the butt shouldered), "pair" (a
  // one-handed gun in both) or "one".
  const kindOf = (row, hands) => (row && Number(row.hands) >= 2 ? "long" : hands >= 2 ? "pair" : "one");
  // (Slice 3) Whether gun row `row` fires on while its button is held.
  const auto = (row) => !!(row && row.auto);
  // (the gun range) a speedloaded reload takes as long as this many rounds one at a time
  const SPEEDLOADER_ROUNDS = 2;
  // (Slice 3) How long a reload takes now: a round-at-a-time gun's
  // (`round_ms`) a round for each empty slot there is a spare for; else
  // the knob's whole load.
  function reloadMs(row, loaded, spare, knobMs, fromMag = false) {
    const per = Number(row && row.round_ms) || 0;
    if (!(per > 0)) return Number(row && row.reload_ms) > 0 ? Number(row.reload_ms) : knobMs; // (modern guns: a gun's own)
    // (the gun range: from a speedloader the whole cylinder goes in at once)
    if (fromMag) return SPEEDLOADER_ROUNDS * per;
    const pel = Math.max(1, Number(row.pellets) || 1); // (shellshock: a shell's pellets go in together)
    return per * Math.max(1, Math.ceil(Math.min(spare, Math.max(0, (Number(row.mag) || 0) - loaded)) / pel));
  }

  // ---- (modern guns, slice 1) bursts, spin-up, zoom, both hands ----
  // Rounds a pull fires (the burst rifle's three), the rest after a
  // burst (ms), the turn before the first round (ms), F's zoom (×, or
  // null: the page's own), and whether it fires only in both hands.
  const burstOf = (row) => Math.max(1, num(row && row.burst, 1));
  const restMs = (row) => Math.max(0, num(row && row.rest_ms, 0));
  const spinMs = (row) => Math.max(0, num(row && row.spin_ms, 0));
  const zoomOf = (row) => (num(row && row.zoom_pm, 0) > 0 ? num(row.zoom_pm, 0) / 1000 : null);
  const twoHand = (row) => !!(row && row.two_hand);
  // The trigger's state for a pull (main.js keeps one): the rounds left in
  // this burst, and since when the button has been held (the spin).
  const triggerNew = () => ({ burstLeft: 0, spunSince: null, chargeSince: null, taps: 0, tapsAt: 0, ventUntil: -Infinity });

  // ---- (modern guns, slice 2a) the battery: charge, vent, bolts ----
  // A battery gun (`battery`): held `charge_ms`, a pull fires an
  // overcharged bolt of `charge_cells` cells; taps in quick succession
  // (`vent_shots` of them, cooling TAP_COOL_S a second) make it vent for
  // `vent_ms`, as an overcharge always does. Its rounds sear (no blood).
  const TAP_COOL_S = 3;
  const battery = (row) => !!(row && row.battery);
  const chargeMs = (row) => Math.max(0, num(row && row.charge_ms, 0));
  const chargeCells = (row) => Math.max(1, num(row && row.charge_cells, 1));
  const sears = (weapon) => weapon === "cell" || weapon === "overcharge" || weapon === BEAM_PULSE;
  // ---- (slice 2b) the beam: a held stream of pulses ----
  // Each pulse flies on through every block it crosses (the server cuts
  // it out), stopping at a body or the ground; drawn as one hot line BEAM_M
  // long that fades over BEAM_MS, so pulses BEAM_MS apart read as a
  // steady beam. A pulse flies BEAM_RANGE_MS at most.
  const BEAM_PULSE = "beam-pulse", BEAM_M = 200, BEAM_MS = 90, BEAM_RANGE_MS = 160, BEAM_RGB = [70, 160, 255], BEAM_WIDTH = 5; // (the beam's blue)
  // ---- (slice 3) the grenade: it bursts where it lands ----
  // Its burst knocks out the blocks within BLAST_CUT (m) and cracks those
  // within BLAST_RADIUS (the server's blast::CUT_MM, RADIUS_MM); its flash
  // lasts BLAST_FLASH_MS.
  const GRENADE = "grenade", BLAST_CUT = 1.4, BLAST_RADIUS = 3.5, BLAST_FLASH_MS = 220;
  // A hand grenade uses half the remaining space, reserving the last
  // quarter of the shared pool for injuries and other effects. A fresh
  // pool gets the original 450 particles. Launcher bursts are unchanged.
  const BURST_LIMIT = DEBRIS_MAX * 0.75;
  function burstDebris(st, p, floor, hand) {
    const room = BURST_LIMIT - st.count;
    if (hand && room <= 0) return;
    const scale = hand ? room / (2 * 450) : 1;
    const emit = (kind, d, count, speed, spread) => throwDebris(st, kind, p, d, Math.floor(count * scale), speed, spread, floor);
    for (const d of [[0, 1, 0], [1, 0.4, 0], [-1, 0.4, 0], [0, 0.4, 1], [0, 0.4, -1]]) {
      emit("spark", d, 14, 12, 0.9);
      emit("stone", d, 10, 8, 0.9);
    }
    emit("earth", [0, 1, 0], 30, 6, 1.2);
    if (hand) {
      emit("spark", [0, 0.1, 0], 160, 45, 1);
      // Dark casing chips. The scrap shade belongs to gibs and bleeds on contact.
      emit("ceramic", [0, 0.2, 0], 60, 25, 1);
      emit("ember", [0, 0.6, 0], 40, 5, 0.9);
      emit("stone", [0, 1, 0], 40, 12, 0.8);
    }
  }

  // Show nearby impacts immediately, even before the first wound update.
  // Sparks alone imply no injury. Leave room for the next burst in a chain.
  const FRAG_SEEN_M = 6;
  function fragsSeen(st, place, at, floor, bodies, middle) {
    const limit = st.count + Math.ceil((BURST_LIMIT - st.count) / 2);
    for (const v of bodies) {
      if (st.count >= limit) return;
      const mid = middle(v);
      if (!mid) continue;
      const dist = Math.hypot(mid[0] - at[0], mid[1] - at[1], mid[2] - at[2]);
      if (dist > FRAG_SEEN_M || window.Place.segment(place, at, mid)) continue;
      const k = Math.max(1, Math.round(8 * (1 - dist / FRAG_SEEN_M))), w = v.rigid.world;
      for (let j = 0; j < k && st.count < limit; j++) {
        const i = 3 * Math.floor(rand(st) * v.rigid.count), p = [w[i], w[i + 1], w[i + 2]];
        const l = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) || 1;
        const first = st.count;
        throwDebris(st, "spark", p, p.map((c, r) => (at[r] - c) / l), Math.min(6, limit - st.count), 8, 0.8, floor);
        st.age.fill(-1, first, st.count);
        st.fresh = true;
      }
    }
  }

  // Cosmetic pits only. Sample one direction per sector around the
  // burst, using the same millimetres as dm-boom on every page. Only
  // the first surface gets a mark, even when a block is about to fall.
  function fragmentMarks(place, at, mark) {
    const mm = at.map(x => Math.round(x * 1000)), p = mm.map(x => x / 1000);
    if (window.Place.pen(place, p)) return; // a ray starting inside a block misses its entry
    const seed = Math.imul(mm[0], 73856093) ^ Math.imul(mm[1], 19349663) ^ Math.imul(mm[2], 83492791);
    const rays = 16;
    for (let i = 0; i < rays; i++) {
      const a = (i + biteRand(seed, 2 * i)) * 2 * Math.PI / rays;
      const y = 1.5 * (biteRand(seed, 2 * i + 1) - 0.5), r = Math.sqrt(1 - y * y);
      const m = window.Place.ray(place, p, [r * Math.cos(a), y, r * Math.sin(a)], 6, 2);
      if (!m) continue;
      const axis = m.normal[0] ? 0 : m.normal[1] ? 1 : 2;
      mark(m.block, 2 * axis + (m.normal[axis] < 0 ? 1 : 0), m.at);
    }
  }
  // (2026-12-18: craters) the bowl it digs: BLAST_CUT round it and over it,
  // BLAST_CRATER deep under its middle, none at its rim (blast::in_bowl)
  const BLAST_CRATER = 0.6;
  const bowlDepth = (dh) => (dh >= BLAST_CUT ? 0 : (BLAST_CRATER * (BLAST_CUT * BLAST_CUT - dh * dh)) / (BLAST_CUT * BLAST_CUT));
  function inBowl(p, lo, hi) {
    const q = p.map((c, a) => Math.min(Math.max(c, lo[a]), hi[a]));
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], dh = Math.hypot(dx, dz);
    if (dy >= 0) return Math.hypot(dh, dy) <= BLAST_CUT;
    return dh < BLAST_CUT && -dy < bowlDepth(dh);
  }
  const bursts = (weapon) => weapon === GRENADE;
  // (slice 4) the flamethrower's fuel: a glob that spills and burns where
  // it lands (the server's blast::douse); drawn as a short flame-coloured
  // streak
  const NAPALM = "napalm", FLAME_RGB = [255, 150, 40];
  // How near point `p` is to box lo..hi (m).
  function toBox(p, lo, hi) {
    let d2 = 0;
    for (let a = 0; a < 3; a++) { const v = p[a] < lo[a] ? lo[a] - p[a] : p[a] > hi[a] ? p[a] - hi[a] : 0; d2 += v * v; }
    return Math.sqrt(d2);
  }
  // Where a ray from `p` along unit `d` leaves box lo..hi (m), a hair past.
  function boxExit(p, d, lo, hi) {
    let t = Infinity;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) continue;
      const u = ((d[a] > 0 ? hi[a] : lo[a]) - p[a]) / d[a];
      if (u >= 0 && u < t) t = u;
    }
    if (!Number.isFinite(t)) t = 0;
    return p.map((c, a) => c + d[a] * (t + 0.005));
  }
  // How charged a pull held since `since` is now (0..1).
  const chargeOf = (row, since, now) => (since === null || !(chargeMs(row) > 0) ? 0 : Math.max(0, Math.min(1, (now - since) / chargeMs(row))));
  // Whether it is venting now.
  const venting = (st, now) => now < st.ventUntil;
  // A tap fired at `now`: its heat; vents at `vent_shots`.
  function tap(st, row, now) {
    st.taps = Math.max(0, st.taps - TAP_COOL_S * Math.max(0, now - st.tapsAt) / 1000) + 1;
    st.tapsAt = now;
    if (num(row && row.vent_shots, 0) > 0 && st.taps >= num(row.vent_shots, 0)) { st.ventUntil = now + num(row.vent_ms, 1500); st.taps = 0; }
  }
  // An overcharge fired at `now`: it overheats.
  function overheat(st, row, now) { st.ventUntil = now + num(row && row.vent_ms, 1500); st.taps = 0; }
  // (an overcharged bolt bends toward the body it was fired at: rad/s)
  const HOME_RAD_S = 1.6, HOME_CONE = 0.14;
  // `v` (m/s) turned toward `to` from `p` by at most HOME_RAD_S × dt.
  function steer(v, p, to, dt) {
    const sp = Math.hypot(v[0], v[1], v[2]) || 1, d = v.map((c) => c / sp);
    const w = [to[0] - p[0], to[1] - p[1], to[2] - p[2]], wl = Math.hypot(w[0], w[1], w[2]) || 1, t = w.map((c) => c / wl);
    const cos = Math.max(-1, Math.min(1, d[0] * t[0] + d[1] * t[1] + d[2] * t[2])), ang = Math.acos(cos);
    if (ang < 1e-4) return v;
    const k = Math.min(1, (HOME_RAD_S * dt) / ang);
    const n = [0, 1, 2].map((i) => d[i] + (t[i] - d[i]) * k), nl = Math.hypot(n[0], n[1], n[2]) || 1;
    return n.map((c) => (c / nl) * sp);
  }
  // A bolt's glow: a tap's, an overcharge's.
  const BOLT_RGB = [60, 255, 110], OVER_RGB = [255, 40, 70]; // (Ed: bright plasma: a tap's green, an overcharge's red)

  // ---- (Shellshock, from Blocks) the cone a round leaves in ----
  // A gun throws its rounds about its aim by a cone (rad, its half-angle):
  // the row's own (spread_mrad, from the hip), grown by heat (bloom_mrad
  // each shot, to bloom_most_mrad, cooling COOL_RAD_S), by moving (MOVE_RAD
  // for each m/s of the body's speed) and by one hand on a two-handed gun's
  // weight; aimed down the sight (`aimed` 0..1) all of it is × AIMED at
  // full. The heat lives on the recoil state (recoilNew: `heat`, `heatAt`)
  // so the player and the clone carry it alike.
  const COOL_RAD_S = 0.08, MOVE_RAD = 0.006, AIMED = 0.35, ONE_HAND = 1.3;
  function heatNow(st, now) {
    const h = Number(st.heat) || 0, at = Number.isFinite(st.heatAt) ? st.heatAt : now;
    return Math.max(0, h - COOL_RAD_S * Math.max(0, now - at) / 1000);
  }
  // The cone now (rad) for `row`, the body's velocity `vel` (m/s), `hands`
  // on the gun and `aimed` 0..1.
  function cone(st, row, vel, hands, aimed, now) {
    const v = vel || [0, 0, 0], speed = Math.hypot(v[0], v[2]);
    const base = num(row && row.spread_mrad, 0) / 1000;
    const c = (base + heatNow(st, now) + MOVE_RAD * speed) * (hands >= 2 || !(row && row.auto) ? 1 : ONE_HAND);
    const at = num(row && row.aimed_pm, 0) > 0 ? num(row.aimed_pm, 0) / 1000 : AIMED; // (modern guns: the sniper's scope)
    return c * (1 - (1 - at) * Math.max(0, Math.min(1, aimed || 0)));
  }
  // A shot heats the gun (after its cone was read).
  function heat(st, row, now) {
    const most = num(row && row.bloom_most_mrad, 0) / 1000;
    st.heat = Math.min(most, heatNow(st, now) + num(row && row.bloom_mrad, 0) / 1000);
    st.heatAt = now;
  }
  // `dir` (unit) thrown within a cone of half-angle `rad`, evenly over its
  // disc, by `rng` (0..1).
  function scatter(dir, rad, rng) {
    if (!(rad > 0)) return dir.slice();
    const r = rad * Math.sqrt(rng()), a = 2 * Math.PI * rng();
    const up = Math.abs(dir[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
    const cx = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const nz = (w) => { const l = Math.hypot(w[0], w[1], w[2]) || 1; return w.map((c) => c / l); };
    const s = nz(cx(dir, up)), u = nz(cx(s, dir)), x = Math.tan(r) * Math.cos(a), y = Math.tan(r) * Math.sin(a);
    return nz([0, 1, 2].map((i) => dir[i] + s[i] * x + u[i] * y));
  }

  // Ordered after the socket's full floor. A spent round can disappear
  // before any frame shows it flying (a hit in the same simulation tick).
  // Another page's round (a ghost: a bot's, another player's) is left to
  // fly on here: its own page lands it long before its tracer reaches the
  // wall on this one, and it carves, chips and sparks only when it gets
  // there (it ends itself where it meets something, or after a while).
  // A thrown hand grenade's tracer still goes when the server says so.
  const tracer = (f) => !!f && f.ghost && f.fuseAt === undefined;
  function applyAmmo(arrows, flying, msg) {
    for (const id of msg.removed) {
      arrows.delete(id);
      if (!tracer(flying.get(id))) flying.delete(id);
    }
    for (const [id, a] of msg.arrows) {
      arrows.set(id, a);
      const f = flying.get(id);
      if (!f || tracer(f)) continue;
      if (a.kind === "flying") f.confirmed = true;
      else if (f.confirmed || a.kind !== "quiver") flying.delete(id);
    }
  }

  // A refused trigger must not cancel other shots in the same burst.
  function refused(flying, message, player) {
    const match = /^fire: body (\d+): round (\d+):(.*)$/s.exec(message);
    if (!match) return;
    const id = Number(match[2]), f = flying.get(id);
    if (f && f.round && !f.confirmed && !f.ghost) flying.delete(id);
    // The predicted round can already have reached its target when the
    // server explains why it never fired. Keep cooldown races quiet.
    if (Number(match[1]) === player && match[3].trim() === "flinched") return "Flinched before firing";
  }

  return {
    applyAmmo, refused,
    NAPALM, FLAME_RGB, GRENADE, BLAST_CUT, BLAST_RADIUS, BLAST_CRATER, BLAST_FLASH_MS, bursts, toBox, inBowl, burstDebris, fragsSeen, fragmentMarks,
    BEAM_PULSE, BEAM_M, BEAM_MS, BEAM_RANGE_MS, BEAM_RGB, BEAM_WIDTH, boxExit,
    FIRST, ROUND_DRAG, cone, heat, scatter, heatNow, TRACER_M, TRACER_MS, TRACER_RGB, FLASH_MS,
    knobs, rowOf, held, rounds, magOf, canReload, roundKg, dragPerM, leaving,
    recoilNew, settleMs, shot, settle, kickAt, pose, kindOf, GRIP_OF, GUN_CURL,
    auto, reloadMs, SUPPORT_M,
    burstOf, restMs, spinMs, zoomOf, twoHand, triggerNew,
    battery, chargeMs, chargeCells, sears, chargeOf, venting, tap, overheat, steer, HOME_CONE, BOLT_RGB, OVER_RGB,
    meetBlock, biteShape, exitShape, CAL_MM, debrisNew, throwDebris, debrisStep, withDebris, squash, DEBRIS_MAX, SHADE,
  };
})();
