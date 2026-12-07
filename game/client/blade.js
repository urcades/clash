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
// that works first. A raised guard covers a band of heights (GUARD_BAND)
// across its width (a shield wider): a target in it is "guarded" and is
// not taken while an unguarded one later in the order is open.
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
    "right-foot": [0.05, 0.12], "left-foot": [0.05, -0.12],
    "right-hand": [0.56, 0.28], "left-hand": [0.56, -0.28], "right-fingers": [0.56, 0.28], "left-fingers": [0.56, -0.28],
    "right-arm": [0.7, 0.24], "left-arm": [0.7, -0.24], "right-forearm": [0.62, 0.27], "left-forearm": [0.62, -0.27],
  };
  // a raised guard's hand height by level, fractions of the body's height
  // (the carried guard's hand: a high guard before the face, a low one at the hips)
  const GUARD_HAND = { high: 0.86, mid: 0.69, low: 0.53 };
  // the heights (fractions of a 1.8 m body) each guard level covers: high
  // the head and shoulders, mid the chest, low the thighs to 0.58 m (ruling
  // S7: the arm's reach standing); a crouch covers lower, not modelled
  const GUARD_BAND = { high: [0.66, 1.08], mid: [0.5, 0.86], low: [0.32, 0.61] };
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
    "left-leg": 10, "right-leg": 11, "left-knee": 12, "right-knee": 13, "left-foot": 14, "right-foot": 15,
  };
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
    if (stuff === "mail") return thrust || head === "piercing";
    if (head === "piercing" && thrust && muscle >= (LANCE_MUSCLE[on] ?? Infinity)) return true; // (a lance)
    if (part === "head" && on === LIGHT_PLATE) return true; // (the open face)
    return part === "neck" && thrust; // (the seam at the gorget)
  }
  // The gaps it aims at first against plate on the chest, with a weapon
  // whose head is not blunt (6c: "the face and neck first"): light plate's
  // open face, then the neck; heavy plate's neck only. Thrusts only.
  // (the owner's spear through plate: none for a lance that gets through
  // the chest's plate; `muscle` the clone's, per mille)
  function gaps(s, row, muscle = 1000) {
    if (!worn(s.suit) || stuffOf(s.suit[2] | 0, 2) !== "plate" || headOf(row) === "blunt") return [];
    if (through(row, "thrust", s.suit, "chest", muscle)) return [];
    const out = [];
    if ((s.suit[0] | 0) === LIGHT_PLATE || stuffOf(s.suit[0] | 0, 0) === "none") out.push(part(s, "head", { say: "your face" }));
    out.push(part(s, "neck", { say: stuffOf(s.suit[1] | 0, 1) === "plate" ? "the seam at your neck" : "your neck" }));
    return out.map((p) => ({ ...p, id: "gap", rank: 0, guarded: guarded(s, p.f, p.side) }));
  }

  // hooks for what the game cannot show yet (design 6.5): healing, a hand out at a rack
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
    let turned = false;
    if (Number.isFinite(you.yaw)) {
      const to = Math.atan2(me.pos[0] - you.pos[0], me.pos[2] - you.pos[2]);
      turned = Math.abs(wrap(you.yaw + Math.PI - to)) > TURNED; // (forward is −(sin, cos) of yaw: Clone.step's)
    }
    const hands = you.hands || { armed: false, hand: null, gloves: false, shield: null };
    return {
      feet, tall, guard: level, opened: !!look.opened, busy: !!look.recovering, turned, down: !!you.down,
      armed: !!hands.armed, hand: hands.hand, gloves: !!hands.gloves, shield: hands.shield, bare: !hands.armed && !hands.gloves && !hands.shield,
      wounds: Array.isArray(look.wounds) ? look.wounds : [], limp: look.limp || null, eyeGone: look.eyeGone || null,
      chest: Number.isFinite(you.chest) ? (you.chest - feet) / tall : PARTS.chest[0],
      // (slice 3b: the suit of each of its pieces as seen, when anything is worn)
      ...(worn(look.suit) ? { suit: look.suit.slice() } : {}),
    };
  }

  // whether a target (fraction `f` of the height, `side` m) lies behind a raised guard
  function guarded(s, f, side) {
    if (!s.guard) return false;
    const [lo, hi] = GUARD_BAND[s.guard];
    if (f < lo || f > hi) return false;
    const wide = s.shield ? SHIELD_WIDE : GUARD_WIDE;
    if (s.shield) return (s.shield === "right" ? side > -wide : side < wide);
    return Math.abs(side) <= wide;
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
      parts: (s) => [...(s.guard === "low" || s.opened ? [part(s, "neck", { say: "your neck" }), part(s, "head", { say: "your head" })] : []), ...(s.turned ? [part(s, "back", { say: "your back" })] : [])] },
    // 2. a disarm: the weapon hand or forearm (most of all on a held guard,
    // where the fingers show; a gloved hand cannot be disarmed)
    { rank: 2, id: "disarm", when: (s) => s.armed && !!s.hand,
      parts: (s) => {
        const sg = s.hand === "left" ? -1 : 1, f = s.guard ? GUARD_HAND[s.guard] : PARTS["right-hand"][0];
        const weapon = s.hand === "left" ? "left" : "right";
        return [
          { part: `${weapon}-hand`, h: f * s.tall, f, side: sg * PARTS["right-hand"][1], say: "your weapon hand", open: true },
          { part: `${weapon}-forearm`, h: (f + 0.06) * s.tall, f: f + 0.06, side: sg * PARTS["right-forearm"][1], say: "your weapon arm", open: true },
        ];
      } },
    // 3. whatever the guard leaves uncovered: legs under a high guard, the
    // head over a low one, round the edge of a shield
    { rank: 3, id: "open", when: (s) => !!s.guard || !!s.shield,
      parts: (s) => {
        const out = [];
        if (s.shield) out.push({ ...part(s, "chest"), side: (s.shield === "right" ? -1 : 1) * EDGE, say: "round your shield" });
        if (s.guard === "high" || s.guard === "mid") out.push(part(s, "right-leg", { say: "your legs" }), part(s, "right-knee", { say: "your knees" }));
        if (s.guard === "low" || s.guard === "mid") out.push(part(s, "head", { say: "your head" }));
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

  const weakness = (s) => [s.bare, s.opened, s.turned, s.busy, !!s.eyeGone, HEALING, AT_RACK].filter(Boolean).length;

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
    // (slice 3b: against plate, the gaps first, its thrusts only; an
    // unguarded one, then a guarded one)
    if (armourOn(knobs)) {
      const thrusts = list.filter((b) => THRUSTS.test(b.variant)), gs = thrusts.length ? gaps(s, me.blade.row, window.Weapons && window.Weapons.musclePm ? window.Weapons.musclePm(2) : 1000) : [];
      for (const pass of [false, true]) for (const t of gs) {
        if (t.guarded !== pass || found.length >= 2) continue;
        const r = pick(t, thrusts);
        if (r) found.push(r);
      }
    }
    // unguarded targets in order, then guarded ones (a lower open one first)
    for (const pass of [false, true]) {
      if (found.length >= 2) break;
      for (const t of all) {
        if (t.guarded !== pass) continue;
        const r = pick(t);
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

  return { on, seen, targets, plan, downed, weakness, guarded, armourOn, stuffOf, suitPieces, through, LANCE_MUSCLE, gaps, headOf, PART_PIECE, ORDER, PARTS, GUARD_BAND, GUARD_HAND, HIT, HIT_DOWN, DEPTH, STAND_STEP, READ, AIM, TURNED, EDGE, LOW, WIND_SPARE, CHARGE_SHARE, HEALING, AT_RACK };
})();
