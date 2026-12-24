// Voxel sets: the voxels of one body, keyed by part and signed 8-bit grid
// coordinates, and the filter that keeps only those a camera could see, with
// a smooth normal and an ambient-occlusion value for each.
window.Voxels = (() => {
  // Tissue index (0 Skin ... 11 EyeRight, 12 Artery) to [r, g, b]. An eye is
  // near-black with a warm tint, on every face. An artery (a relabelled muscle
  // cell, seen only in a cut) is drawn as the muscle it is for now: a colour
  // of its own would move the pinned look (bruise.test.mjs) and waits for
  // the owner's word.
  const COLORS = [
    [222, 184, 150], [240, 220, 130], [170, 50, 50], [240, 238, 225], [250, 230, 60],
    [200, 170, 215], [120, 10, 20], [220, 130, 140], [150, 100, 70], [140, 145, 155],
    [142, 112, 90], [142, 112, 90], // the eyes: the skin's colour, shaded darker
    [170, 50, 50], // an artery: Muscle's colour
    // (slice 4) the gut's organs, drawn as the gut they were carved from
    // for now: colours of their own would move the pinned look in
    // bruise.test.mjs (it shows some of the gut), as an artery's would
    [150, 100, 70], [150, 100, 70], [150, 100, 70], [150, 100, 70],
    // (cords) a tendon, pale silvery sinew; the feeling nerve, the nerve's
    [214, 206, 186], [250, 230, 60],
  ];
  const SKIN = 0, CRUSHED = 1;
  // (hazards, slice 3) a charred voxel (burnt skin, fat or muscle): drawn
  // mixed CHAR_MIX of the way toward CHAR, blackened and dull
  const CHARRED = 2, CHAR = [34, 26, 22], CHAR_MIX = 0.85;
  const EYE_LEFT = 10, EYE_RIGHT = 11;
  const isEye = (tissue) => tissue === EYE_LEFT || tissue === EYE_RIGHT;
  const NEIGHBOURS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const REACH = 2; // smooth normals and AO look at the 5×5×5 cells around a voxel
  const CAP_REACH = 3; // caps further than this (Chebyshev) from the surface are skipped
  // At reach 2 each x row fits in five bits. Tabulate the number of
  // solids and their contribution to the normal (minus their offsets).
  const WIDTH = 2 * REACH + 1, ROWS = WIDTH * WIDTH;
  const countBits = new Uint8Array(1 << WIDTH), towardX = new Int8Array(1 << WIDTH);
  for (let mask = 1; mask < countBits.length; mask++) {
    for (let k = 0; k < WIDTH; k++) if (mask & (1 << k)) {
      countBits[mask]++;
      towardX[mask] += REACH - k;
    }
  }
  const AO_FLOOR = 0.3; // ao = 255 × (floor + (1 − floor) × open fraction)
  // (creatures, slice 3) the ao a glowing voxel is given: never an ao the
  // floor allows, so the voxel shader knows it (render.js: unlit)
  const GLOW = 0;
  // Skin near a cut: mixed toward SORE by SORE_MIX[d − 1] at Chebyshev
  // distance d (1..3) from a cut face (a non-skin voxel with an open face).
  const SORE = [115, 26, 26], SORE_MIX = [0.6, 0.4, 0.2];
  // A bruise (the `mark` of an intact Skin or Fat voxel, 1..3): its colour
  // mixed toward BRUISE[level − 1] by BRUISE_MIX[level − 1]. Blue-purple, so
  // it is never read as blood paint or the sore red near a cut (level 1, a
  // cool reddening, stays at least 40 away from every sore tint).
  const BRUISE = [[120, 80, 140], [95, 40, 85], [45, 25, 55]], BRUISE_MIX = [0.5, 0.7, 0.85];
  const FAT = 1;
  // Blood, slice 1: the ashen grey a bloodless skin goes toward.
  const PALE = [196, 190, 182];
  // (weather, slice 6) the colour a cold body's skin goes toward (pale,
  // blue-grey), and how much more of it each part takes: the hands,
  // fingers, feet and face first (by Doll's part order)
  const COLD_RGB = [168, 180, 204];
  const COLD_PART = [0.9, 0.5, 0.35, 0.35, 0.4, 0.55, 1, 1, 0.4, 0.55, 1, 1, 0.4, 1, 0.4, 1];
  // Blood, slice 2: a band's cream, and stained while it bleeds through.
  const BAND = [236, 226, 200], BAND_STAINED = [176, 52, 48];
  // Dents, in sixteenths of a voxel along the instance's `pushes`: a crushed
  // voxel along its dent direction (its `mark`, see dentStep), intact skin
  // over crushed tissue inward along its normal (and darkened by OVER_DARK).
  const DENT_PUSH = 5, OVER_PUSH = 3, OVER_DARK = 0.85;
  // Stats and builds, slice 1b: a body's look (Voxels.look from its
  // figures) shades its own sculpted surface, drawing only. `define`
  // (0..1, more muscle and less fat) lights the skin over the bellies of
  // its muscle groups and darkens it in the grooves between them, by how
  // much of the 5×5×5 cells round a voxel are solid (a flat skin half; a
  // belly fewer, a groove more): × (1 + DEFINE_GAIN × define × (½ − fill)
  // × 2). `gaunt` (0..1, very little muscle and fat) shows the bone where
  // it lies close under the skin (ribs, collarbones, elbows, knees): a skin
  // voxel with Bone one or two cells in along −normal is mixed toward
  // BONE_SHOW by gaunt × BONE_MIX[depth − 1], and its neighbours a little
  // darker beside it by the same groove rule. A default body (look absent
  // or both 0) is drawn exactly as before.
  // Stats and builds, slice 4: scar. An intact skin or fat voxel whose
  // mark has the SCAR bit (the server's schema::SCAR, 0x40) grew back
  // where the body was cut: drawn SCAR_RGB, paler and pinker than skin,
  // in place of its tissue's colour and without the body's shading (no
  // definition, no bone showing through); a bruise on it still shows, its
  // level the mark's low bits. Everything else about it is its tissue's.
  const SCAR = 0x40, SCAR_RGB = [238, 200, 192];
  const isScar = (v) => !!v && (v.tissue === SKIN || v.tissue === FAT) && v.state !== CRUSHED && !v.rgb && (v.mark & SCAR) !== 0;
  const BONE = 3, DEFINE_GAIN = 0.55, BONE_SHOW = [236, 214, 186], BONE_MIX = [0.55, 0.3];
  // A body's look from its figures (the server's figures frame, per mille):
  // define = 0.6 m + 0.4 f held to 0..1, m = ln(muscle/1000)/ln(11) (0 at
  // the default, 1 at the herculean body), f = (1000 − fat)/1000; gaunt =
  // lowMuscle × lowFat, lowMuscle = −ln(muscle/1000)/ln(1000/300) and
  // lowFat = (1000 − fat)/950, each held to 0..1 (1 and 1 for the
  // emaciated body). Both exactly 0 for the default body (or none).
  function look(fig) {
    if (!fig) return null;
    const muscle = Number(fig.muscle) > 0 ? Number(fig.muscle) : 1000, fat = Number.isFinite(Number(fig.fat)) ? Number(fig.fat) : 1000;
    if (muscle === 1000 && fat === 1000) return null;
    const c01 = (v) => Math.min(1, Math.max(0, v));
    const m = Math.log(muscle / 1000) / Math.log(11), f = (1000 - fat) / 1000;
    const define = c01(0.6 * m + 0.4 * f);
    const gaunt = c01(-Math.log(muscle / 1000) / Math.log(1000 / 300)) * c01((1000 - fat) / 950);
    return define > 0 || gaunt > 0 ? { define, gaunt } : null;
  }
  // The 26 neighbour steps, each with its unit direction.
  const STEPS = [];
  for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    if (x || y || z) STEPS.push({ step: [x, y, z], unit: [x, y, z].map((c) => c / Math.hypot(x, y, z)) });
  }

  // The neighbour step (dx, dy, dz) of dent code 1..26, in the voxel's own
  // bone frame (as game/src/strike.rs `dent_step`): v = (dx+1) + 3(dy+1) +
  // 9(dz+1), the code v + 1 below the centre (13) and v above it; null for 0
  // (no direction) and anything else.
  function dentStep(code) {
    if (!(Number.isInteger(code) && code >= 1 && code <= 26)) return null;
    const v = code <= 13 ? code - 1 : code;
    return [(v % 3) - 1, (Math.floor(v / 3) % 3) - 1, Math.floor(v / 9) - 1];
  }
  // The dent code of a neighbour step (each −1..1, not all 0); 0 otherwise.
  function dentCode(dx, dy, dz) {
    if (![dx, dy, dz].every((c) => c === -1 || c === 0 || c === 1) || !(dx || dy || dz)) return 0;
    const v = dx + 1 + 3 * (dy + 1) + 9 * (dz + 1);
    return v < 13 ? v + 1 : v;
  }

  // part u8 and three i8 coordinates packed into one number.
  const i8 = (c) => Number.isInteger(c) && c >= -128 && c <= 127;
  function key(part, x, y, z) {
    if (!(Number.isInteger(part) && part >= 0 && part < 256 && i8(x) && i8(y) && i8(z))) {
      throw new Error(`voxel part ${part} at ${x},${y},${z} is out of range (part 0..255, cells -128..127)`);
    }
    return ((part * 256 + x + 128) * 256 + y + 128) * 256 + z + 128;
  }
  const create = () => ({ voxels: new Map(), dirty: false });

  // `rgb` (optional, [r, g, b], or null) colours the voxel instead of its
  // tissue: for client-made models such as the weapons. `mark` is the
  // record's mark byte (0 when not given), kept on the voxel.
  function put(set, part, x, y, z, tissue, state, rgb, mark = 0) {
    const v = { part, x, y, z, tissue, state, mark };
    if (rgb) v.rgb = rgb;
    const k = key(part, x, y, z);
    set.voxels.set(k, v);
    set.dirty = true;
    if (set.log) set.log.push(k); // (performance pass, slice 5: the keys changed, for Dressing)
  }

  function remove(set, part, x, y, z) {
    const k = key(part, x, y, z);
    set.voxels.delete(k);
    set.dirty = true;
    if (set.log) set.log.push(k);
  }

  // Rest-pose origin of each part in body space, in whole voxels: the sum of
  // the pivots (millimetres, relative to the parent's pivot) from the root
  // down. `parts` is the `anatomy` list; `parent` is an id, an index or null.
  // The root's pivot may sit a fraction of a voxel off the grid (the server
  // lifts the body so the soles rest on the floor); that remainder is shared
  // by every part, so it is dropped. Throws unless there is exactly one root
  // and every other pivot is a whole number of voxels.
  function origins(parts, voxelMm) {
    const byId = new Map(parts.map((p, i) => [p.id, i]));
    const roots = parts.filter((p) => p.parent === null || p.parent === undefined);
    if (roots.length !== 1) throw new Error(`anatomy has ${roots.length} root parts, not 1`);
    const lift = roots[0].pivot.map((mm) => ((mm % voxelMm) + voxelMm) % voxelMm);
    const out = new Array(parts.length), visiting = new Set();
    const at = (i) => {
      if (out[i]) return out[i];
      const p = parts[i];
      if (visiting.has(i)) throw new Error(`part ${p.id}: its parents form a cycle`);
      visiting.add(i);
      const isRoot = p === roots[0];
      const cells = p.pivot.map((mm, axis) => {
        const c = (isRoot ? mm - lift[axis] : mm) / voxelMm;
        if (!Number.isFinite(c) || Math.abs(c - Math.round(c)) > 1e-6) {
          throw new Error(`part ${p.id}: pivot ${p.pivot} mm is off the ${voxelMm} mm grid`);
        }
        return Math.round(c);
      });
      let base = [0, 0, 0];
      if (p.parent !== null && p.parent !== undefined) {
        const ix = typeof p.parent === "number" ? p.parent : byId.get(p.parent);
        if (ix === undefined || !parts[ix]) throw new Error(`part ${p.id}: unknown parent ${JSON.stringify(p.parent)}`);
        base = at(ix);
      }
      return (out[i] = [base[0] + cells[0], base[1] + cells[1], base[2] + cells[2]]);
    };
    parts.forEach((_, i) => at(i));
    return out;
  }

  // The voxels a camera could see, as instance arrays: parts, positions
  // (part cells), colors, normals (smooth, ×127, in the part's rest frame),
  // ao (0 = deep crease .. 255 = open) and pushes (a dent: the cube's offset
  // from its cell in sixteenths of a voxel, part frame; 0 when not dented).
  // Colours: the tissue's, a bruise mixed in (intact Skin and Fat by their
  // mark), the sore red near a cut, halved when crushed; intact skin over
  // crushed tissue (one step inward along its normal) a further OVER_DARK. With `origins` (from `origins`),
  // parts are placed in rest-pose body space and hide each other; voxels on
  // a cut between parts that a rotating limb could reveal come last, as
  // `caps` instances. Without it each part stands alone (and caps is 0).
  //
  // Skinning: `bones` (first bone), `bones2` (second bone) and `weights`
  // (weight of the second, × 255). Without `skin` the bone is the part and
  // the weight 0. `skin` (from Rig.skin) is { parent, radius, splits }: per
  // bone its parent bone (-1 for the root) and the blend radius in voxels of
  // the joint between them; each split { part, bone, below, above? } gives
  // `bone` that part's voxels whose cell y is below `below` (and above
  // `above`, when given: a break's run of rows, Rig.breakSkin; `where`, when
  // given, a test the voxel must pass too: a beast's jaw, Rig.jawSkin). With origins, a voxel
  // of bone P within the radius of a joint to bone Q (parent or child) is in
  // the joint's band: k, its breadth-first distance in voxels to the nearest
  // voxel of Q, walking through P's voxels, is at most the radius. The band
  // goes half-way with Q (w 0.5, from both sides the same half-way turn), so
  // it moves as one solid block between two others: each keeps its own grid,
  // no cube is stretched. A radius of 0: no band, the two parts meet at a
  // hard cut. The first joint to reach a voxel has it. Caps go the same way.
  // Clears `dirty`.
  // `wear` (optional): { parts (a Set of part indices), rgb, mix }: the skin
  // of those parts mixed toward `rgb` by `mix` first (gloves on the hands).
  // `look` (optional, Voxels.look's): the body's shading (see BONE).
  // (creatures, slice 1b) `look.palette` (Creature.palette's: a colour per
  // tissue) draws the body in its kind's colours, `look.scar` its scar's;
  // without them it is drawn in COLORS and SCAR_RGB, exactly as before.
  // (creatures, slice 2) `look.sore` false: no sore red by its cuts (the
  // undead's dead flesh does not redden).
  // (creatures, slice 3) `look.glow` (a list of tissue indices): an intact
  // voxel of one glows, its colour as the palette has it, unlit by the
  // light and the creases (its ao GLOW, below AO_FLOOR's least, so the
  // voxel shader draws it at its own colour): the skeleton's core and the
  // lights in its sockets. A crushed one is drawn as any crushed voxel.
  // (weather, slice 6) `look.cold` (0..1): the skin toward a pale
  // blue-grey, the hands, feet and face the most.
  // (creatures 6) `look.under` (a voxel set, posed by the same origins):
  // its voxels count as solid for the normals and the creases, never
  // drawn: an automaton's flush shell is shaded as the surface of the body
  // under it, not as a thin skin of its own.
  // (body cosmetics) `look.paint` (a Map, Voxels.key → [r, g, b]): an
  // intact skin voxel of the set drawn in that colour, as armour's colour
  // is (tight hair and stubble on the scalp, Groom.fit); armour's own
  // colour (the voxel's rgb) wins over it.
  // (performance pass, slice 5; cheap wounds) `cache` (optional,
  // Voxels.cache()'s, kept with the set): the body as last built, so only
  // what lies near a voxel added, removed or changed since is worked out
  // again (`mended`). The output is the same, array for array, with `masks`
  // (Render's faceMasks, already worked out) and `at` (a voxel's key → its
  // instance, undefined when not shown) beside it. Bodies only (with
  // `origins`, no `wear` nor `under`); anything else ignores it.
  function exposed(set, origins, skin, wear, look, cache) {
    const L = shading(look, wear);
    const all = Array.from(set.voxels.values());
    if (cache && origins && !wear && !(look && look.under && look.under.voxels)) {
      if (all.length) { set.dirty = false; return mended(cache, set, all, origins, skin, L); }
      forget(cache);
    }
    let groups = [all];
    if (!origins) {
      const byPart = new Map();
      for (const v of all) {
        if (!byPart.has(v.part)) byPart.set(v.part, []);
        byPart.get(v.part).push(v);
      }
      groups = Array.from(byPart.values());
    }
    const shown = [], caps = [];
    const under = look && look.under && look.under.voxels && origins ? look.under : null;
    for (const group of groups) surface(group, origins, skin, shown, caps, L.tone, under);
    const out = shown.concat(caps), n = out.length;
    const to = instances(n), bones = new Uint8Array(n), bones2 = new Uint8Array(n), weights = new Uint8Array(n);
    out.forEach((s, i) => {
      bones[i] = s.bone; bones2[i] = s.bone2; weights[i] = Math.round(s.w * 255);
      bake(to, i, s.voxel, s, L);
    });
    set.dirty = false;
    // (slice 5) with origins: per voxel of the set, in its order (Cut.rigid's),
    // its instance here, −1 when not drawn on the surface (a cap counts as not)
    let instance;
    if (origins) {
      instance = new Int32Array(all.length).fill(-1);
      for (let i = 0; i < shown.length; i++) instance[shown[i].i] = i;
    }
    return { count: n, caps: caps.length, ...to, bones, bones2, weights, instance };
  }

  // Several bodies' `exposed` as one body's (the street's people: one call
  // to draw each). For drawing alone: it says of no voxel where it is drawn.
  function joined(list) {
    const n = list.reduce((k, e) => k + e.count, 0), out = { count: n, caps: 0 };
    for (const key of Object.keys(list[0])) {
      const a = list[0][key];
      if (key === "instance" || !ArrayBuffer.isView(a)) continue;
      const each = a.length / list[0].count, to = (out[key] = new a.constructor(each * n));
      let at = 0;
      for (const e of list) { to.set(e[key], at); at += e[key].length; }
    }
    return out;
  }

  // The arrays of `n` instances that `bake` fills.
  const instances = (n) => ({
    parts: new Uint8Array(n), positions: new Int8Array(3 * n), colors: new Uint8Array(3 * n), normals: new Int8Array(3 * n), ao: new Uint8Array(n), pushes: new Int8Array(3 * n),
    // (performance pass, slice 2) the skin the look mixes on the graphics
    // card (Render.setLook): its colour before the pallor, the cold and the
    // bands, and what comes after them (its code: SHADE's, below)
    pre: new Float32Array(3 * n), codes: new Uint8Array(n),
  });
  // What `look` and `wear` (exposed's) make of a body's colours.
  const shading = (look, wear) => ({
    wear, colours: (look && look.palette) || COLORS, scarRgb: (look && look.scar) || SCAR_RGB,
    glows: look && Array.isArray(look.glow) && look.glow.length ? look.glow : null,
    soreOff: !!look && look.sore === false,
    tone: look && (look.define > 0 || look.gaunt > 0) ? look : null,
    pale: look && look.pale > 0 ? Math.min(1, look.pale) : 0,
    cold: look && look.cold > 0 ? Math.min(1, look.cold) : 0,
    bands: look && Array.isArray(look.bands) && look.bands.length ? look.bands : null,
    painted: look && look.paint && look.paint.size ? look.paint : null,
  });
  // Instance `i` of `to` (instances'): voxel `v0` as `s` found it ({ cap,
  // normal, ao, sore, over, tone }) in the look `L` (shading's).
  function bake(to, i, v0, s, L) {
    const { parts, positions, colors, normals, ao, pushes, pre, codes } = to;
    const { wear, colours, scarRgb, glows, soreOff, pale, cold, bands, painted } = L;
    pre[3 * i] = pre[3 * i + 1] = pre[3 * i + 2] = 0;
    pushes[3 * i] = pushes[3 * i + 1] = pushes[3 * i + 2] = 0;
    codes[i] = 0;
    // (body cosmetics: a painted skin voxel is drawn as a coloured one)
    const paintRgb = painted && !s.cap && !v0.rgb && v0.tissue === SKIN && v0.state !== CRUSHED ? painted.get(key(v0.part, v0.x, v0.y, v0.z)) : undefined;
    const v = paintRgb ? { ...v0, rgb: paintRgb } : v0;
    parts[i] = v.part;
    positions[3 * i] = v.x; positions[3 * i + 1] = v.y; positions[3 * i + 2] = v.z;
    // A cap has a neighbouring part across the joint, so it never shows its
    // inside and wears skin. A voxel whose neighbour is gone is open, not a
    // cap, and shows its own tissue: that is a cut face.
    let rgb = (s.cap ? colours[SKIN] : v.rgb || colours[v.tissue]) || colours[SKIN];
    if (!s.cap && isScar(v)) rgb = scarRgb;
    else if (s.tone) rgb = toned(rgb, s.tone);
    if (wear && !v.rgb && (s.cap || v.tissue === SKIN) && wear.parts.has(v.part)) rgb = rgb.map((k, c) => k + (wear.rgb[c] - k) * wear.mix);
    const sore = s.sore && !soreOff ? SORE_MIX[s.sore - 1] : 0;
    const level = bruiseOf(v, s.cap), bruise = level ? BRUISE[level - 1] : null, b = level ? BRUISE_MIX[level - 1] : 0;
    if (!v.rgb && (s.cap || v.tissue === SKIN)) {
      for (let c = 0; c < 3; c++) pre[3 * i + c] = rgb[c];
      const op = v.state === CRUSHED ? 1 : v.state === CHARRED ? 2 : s.over ? 3 : 0;
      codes[i] = 1 | (level << 1) | ((sore ? s.sore : 0) << 3) | (op << 5);
    }
    // (blood, slice 1) a body short of blood pales: its skin toward PALE
    // by `look.pale` (0..1, Stage.pallor), never a meter, only the skin
    if (pale > 0 && !v.rgb && (s.cap || v.tissue === SKIN)) rgb = rgb.map((k, c) => k + (PALE[c] - k) * pale);
    // (weather, slice 6) a cold body's skin toward a pale blue-grey by
    // `look.cold` (0..1, Cold.look), its hands, feet and face the most
    if (cold > 0 && !v.rgb && (s.cap || v.tissue === SKIN)) { const m = 0.7 * cold * (COLD_PART[v.part] ?? 0.5); rgb = rgb.map((k, c) => k + (COLD_RGB[c] - k) * m); }
    // (blood, slice 2) a band: the skin of its part at its rows cream,
    // reddened while the wound under it still drains (`look.bands`)
    if (bands && !v.rgb && (s.cap || v.tissue === SKIN)) {
      const b = bands.find((b) => b.part === v.part && Math.abs(b.y - v.y) <= 1);
      if (b) rgb = b.red ? BAND_STAINED : BAND;
    }
    for (let c = 0; c < 3; c++) {
      const base = bruise ? rgb[c] + (bruise[c] - rgb[c]) * b : rgb[c];
      let k = Math.round(base + (SORE[c] - base) * sore);
      if (v.state === CRUSHED) k >>= 1;
      else if (v.state === CHARRED) k = Math.round(k + (CHAR[c] - k) * CHAR_MIX);
      else if (s.over) k = Math.round(k * OVER_DARK);
      colors[3 * i + c] = k;
      normals[3 * i + c] = Math.round(s.normal[c] * 127);
    }
    ao[i] = glows && !s.cap && v.state !== CRUSHED && glows.includes(v.tissue) ? GLOW : s.ao;
    const dent = v.state === CRUSHED ? dentStep(v.mark) : null;
    if (dent) {
      const len = Math.hypot(dent[0], dent[1], dent[2]);
      for (let c = 0; c < 3; c++) pushes[3 * i + c] = Math.round((DENT_PUSH * dent[c]) / len);
    } else if (s.over) {
      for (let c = 0; c < 3; c++) pushes[3 * i + c] = Math.round(-OVER_PUSH * s.normal[c]);
    }
  }

  // (performance pass, slice 1) For the bots' host, which draws nothing:
  // each voxel of `set`, in the set's order, → its index among the shown
  // (not cap) voxels `exposed(set, origins, ...)` gives, or −1 where it is
  // not shown: the same groups, grid and open faces as `surface`, with no
  // shading. Throws where exposed throws (a part with no origin); clears
  // `dirty`, as exposed does.
  function shownIndex(set, origins) {
    const all = Array.from(set.voxels.values());
    let groups = [all];
    if (!origins) {
      const byPart = new Map();
      for (const v of all) {
        if (!byPart.has(v.part)) byPart.set(v.part, []);
        byPart.get(v.part).push(v);
      }
      groups = Array.from(byPart.values());
    }
    const order = new Map();
    all.forEach((v, i) => order.set(v, i));
    const out = new Int32Array(all.length).fill(-1);
    let k = 0;
    for (const group of groups) {
      const open = openFaces(group, origins);
      for (let i = 0; i < group.length; i++) if (open[i]) out[order.get(group[i])] = k++;
    }
    set.dirty = false;
    return out;
  }
  // `surface`'s grid and its open test alone: per voxel of `group`, 1 if
  // a face of it is open.
  function openFaces(group, origins) {
    const n = group.length, open = new Uint8Array(n);
    if (n === 0) return open;
    const PAD = CAP_REACH;
    const bx = new Int32Array(n), by = new Int32Array(n), bz = new Int32Array(n);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    group.forEach((v, i) => {
      const o = origins ? origins[v.part] : [0, 0, 0];
      if (!o) throw new Error(`voxel part ${v.part} has no rest-pose origin (${origins.length} parts)`);
      bx[i] = v.x + o[0]; by[i] = v.y + o[1]; bz[i] = v.z + o[2];
      x0 = Math.min(x0, bx[i]); y0 = Math.min(y0, by[i]); z0 = Math.min(z0, bz[i]);
      x1 = Math.max(x1, bx[i]); y1 = Math.max(y1, by[i]); z1 = Math.max(z1, bz[i]);
    });
    const sx = x1 - x0 + 1 + 2 * PAD, sy = y1 - y0 + 1 + 2 * PAD, sz = z1 - z0 + 1 + 2 * PAD;
    const grid = new Int32Array(sx * sy * sz), cell = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      cell[i] = bx[i] - x0 + PAD + sx * (by[i] - y0 + PAD + sy * (bz[i] - z0 + PAD));
      grid[cell[i]] = i + 1;
    }
    const faces = NEIGHBOURS.map(([x, y, z]) => x + sx * (y + sy * z));
    for (let i = 0; i < n; i++) for (const d of faces) if (grid[cell[i] + d] === 0) open[i] = 1;
    return open;
  }

  // A skin colour shaded by `t` ({ lit: −1..1 scaled, bone: 0..1 }).
  function toned(rgb, t) {
    const k = 1 + t.lit;
    return rgb.map((c, i) => Math.min(255, Math.max(0, c * k + (BONE_SHOW[i] - c * k) * t.bone)));
  }

  // The bruise level (1..3) voxel `v` shows, or 0: an intact Skin or Fat
  // voxel's mark, never a cap's or a model's.
  function bruiseOf(v, cap) {
    if (cap || v.rgb || v.state === CRUSHED || (v.tissue !== SKIN && v.tissue !== FAT)) return 0;
    const level = v.mark & ~SCAR; // (a bruise on scar: slice 4)
    return level >= 1 && level <= 3 ? level : 0;
  }

  // The steps to the cells within `reach` (Chebyshev), its own included.
  function around(reach, sx, sy) {
    const out = [];
    for (let z = -reach; z <= reach; z++) for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) out.push(x + sx * (y + sy * z));
    return out;
  }
  // What a voxel's shading reads of a dense grid (`grid`: 0 empty, else k + 1,
  // `of`: { part, tissue, state } by k; `below`: exposed's `under`, or null).
  const normalKeySpan = REACH * (REACH + 1) * ROWS + 1; // (components in [-75, 75])
  const directions = new Map(); // (reader's: a normal's sums → it and its outward cells, the same for every body)
  function reader(grid, sx, sy, of, below) {
    const delta = (x, y, z) => x + sx * (y + sy * z), cube = around(REACH, sx, sy).filter((d) => d !== 0);
    // `part` < 0: any voxel counts as solid; otherwise only that part's.
    const solid = (c, part) => {
      const g = grid[c];
      if (g === 0) return part < 0 && !!below && below[c] === 1;
      return part < 0 || of.part[g - 1] === part;
    };
    // Sample the neighbourhood once, retaining its rows for AO. The
    // centre contributes zero to the normal. Caps and shells keep their
    // part and underlay rules, even where two cells overlap.
    const occupied = new Uint8Array(ROWS);
    function direction(c, part) {
      let x = 0, y = 0, z = 0, row = 0;
      for (let dz = -REACH; dz <= REACH; dz++) for (let dy = -REACH; dy <= REACH; dy++) {
        const start = c + delta(-REACH, dy, dz);
        let mask = 0;
        if (part < 0 && !below) {
          for (let k = 0; k < WIDTH; k++) if (grid[start + k]) mask |= 1 << k;
        } else {
          for (let k = 0; k < WIDTH; k++) if (solid(start + k, part)) mask |= 1 << k;
        }
        occupied[row++] = mask;
        x += towardX[mask];
        y -= dy * countBits[mask];
        z -= dz * countBits[mask];
      }
      // A smooth patch often shares a normal: its outward masks are kept. Use the same normalized dot product as before so
      // nearly tangent cells round to the same side of the plane.
      const key = x + normalKeySpan * (y + normalKeySpan * z);
      const saved = directions.get(key);
      if (saved) return saved;
      const len = Math.hypot(x, y, z);
      const normal = len === 0 ? [0, 0, 0] : [x / len, y / len, z / len];
      const outward = new Uint8Array(ROWS);
      let cells = 0;
      row = 0;
      for (let dz = -REACH; dz <= REACH; dz++) for (let dy = -REACH; dy <= REACH; dy++) {
        let mask = 0;
        for (let dx = -REACH; dx <= REACH; dx++) {
          if (len === 0 ? (dx || dy || dz) : dx * normal[0] + dy * normal[1] + dz * normal[2] > 0) {
            mask |= 1 << (dx + REACH);
          }
        }
        outward[row++] = mask;
        cells += countBits[mask];
      }
      const result = { normal, outward, cells };
      if (directions.size > 20000) directions.clear();
      directions.set(key, result);
      return result;
    }
    // The normal and the ao of cell c, among all voxels (`part` < 0) or its part's.
    const shadeAt = (c, part) => {
      const { normal, outward, cells } = direction(c, part);
      let empty = 0;
      for (let j = 0; j < ROWS; j++) empty += countBits[outward[j] & ~occupied[j]];
      return { normal, ao: Math.round(255 * (AO_FLOOR + (1 - AO_FLOOR) * (cells === 0 ? 1 : empty / cells))) };
    };
    // Whether the voxel one step inward along `nrm` (the 26-neighbour
    // nearest −nrm) from cell c is crushed.
    const overCrushed = (c, nrm) => {
      if (nrm[0] === 0 && nrm[1] === 0 && nrm[2] === 0) return false;
      let best = -Infinity, step = null;
      for (const d of STEPS) {
        const cos = -(d.unit[0] * nrm[0] + d.unit[1] * nrm[1] + d.unit[2] * nrm[2]);
        if (cos > best) { best = cos; step = d.step; }
      }
      const g = grid[c + delta(step[0], step[1], step[2])];
      return g !== 0 && of.state[g - 1] === CRUSHED;
    };

    // (slice 1b) the shade of the skin at cell c, outward `nrm`: its fill
    // (any part's voxels counted, so a groove between parts reads too), and
    // the Bone one or two cells in, if any (see BONE)
    // (what the grid gives of it; toneOf, what the look makes of that)
    const toneGeo = (c, nrm) => {
      let solidN = 0, boneK = 0;
      for (const d of cube) if (grid[c + d] !== 0) solidN++;
      if (nrm[0] || nrm[1] || nrm[2]) {
        for (let k = 1; k <= BONE_MIX.length && !boneK; k++) {
          const at = delta(Math.round(-nrm[0] * k), Math.round(-nrm[1] * k), Math.round(-nrm[2] * k));
          const g = grid[c + at];
          if (g !== 0 && of.tissue[g - 1] === BONE) boneK = k;
        }
      }
      return { solidN, boneK };
    };
    return { shadeAt, overCrushed, toneGeo };
  }
  const CUBE = WIDTH ** 3 - 1;
  function toneOf(geo, t) {
    const fill = geo.solidN / CUBE;
    let lit = DEFINE_GAIN * (t.define + 0.5 * t.gaunt) * (0.5 - fill) * 2;
    const bone = t.gaunt > 0 && geo.boneK ? t.gaunt * BONE_MIX[geo.boneK - 1] : 0;
    lit = Math.max(-0.5, Math.min(0.5, lit));
    return { lit, bone };
  }

  // Classifies the voxels of one space (the whole body, or one part) on a
  // dense grid over their bounding box, padded so every neighbourhood lookup
  // stays inside it. Pushes `{ voxel, cap, normal, ao, bone, bone2, w }` to
  // shown or caps.
  function surface(group, origins, skin, shown, caps, tone, under) {
    if (group.length === 0) return;
    const PAD = CAP_REACH, n = group.length;
    const bx = new Int32Array(n), by = new Int32Array(n), bz = new Int32Array(n);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    group.forEach((v, i) => {
      const o = origins ? origins[v.part] : [0, 0, 0];
      if (!o) throw new Error(`voxel part ${v.part} has no rest-pose origin (${origins.length} parts)`);
      bx[i] = v.x + o[0]; by[i] = v.y + o[1]; bz[i] = v.z + o[2];
      x0 = Math.min(x0, bx[i]); y0 = Math.min(y0, by[i]); z0 = Math.min(z0, bz[i]);
      x1 = Math.max(x1, bx[i]); y1 = Math.max(y1, by[i]); z1 = Math.max(z1, bz[i]);
    });
    const sx = x1 - x0 + 1 + 2 * PAD, sy = y1 - y0 + 1 + 2 * PAD, sz = z1 - z0 + 1 + 2 * PAD;
    const grid = new Int32Array(sx * sy * sz); // voxel index + 1, 0 when empty
    const cell = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      cell[i] = bx[i] - x0 + PAD + sx * (by[i] - y0 + PAD + sy * (bz[i] - z0 + PAD));
      grid[cell[i]] = i + 1;
    }
    // (creatures 6: what lies under, solid for the normals and creases)
    let below = null;
    if (under) {
      below = new Uint8Array(sx * sy * sz);
      for (const v of under.voxels.values()) {
        const o = origins[v.part];
        if (!o) continue;
        const x = v.x + o[0] - x0 + PAD, y = v.y + o[1] - y0 + PAD, z = v.z + o[2] - z0 + PAD;
        if (x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz) below[x + sx * (y + sy * z)] = 1;
      }
    }
    const delta = (x, y, z) => x + sx * (y + sy * z);
    const faces = NEIGHBOURS.map(([x, y, z]) => delta(x, y, z));
    const near = around(CAP_REACH, sx, sy);

    const of = { part: new Uint8Array(n), tissue: new Uint8Array(n), state: new Uint8Array(n) };
    group.forEach((v, i) => { of.part[i] = v.part; of.tissue[i] = v.tissue; of.state[i] = v.state; });
    const { shadeAt, overCrushed, toneGeo } = reader(grid, sx, sy, of, below);
    const { bone, bone2, w } = weigh(group, skin, origins ? { grid, cell, faces } : null);
    const shade = (i, part, cap) => ({ voxel: group[i], i, cap, ...shadeAt(cell[i], part), bone: bone[i], bone2: bone2[i], w: w[i], sore: 0, over: false, tone: undefined });
    const isExposed = new Uint8Array(sx * sy * sz);
    const boundary = [], open = new Uint8Array(n);
    const [f0, f1, f2, f3, f4, f5] = faces;
    for (let i = 0; i < n; i++) {
      const c = cell[i];
      if (grid[c + f0] === 0 || grid[c + f1] === 0 || grid[c + f2] === 0 || grid[c + f3] === 0 || grid[c + f4] === 0 || grid[c + f5] === 0) open[i] = 1;
    }
    const sore = origins ? soreness(group, open, cell, grid.length, sx, sy) : null;
    for (let i = 0; i < n; i++) {
      const c = cell[i], part = group[i].part;
      if (open[i]) {
        isExposed[c] = 1;
        const toned = group[i].tissue === SKIN && group[i].state !== CRUSHED && !group[i].rgb;
        const s = shade(i, -1, false);
        if (sore && group[i].tissue === SKIN && sore[c] > 0) s.sore = sore[c];
        if (toned && overCrushed(c, s.normal)) s.over = true;
        if (tone && toned) s.tone = toneOf(toneGeo(c, s.normal), tone);
        shown.push(s);
      } else for (const d of faces) {
        const g = grid[c + d];
        if (g !== 0 && group[g - 1].part !== part) { boundary.push(i); break; }
      }
    }
    // Joint caps: hidden in the rest pose, but on a cut a limb rotating about
    // its pivot can open. Shaded as their own part's surface, which is what
    // shows when it opens.
    for (const i of boundary) if (near.some((d) => isExposed[cell[i] + d])) caps.push(shade(i, group[i].part, true));
  }

  // (performance pass, slice 5; cheap wounds) A body as last built (`cache`,
  // exposed's), kept so that a wound costs what it touches: each voxel has a
  // slot, which it keeps while it does not change, and by slot everything
  // found out about it: hidden, shown or a cap (kind 0, 1, 2), its bones and
  // blend, its instance as baked, and its hidden faces. What a voxel is found
  // to be depends on the voxels within MEMO_REACH of it (Chebyshev): its
  // faces (open, cut: 1), the cube of its normal, ao and tone (REACH 2, and
  // the bone two in), the voxel under it (over: 1 past the normal's 2), the
  // cut faces that redden it (3, and a face is open by the voxel beside it:
  // 4), and for a cap whether any cell within CAP_REACH is open (4). The
  // blend is worked out again only into the bones a change could reach. A new
  // skin (a break) blends the whole body again, a new look bakes it again,
  // new origins or a voxel outside its box build it whole.
  const MEMO_REACH = CAP_REACH + 1;
  // Beyond this share of the body's voxels changed, the whole body is
  // worked out again (as cheap, and no marking).
  const MEMO_MOST = 0.25;
  const REC = Symbol("surface"); // (a voxel's slot in its body's memo, true while the memo has that voxel in it)
  const cache = () => ({ body: null, stats: { builds: 0, full: 0, changed: 0, redone: 0, still: 0, why: {} } });
  const sameRgb = (a, b) => a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  const sameList = (a, b) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
  const sameSkin = (a, b) => a === b || (!!a && !!b && sameList(a.parent, b.parent) && sameList(a.radius, b.radius) && a.splits.length === b.splits.length &&
    a.splits.every((s, i) => { const t = b.splits[i]; return s === t || (s.part === t.part && s.bone === t.bone && s.below === t.below && s.above === t.above && s.where === t.where); }));
  // A look's words (all but its paint, which is compared cell by cell).
  const words = (L) => JSON.stringify([L.colours, L.scarRgb, L.glows, L.soreOff, L.tone && [L.tone.define, L.tone.gaunt], L.pale, L.cold, L.bands]);
  function samePaint(a, b) {
    if (!a || !b) return !a && !b;
    if (a.size !== b.size) return false;
    for (const [k, rgb] of b) if (!sameRgb(a.get(k), rgb)) return false;
    return true;
  }
  // (after the performance pass) A memo let go: its records taken off the
  // voxels they are on, so a body that has not changed for a while does not
  // hold them (fifty corpses' made each full collection of the page's heap
  // several times longer). The memo is as new after: its next build works
  // out the whole body, exactly as exposed without one.
  function forget(memo) {
    if (!memo || !memo.body) return;
    const { vox } = memo.body;
    for (let k = 0; k < vox.length; k++) if (vox[k] && vox[k][REC] === k) vox[k][REC] = undefined;
    memo.body = null;
  }

  // The steps to the cells within SORE_MIX's reach and how far each is, the
  // nearest first.
  function rings(sx, sy) {
    const out = [], reach = SORE_MIX.length;
    for (let z = -reach; z <= reach; z++) for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const far = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
      if (far) out.push([x + sx * (y + sy * z), far]);
    }
    out.sort((a, b) => a[1] - b[1]);
    return { step: Int32Array.from(out, (e) => e[0]), far: Uint8Array.from(out, (e) => e[1]) };
  }

  // An empty body for the voxels `all`, with room for some more.
  function emptyBody(all, origins) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const v of all) {
      const o = origins[v.part];
      if (!o) throw new Error(`voxel part ${v.part} has no rest-pose origin (${origins.length} parts)`);
      const x = v.x + o[0], y = v.y + o[1], z = v.z + o[2];
      if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z;
      if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
    }
    const PAD = CAP_REACH, [sx, sy, sz] = [0, 1, 2].map((k) => hi[k] - lo[k] + 1 + 2 * PAD), room = Math.ceil(all.length * 1.1) + 64;
    const u8 = () => new Uint8Array(room);
    const of = { part: u8(), tissue: u8(), state: u8() }, grid = new Int32Array(sx * sy * sz); // (slot + 1; 0 when empty)
    return {
      origins, skin: undefined, words: null, paint: null, lo, hi, sx, sy, sz, room, grid, of,
      doubles: new Map(), // cell → its slots, where parts overlap (the grid has the last of them in the set's order)
      faces: NEIGHBOURS.map(([x, y, z]) => x + sx * (y + sy * z)), near: around(CAP_REACH, sx, sy), rings: rings(sx, sy),
      vox: new Array(room).fill(null), cell: new Int32Array(room), nth: new Int32Array(room), used: 0, free: [], keys: new Map(), live: new Int32Array(0),
      bone: u8(), bone2: u8(), w: new Float32Array(room),
      kind: u8(), found: new Array(room).fill(null), open: new Uint8Array(grid.length), seed: new Uint8Array(grid.length), seedRow: new Uint8Array(grid.length),
      marks: new Array(room).fill(0), rgbs: new Array(room).fill(null), // (as last seen, with of's and the baked cells)
      baked: instances(room), bones2: u8(), weights: u8(), masks: u8(),
      // (one of each, reused: which slots this build has marked)
      mark: new Int32Array(room), stamp: 0, seen: new Int32Array(grid.length), passes: 0,
    };
  }

  // exposed's output for the voxels `all` of `set`, from the memo's body
  // brought up to them.
  function mended(memo, set, all, origins, skin, L) {
    const st = memo.stats, n = all.length;
    st.builds++;
    let B = memo.body, why = !B ? "new" : B.origins !== origins ? "origins" : null;
    // each voxel's slot (−1: none yet, it is new or changed), and the slots let go
    let live = new Int32Array(n), added = [], gone = [];
    if (!why) {
      const { mark, vox, nth, of, baked, marks, rgbs } = B, stamp = ++B.stamp, was = B.live, p = baked.positions;
      for (let i = 0, j = 0; i < n; i++) {
        // (as a rule the next in the last build's order: its record is not read)
        const v = all[i];
        let k = j < was.length ? was[j] : -1;
        if (k < 0 || vox[k] !== v) { k = v[REC]; if (k === undefined || vox[k] !== v) k = -1; else j = nth[k]; }
        if (k >= 0) j++;
        if (k >= 0 && of.tissue[k] === v.tissue && of.state[k] === v.state && marks[k] === v.mark && (v.rgb ? sameRgb(rgbs[k], v.rgb) : rgbs[k] === null) && of.part[k] === v.part && p[3 * k] === v.x && p[3 * k + 1] === v.y && p[3 * k + 2] === v.z) {
          live[i] = k; mark[k] = stamp;
        } else { live[i] = -1; added.push(i); }
      }
      for (const k of was) if (mark[k] !== stamp) gone.push(k);
      st.changed += added.length + gone.length;
      if (!added.length && !gone.length) st.still++;
      if (added.length + gone.length > MEMO_MOST * n) why = "most";
      else if (added.length > gone.length + B.free.length + B.room - B.used) why = "room";
      else if (added.some((i) => { const v = all[i], o = origins[v.part]; return !o || [v.x + o[0], v.y + o[1], v.z + o[2]].some((c, k) => c < B.lo[k] || c > B.hi[k]); })) why = "box";
    }
    if (why) {
      st.full++;
      st.why[why] = (st.why[why] || 0) + 1;
      forget(memo);
      B = emptyBody(all, origins);
      live = new Int32Array(n);
      added = Array.from(all, (_, i) => i);
      gone = [];
    }
    memo.body = null; // (put back when done: a build that throws leaves none half made)
    const { grid, sx, sy, of, doubles, faces, vox, cell, nth, marks, rgbs, bone, bone2, w, kind, found, open, seed, seedRow, baked, bones2, weights, masks, mark } = B;

    // ---- the voxels gone and come ----
    const skinned = !!why || !sameSkin(B.skin, skin); // (the whole body's blend is made again)
    const at = new Map(); // changed cell → the blend of the voxel gone from it, for one changed in place; null: none to keep
    const from = new Set(), into = new Set(); // changed cells the blend may turn on, and the bones to blend into again
    for (const k of gone) {
      const c = cell[k], two = doubles.get(c), p = baked.positions, kk = key(of.part[k], p[3 * k], p[3 * k + 1], p[3 * k + 2]);
      if (two) { two.splice(two.indexOf(k), 1); from.add(c); into.add(bone[k]); } else grid[c] = 0;
      at.set(c, two || at.has(c) ? null : { bone: bone[k], bone2: bone2[k], w: w[k] });
      if (B.keys.get(kk) === k) B.keys.delete(kk);
      if (vox[k][REC] === k) vox[k][REC] = undefined;
      vox[k] = null; kind[k] = 0; found[k] = null;
      B.free.push(k);
    }
    const come = [], kept = new Set(); // (kept: cells whose voxel changed in place, its bone the same)
    for (const i of added) {
      const v = all[i], o = origins[v.part], b = boneOf(v, skin), k = B.free.length ? B.free.pop() : B.used++;
      const c = v.x + o[0] - B.lo[0] + CAP_REACH + sx * (v.y + o[1] - B.lo[1] + CAP_REACH + sy * (v.z + o[2] - B.lo[2] + CAP_REACH));
      const two = doubles.get(c);
      const was = why ? undefined : at.get(c);
      if (why) bone[k] = b;
      else if (was && !grid[c] && was.bone === b) { kept.add(c); bone[k] = b; bone2[k] = was.bone2; w[k] = was.w; } else { from.add(c); into.add(b); bone[k] = bone2[k] = b; w[k] = 0; }
      if (!why && !at.has(c)) at.set(c, null);
      if (two) two.push(k); else if (grid[c]) doubles.set(c, [grid[c] - 1, k]); else grid[c] = k + 1;
      const kk = key(v.part, v.x, v.y, v.z);
      vox[k] = v; cell[k] = c; live[i] = k;
      of.part[k] = v.part; of.tissue[k] = v.tissue; of.state[k] = v.state;
      marks[k] = v.mark; rgbs[k] = v.rgb ? v.rgb.slice() : null;
      baked.positions[3 * k] = v.x; baked.positions[3 * k + 1] = v.y; baked.positions[3 * k + 2] = v.z;
      v[REC] = k;
      B.keys.set(kk, k);
      if (!why) come.push(k);
    }
    B.live = live;
    // where parts overlap the grid has the last voxel in the set's order
    for (let i = 0; i < n; i++) nth[live[i]] = i;
    if (doubles.size) {
      for (const [c, two] of doubles) {
        let last = -1;
        for (const k of two) if (last < 0 || nth[k] > nth[last]) last = k;
        if (grid[c] !== last + 1) { grid[c] = last + 1; from.add(c); if (!at.has(c)) at.set(c, null); }
        if (two.length < 2) doubles.delete(c);
      }
    }
    // the slots at cell c
    const slotsAt = (c, each) => { const two = doubles.size ? doubles.get(c) : undefined; if (two) for (const k of two) each(k); else if (grid[c]) each(grid[c] - 1); };

    // ---- the blend ----
    let blent = come;
    if (skinned) {
      B.skin = skin; blent = live;
      for (const k of live) { bone[k] = bone2[k] = boneOf(vox[k], skin); w[k] = 0; }
      if (skin) blend(skin, { grid, cell, faces, bone, bone2, w }, live, null);
    } else if (skin) {
      // a voxel gone that no joint's blend had reached (w 0) was in no
      // blend's way; any other, and every voxel come, may be in one into its
      // own bone or into those beside it
      for (const [c, was] of at) {
        if (kept.has(c) && !from.has(c)) continue;
        if (!from.has(c) && !from.size && !doubles.size && was && was.w === 0) continue;
        if (was) into.add(was.bone);
        slotsAt(c, (k) => into.add(bone[k]));
        for (const d of faces) slotsAt(c + d, (k) => into.add(bone[k]));
      }
      if (into.size) {
        const list = [];
        for (const k of live) if (into.has(bone[k])) { list.push(k); bone2[k] = bone[k]; w[k] = 0; }
        blend(skin, { grid, cell, faces, bone, bone2, w }, list, into);
        blent = list.concat(come);
      }
    }

    // ---- what is worked out again: the voxels within MEMO_REACH of a change ----
    let redo = live, close = 0; // (close: the mark of those within REACH, whose own shading may differ)
    if (!why) {
      redo = [];
      close = ++B.stamp;
      for (const c of spreadOut(B, at.keys(), REACH)) if (grid[c]) slotsAt(c, (k) => { mark[k] = close; redo.push(k); });
      for (const c of spreadOut(B, at.keys(), MEMO_REACH)) if (grid[c]) slotsAt(c, (k) => { if (mark[k] !== close) redo.push(k); });
    }
    // the open faces and the cut ones (soreness's seeds), by cell
    const was = [], RED = SORE_MIX.length;
    const shut = (c) => { open[c] = 0; if (seed[c]) { seed[c] = 0; was.push(c); } };
    for (const c of at.keys()) shut(c);
    for (const k of redo) { const c = cell[k]; shut(c); for (const d of faces) if (grid[c + d] === 0) { open[c] = 1; break; } }
    for (const k of redo) { const c = cell[k]; if (open[c] && !seed[c] && isSeed(vox[k])) { seed[c] = 1; was.push(c); } }
    // (seedRow: whether a cut face lies within RED along x, so that skin far from any is soon passed over)
    for (const c of was) for (let e = c - RED; e <= c + RED; e++) { seedRow[e] = 0; for (let d = -RED; d <= RED; d++) if (seed[e + d]) { seedRow[e] = 1; break; } }
    const { shadeAt, overCrushed, toneGeo } = reader(grid, sx, sy, of, null);
    const soreAt = (c) => {
      if (seed[c]) return 0;
      let any = 0;
      for (let z = -RED; z <= RED && !any; z++) for (let y = -RED; y <= RED; y++) if (seedRow[c + sx * (y + sy * z)]) { any = 1; break; }
      if (!any) return 0;
      const { step, far } = B.rings;
      for (let j = 0; j < step.length; j++) if (seed[c + step[j]]) return far[j];
      return 0;
    };
    const isToned = (v) => v.tissue === SKIN && v.state !== CRUSHED && !v.rgb;
    const anew = []; // the slots whose instance may differ
    for (const k of redo) {
      const c = cell[k], v = vox[k], had = found[k], hadKind = kind[k];
      let is = 0;
      if (open[c]) is = 1;
      else {
        for (const d of faces) if (of.part[grid[c + d] - 1] !== v.part) { is = 2; break; }
        if (is && !B.near.some((d) => open[c + d])) is = 0;
      }
      kind[k] = is;
      if (!is) { found[k] = null; if (hadKind) anew.push(k); continue; }
      const sore = is === 1 && v.tissue === SKIN ? soreAt(c) : 0;
      if (hadKind === is && !why && mark[k] !== close) { if (had.sore !== sore) { had.sore = sore; anew.push(k); } continue; }
      if (!why) st.redone++;
      const s = shadeAt(c, is === 1 ? -1 : v.part);
      found[k] = { cap: is === 2, normal: s.normal, ao: s.ao, sore, over: is === 1 && isToned(v) && overCrushed(c, s.normal), tone: undefined, geo: null };
      anew.push(k);
    }

    // ---- the instances ----
    const said = words(L), looked = said !== B.words || !samePaint(B.paint, L.painted);
    if (looked) { B.words = said; B.paint = L.painted ? new Map(L.painted) : null; }
    for (const k of looked ? live : anew) {
      if (!kind[k]) continue;
      const s = found[k];
      s.tone = L.tone && !s.cap && isToned(vox[k]) ? toneOf(s.geo || (s.geo = toneGeo(cell[k], s.normal)), L.tone) : undefined;
      bake(baked, k, vox[k], s, L);
    }
    // the faces hidden by a voxel that moves with it (Render's faceMasks)
    const stamp = ++B.stamp, faced = [];
    const face = (k) => { if (mark[k] !== stamp) { mark[k] = stamp; faced.push(k); } };
    const round = (c) => { slotsAt(c, face); for (const d of faces) slotsAt(c + d, face); };
    for (const k of blent) {
      const b = Math.round(w[k] * 255);
      if (skinned) { bones2[k] = bone2[k]; weights[k] = b; } else if (bones2[k] !== bone2[k] || weights[k] !== b) { bones2[k] = bone2[k]; weights[k] = b; round(cell[k]); }
    }
    if (skinned) for (const k of live) faced.push(k);
    else { for (const c of at.keys()) round(c); for (const k of anew) round(cell[k]); }
    const { pushes } = baked;
    const plain = (k) => kind[k] && of.part[k] < 64 && bone[k] < 32 && bone2[k] < 32 && !pushes[3 * k] && !pushes[3 * k + 1] && !pushes[3 * k + 2];
    const mates = (g, k) => of.part[g] === of.part[k] && bone[g] === bone[k] && bone2[g] === bone2[k] && weights[g] === weights[k] && plain(g);
    for (const k of faced) {
      let m = 0;
      if (plain(k)) for (let f = 0; f < 6; f++) {
        const c = cell[k] + faces[f], g = grid[c] - 1;
        if (g < 0) continue;
        if (mates(g, k) || (doubles.size && (doubles.get(c) || []).some((o) => mates(o, k)))) m |= 1 << f;
      }
      masks[k] = m;
    }

    // ---- all of them, in the set's order, the caps last ----
    let shown = 0, caps = 0;
    for (let i = 0; i < n; i++) { const q = kind[live[i]]; if (q === 1) shown++; else if (q === 2) caps++; }
    const count = shown + caps, order = new Int32Array(count), instance = new Int32Array(n).fill(-1), bySlot = new Int32Array(B.used).fill(-1);
    for (let i = 0, a = 0, b = shown; i < n; i++) {
      const k = live[i], q = kind[k];
      if (q === 1) { instance[i] = bySlot[k] = a; order[a++] = k; } else if (q === 2) order[b++] = k;
    }
    memo.body = B;
    return {
      count, caps, parts: picked(baked.parts, order), positions: picked3(baked.positions, order), colors: picked3(baked.colors, order), normals: picked3(baked.normals, order), ao: picked(baked.ao, order),
      bones: picked(bone, order), bones2: picked(bones2, order), weights: picked(weights, order), pushes: picked3(baked.pushes, order), pre: picked3(baked.pre, order), codes: picked(baked.codes, order),
      instance, masks: picked(masks, order), at: finder(B.keys, bySlot),
    };
  }
  // `a` (one or three values a slot) for the slots `order`.
  function picked(a, order) {
    const n = order.length, out = new a.constructor(n);
    for (let i = 0; i < n; i++) out[i] = a[order[i]];
    return out;
  }
  function picked3(a, order) {
    const n = order.length, out = new a.constructor(3 * n);
    for (let i = 0; i < n; i++) { const k = 3 * order[i]; out[3 * i] = a[k]; out[3 * i + 1] = a[k + 1]; out[3 * i + 2] = a[k + 2]; }
    return out;
  }
  // (apart, so that it holds no more of a body than it needs)
  const finder = (keys, bySlot) => (k) => { const s = keys.get(k), i = s === undefined ? -1 : bySlot[s]; return i >= 0 ? i : undefined; };
  // The cells of body `B` within `reach` (Chebyshev) of `cells`, each once.
  function spreadOut(B, cells, reach) {
    const { sx, sy, sz, seen } = B, top = [sx, sx * sy, sx * sy * sz];
    let from = Array.from(cells);
    for (let axis = 0; axis < 3; axis++) { // (a line of them along x, then y, then z)
      const step = axis === 0 ? 1 : top[axis - 1], span = top[axis], stamp = ++B.passes, out = [];
      for (const c of from) {
        const line = c - (c % span), a = Math.max(line + (c % step), c - reach * step), b = Math.min(line + span - 1, c + reach * step);
        for (let e = a; e <= b; e += step) if (seen[e] !== stamp) { seen[e] = stamp; out.push(e); }
      }
      from = out;
    }
    return from;
  }
  // Whether a voxel with an open face reddens the skin round it.
  const isSeed = (v) => v.tissue !== SKIN && !v.rgb && !(isEye(v.tissue) && v.state !== CRUSHED);

  // Per grid cell, its Chebyshev distance (1..3, 0 for none or further) to
  // the nearest cut face: a non-skin voxel with an open face, but not an
  // intact eye, which sits on the surface by design (in body space
  // an intact body's surface is all skin, so only removals make one). Null
  // when there is no cut. A breadth-first walk over the 26 neighbours.
  function soreness(group, open, cell, size, sx, sy) {
    const seeds = [];
    for (let i = 0; i < group.length; i++) if (open[i] && isSeed(group[i])) seeds.push(cell[i]);
    if (!seeds.length) return null;
    const dist = new Uint8Array(size), steps = [];
    for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x || y || z) steps.push(x + sx * (y + sy * z));
    const SEED = 255;
    for (const c of seeds) dist[c] = SEED;
    let front = seeds;
    for (let d = 1; d <= SORE_MIX.length && front.length; d++) {
      const next = [];
      for (const c of front) for (const s of steps) {
        const e = c + s;
        if (dist[e] === 0) { dist[e] = d; next.push(e); }
      }
      front = next;
    }
    for (const c of seeds) dist[c] = 0;
    return dist;
  }

  // Bones and blend weights for the voxels of `group` (see `exposed`).
  // `space` is the dense grid of body mode, or null (no blending).
  function weigh(group, skin, space) {
    const n = group.length;
    const bone = new Uint8Array(n), w = new Float32Array(n);
    for (let i = 0; i < n; i++) bone[i] = boneOf(group[i], skin);
    const bone2 = bone.slice();
    if (skin && space) blend(skin, { ...space, bone, bone2, w }, null, null);
    return { bone, bone2, w };
  }
  // The first bone of voxel `v`.
  function boneOf(v, skin) {
    let bone = v.part;
    if (skin) for (const sp of skin.splits) if (v.part === sp.part && v.y < sp.below && (sp.above === undefined || v.y > sp.above) && (!sp.where || sp.where(v))) bone = sp.bone;
    return bone;
  }
  // The blend of weigh: over the voxels `list` (null: all), into the bones
  // `only` (a Set; null: all), each of whose voxels must be in the list with
  // w 0 and bone2 its own.
  function blend(skin, { grid, cell, faces, bone, bone2, w }, list, only) {
    const n = bone.length, m = list ? list.length : n;
    // Voxels touching another bone, as (voxel, that bone) pairs: the seeds.
    const edgeAt = [], edgeTo = [];
    const seen = new Int16Array(faces.length); // bones already paired with voxel i
    for (let l = 0; l < m; l++) {
      const i = list ? list[l] : l;
      let count = 0;
      for (const d of faces) {
        const g = grid[cell[i] + d];
        if (g === 0) continue;
        const b = bone[g - 1];
        if (b === bone[i]) continue;
        let known = false;
        for (let c = 0; c < count; c++) if (seen[c] === b) known = true;
        if (known) continue;
        seen[count++] = b; edgeAt.push(i); edgeTo.push(b);
      }
    }
    const depth = new Uint8Array(n), stamp = new Int32Array(n), queue = new Int32Array(n);
    let round = 0;
    // Spreads from bone `from` into the voxels of bone `into`, as deep as the
    // band goes, leaving alone a voxel another joint's band has.
    const spread = (from, into, R) => {
      const kmax = Math.round(R);
      if (kmax < 1) return;
      round++;
      let head = 0, tail = 0;
      for (let e = 0; e < edgeAt.length; e++) {
        const i = edgeAt[e];
        if (edgeTo[e] === from && bone[i] === into && stamp[i] !== round) {
          stamp[i] = round; depth[i] = 1; queue[tail++] = i;
        }
      }
      while (head < tail) {
        const i = queue[head++], k = depth[i];
        if (!w[i]) { w[i] = 0.5; bone2[i] = from; }
        if (k >= kmax) continue;
        for (const d of faces) {
          const g = grid[cell[i] + d] - 1;
          if (g < 0 || bone[g] !== into || stamp[g] === round) continue;
          stamp[g] = round; depth[g] = k + 1; queue[tail++] = g;
        }
      }
    };
    for (let j = 0; j < skin.parent.length; j++) {
      const p = skin.parent[j], R = skin.radius[j];
      if (p < 0 || !(R > 0)) continue;
      if (!only || only.has(j)) spread(p, j, R);
      if (!only || only.has(p)) spread(j, p, R);
    }
  }

  // (performance pass, slice 2) what the voxel shader needs to mix a body's
  // pallor, cold and bands into its skin as `exposed` would (render.js,
  // SKIN_GLSL): an instance's code is 1 (skin) | bruise level << 1 | sore
  // level << 3 | op << 5 (1 crushed, 2 charred, 3 over crushed tissue)
  const SHADE = { PALE, COLD_RGB, COLD_PART, BAND, BAND_STAINED, BRUISE, BRUISE_MIX, SORE, SORE_MIX, CHAR, CHAR_MIX, OVER_DARK };
  return { cache, forget, MEMO_REACH, SHADE, GLOW, SCAR, SCAR_RGB, isScar, look, create, key, put, remove, origins, exposed, joined, shownIndex, dentStep, dentCode, COLORS, BRUISE, BRUISE_MIX, SORE, EYE_LEFT, EYE_RIGHT, isEye };
})();
