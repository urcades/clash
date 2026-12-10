// (performance pass, slice 5) A body dressed in its armour, kept: main.js's
// dressSet (the armour's cells colour the body's voxels where they lie on
// it; those beside it, within two cells along an axis, make its shell),
// worked out again only for the cells by voxels the body gained, lost or
// had replaced since (its set's `log`, kept by Voxels.put and remove), and
// whole when what it wears changed. The same body voxels coloured, the same
// shell voxel for voxel in the same order, as dressSet gives.
window.Dressing = (() => {
  const STEPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const HIDDEN = 0, ON = 1, BESIDE = 2;
  // A memo of one body's dressing (kept with its set).
  const create = () => ({ items: null, cells: [], keys: null, state: null, byKey: null, shell: null, stats: { dressed: 0, whole: 0, redone: 0, kept: 0 } });

  // dressSet's `near`: whether a voxel of `set` lies one or two cells from
  // cell c along an axis (Voxels.key throws where dressSet's would)
  function near(set, c) {
    for (const [a, b, d] of STEPS) {
      for (const k of [1, 2]) if (set.voxels.has(Voxels.key(c.part, c.x + a * k, c.y + b * k, c.z + d * k))) return true;
    }
    return false;
  }
  function stateOf(set, c, k) {
    return set.voxels.has(k) ? ON : near(set, c) ? BESIDE : HIDDEN;
  }
  function shellOf(memo) {
    const shell = Voxels.create();
    for (let j = 0; j < memo.cells.length; j++) {
      if (memo.state[j] !== BESIDE) continue;
      const c = memo.cells[j];
      Voxels.put(shell, c.part, c.x, c.y, c.z, 0, 0, c.rgb);
    }
    // the last shell's voxel objects kept where a voxel is as it was (the
    // same key, colour and all), in place: the shell's own surface memo
    // (Voxels.cache) knows a voxel by its object, so only the voxels that
    // changed are new to it
    const last = memo.shell;
    if (last) for (const [k, v] of shell.voxels) {
      const o = last.voxels.get(k);
      if (o && o.tissue === v.tissue && o.state === v.state && o.mark === v.mark && (o.rgb === v.rgb || (o.rgb && v.rgb && o.rgb[0] === v.rgb[0] && o.rgb[1] === v.rgb[1] && o.rgb[2] === v.rgb[2]))) shell.voxels.set(k, o);
    }
    return shell.voxels.size ? shell : null;
  }

  // Dresses body set `set` in `items` (the worn items' known cells, each
  // { cells }, in the order it wears them; an unknown item left out) as
  // dressSet does, and returns { shell (a voxel set or null), changed
  // (whether the shell is not the one returned last time) }.
  function dress(memo, set, items) {
    memo.stats.dressed++;
    const same = memo.items && set.log && memo.set === set && memo.items.length === items.length && memo.items.every((it, n) => it === items[n]);
    if (!same) return whole(memo, set, items);
    const log = set.log;
    if (!log.length) { memo.stats.kept++; return { shell: memo.shell, changed: false }; }
    // the cells at a key the body changed, or one or two cells from it
    const touched = new Set();
    for (const k of log) {
      const z = (k % 256) - 128, y = (Math.floor(k / 256) % 256) - 128, x = (Math.floor(k / 65536) % 256) - 128, part = Math.floor(k / 16777216);
      const at = (dx, dy, dz) => {
        const cx = x + dx, cy = y + dy, cz = z + dz;
        if (cx < -128 || cx > 127 || cy < -128 || cy > 127 || cz < -128 || cz > 127) return;
        const js = memo.byKey.get(((part * 256 + cx + 128) * 256 + cy + 128) * 256 + cz + 128);
        if (js) for (const j of js) touched.add(j);
      };
      at(0, 0, 0);
      for (const [a, b, d] of STEPS) for (const s of [1, 2]) at(-a * s, -b * s, -d * s);
    }
    log.length = 0;
    const order = Array.from(touched).sort((a, b) => a - b);
    let moved = false;
    for (const j of order) {
      const c = memo.cells[j], k = memo.keys[j], st = stateOf(set, c, k);
      if (st !== memo.state[j]) { memo.state[j] = st; moved = true; }
      if (st === ON) set.voxels.get(k).rgb = c.rgb; // (in order: the last item's colour wins)
    }
    memo.stats.redone += order.length;
    if (!moved) return { shell: memo.shell, changed: false };
    set.armourKeys = [];
    for (let j = 0; j < memo.cells.length; j++) if (memo.state[j] === ON) set.armourKeys.push(memo.keys[j]);
    memo.shell = shellOf(memo);
    return { shell: memo.shell, changed: true };
  }

  // dressSet as it was, remembering each cell's state.
  function whole(memo, set, items) {
    memo.stats.whole++;
    if (set.armourKeys) for (const k of set.armourKeys) { const v = set.voxels.get(k); if (v) delete v.rgb; }
    set.armourKeys = [];
    set.log = [];
    const cells = [];
    for (const it of items) for (const c of it.cells) cells.push(c);
    const keys = new Float64Array(cells.length), state = new Uint8Array(cells.length), byKey = new Map();
    const shell = Voxels.create();
    for (let j = 0; j < cells.length; j++) {
      const c = cells[j], k = Voxels.key(c.part, c.x, c.y, c.z), v = set.voxels.get(k);
      keys[j] = k;
      if (v) { v.rgb = c.rgb; set.armourKeys.push(k); state[j] = ON; } else if (near(set, c)) { Voxels.put(shell, c.part, c.x, c.y, c.z, 0, 0, c.rgb); state[j] = BESIDE; }
      const js = byKey.get(k);
      if (js) js.push(j); else byKey.set(k, [j]);
    }
    Object.assign(memo, { set, items: items.slice(), cells, keys, state, byKey, shell: shell.voxels.size ? shell : null });
    return { shell: memo.shell, changed: true };
  }

  // Whether `set` is dressed in `items` and `shell` is its shell as
  // dressSet would make them now (for the live check): each armour cell on
  // the body coloured by the last item's cell there, the shell's voxels
  // the same in the same order.
  function check(set, items, shell) {
    const want = new Map(), beside = Voxels.create();
    for (const it of items) for (const c of it.cells) {
      const k = Voxels.key(c.part, c.x, c.y, c.z);
      if (set.voxels.has(k)) want.set(k, c.rgb);
      else if (near(set, c)) Voxels.put(beside, c.part, c.x, c.y, c.z, 0, 0, c.rgb);
    }
    for (const [k, rgb] of want) if (set.voxels.get(k).rgb !== rgb) return false;
    const a = shell ? Array.from(shell.voxels) : [], b = Array.from(beside.voxels);
    return a.length === b.length && a.every(([k, v], n) => k === b[n][0] && v.rgb === b[n][1].rgb && v.tissue === 0 && v.state === 0 && v.mark === 0);
  }

  return { create, dress, check };
})();
