// Blood, slice 4: the organs in the browser, from the server's `organs`
// frame (each body's retching, and how long it has not breathed). Pure but
// for the state it keeps.
//
// Retching comes in waves (retch.ms long, one every period the frame
// gives): the body doubles over (crouches), cannot strike or raise its
// guard (the server refuses both too), and its view dips. A body that
// cannot breathe goes on as it is until the server's faint and death.
// Spilled intestines hang from their wound (Organs.spillModel), a look.
//
//   Organs.create() → state;  Organs.take(state, rows, now)
//   Organs.retching(state, body, now, values) → in a wave now
//   Organs.breathless(state, body) → it cannot breathe
//   Organs.spillModel() → the loop's voxels
//   Organs.strandsModel(), Organs.brainModel() → a stump's strands, a brain
//   Organs.swing(m, t, phase, k) → a hanging loop's matrix, swinging
//   Organs.spills(wounds, body) → its spilled wounds
window.Organs = (() => {
  const GUT = [150, 100, 70], DARK = [120, 78, 54];

  const create = () => ({ bodies: new Map() });

  // The frame's rows (Net's: body → { retchAgoMs, everyMs, breathlessMs })
  // seen at `now` (ms).
  function take(state, rows, now) {
    state.bodies = new Map();
    for (const [body, r] of rows) state.bodies.set(body, { since: r.everyMs > 0 ? now - r.retchAgoMs : null, every: r.everyMs, breathless: r.breathlessMs > 0 });
  }

  const retchMs = (values) => (values && Number.isFinite(values["retch.ms"]) ? values["retch.ms"] / 1000 : 1500);

  function retching(state, body, now, values) {
    const r = state.bodies.get(body);
    if (!r || r.since === null || !(r.every > 0) || now < r.since) return false;
    return (now - r.since) % r.every < retchMs(values);
  }

  const breathless = (state, body) => !!(state.bodies.get(body) && state.bodies.get(body).breathless);

  // A loop of gut hanging from its wound: a short chain down and a curl,
  // its origin at the top.
  // (expressive gibs, Ed 2026-12-17: spilled organs wanted far bigger)
  // Now a torn red lip at the wound, a long segmented loop sagging well
  // below it with a coil at the bottom, a second shorter loop beside it,
  // and wet highlights and blood along them; ~40 cm, not 12.
  const SHEEN = [196, 138, 124], RAW = [112, 18, 22], LIP = [150, 34, 34], PURPLE = [92, 26, 66], PLUM = [120, 40, 86];
  function spillModel() {
    const out = [], seen = new Set();
    const put = (x, y, z, rgb) => {
      const k = `${x},${y},${z}`;
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ part: 0, x, y, z, rgb });
    };
    // the torn lip: a ragged red ring round the opening
    for (const [x, z] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, 1], [1, -1]]) put(x, 0, z, (x + z) % 2 ? RAW : LIP);
    // a tube along `path` (points, part cells), swelling every third step
    // into a segment two wide, its colour banded gut, dark and sheen
    const tube = (path, lean) => {
      path.forEach(([x, y, z], i) => {
        const rgb = i % 5 === 0 ? SHEEN : i % 2 ? DARK : GUT;
        put(x, y, z, rgb);
        if (i % 3 === 1) put(x + lean, y, z, GUT);
        if (i % 3 === 2) put(x, y, z + 1, i % 6 === 2 ? SHEEN : DARK);
        if (i % 7 === 4) put(x, y - 1, z - 1, RAW); // (a smear of blood on it)
      });
    };
    const path = (n, f) => Array.from({ length: n }, (_, i) => f(i).map(Math.round));
    // the long loop: down, out, a coil at the bottom, and back up a way
    tube(path(16, (i) => [Math.sin(i * 0.45) * 1.5, -i, Math.sin(i * 0.25) * 1.2]), 1);
    tube(path(10, (i) => { const a = (i / 10) * Math.PI * 1.6; return [2 * Math.cos(a), -16 - 2 * Math.sin(a), 1 + Math.sin(a)]; }), -1);
    tube(path(8, (i) => [2 + Math.sin(i * 0.6), -14 + i, 1.5 + i * 0.15]), 1);
    // the shorter loop beside it, hanging forward
    tube(path(9, (i) => [-2 + Math.cos(i * 0.5), -1 - i, 1 + i * 0.25]), -1);
    tube(path(6, (i) => [-2 - Math.sin(i * 0.5) * 1.5, -10 + i * 0.6, 3 + i * 0.3]), -1);
    // (Ed: "various red and purple" organs) a purple lobe of liver caught
    // in the loops, and a plum lump of spleen at the lip
    for (let x = -3; x <= -1; x++) for (let y = -6; y <= -4; y++) for (let z = 0; z <= 1; z++) if ((x + y + z) % 3) put(x - 1, y, z + 2, (x + y) % 2 ? PURPLE : PLUM);
    for (const [x, y, z] of [[1, -1, 1], [2, -1, 1], [1, -2, 1], [2, -2, 2]]) put(x, y, z, PLUM);
    return out;
  }

  // (expressive gibs, Ed 2026-12-17: "visualize some strands of muscle
  // from each limb") Strands of torn muscle hanging from a cut-off face:
  // a fringe of red fibres of uneven length, darker at their tips, with
  // a few pale threads of tendon among them; their origin at the top.
  const MUSCLE = [150, 30, 32], DEEP = [96, 14, 18], TENDON = [214, 196, 168];
  function strandsModel() {
    const out = [];
    const put = (x, y, z, rgb) => out.push({ part: 0, x, y, z, rgb });
    const fibres = [[-2, -1, 6, 0], [0, -2, 9, 0], [2, 0, 5, 1], [-1, 2, 8, 0], [1, 1, 4, 0], [0, 0, 7, 0], [-2, 1, 3, 1], [2, -2, 6, 0], [1, -1, 10, 0]];
    for (const [x, z, n, tendon] of fibres) {
      for (let i = 0; i < n; i++) {
        const lean = Math.round(Math.sin(i * 0.7 + x) * 0.8);
        put(x + lean, -i, z, tendon ? (i < n - 1 ? TENDON : DEEP) : i >= n - 2 ? DEEP : i % 3 === 1 ? RAW : MUSCLE);
      }
    }
    return out;
  }

  // (Ed: "when the head is injured and opened up in a dramatic way, brain
  // could spill out") A lump of brain, folded grey-pink, sagging out of
  // the wound with a strand drooping below it.
  const BRAIN = [190, 150, 148], FOLD = [140, 98, 100];
  function brainModel() {
    const out = [];
    const put = (x, y, z, rgb) => out.push({ part: 0, x, y, z, rgb });
    for (let x = -2; x <= 2; x++) for (let y = -3; y <= 0; y++) for (let z = -1; z <= 1; z++) {
      if (x * x / 5 + (y + 1.5) * (y + 1.5) / 3 + z * z / 2 > 1.1) continue;
      put(x, y, z, (x + 2 * y + z) % 3 === 0 ? FOLD : BRAIN);
    }
    for (let i = 0; i < 5; i++) put(Math.round(Math.sin(i) * 0.6), -4 - i, 0, i === 4 ? RAW : i % 2 ? FOLD : BRAIN);
    return out;
  }

  // The matrix of a spilled loop at time `t` (s), phase `phase`, k-th of
  // its body's spills: hanging straight down, swinging a little about its
  // top (two slow swings, apart), turned `k` steps about the up axis so
  // a body's loops do not lie in one another. Writes the rotation of
  // `m` (column-major 4×4) and its last row; the caller sets the place.
  function swing(m, t, phase, k) {
    const a = 0.22 * Math.sin(t * 1.9 + phase), b = 0.16 * Math.sin(t * 1.3 + phase * 1.7), c = k * 1.25;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
    // R = Ry(c) · Rx(b) · Rz(a), by columns
    const cols = [[ca, cb * sa, sb * sa], [-sa, cb * ca, sb * ca], [0, -sb, cb]];
    m.fill(0);
    for (let j = 0; j < 3; j++) {
      const [x, y, z] = cols[j];
      m[4 * j] = cc * x + sc * z; m[4 * j + 1] = y; m[4 * j + 2] = -sc * x + cc * z;
    }
    m[15] = 1;
    return m;
  }

  // Body `body`'s spilled wounds, from Net's wounds.
  const spills = (wounds, body) => wounds.filter((w) => w.body === body && w.spilled);

  return { create, take, retching, breathless, spillModel, strandsModel, brainModel, swing, spills, retchMs };
})();
