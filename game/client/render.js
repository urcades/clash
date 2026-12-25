// WebGL2 renderer: the place (the arena's blocks, drawn by material in
// chunks built once: `setPlace`) and one instanced draw per voxel body.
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
// `setPlace(r, meshes, materials, field, wear)` uploads the place (Place.mesh's
// chunks; the plan's material rows; the field [x0 y0 z0 x1 y1 z1] in
// metres, whose four walls take wall paint; (the yard, worn) the plan's
// wear { streak, pit, edge, moss } and its groundCount, or none), replacing any before.
// (Far chunks drawn simply) its last argument `lod` (optional, the Tower):
// { size (mm: the chunks cut into cubes this size a side, Lod.split),
// groundCount, coarse(box, ground, cell) (Lod.coarse of the place now) }:
// a cube far enough that a cell of LOD_CELLS[i] covers under LOD_PX
// pixels is drawn as Lod.coarse's cells, built a few a frame when first
// wanted (whole until then); one too small to see is not drawn.
// (The arena, slices 4-5) `updateChunks(r, meshes)` replaces only the
// chunks of those keys (a block changed: only its chunks rebuilt);
// `setFalling(r, list)` the pieces drawn falling, each { key, mesh
// (Place.mesh's `only` chunk), lift (m: how far above where it will lie it
// is drawn) }, updated by key ({ key, lift } moves one; a key left out is
// dropped). A block's level (Place.mesh's info) darkens and cracks it.
// (Hazards, slice 4) `setMoving(r, list)` the mechanisms' parts, each
// { key, mesh (Place.mesh's `only` chunk: sent once, or again when its
// blocks change), model (Float32Array(16), column-major: the built place
// to where the part is now) }, updated by key as setFalling's; their
// patterns keep to the part (its built place), their light to the world.
// (Hazards, slice 2) `frame.water` (optional) is `{ data, count, time,
// under }`: the water's surfaces, `count` vertices of 6 floats (x, y, z,
// the current's vx, vz, the face: 0 a top, 1–4 a side: Water.surfaces),
// drawn translucent after the solid things with ripples drifting at `time`
// (s), lit as the place is and catching the sky; `under` ([r, g, b, a]
// or null): the eye is under water, the screen tinted so, last. (Weather,
// slice 1) `frame.water.grid` ({ data, count }, Grid.mesh's, the same
// 6 floats): the grid's voxel water, drawn with it.
// (Weather, slice 2) `frame.rain` (optional) is `{ share, wet, time }`:
// the falling rain's strength (0..1: drawn as streaks where the sky is
// open), how wet the open ground is (0..1: the place drawn darker and
// shining there), and the page's clock (s, the drops' fall).
// (Weather, slice 3) `frame.snow` (optional) is `{ share, time, fallen,
// most, x0, z0 }`: the falling snow's strength (0..1: flakes, voxels, where
// the sky is open), the page's clock (s), the snow fallen and the most that
// lies (Grid's, hundredths of a mm), and the field's corner (m); the lying
// snow is drawn from its regions, sent by `setSnow(r, parts, clear)`
// (Grid.snowParts).
// (Weather, slice 4) `frame.wind` (optional) is `{ v, carried, drift, oct }`:
// the wind in the open now ([x, z] m/s: the rain's streaks slant with it),
// how far it has carried what falls ([x, z] m: the drops and the flakes
// drift by it), and the snow drifted and its octant (Grid.driftOf: the
// lying snow's lee shares add it). `frame.debris` (optional) is Debris's
// instances `{ data, count }` (leaves, straw, grit), drawn as small voxel
// bits, one instanced draw.
// (Hazards, slice 3) `frame.fire` (optional) is `{ flames, smoke, tint }`:
// Fire.points' points (6 floats each: x, y, z, size m, kind 0 flame / 1
// glow / 2 smoke, shade), the flames and glows drawn added (light), the
// smoke over them blended; `tint` ([r, g, b, a] or null): the eye in
// smoke, the screen hazed so, last. Round points, no textures: cheap.
// `frame.drops` (optional) is `{ positions, shades, count }`: blood drops,
// small unlit cubes (DROP voxels wide, axis-aligned) at world positions
// (Float32Array × 3, metres), each one of four dark reds by its shade
// (Uint8Array, 0..3); one instanced draw, not skinned.
// Paint: `tintBody(r, id, changes)` sets the colour of some of a body's
// instances in place ({ i, rgb } each; one bufferSubData over the span
// touched), until its next setBody. `paintArena(r, texels, walls)`
// updates the arena's paint textures from Paint.takeTexels (everything
// when `full`, else what changed): (bodies, slice 3) the faces' atlas (R8,
// 4096², tiles of 16 × 16 cells of 20 mm, a tile's place `slot` at
// ((slot % 256) × 16, ⌊slot / 256⌋ × 16), its bytes row by v) and its
// directory (R32UI, Paint.DIR_W wide: entry block × 6 + face holds 1 + the
// first of that face's tile places, ⌈w / 320 mm⌉ × ⌈h / 320 mm⌉ of them,
// u-major; 0 none), and the field's four walls (R8, one texel per 20 mm
// cell, stacked, 3200 × 1200, wall s in rows (s − 1) × 300 + up), a box or
// row spans at a time. A cell's byte is its level + 4 × its look (0 wet, 1
// tacky, 2 dry: Paint.LOOKS). The place mixes toward the look's blood by
// level (Paint.LEVELS), each face from its own cells (Place.mesh's
// `block`).
// (Bodies, slice 3) `frame.water.dye` (optional): Dye.texture's { bytes,
// w, d, x0, z0, cell, dirty }: the water mixed toward blood by it.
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
  const BONES = 40; // the most a body has: a creature's parts (Plans), or the rig's 18 and Rig.BREAK_BONES
  const BONE_TEXELS = 5, BONE_TEX_W = 2000; // (deathmatch, slice 6b) a batched bone's texels (its matrix, its rest), and the bones' texture's width (a bone never across a row)
  const STILL_REACH = 0.1; // m: (deathmatch, slice 6) kept round a frozen corpse's bounds before it is out of the view
  const GROW = 1.06; // a highlight cube's size, in voxels
  const DROP = 0.5; // a blood drop's size, in voxels
  const NO_TINT = -2; // uTintPart for a body drawn untinted
  const SKY = [0.55, 0.68, 0.82]; // the clear colour
  const MURK = window.Sight.GLSL; // the murk's uniforms and functions (Sight)
  const HEARD = MURK + window.Noise.GLSL; // and the outlines noise shows in it (Noise)
  const EDGE = window.Noise.EDGE.toFixed(2); // a cube face's border, in its face coordinates
  const PAINT_SIDE = 3200, PAINT_UP = 300; // paint texels: a wall's length and height (Paint's)
  const ATLAS = 4096, ATLAS_ROW = 256, DIR_W = 2048; // (bodies, slice 3) the faces' paint (Paint's)
  const PANE_UNIT = 11; // (town windows) the texture units their two textures are bound to
  const PANE_W = 1024; // (town windows) texels a row of the two textures of them
  const MATERIALS = 56; // the most material rows the place's shader takes (the Tower: its 30, the worn town's 8 and the inn's 15)
  const THIN_FAR = 40; // m: (dotted see-through) leaves past it are drawn solid
  // (dotted see-through) is this pixel one of the dots of a thing that hides `a` (0..1)?
  const DOTS = `bool dotAt(float a, vec2 turn) {
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  ivec2 i = ivec2(mod(floor(gl_FragCoord.xy) + turn, 4.0));
  return a > (m[i.x + 4 * i.y] + 0.5) / 16.0;
}`;
  // The pixel of the screen that pixel q of the air's pass looks through:
  // each of its neighbours falls elsewhere in the dots' pattern of four, so
  // some look at what is dotted and some through its gaps (all of them on
  // one place in it, as before, saw the leaves alone, and the far things in
  // the gaps got the leaves' thin air: a sharp blue sky in a grey fog)
  const AIR_AT = `ivec2 airAt(ivec2 q) { return min(q * uDiv + (q & (uDiv - 1)), uFull - 1); }`;
  const DRY = 20; // the most dry boxes a worn town has (a plan's `dry` lines)
  // (weather and light, slice L1) the shadows and the ambient
  const SHADOW_SIZE = 2048; // texels a side of each cascade
  const CASCADES = [{ half: 8, snap: 1 }, { half: 48, snap: 3 }]; // m: each cascade's half-width, and the step its centre moves by (whole texels)
  const SHADOW_DEPTH = 60; // m: the shadow's box reaches this far toward and away from the light
  const FAR_SHADOW_VOXELS = 2000; // the far cascade's casters: bodies of at least this many voxels (a small item's shadow far off is not drawn)
  const SHADOW_TURN = 0.002; // radians the light turns before its shadows are drawn again
  const SKY_STEP = 0.2; // m: off a surface, where the sky map is read
  const ROOFED = 0.8; // the share of the ambient a roof takes
  const OPEN_HALL = 0.75; // (the worn wheel, 2026-12-23) the same in a hall open all round by its arches (Shellshock's floor of the Tower)
  const AMBIENT_FLOOR = 0.3; // the ambient's share left where no sky is seen (light come in from round about)
  // (weather, slice 2) the falling rain: the most drops drawn (at full
  // strength), the box round the eye they are drawn in (half its width and
  // half its height, m), how fast they fall (m/s)
  const RAIN_MOST = 9000, RAIN_BOX = 12, RAIN_TALL = 7, RAIN_FALL = 8.5;
  // (weather, slice 3) the falling snow: the most flakes drawn, their box
  // round the eye (half width, half height, m), their fall (m/s); the
  // snow's regions sent to the GPU a frame (the rest wait)
  // (fix-ups: fine snow) within FINE_NEAR m of the eye the loose snow's top
  // shows its 20 mm steps, fading out by FINE_FAR
  const FINE_NEAR = 2.5, FINE_FAR = 4.5;
  const STAIN_COVERED = 1500; // (fix-ups) hundredths of a mm: a stain on the snow is buried under this much snow fallen since
  const FLAKES_MOST = 6000, FLAKE_BOX = 10, FLAKE_TALL = 6, FLAKE_FALL = 1.1, SNOW_UPLOADS = 3;
  const LIT_DAY = 0.77; // the plain things' light (drops, water, smoke) at a clear midday: drawn as before then
  // (weather and light, slice L3) light through the air (Air's: frame.air)
  const SAMPLES = 4; // a pixel's, in what is drawn off screen
  const AIR_DIV = [2, 4]; // the in-scattering's pass is drawn at 1 / this of the screen's width and height: the first up to AIR_BIG native pixels, else the second
  const AIR_BIG = 1.1e6; // screen pixels
  const AIR_STEPS = 24; // its steps along each ray
  const AIR_MARCH = 60; // m: the most it steps through (beyond it the even air alone, lit unshadowed)
  const AIR_SKY = 150; // m: the air between the eye and the sky
  const AIR_G = 0.5; // the sun's and the moon's light scattered forward (Henyey-Greenstein's g)
  const AIR_FORWARD = 0.5; // the share of that phase in it (the rest even every way)
  const AIR_ROOFED = 0.12; // the share of the sky's light the air takes in under a roof (it sees little sky)
  const AIR_BRIGHT = 0.6; // the sky's and the key light's light given back by the air, against a pale surface's
  const AIR_FLAME = 1.0; // the flames' light in the air, against on a surface
  const AIR_FLAME_REACH = 6; // m: the most a flame lights the air to (its light there a tenth of at its heart; it falls to nothing by it)
  const AIR_TAIL = 40; // m: (weather, slice 5) the air past the steps is taken as this far on, halfway (the fog lies low and in banks)
  const AIR_PLUME_NEAR = 4; // m: (deathmatch, slice 6c) a ray passing further than this from a plume's column leaves it out of its steps (its σ there under e^-10 of its heart's)
  const AIR_KEY_SEEN = 0.6; // the key light's share in the even air's colour on the see-through things
  // (fog light) light in thick air is scattered many times over, so what a
  // shadow hides is lit again from the air round it, and a shadow's edge in
  // the air blurs with the air's thickness. Out of one scattering's
  // reckoning: a shadow's look in the air is taken over a ball AIR_BLUR ×
  // (1 − e^(−σ AIR_BLUR_DEEP)) m wide (none in clear air, most in fog), and
  // AIR_REFILL × (1 − e^(−σ AIR_REFILL_DEEP)) of what it hides is lit again
  const AIR_BLUR = 1.2, AIR_BLUR_DEEP = 2.0; // m, m
  const AIR_REFILL = 0.6, AIR_REFILL_DEEP = 1.5; // share, m
  // (weather and light, slice L2) the flames' light (FireLight's lights)
  // (fix 5, 2026-12-09: 32, so every lamp of the ring and the fires with
  // them light wherever the eye is; 16 left the far walls unlit)
  const FLAMES_MAX = 32; // the most flames lighting a frame: the brightest at the eye
  const NEAR = new Int32Array(FLAMES_MAX); // (nearFlames) those that reach the piece being drawn
  const FLAME_EDGE = 0.6; // (the last ones fade in over this share of the first left out's rank)
  const FLAME_SHADOWS = 8; // of those, the most casting shadows (the brightest)
  const CUBE_SIZE = 256; // texels a side of each of a flame's six shadow faces
  // (fix 2) 0.5 m: what is nearer a flame than this (its own sconce, the
  // torch's stick, the hand holding it) casts no shadow from it
  const CUBE_NEAR = 0.5; // m: a flame's shadow's near plane
  // (fix 2) soft flame shadows (PCSS): blockers searched over this angle
  // (radians, seen from the flame), the penumbra's widest (radians), and a
  // share of each flame's light that reaches every way (bounced off the
  // floor, the walls and the snow round it: no normal and no shadow)
  const FLAME_SEARCH = 0.12, FLAME_SOFTEST = 0.3, FLAME_FILL = 0.2;
  // (deathmatch, slice 6c) a surface's soft shadow from a flame is not
  // looked up where all the light the shadow could take is under this (of
  // white, before the surface's own colour): leaving it out there changes
  // the colour by at most about a third of one of the screen's 255 steps
  const FLAME_SHADOW_LEAST = 0.0015;
  const FLAME_SIZE = 0.1; // m: a flame's radius when its light gives none (FireLight's `size`)
  const FLAME_FALL = 0.25; // 1/m²: a flame's light falls off as 1 / (1 + d² × this), to nothing at its reach
  const FLAME_CAST = 1.5; // m: how far a body reaches round its origin (one further from a flame's face casts nothing in it)
  const FLAME_CAST_REACH = 6; // m: a body further than this from a flame casts no shadow from it (its light is faint there)
  const FLAME_KEEP = 1.25; // a flame casting shadows last frame ranks this much brighter (so they do not change hands)
  const FLAME_LEAST_CAST = 0.5; // a flame dimmer than this (its colour's sum) casts no shadow (hot metal)
  // the light when the frame gives none: a clear day, as before the sky
  const DEFAULT_LIGHT = Object.freeze({
    key: [0.35 / 1.0124, 0.8 / 1.0124, 0.5 / 1.0124], color: [0.64, 0.61, 0.55], sky: [0.46, 0.51, 0.58], ground: [0.30, 0.28, 0.25],
    zenith: [0.30, 0.50, 0.82], horizon: SKY, sun: [0.35 / 1.0124, 0.8 / 1.0124, 0.5 / 1.0124], moon: [0, -1, 0], sunColor: [0, 0, 0], moonColor: [0, 0, 0], stars: 0, turn: 0,
  });

  // (L3) the even air over the see-through things drawn after the air's
  // pass (water, ribbons, flames and smoke): faded toward the air's colour
  // by their distance from the eye (exp(−σ d)); σ 0: as before.
  const AIR_SEEN = `uniform highp vec4 uAirEven; // the even air's colour (rgb) and σ (w, 1/m)
uniform highp vec3 uAirEye;
highp float airSeen(highp vec3 p) { return uAirEven.w > 0.0 ? exp(-uAirEven.w * distance(p, uAirEye)) : 1.0; }
vec3 aired(vec3 c, highp vec3 p) {
  if (!(uAirEven.w > 0.0)) return c;
  highp float t = airSeen(p);
  return c * t + uAirEven.rgb * (1.0 - t);
}
`;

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

  // (weather and light, slice L1) The light of the sun or the moon, the
  // sky's ambient and the shadows (frame.light: Sky.at's). `lightAt(n, f,
  // p)` is the light (rgb) on a surface at world point p, n the normal it is
  // lit by, f its geometric face's normal (the shadow map's offset); `wrap`
  // softens the direct light's edge (the voxels' half-lit look).
  // The key light: uKey toward it, uKeyColor its colour × strength (0 when
  // below the horizon). Ambient: mix(uGroundAmb, uSkyAmb) by the normal's
  // height, times how much sky the point sees (skySeen: the sky map's tops
  // round it, Sky.map; under a roof a little, between high walls less).
  // Shadows: two cascades of one depth atlas (SHADOW_SIZE square each, side
  // by side), uShadowVP their light's view-projections; uShadowInfo is (on,
  // cascade 0's texel in m, cascade 1's, SHADOW_SIZE).
  // (L4) darkness's figures, Sight's (the one sight measure), so the view
  // and the clone's senses hide by the same rule
  const DARK_SIGMA = window.Sight ? Sight.DARK_SIGMA : 0.086, DARK_LEAST = 0.005;
const WET_FLAME_KNEE = "0.25", WET_FLAME_MOST = "0.55"; // (Ed, 2026-12-18) past the knee a wet floor's lamp shine rolls off towards the most (it was unbounded: blown out white)
const FLAME_SEEN = window.Sight && Sight.FLAME_SEEN ? Sight.FLAME_SEEN : 2; // (fix 5) a flame's light counts this many times in the darkness's measure (Sight's)
  // (painted look: docs and the experiment at game/diorama/) a voxel's
  // colour nudged per voxel and mottled by noise fixed to the thing (p, m),
  // \`grain\` its strength (0 none); and the light painted: a cool shadow,
  // a warm light, a warm band where one turns to the other. uPaint 0: the
  // plain look, as before.
  const PAINT_GLSL = `uniform float uPaint;
uint paintH(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}
highp float paintHash(ivec3 c, uint s) { return float(paintH(uvec3(c + 65536) + uvec3(s * 7919u, s * 104729u, s * 1299709u)) & 0xffffffu) / 16777215.0; }
float paintNoise(highp vec3 p) {
  highp vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec3 c = ivec3(i);
  float a = mix(mix(paintHash(c, 1u), paintHash(c + ivec3(1, 0, 0), 1u), f.x), mix(paintHash(c + ivec3(0, 1, 0), 1u), paintHash(c + ivec3(1, 1, 0), 1u), f.x), f.y);
  float b = mix(mix(paintHash(c + ivec3(0, 0, 1), 1u), paintHash(c + ivec3(1, 0, 1), 1u), f.x), mix(paintHash(c + ivec3(0, 1, 1), 1u), paintHash(c + ivec3(1, 1, 1), 1u), f.x), f.y);
  return mix(a, b, f.z);
}
float paintFbm(highp vec3 p) { return 0.55 * paintNoise(p) + 0.3 * paintNoise(p * 2.13 + 11.7) + 0.15 * paintNoise(p * 4.37 + 3.1); }
vec3 paintColour(vec3 c, highp vec3 p, ivec3 cell, float grain) {
  float v = paintHash(cell, 3u) * 2.0 - 1.0, hue = paintHash(cell, 5u) * 2.0 - 1.0;
  c *= 1.0 + 0.05 * grain * v;
  c *= mix(vec3(1.0), hue > 0.0 ? vec3(1.04, 1.0, 0.95) : vec3(0.96, 0.99, 1.05), abs(hue) * 0.4 * grain);
  float big = paintFbm(p * 2.2 + 5.0), mid = paintFbm(p * 7.0) - 0.5;
  c *= 1.0 + grain * (0.22 * (big - 0.5) + 0.12 * mid);
  c *= mix(vec3(1.0), mix(vec3(1.04, 1.0, 0.92), vec3(0.94, 0.98, 1.06), big), min(grain, 1.0));
  return max(c, vec3(0.0));
}
vec3 paintLight(vec3 c, vec3 light) {
  const vec3 Y = vec3(0.2126, 0.7152, 0.0722);
  float l = dot(light, Y), full = max(dot(uKeyColor + uSkyAmb, Y), 0.05);
  float t = smoothstep(0.12, 0.85, l / full);
  vec3 col = c * light * mix(vec3(0.9, 0.95, 1.1), vec3(1.06, 1.0, 0.9), t);
  col += c * vec3(0.35, 0.12, 0.02) * t * (1.0 - t) * 2.0 * l;
  float y = dot(col, Y);
  return max(mix(vec3(y), col, 1.12), vec3(0.0));
}
`;
  const LIT = `uniform highp vec3 uKey;
uniform vec3 uKeyColor;
uniform vec3 uSkyAmb;
uniform float uOpenHall; // (the worn wheel) the ambient's least share in a roofed place open all round by great arches (0: AMBIENT_FLOOR)
${PAINT_GLSL}uniform vec3 uGroundAmb;
uniform highp sampler2DShadow uShadow;
uniform highp mat4 uShadowVP[2];
uniform highp vec4 uShadowInfo;
uniform highp sampler2D uSkyMap;
uniform highp vec4 uSkyBox; // the sky map's x0, z0 and 1 / its size (m); z 0: none
// (L2) the flames: where (xyz) and their reach (w, m); their light (rgb ×
// strength) and shadow slot (w; −1 none; fix 2: its fraction the flame's
// radius, m); how many
uniform highp vec4 uFlame[${FLAMES_MAX}];
uniform vec4 uFlameColor[${FLAMES_MAX}];
uniform int uFlames;
#ifdef NEAR_FLAMES
// (the cheaper wall shader) which of them reach the piece being drawn
// (nearFlames): the only ones its pixels look at
uniform int uNear[${FLAMES_MAX}];
uniform int uNearCount;
#endif
uniform float uFlameKnee; // (the Tower's lamps, 2026-12-18) where bright flame light starts to roll off (0: never, as it was)
uniform float uShadowLeast; // (deathmatch, slice 6c) FLAME_SHADOW_LEAST (below 0 with r.leastOff: every one looked up)
uniform highp sampler2DShadow uCube;
// (L4) darkness hides as fog does (Sight's one measure: Sight.darkSigma):
// the eye (xyz) and the share of the light its own light dims (w: a lit
// torch in its hand, Sight's dazzle_pm; 0 none); the light that hides
// nothing for the eye as the sky has it (Sight.adapted)
uniform highp vec4 uDark;
uniform float uDarkFull;
float darkSeen(vec3 light, highp vec3 p) {
  float l = max(${DARK_LEAST.toFixed(4)}, dot(light, vec3(0.299, 0.587, 0.114)) * (1.0 - uDark.w));
  if (l >= uDarkFull) return 1.0;
  return exp(-${DARK_SIGMA.toFixed(4)} * (uDarkFull / l - 1.0) * distance(p, uDark.xyz));
}
highp float skyTop(highp vec2 xz) { return texture(uSkyMap, (xz - uSkyBox.xy) * uSkyBox.zw).r; }
// how much of the sky a point sees (0..1), from the tops of the columns round it
float skySeen(highp vec3 p, vec3 n) {
  if (!(uSkyBox.z > 0.0)) return 1.0;
  highp vec3 q = p + n * ${SKY_STEP.toFixed(2)};
  float over = smoothstep(0.02, 0.3, skyTop(q.xz) - q.y);
  float seen = 0.0, sum = 0.0;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.7853982;
    vec2 d = vec2(cos(a), sin(a));
    highp float e = max(max(skyTop(q.xz + d * 0.7) - q.y, 0.0) / 0.7, max(skyTop(q.xz + d * 2.2) - q.y, 0.0) / 2.2);
    e = max(e, max(skyTop(q.xz + d * 5.0) - q.y, 0.0) / 5.0);
    float w = 0.3 + max(dot(d, n.xz), 0.0);
    seen += w * (1.0 - e / sqrt(1.0 + e * e));
    sum += w;
  }
  return seen / sum * (1.0 - ${ROOFED.toFixed(2)} * over);
}
// how lit by the key light (0 in shadow .. 1), from the cascade that holds p
float shadowAt(highp vec3 p, vec3 f) {
  if (uShadowInfo.x < 0.5) return 1.0;
  for (int i = 0; i < 2; i++) {
    highp vec3 q = p + f * uShadowInfo[i + 1] * 1.5;
    highp vec4 s = uShadowVP[i] * vec4(q, 1.0);
    highp vec3 c = s.xyz * 0.5 + 0.5;
    if (c.x > 0.01 && c.y > 0.01 && c.x < 0.99 && c.y < 0.99 && c.z < 1.0) {
      highp vec2 uv = vec2((c.x + float(i)) * 0.5, c.y);
      highp vec2 t = vec2(0.5, 1.0) / uShadowInfo.w; // (fix 2: four looks a texel out, each filtered: a softer edge)
      highp float z = c.z - 0.0002;
      return 0.25 * (texture(uShadow, vec3(uv + vec2(-t.x, -t.y), z)) + texture(uShadow, vec3(uv + vec2(t.x, -t.y), z))
        + texture(uShadow, vec3(uv + vec2(-t.x, t.y), z)) + texture(uShadow, vec3(uv + vec2(t.x, t.y), z)));
    }
  }
  return 1.0;
}
// (L2) a direction from a flame (v) into its slot's cube atlas: the atlas's
// uv (xy) and the distance along the face's axis (z, m) (FireLight's faces:
// +x −x +y −y +z −z, each CUBE_SIZE square, a slot's six in a row)
highp vec3 cubeAt(float slot, highp vec3 v) {
  highp vec3 a = abs(v);
  highp float ma;
  highp vec2 st;
  float face;
  if (a.x >= a.y && a.x >= a.z) { ma = a.x; face = v.x > 0.0 ? 0.0 : 1.0; st = vec2(v.x > 0.0 ? v.z : -v.z, v.y); }
  else if (a.y >= a.z) { ma = a.y; face = v.y > 0.0 ? 2.0 : 3.0; st = vec2(v.y > 0.0 ? v.x : -v.x, v.z); }
  else { ma = a.z; face = v.z > 0.0 ? 4.0 : 5.0; st = vec2(v.z > 0.0 ? -v.x : v.x, v.y); }
  highp vec2 uv = clamp(st / ma * 0.5 + 0.5, vec2(${(1.5 / CUBE_SIZE).toFixed(5)}), vec2(${(1 - 1.5 / CUBE_SIZE).toFixed(5)}));
  return vec3((face + uv.x) / 6.0, (slot + uv.y) / ${FLAME_SHADOWS.toFixed(1)}, ma);
}
// the depth stored for a distance ma along a face's axis, and back
highp float cubeDepth(highp float ma, highp float far) {
  highp float n = ${CUBE_NEAR.toFixed(3)}, m = max(ma, n);
  return ((far + n) / (far - n) - 2.0 * far * n / ((far - n) * m)) * 0.5 + 0.5;
}
highp float cubeDist(highp float z, highp float far) {
  highp float n = ${CUBE_NEAR.toFixed(3)};
  return 2.0 * far * n / ((far + n) - (z * 2.0 - 1.0) * (far - n));
}
// (L2) how lit by flame slot "slot" (0 in its shadow .. 1), v the point less
// the flame (m), far its reach: one look (the air's pass)
float flameShadow(float slot, highp vec3 v, highp float far) {
  highp vec3 c = cubeAt(slot, v);
  return texture(uCube, vec3(c.xy, cubeDepth(c.z * 0.985 - 0.015, far)));
}
// (fix 2) the same, soft (a surface's): the flame is a ball of radius
// \`size\` (m), so a shadow's edge blurs with the gap between what casts it
// and where it falls (PCSS): the casters are searched round v (their
// distances read raw, uCubeDepth), then the shadow is looked up over the
// penumbra's angle. Each look is the ray from the flame toward the
// surface's plane (f its face's normal, through the point), so a surface at
// a slant does not shadow itself. A caster close to the flame blurs most.
uniform highp sampler2D uCubeDepth;
float flameShadowSoft(float slot, highp vec3 v, vec3 f, highp float far, float size) {
  highp float d = length(v);
  highp vec3 u0 = v / d;
  highp vec3 t1 = normalize(cross(u0, abs(u0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  highp vec3 t2 = cross(u0, t1);
  highp float fv = dot(f, v);
  // (a surface at a slant to the flame: its depth changes fast across a
  // texel, so it is given room by its slant, the texel's angle twice over)
  highp float tol = min(0.3, ${(2 * 2 / CUBE_SIZE).toFixed(4)} / max(abs(dot(f, u0)), 0.05));
  float rot = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 cs = vec2(cos(rot), sin(rot));
  // the casters: their mean distance from the flame (m). A thing on a look
  // \`a\` radians off v at distance b casts on the point only if it stands
  // in the cone between the flame's ball and the point (a b ≤ size (1 − b /
  // d)): what stands beside the cone (a wall the point lies along, a post
  // further on) does not count
  highp float sum = 0.0, cnt = 0.0, search = min(${FLAME_SEARCH.toFixed(3)}, size / ${CUBE_NEAR.toFixed(3)});
  for (int k = 0; k < 6; k++) {
    float a = float(k) * 2.3999632, rr = k == 0 ? 0.0 : sqrt((float(k) - 0.5) / 5.0);
    vec2 o = rr * vec2(cos(a) * cs.x - sin(a) * cs.y, cos(a) * cs.y + sin(a) * cs.x);
    highp vec3 w = u0 + (t1 * o.x + t2 * o.y) * search;
    highp vec3 c = cubeAt(slot, w);
    // (the depth is along the face's axis; as a distance along the look)
    highp float lw = length(w), b = cubeDist(texture(uCubeDepth, c.xy).r, far) * lw / c.z;
    if (b < d * (0.97 - tol) - 0.03 && rr * search * b <= size * (1.0 - b / d) + ${(2 / CUBE_SIZE).toFixed(4)} * b) { sum += b; cnt += 1.0; }
  }
  if (cnt < 0.5) return 1.0;
  highp float db = max(sum / cnt, ${CUBE_NEAR.toFixed(3)});
  // the penumbra's angle seen from the flame
  float pen = clamp(size * (d - db) / (db * d), 0.004, ${FLAME_SOFTEST.toFixed(3)});
  float lit = 0.0;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 2.3999632, rr = sqrt((float(k) + 0.5) / 8.0);
    vec2 o = rr * vec2(cos(a) * cs.x - sin(a) * cs.y, cos(a) * cs.y + sin(a) * cs.x);
    highp vec3 w = u0 + (t1 * o.x + t2 * o.y) * pen;
    // where this look meets the surface's plane
    highp float fw = dot(f, w);
    highp float lw = length(w), sw = fw * fv > 1e-6 ? min(fv / fw, d * 1.25 / lw) : d / lw;
    highp vec3 c = cubeAt(slot, w * sw);
    lit += texture(uCube, vec3(c.xy, cubeDepth(c.z * (0.985 - tol) - 0.015, far)));
  }
  return lit / 8.0;
}
// (L2) the flames' light on a surface (as lightAt's, without the sky);
// (fix 5) \`seen\` adds each flame's light there as the eye judges darkness
// by it (Sight.lightOn's: no shadow, no turn of the face)
vec3 flamesAt(vec3 n, vec3 f, highp vec3 p, float wrap, inout vec3 seen) {
  vec3 sum = vec3(0.0);
  for (int k = 0; k < ${FLAMES_MAX}; k++) {
#ifdef NEAR_FLAMES
    if (k >= uNearCount) break;
    int i = uNear[k];
#else
    if (k >= uFlames) break;
    int i = k;
#endif
    highp vec3 v = p - uFlame[i].xyz;
    highp float r = uFlame[i].w, d2 = dot(v, v);
    if (d2 >= r * r) continue;
    highp float d = sqrt(d2);
    float x = 1.0 - d2 / (r * r);
    float att = x * x / (1.0 + d2 * ${FLAME_FALL.toFixed(3)});
    seen += uFlameColor[i].rgb * att;
    float lam = max((dot(n, -v / max(d, 1e-3)) + wrap) / (1.0 + wrap), 0.0);
    // (fix 2) a little of it every way, the rest by the face's turn and the shadow
    float sh = 1.0;
    float w = uFlameColor[i].w;
    // (deathmatch, slice 6c) not far out in its reach, where its shadow
    // would take less than FLAME_SHADOW_LEAST
    vec3 fc = uFlameColor[i].rgb;
    if (lam > 0.0 && w >= 0.0 && max(fc.r, max(fc.g, fc.b)) * att * lam * ${(1 - FLAME_FILL).toFixed(3)} >= uShadowLeast) sh = flameShadowSoft(floor(w), v + f * (0.02 + 0.01 * d), f, r, max(fract(w), 0.02));
    sum += uFlameColor[i].rgb * (att * (lam * sh * ${(1 - FLAME_FILL).toFixed(3)} + ${FLAME_FILL.toFixed(3)}));
  }
  return sum;
}
// (fix 2) the darkness's share of the last lightAt (for a sheen or a
// reflection laid over the lit colour)
float litSeen = 1.0;
// (and the sky it saw and its share of the sun, for the same)
float litSky = 1.0, litSun = 0.0;
vec3 lightAt(vec3 n, vec3 f, highp vec3 p, float wrap) {
  float sees = skySeen(p, f);
  litSky = sees;
  vec3 amb = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5) * mix(max(uOpenHall, ${AMBIENT_FLOOR.toFixed(2)}), 1.0, sees);
  float d = max((dot(n, uKey) + wrap) / (1.0 + wrap), 0.0);
  float sh = d > 0.0 && dot(uKeyColor, vec3(1.0)) > 0.0 ? shadowAt(p, f) : 1.0;
  litSun = d > 0.0 ? sh : 0.0;
  vec3 light = amb + uKeyColor * d * sh;
  vec3 seen = vec3(0.0);
  vec3 fl = uFlames > 0 ? flamesAt(n, f, p, wrap, seen) : vec3(0.0);
  // (a wall by a lamp not burnt out flat yellow: past uFlameKnee the
  // flames' light rolls off toward knee + 0.5, the colour kept)
  if (uFlameKnee > 0.0) { float m = max(fl.r, max(fl.g, fl.b)); if (m > uFlameKnee) fl *= (uFlameKnee + (m - uFlameKnee) / (1.0 + 2.0 * (m - uFlameKnee))) / m; }
  // (L4: what little light is on a thing hides it with distance; fix 5:
  // judged by the light round the point, as Sight.lightOn judges a body's:
  // the flames' unshadowed and every way, counted FLAME_SEEN times, so a
  // torch-lit wall, or a shadow beside a torch, is not lost in the dark)
  litSeen = darkSeen(light + seen * ${FLAME_SEEN.toFixed(2)}, p);
  return (light + fl) * litSeen;
}
`;

  // (performance pass, slice 2) A body's look (its pallor, its cold, its
  // bands: `setLook`) mixed into its skin here, as Voxels.exposed would bake
  // it, so a change of look rebuilds and uploads nothing. Each skin instance
  // carries its colour before the look (aPre, 0..255) and its code (aShade.x,
  // Voxels.SHADE's: bruise, sore, crushed / charred / over), and its paint
  // (aShade.y: level | look << 2, Render.tintBody); every other instance, and
  // every instance of a body with no look, is drawn at aColor as before.
  // Rounded where exposed and Paint.tint round. Without Voxels or Paint
  // loaded (a test of other shaders) it is left out.
  const MAX_BANDS = 15; // the most bands a body's look carries (more: main.js bakes them, as before)
  const LOOK_TEXELS = 1 + MAX_BANDS; // (a batch's look per body: its snow cap, pallor, cold and band count, then its bands)
  const SH = window.Voxels && window.Voxels.SHADE, PT = window.Paint && window.Paint.LEVELS && window.Paint.LOOKS ? window.Paint : null;
  const f3 = (v) => `vec3(${v.map((x) => Number(x).toFixed(1)).join(", ")})`;
  const fl = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  const SKIN_GLSL = SH && PT ? `const vec3 SK_PALE = ${f3(SH.PALE)}, SK_COLD = ${f3(SH.COLD_RGB)}, SK_BAND = ${f3(SH.BAND)}, SK_STAINED = ${f3(SH.BAND_STAINED)};
const vec3 SK_SORE = ${f3(SH.SORE)}, SK_CHAR = ${f3(SH.CHAR)};
const vec3 SK_BRUISE[3] = vec3[3](${SH.BRUISE.map(f3).join(", ")});
const float SK_BRUISE_MIX[3] = float[3](${SH.BRUISE_MIX.map(fl).join(", ")});
const float SK_SORE_MIX[3] = float[3](${SH.SORE_MIX.map(fl).join(", ")});
const float SK_COLD_PART[16] = float[16](${SH.COLD_PART.map(fl).join(", ")});
const vec3 SK_LOOKS[4] = vec3[4](${PT.LOOKS.map(f3).join(", ")});
const float SK_LEVELS[4] = float[4](${PT.LEVELS.map(fl).join(", ")});
vec3 jsRound(vec3 x) { return floor(x + 0.5); }
// the skin's colour (0..255) with the look: band 0 none, 1 cream, 2 stained
vec3 skinShade(vec3 pre, uint code, uint paint, uint part, float pale, float cold, int band) {
  vec3 x = pre;
  if (pale > 0.0) x = x + (SK_PALE - x) * pale;
  if (cold > 0.0) { float m = 0.7 * cold * (part < 16u ? SK_COLD_PART[part] : 0.5); x = x + (SK_COLD - x) * m; }
  if (band == 1) x = SK_BAND;
  else if (band == 2) x = SK_STAINED;
  uint bruise = (code >> 1) & 3u, sore = (code >> 3) & 3u, op = (code >> 5) & 3u;
  if (bruise > 0u) x = x + (SK_BRUISE[bruise - 1u] - x) * SK_BRUISE_MIX[bruise - 1u];
  vec3 k = jsRound(x + (SK_SORE - x) * (sore > 0u ? SK_SORE_MIX[sore - 1u] : 0.0));
  if (op == 1u) k = floor(k * 0.5);
  else if (op == 2u) k = jsRound(k + (SK_CHAR - k) * ${fl(SH.CHAR_MIX)});
  else if (op == 3u) k = jsRound(k * ${fl(SH.OVER_DARK)});
  uint level = paint & 3u;
  if (level > 0u) k = jsRound(k + (SK_LOOKS[(paint >> 2) & 3u] - k) * SK_LEVELS[level]);
  return k;
}
` : "";

  // (deathmatch, slice 6b) `batch`: the still bodies' merged instances
  // (stillFrame): aBone and aBone2 index every bone of the batch, each bone
  // BONE_TEXELS texels of uBoneTex (its matrix's four columns, then its rest
  // origin, w: its body's place in the batch); uLookTex, a texel a body:
  // its snow cap, or below 0 drawn apart this frame
  const voxelVs = (batch) => `#version 300 es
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
layout(location = 11) in uint aFaces; // (deathmatch, slice 6b) its faces against a drawn neighbour that moves with it (faceMasks)
layout(location = 12) in vec3 aPre; // (performance pass, slice 2) a skin instance's colour before the look (0..255)
layout(location = 13) in uvec2 aShade; // its code and its paint (SKIN_GLSL)
uniform bool uFaces; // whether those faces are left out
uniform mat4 uViewProj;
invariant gl_Position; // (slice 6b: the same depth in the depth pass, DEPTH_FIRST)
${batch ? `uniform highp sampler2D uBoneTex;
uniform highp sampler2D uLookTex; // each body's snow cap, or below 0 drawn apart
uniform bool uApart; // a body drawn apart is left out
flat out float vSnowCap;
mat4 boneAt(uint i) {
  int t = int(i) * ${BONE_TEXELS};
  ivec2 c = ivec2(t % ${BONE_TEX_W}, t / ${BONE_TEX_W});
  return mat4(texelFetch(uBoneTex, c, 0), texelFetch(uBoneTex, c + ivec2(1, 0), 0), texelFetch(uBoneTex, c + ivec2(2, 0), 0), texelFetch(uBoneTex, c + ivec2(3, 0), 0));
}
vec4 restAt(uint i) {
  int t = int(i) * ${BONE_TEXELS} + 4;
  return texelFetch(uBoneTex, ivec2(t % ${BONE_TEX_W}, t / ${BONE_TEX_W}), 0);
}
// (performance pass, slice 2) its body's look: texel 0 its snow cap, pallor,
// cold and band count, then a texel a band (part, row, stained)
int lookBody = 0;
vec4 lookAt(int k) {
  int t = lookBody * ${LOOK_TEXELS} + k;
  return texelFetch(uLookTex, ivec2(t % ${BONE_TEX_W}, t / ${BONE_TEX_W}), 0);
}` : `uniform mat4 uBones[${BONES}];
uniform vec3 uRest[${BONES}];
uniform vec4 uLook; // (performance pass, slice 2) its pallor, cold and band count
uniform vec4 uBands[${MAX_BANDS}]; // its bands: part, row, stained
vec4 lookAt(int k) { return k == 0 ? uLook : uBands[k - 1]; }`}
${SKIN_GLSL}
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
out float vDepth;
flat out vec3 vCell; // (fix-ups: snow on things) the voxel, for its own share of a cap
void main() {
  if (uFaces && ((aFaces >> uint(gl_VertexID / 6)) & 1u) != 0u) {
    // (a face no one can see: its triangles drawn as nothing)
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  uint part = min(aPart, 15u);
  vCell = aCell + vec3(float(part) * 37.0, 0.0, 0.0);
  vDepth = 0.0;
  vColor = aColor;
  vCorner = aCorner;
  vAo = aAo;
  vTint = uTintPart == -1 || uTintPart == int(part) ? 1.0 : 0.0;
${batch ? `  vec4 rest1 = restAt(aBone);
  lookBody = int(rest1.w);
  vec4 look0 = lookAt(0);
  float look = look0.r;
  vSnowCap = max(look, 0.0);` : `  vec4 look0 = vec4(0.0, uLook.xyz);`}
${SKIN_GLSL ? `  if ((aShade.x & 1u) != 0u && (look0.y > 0.0 || look0.z > 0.0 || look0.w > 0.0)) {
    int band = 0, bands = int(look0.w);
    for (int k = 1; k <= ${MAX_BANDS}; k++) {
      if (k > bands) break;
      vec4 b = lookAt(k);
      if (int(b.x) == int(aPart) && abs(b.y - aCell.y) <= 1.0) { band = b.z > 0.5 ? 2 : 1; break; }
    }
    vColor = skinShade(aPre, aShade.x, aShade.y, aPart, look0.y, look0.z, band) / 255.0;
  }
