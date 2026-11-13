// The weapon rack on the wall behind the player's spawn, and hold-E to swap.
//
// The player spawns at z = −4 facing the clone along +z, so the wall behind
// it is the −z wall (z = −ARENA_HALF). The rack is centred on it: six places
// 0.6 m apart at 1.2 m height, place 0 at −x (the left as the player faces
// the wall), each facing into the arena (+z; yaw π in movement.js's
// convention). It stands 8 cm off the wall, inside the 0.4 m the player's
// hull keeps from it, so it blocks nothing.
//
// What hangs where is the server's `rack` frame (Net: a map place → { item,
// weapon } or null). Each weapon is drawn with its hand model (Weapons.model)
// hanging vertically, point or head down from just under the bar; the spear
// stands upright on its butt; the gloves (no model) as a small dark pair.
// The bar and pegs are a darker shade of the wall.
//
// A swap: facing a filled place within REACH (or standing within ITEM_REACH
// of a weapon on the floor; the nearer wins), holding E for HOLD_S sends
// `swap rack <place>` (or `swap floor <item body id>`); the server answers
// with `holds`, `rack` and `pieces` frames, or `error\nswap: …`. A hold
// fires once: E must be let go before it can fire again.
window.Rack = (() => {
  const COUNT = 6, SPACING = 0.6, HEIGHT = 1.2;
  const WALL_Z = -12; // Render.ARENA_HALF, the −z wall
  const OUT = 0.08; // how far the weapons hang off the wall (m)
  const REACH = 1.6, FACING = (50 * Math.PI) / 180, ITEM_REACH = 1.2;
  const HOLD_S = 0.5;
  // body ids: the bar, then one per place (110–119 are the rack's)
  const BAR = 110, FIRST = 111;
  const BAR_RGB = [62, 64, 76], PEG_RGB = [44, 45, 54], GLOVE_RGB = [70, 48, 34];

  // Each place: { place, pos (world, metres: where the weapon hangs from),
  // yaw (the way it faces) }.
  const PLACES = Array.from({ length: COUNT }, (_, p) => ({
    place: p, pos: [(p - (COUNT - 1) / 2) * SPACING, HEIGHT, WALL_Z + OUT], yaw: Math.PI,
  }));
  const places = () => PLACES.map((p) => ({ place: p.place, pos: p.pos.slice(), yaw: p.yaw }));

  // The rack as a fresh arena has it (the server's spawn): place 0 empty
  // (the player holds its broadsword), the others filled.
  const SPAWN = () => new Map([[0, null], [1, { item: 3, weapon: "mace" }], [2, { item: 4, weapon: "morning-star" }],
    [3, { item: 5, weapon: "spear" }], [4, { item: 6, weapon: "dagger" }], [5, { item: 7, weapon: "gloves" }]]);

  // How a weapon is named on screen.
  const name = (weapon) => String(weapon).replace(/-/g, " ");

  // The swap target from where the player stands (`pos`, world, feet) and
  // looks (`yaw`): a filled rack place within REACH and within FACING of
  // straight ahead, or a weapon on the floor (`items`: { id, weapon, pos })
  // within ITEM_REACH, whichever is nearer (horizontal distances):
  // { kind: "rack", place, item, weapon, d } or { kind: "floor", id,
  // weapon, d }; null when there is none.
  function nearest(pos, yaw, rack, items) {
    let best = null;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), cosMax = Math.cos(FACING);
    for (const p of PLACES) {
      const r = rack && rack.get(p.place);
      if (!r || !r.weapon) continue;
      const dx = p.pos[0] - pos[0], dz = p.pos[2] - pos[2], d = Math.hypot(dx, dz);
      if (!(d <= REACH)) continue;
      if (d > 1e-6 && (dx * fx + dz * fz) / d < cosMax) continue;
      if (!best || d < best.d) best = { kind: "rack", place: p.place, item: r.item, weapon: r.weapon, d };
    }
    for (const it of items || []) {
      if (!it || !it.weapon || !it.pos) continue;
      const d = Math.hypot(it.pos[0] - pos[0], it.pos[2] - pos[2]);
      if (!(d <= ITEM_REACH)) continue;
      if (!best || d < best.d) best = { kind: "floor", id: it.id, weapon: it.weapon, d };
    }
    return best;
  }

  // Whether a swap may be aimed at all: the panel shut (`panel` false), no
  // swing or charge running (`swinging` false), the socket open.
  const allowed = (panel, swinging, connected) => !panel && !swinging && !!connected;

  // The line that asks for the swap of `target` (from `nearest`).
  const line = (target) => (target.kind === "rack" ? `swap rack ${target.place}` : `swap floor ${target.id}`);

  // Holding E: { t (seconds held toward a swap), fired (this hold has
  // swapped) }.
  const holdState = () => ({ t: 0, fired: false });
  // One frame of the hold: `down` (E is held), `dt` seconds, `allowed` (a
  // target, no swing or charge, the panel shut, connected: otherwise the
  // hold starts over). True once, on the frame it has been held HOLD_S; it
  // fires again only after E is let go.
  function hold(state, down, dt, allowed = true) {
    if (!down) {
      state.t = 0;
      state.fired = false;
      return false;
    }
    if (state.fired) return false;
    if (!allowed) {
      state.t = 0;
      return false;
    }
    state.t += dt > 0 ? Math.min(dt, 0.1) : 0;
    if (state.t < HOLD_S) return false;
    state.fired = true;
    state.t = 0;
    return true;
  }
  // How far the hold has come, 0..1.
  const progress = (state) => Math.max(0, Math.min(1, state.t / HOLD_S));
  const clearHold = (state) => { state.t = 0; state.fired = false; };

  // The hint for `target` (from `nearest`), or null when there is none.
  // `held` (what the player holds, Weapons.held) is not named: the swap
  // takes the faced weapon whatever is in the hand.
  const hint = (target, held) => (target ? `hold E: take the ${name(target.weapon)}` : null);

  // What the rack shows for the `rack` frame: per filled place its body id
  // and weapon, in place order.
  function shown(rack) {
    const out = [];
    for (const p of PLACES) {
      const r = rack && rack.get(p.place);
      if (r && r.weapon) out.push({ place: p.place, body: FIRST + p.place, weapon: r.weapon });
    }
    return out;
  }

  // The bar and its pegs as model cells ({ part, x, y, z, rgb }), drawn by
  // `barMatrix`: a bar the rack's width, its middle at height HEIGHT, a peg
  // standing out under it at each place.
  function bar(voxelMm) {
    const m = voxelMm / 1000, cells = [];
    const half = Math.round((COUNT * SPACING) / 2 / m), tall = Math.max(2, Math.round(0.05 / m));
    for (let x = -half; x < half; x++) for (let y = 0; y < tall; y++) for (let z = 0; z < 2; z++) cells.push({ part: 0, x, y, z, rgb: BAR_RGB });
    for (const p of PLACES) {
      const x = Math.round(p.pos[0] / m);
      for (let z = 2; z < 2 + Math.max(2, Math.round(0.05 / m)); z++) cells.push({ part: 0, x, y: 0, z, rgb: PEG_RGB });
    }
    return cells;
  }
  // The bar's world matrix (column-major): its cells' origin on the wall.
  function barMatrix(voxelMm, out = new Float32Array(16)) {
    const m = voxelMm / 1000;
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    out[12] = 0;
    out[13] = HEIGHT - m;
    out[14] = WALL_Z + m / 2;
    return out;
  }

  // The gloves as they hang on the rack: two small dark blocks.
  function gloves(voxelMm) {
    const m = voxelMm / 1000, cells = [];
    const w = Math.max(2, Math.round(0.08 / m)), h = Math.max(3, Math.round(0.11 / m)), gap = Math.max(1, Math.round(0.02 / m));
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -gap - w : gap;
      for (let x = x0; x < x0 + w; x++) for (let y = -h; y < 0; y++) for (let z = 0; z < 2; z++) cells.push({ part: 0, x, y, z, rgb: GLOVE_RGB });
    }
    return cells;
  }

  // The world matrix (column-major) of a weapon model hanging at `place`:
  // `row` the weapon's row (its grip_mm), `style` its swing family
  // (Weapons.style). A blade or a haft hangs point or head down from just
  // under the bar (the model turned half a turn about z: its broad side
  // still faces out); the spear stands upright on its butt; the gloves'
  // rack model (`gloves`) hangs as it is.
  function matrix(place, row, style, voxelMm, out = new Float32Array(16)) {
    const p = PLACES[place], m = voxelMm / 1000;
    out.fill(0);
    out[10] = out[15] = 1;
    out[12] = p.pos[0];
    out[14] = p.pos[2];
    if (style === "spear") {
      out[0] = out[5] = 1;
      out[13] = ((row && row.grip_mm) || 0) / 1000 + m; // the butt on the floor
    } else if (style === "fists") {
      out[0] = out[5] = 1;
      out[13] = p.pos[1] - m;
    } else {
      out[0] = out[5] = -1;
      out[13] = p.pos[1] - 2 * m; // the base (guard) just under the bar
    }
    return out;
  }

  return {
    places, nearest, allowed, line, holdState, hold, progress, clearHold, hint, name, shown, bar, barMatrix, gloves, matrix, SPAWN,
    BAR, FIRST, HOLD_S, REACH, ITEM_REACH, COUNT,
  };
})();
