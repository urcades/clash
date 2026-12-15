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
      out.set(key(o[0] + x, o[1] + y, o[2] + z), { rgb: [r, g, b], piece });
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
  const OUTFITS = ["none", "barbarian", "warlord", "sorceress", "bikini-plate", "bikini-mail", "powered-scout", "powered-marine", "powered-heavy"];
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
    const res = { pieces: {}, paint: new Map(), cells: new Map(), head: false };
    if (!kind || kind === "none") return res;
    const occ = new Set(body.keys());
    const on = (parts, pred, layers = 1) => outside(occ, [...body.keys()].filter((k) => parts.includes(body.get(k).part)), layers, pred ? (x, y, z, l) => pred(x, y, z, l) : null);
    const put = (k, rgb) => { if (!occ.has(k)) res.cells.set(k, rgb); };
    const paintIf = (pred, rgbOf) => { for (const [k, v] of body) if (v.tissue === 0 && pred(v)) res.paint.set(k, rgbOf(v)); };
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
    const harness = (rgb, ring) => {
      for (const k of on([2], (x, y) => y >= 6 && y <= 25)) {
        const [x, y, z] = unkey(k);
        const a = Math.abs(x - (y - 15) * 0.6) <= 0.9, b = Math.abs(x + (y - 15) * 0.6) <= 0.9;
        if (a && b) put(k, ring); else if (a || b) put(k, vary(rgb, x, y, z, 0.06, 38));
      }
    };

    switch (kind) {
      case "barbarian":
        belt(-1, 1, LEATHER, BRASS);
        flaps(-2, -17, -14, 3, dye, trim);
        harness(DARK_LEATHER, BRASS);
        bracers(LEATHER, BRASS);
        furBoots(-33);
        break;
      case "warlord":
        belt(-1, 1, DARK_LEATHER, GOLD);
        flaps(-2, -20, -20, 4, [40, 38, 40], GOLD);
        bracers(DARK_LEATHER, GOLD);
        furBoots(-30);
        // the game's light plate on the arms and shins, and a fur mantle over the shoulders
        res.pieces["light-plate"] = [4, 5, 12, 13];
        for (const k of on([1, 2, 4, 8], (x, y, z, l) => y >= 19 - (z < 0 ? 6 : 0) && (l < 1 || hash(x, y, z, 39) < 0.75), 3)) { const [x, y, z] = unkey(k); res.cells.set(k, furry(x, y, z)); }
        break;
      case "sorceress": {
        // a long robe from the shoulders to the floor, a deep V at the front,
        // a sash at the waist, wide sleeves flaring at the wrist, a stand collar
        const occOf = (y) => { const out = []; for (const v of body.values()) if (v.y === y && [1, 2, 3, 12, 14].includes(v.part)) out.push(v.x + "," + v.z); return out; };
        for (const [y, ring] of drape(occOf, 25, -45)) for (const c of ring) {
          const [x, z] = c.split(",").map(Number);
          if (z > 0 && y > 6 && Math.abs(x) < (y - 6) * 0.42) continue; // the V
          const vEdge = z > 0 && y > 6 && Math.abs(x) < (y - 6) * 0.42 + 1;
          put(key(x, y, z), y === -45 || vEdge ? trim : y >= 3 && y <= 4 ? trim : vary(dye, x, y, z, 0.05, 40));
        }
        for (const k of on([4, 5, 8, 9], (x, y, z, l) => l < 1 || y <= 3)) { const [x, y, z] = unkey(k); put(k, y <= 0 ? trim : vary(dye, x, y, z, 0.05, 40)); }
        for (const k of on([5, 9], (x, y) => y <= 1, 2)) { const [x, y, z] = unkey(k); put(k, y <= -1 ? trim : vary(dye, x, y, z, 0.05, 40)); }
        // the collar: up the back and sides of the neck
        for (const k of on([1], (x, y, z) => z <= 1 && y <= 29, 2)) put(k, trim);
        // a gold circlet
        for (const k of on([0], (x, y) => y === 39 || y === 40)) { const [x, y, z] = unkey(k); if (y === 39 || (z > 2 && x === 0)) put(k, x === 0 && z > 2 ? [80, 200, 210] : GOLD); }
        break;
      }
      case "bikini-plate": {
        // metal over the chest and hips, the rest bare but for the game's
        // light plate on the arms, hands and legs below the knee
        res.pieces["light-plate"] = [4, 5, 6, 7, 8, 9, 12, 13, 14, 15];
        for (const k of on([2], (x, y, z) => y >= 13 && y <= 20 && z >= 2 && Math.abs(x) >= 1 && Math.abs(x) <= 7)) {
          const [x, y, z] = unkey(k);
          put(k, y === 13 || y === 20 || Math.abs(x) === 7 ? GOLD : vary(STEEL, x, y, z, 0.04, 41));
        }
        for (const k of on([2], (x, y, z) => (y >= 14 && y <= 15 && z < 2) || (y >= 20 && y <= 25 && Math.abs(x) >= 3 && Math.abs(x) <= 4))) put(k, DARK_LEATHER); // the straps
        belt(-1, 0, STEEL, GOLD);
        paintIf((v) => [3, 12, 14].includes(v.part) && v.y >= -7 + (Math.abs(v.x) >= 3 ? 3 : 0) && v.y <= -2, () => DARK_LEATHER);
        flaps(-2, -9, -6, 2, STEEL, GOLD);
        break;
      }
      case "bikini-mail": {
        res.pieces["mail"] = [6, 7, 12, 13];
        const mail = (x, y) => ((x + y) & 1 ? [150, 156, 166] : [112, 118, 128]);
        paintIf((v) => v.part === 2 && v.y >= 13 && v.y <= 20 && v.z >= 2, (v) => (v.y === 13 || v.y === 20 ? GOLD : mail(v.x, v.y)));
        paintIf((v) => v.part === 2 && ((v.y >= 14 && v.y <= 15) || (v.y >= 20 && Math.abs(v.x) >= 3 && Math.abs(v.x) <= 4)), (v) => mail(v.x, v.y));
        paintIf((v) => [3, 12, 14].includes(v.part) && v.y >= -7 + (Math.abs(v.x) >= 3 ? 3 : 0) && v.y <= 0, (v) => (v.y === 0 ? GOLD : mail(v.x, v.y)));
        flaps(-1, -12, -10, 2, dye, GOLD);
        bracers(LEATHER, GOLD);
        break;
      }
      case "powered-scout":
      case "powered-marine":
      case "powered-heavy": {
        // full-body battle armour: a sealed shell grown out over every part,
        // thicker on the chest, shoulders and shins, broken at the joints by
        // a dark undersuit, the head enclosed with a visor across the eyes
        const P = {
          "powered-scout": { base: [214, 216, 210], accent: [232, 96, 36], under: [44, 46, 50], visor: [60, 220, 230], bulk: 0 },
          "powered-marine": { base: [92, 104, 70], accent: [70, 80, 54], under: [40, 42, 40], visor: [230, 170, 50], bulk: 1 },
          "powered-heavy": { base: [70, 74, 80], accent: [200, 170, 40], under: [30, 30, 34], visor: [230, 50, 40], bulk: 2 },
        }[kind];
        res.head = true;
        const joint = (part, y) => (part === 5 || part === 9 ? y >= 7 : part === 4 || part === 8 ? y <= 11 : false) || ((part === 12 || part === 14) && Math.abs(y + 22) <= 1) || (part === 3 && y >= 4) || part === 1;
        const layers = (part, x, y, z) => {
          if (part === 7 || part === 11) return 0; // gloved fingers: painted
          if (joint(part, y)) return 1;
          let n = 1 + (P.bulk >= 1 ? 1 : 0);
          if (part === 2 && z > 0 && y >= 12) n += 1; // the chest plate
          if ((part === 4 || part === 8) && y >= 17) n += 1 + (P.bulk >= 2 ? 1 : 0); // the shoulders
          if ((part === 12 || part === 14) && y <= -26) n += P.bulk >= 1 ? 1 : 0; // the greaves
          if (part === 13 || part === 15) n = 1 + (P.bulk >= 1 ? 1 : 0); // the boots
          if (part === 0) n = 2; // the helmet
          return n;
        };
        const sh = shell(body, layers);
        for (const [k, c] of sh) {
          const [x, y, z] = unkey(k);
          let rgb = joint(c.part, y) ? P.under : vary(P.base, x, y, z, 0.03, 42);
          // panel seams: a darker line every few rows on the trunk and limbs
          if (!joint(c.part, y) && c.part !== 0 && (y % 7 === 0) && c.layer > 1) rgb = mix(P.base, [0, 0, 0], 0.35);
          // accents: a stripe down each shoulder, the boots' toes, a chest mark
          if ((c.part === 4 || c.part === 8) && y >= 17 && Math.abs(Math.abs(x) - 11) <= 0) rgb = P.accent;
          if ((c.part === 13 || c.part === 15) && z >= 3) rgb = P.accent;
          if (c.part === 2 && z > 0 && y >= 18 && y <= 19 && Math.abs(x) >= 2 && Math.abs(x) <= 5) rgb = P.accent;
          // the helmet: a visor band across the eyes, a darker crest line
          if (c.part === 0) {
            if (z >= 3 && y >= 35 && y <= 38 && Math.abs(x) <= 4) rgb = y === 38 ? mix(P.visor, [255, 255, 255], 0.4) : mix(P.visor, [0, 0, 0], (38 - y) * 0.15);
            else if (x === 0 && y >= 40 && kind !== "powered-scout") rgb = P.accent;
            else if (z >= 4 && y <= 34 && y >= 32) rgb = mix(P.base, [0, 0, 0], 0.3); // the breathing grille
          }
          res.cells.set(k, rgb);
        }
        paintIf((v) => v.part === 7 || v.part === 11 || v.part === 6 || v.part === 10, () => P.under);
        if (P.bulk >= 2) {
          // a pack on the back: a block over the shoulder blades, its vents
          for (let x = -5; x <= 5; x++) for (let y = 9; y <= 22; y++) for (let z = -10; z <= -6; z++) {
            const k = key(x, y, z);
            if (occ.has(k) || res.cells.has(k)) continue;
            const e = Math.abs(x) === 5 || y === 9 || y === 22 || z === -10;
            put(k, z === -10 && y % 3 === 0 && Math.abs(x) <= 3 ? P.under : e ? mix(P.base, [0, 0, 0], 0.2) : P.base);
          }
        }
        break;
      }
    }
    return res;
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
    for (const [k, rgb] of fit.paint) cells.set(k, rgb);
    // armour
    let worn = armour(look.outfit !== "none" ? "none" : look.armour, look.form, look.helmet);
    for (const [suit, pieces] of Object.entries(fit.pieces)) {
      for (const [k, a] of armour(suit, look.form, true)) if (pieces.includes(a.piece)) worn.set(k, a);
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
    garment: ["none", "tabard", "surcoat", "cloak", "sash"],
    dye: Object.keys(DYES),
    trim: Object.keys(DYES),
    device: ["plain", "cross", "halved", "chevron"],
  };
  const SWATCH = { skin: SKINS, eyes: EYES, hairColour: HAIRS, dye: DYES, trim: DYES };
  const LABEL = { form: "Body", skin: "Skin", eyes: "Eyes", eyeStyle: "Eye style", hair: "Hair", hairColour: "Hair colour", fringe: "Fringe", beard: "Beard", armour: "Armour", outfit: "Outfit", garment: "Over armour", dye: "Cloth dye", trim: "Trim", device: "Device" };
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
  function syncUi() {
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
    view(yaw, pitch, zoom = 1, ty = -0.1) { Object.assign(cam, { yaw, pitch, zoom }); cam.target[1] = ty; draw(); },
    CHOICES,
  };
  rebuild();
})();
