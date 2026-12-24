// The hub's townsfolk (the Tower level's Hall Square quarter, 2026-12-18):
// figures that keep the shops, browse in them and walk loops through the
// square, along the quay and up the road. Page-local: the server knows
// nothing of them, until one of the walkers, browsers or guards is made a
// full body (harm.js), which then follows its figure here (`f.full`, the
// body's id) unless something has happened to it (`f.busy`). Only on the tower's page, from the place's anchors
// (tools/tower-city.mjs):
//
//   keeper-<shop> x y z yaw   a shopkeeper, standing at the counter facing
//                             out; turns now and then, and looks at the
//                             player who comes near
//   browse-<n> x y z yaw      a spot inside a shop facing its wares; spots
//                             within GROUP m of each other make one shop,
//                             and a browser there moves between them
//   walk-<route>-<i> x 0 z 0  a route's points in order; a route whose last
//                             point is its first is walked round, one way;
//                             the rest out and back, each way on its own
//                             side (LANE m right of the line)
//
// The bodies, their looks and their gait are main.js's (townFrame); this
// file only says where each one is, which way it faces and how fast it
// goes. Pure: no page, no clock but the dt given.
//
//   Town.plan(anchors) → { keepers, browse, routes } from a place's anchors
//   Town.nearest(T, [x, z], yaw, reach, cone) → { i, f, d } the one to talk to
//   Town.hold(f, [x, z] | null) one held in talk (stops, turns to the player)
//     (Map name → [x, y, z, yaw] in mm and mrad), or null without any
//   Town.create(anchors, seed) → T { folk: [{ kind, x, z, yaw, speed,
//     stride, look, form, seed, outfit }] } or null
//   Town.step(T, dt, player) moves them on dt s; player: [x, z] or null
//   Town.lanes(route, name) → the lines walked on a route ([[x, z], ...] each),
//     for the checks
window.Town = (() => {
  const GROUP = 6; // m: browse spots this close are one shop
  const LANE = 0.4; // m: an out-and-back walker keeps this far right of the line
  const LANES = { quay: 0.25, road: 0.5 }; // (narrower or wider where the way is)
  const PACE = [1.0, 1.35]; // m/s: a walker's own pace, drawn
  const ACCEL = 1.6; // m/s²
  const TURN = 3.2; // rad/s at most
  const STOP = 1.2; // m: someone this close ahead stops a walker
  const HEED = 3.5; // m: a keeper looks at a player this close
  const ARRIVE = 0.25; // m
  const HOLD = 3; // s
  const WALKERS = { square: 3, quay: 3, road: 2 }; // per route (others: 1)
  const GUARDED = ["square", "quay"]; // the routes with a guard on them
  const SHOP_OUTFITS = ["peasant", "chiton", "nomad", "druid"];
  const DYES = ["madder", "woad", "weld", "green", "linen", "black", "murrey", "russet"];

  // (the rest are drawn) form 1: a woman
  const KEEPER_LOOKS = {
    "keeper-smith": { outfit: "peasant", dye: "russet" },
    "keeper-usher": { outfit: "druid", kit: "none", dye: "black", trim: "madder" },
  };

  function rng(seed) {
    let s = (Number(seed) >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // yaw that faces along (dx, dz): front = [−sin yaw, 0, −cos yaw]
  const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

  function plan(anchors) {
    if (!anchors) return null;
    const keepers = [], browse = [], routes = {};
    for (const [name, a] of anchors) {
      const at = { x: a[0] / 1000, z: a[2] / 1000, yaw: a[3] / 1000, name };
      if (name.startsWith("keeper-")) keepers.push(at);
      else if (name.startsWith("browse-")) browse.push(at);
      else if (name.startsWith("walk-")) {
        const m = /^walk-(.+)-(\d+)$/.exec(name);
        if (m) (routes[m[1]] || (routes[m[1]] = []))[Number(m[2])] = [at.x, at.z];
      }
    }
    for (const r of Object.keys(routes)) { routes[r] = routes[r].filter(Boolean); if (routes[r].length < 2) delete routes[r]; }
    if (!keepers.length && !browse.length && !Object.keys(routes).length) return null;
    // browse spots grouped into shops
    const shops = [];
    for (const s of browse) {
      const shop = shops.find((g) => g.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < GROUP));
      if (shop) shop.push(s); else shops.push([s]);
    }
    return { keepers, browse, shops, routes };
  }

  const closed = (pts) => pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.01;
  // a line moved `off` m to the right of its travel (right of facing
  // [dx, dz] is [−dz, dx]... in this world's handedness: x east, z south,
  // looking −z the right hand is +x, so right of (dx, dz) is (−dz, dx))
  function offset(pts, off) {
    if (!off) return pts.map((p) => p.slice());
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      return [p[0] - (dz / l) * off, p[1] + (dx / l) * off];
    });
  }
  function lanes(pts, name) {
    if (closed(pts)) return [pts.map((p) => p.slice())];
    const off = LANES[name] ?? LANE;
    return [offset(pts, off), offset(pts.slice().reverse(), off)];
  }

  function create(anchors, seed, hour = 12, flags = null) {
    const P = plan(anchors), inn = window.House ? window.House.create(anchors, hour, flags) : [];
    if (!P) return null;
    const R = rng(seed || 1), folk = [];
    const add = (f) => folk.push({
      yaw: 0, speed: 0, stride: 0, look: 0, turn: 0, wait: 2 + R() * 6,
      form: R() < 0.5 ? 0 : 1, seed: (R() * 4294967296) >>> 0,
      outfit: SHOP_OUTFITS[Math.floor(R() * SHOP_OUTFITS.length)], kit: R() < 0.5 ? "none" : "light",
      dye: DYES[Math.floor(R() * DYES.length)], trim: DYES[Math.floor(R() * DYES.length)],
      pace: PACE[0] + R() * (PACE[1] - PACE[0]), ...f,
    });
    // (the inn's and the shops' own people, house.js, are not keepers standing still)
    for (const k of P.keepers) if (!inn.some((f) => f.name === k.name)) add({ kind: "keeper", name: k.name, x: k.x, z: k.z, yaw: k.yaw, base: k.yaw, ...(KEEPER_LOOKS[k.name] || {}) });
    // a browser per shop, two in the biggest (the Hall)
    const shops = P.shops.slice().sort((a, b) => b.length - a.length);
    shops.forEach((shop, n) => {
      const count = n === 0 && shop.length > 2 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const s = shop[(i * 2) % shop.length];
        add({ kind: "browse", shop, spot: shop.indexOf(s), x: s.x, z: s.z, yaw: s.yaw, base: s.yaw, wait: 4 + R() * 10 });
      }
    });
    for (const [name, pts] of Object.entries(P.routes)) {
      const ways = lanes(pts, name), loop = ways.length === 1, n = WALKERS[name] || 1;
      const total = length(ways[0]);
      for (let i = 0; i < n; i++) {
        const way = loop ? 0 : i % 2, at = ((i + 0.5) / n) * total;
        const p = along(ways[way], at);
        add({ kind: "walk", route: name, ways, way, loop, next: p.next, x: p.x, z: p.z, yaw: p.yaw, wait: R() < 0.5 ? 0 : R() * 3 });
      }
    }
    for (const f of inn) add(f);
    // (harm.js) two of the town's guards on their rounds, one of the square
    // and one of the quay; last, so nobody else's looks are drawn anew
    for (const name of GUARDED) {
      const pts = P.routes[name];
      if (!pts) continue;
      const ways = lanes(pts, name), p = along(ways[0], length(ways[0]) * 0.7);
      add({ kind: "walk", role: "guard", route: name, ways, way: 0, loop: ways.length === 1, next: p.next, x: p.x, z: p.z, yaw: p.yaw, wait: 0, form: 0, outfit: "peasant", kit: "none", dye: "madder", trim: "black", pace: 1.05 });
    }
    const T = { folk, rand: R, plan: P, hour, flags };
    if (window.Street) window.Street.create(T, add, hour); // (street.js: all the rest of the street, after these)
    return T;
  }
  function length(pts) { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; }
  // the point `at` m along a line: { x, z, yaw, next (index of the point ahead) }
  function along(pts, at) {
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dz);
      if (at <= l || i === pts.length - 1) { const t = l ? Math.min(1, at / l) : 0; return { x: pts[i - 1][0] + dx * t, z: pts[i - 1][1] + dz * t, yaw: yawOf(dx, dz), next: i }; }
      at -= l;
    }
    return { x: pts[0][0], z: pts[0][1], yaw: 0, next: 1 };
  }

  // eases f's yaw toward `want`; returns how far off it still is
  function face(f, want, dt) {
    const d = wrap(want - f.yaw), s = Math.min(Math.abs(d), TURN * dt);
    f.yaw = wrap(f.yaw + Math.sign(d) * s);
    return Math.abs(d) - s;
  }
  function pace(f, want, dt) {
    f.speed += Math.max(-ACCEL * dt * 2, Math.min(ACCEL * dt, want - f.speed));
    if (f.speed < 0.01 && want === 0) f.speed = 0;
  }
  // whether someone (the player, or another of the folk) stands within STOP
  // m ahead of f, inside ±50° of its facing
  function blocked(T, f, player, folkToo) {
    const fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw);
    const ahead = (x, z) => { const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz); return d > 0.05 && d < STOP && (dx * fx + dz * fz) > d * 0.64; };
    if (player && ahead(player[0], player[1])) return true;
    if (folkToo) for (const o of T.folk) if (o !== f && !o.away && !o.gone && Math.abs((o.y || 0) - (f.y || 0)) < 1.5 && ahead(o.x, o.z)) return true;
    return false;
  }
  // moves f toward (x, z) at its pace; true once there
  function walkTo(T, f, x, z, dt, player, want) {
    const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz);
    if (d < ARRIVE) return true;
    const off = face(f, yawOf(dx, dz), dt);
    // (two that wait on each other for HOLD s, face to face at a turn or
    // in a shop's aisle, give way: the one held passes by for a moment)
    f.ghost = Math.max(0, (f.ghost || 0) - dt);
    const held = blocked(T, f, player, !f.ghost);
    f.held = held ? (f.held || 0) + dt : 0;
    if (f.held > HOLD) { f.ghost = 2.5; f.held = 0; }
    pace(f, off > 0.6 || held ? 0 : want, dt);
    const s = Math.min(d, f.speed * dt);
    f.x += (dx / d) * s; f.z += (dz / d) * s;
    f.stride += s;
    return false;
  }

  const WALK = { walkTo, face, pace, heed }; // (what street.js moves its people with)
  function step(T, dt, player) {
    if (!T || !(dt > 0)) return;
    const R = T.rand;
    for (const f of T.folk) {
      if (f.busy || f.gone) continue; // (harm.js: hurt, frightened, hunting or dead: not its day's)
      // (talk: one spoken to stops where it is and turns to the speaker)
      if (f.talk) {
        pace(f, 0, dt);
        const want = yawOf(f.talk[0] - f.x, f.talk[1] - f.z);
        if (f.kind === "keeper" || (f.kind === "inn" && !f.way) || (f.kind === "street" && f.pose && f.bend > 0)) { if (f.kind !== "street") face(f, f.base, dt * 0.5); f.look = f.pose === "lie" ? 0 : heed(f, f.talk, dt); }
        else { face(f, want, dt); f.look *= Math.max(0, 1 - dt * 3); }
        continue;
      }
      if (f.kind === "inn") { window.House.step(f, dt, T.hour, blocked(T, f, player, false), T.taken, T.flags); continue; }
      if (f.kind === "street") { window.Street.step(T, f, dt, player, WALK); continue; }
      f.wait -= dt;
      if (f.kind === "keeper") {
        if (f.wait <= 0) { f.turn = f.turn ? 0 : (R() - 0.5) * 1.6; f.wait = f.turn ? 2 + R() * 3 : 6 + R() * 10; }
        face(f, f.base + f.turn, dt * 0.5);
        f.look = heed(f, player, dt);
        pace(f, 0, dt);
      } else if (f.kind === "browse") {
        const s = f.shop[f.spot];
        if (f.going) {
          if (walkTo(T, f, s.x, s.z, dt, player, 0.8)) { f.going = false; f.wait = 5 + R() * 9; }
        } else {
          pace(f, 0, dt);
          face(f, s.yaw + f.turn, dt * 0.6);
          if (f.wait <= 0) {
            const free = f.shop.map((o, i) => i).filter((i) => i !== f.spot && !T.folk.some((o) => o !== f && o.shop === f.shop && o.spot === i));
            if (free.length && R() < 0.7) { f.spot = free[Math.floor(R() * free.length)]; f.going = true; f.turn = 0; }
            else { f.turn = f.turn ? 0 : (R() - 0.5) * 1.2; f.wait = 3 + R() * 7; }
          }
        }
        f.look = Math.max(-0.6, Math.min(0.6, f.look + (Math.sin(f.wait * 0.7) * 0.4 - f.look) * Math.min(1, dt)));
      } else {
        if (f.wait > 0) { pace(f, 0, dt); f.look = Math.sin(f.wait * 1.3) * 0.5; continue; }
        f.look *= Math.max(0, 1 - dt * 2);
        const pts = f.ways[f.way], p = pts[f.next];
        if (walkTo(T, f, p[0], p[1], dt, player, f.pace)) {
          f.next++;
          if (f.next >= pts.length) {
            if (f.loop) f.next = 1;
            else { f.way = 1 - f.way; f.next = 1; f.wait = 2 + R() * 4; }
          } else if (R() < 0.12) f.wait = 2 + R() * 4; // (a pause to look about)
        }
      }
    }
  }
  // a keeper's head turned toward a player close by (radians, ±1.1), else back
  function heed(f, player, dt) {
    let want = 0;
    if (player) {
      const dx = player[0] - f.x, dz = player[1] - f.z, d = Math.hypot(dx, dz);
      if (d < HEED && d > 0.1) want = Math.max(-1.1, Math.min(1.1, wrap(yawOf(dx, dz) - f.yaw)));
    }
    return f.look + (want - f.look) * Math.min(1, dt * 3);
  }

  // (talk) the one of the folk nearest `player` ([x, z]) within `reach` m
  // and inside ±`cone` rad of `yaw` (the way the player faces), or null:
  // { i, f, d }
  const OVER_BAR = new Set(["keep", "tap"]); // (inn.js) who serves over the bar is heard across it
  // (`y`, when given: the player's height, so nobody is heard through a floor)
  function nearest(T, player, yaw, reach, cone, y = null) {
    if (!T || !player) return null;
    let best = null;
    T.folk.forEach((f, i) => {
      if (f.away || f.busy || f.pose === "lie" || (y !== null && f.y !== undefined && Math.abs(f.y - y) > 1.2)) return;
      const dx = f.x - player[0], dz = f.z - player[1], d = Math.hypot(dx, dz);
      if (d > (OVER_BAR.has(f.spot) ? reach + 0.8 : reach)) return;
      const off = d > 0.4 ? Math.abs(wrap(yawOf(dx, dz) - yaw)) : 0, score = d * (1 + 2 * off); // (at a full bar: the one faced, not the one beside)
      if (off > cone || (best && score >= best.score)) return;
      best = { i, f, d, score };
    });
    return best;
  }
  // (talk) f held in talk with a player at [x, z], or let go (null)
  function hold(f, at) {
    if (at) f.talk = [at[0], at[1]];
    else if (f.talk) { f.talk = null; f.wait = Math.max(f.wait || 0, 1.5); }
  }

  return { plan, create, step, lanes, nearest, hold, GROUP, LANE };
})();
