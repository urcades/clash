// Hazards, slice 5: the clone in the living place. What the place's
// hazards cost its way (Nav's `danger`), how it saves itself from them, and
// the chances it takes with them against the player. The owner's "B": it
// keeps out of danger and takes what is in front of it. One rule for both
// bodies: it acts only through what the player has (its walk, its swing,
// E at a thing, putting down what it holds); this module only chooses.
// Pure; the page and the duel simulator use it alike. (Rust core, slice
// 5q: deciding is the core's, crates/core/src/hazard.rs; the map and the
// danger on a way stay here, and the page answers what moves.)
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

  // ---- saving itself, chances, the layer: the core's (slice 5q) ----
  const create = () => ({ save: null, wait: null, chance: null, next: 0, hold: 0, tries: 0, swung: false, done: [] });
  const C = () => window.Core;
  // the core's copy of H's fixed map, made the first time it is asked for
  function coreMap(H) {
    if (H.core === undefined) {
      const plan = H.b.plan;
      H.core = C().hazardMake({
        zones: H.zones.map((z) => ({ kind: z.kind, at: z.at, y0: z.y0, y1: z.y1, mech: z.mech, live: z.live })),
        ropes: H.ropes, levers: H.levers, targets: [...H.targets],
        mechs: plan.mechs.map((d) => ({ kind: d.kind, lo: d.lo, hi: d.hi, start: d.start, name: d.name })),
        mechBlocks: H.b.mechBlocks,
      }, H);
    }
    return H.core;
  }
  // the page's answers to the core's questions about what moves (see
  // ffi.rs's PageWorld): each op's number answer, its other fields kept
  // in `f` for op 2
  function world(H, c) {
    const v = H.v, b = H.b, f = new Float64Array(9), WK = v.waterK || (window.Water && window.Water.DEFAULTS);
    return (op, x, y, z, d, e) => {
      switch (op) {
        case 1: {
          const w = window.Water.body(v.water, [x, y, z], Number.isNaN(d) ? null : d, v.now, { floats: v.floats !== false, head: 1.62 }, WK);
          if (!(w.depth > 0)) return w.depth;
          f[0] = w.wade; f[1] = w.afloat ? 1 : 0; f[2] = w.level; f[3] = w.under ? 1 : 0;
          return w.depth;
        }
        case 2: return f[x];
        case 3: { const w = window.Water.at(v.water, x, y, v.now, WK); if (!w) return NaN; f[4] = w.bottom; return w.level; }
        case 4: return byFire(H, x, y, z) ? 1 : 0;
        case 5: return window.Fire.smokeAt(v.fire, b, [x, y, z]);
        case 6: return moving(H, x) ? 1 : 0;
        case 7: return poseOf(H, x);
        case 8: {
          const M = window.Mech, row = M.rowOf(v.mech, M.root(b, x));
          if (!row) return -1;
          f[5] = row.rate;
          return row.mode === M.FALL || row.mode === M.SWING ? 1 : 0;
        }
        case 9: return b.mechLoose[x] ? 1 : 0;
        case 10: return b.level[x];
        case 11: { const hit = P().segment(b, [x, y, z], [d, y, e]); if (!hit) return NaN; f[6] = hit.at[2]; f[7] = hit.at[1]; return hit.at[0]; }
        case 12: { const o = c && c.offer ? c.offer([x, y, z]) : null; if (!o) return 0; f[8] = o.use; return 1; }
      }
      return 0;
    };
  }
  // what the core reads of H.v
  const viewOf = (H) => {
    const v = H.v;
    return { floats: v.floats, wind: v.wind, k: v.k || DEFAULTS, water: !!(v.water && window.Water), fire: !!(v.fire && window.Fire), mech: !!(v.mech && window.Mech), mechReach: (v.mech && v.mech.knobs && v.mech.knobs.reach) || 1.6 };
  };
  // the nearest bank out of the water (`level`): a top at most a step over
  // the water and not far under it, clear to stand on, not wet, with the
  // water's surface clear to it (swum to straight)
  function bankOut(H, me, level, c) {
    return C().hazardBankOut([coreMap(H), C().place(H.b), me, level, { step: c.step, hull: c.hull, height: c.height }, viewOf(H)], world(H, null));
  }
  // what the core reads of ctx (its nav by handle; `offer` asked through world)
  const CTX = ["me", "yaw", "you", "youDown", "reach", "hull", "step", "height", "aflame", "heavy", "shed", "edge", "swinging", "fighting", "mode", "dt", "kind", "maxDrop", "goalY"];
  // hazard_decide's arguments, the decision at 2, and the page's world
  // (null: off; slice 5r: also crossed with the clone's other layers)
  function args(st, H, decision, c, k = DEFAULTS, now = 0) {
    if (!k.on || !H || !H.v) return null;
    const cx = { nav: !!c.nav, offer: !!c.offer };
    for (const key of CTX) if (c[key] !== undefined) cx[key] = c[key];
    const navH = c.nav && c.nav.done ? c.nav.h : null;
    return { args: [st, coreMap(H), decision, cx, k, now, C().place(H.b), navH, viewOf(H)], world: world(H, c) };
  }
  function took(st, decision, r) {
    if (!r) return { decision, use: null, drop: null, say: null, kind: null };
    Object.assign(st, r[0]);
    return r[1];
  }
  function decide(st, H, decision, c, k = DEFAULTS, now = 0) {
    const a = decision ? args(st, H, decision, c, k, now) : null;
    return took(st, decision, a && C().hazardDecide(a.args, a.world));
  }

  return { DEFAULTS, knobs, make, view, danger, fn, at, create, decide, args, took, bankOut };
})();