` : ""}${batch ? `  if (uApart && look < 0.0) {` : `  if (((uHide >> part) & 1u) != 0u) {`}
    vNormal = vec3(0.0, 1.0, 0.0);
    vSmooth = vec3(0.0);
    vWorld = vec3(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // Every voxel moves as a solid cube: with its first bone alone, or (in the
  // band round a joint: Voxels.exposed) turned part of the way from that
  // bone to the second, by the weight, about the joint itself, so the band
  // keeps its own grid and nothing shears or shrinks. The second bone's
  // frame is taken in the first's (its turn a quaternion, joints turning
  // less than half a turn; the difference of their rest origins between
  // them), and the two blended as rigid motions (dual quaternions).
${batch ? `  mat4 b1 = boneAt(aBone);` : `  uint i1 = min(aBone, ${BONES - 1}u);
  mat4 b1 = uBones[i1];`}
  float w = aWeight;
  vec3 local = (aCell + aPush * 0.0625 + aCorner * uGrow) * uVoxel;
  mat3 turn = mat3(b1);
  if (w > 0.0) {
${batch ? `    mat4 b2 = boneAt(aBone2);
    vec3 r12 = rest1.xyz - restAt(aBone2).xyz;` : `    uint i2 = min(aBone2, ${BONES - 1}u);
    mat4 b2 = uBones[i2];
    vec3 r12 = uRest[i1] - uRest[i2];`}
    mat3 rel = transpose(turn) * mat3(b2);
    vec3 off = transpose(turn) * ((b2 * vec4(r12, 1.0)).xyz - b1[3].xyz);
    vec4 q = normalize(vec4(rel[1][2] - rel[2][1], rel[2][0] - rel[0][2], rel[0][1] - rel[1][0], 1.0 + rel[0][0] + rel[1][1] + rel[2][2]));
    vec4 r = mix(vec4(0.0, 0.0, 0.0, 1.0), q, w);
    float size = dot(r, r);
    // the dual part, w (off, 0) q / 2, by r's conjugate: the way it moves
    vec4 d = w * vec4(off * q.w + cross(off, q.xyz), -dot(off, q.xyz));
    vec3 way = (d.xyz * r.w - r.xyz * d.w - cross(d.xyz, r.xyz)) / size;
    r /= sqrt(size);
    local += 2.0 * cross(r.xyz, cross(r.xyz, local) + r.w * local) + way;
    vec3 a = 2.0 * r.xyz;
    turn = turn * mat3(
      1.0 - a.y * r.y - a.z * r.z, a.x * r.y + a.z * r.w, a.x * r.z - a.y * r.w,
      a.x * r.y - a.z * r.w, 1.0 - a.x * r.x - a.z * r.z, a.y * r.z + a.x * r.w,
      a.x * r.z + a.y * r.w, a.y * r.z - a.x * r.w, 1.0 - a.x * r.x - a.y * r.y);
  }
  vec4 p = b1 * vec4(local, 1.0);
  vNormal = turn * aNormal;
  vSmooth = turn * aSmooth;
  vWorld = p.xyz;
  gl_Position = uViewProj * p;
  vDepth = gl_Position.w;
}`;
  const VOXEL_VS = voxelVs(false);
  const BATCH_VS = voxelVs(true);

  // Light follows the sculpted surface: the smooth normal (from occupancy)
  // carries three quarters of the weight, the cube face one quarter so the
  // voxels stay faintly readable. Half-Lambert diffuse, darkened in creases
  // by the per-voxel ambient occlusion. A zero smooth normal (no clear
  // outside) leaves the face normal alone.
  const VOXEL_FS = `#version 300 es
precision mediump float;
${HEARD}${LIT}
in vec3 vNormal;
in vec3 vSmooth;
in vec3 vColor;
in float vAo;
in highp vec3 vWorld;
in vec3 vCorner;
flat in float vTint;
in float vDepth;
flat in vec3 vCell;
uniform float uSnowCap; // (fix-ups) the snow settled on this body or thing: 0 none, 1 a voxel's top each covered
uniform vec4 uTint; // the tint's colour and amount
uniform vec4 uClear; // the clear centre: in, out (half-heights), near (m), strength (0: off)
uniform vec2 uViewport;
out vec4 outColor;
// a 4×4 ordered-dither threshold at pixel p, in (0, 1)
float bayer4(vec2 p) {
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  ivec2 i = ivec2(mod(p, 4.0));
  return (m[i.x + 4 * i.y] + 0.5) / 16.0;
}
${CUBE_EDGE}void main() {
  if (uClear.w > 0.0) {
    // (first person: the viewer's own arms and items see-through over the
    // middle of the screen near the eye, Camera.CLEAR)
    vec2 ndc = gl_FragCoord.xy / uViewport * 2.0 - 1.0;
    ndc.x *= uViewport.x / uViewport.y;
    float fade = uClear.w * (1.0 - smoothstep(uClear.x, uClear.y, length(ndc))) * (1.0 - smoothstep(uClear.z, uClear.z + 0.35, vDepth));
    if (fade > bayer4(gl_FragCoord.xy)) discard;
  }
  vec3 face = normalize(vNormal);
  vec3 m = mix(face, vSmooth, 0.75);
  float len = length(m);
  vec3 n = len > 1e-4 ? m / len : face;
  // (creatures, slice 3) an ao of 0 (Voxels.GLOW, below its floor) is a
  // glow: drawn at its own colour, unlit. (Weather and light, L1: the
  // rest lit by the sun or the moon, the sky and the shadows, lightAt;
  // the direct light wrapped a little past the edge, the old half-Lambert's
  // softness)
  vec3 shade = vAo < 0.05 ? vec3(1.0) : lightAt(n, face, vWorld, 0.35) * mix(0.55, 1.0, vAo);
  vec3 c;
  if (uPaint > 0.5 && vAo >= 0.05) {
    // (painted look) noise fixed to the body's own cells, so it moves with it
    vec3 albedo = paintColour(vColor, (vCell + vCorner) * 0.02, ivec3(floor(vCell + 0.5)), 1.0);
    c = min(paintLight(albedo, shade), vec3(1.0));
  } else c = min(vColor * shade, vec3(1.0));
  // (fix-ups: snow on things) a voxel's top facing the sky, kept still in
  // the snowfall, whitens voxel by voxel as the snow settles (a share of
  // them first, all at uSnowCap 1)
  if (uSnowCap > 0.0 && face.y > 0.6 && vAo >= 0.05 && fract(sin(dot(vCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453) < uSnowCap * 1.15 - 0.1) {
    c = min(vec3(0.86, 0.88, 0.92) * lightAt(vec3(0.0, 1.0, 0.0), face, vWorld, 0.5), vec3(1.0));
  }
  if (vTint > 0.5) c = mix(c, uTint.rgb, uTint.a);
  outColor = vec4(sensed(c, vWorld, cubeEdge(vCorner)), 1.0);
}`;
  // (deathmatch, slice 6b) the batch's: each body's snow cap from its bones
  const BATCH_FS = VOXEL_FS.replace("uniform float uSnowCap;", "flat in float vSnowCap;\n#define uSnowCap vSnowCap\n");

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
${AIR_SEEN}
in highp vec3 vWorld;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vec4(murked(aired(vColor.rgb, vWorld), vWorld), vColor.a);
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
  // (creatures, slice 4: shade 4 is oil, near black) (firearms, slice 2:
  // Gun's debris: 5 stone chips, 6 timber splinters, 7 earth, 8 a spark)
  // (shellshock: 9 a black ceramic chip, 10 gold aramid fibre)
  // (modern guns: 11-13 plasma sparks, green, red, blue; 14-17 a seared
  // gib cooling: white-hot, orange, red, char) (expressive gibs: 18 gut,
  // 19 heart/lung, 20 purple liver/spleen, 21 brain: big wet lumps; 22 a
  // small torn scrap)
  const vec3 reds[23] = vec3[23](vec3(0.42, 0.02, 0.03), vec3(0.34, 0.01, 0.02), vec3(0.50, 0.04, 0.04), vec3(0.28, 0.01, 0.015), vec3(0.086, 0.078, 0.07),
    vec3(0.62, 0.60, 0.56), vec3(0.58, 0.42, 0.25), vec3(0.42, 0.33, 0.22), vec3(1.6, 1.25, 0.6), vec3(0.10, 0.10, 0.12), vec3(0.70, 0.56, 0.20),
    vec3(0.6, 2.0, 0.8), vec3(2.0, 0.5, 0.6), vec3(0.6, 1.2, 2.0),
    vec3(2.0, 1.7, 1.2), vec3(1.8, 0.8, 0.2), vec3(1.1, 0.25, 0.05), vec3(0.13, 0.10, 0.09),
    vec3(0.62, 0.34, 0.32), vec3(0.30, 0.03, 0.05), vec3(0.34, 0.07, 0.20), vec3(0.66, 0.50, 0.50), vec3(0.40, 0.04, 0.05));
  float face = aNormal.y > 0.5 ? 1.0 : aNormal.y < -0.5 ? 0.6 : 0.8;
  int sh = int(clamp(aShade, 0.0, 22.0));
  vColor = reds[sh] * (sh >= 11 && sh <= 15 ? 1.0 : face);
  // (the debris: chips and splinters bigger than a drop, a spark a little)
  float big = aShade > 21.5 ? 2.2 : aShade > 18.5 ? 5.2 : aShade > 17.5 ? 4.6 : aShade > 13.5 ? 3.2 : aShade > 10.5 ? 1.6 : aShade > 8.5 ? 2.2 : aShade > 7.5 ? 1.4 : aShade > 4.5 ? 2.6 : 1.0;
  vWorld = aPos + aCorner * uSize * big;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const DROP_FS = `#version 300 es
precision mediump float;
${HEARD}
in vec3 vColor;
in highp vec3 vWorld;
in vec3 vCorner;
uniform vec3 uLit; // (L1) the light on plain things: 1 at a clear midday
out vec4 outColor;
${CUBE_EDGE}void main() {
  // (a spark, brighter than any drop or chip, is its own light)
  vec3 c = max(vColor.r, max(vColor.g, vColor.b)) > 0.9 ? vColor : vColor * uLit;
  outColor = vec4(sensed(c, vWorld, cubeEdge(vCorner)), 1.0);
}`;

  // (town windows, 2026-12-24) A room behind every window of a town, with
  // no geometry: the eye's ray goes on through the pane into a box made up
  // from the window's own numbers (Panes.of: one row of uPanes a window, the
  // same through all its panes), and what it meets there is coloured voxel by
  // voxel, 50 mm to a side. By day the sky comes in at the window, and the
  // sun where it stands before it lies on the floor; by night a lamp or a
  // hearth lights the room, and people pass between it and the glass. The
  // glass itself is old: small leaded quarries, none quite true, so each
  // takes the sky a little differently. Only pixels of glass pay for it, and
  // a window too far off to see into is one flat colour (its average).
  // Lengths are metres: x along the wall from the window's middle, y up from
  // its foot, z into the room.
  const PANES_GLSL = `
uniform highp sampler2D uPanes; // two texels a window (panes.js's rows)
uniform highp usampler2D uPaneOf; // each block's window (0: none)
uniform uint uPaneBlocks; // how many blocks uPaneOf has (0: no town's windows here)
uniform highp vec2 uPaneTime; // seconds (the same on every page), the hour (0..24)
float pH(float s, float k) { return wHash(vec2(floor(s * 65521.0), k), 77.0); } // a window's own k-th number
int paneAt() {
  uint b = vFace / 6u;
  return b < uPaneBlocks ? int(texelFetch(uPaneOf, ivec2(int(b % ${PANE_W}u), int(b / ${PANE_W}u)), 0).r) : 0;
}
// how lit within it is (0..1): lamps go on one house after another as dusk
// comes, and out again through the evening; some burn the night through
float paneLamp(float s, bool lit) {
  float r = pH(s, 1.0), hour = uPaneTime.y > 12.0 ? uPaneTime.y - 24.0 : uPaneTime.y; // (−12..12, midnight 0)
  float dusk = smoothstep(r * 0.8, r * 0.8 + 0.12, uGlow);
  if (!lit && r > 0.3) return 0.0;
  if (lit && pH(s, 2.0) < 0.5) return dusk;
  float bed = lit ? mix(-2.5, 3.0, pH(s, 3.0)) : mix(-4.0, -1.0, pH(s, 3.0));
  return dusk * (1.0 - smoothstep(bed, bed + 0.02, hour));
}
// the wash on its walls, the cloths worn and hung in it
vec3 paneWash(float r) { return r < 0.3 ? vec3(0.78, 0.7, 0.56) : r < 0.5 ? vec3(0.72, 0.5, 0.32) : r < 0.68 ? vec3(0.62, 0.34, 0.25) : r < 0.84 ? vec3(0.42, 0.5, 0.46) : vec3(0.66, 0.62, 0.42); }
vec3 paneCloth(float r) { return r < 0.2 ? vec3(0.62, 0.2, 0.15) : r < 0.38 ? vec3(0.74, 0.54, 0.22) : r < 0.55 ? vec3(0.25, 0.33, 0.47) : r < 0.7 ? vec3(0.34, 0.42, 0.25) : r < 0.86 ? vec3(0.76, 0.7, 0.58) : vec3(0.4, 0.24, 0.34); }
// someone at p (from between their feet, m), h tall: what is seen of them there:
// 0 nothing, 1 cloth, 2 skin, 3 hair or hood, 4 a belt or a hem, 5 what they carry
int paneBody(vec2 p, float h, float dir, float step_, float kind) {
  float y = p.y / h, x = p.x * 1.65 / h, w;
  vec2 head = vec2(x - 0.02 * dir, (y - 0.915) * 1.65);
  if (length(head * vec2(1.12, 0.95)) < 0.115) return y > 0.955 || head.x * dir < -0.035 || (kind < 0.3 && abs(head.x) > 0.07) ? 3 : 2;
  if (kind < 0.3 && y > 0.7 && y < 0.9 && x * dir < 0.02 && abs(x) < 0.13) return 3; // (long hair, a veil)
  if (y > 0.82 && y < 0.88 && abs(x) < 0.05) return 2;
  if (kind > 0.72) { // something carried before them, or on the shoulder
    if (kind > 0.86) { if (abs(x - 0.27 * dir) < 0.13 && abs(y - 0.6) < 0.055) return 5; }
    else if (length(vec2(x + 0.17 * dir, (y - 0.93) * 1.5)) < 0.12) return 5;
    if (abs(y - 0.61) < 0.025 && x * dir > 0.0 && x * dir < 0.24) return 2;
  }
  if (y > 0.84 || y < 0.0) return 0;
  w = y > 0.56 ? mix(0.15, 0.215, smoothstep(0.56, 0.78, y)) * (y > 0.79 ? 1.0 - (y - 0.79) * 5.0 : 1.0) : mix(0.25, 0.15, smoothstep(0.0, 0.56, y));
  float arm = (y - 0.8) * 0.45 * step_; // the arms swing against the stride
  if (y > 0.44 && y < 0.8 && (abs(x - 0.2 - arm) < 0.045 || abs(x + 0.2 - arm) < 0.045)) return y < 0.49 ? 2 : 1;
  if (abs(x - step_ * 0.09 * (1.0 - smoothstep(0.0, 0.4, y))) > w) return 0;
  if (y < 0.05) return abs(x) < 0.05 ? 0 : 4;
  return abs(y - 0.56) < 0.018 || (y < 0.12 && y > 0.09) ? 4 : 1;
}
// the light at p in the room on a face looking n: the lamp's, the window's
vec3 paneLight(vec3 p, vec3 n, vec3 lamp, vec3 lampC, vec3 sky, vec3 sun, vec3 toSun, vec4 win) {
  vec3 l = lamp - p;
  float d2 = dot(l, l);
  vec3 c = lampC * (0.22 + 0.78 * max(dot(n, l) * inversesqrt(max(d2, 1e-3)), 0.0)) / (0.6 + 0.42 * d2);
  vec3 q = vec3(clamp(p.x, -win.z, win.z), clamp(p.y, 0.0, win.w), 0.0) - p; // the nearest of the opening
  c += sky * win.z * win.w * 2.6 * (0.3 + 0.7 * max(dot(n, normalize(q - vec3(0, 0, 1e-3))), 0.0)) / (1.3 + 0.9 * dot(q, q));
  if (toSun.z < -0.05) { // where the sun falls through the opening
    vec2 at = p.xy - toSun.xy * (p.z / toSun.z);
    if (abs(at.x) < win.z && at.y > 0.0 && at.y < win.w) c += sun * max(dot(n, toSun), 0.0) * 1.5;
  }
  return c;
}
// What is seen at a pane of window id: light, not colour. ppm: how
// many pixels a metre is here; shade: the light on the wall round it; hole:
// shot through, so no glass
vec3 paneSeen(int id, float ppm, vec3 shade, bool hole) {
  ivec2 at = ivec2((id * 2) % ${PANE_W}, (id * 2) / ${PANE_W});
  vec4 win = texelFetch(uPanes, at, 0), own = texelFetch(uPanes, at + ivec2(1, 0), 0);
  float s = own.x, t = uPaneTime.x, r;
  bool alongX = abs(vNormalL.x) < 0.5;
  vec3 ua = alongX ? vec3(1, 0, 0) : vec3(0, 0, 1);
  highp vec3 eye = normalize(vPos - uDark.xyz);
  vec3 p0 = vec3((alongX ? vLocal.x : vLocal.z) - win.x, vLocal.y - win.y, 0.0), rd = vec3(dot(eye, ua), eye.y, max(-dot(eye, vNormalL), 0.02));
  vec3 toSun = vec3(dot(uKey, ua), uKey.y, -dot(uKey, vNormalL));
  float lampOn = paneLamp(s, own.y > 0.5);
  vec3 wash = paneWash(pH(s, 4.0)), hang = paneCloth(pH(s, 5.0));
  vec3 sky = uSkyAmb * (0.55 + 0.45 * litSky), sun = uKeyColor * litSun;
  // the glass: which quarry, its lead, how far out of true it is
  vec2 g = floor(p0.xy * 50.0 + 0.001), quarry;
  float style = pH(floor(win.y * 0.2 + own.z) / 512.0 + 0.1, 6.0); // (a house's windows alike)
  bool lead;
  if (style < 0.4) { vec2 q = vec2(g.x + g.y, g.x - g.y); quarry = floor(q / 10.0); lead = mod(q.x, 10.0) < 1.0 || mod(q.y, 10.0) < 1.0; }
  else { vec2 n = style < 0.75 ? vec2(7.0, 9.0) : vec2(10.0, 7.0); quarry = floor(g / n); lead = mod(g.x, n.x) < 1.0 || mod(g.y, n.y) < 1.0; }
  float near = smoothstep(9.0, 26.0, ppm), fine = smoothstep(40.0, 110.0, ppm);
  float q1 = wHash(quarry, s * 991.0), q2 = wHash(quarry, s * 991.0 + 7.0);
  vec2 tilt = (vec2(q1, q2) - 0.5) * 0.055 * fine;
  vec3 tint = mix(vec3(0.86, 0.9, 0.78), mix(vec3(0.95, 0.88, 0.62), vec3(0.72, 0.88, 0.74), q1), fine * 0.7);
  if (hole) { tilt = vec2(0.0); tint = vec3(1.0); lead = false; }
  // the room's average, for one too far off to see into
  float flick = 1.0 + 0.05 * sin(t * 9.1 + s * 40.0) + 0.04 * sin(t * 21.7 + s * 90.0);
  vec3 warm = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.54, 0.22), pH(s, 7.0));
  vec3 room = warm * lampOn * 0.5 * (0.7 + 0.5 * pH(s, 8.0)) + wash * sky * 0.3;
  if (near > 0.0) {
    bool great = win.w > 3.4;
    float hw = win.z + mix(0.3, 1.3, pH(s, 9.0)), D = great ? mix(5.0, 8.0, pH(s, 10.0)) : mix(2.3, 4.4, pH(s, 10.0));
    float lo = win.w < 1.0 ? -1.3 : great ? -0.2 : -0.42, hi = win.w + mix(0.25, 0.7, pH(s, 11.0));
    vec3 dir = normalize(vec3(rd.xy + tilt * rd.z, rd.z));
    // who is there: a while at a time, someone crosses the room, or comes to
    // the window and stands a little, or there is nobody
    float T = 9.0 + 9.0 * pH(s, 12.0), beat = t / T + s * 61.0, turn = mod(floor(beat), 4096.0), f = fract(beat) * T;
    float hour = uPaneTime.y, awake = hour < 5.0 || hour > 23.0 ? 0.35 : 1.0;
    r = pH(s, 100.0 + turn);
    float way = pH(s, 9000.0 + turn) < 0.5 ? -1.0 : 1.0, kind = pH(s, 17000.0 + turn), h = great ? 1.7 : mix(1.45, 1.75, pH(s, 25000.0 + turn));
    float edge = hw + 0.35, px = 1e3, pz = mix(0.45, min(D - 0.7, 2.2), pH(s, 33000.0 + turn)), stride = 0.0, facing = way;
    bool someone = false;
    if (r < 0.34 * awake) { // across
      float k = f / (2.0 * edge / 0.95);
      someone = k < 1.0; px = way * mix(-edge, edge, k); stride = sin(f * 6.0);
    } else if (r < 0.46 * awake) { // to the window, and back
      float in_ = clamp(f / 2.2, 0.0, 1.0), out_ = clamp((f - T + 2.4) / 2.2, 0.0, 1.0);
      someone = out_ < 1.0; pz = 0.42; px = way * mix(mix(-edge, (kind - 0.5) * win.z, in_), -edge, out_);
      stride = in_ < 1.0 || out_ > 0.0 ? sin(f * 6.0) : 0.0; facing = out_ > 0.0 ? -way : way;
    }
    // the lamp: hung in the room, or the hearth in its back wall; in a dark
    // house at night, now and then the candle someone carries through it
    bool hearth = !great && pH(s, 13.0) < 0.24;
    vec3 lamp = hearth ? vec3((pH(s, 14.0) - 0.5) * hw, lo + 0.5, D - 0.12) : vec3((pH(s, 14.0) - 0.5) * hw * 1.2, min(lo + 1.95, hi - 0.35), D * mix(0.45, 0.75, pH(s, 15.0)));
    if (hearth) { flick = 1.0 + 0.12 * sin(t * 8.3 + s * 40.0) + 0.09 * sin(t * 19.1 + s * 70.0); warm = vec3(1.0, 0.5, 0.2); }
    float power = lampOn * (great ? 5.0 : 2.7);
    bool candle = lampOn < 0.02 && uGlow > 0.6 && someone && kind < 0.75;
    if (candle) { lamp = vec3(px + facing * 0.3, lo + h * 0.66, pz - 0.1); power = 0.8; warm = vec3(1.0, 0.62, 0.3); kind = 0.8; }
    vec3 lampC = warm * power * flick;
    // the walls, the floor and the ceiling: the nearest the ray leaves by
    vec3 lim = vec3(dir.x > 0.0 ? hw : -hw, dir.y > 0.0 ? hi : lo, D), tt = (lim - p0) / (sign(dir) * max(abs(dir), vec3(1e-4)));
    float far = min(tt.x, min(tt.y, tt.z));
    vec3 n = far == tt.z ? vec3(0, 0, -1) : far == tt.x ? vec3(-sign(dir.x), 0, 0) : vec3(0, -sign(dir.y), 0);
    vec3 p = p0 + dir * far, v = (floor(p * 20.0 + n * 0.5) + 0.5) / 20.0, col = wash;
    float up = v.y - lo, ember = 0.0;
    if (n.y > 0.5) col = vec3(0.44, 0.3, 0.2) * (mod(floor(v.x / 0.3) + floor(v.z / 0.3), 2.0) < 0.5 ? 1.0 : 0.72); // tiles
    else if (n.y < -0.5) col = mod(v.z + 0.1, 0.6) < 0.18 ? vec3(0.24, 0.15, 0.1) : vec3(0.5, 0.42, 0.32); // beams
    else {
      if (up < 0.75) col *= vec3(0.62, 0.5, 0.44); // the dado, and a painted line over it
      else if (up < 0.82) col = hang * 0.8;
      else if (up > hi - lo - 0.3 && mod(floor(v.x * 5.0) + floor(v.z * 5.0), 2.0) < 0.5) col = mix(col, hang, 0.6);
      if (n.z < -0.5) {
        float bx = v.x - (pH(s, 16.0) - 0.5) * hw;
        r = pH(s, 18.0);
        if (hearth && abs(v.x - lamp.x) < 0.65 && up < 1.35) {
          col = vec3(0.5, 0.45, 0.4);
          if (abs(v.x - lamp.x) < 0.42 && up < 0.95) { col = vec3(0.07, 0.05, 0.04); ember = step(up, 0.12 + 0.45 * wHash(vec2(floor(v.x * 20.0), floor(t * 7.0)), s * 77.0) * (1.0 - abs(v.x - lamp.x) * 2.2)); }
        } else if (r < 0.5 && abs(bx) < 0.8 && up > 1.3 && up < 1.95) { // shelves, and what is on them
          float sh = mod(up - 1.3, 0.325), slot = floor(bx / 0.15), k = pH(s, 40.0 + slot + 30.0 * floor((up - 1.3) / 0.325));
          col *= 0.6;
          if (sh < 0.05) col = vec3(0.3, 0.19, 0.12);
          else if (k > 0.25 && sh < 0.05 + 0.22 * k && abs(fract(bx / 0.15) - 0.5) < 0.2 + 0.2 * step(sh, 0.15)) col = paneCloth(fract(k * 7.3)) * 0.9;
        } else if (r >= 0.5 && r < 0.8 && abs(bx) < 0.55 && up > 0.95 && up < 2.0) { // a hanging
          float e = min(0.55 - abs(bx), min(up - 0.95, 2.0 - up));
          col = e < 0.06 ? hang * 0.5 : mod(floor(abs(bx) * 20.0) + floor(up * 20.0), 8.0) < 3.0 ? hang : mix(hang, vec3(0.8, 0.72, 0.5), 0.6);
        } else if (r >= 0.8 && abs(bx) < 0.45 && up < 1.95 - bx * bx) col = vec3(0.1, 0.07, 0.05); // a way through
      }
    }
    col *= 0.92 + 0.16 * wHash(v.xy * 20.0 + v.z * 260.0, 5.0);
    vec3 seen = col * paneLight(v, n, lamp, lampC, sky, sun, toSun, win) + ember * warm * lampOn * 1.3;
    // a table, a bed or a chest: one box on the floor
    if (!great) {
      vec3 c = vec3((pH(s, 19.0) - 0.5) * hw * 1.2, lo, D * mix(0.4, 0.7, pH(s, 20.0))), half_ = vec3(mix(0.35, 0.75, pH(s, 21.0)), mix(0.45, 0.95, pH(s, 22.0)), 0.35);
      vec3 inv = 1.0 / (sign(dir) * max(abs(dir), vec3(1e-4))), a = (c - half_ - p0) * inv, b = (c + half_ - p0) * inv, mn = min(a, b), mx = max(a, b);
      float in_ = max(mn.x, max(mn.y, mn.z)), out_ = min(mx.x, min(mx.y, mx.z));
      if (in_ < out_ && in_ > 0.0 && in_ < far) {
        vec3 bn = in_ == mn.x ? vec3(-sign(dir.x), 0, 0) : in_ == mn.y ? vec3(0, -sign(dir.y), 0) : vec3(0, 0, -1), bp = p0 + dir * in_, bv = (floor(bp * 20.0 + bn * 0.5) + 0.5) / 20.0;
        vec3 bc = bn.y > 0.5 || bv.y > lo + half_.y - 0.18 ? mix(vec3(0.42, 0.27, 0.16), paneCloth(pH(s, 23.0)), step(0.5, pH(s, 24.0))) : vec3(0.3, 0.19, 0.12);
        seen = bc * paneLight(bv, bn, lamp, lampC, sky, sun, toSun, win);
        far = in_;
      }
    }
    // the lamp itself: its flame, and the air lit round it
    float along = dot(lamp - p0, dir), miss = length(p0 + dir * along - lamp);
    if (!hearth && power > 0.0 && along < far) {
      vec2 l = floor(((p0 + dir * along).xy - lamp.xy) * 25.0 + 0.5);
      if (max(abs(l.x), abs(l.y)) < 1.5) seen = vec3(1.0, 0.88, 0.6) * min(power * 1.2, 1.3);
      else if (!candle && abs(l.x) < 0.5 && l.y > 0.0) seen *= 0.35; // (its chain)
      seen += lampC * 0.13 / (0.06 + miss * miss * 5.0) * 0.4;
    }
    // whoever is there, flat but for the light on them: 40 mm to a voxel
    float pt = pz / dir.z;
    if (someone && pt < far && h > 0.0) {
      vec2 w = (floor((p0.xy + dir.xy * pt) * 25.0) + 0.5) / 25.0;
      vec2 b = w - vec2(px, lo + 0.02 * abs(stride));
      int m = paneBody(b, h, facing, stride, kind);
      if (m > 0 && abs(w.x) < hw) {
        vec3 cloth = paneCloth(pH(s, 26.0 + turn)), bc = m == 1 ? cloth * (0.86 + 0.28 * wHash(vec2(floor(b.x * 12.0), 1.0), turn)) : m == 2 ? vec3(0.72, 0.5, 0.36) : m == 3 ? (kind < 0.15 ? vec3(0.7, 0.64, 0.52) : vec3(0.2, 0.13, 0.09)) : m == 4 ? cloth * 0.55 : vec3(0.62, 0.4, 0.24);
        bool rim = paneBody(b + vec2(sign(lamp.x - px) * 0.05, 0.0), h, facing, stride, kind) == 0 || paneBody(b + vec2(0.0, 0.05), h, facing, stride, kind) == 0;
        vec3 bp = vec3(w, pz);
        // (the light is behind them, mostly: dark, with its edge caught)
        seen = bc * paneLight(bp, vec3(0, 0, -1), lamp, lampC, sky, sun, toSun, win) * (lamp.z > pz ? 1.25 : 1.3);
        if (rim && lamp.z > pz) seen += bc * lampC * 0.35 / (0.6 + 0.4 * dot(lamp - bp, lamp - bp));
        far = pt;
      }
      if (candle && miss < 0.5) seen += lampC * 0.05 / (0.03 + miss * miss * 6.0);
    }
    // its curtains: none, drawn back to the sides, or drawn, the lamp
    // through them and the shadow of whoever passes
    r = pH(s, 27.0);
    if (!great && r > 0.3) {
      float cz = 0.09, ct = cz / dir.z;
      vec2 cp = p0.xy + dir.xy * ct;
      float open = r < 0.82 ? win.z * mix(0.45, 0.8, pH(s, 28.0)) : win.z * (lampOn > 0.02 ? 0.04 : 0.4), sag = r < 0.82 ? 0.18 * win.z * sin(clamp(cp.y / win.w, 0.0, 1.0) * 3.14) : 0.0;
      float cx = (floor(cp.x * 40.0) + 0.5) / 40.0, fold = 0.5 + 0.5 * sin(cx * 38.0 + 5.0 * s + 1.5 * sin(cp.y * 1.5));
      if (abs(cx) > open + sag * 0.6) {
        vec3 l = lamp - vec3(cx, cp.y, cz);
        float through = 1.0 / (0.7 + 0.35 * dot(l, l));
        if (someone && lamp.z > pz + 0.1) { // (their shadow, thrown from the lamp)
          vec2 on = mix(lamp.xy, vec2(cx, floor(cp.y * 25.0) / 25.0), (lamp.z - pz) / (lamp.z - cz));
          if (paneBody(on - vec2(px, lo), h, facing, stride, kind) > 0) through *= 0.3;
        }
        seen = hang * (sky * 0.85 + sun * 0.6 * max(-toSun.z, 0.0)) * (0.55 + 0.45 * fold) + (hang * 0.7 + 0.25) * lampC * through * (0.5 + 0.35 * fold);
      }
    }
    // a cat on the sill of a few
    if (pH(s, 29.0) < 0.05 && !great) {
      vec2 c = (floor((p0.xy + dir.xy * (0.05 / dir.z)) * 50.0) + 0.5) / 50.0 - vec2((pH(s, 30.0) - 0.5) * win.z, 0.0);
      float look = sin(t * 0.21 + s * 9.0) > 0.0 ? 1.0 : -1.0;
      vec2 hd = c - vec2(0.02 * look, 0.3);
      bool cat = length((c - vec2(0.0, 0.11)) * vec2(1.25, 0.8)) < 0.115 || length(hd * vec2(0.95, 1.1)) < 0.062 || (hd.y > 0.0 && hd.y < 0.1 && abs(abs(hd.x) - 0.042) < 0.03 - hd.y * 0.28) || (abs(c.y - 0.03 - 0.03 * sin(t * 1.1 + s * 5.0) * smoothstep(0.1, 0.3, c.x)) < 0.02 && c.x > 0.0 && c.x < 0.3);
      if (cat) {
        bool eyes = abs(abs(hd.x) - 0.03) < 0.012 && abs(hd.y - 0.01) < 0.012 && fract(t * 0.13 + s) > 0.04;
        vec3 fur = pH(s, 31.0) < 0.4 ? vec3(0.08, 0.07, 0.07) : pH(s, 31.0) < 0.75 ? vec3(0.55, 0.32, 0.14) : vec3(0.45, 0.43, 0.4);
        seen = eyes ? vec3(0.7, 0.75, 0.25) * (0.25 + dot(sky, vec3(0.33)) + 0.5 * uGlow) : fur * (sky * 0.8 + sun * 0.6 + shade * 0.3) + fur * lampC * 0.12;
      }
    }
    room = mix(room, seen, near);
  }
  if (hole) return room;
  // the glass over it: the sky in each quarry, the sun flashing in a few
  vec3 gn = normalize(vec3(tilt * 1.6, -1.0)), rf = reflect(rd, normalize(vec3(tilt * 4.0 + vec2(0.0, 0.04), -1.0)));
  float fres = 0.15 + 0.85 * pow(1.0 - clamp(-dot(normalize(rd), gn), 0.0, 1.0), 5.0);
  vec3 mirrored = mix(uGroundAmb * 0.45, uSkyAmb * 1.7, smoothstep(-0.12, 0.35, rf.y)) * (0.35 + 0.65 * litSky);
  vec3 c = room * tint * (1.0 - fres) + mirrored * fres;
  c += uKeyColor * litSun * pow(max(dot(normalize(rf), toSun), 0.0), mix(60.0, 400.0, fine)) * mix(0.35, 1.6, fine);
  float bar = lead ? 1.0 : 0.0;
  return mix(c * (1.0 - 0.13 * (1.0 - fine)), vec3(0.17, 0.17, 0.18) * shade + room * 0.08, bar * fine * 0.7);
}
`;

  // The place: each face of a block, coloured by its material with a
  // little variation per block (its shade) and per voxel of the surface
  // (grass and earth speckled, mortar between flags, cobbles and ashlar,
  // grain along timber), lit by its normal, and the paint over it.
  const PLACE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aUV;
layout(location = 2) in uvec4 aInfo;
layout(location = 3) in uint aBlock;
uniform mat4 uViewProj;
uniform mat4 uModel;
invariant gl_Position; // (deathmatch, slice 6b: the same depth in the depth pass, DEPTH_FIRST)
flat out uint vFace;
out vec3 vPos;
out vec3 vLocal;
out vec4 vUV;
flat out vec3 vNormal;
flat out vec3 vNormalL;
flat out uint vMat;
flat out float vShade;
flat out float vHurt;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vPos = world.xyz;
  vLocal = aPos;
  vUV = aUV * 0.001;
  uint n = aInfo.x;
  vNormalL = n == 0u ? vec3(1, 0, 0) : n == 1u ? vec3(-1, 0, 0) : n == 2u ? vec3(0, 1, 0) : n == 3u ? vec3(0, -1, 0) : n == 4u ? vec3(0, 0, 1) : vec3(0, 0, -1);
  vNormal = normalize(mat3(uModel) * vNormalL);
  vMat = aInfo.y;
  vFace = aBlock * 6u + n;
  vShade = float(aInfo.z) / 255.0;
  vHurt = float(aInfo.w);
  gl_Position = uViewProj * world;
}`;
  const PLACE_FS = `#version 300 es
#define NEAR_FLAMES
precision highp float;
${HEARD}${LIT}
in vec3 vPos;
in vec3 vLocal;
in vec4 vUV;
flat in vec3 vNormal;
flat in vec3 vNormalL;
flat in uint vMat;
flat in float vShade;
flat in float vHurt;
flat in uint vFace;
uniform sampler2D uAtlas;
uniform highp usampler2D uDir;
uniform sampler2D uWallPaint;
uniform sampler2D uBite; // (bullet bites) how deep each face cell is cut (5 mm a step; 255 through)
uniform vec3 uMatColor[${MATERIALS}];
uniform float uMatVary[${MATERIALS}];
uniform int uMatPattern[${MATERIALS}];
uniform vec4 uField; // x0, z0, x1, z1: the field's walls
uniform float uWet; // (weather, slice 2) how wet the open ground is (0..1)
uniform float uGlow; // (the hub at night) how lit the glow pattern is (0..1: the lamps' share)
uniform float uSnowCap; // (fix-ups: snow on things) a mechanism's part kept still in the snowfall: 0 none .. 1 its open tops white
uniform vec4 uWear; // (the yard, worn) streaks, pits, worn edges, moss, 0..1 each (the plan's \`wear\` line)
uniform int uMatWear[${MATERIALS}];
uniform float uWorld; // (the worn wheel) 1: the wear is the whole place's weather (wornWorld); 2: a town's, laid over each stone's own pattern
uniform vec3 uDry[${2 * DRY}]; // (the worn town) the rooms no weather reaches: low corner, high corner
uniform int uDryCount;
uniform uint uGroundCount; // the place's ground cells come first: their wear runs on across them // 0 takes no wear, 1 worn, 2 carved (statues: no edges or streaks, moss faint)
out vec4 outColor;
// (the yard, worn) an integer hash per 20 mm cell, and blocky value noise
float wHash(vec2 p, float k) {
  uvec2 q = uvec2(ivec2(floor(p)) + ivec2(65536));
  uint h = (q.x * 73856093u) ^ (q.y * 19349663u) ^ (uint(k) * 2654435761u);
  h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16;
  return float(h) * (1.0 / 4294967295.0);
}
float wH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wH(i), wH(i + vec2(1, 0)), f.x), mix(wH(i + vec2(0, 1)), wH(i + vec2(1, 1)), f.x), f.y);
}
float wFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * wNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// The wear, painted voxel by voxel (Ed's rule: it reads as voxels, as fire
// does): every 20 mm cell of a face one flat colour, and cells too small to
// see fade to their average. Ported from the yard viewer ("The yard, worn").
vec3 worn(vec3 col, int kind, int pattern, vec2 uv, vec2 wh) {
  bool carved = kind == 2, side = abs(vNormalL.y) < 0.5, up = vNormalL.y > 0.5;
  uint block = vFace / 6u;
  float bid = carved || block < uGroundCount ? 0.0 : float(block);
  // the face's plane in the built place (m), its cell, the cell's centre
  vec2 wp = abs(vNormalL.x) > 0.5 ? vLocal.zy : abs(vNormalL.y) > 0.5 ? vLocal.xz : vLocal.xy;
  vec2 vc = floor(wp * 50.0 + 1e-3), wq = (vc + 0.5) / 50.0;
  vec2 uc = floor(uv * 50.0 + 1e-3), whc = floor(wh * 50.0 + 1e-3);
  float vpx = 1.0 / max(length(fwidth(wp * 50.0)), 1e-4), fine = smoothstep(1.2, 3.5, vpx);
  float edgeC = min(min(uc.x, whc.x - 1.0 - uc.x), min(uc.y, whc.y - 1.0 - uc.y)); // cells to the face's edge
  float joint = (pattern == 2 || pattern == 4) && !carved && edgeC < 1.0 ? 1.0 : 0.0;
  float edge = uWear.z, streak = uWear.x, pit = uWear.y, moss = uWear.w;
  if (edge > 0.0 && !carved) {
    // worn edges: a ragged staircase of cells eaten back from the edge
    vec2 g2 = floor(vc / 2.0);
    float reach = floor(edge * 3.5 * wHash(g2, bid + 11.0) + 0.4 * edge); // 0..3 cells, changing every 2
    float w = edgeC < reach ? 1.0 : 0.0;
    float chip = edgeC < reach + 1.0 && wHash(g2, bid + 1.0) > 1.0 - 0.3 * edge ? 1.0 : 0.0;
    col = mix(col, col * 1.1 + 0.02, w * 0.5 * edge);
    col *= 1.0 - 0.4 * edge * chip * (1.0 - w) * fine - 0.06 * edge * (1.0 - fine);
  }
  if (edge > 0.0 && up && !carved) {
    // worn seams on a top: the joint between stones a cell wide and dark,
    // two cells here and there where the water ran along it
    float wide = wHash(floor(vc / 3.0), bid + 13.0) < 0.35 * edge ? 2.0 : 1.0;
    float seam = edgeC < wide ? 1.0 : 0.0;
    col *= 1.0 - (0.45 * fine + 0.15 * (1.0 - fine)) * edge * seam;
  }
  if (streak > 0.0 && side && !carved) {
    // acid rain: one-cell-wide dark runs down from the face's top, pale washes
    float colId = floor(wq.x * 50.0);
    float on = step(1.0 - 0.28 * streak, wHash(vec2(colId, 0.0), bid + 3.0));
    float len = (4.0 + 40.0 * wHash(vec2(colId, 7.0), bid + 4.0)) * (0.5 + streak); // cells long
    float fromTop = whc.y - 1.0 - uc.y;
    float run = on * step(fromTop, len);
    float wash = step(0.72, wHash(vec2(floor(colId / 6.0), 0.0), bid + 6.0)) * step(fromTop, len * 2.0);
    col *= 1.0 - streak * (0.55 * run + 0.25 * wash);
    col = mix(col, col * vec3(0.9, 1.0, 0.86), streak * run * 0.4);
  }
  if (pit > 0.0) {
    // pitting: whole cells eaten out, singly and in 2 x 2 hollows, in patches
    float cl = step(0.62 - 0.2 * pit, wFbm(floor(wq * 3.0) / 3.0 + bid * 0.07));
    float big = step(1.0 - 0.05 * pit, wHash(floor(vc / 2.0), bid + 12.0));
    float one = step(1.0 - 0.07 * pit, wHash(vc, bid + 7.0));
    float p = cl * max(big, one);
    float lip = cl * step(1.0 - 0.05 * pit, wHash(floor((vc + vec2(0, 2)) / 2.0), bid + 12.0)) * (1.0 - p) * step(1.0, mod(vc.y, 2.0)); // the row under a hollow catches light
    col *= 1.0 - (0.5 * p - 0.1 * lip) * fine - 0.04 * pit * cl * (1.0 - fine);
  }
  if (moss > 0.0) {
    // moss: tufts of cells in the joints, on tops where water sits, at walls' feet
    float lay = up ? 1.0 : side ? (uc.y < 4.0 ? 1.0 : uc.y < 9.0 ? 0.5 : 0.0) + joint : 0.0;
    float nz = wFbm(floor(wq * 4.0) / 4.0 + bid * 0.05) + 0.3 * wHash(vc, bid + 8.0);
    float mo = step(1.12 - 0.5 * moss, nz) * step(0.01, lay);
    vec3 mc = wHash(vc, bid + 9.0) < 0.5 ? vec3(0.40, 0.44, 0.31) : vec3(0.52, 0.54, 0.39); // (the viewer's, through its tone: lichen more than lawn)
    col = mix(col, mc, mo * min(1.0, moss * 1.4) * (carved ? 0.55 : 0.9));
  }
  return col;
}
// The same sum, stopped as soon as the rest of it cannot matter: past what
// it is asked against ([lo, hi]), or settled on its step of 1/n
float wFbmBy(vec2 p, float lo, float hi) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * wNoise(p); if (s > hi || s + a < lo) break; p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float wFbmStep(vec2 p, float n) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * wNoise(p); if (floor(s * n) == floor((s + a) * n)) break; p = p * 2.03 + 17.1; a *= 0.5; } return floor(s * n); }
// how thick the moss is (above 0 some), by the two noises: more of either, more moss
float mossCover(float wide, float mid, bool up, float edgeC, float joint, float foot, float lip) {
  if (up) return (wide - 0.27) * 1.9 + (mid - 0.5) * 1.1 + 0.3 * (1.0 - smoothstep(0.0, 7.0, edgeC));
  float climb = 1.0 - smoothstep(0.0, 0.35 + 1.1 * wide, foot), over = 1.0 - smoothstep(0.0, 2.0 + 14.0 * mid * wide, lip);
  return max(climb * (wide + 0.12), over * (wide + 0.25) * 0.95) - 0.3 + (mid - 0.5) * 0.5 + 0.12 * joint;
}
// (the worn wheel, 2026-12-23) The weather of a whole place, laid across it
// and not stone by stone (a plan's wear line with a fifth number, 1): rain
// stains that start under every 3 m storey's ledge and cross the joints,
// great dark curtains, old puddles' rings, and moss over all that lies flat,
// over the lips and up the walls' feet. Voxel by voxel as worn() is, in the
// diorama's own light (powers of 1.6) so it reads as it did there. kind: 1
// stone, 2 carved, 3 iron (its own pattern kept: moss only).
// (the cheaper wall shader) The moss is found first: what it covers shows
// through by 6 in 100, so the stains under it are left out; and each noise
// is worked out only where what it is for could show.
// (the worn town) kind 4: painted or inlaid, stained but never mossy.
// In a town (uWorld 2) great stones, brick, bands and setts keep their pattern.
bool townStone(int pattern) { return uWorld > 1.5 && (pattern == 3 || pattern == 13 || pattern == 14 || pattern == 16); }
vec3 wornWorld(vec3 base, vec3 c, int kind, int m, int pattern, vec2 uv, vec2 wh) {
  bool carved = kind == 2, iron = kind == 3, side = abs(vNormalL.y) < 0.5, up = vNormalL.y > 0.5;
  uint block = vFace / 6u;
  float bid = carved || block < uGroundCount ? 0.0 : float(block);
  bool keeps = iron || townStone(pattern); // (its own pattern, as laid in main)
  float edge = uWear.z, streak = iron ? 0.0 : uWear.x, pit = iron ? 0.0 : uWear.y, moss = kind == 4 ? 0.0 : uWear.w;
  vec2 wp = abs(vNormalL.x) > 0.5 ? vLocal.zy : abs(vNormalL.y) > 0.5 ? vLocal.xz : vLocal.xy;
  vec2 vc = floor(wp * 50.0 + 1e-3), wq = (vc + 0.5) / 50.0;
  vec2 uc = floor(uv * 50.0 + 1e-3), whc = floor(wh * 50.0 + 1e-3);
  float vpx = 1.0 / max(length(fwidth(wp * 50.0)), 1e-4), fine = smoothstep(1.2, 3.5, vpx);
  float edgeC = min(min(uc.x, whc.x - 1.0 - uc.x), min(uc.y, whc.y - 1.0 - uc.y));
  float joint = 0.0, face = vNormalL.x * 7.0 + vNormalL.z * 13.0;
  vec3 col = pow(max(keeps ? c : base, 0.0), vec3(1.6));
  if (!iron) {
    if (!keeps) col *= 1.0 + (carved ? 0.0 : vShade - 0.5) * uMatVary[m] * 2.0;
    if (keeps) {
    } else if (pattern == 2) { // flags: joints a voxel wide on 1.5 x 1 m
      vec2 q = mod(uc, vec2(75.0, 50.0));
      joint = q.x < 1.0 || q.y < 1.0 ? 1.0 : 0.0;
      col *= 1.0 - 0.05 * wFbmStep(wq * 3.0, 3.0);
    } else if (pattern == 4) { // ashlar: 400 mm courses of 900 mm stones
      float row = floor(uc.y / 20.0), u = uc.x + mod(row, 2.0) * 22.0;
      joint = mod(uc.y, 20.0) < 1.0 || mod(u, 45.0) < 1.0 ? 1.0 : 0.0;
      col *= 0.94 + 0.12 * wH(vec2(floor(u / 45.0), row) + bid * 0.01);
    } else if (pattern == 5) col *= 0.82 + 0.3 * wFbmStep(wq * 2.2 + (carved ? 0.0 : bid * 0.37), 4.0) / 4.0;
    else col *= 0.93 + 0.12 * wFbmStep(wq * 4.0, 3.0) / 3.0;
    col *= 1.0 + 0.04 * fine * (wHash(vc, bid) - 0.5);
    if (carved) joint = 0.0;
    col *= 1.0 - 0.35 * joint;
    if (!carved && edgeC < 5.0) {
      vec2 g2 = floor(vc / 2.0);
      float reach = floor(edge * 3.5 * wHash(g2, bid + 11.0) + 0.4 * edge), w = edgeC < reach ? 1.0 : 0.0;
      float chip = edgeC < reach + 1.0 && wHash(g2, bid + 1.0) > 1.0 - 0.3 * edge ? 1.0 : 0.0;
      col = mix(col, col * 1.1 + 0.02, w * 0.5 * edge);
      col *= 1.0 - 0.4 * edge * chip * (1.0 - w) * fine;
    }
    if (!carved) col *= 1.0 - 0.06 * edge * (1.0 - fine);
    if (uWorld > 1.5) col *= up ? vec3(0.94, 0.9, 0.8) : vec3(1.08, 1.0, 0.92); // (a town, bright and warm in what light its lanes get)
    else col *= up ? vec3(0.8, 0.76, 0.66) : vec3(0.96, 0.93, 0.84); // rain-darkened, a little warm
  }
  float mo = 0.0, cover = 0.0;
  if (moss > 0.0 && (up || side || carved)) { // (none grows on an underside)
    float thick = moss * (iron ? 0.55 : 1.0), least = wHash(vc, 8.0) * 0.62 + 0.02; // this voxel takes moss where cover * thick reaches it
    if (carved) { // in patches, not on every fold
      float from = up ? 0.42 : 0.56, k = up ? 2.2 : 1.6, need = from + least / (k * thick);
      cover = (wFbmBy(wq * 1.1 + vLocal.y * 0.3 + 5.0, need, 2.0) - from) * k;
    } else {
      float foot = mod(wq.y + 0.001, 3.0), lip = whc.y - 1.0 - uc.y;
      if (mossCover(1.0, 1.0, up, edgeC, joint, foot, lip) * thick >= least) {
        float wide = wFbm(wq * 0.11 + 7.0);
        if (mossCover(wide, 1.0, up, edgeC, joint, foot, lip) * thick >= least) cover = mossCover(wide, wFbm(floor(wq * 4.0) / 4.0 * 0.8), up, edgeC, joint, foot, lip);
      }
    }
    mo = step(least, cover * thick);
  }
  if (mo > 0.0) {
    float t = wHash(vc, 9.0);
    vec3 mc = mix(vec3(0.31, 0.33, 0.13), vec3(0.13, 0.19, 0.06), clamp(cover * 1.3, 0.0, 1.0));
    mc *= t < 0.33 ? 0.78 : t < 0.72 ? 1.0 : 1.32; // three greens, voxel by voxel
    mc = mix(mc, vec3(0.44, 0.4, 0.2), step(0.93, wHash(floor(vc / 2.0), 10.0)) * 0.6); // dead tufts
    col = mix(col, mc, 0.94);
  } else {
    if (streak > 0.0 && side) {
      float cid = vc.x, heavy = wNoise(vec2(cid * 0.021, 3.7 + vNormalL.x * 2.0 + vNormalL.z * 5.0));
      for (int k = 0; k < 2; k++) {
        float P = k == 0 ? 3.0 : 6.0, fk = float(k), top = (floor(wq.y / P) + 1.0) * P, down = top - wq.y;
        float seed = floor(top) + face + fk * 31.0, lane = floor(cid / (1.0 + fk));
        bool on = wHash(vec2(lane, seed), 3.0) >= 1.0 - (0.2 + 0.5 * heavy) * streak, limed = wHash(vec2(floor(cid / 9.0), seed), 6.0) >= 0.86;
        float len = 0.0, dry = 0.0;
        if (on || limed) {
          len = P * (0.12 + 0.95 * pow(wHash(vec2(lane, seed), 4.0), 1.6)) * (0.35 + 0.8 * heavy);
          dry = smoothstep(0.0, len, down);
        }
        if (on && down <= len) {
          float broken = step(0.12 + 0.5 * dry, wHash(vec2(cid, floor(vc.y / 3.0)), seed + 105.0)); // it thins out to drips
          col *= 1.0 - streak * (0.52 - 0.24 * fk) * broken * (1.0 - 0.45 * dry) * mix(0.45, 1.0, fine);
          col = mix(col, col * vec3(0.82, 1.02, 0.8), streak * 0.5);
        }
        if (down <= (0.1 + 1.1 * heavy) * (1.0 + fk) && wNoise(vec2(cid * 0.017, seed * 1.7)) >= 0.42) {
          float tide = step(down, (0.1 + 1.1 * heavy * wNoise(vec2(cid * 0.09, seed))) * (1.0 + fk));
          col *= 1.0 - 0.2 * streak * tide;
        }
        if (limed && down <= len * 1.6) {
          float lime = step(0.35, wHash(vec2(cid, floor(vc.y / 5.0)), 8.0));
          col = mix(col, vec3(0.62, 0.62, 0.52), 0.3 * streak * lime * (1.0 - dry * 0.6));
        }
      }
      for (int k = 0; k < 2; k++) { // the great stains: curtains a stride wide, metres long
        float P = 12.0, fk = float(k), wide = 14.0 + 22.0 * fk, g = floor(cid / wide), top = (floor(wq.y / P + 0.37 * fk) + 1.0 - 0.37 * fk) * P, down = top - wq.y;
        float seed = floor(top) + face + 60.0 + fk * 9.0;
        if (wHash(vec2(g, seed), 3.0) < 0.66) continue;
        float len = P * (0.25 + 0.75 * wHash(vec2(g, seed), 4.0));
        if (down > len) continue;
        float x = abs(fract(cid / wide) - 0.5) * 2.0, taper = 1.0 - smoothstep(len * 0.2, len, down);
        float inside = step(x + 0.55 * wHash(vec2(cid, floor(vc.y / 9.0)), seed + 100.0), 0.35 + 0.75 * taper);
        col = mix(col, col * (k == 0 ? vec3(0.6, 0.6, 0.54) : vec3(0.7, 0.8, 0.6)), 0.75 * streak * inside);
      }
      float foot = mod(wq.y + 0.001, 3.0);
      if (foot <= 0.12 + 1.12 * heavy) {
        float damp = step(foot, 0.12 + 0.7 * wNoise(vec2(cid * 0.05, floor(wq.y / 3.0) * 7.0 + 2.0)) * heavy * 1.6);
        col *= 1.0 - 0.2 * streak * damp;
      }
    } else if (streak > 0.0 && up) {
      float j = 0.05 * (wHash(vc, 21.0) - 0.5), w1 = wFbmBy(wq * 0.16 + 3.0, 0.515 - j, 0.53 - j), w2 = wFbmBy(wq * 0.55 + 11.0, 0.6 - j, 0.6 - j);
      float pool = step(0.53, w1 + j), rim = step(0.515, w1 + j) - pool, bleach = step(0.6, w2 + j);
      col *= 1.0 - streak * (0.2 * pool + 0.3 * rim);
      col = mix(col, col * 1.12 + 0.02, 0.6 * streak * bleach);
      col *= 1.0 - 0.3 * streak * step(0.97 - 0.1 * bleach, wHash(vc, 22.0)) * fine;
    }
    if (pit > 0.0) {
      float p = max(step(1.0 - 0.05 * pit, wHash(floor(vc / 2.0), 12.0)), step(1.0 - 0.07 * pit, wHash(vc, 7.0)));
      float lip = step(1.0 - 0.05 * pit, wHash(floor((vc + vec2(0, 2)) / 2.0), 12.0)) * (1.0 - p) * step(1.0, mod(vc.y, 2.0));
      if (p + lip > 0.0 || fine < 1.0) {
        float from = 0.62 - 0.2 * pit, cl = step(from, wFbmBy(floor(wq * 3.0) / 3.0, from, from));
        col *= 1.0 - cl * ((0.5 * p - 0.1 * lip) * fine + 0.04 * pit * (1.0 - fine));
      }
    }
  }
  float grade = 0.7 * (1.0 - 0.6 * mo), l = dot(col, vec3(0.3, 0.55, 0.15)); // the diorama's bleached grade
  col = mix(col, vec3(l) * vec3(1.02, 1.0, 0.9) + 0.03, 0.6 * grade);
  col = mix(col, col * vec3(0.94, 1.02, 0.96), grade);
  return pow(max(col, 0.0), vec3(0.625));
}
${PANES_GLSL}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
uint dirAt(uint i) { return texelFetch(uDir, ivec2(int(i % ${DIR_W}u), int(i / ${DIR_W}u)), 0).r; }
// (bodies, slice 3) this point's paint byte (level + 4 × look): a field
// wall's from the walls' texture, any other face's from its own cells
int paintAt() {
  if (abs(vNormal.y) < 0.5) {
    // a face of one of the field's walls, looking in
    float wall = vNormal.x < -0.5 && vPos.x >= uField.z - 0.001 ? 0.0 : vNormal.x > 0.5 && vPos.x <= uField.x + 0.001 ? 1.0
      : vNormal.z < -0.5 && vPos.z >= uField.w - 0.001 ? 2.0 : vNormal.z > 0.5 && vPos.z <= uField.y + 0.001 ? 3.0 : -1.0;
    if (wall >= 0.0) {
      if (vPos.y < 0.0) return 0;
      float along = abs(vNormal.x) > 0.5 ? vPos.z : vPos.x;
      float up = clamp(floor(vPos.y * 50.0), 0.0, ${PAINT_UP - 1}.0);
      ivec2 at = ivec2(clamp(floor(along * 50.0), -1600.0, 1599.0) + 1600.0, wall * ${PAINT_UP}.0 + up);
      return int(texelFetch(uWallPaint, at, 0).r * 255.0 + 0.5);
    }
  }
  uint base = dirAt(vFace);
  if (base == 0u) return 0;
  // the cell (20 mm from the face's low corner), its tile and the tile's place
  ivec2 c = max(ivec2(floor(vUV.xy * 50.0)), ivec2(0));
  int hmm = int(vUV.w * 1000.0 + 0.5), nv = (hmm + 319) / 320, nu = (int(vUV.z * 1000.0 + 0.5) + 319) / 320;
  ivec2 t = min(c / 16, ivec2(nu - 1, nv - 1));
  uint slot = dirAt(base - 1u + uint(t.x * nv + t.y));
  if (slot == 0u) return 0;
  ivec2 at = ivec2(int(slot % ${ATLAS_ROW}u) * 16, int(slot / ${ATLAS_ROW}u) * 16) + (c - t * 16);
  return int(texelFetch(uAtlas, at, 0).r * 255.0 + 0.5);
}
// (bullet bites, Ed 2026-12-18) how deep this face's cell c (20 mm cells
// from its low corner) is cut, mm (1e4: through the block; 0: whole or
// off the face)
float biteMm(ivec2 c) {
  int wmm = int(vUV.z * 1000.0 + 0.5), hmm = int(vUV.w * 1000.0 + 0.5);
  if (c.x < 0 || c.y < 0 || c.x >= (wmm + 19) / 20 || c.y >= (hmm + 19) / 20) return 0.0;
  uint base = dirAt(vFace);
  if (base == 0u) return 0.0;
  int nv = (hmm + 319) / 320;
  ivec2 t = c / 16;
  uint slot = dirAt(base - 1u + uint(t.x * nv + t.y));
  if (slot == 0u) return 0.0;
  ivec2 at = ivec2(int(slot % ${ATLAS_ROW}u) * 16, int(slot / ${ATLAS_ROW}u) * 16) + (c - t * 16);
  float b = floor(texelFetch(uBite, at, 0).r * 255.0 + 0.5);
  return b >= 255.0 ? 1e4 : b * 5.0;
}
// The crater seen at this point of the face, when its cell is cut: the
// eye's ray followed into the face cell by cell until it meets a cell's
// floor or the wall of a shallower one (a voxel's pit, drawn without
// geometry). x: how deep it met (mm), yzw: the face it met's normal
// (local); x < 0: nothing cut here; x >= 1e4: down a hole through.
vec4 biteSeen() {
  ivec2 cell = ivec2(floor(vUV.xy * 50.0));
  float h = biteMm(cell);
  if (h <= 0.0) return vec4(-1.0, vNormalL);
  if (h >= 1e4) return vec4(1e4, vNormalL);
  highp vec3 rd = normalize(vPos - uDark.xyz);
  bool kx = abs(vNormalL.x) > 0.5, ky = abs(vNormalL.y) > 0.5;
  vec2 dir = kx ? rd.zy : ky ? rd.xz : rd.xy;
  vec3 ua = kx ? vec3(0, 0, 1) : vec3(1, 0, 0), va = ky ? vec3(0, 0, 1) : vec3(0, 1, 0);
  float dz = max(-dot(rd, vNormalL), 0.02);
  vec2 q = vUV.xy * 1000.0;
  float z = 0.0;
  for (int i = 0; i < 40; i++) {
    vec2 lo = vec2(cell) * 20.0, hi = lo + 20.0;
    float tx = dir.x > 1e-5 ? (hi.x - q.x) / dir.x : dir.x < -1e-5 ? (lo.x - q.x) / dir.x : 1e9;
    float ty = dir.y > 1e-5 ? (hi.y - q.y) / dir.y : dir.y < -1e-5 ? (lo.y - q.y) / dir.y : 1e9;
    float tz = (h - z) / dz, tm = max(min(tx, ty), 0.0);
    if (tz <= tm) return vec4(h, vNormalL);
    q += dir * tm;
    z += dz * tm;
    ivec2 st = tx < ty ? ivec2(dir.x > 0.0 ? 1 : -1, 0) : ivec2(0, dir.y > 0.0 ? 1 : -1);
    float nh = biteMm(cell + st);
    if (nh < z) return vec4(z, -(float(st.x) * ua + float(st.y) * va));
    cell += st;
    h = nh;
    if (h >= 1e4) return vec4(1e4, vNormalL);
  }
  return vec4(h, vNormalL);
}
void main() {
  int m = int(min(vMat, ${MATERIALS - 1}u));
  vec3 base = uMatColor[m];
  int pattern = uMatPattern[m];
  vec2 uv = vUV.xy, wh = vUV.zw;
  // the block's own shade, ±vary
  float tone = 1.0 + uMatVary[m] * (vShade * 2.0 - 1.0);
  // how near this point is a border of its face (m), and the derivative's width
  float e = min(min(uv.x, wh.x - uv.x), min(uv.y, wh.y - uv.y));
  float px = max(fwidth(e), 1e-4);
  // a speckle per 50 mm voxel of the surface, in the world
  vec3 cellP = floor(vLocal * 20.0 + vNormalL * 0.5);
  float speck = h21(cellP.xz + cellP.y * 17.0);
  vec3 c = base * tone;
  int wearKind = uMatWear[m];
  // (town windows) a pane of one of a town's windows: the room behind it is
  // what is seen there (paneSeen, below), and no weather is laid on it
  highp float ppm = 1.0 / max(max(length(dFdx(vPos)), length(dFdy(vPos))), 1e-5);
  int pane = pattern == 7 || pattern == 17 ? paneAt() : 0;
  if (pane > 0) wearKind = 0;
  for (int i = 0; i < uDryCount; i++) if (all(greaterThan(vLocal, uDry[2 * i])) && all(lessThan(vLocal, uDry[2 * i + 1]))) wearKind = 0; // (indoors)
  // (the cheaper wall shader) stone in a worn place is coloured by its
  // weather alone (wornWorld; iron keeps its pattern): none is laid here
  bool weathered = uWorld > 0.5 && wearKind > 0 && wearKind != 3 && !townStone(pattern);
  if (weathered) {
  } else if (pattern == 0) {
    // grass: speckled green on top; its sides earth, a band of green at the lip
    float lip = wh.y - uv.y;
    vec3 earth = vec3(0.44, 0.34, 0.23);
    c = vNormal.y > 0.5 || lip < 0.04 || uWorld > 0.5 ? c * (0.78 + 0.44 * speck) : earth * tone * (0.85 + 0.3 * speck);
  } else if (pattern == 1) {
    c *= 0.82 + 0.36 * speck;
  } else if (pattern == 2 || pattern == 4) {
    // flags and ashlar: thin dark joints
    float joint = pattern == 2 ? 0.010 : 0.006;
    c *= (0.9 + 0.2 * speck) * mix(0.55, 1.0, smoothstep(joint - px, joint + px, e));
  } else if (pattern == 3) {
    // cobbles: wide joints, rounded faces darker toward their corners
    vec2 q = (uv - wh * 0.5) / max(wh * 0.5, vec2(1e-3));
    float round = smoothstep(0.55, 1.15, length(q));
    c *= (0.86 + 0.28 * speck) * mix(1.0, 0.72, round) * mix(0.45, 1.0, smoothstep(0.016 - px, 0.016 + px, e));
  } else if (pattern == 5) {
    float crack = h21(floor(vLocal.xz * 6.0) + floor(vLocal.y * 6.0));
    c *= (0.8 + 0.3 * speck) * (crack > 0.9 ? 0.75 : 1.0);
  } else if (pattern == 7) {
    // (hazards) ice: pale, glossy, a few white streaks
    float streak = h21(floor(vLocal.xz * 4.0 + vLocal.y * 3.0));
    c *= (0.94 + 0.08 * speck) * (streak > 0.85 ? 1.12 : 1.0);
  } else if (pattern == 8) {
    // iron: dark, rust spots, a lighter rim at its edges
    c *= (0.8 + 0.3 * speck) * mix(1.25, 1.0, smoothstep(0.004 - px, 0.004 + px, e));
    c = mix(c, vec3(0.42, 0.2, 0.1), speck > 0.88 ? 0.5 : 0.0);
  } else if (pattern == 9) {
    // rope: twisted strands along its length
    float along = wh.x >= wh.y ? uv.x : uv.y, across = wh.x >= wh.y ? uv.y : uv.x;
    c *= 0.8 + 0.25 * (0.5 + 0.5 * sin((along + across) * 600.0));
  } else if (pattern == 10) {
    // cloth: a fine weave
    vec2 w = floor(vLocal.xz * 200.0 + vLocal.y * 200.0);
    c *= 0.88 + 0.16 * mod(w.x + w.y, 2.0);
  } else if (pattern == 11) {
    // coal: black lumps
    c *= 0.6 + 0.8 * speck * speck;
  } else if (pattern == 12) {
    // water and oil (later slices): flat, darker toward the edges
    c *= 0.9 + 0.1 * smoothstep(0.0, 0.2, e);
  } else if (pattern >= 13 && pattern <= 16) {
    // (the root city, slice 1) masonry laid across the world, as the root
    // city's diorama draws it: in the face's plane (m), courses up its sides
    bool side = abs(vNormalL.y) < 0.5;
    vec2 g = abs(vNormalL.x) > 0.5 ? vLocal.zy : side ? vLocal.xy : vLocal.xz;
    float mort = 0.0;
    if (pattern == 13) {
      // megaliths: courses over a metre high, blocks two to three metres
      // long, bevelled edges, a few stones of a warmer bed
      float hh = side ? 1.15 : 1.6, row = floor(g.y / hh), L = 1.8 + 1.6 * h21(vec2(row, 5.0)), off = h21(vec2(row, 9.0)) * L;
      float ci = floor((g.x + off) / L), j = h21(vec2(row, ci));
      float ex = fract((g.x + off) / L) * L, ey = fract(g.y / hh) * hh, ed = min(min(ex, L - ex), min(ey, hh - ey));
      c *= (0.84 + 0.26 * j) * (0.9 + 0.2 * speck);
      if (ed < 0.03) mort = 1.0; else if (ed < 0.11) c *= 0.86;
      if (h21(vec2(row, ci) + 11.0) > 0.9) c = mix(c, vec3(0.62, 0.5, 0.42), 0.35);
    } else if (pattern == 14) {
      // brick: 80 mm courses of 260 mm bricks, half-bond
      float row = floor(g.y / 0.08), off = mod(row, 2.0) * 0.13, j = h21(vec2(row, floor((g.x + off) / 0.26)));
      c *= 0.8 + 0.36 * j;
      if (side && (fract(g.y / 0.08) < 0.26 || fract((g.x + off) / 0.26) < 0.08)) mort = 0.8;
    } else if (pattern == 15) {
      // roof tiles: rows along the block's longer side, each tile rounded
      vec2 q = wh.x >= wh.y ? uv.yx : uv;
      float t = fract(q.x / 0.22), j = h21(vec2(floor(q.x / 0.22), floor(q.y / 0.36 + h21(vec2(floor(q.x / 0.22), 2.0)))));
      c *= (0.78 + 0.3 * j) * (0.72 + 0.34 * sin(3.1416 * t));
      if (side) c *= 0.72; else if (t < 0.1) c *= 0.6;
    } else {
      // bands: 420 mm courses of the stone, every other one brick
      float row = floor(vLocal.y / 0.42), L = 0.9 + 0.3 * h21(vec2(row, 1.0)), off = mod(row, 2.0) * 0.45;
      float j = h21(vec2(row, floor((g.x + off) / L)));
      if (mod(row, 2.0) > 0.5) c = vec3(0.66, 0.38, 0.28) * tone;
      c *= 0.9 + 0.18 * j;
      if (side && (fract(vLocal.y / 0.42) * 0.42 < 0.021 || fract((g.x + off) / L) * L < 0.021)) mort = 1.0;
    }
    c *= mix(1.0, 0.6, mort);
  } else if (pattern == 17) {
    // (the hub at night) glow: plain by day, lit from within by the hour
    // (uGlow, below)
  } else {
    // grain: stripes across the timber's length, a dark line at its edges
    float across = wh.x >= wh.y ? uv.y : uv.x;
    float stripe = 0.5 + 0.5 * sin(across * 180.0 + vShade * 40.0 + sin((wh.x >= wh.y ? uv.x : uv.y) * 3.0) * 2.0);
    c *= (0.84 + 0.2 * stripe) * mix(0.6, 1.0, smoothstep(0.004 - px, 0.004 + px, e));
  }
  if (uPaint > 0.5 && !weathered) {
    // (painted look) per 20 mm cell and mottled, by the pattern
    float grain = pattern == 0 ? 1.2 : pattern == 1 || pattern == 5 ? 1.3 : pattern == 12 ? 0.0 : pattern == 6 || pattern == 9 || pattern == 10 ? 0.6 : 0.85;
    c = paintColour(c, vLocal, ivec3(floor(vLocal * 50.0 + vNormalL * 0.5)), grain);
  }
  if (wearKind > 0) c = uWorld > 0.5 ? wornWorld(base, c, wearKind, m, pattern, uv, wh) : worn(c, wearKind, pattern, uv, wh);
  if (vHurt > 0.5) {
    // (slices 4-5) a hurt block: darker, and cracks across its face, more
    // with each level (chipped, cracked, cut into)
    vec2 q = uv * 18.0 + vShade * 7.0;
    float line = abs(fract(q.x + 0.6 * sin(q.y * 1.7) + vShade * 3.0) - 0.5);
    float cracked = h21(floor(q * 0.5)) < 0.22 * vHurt ? 1.0 - smoothstep(0.0, 0.05, line) : 0.0;
    c *= (1.0 - 0.1 * vHurt) * (1.0 - 0.55 * cracked);
  }
  // (bullet bites) a cut cell: the crater's floor or wall where the eye
  // meets it, darker the deeper (the light falls off into it), its walls
  // lit by the way they face; down a hole through, near black
  vec4 bite = biteSeen();
  float biteLight = 1.0;
  if (bite.x >= 1e4) {
    c *= 0.04;
  } else if (bite.x > 0.0) {
    bool wall = abs(dot(bite.yzw, vNormalL)) < 0.5;
    vec3 bn = bite.yzw; // (the place is drawn unturned: local is the world)
    c = mix(c, c * 1.08 + 0.025, 0.6); // (fresh broken stone, paler than its weathered face)
    biteLight = mix(0.16, 0.85, exp(-bite.x / 28.0)) * (wall ? 0.45 + 0.55 * max(dot(bn, uKey), 0.0) : 1.0);
    c *= biteLight;
  }
  // (weather, slice 2) wet with rain where the sky is open over it (a
  // side: the column just out from it): darker (stone and earth drink it,
  // iron less), and shining: the sky, the sun or moon and the flames caught
  // in it by the angle
  float wet = 0.0;
  if (uWet > 0.0 && vNormal.y > -0.5) {
    highp vec3 q = vPos + vNormal * 0.03;
    // (Ed, 2026-12-18: no hard line where an overhang starts) the open sky
    // looked for here and 0.6 m round, so the wet fades in under an eave
    float open = 1.0;
    if (uSkyBox.z > 0.0) {
      open = 0.0;
      for (int k = 0; k < 5; k++) {
        vec2 o = k == 0 ? vec2(0.0) : vec2(k == 1 ? 0.6 : k == 2 ? -0.6 : 0.0, k == 3 ? 0.6 : k == 4 ? -0.6 : 0.0);
        open += (1.0 - smoothstep(0.0, 0.3, skyTop(q.xz + o) - q.y)) * (k == 0 ? 0.4 : 0.15);
      }
    }
    wet = uWet * open * (vNormal.y > 0.5 ? 1.0 : 0.55);
    float drinks = pattern == 8 ? 0.12 : pattern == 7 || pattern == 12 ? 0.0 : pattern == 0 || pattern == 1 ? 0.28 : 0.36;
    c *= 1.0 - drinks * wet;
  }
  // (weather and light, L1) lit by the sun or the moon, the sky and the
  // shadows (lightAt); an underside a little darker, as before
  vec3 light = uKey;
  vec3 shade = lightAt(vNormal, vNormal, vPos, 0.0) * (vNormal.y < -0.5 ? 0.94 : 1.0);
  vec3 sheen = vec3(0.0);
  if (wet > 0.0) {
    // (grass shines least: its blades break the film)
    float gloss = pattern == 0 ? 0.35 : pattern == 1 ? 0.6 : 1.0;
    highp vec3 v = normalize(uDark.xyz - vPos);
    vec3 rf = reflect(-v, vNormal);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(v, vNormal), 0.0), 5.0);
    sheen = uSkyAmb * fres * 0.55 * litSky;
    if (dot(uKeyColor, vec3(1.0)) > 0.0) sheen += uKeyColor * pow(max(dot(rf, uKey), 0.0), 60.0) * 0.9 * litSun;
    vec3 fs = vec3(0.0);
    for (int k = 0; k < ${FLAMES_MAX}; k++) {
      if (k >= uNearCount) break;
      int i = uNear[k];
      highp vec3 f = uFlame[i].xyz - vPos;
      highp float r = uFlame[i].w, d2 = dot(f, f);
      if (d2 >= r * r) continue;
      float x = 1.0 - d2 / (r * r);
      fs += uFlameColor[i].rgb * pow(max(dot(rf, f * inversesqrt(max(d2, 1e-4))), 0.0), 24.0) * x * x * 1.4;
    }
    // (Ed, 2026-12-18: rain blew the lamps out white on the paving) the
    // flames caught in the film roll off past ${WET_FLAME_KNEE} towards ${WET_FLAME_MOST}, however many
    float k = wet * gloss * litSeen;
    fs *= k;
    float fm = max(fs.r, max(fs.g, fs.b));
    if (fm > ${WET_FLAME_KNEE}) fs *= (${WET_FLAME_KNEE} + (fm - ${WET_FLAME_KNEE}) / (1.0 + (fm - ${WET_FLAME_KNEE}) / (${WET_FLAME_MOST} - ${WET_FLAME_KNEE}))) / fm;
    sheen = sheen * k + fs;
  }
  int paint = paintAt(), level = paint & 3, look = min(paint >> 2, 4);
  vec3 behind = pane > 0 ? paneSeen(pane, ppm, shade, bite.x > 0.0) : vec3(0.0);
  float mixes[4] = float[4](0.0, 0.45, 0.75, 1.0);
  // (a worn, mossy place is speckled all over: a thin spatter mixed as on
  // bare stone goes to brown and is lost in it, so it covers more there)
  if (uWorld > 0.5) { mixes[1] = 0.72; mixes[2] = 0.88; }
  // (slice 3) the looks: wet, tacky (darker), dry (brown); wet blood shines a little
  // (creatures, slice 4: look 3 is oil, near black, with a sheen; it never dries)
  // (weapon damage, slice 5: look 4 is a scuff, a pale scrape where a
  // weapon met the place, lighter than the stone, never as much as paint)
  vec3 bloods[5] = vec3[5](vec3(0.42, 0.03, 0.04), vec3(0.29, 0.03, 0.035), vec3(0.20, 0.08, 0.05), vec3(0.08, 0.07, 0.065), vec3(0.86, 0.84, 0.80));
  c = mix(c, bloods[look], mixes[level] * (look == 4 ? 0.55 : 1.0));
  if (level > 0 && (look == 0 || look == 3)) c += vec3(0.05, 0.02, 0.02) * pow(max(dot(vNormal, light), 0.0), 8.0);
  // (fix-ups: snow on things) a mechanism's top open to the sky whitens,
  // 20 mm voxel by voxel, as the snow settles on it
  if (uSnowCap > 0.0 && vNormal.y > 0.6) {
    highp vec3 q = vPos + vNormal * 0.03;
    vec3 v = floor(vPos * 50.0 - vNormal * 0.5);
    if ((uSkyBox.z <= 0.0 || skyTop(q.xz) <= q.y + 0.05) && h21(v.xz + v.y * 7.3) < uSnowCap * 1.15 - 0.1) { c = vec3(0.86, 0.88, 0.92); sheen = vec3(0.0); }
  }
  // what noise outlines while blind: each face's border, about 1.5 pixels
  float edge = uBlind.x + uBlind.y > 0.0 ? 1.0 - min(e / (1.5 * px), 1.0) : 0.0;
  // (the hub at night) a lamp's glass, a fire's coals, a window lit from
  // within: their own warm light as the lamps are lit (uGlow, FireLight's
  // lampShare), the brighter their colour the brighter
  vec3 glow = pattern == 17 ? vec3(1.0, 0.64, 0.32) * uGlow * (0.35 + 0.7 * dot(uMatColor[m], vec3(0.3, 0.5, 0.2))) : vec3(0.0);
  vec3 lit = uPaint > 0.5 ? paintLight(c, shade) : c * shade;
  if (pane > 0) { lit = mix(behind, lit, mixes[level] * (look == 4 ? 0.55 : 1.0)); glow = vec3(0.0); }
  outColor = vec4(sensed(min(lit + sheen + glow, vec3(1.0)), vPos, edge), 1.0);
}`;

  // (weather, slice 2) The falling rain: thin streaks, one an instance,
  // made in the shader from the instance's number (no buffer): each drop
  // keeps its place in a lattice of boxes uRain.y wide, 2 uRain.z tall,
  // repeating over the world and falling at uRain.w m/s (uFallOff: how far
  // the lattice has fallen, wrapped), drawn in the box round the eye. A
  // drop under its column's top on the sky map (a roof, the ground) is not
  // drawn: rain falls only where the sky is open. Lit by the sky (uRainLit)
  // and each flame near it; a streak about 2 px wide, its length its fall
  // in a frame's time.
  const RAIN_VS = `#version 300 es
