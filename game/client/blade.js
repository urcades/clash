// The clever clone's blade (stage 3E-2, design section 6): where it strikes
// and with what blow, chosen when it decides to step in (never every frame),
// from what it perceives of the player (Senses' view, never the truth).
// Pure: reads `view` (Bout.view's, through Senses.perceive), asks `rng`.
//
//   Blade.on(knobs) → whether the blade chooses (clone.blade, with the
//     clever mind told); off: the plain mind's blow, exactly as before.
//   Blade.seen(view) → what it sees of the player (`s`, the order's input):
//     guard (up, level "low"|"mid"|"high"), opened, turned away, busy
//     (a swing recovering), armed and the weapon hand, the shield's hand,
//     wounds and a limp, an eye gone, heights of the parts.
//   Blade.targets(s) → the targets in the owner's order (6.2) whose
//     condition holds, each { id, rank, part, h (m above the player's
//     feet), side (m to the player's right), guarded, say }.
//   Blade.plan(view, knobs, rng, strikeAt) → { target, kind, holdMs, move
//     { fwd, side }, variant, crouch, height (m above its own feet), stand
//     (m from the player it strikes from), face (yaw toward the part),
//     say } or null: nothing it holds reaches anything from where it can
//     stand (it does not swing at air).
//   Blade.downed(view, knobs, rng) → the same for a lying player, struck
//     from the side (6.4), with `goal` (where it stands) or null.
//   Blade.weakness(s) → how many weakenings it sees (6.5).
//   Blade.armourOn(knobs) → whether it reads the armour it faces
//     (clone.armour; items as matter, slice 3b).
//   Blade.stuffOf(suit, piece) → what piece `piece` (0..15, the server's
//     armour::PIECE_NAMES) of suit `suit` (0..4, armour::SUITS) is made
//     of: "none", "cloth", "mail" or "plate", as the server's armour::spec.
//   Blade.suitPieces(suit) → the sixteen pieces' suits of a whole suit
//     (0 where it has no such piece), as the server dresses a body.
//   Blade.through(row, variant, suit, part, muscle) → whether, as the clone reads
//     it, a blow of that weapon and variant gets through what covers part
//     `part` (PARTS' names) of a body wearing `suit` (sixteen suits, or
//     null: nothing worn); see FITS below.
//
// Trying the blow (6.1): Bout.trial, the game's own swing and path, says
// how near the blade passes to the aimed spot; within HIT it meets that
// part. It tries each kind its time allows, each variant its weapon row
// gives for a movement, standing and (a low part) crouched, from its
// striking distance and nearer stands down to the two radii, the farthest
// that works first. A raised guard turns a blow at the heights its item
// really meets that class of blow first (COVER, measured, by the guard's
// family and level; fix-ups 3), from the front only (a shield on its own
// side): a target no blow it has gets through is "guarded" and is not
// taken while one later in the order is open; at an open one it throws
// only the blows the guard does not turn there.
// The reading (design 5: 0.5 / 0.75 / 0.95 at skill 0 / 5 / 10, ×
// clone.read_pm) is the chance it takes the first target found rather than
// the next one down; the aim (120 / 60 / 20 mm) the most its blow's height
// is off the chosen spot.
window.Blade = (() => {
  // m: a blade passing this near the aimed spot meets the part (about a
  // limb's half-thickness)
  const HIT = 0.12;
  // m: a finishing blow (Crouch.DOWN: driven down at a body on the floor,
  // only some 0.2 m thick) must pass this near (its point or edge, not its
  // flat, meets what lies there)
  const HIT_DOWN = 0.06;
  // m: the dagger's finishing plunge is aimed this far into a lying body
  // below the spot's middle, so its point's deepest (the end of the
  // stroke, which comes down steeply) is at the spot, not over its surface
  // (the spear's comes in low along its length and needs none: aimed lower
  // it finds fewer stands)
  const DOWN_INTO = 0.08;
  // m: how much nearer a part's face is than the line through the body's middle
  const DEPTH = 0.1;
  // m: each nearer stand tried, down to the two radii
  const STAND_STEP = 0.15;
  // a standing body's parts, as fractions of its height (feet to top) and
  // m to its right (+) or left (−): the anatomy's names (a 1.8 m body)
  const PARTS = {
    head: [0.92, 0], neck: [0.83, 0], torso: [0.72, 0], chest: [0.72, 0], back: [0.72, 0], hips: [0.53, 0],
    "right-leg": [0.36, 0.12], "left-leg": [0.36, -0.12], "right-knee": [0.27, 0.12], "left-knee": [0.27, -0.12],
    "right-shin": [0.15, 0.12], "left-shin": [0.15, -0.12],
    "right-foot": [0.05, 0.12], "left-foot": [0.05, -0.12],
    "right-hand": [0.56, 0.28], "left-hand": [0.56, -0.28], "right-fingers": [0.56, 0.28], "left-fingers": [0.56, -0.28],
    "right-arm": [0.7, 0.24], "left-arm": [0.7, -0.24], "right-forearm": [0.62, 0.27], "left-forearm": [0.62, -0.27],
    // (the clone's armour tactics: plate's gaps, armour.rs's, where no
    // posed joint is told: the inner elbows, the armpits, the backs of the
    // knees)
    "right-elbow": [0.63, 0.25], "left-elbow": [0.63, -0.25], "right-armpit": [0.77, 0.17], "left-armpit": [0.77, -0.17],
    "right-knee-back": [0.28, 0.1], "left-knee-back": [0.28, -0.1],
  };
  // a raised guard's hand height by level, fractions of the body's height
  // (the carried guard's hand: a high guard before the face, a low one at the hips)
  const GUARD_HAND = { high: 0.86, mid: 0.69, low: 0.53 };
  // (fix-ups 3) Where a raised weapon guard really holds the weapon hand
  // (its wrist), by family at COVER_LEVELS: [fraction of the height, m to
  // the right (the left hand's own keys as held)], measured from the posed
  // guards as COVER is (tools/guard-scene.mjs, the hand bone placed); a
  // family not here (a shield up: the weapon is carried) by GUARD_HAND.
  const GUARD_HANDS = {
    blade: [[0.55, -0.02], [0.55, -0.02], [0.57, -0.02], [0.63, -0.02], [0.69, -0.02]],
    "blade|left": [[0.51, -0.24], [0.52, -0.25], [0.54, -0.25], [0.66, -0.44], [0.81, -0.53]],
    blade2: [[0.58, -0.05], [0.58, -0.06], [0.6, -0.04], [0.61, -0.03], [0.63, -0.01]],
    spear: [[0.71, 0.52], [0.73, 0.53], [0.75, 0.55], [0.76, 0.58], [0.79, 0.6]],
    spear1: [[0.53, 0.27], [0.56, 0.28], [0.6, 0.3], [0.63, 0.31], [0.66, 0.32]],
    short: [[0.56, 0.14], [0.6, 0.14], [0.64, 0.14], [0.7, 0.14], [0.75, 0.13]],
  };
  // (fix-ups 3, call 4) What a raised guard really covers, from the front:
  // for each class of its blow (`blowClass`: "cut" the diagonal slash from
  // high on the player's left, "sweep" and "backhand" the level cuts from
  // either side, "thrust" the straight ones), the aim heights (m above the
  // feet of a 1.8 m body; [lo, hi] runs, COVER_STEP apart) at which the blow
  // meets the guarding item before flesh, at each of the look's levels
  // COVER_LEVELS (the nearest is read). By the guard's family
  // (Attack.guardFamily: "blade" measured with the broadsword, "blade|left"
  // the one-handed blade's own left-hand keys, "blade2", "spear", "spear1",
  // "short" the dagger, "fists" the gloves and bare hands) or, with a
  // shield up, its row's (the kite has one position). Measured by
  // tools/guard-cover.mjs with the browser's own contact code (the clone's
  // broadsword, light, at its stand-off, the player standing; what the
  // server's guard examples are judged by), never by feel; printed as it
  // stands here (test/guard-cover.test.mjs measures rows of it again).
  // So: a low blade guard turns the cut down to the shins (its blade out
  // high on the left, where the cut comes in) but not a level cut or a
  // thrust under it; nothing turns a thrust but a shield and the spear's
  // shaft; the back is never covered. A crouched blow is not measured.
  const COVER_LEVELS = [-1, -0.5, 0, 0.5, 1], COVER_STEP = 0.05;
  const COVER = {
    blade: {
      cut: [[[0.1,0.95]],[[1.05,1.15]],[[1.2,1.55]],[[1.3,1.85]],[[1.45,1.85]]],
      sweep: [[[1,1.35]],[[1,1.15],[1.35,1.6]],[[1.05,1.1],[1.45,1.85]],[[1.45,1.85]],[[1.45,1.85]]],
      backhand: [[],[[1.5,1.7]],[[1.5,1.85]],[[1.2,1.2],[1.45,1.85]],[[1.35,1.85]]],
      thrust: [[],[],[],[],[[1.55,1.55],[1.8,1.85]]],
    },
    "blade|left": {
      cut: [[[0.1,0.95]],[[0.1,1.25]],[[0.1,1.55]],[[1.05,1.85]],[[1.25,1.85]]],
      sweep: [[[0.95,1.55]],[[0.95,1.75]],[[1.05,1.05],[1.15,1.85]],[[1.3,1.85]],[[1.6,1.85]]],
      backhand: [[[1.5,1.65]],[[1.5,1.85]],[[1.5,1.85]],[[1.5,1.85]],[[1.65,1.85]]],
      thrust: [[],[],[],[],[]],
    },
    blade2: {
      cut: [[[0.1,0.95]],[[0.1,1.05]],[[1.2,1.4]],[[1.3,1.85]],[[1.55,1.85]]],
      sweep: [[[1,1.15]],[[1.2,1.5]],[[1.45,1.85]],[[1.45,1.85]],[[1.45,1.85]]],
      backhand: [[],[[1.5,1.6]],[[1.5,1.85]],[[1.2,1.25],[1.4,1.85]],[[1.25,1.85]]],
      thrust: [[],[],[],[],[[1.35,1.85]]],
    },
    spear: {
      cut: [[[0.1,1]],[[0.1,1.05],[1.75,1.75]],[[0.1,1.35],[1.8,1.8]],[[0.1,1.35],[1.8,1.85]],[[0.1,1.4],[1.8,1.85]]],
      sweep: [[[0.1,1]],[[0.1,1.05]],[[0.1,1.1]],[[0.1,1.1]],[[0.1,1.1]]],
      backhand: [[[0.1,0.95],[1.1,1.1]],[[0.1,1],[1.1,1.15]],[[0.1,1.05],[1.15,1.2]],[[0.1,1.05],[1.2,1.2]],[[0.1,1.1],[1.25,1.25]]],
      thrust: [[[1.1,1.1]],[[1.15,1.15]],[[1.2,1.2],[1.3,1.4]],[[1.2,1.2],[1.35,1.4]],[[1.25,1.25],[1.4,1.45]]],
    },
    spear1: {
      cut: [[[0.1,1.05]],[[0.1,1.15]],[[1.05,1.4]],[[1.2,1.6]],[[1.3,1.8]]],
      sweep: [[[0.95,1.25]],[[0.95,1.15],[1.25,1.35]],[[1,1.1],[1.4,1.5]],[[1.1,1.1],[1.45,1.6]],[[1.45,1.75]]],
      backhand: [[[0.9,1.1]],[[0.95,1.15]],[[1,1.35],[1.5,1.6]],[[1.1,1.7]],[[1.15,1.85]]],
      thrust: [[[1.05,1.1]],[[1.1,1.2]],[[1.2,1.55]],[[1.3,1.85]],[[1.4,1.85]]],
    },
    short: {
      cut: [[],[[1.75,1.85]],[[1.75,1.85]],[],[]],
      sweep: [[],[],[[1.45,1.85]],[[1.45,1.85]],[[1.55,1.85]]],
      backhand: [[[0.9,0.95]],[[1,1.35]],[[1.1,1.85]],[[1.25,1.85]],[[1.55,1.85]]],
      thrust: [[],[],[],[],[]],
    },
    fists: {
      cut: [[[1.65,1.75]],[[1.75,1.85]],[[1.85,1.85]],[[1.6,1.6]],[]],
      sweep: [[],[],[[1.7,1.7]],[],[[1.65,1.65],[1.85,1.85]]],
      backhand: [[],[[1.35,1.35],[1.55,1.6]],[[1.45,1.45],[1.65,1.7]],[[1.75,1.8]],[[1.8,1.85]]],
      thrust: [[[1.45,1.75]],[[1.55,1.85]],[[1.65,1.85]],[[1.7,1.85]],[[1.75,1.85]]],
    },
    "round-shield": {
      cut: [[[0.1,1.05]],[[0.1,1.6],[1.75,1.85]],[[0.1,1.85]],[[0.95,1.85]],[[1.1,1.85]]],
      sweep: [[[0.1,1.15]],[[0.1,1.2],[1.45,1.5]],[[0.95,1.65]],[[1,1.7]],[[1.2,1.75]]],
      backhand: [[[0.1,1.15]],[[0.1,1.5]],[[0.95,1.65]],[[1,1.7]],[[1.2,1.8]]],
      thrust: [[[0.1,1.2]],[[0.75,1.65]],[[1,1.85]],[[1.05,1.85]],[[1.2,1.85]]],
    },
    "kite-shield": {
      cut: [[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]]],
      sweep: [[[0.1,1.3],[1.4,1.75]],[[0.1,1.3],[1.4,1.75]],[[0.1,1.3],[1.4,1.75]],[[0.1,1.3],[1.4,1.75]],[[0.1,1.3],[1.4,1.75]]],
      backhand: [[[0.1,1.8]],[[0.1,1.8]],[[0.1,1.8]],[[0.1,1.8]],[[0.1,1.8]]],
      thrust: [[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]],[[0.1,1.85]]],
    },
    buckler: {
      cut: [[],[],[[1.35,1.45],[1.75,1.8]],[[1.35,1.6],[1.7,1.85]],[[1.2,1.6]]],
      sweep: [[[0.1,0.95]],[[0.9,1.05]],[[1.1,1.1],[1.45,1.45]],[[1.45,1.55]],[[1.45,1.65]]],
      backhand: [[[0.1,1]],[[0.9,1.3]],[[1.1,1.45]],[[1.2,1.55]],[[1.45,1.7]]],
      thrust: [[[0.7,1.05]],[[1.05,1.35]],[[1.15,1.6]],[[1.25,1.65]],[[1.55,1.7]]],
    },
  };
  // a blow's class (COVER's) by its variant (Attack.variant's names); a
  // shield's shove and rim blow as a cut (the plate goes at the guard)
  const blowClass = (v) => (/sweep/.test(v) ? "sweep" : /backhand/.test(v) ? "backhand" : THRUSTS.test(v) || PUNCHES.test(v) ? "thrust" : "cut");
  // m to each side of the body's middle a weapon's guard covers; a shield's
  const GUARD_WIDE = 0.22, SHIELD_WIDE = 0.35;
  // the look's level past which a guard is low or high (Guard.aim: −1..1)
  const LEVEL_EDGE = 0.33;
  // rad: the player's facing this far from the clone is "turned away"
  const TURNED = (110 * Math.PI) / 180;
  // m round the shield's edge a blow is aimed (past SHIELD_WIDE)
  const EDGE = 0.3;
  // the design's table (section 5): the reading and the aim (m) at skill 0, 5, 10
  const READ = [0.5, 0.75, 0.95], AIM = [0.12, 0.06, 0.02];
  // wind it keeps over its rest line after a heavy (a heavy and a charge cost
  // Wind's heavy + charge; it does not tire itself into a rest by choosing one)
  const WIND_SPARE = 100;
  // of the charge time (strike.charge_ms) a charge at a lasting opening holds
  const CHARGE_SHARE = 0.6;
  // the movements whose variants it tries (Attack.variant): standing, forward, each side
  const MOVES = [[0, 0], [1, 0], [0, 1], [0, -1]];
  // a part lower than this (fraction of the body's height) is tried crouched too
  const LOW = 0.45;
  // rad its facing may be turned off the part for a blow (Mind.DOWN_TURN's
  // reason: a slash's low end comes down on one side)
  const TURNS = [0, 0.45, -0.45];
  // rad: a stomp (the fists' finishing blow) lands under the hip of its own
  // side, some 0.1 m off the middle at 0.45 m: it turns that much more
  // either way to bring the heel over the spot
  const STOMP_TURNS = [0.22, -0.22];
  // a lying body: m beside it it may stand at most (its striking distance or this)
  const DOWN_SIDE_MAX = 1.2;
  // ---- the armour it faces (items as matter, slice 3b; design section 7) ----
  // The piece over each part, by the server's piece numbers (armour.rs:
  // helmet 0, gorget 1, cuirass 2, fauld 3, upper arms 4/5, forearms 6/7,
  // gauntlets 8/9, thighs 10/11, shins 12/13, boots 14/15; left first).
  const PART_PIECE = {
    head: 0, neck: 1, torso: 2, chest: 2, back: 2, hips: 3,
    "left-arm": 4, "right-arm": 5, "left-forearm": 6, "right-forearm": 7,
    "left-hand": 8, "left-fingers": 8, "right-hand": 9, "right-fingers": 9,
    "left-leg": 10, "right-leg": 11, "left-knee": 12, "right-knee": 13, "left-shin": 12, "right-shin": 13, "left-foot": 14, "right-foot": 15,
    // (the gaps: the plate round them)
    "left-elbow": 4, "right-elbow": 5, "left-armpit": 2, "right-armpit": 2, "left-knee-back": 10, "right-knee-back": 11,
  };
  // The parts that are plate's gaps (armour.rs leaves them bare): a thrust
  // there meets flesh, not plate (a cut meets the plate round it).
  const GAP_PARTS = new Set(["left-elbow", "right-elbow", "left-armpit", "right-armpit", "left-knee-back", "right-knee-back"]);
  const LIGHT_PLATE = 3, HEAVY_PLATE = 4;
  const armourOn = (knobs) => !!knobs && Number(knobs.armour) > 0;
  const suitPieces = (suit) => Array.from({ length: 16 }, (_, p) => (stuffOf(suit, p) === "none" ? 0 : suit));
  const worn = (suit) => Array.isArray(suit) && suit.some((x) => x > 0);
  // The weapon's head: its last zone's contact ("edged", "blunt", "piercing").
  function headOf(row) {
    const zs = row && window.Weapons ? window.Weapons.zones(row) : [];
    return zs.length ? zs[zs.length - 1].contact : "edged";
  }
  // FITS (the clone's reading of the design's list, not the server's sum):
  // against nothing or cloth every blow gets through; against mail a blunt
  // head or a point (a piercing head, or any thrust); against plate a blunt
  // head (the mace, the hammer), or at a gap: light plate's open face takes
  // any blow, a plate gorget's seam a thrust; (the owner's spear through
  // plate, design section 19) and a spear's thrust (a piercing head) from a
  // body of LANCE_MUSCLE or more: muscle 2000 light plate, 4000 heavy (the
  // server's armour.lance_pm; in play it must be charged, in both hands,
  // its point fresh). `muscle`: the striker's, per mille (1000 unset).
  const LANCE_MUSCLE = { [LIGHT_PLATE]: 2000, [HEAVY_PLATE]: 4000 };


  // hooks for what the game cannot show yet (design 6.5): a hand out at a rack
  // (healing is seen now: the look's `healing`; HEALING stays for old callers)
  const HEALING = false, AT_RACK = false;

  // the variants (Attack.variant's names) said as a thrust or a punch on the HUD
  const THRUSTS = /stab|thrust|lunge|plunge|jab-/, PUNCHES = /jab$|straight|hook-left|hammer|cross/;
  const on = (knobs) => !!knobs && Number(knobs.blade) > 0 && Number(knobs.mind) > 0 && Number.isFinite(Number(knobs.skill)) && Number.isFinite(Number(knobs.bold));

  const WORN = 8; // (the clone's armour tactics: a piece this battered is aimed at, Blade.weakened)

  // (slice 5m: the reading and the plan are the core's, crates/core/src/blade.rs,
  // with its own copy of the numbers above; COVER, GUARD_HANDS and PARTS
  // are written out for it from here by tools/core-blade-data.mjs. These
  // hand it only what it reads.)
  const call = (name, ...args) => window.Core.call("blade_fn", [name, ...args], 4);
  function stuffOf(suit, piece) {
    return call("stuffOf", suit, piece);
  }
  function through(row, variant, suit, part, muscle = 1000) {
    return call("through", headOf(row), variant || "", suit, part, muscle);
  }
  const gaps = (s, row, muscle = 1000) => call("gaps", s, headOf(row), muscle);
  const weakened = (s) => call("weakened", s);
  const guarded = (s, f, side, variant) => call("guarded", s, f, side, variant || "");
  const targets = (s) => call("targets", s);
  const weakness = (s) => call("weakness", s);
  // the weapon in hand as the core takes it: its row's key, the posing
  // handle of its rig, its style, grip, hand and head
  function wielded(b) {
    const { Core, Motion } = window;
    if (!b || !b.row || !b.rig || !Motion || !Motion.coreRig) return null;
    return { key: Core.rowKey(b.row), rig: Motion.coreRig(b.rig).h, style: b.style, grip: b.grip, hand: b.hand, head: headOf(b.row) };
  }
  function viewOf(v) {
    const me = v.self, you = v.other, look = you.look;
    return {
      self: { pos: me.pos, radius: me.radius, reach: me.reach, wind: me.wind, blade: wielded(me.blade) },
      other: {
        pos: you.pos, radius: you.radius, yaw: you.yaw, top: you.top, chest: you.chest, down: you.down, joints: you.joints, hands: you.hands, centre: you.centre, head: you.head, parts: you.parts,
        look: look && { guard: look.guard, opened: look.opened, recovering: look.recovering, wounds: look.wounds, limp: look.limp, eyeGone: look.eyeGone, healing: look.healing, staggered: look.staggered, blinded: look.blinded, suit: look.suit, wear: look.wear },
      },
    };
  }
  const seen = (view) => call("seen", viewOf(view));
  const env = () => ({ muscle: window.Weapons && window.Weapons.musclePm ? window.Weapons.musclePm(2) : 1000, crouch: !!window.Crouch });
  const plan = (view, knobs, rng, strikeAt) => window.Core.bladeFn(["plan", viewOf(view), knobs, strikeAt, env(), typeof rng === "function"], rng);
  const downed = (view, knobs, rng, strikeAt) => window.Core.bladeFn(["downed", viewOf(view), knobs, strikeAt, env(), typeof rng === "function"], rng);

  return { on, viewOf, env, seen, targets, plan, downed, weakness, guarded, blowClass, COVER, COVER_LEVELS, armourOn, stuffOf, suitPieces, through, LANCE_MUSCLE, gaps, weakened, WORN, GAP_PARTS, headOf, PART_PIECE, PARTS, GUARD_HAND, GUARD_HANDS, HIT, HIT_DOWN, DEPTH, STAND_STEP, READ, AIM, TURNED, EDGE, LOW, WIND_SPARE, CHARGE_SHARE, HEALING, AT_RACK };
})();
