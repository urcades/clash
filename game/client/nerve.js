// Nerve: the player's psyche, worn down by the violence it sees and does
// (Ed, 2026-12-19: "if incredibly violent scenes happen in front of the
// player ... it starts to negatively impact their psychology"; the design
// doc "Nerve: a psyche that violence wears down"). The first, simple cut:
// the page's own, kept in the browser, nothing on the server.
//
// Pure. Times are wall-clock ms (Date.now()) so what is kept fades while
// the page is shut too. Values are shares, 0..1.
//
// - Shock: the jolt of what just happened, halving every SHOCK_HALF_MS.
//   A share of each shock sinks into wear, which only falls in quiet
//   (faster in the town, out of a fight). Strain = shock + wear.
// - Hardening, per kind: each sight of a kind hardens a little, and it
//   wears off in quiet; so the first death in a long while lands at full
//   weight and the tenth in a minute at half.
// - Only what the player perceives counts (the page tests the eye cone
//   and the place's ray: `seen`); a kill counts more the closer it was.
// - The ledger: what was witnessed and done, kept for good. Traits are
//   read from it (hollow, cruel, ruthless, kind), and with the strain of
//   the moment they make a bearing that the town's folk remark on.
//
//   Nerve.create(saved) → a nerve (saved: what `save` gave, or null)
//   Nerve.witness(n, kind, base, metres, now) a sight; Nerve.kill(n, metres, pleading, now)
//   Nerve.spare(n) a pleading foe left alone; Nerve.calm(n, share, now) eased by a kind word; Nerve.died(n, now) the player's own death
//   Nerve.ease(n, now, calm) once a frame; Nerve.strain(n, now) → 0..1
//   Nerve.state(n, now) → "level" | "shaken" | "rattled"
//   Nerve.traits(n) → { hollow, cruel, ruthless, kind }; Nerve.bearing(n, now) → a word or null
//   Nerve.shake(t, n, now) → a roll of the view (radians); Nerve.look(n, now) → { grey, edge }
window.Nerve = (() => {
  const SHOCK_HALF_MS = 20000;
  const WEAR_SHARE = 0.15; // of each shock, sunk into wear
  const QUIET_MS = 30000; // no new shock for this long and wear falls
  const WEAR_FALL = [0.004, 0.012]; // a second: in quiet, and in the town's calm
  const HARD_GROW = 0.06, HARD_MAX = 0.8, HARD_HALF_MS = 10 * 60000;
  const NEAR_M = 3, HALF_M = 12, FAR_M = 40;
  const SHAKEN = 0.3, RATTLED = 0.55;
  const SHAKE_MRAD = 10, SHAKE_HZ = 6; // (the cower's own tremble)
  // the ledger's thresholds for a trait
  const HOLLOW_SEEN = 30, CRUEL_KILLS = 2, RUTHLESS_KILLS = 12, KIND_SPARED = 2;
  const KINDS = ["death", "gore", "killing"];

  function create(saved) {
    const n = { shock: 0, shockAt: 0, wear: 0, quietAt: 0, easedAt: 0, hard: {}, hardAt: 0,
      ledger: { seen: 0, kills: 0, close: 0, pleading: 0, spared: 0 } };
    for (const k of KINDS) n.hard[k] = 0;
    if (saved && typeof saved === "object") {
      for (const k of ["shock", "shockAt", "wear", "quietAt", "hardAt"]) if (Number.isFinite(saved[k])) n[k] = saved[k];
      if (saved.hard) for (const k of KINDS) if (Number.isFinite(saved.hard[k])) n.hard[k] = saved.hard[k];
      if (saved.ledger) for (const k of Object.keys(n.ledger)) if (Number.isFinite(saved.ledger[k])) n.ledger[k] = saved.ledger[k];
    }
    return n;
  }
  const save = (n) => ({ shock: n.shock, shockAt: n.shockAt, wear: n.wear, quietAt: n.quietAt, hard: { ...n.hard }, hardAt: n.hardAt, ledger: { ...n.ledger } });
  const shockAt = (n, now) => n.shock * Math.pow(0.5, Math.max(0, now - n.shockAt) / SHOCK_HALF_MS);
  const strain = (n, now) => Math.max(0, Math.min(1, shockAt(n, now) + n.wear));

  // hardening wears off in quiet
  function soften(n, now) {
    const f = Math.pow(0.5, Math.max(0, now - n.hardAt) / HARD_HALF_MS);
    for (const k of KINDS) n.hard[k] *= f;
    n.hardAt = now;
  }
  // a shock of `kind`, `base` 0..1 before hardening: what it came to
  function take(n, kind, base, now) {
    if (!(base > 0)) return 0;
    soften(n, now);
    const h = n.hard[kind] || 0, got = base * (1 - h);
    n.hard[kind] = Math.min(HARD_MAX, h + HARD_GROW * base * 4);
    n.shock = Math.min(1, shockAt(n, now) + got);
    n.shockAt = now;
    n.wear = Math.min(1, n.wear + got * WEAR_SHARE);
    n.quietAt = now;
    return got;
  }
  // nearer is worse: whole within NEAR_M, half at HALF_M, none past FAR_M
  function near(m) {
    if (!(m > NEAR_M)) return 1;
    if (m >= FAR_M) return 0;
    const half = Math.pow(0.5, (m - NEAR_M) / (HALF_M - NEAR_M));
    return half * (1 - (m - NEAR_M) / (FAR_M - NEAR_M));
  }
  function witness(n, kind, base, metres, now) {
    const got = take(n, kind, base * near(metres), now);
    if (got > 0.05) n.ledger.seen++;
    return got;
  }
  // (Grossman's killing distance: the closer, the heavier) a kill by the
  // player at `metres`; `pleading`: the body was pleading or cowering
  function kill(n, metres, pleading, now) {
    const base = metres < 1.5 ? 0.5 : metres < 5 ? 0.35 : metres < 30 ? 0.22 : 0.15;
    n.ledger.kills++;
    if (metres < 5) n.ledger.close++;
    if (pleading) n.ledger.pleading++;
    return take(n, "killing", base + (pleading ? 0.3 : 0), now);
  }
  function spare(n) { n.ledger.spared++; }
  // a kind word, a cup by the fire: shock and wear eased by `share` 0..1
  function calm(n, share, now) {
    n.shock = shockAt(n, now) * (1 - share); n.shockAt = now;
    n.wear *= 1 - share;
  }
  // the player's own death: the moment's nerve goes with the body; the
  // ledger stays
  function died(n, now) {
    n.shock = 0; n.wear = 0; n.shockAt = now; n.quietAt = now;
    for (const k of KINDS) n.hard[k] = 0;
  }
  // once a frame: wear falls in quiet, faster when `calm` (the town, no fight)
  function ease(n, now, calm) {
    const dt = n.easedAt ? Math.min(1000, Math.max(0, now - n.easedAt)) / 1000 : 0;
    n.easedAt = now;
    if (now - n.quietAt < QUIET_MS || n.wear <= 0) return;
    n.wear = Math.max(0, n.wear - WEAR_FALL[calm ? 1 : 0] * dt);
  }
  function state(n, now) {
    const s = strain(n, now);
    return s >= RATTLED ? "rattled" : s >= SHAKEN ? "shaken" : "level";
  }
  function traits(n) {
    const l = n.ledger;
    const cruel = l.pleading >= CRUEL_KILLS;
    const kind = l.spared >= KIND_SPARED && l.pleading === 0;
    return { hollow: l.seen >= HOLLOW_SEEN, cruel, ruthless: !cruel && !kind && l.kills >= RUTHLESS_KILLS && l.spared === 0, kind };
  }
  // what shows on the player's face, most telling first: the moment's
  // shaking, cruelty, the hollow look, ruthlessness, kindness; null: nothing
  function bearing(n, now) {
    const t = traits(n), s = state(n, now);
    if (s === "rattled") return "shaken";
    if (t.cruel) return t.hollow ? "hungry" : "cruel";
    if (t.hollow) return "hollow";
    if (s === "shaken") return "shaken";
    if (t.ruthless) return "ruthless";
    if (t.kind) return "kind";
    return null;
  }
  // the hands' tremble: nothing below SHAKEN
  function shake(t, n, now) {
    const s = strain(n, now);
    if (s < SHAKEN) return 0;
    const w = Math.min(1, (s - SHAKEN) / (1 - SHAKEN)) * SHAKE_MRAD / 1000;
    return w * (0.6 * Math.sin(2 * Math.PI * SHAKE_HZ * t) + 0.4 * Math.sin(2 * Math.PI * SHAKE_HZ * 1.6 * t + 1.3));
  }
  // the screen: colour drained (`grey`) and the edges closing in (`edge`), 0..1
  function look(n, now) {
    const s = strain(n, now), jolt = Math.max(0, 1 - (now - n.shockAt) / 600) * Math.min(1, n.shock * 2);
    return { grey: Math.min(0.85, s * 0.9), edge: Math.min(1, Math.max(0, (s - 0.15) / 0.7) * 0.8 + jolt * 0.4) };
  }
  return { create, save, witness, kill, spare, calm, died, ease, strain, state, traits, bearing, shake, look, near, KINDS };
})();
