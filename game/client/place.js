// The place (the arena, project 10, slice 1): the plan as data, built into
// blocks, and what bodies, weapons, arrows, blood and pieces ask of it.
//
// The plan is a text (game/models/place.txt: its header says the lines);
// the server reads the same file and sends it to the page in the `place`
// frame, so both build the same blocks by the same integer rules
// (game/src/place.rs). Both pin the same digest of what they build.
// Until the frame comes the page stands in FLAT, the old 24 m room as a
// plan (the duel simulator's room: see tools/duel-sim.mjs).
//
// A block is a box (mm, integers) of one material: the place's voxel. The
// field's earth is a column per 250 mm cell (`ground`); the rest is the
// plan's parts, each a box (or a stair's steps) tiled with blocks. Blocks
// are numbered ground first (row by row along z, then x), then the parts
// in the plan's order: the number a change to a block is stored under
// (slices 4-5: the server's `place_changes`, made so here by `apply`).
//
//   Place.parse(text) → plan (throws on a bad line)
//   Place.build(plan) → built: { plan, blocks (Int32Array, 7 a block: x0
//     y0 z0 x1 y1 z1 material), count, digest, ... } and the queries below
//   Place.use(built) / Place.current(): the place the page plays in (FLAT
//     until told); Place.listen(f): f(built) whenever it changes (Rack and
//     Stand lay themselves out by its anchors)
//   Place.FLAT_TEXT, Place.flat(): the old room
//
// Queries on a built place (metres in and out, world: y up):
//   hits(b, p, h, r): whether a body's hull (feet at p, h tall, r each
//     side) overlaps a block (touching is not overlapping)
//   groundAt(b, x, z, y, reach): the highest top under (x, z) at or below
//     y + reach; null over nothing
//   topAt(b, x, z, y, below, above): the block whose top is highest
//     within [y − below, y + above] under (x, z), { block, top }, or null;
//     faceAt(b, k, side, plane, a, c, tol): the block with a face there
//     (bodies, slice 3: blood kept by face)
//   segment(b, a, c): where the stretch a → c first enters a block, { t
//     (0..1), at, normal (out of the block), block, material } or null
//   ray(b, a, dir, len): segment's answer along a long ray, a metre at a
//     time (t in metres)
//   outPoint(b, p): how far p is into the place, as Live's walls were (m:
//     + in, − clear), with the surface's normal pointing into it (out of
//     the room) and "floor" or "wall"
//   pen(b, p): the shallowest way out of the block p is deepest in, {
//     depth, normal (out of the block) } or null
//   anchor(b, name): { pos [x, y (the ground there), z], yaw (radians) }
//   material(b, block) → the material row; classOf(b, block); matterOf(b,
//     block) → its `matter` row (slice 4: { edge, blow, point, wearPm,
//     most, bite (m/s) }) or null
//
// (Slices 4-5) apply(b, changes, partial): the server's changes made so (a block
// gone is passed over by every query; a fallen one lies lower, in its own
// column); redraw(b, changed) → { keys, box }: the chunks to draw again
// and the box the clone's map must build again; mesh(b, { keys, skip,
// only }) draws only those.
window.Place = (() => {
  const Q = 25; // mm: ground heights are rounded down to this
  const GONE = 4; // (slices 4-5) a block's level when it is no longer there
  const COL = 1000; // mm: the index's columns
  const DIRS = { px: [0, 1], nx: [0, -1], pz: [2, 1], nz: [2, -1] };
  const CLASSES = ["earth", "stone", "timber"];
  // (dotted see-through, Ed 2026-12-24) the materials light comes through
  // and how much of it each hides (0..1), by name: drawn near by as dots with
  // what is behind between them (render.js), so what is behind is drawn
  // (under 0: that much, all of it one pattern, no seams between its blocks)
  const THIN = [[/^(leaf|leaf-pale)$/, 0.55], [/^ivy$/, 0.65], [/^weed$/, 0.6], [/^(limb-)?wax$/, 0.7], [/^water$/, -0.75]];
  const thinOf = (name) => (THIN.find(([re]) => re.test(name)) || [0, 1])[1];
  const PATTERNS = ["grass", "earth", "flag", "cobble", "ashlar", "rock", "grain", "ice", "iron", "rope", "cloth", "coal", "water",
    // (the root city, slice 1) the diorama's masonry, drawn across the world
    // rather than per block: megalith courses, brick, roof tiles, and bands
    // of stone and brick
    "megalith", "brick", "tile", "bands",
    // (the hub at night) plain by day, lit from within by the hour
    "glow"];
  // (hazards, slice 4) the mechanisms' kinds and what E does at things
  const MECH_KINDS = ["turn", "slide", "hinge", "swing"];
  const USE_ACTIONS = ["sluice", "lift", "drop", "wind", "door", "push", "bell", "terminal", "ammo"];

  const floorDiv = (a, b) => Math.floor(a / b);
  // the plan's hash (u32): the same in place.rs
  function hash(i, j, seed) {
    let h = seed | 0;
    h ^= Math.imul(i, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h ^= Math.imul(j, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
    h ^= h >>> 16;
    return h >>> 0;
  }
  // value noise of ±amp on a `lattice` grid from (x0, z0), at (x, z): mm
  function noise(x, z, x0, z0, lattice, amp, seed) {
    const L = lattice, gx = floorDiv(x - x0, L), gz = floorDiv(z - z0, L);
    const rx = x - x0 - gx * L, rz = z - z0 - gz * L, span = 2 * amp + 1;
    const v = (i, j) => (hash(i, j, seed) % span) - amp;
    const num = v(gx, gz) * (L - rx) * (L - rz) + v(gx + 1, gz) * rx * (L - rz) + v(gx, gz + 1) * (L - rx) * rz + v(gx + 1, gz + 1) * rx * rz;
    return floorDiv(num, L * L);
  }
  // [lo, hi) cut into blocks of `size` from lo; shifted courses start
  // with half a block. The hot loop in buildSteps uses the same first span.
  const firstSpan = (size, shift) => shift ? Math.max(1, floorDiv(size, 2)) : size;
  function tile(lo, hi, size, shift) {
    const out = [];
    let p = lo, next = lo + firstSpan(size, shift);
    while (p < hi) {
      const q = Math.min(next, hi);
      if (q > p) out.push([p, q]);
      p = q;
      next = p + size;
    }
    return out;
  }

  // ---- the plan ----
  // (load in the background) parse and build are generators that yield
  // now and then (every few thousand lines, ground rows, parts), so the
  // page can spread a big place over its frames (`later`); parse(text)
  // and build(plan) run them through at once, as before.
  function done(g) {
    for (;;) { const r = g.next(); if (r.done) return r.value; }
  }
  const parse = (text) => done(parseSteps(text));
  const build = (plan) => done(buildSteps(plan));
  function* parseSteps(text) {
    const plan = { version: null, field: null, materials: [], ground: null, flats: [], dips: [], parts: [], anchors: new Map(), matter: [], basins: [], flows: [], grates: [], climbs: [], catches: [], burn: [], rooms: [], lit: [], soft: [], dry: [], mechs: [], uses: [], holds: [], plates: [] };
    const byName = new Map();
    const fail = (n, why) => { throw new Error(`place line ${n + 1}: ${why}`); };
    const material = (name, n) => byName.get(name) ?? fail(n, `no material ${name}`);
    const box = (name, mat, values, n) => {
      const [x0, y0, z0, x1, y1, z1, bx, by, bz, bond, cut] = values;
      if (!(x1 > x0 && y1 > y0 && z1 > z0 && bx > 0 && by > 0 && bz > 0)) fail(n, "an empty box or block");
      // (cut 2, hazards slice 1: a ceiling over a cellar, its underside drawn)
      plan.parts.push({ kind: "box", name, material: material(mat, n), box: [x0, y0, z0, x1, y1, z1], block: [bx, by, bz], bond, cut: !!cut, ceiling: cut === 2 });
    };
    // Almost every line of the Tower is a generated box. Read its eleven
    // integers into one reusable buffer instead of splitting each line into
    // words. Let the usual tokenizer handle comments, other spacing, other
    // number formats and bad lines. Both paths validate the same box.
    const fields = Array(11).fill(0);
    const generatedBox = (raw, n) => {
      const a = raw.indexOf(" ", 4), b = raw.indexOf(" ", a + 1);
      if (a <= 4 || b <= a + 1) return false;
      const name = raw.slice(4, a), mat = raw.slice(a + 1, b);
      if (/[#\s]/.test(name) || /[#\s]/.test(mat)) return false;
      let i = b + 1;
      for (let k = 0; k < fields.length; k++) {
        const negative = raw.charCodeAt(i) === 45;
        if (negative) i++;
        const start = i;
        let x = 0;
        while (i < raw.length) {
          const digit = raw.charCodeAt(i) - 48;
          if (digit < 0 || digit > 9) break;
          if (i - start === 9) return false; // larger numbers go through Number
          x = x * 10 + digit;
          i++;
        }
        if (i === start || (negative && x === 0)) return false;
        if (k === fields.length - 1 ? i !== raw.length : raw.charCodeAt(i) !== 32) return false;
        fields[k] = negative ? -x : x;
        i++;
      }
      box(name, mat, fields, n);
      return true;
    };
    const each = (raw, n) => {
      if (raw.startsWith("box ") && generatedBox(raw, n)) return;
      const line = raw.replace(/#.*/, "").trim();
      if (!line) return;
      const w = line.split(/\s+/), bad = (why) => fail(n, why);
      const ints = (from, k) => {
        const out = w.slice(from, from + k).map(Number);
        if (out.length !== k || !out.every(Number.isInteger)) bad(`${w[0]} wants ${k} integers from word ${from + 1}`);
        return out;
      };
      const mat = (name) => material(name, n);
      switch (w[0]) {
        case "plan": plan.version = ints(1, 1)[0]; break;
        case "field": plan.field = ints(1, 6); break;
        case "material": {
          if (w.length !== 9) bad("material <name> <class> <pattern> <r> <g> <b> <vary> <density>");
          const cls = CLASSES.indexOf(w[2]), pat = PATTERNS.indexOf(w[3]);
          if (cls < 0) bad(`class ${w[2]}`);
          if (pat < 0) bad(`pattern ${w[3]}`);
          const [r, g, b, vary, density] = ints(4, 5);
          byName.set(w[1], plan.materials.length);
          plan.materials.push({ name: w[1], cls: w[2], pattern: w[3], patternIndex: pat, rgb: [r, g, b], vary, density });
          break;
        }
        case "ground": {
          if (w.length !== 10) bad("ground <cell> <bottom> <lattice> <amp> <seed> <material> <material2> <patch> <share2>");
          const [cell, bottom, lattice, amp, seed] = ints(1, 5);
          const [patch, share2] = ints(8, 2);
          plan.ground = { cell, bottom, lattice, amp, seed, material: mat(w[6]), material2: mat(w[7]), patch, share2 };
          break;
        }
        case "flat": plan.flats.push(ints(1, 6)); break;
        case "dip": plan.dips.push(ints(1, 6)); break;
        case "box": {
          if (w.length !== 14) bad("box <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <bx> <by> <bz> <bond> <cut>");
          box(w[1], w[2], ints(3, 11), n);
          break;
        }
        case "grid": {
          // (hazards, slice 1) separate blocks every px, pz: stakes, bars
          if (w.length !== 14) bad("grid <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <px> <pz> <bx> <by> <bz>");
          const [x0, y0, z0, x1, y1, z1, px, pz, bx, by, bz] = ints(3, 11);
          if (!(x1 > x0 && y1 > y0 && z1 > z0 && px > 0 && pz > 0 && bx > 0 && by > 0 && bz > 0)) bad("an empty grid, pitch or block");
          plan.parts.push({ kind: "grid", name: w[1], material: mat(w[2]), box: [x0, y0, z0, x1, y1, z1], pitch: [px, pz], block: [bx, by, bz], bond: 0, cut: false });
          break;
        }
        case "basin": {
          if (w.length !== 9) bad("basin <name> <x0> <z0> <x1> <z1> <bottom> <level> <brim>");
          const [x0, z0, x1, z1, bottom, level, brim] = ints(2, 7);
          if (!(x1 > x0 && z1 > z0 && bottom <= level && level <= brim)) bad("a basin's footprint, and its bottom <= level <= brim");
          plan.basins.push({ name: w[1], at: [x0, z0, x1, z1], bottom, level, brim, shut: level });
          break;
        }
        case "fill": {
          // (hazards, slice 2) the level a basin goes to with the sluice shut
          if (w.length !== 3) bad("fill <basin> <level>");
          const [level] = ints(2, 1), basin = plan.basins.find((x) => x.name === w[1]);
          if (!basin) bad(`no basin ${w[1]}`);
          if (!(basin.bottom <= level && level <= basin.brim)) bad("a fill's level between its basin's bottom and brim");
          basin.shut = level;
          break;
        }
        case "grate": {
          // (weather, slice 1) a drainage grate in the floor: not a block
          // (the digest does not see it); the grid's liquid that reaches it
          // is gone; drawn as iron bars (mesh)
          if (w.length !== 6) bad("grate <name> <x0> <z0> <x1> <z1>");
          const [x0, z0, x1, z1] = ints(2, 4);
          if (!(x1 > x0 && z1 > z0)) bad("a grate's footprint");
          plan.grates.push({ name: w[1], at: [x0, z0, x1, z1] });
          break;
        }
        case "climb": {
          // (the yard's ladders) a volume a body climbs (Move's climbing;
          // climbAt): not a block (the digest does not see it)
          if (w.length !== 8) bad("climb <name> <x0> <y0> <z0> <x1> <y1> <z1>");
          const v = ints(2, 6);
          if (!(v[3] > v[0] && v[4] > v[1] && v[5] > v[2])) bad("a climb's box");
          plan.climbs.push({ name: w[1], at: v });
          break;
        }
        case "catch": {
          // (weather fix-ups, fix 9) where the rain falling in a footprint
          // runs to (a stepped floor's lowest point): not a block (the
          // digest does not see it); the grid's hollows in it give their
          // rain there, as one pool (grid.js's hollowsOf, rain.pool_l)
          if (w.length !== 8) bad("catch <name> <x0> <z0> <x1> <z1> <x> <z>");
          const [x0, z0, x1, z1, x, z] = ints(2, 6);
          if (!(x1 > x0 && z1 > z0 && x >= x0 && x < x1 && z >= z0 && z < z1)) bad("a catch's footprint, its point inside it");
          plan.catches.push({ name: w[1], at: [x0, z0, x1, z1], to: [x, z] });
          break;
        }
        case "flow": {
          if (w.length !== 9) bad("flow <name> <x0> <z0> <x1> <z1> <dx> <dz> <speed_mm_s>");
          const [x0, z0, x1, z1, dx, dz, speed] = ints(2, 7);
          if (!(x1 > x0 && z1 > z0 && speed >= 0)) bad("a flow's footprint, and its speed 0 or more");
          plan.flows.push({ name: w[1], at: [x0, z0, x1, z1], dir: [dx, dz], speed });
          break;
        }
        case "stair": {
          if (w.length !== 16) bad("stair <name> <material> <x0> <y0> <z0> <x1> <z1> <dir> <steps> <rise> <thick> <bx> <by> <bz> <cut>");
          const [x0, y0, z0, x1, z1] = ints(3, 5);
          if (!DIRS[w[8]]) bad(`direction ${w[8]}`);
          const [steps, rise, thick, bx, by, bz, cut] = ints(9, 7);
          const [axis] = DIRS[w[8]], span = axis === 0 ? x1 - x0 : z1 - z0;
          if (!(steps > 0 && span % steps === 0 && rise > 0 && x1 > x0 && z1 > z0)) bad("the steps must divide the footprint");
          plan.parts.push({ kind: "stair", name: w[1], material: mat(w[2]), box: [x0, y0, z0, x1, y0 + steps * rise, z1], dir: w[8], steps, rise, thick, block: [bx, by, bz], cut: !!cut });
          break;
        }
        case "anchor": plan.anchors.set(w[1], ints(2, 4)); break;
        case "matter": {
          if (w.length !== 8) bad("matter <material> <edge> <blow> <point> <wear_pm> <most> <bite_mm_s>");
          const m = mat(w[1]), [edge, blow, point, wearPm, most, biteMmS] = ints(2, 6);
          if (![edge, blow, point, wearPm, most, biteMmS].every((v) => v >= 0) || most > GONE) bad("a matter row's numbers are 0 or more, its most at most 4");
          plan.matter[m] = { edge, blow, point, wearPm, most, bite: biteMmS / 1000 };
          break;
        }
        // (hazards, slice 3) fire: how a material burns, the rooms that
        // hold smoke (each rising into another, found when all are read),
        // the parts burning from the start; the server's (game/src/fire.rs)
        case "burn": {
          if (w.length !== 7) bad("burn <material> <catch> <heat> <burn_ms> <leaves> <smoke>");
          const m = mat(w[1]), [ctch, heat, burnMs, leaves, smoke] = ints(2, 5);
          if (![ctch, heat, burnMs, leaves, smoke].every((v) => v >= 0) || ctch === 0 || leaves >= GONE) bad("a burn row's numbers are 0 or more, its catch more than 0, its leaves under 4");
          plan.burn[m] = { catch: ctch, heat, burnMs, leaves, smoke };
          break;
        }
        case "room": {
          if (w.length !== 10) bad("room <name> <x0> <y0> <z0> <x1> <y1> <z1> <vent_pm> <up>");
          const [x0, y0, z0, x1, y1, z1, vent] = ints(2, 7);
          if (!(x1 > x0 && y1 > y0 && z1 > z0 && vent >= 0 && vent <= 1000)) bad("a room's box, and its vent 0..1000");
          plan.rooms.push({ name: w[1], box: [x0, y0, z0, x1, y1, z1], vent, upName: w[9], up: null });
          break;
        }
        case "lit": {
          if (w.length !== 2) bad("lit <part>");
          plan.lit.push(w[1]);
          break;
        }
        // (the yard's weeds) a material drawn but not in the way: its
        // blocks are left out of the column index (bodies and shots pass)
        case "soft": {
          if (w.length !== 2) bad("soft <material>");
          plan.soft.push(mat(w[1]));
          break;
        }
        // (hazards, slice 4) the mechanisms (the server's: game/src/mech.rs);
        // names (drivers, targets) found when all are read
        case "mech": {
          if (w.length !== 13) bad("mech <name> <kind> <parts> <px> <py> <pz> <axis> <lo> <hi> <start> <driver> <ratio_pm>");
          if (!MECH_KINDS.includes(w[2])) bad(`kind ${w[2]}`);
          const axis = ["x", "y", "z"].indexOf(w[7]);
          if (axis < 0) bad(`axis ${w[7]}`);
          const pivot = ints(4, 3), [lo, hi, start] = ints(8, 3), [ratio] = ints(12, 1);
          if (lo > hi && w[2] !== "hinge") bad("a mech's lo at most its hi");
          plan.mechs.push({ name: w[1], kind: w[2], parts: w[3].split(","), pivot, axis, lo, hi, start, driverName: w[11], driver: null, ratio });
          break;
        }
        case "use": {
          if (w.length !== 4) bad("use <thing> <action> <target>");
          if (!USE_ACTIONS.includes(w[2])) bad(`action ${w[2]}`);
          plan.uses.push({ thing: w[1], action: w[2], targetName: w[3], target: -1 });
          break;
        }
        case "hold": {
          if (w.length !== 3) bad("hold <mechanism> <part>");
          plan.holds.push({ mechName: w[1], mech: -1, part: w[2] });
          break;
        }
        case "plate": {
          if (w.length !== 3) bad("plate <part> <targets>");
          plan.plates.push({ part: w[1], targetNames: w[2].split(","), targets: [] });
          break;
        }
        case "wear": {
          // (the yard, worn) the paint of age over its stone: streaks, pits,
          // worn edges, moss, each 0..100 (drawn only: render.js's PLACE_FS)
          const [streak, pit, edge, moss] = ints(1, 4);
          // (the worn wheel, 2026-12-23) a fifth, 1: the weather is the whole
          // place's, run on across its stones (render.js's wornWorld)
          plan.wear = { streak, pit, edge, moss };
          if (w[5] === "1") plan.wear.world = true;
          // (the town, worn, 2026-12-23) or 2: the same weather, over each
          // stone's own pattern (a city's brick, bands, megaliths)
          if (w[5] === "2") { plan.wear.world = true; plan.wear.town = true; }
          break;
        }
        case "dry": {
          // (the town, worn) indoors: no rain, no moss there (drawn only)
          if (w.length !== 7) bad("dry <x0> <y0> <z0> <x1> <y1> <z1>");
          const v = ints(1, 6);
          plan.dry.push([v.slice(0, 3), v.slice(3, 6)]);
          break;
        }
        default: bad(`unknown line ${w[0]}`);
      }
    };
    const lines = String(text).split("\n");
    for (let n = 0; n < lines.length; n++) { each(lines[n], n); if (n % 1000 === 999) yield; }
    if (plan.version === null || !plan.field || !plan.ground || !plan.materials.length) throw new Error("place: a plan needs plan, field, material and ground lines");
    for (const r of plan.rooms) {
      if (r.upName === "-") continue;
      r.up = plan.rooms.findIndex((o) => o.name === r.upName);
      if (r.up < 0) throw new Error(`place: room ${r.name}: no room ${r.upName}`);
    }
    const mechIndex = (name) => {
      const i = plan.mechs.findIndex((m) => m.name === name);
      if (i < 0) throw new Error(`place: no mechanism ${name}`);
      return i;
    };
    for (const m of plan.mechs) m.driver = m.driverName === "-" ? "own" : m.driverName === "water" ? "water" : mechIndex(m.driverName);
    for (const u of plan.uses) u.target = mechIndex(u.targetName);
    for (const h of plan.holds) h.mech = mechIndex(h.mechName);
    for (const p of plan.plates) p.targets = p.targetNames.map(mechIndex);
    return plan;
  }

  // A part's boxes: a box itself, a stair's steps (each [x0 y0 z0 x1 y1 z1]).
  function boxesOf(part) {
    if (part.kind === "box") return [part.box];
    if (part.kind === "grid") {
      const [x0, y0, z0, x1, y1, z1] = part.box, [px, pz] = part.pitch, [bx, , bz] = part.block, out = [];
      for (let za = z0; za < z1; za += pz) for (let xa = x0; xa < x1; xa += px) out.push([xa, y0, za, Math.min(xa + bx, x1), y1, Math.min(za + bz, z1)]);
      return out;
    }
    const [x0, y0, z0, x1, , z1] = part.box, [axis, sign] = DIRS[part.dir];
    const lo = axis === 0 ? x0 : z0, hi = axis === 0 ? x1 : z1, len = (hi - lo) / part.steps, out = [];
    for (let i = 0; i < part.steps; i++) {
      const a = sign > 0 ? lo + i * len : hi - (i + 1) * len, b = a + len;
      const top = y0 + part.rise * (i + 1), bottom = part.thick > 0 ? Math.max(y0, top - part.thick) : y0;
      out.push(axis === 0 ? [a, bottom, z0, b, top, z1] : [x0, bottom, a, x1, top, b]);
    }
    return out;
  }

  // ---- building ----
  function* buildSteps(plan) {
    const [fx0, , fz0, fx1, , fz1] = plan.field, G = plan.ground, cell = G.cell;
    const gw = (fx1 - fx0) / cell, gd = (fz1 - fz0) / cell;
    if (!Number.isInteger(gw) || !Number.isInteger(gd)) throw new Error("place: the field must be whole ground cells");
    const list = [], owner = [], boxes = [], groundCell = [];
    const push = (x0, y0, z0, x1, y1, z1, m, box) => { list.push(x0, y0, z0, x1, y1, z1, m); owner.push(box); };
    // the ground: heights (mm, or null where a part stands in it)
    const heights = new Array(gw * gd).fill(null), groundIndex = new Int32Array(gw * gd);
    const groundTop = new Float64Array(gw * gd).fill(-Infinity);
    // A cut removes exactly those cells whose centres are in its half-open
    // box. Mark the spans once instead of testing every cut at every cell.
    // Unmarked entries get their block index below, in the same row order.
    const first = (at, start, count) => Math.min(count, Math.max(0, Math.ceil((at - start - cell / 2) / cell)));
    for (let pi = 0; pi < plan.parts.length; pi++) {
      if (pi % 4096 === 4095) yield;
      const part = plan.parts[pi];
      if (!part.cut) continue;
      const b = part.box;
      const i0 = first(b[0], fx0, gw), i1 = first(b[3], fx0, gw);
      const j0 = first(b[2], fz0, gd), j1 = first(b[5], fz0, gd);
      for (let j = j0; j < j1; j++) groundIndex.fill(-1, j * gw + i0, j * gw + i1);
    }
    for (let j = 0; j < gd; j++) {
      if (j % 2 === 1) yield;
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        if (groundIndex[k] === -1) continue;
        const cx = fx0 + i * cell + cell / 2, cz = fz0 + j * cell + cell / 2;
        let h = G.amp === 0 && G.lattice > 0 ? 0 : noise(cx, cz, fx0, fz0, G.lattice, G.amp, G.seed);
        const dist = (f) => Math.max(Math.max(f[0] - cx, 0, cx - f[2]), Math.max(f[1] - cz, 0, cz - f[3]));
        for (const f of plan.flats) { const t = Math.min(dist(f), f[5]); h = floorDiv(f[4] * (f[5] - t) + h * t, f[5]); }
        for (const f of plan.dips) { const t = Math.min(dist(f), f[5]); h -= floorDiv(f[4] * (f[5] - t), f[5]); }
        h = floorDiv(h, Q) * Q;
        const patch = G.material !== G.material2 && noise(cx, cz, fx0, fz0, G.patch, 1000, G.seed + 1) + 1000 < 2 * G.share2;
        heights[k] = groundTop[k] = h;
        groundIndex[k] = owner.length;
        groundCell.push(k);
        push(cx - cell / 2, G.bottom, cz - cell / 2, cx + cell / 2, h, cz + cell / 2, patch ? G.material2 : G.material, -1);
      }
    }
    const groundCount = owner.length;
    yield;
    let since = owner.length;
    for (let pi = 0; pi < plan.parts.length; pi++) {
      if (pi % 400 === 399 || owner.length - since > 4000) { since = owner.length; yield; }
      const part = plan.parts[pi], [bx, by, bz] = part.block;
      for (const box of boxesOf(part)) {
        const id = boxes.length;
        boxes.push({ box, part: pi });
        const [x0, y0, z0, x1, y1, z1] = box, longX = x1 - x0 >= z1 - z0;
        // Emit blocks in course order without temporary arrays of tile spans.
        for (let ya = y0, k = 0; ya < y1; ya += by, k++) {
          const yb = Math.min(ya + by, y1);
          const shiftCourse = part.kind === "box" && part.bond === 1 && k % 2 === 1;
          for (let za = z0, zb, jz = 0; za < z1; za = zb, jz++) {
            const shiftZ = shiftCourse && !longX && jz === 0;
            zb = Math.min(za + firstSpan(bz, shiftZ), z1);
            const shiftX = (shiftCourse && longX) || (part.kind === "box" && part.bond === 2 && jz % 2 === 1);
            for (let xa = x0, xb; xa < x1; xa = xb) {
              xb = Math.min(xa + firstSpan(bx, shiftX && xa === x0), x1);
              push(xa, ya, za, xb, yb, zb, part.material, id);
            }
          }
        }
      }
    }
    yield;
    const blocks = Int32Array.from(list), count = owner.length;
    let digest = 2166136261;
    for (let k = 0; k < blocks.length; k++) digest = Math.imul((digest ^ blocks[k]) >>> 0, 16777619) >>> 0;
    // the parts' blocks by 1 m column (the ground is its own grid)
    let ix0 = Infinity, iz0 = Infinity, ix1 = -Infinity, iz1 = -Infinity;
    for (let b = groundCount; b < count; b++) {
      ix0 = Math.min(ix0, blocks[7 * b]); iz0 = Math.min(iz0, blocks[7 * b + 2]);
      ix1 = Math.max(ix1, blocks[7 * b + 3]); iz1 = Math.max(iz1, blocks[7 * b + 5]);
    }
    if (count === groundCount) { ix0 = fx0; iz0 = fz0; ix1 = fx1; iz1 = fz1; }
    const cx0 = floorDiv(Math.min(ix0, fx0), COL), cz0 = floorDiv(Math.min(iz0, fz0), COL);
    const cw = floorDiv(Math.max(ix1, fx1) - 1, COL) - cx0 + 1, cd = floorDiv(Math.max(iz1, fz1) - 1, COL) - cz0 + 1;
    const fill = new Int32Array(cw * cd + 1);
    const each = (b, f) => {
      const a0 = floorDiv(blocks[7 * b], COL) - cx0, a1 = floorDiv(blocks[7 * b + 3] - 1, COL) - cx0;
      const c0 = floorDiv(blocks[7 * b + 2], COL) - cz0, c1 = floorDiv(blocks[7 * b + 5] - 1, COL) - cz0;
      for (let c = c0; c <= c1; c++) for (let a = a0; a <= a1; a++) f(c * cw + a);
    };
    yield;
    const soft = new Set(plan.soft), hard = (b) => !soft.has(blocks[7 * b + 6]);
    for (let b = groundCount; b < count; b++) { if ((b & 4095) === 0) yield; if (hard(b)) each(b, (k) => fill[k + 1]++); }
    for (let k = 1; k <= cw * cd; k++) fill[k] += fill[k - 1];
    const at = fill.slice(), ids = new Int32Array(fill[cw * cd]), colTop = new Float64Array(cw * cd).fill(-Infinity);
    for (let b = groundCount; b < count; b++) {
      if ((b & 4095) === 0) yield;
      if (hard(b)) each(b, (k) => { ids[at[k]++] = b; colTop[k] = Math.max(colTop[k], blocks[7 * b + 4] / 1000); });
    }
    const anchors = new Map([...plan.anchors].map(([k, v]) => [k, v.slice()]));
    // (hazards, slice 4) each part's blocks by name; each block's mechanism
    // (−1 none); each mechanism's, use's, hold's and plate's blocks
    yield;
    const byPart = new Map();
    if (plan.mechs.length || plan.uses.length || plan.holds.length || plan.plates.length) {
      for (let id = groundCount; id < count; id++) {
        if (id % 16384 === 16383) yield;
        const name = plan.parts[boxes[owner[id]].part].name;
        if (!byPart.has(name)) byPart.set(name, []);
        byPart.get(name).push(id);
      }
    }
    const partBlocks = (name) => { if (!byPart.has(name)) throw new Error(`place: no part ${name}`); return byPart.get(name); };
    yield;
    const mechOf = new Int16Array(count).fill(-1);
    const mechBlocks = plan.mechs.map((m, i) => {
      const ids = [];
      for (const p of m.parts) ids.push(...partBlocks(p));
      for (const id of ids) {
        if (mechOf[id] >= 0) throw new Error(`place: mech ${m.name}: a block is in two mechanisms`);
        mechOf[id] = i;
      }
      return ids;
    });
    const thing = (name) => { const i = plan.mechs.findIndex((m) => m.name === name); return i >= 0 ? mechBlocks[i] : partBlocks(name); };
    const useBlocks = plan.uses.map((u) => thing(u.thing)), holdBlocks = plan.holds.map((h) => partBlocks(h.part)), plateBlocks = plan.plates.map((p) => partBlocks(p.part));
    // a hinge started past half way is open: not in the way
    const off = new Uint8Array(count);
    plan.mechs.forEach((m, i) => { if (m.kind === "hinge" && hingeOpen(m, m.start)) for (const id of mechBlocks[i]) off[id] = 1; });
    return {
      plan, blocks, count, groundCount, owner: Int32Array.from(owner), boxes, digest, groundCell: Int32Array.from(groundCell),
      ground: { x0: fx0, z0: fz0, cell, w: gw, d: gd, heights, index: groundIndex, bottom: G.bottom, top: groundTop },
      cols: { x0: cx0, z0: cz0, w: cw, d: cd, start: fill, ids, top: colTop },
      half: Math.min(fx1, -fx0, fz1, -fz0) / 1000, zMore: Math.max(0, Math.min(fz1, -fz0) - Math.min(fx1, -fx0)) / 1000, field: plan.field.map((v) => v / 1000), anchors,
      mark: new Int32Array(count), stamp: 0,
      // (slices 4-5: what a fight has done to each block: its level, 0
      // whole .. GONE; how far it has fallen, mm; the blocks as the plan
      // built them, for a fallen one put back)
      level: new Uint8Array(count), drop: new Int32Array(count), orig: null,
      // (hazards, slice 4) the mechanisms: which block moves with which;
      // a block out of the way (an open door: passed over by every query,
      // as a gone one); how far a mechanism has raised a block (mm, + up)
      mechOf, mechBlocks, useBlocks, holdBlocks, plateBlocks, off, raised: new Int32Array(count), mechLoose: new Uint8Array(plan.mechs.length),
    };
  }
  // (hazards, slice 4) Whether hinge `m` at `pose` (mrad) is open: past half way from lo.
  function hingeOpen(m, pose) {
    return Math.abs(pose - m.lo) * 2 > Math.abs(m.hi - m.lo);
  }
  // Blocks `ids` raised `mm` (+ up) from where the plan and a fight put them
  // (a mechanism's slide: Move, Nav and the weapons meet them there).
  function raise(b, ids, mm) {
    if (!b.orig) b.orig = b.blocks.slice();
    for (const id of ids) {
      if (b.raised[id] === mm) continue;
      b.raised[id] = mm;
      b.blocks[7 * id + 1] = b.orig[7 * id + 1] - b.drop[id] + mm;
      b.blocks[7 * id + 4] = b.orig[7 * id + 4] - b.drop[id] + mm;
      if (b.stirred) b.stirred.add(id);
    }
    if (b.core) window.Core.sync(b, ids); // (Rust core: its mirror kept in step)
  }
  // Blocks `ids` out of the way (an open door) or back in it.
  function setOff(b, ids, on) {
    for (const id of ids) {
      b.off[id] = on ? 1 : 0;
      if (b.stirred) b.stirred.add(id);
    }
    if (b.core) window.Core.sync(b, ids);
  }

  // ---- what is near ----
  // Calls f(block) for each part block whose column meets the box
  // [x0, x1] × [z0, z1] (metres), each once; with `ymin`, not in a column
  // whose highest top is at or under it. f returning true stops it.
  function near(b, x0, z0, x1, z1, f, ymin = -Infinity) {
    const C = b.cols, s = ++b.stamp;
    const a0 = Math.max(0, Math.floor((x0 * 1000) / COL) - C.x0), a1 = Math.min(C.w - 1, Math.floor((x1 * 1000) / COL) - C.x0);
    const c0 = Math.max(0, Math.floor((z0 * 1000) / COL) - C.z0), c1 = Math.min(C.d - 1, Math.floor((z1 * 1000) / COL) - C.z0);
    for (let c = c0; c <= c1; c++) {
      for (let a = a0; a <= a1; a++) {
        const k = c * C.w + a;
        if (C.top[k] <= ymin) continue;
        for (let q = C.start[k]; q < C.start[k + 1]; q++) {
          const id = C.ids[q];
          if (b.mark[id] === s) continue;
          b.mark[id] = s;
          if (b.level[id] >= GONE || b.off[id]) continue;
          if (f(id) === true) return true;
        }
      }
    }
    return false;
  }
  // Calls f(block) for each ground column whose cell meets the box (with
  // `ymin`, not one whose top is at or under it).
  function nearGround(b, x0, z0, x1, z1, f, ymin = -Infinity) {
    const g = b.ground, c = g.cell / 1000, gx0 = g.x0 / 1000, gz0 = g.z0 / 1000, lim = ymin * 1000;
    const i0 = Math.max(0, Math.floor((x0 - gx0) / c)), i1 = Math.min(g.w - 1, Math.floor((x1 - gx0) / c));
    const j0 = Math.max(0, Math.floor((z0 - gz0) / c)), j1 = Math.min(g.d - 1, Math.floor((z1 - gz0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const id = g.index[j * g.w + i];
      if (id >= 0 && g.top[j * g.w + i] > lim && b.level[id] < GONE && f(id) === true) return true;
    }
    return false;
  }
  const lo = (b, id, k) => b.blocks[7 * id + k] / 1000;
  const hi = (b, id, k) => b.blocks[7 * id + 3 + k] / 1000;

  // ---- bodies ----
  // (Rust core, slice 1: crates/core/src/place.rs has these two, line for
  // line, for the core's own use (the clone's map). The page's callers keep
  // these: a call into the core costs more than the query itself.)
  function hits(b, p, h, r = 0.4) {
    const x0 = p[0] - r, x1 = p[0] + r, z0 = p[2] - r, z1 = p[2] + r, y0 = p[1], y1 = p[1] + h;
    const f = b.field;
    if (x0 < f[0] || x1 > f[3] || z0 < f[2] || z1 > f[5]) return true;
    const test = (id) => x0 < hi(b, id, 0) && x1 > lo(b, id, 0) && y0 < hi(b, id, 1) && y1 > lo(b, id, 1) && z0 < hi(b, id, 2) && z1 > lo(b, id, 2);
    return nearGround(b, x0, z0, x1, z1, test, y0) || near(b, x0, z0, x1, z1, test, y0);
  }
  // (Stuck in walls) The nearest feet to `p` where the hull (r each side,
  // h tall) meets nothing: `p` itself when it is free; else, searching out
  // in shells (FREE_STEP m apart to FREE_NEAR m, then FREE_FAR_STEP to
  // `reach` m), at each distance first straight up (out of a floor, from
  // under a fallen block), then round about level (FREE_DIRS, fixed numbers
  // so the Rust core's place.rs finds the same spot), each tried as it is
  // and lifted up to a step (FREE_LIFTS: a body sunk in a floor beside a
  // wall), then straight down (out of a ceiling). null when nothing within
  // reach is free. A body knocked, thrown or built into the place is put
  // here (Move.step's env.free, the walker's step in walk.rs).
  const FREE_STEP = 0.05, FREE_NEAR = 3, FREE_FAR_STEP = 0.25, FREE_REACH = 12;
  const FREE_LIFTS = [0, 0.1, 0.2, 0.3];
  const FREE_DIRS = (() => {
    const s = 0.7071067811865476, c = 0.9238795325112867, n = 0.3826834323650898;
    return [[1, 0], [0, 1], [-1, 0], [0, -1], [s, s], [-s, s], [-s, -s], [s, -s], [c, n], [n, c], [-n, c], [-c, n], [-c, -n], [-n, -c], [n, -c], [c, -n]];
  })();
  function free(b, p, h, r = 0.4, reach = FREE_REACH) {
    if (!hits(b, p, h, r)) return p.slice();
    const near = Math.round(FREE_NEAR / FREE_STEP), far = Math.round((FREE_REACH - FREE_NEAR) / FREE_FAR_STEP);
    for (let i = 1; i <= near + far; i++) {
      const d = i <= near ? i * FREE_STEP : FREE_NEAR + (i - near) * FREE_FAR_STEP;
      if (d > reach + 1e-9) break;
      const up = [p[0], p[1] + d, p[2]];
      if (!hits(b, up, h, r)) return up;
      for (const [dx, dz] of FREE_DIRS) {
        for (const lift of FREE_LIFTS) {
          const q = [p[0] + dx * d, p[1] + lift, p[2] + dz * d];
          if (!hits(b, q, h, r)) return q;
        }
      }
      const down = [p[0], p[1] - d, p[2]];
      if (!hits(b, down, h, r)) return down;
    }
    return null;
  }
  function groundAt(b, x, z, y = Infinity, reach = 0) {
    let best = null;
    const lim = Math.min(y, b.field ? b.field[4] : Infinity) + reach; // (the Tower's world: never a Tower floor's ceiling, out over the field)
    const test = (id) => {
      if (!(x >= lo(b, id, 0) && x < hi(b, id, 0) && z >= lo(b, id, 2) && z < hi(b, id, 2))) return;
      const top = hi(b, id, 1);
      if (top <= lim + 1e-9 && (best === null || top > best)) best = top;
    };
    nearGround(b, x, z, x, z, test);
    near(b, x, z, x, z, test);
    return best;
  }

  // (Bodies, slice 3: blood by face) The block whose top under (x, z) is
  // highest within [y − below, y + above] (m): { block, top } or null.
  // Blood pools, smears and prints on the top it finds (Paint).
  function topAt(b, x, z, y, below = Infinity, above = 0) {
    let best = null, bestTop = -Infinity;
    const lo_ = below === Infinity ? -Infinity : y - below - 1e-9, hi_ = y + above + 1e-9;
    const test = (id) => {
      if (!(x >= lo(b, id, 0) && x < hi(b, id, 0) && z >= lo(b, id, 2) && z < hi(b, id, 2))) return;
      const top = hi(b, id, 1);
      if (top >= lo_ && top <= hi_ && top > bestTop) { bestTop = top; best = id; }
    };
    nearGround(b, x, z, x, z, test);
    near(b, x, z, x, z, test);
    return best === null ? null : { block: best, top: bestTop };
  }
  // (Bodies, slice 3) The block with a face on axis k (0 x, 1 y, 2 z)
  // looking `side` (±1) lying in the plane `plane` (m, within `tol`) and
  // holding the point (a, c) on the other two axes (k = 0: z, y; k = 1:
  // x, z; k = 2: x, y, as Place.mesh lays a face's u and v): its number,
  // or −1. A face another block covers still counts (the nearest wins).
  function faceAt(b, k, side, plane, a, c, tol = 0.01) {
    const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
    let best = -1, bestD = Infinity;
    const p = [0, 0, 0];
    p[k] = plane; p[ua] = a; p[va] = c;
    const test = (id) => {
      if (!(a >= lo(b, id, ua) && a < hi(b, id, ua) && c >= lo(b, id, va) && c < hi(b, id, va))) return;
      const d = Math.abs((side > 0 ? hi(b, id, k) : lo(b, id, k)) - plane);
      if (d <= tol && d < bestD) { bestD = d; best = id; }
    };
    const r = k === 1 ? 0 : tol;
    nearGround(b, p[0] - r, p[2] - r, p[0] + r, p[2] + r, test);
    near(b, p[0] - r, p[2] - r, p[0] + r, p[2] + r, test);
    return best;
  }

  // (Hazards, slice 1) The name of the material feet at p stand on: the
  // block topped within 50 mm under them, under the hull's middle if one
  // is there, else any under the hull (r); null standing on nothing.
  // (The yard's ladders) The `climb` volume a hull of `r` with its feet at
  // `p` (m) is in (its feet from just under its foot to its top), or null:
  // { name, at: [x0, y0, z0, x1, y1, z1] in m }. game/src/place.rs's
  // in_climb is the server's.
  function climbAt(b, p, r = 0.4) {
    for (const c of (b && b.plan.climbs) || []) {
      const a = c.at;
      if (p[0] + r > a[0] / 1000 && p[0] - r < a[3] / 1000 && p[2] + r > a[2] / 1000 && p[2] - r < a[5] / 1000 && p[1] >= a[1] / 1000 - 0.1 && p[1] <= a[4] / 1000)
        return { name: c.name, at: a.map((v) => v / 1000) };
    }
    return null;
  }
  function footing(b, p, r = 0.4) {
    let mid = null, any = null, midTop = -Infinity, anyTop = -Infinity;
    const test = (id) => {
      const top = hi(b, id, 1);
      if (top > p[1] + 0.01 || top < p[1] - 0.05) return;
      if (!(p[0] + r > lo(b, id, 0) && p[0] - r < hi(b, id, 0) && p[2] + r > lo(b, id, 2) && p[2] - r < hi(b, id, 2))) return;
      if (top > anyTop) { anyTop = top; any = id; }
      if (p[0] >= lo(b, id, 0) && p[0] < hi(b, id, 0) && p[2] >= lo(b, id, 2) && p[2] < hi(b, id, 2) && top > midTop) { midTop = top; mid = id; }
    };
    nearGround(b, p[0] - r, p[2] - r, p[0] + r, p[2] + r, test);
    near(b, p[0] - r, p[2] - r, p[0] + r, p[2] + r, test);
    const id = mid !== null ? mid : any;
    return id === null ? null : material(b, id).name;
  }

  // ---- lines ----
  // Slab test of a → c against block id: the entry share and the face's
  // outward normal, or null (a start inside the block is no entry).
  function enter(b, id, a, c) {
    let t0 = 0, t1 = 1, axis = -1, sign = 0;
    for (let k = 0; k < 3; k++) {
      const l = lo(b, id, k), u = hi(b, id, k), d = c[k] - a[k];
      if (Math.abs(d) < 1e-12) { if (a[k] < l || a[k] > u) return null; continue; }
      let ta = (l - a[k]) / d, tb = (u - a[k]) / d, s = -1;
      if (ta > tb) { const q = ta; ta = tb; tb = q; s = 1; }
      if (ta > t0 || (axis < 0 && ta >= t0)) { t0 = ta; axis = k; sign = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    if (axis < 0) return null;
    const normal = [0, 0, 0];
    normal[axis] = sign;
    return { t: t0, normal };
  }
  function segment(b, a, c) {
    let best = null;
    const x0 = Math.min(a[0], c[0]), x1 = Math.max(a[0], c[0]), z0 = Math.min(a[2], c[2]), z1 = Math.max(a[2], c[2]);
    const test = (id) => {
      const e = enter(b, id, a, c);
      if (e && (!best || e.t < best.t)) best = { ...e, block: id };
    };
    const ymin = Math.min(a[1], c[1]);
    nearGround(b, x0, z0, x1, z1, test, ymin);
    near(b, x0, z0, x1, z1, test, ymin);
    if (!best) return null;
    best.at = [0, 1, 2].map((k) => a[k] + (c[k] - a[k]) * best.t);
    best.material = b.blocks[7 * best.block + 6];
    return best;
  }

  // The first block along a long ray from `a` along unit `dir`, at most
  // `len` m: segment's answer, `t` in metres; taken a metre at a time.
  function ray(b, a, dir, len, piece = 1) {
    for (let d = 0; d < len; d += piece) {
      const e = Math.min(len, d + piece);
      const m = segment(b, a.map((v, k) => v + dir[k] * d), a.map((v, k) => v + dir[k] * e));
      if (m) return { ...m, t: d + m.t * (e - d) };
    }
    return null;
  }

  // ---- points ----
  // the shallowest way out of block id for p inside it: { depth, normal (out) }
  // (a face another block of its own covers is no way out: one inside its
  // part's box, a ground column's side where the next column is as high,
  // a ground column's bottom)
  function covered(b, id, k, side, p) {
    const o = b.owner[id];
    if (o >= 0) {
      const box = b.boxes[o].box, face = b.blocks[7 * id + (side > 0 ? 3 : 0) + k];
      return side > 0 ? face < box[3 + k] : face > box[k];
    }
    if (k === 1) return side < 0;
    const g = b.ground, c = b.groundCell[id], i = (c % g.w) + (k === 0 ? side : 0), j = Math.floor(c / g.w) + (k === 2 ? side : 0);
    if (i < 0 || j < 0 || i >= g.w || j >= g.d) return true;
    const n = g.index[j * g.w + i];
    if (n < 0) return true;
    return b.level[n] < GONE && b.blocks[7 * n + 4] / 1000 >= p[1]; // (a column as it is now: a burst sinks it)
  }
  function exit(b, id, p) {
    let depth = Infinity, normal = null;
    for (let k = 0; k < 3; k++) {
      const dl = p[k] - lo(b, id, k), du = hi(b, id, k) - p[k];
      if (dl < depth && !covered(b, id, k, -1, p)) { depth = dl; normal = [0, 0, 0]; normal[k] = -1; }
      if (du < depth && !covered(b, id, k, 1, p)) { depth = du; normal = [0, 0, 0]; normal[k] = 1; }
    }
    if (!normal) { depth = hi(b, id, 1) - p[1]; normal = [0, 1, 0]; }
    return { depth, normal };
  }
  const SKIN = 0.01, NEAR = 0.5;
  function pen(b, p) {
    let best = null;
    const test = (id) => {
      // (x and z from the low face up to the high one, y strictly inside)
      if (!(p[0] >= lo(b, id, 0) && p[0] < hi(b, id, 0) && p[2] >= lo(b, id, 2) && p[2] < hi(b, id, 2) && p[1] > lo(b, id, 1) && p[1] < hi(b, id, 1))) return;
      const e = exit(b, id, p);
      if (!best || e.depth > best.depth) best = { ...e, block: id };
    };
    nearGround(b, p[0], p[2], p[0], p[2], test, p[1]);
    near(b, p[0], p[2], p[0], p[2], test, p[1]);
    return best;
  }
  // (Bodies, slice 1) pen without allocating, among the blocks ids[0..n)
  // (as near found them): the depth (0 when in none), the outward normal
  // into out[0..3), the block into out[3].
  function penAmong(b, p, ids, n, out) {
    let best = 0;
    for (let q = 0; q < n; q++) {
      const id = ids[q];
      if (!(p[0] >= lo(b, id, 0) && p[0] < hi(b, id, 0) && p[2] >= lo(b, id, 2) && p[2] < hi(b, id, 2) && p[1] > lo(b, id, 1) && p[1] < hi(b, id, 1))) continue;
      let depth = Infinity, axis = -1, sign = 0;
      for (let k = 0; k < 3; k++) {
        const dl = p[k] - lo(b, id, k), du = hi(b, id, k) - p[k];
        if (dl < depth && !covered(b, id, k, -1, p)) { depth = dl; axis = k; sign = -1; }
        if (du < depth && !covered(b, id, k, 1, p)) { depth = du; axis = k; sign = 1; }
      }
      if (axis < 0) { depth = hi(b, id, 1) - p[1]; axis = 1; sign = 1; }
      if (depth > best) { best = depth; out[0] = 0; out[1] = 0; out[2] = 0; out[axis] = sign; out[3] = id; }
    }
    return best;
  }
  // How far p is into the place (m), as Live's floor and walls were: in a
  // block, SKIN plus its shallowest way out; clear of every block, SKIN
  // less its distance to the nearest face it is straight in front of
  // (within NEAR). The normal points into the surface; "floor" for a top.
  function outPoint(b, p) {
    let best = { depth: -Infinity, normal: [0, -1, 0], surface: "floor", block: -1 };
    const take = (depth, n, id) => { if (depth > best.depth) best = { depth, normal: n, surface: n[1] < -0.5 ? "floor" : "wall", block: id }; };
    const test = (id) => {
      let inside = 0, out = -1, gap = 0, side = 0;
      for (let k = 0; k < 3; k++) {
        const l = lo(b, id, k), u = hi(b, id, k);
        if (p[k] >= l && p[k] <= u) { inside++; continue; }
        out = k; gap = p[k] < l ? l - p[k] : p[k] - u; side = p[k] < l ? 1 : -1;
      }
      if (inside === 3) {
        const e = exit(b, id, p);
        take(SKIN + e.depth, e.normal.map((v) => -v || 0), id);
      } else if (inside === 2 && gap <= NEAR) {
        const n = [0, 0, 0];
        n[out] = side;
        take(SKIN - gap, n, id);
      }
    };
    nearGround(b, p[0] - NEAR, p[2] - NEAR, p[0] + NEAR, p[2] + NEAR, test, p[1] - NEAR);
    near(b, p[0] - NEAR, p[2] - NEAR, p[0] + NEAR, p[2] + NEAR, test, p[1] - NEAR);
    if (best.depth === -Infinity) {
      // far from everything: the ground under it (or the field's bottom)
      const g = groundAt(b, p[0], p[2], p[1]);
      best = { depth: SKIN - (p[1] - (g === null ? b.field[1] : g)), normal: [0, -1, 0], surface: "floor", block: -1 };
    }
    return best;
  }

  // ---- reading it ----
  // (a yaw within a milliradian of a quarter turn is that quarter turn: π for 3142)
  function anchor(b, name) {
    const a = b.anchors.get(name);
    if (!a) return null;
    const x = a[0] / 1000, z = a[2] / 1000, g = groundAt(b, x, z, a[1] / 1000 + 50);
    const q = Math.round(a[3] / 1000 / (Math.PI / 2)) * (Math.PI / 2), yaw = Math.abs(q - a[3] / 1000) <= 0.001 ? q : a[3] / 1000;
    return { pos: [x, g === null ? a[1] / 1000 : g, z], yaw };
  }
  const material = (b, id) => b.plan.materials[b.blocks[7 * id + 6]];
  const classOf = (b, id) => (id === null || id === undefined || id < 0 ? null : material(b, id).cls);
  // (slices 4-5) block id's material's `matter` row, or null: a place
  // without matter rows (the old room) meets as its walls always did
  const matterOf = (b, id) => (id === null || id === undefined || id < 0 || id >= b.count ? null : b.plan.matter[b.blocks[7 * id + 6]] || null);

  // ---- what a fight changes (slices 4-5) ----
  // The changes the server keeps (`place_changes`: the `place` frame's
  // tail, the `blocks` frame), each [block, level, drop mm], all of them:
  // b's blocks made so (a block at GONE is passed over by every query; a
  // fallen one lies `drop` lower, in its own column, so the index holds).
  // Returns what changed: [{ id, level, drop, was: { level, drop } }].
  // With `partial` (the `blocks~` frame) the list is only what changed
  // since the last: the blocks it leaves out stay as they are.
  function apply(b, list, partial = false) {
    if (!b.orig) b.orig = b.blocks.slice();
    const want = new Map();
    for (const [id, level, drop] of list || []) if (id >= 0 && id < b.count) want.set(id, [level | 0, drop | 0]);
    const ids = new Set(want.keys());
    if (!partial) for (const id of b.changedIds || []) ids.add(id);
    const out = [];
    for (const id of ids) {
      const [level, drop] = want.get(id) || [0, 0];
      if (b.level[id] === level && b.drop[id] === drop) continue;
      out.push({ id, level, drop, was: { level: b.level[id], drop: b.drop[id] } });
      b.level[id] = level;
      b.drop[id] = drop;
      b.blocks[7 * id + 1] = b.orig[7 * id + 1] - drop + b.raised[id];
      b.blocks[7 * id + 4] = b.orig[7 * id + 4] - drop + b.raised[id];
      if (b.stirred) b.stirred.add(id);
    }
    if (!partial) b.changedIds = new Set();
    else if (!b.changedIds) b.changedIds = new Set();
    for (const [id, [level, drop]] of want) {
      if (level > 0 || drop !== 0) b.changedIds.add(id);
      else b.changedIds.delete(id);
    }
    if (b.core && out.length) window.Core.sync(b, out.map((c) => c.id));
    return out;
  }
  // The place's worker keeps the same place, to draw its chunks again off
  // the page's thread. `stirrings`: the blocks changed here since it was
  // last asked (`b.stirred`, a Set the page makes when a worker is to
  // follow), each [id, level, drop, raised, off], and none kept. `follow`:
  // the worker's place made so.
  function stirrings(b) {
    const rows = [];
    for (const id of b.stirred || []) rows.push([id, b.level[id], b.drop[id], b.raised[id], b.off[id]]);
    if (b.stirred) b.stirred.clear();
    return rows;
  }
  function follow(b, rows) {
    if (!b.orig) b.orig = b.blocks.slice();
    if (!b.changedIds) b.changedIds = new Set();
    for (const [id, level, drop, raised, off] of rows) {
      b.level[id] = level;
      b.drop[id] = drop;
      b.raised[id] = raised;
      b.off[id] = off;
      b.blocks[7 * id + 1] = b.orig[7 * id + 1] - drop + raised;
      b.blocks[7 * id + 4] = b.orig[7 * id + 4] - drop + raised;
      if (level > 0 || drop !== 0) b.changedIds.add(id);
      else b.changedIds.delete(id);
    }
  }
  // The chunk a block is drawn in (by its low corner: a fall keeps it).
  const chunkKey = (b, id) => `${Math.floor(b.blocks[7 * id] / chunkMm(b))},${Math.floor(b.blocks[7 * id + 2] / chunkMm(b))}`;
  // The parts' blocks of each chunk, in their order: chunkKey → [id]. Made
  // the first time some chunks are drawn again and kept (a block falls or is
  // raised, but never leaves its chunk).
  function chunkBlocks(b) {
    if (b.byChunk) return b.byChunk;
    const by = new Map();
    for (let id = b.groundCount; id < b.count; id++) {
      const key = chunkKey(b, id), ids = by.get(key);
      if (ids) ids.push(id);
      else by.set(key, [id]);
    }
    return (b.byChunk = by);
  }
  // The blocks still there that touch or overlap the box `bx` (mm: x0 y0
  // z0 x1 y1 z1), other than `not`.
  function touching(b, bx, not = -1) {
    const out = [], B = b.blocks;
    const test = (id) => {
      if (id === not) return;
      const o = 7 * id;
      let flat = 0;
      for (let k = 0; k < 3; k++) {
        const lo = Math.max(bx[k], B[o + k]), hi = Math.min(bx[3 + k], B[o + 3 + k]);
        if (hi < lo) return;
        if (hi === lo) flat++;
      }
      if (flat <= 1) out.push(id);
    };
    const m = 0.001, x0 = bx[0] / 1000 - m, z0 = bx[2] / 1000 - m, x1 = bx[3] / 1000 + m, z1 = bx[5] / 1000 + m;
    nearGround(b, x0, z0, x1, z1, test);
    near(b, x0, z0, x1, z1, test);
    return out;
  }
  // What a list of changes (apply's) asks to be drawn again: the chunks of
  // the blocks and of those they touched or now touch (a face a gone block
  // covered shows), and the box (m: x0 z0 x1 z1) they span, for the clone's
  // map (Nav.touch).
  function redraw(b, changes) {
    const keys = new Set(), tiles = new Map();
    let box = null;
    const grow = (x0, z0, x1, z1) => { box = box ? [Math.min(box[0], x0), Math.min(box[1], z0), Math.max(box[2], x1), Math.max(box[3], z1)] : [x0, z0, x1, z1]; };
    for (const c of changes) {
      const o = 7 * c.id, orig = b.orig || b.blocks;
      keys.add(chunkKey(b, c.id));
      const was = [orig[o], orig[o + 1] - c.was.drop, orig[o + 2], orig[o + 3], orig[o + 4] - c.was.drop, orig[o + 5]];
      const now = [orig[o], orig[o + 1] - c.drop, orig[o + 2], orig[o + 3], orig[o + 4] - c.drop, orig[o + 5]];
      for (const bx of [was, now]) for (const n of touching(b, bx, c.id)) keys.add(chunkKey(b, n));
      grow(orig[o] / 1000, orig[o + 2] / 1000, orig[o + 3] / 1000, orig[o + 5] / 1000);
      const t = `${Math.floor(orig[o] / TILE)},${Math.floor(orig[o + 2] / TILE)}`;
      const had = tiles.get(t), c4 = [orig[o] / 1000, orig[o + 2] / 1000, orig[o + 3] / 1000, orig[o + 5] / 1000];
      tiles.set(t, had ? [Math.min(had[0], c4[0]), Math.min(had[1], c4[1]), Math.max(had[2], c4[2]), Math.max(had[3], c4[3])] : c4);
    }
    // (modern guns: a beam's cut runs the length of the place, so what is
    // to be mapped again is told by the few metres round each change, not
    // the one box round them all)
    return { keys, box, boxes: [...tiles.values()] };
  }
  const TILE = 4000; // mm: the squares redraw's boxes are kept by

  // ---- drawing ----
  // The faces to draw, in chunks of CHUNK mm (by a block's low corner),
  // built once: { key, pos (Float32Array, metres, 4 corners a face), uv
  // (Uint16Array, 4 a corner: u, v within the block's face and the face's
  // width and height, mm), info (Uint8Array, 4 a corner: the face's
  // normal 0..5 (+x −x +y −y +z −z), material, the block's shade, its
  // level 0..3), block (Uint32Array, a corner: its block's number, for the
  // paint kept by face: bodies, slice 3), index (Uint32Array, 6 a face),
  // faces }. A face inside its
  // own part's box is not drawn, nor a part's bottom where it stands on or
  // in the ground, nor a face out past the field looking away from it; a
  // ground column's side only where it stands above the next one. (Slices
  // 4-5: a gone block is not drawn; a block that touched one shows every
  // face, as does a fallen one.) `opts`: { keys (a Set of chunk keys: only
  // those chunks), skip (a Set of blocks not drawn: a piece drawn falling),
  // only (a Set of blocks: just those, every face, in one chunk "only"),
  // whole (with only: a mechanism's part, its faces inside the part left
  // out) }. (Hazards, slice 4: a mechanism's blocks are not in the chunks
  // unless it has come loose: they are drawn moving, by themselves.)
  const CHUNK = 8000;
  // (the tower greybox) a field over 256 m across is drawn in 64 m chunks:
  // the town and tower's 1.3 km in 400 of them, not 26 000
  const chunkMm = (b) => (b.plan.field[3] - b.plan.field[0] > 256000 || b.plan.field[5] - b.plan.field[2] > 256000 ? 64000 : CHUNK);
  // (weather, slice 1) a grate's bars: their width and pitch along it, how
  // far they stand proud of the floor, how high a floor is looked for (mm, m)
  const GRATE_BAR = 24, GRATE_PITCH = 70, GRATE_UP = 6, GRATE_REACH = 2;
  // (Level loading, 2026-12-18: faces hidden by neighbours) What can hide a
  // face: every block as the plan built it, ground and parts, but a soft
  // one (walked through: a body stands inside it) or a mechanism's (it
  // moves), each of its six faces kept by the plane it lies in (axis,
  // normal, mm) and the HIDE_CELL squares of that plane it covers. Built
  // once a place (the plan's blocks do not move; what a fight did to them
  // is asked as each face is: `hidden`).
  // (a plane with more than HIDE_FEW faces is kept, when first asked, by
  // squares of three sizes, 1 m, 16 m and 256 m: a block in the smallest
  // whose squares it spans no more than HIDE_MOST of, else in the plane's
  // `big` list; keys kept small integers, for a fast Map)
  const HIDE_FEW = 24, HIDE_CELLS = [1000, 16000, 256000], HIDE_MOST = 16, HIDE_OFF = 2048;
  const hideKey = (cu, cv) => (cu + HIDE_OFF) * 4096 + (cv + HIDE_OFF);
  function hideIndex(b) {
    if (b.hide) return b.hide;
    const B = b.orig || b.blocks, soft = new Set(b.plan.soft);
    // (by normal 0..5, then by the plane's mm: its blocks are ids[from..to),
    // all the planes' in one array)
    const planes = [0, 1, 2, 3, 4, 5].map(() => new Map()), first = [], next = new Int32Array(6 * b.count), last = [];
    for (let id = 0; id < b.count; id++) {
      const o = 7 * id;
      if (soft.has(B[o + 6]) || (b.mechOf && b.mechOf[id] >= 0)) continue;
      for (let n = 0; n < 6; n++) {
        // (normal n = 2k + s: s 0 the high face, 1 the low one)
        const k = n >> 1, at = planes[n], plane = B[o + ((n & 1) === 0 ? 3 : 0) + k], p = at.get(plane);
        if (p === undefined) { at.set(plane, { from: 0, to: 0, n: first.length, cells: null, big: null }); first.push(6 * id + n); last.push(6 * id + n); } // (chained: each entry names the next of its plane, 0 none)
        else { next[last[p.n]] = 6 * id + n + 1; last[p.n] = 6 * id + n; }
      }
    }
    const ids = new Int32Array(6 * b.count);
    let end = 0;
    for (const at of planes) for (const p of at.values()) {
      p.from = end;
      for (let e = first[p.n] + 1; e; e = next[e - 1]) ids[end++] = Math.floor((e - 1) / 6);
      p.to = end;
    }
    const thin = b.plan.materials.map((m) => thinOf(m.name) !== 1); // (dotted see-through)
    b.hide = { planes, ids, thin, seen: new Int32Array(b.count), stamp: 0 };
    return b.hide;
  }
  function hideCells(B, ids, p, k) {
    const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
    p.cells = HIDE_CELLS.map(() => null);
    p.big = [];
    for (let i = p.from; i < p.to; i++) {
      const id = ids[i], o = 7 * id;
      let l = 0, u0, u1, v0, v1;
      for (; l < HIDE_CELLS.length; l++) {
        const C = HIDE_CELLS[l];
        u0 = Math.floor(B[o + ua] / C); u1 = Math.floor((B[o + 3 + ua] - 1) / C);
        v0 = Math.floor(B[o + va] / C); v1 = Math.floor((B[o + 3 + va] - 1) / C);
        if ((u1 - u0 + 1) * (v1 - v0 + 1) <= HIDE_MOST) break;
      }
      if (l === HIDE_CELLS.length) { p.big.push(id); continue; }
      const cells = p.cells[l] || (p.cells[l] = new Map());
      for (let cu = u0; cu <= u1; cu++) for (let cv = v0; cv <= v1; cv++) {
        const c = hideKey(cu, cv), list = cells.get(c);
        if (list) list.push(id); else cells.set(c, [id]);
      }
    }
  }
  // The squares of every plane let go (hundreds of MB for the Tower's town,
  // once all of it is drawn); a plane asked again makes its own anew.
  function hideRest(b) {
    if (b.hide) for (const at of b.hide.planes) for (const p of at.values()) p.cells = p.big = null;
  }
  // (hidden's) each block of `list` there once: true when one covers the
  // face whole, else those that cover some of it kept as pieces
  const hideAt = { id: 0, s: 0, np: 0, area: 0, u0: 0, u1: 0, v0: 0, v1: 0, ua: 0, va: 0 };
  function hideTake(b, list, from = 0, to = list.length) {
    const H = b.hide, B = b.orig || b.blocks, thin = H.thin, mat = B[7 * hideAt.id + 6], seen = H.seen, level = b.level, drop = b.drop, off = b.off, A = hideAt;
    const { id, s, u0, u1, v0, v1, ua, va } = A;
    for (let i = from; i < to; i++) {
      const n = list[i];
      if (n === id || seen[n] === s) continue;
      seen[n] = s;
      if (level[n] >= GONE || drop[n] || off[n]) continue;
      const m = 7 * n;
      if (thin[B[m + 6]] && B[m + 6] !== mat) continue; // (dotted see-through: what is behind it shows; its own kind beside it doesn't)
      const a0 = Math.max(u0, B[m + ua]), a1 = Math.min(u1, B[m + 3 + ua]), c0 = Math.max(v0, B[m + va]), c1 = Math.min(v1, B[m + 3 + va]);
      if (a1 <= a0 || c1 <= c0) continue;
      if (a0 === u0 && a1 === u1 && c0 === v0 && c1 === v1) return true;
      const np = A.np;
      if (np < HIDE_PIECES) { hidePieces[4 * np] = a0; hidePieces[4 * np + 1] = a1; hidePieces[4 * np + 2] = c0; hidePieces[4 * np + 3] = c1; }
      A.np = np + 1;
      A.area += (a1 - a0) * (c1 - c0);
    }
    return false;
  }
  // Whether the face of block `id` on axis k, side ±1, over [u0, u1] ×
  // [v0, v1] (mm, the axes as `face` lays them) is wholly covered by blocks
  // still there, as the plan put them, whose faces touch it from outside.
  const HIDE_PIECES = 32, hidePieces = new Int32Array(4 * HIDE_PIECES);
  function hidden(b, id, k, side, u0, u1, v0, v1) {
    const H = hideIndex(b), B = b.orig || b.blocks;
    const plane = B[7 * id + (side > 0 ? 3 : 0) + k];
    // (the faces looking back at it: the other side's normal)
    const p = H.planes[2 * k + (side > 0 ? 1 : 0)].get(plane);
    if (!p) return false;
    const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1, s = ++H.stamp;
    hideAt.id = id; hideAt.s = s; hideAt.np = 0; hideAt.area = 0;
    hideAt.u0 = u0; hideAt.u1 = u1; hideAt.v0 = v0; hideAt.v1 = v1; hideAt.ua = ua; hideAt.va = va;
    if (p.to - p.from <= HIDE_FEW) return hideTake(b, H.ids, p.from, p.to) || hideSome();
    if (!p.cells) hideCells(B, H.ids, p, k);
    if (p.big.length && hideTake(b, p.big)) return true;
    for (let l = 0; l < HIDE_CELLS.length; l++) {
      const cells = p.cells[l];
      if (!cells) continue;
      const C = HIDE_CELLS[l], cu0 = Math.floor(u0 / C), cu1 = Math.floor((u1 - 1) / C), cv0 = Math.floor(v0 / C), cv1 = Math.floor((v1 - 1) / C);
      for (let cu = cu0; cu <= cu1; cu++) for (let cv = cv0; cv <= cv1; cv++) {
        const list = cells.get(hideKey(cu, cv));
        if (list !== undefined && hideTake(b, list)) return true;
      }
    }
    return hideSome();
  }
  // (hidden's) covered by several: each cell between their edges inside one of them
  function hideSome() {
    const { np, area, u0, u1, v0, v1 } = hideAt;
    if (np < 2 || np > HIDE_PIECES || area < (u1 - u0) * (v1 - v0)) return false;
    const us = [u0, u1], vs = [v0, v1];
    for (let q = 0; q < 4 * np; q += 4) us.push(hidePieces[q], hidePieces[q + 1]), vs.push(hidePieces[q + 2], hidePieces[q + 3]);
    const U = [...new Set(us)].sort((x, y) => x - y), V = [...new Set(vs)].sort((x, y) => x - y);
    for (let i = 0; i + 1 < U.length; i++) {
      const cu = (U[i] + U[i + 1]) / 2;
      if (cu <= u0 || cu >= u1) continue;
      for (let j = 0; j + 1 < V.length; j++) {
        const cv = (V[j] + V[j + 1]) / 2;
        if (cv <= v0 || cv >= v1) continue;
        let inside = false;
        for (let q = 0; q < 4 * np && !inside; q += 4) inside = cu > hidePieces[q] && cu < hidePieces[q + 1] && cv > hidePieces[q + 2] && cv < hidePieces[q + 3];
        if (!inside) return false;
      }
    }
    return true;
  }
  // Every quad uses the same prefix. A worker may omit this array when
  // the page has negotiated a shared element buffer (index === null).
  function quadIndices(faces) {
    const index = new Uint32Array(6 * faces);
    for (let q = 0, i = 0; q < faces; q++) {
      const v = 4 * q;
      index[i++] = v; index[i++] = v + 1; index[i++] = v + 2;
      index[i++] = v; index[i++] = v + 2; index[i++] = v + 3;
    }
    return index;
  }

  // A chunk's faces as they are found (mesh), in arrays that grow: the
  // last number of each kept in place, no lists of numbers to throw away.
  const newChunk = (key) => ({ key, faces: 0, room: 0, big: 0, pos: new Float32Array(0), uv: new Uint16Array(0), info: new Uint8Array(0), block: new Uint32Array(0) });
  function growChunk(c) {
    c.room = Math.max(64, 2 * c.room);
    for (const [k, n] of CORNERS) { const a = new c[k].constructor(n * c.room); a.set(c[k]); c[k] = a; }
  }
  const CORNERS = [["pos", 12], ["uv", 16], ["info", 16], ["block", 4]]; // (numbers a face)
  const SLIVER = 130, SLIVER_LONG = 1300; // mm: a sliver's middle side and its longest, at most
  function mesh(b, opts = {}) {
    const chunks = new Map(), B = b.blocks, g = b.ground, f = b.plan.field;
    const { keys = null, skip = null, only = null, whole = false } = opts;
    const CH = chunkMm(b);
    // (the blocks a gone or fallen block touched, as the plan built them)
    const open = new Set();
    for (const id of b.changedIds || []) {
      if (!(b.level[id] >= GONE || b.drop[id])) continue;
      const o = 7 * id, orig = b.orig || B;
      for (const n of touching(b, [orig[o], orig[o + 1], orig[o + 2], orig[o + 3], orig[o + 4], orig[o + 5]], id)) open.add(n);
    }
    const chunkOf = (id) => {
      const key = only ? "only" : chunkKey(b, id);
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = newChunk(key)));
      return c;
    };
    // a face of block id: axis k, side ±1, its extent on the other axes
    // (lo/hi overrides for a ground side's exposed span on y)
    const face = (id, k, side, ylo, yhi) => {
      const c = chunkOf(id), o = 7 * id, m = B[o + 6], shade = hash(id, 0, 99) & 255;
      const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
      const lu = B[o + ua], hu = B[o + 3 + ua], lv = B[o + va], hv = B[o + 3 + va];
      const v0 = ylo !== undefined ? ylo : lv, v1 = ylo !== undefined ? yhi : hv;
      const plane = side > 0 ? B[o + 3 + k] : B[o + k], w = hu - lu, h = hv - lv;
      // corners counter-clockwise seen from outside
      // ((u × v)·n: −x on an x face, −y on a y face, +z on a z face)
      const flip = k === 2 ? side < 0 : side > 0;
      const base = 4 * c.faces, normal = k * 2 + (side > 0 ? 0 : 1), level = Math.min(3, b.level[id]);
      if (c.faces === c.room) growChunk(c);
      const pos = c.pos, uv = c.uv, info = c.info, block = c.block;
      for (let q = 0; q < 4; q++) {
        const r = flip ? 3 - q : q, cu = r === 1 || r === 2 ? hu : lu, cv = r >= 2 ? v1 : v0;
        const p = 3 * (base + q), t = 4 * (base + q);
        if (k === 0) { pos[p] = plane / 1000; pos[p + 1] = cv / 1000; pos[p + 2] = cu / 1000; }
        else if (k === 1) { pos[p] = cu / 1000; pos[p + 1] = plane / 1000; pos[p + 2] = cv / 1000; }
        else { pos[p] = cu / 1000; pos[p + 1] = cv / 1000; pos[p + 2] = plane / 1000; }
        uv[t] = cu - lu; uv[t + 1] = cv - lv; uv[t + 2] = w; uv[t + 3] = h;
        info[t] = normal; info[t + 1] = m; info[t + 2] = shade; info[t + 3] = level;
        block[base + q] = id;
      }
      c.faces++;
      return base;
    };
    // ground columns (only those of the chunks asked for)
    // (grenades, 2026-12-18: craters) a column's top as it is now (a burst
    // sinks it); a cell a part stands in, once the place has changed, by
    // what is left there (a collar sunk or knocked out shows the ground's
    // side, not a hole into nothing)
    const changed = !!(b.changedIds && b.changedIds.size);
    const cellTop = (i, j) => {
      const nid = g.index[j * g.w + i];
      if (nid >= 0) return b.level[nid] >= GONE ? null : B[7 * nid + 4];
      if (!changed) return null;
      const top = groundAt(b, (g.x0 + (i + 0.5) * g.cell) / 1000, (g.z0 + (j + 0.5) * g.cell) / 1000, Infinity, 0);
      return top === null ? g.bottom : Math.round(top * 1000);
    };
    // (level loading: a face wholly covered by blocks of other parts, or
    // the ground, touching it is not drawn either; not a fallen block's,
    // nor a soft one's or a mechanism's, nor a piece drawn by itself)
    const soft = new Set(b.plan.soft);
    const hides = (id) => !only && !b.drop[id] && !soft.has(B[7 * id + 6]) && !(b.mechOf && b.mechOf[id] >= 0);
    // (the Tower's world, Ed 2026-12-19: "the base appears to be a big stone
    // slab") a floor of the Tower that says so (its `ground-unseen` anchor:
    // the Shellshock wheel) draws no ground: what is under it is the Tower's
    // own, drawn far off by the Vista; the ground is still there to fall on,
    // far below. (The melee hall's floor draws its court and moat.)
    const unseen = !!(b.anchors && b.anchors.get && b.anchors.get("ground-unseen"));
    const column = (i, j) => {
      const id = g.index[j * g.w + i];
      if (unseen || id < 0 || b.level[id] >= GONE) return;
      const o = 7 * id, h = B[o + 4], cull = hides(id);
      if (!(cull && hidden(b, id, 1, 1, B[o], B[o + 3], B[o + 2], B[o + 5]))) face(id, 1, 1);
      for (const [k, side, ni, nj] of [[0, 1, i + 1, j], [0, -1, i - 1, j], [2, 1, i, j + 1], [2, -1, i, j - 1]]) {
        if (ni < 0 || nj < 0 || ni >= g.w || nj >= g.d) continue;
        const nh = cellTop(ni, nj);
        if (nh === null || nh >= h) continue;
        const ylo = Math.max(nh, B[o + 1]);
        if (cull && (k === 0 ? hidden(b, id, k, side, B[o + 2], B[o + 5], ylo, h) : hidden(b, id, k, side, B[o], B[o + 3], ylo, h))) continue;
        face(id, k, side, ylo, h);
      }
    };
    if (only) {
      // (no ground: a piece is the parts' blocks)
    } else if (!keys) {
      for (let j = 0; j < g.d; j++) for (let i = 0; i < g.w; i++) column(i, j);
    } else {
      for (const key of keys) {
        const [cx, cz] = key.split(",").map(Number);
        // (a cell or so either side; each column is checked by its own key)
        const i0 = Math.max(0, Math.floor((cx * CH - g.x0) / g.cell) - 1), i1 = Math.min(g.w - 1, Math.floor(((cx + 1) * CH - g.x0) / g.cell) + 1);
        const j0 = Math.max(0, Math.floor((cz * CH - g.z0) / g.cell) - 1), j1 = Math.min(g.d - 1, Math.floor(((cz + 1) * CH - g.z0) / g.cell) + 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (chunkKey(b, g.index[j * g.w + i]) === key) column(i, j);
      }
    }
    // the parts' blocks
    const partBlock = (id) => {
      if (b.level[id] >= GONE) return;
      if (only ? !only.has(id) : skip && skip.has(id)) return;
      if (!only && b.mechOf && b.mechOf[id] >= 0 && !b.mechLoose[b.mechOf[id]]) return; // (hazards, slice 4: drawn moving, by itself)
      // (`whole`, with `only`: a mechanism's part, drawn by itself, its
      // blocks' faces inside the part left out as the place's are)
      const o = 7 * id, box = b.boxes[b.owner[id]].box, bare = (only && !whole) || b.drop[id] || open.has(id), cull = hides(id);
      for (let k = 0; k < 3; k++) {
        const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
        for (const side of [-1, 1]) {
          const plane = B[o + (side > 0 ? 3 : 0) + k];
          if (!bare && (side > 0 ? plane < box[3 + k] : plane > box[k])) continue; // inside its part
          if (k === 1 && side < 0 && box[1] <= 0 && !b.drop[id] && !only && !b.plan.parts[b.boxes[b.owner[id]].part].ceiling) continue; // its bottom, on or in the ground (not a cellar's ceiling)
          if (k !== 1 && (side > 0 ? plane >= f[3 + k] : plane <= f[k])) continue; // out past the field
          if (cull && hidden(b, id, k, side, B[o + ua], B[o + 3 + ua], B[o + va], B[o + 3 + va])) continue; // covered by its neighbours
          face(id, k, side);
        }
      }
    };
    if (keys && !only) {
      const by = chunkBlocks(b);
      for (const key of keys) for (const id of by.get(key) || []) partBlock(id);
    } else if (only) {
      for (const id of [...only].sort((x, y) => x - y)) if (id >= b.groundCount) partBlock(id);
    } else {
      for (let id = b.groundCount; id < b.count; id++) partBlock(id);
    }
    // (weather, slice 1) the drainage grates: iron bars across each, laid
    // on the floor there and standing GRATE_UP proud of it (not blocks:
    // their faces carry block number `count`, which no paint has); none
    // over the water's basins
    if (!only) {
      const iron = b.plan.materials.findIndex((m) => m.name === "iron");
      for (const g of iron >= 0 ? b.plan.grates || [] : []) {
        const [gx0, gz0, gx1, gz1] = g.at, alongX = gx1 - gx0 >= gz1 - gz0;
        const len = alongX ? gx1 - gx0 : gz1 - gz0;
        for (let a = GRATE_PITCH / 2; a + GRATE_BAR / 2 <= len; a += GRATE_PITCH) {
          const box = alongX ? [gx0 + a - GRATE_BAR / 2, 0, gz0, gx0 + a + GRATE_BAR / 2, 0, gz1] : [gx0, 0, gz0 + a - GRATE_BAR / 2, gx1, 0, gz0 + a + GRATE_BAR / 2];
          const mx = (box[0] + box[3]) / 2000, mz = (box[2] + box[5]) / 2000;
          if ((b.plan.basins || []).some((w) => mx * 1000 >= w.at[0] && mx * 1000 < w.at[2] && mz * 1000 >= w.at[1] && mz * 1000 < w.at[3])) continue;
          const top = groundAt(b, mx, mz, GRATE_REACH);
          if (top === null) continue;
          box[1] = Math.round(top * 1000) - GRATE_UP;
          box[4] = Math.round(top * 1000) + GRATE_UP;
          const key = `${Math.floor(box[0] / CH)},${Math.floor(box[2] / CH)}`;
          if (keys && !keys.has(key)) continue;
          let c = chunks.get(key);
          if (!c) chunks.set(key, (c = newChunk(key)));
          const shade = hash(Math.round(box[0]), Math.round(box[2]), 98) & 255;
          for (const [k, side] of [[1, 1], [alongX ? 0 : 2, 1], [alongX ? 0 : 2, -1]]) {
            const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
            const lo = [box[0], box[1], box[2]], hi = [box[3], box[4], box[5]];
            const plane = side > 0 ? hi[k] : lo[k], w = hi[ua] - lo[ua], h = hi[va] - lo[va];
            let corners = [[lo[ua], lo[va]], [hi[ua], lo[va]], [hi[ua], hi[va]], [lo[ua], hi[va]]];
            if (k === 2 ? side < 0 : side > 0) corners = corners.reverse();
            if (c.faces === c.room) growChunk(c);
            corners.forEach(([cu, cv], q) => {
              const p = [0, 0, 0], n = 4 * c.faces + q;
              p[k] = plane; p[ua] = cu; p[va] = cv;
              c.pos.set([p[0] / 1000, p[1] / 1000, p[2] / 1000], 3 * n);
              c.uv.set([cu - lo[ua], cv - lo[va], w, h], 4 * n);
              c.info.set([k * 2 + (side > 0 ? 0 : 1), iron, shade, 0], 4 * n);
              c.block[n] = b.count;
            });
            c.faces++;
          }
        }
      }
    }
    const out = [];
    // (the worn wheel, 2026-12-23) the slivers' faces last (weeds, railings'
    // bars, a statue's finest boxes): the renderer leaves them out of a
    // chunk far off, where they are a pixel or two (`big`: the faces before)
    const small = (id) => {
      if (id >= b.count) return false; // (a grate's bar)
      const o = 7 * id, x = B[o + 3] - B[o], y = B[o + 4] - B[o + 1], z = B[o + 5] - B[o + 2], most = Math.max(x, y, z);
      return most <= SLIVER_LONG && x + y + z - most - Math.min(x, y, z) <= SLIVER;
    };
    for (const c of chunks.values()) {
      const n = c.faces, m = { key: c.key, pos: null, uv: null, info: null, block: null, index: opts.sharedQuads ? null : quadIndices(n), faces: n, big: undefined };
      let from = null; // the faces in the order they are sent, where that is not as they lie
      if (!only) {
        const last = new Uint8Array(n);
        let big = 0, mixed = false;
        for (let q = 0; q < n; q++) { if (small(c.block[4 * q])) last[q] = 1; else { if (big < q) mixed = true; big++; } }
        m.big = big;
        if (mixed) {
          from = new Uint32Array(n);
          for (let q = 0, i = 0, j = big; q < n; q++) from[last[q] ? j++ : i++] = q;
        }
      }
      for (const [k, w] of CORNERS) {
        const a = c[k];
        if (!from) { m[k] = a.slice(0, w * n); continue; }
        const out = (m[k] = new a.constructor(w * n));
        for (let q = 0, i = 0; q < n; q++) for (let j = w * from[q], e = j + w; j < e; j++) out[i++] = a[j];
      }
      out.push(m);
    }
    // (a chunk asked for with nothing left in it: empty, so its old faces go)
    if (keys && !only) for (const key of keys) if (!chunks.has(key)) out.push({ key, pos: new Float32Array(0), uv: new Uint16Array(0), info: new Uint8Array(0), block: new Uint32Array(0), index: new Uint32Array(0), faces: 0 });
    return out;
  }

  // (load in the background) Place.later(text) → task: the plan parsed and
  // built a slice at a time. task.step(ms) runs it on for about `ms` and
  // says whether it is done; then task.value is the built place (as
  // build(parse(text))), or task.error what stopped it; task.ms the time
  // it took in all.
  function later(text) {
    const task = { done: false, value: null, error: null, ms: 0 };
    const g = (function* () { const plan = yield* parseSteps(text); return yield* buildSteps(plan); })();
    task.step = (ms) => {
      if (task.done) return true;
      const t0 = performance.now();
      try {
        for (;;) {
          const r = g.next();
          if (r.done) { task.done = true; task.value = r.value; break; }
          if (performance.now() - t0 >= ms) break;
        }
      } catch (e) { task.done = true; task.error = e; }
      task.ms += performance.now() - t0;
      return task.done;
    };
    return task;
  }

  // (load in the background) A mesh's chunk packed as the renderer uploads
  // it (render.js's uploadChunk): `data` 28 bytes a corner (position, 3
  // floats; uv, 4 u16; info, 4 u8; block, u32), its `index`, and its bounds
  // (`lo`, `hi`, m). Done by the place's worker (place-worker.js) for a
  // new place, so the page only hands the buffers to the GPU.
  function pack(m) {
    const n = m.pos.length / 3, data = new ArrayBuffer(28 * n), f = new Float32Array(data), u = new Uint16Array(data), b = new Uint8Array(data), w = new Uint32Array(data);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = m.pos[3 * i + k];
        f[7 * i + k] = v;
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
      for (let k = 0; k < 4; k++) u[14 * i + 6 + k] = m.uv[4 * i + k];
      for (let k = 0; k < 4; k++) b[28 * i + 20 + k] = m.info[4 * i + k];
      w[7 * i + 6] = m.block ? m.block[i] : 0;
    }
    return { key: m.key, data, index: m.index, faces: m.faces, big: m.big, lo, hi };
  }

  // One frame of worker results, including the first. Keep both upload
  // bytes and the number of buffer allocations bounded. A single oversized
  // mesh (e.g. lod=0) must still make progress. Discard obsolete pieces of
  // a column redrawn locally, even if earlier pieces already reached WebGL.
  function takeChunks(came, local, maxFaces, maxChunks) {
    const up = [];
    let faces = 0, i = 0;
    for (; i < came.length; i++) {
      const c = came[i];
      if (local.has(c.key)) continue;
      if (up.length && (up.length >= maxChunks || faces + c.faces > maxFaces)) break;
      up.push(c);
      faces += c.faces;
    }
    came.splice(0, i);
    return up;
  }

  // ---- the old room ----
  const FLAT_TEXT = [
    "plan 0",
    "field -12000 -1500 -12000 12000 12000 12000",
    "material floor earth earth 87 92 102 0 1600",
    "material wall stone ashlar 115 120 140 0 2500",
    "ground 250 -1500 4000 0 1 floor floor 4000 0",
    "box wall-s wall -14000 -1500 -14000 14000 4000 -12000 2000 500 2000 0 0",
    "box wall-n wall -14000 -1500 12000 14000 4000 14000 2000 500 2000 0 0",
    "box wall-w wall -14000 -1500 -12000 -12000 4000 12000 2000 500 2000 0 0",
    "box wall-e wall 12000 -1500 -12000 14000 4000 12000 2000 500 2000 0 0",
    "anchor player 0 0 -4000 3142",
    "anchor clone 0 0 4000 0",
    "anchor rack 0 0 -12000 0",
    "anchor stand -12000 0 -4000 0",
  ].join("\n");
  let flatBuilt = null;
  const flat = () => flatBuilt || (flatBuilt = build(parse(FLAT_TEXT)));
  let now = null;
  const current = () => now || flat();
  // (what is laid out by the place, Rack and Stand, follows it: `listen`)
  const listeners = [];
  const listen = (f) => { listeners.push(f); };
  function use(b) {
    now = b;
    for (const f of listeners) f(current());
  }

  return {
    Q, COL, CLASSES, PATTERNS, thinOf, SKIN, NEAR, FLAT_TEXT, GONE, MECH_KINDS, USE_ACTIONS, hingeOpen, raise, setOff,
    hash, noise, tile, parse, boxesOf, build, later, flat, current, use, listen, mesh, hideRest, CHUNK,
    near, nearGround, hits, free, FREE_REACH, groundAt, topAt, faceAt, footing, climbAt, enter, segment, ray, pen, penAmong, outPoint, anchor, material, classOf, matterOf,
    apply, stirrings, follow, chunkKey, chunkMm, touching, redraw, pack, takeChunks, quadIndices,
  };
})();
