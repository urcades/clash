// Body cosmetics (from the sandbox on claude/project-thread-kzlgdg,
// game/cosmetics/cosmetics.js, the owner's picks of 2026-12-14): hair,
// a fringe, the hair's colour, the skin's tone, the eyes' tint and a
// beard, on the game's own 20 mm voxel grid. Nothing here touches the
// server's body: a look is drawn only. Skin and eyes are a palette
// (Voxels.exposed's look.palette); tight hair and stubble are painted on
// the scalp's own skin voxels (look.paint: the skin colours it, armour's
// colour wins over it, and a cut takes it with the skin); grown hair is a
// voxel set of its own, drawn posed with the body's bones as the armour's
// shell is.
//
// Grown hair stays only while it hangs from the body: each kept hair cell
// is joined, through other hair cells, to a head voxel the body still
// has (or to its helmet), and lies on a part the body still has. A
// cut through the scalp takes the tail tied there; a head cut off leaves
// the hair on the head (a piece keeps its own look, frozen at the cut).
// A helmet: the hair by it (a cell from it) is gone, the rest kept.
//
// Coordinates: rest-pose world cells (a part's cell + Voxels.origins of
// the part), x the body's left, y up, z its front.
//
//   Groom.decode(code) → look { hair, fringe, hairColour, skin, eyes,
//     beard } (names); Groom.encode(look) → code (0..2^24, 0 today's look)
//   Groom.roll(seed, form) → a look drawn for a body of `form` (1 a woman)
//   Groom.seedOf(id, form, figures) → the seed a body's drawn look uses
//   Groom.palette(look, colours) → a tissue palette with the look's skin
//     and eyes (colours: Voxels.COLORS or a kind's), or null when both
//     are the game's
//   Groom.template(look, bodyCells, armourCells) → { hair: Map world key
//     → { part, rgb }, paint: Map world key → rgb }: bodyCells and
//     armourCells are [{ part, x, y, z, tissue? }] in world cells
//   Groom.fit(tpl, set, origins, helmet, skin) → { hair (a Voxels set, or null),
//     paint (Map Voxels.key → rgb), sig (what was kept) }; helmet: world
//     cells [x, y, z] of what the body wears on its head; skin: the
//     palette's skin, which stubble is mixed from
//   Groom.rebase(origins) → origins with the hips' at 0: the cells all of
//     this is laid in (pass these to fit, and use them for the world cells)
//   Groom.CHOICES: each field's names, in code order
window.Groom = (() => {
  "use strict";
  const key = (x, y, z) => ((x + 128) << 16) | ((y + 128) << 8) | (z + 128);
  const unkey = (k) => [(k >> 16) - 128, ((k >> 8) & 255) - 128, (k & 255) - 128];
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // a deterministic hash of a cell, 0..1
  const hash = (x, y, z, s = 0) => {
    let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const vary = (rgb, x, y, z, amount, s = 0) => {
    const f = 1 + (hash(x, y, z, s) * 2 - 1) * amount;
    return rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * f))));
  };

  // ---------------------------------------------------------------------
  // The choices, in code order (a code packs each one's index)
  const SKINS = [
    ["game", null], // the game's own skin (Voxels.COLORS[0])
    ["porcelain", [240, 212, 192]], ["rose", [232, 186, 166]], ["olive", [196, 156, 112]],
    ["tan", [176, 128, 90]], ["umber", [128, 84, 56]], ["ebony", [86, 56, 40]], ["ashen", [196, 190, 182]],
  ];
  const EYES = [
    ["game", null], // the game's: the skin, shaded darker
    ["brown", [92, 58, 34]], ["hazel", [132, 104, 50]], ["green", [70, 120, 70]], ["blue", [64, 112, 176]],
    ["grey", [128, 138, 150]], ["amber", [196, 140, 40]], ["pale", [176, 208, 224]],
  ];
  const HAIRS = [
    ["brown", [86, 58, 38]], ["black", [34, 28, 26]], ["chestnut", [126, 70, 40]], ["auburn", [150, 60, 30]],
    ["blond", [212, 176, 104]], ["ash", [168, 160, 146]], ["white", [226, 222, 214]], ["red", [178, 74, 36]],
  ];
  const STYLES = ["none", "crop", "shaggy", "long", "ponytail", "topknot", "braids", "mohawk", "sleek-pony", "high-pony",
    "bun", "bob", "loose", "waves", "half-up", "crown-braid", "side-braid", "twin-tails"];
  const FRINGES = ["none", "blunt", "heavy", "wispy", "curtain", "side-swept", "tendrils"];
  const BEARDS = ["none", "stubble", "moustache", "full", "forked"];
  const TIE = [120, 44, 40]; // a tie or a ribbon: madder
  // (outfits, outfit.js) what is worn over the body, its kit, and the two
  // cloth colours some outfits take. Append only: a code keeps its index.
  const OUTFITS = ["none", "barbarian", "warlord", "sorceress", "bikini-plate", "bikini-mail", "legionary", "hoplite", "gladiator", "cataphract",
    "peasant", "chiton", "nomad", "druid", "powered-scout", "powered-marine", "powered-heavy", "powered-recon", "powered-medic", "powered-engineer",
    "powered-vanguard", "powered-salvage", "tactical", "tactical-desert", "tactical-urban", "tactical-jungle", "tactical-arctic",
    "insurgent-jacket", "insurgent-hoodie", "insurgent-track", "insurgent-fatigue", "response-swat", "response-gasmask", "response-ranger", "response-cap",
    "flight-suit", "eva-suit", "visor-rig"];
  const KITS = ["none", "light", "full", "dyed"]; // (dyed: nothing carried, and its plain cloth in its dye: the Tower's street people)
  const DYES = ["madder", "woad", "weld", "green", "linen", "black", "murrey", "russet"];
  // [field, names, bits] (the outfit's fields after the body's 20 bits:
  // a code from before outfits is the same look with none)
  const FIELDS = [
    ["hair", STYLES, 5], ["fringe", FRINGES, 3], ["hairColour", HAIRS.map((h) => h[0]), 3],
    ["skin", SKINS.map((s) => s[0]), 3], ["eyes", EYES.map((e) => e[0]), 3], ["beard", BEARDS, 3],
    ["outfit", OUTFITS, 6], ["kit", KITS, 2], ["dye", DYES, 3], ["trim", DYES.slice(2).concat(DYES.slice(0, 2)), 3],
  ];
  const CHOICES = Object.fromEntries(FIELDS.map(([f, names]) => [f, names.filter((n) => n !== "dyed")]));
  function decode(code) {
    const look = {};
    let c = Number(code) || 0, shift = 0;
    for (const [f, names, bits] of FIELDS) {
      const i = Math.floor(c / 2 ** shift) % 2 ** bits;
      look[f] = names[i] || names[0];
      shift += bits;
    }
    return look;
  }
  function encode(look) {
    let code = 0, shift = 0;
    for (const [f, names, bits] of FIELDS) {
      code += Math.max(0, names.indexOf(look && look[f])) * 2 ** shift;
      shift += bits;
    }
    return code;
  }
  // The styles drawn for a man and for a woman (the owner asked for more
  // of the long and feminine styles; any style can be chosen for either).
  const MANS = ["none", "crop", "crop", "shaggy", "shaggy", "long", "ponytail", "topknot", "mohawk", "bun", "loose", "half-up"];
  const WOMANS = ["long", "ponytail", "braids", "sleek-pony", "high-pony", "bun", "bob", "loose", "waves", "half-up", "crown-braid", "side-braid", "twin-tails"];
  function roll(seed, form) {
    let s = (Number(seed) >>> 0) || 1;
    const next = () => { s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909); s ^= s >>> 16; return (s >>> 0) / 4294967296; };
    const pick = (list) => list[Math.floor(next() * list.length) % list.length];
    const woman = form === 1;
    return {
      hair: pick(woman ? WOMANS : MANS),
      fringe: next() < 0.5 ? "none" : pick(FRINGES.slice(1)),
      hairColour: pick(HAIRS.map((h) => h[0])),
      skin: pick(SKINS.slice(1).map((x) => x[0])),
      eyes: pick(EYES.slice(1).map((x) => x[0])),
      beard: woman ? "none" : pick(["none", "none", "stubble", "moustache", "full", "forked"]),
      // (outfits: a drawn look wears none; the page chooses one)
      outfit: "none", kit: "none", dye: "madder", trim: "weld",
    };
  }
  // a body's seed: its id, form and figures (a new opponent's figures are
  // drawn anew, so its look is too)
  function seedOf(id, form, figures) {
    let h = 2166136261;
    const f = figures || {};
    for (const v of [id, form, f.frame, f.muscle, f.fat, f.endurance, f.speed]) { h ^= (Number(v) || 0) & 0xffff; h = Math.imul(h, 16777619); h ^= ((Number(v) || 0) >>> 16); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  const rgbOf = (list, name) => (list.find((e) => e[0] === name) || list[0])[1];
  function palette(look, colours) {
    const skin = rgbOf(SKINS, look.skin), iris = rgbOf(EYES, look.eyes);
    if (!skin && !iris) return null;
    const p = colours.slice();
    if (skin) p[0] = skin;
    // the eyes: the game's two voxels each, only tinted (the owner: no pupil, no brows)
    const eye = iris ? mix(iris, [0, 0, 0], 0.3) : mix(p[0], [0, 0, 0], 0.36);
    p[10] = eye; p[11] = eye;
    return p;
  }

  // ---------------------------------------------------------------------
  // The generators (as the sandbox has them)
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
  // lower behind the ears and at the nape.
  const hairline = (x, z, low) => (z >= 3 ? 40 : z >= 1 ? (Math.abs(x) >= 4 ? 36 : 38) : z >= -1 ? 35 : low ? 31 : 33);
  function hair(style, occ, body) {
    const head = [];
    for (const v of body.values()) if (v.part === 0 && v.tissue === 0) head.push(v);
    const scalp = (low) => head.filter((v) => v.y >= hairline(v.x, v.z, low)).map((v) => key(v.x, v.y, v.z));
    const out = new Map(); // key → shade 0..1 (0 root .. 1 tip), for colour
    const put = (x, y, z, t = 0) => { const k = key(x, y, z); if (!occ.has(k)) out.set(k, t); };
    const cap = (layers, low, pred) => { for (const k of outside(occ, scalp(low), layers, pred)) out.set(k, 0); };
    // (round 2) painted hair: the scalp's own skin cells in the hair's
    // colour, no voxel added, for hair pulled flat and tight to the head.
    // Each cell's value is its strand shade (1 lit, < 1 the comb's furrows):
    // furrows run from the brow back to wherever the hair is gathered.
    out.paint = new Map();
    const paint = (low, keep) => {
      for (const v of head) {
        if (v.y < hairline(v.x, v.z, low) || (keep && !keep(v.x, v.y, v.z))) continue;
        const top = v.y >= 40 && Math.abs(v.x) <= 3;
        const furrow = top ? Math.abs(v.x) % 2 === 1 : (v.y + (v.z > 0 ? 0 : 1)) % 2 === 0;
        out.paint.set(key(v.x, v.y, v.z), furrow ? 0.84 : 1);
      }
    };
    // the body's extent along z in each (x, y) column: [front-most back, front]
    const ext = new Map();
    for (const k of occ) {
      const [x, y, z] = unkey(k), c = x + "," + y, e = ext.get(c);
      if (!e) ext.set(c, [z, z]); else { e[0] = Math.min(e[0], z); e[1] = Math.max(e[1], z); }
    }
    const frontOf = (x, y, z) => { const e = ext.get(x + "," + y); return e ? Math.max(z, e[1] + 1) : z; };
    const parting = (x, y, z) => !(x === 0 && y >= 40 && z >= -1); // a centre parting stays skin
    // (round 3) a tail or a plait: a rounded cross-section swept along
    // `path` ([x, y, z] points, joined in straight runs). `shape(f, i)`
    // gives each row's section by its fraction 0..1 along and its index:
    // 1 one cell, 2 two by two, 3 a plus three across, 4 a full three by
    // three. A section wider than one is pushed `lift` (a unit step, away
    // from the body) until it clears the body, so a thick tail never sinks
    // into the back or the chest.
    const SECTIONS = {
      1: [[0, 0]],
      2: [[0, 0], [-1, 0], [0, -1], [-1, -1]],
      3: [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]],
      4: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
    };
    const along = (path, shape, lift = [0, 0, -1]) => {
      const pts = [];
      for (let i = 0; i + 1 < path.length; i++) {
        const [a, b] = [path[i], path[i + 1]], n = Math.max(...[0, 1, 2].map((c) => Math.abs(b[c] - a[c]))) || 1;
        for (let j = 0; j < n; j++) pts.push([0, 1, 2].map((c) => Math.round(a[c] + ((b[c] - a[c]) * j) / n)));
      }
      pts.push(path[path.length - 1]);
      let push = 0;
      pts.forEach(([x, y, z], i) => {
        const f = i / Math.max(1, pts.length - 1), sec = SECTIONS[shape(f, i)] || SECTIONS[1];
        // never lift less than the row above did: the tail stays smooth
        const clear = (k) => sec.every(([u, w]) => !occ.has(key(x + lift[0] * k + u, y, z + lift[2] * k + w)));
        while (push < 4 && !clear(push)) push++;
        const cx = x + lift[0] * push, cz = z + lift[2] * push;
        for (const [u, w] of sec) put(cx + u, y, cz + w, 0.15 + f * 0.8 + (((u + w + i) & 1) ? 0.08 : 0));
      });
      return pts;
    };
    // the plait's section: a fat bump every other row, a waist between,
    // thinning toward the tie
    const plaitShape = (fat, thin) => (f, i) => (f > 0.9 ? 2 : i % 2 ? thin : fat);
    // loose hair: grown one cell on the sides and back (the crown painted
    // flat with a centre parting), falling to `hem` at the back and
    // `sideHem` in front of the shoulders; `wave` kinks every column
    const loose = (hem, sideHem, wave, crown = true) => {
      if (crown) paint(true, parting);
      cap(1, true, (x, y, z) => (crown ? y < 40 || Math.abs(x) >= 3 : parting(x, y, z)) && !(z >= 3 && y >= 38 && Math.abs(x) <= 3));
      const lowest = new Map();
      for (const k of out.keys()) {
        const [x, y, z] = unkey(k);
        if (y > 35) continue;
        const c = x + "," + z;
        if (!lowest.has(c) || unkey(lowest.get(c))[1] > y) lowest.set(c, k);
      }
      for (const k of lowest.values()) {
        const [x0, y0, z0] = unkey(k);
        const front = z0 > -1 && Math.abs(x0) >= 4;
        const s = Math.sign(x0) || 1;
        const dir = front ? 1 : -1; // front locks lie down the chest, the rest down the back
        const end = front ? sideHem : hem;
        let z = z0;
        for (let y = y0 - 1; y >= end; y--) {
          // lie on whatever is under it: the cell just past the body's
          // surface along z, filling the step when the body pushes it out
          const e = ext.get(x0 + "," + y);
          const want = e ? (dir > 0 ? Math.max(z, e[1] + 1) : Math.min(z, e[0] - 1)) : z;
          for (let zz = z; zz !== want; zz += dir) put(x0, y + 1, zz + dir, (y0 - y) / Math.max(1, y0 - end));
          z = want;
          const t = (y0 - y) / Math.max(1, y0 - end);
          let wz = z;
          if (wave && Math.sin((y + x0 * 0.7) * 0.7) > 0.35) { wz += dir; put(x0, y, z, t); }
          if (!front && y - end < 2 && Math.abs(x0) >= 3) put(x0 + s, y, wz, t); // the hem flares
          if (front && y < y0 - 2) put(x0 - s, y, wz, t); // a lock two cells wide
          if (!front && hash(x0, 0, z0, 11) < 0.35 && y === end) continue; // a ragged hem
          put(x0, y, wz, t);
        }
      }
    };
    // a column of hair falling straight down from each cell of `from` to
    // `hem`, kept off the body (moved out along z or x while it would
    // be inside)
    const fall = (from, hem, away) => {
      for (const k of from) {
        let [x, y, z] = unkey(k);
        for (let yy = y - 1; yy >= hem; yy--) {
          let tries = 0;
          while (occ.has(key(x, yy, z)) && tries++ < 4) { x += away[0]; z += away[1]; }
          put(x, yy, z, (y - yy) / Math.max(1, y - hem));
        }
      }
    };
    switch (style) {
      case "none":
        break;
      case "crop":
        cap(1, false);
        break;
      case "shaggy": {
        cap(1, false);
        // a second, ragged layer over the crown and fringe
        const more = outside(occ, [...out.keys()], 1, (x, y, z) => y >= 38 && hash(x, y, z, 3) < 0.7);
        for (const k of more) out.set(k, 0.4);
        // a fringe hanging one cell lower over the brow
        for (const k of [...out.keys()]) {
          const [x, y, z] = unkey(k);
          if (z >= 4 && y === 39 && Math.abs(x) <= 3 && hash(x, y, z, 5) < 0.6) put(x, 38, z + 0, 0.7);
        }
        break;
      }
      case "long": {
        cap(1, true);
        // the cap's cells at the back and sides fall to the shoulder blades
        const edge = [...out.keys()].filter((k) => { const [x, y, z] = unkey(k); return z <= 1 && y <= 34 && y >= 31; });
        const lowest = new Map();
        for (const k of edge) { const [x, y, z] = unkey(k); const c = x + "," + z; if (!lowest.has(c) || unkey(lowest.get(c))[1] > y) lowest.set(c, k); }
        fall([...lowest.values()].filter((k) => { const [x, , z] = unkey(k); return Math.abs(x) <= 5 || z <= -2; }), 16, [0, -1]);
        // side curtains framing the face, in front of the ears to the jaw
        for (const s of [-1, 1]) for (let y = 30; y <= 37; y++) for (let z = 0; z <= 3; z++) {
          let x = 5 * s;
          while (occ.has(key(x, y, z))) x += s;
          if (z === 3 && y < 34) continue;
          put(x, y, z, (37 - y) / 10);
        }
        // the sides fall over the shoulders, pushed outward
        for (const k of [...lowest.values()]) {
          const [x, y, z] = unkey(k);
          if (Math.abs(x) >= 5 && z > -2) fall([k], 22, [Math.sign(x), 0]);
        }
        break;
      }
      case "ponytail": {
        cap(1, false, (x, y, z) => !(Math.abs(x) >= 5 && y < 37)); // tied back: flat at the sides
        // the tie at the back of the crown, then a tail curving down
        const tie = [0, 37, -6];
        for (let dx = -1; dx <= 1; dx++) for (let dy = 0; dy <= 1; dy++) put(tie[0] + dx, tie[1] + dy, tie[2], 0.2);
        along([[0, 38, -7], [0, 36, -8], [0, 30, -8], [0, 22, -8]], (f) => (f < 0.1 ? 3 : f < 0.55 ? 4 : f < 0.8 ? 3 : 2));
        for (let dx = -1; dx <= 1; dx++) out.set(key(dx, 37, -6), -1); // the tie itself (a band)
        break;
      }
      case "topknot": {
        cap(1, false);
        for (let x = -1; x <= 1; x++) for (let z = -2; z <= 0; z++) for (let y = 43; y <= 44; y++) put(x, y, z, 0.3);
        put(0, 45, -1, 0.5);
        for (let x = -1; x <= 1; x++) for (let z = -2; z <= 0; z++) out.set(key(x, 43, z), 0.3);
        break;
      }
      case "braids": {
        cap(1, true, (x, y, z) => !(z <= -3 && y < 35));
        // two braids from behind the ears, over the shoulders to the chest
        for (const s of [-1, 1]) {
          const path = [];
          let z = 1;
          for (let y = 34; y >= 14; y--) { z = frontOf(6 * s, y, z); path.push([6 * s, y, z]); }
          const pts = along(path, plaitShape(3, 2), [0, 0, 1]);
          const [lx, ly, lz] = pts[pts.length - 1];
          put(lx, ly - 1, lz + 1, -1); // a tie
          for (const [u, w] of SECTIONS[3]) put(lx + u, ly - 2, lz + 1 + w, 0.9); // the tuft below it
        }
        break;
      }
      case "sleek-pony": {
        // painted flat to the crown, tied at the back, the tail to the shoulder blades
        paint(true);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 0; dy++) put(dx, 38 + dy, -5, -1); // the tie
        along([[0, 38, -7], [0, 36, -8], [0, 30, -9], [0, 22, -9], [0, 14, -8]], (f) => (f < 0.06 ? 3 : f < 0.45 ? 4 : f < 0.75 ? 3 : f < 0.92 ? 2 : 1));
        break;
      }
      case "high-pony": {
        paint(true);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -3; dz <= -2; dz++) put(dx, 42, dz, -1); // the tie on the crown
        along([[0, 44, -3], [0, 44, -5], [0, 42, -7], [0, 37, -8], [0, 30, -9], [0, 20, -8]], (f) => (f < 0.08 ? 3 : f < 0.5 ? 4 : f < 0.8 ? 3 : f < 0.93 ? 2 : 1));
        break;
      }
      case "bun": {
        // painted, gathered into a low bun at the nape
        paint(true);
        for (let x = -2; x <= 2; x++) for (let y = 33; y <= 36; y++) for (let z = -7; z <= -5; z++) {
          if ((Math.abs(x) === 2 && (y === 33 || y === 36)) || (z === -7 && (Math.abs(x) === 2 || y === 33 || y === 36))) continue;
          put(x, y, z, 0.3 + 0.2 * hash(x, y, z, 4));
        }
        for (let x = -1; x <= 1; x++) put(x, 37, -5, -1); // a ribbon over it
        break;
      }
      case "bob":
        // chin length, a straight fringe, the crown painted
        loose(31, 31, false);
        for (let x = -3; x <= 3; x++) put(x, 39, 5, 0.1); // the fringe
        for (let x = -3; x <= 3; x++) if (Math.abs(x) >= 2) put(x, 38, 5, 0.2);
        break;
      case "loose":
        loose(12, 18, false);
        break;
      case "waves":
        loose(10, 16, true);
        break;
      case "half-up":
        // the top drawn back and tied, the rest left long
        loose(12, 20, true);
        for (let dx = -1; dx <= 1; dx++) put(dx, 38, -6, -1);
        along([[0, 38, -7], [0, 34, -8], [0, 28, -8]], (f) => (f < 0.5 ? 3 : 2));
        break;
      case "crown-braid": {
        // painted, a single plait wound round the head over the hairline
        paint(true);
        // march out from the head's middle at each angle to the first empty cell
        const ring = [];
        for (let a = 0; a < 48; a++) {
          const t = (a / 48) * Math.PI * 2, dx = Math.sin(t), dz = Math.cos(t);
          const y = dz > 0.3 ? 41 : dz > -0.3 ? 40 : 39;
          let r = 0, x = 0, z = 0;
          while (r < 12) { x = Math.round(dx * r); z = Math.round(dz * r) - 0; if (!occ.has(key(x, y, z)) && !occ.has(key(x, y + 1, z))) break; r += 0.5; }
          if (!ring.length || ring[ring.length - 1].join() !== [x, y, z].join()) ring.push([x, y, z]);
        }
        ring.forEach(([x, y, z], i) => { put(x, y, z, 0.2 + (i % 2) * 0.3); put(x, y + 1, z, 0.1 + ((i + 1) % 2) * 0.3); });
        break;
      }
      case "side-braid": {
        // painted, swept to the left and plaited down over the shoulder
        paint(true);
        // from behind the left ear, down the neck, over the collarbone and down the chest
        const path = [];
        let z = 0;
        for (let y = 36; y >= 11; y--) {
          const x = y > 30 ? 5 : y > 25 ? 6 : 6;
          z = frontOf(x, y, z);
          if (y <= 26) z = Math.max(z, frontOf(x, y + 2, z)); // over the shoulder, then straight down
          path.push([x, y, z]);
        }
        const pts = along(path, plaitShape(4, 3), [0, 0, 1]);
        const [lx, ly, lz] = pts[pts.length - 1];
        put(lx, ly - 1, lz + 1, -1);
        for (const [u, w] of SECTIONS[4]) put(lx + u, ly - 2, lz + 1 + w, 0.9);
        for (const [u, w] of SECTIONS[3]) put(lx + u, ly - 3, lz + 1 + w, 0.95);
        break;
      }
      case "twin-tails":
        paint(true);
        for (const sx of [-1, 1]) {
          for (let dy = 0; dy <= 1; dy++) put(5 * sx, 37 + dy, -3, -1);
          along([[6 * sx, 37, -4], [8 * sx, 35, -5], [8 * sx, 28, -6], [8 * sx, 18, -6]], (f) => (f < 0.1 ? 3 : f < 0.55 ? 4 : f < 0.85 ? 3 : 2), [sx, 0, 0]);
        }
        break;
      case "mohawk":
        cap(1, false, (x) => Math.abs(x) <= 1);
        for (const k of [...out.keys()]) {
          const [x, y, z] = unkey(k);
          if (y >= 38) { put(x, y + 1, z, 0.5); if (y >= 41) put(x, y + 2, z, 0.9); }
        }
        // the rest shaved: a faint shadow on the scalp
        break;
    }
    return out;
  }
  // (round 4) The fringe: what hangs over the forehead, chosen apart from
  // the style. Laid one cell in front of whatever is already there (skin,
  // painted or grown hair) in each column, from the top of the forehead
  // down to the row `bottom(x)` gives (null: nothing in that column).
  function fringe(kind, occ) {
    const out = new Map();
    if (kind === "none") return out;
    const front = new Map();
    for (const k of occ) {
      const [x, y, z] = unkey(k);
      if (y < 30 || y > 44 || Math.abs(x) > 6 || z < -1) continue;
      const c = x + "," + y;
      front.set(c, Math.max(front.has(c) ? front.get(c) : -99, z));
    }
    const lay = (x, y, t) => {
      if (!front.has(x + "," + y)) return;
      const k = key(x, y, front.get(x + "," + y) + 1);
      if (!occ.has(k)) out.set(k, t);
    };
    const column = (x, bottom, top = 41) => { for (let y = top; y >= bottom; y--) lay(x, y, (top - y) / 6); };
    switch (kind) {
      case "blunt": // straight across, just above the eyes
        for (let x = -3; x <= 3; x++) column(x, 38);
        for (const x of [-4, 4]) column(x, 37, 39);
        break;
      case "heavy": { // blunt and two cells deep: a thick, full fringe
        for (let x = -3; x <= 3; x++) column(x, 38);
        for (const x of [-4, 4]) column(x, 36, 40);
        const first = [...out.keys()];
        for (const k of first) { const [x, y, z] = unkey(k); if (y >= 39 && !occ.has(key(x, y, z + 1))) out.set(key(x, y, z + 1), 0.3); }
        break;
      }
      case "wispy": // thinned and ragged: long strands between short ones
        for (let x = -3; x <= 3; x++) column(x, x === 0 ? 39 : Math.abs(x) % 2 ? 40 : 38);
        for (const x of [-4, 4]) column(x, 35, 38);
        break;
      case "curtain": // parted in the middle, swept out to the temples and down beside the face
        for (const x of [-3, -2, -1, 1, 2, 3]) column(x, 41 - Math.abs(x));
        for (const x of [-4, 4]) column(x, 31, 39);
        for (const x of [-3, 3]) column(x, 33, 36); // falling past the cheekbones
        break;
      case "side-swept": // swept across from a side parting, low over one eye's corner
        for (let x = -4; x <= 3; x++) column(x, [34, 36, 37, 38, 39, 40, 40, 41][x + 4]);
        column(4, 33, 38); // and a lock falling at the other temple
        break;
      case "tendrils": // the forehead clear, a loose strand at each temple, down past the jaw
        for (const x of [-4, 4]) column(x, 29, 39);
        for (const x of [-3, 3]) column(x, 33, 36);
        for (const x of [-2, 2]) column(x, 39, 40);
        break;
    }
    return out;
  }
  function beard(style, occ, body) {
    const out = new Map();
    const skin = [];
    for (const v of body.values()) if ((v.part === 0 || v.part === 1) && v.tissue === 0) skin.push(v);
    const put = (x, y, z, t) => { const k = key(x, y, z); if (!occ.has(k) && !out.has(k)) out.set(k, t); };
    const at = (pred) => skin.filter(pred).map((v) => key(v.x, v.y, v.z));
    if (style === "stubble") return { paint: new Set(at((v) => v.y <= 34 && v.y >= 30 && v.z >= 1)), grow: out };
    if (style === "moustache" || style === "full" || style === "forked") {
      // a row over the lip: the face's front cells at y 34, either side of the nose
      for (const k of at((v) => v.y === 34 && v.z >= 3 && Math.abs(v.x) <= 2)) { const [x, y, z] = unkey(k); put(x, y, z + 1, 0); }
    }
    if (style === "full" || style === "forked") {
      for (const k of outside(occ, at((v) => v.y <= 34 && v.z >= 0 && v.y >= 29), 1, (x, y, z) => y <= 34 && z >= 0)) out.set(k, 0.3);
      // the chin's beard hangs a little
      const drop = style === "forked" ? 4 : 2;
      for (const k of [...out.keys()]) {
        const [x, y, z] = unkey(k);
        if (z >= 3 && y <= 31) for (let d = 1; d <= drop; d++) {
          if (style === "forked" && x === 0 && d > 1) continue; // the fork's split
          if (style === "forked" && Math.abs(x) > 2) continue;
          put(x, y - d, z, 0.3 + d * 0.15);
        }
      }
    }
    return { paint: new Set(), grow: out };
  }


  // ---------------------------------------------------------------------
  // A look laid on a body: its world cells, as the sandbox's compose
  const HEAD = 0, NECK = 1, TORSO = 2;
  function template(look, bodyCells, armourCells) {
    const body = new Map();
    for (const c of bodyCells) body.set(key(c.x, c.y, c.z), { part: c.part, tissue: c.tissue | 0, x: c.x, y: c.y, z: c.z });
    const occ = new Set(body.keys());
    for (const c of armourCells || []) occ.add(key(c.x, c.y, c.z));
    const hairRgb = rgbOf(HAIRS, look.hairColour);
    const grown = new Map(), paint = new Map();
    const style = STYLES.includes(look.hair) ? look.hair : "none";
    const h = hair(style, occ, body);
    for (const [k, f] of h.paint) {
      const [x, y, z] = unkey(k);
      if (body.get(k) && body.get(k).tissue === 0) paint.set(k, vary(mix(hairRgb, [0, 0, 0], (1 - f) * 0.9), x, y, z, 0.05, 6));
    }
    for (const [k, t] of h) {
      const [x, y, z] = unkey(k);
      grown.set(k, t < 0 ? TIE : vary(mix(hairRgb, mix(hairRgb, [255, 255, 255], 0.25), Math.max(0, t) * 0.5), x, y, z, 0.09, 1));
    }
    const beardKeys = new Set();
    const bd = beard(BEARDS.includes(look.beard) ? look.beard : "none", new Set([...occ, ...grown.keys()]), body);
    for (const k of bd.paint) { const [x, y, z] = unkey(k); if (body.get(k) && body.get(k).tissue === 0) paint.set(k, { stubble: 0.45 + hash(x, y, z, 7) * 0.2, rgb: hairRgb }); }
    for (const [k] of bd.grow) { const [x, y, z] = unkey(k); grown.set(k, vary(hairRgb, x, y, z, 0.09, 2)); beardKeys.add(k); }
    if (style === "mohawk") {
      // the shaved sides: a shadow of stubble on the scalp
      for (const v of body.values()) if (v.part === HEAD && v.tissue === 0 && v.y >= hairline(v.x, v.z, false) && Math.abs(v.x) > 1) paint.set(key(v.x, v.y, v.z), { stubble: 0.35, rgb: hairRgb });
    }
    // the fringe over all of it (in place of a style's own fringe)
    if (look.fringe && look.fringe !== "none") {
      for (const k of [...grown.keys()]) {
        const [x, y, z] = unkey(k);
        if (z >= 4 && y <= 40 && y >= 36 && Math.abs(x) <= 3) grown.delete(k);
      }
      for (const [k, t] of fringe(look.fringe, new Set([...occ, ...grown.keys()]))) {
        const [x, y, z] = unkey(k);
        grown.set(k, vary(mix(hairRgb, mix(hairRgb, [255, 255, 255], 0.2), t * 0.5), x, y, z, 0.09, 8));
      }
    }
    // each grown cell's part: the head's down to the jaw (and the whole
    // beard: it moves with the jaw); below, the nearest neck or trunk cell's
    const hairOut = new Map();
    for (const [k, rgb] of grown) {
      if (occ.has(k)) continue;
      const [x, y, z] = unkey(k);
      let part = HEAD;
      if (y < 30 && !beardKeys.has(k)) {
        let best = Infinity;
        part = TORSO;
        for (let r = 1; r <= 4 && best === Infinity; r++) {
          for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
            if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== r) continue;
            const v = body.get(key(x + a, y + b, z + c));
            if (!v || (v.part !== NECK && v.part !== TORSO && v.part !== HEAD)) continue;
            const d = a * a + b * b + c * c;
            if (d < best) { best = d; part = v.part === HEAD ? NECK : v.part; }
          }
        }
      }
      // (by the head: within two cells of a head cell)
      let root = false;
      for (let a = -2; a <= 2 && !root; a++) for (let b = -2; b <= 2 && !root; b++) for (let c = -2; c <= 2 && !root; c++) {
        const v = body.get(key(x + a, y + b, z + c));
        if (v && v.part === HEAD) root = true;
      }
      hairOut.set(k, { part, rgb, root });
    }
    return { hair: hairOut, paint };
  }
  // The template on a body as it is now (see the top).
  const N26 = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (a || b || c) N26.push([a, b, c]);
  const N124 = [];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) if (a || b || c) N124.push([a, b, c]);
  function fit(tpl, set, origins, helmet, skin) {
    skin = skin || [222, 184, 150];
    const V = window.Voxels;
    // one pass over the body: the parts it has, its head's cells, and
    // the paint on its head and neck skin
    const parts = new Set(), anchors = new Set(), paint = new Map();
    const o0 = origins[HEAD], o1 = origins[NECK];
    for (const v of set.voxels.values()) {
      parts.add(v.part);
      if (v.part !== HEAD && v.part !== NECK) continue;
      const o = v.part === HEAD ? o0 : o1;
      const k = key(o[0] + v.x, o[1] + v.y, o[2] + v.z);
      if (v.part === HEAD) anchors.add(k);
      const p = v.tissue === 0 ? tpl.paint.get(k) : undefined;
      // (stubble: the skin, as the palette has it, mixed toward the hair)
      if (p) paint.set(V.key(v.part, v.x, v.y, v.z), Array.isArray(p) ? p : mix(skin, p.rgb, p.stubble));
    }
    if (!parts.has(HEAD)) helmet = null; // (a helmet holds no hair on a head that is gone)
    const near = new Set(); // within a cell of the helmet
    const helm = new Set();
    for (const [x, y, z] of helmet || []) {
      helm.add(key(x, y, z));
      for (const [a, b, c] of N26) near.add(key(x + a, y + b, z + c));
    }
    const ok = (k, h) => !near.has(k) && parts.has(h.part);
    // a cell the template has by the head (within two cells of it) stays
    // only while the head is still there by it; the rest (a tail, the
    // length of loose hair) only while joined to a cell that stays
    const anchored = (k) => {
      const [x, y, z] = unkey(k);
      for (const [a, b, c] of N124) { const n = key(x + a, y + b, z + c); if (anchors.has(n) || helm.has(n)) return true; }
      return false;
    };
    const kept = new Set(), queue = [];
    const byHelmet = (k) => {
      if (!helm.size) return false;
      const [x, y, z] = unkey(k);
      for (const [a, b, c] of N124) if (helm.has(key(x + a, y + b, z + c))) return true;
      return false;
    };
    // (and under a helmet, what hangs from its rim: a tail or a plait out from under it)
    for (const [k, h] of tpl.hair) if (ok(k, h) && (h.root ? anchored(k) : byHelmet(k))) { kept.add(k); queue.push(k); }
    while (queue.length) {
      const [x, y, z] = unkey(queue.pop());
      for (const [a, b, c] of N26) {
        const n = key(x + a, y + b, z + c);
        if (kept.has(n)) continue;
        const h = tpl.hair.get(n);
        if (h && !h.root && ok(n, h)) { kept.add(n); queue.push(n); }
      }
    }
    let hairSet = null;
    if (kept.size) {
      hairSet = V.create();
      for (const k of kept) {
        const [x, y, z] = unkey(k), h = tpl.hair.get(k), o = origins[h.part];
        V.put(hairSet, h.part, x - o[0], y - o[1], z - o[2], 0, 0, h.rgb);
      }
    }
    return { hair: hairSet, paint, sig: `${kept.size}:${[...kept].reduce((s, k) => (s * 31 + k) | 0, 7)}` };
  }

  // The origins with the hips' at 0 (the cells the generators are laid
  // in, as the server's armour::origins); the browser's own (Voxels.origins)
  // lift the root to its place over the ground. Kept for the last given.
  let rebasedFrom = null, rebasedTo = null;
  function rebase(origins) {
    if (origins === rebasedFrom) return rebasedTo;
    const h = origins[3] || [0, 0, 0];
    rebasedFrom = origins;
    rebasedTo = origins.map((o) => (o ? [o[0] - h[0], o[1] - h[1], o[2] - h[2]] : o));
    return rebasedTo;
  }

  return { decode, encode, roll, seedOf, palette, template, fit, rebase, CHOICES, SKINS, EYES, HAIRS };
})();
