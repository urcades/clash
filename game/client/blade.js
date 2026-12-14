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
  const down = (v) => !!window.Crouch && window.Crouch.DOWN.includes(v);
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
  // straight between the rows `rows` (one per COVER_LEVELS) at `level`
  function coverAt(rows, level) {
    const l = Math.min(1, Math.max(-1, level));
    let i = 0;
    while (i < COVER_LEVELS.length - 2 && l > COVER_LEVELS[i + 1]) i++;
    const u = (l - COVER_LEVELS[i]) / (COVER_LEVELS[i + 1] - COVER_LEVELS[i]), a = rows[i], b = rows[i + 1];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  }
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
  const turnsFor = (list) => (list.some((b) => b.variant === "stomp") ? [...TURNS, ...STOMP_TURNS] : TURNS);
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
  function stuffOf(suit, piece) {
    const armOrBody = piece <= 7, leg = piece >= 10 && piece <= 13;
    if (suit === LIGHT_PLATE || suit === HEAVY_PLATE) return "plate";
    if (suit === 2 && armOrBody) return "mail";
    if ((suit === 1 || suit === 2) && (armOrBody || leg)) return "cloth";
    return "none";
  }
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
  function through(row, variant, suit, part, muscle = 1000) {
    if (!worn(suit)) return true;
    const piece = PART_PIECE[part] ?? 2, on = suit[piece] | 0, stuff = stuffOf(on, piece);
    const head = headOf(row), thrust = THRUSTS.test(variant || "");
    if (stuff === "none" || stuff === "cloth") return true;
    if (head === "blunt") return true;
    if (GAP_PARTS.has(part) && stuff === "plate" && thrust) return true; // (a gap)
    if (stuff === "mail") return thrust || head === "piercing";
    if (head === "piercing" && thrust && muscle >= (LANCE_MUSCLE[on] ?? Infinity)) return true; // (a lance)
    if (part === "head" && on === LIGHT_PLATE) return true; // (the open face)
    return part === "neck" && thrust; // (the seam at the gorget)
  }
  // The gaps it aims at first against plate, with a weapon whose head is
  // not blunt, thrusts only (6c: "the face and neck first"; the clone's
  // armour tactics, 2026-12-08: and the gaps armour.rs leaves in plate,
  // each only where it can be reached as the player stands now):
  //   - an armpit, under an arm raised (its elbow up near its shoulder),
  //     from that side (ARMPIT_SIDE);
  //   - light plate's open face;
  //   - the back of a knee, from behind (turned away: TURNED);
  //   - the neck (heavy plate's: the seam at the gorget);
  //   - an inner elbow, under an arm hanging, from the front (FRONT).
  // Where its shoulders, elbows and knees are posed (`s.joints`) when
  // told, else a standing body's (PARTS). (the owner's spear through
  // plate: none for a lance that gets through the chest's plate; `muscle`
  // the clone's, per mille)
  function gaps(s, row, muscle = 1000) {
    if (!worn(s.suit) || headOf(row) === "blunt") return [];
    const plate = (piece) => stuffOf(s.suit[piece] | 0, piece) === "plate";
    const chest = plate(2);
    if (chest && through(row, "thrust", s.suit, "chest", muscle)) return [];
    const out = [], from = s.from || { fwd: 1, right: 0 };
    const J = (id) => (s.joints && s.joints[id]) || null;
    for (const side of ["right", "left"]) {
      const sh = J(`${side}-shoulder`), el = J(`${side}-elbow`), sg = side === "right" ? 1 : -1;
      // (an arm raised: the armpit open from that side)
      if (chest && sh && el && el.h >= sh.h - ARM_UP && sg * from.right >= ARMPIT_SIDE)
        out.push({ part: `${side}-armpit`, h: sh.h - ARMPIT_DROP, f: (sh.h - ARMPIT_DROP) / s.tall, side: sh.side - sg * ARMPIT_IN, say: `your ${side} armpit`, order: 0 });
      // (an arm hanging: the inner elbow open from the front)
      const hangs = sh && el ? sh.h - el.h >= ARM_DOWN : !s.guard;
      if (plate(side === "right" ? 5 : 4) && hangs && from.fwd >= FRONT) {
        const at = el || { h: PARTS[`${side}-elbow`][0] * s.tall, side: PARTS[`${side}-elbow`][1] };
        out.push({ part: `${side}-elbow`, h: at.h, f: at.h / s.tall, side: at.side, say: `the inside of your ${side} elbow`, order: 4 });
      }
      // (from behind: the back of the knee)
      if (plate(side === "right" ? 11 : 10) && s.turned) {
        const kn = J(`${side}-knee`), at = kn || { h: PARTS[`${side}-knee-back`][0] * s.tall, side: PARTS[`${side}-knee-back`][1] };
        out.push({ part: `${side}-knee-back`, h: at.h, f: at.h / s.tall, side: at.side, say: `the back of your ${side} knee`, order: 2 });
      }
    }
    if (chest) {
      if ((s.suit[0] | 0) === LIGHT_PLATE || stuffOf(s.suit[0] | 0, 0) === "none") out.push({ ...part(s, "head", { say: "your face" }), order: 1 });
      out.push({ ...part(s, "neck", { say: stuffOf(s.suit[1] | 0, 1) === "plate" ? "the seam at your neck" : "your neck" }), order: 3 });
    }
    out.sort((a, b) => a.order - b.order);
    return out.map(({ order: _, ...p }) => ({ ...p, id: "gap", rank: 0, guarded: !s.turned && !/armpit|knee-back/.test(p.part) && guarded(s, p.f, p.side, "thrust") }));
  }
  // (The clone's armour tactics, 2026-12-08) The pieces it sees battered,
  // mail or plate: their damage (`s.wear`, by piece: 3 a voxel gone, 2 one
  // dented, 1 one scored, as main.js counts what it draws) WORN or more,
  // the worst first; each aimed where its part is (an arm's at its posed
  // joints when told), with any blow: struck again there it gives way.
  const WORN = 8;
  const PIECE_PART = ["head", "neck", "chest", "hips", "left-arm", "right-arm", "left-forearm", "right-forearm", "left-hand", "right-hand", "left-leg", "right-leg", "left-shin", "right-shin", "left-foot", "right-foot"];
  const PIECE_SAY = ["helmet", "gorget", "breastplate", "fauld", "left upper arm", "right upper arm", "left vambrace", "right vambrace", "left gauntlet", "right gauntlet", "left thigh", "right thigh", "left greave", "right greave", "left boot", "right boot"];
  function weakened(s) {
    if (!worn(s.suit) || !Array.isArray(s.wear)) return [];
    const out = [], J = (id) => (s.joints && s.joints[id]) || null;
    for (let p = 0; p < 16; p++) {
      const stuff = stuffOf(s.suit[p] | 0, p), w = Number(s.wear[p]) || 0;
      if ((stuff !== "plate" && stuff !== "mail") || w < WORN) continue;
      let t = part(s, PIECE_PART[p]);
      const side = p % 2 === 0 ? "left" : "right", sh = J(`${side}-shoulder`), el = J(`${side}-elbow`);
      if ((p === 4 || p === 5) && sh && el) t = { ...t, h: (sh.h + el.h) / 2, f: (sh.h + el.h) / 2 / s.tall, side: (sh.side + el.side) / 2 };
      if ((p === 6 || p === 7) && el) t = { ...t, h: el.h - 0.1, f: (el.h - 0.1) / s.tall, side: el.side };
      out.push({ ...t, wear: w, say: `your battered ${PIECE_SAY[p]}` });
    }
    out.sort((a, b) => b.wear - a.wear);
    return out.map(({ wear: _, ...t }) => ({ ...t, id: "worn", rank: 0, guarded: guarded(s, t.f, t.side) }));
  }
  // m: an elbow within this of its shoulder's height (or above) is an arm
  // raised; this far below it, one hanging
  const ARM_UP = 0.12, ARM_DOWN = 0.18;
  // m: the armpit's gap below the shoulder's joint and inside it (armour.rs:
  // 2 to 5 rows of 20 mm under the shoulder, up to 2 inside)
  const ARMPIT_DROP = 0.07, ARMPIT_IN = 0.02;
  // of the unit line to the clone: along the player's right toward that
  // side (an armpit: some 40 degrees off its front or more), along its
  // front (an inner elbow: within some 60 degrees)
  const ARMPIT_SIDE = 0.64, FRONT = 0.5;

  // hooks for what the game cannot show yet (design 6.5): a hand out at a rack
  // (healing is seen now: the look's `healing`; HEALING stays for old callers)
  const HEALING = false, AT_RACK = false;

  // the variants (Attack.variant's names) said as a thrust or a punch on the HUD
  const THRUSTS = /stab|thrust|lunge|plunge|jab-/, PUNCHES = /jab$|straight|hook-left|hammer|cross/;
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  const lerp3 = (t, skill) => (skill <= 5 ? t[0] + ((t[1] - t[0]) * skill) / 5 : t[1] + ((t[2] - t[1]) * (skill - 5)) / 5);
  const on = (knobs) => !!knobs && Number(knobs.blade) > 0 && Number(knobs.mind) > 0 && Number.isFinite(Number(knobs.skill)) && Number.isFinite(Number(knobs.bold));

  function seen(view) {
    const me = view.self, you = view.other, look = you.look || {};
    const feet = you.pos[1], tall = Math.max(0.5, (Number.isFinite(you.top) ? you.top : feet + 1.8) - feet);
    const g = Number.isFinite(look.guard) ? look.guard : null;
    const level = g === null ? null : g < -LEVEL_EDGE ? "low" : g > LEVEL_EDGE ? "high" : "mid";
    // the player's facing against the line to the clone
    let turned = false, from = null, joints = null;
    if (Number.isFinite(you.yaw)) {
      const to = Math.atan2(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]);
      turned = Math.abs(wrap(you.yaw + Math.PI - to)) > TURNED; // (forward is −(sin, cos) of yaw: Clone.step's)
      // (the clone's armour tactics: the line to the clone in the player's
      // frame, unit: along its front and its right; and its joints as
      // posed, m above its feet and to its right)
      const dx = me.pos[0] - you.pos[0], dz = me.pos[2] - you.pos[2], d = Math.hypot(dx, dz) || 1;
      const R = [Math.cos(you.yaw), -Math.sin(you.yaw)], F = [-Math.sin(you.yaw), -Math.cos(you.yaw)];
      from = { fwd: (dx * F[0] + dz * F[1]) / d, right: (dx * R[0] + dz * R[1]) / d };
      if (you.joints) {
        joints = {};
        for (const [k, p] of Object.entries(you.joints)) if (Array.isArray(p) && p.every(Number.isFinite)) joints[k] = { h: p[1] - feet, side: (p[0] - you.pos[0]) * R[0] + (p[2] - you.pos[2]) * R[1] };
      }
    }
    const hands = you.hands || { armed: false, hand: null, gloves: false, shield: null };
    return {
      feet, tall, guard: level, aim: g, family: hands.family || null, plate: hands.plate || null, opened: !!look.opened, busy: !!look.recovering, turned, down: !!you.down,
      armed: !!hands.armed, hand: hands.hand, gloves: !!hands.gloves, shield: hands.shield, bare: !hands.armed && !hands.gloves && !hands.shield,
      wounds: Array.isArray(look.wounds) ? look.wounds : [], limp: look.limp || null, eyeGone: look.eyeGone || null,
      // (the ladder, slice 4: its openings, as its body shows them: hands at a
      // wound or a strap, reeling (retching, or getting up), eyes shut with blood)
      healing: !!look.healing, staggered: !!look.staggered, blinded: !!look.blinded,
      chest: Number.isFinite(you.chest) ? (you.chest - feet) / tall : PARTS.chest[0],
      // (slice 3b: the suit of each of its pieces as seen, when anything is worn)
      ...(worn(look.suit) ? { suit: look.suit.slice() } : {}),
      // (the clone's armour tactics: the damage seen on each piece, Blade.WORN's measure)
      ...(worn(look.suit) && Array.isArray(look.wear) ? { wear: look.wear.slice() } : {}),
      ...(from ? { from } : {}), ...(joints ? { joints } : {}),
    };
  }

  // The cover (COVER's rows) of the guard `s` holds: its shield's, else its
  // weapon's family's (the one-handed blade in the left hand its own), else
  // bare hands' when it is seen to hold nothing; not known, the blade's.
  function coverOf(s) {
    if (s.shield) return COVER[s.plate] || COVER["round-shield"];
    if (s.family === "blade" && s.hand === "left") return COVER["blade|left"];
    if (COVER[s.family]) return COVER[s.family];
    return s.bare ? COVER.fists : COVER.blade;
  }
  // the look's level `s` holds its guard at (`aim`, −1..1, when seen; else
  // the named level's), as COVER_LEVELS' nearest index
  const LEVEL_AT = { low: -1, mid: 0, high: 1 };
  function levelIndex(s) {
    const l = Number.isFinite(s.aim) ? s.aim : LEVEL_AT[s.guard] ?? 0;
    let best = 0;
    for (let i = 1; i < COVER_LEVELS.length; i++) if (Math.abs(COVER_LEVELS[i] - l) < Math.abs(COVER_LEVELS[best] - l)) best = i;
    return best;
  }
  // Whether a target (fraction `f` of the height, `side` m) lies behind a
  // raised guard against a blow of `variant` (Attack.variant's), by what
  // the guard's item really covers (COVER); with no variant, against every
  // class of blow (open to any one: not guarded). From the front only:
  // turned away, nothing is. A shield covers its own side and the middle.
  function guarded(s, f, side, variant) {
    if (!s.guard || s.turned) return false;
    if (s.shield && !(s.shield === "right" ? side > -SHIELD_WIDE : side < SHIELD_WIDE)) return false;
    const rows = coverOf(s), i = levelIndex(s), h = f * 1.8, half = COVER_STEP / 2;
    const covered = (c) => rows[c][i].some(([lo, hi]) => h >= lo - half && h < hi + half);
    return variant ? covered(blowClass(variant)) : Object.keys(rows).every(covered);
  }
  const part = (s, id, extra = {}) => {
    const [f, side] = PARTS[id] || PARTS.chest;
    const ff = id === "chest" || id === "back" || id === "torso" ? s.chest : f;
    return { part: id, h: ff * s.tall, f: ff, side, ...extra };
  };

  // The owner's order (design 6.2, "Yes this order is correct"): each rank
  // gives the targets its condition opens, in the order tried.
  const ORDER = [
    // 1. a killing blow that is open: the head or neck when the guard is
    // low or the player knocked open; the back when they are turned away
    { rank: 1, id: "kill", when: (s) => s.guard === "low" || s.opened || s.turned,
      parts: (s) => [...(s.guard === "low" || s.opened ? [part(s, "neck", { say: "your neck" }), part(s, "head", { say: "your head" })] : []), ...(s.turned ? [part(s, "back", { say: "your back", open: true })] : [])] },
    // 2. a disarm: the weapon hand or forearm (most of all on a held guard,
    // where the fingers show; a gloved hand cannot be disarmed); (fix-ups
    // 3) behind the guard's own item it is guarded, as any target is
    { rank: 2, id: "disarm", when: (s) => s.armed && !!s.hand,
      parts: (s) => {
        const sg = s.hand === "left" ? -1 : 1, weapon = s.hand === "left" ? "left" : "right";
        // (fix-ups 3: a weapon guard's hand where it really is)
        const rows = s.guard && !s.shield ? GUARD_HANDS[s.family === "blade" && s.hand === "left" ? "blade|left" : s.family] : null;
        const at = rows ? coverAt(rows, Number.isFinite(s.aim) ? s.aim : LEVEL_AT[s.guard]) : null;
        const f = at ? at[0] : s.guard ? GUARD_HAND[s.guard] : PARTS["right-hand"][0];
        const hand = at ? (s.family === "blade" && s.hand === "left" ? -at[1] : at[1]) * sg : sg * PARTS["right-hand"][1];
        const arm = at ? hand : sg * PARTS["right-forearm"][1];
        return [
          { part: `${weapon}-hand`, h: f * s.tall, f, side: hand, say: "your weapon hand" },
          { part: `${weapon}-forearm`, h: (f + 0.06) * s.tall, f: f + 0.06, side: arm, say: "your weapon arm" },
        ];
      } },
    // 3. whatever the guard leaves uncovered (fix-ups 3: what its item
    // really covers, COVER): round the edge of a shield, then the head, the
    // thighs, the knees and the shins, each where some blow gets past it
    { rank: 3, id: "open", when: (s) => !!s.guard || !!s.shield,
      parts: (s) => {
        const out = [];
        if (s.shield) out.push({ ...part(s, "chest"), side: (s.shield === "right" ? -1 : 1) * EDGE, say: "round your shield" });
        for (const [id, say] of [["head", "your head"], ["right-leg", "your legs"], ["right-knee", "your knees"], ["right-shin", "your shins"]]) {
          const p = part(s, id, { say });
          if (!guarded(s, p.f, p.side)) out.push(p);
        }
        return out;
      } },
    // 4. what is already hurt: a wound it sees, the leg they limp on, the
    // side where an eye is gone
    { rank: 4, id: "hurt", when: (s) => s.wounds.length > 0 || !!s.limp || !!s.eyeGone,
      parts: (s) => {
        const out = [];
        for (const w of s.wounds) if (PARTS[w]) out.push(part(s, w, { say: `your wounded ${w.replace(/-/g, " ")}` }));
        if (s.limp) out.push(part(s, `${s.limp}-leg`, { say: `the leg you limp on` }));
        if (s.eyeGone) out.push({ ...part(s, "chest"), side: (s.eyeGone === "right" ? 1 : -1) * GUARD_WIDE, say: "your blind side" });
        return out;
      } },
    // 5. otherwise the chest
    { rank: 5, id: "chest", when: () => true, parts: (s) => [part(s, "chest", { say: "your chest" })] },
  ];

  function targets(s) {
    const out = [];
    for (const r of ORDER) {
      if (!r.when(s)) continue;
      for (const p of r.parts(s)) out.push({ ...p, id: r.id, rank: r.rank, guarded: !p.open && guarded(s, p.f, p.side) });
    }
    return out;
  }

  const weakness = (s) => [s.bare, s.opened, s.turned, s.busy, !!s.eyeGone, !!s.healing || HEALING, !!s.staggered, !!s.blinded, AT_RACK].filter(Boolean).length;

  // Whether it has time for a heavy (6.3: knocked open, down, turned away,
  // far into a recovery) and the wind to spend on it.
  function heavyOk(s, me, knobs) {
    const W = window.Wind ? window.Wind.DEFAULTS : { heavy: 140, charge: 100 };
    const rest = Number.isFinite(Number(knobs.cloneRest)) ? Number(knobs.cloneRest) : 250;
    const wind = Number.isFinite(me.wind) ? me.wind : 1000;
    return (s.opened || s.down || s.turned || s.busy) && wind - W.heavy - W.charge >= rest + WIND_SPARE;
  }

  // The blows it can throw, by kind, variant and crouch, for its weapon
  // (`crouch`: thrown crouched, the finishing blows where its weapon has
  // them, Attack.variant).
  function blows(me, kinds, crouch = false) {
    const A = window.Attack, out = [], seenV = new Set();
    for (const kind of kinds) for (const [fwd, side] of MOVES) {
      const variant = A.variant({ fwd, side, ground: true, boost: false, crouch }, me.blade.style, kind);
      if (seenV.has(`${kind}|${variant}`)) continue;
      seenV.add(`${kind}|${variant}`);
      out.push({ kind, variant, move: { fwd, side } });
    }
    return out;
  }

  // The first blow (of `list`) whose blade meets the spot `h` m up at
  // `spot` (world [x, z]), standing (or crouched by `drop`: `modes`) at
  // each of `places` in turn (world [x, z] by stand), facing it or turned
  // TURNS either way (a slash's low end falls to one side): { kind,
  // variant, move, gap, stand, crouch, height, face } or null.
  function tryBlows(me, list, h, spot, places, stands, modes, drop) {
    for (const stand of stands) {
      const at = places(stand), rx = spot[0] - at[0], rz = spot[1] - at[1];
      const to = Math.atan2(at[0] - spot[0], at[1] - spot[1]);
      for (const crouch of modes) {
        let best = null;
        for (const turn of turnsFor(list)) {
          const y = to + turn, fwd = -(rx * Math.sin(y) + rz * Math.cos(y)), right = rx * Math.cos(y) - rz * Math.sin(y);
          for (const b of list) {
            if (!TURNS.includes(turn) && b.variant !== "stomp") continue;
            // (a finishing blow sinks the body further: Crouch.dropFor)
            const aim = crouch ? h + (window.Crouch ? window.Crouch.dropFor(b.variant, drop) : drop) : h;
            const gap = window.Bout.trial(me.blade, b.kind, b.variant, aim, Math.max(0.05, fwd - DEPTH), right);
            if (gap <= (down(b.variant) ? HIT_DOWN : HIT) && (!best || gap < best.gap - 1e-9)) best = { ...b, gap, stand, crouch, height: h, face: wrap(y) };
          }
        }
        if (best) return best;
      }
    }
    return null;
  }

  // Its striking distance, then nearer stands down to the two radii, then
  // farther ones out to its reach (a long weapon's point lands further out).
  function stands(strikeAt, radii, reach = 0) {
    const out = [];
    for (let d = strikeAt; d >= radii - 1e-9; d -= STAND_STEP) out.push(d);
    if (!out.length || out[out.length - 1] > radii + 1e-9) out.push(radii);
    for (let d = strikeAt + STAND_STEP; d <= reach + 1e-9; d += STAND_STEP) out.push(d);
    return out;
  }

  // The plan for a standing player (6.2, 6.3), or null.
  function plan(view, knobs, rng, strikeAt) {
    const me = view.self, you = view.other;
    if (!me.blade || !me.blade.row || !me.blade.rig) return null;
    const s = seen(view), skill = Math.min(10, Math.max(0, Number(knobs.skill)));
    const kinds = heavyOk(s, me, knobs) ? ["heavy", "light"] : ["light"];
    const list = blows(me, kinds);
    const drop = Number.isFinite(knobs.crouchDrop) ? knobs.crouchDrop : window.Crouch ? window.Crouch.DEFAULTS.drop : 0.3;
    const radii = me.radius + you.radius;
    // the player's frame: forward toward the clone, right
    const ry = Number.isFinite(you.yaw) ? you.yaw : Math.atan2(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]) + Math.PI;
    const R = [Math.cos(ry), -Math.sin(ry)]; // (a body at yaw y faces −(sin y, cos y); its right is (cos y, −sin y))
    const dx = me.pos[0] - you.pos[0], dz = me.pos[2] - you.pos[2], d0 = Math.hypot(dx, dz) || 1;
    const u = [dx / d0, dz / d0];
    const all = targets(s), found = [];
    const pick = (t, from = list) => {
      const px = you.pos[0] + R[0] * t.side, pz = you.pos[2] + R[1] * t.side;
      // standing `stand` m from the player's middle along the line to it
      const at = (stand) => [you.pos[0] + u[0] * stand, you.pos[2] + u[1] * stand];
      const b = tryBlows(me, from, t.h, [px, pz], at, stands(strikeAt, radii, Number(me.reach) || 0), t.f < LOW ? [false, true] : [false], drop);
      return b ? { ...b, target: t } : null;
    };
    // (fix-ups 3) the blows of `from` that the guard does not turn at `t`
    // (COVER: by the blow's class)
    const openTo = (t, from) => (t.open ? from : from.filter((b) => !guarded(s, t.f, t.side, b.variant)));
    // (slice 3b: against plate, the gaps first, its thrusts only; an
    // unguarded one, then a guarded one)
    if (armourOn(knobs)) {
      const thrusts = list.filter((b) => THRUSTS.test(b.variant)), gs = thrusts.length ? gaps(s, me.blade.row, window.Weapons && window.Weapons.musclePm ? window.Weapons.musclePm(2) : 1000) : [];
      for (const pass of [false, true]) for (const t of gs) {
        if (t.guarded !== pass || found.length >= 2) continue;
        const r = pick(t, thrusts);
        if (r) found.push(r);
      }
      // (the clone's armour tactics: then a piece it sees battered, any
      // blow the guard does not turn there, then any blow)
      for (const pass of [false, true]) for (const t of weakened(s)) {
        if (t.guarded !== pass || found.length >= 2) continue;
        const from = pass ? list : openTo(t, list);
        const r = from.length ? pick(t, from) : null;
        if (r) found.push(r);
      }
    }
    // (solid bodies, slice 5: you near a drop behind you, Brink's
    // knobs.pushy: first the blows that push hard, its two-handed thrusts
    // and its heavies (a heavy even with no opening, while its wind allows), at
    // the targets in order, one the guard does not turn first)
    if (!found.length && Number(knobs.pushy) > 0) {
      const W = window.Wind ? window.Wind.DEFAULTS : { heavy: 140 }, wind = Number.isFinite(me.wind) ? me.wind : 1000;
      const rest = Number.isFinite(Number(knobs.cloneRest)) ? Number(knobs.cloneRest) : 250;
      const pk = wind - W.heavy >= rest + WIND_SPARE ? ["heavy", "light"] : ["light"];
      // (a thrust pushes hard only in two hands, the body's weight behind it: push.behind_mm_s)
      const two = (me.blade.grip || 1) === 2;
      const pushers = blows(me, pk).filter((b) => b.kind === "heavy" || (two && THRUSTS.test(b.variant)));
      // (at the body, not its hand: the chest first, the disarm last)
      const order = [...all.filter((t) => t.id === "chest"), ...all.filter((t) => t.id !== "chest" && t.id !== "disarm"), ...all.filter((t) => t.id === "disarm")];
      for (const pass of [false, true]) {
        if (found.length || !pushers.length) break;
        for (const t of order) {
          if (!pass && t.guarded) continue;
          const from = pass ? pushers : openTo(t, pushers);
          const r = from.length ? pick(t, from) : null;
          if (r) { found.push(r); break; }
        }
      }
    }
    // targets in order with a blow the guard does not turn there, then the
    // rest with any blow (a lower open one first)
    const tried = new Set();
    for (const pass of [false, true]) {
      if (found.length >= 2) break;
      for (const t of all) {
        if (pass ? tried.has(t) : t.guarded) continue;
        const from = pass ? list : openTo(t, list);
        if (!from.length) continue;
        const r = pick(t, from);
        if (r && !pass) tried.add(t);
        if (r) found.push(r);
        if (found.length >= 2) break;
      }
      if (found.length >= 2) break;
    }
    if (!found.length) return null;
    const read = Math.min(1, lerp3(READ, skill) * (Number.isFinite(Number(knobs.read)) ? Number(knobs.read) : 1));
    const take = found.length > 1 && rng() >= read ? found[1] : found[0];
    return order(take, s, knobs, rng, skill);
  }

  function order(take, s, knobs, rng, skill) {
    const err = (2 * rng() - 1) * lerp3(AIM, skill);
    // (as far as it can see, the opening lasts: a body down; a back turned
    // may walk off in the charge's time, so it gets a heavy, uncharged)
    const lasting = s.down && !s.busy;
    const holdMs = take.kind === "heavy" && lasting ? (Number(knobs.chargeMs) || 0) * CHARGE_SHARE : 0;
    const t = take.target;
    const word = t.id === "disarm" ? "going for" : THRUSTS.test(take.variant) ? "thrust at" : take.variant === "shove" || take.variant === "rim" || take.variant === "rim-down" ? "shield at" : take.variant === "stomp" ? "stamp on" : PUNCHES.test(take.variant) ? "punch at" : "cut at";
    return {
      target: t.part, rank: t.rank, kind: take.kind, holdMs, move: take.move, variant: take.variant, crouch: take.crouch,
      height: take.height + err, stand: take.stand, face: take.face, say: s.down ? `finishing you: ${t.say}` : `${word} ${t.say}`,
    };
  }

  // A lying player (6.4): it stands beside the body (across it, not at its
  // head or feet), and strikes down into it, the neck and head first, then
  // the chest; nothing it holds reaches: null (it stands off).
  // (Bodies, slice 1) Each aimed at where that part lies: `you.parts` { neck,
  // chest, hips } (each bone's own voxels' middle), when told; else, as
  // before, along the line from the body's middle to its head.
  // (the neck is thin: half way from the old spot toward its bone)
  const NECK_W = 0.5;
  const OK3 = (p) => Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite);
  function downed(view, knobs, rng, strikeAt) {
    const me = view.self, you = view.other;
    if (!me.blade || !me.blade.row || !me.blade.rig || !Array.isArray(you.centre)) return null;
    const c = you.centre, head = Array.isArray(you.head) ? you.head : null;
    let ax = head ? head[0] - c[0] : 1, az = head ? head[2] - c[2] : 0;
    const al = Math.hypot(ax, az) || 1;
    ax /= al; az /= al;
    // across the body, on the side the clone is
    let px = -az, pz = ax;
    if ((me.pos[0] - c[0]) * px + (me.pos[2] - c[2]) * pz < 0) { px = -px; pz = -pz; }
    const skill = Math.min(10, Math.max(0, Number(knobs.skill)));
    const s = { ...seen(view), down: true };
    const kinds = heavyOk(s, me, knobs) ? ["heavy", "light"] : ["light"];
    // (crouched over it: the dagger's and the spear's finishing plunge)
    const list = blows(me, kinds, true);
    const drop = Number.isFinite(knobs.crouchDrop) ? knobs.crouchDrop : window.Crouch ? window.Crouch.DEFAULTS.drop : 0.3;
    const radii = me.radius + you.radius;
    const clear = me.radius + window.Mortal.HEAD_MARGIN + window.Mind.HEAD_SLACK;
    const lies = you.parts || {};
    // (where along the floor from the bone; how high, as before)
    const on = (p, at, w = 1) => (OK3(p) ? [at[0] + (p[0] - at[0]) * w, at[1], at[2] + (p[2] - at[2]) * w] : at);
    const spots = [
      ...(head ? [{ part: "neck", at: on(lies.neck, [c[0] + ax * 0.6 * al, (head[1] + c[1]) / 2, c[2] + az * 0.6 * al], NECK_W), say: "your neck" }] : []),
      { part: "chest", at: on(lies.chest, [c[0] + ax * 0.25 * al, c[1], c[2] + az * 0.25 * al]), say: "your chest" },
      { part: "hips", at: on(lies.hips, c), say: "your body" },
    ];
    const found = [];
    for (const sp of spots) {
      // (then farther out to its reach: the spear's finishing plunge lands
      // its point far ahead)
      const sts = stands(Math.min(DOWN_SIDE_MAX, Math.max(strikeAt, radii)), Math.min(radii, 0.4), Number(me.reach) || 0);
      // (over a lying body it crouches when it strikes: Crouch.cloneWants)
      // (never within the head's push: main.js pushes a downed body off the clone)
      const place = (stand) => [sp.at[0] + px * stand, sp.at[2] + pz * stand];
      const ok = sts.filter((st) => { const g = place(st); return !head || Math.hypot(g[0] - head[0], g[1] - head[2]) >= clear; });
      const b = tryBlows(me, list, sp.at[1] - me.pos[1] - (me.blade.style === "dagger" ? DOWN_INTO : 0), [sp.at[0], sp.at[2]], place, ok, [true], drop);
      if (!b) continue;
      found.push({ ...b, target: { part: sp.part, rank: 1, say: sp.say, id: "down" }, goal: place(b.stand) });
      if (found.length >= 2) break;
    }
    if (!found.length) return null;
    const read = Math.min(1, lerp3(READ, skill) * (Number.isFinite(Number(knobs.read)) ? Number(knobs.read) : 1));
    const take = found.length > 1 && rng() >= read ? found[1] : found[0];
    return { ...order(take, s, knobs, rng, skill), goal: take.goal };
  }

  return { on, seen, targets, plan, downed, weakness, guarded, blowClass, coverOf, COVER, COVER_LEVELS, armourOn, stuffOf, suitPieces, through, LANCE_MUSCLE, gaps, weakened, WORN, GAP_PARTS, headOf, PART_PIECE, ORDER, PARTS, GUARD_HAND, GUARD_HANDS, HIT, HIT_DOWN, DEPTH, STAND_STEP, READ, AIM, TURNED, EDGE, LOW, WIND_SPARE, CHARGE_SHARE, HEALING, AT_RACK };
})();
