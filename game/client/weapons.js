// Weapons: each weapon's voxel model built from its row (the `arms`
// message's), what a body holds (the server's `holds`), and the figures
// along a weapon's length.
//
// A weapon row has `grip_mm` (from the palm to the end of the grip, the
// base), `length_mm` (base to tip; older rows only `blade_mm`), `hands` and
// `zones`: stretches from the base, `from_mm`..`to_mm`, each with its own
// contact (edged, blunt, piercing), half thickness and flags (pointed, soft,
// spikes). A row without zones is one zone of its top-level figures.
//
// Every model is laid out as the sword's (Attack.sword): part 0, the weapon
// running up +y from y = 0 at the base to row n − 1 at the tip (n = the
// whole voxels in its length, at least 3: never drawn past the tip), the grip below y = 0 down to −grip / voxel, its centre
// line half a voxel in from x = 0 (between columns −1 and 0) at z = 0. So
// Attack.swordMatrix (Attack.itemMatrix: a shield's plateMatrix, any other
// weapon's swordMatrix) and Attack.blade place any of them in the hand from
// `grip_mm` and `length_mm`. Its shape follows its zones:
// - one edged zone: the sword (Attack.sword, unchanged); pointed, the
//   dagger: the same short blade ending in a point, a small guard;
// - a piercing zone last: the spear, a thin dark shaft over the rest and a
//   pale leaf-shaped head over the piercing zone;
// - a blunt zone last after another: a wooden haft and a steel head over
//   that zone, as wide either side of the centre line as the zone's half
//   thickness: flanged (the mace), or a ball with one-voxel spikes when the
//   zone has spikes (the morning star);
// - an edged zone last after a blunt one (the axe): as the mace, its head
//   the edged zone's;
// - a soft zone (the gloves): no model in the hand's grip; they are drawn
//   on the hands instead (`glove`: a boxing glove on each);
// - a plate (a shield, stage 3D-3: Attack.plateOf): not laid out as the
//   sword's but in the plate's own frame (Attack.plateMatrix): cell (x, y, z)
//   at across x and along y voxels from the outline's (0, 0), every cell
//   whose centre is inside the outline, one layer per voxel of the plate's
//   thickness (at least one), z = 0 innermost; the outer layer the face's
//   material's colour (wood: the mace's haft's brown; iron: the mace's
//   head's), wood behind;
// - anything else: a plain steel bar the weapon's length.
//
// The gloves (`glove`, `gloves`): a large rounded boxing glove for each
// hand, a ball of leather centred on the fist (GLOVE_*: slightly longer
// along the forearm than across, flattened a little on the knuckle face)
// with a short cream cuff round the wrist, laid out in the hand bone's own
// frame (metres: the wrist at the origin, the knuckles toward −y, the
// curled fingers toward +z; a cell's centre is its index × the voxel), so
// the hand's bone matrix draws it on the hand. It encloses the fist's
// strike segment (the wrist to `length_mm`, 110, along −y): what is drawn
// is what hits. The left hand's frame is the right's mirrored in x.
window.Weapons = (() => {
  const RIGHT = 1;
  // colours by shape (`colours`); the sword's are Attack.sword's own
  const STEEL = [188, 194, 204], GUARD = [120, 96, 60], HILT = [70, 52, 40];
  const DARK_WOOD = [74, 50, 32], WOOD = [112, 78, 48], PALE = [214, 218, 224], IRON = [96, 100, 108];
  const RAG = [92, 78, 58], CLAY = [148, 86, 56];
  // (modern guns) black polymer, dark gunmetal, olive drab, the scope's glass
  const POLYMER = [40, 42, 44], GUNMETAL = [70, 74, 82], DRAB = [86, 92, 64], GLASS = [90, 140, 170], CHARGE_GLOW = [120, 240, 170], BEAM_GLOW = [255, 220, 170]; // (hazards, slice 3) a torch's rag, an oil pot's clay
  const COLOURS = {
    sword: { blade: STEEL, guard: GUARD, grip: HILT },
    dagger: { blade: STEEL, guard: GUARD, grip: HILT },
    spear: { shaft: DARK_WOOD, head: PALE, socket: IRON },
    mace: { haft: WOOD, head: STEEL, butt: IRON },
    star: { haft: WOOD, head: STEEL, spikes: PALE, butt: IRON },
    bar: { bar: STEEL },
    shield: { wood: WOOD, iron: STEEL },
    none: {},
  };

  // The boxing glove (see the header), metres in the right hand's frame:
  // the ball's centre and half-axes (x across the knuckles, y along the
  // forearm, z through the palm), the knuckle face's flat (how far below
  // the centre), and the cuff (an upright ellipse round the wrist from
  // just inside the ball to above the wrist). Saddle-brown leather: an
  // orange-brown with real green in it, a different hue from blood paint
  // (crimson, Paint's [107, 8, 10]), sores (dark red) and bruises
  // (blue-purple), and lighter than both; the cuff cream.
  const GLOVE_CENTRE = [-0.02, -0.068, 0.028], GLOVE_HALF = [0.074, 0.084, 0.078], GLOVE_FLAT = 0.064;
  const GLOVE_CUFF = { centre: [-0.02, 0.006] /* x, z */, half: [0.052, 0.05], from: -0.03, to: 0.05 };
  const GLOVE_RGB = [158, 98, 46], CUFF_RGB = [222, 208, 176];
  // The glove's voxels for `side` ("left" or "right"), at voxels of
  // `voxelMm`: [{ part, x, y, z, rgb }] (`part` 0, or as given).
  function glove(voxelMm, side = "right", part = 0) {
    const v = voxelMm / 1000, out = [], m = side === "left" ? -1 : 1;
    const [cx, cy, cz] = GLOVE_CENTRE, [hx, hy, hz] = GLOVE_HALF, k = GLOVE_CUFF;
    const lo = (a) => Math.floor(a / v) - 1, hi = (a) => Math.ceil(a / v) + 1;
    for (let i = lo(cx - hx); i <= hi(cx + hx); i++) for (let j = lo(cy - hy); j <= hi(k.to); j++) for (let l = lo(cz - hz); l <= hi(cz + hz); l++) {
      const x = i * v, y = j * v, z = l * v;
      const dx = (x - cx) / hx, dy = (y - cy) / hy, dz = (z - cz) / hz;
      const ball = dx * dx + dy * dy + dz * dz <= 1 && y >= cy - GLOVE_FLAT;
      const ex = (x - k.centre[0]) / k.half[0], ez = (z - k.centre[1]) / k.half[1];
      const cuff = !ball && y >= k.from && y <= k.to && ex * ex + ez * ez <= 1;
      if (ball || cuff) out.push({ part, x: m * i, y: j, z: l, rgb: ball ? GLOVE_RGB : CUFF_RGB });
    }
    return out;
  }
  // Both gloves as one model: the left on part 0, the right on part 1 (the
  // pair drawn with the two hands' bone matrices: Attack.gloveMatrices).
  const gloves = (voxelMm) => [...glove(voxelMm, "left", 0), ...glove(voxelMm, "right", 1)];

  const lengthOf = (weapon) => Number(weapon.length_mm ?? weapon.blade_mm) || 0;

  // The weapon's zones, base to tip; one made of its top-level figures when
  // the row has none.
  function zones(weapon) {
    if (Array.isArray(weapon.zones) && weapon.zones.length) return weapon.zones;
    return [{
      from_mm: 0, to_mm: lengthOf(weapon), contact: weapon.contact, half_thickness_mm: Number(weapon.half_thickness_mm) || 0,
      contact_area: weapon.contact_area, pointed: false, soft: false, spikes: 0,
    }];
  }

  // The zone at `mm` from the base: the one with from_mm <= mm < to_mm, the
  // last one at its own to_mm (the tip), null off the weapon (as the
  // server's Weapon::zone_at).
  function zoneAt(weapon, mm) {
    const list = zones(weapon);
    for (const z of list) if (z.from_mm <= mm && mm < z.to_mm) return z;
    const last = list[list.length - 1];
    return last && mm === last.to_mm ? last : null;
  }

  // The contact distance (metres) for the weapon at voxels of `voxelMm`,
  // from its thickest zone (Cut.reach).
  const reach = (weapon, voxelMm) => window.Cut.reach(weapon, voxelMm);

  // Which model the row makes (see the header).
  function shape(weapon) {
    if (window.Attack.plateOf(weapon)) return "shield"; // (Attack is loaded first: without it, this fails loudly)
    const list = zones(weapon), last = list[list.length - 1];
    if (list.some((z) => z.soft)) return "none";
    if (list.length === 1 && last.contact === "edged") return last.pointed ? "dagger" : "sword";
    if (last.contact === "piercing") return "spear";
    if (last.contact === "blunt" && list.length > 1) return last.spikes > 0 ? "star" : "mace";
    // (an edged head on a blunt haft, the axe: a haft and a steel head, as the mace's)
    if (last.contact === "edged" && list.length > 1 && list[0].contact === "blunt") return "mace";
    return "bar";
  }

  // The colours the weapon's model uses, by name.
  const colours = (weapon) => COLOURS[shape(weapon)];

  // How many rows the model has: the whole voxels in its length (at least 3).
  const rowsOf = (weapon, voxelMm) => Math.max(3, Math.floor(lengthOf(weapon) / voxelMm + 1e-9));

  // ---- a weapon's own look (drawing only) ----
  // The second row's weapons each have a model of their own, by id (LOOKS),
  // laid out as every model is (the base at y = 0, the tip at row n − 1, the
  // grip below, the centre line between columns −1 and 0) and never past the
  // tip. Drawing only: what a weapon hits with is its row's zones, as ever.
  // The cutting edge of a single-edged blade is on EDGE_SIDE of x, its back
  // on the other (flip the sign if a blade is seen swung back-first).
  const EDGE_SIDE = -1;
  const BRASS = [176, 141, 72], COPPER = [168, 112, 78], WRAP = [38, 36, 40], WRAP_PALE = [206, 200, 182], LEATHER = [58, 44, 34];
  const FULLER = [150, 156, 168], EDGE_RGB = [226, 230, 236];
  // (items as matter, slice 2b) volcanic glass: near black, and its knapped
  // edge a paler grey-violet
  const OBSIDIAN = [44, 38, 58], FLAKE = [104, 96, 128];
  function looked(id, weapon, voxelMm) {
    const draw = LOOKS[id];
    if (!draw) return null;
    const out = [], cells = new Map(), v = voxelMm;
    const n = rowsOf(weapon, v), g = Math.max(2, Math.round(weapon.grip_mm / v)), len = lengthOf(weapon);
    const put = (x, y, z, rgb) => {
      if (y > n - 1) return;
      const k = `${x},${y},${z}`;
      if (cells.has(k)) out[cells.get(k)].rgb = rgb;
      else { cells.set(k, out.length); out.push({ part: 0, x, y, z, rgb }); }
    };
    const col = (mm) => Math.round(mm / v);
    // a span of columns from `lo` to `hi` mm across (x, the edge's side positive), at least one
    const span = (y, lo, hi, rgb, zh = 0) => {
      const a = EDGE_SIDE > 0 ? lo : -hi, b = EDGE_SIDE > 0 ? hi : -lo;
      const x0 = col(a), x1 = Math.max(x0, col(b) - 1);
      for (let x = x0; x <= x1; x++) for (let z = -zh; z <= zh; z++) put(x, y, z, rgb);
    };
    // rows y0..y1, each spanned as `at(t, y)` says (t 0..1 along them): [lo, hi] mm, or null for none
    const run = (y0, y1, at, rgb, zh = 0) => {
      for (let y = y0; y <= y1; y++) {
        const r = at(y1 > y0 ? (y - y0) / (y1 - y0) : 0, y);
        if (r) span(y, r[0], r[1], typeof rgb === "function" ? rgb(y) : rgb, zh);
      }
    };
    const grip = (rgb, half = 15) => run(-g, -1, () => [-half, half], rgb);
    const guard = (half, rgb, y = -1, zh = 1) => span(y, -half, half, rgb, zh);
    const pommel = (rgb, half = 30) => { span(-g - 1, -half, half, rgb, 1); span(-g - 2, -half + v, half - v, rgb, 0); };
    draw({ put, span, run, grip, guard, pommel, n, g, v, len, row: (mm) => Math.max(0, Math.min(n - 1, Math.round(mm / v))) });
    return out;
  }
  // A bow's stave (the bow, the longbow), its lower limb `lowMm` long.
  function stave(d, lowMm) {
    const low = -Math.round(lowMm / d.v); // (the lower limb's end row)
    const bend = (y) => { const t = y >= 0 ? y / (d.n - 1) : (y + d.g) / (low + d.g); return -Math.round(3 * Math.max(0, t) * Math.max(0, t)); };
    for (let y = low; y <= d.n - 1; y++) {
      const handle = y < 0 && y >= -d.g;
      d.put(handle ? 0 : bend(y), y, 0, handle ? LEATHER : WOOD);
      if (handle) d.put(-1, y, 0, LEATHER);
    }
    for (let y = low + 1; y <= d.n - 2; y++) d.put(-4, y, 0, WRAP_PALE);
  }
  const LOOKS = {
    // a sabre: a deep curve back from the edge, the blade swelling before a clipped point, a short guard, a hooked pommel
    scimitar: (d) => {
      d.grip(HILT);
      d.guard(55, BRASS);
      d.span(-d.g - 1, -15, 35, BRASS, 1);
      d.span(-d.g - 2, 5, 45, BRASS, 0);
      d.run(0, d.n - 1, (t) => {
        const back = -17 - 190 * t * t, w = t < 0.72 ? 34 + 26 * (t / 0.72) : 60 * (1 - (t - 0.72) / 0.28) + 4;
        return [back, back + Math.max(d.v, w)];
      }, STEEL);
    },
    // a straight back and an edge that swells to a broad belly, then clipped to a point at the back; a cross and a round pommel
    falchion: (d) => {
      d.grip(LEATHER);
      d.guard(70, COPPER);
      d.span(0, -80, -60, COPPER, 0);
      d.span(-2, 60, 80, COPPER, 0);
      d.pommel(COPPER, 32);
      d.run(0, d.n - 1, (t) => {
        const hi = t < 0.8 ? 17 + 80 * (t / 0.8) : 97 - 96 * ((t - 0.8) / 0.2);
        return [-17, Math.max(-17 + d.v, hi)];
      }, STEEL);
      d.run(1, d.row(d.len * 0.6), () => [-17, -17 + d.v], FULLER);
    },
    // a plain wooden handle with no guard, a broad blade widening to a rounded end
    machete: (d) => {
      d.run(-d.g, -1, (t) => [-16 - 6 * (1 - t), 16 + 6 * (1 - t)], WOOD);
      d.span(-d.g - 1, -22, 30, WOOD, 0);
      d.run(0, d.n - 1, (t) => [-20, t < 0.85 ? 24 + 46 * t : 63 - 60 * ((t - 0.85) / 0.15)], STEEL);
      d.run(0, d.n - 1, (t) => (t < 0.85 ? [24 + 46 * t - d.v, 24 + 46 * t] : null), EDGE_RGB);
    },
    // a long wrapped grip, a small round guard, a slim blade in a strong even curve to a slanted point
    katana: (d) => {
      d.run(-d.g, -1, () => [-16, 16], (y) => ((y & 1) ? WRAP : WRAP_PALE));
      d.span(-d.g - 1, -16, 16, WRAP, 0);
      for (const z of [-2, -1, 0, 1, 2]) for (let x = -3; x <= 2; x++) if (Math.abs(x + 0.5) + Math.abs(z) <= 3.5) d.put(x, -1, z, WRAP);
      d.span(0, -16, 16, BRASS, 0);
      const bend = (t) => -190 * t * t;
      d.run(1, d.n - 1, (t) => (t > 0.96 ? [bend(t) - 16, bend(t) - 16 + d.v] : [bend(t) - 16, bend(t) + 18]), STEEL);
      d.run(1, d.n - 1, (t) => (t > 0.96 ? null : [bend(t) + 18 - d.v * 0.6, bend(t) + 18]), EDGE_RGB);
    },
    // a needle of a blade behind a cup guard, long quillons and a knuckle bow down to the pommel
    rapier: (d) => {
      d.grip(WRAP, 11);
      for (let y = -2; y <= 0; y++) {
        const r = 3.6 + y; // (a cup, open toward the hand)
        for (let x = -5; x <= 4; x++) for (let z = -4; z <= 4; z++) {
          const q = Math.hypot(x + 0.5, z);
          if (q <= r && (y === -2 || q > r - 1.2)) d.put(x, y, z, BRASS);
        }
      }
      d.span(-3, -110, 110, BRASS, 0);
      for (let y = -d.g; y <= -3; y++) d.span(y, 70, 70 + d.v, BRASS, 0);
      d.span(-d.g - 1, -12, 70 + d.v, BRASS, 0);
      d.pommel(BRASS, 20);
      d.run(1, d.n - 1, () => [0, d.v], EDGE_RGB);
    },
    // a great sword: a very long grip and a heavy pommel, a wide cross with turned ends, a leather-bound ricasso under two lugs, then the long blade
    zweihander: (d) => {
      d.grip(LEATHER, 18);
      d.pommel(IRON, 36);
      d.guard(170, IRON);
      for (const sgn of [-1, 1]) { d.span(0, sgn > 0 ? 150 : -170, sgn > 0 ? 170 : -150, IRON, 0); }
      const lug = d.row(200);
      d.run(0, lug - 1, () => [-22, 22], LEATHER);
      for (let i = 0; i < 3; i++) d.span(lug + i, -80 + 22 * i, 80 - 22 * i, STEEL, 0);
      d.run(lug + 3, d.n - 1, (t) => { const h = t > 0.93 ? 30 * (1 - (t - 0.93) / 0.07) + 2 : 30; return [-h, h]; }, STEEL);
      d.run(lug + 3, d.row(d.len * 0.7), () => [-d.v / 2, d.v / 2], FULLER);
    },
    // a broad, heavy blade cut off square, a fuller down its middle, a plain cross and a two-handed grip
    "executioners-sword": (d) => {
      d.grip(WRAP, 17);
      d.pommel(BRASS, 34);
      d.guard(120, BRASS);
      d.run(0, d.n - 1, () => [-50, 50], STEEL);
      d.run(1, d.row(d.len * 0.55), () => [-d.v / 2, d.v / 2], FULLER);
      for (const y of [d.n - 4, d.n - 3]) d.span(y, -d.v / 2, d.v / 2, WRAP, 0); // (the hole near the end)
    },
    // a long haft and a great block of iron across it
    sledgehammer: (d) => {
      d.run(-d.g, d.n - 1, () => [-15, 15], WOOD);
      d.span(-d.g - 1, -18, 18, DARK_WOOD, 1);
      for (let y = d.n - 5; y <= d.n - 1; y++) {
        const rim = y === d.n - 5 || y === d.n - 1;
        d.span(y, -90, 90, IRON, 2);
        d.span(y, -110, -90, rim ? IRON : STEEL, 2);
        d.span(y, 90, 110, rim ? IRON : STEEL, 2);
      }
    },
    // (slice 2b) the obsidian blade: a leather-wrapped wooden grip, a small
    // wooden guard, a broad leaf of black glass swelling past its middle to
    // a point, its knapped edges paler
    obsidian: (d) => {
      d.grip(LEATHER, 15);
      d.span(-d.g - 1, -18, 18, WOOD, 0);
      d.guard(40, WOOD, -1, 0);
      const half = (t) => (t > 0.85 ? 4 + 30 * (1 - (t - 0.85) / 0.15) : 22 + 12 * Math.sin(Math.PI * t / 0.85 * 0.5 + Math.PI * 0.25));
      d.run(0, d.n - 1, (t) => [-half(t), half(t)], OBSIDIAN);
      d.run(0, d.n - 1, (t) => [half(t) - d.v, half(t)], FLAKE);
      d.run(0, d.n - 1, (t) => [-half(t), -half(t) + d.v], FLAKE);
    },
    // (the bow, ranged slice 1) a wooden stave held at its middle: a
    // leather-bound handle, the two limbs bowed back toward the string a
    // little more toward their tips, the string straight between the tips
    // (drawn only, in the pale wrap's colour)
    bow: (d) => stave(d, 810),
    // (ranged part 3, slice 5) the longbow: the same, its lower limb 1010 mm
    longbow: (d) => stave(d, 1010),
    // (firearms, slice 1) the pistol, its barrel along the length (the
    // look, in the gun pose): a steel slide from behind the hand to the
    // muzzle, offset to the edge side of the hand; the dark grip under it
    // in the hand, its butt past the fist; a small trigger guard ahead of
    // the grip, under the slide
    pistol: (d) => {
      d.run(-d.g, d.n - 2, () => [20, 60], STEEL);
      d.span(d.n - 1, 20, 60, IRON);
      d.run(-d.g, 0, () => [-60, 20], WRAP);
      d.span(1, 0, 20, IRON);
      d.span(2, -20, 20, IRON);
    },
    // (firearms, slice 3) the revolver: a long steel barrel along the
    // look, the round iron cylinder over the hand, the frame behind it, the
    // dark wooden grip under, its butt past the fist; a trigger
    revolver: (d) => {
      d.run(0, d.n - 1, () => [25, 55], STEEL);
      d.run(0, 2, () => [5, 75], IRON, 1);
      d.run(-d.g, -1, () => [20, 60], STEEL);
      d.run(-d.g - 2, -1, () => [-70, 20], DARK_WOOD);
      d.span(1, -20, 5, IRON);
    },
    // (firearms, slice 3) the rifle: a wooden stock behind the trigger
    // hand, deeper toward its butt (the shoulder); the iron receiver over
    // the hand with a curved magazine under it; the steel barrel on to the
    // muzzle, a wooden fore-end under its first part (the other hand)
    rifle: (d) => {
      const butt = Math.round(320 / d.v);
      d.run(-butt, -1, (t) => [-100 + 70 * t, 40], WOOD);
      d.run(0, 6, () => [-10, 55], IRON);
      d.run(2, 5, (t) => [-110 + 20 * t, -10], IRON);
      d.run(7, d.n - 1, () => [15, 40], STEEL);
      d.run(7, 16, () => [-15, 15], WOOD);
      d.span(d.n - 1, 5, 50, IRON);
    },
    // (Shellshock) the pump shotgun: a wooden stock to the shoulder, an
    // iron receiver over the hand, the barrel with the magazine tube under
    // it and a wooden pump on the tube (the other hand)
    shotgun: (d) => {
      const butt = Math.round(320 / d.v);
      d.run(-butt, -1, (t) => [-100 + 70 * t, 40], WOOD);
      d.run(0, 6, () => [-15, 55], IRON);
      d.run(7, d.n - 1, () => [20, 50], STEEL);
      d.run(7, d.n - 3, () => [-10, 15], IRON);
      d.run(8, 15, () => [-25, 20], WOOD);
    },
    // (Shellshock, Blocks' carbine) shorter than the rifle: a stock, the
    // iron receiver with a long straight magazine under it (sixty), the
    // barrel to the muzzle, a hand guard under its first part
    carbine: (d) => {
      const butt = Math.round(280 / d.v);
      d.run(-butt, -1, () => [-70, 35], IRON);
      d.run(0, 6, () => [-10, 50], IRON);
      d.run(2, 4, () => [-150, -10], IRON);
      d.run(7, d.n - 1, () => [15, 35], STEEL);
      d.run(7, 14, () => [-15, 15], IRON);
    },
    // (modern guns, slice 1) the sniper: a long drab stock with a cheek
    // rest, a dark receiver with the bolt's knob, a scope on top, a long
    // heavy barrel to a broad muzzle brake
    sniper: (d) => {
      const butt = Math.round(380 / d.v);
      d.run(-butt, -1, (t) => [-110 + 80 * t, 45], DRAB);
      d.run(-butt + 2, -butt + 6, () => [45, 60], DRAB);
      d.run(0, 7, () => [-15, 55], GUNMETAL);
      d.run(1, 3, () => [-80, -15], GUNMETAL);
      d.span(5, -20, -10, STEEL, 1);
      d.run(-2, 9, () => [60, 90], POLYMER);
      d.span(-2, 60, 90, GLASS);
      d.span(9, 60, 90, GLASS);
      d.run(8, d.n - 3, () => [15, 45], GUNMETAL);
      d.run(d.n - 2, d.n - 1, () => [5, 55], POLYMER, 1);
    },
    // the gatling: a squat steel housing with a carry handle, a bundle of
    // barrels (three columns deep) held by two collars, a belt box under
    gatling: (d) => {
      const back = Math.round(200 / d.v);
      d.run(-back, 2, () => [-40, 60], GUNMETAL, 1);
      d.run(-back + 1, 0, () => [60, 80], POLYMER);
      d.run(-2, 4, () => [-140, -40], DRAB, 1);
      d.run(3, d.n - 1, () => [-15, 45], STEEL, 1);
      d.span(6, -25, 55, IRON, 1);
      d.span(d.n - 3, -25, 55, IRON, 1);
    },
    // the hand cannon: a big dark slab of a slide, a long barrel, a thick
    // grip
    "hand-cannon": (d) => {
      d.run(-d.g, d.n - 1, () => [15, 65], GUNMETAL);
      d.span(d.n - 1, 25, 55, POLYMER);
      d.run(-d.g - 1, -1, () => [-75, 15], POLYMER);
      d.span(1, -25, 15, IRON);
    },
    // the burst rifle: a bullpup-like slab: a drab stock and body, a
    // magazine behind the grip's line, a short sight on top, a barrel
    "burst-rifle": (d) => {
      const butt = Math.round(280 / d.v);
      d.run(-butt, 6, (t, y) => (y < 0 ? [-80 + 50 * t, 45] : [-25, 55]), DRAB);
      d.run(-butt + 2, -butt + 5, () => [-130, -80], POLYMER);
      d.run(1, 4, () => [55, 75], POLYMER);
      d.run(7, d.n - 1, () => [10, 35], GUNMETAL);
      d.run(7, 13, () => [-15, 10], DRAB);
    },
    // the LMG: a stock, a wide receiver with a round drum under it, a heavy
    // barrel with a carrying handle and a bipod folded under the muzzle
    lmg: (d) => {
      const butt = Math.round(320 / d.v);
      d.run(-butt, -1, (t) => [-90 + 60 * t, 40], POLYMER);
      d.run(0, 8, () => [-20, 60], GUNMETAL, 1);
      d.run(1, 7, (t) => [-170 + 60 * Math.abs(t - 0.5), -20], DRAB, 2);
      d.run(9, d.n - 1, () => [15, 45], STEEL);
      d.run(10, 14, () => [60, 75], POLYMER);
      d.run(d.n - 8, d.n - 2, () => [-10, 15], IRON);
    },
    // the slug gun: the pump gun's shape, darker, with a rifled barrel's
    // ribbed shroud
    "slug-gun": (d) => {
      const butt = Math.round(320 / d.v);
      d.run(-butt, -1, (t) => [-100 + 70 * t, 40], POLYMER);
      d.run(0, 6, () => [-15, 55], GUNMETAL);
      d.run(7, d.n - 1, (t, y) => [20, y % 3 === 0 ? 60 : 50], STEEL);
      d.run(7, d.n - 3, () => [-10, 15], IRON);
      d.run(8, 15, () => [-25, 20], DRAB);
    },
    // the SMG: a stubby black box over the hand, the magazine down
    // through the grip, a short barrel with a suppressor-thick muzzle
    smg: (d) => {
      d.run(-d.g, 7, () => [10, 60], POLYMER);
      d.run(-d.g - 3, -1, () => [-100, 10], POLYMER);
      d.run(8, d.n - 1, () => [20, 50], GUNMETAL);
      d.span(1, -20, 10, IRON);
    },
    // (modern guns, slice 2a) the charge pistol: a dark grip, a rounded
    // housing over the hand, a glowing emitter at the muzzle and a strip
    // of it down the side
    "charge-pistol": (d) => {
      d.run(-d.g, d.n - 2, (t) => [10, 55 + Math.round(10 * Math.sin(Math.PI * t))], DRAB);
      d.run(-d.g - 1, -1, () => [-65, 10], POLYMER);
      d.span(d.n - 1, 20, 50, CHARGE_GLOW);
      d.run(1, d.n - 3, () => [55, 65], CHARGE_GLOW);
      d.span(1, -20, 10, IRON);
    },
    // (modern guns, slice 2b) the beam gun: a stock, a long pale housing
    // banded with glowing coils, a wide emitter at the muzzle
    beam: (d) => {
      const butt = Math.round(300 / d.v);
      d.run(-butt, -1, (t) => [-80 + 50 * t, 40], POLYMER);
      d.run(0, d.n - 4, (t) => [-25, 50 + Math.round(8 * Math.sin(Math.PI * t))], GUNMETAL);
      for (let i = 3; i < d.n - 6; i += 4) d.run(i, i + 1, () => [52, 60], CHARGE_GLOW);
      d.run(d.n - 4, d.n - 1, () => [-35, 60], STEEL);
      d.span(d.n - 1, -20, 45, BEAM_GLOW);
      d.run(1, 5, () => [-60, -25], POLYMER);
    },
    // (modern guns, slice 3) the grenade launcher: a stock, a fat
    // revolving cylinder, a short wide barrel
    "grenade-launcher": (d) => {
      const butt = Math.round(300 / d.v), cyl = Math.round(180 / d.v);
      d.run(-butt, -1, (t) => [-80 + 50 * t, 40], POLYMER);
      d.run(0, cyl, () => [-60, 60], GUNMETAL, 2);
      d.run(cyl + 1, d.n - 1, () => [-24, 24], DRAB);
      d.run(d.n - 2, d.n - 1, () => [-28, 28], IRON);
      d.run(1, 4, () => [-80, -55], POLYMER);
    },
    // (modern guns, slice 4) the flamethrower: a stock, a fat tank, a
    // long nozzle with a pilot light at the tip
    flamethrower: (d) => {
      const butt = Math.round(300 / d.v), tank = Math.round(260 / d.v);
      d.run(-butt, -1, (t) => [-80 + 50 * t, 40], POLYMER);
      d.run(0, tank, () => [-90, 10], DRAB, 2);
      d.run(0, d.n - 2, () => [10, 40], GUNMETAL);
      d.span(d.n - 1, 15, 40, BEAM_GLOW);
      d.run(1, 4, () => [40, 70], POLYMER);
    },
    // (ranged part 3, slice 6) a throwing knife: a wrapped steel handle,
    // a flat leaf blade to a keen point
    "throwing-knife": (d) => {
      d.grip(WRAP);
      const half = (t) => 6 + 6 * Math.sin(Math.PI * Math.min(1, t * 1.4)) * (1 - t);
      d.run(0, d.n - 1, (t) => [-half(t), half(t)], STEEL);
    },
    // (slice 6) a javelin: a pale ash shaft, a slim steel head
    javelin: (d) => {
      d.grip(WOOD);
      const head = Math.round(80 / d.v);
      d.run(0, d.n - 1 - head, () => [-10, 10], WOOD);
      d.run(d.n - head, d.n - 1, (t) => [-10 * (1 - t) - 1, 10 * (1 - t) + 1], STEEL);
    },
    // (ranged part 3, slice 5b) a crossbow: a wooden butt and tiller along
    // the look, a steel prod across its front (the model's z, level when
    // shouldered), the string back from the prod's tips to the nut, a
    // stirrup ahead
    crossbow: (d) => {
      const butt = Math.round(260 / d.v), prodY = Math.round(450 / d.v), half = Math.round(300 / d.v), nut = Math.round(150 / d.v);
      d.run(-butt, -1, (t) => [-60 + 20 * t, 25], WOOD);
      d.run(0, prodY, () => [-20, 25], WOOD);
      d.run(2, 4, () => [-60, -20], IRON); // (the trigger)
      for (let z = -half; z <= half; z++) { d.put(1, prodY, z, STEEL); if (Math.abs(z) < half * 0.6) d.put(1, prodY + 1, z, STEEL); }
      for (let z = 1; z <= half; z++) { const y = Math.round(prodY - ((prodY - nut) * z) / half); d.put(2, y, z, WRAP_PALE); d.put(2, y, -z, WRAP_PALE); }
      for (let y = prodY + 1; y <= d.n - 1; y++) { d.put(1, y, -3, IRON); d.put(1, y, 3, IRON); }
      d.span(d.n - 1, -10, 40, IRON);
    },
    // (the bow) an arrow: a wooden shaft, the steel point its last two
    // rows, the fletching (drawn only) three vanes near its tail
    arrow: (d) => {
      for (let y = 0; y <= d.n - 3; y++) d.put(0, y, 0, WOOD);
      for (let y = d.n - 2; y <= d.n - 1; y++) d.put(0, y, 0, STEEL);
      for (let y = 1; y <= 5; y++) { d.put(-1, y, 0, WRAP_PALE); d.put(1, y, 0, WRAP_PALE); d.put(0, y, 1, WRAP_PALE); }
    },
    // (hazards, slice 3) a torch: a wooden haft, its head a bundle of
    // pitch-soaked rag bound round it, darker where it burns
    torch: (d) => {
      const head = d.row(380);
      d.run(-d.g, head - 1, () => [-13, 13], WOOD);
      for (let y = head; y <= d.n - 1; y++) d.span(y, -25, 25, y === head || y === d.n - 1 ? DARK_WOOD : RAG, 1);
    },
    // (hazards, slice 3) an oil pot: a round fired-clay belly, a narrow
    // neck stopped with a rag (held by it)
    "oil-pot": (d) => {
      d.run(-d.g, -1, () => [-20, 20], RAG, 1);
      d.run(0, d.n - 1, (t) => { const r = 20 + 50 * Math.sin(Math.PI * Math.min(1, 0.15 + t)); return [-r, r]; }, CLAY, 2);
    },
    // (weapons, batch 2) the épée: a small wrapped grip and pommel, a deep
    // bell guard open toward the blade, a stiff narrow blade to a fine point
    epee: (d) => {
      d.grip(WRAP, 11);
      d.pommel(STEEL, 16);
      for (let y = -1; y <= 1; y++) {
        const r = 1.6 + 1.1 * (y + 1); // (a bell, widening toward the blade)
        for (let x = -4; x <= 3; x++) for (let z = -3; z <= 3; z++) {
          const q = Math.hypot(x + 0.5, z);
          if (q <= r && (y === -1 || q > r - 1.2)) d.put(x, y, z, STEEL);
        }
      }
      d.run(2, d.n - 2, () => [0, d.v], STEEL);
      d.span(d.n - 1, 0, d.v, EDGE_RGB, 0);
    },
    // the ice pick: a turned wooden handle, a steel ferrule, a round spike
    "ice-pick": (d) => {
      d.run(-d.g - 1, -2, (t) => { const r = 14 - 4 * Math.abs(t - 0.4); return [-r, r]; }, WOOD);
      d.span(-1, -10, 10, STEEL, 0);
      d.run(0, d.n - 2, () => [0, d.v], STEEL);
      d.span(d.n - 1, 0, d.v, EDGE_RGB, 0);
    },
    // a long haft and a curved steel head across it: a pick to one side
    // (its point pale), a chisel to the other
    pickaxe: (d) => {
      d.run(-d.g, d.n - 1, () => [-15, 15], WOOD);
      d.span(-d.g - 1, -18, 18, DARK_WOOD, 1);
      const top = d.n - 1;
      d.span(top, -30, 30, STEEL, 1);
      d.span(top - 1, -30, 30, STEEL, 1);
      d.span(top - 2, -20, 20, STEEL, 1);
      for (let x = 1; x * d.v < 230; x++) {
        const t = (x * d.v) / 230, y = top - Math.round(2 * t * t);
        const tip = (x + 1) * d.v >= 230;
        d.span(y, x * d.v, (x + 1) * d.v, tip ? PALE : STEEL, t < 0.5 ? 1 : 0);
        if (t < 0.6) d.span(y - 1, x * d.v, (x + 1) * d.v, STEEL, 0);
        d.span(y, -(x + 1) * d.v, -x * d.v, STEEL, t < 0.5 ? 1 : 0);
        if (t > 0.8) d.span(y - 1, -(x + 1) * d.v, -x * d.v, STEEL, 0);
      }
    },
    // the glaive: a long wooden pole with a dark butt, a steel socket and a
    // broad single-edged blade, its edge swelling and sweeping up to a point
    glaive: (d) => {
      const butt = -Math.round(500 / d.v), blade = d.row(1200);
      d.run(butt, blade - 2, () => [-15, 15], WOOD);
      d.span(butt - 1, -17, 17, IRON, 1);
      d.run(blade - 2, blade, () => [-19, 19], IRON, 1);
      d.run(blade + 1, d.n - 1, (t) => {
        const edge = t < 0.6 ? 24 + 46 * (t / 0.6) : 70 - 66 * ((t - 0.6) / 0.4);
        return [-16 + 10 * t, Math.max(-16 + 10 * t + d.v, edge)];
      }, STEEL);
    },
    // the colossal sword: a slab of dark iron as wide as a man's chest,
    // a long wrapped grip, a heavy pommel and a plain bar of a guard; its
    // end blunt, cut down at its corners
    "colossal-sword": (d) => {
      d.grip(WRAP, 20);
      d.pommel(IRON, 50);
      d.guard(140, IRON, -1, 1);
      d.run(0, d.n - 1, (t) => {
        const h = t > 0.94 ? 100 - 60 * ((t - 0.94) / 0.06) : 100;
        return [-h, h];
      }, IRON);
      d.run(1, d.row(d.len * 0.5), () => [-d.v / 2, d.v / 2], FULLER);
    },
    // a haft and a broad bearded blade to one side, a bright edge, a short poll behind
    axe: (d) => {
      d.run(-d.g, d.n - 1, () => [-15, 15], WOOD);
      d.span(-d.g - 1, -18, 18, DARK_WOOD, 0);
      const top = d.n - 1, reach = 190;
      for (let x = 0; x * d.v < reach; x++) {
        const t = (x * d.v) / reach, lo = Math.round(top - 4 - 9 * t * t - 2 * t), hi = top - (t < 0.15 ? 1 : 0);
        for (let y = lo; y <= hi; y++) d.span(y, x * d.v, (x + 1) * d.v, (x + 1) * d.v >= reach ? EDGE_RGB : STEEL, t < 0.2 ? 1 : 0);
      }
      for (let y = top - 4; y <= top - 1; y++) d.span(y, -50, 0, IRON, 1);
    },
  };

  // The weapon's voxels: [{ part: 0, x, y, z, rgb }] (see the header). With
  // `id` (the row's name), a weapon that has a look of its own (LOOKS) is
  // drawn as that.
  function model(weapon, voxelMm, id) {
    const own = id ? looked(id, weapon, voxelMm) : null;
    if (own) return own;
    const kind = shape(weapon), c = COLOURS[kind];
    if (kind === "none") return [];
    if (kind === "shield") return plateModel(window.Attack.plateOf(weapon), voxelMm, c);
    if (kind === "sword") return window.Attack.sword(weapon.blade_mm === undefined ? { ...weapon, blade_mm: lengthOf(weapon) } : weapon, voxelMm);
    const out = [], cells = new Map();
    const put = (x, y, z, rgb) => {
      const k = `${x},${y},${z}`;
      if (cells.has(k)) out[cells.get(k)].rgb = rgb;
      else { cells.set(k, out.length); out.push({ part: 0, x, y, z, rgb }); }
    };
    const n = rowsOf(weapon, voxelMm), g = Math.max(2, Math.round(weapon.grip_mm / voxelMm));
    const list = zones(weapon), last = list[list.length - 1];
    const row = (mm) => Math.max(0, Math.min(n, Math.round(mm / voxelMm))); // the first row at or past `mm`
    const bar = (y0, y1, rgb) => { for (let y = y0; y <= y1; y++) for (const x of [-1, 0]) put(x, y, 0, rgb); };
    if (kind === "dagger") {
      for (let y = 0; y < n; y++) {
        if (y < n - 2) put(-1, y, 0, c.blade);
        put(0, y, 0, c.blade);
      }
      for (let x = -2; x <= 1; x++) put(x, -1, 0, c.guard);
      bar(-g, -2, c.grip);
      for (const x of [-1, 0]) put(x, -g - 1, 0, c.guard);
      return out;
    }
    if (kind === "bar") {
      bar(-g, n - 1, c.bar);
      return out;
    }
    const head = Math.min(n - 1, row(last.from_mm)); // the head's first row
    if (kind === "spear") {
      bar(-g, head - 1, c.shaft);
      // a socket, then a leaf: narrow, widest a third of the way up, a point
      for (const x of [-1, 0]) for (const z of [-1, 0, 1]) put(x, head, z, c.socket);
      const rows = n - head - 1;
      for (let i = 0; i < rows; i++) {
        const y = head + 1 + i, t = (i + 0.5) / rows;
        const half = t > 0.85 ? 0 : t < 0.12 || t > 0.6 ? 1 : 2; // columns either side of the centre line
        if (half === 0) put(0, y, 0, c.head);
        else for (let x = -half; x < half; x++) put(x, y, 0, c.head);
      }
      return out;
    }
    // the mace and the morning star: a haft to the head, a butt below the grip.
    // (fix-ups, call 7) The head is drawn to about its weight's size: its
    // outer face at the zone's half thickness from the centre line (r
    // voxels out past the core, which is the haft's own two columns), not a
    // voxel past it. At 20 mm a voxel of iron is 62 g, so no head that
    // still reads as one is as light as the row's (about 1.2 kg); this is
    // the least that does: the mace's head 60 voxels (3.7 kg of iron drawn),
    // the star's 89 (5.5 kg), against 150 (9.2 kg) and 169 (10.4 kg) before.
    // Its weight, zones and contact stay the row's.
    const r = Math.max(1, Math.round(Number(last.half_thickness_mm) / voxelMm) - 1);
    for (const x of [-1, 0]) for (const z of [-1, 0, 1]) put(x, -g - 1, z, c.butt);
    if (kind === "mace") {
      bar(-g, head - 1, c.haft);
      for (let y = head; y < n; y++) {
        const end = y === head || y === n - 1, f = end ? r - 1 : r; // the flanges taper at both ends
        for (const x of [-1, 0]) put(x, y, 0, c.head);
        for (let k = 1; k <= f; k++) {
          put(-1 - k, y, 0, c.head);
          put(k, y, 0, c.head);
          for (const x of [-1, 0]) { put(x, y, -k, c.head); put(x, y, k, c.head); }
        }
      }
      return out;
    }
    // the morning star: a ball of radius r across, over its head zone from
    // the zone's first row to the row under the tip, and its top spike at
    // the tip
    const top = n - 2, ry = (top - head) / 2, cy = Math.floor((head + top) / 2), cyf = head + ry;
    bar(-g, cy, c.haft);
    const R2 = (r + 0.25) * (r + 0.25), RY2 = (ry + 0.25) * (ry + 0.25);
    for (let y = head; y <= top; y++) for (let x = -r - 1; x <= r; x++) for (let z = -r; z <= r; z++) {
      const dx = x + 0.5, dy = y - cyf;
      if ((dx * dx + z * z) / R2 + (dy * dy) / RY2 <= 1) put(x, y, z, c.head);
    }
    const spikes = Math.max(1, last.spikes | 0);
    for (let i = 0; i < spikes; i++) {
      const a = (2 * Math.PI * i) / spikes;
      const sx = Math.round((r + 1) * Math.cos(a) * 1e6) / 1e6, sz = Math.round((r + 1) * Math.sin(a));
      put(sx >= 0 ? Math.floor(sx) : Math.ceil(sx) - 1, cy, sz, c.spikes);
    }
    put(-1, n - 1, 0, c.spikes);
    put(0, n - 1, 0, c.spikes);
    return out;
  }

  // A plate's voxels (see the header): `pl` Attack.plateOf's, colours `c`.
  function plateModel(pl, voxelMm, c) {
    const out = [], o = pl.outline, n = o.length;
    const inside = (a, l) => {
      // (either winding: every edge's cross product of one sign, or zero)
      let pos = false, neg = false;
      for (let i = 0; i < n; i++) {
        const p = o[i], q = o[(i + 1) % n], k = (q[0] - p[0]) * (l - p[1]) - (q[1] - p[1]) * (a - p[0]);
        if (k > 0) pos = true; else if (k < 0) neg = true;
      }
      return !(pos && neg);
    };
    const xs = o.map((q) => q[0]), ls = o.map((q) => q[1]);
    const x0 = Math.ceil(Math.min(...xs) / voxelMm), x1 = Math.floor(Math.max(...xs) / voxelMm);
    const y0 = Math.ceil(Math.min(...ls) / voxelMm), y1 = Math.floor(Math.max(...ls) / voxelMm);
    const layers = window.Attack.plateLayers(pl, voxelMm), face = pl.face === "iron" ? c.iron : c.wood;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inside(x * voxelMm, y * voxelMm)) continue;
      for (let z = 0; z < layers; z++) out.push({ part: 0, x, y, z, rgb: z === layers - 1 ? face : c.wood });
    }
    return out;
  }

  // (items as matter, slice 2a) An item voxel's drawn colour from its
  // model colour `rgb`, its state (0 whole, 1 pushed in) and mark (0..3:
  // scuffed, nicked, scored): each mark level a shade darker, a pushed-in
  // one darker still; a whole unmarked voxel exactly its model colour.
  const WEAR_SHADE = [1, 0.86, 0.74, 0.62], PUSHED_SHADE = 0.55, HONED_SHADE = 1.18;
  function wornRgb(rgb, state, mark) {
    // (weapon damage, slice 7: a honed edge, state 2, is drawn brighter)
    const k = WEAR_SHADE[Math.max(0, Math.min(3, mark | 0))] * (state === 1 ? PUSHED_SHADE : state === 2 ? HONED_SHADE : 1);
    return k === 1 ? rgb : rgb.map((c) => Math.min(255, Math.round(c * k)));
  }

  // What body `body` holds in `holds` (Net's map "body:hand" → { item,
  // weapon }; null: not told, nothing): { id (the item), weapon (its
  // weapon id), hands (2 when both hands hold the same item, else 1), hand
  // ("right" when the right hand holds it or both do, else "left") }, or
  // null when it holds nothing. A hand holding an item whose weapon is not
  // known holds nothing.
  function held(holds, body) {
    if (!holds) return null;
    const of = (hand) => {
      const h = holds.get(`${body}:${hand}`);
      return h && h.weapon ? h : null;
    };
    const right = of(RIGHT), left = of(1 - RIGHT), h = right || left;
    if (!h) return null;
    return { id: h.item, weapon: h.weapon, hands: right && left && right.item === left.item ? 2 : 1, hand: right ? "right" : "left" };
  }

  // The bare fist: the weapon row an empty hand swings (the `arms` frame's).
  const BARE = "fist";
  // The gloves' weapon id: worn, once per hand, when no rows are given to
  // tell a worn item by its soft zone.
  const GLOVES = "gloves";

  // What body `body` holds in `holds`, item by item, as the server's
  // wield::held_by reads it: [{ hand ("left" | "right"), item, weapon,
  // grip (1 or 2) }], each held item once, left first; one item in both
  // hands is one entry at "right" in grip 2; a worn item (the gloves: a
  // soft zone in `arms`' row when `arms` is given, else the gloves' id)
  // once per hand that wears it, in grip 1. A hand holding an item whose
  // weapon is not known holds nothing. [] when not told or holding nothing.
  function items(holds, body, arms) {
    if (!holds) return [];
    const of = (hand) => {
      const h = holds.get(`${body}:${hand}`);
      return h && h.weapon ? h : null;
    };
    const worn = (weapon) => {
      const row = arms && arms.weapons && arms.weapons[weapon];
      return row ? zones(row).some((z) => z.soft) : weapon === GLOVES;
    };
    const left = of(1 - RIGHT), right = of(RIGHT), out = [];
    if (left && right && left.item === right.item && !worn(left.weapon)) return [{ hand: "right", item: right.item, weapon: right.weapon, grip: 2 }];
    if (left) out.push({ hand: "left", item: left.item, weapon: left.weapon, grip: 1 });
    if (right) out.push({ hand: "right", item: right.item, weapon: right.weapon, grip: 1 });
    return out;
  }
  // The entry of `items` that hand `hand` ("left" | "right") of body `body`
  // holds: an item in both hands answers for either; null when that hand
  // holds nothing.
  function heldIn(holds, body, hand, arms) {
    const list = items(holds, body, arms);
    return list.find((e) => e.grip === 2) || list.find((e) => e.hand === hand) || null;
  }
  // Whether body `body` holds two different items (one in each hand).
  function pair(holds, body) {
    if (!holds) return false;
    const l = holds.get(`${body}:${1 - RIGHT}`), r = holds.get(`${body}:${RIGHT}`);
    return !!(l && l.weapon && r && r.weapon && l.item !== r.item);
  }

  // The grips (hands: 1, 2) weapon `id` can be held in, by the naming rule:
  // the row's own `hands` is its default grip; the other grip exists exactly
  // when its `light-<g>h` attack row does. `[]` for the gloves and the fist
  // (a soft zone: they take no grip) and for a weapon `arms` lacks.
  // (stats and builds, 1c) With `body` (optional), a great weapon that
  // body's push unlocks (its row's `one_hand.push_pm`, the arms frame's;
  // the body's muscle from setMuscle) has its one-handed grip too. Without
  // a body, or for a default body, today's grips.
  function grips(arms, id, body) {
    const row = arms && arms.weapons && arms.weapons[id];
    if (!row || id === BARE || zones(row).some((z) => z.soft)) return [];
    const d = Number(row.hands) >= 2 ? 2 : 1, o = 3 - d;
    const out = (arms.attacks && arms.attacks[`${id}/light-${o}h`]) || (o === 1 && unlocked(row, body)) ? [d, o] : [d];
    return out.sort();
  }
  // Each body's arm, per mille of the default's (the figures frame's
  // muscle; unset: the default body's), and whether it unlocks `row`.
  const muscleOf = new Map();
  // (the owner's spear through plate) a body's muscle, per mille: 1000 unset
  const musclePm = (body) => muscleOf.get(body) || 1000;
  function setMuscle(body, pm) {
    if (Number(pm) > 0 && Number(pm) !== 1000) muscleOf.set(body, Number(pm));
    else muscleOf.delete(body);
  }
  function unlocked(row, body) {
    const one = row && row.one_hand, m = muscleOf.get(body);
    return !!(one && m && Number(one.push_pm) > 0 && m >= Number(one.push_pm));
  }
  // An attack row by its wire name: the arms frame's, else a great
  // weapon's derived one-handed row (`one_hand`).
  function attackRow(arms, id, name) {
    const stored = arms.attacks && arms.attacks[`${id}/${name}`];
    if (stored) return stored;
    const row = arms.weapons && arms.weapons[id];
    return (row && row.one_hand && row.one_hand[name]) || undefined;
  }

  // The request line that asks for grip `n` (1 or 2).
  const gripLine = (n) => `grip ${n}`;

  // The grip `Q` asks for: the other of the held weapon's two (`h`: from
  // `held`), or null when it has only one or nothing is held.
  function nextGrip(arms, h, body) {
    if (!h || grips(arms, h.weapon, body).length < 2) return null;
    return h.hands >= 2 ? 1 : 2;
  }

  // What body `body` would swing with a `kind` attack ("light", "heavy")
  // now: { weapon (id), row (its weapon row: the grip's shape row when
  // there is one), def (its attack row), item, hands, hand, bare, grip (=
  // hands), attack (the wire name: `kind`, or `<kind>-<g>h` in the weapon's
  // other grip) }. Holding nothing it is the bare fist (`item` null, `bare`
  // true, one hand, the right); null when `arms` lacks either row. A grip
  // whose attack row `arms` lacks (an older server) answers as the weapon's
  // default grip does.
  // With `hand` ("left" | "right"), the swing of what that hand holds
  // (`heldIn`: a weapon in two hands for either, each glove for its own
  // hand), its `hand` the entry's; that hand holding nothing, the bare
  // fist in that hand, `oneArm: true` when the other hand holds something
  // (null when not told what is held). Null too when `able` ({ left,
  // right }: the hand is on the body and can grasp; all able when not
  // given) says that hand cannot. Without `hand`, the answer above.
  // Stats and builds, slice 1: how quick body `id`'s clicked swings are,
  // per mille of the default body's (the server's Build::swing_pm, √ of
  // its push: its figures frame's muscle); a swing's windup, active and
  // recover are ÷ it, as the server times its cadence. Unset or 1000: the
  // row itself (the same object, so a swing compared by its row is not
  // made anew).
  const swingPmOf = new Map();
  const quickRows = new Map();
  function setSwing(body, pm) {
    if (Number(pm) > 0 && Number(pm) !== 1000) swingPmOf.set(body, Number(pm));
    else swingPmOf.delete(body);
  }
  function quickened(body, def) {
    const pm = swingPmOf.get(body);
    if (!def || !pm) return def;
    let rows = quickRows.get(pm);
    if (!rows) quickRows.set(pm, (rows = new WeakMap()));
    let q = rows.get(def);
    if (!q) {
      const t = (ms) => Math.round((Number(ms) * 1000) / pm);
      q = { ...def, windup_ms: t(def.windup_ms), active_ms: t(def.active_ms), recover_ms: t(def.recover_ms) };
      rows.set(def, q);
    }
    return q;
  }
  function swingFor(arms, holds, body, kind, hand, able) {
    let out = swingForAny(arms, holds, body, kind, hand, able);
    // (weapon damage, slice 2: as long and as heavy as what is left of it)
    if (out && !out.bare) out = { ...out, row: wornRow(arms, out.item, out.weapon, out.row) };
    return out && swingPmOf.has(body) ? { ...out, def: quickened(body, out.def) } : out;
  }
  // Weapon damage, slice 2: what is left of each damaged item, as the
  // server's `worn` frame gives it ({ end_mm: the end of what is left in
  // its own row, null while the tip is there; parts: its parts as heavy as
  // what is left, in its own row, null while all are whole; outline: what
  // is left of a cut shield's plate }); a whole item has none.
  const wornBy = new Map(), wornMemo = new WeakMap();
  function setWorn(item, worn) {
    if (worn && typeof worn === "object") wornBy.set(item, worn);
    else wornBy.delete(item);
  }
  // Row `row` (weapon `id`'s own, or a grip's shape row of it) of item
  // `item` as what is left of it (the server's items::worn_row): its zones
  // cut at the end of what is left, its parts the worn ones, both moved
  // into the shape's frame; `worn` set. The row itself for a whole item.
  function wornRow(arms, item, id, row) {
    const w = item !== null && item !== undefined ? wornBy.get(item) : null;
    const own = arms && arms.weapons && arms.weapons[id];
    if (!w || !row || !own) return row;
    // (one row object while nothing changes: the live swing keeps its state
    // while its row is the same object)
    let byItem = wornMemo.get(row);
    if (!byItem) wornMemo.set(row, (byItem = new Map()));
    const memo = byItem.get(item);
    if (memo && memo.w === w && memo.own === own) return memo.out;
    const shift = (Number(row.grip_mm) || 0) - (Number(own.grip_mm) || 0);
    const out = { ...row, worn: true };
    if (Number.isFinite(w.end_mm)) {
      const end = w.end_mm - shift;
      const list = zones(row).filter((z) => z.from_mm < end).map((z) => ({ ...z }));
      if (list.length) list[list.length - 1].to_mm = Math.min(list[list.length - 1].to_mm, end);
      out.zones = list;
    }
    if (Array.isArray(w.parts)) {
      out.parts = w.parts.map((p) => ({ ...p, from_mm: p.from_mm - shift, to_mm: p.to_mm - shift }));
      out.weight_g = out.parts.reduce((a, p) => a + (Number(p.weight_g) || 0), 0);
    }
    if (Array.isArray(w.outline) && row.plate) out.plate = { ...row.plate, outline: w.outline };
    byItem.set(item, { w, own, out });
    return out;
  }
  // What item `item` of weapon `id` weighs now, grams: `weight`, or its
  // worn parts' when it has lost some.
  function itemGrams(arms, id, item) {
    const w = item !== null && item !== undefined ? wornBy.get(item) : null;
    if (w && Array.isArray(w.parts)) {
      let sum = 0;
      for (const p of w.parts) {
        const g = partGrams(p, arms && arms.materials);
        if (g === null) return null;
        sum += g;
      }
      return sum;
    }
    return weight(arms, id);
  }
  function swingForAny(arms, holds, body, kind, hand, able) {
    if (!arms) return null;
    if (hand === "left" || hand === "right") return swingIn(arms, holds, body, kind, hand, able);
    const h = held(holds, body);
    const id = h ? h.weapon : BARE;
    let row = arms.weapons && arms.weapons[id], def = arms.attacks && arms.attacks[`${id}/${kind}`], attack = kind;
    if (!row || !def) return null;
    if (h && grips(arms, id, body).length > 1 && h.hands !== (Number(row.hands) >= 2 ? 2 : 1)) {
      const name = `${kind}-${h.hands}h`, other = attackRow(arms, id, name);
      if (other) {
        def = other;
        attack = name;
        row = arms.weapons[`${id}-${h.hands}h`] || row;
      }
    }
    return h
      ? { weapon: id, row, def, item: h.id, hands: h.hands, hand: h.hand, bare: false, grip: h.hands, attack }
      : { weapon: id, row, def, item: null, hands: 1, hand: "right", bare: true, grip: 1, attack };
  }
  // swingFor for one hand (see there).
  function swingIn(arms, holds, body, kind, hand, able) {
    if (!holds || (able && !able[hand])) return null;
    const e = heldIn(holds, body, hand, arms);
    const id = e ? e.weapon : BARE;
    let row = arms.weapons && arms.weapons[id], def = arms.attacks && arms.attacks[`${id}/${kind}`], attack = kind;
    if (!row || !def) return null;
    if (!e) {
      const other = heldIn(holds, body, hand === "left" ? "right" : "left", arms);
      return { weapon: id, row, def, item: null, hands: 1, hand, bare: true, ...(other ? { oneArm: true } : {}), grip: 1, attack };
    }
    if (grips(arms, id, body).length > 1 && e.grip !== (Number(row.hands) >= 2 ? 2 : 1)) {
      const name = `${kind}-${e.grip}h`, other = attackRow(arms, id, name);
      if (other) {
        def = other;
        attack = name;
        row = arms.weapons[`${id}-${e.grip}h`] || row;
      }
    }
    return { weapon: id, row, def, item: e.item, hands: e.grip, hand: e.hand, bare: false, grip: e.grip, attack };
  }

  // The glove model's parts to hide (left is part 0, right part 1) when a
  // hand is missing: none while both are there.
  const gloveHides = (hasLeft, hasRight) => [...(hasLeft ? [] : [0]), ...(hasRight ? [] : [1])];

  // The model's voxels (`cells`, from `model`) in the stretch of the weapon
  // from `t0` to `t1` (fractions of base→tip): those of the rows from the
  // base up whose row that stretch covers.
  function stretch(cells, weapon, voxelMm, t0, t1) {
    const n = rowsOf(weapon, voxelMm);
    const y0 = Math.max(0, Math.floor(t0 * n)), y1 = Math.min(n - 1, Math.floor(t1 * n));
    return cells.filter((c) => c.y >= y0 && c.y <= y1);
  }

  // The weapon row's family of swings ("blade", "spear", "fists"): see
  // Attack.style, the one place it is decided.
  const style = (weapon) => window.Attack.style(weapon);
  // The swing a press of `hand` ("left" / "right"; none: as before the
  // buttons were hands) makes for `body` now, `kind` (3D-1): { held
  // (swingFor's for that hand: its item, a weapon in two hands from either
  // button, the bare fist when it is empty; `paired` set when the body holds
  // two items), grasp (the hands it may use: `grasp` as given) }, or null
  // (that hand cannot, or no rows). The gloves (call 12) keep their own
  // swing and punch with the pressed hand's fist: `grasp` narrowed to that
  // hand (Attack.fistHand then picks it).
  function pressed(arms, holds, body, kind, hand, grasp) {
    const h = held(holds, body), row = h && arms && arms.weapons && arms.weapons[h.weapon];
    if (row && style(row) === "fists") {
      const s = swingFor(arms, holds, body, kind);
      if (!s) return null;
      return { held: s, grasp: hand ? { left: hand === "left" && !!grasp.left, right: hand === "right" && !!grasp.right } : grasp };
    }
    const s = hand ? swingFor(arms, holds, body, kind, hand, grasp) : swingFor(arms, holds, body, kind);
    if (s && pair(holds, body)) s.paired = true;
    return s ? { held: s, grasp } : null;
  }
  // The hand a press (`press`: { kind, hand }) of body `body` swings with
  // (stage 3D-3: what lowers its guard): `pressed`'s held hand (a weapon in
  // two hands swings in its own), else the press's own hand.
  function pressedHand(arms, holds, body, press, grasp) {
    const o = pressed(arms, holds, body, press.kind, press.hand, grasp);
    return o && o.held ? o.held.hand : press.hand;
  }
  // The item Q acts on (3D-1 call 17), as held() has it ({ id, weapon,
  // hands, hand }): the right hand's when its weapon has two grips, else
  // the left's when its has, else held()'s (the server's `grip` chooses the
  // same; with the other hand full it refuses). With `pending` (a grip
  // asked for: { item }), the hand that holds that item.
  function gripTarget(arms, holds, body, pending) {
    const of = (hand) => {
      const e = heldIn(holds, body, hand, arms);
      return e ? { id: e.item, weapon: e.weapon, hands: e.grip, hand: e.hand } : null;
    };
    const r = of("right"), l = of("left");
    if (pending) return [r, l].find((x) => x && x.id === pending.item) || held(holds, body);
    if (r && grips(arms, r.weapon, body).length > 1) return r;
    if (l && grips(arms, l.weapon, body).length > 1) return l;
    return held(holds, body);
  }

  // Weight (stage 3D-2), worked out here from the `arms` frame's parts and
  // materials as the server works it out (arms::part_g, arms::weight_g),
  // never read from a typed figure. A part (`parts` of a row: name,
  // from_mm..to_mm along the weapon from its base, negative behind it,
  // width_mm × thickness_mm its cross-section, material) weighs
  // (to − from) × width × thickness × density ÷ 1 000 000 grams, rounded
  // down; `materials` is the frame's { name: { density (kg/m³), … } }.
  // Null when its material has no row (an older server sends none).
  function partGrams(part, materials) {
    const m = part && materials && Object.prototype.hasOwnProperty.call(materials, part.material) ? materials[part.material] : null;
    if (!m || !Number.isSafeInteger(m.density)) return null;
    return Math.floor(((part.to_mm - part.from_mm) * part.width_mm * part.thickness_mm * m.density) / 1000000);
  }
  // Weapon `id`'s weight in whole grams, the sum of its parts' (`arms`:
  // { weapons, materials }); null when it has no row, no parts (the bare
  // fist) or a part's material has no row.
  function weight(arms, id) {
    const row = arms && arms.weapons && arms.weapons[id];
    if (!row || !Array.isArray(row.parts) || !row.parts.length) return null;
    let sum = 0;
    for (const p of row.parts) {
      const g = partGrams(p, arms.materials);
      if (g === null) return null;
      sum += g;
    }
    return sum;
  }
  // What body `body` carries in its hands, as a burden on its feet, grams
  // (the force model, slice 4: Move.burden's `grams`): the sum of each held
  // item's `weight` (an item in both hands once), a shield (a row with a
  // plate) at SHIELD_BURDEN_PM of its weight, strapped to the forearm and
  // carried close to the body, not held out at arm's length; the worn
  // gloves and bare hands nothing. Null when an item's weight cannot be
  // known. (A shield's swing and its wind are its own, untouched.)
  const SHIELD_BURDEN_PM = 250;
  function carried(arms, holds, body) {
    let sum = 0;
    for (const e of items(holds, body, arms)) {
      const row = arms && arms.weapons && arms.weapons[e.weapon];
      if (row && zones(row).some((z) => z.soft)) continue;
      const g = itemGrams(arms, e.weapon, e.item); // (weapon damage, slice 2: as heavy as what is left)
      if (g === null) return null;
      sum += row && row.plate ? (g * SHIELD_BURDEN_PM) / 1000 : g;
    }
    return sum;
  }
  // (items as matter, slice 3a-2) What worn armour adds to a body's burden,
  // grams: its voxels (`cells`, each with its item `material`: 7 mail, 8
  // cloth, any other plate's steel) at their stuff's grams a voxel (the
  // tuning's `armour.plate_g`, `armour.mail_g`, `armour.cloth_g`, in
  // thousandths), at `armour.burden_pm` of that: worn on the body, it
  // weighs less on the feet than its weight held out would. 0 with none.
  const MAIL = 7, CLOTH = 8;
  // (weather, slice 2: `wet`, a multiplier on the cloth's weight: soaked)
  function armourBurden(cells, tuning, wet = 1) {
    const t = (k, d) => (Number.isFinite(tuning[k]) ? tuning[k] : d);
    const g = { plate: t("armour.plate_g", 4600) / 1000, mail: t("armour.mail_g", 5000) / 1000, cloth: (t("armour.cloth_g", 1250) / 1000) * wet };
    let sum = 0;
    for (const c of cells) sum += c.material === MAIL ? g.mail : c.material === CLOTH ? g.cloth : g.plate;
    return (sum * t("armour.burden_pm", 250)) / 1000;
  }
  // Whether weapon `id`'s row is worn on both hands, one on each (a soft
  // zone, two hands: the gloves).
  const wornPair = (arms, id) => {
    const row = arms && arms.weapons && arms.weapons[id];
    return !!row && Number(row.hands) >= 2 && zones(row).some((z) => z.soft);
  };
  // What the item of weapon `id` weighs as it is taken: the pair for the
  // gloves (twice one glove's row), else `weight`.
  function itemWeight(arms, id) {
    const g = weight(arms, id);
    return g !== null && wornPair(arms, id) ? 2 * g : g;
  }
  // Grams as kilograms to two places, "1.49 kg" (rounded half up on the
  // whole grams, no float in it).
  function kg(grams) {
    const c = Math.floor((Math.round(grams) + 5) / 10);
    return `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")} kg`;
  }

  return { setWorn, wornRow, itemGrams, armourBurden, wornRgb, setSwing, quickened, setMuscle, musclePm, unlocked, attackRow, model, colours, shape, held, items, heldIn, pair, grips, gripLine, nextGrip, swingFor, pressed, pressedHand, gripTarget, gloveHides, BARE, reach, zoneAt, zones, stretch, lengthOf, style, glove, gloves, partGrams, weight, carried, SHIELD_BURDEN_PM, itemWeight, wornPair, kg, GLOVE_RGB, GLOVE_CENTRE, GLOVE_HALF };
})();