uniform mat4 uViewProj;
uniform highp vec3 uEye;
uniform highp vec4 uRain; // x the strength (0..1), y the box's half width, z its half height (m), w the fall (m/s)
uniform highp float uFallOff;
uniform highp vec4 uWind; // (weather, slice 4) xy the wind (m/s, x and z), zw how far it has carried (m)
uniform vec2 uViewport;
uniform vec3 uRainLit;
uniform highp sampler2D uSkyMap;
uniform highp vec4 uSkyBox;
uniform highp vec4 uFlame[${FLAMES_MAX}];
uniform vec4 uFlameColor[${FLAMES_MAX}];
uniform int uFlames;
out vec3 vWorld;
out vec3 vColor;
out float vAlpha;
out float vAcross;
highp float h1(highp float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
void main() {
  highp float id = float(gl_InstanceID);
  highp vec3 r = vec3(h1(id), h1(id + 71.31), h1(id + 213.77));
  highp float B = uRain.y, H = uRain.z;
  highp vec3 p;
  p.x = uEye.x - B + mod(r.x * 2.0 * B + uWind.z - (uEye.x - B), 2.0 * B);
  p.z = uEye.z - B + mod(r.z * 2.0 * B + uWind.w - (uEye.z - B), 2.0 * B);
  p.y = uEye.y - H + mod(r.y * 2.0 * H - uFallOff - (uEye.y - H), 2.0 * H);
  int v = gl_VertexID;
  float tail = (v == 1 || v == 2 || v == 4) ? 1.0 : 0.0;
  float side = (v == 0 || v == 1 || v == 3) ? -1.0 : 1.0;
  highp float len = uRain.w * 0.03 * (0.8 + 0.4 * h1(id + 5.3));
  highp vec3 a = p, b = p + vec3(-uWind.x, uRain.w, -uWind.y) * (len / uRain.w); // (slice 4: slanted by the wind)
  highp float top = uSkyBox.z > 0.0 ? texture(uSkyMap, (p.xz - uSkyBox.xy) * uSkyBox.zw).r : -1e9;
  highp float flat_d = length(p.xz - uEye.xz);
  float fade = (1.0 - smoothstep(0.65 * B, B, flat_d)) * smoothstep(0.25, 1.0, distance(p, uEye)) * (1.0 - smoothstep(0.7 * H, H, abs(p.y - uEye.y)));
  if (p.y < top || fade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vColor = vec3(0.0); vAlpha = 0.0; vAcross = 0.0; vWorld = p; return; }
  highp vec4 ca = uViewProj * vec4(a, 1.0), cb = uViewProj * vec4(b, 1.0);
  if (ca.w < 0.05 || cb.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vColor = vec3(0.0); vAlpha = 0.0; vAcross = 0.0; vWorld = p; return; }
  highp vec2 sa = ca.xy / ca.w, sb = cb.xy / cb.w;
  highp vec2 d = (sb - sa) * uViewport;
  highp vec2 n = length(d) > 1e-4 ? normalize(vec2(-d.y, d.x)) : vec2(1.0, 0.0);
  highp vec4 c = tail > 0.5 ? cb : ca;
  c.xy += n * side * 2.0 / uViewport * c.w;
  gl_Position = c;
  vWorld = tail > 0.5 ? b : a;
  vAcross = side;
  // the light on it: the sky's, and each flame near
  vec3 l = uRainLit;
  for (int i = 0; i < ${FLAMES_MAX}; i++) {
    if (i >= uFlames) break;
    highp vec3 f = p - uFlame[i].xyz;
    highp float rr = uFlame[i].w, d2 = dot(f, f);
    if (d2 >= rr * rr) continue;
    float x = 1.0 - d2 / (rr * rr);
    l += uFlameColor[i].rgb * x * x / (1.0 + d2 * ${FLAME_FALL.toFixed(3)}) * 1.6;
  }
  vColor = l * 1.45 + 0.04;
  vAlpha = (0.32 + 0.18 * h1(id + 9.1)) * fade * mix(0.5, 1.0, tail);
}`;
  const RAIN_FS = `#version 300 es
precision highp float;
${MURK}
${AIR_SEEN}
in vec3 vWorld;
in vec3 vColor;
in float vAlpha;
in float vAcross;
out vec4 outColor;
void main() {
  float e = 1.0 - abs(vAcross);
  outColor = vec4(murked(aired(vColor, vWorld), vWorld), vAlpha * e);
}`;

  // (weather, slice 3) The lying snow: Grid.snowMesh's quads (its tops,
  // and its sides where two columns' snow differ), each corner's height
  // worked out here from the snow fallen (uFallen: x the snow fallen at a
  // full share, y the most that lies; hundredths of a mm), so the snow
  // grows with no new mesh: a column's depth is its share of it, or its
  // own stack's (pressed voxels, loose snow, and what fell since it was
  // made), in 20 mm voxels (a column under half a voxel lies under its
  // floor, unseen). A side's corner stands no lower than its floor
  // (aFloor.y). White, packed snow greyer; lit as the place is.
  const SNOW_VS = `#version 300 es
layout(location = 0) in uvec2 aCol;
layout(location = 1) in ivec2 aFloor;
layout(location = 2) in uvec4 aSnow;
layout(location = 3) in float aFell;
layout(location = 4) in ivec2 aLee; // (weather, slice 4) its lee share (per mille) and the octant it was worked out for
layout(location = 5) in float aBled; // (fix-ups) the snow fallen when its stain last landed (−1 none)
uniform mat4 uViewProj;
uniform highp vec2 uOrigin; // the field's corner (m)
uniform highp vec2 uFallen;
uniform highp vec2 uDrift; // (slice 4) the snow drifted (hundredths of a mm) and its octant
uniform highp vec4 uDark; // (LIT's: the eye, xyz)
out highp vec3 vPos;
out float vPacked;
flat out uint vFace;
flat out uint vStain; // (weather, slice 7) a liquid on the column: kind × 16 + how much (sixteenths)
out float vStainSeen; // (fix-ups) how much of a stain that landed on it the snow since leaves seen
void main() {
  vFace = aSnow.w & 3u;
  vStain = aSnow.w >> 2u;
  vStainSeen = aBled < 0.0 ? 1.0 : 1.0 - smoothstep(0.0, ${STAIN_COVERED.toFixed(1)}, max(0.0, uFallen.x - aBled) * float(aSnow.x) / 1000.0);
  highp float s = float(aSnow.x), L = float(aSnow.y), P = float(aSnow.z) * 2000.0, d;
  if (aFell < 0.0) d = clamp(floor(uFallen.x * s / 1000.0) + (s > 0.0 && aLee.y == int(uDrift.y) ? floor(uDrift.x * float(aLee.x) / 1000.0) : 0.0), 0.0, uFallen.y);
  else d = P + min(L + floor(max(0.0, uFallen.x - aFell) * s / 1000.0), max(0.0, uFallen.y - P));
  highp float vox = floor(d / 2000.0 + 0.5), F = float(aFloor.x) / 1000.0;
  highp float y = max(vox > 0.0 ? F + vox * 0.02 : F - 0.05, float(aFloor.y) / 1000.0);
  vPos = vec3(uOrigin.x + float(aCol.x) * 0.02, y, uOrigin.y + float(aCol.y) * 0.02);
  // (a side stands 2 mm out toward the eye, before the ground's own step face)
  if (vFace == 1u) vPos.x += uDark.x >= vPos.x ? 0.002 : -0.002;
  if (vFace == 2u) vPos.z += uDark.z >= vPos.z ? 0.002 : -0.002;
  vPacked = d > 0.0 ? min(1.0, P / d) : 0.0;
  gl_Position = uViewProj * vec4(vPos, 1.0);
}`;
  const SNOW_FS = `#version 300 es
precision highp float;
${HEARD}${LIT}
in highp vec3 vPos;
in float vPacked;
flat in uint vFace;
flat in uint vStain;
in float vStainSeen;
uniform highp vec2 uDrift; // (fix-ups: fine snow) y: the wind's octant, the way the ripples run
out vec4 outColor;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// (fix-ups: fine snow) the lie of the loose snow's top, in 20 mm voxels
// (0..2) for column c (in 20 mm): ridges running with the wind (w), a few
// voxels across and tens long, bumps of a few voxels, and a voxel here and
// there; drawn only near the eye (no geometry: each column's top and the
// side it shows to a lower neighbour shaded as if stepped)
float fineAt(vec2 c, vec2 w) {
  vec2 q = vec2(dot(c, w), dot(c, vec2(-w.y, w.x)));
  float rip = sin(q.y * 0.75 + 2.2 * sin(q.x * 0.09 + h21(floor(q / 60.0)) * 6.28) + h21(floor(vec2(q.x / 30.0, q.y / 9.0))) * 2.0);
  float bump = h21(floor(c / 4.0)) - 0.5, grain = h21(c) - 0.5;
  return floor(clamp(1.1 + 0.9 * rip + 0.9 * bump + 0.35 * grain, 0.0, 2.99));
}
void main() {
  // (a side faces the lower column, the side the eye sees it from)
  highp vec3 e = uDark.xyz - vPos;
  vec3 n = vFace == 1u ? vec3(e.x >= 0.0 ? 1.0 : -1.0, 0.0, 0.0) : vFace == 2u ? vec3(0.0, 0.0, e.z >= 0.0 ? 1.0 : -1.0) : vec3(0.0, 1.0, 0.0);
  // a speck per voxel of the surface, and a glint now and then
  vec3 cell = floor(vPos * 50.0 - n * 0.5);
  float speck = h21(cell.xz + cell.y * 17.0);
  // (fix-ups: fine snow) near the eye, the loose snow's top in 20 mm steps
  float fine = vFace == 0u ? (1.0 - smoothstep(${FINE_NEAR.toFixed(2)}, ${FINE_FAR.toFixed(2)}, length(e))) * (1.0 - vPacked) : 0.0;
  float lift = 0.0;
  if (fine > 0.01) {
    float a = uDrift.y * 0.7853982;
    vec2 w = vec2(cos(a), sin(a)), cc = cell.xz, f = fract(vPos.xz * 50.0);
    float h = fineAt(cc, w);
    float px = fineAt(cc + vec2(1.0, 0.0), w), mx = fineAt(cc - vec2(1.0, 0.0), w), pz = fineAt(cc + vec2(0.0, 1.0), w), mz = fineAt(cc - vec2(0.0, 1.0), w);
    // (a step's side: the edge of this column toward a lower neighbour)
    vec3 m = vec3(0.0, 1.0, 0.0);
    float edge = 0.3;
    if (f.x > 1.0 - edge && px < h) m = vec3(1.0, 0.7, 0.0);
    else if (f.x < edge && mx < h) m = vec3(-1.0, 0.7, 0.0);
    else if (f.y > 1.0 - edge && pz < h) m = vec3(0.0, 0.7, 1.0);
    else if (f.y < edge && mz < h) m = vec3(0.0, 0.7, -1.0);
    n = normalize(mix(n, normalize(m), fine));
    // (a column higher than those round it catches more light; one in a
    // hollow less)
    lift = (h - 0.25 * (px + mx + pz + mz) + 0.5 * (h - 1.0)) * fine;
  }
  vec3 c = mix(vec3(0.86, 0.88, 0.92), vec3(0.70, 0.73, 0.78), vPacked) * (0.93 + 0.09 * speck) * (1.0 + 0.045 * lift);
  // (weather, slice 7) blood soaked into the snow, red, patchy by the voxel
  // (fix-ups: blood on snow) a column a drop landed on is bright red; more
  // soaks darker (and spreads to the columns round it: the grid's); the
  // snow fallen since buries it
  if (vStain > 0u && vStainSeen > 0.01) {
    uint kind = vStain >> 4u;
    float much = float(vStain & 15u) / 15.0;
    vec3 tint = kind == 1u ? mix(vec3(0.78, 0.05, 0.06), vec3(0.32, 0.02, 0.03), smoothstep(0.2, 1.0, much)) : kind == 2u ? vec3(0.25, 0.04, 0.035) : kind == 3u ? vec3(0.62, 0.55, 0.25) : vec3(0.10, 0.09, 0.08);
    c = mix(c, tint * (0.9 + 0.2 * speck), clamp(0.72 + 0.25 * much, 0.0, 0.96) * vStainSeen);
  }
  // (snow takes light in and gives it out round about: a side is lit
  // nearly as its top is, a little less)
  vec3 shade = lightAt(vFace == 0u ? n : normalize(n + vec3(0.0, 1.4, 0.0)), n, vPos, 0.5) * (vFace == 0u ? 1.0 : 0.88);
  vec3 glint = speck > 0.985 && vPacked < 0.5 && dot(uKeyColor, vec3(1.0)) > 0.0 ? uKeyColor * 0.35 * max(dot(n, uKey), 0.0) * shadowAt(vPos, n) : vec3(0.0);
  outColor = vec4(sensed(min(c * shade + glint, vec3(1.0)), vPos, 0.0), 1.0);
}`;
  // (weather, slice 3) The falling snow: flakes, each a 20 mm voxel (a
  // little bigger far off, so it is seen), one an instance of the cube,
  // placed as the rain's drops are (a lattice round the eye, falling at
  // uSnow.w m/s, swaying), unseen under its column's top on the sky map.
  const FLAKE_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
uniform mat4 uViewProj;
uniform highp vec3 uEye;
uniform highp vec4 uSnow; // x the strength (0..1), y the box's half width, z its half height (m), w the fall (m/s)
uniform highp float uTime;
uniform highp vec4 uWind; // (weather, slice 4) xy the wind (m/s), zw how far it has carried (m)
uniform vec3 uFlakeLit;
uniform highp sampler2D uSkyMap;
uniform highp vec4 uSkyBox;
out vec3 vWorld;
out vec3 vColor;
highp float h1(highp float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
void main() {
  highp float id = float(gl_InstanceID);
  highp vec3 r = vec3(h1(id), h1(id + 71.31), h1(id + 213.77));
  highp float B = uSnow.y, H = uSnow.z, t = uTime;
  highp vec3 p;
  highp float carry = 0.8 + 0.4 * r.y; // (slice 4: each flake carried a little more or less)
  p.x = uEye.x - B + mod(r.x * 2.0 * B + 0.3 * sin(t * (0.6 + 0.5 * r.y) + id) + uWind.z * carry - (uEye.x - B), 2.0 * B);
  p.z = uEye.z - B + mod(r.z * 2.0 * B + 0.3 * cos(t * (0.5 + 0.4 * r.x) + id * 1.7) + uWind.w * carry - (uEye.z - B), 2.0 * B);
  p.y = uEye.y - H + mod(r.y * 2.0 * H - mod(t * uSnow.w * (0.8 + 0.4 * h1(id + 3.1)), 2.0 * H) - (uEye.y - H), 2.0 * H);
  highp float top = uSkyBox.z > 0.0 ? texture(uSkyMap, (p.xz - uSkyBox.xy) * uSkyBox.zw).r : -1e9;
  highp float dist = distance(p, uEye);
  float fade = (1.0 - smoothstep(0.65 * B, B, length(p.xz - uEye.xz))) * (1.0 - smoothstep(0.7 * H, H, abs(p.y - uEye.y)));
  if (p.y < top || dist < 0.3 || h1(id + 9.7) > fade) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vColor = vec3(0.0); vWorld = p; return; }
  vWorld = p + aCorner * 0.02 * max(1.0, dist / 6.0);
  float face = aNormal.y > 0.5 ? 1.0 : aNormal.y < -0.5 ? 0.75 : 0.88;
  vColor = uFlakeLit * face;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const FLAKE_FS = `#version 300 es
precision highp float;
${MURK}
${AIR_SEEN}
in vec3 vWorld;
in vec3 vColor;
out vec4 outColor;
void main() {
  outColor = vec4(murked(aired(vColor, vWorld), vWorld), 1.0);
}`;

  // (weather, slice 4) What the wind blows: Debris's bits, each an
  // instance of the cube sized by its kind (a leaf a flat bit three voxels
  // across, a straw a thin stalk, grit a voxel), turned by its yaw, pitch
  // and roll, coloured by its kind and shade; lit as the place is.
  // (Weather, slice 6) kind 3: a puff of breath or steam, a pale voxel
  // its shade's share of 20 mm across (Cold's: up to twice it, spreading
  // and thinning as it goes).
  const DEBRIS_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in highp vec4 aAt; // x, y, z (m), yaw
layout(location = 3) in vec4 aTurn; // pitch, roll, kind, shade
uniform mat4 uViewProj;
out highp vec3 vPos;
out vec3 vN;
out vec3 vColor;
mat3 turn(float yaw, float pitch, float roll) {
  float cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch), cr = cos(roll), sr = sin(roll);
  mat3 Y = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 P = mat3(1.0, 0.0, 0.0, 0.0, cp, sp, 0.0, -sp, cp);
  mat3 R = mat3(cr, sr, 0.0, -sr, cr, 0.0, 0.0, 0.0, 1.0);
  return Y * P * R;
}
void main() {
  int kind = int(aTurn.z + 0.5);
  float sh = aTurn.w;
  vec3 size = kind == 0 ? vec3(0.06, 0.008, 0.04) : kind == 1 ? vec3(0.08, 0.008, 0.016) : kind == 3 ? vec3(0.02 * clamp(sh, 0.0, 2.0)) : vec3(0.02);
  vec3 c = kind == 0 ? (sh < 0.3 ? mix(vec3(0.40, 0.24, 0.09), vec3(0.55, 0.30, 0.08), sh / 0.3) : sh < 0.75 ? mix(vec3(0.62, 0.36, 0.09), vec3(0.66, 0.55, 0.18), (sh - 0.3) / 0.45) : mix(vec3(0.36, 0.38, 0.14), vec3(0.30, 0.22, 0.10), (sh - 0.75) / 0.25))
    : kind == 1 ? mix(vec3(0.74, 0.64, 0.36), vec3(0.56, 0.46, 0.24), sh) : kind == 3 ? vec3(0.86, 0.88, 0.9) : mix(vec3(0.34, 0.31, 0.27), vec3(0.52, 0.48, 0.41), sh);
  mat3 m = turn(aAt.w, aTurn.x, aTurn.y);
  vPos = aAt.xyz + m * (aCorner * size) + vec3(0.0, size.y * 0.5, 0.0);
  vN = normalize(m * aNormal);
  vColor = c;
  gl_Position = uViewProj * vec4(vPos, 1.0);
  if (kind == 3) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // (fix 6: breath and steam are drawn as mist, PUFF_*)
}`;
  // (fix 6, 2026-12-09) Breath and steam (Debris's kind 3) as mist: the same
  // voxel-sized cubes, pale, lit as the place is, faint (the instance's
  // pitch slot is its opacity: Cold's) and soft at their edges, drawn over
  // what is solid writing no depth; the other kinds are not drawn here.
  const PUFF_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in highp vec4 aAt; // x, y, z (m), yaw
layout(location = 3) in vec4 aTurn; // opacity, roll, kind, size (× 20 mm)
uniform mat4 uViewProj;
out highp vec3 vPos;
out vec3 vN;
out vec3 vQ;
out float vAlpha;
flat out vec2 vTurn;
void main() {
  vTurn = vec2(gl_InstanceID % 4, (gl_InstanceID / 4) % 4);
  float s = 0.02 * clamp(aTurn.w, 0.0, 3.0);
  float cy = cos(aAt.w), sy = sin(aAt.w);
  mat3 m = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  vPos = aAt.xyz + m * (aCorner * s);
  vN = m * aNormal;
  vQ = aCorner;
  vAlpha = clamp(aTurn.x, 0.0, 1.0);
  gl_Position = int(aTurn.z + 0.5) == 3 && vAlpha > 0.0 ? uViewProj * vec4(vPos, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
  const PUFF_FS = `#version 300 es
precision highp float;
${MURK}${LIT}
in highp vec3 vPos;
in vec3 vN;
in vec3 vQ;
in float vAlpha;
flat in vec2 vTurn;
${DOTS}
out vec4 outColor;
void main() {
  vec3 n = normalize(vN);
  // soft at the edges: thinner toward each face's border and corners
  vec3 a = abs(vQ) * 2.0;
  float mx = max(a.x, max(a.y, a.z));
  float edge = 1.0 - smoothstep(0.3, 1.2, sqrt(max(dot(a, a) - mx * mx, 0.0)));
  if (!dotAt(vAlpha * edge, vTurn)) discard;
  // lit as mist is: most by what shines through it toward the eye (the
  // light behind it), some by all round (the wrap)
  highp vec3 away = normalize(vPos - uDark.xyz);
  vec3 shade = lightAt(away, n, vPos, 1.0) * 1.3;
  outColor = vec4(murked(min(vec3(0.86, 0.88, 0.9) * shade, vec3(1.0)), vPos), 1.0);
}`;
  const DEBRIS_FS = `#version 300 es
precision highp float;
${HEARD}${LIT}
in highp vec3 vPos;
in vec3 vN;
in vec3 vColor;
out vec4 outColor;
void main() {
  vec3 n = normalize(vN);
  vec3 shade = lightAt(n, n, vPos, 0.4);
  outColor = vec4(sensed(min(vColor * shade, vec3(1.0)), vPos, 0.0), 1.0);
}`;

  // The sky where the eyes do not see: one triangle over the screen, drawn
  // first; each pixel's view ray, from the camera, is taken to where it
  // meets the floor's plane (below the horizon) or far away (above it), and
  // murked there as the world is. Nothing is drawn where the murk is 0.
  // (hazards, slice 2) The water's surfaces: one quad a wet basin at its
  // level (Water.surfaces lays them out: x, y, z, then the current's vx,
  // vz), translucent, ripples drifting with the current; drawn after what
  // is solid, both faces (seen from under too), writing no depth.
  // (Weather, slice 1) the grid's water is drawn by the same program: its
  // tops and its sides (the face: 0 up, 1 +x, 2 −x, 3 +z, 4 −z), lit by
  // the sun or the moon, the sky and the flames (LIT), the sky and the sun
  // caught in it by the angle (a Fresnel share).
  const WATER_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aFlow;
layout(location = 2) in float aFace;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec2 vFlow;
flat out int vFace;
flat out int vStain;
void main() {
  vWorld = aPos;
  vFlow = aFlow;
  // (weather, slice 7) the face's number carries the liquid: face + 8 ×
  // (kind × 16 + the dye's share in fifteenths)
  int raw = int(aFace + 0.5);
  vFace = raw & 7;
  vStain = raw >> 3;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;
  const WATER_FS = `#version 300 es
precision highp float;
${MURK}
${LIT}
in vec3 vWorld;
in vec2 vFlow;
flat in int vFace;
flat in int vStain;
uniform float uTime;
uniform vec3 uEye;
uniform sampler2D uDye;
uniform vec4 uDyeBox; // (bodies, slice 3) the dye's x0, z0 and 1 / its size (m)
uniform vec3 uLit; // (L1) the light on plain things: 1 at a clear midday
uniform vec3 uZenith; // (weather, slice 1) the sky it catches
uniform vec3 uHorizon;
${AIR_SEEN}
${DOTS}
out vec4 outColor;
void main() {
  vec2 q = vWorld.xz - vFlow * uTime;
  float r = sin(q.x * 3.1 + uTime * 1.3) * sin(q.y * 2.7 - uTime * 1.1) + 0.5 * sin((q.x + q.y) * 5.3 + uTime * 2.0);
  // the ripples' slope, for what the surface catches
  vec2 slope = vec2(3.1 * cos(q.x * 3.1 + uTime * 1.3) * sin(q.y * 2.7 - uTime * 1.1) + 2.65 * cos((q.x + q.y) * 5.3 + uTime * 2.0),
                    2.7 * sin(q.x * 3.1 + uTime * 1.3) * cos(q.y * 2.7 - uTime * 1.1) + 2.65 * cos((q.x + q.y) * 5.3 + uTime * 2.0));
  vec3 n = vFace == 0 ? normalize(vec3(-slope.x * 0.025, 1.0, -slope.y * 0.025))
    : vFace == 1 ? vec3(1.0, 0.0, 0.0) : vFace == 2 ? vec3(-1.0, 0.0, 0.0) : vFace == 3 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0);
  vec3 flat_n = vFace == 0 ? vec3(0.0, 1.0, 0.0) : n;
  vec3 base = vec3(0.16, 0.30, 0.34);
  // (bodies, slice 3) blood in the water: toward a dark red, a little thicker
  float dye = texture(uDye, (vWorld.xz - uDyeBox.xy) * uDyeBox.zw).r;
  base = mix(base, vec3(0.30, 0.03, 0.035), dye);
  // (weather, slice 7) the grid's liquids by kind: blood dark red, the
  // undead's ooze near black red, vomit a sour yellow-brown, oil near black
  // with a rainbow sheen (it floats: a little shows strongly)
  int kind = vStain >> 4;
  float share = float(vStain & 15) / 15.0, oil = 0.0;
  if (kind == 1) { base = mix(base, vec3(0.26, 0.015, 0.02), sqrt(share)); dye = max(dye, share); }
  else if (kind == 2) { base = mix(base, vec3(0.09, 0.02, 0.018), sqrt(share)); dye = max(dye, share); }
  else if (kind == 3) { base = mix(base, vec3(0.36, 0.30, 0.12), sqrt(share)); dye = max(dye, share * 0.6); }
  else if (kind == 4) { oil = min(1.0, share * 3.0); base = mix(base, vec3(0.035, 0.03, 0.025), oil); dye = max(dye, oil * 0.8); }
  vec3 light = lightAt(flat_n, flat_n, vWorld, 0.2);
  vec3 c = (base + vec3(0.05, 0.07, 0.07) * r * (1.0 - 0.6 * dye)) * light * 0.8;
  // what the surface catches: the sky by the angle, the key light's glint
  vec3 v = normalize(uEye - vWorld);
  float cosv = max(dot(v, n), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  vec3 rf = reflect(-v, n);
  vec3 sky = mix(uHorizon, uZenith, clamp(rf.y, 0.0, 1.0)) * skySeen(vWorld, flat_n);
  float glint = pow(max(dot(rf, uKey), 0.0), 120.0) * (dot(uKeyColor, vec3(1.0)) > 0.0 ? shadowAt(vWorld, flat_n) : 0.0);
  c = mix(c, sky * litSeen, fres * 0.85) + uKeyColor * glint * 1.5 * litSeen; // (the lit colour carries the darkness's share already: lightAt's)
  if (oil > 0.0) c += oil * (0.04 + 0.12 * fres) * (0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + 0.6 * r + 2.0 * fres))) * light;
  float edge = abs(v.y);
  float a = (vFace == 0 ? mix(0.7, 0.45, edge) : 0.5) + 0.12 * dye + fres * 0.2;
  if (!dotAt(min(a, 0.95), vec2(0.0))) discard;
  outColor = vec4(murked(aired(c, vWorld), vWorld), 1.0);
}`;
  // (hazards, slice 3) Fire and smoke: round points, sized in metres, soft
  // at their edges; a flame white-yellow at its heart to red at its rim, a
  // glow a faint orange halo, smoke a grey puff.
  const FIRE_VS = `#version 300 es
layout(location = 0) in vec4 aPos;
layout(location = 1) in vec2 aKind;
uniform mat4 uViewProj;
uniform float uPxPerM;
out vec3 vWorld;
out vec2 vKind;
flat out vec2 vTurn;
void main() {
  vTurn = vec2(gl_VertexID % 4, (gl_VertexID / 4) % 4);
  vWorld = aPos.xyz;
  vKind = aKind;
  gl_Position = uViewProj * vec4(aPos.xyz, 1.0);
  gl_PointSize = clamp(aPos.w * uPxPerM / max(gl_Position.w, 0.05), 1.0, 512.0);
}`;
  const FIRE_FS = `#version 300 es
precision highp float;
${MURK}
in vec3 vWorld;
in vec2 vKind;
uniform vec3 uLit; // (L1) the light on the smoke: 1 at a clear midday
uniform float uGlowsOnly; // (the wheel at night) 1: the fireflies alone (the flames drawn as voxels)
flat in vec2 vTurn;
${AIR_SEEN}
${DOTS}
out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0 || (uGlowsOnly > 0.5 && vKind.x < 2.5)) discard;
  float seen = murkSeen(vWorld), aSeen = airSeen(vWorld); // (L3: flames and glows dimmed by the air between)
  float k = vKind.x, s = vKind.y;
  if (k < 0.5) {
    float heart = 1.0 - r;
    vec3 c = mix(vec3(0.85, 0.18, 0.04), vec3(1.0, 0.85, 0.45), heart * heart);
    outColor = vec4(c * (0.55 + 0.45 * s) * heart * seen * aSeen, 1.0);
  } else if (k < 1.5) {
    float g = (1.0 - r) * (1.0 - r);
    outColor = vec4(vec3(0.5, 0.22, 0.06) * g * (0.18 + 0.07 * s) * seen * aSeen, 1.0);
  } else if (k > 2.5) { // (the wheel at night: a firefly, a yellow-green glow with a bright heart)
    float g = (1.0 - r) * (1.0 - r), heart = smoothstep(0.25, 0.0, r);
    outColor = vec4((vec3(0.55, 0.8, 0.2) * g * 0.5 + vec3(0.9, 1.0, 0.6) * heart) * s * seen * aSeen, 1.0);
  } else {
    if (!dotAt((1.0 - r) * (0.25 + 0.45 * s), vTurn)) discard;
    outColor = vec4(mix(aired(vec3(0.2, 0.19, 0.18) * uLit, vWorld), uMurk.rgb, 1.0 - seen), 1.0);
  }
}`;
  // (fix 7, 2026-12-09) The flames as voxels: Fire.points' flames (kind 0)
  // each a small cube (its size the point's, m) of its own light, its heat
  // (the shade: 1 the white-yellow heart .. 0 a red tip) its colour, a top
  // a little brighter and its sides a little darker so it reads as a cube;
  // drawn solid (depth written), faded by the even air and the murk. The
  // light they cast is FireLight's, as before.
  const FLAMEBOX_VS = `#version 300 es
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in highp vec4 aAt; // x, y, z, size (m)
layout(location = 3) in vec2 aKind; // kind (0 a flame), heat
uniform mat4 uViewProj;
out highp vec3 vWorld;
out float vHeat;
out float vFace;
void main() {
  vWorld = aAt.xyz + aCorner * aAt.w;
  vHeat = clamp(aKind.y, 0.0, 1.0);
  vFace = aNormal.y > 0.5 ? 1.12 : aNormal.y < -0.5 ? 0.8 : abs(aNormal.x) > 0.5 ? 0.94 : 0.88;
  gl_Position = aKind.x < 0.5 ? uViewProj * vec4(vWorld, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
  const FLAMEBOX_FS = `#version 300 es
precision highp float;
${MURK}
in highp vec3 vWorld;
in float vHeat;
in float vFace;
uniform vec3 uLit;
${AIR_SEEN}
${DOTS}
out vec4 outColor;
void main() {
  float h = vHeat;
  if (!dotAt(mix(0.5, 1.0, smoothstep(0.1, 0.6, h)), vec2(0.0))) discard; // (its red tips let through)
  vec3 c = h > 0.66 ? mix(vec3(1.0, 0.78, 0.30), vec3(1.0, 0.96, 0.74), (h - 0.66) / 0.34)
    : h > 0.33 ? mix(vec3(0.98, 0.45, 0.08), vec3(1.0, 0.78, 0.30), (h - 0.33) / 0.33)
    : mix(vec3(0.62, 0.10, 0.03), vec3(0.98, 0.45, 0.08), h / 0.33);
  outColor = vec4(murked(aired(c * vFace * (1.3 + 0.4 * h), vWorld), vWorld), 1.0);
}`;
  // Under the water, the eye sees through it: the screen tinted.
  const TINT_FS = `#version 300 es
precision mediump float;
in vec2 vNdc;
uniform vec4 uTint;
out vec4 outColor;
void main() {
  outColor = uTint;
}`;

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
  // (weather and light, slice L1) The sky itself, drawn first, over the
  // whole screen, writing no depth: from the horizon's colour to the
  // zenith's, darker below the horizon; the sun's disc and its glow, the
  // moon's disc, the stars (square, a few pixels, turning about the pole
  // with the hour) by night.
  const HEAVEN_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uEye;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
uniform vec2 uStars; // how many show (0..1), their turn (radians)
uniform vec4 uBolt; // (lightning) toward it (radians about y, x = cos), the cloud's height (radians up), its seed, how bright (0: none)
uniform bool uBoltOnly; // (lightning) the bolt alone, added over the sky after the air (else the rain's air hides it), at the far plane
out vec4 outColor;
float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float h11(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
// (lightning) the bolt's sideways wander (radians) at height share t (0 ground, 1 cloud): kinked lines, each octave finer
float boltOff(float t, float seed, float top) {
  float off = 0.0, amp = 0.09 * top;
  for (int i = 0; i < 5; i++) {
    float fr = 3.0 * pow(2.0, float(i)), k = floor(t * fr), f = fract(t * fr), o = seed + float(i) * 17.31;
    off += mix(h11(k + o) - 0.5, h11(k + 1.0 + o) - 0.5, f) * amp;
    amp *= 0.5;
  }
  return off;
}
void main() {
  vec4 q = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(q.xyz / q.w - uEye);
  float up = d.y;
  gl_FragDepth = 1.0;
  vec3 c = vec3(0.0);
  if (!uBoltOnly) {
  c = up >= 0.0 ? mix(uHorizon, uZenith, pow(up, 0.6)) : mix(uHorizon, uHorizon * 0.5, smoothstep(0.0, 0.3, -up));
  float s = max(dot(d, uSunDir), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.5, uSunDir.y);
  c += uSunColor * (pow(s, 10.0) * (0.05 + 0.12 * low) + pow(s, 200.0) * 0.25 + smoothstep(0.99955, 0.9998, s) * 2.0);
  float m = max(dot(d, uMoonDir), 0.0);
  c += uMoonColor * (pow(m, 80.0) * 0.05 + smoothstep(0.99965, 0.99985, m) * 0.85);
  if (uStars.x > 0.0 && up > 0.0) {
    float t = uStars.y;
    vec3 r = vec3(d.x * cos(t) - d.y * sin(t), d.x * sin(t) + d.y * cos(t), d.z);
    vec3 cell = floor(r * 420.0);
    float h = h31(cell);
    float star = smoothstep(0.9975, 1.0, h) * (0.4 + 0.6 * h31(cell + 7.0));
    c += vec3(0.85, 0.88, 1.0) * star * 2.4 * uStars.x * smoothstep(0.0, 0.2, up) * (1.0 - m * m * m);
  }
  }
  if (uBolt.w > 0.0 && up > -0.02) {
    float el = asin(clamp(up, -1.0, 1.0)), t = clamp(el / uBolt.y, 0.0, 1.0);
    if (el < uBolt.y) {
      float az = atan(d.z, d.x);
      float da = az - uBolt.x - boltOff(t, uBolt.z, uBolt.y);
      da = mod(da + 3.14159265, 6.2831853) - 3.14159265;
      float w = abs(da) * cos(el);
      // a fork: from partway down, its own wander added to the main's
      float tb = 0.35 + 0.35 * h11(uBolt.z + 3.0);
      float fork = 1.0;
      if (t < tb) {
        float db = da - (boltOff(t, uBolt.z + 91.0, uBolt.y) - boltOff(tb, uBolt.z + 91.0, uBolt.y)) * 2.5 - (tb - t) * uBolt.y * 0.35 * sign(h11(uBolt.z + 5.0) - 0.5);
        fork = abs(mod(db + 3.14159265, 6.2831853) - 3.14159265) * cos(el);
      }
      float core = smoothstep(0.0022, 0.0006, w) + 0.6 * smoothstep(0.0016, 0.0004, fork) * smoothstep(0.0, 0.25, t);
      c += vec3(0.82, 0.87, 1.0) * (core * 5.0 + exp(-w * 90.0) * 0.35) * uBolt.w;
    }
  }
  outColor = vec4(c, 1.0);
}`;
  // (dotted see-through, Ed 2026-12-24) What lets light by is drawn as solid
  // dots with what is behind showing between them, more dots the more it
  // hides, as the player's own gun over the middle of the view is: leaves
  // and wax (Place.THIN), water, breath, smoke, a flame's tips. A dot is a
  // pixel of the canvas, as the gun's are: the brush smooths ones of two
  // away, and ones of three and more swim as the view turns. `turn` moves
  // the pattern (whole numbers), so puffs one behind another each hide some
  // of what is left.
  // (the leaves' and wax's) the place's depth, those dots alone; the place
  // is then lit only where its own depth was laid
  const THIN_FS = () => `#version 300 es
precision highp float;
${DOTS}
in vec3 vPos;
flat in uint vMat;
flat in uint vFace;
uniform float uThin[${MATERIALS}]; // each material's share that hides (1: solid)
uniform vec3 uEye;
void main() {
  float share = uThin[min(vMat, ${MATERIALS - 1}u)], a = abs(share);
  // (each block's dots turned its own way: a crown leaves deep hides more
  // than its edge; not water's, under 0, or its tiles would show)
  uint h = (vFace / 6u) * 2654435761u >> 28;
  vec2 turn = share < 0.0 ? vec2(0.0) : vec2(h & 3u, h >> 2);
  if (a < 1.0 && !dotAt(mix(a, 1.0, smoothstep(${(THIN_FAR * 0.5).toFixed(1)}, ${THIN_FAR.toFixed(1)}, distance(vPos, uEye))), turn)) discard;
}`;
  // (L1) the shadow maps' programs: depth only
  const SHADOW_FS = `#version 300 es
precision mediump float;
void main() {}`;

  // (weather and light, slice L3) Light through the air. The things that
  // are solid are drawn off screen (AIR_FB); their depth is read here. The
  // in-scattering is stepped along each ray, from the eye to what is solid
  // there (or AIR_SKY over the sky), at 1 / AIR_DIV of the screen: the
  // air's thickness (Air's `airAt`: fog, what falls, the rooms' smoke, a
  // fire's plume), the light it takes in (the ambient, less under a roof;
  // the sun or the moon by the shadow cascades, scattered forward; each
  // flame within reach, its fall-off summed exactly along the ray, once,
  // its shadow (if it casts one) read at each step; fog light: in thick air a shadow there blurred and partly lit again) and how much of what is behind it lets through. Out: the light
  // added (rgb) and what is let through (a). The steps are spread by a
  // fixed noise per pixel, the steps closer near the eye.
  const PLUMES_MOST = window.Air ? window.Air.MOST_PLUMES : 8, PLUME_TALL = window.Air ? window.Air.PLUME_TALL : 3.2; // (6c: Air's)
  const airFs = (air) => `#version 300 es
precision highp float;
${LIT}
${air}
uniform highp sampler2D uDepth;
uniform ivec2 uDiv; // screen pixels a step's pixel stands for (x, y)
uniform ivec2 uFull; // the screen's size
${AIR_AT}
uniform highp mat4 uInvViewProj;
uniform highp vec4 uMarch; // steps, the most stepped (m), the sky's distance (m), g
uniform vec3 uAmbAir; // the ambient a bit of air takes in (rgb)
uniform bool uPlumesAll; // (deathmatch, slice 6c: r.leastOff) every plume summed on every ray
out vec4 outColor;
float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
// (deathmatch, slice 6c: given the point in each cascade's light space, s0
// and s1, worked out along the ray, not by a matrix each step)
// (fog light) \`off\` (m, across the light) spreads two looks either side,
// a blurred edge (the cascade's NDC is its half-width a unit)
float keySeen(highp vec3 s0, highp vec3 s1, highp vec2 off) {
  if (uShadowInfo.x < 0.5) return 1.0;
  for (int i = 0; i < 2; i++) {
    highp vec3 c = (i == 0 ? s0 : s1) * 0.5 + 0.5;
    if (c.x > 0.0 && c.y > 0.0 && c.x < 1.0 && c.y < 1.0 && c.z < 1.0) {
      highp vec2 o = off / (uShadowInfo[i + 1] * uShadowInfo.w); // m to the cascade's uv (NDC × 0.5)
      highp vec2 ca = clamp(c.xy + o, 0.0, 1.0), cb = clamp(c.xy - o, 0.0, 1.0);
      float seen = 0.5 * (texture(uShadow, vec3((ca.x + float(i)) * 0.5, ca.y, c.z - 0.0004)) + texture(uShadow, vec3((cb.x + float(i)) * 0.5, cb.y, c.z - 0.0004)));
      // (the far cascade's rim: toward lit, so its edge draws no line in the air)
      float rim = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y));
      return i == 1 ? mix(1.0, seen, smoothstep(0.0, 0.2, rim)) : seen;
    }
  }
  return 1.0;
}
void main() {
  ivec2 px = airAt(ivec2(gl_FragCoord.xy));
  highp float z = texelFetch(uDepth, px, 0).r;
  highp vec2 ndc = (vec2(px) + 0.5) / vec2(uFull) * 2.0 - 1.0;
  highp vec4 a = uInvViewProj * vec4(ndc, -1.0, 1.0), b = uInvViewProj * vec4(ndc, z * 2.0 - 1.0, 1.0);
  highp vec3 o = a.xyz / a.w, d = b.xyz / b.w - o;
  highp float dist = length(d);
  d /= max(dist, 1e-6);
  if (z >= 1.0) dist = uMarch.z;
  highp float ev = uAirEvenS;
  highp float L = min(dist, uMarch.y);
  if (ev > 1e-4) L = min(L, 4.6 / ev);
  // the sun's or the moon's light on the air along this ray
  float g = uMarch.w, ck = dot(d, uKey);
  float hg = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * ck, 1e-4), 1.5);
  bool keyOn = dot(uKeyColor, vec3(1.0)) > 0.0;
  vec3 keyL = uKeyColor * mix(1.0, hg, ${AIR_FORWARD.toFixed(2)}) * ${AIR_BRIGHT.toFixed(2)};
  // (deathmatch, slice 6c) the ray in each cascade's light space: the
  // shadows' projections are orthographic, so a point t along it is o's
  // place there plus t times d's
  highp vec3 ko0 = (uShadowVP[0] * vec4(o, 1.0)).xyz, kd0 = (uShadowVP[0] * vec4(d, 0.0)).xyz;
  highp vec3 ko1 = (uShadowVP[1] * vec4(o, 1.0)).xyz, kd1 = (uShadowVP[1] * vec4(d, 0.0)).xyz;
  // (6c) the plumes this ray passes within AIR_PLUME_NEAR of: the rest
  // are left out of its steps (a plume's σ there is under e^-10 of its heart's)
  int near = 0;
  for (int i = 0; i < ${PLUMES_MOST}; i++) {
    if (i >= uAirPlumes) break;
    highp vec4 q = uAirPlume[i];
    // its column: 0.3 m under its flame's light to PLUME_TALL over, leaning downwind
    highp float y0 = q.y - 0.3, y1 = q.y + ${PLUME_TALL.toFixed(2)};
    highp vec2 c = q.xz + uAirLean * ${(PLUME_TALL / 2).toFixed(2)};
    highp float rad = ${AIR_PLUME_NEAR.toFixed(2)} + length(uAirLean) * ${(PLUME_TALL / 2).toFixed(2)};
    // the part of the ray (t ≥ 0) among the column's heights, and its nearest to the column's axis there
    highp float ta = 0.0, tb = 1e9;
    if (abs(d.y) > 1e-6) {
      highp float a = (y0 - o.y) / d.y, b = (y1 - o.y) / d.y;
      ta = max(ta, min(a, b));
      tb = min(tb, max(a, b));
    } else if (o.y < y0 || o.y > y1) tb = -1.0;
    if (tb < ta) continue;
    highp vec2 e = o.xz - c, dxz = d.xz;
    highp float dd = dot(dxz, dxz), tn = dd > 1e-12 ? clamp(-dot(e, dxz) / dd, ta, tb) : ta;
    highp vec2 m = e + dxz * tn;
    if (dot(m, m) <= rad * rad || uPlumesAll) near |= 1 << i;
  }
  // the flames this ray passes within reach of: where it passes nearest (t0), how near (h²)
  highp float t0s[${FLAMES_MAX}], h2s[${FLAMES_MAX}], ws[${FLAMES_MAX}];
  int mask = 0;
  for (int i = 0; i < ${FLAMES_MAX}; i++) {
    if (i >= uFlames) break;
    highp vec3 c = uFlame[i].xyz - o;
    highp float t0 = dot(c, d), h2 = max(dot(c, c) - t0 * t0, 0.0), r = min(uFlame[i].w, ${AIR_FLAME_REACH.toFixed(1)});
    t0s[i] = t0; h2s[i] = h2; ws[i] = 0.0;
    if (h2 >= r * r) continue;
    highp float w = sqrt(r * r - h2);
    ws[i] = w;
    if (t0 + w > 0.0 && t0 - w < min(dist, L)) mask |= 1 << i;
  }
  int n = int(uMarch.x);
  float j = ign(vec2(px));
  vec3 S = vec3(0.0);
  highp float T = 1.0;
  const highp float K = ${FLAME_FALL.toFixed(3)};
  for (int k = 0; k < 64; k++) {
    if (k >= n) break;
    highp float ta = L * pow(float(k) / float(n), 1.5), tb = L * pow(float(k + 1) / float(n), 1.5);
    highp float tp = L * pow((float(k) + j) / float(n), 1.5);
    highp vec3 p = o + d * tp;
    highp vec2 sg = airAtSome(p, near);
    highp float dt = tb - ta;
    // (fog light) this step's blur (m) and how much of a shadow is lit
    // again, by the air's thickness here; the blur's look turned each step
    highp float blur = ${AIR_BLUR.toFixed(2)} * (1.0 - exp(-sg.x * ${AIR_BLUR_DEEP.toFixed(2)}));
    float refill = ${AIR_REFILL.toFixed(2)} * (1.0 - exp(-sg.y * ${AIR_REFILL_DEEP.toFixed(2)}));
    float spin = 6.2831853 * fract(j * 7.31 + float(k) * 0.618034);
    highp vec3 jit = blur * vec3(cos(spin), fract(j * 3.17 + float(k) * 0.381966) * 2.0 - 1.0, sin(spin));
    // (fix-ups: the glow) each flame's light in this step: summed over the part of the
    // step within its reach, taken by the air where the step passes
    // nearest the flame (not where the step's jittered sample fell: one
    // sample in a fire's plume once lit the whole reach, a dome with a
    // dithered edge)
    if (mask != 0) for (int i = 0; i < ${FLAMES_MAX}; i++) {
      if (i >= uFlames) break;
      if ((mask & (1 << i)) == 0) continue;
      highp float u0 = max(ta - t0s[i], -ws[i]), u1 = min(min(tb, dist) - t0s[i], ws[i]);
      if (!(u1 > u0)) continue;
      highp vec2 sf = airAtSome(o + d * (t0s[i] + clamp(0.0, u0, u1)), near);
      if (!(sf.y > 1e-5)) continue;
      highp float aa = sqrt(1.0 + K * h2s[i]), sk = sqrt(K);
      // ∫ 1 / (1 + K s²) − 1 / (1 + K reach²) (s the distance to the flame): to nothing at its reach
      highp float r = min(uFlame[i].w, ${AIR_FLAME_REACH.toFixed(1)});
      highp float lit = max((atan(sk * u1 / aa) - atan(sk * u0 / aa)) / (sk * aa) - (u1 - u0) / (1.0 + K * r * r), 0.0);
      // (fog light) its shadow looked up in this step (not once a ray: a
      // ray then took all of a flame's light or none, a hard-edged cone),
      // at a point jittered along the step's part within reach and across
      // by the blur, a little before a surface the ray ends on; lit again by the air
      float sh = 1.0;
      if (uFlameColor[i].w >= 0.0) {
        highp float tq = min(t0s[i] + mix(u0, u1, fract(j + float(k) * 0.754877)), max(dist - 0.1, 0.0));
        sh = mix(flameShadow(floor(uFlameColor[i].w), o + d * tq + jit - uFlame[i].xyz, uFlame[i].w), 1.0, refill);
      }
      S += T * exp(-sf.x * (t0s[i] + 0.5 * (u0 + u1) - ta)) * sf.y * uFlameColor[i].rgb * (${AIR_FLAME.toFixed(2)} * sh * lit);
    }
    if (!(sg.x > 1e-5)) continue;
    highp float ext = exp(-sg.x * dt), took = (1.0 - ext) / sg.x; // ∫ T over the step, per T at its start
    float roof = uSkyBox.z > 0.0 && skyTop(p.xz) > p.y + 0.1 ? ${AIR_ROOFED.toFixed(2)} : 1.0;
    vec3 li = uAmbAir * roof;
    if (keyOn) li += keyL * mix(keySeen(ko0 + kd0 * tp, ko1 + kd1 * tp, jit.xz), 1.0, refill);
    S += T * sg.y * li * took;
    T *= ext;
    if (T < 0.005) break;
  }
  // past the steps, to what is solid (or the sky): the air as halfway
  // along what is left (at most AIR_TAIL on: the fog lies low), lit unshadowed
  highp float far = dist > L ? uAirFall + fogAt(o + d * (L + 0.5 * min(dist - L, ${AIR_TAIL.toFixed(1)}))) : 0.0;
  if (dist > L && far > 1e-5 && T >= 0.005) {
    highp float ext = exp(-far * (dist - L));
    S += T * (uAmbAir + (keyOn ? keyL : vec3(0.0))) * (1.0 - ext);
    T *= ext;
  }
  outColor = vec4(S, T);
}`;
  // (L3) The air's light over what is solid, at the screen's size: each
  // pixel takes the four nearest of the pass's, weighted by how near
  // their depths are to its own (an edge does not bleed the air of what
  // is behind it into what is in front), and is drawn blended (ONE,
  // SRC_ALPHA: what is there × let through, plus the light added). The
  // murk (Sight) wins: where a blind eye sees nothing, no air is seen
  // either, so the two never add up.
  const AIR_JOIN_FS = `#version 300 es
precision highp float;
${MURK}
uniform highp sampler2D uDepth;
uniform highp sampler2D uScatter;
uniform ivec2 uDiv;
uniform ivec2 uFull;
uniform ivec2 uLow; // the pass's size
${AIR_AT}
uniform highp mat4 uInvViewProj;
uniform highp vec2 uProjZ; // the projection's z row (its [10] and [14]): depth to the view's distance
out vec4 outColor;
// how far ahead of the eye (along its view) what is drawn at px is (m)
highp float aheadAt(ivec2 px) {
  highp float z = texelFetch(uDepth, px, 0).r;
  return z >= 1.0 ? 1000.0 : min(uProjZ.y / (z * 2.0 - 1.0 + uProjZ.x), 1000.0);
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  highp float d0 = aheadAt(px);
  highp vec2 lf = (vec2(px) + 0.5) / vec2(uDiv) - 0.5;
  ivec2 i0 = ivec2(floor(lf));
  vec2 f = lf - vec2(i0);
  vec4 sum = vec4(0.0), best = vec4(0.0, 0.0, 0.0, 1.0);
  float wsum = 0.0, least = 1e9;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    ivec2 q = clamp(i0 + o, ivec2(0), uLow - 1);
    highp float dq = aheadAt(airAt(q));
    float err = abs(dq - d0) / max(d0, 0.1);
    float wb = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
    float w = wb * exp(-err * 30.0);
    vec4 s = texelFetch(uScatter, q, 0);
    sum += s * w;
    wsum += w;
    if (err < least) { least = err; best = s; }
  }
  if (least > 0.2) {
    // (dotted see-through) none of the four saw as far as this pixel does,
    // as in the gaps deep in a tree: the one nearest its depth of more, further out
    for (int k = 0; k < 32; k++) {
      int far = 2 << (k >> 3), side = k & 7;
      ivec2 o = ivec2(side < 2 || side == 7 ? 1 : side == 2 || side == 6 ? 0 : -1, side == 0 || side == 4 ? 0 : side < 4 ? 1 : -1);
      ivec2 q = clamp(i0 + o * far + (k & 1), ivec2(0), uLow - 1);
      highp float err = abs(aheadAt(airAt(q)) - d0) / max(d0, 0.1);
      if (err < least) { least = err; best = texelFetch(uScatter, q, 0); }
    }
  }
  vec4 s = wsum > 1e-3 ? sum / wsum : best;
  float m = 0.0;
  if (uBlind.x + uBlind.y > 0.0) {
    // (only while blind: where the pixel's point is, for the murk)
    highp float z = texelFetch(uDepth, px, 0).r;
    highp vec2 ndc = (vec2(px) + 0.5) / vec2(uFull) * 2.0 - 1.0;
    highp vec4 b = uInvViewProj * vec4(ndc, min(z, 0.99999) * 2.0 - 1.0, 1.0);
    m = max(murkAmount(b.xyz / b.w), 0.0);
  }
  outColor = vec4(s.rgb * (1.0 - m), s.a + (1.0 - s.a) * m);
}`;
  // (painted look) what was drawn off screen, onto the screen through a
  // painterly filter: a generalised Kuwahara (8 sectors, polynomial
  // weights; Kyprianidis et al.), `r` pixels: flat patches like brush
  // strokes, edges kept. Every weight depends on the tap's place alone, so
  // each radius gets its own shader with them worked out here, and a tap
  // adds only to the two or three sectors it lies in.
  // The widest brush (5: every Retina screen) reads 41 of its 81 places,
  // their weights fitted to give the picture all 81 gave: [x, y, weight] of
  // the sector up the y axis (its left half mirrors the right) and of the
  // one between the axes (mirrored across x = y). The other six are these
  // two turned by quarters. Fewer places show the dots of a dithered gun.
  const BRUSH_5 = [
    [[0, -1, 0.0118], [1, -1, 0.0002], [0, 0, 0.0434], [1, 0, 0.0162], [0, 1, 0.1036], [1, 1, 0.0572], [0, 2, 0.1440], [1, 2, 0.0899], [0, 3, 0.1643], [2, 3, 0.0260], [1, 4, 0.0768]],
    [[-1, -1, 0.0032], [-1, 0, 0.0088], [0, 0, 0.0398], [-1, 1, 0.0006], [0, 1, 0.0568], [1, 1, 0.1295], [0, 2, 0.0318], [1, 2, 0.1379], [0, 3, 0.0059], [2, 3, 0.1397], [1, 4, 0.0322]],
  ];
  const fittedTaps = () => {
    const taps = new Map();
    BRUSH_5.forEach((half, odd) => {
      for (const [x, y, w] of half) {
        const twin = odd ? [y, x] : [-x, y];
        for (const at of twin[0] === x && twin[1] === y ? [[x, y]] : [[x, y], twin]) {
          let [u, v] = at;
          for (let k = odd; k < 8; k += 2) {
            const key = `${u},${v}`;
            if (!taps.has(key)) taps.set(key, { x: u, y: v, w: Array(8).fill(0) });
            taps.get(key).w[k] += w;
            [u, v] = [0 - v, u]; // a quarter turn on
          }
        }
      }
    });
    return [...taps.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  };
  const paintFs = (r) => {
    const zeta = 2 / r, sz = Math.sin(0.58), eta = (zeta + Math.cos(0.58)) / (sz * sz);
    const sq = (z) => Math.max(0, z) ** 2;
    const taps = r === 5 ? fittedTaps() : [], sums = Array(8).fill(0);
    taps.forEach(({ w }) => w.forEach((z, k) => { sums[k] += z; }));
    if (!taps.length) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const v = [x / r, y / r], far = v[0] * v[0] + v[1] * v[1];
      if (far > 1) continue;
      const w = Array(8);
      // the even sectors along the axes, the odd ones along the diagonals
      for (const [k, a, b] of [[0, v[0], v[1]], [1, Math.SQRT1_2 * (v[0] - v[1]), Math.SQRT1_2 * (v[0] + v[1])]]) {
        const across = zeta - eta * a * a, along = zeta - eta * b * b;
        w[k] = sq(b + across); w[k + 2] = sq(along - a); w[k + 4] = sq(across - b); w[k + 6] = sq(a + along);
      }
      const g = Math.exp(-3.125 * far) / Math.max(w.reduce((p, q) => p + q, 0), 1e-5);
      w.forEach((z, k) => { sums[k] += z * g; });
      taps.push({ x, y, w: w.map((z) => z * g) });
    }
    const lines = taps.map(({ x, y, w }) => {
      const adds = w.map((z, k) => (z > 0 ? ((f) => ` m${k} += c * ${f}; s${k} += d * ${f};`)((z / sums[k]).toExponential(8)) : "")).join("");
      return `  c = textureLodOffset(uColor, uv, 0.0, ivec2(${x}, ${y})).rgb; d = c * c;${adds}`;
    });
    const ks = sums.map((_, k) => k);
    return `#version 300 es
precision highp float;
uniform sampler2D uColor; // (nearest, clamped to its edge)
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uColor, 0));
  vec3 c, d, v;
  vec4 o = vec4(0.0);
  float q;
  vec3 ${ks.map((k) => `m${k} = vec3(0.0), s${k} = vec3(0.0)`).join(", ")};
${lines.join("\n")}
${ks.map((k) => `  v = abs(s${k} - m${k} * m${k}); q = 8000.0 * (v.r + v.g + v.b); q *= q; q = 1.0 / (1.0 + q * q); o += vec4(m${k} * q, q);`).join("\n")}
  outColor = vec4(o.rgb / o.w, 1.0);
}`;
  };
  const PAINT_LEAST = 2, PAINT_MOST = 5; // pixels: the filter's radii (~3 CSS pixels, by the screen's density)
  const PAINTED = Object.freeze({ look: true, filter: true }); // (the owner: always, no switch)
  // (L3) what was drawn off screen, onto the screen
  const AIR_COPY_FS = `#version 300 es
precision mediump float;
uniform sampler2D uColor;
out vec4 outColor;
void main() {
  outColor = vec4(texelFetch(uColor, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);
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

  // (deathmatch, slice 6b) cube()'s 36 vertices as indices of its own:
  // each face's two triangles share their corners (quad's order: the 1st
  // and 4th, the 3rd and 5th are the same)
  const CUBE_INDICES = 36;
  function cubeIndices() {
    const out = new Uint16Array(CUBE_INDICES);
    for (let f = 0; f < 6; f++) [0, 1, 2, 0, 2, 5].forEach((k, j) => { out[6 * f + j] = 6 * f + k; });
    return out;
  }

  function create(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false }); // (smoothed off screen: airTargets. The canvas only takes the finished picture)
    if (!gl) {
      showError("WebGL2 is not available in this browser, so the arena cannot be drawn.");
      return { failed: true };
    }
    // On a Mac a `flat` value is read from a triangle's first corner; WebGL
    // says the last. Unless told that either will do, Safari writes a new
    // index list on the graphics card for every indexed draw of such a
    // shader. The place's chunks share one list (arena.quads) at hundreds of
    // lengths, so nearly every draw of every frame did, megabytes a frame.
    // Either will do: a face's corners (Place.mesh, Lod.coarse, the snow's
    // and the water's) all carry the same flat values. Keep it so.
    const first = gl.getExtension("WEBGL_provoking_vertex");
    if (first) first.provokingVertexWEBGL(first.FIRST_VERTEX_CONVENTION_WEBGL);
    const voxel = program(gl, VOXEL_VS, VOXEL_FS, "voxel");
    const walls = program(gl, PLACE_VS, PLACE_FS, "place");
    if (!voxel || !walls) return { failed: true };
    // the highlight and the floor line are extras: without them, none is drawn
    const glow = program(gl, VOXEL_VS, GLOW_FS, "highlight", warnOptional);
    const line = program(gl, LINE_VS, LINE_FS, "floor line", warnOptional);
    const drop = program(gl, DROP_VS, DROP_FS, "blood drop", warnOptional);
    const sky = program(gl, SKY_VS, SKY_FS, "murked sky", warnOptional);
    const ribbon = program(gl, RIBBON_VS, RIBBON_FS, "ribbon", warnOptional);
    const waterProg = program(gl, WATER_VS, WATER_FS, "water", warnOptional);
    const tintProg = program(gl, SKY_VS, TINT_FS, "under water", warnOptional);
    const fireProg = program(gl, FIRE_VS, FIRE_FS, "fire", warnOptional);
    const flameBoxProg = program(gl, FLAMEBOX_VS, FLAMEBOX_FS, "flames", warnOptional); // (fix 7)
    const puffProg = program(gl, PUFF_VS, PUFF_FS, "breath", warnOptional); // (fix 6)
    const rainProg = program(gl, RAIN_VS, RAIN_FS, "rain", warnOptional); // (weather, slice 2)
    const snowProg = program(gl, SNOW_VS, SNOW_FS, "snow", warnOptional); // (weather, slice 3)
    const flakeProg = program(gl, FLAKE_VS, FLAKE_FS, "snowflakes", warnOptional);
    const debrisProg = program(gl, DEBRIS_VS, DEBRIS_FS, "debris", warnOptional); // (weather, slice 4)
    // (weather and light, slice L1) the sky, and the shadow maps' programs
    const heaven = program(gl, SKY_VS, HEAVEN_FS, "sky", warnOptional);
    const shadowVoxel = program(gl, VOXEL_VS, SHADOW_FS, "voxel shadow", warnOptional);
    // (deathmatch, slice 6b) the still bodies batched: drawn and shadowed (none: each its own call, as before)
    const batchProg = program(gl, BATCH_VS, BATCH_FS, "still voxels", warnOptional);
    const batchShadow = batchProg && shadowVoxel ? program(gl, BATCH_VS, SHADOW_FS, "still voxels' shadow", warnOptional) : null;
    const shadowPlace = program(gl, PLACE_VS, SHADOW_FS, "place shadow", warnOptional);
    const thinPlace = shadowPlace && program(gl, PLACE_VS, THIN_FS(), "leaves' dots", warnOptional); // (none: leaves drawn solid)
    // (L3) light through the air: its pass, the join, the copy to the screen (none without Air)
    const airProg = window.Air ? program(gl, SKY_VS, airFs(window.Air.GLSL), "light in the air", warnOptional) : null;
    const airJoin = airProg ? program(gl, SKY_VS, AIR_JOIN_FS, "light in the air's join", warnOptional) : null;
    const airCopy = airJoin ? program(gl, SKY_VS, AIR_COPY_FS, "light in the air's copy", warnOptional) : null;
    // (painted look: drawn off screen as the air is) a radius's program is made when the screen first asks for it
    const paints = new Map();
    const paintOf = (radius) => {
      if (!paints.has(radius)) {
        const p = program(gl, SKY_VS, paintFs(radius), "painterly filter", warnOptional);
        paints.set(radius, p ? { prog: p, color: gl.getUniformLocation(p, "uColor") } : null);
      }
      return paints.get(radius);
    };
    // the fire's points: 6 floats a point (x, y, z, size, kind, shade)
    const fireVao = gl.createVertexArray(), fireBuf = gl.createBuffer();
    gl.bindVertexArray(fireVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fireBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    gl.bindVertexArray(null);
    // the water's surfaces: 6 floats a vertex (x, y, z, vx, vz, face);
    // (weather, slice 1) a second buffer for the grid's water, sent only
    // when it is drawn anew
    const waterVaoOf = (buf) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
      gl.bindVertexArray(null);
      return vao;
    };
    const waterBuf = gl.createBuffer(), waterVao = waterVaoOf(waterBuf);
    const gridBuf = gl.createBuffer(), gridVao = waterVaoOf(gridBuf);

    const cubeData = cube();
    const cubeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, cubeData, gl.STATIC_DRAW);
    // (deathmatch, slice 6b) the voxel bodies' cube by indices: each face's
    // four corners worked out once, not six
    const cubeIdx = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cubeIndices(), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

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
    // (weather, slice 3) the flakes: the cube alone, placed in the shader
    const flakeVao = gl.createVertexArray();
    gl.bindVertexArray(flakeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    // (weather, slice 4) the blown bits: the cube, and each bit's place and turn an instance
    const debrisVao = gl.createVertexArray(), debrisBuf = gl.createBuffer();
    gl.bindVertexArray(debrisVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, debrisBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    // (fix 7) the flames' voxels: the cube, and each flame point of the fire's buffer an instance
    const flameBoxVao = gl.createVertexArray();
    gl.bindVertexArray(flameBoxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, fireBuf);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 24, 0);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 24, 16);
    gl.vertexAttribDivisor(3, 1);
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
    // (bodies, slice 3) the faces' atlas (made empty: WebGL zeroes it) and
    // its directory (made when the paint says its size)
    const atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, ATLAS, ATLAS);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    // (bullet bites) how deep each face cell is cut, in the atlas's places
    const biteAtlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, biteAtlas);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, ATLAS, ATLAS);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const wallPaint = paintTex(PAINT_SIDE, 4 * PAINT_UP);
    // (slice 3) the water's dye: linear, so the tint is smooth
    const dyeTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, dyeTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

    // (L1) the shadow maps: the live atlas (the cascades side by side) and
    // the place's alone, kept until the light, a cascade's centre or the
    // place changes, copied into the live one each frame before the things
    // that move are drawn into it
    const depthTex = (compare, w = 2 * SHADOW_SIZE, h = SHADOW_SIZE) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
      const f = compare ? gl.LINEAR : gl.NEAREST;
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      if (compare) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      }
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex: t, fb, ok };
    };
    const live = depthTex(true), still = depthTex(false);
    const shadowOk = !!(shadowVoxel && shadowPlace && live.ok && still.ok);
    if (!shadowOk) warnOptional("The shadow maps could not be made.");
    // (L2) the flames' shadows: FLAME_SHADOWS slots (rows) of six faces
    // each, the live atlas and the place's alone (kept per slot, as the
    // sun's), as above
    const cubeLive = shadowOk ? depthTex(true, 6 * CUBE_SIZE, FLAME_SHADOWS * CUBE_SIZE) : null;
    const cubeStill = shadowOk ? depthTex(false, 6 * CUBE_SIZE, FLAME_SHADOWS * CUBE_SIZE) : null;
    const cubeOk = !!(cubeLive && cubeStill && cubeLive.ok && cubeStill.ok);
    // (fix 2) the live flames' atlas read raw (its depths, for the soft
    // shadows' search): a sampler without the compare, nearest, on unit 8
    const cubeRaw = gl.createSampler();
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.NONE]]) gl.samplerParameteri(cubeRaw, k, v);
    // (L1) the sky map (R32F, one texel per column, read nearest): 1 × 1 until set
    const skyMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, skyMap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([-100]));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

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
      faces: gl.getUniformLocation(prog, "uFaces"),
    });
    // (L1) the uniforms of a program lit by the sun, the sky and the shadows (LIT)
    const lit = (prog) => ({
      key: gl.getUniformLocation(prog, "uKey"), keyColor: gl.getUniformLocation(prog, "uKeyColor"),
      skyAmb: gl.getUniformLocation(prog, "uSkyAmb"), openHall: gl.getUniformLocation(prog, "uOpenHall"), groundAmb: gl.getUniformLocation(prog, "uGroundAmb"),
      shadowUnit: gl.getUniformLocation(prog, "uShadow"), shadowVP: gl.getUniformLocation(prog, "uShadowVP"), shadowInfo: gl.getUniformLocation(prog, "uShadowInfo"),
      skyUnit: gl.getUniformLocation(prog, "uSkyMap"), skyBox: gl.getUniformLocation(prog, "uSkyBox"),
      flame: gl.getUniformLocation(prog, "uFlame"), flameColor: gl.getUniformLocation(prog, "uFlameColor"), flames: gl.getUniformLocation(prog, "uFlames"), flameKnee: gl.getUniformLocation(prog, "uFlameKnee"), shadowLeast: gl.getUniformLocation(prog, "uShadowLeast"), cubeUnit: gl.getUniformLocation(prog, "uCube"), cubeRawUnit: gl.getUniformLocation(prog, "uCubeDepth"),
      dark: gl.getUniformLocation(prog, "uDark"), darkFull: gl.getUniformLocation(prog, "uDarkFull"),
      paint: gl.getUniformLocation(prog, "uPaint"), // (painted look)
    });
    const plainLit = (prog) => gl.getUniformLocation(prog, "uLit");
    // (L3) the even air's uniforms of a see-through thing's program (AIR_SEEN)
    const airSeen = (prog) => ({ airEven: gl.getUniformLocation(prog, "uAirEven"), airEye: gl.getUniformLocation(prog, "uAirEye") });
    return {
      gl, canvas, failed: false, voxelSize: DEFAULT_VOXEL,
      // (L1) the shadows: the programs, the two atlases, what the kept one
      // was drawn for (per cascade), the matrices of this frame
      shadow: shadowOk ? {
        voxel: { ...skinned(shadowVoxel) }, place: { prog: shadowPlace, viewProj: gl.getUniformLocation(shadowPlace, "uViewProj"), model: gl.getUniformLocation(shadowPlace, "uModel") },
        thin: thinPlace && { prog: thinPlace, viewProj: gl.getUniformLocation(thinPlace, "uViewProj"), model: gl.getUniformLocation(thinPlace, "uModel"), share: gl.getUniformLocation(thinPlace, "uThin"), eye: gl.getUniformLocation(thinPlace, "uEye") },
        live, still, keys: [null, null], dir: null, vp: new Float32Array(32), info: [0, 0, 0, SHADOW_SIZE],
      } : null,
      sky: { map: skyMap, box: [0, 0, 0, 0] },
      // (L2) the flames: this frame's (packed for the uniforms), and their
      // shadows' atlases and slots (what each was drawn for)
      flames: { pos: new Float32Array(4 * FLAMES_MAX), color: new Float32Array(4 * FLAMES_MAX), count: 0, cast: [] },
      cubeRaw,
      cube: cubeOk ? { live: cubeLive, still: cubeStill, slots: Array.from({ length: FLAME_SHADOWS }, () => ({ key: null, at: 0 })), frame: 0 } : null,
      // (L3) light through the air: the programs, and the targets (made at the screen's size when first needed)
      air: airCopy ? {
        pass: { prog: airProg, ...lit(airProg), depth: gl.getUniformLocation(airProg, "uDepth"), div: gl.getUniformLocation(airProg, "uDiv"), full: gl.getUniformLocation(airProg, "uFull"), invViewProj: gl.getUniformLocation(airProg, "uInvViewProj"), march: gl.getUniformLocation(airProg, "uMarch"), ambAir: gl.getUniformLocation(airProg, "uAmbAir"), plumesAll: gl.getUniformLocation(airProg, "uPlumesAll"),
          even: gl.getUniformLocation(airProg, "uAirEvenS"), box: gl.getUniformLocation(airProg, "uAirBox"), boxes: gl.getUniformLocation(airProg, "uAirBoxes"), plume: gl.getUniformLocation(airProg, "uAirPlume"), plumes: gl.getUniformLocation(airProg, "uAirPlumes"), lean: gl.getUniformLocation(airProg, "uAirLean"),
          fall: gl.getUniformLocation(airProg, "uAirFall"), fog: gl.getUniformLocation(airProg, "uAirFog"), fogMix: gl.getUniformLocation(airProg, "uAirFogMix"), bank: gl.getUniformLocation(airProg, "uAirBank"), banks: gl.getUniformLocation(airProg, "uAirBanks") }, // (weather, slice 5: the fog's lie)
        join: { ...murk(airJoin), depth: gl.getUniformLocation(airJoin, "uDepth"), scatter: gl.getUniformLocation(airJoin, "uScatter"), div: gl.getUniformLocation(airJoin, "uDiv"), full: gl.getUniformLocation(airJoin, "uFull"), low: gl.getUniformLocation(airJoin, "uLow"), invViewProj: gl.getUniformLocation(airJoin, "uInvViewProj"), projZ: gl.getUniformLocation(airJoin, "uProjZ") },
        copy: { prog: airCopy, color: gl.getUniformLocation(airCopy, "uColor") },
        paint: paintOf,
        vao: gl.createVertexArray(), half: !!gl.getExtension("EXT_color_buffer_float"), size: [0, 0], t: null, failed: false,
      } : null,
      heaven: heaven && { prog: heaven, invViewProj: gl.getUniformLocation(heaven, "uInvViewProj"), eye: gl.getUniformLocation(heaven, "uEye"), zenith: gl.getUniformLocation(heaven, "uZenith"), horizon: gl.getUniformLocation(heaven, "uHorizon"), sunDir: gl.getUniformLocation(heaven, "uSunDir"), sunColor: gl.getUniformLocation(heaven, "uSunColor"), moonDir: gl.getUniformLocation(heaven, "uMoonDir"), moonColor: gl.getUniformLocation(heaven, "uMoonColor"), stars: gl.getUniformLocation(heaven, "uStars"), bolt: gl.getUniformLocation(heaven, "uBolt"), boltOnly: gl.getUniformLocation(heaven, "uBoltOnly"), vao: gl.createVertexArray() },
      voxel: { ...skinned(voxel), ...lit(voxel), look: gl.getUniformLocation(voxel, "uLook"), bands: gl.getUniformLocation(voxel, "uBands"), snowCap: gl.getUniformLocation(voxel, "uSnowCap"), tintPart: gl.getUniformLocation(voxel, "uTintPart"), tint: gl.getUniformLocation(voxel, "uTint"), clear: gl.getUniformLocation(voxel, "uClear"), viewport: gl.getUniformLocation(voxel, "uViewport") },
      glow: glow && { ...skinned(glow), glow: gl.getUniformLocation(glow, "uGlow") }, // null: no highlight
      line: line && { ...murk(line), viewProj: gl.getUniformLocation(line, "uViewProj"), color: gl.getUniformLocation(line, "uColor"), vao: lineVao, buf: lineBuf }, // null: no floor line
      drop: drop && { ...murk(drop), lit: plainLit(drop), viewProj: gl.getUniformLocation(drop, "uViewProj"), size: gl.getUniformLocation(drop, "uSize"), vao: dropVao, buf: dropBuf, bytes: new Uint8Array(0) }, // null: no drops
      ribbon: ribbon && { ...murk(ribbon), ...airSeen(ribbon), viewProj: gl.getUniformLocation(ribbon, "uViewProj"), viewport: gl.getUniformLocation(ribbon, "uViewport"), pxPerM: gl.getUniformLocation(ribbon, "uPxPerM"), vao: ribbonVao, buf: ribbonBuf }, // null: no ribbons
      water: waterProg && { ...murk(waterProg), ...airSeen(waterProg), ...lit(waterProg), lit: plainLit(waterProg), zenith: gl.getUniformLocation(waterProg, "uZenith"), horizon: gl.getUniformLocation(waterProg, "uHorizon"), gridVao, gridBuf, gridDrawn: null, gridCount: 0, viewProj: gl.getUniformLocation(waterProg, "uViewProj"), time: gl.getUniformLocation(waterProg, "uTime"), eye: gl.getUniformLocation(waterProg, "uEye"), dye: gl.getUniformLocation(waterProg, "uDye"), dyeBox: gl.getUniformLocation(waterProg, "uDyeBox"), dyeTex, dyeSize: [1, 1], dyeAt: [0, 0, 1, 1], vao: waterVao, buf: waterBuf }, // null: no water drawn
      rain: rainProg && { ...murk(rainProg), ...airSeen(rainProg), ...lit(rainProg), viewProj: gl.getUniformLocation(rainProg, "uViewProj"), eye: gl.getUniformLocation(rainProg, "uEye"), rain: gl.getUniformLocation(rainProg, "uRain"), wind: gl.getUniformLocation(rainProg, "uWind"), fallOff: gl.getUniformLocation(rainProg, "uFallOff"), viewport: gl.getUniformLocation(rainProg, "uViewport"), rainLit: gl.getUniformLocation(rainProg, "uRainLit"), vao: gl.createVertexArray() }, // null: no rain drawn
      // (weather, slice 3) the lying snow (its regions: key → { vao, buf,
      // count }; the parts waiting to be sent; the quads' shared indices) and the flakes
      snow: snowProg && { ...murk(snowProg), ...lit(snowProg), viewProj: gl.getUniformLocation(snowProg, "uViewProj"), origin: gl.getUniformLocation(snowProg, "uOrigin"), fallen: gl.getUniformLocation(snowProg, "uFallen"), drift: gl.getUniformLocation(snowProg, "uDrift"), regions: new Map(), waiting: new Map(), index: gl.createBuffer(), quads: 0 },
      flake: flakeProg && { ...murk(flakeProg), ...airSeen(flakeProg), viewProj: gl.getUniformLocation(flakeProg, "uViewProj"), eye: gl.getUniformLocation(flakeProg, "uEye"), snow: gl.getUniformLocation(flakeProg, "uSnow"), wind: gl.getUniformLocation(flakeProg, "uWind"), time: gl.getUniformLocation(flakeProg, "uTime"), flakeLit: gl.getUniformLocation(flakeProg, "uFlakeLit"), skyUnit: gl.getUniformLocation(flakeProg, "uSkyMap"), skyBox: gl.getUniformLocation(flakeProg, "uSkyBox"), vao: flakeVao },
      debris: debrisProg && { ...murk(debrisProg), ...lit(debrisProg), viewProj: gl.getUniformLocation(debrisProg, "uViewProj"), vao: debrisVao, buf: debrisBuf }, // (weather, slice 4)
      flameBox: flameBoxProg && { ...murk(flameBoxProg), ...airSeen(flameBoxProg), viewProj: gl.getUniformLocation(flameBoxProg, "uViewProj"), vao: flameBoxVao }, // (fix 7)
      puff: puffProg && { ...murk(puffProg), ...lit(puffProg), viewProj: gl.getUniformLocation(puffProg, "uViewProj") }, // (fix 6: drawn with the debris's vao)
      fire: fireProg && { ...murk(fireProg), ...airSeen(fireProg), lit: plainLit(fireProg), viewProj: gl.getUniformLocation(fireProg, "uViewProj"), pxPerM: gl.getUniformLocation(fireProg, "uPxPerM"), glowsOnly: gl.getUniformLocation(fireProg, "uGlowsOnly"), vao: fireVao, buf: fireBuf }, // null: no fire drawn
      tint: tintProg && { prog: tintProg, color: gl.getUniformLocation(tintProg, "uTint"), vao: gl.createVertexArray() }, // null: no tint under water
      murkSky: sky && { ...murk(sky), invViewProj: gl.getUniformLocation(sky, "uInvViewProj"), eye: gl.getUniformLocation(sky, "uEye"), color: gl.getUniformLocation(sky, "uSky"), vao: gl.createVertexArray() }, // null: the sky is never murked
      arena: {
        ...murk(walls), ...lit(walls), version: 0, viewProj: gl.getUniformLocation(walls, "uViewProj"), chunks: [], visible: [], falling: [], moving: [], model: gl.getUniformLocation(walls, "uModel"),
        atlas, biteAtlas, biteUnit: gl.getUniformLocation(walls, "uBite"), dir: null, dirH: 0, wallPaint, atlasUnit: gl.getUniformLocation(walls, "uAtlas"), dirUnit: gl.getUniformLocation(walls, "uDir"), wallUnit: gl.getUniformLocation(walls, "uWallPaint"),
        matColor: gl.getUniformLocation(walls, "uMatColor"), matVary: gl.getUniformLocation(walls, "uMatVary"),
        matPattern: gl.getUniformLocation(walls, "uMatPattern"), matWear: gl.getUniformLocation(walls, "uMatWear"), groundCount: gl.getUniformLocation(walls, "uGroundCount"), near: gl.getUniformLocation(walls, "uNear"), nearCount: gl.getUniformLocation(walls, "uNearCount"), wear: gl.getUniformLocation(walls, "uWear"), world: gl.getUniformLocation(walls, "uWorld"), dry: gl.getUniformLocation(walls, "uDry"), dryCount: gl.getUniformLocation(walls, "uDryCount"), field: gl.getUniformLocation(walls, "uField"), wet: gl.getUniformLocation(walls, "uWet"), glow: gl.getUniformLocation(walls, "uGlow"), panesUnit: gl.getUniformLocation(walls, "uPanes"), paneOfUnit: gl.getUniformLocation(walls, "uPaneOf"), paneBlocks: gl.getUniformLocation(walls, "uPaneBlocks"), paneTime: gl.getUniformLocation(walls, "uPaneTime"), snowCap: gl.getUniformLocation(walls, "uSnowCap"),
        materials: null, fieldBox: [-12, -12, 12, 12],
      },
      cubeBuf, cubeIdx, cubeCount: cubeData.length / 6,
      bodies: new Map(),
      // (deathmatch, slice 6b) the still bodies' batches (stillFrame)
      batch: batchProg && (batchShadow || !shadowVoxel) ? {
        view: { ...skinned(batchProg), ...lit(batchProg), boneTex: gl.getUniformLocation(batchProg, "uBoneTex"), lookTex: gl.getUniformLocation(batchProg, "uLookTex"), apart: gl.getUniformLocation(batchProg, "uApart"), tintPart: gl.getUniformLocation(batchProg, "uTintPart"), tint: gl.getUniformLocation(batchProg, "uTint"), clear: gl.getUniformLocation(batchProg, "uClear"), viewport: gl.getUniformLocation(batchProg, "uViewport") },
        shadow: batchShadow && { ...skinned(batchShadow), boneTex: gl.getUniformLocation(batchShadow, "uBoneTex"), lookTex: gl.getUniformLocation(batchShadow, "uLookTex"), apart: gl.getUniformLocation(batchShadow, "uApart") },
        groups: new Map(), seen: new Map(), ids: new Set(), frame: 0, version: 0, off: false,
      } : null,
      highlights: new Map(), // body id → the highlight's instances, laid out as a body's
      looks: new Map(), // (performance pass, slice 2) body id → its look (setLook)
    };
  }

  // Instance buffer layout for n voxels: parts (n bytes), positions (3n),
  // colours (3n), smooth normals (3n), ao (n), bones (n), bones2 (n),
  // weights (n), pushes (3n; zero when the instances have none), faces (n),
  // (performance pass, slice 2) the skin's code and paint (2n, interleaved)
  // and its colour before the look (float × 3n): 32 bytes a voxel.
  function instances(r) {
    const gl = r.gl, body = { vao: gl.createVertexArray(), buf: gl.createBuffer(), count: 0 };
    gl.bindVertexArray(body.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.cubeBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    for (const loc of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.cubeIdx);
    gl.bindVertexArray(null);
    return body;
  }
  function setBody(r, id, exposed) {
    if (r.failed) return;
    let body = r.bodies.get(id);
    if (!body) r.bodies.set(id, (body = instances(r)));
    upload(r, body, exposed);
  }
  // (performance pass, slice 2) Body `id`'s look: `{ pale, cold, bands }`
  // (pale and cold 0..1, as Voxels.exposed's look; bands [{ part, y, red }],
  // at most MAX_BANDS), or null for none: mixed into its skin in the voxel
  // shader (SKIN_GLSL) from the next frame, for it drawn alone or batched;
  // nothing is rebuilt or uploaded but a uniform or a texel. Its instances
  // must not have it baked in (exposed given no pale, cold or bands).
  const NO_LOOK = { data: new Float32Array(4 * LOOK_TEXELS), on: false };
  function setLook(r, id, look) {
    if (r.failed) return;
    const pale = look && look.pale > 0 ? Math.min(1, look.pale) : 0, cold = look && look.cold > 0 ? Math.min(1, look.cold) : 0;
    const bands = look && Array.isArray(look.bands) ? look.bands.slice(0, MAX_BANDS) : [];
    if (!pale && !cold && !bands.length) { r.looks.delete(id); return; }
    const data = new Float32Array(4 * LOOK_TEXELS);
    data[1] = pale; data[2] = cold; data[3] = bands.length;
    bands.forEach((b, k) => { data[4 + 4 * k] = b.part; data[5 + 4 * k] = b.y; data[6 + 4 * k] = b.red ? 1 : 0; });
    r.looks.set(id, { data, on: true });
  }
  // Frees the instances of a body that is gone.
  function dropBody(r, id) {
    if (r.failed) return; // (performance pass, slice 1: the bots' host makes no renderer)
    r.looks.delete(id);
    const body = r.bodies.get(id);
    if (body) {
      r.gl.deleteBuffer(body.buf);
      r.gl.deleteVertexArray(body.vao);
      for (const c of body.coarse || []) if (c) { r.gl.deleteBuffer(c.buf); r.gl.deleteVertexArray(c.vao); }
      r.bodies.delete(id);
    }
    const hl = r.highlights.get(id);
    if (hl) {
      r.gl.deleteBuffer(hl.buf);
      r.gl.deleteVertexArray(hl.vao);
      r.highlights.delete(id);
    }
  }
  // (Deathmatch, slice 6b) Each instance's faces that cannot be seen, into
  // `out` (bit f: cube()'s face f, +x −x +y −y +z −z): those against another
  // drawn voxel of the same part, the same bones and weight, neither dented
  // (so the two always move as one and touch face to face). Its key packs
  // part, bones, weight and cell; an open-addressed table finds neighbours.
  const FACE_STEPS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  function faceMasks(e, out) {
    const n = e.count;
    out.fill(0);
    if (n < 2) return out;
    const p = e.positions, pu = e.pushes;
    const plain = (i) => e.parts[i] < 64 && e.bones[i] < 32 && e.bones2[i] < 32 && !(pu && (pu[3 * i] || pu[3 * i + 1] || pu[3 * i + 2]));
    // (the key: part 6 bits, bone 5, bone2 5, weight 8 — 24 bits, hi — and the cell, 24 bits, lo)
    const hiOf = (i) => (((e.parts[i] * 32 + e.bones[i]) * 32 + e.bones2[i]) * 256 + e.weights[i]) | 0;
    const loOf = (x, y, z) => ((x & 255) << 16) | ((y & 255) << 8) | (z & 255);
    let size = 1;
    while (size < 2 * n) size <<= 1;
    const mask = size - 1, his = new Int32Array(size), los = new Int32Array(size), used = new Uint8Array(size);
    const slot = (hi, lo) => {
      let h = (Math.imul(hi, 0x9e3779b1) ^ Math.imul(lo, 0x85ebca6b)) >>> 0;
      h = (h ^ (h >>> 15)) & mask;
      while (used[h] && (his[h] !== hi || los[h] !== lo)) h = (h + 1) & mask;
      return h;
    };
    for (let i = 0; i < n; i++) {
      if (!plain(i)) continue;
      const hi = hiOf(i), lo = loOf(p[3 * i], p[3 * i + 1], p[3 * i + 2]), h = slot(hi, lo);
      used[h] = 1; his[h] = hi; los[h] = lo;
    }
    for (let i = 0; i < n; i++) {
      if (!plain(i)) continue;
      const hi = hiOf(i), x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
      let m = 0;
      for (let f = 0; f < 6; f++) {
        const d = FACE_STEPS[f], nx = x + d[0], ny = y + d[1], nz = z + d[2];
        if (nx < -128 || nx > 127 || ny < -128 || ny > 127 || nz < -128 || nz > 127) continue;
        if (used[slot(hi, loOf(nx, ny, nz))]) m |= 1 << f;
      }
      out[i] = m;
    }
    return out;
  }
  function upload(r, body, exposed, plain = false) {
    const gl = r.gl, n = exposed.count;
    const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const data = new Uint8Array(32 * n);
    if (!plain) { if (exposed.masks) data.set(exposed.masks, 17 * n); else faceMasks(exposed, data.subarray(17 * n)); } // (cheap wounds: a body's memo has them)
    if (exposed.codes) for (let i = 0; i < n; i++) data[18 * n + 2 * i] = exposed.codes[i];
    if (exposed.paints) for (let i = 0; i < n; i++) data[18 * n + 2 * i + 1] = exposed.paints[i];
    if (exposed.pre) data.set(bytes(exposed.pre), 20 * n);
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
    gl.vertexAttribIPointer(11, 1, gl.UNSIGNED_BYTE, 1, 17 * n);
    gl.vertexAttribIPointer(13, 2, gl.UNSIGNED_BYTE, 2, 18 * n);
    gl.vertexAttribPointer(12, 3, gl.FLOAT, false, 12, 20 * n);
    gl.bindVertexArray(null);
    body.count = n;
    body.data = data;
    body.version = (body.version || 0) + 1; // (deathmatch, slice 6b: a batch holding it is made again)
  }

  // The place (see the header): each chunk its own buffers, uploaded once.
  function setPlace(r, meshes, materials, field, wear, lod = null) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena;
    for (const c of a.chunks.concat(a.falling, a.moving)) dropChunk(gl, c);
    a.lod = lod && window.Lod ? { ...lod, queue: new Set(), cellGroups: new Map(), drawId: 0 } : null;
    a.chunks = pieces(a, meshes).map((m) => uploadPiece(gl, a, m));
    a.falling = [];
    a.moving = [];
    a.version++; // (L1: the shadows drawn again)
    placeMaterials(a, materials, field, wear);
  }
  // (town windows) which blocks are whose panes (Panes.of's, or null: none)
  function setPanes(r, p) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena;
    if (a.panes) { gl.deleteTexture(a.panes.rows); gl.deleteTexture(a.panes.of); }
    a.panes = null;
    if (!p) return;
    const texture = (inner, format, type, data, h) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, PANE_W, h, 0, format, type, data);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    const rowsH = Math.ceil(p.rows.length / (4 * PANE_W)), rows = new Float32Array(4 * PANE_W * rowsH);
    rows.set(p.rows);
    const ofH = Math.ceil(p.of.length / PANE_W), of = new Uint16Array(PANE_W * ofH);
    of.set(p.of);
    gl.activeTexture(gl.TEXTURE0);
    a.panes = { rows: texture(gl.RGBA32F, gl.RGBA, gl.FLOAT, rows, rowsH), of: texture(gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, of, ofH), blocks: p.of.length };
  }
  // (slice 3) a one-texel directory, 0: no face painted (before the paint's own)
  function emptyDir(gl) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, new Uint32Array(1));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  function dropChunk(gl, c) {
    gl.deleteBuffer(c.buf);
    if (c.ibuf) gl.deleteBuffer(c.ibuf); // shared quad indices live with the arena
    gl.deleteVertexArray(c.vao);
    for (const l of c.lods || []) if (l && l.vao) dropChunk(gl, l);
  }
  // (far chunks) the meshes cut into cubes when the place is drawn simply far off
  // A worker batch already contains packed cubes. Live edits and the
  // synchronous fallback still arrive as whole columns.
  const pieces = (a, meshes) => (a.lod && !meshes[0]?.box ? window.Lod.split(meshes, a.lod.size) : meshes);
  function uploadPiece(gl, a, m) {
    const c = uploadChunk(gl, m, a);
    if (a.lod && m.box) {
      c.box = m.box;
      c.ground = m.data ? m.ground : window.Lod.ground(m, a.lod.groundCount);
      c.lods = LOD_CELLS.map(() => null);
      c.level = 0;
    }
    return c;
  }
  // (slices 4-5) only the chunks of these meshes' keys, replaced
  function updateChunks(r, meshes) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena;
    if (a.lod) {
      // New coarse meshes can reflect edits anywhere in the cube or its
      // margin. Give them fresh groups. Existing meshes keep their old
      // group references. Ordinary worker appends don't change the world.
      a.lod.cellGroups.clear();
      const keys = new Set(meshes.map((m) => m.key));
      for (const c of a.chunks) if (keys.has(c.key)) { dropChunk(gl, c); a.lod.queue.delete(c); }
      a.chunks = a.chunks.filter((c) => !keys.has(c.key));
      for (const m of pieces(a, meshes)) a.chunks.push(uploadPiece(gl, a, m));
      a.version++;
      return;
    }
    for (const m of meshes) {
      const i = a.chunks.findIndex((c) => c.key === m.key), c = uploadChunk(gl, m);
      if (i >= 0) { dropChunk(gl, a.chunks[i]); a.chunks[i] = c; } else a.chunks.push(c);
    }
    a.version++; // (L1: the shadows drawn again)
  }
  // The chunks `keys` replaced by what the place's worker drew of them
  // (packed, cut into cubes already; a key with none is empty now).
  function replaceChunks(r, keys, meshes) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena, gone = new Set(keys);
    if (a.lod) a.lod.cellGroups.clear();
    a.chunks = a.chunks.filter((c) => {
      if (!gone.has(c.key)) return true;
      dropChunk(gl, c);
      if (a.lod) a.lod.queue.delete(c);
      return false;
    });
    for (const m of meshes) a.chunks.push(uploadPiece(gl, a, m));
    a.version++;
  }
  // (load in the background) chunks of a new place added as they come
  // (setPlace first, with the ones already here); a key drawn already is
  // replaced
  function addChunks(r, meshes) {
    if (r.failed || !meshes.length) return;
    const gl = r.gl, a = r.arena;
    if (a.lod) {
      if (!meshes[0].box) { updateChunks(r, meshes); return; }
      // Each worker cube is delivered once. A single key can straddle
      // frames, so keep its earlier cubes. A local edit still replaces the
      // entire key via updateChunks and invalidates pending pieces in main.
      for (const m of meshes) a.chunks.push(uploadPiece(gl, a, m));
      a.version++;
      return;
    }
    const at = new Map(a.chunks.map((c, i) => [c.key, i]));
    for (const m of meshes) {
      const c = uploadChunk(gl, m, a), i = at.get(m.key);
      if (i !== undefined) { dropChunk(gl, a.chunks[i]); a.chunks[i] = c; } else { at.set(m.key, a.chunks.length); a.chunks.push(c); }
    }
    a.version++; // (L1: the shadows drawn again)
  }
  // (far chunks) the cells (mm) a cube far off is drawn in, finest first;
  // a level is used once its cell covers fewer than LOD_PX pixels (back
  // to the finer one only past LOD_BACK times that: no flicker at the
  // edge); a cube whose bounds cover under LOD_HIDE pixels is not drawn;
  // LOD_BUDGET ms a frame spent making the cubes wanted (lod.budget, if
  // set, instead: the browser checks)
  const LOD_CELLS = [2000, 8000], LOD_PX = 3, LOD_BACK = 1.25, LOD_HIDE = 1, LOD_BUDGET = 4;
  // Each visible chunk swapped for the level its distance wants (its own
  // coarse chunk, once made); `pxPerM` the pixels a metre covers 1 m off.
  function lodChunks(r, list, eye, pxPerM) {
    const a = r.arena, L = a.lod;
    if (!L) return list;
    L.queue.clear(); // (only what this frame wants)
    const drawId = ++L.drawId;
    let n = 0;
    for (const c of list) {
      if (!c.lods) { list[n++] = c; continue; }
      const dx = Math.max(c.lo[0] - eye[0], 0, eye[0] - c.hi[0]), dy = Math.max(c.lo[1] - eye[1], 0, eye[1] - c.hi[1]), dz = Math.max(c.lo[2] - eye[2], 0, eye[2] - c.hi[2]);
      const px = pxPerM / Math.max(1, Math.hypot(dx, dy, dz)); // pixels a metre there
      if (Math.max(c.hi[0] - c.lo[0], c.hi[1] - c.lo[1], c.hi[2] - c.lo[2]) * px < LOD_HIDE) continue;
      let level = 0;
      for (let i = 0; i < LOD_CELLS.length; i++) if ((LOD_CELLS[i] / 1000) * px < LOD_PX * (i < c.level ? LOD_BACK : 1)) level = i + 1;
      c.level = level;
      // the finest level made at or under the one wanted
      let use = c;
      for (let i = level; i > 0; i--) {
        const l = c.lods[i - 1];
        if (l) { use = l; break; }
        if (i === level) L.queue.add(c);
      }
      // A coarse mesh begins with this piece's ground, followed by the
      // same cells for every piece sharing the box, level and edit state.
      // Keep the first visible copy. Another piece may lead next frame.
      if (use.cellGroup) {
        if (use.cellGroup.drawId === drawId) {
          if (use.groundDraw) list[n++] = use.groundDraw;
          continue;
        }
        use.cellGroup.drawId = drawId;
      }
      if (use.count) list[n++] = use;
    }
    list.length = n;
    // (for the console and the browser checks: the place's triangles drawn last frame)
    let tris = 0;
    for (let i = 0; i < n; i++) tris += list[i].count / 3;
    L.drawn = tris;
    // a few made this frame, the most faces first (the most saved)
    const t0 = performance.now(), budget = L.budget || LOD_BUDGET;
    for (const c of [...L.queue].sort((p, q) => q.count - p.count)) {
      if (performance.now() - t0 > budget) break;
      L.queue.delete(c);
      for (let i = c.level; i > 0; i--) {
        if (c.lods[i - 1]) continue;
        const cell = LOD_CELLS[i - 1], m = L.coarse(c.box, c.ground, cell);
        const l = uploadChunk(r.gl, m);
        l.key = c.key;
        // Group on upload so selection needs no per-frame keys. Key the
        // actual mesh, since the requested level may still be building.
        const ground = c.ground ? 6 * c.ground.faces : 0;
        if (m.box === c.box && l.count > ground) {
          const key = cell + ":" + c.box.join(",");
          let group = L.cellGroups.get(key);
          if (!group) L.cellGroups.set(key, (group = { drawId: 0 }));
          l.cellGroup = group;
          if (ground) l.groundDraw = { vao: l.vao, count: ground };
        }
        c.lods[i - 1] = l;
        break; // (the finer ones, if wanted, next time)
      }
    }
    return list;
  }
  // (slice 5) the pieces drawn falling (see the header)
  // (weather, slice 3) The lying snow's regions drawn anew (Grid.snowParts:
  // [{ key, data (Uint8Array, Grid.SNOW_BYTES a vertex, 4 a quad) or null
  // to drop it }]); they wait and are sent a few a frame. `clear` drops
  // them all (a new place, a new grid).
  function setSnow(r, parts, clear = false) {
    if (r.failed || !r.snow) return;
    const sn = r.snow;
    if (clear) {
      for (const g of sn.regions.values()) { r.gl.deleteBuffer(g.buf); r.gl.deleteVertexArray(g.vao); }
      sn.regions.clear();
      sn.waiting.clear();
    }
    for (const p of parts || []) sn.waiting.set(p.key, p.data);
  }
  function sendSnow(r) {
    const gl = r.gl, sn = r.snow;
    let n = 0;
    for (const [key, data] of sn.waiting) {
      if (n++ >= SNOW_UPLOADS) break;
      sn.waiting.delete(key);
      let g = sn.regions.get(key);
      if (!data || !data.length) {
        if (g) { gl.deleteBuffer(g.buf); gl.deleteVertexArray(g.vao); sn.regions.delete(key); }
        continue;
      }
      const quads = data.length / (4 * (window.Grid ? window.Grid.SNOW_BYTES : 28));
      if (quads > sn.quads) {
        // the shared indices: 0 1 2, 0 2 3 a quad
        const q = Math.max(quads, sn.quads * 2, 4096), ix = new Uint32Array(q * 6);
        for (let k = 0; k < q; k++) ix.set([4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3], 6 * k);
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sn.index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
        sn.quads = q;
      }
      if (!g) {
        g = { vao: gl.createVertexArray(), buf: gl.createBuffer(), count: 0 };
        gl.bindVertexArray(g.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
        gl.enableVertexAttribArray(0);
        const S = window.Grid ? window.Grid.SNOW_BYTES : 28;
        gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_SHORT, S, 0);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribIPointer(1, 2, gl.SHORT, S, 4);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, S, 8);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 1, gl.FLOAT, false, S, 16);
        gl.enableVertexAttribArray(4); // (weather, slice 4: the lee share)
        gl.vertexAttribIPointer(4, 2, gl.SHORT, S, 20);
        gl.enableVertexAttribArray(5); // (fix-ups: when its stain landed)
        gl.vertexAttribPointer(5, 1, gl.FLOAT, false, S, 24);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, sn.index);
        gl.bindVertexArray(null);
        sn.regions.set(key, g);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      g.count = quads * 6;
    }
  }

  function setFalling(r, list) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena, keep = [];
    for (const f of list) {
      const was = a.falling.find((c) => c.key === f.key);
      if (f.mesh) { if (was) dropChunk(gl, was); keep.push({ ...uploadChunk(gl, { ...f.mesh, key: f.key }), lift: f.lift }); } else if (was) keep.push({ ...was, lift: f.lift });
    }
    for (const c of a.falling) if (!keep.some((k) => k.key === c.key)) dropChunk(gl, c);
    a.falling = keep;
  }
  // (hazards, slice 4) the mechanisms' parts drawn where they are now
  // (see the header): each { key, mesh (once, or again when its blocks
  // change), model (a column-major 4×4: built place → where it is drawn) }
  function setMoving(r, list) {
    if (r.failed) return;
    const gl = r.gl, a = r.arena, keep = [];
    for (const f of list) {
      const was = a.moving.find((c) => c.key === f.key);
      if (f.mesh) { if (was) dropChunk(gl, was); keep.push({ ...uploadChunk(gl, { ...f.mesh, key: f.key }), model: f.model }); } else if (was) keep.push({ ...was, model: f.model || was.model });
    }
    for (const c of a.moving) if (!keep.some((k) => k.key === c.key)) dropChunk(gl, c);
    a.moving = keep;
  }
  // (a vertex: 28 bytes, its place (3 floats), its uv (4 u16), its info
  // (4 bytes), (bodies, slice 3) its block (u32))
  // (load in the background: a chunk the place's worker packed, Place.pack,
  // comes with its `data` and bounds; one from Place.mesh is packed here)
  function uploadChunk(gl, m, arena = null) {
    const { data, lo, hi } = m.data ? m : window.Place.pack(m);
    // Only negotiated worker quads share the index buffer. Keep explicit
    // index data (older workers, edits and other meshes) exactly as supplied.
    const shared = arena && m.index === null;
    const vao = gl.createVertexArray(), buf = gl.createBuffer(), ibuf = shared ? null : gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_SHORT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, 28, 20);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_INT, 28, 24);
    if (shared) {
      // Grow the same WebGLBuffer so previously bound VAOs remain valid.
      const q = arena.quads || (arena.quads = { buffer: gl.createBuffer(), capacity: 0 });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.buffer);
      if (q.capacity < m.faces) {
        const capacity = 2 ** Math.ceil(Math.log2(Math.max(1024, m.faces)));
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, window.Place.quadIndices(capacity), gl.STATIC_DRAW);
        q.capacity = capacity;
      }
    } else {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    // (L2: its bounds, m, for the flames' shadows)
    // (dotted see-through) the materials in it (byte 21 of a vertex of 28,
    // four a face), a bit each: whether any is thin
    const by = new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength), mats = [0, 0];
    for (let i = 21; i < by.length; i += 112) mats[by[i] >> 5 & 1] |= 1 << (by[i] & 31);
    return { key: m.key, vao, buf, ibuf, mats, count: shared ? 6 * m.faces : m.index.length, big: m.big >= 0 ? 6 * m.big : undefined, lo, hi };
  }
  // (the yard, worn) which patterns take the wear: stone's (flags, cobbles,
  // ashlar, rock); statues and their hollows are carved (no worn edges or
  // streaks, the moss fainter), as any material named `-worn`
  const WEARS = ["flag", "cobble", "ashlar", "rock", "megalith", "brick", "bands"];
  function placeMaterials(a, materials, field, wear) {
    const colors = new Float32Array(3 * MATERIALS), vary = new Float32Array(MATERIALS), pattern = new Int32Array(MATERIALS), wears = new Int32Array(MATERIALS);
    materials.slice(0, MATERIALS).forEach((mat, i) => {
      for (let k = 0; k < 3; k++) colors[3 * i + k] = mat.rgb[k] / 255;
      vary[i] = mat.vary / 100;
      pattern[i] = Math.max(0, window.Place.PATTERNS.indexOf(mat.pattern));
      if (wear && wear.town && /^(leaf|bread)$/.test(mat.name)) wears[i] = 0;
      else if (wear && wear.town && /^fresco-/.test(mat.name)) wears[i] = 4;
      else if (wear && WEARS.includes(mat.pattern)) wears[i] = /-worn$|^statue$|^hollow$/.test(mat.name) ? 2 : 1;
      else if (wear && wear.world) wears[i] = mat.pattern === "ice" ? 2 : mat.pattern === "iron" ? 3 : 0; // (statues, bronze; iron)
    });
    const w = wear ? [wear.streak, wear.pit, wear.edge, wear.moss].map((v) => Math.max(0, Math.min(100, v)) / 100) : [0, 0, 0, 0];
    const dry = ((wear && wear.town && wear.dry) || []).slice(0, DRY).flatMap((b) => b.flat().map((v) => v / 1000));
    a.materials = { colors, vary, pattern, wears, wear: w, world: !!(wear && wear.world), town: !!(wear && wear.town), dry: new Float32Array(dry), groundCount: (wear && wear.groundCount) || 0 };
    // (dotted see-through) each one's share that hides, and a bit for each under 1
    a.thin = new Float32Array(MATERIALS).fill(1);
    a.thinBits = [0, 0];
    materials.slice(0, MATERIALS).forEach((mat, i) => {
      a.thin[i] = window.Place.thinOf ? window.Place.thinOf(mat.name) : 1;
      if (a.thin[i] < 1) a.thinBits[i >> 5] |= 1 << (i & 31);
    });
    a.fieldBox = [field[0], field[2], field[3], field[5]];
  }

  // Sets the colours of some of body `id`'s instances (see the header).
  function tintBody(r, id, changes) {
    const body = r.bodies.get(id);
    if (r.failed || !body || !body.data || !changes.length) return;
    const n = body.count, data = body.data;
    let lo = Infinity, hi = -1;
    for (const { i, rgb, paint } of changes) {
      if (!(i >= 0 && i < n)) continue;
      data.set(rgb, 4 * n + 3 * i);
      // (performance pass, slice 2) and its paint, for the skin's look (SKIN_GLSL)
      if (paint !== undefined) data[18 * n + 2 * i + 1] = paint;
      if (i < lo) lo = i;
      if (i > hi) hi = i;
    }
    if (hi < 0) return;
    body.tints = (body.tints || 0) + 1; // (deathmatch, slice 6b: a batch holding it takes the colours again)
    const gl = r.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, body.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 4 * n + 3 * lo, data, 4 * n + 3 * lo, 3 * (hi - lo + 1));
    gl.bufferSubData(gl.ARRAY_BUFFER, 18 * n + 2 * lo, data, 18 * n + 2 * lo, 2 * (hi - lo + 1));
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

  // The arena's paint (see the header). Returns the bytes uploaded.
  const ZERO_TILE = new Uint8Array(256);
  function paintArena(r, texels, walls) {
    if (r.failed) return 0;
    const gl = r.gl, a = r.arena;
    let bytes = 0;
    const send = (tex, data, width, height, cells, format, type) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (texels.full) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, format, type, data);
        bytes += data.byteLength;
        return;
      }
      if (!cells.length) return;
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width);
      for (const s of paintSpans(cells, width)) {
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, s.x);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, s.y);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, s.x, s.y, s.w, s.h, format, type, data);
        bytes += s.w * s.h * data.BYTES_PER_ELEMENT;
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    };
    if (walls) send(a.wallPaint, walls, PAINT_SIDE, 4 * PAINT_UP, texels.walls, gl.RED, gl.UNSIGNED_BYTE);
    // (slice 3) the directory: made again when its size changes (another place)
    if (texels.dirData && (!a.dir || a.dirH !== texels.dirH)) {
      if (a.dir) gl.deleteTexture(a.dir);
      a.dir = gl.createTexture();
      a.dirH = texels.dirH;
      gl.bindTexture(gl.TEXTURE_2D, a.dir);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, DIR_W, texels.dirH);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      texels = { ...texels, full: true };
    }
    if (a.dir && texels.dirData) send(a.dir, texels.dirData, DIR_W, texels.dirH, texels.dir || [], gl.RED_INTEGER, gl.UNSIGNED_INT);
    // the atlas: everything zeroed on a full upload, then each tile given
    gl.bindTexture(gl.TEXTURE_2D, a.atlas);
    if (texels.full && texels.dirData) {
      const zero = new Uint8Array(ATLAS * 256);
      for (let y = 0; y < ATLAS; y += 256) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, ATLAS, 256, gl.RED, gl.UNSIGNED_BYTE, zero);
      bytes += ATLAS * ATLAS;
      if (a.biteAtlas) {
        gl.bindTexture(gl.TEXTURE_2D, a.biteAtlas);
        for (let y = 0; y < ATLAS; y += 256) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, ATLAS, 256, gl.RED, gl.UNSIGNED_BYTE, zero);
        gl.bindTexture(gl.TEXTURE_2D, a.atlas);
      }
    }
    for (const t of texels.tiles || []) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, (t.slot % ATLAS_ROW) * 16, Math.floor(t.slot / ATLAS_ROW) * 16, 16, 16, gl.RED, gl.UNSIGNED_BYTE, t.cells || ZERO_TILE);
      bytes += 256;
    }
    // (bullet bites) each tile's cuts, where it has any (or had: zeroed)
    if (a.biteAtlas) {
      gl.bindTexture(gl.TEXTURE_2D, a.biteAtlas);
      for (const t of texels.tiles || []) {
        if (!t.bites && !texels.full) continue;
        gl.texSubImage2D(gl.TEXTURE_2D, 0, (t.slot % ATLAS_ROW) * 16, Math.floor(t.slot / ATLAS_ROW) * 16, 16, 16, gl.RED, gl.UNSIGNED_BYTE, t.bites || ZERO_TILE);
        bytes += 256;
      }
    }
    return bytes;
  }

  // (Ed, 2026-12-25: the laptop runs hot) A body far off drawn from bigger
  // cubes: each 2³ or 4³ of its cells that move as one is one cube of their
  // mean colour. In a town full of people the small cubes, drawn for the
  // depth, the picture, the sun's shadow and each lamp's, were over half of
  // the work that is not pixels, and past fifteen metres one is under two
  // pixels wide, less than a stroke of the painted filter.
  const COARSE_PX = 3.2; // a bigger cube is taken once it is no wider than this on the screen
  const COARSE_BACK = 1.12; // and kept until this much wider (no flicker at the border)
  const COARSE_LEAST = 600; // a body of fewer voxels (a hat, a broom) is drawn as it is
  const COARSE_BUILDS = 3; // made a frame, at most
  const COARSE_REST = 400; // ms: a body that keeps changing (one bleeding) is made again no sooner
  // `data`, `n`: a body's instances as upload lays them out; `k`: 1 or 2,
  // the cube's side 2^k cells. The same shape, as setBody takes.
  function coarseBody(data, n, k) {
    const at = new Map(), of = new Int32Array(n), first = [], pos = new Int8Array(data.buffer, data.byteOffset + n, 3 * n);
    const nrm = new Int8Array(data.buffer, data.byteOffset + 7 * n, 3 * n), pre = new Float32Array(data.buffer, data.byteOffset + 20 * n, 3 * n);
    // (a cube's key: what it moves with, and its place in the coarse grid)
    const keyOf = (i, x, y, z) => { const w = data[13 * n + i]; return ((((data[i] & 63) * 64 + (data[11 * n + i] & 63)) * 64 + (w ? data[12 * n + i] & 63 : 63)) * 256 + x + 128) * 65536 + (y + 128) * 256 + z + 128; };
    for (let i = 0; i < n; i++) {
      const key = keyOf(i, pos[3 * i] >> k, pos[3 * i + 1] >> k, pos[3 * i + 2] >> k);
      let g = at.get(key);
      if (g === undefined) { at.set(key, (g = first.length)); first.push(i); }
      of[i] = g;
    }
    const m = first.length, sum = new Float32Array(15 * m);
    for (let i = 0; i < n; i++) {
      const o = 15 * of[i];
      sum[o]++;
      for (let c = 0; c < 3; c++) {
        sum[o + 1 + c] += data[4 * n + 3 * i + c]; sum[o + 4 + c] += nrm[3 * i + c];
        sum[o + 7 + c] += pre[3 * i + c]; sum[o + 10 + c] += data[14 * n + 3 * i + c] << 24 >> 24;
      }
      sum[o + 13] += data[10 * n + i]; sum[o + 14] += data[13 * n + i];
    }
    const e = {
      count: m, parts: new Uint8Array(m), positions: new Int8Array(3 * m), colors: new Uint8Array(3 * m), normals: new Int8Array(3 * m), ao: new Uint8Array(m),
      bones: new Uint8Array(m), bones2: new Uint8Array(m), weights: new Uint8Array(m), pushes: new Int8Array(3 * m), masks: new Uint8Array(m), codes: new Uint8Array(m), paints: new Uint8Array(m), pre: new Float32Array(3 * m),
    };
    for (let g = 0; g < m; g++) {
      const i = first[g], o = 15 * g, c1 = 1 / sum[o], len = Math.hypot(sum[o + 4], sum[o + 5], sum[o + 6]) || 1;
      e.parts[g] = data[i]; e.bones[g] = data[11 * n + i]; e.bones2[g] = data[12 * n + i];
      e.weights[g] = Math.round(sum[o + 14] * c1); e.ao[g] = Math.round(sum[o + 13] * c1);
      e.codes[g] = data[18 * n + 2 * i]; e.paints[g] = data[18 * n + 2 * i + 1];
      for (let c = 0; c < 3; c++) {
        e.colors[3 * g + c] = Math.round(sum[o + 1 + c] * c1); e.normals[3 * g + c] = Math.round((127 * sum[o + 4 + c]) / len); e.pre[3 * g + c] = sum[o + 7 + c] * c1;
        // (its middle lies half a cell past a whole one: `pushes`, 16 to a cell)
        e.positions[3 * g + c] = ((pos[3 * i + c] >> k) << k) + (1 << (k - 1)) - 1;
        e.pushes[3 * g + c] = 8 + Math.round(sum[o + 10 + c] * c1);
      }
    }
    // the faces against another that moves with it and is not dented (faceMasks)
    const dented = (g) => e.pushes[3 * g] !== 8 || e.pushes[3 * g + 1] !== 8 || e.pushes[3 * g + 2] !== 8;
    for (let g = 0; g < m; g++) {
      if (dented(g)) continue;
      const i = first[g], x = pos[3 * i] >> k, y = pos[3 * i + 1] >> k, z = pos[3 * i + 2] >> k;
      for (let f = 0; f < 6; f++) {
        const d = FACE_STEPS[f], q = at.get(keyOf(i, x + d[0], y + d[1], z + d[2]));
        if (q !== undefined && e.weights[q] === e.weights[g] && !dented(q)) e.masks[g] |= 1 << f;
      }
    }
    return e;
  }
  // Each of the frame's bodies' `drawn`: the instances every pass of this
  // frame draws it from, itself or its bigger cubes (`grow` cells a side).
  function pickCoarse(r, frame, eye, pxPerM) {
    const now = performance.now();
    let builds = COARSE_BUILDS;
    for (const b of frame.bodies) {
      const body = r.bodies.get(b.id);
      if (!body) continue;
      const was = body.drawn && body.drawn.grow ? body.drawn.grow : 1;
      body.drawn = body;
      if (body.count < COARSE_LEAST || !body.data || !b.bones || b.clear > 0 || r.coarseOff) continue;
      const d = Math.hypot(b.bones[12] - eye[0], b.bones[13] - eye[1], b.bones[14] - eye[2]), px = (r.voxelSize * pxPerM) / Math.max(d, 0.1);
      const k = 4 * px <= COARSE_PX * (was === 4 ? COARSE_BACK : 1) ? 2 : 2 * px <= COARSE_PX * (was >= 2 ? COARSE_BACK : 1) ? 1 : 0;
      if (!k) continue;
      const all = body.coarse || (body.coarse = []), version = `${body.version}:${body.tints || 0}`;
      let c = all[k];
      if (!c || c.version !== version) {
        if (builds <= 0 || (c && now - c.at < COARSE_REST)) continue; // (as it is, until its turn)
        builds--;
        if (!c) { c = all[k] = instances(r); c.grow = 1 << k; }
        const e = coarseBody(body.data, body.count, k);
        upload(r, c, e);
        c.data = null; // (only what a batch or a tint would want, and neither takes this)
        c.version = version;
        c.at = now;
      }
      body.drawn = c;
    }
  }

  // The instances of `exposed` (body `id`'s, as given to setBody) at the
  // first `count` of `indices`, to be drawn as that body's highlight (count
  // 0 draws none). Only that small buffer is uploaded.
  const FIELDS = [["parts", 1], ["positions", 3], ["colors", 3], ["normals", 3], ["ao", 1], ["bones", 1], ["bones2", 1], ["weights", 1], ["pushes", 3], ["pre", 3], ["codes", 1]];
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
    upload(r, r.highlights.get(id), pick, true); // (no faces left out: the glow's grown cubes overlap)
  }

  // Keep the drawing buffer at the canvas's displayed size × pixel ratio.
  function fit(r, budget) {
    const native = window.devicePixelRatio || 1;
    const dpr = Math.min(native, window.Power ? window.Power.most() : native, budget === 1 ? 1.25 : budget ? 1 : native);
    const width = r.canvas.clientWidth, height = r.canvas.clientHeight;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (r.canvas.width !== w || r.canvas.height !== h) {
      r.canvas.width = w;
      r.canvas.height = h;
    }
    r.gl.viewport(0, 0, w, h);
    // Keep the native air divisor through budget changes. A lower DPR
    // crossing AIR_BIG can otherwise increase the ray count.
    const nativePixels = Math.round(width * native) * Math.round(height * native);
    return nativePixels <= AIR_BIG ? AIR_DIV[0] : AIR_DIV[1];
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

  const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const IDENTITY2 = new Float32Array(32).fill(0).map((_, i) => (i % 16) % 5 === 0 ? 1 : 0);
  const LIFTED = new Float32Array(IDENTITY);

  // Sky.touch supplies one rectangle per version. Replace the whole texture
  // on a new map, a missed update, or a burst with too many separate uploads.
  function setSkyMap(r, map, patches) {
    if (r.failed) return;
    const gl = r.gl;
    if (!map) { r.sky.box = [0, 0, 0, 0]; r.sky.source = null; return; }
    gl.bindTexture(gl.TEXTURE_2D, r.sky.map);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (patches && patches.length <= 32 && r.sky.source === map.top && r.sky.version + patches.length === map.version) {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, map.w);
      try {
        for (const { x, y, w, h } of patches) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RED, gl.FLOAT, map.top, y * map.w + x);
        }
      } finally {
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, map.w, map.d, 0, gl.RED, gl.FLOAT, map.top);
    }
    r.sky.source = map.top;
    r.sky.version = map.version;
    r.sky.box = [map.x0, map.z0, 1 / (map.w * map.cell), 1 / (map.d * map.cell)];
  }

  // An orthographic projection (column-major), as glOrtho.
  function ortho(l, rt, b, t, n, f) {
    const m = new Float32Array(16);
    m[0] = 2 / (rt - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
    m[12] = -(rt + l) / (rt - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n); m[15] = 1;
    return m;
  }

  // (L1) The shadow maps for this frame: for each cascade, a box along the
  // key light round a centre ahead of the eye (moved only by whole steps,
  // so the shadows do not crawl); the place drawn into the kept atlas when
  // the light, the box or the place changed, copied to the live one, then
  // the bodies (their weapons and items), the falling pieces and the
  // mechanisms' parts drawn into it. Whether there are shadows this frame
  // (none with no key light, or no shadow maps).
  // (Deathmatch, slice 6b) The still bodies batched. A body kept still
  // (frozen, `b.still`: a corpse, a part, an item lying; or the same pose
  // and instances BATCH_SETTLE frames: a rack's weapons) and drawn plainly
  // (nothing hidden, no clear centre) joins the batch of the BATCH_CELL
  // square it lies in: one buffer of all their instances and one texture of
  // their bones, made again only when one joins, leaves, moves or is
  // re-coloured. Each batch is one call in the view and one in each shadow
  // cascade (into the kept atlas, as a frozen body was). Its snow cap and
  // whether it is drawn apart this frame (a hover tint) are its texel in the
  // batch's looks, sent again when they change; a re-coloured body's
  // colours are copied in place. r.batch.ids: this frame's batched ids
  // (drawn by their batch, their glow still their own).
  const BATCH_CELL = 8; // m: a batch's square
  const BATCH_SETTLE = 60; // frames a body keeps its pose and instances before it is batched (frozen ones at once)
  const BATCH_REACH = 2.5; // m: round a batched body's origin when it gives no bounds
  const mix32 = (a, b) => Math.imul((a ^ Math.imul(b, 0x9e3779b1)) >>> 0, 0x85ebca6b) ^ (b >>> 13);
  function stillFrame(r, frame) {
    const B = r.batch;
    if (!B) return;
    B.frame++;
    B.ids.clear();
    const want = new Map(); // key → [{ b, body, sig }]
    if (!B.off) {
      for (const b of frame.bodies) {
        const body = r.bodies.get(b.id);
        if (!body || !body.count || !body.data || !b.bones || b.bones.length < 16) continue;
        if (b.clear > 0 || (b.hide && b.hide.size) || (b.shadowHide && b.shadowHide.size)) { B.seen.delete(b.id); continue; }
        const sig = mix32(poseSig(b, body) | 0, body.version | 0);
        let e = B.seen.get(b.id);
        if (!e || e.sig !== sig || e.body !== body) B.seen.set(b.id, (e = { sig, body, since: B.frame }));
        e.at = B.frame;
        if (!b.still && B.frame - e.since < BATCH_SETTLE) continue;
        const key = `${Math.floor(b.bones[12] / BATCH_CELL)},${Math.floor(b.bones[14] / BATCH_CELL)}`;
        let list = want.get(key);
        if (!list) want.set(key, (list = []));
        list.push({ b, body, sig });
        B.ids.add(b.id);
      }
      if (B.seen.size > 2 * frame.bodies.length + 64) for (const [id, e] of B.seen) if (e.at !== B.frame) B.seen.delete(id);
    }
    const gl = r.gl;
    for (const [key, g] of B.groups) {
      if (want.has(key)) continue;
      gl.deleteBuffer(g.buf); gl.deleteVertexArray(g.vao); gl.deleteTexture(g.tex); gl.deleteTexture(g.lookTex);
      B.groups.delete(key);
      B.version++;
    }
    for (const [key, list] of want) {
      let sig = list.length;
      for (const m of list) sig = (sig + mix32(m.b.id | 0, m.sig)) | 0;
      let g = B.groups.get(key);
      if (!g || g.sig !== sig) {
        g = buildBatch(r, g, list);
        g.sig = sig;
        B.groups.set(key, g);
        B.version++;
      }
      // a body re-coloured (its paint: Render.tintBody) takes its colours again, in place
      for (const m of g.members) {
        if (m.body.tints === m.tints || m.body.count !== m.count) continue;
        m.tints = m.body.tints;
        const n = g.count, c = m.count;
        g.data.set(m.body.data.subarray(4 * c, 7 * c), 8 * n + 3 * m.at);
        g.data.set(m.body.data.subarray(18 * c, 20 * c), 32 * n + 2 * m.at); // (performance pass, slice 2: and its paint)
        gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 8 * n + 3 * m.at, g.data, 8 * n + 3 * m.at, 3 * c);
        gl.bufferSubData(gl.ARRAY_BUFFER, 32 * n + 2 * m.at, g.data, 32 * n + 2 * m.at, 2 * c);
      }
      // each body's snow cap, or drawn apart (a hover tint): its look texel
      let dirty = false;
      const byId = new Map();
      for (const e of list) byId.set(e.b.id, e.b);
      g.members.forEach((m, k) => {
        const b = byId.get(m.id);
        if (!b) return;
        const w = b.tint && b.tint.amount > 0 ? -1 : b.snow > 0 ? Math.min(1, b.snow) : 0;
        // (performance pass, slice 2) and its look (setLook), when it changed
        const lk = r.looks.get(m.id) || NO_LOOK, t = 4 * LOOK_TEXELS * k;
        if (lk !== m.look) {
          m.look = lk;
          g.looks.set(lk.data, t);
          if (m.w !== null) g.looks[t] = m.w;
          dirty = true;
        }
        if (w === m.w) return;
        m.w = w;
        g.looks[t] = w;
        dirty = true;
      });
      if (dirty) {
        gl.bindTexture(gl.TEXTURE_2D, g.lookTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BONE_TEX_W, g.lookRows, gl.RGBA, gl.FLOAT, g.looks);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }
  }
  // A batch's buffer and bones made (again) from `list` (stillFrame's)
  function buildBatch(r, g, list) {
    const gl = r.gl;
    if (!g) {
      g = { vao: gl.createVertexArray(), buf: gl.createBuffer(), tex: gl.createTexture(), lookTex: gl.createTexture() };
      for (const t of [g.tex, g.lookTex]) {
        gl.bindTexture(gl.TEXTURE_2D, t);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
      gl.bindVertexArray(g.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.cubeBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      for (const loc of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribDivisor(loc, 1);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.cubeIdx);
      gl.bindVertexArray(null);
    }
    // the bodies with a far shadow first (the far cascade draws only them)
    const sorted = list.slice().sort((a, b) => (b.body.count >= FAR_SHADOW_VOXELS) - (a.body.count >= FAR_SHADOW_VOXELS));
    let n = 0, bones = 0;
    for (const e of sorted) { n += e.body.count; bones += Math.min(BONES, Math.floor(e.b.bones.length / 16)); }
    // the layout: bone and bone2 (u16 each), then parts, cells (3), colours
    // (3), smooth normals (3), ao, weights, pushes (3), faces: 20 bytes a voxel;
    // (performance pass, slice 2) then the skin's pre-look colours (float × 3)
    // and codes and paint (2): 34
    const data = new Uint8Array(34 * n), ix = new Uint16Array(data.buffer, 0, 2 * n);
    const rows = Math.max(1, Math.ceil((bones * BONE_TEXELS) / BONE_TEX_W));
    const texels = new Float32Array(4 * BONE_TEX_W * rows);
    const members = [];
    let o = 0, base = 0, far = 0, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const { b, body } of sorted) {
      const c = body.count, src = body.data, nb = Math.min(BONES, Math.floor(b.bones.length / 16));
      data.set(src.subarray(0, c), 4 * n + o);
      data.set(src.subarray(c, 4 * c), 5 * n + 3 * o);
      data.set(src.subarray(4 * c, 7 * c), 8 * n + 3 * o);
      data.set(src.subarray(7 * c, 10 * c), 11 * n + 3 * o);
      data.set(src.subarray(10 * c, 11 * c), 14 * n + o);
      data.set(src.subarray(13 * c, 14 * c), 15 * n + o);
      data.set(src.subarray(14 * c, 17 * c), 16 * n + 3 * o);
      data.set(src.subarray(17 * c, 18 * c), 19 * n + o);
      data.set(src.subarray(20 * c, 32 * c), 20 * n + 12 * o);
      data.set(src.subarray(18 * c, 20 * c), 32 * n + 2 * o);
      for (let i = 0; i < c; i++) {
        ix[o + i] = base + Math.min(src[11 * c + i], nb - 1);
        ix[n + o + i] = base + Math.min(src[12 * c + i], nb - 1);
      }
      for (let k = 0; k < nb; k++) {
        const t = 4 * (base + k) * BONE_TEXELS;
        for (let a = 0; a < 16; a++) texels[t + a] = b.bones[16 * k + a];
        for (let a = 0; a < 3; a++) texels[t + 16 + a] = b.rest && 3 * k + a < b.rest.length ? b.rest[3 * k + a] : 0;
        texels[t + 19] = members.length;
      }
      members.push({ id: b.id, base, bones: nb, w: null, look: null, body, at: o, count: c, tints: body.tints });
      // (its bounds: its own, as placed, or round its origin)
      const bd = b.bound && b.bound.centre && Number.isFinite(b.bound.radius) ? b.bound : { centre: [b.bones[12], b.bones[13], b.bones[14]], radius: BATCH_REACH };
      for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], bd.centre[a] - bd.radius); hi[a] = Math.max(hi[a], bd.centre[a] + bd.radius); }
      o += c;
      base += nb;
      if (c >= FAR_SHADOW_VOXELS) far = o;
    }
    gl.bindVertexArray(g.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.vertexAttribIPointer(7, 1, gl.UNSIGNED_SHORT, 2, 0);
    gl.vertexAttribIPointer(8, 1, gl.UNSIGNED_SHORT, 2, 2 * n);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 1, 4 * n);
    gl.vertexAttribPointer(3, 3, gl.BYTE, false, 3, 5 * n);
    gl.vertexAttribPointer(4, 3, gl.UNSIGNED_BYTE, true, 3, 8 * n);
    gl.vertexAttribPointer(5, 3, gl.BYTE, true, 3, 11 * n);
    gl.vertexAttribPointer(6, 1, gl.UNSIGNED_BYTE, true, 1, 14 * n);
    gl.vertexAttribPointer(9, 1, gl.UNSIGNED_BYTE, true, 1, 15 * n);
    gl.vertexAttribPointer(10, 3, gl.BYTE, false, 3, 16 * n);
    gl.vertexAttribIPointer(11, 1, gl.UNSIGNED_BYTE, 1, 19 * n);
    gl.vertexAttribPointer(12, 3, gl.FLOAT, false, 12, 20 * n);
    gl.vertexAttribIPointer(13, 2, gl.UNSIGNED_BYTE, 2, 32 * n);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, g.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, BONE_TEX_W, rows, 0, gl.RGBA, gl.FLOAT, texels);
    const lookRows = Math.max(1, Math.ceil((members.length * LOOK_TEXELS) / BONE_TEX_W)), looks = new Float32Array(4 * BONE_TEX_W * lookRows);
    gl.bindTexture(gl.TEXTURE_2D, g.lookTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, BONE_TEX_W, lookRows, 0, gl.RGBA, gl.FLOAT, looks);
    gl.bindTexture(gl.TEXTURE_2D, null);
    Object.assign(g, { count: n, far, rows, members, data, looks, lookRows, bound: { centre: lo.map((v, a) => (v + hi[a]) / 2), radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 } });
    return g;
  }
  // the batches drawn with program `p` (BATCH_VS's; its view and other
  // uniforms set), all instances or the far casters only, those `out` says
  // are not out of sight
  const BATCH_UNIT = 9;
  function drawBatches(r, p, far, out) {
    const gl = r.gl;
    gl.uniform1i(p.boneTex, BATCH_UNIT);
    gl.uniform1i(p.lookTex, BATCH_UNIT + 1);
    gl.uniform1f(p.size, r.voxelSize);
    gl.uniform1f(p.grow, 1);
    gl.uniform1ui(p.hide, 0);
    gl.uniform1i(p.faces, r.facesOff ? 0 : 1);
    gl.activeTexture(gl.TEXTURE0 + BATCH_UNIT);
    for (const g of r.batch.groups.values()) {
      const count = far ? g.far : g.count;
      if (!count || (out && out(g.bound))) continue;
      gl.activeTexture(gl.TEXTURE0 + BATCH_UNIT + 1);
      gl.bindTexture(gl.TEXTURE_2D, g.lookTex);
      gl.activeTexture(gl.TEXTURE0 + BATCH_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, g.tex);
      gl.bindVertexArray(g.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, CUBE_INDICES, gl.UNSIGNED_SHORT, 0, count);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + BATCH_UNIT + 1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }
  function shadowPass(r, frame, light, eye, fwd) {
    const s = r.shadow;
    if (!s || !(light.key[1] > 0.02) || !(light.color[0] + light.color[1] + light.color[2] > 0.003)) return false;
    const gl = r.gl, a = r.arena;
    const L = light.key;
    if (!s.dir || s.dir[0] * L[0] + s.dir[1] * L[1] + s.dir[2] * L[2] < Math.cos(SHADOW_TURN)) s.dir = L.slice();
    const rot = window.Mat.lookAt([0, 0, 0], [-s.dir[0], -s.dir[1], -s.dir[2]], Math.abs(s.dir[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
    const redo = [];
    CASCADES.forEach((c, i) => {
      const at = [eye[0] + fwd[0] * c.half * 0.6, Math.max(-2, Math.min(8, eye[1] + fwd[1] * c.half * 0.6)), eye[2] + fwd[2] * c.half * 0.6];
      const v = window.Mat.transformPoint(rot, at), snap = (x) => Math.round(x / c.snap) * c.snap;
      const x = snap(v[0]), y = snap(v[1]), z = snap(v[2]);
      const vp = window.Mat.multiply(ortho(x - c.half, x + c.half, y - c.half, y + c.half, -(z + SHADOW_DEPTH), -(z - SHADOW_DEPTH)), rot);
      s.vp.set(vp, 16 * i);
      s.info[i + 1] = (2 * c.half) / SHADOW_SIZE;
      const key = `${a.version}|${s.dir.join(",")}|${x},${y},${z}`;
      if (s.keys[i] !== key) { s.keys[i] = key; redo.push(i); }
    });
    // (deathmatch, slice 6) the frozen corpses (`still`) are kept with the
    // place: every cascade drawn again when one freezes, thaws or goes
    // (slice 6b: and the batches, B.version, the batched not one by one)
    const B = r.batch, batched = B ? B.ids : null;
    const stills = [];
    for (const b of frame.bodies) {
      const body = b.still && !(batched && batched.has(b.id)) ? r.bodies.get(b.id) : null;
      if (body && body.count > 0 && !b.noShadow) stills.push({ b, body });
    }
    let stillKey = B ? B.version * 7 + 1 : 0;
    for (const e of stills) stillKey = (stillKey + mix32(e.b.id | 0, poseSig(e.b, e.body) | 0)) | 0;
    stillKey = `${stills.length}:${stillKey}`;
    if (s.stillKey !== stillKey) {
      s.stillKey = stillKey;
      for (let i = 0; i < CASCADES.length; i++) if (!redo.includes(i)) redo.push(i);
    }
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3.0);
    gl.enable(gl.SCISSOR_TEST);
    const place = s.place;
    const drawChunks = (list, model) => {
      for (const c of list) {
        if (!c.count) continue;
        if (model) {
          if (c.lift !== undefined) { LIFTED[13] = c.lift; gl.uniformMatrix4fv(place.model, false, LIFTED); } else if (c.model) gl.uniformMatrix4fv(place.model, false, c.model); else continue;
        }
        gl.bindVertexArray(c.vao);
        gl.drawElements(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0);
      }
    };
    const view = (i) => {
      gl.viewport(i * SHADOW_SIZE, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.scissor(i * SHADOW_SIZE, 0, SHADOW_SIZE, SHADOW_SIZE);
    };
    // body `b` (instances `body`) into cascade `i`, with the shadow's voxel
    // program in use and that cascade's view set
    const castBody = (b, body, i) => {
      const v = s.voxel;
      if (body.count === 0 || b.noShadow || (i > 0 && body.count < FAR_SHADOW_VOXELS)) return;
      // (a body well outside this cascade's box casts nothing in it)
      const half = CASCADES[i].half + 3;
      const m = s.vp, o = 16 * i, bx = b.bones[12], by = b.bones[13], bz = b.bones[14];
      const px = m[o] * bx + m[o + 4] * by + m[o + 8] * bz + m[o + 12], py = m[o + 1] * bx + m[o + 5] * by + m[o + 9] * bz + m[o + 13];
      if (Math.abs(px) * CASCADES[i].half > half || Math.abs(py) * CASCADES[i].half > half) return;
      let mask = 0;
      const hide = b.shadowHide || b.hide;
      if (hide) for (const part of hide) if (part >= 0 && part < 16) mask |= 1 << part;
      gl.uniformMatrix4fv(v.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
      gl.uniform3fv(v.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
      gl.uniform1ui(v.hide, mask >>> 0);
      gl.uniform1i(v.faces, r.facesOff ? 0 : 1);
      const inst = body.drawn || body;
      gl.uniform1f(v.grow, inst.grow || 1);
      gl.bindVertexArray(inst.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, CUBE_INDICES, gl.UNSIGNED_SHORT, 0, inst.count);
    };
    // the place alone, into the kept atlas, for the cascades that moved
    if (redo.length) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.still.fb);
      gl.useProgram(place.prog);
      gl.uniformMatrix4fv(place.model, false, IDENTITY);
      for (const i of redo) {
        view(i);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(place.viewProj, false, s.vp, 16 * i, 16);
        // Off-camera geometry can cast into view. Test against the light's
        // actual clip volume on every map, including those without LOD.
        const planes = viewPlanes(s.vp.subarray(16 * i, 16 * i + 16));
        drawChunks(visibleChunks(a.chunks, planes, s.cast || (s.cast = [])), false);
      }
      if (stills.length) {
        const v = s.voxel;
        gl.useProgram(v.prog);
        gl.uniform1f(v.size, r.voxelSize);
        gl.uniform1f(v.grow, 1);
        for (const i of redo) {
          view(i);
          gl.uniformMatrix4fv(v.viewProj, false, s.vp, 16 * i, 16);
          for (const { b, body } of stills) castBody(b, body, i);
        }
      }
      const bs = B && B.shadow;
      if (bs && B.groups.size) {
        gl.useProgram(bs.prog);
        gl.uniform1i(bs.apart, 0);
        for (const i of redo) {
          view(i);
          gl.uniformMatrix4fv(bs.viewProj, false, s.vp, 16 * i, 16);
          drawBatches(r, bs, i > 0, null);
        }
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    // copied to the live one
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.still.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.live.fb);
    gl.blitFramebuffer(0, 0, 2 * SHADOW_SIZE, SHADOW_SIZE, 0, 0, 2 * SHADOW_SIZE, SHADOW_SIZE, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.live.fb);
    // what moves, into the live one
    const v = s.voxel;
    for (let i = 0; i < CASCADES.length; i++) {
      view(i);
      if (a.falling.length || a.moving.length) {
        gl.useProgram(place.prog);
        gl.uniformMatrix4fv(place.viewProj, false, s.vp, 16 * i, 16);
        const planes = viewPlanes(s.vp.subarray(16 * i, 16 * i + 16));
        for (const list of [a.falling, a.moving]) drawChunks(visibleChunks(list.filter((c) => c.count && (c.lift !== undefined || c.model)).map(placed), planes, s.cast || (s.cast = [])).map((x) => x.of), true);
      }
      gl.useProgram(v.prog);
      gl.uniformMatrix4fv(v.viewProj, false, s.vp, 16 * i, 16);
      gl.uniform1f(v.size, r.voxelSize);
      gl.uniform1f(v.grow, 1);
      for (const b of frame.bodies) {
        const body = b.still || (batched && batched.has(b.id)) ? null : r.bodies.get(b.id);
        if (body) castBody(b, body, i);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    return true;
  }
  // (weather and light, slice L2) The flames lighting this frame: of
  // frame.flameLights (FireLight.gather's), the FLAMES_MAX brightest at the
  // eye, packed for the uniforms; the FLAME_SHADOWS brightest of those (not
  // hot metal) given a shadow slot, one kept from the last frame when the
  // same flame stands where it stood (its key) and the place is unchanged.
  // r.flames.cast: [{ light, slot, redo }].
  const CUBE_FACES = [
    // (each face: the way it looks, F; its right, R; its up, U: R × U = −F)
    { F: [1, 0, 0], R: [0, 0, 1], U: [0, 1, 0] }, { F: [-1, 0, 0], R: [0, 0, -1], U: [0, 1, 0] },
    { F: [0, 1, 0], R: [1, 0, 0], U: [0, 0, 1] }, { F: [0, -1, 0], R: [-1, 0, 0], U: [0, 0, 1] },
    { F: [0, 0, 1], R: [-1, 0, 0], U: [0, 1, 0] }, { F: [0, 0, -1], R: [1, 0, 0], U: [0, 1, 0] },
  ];
  function chooseFlames(r, list, eye, budget) {
    const c = r.flames;
    c.count = 0;
    c.cast.length = 0;
    if (!list || !list.length) return c;
    const scored = [];
    for (const l of list) {
      const dx = l.p[0] - eye[0], dy = l.p[1] - eye[1], dz = l.p[2] - eye[2];
      const lum = l.color[0] + l.color[1] + l.color[2];
      // (ranked by its strength without its flicker, those that cast last
      // frame a little ahead: the shadows do not change hands each frame)
      const kept = r.cube && r.cube.slots.some((sl) => sl.key === `${l.key}|${r.arena.version}`) ? FLAME_KEEP : 1;
      if (lum > 0) scored.push({ l, lum, s: (kept * (l.power || lum)) / (1 + (dx * dx + dy * dy + dz * dz) * FLAME_FALL) });
    }
    scored.sort((a, b) => b.s - a.s);
    const n = Math.min(FLAMES_MAX, scored.length);
    const cube = r.cube, version = r.arena.version;
    const want = [];
    // (2026-12-18) with more flames than slots, the last few taken fade
    // as they near the first left out, so one coming in or going out as
    // the eye moves is not seen to switch on or off
    const cut = scored.length > FLAMES_MAX ? scored[FLAMES_MAX].s : 0;
    for (let i = 0; i < n; i++) {
      const { l, lum } = scored[i];
      const fade = cut > 0 ? Math.min(1, (scored[i].s - cut) / (cut * FLAME_EDGE)) : 1;
      c.pos.set([l.p[0], l.p[1], l.p[2], l.reach], 4 * i);
      c.color.set([l.color[0] * fade, l.color[1] * fade, l.color[2] * fade, -1], 4 * i);
      if (cube && !l.noShadow && want.length < (budget ? (budget === 1 ? 2 : 0) : FLAME_SHADOWS) && lum >= FLAME_LEAST_CAST) want.push({ i, l, key: `${l.key}|${version}` });
    }
    c.count = n;
    if (!want.length) return c;
    // the slots: the same flame keeps its own; the rest take those free
    cube.frame++;
    const taken = new Set();
    for (const w of want) {
      const k = cube.slots.findIndex((sl, j) => !taken.has(j) && sl.key === w.key);
      if (k >= 0) { taken.add(k); w.slot = k; w.redo = false; }
    }
    for (const w of want) {
      if (w.slot !== undefined) continue;
      let best = -1;
      for (let j = 0; j < FLAME_SHADOWS; j++) if (!taken.has(j) && (best < 0 || cube.slots[j].at < cube.slots[best].at)) best = j;
      taken.add(best);
      w.slot = best;
      w.redo = true;
      cube.slots[best].key = w.key;
    }
    for (const w of want) {
      cube.slots[w.slot].at = cube.frame;
      c.color[4 * w.i + 3] = w.slot + Math.max(0.02, Math.min(0.95, w.l.size || FLAME_SIZE)); // (fix 2: and the flame's radius, m, in its fraction)
      c.cast.push({ light: w.l, slot: w.slot, redo: w.redo });
    }
    return c;
  }
  // a flame's face's view-projection (column-major): from p along face f, to `far`
  function cubeViewProj(p, f, far, out) {
    const { F, R, U } = CUBE_FACES[f], n = CUBE_NEAR;
    const dot = (a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
    const a = -(far + n) / (far - n), b = (-2 * far * n) / (far - n);
    // P × V: V's rows R, U, −F (and their translations); P's x, y as is,
    // z = a·z + b·w, w = −z
    const rows = [[R, -dot(R)], [U, -dot(U)]];
    for (let k = 0; k < 2; k++) {
      const [v, t] = rows[k];
      out[k] = v[0]; out[4 + k] = v[1]; out[8 + k] = v[2]; out[12 + k] = t;
    }
    // view z row: −F, F·p
    const zx = -F[0], zy = -F[1], zz = -F[2], zt = dot(F);
    out[2] = a * zx; out[6] = a * zy; out[10] = a * zz; out[14] = a * zt + b;
    out[3] = -zx; out[7] = -zy; out[11] = -zz; out[15] = -zt;
    return out;
  }
  const CUBE_VP = new Float32Array(16);
  // Where a falling piece or a mechanism's part is now, however it is
  // turned: { of, lo, hi } (m; no lo: anywhere), kept on it as `at`.
  function placed(c) {
    const at = c.at || (c.at = { of: c, count: 0 });
    at.of = c; // (a list set again makes each piece anew, its `at` carried over)
    at.count = c.count;
    if (!c.lo) { at.lo = at.hi = undefined; return at; }
    if (!at.lo) { at.lo = [0, 0, 0]; at.hi = [0, 0, 0]; }
    if (c.lift !== undefined) for (let k = 0; k < 3; k++) { const y = k === 1 ? c.lift : 0; at.lo[k] = c.lo[k] + y; at.hi[k] = c.hi[k] + y; }
    else for (let k = 0; k < 3; k++) {
      const m = c.model;
      let mid = m[12 + k], half = 0;
      for (let j = 0; j < 3; j++) { mid += (m[4 * j + k] * (c.lo[j] + c.hi[j])) / 2; half += (Math.abs(m[4 * j + k]) * (c.hi[j] - c.lo[j])) / 2; }
      at.lo[k] = mid - half; at.hi[k] = mid + half;
    }
    return at;
  }
  // (L2) A body's pose in one number (its bones' places and its root's
  // turn, its voxels and hidden parts): the same while it stays put
  function poseSig(b, body) {
    const m = b.bones;
    let h = body.count * 0.37 + m[0] * 3.1 + m[2] * 5.3 + m[8] * 7.7 + m[5] * 2.3;
    for (let k = 12; k + 2 < m.length; k += 16) h += m[k] * 11.3 + m[k + 1] * 13.7 + m[k + 2] * 17.9 + (k & 63) * (m[k] - m[k + 2]) * 0.01;
    if (b.shadowHide || b.hide) for (const part of b.shadowHide || b.hide) h += (part + 1) * 101;
    return Math.round(h * 2000);
  }
  // (L2) The flames' shadows: for each slot given out this frame, the place
  // and the bodies that have stood still a while (FLAME_SETTLE frames: the
  // racks' weapons, a body lying dead) drawn into the kept atlas when the
  // slot is new or what stands still near it changed. Refresh the live row
  // when needed, then draw the bodies that move (except the one the flame
  // burns on), the falling pieces and the mechanisms' parts drawn in, each
  // face only what can be in it.
  const FLAME_SETTLE = 20; // frames a body keeps its pose before its shadow is kept
  function flameShadowPass(r, frame) {
    const s = r.shadow, cube = r.cube, cast = r.flames.cast;
    if (!s || !cube || !cast.length) return;
    const gl = r.gl, a = r.arena, place = s.place, v = s.voxel, T = CUBE_SIZE;
    // each body's pose, and how long it has kept it
    const poses = cube.poses || (cube.poses = new Map());
    const frameNo = cube.frame;
    const seen = new Map();
    for (const b of frame.bodies) {
      const body = r.bodies.get(b.id);
      if (!body || body.count === 0 || b.noShadow) continue;
      const sig = poseSig(b, body), was = poses.get(b.id);
      const since = was && was.sig === sig ? was.since : frameNo;
      poses.set(b.id, { sig, since, at: frameNo });
      // (deathmatch, slice 6b: with the batches, the batched alone are
      // settled: a fighter pausing a moment no longer has every face of the
      // place drawn again for each flame near it, twice)
      const settled = r.batch && !r.batch.off ? r.batch.ids.has(b.id) : frameNo - since >= FLAME_SETTLE;
      seen.set(b.id, { b, body, sig, settled });
    }
    if (poses.size > 2 * seen.size + 64) for (const [id, p] of poses) if (p.at !== frameNo) poses.delete(id);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3.0);
    gl.enable(gl.SCISSOR_TEST);
    const view = (f, slot) => {
      gl.viewport(f * T, slot * T, T, T);
      gl.scissor(f * T, slot * T, T, T);
    };
    // what of the place is near a flame (a chunk's bounds within its reach)
    const nearChunk = (c, p, reach) => {
      if (!c.lo) return true;
      let d2 = 0;
      for (let k = 0; k < 3; k++) { const e = Math.max(c.lo[k] - p[k], 0, p[k] - c.hi[k]); d2 += e * e; }
      return d2 <= reach * reach;
    };
    const dot = (x, o) => x[0] * o[0] + x[1] * o[1] + x[2] * o[2];
    const inFace = (f, o) => {
      const { F, R, U } = CUBE_FACES[f], along = dot(F, o) + FLAME_CAST;
      return along > 0 && Math.abs(dot(R, o)) <= along + FLAME_CAST && Math.abs(dot(U, o)) <= along + FLAME_CAST;
    };
    const drawBodies = (list) => {
      gl.useProgram(v.prog);
      gl.uniformMatrix4fv(v.viewProj, false, CUBE_VP);
      gl.uniform1f(v.size, r.voxelSize);
      gl.uniform1f(v.grow, 1);
      gl.uniform1i(v.faces, r.facesOff ? 0 : 1);
      for (const { b, body } of list) {
        let mask = 0;
        const hide = b.shadowHide || b.hide;
        if (hide) for (const part of hide) if (part >= 0 && part < 16) mask |= 1 << part;
        gl.uniformMatrix4fv(v.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
        gl.uniform3fv(v.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
        gl.uniform1ui(v.hide, mask >>> 0);
        const inst = body.drawn || body;
        gl.uniform1f(v.grow, inst.grow || 1);
        gl.bindVertexArray(inst.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, CUBE_INDICES, gl.UNSIGNED_SHORT, 0, inst.count);
      }
    };
    // per flame: the bodies near it, those standing still and those moving
    for (const c of cast) {
      const p = c.light.p, reach = c.light.reach, skip = c.light.skip;
      const skipped = (id) => skip !== null && skip !== undefined && (Array.isArray(skip) ? skip.includes(id) : skip === id);
      c.still = [];
      c.moving = [];
      for (const [id, e] of seen) {
        if (skipped(id)) continue;
        const m = e.b.bones, o = [m[12] - p[0], m[13] - p[1], m[14] - p[2]];
        const most = Math.min(reach, FLAME_CAST_REACH) + FLAME_CAST;
        if (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] > most * most) continue;
        (e.settled ? c.still : c.moving).push({ ...e, o });
      }
      const stillKey = c.still.map((e) => `${e.b.id}:${e.sig}`).sort().join(",");
      const sl = cube.slots[c.slot];
      if (sl.still !== stillKey) { sl.still = stillKey; c.redo = true; }
    }
    // the place and what stands still, into the kept atlas, for the slots redone
    const redo = cast.filter((c) => c.redo);
    if (redo.length) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, cube.still.fb);
      for (const c of redo) {
        const { p, reach } = c.light;
        const chunks = a.chunks.filter((ch) => ch.count && nearChunk(ch, p, reach));
        for (let f = 0; f < 6; f++) {
          view(f, c.slot);
          gl.clear(gl.DEPTH_BUFFER_BIT);
          cubeViewProj(p, f, reach, CUBE_VP);
          gl.useProgram(place.prog);
          gl.uniformMatrix4fv(place.model, false, IDENTITY);
          gl.uniformMatrix4fv(place.viewProj, false, CUBE_VP);
          // The spherical reach test is shared. Each face sees a different
          // subset, including chunks crossing a seam on both faces.
          const face = visibleChunks(chunks, viewPlanes(CUBE_VP), cube.cast || (cube.cast = []));
          for (const ch of face) {
            gl.bindVertexArray(ch.vao);
            gl.drawElements(gl.TRIANGLES, ch.count, gl.UNSIGNED_INT, 0);
          }
          const here = c.still.filter((e) => inFace(f, e.o));
          if (here.length) drawBodies(here);
        }
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    // A live row stays identical to the kept one until a moving caster
    // writes it. Restore that row even if the caster just left or the slot
    // spent frames inactive. A reassigned or rebuilt slot always copies.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cube.still.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cube.live.fb);
    for (const { slot, redo } of cast) {
      const row = cube.slots[slot];
      if (!redo && !row.dirty) continue;
      gl.blitFramebuffer(0, slot * T, 6 * T, (slot + 1) * T, 0, slot * T, 6 * T, (slot + 1) * T, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      row.dirty = false;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cube.live.fb);
    gl.enable(gl.SCISSOR_TEST);
    // (the falling pieces and the mechanisms' parts: by their bounds where they are drawn)
    const parts = a.falling.concat(a.moving).filter((c) => c.count && (c.lift !== undefined || c.model));
    for (const c of parts) placed(c);
    for (const c of cast) {
      const { p, reach } = c.light;
      const moving = parts.filter((ch) => nearChunk(ch.at, p, reach)).map((ch) => ch.at);
      if (!c.moving.length && !moving.length) continue;
      cube.slots[c.slot].dirty = true;
      for (let f = 0; f < 6; f++) {
        const here = c.moving.filter((e) => inFace(f, e.o));
        if (!here.length && !moving.length) continue;
        view(f, c.slot);
        cubeViewProj(p, f, reach, CUBE_VP);
        const seen = moving.length ? visibleChunks(moving, viewPlanes(CUBE_VP), cube.cast || (cube.cast = [])) : moving;
        if (seen.length) {
          gl.useProgram(place.prog);
          gl.uniformMatrix4fv(place.viewProj, false, CUBE_VP);
          for (const { of: ch } of seen) {
            if (ch.lift !== undefined) { LIFTED[13] = ch.lift; gl.uniformMatrix4fv(place.model, false, LIFTED); } else gl.uniformMatrix4fv(place.model, false, ch.model);
            gl.bindVertexArray(ch.vao);
            gl.drawElements(gl.TRIANGLES, ch.count, gl.UNSIGNED_INT, 0);
          }
        }
        if (here.length) drawBodies(here);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
  }
  // (L3) The air's targets at the screen's size w × h (made again when it
  // changes): the solid things drawn off screen (multisampled as the
  // screen is: colour and depth), their depth and colour resolved into
  // textures, and the pass's own (1 / AIR_DIV a side; half floats where
  // they can be drawn to). Null if they cannot be made (then no air).
  function airTargets(r, w, h, div) {
    const a = r.air, gl = r.gl;
    if (a.failed) return null;
    if (a.t && a.size[0] === w && a.size[1] === h && a.t.div === div) return a.t;
    if (a.t) {
      for (const x of a.t.free) (x.fb ? gl.deleteFramebuffer : x.rb ? gl.deleteRenderbuffer : gl.deleteTexture).call(gl, x.fb || x.rb || x.tex);
      a.t = null;
    }
    const free = [];
    const samples = Math.min(SAMPLES, gl.getParameter(gl.MAX_SAMPLES) || 0);
    const rb = (format) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      free.push({ rb: b });
      return b;
    };
    const tex = (format, tw, th, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, tw, th);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      free.push({ tex: t });
      return t;
    };
    const fbOf = (color, depth, colorTex, depthTex) => {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      if (color) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (colorTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
      if (depthTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
      if (!color && !colorTex) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
      free.push({ fb });
      return { fb, ok: gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE };
    };
    const lw = Math.max(1, Math.ceil(w / div)), lh = Math.max(1, Math.ceil(h / div));
    const depth = tex(gl.DEPTH_COMPONENT24, w, h, gl.NEAREST), color = tex(gl.RGBA8, w, h, gl.NEAREST);
    const scatter = tex(a.half ? gl.RGBA16F : gl.RGBA8, lw, lh, gl.NEAREST);
    const t = {
      scene: fbOf(rb(gl.RGBA8), rb(gl.DEPTH_COMPONENT24)), depthFb: fbOf(null, null, null, depth), colorFb: fbOf(null, null, color),
      passFb: fbOf(null, null, scatter), depth, color, scatter, low: [lw, lh], div, free,
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    if (!(t.scene.ok && t.depthFb.ok && t.colorFb.ok && t.passFb.ok)) {
      warnOptional("The light in the air's targets could not be made.");
      for (const x of free) (x.fb ? gl.deleteFramebuffer : x.rb ? gl.deleteRenderbuffer : gl.deleteTexture).call(gl, x.fb || x.rb || x.tex);
      a.failed = true;
      return null;
    }
    a.t = t;
    a.size = [w, h];
    return t;
  }

  // (L3) The air's pass over what is solid (drawn into t.scene): its depth
  // resolved, the in-scattering stepped at 1 / AIR_DIV, then joined over
  // the scene blended; t.scene is bound again after.
  function airPass(r, frame, t, invViewProj, ambAir, blind, setLight, resolved = false) {
    const gl = r.gl, a = r.air, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    if (!resolved) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.scene.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.depthFb.fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.passFb.fb);
    gl.viewport(0, 0, t.low[0], t.low[1]);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(a.vao);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, t.depth);
    gl.activeTexture(gl.TEXTURE0);
    // the pass: the light (as the place is lit) and the air
    const p = a.pass, u = window.Air.uniforms(frame.air);
    gl.useProgram(p.prog);
    setLight(p);
    gl.uniform1i(p.depth, 6);
    gl.uniform2i(p.div, t.div, t.div);
    gl.uniform2i(p.full, w, h);
    gl.uniformMatrix4fv(p.invViewProj, false, invViewProj);
    gl.uniform4f(p.march, AIR_STEPS, AIR_MARCH, AIR_SKY, AIR_G);
    gl.uniform3f(p.ambAir, ambAir[0], ambAir[1], ambAir[2]);
    gl.uniform1i(p.plumesAll, r.leastOff ? 1 : 0); // (deathmatch, slice 6c)
    gl.uniform1f(p.even, u.even);
    gl.uniform4fv(p.box, u.boxes);
    gl.uniform1i(p.boxes, u.boxCount);
    gl.uniform4fv(p.plume, u.plumes);
    gl.uniform1i(p.plumes, u.plumeCount);
    gl.uniform2f(p.lean, u.lean[0], u.lean[1]); // (weather, slice 4)
    gl.uniform1f(p.fall, u.fall); // (weather, slice 5: what falls, and the fog's lie)
    gl.uniform4f(p.fog, u.fog[0], u.fog[1], u.fog[2], u.fog[3]);
    gl.uniform2f(p.fogMix, u.fogMix[0], u.fogMix[1]);
    gl.uniform4fv(p.bank, u.banks);
    gl.uniform1i(p.banks, u.bankCount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the join, over the scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.scene.fb);
    gl.viewport(0, 0, w, h);
    const j = a.join;
    gl.useProgram(j.prog);
    setMurk(gl, j, blind);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t.scatter);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(j.depth, 6);
    gl.uniform1i(j.scatter, 7);
    gl.uniform2i(j.div, t.div, t.div);
    gl.uniform2i(j.full, w, h);
    gl.uniform2i(j.low, t.low[0], t.low[1]);
    gl.uniformMatrix4fv(j.invViewProj, false, invViewProj);
    gl.uniform2f(j.projZ, frame.proj[10], frame.proj[14]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  // Inward-facing clip planes and their normal lengths, shared by the
  // body sphere tests and the static arena boxes.
  function viewPlanes(viewProj) {
    const planes = [];
    for (let k = 0; k < 3; k++) for (const sg of [1, -1]) {
      const pl = [0, 1, 2, 3].map((c) => viewProj[4 * c + 3] + sg * viewProj[4 * c + k]);
      planes.push(pl, Math.hypot(pl[0], pl[1], pl[2]));
    }
    return planes;
  }

  // Only static chunks use the identity model matrix. Reject a box only
  // when its most inward corner lies outside a plane. Keep a small margin
  // for float32 rounding on the GPU, including at the far plane.
  const SLIVER_FAR = 45; // m: past this a chunk's slivers are not drawn
  const farOff = (c, p, reach) => {
    let d2 = 0;
    for (let k = 0; k < 3; k++) { const e = Math.max(c.lo[k] - p[k], 0, p[k] - c.hi[k]); d2 += e * e; }
    return d2 > reach * reach;
  };
  // (the cheaper wall shader) The flames (chooseFlames' `f`) that reach the
  // box lo..hi (m; none given: all of them), in their order, into out; how many
  function nearFlames(f, lo, hi, out) {
    let n = 0;
    for (let i = 0; i < f.count; i++) {
      const at = 4 * i, reach = f.pos[at + 3];
      if (lo && hi) {
        let d2 = 0;
        for (let k = 0; k < 3; k++) { const e = Math.max(lo[k] - f.pos[at + k], 0, f.pos[at + k] - hi[k]); d2 += e * e; }
        if (d2 >= (reach + 0.01) * (reach + 0.01)) continue;
      }
      out[n++] = i;
    }
    return n;
  }
  function visibleChunks(chunks, planes, out = []) {
    out.length = 0;
    next: for (const c of chunks) {
      if (!c.count) continue;
      const { lo, hi } = c;
      if (lo && hi) {
        for (let k = 0; k < planes.length; k += 2) {
          const p = planes[k];
          const d = p[0] * (p[0] < 0 ? lo[0] : hi[0])
                  + p[1] * (p[1] < 0 ? lo[1] : hi[1])
                  + p[2] * (p[2] < 0 ? lo[2] : hi[2]) + p[3];
          if (d < -0.0001 * Math.max(1, planes[k + 1])) continue next;
        }
      }
      out.push(c);
    }
    return out;
  }

  function draw(r, frame) {
    if (r.failed) return;
    const gl = r.gl;
    // (weather, slice 4) the wind's uniform (the rain's and the flakes')
    const setWind = (loc, w) => gl.uniform4f(loc, w ? w.v[0] : 0, w ? w.v[1] : 0, w ? w.carried[0] : 0, w ? w.carried[1] : 0);
    const blind = frame.blind || null, noise = blind && frame.noise ? frame.noise : null;
    const light = frame.light || DEFAULT_LIGHT, horizon = light.horizon;
    const paint = frame.paint || PAINTED; // (painted look) { look, filter }: always on
    const viewProj = window.Mat.multiply(frame.proj, frame.view), invViewProj = window.Mat.invert(viewProj) || IDENTITY;
    const eye = window.Mat.invert(frame.view) || IDENTITY;
    const planes = viewPlanes(viewProj);
    const outOfView = (bd) => {
      if (!bd || !bd.centre || !Number.isFinite(bd.radius)) return false;
      const c = bd.centre, reach = bd.radius + STILL_REACH;
      for (let k = 0; k < planes.length; k += 2) {
        const pl = planes[k];
        if (pl[0] * c[0] + pl[1] * c[1] + pl[2] * c[2] + pl[3] < -reach * planes[k + 1]) return true;
      }
      return false;
    };

    // (weather and light, slice L1) the shadow maps first, round the eye
    // and ahead of it
    pickCoarse(r, frame, [eye[12], eye[13], eye[14]], (frame.proj[5] * gl.drawingBufferHeight) / 2);
    stillFrame(r, frame); // (deathmatch, slice 6b: the still bodies batched)
    const shadowed = frame.budget !== 2 && shadowPass(r, frame, light, [eye[12], eye[13], eye[14]], [-eye[8], -eye[9], -eye[10]]);
    // (L2) the flames lighting this frame, and their shadows
    const flames = chooseFlames(r, frame.flameLights, [eye[12], eye[13], eye[14]], frame.budget);
    flameShadowPass(r, frame);
    const airDiv = fit(r, frame.budget);
    // (L3) the air: when there is anything in it, what is solid is drawn
    // off screen, the air's pass laid over it, then the see-through
    // things, then all of it onto the screen; with nothing in it, as before
    const airOn = !!(r.air && frame.air && window.Air && window.Air.active(frame.air));
    // (painted look) the painterly filter draws off screen too, in the air's targets
    const brush = paint.filter && r.air ? r.air.paint(Math.max(PAINT_LEAST, Math.min(PAINT_MOST, Math.floor((3 * gl.drawingBufferWidth) / Math.max(1, r.canvas.clientWidth || gl.drawingBufferWidth) + 0.4)))) : null;
    const filterOn = !!brush;
    // (the tower greybox) its far view's clouds read the scene's depth: off screen too
    const vista = frame.vista && window.Vista ? frame.vista : null;
    const offT = airOn || filterOn || vista ? airTargets(r, gl.drawingBufferWidth, gl.drawingBufferHeight, airDiv) : null;
    const airT = airOn ? offT : null;
    if (offT) gl.bindFramebuffer(gl.FRAMEBUFFER, offT.scene.fb);
    // the sky: murked by the lesser eye (all of it only when both are blind)
    const clear = blind ? window.Sight.murkColor(horizon, Math.min(blind.left, blind.right), blind.keep) : horizon;
    gl.clearColor(clear[0], clear[1], clear[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (r.heaven) {
      // (L1) the sky drawn: the gradient, the sun, the moon and the stars
      const p = r.heaven;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.invViewProj, false, invViewProj);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      gl.uniform3fv(p.zenith, light.zenith);
      gl.uniform3fv(p.horizon, horizon);
      gl.uniform3fv(p.sunDir, light.sun);
      gl.uniform3fv(p.sunColor, light.sunColor);
      gl.uniform3fv(p.moonDir, light.moon);
      gl.uniform3fv(p.moonColor, light.moonColor);
      gl.uniform2f(p.stars, light.stars, light.turn);
      gl.uniform4f(p.bolt, 0, 1, 0, 0); // (lightning: drawn after the air, boltPass)
      gl.uniform1i(p.boltOnly, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(p.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }
    // (the tower greybox) the land and the sea past the field, over the sky
    // and under the place (Vista.far: its own depth, cleared after)
    if (vista) window.Vista.far(vista, gl, { view: frame.view, proj: frame.proj, eye: [eye[12], eye[13], eye[14]], light });
    // (L1) the light's uniforms of a lit program, and its two textures (units 3 and 4)
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, r.shadow ? r.shadow.live.tex : null);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, r.sky.map);
    gl.activeTexture(gl.TEXTURE5); // (L2) the flames' shadows
    gl.bindTexture(gl.TEXTURE_2D, r.cube ? r.cube.live.tex : r.shadow ? r.shadow.live.tex : null);
    gl.activeTexture(gl.TEXTURE8); // (fix 2) the same, read raw
    gl.bindTexture(gl.TEXTURE_2D, r.cube ? r.cube.live.tex : null);
    gl.bindSampler(8, r.cubeRaw);
    gl.activeTexture(gl.TEXTURE0);
    const setLight = (p) => {
      gl.uniform3fv(p.key, light.key);
      gl.uniform3fv(p.keyColor, light.color);
      gl.uniform3fv(p.skyAmb, light.sky);
      gl.uniform1f(p.openHall, r.arena.materials && r.arena.materials.world && !r.arena.materials.town ? OPEN_HALL : 0);
      gl.uniform3fv(p.groundAmb, light.ground);
      gl.uniform1i(p.shadowUnit, 3);
      gl.uniform1i(p.skyUnit, 4);
      gl.uniformMatrix4fv(p.shadowVP, false, r.shadow ? r.shadow.vp : IDENTITY2);
      const info = r.shadow ? r.shadow.info : [0, 0, 0, 1];
      gl.uniform4f(p.shadowInfo, shadowed ? 1 : 0, info[1], info[2], info[3]);
      const b = r.sky.box;
      gl.uniform4f(p.skyBox, b[0], b[1], b[2], b[3]);
      gl.uniform1i(p.cubeUnit, 5);
      gl.uniform1i(p.cubeRawUnit, 8);
      gl.uniform4f(p.dark, eye[12], eye[13], eye[14], Math.max(0, Math.min(1, frame.dazzle || 0))); // (L4)
      gl.uniform1f(p.darkFull, window.Sight ? Sight.adapted(frame.light || null) : 0);
      gl.uniform1i(p.flames, flames.count);
      gl.uniform1f(p.flameKnee, frame.flameKnee || 0);
      gl.uniform1f(p.paint, paint.look ? 1 : 0); // (painted look)
      gl.uniform1f(p.shadowLeast, r.leastOff ? -1 : FLAME_SHADOW_LEAST); // (deathmatch, slice 6c)
      if (flames.count) {
        gl.uniform4fv(p.flame, flames.pos, 0, 4 * flames.count);
        gl.uniform4fv(p.flameColor, flames.color, 0, 4 * flames.count);
      }
    };
    // the plain things' light (drops, water, smoke): 1 at a clear midday
    const plain = [0, 1, 2].map((k) => Math.min(1.2, (light.sky[k] * 0.8 + light.color[k] * 0.6) / LIT_DAY));

    if (blind && r.murkSky) {
      // where one eye's side shows sky, it is murked as the world is
      const p = r.murkSky;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      gl.uniformMatrix4fv(p.invViewProj, false, invViewProj);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      gl.uniform3f(p.color, horizon[0], horizon[1], horizon[2]);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(p.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }

    // (deathmatch, slice 6b) DEPTH_FIRST: the place's and the bodies' depth
    // drawn first, alone (the shadows' programs: the same vertices,
    // invariant), then each lit where it is the nearest (LEQUAL): every
    // pixel's light (the sun's shadow, the flames' soft shadows, the sky
    // seen) worked out once, not once for each face drawn over it. A body
    // in the clear centre (its pixels thrown away) is drawn as before.
    const hl = r.glow && frame.highlight ? frame.highlight : null;
    const B = r.batch;
    const shown = []; // the bodies drawn one by one: { b, body, own (its voxels; not batched), lit (its highlight) }
    for (const b of frame.bodies) {
      const body = r.bodies.get(b.id);
      if (!body || body.count === 0) continue;
      if (outOfView(b.bound)) continue;
      const inBatch = !!B && B.ids.has(b.id) && !(b.tint && b.tint.amount > 0);
      const lit = hl && r.highlights.get(b.id);
      if (inBatch && !(lit && lit.count > 0)) continue;
      shown.push({ b, body: body.drawn || body, own: !inBatch, lit: lit && lit.count > 0 ? lit : null });
    }
    // Share the camera list between depth and colour. Off-camera chunks
    // can cast shadows, so light passes build their own lists.
    const visible = lodChunks(r, visibleChunks(r.arena.chunks, planes, r.arena.visible), [eye[12], eye[13], eye[14]], (frame.proj[5] * gl.drawingBufferHeight) / 2);
    // (the worn wheel, 2026-12-23) a chunk far off is drawn without its slivers (Place.mesh's `big`)
    for (const c of visible) c.draws = c.big !== undefined && farOff(c, [eye[12], eye[13], eye[14]], SLIVER_FAR) ? c.big : c.count;
    const S = r.shadow, depthFirst = !!(S && S.place.prog && S.voxel.prog) && !r.depthOff;
    if (depthFirst) {
      gl.colorMask(false, false, false, false);
      const pl = S.place;
      gl.useProgram(pl.prog);
      gl.uniformMatrix4fv(pl.viewProj, false, viewProj);
      if (r.arena.materials) {
        gl.uniformMatrix4fv(pl.model, false, IDENTITY);
        // (dotted see-through) the pieces near by with leaves or wax in
        // them are left for the program that knows the dots (the others
        // keep the plain one: a program that can leave a pixel out is slower)
        const bits = r.arena.thinBits, dotted = [];
        for (const c of visible) {
          if (S.thin && c.mats && ((c.mats[0] & bits[0]) | (c.mats[1] & bits[1])) && !farOff(c, [eye[12], eye[13], eye[14]], THIN_FAR)) { dotted.push(c); continue; }
          gl.bindVertexArray(c.vao);
          gl.drawElements(gl.TRIANGLES, c.draws, gl.UNSIGNED_INT, 0);
        }
        if (dotted.length) {
          const t = S.thin;
          gl.useProgram(t.prog);
          gl.uniformMatrix4fv(t.viewProj, false, viewProj);
          gl.uniformMatrix4fv(t.model, false, IDENTITY);
          gl.uniform1fv(t.share, r.arena.thin);
          gl.uniform3f(t.eye, eye[12], eye[13], eye[14]);
          for (const c of dotted) {
            gl.bindVertexArray(c.vao);
            gl.drawElements(gl.TRIANGLES, c.draws, gl.UNSIGNED_INT, 0);
          }
          gl.useProgram(pl.prog);
        }
        for (const c of r.arena.falling) {
          if (!c.count) continue;
          LIFTED[13] = c.lift;
          gl.uniformMatrix4fv(pl.model, false, LIFTED);
          gl.bindVertexArray(c.vao);
          gl.drawElements(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0);
        }
        for (const c of r.arena.moving) {
          if (!c.count || !c.model || !visibleChunks([placed(c)], planes, []).length) continue;
          gl.uniformMatrix4fv(pl.model, false, c.model);
          gl.bindVertexArray(c.vao);
          gl.drawElements(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0);
        }
      }
      if (B && B.groups.size && B.shadow) {
        gl.useProgram(B.shadow.prog);
        gl.uniformMatrix4fv(B.shadow.viewProj, false, viewProj);
        gl.uniform1i(B.shadow.apart, 1);
        drawBatches(r, B.shadow, false, outOfView);
      }
      const v = S.voxel;
      gl.useProgram(v.prog);
      gl.uniformMatrix4fv(v.viewProj, false, viewProj);
      gl.uniform1f(v.size, r.voxelSize);
      gl.uniform1f(v.grow, 1);
      gl.uniform1i(v.faces, r.facesOff ? 0 : 1);
      for (const { b, body, own } of shown) {
        if (!own || (frame.clear && b.clear > 0)) continue;
        let mask = 0;
        if (b.hide) for (const part of b.hide) if (part >= 0 && part < 16) mask |= 1 << part;
        gl.uniformMatrix4fv(v.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
        gl.uniform3fv(v.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
        gl.uniform1ui(v.hide, mask >>> 0);
        gl.uniform1f(v.grow, body.grow || 1);
        gl.bindVertexArray(body.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, CUBE_INDICES, gl.UNSIGNED_SHORT, 0, body.count);
      }
      gl.colorMask(true, true, true, true);
    }
    gl.useProgram(r.arena.prog);
    setMurk(gl, r.arena, blind, noise);
    setLight(r.arena);
    gl.uniformMatrix4fv(r.arena.viewProj, false, viewProj);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.arena.atlas);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, r.arena.wallPaint);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, r.arena.dir || r.arena.emptyDir || (r.arena.emptyDir = emptyDir(gl)));
    gl.activeTexture(gl.TEXTURE10); // (bullet bites)
    gl.bindTexture(gl.TEXTURE_2D, r.arena.biteAtlas);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(r.arena.biteUnit, 10);
    gl.uniform1i(r.arena.atlasUnit, 0);
    gl.uniform1i(r.arena.wallUnit, 1);
    gl.uniform1i(r.arena.dirUnit, 2);
    gl.uniform1f(r.arena.wet, frame.rain ? Math.max(0, Math.min(1, frame.rain.wet || 0)) : 0); // (weather, slice 2)
    gl.uniform1f(r.arena.glow, Math.max(0, Math.min(1, frame.glow || 0))); // (the hub at night)
    // (town windows) (units of their own even with none: two kinds of sampler may not share one)
    const panes = r.arena.panes;
    gl.uniform1i(r.arena.panesUnit, PANE_UNIT);
    gl.uniform1i(r.arena.paneOfUnit, PANE_UNIT + 1);
    gl.uniform1ui(r.arena.paneBlocks, panes ? panes.blocks : 0);
    gl.activeTexture(gl.TEXTURE0 + PANE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, panes ? panes.rows : null);
    gl.activeTexture(gl.TEXTURE0 + PANE_UNIT + 1);
    gl.bindTexture(gl.TEXTURE_2D, panes ? panes.of : null);
    gl.activeTexture(gl.TEXTURE0);
    if (panes) gl.uniform2f(r.arena.paneTime, (Date.now() / 1000) % 36000, frame.light && Number.isFinite(frame.light.hour) ? frame.light.hour : 12);
    const mats = r.arena.materials;
    if (mats) {
      gl.uniform3fv(r.arena.matColor, mats.colors);
      gl.uniform1fv(r.arena.matVary, mats.vary);
      gl.uniform1iv(r.arena.matPattern, mats.pattern);
      gl.uniform1iv(r.arena.matWear, mats.wears);
      gl.uniform4fv(r.arena.wear, mats.wear);
      gl.uniform1f(r.arena.world, mats.town ? 2 : mats.world ? 1 : 0);
      gl.uniform1i(r.arena.dryCount, mats.dry.length / 6);
      if (mats.dry.length) gl.uniform3fv(r.arena.dry, mats.dry);
      gl.uniform1ui(r.arena.groundCount, mats.groundCount);
      const fb = r.arena.fieldBox;
      gl.uniform4f(r.arena.field, fb[0], fb[1], fb[2], fb[3]);
      gl.uniformMatrix4fv(r.arena.model, false, IDENTITY);
      gl.uniform1f(r.arena.snowCap, 0);
      // (sent only as the list changes from one piece to the next)
      let nearWas = null;
      const setNear = (lo, hi) => {
        const n = nearFlames(flames, lo, hi, NEAR), key = NEAR.subarray(0, n).join();
        if (key === nearWas) return;
        nearWas = key;
        gl.uniform1i(r.arena.nearCount, n);
        if (n) gl.uniform1iv(r.arena.near, NEAR, 0, n);
      };
      // (EQUAL: only where its own depth was laid, so a leaf's gaps stay open)
      if (depthFirst) gl.depthFunc(gl.EQUAL);
      for (const c of visible) {
        setNear(c.lo, c.hi);
        gl.bindVertexArray(c.vao);
        gl.drawElements(gl.TRIANGLES, c.draws, gl.UNSIGNED_INT, 0);
      }
      setNear(null, null); // (what moves is not where its box was)
      // (slice 5) the pieces falling, each lifted above where it will lie
      for (const c of r.arena.falling) {
        if (!c.count) continue;
        LIFTED[13] = c.lift;
        gl.uniformMatrix4fv(r.arena.model, false, LIFTED);
        gl.bindVertexArray(c.vao);
        gl.drawElements(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0);
      }
      // (hazards, slice 4) the mechanisms' parts, each where it is now
      // (fix-ups: snow on things) the snow fallen since each last moved settles on its tops
      const fell = frame.snow && frame.snow.fell > 0 ? frame.snow.fell : 0, capS = window.Snow ? window.Snow.CAP_S : 45;
      for (const c of r.arena.moving) {
        if (!c.count || !c.model) continue;
        if (!c.still || c.still.some((v, k) => Math.abs(v - c.model[k]) > 1e-4) || fell < c.stillAt) { c.still = Array.from(c.model); c.stillAt = fell; }
        if (!visibleChunks([placed(c)], planes, []).length) continue; // (out of the view)
        gl.uniform1f(r.arena.snowCap, Math.min(1, (fell - c.stillAt) / capS));
        gl.uniformMatrix4fv(r.arena.model, false, c.model);
        gl.bindVertexArray(c.vao);
        gl.drawElements(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0);
      }
      gl.uniform1f(r.arena.snowCap, 0);
      gl.depthFunc(gl.LESS);
    }
    // (weather, slice 3) the lying snow, solid, lit as the place is
    const sf = frame.snow;
    if (r.snow && (r.snow.waiting.size || r.snow.regions.size)) {
      sendSnow(r);
      if (sf && r.snow.regions.size) {
        const p = r.snow;
        gl.useProgram(p.prog);
        setMurk(gl, p, blind, noise);
        setLight(p);
        gl.uniformMatrix4fv(p.viewProj, false, viewProj);
        gl.uniform2f(p.origin, sf.x0, sf.z0);
        gl.uniform2f(p.fallen, sf.fallen, sf.most);
        const wd = frame.wind; // (slice 4)
        gl.uniform2f(p.drift, wd ? wd.drift || 0 : 0, wd ? wd.oct || 0 : 0);
        // (a side faces whichever column is lower, so both faces are drawn; its normal faces the eye)
        gl.disable(gl.CULL_FACE);
        for (const g of p.regions.values()) {
          if (!g.count) continue;
          gl.bindVertexArray(g.vao);
          gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
        }
        gl.enable(gl.CULL_FACE);
      }
    }
    // (weather, slice 4) what the wind blows, lit as the place is
    const db = frame.debris;
    if (r.debris && db && db.count > 0) {
      const p = r.debris;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind, noise);
      setLight(p);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.bufferData(gl.ARRAY_BUFFER, db.data.subarray(0, db.count * 8), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(p.vao);
      gl.disable(gl.CULL_FACE);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, db.count);
      gl.enable(gl.CULL_FACE);
    }


    // instances (a body's, or the highlight's) with the program `p` (the
    // voxel's or the glow's) and body `b`'s bones, cubes `grow` voxels wide
    const drawWith = (p, b, inst, grow) => {
      // (slice 6b: the hidden faces left out but where the clear centre may show what is behind a face)
      gl.uniform1i(p.faces, grow === 1 && !(frame.clear && b.clear > 0) && !r.facesOff ? 1 : 0);
      let mask = 0;
      if (b.hide) for (const part of b.hide) if (part >= 0 && part < 16) mask |= 1 << part;
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform1f(p.size, r.voxelSize);
      gl.uniform1f(p.grow, grow * (inst.grow || 1));
      gl.uniformMatrix4fv(p.bones, false, b.bones, 0, Math.min(b.bones.length, 16 * BONES));
      gl.uniform3fv(p.rest, b.rest, 0, Math.min(b.rest.length, 3 * BONES));
      gl.uniform1ui(p.hide, mask >>> 0);
      gl.bindVertexArray(inst.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, CUBE_INDICES, gl.UNSIGNED_SHORT, 0, inst.count);
    };
    // (deathmatch, slice 6b) the still bodies' batches, one call each in
    // the view (a body drawn apart, tinted, below as before)
    if (B && B.groups.size) {
      const p = B.view;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind, noise);
      setLight(p);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform1i(p.apart, 1);
      gl.uniform1i(p.tintPart, NO_TINT);
      gl.uniform4f(p.clear, 0, 0, 0, 0);
      gl.uniform2f(p.viewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
      if (depthFirst) gl.depthFunc(gl.LEQUAL);
      drawBatches(r, p, false, outOfView);
      gl.depthFunc(gl.LESS);
    }
    // (slice 6b: the voxels' program's light set once a frame, not a body)
    let voxelSet = false, voxelLook = null;
    for (const { b, body, own, lit } of shown) {
      gl.useProgram(r.voxel.prog);
      if (!voxelSet) {
        setMurk(gl, r.voxel, blind, noise);
        setLight(r.voxel);
        voxelSet = true;
      }
      const t = b.tint;
      if (t && t.amount > 0) {
        gl.uniform1i(r.voxel.tintPart, t.part >= 0 && t.part < 16 ? t.part : -1);
        gl.uniform4f(r.voxel.tint, t.color[0], t.color[1], t.color[2], Math.min(1, t.amount));
      } else gl.uniform1i(r.voxel.tintPart, NO_TINT);
      // (the clear centre: the frame's, times this body's share, b.clear)
      const cl = frame.clear && b.clear > 0 ? frame.clear : null;
      gl.uniform4f(r.voxel.clear, cl ? cl[0] : 0, cl ? cl[1] : 0, cl ? cl[2] : 0, cl ? cl[3] * Math.min(1, b.clear) : 0);
      gl.uniform2f(r.voxel.viewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(r.voxel.snowCap, b.snow > 0 ? Math.min(1, b.snow) : 0); // (fix-ups: snow on things)
      // (performance pass, slice 2) its look (setLook)
      const lk = r.looks.get(b.id) || NO_LOOK;
      if (lk !== voxelLook) {
        voxelLook = lk;
        gl.uniform4f(r.voxel.look, lk.data[1], lk.data[2], lk.data[3], 0);
        if (lk.data[3] > 0) gl.uniform4fv(r.voxel.bands, lk.data.subarray(4));
      }
      if (own) {
        if (depthFirst && !cl) gl.depthFunc(gl.LEQUAL);
        drawWith(r.voxel, b, body, 1);
        gl.depthFunc(gl.LESS);
      }
      if (lit) {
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
    // (fix 6) breath and steam: faint mist over what is solid, lit as it is
    if (r.puff && r.debris && db && db.puffs > 0) {
      const p = r.puff;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind, noise);
      setLight(p);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.bindVertexArray(r.debris.vao); // (its instances sent with the debris above)
      gl.depthMask(false); // (the air is not to end on a wisp)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, db.count);
      gl.depthMask(true);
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
      gl.uniform3fv(d.lit, plain);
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
    // (L3) the air's light over what is solid, and its even part on the see-through things
    const ambAir = [0, 1, 2].map((k) => (light.ground[k] * 0.4 + light.sky[k] * 0.6) * AIR_BRIGHT);
    const airEven = airT ? window.Air.even(frame.air) : 0;
    const airColor = [0, 1, 2].map((k) => ambAir[k] + light.color[k] * AIR_KEY_SEEN * AIR_BRIGHT);
    const setAirSeen = (p) => {
      gl.uniform4f(p.airEven, airColor[0], airColor[1], airColor[2], airEven);
      gl.uniform3f(p.airEye, eye[12], eye[13], eye[14]);
    };
    if (vista && offT) {
      // (the tower greybox) the cloud deck and the air's haze over what is
      // drawn, up to the scene's depth (Vista.near)
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, offT.scene.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, offT.depthFb.fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, offT.scene.fb);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, offT.depth);
      gl.activeTexture(gl.TEXTURE0);
      window.Vista.near(vista, gl, { invViewProj, eye: [eye[12], eye[13], eye[14]], light, depthUnit: 9, t: performance.now() / 1000, fb: offT.scene.fb, size: [w, h] });
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
    }
    if (airT) airPass(r, frame, airT, invViewProj, ambAir, blind, setLight, !!vista); // (the vista resolved the depth just above, and nothing since wrote any)
    if (r.heaven && light.bolt && light.bolt.glow > 0) {
      // (lightning: Storm.light's bolt) added over the sky alone (the far
      // plane's depth), after the air: the rain's air would hide it
      const p = r.heaven, bolt = light.bolt;
      gl.useProgram(p.prog);
      gl.uniformMatrix4fv(p.invViewProj, false, invViewProj);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      gl.uniform4f(p.bolt, bolt.az, Math.max(0.01, bolt.top), bolt.seed, bolt.glow);
      gl.uniform1i(p.boltOnly, 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.bindVertexArray(p.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      gl.uniform1i(p.boltOnly, 0);
    }
    const wt = frame.water;
    if (r.water && wt && (wt.count > 0 || (wt.grid && wt.grid.count > 0))) {
      // (hazards, slice 2) the water's surfaces, after what is solid
      const p = r.water;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      setAirSeen(p);
      gl.uniform3fv(p.lit, plain);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform1f(p.time, wt.time || 0);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      // (bodies, slice 3) the blood in it
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, p.dyeTex);
      const dy = wt.dye;
      if (dy && dy.dirty) {
        if (p.dyeSize[0] !== dy.w || p.dyeSize[1] !== dy.d) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, dy.w, dy.d, 0, gl.RED, gl.UNSIGNED_BYTE, dy.bytes);
          p.dyeSize = [dy.w, dy.d];
        } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, dy.w, dy.d, gl.RED, gl.UNSIGNED_BYTE, dy.bytes);
      }
      if (dy) p.dyeAt = [dy.x0, dy.z0, 1 / (dy.w * dy.cell), 1 / (dy.d * dy.cell)];
      gl.uniform1i(p.dye, 0);
      gl.uniform4f(p.dyeBox, p.dyeAt[0], p.dyeAt[1], p.dyeAt[2], p.dyeAt[3]);
      // (weather, slice 1) lit as the place is: its textures again (the
      // air's pass may have bound others)
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, r.shadow ? r.shadow.live.tex : null);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, r.sky.map);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, r.cube ? r.cube.live.tex : r.shadow ? r.shadow.live.tex : null);
      gl.activeTexture(gl.TEXTURE0);
      setLight(p);
      gl.uniform3f(p.zenith, light.zenith[0], light.zenith[1], light.zenith[2]);
      gl.uniform3f(p.horizon, horizon[0], horizon[1], horizon[2]);
      gl.disable(gl.CULL_FACE); // (dots: solid, the nearest of its faces seen)
      if (wt.count > 0) {
        gl.bindVertexArray(p.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
        gl.bufferData(gl.ARRAY_BUFFER, wt.data.subarray(0, wt.count * 6), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, wt.count);
      }
      const gw = wt.grid;
      if (gw && gw.count > 0) {
        if (p.gridDrawn !== gw.data) {
          gl.bindBuffer(gl.ARRAY_BUFFER, p.gridBuf);
          gl.bufferData(gl.ARRAY_BUFFER, gw.data, gl.DYNAMIC_DRAW);
          p.gridDrawn = gw.data;
        }
        gl.bindVertexArray(p.gridVao);
        gl.drawArrays(gl.TRIANGLES, 0, gw.count);
      }
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }
    const rn = frame.rain;
    if (r.rain && rn && rn.share > 0 && !blind) {
      // (weather, slice 2) the falling rain, after the water
      const p = r.rain, n = Math.round(Math.min(1, rn.share) * RAIN_MOST);
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      setAirSeen(p);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, r.shadow ? r.shadow.live.tex : null);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, r.sky.map);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, r.cube ? r.cube.live.tex : r.shadow ? r.shadow.live.tex : null);
      gl.activeTexture(gl.TEXTURE0);
      setLight(p);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      gl.uniform4f(p.rain, rn.share, RAIN_BOX, RAIN_TALL, RAIN_FALL);
      gl.uniform1f(p.fallOff, ((rn.time || 0) * RAIN_FALL) % (2 * RAIN_TALL));
      setWind(p.wind, frame.wind); // (slice 4)
      gl.uniform2f(p.viewport, r.canvas.width, r.canvas.height);
      gl.uniform3f(p.rainLit, light.sky[0] * 0.75 + light.color[0] * 0.25, light.sky[1] * 0.75 + light.color[1] * 0.25, light.sky[2] * 0.75 + light.color[2] * 0.25);
      gl.bindVertexArray(p.vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    }
    if (r.flake && sf && sf.share > 0 && !blind) {
      // (weather, slice 3) the falling snow, solid, after the air's pass
      const p = r.flake, n = Math.round(Math.min(1, sf.share) * FLAKES_MOST);
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      setAirSeen(p);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, r.sky.map);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(p.skyUnit, 4);
      const b = r.sky.box;
      gl.uniform4f(p.skyBox, b[0], b[1], b[2], b[3]);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform3f(p.eye, eye[12], eye[13], eye[14]);
      gl.uniform4f(p.snow, sf.share, FLAKE_BOX, FLAKE_TALL, FLAKE_FALL);
      gl.uniform1f(p.time, (sf.time || 0) % 10000);
      setWind(p.wind, frame.wind); // (slice 4)
      gl.uniform3f(p.flakeLit, light.sky[0] * 0.8 + light.color[0] * 0.45, light.sky[1] * 0.8 + light.color[1] * 0.45, light.sky[2] * 0.8 + light.color[2] * 0.45);
      gl.bindVertexArray(p.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, n);
    }
    const drawRibbons = (rb, glow) => {
      if (!(r.ribbon && rb && rb.count > 0)) return;
      const p = r.ribbon;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      setAirSeen(p);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      const w = r.canvas.width, h = r.canvas.height;
      gl.uniform2f(p.viewport, w, h);
      gl.uniform1f(p.pxPerM, (frame.proj[5] * h) / 2);
      gl.bindVertexArray(p.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.bufferData(gl.ARRAY_BUFFER, rb.data.subarray(0, rb.count * RIBBON_FLOATS), gl.DYNAMIC_DRAW);
      gl.enable(gl.BLEND);
      if (glow) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // (modern guns: plasma adds light, it does not cover)
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, 0, rb.count);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    };
    drawRibbons(frame.ribbons, false);
    drawRibbons(frame.glows, true); // (`frame.glows`, optional: ribbons added as light)
    const fr = frame.fire;
    if (r.fire && fr && ((fr.flames && fr.flames.count > 0) || (fr.smoke && fr.smoke.count > 0))) {
      // (hazards, slice 3) the flames added, then the smoke blended over
      const p = r.fire;
      gl.useProgram(p.prog);
      setMurk(gl, p, blind);
      setAirSeen(p);
      gl.uniform3fv(p.lit, plain);
      gl.uniformMatrix4fv(p.viewProj, false, viewProj);
      gl.uniform1f(p.pxPerM, (frame.proj[5] * r.canvas.height) / 2);
      gl.bindVertexArray(p.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      if (fr.flames && fr.flames.count > 0) {
        gl.bufferData(gl.ARRAY_BUFFER, fr.flames.data.subarray(0, fr.flames.count * 6), gl.DYNAMIC_DRAW);
        if (r.flameBox) {
          // (fix 7) as voxels: solid cubes of their own light
          const q = r.flameBox;
          gl.disable(gl.BLEND);
          gl.depthMask(true);
          gl.useProgram(q.prog);
          setMurk(gl, q, blind);
          setAirSeen(q);
          gl.uniformMatrix4fv(q.viewProj, false, viewProj);
          gl.bindVertexArray(q.vao);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, r.cubeCount, fr.flames.count);
          gl.useProgram(p.prog);
          gl.bindVertexArray(p.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
          gl.enable(gl.BLEND);
          gl.depthMask(false);
          if (fr.glows) { // (the wheel at night: the fireflies' glows, as points over the voxel flames)
            gl.uniform1f(p.glowsOnly, 1);
            gl.blendFunc(gl.ONE, gl.ONE);
            gl.drawArrays(gl.POINTS, 0, fr.flames.count);
            gl.uniform1f(p.glowsOnly, 0);
          }
        } else {
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.drawArrays(gl.POINTS, 0, fr.flames.count);
        }
      }
      if (fr.smoke && fr.smoke.count > 0) {
        gl.bufferData(gl.ARRAY_BUFFER, fr.smoke.data.subarray(0, fr.smoke.count * 6), gl.DYNAMIC_DRAW);
        gl.disable(gl.BLEND); // (dots)
        gl.drawArrays(gl.POINTS, 0, fr.smoke.count);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    if (offT) {
      // (L3) all of it onto the screen: resolved, then copied (painted
      // look: through the painterly filter, its radius ~3 CSS pixels)
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, offT.scene.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, offT.colorFb.fb);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const q = brush || r.air.copy;
      gl.useProgram(q.prog);
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, offT.color);
      gl.uniform1i(q.color, 7);
      gl.activeTexture(gl.TEXTURE0);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(r.air.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }
    const haze = (wt && wt.under) || (fr && fr.tint);
    if (r.tint && haze) {
      // (hazards, slice 2) the eye under water: the screen tinted
      gl.useProgram(r.tint.prog);
      gl.uniform4f(r.tint.color, haze[0], haze[1], haze[2], haze[3]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(r.tint.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  // Metres per voxel; takes effect on the next draw.
  function setVoxelSize(r, metres) {
    if (Number.isFinite(metres) && metres > 0) r.voxelSize = metres;
  }

  // the shader sources (the tests read them)
  const SHADERS = { DEBRIS_VS, DEBRIS_FS, PUFF_VS, PUFF_FS, FLAMEBOX_VS, FLAMEBOX_FS, SNOW_VS, SNOW_FS, FLAKE_VS, FLAKE_FS, RAIN_VS, RAIN_FS, VOXEL_VS, VOXEL_FS, GLOW_FS, LINE_VS, LINE_FS, RIBBON_VS, RIBBON_FS, DROP_VS, DROP_FS, PLACE_VS, PLACE_FS, SKY_VS, SKY_FS, WATER_VS, WATER_FS, TINT_FS, FIRE_VS, FIRE_FS, HEAVEN_FS, SHADOW_FS };

  // (the start screen's rain and snow are these)
  const FALLING = { RAIN: { most: RAIN_MOST, box: RAIN_BOX, tall: RAIN_TALL, fall: RAIN_FALL }, FLAKES: { most: FLAKES_MOST, box: FLAKE_BOX, tall: FLAKE_TALL, fall: FLAKE_FALL } };
  return { create, setPanes, setBody, setLook, MAX_BANDS, dropBody, coarseBody, setHighlight, setVoxelSize, draw, fit, lodChunks, shadowPass, flameShadowPass, viewPlanes, visibleChunks, setSkyMap, SHADOW_SIZE, CASCADES, tintBody, paintArena, paintSpans, setPlace, updateChunks, replaceChunks, addChunks, setFalling, setMoving, setSnow, SHADERS, FALLING, RIBBON_FLOATS };
})();
