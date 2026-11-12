// Voxel sets: the voxels of one body, keyed by part and signed 8-bit grid
// coordinates, and the filter that keeps only those a camera could see.
window.Voxels = (() => {
  // Tissue index (0 Skin ... 9 Armor) to [r, g, b].
  const COLORS = [
    [222, 184, 150], [240, 220, 130], [170, 50, 50], [240, 238, 225], [250, 230, 60],
    [230, 160, 180], [120, 10, 20], [220, 130, 140], [150, 100, 70], [140, 145, 155],
  ];
  const CRUSHED = 1;
  const NEIGHBOURS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

  const key = (part, x, y, z) => `${part},${x},${y},${z}`;
  const create = () => ({ voxels: new Map(), dirty: false });

  function put(set, part, x, y, z, tissue, state) {
    set.voxels.set(key(part, x, y, z), { part, x, y, z, tissue, state });
    set.dirty = true;
  }

  function remove(set, part, x, y, z) {
    set.voxels.delete(key(part, x, y, z));
    set.dirty = true;
  }

  // Voxels with a missing face-neighbour in their own part; clears `dirty`.
  function exposed(set) {
    const shown = [];
    for (const v of set.voxels.values()) {
      if (NEIGHBOURS.some(([dx, dy, dz]) => !set.voxels.has(key(v.part, v.x + dx, v.y + dy, v.z + dz)))) shown.push(v);
    }
    const parts = new Uint8Array(shown.length);
    const positions = new Int8Array(3 * shown.length);
    const colors = new Uint8Array(3 * shown.length);
    shown.forEach((v, i) => {
      parts[i] = v.part;
      positions.set([v.x, v.y, v.z], 3 * i);
      const rgb = COLORS[v.tissue] || COLORS[0];
      colors.set(v.state === CRUSHED ? rgb.map((c) => c >> 1) : rgb, 3 * i);
    });
    set.dirty = false;
    return { count: shown.length, parts, positions, colors };
  }

  return { create, put, remove, exposed, COLORS };
})();
