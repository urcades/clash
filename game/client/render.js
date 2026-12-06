// WebGL2 renderer: the walled arena and one instanced draw per voxel body.
// It draws what it is given and knows nothing of the game.
//
// `setBody(r, id, exposed)` uploads a body's instances (`Voxels.exposed`:
// parts Uint8Array, positions Int8Array × 3, colors Uint8Array × 3, normals
// Int8Array × 3 (smooth, ×127, part rest frame), ao Uint8Array, the skin:
// bones, bones2 and weights Uint8Array, and optionally pushes Int8Array × 3:
// a dent, the cube's offset from its cell in sixteenths of a voxel in its
// bone's frame, zero when absent; lighting normals are not changed by it).
// `draw(r, frame)`: frame is `{ view, proj, bodies: [{ id, bones, rest, hide }] }`,
// `bones` up to 26 column-major mat4s (Float32Array(16 × 18): the 16 parts,
// then the two shins; a broken body adds up to 8 break bones after them,
// Rig.hinge), `rest` each bone frame's rest-pose origin in the body
// (Float32Array(3 × bones), metres, from Rig.rest) and `hide` a Set of part
// indices not to draw. Bodies with no instances uploaded are skipped.
// `frame.highlight` (optional) is `{ glow }`: the instances given to
// `setHighlight` for a body are drawn again over that body, with its bones,
// a little larger (GROW), in a pale warm light added to what is there
// (`glow`, 0..1, its strength). `frame.floor` (optional) is a Float32Array of points
// (x, y, z, ...; metres) drawn as a faint line strip, behind what stands in
// front of it, with `frame.floorAlpha` (0..1) its opacity.
// `frame.ribbons` (optional; the bow, slice 1b) is `{ data, count }`: thin
// lines with a width, drawn last, blended, behind what stands in front of
// them: `count` vertices of RIBBON_FLOATS floats each (Bow.ribbon lays them
// out, six to a segment): the segment's ends a and b (world, metres), which
// end this vertex is (0 or 1) and its side (±1), its width (metres, in the
// world) and the least it is drawn (device pixels), its colour (r, g, b, a,
// 0..1). A segment with an end behind the eye is cut at the eye.
// A body may carry `tint` (optional): `{ part, color: [r, g, b] (0..1),
// amount (0..1) }`: that part's voxels (part −1: all of the body's) are
// drawn mixed `amount` of the way toward `color` (the hovered part, in the
// overhead view). Two uniforms per body; no instances are uploaded for it,
// and a body without one is drawn exactly as before.
// `frame.hideWalls` (optional) is a Set of indices into WALLS: those walls
// are not drawn this frame (the floor and the others are).
// `frame.drops` (optional) is `{ positions, shades, count }`: blood drops,
// small unlit cubes (DROP voxels wide, axis-aligned) at world positions
// (Float32Array × 3, metres), each one of four dark reds by its shade
// (Uint8Array, 0..3); one instanced draw, not skinned.
// Paint: `tintBody(r, id, changes)` sets the colour of some of a body's
// instances in place ({ i, rgb } each; one bufferSubData over the span
// touched), until its next setBody. `paintArena(r, texels, floor, walls)`
// updates the arena's paint textures (R8, one texel per 20 mm cell: the
// floor 1200 × 1200, (v + 600) × 1200 + u + 600; the four walls stacked,
// 1200 × 800, wall s in rows (s − 1) × 200 + up; a texel's byte is its
// level × 85) from Paint.takeTexels: everything when `full`, else the
// changed texels, a box or row spans at a time. The arena mixes toward
// blood red by level (Paint.LEVELS), so the floor's grid lines still show
// through level 1 and are covered at 3.
// A rigid body (the sword) has every voxel on bone 0 with weight 0: it may
// pass a single matrix as `bones` and a single origin as `rest`; only the
// matrices given are set, and the others are never read.
// `frame.blind` (optional; Sight.frame: { plane, head, left, right, blend,
// keep }, or null while both eyes see) is the murk: every program that
// draws the world (voxels, arena, drops) mixes its final colour toward the
// murk by Sight's amount at the fragment's world position, the highlight
// and the floor line fade by it, and the sky behind is murked by a
// full-screen pass drawn first (only while blind; at amount 0 it draws
// nothing) over a clear colour murked by the lesser of the two eyes. Null
// sets the amounts to zero: every colour is then exactly what it was.
// `frame.noise` (optional, read only while blind) is `{ slots (Noise.
// uniforms), count, ringSpeed (m/s), fade (s), outline (0..1) }`: in the
// murk the voxels, drops and arena add a pale outline (Noise.PALE) where a
// noise's ring lights them (Noise.lit): on the borders of each cube's faces,
// the floor's grid lines and the walls' top, foot and corners.
window.Render = (() => {
  const DEFAULT_VOXEL = 0.025; // metres per voxel until the server says otherwise
  const ARENA_HALF = 12, WALL_HEIGHT = 4;
  const BONES = 26; // the rig's 18 and Rig.BREAK_BONES
  const GROW = 1.06; // a highlight cube's size, in voxels
  const DROP = 0.5; // a blood drop's size, in voxels
  const NO_TINT = -2; // uTintPart for a body drawn untinted
  const SKY = [0.55, 0.68, 0.82]; // the clear colour
  const MURK = window.Sight.GLSL; // the murk's uniforms and functions (Sight)
  const HEARD = MURK + window.Noise.GLSL; // and the outlines noise shows in it (Noise)
  const EDGE = window.Noise.EDGE.toFixed(2); // a cube face's border, in its face coordinates
  const PAINT_SIDE = 1200, PAINT_UP = 200; // paint texels: the floor's side, a wall's height

  // 1 on a cube face's border (within 12 % of a side), 0 inside it, the
  // step a pixel wide; q the point in the cube's own coordinates (−0.5..0.5:
  // on a face one of them is ±0.5, and the larger of the other two is how
  // near a border it is). Only while blind (uBlind: a uniform branch, so the
  // derivative is taken by the whole quad); else 0, and nothing is outlined.
  const CUBE_EDGE = `float cubeEdge(vec3 q) {
  if (!(uBlind.x + uBlind.y > 0.0)) return 0.0;
  vec3 a = abs(q);
  float e = max(min(a.x, a.y), min(max(a.x, a.y), a.z));
  float w = max(fwidth(e), 1e-4);
  return smoothstep(${EDGE} - w, ${EDGE} + w, e);
}
`;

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
layout(location = 10) in vec3 aPush;
uniform mat4 uViewProj;
uniform mat4 uBones[${BONES}];
uniform vec3 uRest[${BONES}];
uniform uint uHide;
uniform float uVoxel;
uniform float uGrow;
uniform int uTintPart; // the tinted part, −1 every part, NO_TINT (−2) none
out vec3 vNormal;
out vec3 vSmooth;
out vec3 vColor;
out float vAo;
out vec3 vWorld;
out vec3 vCorner;
flat out float vTint;
void main() {
  uint part = min(aPart, 15u);
  vColor = aColor;
  vCorner = aCorner;
  vAo = aAo;
  vTint = uTintPart == -1 || uTintPart == int(part) ? 1.0 : 0.0;
  if (((uHide >> part) & 1u) != 0u) {
    vNormal = vec3(0.0, 1.0, 0.0);
    vSmooth = vec3(0.0);
    vWorld = vec3(0.0);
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
  vec3 local = (aCell + aPush * 0.0625 + aCorner * uGrow) * uVoxel;
  vec4 p = uBones[i1] * vec4(local, 1.0) * (1.0 - w) + uBones[i2] * vec4(local + uRest[i1] - uRest[i2], 1.0) * w;
  mat3 turn = mat3(uBones[i1]) * (1.0 - w) + mat3(uBones[i2]) * w;
  vNormal = turn * aNormal;
  vSmooth = turn * aSmooth;
  vWorld = p.xyz;
  gl_Position = uViewProj * p;
}`;

  // Light follows the sculpted surface: the smooth normal (from occupancy)
  // carries three quarters of the weight, the cube face one quarter so the
  // voxels stay faintly readable. Half-Lambert diffuse, darkened in creases
  // by the per-voxel ambient occlusion. A zero smooth normal (no clear
  // outside) leaves the face normal alone.
  const VOXEL_FS = `#version 300 es
precision mediump float;
${HEARD}
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vColor;
in float vAo;
in highp vec3 vWorld;
in vec3 vCorner;
flat in float vTint;
uniform vec4 uTint; // the tint's colour and amount
out vec4 outColor;
${CUBE_EDGE}void main() {
  vec3 light = normalize(vec3(0.35, 0.8, 0.5));
  vec3 face = normalize(vNormal);
  vec3 m = mix(face, vSmooth, 0.75);
  float len = length(m);
  vec3 n = len > 1e-4 ? m / len : face;
  float diffuse = 0.5 + 0.5 * dot(n, light);
  float shade = (0.35 + 0.75 * diffuse) * mix(0.55, 1.0, vAo);
  vec3 c = min(vColor * shade, vec3(1.0));
  if (vTint > 0.5) c = mix(c, uTint.rgb, uTint.a);
  outColor = vec4(sensed(c, vWorld, cubeEdge(vCorner)), 1.0);
}`;

  // A highlight: the cube's faces lit a little, in a pale warm light, to be
  // added to what is drawn (none of it where the eyes do not see).
  const GLOW_FS = `#version 300 es
precision mediump float;
${MURK}
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vColor;
in float vAo;
in highp vec3 vWorld;
uniform float uGlow;
out vec4 outColor;
void main() {
  vec3 light = normalize(vec3(0.35, 0.8, 0.5));
  float lit = 0.8 + 0.2 * dot(normalize(vNormal), light);
  outColor = vec4(vec3(1.0, 0.82, 0.55) * lit * uGlow * murkSeen(vWorld), 1.0);
}`;

  // A plain line, one colour (none of it where the eyes do not see).
  const LINE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main() {
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;
  const LINE_FS = `#version 300 es
precision mediump float;
${MURK}
in highp vec3 vWorld;
uniform vec4 uColor;
out vec4 outColor;
void main() {
  outColor = vec4(uColor.rgb, uColor.a * murkSeen(vWorld));
}`;

  // A ribbon (the bow, slice 1b): a segment widened across the screen to
  // its width in the world, never under its least in pixels.
  const RIBBON_VS = `#version 300 es
layout(location = 0) in vec3 aA;
layout(location = 1) in vec3 aB;
layout(location = 2) in vec2 aEnd;
layout(location = 3) in vec2 aWidth;
layout(location = 4) in vec4 aColor;
uniform mat4 uViewProj;
uniform vec2 uViewport;
uniform float uPxPerM;
out vec3 vWorld;
out vec4 vColor;
void main() {
  vec4 a = uViewProj * vec4(aA, 1.0), b = uViewProj * vec4(aB, 1.0);
  const float NEAR = 0.01;
  if (a.w < NEAR && b.w >= NEAR) a = mix(a, b, (NEAR - a.w) / (b.w - a.w));
  if (b.w < NEAR && a.w >= NEAR) b = mix(b, a, (NEAR - b.w) / (a.w - b.w));
  vec4 p = aEnd.x > 0.5 ? b : a;
  vWorld = aEnd.x > 0.5 ? aB : aA;
  vColor = aColor;
  if (a.w < NEAR && b.w < NEAR) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec2 sa = a.xy / a.w * uViewport * 0.5, sb = b.xy / b.w * uViewport * 0.5;
  vec2 d = sb - sa;
  d = length(d) > 1e-4 ? normalize(d) : vec2(1.0, 0.0);
  float px = max(aWidth.y, aWidth.x * uPxPerM / max(p.w, NEAR));
  vec2 off = vec2(-d.y, d.x) * aEnd.y * px * 0.5 / (uViewport * 0.5);
  gl_Position = vec4(p.xy + off * p.w, p.z, p.w);
}`;
  const RIBBON_FS = `#version 300 es
precision mediump float;
${MURK}
in highp vec3 vWorld;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vec4(murked(vColor.rgb, vWorld), vColor.a);
}`;
  const RIBBON_FLOATS = 14;

  // Blood drops: a cube per instance at its world position, one flat dark
  // red by its shade, the faces told apart by a fixed tint (not lit).
  const DROP_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aPos;
layout(location = 3) in float aShade;
uniform mat4 uViewProj;
uniform float uSize;
out vec3 vColor;
out vec3 vWorld;
out vec3 vCorner;
void main() {
  vCorner = aCorner;
  const vec3 reds[4] = vec3[4](vec3(0.42, 0.02, 0.03), vec3(0.34, 0.01, 0.02), vec3(0.50, 0.04, 0.04), vec3(0.28, 0.01, 0.015));
  float face = aNormal.y > 0.5 ? 1.0 : aNormal.y < -0.5 ? 0.6 : 0.8;
  vColor = reds[int(clamp(aShade, 0.0, 3.0))] * face;
  vWorld = aPos + aCorner * uSize;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const DROP_FS = `#version 300 es
precision mediump float;
${HEARD}
in vec3 vColor;
in highp vec3 vWorld;
in vec3 vCorner;
out vec4 outColor;
${CUBE_EDGE}void main() {
  outColor = vec4(sensed(vColor, vWorld, cubeEdge(vCorner)), 1.0);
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

  // A 1 m grid on the floor, antialiased with the screen-space derivative,
  // and the paint over it (texelFetch: square cells).
  const ARENA_FS = `#version 300 es
precision highp float;
${HEARD}
in vec3 vPos;
in vec3 vNormal;
uniform sampler2D uFloorPaint;
uniform sampler2D uWallPaint;
out vec4 outColor;
float paintAt() {
  ivec2 at;
  if (vNormal.y > 0.5) {
    at = ivec2(clamp(floor(vPos.xz * 50.0), -600.0, 599.0) + 600.0);
    return texelFetch(uFloorPaint, at, 0).r;
  }
  float wall = vNormal.x < -0.5 ? 0.0 : vNormal.x > 0.5 ? 1.0 : vNormal.z < -0.5 ? 2.0 : 3.0;
  float along = abs(vNormal.x) > 0.5 ? vPos.z : vPos.x;
  float up = clamp(floor(vPos.y * 50.0), 0.0, 199.0);
  at = ivec2(clamp(floor(along * 50.0), -600.0, 599.0) + 600.0, wall * 200.0 + up);
  return texelFetch(uWallPaint, at, 0).r;
}
void main() {
  vec3 light = normalize(vec3(0.3, 0.8, 0.52));
  float shade = 0.8 + 0.2 * dot(vNormal, light);
  // derivatives outside the branch: they need every pixel of the quad
  vec2 width = fwidth(vPos.xz);
  vec3 color;
  // what noise outlines while blind (0 else): the floor's grid lines, a
  // wall's top, foot and corners, about 1.5 pixels wide
  float edge = 0.0;
  bool blind = uBlind.x + uBlind.y > 0.0;
  float high = blind ? max(fwidth(vPos.y), 1e-6) : 1.0; // (a uniform branch: the whole quad takes it)
  if (vNormal.y > 0.5) {
    vec2 g = abs(fract(vPos.xz - 0.5) - 0.5) / width;
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    color = mix(vec3(0.34, 0.36, 0.40), vec3(0.75, 0.78, 0.82), line);
    if (blind) edge = 1.0 - min(min(g.x, g.y) / 1.5, 1.0);
  } else {
    color = vec3(0.45, 0.47, 0.55);
    if (blind) {
      float along = abs(vNormal.x) > 0.5 ? vPos.z : vPos.x, wide = max(abs(vNormal.x) > 0.5 ? width.y : width.x, 1e-6);
      float px = min(min((${WALL_HEIGHT.toFixed(1)} - vPos.y) / high, vPos.y / high), (${ARENA_HALF.toFixed(1)} - abs(along)) / wide);
      edge = 1.0 - min(max(px, 0.0) / 1.5, 1.0);
    }
  }
  int level = int(floor(paintAt() * 3.0 + 0.5));
  float mixes[4] = float[4](0.0, 0.45, 0.75, 1.0);
  color = mix(color, vec3(0.42, 0.03, 0.04), mixes[clamp(level, 0, 3)]);
  outColor = vec4(sensed(color * shade, vPos, edge), 1.0);
}`;

  // The sky where the eyes do not see: one triangle over the screen, drawn
  // first; each pixel's view ray, from the camera, is taken to where it
  // meets the floor's plane (below the horizon) or far away (above it), and
  // murked there as the world is. Nothing is drawn where the murk is 0.
  const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vNdc = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(vNdc, 0.0, 1.0);
}`;
  const SKY_FS = `#version 300 es
precision highp float;
${MURK}
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uEye;
uniform vec3 uSky;
out vec4 outColor;
void main() {
  vec4 q = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = q.xyz / q.w - uEye;
  vec3 p = dir.y < -1e-6 ? uEye + dir * (-uEye.y / dir.y) : uEye + normalize(dir) * 1000.0;
  if (!(murkAmount(p) > 0.0)) discard;
  outColor = vec4(murked(uSky, p), 1.0);
}`;

  function showError(message, detail) {
    console.error(message, detail || "");
    const box = document.createElement("pre");
    box.textContent = detail ? `${message}\n\n${detail}` : message;
    box.style.cssText = "position:fixed;left:16px;top:16px;right:16px;margin:0;padding:12px;" +
      "background:#300;color:#fdd;font:14px/1.4 monospace;white-space:pre-wrap;z-index:10";
    document.body.appendChild(box);
  }

  // A feature the arena can be drawn without: its failure is logged, with
  // the info log, and drawing goes on without it.
  function warnOptional(message, detail) {
    console.warn(`${message} Drawing goes on without it.`, detail || "");
  }

  // `report(message, detail)` is told of a failure: showError by default.
  function compile(gl, type, source, name, report) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      report(`The ${name} shader failed to compile.`, gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  }

  function program(gl, vs, fs, name, report = showError) {
    const v = compile(gl, gl.VERTEX_SHADER, vs, `${name} vertex`, report);
    const f = compile(gl, gl.FRAGMENT_SHADER, fs, `${name} fragment`, report);
    if (!v || !f) return null;
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      report(`The ${name} program failed to link.`, gl.getProgramInfoLog(p));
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

  // The four walls in the order arena() lays them out after the floor:
  // { axis, at } (the wall is the plane `axis` = `at`).
  const WALLS = [{ axis: "x", at: ARENA_HALF }, { axis: "x", at: -ARENA_HALF }, { axis: "z", at: ARENA_HALF }, { axis: "z", at: -ARENA_HALF }];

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
    // the highlight and the floor line are extras: without them, none is drawn
    const glow = program(gl, VOXEL_VS, GLOW_FS, "highlight", warnOptional);
    const line = program(gl, LINE_VS, LINE_FS, "floor line", warnOptional);
    const drop = program(gl, DROP_VS, DROP_FS, "blood drop", warnOptional);
    const sky = program(gl, SKY_VS, SKY_FS, "murked sky", warnOptional);
    const ribbon = program(gl, RIBBON_VS, RIBBON_FS, "ribbon", warnOptional);

    const cubeData = cube();
    const cubeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cubeData, gl.STATIC_DRAW);

    const arenaData = arena();
    const arenaVao = gl.createVertexArray();
    gl.bindVertexArray(arenaVao);
    vertexBuffer(gl, arenaData);
    gl.bindVertexArray(null);

    const lineVao = gl.createVertexArray(), lineBuf = gl.createBuffer();
    gl.bindVertexArray(lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    // the ribbons: RIBBON_FLOATS a vertex (a, b, end and side, width, colour)
    const ribbonVao = gl.createVertexArray(), ribbonBuf = gl.createBuffer();
    gl.bindVertexArray(ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuf);
    for (const [loc, n, at] of [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 2, 8], [4, 4, 10]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 4 * RIBBON_FLOATS, 4 * at);
    }
    gl.bindVertexArray(null);

    // the drops: the cube, then per instance a position (floats) and a shade (byte)
    const dropVao = gl.createVertexArray(), dropBuf = gl.createBuffer();
    gl.bindVertexArray(dropVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    for (const loc of [2, 3]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);

    // the arena's paint, cleared until told otherwise
    const paintTex = (w, h) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(w * h));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const floorPaint = paintTex(PAINT_SIDE, PAINT_SIDE), wallPaint = paintTex(PAINT_SIDE, 4 * PAINT_UP);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(SKY[0], SKY[1], SKY[2], 1);

    // the murk's uniforms of a program (Sight.GLSL)
    const murk = (prog) => ({
      prog,
      blindPlane: gl.getUniformLocation(prog, "uBlindPlane"), blind: gl.getUniformLocation(prog, "uBlind"),
      blindHead: gl.getUniformLocation(prog, "uBlindHead"), blindBlend: gl.getUniformLocation(prog, "uBlindBlend"),
      murk: gl.getUniformLocation(prog, "uMurk"),
      // (the outlines': none in a program that does not draw them)
      noise: gl.getUniformLocation(prog, "uNoise"), noiseCount: gl.getUniformLocation(prog, "uNoiseCount"),
      ring: gl.getUniformLocation(prog, "uRing"), outline: gl.getUniformLocation(prog, "uOutline"),
    });
    // the uniforms of a program built on VOXEL_VS
    const skinned = (prog) => ({
      ...murk(prog),
      viewProj: gl.getUniformLocation(prog, "uViewProj"),
      bones: gl.getUniformLocation(prog, "uBones"),
      rest: gl.getUniformLocation(prog, "uRest"),
      hide: gl.getUniformLocation(prog, "uHide"),
      size: gl.getUniformLocation(prog, "uVoxel"),
      grow: gl.getUniformLocation(prog, "uGrow"),
    });
    return {
      gl, canvas, failed: false, voxelSize: DEFAULT_VOXEL,
      voxel: { ...skinned(voxel), tintPart: gl.getUniformLocation(voxel, "uTintPart"), tint: gl.getUniformLocation(voxel, "uTint") },
      glow: glow && { ...skinned(glow), glow: gl.getUniformLocation(glow, "uGlow") }, // null: no highlight
      line: line && { ...murk(line), viewProj: gl.getUniformLocation(line, "uViewProj"), color: gl.getUniformLocation(line, "uColor"), vao: lineVao, buf: lineBuf }, // null: no floor line
      drop: drop && { ...murk(drop), viewProj: gl.getUniformLocation(drop, "uViewProj"), size: gl.getUniformLocation(drop, "uSize"), vao: dropVao, buf: dropBuf, bytes: new Uint8Array(0) }, // null: no drops
      ribbon: ribbon && { ...murk(ribbon), viewProj: gl.getUniformLocation(ribbon, "uViewProj"), viewport: gl.getUniformLocation(ribbon, "uViewport"), pxPerM: gl.getUniformLocation(ribbon, "uPxPerM"), vao: ribbonVao, buf: ribbonBuf }, // null: no ribbons
      sky: sky && { ...murk(sky), invViewProj: gl.getUniformLocation(sky, "uInvViewProj"), eye: gl.getUniformLocation(sky, "uEye"), color: gl.getUniformLocation(sky, "uSky"), vao: gl.createVertexArray() }, // null: the sky is never murked
      arena: {
        ...murk(walls), viewProj: gl.getUniformLocation(walls, "uViewProj"), vao: arenaVao, count: arenaData.length / 6,
        floorPaint, wallPaint, floorUnit: gl.getUniformLocation(walls, "uFloorPaint"), wallUnit: gl.getUniformLocation(walls, "uWallPaint"),
      },
      cubeBuf, cubeCount: cubeData.length / 6,
      bodies: new Map(),
      highlights: new Map(), // body id → the highlight's instances, laid out as a body's
    };
  }

  // Instance buffer layout for n voxels: parts (n bytes), positions (3n),
  // colours (3n), smooth normals (3n), ao (n), bones (n), bones2 (n),
  // weights (n), pushes (3n; zero when the instances have none).
  function instances(r) {
    const gl = r.gl, body = { vao: gl.createVertexArray(), buf: gl.createBuffer(), count: 0 };
    gl.bindVertexArray(body.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    for (const loc of [2, 3, 4, 5, 6, 7, 8, 9, 10]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribDivisor(loc, 1);
    }
    return body;
  }
  function setBody(r, id, exposed) {
    if (r.failed) return;
    let body = r.bodies.get(id);
    if (!body) r.bodies.set(id, (body = instances(r)));
    upload(r, body, exposed);
  }
  // Frees the instances of a body that is gone.
  function dropBody(r, id) {
    const body = r.bodies.get(id);
    if (body) {
      r.gl.deleteBuffer(body.buf);
      r.gl.deleteVertexArray(body.vao);
      r.bodies.delete(id);
    }
    const hl = r.highlights.get(id);
    if (hl) {
      r.gl.deleteBuffer(hl.buf);
      r.gl.deleteVertexArray(hl.vao);
      r.highlights.delete(id);
    }
  }
  function upload(r, body, exposed) {
    const gl = r.gl, n = exposed.count;
    const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.length);
    const data = new Uint8Array(17 * n);
    data.set(exposed.parts, 0);
    data.set(bytes(exposed.positions), n);
    data.set(exposed.colors, 4 * n);
    data.set(bytes(exposed.normals), 7 * n);
    data.set(exposed.ao, 10 * n);
    data.set(exposed.bones, 11 * n);
    data.set(exposed.bones2, 12 * n);
    data.set(exposed.weights, 13 * n);
    if (exposed.pushes) data.set(bytes(exposed.pushes), 14 * n);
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
    gl.vertexAttribPointer(10, 3, gl.BYTE, false, 3, 14 * n);
    gl.bindVertexArray(null);
    body.count = n;
    body.data = data;
  }

  // Sets the colours of some of body `id`'s instances (see the header).
  function tintBody(r, id, changes) {
    const body = r.bodies.get(id);
    if (r.failed || !body || !body.data || !changes.length) return;
    const n = body.count, data = body.data;
    let lo = Infinity, hi = -1;
    for (const { i, rgb } of changes) {
      if (!(i >= 0 && i < n)) continue;
      data.set(rgb, 4 * n + 3 * i);
      if (i < lo) lo = i;
      if (i > hi) hi = i;
    }
    if (hi < 0) return;
    const gl = r.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, body.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 4 * n + 3 * lo, data, 4 * n + 3 * lo, 3 * (hi - lo + 1));
  }

  // The texel rows to upload for `cells` (indices into a `width`-wide
  // texture): one box when it is not much more than the cells, else a
  // span per row, or the band of rows they span as one box when that would
  // be more than MAX_ROW_SPANS calls. Each is { x, y, w, h }.
  const MAX_ROW_SPANS = 32;
  function paintSpans(cells, width) {
    if (!cells.length) return [];
    let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
    for (const i of cells) {
      const x = i % width, y = (i - x) / width;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 4 * cells.length + 4096) return [{ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }];
    const rows = new Map();
    for (const i of cells) {
      const x = i % width, y = (i - x) / width, s = rows.get(y);
      if (!s) rows.set(y, [x, x]);
      else { if (x < s[0]) s[0] = x; if (x > s[1]) s[1] = x; }
    }
    if (rows.size > MAX_ROW_SPANS) return [{ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }]; // one call, not one a row
    return Array.from(rows, ([y, [a, b]]) => ({ x: a, y, w: b - a + 1, h: 1 }));
  }

  // The arena's paint (see the header).
  function paintArena(r, texels, floor, walls) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena;
    const send = (tex, data, height, cells) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (texels.full) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PAINT_SIDE, height, gl.RED, gl.UNSIGNED_BYTE, data);
        return;
      }
      if (!cells.length) return;
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, PAINT_SIDE);
      for (const s of paintSpans(cells, PAINT_SIDE)) {
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, s.x);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, s.y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, s.w, s.h, gl.RED, gl.UNSIGNED_BYTE, data);
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    };
    send(a.floorPaint, floor, PAINT_SIDE, texels.floor);
    send(a.wallPaint, walls, 4 * PAINT_UP, texels.walls);
  }

  // The instances of `exposed` (body `id`'s, as given to setBody) at the
  // first `count` of `indices`, to be drawn as that body's highlight (count
  // 0 draws none). Only that small buffer is uploaded.
  const FIELDS = [["parts", 1], ["positions", 3], ["colors", 3], ["normals", 3], ["ao", 1], ["bones", 1], ["bones2", 1], ["weights", 1], ["pushes", 3]];
  function setHighlight(r, id, exposed, indices, count) {
    if (r.failed) return;
    if (!r.highlights.has(id)) r.highlights.set(id, instances(r));
    const n = Math.max(0, Math.min(count, indices.length)), pick = { count: n };
    for (const [key, width] of FIELDS) {
      const from = exposed[key];
      if (!from) continue; // (pushes: none, drawn undented)
      const to = new from.constructor(width * n);
      for (let k = 0; k < n; k++) for (let c = 0; c < width; c++) to[width * k + c] = from[width * indices[k] + c];
      pick[key] = to;
    }
    upload(r, r.highlights.get(id), pick);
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

  // Sets program p's murk uniforms for `blind` (Sight.frame, or null: none),
  // and, while blind, its outlines' for `noise` (frame.noise; none: dark).
  function setMurk(gl, p, blind, noise) {
    if (!blind) {
      gl.uniform2f(p.blind, 0, 0);
      gl.uniform1f(p.blindBlend, 1); // (a soft edge, so the amount is a plain 0)
      return;
    }
    const pl = blind.plane, h = blind.head, m = window.Sight.MURK;
    gl.uniform4f(p.blindPlane, pl[0], pl[1], pl[2], pl[3]);
    gl.uniform2f(p.blind, blind.left, blind.right);
    gl.uniform3f(p.blindHead, h[0], h[1], h[2]);
    gl.uniform1f(p.blindBlend, blind.blend);
    gl.uniform4f(p.murk, m[0], m[1], m[2], blind.keep);
    if (!p.noiseCount) return;
    const count = noise ? Math.min(noise.count, window.Noise.MAX) : 0;
    gl.uniform1i(p.noiseCount, count);
    if (!count) return;
    const c = window.Noise.PALE;
    gl.uniform4fv(p.noise, noise.slots);
    gl.uniform2f(p.ring, noise.ringSpeed, noise.fade);
    gl.uniform4f(p.outline, c[0], c[1], c[2], noise.outline);
  }

  function draw(r, frame) {
    if (r.failed) return;
    const gl = r.gl;
    fit(r);
    const blind = frame.blind || null, noise = blind && frame.noise ? frame.noise : null;
    // the sky: murked by the lesser eye (all of it only when both are blind)
    const clear = blind ? window.Sight.murkColor(SKY, Math.min(blind.left, blind.right), blind.keep) : SKY;
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const viewProj = window.Mat.multiply(frame.proj, frame.view);

    if (blind && r.sky) {
      // where one eye's side shows sky, it is murked as the world is
      const eye = window.Mat.invert(frame.view);
      gl.useProgram(r.sky.prog);
      setMurk(gl, r.sky, blind);
      gl.uniformMatrix4fv(r.sky.invViewProj, false, window.Mat.invert(viewProj));
      gl.uniform3f(r.sky.eye, eye[12], eye[13], eye[14]);
      gl.uniform3f(r.sky.color, SKY[0], SKY[1], SKY[2]);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(r.sky.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }

    gl.useProgram(r.arena.prog);
    setMurk(gl, r.arena, blind, noise);
    gl.uniformMatrix4fv(r.arena.viewProj, false, viewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.arena.floorPaint);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, r.arena.wallPaint);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(r.arena.floorUnit, 0);
    gl.uniform1i(r.arena.wallUnit, 1);
    gl.bindVertexArray(r.arena.vao);
    if (frame.hideWalls && frame.hideWalls.size) {
      // the floor, then each wall not hidden (WALLS order, 6 vertices each)
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      for (let k = 0; k < WALLS.length; k++) if (!frame.hideWalls.has(k)) gl.drawArrays(gl.TRIANGLES, 6 + 6 * k, 6);
    } else gl.drawArrays(gl.TRIANGLES, 0, r.arena.count);

    // instances (a body's, or the highlight's) with the program `p` (the
    // voxel's or the glow's) and body `b`'s bones, cubes `grow` voxels wide
    const drawWith = (p, b, inst, grow) => {
      let mask = 0;
      if (b.hide) for (const part of b.hide) if (part >= 0 && part < 16) mask |= 1 << part;
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform1f(p.size, r.voxelSize);
      gl.uniform1f(p.grow, grow);
      gl.uniformMatrix4fv(p.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
      gl.uniform3fv(p.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
      gl.uniform1ui(p.hide, mask >>> 0);
      gl.bindVertexArray(inst.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, inst.count);
    };
    const hl = r.glow && frame.highlight ? frame.highlight : null;
    for (const b of frame.bodies) {
      const body = r.bodies.get(b.id);
      if (!body || body.count === 0) continue;
      gl.useProgram(r.voxel.prog);
      setMurk(gl, r.voxel, blind, noise);
      const t = b.tint;
      if (t && t.amount > 0) {
        gl.uniform1i(r.voxel.tintPart, t.part >= 0 && t.part < 16 ? t.part : -1);
        gl.uniform4f(r.voxel.tint, t.color[0], t.color[1], t.color[2], Math.min(1, t.amount));
      } else gl.uniform1i(r.voxel.tintPart, NO_TINT);
      drawWith(r.voxel, b, body, 1);
      const lit = hl && r.highlights.get(b.id);
      if (lit && lit.count > 0) {
        // light added over the body, one layer deep: each pixel takes only
        // the nearest highlight face (depth is written, the test strict)
        gl.useProgram(r.glow.prog);
        setMurk(gl, r.glow, blind);
        gl.uniform1f(r.glow.glow, Math.max(0, Math.min(1, hl.glow)));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        drawWith(r.glow, b, lit, GROW);
        gl.disable(gl.BLEND);
      }
    }
    const drops = frame.drops;
    if (r.drop && drops && drops.count > 0) {
      // positions (12 bytes each), then the shades (1 byte each), uploaded every frame
      const n = drops.count, d = r.drop;
      if (d.bytes.length < 13 * n) d.bytes = new Uint8Array(13 * Math.max(n, Math.ceil((2 * d.bytes.length) / 13)));
      d.bytes.set(new Uint8Array(drops.positions.buffer, drops.positions.byteOffset, 12 * n), 0);
      d.bytes.set(drops.shades.subarray(0, n), 12 * n);
      gl.useProgram(d.prog);
      setMurk(gl, d, blind, noise);
      gl.uniformMatrix4fv(d.viewProj, false, viewProj);
      gl.uniform1f(d.size, r.voxelSize * DROP);
      gl.bindVertexArray(d.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, d.buf);
      gl.bufferData(gl.ARRAY_BUFFER, d.bytes.subarray(0, 13 * n), gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 12, 0);
      gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, false, 1, 12 * n);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, n);
    }
    if (r.line && frame.floor && frame.floor.length >= 6) {
      gl.useProgram(r.line.prog);
      setMurk(gl, r.line, blind);
      gl.uniformMatrix4fv(r.line.viewProj, false, viewProj);
      gl.uniform4f(r.line.color, 0, 0, 0, Math.max(0, Math.min(1, frame.floorAlpha ?? 0.5)));
      gl.bindVertexArray(r.line.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.line.buf);
      gl.bufferData(gl.ARRAY_BUFFER, frame.floor, gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.LINE_STRIP, 0, Math.floor(frame.floor.length / 3));
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    const rb = frame.ribbons;
    if (r.ribbon && rb && rb.count > 0) {
      const p = r.ribbon;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      const w = r.canvas.width, h = r.canvas.height;
      gl.uniform2f(p.viewport, w, h);
      gl.uniform1f(p.pxPerM, (frame.proj[5] * h) / 2);
      gl.bindVertexArray(p.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.bufferData(gl.ARRAY_BUFFER, rb.data.subarray(0, rb.count * RIBBON_FLOATS), gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, 0, rb.count);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  // Metres per voxel; takes effect on the next draw.
  function setVoxelSize(r, metres) {
    if (Number.isFinite(metres) && metres > 0) r.voxelSize = metres;
  }

  // the shader sources (the tests read them)
  const SHADERS = { VOXEL_VS, VOXEL_FS, GLOW_FS, LINE_VS, LINE_FS, RIBBON_VS, RIBBON_FS, DROP_VS, DROP_FS, ARENA_VS, ARENA_FS, SKY_VS, SKY_FS };

  return { create, setBody, dropBody, setHighlight, setVoxelSize, draw, tintBody, paintArena, paintSpans, ARENA_HALF, WALLS, SHADERS, RIBBON_FLOATS };
})();
