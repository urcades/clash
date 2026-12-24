// The street's people in the Tower's city (Ed, 2026-12-24: "bolstered
// additionally with the presence of npcs, pilgrims, people cross-cutting
// the areas, moving from residence to residence, people selling wares ...
// guard presence would be good as well. npcs should tell the story of the
// city"). They join the townsfolk (town.js), page-local as those are, and
// walk the net of ways tools/tower-street.py lays over the dressed streets,
// the Tower's first floor and the way to the Pit (street-map.js).
//
// Two sorts:
//   those of a place: a seller at each shop mouth and stall, pairs who
//     talk, those who kneel at the stair's foot, the Wardens on their
//     rounds. Always the same ones, there in their hours.
//   those who pass: some fifty places for pilgrims, porters, water carriers,
//     neighbours going door to door, shoppers, hawkers, lamplighters and
//     the night's few. The city is a kilometre long and nobody sees past
//     62 m of it, so these are only ever near you: one who has gone far
//     off, or in at a door unseen, sets out again somewhere else near you
//     where you are not looking.
//
// At THE HOUR (19:30, half a minute of it) all of them stop where they
// are, turn to the Tower and bow. Nobody says why.
//
// Bodies are shared: LOOKS is all the looks there are, each made once
// (main.js makeTownFolk), worn by several people who are never close.
//
//   Street.create(T, add, hour): adds its people after the rest
//   Street.step(T, f, dt, player, walk): one of them moves on; `walk` has town.js's own helpers
//   Street.frame(T, dt, player, sees): who sets out, who has gone home.
//     sees(x, y, z, around) → whether the player could see someone stand there (around: turning on the spot)
//   Street.pose(angles, f, t, i): bends the angles (Rig's) into f.pose and to what it carries
//   Street.prop(look, seed) → what a look carries, [{ part, x, y, z, rgb }] in the body's own cells from the hips
//   Street.hear(T, player, dt, flags) → { name, text } a cry or a word overheard near the player, or null
//   Street.back(f) → [x, z] where its day goes on
window.Street = (() => {
    const NEAR = 16, IN = 46, FAR = 88, GONE = 104; // m: nobody sets out nearer than NEAR, nor in the open nearer than IN, nor past FAR; past GONE they are let go
  const HID = 26; // s out of your sight before one who passes is let go
  const FALL_IN = 1.9; // s between one of a company and the next
  const HOUR = [19.5, 19.95];
  const PACE = { pilgrim: 0.88, porter: 1.12, water: 0.95, neighbour: 1.15, shopper: 0.95, hawker: 0.8, lamps: 1.1, night: 0.8, guard: 0.95 };

  // ---- the looks: role, outfit and what it carries
  const L = (role, form, outfit, dye, trim, prop, kit = "dyed") => ({ role, form, outfit, dye, trim, prop, kit });
  const LOOKS = [
    L("pilgrim", 0, "druid", "linen", "black", "staff"), L("pilgrim", 1, "druid", "linen", "murrey", "lantern"), L("pilgrim", 0, "druid", "black", "linen", "staff"),
    L("pilgrim", 1, "chiton", "linen", "woad", "loaf"), L("pilgrim", 0, "nomad", "russet", "linen", "bundle"),
    L("porter", 0, "peasant", "russet", "black", "crate"), L("porter", 0, "nomad", "weld", "black", "sack"), L("porter", 1, "peasant", "green", "linen", "headload"),
    L("water", 1, "peasant", "woad", "linen", "yoke"), L("water", 0, "peasant", "linen", "russet", "yoke"),
    L("neighbour", 1, "peasant", "murrey", "linen", "basket"), L("neighbour", 0, "peasant", "green", "black", null), L("neighbour", 1, "chiton", "weld", "madder", "loaf"),
    L("neighbour", 0, "chiton", "woad", "linen", null), L("neighbour", 1, "peasant", "linen", "green", "washing"),
    L("shopper", 1, "chiton", "green", "weld", "basket"), L("shopper", 0, "nomad", "madder", "black", null),
    L("hawker", 0, "peasant", "madder", "linen", "tray"), L("hawker", 1, "nomad", "weld", "russet", "tray"),
    L("lamps", 0, "peasant", "black", "weld", "pole"),
    L("night", 0, "druid", "black", "black", "lantern"), L("night", 1, "druid", "murrey", "black", "candle"),
    // (those of a place)
    L("seller", 1, "peasant", "woad", "weld", null), L("seller", 0, "peasant", "linen", "madder", null), L("seller", 1, "chiton", "murrey", "linen", null), L("seller", 0, "nomad", "green", "black", null),
    L("sweeper", 0, "peasant", "linen", "black", "broom"), L("waits", 1, "druid", "woad", "black", "lantern"),
  ];
  // who passes, in their hours (from, to), and how many
  const PASS = [["pilgrim", 5, 23.5, 15], ["porter", 6, 19, 7], ["water", 5, 20.5, 4], ["neighbour", 6.5, 21.5, 13], ["shopper", 8, 19.3, 4], ["hawker", 7.5, 20.5, 2], ["lamps", 17, 22.5, 2], ["night", 21, 5.5, 6]];
  const open = (h, from, to) => (from < to ? h >= from && h < to : h >= from || h < to);

  // ---- the net
  let net = null;
  function ways() {
    if (net) return net;
    const M = window.StreetMap;
    if (!M) return null;
    const n = M.points.length / 3, near = Array.from({ length: n }, () => []);
    for (let k = 0; k < M.lines.length; k += 2) {
      const a = M.lines[k], b = M.lines[k + 1], d = Math.hypot(M.points[3 * a] - M.points[3 * b], M.points[3 * a + 1] - M.points[3 * b + 1]);
      near[a].push([b, d, k]); near[b].push([a, d, k]);
    }
    const at = (i) => [M.points[3 * i], M.points[3 * i + 1], M.points[3 * i + 2]];
    const spots = {};
    for (const [kind, v] of Object.entries(M.spots)) { spots[kind] = []; for (let k = 0; k < v.length; k += 2) { const p = at(v[k]); spots[kind].push({ kind, n: v[k], x: p[0], z: p[1], y: p[2], yaw: v[k + 1] }); } }
    const sellers = [];
    for (let k = 0; k < M.sellers.length; k += 4) sellers.push({ x: M.sellers[k], z: M.sellers[k + 1], yaw: M.sellers[k + 2], n: M.sellers[k + 3], y: at(M.sellers[k + 3])[2] });
    net = { n, near, at, spots, sellers };
    return net;
  }
  // the shortest way from point a to b, each walker's own (`own`: a seed
  // that makes some lines longer to it than to another), as points
  // [x, z, y, n], or null past `most` m
  function route(a, b, own = 0, most = 260) {
    const W = ways(), cost = new Map([[a, 0]]), back = new Map(), done = new Set(), heap = [[0, a]];
    const push = (e) => { heap.push(e); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
      return top;
    };
    while (heap.length) {
      const [d, n] = pop();
      if (done.has(n)) continue;
      done.add(n);
      if (n === b) break;
      for (const [m, l, k] of W.near[n]) {
        if (done.has(m)) continue;
        const e = d + l * (1 + 0.45 * (((Math.imul(k + 1, 2654435761) ^ own) >>> 8) % 97) / 97);
        if (e < most && (!cost.has(m) || e < cost.get(m))) { cost.set(m, e); back.set(m, n); push([e, m]); }
      }
    }
    if (!done.has(b)) return null;
    const out = [];
    for (let n = b; n !== undefined; n = back.get(n)) { const p = W.at(n); out.unshift([p[0], p[1], p[2], n]); }
    return out;
  }
  const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const yawOf = (dx, dz) => Math.atan2(-dx, -dz);
  const within = (x, z) => Math.hypot(x, z) < 80; // (under the Tower's own roof)

  // ---- the people
  // The Wardens' rounds, each a line of places gone up and down
  const ROUNDS = [
    { says: "st-guard-north", at: [[-25, 230], [-22, 300], [-24, 372]] }, { says: "st-guard-gate", at: [[-22, 455], [-46, 452], [-40, 410]] },
    { says: "st-guard-floor", at: [[3, 60], [-4, 0], [4, -66]] }, { says: "st-guard-bridge", at: [[0, -122], [2, -160], [0, -194]] },
    { says: "st-guard-warren", at: [[-62, -200], [-104, -196], [-122, -204]] }, { says: "st-guard-east", at: [[56, 192], [54, 240], [34, 258]] },
  ];
  // Pairs who stand and talk: a place, how they stand, their hours, what is
  // overheard (WORDS) and what each says to you
  const PAIRS = [
    { at: [-31, 392], h: [7, 20], words: ["stone", "soup"], says: ["st-gossip-a", "st-gossip-b"], looks: [10, 13] },
    { at: [-46, 300], h: [8, 19], words: ["letter", "teeth"], says: ["st-letter", "st-gossip-c"], looks: [12, 11] },
    { at: [57, 248], h: [7, 21], words: ["window", "roll"], says: ["st-window", "st-gossip-b"], looks: [13, 16] },
    { at: [10, 52], h: [6, 22], words: ["crate", "warm"], says: ["st-porter2", "st-gossip-c"], looks: [6, 11] },
    { at: [-3, -128], h: [7, 20], words: ["dig", "wall"], says: ["st-mason", "st-gossip-a"], looks: [13, 5] },
    { at: [-31, -192], h: [16, 2], words: ["bet", "climber"], says: ["st-better", "st-gossip-c"], looks: [16, 13] },
    { at: [-126, -262], h: [10, 3], words: ["warren", "wall"], says: ["st-warren", "st-gossip-c"], looks: [14, 4] },
    { at: [34, 191], h: [9, 23], words: ["lamps", "letter"], says: ["st-lampcount", "st-gossip-b"], looks: [15, 13] },
  ];
  // Alone at their place. `pose` held there; `spot`: a kind of the net's
  // spots, the k-th; else `at` and `yaw`
  const ALONE = [
    { spot: ["foot", 1], pose: "kneel", h: [5, 23], look: 0, says: "st-kneel-a" }, { spot: ["foot", 4], pose: "kneel", h: [4, 24], look: 3, says: "st-kneel-b" },
    { spot: ["foot", 6], pose: "bow", h: [15, 22], look: 2, says: "st-kneel-c" }, { spot: ["foot", 2], pose: "kneel", h: [18, 1], look: 4, says: "st-kneel-a" },
    { at: [-4.6, 121.5], yaw: 1.2, pose: "sweep", h: [5, 11], look: 26, says: "st-sweeper" }, { at: [3.5, -110], yaw: 0, pose: "sweep", h: [12, 18], look: 26, says: "st-sweeper" },
    { at: [-12, 189.3], yaw: 0, pose: "wait", h: [17, 4], look: 27, says: "st-waits" }, { at: [20, 189.3], yaw: 0, pose: "wait", h: [20, 5.5], look: 21, says: "st-watcher" },
    { spot: ["statue", 0], pose: "bow", h: [6, 22], look: 2, says: "st-kneel-c" }, { spot: ["standing", 0], pose: "kneel", h: [5, 21], look: 1, says: "st-stone" },
    { spot: ["standing", 13], pose: "bow", h: [5, 21], look: 4, says: "st-stone" }, { spot: ["head", 0], pose: "sit", h: [8, 23], look: 0, says: "st-head" },
    { at: [1.8, 58], yaw: 3.1, pose: "kneel", h: [6, 23], look: 3, says: "st-well" },
  ];
  const SELLERS = ["st-sell-candles", "st-sell-bread", "st-sell-relics", "st-sell-names", "st-sell-cloth", "st-sell-herbs", "st-sell-fish", "st-sell-shoes", "st-sell-pots", "st-sell-hair", "st-sell-lamps", "st-sell-toys"];

  function create(T, add, hour) {
    const W = ways();
    if (!W) return;
    T.street = { ask: 0, seeAt: 0, hear: { now: null, rest: 3, k: 0, left: 0, said: new Map() }, fresh: true };
    const person = (role, look, more) => {
      const l = LOOKS[look];
      add({ kind: "street", role, lk: look, form: l.form, outfit: l.outfit, kit: l.kit, dye: l.dye, trim: l.trim, prop: l.prop, seed: 90000 + look * 7919, pace: PACE[role] || 1, y: 0, pose: null, bend: 0, ...more });
      return T.folk[T.folk.length - 1];
    };
    const nearest = (x, z) => { let b = 0, bd = 1e9; for (let i = 0; i < W.n; i++) { const p = W.at(i), d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; b = i; } } return b; };
    const stand = (role, look, x, z, y, yaw, more) => person(role, look, { post: { x, z, y, yaw }, x, z, y, yaw, base: yaw, ...more });
    // the sellers, no two of a trade side by side
    const kept = [];
    for (const s of W.sellers) if (!kept.some((o) => far(o, s) < 9)) kept.push(s);
    const looks = { "st-sell-fish": [22, 24], "st-sell-herbs": [24, 22], "st-sell-bread": [23, 25], "st-sell-hair": [25, 23] };
    kept.forEach((s, i) => stand("seller", (looks[SELLERS[(i * 5) % SELLERS.length]] || [22, 23, 24, 25])[(i >> 1) % 2 + (looks[SELLERS[(i * 5) % SELLERS.length]] ? 0 : 2 * (i % 2))], s.x, s.z, s.y, s.yaw, { says: SELLERS[(i * 5) % SELLERS.length], h: [6.5 + (i % 5) * 0.4, 19.6 + (i % 7) * 0.35] }));
    PAIRS.forEach((p, i) => {
      const n = nearest(p.at[0], p.at[1]), c = W.at(n), a = i * 1.3, r = 0.62, dx = Math.cos(a) * r, dz = Math.sin(a) * r;
      p.looks.forEach((look, k) => { const s = k ? -1 : 1; stand("pair", look, c[0] + s * dx, c[1] + s * dz, c[2], yawOf(-s * dx, -s * dz), { says: p.says[k], h: p.h, pair: i, which: k }); });
    });
    for (const p of ALONE) {
      const s = p.spot && W.spots[p.spot[0]] && W.spots[p.spot[0]][p.spot[1] % W.spots[p.spot[0]].length];
      if (p.spot && !s) continue;
      const at = s || (() => { const c = W.at(nearest(p.at[0], p.at[1])); return { x: p.at[0], z: p.at[1], y: c[2], yaw: p.yaw }; })();
      stand("alone", p.look, at.x, at.z, at.y, at.yaw, { says: p.says, h: p.h, pose: p.pose, bend: 1 });
    }
    // those who pass, the pilgrims in companies of three
    const of = (role) => LOOKS.map((l, i) => (l.role === role ? i : -1)).filter((i) => i >= 0);
    for (const [role, from, to, count] of PASS) {
      const looks = of(role);
      for (let i = 0; i < count; i++) {
        const f = person(role, looks[i % looks.length], { passes: true, h: [from, to], away: true, idle: T.rand() * 2, talkSeed: (T.rand() * 4294967296) >>> 0 });
        if (role === "pilgrim" && i % 3) f.after = T.folk[T.folk.length - 1 - (i % 3)];
      }
    }
    for (const r of ROUNDS) {
      const ns = r.at.map((p) => nearest(p[0], p[1])), c = W.at(ns[0]);
      person("guard", 23, { form: 0, outfit: "peasant", kit: "none", dye: "madder", trim: "black", prop: null, says: r.says, round: ns, leg: 0, x: c[0], z: c[1], y: c[2], node: ns[0] });
    }
    for (const f of T.folk) if (f.post) f.away = !open(hour, f.h[0], f.h[1]);
  }

  // ---- setting out and going home
  const pick = (R, list) => list[Math.floor(R() * list.length)];
  const KINDS = {
    pilgrim: ["foot", "foot", "statue", "standing", "standing", "head", "nave", "nave"], porter: ["buy", "buy", "door", "foot"], water: ["well", "door", "door"], neighbour: ["door", "door", "door", "buy", "tree", "well"],
    shopper: ["buy", "buy", "tree"], hawker: ["any", "tree", "any"], lamps: ["door", "statue", "standing"], night: ["any", "door", "standing"],
  };
  // where f goes next: the best of a few of its sort of places, on past the player rather than away
  function errand(T, f, player) {
    const W = ways(), R = T.rand;
    let best = null;
    for (let k = 0; k < 9; k++) {
      const kind = pick(R, KINDS[f.role] || ["any"]);
      let s;
      if (kind === "any" || !W.spots[kind]) { const n = Math.floor(R() * W.n), p = W.at(n); s = { kind: "any", n, x: p[0], z: p[1], y: p[2], yaw: null }; } else s = pick(R, W.spots[kind]);
      const d = far(f, s), dp = player ? Math.hypot(s.x - player[0], s.z - player[1]) : 0;
      if (s.n === f.node || d < 9 || dp > FAR || (kind === f.last && s.n === f.lastN)) continue;
      if (T.folk.some((o) => o !== f && o.stop && o.stop.n === s.n)) continue;
      let score = Math.abs(d - 45) / 45 + dp / 90 + R() * 0.8;
      if (player && T.street.sees && dp < 62 && T.street.sees(s.x, s.y, s.z, true)) score -= 1.6; // (through the street you are in, not the ones behind it)
      if (f.role === "pilgrim") score += Math.hypot(s.x, s.z) / 160; // (toward the Tower)
      if (!best || score < best.score) best = { s, score };
    }
    if (!best) return false;
    const w = route(f.node, best.s.n, f.talkSeed);
    if (!w || w.length < 2) return false;
    f.stop = best.s; f.way = w; f.leg = 1; f.pose = null;
    f.last = best.s.kind; f.lastN = best.s.n;
    // (its company comes along, each a little behind and to one side at the end)
    let k = 0;
    for (const o of T.folk) if (o.after === f && !o.away && !o.gone && !o.busy && !o.talk) {
      const side = k % 2 ? -0.95 : 0.95, end = w[w.length - 1], c = Math.cos(best.s.yaw || 0), s = Math.sin(best.s.yaw || 0);
      const mine = far(o, f) < 7 ? w.slice(1) : route(o.node, best.s.n, f.talkSeed);
      k++;
      if (!mine) continue;
      o.way = [[o.x, o.z, o.y, o.node], ...mine]; o.leg = 1; o.wait = FALL_IN * k; o.pose = null;
      o.way[o.way.length - 1] = [end[0] + c * side + s * 0.7, end[1] - s * side + c * 0.7, end[2], end[3]];
      o.stop = { ...best.s, n: -1 - k };
    }
    return true;
  }
  function setOut(T, f, player, sees) {
    const W = ways(), R = T.rand, fresh = T.street.fresh;
    for (let k = 0; k < 10; k++) {
      const door = R() < 0.45, s = door && W.spots.door ? pick(R, W.spots.door) : null, n = s ? s.n : Math.floor(R() * W.n), p = W.at(n);
      const d = Math.hypot(p[0] - player[0], p[1] - player[2]);
      if (d < (fresh ? 9 : NEAR) || d > FAR || (Math.abs(p[2] - player[1]) > 4 && d < 60)) continue;
      if (!fresh && d < 64 && (d < IN ? !door && R() < 0.6 : false)) continue;
      if (!fresh && d < 64 && sees(p[0], p[2], p[1])) continue;
      if (fresh && k < 7 && !(d < 62 && sees(p[0], p[2], p[1], true))) continue; // (you have only just come: the street is already busy)
      if (T.folk.some((o) => !o.away && Math.hypot(o.x - p[0], o.z - p[1]) < 2)) continue;
      Object.assign(f, { x: p[0], z: p[1], y: p[2], node: n, away: false, moved: true, hid: 0, yaw: s ? s.yaw + Math.PI : R() * 6.28, speed: 0, wait: R() * 1.5, way: null, stop: null, pose: null, bend: 0, errands: 0 });
      for (const o of T.folk) if (o.after === f && o.away && !o.gone) Object.assign(o, { x: p[0], z: p[1], y: p[2], node: n, away: false, moved: true, hid: 0, yaw: f.yaw, speed: 0, wait: 1, way: null, stop: null, pose: null, bend: 0 });
      return true;
    }
    return false;
  }
  function frame(T, dt, player, sees) {
    const S = T.street;
    if (!S || !player) return;
    const jumped = S.was && Math.hypot(player[0] - S.was[0], player[2] - S.was[2]) > 30;
    S.was = [player[0], player[1], player[2]];
    S.sees = sees;
    if (jumped) S.fresh = true;
    S.ask -= dt;
    if (S.ask > 0 && !S.fresh) return;
    S.ask = 0.3;
    let sent = 0;
    for (const f of T.folk) {
      if (f.kind !== "street" || f.gone || f.busy || f.talk || f.full !== undefined) continue;
      const due = !f.h || open(T.hour, f.h[0], f.h[1]), d = Math.hypot(f.x - player[0], f.z - player[2]);
      if (f.post) {
        // (one of a place comes and goes while you are not looking)
        if (due === !f.away) continue;
        if (S.fresh || d > 64 || !sees(f.x, f.y, f.z)) { f.away = !due; if (due) Object.assign(f, { x: f.post.x, z: f.post.z, y: f.post.y, yaw: f.post.yaw, moved: true }); }
      } else if (f.passes) {
        if (!f.away && S.fresh && d > FAR) f.away = true;
        // (one who has been behind the houses a good while, and is not on the way out of them, sets out anew)
        if (!f.away) f.hid = d < 62 && sees(f.x, f.y, f.z, true) ? 0 : (f.hid || 0) + 0.3;
        if (!f.away && f.hid > HID && d > 20) f.away = true;
        if (f.away) { if (due && !f.after && (S.fresh || sent < 2) && setOut(T, f, player, sees)) sent++; } else if (d > GONE || ((!due || f.errands > 5) && d > 20 && !sees(f.x, f.y, f.z))) f.away = true;
      }
    }
    S.fresh = false;
  }

  // ---- a step
  const theHour = (T) => T.hour >= HOUR[0] && T.hour < HOUR[1];
  const STOPS = { foot: [9, 16, "kneel"], statue: [6, 12, "bow"], standing: [7, 12, "bow"], head: [6, 12, "bow"], well: [6, 11, "draw"], buy: [6, 14, null], door: [4, 7, "knock"], tree: [12, 30, null], nave: [5, 11, "bow"], any: [2, 5, null] };
  function step(T, f, dt, player, walk) {
    if (f.away) return;
    // (far from any eye: a standing one is let be)
    if (f.post && player && Math.hypot(f.x - player[0], f.z - player[1]) > 75) return;
    const ease = (to) => { f.bend += Math.max(-dt / 0.9, Math.min(dt / 0.9, to - f.bend)); };
    if (theHour(T) && f.role !== "guard") {
      // (each a moment after the next)
      const late = (f.seed >>> 3) % 7 * 0.012 + (f.talkSeed || 0) % 5 * 0.01;
      if (T.hour > HOUR[0] + late) {
        walk.pace(f, 0, dt); f.look *= Math.max(0, 1 - 3 * dt);
        const off = walk.face(f, yawOf(-f.x, -f.z), dt * 0.6);
        if (f.pose !== "kneel" && f.pose !== "sit") { if (f.pose !== "bow" && f.bend > 0) { ease(0); if (f.bend <= 0) f.pose = "bow"; } else { f.pose = "bow"; ease(off < 0.3 ? 1 : 0); } }
        f.hushed = true;
        return;
      }
    } else if (f.hushed) {
      if (f.post && f.pose !== (f.own || null)) { ease(0); if (f.bend <= 0) f.pose = f.own || null; if (f.pose !== f.own) return; }
      f.hushed = false;
    }
    if (f.post) {
      if (f.own === undefined) f.own = f.pose;
      if (f.pose) ease(1);
      walk.pace(f, 0, dt);
      const d = Math.hypot(f.post.x - f.x, f.post.z - f.z);
      if (d > 0.3) { walk.walkTo(T, f, f.post.x, f.post.z, dt, player, f.pace); return; } // (home from a fright)
      f.wait -= dt;
      if (f.wait <= 0) { f.turn = f.turn ? 0 : (T.rand() - 0.5) * (f.role === "seller" ? 1 : 0.5); f.wait = 3 + T.rand() * 7; }
      walk.face(f, f.post.yaw + (f.pose ? 0 : f.turn), dt * 0.5);
      if (f.role === "seller" || !f.pose) f.look = walk.heed(f, player, dt); else f.look *= Math.max(0, 1 - dt * 2);
      return;
    }
    if (f.wait > 0) {
      f.wait -= dt;
      walk.pace(f, 0, dt);
      if (f.stop && f.at) { // (at what it came to)
        if (f.stop.yaw !== null) walk.face(f, f.stop.yaw + f.turn, dt * 0.7);
        ease(f.wait > 1 ? 1 : 0);
        f.look += ((f.pose ? 0 : Math.sin(f.wait * 0.8) * 0.5) - f.look) * Math.min(1, dt * 2);
      }
      return;
    }
    if (f.at) { f.at = false; f.pose = null; f.stop = null; f.bend = 0; }
    f.look *= Math.max(0, 1 - dt * 2);
    if (f.way) {
      const last = f.leg === f.way.length - 1, p = f.way[f.leg];
      const d = Math.hypot(p[0] - f.x, p[1] - f.z);
      if (!last && d < 0.55) { f.node = p[3]; f.leg++; return; }
      if (d > 0.05) f.y += (p[2] - f.y) * Math.min(1, (f.speed * dt) / d); // (drawn, it is set on the ground itself)
      if (walk.walkTo(T, f, p[0], p[1], dt, player, last && d < 1 ? f.pace * 0.7 : f.pace)) {
        f.node = p[3]; f.leg++;
        if (f.leg >= f.way.length) {
          const s = STOPS[f.stop ? f.stop.kind : "any"] || STOPS.any;
          f.way = null; f.at = true; f.errands = (f.errands || 0) + 1;
          f.wait = s[0] + T.rand() * (s[1] - s[0]); f.turn = 0;
          f.pose = f.role === "lamps" ? "reach" : f.role === "hawker" || f.role === "porter" ? null : s[2]; f.bend = 0;
        }
      }
      return;
    }
    if (f.round) { // (a Warden: up and down its round, a halt at each end)
      f.leg2 = ((f.leg2 || 0) + 1) % (2 * f.round.length - 2);
      const k = f.leg2 < f.round.length ? f.leg2 : 2 * f.round.length - 2 - f.leg2;
      f.way = route(f.node, f.round[k], f.seed); f.leg = 1;
      f.stop = { kind: "any", n: f.round[k], yaw: null };
      if (!f.way || f.way.length < 2) { f.way = null; f.wait = 5; }
      return;
    }
    walk.pace(f, 0, dt);
    if (f.after && !f.after.away && !f.after.gone && !f.after.busy) return; // (waits on the one it goes with)
    if (!errand(T, f, player)) { f.wait = 1 + T.rand() * 2; f.errands = (f.errands || 0) + 1; }
  }
  const back = (f) => (f.post ? [f.post.x, f.post.z] : f.way && f.way[f.leg] ? [f.way[f.leg][0], f.way[f.leg][1]] : (() => { const p = ways().at(f.node); return [p[0], p[1]]; })());

  // ---- how they hold themselves
  const CARRY = { crate: "arms", basket: "side", loaf: "arms", washing: "arms", sack: "shoulder", headload: "head", yoke: "yoke", tray: "arms", staff: "staff", lantern: "staff", candle: "arms", pole: "pole", broom: "broom", bundle: null };
  function pose(a, f, t, i) {
    const set = (key, k, v, u = 1) => { if (a[key]) a[key][k] += (v - a[key][k]) * u; };
    const arm = (side, flex, abd, bend, u = 1) => { set(`upper-${side}-arm`, 0, flex, u); set(`upper-${side}-arm`, 1, abd, u); set(`upper-${side}-arm`, 2, 0, u); set(`lower-${side}-arm`, 0, bend, u); };
    const hold = CARRY[f.prop];
    if (hold) for (const s of ["left", "right"]) { set(`${s}-fingers`, 0, 60); set("torso", 0, 0, 0.8); }
    if (hold === "arms" && (f.prop === "loaf" || f.prop === "candle")) { const n = f.prop === "loaf" ? -8 : -18; arm("left", 24, n, 76); arm("right", 24, n, 76); }
    else if (hold === "arms") { arm("left", 22, 2, 78); arm("right", 22, 2, 78); }
    else if (hold === "side") arm("right", 6, 16, 88);
    else if (hold === "shoulder") arm("right", 58, 18, 128);
    else if (hold === "head") arm("right", 118, 34, 82);
    else if (hold === "yoke") { arm("left", 38, 42, 96); arm("right", 38, 42, 96); }
    else if (hold === "staff") arm("right", 30, 18, 62);
    else if (hold === "pole") { arm("right", 34, 8, 88); arm("left", 20, 0, 60); }
    else if (hold === "broom") { const s = f.pose === "sweep" ? Math.sin(t * 2.2 + i) : 0; arm("right", 34, 2, 70); arm("left", 22, 0, 42); set("torso", 0, 13 * s); set("torso", 1, 9); }
    const u = f.bend || 0, e = u * u * (3 - 2 * u);
    if (!f.pose || !(e > 0)) return a;
    if (f.pose === "bow") { set("torso", 1, 24, e); set("head", 1, -24, e); set("neck", 1, -12, e); if (!hold) { arm("left", 26, -14, 72, e); arm("right", 26, -14, 72, e); } }
    else if (f.pose === "kneel") {
      for (const s of ["left", "right"]) { set(`${s}-leg`, 0, 4, e); set(`${s}-knee`, 0, 100, e); set(`${s}-foot`, 0, -30, e); }
      set("torso", 1, 12 + 9 * Math.sin(t * 0.35 + i), e); set("head", 1, -20, e);
      if (!hold) { arm("left", 40, -18, 92, e); arm("right", 40, -18, 92, e); }
      a.lift = (a.lift || 0) * (1 - e) - 0.43 * e;
    } else if (f.pose === "sit") {
      for (const s of ["left", "right"]) { set(`${s}-leg`, 0, 92, e); set(`${s}-knee`, 0, 62, e); set(`${s}-foot`, 0, 0, e); }
      a.lift = (a.lift || 0) * (1 - e) - 0.82 * e;
    } else if (f.pose === "knock") { const k = Math.sin(t * 9 + i) * (Math.sin(t * 1.4 + i) > 0.2 ? 1 : 0); arm("left", 74, 4, 72 + 12 * k, e); }
    else if (f.pose === "reach") { arm("right", 88, 4, 40, e); set("head", 1, 26, e); }
    else if (f.pose === "draw") { if (hold !== "yoke") { const k = Math.sin(t * 2.4 + i); arm("left", 52 + 18 * k, 0, 50, e); arm("right", 52 - 18 * k, 0, 50, e); } set("torso", 1, 18, e); }
    else if (f.pose === "wait") set("head", 1, 18, e);
    return a;
  }

  // What each carries, in the body's cells (20 mm) from the hips, held by
  // the trunk (part 2) or the head (0): x its left, y up, z before it.
  const WOOD = [112, 82, 52], DARK = [70, 50, 34], STRAW = [186, 152, 86], LINEN = [206, 196, 168], CLAY = [164, 92, 60], IRON = [66, 66, 70], FLAME = [255, 196, 96], BREAD = [176, 118, 60], CLOTH = [128, 44, 40];
  function prop(kind) {
    const out = [], tone = (c, x, y, z) => { const n = ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 15; return c.map((v) => Math.max(0, Math.min(255, v + n - 8))); };
    const put = (part, x, y, z, c) => out.push({ part, x: Math.round(x), y: Math.round(y), z: Math.round(z), rgb: tone(c, x | 0, y | 0, z | 0) });
    const shell = (part, x0, x1, y0, y1, z0, z1, c, top = true) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (x === x0 || x === x1 || y === y0 || (top && y === y1) || z === z0 || z === z1) put(part, x, y, z, typeof c === "function" ? c(x, y, z) : c); };
    const rod = (part, x, z, y0, y1, c) => { for (let y = y0; y <= y1; y++) put(part, x, y, z, c); };
    const round = (part, cx, cz, y0, y1, r, c, top = null) => { for (let y = y0; y <= y1; y++) for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) { const d = Math.hypot(x, z); if (d <= r + 0.3 && (d > r - 0.8 || y === y0 || (top && y === y1))) put(part, cx + x, y, cz + z, top && y === y1 && d < r - 0.8 ? top : c); } };
    if (kind === "crate") { shell(2, -10, 10, 5, 17, 13, 26, (x, y) => (y === 5 || y === 11 || y === 17 || Math.abs(x) === 10 ? DARK : WOOD)); for (let x = -8; x <= 8; x += 4) for (let y = 18; y <= 20 + ((x + 8) % 3); y++) put(2, x, y, 18 + (x & 3), [186, 146, 72]); }
    else if (kind === "sack") round(2, -11, -1, 24, 38, 6, [150, 130, 92], [120, 100, 70]);
    else if (kind === "headload") { round(0, 0, 0, 43, 49, 9, STRAW, CLOTH); round(0, 0, 0, 42, 42, 5, LINEN, LINEN); for (let k = 0; k < 9; k++) round(0, ((k * 5) % 11) - 5, ((k * 7) % 11) - 5, 50, 51, 1, [206, 120, 50], [206, 120, 50]); }
    else if (kind === "yoke") { for (let x = -30; x <= 30; x++) for (const z of [-4, -3]) put(2, x, 30, z, WOOD); for (const s of [-1, 1]) { rod(2, 29 * s, -4, 2, 29, STRAW); round(2, 29 * s, -4, -14, 1, 6, WOOD, [70, 100, 112]); } }
    else if (kind === "basket") { round(2, -15, 6, 2, 11, 6, STRAW, [96, 118, 58]); for (let k = 0; k < 6; k++) round(2, -15 + ((k * 3) % 7) - 3, 6 + ((k * 5) % 7) - 3, 12, 13, 1, k % 2 ? [186, 60, 44] : [208, 160, 60], [150, 120, 60]); }
    else if (kind === "loaf") { for (let x = -8; x <= 8; x++) for (let y = 9; y <= 13; y++) for (let z = 14; z <= 20; z++) if (((x / 8.5) ** 2 + ((y - 10) / 4) ** 2 + ((z - 17) / 3.6) ** 2) <= 1.05) put(2, x, y, z, x % 4 === 0 && y > 12 ? [220, 176, 110] : BREAD); shell(2, -9, 9, 7, 8, 13, 21, LINEN); }
    else if (kind === "washing") { for (const [y, c] of [[7, LINEN], [10, [86, 108, 150]], [13, LINEN], [16, CLOTH]]) shell(2, -9, 9, y, y + 2, 13, 23, c); }
    else if (kind === "tray") { shell(2, -13, 13, 6, 7, 12, 25, WOOD); for (let k = 0; k < 24; k++) { const x = -11 + (k % 8) * 3, z = 14 + Math.floor(k / 8) * 4, h = 2 + ((k * 7) % 5); for (let y = 8; y < 8 + h; y++) { put(2, x, y, z, LINEN); put(2, x + 1, y, z, LINEN); } if (k % 3 === 0) put(2, x, 8 + h, z, FLAME); } for (const s of [-1, 1]) for (let k = 0; k <= 14; k++) put(2, s * (12 - k * 0.45), 8 + k * 1.6, 12 - k * 0.55, DARK); }
    else if (kind === "staff") { rod(2, -13, 15, -46, 42, WOOD); round(2, -13, 15, 38, 41, 1, [196, 160, 70], [196, 160, 70]); for (let y = 24; y < 36; y++) put(2, -14 - (y & 1), y, 15, y % 3 ? LINEN : CLOTH); }
    else if (kind === "lantern") { rod(2, -13, 15, -46, 40, WOOD); for (let z = 15; z <= 22; z++) put(2, -13, 40, z, IRON); shell(2, -15, -11, 28, 36, 20, 24, (x, y, z) => (y === 28 || y === 36 || (Math.abs(x + 13) === 2 && (z === 20 || z === 24)) ? IRON : FLAME)); rod(2, -13, 22, 37, 39, IRON); }
    else if (kind === "candle") { round(2, 0, 17, 8, 15, 1, LINEN, LINEN); put(2, 0, 16, 17, FLAME); put(2, 0, 17, 17, FLAME); round(2, 0, 17, 7, 7, 3, IRON, IRON); }
    else if (kind === "pole") { rod(2, -8, 16, -20, 70, WOOD); for (let y = 66; y <= 72; y++) put(2, -8, y, 17, y > 69 ? FLAME : IRON); put(2, -8, 73, 17, FLAME); }
    else if (kind === "broom") { for (let k = 0; k <= 46; k++) put(2, -6 + k * 0.12, 20 - k * 1.3, 12 + k * 0.3, WOOD); for (let k = 0; k < 60; k++) put(2, -4 + (k % 9) - 1, -45 + Math.floor(k / 9), 26 + ((k * 3) % 3), STRAW); }
    else if (kind === "bundle") { round(2, 0, -14, 8, 26, 6, [120, 92, 60], DARK); for (let x = -10; x <= 10; x++) round(2, x, -13, 29, 31, 1, [150, 60, 50]); for (const s of [-1, 1]) for (let k = 0; k <= 10; k++) put(2, s * 6, 14 + k * 1.4, 7, DARK); }
    return out;
  }

  // ---- what is heard in the street (street-talk.js has the words)
  const long = (text) => 1.4 + text.length * 0.05;
  function hear(T, player, dt, flags = null) {
    const H = T.street && T.street.hear, W = window.StreetTalk;
    if (!H || !W || !player) return null;
    const near = (f, r) => !f.away && !f.busy && !f.gone && !f.talk && Math.abs((f.y || 0) - player[1]) < 1.6 && Math.hypot(f.x - player[0], f.z - player[2]) < r;
    if (H.now) {
      if (!H.now.who.every((f) => near(f, 8.5))) { H.now = null; H.rest = 3; return null; }
      H.left -= dt;
      if (H.left <= 0) { H.k++; if (H.k >= H.now.lines.length) { H.now = null; H.rest = 5; return null; } H.left = long(H.now.lines[H.k][1]); }
      const [w, text] = H.now.lines[H.k];
      return { name: H.now.names[w], text };
    }
    H.rest -= dt;
    if (H.rest > 0) return null;
    H.rest = 0.5;
    const turn = (key, n) => { const c = H.said.get(key) || 0; H.said.set(key, c + 1); return c % n; };
    for (let i = 0; i < PAIRS.length; i++) {
      const who = T.folk.filter((f) => f.pair === i);
      if (who.length < 2 || !who.every((f) => near(f, 6))) continue;
      // (what they have heard of you comes before their own, regard.js)
      const word = flags && (W.WORD_OF || []).find(([k]) => flags[k] && !flags[`heard-st-${k}`]);
      if (word) {
        flags[`heard-st-${word[0]}`] = true;
        const lines = word[1].map(([w, t]) => [w, t.replace(/\{who\}/g, flags[word[0]] === true ? "someone" : flags[word[0]])]);
        H.now = { who, names: ["A neighbour", "Another"], lines }; H.k = 0; H.left = long(lines[0][1]);
        return { name: H.now.names[lines[0][0]], text: lines[0][1] };
      }
      const c = H.said.get(`p${i}`) || 0;
      if (c >= PAIRS[i].words.length) continue; // (each is said once)
      const lines = W.WORDS[PAIRS[i].words[c]];
      H.said.set(`p${i}`, c + 1);
      H.now = { who, names: ["A neighbour", "Another"], lines }; H.k = 0; H.left = long(lines[0][1]);
      return { name: H.now.names[lines[0][0]], text: lines[0][1] };
    }
    const crier = T.folk.find((f) => (f.role === "hawker" || f.role === "seller") && near(f, f.role === "hawker" ? 7 : 5) && !(H.quiet > T.hour && H.quiet - T.hour < 1));
    if (crier) {
      const cries = W.CRIES[crier.role === "hawker" ? "hawker" : crier.says] || W.CRIES.hawker;
      const text = cries[turn(crier.says || "hawker", cries.length)];
      H.quiet = T.hour + 0.22; // (some 13 s without another)
      H.now = { who: [crier], names: [crier.role === "hawker" ? "A hawker" : "A seller"], lines: [[0, text]] }; H.k = 0; H.left = long(text);
      return { name: H.now.names[0], text };
    }
    return null;
  }

  return { HOUR, create, step, frame, pose, prop, hear, back, route, ways, LOOKS, PAIRS, SELLERS, ALONE, ROUNDS };
})();
