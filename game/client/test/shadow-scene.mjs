// Exercise the renderer's actual shadow passes without a GPU. Record static
// submissions per viewport and depth copies. No rasterization or timing.
export function shadowScene(chunks) {
  const draws = [], copies = [];
  let view, vao;
  const noop = () => {};
  const gl = new Proxy({
    viewport(x, y, w) { view = x / w; },
    bindVertexArray(id) { vao = id; },
    drawElements(mode, count) { draws.push({ view, vao, triangles: count / 3 }); },
    blitFramebuffer(...rect) { copies.push(rect.slice(0, 4)); },
  }, { get: (target, key) => target[key] ?? noop });
  const r = {
    gl, arena: { version: 0, chunks, falling: [], moving: [] }, bodies: new Map(),
    shadow: { place: {}, voxel: {}, live: {}, still: {}, keys: [], vp: new Float32Array(32), info: [] },
    cube: { slots: [{}], frame: 0, still: {}, live: {} }, flames: { cast: [] },
  };
  return { r, draws, copies };
}
