// Cosmetics exploration (experimental branch; not wired into the game).
//
// A standalone viewer: the game's own default body (male and female forms)
// and its four armour suits, exported by game/examples/cosmetics_dump.rs into
// body.js, in rest-pose world cells of the game's voxel (20 mm). Every
// cosmetic here is made of cells of that same grid: hair and beards grown
// out from the head's skin, eyes and skin repainted in place, and cloth
// draped over whatever the body wears.
//
// Coordinates: x the body's left, y up, z its front (the game's anatomy
// frame). Cells are integers; a cell is one 20 mm voxel.
//
//   window.Cos.set({ ... })   change the look (keys: see DEFAULT)
//   window.Cos.view(yaw, pitch, zoom)  turn the camera (degrees)
//   window.Cos.state          the current look
(() => {
  "use strict";
  const B = window.BODY;
  const OG = B.origins;
  const key = (x, y, z) => ((x + 128) << 16) | ((y + 128) << 8) | (z + 128);
  const unkey = (k) => [(k >> 16) - 128, ((k >> 8) & 255) - 128, (k & 255) - 128];
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  // ---------------------------------------------------------------------
  // Palettes
  const SKINS = {
    // the game's own skin (Voxels.COLORS[0]) first
    game: [222, 184, 150],
    porcelain: [240, 212, 192],
    rose: [232, 186, 166],
    olive: [196, 156, 112],
    tan: [176, 128, 90],
    umber: [128, 84, 56],
    ebony: [86, 56, 40],
    ashen: [196, 190, 182],
  };
  const EYES = {
    game: null, // the game's: the skin, shaded darker
    brown: [92, 58, 34],
    hazel: [132, 104, 50],
    green: [70, 120, 70],
    blue: [64, 112, 176],
    grey: [128, 138, 150],
    amber: [196, 140, 40],
    pale: [176, 208, 224],
  };
  const HAIRS = {
    black: [34, 28, 26],
    brown: [86, 58, 38],
    chestnut: [126, 70, 40],
    auburn: [150, 60, 30],
    blond: [212, 176, 104],
    ash: [168, 160, 146],
    white: [226, 222, 214],
  };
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

  const DEFAULT = {
    form: "male",
    skin: "game",
    eyes: "game",
    eyeStyle: "plain", // iris (both cells) | pupil (inner cell dark) | small (inner cell the iris, outer in shadow)
    brows: false,
    hair: "none",
    hairColour: "brown",
    beard: "none",
    armour: "none",
    helmet: true,
    garment: "none",
    dye: "madder",
    trim: "weld",
    device: "plain",
    hood: false,
    outfit: "none",
    kit: "none", // none | light | full (round 9): things carried over the outfit
    view: "colour", // colour | material (round 8)
    hide: [], // items left off (round 8)
    only: null, // one item alone (round 8)
    bare: false, // without the body (round 8)
    fringe: "none", // none (the style's own) | blunt | wispy | curtain | side-swept | tendrils
  };

  // ---------------------------------------------------------------------
  // The body as world cells
  function bodyCells(form) {
    const b = B.bodies[form];
    const cells = new Map(); // key → { part, tissue, rgb }
    for (const [p, x, y, z, t] of b.voxels) {
      const o = OG[p];
      cells.set(key(o[0] + x, o[1] + y, o[2] + z), { part: p, tissue: t, x: o[0] + x, y: o[1] + y, z: o[2] + z });
    }
    return cells;
  }
  const TISSUE = [
    [222, 184, 150], [240, 220, 130], [170, 50, 50], [240, 238, 225], [250, 230, 60],
    [200, 170, 215], [120, 10, 20], [220, 130, 140], [150, 100, 70], [140, 145, 155],
    [142, 112, 90], [142, 112, 90], [170, 50, 50], [150, 100, 70], [150, 100, 70], [150, 100, 70], [150, 100, 70],
  ];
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
  // Armour: cloth and mail colour the skin cells they lie on; plate lies
  // outside. `helmet` false leaves the helmet and gorget off.
  function armour(suit, form, helmet) {
    const out = new Map(); // key → { rgb, piece }
    if (suit === "none") return out;
    for (const [piece, p, x, y, z, r, g, b] of B.bodies[form].suits[suit]) {
      if (!helmet && (piece === 0 || piece === 1)) continue;
      const o = OG[p];
      out.set(key(o[0] + x, o[1] + y, o[2] + z), { rgb: [r, g, b], piece, part: p });
    }
    return out;
  }

  // ---------------------------------------------------------------------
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
  const TRUNK = new Set([1, 2, 3, 12, 14]); // neck, torso, hips, legs
  const TRUNK_PIECES = new Set([1, 2, 3, 10, 11, 12, 13]); // gorget, cuirass, fauld, thighs, shins
  function garment(kind, look, occ, body, worn) {
    const out = new Map(); // key → rgb
    if (kind === "none" && !look.hood) return out;
    const dye = DYES[look.dye], trim = DYES[look.trim];
    // what the cloth hangs on, by height: the trunk (or, for a cloak, everything)
    const byY = new Map();
    const add = (x, y, z) => { if (!byY.has(y)) byY.set(y, new Set()); byY.get(y).add(x + "," + z); };
    const everything = kind === "cloak";
    for (const v of body.values()) if (everything || TRUNK.has(v.part)) add(v.x, v.y, v.z);
    for (const [k, a] of worn) if (everything || TRUNK_PIECES.has(a.piece)) { const [x, y, z] = unkey(k); add(x, y, z); }
    const occOf = (y) => byY.get(y) || [];
    const shade = (x, y, z) => vary(dye, x, y, z, 0.05, 9);
    const put = (x, y, z, rgb) => { const k = key(x, y, z); if (!occ.has(k)) out.set(k, rgb); };
    // the top of the shoulders: the highest trunk cell (torso or armour) beside the neck
    let shoulder = -99;
    for (const v of body.values()) if (v.part === 2) shoulder = Math.max(shoulder, v.y);
    for (const [k, a] of worn) if (a.piece === 2) shoulder = Math.max(shoulder, unkey(k)[1]);
    const neckOK = (x, z) => !(Math.abs(x) <= 3 && z >= -3 && z <= 3);

    if (kind === "tabard" || kind === "surcoat") {
      const hem = kind === "tabard" ? -20 : -32;
      const belt = 2;
      // above the belt it hangs from the shoulders; below, from the belt
      const panels = kind === "tabard";
      const foot = (x, y, z) => !panels || Math.abs(x) <= 7;
      const upper = drape(occOf, shoulder, belt + 1, foot);
      const lower = drape((y) => occOf(y), belt, hem, foot);
      for (const [y, ring] of upper.concat(lower)) for (const c of ring) {
        const [x, z] = c.split(",").map(Number);
        if (kind === "surcoat" && y < -8 && x === 0 && z > 0) continue; // the riding slit, front
        if (kind === "surcoat" && y < -8 && x === 0 && z < 0) continue; // and back
        let rgb = shade(x, y, z);
        if (look.device === "cross" && (Math.abs(x) <= 1 || (y >= 12 && y <= 14)) && y > hem + 1) rgb = trim;
        if (look.device === "halved" && x > 0) rgb = vary(trim, x, y, z, 0.05, 9);
        if (look.device === "chevron" && Math.abs(y - (8 + Math.abs(x) * 1.1)) <= 1.2) rgb = trim;
        if (y === hem) rgb = trim; // a hem in the trim colour
        put(x, y, z, rgb);
      }
      // the yoke over the shoulders (the cloth's top, around the neck)
      const top = upper[0];
      if (top) for (const c of top[2]) {
        const [x, z] = c.split(",").map(Number);
        if (!neckOK(x, z) || !foot(x, shoulder, z)) continue;
        put(x, shoulder + 1, z, shade(x, shoulder + 1, z));
      }
      for (const c of top ? top[1] : []) { const [x, z] = c.split(",").map(Number); put(x, shoulder + 1, z, shade(x, shoulder + 1, z)); }
      // the belt: leather round the cloth at the waist, a brass buckle in front
      const ring = lower[0] ? lower[0][1] : new Set();
      for (const c of ring) {
        const [x, z] = c.split(",").map(Number);
        out.set(key(x, belt, z), x === 0 && z > 0 ? BRASS : vary(LEATHER, x, belt, z, 0.06));
      }
    }
    if (kind === "cloak") {
      // over the shoulders and down the back, open in front
      const rings = drape(occOf, shoulder, -38, (x, y, z) => z <= 1 || (y >= shoulder - 2 && z <= 3));
      for (const [y, ring] of rings) for (const c of ring) {
        const [x, z] = c.split(",").map(Number);
        put(x, y, z, y === -38 ? trim : shade(x, y, z));
      }
      const top = rings[0];
      if (top) for (const c of [...top[2], ...top[1]]) {
        const [x, z] = c.split(",").map(Number);
        if (!neckOK(x, z) || z > 3) continue;
        put(x, shoulder + 1, z, shade(x, shoulder + 1, z));
      }
      // a collar round the neck and the clasp at the throat
      for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
        if (Math.max(Math.abs(x), Math.abs(z)) === 4) put(x, shoulder + 2, z, trim);
      }
      put(0, shoulder + 1, 5, BRASS); put(0, shoulder, 5, BRASS);
    }
    if (kind === "sash") {
      // a band from the left shoulder to the right hip, front and back, on
      // whatever the trunk wears
      const surface = outside(occ, [...body.keys()].filter((k) => TRUNK.has(body.get(k).part)).concat([...worn.keys()]), 1, (x, y) => y <= shoulder + 1 && y >= -4);
      for (const k of surface) {
        const [x, y, z] = unkey(k);
        if (Math.abs(x - (y - 10) * 0.75) <= 1.3) out.set(k, vary(dye, x, y, z, 0.05, 9));
      }
    }
    if (look.hood) {
      // a hood: a shell round the head, two cells off the scalp, open at the face
      const head = [];
      for (const v of body.values()) if (v.part === 0) head.push(key(v.x, v.y, v.z));
      for (const [k] of worn) { const [x, y] = unkey(k); if (y >= 30) head.push(k); }
      const face = (x, y, z) => z >= 2 && y >= 31 && y <= 40 && Math.abs(x) <= 3;
      const shell = outside(new Set([...occ, ...head]), head, 2, (x, y, z) => !face(x, y, z) && y >= 29);
      for (const k of shell) { const [x, y, z] = unkey(k); if (!occ.has(k)) out.set(k, shade(x, y, z)); }
      // the face's rim in the trim colour
      for (const k of shell) { const [x, y, z] = unkey(k); if (z >= 3 && (Math.abs(x) === 4 || y === 41)) out.set(k, trim); }
      // a liripipe: the hood's tail hanging down the back
      for (let y = 38; y >= 26; y--) put(0, y, -7 - (y < 32 ? 1 : 0), shade(0, y, -7));
    }
    return out;
  }

  // ---------------------------------------------------------------------
  // (round 5) Outfits: whole looks made of the game's own pieces and of
  // cells laid on or around the body. Each gives { pieces (the game's
  // armour to wear: suit → piece indices), paint (body cell → rgb, flush
  // on the skin), cells (key → rgb, outside it), head (it covers the head) }.
  const FUR = [124, 98, 72], DARK_LEATHER = [58, 38, 24], BRONZE = [178, 122, 62], STEEL = [188, 194, 202], GOLD = [214, 170, 60];
  // (round 8) materials: the game's own item materials (game/src/arms.rs
  // ITEM_MATERIALS: steel, iron, wood, leather, padding, mail, cloth) and
  // ones these outfits propose, each with a density (kg/m³), the weight of
  // one worn voxel (mg) and a colour for the material view. A worn voxel is a
  // sheet over a 20 mm face, not a solid cube: the game weighs its own at
  // tuning armour.plate_g 4600, armour.mail_g 5000, armour.cloth_g 1250, and
  // the rest here are density × 400 mm² × sheet_mm
  const MATERIALS = {
    steel: { density: 7850, mg: 4600, sheet_mm: 1.5, rgb: [150, 170, 200], game: true },
    iron: { density: 7700, mg: 4600, sheet_mm: 1.5, rgb: [110, 116, 130], game: true },
    leather: { density: 900, mg: 1080, sheet_mm: 3, rgb: [150, 90, 50], game: true },
    padding: { density: 250, mg: 1500, sheet_mm: 15, rgb: [230, 220, 150], game: true },
    mail: { density: 7800, mg: 5000, rgb: [90, 110, 160], game: true },
    cloth: { density: 300, mg: 1250, rgb: [220, 200, 170], game: true },
    bronze: { density: 8800, mg: 5280, sheet_mm: 1.5, rgb: [220, 140, 50] },
    scale: { density: 4200, mg: 5040, sheet_mm: 3, rgb: [200, 110, 40] },
    fur: { density: 350, mg: 2100, sheet_mm: 15, rgb: [120, 80, 50] },
    straw: { density: 120, mg: 240, sheet_mm: 5, rgb: [230, 210, 110] },
    aramid: { density: 1440, mg: 4610, sheet_mm: 8, rgb: [190, 170, 60] },
    polymer: { density: 1200, mg: 1440, sheet_mm: 3, rgb: [70, 170, 120] },
    ceramic: { density: 2600, mg: 6240, sheet_mm: 6, rgb: [230, 240, 250] },
    glass: { density: 2500, mg: 5000, sheet_mm: 5, rgb: [90, 220, 240] },
  };
  const MAT_BY_RGB = new Map([[BRASS, "bronze"], [GOLD, "bronze"], [BRONZE, "bronze"], [STEEL, "steel"], [LEATHER, "leather"], [DARK_LEATHER, "leather"], [FUR, "fur"]].map(([c, m]) => [c.join(), m]));
  const OUTFITS = ["none", "jerkin", "cuir-bouilli", "lamellar", "brigandine", "hauberk", "byrnie", "blackened-plate", "munition-plate", "russeted-plate", "bronze-plate", "russet-brass", "black-brass", "bronze-scale", "brass-brigandine", "bronze-lamellar", "bronze-cuirass", "barbarian", "warlord", "sorceress", "bikini-plate", "bikini-mail", "legionary", "hoplite", "gladiator", "cataphract", "peasant", "chiton", "nomad", "druid",
    "powered-scout", "powered-marine", "powered-heavy", "powered-recon", "powered-medic", "powered-engineer", "powered-vanguard", "powered-salvage",
    "visor-rig", "tactical", "tactical-desert", "tactical-urban", "tactical-jungle", "tactical-arctic",
    "insurgent-jacket", "insurgent-hoodie", "insurgent-track", "insurgent-fatigue", "response-swat", "response-gasmask", "response-ranger", "response-cap", "flight-suit", "eva-suit", "angular-scout", "angular-marine", "angular-heavy"];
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
    const LINEN = [222, 214, 190], RED_WOOL = [150, 40, 36], SAND = [206, 182, 140], INDIGO = [44, 52, 96];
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
        begin("tunic", "cloth", "under");
        robe(25, -20, (x, y, z) => (y === -20 ? mix(LINEN, [0, 0, 0], 0.25) : vary(mix(LINEN, [150, 120, 80], 0.3), x, y, z, 0.06, 67)));
        sleeves(7, (x, y, z) => (y <= 8 ? mix(LINEN, [0, 0, 0], 0.15) : vary(mix(LINEN, [150, 120, 80], 0.3), x, y, z, 0.06, 67)));
        begin("rope belt", "cloth", "over");
        outerBelt(3, 3, [170, 140, 90], null);
        for (const k of strap([[2, 2, 12], [2, -6, 12]], 1)) put(k, [170, 140, 90]); // the rope's end
        begin("trousers", "cloth", "skin");
        trousers([110, 90, 66]);
        begin("leg wraps", "cloth");
        layer([12, 14], (x, y) => y >= -41 && y <= -24, (x, y, z) => ((y + Math.round(Math.atan2(z, x) * 2)) % 3 === 0 ? mix(LINEN, [0, 0, 0], 0.3) : LINEN));
        begin("shoes", "leather", "skin");
        paintIf((v) => v.part === 13 || v.part === 15, () => DARK_LEATHER);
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
        robe(25, -45, (x, y, z) => (border(y) ? (((x + z) & 1) ? DYES[look.trim] : mix(DYES[look.trim], [0, 0, 0], 0.4)) : vary(mix(LINEN, [255, 255, 255], 0.2), x, y, z, 0.03, 69)));
        sleeves(19, (x, y, z) => vary(mix(LINEN, [255, 255, 255], 0.2), x, y, z, 0.03, 69));
        begin("brooches", "bronze", "over");
        for (const sx of [-1, 1]) layer([2], (x, y, z) => y === 26 && Math.abs(x) >= 5 && Math.abs(x) <= 6 && Math.sign(x) === sx && z >= -1 && z <= 1, () => GOLD, 2); // the pins
        begin("girdle", "cloth", "over");
        outerBelt(12, 12, DYES[look.trim], null);
        begin("himation", "cloth", "over");
        // the himation: a broad band from the left shoulder across the body to the right hip, front and back
        for (const k of strap([[7, 26, 0], [3, 18, 9], [-4, 6, 8], [-8, -4, 4], [-9, -12, 0], [-8, -4, -5], [-2, 6, -7], [5, 16, -6], [7, 26, 0]], 3)) { const [x, y, z] = unkey(k); setCell(k, vary(DYES[look.dye], x, y, z, 0.05, 70)); }
        begin("sandals", "leather");
        sandals(LEATHER);
        break;
      }
      case "nomad": {
        // a long sand-coloured robe with wide sleeves, an indigo sash with
        // hanging ends, a mantle over the shoulders, a head wrap and veil
        // open only at the eyes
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
        const grey = [104, 112, 92];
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
      case "jerkin":
      case "cuir-bouilli":
      case "lamellar":
      case "brigandine":
      case "hauberk":
      case "byrnie":
      case "blackened-plate":
      case "munition-plate":
      case "russeted-plate":
      case "bronze-plate":
      case "russet-brass":
      case "black-brass":
      case "bronze-scale":
      case "brass-brigandine":
      case "bronze-lamellar":
      case "bronze-cuirass": {
        // (round 11) plain, earthy armours in the game's own manner: its
        // unbleached padding under everything, then soft or hardened
        // leather, other ways of making mail, and other heavy plate (the
        // game's own pieces, refinished)
        const PAD = [204, 194, 168], PAD2 = [184, 174, 148], PAD_SEAM = [120, 108, 86];
        const BUFF = [146, 112, 76], BOILED = [96, 62, 40], BOILED_RIM = [128, 90, 58], LACE = [52, 38, 28];
        const IRON = [120, 120, 118], DULL = [150, 150, 146];
        const MAIL = (x, y, z) => vary((x + y + z) & 1 ? [112, 116, 124] : [138, 142, 150], x, y, z, 0.03, 140);
        const ALL = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13];
        const noHead = ALL.filter((p) => p > 1);
        res.tint = {};
        // refinish the game's plate: its steel to `base` (keeping the light
        // and shade of the original), its brass rims to `rim`
        const refinish = (base, rim, rough = 0.04) => (rgb, x, y, z) => {
          if (rgb[0] - rgb[2] > 60) return vary(rim, x, y, z, 0.05, 141);
          const l = (rgb[0] + rgb[1] + rgb[2]) / 3 / 197;
          return vary(base.map((c) => Math.min(255, Math.round(c * l))), x, y, z, rough, 142);
        };
        // an arming cap: a padded cap close on the head, its seams
        const armingCap = (rgb) => { begin("arming cap", "padding"); head((x, y) => y >= 36, (x, y, z) => (x === 0 || z === 0 ? mix(rgb, [0, 0, 0], 0.25) : vary(rgb, x, y, z, 0.03, 143))); };
        // a round iron cap: a dome, `brim` cells of brim (a kettle hat), a nasal
        const ironCap = (rgb, brim, nasal) => {
          begin("helmet", "iron");
          head((x, y) => y >= 37, (x, y, z) => (y === 37 ? mix(rgb, [0, 0, 0], 0.25) : vary(rgb, x, y, z, 0.05, 144)), 2);
          if (brim) layer([0], (x, y) => y === 37, (x, y, z) => vary(mix(rgb, [0, 0, 0], 0.1), x, y, z, 0.05, 145), 2 + brim);
          if (nasal) for (let y = 33; y <= 37; y++) put(key(0, y, 6), mix(rgb, [0, 0, 0], 0.15));
        };
        // lames laced in rows, each a shade between `a` and `b`
        const lameOf = (a, b, lace = LACE) => (x, y, z) => {
          const row = Math.floor((y + 99) / 3), col = Math.floor((x + z * 0.5 + 99 + (row & 1)) / 2);
          if ((y + 99) % 3 === 0) return lace; // the lacing row
          return vary(mix(a, b, hash(col, row, 0, 156) * 0.6), x, y, z, 0.03, 157);
        };
        // (round 12) bronze and brass: aged, not polished; verdigris in the
        // low places
        const BRONZE_OLD = [140, 98, 58], BRASS_OLD = [178, 142, 74], VERDIGRIS = [92, 122, 98];
        const aged = (rgb, x, y, z, p = 0.04) => (hash(x, y, z, 170) < p ? mix(rgb, VERDIGRIS, 0.45) : vary(rgb, x, y, z, 0.06, 171));
        const bronzeFinish = (base, rim, p) => (rgb, x, y, z) => {
          if (rgb[0] - rgb[2] > 60) return aged(rim, x, y, z, p * 0.5);
          const l = (rgb[0] + rgb[1] + rgb[2]) / 3 / 197;
          return aged(base.map((c) => Math.min(255, Math.round(c * l))), x, y, z, l < 0.6 ? p * 6 : p);
        };
        // a scale coat's scales: rows of two, each row half a scale over,
        // the lower edge of each catching the light
        const scaleOf = (rgb) => (x, y, z) => {
          const row = Math.floor((y + 99) / 2), u = x + (Math.abs(z) > 4 ? z : 0) + (row & 1);
          if ((u & 1) === 0 && (y & 1) === 0) return mix(rgb, [0, 0, 0], 0.22);
          return (y & 1) ? aged(mix(rgb, [255, 255, 255], 0.08), x, y, z, 0.02) : aged(rgb, x, y, z, 0.04);
        };
        // a conical helmet: a cone from the brow band to a point, riveted
        // bands up the front, back and sides (a spangenhelm), a nasal
        const spangen = (rgb, band, bandRim = band) => {
          begin("helmet", "iron");
          res.head = true;
          // the brow band sits above the eyes (y 37), the cone rises from it;
          // behind, the band drops to cover the back of the skull
          const R = (y) => (y <= 39 ? 5.7 : 5.7 * (1 - (y - 39) / 9.5));
          for (let y = 33; y <= 48; y++) for (let x = -7; x <= 7; x++) for (let z = -7; z <= 8; z++) {
            const r = Math.hypot(x, z - 0.5), k = key(x, y, z);
            if (r > R(y) || r < R(y) - 1.7 || occ.has(k)) continue;
            if (y < 38 && z > -2) continue; // open at the face and the ears
            const rib = Math.abs(x) <= 0 || Math.abs(z - 0.5) <= 0.5;
            put(k, y <= 39 ? (((x + z) & 3) === 0 ? mix(bandRim, [255, 255, 255], 0.15) : bandRim) : rib ? (y % 2 ? band : mix(band, [255, 255, 255], 0.2)) : vary(rgb, x, y, z, 0.05, 162));
          }
          for (let y = 33; y <= 38; y++) put(key(0, y, 6), y === 33 ? bandRim : band); // the nasal
        };
        const leatherBoots = (top) => { begin("boots", "leather"); boots(mix(BUFF, [0, 0, 0], 0.4), top); };
        const plainBelt = (y0, rgb, buckle) => { begin("belt", "leather", "over"); outerBelt(y0, y0 + 1, rgb, buckle); };
        switch (kind) {
          case "jerkin": {
            // soft leather: a buff jerkin laced up the front over the padding,
            // short sleeves, an arming cap, high boots
            res.pieces.cloth = noHead;
            begin("buff jerkin", "leather", "over");
            layer([2, 3, 12, 14], (x, y) => y >= -7 && y <= 25, (x, y, z) => {
              if (z > 0 && Math.abs(x) <= 1 && y >= 4 && y <= 24) return Math.abs(x) === 1 && (y & 1) ? LACE : x === 0 ? mix(BUFF, [0, 0, 0], 0.5) : vary(BUFF, x, y, z, 0.05, 146);
              if (y === -7) return mix(BUFF, [0, 0, 0], 0.3);
              return vary(BUFF, x, y, z, 0.06, 146);
            });
            layer([1, 4, 8], (x, y) => y >= 17 && y <= 26, (x, y, z) => (y === 17 ? mix(BUFF, [0, 0, 0], 0.3) : vary(BUFF, x, y, z, 0.06, 147)));
            plainBelt(-1, mix(BUFF, [0, 0, 0], 0.45), DULL);
            armingCap(PAD2);
            leatherBoots(-28);
            break;
          }
          case "cuir-bouilli": {
            // hardened leather: a moulded breastplate and back, a tooled rim,
            // laminated shoulders, vambraces, greaves and knee cops, a cap
            res.pieces.cloth = noHead;
            const rim = (y, y0, y1) => y === y0 || y === y1;
            begin("leather cuirass", "leather");
            layer([2], (x, y) => y >= 8 && y <= 25, (x, y, z) => (rim(y, 8, 25) ? BOILED_RIM : z > 5 && x === 0 && y >= 12 ? mix(BOILED, [255, 255, 255], 0.08) : vary(BOILED, x, y, z, 0.05, 148)), 2);
            begin("leather tassets", "leather");
            layer([3, 12, 14], (x, y, z) => y >= -8 && y <= 7 && (z > -2), (x, y, z) => ((y + 9) % 4 === 0 ? LACE : y === -8 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 149)));
            begin("shoulder lames", "leather");
            layer([4, 8], (x, y) => y >= 16 && y <= 26, (x, y, z) => ((y - 16) % 3 === 0 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 150)), 2);
            begin("vambraces", "leather");
            layer([5, 9], (x, y) => y >= 0 && y <= 8, (x, y, z) => (y === 0 || y === 8 ? BOILED_RIM : y === 4 && z < 0 ? LACE : vary(BOILED, x, y, z, 0.05, 151)));
            begin("greaves", "leather");
            layer([12, 14], (x, y, z) => y >= -40 && y <= -25 && z > -2, (x, y, z) => (y === -25 || y === -40 ? BOILED_RIM : (y === -29 || y === -36) && z < 1 ? LACE : vary(BOILED, x, y, z, 0.05, 152)));
            begin("knee cops", "leather");
            layer([12, 14], (x, y, z) => y >= -24 && y <= -20 && z > 1, (x, y, z) => (y === -22 && z > 3 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 153)), 2);
            begin("leather cap", "leather");
            head((x, y) => y >= 36, (x, y, z) => (y === 36 ? BOILED_RIM : x === 0 && y >= 39 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 154)), 2);
            layer([0], (x, y, z) => y >= 31 && y <= 35 && Math.abs(x) >= 4 && z < 3, (x, y, z) => vary(BOILED, x, y, z, 0.05, 155)); // cheek flaps
            plainBelt(5, LACE, [140, 110, 70]);
            leatherBoots(-41);
            break;
          }
          case "lamellar": {
            // small hardened-leather lames laced in rows: a long coat to the
            // knee, shoulder guards, the game's mail on the arms, an iron cap
            res.pieces.cloth = noHead.filter((p) => p !== 4 && p !== 5 && p !== 6 && p !== 7);
            res.pieces.mail = [4, 5, 6, 7];
            const lame = lameOf([126, 92, 58], [82, 56, 36]);
            begin("lamellar coat", "leather");
            for (const k of on([2, 3], (x, y) => y >= 4 && y <= 25, 2)) { const [x, y, z] = unkey(k); put(k, lame(x, y, z)); }
            robe(3, -22, (x, y, z) => (z > -1 && Math.abs(x) <= 1 ? null : lame(x, y, z)), [3, 12, 14]);
            begin("shoulder guards", "leather");
            layer([4, 8], (x, y) => y >= 15 && y <= 26, (x, y, z) => lame(x, y, z), 2);
            ironCap(IRON, 0, true);
            begin("aventail", "leather");
            layer([0, 1], (x, y, z) => y >= 28 && y <= 34 && z < 0, (x, y, z) => lame(x, y, z));
            plainBelt(4, LACE, DULL);
            leatherBoots(-30);
            break;
          }
          case "brigandine": {
            // small plates riveted inside a cloth coat: a muted wool cover, rows
            // of rivet heads; mail sleeves; a kettle hat; leather gauntlets
            res.pieces.cloth = noHead;
            res.pieces.mail = [4, 5, 6, 7];
            const WOOL = [104, 70, 54];
            begin("brigandine", "steel", "armour", (x, y, z, rgb) => (rgb === WOOL || rgb[0] < 120 ? "cloth" : null));
            layer([2, 3], (x, y) => y >= -3 && y <= 25, (x, y, z) => ((x & 1) === 0 && (y % 3) === 0 && Math.abs(x) <= 7 ? vary(DULL, x, y, z, 0.04, 158) : y === -3 || y === 25 ? mix(WOOL, [0, 0, 0], 0.3) : vary(WOOL, x, y, z, 0.04, 159)), 2);
            begin("leather gauntlets", "leather");
            layer([6, 10, 7, 11], (x, y) => y >= -9, (x, y, z) => vary(mix(BUFF, [0, 0, 0], 0.35), x, y, z, 0.05, 160));
            ironCap(IRON, 2, false);
            leatherBoots(-30);
            break;
          }
          case "hauberk": {
            // long mail: the game's mail shirt, its skirt let down to the knee
            // and split for riding, a mail coif round the head, a belt
            res.pieces.mail = noHead;
            begin("mail hauberk", "mail");
            robe(1, -22, (x, y, z) => (z > 0 && Math.abs(x) <= 0 && y < -8 ? null : y === -22 ? [96, 72, 50] : MAIL(x, y, z)), [3, 12, 14]);
            begin("mail coif", "mail");
            res.head = true;
            layer([0, 1], (x, y, z) => y >= 27 && !(z >= 2 && y >= 31 && y <= 38 && Math.abs(x) <= 3), (x, y, z) => (z >= 2 && (y === 30 || y === 39) && Math.abs(x) <= 4 ? [96, 72, 50] : MAIL(x, y, z)));
            plainBelt(3, LACE, DULL);
            leatherBoots(-34);
            break;
          }
          case "byrnie": {
            // a short-sleeved mail shirt over the long padded coat, which shows
            // below it and at the arms; a conical iron helmet with a nasal
            res.pieces.cloth = noHead;
            begin("mail byrnie", "mail");
            for (const k of on([2, 3, 12, 14], (x, y) => y >= -9 && y <= 25)) { const [x, y, z] = unkey(k); put(k, y === -9 ? [96, 72, 50] : MAIL(x, y, z)); }
            layer([1, 4, 8], (x, y) => y >= 15 && y <= 26, (x, y, z) => (y === 15 ? [96, 72, 50] : MAIL(x, y, z)));
            begin("padded coat skirt", "padding", "under");
            robe(-9, -20, (x, y, z) => (y === -20 ? PAD_SEAM : (y & 1) ? PAD2 : PAD), [3, 12, 14]);
            spangen(IRON, mix(IRON, [60, 40, 26], 0.4));
            plainBelt(0, LACE, DULL);
            leatherBoots(-32);
            break;
          }
          case "bronze-plate": {
            // the game's heavy plate cast in aged bronze, verdigris in the folds
            res.head = true;
            res.pieces["heavy-plate"] = [...Array(16).keys()];
            res.tint["heavy-plate"] = bronzeFinish(BRONZE_OLD, [112, 80, 46], 0.015);
            break;
          }
          case "russet-brass": {
            // the russeted harness over mail, its rims and rivets in brass
            res.head = true;
            res.pieces.mail = noHead;
            res.pieces["light-plate"] = [0, 1, 2, 4, 5, 6, 7, 12, 13];
            res.tint["light-plate"] = (rgb, x, y, z) => (rgb[0] - rgb[2] > 60 || rgb[0] > 215 ? aged(BRASS_OLD, x, y, z, 0.04) : refinish([112, 78, 58], BRASS_OLD, 0.05)(rgb, x, y, z));
            leatherBoots(-41);
            break;
          }
          case "black-brass": {
            // heavy plate left black, edged and ridged in brass
            res.head = true;
            res.pieces["heavy-plate"] = [...Array(16).keys()];
            res.tint["heavy-plate"] = (rgb, x, y, z) => (rgb[0] - rgb[2] > 60 || rgb[0] > 215 ? aged(BRASS_OLD, x, y, z, 0.04) : refinish([82, 80, 78], BRASS_OLD, 0.06)(rgb, x, y, z));
            break;
          }
          case "bronze-scale": {
            // a coat of bronze scales to the knee, split front and back, short
            // sleeves; the padding beneath; a bronze conical helmet
            res.pieces.cloth = noHead;
            const sc = scaleOf(BRONZE_OLD);
            begin("scale coat", "bronze");
            for (const k of on([2, 3], (x, y) => y >= 2 && y <= 25, 2)) { const [x, y, z] = unkey(k); put(k, y === 25 ? [96, 72, 50] : sc(x, y, z)); }
            robe(2, -17, (x, y, z) => (Math.abs(x) <= 0 && y < -6 ? null : y === -17 ? [96, 72, 50] : sc(x, y, z)), [3, 12, 14]);
            layer([1, 4, 8], (x, y) => y >= 16 && y <= 26, (x, y, z) => (y === 16 ? [96, 72, 50] : sc(x, y, z)));
            begin("vambraces", "leather");
            layer([5, 9], (x, y) => y >= 0 && y <= 7, (x, y, z) => (y === 0 || y === 7 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 172)));
            spangen(BRONZE_OLD, [116, 82, 48], [96, 72, 50]);
            plainBelt(3, LACE, BRASS_OLD);
            leatherBoots(-30);
            break;
          }
          case "brass-brigandine": {
            // the brigandine in dark leather, its rivets brass; a kettle hat
            // with a brass rim
            res.pieces.cloth = noHead;
            res.pieces.mail = [4, 5, 6, 7];
            const COVER = [74, 50, 36];
            begin("brigandine", "steel", "armour", (x, y, z, rgb) => (rgb[0] < 120 ? "leather" : "bronze"));
            layer([2, 3], (x, y) => y >= -3 && y <= 25, (x, y, z) => ((x & 1) === 0 && (y % 3) === 0 && Math.abs(x) <= 7 ? aged(BRASS_OLD, x, y, z, 0.05) : y === -3 || y === 25 ? mix(COVER, [0, 0, 0], 0.3) : vary(COVER, x, y, z, 0.05, 173)), 2);
            begin("leather gauntlets", "leather");
            layer([6, 10, 7, 11], (x, y) => y >= -9, (x, y, z) => vary(mix(BUFF, [0, 0, 0], 0.35), x, y, z, 0.05, 174));
            ironCap(IRON, 2, false);
            layer([0], (x, y) => y === 37, (x, y, z) => aged(BRASS_OLD, x, y, z, 0.05), 4); // the brim's brass edge
            leatherBoots(-30);
            break;
          }
          case "bronze-lamellar": {
            // lamellar of bronze lames laced with leather, to the knee; a
            // bronze conical helmet and a leather aventail
            res.pieces.cloth = noHead.filter((p) => p !== 4 && p !== 5 && p !== 6 && p !== 7);
            res.pieces.mail = [4, 5, 6, 7];
            const lame = lameOf(BRONZE_OLD, [104, 70, 40]);
            begin("lamellar coat", "bronze", "armour", (x, y, z, rgb) => (rgb === LACE ? "leather" : null));
            for (const k of on([2, 3], (x, y) => y >= 4 && y <= 25, 2)) { const [x, y, z] = unkey(k); put(k, lame(x, y, z)); }
            robe(3, -22, (x, y, z) => (z > -1 && Math.abs(x) <= 1 ? null : lame(x, y, z)), [3, 12, 14]);
            begin("shoulder guards", "bronze");
            layer([4, 8], (x, y) => y >= 15 && y <= 26, (x, y, z) => lame(x, y, z), 2);
            spangen(BRONZE_OLD, [116, 82, 48], [96, 72, 50]);
            begin("aventail", "leather");
            layer([0, 1], (x, y, z) => y >= 28 && y <= 34 && z < 0, (x, y, z) => lameOf([110, 80, 52], [76, 52, 34])(x, y, z));
            plainBelt(4, LACE, BRASS_OLD);
            leatherBoots(-30);
            break;
          }
          case "bronze-cuirass": {
            // a plain bronze cuirass over the padding, leather strips at the
            // waist and shoulders, bronze greaves, an open bronze helmet with
            // cheek pieces
            res.pieces.cloth = noHead;
            begin("bronze cuirass", "bronze");
            layer([2], (x, y) => y >= 6 && y <= 26, (x, y, z) => (y === 6 || y === 26 ? aged(mix(BRONZE_OLD, [255, 255, 255], 0.15), x, y, z, 0.04) : z > 4 && (y === 17 || (y === 11 && Math.abs(x) <= 3)) ? mix(BRONZE_OLD, [0, 0, 0], 0.25) : aged(BRONZE_OLD, x, y, z, 0.03)), 2);
            begin("leather strips", "leather");
            flaps(5, -14, -12, 7, BOILED, BOILED_RIM);
            layer([4, 8], (x, y) => y >= 15 && y <= 22, (x, y, z) => ((x + z) % 3 === 0 ? null : y === 15 ? BOILED_RIM : vary(BOILED, x, y, z, 0.05, 175)));
            begin("greaves", "bronze");
            layer([12, 14], (x, y, z) => y >= -41 && y <= -21 && z > -2, (x, y, z) => (y === -21 || y === -41 ? mix(BRONZE_OLD, [255, 255, 255], 0.15) : aged(BRONZE_OLD, x, y, z, 0.03)));
            begin("helmet", "bronze");
            head((x, y) => y >= 36, (x, y, z) => (y === 36 ? mix(BRONZE_OLD, [255, 255, 255], 0.15) : x === 0 && y >= 40 ? mix(BRONZE_OLD, [0, 0, 0], 0.2) : aged(BRONZE_OLD, x, y, z, 0.03)), 2);
            layer([0], (x, y, z) => y >= 31 && y <= 35 && Math.abs(x) >= 3 && z < 4 && z > -3, (x, y, z) => aged(BRONZE_OLD, x, y, z, 0.03), 2); // cheek pieces
            layer([0], (x, y, z) => y >= 31 && y <= 36 && z <= -3, (x, y, z) => aged(BRONZE_OLD, x, y, z, 0.03), 2); // the neck guard
            leatherBoots(-42);
            break;
          }
          case "blackened-plate": {
            // the game's heavy plate, left black from the forge: dark iron, its
            // rims iron too, the gambeson's hem at the joints
            res.pieces["heavy-plate"] = [...Array(16).keys()];
            res.head = true;
            res.tint["heavy-plate"] = refinish([82, 80, 78], [52, 50, 48], 0.06);
            break;
          }
          case "munition-plate": {
            // plain, unpolished half armour: the game's light plate on the
            // trunk, arms and head, hammer-marked and dull, black rims; the
            // padding's legs and leather boots below, buff gloves
            res.pieces["light-plate"] = [0, 1, 2, 3, 4, 5, 6, 7];
            res.head = true;
            res.tint["light-plate"] = refinish([140, 138, 134], [44, 44, 44], 0.1);
            res.pieces.cloth = [10, 11, 12, 13];
            begin("leather gloves", "leather", "skin");
            paintIf((v) => [6, 7, 10, 11].includes(v.part), () => mix(BUFF, [0, 0, 0], 0.3));
            leatherBoots(-34);
            break;
          }
          case "russeted-plate": {
            // a transitional harness: the game's mail all over, plates over it
            // (breast, shoulders, forearms, shins, helmet) russeted brown
            // against rust, iron rims
            res.pieces.mail = noHead;
            res.pieces["light-plate"] = [0, 1, 2, 4, 5, 6, 7, 12, 13];
            res.head = true;
            res.tint["light-plate"] = refinish([112, 78, 58], [70, 64, 60], 0.05);
            leatherBoots(-41);
            break;
          }
        }
        break;
      }
      case "visor-rig": {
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
      case "angular-scout":
      case "angular-marine":
      case "angular-heavy": {
        // (round 6, set aside: "too much like robots") full-body battle armour built of angular plates: boxes over each
        // segment, their edges chamfered into planes, standing off the body
        // (the more so the heavier the suit); a dark undersuit between them
        const P = {
          "angular-scout": { base: [214, 216, 210], accent: [232, 96, 36], under: [44, 46, 50], visor: [60, 220, 230], m: 1, sh: 2, cut: 2 },
          "angular-marine": { base: [92, 104, 70], accent: [64, 74, 50], under: [40, 42, 40], visor: [230, 170, 50], m: 2, sh: 3, cut: 3 },
          "angular-heavy": { base: [70, 74, 80], accent: [200, 170, 40], under: [30, 30, 34], visor: [230, 50, 40], m: 2, sh: 5, cut: 4 },
        }[kind];
        res.head = true;
        paintIf(() => true, (v) => vary(P.under, v.x, v.y, v.z, 0.05, 43));
        // each part's box, world cells
        const bb = new Map();
        for (const v of body.values()) {
          const b = bb.get(v.part) || [99, -99, 99, -99, 99, -99];
          b[0] = Math.min(b[0], v.x); b[1] = Math.max(b[1], v.x); b[2] = Math.min(b[2], v.y); b[3] = Math.max(b[3], v.y); b[4] = Math.min(b[4], v.z); b[5] = Math.max(b[5], v.z);
          bb.set(v.part, b);
        }
        const plates = new Map(); // key → { rgb }
        // a chamfered box: [x0, x1], [y0, y1], [z0, z1]; `cut` the chamfer on
        // its edges ({ xz, xy, yz } override); `rgb(x, y, z, edge)` its colour
        const box = (x0, x1, y0, y1, z0, z1, cut, rgb) => {
          const c = typeof cut === "number" ? { xz: cut, xy: cut, yz: cut } : cut;
          for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
            const dx = Math.min(x - x0, x1 - x), dy = Math.min(y - y0, y1 - y), dz = Math.min(z - z0, z1 - z);
            if (dx + dz < c.xz || dx + dy < c.xy || dy + dz < c.yz) continue;
            const k = key(x, y, z);
            if (occ.has(k)) continue;
            const edge = dx + dz === c.xz || dx + dy === c.xy || dy + dz === c.yz;
            plates.set(k, rgb(x, y, z, edge));
          }
        };
        const plain = (x, y, z, edge) => (edge ? mix(P.base, [0, 0, 0], 0.22) : vary(P.base, x, y, z, 0.025, 44));
        const m = P.m;
        const T = bb.get(2), H = bb.get(3), HD = bb.get(0);
        // the chest: a box over the torso from the armpits up, deeper in front, with a keel
        box(T[0] + 1, T[1] - 1, 13, 25 + (P.sh > 3 ? 1 : 0), T[4] - m, T[5] + m + 1, { xz: P.cut, xy: P.cut, yz: P.cut - 1 }, (x, y, z, e) => (Math.abs(x) <= 0 && z >= T[5] + m ? mix(P.base, [255, 255, 255], 0.15) : y === 17 && z > 0 && Math.abs(x) >= 3 && Math.abs(x) <= 5 ? P.accent : plain(x, y, z, e)));
        // the belly: two bands, a gap of undersuit between
        for (const [y0, y1] of [[9, 11], [5, 7]]) box(T[0] + 2, T[1] - 2, y0, y1, T[4] - 1, T[5] + m, 1, plain);
        // the hips: a plate skirt, a codpiece
        box(H[0] - 1, H[1] + 1, -1, 3, H[4] - m, H[5] + m, 2, plain);
        box(-2, 2, -6, -2, H[5], H[5] + m, 1, plain);
        for (const sx of [-1, 1]) {
          const U = bb.get(sx > 0 ? 4 : 8), L = bb.get(sx > 0 ? 5 : 9), G = bb.get(sx > 0 ? 12 : 14), F = bb.get(sx > 0 ? 13 : 15);
          // the pauldron: a big faceted block over the shoulder, sloping out and down
          const [ux0, ux1] = sx > 0 ? [U[0] - 1, U[1] + P.sh] : [U[0] - P.sh, U[1] + 1];
          box(ux0, ux1, 16, 26 + (P.sh > 3 ? 2 : 0), U[4] - P.sh + 1, U[5] + P.sh - 1, { xz: P.cut, xy: P.cut + 1, yz: P.cut }, (x, y, z, e) => (Math.abs(x) === (sx > 0 ? ux1 : -ux0) - 1 && y >= 18 && !e ? P.accent : plain(x, y, z, e)));
          // the upper arm and the forearm: plates front and outside, the forearm flaring to the wrist
          box(U[0] - 1, U[1] + 1, 11, 15, U[4] - 1, U[5] + 1, 1, plain);
          box(L[0] - 1, L[1] + 1, 0, 7, L[4] - 1, L[5] + 1 + (P.sh > 3 ? 1 : 0), { xz: 1, xy: 1, yz: 2 }, plain);
          // the thigh: a slab in front and outside; the knee: a cap; the greave: a wedge, wide at the knee
          box(G[0] - 1, G[1] + 1, -19, -6, G[4] - 1, G[5] + m, 2, plain);
          box(G[0], G[1], -25, -21, G[5] - 1, G[5] + m + 1, 2, (x, y, z, e) => (e ? mix(P.base, [0, 0, 0], 0.25) : mix(P.base, [255, 255, 255], 0.1)));
          for (let y = -41; y <= -27; y++) {
            const grow = y > -33 ? 1 : 0;
            box(G[0] - grow - (m > 1 ? 1 : 0), G[1] + grow + (m > 1 ? 1 : 0), y, y, G[4] - 1, G[5] + m + grow, { xz: 2, xy: 0, yz: 0 }, (x, yy, z, e) => (x === Math.round((G[0] + G[1]) / 2) && z > G[5] ? P.accent : plain(x, yy, z, e)));
          }
          // the boot: a heavy block, a toe cap
          box(F[0] - 1, F[1] + 1, -48, -42, F[4] - 1, F[5] + 1, { xz: 1, xy: 1, yz: 2 }, (x, y, z, e) => (y === -48 ? P.under : z >= F[5] ? mix(P.base, [0, 0, 0], 0.15) : plain(x, y, z, e)));
        }
        // the helmet: a faceted box, the visor a recessed band across the eyes
        box(HD[0] - 2, HD[1] + 2, 29, 43, HD[4] - 2, HD[5] + 2, { xz: P.cut + 1, xy: P.cut + 1, yz: P.cut }, (x, y, z, e) => {
          if (z >= HD[5] + 1 && y >= 35 && y <= 37 && Math.abs(x) <= 4) return y === 37 ? mix(P.visor, [255, 255, 255], 0.45) : mix(P.visor, [0, 0, 0], (37 - y) * 0.2);
          if (z >= HD[5] + 1 && y >= 30 && y <= 33 && Math.abs(x) <= 2) return (y & 1) ? mix(P.base, [0, 0, 0], 0.4) : plain(x, y, z, e); // the grille
          if (x === 0 && y >= 41 && kind !== "angular-scout") return P.accent;
          return plain(x, y, z, e);
        });
        // recess the visor: its front cells one back
        for (const [k, rgb] of [...plates]) {
          const [x, y, z] = unkey(k);
          if (y >= 35 && y <= 37 && Math.abs(x) <= 4 && z >= HD[5] + 2 && !plates.has(key(x, y, z + 1))) plates.delete(k);
        }
        if (kind === "angular-heavy") {
          // the pack: a block over the shoulder blades, vents across its back
          box(-6, 6, 8, 24, T[4] - 6, T[4] - 2, 2, (x, y, z, e) => (z === T[4] - 6 && y % 3 === 0 && Math.abs(x) <= 3 ? P.under : plain(x, y, z, e)));
        }
        if (kind === "angular-scout") {
          // an antenna behind the left ear
          for (let y = 38; y <= 46; y++) plates.set(key(HD[1] + 2, y, HD[4]), y > 44 ? P.accent : P.under);
        }
        for (const [k, rgb] of plates) res.cells.set(k, rgb);
        break;
      }
    }
    // (round 9) kit: things carried over the outfit. "light": magazines, a
    // sidearm, a bandage; "full": also a tourniquet, a radio, a knife,
    // grenades, a canteen and a light. On a powered suit they clamp to the
    // plates (sealant foam for the bandage). Masses are each thing's own
    // (a loaded magazine, a pistol), not its voxels' sheet weight.
    if (look.kit && look.kit !== "none") {
      const powered = kind.startsWith("powered") || kind.startsWith("angular");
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
        band((x, y, z) => x <= -8 && y >= 16 && y <= 17, (x, y, z) => (z >= 2 && y === 17 ? [200, 40, 36] : [26, 26, 26]));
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

  const gameItem = (suit, piece) => `${suit} ${["helmet", "gorget", "cuirass", "fauld", "upper-left", "upper-right", "fore-left", "fore-right", "gauntlet-left", "gauntlet-right", "thigh-left", "thigh-right", "shin-left", "shin-right", "boot-left", "boot-right"][piece]} (the game's)`;
  // the game's armour piece a body cell falls in (armour::piece_of)
  const PIECE_NAMES = ["helmet", "gorget", "cuirass", "fauld", "upper-left", "upper-right", "fore-left", "fore-right", "gauntlet-left", "gauntlet-right", "thigh-left", "thigh-right", "shin-left", "shin-right", "boot-left", "boot-right"];
  const pieceOf = (part, y) => [0, 1, 2, 3, 4, 6, 8, 8, 5, 7, 9, 9, null, 14, null, 15][part] ?? (part === 12 ? (y > -21 ? 10 : 12) : (y > -21 ? 11 : 13));
  // (round 8) an outfit as a catalogue of items: each item's voxels in the
  // game's own cell format (armour::Cell: a part and a cell in that part's
  // frame, its colour), with a material per voxel, what pieces of the body
  // it covers and its weight
  function catalogue(look) {
    const cells = compose({ ...look, view: "colour" });
    const { fit, body } = cells;
    // the nearest body cell's part, for voxels outside the body
    const near = new Map();
    let front = [...body.keys()];
    for (const k of front) near.set(k, body.get(k).part);
    const want = new Set();
    for (const it of fit.items.values()) for (const k of it.cells.keys()) want.add(k);
    for (let r = 0; r < 12 && [...want].some((k) => !near.has(k)); r++) {
      const next = [];
      for (const k of front) {
        const [x, y, z] = unkey(k);
        for (const [a, b, c] of N6) { const n = key(x + a, y + b, z + c); if (!near.has(n)) { near.set(n, near.get(k)); next.push(n); } }
      }
      front = next;
    }
    const out = [];
    for (const it of fit.items.values()) {
      if (!it.cells.size && !it.paint.size) continue;
      const voxels = [], mats = {}, covers = new Set();
      let grams = 0;
      const add = (k, c, flush) => {
        const [x, y, z] = unkey(k), part = near.get(k) ?? 2, o = OG[part];
        const hex = c.rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
        voxels.push([part, x - o[0], y - o[1], z - o[2], c.mat, hex, flush ? 1 : 0]);
        mats[c.mat] = (mats[c.mat] || 0) + 1;
        grams += MATERIALS[c.mat].mg / 1000; // a worn sheet, as the game weighs its armour
        const p = pieceOf(part, y);
        if (p !== null && p !== undefined) covers.add(PIECE_NAMES[p]);
      };
      for (const [k, c] of it.paint) add(k, c, true);
      for (const [k, c] of it.cells) add(k, c, false);
      const main = Object.entries(mats).sort((a, b) => b[1] - a[1])[0][0];
      out.push({ name: it.name, outfit: look.outfit, layer: it.layer, material: main, materials: mats, covers: [...covers], mass_g: Math.round(it.grams ?? grams), voxel_count: voxels.length, voxels });
    }
    for (const [suit, pieces] of Object.entries(fit.pieces)) for (const p of pieces) {
      const row = { name: gameItem(suit, p), outfit: look.outfit, game: true, suit, piece: PIECE_NAMES[p] };
      // (round 11) a refinished piece (blackened, russeted, bronze): the
      // game's own cells, each in its new colour, as [part, x, y, z, rrggbb]
      if (fit.tint && fit.tint[suit]) {
        row.finish = look.outfit;
        row.recolour = [];
        for (const [k, a] of cells.worn) if (a.suit === suit && a.piece === p) {
          const [x, y, z] = unkey(k), part = a.part, o = OG[part];
          row.recolour.push([part, x - o[0], y - o[1], z - o[2], a.rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")]);
        }
      }
      out.push(row);
    }
    return out;
  }

  // ---------------------------------------------------------------------
  // Everything, as coloured cells
  function compose(look) {
    const body = bodyCells(look.form);
    const skin = SKINS[look.skin];
    const cells = new Map(); // key → rgb
    // the body: skin repainted, the eyes by the eye style
    for (const [k, v] of body) {
      // (only the surface is ever seen uncut: the few inner cells bared
      // where two parts meet at rest are the game's joint caps, drawn as skin)
      let rgb = skin;
      if (v.tissue === 10 || v.tissue === 11) {
        const iris = EYES[look.eyes];
        if (!iris) rgb = mix(skin, [0, 0, 0], 0.36);
        else {
          const inner = Math.abs(v.x) === 1;
          if (look.eyeStyle === "pupil") rgb = inner ? [20, 16, 16] : iris;
          else if (look.eyeStyle === "small") rgb = inner ? iris : mix(skin, [0, 0, 0], 0.3);
          else if (look.eyeStyle === "plain") rgb = mix(iris, [0, 0, 0], 0.3); // the game's two voxels, only tinted
          else rgb = iris;
        }
      }
      cells.set(k, rgb);
    }
    const hairRgb = HAIRS[look.hairColour];
    if (look.brows) {
      // a brow over each eye: the skin a row above, in the hair's colour
      for (const v of body.values()) if (v.tissue === 10 || v.tissue === 11) {
        for (const dx of [0, Math.sign(v.x)]) {
          const k = key(v.x + dx, v.y + 1, v.z);
          if (body.has(k) && body.get(k).tissue === 0) cells.set(k, mix(hairRgb, skin, 0.15));
        }
      }
    }
    // an outfit (round 5): its paint on the skin, its own pieces of the
    // game's armour in place of the armour chosen, its cells round the body
    const fit = outfit(look, body);
    // (round 8) items left off: `look.hide` (names), or all but `look.only`
    const off = (name) => (look.only ? name !== look.only : (look.hide || []).includes(name));
    // what shows at each cell: the last laid of the items left on
    const top = new Map();
    for (const it of fit.items.values()) if (!off(it.name)) for (const m of [it.cells, it.paint]) for (const [k, c] of m) if (!top.has(k) || top.get(k).seq < c.seq) top.set(k, c);
    for (const it of fit.items.values()) if (off(it.name)) {
      for (const k of it.cells.keys()) if (top.has(k) && fit.cells.has(k)) fit.cells.set(k, top.get(k).rgb); else fit.cells.delete(k);
      for (const k of it.paint.keys()) if (top.has(k) && fit.paint.has(k)) fit.paint.set(k, top.get(k).rgb); else fit.paint.delete(k);
    }
    for (const [k, rgb] of fit.paint) cells.set(k, rgb);
    // armour
    let worn = armour(look.outfit !== "none" ? "none" : look.armour, look.form, look.helmet);
    for (const [suit, pieces] of Object.entries(fit.pieces)) {
      for (const [k, a] of armour(suit, look.form, true)) if (pieces.includes(a.piece) && !off(gameItem(suit, a.piece))) {
        // (round 11) an outfit may refinish the game's piece (blackened, russeted)
        const t = fit.tint && fit.tint[suit];
        worn.set(k, { ...a, suit, rgb: t ? t(a.rgb, ...unkey(k)) : a.rgb });
      }
    }
    for (const [k, a] of worn) cells.set(k, a.rgb);
    for (const [k, rgb] of fit.cells) if (!cells.has(k)) cells.set(k, rgb);
    const occ = new Set(cells.keys());
    // hair, unless a helmet or a hood covers the head
    const covered = (look.helmet && look.armour !== "none" && look.outfit === "none") || look.hood || fit.head;
    if (!covered) {
      const h = hair(look.hair, occ, body);
      for (const [k, f] of h.paint) {
        const [x, y, z] = unkey(k);
        if (body.get(k) && body.get(k).tissue === 0) cells.set(k, vary(mix(hairRgb, [0, 0, 0], (1 - f) * 0.9), x, y, z, 0.05, 6));
      }
      for (const [k, t] of h) {
        const [x, y, z] = unkey(k);
        let rgb = t < 0 ? DYES[look.dye] : vary(mix(hairRgb, mix(hairRgb, [255, 255, 255], 0.25), Math.max(0, t) * 0.5), x, y, z, 0.09, 1);
        cells.set(k, rgb);
      }
      const bd = beard(look.beard, occ, body);
      for (const k of bd.paint) { const [x, y, z] = unkey(k); if (body.get(k) && body.get(k).tissue === 0) cells.set(k, mix(skin, hairRgb, 0.45 + hash(x, y, z, 7) * 0.2)); }
      for (const [k, t] of bd.grow) { const [x, y, z] = unkey(k); cells.set(k, vary(hairRgb, x, y, z, 0.09, 2)); }
      if (look.hair === "mohawk") {
        // the shaved sides: a shadow of stubble on the scalp
        for (const v of body.values()) if (v.part === 0 && v.tissue === 0 && v.y >= hairline(v.x, v.z, false) && Math.abs(v.x) > 1) cells.set(key(v.x, v.y, v.z), mix(skin, hairRgb, 0.35));
      }
      // the fringe over all of it (in place of a style's own fringe)
      if (look.fringe !== "none") for (const k of [...cells.keys()]) {
        const [x, y, z] = unkey(k);
        if (!body.has(k) && z >= 4 && y <= 40 && y >= 36 && Math.abs(x) <= 3) cells.delete(k);
      }
      for (const [k, t] of fringe(look.fringe, new Set(cells.keys()))) { const [x, y, z] = unkey(k); cells.set(k, vary(mix(hairRgb, mix(hairRgb, [255, 255, 255], 0.2), t * 0.5), x, y, z, 0.09, 8)); }
    } else if (look.beard !== "none" && !fit.head && !(look.helmet && look.armour !== "none" && look.armour.includes("plate"))) {
      const bd = beard(look.beard, occ, body);
      for (const [k] of bd.grow) { const [x, y, z] = unkey(k); cells.set(k, vary(hairRgb, x, y, z, 0.09, 2)); }
    }
    // cloth over everything
    const occ2 = new Set(cells.keys());
    const g = garment(look.garment, look, occ2, body, worn);
    for (const [k, rgb] of g) cells.set(k, rgb);
    // (round 8) one item alone, off the body: the body's cells dropped but
    // those a flush item lies on
    if (look.bare) for (const k of [...cells.keys()]) if (!fit.cells.has(k) && !fit.paint.has(k) && !worn.has(k)) cells.delete(k);
    // (round 8) the material view: every voxel in its material's colour,
    // the bare body a neutral grey
    if (look.view === "material") {
      const STUFF = { "light-plate": "steel", "heavy-plate": "steel", mail: "mail", cloth: "cloth" };
      for (const k of cells.keys()) {
        let m = null;
        if (top.has(k)) m = top.get(k).mat;
        if (!m && worn.has(k)) { const a = worn.get(k); m = a.suit === "mail" && a.piece >= 10 ? "cloth" : STUFF[a.suit || look.armour] || "steel"; }
        cells.set(k, m ? MATERIALS[m].rgb : body.has(k) ? [96, 96, 100] : [70, 70, 74]);
      }
    }
    cells.fit = fit;
    cells.worn = worn;
    cells.body = body;
    return cells;
  }

  // ---------------------------------------------------------------------
  // Shading, as the game's voxel shader does: a smooth normal from the
  // 5×5×5 cells round a voxel, an ambient-occlusion value from how open
  // they are (floor 0.3), and only voxels with an open face drawn.
  function instances(cells) {
    const list = [];
    for (const [k, rgb] of cells) {
      const [x, y, z] = unkey(k);
      let open = false;
      for (const [a, b, c] of N6) if (!cells.has(key(x + a, y + b, z + c))) { open = true; break; }
      if (!open) continue;
      let nx = 0, ny = 0, nz = 0, empty = 0, total = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) {
        if (!a && !b && !c) continue;
        total++;
        if (!cells.has(key(x + a, y + b, z + c))) { nx += a; ny += b; nz += c; empty++; }
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      const ao = 0.3 + 0.7 * Math.min(1, (empty / total) * 1.6);
      list.push([x, y, z, rgb[0], rgb[1], rgb[2], nx / len, ny / len, nz / len, ao]);
    }
    return list;
  }

  // ---------------------------------------------------------------------
  // WebGL2
  const canvas = document.getElementById("view");
  const gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
  const VS = `#version 300 es
layout(location=0) in vec3 aCorner;
layout(location=1) in vec3 aFace;
layout(location=2) in vec3 aCell;
layout(location=3) in vec3 aColor;
layout(location=4) in vec3 aSmooth;
layout(location=5) in float aAo;
uniform mat4 uViewProj;
uniform float uVoxel;
out vec3 vFace; out vec3 vSmooth; out vec3 vColor; out float vAo; out vec3 vCorner;
void main() {
  vFace = aFace; vSmooth = aSmooth; vColor = aColor / 255.0; vAo = aAo; vCorner = aCorner;
  gl_Position = uViewProj * vec4((aCell + aCorner) * uVoxel, 1.0);
}`;
  const FS = `#version 300 es
precision mediump float;
in vec3 vFace; in vec3 vSmooth; in vec3 vColor; in float vAo; in vec3 vCorner;
out vec4 outColor;
void main() {
  vec3 face = normalize(vFace);
  vec3 m = mix(face, vSmooth, 0.75);
  vec3 n = length(m) > 1e-4 ? normalize(m) : face;
  vec3 sun = normalize(vec3(0.45, 0.8, 0.6));
  float d = max(0.0, (dot(n, sun) + 0.35) / 1.35);
  float sky = 0.5 + 0.5 * n.y;
  float back = max(0.0, dot(n, normalize(vec3(-0.5, 0.3, -0.8))));
  vec3 light = vec3(1.0, 0.96, 0.9) * d * 0.8 + vec3(0.55, 0.6, 0.7) * back * 0.35 + mix(vec3(0.34, 0.32, 0.32), vec3(0.44, 0.48, 0.54), sky) * 0.8;
  vec3 c = vColor * light * mix(0.55, 1.0, vAo);
  // the cube's edges faintly darker, so single voxels stay readable
  vec3 q = abs(vCorner) * 2.0;
  float e = 0.0;
  if (q.x > 0.9 && q.y > 0.9) e = 1.0; if (q.x > 0.9 && q.z > 0.9) e = 1.0; if (q.y > 0.9 && q.z > 0.9) e = 1.0;
  c *= 1.0 - 0.12 * e;
  outColor = vec4(pow(c, vec3(1.0 / 1.1)), 1.0);
}`;
  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  const uViewProj = gl.getUniformLocation(prog, "uViewProj"), uVoxel = gl.getUniformLocation(prog, "uVoxel");
  // a unit cube's 36 corners and face normals
  const cube = [], faces = [];
  const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  for (const [n, u, v] of F) {
    const c = (a, b) => [0, 1, 2].map((i) => n[i] * 0.5 + u[i] * a + v[i] * b);
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { cube.push(...c(a, b)); faces.push(...n); }
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = (data, loc, size, divisor) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(loc, divisor);
    return b;
  };
  buf(new Float32Array(cube), 0, 3, 0);
  buf(new Float32Array(faces), 1, 3, 0);
  const inst = { cell: buf(new Float32Array(3), 2, 3, 1), color: buf(new Float32Array(3), 3, 3, 1), smooth: buf(new Float32Array(3), 4, 3, 1), ao: buf(new Float32Array(1), 5, 1, 1), count: 0 };
  function upload(list) {
    const n = list.length, cell = new Float32Array(3 * n), color = new Float32Array(3 * n), smooth = new Float32Array(3 * n), ao = new Float32Array(n);
    list.forEach((v, i) => {
      cell.set(v.slice(0, 3), 3 * i); color.set(v.slice(3, 6), 3 * i); smooth.set(v.slice(6, 9), 3 * i); ao[i] = v[9];
    });
    for (const [b, d] of [[inst.cell, cell], [inst.color, color], [inst.smooth, smooth], [inst.ao, ao]]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); }
    inst.count = n;
  }
  // camera
  const cam = { yaw: 20, pitch: 8, zoom: 1, target: [0, -0.1, 0] };
  function mat(yaw, pitch, zoom, aspect) {
    const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180, dist = 3.2 / zoom;
    const t = cam.target;
    const eye = [t[0] + dist * Math.cos(p) * Math.sin(y), t[1] + dist * Math.sin(p), t[2] + dist * Math.cos(p) * Math.cos(y)];
    const f = [t[0] - eye[0], t[1] - eye[1], t[2] - eye[2]], fl = Math.hypot(...f);
    const fw = f.map((c) => c / fl);
    let r = [fw[1] * 0 - fw[2] * 1, fw[2] * 0 - fw[0] * 0, fw[0] * 1 - fw[1] * 0];
    const rl = Math.hypot(...r); r = r.map((c) => c / rl);
    const u = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]];
    const view = [r[0], u[0], -fw[0], 0, r[1], u[1], -fw[1], 0, r[2], u[2], -fw[2], 0,
      -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]), -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]), fw[0] * eye[0] + fw[1] * eye[1] + fw[2] * eye[2], 1];
    const fov = (30 * Math.PI) / 180, fy = 1 / Math.tan(fov / 2), near = 0.05, far = 20;
    const proj = [fy / aspect, 0, 0, 0, 0, fy, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
    const out = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += proj[k * 4 + j] * view[i * 4 + k]; out[i * 4 + j] = s; }
    return out;
  }
  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.17, 0.17, 0.18, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uViewProj, false, mat(cam.yaw, cam.pitch, cam.zoom, w / h));
    gl.uniform1f(uVoxel, B.voxel_mm / 1000);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, inst.count);
  }

  // ---------------------------------------------------------------------
  // The page
  const state = { ...DEFAULT };
  function rebuild() {
    const cells = compose(state);
    upload(instances(cells));
    draw();
    syncUi();
  }
  const panel = document.getElementById("panel");
  const CHOICES = {
    form: ["male", "female"],
    skin: Object.keys(SKINS),
    eyes: Object.keys(EYES),
    eyeStyle: ["plain", "small", "iris", "pupil"],
    hair: ["none", "crop", "shaggy", "long", "ponytail", "topknot", "braids", "mohawk", "sleek-pony", "high-pony", "bun", "bob", "loose", "waves", "half-up", "crown-braid", "side-braid", "twin-tails"],
    fringe: ["none", "blunt", "heavy", "wispy", "curtain", "side-swept", "tendrils"],
    hairColour: Object.keys(HAIRS),
    beard: ["none", "stubble", "moustache", "full", "forked"],
    armour: ["none", "cloth", "mail", "light-plate", "heavy-plate"],
    outfit: OUTFITS,
    kit: ["none", "light", "full"],
    view: ["colour", "material"],
    garment: ["none", "tabard", "surcoat", "cloak", "sash"],
    dye: Object.keys(DYES),
    trim: Object.keys(DYES),
    device: ["plain", "cross", "halved", "chevron"],
  };
  const SWATCH = { skin: SKINS, eyes: EYES, hairColour: HAIRS, dye: DYES, trim: DYES };
  const LABEL = { form: "Body", skin: "Skin", eyes: "Eyes", eyeStyle: "Eye style", hair: "Hair", hairColour: "Hair colour", fringe: "Fringe", beard: "Beard", armour: "Armour", outfit: "Outfit", kit: "Kit", view: "View", garment: "Over armour", dye: "Cloth dye", trim: "Trim", device: "Device" };
  const buttons = {};
  for (const [k, opts] of Object.entries(CHOICES)) {
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `<div class="label">${LABEL[k]}</div>`;
    const wrap = document.createElement("div");
    wrap.className = "opts";
    buttons[k] = {};
    for (const o of opts) {
      const b = document.createElement("button");
      const sw = SWATCH[k] && SWATCH[k][o];
      b.innerHTML = sw ? `<span class="sw" style="background:rgb(${sw.join(",")})"></span>${o}` : o;
      b.onclick = () => { state[k] = o; rebuild(); };
      wrap.appendChild(b);
      buttons[k][o] = b;
    }
    row.appendChild(wrap);
    panel.appendChild(row);
  }
  for (const k of ["brows", "helmet", "hood"]) {
    const row = document.createElement("label");
    row.className = "check";
    row.innerHTML = `<input type="checkbox"> ${k === "brows" ? "Brows" : k === "helmet" ? "Helmet and gorget (with armour)" : "Hood"}`;
    const box = row.querySelector("input");
    box.onchange = () => { state[k] = box.checked; rebuild(); };
    buttons[k] = box;
    panel.appendChild(row);
  }
  // (round 8) the outfit's items: a box each to leave it off, its weight and materials
  const itemsBox = document.createElement("div");
  itemsBox.className = "row";
  panel.appendChild(itemsBox);
  let itemsFor = null;
  function syncItems(cells) {
    const sig = state.outfit + "|" + state.form;
    if (itemsFor === sig) return;
    itemsFor = sig;
    itemsBox.innerHTML = state.outfit === "none" ? "" : '<div class="label">Items (untick to take off)</div>';
    if (state.outfit === "none") return;
    for (const it of catalogue({ ...state, hide: [], only: null, view: "colour" })) {
      const row = document.createElement("label");
      row.className = "check";
      const mats = it.game ? "the game's own piece" : Object.entries(it.materials).map(([m, n]) => `${m} ${n}`).join(", ") + ` · ${(it.mass_g / 1000).toFixed(2)} kg`;
      row.innerHTML = `<input type="checkbox" checked> ${it.name} <span style="color:#888">(${mats})</span>`;
      const box = row.querySelector("input");
      box.onchange = () => { state.hide = box.checked ? state.hide.filter((n) => n !== it.name) : [...state.hide, it.name]; rebuild(); };
      itemsBox.appendChild(row);
    }
  }
  function syncUi() {
    syncItems();
    for (const k of Object.keys(CHOICES)) for (const [o, b] of Object.entries(buttons[k])) b.classList.toggle("on", state[k] === o);
    for (const k of ["brows", "helmet", "hood"]) buttons[k].checked = state[k];
  }
  // drag to turn, wheel to zoom
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    cam.yaw -= (e.clientX - drag[0]) * 0.5;
    cam.pitch = Math.max(-60, Math.min(80, cam.pitch + (e.clientY - drag[1]) * 0.4));
    drag = [e.clientX, e.clientY];
    draw();
  });
  canvas.addEventListener("pointerup", () => { drag = null; });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); cam.zoom = Math.max(0.5, Math.min(6, cam.zoom * Math.exp(-e.deltaY * 0.001))); draw(); }, { passive: false });
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => {
    const [yaw, pitch, zoom, ty] = b.dataset.view.split(",").map(Number);
    Object.assign(cam, { yaw, pitch, zoom }); cam.target[1] = ty; draw();
  }));
  window.addEventListener("resize", draw);

  window.Cos = {
    state,
    set(look) { Object.assign(state, look); rebuild(); },
    // the default look with `look` over it (each screenshot starts afresh)
    only(look) { Object.assign(state, DEFAULT, look); rebuild(); },
    // (round 8) the items of an outfit (names, layers, materials, weights;
    // `voxels` too with full = true), and the materials
    items(look, full = false) { return catalogue({ ...DEFAULT, ...look }).map((it) => (full ? it : { ...it, voxels: undefined })); },
    MATERIALS,
    view(yaw, pitch, zoom = 1, ty = -0.1) { Object.assign(cam, { yaw, pitch, zoom }); cam.target[1] = ty; draw(); },
    CHOICES,
  };
  rebuild();
})();
