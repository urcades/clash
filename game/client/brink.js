// Solid bodies and pushes, slice 5: the minds push. The clone's (and the
// deathmatch bots', the same mind) sense of edges: where a body stands
// near a drop (a ledge with a fall past `dropM`, or spikes below), and
// its choices with it. It drives you toward a drop that is behind you
// (round to put it there, then in close, its blows the ones that push
// hard, pressing after a shove), and keeps its own back from one (off
// the line, and away after being shoved). One rule for both bodies: no
// special move, only where it walks and which of its blows it prefers.
// Pure but for its own small memory; the page and the duel simulator use
// it alike.
//
//   Brink.DEFAULTS; Brink.knobs(values) → k (the `clone.edge_*` knobs, in m,
//     ms and shares)
//   Brink.sense(b, H, p, dir, k) → the drop a body at feet p ([x, y, z])
//     meets going along `dir` ([x, z], unit) within k.lookM, or null: {
//     dist (m), fall (m), spikes, deadly (0..1) }. It follows the floor a
//     step at a time (STEP m), down small steps; a wall (a parapet) on the
//     way stops it: no drop that way. Cheap: some 16 ground looks.
//   Brink.around(b, H, p, k) → the nearest deadly drop round p (DIRS ways),
//     as sense's with `dir`, or null
//   Brink.create() → st;  Brink.reset(st)
//   Brink.decide(st, d, ctx, k, now) → { decision, pushy, press, kind, say }: the
//     decision (the feet's, as the other layers wrap it) with its goal
//     changed for the edge: "back" (its own back near a drop: off the
//     line), "press" (you shoved near a drop: in at once), "drive" (a
//     drop behind you: in, kept on the line), "round" (a drop near you, not behind
//     you: round to put it there); null: `d` as it is. `pushy` (0..1): how
//     much its next blow should be one that pushes (Blade.plan's
//     knobs.pushy; Gear's ctx.pushy: the shield's shove, two hands on the
//     spear); `press`: it stays in for the next blow (Feet's knobs.press).
//     ctx { b (the place), hazard (Hazard's H or null), me, you
//     ([x, y, z] feet), youDown, youAlive, radii (both bodies' radii, m),
//     stand (its striking distance, m), shovedMe, shovedYou (ms since the
//     last shove each took; Infinity: none), take (it is taking a thing) }
window.Brink = (() => {
  const STEP = 0.25; // m between the ground looks along a way
  const WALL_R = 0.12; // m: the hull a way is looked along with (a parapet stops it)
  const DIRS = 12; // ways looked round a body for its nearest drop
  const SENSE_MS = 200; // ms: the edges looked for again at most this often
  const BACK_HOLD_MS = 700; // ms it keeps stepping off the line once it starts
  const SIDE_M = 1.2; // m it steps off the line
  const ROOM_R = 0.3; // m: the hull a place to stand is tried with
  const PUSH_M = 1.5; // m: you this near the drop, its blows the ones that push
  const NEAR_PAD = 2; // m past its look it plays your edge from
  const MIN_DEADLY = 0.3; // a drop less deadly than this (by `want`) is not played
  const BEHIND = Math.cos((40 * Math.PI) / 180); // the drop "behind you" within 40° of its push
  const VIA = Math.cos((70 * Math.PI) / 180); // farther round than this, it goes by your side first
  const DEFAULTS = Object.freeze({ on: true, want: 1, dropM: 1.5, deadM: 6, lookM: 4, driveM: 3, backM: 1.5, pressMs: 1500 });
  // the knobs (thousandths, as every knob): clone.edge_pm (how much it
  // plays the edges, 0 off), clone.edge_drop_mm (a fall this deep is a
  // drop), clone.edge_dead_mm (a fall this deep counts as deadly as
  // spikes), clone.edge_look_mm (how far it looks for one),
  // clone.edge_drive_mm (you this near a drop, it plays it),
  // clone.edge_back_mm (its own back this near one, it steps off the
  // line), clone.edge_press_ms (how long after a shove it presses, or
  // steps away)
  function knobs(values) {
    const v = (key, d) => { const x = values && values[key] !== undefined && values[key] !== null ? Number(values[key]) : NaN; return Number.isFinite(x) ? x / 1000 : d; };
    const want = Math.max(0, Math.min(1, v("clone.edge_pm", 1000) / 1000));
    return {
      on: want > 0, want, dropM: v("clone.edge_drop_mm", 1500) / 1000, deadM: Math.max(0.1, v("clone.edge_dead_mm", 6000) / 1000),
      lookM: v("clone.edge_look_mm", 4000) / 1000, driveM: v("clone.edge_drive_mm", 3000) / 1000, backM: v("clone.edge_back_mm", 1500) / 1000,
      pressMs: v("clone.edge_press_ms", 1500),
    };
  }

  const P = () => window.Place;
  const STEP_UP = 0.3; // m: a body's step (Move.C.STEP)
  // whether spikes stand at feet (x, y, z) (Hazard's zones)
  function spiked(H, x, y, z) {
    if (!H || !H.zones) return false;
    for (const zn of H.zones) if (zn.kind === "spikes" && x >= zn.at[0] && x <= zn.at[2] && z >= zn.at[1] && z <= zn.at[3] && y >= zn.y0 - 0.5 && y <= zn.y1 + 0.5) return true;
    return false;
  }

  function sense(b, H, p, dir, k = DEFAULTS) {
    if (!b) return null;
    const Pl = P();
    let y = p[1];
    for (let d = STEP; d <= k.lookM + 1e-9; d += STEP) {
      const x = p[0] + dir[0] * d, z = p[2] + dir[1] * d;
      if (Pl.hits(b, [x, y + STEP_UP, z], 1.2, WALL_R)) return null; // (a wall or a parapet: no way over it)
      // (no ground found: a look on a cell's very edge (a way along an
      // axis); looked again a hair over, and still none, nothing there is
      // counted, not a bottomless drop)
      const g = Pl.groundAt(b, x, z, y, STEP_UP) ?? Pl.groundAt(b, x + 1e-4, z + 1e-4, y, STEP_UP);
      if (g === null) continue;
      const fall = y - g;
      if (fall > STEP_UP + 1e-6) {
        const spikes = spiked(H, x, g, z);
        if (fall >= k.dropM || spikes) return { dist: d, fall, spikes, deadly: spikes ? 1 : Math.min(1, fall / k.deadM) };
      }
      y = g; // (on down a small step, as a pushed body goes)
    }
    return null;
  }

  function around(b, H, p, k = DEFAULTS) {
    let best = null;
    for (let i = 0; i < DIRS; i++) {
      const a = (2 * Math.PI * i) / DIRS, dir = [Math.sin(a), Math.cos(a)];
      const e = sense(b, H, p, dir, k);
      if (e && e.deadly * k.want >= MIN_DEADLY && (!best || e.dist < best.dist)) best = { ...e, dir };
    }
    return best;
  }

  const create = () => ({ at: -Infinity, you: null, back: null, behind: null, backUntil: -Infinity, backGoal: null, kind: null, counts: { back: 0, press: 0, drive: 0, round: 0 } });
  const reset = (st) => Object.assign(st, create(), { counts: st.counts });

  const unit = (dx, dz) => { const n = Math.hypot(dx, dz); return n > 1e-9 ? [dx / n, dz / n] : null; };

  // a place off the line from you that has no drop at its back (nor on the
  // way there): its sides and forward-sides, the one with its back the
  // farthest from a drop
  function offLine(b, H, me, you, k) {
    const u = unit(you[0] - me[0], you[2] - me[2]);
    if (!u) return null;
    let best = null;
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      const c = Math.cos(a), s = Math.sin(a), dir = [u[0] * c - u[1] * s, u[0] * s + u[1] * c];
      const way = sense(b, H, me, dir, { ...k, lookM: SIDE_M + 0.5 });
      if (way && way.deadly * k.want >= MIN_DEADLY) continue;
      const q = [me[0] + dir[0] * SIDE_M, me[1], me[2] + dir[1] * SIDE_M];
      const bu = unit(q[0] - you[0], q[2] - you[2]);
      const back = bu ? sense(b, H, q, bu, k) : null;
      const room = back && back.deadly * k.want >= MIN_DEADLY ? back.dist : k.lookM + 1;
      if (!best || room > best.room + 1e-6) best = { goal: [q[0], q[2]], room };
    }
    return best;
  }

  function decide(st, d, ctx, k = DEFAULTS, now = 0) {
    const none = { decision: d, pushy: 0, press: false, kind: null, say: null };
    if (!k.on || !d || !ctx || !ctx.b || !ctx.me || !ctx.you) { st.kind = null; return none; }
    const mode = d.mode || "fight";
    if (mode === "flee" || mode === "regear" || mode === "yield" || mode === "helpless" || mode === "cower" || mode === "plead" || ctx.take || d.take) { st.kind = null; return none; }
    const me = ctx.me, you = ctx.you;
    if (now - st.at >= SENSE_MS) {
      st.at = now;
      st.you = ctx.youAlive === false || ctx.youDown ? null : around(ctx.b, ctx.hazard, you, k);
      const bu = unit(me[0] - you[0], me[2] - you[2]);
      st.back = bu ? sense(ctx.b, ctx.hazard, me, bu, k) : null;
      // (the way its push sends you: the drop that way, if any)
      st.behind = bu && st.you ? sense(ctx.b, ctx.hazard, you, [-bu[0], -bu[1]], k) : null;
    }
    const face = Math.atan2(me[0] - you[0], me[2] - you[2]);
    const shovedMe = Number.isFinite(ctx.shovedMe) && ctx.shovedMe < k.pressMs;
    const shovedYou = Number.isFinite(ctx.shovedYou) && ctx.shovedYou < k.pressMs;
    const out = (kind, decision, pushy, say, press = false) => { if (st.kind !== kind) st.counts[kind]++; st.kind = kind; return { decision, pushy, press, kind, say }; };
    // ---- its own back: off the line (farther out after a shove) ----
    const backM = k.backM * (shovedMe ? 2 : 1);
    // (only with you near and on its level: a shove comes from there)
    const near = Math.hypot(you[0] - me[0], you[2] - me[2]) <= k.lookM + NEAR_PAD && Math.abs(you[1] - me[1]) <= 1;
    const backNear = near && st.back && st.back.deadly * k.want >= MIN_DEADLY && st.back.dist <= backM;
    if (backNear && (now >= st.backUntil || !st.backGoal)) {
      const o = offLine(ctx.b, ctx.hazard, me, you, k);
      st.backGoal = o ? o.goal : null;
      st.backUntil = now + BACK_HOLD_MS;
    }
    if (now < st.backUntil && st.backGoal) {
      return out("back", { ...d, goal: st.backGoal, face, pace: null, dash: false, dashIn: false }, 0, shovedMe ? "shoved: away from the edge" : "its back to the edge: off the line");
    }
    st.backGoal = null;
    if (mode !== "fight" || ctx.youDown || ctx.youAlive === false) { st.kind = null; return none; }
    const E = st.you;
    if (!E || E.dist > k.driveM) { st.kind = null; return none; }
    const u = unit(you[0] - me[0], you[2] - me[2]);
    // (only near you and on your level: from afar its way to you is its own)
    if (!u || Math.hypot(you[0] - me[0], you[2] - me[2]) > k.lookM + NEAR_PAD || Math.abs(you[1] - me[1]) > 1) { st.kind = null; return none; }
    const B = st.behind && st.behind.deadly * k.want >= MIN_DEADLY && st.behind.dist <= k.driveM ? st.behind : null;
    const along = B ? 1 : u[0] * E.dir[0] + u[1] * E.dir[1];
    // (its striking distance: close enough to strike and to follow, not
    // so close its blows cannot reach)
    const close = Math.max(ctx.radii || 0.5, 0) + 0.05;
    const stand = Math.max(close, Number.isFinite(ctx.stand) ? ctx.stand : 1.2);
    // (its pushing blows only once a shove would carry you over: the
    // heavies cost it wind and land less; farther, its blows as they come)
    const pushy = (B || E).dist <= PUSH_M ? Math.min(1, k.want * (B || E).deadly) : 0;
    // (stepping in to strike, the feet's own goal (on this line); else held
    // on the line at the feet's distance, never circled off it; pressing,
    // in to its striking distance)
    const feetAt = d.goal ? Math.hypot(d.goal[0] - you[0], d.goal[1] - you[2]) : stand;
    const onLine = (at) => (d.intent === "in" && d.goal ? d.goal : [you[0] - u[0] * at, you[2] - u[1] * at]);
    const faceIn = d.intent === "in" && Number.isFinite(d.face) ? d.face : face; // (stepping in, the blow's own facing)
    // ---- you shoved near a drop: in at once ----
    if (shovedYou && along > 0) return out("press", { ...d, goal: onLine(stand), face: faceIn, pace: null, run: false }, pushy, "pressing after the shove", true);
    // ---- the drop behind you: in, blows that push ----
    if (along >= BEHIND) return out("drive", { ...d, goal: onLine(Math.max(close, feetAt)), face: faceIn, pace: null, run: false }, pushy, "driving you to the edge", true);
    // ---- the drop near you, not behind you: round to put it there ----
    const s = [you[0] - E.dir[0] * stand, you[2] - E.dir[1] * stand];
    const v = unit(me[0] - you[0], me[2] - you[2]) || [-E.dir[0], -E.dir[1]];
    // (only where a body stands, on your level: else no room behind you
    // that way, and it fights as it would)
    const Pl = P(), standsAt = (q) => { const g = Pl.groundAt(ctx.b, q[0], q[1], you[1], STEP_UP); return g !== null && Math.abs(g - you[1]) <= STEP_UP + 0.05 && !Pl.hits(ctx.b, [q[0], g + STEP_UP, q[1]], 1.2, ROOM_R); };
    if (!standsAt(s)) { st.kind = null; return none; }
    let goal = s;
    if (v[0] * -E.dir[0] + v[1] * -E.dir[1] < VIA) {
      // (by your side first: never walking through you or along the edge)
      const side = v[0] * -E.dir[1] + v[1] * E.dir[0] >= 0 ? 1 : -1;
      const w = [-E.dir[1] * side, E.dir[0] * side];
      goal = [you[0] + (w[0] - E.dir[0] * 0.5) * stand, you[2] + (w[1] - E.dir[1] * 0.5) * stand];
      if (!standsAt(goal)) { st.kind = null; return none; }
    }
    return out("round", { ...d, goal, face: Math.atan2(me[0] - you[0], me[2] - you[2]), pace: null }, 0, "round to put the edge behind you");
  }

  return { DEFAULTS, knobs, sense, around, create, reset, decide, spiked, STEP, DIRS, SENSE_MS, BACK_HOLD_MS, SIDE_M, MIN_DEADLY };
})();
