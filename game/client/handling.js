// What the hands do besides holding, for main.js: a reload (the gun tipped
// and turned over, the other hand to the magazine's well, to the belt and
// back), a throw's wind-up and swing (a hand grenade's, any weapon's), and
// both hands at work on a part of the body (wrapping a wound, a piece of
// armour strapped, an arrow pulled). Poses only: when a round is in, when a
// thing leaves the hand and when a wrap is done are as they were. Each is a
// function of its clock alone, so it is the same on every page; the bots'
// restatement is crates/bots/src/page/arms.rs. Pure; assigns window.Handling.
window.Handling = (() => {
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const lerp = (a, b, u) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u);
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((c) => c / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const clamp1 = (u) => Math.max(0, Math.min(1, u));
  const smooth = (u) => { const c = clamp1(u); return c * c * (3 - 2 * c); };
  // Where `keys` ([[u, value (0..1)], …]) are at `u`, eased between them.
  function along(keys, u) {
    if (u <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (u <= keys[i][0]) return keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * smooth((u - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
    return keys[keys.length - 1][1];
  }

  // ---- a reload ----
  // By gun: where the other wrist goes to feed it (cells of its model: down,
  // along the bore, out to that hand's side), and how the gun is held for it
  // (radians its muzzle is raised and it is turned over to that hand, m it
  // sinks and is drawn in).
  const ONE = { tip: 0.45, cant: 0.5, drop: 0, back: 0.08 }, LONG = { tip: 0.4, cant: 0.6, drop: -0.02, back: 0 }, LOW = { tip: 0.2, cant: 0.4, drop: -0.04, back: 0 };
  const FEEDS = {
    pistol: { at: [5, -3, 1], ...ONE }, smg: { at: [7, -5, 1], ...ONE }, "charge-pistol": { at: [5.5, -4, 1], ...ONE },
    revolver: { at: [1, 0, 3], ...ONE, tip: 0.7 }, "hand-cannon": { at: [1.5, 0, 3], ...ONE, tip: 0.7 },
    rifle: { at: [8, 0, 1], ...LONG }, carbine: { at: [9, 0, 1], ...LONG }, "burst-rifle": { at: [9, -5, 3], ...LONG }, beam: { at: [5, 0, 2], ...LONG },
    shotgun: { at: [4, 1, 2], ...LONG }, "slug-gun": { at: [4, 1, 2], ...LONG }, "grenade-launcher": { at: [6, 2, 3], ...LONG },
    sniper: { at: [6, -1, 2], ...LOW }, lmg: { at: [8, 2, 5], ...LOW }, gatling: { at: [8, 1, 4], ...LOW }, flamethrower: { at: [6, 2, 4], ...LOW },
  };
  // A magazine's: the other hand at the gun's well (0), at the belt (1), by
  // the share of the reload; how far that hand has left where it holds.
  const MAGAZINE = [[0.12, 0], [0.2, 0], [0.42, 1], [0.52, 1], [0.76, 0], [0.86, 0]];
  // A round's: from the belt to the gun and back.
  const ROUND = [[0, 1], [0.08, 1], [0.55, 0], [0.7, 0], [1, 1]];
  // Gun.pose's `work` for `weapon` (its `kind`, held in `side`) `u` (0..1)
  // of the way through a reload of `rounds` rounds put in one at a time
  // (0: a magazine), the other hand free for it or not (then the gun is
  // brought down to the belt instead).
  function reload(weapon, u, rounds, side, free) {
    const F = FEEDS[weapon] || (window.Gun.holdOf(weapon, "one").butt ? FEEDS.rifle : FEEDS.pistol), sign = side === "left" ? -1 : 1;
    const n = Math.max(0, Math.round(rounds)), edge = n ? Math.min(0.2, 0.3 / n) : 0.12;
    const k = Math.min(smooth(u / edge), smooth((1 - u) / edge));
    if (!free) return { tip: 0.5 * k, cant: 0.4 * sign * k, drop: 0.16 * k, back: 0.12 * k, amt: k };
    const c = n ? (u * n) % 1 : 0, away = n ? along(ROUND, u >= 1 ? 1 : c) : along(MAGAZINE, u);
    // (a new magazine is pushed home, the gun giving a little)
    const push = n ? Math.max(0, 1 - Math.abs(c - 0.62) / 0.08) : Math.max(0, 1 - Math.abs(u - 0.79) / 0.04);
    return {
      tip: F.tip * k + 0.05 * push, cant: F.cant * sign * k, drop: F.drop * k - 0.01 * push, back: F.back * k, share: k, amt: k,
      other: (rest, point, pocket) => lerp(rest, lerp(point([F.at[0], F.at[1], -sign * F.at[2]]), pocket, away), k),
    };
  }

  // ---- arms put somewhere ----
  const ARM = { alongW: 0.03, pointW: 0.04, steps: 24, wrist: true };
  const LEFT = ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"], RIGHT = ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"];
  const idsOf = (side) => (side === "left" ? LEFT : RIGHT);
  // `angles` posed by `set(frame)` from its bones as they are, `w` of the
  // way there: frame(side) is an arm's shoulder and the torso's ways from it
  // ({ S, out, up, fwd, long, put(wrist, along, point, start, pole) }).
  function blended(rig, angles, w, more, set) {
    const B = window.Bow, A = B.armsOf(rig);
    if (!A || !window.Rig || !(w > 0)) return false;
    const was = {};
    for (const id of [...LEFT, ...RIGHT, ...more]) if (angles[id]) was[id] = Array.from(angles[id]);
    const limit = (id, i, v) => { const q = rig.joints[id].dofs[i]; return Math.min(q.hi, Math.max(q.lo, v)); };
    const turn = (id, i, v) => { if (angles[id]) angles[id][i] = limit(id, i, angles[id][i] + v); };
    const frames = () => {
      const M = window.Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, angles), T = 16 * A.torso, ax = (c) => [M[T + 4 * c], M[T + 4 * c + 1], M[T + 4 * c + 2]];
      const frame = (side) => {
        const L = A[side], o = 16 * L.arm, S = [M[o + 12], M[o + 13], M[o + 14]], out = side === "left" ? ax(0) : ax(0).map((c) => -c);
        const Rp = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => M[16 * L.parent + i]), long = Math.hypot(...L.c1) + Math.hypot(...L.c2);
        // (never past the arm's length: there it would jump about)
        const put = (P, along, point, start, pole) => { const v = P.map((c, k) => c - S[k]), l = Math.hypot(...v), most = 0.96 * long; return B.armOnto(rig, A, side, angles, Rp, S, l > most ? add(S, v, most / l) : P, along, { ...ARM, start, pole: side === "left" ? [-pole[0], pole[1], pole[2]] : pole, point }); };
        return { S, out, up: ax(1), fwd: ax(2), long, put, from: (p) => add(add(add(S, out, p[0]), ax(1), p[1]), ax(2), p[2]) };
      };
      frame.at = (part, p) => [0, 1, 2].map((r) => M[16 * part + 12 + r] + M[16 * part + r] * p[0] + M[16 * part + 4 + r] * p[1] + M[16 * part + 8 + r] * p[2]);
      return frame;
    };
    set(turn, frames);
    const k = clamp1(w);
    if (k < 1) for (const id in was) { const a = angles[id]; for (let i = 0; i < a.length; i++) a[i] = was[id][i] + (a[i] - was[id][i]) * k; }
    return true;
  }

  // ---- a throw ----
  // The throwing wrist from its shoulder (m, the torso's frame: out to its
  // side, up, forward): held ready, wound back, as it leaves, and after.
  const READY = [-0.02, -0.09, 0.32], BACK = [0.2, 0.14, -0.1], LEAVES = [0.02, 0.26, 0.36], AFTER = [-0.2, -0.2, 0.36];
  const THROW_ELBOW = [-0.8, -0.35, -0.1], THROW_START = [40, 40, -20, 100, 0, 0];
  const SWING_MS = 420, LEAVE = 0.24; // the swing's whole time, and the share of it at which the hand is let go
  // A throw on `angles` by hand `side`: `ready` (0..1) the thing held up
  // before the chest, `pin` (0..1) its pin pulled by the other hand (`free`),
  // `cock` (0..1) wound back, `swing` (0..1, or null) the arm thrown forward
  // over SWING_MS. `pitch` (radians) the look's. `spear`: laid along the look
  // (a point-first thing), else upright in the hand. `w` its weight.
  function toss(rig, angles, side, { pin = 0, cock = 0, swing = null, pitch = 0, spear = false, free = true }, w = 1) {
    const other = side === "left" ? "right" : "left", sgn = side === "left" ? -1 : 1;
    const s = swing === null ? 0 : clamp1(swing), gone = swing === null ? 0 : smooth(s / LEAVE), over = swing === null ? 0 : smooth((s - LEAVE) / 0.4), back = smooth(cock) * (1 - gone);
    return blended(rig, angles, w * (1 - smooth((s - 0.7) / 0.3)), ["torso", "neck", "head"], (turn, frames) => {
      // the body winds up with it and turns through the throw, the head kept on its way
      const yaw = -26 * back + 20 * gone * (1 - 0.4 * over), lean = -6 * back + 10 * gone;
      turn("torso", 0, sgn * yaw); turn("torso", 1, lean);
      turn("neck", 0, -0.5 * sgn * yaw); turn("head", 0, -0.5 * sgn * yaw); turn("neck", 1, -0.6 * lean);
      const f = frames(), a = f(side);
      const p = lerp(lerp(lerp(READY, BACK, smooth(cock)), LEAVES, gone), AFTER, over), up = pitch * 0.35 * gone * (1 - over);
      const P = add(a.from(p), a.up, up), look = unit(add(a.fwd, a.up, Math.tan(Math.max(-1.2, Math.min(1.2, pitch)))));
      const hand = unit(add(a.up.map((c) => c * (1 - 1.4 * over)), a.fwd, 0.5 * gone + 0.6 * over - 0.3 * back));
      a.put(P, spear ? look : unit(add(a.out.map((c) => -c), a.up, 0.4)), hand, THROW_START, THROW_ELBOW);
      const fg = angles[idsOf(side)[3]];
      if (fg) fg[0] = 80 * (1 - gone * (1 - 0.4 * over));
      if (!free) return;
      // the other hand: to the pin and away with it, then out before the body
      const b = f(other), q = smooth(pin), at = add(add(P, a.out, -0.09), a.fwd, 0.02), away = b.from([0.02, -0.22, 0.3]);
      const reach = q < 0.5 ? smooth(q / 0.5) : 1, off = q < 0.5 ? 0 : smooth((q - 0.5) / 0.5), wound = Math.max(back, cock * (1 - over));
      const from = b.from([-0.02, -0.24, 0.2]), Q = lerp(lerp(lerp(from, at, reach * (1 - back)), away, off), b.from([0.04, -0.1, 0.4]), wound);
      b.put(Q, unit(add(b.up, b.out, -0.3)), unit(add(b.fwd, b.out, -0.5)), [55, 0, -40, 80, 0, 0], [-0.3, -0.9, 0.2]);
      const og = angles[idsOf(other)[3]];
      if (og) og[0] = 70 * reach * (1 - wound);
    });
  }

  // ---- at work on the body ----
  // Both hands (those `hands` names: [left, right]) at part `part` (its
  // index; `mid` m from its joint) at `ms` into the work: `way` "wrap" (round
  // and round it), "strap" (tugging at it) or "pull" (one long draw by `u`).
  const TURN_MS = 900;
  const TEND_START = [45, 5, -45, 90, 0, 0];
  function tend(rig, angles, part, mid, hands, ms, way, u, w) {
    const id = rig.parts[part] ? rig.parts[part].id : "", leg = /leg|foot|toe/.test(id), arm = /arm|hand|finger/.test(id) ? (/left/.test(id) ? 0 : 1) : null;
    return blended(rig, angles, w, ["torso", "neck", "head"], (turn, frames) => {
      if (leg) turn("torso", 1, 22);
      if (!/head|neck/.test(id)) { turn("neck", 1, 12); turn("head", 1, 14); }
      // (a hurt arm is held up before the chest for the other hand)
      const f0 = frames();
      if (arm !== null) f0(arm ? "right" : "left").put(f0(arm ? "right" : "left").from([-0.08, -0.2, 0.26]), f0("left").up, unit(add(f0("left").fwd, f0(arm ? "right" : "left").out, -0.8)), TEND_START, [-0.4, -0.9, 0.1]);
      const f = frames();
      const P = f.at(part, mid);
      const turnBy = (ms / TURN_MS) * 2 * Math.PI;
      for (const k of [0, 1]) {
        if (!hands[k] || arm === k) continue;
        const a = f(k ? "right" : "left"), t = turnBy + (k ? Math.PI : 0);
        const r = way === "wrap" ? 0.055 : 0.02, tug = way === "strap" ? 0.05 * Math.max(0, Math.sin(turnBy * 1.5 + k)) : way === "pull" ? 0.16 * smooth(((u || 0) - 0.35) / 0.65) : 0;
        const Q = add(add(add(add(P, a.out, 0.05 + r * Math.cos(t)), a.up, r * Math.sin(t) + 0.02), a.fwd, 0.13 + tug), a.up, 0.3 * tug);
        a.put(Q, unit(add(a.up, a.fwd, 0.4)), unit(add(a.out.map((c) => -0.8 * c), a.fwd, leg ? 0.2 : -0.35).map((c, i) => c - 0.4 * a.up[i])), TEND_START, [-0.7, -0.7, 0]);
        const fg = angles[idsOf(k ? "right" : "left")[3]];
        if (fg) fg[0] = way === "wrap" ? 45 + 15 * Math.sin(t) : 70;
      }
    });
  }

  return { reload, toss, tend, FEEDS, SWING_MS, LEAVE, smooth };
})();
