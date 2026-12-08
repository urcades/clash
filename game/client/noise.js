// Noise: what the murk lets through. While an eye does not see, sounds show
// the shapes on the blind side as fading voxel outlines (a sonar): each
// noise sends a ring out across the floor from where it was made, at
// `ring_speed`; what the ring passes is outlined at once and fades over
// `outline_ms`, dimmer the further out (half as bright at the reach), and
// nothing beyond the noise's reach is lit. Distances are horizontal, so a
// ring lights everything above the floor it crosses. Pure functions; the
// shaders' `noiseLit` is generated from the same steps `lit` evaluates, as
// Sight's murk is.
//
// A noise is `{ kind, pos: [x, y, z] (metres, world), reach (metres), t
// (seconds, the caller's clock) }`. A list holds at most MAX (the shader's
// slots), the oldest dropped first; `live` drops those whose ring has gone
// past its reach and whose outlines have faded. Knobs are Sight's (main.js
// `sight`): `ring_speed` m/s, `outline_ms` SECONDS, `outline` a share.
//
// The shader is given each noise's time less the frame's (`uniforms`): the
// origin rolls with every frame, so the floats stay small however long the
// page has run.
window.Noise = (() => {
  // reach in metres by kind; a blow's grows with its charge and a blunt head
  // (blowReach); `breath`, a gasping body's (stage 3C, call 12)
  // (the sound pass, slice 1) A new world sound is a new kind here: one
  // row, its reach by how far it carries (a bowstring's creak near, a gate
  // or the bell far). main.js's noiseAt reads it (reachOf) for the clone's
  // ears (Senses.hear, which takes any kind) and the blind outlines; its
  // sound is a FACTS row in SoundEvents and a recipe in Sound's KINDS (or
  // HELD, and IMPORTANCE). A kind raised with no row and no reach given is
  // heard by nothing but the player, and says so once in the console.
  // (slice 2, ranged) a loose's string 6 (a nock is raised at 2, a
  // crossbow's latch at 3), a draw's creak or a lever's ratchet 2.5, a
  // throw 4, a missile passing 3, a missile meeting the place or a held
  // thing 8 (as a blow), a gun's reload 3, an arrow pulled out 2
  // (slice 3, melee and weapons) a weapon meeting a wall or the floor 6, an
  // armour piece knocked loose and clattering down 5, a body shoved back 4,
  // a flail's chain rattling or wrapping 3 (its spin raised further, by its
  // speed), a weapon's damage (a chip, a mark; a snap raised at 8) 4, the
  // whetstone 3, the anvil's hammer 12
  // (slice 4, bodies) a body meeting the floor or a body after it went
  // down, or falling from a height, 6 (raised louder for a harder meeting);
  // a body crushed under falling matter 10; ribs or the skull cracking 3; a
  // body going down, rolling, crawling or rising 2.5; a wound bandaged 2; a
  // skeleton's or an automaton's frame as it starts to move 3
  // (slice 5, the place) a body or a thing going into water 6 (raised up
  // to 2× by its mass and speed); a body starting to wade, swim or go
  // under 3; a foot slipping on ice 3; fire catching 6 (oil's flare 1.6×),
  // a torch lit 3, a fire put out or oil spilt 4; a mechanism starting or
  // stopping 10 (a lever 4; a heavy stop raised up to 1.5×); a block of
  // the place cracked or broken 8; fallen matter landing 10 (up to 2× by
  // its mass)
  // (slice 6, the ladder and handling) the ring's bell struck 40 (as a
  // shot: heard all over the ring); the terminal 4 (a body re-forming 3);
  // gear handled 2 (a guard raised or lowered 1.5, a pack or a quiver put
  // on or off 2.5); a stuck weapon wrenched free 3; a jump's take-off 3; a
  // crouch 1.5; a body retching 3; a swing held charging 2, armour
  // strapped or a pack buckled or reached into 2, a plate pried 3, a lung
  // wheezing 2 (each raised once as it starts)
  const KINDS = Object.freeze({ step: 2, swing: 2.5, blow: 8, drop: 5, fall: 5, swap: 2, breath: 3, shot: 40,
    bow: 6, draw: 2.5, throw: 4, whiz: 3, missile: 8, reload: 3, pull: 2,
    impact: 6, shed: 5, shove: 4, chain: 3, damage: 4, hone: 3, anvil: 12,
    land: 6, crush: 10, crack: 3, move: 2.5, wrap: 2, frame: 3,
    splash: 6, swim: 3, slip: 3, fire: 6, mech: 10, break: 8, rubble: 10,
    bell: 40, terminal: 4, gear: 2, wrench: 3, jump: 3, crouch: 1.5, retch: 3, charge: 2, handle: 2, pry: 3, wheeze: 2 });
  const MAX = 8;
  const PALE = [0.80, 0.86, 0.90]; // an outline's colour
  const EDGE = 0.38; // a cube face's border: within 12 % of a side (face coordinates −0.5..0.5)

  const create = () => [];

  // (the sound pass, slice 1) Kind `kind`'s reach (m): its row in KINDS;
  // 0 for a kind with none, said once (the clone would not hear it).
  const unheard = new Set();
  function reachOf(kind) {
    if (Object.prototype.hasOwnProperty.call(KINDS, kind)) return KINDS[kind];
    if (!unheard.has(kind)) {
      unheard.add(kind);
      if (typeof console !== "undefined") console.warn(`Noise: kind "${kind}" has no reach in Noise.KINDS; the clone will not hear it.`);
    }
    return 0;
  }

  // A blow's reach: louder with its charge (0..1), and louder still from a blunt head.
  const blowReach = (charge, blunt) => KINDS.blow * (1 + 0.5 * Math.max(0, Math.min(1, charge || 0))) * (blunt ? 1.25 : 1);

  // Adds `noise` (its reach, if none is given, its kind's), the oldest
  // going when there are more than MAX.
  function push(list, noise) {
    const reach = noise.reach ?? reachOf(noise.kind);
    list.push({ kind: noise.kind, pos: noise.pos.slice(0, 3), reach, t: noise.t });
    while (list.length > MAX) list.shift();
    return list;
  }

  // Keeps only the noises still showing at `t`: the ring short of its
  // reach, or the outlines it left not yet faded.
  function live(list, t, knobs) {
    let k = 0;
    for (const n of list) if (t < n.t + n.reach / knobs.ring_speed + knobs.outline_ms) list[k++] = n;
    list.length = k;
    return list;
  }

  // Whether noise is wanted: only while an eye does not see (each 0..1).
  const wanted = (blindLeft, blindRight) => blindLeft > 0 || blindRight > 0;

  // The feet whose landing count (`lands`, the walker's) rose since
  // `prevLands` (null: not known yet, none): their places in `feetWorld`.
  function footfalls(prevLands, lands, feetWorld) {
    const out = [];
    if (!prevLands) return out;
    for (let n = 0; n < lands.length; n++) if (lands[n] > prevLands[n] && feetWorld[n]) out.push(feetWorld[n]);
    return out;
  }

  // How lit point p is by noise `n` (packed as the shader has it: x, z, its
  // time less now in seconds, reach), GLSL and JavaScript alike.
  const STEPS = [
    ["ndx", "p.x - n.x"],
    ["ndz", "p.z - n.y"],
    ["d", "sqrt(ndx * ndx + ndz * ndz)"],
    ["inside", "step(d, n.w) * step(1e-4, n.w)"],
    ["since", "-(n.z + d / uRing.x)"],
    ["arrived", "step(0.0, since)"],
    ["fade", "clamp(1.0 - since / uRing.y, 0.0, 1.0)"],
    ["lit", "inside * arrived * fade * (1.0 - d / max(n.w, 1e-4) * 0.5)"],
  ];

  // The fragment shaders' part (after Sight.GLSL): the uniforms,
  // `noiseLit(n, p)`, `heardAt(p)` (the brightest of the live noises) and
  // `sensed(c, p, edge)`: Sight's `murked`, plus the outline where `edge`
  // (1 on a voxel face's border, a grid line, a wall's edge; 0 elsewhere)
  // is lit; c itself where nothing is murked.
  const GLSL = `uniform highp vec4 uNoise[${MAX}]; // x, z, its time less now (s), reach (m)
uniform int uNoiseCount; // the live ones, first
uniform highp vec2 uRing; // the ring's speed (m/s), the outlines' fade (s)
uniform vec4 uOutline; // an outline's colour, and its brightness
highp float noiseLit(highp vec4 n, highp vec3 p) {
${STEPS.map(([v, e]) => `  highp float ${v} = ${e};`).join("\n")}
  return lit;
}
highp float heardAt(highp vec3 p) {
  highp float m = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uNoiseCount) break;
    m = max(m, noiseLit(uNoise[i], p));
  }
  return m;
}
vec3 sensed(vec3 c, highp vec3 p, float edge) {
  highp float a = murkAmount(p);
  if (!(a > 0.0)) return c;
  return murked(c, p) + uOutline.rgb * (a * uOutline.a * edge * heardAt(p));
}
`;

  const lib = {
    step: (edge, x) => (x < edge ? 0 : 1),
    clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
    max: Math.max,
    sqrt: Math.sqrt,
  };
  const evalLit = new Function("lib", "n", "uRing", "p",
    `const { step, clamp, max, sqrt } = lib;\n${STEPS.map(([v, e]) => `const ${v} = ${e};`).join("\n")}\nreturn lit;`);

  // How lit `point` is by `noise` at `t` (seconds): 0..1 (the shaders' arithmetic).
  function lit(noise, point, t, knobs) {
    const n = { x: noise.pos[0], y: noise.pos[2], z: noise.t - t, w: noise.reach };
    return evalLit(lib, n, { x: knobs.ring_speed, y: knobs.outline_ms }, { x: point[0], y: point[1], z: point[2] });
  }

  // The shader's slots at `t`: [x, z, t0 − t, reach] per noise, the unused
  // ones all 0 (reach 0 lights nothing).
  function uniforms(list, t, out = new Float32Array(4 * MAX)) {
    out.fill(0);
    const n = Math.min(list.length, MAX);
    for (let i = 0; i < n; i++) {
      const q = list[i];
      out[4 * i] = q.pos[0];
      out[4 * i + 1] = q.pos[2];
      out[4 * i + 2] = q.t - t;
      out[4 * i + 3] = q.reach;
    }
    return out;
  }

  return { KINDS, reachOf, MAX, PALE, EDGE, STEPS, GLSL, create, blowReach, push, live, wanted, footfalls, lit, uniforms };
})();
