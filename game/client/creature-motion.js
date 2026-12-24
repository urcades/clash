// How a creature of the lab moves (docs/creature-format.md, "Moving"): it
// walks on feet that stay where they are put, with the legs worked out from
// the feet up (inverse kinematics), and it plays the attacks its file
// writes. No page in here: `CreatureMotion(body)` gives `pose(move, t)`, a
// 3 by 4 matrix (rows, metres) for each part, the same for the same t, so
// a server or a bench can ask it too (game/bench/creature-motion.mjs).
(() => {
  "use strict";
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : [0, 1, 0]; };
  const lerp = (a, b, k) => a + (b - a) * k, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), RAD = Math.PI / 180, TAU = Math.PI * 2;

  // --- turns: nine numbers, by rows
  const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const app = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const by = (a, b) => { const o = []; for (let r = 0; r < 9; r += 3) for (let c = 0; c < 3; c++) o.push(a[r] * b[c] + a[r + 1] * b[3 + c] + a[r + 2] * b[6 + c]); return o; };
  const back = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const round = (k, t) => {
    const s = Math.sin(t), c = Math.cos(t), i = 1 - c, [x, y, z] = k;
    return [c + x * x * i, x * y * i - z * s, x * z * i + y * s, y * x * i + z * s, c + y * y * i, y * z * i - x * s, z * x * i - y * s, z * y * i + x * s, c + z * z * i];
  };
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  // roll, then pitch, then heading, in degrees
  const euler = (e) => by(round(Y, e[1] * RAD), by(round(X, e[0] * RAD), round(Z, e[2] * RAD)));
  // the least turn that brings a on to b
  const swingTo = (a, b) => {
    a = unit(a); b = unit(b);
    const n = cross(a, b), s = len(n), c = dot(a, b);
    if (s < 1e-7) return c > 0 ? I3 : round(unit(cross(a, Math.abs(a[0]) < 0.9 ? X : Y)), Math.PI);
    return round(mul(n, 1 / s), Math.atan2(s, c));
  };
  // some way (0 to 1) toward a turn
  const part = (m, k) => {
    const c = clamp((m[0] + m[4] + m[8] - 1) / 2, -1, 1), t = Math.acos(c), n = [m[7] - m[5], m[2] - m[6], m[3] - m[1]];
    return t < 1e-6 || len(n) < 1e-9 ? I3 : round(unit(n), t * k);
  };
  // the turn that takes a direction and the normal beside it to another two
  const frame = (d, n, d2, n2) => {
    const a = unit(d), b = unit(sub(n, mul(a, dot(n, a)))), c = cross(a, b), p = unit(d2), q = unit(sub(n2, mul(p, dot(n2, p)))), r = cross(p, q);
    return by([p[0], q[0], r[0], p[1], q[1], r[1], p[2], q[2], r[2]], [...a, ...b, ...c]);
  };
  const about = (q, from, to) => { const m = app(q, from); return [q[0], q[1], q[2], to[0] - m[0], q[3], q[4], q[5], to[1] - m[1], q[6], q[7], q[8], to[2] - m[2]]; };
  const turnOf = (m) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const at = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
  const ease = (x) => x * x * x * (x * (x * 6 - 15) + 10);

  // a curve through keys [ms, value] that never overshoots them
  const curve = (keys) => {
    const n = keys.length, h = [], d = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) { h.push(Math.max(1, keys[i + 1][0] - keys[i][0])); d.push((keys[i + 1][1] - keys[i][1]) / h[i]); }
    for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i]); }
    return (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      let i = 0; while (t > keys[i + 1][0]) i++;
      const x = (t - keys[i][0]) / h[i], y = 1 - x;
      return keys[i][1] * y * y * (1 + 2 * x) + keys[i + 1][1] * x * x * (3 - 2 * x) + h[i] * (m[i] * x * y * y - m[i + 1] * x * x * y);
    };
  };

  const GROUP = { arm: "arm", claw: "arm", neck: "neck", head: "neck", leg: "leg", foot: "leg", tail: "tail", back: "back" };

  function CreatureMotion(b) {
    const P = b.parts, J = P.map((p) => mul(p.at, 0.001)), kids = P.map(() => []);
    P.forEach((p, i) => { if (p.parent >= 0) kids[p.parent].push(i); });
    const group = P.map((p) => GROUP[p.job]);
    // the limb that ends in a part, from the trunk out
    const limb = (end) => { const o = [end]; while (P[o[0]].parent >= 0 && group[P[o[0]].parent] === group[end]) o.unshift(P[o[0]].parent); return o; };
    const v = b.voxel_mm / 1000;

    // --- feet: every last part of a leg, and what of it meets the floor
    const feet = P.map((p, i) => i).filter((i) => group[i] === "leg" && !kids[i].some((k) => group[k] === "leg")).map((i) => {
      const o = { part: i, limb: limb(i), n: 0, s: [0, 0, 0], lo: 1e9, hi: -1e9 };
      return o;
    });
    const foot = new Map(feet.map((f) => [f.part, f]));
    for (let i = 0; i < b.n; i++) {
      const f = foot.get(b.rest[i * 7]);
      if (!f || b.at[i * 3 + 1] > b.lo[1] + 1) continue;
      const z = b.at[i * 3 + 2] * v; f.n++; f.s[0] += b.at[i * 3] * v; f.s[2] += z; f.lo = Math.min(f.lo, z); f.hi = Math.max(f.hi, z);
    }
    for (const f of feet) {
      f.s = [f.s[0] / Math.max(1, f.n), 0, f.s[2] / Math.max(1, f.n)];
      f.point = f.hi - f.lo < 0.13;                    // a claw's tip: it leans; a sole rolls
      const st = b.walk?.steps.find((s) => s[0] === f.part); f.phase = st ? st[1] / 1000 : 0;
      f.side = Math.sign(f.s[0]) || 1;
    }
    const two = feet.length === 2, walk = b.walk && { v: b.walk.speed / 1000, T: b.walk.ms / 1000, lift: b.walk.lift / 1000, down: b.walk.down / 1000, side: b.walk.side };
    const hipAt = feet.map((f) => J[f.limb[0]]), legLong = Math.max(0.01, ...feet.map((f) => f.limb.slice(1).reduce((s, p, i) => s + len(sub(J[p], J[f.limb[i]])), 0)));
    const rest = mul(feet.reduce((s, f) => add(s, f.s), [0, 0, 0]), 1 / Math.max(1, feet.length));

    // --- the moves its file writes, each value a curve over the move
    const stance = {}, turns = (m) => `turn ${m[2]} ${m[3]}`;
    const read = (m, from) => {
      const c = {}, put = (k, ms, v) => (c[k] ||= []).push([ms, v]);
      for (const s of m.sets) {
        if (s[1] === "body") put("body", s[0], [...mul(s[2], 0.001), ...s[3]]);
        if (s[1] === "reach") put(`reach ${s[2]}`, s[0], [...mul(s[3], 0.001), ...s[4]]);
        if (s[1] === "foot") put(`foot ${s[2]}`, s[0], mul(s[3], 0.001));
        if (s[1] === "turn") put(turns(s), s[0], [s[4]]);
      }
      const o = {};
      for (const [k, keys] of Object.entries(c)) {
        const zero = from?.[k] ? from[k](0) : k.startsWith("reach") ? [...J[+k.split(" ")[1]], 0, 0, 0] : keys[0][1].map(() => 0);
        keys.sort((a, b) => a[0] - b[0]);
        if (m.ms && keys[0][0] > 0) keys.unshift([0, zero]);
        if (m.ms && keys.at(-1)[0] < m.ms) keys.push([m.ms, zero]);
        const each = zero.map((_, i) => curve(keys.map(([t, v]) => [t, v[i]])));
        o[k] = (t) => each.map((f) => f(t));
      }
      return o;
    };
    const moves = {};
    const first = b.moves.find((m) => m.name === "stance"); if (first) Object.assign(stance, read(first));
    for (const m of b.moves) if (m !== first) moves[m.name] = { ...m, curves: { ...stance, ...read(m, stance) }, hits: m.sets.filter((s) => s[1] === "hit").map((s) => ({ ms: s[0], at: mul(s[2], 0.001), wide: s[3] / 1000 })) };

    // --- where the ground takes a foot: the walk's path, seen from the
    // creature: it goes `x`, `z` metres a second and turns `turn` radians a
    // second. Left to itself a sideways walker goes to its right and another
    // ahead, straight on or round a point `far` metres off
    const usual = (far) => walk && ({ x: walk.side ? -walk.v : 0, z: walk.side ? 0 : walk.v, turn: far ? walk.v / far : 0 });
    const path = (tau, way) => {
      if (Math.abs(way.turn) < 1e-4) return { q: I3, p: (s) => add(s, [way.x * tau, 0, way.z * tau]) };
      const c = [way.z / way.turn, 0, -way.x / way.turn], q = round(Y, way.turn * tau);
      return { q, p: (s) => add(c, app(q, sub(s, c))) };
    };
    const missed = [];
    // a limb of three: the middle joint bends in the plane it was made in
    const three = (M, l, target, q, last) => {
      const [a, m, e] = l, A0 = P[a].parent < 0 ? J[a] : at(M[P[a].parent], J[a]), Q = P[a].parent < 0 ? I3 : turnOf(M[P[a].parent]);
      const la = len(sub(J[m], J[a])), lb = len(sub(J[e], J[m]));
      let d = sub(target, A0), D = len(d);
      const most = (la + lb) * 0.9985, least = Math.abs(la - lb) * 1.02 + 0.01;
      if (D > most + 0.002 || D < least - 0.002) missed.push([e, D > most ? D - most : least - D]);
      D = clamp(D, least, most); d = unit(d);
      const r = sub(J[e], J[a]); let n = cross(sub(J[m], J[a]), sub(J[e], J[m]));
      n = len(n) < 1e-4 ? X : unit(n);
      const n2 = app(swingTo(app(Q, r), d), app(Q, n)), x = (la * la - lb * lb + D * D) / (2 * D), h = Math.sqrt(Math.max(0, la * la - x * x));
      const K = add(A0, add(mul(d, x), mul(cross(d, n2), h))), E = add(A0, mul(d, D));
      M[a] = about(frame(sub(J[m], J[a]), n, sub(K, A0), n2), J[a], A0);
      M[m] = about(frame(sub(J[e], J[m]), n, sub(E, K), n2), J[m], K);
      M[e] = about(q, J[e], E);
      last?.(E);
    };
    // a longer one: reach by turns from each end, from how it was going
    const many = (M, l, target, q) => {
      const start = at(M[P[l[0]].parent], J[l[0]]), long = l.slice(1).map((p, i) => len(sub(J[p], J[l[i]])));
      let p = [start]; for (let i = 1; i < l.length; i++) p.push(at(M[l[i - 1]], J[l[i]]));
      const was = p.slice(), all = long.reduce((a, c) => a + c, 0), D = len(sub(target, start));
      if (D > all * 0.995) { missed.push([l.at(-1), D - all * 0.995]); target = add(start, mul(unit(sub(target, start)), all * 0.995)); }
      for (let k = 0; k < 24 && len(sub(p.at(-1), target)) > 0.002; k++) {
        p[p.length - 1] = target; for (let i = p.length - 2; i >= 0; i--) p[i] = add(p[i + 1], mul(unit(sub(p[i], p[i + 1])), long[i]));
        p[0] = start; for (let i = 1; i < p.length; i++) p[i] = add(p[i - 1], mul(unit(sub(p[i], p[i - 1])), long[i - 1]));
      }
      for (let i = 0; i < l.length - 1; i++) M[l[i]] = about(by(swingTo(sub(was[i + 1], was[i]), sub(p[i + 1], p[i])), turnOf(M[l[i]])), J[l[i]], p[i]);
      M[l.at(-1)] = about(q, J[l.at(-1)], p.at(-1));
    };

    // --- a pose. `move`: "still", "stand", "walk" or an attack's name; `t`
    // seconds into it; `far`: how far off the point it walks round is;
    // `sink`: how far its trunk hangs below its stance (metres); `way`: how it
    // goes ({ x, z, turn }), if not as it does left to itself
    this.pose = (move, t, far = 0, sink = 0, way = usual(far)) => {
      missed.length = 0;
      const M = new Array(P.length);
      if (move === "still") return P.map(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
      const act = moves[move], c = act ? act.curves : stance, ms = t * 1000, got = (k) => c[k]?.(ms), go = move === "walk" && walk;
      const f0 = go ? t / walk.T : 0, breath = Math.sin(t * 1.7);

      // feet first: where each is, and how it lies
      let shift = [0, 0, 0], bear = 0, lead = 0;
      const put = feet.map((f) => {
        const o = { d: [0, 0, 0], q: I3, pitch: 0, up: 0 };
        if (go) {
          const u0 = f0 - f.phase, k = Math.floor(u0), u = u0 - k, D = walk.down, mid = (n) => walk.T * (n + D / 2 + f.phase);
          const w = u < D ? 0 : (u - D) / (1 - D), tau = lerp(mid(k), mid(k + 1), ease(w)) - t, r = path(tau, way);
          o.up = w ? Math.pow(Math.sin(Math.PI * Math.pow(w, 0.85)), 1.3) * walk.lift : 0;
          o.d = sub(r.p(f.s), f.s); o.d[1] = o.up; o.q = r.q;
          // (heel first, off the toe)
          const s = u < D ? u / D : 1 + w;
          o.pitch = f.point ? 0 : s < 0.16 ? -14 * (1 - s / 0.16) : s < 0.62 ? 0 : s < 1 ? 24 * ease((s - 0.62) / 0.38) : lerp(24, -14, ease(s - 1)) + 10 * Math.sin(Math.PI * (s - 1));
          if (!two) o.pitch *= 0.6;
          const on = u < D ? Math.sin(Math.PI * clamp(u / D, 0, 1)) ** 0.6 : 0;
          shift = add(shift, mul(sub(f.s, rest), on)); bear += on; lead += o.d[2] * f.side;
        } else {
          const e = got(`foot ${f.part}`); if (e) { o.d = e; o.up = e[1]; }
        }
        return o;
      });
      if (bear) shift = mul(shift, 1 / bear);

      // the trunk rides over them: toward the feet that bear, highest as
      // it passes over one
      const [bx, by0, bz, rx, ry, rz] = got("body") || [0, 0, 0, 0, 0, 0];
      const bob = go ? (two ? Math.cos(TAU * 2 * (f0 - walk.down / 2 - feet[0].phase)) * 0.016 * legLong : Math.cos(TAU * 2 * f0) * 0.012 * legLong) : 0;
      const reach = go ? walk.v * walk.T * walk.down / 2 : 0, low = go ? (two ? legLong * 1.01 - Math.sqrt(Math.max(0.01, legLong ** 2 - reach ** 2)) * 1.0 + 0.02 * legLong : 0.07 * legLong) : 0;
      const sway = two ? 0.32 : 0.16, off = [bx + shift[0] * sway, by0 + bob - low - sink + breath * 0.004 * legLong * (act ? 0 : 1), bz + (go && !two ? shift[2] * 0.12 : 0)];
      const yaw = go && two ? lead * 5.5 : go ? Math.sin(TAU * f0) * (walk.side ? 1.2 : 2.6) : 0;
      const T0 = euler([rx + (go && two ? 2.5 : 0) + (go && !two ? Math.sin(TAU * 2 * f0 + 1) * 1.1 : 0), ry + yaw, rz + (go ? (two ? -shift[0] / legLong * 9 : Math.sin(TAU * f0 + 0.8) * 1.7) : 0)]);
      M[0] = about(T0, J[0], add(J[0], off));

      // where the limbs that reach are going, and those that stand
      const ends = new Map();
      feet.forEach((f, i) => { if (f.limb.length === 3) ends.set(f.limb[0], { f, put: put[i] }); });
      for (const k of Object.keys(c)) if (k.startsWith("reach")) { const e = +k.split(" ")[1], l = limb(e), w = got(k); ends.set(l[0], { l, to: [w[0], w[1] + (go ? off[1] * 0.6 : 0), w[2]], q: euler(w.slice(3)) }); }
      const chained = new Map();
      for (const e of ends.values()) if (e.l && e.l.length !== 3) chained.set(e.l.at(-1), e);

      P.forEach((p, i) => {
        if (!i || M[i]) return;
        const up = M[p.parent], e = ends.get(i);
        if (e?.f) {
          const f = e.f, o = e.put, end = f.part, away = sub(J[end], f.s);
          let q = o.q, to;
          if (f.point) {
            // it leans with its leg about the tip
            const hip = at(up, J[i]), was = sub(J[i], f.s), is = sub(hip, add(f.s, o.d));
            const lean = part(swingTo([was[0], len(was), was[2]], [is[0], len(was) + (is[1] - was[1]) * 0.4, is[2]]), 0.75);
            q = lean; to = add(add(f.s, o.d), app(q, away));
          } else {
            const pit = round(X, o.pitch * RAD), pivot = o.pitch > 0 ? f.hi : f.lo, r = [0, 0, pivot - f.s[2]];
            q = by(o.q, pit); to = add(add(f.s, o.d), app(o.q, add(r, app(pit, sub(away, r)))));
          }
          three(M, f.limb, to, q); return;
        }
        if (e?.l.length === 3) { three(M, e.l, e.to, e.q); return; }
        let q = I3; const turn = (k, deg) => { q = by(round(k, deg * RAD), q); };
        const s = Math.sign(J[i][0]) || 1, room = (n) => p.swings.reduce((m, w) => Math.abs(w[n] / 1000) > 0.8 ? Math.max(m, Math.min(-w[3], w[4]) || Math.max(-w[3], w[4])) : m, 0);
        // what moves by itself, by what the part is for
        const l = limb(i).length, live = act ? 0.35 : 1, wave = go ? TAU * f0 : t * 1.25;
        if (group[i] === "back") { turn(Y, -yaw * 0.95 * (go ? 1 : 0)); turn(X, breath * 0.5 * live); if (go) turn(Z, shift[0] / legLong * 6); }
        if (group[i] === "arm" && l === 1 && two) { const h = put.find((_, k) => feet[k].side === s); turn(X, (go ? h.d[2] / legLong * 34 : breath * 1.2) + (go ? 3 : 0)); turn(Z, s * 5); }
        if (group[i] === "arm" && l === 2 && two && go) { const h = put.find((_, k) => feet[k].side === s); turn(X, -12 + Math.min(0, h.d[2] / legLong * 16)); }
        if (group[i] === "arm" && !two) turn(l % 2 ? Y : X, Math.sin(t * 1.1 + i) * 2.2 * live);
        if (group[i] === "neck" && p.job === "neck" && kids[i].length) { const w = limb(i).length, k = J[i][0] * 2.3 + (P[limb(i)[0]].at[1] / 700); turn(X, Math.sin(t * 1.15 + k - w * 0.9) * 3.6 * live + (go ? Math.sin(wave * 2 - w * 0.7) * 1.4 : 0)); turn(Y, Math.sin(t * 0.8 + k * 1.7 - w * 0.8) * 4.2 * live); }
        // a tail lifts as the trunk sinks, so its tip clears the floor
        if (group[i] === "tail" && l === 1) turn(X, -rx * 1.1 + Math.max(0, J[0][1] - at(M[0], J[0])[1]) / Math.max(0.3, ...P.map((_, k) => group[k] === "tail" ? len(sub(J[k], J[i])) : 0)) / RAD);
        if (group[i] === "tail") turn(Y, (go ? Math.sin(wave - l * 0.62) * 8 : Math.sin(t * 0.9 - l * 0.6) * 4.5) * live);
        if (p.job === "jaw") { const w = p.swings[0]; if (w) { const open = -w[3] > w[4] ? w[3] : w[4]; turn(mul(w.slice(0, 3), 0.001), open * (0.22 + 0.2 * Math.sin(t * (feet.length > 4 ? 5 : 1.4) + i)) * live); } }
        if (p.job === "head" && feet.length > 4) { const n = Math.sin(t * 0.7 + i * 2.1); turn(X, n * Math.abs(n) * 9 * live); turn(Z, Math.sin(t * 0.9 + i) * 5 * live); }
        for (const k of Object.keys(c)) if (k.startsWith(`turn ${i} `)) turn(mul(k.split(" ")[2].split(",").map(Number), 0.001), got(k)[0]);
        const Q = turnOf(up);
        // a head keeps its eyes level whatever carries it
        if (p.job === "head" && feet.length <= 4) { const look = euler([0, Math.sin(t * 0.45 + i) * 7 * live, 0]); M[i] = about(by(by(look, part(Q, 0.25)), q), J[i], at(up, J[i])); }
        else M[i] = about(by(Q, q), J[i], at(up, J[i]));
        const far2 = chained.get(i);
        if (far2) many(M, far2.l, far2.to, by(far2.q, q));
      });
      return M;
    };
    /** What the last pose could not reach: [part, metres short]. */
    this.missed = missed;
    this.moves = moves; this.feet = feet; this.walk = walk; this.path = (tau, far) => path(tau, usual(far)); this.at = at; this.joints = J;
    /** The thing it holds, in the pose given: a matrix over its own metres. */
    this.held = (pose, item) => {
      const h = b.holds; if (!h) return null;
      const m = pose[h.part], a = h.axes.map((x) => mul(x, 0.001)), q = [a[0][0], a[1][0], a[2][0], a[0][1], a[1][1], a[2][1], a[0][2], a[1][2], a[2][2]];
      return about(by(turnOf(m), q), mul(item.parts[0].at, 0.001), at(m, mul(h.at, 0.001)));
    };
  }
  globalThis.CreatureMotion = CreatureMotion;
})();
