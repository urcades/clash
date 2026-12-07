// Hazards, slice 5: the clone in the living place. What the place's
// hazards cost its way (Nav's `danger`), how it saves itself from them, and
// the chances it takes with them against the player. The owner's "B": it
// keeps out of danger and takes what is in front of it. One rule for both
// bodies: it acts only through what the player has (its walk, its swing,
// E at a thing, putting down what it holds); this module only chooses.
// Pure; the page and the duel simulator use it alike.
//
//   Hazard.DEFAULTS; Hazard.knobs(values) → k (the `clone.*` hazard knobs,
//     and `fire.douse_mm`, `fire.thick_pm`, in m and shares)
//   Hazard.make(b) → H: built place b's fixed hazards (spikes, ice, the
//     ground under hung things and the murder hole, the portcullis's line,
//     the turning and sliding parts), its ropes that hold something, and
//     the levers that drop something
//   Hazard.view(H, v) → H: what changes, this frame: v { water (Water's W),
//     waterK, fire (Fire's F), mech (Mech's m, or null), now (ms), floats
//     (its body with what it carries lighter than water), wind (0..1 of its
//     capacity), k (knobs) }
//   Hazard.danger(H, x, y, z) → what standing with its feet at (x, y, z)
//     costs, m of way a metre walked there (0: nothing); Hazard.fn(H) → the
//     same bound for Nav (opts.danger), or null when off
//   Hazard.at(H, p) → the hazard it stands in: { kind, cost } or null
//   Hazard.create() → st: its memory (what it is doing about a hazard)
//   Hazard.decide(st, H, decision, ctx, k, now) → { decision, use (a `use`
//     line's thing to send, or null), drop ("left" | "right" | null: put
//     down what that hand holds), say, kind }: the decision with its goal
//     taken out of danger (saving itself first, then refusing to stand in
//     danger, then a chance), as the clone's other layers wrap theirs.
//     ctx { nav, me, yaw, you, youDown, reach (its reach, m), hull, step,
//     height, aflame, heavy ({ hand } or null: what it would put down to
//     float), shed (bodies, slice 5: the armour piece it would take off
//     to float, or null; the result's `shed` when it should), edge
//     ({ hand } or null: a held edge), swinging, fighting,
//     mode, offer (p → Mech.offer's for feet p, or null), dt (s), kind
//     (creatures 5: its kind's flags, Creature.mind's; null: a man's) }.
//     The decision may carry `goalY` (the height of its goal: a goal on a
//     floor above another) and `straight` (walk straight there, no map:
//     swimming).
window.Hazard = (() => {
  const CHEST = 1.3; // m: deep water (Water.CHEST)
  const HOLD_S = 0.5; // s: E held at a thing before it works (Rack.HOLD_S)
  const SAVE_MS = 400; // ms: a way out looked for again at most this often
  const WAIT_MS = 500; // ms: a place to wait out of danger looked for again at most this often
  const SPOT_MS = 1000; // ms: a chance's place looked for again at most this often
  const TRIES = 3; // swings at a rope before it gives the chance up
  const DEFAULTS = Object.freeze({
    on: true, spikes: 20, ice: 3, thinIce: 10, fire: 30, smoke: 20, sink: 40, swim: 6, under: 4, gear: 30,
    refuse: 10, leaveSmoke: 0.2, douseM: 15, chance: true, chanceM: 8, chanceMs: 8000, douse: 0.6, thick: 0.4,
  });
  // the knobs (thousandths, as every knob): clone.hazards (on), the costs
  // (m of way a metre: clone.spikes_cost, clone.ice_cost, clone.thin_ice_cost,
  // clone.fire_cost, clone.smoke_cost at thick smoke, clone.sink_cost,
  // clone.swim_cost, clone.under_cost, clone.gear_cost), clone.refuse_cost
  // (a goal dearer than this a metre it waits by instead), clone.smoke_leave_pm
  // (the smoke at its head it leaves), clone.douse_mm (how far it goes for
  // water aflame), clone.chance (on), clone.chance_mm (how far out of its
  // way, m of way), clone.chance_ms (at most one chance this often)
  function knobs(values) {
    const v = (key, d) => { const x = values && values[key] !== undefined && values[key] !== null ? Number(values[key]) : NaN; return Number.isFinite(x) ? x / 1000 : d; };
    return {
      on: v("clone.hazards", 1) > 0,
      spikes: v("clone.spikes_cost", 20), ice: v("clone.ice_cost", 3), thinIce: v("clone.thin_ice_cost", 10),
      fire: v("clone.fire_cost", 30), smoke: v("clone.smoke_cost", 20), sink: v("clone.sink_cost", 40),
      swim: v("clone.swim_cost", 6), under: v("clone.under_cost", 4), gear: v("clone.gear_cost", 30),
      refuse: v("clone.refuse_cost", 10), leaveSmoke: v("clone.smoke_leave_pm", 200) / 1000, douseM: v("clone.douse_mm", 15000) / 1000,
      chance: v("clone.chance", 1) > 0, chanceM: v("clone.chance_mm", 8000) / 1000, chanceMs: v("clone.chance_ms", 8000),
      douse: v("fire.douse_mm", 600) / 1000, thick: v("fire.thick_pm", 400) / 1000,
    };
  }

  const P = () => window.Place;
  const GONE = 4;
  const mmBox = (bx) => [bx[0] / 1000, bx[2] / 1000, bx[3] / 1000, bx[5] / 1000];
  const grow = (a, e, ez = e) => [a[0] - e, a[1] - ez, a[2] + e, a[3] + ez];
  const inside = (a, x, z) => x >= a[0] && x <= a[2] && z >= a[1] && z <= a[3];
  // the box (mm, x0 y0 z0 x1 y1 z1) of blocks `ids` as the plan built them
  function boxOf(b, ids) {
    const B = b.orig || b.blocks, out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const id of ids) for (let a = 0; a < 3; a++) { out[a] = Math.min(out[a], B[7 * id + a]); out[3 + a] = Math.max(out[3 + a], B[7 * id + 3 + a]); }
    return out;
  }

  function make(b) {
    const plan = b.plan, zones = [], ropes = [], levers = [];
    const matName = (i) => (plan.materials[i] ? plan.materials[i].name : "");
    // each part's blocks
    const byPart = new Map();
    for (let id = b.groundCount; id < b.count; id++) {
      const pi = b.boxes[b.owner[id]].part;
      if (!byPart.has(pi)) byPart.set(pi, []);
      byPart.get(pi).push(id);
    }
    // spikes and ice: by their material
    plan.parts.forEach((part, pi) => {
      const m = matName(part.material), bx = part.box;
      if (m === "spikes") zones.push({ kind: "spikes", at: grow(mmBox(bx), 0.2), y0: bx[1] / 1000 - 0.4, y1: bx[4] / 1000 + 0.05 });
      else if (m === "ice") {
        const at = mmBox(bx), top = bx[4] / 1000;
        const over = (plan.basins || []).findIndex((w) => w.at[0] < bx[3] && w.at[2] > bx[0] && w.at[1] < bx[5] && w.at[3] > bx[2] && w.bottom < bx[1]);
        zones.push({ kind: over >= 0 ? "thinIce" : "ice", at: grow(at, 0.3), y0: top - 0.1, y1: top + 0.1, basin: over });
      }
    });
    // what hangs or stands to fall: the swings (the ground under them), the
    // murder hole's weight and its plate, the portcullis's line; the
    // turning parts and the other slides while they move
    const held = new Set(plan.holds.map((h) => h.mech)), plated = new Set(plan.plates.flatMap((p) => p.targets));
    plan.mechs.forEach((d, i) => {
      const ids = b.mechBlocks[i];
      if (!ids.length) return;
      const bx = boxOf(b, ids), at = mmBox(bx);
      if (d.kind === "swing") zones.push({ kind: "under", mech: i, at: grow(at, 0.3), y0: -Infinity, y1: bx[1] / 1000 - 0.5, live: "hung" });
      else if (d.kind === "slide" && (held.has(i) || plated.has(i))) zones.push({ kind: "under", mech: i, at: held.has(i) ? grow(at, 0.1, 0.6) : grow(at, 0.3), y0: -Infinity, y1: bx[1] / 1000 + Math.min(d.lo, d.hi) / 1000 + 0.3, live: "up" });
      else if (d.kind === "turn" || d.kind === "slide") zones.push({ kind: "gear", mech: i, at: grow(at, 0.5), y0: bx[1] / 1000 - 1.9, y1: bx[4] / 1000, live: "moving" });
    });
    plan.plates.forEach((p, k) => {
      const bx = boxOf(b, b.plateBlocks[k]), weight = p.targets.find((t) => t >= 0 && plan.mechs[t].kind === "slide");
      zones.push({ kind: "under", mech: weight === undefined ? -1 : weight, at: grow(mmBox(bx), 0.2), y0: bx[4] / 1000 - 0.3, y1: bx[4] / 1000 + 0.3, live: "up" });
    });
    // the ropes that hold something up: a `hold` line's part (the
    // portcullis's pawl rope), and each swing's rope run down to its cleat
    // (its own rope parts that are not the swing's, the lowest: a cut there
    // takes the run whole)
    plan.holds.forEach((h, k) => { if (h.mech >= 0) ropes.push({ mech: h.mech, blocks: b.holdBlocks[k], box: boxOf(b, b.holdBlocks[k]) }); });
    plan.mechs.forEach((d, i) => {
      if (d.kind !== "swing") return;
      let best = null;
      plan.parts.forEach((part, pi) => {
        if (matName(part.material) !== "rope" || !part.name.startsWith(`${d.name}-rope`) || d.parts.includes(part.name) || !byPart.has(pi)) return;
        if (!best || part.box[1] < best.box[1]) best = { mech: i, blocks: byPart.get(pi), box: part.box.slice() };
      });
      if (best) ropes.push(best);
    });
    // the levers that drop something on whoever is under it
    plan.uses.forEach((u, k) => { if (u.action === "drop" && u.target >= 0) levers.push({ use: k, mech: u.target, box: boxOf(b, b.useBlocks[k]) }); });
    const targets = new Map();
    for (const r of ropes) if (!targets.has(r.mech)) targets.set(r.mech, boxOf(b, b.mechBlocks[r.mech]));
    for (const l of levers) if (!targets.has(l.mech)) targets.set(l.mech, boxOf(b, b.mechBlocks[l.mech]));
    return { b, zones, ropes, levers, targets, v: null, fireGrid: null, fireOf: null };
  }

  // ---- what changes ----
  function view(H, v) {
    H.v = v;
    const F = v && v.fire;
    if (F && F.blocks !== H.fireOf) {
      H.fireOf = F.blocks;
      const grid = new Map(), list = window.Fire ? window.Fire.burning(F, H.b) : [];
      for (const f of list) {
        const bx = f.box;
        for (let i = Math.floor(bx[0] - 1); i <= Math.floor(bx[3] + 1); i++) for (let j = Math.floor(bx[2] - 1); j <= Math.floor(bx[5] + 1); j++) {
          const key = i * 4096 + j;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(bx);
        }
      }
      H.fireGrid = grid.size ? grid : null;
    }
    return H;
  }
  const moving = (H, i) => !!(H.v && H.v.mech && window.Mech && window.Mech.moving(H.v.mech, i, H.v.now));
  const poseOf = (H, i) => (H.v && H.v.mech && window.Mech ? window.Mech.pose(H.v.mech, i, H.v.now) : H.b.plan.mechs[i].start);
  const blocksThere = (b, ids) => ids.length > 0 && ids.every((id) => b.level[id] < GONE);
  // whether a zone is live now
  function live(H, z) {
    if (!z.live) return true;
    const b = H.b, i = z.mech;
    if (i < 0) return true;
    if (z.live === "hung") return !b.mechLoose[i] && blocksThere(b, b.mechBlocks[i]);
    const d = b.plan.mechs[i];
    if (z.live === "up") return poseOf(H, i) > Math.min(d.lo, d.hi) + 50;
    return moving(H, i);
  }
  // a fire's box within reach of a body at (x, z), its height over y
  function byFire(H, x, y, z) {
    if (!H.fireGrid) return false;
    const list = H.fireGrid.get(Math.floor(x) * 4096 + Math.floor(z));
    if (!list) return false;
    for (const bx of list) if (x > bx[0] - 0.6 && x < bx[3] + 0.6 && z > bx[2] - 0.6 && z < bx[5] + 0.6 && bx[4] > y - 0.05 && bx[1] < y + 1.8) return true;
    return false;
  }
  // the water at feet (x, y, z): Water.body's, or null dry
  function wet(H, x, y, z) {
    const v = H.v, W = v && v.water;
    if (!W || !window.Water) return null;
    const w = window.Water.body(W, [x, y, z], y, v.now, { floats: v.floats !== false }, v.waterK || window.Water.DEFAULTS);
    return w.depth > 0 ? w : null;
  }
  // each hazard at feet (x, y, z), with its cost a metre: f(kind, cost)
  function each(H, x, y, z, f) {
    const v = H.v, k = (v && v.k) || DEFAULTS;
    for (const zn of H.zones) if (inside(zn.at, x, z) && y >= zn.y0 && y <= zn.y1 && live(H, zn)) f(zn.kind, k[zn.kind]);
    const w = wet(H, x, y, z);
    if (w) {
      if (w.depth >= CHEST) f("deep", v.floats !== false && !(v.wind < 0.3) ? k.swim : k.sink);
      else if (w.wade > 0 && w.wade < 1) f("wading", 1 / w.wade - 1);
    }
    if (byFire(H, x, y, z)) f("fire", k.fire);
    if (v && v.fire && window.Fire) {
      const s = window.Fire.smokeAt(v.fire, H.b, [x, y + 1.6, z]);
      if (s > 0) f("smoke", k.smoke * Math.min(1, s / Math.max(1e-3, k.thick)));
    }
  }
  function danger(H, x, y, z) {
    if (!H || !H.v) return 0;
    let d = 0;
    each(H, x, y, z, (kind, c) => { d += c; });
    return d;
  }
  const fn = (H) => (H && H.v && (H.v.k || DEFAULTS).on ? (x, y, z) => danger(H, x, y, z) : null);
  function at(H, p) {
    if (!H || !H.v) return null;
    let best = null;
    each(H, p[0], p[1], p[2], (kind, cost) => { if (!best || cost > best.cost) best = { kind, cost }; });
    return best;
  }

  // ---- saving itself ----
  const create = () => ({ save: null, wait: null, chance: null, next: 0, hold: 0, tries: 0, swung: false, done: [] });
  // the nearest bank out of the water (`level`): a top at most a step over
  // the water and not far under it, clear to stand on, not wet, with the
  // water's surface clear to it (swum to straight)
  function bankOut(H, me, level, c) {
    const b = H.b, Pl = P(), W = H.v.water, step = c.step || 0.3, hull = c.hull || 0.4, height = c.height || 1.8;
    for (let r = 0.5; r <= 12; r += 0.5) {
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
      let best = null;
      for (let q = 0; q < n; q++) {
        const a = (q / n) * 2 * Math.PI, x = me[0] + r * Math.sin(a), z = me[2] + r * Math.cos(a);
        const g = Pl.groundAt(b, x, z, level + step + 0.05);
        if (g === null || g < level - 0.6) continue;
        const w = window.Water.at(W, x, z, H.v.now, H.v.waterK || window.Water.DEFAULTS);
        if (w && w.level > g + 0.05) continue;
        if (Pl.hits(b, [x, g + step, z], height - step, hull)) continue;
        // (its whole hull on the bank, not hung on an edge over the water)
        let wet = false;
        for (const [ox, oz] of [[hull, 0], [-hull, 0], [0, hull], [0, -hull]]) {
          const g2 = Pl.groundAt(b, x + ox, z + oz, g + step + 0.05), w2 = window.Water.at(W, x + ox, z + oz, H.v.now, H.v.waterK || window.Water.DEFAULTS);
          if (g2 === null || Math.abs(g2 - g) > step || (w2 && w2.level > g2 + 0.05)) { wet = true; break; }
        }
        if (wet || danger(H, x, g, z) > 1) continue;
        // (nor swum to across the ice: it would climb onto it)
        const ices = H.zones.filter((zn) => (zn.kind === "ice" || zn.kind === "thinIce") && Math.abs(zn.y0 + 0.1 - level) < 0.5);
        let across = false;
        for (let t = 0; t <= 1 && ices.length; t += 0.1) {
          const sx = me[0] + (x - me[0]) * t, sz = me[2] + (z - me[2]) * t;
          if (ices.some((zn) => inside(grow(zn.at, hull), sx, sz))) { across = true; break; }
        }
        if (across) continue;
        const hit = Pl.segment(b, [me[0], level + 0.15, me[2]], [x, level + 0.15, z]);
        if (hit && Math.hypot(hit.at[0] - x, hit.at[2] - z) > 0.8) continue;
        if (!best || g < best[1]) best = [x, g, z];
      }
      if (best) return best;
    }
    return null;
  }
  // the nearest water deep enough to put a fire out, within `most` m
  function waterNear(H, me, most, douse) {
    const W = H.v.water;
    if (!W) return null;
    for (let r = 0; r <= most; r += 0.5) {
      const n = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / 0.75));
      for (let q = 0; q < n; q++) {
        const a = (q / n) * 2 * Math.PI, x = me[0] + r * Math.sin(a), z = me[2] + r * Math.cos(a);
        const w = window.Water.at(W, x, z, H.v.now, H.v.waterK || window.Water.DEFAULTS);
        if (!w) continue;
        const deep = (x, z) => {
          const w = window.Water.at(W, x, z, H.v.now, H.v.waterK || window.Water.DEFAULTS);
          if (!w) return null;
          const g = P().groundAt(H.b, x, z, w.level);
          const bed = g === null ? w.bottom : g;
          return w.level - bed >= douse ? bed : null;
        };
        // (deep enough under its whole hull, not on the water's edge)
        const bed = deep(x, z);
        if (bed !== null && [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(([ox, oz]) => deep(x + ox, z + oz) !== null)) return [x, bed, z];
      }
    }
    return null;
  }
  // the nearest place by its way (within `most` m) that `ok` takes
  function nearestBy(H, c, most, ok) {
    if (!c.nav || !window.Nav) return null;
    // (its way's cost counts the danger on it, so the cost's bound is wide
    // and the reach is kept by distance)
    const me = c.me, far = (n) => Math.hypot(n.x - me[0], n.z - me[2]) > most;
    const s = window.Nav.spot(c.nav, me, most * 50, c.maxDrop ?? Infinity, (n, g) => (!far(n) && ok(n) ? -g : -Infinity), 8000, fn(H));
    return s ? [s.x, s.y, s.z] : null;
  }
  // out from under a falling, lowering, swinging or turning part: the
  // nearest way out of its box (and a hull), straight
  function outOf(H, me, c) {
    const b = H.b, hull = (c.hull || 0.4) + 0.3;
    for (const zn of H.zones) {
      if (zn.mech === undefined || zn.mech < 0 || !inside(zn.at, me[0], me[2]) || me[1] > zn.y1 + 0.3) continue;
      const i = zn.mech, d = b.plan.mechs[i];
      const row = H.v.mech && window.Mech ? window.Mech.rowOf(H.v.mech, window.Mech.root(b, i)) : null;
      const falling = row && (row.mode === window.Mech.FALL || row.mode === window.Mech.SWING || (d.kind === "slide" && row.rate < 0) || d.kind === "turn");
      if (!falling || !moving(H, i)) continue;
      const a = grow(zn.at, hull - 0.3);
      const ways = [[a[0] - 0.05, me[2]], [a[2] + 0.05, me[2]], [me[0], a[1] - 0.05], [me[0], a[3] + 0.05]];
      let best = null;
      for (const [x, z] of ways) {
        const g = P().groundAt(b, x, z, me[1] + (c.step || 0.3));
        if (g === null || g < me[1] - 1) continue;
        const dd = Math.hypot(x - me[0], z - me[2]);
        if (!best || dd < best.d) best = { d: dd, p: [x, g, z] };
      }
      if (best) return { kind: "under", goal: best.p, straight: true, say: `out from under the ${d.name}` };
    }
    return null;
  }
  // What it does to save itself now, or null: out from under a moving
  // part; out of deep water (putting down what sinks it when it does not
  // float); to water when it burns, else off the fire it stands in, else
  // it lies down and rolls (`roll`, slice 2 of the bodies); out of smoke; off
  // breaking ice.
  function save(H, st, c, k, now) {
    const b = H.b, me = c.me, v = H.v;
    const under = outOf(H, me, c);
    if (under) return under;
    const keep = (kind, f) => {
      if (st.save && st.save.kind === kind && now - st.save.at < SAVE_MS) return st.save.goal ? st.save : null;
      const g = f();
      st.save = { kind, at: now, goal: g ? g.goal : null, straight: g ? !!g.straight : false, say: g ? g.say : null };
      return g ? st.save : null;
    };
    // (creatures 5, design 10.2: its kind's flags, ctx.kind (Creature.mind's;
    // not told: a man's). "none": it does not save itself (the undead and
    // the skeleton feel nothing and cannot drown); "walk": the automaton
    // walks off a fire, never to water, and walks the bottom out of deep
    // water, putting nothing down and shedding nothing; no breath, no smoke)
    const kf = c.kind || null, waterHow = (kf && kf.water) || "save", fireHow = (kf && kf.fire) || "save", breathes = !(kf && kf.breathes === false);
    // deep water
    if (v.water && window.Water && waterHow !== "none") {
      const bed = P().groundAt(b, me[0], me[2], me[1] + 0.05);
      const w = window.Water.body(v.water, me, bed, now, { floats: v.floats !== false, head: 1.62 }, v.waterK || window.Water.DEFAULTS);
      if (w.depth > 0 && (w.afloat || w.depth >= CHEST * 0.9 || w.under)) {
        const s = keep("water", () => {
          const out = bankOut(H, me, w.level, c) || (c.nav ? nearestBy(H, c, 30, (n) => !wet(H, n.x, n.y, n.z) || wet(H, n.x, n.y, n.z).depth < 0.5) : null);
          return out ? { goal: out, straight: waterHow === "walk" ? false : w.afloat, say: waterHow === "walk" ? "walks the bottom out" : "out of the water" } : null;
        });
        if (waterHow === "walk") { if (s) return { kind: "water", goal: s.goal, straight: false, run: false, drop: null, shed: null, say: s.say }; }
        else {
        const drop = !w.afloat && (w.under || w.depth >= CHEST) && c.heavy ? c.heavy.hand : null;
        // (bodies, slice 5: nothing in hand sinks it, its armour does: it
        // takes off a piece, the heaviest first, as TAB's strip does)
        const shed = !drop && !w.afloat && (w.under || w.depth >= CHEST) && Number.isInteger(c.shed) ? c.shed : null;
        if (s || drop || shed !== null) return { kind: "water", goal: s ? s.goal : null, straight: s ? s.straight : false, run: true, drop, shed, say: drop ? "puts down what sinks it" : shed !== null ? "sheds its armour" : s.say };
        }
      }
    }
    // aflame (the readout and bodies, slice 2): to water within
    // `clone.douse_mm`; else, on the burning block, off it first; else it
    // lies down and rolls (`roll`: main's Down asks crouch and a dash, then
    // dashes while down, by the player's rule) until the flames are out
    if (c.aflame && fireHow === "walk") {
      const s = keep("fire", () => {
        if (!byFire(H, me[0], me[1], me[2])) return null;
        const off = nearestBy(H, c, 12, (n) => !byFire(H, n.x, n.y, n.z));
        return off ? { goal: off, say: "walks off the fire, burning" } : null;
      });
      if (s) return { kind: "fire", goal: s.goal, straight: s.straight, run: false, say: s.say };
    }
    if (c.aflame && fireHow === "save") {
      const s = keep("fire", () => {
        const w = waterNear(H, me, k.douseM, k.douse);
        if (w) return { goal: w, straight: true, say: "to the water, burning" };
        if (!byFire(H, me[0], me[1], me[2])) return null;
        const off = nearestBy(H, c, 12, (n) => !byFire(H, n.x, n.y, n.z) && !(v.fire && window.Fire.smokeAt(v.fire, b, [n.x, n.y + 1.6, n.z]) >= k.leaveSmoke));
        return off ? { goal: off, say: "off the fire, burning" } : null;
      });
      if (s) return { kind: "fire", goal: s.goal, straight: s.straight, run: true, say: s.say };
      return { kind: "fire", goal: null, roll: true, say: "lies down and rolls, burning" };
    }
    // smoke at its head
    if (breathes && v.fire && window.Fire && window.Fire.smokeAt(v.fire, b, [me[0], me[1] + 1.6, me[2]]) >= k.leaveSmoke) {
      const s = keep("smoke", () => {
        const out = nearestBy(H, c, 30, (n) => window.Fire.smokeAt(v.fire, b, [n.x, n.y + 1.6, n.z]) < k.leaveSmoke / 2 && !byFire(H, n.x, n.y, n.z));
        return out ? { goal: out, say: "out of the smoke" } : null;
      });
      if (s) return { kind: "smoke", goal: s.goal, run: true, say: s.say };
    }
    // on ice over water (it breaks under it)
    const on = H.zones.find((zn) => zn.kind === "thinIce" && inside(zn.at, me[0], me[2]) && me[1] >= zn.y0 && me[1] <= zn.y1);
    if (on) {
      const s = keep("ice", () => {
        const off = nearestBy(H, c, 10, (n) => !H.zones.some((zn) => (zn.kind === "thinIce" || zn.kind === "ice") && inside(grow(zn.at, 0.4), n.x, n.z) && n.y >= zn.y0 && n.y <= zn.y1));
        return off ? { goal: off, say: "off the ice" } : null;
      });
      if (s) return { kind: "ice", goal: s.goal, say: s.say };
    }
    st.save = null;
    return null;
  }

  // ---- chances ----
  // whether the body with feet `p` stands under mechanism i (its box, the
  // portcullis's line a little wider; below it)
  function under(H, i, p) {
    const bx = H.targets.get(i);
    if (!bx || !p) return false;
    const at = mmBox(bx), d = H.b.plan.mechs[i];
    const a = d.kind === "slide" ? grow(at, 0.1, 0.6) : grow(at, 0.25);
    return inside(a, p[0], p[2]) && p[1] < bx[1] / 1000 - 0.3;
  }
  // whether what i holds is still up: hanging, or raised and still
  function up(H, i) {
    const b = H.b, d = b.plan.mechs[i];
    if (b.mechLoose[i] || !blocksThere(b, b.mechBlocks[i])) return false;
    if (d.kind === "slide") return poseOf(H, i) > Math.min(d.lo, d.hi) + 50 && !moving(H, i);
    return true;
  }
  // the chances open now: [{ kind: "cut" | "use", mech, rope | lever }]
  function open(H, c) {
    const out = [];
    for (const r of H.ropes) if (c.edge && blocksThere(H.b, r.blocks) && up(H, r.mech) && under(H, r.mech, c.you)) out.push({ kind: "cut", mech: r.mech, rope: r });
    for (const l of H.levers) if (c.offer && up(H, l.mech) && under(H, l.mech, c.you)) out.push({ kind: "use", mech: l.mech, lever: l });
    return out;
  }
  // where it stands to take chance `ch`: by its way, within k.chanceM
  function placeFor(H, ch, c, k) {
    if (!c.nav || !window.Nav) return null;
    const most = k.chanceM;
    if (ch.kind === "cut") {
      const bx = ch.rope.box.map((x) => x / 1000);
      const s = window.Nav.spot(c.nav, c.me, most, c.maxDrop ?? Infinity, (n, g) => {
        const dx = Math.max(bx[0] - n.x, 0, n.x - bx[3]), dz = Math.max(bx[2] - n.z, 0, n.z - bx[5]), d = Math.hypot(dx, dz);
        if (d < 0.4 || d > 1.0) return -Infinity;
        const lo = Math.max(bx[1], n.y + 1.0), hi = Math.min(bx[4], n.y + 1.6);
        if (hi - lo < 0.15 || under(H, ch.mech, [n.x, n.y, n.z])) return -Infinity;
        return -g - 2 * Math.abs(d - 0.7);
      }, 8000, fn(H));
      if (!s) return null;
      const lo = Math.max(bx[1], s.y + 1.0), hi = Math.min(bx[4], s.y + 1.6);
      return { x: s.x, y: s.y, z: s.z, cost: s.cost, aim: [(bx[0] + bx[3]) / 2, (bx[2] + bx[5]) / 2], height: Math.min(1.5, Math.max(1.05, (lo + hi) / 2 - s.y + 0.1)) };
    }
    const bx = ch.lever.box.map((x) => x / 1000), reach = (H.v.mech && H.v.mech.knobs && H.v.mech.knobs.reach) || 1.6;
    const s = window.Nav.spot(c.nav, c.me, most, c.maxDrop ?? Infinity, (n, g) => {
      const dx = Math.max(bx[0] - n.x, 0, n.x - bx[3]), dy = Math.max(bx[1] - (n.y + 1.2), 0, n.y + 1.2 - bx[4]), dz = Math.max(bx[2] - n.z, 0, n.z - bx[5]);
      if (Math.hypot(dx, dy, dz) > reach * 0.7 || under(H, ch.mech, [n.x, n.y, n.z])) return -Infinity;
      return -g;
    }, 8000, fn(H));
    return s ? { x: s.x, y: s.y, z: s.z, cost: s.cost, aim: [(bx[0] + bx[3]) / 2, (bx[2] + bx[5]) / 2] } : null;
  }
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  // A chance in front of it: begun when one is open, cheap (its place
  // within k.chanceM of way) and you are out of its reach; kept while it
  // stays open and you stay off; given up past its time. → { goal, goalY,
  // face, attack, use, say } or null.
  function chance(H, st, c, k, now) {
    const done = (why) => { st.chance = null; st.next = now + k.chanceMs; st.done.push({ why, at: now }); return null; };
    // (on its floor: the one under the chandelier is near by the map only)
    const youNear = Math.hypot(c.you[0] - c.me[0], c.you[2] - c.me[2]) <= (c.reach || 1) + 1 && Math.abs(c.you[1] - c.me[1]) < 1.5;
    if (st.chance) {
      const ch = st.chance;
      const still = open(H, c).find((o) => o.kind === ch.kind && o.mech === ch.mech);
      if (!still) return done(ch.kind === "cut" && !blocksThere(H.b, ch.rope.blocks) ? "cut" : ch.used ? "used" : "closed");
      if (youNear) return done("you came");
      if (now - ch.since > ch.most) return done("too long");
    } else {
      if (!k.chance || now < st.next || youNear || c.youDown || !c.fighting || c.mode === "flee" || c.mode === "helpless") return null;
      const list = open(H, c);
      if (!list.length) return null;
      let best = null;
      for (const o of list) {
        const at = placeFor(H, o, c, k);
        if (at && (!best || at.cost < best.at.cost)) best = { ...o, at };
      }
      if (!best) { st.next = now + SPOT_MS; return null; }
      st.chance = { ...best, since: now, most: 4000 + (best.at.cost / 1.6) * 1000, tries: 0, hold: 0, swung: false, used: false };
    }
    const ch = st.chance, s = ch.at, me = c.me;
    const there = Math.hypot(s.x - me[0], s.z - me[2]) < 0.3 && Math.abs(s.y - me[1]) < 0.4;
    const face = Math.atan2(me[0] - s.aim[0], me[2] - s.aim[1]);
    const out = { goal: [s.x, s.z], goalY: s.y, face: Math.hypot(s.x - me[0], s.z - me[2]) < 1.5 ? face : undefined, attack: null, use: null, say: ch.kind === "cut" ? "the rope over you" : "the lever over your head" };
    if (!there) { ch.hold = 0; return out; }
    if (ch.kind === "cut") {
      if (c.swinging) { ch.swung = true; return out; }
      if (ch.swung) { ch.swung = false; ch.tries++; if (ch.tries >= TRIES) return done("missed"); }
      if (Math.abs(wrap(face - (c.yaw ?? face))) < 0.2) out.attack = { kind: "heavy", height: s.height, holdMs: 0, hand: c.edge.hand, target: "rope" };
      return out;
    }
    const offer = c.offer ? c.offer(me) : null;
    if (offer && offer.use === ch.lever.use) {
      ch.hold += c.dt || 0;
      if (ch.hold >= HOLD_S && !ch.used) { ch.used = true; out.use = ch.lever.use; }
    } else ch.hold = 0;
    return out;
  }

  // ---- the layer ----
  function decide(st, H, decision, c, k = DEFAULTS, now = 0) {
    const none = { decision, use: null, drop: null, say: null, kind: null };
    if (!k.on || !H || !H.v || !decision) return none;
    const me = c.me;
    // saving itself first
    const s = save(H, st, c, k, now);
    if (s) {
      st.chance = null;
      st.wait = null;
      const g = s.goal;
      const d = { ...decision, attack: null, dash: false, dashIn: false, run: !!s.run, pace: undefined, mode: decision.mode, roll: !!s.roll };
      if (g) { d.goal = [g[0], g[2]]; d.goalY = g[1]; d.straight = !!s.straight; d.face = Math.atan2(me[0] - g[0], me[2] - g[2]); }
      return { decision: d, use: null, drop: s.drop || null, shed: s.shed ?? null, say: s.say, kind: s.kind };
    }
    let d = decision, say = null, kind = null, use = null;
    // on ice it keeps its feet: no run, no dash
    if (H.zones.some((zn) => (zn.kind === "ice" || zn.kind === "thinIce") && inside(zn.at, me[0], me[2]) && me[1] >= zn.y0 && me[1] <= zn.y1)) d = { ...d, run: false, dash: false, dashIn: false };
    // a chance in front of it
    const ch = c.you ? chance(H, st, c, k, now) : null;
    if (ch) {
      d = { ...d, goal: ch.goal, goalY: ch.goalY, attack: ch.attack, run: false, dash: false, dashIn: false, take: null };
      if (ch.face !== undefined) d.face = ch.face;
      return { decision: d, use: ch.use, drop: null, say: ch.say, kind: "chance" };
    }
    // a goal in danger: it waits by it, out of it
    if (d.goal && c.nav && window.Nav) {
      const gy = Number.isFinite(d.goalY) ? d.goalY : c.goalY;
      const dg = Number.isFinite(gy) ? danger(H, d.goal[0], gy, d.goal[1]) : 0;
      if (dg > k.refuse) {
        const w = st.wait;
        if (!w || now - w.at >= WAIT_MS || Math.hypot(w.goal[0] - d.goal[0], w.goal[1] - d.goal[1]) > 1) {
          const tx = d.goal[0], tz = d.goal[1];
          const sp = window.Nav.spot(c.nav, me, 14, c.maxDrop ?? Infinity, (n, g) => (danger(H, n.x, n.y, n.z) <= k.refuse / 2 ? -Math.hypot(n.x - tx, n.z - tz) - 0.1 * g : -Infinity), 8000, fn(H));
          st.wait = { at: now, goal: d.goal.slice(), spot: sp };
        }
        if (st.wait.spot) {
          const sp = st.wait.spot;
          d = { ...d, goal: [sp.x, sp.z], goalY: sp.y };
          say = "waits out of the danger";
          kind = "wait";
        }
      } else st.wait = null;
    }
    return { decision: d, use, drop: null, say, kind };
  }

  return { DEFAULTS, knobs, make, view, danger, fn, at, create, decide, save, chance, open, under, bankOut, waterNear };
})();
