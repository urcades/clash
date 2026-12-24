// Outfits (from the sandbox on claude/project-thread-kzlgdg,
// game/cosmetics/cosmetics.js, rounds 5 to 10, the owner's picks of
// 2026-12-15): whole looks of clothes, armour and kit laid on a body in
// the game's own 20 mm voxels, every voxel of an item and a material
// (cloth, leather, steel, bronze, fur, polymer, ceramic, glass, ...). Like
// the rest of a look (groom.js) an outfit is drawn only: nothing here
// touches the server's body, its armour or a blow. What the body really
// wears (the kit's armour) goes over it: an outfit's voxels on a piece
// the body wears (armour::piece_of's sixteen) are left off.
//
// Flush voxels (`skin` items: trousers, gloves, an undersuit) are paint on
// the body's own skin voxels (a cut takes them with the skin); the rest
// are a voxel set of their own drawn posed with the body's bones, as hair
// is. An outfit voxel stays while it hangs from the body: one within two
// cells of a voxel the body still has, on a part it still has, or joined
// through other outfit voxels to one that does (a robe's skirt).
//
// The game's own armour pieces some sandbox outfits borrowed (the
// warlord's and the bikinis' plate and mail) are left to the kits.
//
// Coordinates: rest-pose world cells, the hips' origin at 0 (Groom.rebase),
// x the body's left, y up, z its front.
//
//   Outfit.template(look, bodyCells) → { cells: Map world key → { part,
//     rgb, mat, piece, root }, paint: Map world key → rgb, head } (look:
//     Groom.decode's: outfit, kit, dye, trim); bodyCells [{ part, x, y, z,
//     tissue }] in world cells
//   Outfit.fit(tpl, set, origins, worn) → { set (a Voxels set, or null),
//     paint (Map Voxels.key → rgb), head ([x, y, z] world cells it keeps on
//     the head and neck, a helmet to the hair), sig }; worn: a Set of the
//     armour pieces the body wears
//   Outfit.pieceOf(part, y) → the armour piece a world cell of part
//     `part` at height `y` falls in (armour::piece_of)
//   Outfit.MATERIALS: each material's density and the mass of one worn
//     voxel (mg); every one is a server item material (items::MATERIALS)
window.Outfit = (() => {
  "use strict";
  const key = (x, y, z) => ((x + 128) << 16) | ((y + 128) << 8) | (z + 128);
  const unkey = (k) => [(k >> 16) - 128, ((k >> 8) & 255) - 128, (k & 255) - 128];
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  const DYES = {
    madder: [150, 36, 34],
    woad: [44, 70, 132],
    weld: [206, 168, 54],
    green: [58, 98, 52],
    linen: [214, 202, 172],
    black: [40, 38, 40],
    murrey: [104, 40, 72],
    russet: [120, 70, 40],
  };
  const LEATHER = [86, 56, 34], BRASS = [196, 160, 70];

  const hash = (x, y, z, s = 0) => {
    let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const vary = (rgb, x, y, z, amount, s = 0) => {
    const f = 1 + (hash(x, y, z, s) * 2 - 1) * amount;
    return rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * f))));
  };
  const mix = (a, b, t) => a.map((c, i) => Math.round(c + (b[i] - c) * t));

  // ---------------------------------------------------------------------
  // Hair: cells grown outward from the head's skin
  //
  // The head (part 0) runs y 31..41 (11 cells), x −4..4, z −4..5; the eyes
  // sit at y 37 on its front (z 4). `scalp(x, y, z)` says whether a head
  // skin cell is under hair for a style; hair is laid in the empty cells
  // beside those (one cell thick, or more where a style piles it up).
  function outside(occ, cells, layers, pred) {
    // the empty cells within `layers` steps (6-neighbour) of `cells`
    const out = new Set();
    let front = new Set(cells);
    for (let l = 0; l < layers; l++) {
      const next = new Set();
      for (const k of front) {
        const [x, y, z] = unkey(k);
        for (const [a, b, c] of N6) {
          const n = key(x + a, y + b, z + c);
          if (occ.has(n) || out.has(n)) continue;
          if (pred && !pred(x + a, y + b, z + c, l)) continue;
          out.add(n);
          next.add(n);
        }
      }
      front = next;
    }
    return out;
  }
  // the hairline: the head skin above it is scalp. Higher at the brow,

  // Cloth draped over what the body wears
  //
  // Each layer down from the top, the cloth's inside is everything the body
  // fills at that height (on the parts it hangs on) and everything the
  // cloth's inside was a layer above: cloth falls straight once it leaves
  // the body and never passes through it. The cloth is the ring of empty
  // cells around that inside, one cell thick.
  function drape(occOf, top, hem, footprint) {
    const rings = []; // [y, Set of "x,z"]
    let inside = new Set();
    for (let y = top; y >= hem; y--) {
      const here = new Set(inside);
      for (const c of occOf(y)) here.add(c);
      const xs = new Map(), zs = new Map();
      for (const c of here) {
        const [x, z] = c.split(",").map(Number);
        if (!xs.has(z)) xs.set(z, [x, x]); else { const r = xs.get(z); r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); }
        if (!zs.has(x)) zs.set(x, [z, z]); else { const r = zs.get(x); r[0] = Math.min(r[0], z); r[1] = Math.max(r[1], z); }
      }
      // (cloth spans a hollow rather than following it in: fill each row
      // across x and each column across z, so the cloth never tucks into
      // the gap between the legs or between two calves)
      for (const [z, [a, b]] of xs) for (let x = a; x <= b; x++) here.add(x + "," + z);
      for (const [x, [a, b]] of zs) for (let z = a; z <= b; z++) here.add(x + "," + z);
      inside = here;
      const ring = new Set();
      for (const c of inside) {
        const [x, z] = c.split(",").map(Number);
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const n = (x + a) + "," + (z + b);
          if (!inside.has(n) && (!footprint || footprint(x + a, y, z + b))) ring.add(n);
        }
      }
      rings.push([y, ring, inside]);
    }
    return rings;
  }

  // (round 5) Outfits: whole looks made of the game's own pieces and of
  // cells laid on or around the body. Each gives { pieces (the game's
  // armour to wear: suit → piece indices), paint (body cell → rgb, flush
  // on the skin), cells (key → rgb, outside it), head (it covers the head) }.
  const FUR = [124, 98, 72], DARK_LEATHER = [58, 38, 24], BRONZE = [178, 122, 62], STEEL = [188, 194, 202], GOLD = [214, 170, 60];
  // (round 8) materials, every one a row of the server's item materials
  // now (game/src/arms.rs ITEM_MATERIALS, items.rs MATERIALS; Shellshock
  // brought ceramic and aramid, outfits the other six), each with its
  // density (kg/m³, the server's), what one worn voxel weighs (mg) and a
  // colour for a material view. A worn voxel is a sheet over a 20 mm face,
  // not a solid cube: the game weighs its own by tuning (armour.plate_g
  // 4600, mail_g 5000, cloth_g 1250, ceramic_g 6000, aramid_g 4600); the
  // rest are density × 400 mm² × sheet_mm. Nothing weighs an outfit yet.
  const MATERIALS = {
    steel: { density: 7850, mg: 4600, sheet_mm: 1.5, rgb: [150, 170, 200] },
    iron: { density: 7700, mg: 4600, sheet_mm: 1.5, rgb: [110, 116, 130] },
    leather: { density: 900, mg: 1080, sheet_mm: 3, rgb: [150, 90, 50] },
    padding: { density: 250, mg: 1500, sheet_mm: 15, rgb: [230, 220, 150] },
    mail: { density: 7800, mg: 5000, rgb: [90, 110, 160] },
    cloth: { density: 300, mg: 1250, rgb: [220, 200, 170] },
    bronze: { density: 8800, mg: 5280, sheet_mm: 1.5, rgb: [220, 140, 50] },
    scale: { density: 4200, mg: 5040, sheet_mm: 3, rgb: [200, 110, 40] },
    fur: { density: 350, mg: 2100, sheet_mm: 15, rgb: [120, 80, 50] },
    straw: { density: 120, mg: 240, sheet_mm: 5, rgb: [230, 210, 110] },
    aramid: { density: 1440, mg: 4600, sheet_mm: 8, rgb: [190, 170, 60] },
    polymer: { density: 1200, mg: 1440, sheet_mm: 3, rgb: [70, 170, 120] },
    ceramic: { density: 2500, mg: 6000, sheet_mm: 6, rgb: [230, 240, 250] },
    glass: { density: 2500, mg: 5000, sheet_mm: 5, rgb: [90, 220, 240] },
  };
  const MAT_BY_RGB = new Map([[BRASS, "bronze"], [GOLD, "bronze"], [BRONZE, "bronze"], [STEEL, "steel"], [LEATHER, "leather"], [DARK_LEATHER, "leather"], [FUR, "fur"]].map(([c, m]) => [c.join(), m]));
  // parts that touch (a shell may join across them; across any other pair
  // it is cut, so an arm's shell never fuses to the torso's)
  const JOINED = new Set(["0-1", "1-2", "2-3", "2-4", "2-8", "4-5", "8-9", "5-6", "9-10", "6-7", "10-11", "3-12", "3-14", "12-13", "14-15"]);
  const joined = (a, b) => a === b || JOINED.has(Math.min(a, b) + "-" + Math.max(a, b));
  // a shell round the body: each part's own cells grown `layers(part, x, y,
  // z)` cells out (0: none there), keeping a cell only where every part
  // that reached it is joined to the rest. → Map key → { part, layer }
  function shell(body, layers) {
    const occ = new Set(body.keys());
    const claim = new Map();
    const byPart = new Map();
    for (const [k, v] of body) { if (!byPart.has(v.part)) byPart.set(v.part, []); byPart.get(v.part).push(k); }
    for (const [part, seeds] of byPart) {
      let front = seeds, seen = new Set();
      for (let l = 1; l <= 4; l++) {
        const next = [];
        for (const k of front) {
          const [x, y, z] = unkey(k);
          for (const [a, b, c] of N6) {
            const n = key(x + a, y + b, z + c);
            if (occ.has(n) || seen.has(n)) continue;
            if (layers(part, x + a, y + b, z + c) < l) continue;
            seen.add(n);
            next.push(n);
            const had = claim.get(n);
            if (!had) claim.set(n, { part, layer: l, parts: [part] });
            else { had.parts.push(part); if (l < had.layer) { had.part = part; had.layer = l; } }
          }
        }
        front = next;
      }
    }
    for (const [k, c] of claim) if (c.parts.some((a) => c.parts.some((b) => !joined(a, b)))) claim.delete(k);
    return claim;
  }
  function outfit(look, body) {
    const kind = look.outfit, dye = DYES[look.dye], trim = DYES[look.trim];
    const res = { pieces: {}, paint: new Map(), cells: new Map(), head: false, items: new Map() };
    if (!kind || kind === "none") return res;
    const occ = new Set(body.keys());
    const on = (parts, pred, layers = 1) => outside(occ, [...body.keys()].filter((k) => parts.includes(body.get(k).part)), layers, pred ? (x, y, z, l) => pred(x, y, z, l) : null);
    // the part of the body cell nearest a cell (within 3), or -1
    const nearPart = (x, y, z) => {
      let best = -1, bd = Infinity;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = -3; c <= 3; c++) {
        const v = body.get(key(x + a, y + b, z + c));
        const d = a * a + b * b + c * c;
        if (v && d < bd) { bd = d; best = v.part; }
      }
      return best;
    };
    // (round 8) every voxel belongs to an item: `begin(name, material,
    // layer, pick)` starts (or returns to) one; what is laid after it is
    // its, each voxel of `material` unless its colour names another (a
    // brass buckle, a steel band) or `pick(x, y, z, rgb)` does (a visor's
    // glass). `layer`: skin (laid flush in place of the skin, as the game's
    // cloth and mail are), under (worn under armour), armour, over.
    const items = new Map();
    let cur = null;
    const begin = (name, material, layer = "armour", pick = null, grams = null) => {
      cur = items.get(name);
      if (!cur) { cur = { name, material, layer, cells: new Map(), paint: new Map() }; items.set(name, cur); }
      cur.material = material; cur.layer = layer; cur.pick = pick;
      if (grams !== null) cur.grams = grams; // a solid thing's own mass (round 9)
    };
    res.items = items;
    begin(kind, "cloth");
    const matFor = (k, rgb) => {
      if (cur.pick) { const [x, y, z] = unkey(k); const m = cur.pick(x, y, z, rgb); if (m) return m; }
      return MAT_BY_RGB.get(rgb.join()) || cur.material;
    };
    // every item keeps its whole shape (a chiton goes on under the cuirass
    // laid over it); `seq` says which was laid last, which is what shows
    let seq = 0;
    const setCell = (k, rgb) => {
      res.cells.set(k, rgb);
      cur.cells.set(k, { rgb, mat: matFor(k, rgb), seq: seq++ });
    };
    const put = (k, rgb) => { if (!occ.has(k)) setCell(k, rgb); };
    const paintIf = (pred, rgbOf) => {
      for (const [k, v] of body) if (v.tissue === 0 && pred(v)) {
        const rgb = rgbOf(v);
        res.paint.set(k, rgb);
        cur.paint.set(k, { rgb, mat: matFor(k, rgb), seq: seq++ });
      }
    };
    const ARMS = [4, 5, 8, 9], LOWER_ARMS = [5, 9], LEGS = [12, 13, 14, 15], TRUNK = [1, 2, 3];
    const furry = (x, y, z) => vary(mix(FUR, [40, 30, 22], hash(x, y, z, 31) * 0.45), x, y, z, 0.08, 32);

    // shared pieces of the sword-and-sorcery looks
    const belt = (y0, y1, rgb, buckle) => {
      for (const k of on([2, 3, 12, 14], (x, y) => y >= y0 && y <= y1)) {
        const [x, y, z] = unkey(k);
        put(k, buckle && z > 0 && Math.abs(x) <= 1 ? buckle : vary(rgb, x, y, z, 0.06, 33));
      }
    };
    const flaps = (top, hemF, hemB, half, rgb, edge) => {
      // a cloth flap front and back, hanging straight from the belt
      const occOf = (y) => { const out = []; for (const v of body.values()) if (v.y === y && [3, 12, 14].includes(v.part)) out.push(v.x + "," + v.z); return out; };
      for (const [y, ring] of drape(occOf, top, Math.min(hemF, hemB), (x) => Math.abs(x) <= half)) for (const c of ring) {
        const [x, z] = c.split(",").map(Number);
        if ((z > 0 && y < hemF) || (z < 0 && y < hemB) || z === 0) continue;
        const hem = z > 0 ? hemF : hemB;
        if (Math.abs(x) === half && y < hem + 3 && y < top - 3) continue; // the corners rounded off
        put(key(x, y, z), y === hem || Math.abs(x) === half ? edge : vary(rgb, x, y, z, 0.06, 34));
      }
    };
    const bracers = (rgb, stud) => {
      for (const k of on(LOWER_ARMS, (x, y) => y >= 0 && y <= 7)) { const [x, y, z] = unkey(k); put(k, (y === 1 || y === 6) && hash(x, y, z, 35) < 0.5 ? stud : vary(rgb, x, y, z, 0.07, 36)); }
    };
    const furBoots = (top) => {
      for (const k of on(LEGS, (x, y) => y <= top)) { const [x, y, z] = unkey(k); put(k, furry(x, y, z)); }
      // a shaggy cuff
      for (const k of on(LEGS, (x, y) => y <= top + 2 && y >= top - 1, 2)) { const [x, y, z] = unkey(k); if (hash(x, y, z, 37) < 0.55) put(k, furry(x, y, z)); }
    };
    // (round 7) shared pieces of the ancient and modern lineups
    const TRUNK_PARTS = [1, 2, 3, 12, 14];
    // a garment hanging from `top` to `hem` round the trunk (and the legs
    // below the hips), as cloth falls; `colour(x, y, z)` paints it, null
    // leaves a gap (a slit, a strip's gap)
    const robe = (top, hem, colour, parts = TRUNK_PARTS) => {
      const occOf = (y) => { const out = []; for (const v of body.values()) if (v.y === y && parts.includes(v.part)) out.push(v.x + "," + v.z); return out; };
      for (const [y, ring] of drape(occOf, top, hem)) for (const c of ring) {
        const [x, z] = c.split(",").map(Number);
        const rgb = colour(x, y, z);
        if (rgb) put(key(x, y, z), rgb);
      }
      // the shoulders: the robe's top laid over them
      for (const k of on([1, 2], (x, y, z) => y > top - 3 && y <= top + 1 && !(Math.abs(x) <= 3 && Math.abs(z) <= 3))) { const [x, y, z] = unkey(k); const rgb = colour(x, y, z); if (rgb) put(k, rgb); }
    };
    // a layer on the given parts where `pred` holds, painted by `colour`
    const layer = (parts, pred, colour, n = 1) => { for (const k of on(parts, pred, n)) { const [x, y, z] = unkey(k); const rgb = colour(x, y, z); if (rgb) put(k, rgb); } };
    const sleeves = (down, colour) => layer([4, 5, 8, 9], (x, y) => y >= down, colour);
    const head = (pred, colour, n = 1) => { res.head = true; layer([0, 1], pred, colour, n); };
    // a crest of horsehair: a ridge along the top of the head, from front to back
    const crest = (rgb, across = false, lift = 1) => {
      const top = new Map();
      for (const k of res.cells.keys()) { const [x, y, z] = unkey(k); const c = across ? x : z; if ((across ? Math.abs(z) <= 0 : x === 0) && Math.abs(across ? x : 0) <= 7) top.set(c, Math.max(top.get(c) ?? -99, y)); }
      for (const [c, y] of top) {
        if (across ? Math.abs(c) > 6 : c > 4 || c < -6) continue;
        const h = across ? 3 : 3 - (c > 2 ? 1 : 0) + (c < -2 ? 1 : 0);
        for (let d = 1; d <= h + lift - 1; d++) {
          const [x, z] = across ? [c, 0] : [0, c];
          put(key(x, y + d, z), vary(rgb, x, y + d, z, 0.1, 50));
          if (!across && c < -3 && d > 1) put(key(0, y + d - 2, z - 1), vary(rgb, x, y + d, z - 1, 0.1, 50)); // the tail sweeping back
        }
      }
    };
    const sandals = (rgb) => { paintIf((v) => (v.part === 13 || v.part === 15) && (v.y <= -46 || (v.y + v.x) % 3 === 0), () => rgb); layer([12, 14], (x, y) => y <= -40 && y >= -42 && (y & 1) === 0, () => rgb); };
    const trousers = (rgb) => paintIf((v) => [3, 12, 14].includes(v.part) && v.y <= 0, (v) => vary(rgb, v.x, v.y, v.z, 0.05, 51));
    const boots = (rgb, top) => layer([12, 13, 14, 15], (x, y) => y <= top, (x, y, z) => vary(rgb, x, y, z, 0.05, 52));
    const LINEN = [222, 214, 190], RED_WOOL = [150, 40, 36], SANDY = [206, 182, 140], BLUE = [44, 52, 96];
    const CLOTH = look.kit === "dyed" ? mix(DYES[look.dye] || LINEN, [150, 132, 104], 0.24) : null; // (worn a good while)
    // (round 6) a strap: an unbroken band laid on the body's surface
    // through `points` (each snapped to the nearest cell touching the body),
    // each leg the shortest walk between them over cells touching the body,
    // `width` cells wide. Returns the cells, to colour.
    // the cells touching the body by a face (`skinLayer`), and those
    // touching it only by an edge (`edgeLayer`): a walk may cut a corner
    // through the second, at a cost, so it never breaks where the surface
    // turns a corner the faces alone don't join across
    const skinLayer = new Set(), edgeLayer = new Set();
    for (const k of occ) {
      const [x, y, z] = unkey(k);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const n = Math.abs(a) + Math.abs(b) + Math.abs(c);
        if (n === 0 || n === 3) continue;
        const q = key(x + a, y + b, z + c);
        if (occ.has(q)) continue;
        if (n === 1) skinLayer.add(q); else edgeLayer.add(q);
      }
    }
    // lay later straps and belts over what the outfit has put on so far
    // (a belt over a robe, not under it)
    const rebase = () => {
      const all = new Set([...occ, ...res.cells.keys()]);
      skinLayer.clear(); edgeLayer.clear();
      for (const k of all) {
        const [x, y, z] = unkey(k);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const n = Math.abs(a) + Math.abs(b) + Math.abs(c);
          if (n === 0 || n === 3) continue;
          const q = key(x + a, y + b, z + c);
          if (all.has(q)) continue;
          if (n === 1) skinLayer.add(q); else edgeLayer.add(q);
        }
      }
    };
    // a belt round the outside of everything worn so far, rows y0..y1
    const outerBelt = (y0, y1, rgb, buckle) => {
      rebase();
      for (const k of skinLayer) {
        const [x, y, z] = unkey(k);
        if (y < y0 || y > y1 || Math.abs(x) > 12 || y < -20) continue;
        // only the ring round the trunk: beside a cell at the same height
        let side = false;
        for (const [a, , c] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) if (res.cells.has(key(x + a, y, z + c)) || occ.has(key(x + a, y, z + c))) side = true;
        if (side) setCell(k, buckle && z > 0 && Math.abs(x) <= 1 ? buckle : vary(rgb, x, y, z, 0.06, 33));
      }
      rebase();
    };
    const snap = ([px, py, pz]) => {
      let best = null, bd = 1e9;
      for (let r = 0; r <= 8 && !best; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
        if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue;
        const k = key(px + a, py + b, pz + c);
        if (!skinLayer.has(k)) continue;
        const d = a * a + b * b + c * c;
        if (d < bd) { bd = d; best = k; }
      }
      return best;
    };
    const walk = (from, to) => {
      // cheapest path (a face-touching cell 1, an edge-touching one 4),
      // within a box round the two ends
      const [tx, ty, tz] = unkey(to), [fx, fy, fz] = unkey(from);
      const lo = [Math.min(fx, tx) - 6, Math.min(fy, ty) - 6, Math.min(fz, tz) - 6], hi = [Math.max(fx, tx) + 6, Math.max(fy, ty) + 6, Math.max(fz, tz) + 6];
      const dist = new Map([[from, 0]]), prev = new Map([[from, null]]);
      const buckets = [[from]];
      for (let d = 0; d < buckets.length && !prev.has(to) || (d < buckets.length && dist.get(to) > d); d++) {
        for (const k of buckets[d] || []) {
          if (dist.get(k) !== d) continue;
          const [x, y, z] = unkey(k);
          for (const [a, b, c] of N6) {
            const X = x + a, Y = y + b, Z = z + c;
            if (X < lo[0] || X > hi[0] || Y < lo[1] || Y > hi[1] || Z < lo[2] || Z > hi[2]) continue;
            const n = key(X, Y, Z);
            const w = skinLayer.has(n) ? 1 : edgeLayer.has(n) ? 4 : 0;
            if (!w) continue;
            const nd = d + w;
            if (dist.has(n) && dist.get(n) <= nd) continue;
            dist.set(n, nd);
            prev.set(n, k);
            (buckets[nd] ||= []).push(n);
          }
        }
      }
      if (!prev.has(to)) return [from, to];
      const out = [];
      for (let k = to; k !== null && k !== undefined; k = prev.get(k)) out.push(k);
      return out.reverse();
    };
    const strap = (points, width = 2) => {
      const snapped = points.map(snap).filter((k) => k !== null);
      const path = [];
      for (let i = 0; i + 1 < snapped.length; i++) path.push(...walk(snapped[i], snapped[i + 1]));
      const cells = new Set(path);
      if (width >= 2) {
        // widen by the layer cells beside the path, across its run
        for (let i = 1; i < path.length - 1; i++) {
          const [x0, y0, z0] = unkey(path[i - 1]), [x1, y1, z1] = unkey(path[i + 1]), [x, y, z] = unkey(path[i]);
          const run = [x1 - x0, y1 - y0, z1 - z0];
          for (const [a, b, c] of N6) {
            if (a * run[0] + b * run[1] + c * run[2] !== 0) continue; // only across
            const n = key(x + a, y + b, z + c);
            if ((skinLayer.has(n) || edgeLayer.has(n)) && (a + b + c > 0 || width >= 3)) cells.add(n);
          }
        }
      }
      return [...cells];
    };
    // a ring: a plate or a buckle laid at a point (a small square across the surface)
    const boss = (p, r, rgb, edge) => {
      const c = snap(p);
      if (c === null) return;
      const [x, y, z] = unkey(c);
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        const k = key(x + a, y + b, z);
        if (skinLayer.has(k) || !occ.has(k)) put(k, Math.max(Math.abs(a), Math.abs(b)) === r && edge ? edge : rgb);
      }
    };
    const harness = (rgb, ring) => {
      // an X over the chest and an X over the back, joined over each
      // shoulder, each strap ending at the belt
      for (const sx of [-1, 1]) {
        for (const k of strap([[7 * sx, 2, 4], [4 * sx, 8, 8], [0, 14, 9], [-3 * sx, 19, 8], [-5 * sx, 24, 4], [-6 * sx, 26, 0], [-5 * sx, 24, -5], [-3 * sx, 19, -7], [0, 14, -7], [4 * sx, 8, -6], [7 * sx, 2, -4]])) { const [x, y, z] = unkey(k); put(k, vary(rgb, x, y, z, 0.06, 38)); }
      }
      boss([0, 14, 10], 1, ring);
      boss([0, 14, -9], 1, ring);
    };
    // (round 9) a block stuck on the outside of everything worn so far:
    // over `face` (front, back, left, right), across u0..u1 (x on the front
    // and back, z on the sides) and v0..v1 (y), `depth` cells proud of the
    // highest point under it, its back filled down to the surface so it sits
    // flush. `lim(x, y, z)` says which cells count as the surface (an arm
    // beside a thigh doesn't). `colour(u, v, d, x, y, z)`: d is 1..depth out
    // from the block's back (≤ 0 in the fill). Returns the outer face's
    // coordinate.
    const FACES = { front: [0, 1, 2, 1], back: [0, 1, 2, -1], left: [2, 1, 0, 1], right: [2, 1, 0, -1] };
    const stick = (face, u0, u1, v0, v1, depth, colour, lim = null) => {
      const [ua, va, da, s] = FACES[face];
      const surf = new Map();
      for (const k of [...occ, ...res.cells.keys()]) {
        const c = unkey(k);
        if (c[ua] < u0 || c[ua] > u1 || c[va] < v0 || c[va] > v1 || (lim && !lim(...c))) continue;
        const id = c[ua] + "," + c[va], d = c[da] * s;
        if (!surf.has(id) || surf.get(id) < d) surf.set(id, d);
      }
      if (!surf.size) return null;
      const base = Math.max(...surf.values());
      for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
        for (let d = (surf.get(u + "," + v) ?? base) + 1; d <= base + depth; d++) {
          const c = [0, 0, 0];
          c[ua] = u; c[va] = v; c[da] = d * s;
          const rgb = colour(u, v, d - base, c[0], c[1], c[2]);
          if (rgb) put(key(c[0], c[1], c[2]), rgb);
        }
      }
      return (base + depth) * s;
    };
    // a band round a limb or the trunk over everything worn so far, where
    // `pred(x, y, z)` holds
    const band = (pred, colour) => {
      rebase();
      for (const k of [...skinLayer]) {
        const [x, y, z] = unkey(k);
        if (!pred(x, y, z)) continue;
        let side = false;
        for (const [a, , c] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) if (res.cells.has(key(x + a, y, z + c)) || occ.has(key(x + a, y, z + c))) side = true;
        if (side) { const rgb = colour(x, y, z); if (rgb) setCell(k, rgb); }
      }
      rebase();
    };
    switch (kind) {
      case "barbarian":
        begin("belt", "leather", "over");
        belt(-1, 1, LEATHER, BRASS);
        begin("loincloth", "cloth", "under");
        flaps(-2, -17, -14, 3, dye, trim);
        begin("harness", "leather", "over");
        harness(DARK_LEATHER, BRASS);
        begin("bracers", "leather");
        bracers(LEATHER, BRASS);
        begin("fur boots", "fur");
        furBoots(-33);
        break;
      case "warlord":
        begin("belt", "leather", "over");
        belt(-1, 1, DARK_LEATHER, GOLD);
        begin("war skirt", "cloth", "under");
        flaps(-2, -20, -20, 4, [40, 38, 40], GOLD);
        begin("bracers", "leather");
        bracers(DARK_LEATHER, GOLD);
        begin("fur boots", "fur");
        furBoots(-30);
        // the game's light plate on the arms and shins, and a fur mantle over the shoulders
        res.pieces["light-plate"] = [4, 5, 12, 13];
        begin("fur mantle", "fur", "over");
        for (const k of on([1, 2, 4, 8], (x, y, z, l) => y >= 19 - (z < 0 ? 6 : 0) && (l < 1 || hash(x, y, z, 39) < 0.75), 3)) { const [x, y, z] = unkey(k); setCell(k, furry(x, y, z)); }
        break;
      case "sorceress": {
        // a fitted bodice that follows the body down to a narrow waist, a
        // deep V at the front; from the hips a skirt that flares out to the
        // floor; sleeves flaring at the wrist; a stand collar; a circlet
        begin("gown", "cloth", "under");
        const waist = 5;
        for (const k of on([1, 2, 3], (x, y) => y >= waist && y <= 25)) {
          const [x, y, z] = unkey(k);
          if (z > 0 && y > 8 && Math.abs(x) < (y - 8) * 0.42) continue; // the V
          const vEdge = z > 0 && y > 8 && Math.abs(x) < (y - 8) * 0.42 + 1.2;
          put(k, vEdge ? trim : vary(dye, x, y, z, 0.05, 40));
        }
        begin("girdle", "cloth", "over");
        // the girdle: a gold cord at the narrowest row, hanging in front
        for (const k of on([2, 3], (x, y) => y === waist || y === waist + 1)) put(k, trim);
        begin("gown", "cloth", "under");
        // the skirt: the hips' cross-section, filled and grown out one cell
        // every few rows down to the floor
        let inside = new Set();
        for (let y = waist - 1; y >= -45; y--) {
          for (const v of body.values()) if (v.y === y && [2, 3, 12, 14].includes(v.part)) inside.add(v.x + "," + v.z);
          const xs = new Map(), zs = new Map();
          for (const c of inside) {
            const [x, z] = c.split(",").map(Number);
            xs.set(z, xs.has(z) ? [Math.min(xs.get(z)[0], x), Math.max(xs.get(z)[1], x)] : [x, x]);
            zs.set(x, zs.has(x) ? [Math.min(zs.get(x)[0], z), Math.max(zs.get(x)[1], z)] : [z, z]);
          }
          for (const [z, [a, b]] of xs) for (let x = a; x <= b; x++) inside.add(x + "," + z);
          for (const [x, [a, b]] of zs) for (let z = a; z <= b; z++) inside.add(x + "," + z);
          const flare = y < -6 && (waist - y) % 5 === 0;
          const grown = new Set(inside);
          const ring = new Set();
          for (const c of inside) {
            const [x, z] = c.split(",").map(Number);
            for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
              const n = (x + a) + "," + (z + b);
              if (inside.has(n)) continue;
              ring.add(n);
              if (flare && Math.abs(a) + Math.abs(b) === 1) grown.add(n);
            }
          }
          for (const c of ring) {
            const [x, z] = c.split(",").map(Number);
            put(key(x, y, z), y === -45 || y === -44 ? trim : vary(dye, x, y, z, 0.04, 40));
          }
          inside = grown;
        }
        // the hips under the skirt's top row
        for (const k of on([3], (x, y) => y < waist && y >= waist - 2)) { const [x, y, z] = unkey(k); put(k, vary(dye, x, y, z, 0.05, 40)); }
        for (const k of on([4, 5, 8, 9], (x, y, z, l) => l < 1 || y <= 3)) { const [x, y, z] = unkey(k); put(k, y <= 0 ? trim : vary(dye, x, y, z, 0.05, 40)); }
        for (const k of on([5, 9], (x, y) => y <= 1, 2)) { const [x, y, z] = unkey(k); put(k, y <= -1 ? trim : vary(dye, x, y, z, 0.05, 40)); }
        begin("collar", "cloth", "over");
        for (const k of on([1], (x, y, z) => z <= 1 && y <= 29, 2)) put(k, trim);
        begin("circlet", "bronze", "over", (x, y, z) => (x === 0 && z > 2 ? "glass" : null));
        for (const k of on([0], (x, y) => y === 39 || y === 40)) { const [x, y, z] = unkey(k); if (y === 39 || (z > 2 && x === 0)) put(k, x === 0 && z > 2 ? [80, 200, 210] : GOLD); }
        break;
      }
      case "bikini-plate": {
        // metal over the chest and hips, the rest bare but for the game's
        // light plate on the arms, hands and legs below the knee
        res.pieces["light-plate"] = [4, 5, 6, 7, 8, 9, 12, 13, 14, 15];
        begin("plate top", "steel");
        for (const k of on([2], (x, y, z) => y >= 13 && y <= 20 && z >= 2 && Math.abs(x) >= 1 && Math.abs(x) <= 7)) {
          const [x, y, z] = unkey(k);
          put(k, y === 13 || y === 20 || Math.abs(x) === 7 ? GOLD : vary(STEEL, x, y, z, 0.04, 41));
        }
        begin("top straps", "leather");
        // the straps: a halter from each cup round the back of the neck, a
        // band from each cup's side round the back, a buckle where they meet
        for (const sx of [-1, 1]) {
          for (const k of strap([[4 * sx, 20, 7], [3 * sx, 24, 4], [3 * sx, 27, 1], [2 * sx, 28, -2], [0, 28, -3]], 1)) put(k, DARK_LEATHER);
          for (const k of strap([[7 * sx, 15, 4], [9 * sx, 15, 0], [7 * sx, 15, -4], [0, 15, -6]], 2)) put(k, DARK_LEATHER);
        }
        boss([0, 15, -7], 1, GOLD);
        begin("plate belt", "steel");
        belt(-1, 0, STEEL, GOLD);
        begin("loincloth", "leather", "skin");
        paintIf((v) => [3, 12, 14].includes(v.part) && v.y >= -7 + (Math.abs(v.x) >= 3 ? 3 : 0) && v.y <= -2, () => DARK_LEATHER);
        begin("plate tassets", "steel");
        flaps(-2, -9, -6, 2, STEEL, GOLD);
        break;
      }
      case "bikini-mail": {
        res.pieces["mail"] = [6, 7, 12, 13];
        const mail = (x, y) => ((x + y) & 1 ? [150, 156, 166] : [112, 118, 128]);
        begin("mail top", "mail", "skin");
        paintIf((v) => v.part === 2 && v.y >= 13 && v.y <= 20 && v.z >= 2, (v) => (v.y === 13 || v.y === 20 ? GOLD : mail(v.x, v.y)));
        paintIf((v) => v.part === 2 && ((v.y >= 14 && v.y <= 15) || (v.y >= 20 && Math.abs(v.x) >= 3 && Math.abs(v.x) <= 4)), (v) => mail(v.x, v.y));
        begin("mail bottom", "mail", "skin");
        paintIf((v) => [3, 12, 14].includes(v.part) && v.y >= -7 + (Math.abs(v.x) >= 3 ? 3 : 0) && v.y <= 0, (v) => (v.y === 0 ? GOLD : mail(v.x, v.y)));
        begin("loin flap", "cloth");
        flaps(-1, -12, -10, 2, dye, GOLD);
        begin("bracers", "leather");
        bracers(LEATHER, GOLD);
        break;
      }
      case "legionary": {
        // a red wool tunic, plate bands over the trunk and shoulders, a
        // studded belt with its apron of straps, a helmet with cheek guards
        // and a neck guard, hobnailed sandals
        begin("tunic", "cloth", "under");
        robe(6, -12, (x, y, z) => (y === -12 ? mix(RED_WOOL, [0, 0, 0], 0.3) : vary(RED_WOOL, x, y, z, 0.05, 53)));
        sleeves(17, (x, y, z) => vary(RED_WOOL, x, y, z, 0.05, 53));
        begin("banded cuirass", "steel");
        const band = (x, y, z) => (z > 0 && x === 0 ? BRASS : y % 3 === 0 ? mix(STEEL, [0, 0, 0], 0.45) : vary(STEEL, x, y, z, 0.03, 54));
        for (const k of on([1, 2], (x, y) => y >= 6 && y <= 25, 2)) { const [x, y, z] = unkey(k); setCell(k, band(x, y, z)); }
        for (const k of on([4, 8], (x, y) => y >= 16, 2)) { const [x, y, z] = unkey(k); setCell(k, y % 2 ? mix(STEEL, [0, 0, 0], 0.4) : vary(STEEL, x, y, z, 0.03, 54)); }
        begin("belt and apron", "leather", "over");
        outerBelt(3, 4, LEATHER, BRASS);
        for (const sx of [-3, -1, 1, 3]) for (const k of strap([[sx, 2, 12], [sx, -8, 12]], 1)) { const [x, y, z] = unkey(k); put(k, y % 3 === 0 ? BRASS : LEATHER); }
        begin("helmet", "steel");
        head((x, y, z) => y >= 36 || (Math.abs(x) >= 4 && y >= 30 && z >= -1) || (z <= -3 && y >= 31), (x, y, z) => (y === 36 && z > 2 ? BRASS : Math.abs(x) >= 4 && y < 35 ? mix(BRONZE, [0, 0, 0], 0.1) : vary(STEEL, x, y, z, 0.03, 55)));
        layer([0], (x, y, z) => z <= -4 && y >= 30 && y <= 32, () => STEEL, 2); // the neck guard sticking out
        begin("sandals", "leather");
        sandals(LEATHER);
        break;
      }
      case "hoplite": {
        // a bronze muscled cuirass over a linen chiton, a skirt of linen
        // strips, bronze greaves, a crested helmet closed but for a T
        begin("chiton", "cloth", "under");
        robe(4, -10, (x, y, z) => vary(LINEN, x, y, z, 0.04, 56));
        sleeves(19, (x, y, z) => vary(LINEN, x, y, z, 0.04, 56));
        begin("muscle cuirass", "bronze");
        for (const k of on([1, 2], (x, y) => y >= 5 && y <= 25, 2)) { const [x, y, z] = unkey(k); setCell(k, y === 5 || y === 25 ? mix(BRONZE, [255, 255, 255], 0.2) : vary(BRONZE, x, y, z, 0.04, 57)); }
        begin("pteruges", "cloth");
        // the pteruges: strips from under the cuirass, a gap between each
        const occOf = (y) => { const out = []; for (const v of body.values()) if (v.y === y && [3, 12, 14].includes(v.part)) out.push(v.x + "," + v.z); return out; };
        for (const [y, ring] of drape(occOf, 4, -9)) for (const c of ring) {
          const [x, z] = c.split(",").map(Number);
          const strip = Math.floor((Math.atan2(z, x) + Math.PI) * 4);
          if (strip % 3 === 2 && y < 2) continue;
          setCell(key(x, y, z), y === -9 ? RED_WOOL : vary(LINEN, x, y, z, 0.05, 58));
        }
        begin("greaves", "bronze");
        layer([12, 14], (x, y) => y >= -41 && y <= -24, (x, y, z) => vary(BRONZE, x, y, z, 0.04, 59));
        begin("crested helmet", "bronze", "armour", (x, y, z, rgb) => (y >= 43 || (rgb[0] === 160 || rgb[0] > 140 && rgb[1] < 60) ? "cloth" : null));
        head((x, y, z) => !((z >= 3 && y >= 35 && y <= 37 && Math.abs(x) <= 3 && Math.abs(x) >= 1) || (z >= 3 && y >= 30 && y <= 34 && Math.abs(x) <= 1)) && y >= 30, (x, y, z) => vary(BRONZE, x, y, z, 0.04, 60));
        crest([160, 30, 30]);
        begin("sandals", "leather");
        sandals(LEATHER);
        break;
      }
      case "gladiator": {
        // a loincloth and a broad bronze belt, a segmented sleeve on the
        // sword arm, a padded leg and a short greave, a broad-brimmed helmet
        // with a grille and a tall fin
        begin("loincloth", "cloth", "skin");
        paintIf((v) => [3, 12, 14].includes(v.part) && v.y >= -6 + (Math.abs(v.x) >= 3 ? 2 : 0) && v.y <= 0, (v) => vary(LINEN, v.x, v.y, v.z, 0.04, 61));
        begin("loincloth", "cloth", "under");
        flaps(-1, -8, -6, 2, LINEN, RED_WOOL);
        begin("broad belt", "bronze");
        belt(0, 3, BRONZE, GOLD);
        begin("arm guard", "steel", "armour", (x, y, z, rgb) => (rgb === LEATHER ? "leather" : null));
        layer([8, 9, 10], (x, y) => y >= -6 && y <= 24, (x, y, z) => (y % 2 ? LEATHER : vary(STEEL, x, y, z, 0.04, 62)));
        begin("shoulder pad", "leather");
        layer([4], (x, y) => y >= 19, () => LEATHER, 2); // a shoulder pad on the other side
        begin("leg wrap", "padding");
        layer([12], (x, y) => y >= -30 && y <= -20, (x, y, z) => ((x + y + z) & 1 ? LINEN : mix(LINEN, [0, 0, 0], 0.15)), 2); // the padded wrap
        begin("greave", "bronze");
        layer([12], (x, y) => y >= -42 && y < -30, (x, y, z) => vary(BRONZE, x, y, z, 0.04, 63));
        begin("grilled helmet", "bronze", "armour", (x, y, z, rgb) => (y >= 43 ? "cloth" : null));
        head((x, y) => y >= 30, (x, y, z) => (z >= 3 && y >= 33 && y <= 38 && Math.abs(x) <= 3 ? ((x + y) & 1 ? [40, 36, 30] : BRONZE) : vary(BRONZE, x, y, z, 0.04, 64)));
        layer([0], (x, y) => y === 33, () => BRONZE, 3); // the brim
        crest([200, 170, 60], false, 2);
        begin("sandals", "leather");
        sandals(LEATHER);
        break;
      }
      case "cataphract": {
        // a scale coat to mid-thigh over dyed trousers, riding boots, a
        // conical helmet with a mail curtain to the shoulders
        begin("trousers", "cloth", "skin");
        trousers(DYES[look.dye]);
        begin("riding boots", "leather");
        boots(DARK_LEATHER, -30);
        begin("scale coat", "scale");
        const scale = (x, y, z) => { const lit = ((x + (y & 1)) & 1) === 0; return y === -16 ? BRASS : vary(lit ? BRONZE : mix(BRONZE, [0, 0, 0], 0.35), x, y, z, 0.03, 65); };
        robe(25, -16, (x, y, z) => (z > 0 && x === 0 && y < -4 ? null : scale(x, y, z)));
        sleeves(12, scale);
        begin("belt", "leather", "over");
        outerBelt(4, 5, DARK_LEATHER, GOLD);
        begin("conical helmet", "steel");
        head((x, y) => y >= 37, (x, y, z) => (y === 37 ? GOLD : vary(STEEL, x, y, z, 0.03, 66)));
        // the cone: rings narrowing to a point, a plume socket at the top
        for (let y = 42; y <= 46; y++) { const r = Math.max(0, 4 - (y - 42)); for (let x = -r; x <= r; x++) for (let z = -r - 1; z <= r - 1; z++) if (x * x + (z + 0.5) * (z + 0.5) <= r * r + 1) put(key(x, y, z), vary(STEEL, x, y, z, 0.03, 66)); }
        put(key(0, 47, -1), GOLD);
        begin("aventail", "mail");
        // the aventail: mail from the helmet's rim to the shoulders, open at the face
        layer([0, 1], (x, y, z) => y < 37 && y >= 26 && !(z >= 2 && y >= 31 && Math.abs(x) <= 3), (x, y) => ((x + y) & 1 ? [150, 156, 166] : [112, 118, 128]));
        break;
      }
      case "peasant": {
        // an undyed tunic to the knee, sleeves rolled to the elbow, a rope
        // belt, trousers wrapped to the knee, a broad straw hat
        const TUNIC = CLOTH || mix(LINEN, [150, 120, 80], 0.3), HEM = CLOTH || LINEN;
        begin("tunic", "cloth", "under");
        robe(25, -20, (x, y, z) => (y === -20 ? mix(HEM, [0, 0, 0], 0.25) : vary(TUNIC, x, y, z, 0.06, 67)));
        sleeves(7, (x, y, z) => (y <= 8 ? mix(HEM, [0, 0, 0], 0.15) : vary(TUNIC, x, y, z, 0.06, 67)));
        begin("rope belt", "cloth", "over");
        outerBelt(3, 3, [170, 140, 90], null);
        for (const k of strap([[2, 2, 12], [2, -6, 12]], 1)) put(k, [170, 140, 90]); // the rope's end
        begin("trousers", "cloth", "skin");
        trousers([110, 90, 66]);
        begin("leg wraps", "cloth");
        layer([12, 14], (x, y) => y >= -41 && y <= -24, (x, y, z) => ((y + Math.round(Math.atan2(z, x) * 2)) % 3 === 0 ? mix(LINEN, [0, 0, 0], 0.3) : LINEN));
        begin("shoes", "leather", "skin");
        paintIf((v) => v.part === 13 || v.part === 15, () => DARK_LEATHER);
        if (CLOTH && look.trim !== "linen" && look.trim !== "weld") break; // (bare-headed)
        begin("straw hat", "straw", "over", (x, y, z, rgb) => (rgb === RED_WOOL ? "cloth" : null));
        // the hat: a crown over the head, a wide brim
        res.head = true;
        for (let x = -9; x <= 9; x++) for (let z = -9; z <= 9; z++) {
          const d = Math.hypot(x, z - 0.5);
          if (d <= 9.2 && d >= 5) put(key(x, 39, z), vary([214, 184, 110], x, 39, z, 0.08, 68));
          if (d < 5.5) for (let y = 39; y <= 43; y++) if (d < 5.5 - (y - 39) * 0.5 || y === 39) put(key(x, y, z), y === 40 ? RED_WOOL : vary([214, 184, 110], x, y, z, 0.08, 68));
        }
        break;
      }
      case "chiton": {
        // a long draped dress pinned at the shoulders, belted high under the
        // chest; a mantle wound across from the left shoulder; sandals
        begin("chiton", "cloth", "under");
        const border = (y) => y <= -44 && y >= -45;
        robe(25, -45, (x, y, z) => (border(y) ? (((x + z) & 1) ? DYES[look.trim] : mix(DYES[look.trim], [0, 0, 0], 0.4)) : vary(CLOTH || mix(LINEN, [255, 255, 255], 0.2), x, y, z, 0.03, 69)));
        sleeves(19, (x, y, z) => vary(mix(LINEN, [255, 255, 255], 0.2), x, y, z, 0.03, 69));
        begin("brooches", "bronze", "over");
        for (const sx of [-1, 1]) layer([2], (x, y, z) => y === 26 && Math.abs(x) >= 5 && Math.abs(x) <= 6 && Math.sign(x) === sx && z >= -1 && z <= 1, () => GOLD, 2); // the pins
        begin("girdle", "cloth", "over");
        outerBelt(12, 12, DYES[look.trim], null);
        begin("himation", "cloth", "over");
        // the himation: a broad band from the left shoulder across the body to the right hip, front and back
        for (const k of strap([[7, 26, 0], [3, 18, 9], [-4, 6, 8], [-8, -4, 4], [-9, -12, 0], [-8, -4, -5], [-2, 6, -7], [5, 16, -6], [7, 26, 0]], 3)) { const [x, y, z] = unkey(k); setCell(k, vary(CLOTH ? mix(CLOTH, [0, 0, 0], 0.4) : DYES[look.dye], x, y, z, 0.05, 70)); }
        begin("sandals", "leather");
        sandals(LEATHER);
        break;
      }
      case "nomad": {
        // a long sand-coloured robe with wide sleeves, an indigo sash with
        // hanging ends, a mantle over the shoulders, a head wrap and veil
        // open only at the eyes
        const SAND = CLOTH || SANDY, INDIGO = CLOTH ? DYES[look.trim] : BLUE;
        begin("robe", "cloth", "under");
        robe(25, -44, (x, y, z) => (y === -44 ? mix(SAND, [0, 0, 0], 0.3) : vary(SAND, x, y, z, 0.05, 71)));
        sleeves(-1, (x, y, z) => vary(SAND, x, y, z, 0.05, 71));
        layer([5, 9], (x, y) => y <= 2, (x, y, z) => vary(mix(SAND, [0, 0, 0], 0.1), x, y, z, 0.05, 71), 2);
        begin("sash", "cloth", "over");
        outerBelt(2, 4, INDIGO, null);
        for (const sx of [-4, -2]) for (const k of strap([[sx, 2, 12], [sx - 1, -14, 12]], 1)) put(k, INDIGO);
        begin("mantle", "cloth", "over");
        layer([2, 4, 8], (x, y) => y >= 18, (x, y, z) => vary(mix(SAND, [120, 90, 60], 0.35), x, y, z, 0.05, 72), 2);
        begin("head wrap and veil", "cloth", "over");
        head((x, y, z) => !(z >= 3 && y >= 36 && y <= 38 && Math.abs(x) <= 3) && y >= 28, (x, y, z) => (z >= 2 && y < 36 ? vary(INDIGO, x, y, z, 0.05, 73) : vary(mix(LINEN, SAND, 0.4), x, y, z, 0.05, 73)), 2);
        break;
      }
      case "druid": {
        // a hooded robe to the floor, a rope belt with a hanging end, a
        // gold torc at the throat
        begin("hooded robe", "cloth", "under");
        const grey = CLOTH || [104, 112, 92];
        robe(25, -45, (x, y, z) => (y === -45 ? mix(grey, [0, 0, 0], 0.3) : vary(grey, x, y, z, 0.05, 74)));
        sleeves(-2, (x, y, z) => vary(grey, x, y, z, 0.05, 74));
        layer([5, 9], (x, y) => y <= 1, (x, y, z) => vary(grey, x, y, z, 0.05, 74), 2);
        begin("rope belt", "cloth", "over");
        outerBelt(4, 4, [170, 140, 90], null);
        for (const k of strap([[1, 3, 12], [1, -12, 12]], 1)) put(k, [170, 140, 90]);
        begin("torc", "bronze", "over");
        for (const k of strap([[-4, 27, 2], [0, 27, 5], [4, 27, 2]], 1)) setCell(k, GOLD);
        begin("hooded robe", "cloth", "under");
        // the hood: two cells off the head, open at the face, a point at the back
        res.head = true;
        layer([0], (x, y, z) => !(z >= 2 && y >= 31 && y <= 40 && Math.abs(x) <= 3) && y >= 29, (x, y, z) => vary(mix(grey, [0, 0, 0], 0.1), x, y, z, 0.05, 75), 2);
        for (let d = 0; d < 4; d++) put(key(0, 42 - d, -6 - d), vary(grey, 0, 42 - d, -6 - d, 0.05, 75));
        break;
      }
      case "tactical":
      case "tactical-desert":
      case "tactical-urban":
      case "tactical-jungle":
      case "tactical-arctic": {
        // (round 9) fatigues in a camouflage pattern, a carrier or a chest
        // rig (slick: the pouches are the kit's), gloves, boots, headgear
        const T = {
          tactical: { camo: "woodland", vest: "carrier", vestRgb: [74, 78, 62], head: "helmet", headRgb: [84, 90, 66], gloves: [40, 40, 38], boots: [46, 40, 34] },
          "tactical-desert": { camo: "digital", vest: "rig", vestRgb: [150, 128, 92], head: "boonie", headRgb: [176, 156, 116], gloves: [120, 98, 70], boots: [150, 120, 84], scarf: "shemagh" },
          "tactical-urban": { camo: "urban", vest: "carrier", vestRgb: [36, 38, 40], head: "nvg", headRgb: [44, 46, 48], gloves: [28, 28, 30], boots: [30, 30, 32], mask: true },
          "tactical-jungle": { camo: "tiger", vest: "suspenders", vestRgb: [70, 74, 50], head: "bandana", headRgb: [64, 72, 44], gloves: null, boots: [34, 32, 30], rolled: true },
          "tactical-arctic": { camo: "snow", vest: "carrier", vestRgb: [218, 220, 222], head: "goggles", headRgb: [226, 228, 230], gloves: [210, 212, 214], boots: [200, 202, 204], scarf: "grey" },
        }[kind];
        const PAT = {
          woodland: (x, y, z) => { const n = hash(x >> 1, y >> 1, z >> 1, 76); return n < 0.3 ? [92, 96, 70] : n < 0.6 ? [124, 118, 88] : n < 0.8 ? [70, 62, 48] : [150, 140, 106]; },
          // one-voxel pixels in four sand tones
          digital: (x, y, z) => { const n = hash(x, y, z, 91) * 0.6 + hash(x >> 2, y >> 2, z >> 2, 92) * 0.4; return n < 0.3 ? [196, 176, 136] : n < 0.55 ? [170, 148, 110] : n < 0.8 ? [214, 198, 160] : [128, 106, 78]; },
          // blocky greys and black
          urban: (x, y, z) => { const n = hash(x >> 2, (y + (x >> 2)) >> 2, z >> 2, 93); return n < 0.35 ? [96, 98, 102] : n < 0.65 ? [70, 72, 76] : n < 0.85 ? [130, 132, 134] : [36, 36, 38]; },
          // broken horizontal stripes of black over greens
          tiger: (x, y, z) => { const s = (y + Math.floor(hash(x >> 1, y >> 3, z >> 1, 94) * 3)) % 4 === 0 && hash(x >> 2, y, z >> 2, 95) < 0.75; return s ? [32, 32, 26] : hash(x >> 1, y >> 1, z >> 1, 96) < 0.5 ? [86, 98, 56] : [122, 118, 70]; },
          // white with sparse grey and bark-brown flecks
          snow: (x, y, z) => { const n = hash(x >> 1, y >> 1, z >> 1, 97); return n < 0.1 ? [150, 152, 150] : n < 0.16 ? [110, 100, 88] : vary([232, 234, 236], x, y, z, 0.02, 98); },
        }[T.camo];
        begin("fatigues", "cloth", "skin");
        // rolled sleeves: the forearms bare, a roll at the elbow
        paintIf((v) => ![0, 6, 7, 10, 11].includes(v.part) && !(T.rolled && (v.part === 5 || v.part === 9)), (v) => PAT(v.x, v.y, v.z));
        if (T.rolled) layer([4, 8], (x, y) => y >= 10 && y <= 11, (x, y, z) => mix(PAT(x, y, z), [255, 255, 255], 0.1));
        if (T.gloves) { begin("gloves", "leather", "skin"); paintIf((v) => [6, 7, 10, 11].includes(v.part), () => T.gloves); }
        begin("boots", "leather");
        boots(T.boots, -36);
        begin("knee pads", "polymer");
        layer([12, 14], (x, y, z) => z > 0 && y >= -25 && y <= -20, () => mix(T.vestRgb, [0, 0, 0], 0.3));
        if (T.vest === "carrier") {
          begin("plate carrier", "aramid", "armour");
          layer([2], (x, y) => y >= 7 && y <= 24, (x, y, z) => (y === 24 || y === 7 ? mix(T.vestRgb, [0, 0, 0], 0.2) : (y % 3 === 0 && z > 0 && Math.abs(x) <= 5) ? mix(T.vestRgb, [0, 0, 0], 0.12) : vary(T.vestRgb, x, y, z, 0.04, 77)), 2);
          // shoulder straps and a cummerbund
          layer([2], (x, y, z) => y >= 24 && y <= 27 && Math.abs(x) >= 2 && Math.abs(x) <= 5, () => T.vestRgb, 2);
        } else if (T.vest === "rig") {
          begin("chest rig", "cloth", "over");
          rebase();
          for (const sx of [-1, 1]) for (const k of strap([[2 * sx, 12, 7], [4 * sx, 20, 6], [5 * sx, 26, 0], [4 * sx, 20, -6], [0, 12, -6]], 2)) put(k, mix(T.vestRgb, [0, 0, 0], 0.15));
          // the panel across the belly, its pouches the kit's
          stick("front", -6, 6, 6, 11, 1, (u, v, d, x, y, z) => (v === 11 || Math.abs(u) === 6 ? mix(T.vestRgb, [0, 0, 0], 0.25) : vary(T.vestRgb, x, y, z, 0.04, 99)));
          outerBelt(5, 6, mix(T.vestRgb, [0, 0, 0], 0.25));
        } else if (T.vest === "suspenders") {
          begin("web belt and suspenders", "cloth", "over");
          outerBelt(0, 1, T.vestRgb, [140, 140, 130]);
          rebase();
          for (const sx of [-1, 1]) for (const k of strap([[4 * sx, 1, 6], [4 * sx, 14, 7], [4 * sx, 26, 0], [3 * sx, 14, -6], [3 * sx, 1, -6]], 2)) put(k, T.vestRgb);
        }
        if (T.scarf) {
          begin(T.scarf === "shemagh" ? "shemagh" : "neck gaiter", "cloth", "over");
          layer([1, 2], (x, y) => y >= 24 && y <= 30, (x, y, z) => (T.scarf === "shemagh" ? (((x + 99) >> 1) + ((y + 99) >> 1) + ((z + 99) >> 1)) % 3 === 0 ? [60, 56, 50] : [214, 206, 186] : vary([120, 124, 128], x, y, z, 0.05, 100)), 2);
        }
        if (T.mask) {
          begin("balaclava", "cloth", "skin");
          paintIf((v) => v.part === 0 && !(v.z >= 3 && v.y >= 35 && v.y <= 38 && Math.abs(v.x) <= 3), (v) => vary([30, 30, 32], v.x, v.y, v.z, 0.05, 101));
        }
        const brim = (n) => layer([0], (x, y, z) => y === 37, (x, y, z) => vary(T.headRgb, x, y, z, 0.05, 102), n);
        if (T.head === "helmet" || T.head === "nvg" || T.head === "goggles") {
          begin("helmet", "aramid", "armour", (x, y, z) => ((T.head === "goggles" ? y >= 36 && y <= 37 && z >= 5 : y === 40 && z === 7) ? "glass" : null));
          head((x, y) => y >= 37, (x, y, z) => vary(T.headRgb, x, y, z, 0.04, 79), 2);
          layer([0], (x, y, z) => y === 37 && z >= 0, () => T.headRgb, 3);
          if (T.head === "helmet") for (let x = -3; x <= 3; x++) put(key(x, 40, 7), Math.abs(x) >= 1 && Math.abs(x) <= 2 ? [60, 120, 140] : [30, 30, 30]); // goggles pushed up
          if (T.head === "goggles") for (let x = -4; x <= 4; x++) for (const y of [35, 36]) put(key(x, y, 6), Math.abs(x) >= 1 && Math.abs(x) <= 3 ? [214, 150, 40] : [40, 40, 42]); // goggles down over the eyes
          if (T.head === "nvg") {
            // a mount on the brow and the tubes flipped up on it
            stick("front", -1, 1, 39, 41, 1, () => [26, 26, 28]);
            stick("front", -2, 2, 40, 41, 2, (u, v, d) => (d === 2 && Math.abs(u) === 1 ? [70, 200, 90] : [36, 38, 40]));
          }
        } else if (T.head === "boonie") {
          begin("boonie hat", "cloth", "over");
          head((x, y) => y >= 38, (x, y, z) => PAT(x, y, z), 1);
          brim(3);
        } else if (T.head === "bandana") {
          begin("bandana", "cloth", "skin");
          paintIf((v) => v.part === 0 && v.y >= 38 && v.y <= 39 && !(v.z < -2 && v.y > 39), (v) => vary([40, 44, 30], v.x, v.y, v.z, 0.06, 103));
          // the knot's tails at the back
          for (const [y, z] of [[38, -6], [37, -6], [36, -7]]) put(key(0, y, z), [40, 44, 30]);
        }
        break;
      }
      case "insurgent-jacket":
      case "insurgent-hoodie":
      case "insurgent-track":
      case "insurgent-fatigue":
      case "response-swat":
      case "response-gasmask":
      case "response-ranger":
      case "response-cap": {
        // (round 10) two sides of a close-quarters fight: insurgents in
        // street clothes with masks and rigs, a response team in uniform,
        // carriers and helmets
        const W = {
          "insurgent-jacket": { top: "jacket", topRgb: [72, 46, 32], legs: "jeans", shoes: "sneakers", face: "skimask", faceRgb: [28, 28, 30], vest: "rig", vestRgb: [86, 88, 64] },
          "insurgent-hoodie": { top: "hoodie", topRgb: [110, 112, 116], legs: "cargo", legsRgb: [150, 136, 102], shoes: "boots", bootRgb: [60, 46, 36], face: "bandana", faceRgb: [150, 36, 34] },
          "insurgent-track": { top: "track", topRgb: [34, 70, 52], legs: "track", shoes: "sneakers", face: "bandana", faceRgb: [30, 30, 30], head: "beanie", headRgb: [40, 40, 44], vest: "rig", vestRgb: [44, 44, 42] },
          "insurgent-fatigue": { top: "camo", legs: "jeans", shoes: "boots", bootRgb: [70, 56, 40], face: "skimask", faceRgb: [78, 82, 58], vest: "rig", vestRgb: [150, 128, 92] },
          "response-swat": { top: "uniform", topRgb: [36, 44, 66], legs: "uniform", shoes: "boots", bootRgb: [26, 26, 28], gloves: [26, 26, 28], vest: "carrier", vestRgb: [30, 34, 44], head: "helmet", headRgb: [32, 36, 46], visor: true, pads: true, patch: [200, 180, 80] },
          "response-gasmask": { top: "uniform", topRgb: [34, 34, 36], legs: "uniform", shoes: "boots", bootRgb: [22, 22, 24], gloves: [22, 22, 24], vest: "carrier", vestRgb: [26, 26, 28], head: "helmet", headRgb: [30, 30, 32], face: "gasmask", headset: true, pads: true },
          "response-ranger": { top: "uniform", topRgb: [72, 78, 62], legs: "uniform", shoes: "boots", bootRgb: [130, 104, 72], gloves: [110, 96, 74], vest: "carrier", vestRgb: [150, 130, 96], head: "helmet", headRgb: [150, 132, 98], goggles: true, headset: true, pads: true, patch: [70, 120, 170] },
          "response-cap": { top: "uniform", topRgb: [40, 50, 74], legs: "uniform", shoes: "boots", bootRgb: [26, 26, 28], gloves: [26, 26, 28], vest: "carrier", vestRgb: [44, 54, 78], head: "cap", headRgb: [30, 36, 54], shades: true, headset: true, patch: [220, 220, 220] },
        }[kind];
        if (W.vest) res.vestRgb = W.vestRgb;
        const woodland = (x, y, z) => { const n = hash(x >> 1, y >> 1, z >> 1, 76); return n < 0.3 ? [92, 96, 70] : n < 0.6 ? [124, 118, 88] : n < 0.8 ? [70, 62, 48] : [150, 140, 106]; };
        const dark = (rgb, t) => mix(rgb, [0, 0, 0], t);
        const ARM_TRUNK = [1, 2, 3, 4, 5, 8, 9];
        // the top: a jacket (collar, zip), a hoodie, a tracksuit (stripes down
        // the sleeves), a camo shirt, or a uniform
        begin(W.top === "uniform" ? "uniform" : W.top === "track" ? "tracksuit" : W.top === "camo" ? "camo jacket" : W.top, W.top === "jacket" ? "leather" : "cloth", "skin");
        const outerX = { 4: 13, 5: 15, 8: -13, 9: -15 };
        paintIf((v) => ARM_TRUNK.includes(v.part) && !(W.top !== "uniform" && v.part === 3 && v.y < 2), (v) => {
          if (W.top === "camo") return woodland(v.x, v.y, v.z);
          if (W.top === "track" && outerX[v.part] !== undefined && Math.abs(v.x - outerX[v.part]) <= 1 && Math.abs(v.z) <= 0) return [230, 230, 226];
          if (W.top === "jacket" && v.part === 2 && v.z >= 5 && v.x === 0) return [150, 150, 150];
          return vary(W.topRgb, v.x, v.y, v.z, W.top === "jacket" ? 0.07 : 0.04, 120);
        });
        if (W.top === "jacket") layer([1, 2], (x, y) => y >= 25 && y <= 28, (x, y, z) => vary(dark(W.topRgb, 0.1), x, y, z, 0.06, 121), 2);
        if (W.top === "hoodie") {
          // the hood up round the head, the face open; a front pocket
          res.head = true;
          layer([0, 1], (x, y, z) => y >= 29 && !(z >= 2 && y <= 39 && Math.abs(x) <= 3), (x, y, z) => vary(dark(W.topRgb, 0.08), x, y, z, 0.05, 122), 1);
          stick("front", -4, 4, 2, 6, 1, (u, v) => (v === 6 || Math.abs(u) === 4 ? dark(W.topRgb, 0.15) : W.topRgb));
        }
        // the legs
        const legRgb = W.legs === "jeans" ? [52, 70, 110] : W.legs === "track" ? W.topRgb : W.legs === "cargo" ? W.legsRgb : W.topRgb;
        begin(W.legs === "jeans" ? "jeans" : W.legs === "track" ? "tracksuit" : W.legs === "cargo" ? "cargo trousers" : "uniform", "cloth", "skin");
        paintIf((v) => (v.part === 3 && v.y < 2) || ((v.part === 12 || v.part === 14) && v.y > -40), (v) => {
          if (W.legs === "track" && v.part !== 3 && Math.abs(v.x) >= 7 && Math.abs(v.z) <= 0) return [230, 230, 226];
          if (W.legs === "jeans" && v.part !== 3 && (v.y === -22 || v.y === -9) && hash(v.x, v.y, v.z, 123) < 0.4) return [120, 140, 170]; // worn patches
          return vary(legRgb, v.x, v.y, v.z, W.legs === "jeans" ? 0.06 : 0.04, 124);
        });
        if (W.legs === "cargo") for (const [face, lim] of [["left", (x) => x >= 1 && x <= 11], ["right", (x) => x <= -1 && x >= -11]]) stick(face, -2, 2, -14, -9, 1, (u, v) => (v === -9 ? dark(legRgb, 0.2) : legRgb), lim);
        // shoes
        begin(W.shoes, W.shoes === "sneakers" ? "polymer" : "leather");
        if (W.shoes === "sneakers") layer([12, 13, 14, 15], (x, y) => y <= -42, (x, y, z) => (y <= -46 ? [60, 60, 62] : vary([232, 232, 228], x, y, z, 0.03, 125)));
        else boots(W.bootRgb, -36);
        if (W.gloves) { begin("gloves", "leather", "skin"); paintIf((v) => [6, 7, 10, 11].includes(v.part), () => W.gloves); }
        if (W.pads) { begin("knee pads", "polymer"); layer([12, 14], (x, y, z) => z > 0 && y >= -25 && y <= -20, () => [30, 30, 32]); }
        // the vest
        if (W.vest === "carrier") {
          begin("plate carrier", "aramid", "armour");
          layer([2], (x, y) => y >= 7 && y <= 24, (x, y, z) => (y === 24 || y === 7 ? dark(W.vestRgb, 0.2) : vary(W.vestRgb, x, y, z, 0.04, 126)), 2);
          layer([2], (x, y, z) => y >= 24 && y <= 27 && Math.abs(x) >= 2 && Math.abs(x) <= 5, () => W.vestRgb, 2);
          // a pale identification panel across the back and the chest (no lettering)
          stick("back", -4, 4, 18, 20, 1, () => [214, 214, 206]);
          stick("front", -3, 3, 20, 21, 1, () => [214, 214, 206]);
        } else if (W.vest === "rig") {
          begin("chest rig", "cloth", "over");
          rebase();
          for (const sx of [-1, 1]) for (const k of strap([[2 * sx, 12, 7], [4 * sx, 20, 6], [5 * sx, 26, 0], [4 * sx, 20, -6], [0, 12, -6]], 2)) put(k, dark(W.vestRgb, 0.15));
          stick("front", -6, 6, 6, 11, 1, (u, v, d, x, y, z) => (v === 11 || Math.abs(u) === 6 ? dark(W.vestRgb, 0.25) : vary(W.vestRgb, x, y, z, 0.04, 127)));
          outerBelt(5, 6, dark(W.vestRgb, 0.25));
        }
        if (W.patch) { begin("shoulder patches", "cloth", "over"); for (const f of ["left", "right"]) stick(f, -1, 1, 20, 22, 1, (u, v) => (u === 0 && v === 21 ? dark(W.patch, 0.5) : W.patch), f === "left" ? (x) => x >= 7 : (x) => x <= -7); }
        // the face
        if (W.face === "skimask") {
          begin("ski mask", "cloth", "skin");
          res.head = true;
          paintIf((v) => (v.part === 0 || v.part === 1) && !(v.z >= 3 && v.y >= 36 && v.y <= 38 && Math.abs(v.x) <= 3) && !(v.z >= 4 && v.y >= 32 && v.y <= 33 && Math.abs(v.x) <= 1), (v) => vary(W.faceRgb, v.x, v.y, v.z, 0.06, 128));
        } else if (W.face === "bandana") {
          begin("face bandana", "cloth", "over");
          layer([0, 1], (x, y, z) => (y <= 35 && y >= 30 && z >= (res.head ? 2 : -1)) || (y >= 28 && y <= 30 && z >= 2), (x, y, z) => vary(W.faceRgb, x, y, z, 0.07, 129));
          for (const [y, z] of [[34, -5], [33, -6], [32, -6]]) put(key(0, y, z), W.faceRgb); // the knot
        } else if (W.face === "gasmask") {
          begin("gas mask", "polymer", "over", (x, y, z, rgb) => (rgb[2] > 120 ? "glass" : null), 900);
          res.head = true;
          stick("front", -3, 3, 31, 38, 1, (u, v) => (v >= 36 && v <= 37 && Math.abs(Math.abs(u) - 2) <= 1 && Math.abs(u) >= 1 ? [120, 150, 170] : [40, 40, 42]));
          stick("front", -1, 1, 30, 33, 2, (u, v, d) => (d === 2 && v <= 32 ? [70, 72, 68] : [40, 40, 42])); // the filter
        }
        // the head
        if (W.head === "helmet") {
          begin("helmet", "aramid", "armour", (x, y, z) => (W.visor && z >= 6 && y <= 38 ? "polymer" : null));
          head((x, y) => y >= 37, (x, y, z) => vary(W.headRgb, x, y, z, 0.04, 130), 2);
          layer([0], (x, y, z) => y === 37 && z >= 0, () => W.headRgb, 3);
          if (W.visor) stick("front", -4, 4, 33, 36, 1, (u, v) => (v === 36 ? dark(W.headRgb, 0.2) : [110, 130, 150]));
          if (W.goggles) for (let x = -3; x <= 3; x++) put(key(x, 40, 7), Math.abs(x) >= 1 && Math.abs(x) <= 2 ? [60, 120, 140] : [30, 30, 30]);
        } else if (W.head === "beanie") {
          begin("beanie", "cloth", "over");
          res.head = true;
          head((x, y) => y >= 38, (x, y, z) => vary(W.headRgb, x, y, z, 0.05, 131), 1);
          layer([0], (x, y) => y >= 38 && y <= 39, (x, y, z) => dark(W.headRgb, 0.15), 2);
        } else if (W.head === "cap") {
          begin("cap", "cloth", "over");
          res.head = true;
          head((x, y) => y >= 39, (x, y, z) => vary(W.headRgb, x, y, z, 0.04, 132), 1);
          for (let x = -3; x <= 3; x++) for (let z = 6; z <= 8; z++) put(key(x, 39, z), dark(W.headRgb, 0.1)); // the bill
        }
        if (W.headset) {
          begin("headset", "polymer", "over", null, 350);
          for (const [f, lim] of [["left", (x) => x >= 0], ["right", (x) => x <= 0]]) stick(f, -1, 1, 34, 36, 2, (u, v, d) => (d === 2 ? [60, 62, 60] : [30, 30, 30]), lim);
          stick("front", 2, 3, 33, 33, 1, () => [30, 30, 30]); // the boom mic
        }
        if (W.shades) { begin("sunglasses", "polymer", "over", null, 30); stick("front", -3, 3, 36, 37, 1, (u, v) => (Math.abs(u) >= 1 ? [20, 22, 26] : [60, 60, 60])); }
        break;
      }
      case "visor-rig": { // (round 13, sandbox 619bff1)
        // (round 13) power-armour-adjacent: a light grey padded suit with
        // plates at the knees and thighs, a bulky helmet with a big tinted
        // wraparound visor and pods at the ears, a chunky slate-blue modular
        // rig (chest pouches with red tabs, a buckle ladder, big pouches at
        // the waist), a yellow hose from a tank on the back
        const SUIT = [178, 180, 178], SUIT_DARK = [134, 136, 136], SLATE = [66, 84, 106], BLACK = [26, 26, 28], YELLOW = [214, 210, 52], RED = [214, 52, 48];
        res.head = true;
        begin("suit", "polymer", "under");
        const sh = shell(body, (part) => (part === 0 ? 0 : part === 7 || part === 11 ? 0 : 1));
        for (const [k, c] of sh) {
          const [x, y, z] = unkey(k);
          let rgb = vary(SUIT, x, y, z, 0.025, 180);
          if ((c.part === 5 || c.part === 9) && (y === 0 || y === 1)) rgb = BLACK; // wrist bands
          if ((c.part === 12 || c.part === 14) && (y === -2 || y === -21)) rgb = SUIT_DARK; // seams
          if (c.part === 14 && y <= -5 && y >= -19 && (y + 99) % 3 === 0) rgb = BLACK; // grip stripes round one thigh
          setCell(k, rgb);
        }
        begin("gloves", "polymer", "skin");
        paintIf((v) => [6, 7, 10, 11].includes(v.part), () => [150, 152, 152]);
        begin("thigh and knee plates", "ceramic");
        layer([12], (x, y, z) => z > 0 && y >= -18 && y <= -6, (x, y, z) => (y === -6 || y === -18 ? SUIT_DARK : vary([196, 198, 196], x, y, z, 0.02, 181)), 2);
        layer([12, 14], (x, y, z) => z > 1 && y >= -25 && y <= -20, (x, y, z) => (y === -20 || y === -25 ? SUIT_DARK : [196, 198, 196]), 2);
        begin("boots", "polymer");
        boots(SUIT_DARK, -40);
        // the helmet: two cells round the head, a ridge on top; open under
        // the visor at the mouth and chin
        // the helmet, after a full-face motorcycle helmet: a long, boxy
        // shell running back past the skull, its jaw cut back at an angle; a
        // big dark visor in the face opening (streaked amber, the lower face
        // showing through at the bottom); a cap-like peak jutting out over
        // it; a mesh panel on each side of the crown; a dial and buttons on
        // the cheeks; a lip at the back
        const GREY = [176, 178, 176], PALE = [198, 200, 198], SHADE = [140, 142, 142];
        // the face opening: from the brow down past the mouth, the nose, mouth
        // and chin's front bare. Goggles fill its top: a lens over the eyes
        // and cheekbones, its lower edge cut up round the bridge of the nose,
        // laid one cell off the face and wrapping back into the shell at the
        // sides. Below, the chin guard wraps the jaw and the bottom of the
        // face and meets the shell at the cheeks.
        const OPEN = (x, y) => y >= 30 && y <= 38 && Math.abs(x) <= (y <= 31 ? 2 : 3);
        const LENS_AT = (x, y) => y >= 35 && y <= 38 && Math.abs(x) <= 3 && !(y === 35 && Math.abs(x) <= 1);
        // the goggles: a band round the front of the head like a cylinder,
        // from temple to temple, its lower edge cut up round the nose
        const BAND = (x, y, z) => y >= 34 && y <= 38 && z >= -1 && !(y === 34 && Math.abs(x) <= 2) && !(y === 35 && Math.abs(x) <= 1);
        const bandR = (x, z) => Math.hypot(x, z - 0.3);
        const SIDE_LENS = () => false;
        const faceZ = new Map();
        for (const k of occ) { const [x, y, z] = unkey(k); if (y >= 28 && y <= 41 && body.get(k).part <= 1) faceZ.set(x + "," + y, Math.max(faceZ.get(x + "," + y) ?? -99, z)); }
        const lens = new Set();
        begin("helmet", "polymer", "armour", (x, y, z) => (lens.has(key(x, y, z)) ? "glass" : null), 2400);
        const lensRgb = (x, y) => {
          // orange like snow goggles: gold at the brow, deep orange below,
          // toward rose at the sides as a polarized lens; streaks of light
          const t = (38 - y) / 4, side = Math.min(1, Math.abs(x) / 6.5);
          let rgb = mix(mix([250, 196, 54], [232, 108, 30], t), [196, 70, 92], side * side * 0.6);
          if ((x === -2 && y >= 36) || (x === 1 && y >= 37)) rgb = mix(rgb, [255, 244, 200], 0.5);
          return rgb;
        };
        const shellOf = (x, y, z) => {
          const e = (Math.abs(x) / 6.3) ** 3 + (Math.abs(y - 36.6) / 7.4) ** 3 + (Math.abs(z + 0.3) / 7.8) ** 3;
          if (e > 1) return false;
          if (y <= 32 && z > 8 - (32 - y) * 0.6) return false; // the jaw cut back
          if (y >= 42 && z > 4) return false; // the brow rounded over
          return true;
        };
        const front = new Map(); // x,y → the shell's frontmost z
        for (let y = 29; y <= 45; y++) for (let x = -7; x <= 7; x++) for (let z = -9; z <= 8; z++) if (shellOf(x, y, z)) { const id = x + "," + y; front.set(id, Math.max(front.get(id) ?? -99, z)); }
        for (let y = 29; y <= 45; y++) for (let x = -7; x <= 7; x++) for (let z = -9; z <= 8; z++) {
          if (!shellOf(x, y, z) || occ.has(key(x, y, z))) continue;
          if (z >= 1 && OPEN(x, y)) continue; // the opening
          if (BAND(x, y, z) && bandR(x, z) >= 4.6) continue; // where the goggles wrap
          if ((y === 39 || y === 33) && z >= -1 && bandR(x, z) >= 4.6 && !(y === 33 && OPEN(x, y))) { put(key(x, y, z), [36, 36, 38]); continue; } // the goggles' frame
          let rgb = vary(GREY, x, y, z, 0.02, 182);
          if (SIDE_LENS(x, y, z)) { rgb = lensRgb(x, y); lens.add(key(x, y, z)); }
          else if (z >= 1 && (OPEN(x + 1, y) || OPEN(x - 1, y) || OPEN(x, y + 1) || OPEN(x, y - 1)) && z >= front.get(x + "," + y) - 2) rgb = z >= front.get(x + "," + y) ? [36, 36, 38] : SHADE; // the opening's rim, grey within
          else if (Math.abs(x) >= 5 && y >= 39 && y <= 42 && z >= -1 && z <= 4) rgb = (x + y + z) & 1 ? [104, 106, 106] : [150, 152, 152]; // the mesh
          else if (y >= 42 && z <= -3 && z >= -6 && Math.abs(x) <= 3) rgb = PALE; // a pale panel on the crown
          else if (y <= 34 && z >= -2) rgb = z === -2 ? [36, 36, 38] : y <= 29 && z >= 2 && Math.abs(x) <= 3 ? (z >= 5 && Math.abs(x) <= 1 && (x & 1) === 0 ? [120, 122, 122] : PALE) : vary([188, 190, 188], x, y, z, 0.02, 184); // the chin guard, a seam where it meets the shell
          put(key(x, y, z), rgb);
        }
        // the goggles' lens: a curved band one to two cells off the face,
        // running round into the temples
        for (let y = 34; y <= 38; y++) for (let x = -7; x <= 7; x++) for (let z = -1; z <= 8; z++) {
          const r = bandR(x, z), k = key(x, y, z);
          if (!BAND(x, y, z) || r < 5.1 || r > 6.4 || occ.has(k)) continue;
          lens.add(k);
          put(k, lensRgb(x, y));
        }
        // its lower rim round the nose
        for (let x = -2; x <= 2; x++) { const y = Math.abs(x) <= 1 ? 35 : 34; for (let z = 4; z <= 8; z++) if (bandR(x, z) >= 5.1 && bandR(x, z) <= 6.4) put(key(x, y, z), [36, 36, 38]); }
        // the peak: a cap's bill jutting out over the visor
        for (let x = -5; x <= 5; x++) {
          const f = front.get(x + "," + 39) ?? 6;
          for (let d = 1; d <= 3 - (Math.abs(x) >= 4 ? 1 : 0); d++) for (const y of [39, 40]) put(key(x, y, f + d), y === 39 ? SHADE : vary(GREY, x, y, f + d, 0.02, 183));
        }
        // a lip at the back
        for (let x = -4; x <= 4; x++) {
          let zb = 99;
          for (let z = -9; z <= 8; z++) if (shellOf(x, 38, z)) { zb = z; break; }
          if (zb < 99) for (const y of [37, 38]) put(key(x, y, zb - 1), y === 37 ? SHADE : GREY);
        }
        // the cheeks: a round dial and two buttons on each side
        for (const [f, lim] of [["left", (x) => x >= 0], ["right", (x) => x <= 0]]) {
          stick(f, -3, -1, 33, 35, 1, (u, v) => (u === -2 && v === 34 ? [60, 62, 64] : BLACK), lim);
          stick(f, 0, 1, 30, 32, 1, (u, v) => (v === 32 ? [230, 150, 40] : v === 31 ? [80, 130, 140] : PALE), lim);
        }
        // the rig: a thick slate vest, its shoulder straps
        begin("modular rig", "aramid", "armour", (x, y, z, rgb) => (rgb === RED ? "polymer" : null), 9000);
        layer([2], (x, y) => y >= 7 && y <= 25, (x, y, z) => (y === 7 || y === 25 ? mix(SLATE, BLACK, 0.4) : vary(SLATE, x, y, z, 0.03, 183)), 2);
        layer([2], (x, y, z) => y >= 24 && y <= 27 && Math.abs(x) >= 2 && Math.abs(x) <= 6, () => SLATE, 3);
        // two chest pouches, each with a red tab on top
        for (const px of [-4, 3]) {
          stick("front", px - 2, px + 1, 16, 21, 2, (u, v, d) => (d === 2 && (u === px - 2 || u === px + 1 || v === 16) ? mix(SLATE, BLACK, 0.3) : SLATE));
          stick("front", px - 2, px + 1, 22, 22, 1, () => RED);
        }
        // the buckle ladder down the middle
        stick("front", -1, 1, 8, 15, 1, (u, v) => (Math.abs(u) === 1 && v % 2 === 0 ? BLACK : mix(SLATE, BLACK, 0.15)));
        // big pouches at the waist, forward of the arms
        for (const sx of [-1, 1]) stick("front", sx > 0 ? 4 : -8, sx > 0 ? 8 : -4, 1, 8, 3, (u, v, d) => (v === 8 && d >= 2 ? mix(SLATE, BLACK, 0.35) : d === 3 && (u === 4 || u === -4) ? mix(SLATE, BLACK, 0.2) : vary(SLATE, u, v, d, 0.03, 184)), (x) => Math.abs(x) <= 9);
        begin("belt", "polymer", "over");
        outerBelt(-1, 0, BLACK, YELLOW);
        // the tank: a round-shouldered cylinder on the back, a dark valve
        begin("air tank", "steel", "armour", null, 6500);
        const zb = Math.min(...[...res.cells.keys()].map(unkey).filter(([x, y, z]) => Math.abs(x) <= 4 && y >= 10 && y <= 20).map((c) => c[2]));
        const cz = zb - 5;
        for (let y = 5; y <= 25; y++) for (let x = -6; x <= 6; x++) for (let z = cz - 5; z <= cz + 5; z++) {
          const r = Math.hypot(x / 1.15, z - cz), cap = y > 22 ? (y - 22) * 1.4 : y < 8 ? (8 - y) * 1.4 : 0;
          if (r > 4.6 - cap) continue;
          put(key(x, y, z), y === 11 || y === 19 ? [80, 90, 88] : vary([104, 118, 114], x, y, z, 0.03, 185));
        }
        for (let y = 26; y <= 28; y++) for (let x = -1; x <= 1; x++) put(key(x, y, cz), y === 28 ? BLACK : [60, 62, 64]); // the valve
        // the hose: from the valve over the right shoulder to the front buckle
        begin("hose", "polymer", "over", null, 400);
        rebase();
        for (const k of strap([[-2, 27, cz + 2], [-6, 27, -4], [-7, 27, 2], [-6, 20, 9], [-4, 12, 10], [-2, 4, 10]], 1)) put(k, YELLOW);
        break;
      }
      case "flight-suit": {
        // an orange one-piece suit, a webbing harness, a white helmet with a
        // tinted visor down
        begin("flight suit", "cloth", "skin");
        const orange = [214, 104, 40];
        paintIf((v) => ![0, 6, 7, 10, 11].includes(v.part), (v) => vary(orange, v.x, v.y, v.z, 0.04, 80));
        begin("gloves", "leather", "skin");
        paintIf((v) => [6, 7, 10, 11].includes(v.part), () => [210, 200, 180]);
        begin("boots", "leather");
        boots([40, 40, 42], -38);
        begin("harness", "cloth", "over");
        for (const sx of [-1, 1]) for (const k of strap([[4 * sx, 26, 0], [4 * sx, 18, 8], [3 * sx, 6, 8], [1 * sx, -4, 8], [5 * sx, -6, 5], [7 * sx, -8, 0], [4 * sx, -6, -5], [3 * sx, 6, -6], [4 * sx, 18, -6], [4 * sx, 26, 0]], 2)) put(k, [60, 62, 64]);
        boss([0, 10, 9], 1, [170, 176, 180]);
        begin("life vest collar", "polymer", "over");
        layer([1, 2], (x, y) => y >= 19 && y <= 27, (x, y, z) => vary([150, 150, 156], x, y, z, 0.03, 81)); // the collar
        begin("flight helmet", "polymer", "armour", (x, y, z) => (z >= 3 && y >= 33 && y <= 38 && Math.abs(x) <= 4 ? "glass" : null));
        head((x, y) => y >= 30, (x, y, z) => (z >= 3 && y >= 33 && y <= 38 && Math.abs(x) <= 4 ? mix([40, 50, 70], [255, 255, 255], y === 38 ? 0.3 : 0) : vary([232, 232, 228], x, y, z, 0.03, 82)), 2);
        break;
      }
      case "eva-suit": {
        // a bulky white pressure suit grown two cells round everything, a
        // round helmet with a gold visor, a life-support pack and a chest panel
        const white = [228, 226, 220];
        begin("pressure suit", "aramid");
        const sh = shell(body, (part) => (part === 0 ? 0 : part === 7 || part === 11 ? 1 : 2));
        for (const [k, c] of sh) { const [x, y, z] = unkey(k); setCell(k, (c.part === 5 || c.part === 9) && y >= 7 && y <= 8 ? [120, 124, 130] : (c.part === 12 || c.part === 14) && Math.abs(y + 22) <= 0 ? [120, 124, 130] : vary(white, x, y, z, 0.025, 83)); }
        begin("bubble helmet", "polymer", "armour", (x, y, z) => (z >= 3 && y >= 32 && y <= 39 && Math.abs(x) <= 4 ? "glass" : y <= 29 ? "steel" : null));
        res.head = true;
        for (let x = -7; x <= 7; x++) for (let y = 28; y <= 43; y++) for (let z = -7; z <= 8; z++) {
          const d = Math.hypot(x, (y - 35.5) * 0.95, z - 0.5);
          if (d > 7.6 || occ.has(key(x, y, z))) continue;
          put(key(x, y, z), z >= 3 && y >= 32 && y <= 39 && Math.abs(x) <= 4 ? mix(GOLD, [255, 255, 255], y >= 38 ? 0.35 : 0) : y <= 29 ? [120, 124, 130] : vary(white, x, y, z, 0.02, 84));
        }
        begin("life-support pack", "polymer");
        for (let x = -6; x <= 6; x++) for (let y = 6; y <= 24; y++) for (let z = -12; z <= -8; z++) { const e = Math.abs(x) === 6 || y === 6 || y === 24; put(key(x, y, z), e ? [190, 190, 186] : white); }
        begin("chest panel", "polymer");
        for (let x = -3; x <= 3; x++) for (let y = 12; y <= 16; y++) { const zf = 9; put(key(x, y, zf), (x + y) % 3 === 0 ? [220, 60, 50] : (x * y) % 4 === 0 ? [60, 180, 220] : [90, 94, 100]); }
        break;
      }
      case "powered-scout":
      case "powered-marine":
      case "powered-heavy":
      case "powered-recon":
      case "powered-medic":
      case "powered-engineer":
      case "powered-vanguard":
      case "powered-salvage": {
        // full-body battle armour: a sealed shell grown out over every part,
        // thicker on the chest, shoulders and shins, broken at the joints by
        // a dark undersuit, the head enclosed with a visor across the eyes.
        // (round 9) visor shapes, markings, an odd pauldron, a fin, packs
        const P = {
          "powered-scout": { base: [214, 216, 210], accent: [232, 96, 36], under: [44, 46, 50], visor: [60, 220, 230], bulk: 0 },
          "powered-marine": { base: [92, 104, 70], accent: [70, 80, 54], under: [40, 42, 40], visor: [230, 170, 50], bulk: 1 },
          "powered-heavy": { base: [70, 74, 80], accent: [200, 170, 40], under: [30, 30, 34], visor: [230, 50, 40], bulk: 2, pack: true },
          "powered-recon": { base: [40, 42, 46], accent: [40, 42, 46], under: [20, 20, 22], visor: [90, 230, 120], bulk: 0, eye: "slit", antenna: true, matte: true },
          "powered-medic": { base: [228, 228, 224], accent: [200, 40, 40], under: [60, 62, 66], visor: [80, 170, 240], bulk: 1, eye: "lenses", mark: "cross" },
          "powered-engineer": { base: [222, 170, 40], accent: [30, 30, 30], under: [44, 44, 46], visor: [240, 140, 40], bulk: 1, eye: "face", mark: "hazard", tools: true },
          "powered-vanguard": { base: [140, 36, 34], accent: [214, 170, 60], under: [36, 30, 30], visor: [250, 220, 120], bulk: 2, eye: "t", pauldron: true, fin: true },
          "powered-salvage": { base: [120, 110, 92], accent: [200, 90, 40], under: [50, 42, 36], visor: [240, 120, 40], bulk: 1, eye: "lenses", patchwork: true },
        }[kind];
        res.head = true;
        const joint = (part, y) => (part === 5 || part === 9 ? y >= 7 : part === 4 || part === 8 ? y <= 11 : false) || ((part === 12 || part === 14) && Math.abs(y + 22) <= 1) || (part === 3 && y >= 4) || part === 1;
        const layers = (part, x, y, z) => {
          if (part === 7 || part === 11) return 0; // gloved fingers: painted
          if (joint(part, y)) return 1;
          let n = 1 + (P.bulk >= 1 ? 1 : 0);
          if (part === 2 && z > 0 && y >= 12) n += 1; // the chest plate
          if ((part === 4 || part === 8) && y >= 17) n += 1 + (P.bulk >= 2 ? 1 : 0); // the shoulders
          if (P.pauldron && part === 4 && y >= 15) n += 3; // one great pauldron, on the left
          if ((part === 12 || part === 14) && y <= -26) n += P.bulk >= 1 ? 1 : 0; // the greaves
          if (part === 13 || part === 15) n = 1 + (P.bulk >= 1 ? 1 : 0); // the boots
          if (part === 0) n = 2; // the helmet
          return n;
        };
        // the eye openings: glass, and how they look
        const EYE = {
          band: (x, y, z) => z >= 3 && y >= 35 && y <= 38 && Math.abs(x) <= 4,
          slit: (x, y, z) => z >= 3 && y >= 36 && y <= 37 && Math.abs(x) <= 4,
          t: (x, y, z) => z >= 3 && ((y >= 36 && y <= 37 && Math.abs(x) <= 4) || (y >= 31 && y <= 35 && Math.abs(x) <= 1)),
          lenses: (x, y, z) => z >= 3 && y >= 35 && y <= 37 && Math.abs(Math.abs(x) - 2.5) <= 1,
          face: (x, y, z) => z >= 3 && y === 37 && Math.abs(x) >= 1 && Math.abs(x) <= 3,
        }[P.eye || "band"];
        const sh = shell(body, layers);
        const PIECE_OF_PART = ["helmet", "gorget", "cuirass", "fauld", "upper arm", "forearm", "gauntlet", "gauntlet", "upper arm", "forearm", "gauntlet", "gauntlet", "leg", "boot", "leg", "boot"];
        // salvage: each plate from another suit
        const SALVAGE = [[120, 110, 92], [92, 104, 70], [150, 84, 50], [86, 90, 96], [176, 160, 120]];
        for (const [k, c] of sh) {
          const [x, y, z] = unkey(k);
          const piece = c.part === 12 || c.part === 14 ? (y > -21 ? "thigh" : "shin") : PIECE_OF_PART[c.part];
          const side = [4, 5, 6, 7, 12, 13].includes(c.part) ? "left " : [8, 9, 10, 11, 14, 15].includes(c.part) ? "right " : "";
          const name = joint(c.part, y) ? "undersuit" : side + piece;
          begin(name, joint(c.part, y) ? "polymer" : "ceramic", joint(c.part, y) ? "under" : "armour", (x, y, z) => (c.part === 0 && EYE(x, y, z) ? "glass" : null));
          const base = P.patchwork ? SALVAGE[Math.floor(hash(name.length, name.charCodeAt(0), name.charCodeAt(name.length - 1), 110) * SALVAGE.length)] : P.base;
          let rgb = joint(c.part, y) ? P.under : vary(base, x, y, z, P.matte ? 0.015 : 0.03, 42);
          if (P.patchwork && !joint(c.part, y) && hash(x, y, z, 111) < 0.06) rgb = mix(rgb, [70, 40, 24], 0.5); // rust and scuffs
          // panel seams: a darker line every few rows on the trunk and limbs
          if (!joint(c.part, y) && c.part !== 0 && (y % 7 === 0) && c.layer > 1) rgb = mix(base, [0, 0, 0], 0.35);
          // accents: a stripe down each shoulder, the boots' toes, a chest mark
          if (!P.mark && !P.patchwork) {
            if ((c.part === 4 || c.part === 8) && y >= 17 && Math.abs(Math.abs(x) - 11) <= 0) rgb = P.accent;
            if ((c.part === 13 || c.part === 15) && z >= 3) rgb = P.accent;
            if (c.part === 2 && z > 0 && y >= 18 && y <= 19 && Math.abs(x) >= 2 && Math.abs(x) <= 5) rgb = P.accent;
          }
          if (P.mark === "cross") {
            const cross = (a, b) => (Math.abs(a) <= 1 && Math.abs(b) <= 3) || (Math.abs(b) <= 1 && Math.abs(a) <= 3);
            if (c.part === 2 && z > 4 && cross(x, y - 18)) rgb = P.accent;
            if ((c.part === 4 || c.part === 8) && Math.abs(x) >= 12 && cross(z, y - 20)) rgb = P.accent;
            if (c.part === 0 && z < -3 && cross(x, y - 37)) rgb = P.accent;
          }
          if (P.mark === "hazard" && !joint(c.part, y) && (((c.part === 4 || c.part === 8) && y >= 17) || ((c.part === 12 || c.part === 14) && y <= -30)) && ((x + y + z + 300) % 4 < 2)) rgb = P.accent;
          if (P.pauldron && c.part === 4 && y >= 15 && y <= 16) rgb = P.accent; // the pauldron's rim
          // the helmet: its eyes, a crest line, the breathing grille
          if (c.part === 0) {
            if (EYE(x, y, z)) rgb = y >= 37 ? mix(P.visor, [255, 255, 255], 0.4) : mix(P.visor, [0, 0, 0], (37 - y) * 0.12);
            else if (P.eye === "face" && z >= 4 && y >= 31 && y <= 39 && Math.abs(x) <= 4) rgb = (y === 33 && (x & 1)) ? [20, 20, 20] : [54, 54, 58]; // a dark faceplate with slots
            else if (x === 0 && y >= 40 && !["powered-scout", "powered-recon"].includes(kind)) rgb = P.accent;
            else if (z >= 4 && y <= 34 && y >= 32 && P.eye !== "t") rgb = mix(base, [0, 0, 0], 0.3); // the breathing grille
          }
          setCell(k, rgb);
        }
        if (P.pauldron) {
          // (in the game) one great pauldron over the left shoulder: three
          // lames stepping out and down over the shell (the shell alone
          // stops at four layers, so the sandbox's read as a bump), their
          // lower edges gold
          begin("left pauldron", "ceramic");
          const seeds = [];
          for (const [k, c] of sh) { const [x, y] = unkey(k); if ((c.part === 4 && y >= 15) || (c.part === 2 && x >= 9 && y >= 22)) seeds.push(k); }
          const lames = outside(new Set([...occ, ...res.cells.keys()]), seeds, 3, (x, y, z, l) => x >= 7 && y >= 15 - 2 * l && y <= 27 - l);
          for (const k of lames) {
            const [x, y, z] = unkey(k);
            const lame = y >= 23 ? 0 : y >= 19 ? 1 : 2;
            const edge = y === 23 || y === 19 || y === 15 - 2 * 0 || y <= 13;
            put(k, edge ? P.accent : vary(mix(P.base, [0, 0, 0], lame * 0.08), x, y, z, 0.03, 112));
          }
        }
        begin("undersuit", "polymer", "under");
        paintIf((v) => v.part === 7 || v.part === 11 || v.part === 6 || v.part === 10, () => P.under);
        if (P.fin) {
          begin("helmet", "ceramic");
          // a fin along the crown, front to back
          const top = new Map();
          for (const k of res.cells.keys()) { const [x, y, z] = unkey(k); if (x === 0 && y >= 38) top.set(z, Math.max(top.get(z) ?? -99, y)); }
          for (const [z, y] of top) if (z <= 4 && z >= -6) for (let d = 1; d <= (z > 2 ? 1 : z < -3 ? 3 : 2); d++) put(key(0, y + d, z), P.accent);
        }
        if (P.antenna) {
          begin("helmet", "ceramic");
          for (let y = 38; y <= 47; y++) put(key(-6, y, -2), y > 45 ? P.visor : P.under);
        }
        if (P.pack || P.tools) {
          begin(P.tools ? "tool pack" : "power pack", "ceramic");
          // a pack on the back: a block over the shoulder blades, its vents
          // (or, on the engineer, a frame with a coil of cable and a cutter)
          for (let x = -5; x <= 5; x++) for (let y = 9; y <= 22; y++) for (let z = -10; z <= -6; z++) {
            const k = key(x, y, z);
            if (occ.has(k) || res.cells.has(k)) continue;
            const e = Math.abs(x) === 5 || y === 9 || y === 22 || z === -10;
            if (P.tools && z === -10 && y >= 12 && y <= 18 && Math.abs(x) <= 3) { put(k, Math.hypot(x, y - 15) <= 2.5 && Math.hypot(x, y - 15) >= 1.2 ? [200, 60, 40] : [44, 44, 46]); continue; }
            put(k, !P.tools && z === -10 && y % 3 === 0 && Math.abs(x) <= 3 ? P.under : e ? mix(P.base, [0, 0, 0], 0.2) : P.base);
          }
          if (P.tools) for (let y = 23; y <= 30; y++) put(key(5, y, -8), y >= 28 ? [190, 194, 200] : [44, 44, 46]); // the cutter's arm over the shoulder
        }
        break;
      }
    }
    // (round 9) kit: things carried over the outfit. "light": magazines, a
    // sidearm, a bandage; "full": also a tourniquet, a radio, a knife,
    // grenades, a canteen and a light. On a powered suit they clamp to the
    // plates (sealant foam for the bandage). Masses are each thing's own
    // (a loaded magazine, a pistol), not its voxels' sheet weight.
    if (look.kit && look.kit !== "none" && look.kit !== "dyed") {
      const powered = kind.startsWith("powered");
      const full = look.kit === "full";
      const POUCH = res.vestRgb ? res.vestRgb : res.items.has("chest rig") ? [150, 128, 92] : kind === "tactical-urban" ? [36, 38, 40] : kind === "tactical-arctic" ? [210, 212, 214] : kind === "tactical-jungle" ? [70, 74, 50] : [74, 78, 62];
      const MAG = [40, 40, 42], GUN = [34, 34, 36], STEELISH = [150, 154, 160];
      const pouchRgb = powered ? [60, 62, 60] : POUCH;
      const shade = (rgb, t) => mix(rgb, [0, 0, 0], t);
      // magazines: three double pouches across the belly, the mags' tops
      // standing out of them; on a suit, clamped on the left thigh instead
      begin("magazines", "polymer", "over", null, powered ? 3 * 900 : 6 * 480);
      if (!powered) {
        for (const px of [-4, 0, 4]) {
          const out = stick("front", px - 1, px + 1, 8, 12, 2, (u, v, d) => (v === 12 && d >= 1 ? shade(pouchRgb, 0.3) : u === px + 1 && d === 2 ? shade(pouchRgb, 0.15) : vary(mix(pouchRgb, [255, 255, 255], 0.1), u, v, d, 0.04, 104)));
          if (out !== null) for (const mx of [px - 1, px + 1]) for (let y = 13; y <= (mx < px ? 14 : 13); y++) put(key(mx, y, out - 1), MAG);
        }
      } else {
        for (const z of [-1, 1, 3]) stick("left", z, z, -15, -8, 1, (u, v) => (v >= -9 ? STEELISH : MAG), (x) => x >= 1 && x <= 11);
      }
      // a sidearm: a holster on the right thigh (a drop-leg rig, two
      // straps), the grip standing out of its top, raked back
      begin("sidearm", "steel", "over", null, 950);
      const hx = stick("right", -2, 1, -16, -8, 2, (u, v, d) => (powered ? (d === 2 && v === -8 ? STEELISH : shade(pouchRgb, 0.1)) : vary(shade(pouchRgb, 0.15), u, v, d, 0.04, 105)), (x) => x <= -1 && x >= -11);
      if (hx !== null) for (const [y, z] of [[-7, 0], [-6, 0], [-6, -1], [-5, -1], [-5, -2]]) put(key(hx + 1, y, z), GUN);
      if (!powered) { begin("sidearm", "cloth", "over", null, 950); band((x, y, z) => x <= -1 && x >= -11 && (y === -10 || y === -14) && z < 4, () => shade(pouchRgb, 0.3)); }
      // a bandage round the left forearm (bare skin or sleeve), stained;
      // on a suit, blobs of orange sealant foam over cracks
      if (!powered) {
        begin("bandage", "cloth", "over", null, 60);
        band((x, y, z) => x >= 9 && y >= 2 && y <= 5, (x, y, z) => (z >= 1 && y >= 3 && y <= 4 && hash(x, y, z, 106) < 0.7 ? [150, 30, 28] : vary([232, 226, 210], x, y, z, 0.03, 107)));
      } else {
        begin("sealant patches", "polymer", "over", null, 150);
        for (const [f, u, v, lim] of [["front", 4, 15, null], ["front", -4, -12, (x) => x <= -1], ["left", 0, 19, (x) => x >= 6]]) stick(f, u - 1, u + 1, v - 1, v + 1, 1, (a, b, d, x, y, z) => (hash(x, y, z, 108) < 0.75 ? vary([230, 130, 40], x, y, z, 0.08, 109) : null), lim);
      }
      if (full) {
        // a tourniquet high on the right arm, its red tab
        begin("tourniquet", "cloth", "over", null, 80);
        // (in the game: only round the right upper arm, part 8; the
        // sandbox's took the torso's side too, a bar floating off the back)
        band((x, y, z) => y >= 15 && y <= 16 && nearPart(x, y, z) === 8, (x, y, z) => (z >= 2 && y === 16 ? [200, 40, 36] : [26, 26, 26]));
        // a radio on the back, left, its whip aerial
        begin("radio", "polymer", "over", null, 1100);
        const rz = stick("back", 2, 5, 12, 19, 2, (u, v, d) => (v === 19 && u === 5 ? STEELISH : d === 2 && v === 16 && u >= 3 ? [70, 200, 90] : shade(pouchRgb, 0.2)));
        if (rz !== null) for (let y = 20; y <= 33; y++) put(key(5, y, rz + 1), [24, 24, 24]);
        // a knife upside down on the left of the chest
        begin("knife", "steel", "over", null, 300);
        const kz = stick("front", 6, 7, 15, 21, 1, () => shade(pouchRgb, 0.3), (x) => x <= 8);
        if (kz !== null) for (const y of [13, 14]) put(key(6, y, kz), GUN);
        // grenades: two on the right of the belly, on a suit at the hip
        begin("grenades", "steel", "over", null, 2 * 400);
        for (const gx of [-7, -5]) stick("front", gx, gx + 1, powered ? -1 : 11, powered ? 0 : 12, 2, (u, v, d) => (d === 2 && v === (powered ? 0 : 12) && u === gx ? STEELISH : [74, 84, 56]), (x) => x <= -1 && x >= -9);
        // a canteen on the back of the right hip
        begin("canteen", "polymer", "over", null, 1100);
        stick("back", -6, -3, -3, 2, 2, (u, v, d) => (v === 2 && Math.abs(u + 4.5) <= 0.5 ? [30, 30, 30] : powered ? [60, 62, 60] : shade(pouchRgb, 0.05)), (x) => x <= 0);
        // a light: on a helmet's left side, or a suit's right shoulder
        begin("light", "polymer", "over", null, 120);
        if (res.head || powered) {
          if (powered) stick("front", -11, -9, 21, 22, 2, (u, v, d) => (d === 2 ? [250, 250, 220] : GUN), (x) => x <= -7);
          else stick("left", -1, 1, 38, 39, 2, (u, v, d) => (d === 2 && u === 1 ? [250, 250, 220] : GUN), (x) => x >= 0);
        } else stick("front", -7, -6, 21, 23, 1, (u, v) => (v === 23 ? [250, 250, 220] : GUN), (x) => x <= -1 && x >= -9);
      }
    }
    return res;
  }

  // ---------------------------------------------------------------------
  // The game's armour piece a world cell falls in (armour::piece_of: the
  // legs split at the knee, y −21 in these cells)
  const pieceOf = (part, y) => [0, 1, 2, 3, 4, 6, 8, 8, 5, 7, 9, 9, null, 14, null, 15][part] ?? (part === 12 ? (y > -21 ? 10 : 12) : (y > -21 ? 11 : 13));

  // An outfit laid on a body (see the top)
  function template(look, bodyCells) {
    const body = new Map();
    for (const c of bodyCells) body.set(key(c.x, c.y, c.z), { part: c.part, tissue: c.tissue | 0, x: c.x, y: c.y, z: c.z });
    const out = { cells: new Map(), paint: new Map(), head: false };
    if (!look || !look.outfit || look.outfit === "none") return out;
    const res = outfit({ ...look, dye: DYES[look.dye] ? look.dye : "madder", trim: DYES[look.trim] ? look.trim : "weld" }, body);
    out.head = !!res.head;
    // what shows at each cell: the item laid last there, and its material
    const mat = new Map();
    for (const it of res.items.values()) for (const m of [it.cells, it.paint]) for (const [k, c] of m) if (!mat.has(k) || mat.get(k).seq < c.seq) mat.set(k, c);
    for (const [k, rgb] of res.paint) { const v = body.get(k); if (v && v.tissue === 0) out.paint.set(k, rgb); }
    // each outside cell's part: the nearest body cell's (outward a ring at a time)
    const near = new Map();
    let front = [...body.keys()];
    for (const k of front) near.set(k, body.get(k).part);
    for (let r = 0; r < 14 && [...res.cells.keys()].some((k) => !near.has(k)); r++) {
      const next = [];
      for (const k of front) {
        const [x, y, z] = unkey(k);
        for (const [a, b, c] of N6) { const n = key(x + a, y + b, z + c); if (!near.has(n)) { near.set(n, near.get(k)); next.push(n); } }
      }
      front = next;
    }
    for (const [k, rgb] of res.cells) {
      if (body.has(k)) continue;
      const [x, y, z] = unkey(k);
      const part = near.get(k) ?? 2;
      // (by the body: within two cells of a body cell)
      let root = false;
      for (let a = -2; a <= 2 && !root; a++) for (let b = -2; b <= 2 && !root; b++) for (let c = -2; c <= 2 && !root; c++) if (body.has(key(x + a, y + b, z + c))) root = true;
      out.cells.set(k, { part, rgb: rgb.map((v) => Math.max(0, Math.min(255, Math.round(v)))), mat: (mat.get(k) && mat.get(k).mat) || "cloth", piece: pieceOf(part, y), root });
    }
    return out;
  }

  // The template on a body as it is now (see the top)
  const N26 = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) N26.push([a, b, c]);
  const N124 = [];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) if (a || b || c) N124.push([a, b, c]);
  function fit(tpl, set, origins, worn) {
    const V = window.Voxels;
    if (!tpl || (!tpl.cells.size && !tpl.paint.size)) return { set: null, paint: new Map(), head: [], sig: "0" };
    const parts = new Set(), here = new Set(), paint = new Map();
    for (const v of set.voxels.values()) {
      parts.add(v.part);
      const o = origins[v.part] || [0, 0, 0];
      const k = key(o[0] + v.x, o[1] + v.y, o[2] + v.z);
      here.add(k);
      const p = v.tissue === 0 ? tpl.paint.get(k) : undefined;
      if (p) paint.set(V.key(v.part, v.x, v.y, v.z), p);
    }
    const ok = (c) => parts.has(c.part) && !(worn && worn.has(c.piece));
    const anchored = (k) => {
      const [x, y, z] = unkey(k);
      for (const [a, b, c] of N124) if (here.has(key(x + a, y + b, z + c))) return true;
      return false;
    };
    const kept = new Set(), queue = [];
    for (const [k, c] of tpl.cells) if (c.root && ok(c) && anchored(k)) { kept.add(k); queue.push(k); }
    while (queue.length) {
      const [x, y, z] = unkey(queue.pop());
      for (const [a, b, c] of N26) {
        const n = key(x + a, y + b, z + c);
        if (kept.has(n)) continue;
        const h = tpl.cells.get(n);
        if (h && !h.root && ok(h)) { kept.add(n); queue.push(n); }
      }
    }
    let out = null;
    const head = [];
    if (kept.size) {
      out = V.create();
      for (const k of kept) {
        const [x, y, z] = unkey(k), c = tpl.cells.get(k), o = origins[c.part] || [0, 0, 0];
        if (here.has(k)) continue; // (a cell the body fills now: a piece's own, never drawn over)
        V.put(out, c.part, x - o[0], y - o[1], z - o[2], 0, 0, c.rgb);
        if (tpl.head && (c.part === 0 || c.part === 1)) head.push([x, y, z]);
      }
    }
    return { set: out, paint, head, sig: `${kept.size}:${[...kept].reduce((s, k) => (s * 31 + k) | 0, 7)}:${paint.size}` };
  }

  return { template, fit, pieceOf, MATERIALS, DYES };
})();
