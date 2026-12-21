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
  // of bone P within the radius of a joint to bone Q (parent or child) blends
  // toward Q: k is the voxel's breadth-first distance in voxels to the
  // nearest voxel of Q, walking through P's voxels; s = k − 0.5 is its
  // distance from the cut, and w = clamp(0.5 − s / 2R, 0, 0.5), so both
  // sides meet at 0.5 on the cut and stop blending at R. The strongest
  // joint wins. Caps blend the same way. Clears `dirty`.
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
  // (performance pass, slice 5) `cache` (optional, Voxels.cache()'s, kept
  // with the set): what was worked out for each voxel last time (shown or a
  // cap, its normal, ao, over and tone) is reused for the voxels further
  // than MEMO_REACH from every voxel added, removed or changed since; only
  // the rest are worked out again. The output is the same, array for array.
  // Bodies only (with `origins`, no `under`); anything else ignores it.
  function exposed(set, origins, skin, wear, look, cache) {
    const colours = (look && look.palette) || COLORS, scarRgb = (look && look.scar) || SCAR_RGB;
    const glows = look && Array.isArray(look.glow) && look.glow.length ? look.glow : null;
    const soreOff = !!look && look.sore === false;
    const tone = look && (look.define > 0 || look.gaunt > 0) ? look : null;
    const pale = look && look.pale > 0 ? Math.min(1, look.pale) : 0;
    const cold = look && look.cold > 0 ? Math.min(1, look.cold) : 0;
    const bands = look && Array.isArray(look.bands) && look.bands.length ? look.bands : null;
    const painted = look && look.paint && look.paint.size ? look.paint : null;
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
    const shown = [], caps = [];
    const under = look && look.under && look.under.voxels && origins ? look.under : null;
    const memo = cache && origins && !under ? cache : null;
    let patched = false;
    for (const group of groups) patched = surface(group, origins, skin, shown, caps, tone, under, memo);
    // The painter and renderer read these arrays and tint their own copy.
    // A small edit shifts the instance indices. Keep the old slot on each
    // surviving shade, and reuse its packed values only for the same look.
    const packing = memo && !wear && all.length >= PATCH_MIN
      ? JSON.stringify([colours, scarRgb, glows, soreOff, pale, cold, bands]) : null;
    const prev = patched && packing && memo.packing === packing && memo.packed;
    const out = shown.concat(caps), n = out.length;
    const parts = new Uint8Array(n), positions = new Int8Array(3 * n), colors = new Uint8Array(3 * n);
    const normals = new Int8Array(3 * n), ao = new Uint8Array(n);
    const bones = new Uint8Array(n), bones2 = new Uint8Array(n), weights = new Uint8Array(n);
    const pushes = new Int8Array(3 * n);
    // (performance pass, slice 2) the skin the look mixes on the graphics
    // card (Render.setLook): its colour before the pallor, the cold and the
    // bands, and what comes after them (its code: SHADE's, below)
    const pre = new Float32Array(3 * n), codes = new Uint8Array(n);
    out.forEach((s, i) => {
      const v0 = s.voxel;
      const paintRgb = painted && !s.cap && !v0.rgb && v0.tissue === SKIN && v0.state !== CRUSHED ? painted.get(key(v0.part, v0.x, v0.y, v0.z)) : undefined;
      const old = s.slot;
      s.slot = i;
      if (prev && old >= 0 && sameRgb(s.paint, paintRgb)) {
        parts[i] = prev.parts[old];
        ao[i] = prev.ao[old];
        bones[i] = prev.bones[old];
        bones2[i] = prev.bones2[old];
        weights[i] = prev.weights[old];
        codes[i] = prev.codes[old];
        for (let k = 0; k < 3; k++) {
          const a = 3 * i + k, b = 3 * old + k;
          positions[a] = prev.positions[b];
          colors[a] = prev.colors[b];
          normals[a] = prev.normals[b];
          pushes[a] = prev.pushes[b];
          pre[a] = prev.pre[b];
        }
        return;
      }
      if (memo) s.paint = paintRgb && paintRgb.slice();
      // (body cosmetics: a painted skin voxel is drawn as a coloured one)
      const v = paintRgb ? { ...v0, rgb: paintRgb } : v0;
      parts[i] = v.part;
      bones[i] = s.bone; bones2[i] = s.bone2; weights[i] = Math.round(s.w * 255);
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
    });
    set.dirty = false;
    // (slice 5) with origins: per voxel of the set, in its order (Cut.rigid's),
    // its instance here, −1 when not drawn on the surface (a cap counts as not)
    let instance;
    if (origins) {
      instance = new Int32Array(all.length).fill(-1);
      for (let i = 0; i < shown.length; i++) instance[shown[i].i] = i;
    }
    const mesh = { count: n, caps: caps.length, parts, positions, colors, normals, ao, bones, bones2, weights, pushes, pre, codes, instance };
    if (memo) { memo.packing = packing; memo.packed = packing && mesh; }
    return mesh;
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

  // Classifies the voxels of one space (the whole body, or one part) on a
  // dense grid over their bounding box, padded so every neighbourhood lookup
  // stays inside it. Pushes `{ voxel, cap, normal, ao, bone, bone2, w }` to
  // shown or caps.
  function surface(group, origins, skin, shown, caps, tone, under, memo, active) {
    if (group.length === 0) { forget(memo); return; } // (after the performance pass: was `memo.map.clear()`, a memo with no map: an emptied body threw and kept its last mesh)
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
    // Try a small wound before allocating a full-sized grid.
    let kept = null;
    if (memo) {
      const k = n >= PATCH_MIN ? patchKey(skin, tone) : null;
      const local = k !== null && memo.patchKey === k;
      memo.patchKey = k;
      kept = recall(memo, origins, group, bx, by, bz);
      if (local && kept && patchSurface(group, origins, skin, shown, caps, tone, memo, kept, bx, by, bz)) return true;
    }
    const recs = memo || active ? new Array(n) : null;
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
    const near = [], cube = [];
    for (let z = -CAP_REACH; z <= CAP_REACH; z++) for (let y = -CAP_REACH; y <= CAP_REACH; y++) {
      for (let x = -CAP_REACH; x <= CAP_REACH; x++) {
        near.push(delta(x, y, z));
        if ((x || y || z) && Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= REACH) cube.push(delta(x, y, z));
      }
    }

    // `part` < 0: any voxel counts as solid; otherwise only that part's.
    const solid = (c, part) => {
      const g = grid[c];
      if (g === 0) return part < 0 && below !== null && below[c] === 1;
      return part < 0 || group[g - 1].part === part;
    };
    // Sample the neighbourhood once, retaining its rows for AO. The
    // centre contributes zero to the normal. Caps and shells keep their
    // part and underlay rules, even where two cells overlap.
    const occupied = new Uint8Array(ROWS);
    const normalKeySpan = REACH * (REACH + 1) * ROWS + 1; // components in [-75,75]
    const directions = new Map();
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
      // A smooth patch often shares a normal. Cache only this rebuild's
      // outward masks. Use the same normalized dot product as before so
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
      directions.set(key, result);
      return result;
    }
    const { bone, bone2, w } = weigh(group, skin, origins ? { grid, cell, faces } : null);

    const shade = (i, part, cap) => {
      const { normal, outward, cells } = direction(cell[i], part);
      let empty = 0;
      for (let j = 0; j < ROWS; j++) empty += countBits[outward[j] & ~occupied[j]];
      const open = cells === 0 ? 1 : empty / cells;
      const ao = Math.round(255 * (AO_FLOOR + (1 - AO_FLOOR) * open));
      return { voxel: group[i], i, slot: -1, paint: undefined, cap, normal, ao, bone: bone[i], bone2: bone2[i], w: w[i], sore: 0, over: false, tone: undefined };
    };
    // (slice 5) a kept shade, its bones and weight (made afresh) put in
    const again = (i, r) => {
      const s = r.s;
      s.i = i; s.bone = bone[i]; s.bone2 = bone2[i]; s.w = w[i];
      return s;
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
      return g !== 0 && group[g - 1].state === CRUSHED;
    };

    // (slice 1b) the shade of the skin at cell c, outward `nrm`: its fill
    // (any part's voxels counted, so a groove between parts reads too), and
    // the Bone one or two cells in, if any (see BONE)
    // (slice 5: in two halves, what the grid gives and what the look makes
    // of it, so a new look needs no grid: the same arithmetic as one)
    const toneGeo = (c, nrm) => {
      let solidN = 0, boneK = 0;
      for (const d of cube) if (grid[c + d] !== 0) solidN++;
      if (nrm[0] || nrm[1] || nrm[2]) {
        for (let k = 1; k <= BONE_MIX.length && !boneK; k++) {
          const at = delta(Math.round(-nrm[0] * k), Math.round(-nrm[1] * k), Math.round(-nrm[2] * k));
          const g = grid[c + at];
          if (g !== 0 && group[g - 1].tissue === BONE) boneK = k;
        }
      }
      return { solidN, boneK };
    };
    const toneOf = (geo, t) => {
      const fill = geo.solidN / cube.length;
      let lit = DEFINE_GAIN * (t.define + 0.5 * t.gaunt) * (0.5 - fill) * 2;
      const bone = t.gaunt > 0 && geo.boneK ? t.gaunt * BONE_MIX[geo.boneK - 1] : 0;
      lit = Math.max(-0.5, Math.min(0.5, lit));
      return { lit, bone };
    };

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
      if (active && !active[i]) {
        if (open[i]) isExposed[c] = 1;
        continue;
      }
      // (slice 5: a kept voxel's hidden or cap needs no cut test: as it was)
      if (!open[i] && kept && kept.use[i] && kept.recs[i].kind !== 1) {
        if (kept.recs[i].kind === 2) boundary.push(i); else recs[i] = kept.recs[i];
        continue;
      }
      let cut = false;
      if (!open[i]) for (let f = 0; f < 6; f++) {
        const g = grid[c + faces[f]];
        if (g !== 0 && group[g - 1].part !== part) { cut = true; break; }
      }
      if (open[i]) {
        isExposed[c] = 1;
        const r = kept && kept.use[i] ? kept.recs[i] : null;
        const toned = group[i].tissue === SKIN && group[i].state !== CRUSHED && !group[i].rgb;
        if (r && r.kind === 1) {
          const s = again(i, r);
          s.sore = sore && group[i].tissue === SKIN && sore[c] > 0 ? sore[c] : 0;
          // (what the tone reads of the grid: kept, or read now; the grid
          // round a kept voxel is as it was)
          s.tone = tone && toned ? toneOf(r.geo || (r.geo = toneGeo(c, s.normal)), tone) : undefined;
          shown.push(s);
          recs[i] = r;
          continue;
        }
        if (kept) kept.stats.redone++;
        const s = shade(i, -1, false);
        if (sore && group[i].tissue === SKIN && sore[c] > 0) s.sore = sore[c];
        if (toned && overCrushed(c, s.normal)) s.over = true;
        const geo = tone && toned ? toneGeo(c, s.normal) : null;
        if (geo) s.tone = toneOf(geo, tone);
        shown.push(s);
        if (recs) { recs[i] = remember(group[i], bx[i], by[i], bz[i], 1, s); recs[i].geo = geo; }
      } else if (cut) boundary.push(i);
      else if (recs) recs[i] = kept && kept.use[i] && kept.recs[i].kind === 0 ? kept.recs[i] : remember(group[i], bx[i], by[i], bz[i], 0, null);
    }
    // Joint caps: hidden in the rest pose, but on a cut a limb rotating about
    // its pivot can open. Shaded as their own part's surface, which is what
    // shows when it opens.
    for (const i of boundary) {
      const r = kept && kept.use[i] ? kept.recs[i] : null;
      if (r && r.kind !== 1) {
        if (r.kind === 2) caps.push(again(i, r));
        recs[i] = r;
        continue;
      }
      if (kept) kept.stats.redone++;
      if (near.some((d) => isExposed[cell[i] + d])) {
        const s = shade(i, group[i].part, true);
        caps.push(s);
        if (recs) recs[i] = remember(group[i], bx[i], by[i], bz[i], 2, s);
      } else if (recs) recs[i] = remember(group[i], bx[i], by[i], bz[i], 0, null);
    }
    if (memo) keep(memo, group, recs);
    if (active) return recs;
  }

  // A change can affect an open cell, a cap, a normal or the blush
  // within MEMO_REACH cells. A joint blend walks at most kmax face
  // neighbours (weigh). Reuse both only when skin and tone are the same.
  // A jaw split can depend on external state and takes the general path.
  const PATCH_MIN = 1024; // below this the full grid is already small
  function patchKey(skin, tone) {
    if (skin && skin.splits.some((s) => s.where)) return null;
    return JSON.stringify([skin && skin.parent, skin && skin.radius, skin && skin.splits, tone && tone.define, tone && tone.gaunt]);
  }
  // A single wound: build a cropped grid extending one dependency radius
  // past the affected cells, preserving cell order at overlaps. The halo
  // contributes to exposure, shading and the weight walk but its own
  // surface would see an artificial cut, so keep only the centre.
  function patchSurface(group, origins, skin, shown, caps, tone, memo, kept, bx, by, bz) {
    if (!kept.consecutive || kept.boxes.length > 1) return false;
    const box = kept.boxes[0];
    if (box) {
      const reach = skin ? Math.max(MEMO_REACH, Math.ceil(Math.max(...skin.radius) + 0.5) - 1) : MEMO_REACH;
      const region = [], active = [], indices = [], r = 2 * reach;
      for (let i = 0; i < group.length; i++) {
        if (bx[i] < box[0] - r || bx[i] > box[3] + r || by[i] < box[1] - r || by[i] > box[4] + r || bz[i] < box[2] - r || bz[i] > box[5] + r) continue;
        region.push(group[i]);
        active.push(bx[i] >= box[0] - reach && bx[i] <= box[3] + reach &&
          by[i] >= box[1] - reach && by[i] <= box[4] + reach &&
          bz[i] >= box[2] - reach && bz[i] <= box[5] + reach);
        indices.push(i);
      }
      if (region.length * 2 > group.length) return false;
      if (region.length) {
        const touched = [], joints = [];
        const fresh = surface(region, origins, skin, touched, joints, tone, null, null, active);
        kept.stats.redone += touched.length + joints.length;
        for (let j = 0; j < region.length; j++) if (active[j]) kept.recs[indices[j]] = fresh[j];
      }
    }
    for (let i = 0; i < group.length; i++) {
      const r = kept.recs[i];
      if (r.kind) {
        r.s.i = i;
        (r.kind === 1 ? shown : caps).push(r.s);
      }
    }
    keep(memo, group, kept.recs);
    return true;
  }

  // (performance pass, slice 5) A body's memo of its surface (exposed's
  // `cache`): per voxel key, the voxel as it was (tissue, state, mark, rgb)
  // and what it was found to be: kind 0 hidden, 1 shown, 2 a cap; its
  // normal and ao, and for shown skin whether it is over crushed tissue and
  // what its tone reads of the grid (geo: the cells filled round it, the
  // bone under it). What a voxel is found to be depends on the voxels within
  // MEMO_REACH of it (Chebyshev): its faces (open, cut: 1), the cube of its
  // normal, ao and tone (REACH 2, and the bone two in), the voxel under it
  // (over: 1 past the normal's 2), and for a cap whether any cell within
  // CAP_REACH is open (one more: 4). A local build also preserves the
  // weights and sore red beyond its radius. The general path recalculates
  // these, the colours and tone for every voxel. With new origins every
  // voxel is worked out again.
  const MEMO_REACH = CAP_REACH + 1;
  // Beyond this share of the body's voxels changed, the whole body is
  // worked out again (as cheap, and no marking).
  const MEMO_MOST = 0.25;
  const REC = Symbol("surface"); // (a voxel's record in its body's memo)
  const cache = () => ({ prev: [], origins: null, stamp: 0, stats: { builds: 0, full: 0, changed: 0, redone: 0, still: 0, why: {} } });
  const sameRgb = (a, b) => a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  function remember(v, x, y, z, kind, s) {
    return { memo: null, part: v.part, vx: v.x, vy: v.y, vz: v.z, tissue: v.tissue, state: v.state, mark: v.mark, rgb: v.rgb ? v.rgb.slice() : undefined, x, y, z, kind, s, geo: null, seen: -1 };
  }
  // Which voxels of `group` keep what the memo has (use[i]) and their
  // records (bx, by, bz: each voxel's cell in body space). Null: everything
  // is worked out again.
  function recall(memo, origins, group, bx, by, bz) {
    const n = group.length, st = memo.stats;
    st.builds++;
    const stamp = ++memo.stamp, prev = memo.prev;
    memo.prev = group;
    if (memo.origins !== origins) {
      const why = memo.origins === null ? "new" : "origins";
      st.why[why] = (st.why[why] || 0) + 1;
      memo.origins = origins;
      st.full++;
      return null;
    }
    // A cancelled prediction can bring back an object from an older
    // build. Its old slot is not in the previous mesh: use the general path.
    let consecutive = true;
    const recs = new Array(n), changed = [];
    for (let i = 0; i < n; i++) {
      const v = group[i], r = v[REC];
      if (r && r.memo === memo && r.seen !== stamp - 1) consecutive = false;
      if (r && r.memo === memo && r.part === v.part && r.vx === v.x && r.vy === v.y && r.vz === v.z && r.tissue === v.tissue && r.state === v.state && r.mark === v.mark && sameRgb(r.rgb, v.rgb)) { recs[i] = r; r.seen = stamp; }
      else changed.push(bx[i], by[i], bz[i]);
    }
    // (gone, or replaced by another object: its place changed)
    for (const v of prev) { const r = v[REC]; if (r && r.memo === memo && r.seen !== stamp) changed.push(r.x, r.y, r.z); }
    st.changed += changed.length / 3;
    if (!changed.length) st.still++;
    if (changed.length / 3 > MEMO_MOST * n) { st.full++; st.why.most = (st.why.most || 0) + 1; return null; }
    // the changes gathered in boxes (a wound, as a rule, is one): a change
    // within MEMO_REACH of a box grows it, else starts one; a voxel within
    // MEMO_REACH of a box is worked out again
    const R = MEMO_REACH, boxes = [];
    for (let c = 0; c < changed.length; c += 3) {
      const x = changed[c], y = changed[c + 1], z = changed[c + 2];
      let b = null;
      for (const e of boxes) if (Math.max(e[0] - x, x - e[3], e[1] - y, y - e[4], e[2] - z, z - e[5]) <= R) { b = e; break; }
      if (!b) boxes.push((b = [x, y, z, x, y, z]));
      if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (z < b[2]) b[2] = z;
      if (x > b[3]) b[3] = x; if (y > b[4]) b[4] = y; if (z > b[5]) b[5] = z;
    }
    const use = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!recs[i]) continue;
      const x = bx[i], y = by[i], z = bz[i];
      let near = false;
      for (const b of boxes) if (x >= b[0] - R && x <= b[3] + R && y >= b[1] - R && y <= b[4] + R && z >= b[2] - R && z <= b[5] + R) { near = true; break; }
      if (!near) use[i] = 1;
    }
    return { use, recs, boxes, consecutive, stats: st };
  }
  // (after the performance pass) A memo let go: its records taken off the
  // voxels they are on (the last build's), so a body that has not changed
  // for a while does not hold them (about 2.5 MB a body: fifty corpses'
  // made each full collection of the page's heap several times longer).
  // The memo is as new after: its next build works out the whole body,
  // exactly as exposed without one.
  function forget(memo) {
    if (!memo) return;
    for (const v of memo.prev) if (v[REC] && v[REC].memo === memo) v[REC] = undefined;
    memo.prev = [];
    memo.packed = memo.packing = memo.patchKey = null;
    memo.origins = null;
  }
  // The memo now: this time's records, each on its voxel.
  function keep(memo, group, recs) {
    const stamp = memo.stamp;
    for (let i = 0; i < group.length; i++) {
      const r = recs[i];
      if (r.seen === stamp && r.memo === memo) continue; // (kept: already on it)
      r.memo = memo; r.seen = stamp;
      group[i][REC] = r;
    }
  }

  // Per grid cell, its Chebyshev distance (1..3, 0 for none or further) to
  // the nearest cut face: a non-skin voxel with an open face, but not an
  // intact eye, which sits on the surface by design (in body space
  // an intact body's surface is all skin, so only removals make one). Null
  // when there is no cut. A breadth-first walk over the 26 neighbours.
  function soreness(group, open, cell, size, sx, sy) {
    const seeds = [];
    for (let i = 0; i < group.length; i++) if (open[i] && group[i].tissue !== SKIN && !group[i].rgb && !(isEye(group[i].tissue) && group[i].state !== CRUSHED)) seeds.push(cell[i]);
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
    for (let i = 0; i < n; i++) {
      const v = group[i];
      bone[i] = v.part;
      if (skin) for (const sp of skin.splits) if (v.part === sp.part && v.y < sp.below && (sp.above === undefined || v.y > sp.above) && (!sp.where || sp.where(v))) bone[i] = sp.bone;
    }
    const bone2 = bone.slice();
    if (!skin || !space) return { bone, bone2, w };
    const { grid, cell, faces } = space;
    // Voxels touching another bone, as (voxel, that bone) pairs: the seeds.
    const edgeAt = [], edgeTo = [];
    const seen = new Int16Array(faces.length); // bones already paired with voxel i
    for (let i = 0; i < n; i++) {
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
    // Spreads from bone `from` into the voxels of bone `into`, up to the last
    // depth with a positive weight, keeping each voxel's strongest blend.
    const spread = (from, into, R) => {
      const kmax = Math.ceil(R + 0.5) - 1;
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
        const wk = 0.5 - (k - 0.5) / (2 * R);
        if (wk > w[i]) { w[i] = wk; bone2[i] = from; }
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
      spread(p, j, R);
      spread(j, p, R);
    }
    return { bone, bone2, w };
  }

  // (performance pass, slice 2) what the voxel shader needs to mix a body's
  // pallor, cold and bands into its skin as `exposed` would (render.js,
  // SKIN_GLSL): an instance's code is 1 (skin) | bruise level << 1 | sore
  // level << 3 | op << 5 (1 crushed, 2 charred, 3 over crushed tissue)
  const SHADE = { PALE, COLD_RGB, COLD_PART, BAND, BAND_STAINED, BRUISE, BRUISE_MIX, SORE, SORE_MIX, CHAR, CHAR_MIX, OVER_DARK };
  return { cache, forget, MEMO_REACH, SHADE, GLOW, SCAR, SCAR_RGB, isScar, look, create, key, put, remove, origins, exposed, shownIndex, dentStep, dentCode, COLORS, BRUISE, BRUISE_MIX, SORE, EYE_LEFT, EYE_RIGHT, isEye };
})();
