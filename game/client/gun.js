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
      mm: { earth: num(v["shot.earth_mj"], 1000) / 1e6, timber: num(v["shot.timber_mj"], 6000) / 1e6, stone: num(v["shot.stone_mj"], 20000) / 1e6 },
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

  // Debris: chips, dust and splinters thrown off where a round meets the
  // place, and sparks off a ricochet; drawn as the blood's drops are (a
  // small cube each, by shade: Render's drop shades 5 stone, 6 timber,
  // 7 earth, 8 a spark). They fly under gravity and are gone after their
  // life, or on reaching the ground under where they were thrown.
  const DEBRIS_MAX = 1200, DEBRIS_S = [3, 3, 1.2, 0.25]; // (s: chips and splinters lie a while)
  const SHADE = { stone: 5, timber: 6, earth: 7, spark: 8 };
  function debrisNew() {
    return { count: 0, next: 0, pos: new Float32Array(3 * DEBRIS_MAX), vel: new Float32Array(3 * DEBRIS_MAX), age: new Float32Array(DEBRIS_MAX), life: new Float32Array(DEBRIS_MAX), floor: new Float32Array(DEBRIS_MAX), shades: new Uint8Array(DEBRIS_MAX), rnd: 0x2545f491 };
  }
  const rand = (st) => { st.rnd ^= st.rnd << 13; st.rnd ^= st.rnd >>> 17; st.rnd ^= st.rnd << 5; return (st.rnd >>> 0) / 4294967296; };
  // `n` bits of `kind` (stone, timber, earth, spark) thrown from `p` about
  // unit `d` at up to `speed` m/s, spread `spread` (share of the speed),
  // resting at `floor` (m: the ground under them, or −∞).
  function throwDebris(st, kind, p, d, n, speed, spread, floor = -Infinity) {
    const shade = SHADE[kind] ?? 5, life = DEBRIS_S[shade - 5] ?? 1;
    for (let c = 0; c < n; c++) {
      const i = st.count < DEBRIS_MAX ? st.count++ : (st.next = (st.next + 1) % DEBRIS_MAX);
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
  function debrisStep(st, dt) {
    for (let i = 0; i < st.count; ) {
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
      st.vel[o + 1] -= 9.81 * dt;
      const drag = st.shades[i] === 5 + 2 ? 0.92 : 0.985; // (dust hangs a little)
      for (let a = 0; a < 3; a++) { st.vel[o + a] *= drag; st.pos[o + a] += st.vel[o + a] * dt; }
      if (st.pos[o + 1] < st.floor[i]) { st.pos[o + 1] = st.floor[i]; st.vel[o] = st.vel[o + 1] = st.vel[o + 2] = 0; }
      i++;
    }
    if (st.next >= st.count) st.next = 0;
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
  function rounds(arrows, gun, mag) {
    const loaded = [], spare = [];
    for (const [round, a] of arrows || []) {
      if (!a || a.kind !== "quiver" || a.bow !== gun) continue;
      (a.slot < mag ? loaded : spare).push({ round, slot: a.slot });
    }
    loaded.sort((a, b) => a.slot - b.slot);
    spare.sort((a, b) => a.slot - b.slot);
    return { loaded, spare };
  }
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
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  // The gun pose on angle set `angles` (rig `rig`), in place, `w` (0..1)
  // of the way from the pose it had: the gun arm (`side`, "right" or
  // "left") straight along the look `d` (unit, the body's frame) at the
  // eye line, the hand laid along it, lifted and drawn back by the kick
  // `kick` (0..1). Returns { palm, miss } (the body's frame) or null.
  // (slice 3) `reach`: the share of the arm the palm reaches (a rifle's
  // trigger hand nearer, its stock at the shoulder).
  function pose(rig, angles, d, side, kick, w = 1, reach = REACH_SHARE, below = BELOW_EYE) {
    const B = window.Bow, A = B.armsOf(rig);
    if (!A || !window.Ik || !window.Rig) return null;
    const ids = side === "left" ? ["upper-left-arm", "lower-left-arm", "left-hand"] : ["upper-right-arm", "lower-right-arm", "right-hand"];
    if (!ids.every((id) => angles[id])) return null;
    const was = {};
    for (const id of ids) was[id] = Array.from(angles[id]);
    const m = window.Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, angles);
    const o = 16 * A.head, H = [m[o + 12], m[o + 13], m[o + 14]];
    const eye = add(H, [0, -below, 0]);
    const L = A[side], S = [m[16 * L.arm + 12], m[16 * L.arm + 13], m[16 * L.arm + 14]];
    const ln = B.line(eye, d, S, reach * L.l, 0);
    const up = ln.up;
    // (the kick: up and back, the hand turned up with it)
    const T = add(add(ln.grip, up, 0.05 * kick), d, -0.06 * kick);
    const along = add(d, up, 0.6 * kick);
    const al = Math.hypot(...along);
    const Rp = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => m[16 * L.parent + i]);
    const miss = B.armOnto(rig, A, side, angles, Rp, S, T, along.map((x) => x / al));
    if (w < 1) for (const id of ids) { const a = angles[id]; for (let i = 0; i < a.length; i++) a[i] = was[id][i] + (a[i] - was[id][i]) * Math.max(0, w); }
    return { palm: T, miss, along: along.map((x) => x / al), up };
  }
  // (Slice 3) A two-handed gun's other hand (`side`) on its fore-end: the
  // palm `ahead` m along `along` (unit, body frame) past the trigger
  // hand's `palm`, a little under it; eased by `w`. Returns the miss (m).
  // (the rifle shouldered lower than a pistol's sights, clear of the eye
  // line: its stock comes back past the cheek)
  const SUPPORT_M = 0.24, SUPPORT_BELOW = 0.03, RIFLE_REACH = 0.62, RIFLE_BELOW = 0.16;
  function support(rig, angles, palm, along, up, side, w = 1, ahead = SUPPORT_M) {
    const B = window.Bow, A = B.armsOf(rig);
    if (!A || !window.Rig) return null;
    const ids = side === "left" ? ["upper-left-arm", "lower-left-arm", "left-hand"] : ["upper-right-arm", "lower-right-arm", "right-hand"];
    if (!ids.every((id) => angles[id])) return null;
    const was = {};
    for (const id of ids) was[id] = Array.from(angles[id]);
    const m = window.Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, angles);
    const L = A[side], S = [m[16 * L.arm + 12], m[16 * L.arm + 13], m[16 * L.arm + 14]];
    const T = add(add(palm, along, ahead), up || [0, 1, 0], -SUPPORT_BELOW);
    const Rp = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => m[16 * L.parent + i]);
    const miss = B.armOnto(rig, A, side, angles, Rp, S, T, along);
    if (w < 1) for (const id of ids) { const a = angles[id]; for (let i = 0; i < a.length; i++) a[i] = was[id][i] + (a[i] - was[id][i]) * Math.max(0, w); }
    return miss;
  }
  // (Slice 3) Whether gun row `row` fires on while its button is held.
  const auto = (row) => !!(row && row.auto);
  // (Slice 3) How long a reload takes now: a round-at-a-time gun's
  // (`round_ms`) a round for each empty slot there is a spare for; else
  // the knob's whole load.
  function reloadMs(row, loaded, spare, knobMs) {
    const per = Number(row && row.round_ms) || 0;
    if (!(per > 0)) return knobMs;
    return per * Math.max(1, Math.min(spare, Math.max(0, (Number(row.mag) || 0) - loaded)));
  }

  return {
    FIRST, ROUND_DRAG, TRACER_M, TRACER_MS, TRACER_RGB, FLASH_MS,
    knobs, rowOf, held, rounds, canReload, roundKg, dragPerM, leaving,
    recoilNew, settleMs, shot, settle, kickAt, pose,
    support, auto, reloadMs, RIFLE_REACH, RIFLE_BELOW, SUPPORT_M,
    meetBlock, debrisNew, throwDebris, debrisStep, withDebris, DEBRIS_MAX, SHADE,
  };
})();
