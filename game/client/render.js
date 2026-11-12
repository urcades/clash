// WebGL2 renderer: the walled arena and one instanced draw per voxel body.
// It draws what it is given and knows nothing of the game.
//
// `setBody(r, id, exposed)` uploads a body's instances (`Voxels.exposed`:
// parts Uint8Array, positions Int8Array × 3, colors Uint8Array × 3, normals
// Int8Array × 3 (smooth, ×127, part rest frame), ao Uint8Array, and the skin:
// bones, bones2 and weights Uint8Array).
// `draw(r, frame)`: frame is `{ view, proj, bodies: [{ id, bones, rest, hide }] }`,
// `bones` up to 18 column-major mat4s (Float32Array(16 × 18): the 16 parts,
// then the two shins), `rest` each bone frame's rest-pose origin in the body
// (Float32Array(3 × 18), metres, from Rig.rest) and `hide` a Set of part
// indices not to draw. Bodies with no instances uploaded are skipped.
// A rigid body (the sword) has every voxel on bone 0 with weight 0: it may
// pass a single matrix as `bones` and a single origin as `rest`; only the
// matrices given are set, and the others are never read.
window.Render = (() => {
  const DEFAULT_VOXEL = 0.025; // metres per voxel until the server says otherwise
  const ARENA_HALF = 12, WALL_HEIGHT = 4;
  const BONES = 18;

  const VOXEL_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in uint aPart;
layout(location = 3) in vec3 aCell;
layout(location = 4) in vec3 aColor;
layout(location = 5) in vec3 aSmooth;
layout(location = 6) in float aAo;
layout(location = 7) in uint aBone;
layout(location = 8) in uint aBone2;
layout(location = 9) in float aWeight;
uniform mat4 uViewProj;
uniform mat4 uBones[${BONES}];
uniform vec3 uRest[${BONES}];
uniform uint uHide;
uniform float uVoxel;
out vec3 vNormal;
out vec3 vSmooth;
out vec3 vColor;
out float vAo;
void main() {
  uint part = min(aPart, 15u);
  vColor = aColor;
  vAo = aAo;
  if (((uHide >> part) & 1u) != 0u) {
    vNormal = vec3(0.0, 1.0, 0.0);
    vSmooth = vec3(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // Soft skinning: where each of the two bones puts the voxel, blended by
  // the weight. The cell is in the first bone's frame, so it is moved into
  // the second's (by the difference of their rest origins) before that
  // bone transforms it; at rest both give the same point. Normals turn by
  // the blend of the two rotations (not quite a rotation near a joint;
  // the fragment shader normalises).
  uint i1 = min(aBone, ${BONES - 1}u), i2 = min(aBone2, ${BONES - 1}u);
  float w = aWeight;
  vec3 local = (aCell + aCorner) * uVoxel;
  vec4 p = uBones[i1] * vec4(local, 1.0) * (1.0 - w) + uBones[i2] * vec4(local + uRest[i1] - uRest[i2], 1.0) * w;
  mat3 turn = mat3(uBones[i1]) * (1.0 - w) + mat3(uBones[i2]) * w;
  vNormal = turn * aNormal;
  vSmooth = turn * aSmooth;
  gl_Position = uViewProj * p;
}`;

  // Light follows the sculpted surface: the smooth normal (from occupancy)
  // carries three quarters of the weight, the cube face one quarter so the
  // voxels stay faintly readable. Half-Lambert diffuse, darkened in creases
  // by the per-voxel ambient occlusion. A zero smooth normal (no clear
  // outside) leaves the face normal alone.
  const VOXEL_FS = `#version 300 es
precision mediump float;
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vColor;
in float vAo;
out vec4 outColor;
void main() {
  vec3 light = normalize(vec3(0.35, 0.8, 0.5));
  vec3 face = normalize(vNormal);
  vec3 m = mix(face, vSmooth, 0.75);
  float len = length(m);
  vec3 n = len > 1e-4 ? m / len : face;
  float diffuse = 0.5 + 0.5 * dot(n, light);
  float shade = (0.35 + 0.75 * diffuse) * mix(0.55, 1.0, vAo);
  outColor = vec4(min(vColor * shade, vec3(1.0)), 1.0);
}`;

  const ARENA_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
void main() {
  vPos = aPos;
  vNormal = aNormal;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

  // A 1 m grid on the floor, antialiased with the screen-space derivative.
  const ARENA_FS = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNormal;
out vec4 outColor;
void main() {
  vec3 light = normalize(vec3(0.3, 0.8, 0.52));
  float shade = 0.8 + 0.2 * dot(vNormal, light);
  // derivatives outside the branch: they need every pixel of the quad
  vec2 width = fwidth(vPos.xz);
  vec3 color;
  if (vNormal.y > 0.5) {
    vec2 g = abs(fract(vPos.xz - 0.5) - 0.5) / width;
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    color = mix(vec3(0.34, 0.36, 0.40), vec3(0.75, 0.78, 0.82), line);
  } else {
    color = vec3(0.45, 0.47, 0.55);
  }
  outColor = vec4(color * shade, 1.0);
}`;

  function showError(message, detail) {
    console.error(message, detail || "");
    const box = document.createElement("pre");
    box.textContent = detail ? `${message}\n\n${detail}` : message;
    box.style.cssText = "position:fixed;left:16px;top:16px;right:16px;margin:0;padding:12px;" +
      "background:#300;color:#fdd;font:14px/1.4 monospace;white-space:pre-wrap;z-index:10";
    document.body.appendChild(box);
  }

  function compile(gl, type, source, name) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      showError(`The ${name} shader failed to compile.`, gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  }

  function program(gl, vs, fs, name) {
    const v = compile(gl, gl.VERTEX_SHADER, vs, `${name} vertex`);
    const f = compile(gl, gl.FRAGMENT_SHADER, fs, `${name} fragment`);
    if (!v || !f) return null;
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      showError(`The ${name} program failed to link.`, gl.getProgramInfoLog(p));
      return null;
    }
    return p;
  }

  // Two triangles of the rectangle centre ± u ± v, wound counter-clockwise
  // seen from the side `n` points to; each vertex is position then normal.
  function quad(out, c, u, v, n) {
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0) [u, v] = [v, u];
    const at = (a, b) => [c[0] + a * u[0] + b * v[0], c[1] + a * u[1] + b * v[1], c[2] + a * u[2] + b * v[2]];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) out.push(...at(a, b), ...n);
  }

  // The unit cube centred on the origin, 36 vertices.
  function cube() {
    const out = [];
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [1, -1]) {
        const n = [0, 0, 0], u = [0, 0, 0], v = [0, 0, 0];
        n[axis] = sign;
        u[(axis + 1) % 3] = 0.5;
        v[(axis + 2) % 3] = 0.5;
        quad(out, n.map((x) => x * 0.5), u, v, n);
      }
    }
    return new Float32Array(out);
  }

  // Floor and four inward-facing walls, in world coordinates.
  function arena() {
    const out = [], H = ARENA_HALF, h = WALL_HEIGHT / 2;
    quad(out, [0, 0, 0], [H, 0, 0], [0, 0, H], [0, 1, 0]);
    quad(out, [H, h, 0], [0, h, 0], [0, 0, H], [-1, 0, 0]);
    quad(out, [-H, h, 0], [0, h, 0], [0, 0, H], [1, 0, 0]);
    quad(out, [0, h, H], [0, h, 0], [H, 0, 0], [0, 0, -1]);
    quad(out, [0, h, -H], [0, h, 0], [H, 0, 0], [0, 0, 1]);
    return new Float32Array(out);
  }

  // Position (location 0) and normal (location 1), 24-byte stride.
  function vertexBuffer(gl, data) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    return buf;
  }

  function create(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true });
    if (!gl) {
      showError("WebGL2 is not available in this browser, so the arena cannot be drawn.");
      return { failed: true };
    }
    const voxel = program(gl, VOXEL_VS, VOXEL_FS, "voxel");
    const walls = program(gl, ARENA_VS, ARENA_FS, "arena");
    if (!voxel || !walls) return { failed: true };

    const cubeData = cube();
    const cubeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cubeData, gl.STATIC_DRAW);

    const arenaData = arena();
    const arenaVao = gl.createVertexArray();
    gl.bindVertexArray(arenaVao);
    vertexBuffer(gl, arenaData);
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(0.55, 0.68, 0.82, 1);

    return {
      gl, canvas, failed: false, voxelSize: DEFAULT_VOXEL,
      voxel: {
        prog: voxel,
        viewProj: gl.getUniformLocation(voxel, "uViewProj"),
        bones: gl.getUniformLocation(voxel, "uBones"),
        rest: gl.getUniformLocation(voxel, "uRest"),
        hide: gl.getUniformLocation(voxel, "uHide"),
        size: gl.getUniformLocation(voxel, "uVoxel"),
      },
      arena: { prog: walls, viewProj: gl.getUniformLocation(walls, "uViewProj"), vao: arenaVao, count: arenaData.length / 6 },
      cubeBuf, cubeCount: cubeData.length / 6,
      bodies: new Map(),
    };
  }

  // Instance buffer layout for n voxels: parts (n bytes), positions (3n),
  // colours (3n), smooth normals (3n), ao (n), bones (n), bones2 (n),
  // weights (n).
  function setBody(r, id, exposed) {
    if (r.failed) return;
    const gl = r.gl, n = exposed.count;
    let body = r.bodies.get(id);
    if (!body) {
      body = { vao: gl.createVertexArray(), buf: gl.createBuffer(), count: 0 };
      gl.bindVertexArray(body.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.cubeBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      for (const loc of [2, 3, 4, 5, 6, 7, 8, 9]) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribDivisor(loc, 1);
      }
      r.bodies.set(id, body);
    }
    const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.length);
    const data = new Uint8Array(14 * n);
    data.set(exposed.parts, 0);
    data.set(bytes(exposed.positions), n);
    data.set(exposed.colors, 4 * n);
    data.set(bytes(exposed.normals), 7 * n);
    data.set(exposed.ao, 10 * n);
    data.set(exposed.bones, 11 * n);
    data.set(exposed.bones2, 12 * n);
    data.set(exposed.weights, 13 * n);
    gl.bindVertexArray(body.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, body.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 1, 0);
    gl.vertexAttribPointer(3, 3, gl.BYTE, false, 3, n);
    gl.vertexAttribPointer(4, 3, gl.UNSIGNED_BYTE, true, 3, 4 * n);
    gl.vertexAttribPointer(5, 3, gl.BYTE, true, 3, 7 * n);
    gl.vertexAttribPointer(6, 1, gl.UNSIGNED_BYTE, true, 1, 10 * n);
    gl.vertexAttribIPointer(7, 1, gl.UNSIGNED_BYTE, 1, 11 * n);
    gl.vertexAttribIPointer(8, 1, gl.UNSIGNED_BYTE, 1, 12 * n);
    gl.vertexAttribPointer(9, 1, gl.UNSIGNED_BYTE, true, 1, 13 * n);
    gl.bindVertexArray(null);
    body.count = n;
  }

  // Keep the drawing buffer at the canvas's displayed size × pixel ratio.
  function fit(r) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(r.canvas.clientHeight * dpr));
    if (r.canvas.width !== w || r.canvas.height !== h) {
      r.canvas.width = w;
      r.canvas.height = h;
    }
    r.gl.viewport(0, 0, w, h);
  }

  function draw(r, frame) {
    if (r.failed) return;
    const gl = r.gl;
    fit(r);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const viewProj = window.Mat.multiply(frame.proj, frame.view);

    gl.useProgram(r.arena.prog);
    gl.uniformMatrix4fv(r.arena.viewProj, false, viewProj);
    gl.bindVertexArray(r.arena.vao);
    gl.drawArrays(gl.TRIANGLES, 0, r.arena.count);

    gl.useProgram(r.voxel.prog);
    gl.uniformMatrix4fv(r.voxel.viewProj, false, viewProj);
    gl.uniform1f(r.voxel.size, r.voxelSize);
    for (const b of frame.bodies) {
      const body = r.bodies.get(b.id);
      if (!body || body.count === 0) continue;
      let mask = 0;
      if (b.hide) for (const part of b.hide) if (part >= 0 && part < 16) mask |= 1 << part;
      gl.uniformMatrix4fv(r.voxel.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
      gl.uniform3fv(r.voxel.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
      gl.uniform1ui(r.voxel.hide, mask >>> 0);
      gl.bindVertexArray(body.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, body.count);
    }
    gl.bindVertexArray(null);
  }

  // Metres per voxel; takes effect on the next draw.
  function setVoxelSize(r, metres) {
    if (Number.isFinite(metres) && metres > 0) r.voxelSize = metres;
  }

  return { create, setBody, setVoxelSize, draw };
})();
