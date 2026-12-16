// The clever clone's senses (stage 3E, the fourth slice; design section 4):
// it knows only what its own eyes and ears give it, a moment late. This is
// the one place the true view (Bout.view's) is read on the clone's behalf:
// `perceive` turns it into the view its feet, its cowering and the plain
// mind act on, and `steer` holds back what it cannot do on what it only
// remembers or hears. Pure but for its own memory `s`; chance from `rng`.
//
//   Senses.create() → s; Senses.reset(s); Senses.prime(s, other, now)
//   Senses.field(eyes, knobs) → { left, right } rad seen each side of its front
//   Senses.bearing(self, point) → rad off its front, its left positive
//   Senses.figures(knobs) → { reactMs, aimM, rangeErr, hear, place }
//   Senses.hear(s, noise, self, knobs, rng); Senses.struck(s, at, self, now)
//   Senses.perceive(s, view, eyes, knobs, now, rng, look) → the perceived view
//     (`view` itself when the senses are off: knobs.senses 0, clone.mind 0,
//     or the dials not yet told)
//   Senses.steer(s, decision, view, m, now) → the decision it can act on
//   Senses.note(s, now) → the HUD's line (clone.show)
//
// Sight (4.1): its field is taken from its body's facing (`self.yaw`).
// Each eye that sees (Sight.blind under SEES) covers EYE_OUT to its own side
// and EYE_IN across; none: nothing. The player is seen when the middle of
// their body (else their feet) is inside it; walls and the rack hide nothing.
// (weather and light, slice L4) And when enough of them shows: `look`, the
// share of them its eyes get through the dark and the air (Sight.seen, the
// one sight measure; undefined: 1, as before), at least knobs.seenAt
// (sight.seen_pm; SEEN_AT); under DIM it sees them poorly: late and off on
// how far they are, as on its one eye's blind side (ONE_EYE_LATE, ONE_EYE).
// The moment late (4.2): each frame it sees, a copy of the player is kept
// with the time; it acts on the newest copy at least its reaction time old
// (on a one-eyed clone's blind side, ONE_EYE_LATE times that). That copy is
// "fresh" while under FRESH_MS older than its delay; after that it is memory.
// Memory (4.3): it guesses on along their last movement for at most GUESS_MS,
// and for knobs.memoryMs after it last saw or heard them it walks to where
// it thinks they are and faces there, never striking; past that it has lost
// them: it stands and turns round, searching. Hearing (4.4): a noise not its
// own whose reach (× its hearing, by skill and clone.hear_pm) covers it is
// placed with an error growing with the distance and noticed a reaction
// time later; newer than its last sight, it is where it thinks the player
// is. A blow on it is felt at once, on that side. Half-blind (4.5): the
// narrow side is its blind side, noticed late; its error on how far the
// player is is ONE_EYE times worse. Blind: it goes to the last noise, and
// swings there (a light blow at chest height) only when it heard one within
// its reach in the last NEAR_MS, or was struck; it never starts one else.
window.Senses = (() => {
  const DEG = Math.PI / 180;
  // the design's figures (4.1, 5), used until the tuning frame tells them
  const EYE_OUT = 100 * DEG, EYE_IN = 60 * DEG, MEMORY_MS = 3000;
  const SEES = 0.5; // an eye sees while Sight.blind for it is under this (plan call 3)
  const FRESH_MS = 150; // a copy this much past its delay is no longer "now" (plan call 4)
  const ONE_EYE_LATE = 1.5; // its reaction times this, seeing with the narrow side (4.5: late)
  const ONE_EYE = 2; // its range error times this with one eye (4.5: clone.one_eye_pm's start)
  const GUESS_MS = 1000; // ms it carries the player on along their last movement, out of sight
  const MAX_SPEED = 8; // m/s: no guess faster than a run (move.sv_maxspeed)
  const VEL_MS = 100; // ms between the two copies its guess of their movement is taken from
  const ERR_MS = [1500, 3000]; // ms its error on how far they are is kept before it is drawn anew
  const NEAR_MS = 500; // ms: blind, a noise this fresh within its reach is swung at (plan call 14)
  const TOUCH_M = 0.8; // m out on the side it was struck it places the blow felt
  const PLACE = 0.25; // a noise is placed within this share of its distance, at skill 5
  const SEARCH_RATE = 1.5; // rad/s it turns round searching, once it has lost them
  const SWING_FACING = 0.6; // rad: blind, it swings only once turned this near the noise
  const AIM_CHEST = 1.3; // m above its feet a blind swing goes (Bout.AIM_CHEST)
  const RUN_LOUD = 3; // a running body's steps carry this many times a walking one's
  const MAX_SHOTS = 600; // copies kept at most (a long reaction at 60 Hz, and room)
  const REACT = [450, 250, 180], AIM = [0.12, 0.06, 0.02]; // skill 0, 5, 10 (design 5)
  const REACT_FLOOR = 180; // ms: the floor for a person (design 5)
  // its error on how far the player is, × its aim (plan call 7 had 3: ±0.18
  // m at skill 5, more than a dagger's margin; a duel playtest, clone fix 1)
  const RANGE_ERR = 1;
  // Leading (clone fix 2): seeing the player move, it judges their velocity
  // from its own late copies (VEL_MS apart, so a turn is known only a
  // reaction late), off by up to VEL_ERR of it (skill 0, 5, 10), and
  // takes them to be where that velocity carries them by the time its blow
  // would land (in range and in bearing from itself: clone fix 3): the age
  // of its copy plus STRIKE_MS, × LEAD (skill 0, 5,
  // 10) × knobs.lead (not told: 1; 0: it never leads). Slower than
  // LEAD_FROM m/s, nothing (a player standing still is where it sees them).
  const LEAD = [0.1, 0.8, 1], VEL_ERR = [0.5, 0.2, 0.05], STRIKE_MS = 200, LEAD_FROM = 0.3;
  const NONE = Object.freeze({ left: 0, right: 0 });
  const SEEN_AT = 0.05; // (L4) the share of the player it must get to see them (Sight's seen_pm)
  const DIM = 0.3; // (L4) under this share it sees them poorly (late, off on the distance)

  // (the figures above are the core's too, which uses its own copies)
  // (the senses are the shared core's: crates/core/src/senses.rs; its
  // memory is the core's, and `s` carries its handle and what the page
  // reads of it: `belief` and `vel`)
  const C = () => window.Core;
  function create() {
    const s = { core: 0, belief: null, vel: [0, 0] };
    s.core = C().sensesNew(s);
    return s;
  }
  function reset(s) {
    C().sensesCall("senses_reset", s, []);
    return s;
  }
  const on = (knobs) => !!knobs && Number(knobs.senses) > 0 && Number(knobs.mind) > 0 && Number.isFinite(Number(knobs.skill)) && Number.isFinite(Number(knobs.bold));
  // (only the knobs the senses read cross: a falsy `knobs` as itself)
  const K = (k) => k && { senses: k.senses, mind: k.mind, skill: k.skill, bold: k.bold, react: k.react, lead: k.lead, hear: k.hear, eyeOut: k.eyeOut, eyeIn: k.eyeIn, seenAt: k.seenAt, memoryMs: k.memoryMs };
  const figures = (knobs) => C().call("senses_figures", [K(knobs)], 1);
  const field = (eyes, knobs) => C().call("senses_field", [eyes, K(knobs)], 2);
  const zMore = () => (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0);
  const bearing = (self, p) => C().sensesBearing(self.pos[0], self.pos[2], self.yaw, p[0], p[2]);

  function prime(s, other, now) {
    C().sensesCall("senses_prime", s, [other, now], 2);
    return s;
  }
  function hear(s, noise, self, knobs, rng) {
    return C().sensesCall("senses_hear", s, [noise, self && { id: self.id, pos: self.pos }, K(knobs)], 2, rng)[0];
  }
  function struck(s, at, self, now) {
    C().sensesCall("senses_struck", s, [at, self, now], 2);
  }
  // (what perceive and steer read of the view is all they are handed: the
  // crossing costs by the size of what crosses)
  const selfOf = (me) => me && { pos: me.pos, yaw: me.yaw, alive: me.alive, awake: me.awake, radius: me.radius, reach: me.reach, swinging: me.swinging, hand: me.hand };
  function perceive(s, view, eyes, knobs, now, rng, look) {
    const lim = window.Clone ? window.Clone.LIMIT : Infinity, limZ = lim + zMore(); // (the gun range: a long place)
    const other = C().sensesCall("senses_perceive", s, [!!view, view && selfOf(view.self), view && view.other, eyes, K(knobs), now, look, lim, limZ], 2, rng)[0];
    return other === undefined ? view : { ...view, other };
  }
  // senses_steer's arguments after the decision (slice 5r)
  const steerArgs = (view, m, now) => [view && { fighting: view.fighting, self: selfOf(view.self) }, m, now];
  function steer(s, d, view, m, now) {
    const out = C().call("senses_steer", [d, ...steerArgs(view, m, now)], 2, s.core)[0];
    return out === undefined ? d : out;
  }

  const side = (self, p) => {
    if (!self || !p) return "";
    const b = bearing(self, p), a = Math.abs(b);
    return a > 2.2 ? " behind" : a < 0.8 ? " ahead" : b > 0 ? " to its left" : " to its right";
  };
  // The HUD's line: what it believes now.
  function note(s, self, now) {
    const b = s.belief;
    if (!b) return "told the truth";
    const sec = (ms) => (ms / 1000).toFixed(1);
    const heard = b.heard ? `heard a ${b.heard.kind}${side(self, b.heard.pos)} ${sec(now - b.heard.t)} s ago` : "heard nothing";
    if (b.kind === "sees") return b.oneEye ? "sees you (one eye)" : b.look < DIM ? "sees you, dimly" : "sees you";
    if (b.kind === "blind") return `blind, ${heard}`;
    if (b.kind === "heard") return heard;
    if (b.kind === "memory") return `lost sight of you ${sec(b.age)} s ago`;
    return b.age === null ? "has not found you, searching" : `lost you ${sec(b.age)} s ago, searching`;
  }

  return {
    create, reset, prime, figures, field, bearing, hear, struck, perceive, steer, steerArgs, note, on,
    EYE_OUT, EYE_IN, MEMORY_MS, SEES, SEEN_AT, DIM, FRESH_MS, ONE_EYE_LATE, ONE_EYE, GUESS_MS, VEL_MS, ERR_MS, NEAR_MS, TOUCH_M, PLACE, SEARCH_RATE, RUN_LOUD, REACT, AIM, REACT_FLOOR,
  };
})();
