// Creatures, slice 4 (docs/superpowers/specs/2026-12-07-creatures-design.md,
// 8.4): prying a bolted plate off an automaton. E held on one within reach
// (a plate under the look) starts `pry <body> <target> <piece>`; held for
// its time (the server's `auto.pry_ms`, half that with a blade or a dagger
// in a hand, as a strip's with one hand) it sends `pry-done`; let go, a
// swing, a block or a lock sends `pry-stop`. A blow on the prier ends it on
// the server (as a blow ends a wrap). One rule for both bodies: the lines
// are the strap's, checked by the server. Pure functions.
//
//   Pry.REACH                      m: how near the target's middle must be
//   Pry.pieceAt(height, side, worn) → the piece under the look: the worn
//     piece (its index, the server's armour::PIECES order) whose height band
//     holds `height` (m above the target's feet), on `side` (−1 its right,
//     +1 its left, 0 the middle) for a limb; the nearest worn band else;
//     null with none worn
//   Pry.target({ eye, dir, feet, yaw, worn, reach }) → { piece, d } or null:
//     the look (from `eye` along `dir`) at a body standing at `feet` facing
//     `yaw`, within `reach` of its middle
//   Pry.ms(values, hands, blade) → its time, ms
//   Pry.create() → st;  Pry.frame(st, { held, can, abandon, now, ms, body,
//     target, piece }) → the line to send now, or null
//   Pry.progress(st, now, ms) → 0..1 while prying, else null
window.Pry = (() => {
  const REACH = 1.4;
  // pieces (armour.rs)
  const HELMET = 0, GORGET = 1, CUIRASS = 2, FAULD = 3, UPPER = [4, 5], FORE = [6, 7], GAUNTLET = [8, 9], THIGH = [10, 11], SHIN = [12, 13], BOOT = [14, 15];
  // height bands (m above the feet, low to high) by piece; a pair's [left, right]
  const BANDS = [
    [HELMET, 1.56, 1.9], [GORGET, 1.45, 1.56], [CUIRASS, 1.08, 1.45], [FAULD, 0.88, 1.08],
    [THIGH, 0.5, 0.88], [SHIN, 0.12, 0.5], [BOOT, 0, 0.12],
  ];
  const ARM_BANDS = [[UPPER, 1.12, 1.42], [FORE, 0.88, 1.12], [GAUNTLET, 0.7, 0.88]];
  const pick = (p, side) => (Array.isArray(p) ? p[side < 0 ? 1 : 0] : p);

  function pieceAt(height, side, worn) {
    const has = new Set(worn || []);
    if (!has.size) return null;
    const cands = [];
    // (an arm when the look is out to a side, at arm height)
    if (side !== 0) for (const [p, lo, hi] of ARM_BANDS) cands.push([pick(p, side), lo, hi, 0]);
    for (const [p, lo, hi] of BANDS) cands.push([pick(p, side || 1), lo, hi, 1]);
    for (const [p, lo, hi] of cands) if (has.has(p) && height >= lo && height < hi) return p;
    let best = null, bd = Infinity;
    for (const [p, lo, hi] of cands) {
      if (!has.has(p)) continue;
      const d = height < lo ? lo - height : height >= hi ? height - hi : 0;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function target({ eye, dir, feet, yaw, worn, reach = REACH }) {
    if (!eye || !dir || !feet || !worn || !worn.length) return null;
    // the nearest the look comes to the body's upright axis
    const dx = feet[0] - eye[0], dz = feet[2] - eye[2];
    const h = Math.hypot(dir[0], dir[2]);
    if (!(h > 1e-6)) return null;
    const t = (dx * dir[0] + dz * dir[2]) / (h * h);
    if (!(t > 0)) return null;
    const px = eye[0] + dir[0] * t, pz = eye[2] + dir[2] * t, py = eye[1] + dir[1] * t;
    const off = Math.hypot(px - feet[0], pz - feet[2]);
    const d = Math.hypot(dx, dz);
    if (d > reach || off > 0.45) return null;
    // which side of it: its left is +x turned by its yaw (the rig's)
    const lx = Math.cos(yaw || 0), lz = -Math.sin(yaw || 0);
    const across = (px - feet[0]) * lx + (pz - feet[2]) * lz;
    const side = Math.abs(across) < 0.16 ? 0 : across > 0 ? 1 : -1;
    const piece = pieceAt(py - feet[1], side, worn);
    return piece === null ? null : { piece, d };
  }

  function ms(values, hands, blade) {
    const v = (k, d) => (values && Number.isFinite(Number(values[k])) ? Number(values[k]) / 1000 : d);
    const base = v("auto.pry_ms", 3000) / (blade ? 2 : 1);
    return hands >= 2 ? base : (base * v("bandage.one_hand_pm", 1500)) / 1000;
  }

  const AGAIN_MS = 400;
  const create = () => ({ since: null, at: -Infinity, target: null, piece: null });
  function frame(st, { held, can, abandon, now, ms: need, body, target, piece }) {
    if (st.since !== null) {
      if (!held || abandon || !can || target !== st.target || piece !== st.piece) {
        st.since = null;
        return `pry-stop ${body}`;
      }
      if (now - st.since >= need) {
        st.since = null;
        st.at = now;
        return `pry-done ${body} ${st.target} ${st.piece}`;
      }
      return null;
    }
    if (held && can && !abandon && now - st.at >= AGAIN_MS && Number.isInteger(target) && Number.isInteger(piece)) {
      Object.assign(st, { since: now, target, piece });
      return `pry ${body} ${target} ${piece}`;
    }
    return null;
  }
  const progress = (st, now, need) => (st.since === null ? null : Math.min(1, (now - st.since) / Math.max(1, need)));
  return { REACH, pieceAt, target, ms, create, frame, progress };
})();
