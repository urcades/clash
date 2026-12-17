// Deathmatch, slice 4: more than one foe
// (docs/superpowers/specs/2026-12-09-deathmatch-design.md, section 6). Which
// body a mind fights when there are several: the nearest it can see, held
// for `clone.target_hold_ms`; one that hurt it within `clone.target_hurt_ms`
// is preferred; a body that `clone.target_crowd` others are already
// fighting is left to them (Blocks' CROWD idea) while another is there to
// fight. Bots fight each other as readily as humans: a body is a body.
// The duel's clone has one foe and never asks.
//
//   Target.create() → a mind's choice
//   Target.knobs(values) → { holdMs, hurtMs, crowd }
//   Target.hurt(t, by, now): body `by` hurt it
//   Target.fighting(o, bodies, me) → how many bodies but `me` fight `o`:
//     living, within FIGHT_M of it, and choosing it (`target`) or, when
//     their choice is not known, facing it (within FIGHT_DEG)
//   Target.choose(t, me, bodies, now, k, sees) → the id it fights, or null
//     `me` { id, pos }; `bodies` [{ id, pos, yaw, alive, target?, weak? }] (every
//     other body, `target` its choice when known); `sees(o)` whether it can
//     see body `o` now
//   Target.crowded(t) → whether its foe was crowded when last chosen
window.Target = (() => {
  const FIGHT_M = 3; // m: a body this near another and on it fights it
  const FIGHT_DEG = 60; // and facing it this nearly
  const WEAK_PULL = 0.4; // (crippling) a body down counts this share of its distance
  const create = () => ({ id: null, since: -Infinity, hurtBy: null, hurtAt: -Infinity, crowd: 0, switches: 0 });
  function knobs(values = {}) {
    const v = (key, d) => (Number.isFinite(Number(values[key])) ? Number(values[key]) / 1000 : d);
    return { holdMs: v("clone.target_hold_ms", 4000), hurtMs: v("clone.target_hurt_ms", 3000), crowd: v("clone.target_crowd", 2) };
  }
  function hurt(t, by, now) {
    t.hurtBy = by;
    t.hurtAt = now;
  }
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  function fighting(o, bodies, me) {
    let n = 0;
    for (const b of bodies) {
      if (b.id === o.id || b.id === me || !b.alive || flat(b.pos, o.pos) > FIGHT_M) continue;
      if (b.target !== undefined && b.target !== null) { if (b.target === o.id) n++; continue; }
      if (!Number.isFinite(b.yaw)) continue;
      // (a body faces -z at yaw 0, as Clone's: its forward is (-sin, -cos))
      const dx = o.pos[0] - b.pos[0], dz = o.pos[2] - b.pos[2], d = Math.hypot(dx, dz) || 1;
      const cos = (-Math.sin(b.yaw) * dx - Math.cos(b.yaw) * dz) / d;
      if (cos >= Math.cos((FIGHT_DEG * Math.PI) / 180)) n++;
    }
    return n;
  }
  function choose(t, me, bodies, now, k, sees = () => true) {
    const alive = bodies.filter((b) => b.id !== me.id && b.alive);
    const byId = (id) => alive.find((b) => b.id === id) || null;
    const pick = (id) => {
      if (id !== t.id) { t.id = id; t.since = now; t.switches++; }
      const o = byId(id);
      t.crowd = o ? fighting(o, bodies, me.id) : 0;
      return id;
    };
    // one that just hurt it, while it lives
    if (t.hurtBy !== null && now - t.hurtAt <= k.hurtMs && byId(t.hurtBy)) return pick(t.hurtBy);
    // the one it chose, held a while while it lives
    if (t.id !== null && byId(t.id) && now - t.since < k.holdMs) return pick(t.id);
    if (!alive.length) { t.id = null; t.crowd = 0; return null; }
    // the nearest it sees and few enough others fight; else the nearest it
    // sees; else the nearest of all (it goes looking)
    // (crippling, the owner: bots seek out the vulnerable: a body down,
    // crawling or dragging itself counts WEAK_PULL as far)
    const near = alive.map((b) => ({ b, d: flat(b.pos, me.pos) * (b.weak ? WEAK_PULL : 1) })).sort((a, b) => a.d - b.d);
    const seen = near.filter((e) => sees(e.b));
    const open = seen.find((e) => fighting(e.b, bodies, me.id) < k.crowd);
    return pick((open || seen[0] || near[0]).b.id);
  }
  const crowded = (t, k) => t.crowd >= k.crowd;
  return { create, knobs, hurt, fighting, choose, crowded, FIGHT_M, FIGHT_DEG, WEAK_PULL };
})();
