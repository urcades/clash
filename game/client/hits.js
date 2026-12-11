// Instant hits (docs/superpowers/specs/2026-12-11-instant-hits-design.md,
// slice 2): what a page's own fighter's blow meets first, worked out at
// contact from the bodies as this page draws them, so the blow's feedback
// (its sound, a splash of blood, the hit-pause, the struck body's flinch)
// does not wait for the server's reply. Nothing here changes what is sent
// or what the server judges; the reply still says what the blow did.
//
// The meeting is the server's order as the page knows it: Cut.preview's
// (by instant, then distance to the blade) on each body the strike names,
// and the other fighter's held weapons met on the way (Bout.weaponTouch):
// whichever the path meets first. A held weapon met first is a meeting of
// weapons: left to the server's `clash` frame, as before.
//
// Slice 3 (the predicted surface cut) builds on `first` and `surface`: the
// voxels `surface` gives are the ones the page may take out at once.
window.Hits = (() => {
  // The server's tissue indices (game/src/schema.rs Tissue) this needs.
  const BONE = 3, ARMOR = 9;
  // A splash at contact: thrown along the blade's travel, lifted a little,
  // at about this speed (m/s) and spread (the sideways share of it), as a
  // fresh spurt's burst (Blood.freshDrops' class 1) times `hits.splash_pm`.
  const SPLASH_SPEED = 2.5, SPLASH_SPREAD = 0.5, SPLASH_LIFT = 0.3, SPLASH_CLASS = 1;

  // What a voxel of tissue `t` is to a blow: "armour" (a body's own shell),
  // "bone", else "flesh" (skin, fat, muscle, nerve, organs, arteries).
  const kindOf = (t) => (t === ARMOR ? "armour" : t === BONE ? "bone" : "flesh");

  // The first thing a weapon (row `row`) moving along `samples` (blades in
  // world metres, a strike's path from its contact on: Bout.strikeLine's
  // `samples`) meets: of `bodies` (placed records { id, rigid: Cut.rigid's
  // placed this frame, with its `voxels` }) within `reach` (Cut.reach's),
  // and of `solids` (the foe's held weapons, Bout.solids'; may be empty).
  // `covered(id, voxel)` (optional) says whether a worn piece lies over a
  // body's voxel: a blow there meets the armour first. At most `cap` voxels
  // of each body are previewed (the first and those after it, for `surface`).
  // Returns null when it meets nothing; { kind: "weapon", firstAt, solid }
  // for a held weapon met first; else { kind ("flesh" | "bone" | "armour"),
  // body (its id), voxel ({ part, x, y, z, tissue, ... }), at (its centre,
  // world), firstAt (Cut.preview's), hits (the body's voxel indices met, in
  // order), rigid (the body's) }.
  function first(samples, bodies, reach, solids, row, covered, cap = 96) {
    const { Cut, Bout } = window;
    if (!samples || !samples.length) return null;
    let best = null;
    for (const v of bodies || []) {
      const r = v && v.rigid;
      if (!r || !r.count || !r.voxels) continue;
      const m = Cut.preview(samples, r, reach, Math.max(1, cap));
      if (m.first < 0 || !(m.firstAt < (best ? best.firstAt : Infinity))) continue;
      best = { body: v.id, index: m.first, firstAt: m.firstAt, hits: m.hits, rigid: r };
    }
    // a held weapon met before any body
    if (solids && solids.length && row) {
      const limit = best ? best.firstAt : Infinity;
      const w0 = Bout.weaponTouch(null, samples[0], solids, row);
      if (w0) return 0 <= limit ? { kind: "weapon", firstAt: 0, solid: w0.solid } : finish(best, covered);
      for (let k = 1; k < samples.length && k - 1 < limit; k++) {
        const w = Bout.weaponTouch(samples[k - 1], samples[k], solids, row);
        if (w && k - 1 + w.u <= limit) return { kind: "weapon", firstAt: k - 1 + w.u, solid: w.solid };
      }
    }
    return finish(best, covered);
  }
  function finish(best, covered) {
    if (!best) return null;
    const r = best.rigid, i = best.index, voxel = r.voxels[i];
    if (!voxel) return null;
    const at = [r.world[3 * i], r.world[3 * i + 1], r.world[3 * i + 2]];
    const kind = covered && covered(best.body, voxel) ? "armour" : kindOf(voxel.tissue);
    return { kind, body: best.body, voxel, at, firstAt: best.firstAt, hits: best.hits, rigid: r };
  }

  // The surface a blow that met flesh first goes through: of `met`'s hits
  // (first's), in the order met, the voxels of flesh before the first of
  // bone or a body's shell, at most `cap`; none when it met armour or bone
  // first. [{ index, voxel }].
  function surface(met, cap) {
    const out = [];
    if (!met || met.kind !== "flesh" || !(cap > 0)) return out;
    for (const i of met.hits) {
      const voxel = met.rigid.voxels[i];
      if (!voxel || kindOf(voxel.tissue) !== "flesh") break;
      out.push({ index: i, voxel });
      if (out.length >= cap) break;
    }
    return out;
  }

  // A clicked swing's momentum as the page can guess it (the server's
  // strike::apply without its roll and the striker's own speed): its attack
  // row's `base_momentum` (`def`) raised by its charge (0..1) at
  // `strike.charge_gain` (`gain`, thousandths: 1500 is 1.5 more at full).
  function swingMomentum(def, charge, gain) {
    const base = Math.max(0, Number(def && def.base_momentum) || 0);
    return (base * (1000 + Math.max(0, Number(gain) || 0) * Math.max(0, Math.min(1, Number(charge) || 0)))) / 1000;
  }

  // A splash of blood at contact for a blow through `soft` voxels of flesh
  // travelling along `travel` (any length, world): { n (drops: `share` of
  // a fresh spurt's burst of that size, Blood.freshDrops, with blood knobs
  // `k`), dir (unit), speed, spread }, or null for none.
  function splash(soft, travel, share, k) {
    const n = Math.round(Math.max(0, share) * window.Blood.freshDrops(soft, SPLASH_CLASS, k));
    if (!(n > 0)) return null;
    const t = travel || [0, 0, 0], l = Math.hypot(t[0], t[1], t[2]);
    const d = l > 0 ? [t[0] / l, t[1] / l + SPLASH_LIFT, t[2] / l] : [0, 1, 0], dl = Math.hypot(d[0], d[1], d[2]);
    return { n, dir: d.map((x) => x / dl), speed: SPLASH_SPEED, spread: SPLASH_SPREAD };
  }

  // The contact-to-feedback measure (a test aid: `window.duelHits()`, and
  // `?hitscheck` logs it): strikes sent, how many were felt at contact, and
  // the times (ms) from contact to first feedback and to the reply.
  const aid = () => ({ sent: 0, felt: 0, toFeel: [], toReply: [], since: 0 });
  function summary(a) {
    const q = (xs, p) => { if (!xs.length) return null; const s = xs.slice().sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10; };
    return { sent: a.sent, felt: a.felt, feel: { n: a.toFeel.length, median: q(a.toFeel, 0.5), p90: q(a.toFeel, 0.9), max: q(a.toFeel, 1) }, reply: { n: a.toReply.length, median: q(a.toReply, 0.5), p90: q(a.toReply, 0.9), max: q(a.toReply, 1) } };
  }

  return { first, surface, swingMomentum, splash, kindOf, aid, summary, BONE, ARMOR };
})();
