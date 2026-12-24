// The town's people as bodies that can be hurt (Ed, 2026-12-24: "I think
// it'd add a lot of interesting emergent behavior if they were full bodies
// that could be harmed"). The townsfolk (town.js) are drawn by the page
// alone; a full body costs the page about 1 ms a frame and the server's
// fighters go to 16, so only a few are one at a time: those you could hurt
// now, those near a fight, and the nearest guards. One made
// full stands where it was drawn, in its own look, and goes on with its day
// until something happens to it. This file says who, and what each does;
// main.js makes the bodies (`town` lines) and walks them. Pure: no page, no
// clock but the times given (ms).
//
//   Harm.can(f) → whether one of the folk can be made full (anyone
//     but the inn's people and the Usher, the way into the matches)
//   Harm.wanted(folk, who, alarm, called, now) → their indices, the most
//     pressing first, at most MOST. who: { p [x, y, z], yaw, pitch, armed, aim (rad: how
//     wide the aim is, or null) }; alarm: { x, z, at } the last violence, or
//     null; called: whether the guards are out for the player
//   Harm.rec(i, f) → a full body's record: { i, f, guard, mode, since, hurt }
//     mode: "calm" (goes on with its day), "flee", "plead", "fight" (with its fists), "hunt" (a
//     guard's), "home" (walks back to its day)
//   Harm.struck(t, now): it was hurt. Harm.scare(t, now): it saw it
//   Harm.after(t, s, now) → the mode it goes to now, "gone" (hurt and out of
//     sight: it goes to be looked after, not seen again) or null. s: { far
//     (m from the player), seen (whether the player could see it), called,
//     weak (too hurt to fight),
//     alarmAt, there (whether it is back at its place) }
//   Harm.back(f) → [x, z] where its day goes on from here (its way's next
//     point set to it)
window.Harm = (() => {
  const MOST = 11, ROOM = 14; // full at once, the guards among them; and while some are on their way out (the server stands 16, you and the Pit's fighter among them)
  // m: anyone so near is one, before a blow could reach them (Ed, 2026-12-24:
  // "i can't tell who's who without attacking"); further with a weapon out;
  // one already full keeps its place against one KEEP nearer
  const NEAR = 8, NEAR_ARMED = 10, KEEP = 1;
  const AIM_M = 50; // m: how far an aim is looked along
  const ROUND = 12, ROUND_MS = 10000; // m, ms: those by a fight just now
  const GUARD_IN = 56, GUARD_OUT = 62, GUARDS = 3, CALLED_M = 130; // m: the guards, near enough to be drawn; at most so many of them full; how far off a shout is heard
  const PLEAD_MS = 12000, CALM_MS = 25000, HUNTED_M = 18, AWAY_M = 30, LOST_M = 60; // ms, m

  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const can = (f) => !f.gone && !f.away && (f.role === "guard" || f.kind === "walk" || f.kind === "browse" || f.kind === "street" || (f.kind === "keeper" && f.name !== "keeper-usher"));

  function wanted(folk, who, alarm, called, now) {
    const out = [], guards = [];
    folk.forEach((f, i) => {
      if (!can(f)) return;
      const dx = f.x - who.p[0], dz = f.z - who.p[2], d = Math.hypot(dx, dz), full = f.full !== undefined;
      // (busy: hurt, frightened or hunting: it stays one until that is over)
      if (f.busy) { out.push([-2, i]); return; }
      if (f.role === "guard") {
        if (d < (called ? CALLED_M : full ? GUARD_OUT : GUARD_IN)) guards.push([d, i]);
        return;
      }
      const off = d > 0.5 ? Math.abs(wrap(Math.atan2(-dx, -dz) - who.yaw)) : 0;
      if (d < (who.armed ? NEAR_ARMED : NEAR)) out.push([(d * (1 + off / 6) - (full ? KEEP : 0)) / 100, i]);
      else if (who.aim !== null && d < AIM_M && off < who.aim + 0.6 / Math.max(1, d)) out.push([0.1 + off, i]);
      else if (alarm && now - alarm.at < ROUND_MS && Math.hypot(f.x - alarm.x, f.z - alarm.z) < ROUND) out.push([1 + d / 100, i]);
      // (one already full stays so while nobody else needs its place, but far off)
      else if (full && d < GUARD_OUT) out.push([10 + d, i]);
    });
    // (Ed, 2026-12-24, more guards: the nearest few, so there is room for the others)
    for (const [d, i] of guards.sort((a, b) => a[0] - b[0]).slice(0, GUARDS)) out.push([-1 + d / 1000, i]);
    return out.sort((a, b) => a[0] - b[0]).slice(0, MOST).map((r) => r[1]);
  }

  const rec = (i, f) => ({ i, f, guard: f.role === "guard", mode: "calm", since: 0, hurt: false, goal: null, goalAt: -Infinity, posing: false, blows: 0, blowAt: 0 });
  function go(t, mode, now) {
    if (t.mode === mode) return;
    if (t.f.kind === "keeper" && !t.f.post) t.f.post = [t.f.x, t.f.z]; // (where it keeps its shop from)
    t.mode = mode; t.since = now; t.goal = null; t.goalAt = -Infinity;
    t.f.busy = mode !== "calm";
  }
  // struck, one in four stands and begs, one fights back, the others run
  // (the watch at the gates and the gallery: they stand their ground)
  const nature = (t) => (/gate|guard/.test(t.f.name || "") ? "fight" : ["plead", "fight", "flee", "flee"][(t.f.seed >>> 4) % 4]);
  function struck(t, now) {
    const again = t.hurt;
    t.hurt = true;
    if (t.guard) go(t, "hunt", now); else if (!again) go(t, nature(t), now);
  }
  function scare(t, now) {
    if (!t.guard && (t.mode === "calm" || t.mode === "home")) go(t, "flee", now);
  }
  function after(t, s, now) {
    const quiet = now - Math.max(s.alarmAt, t.since);
    if (t.guard) return s.called ? (t.mode === "hunt" ? null : "hunt") : t.mode === "hunt" ? "home" : t.mode === "home" && s.there ? "calm" : null;
    if (t.mode === "plead") return quiet > PLEAD_MS || s.far > HUNTED_M ? "flee" : null;
    if (t.mode === "fight") return s.weak || s.far > HUNTED_M ? "flee" : null;
    if (t.mode === "flee") {
      if (t.hurt) return s.far > LOST_M || (s.far > AWAY_M && !s.seen) ? "gone" : null;
      return s.far > AWAY_M || (quiet > CALM_MS && s.far > HUNTED_M) || quiet > 3 * CALM_MS ? "home" : null;
    }
    return t.mode === "home" && s.there ? "calm" : null;
  }

  function back(f) {
    if (f.kind === "street") return window.Street.back(f);
    if (f.kind === "keeper") return f.post;
    if (f.kind === "browse") { const s = f.shop[f.spot]; return [s.x, s.z]; }
    const pts = f.ways[f.way];
    let best = 0;
    pts.forEach((p, i) => { if (Math.hypot(p[0] - f.x, p[1] - f.z) < Math.hypot(pts[best][0] - f.x, pts[best][1] - f.z)) best = i; });
    f.next = Math.max(1, best);
    return pts[f.next].slice();
  }

  return { can, wanted, rec, go, struck, scare, after, back, MOST, ROOM };
})();
