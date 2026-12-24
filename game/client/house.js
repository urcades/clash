// The town's houses with a life of their own (the inn, inn.js; the shops,
// smithy.js, outfitter.js, healer.js, buyer.js): who is in each at each hour, and how
// they get about in it. A house's people have a day: a list of [hour,
// spot], the spot theirs from that hour until the next. When the hour turns
// they get up, walk there through the rooms, up the stairs and out of the
// doors, and sit, stand, lie down or set to work. Someone who goes home
// leaves by the street and is gone at the far end.
//
// Page-local, as the rest of the townsfolk (town.js, which steps them):
// never sent, never struck. Pure: no page, no clock but what is given.
//
//   House.add({ ... }) → H, a house, in House.all from then on:
//     id      its name; its folk are { kind: "inn", house: H, ... }
//     needs   an anchor its place must have (else nobody is in)
//     doors   what its doors' mechanisms are named after ("door-inn-")
//     leaves  { door: [another leaf that opens with it] }
//     inside  p (feet, m) → whether that is in the house, its doorsteps with it
//     nodes   name → [x, floor, z] (game metres); House.STREET's are every house's
//     ways    [from, to, door passed]
//     spots   name → [node it is reached from, x, floor, z, yaw, how, lift]
//             how: stand, sit (a bench or chair), stool (a bar stool), lie (a
//             bed: the yaw the way the feet point from the pillow; lift: the
//             bed's height, 0.68 m if not given), away, or one of `poses`
//     cast    [{ name, form, seed, outfit, dye, trim, kit, prop, day, turns }]:
//             name finds their talk (talk.js); seed: the look drawn, given for
//             someone who is in two houses (else Town's own); turns: [flag, day], the day
//             kept instead once that flag is set (tale.js), the first that
//             holds; prop: one of Street.prop's, or of `props`, carried
//             always; or { kind, at: [how, ...] }, only in those poses
//     poses   name → (set, arm, t, i) => … over a standing body: set(key, k,
//             v), arm(side, flex, abduct, bend), and what they return is lift (m)
//     props   name → () => [{ part, x, y, z, rgb }] (as Street.prop's)
//     beds    { flag: spot } a bed the player may have for the night
//     holds   { prop: one of Street.prop's } a prop of `props` held as that one is
//     rests   [pose] work laid down while its worker is spoken to
//     works   { spot: { beat: (t) → { k, hit }, at: [x, y, z], sparks, along, facts, quiet } }
//             a blow at `at` each time k goes up and `hit` holds: `sparks`
//             of them flying (about `along`, up if not given), and unless
//             quiet a hammer on an anvil heard (sound-events.js, its `facts`)
//     says    { spot: { name: script } } another talk than their name's, there
//     things  whether it has things to look at (tale.js), seats the player
//             may take: any house's free sit and stool spots
//   House.at(p) → the house p is in, or null
//   House.create(anchors, hour, flags) → every house's folk
//   House.step(f, dt, hour, held, taken, flags) moves one on (`taken`: { house, spot } the player has)
//   House.ajar(folk, was, dt) → Map of door mechanism → how far (0..1) it is drawn open for whoever is passing
//   House.sit(angles, pose, u, t, i, f) bends an angle set (Rig's) into a pose
//   H.route(a, b), H.spotAt(name, hour, flags)
window.House = (() => {
  const all = [];
  // the ways off, the same for every house on the canal's north bank
  const STREET = {
    quayW: [-44, 0, 191.5], quayE: [44, 0, 191.5], quayM: [-13.2, 0, 191.5], bridge: [1, 0, 191.5], road: [1, 0, 149],
  };
  const STREETWAYS = [["quayW", "quayM"], ["quayM", "bridge"], ["bridge", "quayE"], ["bridge", "road"]];
  const GONE = {
    gone: ["quayW", -44, 0, 191.5, 0, "away"], goneE: ["quayE", 44, 0, 191.5, 0, "away"], goneS: ["road", 1, 0, 149, 0, "away"],
  };
  const dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.5, a[2] - b[2]);
  const PACE = 1.15, STAIRS = 0.75, ACCEL = 1.8, TURN = 4, SETTLE = 0.9, BED = 0.68; // m/s, m/s², rad/s, s to sit down or get up, m
  const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const yawOf = (dx, dz) => Math.atan2(-dx, -dz);
  function spotOf(day, hour) {
    const h = ((hour % 24) + 24) % 24;
    const list = day.slice().sort((a, b) => a[0] - b[0]);
    let at = list[list.length - 1][1]; // (before the day's first, last night's last)
    for (const [from, spot] of list) if (h >= from) at = spot;
    return at;
  }
  const dayOf = (c, flags) => { const t = flags && c.turns && c.turns.find(([k]) => flags[k]); return t ? t[1] : c.day; };

  function add(spec) {
    const N = { ...STREET, ...spec.nodes }, WAYS = [...STREETWAYS, ...spec.ways], SPOTS = { ...GONE, ...spec.spots }, CAST = spec.cast;
    const near = {};
    for (const [a, b, door] of WAYS) for (const [p, q] of [[a, b], [b, a]]) (near[p] || (near[p] = [])).push({ to: q, d: dist(N[p], N[q]), door: door || null });
    // the shortest way, each step { x, y, z, door }
    function route(from, to) {
      const best = { [from]: 0 }, back = {}, open = new Set([from]);
      while (open.size) {
        let at = null;
        for (const k of open) if (at === null || best[k] < best[at]) at = k;
        open.delete(at);
        if (at === to) break;
        for (const e of near[at] || []) {
          const d = best[at] + e.d;
          if (best[e.to] === undefined || d < best[e.to] - 1e-9) { best[e.to] = d; back[e.to] = { from: at, door: e.door }; open.add(e.to); }
        }
      }
      if (best[to] === undefined) return null;
      const out = [];
      for (let k = to; k !== from; k = back[k].from) out.unshift({ node: k, x: N[k][0], y: N[k][1], z: N[k][2], door: back[k].door });
      return out;
    }
    const spotAt = (name, hour, flags = null) => { const c = CAST.find((p) => p.name === name); return c ? spotOf(dayOf(c, flags), hour) : null; };
    const leaves = spec.leaves || {}, pre = spec.doors;
    const DOORS = WAYS.filter((w) => w[2]).flatMap(([a, b, door]) => [door, ...(leaves[door] || [])].map((leaf) => ({
      door: pre + leaf, way: pre + door, x: (N[a][0] + N[b][0]) / 2, y: (N[a][1] + N[b][1]) / 2, z: (N[a][2] + N[b][2]) / 2 })));
    const H = { ...spec, NODES: N, WAYS, SPOTS, CAST, DOORS, route, spotAt, poses: spec.poses || {}, props: spec.props || {}, beds: spec.beds || {}, holds: spec.holds || {}, rests: spec.rests || [], works: spec.works || {}, says: spec.says || {} };
    all.push(H);
    return H;
  }
  const at = (p) => (p ? all.find((H) => H.inside(p)) || null : null);

  // puts f in spot k at once
  function place(f, k) {
    const s = f.house.SPOTS[k];
    f.spot = k; f.node = s[0]; f.way = null; f.leg = 0;
    f.x = s[1]; f.y = s[2]; f.z = s[3]; f.yaw = s[4]; f.base = s[4];
    f.pose = s[5]; f.rise = s[6]; f.settled = 1; f.away = s[5] === "away"; f.speed = 0; f.moved = true;
  }
  function create(anchors, hour, flags = null) {
    if (!anchors) return [];
    return all.filter((H) => anchors.has(H.needs)).flatMap((H) => H.CAST.map((c, i) => {
      const f = { kind: "inn", house: H, name: c.name || null, day: c.day, turns: c.turns, form: c.form, seed: c.seed, outfit: c.outfit, dye: c.dye, trim: c.trim, kit: c.kit, prop: c.prop, look: 0, stride: 0, speed: 0, wait: 1 + i * 0.7, late: (i * 0.37) % 0.25 };
      for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k]; // (the rest drawn by Town)
      place(f, spotOf(dayOf(c, flags), hour));
      return f;
    }));
  }
  // `hour` the place's; `held` whether someone stands in the way ahead.
  // More than an hour's jump (a night slept, a check's clock) sets everyone
  // where the hour has them.
  function step(f, dt, hour, held, taken = null, flags = null) {
    if (!(dt > 0)) return;
    const { NODES: N, SPOTS, route } = f.house;
    const h = hour - f.late; // (nobody keeps time to the minute)
    let want = spotOf(dayOf(f, flags), h);
    if (taken && taken.house === f.house && want === taken.spot && want !== f.spot) want = f.way ? f.to : f.spot; // (the player has the seat: they wait where they are)
    const jump = f.hour === undefined ? 0 : Math.abs(((hour - f.hour + 36) % 24) - 12);
    f.hour = hour;
    if (jump > 1) { if (want !== f.spot || f.way) place(f, want); return; }
    if (!f.way && want !== f.spot) {
      const s = SPOTS[want], w = route(f.node, s[0]);
      if (!w) { place(f, want); return; }
      const at = N[f.node];
      f.way = [{ x: at[0], y: at[1], z: at[2], door: null, node: f.node }, ...w, { x: s[1], y: s[2], z: s[3], door: null, last: true }];
      f.leg = 0; f.to = want;
    }
    if (!f.way) {
      f.speed = 0;
      if (f.pose !== "away") f.settled = Math.min(1, f.settled + dt / SETTLE);
      f.wait -= dt;
      if (f.wait <= 0) { f.glance = f.glance ? 0 : Math.sin(f.hour * 911 + f.x * 7) * 0.7; f.wait = 2.5 + Math.abs(Math.sin(f.hour * 577 + f.z)) * 7; }
      if (f.pose !== "lie") f.look += ((f.glance || 0) - f.look) * Math.min(1, dt * 2);
      else f.look = 0;
      const t = wrap(f.base - f.yaw);
      f.yaw = wrap(f.yaw + Math.sign(t) * Math.min(Math.abs(t), TURN * dt));
      return;
    }
    if (f.settled > 0) { // getting up first
      f.settled = Math.max(0, f.settled - dt / SETTLE);
      f.away = false;
      f.look *= Math.max(0, 1 - 3 * dt);
      return;
    }
    const p = f.way[f.leg], dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
    if (d < (p.last ? 0.05 : 0.2)) {
      f.y = p.y;
      if (p.node) f.node = p.node;
      f.leg++;
      if (f.leg >= f.way.length) {
        const s = SPOTS[f.to];
        f.spot = f.to; f.node = s[0]; f.way = null; f.base = s[4]; f.pose = s[5]; f.rise = s[6]; f.y = s[2]; f.speed = 0;
        f.away = s[5] === "away";
        if (f.away) f.settled = 1;
      }
      return;
    }
    const from = f.leg ? f.way[f.leg - 1] : null, span = from ? Math.hypot(p.x - from.x, p.z - from.z) : 0;
    if (from && span > 0.1) f.y = p.y + (from.y - p.y) * Math.min(1, d / span);
    const t = wrap(yawOf(dx, dz) - f.yaw);
    f.yaw = wrap(f.yaw + Math.sign(t) * Math.min(Math.abs(t), TURN * dt));
    f.held = held ? (f.held || 0) + dt : 0;
    const stop = Math.abs(t) > 0.8 || (f.held > 0 && f.held < 2.5), steep = from && Math.abs(p.y - from.y) > 1;
    const v = stop ? 0 : Math.min(steep ? STAIRS : PACE, p.last ? Math.max(0.4, d * 2) : 9);
    f.speed += Math.max(-ACCEL * 2 * dt, Math.min(ACCEL * dt, v - f.speed));
    const s = Math.min(d, f.speed * dt);
    f.x += (dx / d) * s; f.z += (dz / d) * s; f.stride += s;
  }
  // the doors drawn open for whoever is passing: `was` the last frame's
  // map (eased toward this one's)
  function ajar(folk, was, dt) {
    for (const H of all) for (const d of H.DOORS) {
      const by = folk.some((f) => f.house === H && f.way && !f.away && f.settled <= 0 && Math.abs(f.y - d.y) < 1 && Math.hypot(f.x - d.x, f.z - d.z) < 1.7
        && ((f.way[f.leg] && f.way[f.leg].door && H.doors + f.way[f.leg].door === d.way) || (f.leg && f.way[f.leg - 1].door && H.doors + f.way[f.leg - 1].door === d.way)));
      const u = was.get(d.door) || 0, next = by ? Math.min(1, u + dt * 2.2) : Math.max(0, u - dt * 1.4);
      if (next > 0) was.set(d.door, next); else was.delete(d.door);
    }
    return was;
  }
  // Bends a standing angle set (Rig's, degrees, lift in m) into a pose, u
  // 0..1 of the way there. t: a clock, for a drinker's arm; f: whose it is
  // (its house's own poses, its bed's height)
  const ease = (u) => u * u * (3 - 2 * u);
  function sit(a, pose, settled, t = 0, i = 0, f = null) {
    const u = ease(Math.max(0, Math.min(1, settled)));
    if (!(u > 0) || pose === "stand" || pose === "away") return a;
    const set = (key, k, v) => { if (a[key]) a[key][k] += (v - a[key][k]) * u; };
    if (pose === "lie") {
      for (const side of ["left", "right"]) { set(`${side}-leg`, 0, 0); set(`${side}-knee`, 0, 4); set(`upper-${side}-arm`, 0, 10); set(`upper-${side}-arm`, 1, 6); set(`lower-${side}-arm`, 0, 60); }
      a.pitch = (Math.PI / 2) * u; a.lift = (a.lift || 0) * (1 - u) + (f && f.rise !== undefined ? f.rise : BED) * u;
      return a;
    }
    const own = f && f.house && f.house.poses[pose];
    if (own) {
      const arm = (side, flex, abd, bend) => { set(`upper-${side}-arm`, 0, flex); set(`upper-${side}-arm`, 1, abd); set(`upper-${side}-arm`, 2, 0); set(`lower-${side}-arm`, 0, bend); };
      const chair = () => { for (const side of ["left", "right"]) { set(`${side}-leg`, 0, 86); set(`${side}-leg`, 1, 7); set(`${side}-knee`, 0, 86); set(`${side}-foot`, 0, 0); } return -0.4; }; // (sat, the arms the pose's own)
      const lift = own(set, arm, t, i, chair);
      if (lift) a.lift = (a.lift || 0) * (1 - u) + lift * u;
      return a;
    }
    const high = pose === "stool";
    // a cup to the mouth now and then, the other hand on the table
    const drink = Math.max(0, Math.sin(t * 0.45 + i * 2.1) - 0.86) / 0.14;
    for (const side of ["left", "right"]) {
      set(`${side}-leg`, 0, high ? 68 : 86); set(`${side}-leg`, 1, 7); set(`${side}-knee`, 0, high ? 78 : 86); set(`${side}-foot`, 0, 0);
      const lifts = side === "right" ? drink : 0;
      set(`upper-${side}-arm`, 0, 28 + 34 * lifts); set(`upper-${side}-arm`, 1, 8); set(`lower-${side}-arm`, 0, 62 + 58 * lifts);
    }
    set("torso", 1, 6);
    a.lift = (a.lift || 0) * (1 - u) + (high ? -0.12 : -0.4) * u;
    return a;
  }

  return { all, add, at, create, step, ajar, sit, spotOf, dayOf, STREET };
})();
