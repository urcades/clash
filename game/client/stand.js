// The armour stand (6d, slice 1): each body's own stand, its mannequins,
// and hold-E to take a piece.
//
// Each body's stand is four mannequins, one per suit (cloth, mail, light
// plate, heavy plate), along a side wall of its own half: the player's on
// the −x wall near the player's spawn (z = −4), facing into the arena (+x),
// the clone's mirrored through the arena's middle on the +x wall. A
// mannequin is a dark post with a head and shoulders; each piece hanging
// on it (the `stand` lines after `armour` in the `floor` frame: Net's
// `stand`, a map body → [{ item, suit, piece }]) is drawn from its item's
// voxels where it would sit on the body: each voxel at its part's rest-pose
// origin (Voxels.origins) plus its cell, as worn armour is. A taken piece
// leaves its place bare. Nothing about a mannequin blocks movement: a body
// walks through it.
//
// Taking: within REACH of a mannequin of its own stand (horizontally, from
// the feet) and facing it within FACING (the rack's numbers), the piece
// aimed at is picked by where the look (the eye and the camera's look,
// with its pitch) meets the mannequin's middle plane: the nearest piece's
// middle, up and down and left and right. It is lit while in reach. A
// place whose piece the body wears from that suit can be aimed at too (its
// middle known from when it hung): a take there takes it off. In the
// overhead camera (no pitch) the target is the highest kind that still
// hangs: each hold takes the next piece down. Holding E for Rack.HOLD_S
// sends `don <body> <suit> <piece>` (the server's armour::don: a pair is
// taken together, the piece worn of that kind goes back to its own place,
// at a bare place the worn piece goes back). A pair is aimed at by either
// side.
window.Stand = (() => {
  // the player's stand's wall (x, negative) and its middle along it (z):
  // the place's `stand` anchor (the old room's −12 and −4: the player's
  // spawn; the arena's keep's west wall's inner face); the clone's
  // mirrored through the middle (setPlace)
  let WALL = 12, CENTRE_Z = -4, FLOOR = 0;
  const OUT = 0.6; // (m) how far a mannequin stands off its wall
  const SPACING = 0.9; // (m) between mannequins
  const REACH = 1.6, FACING = (50 * Math.PI) / 180; // as the rack's
  // (the gun range: its stands hang power armour too, a fifth mannequin;
  // the range's plan names its square, which the ring's does not)
  const SUITS = [1, 2, 3, 4], POWER = 6;
  const SUIT_NAMES = ["none", "padded cloth", "mail", "light plate", "heavy plate", "works plate", "power armour"];
  // The kinds, head to feet (the server's armour::KINDS), and their names.
  const KINDS = [[0], [1], [2], [3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]];
  const KIND_NAMES = ["helmet", "gorget", "cuirass", "fauld", "upper arms", "forearms", "gauntlets", "thighs", "shins", "boots"];
  const kindOf = (piece) => KINDS.findIndex((k) => k.includes(piece));
  // The pieces each suit has (the server's armour::spec): plate all
  // sixteen, mail and cloth none of the gauntlets and boots.
  const has = (suit, piece) => suit >= 3 || (suit >= 1 && piece !== 8 && piece !== 9 && piece !== 14 && piece !== 15);
  // The drawn bodies: DRAW + 4 × (body − 1) + (suit − 1), 160..167 (clear
  // of the rack's 110..149 and the belts' 900..).
  const DRAW = 160;
  const POST_RGB = [44, 42, 40], HEAD_RGB = [64, 60, 56];
  const LIT = [255, 232, 150], LIT_MIX = 0.45;

  // Each mannequin: { body, suit, pos (world, feet), facing ([x, z], the
  // way it faces), yaw (its turn about y: local +z to `facing`), draw (its
  // drawn body) }.
  const MANNEQUINS = [];
  function layout() {
    MANNEQUINS.length = 0;
    for (const body of [1, 2]) {
      const s = body === 1 ? 1 : -1;
      SUITS.forEach((suit, i) => {
        const z = s * (CENTRE_Z + (i - 1.5) * SPACING), x = s * (-WALL + OUT);
        // (power armour's drawn bodies 156, 157: clear of the four suits' 160..167)
        MANNEQUINS.push({ body, suit, pos: [x, FLOOR, z], facing: [s, 0], draw: suit === POWER ? DRAW - 4 + (body - 1) : DRAW + 4 * (body - 1) + (suit - 1) });
      });
    }
  }
  layout();
  // (the arena, slice 1) laid out on the place's `stand` anchor, as it changes
  function setPlace(b) {
    const a = b && b.anchors && b.anchors.get("stand");
    WALL = a ? Math.abs(a[0]) / 1000 : 12;
    CENTRE_Z = a ? a[2] / 1000 : -4;
    FLOOR = a ? a[1] / 1000 : 0; // (the Mausoleum's stand on a dais)
    const power = !!(b && b.anchors && b.anchors.get("square"));
    SUITS.splice(0, SUITS.length, 1, 2, 3, 4, ...(power ? [POWER] : []));
    layout();
  }
  if (window.Place) window.Place.listen(setPlace);
  const mannequins = () => MANNEQUINS.map((m) => ({ ...m, pos: m.pos.slice(), facing: m.facing.slice() }));

  // A world point `p` in mannequin `m`'s frame: [x (its left), y, z (out
  // in front of it)].
  function local(m, p) {
    const dx = p[0] - m.pos[0], dz = p[2] - m.pos[2], [fx, fz] = m.facing;
    return [dx * fz - dz * fx, p[1] - m.pos[1], dx * fx + dz * fz];
  }
  const localDir = (m, d) => { const [fx, fz] = m.facing; return [d[0] * fz - d[2] * fx, d[1], d[0] * fx + d[2] * fz]; };
  // Mannequin `m`'s world matrix (column-major): its cells (model cells,
  // `model`'s) turned to face `facing`, its feet at `pos`.
  function matrix(m, out = new Float32Array(16)) {
    const [fx, fz] = m.facing;
    out.fill(0);
    out[0] = fz; out[2] = -fx; out[5] = 1; out[8] = fx; out[10] = fz; out[15] = 1;
    out[12] = m.pos[0]; out[13] = m.pos[1]; out[14] = m.pos[2];
    return out;
  }

  // The mannequin nearest the feet `pos` (world) that body `body`'s own
  // stand has, within REACH and faced within FACING by `yaw` (movement.js's:
  // forward is (−sin, −cos)), with its distance: { m, d }, or null.
  function nearest(pos, yaw, body) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), cosMax = Math.cos(FACING);
    let best = null;
    for (const m of MANNEQUINS) {
      if (m.body !== body) continue;
      const dx = m.pos[0] - pos[0], dz = m.pos[2] - pos[2], d = Math.hypot(dx, dz);
      if (!(d <= REACH)) continue;
      if (d > 1e-6 && (dx * fx + dz * fz) / d < cosMax) continue;
      if (!best || d < best.d) best = { m, d };
    }
    return best;
  }

  // A piece's middle on a mannequin (metres, in its frame: [x, y]), from
  // its voxels (`cells`: { part, x, y, z }) placed by `origins` (cells) and
  // `centre` (the model's middle, `centreOf`), at `voxelMm`.
  function middle(cells, origins, centre, voxelMm) {
    if (!cells || !cells.length) return null;
    let x = 0, y = 0;
    for (const c of cells) {
      const o = origins[c.part] || [0, 0, 0];
      x += o[0] + c.x - centre[0];
      y += o[1] + c.y;
    }
    const k = voxelMm / 1000 / cells.length;
    return [x * k, y * k];
  }
  // The model's middle in x and z (cells): the hips' origin (part `hips`).
  const centreOf = (origins, hips) => [origins[hips][0], 0, origins[hips][2]];

  // What E would take now: from the eye `eye` (world) looking along `dir`
  // (world, unit; null or `over` true in the overhead camera), the body
  // `body` with its feet at `pos` and turned `yaw`: { body, suit, piece
  // (the aimed side of its kind), kind (KINDS index), on (it hangs: a take
  // puts it on; false: it is worn and a take puts it back), item (the
  // hanging item, or null), d } or null. `stand` (Net's stand for `body`:
  // [{ item, suit, piece }]), `worn` (Net's armour for `body`: [{ item,
  // piece, suit }]), `middles` (a map piece → [x, y], each piece's middle
  // on a mannequin, as last seen).
  // (armour, finished) `taker` (default `body`) takes from `body`'s stand:
  // at the other body's stand only a take, nothing put back; the target
  // then has `from` (the stand's body) and `body` the taker.
  function target({ eye, dir, over, pos, yaw, body, taker = body, stand, worn, middles }) {
    const near = nearest(pos, yaw, body);
    if (!near) return null;
    const { m, d } = near;
    const hanging = (stand || []).filter((s) => s.suit === m.suit);
    const choices = hanging.map((s) => ({ piece: s.piece, on: true, item: s.item }));
    if (taker === body) for (const w of worn || []) if (w.suit === m.suit && has(m.suit, w.piece)) choices.push({ piece: w.piece, on: false, item: null });
    if (!choices.length) return null;
    const out = (c) => ({ body: taker, from: body, suit: m.suit, piece: c.piece, kind: kindOf(c.piece), on: c.on, item: c.item, d, draw: m.draw });
    if (over || !dir || !eye) {
      // (the highest kind still hanging, its left side first)
      const on = choices.filter((c) => c.on).sort((a, b) => kindOf(a.piece) - kindOf(b.piece) || a.piece - b.piece);
      return on.length ? out(on[0]) : null;
    }
    const e = local(m, eye), v = localDir(m, dir);
    // (where the look meets the mannequin's middle plane; looking away from
    // it, the point straight ahead of the eye on it)
    const t = v[2] < -1e-6 ? -e[2] / v[2] : 0;
    const at = [e[0] + v[0] * t, e[1] + v[1] * t];
    let best = null, bestD = Infinity;
    for (const c of choices) {
      const mid = middles && middles.get(c.piece);
      if (!mid) continue;
      const dd = Math.hypot(mid[0] - at[0], mid[1] - at[1]);
      if (dd < bestD) { bestD = dd; best = c; }
    }
    return best ? out(best) : null;
  }

  // The hold's key (Rack.hold: another target starts the hold over).
  const key = (t) => (t ? `stand:${t.body}:${t.from !== undefined && t.from !== t.body ? `from${t.from}:` : ""}${t.suit}:${t.kind}` : null);
  // The line that takes `t` (`target`'s): at the other's stand it names
  // that stand.
  const line = (t) => (t.from !== undefined && t.from !== t.body ? `don ${t.body} ${t.suit} ${t.piece} ${t.from}` : `don ${t.body} ${t.suit} ${t.piece}`);
  // The hint for `t`.
  const hint = (t) => (t ? `hold E: ${t.on ? (t.from !== undefined && t.from !== t.body ? "take" : "put on") : "take off"} the ${SUIT_NAMES[t.suit]} ${KIND_NAMES[t.kind]}${t.from !== undefined && t.from !== t.body ? " from their stand" : ""}` : null);

  // Mannequin `m`'s cells (model cells: { part: 0, x, y, z, rgb }, its
  // feet at y 0, its middle at x = z = 0): a post from the floor to the
  // neck, shoulders across from arm to arm, a head; then every piece
  // hanging on it (`pieces`: [{ piece, cells }], cells as worn) where it
  // sits on the body, the piece `lit` (or none) lit. `origins`
  // (Voxels.origins, cells), `parts` ({ hips, neck, head, upperLeft,
  // upperRight }: part indices).
  function model(origins, parts, pieces, lit) {
    const out = new Map();
    const put = (x, y, z, rgb) => out.set(`${x},${y},${z}`, { part: 0, x, y, z, rgb });
    const c = centreOf(origins, parts.hips);
    const neck = origins[parts.neck], head = origins[parts.head];
    const l = origins[parts.upperLeft], r = origins[parts.upperRight];
    const neckY = neck[1];
    for (let y = 0; y <= neckY; y++) for (const x of [-1, 0]) for (const z of [-1, 0]) put(x, y, z, POST_RGB);
    const sy = Math.round((l[1] + r[1]) / 2), [x0, x1] = [l[0] - c[0], r[0] - c[0]].sort((a, b) => a - b);
    for (let x = x0; x <= x1; x++) for (const y of [sy - 1, sy]) for (const z of [-1, 0]) put(x, y, z, POST_RGB);
    const hx = head[0] - c[0], hz = head[2] - c[2];
    for (let y = head[1] + 1; y <= head[1] + 8; y++) for (let x = hx - 3; x <= hx + 3; x++) for (let z = hz - 3; z <= hz + 3; z++) put(x, y, z, HEAD_RGB);
    for (const p of pieces || []) {
      const glow = lit !== null && lit !== undefined && KINDS[kindOf(lit)].includes(p.piece);
      for (const v of p.cells || []) {
        const o = origins[v.part] || [0, 0, 0];
        const rgb = glow ? v.rgb.map((k, i) => Math.round(k + (LIT[i] - k) * LIT_MIX)) : v.rgb;
        put(o[0] + v.x - c[0], o[1] + v.y, o[2] + v.z - c[2], rgb);
      }
    }
    return Array.from(out.values());
  }

  return { setPlace, mannequins, nearest, target, key, line, hint, model, matrix, middle, centreOf, local, kindOf, has, KINDS, KIND_NAMES, SUIT_NAMES, REACH, FACING, DRAW };
})();
