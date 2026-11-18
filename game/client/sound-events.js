// Sound, layer 1: the description of each audible event, in plain facts
// (docs/superpowers/specs/2026-11-17-sound-design.md). Pure: no Web Audio,
// nothing kept. The voice (Sound, sound.js) turns a description into sound;
// replacing the voice never touches this file.
//
// Every description has `kind`, `pos` (world, metres), `by` (the body that
// made it, 0 for none) and `t` (ms, performance.now()), then its kind's
// facts. A fact not known at the call site today is null (or false), never
// guessed: later slices fill the same fields with truer values.
//
// It is raised from main.js's noiseAt, the one place noises are raised, so
// what is heard, what a blinded player sees as outlines and what the clone
// hears stay one set of events. The facts ride in noiseAt's trailing
// `detail` object, which Senses and Noise never see.
window.SoundEvents = (() => {
  const KINDS = ["step", "swing", "blow", "clash", "fall", "drop", "swap", "breath"];
  // (horizontal m/s above which a body's steps are a run when the call site
  // does not say: the clone's standing walk is 1.6, a run several times it;
  // the voice's reading only, not a rule of the game)
  const RUN_SPEED = 2.5;
  // a `pieces` line's kind (Pieces.BODY, the limb kind, Pieces.ITEM) as what fell
  const DROPPED = { 0: "body", 1: "part", 2: "item" };

  const num = (v) => (Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === "string" && v ? v : null);
  const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

  // A footfall. running: the call site's word, else from `speed`.
  // (later: which foot, a landing from a jump, the weight on the foot)
  function step(d) {
    const speed = num(d.speed);
    return {
      running: typeof d.running === "boolean" ? d.running : speed !== null && speed > RUN_SPEED,
      speed,
      foot: str(d.foot),
      landing: !!d.landing,
      weight: num(d.weight),
    };
  }
  // A swing begun: the weapon (its row name), light or heavy, held to
  // charge, its windup (ms: the whoosh comes as the blade moves), its
  // charge so far. (later: the blade's speed, the attacker's wind)
  function swing(d) {
    return {
      weapon: str(d.weapon),
      stage: str(d.stage), // "windup" (the swing begun) | "active" (let go: the blade moves)
      heavy: !!d.heavy,
      held: !!d.held,
      windupMs: num(d.windupMs),
      charge: unit(d.charge),
      bladeSpeed: num(d.bladeSpeed),
      wind: num(d.wind),
    };
  }
  // A blow that landed: the weapon, a blunt head or not, its charge, and
  // whether it went into the player's own body (`own`: rendered closer).
  // (slice 2: `contact` edge | point | blunt, `momentum` and what was
  // `left`, the `tissue` tally { skin, fat, muscle, bone, nerve, organ,
  // crushed }, the part and its `partBefore` intact | opened | bone |
  // nearly, what was `severed`)
  function blow(d) {
    const blunt = !!d.blunt;
    return {
      weapon: str(d.weapon),
      blunt,
      contact: str(d.contact) || (blunt ? "blunt" : null),
      charge: unit(d.charge),
      own: !!d.own,
      momentum: num(d.momentum),
      left: num(d.left),
      tissue: d.tissue && typeof d.tissue === "object" ? { ...d.tissue } : null,
      part: str(d.part),
      partBefore: str(d.partBefore),
      severed: str(d.severed),
    };
  }
  // Two weapons met: the attacker's weapon, the outcome (parried | guarded
  // | met: a swing stopped on a weapon with no guard up), what the guard
  // took. (slice 3: both items' materials where they met, the momentum)
  function clash(d) {
    const outcome = d.outcome === "parried" || d.outcome === "guarded" ? d.outcome : "met";
    return {
      weapon: str(d.weapon),
      outcome,
      taken: num(d.taken),
      materials: Array.isArray(d.materials) ? d.materials.slice() : null,
      momentum: num(d.momentum),
    };
  }
  // A body went down. (slice 4: dead, unconscious or legless)
  function fall(d) {
    return { cause: str(d.cause) };
  }
  // A loose piece came down: what it is (body | part | item, from the
  // pieces line's kind or said), the item's name. (slice 3: its weight,
  // what it landed on)
  function drop(d) {
    return {
      what: str(d.what) || DROPPED[d.pieceKind] || null,
      item: str(d.item),
      weight: num(d.weight),
      surface: str(d.surface),
    };
  }
  // A weapon taken, put down, stowed or drawn. (later: the item)
  function swap(d) {
    const action = ["take", "put", "stow", "draw"].includes(d.action) ? d.action : null;
    return { action, item: str(d.item) };
  }
  // A body heard breathing: today only a gasp is heard (Wind.heard).
  function breath(d) {
    return { effort: str(d.effort) || "gasp" };
  }

  const FACTS = { step, swing, blow, clash, fall, drop, swap, breath };

  // The description of a `kind` noise at `pos` made by body `by` at `t`,
  // with the call site's `detail` facts (an object, or nothing). `detail.by`,
  // when given, names the body that made it where the noise's own `by` does
  // not (a blow's and a clash's attacker). Returns null without a position.
  function describe(kind, pos, by = 0, t = 0, detail) {
    if (!Array.isArray(pos) || pos.length < 3 || !pos.every((v) => Number.isFinite(v))) return null;
    const d = detail && typeof detail === "object" ? detail : {};
    const who = Number.isInteger(d.by) ? d.by : Number.isInteger(by) ? by : 0;
    const base = { kind: String(kind), pos: [pos[0], pos[1], pos[2]], by: who, t: Number.isFinite(t) ? t : 0 };
    const facts = FACTS[kind];
    return facts ? { ...base, ...facts(d) } : base;
  }

  // Where a sound at world `pos` is for a listener whose view matrix is
  // `view` (Mat.lookAt's, column-major: the camera): `dist` (m), `pan`
  // (-1 left .. 1 right), `gain` (1 near, falling with distance) and
  // `behind` (0 ahead .. 1 straight behind). With no view: centred, full.
  function place(pos, view) {
    if (!view || view.length < 16 || !pos) return { dist: 0, pan: 0, gain: 1, behind: 0 };
    const x = view[0] * pos[0] + view[4] * pos[1] + view[8] * pos[2] + view[12];
    const y = view[1] * pos[0] + view[5] * pos[1] + view[9] * pos[2] + view[13];
    const z = view[2] * pos[0] + view[6] * pos[1] + view[10] * pos[2] + view[14];
    const dist = Math.hypot(x, y, z);
    // (within half a metre it is about the head: barely panned)
    const side = dist > 1e-6 ? x / Math.max(dist, 0.5) : 0;
    const pan = Math.max(-1, Math.min(1, side)) * 0.8;
    const gain = 1 / (1 + Math.max(0, dist - 1) * 0.22);
    const behind = dist > 1e-6 ? Math.max(0, z / dist) : 0; // (+z in view space is behind the camera)
    return { dist, pan, gain, behind };
  }

  return { KINDS, RUN_SPEED, describe, place };
})();
