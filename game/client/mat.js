// 4x4 matrices, column-major Float32Array(16): element (row r, column c) is
// m[c * 4 + r]. Right-handed, y up; rotations are right-handed about their
// axis. `multiply(a, b)` is a * b (b applies first).
window.Mat = (() => {
  const identity = () => {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  };

  function multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  }

  function translate(x, y, z) {
    const m = identity();
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  }

  function rotateX(a) {
    const m = identity(), c = Math.cos(a), s = Math.sin(a);
    m[5] = c; m[6] = s; m[9] = -s; m[10] = c;
    return m;
  }

  function rotateY(a) {
    const m = identity(), c = Math.cos(a), s = Math.sin(a);
    m[0] = c; m[2] = -s; m[8] = s; m[10] = c;
    return m;
  }

  function rotateZ(a) {
    const m = identity(), c = Math.cos(a), s = Math.sin(a);
    m[0] = c; m[1] = s; m[4] = -s; m[5] = c;
    return m;
  }

  // Maps the view frustum to clip space with z in [-1, 1] (WebGL).
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  }

  // View matrix looking from `eye` at `target`, camera looking down -z.
  function lookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    const zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    const m = identity();
    m[0] = xx; m[4] = xy; m[8] = xz;
    m[1] = yx; m[5] = yy; m[9] = yz;
    m[2] = zx; m[6] = zy; m[10] = zz;
    m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    return m;
  }

  // Applies `m` to a point [x, y, z], dividing by w.
  function transformPoint(m, p) {
    const x = p[0], y = p[1], z = p[2];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
    ];
  }

  // General 4x4 inverse (cofactor expansion); null when singular.
  function invert(m) {
    const a = m, o = new Float32Array(16);
    const s0 = a[0] * a[5] - a[4] * a[1], s1 = a[0] * a[9] - a[8] * a[1];
    const s2 = a[0] * a[13] - a[12] * a[1], s3 = a[4] * a[9] - a[8] * a[5];
    const s4 = a[4] * a[13] - a[12] * a[5], s5 = a[8] * a[13] - a[12] * a[9];
    const c5 = a[10] * a[15] - a[14] * a[11], c4 = a[6] * a[15] - a[14] * a[7];
    const c3 = a[6] * a[11] - a[10] * a[7], c2 = a[2] * a[15] - a[14] * a[3];
    const c1 = a[2] * a[11] - a[10] * a[3], c0 = a[2] * a[7] - a[6] * a[3];
    const det = s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0;
    if (!det || !Number.isFinite(det)) return null;
    const d = 1 / det;
    o[0] = (a[5] * c5 - a[9] * c4 + a[13] * c3) * d;
    o[1] = (-a[1] * c5 + a[9] * c2 - a[13] * c1) * d;
    o[2] = (a[1] * c4 - a[5] * c2 + a[13] * c0) * d;
    o[3] = (-a[1] * c3 + a[5] * c1 - a[9] * c0) * d;
    o[4] = (-a[4] * c5 + a[8] * c4 - a[12] * c3) * d;
    o[5] = (a[0] * c5 - a[8] * c2 + a[12] * c1) * d;
    o[6] = (-a[0] * c4 + a[4] * c2 - a[12] * c0) * d;
    o[7] = (a[0] * c3 - a[4] * c1 + a[8] * c0) * d;
    o[8] = (a[7] * s5 - a[11] * s4 + a[15] * s3) * d;
    o[9] = (-a[3] * s5 + a[11] * s2 - a[15] * s1) * d;
    o[10] = (a[3] * s4 - a[7] * s2 + a[15] * s0) * d;
    o[11] = (-a[3] * s3 + a[7] * s1 - a[11] * s0) * d;
    o[12] = (-a[6] * s5 + a[10] * s4 - a[14] * s3) * d;
    o[13] = (a[2] * s5 - a[10] * s2 + a[14] * s1) * d;
    o[14] = (-a[2] * s4 + a[6] * s2 - a[14] * s0) * d;
    o[15] = (a[2] * s3 - a[6] * s1 + a[10] * s0) * d;
    return o;
  }

  return { identity, multiply, translate, rotateX, rotateY, rotateZ, perspective, lookAt, transformPoint, invert };
})();
