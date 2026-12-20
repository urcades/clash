// Far chunks drawn more simply (level of detail, for the Tower's 9 km
// view). Two pure helpers the renderer uses; neither touches WebGL.
//
//   Lod.split(meshes, size) → pieces: each of Place.mesh's chunks cut into
//     cubes `size` mm a side (a face crossing a cube's wall cut there, its
//     uv carried on so a pattern runs on unbroken). A piece is a mesh as
//     Place.mesh's ({ key, pos, uv, info, block, index, faces }) plus its
//     cube `box` (mm: x0 y0 z0 x1 y1 z1). The Tower's chunks are 64 m
//     columns 3.9 km tall: cut, the far part of a column can be drawn
//     simply while its foot, next to you, is drawn whole.
//
//   Lod.coarse(b, box, ground, cell, index, size) → a mesh of cube `box` made
//     again from cells `cell` mm a side: a cell is solid where the place's
//     blocks fill most of it, or where they run right across it (a wall or
//     floor thinner than the cell is kept, thickened to it; a post or a
//     carving's small boxes go). Faces between a solid cell and an empty
//     one, of one material, merged into the biggest rectangles. The ground
//     columns' faces are kept as they were (`ground`: Lod.ground(piece),
//     they are few and big). `index`: Lod.index(b, size), the blocks in
//     each cube.
//
// Faces drawn simply carry block number b.count (as the grates do): no
// block, no paint.
window.Lod = (() => {
  // Both the worker and the page must use the same partition. Small places
  // keep their original chunks. In the Tower each column becomes 64 m cubes.
  function cubeSize(b) {
    const f = b.field;
    return Math.max(f[3] - f[0], f[5] - f[2]) > 256 ? 64000 : 0;
  }

  // which cube a coordinate (mm) is in
  const cubeOf = (v, size) => Math.floor(v / size);

  // A chunk packed for upload (Place.pack's, from the place's worker) as
  // Place.mesh's arrays again.
  function unpack(m) {
    if (!m.data) return m;
    const n = m.data.byteLength / 28, f = new Float32Array(m.data), u = new Uint16Array(m.data), b8 = new Uint8Array(m.data), w = new Uint32Array(m.data);
    const pos = new Float32Array(3 * n), uv = new Uint16Array(4 * n), info = new Uint8Array(4 * n), block = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) pos[3 * i + k] = f[7 * i + k];
      for (let k = 0; k < 4; k++) { uv[4 * i + k] = u[14 * i + 6 + k]; info[4 * i + k] = b8[28 * i + 20 + k]; }
      block[i] = w[7 * i + 6];
    }
    return { key: m.key, pos, uv, info, block, index: m.index, faces: m.faces };
  }

  // ---- split ----
  function split(meshes, size) {
    const out = [];
    const C = new Int32Array(12); // a face's corners, mm
    for (const packed of meshes) {
      const m = unpack(packed);
      // first: each face's cubes (most lie in one), counted per cube
      const pieces = new Map(), parts = [];
      let lastKey = -1, last = null;
      for (let q = 0; q < m.faces; q++) {
        const v = 4 * q, normal = m.info[4 * v], k = normal >> 1;
        const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (let i = 0; i < 4; i++) {
          const cu = Math.round(m.pos[3 * (v + i) + ua] * 1000), cv = Math.round(m.pos[3 * (v + i) + va] * 1000);
          if (cu < u0) u0 = cu; if (cu > u1) u1 = cu;
          if (cv < v0) v0 = cv; if (cv > v1) v1 = cv;
        }
        const plane = Math.round(m.pos[3 * v + k] * 1000);
        // the cube its plane lies in: a face on a cube's wall belongs to
        // the cube it is the outside of (+ side: the one below)
        const ck = normal & 1 ? cubeOf(plane, size) : cubeOf(plane - 1, size);
        const cu0 = cubeOf(u0, size), cu1 = cubeOf(u1 - 1, size), cv0 = cubeOf(v0, size), cv1 = cubeOf(v1 - 1, size);
        for (let iu = cu0; iu <= cu1; iu++) for (let iv = cv0; iv <= cv1; iv++) {
          const cube = [0, 0, 0];
          cube[k] = ck; cube[ua] = iu; cube[va] = iv;
          const key = ((cube[0] + 2048) * 4096 + cube[1] + 2048) * 4096 + cube[2] + 2048;
          let p = key === lastKey ? last : pieces.get(key);
          if (!p) pieces.set(key, (p = { cube, faces: 0, at: 0 }));
          lastKey = key; last = p;
          p.faces++;
          parts.push(q, p, Math.max(u0, iu * size), Math.min(u1, (iu + 1) * size), Math.max(v0, iv * size), Math.min(v1, (iv + 1) * size));
        }
      }
      for (const p of pieces.values()) {
        const n = p.faces, [cx, cy, cz] = p.cube;
        p.mesh = { key: m.key, box: [cx * size, cy * size, cz * size, (cx + 1) * size, (cy + 1) * size, (cz + 1) * size],
          pos: new Float32Array(12 * n), uv: new Uint16Array(16 * n), info: new Uint8Array(16 * n), block: new Uint32Array(4 * n), index: m.index === null ? null : quads(n), faces: n };
      }
      // then each face (or its part in a cube) copied into its piece
      for (let j = 0; j < parts.length; j += 6) {
        const q = parts[j], p = parts[j + 1], a0 = parts[j + 2], a1 = parts[j + 3], b0 = parts[j + 4], b1 = parts[j + 5];
        const v = 4 * q, k = m.info[4 * v] >> 1, ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1, d = p.mesh, w = 4 * p.at++;
        for (let i = 0; i < 12; i++) C[i] = Math.round(m.pos[3 * v + i] * 1000);
        let u0 = Infinity, v0 = Infinity;
        for (let i = 0; i < 4; i++) { u0 = Math.min(u0, C[3 * i + ua]); v0 = Math.min(v0, C[3 * i + va]); }
        for (let i = 0; i < 4; i++) {
          const ou = C[3 * i + ua], ov = C[3 * i + va], cu = ou === u0 ? a0 : a1, cv = ov === v0 ? b0 : b1;
          const s = v + i, t = w + i;
          d.pos[3 * t + k] = m.pos[3 * s + k];
          d.pos[3 * t + ua] = cu / 1000;
          d.pos[3 * t + va] = cv / 1000;
          // (u, v within the block's face moved with the corner)
          d.uv[4 * t] = m.uv[4 * s] + (cu - ou);
          d.uv[4 * t + 1] = m.uv[4 * s + 1] + (cv - ov);
          d.uv[4 * t + 2] = m.uv[4 * s + 2];
          d.uv[4 * t + 3] = m.uv[4 * s + 3];
          for (let c = 0; c < 4; c++) d.info[4 * t + c] = m.info[4 * s + c];
          d.block[t] = m.block[s];
        }
      }
      if (!pieces.size) out.push({ ...m, box: null }); // (an empty chunk: its old faces go)
      for (const p of pieces.values()) out.push(p.mesh);
    }
    return out;
  }
  function quads(n) {
    const index = new Uint32Array(6 * n);
    for (let q = 0; q < n; q++) index.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q, 4 * q + 2, 4 * q + 3], 6 * q);
    return index;
  }

  // ---- the blocks by cube ----
  // Map "cx,cy,cz" → block numbers (parts only, not the ground) overlapping it.
  function index(b, size) {
    const out = new Map(), B = b.blocks;
    for (let id = b.groundCount; id < b.count; id++) {
      const o = 7 * id;
      const x0 = cubeOf(B[o], size), x1 = cubeOf(B[o + 3] - 1, size);
      const y0 = cubeOf(B[o + 1], size), y1 = cubeOf(B[o + 4] - 1, size);
      const z0 = cubeOf(B[o + 2], size), z1 = cubeOf(B[o + 5] - 1, size);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        const k = `${x},${y},${z}`;
        let l = out.get(k);
        if (!l) out.set(k, (l = []));
        l.push(id);
      }
    }
    return out;
  }

  // ---- coarse ----
  // A cell is solid when the blocks fill FILL of it, or cover ACROSS of
  // its cross-section on some axis (a wall, a floor).
  // OUTER: the share of a cell's face a block must cover to be what that
  // side shows
  const FILL = 0.4, ACROSS = 0.7, OUTER = 0.25;
  let scratch = null, seen = new Uint32Array(0), stamp = 0;
  function coarse(b, box, ground, cell, idx, size) {
    const n = Math.round((box[3] - box[0]) / cell), N = n + 2; // (a cell's margin all round: the neighbours' cells, so a face against a solid one is not drawn)
    const cells = N * N * N;
    // (scratch kept between calls: one cube after another, no garbage)
    if (!scratch || scratch.cells < cells) scratch = { cells, vol: new Float32Array(cells), across: new Float32Array(3 * cells), most: new Float32Array(cells), mat: new Uint8Array(cells), solid: new Uint8Array(cells), out: new Float32Array(6 * cells), outMat: new Uint8Array(6 * cells) };
    const { vol, across, most, mat, solid, out: outer, outMat } = scratch;
    vol.fill(0, 0, cells); across.fill(0, 0, 3 * cells); most.fill(0, 0, cells); solid.fill(0, 0, cells); outer.fill(-Infinity, 0, 6 * cells); outMat.fill(0, 0, 6 * cells);
    let touched = 0;
    const lo = [box[0] - cell, box[1] - cell, box[2] - cell], hi = [box[3] + cell, box[4] + cell, box[5] + cell];
    const c3 = cell * cell * cell, c2 = cell * cell, B = b.blocks, GONE = window.Place.GONE;
    // the blocks of this cube and its neighbours (the margin)
    stamp++;
    if (seen.length < b.count) seen = new Uint32Array(b.count);
    const [cx, cy, cz] = [0, 1, 2].map((k) => cubeOf(box[k], size));
    const ol = [[], [], []]; // per axis: [cell index, overlap mm] pairs
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const id of idx.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
        if (seen[id] === stamp) continue;
        seen[id] = stamp;
        if (b.level[id] >= GONE || b.drop[id]) continue;
        if (b.mechOf && b.mechOf[id] >= 0 && !b.mechLoose[b.mechOf[id]]) continue; // (drawn moving, by itself)
        const o = 7 * id;
        let out = false;
        for (let k = 0; k < 3 && !out; k++) {
          const a = Math.max(B[o + k], lo[k]), z = Math.min(B[o + 3 + k], hi[k]);
          if (z <= a) { out = true; break; }
          const list = ol[k];
          list.length = 0;
          for (let i = Math.floor((a - lo[k]) / cell); i * cell + lo[k] < z; i++) {
            const s = Math.max(a, lo[k] + i * cell), e = Math.min(z, lo[k] + (i + 1) * cell);
            if (e > s) list.push(i, e - s);
          }
        }
        if (out) continue;
        const m = B[o + 6];
        touched++;
        const X = ol[0], Y = ol[1], Z = ol[2];
        for (let a = 0; a < X.length; a += 2) for (let c = 0; c < Y.length; c += 2) for (let d = 0; d < Z.length; d += 2) {
          const i = (X[a] * N + Y[c]) * N + Z[d], ox = X[a + 1], oy = Y[c + 1], oz = Z[d + 1], v = (ox * oy * oz) / c3;
          vol[i] += v;
          across[3 * i] += (oy * oz) / c2;
          across[3 * i + 1] += (ox * oz) / c2;
          across[3 * i + 2] += (ox * oy) / c2;
          if (v > most[i]) { most[i] = v; mat[i] = m; }
          // (what each side shows: the block reaching out farthest that
          // way over a good share of the cell's face, a roof's tiles over
          // the plaster under them)
          for (let k = 0; k < 3; k++) {
            const share = k === 0 ? oy * oz : k === 1 ? ox * oz : ox * oy;
            if (share < OUTER * c2) continue;
            const hiK = Math.min(B[o + 3 + k], hi[k]), loK = Math.max(B[o + k], lo[k]), j = 6 * i + 2 * k;
            if (hiK > outer[j]) { outer[j] = hiK; outMat[j] = m + 1; }
            if (-loK > outer[j + 1]) { outer[j + 1] = -loK; outMat[j + 1] = m + 1; }
          }
        }
      }
    }
    // (solid: material + 1, or 0)
    for (let i = 0; touched && i < cells; i++) {
      if (vol[i] >= FILL || across[3 * i] >= ACROSS || across[3 * i + 1] >= ACROSS || across[3 * i + 2] >= ACROSS) solid[i] = mat[i] + 1;
    }
    const pos = [], uv = [], info = [], block = [];
    let faces = 0;
    // Keep ground first. Render.lodChunks draws this prefix alone when
    // another visible piece already submitted the cube's coarse cells.
    if (ground) {
      for (let i = 0; i < 4 * ground.faces; i++) {
        pos.push(ground.pos[3 * i], ground.pos[3 * i + 1], ground.pos[3 * i + 2]);
        uv.push(ground.uv[4 * i], ground.uv[4 * i + 1], ground.uv[4 * i + 2], ground.uv[4 * i + 3]);
        info.push(ground.info[4 * i], ground.info[4 * i + 1], ground.info[4 * i + 2], ground.info[4 * i + 3]);
        block.push(ground.block[i]);
      }
      faces += ground.faces;
    }
    // the cells' faces, slice by slice, merged (greedy)
    const mask = new Int16Array(n * n), hash = window.Place.hash, stride = [N * N, N, 1];
    for (let k = 0; touched && k < 3; k++) {
      const ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1, sk = stride[k], su = stride[ua], sv = stride[va];
      for (const side of [1, -1]) {
        const normal = k * 2 + (side > 0 ? 0 : 1), flip = k === 2 ? side < 0 : side > 0, off = side * sk;
        for (let s = 1; s <= n; s++) {
          // mask[u * n + v]: the material + 1 of a face here, or 0
          let any = false;
          for (let u = 0; u < n; u++) {
            let i = s * sk + (u + 1) * su + sv;
            for (let v = 0; v < n; v++, i += sv) {
              const m = solid[i], f = m && !solid[i + off] ? outMat[6 * i + normal] || m : 0;
              mask[u * n + v] = f;
              if (f) any = true;
            }
          }
          if (!any) continue;
          const plane = lo[k] + (side > 0 ? s + 1 : s) * cell;
          for (let u = 0; u < n; u++) {
            for (let v = 0; v < n; ) {
              const m = mask[u * n + v];
              if (!m) { v++; continue; }
              let h = 1;
              while (v + h < n && mask[u * n + v + h] === m) h++;
              let w = 1;
              grow: while (u + w < n) {
                for (let j = 0; j < h; j++) if (mask[(u + w) * n + v + j] !== m) break grow;
                w++;
              }
              for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) mask[(u + i) * n + v + j] = 0;
              const fu0 = lo[ua] + (u + 1) * cell, fu1 = fu0 + w * cell, fv0 = lo[va] + (v + 1) * cell, fv1 = fv0 + h * cell;
              let corners = [[fu0, fv0], [fu1, fv0], [fu1, fv1], [fu0, fv1]];
              if (flip) corners = corners.reverse();
              const shade = hash(fu0, fv0, 97 + normal) & 255;
              for (const [cu, cv] of corners) {
                const p = [0, 0, 0];
                p[k] = plane; p[ua] = cu; p[va] = cv;
                pos.push(p[0] / 1000, p[1] / 1000, p[2] / 1000);
                uv.push(cu - fu0, cv - fv0, fu1 - fu0, fv1 - fv0);
                info.push(normal, m - 1, shade, 0);
                block.push(b.count);
              }
              faces++;
              v += h;
            }
          }
        }
      }
    }
    return { box, pos: Float32Array.from(pos), uv: Uint16Array.from(uv), info: Uint8Array.from(info), block: Uint32Array.from(block), index: quads(faces), faces };
  }

  // A piece's ground faces alone (blocks under `groundCount`), kept for
  // Lod.coarse once the piece's own arrays are gone; null if none.
  function ground(piece, groundCount) {
    let n = 0;
    for (let q = 0; q < piece.faces; q++) if (piece.block[4 * q] < groundCount) n++;
    if (!n) return null;
    const g = { pos: new Float32Array(12 * n), uv: new Uint16Array(16 * n), info: new Uint8Array(16 * n), block: new Uint32Array(4 * n), faces: n };
    let j = 0;
    for (let q = 0; q < piece.faces; q++) {
      if (piece.block[4 * q] >= groundCount) continue;
      g.pos.set(piece.pos.subarray(12 * q, 12 * q + 12), 12 * j);
      g.uv.set(piece.uv.subarray(16 * q, 16 * q + 16), 16 * j);
      g.info.set(piece.info.subarray(16 * q, 16 * q + 16), 16 * j);
      g.block.set(piece.block.subarray(4 * q, 4 * q + 4), 4 * j);
      j++;
    }
    return g;
  }

  return { cubeSize, split, index, coarse, ground };
})();
